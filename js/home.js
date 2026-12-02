// This-week banner (all activities) and the Run / Lift overview pages.
(function () {
  const $ = id => document.getElementById(id);
  const DAY = 864e5;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const { today } = window.RF;
  const addD = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * DAY);
  const { monday } = window.RF;
  const fd = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { timeZone: 'UTC', ...(o || { weekday: 'short', day: 'numeric', month: 'short' }) });
  const rel = d => { const t = today(); if (d === t) return 'Today'; if (d === addD(t, 1)) return 'Tomorrow'; return fd(d); };
  const n1 = v => (Math.round(v * 10) / 10).toString();
  const hm = v => { const m = Math.round(v); return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const D = k => { const x = dash.data(k); return x && Array.isArray(x.data) ? x.data : []; };
  const kindOf = p => p.kind || 'run';
  const isRun = p => kindOf(p) === 'run' || kindOf(p) === 'race';
  const liftObj = p => { try { return typeof p.lift === 'string' ? JSON.parse(p.lift) : p.lift || null; } catch (e) { return null; } };
  const loggedSets = p => { const L = liftObj(p); if (!L) return 0; let n = 0; for (const b of L.blocks || []) for (const it of b.items || []) n += (it.log || []).length; return n; };
  const liftDone = p => +p.lift_done === 1 || p.lift_done === true;
  const byDate = (a, b) => a.date.localeCompare(b.date) || (+a.order || 0) - (+b.order || 0);

  function tile(lab, val, unit, det, cls, go) {
    const t = el(go ? 'button' : 'div', 'st' + (go ? ' st-go' : '')); if (go) { t.type = 'button'; t.dataset.go = go; }
    const v = el('span', 'val'); v.append(document.createTextNode(val)); if (unit) v.append(el('small', '', unit));
    t.append(el('span', 'lab', lab), v, el('span', 'det' + (cls ? ' ' + cls : ''), det || ''));
    return t;
  }

  // next planned item that isn't done yet
  function upcoming(plan, daily, from, to) {
    const t = today(); const ranToday = (daily.find(r => r.date === t) || {}).miles > 0 || D('runs').some(r => r.date === t);
    return plan.filter(p => p.date && p.date >= from && p.date <= to && kindOf(p) !== 'note')
      .filter(p => !(kindOf(p) === 'lift' && liftDone(p)))
      .filter(p => !(p.date === t && isRun(p) && ranToday))
      .sort(byDate);
  }
  const exNames = p => { const L = liftObj(p); const LP = window.RFLiftPlan; if (!L || !LP) return ''; const n = (L.blocks || []).flatMap(b => (b.items || []).map(i => LP.ex(i.ex).name)); return n.length ? n.slice(0, 2).join(', ') + (n.length > 2 ? ' +' + (n.length - 2) : '') : ''; };
  const label = p => ((kindOf(p) === 'lift' && (!p.title || /^(lift|strength)$/i.test(p.title)) && exNames(p)) || p.title || (isRun(p) ? 'Run' : kindOf(p) === 'lift' ? 'Strength' : 'Workout')) + (isRun(p) && +p.planned_mi && !/\d/.test(p.title || '') ? ' · ' + n1(+p.planned_mi) + ' mi' : '');

  function banner() {
    if (!$('wk-lede')) return;
    const t = today(), w0 = monday(t), w6 = addD(w0, 6), dow = gap(w0, t);
    const plan = D('plan'), daily = D('daily'), fit = (dash.data('fitness').data || []), well = D('wellness');
    $('wk-range').textContent = fd(w0, { day: 'numeric', month: 'short' }) + ' to ' + fd(w6, { day: 'numeric', month: 'short' });
    const inW = r => r.date >= w0 && r.date <= w6;
    // load
    const actual = fit.filter(r => +r.projected !== 1);
    const sumLoad = (a, b) => actual.filter(r => r.date >= a && r.date <= b).reduce((s, r) => s + (+r.load || 0), 0);
    const lw = sumLoad(w0, t), pw = sumLoad(addD(w0, -7), addD(t, -7));
    const projW = fit.filter(r => inW(r)).reduce((s, r) => s + (+r.load || 0), 0);
    const f = actual[actual.length - 1];
    // running
    const miDone = daily.filter(inW).reduce((s, r) => s + (+r.miles || 0), 0);
    const runPlan = plan.filter(p => inW(p) && isRun(p)); const miPlan = runPlan.reduce((s, p) => s + (+p.planned_mi || 0), 0);
    const runsDone = D('runs').filter(inW).length;
    // strength
    const liftPlan = plan.filter(p => inW(p) && kindOf(p) === 'lift');
    const liftsDone = Math.max(liftPlan.filter(liftDone).length, daily.filter(inW).reduce((s, r) => s + (+r.lifts || 0), 0));
    const sets = liftPlan.filter(liftDone).reduce((s, p) => s + loggedSets(p), 0);
    // next
    const nx = upcoming(plan, daily, t, addD(t, 30))[0];
    // recovery
    const W = well.filter(r => r.hrv != null || r.sleep_min != null);
    const lastW = W[W.length - 1];
    const avg = (k, n) => { const v = W.filter(r => r.date > addD(t, -n) && r[k] != null).map(r => +r[k]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

    if (window.GriffinTiles) window.GriffinTiles.render('week');
    const left = runPlan.filter(p => p.date > t || (p.date === t && !(daily.find(r => r.date === t) || {}).miles && !D('runs').some(r => r.date === t))).length + liftPlan.filter(p => !liftDone(p) && p.date >= t).length;
    $('wk-lede').textContent = (dow === 6 ? 'Last day of the week. ' : '') + (left ? left + ' session' + (left === 1 ? '' : 's') + ' still planned this week.' : 'Nothing else planned this week.') + (nx ? ' Next: ' + label(nx) + ', ' + rel(nx.date).toLowerCase().replace(/^(mon|tue|wed|thu|fri|sat|sun)/i, m => m[0].toUpperCase() + m.slice(1)) + '.' : '');
  }
  const gap = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);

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

  // Plan tab: today's sessions first, then the next 7 days (runs and lifts together)
  function planHome() {
    const tb = $('pl-today'), nb = $('pl-next'); if (!tb || !nb) return;
    const t = today(); const LP = window.RFLiftPlan || {}; const all = upcoming(D('plan'), D('daily'), t, addD(t, 6));
    const act = p => kindOf(p) === 'lift' ? [['Log', () => LP.log && LP.log(p)], ['Edit', () => LP.edit && LP.edit(p)]] : [['Open', () => window.Plan && Plan.openEditor ? Plan.openEditor(p) : window.RF.show('calendar')]];
    const det = p => { if (kindOf(p) === 'lift') { const L = liftObj(p); const n = L ? (L.blocks || []).reduce((s, b) => s + (b.items || []).length, 0) : 0; return [n ? n + ' exercises' : '', +p.planned_min ? 'about ' + Math.round(+p.planned_min) + ' min' : ''].filter(Boolean).join(' · '); } return [+p.planned_min ? 'about ' + Math.round(+p.planned_min) + ' min' : '', window.Coros && window.Coros.synced && window.Coros.synced(p) ? 'on watch' : ''].filter(Boolean).join(' · '); };
    const tod = all.filter(p => p.date === t);
    tb.replaceChildren(...(tod.length ? tod.map(p => { const c = el('div', 'pl-tcard'); c.append(el('span', 'pl-k', 'Today'), el('span', 'pl-t', label(p)), el('span', 'pl-d', det(p) || '')); const bs = el('div', 'pl-tb'); act(p).forEach(([x, fn], i) => { const b = el('button', i ? 'tb-btn' : 'tb-btn pl-go', x); b.type = 'button'; b.onclick = fn; bs.append(b); }); c.append(bs); return c; }) : [(() => { const c = el('div', 'pl-tcard pl-rest'); c.append(el('span', 'pl-k', 'Today'), el('span', 'pl-t', 'Nothing planned'), el('span', 'pl-d', 'Plan something below, or enjoy the rest day.')); return c; })()]));
    const nx = all.filter(p => p.date !== t);
    if (nx.length) nb.replaceChildren(...nx.map(p => row(rel(p.date), label(p), det(p), act(p))));
    else empty(nb, 'Nothing else planned in the next 7 days.');
  }
  function draw() { try { banner(); } catch (e) { console.error('banner', e); } const top = window.RF && window.RF.top && window.RF.top(); if (top === 'trends-home') { runHome(); liftHome(); } if (top === 'plan-home') planHome(); }
  dash.onData(draw); window.addEventListener('rf-tab', draw); window.addEventListener('griffin-data', () => setTimeout(draw, 300));
  window.GriffinHome = { draw, upcoming };
})();
