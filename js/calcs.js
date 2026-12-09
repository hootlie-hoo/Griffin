// Derived figures. Each calc reads only its inputs.
dash.calc('fitness', {
  title: 'Fitness, fatigue and form',
  inputs: ['activities', 'daily', 'plan', 'runs'],
  fn: (activities, daily, plan, runs) => {
    const ST = window.GriffinStore ? GriffinStore.settings() : {}; const yr = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10), mx = activities.filter(a => a.date >= yr).map(a => +a.max_hr).filter(v => v > 120 && v < 230).sort((x, y) => x - y);
    const REST = +ST.rest_hr || 50, MAX = +ST.max_hr || (mx.length >= 5 ? mx[mx.length - 2] : 190), K = 0.551, B = 3.1; // K and B fitted to COROS short / long-term load on one runner; HR inputs are per user
    const f = x => x * 0.64 * Math.exp(B * x), xh = hr => Math.max(0, Math.min(1, (hr - REST) / (MAX - REST)));
    // Runs: HR lags on short reps, so each quality lap (T pace and faster) is scored at the higher of its HR and its pace
    // intensity (fraction of VO2 reserve at your VDOT, from the classifier). Steady runs barely change; interval sessions
    // stop reading as easy days.
    const base = id => String(id || '').split('_')[0], RQ = new Map((runs || []).filter(r => r.qlaps).map(r => [base(r.id), r.qlaps]));
    const boost = a => { const q = a.sport === 'running' && RQ.get(base(a.id)); if (!q) return 0; return q.split(';').reduce((s, l) => { const [t, hr, xp] = l.split(',').map(Number); return s + (hr > 0 && t > 0 ? K * t / 60 * Math.max(0, f(xp) - f(xh(hr))) : 0); }, 0); };
    const trimp = a => { const hr = +a.avg_hr, m = (+a.duration_s || 0) / 60; if (!(hr > 0) || !(m > 0)) return 0; return K * m * f(xh(hr)) + boost(a); };
    const load = new Map(); let first = null, last = null;
    activities.forEach(a => { if (!a.date || !(+a.avg_hr > 0)) return; load.set(a.date, (load.get(a.date) || 0) + trimp(a)); if (!first || a.date < first) first = a.date; if (!last || a.date > last) last = a.date; });
    if (!first) return [];
    const back = n => new Date(Date.parse(last + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
    const c180 = back(180), c90 = back(90);
    const runT = activities.filter(a => a.sport === 'running' && a.date >= c180).reduce((s, a) => s + trimp(a), 0);
    const pts = daily.filter(r => r.date >= c180 && r.date <= last).reduce((s, r) => s + (+r.pts || 0), 0);
    const k = pts > 0 ? runT / pts : 2;
    const lifts = activities.filter(a => a.sport === 'training' && a.date >= c90 && +a.avg_hr > 0);
    const liftT = lifts.length ? lifts.reduce((s, a) => s + trimp(a), 0) / lifts.length : 30;
    const pl = new Map(); let end = last;
    (plan || []).forEach(r => { if (!r.date || r.date <= last) return; const kind = r.kind || 'run'; const v = (kind === 'run' || kind === 'race') ? (+r.planned_pts || 0) * k : (kind === 'lift' || kind === 'other') ? liftT : 0; pl.set(r.date, (pl.get(r.date) || 0) + v); if (r.date > end) end = r.date; });
    const kc = 1 - Math.exp(-1 / 42), ka = 1 - Math.exp(-1 / 7);
    let ctl = 0, atl = 0; const out = [];
    for (let t = Date.parse(first + 'T00:00:00Z'), e = Date.parse(end + 'T00:00:00Z'); t <= e; t += 864e5) {
      const d = new Date(t).toISOString().slice(0, 10); const proj = d > last; const l = proj ? (pl.get(d) || 0) : (load.get(d) || 0);
      ctl += (l - ctl) * kc; atl += (l - atl) * ka; const tsb = ctl - atl; // end-of-day: includes that day's activities
      out.push({ date: d, load: +l.toFixed(1), ctl: +ctl.toFixed(1), atl: +atl.toFixed(1), tsb: +tsb.toFixed(1), projected: proj ? 1 : 0 });
    }
    return out;
  }
});

dash.calc('weekly', {
  title: 'Weekly totals', inputs: ['daily', 'plan', 'weeks', 'fitness'],
  fn: (daily, plan, weeks, fitness) => {
    const mon = s => { const t = Date.parse(s + 'T00:00:00Z'); const k = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - k * 864e5).toISOString().slice(0, 10); };
    const W = new Map();
    const g = k => { if (!W.has(k)) W.set(k, { week: k, actual_mi: 0, lifts: 0, planned_mi: 0, planned_n: 0, target_mi: null, ctl: null, atl: null, tsb: null }); return W.get(k); };
    daily.forEach(r => { if (!r.date) return; const w = g(mon(r.date)); w.actual_mi += +r.miles || 0; w.lifts += +r.lifts || 0; });
    (plan || []).forEach(r => { if (!r.date) return; const w = g(mon(r.date)); w.planned_mi += +r.planned_mi || 0; w.planned_n += 1; });
    (weeks || []).forEach(r => { if (!r.id || r.target_mi == null || r.target_mi === '') return; g(r.id).target_mi = +r.target_mi; });
    (fitness || []).forEach(r => { if (new Date(r.date + 'T00:00:00Z').getUTCDay() === 0) { const w = g(mon(r.date)); w.ctl = r.ctl; w.atl = r.atl; w.tsb = r.tsb; } });
    return [...W.values()].map(w => ({ ...w, actual_mi: +w.actual_mi.toFixed(1), planned_mi: +w.planned_mi.toFixed(1) }));
  }
});

dash.calc('hero', {
  title: 'Headline figures', inputs: ['daily', 'fitness', 'races'],
  fn: (daily, fitness, races) => {
    const MO = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const fd = s => (+s.slice(8, 10)) + ' ' + MO[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4);
    const D = daily.filter(r => r.date && +r.miles > 0).sort((a, b) => a.date < b.date ? -1 : 1); if (!D.length) return [];
    const last = D[D.length - 1].date, y = last.slice(0, 4), py = String(+y - 1), md = last.slice(4);
    const sum = f => daily.filter(f).reduce((a, r) => a + (+r.miles || 0), 0);
    const back = n => new Date(Date.parse(last + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
    const ytd = sum(r => r.date.startsWith(y) && r.date <= last), pytd = sum(r => r.date.startsWith(py) && r.date.slice(4) <= md);
    const c1 = back(27), c2 = back(55);
    const l4 = sum(r => r.date >= c1 && r.date <= last) / 4, p4 = sum(r => r.date >= c2 && r.date < c1) / 4;
    const F = (fitness || []).filter(r => +r.projected !== 1); const f = F[F.length - 1] || {}; const f28 = F[Math.max(0, F.length - 29)] || {};
    const R = races.filter(r => +r.fitness_marker === 1).sort((a, b) => a.date < b.date ? -1 : 1); const lr = R[R.length - 1] || {};
    const best = R.reduce((a, r) => (+r.vdot > +a.vdot ? r : a), R[0] || {});
    const pct = pytd ? Math.round((ytd / pytd - 1) * 100) : 0; const dc = (+f.ctl || 0) - (+f28.ctl || 0);
    return [
      { metric: 'lede', value: 'Logged through ' + fd(last) + '. ' + Math.round(ytd) + ' miles so far in ' + y + ', ' + (pct >= 0 ? 'up ' : 'down ') + Math.abs(pct) + '% on the same dates in ' + py + '. Fitness sits at ' + f.ctl + ' with form at ' + f.tsb + ', and your latest race came in at VDOT ' + (+lr.vdot).toFixed(1) + '.', detail: '', dir: '' },
      { metric: 'ytd', value: String(Math.round(ytd)), detail: (pct >= 0 ? '+' : '') + pct + '% vs ' + py + ' to ' + fd(last).replace(/ \d{4}$/, ''), dir: pct >= 0 ? 'up' : 'down' },
      { metric: 'l4w', value: l4.toFixed(1), detail: 'Prior 4 weeks ' + p4.toFixed(1) + ' mi/wk', dir: l4 >= p4 ? 'up' : 'down' },
      { metric: 'ctl', value: String(f.ctl), detail: (dc >= 0 ? '+' : '') + dc.toFixed(1) + ' vs 4 weeks earlier · form ' + f.tsb, dir: '' },
      { metric: 'vdot', value: (+lr.vdot).toFixed(1), detail: lr.race + ', ' + fd(lr.date) + (best && best.date !== lr.date ? ' · best ' + (+best.vdot).toFixed(1) : ' · career best'), dir: '' }
    ];
  }
});

dash.calc('annual', {
  title: 'Annual summary', inputs: ['runs', 'daily', 'races'],
  fn: (runs, daily, races) => {
    const mon = s => { const t = Date.parse(s + 'T00:00:00Z'); const k = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - k * 864e5).toISOString().slice(0, 10); };
    const fp = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    const lastRun = runs.reduce((a, r) => (r.date > a ? r.date : a), '');
    const Y = new Map(), byDate = new Map();
    const g = y => { if (!Y.has(y)) Y.set(y, { year: y, first: null, last: null, miles: 0, runs: 0, sec: 0, lifts: 0, days: 0, long_mi: 0, long_date: '', wk: new Map(), mo: new Map(), E: 0, M: 0, T: 0, I: 0, R: 0, Race: 0, q_mi: 0, epd: 0, epw: 0, ehd: 0, ehw: 0, runs16: 0, races: 0, best_vdot: null, best_race: '' }); return Y.get(y); };
    daily.forEach(r => { if (!r.date || r.date > lastRun) return; const o = g(r.date.slice(0, 4)); const mi = +r.miles || 0; byDate.set(r.date, mi); o.miles += mi; o.lifts += +r.lifts || 0; if (mi > 0) o.days++; o.q_mi += (+r.m_mi || 0) + (+r.t_mi || 0) + (+r.i_mi || 0) + (+r.r_mi || 0); if (!o.first || r.date < o.first) o.first = r.date; if (!o.last || r.date > o.last) o.last = r.date; const w = mon(r.date); o.wk.set(w, (o.wk.get(w) || 0) + mi); const m = r.date.slice(0, 7); o.mo.set(m, (o.mo.get(m) || 0) + mi); });
    runs.forEach(r => { const o = Y.get(r.date.slice(0, 4)); if (!o) return; const mi = +r.miles || 0; o.runs++; o.sec += mi * (+r.avg_pace_s || 0); if (mi > o.long_mi) { o.long_mi = mi; o.long_date = r.date; } if (mi >= 16) o.runs16++; if (['E', 'M', 'T', 'I', 'R', 'Race'].includes(r.type)) o[r.type]++; const ep = +r.easy_pace_s, eh = +r.easy_hr; if (ep > 0) { o.epd += mi; o.epw += ep * mi; if (eh > 0) { o.ehd += mi; o.ehw += eh * mi; } } });
    races.forEach(r => { const o = Y.get(r.date.slice(0, 4)); if (!o) return; o.races++; if (+r.fitness_marker === 1 && (o.best_vdot == null || +r.vdot > o.best_vdot)) { o.best_vdot = +r.vdot; o.best_race = r.race; } });
    return [...Y.values()].sort((a, b) => a.year < b.year ? -1 : 1).map(o => {
      const py = String(+o.year - 1); let prev = null;
      if (Y.has(py)) { const a = py + o.first.slice(4), z = py + o.last.slice(4); prev = 0; byDate.forEach((mi, d) => { if (d >= a && d <= z) prev += mi; }); }
      let pw = ['', 0]; o.wk.forEach((v, k) => { if (v > pw[1]) pw = [k, v]; });
      let pm = ['', 0]; o.mo.forEach((v, k) => { if (v > pm[1]) pm = [k, v]; });
      const days = (Date.parse(o.last) - Date.parse(o.first)) / 864e5 + 1;
      return { year: o.year, from: o.first, to: o.last, partial: (o.first.slice(5) > '01-07' || o.last.slice(5) < '12-24') ? 1 : 0, miles: Math.round(o.miles), runs: o.runs, days_run: o.days, hours: +(o.sec / 3600).toFixed(1), lifts: o.lifts, avg_wk: +(o.miles / (days / 7)).toFixed(1), long_mi: +o.long_mi.toFixed(1), long_date: o.long_date, peak_wk_mi: +pw[1].toFixed(1), peak_wk: pw[0], peak_mo_mi: Math.round(pm[1]), peak_mo: pm[0], e: o.E, m: o.M, t: o.T, i: o.I, r: o.R, race_runs: o.Race, quality: o.M + o.T + o.I + o.R, q_mi: Math.round(o.q_mi), q_share: o.miles ? Math.round(o.q_mi / o.miles * 100) : 0, easy_pace: o.epd ? fp(o.epw / o.epd) : '', easy_hr: o.ehd ? Math.round(o.ehw / o.ehd) : null, runs16: o.runs16, races: o.races, best_vdot: o.best_vdot, best_race: o.best_race, prev_same: prev == null ? null : Math.round(prev), change_pct: prev ? Math.round((o.miles / prev - 1) * 100) : null };
    });
  }
});

dash.calc('periods', {
  title: 'Race and block lead-ups', inputs: ['runs', 'daily', 'races', 'blocks'],
  fn: (runs, daily, races, blocks) => {
    const add = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    const mon = s => { const t = Date.parse(s + 'T00:00:00Z'); const k = (new Date(t).getUTCDay() + 6) % 7; return new Date(t - k * 864e5).toISOString().slice(0, 10); };
    const fp = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    const first = daily.reduce((a, r) => (!a || r.date < a ? r.date : a), '');
    const P = [];
    blocks.forEach(b => { const [a, z] = String(b.window).split(' to '); P.push({ key: 'b:' + b.block, kind: 'block', name: b.block, from: a, to: z }); });
    races.forEach(r => P.push({ key: 'r:' + r.date, kind: 'race', name: r.race, from: add(r.date, -111), to: r.date }));
    return P.map(p => {
      const D = daily.filter(r => r.date >= p.from && r.date <= p.to); const R = runs.filter(r => r.date >= p.from && r.date <= p.to);
      const wk = new Map(); let miles = 0, q = 0, lifts = 0; D.forEach(r => { const mi = +r.miles || 0; miles += mi; q += (+r.m_mi || 0) + (+r.t_mi || 0) + (+r.i_mi || 0) + (+r.r_mi || 0); lifts += +r.lifts || 0; const w = mon(r.date); wk.set(w, (wk.get(w) || 0) + mi); });
      const cf = p.from > first ? p.from : first; const days = Math.max(1, (Date.parse(p.to) - Date.parse(cf)) / 864e5 + 1);
      let ed = 0, ew = 0, hd = 0, hw = 0, lm = 0, r16 = 0; const c = { T: 0, I: 0, R: 0, M: 0 };
      R.forEach(r => { const mi = +r.miles || 0; if (mi > lm) lm = mi; if (mi >= 16) r16++; if (c[r.type] != null) c[r.type]++; if (+r.easy_pace_s > 0) { ed += mi; ew += +r.easy_pace_s * mi; if (+r.easy_hr > 0) { hd += mi; hw += +r.easy_hr * mi; } } });
      return { key: p.key, kind: p.kind, name: p.name, from: p.from, to: p.to, covered_from: cf, miles: +miles.toFixed(1), runs: R.length, avg_wk: +(miles / (days / 7)).toFixed(1), peak_wk: +Math.max(0, ...wk.values()).toFixed(1), long_mi: +lm.toFixed(1), runs16: r16, t: c.T, i: c.I, r: c.R, m: c.M, quality: c.T + c.I + c.R + c.M, q_mi: +q.toFixed(1), q_share: miles ? Math.round(q / miles * 100) : 0, lifts, easy_pace: ed ? fp(ew / ed) : '', easy_hr: hd ? Math.round(hw / hd) : null };
    });
  }
});
