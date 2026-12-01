(function () {
  const fp = s => { s = Math.round(+s); if (!isFinite(s)) return ''; return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const pd = d => new Date(String(d).slice(0, 10) + (String(d).length === 7 ? '-15' : '') + 'T00:00:00Z');
  const cleanAxis = g => { g.attr('font-size', null).attr('font-family', null); g.selectAll('text').attr('fill', 'var(--cds-text-secondary)').style('font-size', '12px'); g.selectAll('line').attr('stroke', 'var(--cds-chart-axis)'); g.select('.domain').attr('stroke', 'var(--cds-chart-axis)'); };
  const grid = (g, scale, w, ticks) => { g.selectAll('line.g').data(ticks).join('line').attr('class', 'g').attr('x1', 0).attr('x2', w).attr('y1', d => scale(d)).attr('y2', d => scale(d)).attr('stroke', 'var(--cds-chart-grid)').attr('stroke-width', 1); };
  const measure = (svg, texts) => { const t = svg.append('text').style('font-size', '12px'); let m = 0; texts.forEach(s => { t.text(s); m = Math.max(m, t.node().getComputedTextLength()); }); t.remove(); return m; };
  const fail = el => { el.innerHTML = ''; const d = document.createElement('div'); d.className = 'rf-fail'; d.innerHTML = '<i></i>Failed to load'; el.appendChild(d); el.classList.remove('dash-skeleton'); };
  const tipFor = el => { let t = el.querySelector(':scope > .rf-tip'); if (!t) { t = document.createElement('div'); t.className = 'rf-tip'; t.hidden = true; el.appendChild(t); } return t; };
  const showTip = (el, tip, x, y, html) => { tip.innerHTML = html; tip.hidden = false; const W = el.clientWidth; const tw = tip.offsetWidth; let left = x + 14; if (left + tw > W) left = x - tw - 14; if (left < 0) left = 0; tip.style.left = left + 'px'; tip.style.top = Math.max(0, y) + 'px'; };
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const legend = (id, items) => { const el = typeof id === 'string' ? document.getElementById(id) : id; if (!el) return; el.innerHTML = ''; items.forEach(([label, color, kind]) => { const s = document.createElement('span'); const sw = document.createElement('i'); sw.className = 'rf-sw' + (kind && kind !== 'hollow' ? ' ' + kind : ''); if (kind === 'hollow') { sw.style.border = '2px solid ' + color; sw.style.background = 'transparent'; sw.style.width = '6px'; sw.style.height = '6px'; } else sw.style.background = color; s.appendChild(sw); s.appendChild(document.createTextNode(label)); el.appendChild(s); }); };
  const h = (tag, props, ...kids) => {
    const e = document.createElement(tag);
    if (props) Object.entries(props).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'style') e.style.cssText = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'value' || k === 'hidden' || k === 'disabled' || k === 'draggable') e[k] = v;
      else e.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach(c => { if (c == null || c === false) return; e.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c))); });
    return e;
  };
  const fmtD = (s, f) => d3.utcFormat(f || '%-d %b %Y')(pd(s));
  const hms = s => { s = Math.round(+s); if (!isFinite(s) || s <= 0) return ''; const hh = Math.floor(s / 3600), mm = Math.floor(s % 3600 / 60), ss = s % 60; return (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0'); };
  const zc = z => { const C = dash.colors; return ({ T: C[0], M: C[1], I: C[2], R: C[3], Race: C[4], Strength: C[5], E: 'var(--color-fg-muted)' })[z] || 'var(--color-fg-muted)'; };
  const pill = t => h('span', { class: 'pill', style: '--z:' + zc(t), text: t === 'E' ? 'Easy' : t });
  window.RF = { fp, pd, cleanAxis, grid, measure, fail, tipFor, showTip, esc, legend, h, fmtD, hms, zc, pill };

  // Two-level nav: sport (Run / Lift) then a sub-nav per sport. Calendar and Recap are shared panes.
  const LIFT_ONLY = ['lift-log', 'lift-plan', 'lift-muscles', 'lift-progress', 'lift-sessions'], RUN_ONLY = ['run-plan', 'fitness', 'races', 'log'];
  const state = { sport: 'run', pane: 'calendar', last: { run: 'calendar', lift: 'lift-log' } };
  const sportBtns = [...document.querySelectorAll('.rf-sport button')];
  const navs = [...document.querySelectorAll('.rf-tabs')];
  const apply = () => {
    sportBtns.forEach(b => b.setAttribute('aria-selected', String(b.dataset.sport === state.sport)));
    navs.forEach(n => { n.hidden = n.dataset.sport !== state.sport; n.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.pane === state.pane))); });
    document.querySelectorAll('[data-sport-show]').forEach(el => { el.hidden = el.dataset.sportShow !== state.sport; });
    document.querySelectorAll('.rf-pane').forEach(p => { p.hidden = p.id !== state.pane; });
    document.documentElement.dataset.sport = state.sport;
    window.dispatchEvent(new Event('rf-tab'));
  };
  const show = (id, sport) => {
    if (!sport) sport = LIFT_ONLY.includes(id) ? 'lift' : RUN_ONLY.includes(id) ? 'run' : state.sport;
    state.sport = sport; state.pane = id; state.last[sport] = id; apply();
  };
  const link = () => dash.setLink(state.sport + '/' + state.pane);
  sportBtns.forEach(b => b.addEventListener('click', () => { show(state.last[b.dataset.sport], b.dataset.sport); link(); }));
  navs.forEach(n => n.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { show(b.dataset.pane, n.dataset.sport); link(); })));
  const fromHash = () => { const [a, b] = location.hash.slice(1).split('/'); if (b && document.getElementById(b)) show(b, a === 'lift' ? 'lift' : 'run'); else if (a && document.getElementById(a) && document.getElementById(a).classList.contains('rf-pane')) show(a); else apply(); };
  fromHash(); window.addEventListener('hashchange', fromHash);
  window.RF.sport = () => state.sport;
  window.RF.show = (id, sport) => { show(id, sport); link(); const nav = document.querySelector('.rf-nav'); if (nav) nav.scrollIntoView({ block: 'nearest' }); };
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => dash.touch(), 150); });

  dash.onData(() => {
    const H = dash.data('hero');
    document.querySelectorAll('[data-hero]').forEach(el => {
      const [m, f] = el.dataset.hero.split('.');
      if (H.status === 'ok' && Array.isArray(H.data)) {
        const row = H.data.find(r => r.metric === m);
        el.textContent = row ? row[f] : '—'; el.classList.remove('dash-skeleton');
        if (row && f === 'detail') { el.classList.toggle('up', row.dir === 'up'); el.classList.toggle('down', row.dir === 'down'); }
      } else if (H.status === 'error') { el.textContent = '—'; el.classList.remove('dash-skeleton'); }
    });
  });
})();
