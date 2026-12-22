// On-device AI for the Coach. A small open-weight model (Qwen3, Apache-2.0) runs in this browser. No key, no server: the weights download once
// from our copy on GitHub and stay in the browser. The athlete's data never leaves the device; it is summarized into the prompt here.
// It runs in one of two ways:
//  - on the processor (computers, the default): llama.cpp in a hidden frame, js/localai-cpu.js. Works without a graphics card.
//  - on the graphics card (phones, and computers that pick it): WebLLM on WebGPU in a Web Worker. Faster where it works, but the card or its driver can drop it.
// GriffinLocalAI.chat(messages, { onText, signal }) -> text · .context() -> data summary · .load(onProgress) · .support()
(function () {
  const VENDOR = 'js/vendor/web-llm.js?v=0.2.89';
  const WORKER = 'js/localai-worker.js?v=0.2.89-2';
  // `base` is the graphics card build; the processor builds are listed in config.js.
  const MODELS = [
    { key: 'qwen3.5-2b', label: 'Qwen3.5 2B (recommended)', size: 'about 1.3 GB' },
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
  const COPY = (window.GriffinConfig || {}).localai || {};
  const onCard = () => PHONE || !COPY.gguf || prefs().run === 'card';
  const here = () => PHONE ? MODELS.filter(m => m.key === 'qwen3-0.6b') : onCard() ? MODELS.filter(m => m.base) : MODELS.filter(m => COPY.gguf[m.key]);
  const model = () => here().find(m => m.key === prefs().model) || here()[0];
  // Once the graphics card has dropped a model mid-work, that model runs with a smaller window here (less memory for the conversation).
  // The processor reads the data more slowly, so it gets a shorter summary.
  const lim = () => !onCard() ? { ctx: 4096, chars: 4000, turns: 2, out: 400 } : prefs().small === model().key ? { ctx: 2048, chars: 1500, turns: 1, out: 300 } : LIM;
  // Crash guard: mark work in progress; if the page comes back with the mark still set, the tab was killed (out of memory).
  const BUSY_K = 'griffin-localai-busy';
  const mark = on => { try { on ? localStorage.setItem(BUSY_K, String(Date.now())) : localStorage.removeItem(BUSY_K); } catch (e) {} };
  (() => { try { const t = +localStorage.getItem(BUSY_K); if (t && Date.now() - t < 15 * 60e3) setPrefs({ on: false, crashed: Date.now() }); localStorage.removeItem(BUSY_K); } catch (e) {} })();
  addEventListener('pagehide', () => mark(false)); // closed or reloaded by hand, not killed
  if (!onCard() && prefs().crashed) setPrefs({ on: true, crashed: 0 }); // it was turned off because of the graphics card, which is no longer used

  // ---------- device support ----------
  let sup = null;
  function support() {
    if (!onCard()) return Promise.resolve(typeof WebAssembly === 'object' && 'caches' in window ? { ok: true } : { ok: false, why: 'This browser is too old for the on-device model. Use a recent Chrome or Edge.' });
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
  async function cached(m) {
    if (!onCard()) return hasFile(m || model());
    const s = await support(); if (!s.ok) return false; try { const L = await lib(); return await L.hasModelInCache(await idFor(m || model()), L.prebuiltAppConfig); } catch (e) { return false; }
  }
  // Fill WebLLM's own cache from our copy of the model on GitHub (GriffinConfig.localai), for networks that block Hugging Face.
  // Files are stored under their Hugging Face addresses, so WebLLM finds them as if it had downloaded them itself; anything
  // missing it still fetches from Hugging Face. Every file is checked against the copy's manifest. A stopped download carries on
  // where it left off.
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
  // ---------- on the processor ----------
  const FRAME = 'local-model.html?v=1', STORE = 'griffin-models', fileAt = m => COPY.copy + COPY.gguf[m.key] + '/';
  let cpu = null; // { call, model, close }
  async function hasFile(m) {
    try { const c = await caches.open(STORE), at = fileAt(m), r = await c.match(at + 'manifest.json'); if (!r) return false; const f = (await r.json()).files[0]; for (const p of f.parts) if (!await c.match(at + p)) return false; return true; } catch (e) { return false; }
  }
  // Open the frame and return call(what, args, onNews) -> answer.
  function openFrame() {
    return new Promise((yes, no) => {
      const f = document.createElement('iframe'), wait = new Map(); let port = null, n = 0; f.hidden = true; f.title = 'On-device model'; f.setAttribute('aria-hidden', 'true');
      const close = why => { removeEventListener('message', hello); clearTimeout(late); f.remove(); if (cpu && cpu.close === close) cpu = null; for (const w of wait.values()) w.no(new Error(why || 'The model was stopped.')); wait.clear(); };
      const late = setTimeout(() => { close(); no(new Error('The on-device model did not start. Reload Griffin and try again.')); }, 20000);
      const call = (what, args, news) => new Promise((ok, bad) => { wait.set(++n, { ok, no: bad, news }); port.postMessage({ id: n, do: what, ...args }); });
      const hello = e => {
        if (e.source !== f.contentWindow || e.origin !== location.origin || e.data !== 'griffin-model-ready' || port) return;
        const ch = new MessageChannel(); port = ch.port1;
        port.onmessage = ({ data: d }) => {
          if (d.ready) { clearTimeout(late); yes({ call, close, cores: d.cores }); return; }
          const w = wait.get(d.id); if (!w) return;
          if ('ok' in d) { wait.delete(d.id); w.ok(d.ok); } else if ('err' in d) { wait.delete(d.id); w.no(new Error(d.err)); } else if (w.news) w.news(d);
        };
        f.contentWindow.postMessage('griffin-model', location.origin, [ch.port2]);
      };
      addEventListener('message', hello); f.src = new URL(FRAME, document.baseURI).href; document.body.append(f);
    });
  }
  async function startCpu(onProgress) {
    const m = model(); if (cpu && cpu.model === m.key) return cpu;
    if (loading) return loading;
    loading = (async () => {
      if (cpu) cpu.close();
      const c = await openFrame();
      try { Object.assign(c, await c.call('load', { from: fileAt(m), ctx: lim().ctx }, p => onProgress && onProgress(p))); } catch (e) { c.close(); throw e; }
      caches.open(STORE).then(async s => { for (const q of await s.keys()) if (!q.url.startsWith(fileAt(m))) await s.delete(q); }).catch(() => {}); // one model at a time
      c.model = m.key; cpu = c; setPrefs({ crashed: 0, ready: true }); return c;
    })();
    try { return await loading; } finally { loading = null; }
  }
  // Reading the instructions and the data takes the longest, so do it when the Coach opens, before there is a question.
  let warming = null;
  function warm() {
    if (onCard() || !prefs().on || warming || busy || loading) return;
    warming = (async () => { if (!await hasFile(model())) return; const c = await startCpu(); await c.call('chat', { messages: messages('Hello', []), max: 1 }); })().catch(e => console.warn('on-device model warm-up', e)).then(() => { warming = null; });
  }
  async function chatCpu(messages, o) {
    busy = true;
    try { if (warming) { if (o.onProgress) o.onProgress({ step: 'read' }); await warming; } } finally { busy = false; }
    const c = await startCpu(o.onProgress); if (o.onProgress) o.onProgress({ step: 'read' }); busy = true;
    const halt = () => { c.call('stop').catch(() => {}); }; if (o.signal) o.signal.addEventListener('abort', halt, { once: true });
    try { return stripThink((await c.call('chat', { messages, max: lim().out }, d => o.onText && d.text != null && o.onText(stripThink(d.text)))).text); }
    finally { busy = false; if (o.signal) o.signal.removeEventListener('abort', halt); }
  }

  // ---------- on the graphics card ----------
  // The graphics card can drop the model at any time. WebLLM then answers every question with "Model not loaded", or not at all.
  const LOST = 'GpuLost';
  const isLost = e => !!e && (e.name === LOST || /ModelNotLoaded|DeviceLost|device (was|is) lost|disposed/i.test(String(e.message || e)));
  const lostError = why => Object.assign(new Error('The graphics card stopped the model' + (why ? ' (' + String(why).slice(0, 200) + ')' : '') + '. Close other programs and tabs that use it, or choose "Processor" in Settings > Coach and AI.'), { name: LOST });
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
  const load = onProgress => onCard() ? again(() => start(onProgress)) : startCpu(onProgress);
  async function remove() {
    if (cpu) cpu.close(); if (stop) stop();
    await caches.delete(STORE);
    const L = await lib();
    for (const m of MODELS.filter(m => m.base)) for (const q of ['-q4f16_1-MLC', '-q4f32_1-MLC']) { try { await L.deleteModelAllInfoInCache(m.base + q, L.prebuiltAppConfig); } catch (e) {} }
    setPrefs({ ready: false });
  }
  const stripThink = t => String(t || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').replace(/\*\*/g, '').replace(/^#+ /gm, '').replace(/^\s*[*-]\s+/gm, '• ').trim(); // the Coach shows plain text
  async function chat(messages, o = {}) {
    if (busy) throw new Error('Still answering the last question.');
    if (!onCard()) return chatCpu(messages, o);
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
  // Small models are poor at comparing numbers, so Griffin does the comparing here and hands over the result in words.
  function findings(T) {
    const out = [], S = window.GriffinSeason && GriffinSeason.plan(), g = S && S.goal, R = D('races').filter(r => r.date <= T), last = R[R.length - 1];
    const secs = t => String(t || '').split(':').reduce((a, x) => a * 60 + +x, 0), clock = t => { t = Math.round(t); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(t % 60).padStart(2, '0'); };
    if (g && +g.time_s > 0 && +g.dist_mi > 0 && g.date >= T) {
      let t = 'Goal: ' + (g.name || 'race') + ' in ' + Math.round((Date.parse(g.date) - Date.parse(T)) / DAY / 7) + ' weeks, ' + clock(g.time_s) + ' = ' + pace(g.time_s / g.dist_mi) + '/mi.';
      const eq = last && secs(last.marathon_equiv), gap = eq - g.time_s; if (eq > 0 && Math.abs(g.dist_mi - 26.2) < 0.3) t += ' The latest race, ' + last.race + ' in ' + last.time + ', is worth a ' + last.marathon_equiv + ' marathon on paper, ' + (gap > 0 ? clock(gap) + ' slower than the goal' : gap < 0 ? clock(-gap) + ' faster than the goal' : 'exactly the goal') + ': ' + (gap <= 0 ? 'on track' : gap / g.time_s < 0.02 ? 'close, and on track if training goes on as planned' : gap / g.time_s < 0.06 ? 'within reach, but it needs clear progress' : 'a long way off for now') + '.';
      out.push(t);
    }
    const next = ((S && S.races) || []).map(r => ({ date: r.date, name: r.name || r.short, target: r.target })).concat(D('plan').filter(p => p.kind === 'race').map(p => ({ date: p.date, name: p.title }))).filter(r => r.date >= T && r.name).sort((x, y) => x.date.localeCompare(y.date))[0];
    if (next) out.unshift('Next race: ' + next.name + ' on ' + next.date + ', in ' + Math.round((Date.parse(next.date) - Date.parse(T)) / DAY / 7) + ' weeks' + (next.target ? ', target ' + next.target : '') + '.'); else out.unshift('Next race: nothing on the calendar.');
    const mon = addD(T, -((new Date(T + 'T12:00:00Z').getUTCDay() + 6) % 7)), W = D('weekly').filter(r => r.week < mon && r.week >= addD(mon, -84)).sort((x, y) => x.week.localeCompare(y.week)).map(r => +r.actual_mi || 0), a = avg(W.slice(-4)), b = W.length >= 8 ? avg(W.slice(-8, -4)) : null;
    if (a != null) { const d = b ? (a / b - 1) * 100 : null; out.push('Mileage: the last 4 full weeks average ' + n1(a) + ' mi a week' + (d == null ? '' : ', ' + (Math.abs(d) < 5 ? 'about the same as' : Math.round(Math.abs(d)) + '% ' + (d > 0 ? 'more' : 'less') + ' than') + ' the 4 weeks before (' + n1(b) + ')') + '. Biggest week of the last 12: ' + Math.round(Math.max(...W)) + ' mi.'); }
    const far = D('runs').filter(q => q.date <= T && q.date > addD(T, -70) && +q.miles >= 10).slice(-3); if (far.length) out.push('Last long runs: ' + far.map(q => q.date + ' ' + n1(q.miles) + ' mi at ' + (q.avg_pace || pace(q.avg_pace_s)) + '/mi').join(', ') + '.');
    const X = D('wellness'), win = (n, k) => avg(X.filter(r => r.date > addD(T, -n) && r.date <= T && r[k] != null && r[k] !== '').map(r => +r[k]).filter(v => !isNaN(v)));
    const cmp = (name, k, unit, f, good) => { const v = win(7, k), u = win(60, k); if (v == null || u == null || !u) return; const d = (v / u - 1) * 100; out.push(name + ': ' + f(v) + unit + ' over 7 days against ' + f(u) + ' normally, ' + (Math.abs(d) < 4 ? 'normal' : (d > 0) === (good > 0) ? 'better than usual' : 'worse than usual') + '.'); };
    cmp('Sleep', 'sleep_min', ' h', v => n1(v / 60), 1); cmp('HRV', 'hrv', ' ms', Math.round, 1); cmp('Resting heart rate', 'rhr', ' bpm', Math.round, -1);
    const L = window.GriffinBrain && GriffinBrain.liftTrends ? GriffinBrain.liftTrends().sort((x, y) => y.n - x.n) : [], names = f => L.filter(f).slice(0, 6).map(o => o.name + (o.stalled ? ' (' + Math.round(o.wksSinceBest) + ' weeks without a best)' : '')).join(', ');
    const up = names(o => o.status === 'up' && !o.stalled), flat = names(o => o.stalled); if (up) out.push('Lifts going up: ' + up + '.'); if (flat) out.push('Lifts stalled: ' + flat + '.');
    return out.map(x => '- ' + x);
  }
  const USEFUL = /^(Form|Longest run, 30 days|Easy pace, 4 weeks|Easy HR, 4 weeks|Quality miles, 4 weeks|Last session)$/;
  function context(maxChars) {
    const T = window.RF ? RF.today() : iso(Date.now());
    const parts = ['Today: ' + T + ' (' + new Date(T + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) + ')'];
    parts.push(safe('Key findings', () => findings(T)));
    if (!/Goal:/.test(parts[1])) parts.push(safe('Goal', () => { const S = window.GriffinSeason && GriffinSeason.plan(); const g = S && S.goal; if (!g) return []; return [(g.name || 'Goal race') + ' on ' + g.date + ', ' + n1(g.dist_mi) + ' mi, goal ' + (window.RF ? RF.hms(g.time_s) : g.time_s + ' s')]; }));
    parts.push(safe('Dashboard numbers', () => {
      const G = window.GriffinTiles; if (!G) return []; const c = G.ctx(); const out = [];
      for (const [grp, defs] of Object.entries(G.REG)) for (const [k, d] of Object.entries(defs)) { try { const o = d.f(c); if (USEFUL.test(d.label) && o && o.val != null && o.val !== '' && o.val !== '—' && !out.some(x => x.includes('- ' + d.label + ':'))) out.push('- ' + (grp === 'run' ? 'Run: ' : grp === 'lift' ? 'Lift: ' : '') + d.label + ': ' + o.val + (o.unit ? ' ' + o.unit : '') + (o.det ? ' (' + o.det + ')' : '')); } catch (e) {} }
      return out;
    }));
    parts.push(safe('Training paces', () => { const p = window.Plan && Plan.paces(); if (!p || !p.M) return []; return ['VDOT ' + (p.V ? p.V.toFixed(1) : '?') + '. Marathon ' + pace(p.M) + '/mi, threshold ' + pace(p.T) + '/mi, interval ' + pace(p.I) + '/mi, repetition ' + pace(p.R) + '/mi. Easy is by feel, well slower than marathon pace. These are already set from current fitness.']; }));
    parts.push(safe('Weekly miles, last 12 weeks (week starting: miles). The last one is this week so far', () => { const w = D('weekly').filter(r => r.week <= T && r.week > addD(T, -12 * 7)).sort((x, y) => x.week.localeCompare(y.week)); return w.length ? [w.map(r => r.week.slice(5) + ': ' + Math.round(+r.actual_mi || 0)).join(', ')] : []; }));
    parts.push(safe('Training blocks', () => D('blocks').slice(-2).map(b => '- ' + b.block + ' (' + b.window + '): avg ' + Math.round(+b.avg_weekly_mi || 0) + ' mi/wk, peak ' + Math.round(+b.peak_week_mi || 0) + ', T sessions ' + (b.t_sessions || 0) + ', I ' + (b.i_sessions || 0) + ', M ' + (b.m_sessions || 0) + ', long runs 16+ mi ' + (b.runs_16plus || 0) + ', easy ' + (b.easy_pace || '?') + '/mi @ ' + (b.easy_hr || '?') + ' bpm, lifts/wk ' + (b.lifts_per_wk || 0))));
    parts.push(safe('Recent runs (date, type, miles, avg pace, avg HR). Easy and long runs are meant to be slower than race pace', () => D('runs').filter(r => r.date <= T).slice(-10).map(r => '- ' + r.date + ' ' + (r.type || 'run') + ' ' + n1(r.miles) + ' mi ' + (r.avg_pace || pace(r.avg_pace_s)) + '/mi' + (+r.avg_hr ? ' ' + Math.round(r.avg_hr) + ' bpm' : '') + (r.work ? ' [' + String(r.work).slice(0, 60) + ']' : ''))));
    parts.push(safe('Races (date, race, distance, time, VDOT)', () => D('races').slice(-4).map(r => '- ' + r.date + ' ' + r.race + ' ' + n1(r.distance_mi) + ' mi ' + r.time + (+r.vdot ? ' VDOT ' + n1(r.vdot) : '') + (r.marathon_equiv ? ', marathon equiv ' + r.marathon_equiv : ''))));
    parts.push(safe('Last time on each lift', () => {
      const B = window.GriffinBrain; if (!B || !B.liftTrends) return [];
      return B.liftTrends().sort((a, b) => b.n - a.n).slice(0, 9).map(o => '- ' + o.name + ': ' + (o.last.per ? o.last.per.split(',').join('/') : o.last.reps + ' reps') + (o.last.load && o.last.load !== 'BW' ? ' @ ' + o.last.load : '') + ', ' + o.last.date.slice(5));
    }));
    parts.push(safe('Nutrition and body weight, last 14 days', () => {
      const N = D('nday').filter(d => (d.date || d.id) > addD(T, -14) && (d.date || d.id) <= T); const out = [];
      const intake = d => { const it = d.items || []; if (it.length) return it.reduce((a, x) => ({ kcal: a.kcal + (+x.kcal || 0), p: a.p + (+x.p || 0) }), { kcal: 0, p: 0 }); return d.intake ? { kcal: +d.intake.kcal || 0, p: +d.intake.p || 0 } : null; };
      const I = N.map(intake).filter(x => x && x.kcal > 0); if (I.length) out.push('Logged ' + I.length + ' days, avg ' + Math.round(avg(I.map(x => x.kcal))) + ' kcal and ' + Math.round(avg(I.map(x => x.p))) + ' g protein a day');
      const wt = N.filter(d => +d.weight > 0).sort((a, b) => (a.date || a.id).localeCompare(b.date || b.id)); if (wt.length) out.push('Weigh-ins: ' + wt.map(d => (d.date || d.id).slice(5) + ' ' + n1(d.weight) + ' lb').join(', '));
      return out;
    }));
    parts.push(safe('Planned, next 7 days (not done yet)', () => D('plan').filter(p => p.date >= T && p.date <= addD(T, 7) && (p.kind || 'run') !== 'note').sort((a, b) => a.date.localeCompare(b.date)).slice(0, 20).map(p => '- ' + p.date + ' ' + (p.kind || 'run') + ': ' + (p.title || '') + (+p.planned_mi ? ' ' + n1(p.planned_mi) + ' mi' : ''))));
    const coachNotes = (() => { try { const s = window.GriffinStore && GriffinStore.settings(); return s ? [s.coach_notes, s.lift_notes].filter(Boolean).join('\n') : ''; } catch (e) { return ''; } })();
    if (coachNotes) parts.push('## Athlete notes\n' + String(coachNotes).slice(0, 800));
    let txt = parts.filter(Boolean).join('\n\n');
    const cap = maxChars || lim().chars; if (txt.length > cap) txt = txt.slice(0, cap) + '\n…'; // about 1.8 characters a token
    return txt;
  }
  const SYSTEM = 'You are Griffin Coach, an experienced running and strength coach inside the Griffin training app. ' +
    'Answer the athlete\'s question from their data below. The key findings are already worked out: build the answer on the ones that matter for the question, and never contradict them. Use only numbers that appear in the data. Do not make up targets, limits or paces. If the data does not cover the question, say so plainly instead of guessing. ' +
    'Be direct and practical: lead with the answer, then at most 3 short bullet points of reasons or next steps. Keep it under 110 words. Speak to the athlete as "you", in plain text. Leave out next steps when nothing needs to change. The athlete already follows a plan, so do not change it unless a finding says something is worse than usual or stalled. ' +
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
      catch (e) { if (k === 0.25 || !/ContextWindowSize|exceed context window|exceeds the available context|kv_cache_full|context size/i.test(String(e && (e.name + ' ' + e.message) || e))) throw e; }
    }
  }

  window.GriffinLocalAI = {
    models: here, onCard, canPick: !PHONE && !!COPY.gguf, PHONE, model, lim, crashed: () => +prefs().crashed || 0, prefs, setPrefs, support, cached, load, remove, warm, chat, ask, context, messages,
    on: () => !!prefs().on, loaded: () => onCard() ? !!engine : !!cpu && cpu.model === model().key, busy: () => busy || !!loading, _fill: fill // for the tests
  };
})();
