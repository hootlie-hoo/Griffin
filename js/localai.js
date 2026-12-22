// On-device AI for the Coach. A small open-weight model (Qwen3, Apache-2.0) runs in this browser through WebLLM on WebGPU,
// inside a Web Worker so the page stays responsive. No key, no server: the weights download once, from our copy on GitHub or from Hugging Face,
// and stay in the browser's cache. The athlete's data never leaves the device; it is summarized into the prompt here.
// GriffinLocalAI.chat(messages, { onText, signal }) -> text · .context() -> data summary · .load(onProgress) · .status()
(function () {
  const VENDOR = 'js/vendor/web-llm.js?v=0.2.89';
  const WORKER = 'js/localai-worker.js?v=0.2.89-2';
  const MODELS = [
    { key: 'qwen3-1.7b', base: 'Qwen3-1.7B', label: 'Qwen3 1.7B (recommended)', size: 'about 1 GB', vram: 2 },
    { key: 'qwen3-4b', base: 'Qwen3-4B', label: 'Qwen3 4B (better answers, computers with a good GPU)', size: 'about 2.3 GB', vram: 3.5 },
    { key: 'qwen3-0.6b', base: 'Qwen3-0.6B', label: 'Qwen3 0.6B (phones and low memory, basic answers)', size: 'about 0.4 GB', vram: 1.4 }
  ];
  // Phones (iOS especially) kill a tab that uses too much memory, which looks like the page reloading. The KV cache grows with the
  // context window (~110 KB a token for these models), so phones get a much smaller window, a shorter data summary and less history.
  const PHONE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || !!(navigator.userAgentData && navigator.userAgentData.mobile) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  // Numbers tokenize densely: about 1.8 characters a token for the data summary, so budgets are set in characters with room to spare.
  const LIM = PHONE ? { ctx: 4096, chars: 3200, turns: 2, out: 350 } : { ctx: 4096, chars: 4800, turns: 3, out: 600 };
  const PK = 'griffin-localai';
  const prefs = () => { try { return JSON.parse(localStorage.getItem(PK) || '{}'); } catch (e) { return {}; } };
  const setPrefs = p => { try { localStorage.setItem(PK, JSON.stringify({ ...prefs(), ...p })); } catch (e) {} };
  const MODELS_HERE = PHONE ? MODELS.filter(m => m.key === 'qwen3-0.6b') : MODELS;
  const model = () => MODELS_HERE.find(m => m.key === prefs().model) || MODELS_HERE[0];
  // Once the graphics card has dropped a model mid-work, that model runs with a smaller window here (less memory for the conversation).
  const lim = () => prefs().small === model().key ? { ctx: 2048, chars: 1500, turns: 1, out: 300 } : LIM;
  // Crash guard: mark work in progress; if the page comes back with the mark still set, the tab was killed (out of memory).
  const BUSY_K = 'griffin-localai-busy';
  const mark = on => { try { on ? localStorage.setItem(BUSY_K, String(Date.now())) : localStorage.removeItem(BUSY_K); } catch (e) {} };
  (() => { try { const t = +localStorage.getItem(BUSY_K); if (t && Date.now() - t < 15 * 60e3) setPrefs({ on: false, crashed: Date.now() }); localStorage.removeItem(BUSY_K); } catch (e) {} })();

  // ---------- device support ----------
  let sup = null;
  function support() {
    if (sup) return sup;
    sup = (async () => {
      if (!('gpu' in navigator)) return { ok: false, why: 'This browser has no WebGPU. Use a recent Chrome or Edge on a computer, or Safari 26 or later.' };
      try {
        const a = await navigator.gpu.requestAdapter();
        // Browsers stop offering the graphics card to every page after it has failed a few times, until the browser itself restarts.
        if (!a) return { ok: false, why: 'The browser is not offering a graphics card right now. If this worked before, close every browser window and open it again; reloading the page is not enough. If it never worked, turn on graphics acceleration in the browser settings.' };
        return { ok: true, f16: a.features.has('shader-f16') };
      } catch (e) { return { ok: false, why: 'WebGPU failed to start: ' + (e.message || e) }; }
    })();
    sup.then(s => { if (!s.ok) sup = null; }); // look again next time
    return sup;
  }
  const idFor = async m => { const s = await support(); return m.base + (s.f16 ? '-q4f16_1-MLC' : '-q4f32_1-MLC'); };

  // ---------- engine ----------
  let W = null, engine = null, engineId = null, stop = null, gone = null, loading = null, busy = false;
  const lib = async () => W || (W = await import(new URL(VENDOR, document.baseURI).href));
  async function cached(m) { const s = await support(); if (!s.ok) return false; try { const L = await lib(); return await L.hasModelInCache(await idFor(m || model()), L.prebuiltAppConfig); } catch (e) { return false; } }
  // Fill WebLLM's own cache from our copy of the model on GitHub (GriffinConfig.localai), for networks that block Hugging Face.
  // Files are stored under their Hugging Face addresses, so WebLLM finds them as if it had downloaded them itself; anything
  // missing it still fetches from Hugging Face. Every file is checked against the copy's manifest. A stopped download carries on
  // where it left off.
  const COPY = (window.GriffinConfig || {}).localai || {};
  async function fill(L, id, onProgress) {
    if (!COPY.copy || !(COPY.models || []).includes(id)) return;
    const home = L.prebuiltAppConfig.model_list.find(m => m.model_id === id).model + '/resolve/main/', from = COPY.copy + id + '/';
    const get = async u => { for (let i = 0; ; i++) { try { const r = await fetch(u); if (!r.ok) throw new Error(r.status + ' for ' + u); return r; } catch (e) { if (i >= 2) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); } } };
    const all = (await (await get(from + 'manifest.json')).json()).files.filter(f => /^(params_shard_\d+\.bin|tensor-cache\.json|tokenizer\.json|mlc-chat-config\.json)$/.test(f.name));
    const total = all.reduce((a, f) => a + f.size, 0); let done = 0;
    for (const f of all) {
      const c = await caches.open(f.name === 'mlc-chat-config.json' ? 'webllm/config' : 'webllm/model');
      if (!await c.match(home + f.name)) {
        const parts = []; for (const p of f.parts) parts.push(await (await get(from + p)).arrayBuffer());
        const buf = parts.length === 1 ? parts[0] : await new Blob(parts).arrayBuffer();
        const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
        if (sha !== f.sha256) throw new Error(f.name + ' did not arrive intact');
        await c.put(home + f.name, new Response(buf, { headers: { 'Content-Type': /json$/.test(f.name) ? 'application/json' : 'application/octet-stream', 'Content-Length': String(f.size) } }));
      }
      done += f.size; if (onProgress) onProgress({ progress: done / total * 0.9, text: 'Downloading' });
    }
  }
  // The graphics card can drop the model at any time. WebLLM then answers every question with "Model not loaded", or not at all.
  const LOST = 'GpuLost';
  const isLost = e => !!e && (e.name === LOST || /ModelNotLoaded|DeviceLost|device (was|is) lost|disposed/i.test(String(e.message || e)));
  const lostError = why => Object.assign(new Error('The graphics card stopped the model' + (why ? ' (' + String(why).slice(0, 200) + ')' : '') + '. Close other programs and tabs that use it, or pick Qwen3 0.6B in Settings > AI coach.'), { name: LOST });
  async function start(onProgress) {
    const s = await support(); if (!s.ok) throw new Error(s.why);
    const m = model(), ctx = lim().ctx, id = await idFor(m), key = id + ' ' + ctx;
    if (engine && engineId === key) return engine;
    if (loading) return loading;
    loading = (async () => {
      const L = await lib();
      if (stop) stop();
      let from = 0;
      if (!await cached(m)) { try { await fill(L, id, onProgress); from = 0.9; } catch (e) { console.warn('model copy on GitHub', e); } } // WebLLM then tries Hugging Face for what is missing
      const worker = new Worker(new URL(WORKER, document.baseURI), { type: 'module' });
      let fail; const over = new Promise((_, no) => { fail = no; }); over.catch(() => {});
      const end = why => { worker.terminate(); if (stop === end) { stop = gone = engine = engineId = null; } fail(lostError(why)); };
      stop = end; gone = over;
      worker.addEventListener('message', e => { if (!e.data || e.data.kind !== 'griffin-gpu-lost') return; e.stopImmediatePropagation(); console.warn('on-device model lost', e.data.content); end(e.data.content); });
      mark(true);
      try {
        const up = await Promise.race([over, L.CreateWebWorkerMLCEngine(worker, id, { initProgressCallback: p => onProgress && onProgress({ ...p, progress: from + (p.progress || 0) * (1 - from) }) }, { context_window_size: ctx })]);
        engine = up; engineId = key; setPrefs({ crashed: 0, ready: true }); return up;
      } catch (e) { end(); throw e; } finally { mark(false); }
    })();
    try { return await loading; } finally { loading = null; }
  }
  // Run something on the model; if the graphics card drops it on the way, load it again with less memory and try once more.
  async function again(fn) {
    try { return await fn(); } catch (e) {
      if (!isLost(e)) throw e;
      if (stop) stop(); setPrefs({ small: model().key });
      try { return await fn(); } catch (x) { if (stop && isLost(x)) stop(); throw isLost(x) && x.name !== LOST ? lostError() : x; }
    }
  }
  const load = onProgress => again(() => start(onProgress));
  async function remove() {
    const L = await lib(); if (stop) stop();
    for (const m of MODELS) for (const q of ['-q4f16_1-MLC', '-q4f32_1-MLC']) { try { await L.deleteModelAllInfoInCache(m.base + q, L.prebuiltAppConfig); } catch (e) {} }
    setPrefs({ ready: false });
  }
  const stripThink = t => String(t || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
  async function chat(messages, o = {}) {
    if (busy) throw new Error('Still answering the last question.');
    const e = await start(o.onProgress), over = gone; busy = true; mark(true);
    try {
      const stream = await Promise.race([over, e.chat.completions.create({ messages, stream: true, temperature: 0.3, top_p: 0.9, max_tokens: lim().out, extra_body: { enable_thinking: false } })]);
      const it = stream[Symbol.asyncIterator](); let out = '';
      for (;;) {
        const { done, value: ch } = await Promise.race([over, it.next()]); if (done) break;
        if (o.signal && o.signal.aborted) { try { e.interruptGenerate(); it.return().catch(() => {}); } catch (x) {} break; }
        out += (ch.choices[0] && ch.choices[0].delta && ch.choices[0].delta.content) || '';
        if (o.onText) o.onText(stripThink(out));
      }
      return stripThink(out);
    } finally { busy = false; mark(false); }
  }

  // ---------- the athlete's data, summarized for the prompt ----------
  const DAY = 864e5;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const addD = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * DAY);
  const D = k => { const x = window.dash && dash.data(k); return x && Array.isArray(x.data) ? x.data : []; };
  const pace = s => { s = Math.round(+s); return s > 0 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : '?'; };
  const n1 = v => (Math.round(+v * 10) / 10).toString();
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const safe = (name, fn) => { try { const r = fn(); return r && r.length ? '## ' + name + '\n' + r.join('\n') : ''; } catch (e) { return ''; } };
  function context(maxChars) {
    const T = window.RF ? RF.today() : iso(Date.now());
    const parts = ['Today: ' + T + ' (' + new Date(T + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) + ')'];
    parts.push(safe('Goal', () => { const S = window.GriffinSeason && GriffinSeason.plan(); const g = S && S.goal; if (!g) return []; return [(g.name || 'Goal race') + ' on ' + g.date + ', ' + n1(g.dist_mi) + ' mi, goal ' + (window.RF ? RF.hms(g.time_s) : g.time_s + ' s')]; }));
    parts.push(safe('Dashboard numbers', () => {
      const G = window.GriffinTiles; if (!G) return []; const c = G.ctx(); const out = [];
      for (const [grp, defs] of Object.entries(G.REG)) for (const [k, d] of Object.entries(defs)) { try { const o = d.f(c); if (o && o.val != null && o.val !== '' && o.val !== '—') out.push('- ' + (grp === 'run' ? 'Run: ' : grp === 'lift' ? 'Lift: ' : '') + d.label + ': ' + o.val + (o.unit ? ' ' + o.unit : '') + (o.det ? ' (' + o.det + ')' : '')); } catch (e) {} }
      return out;
    }));
    parts.push(safe('Training paces', () => { const p = window.Plan && Plan.paces(); if (!p || !p.M) return []; return ['VDOT ' + (p.V ? p.V.toFixed(1) : '?') + '. Marathon ' + pace(p.M) + '/mi, threshold ' + pace(p.T) + '/mi, interval ' + pace(p.I) + '/mi, repetition ' + pace(p.R) + '/mi. Easy is by feel.']; }));
    parts.push(safe('Weekly miles, last 16 weeks (week starting: miles)', () => { const w = D('weekly').filter(r => r.week <= T && r.week > addD(T, -16 * 7)); return w.length ? [w.map(r => r.week.slice(5) + ': ' + Math.round(+r.actual_mi || 0)).join(', ')] : []; }));
    parts.push(safe('Training blocks', () => D('blocks').slice(-4).map(b => '- ' + b.block + ' (' + b.window + '): avg ' + Math.round(+b.avg_weekly_mi || 0) + ' mi/wk, peak ' + Math.round(+b.peak_week_mi || 0) + ', T sessions ' + (b.t_sessions || 0) + ', I ' + (b.i_sessions || 0) + ', M ' + (b.m_sessions || 0) + ', long runs 16+ mi ' + (b.runs_16plus || 0) + ', easy ' + (b.easy_pace || '?') + '/mi @ ' + (b.easy_hr || '?') + ' bpm, lifts/wk ' + (b.lifts_per_wk || 0))));
    parts.push(safe('Recent runs (date, type, miles, avg pace, avg HR)', () => D('runs').filter(r => r.date <= T).slice(-14).map(r => '- ' + r.date + ' ' + (r.type || 'run') + ' ' + n1(r.miles) + ' mi ' + (r.avg_pace || pace(r.avg_pace_s)) + '/mi' + (+r.avg_hr ? ' ' + Math.round(r.avg_hr) + ' bpm' : '') + (r.work ? ' [' + String(r.work).slice(0, 60) + ']' : ''))));
    parts.push(safe('Races (date, race, distance, time, VDOT)', () => D('races').slice(-8).map(r => '- ' + r.date + ' ' + r.race + ' ' + n1(r.distance_mi) + ' mi ' + r.time + (+r.vdot ? ' VDOT ' + n1(r.vdot) : '') + (r.marathon_equiv ? ', marathon equiv ' + r.marathon_equiv : ''))));
    parts.push(safe('Lift trends, last 150 days', () => {
      const B = window.GriffinBrain; if (!B || !B.liftTrends) return [];
      return B.liftTrends().sort((a, b) => b.n - a.n).slice(0, 14).map(o => '- ' + o.name + ': ' + o.status + (o.stalled ? ', stalled ' + Math.round(o.wksSinceBest) + ' wks' : '') + ', ' + n1(o.freq) + 'x/wk, last ' + o.last.date + ' ' + (o.last.per ? o.last.per.split(',').join('/') : o.last.reps + ' reps') + (o.last.load && o.last.load !== 'BW' ? ' @ ' + o.last.load : ''));
    }));
    parts.push(safe('Sleep and recovery', () => {
      const W = D('wellness'); const win = (n, k) => avg(W.filter(r => r.date > addD(T, -n) && r.date <= T && r[k] != null && r[k] !== '').map(r => +r[k]).filter(v => !isNaN(v)));
      const out = []; const s7 = win(7, 'sleep_min'), s60 = win(60, 'sleep_min'), h7 = win(7, 'hrv'), h60 = win(60, 'hrv'), r7 = win(7, 'rhr'), r60 = win(60, 'rhr');
      if (s7 != null) out.push('Sleep avg 7 days ' + n1(s7 / 60) + ' h vs 60 days ' + (s60 != null ? n1(s60 / 60) : '?') + ' h');
      if (h7 != null) out.push('HRV avg 7 days ' + Math.round(h7) + ' vs 60 days ' + (h60 != null ? Math.round(h60) : '?'));
      if (r7 != null) out.push('Resting HR 7 days ' + Math.round(r7) + ' vs 60 days ' + (r60 != null ? Math.round(r60) : '?'));
      return out;
    }));
    parts.push(safe('Nutrition and body weight, last 14 days', () => {
      const N = D('nday').filter(d => (d.date || d.id) > addD(T, -14) && (d.date || d.id) <= T); const out = [];
      const intake = d => { const it = d.items || []; if (it.length) return it.reduce((a, x) => ({ kcal: a.kcal + (+x.kcal || 0), p: a.p + (+x.p || 0) }), { kcal: 0, p: 0 }); return d.intake ? { kcal: +d.intake.kcal || 0, p: +d.intake.p || 0 } : null; };
      const I = N.map(intake).filter(x => x && x.kcal > 0); if (I.length) out.push('Logged ' + I.length + ' days, avg ' + Math.round(avg(I.map(x => x.kcal))) + ' kcal and ' + Math.round(avg(I.map(x => x.p))) + ' g protein a day');
      const wt = N.filter(d => +d.weight > 0).sort((a, b) => (a.date || a.id).localeCompare(b.date || b.id)); if (wt.length) out.push('Weigh-ins: ' + wt.map(d => (d.date || d.id).slice(5) + ' ' + n1(d.weight) + ' lb').join(', '));
      return out;
    }));
    parts.push(safe('Planned, next 14 days', () => D('plan').filter(p => p.date >= T && p.date <= addD(T, 14) && (p.kind || 'run') !== 'note').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 20).map(p => '- ' + p.date + ' ' + (p.kind || 'run') + ': ' + (p.title || '') + (+p.planned_mi ? ' ' + n1(p.planned_mi) + ' mi' : ''))));
    const coachNotes = (() => { try { const s = window.GriffinStore && GriffinStore.settings(); return s ? [s.coach_notes, s.lift_notes].filter(Boolean).join('\n') : ''; } catch (e) { return ''; } })();
    if (coachNotes) parts.push('## Athlete notes\n' + String(coachNotes).slice(0, 800));
    let txt = parts.filter(Boolean).join('\n\n');
    const cap = maxChars || lim().chars; if (txt.length > cap) txt = txt.slice(0, cap) + '\n…'; // about 1.8 characters a token
    return txt;
  }
  const SYSTEM = 'You are Griffin Coach, an experienced running and strength coach inside the Griffin training app. ' +
    'Answer the athlete\'s question from their data below. Cite the specific numbers you use. If the data does not cover the question, say so plainly instead of guessing. ' +
    'Be direct and practical: lead with the answer, then at most 3 short bullet points of reasons or next steps. Keep it under 160 words. ' +
    'Running types: E easy, M marathon pace, T threshold, I interval, R repetition. Paces are per mile. ' +
    'You are not a doctor; for pain or illness, advise seeing one.';
  function messages(question, history, scale) {
    const k = scale || 1;
    const h = k < 1 ? [] : (history || []).slice(-lim().turns).map(m => ({ role: m.role === 'u' ? 'user' : 'assistant', content: String(m.text || '').slice(0, 600) })).filter(m => m.content);
    return [{ role: 'system', content: SYSTEM + '\n\n# Athlete data\n' + context(Math.round(lim().chars * k)) }, ...h, { role: 'user', content: String(question).slice(0, 1500) }];
  }
  // Ask with the data; if the prompt still overflows the context window, retry with less data and no history.
  async function ask(question, history, o) {
    for (const k of [1, 0.5, 0.25]) {
      try { return await again(() => chat(messages(question, history, k), o)); }
      catch (e) { if (k === 0.25 || !/ContextWindowSize|exceed context window/i.test(String(e && (e.name + ' ' + e.message) || e))) throw e; }
    }
  }

  window.GriffinLocalAI = {
    MODELS: MODELS_HERE, PHONE, model, lim, crashed: () => +prefs().crashed || 0, prefs, setPrefs, support, cached, load, remove, chat, ask, context, messages,
    on: () => !!prefs().on, loaded: () => !!engine, busy: () => busy || !!loading, _fill: fill // for the tests
  };
})();
