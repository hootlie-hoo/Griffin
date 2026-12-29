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
  const zc = z => { const C = dash.colors; return ({ T: C[0], M: C[1], I: C[2], R: 'var(--z-r)', Race: C[4], Strength: C[5], E: 'var(--color-fg-muted)' })[z] || 'var(--color-fg-muted)'; };
  const pill = t => h('span', { class: 'pill', style: '--z:' + zc(t), text: t === 'E' ? 'Easy' : t });
  const D8 = 864e5, isoT = t => new Date(t).toISOString().slice(0, 10);
  const today = () => isoT(Date.now() - new Date().getTimezoneOffset() * 6e4);
  const addDays = (s, n) => isoT(Date.parse(s + 'T00:00:00Z') + n * D8);
  const monday = s => { const t = Date.parse(s + 'T00:00:00Z'); return isoT(t - ((new Date(t).getUTCDay() + 6) % 7) * D8); };
  // one-line notice at the bottom of the screen (used when a save fails so it never goes unnoticed)
  let toastT = null; const toast = t => { let el = document.getElementById('rf-toast'); if (!el) { el = h('div', { id: 'rf-toast', class: 'rf-toast', role: 'status', 'aria-live': 'polite' }); document.body.appendChild(el); } el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 5000); };
  // False for an element in a tab that is not open. Those are skipped on data changes and draw when their tab opens (rf-tab).
  const seen = id => { const el = document.getElementById(id); return !!el && !el.closest('.rf-pane[hidden]'); };
  window.RF = { seen, toast, today, addDays, monday, fp, pd, cleanAxis, grid, measure, fail, tipFor, showTip, esc, legend, h, fmtD, hms, zc, pill };

  // Nav: tabs Calendar | Trends | Wellness, plus Nutrition when GriffinConfig.features.nutrition is on. Planning starts from a calendar day. Every other screen opens as a sheet over the current tab.
  const NUTRI = !!(window.GriffinConfig && GriffinConfig.features && GriffinConfig.features.nutrition);
  { const sf = document.getElementById('sf-food'); if (sf) sf.hidden = !NUTRI; } // food-data credit only when Nutrition (which uses that data) is on
  if (!NUTRI) { const nb = document.querySelector('.rf-main [data-top="nutrition"]'), np = document.getElementById('nutrition'); if (nb) nb.remove(); if (np) np.remove(); }
  // Season (Premium planner) shows when GriffinConfig.features.season is on; js/season.js checks the entitlement.
  const SEASON = !!(window.GriffinConfig && GriffinConfig.features && GriffinConfig.features.season);
  if (!SEASON) { const sb = document.querySelector('.rf-main [data-top="season"]'), sp = document.getElementById('season'); if (sb) sb.remove(); if (sp) sp.remove(); }
  const TAB_OF = { ...(NUTRI ? { nutrition: 'nutrition' } : {}), ...(SEASON ? { season: 'season' } : {}), calendar: 'calendar', plan: 'calendar', 'plan-home': 'calendar', trends: 'trends-home', 'trends-home': 'trends-home', wellness: 'wellness', run: 'trends-home', lift: 'trends-home', 'run-home': 'trends-home', 'lift-home': 'trends-home' };
  const SPORT_OF = { run: 'run', 'run-home': 'run', 'run-plan': 'run', fitness: 'run', races: 'run', log: 'run', lift: 'lift', 'lift-home': 'lift', 'lift-plan': 'lift', 'lift-log': 'lift', 'lift-progress': 'lift', 'lift-muscles': 'lift', 'lift-sessions': 'lift' };
  const TITLE = { 'run-plan': 'Plan a run', 'lift-plan': 'Plan a lift', 'lift-log': 'Log a lift', fitness: 'Fitness and form', races: 'Races and blocks', recap: 'Annual Summary', log: 'Activity log', 'lift-progress': 'Progress by lift', 'lift-muscles': 'Muscles', 'lift-sessions': 'Sessions', session: 'Session', integrations: 'Integrations', avatar: 'Your avatar' };
  const SUBS = { run: ['fitness', 'races', 'recap', 'log'], lift: ['lift-progress', 'lift-muscles', 'lift-sessions', 'recap'] }; // the Overview views were dropped (12-08-26); their markup stays hidden
  const isSub = (id, sp) => id !== 'overview' && SUBS[sp].includes(id);
  const HASH = { season: 'season', nutrition: 'nutrition', calendar: 'calendar', 'trends-home': 'trends', wellness: 'wellness' };
  const state = { tab: 'calendar', sport: 'run', stack: [], sub: { run: 'fitness', lift: 'lift-progress' } };
  const trView = document.getElementById('tr-view');
  const mainBtns = [...document.querySelectorAll('.rf-main [data-top]')];
  const gs = document.getElementById('gs'), gsBody = document.getElementById('gs-body'), gsTitle = document.getElementById('gs-title'), gsPrev = document.getElementById('gs-prev');
  const homes = new Map(); // pane id -> placeholder comment where it lives in the page
  const pane = id => document.getElementById(id);
  const park = id => { const el = pane(id); if (!el || homes.has(id)) return; const mark = document.createComment('home:' + id); el.parentNode.insertBefore(mark, el); homes.set(id, mark); };
  const unpark = id => { const el = pane(id), mark = homes.get(id); if (el && mark && el.parentNode !== mark.parentNode) mark.parentNode.insertBefore(el, mark.nextSibling); if (el) el.hidden = true; };
  const sheetId = () => state.stack[state.stack.length - 1] || null;
  const link = () => { const sh = sheetId(); const sb = state.tab === 'trends-home' && state.sub[state.sport] !== 'overview' ? '/' + state.sub[state.sport] : ''; dash.setLink(HASH[state.tab] + (state.tab === 'trends-home' ? '/' + state.sport + sb : '') + (sh ? '/' + sh : '')); };
  const apply = () => {
    mainBtns.forEach(b => b.setAttribute('aria-selected', String(TAB_OF[b.dataset.top] === state.tab)));
    // Trends: the chosen sub view lives inline under the fixed Run / Lift bar
    const cur = state.tab === 'trends-home' ? state.sub[state.sport] : 'overview';
    [...new Set([...SUBS.run, ...SUBS.lift])].filter(id => id !== 'overview' && id !== cur && !state.stack.includes(id)).forEach(id => { const el = pane(id); if (el && trView && el.parentNode === trView) unpark(id); });
    if (cur !== 'overview' && trView && pane(cur) && !state.stack.includes(cur)) { park(cur); if (pane(cur).parentNode !== trView) trView.appendChild(pane(cur)); }
    document.querySelectorAll('.rf-pane').forEach(p => { if (!state.stack.includes(p.id)) p.hidden = p.id !== state.tab && !(p.id === cur && cur !== 'overview'); });
    document.querySelectorAll('.tr-sub').forEach(row => { row.hidden = row.dataset.subSport !== state.sport; row.querySelectorAll('[data-sub]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.sub === state.sub[state.sport]))); });
    document.querySelectorAll('[data-sport-pick]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sportPick === state.sport)));
    const rh = pane('run-home'), lh = pane('lift-home'); if (rh) rh.hidden = true; if (lh) lh.hidden = true;
    const sh = sheetId();
    if (gs) {
      gs.hidden = !sh; document.body.classList.toggle('gs-on', !!sh);
      if (sh) { gsBody.querySelectorAll(':scope > .rf-pane').forEach(p => { p.hidden = p.id !== sh; }); gsTitle.textContent = TITLE[sh] || ''; gsPrev.hidden = state.stack.length < 2; }
    }
    document.documentElement.dataset.sport = state.sport; document.documentElement.dataset.top = state.tab;
    window.dispatchEvent(new Event('rf-tab'));
  };
  const openSheet = (id, push) => {
    if (!pane(id)) return;
    park(id); const el = pane(id); gsBody.appendChild(el); el.hidden = false;
    const i = state.stack.indexOf(id); if (i >= 0) state.stack.splice(i, 1);
    state.stack.push(id); apply(); gsBody.scrollTop = 0;
    if (push !== false) history.pushState({ gs: state.stack.length }, '', location.href);
  };
  const closeTop = () => { const id = state.stack.pop(); if (id) unpark(id); apply(); };
  const closeAll = () => { while (state.stack.length) unpark(state.stack.pop()); apply(); };
  const show = (id, sport) => {
    if (!id) return; if (id === 'integrations' && window.GriffinSetup) { GriffinSetup.open('connections'); return; } // lives in Settings
    if (sport === 'run' || sport === 'lift') state.sport = sport; else if (SPORT_OF[id]) state.sport = SPORT_OF[id];
    if (TAB_OF[id]) { if (state.stack.length) closeAll(); state.tab = TAB_OF[id]; apply(); return; }
    if (isSub(id, state.sport) || (sport == null && !SPORT_OF[id] && isSub(id, state.sport === 'run' ? 'lift' : 'run') && (state.sport = state.sport === 'run' ? 'lift' : 'run'))) { if (state.stack.length) closeAll(); state.tab = 'trends-home'; state.sub[state.sport] = id; apply(); (document.scrollingElement && (document.scrollingElement.scrollTop = 0)); return; }
    if (pane(id)) openSheet(id);
  };
  // history: the phone's Back closes the top sheet
  let skip = 0; // pops we caused ourselves when closing several sheets at once
  window.addEventListener('popstate', () => { if (skip) { skip -= 1; link(); return; } if (state.stack.length) { closeTop(); link(); } });
  const back = () => { if (state.stack.length) history.back(); };
  if (gs) { document.getElementById('gs-x').addEventListener('click', () => { const n = state.stack.length; if (!n) return; skip += 1; closeAll(); link(); history.go(-n); }); document.getElementById('gs-scrim').addEventListener('click', back); gsPrev.addEventListener('click', back); }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.stack.length && !document.querySelector('.cal-modal:not([hidden]), .gf-modal:not([hidden])')) back(); });
  mainBtns.forEach(b => b.addEventListener('click', () => { const n = state.stack.length; if (n) { skip += 1; closeAll(); history.go(-n); } show(b.dataset.top); link(); (document.scrollingElement && (document.scrollingElement.scrollTop = 0)); }));
  document.addEventListener('click', e => {
    const sp = e.target.closest && e.target.closest('[data-sport-pick]'); if (sp) { state.sport = sp.dataset.sportPick; apply(); link(); return; }
    const sb = e.target.closest && e.target.closest('[data-sub]'); if (sb) { state.sub[state.sport] = sb.dataset.sub; apply(); link(); const bar = document.querySelector('.tr-bar'); if (bar && bar.getBoundingClientRect().top <= 1) bar.scrollIntoView({ block: 'start' }); return; }
    const g = e.target.closest && e.target.closest('[data-go]'); if (!g) return; show(g.dataset.go, g.dataset.sp); link();
  });
  const fromHash = () => {
    const [a, b, c] = location.hash.slice(1).split('/');
    if ((a === 'run' || a === 'lift') && b && TAB_OF[b] && b !== 'run-home' && b !== 'lift-home') { state.sport = a; state.tab = TAB_OF[b]; apply(); return; }
    if (a === 'run' || a === 'lift') { state.sport = a; state.tab = 'trends-home'; if (b && isSub(b, a)) { state.sub[a] = b; apply(); return; } if (b && pane(b) && !TAB_OF[b]) { apply(); openSheet(b, false); return; } apply(); return; } // older links
    if (TAB_OF[a]) { state.tab = TAB_OF[a]; if (b === 'run' || b === 'lift') state.sport = b; let sh = (b === 'run' || b === 'lift') ? c : b; if (state.tab === 'trends-home' && sh && isSub(sh, state.sport)) { state.sub[state.sport] = sh; sh = location.hash.slice(1).split('/')[3]; } apply(); if (sh && pane(sh) && !TAB_OF[sh] && sh !== 'session') openSheet(sh, false); return; }
    if (a && pane(a)) { show(a); return; }
    apply();
  };
  // A fresh load always opens on Calendar with every toggle at its first option; links only steer navigation within a running page.
  apply(); link(); window.addEventListener('hashchange', () => { if (!state.stack.length && !skip) fromHash(); });
  window.RF.sport = () => state.sport;
  window.RF.top = () => state.tab;
  window.RF.sheet = sheetId;
  window.RF.back = back;
  window.RF.show = (id, sport) => { show(id, sport); link(); };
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

// Auto-update: when the app comes back to the screen, check for a newer build and reload (the phone's home-screen app
// otherwise keeps an old copy). Skips while a sheet or form is open so nothing typed is lost.
(function () {
  const mine = (document.querySelector('meta[name=griffin-build]') || {}).content; if (!mine) return;
  let last = 0;
  async function check() {
    if (Date.now() - last < 60e3) return; last = Date.now();
    try {
      const t = await (await fetch(location.pathname + '?b=' + Date.now(), { cache: 'no-store' })).text();
      const m = t.match(/name="griffin-build" content="([^"]+)"/); if (!m || m[1] === mine) return;
      const busy = (window.RF && RF.sheet && RF.sheet()) || document.querySelector('.cal-modal:not([hidden]), .gf-modal:not([hidden])') || (document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName));
      if (busy) { window.RF && RF.toast && RF.toast('A new version of Griffin is ready. It loads next time you open the app.'); return; }
      location.reload();
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setTimeout(check, 4000);
})();

// Offline use: sw.js keeps Griffin's own files on the device.
if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(e => console.warn('offline copy', e)));
