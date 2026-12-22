// Wellness: nightly sleep, sleep HRV and resting heart rate pulled from COROS, trended with rolling averages.
(function () {
  const $ = id => document.getElementById(id);
  const DAY = 864e5;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const { today } = window.RF;
  const addD = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * DAY);
  const ymd = d => d.replace(/-/g, '');
  const gap = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
  // COROS sometimes returns the text JSON-encoded (wrapped in quotes with literal \n); decode it
  const unq = t => { t = String(t == null ? '' : t); const s = t.trim(); if (s[0] === '"' && s[s.length - 1] === '"') { try { const v = JSON.parse(s); if (typeof v === 'string') return v; } catch (e) {} } if (!/\n/.test(t) && /\\n/.test(t)) return t.replace(/\\n/g, '\n').replace(/\\"/g, '"'); return t; };
  const txt = r => unq(typeof r === 'string' ? r : (r && (r.text || (Array.isArray(r.content) && r.content.map(c => unq(c.text || '')).join('\n')))) || JSON.stringify(r || ''));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const mins = s => { if (!s) return null; const h = /(\d+)\s*h/.exec(s), m = /(\d+)\s*min/.exec(s); if (!h && !m) return null; return (h ? +h[1] * 60 : 0) + (m ? +m[1] : 0); };

  // ---------- parsers (COROS MCP answers are text) ----------
  function parseHrv(t) {
    const out = []; const head = String(t).split(/Sleep HRV Time Series/i)[0];
    const re = /(\d{4}-\d{2}-\d{2}):\s*\n([\s\S]*?)(?=\n\d{4}-\d{2}-\d{2}:|\n\s*\n|$)/g; let m;
    while ((m = re.exec(head))) {
      const b = m[2]; const a = /HRV Avg:\s*(\d+)\s*ms(?:\s*[—–-]\s*([^\n]+))?/.exec(b); if (!a) continue;
      const r = /Normal Range:\s*(\d+)\s*-\s*(\d+)/.exec(b), base = /Baseline:\s*(\d+)/.exec(b);
      out.push({ date: m[1], hrv: +a[1], hrv_eval: (a[2] || '').trim(), hrv_lo: r ? +r[1] : null, hrv_hi: r ? +r[2] : null, hrv_base: base ? +base[1] : null });
    }
    return out;
  }
  function parseSleep(t) {
    const out = [];
    for (const blk of String(t).split(/\n\s*\n/)) {
      const d = /^\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(blk); if (!d) continue;
      const sc = /Sleep Score:\s*(-?\d+)/.exec(blk); const score = sc ? +sc[1] : null;
      if (/not available/i.test(blk) && !score) continue;
      const g = re => { const x = re.exec(blk); return x ? x[1] : null; };
      const main = mins(g(/Main Sleep(?: \(asleep\))?:\s*([^\n]+)/)), daily = mins(g(/Daily Sleep:\s*([^\n(]+)/));
      const pct = k => { const v = g(new RegExp(k + ' Ratio:\\s*(\\d+)%')); return v == null ? null : +v; };
      out.push({ date: d[1], sleep_min: main != null ? main : daily, sleep_total: daily, sleep_score: score > 0 ? score : null, deep_pct: pct('Deep Sleep'), rem_pct: pct('REM'), awake_min: mins(g(/Awake Time:\s*([^\n]+)/)) });
    }
    return out.filter(r => r.sleep_min != null || r.sleep_score != null);
  }
  // fallbacks for answers whose labels differ (another language or wording): read the numbers by position
  function parseHrvLoose(t) {
    const out = []; let head = String(t); const ts = head.search(/timestamp\s*=/i); if (ts > 0) head = head.slice(0, ts);
    const re = /(\d{4}-\d{2}-\d{2})\s*:?[ \t]*\r?\n([\s\S]*?)(?=\r?\n\s*\d{4}-\d{2}-\d{2}|$)/g; let m;
    while ((m = re.exec(head))) {
      const b = m[2]; if (!/ms/i.test(b)) continue; const n = (b.match(/\d+/g) || []).map(Number); if (!n.length) continue;
      const first = (b.split(/\r?\n/).find(l => /\d/.test(l)) || ''); const ev = (/ms\s*[—–-]\s*(.+)$/.exec(first) || [])[1] || '';
      out.push({ date: m[1], hrv: n[0], hrv_eval: ev.trim(), hrv_lo: n.length >= 4 ? n[1] : null, hrv_hi: n.length >= 4 ? n[2] : null, hrv_base: n.length >= 4 ? n[3] : null });
    }
    return out;
  }
  function parseSleepLoose(t) {
    const out = [];
    for (const blk of String(t).split(/\r?\n\s*\r?\n/)) {
      const lines = blk.split(/\r?\n/).map(l => l.trim()).filter(Boolean); const d = /^(\d{4}-\d{2}-\d{2})$/.exec(lines[0] || ''); if (!d) continue;
      const score = +((/(-?\d+)\s*$/.exec(lines[1] || '') || [])[1]); const durs = []; const dr = /(?:(\d+)\s*h\s*)?(\d+)\s*min/g; let x; while ((x = dr.exec(lines.slice(2).join('\n')))) durs.push((+x[1] || 0) * 60 + +x[2]);
      const pc = (lines.join('\n').match(/(\d+)\s*%/g) || []).map(v => parseInt(v, 10));
      if (!durs.length && !(score > 0)) continue;
      out.push({ date: d[1], sleep_min: durs.length > 1 ? durs[1] : durs[0] != null ? durs[0] : null, sleep_total: durs[0] != null ? durs[0] : null, sleep_score: score > 0 ? score : null, deep_pct: pc.length >= 3 ? pc[0] : null, rem_pct: pc.length >= 3 ? pc[2] : null, awake_min: null });
    }
    return out;
  }
  const readHrv = t => { const a = parseHrv(t); return a.length ? a : parseHrvLoose(t); };
  const readSleep = t => { const a = parseSleep(t); return a.length ? a : parseSleepLoose(t); };
  const DIAGK = 'griffin-wellness-diag'; const diag = {};
  const keep = (tool, args, text) => { try { const k = tool; if (!diag[k] || diag[k].n < 2) { diag[k] = { n: (diag[k] ? diag[k].n : 0) + 1, args, text: String(text).slice(0, 1800) }; localStorage.setItem(DIAGK, JSON.stringify({ at: new Date().toISOString(), lang: navigator.language, diag })); } } catch (e) {} };
  async function ask(tool, args) { const t = txt(await C().call(tool, args)); keep(tool, args, t); return t; }
  function parseRhr(t) { const out = []; const re = /(\d{4}-\d{2}-\d{2}):\s*(\d+)\s*bpm/g; let m; while ((m = re.exec(String(t)))) out.push({ date: m[1], rhr: +m[2] }); return out; }

  // ---------- storage ----------
  let rows = []; // sorted by date
  const byDate = () => new Map(rows.map(r => [r.date, r]));
  async function loadRows() { if (busy) return rows; const v = await GriffinStore.get('ds:wellness'); rows = Array.isArray(v) ? v.slice().sort((a, b) => a.date.localeCompare(b.date)) : []; return rows; }
  async function merge(list, fields) {
    const m = byDate();
    for (const x of list) { const r = m.get(x.date) || { date: x.date }; for (const k of fields) if (k in x) r[k] = x[k]; m.set(x.date, r); }
    rows = [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  const atKey = () => 'griffin-wellness-at-' + (GriffinStore.uid || 'local');

  // ---------- pulling ----------
  let busy = false;
  const C = () => window.GriffinCoros;
  const connected = () => !!(C() && C().connected && C().connected());
  const ERRK = () => 'griffin-wellness-err-' + (GriffinStore.uid || 'local');
  const lastErr = () => { try { return JSON.parse(localStorage.getItem(ERRK()) || 'null'); } catch (e) { return null; } };
  const setErr = m => { try { if (m) localStorage.setItem(ERRK(), JSON.stringify({ m, at: Date.now() })); else localStorage.removeItem(ERRK()); } catch (e) {} };
  const emsg = e => String((e && (e.message || e.code)) || e || 'unknown error').slice(0, 200);
  let stage = '';
  async function pull(from, to, note) {
    if (busy || !connected()) return { ok: false, message: connected() ? 'Already pulling.' : 'Connect COROS in Settings > Connections first.' };
    busy = true; paintStatus();
    const say = t => { stage = t; note(t); paintStatus(); paintBanner(); };
    const errs = [], unread = [];
    const SF = ['sleep_min', 'sleep_total', 'sleep_score', 'deep_pct', 'rem_pct', 'awake_min'], HF = ['hrv', 'hrv_eval', 'hrv_lo', 'hrv_hi', 'hrv_base'];
    const n0 = rows.length;
    try {
      try { if (await GriffinStore.freshen(['wellness'])) { const v = await GriffinStore.get('ds:wellness'); rows = Array.isArray(v) ? v.slice().sort((a, b) => a.date.localeCompare(b.date)) : rows; } } catch (e) { const m = 'Griffin could not reach your account to check for newer data. Try again.'; setErr(m); return { ok: false, message: m }; }
      // each metric on its own so one failure doesn't stop the others
      try { say('Resting heart rate…'); const rd = Math.min(730, gap(from, today()) + 1); await merge(parseRhr(await ask('queryRestingHeartRate', { days: rd })).filter(r => r.date >= from && r.date <= to), ['rhr']); }
      catch (e) { console.error('wellness rhr', e); errs.push('resting HR: ' + emsg(e)); }
      try {
        for (let s = from; s <= to; s = addD(s, 60)) {
          const e = addD(s, 59) < to ? addD(s, 59) : to; say('Sleep ' + s + ' to ' + e + '…');
          const tx = await ask('querySleepOverview', { startDate: ymd(s), endDate: ymd(e) }); const got = readSleep(tx); if (!got.length && /\d{4}-\d{2}-\d{2}/.test(tx) && /\d+\s*h|\d+\s*min/i.test(tx)) unread.push('sleep'); await merge(got, SF); await sleep(250);
        }
      } catch (e) { console.error('wellness sleep', e); errs.push('sleep: ' + emsg(e)); }
      try {
        const n = Math.ceil((gap(from, to) + 1) / 7); let i = 0;
        for (let e = to; e >= from; e = addD(e, -7)) {
          const s = addD(e, -6) > from ? addD(e, -6) : from; i++; say('Sleep HRV ' + i + ' of ' + n + '…');
          const tx = await ask('querySleepHrv', { startDate: ymd(s), endDate: ymd(e) }); const got = readHrv(tx); if (!got.length && /\d+\s*ms/i.test(tx)) unread.push('HRV'); await merge(got, HF); await sleep(250);
          if (i % 8 === 0) await GriffinStore.idbSet('ds:wellness', rows);
        }
      } catch (e) { console.error('wellness hrv', e); errs.push('HRV: ' + emsg(e)); }
      [...new Set(unread)].forEach(k => errs.push(k + ': COROS answered but Griffin could not read the reply (use Copy diagnostics below)'));
      await GriffinStore.set('ds:wellness', rows);
      if (errs.length < 3) localStorage.setItem(atKey(), String(Date.now()));
      setErr(errs.length ? errs.join(' · ') : null);
      window.dispatchEvent(new Event('griffin-data'));
      const got = rows.filter(r => r.date >= from && r.date <= to).length;
      return { ok: !errs.length, message: errs.length ? 'COROS problem with ' + errs.join(' · ') : got ? 'Wellness updated through ' + fmt(to) + ' (' + rows.length + ' days on file).' : 'COROS returned no sleep, HRV or resting HR for ' + fmt(from) + ' to ' + fmt(to) + '.' };
    } finally { busy = false; stage = ''; paintStatus(); paintBanner(); }
  }
  const paintBanner = () => { try { if (window.GriffinHome) window.GriffinHome.draw(); } catch (e) {} };
  async function update(note) { // new days since last pull; if nothing on file, the last 30 days first (quick), then the rest of the year
    await loadRows(); const t = today();
    const lastWith = k => { for (let i = rows.length - 1; i >= 0; i--) if (rows[i][k] != null) return rows[i].date; return null; };
    const lh = lastWith('hrv'), ls = lastWith('sleep_min'), lr = lastWith('rhr');
    const last = lh && ls && lr ? [lh, ls, lr].sort()[0] : null; // the stalest metric decides
    if (last) return pull(addD(last, -3), t, note);
    const r1 = await pull(addD(t, -29), t, note); if (!r1.ok && !rows.length) return r1;
    return pull(addD(t, -364), addD(t, -30), note);
  }
  async function older(note) { await loadRows(); const first = rows.length ? rows[0].date : today(); return pull(addD(first, -365), addD(first, -1), note); }
  function maybeAuto() {
    if (!connected() || busy) return;
    const at = +localStorage.getItem(atKey()) || 0; if (Date.now() - at < 6 * 36e5) return;
    const tk = atKey() + '-try'; if (Date.now() - (+localStorage.getItem(tk) || 0) < 10 * 6e4) return; localStorage.setItem(tk, String(Date.now()));
    update(t => flash(t)).then(r => flash(r.message));
  }

  // ---------- view state ----------
  const VKEY = 'griffin-wellness-view';
  const DEF = { period: '90', roll: '7', pts: true, band: true, sleepBy: 'min', from: '', to: '', show: { sleep: true, hrv: true, rhr: true } };
  let V = (() => { try { return { ...DEF, ...JSON.parse(localStorage.getItem(VKEY) || '{}') }; } catch (e) { return { ...DEF }; } })();
  const saveV = () => { try { localStorage.setItem(VKEY, JSON.stringify(V)); } catch (e) {} };

  const METRICS = {
    sleep: { label: () => V.sleepBy === 'score' ? 'Sleep score' : 'Sleep', key: () => V.sleepBy === 'score' ? 'sleep_score' : 'sleep_min', color: 'var(--c4)', good: 1, f: v => V.sleepBy === 'score' ? Math.round(v) + '' : hm(v), unit: () => V.sleepBy === 'score' ? '' : '' },
    hrv: { label: () => 'Sleep HRV', key: () => 'hrv', color: 'var(--c2)', good: 1, f: v => Math.round(v) + ' ms' },
    rhr: { label: () => 'Resting HR', key: () => 'rhr', color: 'var(--c0)', good: -1, f: v => Math.round(v) + ' bpm' }
  };
  const hm = v => { const m = Math.round(v); return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
  const fmt = d => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  function range() {
    const t = today(), first = rows.length ? rows[0].date : t;
    if (V.period === 'custom') { const f = V.from || addD(t, -89), to = V.to || t; return f <= to ? [f, to] : [to, f]; }
    if (V.period === 'all') return [first, t];
    return [addD(t, -(+V.period - 1)), t];
  }
  // trailing calendar-day rolling mean; needs a third of the window to have data
  function rolling(key, n) {
    const m = byDate(); const out = new Map(); if (!rows.length) return out;
    const need = Math.max(1, Math.floor(n / 3)); let d = rows[0].date; const end = today(); const q = [];
    let sum = 0, cnt = 0;
    while (d <= end) {
      const r = m.get(d); const v = r && r[key] != null ? +r[key] : null; q.push(v); if (v != null) { sum += v; cnt++; }
      if (q.length > n) { const o = q.shift(); if (o != null) { sum -= o; cnt--; } }
      if (cnt >= need) out.set(d, sum / cnt);
      d = addD(d, 1);
    }
    return out;
  }
  const avgIn = (key, a, b) => { let s = 0, c = 0; for (const r of rows) if (r.date >= a && r.date <= b && r[key] != null) { s += +r[key]; c++; } return c ? s / c : null; };

  // ---------- render ----------
  let msgEl = null; const flash = t => { if (!msgEl) msgEl = $('wl-msg'); if (msgEl) msgEl.textContent = t || ''; };
  function paintStatus() {
    const up = $('wl-update'), old = $('wl-older'), st = $('wl-status'); if (!up) return;
    const c = connected(); up.disabled = old.disabled = busy || !c; old.hidden = !rows.length;
    up.textContent = busy ? 'Pulling…' : rows.length ? 'Update from COROS' : 'Pull history from COROS';
    const le = lastErr(); if (st) st.textContent = (busy && stage ? 'Pulling from COROS: ' + stage + ' ' : '') + (!busy && le ? 'Last pull had a problem (' + le.m + '). ' : '') + (!c ? 'Connect COROS in Settings > Connections to pull sleep, HRV and resting heart rate.' : rows.length ? rows.length + ' days on file, ' + fmt(rows[0].date) + ' to ' + fmt(rows[rows.length - 1].date) + '.' : 'No wellness data yet. The first pull takes about a minute for a year of nights.');
  }
  function controls() {
    const set = (id, v) => { const el = $(id); if (!el) return; if (el.type === 'checkbox') el.checked = !!v; else el.value = v; };
    set('wl-period', V.period); set('wl-roll', V.roll); set('wl-pts', V.pts); set('wl-band', V.band); set('wl-sleepby', V.sleepBy);
    set('wl-from', V.from); set('wl-to', V.to); $('wl-custom').hidden = V.period !== 'custom';
    for (const k of Object.keys(METRICS)) set('wl-show-' + k, V.show[k]);
  }
  function kpis(a, b) {
    const box = $('wl-kpis'); if (!box) return; box.replaceChildren();
    const len = gap(a, b) + 1, pa = addD(a, -len), pb = addD(a, -1);
    for (const [k, M] of Object.entries(METRICS)) {
      const key = M.key(); const cur = avgIn(key, a, b), prev = avgIn(key, pa, pb);
      const last = [...rows].reverse().find(r => r[key] != null);
      const el = document.createElement('div'); el.className = 'rf-kpi';
      const lab = document.createElement('span'); lab.className = 'lab'; lab.textContent = M.label() + ', period average';
      const val = document.createElement('span'); val.className = 'val'; val.textContent = cur == null ? '—' : M.f(cur);
      const det = document.createElement('span'); det.className = 'det';
      if (cur != null && prev != null) { const diff = cur - prev; det.textContent = (diff >= 0 ? '+' : '−') + (key === 'sleep_min' ? hm(Math.abs(diff)) : Math.abs(diff).toFixed(1)) + ' vs prior ' + len + ' days'; }
      else det.textContent = 'No prior period to compare';
      if (last) det.textContent += ' · latest ' + M.f(last[key]) + ' (' + new Date(last.date + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ')';
      el.append(lab, val, det); box.append(el);
    }
  }
  function draw() {
    const pane = $('wellness'); if (!pane || pane.hidden) return;
    controls(); paintStatus(); pane.classList.toggle('wl-empty', !rows.length);
    const box = $('wl-charts'); if (!box) return; box.classList.remove('dash-skeleton');
    const [a, b] = range(); kpis(a, b);
    const n = +V.roll; const show = Object.keys(METRICS).filter(k => V.show[k]);
    box.replaceChildren();
    if (!rows.length) { const p = document.createElement('p'); p.className = 'rf-note'; if (!connected()) return; p.textContent = 'Nothing pulled yet. Choose Pull history from COROS above.'; box.append(p); return; }
    const x0 = Date.parse(a + 'T00:00:00Z'), x1 = Date.parse(b + 'T00:00:00Z');
    const W = Math.max(280, box.clientWidth || 600), H = 150, ml = 52, mr = 14, mt = 10, mb = 22;
    const x = d3.scaleUtc().domain([x0, x1]).range([ml, W - mr]);
    const charts = [];
    for (const k of show) {
      const M = METRICS[k], key = M.key();
      const pts = rows.filter(r => r.date >= a && r.date <= b && r[key] != null).map(r => ({ t: Date.parse(r.date + 'T00:00:00Z'), v: +r[key], r }));
      const roll = n > 1 ? rolling(key, n) : null;
      const rl = roll ? [...roll].filter(([d]) => d >= a && d <= b).map(([d, v]) => ({ t: Date.parse(d + 'T00:00:00Z'), v })) : [];
      const band = k === 'hrv' && V.band ? rows.filter(r => r.date >= a && r.date <= b && r.hrv_lo != null).map(r => ({ t: Date.parse(r.date + 'T00:00:00Z'), lo: r.hrv_lo, hi: r.hrv_hi })) : [];
      const vals = [...pts.map(p => p.v), ...rl.map(p => p.v), ...band.flatMap(p => [p.lo, p.hi])];
      const wrap = document.createElement('div'); wrap.className = 'wl-chart';
      const h4 = document.createElement('div'); h4.className = 'wl-ch'; h4.innerHTML = '<span class="dot"></span>'; h4.querySelector('.dot').style.background = M.color;
      const t = document.createElement('span'); t.textContent = M.label() + (n > 1 ? ' · ' + n + '-day average' : ''); h4.append(t); wrap.append(h4); box.append(wrap);
      if (!vals.length) { const p = document.createElement('p'); p.className = 'rf-note'; p.textContent = 'No data in this period.'; wrap.append(p); continue; }
      let lo = d3.min(vals), hi = d3.max(vals); const pad = (hi - lo) * 0.12 || (key === 'sleep_min' ? 30 : 3);
      const y = d3.scaleLinear().domain([lo - pad, hi + pad]).nice(4).range([H - mb, mt]);
      const svg = d3.select(wrap).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('height', H).attr('class', 'wl-svg');
      svg.append('g').attr('class', 'wl-grid').selectAll('line').data(y.ticks(4)).join('line').attr('x1', ml).attr('x2', W - mr).attr('y1', d => y(d)).attr('y2', d => y(d));
      svg.append('g').attr('class', 'wl-axis').attr('transform', `translate(${ml - 6},0)`).selectAll('text').data(y.ticks(4)).join('text').attr('x', 0).attr('y', d => y(d) + 4).attr('text-anchor', 'end').text(d => key === 'sleep_min' ? (d / 60).toFixed(d % 60 ? 1 : 0) + 'h' : d);
      svg.append('g').attr('class', 'wl-axis').attr('transform', `translate(0,${H - 4})`).selectAll('text').data(x.ticks(Math.max(2, Math.floor(W / 110)))).join('text').attr('x', d => x(d)).attr('text-anchor', 'middle').text(d => d3.utcFormat(x1 - x0 > 400 * DAY ? '%b %Y' : '%-d %b')(d));
      if (band.length) svg.append('path').attr('class', 'wl-band').attr('d', d3.area().curve(d3.curveStepAfter).x(p => x(p.t)).y0(p => y(p.lo)).y1(p => y(p.hi))(band));
      if (V.pts || !rl.length) svg.append('g').selectAll('circle').data(pts).join('circle').attr('cx', p => x(p.t)).attr('cy', p => y(p.v)).attr('r', pts.length > 200 ? 1.6 : 2.4).attr('fill', M.color).attr('opacity', rl.length ? 0.35 : 0.9);
      if (!rl.length && pts.length > 1) svg.append('path').attr('fill', 'none').attr('stroke', M.color).attr('stroke-width', 1.2).attr('opacity', .6).attr('d', d3.line().x(p => x(p.t)).y(p => y(p.v))(pts));
      if (rl.length) svg.append('path').attr('fill', 'none').attr('stroke', M.color).attr('stroke-width', 2.2).attr('d', d3.line().curve(d3.curveMonotoneX).x(p => x(p.t)).y(p => y(p.v))(rl));
      const cross = svg.append('line').attr('class', 'wl-cross').attr('y1', mt).attr('y2', H - mb).attr('opacity', 0);
      charts.push({ svg, cross, k, key, roll, M });
    }
    // shared readout + crosshair
    const read = $('wl-read');
    const hover = t => {
      const d = iso(t); const r = byDate().get(d) || {};
      const parts = [fmt(d)];
      for (const c of charts) { const v = r[c.key], av = c.roll && c.roll.get(d); parts.push(c.M.label() + ' ' + (v != null ? c.M.f(v) : '—') + (av != null ? ' (avg ' + c.M.f(av) + ')' : '')); c.cross.attr('x1', x(t)).attr('x2', x(t)).attr('opacity', 1); }
      if (r.hrv_eval) parts.push('COROS: ' + r.hrv_eval);
      read.textContent = parts.join(' · ');
    };
    const leave = () => { charts.forEach(c => c.cross.attr('opacity', 0)); read.textContent = 'Hover or tap a chart to read a day.'; };
    for (const c of charts) {
      c.svg.append('rect').attr('x', ml).attr('y', 0).attr('width', W - ml - mr).attr('height', H).attr('fill', 'transparent')
        .on('pointermove', ev => { const [px] = d3.pointer(ev); const t = Math.round(x.invert(px) / DAY) * DAY; if (t >= x0 && t <= x1) hover(t); })
        .on('pointerleave', leave);
    }
    leave();
  }

  // ---------- wiring ----------
  function wire() {
    const pane = $('wellness'); if (!pane || pane.dataset.wired) return; pane.dataset.wired = '1';
    const on = (id, ev, fn) => { const el = $(id); if (el) el.addEventListener(ev, fn); };
    on('wl-period', 'change', e => { V.period = e.target.value; saveV(); draw(); });
    on('wl-roll', 'change', e => { V.roll = e.target.value; saveV(); draw(); });
    on('wl-pts', 'change', e => { V.pts = e.target.checked; saveV(); draw(); });
    on('wl-band', 'change', e => { V.band = e.target.checked; saveV(); draw(); });
    on('wl-sleepby', 'change', e => { V.sleepBy = e.target.value; saveV(); draw(); });
    on('wl-from', 'change', e => { V.from = e.target.value; saveV(); draw(); });
    on('wl-to', 'change', e => { V.to = e.target.value; saveV(); draw(); });
    for (const k of Object.keys(METRICS)) on('wl-show-' + k, 'change', e => { V.show = { ...V.show, [k]: e.target.checked }; saveV(); draw(); });
    on('wl-update', 'click', async () => { const r = await update(t => flash(t)); flash(r.message); draw(); });
    on('wl-diag', 'click', async () => { const d = localStorage.getItem(DIAGK) || 'No COROS replies recorded yet. Press Update from COROS first.'; try { await navigator.clipboard.writeText(d); flash('Diagnostics copied. Paste them to Claude.'); } catch (e) { const ta = document.createElement('textarea'); ta.value = d; ta.className = 'wl-diag-ta'; $('wl-charts').before(ta); ta.select(); flash('Select all in the box and copy.'); } });
    on('wl-older', 'click', async () => { const r = await older(t => flash(t)); flash(r.message); draw(); });
    let rt = 0; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(draw, 150); });
  }
  const refresh = () => loadRows().then(() => { wire(); draw(); });
  if (window.dash) dash.onData(() => refresh());
  window.addEventListener('rf-tab', () => { draw(); maybeAuto(); });
  window.addEventListener('hashchange', () => setTimeout(draw, 0));
  setTimeout(() => { refresh(); maybeAuto(); }, 0);
  setTimeout(maybeAuto, 6000);

  window.GriffinWellness = { diag: () => localStorage.getItem(DIAGK), parseHrvLoose, parseSleepLoose, status: () => ({ busy, stage, connected: connected(), err: lastErr(), n: rows.length }), parseHrv, parseSleep, parseRhr, update, older, rolling: (k, n) => rolling(k, n), rows: () => rows, _set: r => { rows = r; } };
})();
