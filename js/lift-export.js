// Lift log export: the lifting log as the two CSVs it was first loaded from (Settings > Import and export):
//   lifts.csv      date,lift,series,total,weighted,detail,form_note   (one row per lift per session, working sets only)
//   lift_legs.csv  date,legs_trained,leg_detail
// Rows from the loaded CSVs come out exactly as they went in, in the same order. Sessions logged in Griffin since then are
// written in the same style and added after them, grouped by lift like the original file. Where the loaded CSV already has
// a row for that lift on that day, the CSV row is kept and the Griffin one is left out.
// build() is pure (no DOM), so it can be checked against a backup file outside the browser.
(function () {
  const COLS = ['date', 'lift', 'series', 'total', 'weighted', 'detail', 'form_note'];
  const LEG_COLS = ['date', 'legs_trained', 'leg_detail'];
  // Griffin exercise -> lift name and variation prefix used in the original log.
  const FAM = {
    'pullups': ['Pull-ups', ''], 'weighted-pull-ups': ['Pull-ups', ''],
    'ring-dips': ['Dips', 'Ring'], 'weighted-ring-dips': ['Dips', 'Ring'], 'bench-dips': ['Dips', 'Bench'], 'weighted-bench-dip': ['Dips', 'Bench'],
    'ring-push-up': ['Push-ups', 'Ring'], 'decline-ring-push-up': ['Push-ups', 'Decline ring'], 'weighted-decline-push-up-kb-handles': ['Push-ups', 'Decline KB handle'],
    'push-ups-close-triceps-position': ['Push-ups', 'Diamond (floor)'], 'pushups': ['Push-ups', 'Floor'],
    'single-arm-kettlebell-overhead-press': ['Overhead press (SA)', ''],
    'ring-row': ['Rows (BW)', 'BW / ring rows'], 'one-arm-kettlebell-row': ['Rows (KB)', ''], 'one-arm-dumbbell-row': ['Rows (DB)', ''],
    'two-hand-kettlebell-curl': ['2H curls', '']
  };
  const BW_LIFTS = ['Pull-ups', 'Dips', 'Push-ups', 'Rows (BW)']; // load is added weight: "+12lb"
  const ORDER = ['Pull-ups', 'Overhead press (SA)', 'Push-ups', 'Dips', '2H curls', 'Rows (BW)', 'Rows (KB)', 'Rows (DB)'];
  // Short names the leg-work column uses (and that its reader in liftplan.js maps back to the same exercises).
  const LEG_SHORT = { 'two-arm-kettlebell-swing': 'swings', 'kettlebell-split-squat': 'split squat', 'goblet-squat': 'goblet', 'kettlebell-lunge': 'lunge',
    'kettlebell-b-stance-rdl': 'B-stance RDL', 'front-squats-with-two-kettlebells': 'rack squat', 'weighted-hip-bridge': 'hip bridge',
    'kettlebell-lateral-squat': 'lateral squat', 'bodyweight-squat': 'bw squats' };
  const LEGM = ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors'];

  const num = v => { const n = Math.round(v * 100) / 100; return String(n); };
  const lb = l => { const m = String(l == null ? '' : l).match(/(\d+(?:\.\d+)?)\s*(kg)?/i); return m ? Math.round(+m[1] * (m[2] ? 2.2046 : 1) * 10) / 10 : 0; };
  const parseLift = p => { try { const L = typeof p.lift === 'string' ? JSON.parse(p.lift) : p.lift; return L && Array.isArray(L.blocks) ? L : null; } catch (e) { return null; } };

  // One Griffin-logged exercise group (same lift, same day) -> one row in the original style.
  function rowFor(date, lift, fam, sets, form, labels) {
    const bw = BW_LIFTS.includes(lift);
    const total = sets.reduce((a, s) => a + s.r, 0);
    const loads = [...new Set(sets.map(s => s.l))];
    const top = Math.max(0, ...loads);
    let series, detail;
    if (loads.length === 1) {
      const L = loads[0];
      if (bw) { series = lift === 'Pull-ups' ? (L ? '+' + num(L) + 'lb' : 'Bodyweight') : ((fam || 'Bodyweight') + (L ? ' +' + num(L) + 'lb' : '')); detail = sets.map(s => num(s.r)).join(',') + (L ? ' @' + num(L) : ''); }
      else { series = L ? num(L) + 'lb' : 'Bodyweight'; detail = sets.map(s => num(s.r)).join(','); }
    } else {
      detail = sets.map(s => s.l ? num(s.r) + '@' + num(s.l) : num(s.r)).join(', ');
      if (lift === 'Pull-ups') {
        const firstBw = sets.findIndex(s => !s.l); const finish = firstBw > 0 && sets.slice(firstBw).every(s => !s.l) && new Set(sets.filter(s => s.l).map(s => s.l)).size === 1;
        series = finish ? '+' + num(top) + 'lb (BW finish)' : 'Mixed (' + loads.slice().sort((a, b) => a - b).map(l => l ? '+' + num(l) : 'BW').join(' / ') + ' sets)';
      } else series = bw ? (fam || 'Bodyweight') + ' +' + num(top) + 'lb' : num(top) + 'lb';
    }
    // Reuse the log's own name for that variation ("+35lb (BW finish)" for "+35lb"), latest one first.
    const plain = t => String(t).replace(/\s*\([^)]*\)/g, '').trim();
    const own = (labels || []).slice().reverse().find(t => t === series) || (labels || []).slice().reverse().find(t => plain(t) === plain(series));
    if (own) series = own;
    const weighted = lift === 'Pull-ups' ? sets.filter(s => s.l > 0).reduce((a, s) => a + s.r, 0) : total;
    return { date, lift, series, total: num(total), weighted: lift === 'Pull-ups' && !weighted ? '' : num(weighted), detail, form_note: form || '' };
  }

  // input: { lifts, legs (rows from the loaded CSVs), plan (workout docs), ex(id) -> library exercise }
  function build({ lifts, legs, plan, ex }) {
    lifts = Array.isArray(lifts) ? lifts : []; legs = Array.isArray(legs) ? legs : []; plan = Array.isArray(plan) ? plan : [];
    const X = id => (ex && ex(id)) || { id, name: id, pri: [] };
    const isLeg = id => !FAM[id] && (X(id).pri || []).some(m => LEGM.includes(m));
    const have = new Set(lifts.map(r => r.date + '|' + r.lift));
    const labels = new Map(); lifts.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).forEach(r => { if (!labels.has(r.lift)) labels.set(r.lift, []); labels.get(r.lift).push(r.series); });
    const haveLegs = new Set(legs.map(r => r.date));
    const added = [], addedLegs = [];
    const sessions = plan.filter(p => p && !p._del && p.kind === 'lift' && p.date)
      .map(p => ({ p, L: parseLift(p) })).filter(o => o.L)
      .sort((a, b) => a.p.date.localeCompare(b.p.date) || (+a.p.order || 0) - (+b.p.order || 0));
    const legsByDate = new Map();
    sessions.forEach(({ p, L }) => {
      const logged = L.blocks.some(b => b.items.some(it => Array.isArray(it.log) && it.log.some(s => +s.r > 0)));
      if (!+p.lift_done && !logged) return; // planned, never done
      const groups = new Map();
      if (!legsByDate.has(p.date)) legsByDate.set(p.date, []);
      L.blocks.forEach(b => {
        if (b.label === 'Warm-up') return; // the log counts working sets only
        b.items.forEach(it => {
          const sets = (Array.isArray(it.log) ? it.log : []).filter(s => +s.r > 0).map(s => ({ r: +s.r, l: lb(s.l || it.load) }));
          if (!sets.length) return;
          if (isLeg(it.ex)) { const top = Math.max(0, ...sets.map(s => s.l)); legsByDate.get(p.date).push((LEG_SHORT[it.ex] || X(it.ex).name.toLowerCase()) + (top ? ' ' + num(top) : '')); return; }
          const f = FAM[it.ex] || [X(it.ex).name, ''];
          const k = f[0] + '|' + f[1];
          if (!groups.has(k)) groups.set(k, { lift: f[0], fam: f[1], sets: [], form: [] });
          const g = groups.get(k); g.sets.push(...sets); if (it.form) g.form.push(it.form);
        });
      });
      groups.forEach(g => { if (!have.has(p.date + '|' + g.lift)) added.push(rowFor(p.date, g.lift, g.fam, g.sets, g.form.join('; '), labels.get(g.lift))); });
    });
    legsByDate.forEach((items, d) => { if (!haveLegs.has(d)) addedLegs.push({ date: d, legs_trained: items.length ? '1' : '0', leg_detail: items.join(', ') }); });
    // Two sessions on one day with the same lift give two rows, as they were logged.
    const rank = l => { const i = ORDER.indexOf(l); return i < 0 ? ORDER.length : i; };
    added.sort((a, b) => rank(a.lift) - rank(b.lift) || (rank(a.lift) === ORDER.length ? a.lift.localeCompare(b.lift) : 0) || a.date.localeCompare(b.date));
    const pick = (r, cols) => Object.fromEntries(cols.map(c => [c, r[c] == null ? '' : String(r[c])]));
    return {
      lifts: lifts.map(r => pick(r, COLS)).concat(added),
      legs: legs.map(r => pick(r, LEG_COLS)).concat(addedLegs.sort((a, b) => a.date.localeCompare(b.date))),
      added: added.length, addedLegs: addedLegs.length
    };
  }
  // Same quoting as d3.csvFormat (the reader the log was loaded with).
  const cell = v => { const s = v == null ? '' : String(v); return /["\n\r,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = (rows, cols) => [cols.join(',')].concat(rows.map(r => cols.map(c => cell(r[c])).join(','))).join('\n');

  // ---- in the app ----
  function current() {
    const d = k => ((window.dash && dash.data(k)) || {}).data || [];
    const I = window.RFLiftPlan && window.RFLiftPlan._;
    return build({ lifts: d('lifts'), legs: d('lift_legs'), plan: d('plan'), ex: I ? I.ex : null });
  }
  async function save(name, text) {
    const f = new File([text], name, { type: 'text/csv' });
    if (navigator.canShare && navigator.canShare({ files: [f] }) && /iPhone|iPad|Android/i.test(navigator.userAgent)) { try { await navigator.share({ files: [f], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }
  const stamp = () => new Date().toISOString().slice(0, 10);
  async function exportLifts() { const R = current(); await save('lifts (' + stamp() + ').csv', csv(R.lifts, COLS) + '\n'); return R; }
  async function exportLegs() { const R = current(); await save('lift_legs (' + stamp() + ').csv', csv(R.legs, LEG_COLS) + '\n'); return R; }

  const api = { build, csv, COLS, LEG_COLS, exportLifts, exportLegs, current };
  if (typeof window !== 'undefined') window.GriffinLiftExport = api;
  if (typeof module !== 'undefined') module.exports = api;
})();
