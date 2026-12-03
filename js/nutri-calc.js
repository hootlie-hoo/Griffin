// Nutrition engine: trend weight, adaptive expenditure, goal targets and training-aware daily calories.
// Pure functions (no DOM), so they run the same in the browser and in tests. Weights in lb, energy in kcal.
// The time-adjusted trend average and the "intake minus stored-energy change" expenditure estimate follow the approach
// in openCalory (MIT License, Copyright (c) 2026 openCalory Contributors, github.com/NathanP278/openCalory).
(function (root) {
  const D8 = 864e5;
  const KCAL_LB = 3500; // energy in a pound of body-weight change (used to read weight change and to size deficits)
  // A gain is partly water, glycogen and lean tissue, so a pound gained takes less surplus. Matches MacroFactor's
  // gain targets in the owner's exports (about 1,600 to 1,800 kcal per lb).
  const KCAL_LB_GAIN = 1700;
  // Calibrated against the owner's MacroFactor export (Oct 9 to Dec 3, 2026): from the same intake and weigh-ins these
  // settings reproduce MacroFactor's expenditure within 35 kcal RMSE (largest gap 79 kcal), and the trend weight within 0.02 lb.
  const WIN = 35, MIN_LOGGED = 10, GAIN = 0.015, KCAL_LB_EXP = 2500, E_MIN = 1200, E_MAX = 6500;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const tOf = d => Date.parse(d + 'T00:00:00Z');
  const addDays = (d, n) => iso(tOf(d) + n * D8);
  const diff = (a, b) => Math.round((tOf(b) - tOf(a)) / D8);
  const num = v => (v === '' || v == null || !isFinite(+v)) ? null : +v;
  const r10 = v => Math.round(v / 10) * 10;
  const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const wdOf = d => WD[(new Date(tOf(d)).getUTCDay() + 6) % 7];
  const monday = d => addDays(d, -((new Date(tOf(d)).getUTCDay() + 6) % 7));

  // What was eaten on a day: logged items win; otherwise an imported daily total.
  function intake(doc) {
    if (!doc) return null;
    const it = Array.isArray(doc.items) ? doc.items : [];
    if (it.length) { const s = { kcal: 0, p: 0, c: 0, f: 0, fib: 0 }; it.forEach(x => { for (const k in s) s[k] += +x[k] || 0; }); s.n = it.length; return s; }
    const t = doc.intake; if (t && +t.kcal > 0) return { kcal: +t.kcal, p: +t.p || 0, c: +t.c || 0, f: +t.f || 0, fib: +t.fib || 0, n: 0, imported: true };
    return null;
  }

  // One row per calendar day from the first data point to `to`.
  function series(days, to) {
    const by = new Map((days || []).filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date || d.id)).map(d => [d.date || d.id, d]));
    const ds = [...by.keys()].sort(); if (!ds.length) return [];
    const end = to && to > ds[ds.length - 1] ? to : ds[ds.length - 1];
    const out = [];
    for (let d = ds[0]; d <= end; d = addDays(d, 1)) {
      const doc = by.get(d); const i = intake(doc);
      out.push({ date: d, kcal: i ? i.kcal : null, p: i ? i.p : null, c: i ? i.c : null, f: i ? i.f : null, fib: i ? i.fib : null, w: doc ? num(doc.weight) : null, mfExp: doc ? num(doc.mf_exp) : null, partial: !!(doc && doc.partial) });
    }
    return out;
  }

  // Trend weight: exponential average that moves 10% of the way to each weigh-in per day elapsed (gaps weigh more).
  function trend(rows) {
    let t = null, prev = null;
    rows.forEach(r => {
      if (r.w != null) {
        if (t == null) t = r.w;
        else { const a = 1 - Math.pow(0.9, Math.max(1, diff(prev, r.date))); t += a * (r.w - t); }
        prev = r.date;
      }
      r.trend = t;
    });
    return rows;
  }

  // Resting estimate from height, weight, age and sex (Mifflin-St Jeor), times an activity factor.
  function mifflin(p, lb) {
    if (!p || !lb) return null; const kg = lb * 0.4536; let cm = +p.heightIn || 0; cm = cm > 100 ? cm : cm * 2.54; if (!cm) return null;
    const age = p.birth ? Math.floor((Date.now() - tOf(p.birth)) / (365.25 * D8)) : 30;
    const bmr = 10 * kg + 6.25 * cm - 5 * age + (p.sex === 'Female' ? -161 : 5);
    return Math.round(bmr * (+p.activity || 1.55));
  }

  // Least-squares slope (lb per day) of the trend inside a window.
  function slope(pts) { const n = pts.length; if (n < 2) return null; let sx = 0, sy = 0, sxx = 0, sxy = 0; pts.forEach(([x, y]) => { sx += x; sy += y; sxx += x * x; sxy += x * y; }); const den = n * sxx - sx * sx; return den ? (n * sxy - sx * sy) / den : null; }

  // Adaptive expenditure. Each day: average intake over the last 35 days minus the energy stored or lost
  // (trend slope x 2,500 kcal/lb) gives an observed burn; the estimate moves 1.5% toward it per day, so it changes
  // slowly and steadily the way MacroFactor's does. Imported MacroFactor values are taken as-is for the days they cover.
  function expenditure(rows, seed) {
    let E = seed || null;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.mfExp) { E = r.mfExp; r.exp = E; r.expSrc = 'mf'; continue; }
      const lo = Math.max(0, i - WIN + 1); const win = rows.slice(lo, i + 1);
      const thr = 0.4 * (E || 2000);
      const logged = win.filter(x => x.kcal != null && x.kcal >= thr && !x.partial);
      const tp = win.filter(x => x.trend != null).map(x => [diff(win[0].date, x.date), x.trend]);
      let obs = null;
      if (logged.length >= MIN_LOGGED && tp.length >= 2) {
        const s = slope(tp); if (s != null) obs = Math.min(E_MAX, Math.max(E_MIN, logged.reduce((a, x) => a + x.kcal, 0) / logged.length - s * KCAL_LB_EXP));
      }
      if (obs != null) { E = E == null ? obs : E + GAIN * (obs - E); r.expSrc = 'est'; }
      r.exp = E == null ? null : Math.round(E); r.obs = obs == null ? null : Math.round(obs);
    }
    return rows;
  }

  function build(days, prefs, to) {
    const rows = trend(series(days, to));
    const firstW = rows.find(r => r.trend != null);
    const seed = (prefs && +prefs.seedExp) || mifflin(prefs && prefs.profile, firstW && firstW.trend) || 2500;
    return expenditure(rows, seed);
  }

  // Goal maths. ratePct is percent of body weight per week; kind is lose | maintain | gain.
  function goalDelta(goal, lb) { if (!goal || goal.kind === 'maintain' || !lb) return 0; const wk = (+goal.ratePct || 0) / 100 * lb; return goal.kind === 'lose' ? -wk * KCAL_LB / 7 : wk * KCAL_LB_GAIN / 7; }
  function lbPerWeek(goal, lb) { if (!goal || goal.kind === 'maintain') return 0; return (goal.kind === 'lose' ? -1 : 1) * (+goal.ratePct || 0) / 100 * lb; }

  // Average daily program from expenditure and goal.
  function program(prefs, E, lb, date) {
    const P = prefs || {}; const m = P.macros || {};
    let avg = P.mode === 'manual' && +(P.manual || {}).kcal ? +P.manual.kcal : r10(E + goalDelta(P.goal, lb));
    avg = Math.max(1200, avg);
    const protein = P.mode === 'manual' && +(P.manual || {}).p ? +P.manual.p : Math.round((+m.proteinPerLb || 0.9) * lb);
    const fatPct = P.mode === 'manual' && +(P.manual || {}).f ? (+P.manual.f * 9) / avg : (+m.fatPct || 0.27);
    return { at: date, exp: Math.round(E), trend: Math.round(lb * 10) / 10, avg, protein, fatPct: Math.round(fatPct * 1000) / 1000 };
  }

  // Split a program's weekly calories across days. loads: { 'YYYY-MM-DD': minutes of training } for the week.
  // training: more on longer training days (7 kcal per minute above the week's average, all as carbs);
  // custom: fixed weekday shares; flat: the same every day. The week's total never changes.
  function weekTargets(prog, prefs, weekStart, loads) {
    const P = prefs || {}; const dist = P.distrib || 'flat'; const out = {};
    const dates = WD.map((_, i) => addDays(weekStart, i));
    let k = dates.map(() => prog.avg);
    if (dist === 'training') {
      const L = dates.map(d => +(loads || {})[d] || 0); const mean = L.reduce((a, b) => a + b, 0) / 7;
      k = L.map(l => Math.min(prog.avg * 1.35, Math.max(prog.avg * 0.82, prog.avg + 7 * (l - mean))));
    } else if (dist === 'custom' && P.weekday) {
      const s = WD.map(w => +P.weekday[w] || 1); const mean = s.reduce((a, b) => a + b, 0) / 7; k = s.map(x => prog.avg * x / mean);
    }
    const fix = prog.avg * 7 / k.reduce((a, b) => a + b, 0); k = k.map(x => r10(x * fix));
    dates.forEach((d, i) => { const kcal = k[i]; const p = prog.protein; const f = Math.round(prog.avg * prog.fatPct / 9); out[d] = { kcal, p, f, c: Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4)) }; });
    return out;
  }

  // Progress toward the goal from the trend.
  function progress(rows, prefs, today) {
    const g = (prefs || {}).goal; const T = rows.filter(r => r.trend != null && r.date <= today); if (!T.length) return null;
    const now = T[T.length - 1]; const at = n => { const d = addDays(now.date, -n); const r = T.filter(x => x.date <= d).pop(); return r ? r.trend : null; };
    const w7 = at(7), w28 = at(28);
    const rate = w28 != null ? (now.trend - w28) / 4 : (w7 != null ? now.trend - w7 : null);
    const out = { trend: now.trend, date: now.date, d7: w7 != null ? now.trend - w7 : null, d28: w28 != null ? now.trend - w28 : null, rate, scale: (T.filter(r => r.w != null).pop() || {}).w };
    if (g && g.goalLb && g.kind !== 'maintain') {
      const start = +g.startLb || T[0].trend; const span = g.goalLb - start; const done = now.trend - start;
      out.pct = span ? Math.max(0, Math.min(1, done / span)) : 1; out.left = g.goalLb - now.trend;
      const plan = lbPerWeek(g, now.trend); out.plan = plan;
      out.etaPlan = plan && Math.sign(plan) === Math.sign(out.left) ? addDays(today, Math.ceil(Math.abs(out.left / plan) * 7)) : null;
      out.etaNow = rate && Math.sign(rate) === Math.sign(out.left) && Math.abs(out.left) > 0.05 ? addDays(today, Math.ceil(Math.abs(out.left / rate) * 7)) : null;
      out.reached = Math.abs(out.left) < 0.3 || Math.sign(out.left) !== Math.sign(span);
    }
    return out;
  }

  const api = { intake, series, trend, expenditure, mifflin, build, program, weekTargets, progress, goalDelta, lbPerWeek, addDays, diff, monday, wdOf, WD, KCAL_LB, KCAL_LB_GAIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NutriCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
