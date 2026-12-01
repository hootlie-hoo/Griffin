(function () {
  const { cleanAxis, measure, fail, tipFor, showTip, esc, legend, h, fmtD, zc, grid } = window.RF;
  const $ = id => document.getElementById(id);
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const comma = d3.format(',');
  let year = null;
  const monday = s => { const t = Date.parse(s + 'T00:00:00Z'); const k = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - k * 864e5).toISOString().slice(0, 10); };
  const tile = (lab, text, unit, det) => h('div', { class: 'st' }, h('span', { class: 'lab', text: lab }), h('span', { class: 'val' }, h('span', { text }), unit ? h('small', { text: unit }) : null), h('span', { class: 'det', text: det || '' }));
  function render() {
    if (window.RF.sport() === 'lift') return;
    const A = dash.data('annual');
    if (A.status === 'error') { ['rx-month', 'rx-heat'].forEach(id => fail($(id))); return; }
    if (A.status !== 'ok' || !A.data.length) return;
    const rows = A.data;
    if (!year || !rows.find(r => r.year === year)) year = rows[rows.length - 1].year;
    $('rx-years').replaceChildren(...rows.map(r => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(r.year === year), text: r.year, onclick: () => { year = r.year; render(); } })));
    if ($('recap').hidden) return;
    const o = rows.find(r => r.year === year); const isFirst = o.year === rows[0].year, isLast = o.year === rows[rows.length - 1].year;
    $('rx-title').textContent = o.year;
    $('rx-cov').textContent = o.partial ? 'Covers ' + fmtD(o.from) + ' to ' + fmtD(o.to) + (isFirst ? ', where the classified log starts.' : isLast ? ', the latest logged day.' : '.') : 'Full year, ' + fmtD(o.from) + ' to ' + fmtD(o.to) + '.';
    const big = $('rx-miles'); big.textContent = comma(o.miles); big.classList.remove('dash-skeleton');
    const d = $('rx-miles-d');
    if (o.change_pct != null) { d.textContent = (o.change_pct >= 0 ? '+' : '') + o.change_pct + '% vs ' + (+o.year - 1) + ' over the same dates (' + comma(o.prev_same) + ' mi)'; d.className = 'det ' + (o.change_pct >= 0 ? 'up' : 'down'); } else { d.textContent = 'First year in the log'; d.className = 'det'; }
    const wks = ((Date.parse(o.to) - Date.parse(o.from)) / 864e5 + 1) / 7;
    $('rx-tiles').replaceChildren(
      tile('Runs', String(o.runs), '', o.days_run + ' days with a run'),
      tile('Time on feet', String(o.hours), 'h', o.runs ? Math.round(o.hours * 60 / o.runs) + ' min per run' : ''),
      tile('Average week', o.avg_wk.toFixed(1), 'mi', 'Over ' + Math.round(wks) + ' weeks'),
      tile('Biggest week', o.peak_wk_mi.toFixed(1), 'mi', o.peak_wk ? 'Week of ' + fmtD(o.peak_wk, '%-d %b') : ''),
      tile('Biggest month', String(o.peak_mo_mi), 'mi', o.peak_mo ? fmtD(o.peak_mo + '-15', '%B') : ''),
      tile('Longest run', o.long_mi.toFixed(1), 'mi', o.long_date ? fmtD(o.long_date, '%-d %b') : ''),
      tile('Quality sessions', String(o.quality), '', 'T ' + o.t + ' · I ' + o.i + ' · R ' + o.r + ' · M ' + o.m),
      tile('Quality miles', String(o.q_mi), 'mi', o.q_share + '% of all miles at M pace or faster'),
      tile('16+ mile runs', String(o.runs16), '', o.runs16 ? 'Long-run volume' : 'None this year'),
      tile('Easy pace', o.easy_pace || '—', o.easy_pace ? '/mi' : '', o.easy_hr ? 'Avg HR ' + o.easy_hr : ''),
      tile('Strength', String(o.lifts), '', (o.lifts / wks).toFixed(1) + ' per week'),
      tile('Races', String(o.races), '', o.best_vdot != null ? 'Best VDOT ' + (+o.best_vdot).toFixed(1) + ', ' + o.best_race : 'No all-out race'));
    drawMonth(o); drawHeat(o); drawMix(o); listRaces(o);
  }
  function drawMonth(o) {
    const el = $('rx-month'); const M = dash.data('daily');
    if (M.status === 'error') return fail(el); if (M.status !== 'ok') return; el.classList.remove('dash-skeleton');
    const C = dash.colors; const by = new Map(); M.data.forEach(r => { const k = r.date.slice(0, 7); by.set(k, (by.get(k) || 0) + (+r.miles || 0)); });
    const py = String(+o.year - 1);
    const rows = MO.map((m, i) => { const k = String(i + 1).padStart(2, '0'); return { m, cur: by.has(o.year + '-' + k) ? by.get(o.year + '-' + k) : null, prev: by.has(py + '-' + k) ? by.get(py + '-' + k) : null }; });
    const hasPrev = rows.some(r => r.prev != null);
    legend('rx-month-lg', hasPrev ? [[o.year, C[0]], [py, 'var(--color-fg-muted)', 'line']] : [[o.year, C[0]]]);
    el.innerHTML = ''; const W = el.clientWidth, H = 260;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', 'Miles per month in ' + o.year);
    const y = d3.scaleLinear([0, d3.max(rows, r => Math.max(r.cur || 0, r.prev || 0)) || 1], [0, 1]).nice(); const ticks = y.ticks(4);
    const m = { l: measure(svg, ticks.map(String)) + 10, r: 4, t: 18, b: 24 }; const w = W - m.l - m.r, hh = H - m.t - m.b; y.range([hh, 0]);
    const x = d3.scaleBand(MO, [0, w]).padding(0.28); const bw = x.bandwidth();
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).tickFormat(s => w < 420 ? s[0] : s).tickSize(0).tickPadding(8)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').selectAll('rect').data(rows.filter(r => r.cur != null)).join('rect').attr('x', r => x(r.m)).attr('width', bw).attr('y', r => y(r.cur)).attr('height', r => Math.max(0, hh - y(r.cur))).attr('rx', Math.min(5, bw / 4)).style('fill', C[0]);
    if (hasPrev) g.append('g').selectAll('line').data(rows.filter(r => r.prev != null)).join('line').attr('x1', r => x(r.m) - 2).attr('x2', r => x(r.m) + bw + 2).attr('y1', r => y(r.prev)).attr('y2', r => y(r.prev)).attr('stroke', 'var(--color-fg-muted)').attr('stroke-width', 2).attr('stroke-linecap', 'round');
    if (bw >= 22) g.append('g').selectAll('text').data(rows.filter(r => r.cur != null)).join('text').attr('x', r => x(r.m) + bw / 2).attr('y', r => y(Math.max(r.cur, r.prev || 0)) - 5).attr('text-anchor', 'middle').text(r => Math.round(r.cur)).attr('fill', 'var(--color-fg)').style('font-size', '11px');
    const tip = tipFor(el);
    svg.on('pointermove', e => { const [px] = d3.pointer(e); const i = Math.floor((px - m.l) / x.step()); const r = rows[Math.max(0, Math.min(11, i))]; if (!r) return; showTip(el, tip, x(r.m) + m.l + bw / 2, m.t, '<div class="d">' + r.m + '</div><div>' + o.year + ': ' + (r.cur == null ? 'no data' : Math.round(r.cur) + ' mi') + '</div>' + (hasPrev ? '<div class="d">' + py + ': ' + (r.prev == null ? 'no data' : Math.round(r.prev) + ' mi') + '</div>' : '')); }).on('pointerleave', () => { tip.hidden = true; });
  }
  function drawHeat(o) {
    const el = $('rx-heat'); const D = dash.data('daily'), R = dash.data('runs'), RC = dash.data('races');
    if (D.status === 'error') return fail(el); if (D.status !== 'ok') return; el.classList.remove('dash-skeleton');
    const C = dash.colors; const mi = new Map(); D.data.forEach(r => { if (r.date.startsWith(o.year)) mi.set(r.date, +r.miles || 0); });
    const types = new Map(); if (R.status === 'ok') R.data.forEach(r => { if (r.date.startsWith(o.year)) { if (!types.has(r.date)) types.set(r.date, []); types.get(r.date).push(r.type); } });
    const raceDays = new Map(); if (RC.status === 'ok') RC.data.forEach(r => { if (r.date.startsWith(o.year)) raceDays.set(r.date, r.race); });
    const start = monday(o.year + '-01-01'); const end = o.year + '-12-31';
    const nW = Math.floor((Date.parse(end) - Date.parse(start)) / (7 * 864e5)) + 1;
    const vals = [...mi.values()].filter(v => v > 0).sort(d3.ascending); const top = d3.quantile(vals, 0.95) || 1;
    el.innerHTML = ''; const W = el.clientWidth; const lw = 30; const cell = Math.max(7, Math.min(15, Math.floor((W - lw) / nW) - 2)); const st = cell + 2;
    const svg = d3.select(el).append('svg').attr('width', lw + nW * st).attr('height', 18 + 7 * st + 4).attr('role', 'img').attr('aria-label', 'Daily miles through ' + o.year);
    const g = svg.append('g').attr('transform', 'translate(' + lw + ',18)');
    ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach((t, i) => { if (t) svg.append('text').attr('x', 0).attr('y', 18 + i * st + cell - 1).text(t).attr('fill', 'var(--color-fg-muted)').style('font-size', '10px'); });
    const days = []; for (let t = Date.parse(start + 'T00:00:00Z'), k = 0; k < nW * 7; k++, t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
    days.forEach((d, k) => { if (d.endsWith('-01') && d.startsWith(o.year)) svg.append('text').attr('x', lw + Math.floor(k / 7) * st).attr('y', 11).text(MO[+d.slice(5, 7) - 1]).attr('fill', 'var(--color-fg-muted)').style('font-size', '10px'); });
    g.selectAll('rect').data(days).join('rect').attr('x', (d, k) => Math.floor(k / 7) * st).attr('y', (d, k) => (k % 7) * st).attr('width', cell).attr('height', cell).attr('rx', 2.5)
      .each(function (d) { const s = d3.select(this); const inYear = d.startsWith(o.year) && d >= o.from && d <= o.to; if (!inYear) { s.style('fill', 'transparent').attr('stroke', 'var(--cds-chart-grid)').attr('stroke-dasharray', '2 2'); return; } const v = mi.get(d) || 0; if (!v) s.style('fill', 'var(--cds-chart-grid)'); else s.style('fill', C[0]).attr('fill-opacity', 0.2 + 0.8 * Math.min(1, v / top)); if (raceDays.has(d)) s.style('stroke', 'var(--color-fg)').attr('stroke-width', 1.5); });
    const tip = tipFor(el);
    svg.on('pointermove', e => { const [px, py] = d3.pointer(e); const c = Math.floor((px - lw) / st), r = Math.floor((py - 18) / st); if (c < 0 || r < 0 || r > 6 || c >= nW) { tip.hidden = true; return; } const d = days[c * 7 + r]; if (!d || !d.startsWith(o.year)) { tip.hidden = true; return; } const v = mi.get(d); const ty = types.get(d) || []; showTip(el, tip, lw + c * st - el.scrollLeft, py + 8, '<div class="d">' + esc(fmtD(d, '%a %-d %b')) + '</div><div>' + (v ? v.toFixed(1) + ' mi' : 'No run') + (ty.length ? ' · ' + esc(ty.join(', ')) : '') + '</div>' + (raceDays.has(d) ? '<div>' + esc(raceDays.get(d)) + '</div>' : '')); }).on('pointerleave', () => { tip.hidden = true; });
  }
  function drawMix(o) {
    const el = $('rx-mix');
    const parts = [['Easy', o.e, 'E'], ['M-pace', o.m, 'M'], ['Threshold', o.t, 'T'], ['Intervals', o.i, 'I'], ['Reps', o.r, 'R'], ['Race', o.race_runs, 'Race']].filter(p => p[1] > 0);
    const tot = parts.reduce((a, p) => a + p[1], 0) || 1;
    const bar = h('div', { style: 'display:flex;height:16px;border-radius:999px;overflow:hidden;gap:2px', role: 'img', 'aria-label': 'Runs by type in ' + o.year });
    parts.forEach(p => bar.appendChild(h('div', { style: 'flex:' + p[1] + ' 0 0;background:' + zc(p[2]) + ';min-width:3px' })));
    const lg = h('div', { style: 'display:grid;grid-template-columns:repeat(auto-fill,minmax(8.5rem,1fr));gap:10px 16px;font-size:13px' });
    parts.forEach(p => lg.appendChild(h('div', { style: 'display:flex;flex-direction:column;gap:2px' }, h('span', { style: 'display:flex;align-items:center;gap:6px;color:var(--color-fg-muted)' }, h('i', { class: 'rf-sw', style: 'background:' + zc(p[2]) }), p[0]), h('span', { style: 'font-family:var(--font-anthropic-serif);font-size:1.35rem;font-variant-numeric:tabular-nums' }, String(p[1]), h('small', { style: 'font-family:var(--font-anthropic-sans);font-size:11px;color:var(--color-fg-muted);margin-left:6px', text: Math.round(p[1] / tot * 100) + '%' })))));
    el.replaceChildren(bar, lg);
  }
  function listRaces(o) {
    const el = $('rx-races'); const R = dash.data('races'); if (R.status !== 'ok') return;
    const rows = R.data.filter(r => r.date.startsWith(o.year)).sort((a, b) => a.date < b.date ? -1 : 1);
    if (!rows.length) { el.replaceChildren(h('p', { class: 'rf-note', text: 'No races logged in ' + o.year + '.' })); return; }
    el.replaceChildren(...rows.map(r => h('button', { class: 'rx-race', type: 'button', onclick: () => { window.RF.show('races', 'run'); if (window.RFRaces) window.RFRaces.openRace(r.date); } }, h('span', { class: 'd', text: fmtD(r.date, '%-d %b') }), h('span', { class: 'n', text: r.race }), h('span', { class: 't', text: r.time }), h('span', { class: 'v', text: 'VDOT ' + (+r.vdot).toFixed(1) }))));
  }
  dash.onData(render); window.addEventListener('rf-tab', render);
})();
