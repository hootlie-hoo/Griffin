// Griffin data pipeline: FIT files in, the hub's datasets out. Runs in a Web Worker (or Node for tests).
// Port of the Python pipeline used for the original hub (VDOT-relative lap classification, Daniels points).
import { Decoder, Stream } from '@garmin/fitsdk';

const MI = 1609.344;
export const vo2 = v => -4.60 + 0.182258 * v + 0.000104 * v * v;
const pctMax = t => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
export const vdotFor = (meters, seconds) => vo2(meters / (seconds / 60)) / pctMax(seconds / 60);
const velFor = x => (-0.182258 + Math.sqrt(0.182258 ** 2 - 4 * 0.000104 * (-4.60 - x))) / (2 * 0.000104);
export const fp = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export const hms = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(x).padStart(2, '0') : m + ':' + String(x).padStart(2, '0'); };
const raceTime = (V, meters) => { let lo = 3, hi = 600; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (vdotFor(meters, m * 60) > V) lo = m; else hi = m; } return lo * 60; };
const r2 = v => Math.round(v * 100) / 100;
const isoDay = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => isoDay(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));

const LBL = { running: 'Run', training: 'Strength', cycling: 'Ride', walking: 'Walk', hiking: 'Hike', swimming: 'Swim', alpine_skiing: 'Ski', fitness_equipment: 'Elliptical', rowing: 'Row', floor_climbing: 'Stair climb', stand_up_paddleboarding: 'Paddleboard', generic: 'Other' };
const title = s => String(s || 'other').replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

// Local date / time of an activity: prefer the watch's own local timestamp, else the given IANA zone.
function localParts(start, offsetSec, tz) {
  if (offsetSec != null && Math.abs(offsetSec) <= 14 * 3600) { const d = new Date(start.getTime() + offsetSec * 1000); return { date: isoDay(d), time: d.toISOString().slice(11, 16) }; }
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(start).map(x => [x.type, x.value]));
  return { date: p.year + '-' + p.month + '-' + p.day, time: (p.hour === '24' ? '00' : p.hour) + ':' + p.minute };
}

// Parse one FIT file into an activity row and, for runs, the compact lap / record summary the classifier needs.
export function parseFit(bytes, id, tz) {
  let messages;
  try {
    const stream = Stream.fromByteArray(bytes);
    if (!Decoder.isFIT(stream)) return null;
    ({ messages } = new Decoder(stream).read({ convertDateTimesToDates: true, includeUnknownData: false, applyScaleAndOffset: true, expandSubFields: true, expandComponents: true, convertTypesToStrings: true }));
  } catch (e) { return null; }
  const sess = (messages.sessionMesgs || [])[0]; if (!sess || !sess.startTime) return null;
  const act = (messages.activityMesgs || [])[0];
  let off = null; if (act && act.localTimestamp != null && act.timestamp) { const lt = act.localTimestamp instanceof Date ? act.localTimestamp.getTime() / 1000 : +act.localTimestamp + 631065600; off = Math.round((lt - act.timestamp.getTime() / 1000) / 900) * 900; }
  const { date, time } = localParts(sess.startTime, off, tz);
  const sport = String(sess.sport || 'generic'), sub = String(sess.subSport || '');
  let lab = LBL[sport] || title(sport);
  if (sport === 'running' && ['indoor_running', 'treadmill'].includes(sub)) lab = 'Treadmill run';
  if (sport === 'running' && sub === 'track') lab = 'Track run';
  if (sport === 'running' && sub === 'trail') lab = 'Trail run';
  if (sport === 'cycling' && sub === 'indoor_cycling') lab = 'Indoor ride';
  const meters = sess.totalDistance || 0, t = sess.totalTimerTime || 0, mi = meters / MI;
  const row = { id, date, start: time, sport, activity: lab, miles: r2(mi), duration_s: Math.round(t), pace_s: sport === 'running' && mi > 0.2 ? Math.round(t / mi) : '', avg_hr: sess.avgHeartRate || '', max_hr: sess.maxHeartRate || '', calories: sess.totalCalories || '', ascent_m: sess.totalAscent || '' };
  if (sport !== 'running') return { act: row };
  const laps = (messages.lapMesgs || []).map(l => ({ d: l.totalDistance || 0, t: l.totalTimerTime || 0, hr: l.avgHeartRate || 0, temp: l.avgTemperature == null ? null : l.avgTemperature }));
  const recs = (messages.recordMesgs || []).filter(r => r.timestamp).map(r => [r.timestamp.getTime() / 1000, r.distance == null ? null : r.distance, r.heartRate || 0, r.enhancedSpeed || r.speed || 0]);
  // Easy-run figures: steady running after the first 10 minutes.
  let easy = null;
  if (recs.length) {
    const r0 = recs[0][0]; let dsum = 0, tsum = 0, hsum = 0, prev = null;
    for (const [ts, dist, h, sp] of recs) { if (prev && ts - r0 >= 600 && dist != null && prev[1] != null) { const dt = ts - prev[0]; if (dt > 0 && dt <= 10 && sp > 1.4 && h) { dsum += dist - prev[1]; tsum += dt; hsum += h * dt; } } prev = [ts, dist]; }
    if (dsum > 1000 && tsum > 0) easy = { d: dsum, t: tsum, h: hsum };
  }
  // 5K splits for anything marathon length.
  let splits = null;
  if (meters >= 41000 && recs.length) {
    const rs = recs.filter(x => x[1] != null); splits = [];
    for (let i = 0; i < 9; i++) { const lo = 5000 * i, hi = i === 8 ? 1e9 : 5000 * (i + 1); const seg = rs.filter(x => x[1] >= lo && x[1] < hi); if (seg.length < 2) continue; const dd = (seg[seg.length - 1][1] - seg[0][1]) / MI, tt = seg[seg.length - 1][0] - seg[0][0]; const hs = seg.map(x => x[2]).filter(Boolean); splits.push({ i, pace: tt / dd, hr: hs.length ? hs.reduce((a, b) => a + b, 0) / hs.length : null }); }
  }
  return { act: row, run: { id, date, meters, t, hr: sess.avgHeartRate || 0, tread: ['indoor_running', 'treadmill'].includes(sub) ? 1 : 0, laps, easy, splits } };
}

// Enrich user-entered races: VDOT, equivalents.
export function enrichRaces(list) {
  return (list || []).filter(r => r.date && +r.distance_mi > 0 && +r.time_s > 0).map(r => {
    const m = +r.distance_mi * MI, V = vdotFor(m, +r.time_s); const tp = MI / velFor(V * 0.88) * 60; const me = raceTime(V, 42195);
    return { date: r.date, race: r.race || 'Race', distance_mi: r2(+r.distance_mi), time_s: Math.round(+r.time_s), time: hms(+r.time_s), vdot: Math.round(V * 10) / 10, avg_hr: r.avg_hr || '', fitness_marker: +r.fitness_marker ? 1 : 0, goal: +r.goal ? 1 : 0, t_equiv_s: Math.round(tp * 10) / 10, t_equiv: fp(tp), hm_equiv: hms(raceTime(V, 21097.5)), marathon_equiv: hms(me), marathon_equiv_s: Math.round(me) };
  }).sort((a, b) => a.date < b.date ? -1 : 1);
}

const P0 = { E: 0.75, MMAX: 0.82, M: 0.84, T: 0.92, I: 1.03 };
const PF = { E: .2, M: .4, T: .6, I: 1.0, R: 1.5 };
const REP_MAX_S = 120, I_MAX_S = 360, M_MIN_MI = 1.95, CUT_TOL = 0.05;
const raceRate = mi => mi < 4 ? 1 : mi < 8 ? .8 : mi < 12 ? .7 : mi < 20 ? .6 : .4;
const emptyDay = d => ({ date: d, miles: 0, m_mi: 0, t_mi: 0, i_mi: 0, r_mi: 0, lifts: 0, pts: 0, q_pts: 0, race_pts: 0, beats: 0, meters: 0 });
const SPLIT_NAMES = ['0-5K', '5-10K', '10-15K', '15-20K', '20-25K', '25-30K', '30-35K', '35-40K', '40K-finish'];

// Classification context: band thresholds, VDOT on any date (from race anchors), race lookup. Shared by full builds and single COROS runs.
// VDOT from workouts: heart rate rises in step with speed, so a line through (share of max HR, speed) for steady efforts of
// 3+ min, extrapolated to 100% of max HR, gives the speed at VO2max (Daniels' vVO2max), and vo2() of that speed is VDOT.
// pts: [{ date, v: m/min, hr, t: s }]. Needs max HR, 8+ efforts and a real spread of effort (easy and quality), else null.
export function hrVdot(pts, maxHr) {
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
// Max HR for the HR estimate: your setting, else the second-highest activity max HR over the last year (one strap spike is
// ignored; a percentile sat below true max because few runs reach it). null if neither.
export function estMaxHr(settings, acts) {
  if (+(settings || {}).max_hr > 120) return +settings.max_hr;
  // Last 12 months only: max HR drifts down with age, and an old spike would inflate the HR-based VDOT.
  const last = (acts || []).reduce((m, a) => a.date > m ? a.date : m, ''), lo = last ? addDays(last, -365) : '';
  const mx = (acts || []).filter(a => a.date >= lo).map(a => +a.max_hr).filter(v => v > 120 && v < 230).sort((x, y) => x - y);
  return mx.length >= 5 ? mx[mx.length - 2] : null;
}

// VDOT on any date, per user. In order:
//  1. A fitness-marker race in the last 120 days: races govern (short races interpolated; any marker race of any distance in
//     the last 180 days, or the best whole run, can only raise it, since longer races and training runs understate VDOT).
//  2. Otherwise your workouts: the HR-vs-pace estimate over the last 6 weeks, floored the same way.
//  3. No HR data: the race line or floors alone. The Settings fallback is used only with no races and no runs at all.
// history: optional [{ date, meters, t, tread, hrp: [[v m/min, hr, t s], ...] }] of past runs. maxHr: see estMaxHr.
export function classCtx(settings, raceInput, history, maxHr) {
  const S = settings || {}; const P = { ...P0, ...(S.bands || {}) };
  const races = enrichRaces(raceInput);
  let anch = races.filter(r => r.fitness_marker && r.distance_mi <= 10.5).map(r => [r.date, r.vdot]);
  if (!anch.length) anch = races.filter(r => r.fitness_marker).map(r => [r.date, r.vdot]);
  const fallbackV = +S.vdot || 45;
  const interp = d => {
    if (!anch.length) return null; if (d <= anch[0][0]) return anch[0][1]; if (d >= anch[anch.length - 1][0]) return anch[anch.length - 1][1];
    for (let i = 0; i < anch.length - 1; i++) { const [a, va] = anch[i], [b, vb] = anch[i + 1]; if (a <= d && d <= b) { const span = Math.max(1, (Date.parse(b) - Date.parse(a)) / 864e5); return va + (vb - va) * ((Date.parse(d) - Date.parse(a)) / 864e5) / span; } }
    return null;
  };
  const marks = races.filter(r => r.fitness_marker).map(r => ({ date: r.date, v: r.vdot, name: r.race }));
  const H = (history || []).filter(h => !+h.tread).slice().sort((a, b) => a.date < b.date ? -1 : 1);
  // Training floor: no run beats a race of the same length, so the best whole run of 3+ mi is a lower bound (GPS nonsense ignored).
  const fl = H.filter(h => +h.meters >= 4800 && +h.t >= 720).map(h => ({ date: h.date, v: vdotFor(+h.meters, +h.t) })).filter(x => x.v > 30 && x.v < 85);
  const pts = H.flatMap(h => (h.hrp || []).map(p => ({ date: h.date, v: +p[0], hr: +p[1], t: +p[2] }))).filter(p => p.hr > 0);
  const lb = d => { let a = 0, b = pts.length; while (a < b) { const m = (a + b) >> 1; if (pts[m].date < d) a = m + 1; else b = m; } return a; };
  const hrOn = d => hrVdot(pts.slice(lb(addDays(d, -42)), lb(d)), maxHr);
  const memo = new Map();
  const info = d => {
    if (memo.has(d)) return memo.get(d);
    const lo180 = addDays(d, -180), lo120 = addDays(d, -120); let v = null, src = '';
    const up = (x, s) => { if (x != null && (v == null || x > v)) { v = x; src = s; } };
    const base = interp(d), a = anch.filter(x => x[0] <= d).pop() || anch[0];
    const baseSrc = a ? 'race line (' + ((marks.find(m => m.date === a[0]) || {}).name || 'race') + ', ' + a[0] + ')' : '';
    if (marks.some(m => m.date <= d && m.date >= lo120)) up(base, baseSrc);
    else { const hv = hrOn(d); if (hv != null) up(hv, 'workouts: heart rate vs pace, last 6 weeks'); else up(base, baseSrc); }
    for (const m of marks) if (m.date <= d && m.date >= lo180) up(m.v, 'race: ' + m.name + ', ' + m.date);
    for (const f of fl) if (f.date < d && f.date >= lo180) up(f.v, 'best recent run, ' + f.date);
    if (v == null) { v = fallbackV; src = 'fallback (no races or runs yet)'; }
    const o = { v, src }; memo.set(d, o); return o;
  };
  const vdotOn = d => info(d).v;
  const band = p => p < P.E ? 'E' : p < P.M ? 'M' : p < P.T ? 'T' : p < P.I ? 'I' : 'R';
  const raceBy = new Map(races.map(r => [r.date, r]));
  const raceFor = d => raceBy.get(d) || raceBy.get(addDays(d, 1));
  return { P, races, vdotOn, vdotInfo: info, band, raceFor };
}

// Classify one run from its laps. isBest: this run is the closest-distance match for a race on that date.
// Returns the run row, its work reps, and what it adds to the day, or null for scraps.
export function classifyRun(v, C, isBest) {
  const { P, vdotOn, band, raceFor } = C;
  const reps = [], splits = [], add = { miles: 0, meters: 0, beats: 0, m_mi: 0, t_mi: 0, i_mi: 0, r_mi: 0, pts: 0, q_pts: 0, race_pts: 0 };
  const o = add;
    let d = v.date; const mi = v.meters / MI, t = v.t; if (mi < 0.3 || t < 120) return null;
    const VI = C.vdotInfo(d), V = VI.v, hr = v.hr || 0, tread = v.tread;
    const laps = [];
    for (const l of v.laps) { const ld = l.d / MI, lt = l.t; if (lt < 30 || ld < 0.03) continue; const pace = lt / ld, pct = vo2(MI / pace * 60) / V; laps.push({ d: ld, t: lt, pace, pct, b: band(pct), hr: l.hr || 0, temp: l.temp }); }
    const rr = raceFor(d); let isRace = false;
    if (rr && isBest && Math.abs(mi - rr.distance_mi) < Math.max(0.6, 0.2 * rr.distance_mi)) { isRace = true; d = rr.date; }
    const re = x => { x.pace = x.t / x.d; x.pct = vo2(MI / x.pace * 60) / V; };
    let segs = [];
    for (const l of laps) {
      const m = segs[segs.length - 1];
      if (m && l.b === m.b && ['T', 'M', 'E'].includes(l.b)) { const tt = m.t + l.t; m.hr = tt ? (m.hr * m.t + l.hr * l.t) / tt : 0; m.d += l.d; m.t = tt; re(m); if (l.temp != null) m.temp = m.temp == null ? l.temp : (m.temp + l.temp) / 2; }
      else segs.push({ ...l });
    }
    segs.forEach(x => { x.slow = 0; });
    const joined = [];
    for (let i = 0; i < segs.length;) {
      let x = segs[i];
      if (x.b === 'M' && x.pct <= P.MMAX && i + 2 < segs.length && segs[i + 1].b === 'E' && segs[i + 1].t < 240 && segs[i + 2].b === 'M' && x.d >= M_MIN_MI && segs[i + 2].d >= M_MIN_MI) {
        const y = segs[i + 2], tt = x.t + y.t; x = { ...x, hr: (x.hr * x.t + y.hr * y.t) / tt, d: x.d + y.d, t: tt }; re(x); joined.push(x, segs[i + 1]); i += 3; continue;
      }
      joined.push(x); i++;
    }
    segs = joined;
    // Rep length decides I vs R, not pace alone (Daniels: R reps last up to ~2 min, I reps 2-5 min). An 800 run a little
    // faster than I pace is still an interval rep, and a bout over 6 min sitting nearer T pace than vVO2max is a cruise rep.
    // Without this, a session of 800s plus a few 200s, or tempo miles on a slightly stale VDOT, scored as all-R.
    const iMid = (P.T + P.I) / 2;
    segs.forEach(x => {
      if (x.b === 'R' && x.t > REP_MAX_S) x.b = 'I';
      if (x.b === 'I' && x.t >= I_MAX_S && x.pct < iMid) x.b = 'T';
    });
    // A short rep in an interval session run at about the session's I pace is part of the I set (the last rep of a ladder
    // or cut-down), not R: R needs a clear step up in speed. With 2+ I reps of 2 min or more, an R-band rep no more than 5% faster than their
    // average pace counts as I. 200s run well above I pace after 800s stay R.
    const iReps = segs.filter(x => x.b === 'I' && x.t >= REP_MAX_S); // the set's anchor: real I reps of 2+ min, not short bits
    if (iReps.length >= 2) { const iPace = iReps.reduce((a, x) => a + x.t, 0) / iReps.reduce((a, x) => a + x.d, 0); segs.forEach(x => { if (x.b === 'R' && x.pace >= iPace * (1 - CUT_TOL)) x.b = 'I'; }); }
    const hasWork = segs.some(x => ['T', 'I', 'R'].includes(x.b));
    // M is decided by pace against VDOT and a minimum length: a steady bout of about 2 mi or more in the M band is M, in any run,
    // with or without other work. Shorter M-pace bits are E, except ones close to T pace (above MMAX) in a work session,
    // which are slow T reps.
    segs.forEach(x => { if (x.b !== 'M') return; if (x.d >= M_MIN_MI) return; if (hasWork && x.pct > P.MMAX) { x.b = 'T'; x.slow = 1; } else x.b = 'E'; });
    const mins = {}, pts = {}; 'MTIR'.split('').forEach(b => { mins[b] = segs.filter(x => x.b === b).reduce((a, x) => a + x.t, 0) / 60; pts[b] = mins[b] * PF[b]; });
    const ok = { T: mins.T >= 12, I: mins.I >= 8, R: mins.R >= 3, M: mins.M > 0 };
    const cand = 'MTIR'.split('').filter(b => ok[b]);
    const typ = isRace ? 'Race' : cand.length ? cand.reduce((m, b) => pts[b] > pts[m] ? b : m, cand[0]) : 'E';
    const work = [];
    if (typ === 'Race') work.push(rr.race + ', ' + rr.time);
    else if (typ !== 'E') 'MTIR'.split('').forEach(b => { const xs = segs.filter(x => x.b === b); if (!xs.length) return; const dd = xs.reduce((a, x) => a + x.d, 0), tt = xs.reduce((a, x) => a + x.t, 0); work.push(b + ' ' + xs.length + 'x' + (dd / xs.length).toFixed(2) + ' mi @ ' + fp(tt / dd)); });
    if (typ !== 'E' && typ !== 'Race') {
      const cnt = {};
      segs.forEach(x => { if (x.b === 'E') return; cnt[x.b] = (cnt[x.b] || 0) + 1; const n = cnt[x.b]; reps.push({ rep_id: v.id + '_' + reps.length, run_id: v.id, date: d, session: typ, band: x.b, rep_no: n, dist_mi: r2(x.d), pace: fp(x.pace), pace_s: Math.round(x.pace * 10) / 10, hr: x.hr ? Math.round(x.hr) : '', mpb: x.hr ? Math.round((MI / x.pace * 60) / x.hr * 1000) / 1000 : '', temp: x.temp != null ? Math.round(x.temp * 10) / 10 : '', first: n === 1 ? 1 : 0, slow_t: x.slow, slow: x.slow ? 'yes' : '', treadmill: tread }); });
    }
    let ep = '', eps = '', eh = '', em = '';
    if (typ === 'E' && !tread && mi >= 4 && v.easy) { const pace = v.easy.t / (v.easy.d / MI), hh = v.easy.h / v.easy.t; ep = fp(pace); eps = Math.round(pace); eh = Math.round(hh); em = Math.round((v.easy.d / v.easy.t * 60) / hh * 1000) / 1000; }
    // Quality laps (T pace and faster) for the load model: seconds, avg HR, and intensity from pace as a fraction of VO2 reserve
    // (capped at 1.1). HR lags on short reps, so HR alone scored an 800s session at ~60% of COROS while steady runs matched.
    const ql = isRace ? '' : laps.filter(l => l.pct >= 0.85).map(l => Math.round(l.t) + ',' + Math.round(l.hr || 0) + ',' + Math.min(1.1, (vo2(MI / l.pace * 60) - 3.5) / (V - 3.5)).toFixed(3)).join(';');
    const run = { id: v.id, date: d, type: typ, miles: mi.toFixed(2), avg_pace: fp(t / mi), avg_pace_s: Math.round(t / mi), avg_hr: hr || '', easy_pace: ep, easy_pace_s: eps, easy_hr: eh, easy_mpb: em, work: work.join('; '), treadmill: tread, vdot: Math.round(V * 10) / 10, vdot_src: VI.src, qlaps: ql };
    o.miles += mi; o.meters += mi * MI; o.beats += hr * t / 60;
    if (typ === 'Race') { const rp = t / 60 * raceRate(mi); o.race_pts += rp; o.pts += rp; }
    else { let wmin = 0, q = 0; if (typ !== 'E') 'MTIR'.split('').forEach(b => { o[b.toLowerCase() + '_mi'] += segs.filter(x => x.b === b).reduce((a, x) => a + x.d, 0); wmin += mins[b]; q += pts[b]; }); o.q_pts += q; o.pts += q + Math.max(0, t / 60 - wmin) * 0.2; }
    if (typ === 'Race' && v.splits && mi > 25) v.splits.forEach(s => splits.push({ race: rr.race, split: SPLIT_NAMES[s.i], split_idx: s.i, pace_s: Math.round(s.pace * 10) / 10, pace: fp(s.pace), hr: s.hr ? Math.round(s.hr * 10) / 10 : '' }));
  return { date: d, run, reps, add, splits };
}

// Build every dataset the hub reads.
export function buildAll({ acts, runsRaw, races: raceInput, settings }) {
  const items = runsRaw.slice().sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const hist = items.map(v => ({ date: v.date, meters: v.meters, t: v.t, tread: v.tread, hrp: (v.laps || []).filter(l => l.t >= 180 && l.d > 0 && l.hr > 0).map(l => [l.d / l.t * 60, l.hr, l.t]) }));
  const C = classCtx(settings, raceInput, hist, estMaxHr(settings, acts)); const { races, raceFor } = C;
  const best = new Map();
  items.forEach(v => { const rr = raceFor(v.date); if (!rr) return; const diff = Math.abs(v.meters / MI - rr.distance_mi); const b = best.get(rr.date); if (!b || diff < b[0]) best.set(rr.date, [diff, v.id]); });
  const runs = [], reps = [], daily = new Map(), splits = [];
  const day = d => { if (!daily.has(d)) daily.set(d, emptyDay(d)); return daily.get(d); };
  for (const v of items) {
    const rr = raceFor(v.date); const x = classifyRun(v, C, !!rr && (best.get(rr.date) || [])[1] === v.id); if (!x) continue;
    runs.push(x.run); reps.push(...x.reps); splits.push(...x.splits);
    const o = day(x.date); for (const k in x.add) o[k] += x.add[k];
  }
  const start = runs.length ? runs.reduce((m, r) => r.date < m ? r.date : m, runs[0].date) : null;
  acts.forEach(a => { if (a.sport === 'training' && (!start || a.date >= start)) day(a.date).lifts += 1; });
  if (daily.size) { const keys = [...daily.keys()].sort(); for (let d = keys[0]; d <= keys[keys.length - 1]; d = addDays(d, 1)) day(d); }
  const D = [...daily.values()].sort((a, b) => a.date < b.date ? -1 : 1).map(r => { const o = { ...r }; Object.keys(o).forEach(k => { if (k !== 'date' && k !== 'lifts') o[k] = r2(o[k]); }); return o; });
  runs.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  const activities = acts.slice().sort((a, b) => (a.date + a.start) < (b.date + b.start) ? -1 : 1);
  return { runs, reps, daily: D, marathon_splits: splits, activities, races, blocks: buildBlocks(races, runs, reps, D) };
}

// 16-week build blocks into each goal race (races marked goal, else every marathon).
function buildBlocks(races, runs, reps, daily) {
  let goals = races.filter(r => r.goal); if (!goals.length) goals = races.filter(r => r.distance_mi > 25);
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const wmean = (xs, v, w) => { const W = xs.reduce((a, x) => a + w(x), 0); return W ? xs.reduce((a, x) => a + v(x) * w(x), 0) / W : null; };
  return goals.map(g => {
    const a = addDays(g.date, -112), z = addDays(g.date, -1);
    const D = daily.filter(r => r.date >= a && r.date <= z); const R = runs.filter(r => r.date >= a && r.date <= z); const T = reps.filter(r => r.date >= a && r.date <= z && r.band === 'T' && !r.treadmill);
    if (!D.length) return null;
    const tot = D.reduce((s, r) => s + r.miles, 0); const wk = new Map(); D.forEach(r => { const t = Date.parse(r.date + 'T00:00:00Z'); const k = (new Date(t).getUTCDay() + 6) % 7; const m = isoDay(new Date(t - k * 864e5)); wk.set(m, (wk.get(m) || 0) + r.miles); });
    const sum = k => r2(D.reduce((s, r) => s + r[k], 0)); const q = sum('m_mi') + sum('t_mi') + sum('i_mi') + sum('r_mi');
    const tp = wmean(T, x => x.pace_s, x => x.dist_mi), th = wmean(T.filter(x => x.hr), x => +x.hr, x => x.dist_mi), tm = wmean(T.filter(x => x.mpb), x => +x.mpb, x => x.dist_mi);
    const L = R.filter(r => +r.miles >= 14 && r.type !== 'Race'); const E = R.filter(r => r.easy_pace_s);
    const ep = mean(E.map(r => +r.easy_pace_s));
    return { block: g.race, window: a + ' to ' + z, avg_weekly_mi: Math.round(tot / 16 * 10) / 10, peak_week_mi: Math.round(Math.max(0, ...wk.values())), t_sessions: R.filter(r => r.type === 'T').length, i_sessions: R.filter(r => r.type === 'I').length, r_sessions: R.filter(r => r.type === 'R').length, m_sessions: R.filter(r => r.type === 'M').length, t_pace: tp ? fp(tp) : '', t_pace_s: tp ? Math.round(tp * 10) / 10 : '', t_hr: th ? Math.round(th) : '', t_mpb: tm ? Math.round(tm * 1000) / 1000 : '', m_miles: sum('m_mi'), t_miles: sum('t_mi'), i_miles: sum('i_mi'), r_miles: sum('r_mi'), quality_share: tot ? Math.round(q / tot * 1000) / 1000 : 0, quality_pct: tot ? Math.round(q / tot * 100) + '%' : '0%', runs_16plus: R.filter(r => +r.miles >= 16).length, long_pace: L.length ? fp(mean(L.map(r => +r.avg_pace_s))) : '', long_hr: L.filter(r => r.avg_hr).length ? Math.round(mean(L.filter(r => r.avg_hr).map(r => +r.avg_hr))) : '', easy_pace: ep ? fp(ep) : '', easy_hr: E.filter(r => r.easy_hr).length ? Math.round(mean(E.map(r => +r.easy_hr).filter(Boolean))) : '', easy_mpb: E.length ? Math.round(mean(E.map(r => +r.easy_mpb).filter(Boolean)) * 1000) / 1000 : '', lifts_per_wk: Math.round(D.reduce((s, r) => s + r.lifts, 0) / 16 * 10) / 10 };
  }).filter(Boolean);
}

// Full detail for one activity (the session view): per-second streams, laps, session totals, strength sets.
export function parseDetail(bytes) {
  let messages;
  try {
    const stream = Stream.fromByteArray(bytes);
    if (!Decoder.isFIT(stream)) return null;
    ({ messages } = new Decoder(stream).read({ convertDateTimesToDates: true, includeUnknownData: false, applyScaleAndOffset: true, expandSubFields: true, expandComponents: true, convertTypesToStrings: true }));
  } catch (e) { return null; }
  const sess = (messages.sessionMesgs || [])[0] || {};
  const num = v => (v == null || Number.isNaN(+v)) ? null : +v;
  const recs = (messages.recordMesgs || []).filter(r => r.timestamp);
  const t0 = recs.length ? recs[0].timestamp.getTime() / 1000 : 0;
  // columns: t (s from start), dist (m), hr, speed (m/s), alt (m), cad (spm), power (W), temp (C), lat, lon
  const S = { t: [], dist: [], hr: [], speed: [], alt: [], cad: [], power: [], temp: [], lat: [], lon: [] };
  for (const r of recs) {
    S.t.push(Math.round(r.timestamp.getTime() / 1000 - t0)); S.dist.push(num(r.distance)); S.hr.push(num(r.heartRate));
    S.speed.push(num(r.enhancedSpeed != null ? r.enhancedSpeed : r.speed)); S.alt.push(num(r.enhancedAltitude != null ? r.enhancedAltitude : r.altitude));
    const c = num(r.cadence); S.cad.push(c == null ? null : (String(sess.sport) === 'running' ? c * 2 + (num(r.fractionalCadence) || 0) * 2 : c));
    S.power.push(num(r.power)); S.temp.push(num(r.temperature));
    S.lat.push(r.positionLat != null ? r.positionLat * (180 / 2147483648) : null); S.lon.push(r.positionLong != null ? r.positionLong * (180 / 2147483648) : null);
  }
  for (const k of Object.keys(S)) if (k !== 't' && !S[k].some(v => v != null && v !== 0)) delete S[k];
  const laps = (messages.lapMesgs || []).map(l => ({ start: l.startTime ? Math.round(l.startTime.getTime() / 1000 - t0) : null, d: num(l.totalDistance), t: num(l.totalTimerTime), hr: num(l.avgHeartRate), maxHr: num(l.maxHeartRate), cad: num(l.avgRunningCadence || l.avgCadence), power: num(l.avgPower), asc: num(l.totalAscent), intensity: l.intensity || '' }));
  const sets = (messages.setMesgs || []).map(s => ({ start: s.startTime ? Math.round(s.startTime.getTime() / 1000 - t0) : null, dur: num(s.duration), reps: num(s.repetitions), kg: num(s.weight), type: s.setType || '', cat: Array.isArray(s.category) ? s.category.join(',') : (s.category || '') }));
  const session = { sport: String(sess.sport || ''), sub: String(sess.subSport || ''), start: sess.startTime ? sess.startTime.toISOString() : '', dist: num(sess.totalDistance), timer: num(sess.totalTimerTime), elapsed: num(sess.totalElapsedTime), hr: num(sess.avgHeartRate), maxHr: num(sess.maxHeartRate), asc: num(sess.totalAscent), desc: num(sess.totalDescent), kcal: num(sess.totalCalories), cad: (v => v && String(sess.sport) === 'running' && v < 120 ? v * 2 : v)(num(sess.avgRunningCadence || sess.avgCadence)), power: num(sess.avgPower), te: num(sess.totalTrainingEffect), ate: num(sess.totalAnaerobicTrainingEffect) };
  return { session, streams: S, laps, sets };
}
