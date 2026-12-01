(function () {
  const { fp, pd, cleanAxis, measure, fail, tipFor, showTip, esc, legend, h, fmtD, pill, grid } = window.RF;
  const $ = id => document.getElementById(id);
  let filt = 'all', openRaceKey = null, openBlockKey = null;
  const kindOf = r => { const d = +r.distance_mi; return (String(r.race).includes('Marathon') || d > 26) ? 'mar' : d > 13 ? 'half' : d >= 6 ? 'mid' : 'short'; };
  const KL = { mar: 'Marathon', half: 'Half marathon', mid: '10K to 10 mi', short: '5K and shorter' };
  const kc = k => { const C = dash.colors; return { mar: C[3], half: C[2], mid: C[0], short: C[1] }[k]; };
  const add = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const monday = s => { const t = Date.parse(s + 'T00:00:00Z'); const k = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - k * 864e5).toISOString().slice(0, 10); };
  const stat = (lab, text, unit, det) => h('div', { class: 'st' }, h('span', { class: 'lab', text: lab }), h('span', { class: 'val' }, h('span', { text }), unit ? h('small', { text: unit }) : null), det ? h('span', { class: 'det', text: det }) : null);
  const smooth = () => matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

  function drawVdot() {
    const el = $('r-chart'); const R = dash.data('races');
    if (R.status === 'error') return fail(el); if (R.status !== 'ok') return;
    el.classList.remove('dash-skeleton'); if ($('races').hidden) return;
    legend('r-legend', [['5K and shorter', kc('short')], ['10K to 10 mi', kc('mid')], ['Half', kc('half')], ['Marathon', kc('mar')], ['Training effort', 'var(--color-fg-muted)', 'hollow']]);
    const rows = R.data.map(r => ({ r, d: pd(r.date), v: +r.vdot, k: kindOf(r), marker: +r.fitness_marker === 1 })).sort((a, b) => a.d - b.d);
    if (!rows.length) { el.innerHTML = ''; el.appendChild(RF.h('p', { class: 'rf-note', text: 'No races yet. Add your races in Settings to see VDOT over time.' })); return; }
    el.innerHTML = ''; const W = el.clientWidth, H = 280;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', 'Race VDOT over time; click a race for details');
    const y = d3.scaleLinear([d3.min(rows, r => r.v) - 1.5, d3.max(rows, r => r.v) + 1.5], [0, 1]).nice(); const ticks = y.ticks(5);
    const m = { l: measure(svg, ticks.map(String)) + 10, r: 12, t: 12, b: 26 }; const w = W - m.l - m.r, hh = H - m.t - m.b; y.range([hh, 0]);
    const x = d3.scaleUtc([d3.utcMonth.offset(rows[0].d, -1), d3.utcMonth.offset(rows[rows.length - 1].d, 1)], [0, w]);
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).ticks(w < 420 ? 4 : 8).tickFormat(d3.utcFormat('%b %y')).tickSizeOuter(0)).call(cleanAxis);
    g.append('path').datum(rows.filter(r => r.marker)).attr('fill', 'none').attr('stroke', 'var(--cds-chart-reference)').attr('stroke-width', 1.25).attr('stroke-dasharray', '2 3').attr('d', d3.line().x(r => x(r.d)).y(r => y(r.v)));
    g.append('g').selectAll('circle').data(rows).join('circle').attr('cx', r => x(r.d)).attr('cy', r => y(r.v)).attr('r', r => r.k === 'mar' ? 7 : 5.5)
      .style('fill', r => r.marker || r.k === 'mar' ? kc(r.k) : 'var(--color-panel)').style('stroke', r => r.marker || r.k === 'mar' ? 'var(--color-panel)' : 'var(--color-fg-muted)').attr('stroke-width', 2).style('cursor', 'pointer').on('click', (e, r) => openRace(r.r.date));
    const tip = tipFor(el); const del = d3.Delaunay.from(rows, r => x(r.d) + m.l, r => y(r.v) + m.t);
    svg.on('pointermove', e => { const [px, py] = d3.pointer(e); const r = rows[del.find(px, py)]; if (!r) return; showTip(el, tip, x(r.d) + m.l, y(r.v) + m.t - 12, '<div class="d">' + esc(fmtD(r.r.date)) + '</div><div><b>' + esc(r.r.race) + '</b> · ' + esc(r.r.time) + '</div><div>VDOT ' + r.v.toFixed(1) + '</div><div class="d">Click for details</div>'); }).on('pointerleave', () => { tip.hidden = true; });
  }
  function raceCards() {
    const el = $('rb-races'); const R = dash.data('races');
    if (R.status === 'error') return fail(el); if (R.status !== 'ok') return; el.classList.remove('dash-skeleton');
    $('rb-filter').querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.k === filt)));
    const rows = R.data.filter(r => filt === 'all' || kindOf(r) === filt).sort((a, b) => a.date < b.date ? 1 : -1);
    el.replaceChildren(...rows.map(r => { const k = kindOf(r); return h('button', { class: 'rc', type: 'button', style: '--z:' + kc(k), 'aria-expanded': String(openRaceKey === r.date), onclick: () => openRace(r.date) },
      (+r.fitness_marker !== 1 && k !== 'mar') ? h('span', { class: 'tag', text: 'Training effort' }) : null,
      h('span', { class: 'dt', text: fmtD(r.date, '%-d %b %Y') + ' · ' + KL[k] }), h('span', { class: 'nm', text: r.race }), h('span', { class: 'tm', text: r.time }),
      h('span', { class: 'meta' }, h('span', null, h('b', { text: fp(+r.time_s / +r.distance_mi) }), ' /mi'), h('span', null, 'VDOT ', h('b', { text: (+r.vdot).toFixed(1) })), r.avg_hr ? h('span', null, 'HR ', h('b', { text: String(r.avg_hr) })) : null)); }));
  }
  function weeks(from, to) {
    const D = dash.data('daily'); const W = new Map();
    for (let w = monday(from); w <= to; w = add(w, 7)) W.set(w, { w, easy: 0, q: 0 });
    if (D.status === 'ok') D.data.forEach(r => { if (r.date < from || r.date > to) return; const o = W.get(monday(r.date)); if (!o) return; const q = (+r.m_mi || 0) + (+r.t_mi || 0) + (+r.i_mi || 0) + (+r.r_mi || 0); o.q += q; o.easy += Math.max(0, (+r.miles || 0) - q); });
    return [...W.values()];
  }
  function sparkline(el, from, to) {
    const rows = weeks(from, to); const W = el.clientWidth || 200, H = 38;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('aria-hidden', 'true');
    const x = d3.scaleBand(rows.map(r => r.w), [0, W]).padding(0.25); const y = d3.scaleLinear([0, d3.max(rows, r => r.easy + r.q) || 1], [H, 2]);
    svg.selectAll('rect').data(rows).join('rect').attr('x', r => x(r.w)).attr('width', x.bandwidth()).attr('y', r => y(r.easy + r.q)).attr('height', r => H - y(r.easy + r.q)).attr('rx', 1.5).style('fill', dash.colors[0]).attr('fill-opacity', 0.55);
  }
  function blockCards() {
    const el = $('rb-blocks'); const B = dash.data('blocks'); const D = dash.data('daily');
    if (B.status === 'error') return fail(el); if (B.status !== 'ok') return; el.classList.remove('dash-skeleton');
    el.replaceChildren(...B.data.slice().reverse().map(b => {
      const [a, z] = String(b.window).split(' to '); const spark = h('div', { style: 'height:38px;width:100%' });
      const card = h('button', { class: 'bc', type: 'button', style: '--z:' + dash.colors[0], 'aria-expanded': String(openBlockKey === b.block), onclick: () => openBlock(b.block) },
        h('span', { class: 'dt', text: fmtD(a, '%-d %b %Y') + ' to ' + fmtD(z, '%-d %b %Y') }), h('span', { class: 'nm', text: b.block }),
        h('span', { class: 'tm' }, String(b.avg_weekly_mi), h('small', { style: 'font-family:var(--font-anthropic-sans);font-size:.8rem;color:var(--color-fg-muted);margin-left:5px', text: 'mi/wk' })), spark,
        h('span', { class: 'meta' }, h('span', null, 'Peak ', h('b', { text: String(b.peak_week_mi) })), h('span', null, 'T ', h('b', { text: b.t_pace })), h('span', null, 'Quality ', h('b', { text: b.quality_pct }))));
      if (D.status === 'ok') requestAnimationFrame(() => sparkline(spark, a, z));
      return card;
    }));
  }
  function weeklyChart(el, from, to) {
    const rows = weeks(from, to); const C = dash.colors; el.innerHTML = '';
    const W = el.clientWidth, H = 220;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', 'Weekly miles, easy and quality');
    const y = d3.scaleLinear([0, d3.max(rows, r => r.easy + r.q) || 1], [0, 1]).nice(); const ticks = y.ticks(4);
    const m = { l: measure(svg, ticks.map(String)) + 10, r: 4, t: 16, b: 24 }; const w = W - m.l - m.r, hh = H - m.t - m.b; y.range([hh, 0]);
    const x = d3.scaleBand(rows.map(r => r.w), [0, w]).padding(0.22); const bw = x.bandwidth();
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    const every = Math.max(1, Math.ceil(rows.length / Math.max(2, Math.floor(w / 60))));
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).tickValues(rows.map(r => r.w).filter((d, i) => i % every === 0)).tickFormat(d => fmtD(d, '%-d %b')).tickSize(0).tickPadding(8)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').selectAll('rect').data(rows).join('rect').attr('x', r => x(r.w)).attr('width', bw).attr('y', r => y(r.easy)).attr('height', r => hh - y(r.easy)).style('fill', 'var(--cds-chart-muted)');
    g.append('g').selectAll('rect').data(rows).join('rect').attr('x', r => x(r.w)).attr('width', bw).attr('y', r => y(r.easy + r.q)).attr('height', r => y(r.easy) - y(r.easy + r.q)).style('fill', C[0]);
    if (bw >= 20) g.append('g').selectAll('text').data(rows.filter(r => r.easy + r.q > 0)).join('text').attr('x', r => x(r.w) + bw / 2).attr('y', r => y(r.easy + r.q) - 4).attr('text-anchor', 'middle').text(r => Math.round(r.easy + r.q)).attr('fill', 'var(--color-fg)').style('font-size', '10.5px');
    const tip = tipFor(el);
    svg.on('pointermove', e => { const [px] = d3.pointer(e); const i = Math.floor((px - m.l) / x.step()); const r = rows[Math.max(0, Math.min(rows.length - 1, i))]; if (!r) return; showTip(el, tip, x(r.w) + m.l + bw / 2, m.t, '<div class="d">Week of ' + esc(fmtD(r.w, '%-d %b %Y')) + '</div><div>' + (r.easy + r.q).toFixed(1) + ' mi total</div><div class="row"><i class="rf-sw" style="background:' + C[0] + '"></i>Quality ' + r.q.toFixed(1) + ' mi</div>'); }).on('pointerleave', () => { tip.hidden = true; });
  }
  function sessionsTable(from, to) {
    const R = dash.data('runs'); if (R.status !== 'ok') return h('p', { class: 'rf-note', text: 'Runs not loaded.' });
    const rows = R.data.filter(r => r.date >= from && r.date <= to && (['T', 'I', 'R', 'M', 'Race'].includes(r.type) || +r.miles >= 14)).sort((a, b) => a.date < b.date ? -1 : 1);
    if (!rows.length) return h('p', { class: 'rf-note', text: 'No quality sessions or long runs in this window.' });
    const tb = h('tbody'); rows.forEach(r => tb.appendChild(h('tr', null, h('td', { text: fmtD(r.date, '%a %-d %b') }), h('td', null, pill(r.type)), h('td', { class: 'num', text: r.miles }), h('td', { class: 'num', text: r.avg_pace || '' }), h('td', { class: 'num', text: r.avg_hr || '' }), h('td', { class: 'wrap', text: r.work || '' }))));
    return h('div', { class: 'rf-tbl-wrap', style: 'max-height:420px' }, h('table', null, h('thead', null, h('tr', null, h('th', { text: 'Date' }), h('th', { text: 'Type' }), h('th', { class: 'num', text: 'Miles' }), h('th', { class: 'num', text: 'Pace' }), h('th', { class: 'num', text: 'HR' }), h('th', { text: 'Work' }))), tb));
  }
  function leadUp(p, from, to, label) {
    const sec = h('div', { class: 'dt-sec' }, h('h4', { text: label }));
    if (p) {
      sec.appendChild(h('div', { class: 'hx-tiles' }, stat('Miles', String(p.miles), 'mi', p.runs + ' runs'), stat('Average week', String(p.avg_wk), 'mi', 'Peak ' + p.peak_wk + ' mi'), stat('Longest run', String(p.long_mi), 'mi', p.runs16 + ' runs of 16+ mi'), stat('Quality sessions', String(p.quality), '', 'T ' + p.t + ' · I ' + p.i + ' · R ' + p.r + ' · M ' + p.m), stat('Quality share', String(p.q_share), '%', p.q_mi + ' mi at M pace or faster'), stat('Easy pace', p.easy_pace || '—', p.easy_pace ? '/mi' : '', p.easy_hr ? 'Avg HR ' + p.easy_hr : ''), stat('Lifts', String(p.lifts), '', '')));
      if (p.covered_from > p.from) sec.appendChild(h('p', { class: 'dt-flag', text: 'The log starts ' + fmtD(p.covered_from) + ', so this window is only partly covered.' }));
    }
    const ch = h('div', { class: 'rf-chart', style: 'min-height:220px' });
    sec.append(h('div', { class: 'rf-legend' }, h('span', null, h('i', { class: 'rf-sw band', style: 'background:' + dash.colors[0] }), 'Quality miles (M, T, I, R)'), h('span', null, h('i', { class: 'rf-sw band', style: 'background:var(--cds-chart-muted)' }), 'Easy miles')), ch);
    requestAnimationFrame(() => weeklyChart(ch, from, to));
    sec.append(h('h4', { text: 'Key sessions and long runs' }), sessionsTable(from, to));
    return sec;
  }
  const matchSplits = name => { const S = dash.data('marathon_splits'); if (S.status !== 'ok') return []; return S.data.filter(r => r.race === name).map(r => ({ i: +r.split_idx, split: r.split, pace: +r.pace_s, hr: +r.hr })).sort((a, b) => a.i - b.i); };
  function splitsChart(el, rows) {
    const C = dash.colors; el.innerHTML = ''; const W = el.clientWidth, H = 240;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', 'Pace and heart rate per 5K');
    const yp = d3.scaleLinear([d3.max(rows, r => r.pace) + 6, d3.min(rows, r => r.pace) - 6], [0, 1]); const yh = d3.scaleLinear([d3.min(rows, r => r.hr) - 3, d3.max(rows, r => r.hr) + 3], [0, 1]);
    const tp = yp.ticks(4), th = yh.ticks(4);
    const m = { l: measure(svg, tp.map(fp)) + 10, r: measure(svg, th.map(String)) + 10, t: 10, b: 26 }; const w = W - m.l - m.r, hh = H - m.t - m.b; yp.range([hh, 0]); yh.range([hh, 0]);
    const x = d3.scalePoint(rows.map(r => r.split), [0, w]).padding(0.3);
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, yp, w, tp);
    g.append('g').call(d3.axisLeft(yp).tickValues(tp).tickFormat(fp).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove()).call(a => a.selectAll('text').style('fill', C[0]));
    g.append('g').attr('transform', 'translate(' + w + ',0)').call(d3.axisRight(yh).tickValues(th).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove()).call(a => a.selectAll('text').style('fill', C[1]));
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).tickValues(w < 420 ? rows.map(r => r.split).filter((s, i) => i % 2 === 0) : rows.map(r => r.split)).tickFormat(s => String(s).replace('40K-finish', '40K+').replace(/-\d+K$/, 'K')).tickSizeOuter(0)).call(cleanAxis);
    g.append('path').datum(rows).attr('fill', 'none').style('stroke', C[0]).attr('stroke-width', 2.5).attr('d', d3.line().x(r => x(r.split)).y(r => yp(r.pace)));
    g.append('path').datum(rows).attr('fill', 'none').style('stroke', C[1]).attr('stroke-width', 2).attr('stroke-dasharray', '4 3').attr('d', d3.line().x(r => x(r.split)).y(r => yh(r.hr)));
    g.append('g').selectAll('circle').data(rows).join('circle').attr('cx', r => x(r.split)).attr('cy', r => yp(r.pace)).attr('r', 3.5).style('fill', C[0]);
  }
  const closeBtn = fn => h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: fn });
  function openRace(date) {
    const R = dash.data('races'); if (R.status !== 'ok') return; const r = R.data.find(x => x.date === date); if (!r) return;
    openRaceKey = date; const panel = $('rb-race-detail'); const k = kindOf(r);
    panel.style.setProperty('--z', kc(k)); panel.replaceChildren();
    panel.append(h('div', { class: 'dt-head' }, h('div', null, h('p', { class: 'eyebrow', text: fmtD(r.date, '%A %-d %B %Y') + ' · ' + KL[k] + ' · ' + (+r.distance_mi).toFixed(2) + ' mi' }), h('h2', { text: r.race })), closeBtn(() => { openRaceKey = null; panel.hidden = true; raceCards(); })));
    panel.append(h('div', { class: 'hx-tiles' }, stat('Finish time', r.time, '', ''), stat('Average pace', fp(+r.time_s / +r.distance_mi), '/mi', ''), stat('VDOT', (+r.vdot).toFixed(1), '', +r.fitness_marker === 1 ? 'Counts as a fitness marker' : 'Not counted as a fitness marker'), stat('Average HR', String(r.avg_hr || '—'), r.avg_hr ? 'bpm' : '', ''), stat('T pace equivalent', r.t_equiv, '/mi', ''), stat('Half equivalent', r.hm_equiv, '', ''), stat('Marathon equivalent', r.marathon_equiv, '', '')));
    if (+r.fitness_marker !== 1 && k !== 'mar') panel.append(h('p', { class: 'dt-flag', text: 'Run as a training effort, so it is left out of the fitness markers.' }));
    const RU = dash.data('runs'); const run = RU.status === 'ok' ? RU.data.find(x => x.date === r.date && x.type === 'Race') : null;
    if (run) panel.append(h('p', { class: 'dt-flag', text: 'Watch file: ' + run.miles + ' mi at ' + run.avg_pace + '/mi, avg HR ' + (run.avg_hr || '—') + '.' }));
    const sp = matchSplits(r.race);
    if (sp.length) { const ch = h('div', { class: 'rf-chart', style: 'min-height:240px' }); const C = dash.colors; panel.append(h('div', { class: 'dt-sec' }, h('h4', { text: 'Pace and heart rate per 5K' }), h('div', { class: 'rf-legend' }, h('span', null, h('i', { class: 'rf-sw line', style: 'background:' + C[0] }), 'Pace (faster is up)'), h('span', null, h('i', { class: 'rf-sw line', style: 'background:' + C[1] }), 'Heart rate')), ch)); requestAnimationFrame(() => splitsChart(ch, sp)); }
    const P = dash.data('periods'); const p = P.status === 'ok' ? P.data.find(x => x.key === 'r:' + r.date) : null;
    panel.append(leadUp(p, add(r.date, -111), r.date, 'The 16 weeks before'));
    panel.hidden = false; raceCards(); panel.scrollIntoView({ block: 'start', behavior: smooth() });
  }
  function openBlock(name) {
    const B = dash.data('blocks'); if (B.status !== 'ok') return; const b = B.data.find(x => x.block === name); if (!b) return;
    openBlockKey = name; const panel = $('rb-block-detail'); const [a, z] = String(b.window).split(' to ');
    panel.style.setProperty('--z', dash.colors[0]); panel.replaceChildren();
    panel.append(h('div', { class: 'dt-head' }, h('div', null, h('p', { class: 'eyebrow', text: 'Build block · ' + fmtD(a) + ' to ' + fmtD(z) }), h('h2', { text: b.block })), closeBtn(() => { openBlockKey = null; panel.hidden = true; blockCards(); })));
    const R = dash.data('races'); const goal = R.status === 'ok' ? R.data.find(x => x.date > z && x.date <= add(z, 3)) : null;
    if (goal) panel.append(h('div', { class: 'dt-flag', style: 'display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between' }, h('span', { text: 'Goal race: ' + goal.race + ', ' + goal.time + ' (VDOT ' + (+goal.vdot).toFixed(1) + ')' }), h('button', { class: 'tb-btn', type: 'button', text: 'Open race', onclick: () => openRace(goal.date) })));
    panel.append(h('div', { class: 'hx-tiles' }, stat('Average week', String(b.avg_weekly_mi), 'mi', ''), stat('Peak week', String(b.peak_week_mi), 'mi', ''), stat('T pace', b.t_pace, '/mi', 'First rep of each session dropped'), stat('T heart rate', String(b.t_hr), 'bpm', ''), stat('T efficiency', String(b.t_mpb), 'm/beat', ''), stat('Quality share', b.quality_pct, '', 'Miles at M pace or faster'), stat('Sessions', String((+b.t_sessions) + (+b.i_sessions) + (+b.r_sessions) + (+b.m_sessions)), '', 'T ' + b.t_sessions + ' · I ' + b.i_sessions + ' · R ' + b.r_sessions + ' · M ' + b.m_sessions), stat('16+ mile runs', String(b.runs_16plus), '', 'Long pace ' + b.long_pace + ' · HR ' + b.long_hr), stat('Easy pace', b.easy_pace, '/mi', 'HR ' + b.easy_hr + ' · ' + b.easy_mpb + ' m/beat'), stat('Lifts per week', String(b.lifts_per_wk), '', '')));
    panel.append(leadUp(null, a, z, 'Week by week'));
    panel.hidden = false; blockCards(); panel.scrollIntoView({ block: 'start', behavior: smooth() });
  }
  window.RFRaces = { openRace: d => requestAnimationFrame(() => openRace(d)) };
  function drawMarathons() {
    const S = dash.data('marathon_splits'); const C = dash.colors;
    const one = (id, key, fmt, inv) => {
      const el = $(id); if (S.status === 'error') return fail(el); if (S.status !== 'ok') return; el.classList.remove('dash-skeleton'); if ($('races').hidden) return;
      const rows = S.data.map(r => ({ race: r.race, split: r.split, i: +r.split_idx, v: +r[key], pace: +r.pace_s, hr: +r.hr })).sort((a, b) => a.i - b.i);
      const names = [...new Set(rows.map(r => r.race))]; if (id === 'mp-chart') legend('mar-legend', names.map((n, i) => [n, C[i % C.length], 'line']));
      const splits = [...new Set(rows.map(r => r.split))];
      el.innerHTML = ''; const W = el.clientWidth, H = 240;
      const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', id === 'mp-chart' ? 'Marathon pace per 5K' : 'Marathon heart rate per 5K');
      const e = d3.extent(rows, r => r.v); const y = d3.scaleLinear(inv ? [e[1] + 5, e[0] - 5] : [e[0] - 3, e[1] + 3], [0, 1]); const ticks = y.ticks(5);
      const m = { l: measure(svg, ticks.map(fmt)) + 10, r: 10, t: 10, b: 26 }; const w = W - m.l - m.r, hh = H - m.t - m.b; y.range([hh, 0]);
      const x = d3.scalePoint(splits, [0, w]).padding(0.3);
      const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
      g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickFormat(fmt).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
      g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).tickValues(w < 420 ? splits.filter((s, i) => i % 2 === 0) : splits).tickFormat(s => String(s).replace('40K-finish', '40K+').replace(/-\d+K$/, 'K')).tickSizeOuter(0)).call(cleanAxis);
      names.forEach((n, i) => { g.append('path').datum(rows.filter(r => r.race === n)).attr('fill', 'none').style('stroke', C[i % C.length]).attr('stroke-width', 2.25).attr('stroke-linejoin', 'round').attr('d', d3.line().x(d => x(d.split)).y(d => y(d.v))); });
      const tip = tipFor(el); const del = d3.Delaunay.from(rows, d => x(d.split) + m.l, d => y(d.v) + m.t);
      svg.on('pointermove', ev => { const [px, py] = d3.pointer(ev); const d = rows[del.find(px, py)]; if (!d) return; showTip(el, tip, x(d.split) + m.l, y(d.v) + m.t - 10, '<div class="d">' + esc(d.race) + ' · ' + esc(d.split) + '</div><div>' + fp(d.pace) + '/mi · HR ' + Math.round(d.hr) + '</div>'); }).on('pointerleave', () => { tip.hidden = true; });
    };
    one('mp-chart', 'pace_s', fp, true); one('mh-chart', 'hr', v => String(Math.round(v)), false);
  }
  $('rb-filter').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; filt = b.dataset.k; raceCards(); });
  const all = () => { drawVdot(); raceCards(); blockCards(); drawMarathons(); };
  dash.onData(all); window.addEventListener('rf-tab', all);
})();
