// Customizable stat tiles: the This-week banner and the Run / Lift "at a glance" rows.
// Each group has a catalogue of metrics; the user picks which tiles show and in what order (saved in settings, synced).
(function () {
  const DAY = 864e5;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const today = () => iso(Date.now() - new Date().getTimezoneOffset() * 6e4);
  const addD = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * DAY);
  const monday = d => { const t = Date.parse(d + 'T00:00:00Z'); return iso(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY); };
  const fd = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { timeZone: 'UTC', ...(o || { weekday: 'short', day: 'numeric', month: 'short' }) });
  const rel = d => { const t = today(); if (d === t) return 'Today'; if (d === addD(t, 1)) return 'Tomorrow'; return fd(d); };
  const n1 = v => (Math.round(v * 10) / 10).toLocaleString();
  const n0 = v => Math.round(v).toLocaleString();
  const hm = v => { const m = Math.round(v); return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
  const pace = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;
  const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(v);
  const D = k => { const x = window.dash && dash.data(k); return x && Array.isArray(x.data) ? x.data : []; };
  const kindOf = p => p.kind || 'run';
  const isRun = p => kindOf(p) === 'run' || kindOf(p) === 'race';
  const liftObj = p => { try { return typeof p.lift === 'string' ? JSON.parse(p.lift) : p.lift || null; } catch (e) { return null; } };
  const setsOf = p => { const L = liftObj(p); let n = 0; if (L) for (const b of L.blocks || []) for (const it of b.items || []) n += (it.log || []).length; return n; };
  const done = p => +p.lift_done === 1 || p.lift_done === true;

  function ctx() {
    const t = today(), w0 = monday(t);
    const daily = D('daily'), runs = D('runs'), acts = D('activities'), plan = D('plan'), races = D('races'), well = D('wellness');
    const fitAll = (window.dash && dash.data('fitness').data) || []; const fit = fitAll.filter(r => +r.projected !== 1);
    const mi = (a, b) => daily.reduce((s, r) => s + (r.date >= a && r.date <= b ? +r.miles || 0 : 0), 0);
    const liftPlans = plan.filter(p => kindOf(p) === 'lift');
    const liftDays = new Set([...acts.filter(a => a.sport === 'training').map(a => a.date), ...liftPlans.filter(done).map(p => p.date)]);
    const sessions = (a, b) => [...liftDays].filter(d => d >= a && d <= b).length;
    const sets = (a, b) => liftPlans.filter(p => done(p) && p.date >= a && p.date <= b).reduce((s, p) => s + setsOf(p), 0);
    const ranToday = (daily.find(r => r.date === t) || {}).miles > 0;
    const upcoming = (filter, n) => plan.filter(p => p.date && p.date >= t && p.date <= addD(t, n || 30) && kindOf(p) !== 'note' && !(kindOf(p) === 'lift' && done(p)) && !(p.date === t && isRun(p) && ranToday) && (!filter || filter(p))).sort((a, b) => a.date.localeCompare(b.date) || (+a.order || 0) - (+b.order || 0));
    const label = p => (p.title || (isRun(p) ? 'Run' : kindOf(p) === 'lift' ? 'Strength' : 'Workout')) + (isRun(p) && +p.planned_mi && !/\d/.test(p.title || '') ? ' · ' + n1(+p.planned_mi) + ' mi' : '');
    const W = well.filter(r => r.hrv != null || r.sleep_min != null || r.rhr != null);
    const avgW = (k, n, endD) => { const e = endD || t; const v = W.filter(r => r.date > addD(e, -n) && r.date <= e && r[k] != null).map(r => +r[k]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
    const load = (a, b) => fit.reduce((s, r) => s + (r.date >= a && r.date <= b ? +r.load || 0 : 0), 0);
    return { t, w0, w6: addD(w0, 6), daily, runs, acts, plan, races, well, W, fit, fitAll, mi, sessions, sets, upcoming, label, avgW, load, liftPlans };
  }
  const T = (val, unit, det, cls, go) => ({ val, unit, det, cls, go });
  const cmp = (a, b, good, f) => { if (b == null || a == null) return ['', '']; const d = a - b; const p = pct(a, b); return [(d >= 0 ? '+' : '−') + (f ? f(Math.abs(d)) : (p == null ? n1(Math.abs(d)) : Math.abs(p) + '%')), Math.abs(d) < 1e-9 ? '' : (Math.sign(d) === good ? 'up' : 'down')]; };

  const REG = {
    week: {
      load: { label: 'Training load', f: c => { const a = c.load(c.w0, c.t), b = c.load(addD(c.w0, -7), addD(c.t, -7)); const f = c.fit[c.fit.length - 1]; const [d] = cmp(a, b, 1, n0); return T(n0(a), '', (b ? d + ' vs last week to date' : 'Heart-rate load, all activities') + (f ? ' · form ' + sgn(Math.round(f.tsb)) : ''), '', 'fitness'); } },
      running: { label: 'Running', f: c => { const m = c.mi(c.w0, c.w6), p = c.plan.filter(x => isRun(x) && x.date >= c.w0 && x.date <= c.w6).reduce((s, x) => s + (+x.planned_mi || 0), 0); const n = c.runs.filter(r => r.date >= c.w0 && r.date <= c.w6).length; return T(n1(m), 'mi', (p ? 'of ' + n1(p) + ' planned · ' : '') + n + ' run' + (n === 1 ? '' : 's'), '', 'run-home'); } },
      strength: { label: 'Strength', f: c => { const n = c.sessions(c.w0, c.w6), p = c.liftPlans.filter(x => x.date >= c.w0 && x.date <= c.w6).length, s = c.sets(c.w0, c.w6); return T(String(n), n === 1 ? 'session' : 'sessions', (p ? 'of ' + p + ' planned' : 'nothing planned') + (s ? ' · ' + s + ' sets' : ''), '', 'lift-home'); } },
      next: { label: 'Next up', wide: 1, f: c => { const x = c.upcoming()[0]; return T(x ? c.label(x) : 'Nothing planned', '', x ? rel(x.date) + (+x.planned_min ? ' · about ' + n0(+x.planned_min) + ' min' : '') : 'Open the calendar to plan', '', 'calendar'); } },
      recovery: { label: 'Recovery', f: c => { const l = c.W[c.W.length - 1]; const S = window.GriffinWellness && GriffinWellness.status ? GriffinWellness.status() : null; if (!l || l.hrv == null && l.sleep_min == null) return T(S && S.busy ? 'Pulling…' : 'No data yet', '', S && S.busy ? S.stage : S && S.err ? 'Problem: ' + S.err.m : S && !S.connected ? 'Connect COROS to pull sleep and HRV' : 'Open Wellness to pull sleep and HRV', S && S.err ? 'down' : '', 'wellness', 1); const a7 = c.avgW('hrv', 7); return T(l.hrv != null ? String(l.hrv) : hm(l.sleep_min), l.hrv != null ? 'ms HRV' : 'sleep', [l.hrv != null && l.sleep_min != null ? hm(l.sleep_min) + ' sleep' : '', a7 != null ? '7-day ' + n0(a7) : '', l.date === c.t ? 'last night' : fd(l.date)].filter(Boolean).join(' · '), /below/i.test(l.hrv_eval || '') ? 'down' : '', 'wellness'); } },
      form: { label: 'Form', f: c => { const f = c.fit[c.fit.length - 1]; return f ? T(sgn(Math.round(f.tsb)), '', 'Fitness ' + n0(f.ctl) + ' · fatigue ' + n0(f.atl), '', 'fitness') : T('—', '', 'Needs activities with HR', '', 'fitness'); } },
      minutes: { label: 'Training time', f: c => { const m = c.acts.filter(a => a.date >= c.w0 && a.date <= c.w6).reduce((s, a) => s + (+a.duration_s || 0), 0) / 60; const p = c.acts.filter(a => a.date >= addD(c.w0, -7) && a.date <= addD(c.t, -7)).reduce((s, a) => s + (+a.duration_s || 0), 0) / 60; const [d] = cmp(m, p, 1, hm); return T(hm(m), '', p ? d + ' vs last week to date' : 'All activities', '', 'calendar'); } },
      hrv7: { label: 'HRV, 7 days', f: c => { const a = c.avgW('hrv', 7), b = c.avgW('hrv', 28); const [d, k] = cmp(a, b, 1, n0); return T(a == null ? '—' : n0(a), a == null ? '' : 'ms', b != null && a != null ? d + ' vs 28-day' : 'Sleep HRV average', k, 'wellness'); } },
      sleep7: { label: 'Sleep, 7 days', f: c => { const a = c.avgW('sleep_min', 7), b = c.avgW('sleep_min', 28); const [d, k] = cmp(a, b, 1, hm); return T(a == null ? '—' : hm(a), '', b != null && a != null ? d + ' vs 28-day' : 'Average time asleep', k, 'wellness'); } },
      rhr7: { label: 'Resting HR, 7 days', f: c => { const a = c.avgW('rhr', 7), b = c.avgW('rhr', 28); const [d, k] = cmp(a, b, -1, n1); return T(a == null ? '—' : n0(a), a == null ? '' : 'bpm', b != null && a != null ? d + ' vs 28-day' : 'Average resting HR', k, 'wellness'); } },
      left: { label: 'Still planned', f: c => { const l = c.upcoming(x => x.date <= c.w6, 7).filter(x => kindOf(x) !== 'other' || true); const r = l.filter(isRun), lf = l.filter(x => kindOf(x) === 'lift'); return T(String(l.length), l.length === 1 ? 'session' : 'sessions', r.length + ' run' + (r.length === 1 ? '' : 's') + ' · ' + lf.length + ' lift' + (lf.length === 1 ? '' : 's') + ' left this week', '', 'calendar'); } }
    },
    run: {
      ytd: { label: 'Miles this year', f: c => { const y = c.t.slice(0, 4), py = String(+y - 1); const a = c.mi(y + '-01-01', c.t), b = c.mi(py + '-01-01', py + c.t.slice(4)); const [d, k] = cmp(a, b, 1); return T(n0(a), 'mi', b ? d + ' vs ' + py + ' to date' : '', k, 'fitness'); } },
      mtd: { label: 'Miles this month', f: c => { const m0 = c.t.slice(0, 8) + '01'; const pm0 = iso(Date.UTC(+c.t.slice(0, 4), +c.t.slice(5, 7) - 2, 1)); const a = c.mi(m0, c.t), b = c.mi(pm0, addD(pm0, +c.t.slice(8) - 1)); const [d, k] = cmp(a, b, 1); return T(n1(a), 'mi', b ? d + ' vs last month to date' : 'Month to date', k, 'recap'); } },
      mom: { label: 'Last month', f: c => { const y = +c.t.slice(0, 4), m = +c.t.slice(5, 7); const s1 = iso(Date.UTC(y, m - 2, 1)), e1 = addD(c.t.slice(0, 8) + '01', -1), s0 = iso(Date.UTC(y, m - 3, 1)), e0 = addD(s1, -1); const a = c.mi(s1, e1), b = c.mi(s0, e0); const [d, k] = cmp(a, b, 1); return T(n0(a), 'mi', fd(s1, { month: 'long' }) + (b ? ' · ' + d + ' vs ' + fd(s0, { month: 'short' }) : ''), k, 'recap'); } },
      l4w: { label: 'Last 4 weeks', f: c => { const a = c.mi(addD(c.t, -27), c.t) / 4, b = c.mi(addD(c.t, -55), addD(c.t, -28)) / 4; const [d, k] = cmp(a, b, 1); return T(n1(a), 'mi/wk', b ? d + ' vs prior 4 weeks' : '', k, 'fitness'); } },
      l7: { label: 'Last 7 days', f: c => { const a = c.mi(addD(c.t, -6), c.t); const n = c.runs.filter(r => r.date > addD(c.t, -7)).length; return T(n1(a), 'mi', n + ' run' + (n === 1 ? '' : 's'), '', 'log'); } },
      week: { label: 'This week', f: c => REG.week.running.f(c) },
      runs: { label: 'Runs this year', f: c => { const y = c.t.slice(0, 4); const r = c.runs.filter(x => x.date.startsWith(y)); const m = r.reduce((s, x) => s + (+x.miles || 0), 0); return T(String(r.length), '', r.length ? n1(m / r.length) + ' mi average' : '', '', 'log'); } },
      long: { label: 'Longest run, 30 days', f: c => { const r = c.runs.filter(x => x.date > addD(c.t, -30)).sort((a, b) => b.miles - a.miles)[0]; return r ? T(n1(+r.miles), 'mi', fd(r.date) + (r.avg_pace ? ' · ' + r.avg_pace + '/mi' : ''), '', 'log') : T('—', '', 'No runs in 30 days', '', 'log'); } },
      easy: { label: 'Easy pace, 4 weeks', f: c => { const w = (a, b) => { const r = c.runs.filter(x => x.type === 'E' && +x.avg_pace_s > 0 && x.date >= a && x.date <= b); const m = r.reduce((s, x) => s + (+x.miles || 0), 0); return m ? r.reduce((s, x) => s + (+x.avg_pace_s) * (+x.miles || 0), 0) / m : null; }; const a = w(addD(c.t, -27), c.t), b = w(addD(c.t, -55), addD(c.t, -28)); const [d, k] = cmp(a, b, -1, v => pace(v)); return T(a ? pace(a) : '—', a ? '/mi' : '', a && b ? d + ' vs prior 4 weeks' : 'Easy runs only', k, 'fitness'); } },
      ehr: { label: 'Easy HR, 4 weeks', f: c => { const r = c.runs.filter(x => x.type === 'E' && +x.avg_hr > 0 && x.date > addD(c.t, -28)); const a = r.length ? r.reduce((s, x) => s + +x.avg_hr, 0) / r.length : null; return T(a ? n0(a) : '—', a ? 'bpm' : '', r.length + ' easy runs', '', 'fitness'); } },
      quality: { label: 'Quality miles, 4 weeks', f: c => { const a = c.daily.filter(r => r.date > addD(c.t, -28)).reduce((s, r) => s + (+r.m_mi || 0) + (+r.t_mi || 0) + (+r.i_mi || 0) + (+r.r_mi || 0), 0); const tot = c.mi(addD(c.t, -27), c.t); return T(n1(a), 'mi', tot ? Math.round(a / tot * 100) + '% of all miles' : '', '', 'fitness'); } },
      ctl: { label: 'Fitness', f: c => { const f = c.fit[c.fit.length - 1], p = c.fit[Math.max(0, c.fit.length - 29)]; if (!f) return T('—', '', 'Needs activities with HR', '', 'fitness'); const [d, k] = cmp(f.ctl, p && p.ctl, 1, n0); return T(n0(f.ctl), '', p ? d + ' in 28 days' : '42-day load', k, 'fitness'); } },
      tsb: { label: 'Form', f: c => REG.week.form.f(c) },
      vdot: { label: 'Latest race VDOT', f: c => { const r = c.races.filter(x => +x.fitness_marker === 1 && +x.vdot).sort((a, b) => a.date.localeCompare(b.date)); const l = r[r.length - 1]; return l ? T((+l.vdot).toFixed(1), '', (l.name || l.race || l.distance || 'Race') + ' · ' + fd(l.date, { month: 'short', year: 'numeric' }), '', 'races') : T('—', '', 'Add a race to see it', '', 'races'); } }
    },
    lift: {
      ytd: { label: 'Sessions this year', f: c => { const y = c.t.slice(0, 4), py = String(+y - 1); const a = c.sessions(y + '-01-01', c.t), b = c.sessions(py + '-01-01', py + c.t.slice(4)); const [d, k] = cmp(a, b, 1); return T(String(a), '', b ? d + ' vs ' + py + ' to date' : '', k, 'lift-sessions'); } },
      mtd: { label: 'Sessions this month', f: c => { const m0 = c.t.slice(0, 8) + '01'; const pm0 = iso(Date.UTC(+c.t.slice(0, 4), +c.t.slice(5, 7) - 2, 1)); const a = c.sessions(m0, c.t), b = c.sessions(pm0, addD(pm0, +c.t.slice(8) - 1)); const [d, k] = cmp(a, b, 1, String); return T(String(a), '', b ? d + ' vs last month to date' : 'Month to date', k, 'lift-sessions'); } },
      l4w: { label: 'Last 4 weeks', f: c => { const a = c.sessions(addD(c.t, -27), c.t); return T(n1(a / 4), '/wk', a + ' sessions', '', 'lift-sessions'); } },
      week: { label: 'This week', f: c => REG.week.strength.f(c) },
      sets7: { label: 'Sets, last 7 days', f: c => { const a = c.sets(addD(c.t, -6), c.t), b = c.sets(addD(c.t, -13), addD(c.t, -7)); const [d, k] = cmp(a, b, 1, String); return T(String(a), 'sets', b ? d + ' vs prior 7 days' : 'Logged sets', k, 'lift-muscles'); } },
      sets28: { label: 'Sets, last 4 weeks', f: c => { const a = c.sets(addD(c.t, -27), c.t), n = c.sessions(addD(c.t, -27), c.t); return T(String(a), 'sets', n ? n0(a / n) + ' per session' : '', '', 'lift-muscles'); } },
      last: { label: 'Last session', wide: 1, f: c => { const p = c.liftPlans.filter(done).sort((a, b) => b.date.localeCompare(a.date))[0]; return p ? T(p.title || 'Strength', '', fd(p.date) + (setsOf(p) ? ' · ' + setsOf(p) + ' sets' : ''), '', 'lift-sessions') : T('—', '', 'Nothing logged yet', '', 'lift-log'); } },
      next: { label: 'Next lift', wide: 1, f: c => { const x = c.upcoming(p => kindOf(p) === 'lift')[0]; return T(x ? c.label(x) : 'Nothing planned', '', x ? rel(x.date) : 'Plan one in Lift > Plan', '', x ? 'lift-log' : 'lift-plan'); } },
      mins: { label: 'Session length', f: c => { const y = c.t.slice(0, 4); const a = c.acts.filter(x => x.sport === 'training' && x.date.startsWith(y) && +x.duration_s > 0); const m = a.length ? a.reduce((s, x) => s + +x.duration_s, 0) / a.length / 60 : null; return T(m ? n0(m) : '—', m ? 'min' : '', 'Average this year', '', 'lift-sessions'); } }
    }
  };
  const DEF = { week: ['load', 'running', 'strength', 'next', 'recovery'], run: ['ytd', 'mtd', 'l4w', 'ctl'], lift: ['ytd', 'l4w', 'sets7', 'last'] };
  const S = () => (window.GriffinStore ? GriffinStore.settings() : {}) || {};
  const pick = g => { const v = (S().tiles || {})[g]; return Array.isArray(v) && v.length ? v.filter(k => REG[g][k]) : DEF[g].slice(); };
  const save = (g, list) => { const all = { ...(S().tiles || {}) }; if (list) all[g] = list; else delete all[g]; GriffinStore.saveSettings({ tiles: all }); };
  const editing = {};

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function tileEl(g, key, out, edit, i, list) {
    const M = REG[g][key]; const t = el(edit ? 'div' : out.go ? 'button' : 'div', 'st' + (!edit && out.go ? ' st-go' : '') + (M.wide ? ' st-wide' : '') + (edit ? ' st-edit' : ''));
    if (!edit && out.go) { t.type = 'button'; t.dataset.go = out.go; t.dataset.sp = g === 'lift' ? 'lift' : g === 'run' ? 'run' : ''; if (!t.dataset.sp) delete t.dataset.sp; }
    if (edit) {
      const sel = el('select', 'st-pick'); sel.setAttribute('aria-label', 'Tile ' + (i + 1));
      Object.entries(REG[g]).forEach(([k, m]) => { const o = el('option', '', m.label); o.value = k; if (k === key) o.selected = true; sel.append(o); });
      sel.onchange = () => { list[i] = sel.value; save(g, list); render(g); };
      const ctl = el('div', 'st-ctl');
      const mv = (d, txt, lab) => { const b = el('button', 'st-mv', txt); b.type = 'button'; b.title = lab; b.disabled = i + d < 0 || i + d >= list.length; b.onclick = () => { const j = i + d; [list[i], list[j]] = [list[j], list[i]]; save(g, list); render(g); }; return b; };
      const x = el('button', 'st-x', '×'); x.type = 'button'; x.title = 'Remove tile'; x.disabled = list.length <= 1; x.onclick = () => { list.splice(i, 1); save(g, list); render(g); };
      ctl.append(mv(-1, '‹', 'Move left'), mv(1, '›', 'Move right'), x); t.append(sel, ctl);
    } else t.append(el('span', 'lab', M.label));
    const v = el('span', 'val'); v.append(document.createTextNode(out.val)); if (out.unit) v.append(el('small', '', out.unit)); if (String(out.val).length > 9) v.classList.add('val-sm');
    t.append(v, el('span', 'det' + (out.cls ? ' ' + out.cls : ''), out.det || ''));
    return t;
  }
  const BOX = { week: 'wk-tiles', run: 'rh-tiles', lift: 'lh-tiles' };
  function render(g) {
    const box = document.getElementById(BOX[g]); if (!box) return;
    const c = ctx(); const list = pick(g); const edit = !!editing[g];
    const kids = list.map((k, i) => { let out; try { out = REG[g][k].f(c); } catch (e) { console.error('tile ' + g + '.' + k, e); out = T('—', '', '', '', ''); } return tileEl(g, k, out, edit, i, list); });
    if (edit) {
      const add = el('div', 'st st-add'); const sel = el('select', 'st-pick'); sel.setAttribute('aria-label', 'Add a tile');
      const o0 = el('option', '', '+ Add a tile'); o0.value = ''; sel.append(o0);
      Object.entries(REG[g]).filter(([k]) => !list.includes(k)).forEach(([k, m]) => { const o = el('option', '', m.label); o.value = k; sel.append(o); });
      sel.onchange = () => { if (!sel.value) return; list.push(sel.value); save(g, list); render(g); };
      const rs = el('button', 'linkish', 'Reset to default'); rs.type = 'button'; rs.onclick = () => { save(g, null); render(g); };
      add.append(sel, rs); kids.push(add);
    }
    box.replaceChildren(...kids); box.classList.toggle('editing', edit);
    document.querySelectorAll('.tl-edit[data-tiles="' + g + '"]').forEach(b => { b.textContent = edit ? 'Done' : 'Customize'; b.setAttribute('aria-pressed', String(edit)); });
  }
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.tl-edit'); if (!b) return; const g = b.dataset.tiles; editing[g] = !editing[g]; render(g); });
  const all = () => Object.keys(BOX).forEach(render);
  if (window.dash) dash.onData(all);
  window.addEventListener('rf-tab', all); window.addEventListener('griffin-settings', all);
  window.GriffinTiles = { render, all, REG, DEF, ctx };
})();
