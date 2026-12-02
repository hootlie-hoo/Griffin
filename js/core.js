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
  const D8 = 864e5, isoT = t => new Date(t).toISOString().slice(0, 10);
  const today = () => isoT(Date.now() - new Date().getTimezoneOffset() * 6e4);
  const addDays = (s, n) => isoT(Date.parse(s + 'T00:00:00Z') + n * D8);
  const monday = s => { const t = Date.parse(s + 'T00:00:00Z'); return isoT(t - ((new Date(t).getUTCDay() + 6) % 7) * D8); };
  // one-line notice at the bottom of the screen (used when a save fails so it never goes unnoticed)
  let toastT = null; const toast = t => { let el = document.getElementById('rf-toast'); if (!el) { el = h('div', { id: 'rf-toast', class: 'rf-toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(el); } el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 5000); };
  window.RF = { toast, today, addDays, monday, fp, pd, cleanAxis, grid, measure, fail, tipFor, showTip, esc, legend, h, fmtD, hms, zc, pill };

  // Nav: Calendar | Run | Lift | Wellness. Run and Lift each have Overview / Plan / (Log) / Statistics; Statistics has its own row of views.
  const STATS = { run: ['fitness', 'races', 'recap', 'log'], lift: ['lift-progress', 'lift-muscles', 'lift-sessions', 'recap'] };
  const OWN = { run: ['run-home', 'run-plan', 'fitness', 'races', 'log'], lift: ['lift-home', 'lift-plan', 'lift-log', 'lift-progress', 'lift-muscles', 'lift-sessions'] };
  const HOME = { run: 'run-home', lift: 'lift-home' };
  const state = { top: 'calendar', sport: 'run', pane: 'calendar', last: { run: 'run-home', lift: 'lift-home' }, lastStats: { run: 'fitness', lift: 'lift-progress' } };
  const mainBtns = [...document.querySelectorAll('.rf-main button')];
  const navs = [...document.querySelectorAll('.rf-tabs')], statRows = [...document.querySelectorAll('.rf-stats')];
  const apply = () => {
    const inSport = state.top === 'run' || state.top === 'lift';
    const isStats = inSport && STATS[state.sport].includes(state.pane);
    mainBtns.forEach(b => b.setAttribute('aria-selected', String(b.dataset.top === state.top)));
    navs.forEach(n => { n.hidden = !inSport || n.dataset.sport !== state.sport; n.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.pane === 'stats' ? isStats : b.dataset.pane === state.pane))); });
    statRows.forEach(r => { r.hidden = !isStats || r.dataset.stats !== state.sport; r.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.pane === state.pane))); });
    const bk = document.getElementById('rf-back'); if (bk) { bk.hidden = !inSport || state.pane === HOME[state.sport] || state.pane === 'session'; bk.querySelector('span').textContent = (state.sport === 'run' ? 'Run' : 'Lift') + ' summary'; }
    document.querySelectorAll('.rf-pane').forEach(p => { p.hidden = p.id !== state.pane; });
    document.documentElement.dataset.sport = state.sport; document.documentElement.dataset.top = state.top;
    window.dispatchEvent(new Event('rf-tab'));
  };
  const show = (id, sport) => {
    if (id === 'calendar' || id === 'wellness' || id === 'integrations') { state.top = id; state.pane = id; apply(); return; }
    if (id === 'run' || id === 'lift') { sport = id; id = state.last[id] || HOME[id]; }
    if (!sport) sport = OWN.lift.includes(id) ? 'lift' : OWN.run.includes(id) ? 'run' : state.sport;
    if (!document.getElementById(id)) id = HOME[sport];
    state.top = sport; state.sport = sport; state.pane = id; state.last[sport] = id; if (STATS[sport].includes(id)) state.lastStats[sport] = id; apply();
  };
  const link = () => dash.setLink(state.top === 'calendar' || state.top === 'wellness' || state.top === 'integrations' ? state.top : state.sport + '/' + state.pane);
  mainBtns.forEach(b => b.addEventListener('click', () => { show(b.dataset.top); link(); }));
  navs.forEach(n => n.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { const sp = n.dataset.sport; show(b.dataset.pane === 'stats' ? state.lastStats[sp] : b.dataset.pane, sp); link(); })));
  statRows.forEach(r => r.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { show(b.dataset.pane, r.dataset.stats); link(); })));
  document.addEventListener('click', e => { const g = e.target.closest && e.target.closest('[data-go]'); if (!g) return; const sp = g.dataset.sp || (g.closest('#lift-home') ? 'lift' : g.closest('#run-home') ? 'run' : undefined); show(g.dataset.go, sp); link(); const nav = document.querySelector('.rf-nav'); if (nav) nav.scrollIntoView({ block: 'nearest' }); });
  const bkb = document.getElementById('rf-back'); if (bkb) bkb.addEventListener('click', () => { show(HOME[state.sport], state.sport); link(); });
  const fromHash = () => {
    const [a, b] = location.hash.slice(1).split('/');
    if ((a === 'run' || a === 'lift') && b && document.getElementById(b)) show(b, a);
    else if (a === 'run' || a === 'lift') show(a);
    else if (a && document.getElementById(a) && document.getElementById(a).classList.contains('rf-pane')) show(a);
    else apply();
  };
  fromHash(); window.addEventListener('hashchange', fromHash);
  window.RF.sport = () => state.sport;
  window.RF.top = () => state.top;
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

// Account menu
(function () {
  const btn = document.getElementById('hx-acct-btn'), pop = document.getElementById('hx-actions'); if (!btn || !pop) return;
  const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  btn.addEventListener('click', e => { e.stopPropagation(); pop.hidden = !pop.hidden; btn.setAttribute('aria-expanded', String(!pop.hidden)); });
  document.addEventListener('click', e => { if (!pop.hidden && !pop.contains(e.target) && e.target !== btn) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  pop.addEventListener('click', e => { if (e.target.closest('button')) setTimeout(close, 0); });
  const who = () => { const u = window.GriffinCloud && GriffinCloud.state && GriffinCloud.state.user; const av = document.getElementById('hx-av'); if (av) av.textContent = u && (u.displayName || u.email) ? (u.displayName || u.email).trim()[0].toUpperCase() : 'G'; };
  if (window.GriffinCloud && GriffinCloud.ready) GriffinCloud.ready.then(who).catch(() => {}); setTimeout(who, 2000);
})();
