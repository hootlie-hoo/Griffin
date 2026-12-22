// Session detail: open any run or lift for charts, laps, zones and best efforts (intervals.icu-style).
// Streams come from the activity's FIT file and laps from COROS, fetched when you open it and kept on this device.
(function () {
  const { h, fmtD, hms } = window.RF;
  const $ = id => document.getElementById(id);
  const MI = 1609.344;
  const D = n => { const d = dash.data(n); return d && d.status === 'ok' ? d.data : []; };
  const S = () => (window.GriffinStore ? GriffinStore.settings() : {});
  const fpace = s => { if (!(s > 0) || !isFinite(s)) return '—'; s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const kmPace = t => { const m = String(t || '').match(/(\d+):(\d+)/); return m ? +m[1] * 60 + +m[2] : 0; };
  const n1 = v => (Math.round(v * 10) / 10).toFixed(1);
  const n0 = v => String(Math.round(v));
  const COL = { pace: '#2563eb', hr: '#dc2626', alt: '#78716c', cad: '#9333ea', power: '#d97706', temp: '#0891b2' };
  const ZC = ['#9ca3af', '#3b82f6', '#22c55e', '#f59e0b', '#ef4444'];

  // ---------- HR and pace zones ----------
  function hrZones() {
    const st = S(), yr = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), mx = D('activities').filter(a => a.date >= yr).map(a => +a.max_hr).filter(v => v > 120 && v < 230).sort((x, y) => x - y);
    const rest = +st.rest_hr || 50, max = +st.max_hr || (mx.length >= 5 ? mx[mx.length - 2] : 190);
    const at = p => Math.round(rest + (max - rest) * p);
    return { rest, max, edges: [at(0.6), at(0.7), at(0.8), at(0.9)], names: ['Z1 Recovery', 'Z2 Aerobic', 'Z3 Tempo', 'Z4 Threshold', 'Z5 Max'] };
  }
  const zoneOf = (v, edges) => { let z = 0; while (z < edges.length && v >= edges[z]) z++; return z; };
  function paceZones() {
    const P = window.Plan && Plan.paces ? Plan.paces() : null; if (!P) return null;
    const k = ['E', 'M', 'T', 'I', 'R']; const mid = (a, b) => (P[a] + P[b]) / 2;
    // edges in s/mi from slowest to fastest; a pace slower than the first edge is Easy
    return { edges: [mid('E', 'M'), mid('M', 'T'), mid('T', 'I'), mid('I', 'R')], names: ['Easy', 'Marathon', 'Threshold', 'Interval', 'Repetition'], P, k };
  }
  const paceZoneOf = (s, Z) => { let z = 0; while (z < Z.edges.length && s <= Z.edges[z]) z++; return z; };

  // ---------- data: find the activity and fetch its detail ----------
  const actFor = id => { id = String(id || ''); const base = id.split('_')[0]; return D('activities').find(a => a.id === id || String(a.id).split('_')[0] === base) || null; };
  const runFor = id => { const base = String(id || '').split('_')[0]; return D('runs').find(r => String(r.id).split('_')[0] === base) || null; };
  let worker = null;
  const decode = bytes => new Promise((res, rej) => {
    worker = worker || new Worker(GriffinStore.WORKER);
    const w = worker; const done = e => { const m = e.data; if (m.type === 'done') { w.removeEventListener('message', done); res(m.result); } else if (m.type === 'error') { w.removeEventListener('message', done); rej(new Error(m.message)); } };
    w.addEventListener('message', done); w.postMessage({ type: 'detail', bytes }, [bytes]);
  });
  const b64 = s => { const bin = atob(s); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  const ymd = d => d.replace(/-/g, '');
  const toSec = t => { const [hh, mm] = String(t || '').split(':').map(Number); return (hh || 0) * 3600 + (mm || 0) * 60; };
  async function resolveRef(a) {
    const C = window.GriffinCoros; const recs = C.parseRecords(C.text(await C.call('querySportRecords', { startDate: ymd(a.date), endDate: ymd(a.date), limit: 20 })));
    const base = String(a.id).split('_')[0]; let r = recs.find(x => x.id === base);
    if (!r) { const want = toSec(a.start); const same = recs.filter(x => x.date === a.date && x.sport === a.sport); r = same.sort((x, y) => Math.abs(toSec(x.start) - want) - Math.abs(toSec(y.start) - want))[0]; }
    return r ? { labelId: r.id, sportType: r._st } : null;
  }
  async function fitBytes(ref) {
    const C = window.GriffinCoros;
    try {
      const res = await C.call('downloadActivityFitFiles', { labelId: ref.labelId, sportType: ref.sportType });
      for (const c of (res && res.content) || []) {
        const blob = (c.resource && c.resource.blob) || c.blob || (c.type === 'binary' && c.data);
        if (blob) return b64(blob);
        const uri = (c.resource && c.resource.uri) || c.uri; if (uri && /^https:/.test(uri)) { const r = await fetch(uri); if (r.ok) return await r.arrayBuffer(); }
      }
    } catch (e) { console.warn('fit download', e); }
    const t = C.text(await C.call('queryActivityFitFileDownloadUrls', { labelId: ref.labelId, sportType: ref.sportType }));
    const url = (t.match(/https:\/\/\S+\.fit/) || [])[0]; if (!url) throw new Error('COROS sent no file');
    const r = await fetch(url); if (!r.ok) throw new Error('file download ' + r.status); return await r.arrayBuffer();
  }
  const parseJSON = t => { try { return JSON.parse(t); } catch (e) { const i = t.indexOf('{'); try { return i >= 0 ? JSON.parse(t.slice(i)) : null; } catch (e2) { return null; } } };
  const parseKV = t => { const o = {}; String(t || '').split('\n').forEach(l => { const m = l.match(/^\s*([A-Za-z][A-Za-z /]+?):\s*(.+)$/); if (m) o[m[1].trim()] = m[2].trim(); }); return o; };
  async function fetchDetail(a, force, note) {
    const key = 'fd:' + String(a.id).split('_')[0];
    if (!force) { const c = await GriffinStore.get(key); if (c && c.v === 2) return c; }
    const C = window.GriffinCoros; if (!C || !C.connected()) return null;
    note('Finding it on COROS…'); const ref = await resolveRef(a); if (!ref) return { none: true };
    const out = { v: 2, ref, at: Date.now() };
    note('Getting laps…');
    try { out.laps = parseJSON(C.text(await C.call('queryActivityLapData', ref))); } catch (e) { out.lapErr = String(e.message || e); }
    try { out.coros = parseKV(C.text(await C.call('getActivityDetail', ref))); } catch (e) {}
    note('Getting heart rate, pace and the rest…');
    try { const d = await decode(await fitBytes(ref)); if (d) Object.assign(out, d); else out.fitErr = 'file could not be read'; } catch (e) { out.fitErr = String(e.message || e); }
    if (out.streams || out.laps) await GriffinStore.set(key, out);
    return out;
  }

  // ---------- stream maths ----------
  function prep(det) {
    const s = det.streams || {}; const t = s.t || []; const n = t.length;
    const pace = s.speed ? s.speed.map(v => v > 0.6 ? MI / v : null) : null;
    return { t, n, dist: s.dist || null, hr: s.hr || null, speed: s.speed || null, pace, alt: s.alt || null, cad: s.cad || null, power: s.power || null, temp: s.temp || null, lat: s.lat || null, lon: s.lon || null };
  }
  function smooth(arr, t, win) {
    if (!arr || win <= 1) return arr; const out = new Array(arr.length); let j = 0, sum = 0, cnt = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] != null) { sum += arr[i]; cnt++; }
      while (t[i] - t[j] >= win) { if (arr[j] != null) { sum -= arr[j]; cnt--; } j++; }
      out[i] = cnt ? sum / cnt : null;
    }
    return out;
  }
  function bestDist(st, meters) { // fastest time over a distance
    const d = st.dist, t = st.t; if (!d) return null; let j = 0, best = Infinity, at = -1;
    for (let i = 0; i < d.length; i++) { if (d[i] == null) continue; while (j < i && (d[j] == null || d[i] - d[j] >= meters)) { if (d[j] != null && d[i] - d[j] >= meters) { const dt = t[i] - t[j]; if (dt < best) { best = dt; at = j; } } j++; } }
    return isFinite(best) ? { sec: best, at } : null;
  }
  function peakAvg(arr, t, secs) {
    if (!arr) return null; let j = 0, sum = 0, cnt = 0, best = -Infinity;
    for (let i = 0; i < arr.length; i++) { if (arr[i] != null) { sum += arr[i]; cnt++; } while (t[i] - t[j] >= secs) { if (arr[j] != null) { sum -= arr[j]; cnt--; } j++; } if (t[i] - t[0] >= secs - 1 && cnt) best = Math.max(best, sum / cnt); }
    return isFinite(best) ? best : null;
  }
  function timeIn(arr, t, edges, fn) {
    const out = new Array(edges.length + 1).fill(0); if (!arr) return out;
    for (let i = 1; i < arr.length; i++) { const dt = Math.min(10, t[i] - t[i - 1]); const v = arr[i]; if (v == null || dt <= 0) continue; out[fn(v)] += dt; }
    return out;
  }
  function decoupling(st) { // Pa:HR, first half vs second half of moving time
    if (!st.hr || !st.speed) return null; const idx = []; for (let i = 0; i < st.n; i++) if (st.speed[i] > 1 && st.hr[i] > 0) idx.push(i);
    if (idx.length < 600) return null; const half = Math.floor(idx.length / 2);
    const ef = arr => { let s = 0, hsum = 0; arr.forEach(i => { s += st.speed[i]; hsum += st.hr[i]; }); return s / hsum; };
    const a = ef(idx.slice(0, half)), b = ef(idx.slice(half)); return (a - b) / a * 100;
  }
  function trimp(st, Z) { // same heart-rate load model as Griffin's fitness line, second by second
    if (!st.hr) return null; let L = 0;
    for (let i = 1; i < st.n; i++) { const dt = Math.min(10, st.t[i] - st.t[i - 1]); const hr = st.hr[i]; if (!(hr > 0) || dt <= 0) continue; const x = Math.max(0, Math.min(1, (hr - Z.rest) / (Z.max - Z.rest))); L += 0.551 * (dt / 60) * x * 0.64 * Math.exp(3.1 * x); }
    return L;
  }
  // HR lags on short reps: laps at T pace and faster (from the classifier, run row qlaps) are lifted to their pace intensity,
  // as in the fitness line (calcs.js), so an interval session isn't scored like an easy run.
  // If the stored row has no fast laps yet (not scored from laps since a hand-typed type or a cut-short refresh), build them
  // here from the COROS laps with the classifier's rule (lap at >= 85% of VDOT pace), so this page never shows HR-only.
  const vo2 = v => -4.6 + 0.182258 * v + 0.000104 * v * v;
  function lapsQ(r, det) {
    const V = +(r && r.vdot) || (() => { const R = D('runs'); for (let i = R.length - 1; i >= 0; i--) if (+R[i].vdot > 0) return +R[i].vdot; return 0; })();
    const L = det ? (corosLaps(det, 2) || fitLaps(det)) : []; if (!(V > 30) || !L.length) return '';
    return L.filter(l => l.t >= 30 && l.d / MI >= 0.03 && l.hr > 0).map(l => ({ l, v: l.d / (l.t / 60) })).filter(o => vo2(o.v) / V >= 0.85)
      .map(({ l, v }) => Math.round(l.t) + ',' + Math.round(l.hr) + ',' + Math.min(1.1, (vo2(v) - 3.5) / (V - 3.5)).toFixed(3)).join(';');
  }
  function paceBoost(r, Z, det) {
    const q = (r && r.qlaps) || (r && r.type !== 'Race' ? lapsQ(r, det) : ''); if (!q) return 0;
    const f = x => x * 0.64 * Math.exp(3.1 * x), xh = hr => Math.max(0, Math.min(1, (hr - Z.rest) / (Z.max - Z.rest)));
    return String(q).split(';').reduce((s, l) => { const [t, hr, xp] = l.split(',').map(Number); return s + (t > 0 && hr > 0 ? 0.551 * t / 60 * Math.max(0, f(xp) - f(xh(hr))) : 0); }, 0);
  }

  // ---------- COROS laps ----------
  function corosLaps(det, type) {
    const g = det.laps && det.laps.lapGroups ? det.laps.lapGroups.find(x => x.type === type) : null; if (!g) return null;
    return g.laps.map(l => ({ i: l.lapIndex, d: (+l.distance || 0) / 100, t: +l.time || 0, end: +l.totalLength || 0, pace: l.distance ? (+l.time) / ((+l.distance / 100) / MI) : null, hr: +l.avgHr || null, maxHr: +l.maxHr || null, power: +l.avgPower || null, cad: +l.avgCadence || null, stride: l.avgStrideLength ? +l.avgStrideLength / 100 : null, gct: +l.groundTime || null, up: l.elevGain != null ? +l.elevGain : null, gap: +l.adjustedPace ? +l.adjustedPace * 1.609344 : null, name: l.exerciseNameKey || '', reps: +l.reps || 0, kcal: +l.calories || 0, sets: +l.sets || 0 }));
  }
  function fitLaps(det) {
    return (det.laps && Array.isArray(det.laps) ? det.laps : []).map((l, k) => ({ i: k + 1, d: l.d || 0, t: l.t || 0, start: l.start, pace: l.d > 50 ? l.t / (l.d / MI) : null, hr: l.hr, maxHr: l.maxHr, power: l.power, cad: l.cad && l.cad < 120 ? l.cad * 2 : l.cad, up: l.asc }));
  }

  // ---------- shown in Griffin's sheet (over whichever tab you're on) ----------
  let cur = null;
  const pane = () => $('session');
  const show = sport => { window.RF.show('session', sport); };
  const close = () => window.RF.back();
  window.addEventListener('rf-tab', () => { const p = pane(); if (p && p.hidden) cur = null; });
  const kpi = (lab, val, unit, det) => h('div', { class: 'sd-k' }, h('span', { class: 'sd-kl', text: lab }), h('span', { class: 'sd-kv' }, val, unit ? h('small', { text: ' ' + unit }) : null), det ? h('span', { class: 'sd-kd', text: det }) : null);
  const card = (title, eyebrow, ...kids) => h('section', { class: 'rf-card sd-card' }, h('div', { class: 'rf-card-h' }, h('div', null, eyebrow ? h('p', { class: 'eyebrow', text: eyebrow }) : null, h('h3', { text: title }))), ...kids);

  async function open(id, opt) {
    opt = opt || {}; const a = actFor(id); show(opt.lift || (a && a.sport === 'training') ? 'lift' : 'run');
    if (!a) { cur = { a: { date: '', id: '' } }; pane().replaceChildren(head('Session', ''), h('p', { class: 'rf-note', text: 'This activity isn\'t in your data yet. Refresh from COROS and try again.' })); return; }
    cur = { a, r: runFor(a.id), lift: opt.lift || null };
    paint(null, 'Loading…');
    try {
      const det = await fetchDetail(a, opt.force, t => { if (cur && cur.a === a) paint(null, t); });
      if (!cur || cur.a !== a) return;
      if (det && det.none) return paint(null, 'COROS has no watch recording for this session, so there\'s no heart rate or laps.');
      paint(det, det ? '' : (window.GriffinCoros && GriffinCoros.connected() ? '' : 'Connect COROS in Settings > Connections to load heart rate, pace and laps for this session.'));
    } catch (e) { if (cur && cur.a === a) paint(null, 'Couldn\'t load the detail: ' + (e.message || e) + '.'); }
  }
  function openLift(date, plan) {
    const a = D('activities').filter(x => x.date === date && x.sport === 'training').sort((x, y) => (+y.duration_s || 0) - (+x.duration_s || 0))[0];
    if (a) return open(a.id, { lift: plan || { date } });
    show('lift'); cur = { a: { date, sport: 'training', activity: 'Strength', id: '' }, lift: plan || { date } }; paint(null, 'No watch activity on this day, so there\'s no heart rate. Sets are from your log.');
  }

  function head(title, sub, a) {
    const re = a && a.id && window.GriffinCoros && GriffinCoros.connected() ? h('button', { class: 'tb-btn', type: 'button', text: 'Reload from COROS', onclick: () => open(a.id, { force: true, lift: cur && cur.lift }) }) : null;
    return h('div', { class: 'sd-headwrap' }, h('div', { class: 'rf-card sd-hero' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: sub }), h('h3', { text: title })), re)));
  }
  const TY = { E: 'Easy run', T: 'Threshold run', M: 'Marathon pace run', I: 'Intervals', R: 'Reps', L: 'Long run', Race: 'Race' };

  // How Griffin classified the run, and a one-tap correction that later refreshes leave alone.
  function typeRow(r) {
    const sel = h('select', { class: 'sd-type', 'aria-label': 'Run type' }, ...['E', 'M', 'T', 'I', 'R', 'Race'].map(k => h('option', { value: k, text: TY[k] || k })));
    sel.value = r.type;
    sel.addEventListener('change', async () => {
      try { await GriffinStore.freshen(['runs']); } catch (e) { sel.value = r.type; if (window.RF && RF.toast) RF.toast('Not saved: Griffin could not reach your account. Try again.'); return; }
      const rows = (await GriffinStore.get('ds:runs')) || []; const x = rows.find(y => String(y.id) === String(r.id)); if (!x) return;
      x.type = sel.value; x.type_manual = '1'; r.type = sel.value; r.type_manual = '1';
      await GriffinStore.set('ds:runs', rows); window.dispatchEvent(new Event('griffin-data'));
      if (window.RF && RF.toast) RF.toast('Saved as ' + (TY[sel.value] || sel.value) + '.');
      const t = document.querySelector('.sd-hero h3'); if (t) t.textContent = TY[sel.value] || sel.value;
    });
    const why = +r.type_manual ? 'Set by you' : /^(Provisional|From COROS refresh, provisional)/.test(r.work || '') ? r.work : r.work ? 'From laps: ' + r.work : 'From laps';
    const whyV = !+r.type_manual && +r.vdot > 0 ? ' · paces judged at VDOT ' + (+r.vdot).toFixed(1) + (r.vdot_src ? ' (' + r.vdot_src + ')' : '') : '';
    return h('div', { class: 'sd-typerow' }, h('label', null, h('span', { text: 'Type' }), sel), h('span', { class: 'rf-note', text: why + whyV }));
  }

  function paint(det, msg) {
    const { a, r } = cur; const isRun = a.sport === 'running'; const isLift = a.sport === 'training' || !!cur.lift;
    const title = isRun ? (r && TY[r.type]) || a.activity || 'Run' : isLift ? (cur.lift && cur.lift.title) || 'Strength' : a.activity || 'Activity';
    const sub = [fmtD(a.date, '%a %-d %b %Y'), a.start, isRun ? a.activity : ''].filter(Boolean).join(' · ');
    const body = h('div', { class: 'sd-body' });
    if (msg) body.appendChild(h('p', { class: 'sd-msg', role: 'status', text: msg }));
    if (isRun && r) body.appendChild(typeRow(r));
    const st = det && det.streams ? prep(det) : null;
    if (det && det.fitErr && !st) body.appendChild(h('p', { class: 'rf-note', text: 'Heart rate and pace streams didn\'t load (' + det.fitErr + '). Laps below are from COROS.' }));
    body.appendChild(kpis(a, r, det, st, isRun));
    if (isLift) liftView(body, a, det, st);
    else {
      if (st && st.n > 10) body.appendChild(charts(st, det, isRun));
      const L = lapsCard(det, st, isRun); if (L) body.appendChild(L);
      if (st && st.n > 10) { body.appendChild(zonesCard(st, isRun)); if (isRun) body.appendChild(bestCard(st)); body.appendChild(metricsCard(st, det, isRun)); if (st.lat && st.lon) body.appendChild(mapCard(st)); }
      else if (r && !det) body.appendChild(repsFallback(r));
    }
    const hd = head(title, sub, a); const hero = hd.querySelector('.sd-hero'); const k = body.querySelector('.sd-kpis'); if (k && hero) hero.appendChild(k); pane().replaceChildren(hd, body);
  }

  function kpis(a, r, det, st, isRun) {
    const se = (det && det.session) || {}; const co = (det && det.coros) || {}; const Z = hrZones();
    const mi = +a.miles || (se.dist ? se.dist / MI : 0); const dur = +a.duration_s || se.timer || 0;
    const k = [];
    if (mi > 0.05) k.push(kpi('Distance', n1(mi), 'mi'));
    if (dur) k.push(kpi('Moving time', hms(dur), '', se.elapsed && se.elapsed - dur > 30 ? hms(se.elapsed) + ' elapsed' : ''));
    if (isRun && mi > 0.1) k.push(kpi('Avg pace', fpace(dur / mi), '/mi', co['Adjusted Pace'] ? 'grade-adjusted ' + fpace(kmPace(co['Adjusted Pace']) * 1.609344) + '/mi' : co['Best Kilometer'] ? 'best km ' + co['Best Kilometer'].replace(' /km', '/km') : ''));
    const ahr = +a.avg_hr || se.hr, mhr = +a.max_hr || se.maxHr;
    if (ahr) k.push(kpi('Heart rate', n0(ahr), 'bpm', mhr ? 'max ' + mhr + ' · ' + Math.round((ahr - Z.rest) / (Z.max - Z.rest) * 100) + '% of reserve' : ''));
    // Same figure as this day's bar on the fitness line: whole-session average HR, plus the pace lift on fast laps for runs.
    const xr = ahr > 0 ? Math.max(0, Math.min(1, (ahr - Z.rest) / (Z.max - Z.rest))) : 0, pb = isRun ? paceBoost(r, Z, det) : 0;
    const hl = ahr > 0 && dur > 0 ? 0.551 * dur / 60 * xr * 0.64 * Math.exp(3.1 * xr) : st ? trimp(st, Z) : null, load = hl ? hl + pb : null; if (load) k.push(kpi('Load', n0(load), '', co['Training Load'] ? 'COROS ' + co['Training Load'] : pb ? 'heart rate + pace on fast laps' : 'heart-rate model'));
    const up = +a.ascent_m || se.asc; if (up && isRun) k.push(kpi('Elevation', n0(up * 3.28084), 'ft', se.desc ? n0(se.desc * 3.28084) + ' ft down' : ''));
    const cad = se.cad || (co['Average Cadence'] ? parseInt(co['Average Cadence']) : 0); if (cad && isRun) k.push(kpi('Cadence', n0(cad), 'spm', co['Average Stride Length'] ? 'stride ' + co['Average Stride Length'] : ''));
    const pw = se.power || (co['Average Power'] ? parseInt(co['Average Power']) : 0); if (pw) k.push(kpi('Power', n0(pw), 'W'));
    if (co['Aerobic TE'] || se.te) k.push(kpi('Training effect', co['Aerobic TE'] || n1(se.te), 'aerobic', (co['Anaerobic TE'] || (se.ate ? n1(se.ate) : '')) ? (co['Anaerobic TE'] || n1(se.ate)) + ' anaerobic' + (co['Training Focus'] ? ' · ' + co['Training Focus'] : '') : ''));
    if (r && +r.easy_mpb) k.push(kpi('Efficiency', (+r.easy_mpb).toFixed(2), 'm/beat', 'easy portion'));
    const kc = +a.calories || se.kcal; if (kc) k.push(kpi('Calories', n0(kc), 'kcal'));
    return h('div', { class: 'sd-kpis' }, ...k);
  }

  // ---------- stacked charts with a shared crosshair ----------
  function charts(st, det, isRun) {
    const box = h('div', { class: 'sd-charts' }); const read = h('div', { class: 'sd-read', 'aria-live': 'off' });
    const V = { x: isRun && st.dist ? 'dist' : 'time', sm: isRun ? 15 : 5, zoom: null, on: { pace: isRun, hr: true, alt: isRun, cad: false, power: false, temp: false } };
    const SER = [['pace', 'Pace', st.pace, v => fpace(v) + '/mi', true], ['hr', 'Heart rate', st.hr, v => n0(v) + ' bpm'], ['alt', 'Elevation', st.alt ? st.alt.map(v => v == null ? null : v * 3.28084) : null, v => n0(v) + ' ft'], ['cad', 'Cadence', st.cad, v => n0(v) + ' spm'], ['power', 'Power', st.power, v => n0(v) + ' W'], ['temp', 'Temperature', st.temp, v => n0(v * 9 / 5 + 32) + '°F']].filter(s => s[2] && s[2].some(v => v != null));
    const chips = h('div', { class: 'chips sd-chips' }, ...SER.map(([k, lab]) => { const b = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!!V.on[k]), text: lab, style: '--sc:' + COL[k], onclick: () => { V.on[k] = !V.on[k]; b.setAttribute('aria-pressed', String(V.on[k])); draw(); } }); return b; }));
    const xsel = st.dist ? h('select', { 'aria-label': 'X axis', onchange: e => { V.x = e.target.value; V.zoom = null; draw(); } }, h('option', { value: 'dist', text: 'By distance', selected: V.x === 'dist' }), h('option', { value: 'time', text: 'By time', selected: V.x === 'time' })) : null;
    const ssel = h('select', { 'aria-label': 'Smoothing', onchange: e => { V.sm = +e.target.value; draw(); } }, ...[[1, 'No smoothing'], [5, '5 s'], [15, '15 s'], [30, '30 s'], [60, '60 s']].map(([v, l]) => h('option', { value: v, text: l, selected: V.sm === v })));
    const reset = h('button', { class: 'tb-btn', type: 'button', text: 'Reset zoom', hidden: true, onclick: () => { V.zoom = null; draw(); } });
    const laps = (corosLaps(det, 2) || fitLaps(det)).filter(l => l.t > 0);
    const lapEnds = []; { let acc = 0; laps.forEach(l => { acc = l.end || acc + l.t; lapEnds.push(acc); }); }
    function draw() {
      box.replaceChildren(); const W = Math.max(300, box.clientWidth || 700); const ml = 46, mr = 12; const w = W - ml - mr;
      const X = V.x === 'dist' ? st.dist.map(v => v == null ? null : v / MI) : st.t.map(v => v / 60);
      let i0 = 0, i1 = st.n - 1; if (V.zoom) { i0 = V.zoom[0]; i1 = V.zoom[1]; } reset.hidden = !V.zoom;
      const xs = d3.scaleLinear([X[i0] || 0, X[i1] || 1], [0, w]);
      const xfmt = v => V.x === 'dist' ? n1(v) + ' mi' : hms(Math.round(v * 60));
      const panels = SER.filter(s => V.on[s[0]]); if (!panels.length) { box.appendChild(h('p', { class: 'rf-note', text: 'Pick a series to plot.' })); return; }
      const PH = innerWidth < 640 ? 96 : 120; const ns = 'http://www.w3.org/2000/svg';
      const svg = d3.select(box).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + (panels.length * (PH + 8) + 24)).attr('class', 'sd-svg');
      const ys = [];
      panels.forEach(([k, lab, arr0, fmt, inv], pi) => {
        const arr = smooth(arr0, st.t, V.sm); const top = pi * (PH + 8) + 4; const g = svg.append('g').attr('transform', 'translate(' + ml + ',' + top + ')');
        const vals = []; for (let i = i0; i <= i1; i++) if (arr[i] != null && X[i] != null) vals.push(arr[i]);
        if (!vals.length) return;
        let lo = d3.quantile(vals.slice().sort((a, b) => a - b), k === 'pace' ? 0.02 : 0), hi = d3.quantile(vals.slice().sort((a, b) => a - b), k === 'pace' ? 0.98 : 1);
        if (k === 'pace') { lo = Math.max(lo * 0.97, 150); hi = Math.min(hi * 1.03, 1200); }
        if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
        const y = d3.scaleLinear(inv ? [hi, lo] : [lo, hi], [PH, 0]).nice(); ys.push({ k, y, arr, fmt, top, lab });
        // lap bands
        if (laps.length > 1 && V.x === 'time') lapEnds.forEach((e, li) => { if (li % 2) return; const s0 = li ? lapEnds[li - 1] / 60 : 0; const x0 = Math.max(0, xs(s0)), x1 = Math.min(w, xs(e / 60)); if (x1 > x0) g.append('rect').attr('x', x0).attr('y', 0).attr('width', x1 - x0).attr('height', PH).attr('fill', 'var(--color-fg)').attr('opacity', 0.035); });
        // HR zone shading
        if (k === 'hr') { const Z = hrZones(); [Z.rest].concat(Z.edges).forEach((e, zi) => { const e2 = zi < 4 ? Z.edges[zi] : Z.max; const ya = y(Math.max(e, lo)), yb = y(Math.min(e2, hi)); if (ya > yb && zi > 0) g.append('rect').attr('x', 0).attr('width', w).attr('y', yb).attr('height', ya - yb).attr('fill', ZC[zi]).attr('opacity', 0.07); }); }
        y.ticks(3).forEach(tv => { g.append('line').attr('x1', 0).attr('x2', w).attr('y1', y(tv)).attr('y2', y(tv)).attr('stroke', 'var(--color-border-line)').attr('stroke-width', 0.6); g.append('text').attr('x', -6).attr('y', y(tv) + 3).attr('text-anchor', 'end').attr('class', 'sd-ax').text(k === 'pace' ? fpace(tv) : n0(k === 'temp' ? tv * 9 / 5 + 32 : tv)); });
        const line = d3.line().defined((d, i) => d != null && X[i + i0] != null).x((d, i) => xs(X[i + i0])).y(d => y(Math.max(Math.min(d, Math.max(lo, hi)), Math.min(lo, hi))));
        const seg = arr.slice(i0, i1 + 1);
        if (k === 'alt') { const area = d3.area().defined((d, i) => d != null && X[i + i0] != null).x((d, i) => xs(X[i + i0])).y0(PH).y1(d => y(d)); g.append('path').attr('d', area(seg)).attr('fill', COL.alt).attr('opacity', 0.25); }
        g.append('path').attr('d', line(seg)).attr('fill', 'none').attr('stroke', COL[k]).attr('stroke-width', 1.4);
        g.append('text').attr('x', 4).attr('y', 11).attr('class', 'sd-pl').attr('fill', COL[k]).text(lab);
      });
      const bottom = panels.length * (PH + 8) + 4; const ax = svg.append('g').attr('transform', 'translate(' + ml + ',' + bottom + ')');
      xs.ticks(innerWidth < 640 ? 4 : 7).forEach(tv => ax.append('text').attr('x', xs(tv)).attr('y', 12).attr('text-anchor', 'middle').attr('class', 'sd-ax').text(V.x === 'dist' ? n1(tv) : hms(Math.round(tv * 60))));
      // crosshair + drag to zoom
      const cross = svg.append('line').attr('y1', 0).attr('y2', bottom).attr('stroke', 'var(--color-fg)').attr('stroke-width', 0.8).attr('opacity', 0);
      const sel = svg.append('rect').attr('y', 0).attr('height', bottom).attr('fill', 'var(--color-fg)').attr('opacity', 0.08).attr('width', 0);
      const dots = ys.map(o => svg.append('circle').attr('r', 3).attr('fill', COL[o.k]).attr('opacity', 0));
      const idxAt = px => { const xv = xs.invert(px - ml); let lo2 = i0, hi2 = i1; while (lo2 < hi2) { const m = (lo2 + hi2) >> 1; if ((X[m] == null ? -Infinity : X[m]) < xv) lo2 = m + 1; else hi2 = m; } return lo2; };
      const pt = e => { const r = svg.node().getBoundingClientRect(); return (e.clientX - r.left) * (W / r.width); };
      let down = null;
      const move = e => {
        const px = Math.max(ml, Math.min(ml + w, pt(e))); const i = idxAt(px); cross.attr('x1', px).attr('x2', px).attr('opacity', 0.5);
        const parts = [xfmt(X[i])]; if (V.x === 'dist') parts.push(hms(st.t[i])); else if (st.dist && st.dist[i] != null) parts.push(n1(st.dist[i] / MI) + ' mi');
        ys.forEach((o, j) => { const v = o.arr[i]; if (v == null) { dots[j].attr('opacity', 0); return; } dots[j].attr('cx', ml + xs(X[i])).attr('cy', o.top + o.y(v)).attr('opacity', 1); parts.push(o.lab + ' ' + o.fmt(v)); });
        read.textContent = parts.join(' · ');
        if (down != null) { const a = Math.min(down, px), b = Math.max(down, px); sel.attr('x', a).attr('width', b - a); }
      };
      svg.on('pointermove', move).on('pointerleave', () => { cross.attr('opacity', 0); dots.forEach(d => d.attr('opacity', 0)); })
        .on('pointerdown', e => { if (e.pointerType === 'mouse') down = pt(e); })
        .on('pointerup', e => { if (down == null) return; const a = Math.min(down, pt(e)), b = Math.max(down, pt(e)); down = null; sel.attr('width', 0); if (b - a > 12) { V.zoom = [idxAt(a), idxAt(b)]; draw(); } });
    }
    cur.zoomTo = (s0, s1) => { const i = st.t.findIndex(t => t >= s0), j = st.t.findIndex(t => t >= s1); V.x = 'time'; if (xsel) xsel.value = 'time'; V.zoom = [Math.max(0, i), j < 0 ? st.n - 1 : j]; draw(); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    const c = card('Streams', 'Hover or drag across a chart to read values' + (matchMedia('(hover:hover)').matches ? '; drag to zoom' : ''), h('div', { class: 'sd-tools' }, chips, h('div', { class: 'sd-sel' }, xsel, ssel, reset)), read, box);
    requestAnimationFrame(draw); let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (box.isConnected) draw(); }, 150); });
    return c;
  }

  // ---------- laps / intervals ----------
  function lapsCard(det, st, isRun) {
    if (!det) return null;
    const groups = []; const L2 = corosLaps(det, 2), L10 = corosLaps(det, 10), LF = fitLaps(det);
    if (L2 && L2.length) groups.push(['Laps', L2]); if (L10 && L10.length > 1) groups.push(['Mile splits', L10]); if (!groups.length && LF.length) groups.push(['Laps', LF]);
    if (!groups.length) return null;
    let gi = 0; const tbl = h('div', { class: 'rf-tbl-wrap sd-tw' }); const bars = h('div', { class: 'sd-bars' });
    const Z = hrZones(), PZ = paceZones();
    function draw() {
      const laps = groups[gi][1].filter(l => l.t > 0); const has = k => laps.some(l => l[k]);
      // interval bars: width = time, height = speed, colour = HR zone
      bars.replaceChildren(); const W = Math.max(300, bars.clientWidth || 700), H = 90; const tot = laps.reduce((s, l) => s + l.t, 0) || 1;
      const sp = laps.map(l => l.pace ? MI / l.pace : 0); const mx = Math.max(...sp, 0.1);
      const svg = d3.select(bars).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H); let x = 0;
      laps.forEach((l, k) => { const bw = l.t / tot * W; const bh = sp[k] / mx * (H - 14); const z = l.hr ? zoneOf(l.hr, Z.edges) : 0; svg.append('rect').attr('x', x + 0.5).attr('y', H - bh).attr('width', Math.max(1, bw - 1)).attr('height', bh).attr('fill', ZC[z]).attr('opacity', 0.85).append('title').text('Lap ' + l.i + ': ' + (l.pace ? fpace(l.pace) + '/mi' : hms(l.t)) + (l.hr ? ' · ' + l.hr + ' bpm' : '')); x += bw; });
      const cols = [['#', l => String(l.i)], ['Distance', l => l.d > 20 ? (l.d / MI).toFixed(2) + ' mi' : ''], ['Time', l => hms(Math.round(l.t))], ['Pace', l => l.pace ? fpace(l.pace) : '', 'pace'], ['GAP', l => l.gap ? fpace(l.gap) : '', 'gap'], ['HR', l => l.hr ? String(l.hr) : '', 'hr'], ['Max HR', l => l.maxHr ? String(l.maxHr) : '', 'maxHr'], ['Power', l => l.power ? l.power + ' W' : '', 'power'], ['Cadence', l => l.cad ? String(l.cad) : '', 'cad'], ['Stride', l => l.stride ? l.stride.toFixed(2) + ' m' : '', 'stride'], ['GCT', l => l.gct ? l.gct + ' ms' : '', 'gct'], ['Climb', l => l.up != null && l.up > 0 ? n0(l.up * 3.28084) + ' ft' : '', 'up']].filter(c => !c[2] || has(c[2]));
      const fast = laps.filter(l => l.pace).map(l => l.pace); const fmin = Math.min(...fast), fmax = Math.max(...fast);
      tbl.replaceChildren(h('table', { class: 'sd-tbl' }, h('thead', null, h('tr', null, ...cols.map(c => h('th', { text: c[0], class: c[0] === '#' ? '' : 'num' })))),
        h('tbody', null, ...laps.map(l => { const pz = PZ && l.pace ? paceZoneOf(l.pace, PZ) : null; const tr = h('tr', { class: st ? 'sd-click' : '', title: st ? 'Zoom the charts to this lap' : '' }, ...cols.map(c => { const td = h('td', { class: c[0] === '#' ? '' : 'num', text: c[1](l) }); if (c[0] === 'Pace' && l.pace && fast.length > 1) td.style.background = 'color-mix(in srgb, ' + COL.pace + ' ' + Math.round((1 - (l.pace - fmin) / Math.max(1, fmax - fmin)) * 28) + '%, transparent)'; if (c[0] === 'Pace' && pz != null) td.title = PZ.names[pz]; return td; }));
          if (st && cur.zoomTo) tr.onclick = () => { const end = l.end || null; const start = l.start != null ? l.start : end != null ? end - l.t : null; if (start != null) cur.zoomTo(start, start + l.t); }; return tr; }))));
    }
    const seg = groups.length > 1 ? h('div', { class: 'seg' }, ...groups.map(([lab], k) => { const b = h('button', { type: 'button', text: lab, 'aria-pressed': String(k === gi), onclick: () => { gi = k; seg.querySelectorAll('button').forEach((x, j) => x.setAttribute('aria-pressed', String(j === gi))); draw(); } }); return b; })) : null;
    requestAnimationFrame(draw);
    return card('Intervals', isRun ? 'Bar width is time, height is speed, colour is heart-rate zone' : 'Laps', seg, bars, tbl);
  }

  // ---------- zones ----------
  function zonesCard(st, isRun) {
    const Z = hrZones(); const kids = [];
    const bars = (title, secs, names, colors, ranges) => { const tot = secs.reduce((a, b) => a + b, 0) || 1; return h('div', { class: 'sd-zone' }, h('p', { class: 'sd-zt', text: title }), ...secs.map((s, i) => h('div', { class: 'sd-zr' }, h('span', { class: 'sd-zn', text: names[i] }), h('span', { class: 'sd-zb' }, h('i', { style: 'width:' + (s / tot * 100).toFixed(1) + '%;background:' + colors[i] })), h('span', { class: 'sd-zv', text: hms(Math.round(s)) + ' · ' + Math.round(s / tot * 100) + '%' }), h('span', { class: 'sd-zx', text: ranges[i] })))); };
    if (st.hr) { const e = Z.edges; kids.push(bars('Heart rate', timeIn(st.hr, st.t, e, v => zoneOf(v, e)), Z.names, ZC, ['< ' + e[0], e[0] + '–' + (e[1] - 1), e[1] + '–' + (e[2] - 1), e[2] + '–' + (e[3] - 1), e[3] + '+'])); }
    const PZ = paceZones();
    if (isRun && st.pace && PZ) { const e = PZ.edges; const sec = timeIn(st.pace, st.t, e, v => paceZoneOf(v, PZ)); kids.push(bars('Pace (from your training paces)', sec, PZ.names, ['#9ca3af', '#22c55e', '#f59e0b', '#ef4444', '#7c3aed'], ['> ' + fpace(e[0]), fpace(e[0]) + '–' + fpace(e[1]), fpace(e[1]) + '–' + fpace(e[2]), fpace(e[2]) + '–' + fpace(e[3]), '< ' + fpace(e[3])])); }
    return card('Time in zones', 'HR zones are % of heart-rate reserve (rest ' + Z.rest + ', max ' + Z.max + '; change in Settings)', h('div', { class: 'sd-zones' }, ...kids));
  }

  // ---------- best efforts ----------
  function bestCard(st) {
    const rows = [];
    [[400, '400 m'], [1000, '1 km'], [MI, '1 mile'], [2 * MI, '2 miles'], [5000, '5K'], [10000, '10K'], [21097.5, 'Half']].forEach(([m, lab]) => { const b = bestDist(st, m); if (b) rows.push([lab, hms(Math.round(b.sec)), fpace(b.sec / (m / MI)) + '/mi']); });
    const pk = [[60, '1 min'], [300, '5 min'], [600, '10 min'], [1200, '20 min'], [3600, '60 min']];
    const hr = st.hr ? pk.map(([s, l]) => [l, peakAvg(st.hr, st.t, s)]).filter(x => x[1]) : [];
    const pw = st.power ? pk.map(([s, l]) => [l, peakAvg(st.power, st.t, s)]).filter(x => x[1]) : [];
    const tb = (head, rws) => h('table', { class: 'sd-tbl' }, h('thead', null, h('tr', null, ...head.map((x, i) => h('th', { text: x, class: i ? 'num' : '' })))), h('tbody', null, ...rws.map(r => h('tr', null, ...r.map((x, i) => h('td', { text: x, class: i ? 'num' : '' }))))));
    const kids = []; if (rows.length) kids.push(tb(['Distance', 'Time', 'Pace'], rows));
    if (hr.length || pw.length) kids.push(tb(['Best average', ...(hr.length ? ['HR'] : []), ...(pw.length ? ['Power'] : [])], pk.filter(([s, l]) => hr.find(x => x[0] === l) || pw.find(x => x[0] === l)).map(([s, l]) => [l, ...(hr.length ? [(hr.find(x => x[0] === l) || [0, 0])[1] ? n0(hr.find(x => x[0] === l)[1]) + ' bpm' : ''] : []), ...(pw.length ? [(pw.find(x => x[0] === l) || [0, 0])[1] ? n0(pw.find(x => x[0] === l)[1]) + ' W' : ''] : [])])));
    return card('Best efforts', 'Fastest stretches inside this run', h('div', { class: 'sd-two' }, ...kids));
  }

  function metricsCard(st, det, isRun) {
    const co = (det && det.coros) || {}; const rows = [];
    const dc = decoupling(st); if (dc != null) rows.push(['Aerobic decoupling (Pa:HR)', n1(dc) + '%', dc < 5 ? 'Under 5%: pace held against heart rate' : 'Heart rate drifted up relative to pace']);
    if (st.hr && st.speed) { let s = 0, hsum = 0, c = 0; for (let i = 0; i < st.n; i++) if (st.speed[i] > 1 && st.hr[i] > 0) { s += st.speed[i]; hsum += st.hr[i]; c++; } if (c) rows.push(['Efficiency factor', (s / hsum * 60).toFixed(2), 'metres per minute per beat while moving']); }
    if (st.speed) { let mv = 0; for (let i = 1; i < st.n; i++) if (st.speed[i] > 0.8) mv += Math.min(10, st.t[i] - st.t[i - 1]); rows.push(['Time moving', hms(Math.round(mv)), Math.round(mv / Math.max(1, st.t[st.n - 1]) * 100) + '% of the recording']); }
    if (st.temp) { const v = st.temp.filter(x => x != null); if (v.length) rows.push(['Watch temperature', n0(d3.mean(v) * 9 / 5 + 32) + '°F', 'sensor on your wrist, reads warm']); }
    if (co['Moving Average Pace']) rows.push(['Moving pace (COROS)', fpace(kmPace(co['Moving Average Pace']) * 1.609344) + '/mi', '']); ['Performance', 'Training Focus', 'Total Time'].forEach(k => { if (co[k]) rows.push([k === 'Total Time' ? 'Total time' : 'COROS ' + k.toLowerCase(), co[k], '']); });
    if (!rows.length) return h('div');
    return card('Metrics', '', h('table', { class: 'sd-tbl sd-met' }, h('tbody', null, ...rows.map(r => h('tr', null, h('td', { text: r[0] }), h('td', { class: 'num', text: r[1] }), h('td', { class: 'muted', text: r[2] }))))));
  }

  function mapCard(st) {
    const pts = []; for (let i = 0; i < st.n; i += 2) if (st.lat[i] != null && st.lon[i] != null && Math.abs(st.lat[i]) > 0.01) pts.push([st.lon[i], st.lat[i], st.pace ? st.pace[i] : null]);
    if (pts.length < 10) return h('div');
    const W = 600, H = 360; const lat0 = d3.mean(pts, p => p[1]) * Math.PI / 180; const k = Math.cos(lat0);
    const xs = d3.extent(pts, p => p[0] * k), ys = d3.extent(pts, p => p[1]); const sc = Math.min((W - 20) / (xs[1] - xs[0] || 1e-6), (H - 20) / (ys[1] - ys[0] || 1e-6));
    const px = p => [10 + (p[0] * k - xs[0]) * sc + (W - 20 - (xs[1] - xs[0]) * sc) / 2, H - 10 - (p[1] - ys[0]) * sc - (H - 20 - (ys[1] - ys[0]) * sc) / 2];
    const pv = pts.map(p => p[2]).filter(v => v); const lo = d3.quantile(pv.slice().sort((a, b) => a - b), 0.05) || 300, hi = d3.quantile(pv.slice().sort((a, b) => a - b), 0.95) || 600;
    const col = d3.scaleLinear([lo, (lo + hi) / 2, hi], ['#dc2626', '#f59e0b', '#2563eb']).clamp(true);
    const svg = d3.create('svg').attr('viewBox', '0 0 ' + W + ' ' + H).attr('width', '100%').attr('class', 'sd-map');
    for (let i = 1; i < pts.length; i++) { const a = px(pts[i - 1]), b = px(pts[i]); svg.append('line').attr('x1', a[0]).attr('y1', a[1]).attr('x2', b[0]).attr('y2', b[1]).attr('stroke', pts[i][2] ? col(pts[i][2]) : '#9ca3af').attr('stroke-width', 3).attr('stroke-linecap', 'round'); }
    const s = px(pts[0]), e = px(pts[pts.length - 1]); svg.append('circle').attr('cx', s[0]).attr('cy', s[1]).attr('r', 5).attr('fill', '#16a34a'); svg.append('circle').attr('cx', e[0]).attr('cy', e[1]).attr('r', 5).attr('fill', '#111');
    return card('Route', 'Coloured by pace: red faster, blue slower. Green dot is the start', svg.node());
  }

  function repsFallback(r) {
    const reps = D('reps').filter(x => x.run_id === r.id); if (!reps.length) return h('div');
    const head = h('thead', null, h('tr', null, ...['Rep', 'Distance', 'Pace', 'HR'].map((x, i) => h('th', { text: x, class: i ? 'num' : '' }))));
    const body = h('tbody', null, ...reps.map(x => h('tr', null, h('td', { text: (x.band || '') + ' ' + x.rep_no }), h('td', { class: 'num', text: (+x.dist_mi).toFixed(2) + ' mi' }), h('td', { class: 'num', text: x.pace }), h('td', { class: 'num', text: x.hr }))));
    return card('Work reps', 'From your run log', h('table', { class: 'sd-tbl' }, head, body));
  }

  // ---------- lifts ----------
  function liftView(body, a, det, st) {
    const facts = D('lift_sets').filter(f => f.date === a.date && !+f.assumed);
    const work = det ? (corosLaps(det, 2) || []).filter(l => l.kcal > 0 && !l.sets) : [];
    const rests = det ? (corosLaps(det, 2) || []).filter(l => !l.kcal && l.name !== 'Rest' && !l.sets) : [];
    const k = [];
    if (facts.length) { const sets = facts.reduce((s, f) => s + (+f.sets || 0), 0), reps = facts.reduce((s, f) => s + (+f.reps || 0), 0); const vol = facts.reduce((s, f) => { const L = String(f.loads || '').split(',').map(Number); const P = String(f.per || '').split(',').map(Number); return s + P.reduce((x, r, i) => x + r * (L[i] || +f.top_lb || 0), 0); }, 0); k.push(kpi('Logged', String(sets), 'sets', reps + ' reps' + (vol ? ' · ' + Math.round(vol).toLocaleString() + ' lb moved' : ''))); }
    if (work.length) { const wt = work.reduce((s, l) => s + l.t, 0), rt = rests.reduce((s, l) => s + l.t, 0); k.push(kpi('Watch sets', String(work.length), '', 'work ' + hms(Math.round(wt)) + ' · rest ' + hms(Math.round(rt)))); }
    if (k.length) body.appendChild(h('div', { class: 'sd-kpis' }, ...k));
    if (st && st.hr) body.appendChild(liftHr(st, det));
    if (facts.length) body.appendChild(card('Exercises', 'From your log', h('table', { class: 'sd-tbl' }, h('thead', null, h('tr', null, ...['Exercise', 'Sets', 'Reps', 'Load', 'Note'].map((x, i) => h('th', { text: x, class: i && i < 3 ? 'num' : '' })))),
      h('tbody', null, ...facts.map(f => { const L = String(f.loads || '').split(',').filter(Boolean); const P = String(f.per || '').split(','); const det2 = L.length && L.some(x => +x) ? P.map((r, i) => r + (+L[i] ? '@' + L[i] : '')).join(', ') : f.per; return h('tr', null, h('td', { text: f.name + (f.variant && !/^\+/.test(f.variant) ? ' (' + f.variant + ')' : '') }), h('td', { class: 'num', text: String(f.sets) }), h('td', { class: 'num', text: det2 || String(f.reps || '') }), h('td', { text: f.load || '' }), h('td', { class: 'muted', text: f.form || '' })); })))));
    else body.appendChild(h('p', { class: 'rf-note', text: 'No sets logged in Griffin for this day.' }));
    if (work.length) {
      const all = (corosLaps(det, 2) || []).filter(l => !l.sets);
      body.appendChild(card('Set by set', 'From your watch: each set and the rest after it', h('div', { class: 'rf-tbl-wrap sd-tw' }, h('table', { class: 'sd-tbl' }, h('thead', null, h('tr', null, ...['Set', 'Reps', 'Work', 'Rest', 'Avg HR', 'Max HR'].map((x, i) => h('th', { text: x, class: i ? 'num' : '' })))),
        h('tbody', null, ...all.map((l, i) => l.kcal > 0 ? [l, all[i + 1] && !all[i + 1].kcal ? all[i + 1] : null] : null).filter(Boolean).map(([l, r], i) => h('tr', { class: st ? 'sd-click' : '', onclick: () => cur.zoomLift && cur.zoomLift(l.end - l.t, l.end) }, h('td', { text: String(i + 1) }), h('td', { class: 'num', text: l.reps ? String(l.reps) : '' }), h('td', { class: 'num', text: hms(Math.round(l.t)) }), h('td', { class: 'num', text: r ? hms(Math.round(r.t)) : '' }), h('td', { class: 'num', text: l.hr ? String(l.hr) : '' }), h('td', { class: 'num', text: l.maxHr ? String(l.maxHr) : '' }))))))));
    }
    if (st && st.hr) body.appendChild(zonesCard(st, false));
  }
  function liftHr(st, det) {
    const box = h('div', { class: 'sd-charts' }); const read = h('div', { class: 'sd-read' }); const sets = det.sets && det.sets.length ? det.sets : null;
    let zoom = null; const reset = h('button', { class: 'tb-btn', type: 'button', text: 'Reset zoom', hidden: true, onclick: () => { zoom = null; draw(); } });
    function draw() {
      box.replaceChildren(); const W = Math.max(300, box.clientWidth || 700), H = 170, ml = 40, w = W - ml - 10; const hr = smooth(st.hr, st.t, 5);
      const t0 = zoom ? zoom[0] : 0, t1 = zoom ? zoom[1] : st.t[st.n - 1]; reset.hidden = !zoom;
      const x = d3.scaleLinear([t0, t1], [0, w]); const vals = hr.filter(v => v); const y = d3.scaleLinear([d3.min(vals) - 5, d3.max(vals) + 5], [H - 20, 4]).nice();
      const svg = d3.select(box).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H); const g = svg.append('g').attr('transform', 'translate(' + ml + ',0)');
      if (sets) sets.filter(s => s.type === 'active' && s.start != null).forEach(s => { const a = x(s.start), b = x(s.start + (s.dur || 0)); if (b > 0 && a < w) g.append('rect').attr('x', Math.max(0, a)).attr('width', Math.max(1, Math.min(w, b) - Math.max(0, a))).attr('y', 4).attr('height', H - 24).attr('fill', '#7c5cff').attr('opacity', 0.14); });
      y.ticks(4).forEach(tv => { g.append('line').attr('x1', 0).attr('x2', w).attr('y1', y(tv)).attr('y2', y(tv)).attr('stroke', 'var(--color-border-line)').attr('stroke-width', 0.6); g.append('text').attr('x', -6).attr('y', y(tv) + 3).attr('text-anchor', 'end').attr('class', 'sd-ax').text(tv); });
      x.ticks(5).forEach(tv => g.append('text').attr('x', x(tv)).attr('y', H - 4).attr('text-anchor', 'middle').attr('class', 'sd-ax').text(hms(Math.round(tv))));
      const line = d3.line().defined((d, i) => d != null && st.t[i] >= t0 && st.t[i] <= t1).x((d, i) => x(st.t[i])).y(d => y(d)); g.append('path').attr('d', line(hr)).attr('fill', 'none').attr('stroke', COL.hr).attr('stroke-width', 1.4);
      const cross = svg.append('line').attr('y1', 0).attr('y2', H - 20).attr('stroke', 'var(--color-fg)').attr('opacity', 0);
      svg.on('pointermove', e => { const r = svg.node().getBoundingClientRect(); const px = (e.clientX - r.left) * (W / r.width); const tv = x.invert(px - ml); const i = Math.max(0, d3.bisectLeft(st.t, tv)); cross.attr('x1', px).attr('x2', px).attr('opacity', 0.5); read.textContent = hms(Math.round(st.t[i] || 0)) + ' · ' + (hr[i] ? n0(hr[i]) + ' bpm' : ''); });
    }
    cur.zoomLift = (a, b) => { zoom = [Math.max(0, a - 30), b + 60]; draw(); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    requestAnimationFrame(draw);
    return card('Heart rate', sets ? 'Shaded bands are your sets' : '', h('div', { class: 'sd-tools' }, h('span'), reset), read, box);
  }

  window.GriffinSession = { open, openLift, close, _prep: prep, _best: bestDist, _decoupling: decoupling };
})();
