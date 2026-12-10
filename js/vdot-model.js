// Training VDOT model: a fitness estimate from your runs, so races can be compared with it.
// Each point is one steady effort: a work rep of 3+ min (and, if you choose, the easy part of a run). Its share of heart-rate
// reserve, (HR - resting) / (max - resting), is taken as its share of VO2 reserve (Karvonen / ACSM), so the VO2 its pace costs
// (Daniels' vo2()) scales up to a VO2max: the VDOT that effort says you have. A rep's average HR reads low because HR is still
// climbing for the first minute or so; that shortfall is added back (45 s time constant from a jog-recovery HR).
// A week's estimate is the time-weighted median over the chosen window (6 weeks by default). Then a personal correction:
// the gap between your earlier all-out races (under 20 mi, last 2 years) and what the model said before each, averaged with
// recent races counting most (weight halves every 90 days).
// Only races BEFORE a date move that date's value, so a race is always compared with a prediction made without it.
// Checked on one runner's 3.5 years of data: quality-only is within about 1.4 VDOT of all-out races on average (2.7 with
// easy runs in), and easy runs scatter twice as much, but easy runs are in by default (your choice, 12-10-26); Trends can switch to quality only.
(function () {
  const MI = 1609.344, TAU = 45, D8 = 864e5;
  const vo2 = v => -4.60 + 0.182258 * v + 0.000104 * v * v;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const T = s => Date.parse(s + 'T00:00:00Z');
  const PREF = 'griffin-vdot-model';
  const prefs = () => { let p = {}; try { p = JSON.parse(localStorage.getItem(PREF) || '{}') || {}; } catch (e) { } return { days: [14, 28, 42, 56, 84, 112].includes(+p.days) ? +p.days : 42, quality: p.quality === true }; };
  const setPrefs = o => { const p = Object.assign(prefs(), o); try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) { } memoKey = null; window.dispatchEvent(new Event('griffin-vdot-prefs')); return p; };
  // Your max HR setting, else the second-highest activity max HR in the year before your latest activity (skips one strap spike).
  function maxHr(acts, settings) {
    if (+(settings || {}).max_hr > 120) return +settings.max_hr;
    const last = (acts || []).reduce((m, a) => a.date > m ? a.date : m, ''); const lo = last ? iso(T(last) - 365 * D8) : '';
    const mx = (acts || []).filter(a => a.date >= lo).map(a => +a.max_hr).filter(v => v > 120 && v < 230).sort((x, y) => x - y);
    return mx.length >= 5 ? mx[mx.length - 2] : null;
  }
  // Resting HR on a date: your setting; else the median of the 30 days of watch readings up to it; else 50.
  function restFn(wellness, settings) {
    if (+(settings || {}).rest_hr > 25) { const r = +settings.rest_hr; return () => r; }
    const xs = (wellness || []).filter(w => +w.rhr > 25 && +w.rhr < 100).map(w => [w.date, +w.rhr]).sort((a, b) => a[0] < b[0] ? -1 : 1);
    const fixed = 50;
    return date => { const lo = iso(T(date) - 30 * D8); const v = xs.filter(x => x[0] <= date && x[0] >= lo).map(x => x[1]).sort((a, b) => a - b); return v.length >= 3 ? v[v.length >> 1] : fixed; };
  }
  // Points: each work rep of 3+ min (q), and the easy part of each run (easy pace + easy HR).
  function points(runs, reps) {
    const byRun = new Map(); (reps || []).forEach(p => { const k = String(p.run_id).split('_')[0]; if (!byRun.has(k)) byRun.set(k, []); byRun.get(k).push(p); });
    const out = [];
    (runs || []).forEach(r => {
      if (+r.treadmill) return;
      const ep = +r.easy_pace_s || (r.type === 'E' ? +r.avg_pace_s : 0), eh = +r.easy_hr || (r.type === 'E' ? +r.avg_hr : 0);
      if (ep > 0 && eh > 0) out.push({ date: r.date, v: MI / ep * 60, hr: eh, t: (+r.miles || 0) * ep, q: 0 });
      (byRun.get(String(r.id).split('_')[0]) || []).forEach(p => { const ps = +p.pace_s, t = (+p.dist_mi || 0) * ps; if (ps > 0 && +p.hr > 0 && t >= 180 && !+p.treadmill) out.push({ date: r.date, v: MI / ps * 60, hr: +p.hr, t, q: 1 }); });
    });
    return out.sort((a, b) => a.date < b.date ? -1 : 1);
  }
  // VDOT one effort implies.
  function ptVdot(p, M, R) {
    let hr = p.hr; if (p.q) hr += Math.max(0, hr - (R + 0.6 * (M - R))) * TAU / p.t;
    const f = (hr - R) / (M - R); if (!(f >= 0.5 && f <= 1.02)) return null;
    const v = 3.5 + (vo2(p.v) - 3.5) / f; return v >= 25 && v <= 85 ? v : null;
  }
  // Time-weighted median of the efforts in a window.
  function est(pts, M, R, minN) {
    const xs = pts.map(p => ({ v: ptVdot(p, M, R), w: Math.min(p.t, 1200) })).filter(x => x.v != null);
    if (xs.length < minN) return null;
    xs.sort((a, b) => a.v - b.v); const W = xs.reduce((a, x) => a + x.w, 0); let c = 0;
    for (const x of xs) { c += x.w; if (c >= W / 2) return x.v; }
    return null;
  }
  let memoKey = null, memo = null;
  // Weekly series [{ date, v, raw }] (date = the Sunday the window ends on). opt: { days, quality } override the saved prefs.
  function series(opt) {
    opt = opt || {};
    const D = id => { const x = window.dash ? dash.data(id) : null; return x && x.status === 'ok' ? x.data : []; };
    const pf = prefs(), days = opt.days || pf.days, quality = opt.quality != null ? opt.quality : pf.quality;
    const st = opt.settings || (window.GriffinStore ? GriffinStore.settings() : {});
    const key = !opt.runs && window.dash && dash.version ? [dash.version(), st.max_hr || '', st.rest_hr || '', days, quality].join(':') : null;
    if (key && key === memoKey) return memo;
    const runs = opt.runs || D('runs'), reps = opt.reps || D('reps'), acts = opt.acts || D('activities'), well = opt.wellness || D('wellness');
    const races = (opt.races || D('races')).filter(r => String(r.fitness_marker) === '1' && +r.vdot > 0 && +r.distance_mi > 0 && +r.distance_mi < 20).sort((a, b) => a.date < b.date ? -1 : 1);
    const M = maxHr(acts, st), restAt = restFn(well, st), P = points(runs, reps).filter(p => !quality || p.q), out = [];
    const minN = quality ? 3 : 5;
    const at = date => { const lo = iso(T(date) - days * D8); return est(P.filter(p => p.date < date && p.date >= lo), M, restAt(date), minN); };
    let resid = [];
    if (M && P.length) {
      // personal correction from races: residual of each race against the model the day before it
      resid = races.map(r => { const m = at(r.date); return m == null ? null : { date: r.date, r: +r.vdot - m }; }).filter(Boolean);
      // recent races count most: each race's gap is weighted by half every 90 days (last 2 years)
      const off = date => { let a = 0, w = 0; resid.forEach(x => { const age = T(date) - T(x.date); if (age <= 0 || age > 730 * D8) return; const k = Math.pow(0.5, age / (90 * D8)); a += k * x.r; w += k; }); return w ? a / w : 0; };
      const today = window.RF && RF.today ? RF.today() : iso(Date.now());
      let d = T(P[0].date) + Math.min(days, 28) * D8; d += ((7 - new Date(d).getUTCDay()) % 7) * D8;
      const end = T(today);
      for (; ; d += 7 * D8) {
        const ds = iso(Math.min(d, end + D8)), raw = at(ds);
        if (raw != null) { const o = off(ds); out.push({ date: iso(T(ds) - D8), v: Math.round((raw + o) * 10) / 10, raw: Math.round(raw * 10) / 10, off: Math.round(o * 10) / 10 }); }
        if (d >= end) break;
      }
    }
    const res = { pts: out, maxHr: M, days, quality, races: resid.length };
    if (key) { memoKey = key; memo = res; }
    return res;
  }
  // The model's value on a date (latest weekly point before it, within 3 weeks), for comparing a race with it.
  function at(pts, date) { let v = null; for (const p of pts) { if (p.date >= date) break; if (T(date) - T(p.date) <= 21 * D8) v = p.v; } return v; }
  // The latest estimate if it is recent (within 3 weeks of today).
  function now() { const s = series(), l = s.pts[s.pts.length - 1]; const td = window.RF && RF.today ? RF.today() : iso(Date.now()); return l && T(td) - T(l.date) <= 21 * D8 ? l : null; }
  window.GriffinVdot = { series, at, now, maxHr, points, prefs, setPrefs, ptVdot };
})();
