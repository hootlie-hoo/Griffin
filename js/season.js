// Season planner (Premium): a year-long, non-linear plan toward one goal race, checked against what you actually ran.
// The plan is data, not code: blocks (phases) of weeks with Q1 / Q2 / long sessions, a target VDOT curve, race checkpoints
// and one green-light benchmark per block. It lives in the user's own space at data/users/{uid}/season as one JSON
// string, written by Import, by the AI builder (your own key) or by the "use this VDOT" approval below.
//
// What Griffin works out from your data, each time it changes:
//  - VDOT now: latest all-out race (Settings > Races) and the run classifier's current estimate.
//  - Marathon-equivalent VDOT = plan-scale VDOT less a gap that narrows from gap.start (plan start) to gap.end (goal day).
//  - Goal VDOT from the goal time (Daniels), so the plan-scale VDOT needed is goal + gap.end, shown as a race time.
//  - Weekly and cumulative miles, planned vs actual.
//  - Green lights graded from your laps: reps rules (band, miles, pace window), M-run rules (miles at M, pace, HR rise
//    from the first two M laps to the last two) and race rules (time windows). Pass, borderline or reset.
//  - Ready checks before the taper: a scale race at or under a time within N weeks of the goal, one run with enough
//    M miles and flat HR, and enough weeks at the target mileage.
//  - Paces move only off a race: when a race says a higher VDOT than the paces in use, Griffin offers it and you approve.
//
// Access: GriffinConfig.features.season shows the tab. Using it needs the Premium entitlement, read from
// entitlements/{uid} ({ season: true } or { premium: true }), which only the server or the Firebase console can write
// (firestore.rules). GriffinConfig.premium.unlockAll unlocks it for testing; local mode (localhost) is unlocked.
(function () {
  const RF = window.RF || {}, h = RF.h, root = document.getElementById('season');
  if (!h || !root || !window.dash) return;
  const CFG = window.GriffinConfig || {};
  const esc = RF.esc, fp = RF.fp, hms = RF.hms, today = RF.today, addDays = RF.addDays, monday = RF.monday;

  // ---------- Daniels ----------
  const MI_M = 1609.344;
  const vo2 = v => -4.60 + 0.182258 * v + 0.000104 * v * v;
  const pctT = t => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
  const vdotOf = (m, min) => vo2(m / min) / pctT(min);
  const raceMin = (V, m) => { let lo = 3, hi = 900; for (let i = 0; i < 80; i++) { const x = (lo + hi) / 2; if (vdotOf(m, x) > V) lo = x; else hi = x; } return lo; };
  const velFor = x => { const a = 0.000104, b = 0.182258, c = -4.60 - x; return (-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a); };
  const mPace = V => raceMin(V, 42195) * 60 / (42195 / MI_M); // Daniels M: marathon race pace at this VDOT (same as Calendar > Paces)
  const paceAt = (V, p) => MI_M / velFor(V * p) * 60; // s per mile at a fraction of VO2max (same fractions as Calendar > Paces)
  const n1 = v => (Math.round(v * 10) / 10).toFixed(1);

  // ---------- dates ----------
  const T = s => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z');
  const D8 = 864e5;
  const fmt = s => { const d = new Date(T(s)); return d.getUTCDate() + '-' + d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }); };
  const mon3 = s => new Date(T(s)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });

  // ---------- plan ----------
  const KINDS = { hold: 'Hold / plateau', build: 'Build', sharp: 'Sharpen', reset: 'Reset / recover', mara: 'Marathon build', taper: 'Taper / race' };
  const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
  const str = v => v == null ? '' : String(v);
  // Checks and fills a plan from Import or the AI builder. Throws with a plain reason when it can't be used.
  function normalize(p) {
    if (typeof p === 'string') p = JSON.parse(p);
    if (!p || typeof p !== 'object') throw new Error('Not a plan.');
    const g = p.goal || {};
    if (!isDate(g.date)) throw new Error('The goal race needs a date (YYYY-MM-DD).');
    if (!(+g.dist_mi > 0) || !(+g.time_s > 0)) throw new Error('The goal race needs a distance in miles and a goal time in seconds.');
    if (!Array.isArray(p.blocks) || !p.blocks.length) throw new Error('The plan has no blocks.');
    const blocks = p.blocks.map((b, i) => {
      if (!isDate(b.start) || !isDate(b.end)) throw new Error('Block ' + (i + 1) + ' needs start and end dates.');
      const weeks = (Array.isArray(b.weeks) ? b.weeks : []).filter(w => isDate(w.mon)).map(w => ({ mon: monday(w.mon), q1: str(w.q1), q2: str(w.q2), long: str(w.long), mi: +w.mi > 0 ? +w.mi : null, mi_label: str(w.mi_label || (w.mi != null ? w.mi : '')), est: !!w.est, star: !!w.star }));
      const gl = b.gl || {};
      const rules = (Array.isArray(gl.rules) ? gl.rules : []).filter(r => r && ['reps', 'mrun', 'race'].includes(r.type));
      const pc = b.paces && typeof b.paces === 'object' ? b.paces : null;
      return { id: str(b.id || 'b' + i).replace(/[^\w-]/g, '') || 'b' + i, kind: KINDS[b.kind] ? b.kind : 'build', title: str(b.title || 'Block ' + (i + 1)), start: b.start, end: b.end,
        vdot_from: str(b.vdot_from), vdot_to: str(b.vdot_to), note: str(b.note), chips: (Array.isArray(b.chips) ? b.chips : []).map(str),
        cols: Array.isArray(b.cols) && b.cols.length === 3 ? b.cols.map(str) : null,
        paces: pc ? Object.fromEntries(['T', 'I', 'R', 'M'].filter(z => Array.isArray(pc[z])).map(z => [z, pc[z].slice(0, 2).map(str)])) : null,
        weeks, gl: { session: str(gl.session), pass: str(gl.pass), reset: str(gl.reset), rules }, src: str(b.src) };
    }).sort((a, b) => a.start < b.start ? -1 : 1);
    const curve = (Array.isArray(p.curve) ? p.curve : []).filter(x => Array.isArray(x) && isDate(x[0]) && +x[1] > 0).map(x => [x[0], +x[1]]).sort((a, b) => a[0] < b[0] ? -1 : 1);
    const races = (Array.isArray(p.races) ? p.races : []).filter(r => isDate(r.date)).map(r => ({ name: str(r.name), short: str(r.short || r.name), label: str(r.label || r.short || r.name), date: r.date, date_label: str(r.date_label || fmt(r.date)), target: str(r.target), pass: str(r.pass), reset: str(r.reset), dist_mi: +r.dist_mi || null, goal: r.date === g.date }));
    const gap = p.gap || {};
    const sc = p.scale || {};
    const rd = p.ready || {};
    return {
      v: 1, title: str(p.title || 'Season plan'), summary: str(p.summary),
      goal: { name: str(g.name || 'Goal race'), date: g.date, dist_mi: +g.dist_mi, time_s: +g.time_s, date_note: str(g.date_note) },
      start: isDate(p.start) ? p.start : blocks[0].start,
      scale: { name: str(sc.name || 'half'), dist_mi: +sc.dist_mi > 0 ? +sc.dist_mi : 13.1094 },
      gap: { start: isFinite(+gap.start) && gap.start !== '' ? +gap.start : 3, end: isFinite(+gap.end) && gap.end !== '' ? +gap.end : 3 },
      train_m: str(p.train_m),
      ready: { half_max_s: +rd.half_max_s || null, half_within_wk: +rd.half_within_wk || 8, mp_mi: +rd.mp_mi || null, drift_bpm: +rd.drift_bpm || 5, wk_mi: +rd.wk_mi || null, wk_n: +rd.wk_n || 8 },
      kinds: Object.assign({}, KINDS, p.kinds && typeof p.kinds === 'object' ? Object.fromEntries(Object.entries(p.kinds).filter(([k]) => KINDS[k]).map(([k, v]) => [k, str(v)])) : {}),
      curve, blocks, races,
      rules: (Array.isArray(p.rules) ? p.rules : []).map(str),
      ref: (Array.isArray(p.ref) ? p.ref : []).filter(t => t && Array.isArray(t.rows)).map(t => ({ title: str(t.title), head: (Array.isArray(t.head) ? t.head : []).map(str), rows: t.rows.map(r => (Array.isArray(r) ? r : []).map(str)), note: str(t.note) })),
      vnow: p.vnow && +p.vnow.v > 0 ? { v: +p.vnow.v, date: str(p.vnow.date), src: str(p.vnow.src) } : null,
      dismissed: str(p.dismissed),
      reeval: p.reeval && typeof p.reeval === 'object' ? Object.fromEntries(Object.entries(p.reeval).filter(([, d]) => d && typeof d === 'object').map(([k, d]) => [k, { choice: str(d.choice), date: str(d.date), v: +d.v > 0 ? +d.v : null, next: str(d.next) }])) : {}
    };
  }

  let parsedKey = null, parsed = null, parseErr = null;
  const planRow = () => { const S = dash.data('season'); return S.status === 'ok' ? (S.data[0] || null) : undefined; };
  function plan() {
    const r = planRow(); if (r === undefined) return undefined;
    const j = r && r.json; if (!j) { parsedKey = null; parsed = null; parseErr = null; return null; }
    if (j !== parsedKey) { parsedKey = j; try { parsed = normalize(j); parseErr = null; } catch (e) { parsed = null; parseErr = e.message; } }
    return parsed;
  }
  async function save(p) {
    try { const c = await dash.ctx(); if (!c) throw new Error('signed out'); await c.db.doc('data/users/' + c.uid + '/season').set({ json: p ? JSON.stringify(p) : '', at: Date.now() }); return true; }
    catch (e) { console.error(e); RF.toast('That wasn\'t saved. Check your connection and try again.'); return false; }
  }

  // ---------- entitlement ----------
  let ent = null, entFn = null;
  async function loadEnt() {
    if ((CFG.premium || {}).unlockAll) { ent = true; return; }
    if (entFn) { try { ent = !!(await entFn()); } catch (e) { ent = false; } return; }
    const c = await dash.ctx().catch(() => null);
    if (!c || !window.GriffinStore || !GriffinStore.cloud) { ent = true; return; } // local mode runs on localhost only (development)
    try { const d = await c.db.doc('entitlements/' + c.uid).get(); const x = d.exists ? d.data() : {}; ent = !!(x.season || x.premium); } catch (e) { console.error('entitlement', e); ent = false; }
  }
  // Without the entitlement the tab stays out of the nav unless GriffinConfig.premium.showLocked is on (for an upsell later).
  const navBtn = document.querySelector('.rf-main [data-top="season"]');
  const showNav = () => { window.dispatchEvent(new Event('griffin-season')); if (navBtn) navBtn.hidden = !(ent || (CFG.premium || {}).showLocked); if (!ent && !(CFG.premium || {}).showLocked && window.RF.top && RF.top() === 'season') RF.show('calendar'); };
  const recheck = () => loadEnt().then(() => { showNav(); draw(); });

  // ---------- evaluation ----------
  let evKey = -1, evOut = null;
  function evaluate(P) {
    const key = dash.version(); if (key === evKey && evOut && evOut.P === P) return evOut;
    const get = id => { const x = dash.data(id); return x.status === 'ok' && Array.isArray(x.data) ? x.data : []; };
    const races = get('races'), runs = get('runs'), reps = get('reps'), weekly = get('weekly');
    const td = today(), G = P.goal, t0 = T(P.start), t1 = T(G.date);
    const gapAt = d => { const f = Math.max(0, Math.min(1, (T(d) - t0) / Math.max(1, t1 - t0))); return P.gap.start + (P.gap.end - P.gap.start) * f; };
    const planV = d => { const c = P.curve; if (!c.length) return null; if (d <= c[0][0]) return c[0][1]; for (let i = 1; i < c.length; i++) if (d <= c[i][0]) { const [a, va] = c[i - 1], [b, vb] = c[i]; return va + (vb - va) * (T(d) - T(a)) / Math.max(1, T(b) - T(a)); } return c[c.length - 1][1]; };
    const scaleM = P.scale.dist_mi * MI_M;
    const goalV = vdotOf(G.dist_mi * MI_M, G.time_s / 60), needV = goalV + P.gap.end, needS = raceMin(needV, scaleM) * 60;
    const marks = races.filter(r => +r.fitness_marker === 1 && +r.vdot > 0).sort((a, b) => a.date < b.date ? -1 : 1);
    const raced = marks[marks.length - 1] || null;
    let est = null; for (let i = runs.length - 1; i >= 0; i--) if (+runs[i].vdot > 0) { est = runs[i]; break; }
    // weekly miles
    const wk = new Map(weekly.map(w => [w.week, +w.actual_mi || 0]));
    const weeks = []; P.blocks.forEach(b => b.weeks.forEach(w => weeks.push({ ...w, block: b })));
    const allMon = []; for (let t = T(monday(P.start)); t <= t1; t += 7 * D8) allMon.push(new Date(t).toISOString().slice(0, 10));
    const blockOf = d => P.blocks.find(b => d >= b.start && d <= b.end) || null;
    const wkRows = allMon.map(m => { const pw = weeks.find(w => w.mon === m); return { mon: m, block: blockOf(m) || (pw && pw.block), plan: pw ? pw.mi : null, est: pw ? pw.est : false, star: pw ? pw.star : false, actual: m <= td ? (wk.get(m) || 0) : null, past: addDays(m, 6) < td, cur: m <= td && td <= addDays(m, 6) }; });
    // classifier VDOT by week (last run of the week), within the plan window
    const vw = new Map(); runs.forEach(r => { if (+r.vdot > 0 && r.date >= monday(P.start) && r.date <= G.date) vw.set(monday(r.date), [r.date, +r.vdot]); });
    const vSeries = [...vw.values()].sort((a, b) => a[0] < b[0] ? -1 : 1);
    const raceDots = marks.filter(r => r.date >= monday(P.start) && r.date <= G.date).map(r => ({ date: r.date, v: +r.vdot, name: r.race, time: r.time }));
    // green lights
    const byRun = (xs) => { const m = new Map(); xs.forEach(x => { if (!m.has(x.run_id)) m.set(x.run_id, []); m.get(x.run_id).push(x); }); return [...m.entries()].map(([id, ls]) => { ls.sort((a, b) => (+a.rep_no || 0) - (+b.rep_no || 0)); const mi = ls.reduce((s, x) => s + (+x.dist_mi || 0), 0); const sec = ls.reduce((s, x) => s + (+x.pace_s || 0) * (+x.dist_mi || 0), 0); const hr = ls.filter(x => +x.hr > 0); const avg = a => a.length ? a.reduce((s, x) => s + +x.hr, 0) / a.length : null; const drift = hr.length >= 4 ? avg(hr.slice(-2)) - avg(hr.slice(0, 2)) : null; return { id, date: ls[0].date, mi, pace: mi > 0 ? sec / mi : null, drift, n: ls.length }; }); };
    const grade = (rule, win) => {
      const [a, z] = win; const due = a > td ? 'upcoming' : z >= td ? 'due' : 'missing';
      if (rule.type === 'race') {
        const d = rule.date || a; const lo = addDays(d, -3), hi = addDays(d, 3);
        const r = races.filter(x => x.date >= lo && x.date <= hi && (!rule.dist_mi || Math.abs(+x.distance_mi - rule.dist_mi) / rule.dist_mi < 0.08)).sort((x, y) => +x.time_s - +y.time_s)[0];
        if (!r) return { status: d > td ? 'upcoming' : addDays(d, 3) >= td ? 'due' : 'missing', date: d };
        const t = +r.time_s; const st = rule.pass_max && t <= rule.pass_max ? 'pass' : rule.reset_min && t > rule.reset_min ? 'reset' : rule.pass_max ? 'borderline' : 'done';
        return { status: st, date: r.date, ev: r.race + ' ' + hms(t), vdot: +r.vdot > 0 ? +r.vdot : null, vs: '' };
      }
      const band = rule.type === 'mrun' ? 'M' : rule.band;
      const cands = byRun(reps.filter(x => x.date >= a && x.date <= z && x.band === band));
      if (!cands.length) return { status: due };
      const best = cands.sort((x, y) => y.mi - x.mi)[0];
      // VDOT the session implies: T / I / R pace at Daniels' fractions of VO2max; M runs on the marathon scale.
      const FR = { T: 0.88, I: 0.975, R: 1.10 };
      const impl = band === 'M' ? { vdot: vdotOf(42195, best.pace * 26.2188 / 60), vs: 'marathon' } : FR[band] ? { vdot: vo2(MI_M / best.pace * 60) / FR[band], vs: '' } : { vdot: null, vs: '' };
      const ev = band + ' ' + best.mi.toFixed(1) + ' mi at ' + fp(best.pace) + '/mi' + (best.drift != null ? ', HR ' + (best.drift >= 0 ? '+' : '') + Math.round(best.drift) + ' bpm' : '') + ' (' + fmt(best.date) + ')';
      const slow = rule.reset_min && best.pace > rule.reset_min, drifted = rule.type === 'mrun' && rule.drift_bpm && best.drift != null && best.drift >= rule.drift_bpm;
      if (slow || drifted) return { status: 'reset', date: best.date, ev, ...impl };
      const short = rule.min_mi && best.mi < rule.min_mi * 0.9;
      if (short) return { status: 'partial', date: best.date, ev: ev + ', short of ' + rule.min_mi + ' mi', ...impl };
      if (rule.pass_max && best.pace <= rule.pass_max + 0.5 && (rule.type !== 'mrun' || best.drift == null || best.drift < rule.drift_bpm)) return { status: 'pass', date: best.date, ev: ev + (rule.type === 'mrun' && best.drift == null ? ', no HR' : ''), ...impl };
      return { status: 'borderline', date: best.date, ev, ...impl };
    };
    const RANK = { reset: 0, missing: 1, borderline: 2, partial: 3, due: 4, upcoming: 5, done: 6, pass: 7 };
    const gls = P.blocks.map(b => {
      const sw = b.weeks.find(w => w.star); const win = sw ? [sw.mon, addDays(sw.mon, 6)] : [addDays(b.end, -6), b.end];
      const res = b.gl.rules.map(r => ({ rule: r, ...grade(r, win) }));
      let status = res.length ? res.reduce((s, r) => RANK[r.status] < RANK[s] ? r.status : s, 'pass') : (win[0] > td ? 'upcoming' : 'manual');
      if (res.length && res.some(r => r.status === 'pass') && res.some(r => r.status === 'upcoming' || r.status === 'due')) status = 'due';
      return { block: b, win, res, status };
    });
    // ready checks
    const R = P.ready, readies = [];
    if (R.half_max_s) {
      const lo = addDays(G.date, -7 * R.half_within_wk); const sd = P.scale.dist_mi;
      const best = races.filter(x => x.date >= lo && x.date < G.date && Math.abs(+x.distance_mi - sd) / sd < 0.08).sort((a, b) => +a.time_s - +b.time_s)[0];
      readies.push({ label: P.scale.name.replace(/^./, c => c.toUpperCase()) + ' at or under ' + hms(R.half_max_s) + ' within ' + R.half_within_wk + ' wks of the race', ok: !!(best && +best.time_s <= R.half_max_s), ev: best ? best.race + ' ' + hms(+best.time_s) + ', ' + fmt(best.date) : 'Opens ' + fmt(lo) });
    }
    if (R.mp_mi) {
      const lo = addDays(G.date, -7 * 18);
      const cands = byRun(reps.filter(x => x.date >= lo && x.date < G.date && x.band === 'M')).sort((a, b) => b.mi - a.mi);
      const ok = cands.find(c => c.mi >= R.mp_mi * 0.95 && c.drift != null && c.drift < R.drift_bpm);
      const top = ok || cands[0];
      readies.push({ label: R.mp_mi + ' mi at M in one run, HR rise under ' + R.drift_bpm + ' bpm', ok: !!ok, ev: top ? top.mi.toFixed(1) + ' mi at ' + fp(top.pace) + (top.drift != null ? ', HR +' + Math.round(top.drift) : '') + ', ' + fmt(top.date) : 'No long M run yet' });
    }
    if (R.wk_mi) {
      const lo = addDays(G.date, -7 * 18); const n = wkRows.filter(w => w.mon >= lo && w.past && w.actual >= R.wk_mi).length;
      readies.push({ label: R.wk_n + '+ wks at ' + R.wk_mi + '+ mi', ok: n >= R.wk_n, ev: n + ' so far (counting from ' + fmt(lo) + ')' });
    }
    // paces in use and the race-based proposal
    const curB = blockOf(td) || (td < P.blocks[0].start ? P.blocks[0] : P.blocks[P.blocks.length - 1]);
    const numIn = s => { const m = String(s).match(/\d+(\.\d+)?/); return m ? +m[0] : null; };
    const inUse = P.vnow ? P.vnow.v : (numIn(curB.vdot_from) || planV(td));
    // Only a race from the last 6 weeks that you haven't acted on, compared with the paces in use on race day.
    const fresh = marks.filter(r => r.date >= addDays(td, -42) && r.date >= addDays(P.start, -42) && r.date > (P.vnow ? P.vnow.date : '') && r.date > P.dismissed);
    const lastR = fresh[fresh.length - 1];
    let proposal = null;
    if (lastR) {
      const rb = blockOf(lastR.date); const base = P.vnow ? P.vnow.v : ((rb && numIn(rb.vdot_from)) || planV(lastR.date));
      if (base && Math.abs(+lastR.vdot - base) >= 0.3) proposal = { v: Math.round(+lastR.vdot * 10) / 10, date: lastR.date, race: lastR.race, time: lastR.time, up: +lastR.vdot > base, base };
    }
    const lw = wkRows.find(w => w.mon === addDays(monday(td), -7));
    // The 8 weeks before the plan starts, for context on the miles chart.
    const hist = []; for (let i = 8; i >= 1; i--) { const m = addDays(monday(P.start), -7 * i); if (m <= td) hist.push({ mon: m, block: null, plan: null, est: false, star: false, actual: wk.get(m) || 0, past: addDays(m, 6) < td, cur: false, hist: true }); }
    // Block close-out: finished blocks get a summary (miles vs plan, weeks on plan, quality sessions, VDOT moved, green light).
    const QT = new Set(['T', 'I', 'R', 'M', 'Race']);
    const vAt = d => { let v = null; for (const r of runs) { if (r.date > d) break; if (+r.vdot > 0) v = +r.vdot; } return v; };
    const sums = new Map(P.blocks.map(b => {
      const rows = wkRows.filter(w => w.mon >= monday(b.start) && w.mon <= b.end);
      const state = b.end < td ? 'done' : b.start <= td ? 'now' : 'next';
      const past = rows.filter(w => w.actual != null && (w.past || state === 'done'));
      const pl = past.reduce((a, w) => a + (w.plan || 0), 0), ac = past.reduce((a, w) => a + (w.actual || 0), 0);
      const onPlan = past.filter(w => w.plan && w.actual >= w.plan * 0.9).length;
      const q = runs.filter(r => r.date >= b.start && r.date <= b.end && r.date <= td && QT.has(r.type)).length;
      const v0 = vAt(addDays(b.start, -1)), v1 = vAt(b.end < td ? b.end : td);
      const g = gls.find(x => x.block === b); const gs = g ? g.status : 'manual';
      const pct = pl ? ac / pl : null;
      const grade = state !== 'done' ? null : gs === 'reset' || gs === 'missing' || (pct != null && pct < 0.7) ? 'miss' : gs === 'pass' && (pct == null || pct >= 0.9) ? 'done' : 'part';
      const wkNo = state === 'now' ? rows.findIndex(w => w.cur) + 1 : null;
      return [b.id, { state, grade, weeks: rows.length, wkNo, pl, ac, pct, onPlan, nPast: past.length, q, v0, v1 }];
    }));
    // Re-evaluation flags: a missed or partial green light, or a block closed short, flags the next block.
    // Nothing changes until the user picks an option (stored in plan.reeval[blockId]).
    const reevals = [];
    P.blocks.forEach((b, i) => {
      const nb = P.blocks[i + 1]; if (!nb || nb.end < td) return;
      const g = gls.find(x => x.block === b), sm = sums.get(b.id);
      const glBad = g && (['reset', 'partial'].includes(g.status) || (g.status === 'missing' && g.win[1] < td));
      const miBad = sm.state === 'done' && sm.pct != null && sm.pct < 0.7;
      const glWeak = g && g.status === 'borderline' && g.win[1] < td;
      if (!glBad && !miBad && !glWeak) return;
      const why = [];
      if (g && g.status !== 'pass' && (glBad || glWeak)) why.push('Green light ' + (STATUS_T[g.status] || g.status).toLowerCase() + ': ' + (b.gl.session || 'benchmark') + (g.res.find(r => r.ev) ? ' (' + g.res.find(r => r.ev).ev + ')' : ''));
      if (miBad) why.push('Miles ' + Math.round(sm.ac) + ' of ' + Math.round(sm.pl) + ' planned (' + Math.round(sm.pct * 100) + '%)');
      const rv = g ? g.res.map(r => r.vdot).filter(v => v > 0) : [];
      const resV = rv.length ? Math.round(Math.min(...rv) * 10) / 10 : null;
      reevals.push({ block: b, next: nb, why, resV, decided: P.reeval[b.id] || null, sev: glBad || miBad ? 'bad' : 'warn' });
    });
    evKey = key; evOut = { reevals, P, td, gapAt, planV, goalV, needV, needS, raced, est, wkRows, hist, sums, vSeries, raceDots, gls, readies, curB, inUse, proposal, lw, blockOf };
    return evOut;
  }

  // ---------- view ----------
  let view = 'plan', openId = null;
  const C = k => 'var(--ss-' + k + ')';
  const STATUS_T = { pass: 'Pass', borderline: 'borderline', partial: 'partial', reset: 'reset', missing: 'not found' };
  const STATUS = { pass: ['Pass', 'go'], borderline: ['Borderline', 'warn'], partial: ['Partial', 'warn'], reset: ['Reset', 'bad'], missing: ['Not found', 'bad'], due: ['This week', 'due'], upcoming: ['Upcoming', 'mute'], manual: ['Check by feel', 'mute'], done: ['Done', 'go'] };
  const badge = s => { const [t, c] = STATUS[s] || [s, 'mute']; return h('span', { class: 'ss-badge ss-' + c, text: t }); };
  const sec = (title, ...kids) => h('section', { class: 'ss-band' }, h('div', { class: 'ss-wrap' }, title ? h('h2', { text: title }) : null, ...kids));
  const small = t => h('p', { class: 'ss-small', text: t });

  function tabs(P) {
    const items = [['plan', 'Plan'], ['blocks', 'Blocks & workouts']].concat(P && (P.ref.length || P.rules.length) ? [['reference', 'Reference']] : []).concat([['manage', 'Manage']]);
    return h('nav', { class: 'ss-tabs' }, h('div', { class: 'ss-wrap', role: 'tablist' }, items.map(([v, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(view === v), text: l, onclick: () => { view = v; openId = null; draw(); root.scrollIntoView({ block: 'start' }); } }))));
  }
  const openBlock = id => { view = 'blocks'; openId = id; draw(); const el = document.getElementById('ss-' + id); if (el) setTimeout(() => el.scrollIntoView({ block: 'start' }), 30); };

  function legend(P) {
    return h('div', { class: 'ss-legend' }, [...new Set(P.blocks.map(b => b.kind))].map(k => h('span', null, h('i', { style: 'background:' + C(k) }), P.kinds[k])),
      h('span', null, h('i', { class: 'ss-dot' }), 'Race'), h('span', null, h('i', { style: 'background:var(--ss-go)' }), 'Green light'));
  }

  function vdotChart(E, el) {
    const P = E.P, Wd = el.clientWidth || 700, Hh = 340, narrow = Wd < 520;
    const L = narrow ? 30 : 44, Rt = narrow ? 24 : 34, Tp = 34, Bm = narrow ? 24 : 30, iw = Wd - L - Rt, ih = Hh - Tp - Bm;
    const t0 = T(P.start), t1 = T(P.goal.date), span = Math.max(1, t1 - t0), nw = span / (7 * D8);
    const vals = P.curve.map(c => c[1]).concat([E.goalV, E.needV]);
    const lo = Math.floor(Math.min(...vals.map((v, i) => i < P.curve.length ? v - P.gap.start : v)) - 1), hi = Math.ceil(Math.max(...vals) + 1);
    const x = d => L + (T(d) - t0) / span * iw, y = v => Tp + (1 - (v - lo) / (hi - lo)) * ih;
    let g = '';
    P.blocks.forEach(b => { const a = Math.max(L, x(b.start)), e = Math.min(x(b.end) + iw / nw, L + iw); g += `<rect data-b="${esc(b.id)}" x="${a}" y="${Tp}" width="${Math.max(0, e - a)}" height="${ih}" fill="${C(b.kind)}" opacity=".35" style="cursor:pointer"><title>${esc(b.title)}</title></rect>`; });
    E.gls.forEach(gl => { const sw = gl.block.weeks.find(w => w.star); if (!sw) return; const cx = x(sw.mon) + iw / nw / 2; g += `<line x1="${cx}" x2="${cx}" y1="${Tp}" y2="${Tp + ih}" stroke="var(--ss-go)" stroke-width="1.6" stroke-dasharray="3 4" pointer-events="none"/>`; });
    const step = (hi - lo) > 12 ? 2 : 1;
    for (let v = Math.ceil(lo); v <= hi; v += (narrow ? 2 : step)) g += `<line x1="${L}" x2="${L + iw}" y1="${y(v)}" y2="${y(v)}" stroke="var(--ss-line)" pointer-events="none"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--ss-mute)">${v}</text>`;
    const goalLab = `<text x="${L + 6}" y="${y(E.goalV) + 15}" font-size="12" fill="var(--ss-red)" stroke="var(--ss-bg,#fff)" stroke-width="3" paint-order="stroke">goal (marathon scale) ${n1(E.goalV)}</text>`;
    g += `<line x1="${L}" x2="${L + iw}" y1="${y(E.goalV)}" y2="${y(E.goalV)}" stroke="var(--ss-red)" stroke-dasharray="4 4" pointer-events="none"/>`;
    if (P.curve.length) {
      g += `<polyline points="${P.curve.map(([d, v]) => `${x(d)},${y(v - E.gapAt(d))}`).join(' ')}" fill="none" stroke="var(--ss-mara)" stroke-width="2.5" stroke-linejoin="round" pointer-events="none"/>`;
      g += `<polyline points="${P.curve.map(([d, v]) => `${x(d)},${y(v)}`).join(' ')}" fill="none" stroke="var(--ss-ink)" stroke-width="2.5" stroke-linejoin="round" pointer-events="none"/>`;
    }
    const labsTop = [goalLab];
    if (E.td >= P.start && E.td <= P.goal.date) { const cx = x(E.td); g += `<line x1="${cx}" x2="${cx}" y1="${Tp}" y2="${Tp + ih}" stroke="var(--ss-ink)" stroke-width="1" opacity=".5" pointer-events="none"/><text x="${cx + 4}" y="${Tp + ih - 6}" font-size="11" fill="var(--ss-mute)">today</text>`; }
    if (!narrow && P.curve.length > 2) { const mid = P.curve[Math.floor(P.curve.length * 0.55)]; g += `<text x="${x(mid[0])}" y="${y(mid[1]) - 8}" font-size="12" fill="var(--ss-ink)" text-anchor="middle">${esc(P.scale.name)} VDOT</text><text x="${x(mid[0])}" y="${y(mid[1] - E.gapAt(mid[0])) + 16}" font-size="12" fill="var(--ss-mara)" text-anchor="middle">marathon-equivalent</text>`; }
    let lastLab = -1e9; const labs = P.races.filter(r => r.date >= P.start && r.date <= P.goal.date).sort((a, b) => a.goal ? 1 : b.goal ? -1 : 0);
    const gx = labs.find(r => r.goal); const minGap = narrow ? 30 : 44;
    labs.forEach(r => { const cx = x(r.date); const showLab = r.goal || (Math.abs(cx - lastLab) >= minGap && (!gx || x(gx.date) - cx >= minGap)); if (showLab && !r.goal) lastLab = cx; const v = r.goal ? E.planV(r.date) - E.gapAt(r.date) : E.planV(r.date); g += `<line x1="${cx}" x2="${cx}" y1="${Tp - 4}" y2="${Tp + ih}" stroke="var(--ss-red)" stroke-width="1" pointer-events="none"/>` + (v ? `<circle cx="${cx}" cy="${y(v)}" r="5" fill="var(--ss-red)" pointer-events="none"/>` : '') + (showLab ? `<text x="${cx}" y="${Tp - 10}" text-anchor="${r.goal ? 'end' : 'middle'}" font-size="12" font-weight="600" fill="var(--ss-red)">${esc(narrow ? r.short : r.label)}</text>` : ''); });
    g += labsTop.join('');
    ticks(t0, t1).forEach(d => { g += `<text x="${x(d)}" y="${Hh - 8}" text-anchor="middle" font-size="12" fill="var(--ss-mute)">${mon3(d)}${narrow ? '' : ' ' + d.slice(2, 4)}</text>`; });
    return `<svg viewBox="0 0 ${Wd} ${Hh}" width="100%" height="${Hh}" role="img" aria-label="Planned VDOT curve">${g}</svg>`;
  }
  const cumStart = P => { const y = +P.start.slice(0, 4); const j = (P.start.slice(5) === '01-01' ? y : y + 1) + '-01-01'; return j <= P.goal.date ? j : P.start; };

  // Your VDOT over time against the plan: training estimate (HR vs pace, weekly, js/vdot-model.js) and races. Kept off the
  // season chart so that one stays the plan alone.
  function youChart(E, el) {
    const P = E.P, Wd = el.clientWidth || 700, Hh = 280, narrow = Wd < 520;
    const L = narrow ? 30 : 44, Rt = narrow ? 14 : 24, Tp = 26, Bm = narrow ? 24 : 30, iw = Wd - L - Rt, ih = Hh - Tp - Bm;
    const t0 = T(addDays(P.start, -56)), t1 = T(P.goal.date), x = d => L + (T(d) - t0) / (t1 - t0) * iw;
    const M = window.GriffinVdot ? GriffinVdot.series().pts.filter(p => T(p.date) >= t0) : [];
    const R = E.raceDots.filter(r => T(r.date) >= t0);
    const vals = P.curve.map(c => c[1]).concat(M.map(p => p.v), R.map(r => r.v));
    const lo = Math.floor(Math.min(...vals) - 0.5), hi = Math.ceil(Math.max(...vals) + 0.5), y = v => Tp + (1 - (v - lo) / Math.max(1, hi - lo)) * ih;
    let g = '';
    for (let v = lo; v <= hi; v += (hi - lo > 8 ? 2 : 1)) g += `<line x1="${L}" x2="${L + iw}" y1="${y(v)}" y2="${y(v)}" stroke="var(--ss-line)"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="var(--ss-mute)">${v}</text>`;
    const ps = x(P.start); g += `<rect x="${L}" y="${Tp}" width="${ps - L}" height="${ih}" fill="var(--ss-card)" opacity=".7"/><text x="${ps - 4}" y="${Tp + 12}" text-anchor="end" font-size="11" fill="var(--ss-mute)">before plan</text>`;
    if (P.curve.length) g += `<polyline points="${P.curve.map(([d, v]) => `${x(d)},${y(v)}`).join(' ')}" fill="none" stroke="var(--ss-ink)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>`;
    if (M.length > 1) g += `<polyline points="${M.map(p => `${x(p.date)},${y(p.v)}`).join(' ')}" fill="none" stroke="var(--ss-act)" stroke-width="2.5" stroke-linejoin="round"/>`;
    M.forEach(p => { g += `<circle cx="${x(p.date)}" cy="${y(p.v)}" r="2.5" fill="var(--ss-act)"><title>Week to ${fmt(p.date)}: training estimate ${n1(p.v)}</title></circle>`; });
    R.forEach(r => { const e = window.GriffinVdot ? GriffinVdot.at(M, r.date) : null; g += `<rect x="${x(r.date) - 6}" y="${y(r.v) - 6}" width="12" height="12" transform="rotate(45 ${x(r.date)} ${y(r.v)})" fill="var(--ss-bg)" stroke="var(--ss-act)" stroke-width="2"><title>${esc(r.name)} ${esc(r.time || '')}: VDOT ${n1(r.v)}${e != null ? ' (training said ' + n1(e) + ', ' + (r.v - e >= 0 ? '+' : '') + n1(r.v - e) + ')' : ''}</title></rect>`; });
    if (E.td >= P.start && E.td <= P.goal.date) { const cx = x(E.td); g += `<line x1="${cx}" x2="${cx}" y1="${Tp}" y2="${Tp + ih}" stroke="var(--ss-ink)" opacity=".5"/><text x="${cx + 4}" y="${Tp + ih - 6}" font-size="11" fill="var(--ss-mute)">today</text>`; }
    const last = M[M.length - 1];
    if (last) g += `<text x="${x(last.date) + 6}" y="${y(last.v) + 4}" font-size="12" font-weight="600" fill="var(--ss-act)" stroke="var(--ss-bg)" stroke-width="3" paint-order="stroke">${n1(last.v)}</text>`;
    g += `<text x="${L}" y="${Tp - 10}" font-size="12" fill="var(--ss-mute)"><tspan fill="var(--ss-act)" font-weight="600">━ training estimate</tspan>   <tspan fill="var(--ss-act)">◇ races</tspan>   <tspan fill="var(--ss-ink)">┅ plan (${esc(P.scale.name)} VDOT)</tspan></text>`;
    ticks(t0, t1).forEach(d => { g += `<text x="${x(d)}" y="${Hh - 8}" text-anchor="middle" font-size="12" fill="var(--ss-mute)">${mon3(d)}${narrow ? '' : ' ' + d.slice(2, 4)}</text>`; });
    const diffs = R.map(r => { const e = window.GriffinVdot ? GriffinVdot.at(M, r.date) : null; return e == null ? null : r.v - e; }).filter(v => v != null);
    return { svg: `<svg viewBox="0 0 ${Wd} ${Hh}" width="100%" height="${Hh}" role="img" aria-label="Your training VDOT estimate and races against the plan">${g}</svg>`, last, diffs, n: M.length };
  }
  const ticks = (t0, t1) => { const out = []; const d = new Date(t0); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); while (d.getTime() < t1) { if (d.getUTCMonth() % 3 === 0) out.push(d.toISOString().slice(0, 10)); d.setUTCMonth(d.getUTCMonth() + 1); } return out; };

  function milesChart(E, el) {
    const P = E.P, Wd = el.clientWidth || 700, Hh = 280, narrow = Wd < 520;
    const L = narrow ? 30 : 44, Rt = narrow ? 44 : 56, Tp = 22, Bm = narrow ? 24 : 30, iw = Wd - L - Rt, ih = Hh - Tp - Bm;
    const rows = E.hist.concat(E.wkRows), t0 = T(rows[0].mon), t1 = T(P.goal.date) + 7 * D8, wk = iw / Math.max(1, rows.length), bw = Math.max(2, wk * 0.38);
    const x = d => L + (T(d) - t0) / (t1 - t0) * iw;
    const top = Math.max(20, ...rows.map(r => Math.max(r.plan || 0, r.actual || 0))); const ymax = Math.ceil(top / 20) * 20;
    // Cumulative miles run from 1 January (the first one inside the plan), else from the plan start. The week holding
    // 1 January counts its plan pro rata and its actual from the daily log, so both lines start at 0 on the 1st.
    const cs = cumStart(P), dly = (() => { const x = dash.data('daily'); return x.status === 'ok' ? x.data : []; })();
    const prow = E.wkRows.filter(r => addDays(r.mon, 6) >= cs); let pc = 0, ac = 0;
    const share = r => r.mon >= cs ? 1 : (7 - Math.round((T(cs) - T(r.mon)) / D8)) / 7;
    const pcum = prow.map(r => [r.mon, pc += (r.plan || 0) * share(r)]);
    const runSince = (a, z) => dly.reduce((t, d) => d.date >= a && d.date <= z ? t + (+d.miles || 0) : t, 0);
    const acum = prow.filter(r => r.actual != null).map(r => [r.mon, ac += r.mon >= cs ? r.actual : runSince(cs, addDays(r.mon, 6))]);
    const cmax = Math.max(500, Math.ceil(Math.max(pc, ac) / 500) * 500);
    const yw = m => Tp + ih - m / ymax * ih, yc = c => Tp + ih - c / cmax * ih;
    let g = '';
    for (let m = 0; m <= ymax; m += 20) g += `<line x1="${L}" x2="${L + iw}" y1="${yw(m)}" y2="${yw(m)}" stroke="var(--ss-line)"/><text x="${L - 6}" y="${yw(m) + 4}" text-anchor="end" font-size="12" fill="var(--ss-mute)">${m}</text>`;
    for (let c = 0; c <= cmax; c += (narrow && cmax > 1500) ? 1000 : 500) g += `<text x="${L + iw + 6}" y="${yc(c) + 4}" font-size="12" fill="var(--ss-mute)">${c.toLocaleString('en-US')}</text>`;
    g += `<text x="${L - 6}" y="${Tp - 8}" text-anchor="end" font-size="11" fill="var(--ss-mute)">mi/wk</text><text x="${L + iw + 6}" y="${Tp - 8}" font-size="11" fill="var(--ss-mute)">total</text>`;
    rows.forEach(r => { if (r.star) g += `<rect x="${x(r.mon)}" y="${Tp}" width="${wk}" height="${ih}" fill="var(--ss-go)" opacity=".14"><title>${fmt(r.mon)}: green-light week</title></rect>`; });
    if (E.hist.length) { const hx = x(E.wkRows[0].mon); g += `<rect x="${L}" y="${Tp}" width="${hx - L}" height="${ih}" fill="var(--ss-card)" opacity=".7"/><line x1="${hx}" x2="${hx}" y1="${Tp}" y2="${Tp + ih}" stroke="var(--ss-mute)" stroke-dasharray="2 3"/><text x="${hx - 4}" y="${Tp + 12}" text-anchor="end" font-size="11" fill="var(--ss-mute)">before plan</text>`; }
    rows.forEach(r => { const cx = x(r.mon) + wk / 2; if (r.plan) g += `<rect x="${cx - bw}" y="${yw(r.plan)}" width="${bw}" height="${Tp + ih - yw(r.plan)}" fill="${r.star ? 'var(--ss-go)' : 'var(--ss-ink)'}" opacity="${r.star ? .55 : r.est ? .13 : .26}"><title>${fmt(r.mon)}: plan ${r.plan} mi${r.est ? ' (estimate)' : ''}${r.star ? ', green-light week' : ''}</title></rect>`; if (r.actual != null) g += `<rect x="${cx}" y="${yw(r.actual)}" width="${bw}" height="${Tp + ih - yw(r.actual)}" fill="var(--ss-act)"><title>${fmt(r.mon)}: ran ${r.actual.toFixed(1)} mi</title></rect>`; });
    const x0 = x(cs) ; g += `<line x1="${x0}" x2="${x0}" y1="${Tp}" y2="${Tp + ih}" stroke="var(--ss-mute)" stroke-dasharray="1 3"/><text x="${x0 + 4}" y="${Tp + 12}" font-size="11" fill="var(--ss-mute)">total from ${fmt(cs)}</text>`;
    g += `<polyline points="${x0},${yc(0)} ${pcum.map(([d, c]) => `${x(d) + wk},${yc(c)}`).join(' ')}" fill="none" stroke="var(--ss-ink)" stroke-width="2" stroke-dasharray="5 4" stroke-linejoin="round"/>`;
    if (acum.length) { g += `<polyline points="${x0},${yc(0)} ${acum.map(([d, c]) => `${x(d) + wk},${yc(c)}`).join(' ')}" fill="none" stroke="var(--ss-act)" stroke-width="2.5" stroke-linejoin="round"/>`; const l = acum[acum.length - 1]; g += `<circle cx="${x(l[0]) + wk}" cy="${yc(l[1])}" r="4" fill="var(--ss-act)"/><text x="${x(l[0]) + wk + 6}" y="${yc(l[1]) - 8}" font-size="12" font-weight="600" fill="var(--ss-act)">${Math.round(l[1]).toLocaleString('en-US')} mi</text>`; }
    const lp = pcum[pcum.length - 1]; g += `<text x="${x(lp[0]) + wk - 6}" y="${yc(lp[1]) - 8}" text-anchor="end" font-size="12" font-weight="600" fill="var(--ss-ink)">~${(Math.round(lp[1] / 10) * 10).toLocaleString('en-US')} mi plan</text>`;
    ticks(t0, t1).forEach(d => { g += `<text x="${x(d)}" y="${Hh - 8}" text-anchor="middle" font-size="12" fill="var(--ss-mute)">${mon3(d)}${narrow ? '' : ' ' + d.slice(2, 4)}</text>`; });
    return { svg: `<svg viewBox="0 0 ${Wd} ${Hh}" width="100%" height="${Hh}" role="img" aria-label="Planned and actual weekly and cumulative miles">${g}</svg>`, plan: pc, actual: ac, peak: Math.max(...rows.map(r => r.plan || 0)) };
  }

  const svgBox = (cls, make) => { const box = h('div', { class: 'ss-fig ' + cls }); requestAnimationFrame(() => { const out = make(box); box.innerHTML = typeof out === 'string' ? out : out.svg; }); box.addEventListener('click', e => { const r = e.target.closest('[data-b]'); if (r) openBlock(r.dataset.b); }); return box; };

  function planView(E) {
    const P = E.P, G = P.goal, out = [];
    const wksLeft = Math.max(0, Math.ceil((T(G.date) - T(E.td)) / (7 * D8)));
    const gp = G.time_s / G.dist_mi;
    out.push(sec(null, todayView(E), proposalCard(E), ...reevalCards(E)));
    out.push(sec('Season', small(G.name + ', ' + fmt(G.date) + (G.date_note ? ' (' + G.date_note + ')' : '') + ', ' + wksLeft + ' wks out. Goal pace ' + fp(gp) + '/mi; the ' + P.scale.name + ' that says goal is ' + hms(E.needS) + ' (VDOT ' + n1(E.needV) + '). Today: ' + (E.raced ? n1(+E.raced.vdot) + ' raced' : '—') + (E.est ? ', ' + n1(+E.est.vdot) + ' estimated' : '') + '.'),
      legend(P), svgBox('ss-fig-v', box => vdotChart(E, box)),
      small('Solid line: planned ' + P.scale.name + ' VDOT. Teal: marathon-equivalent (' + P.scale.name + ' VDOT less a gap of ' + P.gap.start + ' narrowing to ' + P.gap.end + ' by race day). Dashed red: goal on the marathon scale. Dotted red: your current estimated VDOT (from races and HR). Diamonds: your races. Tap a band to open that block.'),
      h('h2', { class: 'ss-h2s', text: 'Weekly and cumulative miles' }),
      (() => { let info = h('span'); const box = svgBox('ss-fig-m', b => { const r = milesChart(E, b); info.textContent = 'Plan ~' + (Math.round(r.plan / 10) * 10).toLocaleString('en-US') + ' mi, peak week ~' + r.peak + ' mi. Run so far ' + Math.round(r.actual).toLocaleString('en-US') + ' mi.'; return r; }); return h('div', null, box, h('p', { class: 'ss-small' }, 'Grey bars: planned miles (lighter = estimate); green: green-light weeks. Red bars: what you ran, including the 8 weeks before the plan. Dashed line: planned running total from 1 January; solid: yours. ', info)); })(),
      h('h2', { class: 'ss-h2s', text: 'Your VDOT' }),
      (() => { const info = h('span'); const box = svgBox('ss-fig-y', b => { const r = youChart(E, b); const m = r.diffs.length ? r.diffs.slice(-3).reduce((a, v) => a + v, 0) / Math.min(3, r.diffs.length) : null; info.textContent = !r.n ? 'Not enough heart-rate data yet: the estimate needs 6 weeks of runs with HR, including some quality work, and a max HR (Settings, or found from your activities).' : 'Training says ' + n1(r.last.v) + ' (week to ' + fmt(r.last.date) + ').' + (m != null ? (r.diffs.length > 1 ? ' Your last ' + Math.min(3, r.diffs.length) + ' races came in ' : ' Your last race came in ') + (m >= 0 ? '+' : '') + n1(m) + ' against it' + (Math.abs(m) < 0.5 ? ': racing matches training.' : m > 0 ? ': you race above what training shows.' : ': racing below what training shows.') : ''); return r; }); return h('div', null, box, h('p', { class: 'ss-small' }, 'Training estimate: each week, heart rate against pace over the last 6 weeks (easy runs and work reps of 3+ min), extrapolated to your max HR to give vVO2max and VDOT. It uses no races, so races can be checked against it. Paces still move only off a race or time trial. ', info)); })()));
    out.push(h('section', { class: 'ss-band ss-card-bg' }, h('div', { class: 'ss-wrap' }, h('h2', { text: 'Week by week' }), small('Each tile is a training week, labelled with its Monday and showing miles run / planned. Red outline: race week. Green square: green-light week. Ringed: this week.'), calendar(E))));
    out.push(sec('Green lights', glTable(E), small('Benchmark and target VDOT come from the plan. Your result is graded from your laps (run classifier bands) and races. Result VDOT is what that result implies: race VDOT for races, and for sessions the VDOT whose T, I or R pace matches yours (M runs on the marathon scale). Hand-typed or GPS-short laps can misread, so treat a borderline grade as a prompt to look, not a verdict.')));
    if (E.readies.length) out.push(sec('Ready before the taper', h('div', { class: 'ss-now' }, E.readies.map(r => h('div', { class: r.ok ? 'ok' : '' }, h('b', { text: (r.ok ? '✓ ' : '○ ') + r.label }), h('p', { text: r.ev }))))));
    out.push(sec('Race checkpoints', raceTable(E), small('Results come from Settings > Races. Dates marked TBC need confirming before you register.')));
    return out;
  }

  // Day-to-day lead: paces to run now, this week's days, and what's next. The far goal sits lower down.
  function todayView(E) {
    const P = E.P, td = E.td, mon = monday(td), sun = addDays(mon, 6);
    const get = id => { const x = dash.data(id); return x.status === 'ok' ? x.data : []; };
    const runs = get('runs').filter(r => r.date >= mon && r.date <= sun), plans = get('plan').filter(p => p.date >= mon && p.date <= sun && !p._del && (p.kind || 'run') !== 'lift');
    const wr = E.wkRows.find(w => w.mon === mon), sm = E.sums.get(E.curB.id);
    let pw = null; for (const b of P.blocks) { const w = b.weeks.find(x => x.mon === mon); if (w) { pw = w; break; } }
    const done = runs.reduce((a, r) => a + (+r.miles || 0), 0);
    const ZC = { E: 'e', M: 'm', T: 't', I: 'i', R: 'r', Race: 'race' };
    const days = [0, 1, 2, 3, 4, 5, 6].map(i => {
      const d = addDays(mon, i), rs = runs.filter(r => r.date === d), ps = plans.filter(p => p.date === d);
      const items = rs.length ? rs.map(r => h('span', { class: 'ss-dw done z-' + (ZC[r.type] || 'e'), text: (r.type || 'E') + ' ' + n1(+r.miles || 0) }))
        : ps.map(p => h('span', { class: 'ss-dw plan', title: p.title || '', text: (p.title || (p.kind === 'race' ? 'Race' : 'Run')) + (+p.planned_mi ? ' · ' + n1(+p.planned_mi) : '') }));
      return h('div', { class: 'ss-day' + (d === td ? ' today' : '') + (d < td ? ' past' : '') }, h('i', { text: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i] + ' ' + new Date(T(d)).getUTCDate() }), items.length ? items : h('span', { class: 'ss-dw none', text: d < td ? 'Rest' : '—' }));
    });
    const noCal = !plans.some(p => p.date >= td);
    const addBtn = noCal && pw && window.GriffinSeasonImport ? h('button', { type: 'button', class: 'ss-btn', text: 'Add this week to Calendar', onclick: () => { RF.show('calendar'); setTimeout(() => GriffinSeasonImport.open(), 50); } }) : null;
    // what's next
    const nextQ = get('plan').filter(p => p.date >= td && !p._del && (p.kind || 'run') === 'run' && /"zone":"[MTIR]"/.test(String(p.steps || ''))).sort((a, b) => a.date < b.date ? -1 : 1)[0];
    const nextGl = E.gls.find(g => g.win[1] >= td && ['upcoming', 'due', 'manual'].includes(g.status));
    const nextRace = (P.races || []).filter(r => r.date >= td).sort((a, b) => a.date < b.date ? -1 : 1)[0];
    const dAway = d => { const n = Math.round((T(d) - T(td)) / D8); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; };
    const card = (k, b, p) => h('div', null, h('span', { class: 'k', text: k }), h('b', { text: b }), p ? h('p', { text: p }) : null);
    const next = h('div', { class: 'ss-next' },
      card('This week', n1(done) + (wr && wr.plan ? ' of ' + wr.plan : '') + ' mi', E.curB.title + (sm && sm.wkNo ? ', week ' + sm.wkNo + ' of ' + sm.weeks : '') + (pw ? '. Plan: ' + [pw.q1, pw.q2, pw.long].filter(Boolean).map(t => t.replace(/★/g, '').trim()).join(' · ') : '')),
      nextQ ? card('Next quality', nextQ.title || 'Workout', fmtDay(nextQ.date) + ', ' + dAway(nextQ.date) + (+nextQ.planned_mi ? ' · ' + n1(+nextQ.planned_mi) + ' mi' : '')) : pw && pw.q1 ? card('Next quality', pw.q1.replace(/★/g, '').trim(), 'This week, from the plan') : null,
      nextGl ? card('Next green light', nextGl.block.gl.session || 'Benchmark', 'Week of ' + fmt(nextGl.win[0]) + ' (' + dAway(nextGl.win[0]) + '). Pass: ' + (nextGl.block.gl.pass || '—')) : null,
      nextRace ? card('Next race', nextRace.name || nextRace.short, fmt(nextRace.date) + ', ' + dAway(nextRace.date) + (nextRace.target ? '. Target ' + nextRace.target : '')) : null);
    return h('div', { class: 'ss-today' }, h('h2', { text: 'Paces in use' }), paceTiles(E), h('h2', { text: 'This week' }), h('div', { class: 'ss-week' }, days), addBtn, next);
  }
  const fmtDay = d => new Date(T(d)).toLocaleString('en-US', { weekday: 'short', timeZone: 'UTC' }) + ' ' + fmt(d);

  function proposalCard(E) {
    const pr = E.proposal; if (!pr) return null;
    const P = E.P;
    const apply = async () => { const np = { ...P, vnow: { v: pr.v, date: pr.date, src: pr.race } }; if (await save(np)) RF.toast('Paces now use VDOT ' + n1(pr.v) + '.'); };
    const dismiss = async () => { await save({ ...P, dismissed: pr.date }); };
    return h('div', { class: 'ss-prop' }, h('b', { text: pr.up ? 'Your race says your paces can move up' : 'Your race came in under the paces you are using' }),
      h('p', { text: pr.race + ' on ' + fmt(pr.date) + (pr.time ? ' (' + pr.time + ')' : '') + ' is worth VDOT ' + n1(pr.v) + '. Paces in use then: ' + n1(pr.base) + '. Paces move only off a race or time trial, so this is the moment to decide.' + (pr.up ? '' : ' The block\'s reset rule: ' + (E.curB.gl.reset || 'hold paces.')) }),
      h('div', { class: 'ss-row' }, h('button', { type: 'button', class: 'ss-btn primary', text: 'Use VDOT ' + n1(pr.v), onclick: apply }), h('button', { type: 'button', class: 'ss-btn', text: 'Keep the plan', onclick: dismiss })));
  }

  function reevalCards(E, only) {
    const P = E.P, list = E.reevals.filter(r => !r.decided && (!only || r.next === only));
    return list.map(r => {
      const nb = r.next;
      const nums = t => (String(t || '').match(/(?<![:\d.])\d{2}(\.\d+)?(?![:\d])/g) || []).map(Number).filter(x => x >= 30 && x <= 85);
      const from = Math.max(0, ...nums(nb.vdot_from), ...nums(nb.vdot_to)) || null, V = E.inUse;
      const rsV = nums(r.block.gl.reset).pop() || null;
      const rec = (choice, extra, msg) => async () => { const re = { ...P.reeval, [r.block.id]: { choice, date: E.td, next: nb.id, v: extra && extra.v || null } }; const np = { ...P, reeval: re, ...(extra && extra.vnow ? { vnow: extra.vnow } : {}) }; if (await save(np)) RF.toast(msg); };
      const opts = [];
      if (rsV && V && Math.abs(rsV - V) >= 0.1) opts.push(h('button', { type: 'button', class: 'ss-btn primary', text: 'Apply the reset rule: VDOT ' + n1(rsV), onclick: rec('reset', { v: rsV, vnow: { v: rsV, date: E.td, src: 'reset rule, ' + r.block.title } }, 'Paces now use VDOT ' + n1(rsV) + '.') }));
      if (V && from && from > V + 0.05) opts.push(h('button', { type: 'button', class: 'ss-btn' + (opts.length ? '' : ' primary'), text: 'Hold paces at VDOT ' + n1(V), title: 'Skip the planned step up (to ' + n1(from) + ') in ' + nb.title, onclick: rec('hold', { v: V, vnow: { v: V, date: E.td, src: 'held after ' + r.block.title } }, 'Paces held at VDOT ' + n1(V) + '.') }));
      if (r.resV && V && r.resV < V - 0.2) opts.push(h('button', { type: 'button', class: 'ss-btn' + (opts.length ? '' : ' primary'), text: 'Set paces to VDOT ' + n1(r.resV) + ' (what the session showed)', onclick: rec('drop', { v: r.resV, vnow: { v: r.resV, date: E.td, src: 'green light, ' + r.block.title } }, 'Paces now use VDOT ' + n1(r.resV) + '.') }));
      if (r.block.gl.session) opts.push(h('button', { type: 'button', class: 'ss-btn', text: 'Repeat the benchmark in week 1', onclick: rec('repeat', null, 'Benchmark repeat added to ' + nb.title + ', week 1.') }));
      opts.push(h('button', { type: 'button', class: 'ss-btn', text: 'Keep the plan', onclick: rec('keep', null, 'Plan kept as written.') }));
      return h('div', { class: 'ss-prop ss-re ss-' + r.sev }, h('b', { text: 'Re-evaluate ' + nb.title + (nb.start > E.td ? ' before it starts' : ' (started ' + fmt(nb.start) + ')') }),
        h('p', { text: r.why.join('. ') + '. ' + nb.title + ' is planned at VDOT ' + (nb.vdot_from || '—') + ' → ' + (nb.vdot_to || '—') + '; paces in use: ' + (V ? n1(V) : '—') + '.' + (r.block.gl.reset ? ' The plan\'s reset rule: ' + r.block.gl.reset : '') }),
        h('div', { class: 'ss-row' }, opts), h('p', { class: 'ss-small', text: 'Nothing changes until you choose. You can undo a choice under Manage.' }));
    });
  }

  function reevalNote(E, b) {
    const r = E.reevals.find(x => x.next === b && x.decided); if (!r) return null;
    const d = r.decided, T_ = { hold: 'Paces held at VDOT ' + n1(d.v) + ' (planned step skipped)', drop: 'Paces set to VDOT ' + n1(d.v) + ' after the green light', reset: 'Reset rule applied, paces at VDOT ' + n1(d.v), repeat: 'Week 1: repeat ' + (r.block.gl.session || 'the benchmark') + ' before moving on', keep: 'Plan kept as written' }[d.choice] || d.choice;
    return h('div', { class: 'ss-re-note', text: 'Re-evaluated ' + fmt(d.date) + ' after ' + r.block.title + ': ' + T_ + '.' });
  }

  function calendar(E) {
    const byM = new Map(); E.wkRows.forEach(w => { const k = w.mon.slice(0, 7); if (!byM.has(k)) byM.set(k, []); byM.get(k).push(w); });
    return h('div', { class: 'ss-cal' }, [...byM.entries()].map(([k, ws]) => h('div', { class: 'ss-mrow' }, h('b', { text: mon3(k + '-01') + ' ' + k.slice(2, 4) }), h('div', { class: 'ss-wks' }, ws.map(w => {
      const race = E.P.races.find(r => r.date >= w.mon && r.date <= addDays(w.mon, 6));
      const b = w.block; const lab = race ? race.short : b ? b.title.split(' (')[0].split(',')[0] : '';
      const mi = w.actual != null ? Math.round(w.actual) + (w.plan ? ' / ' + w.plan : '') : (w.plan ? w.plan + ' mi' : '');
      const cls = 'ss-wk' + (race ? ' race' : '') + (w.star ? ' gl' : '') + (w.cur ? ' cur' : '') + (w.past && w.plan && w.actual < w.plan * 0.75 ? ' low' : '');
      return h('button', { type: 'button', class: cls, style: 'background:' + (b ? C(b.kind) : 'var(--ss-card)'), 'aria-label': fmt(w.mon) + (b ? ', ' + b.title : '') + (mi ? ', ' + mi : ''), onclick: () => b && openBlock(b.id) }, fmt(w.mon), h('small', { text: lab }), h('small', { class: 'mi', text: mi }));
    })))));
  }

  function glTable(E) {
    const vTxt = g => g.res.filter(r => r.vdot).map(r => n1(r.vdot) + (r.vs ? ' ' + r.vs : '')).join(' · ');
    const cols = ['Block', 'Session and benchmark', 'Target VDOT', 'Your result', 'Success'];
    return h('div', { class: 'ss-scroll' }, h('table', { class: 'ss-table ss-stack ss-glt' }, h('thead', null, h('tr', null, cols.map(t => h('th', { text: t })))),
      h('tbody', null, E.gls.map(g => { const rv = vTxt(g); return h('tr', null,
        h('td', { 'data-l': 'Block' }, h('button', { type: 'button', class: 'ss-link', text: g.block.title, onclick: () => openBlock(g.block.id) }), h('small', { class: 'ss-sub', text: 'Week of ' + fmt(g.win[0]) })),
        h('td', { 'data-l': 'Benchmark' }, h('b', { text: g.block.gl.session || '' }), h('small', { class: 'ss-sub', text: g.block.gl.pass || '' })),
        h('td', { 'data-l': 'Target VDOT', class: 'n', text: g.block.vdot_to == null ? '' : String(g.block.vdot_to) }),
        h('td', { 'data-l': 'Your result' }, h('span', { text: g.res.map(r => r.ev).filter(Boolean).join(' · ') || '' }), rv ? h('small', { class: 'ss-sub', text: 'VDOT ' + rv }) : null),
        h('td', { 'data-l': 'Success' }, badge(g.status))); }))));
  }

  function raceTable(E) {
    const get = id => { const x = dash.data(id); return x.status === 'ok' ? x.data : []; };
    const races = get('races');
    return h('table', { class: 'ss-table ss-stack' }, h('thead', null, h('tr', null, ['Race', 'Date', 'Target', 'Green light', 'Reset signal', 'Result'].map(t => h('th', { text: t })))),
      h('tbody', null, E.P.races.map(r => { const res = races.filter(x => Math.abs(T(x.date) - T(r.date)) <= 3 * D8 && (!r.dist_mi || Math.abs(+x.distance_mi - r.dist_mi) / r.dist_mi < 0.08))[0]; return h('tr', null, h('td', { 'data-l': 'Race' }, h('span', { class: 'ss-dotr' }), r.name), h('td', { 'data-l': 'Date', text: r.date_label }), h('td', { 'data-l': 'Target', class: 'n', text: r.target }), h('td', { 'data-l': 'Green light', text: r.pass }), h('td', { 'data-l': 'Reset signal', text: r.reset }), h('td', { 'data-l': 'Result', class: 'n', text: res ? res.time + (+res.vdot > 0 ? ' · ' + n1(+res.vdot) : '') : '' })); })));
  }

  function paceTiles(E) {
    const V = E.inUse; if (!V) return small('No VDOT yet. Add a race in Settings > Races.');
    const P = E.P, T_ = paceAt(V, 0.88), I_ = paceAt(V, 0.975), R_ = paceAt(V, 1.10), H_ = raceMin(V, P.scale.dist_mi * MI_M) * 60 / P.scale.dist_mi;
    const tile = (k, v, s) => h('div', { class: 'ss-kpi' }, h('b', { text: v }), h('span', { text: k + (s ? ' · ' + s : '') }));
    return h('div', null, h('div', { class: 'ss-kpis' }, tile('VDOT in use', n1(V), P.vnow ? 'from ' + P.vnow.src + ', ' + fmt(P.vnow.date) : 'from the block plan'),
      tile('E', fp(paceAt(V, 0.70)) + '/mi'), tile('M', fp(mPace(V)) + '/mi', 'goal race pace ' + fp(P.goal.time_s / P.goal.dist_mi)), tile('T', fp(T_) + '/mi'), tile('I', fp(I_) + '/mi', Math.round(I_ / MI_M * 400) + ' s/400'), tile('R', Math.round(R_ / MI_M * 200) + ' s/200', Math.round(R_ / MI_M * 400) + ' s/400'),
      tile(P.scale.name.replace(/^./, c => c.toUpperCase()) + ' pace', fp(H_) + '/mi')));
  }

  function blocksView(E) {
    const P = E.P;
    const pz = (b) => { if (!b.paces) return null; const se = (p, u) => !p ? '' : p[0] === p[1] || !p[1] ? p[0] + u : p[0] + ' → ' + p[1] + u; return h('div', null, h('div', { class: 'd', style: 'color:var(--ss-ink);margin-top:4px', text: 'Target paces, start → end' }), h('div', { class: 'd ss-pz' }, ['T', 'I', 'R', 'M'].filter(z => b.paces[z]).flatMap(z => [h('span', { text: z }), h('span', { text: se(b.paces[z], z === 'R' ? ' s/200' : '/mi') })]))); };
    return [sec('Blocks and workouts', small('Each block lists its weeks as Q1 / Q2 / long. ★ marks the green-light session. Actual is the miles you ran that week. The current block is open; finished blocks close out with ✓ (on plan, green light passed), ! (partly) or ✕ (short of plan or reset).'),
      h('div', { class: 'ss-bl' }, P.blocks.map(b => {
        const g = E.gls.find(x => x.block === b);
        const cols = b.cols || ['Q1', 'Q2', 'Long'];
        const sm = E.sums.get(b.id);
        const isOpen = openId ? openId === b.id : sm.state === 'now' || E.reevals.some(x => x.next === b && !x.decided);
        const mark = sm.grade ? h('span', { class: 'ss-mark ss-' + sm.grade, title: { done: 'Closed out: on plan and green light passed', part: 'Closed out: partly on plan', miss: 'Closed out: short of plan or green light reset' }[sm.grade], text: { done: '✓', part: '!', miss: '✕' }[sm.grade] }) : null;
        const pctTxt = sm.pct != null ? Math.round(sm.ac) + ' of ' + Math.round(sm.pl) + ' mi (' + Math.round(sm.pct * 100) + '%)' : Math.round(sm.ac) + ' mi';
        const vTxt = sm.v0 && sm.v1 ? ' · VDOT ' + n1(sm.v0) + ' → ' + n1(sm.v1) : '';
        const line = sm.state === 'done' ? 'Closed out · ' + pctTxt + ' · ' + sm.onPlan + ' of ' + sm.nPast + ' wks on plan · ' + sm.q + ' quality sessions' + vTxt
          : sm.state === 'now' ? 'Week ' + Math.max(1, sm.wkNo) + ' of ' + sm.weeks + ' · ' + pctTxt + ' so far · ' + sm.q + ' quality sessions' + vTxt
          : 'Starts in ' + Math.max(1, Math.round((T(b.start) - T(E.td)) / D8)) + ' days';
        const d = h('details', { class: 'ss-blk ss-st-' + sm.state, id: 'ss-' + b.id, style: 'border-color:' + C(b.kind), open: isOpen },
          h('summary', null, h('div', null, h('h3', null, mark, b.title, sm.state === 'now' ? h('span', { class: 'ss-now-tag', text: 'Now' }) : null, E.reevals.some(x => x.next === b && !x.decided) ? h('span', { class: 'ss-re-tag', text: 'Re-evaluate' }) : null), h('div', { class: 'd ss-prog', text: line }), h('div', { class: 'd', text: fmt(b.start) + ' to ' + fmt(b.end) + ' · ' + b.weeks.length + ' wks · ' + P.kinds[b.kind] }), h('div', { class: 'd', style: 'color:var(--ss-ink);font-weight:600', text: P.scale.name + ' VDOT: start ' + (b.vdot_from || '—') + ' → end ' + (b.vdot_to || '—') }), sm.state === 'done' ? null : pz(b)), h('span', { class: 'ss-gls' }, g ? badge(g.status) : null, h('span', { class: 'chev', 'aria-hidden': 'true', text: '›' }))),
          h('div', { class: 'ss-bb' }, ...reevalCards(E, b), reevalNote(E, b), sm.state === 'done' && b.paces ? h('details', { class: 'ss-pzc' }, h('summary', { text: 'Target paces' }), pz(b)) : null, b.note ? h('p', { text: b.note }) : null, b.chips.length ? h('div', { class: 'ss-chips' }, b.chips.map(c => h('span', { text: c }))) : null,
            h('table', { class: 'ss-table ss-stack' }, h('thead', null, h('tr', null, h('th', { text: 'Week of' }), cols.map(c => h('th', { text: c })), h('th', { class: 'n', text: 'Miles' }), h('th', { class: 'n', text: 'Actual' }))),
              h('tbody', null, b.weeks.map(w => { const r = E.wkRows.find(x => x.mon === w.mon); return h('tr', { class: w.star ? 'star' : '' }, h('td', { 'data-l': 'Week of', text: fmt(w.mon) }), h('td', { 'data-l': cols[0], text: w.q1 }), h('td', { 'data-l': cols[1], text: w.q2 }), h('td', { 'data-l': cols[2], text: w.long }), h('td', { 'data-l': 'Miles', class: 'n', text: w.mi_label || (w.mi ? w.mi + (w.est ? ' (est.)' : '') : '') }), h('td', { 'data-l': 'Actual', class: 'n', text: r && r.actual != null ? r.actual.toFixed(1) : '' })); }))),
            h('div', { class: 'ss-gl' }, h('h4', null, 'Green light ', g ? badge(g.status) : null), h('table', null, h('tbody', null,
              h('tr', null, h('td', { class: 'k', text: 'Session' }), h('td', { text: b.gl.session || '—' })), h('tr', null, h('td', { class: 'k', text: 'Pass' }), h('td', { text: b.gl.pass })), b.gl.reset ? h('tr', null, h('td', { class: 'k', text: 'Reset' }), h('td', { text: b.gl.reset })) : null,
              g && g.res.some(r => r.ev) ? h('tr', null, h('td', { class: 'k', text: 'Your data' }), h('td', { text: g.res.map(r => r.ev).filter(Boolean).join(' · ') })) : null))),
            b.src ? h('div', { class: 'ss-src', text: 'Source: ' + b.src }) : null));
        d.addEventListener('toggle', () => { if (!d.open) return; openId = b.id; d.parentNode && d.parentNode.querySelectorAll('.ss-blk[open]').forEach(o => { if (o !== d) o.open = false; }); });
        return d;
      })))];
  }

  let refBand = 'T';
  function paceChart(E) {
    const V = E.inUse, mid = V ? Math.round(V) : 53, rows = []; for (let v = mid + 10; v >= mid - 10; v--) rows.push(v);
    const BANDS = { E: ['Easy', v => paceAt(v, 0.70)], M: ['Marathon', mPace], T: ['Threshold', v => paceAt(v, 0.88)], I: ['Interval', v => paceAt(v, 0.975)], R: ['Repetition', v => paceAt(v, 1.10)] };
    const SEG = [['200 m', 200], ['300 m', 300], ['400 m', 400], ['600 m', 600], ['800 m', 800], ['1K', 1000], ['1200 m', 1200], ['1 mi', MI_M]];
    const t = s => s < 60 ? String(Math.round(s)) : fp(s);
    const rowCls = v => 'ss-pcr' + (V && Math.round(V) === v ? ' cur' : '');
    const perMi = h('table', { class: 'ss-table ss-pct' }, h('thead', null, h('tr', null, h('th', { text: 'VDOT' }), Object.entries(BANDS).map(([k, [n]]) => h('th', { class: 'n', title: n, text: k + ' /mi' })), h('th', { class: 'n', text: 'Half' }), h('th', { class: 'n', text: 'Marathon' }))),
      h('tbody', null, rows.map(v => h('tr', { class: rowCls(v) }, h('td', { text: String(v) }), Object.values(BANDS).map(([, f]) => h('td', { class: 'n', text: fp(f(v)) })), h('td', { class: 'n', text: hms(raceMin(v, 21097.5) * 60) }), h('td', { class: 'n', text: hms(raceMin(v, 42195) * 60) })))));
    const f = BANDS[refBand][1];
    const seg = h('table', { class: 'ss-table ss-pct' }, h('thead', null, h('tr', null, h('th', { text: 'VDOT' }), SEG.map(([n]) => h('th', { class: 'n', text: n })))),
      h('tbody', null, rows.map(v => h('tr', { class: rowCls(v) }, h('td', { text: String(v) }), SEG.map(([, m]) => h('td', { class: 'n', text: t(f(v) * m / MI_M) }))))));
    const pills = h('div', { class: 'ss-pills', role: 'tablist' }, Object.entries(BANDS).filter(([k]) => k !== 'E').map(([k, [n]]) => h('button', { type: 'button', class: 'ss-pill' + (k === refBand ? ' on' : ''), 'aria-pressed': String(k === refBand), text: k + ' · ' + n, onclick: () => { refBand = k; draw(); } })));
    return h('div', null,
      small((V ? 'VDOT in use: ' + n1(V) + ' (highlighted). ' : '') + 'VDOT ' + (mid - 10) + ' to ' + (mid + 10) + ', centered on the VDOT in use, so it moves when your paces do.'),
      h('h3', { text: 'Pace per mile' }), h('div', { class: 'ss-scroll' }, perMi),
      h('h3', { text: 'Time per rep' }), pills, h('div', { class: 'ss-scroll' }, seg),
      small('Daniels VO2 equations, same as Calendar > Paces: E 70%, T 88%, I 97.5%, R 110% of VO2max; M is marathon race pace at that VDOT. Half and Marathon are equivalent race times. Rep times under a minute are seconds.'));
  }

  function referenceView(P) {
    const E = evaluate(P);
    return [sec('VDOT pace chart', paceChart(E)), sec('Reference', P.rules.length ? h('div', null, h('h3', { text: 'Rules and caps' }), h('ul', { class: 'ss-rules' }, P.rules.map(r => h('li', { text: r })))) : null,
      P.ref.map(t => h('div', null, h('h3', { text: t.title }), h('div', { class: 'ss-scroll' }, h('table', { class: 'ss-table ss-ref' }, h('thead', null, h('tr', null, t.head.map(c => h('th', { text: c })))), h('tbody', null, t.rows.map(r => h('tr', null, r.map(c => h('td', { text: c }))))))), t.note ? small(t.note) : null)),
      small('Reference tables are part of your plan file and are stored in your account only.'))];
  }

  // ---------- manage: import / export / AI builder ----------
  const SCHEMA_HINT = '{"title":"","summary":"","goal":{"name":"","date":"YYYY-MM-DD","dist_mi":26.2188,"time_s":11400},"start":"YYYY-MM-DD (a Monday)","scale":{"name":"half","dist_mi":13.1094},"gap":{"start":3.5,"end":3},"train_m":"7:20-7:25","ready":{"half_max_s":5400,"half_within_wk":8,"mp_mi":14,"drift_bpm":5,"wk_mi":55,"wk_n":8},"curve":[["YYYY-MM-DD",50.0]],"blocks":[{"id":"b1","kind":"hold|build|sharp|reset|mara|taper","title":"","start":"YYYY-MM-DD","end":"YYYY-MM-DD","vdot_from":"53","vdot_to":"54","note":"","chips":["T 6:26/mi"],"paces":{"T":["6:28","6:26"],"I":["5:53","5:51"],"R":["41","40"],"M":["6:55","6:55"]},"weeks":[{"mon":"YYYY-MM-DD","q1":"","q2":"","long":"","mi":45,"star":false}],"gl":{"session":"","pass":"","reset":"","rules":[{"type":"reps","band":"T|I|R","min_mi":5,"pass_max":384,"reset_min":388},{"type":"mrun","min_mi":12,"pass_max":412,"reset_min":415,"drift_bpm":5},{"type":"race","date":"YYYY-MM-DD","dist_mi":13.1094,"pass_max":5400,"reset_min":5490}]},"src":""}],"races":[{"name":"","short":"Half","label":"","date":"YYYY-MM-DD","date_label":"","target":"","pass":"","reset":"","dist_mi":13.1094}],"rules":[""]}';
  let draft = null, busy = false, msg = ''; const FORM = {};
  function manageView(P) {
    const ta = h('textarea', { class: 'ss-ta', rows: '6', placeholder: 'Paste a plan file (JSON) here', oninput: () => { FORM.paste = ta.value; } }); ta.value = FORM.paste || '';
    const file = h('input', { type: 'file', accept: '.json,application/json', onchange: async () => { const f = file.files[0]; if (f) { ta.value = await f.text(); FORM.paste = ta.value; } } });
    const doImport = () => { try { draft = normalize(ta.value); msg = ''; } catch (e) { draft = null; msg = 'Can\'t use that file: ' + e.message; } draw(); };
    const out = [];
    if (draft) out.push(sec('Review before saving', h('p', { text: draft.title + ': ' + draft.blocks.length + ' blocks, ' + draft.blocks.reduce((s, b) => s + b.weeks.length, 0) + ' weeks, ' + draft.races.length + ' races, goal ' + draft.goal.name + ' on ' + fmt(draft.goal.date) + ' in ' + hms(draft.goal.time_s) + '.' }),
      P ? small('Saving replaces your current plan. Export it first if you want to keep it.') : null,
      h('div', { class: 'ss-row' }, h('button', { type: 'button', class: 'ss-btn primary', text: 'Save plan', onclick: async () => { if (await save(draft)) { draft = null; FORM.paste = ''; view = 'plan'; draw(); } } }), h('button', { type: 'button', class: 'ss-btn', text: 'Discard', onclick: () => { draft = null; draw(); } }))));
    const dec = P ? Object.entries(P.reeval || {}) : [];
    if (dec.length) out.push(sec('Re-evaluation choices', small('Choices you made when a green light or block came up short. Undo puts the flag back; if the choice changed your paces, they return to the block plan.'),
      h('ul', { class: 'ss-rules' }, dec.map(([id, d]) => { const b = P.blocks.find(x => x.id === id); return h('li', null, (b ? b.title : id) + ', ' + fmt(d.date) + ': ' + ({ hold: 'held paces at VDOT ' + n1(d.v), drop: 'paces set to VDOT ' + n1(d.v), reset: 'reset rule, VDOT ' + n1(d.v), repeat: 'repeat the benchmark', keep: 'kept the plan' }[d.choice] || d.choice) + ' ', h('button', { type: 'button', class: 'ss-link', text: 'Undo', onclick: async () => { const re = { ...P.reeval }; delete re[id]; const np = { ...P, reeval: re }; if (d.v && P.vnow && P.vnow.date === d.date && +P.vnow.v === +d.v) np.vnow = null; await save(np); } })); }))));
    out.push(sec('Build with AI', small('Describe the goal and your constraints. Griffin sends your recent races, weekly miles and VDOT with it to the AI provider you set up in Settings (your own key), and shows the draft for review before anything is saved.'), aiForm()));
    out.push(sec('Import or export', h('div', { class: 'ss-row' }, file), ta, h('div', { class: 'ss-row' }, h('button', { type: 'button', class: 'ss-btn', text: 'Check file', onclick: doImport }),
      P ? h('button', { type: 'button', class: 'ss-btn', text: 'Export current plan', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(P, null, 1)], { type: 'application/json' })), download: 'griffin-season.json' }); document.body.appendChild(a); a.click(); a.remove(); } }) : null,
      P ? h('button', { type: 'button', class: 'ss-btn danger', text: 'Delete plan', onclick: async () => { if (confirm('Delete your season plan? Export it first if you want a copy.')) { await save(null); view = 'plan'; draw(); } } }) : null),
      msg ? h('p', { class: 'ss-err', text: msg }) : null));
    return out;
  }
  function aiForm() {
    const f = (l, el) => h('label', null, l, el);
    // Typed values live in FORM so a redraw (new data, a resize) never clears them.
    const keep = (el, k) => { el.value = FORM[k] || el.value; el.addEventListener('input', () => { FORM[k] = el.value; }); el.addEventListener('change', () => { FORM[k] = el.value; }); return el; };
    const name = keep(h('input', { type: 'text', placeholder: 'e.g. CIM' }), 'name'), date = keep(h('input', { type: 'date' }), 'date'), dist = keep(h('select', null, [['26.2188', 'Marathon'], ['13.1094', 'Half marathon'], ['6.2137', '10K'], ['3.1069', '5K']].map(([v, l]) => h('option', { value: v, text: l }))), 'dist');
    const goal = keep(h('input', { type: 'text', placeholder: 'h:mm:ss, e.g. 2:59:30' }), 'goal'), mpw = keep(h('input', { type: 'number', min: '10', max: '150', placeholder: 'e.g. 60' }), 'mpw'), notes = keep(h('textarea', { class: 'ss-ta', rows: '4', placeholder: 'Tune-up races, trips, lifting days, the session layout you like (e.g. Mon Q, Wed Q, Sat long), the book plan you follow...' }), 'notes');
    const go = async () => {
      if (busy) return; const ai = (window.GriffinStore && GriffinStore.settings().ai) || {};
      if (!window.GriffinAI || !ai.key) { msg = 'Set up an AI provider and key in Settings first.'; draw(); return; }
      const ts = String(goal.value).split(':').map(Number); const sec_ = ts.length === 3 ? ts[0] * 3600 + ts[1] * 60 + ts[2] : ts.length === 2 ? ts[0] * 60 + ts[1] : NaN;
      if (!date.value || !(sec_ > 0)) { msg = 'Give the goal race date and a goal time.'; draw(); return; }
      busy = true; msg = 'Building your draft. This can take a minute.'; draw();
      const get = id => { const x = dash.data(id); return x.status === 'ok' && Array.isArray(x.data) ? x.data : []; };
      const races = get('races').slice(-12).map(r => ({ date: r.date, race: r.race, mi: r.distance_mi, time: r.time, vdot: r.vdot, all_out: +r.fitness_marker === 1 }));
      const wk = get('weekly').filter(w => w.week >= addDays(today(), -26 * 7) && w.week <= today()).map(w => [w.week, Math.round(w.actual_mi)]);
      let est = null; const runs = get('runs'); for (let i = runs.length - 1; i >= 0; i--) if (+runs[i].vdot > 0) { est = { date: runs[i].date, vdot: runs[i].vdot }; break; }
      const prompt = 'Build a periodized season plan for a runner, as JSON only (no prose, no code fences), in exactly this shape:\n' + SCHEMA_HINT +
        '\n\nRules: weeks start on Mondays and every week from "start" to the goal week appears in exactly one block; blocks are contiguous. Fitness is not linear: builds, plateaus, sharpening blocks and resets. One green-light session per block (mark that week star:true) with pass and reset numbers, and machine rules: paces in seconds per mile, times in seconds. "curve" is the planned VDOT on the scale race distance, roughly one point per block boundary. gap is the expected difference between scale-race VDOT and marathon VDOT (use 0 for non-marathon goals). Use Daniels-style VDOT paces. Write sessions in short form (e.g. "5x1 mi T w/1 min", "L 16 w/8 at M"). Do not copy published plan tables verbatim.\n\n' +
        'Today: ' + today() + '\nGoal: ' + (name.value || 'Goal race') + ', ' + date.value + ', ' + dist.selectedOptions[0].textContent + ' in ' + goal.value + '\nMax weekly miles: ' + (mpw.value || 'not given') + '\nRecent races: ' + JSON.stringify(races) + '\nWeekly miles, last 26 wks: ' + JSON.stringify(wk) + '\nCurrent run-classifier VDOT: ' + JSON.stringify(est) + '\nNotes: ' + (notes.value || 'none');
      try {
        const r = await GriffinAI.sample([{ role: 'user', content: prompt }], { modelTier: 'complex' });
        const t = String(r.text || ''); const j = t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1);
        draft = normalize(j); msg = '';
      } catch (e) { draft = null; msg = 'The AI draft could not be used: ' + (e && e.message || e); }
      busy = false; draw();
    };
    return h('div', { class: 'ss-form' }, f('Goal race', name), f('Date', date), f('Distance', dist), f('Goal time', goal), f('Max miles / wk', mpw), h('label', { class: 'wide' }, 'Notes', notes),
      h('div', { class: 'ss-row wide' }, h('button', { type: 'button', class: 'ss-btn primary', text: busy ? 'Working…' : 'Draft my plan', disabled: busy, onclick: go })), msg && !draft ? h('p', { class: 'ss-err wide', text: msg }) : null);
  }

  function emptyView() {
    return [sec('Season planner', h('p', { class: 'ss-lede', text: 'A year toward one goal race, built in blocks that rise, hold and sharpen, with a green-light benchmark for each. Griffin checks every week against what you actually ran.' }),
      parseErr ? h('p', { class: 'ss-err', text: 'Your saved plan could not be read: ' + parseErr }) : null,
      h('div', { class: 'ss-row' }, h('button', { type: 'button', class: 'ss-btn primary', text: 'Build or import a plan', onclick: () => { view = 'manage'; draw(); } })))];
  }
  function lockedView() {
    return [sec('Season planner', h('p', { class: 'ss-lede', text: 'A year toward one goal race, built in blocks that rise, hold and sharpen, with a green-light benchmark for each, checked against what you actually ran.' }),
      h('div', { class: 'ss-prop' }, h('b', { text: 'Part of Griffin Premium' }), h('p', { text: 'Premium is not on sale yet. If you have it, it shows here once your account is set up.' }), h('div', { class: 'ss-row' }, h('button', { type: 'button', class: 'ss-btn', text: 'Check again', onclick: recheck }))))];
  }

  function draw() {
    if (root.hidden) return;
    const P = plan();
    if (ent === null || P === undefined) { root.replaceChildren(h('div', { class: 'ss' }, sec(null, h('p', { class: 'ss-small dash-skeleton', text: 'Loading season…' })))); return; }
    if (!ent) { root.replaceChildren(h('div', { class: 'ss' }, lockedView())); return; }
    if (!P && view !== 'manage') { root.replaceChildren(h('div', { class: 'ss' }, emptyView())); return; }
    if (view === 'reference' && !(P && (P.ref.length || P.rules.length))) view = 'plan';
    const body = view === 'manage' ? manageView(P) : view === 'blocks' ? blocksView(evaluate(P)) : view === 'reference' ? referenceView(P) : planView(evaluate(P));
    root.replaceChildren(h('div', { class: 'ss' }, P ? tabs(P) : null, ...body));
  }

  // Redraw only while the tab is on screen; data changes and resizes arrive through dash.onData.
  let lastV = -1;
  const maybe = () => { if (root.hidden || (view === 'manage' && root.querySelector('.ss'))) return; const v = dash.version() + ':' + view; if (v === lastV && !busy) return; lastV = v; draw(); };
  if (navBtn) navBtn.hidden = true;
  loadEnt().then(() => { showNav(); lastV = -1; maybe(); });
  dash.onData(() => { lastV = -1; maybe(); });
  window.addEventListener('rf-tab', maybe);
  window.GriffinSeason = { setEntitlementProvider: fn => { entFn = fn; recheck(); }, normalize, plan: () => (ent ? plan() || null : null), evaluate: () => { const P = plan(); return P ? evaluate(P) : null; } };
})();
