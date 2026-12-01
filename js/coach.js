(function () {
  const { h, fmtD } = window.RF;
  const $ = id => document.getElementById(id);
  const P = () => window.Plan;
  const ymd = s => s.replace(/-/g, '');

  // ---------- COROS push ----------
  let mcpP = null; const mcp = () => { if (!mcpP) mcpP = claude.use('mcp'); return mcpP; };
  async function call(tool, input) {
    const m = await mcp(); if (!m) throw { code: 'unavailable', message: 'COROS is not reachable from this page.' };
    if (typeof m.server === 'function') { const s = await m.server('COROS'); return await s[tool](input); }
    const r = await m.callTool('COROS', tool, input); return r && r.payload !== undefined ? r.payload : r;
  }
  function buildCourse(row) {
    const steps = P().parseSteps(row.steps), pc = P().paces();
    const tgt = (d, u) => u === 'min' ? { targetType: 2, targetValue: Math.max(1, Math.round(d * 60)) } : u === 'sec' ? { targetType: 2, targetValue: Math.max(1, Math.round(d)) } : { targetType: 1, targetValue: Math.max(1, Math.round(u === 'mi' ? d * 1609.344 : u === 'km' ? d * 1000 : d)) };
    const paceRange = (sMi, w) => ({ intensityType: 2, intensityValueStart: Math.round((sMi - w) / 1.609344), intensityValueEnd: Math.round((sMi + w) / 1.609344) });
    const sections = [];
    steps.forEach((st, i) => {
      const c = P().stepCalc(st, pc);
      const isE = c.zone === 'E';
      const type = isE ? (i === 0 ? 1 : i === steps.length - 1 ? 4 : 2) : 2;
      const work = { sectionType: type, ...tgt(+st.dist || 0, st.unit || 'mi'), ...(isE ? {} : paceRange(c.pace, 4)) };
      if (c.reps > 1) {
        const sets = [{ ...work, sectionType: 2 }];
        if (+st.rdist > 0) sets.push({ sectionType: 3, ...tgt(+st.rdist, st.runit || 'm'), ...(st.rzone === 'Rest' ? {} : { intensityType: 2, intensityValueStart: Math.round(480 / 1.609344), intensityValueEnd: Math.round(600 / 1.609344) }) });
        sections.push({ intervalGroup: true, repeats: Math.min(20, c.reps), sets });
      } else sections.push(work);
    });
    const txt = steps.map(s => P().stepText(s, pc)).join('; ');
    return { sportType: 1, courseName: String(row.title || 'Run').slice(0, 100), courseDescription: ((row.notes ? row.notes.trim() + ' ' : '') + txt + '. Easy running has no pace target; jog recoveries at 8:00-10:00/mi.').slice(0, 900), sections };
  }
  const idFrom = p => { const s = typeof p === 'string' ? p : JSON.stringify(p || ''); const m = s.match(/idInPlan["'\s:=]*"?(\d{3,})/i); return m ? m[1] : null; };
  async function push(row) {
    const today = P().todayISO(); const max = new Date(Date.parse(today + 'T00:00:00Z') + 90 * 864e5).toISOString().slice(0, 10);
    if ((row.kind || 'run') !== 'run' && row.kind !== 'race') return { ok: false, message: 'Only runs go to the watch through COROS.' };
    if (row.date < today || row.date > max) return { ok: false, message: 'COROS takes workouts from today to 90 days out.' };
    if (!P().parseSteps(row.steps).length) return { ok: false, message: 'Add steps before sending it to the watch.' };
    const course = buildCourse(row);
    try {
      let id = null;
      if (row.coros_id && row.coros_date === row.date) {
        await call('queryScheduledWorkoutDetails', { date: ymd(row.date), idInPlan: String(row.coros_id) });
        const res = await call('updateScheduledWorkout', { date: ymd(row.date), idInPlan: String(row.coros_id), course });
        id = idFrom(res) || row.coros_id;
      } else {
        const res = await call('createScheduledWorkout', { date: ymd(row.date), course });
        id = idFrom(res);
      }
      if (id && row.id) await P().write((db, uid) => db.doc(P().wPath(uid, row.id)).update({ coros_id: id, coros_date: row.date }));
      return { ok: true, message: (row.coros_id ? 'Updated on' : 'Sent to') + ' your COROS calendar for ' + fmtD(row.date, '%a %-d %b') + '. Sync the watch to pull it down.' };
    } catch (e) {
      const msg = (e && (e.message || e.code)) || 'unknown error';
      return { ok: false, message: 'COROS refused it: ' + String(msg).slice(0, 200) };
    }
  }
  if (window.GriffinConfig && window.GriffinConfig.coros) window.Coros = { push };

  // ---------- coach chat ----------
  const fab = $('co-fab'), panel = $('co'), log = $('co-log'), form = $('co-form'), ta = $('co-in');
  // Two chats: a lean week planner (writes the calendar) and a strategic coach (reads everything, writes nothing).
  const KEYS = { plan: 'planner-v1', coach: 'coach-v2' }; let mode = 'plan';
  const H = { plan: [], coach: [] }; Object.keys(KEYS).forEach(k => { try { H[k] = JSON.parse(localStorage.getItem(KEYS[k]) || '[]').slice(-30); } catch (e) {} });
  try { if (!H.plan.length) H.plan = JSON.parse(localStorage.getItem('coach-v1') || '[]').slice(-30); } catch (e) {}
  let history = H[mode], busy = false, pending = new Set(), samp = null;
  const save = () => { H[mode] = history; try { localStorage.setItem(KEYS[mode], JSON.stringify(history.slice(-30))); } catch (e) {} };
  const SUB = { plan: 'Tactical. Builds and edits sessions on the calendar. Sees this week and the next few.', coach: 'Strategic. Reads your full history and lifting log. Recommends; hand its advice to the planner to apply.' };
  function setMode(m) { mode = m; history = H[m]; pending.clear(); document.querySelectorAll('#co-mode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === m))); document.querySelectorAll('.co-sugg').forEach(el => { el.hidden = el.dataset.for !== m; }); $('co-sub').textContent = SUB[m]; ta.placeholder = m === 'plan' ? 'Plan or change a session…' : 'Ask about your training, readiness or targets…'; redraw(); }
  document.querySelectorAll('#co-mode button').forEach(b => b.addEventListener('click', () => { if (!busy) setMode(b.dataset.m); }));
  const bubble = (role, text) => { const b = h('div', { class: 'co-m ' + role, text }); log.appendChild(b); log.scrollTop = log.scrollHeight; return b; };
  function redraw() { log.replaceChildren(); if (!history.length && mode === 'coach') bubble('s', 'Ask for a read on your training: how a block compares with past ones, whether you are ready for a hard day, what race target is realistic, which lifts to progress. I pull the numbers before I answer.'); else if (!history.length) bubble('s', 'Ask me to plan or change sessions, e.g. "Build Wednesday as 2x2 mi T plus 6x200 R, 9 mi total" or "Move Saturday\'s long run to Sunday". Changes land on the calendar; runs you want on the watch get a Send button.'); history.forEach(m => bubble(m.role === 'user' ? 'u' : 'a', m.content)); }
  const open = () => { panel.hidden = false; fab.hidden = true; setMode(mode); ta.focus(); };
  fab.addEventListener('click', open);
  $('co-x').addEventListener('click', () => { panel.hidden = true; fab.hidden = false; });
  $('co-clear').addEventListener('click', () => { history = []; pending.clear(); save(); redraw(); });
  document.querySelectorAll('[data-co]').forEach(b => b.addEventListener('click', () => { ta.value = b.dataset.co; ta.focus(); }));

  // ---------- data access for the coach ----------
  const DATASETS = {
    runs: 'Every run since Apr 2023, classified lap by lap (type E/M/T/I/R/Race, miles, avg/easy pace and HR, work summary, treadmill flag).',
    reps: 'Every work rep inside quality runs (session, band, distance, pace, HR, meters per beat, first-rep and slow-T flags).',
    daily: 'One row per day: miles, miles by zone (m/t/i/r), lifts, Daniels points, quality points.',
    activities: 'Every watch activity, all sports (sport, duration, distance, pace, avg/max HR, calories, ascent). sport=training is strength.',
    races: 'All races with time, VDOT, fitness_marker (1 = all-out), T pace and race equivalents.',
    blocks: 'Summary of each 16-week build block into a goal race (volume, sessions by type, T pace/HR, long-run stats, lifts per week).',
    marathon_splits: 'Per-5K pace and HR for each marathon.',
    lifts: 'Lifting log since May 2024: date, lift, series (variation or load), total reps over 3 sets, set detail, form notes.',
    lift_legs: 'Leg work per strength session (legs_trained 1/0, detail).',
    fitness: 'Daily HR-load model: load, ctl (fitness, 42d), atl (fatigue, 7d), tsb (form). projected=1 rows come from the plan.',
    weekly: 'Per week: actual and planned miles, lifts, fitness/fatigue/form.',
    annual: 'Per-year running recap totals.',
    plan: 'Planned workouts on the calendar. kind=lift rows carry a lift JSON (blocks of exercises, sets, reps, load, and per-set log once done; lift_done=1 when logged).',
    lift_sets: 'One row per exercise per lift session: date, ex (library id), name, sets, reps (total), per (reps each set), load, top_lb, warmup flag, src (logged in the planner or csv log). Muscle maps come from the exercise library (primary counts 1 set, secondary 0.5).'
  };
  const rowsOf = k => { const r = dash.data(k); return r && Array.isArray(r.data) ? r.data : []; };
  const cols = k => { const r = rowsOf(k); return r.columns || (r[0] ? Object.keys(r[0]) : []); };
  const num = v => (v === '' || v == null || isNaN(+v)) ? null : +v;
  const dateOf = r => r.date || r.week || (r.year ? r.year + '-01-01' : '');
  function select(x) {
    if (!DATASETS[x.dataset]) throw new Error('unknown dataset; use one of ' + Object.keys(DATASETS).join(', '));
    let rows = rowsOf(x.dataset);
    if (x.from) rows = rows.filter(r => !dateOf(r) || dateOf(r) >= x.from);
    if (x.to) rows = rows.filter(r => !dateOf(r) || dateOf(r) <= x.to);
    if (x.where && typeof x.where === 'object') Object.entries(x.where).forEach(([k, v]) => { const vs = (Array.isArray(v) ? v : [v]).map(String); rows = rows.filter(r => vs.includes(String(r[k]))); });
    if (x.search) { const q = String(x.search).toLowerCase(); rows = rows.filter(r => Object.values(r).some(v => String(v).toLowerCase().includes(q))); }
    return rows;
  }
  const periodKey = (d, g) => { if (g === 'year') return d.slice(0, 4); if (g === 'month') return d.slice(0, 7); if (g === 'week') { const t = Date.parse(d.slice(0, 10) + 'T00:00:00Z'); const k = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - k * 864e5).toISOString().slice(0, 10); } return 'all'; };
  function summarize(x) {
    const rows = select(x); const g = x.group_by || 'all'; const fields = (x.fields && x.fields.length) ? x.fields : cols(x.dataset).filter(c => rows.some(r => num(r[c]) != null) && !/(_id|^id$|idx|rep_no)/.test(c));
    const groups = new Map(); rows.forEach(r => { const k = g === 'all' ? 'all' : (g in (r || {}) ? String(r[g]) : periodKey(dateOf(r), g)); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
    return [...groups.entries()].sort((a, b) => a[0] < b[0] ? -1 : 1).slice(-120).map(([k, rs]) => { const o = { group: k, count: rs.length }; fields.forEach(f => { const v = rs.map(r => num(r[f])).filter(z => z != null); if (!v.length) return; const sum = v.reduce((a, b) => a + b, 0); o[f] = { sum: +sum.toFixed(2), mean: +(sum / v.length).toFixed(2), min: Math.min(...v), max: Math.max(...v) }; }); return o; });
  }
  const r1 = v => v == null || v === '' || isNaN(+v) ? null : Math.round(+v * 10) / 10;
  function planContext() {
    const today = P().todayISO(); const add = n => new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    const mon = (() => { const k = (new Date(Date.parse(today + 'T00:00:00Z')).getUTCDay() + 6) % 7; return add(-k); })();
    const pc = P().paces(); const f = x => window.RF.fp(x);
    const st = r => P().parseSteps(r.steps).map(x => P().stepText(x, pc)).join('; ');
    const plan = rowsOf('plan').filter(r => r.date >= mon && r.date <= add(21)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (+a.order || 0) - (+b.order || 0))
      .map(r => [r.id, r.date + ' ' + fmtD(r.date, '%a'), r.kind || 'run', r.title || '', r.planned_mi ? r.planned_mi + 'mi' : '', st(r), r.notes || '', r.coros_id ? 'on watch' : ''].filter(Boolean).join(' | '));
    const done = rowsOf('runs').filter(r => r.date >= mon && r.date <= today).map(r => r.date + ' ' + r.type + ' ' + r.miles + 'mi')
      .concat(rowsOf('activities').filter(a => a.sport !== 'running' && a.date >= mon && a.date <= today).map(a => a.date + ' ' + a.activity + ' ' + Math.round((+a.duration_s || 0) / 60) + 'min'));
    const fit = rowsOf('fitness').filter(r => !+r.projected); const fl = fit[fit.length - 1] || {};
    return 'Today ' + today + ' (' + fmtD(today, '%a') + '). Paces: M ' + f(pc.M) + ', T ' + f(pc.T) + ', I ' + f(pc.I) + ', R ' + f(pc.R) + '. Form ' + r1(fl.tsb) + '.\n' +
      'Done this week: ' + (done.join('; ') || 'nothing yet') + '\n' +
      'Plan, this week to 3 weeks out (id | date | kind | title | miles | steps | notes):\n' + (plan.join('\n') || 'empty');
  }
  function coachContext() {
    const today = P().todayISO(); const add = n => new Date(Date.parse(today + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    const pc = P().paces(); const f = x => window.RF.fp(x);
    const plan = rowsOf('plan').filter(r => r.date >= add(-7) && r.date <= add(42)).sort((a, b) => a.date < b.date ? -1 : 1).map(r => ({ id: r.id, date: r.date, day: fmtD(r.date, '%a'), kind: r.kind, title: r.title, planned_mi: r.planned_mi, notes: r.notes, steps: P().parseSteps(r.steps), on_watch: !!r.coros_id }));
    const runs = rowsOf('runs').filter(r => r.date >= add(-42)).map(r => [r.date, r.type, r.miles, r.avg_pace, r.avg_hr, r.work || ''].join(' | '));
    const other = rowsOf('activities').filter(a => a.sport !== 'running' && a.date >= add(-42)).map(a => [a.date, a.activity, Math.round((+a.duration_s || 0) / 60) + 'min', a.avg_hr ? 'HR ' + a.avg_hr : ''].join(' | '));
    const fit = rowsOf('fitness').filter(r => !+r.projected); const fl = fit[fit.length - 1] || {};
    const fitBy = new Map(fit.map(r => [r.date, r]));
    const wk = summarize({ dataset: 'daily', from: add(-26 * 7), group_by: 'week', fields: ['miles', 'm_mi', 't_mi', 'i_mi', 'r_mi', 'lifts'] }).map(o => { const end = new Date(Date.parse(o.group + 'T00:00:00Z') + 6 * 864e5).toISOString().slice(0, 10); const fr = fitBy.get(end <= today ? end : fl.date) || {}; const s = k => o[k] ? r1(o[k].sum) : 0; return [o.group, s('miles'), 'M' + s('m_mi') + ' T' + s('t_mi') + ' I' + s('i_mi') + ' R' + s('r_mi'), 'lifts ' + s('lifts'), 'ctl ' + r1(fr.ctl) + ' atl ' + r1(fr.atl) + ' tsb ' + r1(fr.tsb)].join(' | '); });
    const races = rowsOf('races').map(r => [r.date, r.race, r1(r.distance_mi) + 'mi', r.time, 'VDOT ' + r.vdot, +r.fitness_marker ? 'all-out' : 'not all-out'].join(' | '));
    const blocks = rowsOf('blocks').map(r => [r.block, r.window, 'avg ' + r.avg_weekly_mi + ' peak ' + r.peak_week_mi, 'T' + r.t_sessions + ' I' + r.i_sessions + ' R' + r.r_sessions + ' M' + r.m_sessions, 'T pace ' + r.t_pace + ' HR ' + r.t_hr, 'long ' + r.long_pace + ' easy ' + r.easy_pace + '@' + r.easy_hr, 'lifts/wk ' + r.lifts_per_wk].join(' | '));
    const annual = (rowsOf('annual')).map(o => [o.year, o.miles + 'mi', o.runs + ' runs', 'avg wk ' + o.avg_wk, 'peak wk ' + o.peak_wk_mi, 'T' + o.t + ' I' + o.i + ' R' + o.r + ' M' + o.m, 'lifts ' + o.lifts, o.best_vdot != null ? 'best VDOT ' + o.best_vdot : ''].join(' | '));
    const L = rowsOf('lifts'); const byL = d3.group(L, r => r.lift);
    const lifts = [...byL.entries()].map(([k, rs]) => { const last = rs.slice().sort((a, b) => a.date < b.date ? -1 : 1).pop(); const bySer = d3.rollups(rs, v => d3.max(v, r => +r.total), r => r.series).map(([s, b]) => s + ' best ' + b).join('; '); return k + ': last ' + last.date + ' ' + last.series + ' ' + last.detail + ' (total ' + last.total + '). ' + bySer; });
    const str = rowsOf('activities').filter(a => a.sport === 'training' && a.date >= add(-56)).length;
    return 'Today is ' + today + ' (' + fmtD(today, '%A') + ').\n' +
      'Paces in use (min/mi): E ' + f(pc.E) + ' (estimate only), M ' + f(pc.M) + ', T ' + f(pc.T) + ', I ' + f(pc.I) + ', R ' + f(pc.R) + ' (VDOT ' + pc.V.toFixed(1) + ').\n' +
      'Latest load (' + fl.date + '): fitness ' + r1(fl.ctl) + ', fatigue ' + r1(fl.atl) + ', form ' + r1(fl.tsb) + '.\n' +
      '\nWEEKS, last 26 (Monday | miles | quality miles by zone | lift sessions | load at week end):\n' + wk.join('\n') +
      '\n\nRUNS, last 6 weeks (date | type | mi | pace | HR | work):\n' + runs.join('\n') +
      '\n\nOTHER ACTIVITIES, last 6 weeks:\n' + other.join('\n') +
      '\n\nRACES (all):\n' + races.join('\n') +
      '\n\nBUILD BLOCKS:\n' + blocks.join('\n') +
      '\n\nYEARS:\n' + annual.join('\n') +
      '\n\nLIFTS (latest and best per variation; ' + str + ' strength sessions in the last 8 weeks):\n' + lifts.join('\n') +
      '\n\nPLANNED WORKOUTS (last 7 days to 6 weeks out):\n' + JSON.stringify(plan) +
      '\n\nDATASETS you can query with query_data / summarize_data (columns in brackets):\n' + Object.entries(DATASETS).map(([k, d]) => '- ' + k + ' [' + cols(k).join(', ') + ']: ' + d).join('\n');
  }
  const PROF = () => (window.GriffinStore ? GriffinStore.settings() : {}); const NAME = () => (PROF().name || 'the athlete');
  const VOICE = () => 'You are the coach inside ' + NAME() + '\'s training hub (running and lifting). Be short, direct and plain: no filler, no flattery. Units are miles and min/mi.\n';
  const RUN_RULES = () => 'Defaults unless the athlete says otherwise: easy runs carry no pace target; recoveries jog easy; T rest about 1 min per mile of T. Paces come from the athlete\'s race fitness (VDOT).\n' + (PROF().coach_notes ? 'Athlete\'s own notes, goals and rules: ' + PROF().coach_notes + '\n' : '');
  const LIFT_RULES = () => (PROF().lift_notes ? 'Lifting notes: ' + PROF().lift_notes + '\n' : '');
  const PLAN_SYSTEM = () => 'You are the week planner inside ' + NAME() + '\'s training hub. Be short, direct and plain. Units are miles and min/mi.\n' +
    'Your job is tactical: build, edit, move and delete sessions for this week and the next few, and queue runs for the watch. Keep replies to a line or two. For strategy questions (is this the right plan, readiness, targets) tell him to ask the Coach tab.\n' +
    RUN_RULES() + 'Lift days: kind lift, title plus minutes (e.g. Lift 40 min), lifts in notes; never queued for the watch.\n' +
    'Use the tools to change the plan; never claim a change you did not make with a tool. A workout has kind (run, race, lift, rest, other), date (YYYY-MM-DD), title, notes and steps. Each step: {reps, dist, unit (mi|km|m|min|sec), zone (E|M|T|I|R), pace (optional "m:ss" per mile, only for non-E), rdist, runit, rzone (E for jog or Rest)} where rdist/runit/rzone are the recovery between reps. Put warm-up and cool-down as E steps. Make totals land on the miles he asks for; save_workout returns the planned miles so you can check.\n' +
    'To change an existing workout pass its id to save_workout. To move one, save it with the new date and the same id. ' + (window.Coros ? 'After you save or edit a run dated today or later, call queue_push with its id so they can send it to the watch with one click, unless they say not to. Finish with one or two lines saying what changed (day, session, miles).\n' : '') + '';
  const COACH_SYSTEM = () => VOICE() + RUN_RULES() + LIFT_RULES() +
    'Strategy: you have their full history. For questions about trends, readiness, block design, race targets or what to change, pull the evidence first (query_data for rows, summarize_data for weekly / monthly / yearly rollups, coros_live for today\'s recovery, HRV, resting HR, COROS load and race predictions). Compare against their past blocks and races, cite the specific numbers and dates you used, and say plainly when the data does not support a conclusion. Do not invent figures. Give a recommendation, the reason, and the risk, in that order.' +
    '\nYou cannot edit the calendar. When you recommend specific sessions, end with a short block headed PLAN with one line per day (date, session, miles) so they can hand it to the week planner.';
  const dataTools = [
    { name: 'query_data', description: 'Return raw rows from one of their datasets, filtered by date range, exact field matches and free-text search. Max 300 rows; use summarize_data for longer spans.', inputSchema: { type: 'object', properties: { dataset: { type: 'string', enum: Object.keys(DATASETS) }, from: { type: 'string', description: 'YYYY-MM-DD inclusive' }, to: { type: 'string', description: 'YYYY-MM-DD inclusive' }, where: { type: 'object', description: 'Exact matches, e.g. {"type":["T","I"]} or {"lift":"Pull-ups"}' }, search: { type: 'string' }, fields: { type: 'array', items: { type: 'string' } }, limit: { type: 'integer' }, latest_first: { type: 'boolean' } }, required: ['dataset'] },
      execute: async x => { let rows = select(x); const n = rows.length; if (x.latest_first) rows = rows.slice().reverse(); const lim = Math.min(300, x.limit || 150); rows = x.latest_first ? rows.slice(0, lim) : rows.slice(-lim); if (x.fields && x.fields.length) rows = rows.map(r => Object.fromEntries(x.fields.map(f => [f, r[f]]))); return { matched: n, returned: rows.length, rows }; } },
    { name: 'summarize_data', description: 'Roll up a dataset by week, month, year, all, or any column name (e.g. "type", "lift", "series"), returning count and sum / mean / min / max of numeric fields.', inputSchema: { type: 'object', properties: { dataset: { type: 'string', enum: Object.keys(DATASETS) }, group_by: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, where: { type: 'object' }, fields: { type: 'array', items: { type: 'string' } } }, required: ['dataset'] },
      execute: async x => ({ groups: summarize(x) }) },
    { name: 'coros_live', description: 'Read live data from their COROS account: recovery (recovery % now), hrv (sleep HRV, up to 7 days), resting_hr (days), load (COROS short / long-term load and ratio, days), fitness (VO2max, threshold pace, race predictions).', inputSchema: { type: 'object', properties: { what: { type: 'string', enum: ['recovery', 'hrv', 'resting_hr', 'load', 'fitness'] }, days: { type: 'integer' } }, required: ['what'] },
      execute: async x => { const d = Math.max(1, Math.min(x.what === 'hrv' ? 7 : 60, x.days || 7)); const map = { recovery: ['queryRecoveryStatus', {}], hrv: ['querySleepHrv', { days: d }], resting_hr: ['queryRestingHeartRate', { days: d }], load: ['queryTrainingLoadAssessment', { days: d }], fitness: ['queryFitnessAssessmentOverview', {}] }; const [t, inp] = map[x.what]; const r = await call(t, inp); const txt = typeof r === 'string' ? r : JSON.stringify(r); return txt.length > 12000 ? txt.slice(0, 12000) + '... (truncated)' : r; } },
  ];
  const planTools = [
    { name: 'save_workout', description: 'Create or update one planned workout on the calendar. Pass id to update an existing one. Returns its id and planned miles.', inputSchema: { type: 'object', properties: { id: { type: 'string' }, date: { type: 'string' }, kind: { type: 'string', enum: ['run', 'race', 'lift', 'rest', 'other'] }, title: { type: 'string' }, notes: { type: 'string' }, steps: { type: 'array', items: { type: 'object' } } }, required: ['date', 'kind', 'title'] },
      execute: async x => { if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) throw new Error('date must be YYYY-MM-DD'); const pc = P().paces(); const existing = x.id ? (dash.data('plan').data || []).find(r => r.id === x.id) : null; const w = { date: x.date, kind: x.kind || 'run', title: x.title || '', notes: x.notes || '', steps: Array.isArray(x.steps) ? x.steps : [], order: existing ? existing.order : (dash.data('plan').data || []).filter(r => r.date === x.date).length }; const row = P().rowFor(w, pc); if (existing && existing.coros_id && existing.coros_date === x.date) { row.coros_id = existing.coros_id; row.coros_date = existing.coros_date; } const id = x.id || P().newId(); const ok = await P().write((db, uid) => db.doc(P().wPath(uid, id)).set(row)); if (!ok) throw new Error('save failed'); return { id, date: row.date, title: row.title, planned_mi: row.planned_mi, planned_min: row.planned_min, steps: w.steps.map(s => P().stepText(s, pc)) }; } },
    { name: 'delete_workout', description: 'Delete one planned workout by id.', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      execute: async x => { const ok = await P().write((db, uid) => db.doc(P().wPath(uid, x.id)).delete()); if (!ok) throw new Error('delete failed'); return { deleted: x.id }; } },
    { name: 'queue_push', description: 'Offer to send planned runs to the COROS watch. The user confirms with a button.', inputSchema: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } } }, required: ['ids'] },
      execute: async x => { (x.ids || []).forEach(id => pending.add(id)); return { queued: [...pending] }; } }
  ];
  function handoff(text) {
    const m = text.match(/PLAN\s*:?\s*\n([\s\S]+)$/i); if (!m) return;
    const acts = h('div', { class: 'co-acts' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Apply in week planner', onclick: () => { setMode('plan'); ta.value = 'Apply the coach\'s plan:\n' + m[1].trim(); ta.focus(); } }));
    log.appendChild(acts); log.scrollTop = log.scrollHeight;
  }
  function pushBar() {
    if (!pending.size) return;
    const rows = [...pending].map(id => (dash.data('plan').data || []).find(r => r.id === id)).filter(Boolean);
    if (!rows.length) { pending.clear(); return; }
    const box = h('div', { class: 'co-m s' }, 'Send to your COROS watch: ' + rows.map(r => fmtD(r.date, '%a %-d') + ' ' + r.title).join(', '));
    const acts = h('div', { class: 'co-acts' });
    const go = h('button', { class: 'tb-btn primary', type: 'button', text: 'Send ' + rows.length + ' to watch', onclick: async () => { go.disabled = true; const out = []; for (const r of rows) { const res = await push(r); out.push(r.title + ': ' + res.message); } pending.clear(); box.textContent = out.join('\n'); } });
    acts.append(go, h('button', { class: 'tb-btn', type: 'button', text: 'Not now', onclick: () => { pending.clear(); box.remove(); } }));
    box.appendChild(acts); log.appendChild(box); log.scrollTop = log.scrollHeight;
  }
  form.addEventListener('submit', async e => {
    e.preventDefault(); const text = ta.value.trim(); if (!text || busy) return;
    samp = window.GriffinAI && GriffinAI.ready() ? GriffinAI.sample : null;
    if (!samp) { const b = bubble('s', 'Add an AI provider and your own API key in Settings first. It stays in this browser.'); b.appendChild(h('div', { class: 'co-acts' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Open Settings', onclick: () => window.GriffinSetup && GriffinSetup.open('ai') }))); return; }
    busy = true; ta.value = ''; history.push({ role: 'user', content: text }); save();
    if (log.querySelector('.co-m.s') && history.length === 1) log.replaceChildren();
    bubble('u', text); const out = bubble('a', 'Thinking…');
    const m0 = mode; const isPlan = m0 === 'plan';
    let tail = history.slice(isPlan ? -6 : -16); while (tail.length && tail[0].role !== 'user') tail = tail.slice(1);
    const sys = isPlan ? PLAN_SYSTEM() : COACH_SYSTEM(); const ctx = isPlan ? planContext() : coachContext();
    const msgs = tail.map(m => ({ role: m.role, content: m.content }));
    msgs[msgs.length - 1] = { role: 'user', content: 'Current state:\n' + ctx + '\n\nAthlete: ' + text };
    msgs[0] = { role: 'user', content: sys + '\n\n' + msgs[0].content };
    try {
      const res = await samp(msgs, { tools: isPlan ? planTools.filter(t => t.name !== 'queue_push' || window.Coros) : dataTools.filter(t => t.name !== 'coros_live' || window.Coros), cache: false, modelTier: isPlan ? 'quick' : 'complex', onText: ({ text: t }) => { out.textContent = t; log.scrollTop = log.scrollHeight; } });
      out.textContent = res.text || out.textContent; history.push({ role: 'assistant', content: out.textContent }); save();
      if (isPlan) pushBar(); else handoff(out.textContent);
    } catch (err) {
      out.textContent = err && err.code === 'rate_limited' ? 'Too many requests just now. Try again in a minute.' : err && (err.code === 'not_configured' || err.code === 'config') ? err.message : 'That did not go through: ' + ((err && err.message) || 'unknown error');
      history.pop(); save();
    } finally { busy = false; }
  });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
})();
