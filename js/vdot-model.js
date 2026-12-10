// Training VDOT model: a continuous fitness estimate from your runs, independent of races, so races can be compared with it.
// Heart rate rises in step with speed. For every week, a line through (share of max HR, speed) for the last 6 weeks of steady
// efforts (easy runs, and work reps of 3+ min) is extrapolated to 100% of max HR. That speed is vVO2max, and Daniels' vo2() of
// it is the VDOT the training says you have. Same method as the run classifier's HR estimate (build/src/pipeline.js hrVdot),
// computed here for every week instead of only when there's no recent race.
(function () {
  const MI = 1609.344;
  const vo2 = v => -4.60 + 0.182258 * v + 0.000104 * v * v;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const T = s => Date.parse(s + 'T00:00:00Z');
  function hrVdot(pts, maxHr) {
    if (!(maxHr > 120)) return null;
    const xs = pts.map(p => ({ x: p.hr / maxHr, v: p.v, w: Math.min(p.t, 1200) })).filter(p => p.x >= 0.6 && p.x <= 0.97 && p.v >= 120 && p.v <= 420 && p.w >= 180);
    if (xs.length < 8) return null;
    const sx = xs.map(p => p.x).sort((a, b) => a - b); if (sx[Math.floor(sx.length * 0.9)] - sx[Math.floor(sx.length * 0.1)] < 0.1) return null;
    const W = xs.reduce((a, p) => a + p.w, 0), mx = xs.reduce((a, p) => a + p.w * p.x, 0) / W, mv = xs.reduce((a, p) => a + p.w * p.v, 0) / W;
    const sxx = xs.reduce((a, p) => a + p.w * (p.x - mx) ** 2, 0), sxv = xs.reduce((a, p) => a + p.w * (p.x - mx) * (p.v - mv), 0);
    if (!(sxx > 0) || sxv <= 0) return null;
    const v = vo2(mv + sxv / sxx * (1 - mx));
    return v >= 30 && v <= 80 ? v : null;
  }
  // Your max HR setting, else the second-highest activity max HR in the year before your latest activity (skips one strap spike).
  function maxHr(acts, settings) {
    if (+(settings || {}).max_hr > 120) return +settings.max_hr;
    const last = (acts || []).reduce((m, a) => a.date > m ? a.date : m, ''); const lo = last ? iso(T(last) - 365 * 864e5) : '';
    const mx = (acts || []).filter(a => a.date >= lo).map(a => +a.max_hr).filter(v => v > 120 && v < 230).sort((x, y) => x - y);
    return mx.length >= 5 ? mx[mx.length - 2] : null;
  }
  // Points: easy part of each run (easy pace + easy HR) and each work rep of 3+ min, as the classifier's history does.
  function points(runs, reps) {
    const byRun = new Map(); (reps || []).forEach(p => { const k = String(p.run_id).split('_')[0]; if (!byRun.has(k)) byRun.set(k, []); byRun.get(k).push(p); });
    const out = [];
    (runs || []).forEach(r => {
      if (+r.treadmill) return;
      const ep = +r.easy_pace_s || (r.type === 'E' ? +r.avg_pace_s : 0), eh = +r.easy_hr || (r.type === 'E' ? +r.avg_hr : 0);
      if (ep > 0 && eh > 0) out.push({ date: r.date, v: MI / ep * 60, hr: eh, t: (+r.miles || 0) * ep });
      (byRun.get(String(r.id).split('_')[0]) || []).forEach(p => { const ps = +p.pace_s, t = (+p.dist_mi || 0) * ps; if (ps > 0 && +p.hr > 0 && t >= 180) out.push({ date: r.date, v: MI / ps * 60, hr: +p.hr, t }); });
    });
    return out.sort((a, b) => a.date < b.date ? -1 : 1);
  }
  let memoKey = null, memo = null;
  // Weekly series [{ date, v }] (date = the Sunday the 6-week window ends on), from the first week with enough data to today.
  function series(opt) {
    const D = id => { const x = window.dash ? dash.data(id) : null; return x && x.status === 'ok' ? x.data : []; };
    const runs = (opt && opt.runs) || D('runs'), reps = (opt && opt.reps) || D('reps'), acts = (opt && opt.acts) || D('activities');
    const st = window.GriffinStore ? GriffinStore.settings() : {};
    const key = window.dash && dash.version ? dash.version() + ':' + (st.max_hr || '') : null;
    if (key && key === memoKey) return memo;
    const M = maxHr(acts, st), P = points(runs, reps), out = [];
    if (M && P.length) {
      const today = window.RF && RF.today ? RF.today() : iso(Date.now());
      let d = T(P[0].date) + 42 * 864e5; d += ((7 - new Date(d).getUTCDay()) % 7) * 864e5; // first Sunday with 6 weeks behind it
      const end = T(today); let a = 0, b = 0;
      for (; d <= end + 6 * 864e5; d += 7 * 864e5) {
        const ds = iso(Math.min(d, end)), lo = iso(T(ds) - 42 * 864e5);
        while (a < P.length && P[a].date < lo) a++; while (b < P.length && P[b].date <= ds) b++;
        const v = hrVdot(P.slice(a, b), M); if (v != null) out.push({ date: ds, v: Math.round(v * 10) / 10 });
        if (d >= end) break;
      }
    }
    const res = { pts: out, maxHr: M };
    if (key) { memoKey = key; memo = res; }
    return res;
  }
  // The model's value on a date (latest weekly point on or before it, within 3 weeks), for comparing a race with it.
  function at(pts, date) { let v = null; for (const p of pts) { if (p.date > date) break; if (T(date) - T(p.date) <= 21 * 864e5) v = p.v; } return v; }
  window.GriffinVdot = { series, at, hrVdot, maxHr, points };
})();
