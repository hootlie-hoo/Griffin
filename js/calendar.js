(function () {
  const { fp, pd, cleanAxis, measure, fail, tipFor, showTip, esc, legend, grid, h, hms } = window.RF;
  const $ = id => document.getElementById(id);
  const ZONES = ['E', 'M', 'T', 'I', 'R'];
  const PTS = { E: 0.2, M: 0.4, T: 0.6, I: 1.0, R: 1.5 };
  const KINDS = [['run', 'Run'], ['race', 'Race'], ['lift', 'Lift'], ['other', 'Other']];
  const kindsFor = k => k === 'rest' ? [...KINDS, ['rest', 'Rest']] : KINDS; // Rest is no longer offered; older rest entries still edit
  const UNITS = ['mi', 'km', 'm', 'min', 'sec'];
  const iso = d => d.toISOString().slice(0, 10);
  const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));
  const dow = s => (new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const monday = s => addDays(s, -dow(s));
  const shiftMonth = (s, k) => iso(new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1 + k, 1)));
  const todayISO = window.RF.today;
  const fmtD = (s, f) => d3.utcFormat(f || '%-d %b %Y')(pd(s));
  const n1 = v => (Math.round((+v || 0) * 10) / 10).toFixed(1);
  const parsePace = v => { if (v == null || v === '') return null; if (typeof v === 'number') return v > 0 ? v : null; const m = String(v).trim().match(/^(\d{1,2}):(\d{1,2})$/); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  const zc = window.RF.zc;

  // Daniels VO2 relations used to derive paces from VDOT
  const vo2 = v => -4.60 + 0.182258 * v + 0.000104 * v * v;
  const pctT = t => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
  const vdotOf = (d, t) => vo2(d / t) / pctT(t);
  const raceMin = (V, d) => { let lo = 3, hi = 600; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (vdotOf(d, m) > V) lo = m; else hi = m; } return lo; };
  const velFor = x => { const a = 0.000104, b = 0.182258, c = -4.60 - x; return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a); };
  const paceAt = (V, p) => 1609.344 / velFor(V * p) * 60;
  const derived = V => ({ E: paceAt(V, 0.70), M: raceMin(V, 42195) * 60 / (42195 / 1609.344), T: paceAt(V, 0.88), I: paceAt(V, 0.975), R: paceAt(V, 1.10) });
  const settingsRow = () => { const S = dash.data('paces'); return S.status === 'ok' && S.data[0] ? S.data[0] : {}; };
  // Latest run row that carries the classifier's VDOT (races + workouts), or null.
  const curVdot = () => { const R = dash.data('runs'); if (R.status !== 'ok') return null; for (let i = R.data.length - 1; i >= 0; i--) if (+R.data[i].vdot > 0) return R.data[i]; return null; };
  function paces() {
    const s = settingsRow(); const H = dash.data('races'); let hv = null; const cv = curVdot();
    if (cv) hv = +cv.vdot;
    else if (H.status === 'ok') { const rs = H.data.filter(x => +x.fitness_marker === 1).sort((a, b) => a.date < b.date ? -1 : 1); const r = rs[rs.length - 1]; if (r && +r.vdot > 0) hv = +r.vdot; }
    const V = +s.vdot > 0 ? +s.vdot : (hv || 50); const d = derived(V); const out = { V, hv };
    ZONES.forEach(z => { out[z] = parsePace(s[z]) || d[z]; });
    return out;
  }
  const legMi = (dist, unit, pace) => { dist = +dist || 0; if (unit === 'mi') return dist; if (unit === 'km') return dist * 0.621371; if (unit === 'm') return dist / 1609.344; if (unit === 'min') return dist * 60 / pace; if (unit === 'sec') return dist / pace; return 0; };
  function stepCalc(st, P) {
    const reps = Math.max(1, Math.round(+st.reps || 1)); const zone = ZONES.includes(st.zone) ? st.zone : 'E';
    const p = (zone !== 'E' && parsePace(st.pace)) || P[zone];
    const one = legMi(st.dist, st.unit, p); const wmi = one * reps, wmin = wmi * p / 60;
    let rmi = 0, rmin = 0;
    if (reps > 1 && +st.rdist > 0) { const ru = st.runit || 'm'; if (st.rzone === 'Rest') rmin = ru === 'min' ? +st.rdist * (reps - 1) : ru === 'sec' ? +st.rdist / 60 * (reps - 1) : 0; else { rmi = legMi(st.rdist, ru, P.E) * (reps - 1); rmin = rmi * P.E / 60; } }
    const rpts = st.rzone === 'Rest' ? 0 : rmin * PTS.E;
    return { reps, zone, pace: p, repMi: one, mi: wmi + rmi, min: wmin + rmin, pts: wmin * PTS[zone] + rpts, wpts: wmin * PTS[zone] };
  }
  function totals(steps, kind, P) { const t = { mi: 0, min: 0, pts: 0, dom: 'E' }; if (kind !== 'run' && kind !== 'race') return t; let best = 0; (steps || []).forEach(st => { const c = stepCalc(st, P); t.mi += c.mi; t.min += c.min; t.pts += c.pts; if (c.zone !== 'E' && c.wpts > best) { best = c.wpts; t.dom = c.zone; } }); return t; }
  const fmtLen = (d, u) => { d = +d || 0; return u === 'min' ? d + ' min' : u === 'sec' ? d + 's' : u === 'm' ? d + 'm' : d + ' ' + u; };
  function stepText(st, P) {
    const c = stepCalc(st, P); let t = (c.reps > 1 ? c.reps + '×' : '') + fmtLen(st.dist, st.unit) + ' ' + c.zone;
    if (c.zone !== 'E') { t += ' @ ' + fp(c.pace) + '/mi'; if (st.unit === 'm' || st.unit === 'km') t += ' (' + fp(c.repMi * c.pace) + ')'; }
    if (c.reps > 1 && +st.rdist > 0) t += ', ' + fmtLen(st.rdist, st.runit || 'm') + (st.rzone === 'Rest' ? ' rest' : ' jog');
    return t;
  }
  const parseSteps = s => { if (Array.isArray(s)) return s; try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  function autoTitle(w, P) { if (w.kind === 'lift') return 'Lift'; if (w.kind === 'rest') return 'Rest'; if (w.kind === 'other') return 'Other'; if (w.kind === 'race') return 'Race'; const t = totals(w.steps, 'run', P); return ({ T: 'Threshold', I: 'Intervals', R: 'Repetitions', M: 'M-pace run' })[t.dom] || (t.mi >= 10 ? 'Long run' : 'Easy run'); }
  const TEMPLATES = {
    easy: { title: 'Easy run', steps: [{ reps: 1, dist: 6, unit: 'mi', zone: 'E' }] },
    strides: { title: 'Easy + strides', steps: [{ reps: 1, dist: 5, unit: 'mi', zone: 'E' }, { reps: 6, dist: 100, unit: 'm', zone: 'R', rdist: 100, runit: 'm', rzone: 'E' }] },
    long: { title: 'Long run', steps: [{ reps: 1, dist: 12, unit: 'mi', zone: 'E' }] },
    threshold: { title: 'Threshold', steps: [{ reps: 1, dist: 2, unit: 'mi', zone: 'E' }, { reps: 3, dist: 1, unit: 'mi', zone: 'T', rdist: 1, runit: 'min', rzone: 'E' }, { reps: 1, dist: 2, unit: 'mi', zone: 'E' }] },
    intervals: { title: 'Intervals', steps: [{ reps: 1, dist: 2, unit: 'mi', zone: 'E' }, { reps: 5, dist: 1000, unit: 'm', zone: 'I', rdist: 3, runit: 'min', rzone: 'E' }, { reps: 1, dist: 2, unit: 'mi', zone: 'E' }] },
    reps: { title: 'Repetitions', steps: [{ reps: 1, dist: 2, unit: 'mi', zone: 'E' }, { reps: 8, dist: 200, unit: 'm', zone: 'R', rdist: 200, runit: 'm', rzone: 'E' }, { reps: 1, dist: 2, unit: 'mi', zone: 'E' }] },
    mpace: { title: 'M-pace run', steps: [{ reps: 1, dist: 2, unit: 'mi', zone: 'E' }, { reps: 1, dist: 8, unit: 'mi', zone: 'M' }, { reps: 1, dist: 1, unit: 'mi', zone: 'E' }] },
    lift: { kind: 'lift', title: 'Lift', steps: [] }
  };

  async function write(fn) { let ok = true; try { const c = await dash.ctx(); if (!c) throw new Error('signed out'); await fn(c.db, c.uid); } catch (e) { ok = false; } document.querySelectorAll('.cal-unsaved').forEach(p => { p.hidden = ok; }); return ok; }
  const wPath = (uid, id) => 'data/users/' + uid + '/plan/workouts/' + id;
  const newId = () => 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  // COROS link fields travel with a workout when it's moved or restored, so it updates the same COROS workout instead of adding a second
  const CF = ['coros_id', 'coros_date', 'coros_hash', 'coros_plan', 'coros_src', 'coros_ro'];
  const noCoros = d => { CF.forEach(k => delete d[k]); return d; };
  const forgetOnCoros = rows => { if (window.Coros && window.Coros.forget) window.Coros.forget(rows).catch(() => {}); };
  const cleanRow = p => ({ date: p.date, kind: p.kind || 'run', title: p.title || '', notes: p.notes || '', steps: typeof p.steps === 'string' ? p.steps : JSON.stringify(p.steps || []), planned_mi: +p.planned_mi || 0, planned_min: +p.planned_min || 0, planned_pts: +p.planned_pts || 0, order: +p.order || 0, ...CF.reduce((o, k) => (p[k] != null && p[k] !== '' ? { ...o, [k]: p[k] } : o), {}), ...(p.lift ? { lift: typeof p.lift === 'string' ? p.lift : JSON.stringify(p.lift), lift_done: +p.lift_done || 0 } : {}) });
  const freshCopy = d => { if (!d.lift) return d; try { const L = JSON.parse(d.lift); L.blocks.forEach(b => b.items.forEach(i => { delete i.log; })); d.lift = JSON.stringify(L); } catch (e) {} d.lift_done = 0; return d; };
  function rowFor(w, P) { const isRun = w.kind === 'run' || w.kind === 'race'; const t = totals(w.steps, w.kind, P); return { date: w.date, kind: w.kind, title: (w.title || '').trim() || autoTitle(w, P), notes: w.notes || '', steps: JSON.stringify(isRun ? w.steps : []), planned_mi: +t.mi.toFixed(2), planned_min: Math.round(t.min), planned_pts: +t.pts.toFixed(1), order: w.order != null ? w.order : 0 }; }

  // Phones (up to 760 px) open on this week with today on top; wider screens open on the month.
  const phone = matchMedia('(max-width:760px)');
  let view = phone.matches ? 'week' : 'month', anchor = todayISO(), sel = todayISO(), S = null, ed = null;
  function prep() {
    const R = dash.data('runs'), D = dash.data('daily'), PL = dash.data('plan'), WK = dash.data('weekly'), WS = dash.data('weeks'), A = dash.data('activities');
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    const runsBy = new Map(), dayBy = new Map(), planBy = new Map(), wk = new Map(), wmeta = new Map(), otherBy = new Map(); let last = '';
    if (R.status === 'ok') R.data.forEach(r => { push(runsBy, r.date, r); if (r.date > last) last = r.date; });
    if (D.status === 'ok') D.data.forEach(r => dayBy.set(r.date, r));
    if (A.status === 'ok') A.data.forEach(a => { if (a.sport !== 'running') push(otherBy, a.date, a); if (a.date > last) last = a.date; });
    if (PL.status === 'ok') PL.data.forEach(r => { if (r.date) push(planBy, r.date, r); });
    planBy.forEach(v => v.sort((a, b) => (+a.order || 0) - (+b.order || 0)));
    if (WK.status === 'ok' && Array.isArray(WK.data)) WK.data.forEach(r => wk.set(r.week, r));
    if (WS.status === 'ok') WS.data.forEach(r => wmeta.set(r.id, r));
    const wlBy = new Map(((dash.data('wellness') || {}).data || []).map(r => [r.date, r]));
    return { runsBy, dayBy, planBy, wk, wmeta, otherBy, last, wlBy };
  }
  const findPlan = id => { for (const v of S.planBy.values()) { const p = v.find(x => x.id === id); if (p) return p; } return null; };
  function range() { if (view === 'week') { const a = monday(anchor); return { a, z: addDays(a, 6) }; } const f = anchor.slice(0, 8) + '01'; const lastDay = iso(new Date(Date.UTC(+anchor.slice(0, 4), +anchor.slice(5, 7), 0))); return { a: monday(f), z: addDays(monday(lastDay), 6) }; }

  function renderCal() {
    const wrap = $('cal-grid'); if (!wrap) return;
    const R = dash.data('runs');
    if (R.status === 'error') { fail(wrap); return; }
    if (R.status !== 'ok') return;
    wrap.classList.remove('dash-skeleton');
    S = prep();
    $('cal-asof').textContent = (S.last ? 'Completed activities through ' + fmtD(S.last) + '. ' : '') + 'Click a day to plan. Drag a planned workout to move it, or hold Alt (Option) as you drop to copy it.';
    if ($('calendar').hidden) return;
    const P = paces(); const { a, z } = range(); const today = todayISO();
    $('cal-label').textContent = view === 'month' ? fmtD(anchor.slice(0, 8) + '15', '%B %Y') : fmtD(a, '%-d %b') + ' to ' + fmtD(z, '%-d %b %Y');
    $('cal-v-month').setAttribute('aria-pressed', String(view === 'month')); $('cal-v-week').setAttribute('aria-pressed', String(view === 'week'));
    $('cal-today').disabled = view === 'week' ? monday(anchor) === monday(today) : anchor.slice(0, 7) === today.slice(0, 7);
    $('cal-copy-btn').textContent = 'Copy week of ' + fmtD(menuWeek(), '%-d %b'); $('calendar').dataset.view = view;
    wrap.replaceChildren(); paintClip(); paintUndo();
    if (phone.matches) { CalToday.phone(ui(P)); return; }
    CalToday.cards(ui(P));
    const g = h('div', { class: 'cal-g ' + view });
    ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].forEach((d, i) => g.appendChild(h('div', { class: 'cal-h', text: view === 'week' ? d + ' ' + fmtD(addDays(a, i), '%-d %b') : d })));
    if (view === 'month') g.appendChild(h('div', { class: 'cal-h cal-hw', text: 'Week' }));
    const curM = anchor.slice(0, 7);
    for (let wk = a; wk <= z; wk = addDays(wk, 7)) { for (let i = 0; i < 7; i++) { const d = addDays(wk, i); g.appendChild(dayCell(d, P, view === 'month' && d.slice(0, 7) !== curM, d === today)); } if (view === 'month') g.appendChild(weekCell(wk, false)); }
    wrap.appendChild(g); if (view === 'week') wrap.appendChild(weekCell(a, true));
    if (S.wlBy.size) wrap.appendChild(h('div', { class: 'cal-wl-key', 'aria-hidden': 'true' }, h('span', { class: 'h', text: 'HRV (ms)' }), h('span', { class: 'r', text: 'Resting HR (bpm)' }), h('span', { class: 's', text: 'Hours asleep' })));
  }
  // What js/calendar-today.js (today cards and the phone views) needs from here.
  const ui = P => ({ S, P, view, anchor, sel, clip, today: todayISO(), range: range(), matchDay: d => matchDay(d, P), select: d => { sel = d; if (view === 'week') anchor = d; renderCal(); }, pasteTo, runLine, otherLine, planMin, totals, parseSteps, stepText, autoTitle, openEditor, openRun, openOther, openWeek, openDay, plannedOnly, removePlans, copyWeek, weekRows });
  const weekRows = mon => { const out = []; for (let i = 0; i < 7; i++) (S.planBy.get(addDays(mon, i)) || []).forEach(p => out.push(p)); return out; };
  function copyWeek(mon) { const rows = weekRows(mon); if (!rows.length) return; clipNote = ''; clip = { kind: 'week', label: 'week of ' + fmtD(mon, '%-d %b') + ' (' + rows.length + ' workouts)', mon, rows }; renderCal(); }
  // The week the menu's Copy week means: the one on screen, or in a month view this week if it shows, else the month's first.
  const menuWeek = () => { const t = monday(todayISO()), { a, z } = range(); return view === 'week' ? a : t >= a && t <= z ? t : a; };
  // Planned minutes: stored minutes for runs, else a "60 min" style figure in the title or notes.
  function planMin(p) { if (((p.kind || 'run') === 'run' || p.kind === 'lift') && +p.planned_min > 0) return +p.planned_min; const m = String((p.title || '') + ' ' + (p.notes || '')).match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minutes)\b/i); return m ? +m[1] : 0; }
  // Pair each planned workout with what was recorded that day. Runs pair on miles (closest first, extra runs go to the
  // plan with the biggest shortfall); lifts pair with strength sessions and other plans with other sports, on minutes.
  // A past day with nothing recorded is only "missed" once Griffin has data that covers it: a later activity, or a COROS check
  // made after that day. Until then the watch may simply not have synced.
  const gone = d => (d <= S.last || (window.GriffinCoros && GriffinCoros.checked && d < GriffinCoros.checked())) ? 'missed' : 'unsynced';
  function matchDay(d, P) {
    const today = todayISO(); const plans = S.planBy.get(d) || [];
    const runs = (S.runsBy.get(d) || []).slice(); const others = (S.otherBy.get(d) || []).slice();
    const res = { merged: [], plans: [], runs: [], others: [] };
    const isRun = p => ['run', 'race'].includes(p.kind || 'run');
    const rp = plans.filter(isRun).map(p => ({ p, mi: totals(parseSteps(p.steps), p.kind || 'run', P).mi, acts: [] }));
    if (d <= today && rp.length && runs.length) {
      const pool = runs.splice(0);
      rp.forEach(x => { if (!pool.length) return; let bi = 0, bd = Infinity; pool.forEach((r, i) => { const dd = Math.abs((+r.miles || 0) - x.mi); if (dd < bd) { bd = dd; bi = i; } }); x.acts.push(pool.splice(bi, 1)[0]); });
      pool.forEach(r => { const x = rp.reduce((m, y) => ((y.mi - y.acts.reduce((a, q) => a + (+q.miles || 0), 0)) > (m.mi - m.acts.reduce((a, q) => a + (+q.miles || 0), 0)) ? y : m), rp[0]); x.acts.push(r); });
    }
    rp.forEach(x => {
      if (!x.acts.length) { res.plans.push({ p: x.p, st: d < today ? gone(d) : 'open' }); return; }
      const got = x.acts.reduce((a, r) => a + (+r.miles || 0), 0); const pct = x.mi ? got / x.mi : 1;
      res.merged.push({ p: x.p, kind: 'run', acts: x.acts, pct, note: 'Ran ' + n1(got) + ' of ' + n1(x.mi) + ' mi planned.' });
    });
    const take = pred => { const i = others.findIndex(pred); return i >= 0 ? others.splice(i, 1)[0] : null; };
    plans.filter(p => !isRun(p)).forEach(p => {
      const a = d <= today ? (p.kind === 'lift' ? take(x => x.sport === 'training') : (take(x => x.sport !== 'training') || take(() => true))) : null;
      const sp = liftPct(p);
      if (!a) { res.plans.push({ p, st: sp ? 'logged' : d < today ? gone(d) : 'open', sp }); return; }
      const pm = planMin(p), am = (+a.duration_s || 0) / 60;
      res.merged.push({ p, kind: p.kind || 'other', acts: [a], pct: sp ? sp.pct : pm ? am / pm : 1, note: sp ? 'Logged ' + sp.got + ' of ' + sp.plan + ' planned sets.' : 'Logged ' + Math.round(am) + ' min' + (pm ? ' of ' + pm + ' planned.' : '.') });
    });
    res.runs = runs; res.others = others; return res;
  }
  const pctCls = pct => pct >= 0.9 ? 'met' : pct > 0 ? 'partial' : 'missed';
  const runLine = r => [r.avg_pace ? r.avg_pace + '/mi' : '', r.avg_hr ? 'HR ' + r.avg_hr : ''].filter(Boolean).join(' · ');
  const otherLine = x => [Math.round((+x.duration_s || 0) / 60) ? Math.round((+x.duration_s || 0) / 60) + ' min' : '', +x.miles > 0.1 ? (+x.miles).toFixed(1) + ' mi' : '', x.avg_hr ? 'HR ' + x.avg_hr : ''].filter(Boolean).join(' · ');
  function liftPct(p) { if (p.kind !== 'lift' || !+p.lift_done || !p.lift) return null; try { const L = JSON.parse(p.lift); let plan = 0, got = 0; L.blocks.forEach(b => { if (b.label === 'Warm-up') return; b.items.forEach(i => { plan += +i.sets || 0; got += (i.log || []).length; }); }); return plan ? { plan, got, pct: got / plan } : null; } catch (e) { return null; } }
  // ---------- copy / paste on the calendar (no popups) ----------
  // Hover a workout (or a week) and click the copy icon; then click any day (or week) to paste. Esc or Done stops.
  let clip = null, clipNote = ''; // { kind: 'item', label, data } | { kind: 'week', label, mon, rows }
  const cpBtn = (label, make) => h('button', { class: 'cal-cp', type: 'button', title: 'Copy ' + label, 'aria-label': 'Copy ' + label, text: '⧉', onclick: e => { e.stopPropagation(); clip = make(); clipNote = ''; paintClip(); renderCal(); } });
  function paintClip() {
    let bar = $('cal-clip'); const grid = $('cal-grid'); if (!grid) return;
    if (!clip) { if (bar) bar.remove(); grid.classList.remove('clip-on', 'clip-week'); return; }
    if (!bar) { bar = h('div', { class: 'cal-clip', id: 'cal-clip', role: 'status' }); grid.parentNode.insertBefore(bar, grid); }
    grid.classList.add('clip-on'); grid.classList.toggle('clip-week', clip.kind === 'week');
    bar.replaceChildren(h('span', { class: 'cal-cp-i', text: '⧉' }), h('span', null, 'Copied ', h('b', { text: clip.label }), clip.kind === 'week' ? '. Click any day in the week you want it in.' : '. Click a day to paste. Paste as many times as you like.'), h('span', { class: 'cal-clip-msg', id: 'cal-clip-msg', text: clipNote }), h('button', { class: 'tb-btn', type: 'button', text: 'Done', onclick: () => { clip = null; paintClip(); renderCal(); } }));
  }
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && clip) { clip = null; paintClip(); renderCal(); } });
  const clipMsg = t => { clipNote = t; const m = $('cal-clip-msg'); if (m) { m.textContent = t; } };
  async function pasteTo(d) {
    if (!clip) return false;
    if (clip.kind === 'item') {
      const data = freshCopy({ ...clip.data }); noCoros(data); data.date = d; data.order = ((S && S.planBy.get(d)) || []).length;
      const ok = await write((db, uid) => db.doc(wPath(uid, newId())).set(data)); clipMsg(ok ? ' Pasted on ' + fmtD(d, '%a %-d %b') + '.' : ' Not pasted, try again.'); return true;
    }
    const tm = monday(d); if (tm === clip.mon) { clipMsg(' That\'s the week you copied. Pick another.'); return true; }
    let n = 0; for (const p of clip.rows) { const data = freshCopy(cleanRow(p)); noCoros(data); data.date = addDays(tm, dow(p.date)); if (await write((db, uid) => db.doc(wPath(uid, newId())).set(data))) n++; }
    clipMsg(' Pasted ' + n + ' workout' + (n === 1 ? '' : 's') + ' into the week of ' + fmtD(tm, '%-d %b') + '.'); return true;
  }
  // ---------- delete planned workouts (never logged or completed data) ----------
  // Only plan docs in plan/workouts that are not logged lifts and not matched to a completed activity.
  // Activities, runs and every imported dataset live elsewhere and are never touched here.
  const deletable = p => !!(p && p.id && !+p.lift_done && !(Array.isArray(p.lift_log) && p.lift_log.length) && !liftHasLog(p));
  function liftHasLog(p) { if (p.kind !== 'lift' || !p.lift) return false; try { return JSON.parse(p.lift).blocks.some(b => b.items.some(i => Array.isArray(i.log) && i.log.length)); } catch (e) { return false; } }
  function plannedOnly(days) { const out = []; days.forEach(d => matchDay(d, paces()).plans.forEach(o => { if (o.st !== 'logged' && deletable(o.p)) out.push(o.p); })); return out; }
  let undo = null;
  async function removePlans(list, label) {
    const safe = list.filter(deletable); if (!safe.length) return;
    const keep = safe.map(p => ({ id: p.id, data: cleanRow(p) }));
    for (const p of safe) await write((db, uid) => db.doc(wPath(uid, p.id)).delete());
    forgetOnCoros(safe);
    const onWatch = safe.filter(p => p.coros_id).length;
    undo = { keep, label: label + (safe.length > 1 ? ' (' + safe.length + ' planned workouts)' : ''), watch: onWatch }; paintUndo();
  }
  function paintUndo() {
    let bar = $('cal-undo'); const grid = $('cal-grid'); if (!grid) return;
    if (!undo) { if (bar) bar.remove(); return; }
    if (!bar) { bar = h('div', { class: 'cal-clip cal-undo', id: 'cal-undo', role: 'status' }); grid.parentNode.insertBefore(bar, grid); }
    bar.replaceChildren(h('span', { class: 'cal-cp-i', text: '🗑' }), h('span', null, 'Deleted ', h('b', { text: undo.label }), '. ' + (undo.watch ? (undo.watch === 1 ? 'It\'s' : undo.watch + ' are') + ' still on your COROS calendar; COROS doesn\'t let apps delete, so remove it in the COROS app. ' : '') + 'Logged and completed activities are never deleted here.'),
      h('button', { class: 'tb-btn', type: 'button', text: 'Undo', onclick: async () => { const u = undo; undo = null; paintUndo(); for (const k of u.keep) await write((db, uid) => db.doc(wPath(uid, k.id)).set(k.data)); } }),
      h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Dismiss', onclick: () => { undo = null; paintUndo(); } }));
  }
  const trashBtn = (label, run) => h('button', { class: 'cal-tr', type: 'button', title: 'Delete ' + label + ' (planned only)', 'aria-label': 'Delete planned ' + label, text: '🗑', onclick: e => { e.stopPropagation(); run(); } });
  // a completed activity copied becomes a planned version of it
  function planFromRun(r) { const mi = Math.round((+r.miles || 0) * 10) / 10; return cleanRow({ date: r.date, kind: 'run', title: (r.type && r.type !== 'E' ? r.type + ' run' : 'Easy run') + ' ' + mi + ' mi', notes: r.work ? 'Copied from ' + fmtD(r.date, '%-d %b') + ': ' + r.work : '', steps: [{ reps: 1, dist: mi, unit: 'mi', zone: 'E' }], planned_mi: mi, planned_min: Math.round((+r.miles || 0) * (+r.avg_pace_s || 540) / 60) }); }
  function planFromOther(a) { const L = sessionsFor(a.date)[0]; if (L) return cleanRow(L); return cleanRow({ date: a.date, kind: a.sport === 'training' ? 'lift' : 'other', title: a.activity, notes: '', steps: [], planned_min: Math.round((+a.duration_s || 0) / 60) }); }
  function planChip(p, P, st) {
    const steps = parseSteps(p.steps); const kind = p.kind || 'run'; const t = totals(steps, kind, P);
    const z = kind === 'race' ? 'Race' : (kind === 'run' ? t.dom : kind === 'lift' ? 'Strength' : null);
    const planTxt = t.mi > 0 ? n1(t.mi) + ' mi' : (planMin(p) ? planMin(p) + ' min' : '');
    const LL = kind === 'lift' && window.RFLiftPlan ? window.RFLiftPlan.parseLift(p) : null; const exNames = LL ? LL.blocks.flatMap(b => b.items.map(i => window.RFLiftPlan.ex(i.ex).name)) : [];
    const liftName = !p.title && exNames.length ? exNames.slice(0, 2).join(', ') + (exNames.length > 2 ? ' +' + (exNames.length - 2) : '') : '';
    const chip = h('div', { class: 'cal-chip plan' + (kind === 'lift' ? ' lift' : '') + (st === 'missed' ? ' missed' : st === 'unsynced' ? ' unsynced' : st === 'logged' ? ' met' : ''), draggable: true, style: '--z:' + (z ? zc(z) : 'var(--color-fg-muted)'), title: 'Planned. Click to edit, drag to move, Alt-drag to copy.', onclick: e => { e.stopPropagation(); if (clip) { pasteTo(p.date); return; } openEditor(p); } },
      h('div', { class: 'cal-ct' }, kind === 'lift' ? h('span', { class: 'cal-ltag', text: 'Lift' }) : null, h('b', { text: p.title || liftName || autoTitle({ kind, steps }, P) }), st === 'missed' ? h('span', { class: 'cal-pct missed', text: '0%' }) : st === 'logged' && liftPct(p) ? h('span', { class: 'cal-pct ' + pctCls(liftPct(p).pct), text: Math.round(liftPct(p).pct * 100) + '%' }) : null),
      h('span', { class: 's' }, [st === 'missed' ? 'Missed' : st === 'unsynced' ? (kind === 'lift' ? 'Not logged yet' : 'Not synced yet') : st === 'logged' ? 'Logged' : 'Planned', planTxt || (exNames.length ? exNames.length + ' exercises' : '')].filter(Boolean).join(' · ')),
      p.coros_plan ? h('span', { class: 'cal-badge', text: 'COROS plan' }) : p.coros_id ? h('span', { class: 'cal-badge' + (window.Coros && window.Coros.synced && !window.Coros.synced(p) ? ' pend' : ''), text: window.Coros && window.Coros.synced && !window.Coros.synced(p) ? 'Syncing' : 'On watch' }) : (window.Coros && ['run', 'race'].includes(kind) && p.date >= todayISO() && steps.length ? h('span', { class: 'cal-badge pend', text: 'Syncing' }) : null), cpBtn(p.title || 'workout', () => ({ kind: 'item', label: p.title || autoTitle({ kind, steps }, P), data: cleanRow(p) })), st !== 'logged' && deletable(p) ? trashBtn(p.title || 'workout', () => removePlans([p], p.title || autoTitle({ kind, steps }, P))) : null);
    if (view === 'week') { steps.forEach(s => chip.appendChild(h('span', { class: 's w', text: stepText(s, P) }))); if (kind === 'lift' && LL) { if (st !== 'missed' && exNames.length) chip.appendChild(h('span', { class: 's w cal-exl', text: exNames.join(' · ') })); } else if (p.notes) chip.appendChild(h('span', { class: 's w', text: p.notes })); }
    chip.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', p.id); e.dataTransfer.effectAllowed = 'copyMove'; });
    return chip;
  }
  function mergedChip(m, P) {
    const p = m.p; const pc = Math.round(m.pct * 100); const cls = pctCls(m.pct);
    const title = p.title || autoTitle({ kind: p.kind || 'run', steps: parseSteps(p.steps) }, P);
    let head, sub, z, onclick;
    if (m.kind === 'run') {
      const mi = m.acts.reduce((a, r) => a + (+r.miles || 0), 0); const main = m.acts.reduce((a, r) => (+r.miles > +a.miles ? r : a), m.acts[0]);
      z = zc(main.type); head = main.type + ' · ' + n1(mi) + ' mi'; sub = runLine(main); onclick = () => openRun(main, m);
    } else { const a = m.acts[0]; z = zc(m.kind === 'lift' ? 'Strength' : 'E'); head = a.activity; sub = otherLine(a); onclick = () => openOther(a, m); }
    const chip = h('div', { class: 'cal-chip done merged' + (m.kind === 'lift' ? ' lift' : ''), style: '--z:' + z, title: title + '. ' + m.note, onclick: e => { e.stopPropagation(); if (clip) { pasteTo(p.date); return; } onclick(); } },
      h('div', { class: 'cal-ct' }, m.kind === 'lift' ? h('span', { class: 'cal-ltag', text: 'Lift' }) : null, h('b', { text: m.kind === 'lift' ? title : head }), h('span', { class: 'cal-pct ' + cls, text: pc + '%' })),
      sub ? h('span', { class: 's', text: sub }) : null,
      h('span', { class: 's pl', text: title }), cpBtn(title, () => ({ kind: 'item', label: title, data: cleanRow(p) })));
    if (view === 'week' && m.kind === 'run') m.acts.forEach(r => { if (r.work) chip.appendChild(h('span', { class: 's w', text: r.work })); });
    return chip;
  }
  function dayCell(d, P, out, isToday) {
    const cell = h('div', { class: 'cal-day' + (out ? ' out' : '') + (isToday ? ' today' : ''), tabindex: '0', 'aria-label': fmtD(d, '%A %-d %B %Y') });
    // HRV, resting HR and sleep sit in the date row, so days with and without them line up
    const wr = S.wlBy && S.wlBy.get(d); let wl = null;
    if (wr && (wr.hrv != null || wr.rhr != null || wr.sleep_min != null)) {
      const parts = [];
      if (wr.hrv != null) parts.push(h('span', { class: 'h', title: 'HRV ' + wr.hrv + ' ms' }, h('i', { text: 'HRV' }), String(wr.hrv)));
      if (wr.rhr != null) parts.push(h('span', { class: 'r', title: 'Resting HR ' + wr.rhr + ' bpm' }, h('i', { text: 'RHR' }), String(wr.rhr)));
      if (wr.sleep_min != null) parts.push(h('span', { class: 's', title: 'Asleep ' + Math.floor(wr.sleep_min / 60) + 'h ' + (wr.sleep_min % 60) + 'm' }, (wr.sleep_min / 60).toFixed(1) + 'h'));
      wl = h('span', { class: 'cal-wl', 'aria-label': [wr.hrv != null ? 'HRV ' + wr.hrv : '', wr.rhr != null ? 'resting HR ' + wr.rhr : '', wr.sleep_min != null ? (wr.sleep_min / 60).toFixed(1) + ' hours asleep' : ''].filter(Boolean).join(', ') }, parts);
    }
    cell.appendChild(h('div', { class: 'cal-dh' }, h('span', { class: 'cal-dn', text: view === 'week' ? fmtD(d, '%a %-d %b') : (d.endsWith('-01') && innerWidth > 760 ? fmtD(d, '%-d %b') : String(+d.slice(8))) }), wl, h('button', { class: 'cal-add', type: 'button', text: '+', 'aria-label': 'Plan a workout on ' + fmtD(d), onclick: e => { e.stopPropagation(); if (clip) { pasteTo(d); return; } openEditor(null, d); } })));
    const M = matchDay(d, P);
    M.merged.forEach(m => cell.appendChild(mergedChip(m, P)));
    M.runs.forEach(r => {
      const chip = h('div', { class: 'cal-chip done', style: '--z:' + zc(r.type), title: r.work || '', onclick: e => { e.stopPropagation(); if (clip) return pasteTo(d); openRun(r); } }, h('b', { text: r.type + ' · ' + r.miles + ' mi' }), h('span', { class: 's', text: runLine(r) }), cpBtn(r.type + ' ' + r.miles + ' mi', () => ({ kind: 'item', label: r.type + ' · ' + r.miles + ' mi', data: planFromRun(r) })));
      if (view === 'week' && r.work) chip.appendChild(h('span', { class: 's w', text: r.work }));
      cell.appendChild(chip);
    });
    M.others.forEach(x => cell.appendChild(h('div', { class: 'cal-chip done' + (x.sport === 'training' ? ' lift' : ''), style: '--z:' + zc(x.sport === 'training' ? 'Strength' : 'E'), onclick: e => { e.stopPropagation(); if (clip) return pasteTo(d); openOther(x); } }, h('b', { text: x.activity }), h('span', { class: 's', text: otherLine(x) }), cpBtn(x.activity, () => ({ kind: 'item', label: x.activity, data: planFromOther(x) })))));
    M.plans.forEach(o => cell.appendChild(planChip(o.p, P, o.st)));
    cell.addEventListener('click', () => { if (clip) { pasteTo(d); return; } openEditor(null, d); });
    cell.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target === cell) { if (clip) pasteTo(d); else openEditor(null, d); } });
    cell.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = (e.altKey || e.ctrlKey || e.metaKey) ? 'copy' : 'move'; cell.classList.add('over'); });
    cell.addEventListener('dragleave', () => cell.classList.remove('over'));
    cell.addEventListener('drop', async e => {
      e.preventDefault(); cell.classList.remove('over');
      const p = findPlan(e.dataTransfer.getData('text/plain')); if (!p) return;
      const copy = e.altKey || e.ctrlKey || e.metaKey; if (!copy && p.date === d) return;
      const data = cleanRow(p); if (copy) freshCopy(data); data.date = d; data.order = (S.planBy.get(d) || []).length;
      await write((db, uid) => db.doc(wPath(uid, copy ? newId() : p.id)).set(data));
    });
    return cell;
  }
  function weekCell(mon, wide) {
    const w = S.wk.get(mon) || {}; const m = S.wmeta.get(mon) || {};
    const el = h('div', { class: 'cal-wk' + (wide ? ' wide' : '') });
    const val = t => h('b', { text: t });
    if (mon <= S.last) el.appendChild(h('div', null, 'Done ', val(n1(w.actual_mi)), ' mi'));
    if (+w.planned_mi > 0) {
      const today = todayISO(); let pd_ = 0, ad = 0; const P = paces();
      for (let i = 0; i < 7; i++) { const d = addDays(mon, i); if (d > today) break; const pl = (S.planBy.get(d) || []).filter(p => ['run', 'race'].includes(p.kind || 'run')); if (!pl.length) continue; const ran = (S.runsBy.get(d) || []).reduce((a, r) => a + (+r.miles || 0), 0); if (d === today && !ran) continue; pd_ += pl.reduce((a, p) => a + totals(parseSteps(p.steps), p.kind || 'run', P).mi, 0); ad += ran; }
      const pc = pd_ ? Math.round(ad / pd_ * 100) : null;
      el.appendChild(h('div', null, 'Plan ', val(n1(w.planned_mi)), ' mi', pc != null ? h('span', { class: 'cal-pct ' + (pc >= 90 ? 'met' : pc > 0 ? 'partial' : 'missed'), text: ' · ' + pc + '% to date' }) : null));
    }
    if (w.target_mi != null) el.appendChild(h('div', null, 'Target ', val(String(w.target_mi)), ' mi'));
    if (+w.lifts > 0) el.appendChild(h('div', null, 'Lifts ', val(String(w.lifts))));
    if (w.tsb != null) el.appendChild(h('div', null, 'Fit ', val(n1(w.ctl)), ' · Form ', val(n1(w.tsb))));
    if (m.focus) el.appendChild(h('div', { class: 'cal-wk-focus', text: m.focus }));
    if (wide && m.notes) el.appendChild(h('div', { class: 'cal-wk-focus', text: m.notes }));
    const wrows = weekRows(mon);
    el.appendChild(h('div', { class: 'cal-wkb' }, h('button', { class: 'tb-btn', type: 'button', text: 'Plan week', onclick: e => { e.stopPropagation(); openWeek(mon); } }),
      (() => { const dl = []; for (let i = 0; i < 7; i++) dl.push(addDays(mon, i)); const pl = plannedOnly(dl); return pl.length ? h('button', { class: 'cal-tr wk', type: 'button', title: 'Delete ' + pl.length + ' planned workout' + (pl.length > 1 ? 's' : '') + ' this week (logged and completed stay)', 'aria-label': 'Delete planned workouts in the week of ' + fmtD(mon), text: 'Delete week', onclick: e => { e.stopPropagation(); removePlans(plannedOnly(dl), 'week of ' + fmtD(mon, '%-d %b')); } }) : null; })(),
      wrows.length ? h('button', { class: 'cal-cp wk', type: 'button', title: 'Copy this week (' + wrows.length + ' workouts)', 'aria-label': 'Copy the week of ' + fmtD(mon), text: 'Copy week', onclick: e => { e.stopPropagation(); copyWeek(mon); } }) : null));
    if (clip && clip.kind === 'week') { el.classList.add('paste'); el.addEventListener('click', () => pasteTo(mon)); }
    if (clip && clip.kind === 'week' && clip.mon === mon) el.classList.add('src');
    return el;
  }

  const modal = () => $('cal-modal'), sheet = () => $('cal-sheet');
  const warn = () => h('p', { class: 'rf-note cal-warn cal-unsaved', hidden: true, text: 'That wasn\'t saved. Check that you\'re signed in and try again.' });
  // Keyboard focus stays inside the open sheet, survives a redraw of the sheet, and goes back to where it was on closing.
  let opener = null; const canFocus = () => [...sheet().querySelectorAll('button,input,select,textarea,a[href],summary')].filter(x => !x.disabled && x.offsetParent);
  function showModal() { if (modal().hidden) opener = document.activeElement; modal().hidden = false; sheet().tabIndex = -1; const f = matchMedia('(hover:hover)').matches && sheet().querySelector('input,select,textarea'); (f || sheet()).focus(); }
  function closeModal() { modal().hidden = true; ed = null; if (opener && opener.isConnected) opener.focus({ preventScroll: true }); opener = null; }
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || modal().hidden) return; const f = canFocus(); if (!f.length) return; const i = f.indexOf(document.activeElement);
    if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[i < 0 ? 0 : (i + 1) % f.length]).focus(); }
  });
  function keepFocus(draw) { const at = canFocus().indexOf(document.activeElement); draw(); if (at >= 0) { const f = canFocus(); if (f.length) f[Math.min(at, f.length - 1)].focus({ preventScroll: true }); } }
  // Everything on one day, each opening its own sheet.
  function openDay(d) {
    const its = CalToday.items(d, ui(paces())); if (!its.length) return openEditor(null, d); const sh = sheet(); sh.replaceChildren();
    sh.append(h('h3', { text: fmtD(d, '%A %-d %b') }), h('div', { class: 'ct-rows' }, its.map(CalToday.row)), h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: closeModal }), h('button', { class: 'tb-btn primary', type: 'button', text: 'Add a workout', onclick: () => openEditor(null, d) })));
    showModal();
  }
  function openEditor(row, date) {
    if (row && row.kind === 'lift' && window.RFLiftPlan) { ed = null; return liftSheet(row); }
    ed = row ? { id: row.id, order: row.order, date: row.date, kind: row.kind || 'run', title: row.title || '', notes: row.notes || '', steps: parseSteps(row.steps), coros_id: row.coros_id || null, coros_date: row.coros_date || null, coros_plan: row.coros_plan || null, coros_src: row.coros_src || null, coros_ro: row.coros_ro || null }
      : { id: null, order: null, date, kind: 'run', title: '', notes: '', steps: [{ reps: 1, dist: 5, unit: 'mi', zone: 'E' }] };
    renderEditor(); showModal();
  }
  function updSum() { const el = $('cal-ed-sum'); if (!el || !ed) return; const P = paces(); const t = totals(ed.steps, ed.kind, P); el.textContent = (ed.kind === 'run' || ed.kind === 'race') ? 'Planned ' + n1(t.mi) + ' mi · ' + Math.round(t.min) + ' min · ' + n1(t.pts) + ' Daniels points. ' + ed.steps.map(s => stepText(s, P)).join(' | ') : 'No mileage for this type.'; }
  function stepEditor(st, i, P) {
    const c = stepCalc(st, P);
    const num = (key, lab, w, step) => h('label', null, lab, h('input', { type: 'number', min: '0', step: step || 'any', value: st[key] == null ? '' : st[key], style: 'width:' + w, oninput: e => { st[key] = e.target.value === '' ? '' : +e.target.value; updSum(); }, onchange: key === 'reps' ? () => renderEditor() : null }));
    const sel = (key, lab, opts) => { const s = h('select', { onchange: e => { st[key] = e.target.value; renderEditor(); } }, opts.map(o => h('option', { value: o[0], text: o[1] }))); s.value = st[key] || opts[0][0]; return h('label', null, lab, s); };
    const row = h('div', { class: 'cal-step', style: '--z:' + zc(c.zone) });
    row.append(num('reps', 'Reps', '3.8rem', '1'), num('dist', 'Length', '5rem'), sel('unit', 'Unit', UNITS.map(u => [u, u])), sel('zone', 'Zone', ZONES.map(z => [z, z])));
    if (c.zone !== 'E') row.append(h('label', null, 'Pace /mi', h('input', { type: 'text', value: st.pace || '', placeholder: fp(P[c.zone]), style: 'width:4.8rem', oninput: e => { st.pace = e.target.value.trim(); updSum(); } })));
    if (c.reps > 1) row.append(num('rdist', 'Recovery', '4.8rem'), sel('runit', 'Unit', [['m', 'm'], ['min', 'min'], ['sec', 'sec'], ['mi', 'mi'], ['km', 'km']]), sel('rzone', 'As', [['E', 'Jog'], ['Rest', 'Stand']]));
    row.append(h('div', { class: 'cal-step-x' },
      h('button', { class: 'tb-btn', type: 'button', text: '↑', 'aria-label': 'Move step up', disabled: i === 0, onclick: () => { ed.steps.splice(i - 1, 0, ed.steps.splice(i, 1)[0]); renderEditor(); } }),
      h('button', { class: 'tb-btn', type: 'button', text: '↓', 'aria-label': 'Move step down', disabled: i === ed.steps.length - 1, onclick: () => { ed.steps.splice(i + 1, 0, ed.steps.splice(i, 1)[0]); renderEditor(); } }),
      h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Remove step', onclick: () => { ed.steps.splice(i, 1); renderEditor(); } })));
    row.append(h('div', { class: 'cal-step-txt', text: stepText(st, P) }));
    return row;
  }
  function renderEditor() { keepFocus(drawEditor); }
  function drawEditor() {
    const P = paces(); const sh = sheet(); sh.replaceChildren(); const isRun = ed.kind === 'run' || ed.kind === 'race';
    if (ed.kind === 'lift' && !ed.id && window.RFLiftPlan) return liftPick();
    const tpl = h('select', { 'aria-label': 'Start from a template', onchange: e => { const t = TEMPLATES[e.target.value]; if (!t) return; ed.kind = t.kind || 'run'; ed.title = t.title; ed.steps = JSON.parse(JSON.stringify(t.steps)); renderEditor(); } }, h('option', { value: '', text: 'Start from a template' }), Object.entries(TEMPLATES).map(([k, t]) => h('option', { value: k, text: t.title })));
    const kind = h('select', { onchange: e => { ed.kind = e.target.value; renderEditor(); } }, kindsFor(ed.kind).map(([v, l]) => h('option', { value: v, text: l }))); kind.value = ed.kind;
    sh.append(h('div', { class: 'cal-sh-head' }, h('h3', { text: ed.id ? 'Edit planned workout' : 'Plan a workout' }), tpl), ed.id ? '' : kindChips(),
      h('div', { class: 'cal-form' }, h('label', null, 'Date', h('input', { type: 'date', value: ed.date || '', oninput: e => { ed.date = e.target.value; } })), h('label', null, 'Type', kind), h('label', { class: 'wide' }, 'Title', h('input', { type: 'text', value: ed.title, placeholder: autoTitle(ed, P), oninput: e => { ed.title = e.target.value; } }))));
    if (isRun) {
      const list = h('div', { class: 'cal-steps-ed' }); ed.steps.forEach((st, i) => list.appendChild(stepEditor(st, i, P)));
      sh.append(h('div', { class: 'cal-fl', text: 'Steps (easy steps show no pace target; their time is estimated from your easy pace)' }), list, h('div', { class: 'cal-acts left' },
        h('button', { class: 'tb-btn', type: 'button', text: '+ Single step', onclick: () => { ed.steps.push({ reps: 1, dist: 2, unit: 'mi', zone: 'E' }); renderEditor(); } }),
        h('button', { class: 'tb-btn', type: 'button', text: '+ Repeats', onclick: () => { ed.steps.push({ reps: 4, dist: 800, unit: 'm', zone: 'I', rdist: 400, runit: 'm', rzone: 'E' }); renderEditor(); } })));
    }
    const notes = h('textarea', { 'aria-label': 'Notes', oninput: e => { ed.notes = e.target.value; } }); notes.value = ed.notes;
    const status = h('p', { class: 'rf-note', id: 'cal-ed-push', text: isRun && window.Coros ? (ed.coros_plan ? 'From your COROS training plan. Change it in the COROS app; edits here stay in Griffin.' : ed.coros_ro && ed.coros_id ? 'From your COROS calendar. COROS doesn\'t let apps change this one, so edits here stay in Griffin; change it in the COROS app.' : ed.coros_id ? 'On your COROS calendar. Changes you save update it there automatically.' : 'Saves to your COROS calendar automatically (today to 90 days out).') : '' });
    sh.append(h('label', { class: 'cal-fl' }, 'Notes', notes), h('div', { class: 'cal-sum', id: 'cal-ed-sum' }), status, warn());
    const acts = h('div', { class: 'cal-acts' });
    if (ed.id) {
      let armed = false;
      const del = h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete', onclick: async () => { if (!armed) { armed = true; del.textContent = ed.coros_id ? 'Click again (also remove it in the COROS app)' : 'Click again to delete'; return; } const id = ed.id, gone = { coros_id: ed.coros_id, coros_date: ed.coros_date }; if (await write((db, uid) => db.doc(wPath(uid, id)).delete())) { forgetOnCoros([gone]); closeModal(); } } });
      acts.append(del);
      sh.append(copyRow(cleanRowFromEd));
    }
    acts.append(h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: closeModal }));
    if (!ed.id && ed.kind === 'run' && window.RFRunPlan && window.RFRunPlan.open) { const d = ed.date; acts.append(h('button', { class: 'tb-btn', type: 'button', text: 'Build from scratch', onclick: () => { closeModal(); window.RFRunPlan.open(d); } })); }
    acts.append(h('button', { class: 'tb-btn primary', type: 'button', text: 'Save', onclick: () => saveEd() }));
    sh.append(acts); updSum();
  }
  const cleanRowFromEd = () => { const P = paces(); const r = rowFor(ed, P); return r; };
  function kindChips() {
    return h('div', { class: 'chips cal-kinds', role: 'group', 'aria-label': 'Type' }, KINDS.map(([v, l]) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(ed.kind === v), text: l, onclick: () => { ed.kind = v; if (v !== 'run' && v !== 'race') ed.steps = []; else if (!ed.steps.length) ed.steps = [{ reps: 1, dist: 5, unit: 'mi', zone: 'E' }]; renderEditor(); } })));
  }
  // copy a workout to another date, or the same day next week
  function copyRow(getData, after) {
    const base = getData().date || todayISO();
    const to = h('input', { type: 'date', value: addDays(base, 7), 'aria-label': 'Copy to date' });
    const msg = h('span', { class: 'rf-note' });
    const go = async d => { if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return; const data = freshCopy({ ...getData() }); noCoros(data); data.date = d; data.order = ((S && S.planBy.get(d)) || []).length; if (await write((db, uid) => db.doc(wPath(uid, newId())).set(data))) { msg.textContent = 'Copied to ' + fmtD(d, '%a %-d %b') + '.'; if (after) after(); } else msg.textContent = 'Not copied.'; };
    return h('div', { class: 'cal-copy cal-copy1' }, h('span', { class: 'cal-fl', text: 'Copy' }),
      h('button', { class: 'tb-btn', type: 'button', text: 'Same day next week', onclick: () => go(addDays(getData().date || base, 7)) }),
      h('label', null, 'or to', to), h('button', { class: 'tb-btn', type: 'button', text: 'Copy', onclick: () => go(to.value) }), msg);
  }
  // lift session clicked on the calendar: summary, log, copy / move, without leaving the calendar
  function liftSheet(row) {
    const LP = window.RFLiftPlan; const L = LP.parseLift(row) || { blocks: [] }; const sh = sheet(); sh.replaceChildren();
    const done = +row.lift_done;
    const list = h('ol', { class: 'lb-clist' }, L.blocks.map((b, bi) => h('li', { class: b.items.length > 1 ? 'ss' : '' },
      h('span', { class: 'lb-tag', text: b.label === 'Warm-up' ? 'W' : String.fromCharCode(65 + L.blocks.slice(0, bi).filter(x => x.label !== 'Warm-up').length) }),
      h('div', null, b.items.map(it => { const lg = done && Array.isArray(it.log) && it.log.length ? it.log.map(z => z.r + (z.l && z.l !== 'BW' ? '@' + String(z.l).replace(/ lb$/, '') : '')).join(' / ') : ''; return h('div', { class: 'lb-cl' }, h('b', { text: LP.ex(it.ex).name }), h('span', { text: lg || ((it.sets || '?') + ' × ' + (it.reps || '?') + (it.load ? ' @ ' + it.load : '')) })); })))));
    const mv = h('input', { type: 'date', value: row.date, 'aria-label': 'Move to date' });
    const msg = h('p', { class: 'rf-note' });
    let armed = false;
    const del = deletable(row) ? h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete', onclick: async () => { closeModal(); await removePlans([row], row.title || 'Lift'); } }) : null;
    const I = LP._; const same = I && I.mergeSessions ? I.sessions().filter(p => p.date === row.date) : [];
    const merge = same.length > 1 ? h('div', { class: 'lg-merge' }, h('span', { class: 'rf-note', text: same.length + ' lift sessions on this day. Two by mistake? Merge them into one.' }), h('button', { class: 'tb-btn', type: 'button', text: 'Merge into one', onclick: async e => { const bt = e.currentTarget; if (!bt.dataset.armed) { bt.dataset.armed = 1; bt.textContent = 'Tap again to merge'; return; } bt.disabled = true; const T = I.mergeTarget(same); if (await I.mergeSessions(T, same.filter(p => p !== T))) closeModal(); else { bt.disabled = false; msg.textContent = 'Not merged. Try again.'; } } })) : null;
    sh.append(h('div', { class: 'cal-sh-head' }, h('div', null, h('span', { class: 'cal-ltag', style: '--z:var(--lift-c)', text: 'Lift' }), h('h3', { text: row.title || 'Lift' })), h('span', { class: 'rf-note', text: fmtD(row.date, '%a %-d %b') + (done ? ' · logged' : '') })),
      merge || '', L.blocks.length ? list : h('p', { class: 'rf-note', text: row.notes || 'No exercises yet.' }),
      h('div', { class: 'cal-acts left' },
        L.blocks.length ? h('button', { class: 'tb-btn primary', type: 'button', text: done ? 'Edit log' : 'Log it', onclick: () => { closeModal(); LP.log(row); } }) : null,
        h('button', { class: 'tb-btn', type: 'button', text: 'Edit in planner', onclick: () => { closeModal(); LP.edit(row); } })),
      copyRow(() => cleanRow(row)),
      h('div', { class: 'cal-copy cal-copy1' }, h('span', { class: 'cal-fl', text: 'Move' }), h('label', null, 'to', mv), h('button', { class: 'tb-btn', type: 'button', text: 'Move', onclick: async () => { if (!/^\d{4}-\d{2}-\d{2}$/.test(mv.value) || mv.value === row.date) return; const data = cleanRow(row); data.date = mv.value; data.order = ((S && S.planBy.get(mv.value)) || []).length; if (await write((db, uid) => db.doc(wPath(uid, row.id)).set(data))) closeModal(); else msg.textContent = 'Not moved.'; } })),
      msg, h('div', { class: 'cal-acts' }, del, h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: closeModal })));
    showModal();
  }
  // new lift on a day: one tap from a template, a starter, or a recent session
  function liftPick() {
    const LP = window.RFLiftPlan, I = LP._; const sh = sheet(); sh.replaceChildren(); const d = ed.date;
    const msg = h('p', { class: 'rf-note' });
    const put = async (title, blocks) => { const L = { v: 1, blocks: I.clean(JSON.parse(JSON.stringify(blocks)).map(b => ({ ...b, items: b.items.map(i => { delete i.log; return i; }) }))) }; const data = { date: d, kind: 'lift', title, notes: '', steps: '[]', planned_mi: 0, planned_min: I.estMin(L), planned_pts: 0, order: ((S && S.planBy.get(d)) || []).length, lift: JSON.stringify(L), lift_done: 0 }; const ph = I.placeholder && I.placeholder(d); if (ph) { data.order = ph.order || 0; if (ph.coros_id) { data.coros_id = ph.coros_id; data.coros_date = ph.coros_date || null; } } if (await write((db, uid) => db.doc(wPath(uid, ph ? ph.id : newId())).set(data))) closeModal(); else msg.textContent = 'Not saved. Try again.'; };
    const card = (title, sub, blocks) => h('button', { type: 'button', class: 'cal-lpick', onclick: () => put(title, blocks) }, h('b', { text: title }), h('small', { text: sub }));
    const names = blocks => blocks.map(b => b.items.map(i => LP.ex(i.ex).name.replace(/^(Weighted|Single-Arm|Two-Hand|Two-Arm|One-Arm|Barbell|Kettlebell|Bent Over)\s+/i, '').split(' - ')[0]).join(' + ')).join(' · ');
    const T = I.templates();
    const seen = new Set(); const recent = I.sessions().filter(p => p.L.blocks.length && p.date <= todayISO()).reverse().filter(p => { const k = p.L.blocks.map(b => b.items.map(i => i.ex).join('+')).join('|'); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
    sh.append(h('div', { class: 'cal-sh-head' }, h('h3', { text: 'Add a lift · ' + fmtD(d, '%a %-d %b') })), kindChips(),
      h('div', { class: 'cal-fl', text: 'Tap one to put it on this day' }),
      T.length ? h('div', null, h('div', { class: 'rp-lh', text: 'Your templates' }), h('div', { class: 'cal-lpicks' }, T.map(t => card(t.title, names(t.L.blocks), t.L.blocks)))) : null,
      recent.length ? h('div', null, h('div', { class: 'rp-lh', text: 'Repeat a recent session' }), h('div', { class: 'cal-lpicks' }, recent.map(p => card(p.title || 'Lift', fmtD(p.date, '%a %-d %b') + ' · ' + names(p.L.blocks), p.L.blocks)))) : null,
      LP.starters ? h('div', null, h('div', { class: 'rp-lh', text: 'Starters' }), h('div', { class: 'cal-lpicks' }, LP.starters.map(t => card(t.title, names(t.blocks), t.blocks)))) : null,
      msg, h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: closeModal }), h('button', { class: 'tb-btn primary', type: 'button', text: 'Build from scratch', onclick: () => { closeModal(); LP.edit(null, d); } })));
    showModal();
  }
  async function saveEd() {
    if (!ed || !/^\d{4}-\d{2}-\d{2}$/.test(ed.date || '')) return;
    const P = paces(); if (ed.order == null) ed.order = ((S && S.planBy.get(ed.date)) || []).length;
    const data = rowFor(ed, P); CF.forEach(k => { if (k !== 'coros_hash' && ed[k] != null) data[k] = ed[k]; }); // a new date or new steps re-sync; a moved workout's old COROS copy is noted by the sync
    const id = ed.id || newId();
    if (!(await write((db, uid) => db.doc(wPath(uid, id)).set(data)))) return;
    closeModal();
  }
  function planBlock(m) {
    if (!m) return null; const P = paces(); const p = m.p; const steps = parseSteps(p.steps);
    return h('div', { class: 'cal-planbox' },
      h('div', { class: 'cal-ct' }, h('span', { class: 'eyebrow', text: 'Planned' }), h('span', { class: 'cal-pct big ' + pctCls(m.pct), text: Math.round(m.pct * 100) + '% complete' })),
      h('b', { text: p.title || autoTitle({ kind: p.kind || 'run', steps }, P) }),
      ...steps.map(s => h('span', { class: 's', text: stepText(s, P) })),
      h('span', { class: 's', text: m.note }));
  }
  function modalActs(d, m) { return h('div', { class: 'cal-acts' }, m ? h('button', { class: 'tb-btn', type: 'button', text: 'Edit plan', onclick: () => openEditor(m.p) }) : h('button', { class: 'tb-btn', type: 'button', text: 'Plan a workout this day', onclick: () => openEditor(null, d) }), h('button', { class: 'tb-btn primary', type: 'button', text: 'Close', onclick: closeModal })); }
  function openRun(r, m) {
    const sh = sheet(); sh.replaceChildren(); const dl = h('dl', { class: 'cal-dl' });
    const rs = m ? m.acts : [r];
    rs.forEach((x, i) => { if (rs.length > 1) dl.append(h('dt', { text: 'Run ' + (i + 1) }), h('dd', { text: x.type + ' · ' + x.miles + ' mi' })); [['Type', rs.length > 1 ? '' : x.type], ['Miles', rs.length > 1 ? '' : x.miles], ['Avg pace', x.avg_pace ? x.avg_pace + '/mi' : ''], ['Avg HR', x.avg_hr], ['Easy pace', x.easy_pace ? x.easy_pace + '/mi' : ''], ['Easy HR', x.easy_hr], ['Work', x.work]].forEach(([k, v]) => { if (v === '' || v == null) return; dl.append(h('dt', { text: k }), h('dd', { text: String(v) })); }); });
    sh.append(h('h3', { text: fmtD(r.date, '%A %-d %b %Y') }), planBlock(m) || '', dl, h('div', { class: 'cal-acts left' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Charts, laps and zones', onclick: () => { closeModal(); window.GriffinSession && GriffinSession.open((m && m.acts ? m.acts.reduce((x, y) => (+y.miles > +x.miles ? y : x), m.acts[0]) : r).id); } })), modalActs(r.date, m));
    showModal();
  }
  function openOther(a, m) {
    const sh = sheet(); sh.replaceChildren(); const dl = h('dl', { class: 'cal-dl' });
    [['Activity', a.activity], ['Start', a.start], ['Duration', hms(a.duration_s)], ['Distance', +a.miles > 0.1 ? (+a.miles).toFixed(2) + ' mi' : ''], ['Avg HR', a.avg_hr], ['Max HR', a.max_hr], ['Calories', a.calories]].forEach(([k, v]) => { if (v === '' || v == null) return; dl.append(h('dt', { text: k }), h('dd', { text: String(v) })); });
    const L = window.RFLift && a.sport === 'training' ? window.RFLift.dayLifts(a.date) : [];
    if (L.length) dl.append(h('dt', { text: 'Lifts' }), h('dd', null, ...L.map(x => h('div', { text: x.lift + ' · ' + x.series + ' · ' + x.detail }))));
    const LP = window.RFLiftPlan && a.sport === 'training' ? window.RFLiftPlan.daySummary(a.date) : [];
    LP.forEach(x => dl.append(h('dt', { text: x.done ? 'Logged' : 'Planned' }), h('dd', null, ...x.lines.map(t => h('div', { text: t })))));
    if (LP.length) sh.append(h('div', { class: 'cal-acts left' }, ...sessionsFor(a.date).map(p => h('button', { class: 'tb-btn', type: 'button', text: +p.lift_done ? 'Edit log' : 'Log sets', onclick: () => window.RFLiftPlan.log(p) }))));
    sh.append(h('h3', { text: fmtD(a.date, '%A %-d %b %Y') }), planBlock(m) || '', dl, h('div', { class: 'cal-acts left' }, h('button', { class: 'tb-btn primary', type: 'button', text: a.sport === 'training' ? 'Sets and heart rate' : 'Charts and laps', onclick: () => { closeModal(); window.GriffinSession && (a.sport === 'training' ? GriffinSession.openLift(a.date) : GriffinSession.open(a.id)); } })), modalActs(a.date, m));
    showModal();
  }
  function sessionsFor(d) { return ((S && S.planBy.get(d)) || []).filter(p => p.kind === 'lift' && p.lift); }
  function openWeek(mon, copyFocus) {
    const m = S.wmeta.get(mon) || {}; const P = paces(); const sh = sheet(); sh.replaceChildren();
    const rows = weekRows(mon);
    const tgt = h('input', { type: 'number', min: '0', step: 'any', value: m.target_mi == null ? '' : m.target_mi });
    const focus = h('input', { type: 'text', value: m.focus || '', placeholder: 'e.g. Wed R + T / Sat 8 mi M' });
    const notes = h('textarea', { 'aria-label': 'Week notes' }); notes.value = m.notes || '';
    const to = h('input', { type: 'date', value: addDays(mon, 7) });
    const tot = rows.reduce((a, p) => a + totals(parseSteps(p.steps), p.kind || 'run', P).mi, 0);
    const list = h('ul', { class: 'cal-wklist' });
    rows.forEach(p => { const st = parseSteps(p.steps); const t = totals(st, p.kind || 'run', P); list.appendChild(h('li', { text: fmtD(p.date, '%a') + ' · ' + (p.title || autoTitle({ kind: p.kind || 'run', steps: st }, P)) + (t.mi > 0 ? ' · ' + n1(t.mi) + ' mi' : '') + (p.coros_id ? ' · on watch' : '') })); });
    sh.append(h('h3', { text: 'Week of ' + fmtD(mon) }), h('div', { class: 'cal-form' }, h('label', null, 'Target miles', tgt), h('label', { class: 'wide' }, 'Focus', focus)), h('label', { class: 'cal-fl' }, 'Notes', notes), h('div', { class: 'cal-fl', text: 'Planned workouts (' + rows.length + ', ' + n1(tot) + ' mi)' }), rows.length ? list : h('p', { class: 'rf-note', text: 'Nothing planned this week yet.' }));
    const msg = h('p', { class: 'rf-note' });
    const nW = h('input', { type: 'number', min: '1', max: '12', value: '1', style: 'width:3.5em', 'aria-label': 'Number of weeks' });
    const copyBtn = h('button', { class: 'tb-btn primary', type: 'button', text: 'Copy', disabled: !rows.length, onclick: async () => { if (!to.value || !to.validity.valid) return; const tm = monday(to.value); if (tm === mon) return; const n = Math.max(1, Math.min(12, +nW.value || 1)); copyBtn.disabled = true; for (let k = 0; k < n; k++) { const wk = addDays(tm, 7 * k); for (const p of rows) { const data = freshCopy(cleanRow(p)); noCoros(data); data.date = addDays(wk, dow(p.date)); if (!(await write((db, uid) => db.doc(wPath(uid, newId())).set(data)))) { copyBtn.disabled = false; return; } } } closeModal(); anchor = tm; renderCal(); } });
    sh.append(h('div', { class: 'cal-copy' }, h('span', { class: 'cal-fl', text: 'Copy this week (' + rows.length + ' workouts, logs cleared)' }), h('label', null, 'Starting the week of', to), h('label', null, 'for', nW, 'week(s)'), copyBtn), msg, warn());
    let armed = false;
    const dl7 = []; for (let i = 0; i < 7; i++) dl7.push(addDays(mon, i)); const safeRows = plannedOnly(dl7);
    const clr = h('button', { class: 'tb-btn danger', type: 'button', text: 'Clear planned workouts', title: 'Logged and completed activities stay', disabled: !safeRows.length, onclick: async () => { if (!armed) { armed = true; clr.textContent = 'Click again to delete ' + safeRows.length + ' planned'; return; } closeModal(); await removePlans(safeRows, 'week of ' + fmtD(mon, '%-d %b')); } });
    if (copyFocus) setTimeout(() => { const c = sh.querySelector('.cal-copy'); if (c) { c.classList.add('focus'); c.scrollIntoView({ block: 'center' }); } }, 0);
    sh.append(h('div', { class: 'cal-acts' }, clr, h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: closeModal }), h('button', { class: 'tb-btn', type: 'button', text: 'Save week', onclick: async () => { const data = { target_mi: tgt.value === '' ? null : +tgt.value, focus: focus.value.trim(), notes: notes.value }; if (await write((db, uid) => db.doc('data/users/' + uid + '/plan/weeks/' + mon).set(data))) closeModal(); } })));
    showModal();
  }
  function openPaces() {
    const s = settingsRow(); const P = paces(); const d = derived(P.V); const sh = sheet(); sh.replaceChildren();
    const vd = h('input', { type: 'number', step: '0.1', min: '30', max: '85', value: s.vdot == null ? '' : s.vdot, placeholder: n1(P.hv || 50) });
    const ins = {}; ZONES.forEach(z => { ins[z] = h('input', { type: 'text', value: s[z] || '', placeholder: fp(d[z]) }); });
    sh.append(h('h3', { text: 'Training paces' }), h('p', { class: 'rf-note', text: 'Any pace left blank comes from VDOT with Daniels\' formulas, approximated as E 70%, T 88%, I 97.5% and R 110% of VO2max, with M from the marathon equivalent. A blank VDOT uses the VDOT Griffin works out from your races and workouts (shown on Run, Fitness). Enter paces as m:ss per mile. Easy pace only estimates time and distance; easy steps never show a pace target.' }),
      h('div', { class: 'cal-form' }, h('label', null, 'VDOT', vd), ZONES.map(z => h('label', null, z + ' pace /mi', ins[z]))), warn(),
      h('div', { class: 'cal-acts' },
        h('button', { class: 'tb-btn danger', type: 'button', text: 'Reset to derived', onclick: async () => { if (await write((db, uid) => db.doc('data/users/' + uid + '/paces').set({ vdot: null, E: '', M: '', T: '', I: '', R: '' }))) closeModal(); } }),
        h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: closeModal }),
        h('button', { class: 'tb-btn primary', type: 'button', text: 'Save', onclick: async () => { const data = { vdot: vd.value === '' ? null : +vd.value }; ZONES.forEach(z => { const v = ins[z].value.trim(); data[z] = parsePace(v) ? v : ''; }); if (await write((db, uid) => db.doc('data/users/' + uid + '/paces').set(data))) closeModal(); } })));
    showModal();
  }

  function fitKpis(data) {
    const A = data.filter(r => +r.projected !== 1); if (!A.length) return;
    const a = A[A.length - 1], z = data[data.length - 1], prev = A[Math.max(0, A.length - 29)];
    const set = (id, field, row, det) => { const e = $(id); if (!e) return; e.textContent = n1(row[field]); e.classList.remove('dash-skeleton'); const dd = $(id + '-d'); if (dd) dd.textContent = det; };
    const dc = +a.ctl - +prev.ctl;
    set('fx-ctl', 'ctl', a, 'As of ' + fmtD(a.date) + ' · ' + (dc >= 0 ? '+' : '') + n1(dc) + ' vs 4 weeks earlier');
    set('fx-atl', 'atl', a, '7-day load as of ' + fmtD(a.date));
    set('fx-tsb', 'tsb', a, 'Fitness minus fatigue as of ' + fmtD(a.date));
    if (+z.projected === 1) set('fx-proj', 'tsb', z, 'Form on ' + fmtD(z.date) + ' if you run the plan · fitness ' + n1(z.ctl));
    // VDOT the run classifier is using, worked out per run from your races and workouts (see classCtx in the pipeline).
    const lv = curVdot(); const ve = $('fx-vdot');
    if (ve) { ve.classList.remove('dash-skeleton'); ve.textContent = lv ? n1(+lv.vdot) : '—'; const vd = $('fx-vdot-d'); if (vd) vd.textContent = lv ? 'As of ' + fmtD(lv.date) + ' · from ' + lv.vdot_src : 'Appears after your next COROS refresh or watch-file import'; }
    else { const e = $('fx-proj'); if (e) { e.textContent = '—'; e.classList.remove('dash-skeleton'); } const dd = $('fx-proj-d'); if (dd) dd.textContent = 'Plan workouts after ' + fmtD(a.date) + ' to project form.'; }
  }
  function drawFit() {
    const el = $('fx-chart'); if (!el) return; const F = dash.data('fitness');
    if (F.status === 'error') { fail(el); return; } if (F.status !== 'ok') return;
    el.classList.remove('dash-skeleton'); fitKpis(F.data);
    if ($('fitness').hidden) return;
    const C = dash.colors;
    legend('fx-legend', [['Fitness (42-day)', C[0], 'line'], ['Fatigue (7-day)', C[1], 'line'], ['Form', C[2], 'band'], ['Dashed: projected from plan', 'var(--color-fg-muted)', 'line']]);
    const rows = F.data.map(r => ({ date: r.date, d: pd(r.date), ctl: +r.ctl, atl: +r.atl, tsb: +r.tsb, load: +r.load, pr: +r.projected === 1 }));
    el.innerHTML = ''; if (!rows.length) return;
    const A = rows.filter(r => !r.pr); const lastA = A[A.length - 1] || rows[rows.length - 1];
    const N = +$('fx-range').value; const start = N ? new Date(+lastA.d - N * 864e5) : rows[0].d;
    const vis = rows.filter(r => r.d >= start); if (vis.length < 2) return;
    const W = el.clientWidth, h1 = 210, h2 = 100, gap = 22, H = h1 + gap + h2 + 30;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', 'Fitness, fatigue and form over time');
    const y1 = d3.scaleLinear([0, (d3.max(vis, r => Math.max(r.ctl, r.atl)) || 1) * 1.08], [h1, 0]).nice();
    const lim = Math.max(5, d3.max(vis, r => Math.abs(r.tsb)) || 5); const y2 = d3.scaleLinear([-lim, lim], [h2, 0]).nice();
    const t1 = y1.ticks(4), t2 = y2.ticks(3);
    const m = { l: Math.max(measure(svg, t1.map(String)), measure(svg, t2.map(String))) + 10, r: 10, t: 6 }; const w = W - m.l - m.r;
    const x = d3.scaleUtc([vis[0].d, vis[vis.length - 1].d], [0, w]);
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')');
    const g2 = svg.append('g').attr('transform', 'translate(' + m.l + ',' + (m.t + h1 + gap) + ')');
    grid(g, y1, w, t1); grid(g2, y2, w, t2);
    g.append('g').call(d3.axisLeft(y1).tickValues(t1).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g2.append('g').call(d3.axisLeft(y2).tickValues(t2).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g2.append('g').attr('transform', 'translate(0,' + h2 + ')').call(d3.axisBottom(x).ticks(Math.max(2, Math.floor(w / 110))).tickFormat(d3.utcFormat(N && N <= 182 ? '%-d %b' : '%b %y')).tickSizeOuter(0)).call(cleanAxis);
    const lab = (gg, t) => gg.append('text').attr('x', 6).attr('y', 14).text(t).attr('fill', 'var(--color-fg)').style('font-size', '12px').style('font-weight', '600');
    lab(g, 'Fitness and fatigue'); lab(g2, 'Form');
    if (rows.some(r => r.pr) && lastA.d >= vis[0].d) [g, g2].forEach((gg, i) => gg.append('line').attr('x1', x(lastA.d)).attr('x2', x(lastA.d)).attr('y1', 0).attr('y2', i ? h2 : h1).attr('stroke', 'var(--cds-chart-reference)').attr('stroke-dasharray', '3 3'));
    const act = vis.filter(r => !r.pr), pj = vis.filter(r => r.pr); if (pj.length && act.length) pj.unshift(act[act.length - 1]);
    [['ctl', C[0]], ['atl', C[1]]].forEach(([k, c]) => { const ln = d3.line().x(r => x(r.d)).y(r => y1(r[k])); [[act, null], [pj, '4 3']].forEach(([data, da]) => { if (data.length > 1) g.append('path').datum(data).attr('fill', 'none').style('stroke', c).attr('stroke-width', 2).attr('stroke-linejoin', 'round').attr('stroke-dasharray', da).attr('d', ln); }); });
    g2.append('line').attr('x1', 0).attr('x2', w).attr('y1', y2(0)).attr('y2', y2(0)).attr('stroke', 'var(--cds-chart-axis)');
    g2.append('path').datum(vis).style('fill', C[2]).attr('opacity', 0.3).attr('d', d3.area().x(r => x(r.d)).y0(y2(0)).y1(r => y2(r.tsb)));
    [[act, null], [pj, '4 3']].forEach(([data, da]) => { if (data.length > 1) g2.append('path').datum(data).attr('fill', 'none').style('stroke', C[2]).attr('stroke-width', 1.5).attr('stroke-dasharray', da).attr('d', d3.line().x(r => x(r.d)).y(r => y2(r.tsb))); });
    const cross = svg.append('line').attr('y1', m.t).attr('y2', m.t + h1 + gap + h2).attr('stroke', 'var(--cds-chart-axis)').style('display', 'none');
    const tip = tipFor(el);
    svg.on('pointermove', e => {
      const [px, py] = d3.pointer(e); const xx = px - m.l; if (xx < 0 || xx > w) { tip.hidden = true; cross.style('display', 'none'); return; }
      const r = vis[d3.bisector(q => q.d).center(vis, x.invert(xx))]; if (!r) return;
      cross.style('display', null).attr('x1', x(r.d) + m.l).attr('x2', x(r.d) + m.l);
      showTip(el, tip, x(r.d) + m.l, Math.max(0, py - 30), '<div class="d">' + esc(fmtD(r.date, '%a %-d %b %Y')) + (r.pr ? ' · projected' : '') + '</div><div class="row"><i class="rf-sw" style="background:' + C[0] + '"></i>Fitness ' + n1(r.ctl) + '</div><div class="row"><i class="rf-sw" style="background:' + C[1] + '"></i>Fatigue ' + n1(r.atl) + '</div><div class="row"><i class="rf-sw" style="background:' + C[2] + '"></i>Form ' + n1(r.tsb) + '</div><div class="d">Load ' + n1(r.load) + '</div>');
    }).on('pointerleave', () => { tip.hidden = true; cross.style('display', 'none'); });
  }

  window.Plan = { openEditor, paces, totals, stepText, rowFor, parseSteps, autoTitle, newId, wPath, write, todayISO, stepCalc, calRange: () => ({ view, anchor, ...range() }), sheet, showModal, closeModal, forgetOnCoros };
  const on = (id, ev, fn) => { const e = $(id); if (e) e.addEventListener(ev, fn); };
  // Moving to another week or month selects a day in it: today if it is there, else the first day.
  const go = d => { anchor = d; const t = todayISO(), a = view === 'week' ? monday(d) : d.slice(0, 8) + '01'; sel = view === 'week' ? (monday(t) === a ? t : a) : (t.slice(0, 7) === d.slice(0, 7) ? t : a); renderCal(); };
  const setView = v => { view = v; anchor = sel; renderCal(); };
  on('cal-prev', 'click', () => go(view === 'week' ? addDays(anchor, -7) : shiftMonth(anchor, -1)));
  on('cal-next', 'click', () => go(view === 'week' ? addDays(anchor, 7) : shiftMonth(anchor, 1)));
  on('cal-today', 'click', () => go(todayISO()));
  on('cal-v-month', 'click', () => setView('month'));
  on('cal-v-week', 'click', () => setView('week'));
  phone.addEventListener('change', () => setView(phone.matches ? 'week' : 'month'));
  document.querySelectorAll('[data-cal-plan]').forEach(b => b.addEventListener('click', () => openEditor(null, phone.matches ? sel : todayISO())));
  on('cal-copy-btn', 'click', () => copyWeek(menuWeek()));
  const more = $('cal-more'); document.addEventListener('click', e => { if (more.open && !(e.target.closest && e.target.closest('summary') && more.contains(e.target))) more.open = false; });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && more.open) { more.open = false; more.querySelector('summary').focus(); } });
  on('cal-paces-btn', 'click', () => openPaces());
  on('fx-range', 'change', () => drawFit());
  on('cal-modal', 'click', e => { if (e.target === modal()) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal() && !modal().hidden) closeModal(); });
  dash.onData(() => { renderCal(); drawFit(); });
  window.addEventListener('rf-tab', () => { renderCal(); drawFit(); });
  document.addEventListener('DOMContentLoaded', () => renderCal()); // the lift planner loads after this file; draw again once it can name exercises
})();
