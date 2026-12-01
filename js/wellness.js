// Wellness: nightly sleep, sleep HRV and resting heart rate pulled from COROS, trended with rolling averages.
(function () {
  const $ = id => document.getElementById(id);
  const DAY = 864e5;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const today = () => iso(Date.now() - new Date().getTimezoneOffset() * 6e4);
  const addD = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * DAY);
  const ymd = d => d.replace(/-/g, '');
  const gap = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
  const txt = r => typeof r === 'string' ? r : (r && (r.text || (Array.isArray(r.content) && r.content.map(c => c.text || '').join('\n')))) || JSON.stringify(r || '');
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
      const main = mins(g(/Main Sleep \(asleep\):\s*([^\n]+)/)), daily = mins(g(/Daily Sleep:\s*([^\n(]+)/));
      const pct = k => { const v = g(new RegExp(k + ' Ratio:\\s*(\\d+)%')); return v == null ? null : +v; };
      out.push({ date: d[1], sleep_min: main != null ? main : daily, sleep_total: daily, sleep_score: score > 0 ? score : null, deep_pct: pct('Deep Sleep'), rem_pct: pct('REM'), awake_min: mins(g(/Awake Time:\s*([^\n]+)/)) });
    }
    return out.filter(r => r.sleep_min != null || r.sleep_score != null);
  }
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
  async function pull(from, to, note) {
    if (busy || !connected()) return { ok: false, message: connected() ? 'Already pulling.' : 'Connect COROS first.' };
    busy = true; paintStatus();
    try {
      const SF = ['sleep_min', 'sleep_total', 'sleep_score', 'deep_pct', 'rem_pct', 'awake_min'], HF = ['hrv', 'hrv_eval', 'hrv_lo', 'hrv_hi', 'hrv_base'];
      // resting HR: one call
      note('Resting heart rate…');
      const rd = Math.min(800, gap(from, today()) + 1);
      await merge(parseRhr(txt(await C().call('queryRestingHeartRate', { days: rd }))).filter(r => r.date >= from && r.date <= to), ['rhr']);
      // sleep: 60-day windows
      for (let s = from; s <= to; s = addD(s, 60)) {
        const e = addD(s, 59) < to ? addD(s, 59) : to; note('Sleep ' + s + ' to ' + e + '…');
        await merge(parseSleep(txt(await C().call('querySleepOverview', { startDate: ymd(s), endDate: ymd(e) }))), SF); await sleep(250);
      }
      // sleep HRV: COROS caps this at 7 days per call
      const n = Math.ceil((gap(from, to) + 1) / 7); let i = 0;
      for (let e = to; e >= from; e = addD(e, -7)) {
        const s = addD(e, -6) > from ? addD(e, -6) : from; i++; note('Sleep HRV ' + i + ' of ' + n + '…');
        await merge(parseHrv(txt(await C().call('querySleepHrv', { startDate: ymd(s), endDate: ymd(e) }))), HF); await sleep(250);
        if (i % 8 === 0) await GriffinStore.idbSet('ds:wellness', rows); // keep progress locally if the tab closes
      }
      await GriffinStore.set('ds:wellness', rows);
      localStorage.setItem(atKey(), String(Date.now()));
      window.dispatchEvent(new Event('griffin-data'));
      return { ok: true, message: 'Wellness updated through ' + fmt(to) + ' (' + rows.length + ' days on file).' };
    } catch (e) {
      if (rows.length) { try { await GriffinStore.set('ds:wellness', rows); } catch (x) {} }
      return { ok: false, message: 'COROS: ' + ((e && e.message) || e) };
    } finally { busy = false; paintStatus(); }
  }
  async function update(note) { // new days since last pull; a full year if nothing on file
    await loadRows(); const t = today();
    const last = rows.length ? rows[rows.length - 1].date : null;
    const from = last ? addD(last, -3) : addD(t, -364);
    return pull(from, t, note);
  }
  async function older(note) { await loadRows(); const first = rows.length ? rows[0].date : today(); return pull(addD(first, -365), addD(first, -1), note); }
  function maybeAuto() {
    if (!connected() || busy) return;
    const at = +localStorage.getItem(atKey()) || 0; if (Date.now() - at < 6 * 36e5) return;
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
    rhr: { label: () => 'Resting HR', key: () => 'rhr', color: 'var(--c1)', good: -1, f: v => Math.round(v) + ' bpm' }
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
    if (st) st.textContent = !c ? 'Connect COROS (top of the page) to pull sleep, HRV and resting heart rate.' : rows.length ? rows.length + ' days on file, ' + fmt(rows[0].date) + ' to ' + fmt(rows[rows.length - 1].date) + '.' : 'No wellness data yet. The first pull takes about a minute for a year of nights.';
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
      if (cur != null && prev != null) { const diff = cur - prev; const better = Math.sign(diff) === M.good; det.className += Math.abs(diff) < 1e-9 ? '' : better ? ' up' : ' down'; det.textContent = (diff >= 0 ? '+' : '−') + (key === 'sleep_min' ? hm(Math.abs(diff)) : Math.abs(diff).toFixed(1)) + ' vs prior ' + len + ' days'; }
      else det.textContent = 'No prior period to compare';
      if (last) det.textContent += ' · latest ' + M.f(last[key]) + ' (' + new Date(last.date + 'T12:00:00Z').toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ')';
      el.append(lab, val, det); box.append(el);
    }
  }
  function draw() {
    const pane = $('wellness'); if (!pane || pane.hidden) return;
    controls(); paintStatus();
    const box = $('wl-charts'); if (!box) return; box.classList.remove('dash-skeleton');
    const [a, b] = range(); kpis(a, b);
    const n = +V.roll; const show = Object.keys(METRICS).filter(k => V.show[k]);
    box.replaceChildren();
    if (!rows.length) { const p = document.createElement('p'); p.className = 'rf-note'; p.textContent = 'Nothing to chart yet.'; box.append(p); return; }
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
      if (!rl.length && pts.length > 1) svg.append('path').attr('fill', 'none').attr('stroke', M.color).attr('stroke-width', 1.2).attr('opacity', .6).attr('d', d3.line().defined((p, i) => i === 0 || p.t - pts[i - 1].t <= 2 * DAY).x(p => x(p.t)).y(p => y(p.v))(pts));
      if (rl.length) svg.append('path').attr('fill', 'none').attr('stroke', M.color).attr('stroke-width', 2.2).attr('d', d3.line().curve(d3.curveMonotoneX).defined((p, i) => i === 0 || p.t - rl[i - 1].t <= DAY).x(p => x(p.t)).y(p => y(p.v))(rl));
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
    on('wl-older', 'click', async () => { const r = await older(t => flash(t)); flash(r.message); draw(); });
    let rt = 0; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(draw, 150); });
  }
  const refresh = () => loadRows().then(() => { wire(); draw(); });
  if (window.dash) dash.onData(() => refresh());
  window.addEventListener('rf-tab', () => { draw(); maybeAuto(); });
  window.addEventListener('hashchange', () => setTimeout(draw, 0));
  setTimeout(() => { refresh(); maybeAuto(); }, 0);
  setTimeout(maybeAuto, 6000);

  window.GriffinWellness = { parseHrv, parseSleep, parseRhr, update, older, rolling: (k, n) => rolling(k, n), rows: () => rows, _set: r => { rows = r; } };
})();
