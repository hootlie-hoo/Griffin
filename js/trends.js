(function(){
  const { fp, pd, cleanAxis, measure, fail, tipFor, showTip, esc, legend } = window.RF;
  const C = () => dash.colors;
  const SERIES = [
    { g: 'VDOT', id: 'vdot_est', label: 'VDOT, training estimate', kind: 'model', f: 'vdot', u: 'vdot' },
    { g: 'Threshold (T)', id: 't_pace', label: 'T pace', kind: 'reps', band: 'T', f: 'pace', u: 'pace' },
    { g: 'Threshold (T)', id: 't_hr', label: 'Avg HR on T reps', kind: 'reps', band: 'T', f: 'hr', u: 'bpm' },
    { g: 'Threshold (T)', id: 't_mpb', label: 'T efficiency (m per beat)', kind: 'reps', band: 'T', f: 'mpb', u: 'mpb' },
    { g: 'Threshold (T)', id: 't_miles', label: 'T miles per session', kind: 'reps', band: 'T', f: 'miles', u: 'mi' },
    { g: 'Threshold (T)', id: 't_len', label: 'Avg T rep length', kind: 'reps', band: 'T', f: 'len', u: 'mi' },
    { g: 'Threshold (T)', id: 't_temp', label: 'Watch temp on T reps', kind: 'reps', band: 'T', f: 'temp', u: 'c' },
    { g: 'Interval (I)', id: 'i_pace', label: 'I pace', kind: 'reps', band: 'I', f: 'pace', u: 'pace' },
    { g: 'Interval (I)', id: 'i_hr', label: 'Avg HR on I reps', kind: 'reps', band: 'I', f: 'hr', u: 'bpm' },
    { g: 'Interval (I)', id: 'i_mpb', label: 'I efficiency (m per beat)', kind: 'reps', band: 'I', f: 'mpb', u: 'mpb' },
    { g: 'Repetition (R)', id: 'r_200', label: 'R pace, seconds per 200', kind: 'reps', band: 'R', f: 'p200', u: 'sec' },
    { g: 'Repetition (R)', id: 'r_hr', label: 'Avg HR on R reps', kind: 'reps', band: 'R', f: 'hr', u: 'bpm' },
    { g: 'Marathon pace (M)', id: 'm_pace', label: 'M pace', kind: 'reps', band: 'M', f: 'pace', u: 'pace' },
    { g: 'Marathon pace (M)', id: 'm_hr', label: 'Avg HR on M segments', kind: 'reps', band: 'M', f: 'hr', u: 'bpm' },
    { g: 'Marathon pace (M)', id: 'm_mpb', label: 'M efficiency (m per beat)', kind: 'reps', band: 'M', f: 'mpb', u: 'mpb' },
    { g: 'Easy runs', id: 'e_pace', label: 'Easy pace', kind: 'runs', f: 'easy_pace_s', u: 'pace' },
    { g: 'Easy runs', id: 'e_hr', label: 'Easy HR', kind: 'runs', f: 'easy_hr', u: 'bpm' },
    { g: 'Easy runs', id: 'e_mpb', label: 'Easy efficiency (m per beat)', kind: 'runs', f: 'easy_mpb', u: 'mpb' },
    { g: 'All runs, no tagging (rolling)', id: 'roll_bpm', label: 'Efficiency, all runs (m per beat)', kind: 'roll', f: 'mpb', agg: 'ratio', u: 'mpb', win: 42 },
    { g: 'Training load (rolling)', id: 'roll_wk', label: 'Avg miles per week', kind: 'roll', f: 'miles', agg: 'wk', u: 'mi', win: 42 },
    { g: 'Training load (rolling)', id: 'roll_tot', label: 'Total miles', kind: 'roll', f: 'miles', agg: 'sum', u: 'mi0', win: 365 },
    { g: 'Training load (rolling)', id: 'roll_q', label: 'Quality miles (M, T, I, R)', kind: 'roll', f: 'q', agg: 'sum', u: 'mi', win: 42 },
    { g: 'Training load (rolling)', id: 'roll_qs', label: 'Quality share of miles', kind: 'roll', f: 'qs', agg: 'share', u: 'pct', win: 90 },
    { g: 'Training load (rolling)', id: 'roll_t', label: 'T miles', kind: 'roll', f: 't_mi', agg: 'sum', u: 'mi', win: 90 },
    { g: 'Training load (rolling)', id: 'roll_i', label: 'I miles', kind: 'roll', f: 'i_mi', agg: 'sum', u: 'mi', win: 90 },
    { g: 'Training load (rolling)', id: 'roll_r', label: 'R miles', kind: 'roll', f: 'r_mi', agg: 'sum', u: 'mi', win: 90 },
    { g: 'Training load (rolling)', id: 'roll_m', label: 'M miles', kind: 'roll', f: 'm_mi', agg: 'sum', u: 'mi', win: 90 },
    { g: 'Training load (rolling)', id: 'roll_l', label: 'Lifts per week', kind: 'roll', f: 'lifts', agg: 'wk', u: 'mi', win: 42 },
    { g: 'Daniels points (rolling)', id: 'pts_wk', label: 'Total points per week', kind: 'roll', f: 'pts', agg: 'wk', u: 'mi0', win: 42 },
    { g: 'Daniels points (rolling)', id: 'qpts_wk', label: 'Workout quality points per week', kind: 'roll', f: 'q_pts', agg: 'wk', u: 'mi0', win: 42 },
    { g: 'Daniels points (rolling)', id: 'qpts_share', label: 'Workout quality share of points', kind: 'roll', f: 'pshare', agg: 'pshare', u: 'pct', win: 42 },
    { g: 'VDOT', id: 'vdot', label: 'Race VDOT (all-out races)', kind: 'races', f: 'vdot', u: 'vdot' }
  ];
  const DEFAULT = ['vdot_est', 'vdot', 't_pace', 'i_pace', 'roll_wk'];
  const WINS = [7, 14, 28, 42, 90, 180, 365];
  const winOf = {}; SERIES.forEach(s => { if (s.win) winOf[s.id] = s.win; });
  const fmtU = { pace: fp, bpm: v => String(Math.round(v)), mpb: v => (+v).toFixed(2), mi: v => (+v).toFixed(1), c: v => (+v).toFixed(0) + '°C', sec: v => (+v).toFixed(1) + 's', vdot: v => (+v).toFixed(1), mi0: v => d3.format(',')(Math.round(v)), pct: v => Math.round(v * 100) + '%' };
  const fmtTip = { ...fmtU, mpb: v => (+v).toFixed(3), pct: v => (v * 100).toFixed(1) + '%' };
  const invert = u => u === 'pace' || u === 'sec';
  let selected = new Set(DEFAULT);
  const $ = id => document.getElementById(id);
  const side = $('tb-series'); if (!side) return;
  [...new Set(SERIES.map(s => s.g))].forEach(gname => { const hh = document.createElement('h4'); hh.textContent = gname; side.appendChild(hh); SERIES.filter(s => s.g === gname).forEach(s => { const l = document.createElement('label'); const c = document.createElement('input'); c.type = 'checkbox'; c.id = 'tbs-' + s.id; c.checked = selected.has(s.id); c.addEventListener('change', () => { if (c.checked) selected.add(s.id); else selected.delete(s.id); draw(); }); l.appendChild(c); l.appendChild(document.createTextNode(s.label));
    if (s.win) { const sl = document.createElement('select'); sl.id = 'tbw-' + s.id; sl.setAttribute('aria-label', s.label + ' lookback'); sl.style.cssText = 'width:auto;margin-left:auto;padding:2px 4px'; WINS.forEach(n => { const o = document.createElement('option'); o.value = n; o.textContent = n + 'd'; sl.appendChild(o); }); sl.value = s.win; sl.addEventListener('click', e => e.stopPropagation()); sl.addEventListener('change', () => { winOf[s.id] = +sl.value; if (!selected.has(s.id)) { selected.add(s.id); c.checked = true; } draw(); }); l.appendChild(sl); }
    side.appendChild(l); }); });
  const PRESETS = [['12m', 'Last 12 months', 365], ['24m', 'Last 2 years', 730], ['6m', 'Last 6 months', 182], ['all', 'All data', 0], ['custom', 'Custom', null]];
  const pre = $('tb-preset'); PRESETS.forEach(p => { const o = document.createElement('option'); o.value = p[0]; o.textContent = p[1]; pre.appendChild(o); });
  const setPreset = key => { const p = PRESETS.find(x => x[0] === key); if (!p || p[2] == null) return; const t = new Date(); $('tb-to').value = t.toISOString().slice(0, 10); $('tb-from').value = p[2] ? new Date(t - p[2] * 864e5).toISOString().slice(0, 10) : '2000-01-01'; };
  pre.value = '12m'; setPreset('12m');
  pre.addEventListener('change', () => { setPreset(pre.value); draw(); });
  ['tb-from', 'tb-to'].forEach(id => $(id).addEventListener('change', () => { pre.value = 'custom'; draw(); }));
  ['tb-minlen', 'tb-nofirst', 'tb-slow', 'tb-kast', 'tb-tread', 'tb-layout', 'tb-smooth', 'tb-blocks', 'tb-races'].forEach(id => $(id).addEventListener('change', () => draw()));
  $('tb-reset').addEventListener('click', () => { selected = new Set(DEFAULT); SERIES.forEach(s => { $('tbs-' + s.id).checked = selected.has(s.id); if (s.win) { winOf[s.id] = s.win; $('tbw-' + s.id).value = s.win; } }); pre.value = '12m'; setPreset('12m'); $('tb-minlen').value = '0.75'; $('tb-tread').checked = true; $('tb-nofirst').checked = false; $('tb-slow').checked = false; $('tb-kast').checked = false; $('tb-layout').value = 'grouped'; $('tb-smooth').value = '0'; $('tb-blocks').checked = true; $('tb-races').checked = true; draw(); });
  const CTRLS = ['tb-preset', 'tb-from', 'tb-to', 'tb-minlen', 'tb-nofirst', 'tb-slow', 'tb-kast', 'tb-tread', 'tb-layout', 'tb-smooth', 'tb-blocks', 'tb-races'];
  const KEY = 'rf-trend-view-v4';
  const snapshot = () => ({ sel: [...selected], win: { ...winOf }, c: Object.fromEntries(CTRLS.map(id => { const e = $(id); return [id, e.type === 'checkbox' ? e.checked : e.value]; })) });
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v) { if (Array.isArray(v.sel)) { selected = new Set(v.sel.filter(id => SERIES.some(s => s.id === id))); SERIES.forEach(s => { $('tbs-' + s.id).checked = selected.has(s.id); }); } if (v.win) Object.entries(v.win).forEach(([id, n]) => { if (winOf[id] !== undefined) { winOf[id] = n; const e = $('tbw-' + id); if (e) e.value = n; } }); if (v.c) Object.entries(v.c).forEach(([id, val]) => { const e = $(id); if (!e) return; if (e.type === 'checkbox') e.checked = !!val; else e.value = val; }); if (v.c && v.c['tb-preset'] && v.c['tb-preset'] !== 'custom') setPreset(v.c['tb-preset']); } } catch (e) {}
  $('tb-save').addEventListener('click', () => { try { localStorage.setItem(KEY, JSON.stringify(snapshot())); $('tb-saved').hidden = false; setTimeout(() => { $('tb-saved').hidden = true; }, 3000); } catch (e) { $('tb-saved').textContent = 'This browser blocked saving.'; $('tb-saved').hidden = false; } });
  // ---------- Builder bar (12-10-26): chips for the chosen metrics, a searchable "Add metric" menu, quick charts, and
  // pill controls for range, layout and smoothing. It drives the original controls (kept, hidden) so saved views still work.
  const RF_ = window.RF, h = RF_.h;
  const layoutEl = document.querySelector('#trends .tb-layout'), sideEl = document.querySelector('#trends .tb-side');
  const syncChecks = () => SERIES.forEach(s => { const c = $('tbs-' + s.id); if (c) c.checked = selected.has(s.id); });
  const QUICK = [['VDOT', ['vdot_est', 'vdot']], ['Threshold', ['t_pace', 't_mpb']], ['Speed', ['i_pace', 'r_200']], ['Efficiency', ['e_mpb', 't_mpb', 'roll_bpm']], ['Volume', ['roll_wk', 'roll_q', 'roll_qs']], ['Race fitness', ['vdot_est', 'vdot', 't_pace', 'i_pace']], ['Easy runs', ['e_pace', 'e_hr']]];
  const pills = (name, opts, get, set) => h('div', { class: 'tb2-pills', role: 'group', 'aria-label': name }, opts.map(([v, l]) => h('button', { type: 'button', 'aria-pressed': String(get() === v), text: l, onclick: () => { set(v); render(); draw(); } })));
  let menuOpen = false, filtOpen = false, q = '';
  const bar = h('div', { class: 'tb2' }); const chipsEl = h('div', { class: 'tb2-chips' }), ctrlEl = h('div', { class: 'tb2-ctrls' }), quickEl = h('div', { class: 'tb2-quick' }), filtEl = h('div', { class: 'tb2-pop tb2-filt', hidden: true }), menuEl = h('div', { class: 'tb2-pop tb2-menu', hidden: true });
  bar.append(quickEl, chipsEl, menuEl, ctrlEl, filtEl);
  if (layoutEl && sideEl) {
    layoutEl.classList.add('tb2-on'); layoutEl.parentNode.insertBefore(bar, layoutEl);
    // filters and display toggles move into the Filters popover; the date inputs into Custom
    sideEl.querySelectorAll('.tb-group').forEach(g => { if (g.id !== 'tb-series' && !g.querySelector('#tb-preset')) filtEl.appendChild(g); });
    const dr = $('tb-from').parentNode; dr.classList.add('tb2-dates'); ctrlEl.dataset.k = 'ctrls';
    sideEl.hidden = true; bar._dates = dr;
    const note = document.querySelector('#trends > .rf-note'); if (note) note.textContent = 'Build a chart: start from a quick chart or add metrics, then pick the range. Tap two points on the chart to compare a stretch.';
  }
  function render() {
    if (!layoutEl) return;
    const colors = C(); const sel = SERIES.filter(s => selected.has(s.id));
    quickEl.replaceChildren(h('span', { class: 'tb2-lab', text: 'Quick charts' }), ...QUICK.map(([l, ids]) => h('button', { type: 'button', class: 'tb2-q', 'aria-pressed': String(ids.length === selected.size && ids.every(i => selected.has(i))), text: l, onclick: () => { selected = new Set(ids); syncChecks(); render(); draw(); } })));
    chipsEl.replaceChildren(...sel.map((s, i) => h('span', { class: 'tb2-chip', style: '--sw:' + colors[i % colors.length] }, h('i'), s.label,
      s.kind === 'model' && window.GriffinVdot ? (() => { const pf = GriffinVdot.prefs(); return [
        h('select', { 'aria-label': 'Training estimate smoothing window', title: 'Smoothing window: how many weeks of efforts each point uses', onchange: e => GriffinVdot.setPrefs({ days: +e.target.value }) }, [14, 28, 42, 56, 84, 112].map(n => h('option', { value: n, text: (n / 7) + ' wk', selected: pf.days === n }))),
        h('select', { 'aria-label': 'Training estimate efforts', title: 'Quality reps only (default) or easy runs too', onchange: e => GriffinVdot.setPrefs({ quality: e.target.value === 'q' }) }, [['q', 'Quality only'], ['all', 'Incl. easy']].map(([v, t]) => h('option', { value: v, text: t, selected: (v === 'q') === pf.quality })))]; })() : null,
      s.win ? h('select', { 'aria-label': s.label + ' window', onchange: e => { winOf[s.id] = +e.target.value; const o = $('tbw-' + s.id); if (o) o.value = e.target.value; draw(); } }, WINS.map(n => h('option', { value: n, text: n + 'd', selected: winOf[s.id] === n }))) : null,
      h('button', { type: 'button', class: 'x', 'aria-label': 'Remove ' + s.label, text: '×', onclick: () => { selected.delete(s.id); syncChecks(); render(); draw(); } }))),
      h('button', { type: 'button', class: 'tb2-add', 'aria-expanded': String(menuOpen), text: '+ Add metric', onclick: () => { menuOpen = !menuOpen; filtOpen = false; render(); if (menuOpen) { const i = menuEl.querySelector('input'); if (i) i.focus(); } } }),
      sel.length ? h('button', { type: 'button', class: 'tb2-clear', text: 'Clear', onclick: () => { selected.clear(); syncChecks(); render(); draw(); } }) : null);
    menuEl.hidden = !menuOpen;
    if (menuOpen) {
      const list = h('div', { class: 'tb2-list' });
      const fill = () => { const t = q.trim().toLowerCase(); list.replaceChildren(...[...new Set(SERIES.map(s => s.g))].map(g => { const xs = SERIES.filter(s => s.g === g && (!t || t.split(/\s+/).every(w => (s.label + ' ' + g).toLowerCase().split(/[^a-z0-9]+/).some(x => x.startsWith(w))))); if (!xs.length) return null; return h('div', { class: 'tb2-grp' }, h('h5', { text: g }), xs.map(s => h('button', { type: 'button', 'aria-pressed': String(selected.has(s.id)), onclick: () => { if (selected.has(s.id)) selected.delete(s.id); else selected.add(s.id); syncChecks(); render(); draw(); } }, h('span', { class: 'ck', text: selected.has(s.id) ? '✓' : '+' }), s.label))); }).filter(Boolean)); };
      const inp = h('input', { type: 'search', placeholder: 'Search metrics (pace, HR, miles, VDOT…)', value: q, oninput: e => { q = e.target.value; fill(); } });
      fill(); menuEl.replaceChildren(h('div', { class: 'tb2-mh' }, inp, h('button', { type: 'button', class: 'tb-btn', text: 'Done', onclick: () => { menuOpen = false; render(); } })), list);
    }
    const pre = $('tb-preset');
    const RANGES = [['6m', '6M'], ['12m', '12M'], ['24m', '2Y'], ['all', 'All'], ['custom', 'Custom']];
    ctrlEl.replaceChildren(...[
      h('div', { class: 'tb2-c' }, h('span', { class: 'tb2-lab', text: 'Range' }), pills('Range', RANGES, () => pre.value, v => { pre.value = v; pre.dispatchEvent(new Event('change')); })),
      pre.value === 'custom' && bar._dates ? bar._dates : null,
      h('div', { class: 'tb2-c' }, h('span', { class: 'tb2-lab', text: 'Layout' }), pills('Layout', [['grouped', 'Panels'], ['stack', 'Every series'], ['overlay', 'One chart']], () => $('tb-layout').value, v => { $('tb-layout').value = v; })),
      h('div', { class: 'tb2-c' }, h('span', { class: 'tb2-lab', text: 'Smooth' }), pills('Smoothing', [['0', 'Off'], ['3', '3'], ['5', '5'], ['8', '8']], () => $('tb-smooth').value, v => { $('tb-smooth').value = v; })),
      h('div', { class: 'tb2-c tb2-end' }, h('button', { type: 'button', class: 'tb-btn', 'aria-expanded': String(filtOpen), text: 'Filters', onclick: () => { filtOpen = !filtOpen; menuOpen = false; render(); } }), $('tb-save'), $('tb-reset'), $('tb-saved'))].filter(Boolean));
    filtEl.hidden = !filtOpen;
  }
  if (layoutEl) {
    $('tb-reset').addEventListener('click', () => setTimeout(render, 0));
    document.addEventListener('click', e => { if (!e.target.isConnected) return; if ((menuOpen || filtOpen) && !bar.contains(e.target)) { menuOpen = false; filtOpen = false; render(); } });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && (menuOpen || filtOpen)) { menuOpen = false; filtOpen = false; render(); } });
    render();
  }
  const sessionSeries = (repsRows, s, opt) => {
    const minLen = s.band === 'T' ? opt.minLen : s.band === 'I' ? opt.minLenI : 0;
    const keep = r => { if (r.session === 'E') return false; if (opt.tread && r.tread) return false; if (s.band === 'T') { if (r.band === 'T') return opt.slow || !r.slow; if (opt.kast && r.band === 'I' && r.d >= 0.55) return true; return false; } return r.band === s.band; };
    const byRun = new Map();
    // 3% slack: an 800 is 0.497 mi and a 1200 is 0.746 mi, and GPS laps run a little short; they should pass a 0.5 / 0.75 mi filter.
    repsRows.forEach(r => { if (!keep(r) || r.d < minLen * 0.97) return; if (!byRun.has(r.run)) byRun.set(r.run, []); byRun.get(r.run).push(r); });
    const out = [];
    byRun.forEach(xs => {
      xs.sort((a, b) => a.idx - b.idx); if (opt.noFirst && s.band !== 'M') xs = xs.slice(1); if (!xs.length) return;
      const d = xs.reduce((a, r) => a + r.d, 0); const t = xs.reduce((a, r) => a + r.p * r.d, 0); const pace = t / d;
      const hx = xs.filter(r => r.hr > 0); const hd = hx.reduce((a, r) => a + r.d, 0); const hr = hd ? hx.reduce((a, r) => a + r.hr * r.d, 0) / hd : null;
      const tx = xs.filter(r => r.temp !== null);
      const vals = { pace, hr, mpb: hr ? (1609.344 / pace * 60) / hr : null, miles: d, len: d / xs.length, temp: tx.length ? tx.reduce((a, r) => a + r.temp, 0) / tx.length : null, p200: pace / 8.0467 };
      const v = vals[s.f]; if (v == null || !isFinite(v)) return;
      out.push({ date: xs[0].date, d: xs[0].dd, v, n: xs.length, mi: d });
    });
    return out.sort((a, b) => a.d - b.d);
  };
  const smooth = (pts, k) => { if (!k || pts.length < 2) return pts; return pts.map((p, i) => { const w = pts.slice(Math.max(0, i - k + 1), i + 1); return { ...p, sv: w.reduce((a, q) => a + q.v, 0) / w.length }; }); };
  let cache = null, cacheVer = -1;
  const rangeSel = { a: null, b: null };
  function build() {
    const RP = dash.data('reps'), RU = dash.data('runs'), DY = dash.data('daily'), RC = dash.data('races'), BL = dash.data('blocks');
    const st = [RP, RU, DY, RC, BL];
    if (st.some(d => d.status === 'error')) return { error: true };
    if (st.some(d => d.status !== 'ok')) return null;
    const reps = RP.data.map((r, i) => ({ run: r.run_id, idx: i, date: r.date, dd: pd(r.date), band: r.band, session: r.session, d: +r.dist_mi, p: +r.pace_s, hr: +r.hr || 0, temp: r.temp === '' || r.temp == null ? null : +r.temp, slow: +r.slow_t === 1, tread: +r.treadmill === 1 }));
    const runs = RU.data.map(r => ({ date: r.date, d: pd(r.date), easy_pace_s: r.easy_pace_s, easy_hr: r.easy_hr, easy_mpb: r.easy_mpb, vdot: +r.vdot > 0 ? r.vdot : '' }));
    const daily = DY.data.map(r => { const m = +r.m_mi, t = +r.t_mi, i = +r.i_mi, rr = +r.r_mi; return { date: r.date, d: pd(r.date), miles: +r.miles, m_mi: m, t_mi: t, i_mi: i, r_mi: rr, q: m + t + i + rr, lifts: +r.lifts, pts: +r.pts, q_pts: +r.q_pts, beats: +r.beats || 0, meters: +r.meters || 0 }; });
    const cum = {}; ['miles', 'm_mi', 't_mi', 'i_mi', 'r_mi', 'q', 'lifts', 'pts', 'q_pts', 'beats', 'meters'].forEach(k => { let a = 0; cum[k] = [0].concat(daily.map(r => (a += r[k]))); });
    const races = RC.data.map(r => ({ date: r.date, d: pd(r.date), race: r.race, vdot: +r.vdot, marker: +r.fitness_marker === 1 }));
    const blocks = BL.data.map(b => { const [a, z] = b.window.split(' to '); return { name: b.block, a: pd(a), z: pd(z) }; });
    return { reps, runs, daily, cum, races, blocks };
  }
  function seriesData(s, D, opt) {
    if (s.kind === 'reps') return sessionSeries(D.reps, s, opt);
    if (s.kind === 'runs') return D.runs.filter(r => r[s.f] !== '' && r[s.f] != null).map(r => ({ date: r.date, d: r.d, v: +r[s.f] }));
    if (s.kind === 'roll') {
      const N = winOf[s.id] || s.win; const Cm = D.cum; const out = [];
      for (let i = N; i <= D.daily.length; i++) {
        const sum = k => Cm[k][i] - Cm[k][i - N]; let v;
        if (s.agg === 'share') { const mi = sum('miles'); v = mi > 0 ? sum('q') / mi : null; }
        else if (s.agg === 'ratio') { const bt = sum('beats'); v = bt > 0 ? sum('meters') / bt : null; }
        else if (s.agg === 'pshare') { const pt = sum('pts'); v = pt > 0 ? sum('q_pts') / pt : null; }
        else if (s.agg === 'wk') v = sum(s.f) / (N / 7); else v = sum(s.f);
        if (v == null) continue; const r = D.daily[i - 1]; out.push({ date: r.date, d: r.d, v });
      }
      return out;
    }
    if (s.kind === 'model') return window.GriffinVdot ? GriffinVdot.series().pts.map(p => ({ date: p.date, d: pd(p.date), v: p.v })) : [];
    if (s.kind === 'races') return D.races.filter(r => r.marker).map(r => ({ date: r.date, d: r.d, v: r.vdot, label: r.race }));
    return [];
  }
  function draw() {
    if (!RF.seen('fitness')) return;
    const el = $('tb-chart');
    if (!cache || cacheVer !== dash.version()) { cache = build(); cacheVer = dash.version(); }
    if (!cache) return; if (cache.error) return fail(el);
    el.classList.remove('dash-skeleton'); if ($('fitness').hidden) return;
    const D = cache;
    const opt = { minLenI: 0, minLen: +$('tb-minlen').value, noFirst: $('tb-nofirst').checked, slow: $('tb-slow').checked, kast: $('tb-kast').checked, tread: $('tb-tread').checked };
    let from = pd($('tb-from').value || '2000-01-01'); const to = pd($('tb-to').value || new Date().toISOString().slice(0, 10));
    const k = +$('tb-smooth').value; const sel = SERIES.filter(s => selected.has(s.id)); const colors = C();
    const lab = s => s.win ? `${s.label}, rolling ${winOf[s.id]}d` : s.kind === 'model' && window.GriffinVdot ? (pf => `${s.label}, ${pf.days / 7} wk, ${pf.quality ? 'quality reps' : 'incl. easy runs'}`)(GriffinVdot.prefs()) : s.label;
    legend('tb-legend', sel.map((s, i) => [lab(s), colors[i % colors.length], 'line']));
    el.innerHTML = '';
    if (!sel.length) { const e = document.createElement('div'); e.className = 'tb-empty'; e.textContent = 'Pick at least one series on the left.'; el.appendChild(e); return; }
    const full = sel.map(s => smooth(seriesData(s, D, opt), s.kind === 'roll' || s.kind === 'model' ? 0 : k));
    if ($('tb-preset').value === 'all') { const f0 = d3.min(full.flat(), p => p.d); if (f0) from = f0; } // All = from the first point shown, not a fixed year
    const data = sel.map((s, i) => ({ s, color: colors[i % colors.length], pts: full[i].filter(p => p.d >= from && p.d <= to) }));
    const mode = $('tb-layout').value;
    const isMiles = d => d.s.kind === 'roll' && d.s.agg === 'sum' && (d.s.u === 'mi' || d.s.u === 'mi0') && !['pts', 'q_pts'].includes(d.s.f);
    let groups;
    if (mode === 'overlay') groups = [data.map((_, i) => i)]; else if (mode === 'stack') groups = data.map((_, i) => [i]);
    else { groups = []; const mi = [], vd = []; data.forEach((d, i) => { if (isMiles(d)) mi.push(i); else if (d.s.u === 'vdot') vd.push(i); else groups.push([i]); }); if (vd.length) groups.unshift(vd); if (mi.length) groups.push(mi); }
    const shared = gi => mode === 'grouped' && groups[gi].length > 1;
    const W = el.clientWidth; const nP = groups.length; const panelH = nP === 1 ? 340 : Math.max(120, Math.min(170, 560 / nP)); const gap = 16; const H = nP * panelH + (nP - 1) * gap + 30;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', `0 0 ${W} ${H}`).attr('role', 'img').attr('aria-label', 'Trend chart of the selected series');
    const extOf = idxs => { const vs = idxs.flatMap(i => data[i].pts.map(p => p.sv ?? p.v)); if (!vs.length) return [0, 1]; let [lo, hi] = d3.extent(vs); if (lo === hi) { lo -= 1; hi += 1; } const pad = (hi - lo) * 0.08; return [lo - pad, hi + pad]; };
    const ys = new Array(data.length);
    groups.forEach((gr, gi) => { if (shared(gi)) { const e = extOf(gr); const sc = d3.scaleLinear([Math.max(0, e[0]), e[1]], [panelH, mode === 'overlay' ? 0 : data[gr[0]].s.u === 'vdot' ? 44 : 28]); gr.forEach(i => { ys[i] = sc; }); } else gr.forEach(i => { const e = extOf([i]); ys[i] = d3.scaleLinear(invert(data[i].s.u) ? [e[1], e[0]] : e, [panelH, mode === 'overlay' ? 0 : 28]); }); });
    const axisIdx = groups.map(gr => gr[0]); const tickSets = axisIdx.map(i => ys[i].ticks(nP === 1 ? 5 : 3));
    const lw = Math.max(...tickSets.map((t, gi) => measure(svg, t.map(fmtU[data[axisIdx[gi]].s.u])))) + 10;
    const rIdx = mode === 'overlay' && data[1] ? 1 : null; const rw = rIdx != null ? measure(svg, ys[1].ticks(5).map(fmtU[data[1].s.u])) + 10 : 12;
    const m = { l: lw, r: rw, t: 4, b: 26 }; const w = W - m.l - m.r; const x = d3.scaleUtc([from, to], [0, w]);
    const root = svg.append('g').attr('transform', `translate(${m.l},${m.t})`);
    const py = gi => gi * (panelH + gap); const totalH = py(nP - 1) + panelH;
    const selBand = root.append('rect').attr('y', 0).attr('height', totalH).attr('fill', 'var(--cds-chart-reference)').attr('opacity', 0.12).style('display', 'none').style('pointer-events', 'none');
    groups.forEach((gr, gi) => {
      const g = root.append('g').attr('transform', `translate(0,${py(gi)})`); const ai = axisIdx[gi];
      if ($('tb-blocks').checked) g.append('g').selectAll('rect').data(D.blocks.filter(bk => bk.z >= from && bk.a <= to)).join('rect').attr('x', bk => Math.max(0, x(bk.a))).attr('width', bk => Math.max(1, Math.min(w, x(bk.z)) - Math.max(0, x(bk.a)))).attr('y', 0).attr('height', panelH).attr('fill', 'var(--cds-chart-grid)').attr('opacity', 0.7);
      if ($('tb-races').checked) g.append('g').selectAll('line').data(D.races.filter(r => r.race.includes('Marathon') && r.d >= from && r.d <= to)).join('line').attr('x1', r => x(r.d)).attr('x2', r => x(r.d)).attr('y1', 0).attr('y2', panelH).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '3 3');
      g.selectAll('line.g').data(tickSets[gi]).join('line').attr('class', 'g').attr('x1', 0).attr('x2', w).attr('y1', v => ys[ai](v)).attr('y2', v => ys[ai](v)).attr('stroke', 'var(--cds-chart-grid)');
      g.append('g').call(d3.axisLeft(ys[ai]).tickValues(tickSets[gi]).tickFormat(fmtU[data[ai].s.u]).tickSize(0).tickPadding(6)).call(cleanAxis).call(ax => ax.select('.domain').remove());
      if (rIdx != null) g.append('g').attr('transform', `translate(${w},0)`).call(d3.axisRight(ys[1]).ticks(5).tickFormat(fmtU[data[1].s.u]).tickSize(0).tickPadding(6)).call(cleanAxis).call(ax => ax.select('.domain').remove()).call(ax => ax.selectAll('text').style('fill', data[1].color));
      if (mode !== 'overlay') {
        g.append('text').attr('x', 6).attr('y', 16).text(gr.length > 1 ? (data[ai].s.u === 'vdot' ? 'VDOT: training estimate (line) vs races (dots)' : 'Rolling miles') : lab(data[ai].s)).attr('fill', 'var(--color-fg)').style('font-size', '14px').style('font-weight', '600');
        // headline: latest value and where the range started
        if (data[ai].s.u === 'vdot' && window.GriffinVdot) { const est = gr.map(j => data[j]).find(x => x.s.id === 'vdot_est'), rc = gr.map(j => data[j]).find(x => x.s.kind === 'races'); if (est && rc && rc.pts.length) { const all = GriffinVdot.series().pts; const diffs = rc.pts.map(r => { const e = GriffinVdot.at(all, r.date); return e == null ? null : r.v - e; }).filter(v => v != null).slice(-3); if (diffs.length) { const m = diffs.reduce((a, v) => a + v, 0) / diffs.length; g.append('text').attr('x', 6).attr('y', 34).text((diffs.length > 1 ? 'Last ' + diffs.length + ' races' : 'Last race') + ' vs training estimate: ' + (m >= 0 ? '+' : '') + m.toFixed(1) + ' VDOT' + (Math.abs(m) < 0.5 ? ' (racing matches training)' : m > 0 ? ' (racing above training)' : ' (racing below training)')).attr('fill', 'var(--color-fg-muted)').style('font-size', '12px'); } } }
        const pts = data[ai].pts; if ((gr.length === 1 || data[ai].s.u === 'vdot') && pts.length > 1) { const f = fmtTip[data[ai].s.u] || String, v = p => p.sv ?? p.v; const t = g.append('text').attr('x', w - 6).attr('y', 18).attr('text-anchor', 'end'); t.append('tspan').text(f(v(pts[pts.length - 1]))).attr('fill', data[ai].color).style('font-size', '18px').style('font-weight', '700').style('font-family', 'var(--font-cond, inherit)'); t.append('tspan').text('  from ' + f(v(pts[0]))).attr('fill', 'var(--color-fg-muted)').style('font-size', '12px'); }
      }
      gr.forEach(i => {
        const d = data[i]; const y = ys[i];
        if (!d.pts.length) { if (gr.length === 1) g.append('text').attr('x', w / 2).attr('y', panelH / 2).attr('text-anchor', 'middle').text('No sessions match these filters in this range').attr('fill', 'var(--color-fg-muted)').style('font-size', '12px'); return; }
        const val = p => p.sv ?? p.v;
        if (d.s.kind === 'roll') { if (gr.length === 1 && mode !== 'overlay') g.append('path').datum(d.pts).style('fill', d.color).attr('opacity', 0.12).attr('d', d3.area().x(p => x(p.d)).y0(panelH).y1(p => y(val(p)))); g.append('path').datum(d.pts).attr('fill', 'none').style('stroke', d.color).attr('stroke-width', 2.25).attr('stroke-linejoin', 'round').attr('d', d3.line().x(p => x(p.d)).y(p => y(val(p)))); }
        else if (d.s.id === 'vdot_est') { const segs = [[]]; d.pts.forEach((p, j) => { if (j && p.d - d.pts[j - 1].d > 22 * 864e5) segs.push([]); segs[segs.length - 1].push(p); }); /* break the line where there's no estimate (no quality work) */ g.append('g').selectAll('circle').data(segs.filter(sg => sg.length === 1).flat()).join('circle').attr('cx', p => x(p.d)).attr('cy', p => y(val(p))).attr('r', 2.5).style('fill', d.color); g.append('g').selectAll('path').data(segs.filter(sg => sg.length > 1)).join('path').attr('fill', 'none').style('stroke', d.color).attr('stroke-width', 2.5).attr('stroke-linejoin', 'round').attr('d', d3.line().curve(d3.curveMonotoneX).x(p => x(p.d)).y(p => y(val(p)))); }
        else { g.append('g').selectAll('circle').data(d.pts).join('circle').attr('cx', p => x(p.d)).attr('cy', p => y(p.v)).attr('r', d.s.kind === 'runs' ? 2 : 3).style('fill', d.color).attr('opacity', k && d.s.kind !== 'races' ? 0.35 : (d.s.kind === 'runs' ? 0.55 : 0.9)); if (d.s.kind !== 'races' && (d.s.kind === 'reps' || k)) g.append('path').datum(d.pts).attr('fill', 'none').style('stroke', d.color).attr('stroke-width', k ? 2.25 : 1).attr('opacity', k ? 1 : 0.45).attr('stroke-linejoin', 'round').attr('d', d3.line().x(p => x(p.d)).y(p => y(val(p)))); }
      });
    });
    root.append('g').attr('transform', `translate(0,${totalH})`).call(d3.axisBottom(x).tickValues(x.ticks(Math.max(2, Math.floor(w / 110)))).tickFormat(d3.utcFormat(((to - from) / 864e5) > 500 ? '%b %y' : '%b %-d')).tickSizeOuter(0)).call(cleanAxis);
    const cross = root.append('line').attr('y1', 0).attr('y2', totalH).attr('stroke', 'var(--cds-chart-axis)').style('display', 'none');
    const tip = tipFor(el);
    const showStats = () => {
      const box = $('tb-stats'); if (!rangeSel.a) { box.hidden = true; return; }
      const a = rangeSel.a < (rangeSel.b || rangeSel.a) ? rangeSel.a : rangeSel.b, b = rangeSel.b ? (rangeSel.a < rangeSel.b ? rangeSel.b : rangeSel.a) : null;
      box.hidden = false; const head = box.querySelector('.tb-stats-head'); const tb = box.querySelector('tbody'); tb.innerHTML = '';
      if (!b) { head.textContent = `Start: ${d3.utcFormat('%b %-d, %Y')(a)}. Click a second point to set the end.`; selBand.style('display', 'none'); return; }
      head.textContent = `Selected range: ${d3.utcFormat('%b %-d, %Y')(a)} to ${d3.utcFormat('%b %-d, %Y')(b)} (${Math.round((b - a) / 864e5)} days). Click the chart again to clear.`;
      selBand.style('display', null).attr('x', x(a)).attr('width', Math.max(1, x(b) - x(a)));
      data.forEach(d => { const vs = d.pts.filter(p => p.d >= a && p.d <= b).map(p => p.v); const tr = document.createElement('tr'); const f = fmtTip[d.s.u]; const cells = vs.length ? [vs.length, f(d3.mean(vs)), f(d3.median(vs)), f(invert(d.s.u) ? d3.min(vs) : d3.max(vs)), f(invert(d.s.u) ? d3.max(vs) : d3.min(vs)), f(vs[0]), f(vs[vs.length - 1])] : ['0', '', '', '', '', '', '']; const c0 = document.createElement('td'); const sw = document.createElement('i'); sw.className = 'rf-sw'; sw.style.background = d.color; sw.style.marginRight = '6px'; c0.appendChild(sw); c0.appendChild(document.createTextNode(lab(d.s))); tr.appendChild(c0); cells.forEach(v => { const c = document.createElement('td'); c.className = 'num'; c.textContent = v; tr.appendChild(c); }); tb.appendChild(tr); });
    };
    showStats();
    svg.on('click', e => { const [px] = d3.pointer(e); const xx = px - m.l; if (xx < 0 || xx > w) return; const dt = x.invert(xx); if (!rangeSel.a || rangeSel.b) { if (rangeSel.b) { rangeSel.a = null; rangeSel.b = null; } else rangeSel.a = dt; } else rangeSel.b = dt; if (!rangeSel.a && !rangeSel.b) selBand.style('display', 'none'); showStats(); });
    svg.on('pointermove', e => {
      const [px, pyy] = d3.pointer(e); const xx = px - m.l; if (xx < 0 || xx > w) { tip.hidden = true; cross.style('display', 'none'); return; }
      const dt = x.invert(xx); cross.style('display', null).attr('x1', xx).attr('x2', xx);
      if (rangeSel.a && !rangeSel.b) selBand.style('display', null).attr('x', Math.min(x(rangeSel.a), xx)).attr('width', Math.abs(xx - x(rangeSel.a)));
      let html = `<div class="d">${esc(d3.utcFormat('%b %-d, %Y')(dt))}</div>`;
      data.forEach(d => { if (!d.pts.length) return; const i = d3.bisector(p => p.d).center(d.pts, dt); const p = d.pts[i]; if (!p) return; if (Math.abs(p.d - dt) / 864e5 > (d.s.kind === 'roll' ? 1 : 21)) return; const v = p.sv ?? p.v; html += `<div class="row"><i class="rf-sw" style="background:${d.color}"></i>${esc(lab(d.s))} ${esc(fmtTip[d.s.u](v))}${p.sv != null ? ' (avg)' : ''}${d.s.kind !== 'roll' ? ' · ' + esc(p.date) : ''}</div>`; });
      showTip(el, tip, px, Math.max(0, pyy - 20), html);
    }).on('pointerleave', () => { tip.hidden = true; cross.style('display', 'none'); if (rangeSel.a && !rangeSel.b) selBand.style('display', 'none'); });
  }
  dash.onData(draw);
  window.addEventListener('griffin-vdot-prefs', () => draw());
  window.addEventListener('rf-tab', draw);
})();
