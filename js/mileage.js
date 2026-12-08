// Mileage trend (Recap / Annual Summary, run): weekly or monthly totals over any date range, with earlier years overlaid on the same calendar positions.
(function () {
  const { cleanAxis, measure, fail, tipFor, showTip, esc, legend, h, fmtD, grid, monday, addDays } = window.RF;
  const $ = id => document.getElementById(id);
  const KEY = 'griffin-mtrend';
  const MAX_BACK = 5; // overlays: 1 to 5 years earlier; colour is fixed per offset (C[1] = 1 yr earlier, ...)
  const comma = d3.format(',');
  const st = (() => { try { return Object.assign({ unit: 'week', preset: 'ytd', from: '', to: '', back: [1] }, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return { unit: 'week', preset: 'ytd', from: '', to: '', back: [1] }; } })();
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} };

  // shift an ISO date by whole years (29 Feb falls back to 28 Feb)
  const shiftY = (s, n) => { const y = +s.slice(0, 4) + n; let d = y + s.slice(4); if (s.slice(5) === '02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) d = y + '-02-28'; return d; };
  const monthStart = s => s.slice(0, 7) + '-01';
  const addMonths = (s, n) => { const y = +s.slice(0, 4), m = +s.slice(5, 7) - 1 + n; return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10); };
  const lastOfMonth = s => addDays(addMonths(monthStart(s), 1), -1);

  // Pure: buckets for [from, to] by week (Mon-Sun) or month. Each bucket: { start, end, lo, hi, miles, days, full }
  // lo/hi clip the bucket to the range; miles counts only days inside the range and inside the data.
  function buckets(miByDate, dataFrom, dataTo, from, to, unit) {
    const out = []; let s = unit === 'week' ? monday(from) : monthStart(from);
    while (s <= to) {
      const e = unit === 'week' ? addDays(s, 6) : lastOfMonth(s);
      const lo = s < from ? from : s, hi = e > to ? to : e;
      let miles = 0, days = 0;
      const a = lo < dataFrom ? dataFrom : lo, z = hi > dataTo ? dataTo : hi;
      for (let d = a; d <= z; d = addDays(d, 1)) { days++; miles += miByDate.get(d) || 0; }
      out.push({ start: s, end: e, lo, hi, miles: days ? miles : null, days, full: days > 0 && lo === s && hi === e && a === lo && z === hi });
      s = unit === 'week' ? addDays(s, 7) : addMonths(s, 1);
    }
    return out;
  }

  function rangeFor(dataFrom, dataTo) {
    const end = dataTo;
    if (st.preset === 'custom' && st.from && st.to) return st.from <= st.to ? [st.from, st.to] : [st.to, st.from];
    if (st.preset === '12m') return [addDays(shiftY(end, -1), 1), end];
    if (st.preset === '24m') return [addDays(shiftY(end, -2), 1), end];
    if (st.preset === 'all') return [dataFrom, end];
    return [end.slice(0, 4) + '-01-01', end]; // ytd
  }
  const yrLabel = (a, b) => a.slice(0, 4) === b.slice(0, 4) ? a.slice(0, 4) : a.slice(0, 4) + '–' + b.slice(2, 4);

  let wired = false;
  function wire() {
    if (wired) return; wired = true;
    $('mt-unit').querySelectorAll('button').forEach(b => b.addEventListener('click', () => { st.unit = b.dataset.u; save(); render(); }));
    $('mt-period').addEventListener('change', e => { st.preset = e.target.value; if (st.preset === 'custom' && (!st.from || !st.to)) { st.from = $('mt-from').value; st.to = $('mt-to').value; } save(); render(); });
    ['mt-from', 'mt-to'].forEach(id => $(id).addEventListener('change', () => { if (!$('mt-from').value || !$('mt-to').value) return; st.preset = 'custom'; st.from = $('mt-from').value; st.to = $('mt-to').value; save(); render(); }));
    let rt = null; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 150); });
  }

  function render() {
    const el = $('mt-chart'); if (!el) return;
    if (window.RF.sport && window.RF.sport() === 'lift') return;
    if ($('recap') && $('recap').hidden) return;
    const D = dash.data('daily');
    if (D.status === 'error') return fail(el);
    if (D.status !== 'ok') return;
    wire();
    el.classList.remove('dash-skeleton');
    if (!D.data.length) { el.replaceChildren(h('p', { class: 'rf-note', text: 'Load your watch history to see mileage over time.' })); return; }
    const mi = new Map(); D.data.forEach(r => mi.set(r.date, +r.miles || 0));
    const dataFrom = D.data[0].date, dataTo = D.data[D.data.length - 1].date;
    const [from, to] = rangeFor(dataFrom, dataTo);

    // controls reflect state
    $('mt-unit').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.u === st.unit)));
    $('mt-period').value = st.preset;
    $('mt-from').value = from; $('mt-to').value = to; $('mt-from').min = $('mt-to').min = ''; $('mt-from').max = $('mt-to').max = '';
    const C = dash.colors;
    // offsets whose shifted range overlaps the data
    const avail = []; for (let n = 1; n <= MAX_BACK; n++) { const a = shiftY(from, -n), b = shiftY(to, -n); if (b >= dataFrom && a <= dataTo) avail.push(n); }
    const on = new Set(st.back.filter(n => avail.includes(n)));
    $('mt-years').replaceChildren(...(avail.length ? avail.map(n => h('button', { class: 'chip mt-chip', type: 'button', style: '--sw:' + C[n], 'aria-pressed': String(on.has(n)), title: n + (n === 1 ? ' year' : ' years') + ' earlier', text: yrLabel(shiftY(from, -n), shiftY(to, -n)), onclick: () => { const s = new Set(st.back); s.has(n) ? s.delete(n) : s.add(n); st.back = [...s].sort(); save(); render(); } })) : [h('span', { class: 'rf-note', text: 'No earlier data for this range' })]));

    const cur = buckets(mi, dataFrom, dataTo, from, to, st.unit);
    const series = [{ n: 0, label: yrLabel(from, to), color: C[0], rows: cur }];
    [...on].sort().forEach(n => {
      const a = shiftY(from, -n), b = shiftY(to, -n);
      // build on the shifted calendar so weeks start on Mondays and months on the 1st of that year, then align by index
      const rows = buckets(mi, dataFrom, dataTo, a, b, st.unit);
      series.push({ n, label: yrLabel(a, b), color: C[n], rows });
    });

    // summary
    const tot = s => s.rows.reduce((t, r) => t + (r.miles || 0), 0);
    const cTot = tot(series[0]);
    const parts = [comma(Math.round(cTot)) + ' mi from ' + fmtD(from) + ' to ' + fmtD(to)];
    series.slice(1).forEach(s => { const t = tot(s); parts.push(s.label + ' same dates: ' + comma(Math.round(t)) + ' mi' + (t > 0 ? ' (' + (cTot >= t ? '+' : '') + Math.round((cTot - t) / t * 100) + '%)' : '')); });
    $('mt-sum').textContent = parts.join(' · ');
    legend('mt-lg', series.length > 1 ? series.map(s => [s.label, s.color, s.n ? 'line' : null]) : []);
    draw(el, series, from, to);
  }

  function draw(el, series, from, to) {
    const cur = series[0].rows, N = cur.length;
    el.innerHTML = ''; const W = el.clientWidth || 600, H = 280;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', (st.unit === 'week' ? 'Weekly' : 'Monthly') + ' miles from ' + from + ' to ' + to);
    const max = d3.max(series, s => d3.max(s.rows, r => r.miles || 0)) || 1;
    const y = d3.scaleLinear([0, max], [0, 1]).nice(); const ticks = y.ticks(4);
    const m = { l: measure(svg, ticks.map(String)) + 10, r: 8, t: 14, b: 26 }; const w = W - m.l - m.r, hh = H - m.t - m.b; y.range([hh, 0]);
    const x = d3.scaleLinear([0, Math.max(1, N - 1)], N > 1 ? [0, w] : [w / 2, w / 2]);
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    // x labels: pick about one label per 70px, on month or year starts
    const span = (Date.parse(to) - Date.parse(from)) / 864e5;
    const every = Math.max(1, Math.ceil(N / Math.max(2, Math.floor(w / 70))));
    const xt = g.append('g').attr('transform', 'translate(0,' + hh + ')');
    cur.forEach((r, i) => {
      let t;
      if (span > 800) { const newYear = i ? cur[i - 1].start.slice(0, 4) !== r.start.slice(0, 4) : r.lo.slice(5) <= '01-07'; if (!newYear) return; t = r.start.slice(0, 4) < r.lo.slice(0, 4) ? r.lo.slice(0, 4) : r.start.slice(0, 4); }
      else { if (i % every) return; t = st.unit === 'month' ? fmtD(r.start, r.start.slice(5, 7) === '01' || i === 0 ? '%b %Y' : '%b') : fmtD(r.lo, '%-d %b'); }
      xt.append('text').attr('x', x(i)).attr('y', 18).attr('text-anchor', N > 1 && i === 0 ? 'start' : i === N - 1 && N > 1 ? 'end' : 'middle').text(t).attr('fill', 'var(--cds-text-secondary)').style('font-size', '12px');
    });
    const line = d3.line().defined(r => r.miles != null).x((r, i) => x(i)).y(r => y(r.miles)).curve(d3.curveMonotoneX);
    // overlays first (behind), current year on top with a soft area
    series.slice(1).reverse().forEach(s => {
      const rows = s.rows.slice(0, N);
      g.append('path').datum(rows).attr('d', line).attr('fill', 'none').attr('stroke', s.color).attr('stroke-width', 2).attr('stroke-opacity', 0.85).attr('stroke-linejoin', 'round');
    });
    const area = d3.area().defined(r => r.miles != null).x((r, i) => x(i)).y0(hh).y1(r => y(r.miles)).curve(d3.curveMonotoneX);
    g.append('path').datum(cur).attr('d', area).style('fill', series[0].color).attr('fill-opacity', 0.12);
    g.append('path').datum(cur).attr('d', line).attr('fill', 'none').style('stroke', series[0].color).attr('stroke-width', 2.5).attr('stroke-linejoin', 'round');
    // partial last bucket (e.g. this week so far) gets an open marker so a low point is not misread
    const last = cur[N - 1]; if (last && last.miles != null && !last.full) g.append('circle').attr('cx', x(N - 1)).attr('cy', y(last.miles)).attr('r', 4).attr('fill', 'var(--color-bg)').style('stroke', series[0].color).attr('stroke-width', 2);
    if (N <= 1) cur.forEach((r, i) => { if (r.miles != null) g.append('circle').attr('cx', x(i)).attr('cy', y(r.miles)).attr('r', 4).style('fill', series[0].color); });

    const cross = g.append('line').attr('y1', 0).attr('y2', hh).attr('stroke', 'var(--cds-chart-axis)').attr('stroke-dasharray', '3 3').style('display', 'none');
    const dots = g.append('g').style('display', 'none');
    const tip = tipFor(el);
    const lab = r => st.unit === 'month' ? fmtD(r.start, '%B %Y') : 'Week of ' + fmtD(r.start, '%-d %b %Y');
    svg.on('pointermove', e => {
      const [px] = d3.pointer(e); const i = Math.max(0, Math.min(N - 1, Math.round(x.invert(px - m.l))));
      const r0 = cur[i]; if (!r0) return;
      cross.style('display', null).attr('x1', x(i)).attr('x2', x(i));
      dots.style('display', null).selectAll('circle').data(series.filter(s => s.rows[i] && s.rows[i].miles != null)).join('circle').attr('cx', x(i)).attr('cy', s => y(s.rows[i].miles)).attr('r', 4).style('fill', s => s.color).attr('stroke', 'var(--color-bg)').attr('stroke-width', 2);
      const row = (s, r) => '<div><i class="rf-sw" style="background:' + s.color + '"></i>' + esc(r ? lab(r) : s.label) + ': ' + (r && r.miles != null ? r.miles.toFixed(1) + ' mi' + (r.full ? '' : ' <span class="d">(' + r.days + ' of ' + (Math.round((Date.parse(r.end) - Date.parse(r.start)) / 864e5) + 1) + ' days)</span>') : 'no data') + '</div>';
      showTip(el, tip, x(i) + m.l, m.t, '<div class="d">' + esc(lab(r0)) + '</div>' + series.map(s => row(s, s.rows[i])).join(''));
    }).on('pointerleave', () => { tip.hidden = true; cross.style('display', 'none'); dots.style('display', 'none'); });
  }

  window.RFMileage = { buckets, shiftY, render };
  dash.onData(render); window.addEventListener('rf-tab', render);
})();
