// Griffin Coach: a rules engine that runs entirely in the browser. No AI service, no key.
// It reads the same data as the rest of the app and acts through the same writers (calendar, lift log).
// GriffinBrain.ask(text) -> Promise<[{ text?, rows?, actions? }]>
(function () {
  const DAY = 864e5;
  const iso = t => new Date(t).toISOString().slice(0, 10);
  const { today } = window.RF;
  const addD = (d, n) => iso(Date.parse(d + 'T00:00:00Z') + n * DAY);
  const dow = d => new Date(d + 'T00:00:00Z').getUTCDay(); // 0 Sun
  const monday = d => addD(d, -((dow(d) + 6) % 7));
  const gap = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
  const fd = (d, o) => new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, { timeZone: 'UTC', ...(o || { weekday: 'short', day: 'numeric', month: 'short' }) });
  const n1 = v => (Math.round(v * 10) / 10).toString();
  const r0 = v => Math.round(v);
  const hm = v => { const m = Math.round(v); return Math.floor(m / 60) + 'h ' + String(m % 60).padStart(2, '0') + 'm'; };
  const pace = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const D = k => { const x = window.dash && dash.data(k); return x && Array.isArray(x.data) ? x.data : []; };
  const P = () => window.Plan;
  const LPI = () => (window.RFLiftPlan && window.RFLiftPlan._) || null;
  const kindOf = p => p.kind || 'run';
  const isRun = p => kindOf(p) === 'run' || kindOf(p) === 'race';
  const done = p => +p.lift_done === 1 || p.lift_done === true;
  const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  const WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const say = (text, extra) => ({ text, ...(extra || {}) });

  // ---------- dates in free text ----------
  function dates(text) {
    const t = String(text).toLowerCase(), out = []; const T = today();
    const re = /\b(today|tonight|tomorrow|yesterday|(next |this )?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(day|sday|nesday|rsday|urday)?\b|(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?|(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?|(\d{1,2}) (jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*(?: (\d{4}))?)/g;
    let m;
    const ymd = (y, mo, d) => { const s = iso(Date.UTC(y, mo, d)); return s; };
    const future = (mo, d, y) => { const yy = y || +T.slice(0, 4); let s = ymd(yy, mo, d); if (!y && s < addD(T, -60)) s = ymd(yy + 1, mo, d); return s; };
    while ((m = re.exec(t))) {
      const w = m[0];
      if (w === 'today' || w === 'tonight') out.push(T);
      else if (w === 'tomorrow') out.push(addD(T, 1));
      else if (w === 'yesterday') out.push(addD(T, -1));
      else if (m[3]) { const k = WD.findIndex(x => x.startsWith(m[3].slice(0, 3))); const d = m[2] === 'next ' ? addD(monday(T), 7 + (k + 6) % 7) : addD(T, (k - dow(T) + 7) % 7); out.push(d); }
      else if (m[5]) out.push(m[5] + '-' + m[6] + '-' + m[7]);
      else if (m[8]) { let y = m[10] ? +m[10] : null; if (y && y < 100) y += 2000; out.push(future(+m[8] - 1, +m[9], y)); }
      else if (m[11]) out.push(future(MON.indexOf(m[11].slice(0, 3)), +m[12], m[13] ? +m[13] : null));
      else if (m[14]) out.push(future(MON.indexOf(m[15].slice(0, 3)), +m[14], m[16] ? +m[16] : null));
    }
    return out;
  }

  // ---------- writing to the calendar ----------
  const plans = () => D('plan');
  async function writeDoc(id, data) { return P().write((db, uid) => db.doc(P().wPath(uid, id)).set(data)); }
  async function deleteDoc(id) { return P().write((db, uid) => db.doc(P().wPath(uid, id)).delete()); }
  const strip = p => { const o = { ...p }; delete o.id; return o; };
  const ranOn = d => (D('daily').find(r => r.date === d) || {}).miles > 0;
  const deletable = p => !(kindOf(p) === 'lift' && done(p)) && !(p.date < today() && isRun(p) && ranOn(p.date)) && !(p.date === today() && isRun(p) && ranOn(p.date));
  function undoAction(label, restore) { return { label, fn: async () => { await restore(); return 'Undone.'; } }; }

  // ---------- running sessions from words ----------
  const ZONE = { t: 'T', threshold: 'T', tempo: 'T', m: 'M', mp: 'M', marathon: 'M', i: 'I', interval: 'I', intervals: 'I', vo2: 'I', r: 'R', rep: 'R', reps: 'R', repetition: 'R', e: 'E', easy: 'E' };
  const UNIT = u => { u = (u || '').toLowerCase(); if (/^min/.test(u)) return 'min'; if (/^mi|^mile/.test(u)) return 'mi'; if (u === 'k' || /^km/.test(u)) return 'km'; if (u === 'm' || /^met/.test(u)) return 'm'; if (/^min/.test(u)) return 'min'; if (/^s|^sec/.test(u)) return 'sec'; return ''; };
  function parseRun(text) {
    const t = ' ' + String(text).toLowerCase().replace(/×/g, 'x') + ' ';
    const steps = []; let m;
    // repeats: 3x2 mi T on 2 min jog, 6x200 R, 5 x 1000m @ I w/ 400 jog
    const rep = /(\d+)\s*x\s*(\d+(?:\.\d+)?)\s*(min(?:utes?)?|sec(?:onds?)?|miles?|mi|km|k|meters?|m|s)?\s*(?:@|at)?\s*(threshold|tempo|marathon|intervals?|reps?|repetition|vo2|mp|t|m|i|r)?\b(?:[^,;+]*?(?:on|w\/|with)\s*(\d+(?:\.\d+)?)\s*(min(?:utes?)?|sec(?:onds?)?|miles?|mi|km|m|s)?\s*(jog|rest|walk|easy)?)?/g;
    const used = [];
    while ((m = rep.exec(t))) {
      const reps = +m[1], dist = +m[2]; let unit = UNIT(m[3]) || (dist >= 100 ? 'm' : 'mi'); let zone = m[4] ? ZONE[m[4].replace(/s$/, '')] || ZONE[m[4]] : null;
      const meters = unit === 'm' ? dist : unit === 'km' ? dist * 1000 : unit === 'mi' ? dist * 1609 : null;
      if (!zone) zone = unit === 'min' ? (dist >= 5 ? 'T' : 'I') : meters != null ? (meters <= 400 ? 'R' : meters <= 1200 ? 'I' : 'T') : 'T';
      let rdist, runit, rzone = 'E';
      if (m[5]) { rdist = +m[5]; runit = UNIT(m[6]) || (rdist >= 100 ? 'm' : 'min'); if (m[7] === 'rest' || m[7] === 'walk') rzone = 'Rest'; }
      else if (zone === 'T') { rdist = Math.max(1, Math.round((meters || 1609) / 1609)); runit = 'min'; }
      else if (zone === 'I') { rdist = 400; runit = 'm'; }
      else if (zone === 'R') { rdist = meters ? Math.min(400, meters) : 200; runit = 'm'; }
      steps.push({ reps, dist, unit, zone, rdist, runit, rzone }); used.push([m.index, m.index + m[0].length]);
    }
    let rest = t; used.slice().reverse().forEach(([a, b]) => { rest = rest.slice(0, a) + ' ' + rest.slice(b); });
    // continuous: 4 mi T, 8 miles at marathon pace, 20 min tempo
    const cont = /(\d+(?:\.\d+)?)\s*(min(?:utes?)?|miles?|mi|km|k)\s*(?:@|at)?\s*(threshold|tempo|marathon|mp|t|m)\b(?!\s*total)/g;
    while ((m = cont.exec(rest))) steps.push({ reps: 1, dist: +m[1], unit: UNIT(m[2]), zone: ZONE[m[3]] || 'T' });
    // total miles
    let total = null;
    const tot = t.match(/(\d+(?:\.\d+)?)\s*(?:miles?|mi)\s*total|total(?: of)?\s*(\d+(?:\.\d+)?)/);
    if (tot) total = +(tot[1] || tot[2]);
    const long = /\blong\b/.test(t), easy = /\beasy\b|\brecovery\b|\bshakeout\b/.test(t), strides = t.match(/(\d+)\s*(?:x\s*)?strides?/);
    if (total == null && !steps.length) { const k = rest.match(/(\d+(?:\.\d+)?)\s*(?:miles?|mi)\b/) || rest.match(/\b(?:easy|long(?: run)?|recovery|run)\s+(\d+(?:\.\d+)?)\b/) || rest.match(/\b(\d+(?:\.\d+)?)\s+(?:easy|long|recovery)\b/); if (k) total = +k[1]; }
    if (!steps.length && total == null) return null;
    const pc = P().paces(); const miOf = st => P().totals([st], 'run', pc).mi;
    const q = steps.reduce((s, st) => s + miOf(st), 0);
    let out;
    if (steps.length) {
      const tt = total != null ? total : Math.round((q + 3) * 2) / 2;
      const wu = Math.min(2, Math.max(0.5, Math.round((tt - q) / 2 * 2) / 2)); const cd = Math.max(0.5, Math.round((tt - q - wu) * 10) / 10);
      out = [{ reps: 1, dist: wu, unit: 'mi', zone: 'E' }, ...steps, { reps: 1, dist: cd, unit: 'mi', zone: 'E' }];
    } else out = [{ reps: 1, dist: total, unit: 'mi', zone: 'E' }];
    if (strides) out.push({ reps: +strides[1], dist: 20, unit: 'sec', zone: 'R', rdist: 60, runit: 'sec', rzone: 'E' });
    const kind = /\brace\b/.test(t) ? 'race' : 'run';
    const title = long && !steps.length ? 'Long run ' + n1(total) + ' mi' : '';
    return { steps: out, kind, title, total: P().totals(out, 'run', pc).mi };
  }
  const stepsText = steps => { const pc = P().paces(); return steps.map(s => P().stepText(s, pc)).join(', '); };

  async function planRun(text) {
    const r = parseRun(text); if (!r) return null;
    const d = dates(text)[0] || addD(today(), 1);
    const pc = P().paces();
    const same = plans().filter(p => p.date === d && isRun(p) && deletable(p));
    const base = { date: d, kind: r.kind, title: r.title, notes: '', steps: r.steps, order: same[0] ? same[0].order : plans().filter(p => p.date === d).length };
    const row = P().rowFor(base, pc);
    if (same[0]) { const old = same[0]; await writeDoc(old.id, row); return [say((old.title ? 'Replaced "' + old.title + '" on ' : 'Updated ') + fd(d) + ': ' + row.title + ' (' + n1(row.planned_mi) + ' mi).', { rows: [stepsText(r.steps)], actions: [undoAction('Undo', () => writeDoc(old.id, strip(old)))] })]; }
    const id = P().newId(); await writeDoc(id, row);
    return [say('Added to ' + fd(d) + ': ' + row.title + ' (' + n1(row.planned_mi) + ' mi).' + (window.Coros ? ' It goes to your watch in a few seconds.' : ''), { rows: [stepsText(r.steps)], actions: [undoAction('Undo', () => deleteDoc(id)), { label: 'Open calendar', go: 'calendar' }] })];
  }

  // ---------- find a planned item from words ----------
  function pick(text, d) {
    const t = text.toLowerCase(); const L = plans().filter(p => p.date === d);
    if (/\b(lift|lifting|strength|gym|weights)\b/.test(t)) return L.filter(p => kindOf(p) === 'lift');
    if (/\b(run|long|tempo|threshold|intervals?|easy|race)\b/.test(t)) return L.filter(isRun);
    return L;
  }
  async function move(text) {
    const ds = dates(text); if (ds.length < 2) return [say('Tell me both days, e.g. "move Saturday\'s long run to Sunday".')];
    const L = pick(text, ds[0]).filter(deletable); if (!L.length) return [say('Nothing movable planned on ' + fd(ds[0]) + '.')];
    const p = L[0]; await P().write((db, uid) => db.doc(P().wPath(uid, p.id)).update({ date: ds[1], order: plans().filter(x => x.date === ds[1]).length }));
    return [say('Moved "' + (p.title || kindOf(p)) + '" from ' + fd(ds[0]) + ' to ' + fd(ds[1]) + '.' + (p.coros_id && window.Coros ? ' The new date goes to COROS automatically; delete the old one in the COROS app.' : ''), { actions: [undoAction('Undo', () => P().write((db, uid) => db.doc(P().wPath(uid, p.id)).update({ date: p.date, order: p.order || 0 })))] })];
  }
  async function remove(text) {
    const ds = dates(text); if (!ds.length) return [say('Which day? e.g. "delete Thursday\'s run".')];
    const L = pick(text, ds[0]); if (!L.length) return [say('Nothing planned on ' + fd(ds[0]) + '.')];
    const ok = L.filter(deletable); if (!ok.length) return [say('That one is already done or logged, so I left it alone. I only delete planned workouts.')];
    const p = ok[0]; await deleteDoc(p.id);
    return [say('Deleted "' + (p.title || kindOf(p)) + '" on ' + fd(p.date) + '.', { actions: [undoAction('Undo', () => writeDoc(p.id, strip(p)))] })];
  }

  // ---------- strength log from pasted text ----------
  function liftText(text) {
    const lines = String(text).split('\n'); const first = lines[0] || '';
    const isCmd = /\b(log|record|save|add)\b/i.test(first) && /\b(lift|lifting|strength|workout|session|gym|weights?)\b/i.test(first);
    const body = isCmd ? lines.slice(1).join('\n').trim() || first.replace(/^.*?(?:workout|session|lift|strength|weights?)\s*[:\-]?\s*/i, '') : text;
    const d = isCmd ? dates(first)[0] : null;
    return { body: body.trim(), date: d || today(), isCmd };
  }
  const looksLikeSets = t => { const L = String(t).split('\n').filter(l => /\d+\s*[x@×]\s*\d+|\d+\s*\/\s*\d+|\b\d+\s*(?:reps?|lb|lbs|kg)\b|\b(?:bw|bodyweight)\b/i.test(l)); return L.length >= 2; };
  function logLift(text) {
    const I = LPI(); if (!I || !I.parseRunning) return [say('The lift log isn\'t ready yet. Try again in a second.')];
    const { body, date } = liftText(text);
    if (!body || !looksLikeSets(body) && body.split('\n').length < 2) { st.await = 'lift'; st.liftDate = date; return [say('Paste the workout' + (date !== today() ? ' for ' + fd(date) : '') + '. Write it like your notes, one exercise per line, e.g.\nbench press 3x8 @135\npull-ups 10/8/7\nIf it wasn\'t today, start with a date line like 11/28.')]; }
    const S = I.parseRunning(body, date); if (!S.length) return [say('I couldn\'t find any sets in that. Put one exercise per line with its sets, like "squat 3x5 @185".')];
    let sets = 0, ex = 0; const bad = []; const rows = [];
    S.forEach(s => s.blocks.forEach(b => b.items.forEach(it => { ex++; sets += it.sets.length; if (!it.ex) bad.push(it.q); rows.push((S.length > 1 ? fd(s.date) + ' · ' : '') + (it.ex ? I.ex(it.ex).name : '? "' + it.q + '"') + ': ' + (it.sets.length ? it.sets.map(z => z.r + (z.l ? '@' + z.l.replace(/ lb$/, '') : '')).join(', ') : 'no sets')); })));
    st.await = null;
    return [say('Found ' + ex + ' exercise' + (ex === 1 ? '' : 's') + ', ' + sets + ' sets' + (S.length > 1 ? ' over ' + S.length + ' days' : ' for ' + fd(S[0].date)) + '.' + (bad.length ? ' ' + bad.length + ' didn\'t match an exercise; fix them on the review screen.' : ' Review it, then approve to save.'), { rows, actions: [{ label: 'Review and save', primary: 1, fn: () => { I.reviewLog(body, date); return ''; } }] })];
  }

  // ---------- lift progress: what's stalling ----------
  function liftTrends() {
    const I = LPI(); const F = D('lift_sets').filter(f => !+f.warmup && !+f.assumed && f.ex); const T = today();
    const by = new Map(); F.forEach(f => { if (!by.has(f.ex)) by.set(f.ex, []); by.get(f.ex).push(f); });
    const out = [];
    for (const [id, rs0] of by) {
      const rs = rs0.filter(r => r.date >= addD(T, -150)).sort((a, b) => a.date.localeCompare(b.date)); if (rs.length < 3) continue;
      const last = rs[rs.length - 1]; if (last.date < addD(T, -45)) continue;
      const x = I ? I.ex(id) : { name: last.name, eq: '' };
      const per = r => String(r.per || '').split(',').map(Number).filter(v => v > 0);
      const weighted = rs.filter(r => +r.top_lb > 0).length >= rs.length / 2;
      const score = r => { const p = per(r); const best = p.length ? Math.max(...p) : (+r.reps / Math.max(1, +r.sets)); return weighted && +r.top_lb > 0 ? +r.top_lb * (1 + best / 30) : +r.reps; };
      const sc = rs.map(r => ({ d: r.date, v: score(r), r })).filter(o => o.v > 0); if (sc.length < 3) continue;
      const k = Math.min(3, Math.floor(sc.length / 2)); const recent = sc.slice(-k), prior = sc.slice(-2 * k, -k);
      const mr = Math.max(...recent.map(o => o.v)), mp = Math.max(...prior.map(o => o.v)); const ch = mp ? (mr - mp) / mp : 0;
      const bestO = sc.reduce((a, o) => o.v > a.v ? o : a, sc[0]); const wksSinceBest = gap(bestO.d, T) / 7;
      const freq = rs.filter(r => r.date > addD(T, -28)).length / 4;
      const status = ch > 0.02 ? 'up' : ch < -0.03 ? 'down' : 'flat';
      const stalled = status !== 'up' && wksSinceBest >= 3;
      const lp = per(last); const avgRep = lp.length ? mean(lp) : (+last.reps / Math.max(1, +last.sets));
      out.push({ id, name: x.name, eq: x.eq || '', weighted, status, stalled, ch, wksSinceBest, freq, last, avgRep, n: rs.length });
    }
    return out;
  }
  function advice(o) {
    const bb = /barbell/.test(o.eq), step = bb ? '5-10 lb' : /dumbbell|kettlebell/.test(o.eq) ? 'the next dumbbell (about 5 lb)' : '5 lb';
    const lastTxt = (o.last.per ? o.last.per.split(',').join('/') : o.last.reps + ' reps') + (o.last.load && o.last.load !== 'BW' ? ' @ ' + o.last.load : '');
    let a;
    if (o.wksSinceBest >= 6) a = 'Stuck ' + r0(o.wksSinceBest) + ' weeks. Change the stimulus for 3-4 weeks: swap to a close variation or drop the load about 10% and build back.';
    else if (!o.weighted) a = o.avgRep >= 12 ? 'Reps are high. Add load (vest or belt, 5-10 lb) or move to a harder variation, then build reps again.' : 'Add one rep to your first set each session, or add a fourth set.';
    else if (o.avgRep >= 10) a = 'You\'re at the top of the rep range. Add ' + step + ' and drop back to about 6-8 reps.';
    else if (o.avgRep <= 5) a = 'Keep the load and add a rep to one set each session before going heavier.';
    else a = 'Keep the load and add 1-2 reps per set; once every set hits 10, add ' + step + '.';
    if (o.freq < 0.75) a += ' You\'ve only trained it ' + (o.freq * 4 === 0 ? 'once' : r0(o.freq * 4) + ' time' + (r0(o.freq * 4) === 1 ? '' : 's')) + ' in 4 weeks; once a week minimum helps.';
    return o.name + ' (last ' + lastTxt + '): ' + a;
  }
  function stagnation() {
    const L = liftTrends(); const out = [];
    if (!L.length) out.push(say('Not enough logged lifting yet to see trends. I need at least three sessions of a lift in the last few months.'));
    else {
      const stall = L.filter(o => o.stalled || o.status === 'down').sort((a, b) => b.wksSinceBest - a.wksSinceBest);
      const up = L.filter(o => o.status === 'up' && !o.stalled).sort((a, b) => b.ch - a.ch);
      if (stall.length) out.push(say('Push these. They\'ve stalled or slipped, measured by your best set (estimated max for loaded lifts, total reps for bodyweight):', { rows: stall.slice(0, 6).map(advice) }));
      else out.push(say('Nothing has stalled. Every lift you train regularly is still moving up.'));
      if (up.length) out.push(say('Still progressing, keep doing what you\'re doing: ' + up.slice(0, 6).map(o => o.name + ' (+' + r0(o.ch * 100) + '%)').join(', ') + '.'));
    }
    const run = runTrend(); if (run) out.push(run);
    return out;
  }
  function runTrend() {
    const R = D('runs'), T = today();
    const eff = (a, b) => mean(R.filter(r => r.date >= a && r.date <= b && r.type === 'E' && +r.easy_mpb > 0 && !+r.treadmill).map(r => +r.easy_mpb));
    const e1 = eff(addD(T, -41), T), e0 = eff(addD(T, -83), addD(T, -42));
    const rp = D('reps').filter(r => (r.band === 'T' || r.zone === 'T' || r.type === 'T') && +r.pace_s > 0);
    const tp = (a, b) => mean(rp.filter(r => r.date >= a && r.date <= b).map(r => +r.pace_s));
    const t1 = tp(addD(T, -41), T), t0 = tp(addD(T, -83), addD(T, -42));
    const lines = [];
    if (e1 && e0) { const c = (e1 - e0) / e0; lines.push('Easy-run efficiency (meters per heartbeat) is ' + (Math.abs(c) < 0.01 ? 'flat' : c > 0 ? 'up ' + n1(c * 100) + '%' : 'down ' + n1(-c * 100) + '%') + ' vs the 6 weeks before.' + (Math.abs(c) < 0.01 ? ' To move it: keep easy runs truly easy and add 10% easy volume, or 6x20 sec strides twice a week.' : '')); }
    if (t1 && t0) { const c = (t0 - t1) / t0; lines.push('Threshold rep pace is ' + (Math.abs(c) < 0.01 ? 'flat at ' + pace(t1) + '/mi' : c > 0 ? 'faster by ' + r0(t0 - t1) + ' sec/mi' : 'slower by ' + r0(t1 - t0) + ' sec/mi') + '.' + (Math.abs(c) < 0.01 ? ' Extend T time rather than pace: add one rep or lengthen reps by a quarter mile.' : '')); }
    return lines.length ? say('Running:', { rows: lines }) : null;
  }

  // ---------- muscle volume ----------
  function muscles() {
    const I = LPI(); if (!I) return [say('Lift data isn\'t loaded yet.')];
    const F = D('lift_sets').filter(f => !+f.warmup && f.date > addD(today(), -28)); const m = new Map();
    F.forEach(f => { const x = I.ex(f.ex); (x.pri || []).forEach(k => m.set(k, (m.get(k) || 0) + (+f.sets || 0))); (x.sec || []).forEach(k => m.set(k, (m.get(k) || 0) + 0.5 * (+f.sets || 0))); });
    const big = ['chest', 'lats', 'middle back', 'shoulders', 'quadriceps', 'hamstrings', 'glutes', 'biceps', 'triceps', 'abdominals', 'calves'];
    const wk = big.map(k => [k, (m.get(k) || 0) / 4]).sort((a, b) => a[1] - b[1]);
    const low = wk.filter(([, v]) => v < 6), name = k => I.MNAME[k] || k;
    return [say('Weekly working sets per muscle, last 4 weeks (primary muscle counts a full set, secondary half):', { rows: wk.slice().reverse().map(([k, v]) => name(k) + ': ' + n1(v) + ' sets/wk') }),
      say(low.length ? 'Lowest: ' + low.map(([k]) => name(k)).join(', ') + '. Around 10 sets a week per muscle is a common target for growth; adding 2-4 sets a week to these is the quickest win.' : 'Every major muscle is getting at least 6 sets a week.')];
  }

  // ---------- readiness ----------
  function readiness(text) {
    const T = today(), W = D('wellness').filter(r => r.date >= addD(T, -40)); const fit = (dash.data('fitness').data || []).filter(r => +r.projected !== 1); const f = fit[fit.length - 1];
    const last = [...W].reverse().find(r => r.hrv != null || r.sleep_min != null || r.rhr != null);
    const avg = (k, n) => mean(W.filter(r => r.date > addD(T, -n) && r[k] != null).map(r => +r[k]));
    const flags = [], good = [];
    if (last && last.hrv != null) { const lo = last.hrv_lo || (avg('hrv', 28) || 0) * 0.85; if (last.hrv < lo) flags.push('HRV ' + last.hrv + ' ms is below your normal range' + (last.hrv_lo ? ' (' + last.hrv_lo + '-' + last.hrv_hi + ')' : '')); else good.push('HRV ' + last.hrv + ' ms is in range'); }
    if (last && last.sleep_min != null) { if (last.sleep_min < 390) flags.push('only ' + hm(last.sleep_min) + ' sleep'); else good.push(hm(last.sleep_min) + ' sleep'); }
    const rr = avg('rhr', 28); if (last && last.rhr != null && rr) { if (last.rhr >= rr + 4) flags.push('resting HR ' + last.rhr + ', ' + r0(last.rhr - rr) + ' above your 4-week average'); else good.push('resting HR ' + last.rhr); }
    if (f) { if (f.tsb < -25) flags.push('form ' + r0(f.tsb) + ' (heavy recent load)'); else good.push('form ' + (f.tsb > 0 ? '+' : '') + r0(f.tsb)); }
    if (!last && !f) return [say('I need wellness data from COROS or activities with heart rate to judge readiness. Connect COROS in Settings > Connections.')];
    const day = /tomorrow/i.test(text) ? addD(T, 1) : T;
    const next = plans().filter(p => p.date === day && isRun(p)).sort((a, b) => (+b.planned_pts || 0) - (+a.planned_pts || 0))[0];
    const hard = next && P().parseSteps(next.steps).some(s => s.zone && s.zone !== 'E');
    let verdict, actions = [];
    if (!flags.length) verdict = 'Good to go.' + (next ? ' ' + next.title + ' is on for ' + (day === T ? 'today' : 'tomorrow') + '.' : '');
    else if (flags.length === 1) verdict = 'Mostly fine, one flag. ' + (hard ? 'Do ' + next.title + ' but stop a rep early if paces feel harder than usual.' : 'Keep it easy as planned.');
    else { verdict = 'Back off ' + (day === T ? 'today' : 'tomorrow') + '.' + (hard ? ' I\'d swap ' + next.title + ' for an easy run of the same distance.' : ' Easy running or rest.'); if (hard) actions.push({ label: 'Make it easy', primary: 1, fn: async () => { const row = P().rowFor({ date: next.date, kind: 'run', title: '', notes: 'Swapped to easy (readiness).', steps: [{ reps: 1, dist: Math.round(+next.planned_mi || 5), unit: 'mi', zone: 'E' }], order: next.order }, P().paces()); await writeDoc(next.id, row); return 'Changed to ' + row.title + '. The hard session can move to later in the week.'; } }); }
    return [say(verdict, { rows: [...flags.map(x => '⚠ ' + x), ...good.map(x => '✓ ' + x)], actions })];
  }

  // ---------- habits: which weekdays you use for what ----------
  function habits() {
    const R = D('runs').filter(r => r.date >= addD(today(), -84)); const cnt = (f) => { const c = Array(7).fill(0); R.filter(f).forEach(r => c[dow(r.date)]++); return c; };
    const longC = Array(7).fill(0); const wk = new Map(); R.forEach(r => { const k = monday(r.date); if (!wk.has(k) || +r.miles > +wk.get(k).miles) wk.set(k, r); }); [...wk.values()].forEach(r => longC[dow(r.date)]++);
    const qC = cnt(r => ['T', 'I', 'M', 'R'].includes(r.type)); const allC = cnt(() => true);
    const liftC = Array(7).fill(0); D('activities').filter(a => a.sport === 'training' && a.date >= addD(today(), -84)).forEach(a => liftC[dow(a.date)]++);
    const top = (c, n, not) => c.map((v, i) => [i, v]).filter(([i]) => !(not || []).includes(i)).sort((a, b) => b[1] - a[1]).slice(0, n).map(([i]) => i);
    const longDay = longC.some(v => v) ? top(longC, 1)[0] : 6;
    const q = qC.some(v => v) ? top(qC, 2, [longDay]) : [2, 4];
    const restDay = top(allC.map(v => -v), 1, [longDay, ...q])[0];
    const liftN = Math.round(D('activities').filter(a => a.sport === 'training' && a.date > addD(today(), -28)).length / 4);
    const liftDays = top(liftC, Math.max(0, Math.min(4, liftN)), []);
    const avgMi = D('daily').filter(r => r.date > addD(today(), -28)).reduce((s, r) => s + (+r.miles || 0), 0) / 4;
    return { longDay, q: q.sort(), restDay, liftDays, avgMi };
  }
  function weekFor(mon, miles, focus) {
    const H = habits(); const days = []; const pc = P().paces();
    const long = Math.round(Math.min(miles * 0.3, focus === 'marathon' ? 22 : 16) * 2) / 2;
    const qMi = Math.round(miles * 0.17); const qs = H.q.slice(0, miles < 20 ? 1 : 2);
    const easyDays = [0, 1, 2, 3, 4, 5, 6].filter(d => d !== H.longDay && !qs.includes(d) && d !== H.restDay);
    const easyMi = Math.max(0, miles - long - qMi * qs.length); const per = easyDays.length ? Math.max(3, Math.round(easyMi / easyDays.length * 2) / 2) : 0;
    const dateOf = d => addD(mon, (d + 6) % 7);
    const qText = (i) => { const tMi = Math.max(2, Math.round(qMi * 0.45)); if (i === 0) return (tMi >= 4 ? (tMi / 2 | 0) + 'x2 mi T' : tMi + 'x1 mi T') + ', ' + qMi + ' mi total'; if (focus === 'marathon') return Math.max(4, Math.round(qMi * 0.6)) + ' mi M, ' + qMi + ' mi total'; if (focus === 'taper') return '4x1000 m I, ' + qMi + ' mi total'; return Math.max(4, Math.min(6, Math.round(qMi * 0.5))) + 'x1000 m I, ' + qMi + ' mi total'; };
    qs.forEach((d, i) => { const r = parseRun(qText(i)); days.push({ date: dateOf(d), kind: 'run', steps: r.steps, title: '' }); });
    days.push({ date: dateOf(H.longDay), kind: 'run', title: 'Long run ' + n1(long) + ' mi', steps: [{ reps: 1, dist: long, unit: 'mi', zone: 'E' }] });
    easyDays.forEach(d => days.push({ date: dateOf(d), kind: 'run', title: '', steps: [{ reps: 1, dist: per, unit: 'mi', zone: 'E' }] }));
    H.liftDays.forEach(d => days.push({ date: dateOf(d), kind: 'lift', title: 'Lift', steps: [] }));
    return days.sort((a, b) => a.date.localeCompare(b.date)).map(w => ({ ...w, row: P().rowFor({ ...w, notes: '', order: 0 }, pc) }));
  }
  async function addDays(list) {
    let added = 0, skipped = 0; const ids = [];
    for (const w of list) { const taken = plans().some(p => p.date === w.date && kindOf(p) === w.kind); if (taken) { skipped++; continue; } const id = P().newId(); const row = { ...w.row, order: plans().filter(p => p.date === w.date).length }; if (w.kind === 'lift') Object.assign(row, { lift: JSON.stringify({ v: 1, blocks: [] }), lift_done: 0 }); await writeDoc(id, row); ids.push(id); added++; }
    return { added, skipped, ids };
  }
  function weekPlan(text) {
    const T = today(); const mon = /this week/i.test(text) ? monday(T) : addD(monday(T), 7);
    const H = habits(); const m = String(text).match(/(\d+)\s*(?:mi|miles)/i); const miles = m ? +m[1] : Math.max(10, Math.round(H.avgMi));
    const list = weekFor(mon, miles, 'build').filter(w => w.date >= T);
    const sum = list.filter(w => w.kind === 'run').reduce((s, w) => s + (+w.row.planned_mi || 0), 0);
    return [say('Week of ' + fd(mon, { day: 'numeric', month: 'short' }) + ', about ' + r0(sum) + ' mi, laid out on the days you usually run long, do quality and lift (from your last 12 weeks):', { rows: list.map(w => fd(w.date) + ': ' + (w.kind === 'lift' ? 'Lift' : w.row.title + ' · ' + n1(w.row.planned_mi) + ' mi')), actions: [{ label: 'Add to calendar', primary: 1, fn: async () => { const r = await addDays(list); return 'Added ' + r.added + ' session' + (r.added === 1 ? '' : 's') + (r.skipped ? ', skipped ' + r.skipped + ' day' + (r.skipped === 1 ? '' : 's') + ' that already had one' : '') + '.'; } }] })];
  }
  function racePlan(text) {
    const t = text.toLowerCase(); const dist = /marathon/.test(t) && !/half/.test(t) ? 'marathon' : /half|13\.1/.test(t) ? 'half' : /10\s?k/.test(t) ? '10k' : /5\s?k/.test(t) ? '5k' : null;
    const rd = dates(text).filter(d => d > today()).pop();
    if (!dist || !rd) return [say('Tell me the race and date, e.g. "build a plan for a half marathon on April 12".')];
    const T = today(), H = habits(); const start = addD(monday(T), 7); const weeks = Math.floor(gap(start, monday(rd)) / 7) + 1;
    if (weeks < 3) return [say('That race is under 3 weeks out. Ask me to plan this week or next instead.')];
    const taper = dist === 'marathon' ? 3 : 2; const base = Math.max(12, H.avgMi); const peakCap = { marathon: 1.45, half: 1.35, '10k': 1.3, '5k': 1.25 }[dist];
    const W = []; let mi = base;
    for (let i = 0; i < Math.min(weeks, 24); i++) {
      const left = weeks - i; let m, phase;
      if (left <= taper) { m = W.length ? Math.max(...W.map(w => w.mi)) * (dist === 'marathon' ? [0.45, 0.65, 0.8][left - 1] : [0.5, 0.7][left - 1]) : base; phase = 'taper'; }
      else { const cut = (i + 1) % 4 === 0; if (i && !cut) mi = Math.min(base * peakCap, mi * 1.06); m = cut ? mi * 0.8 : mi; phase = i < (weeks - taper) / 2 ? 'base' : 'build'; }
      W.push({ mon: addD(start, 7 * i), mi: Math.round(m), phase });
    }
    const focus = w => w.phase === 'taper' ? 'taper' : dist === 'marathon' && w.phase === 'build' ? 'marathon' : 'build';
    return [say(weeks + '-week plan to your ' + (dist === 'half' ? 'half marathon' : dist) + ' on ' + fd(rd, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + ', starting from your recent ' + r0(base) + ' mi/wk. Every 4th week steps back; the last ' + taper + ' taper.', { rows: W.map(w => 'Week of ' + fd(w.mon, { day: 'numeric', month: 'short' }) + ': ' + w.mi + ' mi · ' + w.phase), actions: [{ label: 'Add all ' + W.length + ' weeks', primary: 1, fn: async () => { let all = []; W.forEach(w => { all = all.concat(weekFor(w.mon, w.mi, focus(w)).filter(x => x.date < rd)); }); all.push({ date: rd, kind: 'race', title: (dist === 'half' ? 'Half marathon' : dist === 'marathon' ? 'Marathon' : dist.toUpperCase()) + ' race', steps: [{ reps: 1, dist: { marathon: 26.2, half: 13.1, '10k': 6.2, '5k': 3.1 }[dist], unit: 'mi', zone: { marathon: 'M', half: 'T', '10k': 'T', '5k': 'I' }[dist] }], row: P().rowFor({ date: rd, kind: 'race', title: (dist === 'half' ? 'Half marathon' : dist === 'marathon' ? 'Marathon' : dist.toUpperCase()) + ' race', notes: '', steps: [{ reps: 1, dist: { marathon: 26.2, half: 13.1, '10k': 6.2, '5k': 3.1 }[dist], unit: 'mi', zone: { marathon: 'M', half: 'T', '10k': 'T', '5k': 'I' }[dist] }], order: 0 }, P().paces()) }); const r = await addDays(all.filter(x => x.date >= T)); return 'Added ' + r.added + ' sessions through race day' + (r.skipped ? ', kept ' + r.skipped + ' days you already had planned' : '') + '. Easy runs carry no pace target.'; } }] })];
  }
  function adjustWeek() {
    const T = today(), end = addD(monday(T), 6); const L = plans().filter(p => p.date >= T && p.date <= end && isRun(p) && deletable(p));
    if (!L.length) return [say('Nothing left to adjust this week.')];
    const hard = L.filter(p => P().parseSteps(p.steps).some(s => s.zone && s.zone !== 'E'));
    const rows = L.map(p => { const h = hard.includes(p); const mi = Math.max(3, Math.round((+p.planned_mi || 0) * 0.8)); return { p, mi, h, txt: fd(p.date) + ': ' + p.title + ' → ' + (h ? 'easy ' + mi + ' mi' : 'easy ' + mi + ' mi') }; });
    return [say('Lighter version of the rest of this week: quality turned into easy running and every run cut about 20%.', { rows: rows.map(r => r.txt), actions: [{ label: 'Apply', primary: 1, fn: async () => { const pc = P().paces(); for (const r of rows) await writeDoc(r.p.id, P().rowFor({ date: r.p.date, kind: 'run', title: '', notes: 'Lightened.', steps: [{ reps: 1, dist: r.mi, unit: 'mi', zone: 'E' }], order: r.p.order }, pc)); return 'Done. ' + rows.length + ' runs updated.'; } }] })];
  }

  // ---------- quick facts ----------
  function paces() { const p = P().paces(); return [say('Your training paces' + (p.V ? ' (VDOT ' + p.V.toFixed(1) + ')' : '') + ':', { rows: ['Easy: by feel, no pace target', 'Marathon: ' + pace(p.M) + '/mi', 'Threshold: ' + pace(p.T) + '/mi', 'Interval: ' + pace(p.I) + '/mi', 'Repetition: ' + pace(p.R) + '/mi'] })]; }
  function week() {
    const G = window.GriffinTiles; if (!G) return [say('Still loading.')]; const c = G.ctx();
    const pick2 = (g, k) => { const o = G.REG[g][k].f(c); return G.REG[g][k].label + ': ' + o.val + (o.unit ? ' ' + o.unit : '') + (o.det ? ' (' + o.det + ')' : ''); };
    return [say('This week so far:', { rows: [pick2('week', 'running'), pick2('week', 'strength'), pick2('week', 'load'), pick2('week', 'next'), pick2('week', 'recovery')] })];
  }
  const FACTS = [[/miles? (this|so far this) year|year to date|ytd/, 'run', 'ytd'], [/miles? this month/, 'run', 'mtd'], [/last month/, 'run', 'mom'], [/last (4|four) weeks|per week|weekly (mileage|miles)/, 'run', 'l4w'], [/last 7 days|past week/, 'run', 'l7'], [/longest run/, 'run', 'long'], [/easy pace/, 'run', 'easy'], [/easy (hr|heart)/, 'run', 'ehr'], [/vdot/, 'run', 'vdot'], [/\bfitness\b|\bctl\b/, 'run', 'ctl'], [/\bform\b|\btsb\b/, 'run', 'tsb'], [/quality miles/, 'run', 'quality'], [/runs this year|how many runs/, 'run', 'runs'], [/lift(s|ing)? (sessions )?this year|strength sessions/, 'lift', 'ytd'], [/sets (this|last) week|sets last 7/, 'lift', 'sets7'], [/last (lift|session|workout)/, 'lift', 'last'], [/next lift/, 'lift', 'next'], [/\bhrv\b/, 'week', 'hrv7'], [/sleep/, 'week', 'sleep7'], [/resting (hr|heart)/, 'week', 'rhr7']];
  function fact(t) { const G = window.GriffinTiles; if (!G) return null; const f = FACTS.find(([re]) => re.test(t)); if (!f) return null; const o = G.REG[f[1]][f[2]].f(G.ctx()); return [say(G.REG[f[1]][f[2]].label + ': ' + o.val + (o.unit ? ' ' + o.unit : '') + (o.det ? '. ' + o.det.charAt(0).toUpperCase() + o.det.slice(1) + '.' : '.'))]; }
  function liftPlan(text) { const d = dates(text)[0] || today(); const LP = window.RFLiftPlan; if (LP && LP.edit) { LP.edit(null, d); return [say('Opened the lift planner for ' + fd(d) + '. Tap exercises to build it.')]; } return [say('Open Lift > Plan to build it.')]; }
  function help() { return [say('I run on your device, no account or key needed. Things I can do:', { rows: ['"Log strength workout" then paste your notes', '"What should I push?" finds stalled lifts and what to change', '"Am I ready for tomorrow?" checks HRV, sleep, resting HR and form', '"Wednesday 3x2 mi T, 9 mi total" or "easy 6 tomorrow" adds a run', '"Move Saturday\'s long run to Sunday" · "Delete Thursday\'s run"', '"Plan next week" · "Build a plan for a half marathon on April 12"', '"Make this week lighter" · "My paces" · "Which muscles am I neglecting?"', '"Miles this month" · "Longest run" · "How\'s my week?"', 'Open questions ("What should I optimize before my race?", "Why is my easy HR up?") go to the AI model when one is set up: free on-device AI or your own key, in Settings > AI'] })]; }

  // ---------- router ----------
  const st = { await: null, liftDate: null };
  // o.ai: an AI model is available (on-device or the user's key). Open questions go to it; the rules keep commands and quick facts.
  const AI_FIRST = /^(ai\b|ask ai\b)|\b(why|explain|optimi[sz]|improv|analy[sz]|compare|advice|advise|recommend|suggest|what do you think|should i (change|add|cut|drop|swap|focus)|how (can|do|should) i (get|run|race|build|train|improve)|weak(ness|est)?|limiter|bottleneck|trend)/;
  const toAI = text => [{ ai: true, text: text.replace(/^(ask ai|ai)\b[:,]?\s*/i, '') || text }];
  async function ask(raw, o) {
    const text = String(raw || '').trim(); const t = text.toLowerCase(); if (!text) return [];
    const ai = !!(o && o.ai);
    try {
      if (st.await === 'lift' && (looksLikeSets(text) || text.split('\n').length > 1)) return logLift('log lift ' + (st.liftDate && st.liftDate !== today() ? st.liftDate : '') + '\n' + text);
      st.await = null;
      if (ai && AI_FIRST.test(t) && !looksLikeSets(text)) return toAI(text);
      if (/^(help|\?|what can you do)/.test(t)) return help();
      if ((/\b(log|record|save)\b/.test(t) && /\b(lift|lifting|strength|gym|weights?|workout|session)\b/.test(t) && !/\brun\b/.test(t)) || looksLikeSets(text)) return logLift(text);
      if (/stagnat|plateau|stall|stuck|what should i (push|progress|focus)|which (lifts|exercises|workouts)|push (harder|next)|load up|not progressing|progress(ion)?\b/.test(t)) return stagnation();
      if (/muscle|neglect|under.?train|imbalance|volume per/.test(t)) return muscles();
      if (/\bready\b|readiness|recover|go hard|should i (run|train|lift)|how do i feel|tired today/.test(t)) return readiness(t);
      if (/(lighter|cut back|scale back|deload|easier|reduce|back off).*(week)|(week).*(lighter|easier)|adjust (this|my) week/.test(t)) return adjustWeek();
      if (/\b(move|shift|push back|reschedule)\b/.test(t)) return move(text);
      if (/\b(delete|remove|cancel|drop)\b/.test(t)) return remove(text);
      if (/(build|make|create|write|need).*(plan|block|schedule).*(5\s?k|10\s?k|half|marathon)|(plan|training) for (a |my |the )?(5\s?k|10\s?k|half|marathon)/.test(t)) return racePlan(text);
      if (/plan (next|this) week|lay out|next week|week plan/.test(t)) return weekPlan(text);
      if (/\b(plan|build|make|add|schedule)\b.*\b(lift|strength|gym)\b/.test(t)) return liftPlan(text);
      if (/\b(my|what('s| is| are)?( my)?|show( me)?|training|current) paces?\b|^paces?\??$/.test(t) && !/\d/.test(t)) return paces();
      const f = fact(t); if (f) return f;
      if (/how('s| is) my week|this week|week so far|status|summary|how am i doing/.test(t)) return week();
      const pr = await planRun(text); if (pr) return pr;
      if (ai) return toAI(text);
      return [say('I didn\'t catch that.'), ...help()];
    } catch (e) { console.error('coach', e); return [say('Something went wrong: ' + (e.message || e))]; }
  }
  window.GriffinBrain = { ask, parseRun, dates, liftTrends, habits, weekFor, state: st };
})();
