(function () {
  const { cleanAxis, measure, fail, tipFor, showTip, esc, legend, h, fmtD, hms, grid } = window.RF;
  const $ = id => document.getElementById(id);
  const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ORDER = ['Pull-ups', 'Overhead press (SA)', 'Push-ups', 'Dips', 'Rows', '2H curls'];
  const SHORT = { 'Pull-ups': 'Pull-ups', 'Overhead press (SA)': 'OHP', 'Push-ups': 'Push-ups', 'Dips': 'Dips', 'Rows': 'Rows', '2H curls': 'Curls' };
  const { today, addDays, monday } = window.RF;
  const tile = (lab, text, unit, det, cls) => h('div', { class: 'st' }, h('span', { class: 'lab', text: lab }), h('span', { class: 'val' }, h('span', { text }), unit ? h('small', { text: unit }) : null), h('span', { class: 'det' + (cls ? ' ' + cls : ''), text: det || '' }));
  const n1 = v => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
  let range = '182', openLift = null, limit = 40, year = null;

  // ---------- data ----------
  let cache = null, cacheVer = -1;
  // One row per exercise per session from lift_sets (sets logged in Griffin plus the older lifting log), grouped into the familiar lift families.
  const GROUP = { 'pullups': 'Pull-ups', 'weighted-pull-ups': 'Pull-ups', 'ring-dips': 'Dips', 'weighted-ring-dips': 'Dips', 'bench-dips': 'Dips', 'weighted-bench-dip': 'Dips',
    'pushups': 'Push-ups', 'ring-push-up': 'Push-ups', 'decline-ring-push-up': 'Push-ups', 'weighted-decline-push-up-kb-handles': 'Push-ups', 'push-ups-close-triceps-position': 'Push-ups',
    'single-arm-kettlebell-overhead-press': 'Overhead press (SA)', 'ring-row': 'Rows', 'one-arm-kettlebell-row': 'Rows', 'one-arm-dumbbell-row': 'Rows', 'two-hand-kettlebell-curl': '2H curls' };
  const LEGM = ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'];
  const LPx = () => (window.RFLiftPlan && window.RFLiftPlan._) || null;
  const isLeg = id => { const I = LPx(); const x = I ? I.ex(id) : null; return !!(x && x.pri && x.pri.some(m => LEGM.includes(m))); };
  const bwEx = id => { const I = LPx(); const x = I ? I.ex(id) : null; return !x || ['body only', 'rings', 'other'].includes(x.eq) || /pull-?up|push-?up|dip|ring/.test(id); };
  const lbs = v => (Math.round(v * 10) / 10).toString().replace(/\.0$/, '');
  // One naming scheme for every variation, old log and new: "72 lb", "+35 lb", "Ring +12 lb", "Bodyweight".
  const tidy = t => String(t || '').replace(/\([^)]*\)/g, '').replace(/(\d)\s*(lb|lbs)\b/gi, '$1 lb').replace(/\bBW\b(?! finish)/g, 'Bodyweight').replace(/\s+/g, ' ').trim()
    .replace(/^Bodyweight \/ ring rows$/i, 'Ring rows').replace(/^Bench \/ seated$/i, 'Bench').replace(/^Diamond$/i, 'Diamond');
  const FAM = { 'ring-push-up': 'Ring', 'decline-ring-push-up': 'Decline ring', 'weighted-decline-push-up-kb-handles': 'Decline KB handle', 'push-ups-close-triceps-position': 'Diamond', 'pushups': 'Floor',
    'ring-dips': 'Ring', 'weighted-ring-dips': 'Ring', 'bench-dips': 'Bench', 'weighted-bench-dip': 'Bench', 'ring-row': 'Ring rows', 'one-arm-kettlebell-row': 'KB', 'one-arm-dumbbell-row': 'DB' };
  function seriesOf(f, top) {
    const fam = FAM[f.ex] || '';
    let v;
    if (f.src === 'csv' || f.variant) v = tidy(f.variant) || 'Logged';
    else { const t = +top || 0; const ld = bwEx(f.ex) ? (t ? '+' + lbs(t) + ' lb' : '') : (t ? lbs(t) + ' lb' : ''); v = (fam + ' ' + ld).trim() || 'Bodyweight'; }
    if (fam.length <= 2 && fam && !v.startsWith(fam)) v = fam + ' ' + v; // KB / DB rows share the Rows card
    return v;
  }
  // Working sets: the sets within 90% of the day's top load, so ramp-up sets (95, 115, 135 on the way to 155) don't inflate the total.
  function working(f) {
    const reps = String(f.per || '').split(',').map(Number).filter(n => n > 0);
    const loads = String(f.loads || '').split(',').map(Number);
    if (!loads.length || loads.length !== reps.length || !Math.max(...loads)) return { total: +f.reps, detail: f.per || '', top: +f.top_lb || 0 };
    const top = Math.max(...loads); const keep = reps.map((r, i) => ({ r, l: loads[i] })).filter(x => x.l >= top * 0.9);
    const same = keep.every(x => x.l === top);
    return { total: keep.reduce((a, x) => a + x.r, 0), detail: keep.map(x => same ? String(x.r) : x.r + '@' + lbs(x.l)).join(', '), top };
  }
  // Barbell, Smith, dumbbell, machine and cable lifts: track the top weight, with every set shown, so a heavier bar reads as progress.
  const WEQ = ['barbell', 'e-z curl bar', 'dumbbell', 'machine', 'cable'];
  const weightMode = id => { if (GROUP[id]) return false; const I = LPx(); const x = I ? I.ex(id) : null; return !!(x && (WEQ.includes(x.eq) || /smith/.test(id))); };
  function weightRow(f) {
    const reps = String(f.per || '').split(',').map(Number), loads = String(f.loads || '').split(',').map(Number);
    const sets = reps.map((r, i) => ({ r, l: loads[i] || 0 })).filter(x => x.r > 0);
    const top = Math.max(0, ...sets.map(x => x.l)) || +f.top_lb || 0; const atTop = sets.filter(x => x.l === top); const best = atTop.length ? Math.max(...atTop.map(x => x.r)) : 0;
    return { date: f.date, lift: f.name, series: 'Top weight', total: top, unit: 'lb', top_reps: best, detail: sets.map(x => x.r + '@' + lbs(x.l)).join(', '), form_note: f.form || '', ex: f.ex, src: f.src, score: top + best / 1000 };
  }
  // Bodyweight-style lifts logged with different loads in one session (6@35, 6@35, 6@53): one row per load.
  function byLoad(f) {
    if (!bwEx(f.ex) || f.variant) return [f];
    const reps = String(f.per || '').split(',').map(Number), loads = String(f.loads || '').split(',').map(Number);
    if (loads.length !== reps.length || new Set(loads).size < 2) return [f];
    const g = new Map(); reps.forEach((r, i) => { if (!(r > 0)) return; const l = loads[i] || 0; if (!g.has(l)) g.set(l, []); g.get(l).push(r); });
    return [...g.entries()].map(([l, rs]) => ({ ...f, reps: rs.reduce((a, b) => a + b, 0), per: rs.join(','), loads: rs.map(() => l).join(','), top_lb: l }));
  }
  function model() {
    if (cache && cacheVer === dash.version() && cache.strength.sig === bwModel().sig) return cache;
    const S = dash.data('lift_sets'), G = dash.data('lift_legs'), A = dash.data('activities');
    if (!S || S.status === 'loading' || A.status === 'loading' || G.status === 'loading') return null;
    const facts = (S.data || []).filter(f => f.date && !+f.warmup);
    const lifts = facts.filter(f => !+f.assumed && +f.reps > 0 && !isLeg(f.ex)).flatMap(f => weightMode(f.ex) ? [f] : byLoad(f)).map(f => { if (weightMode(f.ex)) return weightRow(f); const w = working(f); return { date: f.date, lift: GROUP[f.ex] || f.name, series: seriesOf(f, w.top), total: w.total, detail: w.detail, form_note: f.form || '', ex: f.ex, src: f.src }; })
      // Same lift logged twice in a day (e.g. two bench entries): keep the heavier one.
      .reduce((m, r) => { const k = r.date + '|' + r.lift + '|' + r.ex + (bwEx(r.ex) ? '|' + r.series : ''); const o = m.get(k); if (!o || (r.unit === 'lb' ? r.score > o.score : ((parseFloat(r.series.replace(/[^\d.]/g, '')) || 0) > (parseFloat(o.series.replace(/[^\d.]/g, '')) || 0) || (r.series === o.series && r.total > o.total)))) m.set(k, r); return m; }, new Map());
    const liftsArr = [...lifts.values()].sort((a, b) => a.date.localeCompare(b.date));
    const legFacts = facts.filter(f => isLeg(f.ex));
    const legs = new Map((G.data || []).map(r => [r.date, r]));
    // Legs from sets logged in Griffin (or the leg log, already inside lift_sets).
    d3.group(legFacts, f => f.date).forEach((rows, d) => { legs.set(d, { date: d, legs_trained: '1', leg_detail: rows.map(f => f.name + (f.load ? ' ' + String(f.load).replace(/ lb$/, '') : '') + (+f.reps ? ' ' + (f.per || f.reps) : '')).join(', ') }); });
    const acts = (A.data || []).filter(a => a.sport === 'training');
    const known = ORDER.slice(); const byLift = new Map(); known.forEach(k => byLift.set(k, []));
    liftsArr.forEach(r => { if (!byLift.has(r.lift)) byLift.set(r.lift, []); byLift.get(r.lift).push(r); });
    // Other exercises (dumbbell curls, presses you add later) get their own cards once they have 2+ sessions, most recent first.
    const extra = [...byLift.keys()].filter(k => !known.includes(k) && byLift.get(k).length >= 2).sort((a, b) => byLift.get(b).slice(-1)[0].date.localeCompare(byLift.get(a).slice(-1)[0].date));
    const order = known.concat(extra);
    const series = new Map(); byLift.forEach((rows, k) => { const s = []; rows.forEach(r => { if (!s.includes(r.series)) s.push(r.series); }); series.set(k, s); });
    const best = new Map(); liftsArr.forEach(r => { const k = r.lift + '|' + r.series; const v = r.score != null ? r.score : r.total; const b = best.get(k); r.pr = b == null || v > b; if (r.pr) best.set(k, v); });
    const sess = new Map(); const get = d => { if (!sess.has(d)) sess.set(d, { date: d, act: null, lifts: [], legs: null }); return sess.get(d); };
    acts.forEach(a => { const s = get(a.date); if (!s.act || +a.duration_s > +s.act.duration_s) s.act = a; });
    liftsArr.forEach(r => get(r.date).lifts.push(r));
    legs.forEach((r, d) => { get(d).legs = r; });
    const sessions = [...sess.values()].sort((a, b) => b.date.localeCompare(a.date));
    // A session counts when the watch saw it or sets were logged.
    const days = sessions.filter(s => s.act || s.lifts.length || (s.legs && +s.legs.legs_trained && legFacts.some(f => f.date === s.date))).map(s => s.date);
    const logEnd = facts.length ? facts.reduce((m, f) => f.date > m ? f.date : m, '') : null;
    const strength = strengthModel(facts.filter(f => !+f.assumed && +f.reps > 0 && !isLeg(f.ex)), skey);
    cache = { lifts: liftsArr, byLift, series, sessions, acts, legs, logEnd, order, days, strength, status: S.status === 'error' ? 'error' : 'ok' }; cacheVer = dash.version();
    return cache;
  }

  // ---------- strength score ----------
  // Every set is scored as an estimated one-rep max (Epley: load × (1 + reps / 30)), with the share of bodyweight a move lifts counted in the load.
  // So a bodyweight dip and a +12 lb dip land on one scale, and a day with one or two sets is judged by its best set, not by its total reps.
  // Each session is compared with the best session of the 4 weeks before it. Lifts with fewer than 3 sessions are still building that baseline.
  const MIN_SESS = 3, BASE_DAYS = 28, BW_DEFAULT = 165, BW_WIN = 14;
  const bodyLb = () => { const s = (window.GriffinStore && GriffinStore.settings()) || {}; return +s.bw_lb > 0 ? +s.bw_lb : 0; };
  // Dated bodyweight: scale weights from the food log (nutrition/days, including the MacroFactor and Cronometer imports) and the COROS profile weight saved on each refresh.
  function bwPoints() {
    const pts = new Map();
    ((((window.GriffinStore && GriffinStore.settings()) || {}).bw_log) || []).forEach(x => { if (x && x.date && +x.lb > 0) pts.set(x.date, { date: x.date, lb: +x.lb, src: 'COROS' }); });
    const N = window.dash && dash.data('nday'); ((N && N.data) || []).forEach(d => { const k = d.date || d.id; if (k && +d.weight > 0) pts.set(k, { date: k, lb: +d.weight, src: 'weight log' }); }); // a scale weigh-in beats the profile value on the same day
    return [...pts.values()].sort((a, b) => a.date.localeCompare(b.date));
  }
  // Weight for a date: the average of weigh-ins in the 14 days up to it (smooths day-to-day water swings), else the last one before it,
  // else the first one on record (sessions before your first weigh-in), else Profile bodyweight, else 165 lb.
  function bwModel() {
    const P = bwPoints(); const fixed = bodyLb() || BW_DEFAULT;
    const at = d => {
      if (!P.length) return fixed;
      const from = addDays(d, -BW_WIN); const win = P.filter(p => p.date > from && p.date <= d);
      if (win.length) return Math.round(win.reduce((a, p) => a + p.lb, 0) / win.length * 10) / 10;
      const prior = P.filter(p => p.date <= d); return (prior.length ? prior[prior.length - 1] : P[0]).lb;
    };
    const last = P[P.length - 1];
    return { at, points: P.length, latest: P.length ? at(today()) : fixed, from: P.length ? P[0].date : null, src: P.length ? [...new Set(P.map(p => p.src))].join(' and ') : (bodyLb() ? 'profile' : 'default'), sig: P.length + ':' + (last ? last.date + last.lb : '') + ':' + fixed };
  }
  // Strength is tracked per lift and base variation (ring dips and bench dips apart), with bodyweight and weighted sets of that variation together.
  const skey = f => (GROUP[f.ex] || f.name || f.ex) + '|' + (FAM[f.ex] || '');
  const bwShare = id => /bench-dip/.test(id) ? 0.5 : /pull-?ups?|chin|dip|muscle-?up/.test(id) ? 1 : /decline.*push|push.*decline/.test(id) ? 0.7 : /push-?ups?/.test(id) ? 0.65 : /row/.test(id) ? 0.5 : 0.65;
  const e1rm = (load, reps) => reps > 1 ? load * (1 + reps / 30) : load;
  // A logged exercise row -> its sets, each with added load, total load moved, and est. 1RM.
  function setsOf(f, bw) {
    const reps = String(f.per || '').split(',').map(Number); const loads = String(f.loads || '').split(',').map(v => v === '' ? NaN : Number(v));
    const list = reps.length && reps.some(r => r > 0) ? reps : [+f.reps || 0];
    const BW = bwEx(f.ex); const bwlb = BW ? bw.at(f.date) : 0; const base = BW ? bwlb * bwShare(f.ex) : 0;
    return list.map((r, i) => { const add = Math.max(0, Number.isFinite(loads[i]) ? loads[i] : (+f.top_lb || 0)); return { r, add, bw: BW, bwlb, est: e1rm(base + add, r) }; }).filter(s => s.r > 0);
  }
  const setTxt = s => s.r + ' × ' + (s.bw ? (s.add ? '+' + lbs(s.add) + ' lb' : 'BW') : lbs(s.add) + ' lb');
  const bwNote = SM => { const m = SM.bwm; return m.points ? 'Bodyweight moves use your weight on each day, from your ' + m.src + ' (' + m.points + ' weigh-ins since ' + fmtD(m.from, '%-d %b %Y') + '; now about ' + m.latest + ' lb).' : m.src === 'profile' ? 'Bodyweight moves use ' + m.latest + ' lb from your profile.' : 'Bodyweight moves assume ' + m.latest + ' lb until a weight comes in from COROS or your food log, or you add one in Settings, Profile.'; };
  // "Ring · BW, +12 lb", "+35 lb", "Bench · +44 lb": the base variation, then each load used that day, lightest first.
  function varLabel(r) {
    const loads = [...new Set(r.sets.map(s => (s.bw ? 1 : 0) + ':' + s.add))].map(k => { const [b, a] = k.split(':'); return { b: +b, a: +a }; }).sort((x, y) => x.a - y.a);
    const txt = loads.map(l => l.b ? (l.a ? '+' + lbs(l.a) : 'BW') : lbs(l.a)); const any = loads.some(l => l.a);
    const ld = txt.join(', ') + (any ? ' lb' : '');
    return (r.vbase ? r.vbase + ' · ' : '') + (ld === 'BW' && !r.vbase ? 'Bodyweight' : ld);
  }
  function strengthModel(F, keyOf, bwIn) {
    const bw = bwIn ? { at: () => bwIn, latest: bwIn, points: 0, src: 'given', sig: 'x' + bwIn } : bwModel();
    const by = new Map();
    F.forEach(f => { const k = keyOf(f); const ss = setsOf(f, bw); if (!ss.length) return; if (!by.has(k)) by.set(k, new Map()); const days = by.get(k); const d = days.get(f.date) || { date: f.date, lift: k, family: k.split('|')[0], vbase: k.split('|')[1] || '', sets: [], vars: new Set(), form: '' };
      ss.forEach(s => d.sets.push(s)); const v = seriesOf(f, Math.max(...ss.map(s => s.add))); d.vars.add(/\d|Bodyweight|Logged/.test(v) || !bwEx(f.ex) ? v : v + ' BW'); if (f.form) d.form = f.form; days.set(f.date, d); });
    const out = new Map();
    by.forEach((days, k) => {
      const rows = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
      rows.forEach((r, i) => {
        const top = r.sets.reduce((m, s) => s.est > m.est ? s : m, r.sets[0]); r.score = Math.round(top.est); r.top = top; r.bwlb = top.bwlb; r.best = setTxt(top); r.detail = r.sets.map(setTxt).join(', '); r.variation = varLabel(r);
        const prior = rows.slice(0, i).filter(p => p.date >= addDays(r.date, -BASE_DAYS));
        r.base = prior.length ? Math.max(...prior.map(p => p.score)) : (i ? rows[i - 1].score : null); // nothing in the last 4 weeks: compare with the last session
        r.n = i + 1; r.building = r.n < MIN_SESS; r.pct = r.base && !r.building ? (r.score - r.base) / r.base * 100 : null;
        r.pr = !rows.slice(0, i).some(p => p.score >= r.score);
      });
      out.set(k, { rows, building: rows.length < MIN_SESS, n: rows.length });
    });
    return { by: out, bw: bw.latest, bwm: bw, sig: bw.sig };
  }
  const sColor = (M, lift, s) => { const C = dash.colors; const i = (M.series.get(lift) || []).indexOf(s); return C[(i < 0 ? 0 : i) % C.length]; };
  const fromDate = M => { if (range === '0') return '0000'; if (range === 'ytd') return today().slice(0, 4) + '-01-01'; return addDays(today(), -+range); };

  // ---------- hero ----------
  function hero(M) {
    const el = $('lx-hero'); if (!el) return;
    const y = today().slice(0, 4), py = String(+y - 1), md = today().slice(5);
    const cur = M.acts.filter(a => a.date.startsWith(y)).length, prev = M.acts.filter(a => a.date.startsWith(py) && a.date.slice(5) <= md).length;
    const l4 = M.acts.filter(a => a.date > addDays(today(), -28)).length;
    const lastOf = k => { const r = M.byLift.get(k) || []; return r[r.length - 1]; };
    const pu = lastOf('Pull-ups'), oh = lastOf('Overhead press (SA)');
    const ch = prev ? Math.round((cur - prev) / prev * 100) : null;
    el.replaceChildren(
      tile('Sessions this year', String(cur), '', ch == null ? '' : (ch >= 0 ? '+' : '') + ch + '% vs ' + py + ' to date', ch == null ? '' : ch >= 0 ? 'up' : 'down'),
      tile('Last 4 weeks', n1(l4 / 4), '/wk', l4 + ' sessions'),
      pu ? tile('Pull-ups', String(pu.total), 'reps', pu.series + ' · ' + fmtD(pu.date, '%-d %b')) : tile('Pull-ups', '—'),
      oh ? tile('Overhead press', String(oh.total), 'reps', oh.series + ' · ' + fmtD(oh.date, '%-d %b')) : tile('Overhead press', '—'));
    const avg = M.acts.filter(a => a.date.startsWith(y)); const mins = avg.length ? d3.mean(avg, a => +a.duration_s) / 60 : 0;
    $('lx-lede').textContent = cur + ' strength sessions in ' + y + ', about ' + Math.round(mins) + ' minutes each.' + (M.logEnd ? ' Sets logged through ' + fmtD(M.logEnd, '%-d %b') + '.' : '');
  }

  // ---------- progress ----------
  // Charts the strength score (est. 1RM, bodyweight included) per lift, with the rolling 4-week best as a dashed reference.
  const pctTxt = p => Math.round(p) === 0 ? 'Level' : (p >= 0 ? '+' : '−') + Math.abs(Math.round(p)) + '%';
  // A lift's strength series: the variation you trained most recently leads; older variations (bench dips before ring dips) show faintly.
  function fam(M, k) {
    const all = [...M.strength.by.entries()].filter(([key]) => key.split('|')[0] === k).map(([, S]) => S); if (!all.length) return null;
    all.sort((a, b) => b.rows[b.rows.length - 1].date.localeCompare(a.rows[a.rows.length - 1].date));
    return { main: all[0], others: all.slice(1), rows: all.flatMap(S => S.rows).sort((a, b) => a.date.localeCompare(b.date)) };
  }
  const vName = r => r.vbase || r.family;
  function lineChart(el, M, lift, rows, H, big, others) {
    el.innerHTML = ''; const W = el.clientWidth || 300;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', lift + ' estimated one-rep max over time');
    if (!rows.length) { svg.append('text').attr('x', W / 2).attr('y', H / 2).attr('text-anchor', 'middle').text('Nothing logged in this range').attr('fill', 'var(--color-fg-muted)').style('font-size', '12px'); return; }
    const c = dash.colors[0]; const from = rows[0].date, to = rows[rows.length - 1].date;
    const oth = (others || []).map(o => o.filter(r => r.date >= from && r.date <= to)).filter(o => o.length);
    const base = rows.filter(r => !r.building && r.base); const every = rows.concat(...oth);
    const lo = d3.min(every, r => Math.min(r.score, r.base || r.score)), hi = d3.max(every, r => Math.max(r.score, r.base || 0));
    const x = d3.scaleUtc(d3.extent(rows, r => RF.pd(r.date)), [0, 1]); if (+x.domain()[0] === +x.domain()[1]) x.domain([d3.utcDay.offset(x.domain()[0], -7), d3.utcDay.offset(x.domain()[1], 7)]);
    const y = d3.scaleLinear([lo * 0.92, hi * 1.04], [0, 1]).nice(); const ticks = y.ticks(big ? 5 : 3);
    const m = { l: measure(svg, ticks.map(String)) + 8, r: 10, t: 10, b: 22 }; const w = W - m.l - m.r, hh = H - m.t - m.b; x.range([0, w]); y.range([hh, 0]);
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).ticks(big ? 6 : 3).tickSize(0).tickPadding(8).tickFormat((span => d3.utcFormat(span < 75 * 864e5 ? '%-d %b' : w > 360 ? '%b %y' : '%b'))(x.domain()[1] - x.domain()[0]))).call(cleanAxis).call(a => a.select('.domain').remove());
    oth.forEach(o => { g.append('path').datum(o).attr('fill', 'none').attr('stroke', 'var(--color-fg-muted)').attr('stroke-opacity', 0.55).attr('stroke-width', 1.5).attr('d', d3.line().x(r => x(RF.pd(r.date))).y(r => y(r.score)).curve(d3.curveMonotoneX)); g.append('g').selectAll('circle').data(o).join('circle').attr('cx', r => x(RF.pd(r.date))).attr('cy', r => y(r.score)).attr('r', 2).style('fill', 'var(--color-fg-muted)').attr('fill-opacity', 0.55); });
    if (base.length) g.append('path').datum(base).attr('fill', 'none').attr('stroke', 'var(--color-fg-muted)').attr('stroke-width', 1.5).attr('stroke-dasharray', '4 3').attr('d', d3.line().x(r => x(RF.pd(r.date))).y(r => y(r.base)).curve(d3.curveStepBefore));
    g.append('path').datum(rows).attr('fill', 'none').attr('stroke', c).attr('stroke-width', 2).attr('stroke-linejoin', 'round').attr('d', d3.line().x(r => x(RF.pd(r.date))).y(r => y(r.score)).curve(d3.curveMonotoneX));
    g.append('g').selectAll('circle').data(rows).join('circle').attr('cx', r => x(RF.pd(r.date))).attr('cy', r => y(r.score)).attr('r', r => r.pr ? 3.5 : 2.4).style('fill', r => r.pr ? c : 'var(--color-panel)').attr('stroke', c).attr('stroke-width', 1.5);
    const del = d3.Delaunay.from(rows, r => x(RF.pd(r.date)) + m.l, r => y(r.score) + m.t); const tip = tipFor(el);
    svg.on('pointermove', e => { const [px, py] = d3.pointer(e); const r = rows[del.find(px, py)]; if (!r) return; showTip(el, tip, x(RF.pd(r.date)) + m.l, y(r.score) + m.t - 10, '<div class="d">' + esc(fmtD(r.date)) + '</div><div><b>' + r.score + ' lb</b> est. 1RM · best set ' + esc(r.best) + '</div><div>' + esc(r.detail) + '</div>' + (r.bwlb ? '<div class="d">Bodyweight that day ' + lbs(r.bwlb) + ' lb</div>' : '') + (r.building ? '<div class="d">Building baseline (' + r.n + ' of ' + MIN_SESS + ' sessions)</div>' : r.pct != null ? '<div class="d">' + pctTxt(r.pct) + ' vs best of the 4 weeks before (' + r.base + ' lb)</div>' : '') + (r.form ? '<div class="d">' + esc(r.form) + '</div>' : '') + (r.pr && r.n > 1 ? '<div class="d">New best</div>' : '')); }).on('pointerleave', () => { tip.hidden = true; });
  }
  const chip = r => r.building ? h('span', { class: 'lp-d', text: 'Building baseline · ' + r.n + ' of ' + MIN_SESS }) : r.pct != null ? h('span', { class: 'lp-d' + (r.pct >= 0 ? ' up' : ''), title: 'Latest session vs the best session of the 4 weeks before it', text: pctTxt(r.pct) + (Math.round(r.pct) === 0 ? ' with 4 wk' : ' vs 4 wk') }) : null;
  function progress(M) {
    const grid_ = $('lp-grid'); if (!grid_) return;
    document.querySelectorAll('#lp-range .chip').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.r === range)));
    if ($('lift-progress').hidden) return;
    const from = fromDate(M); const SB = M.strength.by;
    const bwn = $('lp-bw'); if (bwn) bwn.textContent = bwNote(M.strength);
    grid_.replaceChildren(...M.order.filter(k => fam(M, k)).map(k => {
      const Fm = fam(M, k); const all = Fm.main.rows; const rows = all.filter(r => r.date >= from); const last = all[all.length - 1];
      const others = Fm.others.map(o => o.rows.filter(r => r.date >= from));
      const chart = h('div', { class: 'lp-chart' });
      const card = h('button', { class: 'lp-card' + (openLift === k ? ' on' : ''), type: 'button', 'aria-label': k + ', open full history', onclick: () => { openLift = openLift === k ? null : k; progress(M); detail(M); } },
        h('div', { class: 'lp-h' }, h('div', null, h('span', { class: 'eyebrow', text: k + (Fm.others.length && last.vbase ? ' · ' + last.vbase : '') }), h('div', { class: 'lp-v' }, h('span', { text: String(last.score) }), h('small', { text: 'lb est. 1RM · best set ' + last.best }))), chip(last)),
        chart,
        h('span', { class: 'lp-f', text: 'Last logged ' + fmtD(last.date, '%-d %b') + ' · ' + last.variation + ' · ' + last.detail }));
      requestAnimationFrame(() => lineChart(chart, M, k, rows.length ? rows : all.slice(-1), 150, false, others));
      return card;
    }));
  }
  function detail(M) {
    const p = $('lp-detail'); if (!p) return;
    const Fm = openLift ? fam(M, openLift) : null;
    if (!Fm) { p.hidden = true; return; }
    const k = openLift; const S = Fm.main; const rows = S.rows; const last = rows[rows.length - 1]; const allRows = Fm.rows;
    const best = rows.reduce((m, r) => r.score > m.score ? r : m, rows[0]);
    const l4 = rows.filter(r => r.date > addDays(today(), -BASE_DAYS));
    const chart = h('div', { class: 'rf-chart', style: 'min-height:300px' });
    const vs = r => r.building ? 'Building baseline' : r.pct != null ? (Math.round(r.pct) === 0 ? 'Level with ' : pctTxt(r.pct) + ' vs ') + r.base : '';
    const tb = h('tbody', null, ...allRows.slice().reverse().map(r => h('tr', null, h('td', { text: fmtD(r.date) }), h('td', { text: r.variation }), h('td', { class: 'num', text: String(r.score) }), h('td', { text: r.best }), h('td', { class: 'num muted', text: vs(r) }), h('td', { text: r.detail }), h('td', { class: 'muted', text: (r.pr && r.n > 1 ? 'New best. ' : '') + (r.form || '') }))));
    const kpi = (lab, v, det) => h('div', { class: 'rf-kpi' }, h('span', { class: 'lab', text: lab }), h('span', { class: 'val', text: v }), h('span', { class: 'det', text: det }));
    const kpis = h('div', { class: 'rf-kpis' },
      kpi('Latest', last.score + ' lb', fmtD(last.date, '%-d %b') + ' · ' + last.best),
      kpi('4-week best', l4.length ? d3.max(l4, r => r.score) + ' lb' : '–', l4.length + ' session' + (l4.length === 1 ? '' : 's') + ' in the last 4 weeks'),
      kpi('All-time best', best.score + ' lb', fmtD(best.date, '%-d %b %Y') + ' · ' + best.best),
      kpi('Trend', S.building ? 'Building' : last.pct != null ? pctTxt(last.pct) : '–', S.building ? S.n + ' of ' + MIN_SESS + ' sessions logged' : 'Latest vs best of the 4 weeks before'));
    p.replaceChildren(h('div', { class: 'dt-head' }, h('div', null, h('p', { class: 'eyebrow', text: allRows.length + ' logged sessions · ' + fmtD(allRows[0].date, '%b %Y') + ' to ' + fmtD(last.date, '%b %Y') }), h('h2', { text: k + (Fm.others.length && last.vbase ? ' · ' + last.vbase : '') })), h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: () => { openLift = null; progress(M); detail(M); } })),
      kpis, chart, h('p', { class: 'rf-note', text: 'Solid line: each session\'s best set as an estimated one-rep max, bodyweight included. Dashed line: the best session of the 4 weeks before. Filled dots are new bests.' + (Fm.others.length ? ' Grey: earlier variations (' + Fm.others.map(o => vName(o.rows[0])).join(', ') + '), scored on their own.' : '') }),
      h('div', { class: 'rf-tbl-wrap short' }, h('table', null, h('thead', null, h('tr', null, h('th', { text: 'Date' }), h('th', { text: 'Variation' }), h('th', { class: 'num', text: 'Est. 1RM (lb)' }), h('th', { text: 'Best set' }), h('th', { class: 'num', text: 'vs 4-wk best' }), h('th', { text: 'Sets' }), h('th', { text: 'Notes' }))), tb)));
    p.hidden = false; requestAnimationFrame(() => lineChart(chart, M, k, rows, 300, true, Fm.others.map(o => o.rows)));
    p.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }

  // ---------- sessions ----------
  const upper = s => { const by = d3.group(s.lifts, r => r.lift); return [...by.keys()].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)).map(k => { const rs = by.get(k); return (SHORT[k] || k) + ' ' + (rs[0].unit === 'lb' ? d3.max(rs, r => r.total) + ' lb × ' + d3.max(rs, r => r.top_reps) : d3.sum(rs, r => r.total)); }).join(' · '); };
  const legTxt = s => s.legs ? (+s.legs.legs_trained ? (s.legs.leg_detail || 'Yes') : (s.legs.leg_detail ? s.legs.leg_detail : 'No')) : '';
  function sessions(M) {
    if ($('lift-sessions').hidden) return;
    const y = today().slice(0, 4); const ya = M.acts.filter(a => a.date.startsWith(y)); const yd = M.days.filter(d => d.startsWith(y));
    const l4 = M.days.filter(d => d > addDays(today(), -28) && d <= today());
    const lg = M.days.filter(d => d <= today()).sort().slice(-16); const lgY = lg.filter(d => M.legs.has(d) && +M.legs.get(d).legs_trained).length;
    $('ls-kpis').replaceChildren(
      h('div', { class: 'rf-kpi' }, h('span', { class: 'lab', text: 'Sessions in ' + y }), h('span', { class: 'val', text: String(yd.length) }), h('span', { class: 'det', text: n1(yd.length / ((Date.now() - Date.parse(y + '-01-01')) / 6048e5)) + ' per week' })),
      h('div', { class: 'rf-kpi' }, h('span', { class: 'lab', text: 'Last 4 weeks' }), h('span', { class: 'val', text: n1(l4.length / 4) }), h('span', { class: 'det', text: l4.length + ' sessions' })),
      h('div', { class: 'rf-kpi' }, h('span', { class: 'lab', text: 'Typical session' }), h('span', { class: 'val' }, String(Math.round((d3.median(ya, a => +a.duration_s) || 0) / 60)), h('small', { text: 'min' })), h('span', { class: 'det', text: 'Median HR ' + Math.round(d3.median(ya.filter(a => +a.avg_hr), a => +a.avg_hr) || 0) })),
      h('div', { class: 'rf-kpi' }, h('span', { class: 'lab', text: 'Leg work' }), h('span', { class: 'val' }, String(lgY), h('small', { text: 'of ' + lg.length })), h('span', { class: 'det', text: 'Last ' + lg.length + ' logged sessions' })));
    weekly(M);
    const rows = M.sessions.filter(s => s.date <= today());
    const tb = $('ls-table').querySelector('tbody');
    tb.replaceChildren(...rows.slice(0, limit).map(s => h('tr', { class: 'ss-click', tabindex: 0, title: 'Open this session', onclick: () => window.GriffinSession && GriffinSession.openLift(s.date), onkeydown: e => { if (e.key === 'Enter') window.GriffinSession && GriffinSession.openLift(s.date); } },
      h('td', { text: fmtD(s.date, '%a %-d %b %Y') }), h('td', { class: 'num', text: s.act ? hms(s.act.duration_s) : '' }), h('td', { class: 'num', text: s.act && s.act.avg_hr ? s.act.avg_hr : '' }),
      h('td', { text: upper(s) || (s.date > (M.logEnd || '') ? 'Not logged yet' : '') , class: upper(s) ? '' : 'muted' }), h('td', { text: legTxt(s), class: s.legs && +s.legs.legs_trained ? '' : 'muted' }))));
    $('ls-sum').textContent = rows.length ? rows.length + ' sessions since ' + fmtD(rows[rows.length - 1].date, '%b %Y') : 'No strength sessions yet';
    const more = $('ls-more'); more.hidden = rows.length <= limit; more.textContent = 'Show ' + Math.min(60, rows.length - limit) + ' more';
  }
  function weekly(M) {
    const el = $('ls-chart'); const C = dash.colors;
    const end = monday(today()); const weeks = []; for (let i = 25; i >= 0; i--) weeks.push(addDays(end, -7 * i));
    const cnt = new Map(); M.days.forEach(d => { const w = monday(d); cnt.set(w, (cnt.get(w) || 0) + 1); });
    const legW = new Map(); M.legs.forEach((r, d) => { if (+r.legs_trained) { const w = monday(d); legW.set(w, (legW.get(w) || 0) + 1); } });
    const rows = weeks.map(w => ({ w, n: cnt.get(w) || 0, legs: Math.min(legW.get(w) || 0, cnt.get(w) || 0) }));
    legend('ls-lg', [['Sessions', C[0]], ['With leg work', C[1]]]);
    el.innerHTML = ''; const W = el.clientWidth, H = 220;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', 'Strength sessions per week, last 26 weeks');
    const y = d3.scaleLinear([0, Math.max(4, d3.max(rows, r => r.n))], [0, 1]); const ticks = y.ticks(4).filter(Number.isInteger);
    const m = { l: measure(svg, ticks.map(String)) + 10, r: 4, t: 14, b: 24 }; const w = W - m.l - m.r, hh = H - m.t - m.b; y.range([hh, 0]);
    const x = d3.scaleBand(weeks, [0, w]).padding(0.25); const bw = x.bandwidth();
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).tickValues(weeks.filter((d, i) => i % 4 === 0)).tickFormat(d => fmtD(d, '%-d %b')).tickSize(0).tickPadding(8)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').selectAll('rect').data(rows).join('rect').attr('x', r => x(r.w)).attr('width', bw).attr('y', r => y(r.n)).attr('height', r => hh - y(r.n)).attr('rx', Math.min(4, bw / 4)).style('fill', C[0]);
    g.append('g').selectAll('rect').data(rows.filter(r => r.legs)).join('rect').attr('x', r => x(r.w)).attr('width', bw).attr('y', r => y(r.legs)).attr('height', r => hh - y(r.legs)).attr('rx', Math.min(4, bw / 4)).style('fill', C[1]);
    const tip = tipFor(el);
    svg.on('pointermove', e => { const [px] = d3.pointer(e); const i = Math.floor((px - m.l) / x.step()); const r = rows[Math.max(0, Math.min(rows.length - 1, i))]; if (!r) return; showTip(el, tip, x(r.w) + m.l + bw / 2, m.t, '<div class="d">Week of ' + esc(fmtD(r.w, '%-d %b')) + '</div><div>' + r.n + ' session' + (r.n === 1 ? '' : 's') + '</div>' + (r.legs ? '<div class="d">' + r.legs + ' with leg work</div>' : '')); }).on('pointerleave', () => { tip.hidden = true; });
  }

  // ---------- lift recap ----------
  function recap(M) {
    const sport = RF.sport();
    document.querySelectorAll('#rx-mode button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.m === sport)));
    $('rx-run').hidden = sport !== 'run'; $('rx-lift').hidden = sport !== 'lift';
    if (sport !== 'lift' || $('recap').hidden) return;
    const years = [...new Set(M.acts.map(a => a.date.slice(0, 4)))].filter(yy => M.acts.filter(a => a.date.startsWith(yy)).length >= 5).sort();
    if (!years.length) return;
    if (!year || !years.includes(year)) year = years[years.length - 1];
    $('rx-years').replaceChildren(...years.map(yy => h('button', { class: 'chip', type: 'button', 'aria-pressed': String(yy === year), text: yy, onclick: () => { year = yy; recap(M); } })));
    const A = M.acts.filter(a => a.date.startsWith(year)); const py = String(+year - 1);
    const from = A.length ? A[0].date < year + '-01-01' ? year + '-01-01' : d3.min(A, a => a.date) : year + '-01-01';
    const to = year === today().slice(0, 4) ? today() : year + '-12-31';
    $('rx-title').textContent = year;
    $('rx-cov').textContent = year === today().slice(0, 4) ? 'Covers 1 Jan to ' + fmtD(to) + '. Sessions are strength activities from your watch; set data comes from your lifting log.' : 'Full year. Sessions are strength activities from your watch; set data comes from your lifting log.';
    const prevSame = M.acts.filter(a => a.date.startsWith(py) && a.date.slice(5) <= to.slice(5)).length;
    $('lr-n').textContent = String(A.length);
    const d = $('lr-n-d'); if (prevSame) { const c = Math.round((A.length - prevSame) / prevSame * 100); d.textContent = (c >= 0 ? '+' : '') + c + '% vs ' + py + ' over the same dates (' + prevSame + ')'; d.className = 'det ' + (c >= 0 ? 'up' : 'down'); } else { d.textContent = 'First year with strength logged'; d.className = 'det'; }
    const wks = ((Date.parse(to) - Date.parse(year + '-01-01')) / 864e5 + 1) / 7;
    const hrs = d3.sum(A, a => +a.duration_s) / 3600; const hrA = A.filter(a => +a.avg_hr);
    const wkCnt = d3.rollup(A, v => v.length, a => monday(a.date)); const twoPlus = [...wkCnt.values()].filter(v => v >= 2).length;
    const LY = M.lifts.filter(r => r.date.startsWith(year)); const prs = LY.filter(r => r.pr).length;
    const legsY = [...M.legs.entries()].filter(([dd]) => dd.startsWith(year)); const legOn = legsY.filter(([, r]) => +r.legs_trained).length;
    const moC = d3.rollup(A, v => v.length, a => a.date.slice(5, 7)); const topMo = [...moC.entries()].sort((a, b) => b[1] - a[1])[0];
    $('lr-tiles').replaceChildren(
      tile('Time lifting', n1(hrs), 'h', A.length ? Math.round(hrs * 60 / A.length) + ' min per session' : ''),
      tile('Average week', n1(A.length / wks), '', 'Sessions over ' + Math.round(wks) + ' weeks'),
      tile('Weeks with 2+', String(twoPlus), '', 'Of ' + Math.round(wks) + ' weeks'),
      tile('Busiest month', topMo ? String(topMo[1]) : '—', '', topMo ? MO[+topMo[0] - 1] : ''),
      tile('Avg heart rate', hrA.length ? String(Math.round(d3.mean(hrA, a => +a.avg_hr))) : '—', '', hrA.length ? 'Max seen ' + d3.max(A, a => +a.max_hr || 0) : ''),
      tile('Lifts logged', String(LY.length), '', LY.length ? new Set(LY.map(r => r.date)).size + ' sessions with sets' : 'No set log this year'),
      tile('New bests', String(prs), '', LY.length ? 'Per lift and variation' : ''),
      tile('Leg work', legsY.length ? String(legOn) : '—', '', legsY.length ? 'Of ' + legsY.length + ' logged sessions' : 'Not logged this year'));
    recapMonth(M, A, year, py); recapProg(M, LY); recapHeat(M, A, year, to);
  }
  function recapMonth(M, A, yy, py) {
    const el = $('lr-month'); const C = dash.colors;
    const cur = d3.rollup(A, v => v.length, a => +a.date.slice(5, 7)); const prev = d3.rollup(M.acts.filter(a => a.date.startsWith(py)), v => v.length, a => +a.date.slice(5, 7));
    const lastM = yy === today().slice(0, 4) ? +today().slice(5, 7) : 12;
    const rows = MO.map((m, i) => ({ m, cur: i + 1 <= lastM ? (cur.get(i + 1) || 0) : null, prev: prev.size ? (prev.get(i + 1) || 0) : null }));
    legend('lr-month-lg', prev.size ? [[yy, C[0]], [py, 'var(--color-fg-muted)', 'line']] : [[yy, C[0]]]);
    el.innerHTML = ''; const W = el.clientWidth, H = 260;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + W + ' ' + H).attr('role', 'img').attr('aria-label', 'Strength sessions per month in ' + yy);
    const y = d3.scaleLinear([0, d3.max(rows, r => Math.max(r.cur || 0, r.prev || 0)) || 1], [0, 1]).nice(); const ticks = y.ticks(4).filter(Number.isInteger);
    const m = { l: measure(svg, ticks.map(String)) + 10, r: 4, t: 18, b: 24 }; const w = W - m.l - m.r, hh = H - m.t - m.b; y.range([hh, 0]);
    const x = d3.scaleBand(MO, [0, w]).padding(0.28); const bw = x.bandwidth();
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).tickFormat(s => w < 420 ? s[0] : s).tickSize(0).tickPadding(8)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').selectAll('rect').data(rows.filter(r => r.cur != null)).join('rect').attr('x', r => x(r.m)).attr('width', bw).attr('y', r => y(r.cur)).attr('height', r => Math.max(0, hh - y(r.cur))).attr('rx', Math.min(5, bw / 4)).style('fill', C[0]);
    g.append('g').selectAll('line').data(rows.filter(r => r.prev != null)).join('line').attr('x1', r => x(r.m) - 2).attr('x2', r => x(r.m) + bw + 2).attr('y1', r => y(r.prev)).attr('y2', r => y(r.prev)).attr('stroke', 'var(--color-fg-muted)').attr('stroke-width', 2).attr('stroke-linecap', 'round');
    if (bw >= 22) g.append('g').selectAll('text').data(rows.filter(r => r.cur)).join('text').attr('x', r => x(r.m) + bw / 2).attr('y', r => y(Math.max(r.cur, r.prev || 0)) - 5).attr('text-anchor', 'middle').text(r => r.cur).attr('fill', 'var(--color-fg)').style('font-size', '11px');
  }
  function recapProg(M, LY) {
    const el = $('lr-prog');
    const items = ORDER.map(k => { const rs = LY.filter(r => r.lift === k); if (!rs.length) return null; return { k, a: rs[0], z: rs[rs.length - 1], b: rs.reduce((m, r) => r.total > m.total ? r : m, rs[0]) }; }).filter(Boolean);
    if (!items.length) { el.replaceChildren(h('p', { class: 'rf-note', text: 'No sets logged this year. Load a lifting log in Settings to track progression.' })); return; }
    el.replaceChildren(...items.map(o => h('div', { class: 'lr-row' },
      h('span', { class: 'n', text: o.k }),
      h('span', { class: 'f' }, h('b', { text: String(o.a.total) }), ' ', h('small', { text: o.a.series })),
      h('span', { class: 'ar', text: '→' }),
      h('span', { class: 'f' }, h('b', { text: String(o.z.total) }), ' ', h('small', { text: o.z.series })))));
  }
  function recapHeat(M, A, yy, to) {
    const el = $('lr-heat'); const C = dash.colors;
    const dur = new Map(); A.forEach(a => dur.set(a.date, Math.max(dur.get(a.date) || 0, +a.duration_s || 0)));
    const start = monday(yy + '-01-01'); const end = yy + '-12-31'; const nW = Math.floor((Date.parse(end) - Date.parse(start)) / 6048e5) + 1;
    const top = d3.quantile([...dur.values()].sort(d3.ascending), 0.95) || 1;
    el.innerHTML = ''; const W = el.clientWidth; const lw = 30; const cell = Math.max(7, Math.min(15, Math.floor((W - lw) / nW) - 2)); const st = cell + 2;
    const svg = d3.select(el).append('svg').attr('width', lw + nW * st).attr('height', 18 + 7 * st + 4).attr('role', 'img').attr('aria-label', 'Strength days in ' + yy);
    const g = svg.append('g').attr('transform', 'translate(' + lw + ',18)');
    ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach((t, i) => { if (t) svg.append('text').attr('x', 0).attr('y', 18 + i * st + cell - 1).text(t).attr('fill', 'var(--color-fg-muted)').style('font-size', '10px'); });
    const days = []; for (let t = Date.parse(start + 'T00:00:00Z'), k = 0; k < nW * 7; k++, t += 864e5) days.push(new Date(t).toISOString().slice(0, 10));
    days.forEach((d, k) => { if (d.endsWith('-01') && d.startsWith(yy)) svg.append('text').attr('x', lw + Math.floor(k / 7) * st).attr('y', 11).text(MO[+d.slice(5, 7) - 1]).attr('fill', 'var(--color-fg-muted)').style('font-size', '10px'); });
    g.selectAll('rect').data(days).join('rect').attr('x', (d, k) => Math.floor(k / 7) * st).attr('y', (d, k) => (k % 7) * st).attr('width', cell).attr('height', cell).attr('rx', 2.5)
      .each(function (d) { const s = d3.select(this); if (!d.startsWith(yy) || d > to) { s.style('fill', 'transparent').attr('stroke', 'var(--cds-chart-grid)').attr('stroke-dasharray', '2 2'); return; } const v = dur.get(d) || 0; if (!v) s.style('fill', 'var(--cds-chart-grid)'); else s.style('fill', C[0]).attr('fill-opacity', 0.25 + 0.75 * Math.min(1, v / top)); const lg = M.legs.get(d); if (lg && +lg.legs_trained) s.style('stroke', 'var(--color-fg)').attr('stroke-width', 1.5); });
    const tip = tipFor(el);
    svg.on('pointermove', e => { const [px, py] = d3.pointer(e); const c = Math.floor((px - lw) / st), r = Math.floor((py - 18) / st); if (c < 0 || r < 0 || r > 6 || c >= nW) { tip.hidden = true; return; } const d = days[c * 7 + r]; if (!d || !d.startsWith(yy)) { tip.hidden = true; return; } const v = dur.get(d); const s = M.sessions.find(x => x.date === d); showTip(el, tip, lw + c * st - el.scrollLeft, py + 8, '<div class="d">' + esc(fmtD(d, '%a %-d %b')) + '</div><div>' + (v ? Math.round(v / 60) + ' min strength' : 'No strength session') + '</div>' + (s && upper(s) ? '<div class="d">' + esc(upper(s)) + '</div>' : '') + (s && s.legs && +s.legs.legs_trained ? '<div class="d">Legs: ' + esc(s.legs.leg_detail) + '</div>' : '')); }).on('pointerleave', () => { tip.hidden = true; });
  }

  // ---------- wiring ----------
  function render() {
    const on = { h: RF.seen('lift-home'), p: RF.seen('lift-progress'), s: RF.seen('lift-sessions'), r: RF.seen('recap') }; if (!on.h && !on.p && !on.s && !on.r) return;
    const M = model(); if (!M) return;
    if (M.status === 'error') { ['lp-grid', 'ls-chart'].forEach(id => $(id) && fail($(id))); return; }
    if (on.h) hero(M); if (on.p) progress(M); if (on.s) sessions(M); if (on.r) recap(M);
  }
  document.querySelectorAll('#lp-range .chip').forEach(b => b.addEventListener('click', () => { range = b.dataset.r; const M = model(); if (M) progress(M); }));
  document.querySelectorAll('#rx-mode button').forEach(b => b.addEventListener('click', () => RF.show('recap', b.dataset.m)));
  $('ls-more').addEventListener('click', () => { limit += 60; const M = model(); if (M) sessions(M); });
  dash.onData(render); window.addEventListener('rf-tab', render);
  window.RFLift = { dayLifts: d => { const M = model(); return M ? M.lifts.filter(r => r.date === d) : []; }, strength: (F, keyOf, bw) => strengthModel(F, keyOf || skey, bw), key: skey, bwNote, MIN_SESS, BASE_DAYS };
})();
