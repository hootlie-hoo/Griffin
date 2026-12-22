// The Run / Lift overview pages.
(function () {
  const $ = id => document.getElementById(id);
  const { today } = window.RF;
  const fd = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { timeZone: 'UTC', ...(o || { weekday: 'short', day: 'numeric', month: 'short' }) });
  const n1 = v => (Math.round(v * 10) / 10).toString();
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const D = k => { const x = dash.data(k); return x && Array.isArray(x.data) ? x.data : []; };
  const kindOf = p => p.kind || 'run';
  const liftObj = p => { try { return typeof p.lift === 'string' ? JSON.parse(p.lift) : p.lift || null; } catch (e) { return null; } };
  const loggedSets = p => { const L = liftObj(p); if (!L) return 0; let n = 0; for (const b of L.blocks || []) for (const it of b.items || []) n += (it.log || []).length; return n; };
  const liftDone = p => +p.lift_done === 1 || p.lift_done === true;

  function row(date, title, det, actions, opt) {
    const r = el('div', 'hm-row'); opt = opt || {}; if (opt.today) r.classList.add('hm-today'); if (opt.open) { r.classList.add('hm-click'); r.tabIndex = 0; r.setAttribute('role', 'button'); r.onclick = e => { if (!e.target.closest('button')) opt.open(); }; r.onkeydown = e => { if (e.key === 'Enter') opt.open(); }; } const l = el('div', 'hm-l'); l.append(el('span', 'hm-date', date), el('span', 'hm-ti', title)); if (det) l.append(el('span', 'hm-det', det));
    r.append(l); if (actions && actions.length) { const a = el('div', 'hm-btns'); actions.forEach(([txt, fn]) => { const b = el('button', 'tb-btn', txt); b.type = 'button'; b.onclick = fn; a.append(b); }); r.append(a); }
    return r;
  }
  const empty = (box, t) => box.replaceChildren(el('p', 'rf-note', t));

  function runHome() {
    const rb = $('rh-recent'); if (!rb) return;
    const R = D('runs').slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
    const TY = { E: 'Easy', T: 'Threshold', M: 'Marathon pace', I: 'Intervals', R: 'Reps', L: 'Long', Race: 'Race' };
    if (R.length) rb.replaceChildren(...R.map(r => row(fd(r.date), (TY[r.type] || r.type || 'Run') + ' · ' + n1(+r.miles) + ' mi', [r.avg_pace ? r.avg_pace + '/mi' : '', +r.avg_hr ? r.avg_hr + ' bpm' : ''].filter(Boolean).join(' · '), null, { open: () => window.GriffinSession && GriffinSession.open(r.id) })));
    else empty(rb, 'No runs on file yet.');
  }
  function liftHome() {
    const rb = $('lh-recent'); if (!rb) return;
    const LP = window.RFLiftPlan || {};
    const done = D('plan').filter(p => kindOf(p) === 'lift' && liftDone(p)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);
    if (done.length) rb.replaceChildren(...done.map(p => row(fd(p.date), p.title || 'Strength', loggedSets(p) ? loggedSets(p) + ' sets logged' : '', [['Repeat', () => LP.repeat && LP.repeat(p)]], { open: () => window.GriffinSession && GriffinSession.openLift(p.date, p) })));
    else empty(rb, 'No logged sessions yet.');
  }

  function draw() { const top = window.RF && window.RF.top && window.RF.top(); if (top === 'trends-home') { runHome(); liftHome(); } }
  dash.onData(draw); window.addEventListener('rf-tab', draw); window.addEventListener('griffin-data', () => setTimeout(draw, 300));
  window.GriffinHome = { draw };
})();
