// Lift planning: exercise library with muscle maps, a session builder (straight sets and supersets),
// shorthand entry ("3x5 power pullups then superset 3x weighted pullups, 3x kb press"), set logging,
// and a muscle view (weekly sets per muscle, top compounds, reps per set) built from what you log.
(function () {
  const { h, esc, fmtD, cleanAxis, grid, measure, tipFor, showTip } = window.RF;
  const $ = id => document.getElementById(id);
  const LIB = window.GriffinExLib;
  const MUS = LIB.muscles;
  const MNAME = { chest: 'Chest', shoulders: 'Shoulders', triceps: 'Triceps', lats: 'Lats', 'middle back': 'Mid back', traps: 'Traps', biceps: 'Biceps', forearms: 'Forearms', 'lower back': 'Low back', abdominals: 'Abs', quadriceps: 'Quads', hamstrings: 'Hamstrings', glutes: 'Glutes', calves: 'Calves', adductors: 'Adductors', abductors: 'Abductors', neck: 'Neck' };
  const GROUPS = [['Push', ['chest', 'shoulders', 'triceps']], ['Pull', ['lats', 'middle back', 'traps', 'biceps', 'forearms']], ['Legs', ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors']], ['Core', ['abdominals', 'lower back', 'neck']]];
  const EQN = { 'body only': 'Bodyweight', kettlebells: 'Kettlebell', dumbbell: 'Dumbbell', barbell: 'Barbell', cable: 'Cable', machine: 'Machine', bands: 'Band', other: 'Other', 'medicine ball': 'Med ball', 'exercise ball': 'Swiss ball', 'e-z curl bar': 'EZ bar', rings: 'Rings' };
  const SEC = 0.5; // a set counts 1 for each primary muscle and 0.5 for each secondary muscle
  const { today, addDays, monday } = window.RF;
  const n1 = v => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
  const newId = () => 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const wPath = (uid, id) => 'data/users/' + uid + '/plan/workouts/' + id;
  async function write(fn) { try { const c = await dash.ctx(); if (!c) throw new Error('signed out'); await fn(c.db, c.uid); return true; } catch (e) { console.error(e); window.RF.toast('That wasn\'t saved. Check your connection and try again.'); return false; } }

  // ---------- library ----------
  const EX = new Map();
  LIB.rows.forEach(r => EX.set(r[0], { id: r[0], name: r[1], eq: LIB.equipment[r[2]], mech: r[3], force: r[4], cat: LIB.categories[r[5]], pri: r[7].map(i => MUS[i]), sec: r[8].map(i => MUS[i]), custom: !!r[9] }));
  const userLib = () => { const d = dash.data('liftlib'); const row = d && d.data && d.data[0]; try { return row && row.items ? JSON.parse(row.items) : []; } catch (e) { return []; } };
  function syncUserLib() { userLib().forEach(x => { if (x && x.id && x.name) EX.set(x.id, { mech: 1, force: 0, cat: 'strength', eq: 'other', pri: [], sec: [], ...x, mine: true }); }); }
  const ex = id => EX.get(id) || { id, name: id || 'Exercise', eq: 'other', pri: [], sec: [], mech: 0 };

  // Search: normalise shorthand (kb, db, ohp, pullups) on both sides, then score token matches.
  const SYN = { kb: 'kettlebell', kbs: 'kettlebell', kettlebells: 'kettlebell', db: 'dumbbell', dbs: 'dumbbell', dumbbells: 'dumbbell', bb: 'barbell', ohp: 'overhead press', pullup: 'pull up', pullups: 'pull up', chinup: 'chin up', chinups: 'chin up', pushup: 'push up', pushups: 'push up', rdl: 'romanian deadlift', sa: 'single arm', '1a': 'one arm', '2h': 'two hand', bw: 'bodyweight', military: 'overhead', flyes: 'fly', flye: 'fly', flys: 'fly' };
  const norm = s => String(s || '').toLowerCase().replace(/\b(pull|push|chin)[\s-]+ups?\b/g, '$1up').replace(/[()]/g, ' ').replace(/[-_/]/g, ' ').replace(/[^a-z0-9 ]/g, '').split(/\s+/).filter(Boolean)
    .flatMap(t => (SYN[t] || t).split(' ')).map(t => t.length > 3 && t.endsWith('s') && !t.endsWith('ss') ? t.slice(0, -1) : t);
  const TOK = new Map(); const tok = x => { if (!TOK.has(x.id + x.name)) TOK.set(x.id + x.name, norm(x.name)); return TOK.get(x.id + x.name); };
  const COMMON = new Set(['pullups', 'pushups', 'barbell-bench-press-medium-grip', 'barbell-full-squat', 'barbell-deadlift', 'standing-military-press', 'bent-over-barbell-row', 'romanian-deadlift', 'dips-chest-version', 'incline-dumbbell-press', 'dumbbell-bench-press', 'chin-up', 'goblet-squat', 'two-arm-kettlebell-swing', 'one-arm-kettlebell-row', 'plank', 'one-arm-dumbbell-row', 'barbell-incline-bench-press-medium-grip', 'ez-bar-skullcrusher', 'hammer-curls']);
  let useCount = new Map();
  // Gym names for library entries (pec deck, back squat, db press): scored like the name, best match wins.
  const ALIAS = LIB.alias || {}; const ATOK = new Map();
  const atok = x => { if (!ATOK.has(x.id)) ATOK.set(x.id, (ALIAS[x.id] || []).map(norm)); return ATOK.get(x.id); };
  function match(t, q) {
    let s = 0;
    for (const w of q) { if (t.includes(w)) s += 3; else if (t.some(v => v.startsWith(w) || (w.length > 3 && w.startsWith(v)))) s += 2; else if (t.some(v => v.includes(w))) s += 1; else s -= 2.5; }
    return s - Math.max(0, t.length - q.length) * 0.15;
  }
  function score(x, q) {
    if (!q.length) return 0;
    const s = Math.max(match(tok(x), q), ...(x.mine ? [] : atok(x)).map(t => match(t, q)));
    return s + (useCount.get(x.id) || 0) * 0.02 + (COMMON.has(x.id) ? (x.id === 'barbell-bench-press-medium-grip' || x.id === 'barbell-incline-bench-press-medium-grip' ? 0.9 : 0.4) : 0) + (x.mine ? 0.3 : 0) + (x.custom ? 0.1 : 0);
  }
  function search(text, f) {
    const q = norm(text); f = f || {};
    let list = [...EX.values()];
    if (f.muscle) list = list.filter(x => x.pri.includes(f.muscle) || (f.sec !== false && x.sec.includes(f.muscle)));
    if (f.eq) list = list.filter(x => x.eq === f.eq);
    if (f.mech) list = list.filter(x => x.mech === f.mech);
    return list.map(x => [x, score(x, q) + (f.muscle && x.pri.includes(f.muscle) ? 0.5 : 0)]).filter(([, s]) => !q.length || s > 0).sort((a, b) => b[1] - a[1] || a[0].name.localeCompare(b[0].name)).map(r => r[0]);
  }
  const best = text => search(text)[0] || null;
  // Import matching: the best library entry for a name from another app, and whether to trust it without a look.
  // Hevy and Strong put the equipment in brackets ("Hammer Curl (Dumbbell)"): match the name, then prefer that equipment.
  const EQH = [[/smith/, 'machine', 1], [/trap|hex/, 'barbell', 1], [/barbell|olympic/, 'barbell'], [/dumbbell/, 'dumbbell'], [/kettlebell/, 'kettlebells'], [/cable/, 'cable'], [/machine|plate|lever/, 'machine'], [/band/, 'bands'], [/ez ?bar|e-z/, 'e-z curl bar'], [/body ?weight/, 'body only'], [/ring/, 'rings']];
  function matchOne(text, hint) {
    const q = norm(text); if (!q.length) return { x: null, sure: false };
    const fit = y => { let e = Infinity; [tok(y), ...(y.mine ? [] : atok(y))].forEach(t => { if (q.every(w => t.includes(w))) e = Math.min(e, t.length - q.length); }); return e; }; // extra words when every word matched
    const r = [...EX.values()].map(y => [y, score(y, q)]).filter(([, v]) => v > 0).map(([y, v]) => [y, v + (hint ? (y.eq === hint ? 1.5 : -0.5) : 0)]).sort((a, b) => b[1] - a[1]);
    if (!r.length) return { x: null, sure: false };
    const x = r[0][0], e1 = fit(x), rival = r.slice(1).find(([y]) => !hint || y.eq === hint), e2 = rival ? fit(rival[0]) : Infinity;
    // sure: every word matched, the equipment fits, and the pick is exact, a common lift, or tighter than the runner-up (kb press could be floor, seated or Arnold)
    return { x, sure: e1 <= 3 && (!hint || x.eq === hint) && (e1 === 0 || COMMON.has(x.id) || e2 > e1) };
  }
  function matchName(text) {
    const t = String(text || '').trim(); const pm = t.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
    const e = pm && EQH.find(([re]) => re.test(pm[2].toLowerCase()));
    if (!e) return matchOne(t);
    const a = matchOne(e[2] ? pm[1] + ' ' + pm[2] : pm[1], e[1]); if (a.sure) return a;
    const b = matchOne(t); return b.sure ? b : a.x ? a : b;
  }

  // ---------- shorthand parser ----------
  // Blocks split on "then", "superset" (typos allowed), "ss", ";" or new lines. Items inside a block split on , / + "and".
  function parseItem(s) {
    let t = ' ' + s.trim() + ' ', sets = '', reps = '', load = '';
    const sr = t.match(/\s(\d+)\s*[x×]\s*(\d+(?:\s*[-–]\s*\d+)?(?![a-z\d])|amrap|max)?/i);
    if (sr) { sets = sr[1]; reps = (sr[2] || '').replace(/\s/g, '').replace('–', '-').toUpperCase(); t = t.replace(sr[0], ' '); }
    const ld = t.match(/(?:@|\+|with)\s*(\d+(?:\.\d+)?)\s*(lbs?|kg|#)?|\s(\d+(?:\.\d+)?)\s*(lbs?|kg|#)(?=\s)/i);
    if (ld) { const v = ld[1] || ld[3], u = (ld[2] || ld[4] || 'lb').replace('#', 'lb').replace('lbs', 'lb'); load = (/\+/.test(ld[0]) ? '+' : '') + v + ' ' + u; t = t.replace(ld[0], ' '); }
    const q = t.replace(/\b(sets?|reps?|of|each|side|per|warm ?up)\b/gi, ' ').replace(/\s+/g, ' ').trim();
    if (!q) return null;
    const hit = best(q);
    return { ex: hit ? hit.id : null, q, sets: +sets || 3, reps, load, note: '' };
  }
  function parse(text) {
    const segs = String(text || '').split(/\n|;|\bthen\b|\bsu\w{0,3}set\b|\bss\b/i).map(s => s.trim()).filter(s => /[a-z]/i.test(s));
    return segs.map(seg => {
      let label = ''; if (/^warm[\s-]?up/i.test(seg)) { label = 'Warm-up'; seg = seg.replace(/^warm[\s-]?up\s*(of|:|-)?/i, ''); }
      const items = seg.split(/,|\/|\+(?!\s*\d)|\band\b|&/i).map(parseItem).filter(Boolean);
      return items.length ? { label, items } : null;
    }).filter(Boolean);
  }

  // ---------- sessions ----------
  const parseLift = p => { try { const v = typeof p.lift === 'string' ? JSON.parse(p.lift) : p.lift; return v && Array.isArray(v.blocks) ? v : null; } catch (e) { return null; } };
  const sessions = () => { const P = dash.data('plan'); return (P && Array.isArray(P.data) ? P.data : []).filter(p => p.kind === 'lift').map(p => ({ ...p, L: parseLift(p) || { blocks: [] } })).sort((a, b) => a.date.localeCompare(b.date) || (a.order || 0) - (b.order || 0)); };
  const letter = i => String.fromCharCode(65 + i);
  let curBlocks = null; // letters skip warm-up blocks: warm-up, then A, B, C…
  const L_ = (bi, blocks) => { const B = blocks || curBlocks || []; let n = 0; for (let i = 0; i < bi; i++) if (B[i] && B[i].label !== 'Warm-up') n++; return letter(n); };
  const repNum = r => { const m = String(r || '').match(/\d+/); return m ? +m[0] : 0; };
  // Weights and reps are plain numbers. Load is lb; on bodyweight moves the number is weight added (stored "+35 lb"), blank is bodyweight.
  const isBW = id => { const x = ex(id); return !x || ['body only', 'rings', 'other'].includes(x.eq) || /pull-?up|push-?up|dip|ring|chin/.test(String(id)); };
  const lbOf = v => { const t = String(v == null ? '' : v); if (/pood/i.test(t)) { const p = parseFloat(t); return p ? Math.round(p * 36.11) : ''; } const m = t.match(/(\d+(?:\.\d+)?)\s*(kg)?/i); return m ? Math.round(+m[1] * (m[2] ? 2.2046 : 1) * 2) / 2 : ''; };
  const toLoad = (id, n) => (n === '' || n == null || !(+n > 0)) ? (isBW(id) ? 'BW' : '') : (isBW(id) ? '+' : '') + (+n) + ' lb';
  const numIn = (o) => { const i = h('input', { type: 'number', inputmode: o.dec ? 'decimal' : 'numeric', min: '0', step: o.dec ? '0.5' : '1', pattern: o.dec ? null : '[0-9]*', value: o.value === '' || o.value == null ? '' : String(o.value), placeholder: o.ph || '', class: o.cls || '', 'aria-label': o.label || '', style: o.w ? 'width:' + o.w : null });
    i.addEventListener('keydown', e => { if (['e', 'E', '+', '-', ','].includes(e.key) || (!o.dec && e.key === '.')) e.preventDefault(); }); if (o.on) i.addEventListener('input', () => o.on(i.value)); return i; };
  const loadNum = l => { const m = String(l || '').match(/(\d+(?:\.\d+)?)\s*(kg)?/i); return m ? +m[1] * (m[2] ? 2.2046 : 1) : 0; };
  function estMin(L) { return Math.round(L.blocks.reduce((a, b) => a + (Math.max(...b.items.map(i => +i.sets || 0), 0)) * (b.items.length * 0.75 + (b.label === 'Warm-up' ? 0.5 : 1.25)), 0)); }
  function muscleSets(items) { // items: [{ex, sets}] -> Map muscle -> sets
    const m = new Map(); items.forEach(it => { const x = ex(it.ex); const s = +it.sets || 0; x.pri.forEach(k => m.set(k, (m.get(k) || 0) + s)); x.sec.forEach(k => m.set(k, (m.get(k) || 0) + s * SEC)); }); return m;
  }
  const flat = L => L.blocks.flatMap(b => b.items);
  const itemLine = it => { const x = ex(it.ex); return (it.sets ? it.sets + ' × ' : '') + (it.reps || '?') + ' ' + x.name + (it.load ? ' @ ' + it.load : ''); };
  function asText(p) {
    const L = p.L || parseLift(p) || { blocks: [] };
    const lines = [(p.title || 'Lift') + ' · ' + fmtD(p.date, '%a %-d %b')];
    L.blocks.forEach((b, bi) => { const tag = b.label || (b.items.length > 1 ? 'Superset ' + L_(bi, L.blocks) : L_(bi, L.blocks)); lines.push(tag + ':'); b.items.forEach((it, ii) => lines.push('  ' + (b.items.length > 1 ? L_(bi, L.blocks) + (ii + 1) + '. ' : '') + itemLine(it) + (it.note ? ' (' + it.note + ')' : ''))); });
    if (p.notes) lines.push(p.notes);
    return lines.join('\n');
  }

  // ---------- facts: one row per exercise per session (logged sessions + legacy CSV log) ----------
  // Old CSV log: map each lift + series (variation) to a library exercise. The series text is kept as the variant label.
  function legacyId(lift, series) {
    const S = String(series || '').toLowerCase(), wt = /\+\s*\d|mixed/.test(S);
    switch (lift) {
      case 'Pull-ups': return wt ? 'weighted-pull-ups' : 'pullups';
      case 'Dips': return S.includes('ring') ? (wt ? 'weighted-ring-dips' : 'ring-dips') : S.includes('bench') ? (wt ? 'weighted-bench-dip' : 'bench-dips') : null;
      case 'Push-ups': return S.includes('kb handle') ? 'weighted-decline-push-up-kb-handles' : S.includes('decline ring') ? 'decline-ring-push-up' : S.includes('diamond') ? 'push-ups-close-triceps-position' : S.includes('ring') ? 'ring-push-up' : 'pushups';
      case 'Overhead press (SA)': return 'single-arm-kettlebell-overhead-press';
      case 'Rows (BW)': return 'ring-row';
      case 'Rows (KB)': return 'one-arm-kettlebell-row';
      case '2H curls': return 'two-hand-kettlebell-curl';
    }
    return null;
  }
  // Leg-work log: free text like "swings 72, split squat 80 / goblet 72". It has no set counts, so each exercise counts as 3 sets (flagged).
  const LEGS = [[/2[\s-]?bell swing|swing/, 'two-arm-kettlebell-swing'], [/split/, 'kettlebell-split-squat'], [/goblet/, 'goblet-squat'], [/lunge/, 'kettlebell-lunge'], [/rdl|romanian/, 'kettlebell-b-stance-rdl'], [/rack squat|front squat/, 'front-squats-with-two-kettlebells'], [/bridge/, 'weighted-hip-bridge'], [/lateral squat|side squat|cossack/, 'kettlebell-lateral-squat'], [/bw squat|bodyweight squat|air squat/, 'bodyweight-squat']];
  const LEG_SETS = 3;
  function legItems(detail) {
    return String(detail || '').toLowerCase().split(/[,/;]|\band\b/).map(t => t.trim()).filter(Boolean).map(t => {
      const hit = LEGS.find(([re]) => re.test(t)); const id = hit ? hit[1] : (best(t.replace(/\d.*$/, '')) || {}).id; if (!id) return null;
      const m = t.match(/(\d+(?:\.\d+)?)\s*(p|kg|lb)?\b/); const load = m ? (m[2] === 'p' ? m[1] + ' pood' : m[1] + ' ' + (m[2] || 'lb')) : '';
      return { id, load, top: m ? (m[2] === 'p' ? +m[1] * 35.27 : loadNum(load)) : 0, only: /only/.test(t) };
    }).filter(Boolean);
  }
  // Old pull-up log mixes loads in one line ("9@12, 4@35/5bw"). Split it into reps per load so each load gets its own line.
  function splitHybrid(series, detail) {
    const S = String(series || ''), D0 = String(detail || '');
    const finish = /bw finish/i.test(S); const base = (S.match(/\+\s*(\d+)/) || [])[1];
    let D = D0.replace(/\((pull day|after swings)\)/gi, '').replace(/\bwide\b/gi, '');
    const out = new Map(); const add = (l, r) => { if (!(r > 0)) return; const k = l || 0; if (!out.has(k)) out.set(k, []); out.get(k).push(r); };
    D = D.replace(/\(after \d+(?:\.\d+)?\s*bw\)/i, ''); // a separate warm-up set, not part of the working sets
    const glob = (D.match(/@\s*(\d+)\s*(?:\+|$|\s)/) && !/\d@/.test(D.replace(/\s@/g, ''))) ? +D.match(/@\s*(\d+)/)[1] : null;
    const bwTo = D.match(/bw to (\d+(?:\.\d+)?)/i); if (bwTo) D = D.replace(/\+?\s*bw to \d+(?:\.\d+)?/i, '');
    if (glob != null) D = D.replace(/\s@\s*\d+/, '');
    let toks = D.split(',').map(t => t.trim()).filter(Boolean);
    toks = toks.flatMap(t => { const m = t.match(/^(.*?)\s*x\s*(\d+)$/i); return m ? Array(+m[2]).fill(m[1]) : [t]; });
    const dflt = glob != null ? glob : (base && !/mixed/i.test(S) ? +base : 0);
    toks.forEach(t => {
      const parts = t.split('/').map(x => x.trim());
      parts.forEach((p, i) => {
        const m = p.match(/^(\d+(?:\.\d+)?)\s*(?:@\s*(\d+)|(bw))?/i); if (!m) return;
        const r = +m[1]; const l = m[2] != null ? +m[2] : i > 0 ? -1 : m[3] ? 0 : dflt; // -1 = bodyweight reps finished after the weighted ones in the same set
        add(l, r);
      });
      if (bwTo && parts.length === 1) { const r = parseFloat(parts[0]); add(-1, +bwTo[1] - r); }
    });
    return [...out.entries()].map(([load, sets]) => ({ load, sets }));
  }
  function facts(plan, lifts, legs) {
    const out = [];
    const hyb = new Map((lifts || []).filter(r => r.lift === 'Pull-ups' && /mixed|bw finish|@|\//i.test(String(r.series) + ' ' + String(r.detail))).map(r => [r.date, r])); const hybDone = new Set();
    const pushHyb = r => splitHybrid(r.series, r.detail).forEach(g => { const xid = g.load > 0 ? 'weighted-pull-ups' : 'pullups';
      out.push({ form: r.form_note || '', date: r.date, ex: xid, name: ex(xid).name, variant: g.load > 0 ? '+' + g.load + ' lb' : g.load < 0 ? 'BW finish' : 'Bodyweight', sets: g.sets.length, reps: g.sets.reduce((a, b) => a + b, 0), per: g.sets.join(','), load: g.load > 0 ? '+' + g.load + ' lb' : '', top_lb: Math.max(0, g.load), warmup: 0, assumed: 0, src: 'csv', session: '' }); });
    // Count any session with logged sets, finished or not, so a workout left on the last screen still lands in stats.
    (plan || []).filter(p => p.kind === 'lift').forEach(p => {
      const L = parseLift(p); if (!L) return;
      const hasLog = L.blocks.some(b => b.items.some(it => Array.isArray(it.log) && it.log.some(s => +s.r > 0)));
      if (!+p.lift_done && !hasLog) return;
      L.blocks.forEach(b => b.items.forEach(it => {
        const PU = it.ex === 'pullups' || it.ex === 'weighted-pull-ups';
        // Sessions imported from the old log: the old log line is the source of truth for mixed-load pull-ups.
        if (PU && String(p.id || '').startsWith('h') && hyb.has(p.date)) { if (!hybDone.has(p.date)) { hybDone.add(p.date); pushHyb(hyb.get(p.date)); } return; }
        if (PU) it = { ...it, variant: '' }; // pull-up lines come from the load on each set
        const log = Array.isArray(it.log) ? it.log.filter(s => +s.r > 0) : [];
        const x = ex(it.ex);
        if (!log.length) { if (+it.assumed && +it.sets) out.push({ date: p.date, ex: it.ex, name: x.name, variant: it.variant || '', sets: +it.sets, reps: 0, per: '', load: it.load || '', top_lb: loadNum(it.load), warmup: 0, assumed: 1, src: 'logged', session: p.id }); return; }
        out.push({ form: it.form || '', date: p.date, ex: it.ex, name: x.name, variant: it.variant || '', sets: log.length, reps: log.reduce((a, s) => a + +s.r, 0), per: log.map(s => +s.r).join(','), loads: log.map(s => loadNum(s.l || it.load) || 0).join(','), lds: log.map(s => String(s.l || it.load || '')).join('|'), load: log.map(s => s.l || it.load || '').find(Boolean) || '', top_lb: Math.max(0, ...log.map(s => loadNum(s.l || it.load))), warmup: b.label === 'Warm-up' ? 1 : 0, assumed: 0, src: 'logged', session: p.id });
      }));
    });
    const loggedDates = new Set(out.map(f => f.date));
    (lifts || []).forEach(r => {
      if (!r.date || loggedDates.has(r.date)) return;
      const id = legacyId(r.lift, r.series) || (best(r.lift) || {}).id; if (!id) return;
      if (hyb.get(r.date) === r) { pushHyb(r); return; }
      const per = String(r.detail || '').split(/[,;]/).map(v => parseInt(v, 10)).filter(v => v > 0);
      const sets = per.length || 3, reps = +r.total || per.reduce((a, b) => a + b, 0);
      const wl = String(r.series || '').match(/\+\s*(\d+)\s*lb/i);
      out.push({ form: r.form_note || '', date: r.date, ex: id, name: ex(id).name, variant: r.series || '', sets, reps, per: per.join(','), load: r.series || '', top_lb: wl ? +wl[1] : loadNum(r.series), warmup: 0, assumed: 0, src: 'csv', session: '' });
    });
    (legs || []).forEach(r => {
      if (!r.date || loggedDates.has(r.date)) return;
      legItems(r.leg_detail).forEach(it => out.push({ date: r.date, ex: it.id, name: ex(it.id).name, variant: '', sets: LEG_SETS, reps: 0, per: '', load: it.load, top_lb: it.top, warmup: 0, assumed: 1, src: 'leg log', session: '' }));
    });
    return out.sort((a, b) => a.date.localeCompare(b.date));
  }
  dash.calc('lift_sets', { inputs: ['plan', 'lifts', 'lift_legs'], fn: (plan, lifts, legs) => facts(plan, lifts, legs) });

  // ---------- modal plumbing (shares the calendar sheet) ----------
  const modal = () => $('cal-modal'), sheet = () => $('cal-sheet');
  const open = (wide) => { sheet().classList.toggle('lb-wide', !!wide); modal().hidden = false; };
  const close = () => { modal().hidden = true; sheet().classList.remove('lb-wide'); ed = null; };
  const bad = msg => h('p', { class: 'rf-note cal-warn', text: msg });

  // ---------- builder ----------
  let ed = null;
  function edit(row, date) {
    syncUserLib();
    const L = row ? (parseLift(row) || { blocks: [] }) : { blocks: [] };
    ed = { id: row ? row.id : null, date: row ? row.date : (date || today()), title: row ? (row.title || '') : '', notes: row ? (row.notes || '') : '', order: row ? row.order : null, done: row ? +row.lift_done || 0 : 0, blocks: JSON.parse(JSON.stringify(L.blocks)), extra: row ? { coros_id: row.coros_id, coros_date: row.coros_date } : {} };
    if (row && !L.blocks.length && row.notes && /\d\s*x/i.test(row.notes)) { ed.blocks = parse(row.notes); }
    render(); open(true);
  }
  function fromText(text, date) { edit(null, date); ed.blocks = parse(text); render(); }
  const autoName = () => { const m = muscleSets(ed.blocks.flatMap(b => b.label === 'Warm-up' ? [] : b.items)); const hit = g => GROUPS.find(x => x[0] === g)[1].some(k => (m.get(k) || 0) >= 2); if (hit('Push') && hit('Pull') && hit('Legs')) return 'Full body'; const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => MNAME[k]); return top.length ? top.join(' + ') : 'Lift'; };

  function chipsFor(map, n) { return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n || 99).map(([k, v]) => h('span', { class: 'lb-mchip' + (k === focus ? ' on' : ''), title: n1(v) + ' sets (secondary muscles count half)' }, MNAME[k], h('b', { text: n1(v) }))); }

  function itemRow(b, bi, it, ii) {
    const x = ex(it.ex);
    const pick = h('button', { class: 'lb-ex' + (it.ex ? '' : ' missing'), type: 'button', title: 'Change exercise', onclick: () => picker(it, () => render(), it.q || '') },
      h('span', { class: 'lb-tag', text: b.items.length > 1 ? L_(bi) + (ii + 1) : (b.label === 'Warm-up' ? 'W' : L_(bi)) }),
      h('span', { class: 'lb-exn' }, h('b', { text: it.ex ? x.name : 'Pick an exercise' + (it.q ? ' for "' + it.q + '"' : '') }), it.ex ? h('small', { text: [EQN[x.eq] || x.eq, x.pri.map(m => MNAME[m]).join(', ') + (x.sec.length ? ' · ' + x.sec.map(m => MNAME[m]).join(', ') : '')].filter(Boolean).join(' · ') }) : null));
    const num = (k, ph, w) => h('input', { type: 'text', inputmode: k === 'sets' ? 'numeric' : 'text', value: it[k] == null ? '' : String(it[k]), placeholder: ph, style: 'width:' + w, 'aria-label': k, oninput: e => { it[k] = k === 'sets' ? (+e.target.value || '') : e.target.value; updPrev(); } });
    const mv = (d) => { const arr = b.items; const j = ii + d; if (j < 0 || j >= arr.length) return; [arr[ii], arr[j]] = [arr[j], arr[ii]]; render(); };
    return h('div', { class: 'lb-item' }, pick,
      h('div', { class: 'lb-nums' }, h('label', null, 'Sets', num('sets', '3', '3.2em')), h('label', null, 'Reps', num('reps', '6-8', '4.6em')), h('label', null, 'Load', num('load', 'BW', '6.5em')), h('label', { class: 'lb-note' }, 'Note', num('note', 'tempo, grip…', '100%'))),
      h('div', { class: 'lb-x' },
        b.items.length > 1 ? h('button', { class: 'tb-btn', type: 'button', title: 'Move up', 'aria-label': 'Move up', text: '↑', onclick: () => mv(-1) }) : null,
        h('button', { class: 'tb-btn', type: 'button', title: 'Split into its own block', 'aria-label': 'Split out', text: '⇥', hidden: b.items.length < 2, onclick: () => { b.items.splice(ii, 1); ed.blocks.splice(bi + 1, 0, { label: '', items: [it] }); render(); } }),
        h('button', { class: 'tb-btn', type: 'button', title: 'Remove', 'aria-label': 'Remove', text: '×', onclick: () => { b.items.splice(ii, 1); if (!b.items.length) ed.blocks.splice(bi, 1); render(); } })));
  }
  function blockEl(b, bi) {
    const mv = d => { const j = bi + d; if (j < 0 || j >= ed.blocks.length) return; [ed.blocks[bi], ed.blocks[j]] = [ed.blocks[j], ed.blocks[bi]]; render(); };
    const lab = h('input', { type: 'text', class: 'lb-blab', value: b.label || '', placeholder: b.items.length > 1 ? 'Superset ' + L_(bi) : 'Block ' + L_(bi), 'aria-label': 'Block label', oninput: e => { b.label = e.target.value; } });
    return h('div', { class: 'lb-block' + (b.items.length > 1 ? ' ss' : '') },
      h('div', { class: 'lb-bh' }, lab, h('span', { class: 'lb-kind', text: b.items.length > 1 ? 'Superset · alternate, rest after each round' : 'Straight sets' }),
        h('div', { class: 'lb-x' }, h('button', { class: 'tb-btn', type: 'button', text: '↑', 'aria-label': 'Move block up', onclick: () => mv(-1) }), h('button', { class: 'tb-btn', type: 'button', text: '↓', 'aria-label': 'Move block down', onclick: () => mv(1) }))),
      b.items.map((it, ii) => itemRow(b, bi, it, ii)),
      h('button', { class: 'lb-add', type: 'button', text: b.items.length > 1 ? '+ Add to superset' : '+ Superset with…', onclick: () => { const it = { ex: null, sets: (b.items[0] && b.items[0].sets) || 3, reps: '', load: '', note: '' }; picker(it, () => { b.items.push(it); render(); }); } }));
  }
  function updPrev() {
    const el = $('lb-prev'); if (!el || !ed) return;
    const items = ed.blocks.flatMap(b => b.label === 'Warm-up' ? [] : b.items);
    const m = muscleSets(items); const sets = items.reduce((a, i) => a + (+i.sets || 0), 0);
    el.replaceChildren(h('div', { class: 'lb-ph' }, h('b', { text: 'Muscles worked' }), h('span', { text: sets + ' working sets · about ' + estMin({ blocks: ed.blocks }) + ' min' })), h('div', { class: 'lb-mchips' }, m.size ? chipsFor(m) : h('span', { class: 'rf-note', text: 'Add exercises to see which muscles this hits.' })));
  }
  function render() {
    curBlocks = ed.blocks; const sh = sheet(); sh.replaceChildren();
    const quick = h('textarea', { rows: 2, placeholder: 'Type it the way you would text it: warmup 3x5 power pullups then superset 3x8 weighted pullups @25lb, 3x8 kb press 35lb', 'aria-label': 'Shorthand' });
    sh.append(h('div', { class: 'cal-sh-head' }, h('h3', { text: ed.tpl ? (ed.tpl === 'new' ? 'New template' : 'Edit template') : ed.id ? 'Edit lift session' : 'Plan a lift session' }), templatePick()),
      h('div', { class: 'cal-form' }, ed.tpl ? null : h('label', null, 'Date', h('input', { type: 'date', value: ed.date, oninput: e => { ed.date = e.target.value; } })), h('label', { class: 'wide' }, 'Title', h('input', { type: 'text', value: ed.title, placeholder: autoName(), oninput: e => { ed.title = e.target.value; } }))),
      h('div', { class: 'lb-quick' }, quick, h('button', { class: 'tb-btn', type: 'button', text: 'Add from text', onclick: () => { const add = parse(quick.value); if (!add.length) return; ed.blocks.push(...add); render(); } })),
      h('div', { class: 'lb-blocks' }, ed.blocks.map(blockEl)),
      h('div', { class: 'cal-acts left' }, h('button', { class: 'tb-btn', type: 'button', text: '+ Exercise', onclick: () => { const it = { ex: null, sets: 3, reps: '', load: '', note: '' }; picker(it, () => { ed.blocks.push({ label: '', items: [it] }); render(); }); } })),
      h('div', { class: 'lb-prev', id: 'lb-prev' }));
    const notes = h('textarea', { 'aria-label': 'Notes', rows: 2, oninput: e => { ed.notes = e.target.value; } }); notes.value = ed.notes;
    const msg = h('p', { class: 'rf-note', id: 'lb-msg' });
    sh.append(h('label', { class: 'cal-fl' }, 'Notes', notes), msg);
    const acts = h('div', { class: 'cal-acts' });
    if (ed.id) { let armed = false; const del = h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete', onclick: async () => { if (!armed) { armed = true; del.textContent = 'Click again to delete'; return; } const id = ed.id; if (await write((db, uid) => db.doc(wPath(uid, id)).delete())) close(); } }); acts.append(del); }
    acts.append(ed.tpl ? null : h('button', { class: 'tb-btn', type: 'button', text: 'Save as template', onclick: saveTemplate }), h('button', { class: 'tb-btn', type: 'button', text: 'Copy as text', onclick: () => copy(asText({ ...rowData(), L: { blocks: ed.blocks } }), msg) }), h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: close }), h('button', { class: 'tb-btn primary', type: 'button', text: ed.tpl ? 'Save template' : 'Save', onclick: save }));
    sh.append(acts); updPrev();
  }
  const clean = blocks => blocks.map(b => ({ label: b.label || '', items: b.items.filter(i => i.ex).map(i => ({ ex: i.ex, sets: +i.sets || 0, reps: String(i.reps || ''), load: String(i.load || ''), note: String(i.note || ''), ...(Array.isArray(i.log) ? { log: i.log } : {}), ...(i.variant ? { variant: i.variant } : {}), ...(i.form ? { form: String(i.form) } : {}), ...(i.assumed ? { assumed: 1 } : {}), ...(Array.isArray(i.on) && i.on.length && i.on.length === (+i.sets || 0) ? { on: i.on.map(Number) } : {}) })) })).filter(b => b.items.length);
  function rowData() {
    const L = { v: 1, blocks: clean(ed.blocks) };
    const d = { date: ed.date, kind: 'lift', title: (ed.title || '').trim() || autoName(), notes: ed.notes || '', steps: '[]', planned_mi: 0, planned_min: estMin(L), planned_pts: 0, order: ed.order || 0, lift: JSON.stringify(L), lift_done: ed.done ? 1 : 0 };
    if (ed.extra && ed.extra.coros_id && ed.extra.coros_date === ed.date) { d.coros_id = ed.extra.coros_id; d.coros_date = ed.extra.coros_date; }
    return d;
  }
  async function save() {
    if (ed.tpl) { if (await saveTemplate(true)) close(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ed.date || '')) return;
    if (ed.blocks.some(b => b.items.some(i => !i.ex))) { $('lb-msg').textContent = 'Pick an exercise for every row (the ones marked in red), or remove them.'; return; }
    if (ed.order == null) ed.order = sessionsOn(ed.date).length;
    const id = ed.id || newId(); const data = rowData();
    if (await write((db, uid) => db.doc(wPath(uid, id)).set(data))) close(); else $('lb-msg').textContent = 'That wasn\'t saved. Try again.';
  }
  const sessionsOn = d => { const P = dash.data('plan'); return (P && P.data || []).filter(p => p.date === d); };
  async function copy(text, msg) { try { await navigator.clipboard.writeText(text); if (msg) msg.textContent = 'Copied. Paste it into the COROS app notes or your phone.'; } catch (e) { if (msg) msg.textContent = text; } }

  // ---------- exercise picker ----------
  function picker(item, done, q0) {
    syncUserLib();
    const pop = h('div', { class: 'lb-pick', role: 'dialog', 'aria-label': 'Choose an exercise' });
    const st = { q: q0 || '', muscle: '', eq: '', mech: 0 };
    const qi = h('input', { type: 'search', placeholder: 'Search 760+ exercises (kb press, ring dips, bench…)', value: st.q, oninput: e => { st.q = e.target.value; list(); } });
    const ms = h('select', { 'aria-label': 'Muscle', onchange: e => { st.muscle = e.target.value; list(); } }, h('option', { value: '', text: 'Any muscle' }), GROUPS.map(([g, ms]) => h('optgroup', { label: g }, ms.map(m => h('option', { value: m, text: MNAME[m] })))));
    const eqs = h('select', { 'aria-label': 'Equipment', onchange: e => { st.eq = e.target.value; list(); } }, h('option', { value: '', text: 'Any equipment' }), LIB.equipment.map(e => h('option', { value: e, text: EQN[e] || e })));
    const mc = h('select', { 'aria-label': 'Type', onchange: e => { st.mech = +e.target.value; list(); } }, h('option', { value: 0, text: 'Compound + isolation' }), h('option', { value: 1, text: 'Compound only' }), h('option', { value: 2, text: 'Isolation only' }));
    const res = h('div', { class: 'lb-res' });
    const choose = x => { item.ex = x.id; delete item.q; pop.remove(); done(); };
    function list() {
      const r = search(st.q, { muscle: st.muscle, eq: st.eq, mech: st.mech }).slice(0, 60);
      res.replaceChildren(...r.map(x => h('button', { type: 'button', class: 'lb-ri', onclick: () => choose(x) }, h('b', { text: x.name }), h('small', { text: [EQN[x.eq] || x.eq, x.mech === 1 ? 'compound' : x.mech === 2 ? 'isolation' : '', 'works ' + x.pri.map(m => MNAME[m]).join(', ') + (x.sec.length ? ' (+ ' + x.sec.map(m => MNAME[m]).join(', ') + ')' : '')].filter(Boolean).join(' · ') }))),
        r.length ? null : h('p', { class: 'rf-note', text: 'No match. Add it as your own exercise below.' }));
    }
    const own = ownForm(x => choose(x), () => st.q);
    pop.append(h('div', { class: 'lb-pick-h' }, h('b', { text: 'Choose an exercise' }), h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: () => pop.remove() })), qi, h('div', { class: 'lb-filt' }, ms, eqs, mc), res, own,
      h('p', { class: 'rf-note', text: 'Library: free-exercise-db (public domain), plus a few kettlebell and ring variations. Muscle maps follow that dataset; add your own if one is off.' }));
    sheet().appendChild(pop); list(); qi.focus();
  }
  function ownForm(onAdd, q) {
    const box = h('details', { class: 'lb-own' }, h('summary', { text: 'Add your own exercise' }));
    const name = h('input', { type: 'text', placeholder: 'Name' });
    const eq = h('select', null, LIB.equipment.map(e => h('option', { value: e, text: EQN[e] || e })));
    const mk = lab => h('select', { multiple: true, size: 5, 'aria-label': lab }, GROUPS.map(([g, ms]) => h('optgroup', { label: g }, ms.map(m => h('option', { value: m, text: MNAME[m] })))));
    const pri = mk('Primary muscles'), sec = mk('Secondary muscles');
    box.addEventListener('toggle', () => { if (box.open && !name.value) name.value = q(); });
    box.append(h('div', { class: 'lb-ownf' }, h('label', null, 'Name', name), h('label', null, 'Equipment', eq), h('label', null, 'Primary', pri), h('label', null, 'Secondary', sec)),
      h('button', { class: 'tb-btn primary', type: 'button', text: 'Add exercise', onclick: async () => {
        const n = name.value.trim(); const p = [...pri.selectedOptions].map(o => o.value); if (!n || !p.length) return;
        const x = { id: 'my-' + n.toLowerCase().replace(/[^a-z0-9]+/g, '-'), name: n, eq: eq.value, mech: 1, pri: p, sec: [...sec.selectedOptions].map(o => o.value).filter(m => !p.includes(m)) };
        const items = userLib().filter(y => y.id !== x.id).concat([x]);
        await write((db, uid) => db.doc('data/users/' + uid + '/prefs_liftlib').set({ items: JSON.stringify(items) }));
        EX.set(x.id, { ...x, mine: true, force: 0, cat: 'strength' }); onAdd(EX.get(x.id));
      } }));
    return box;
  }

  // ---------- templates ----------
  const templates = () => { const d = dash.data('lifttpl'); return (d && Array.isArray(d.data) ? d.data : []).map(t => ({ ...t, L: parseLift(t) })).filter(t => t.L); };
  function templatePick() {
    const T = templates(); if (!T.length) return h('span');
    return h('select', { 'aria-label': 'Start from a template', onchange: e => { const t = T.find(x => x.id === e.target.value); if (!t) return; ed.blocks = JSON.parse(JSON.stringify(t.L.blocks)); if (!ed.title) ed.title = t.title || ''; render(); } }, h('option', { value: '', text: 'Start from a template' }), T.map(t => h('option', { value: t.id, text: t.title })));
  }
  async function saveTemplate() {
    const title = (ed.title || '').trim() || autoName(); const L = { v: 1, blocks: clean(ed.blocks).map(b => ({ ...b, items: b.items.map(({ log, ...i }) => i) })) };
    if (!L.blocks.length) return false;
    const id = ed.tpl && ed.tpl !== 'new' ? ed.tpl : 't' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    const ok = await write((db, uid) => db.doc('data/users/' + uid + '/lift/templates/' + id).set({ title, lift: JSON.stringify(L) }));
    if ($('lb-msg')) $('lb-msg').textContent = ok ? 'Saved as template "' + title + '".' : 'Template wasn\'t saved.';
    return ok;
  }

  // ---------- logging ----------
  function logSession(row) {
    const L = parseLift(row); if (!L) return edit(row);
    const blocks = JSON.parse(JSON.stringify(L.blocks));
    blocks.forEach(b => b.items.forEach(it => { if (!Array.isArray(it.log) || !it.log.length) it.log = Array.from({ length: +it.sets || 3 }, () => ({ r: repNum(it.reps) || '', l: it.load || '' })); }));
    const sh = sheet(); sh.replaceChildren();
    sh.append(h('div', { class: 'cal-sh-head' }, h('h3', { text: 'Log ' + (row.title || 'lift') }), h('span', { class: 'rf-note', text: fmtD(row.date, '%a %-d %b') })),
      h('p', { class: 'rf-note', text: 'Prefilled from the plan. Change any set that went differently; clear the reps on a set you skipped.' }));
    blocks.forEach((b, bi) => {
      const box = h('div', { class: 'lb-block' + (b.items.length > 1 ? ' ss' : '') }, h('div', { class: 'lb-bh' }, h('b', { text: b.label || (b.items.length > 1 ? 'Superset ' + L_(bi, blocks) : L_(bi, blocks)) })));
      b.items.forEach((it, ii) => {
        const x = ex(it.ex);
        const sets = h('div', { class: 'lb-sets' });
        const draw = () => { sets.replaceChildren(...it.log.map((s, si) => h('div', { class: 'lb-set' }, h('span', { text: 'Set ' + (si + 1) }),
          numIn({ value: s.r, label: 'Reps, set ' + (si + 1), ph: 'reps', on: v => { s.r = v === '' ? '' : Math.round(+v) || 0; } }),
          numIn({ dec: true, value: lbOf(s.l), label: (isBW(it.ex) ? 'Added lb' : 'Lb') + ', set ' + (si + 1), ph: isBW(it.ex) ? '+ lb' : 'lb', on: v => { s.l = toLoad(it.ex, v); } }))),
          h('button', { class: 'tb-btn', type: 'button', text: '+ set', onclick: () => { const last = it.log[it.log.length - 1] || { r: '', l: it.load }; it.log.push({ ...last }); draw(); } })); };
        draw();
        box.append(h('div', { class: 'lb-litem' }, h('div', { class: 'lb-exn' }, h('b', { text: (b.items.length > 1 ? L_(bi, blocks) + (ii + 1) + '  ' : '') + x.name }), h('small', { text: 'Plan ' + itemLine(it).replace(' ' + x.name, '') })), sets));
      });
      sh.append(box);
    });
    const msg = h('p', { class: 'rf-note' });
    sh.append(msg, h('div', { class: 'cal-acts' },
      h('button', { class: 'tb-btn', type: 'button', text: 'Edit plan', onclick: () => edit(row) }),
      h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: close }),
      h('button', { class: 'tb-btn primary', type: 'button', text: 'Save log', onclick: async () => {
        blocks.forEach(b => b.items.forEach(it => { it.log = it.log.filter(s => s.r !== '' && +s.r > 0).map(s => ({ r: +s.r, l: String(s.l || '') })); }));
        const ok = await write((db, uid) => db.doc(wPath(uid, row.id)).update({ lift: JSON.stringify({ v: 1, blocks }), lift_done: 1 }));
        if (ok) close(); else msg.textContent = 'That wasn\'t saved. Try again.';
      } })));
    open(true);
  }
  async function doneAsPlanned(row) {
    const L = parseLift(row); if (!L) return;
    L.blocks.forEach(b => b.items.forEach(it => { it.log = Array.from({ length: +it.sets || 0 }, () => ({ r: repNum(it.reps), l: it.load || '' })).filter(s => s.r > 0); }));
    if (L.blocks.some(b => b.items.some(it => !it.log.length))) return logSession(row); // reps not set: ask
    await write((db, uid) => db.doc(wPath(uid, row.id)).update({ lift: JSON.stringify(L), lift_done: 1 }));
  }

  // ---------- COROS ----------
  // COROS's API only creates run / bike / trail workouts. Strength goes on the watch by scheduling a
  // strength workout you built once in the COROS app (e.g. "Upper A"). Only offered when the host wires window.Coros.strength.
  const flash = {};
  function corosBtn(p, msgEl) {
    if (!window.Coros || !window.Coros.strength) return null;
    return h('button', { class: 'tb-btn', type: 'button', text: p.coros_id ? 'On watch' : 'Put on COROS', title: 'Schedules one of your COROS strength workouts on this date', onclick: async () => {
      msgEl.textContent = 'Loading your COROS strength workouts…';
      const r = await window.Coros.strength.list(); if (!r.ok) { msgEl.textContent = r.message; return; }
      if (!r.items.length) { msgEl.textContent = 'No strength workouts in your COROS library yet. Build one in the COROS app (exercises and sets), then come back.'; return; }
      const sel = h('select', null, r.items.map(w => h('option', { value: w.id, text: w.name + (w.time ? ' · ' + w.time : '') })));
      const go = h('button', { class: 'tb-btn primary', type: 'button', text: 'Schedule ' + fmtD(p.date, '%a %-d %b'), onclick: async () => { go.disabled = true; const s = await window.Coros.strength.schedule(sel.value, p); flash[p.id] = s.message; msgEl.textContent = s.message; } });
      msgEl.replaceChildren(h('span', { text: 'COROS can\'t receive custom strength workouts from apps, only schedule ones in your library. Pick the closest: ' }), sel, go);
    } });
  }

  // ---------- plan pane ----------
  let focus = 'chest', mRange = '91', openEx = null;
  function card(p) {
    const L = p.L, items = flat(L), past = p.date < today();
    const st = +p.lift_done ? ['Logged', 'met'] : past ? ['Not logged', 'missed'] : p.date === today() ? ['Today', 'today'] : ['Planned', ''];
    const msg = h('div', { class: 'rf-note lb-cmsg', text: flash[p.id] || '' });
    const blocks = h('ol', { class: 'lb-clist' }, L.blocks.map((b, bi) => h('li', { class: b.items.length > 1 ? 'ss' : '' },
      h('span', { class: 'lb-tag', text: b.label === 'Warm-up' ? 'W' : L_(bi, L.blocks) }),
      h('div', null, b.items.map((it, ii) => { const x = ex(it.ex); const lg = +p.lift_done && Array.isArray(it.log) && it.log.length ? it.log.map(s => s.r).join(' / ') : ''; return h('div', { class: 'lb-cl' }, h('b', { text: x.name }), h('span', { text: (it.sets || '?') + ' × ' + (it.reps || '?') + (it.load ? ' @ ' + it.load : '') }), lg ? h('span', { class: 'lb-did', text: 'did ' + lg }) : null); })))));
    return h('div', { class: 'lb-card ' + st[1] },
      h('div', { class: 'lb-ch' }, h('div', null, h('span', { class: 'eyebrow', text: fmtD(p.date, '%a %-d %b') }), h('h4', { text: p.title || 'Lift' })), h('span', { class: 'lb-st ' + st[1], text: st[0] })),
      L.blocks.length ? blocks : h('p', { class: 'rf-note', text: p.notes || 'No exercises yet.' }),
      h('div', { class: 'lb-mchips' }, chipsFor(muscleSets(L.blocks.flatMap(b => b.label === 'Warm-up' ? [] : b.items)), 5)),
      h('div', { class: 'cal-acts left' },
        h('button', { class: 'tb-btn', type: 'button', text: 'Edit', onclick: () => window.RFLiftPlan.edit(p) }),
        items.length ? h('button', { class: 'tb-btn' + (past || p.date === today() ? ' primary' : ''), type: 'button', text: +p.lift_done ? 'Edit log' : 'Log sets', onclick: () => window.RFLiftPlan.log(p) }) : null,
        items.length && !+p.lift_done && p.date <= today() ? h('button', { class: 'tb-btn', type: 'button', text: 'Done as planned', onclick: () => doneAsPlanned(p) }) : null,
        items.length ? h('button', { class: 'tb-btn', type: 'button', text: 'Repeat', title: 'Copy this session to the date picked above', onclick: () => window.RFLiftPlan.repeat(p) }) : null,
        items.length ? h('button', { class: 'tb-btn', type: 'button', text: 'Save as template', onclick: async e => { const b = e.currentTarget; ed = { title: p.title || '', blocks: JSON.parse(JSON.stringify(L.blocks)), tpl: 'new' }; const ok = await saveTemplate(); ed = null; b.textContent = ok ? 'Template saved' : 'Not saved'; } }) : null,
        items.length ? h('button', { class: 'tb-btn', type: 'button', text: 'Copy', onclick: () => copy(asText(p), msg) }) : null,
        p.date >= today() ? corosBtn(p, msg) : null), msg);
  }
  function renderPlan() {
    const el = $('lplan-list'); if (!el) return;
    syncUserLib();
    const S = sessions(); const t = today();
    const up = S.filter(p => p.date >= t && p.date <= addDays(t, 21));
    const back = S.filter(p => p.date < t && p.date >= addDays(t, -21)).reverse();
    const sec = (title, rows, empty) => h('div', { class: 'lb-sec' }, h('h3', { class: 'lb-sech', text: title }), rows.length ? h('div', { class: 'lb-cards' }, rows.map(card)) : h('p', { class: 'rf-note', text: empty }));
    el.replaceChildren(sec('Coming up', up, 'Nothing planned for the next three weeks. Use New session or type one out above.'), sec('Last three weeks', back, 'No lift sessions planned in the last three weeks.'));
    renderTemplates();
  }

  // ---------- muscles pane ----------
  function weekly(F, muscle) { // Map week -> Map ex -> sets credited to muscle
    const out = new Map();
    F.forEach(f => { if (f.warmup) return; const x = ex(f.ex); const w = x.pri.includes(muscle) ? 1 : x.sec.includes(muscle) ? SEC : 0; if (!w) return; const k = monday(f.date); if (!out.has(k)) out.set(k, new Map()); const m = out.get(k); m.set(f.ex, (m.get(f.ex) || 0) + f.sets * w); });
    return out;
  }
  function balance(F) {
    const el = $('lm-bal'); if (!el) return;
    const from = addDays(today(), -28); const m = new Map(MUS.map(k => [k, 0]));
    F.filter(f => f.date > from && !f.warmup).forEach(f => { const x = ex(f.ex); x.pri.forEach(k => m.set(k, m.get(k) + f.sets)); x.sec.forEach(k => m.set(k, m.get(k) + f.sets * SEC)); });
    const max = Math.max(1, ...m.values()) / 4;
    el.replaceChildren(...GROUPS.map(([g, ms]) => h('div', { class: 'lm-grp' }, h('span', { class: 'eyebrow', text: g }), ms.map(k => { const v = m.get(k) / 4; return h('button', { type: 'button', class: 'lm-bar' + (k === focus ? ' on' : ''), 'aria-pressed': String(k === focus), onclick: () => { focus = k; openEx = null; renderMuscles(); } }, h('span', { class: 'lm-n', text: MNAME[k] }), h('span', { class: 'lm-track' }, h('i', { style: 'width:' + Math.min(100, v / max * 100) + '%' })), h('span', { class: 'lm-v', text: v ? n1(v) : '–' })); }))));
  }
  function renderMuscles() {
    if (!$('lm-kpis')) return;
    syncUserLib();
    const D = dash.data('lift_sets'); if (!D || D.status !== 'ok') return;
    const F = D.data; useCount = new Map(); F.forEach(f => useCount.set(f.ex, (useCount.get(f.ex) || 0) + 1));
    balance(F);
    const from = mRange === '0' ? '0000' : addDays(today(), -+mRange);
    const rows = F.filter(f => f.date >= from && !f.warmup);
    const W = weekly(rows, focus);
    $('lm-title').textContent = MNAME[focus];
    // KPIs
    const last4 = weekly(F.filter(f => f.date > addDays(today(), -28)), focus); const s4 = [...last4.values()].reduce((a, m) => a + [...m.values()].reduce((x, y) => x + y, 0), 0) / 4;
    const per = new Map(); rows.forEach(f => { const x = ex(f.ex); const role = x.pri.includes(focus) ? 'primary' : x.sec.includes(focus) ? 'secondary' : null; if (!role) return; const r = per.get(f.ex) || { ex: f.ex, role, sessions: 0, sets: 0, reps: 0, repSets: 0, assumed: 0, top: 0, last: '', loadTxt: '', per: [], vars: new Set() }; r.sessions++; r.sets += f.sets; if (f.assumed) r.assumed += f.sets; if (f.variant) r.vars.add(f.variant); if (f.reps > 0) { r.reps += f.reps; r.repSets += f.sets; } if (f.top_lb >= r.top) { r.top = f.top_lb; if (f.load) r.loadTxt = f.load; } if (f.date >= r.last) r.last = f.date; if (f.per) f.per.split(',').forEach(v => r.per.push(+v)); else if (f.reps > 0) for (let i = 0; i < f.sets; i++) r.per.push(f.reps / f.sets); per.set(f.ex, r); });
    const list = [...per.values()].sort((a, b) => (a.role === b.role ? 0 : a.role === 'primary' ? -1 : 1) || b.sets - a.sets);
    const topC = list.filter(r => r.role === 'primary' && ex(r.ex).mech === 1)[0];
    const allPer = list.filter(r => r.role === 'primary').flatMap(r => r.per);
    const kpi = (lab, v, unit, det) => h('div', { class: 'rf-kpi' }, h('span', { class: 'lab', text: lab }), h('span', { class: 'val' }, h('span', { text: v }), unit ? h('small', { text: unit }) : null), h('span', { class: 'det', text: det || '' }));
    $('lm-kpis').replaceChildren(
      kpi('Sets per week', n1(s4), '', 'last 4 weeks, secondary counts half'),
      kpi('Sessions hitting it', String(new Set(rows.filter(f => per.has(f.ex)).map(f => f.date)).size), '', 'in range'),
      kpi('Top compound', topC ? ex(topC.ex).name : '–', '', topC ? topC.sets + ' sets in range' : 'log a session to see this'),
      kpi('Reps per set', allPer.length ? n1(d3.mean(allPer)) : '–', '', allPer.length ? 'median ' + n1(d3.median(allPer)) + ', primary exercises' : ''));
    chart(W);
    table(list);
    reps(list);
    exDetail(rows);
  }
  function chart(W) {
    const el = $('lm-chart'); el.innerHTML = '';
    const weeks = [...W.keys()].sort();
    if (!weeks.length) { el.appendChild(h('p', { class: 'rf-note', text: 'No logged sets for ' + MNAME[focus] + ' in this range. Log a session (Plan tab) and it shows up here.' })); $('lm-lg').replaceChildren(); return; }
    const all = []; for (let w = weeks[0]; w <= weeks[weeks.length - 1]; w = addDays(w, 7)) all.push(w);
    const tot = new Map(); W.forEach(m => m.forEach((v, k) => tot.set(k, (tot.get(k) || 0) + v)));
    const keys = [...tot.entries()].sort((a, b) => b[1] - a[1]).map(r => r[0]); const top = keys.slice(0, 5); const other = keys.length > 5;
    const series = top.concat(other ? ['__other'] : []);
    const data = all.map(w => { const m = W.get(w) || new Map(); const r = { w }; top.forEach(k => { r[k] = m.get(k) || 0; }); if (other) r.__other = [...m.entries()].filter(([k]) => !top.includes(k)).reduce((a, [, v]) => a + v, 0); return r; });
    const stack = d3.stack().keys(series)(data);
    const Wd = el.clientWidth || 600, H = 240;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + Wd + ' ' + H).attr('role', 'img').attr('aria-label', 'Weekly sets for ' + MNAME[focus]);
    const y = d3.scaleLinear([0, d3.max(data, r => series.reduce((a, k) => a + r[k], 0)) || 1], [0, 1]).nice(); const ticks = y.ticks(4);
    const m = { l: measure(svg, ticks.map(String)) + 8, r: 8, t: 8, b: 22 }; const w = Wd - m.l - m.r, hh = H - m.t - m.b;
    const x = d3.scaleBand(all, [0, w]).padding(0.2); y.range([hh, 0]);
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    const every = Math.ceil(all.length / Math.max(2, Math.floor(w / 70)));
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).tickValues(all.filter((_, i) => i % every === 0)).tickSize(0).tickPadding(8).tickFormat(d => fmtD(d, '%-d %b'))).call(cleanAxis).call(a => a.select('.domain').remove());
    const col = k => k === '__other' ? 'var(--cds-chart-muted)' : dash.colors[top.indexOf(k) % dash.colors.length];
    const tip = tipFor(el);
    stack.forEach(s => g.append('g').selectAll('rect').data(s).join('rect').attr('x', d => x(d.data.w)).attr('width', x.bandwidth()).attr('y', d => y(d[1])).attr('height', d => Math.max(0, y(d[0]) - y(d[1]) - (d[1] > d[0] ? 1 : 0))).attr('rx', 2).style('fill', col(s.key))
      .on('pointermove', (e, d) => { const r = d.data; showTip(el, tip, x(r.w) + m.l + x.bandwidth() / 2, y(d[1]) + m.t - 6, '<div class="d">Week of ' + esc(fmtD(r.w, '%-d %b')) + '</div>' + series.filter(k => r[k]).map(k => '<div>' + esc(k === '__other' ? 'Other' : ex(k).name) + ' <b>' + n1(r[k]) + '</b></div>').join('')); }).on('pointerleave', () => { tip.hidden = true; }));
    RF.legend('lm-lg', series.map(k => [k === '__other' ? 'Other' : ex(k).name, col(k)]));
  }
  function table(list) {
    const tb = $('lm-table').querySelector('tbody');
    tb.replaceChildren(...(list.length ? list.map(r => { const x = ex(r.ex); return h('tr', { class: 'lm-row' + (openEx === r.ex ? ' on' : ''), tabindex: 0, onclick: () => { openEx = openEx === r.ex ? null : r.ex; renderMuscles(); }, onkeydown: e => { if (e.key === 'Enter') e.currentTarget.click(); } },
      h('td', null, h('b', { text: x.name }), h('div', { class: 'lm-sub', text: (r.vars.size ? [...r.vars].join(' · ') : (EQN[x.eq] || x.eq) + (x.mech === 1 ? ' · compound' : x.mech === 2 ? ' · isolation' : '')) })),
      h('td', null, h('span', { class: 'lm-role ' + r.role, text: r.role })), h('td', { class: 'num', text: String(r.sessions) }), h('td', { class: 'num', text: String(r.sets) + (r.assumed ? '*' : ''), title: r.assumed ? r.assumed + ' sets come from the leg-work log, counted as 3 sets per exercise' : null }), h('td', { class: 'num', text: r.repSets ? n1(r.reps / r.repSets) : '–' }), h('td', { class: 'num', text: r.loadTxt || (r.top ? n1(r.top) + ' lb' : 'BW') }), h('td', { class: 'num', text: fmtD(r.last, '%-d %b') })); })
      : [h('tr', null, h('td', { colspan: 7, class: 'rf-note', text: 'Nothing logged for this muscle in range.' }))]));
  }
  function reps(list) {
    const el = $('lm-reps'); const per = list.filter(r => r.role === 'primary').flatMap(r => r.per).filter(v => v > 0);
    const B = [['1-5', 1, 5], ['6-8', 6, 8], ['9-12', 9, 12], ['13-20', 13, 20], ['21+', 21, 1e9]]; const c = B.map(([l, a, b]) => [l, per.filter(v => Math.round(v) >= a && Math.round(v) <= b).length]);
    const mx = Math.max(1, ...c.map(r => r[1]));
    el.replaceChildren(...(per.length ? c.map(([l, v]) => h('div', { class: 'lm-rb' }, h('span', { class: 'lm-n', text: l + ' reps' }), h('span', { class: 'lm-track' }, h('i', { style: 'width:' + v / mx * 100 + '%' })), h('span', { class: 'lm-v', text: v ? Math.round(v / per.length * 100) + '%' : '–' }))) : [h('p', { class: 'rf-note', text: 'No sets logged yet.' })]));
  }
  function exDetail(rows) {
    const el = $('lm-ex'); if (!openEx) { el.hidden = true; return; }
    const K = window.RFLift && RFLift.key ? RFLift.key : f => f.ex; const k0 = K({ ex: openEx, name: ex(openEx).name }); // bodyweight and weighted versions of a move share one history
    const R = rows.filter(f => K(f) === k0 && !+f.assumed && +f.reps > 0); el.hidden = false; el.innerHTML = '';
    el.append(h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'Exercise history' }), h('h3', { text: ex(openEx).name })), h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: () => { openEx = null; renderMuscles(); } })));
    // Same score as Progress: each session's best set as an est. 1RM, bodyweight included, so one or two sets don't read as a drop.
    const SM = window.RFLift && RFLift.strength ? RFLift.strength(R, K) : null; const S = SM && SM.by.get(k0);
    if (!S) { el.append(h('p', { class: 'rf-note', text: 'No sets with reps logged for this exercise in range.' })); return; }
    const pts = S.rows; const last = pts[pts.length - 1];
    const c = h('div', { class: 'rf-chart', style: 'min-height:200px' });
    el.append(c, h('p', { class: 'rf-note', text: (S.building ? 'Building baseline: ' + S.n + ' of ' + RFLift.MIN_SESS + ' sessions logged, so no trend yet. ' : last.pct != null ? (Math.round(last.pct) === 0 ? 'Latest session is level with' : 'Latest session ' + (last.pct >= 0 ? '+' : '−') + Math.abs(Math.round(last.pct)) + '% vs') + ' the best of the 4 weeks before. ' : '') + 'Dots are each session\'s best set as an estimated one-rep max in lb, bodyweight included; the dashed line is the best of the 4 weeks before. Hover for every set. ' + RFLift.bwNote(SM) }));
    const Wd = c.clientWidth || 600, H = 200; const svg = d3.select(c).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + Wd + ' ' + H);
    const base = pts.filter(r => !r.building && r.base);
    const x = d3.scaleUtc(d3.extent(pts, r => RF.pd(r.date)), [0, 1]); if (+x.domain()[0] === +x.domain()[1]) x.domain([d3.utcDay.offset(x.domain()[0], -7), d3.utcDay.offset(x.domain()[1], 7)]);
    const lo = d3.min(pts, r => Math.min(r.score, r.base || r.score)), hi = d3.max(pts, r => Math.max(r.score, r.base || 0));
    const y = d3.scaleLinear([lo * 0.9, hi * 1.06], [0, 1]).nice(); const ticks = y.ticks(4);
    const m = { l: measure(svg, ticks.map(String)) + 8, r: 12, t: 16, b: 22 }; const w = Wd - m.l - m.r, hh = H - m.t - m.b; x.range([0, w]); y.range([hh, 0]);
    const g = svg.append('g').attr('transform', 'translate(' + m.l + ',' + m.t + ')'); grid(g, y, w, ticks);
    g.append('g').call(d3.axisLeft(y).tickValues(ticks).tickSize(0).tickPadding(6)).call(cleanAxis).call(a => a.select('.domain').remove());
    g.append('g').attr('transform', 'translate(0,' + hh + ')').call(d3.axisBottom(x).ticks(5).tickSize(0).tickPadding(8).tickFormat(d3.utcFormat('%b %y'))).call(cleanAxis).call(a => a.select('.domain').remove());
    if (base.length) g.append('path').datum(base).attr('fill', 'none').attr('stroke', 'var(--color-fg-muted)').attr('stroke-width', 1.5).attr('stroke-dasharray', '4 3').attr('d', d3.line().x(r => x(RF.pd(r.date))).y(r => y(r.base)).curve(d3.curveStepBefore));
    g.append('path').datum(pts).attr('fill', 'none').attr('stroke', 'var(--c0)').attr('stroke-width', 2).attr('d', d3.line().x(r => x(RF.pd(r.date))).y(r => y(r.score)).curve(d3.curveMonotoneX));
    const tip = tipFor(c);
    g.append('g').selectAll('circle').data(pts).join('circle').attr('cx', r => x(RF.pd(r.date))).attr('cy', r => y(r.score)).attr('r', 3.5).style('fill', 'var(--c0)')
      .on('pointermove', (e, r) => showTip(c, tip, x(RF.pd(r.date)) + m.l, y(r.score) + m.t - 8, '<div class="d">' + esc(fmtD(r.date)) + '</div><div><b>' + r.score + ' lb</b> est. 1RM · best set ' + esc(r.best) + '</div><div>' + r.sets.length + ' sets · ' + esc(r.detail) + '</div>' + (r.building ? '<div class="d">Building baseline</div>' : ''))).on('pointerleave', () => { tip.hidden = true; });
    g.append('g').selectAll('text').data(pts.length <= 10 ? pts : pts.filter(r => r.pr)).join('text').attr('x', r => x(RF.pd(r.date))).attr('y', r => y(r.score) - 8).attr('text-anchor', 'middle').style('font-size', '10px').style('fill', 'var(--color-fg-muted)').text(r => r.best);
  }

  // ---------- running list (phone logger) ----------
  // Notes-style lines, one exercise per line:  "weighted pullups 35x6 35x5 35x4", "kb press 53: 8 8 7", "ring dips +12 7 6 6", "pullups 8+2k 7 6".
  // A blank line starts a new block; two or more lines in one block are a superset. A date line ("11/28", "Nov 28", "2026-11-28") starts a new session, so old notes can be pasted in.
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  let yearCtx = null;
  function dateLine(line) {
    const t = line.trim().toLowerCase().replace(/^(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*[,.]?\s*/, '');
    let y = yearCtx || +today().slice(0, 4), m, d, mt;
    if ((mt = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) { y = +mt[1]; m = +mt[2]; d = +mt[3]; }
    else if ((mt = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) { m = +mt[1]; d = +mt[2]; if (mt[3]) y = +mt[3] < 100 ? 2000 + +mt[3] : +mt[3]; }
    else if ((mt = t.match(/^([a-z]{3,5})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/)) && MON[mt[1]]) { m = MON[mt[1]]; d = +mt[2]; if (mt[3]) y = +mt[3]; }
    else if ((mt = t.match(/^(\d{1,2})[\s-]([a-z]{3,5})(?:[\s-](\d{2,4}))?$/)) && MON[mt[2]]) { d = +mt[1]; m = MON[mt[2]]; if (mt[3]) y = +mt[3] < 100 ? 2000 + +mt[3] : +mt[3]; }
    else return null;
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    let iso = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    if (!yearCtx && !/\d{4}/.test(t) && iso > addDays(today(), 7)) iso = (y - 1) + iso.slice(4); // "11/28" in January means last year
    return iso;
  }
  const NAME_DIGITS = /^(2h|1a|2a|1h|21s)$/i;
  // Set tokens: "8@95", "5.5@95", "35x6", "3x8", "+12", "53lb", "8+2k", "40s" (a hold), bare reps. Words that are not sets ("dec", "SA row") become the note.
  function parseSets(spec) {
    const sets = []; let load = '', kipped = 0; const words = [];
    const lbl = v => /kg|pood|lb|bw/i.test(v) ? v : v + ' lb';
    const R = '(\\d+(?:\\.\\d+)?)';
    for (let k = 0; k < spec.length; k++) {
      let t = spec[k].toLowerCase(), mt;
      if (t === 'bw') { load = 'BW'; continue; }
      if ((mt = t.match(/^(?:@|\+)(\d+(?:\.\d+)?)(lb|lbs|kg|#)?$/))) { load = (t[0] === '+' ? '+' : '') + mt[1] + ' ' + (mt[2] === 'kg' ? 'kg' : 'lb'); continue; }
      if ((mt = t.match(/^(\d+(?:\.\d+)?)(lb|lbs|kg|#|p)$/))) { load = mt[2] === 'p' ? mt[1] + ' pood' : mt[1] + ' ' + (mt[2] === 'kg' ? 'kg' : 'lb'); continue; }
      if ((mt = t.match(/^(\d+)(s|sec|secs)$/))) { sets.push({ r: +mt[1], l: load, sec: 1 }); continue; }
      if ((mt = t.match(/^(\d+)\+(\d+)k$/))) { sets.push({ r: +mt[1], l: load }); kipped += +mt[2]; continue; }
      if ((mt = t.match(/^(\+?\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/))) { const a = mt[1], b = +mt[2]; if (/^\+/.test(a) || +a >= 15) sets.push({ r: b, l: lbl(a) }); else for (let j = 0; j < +a; j++) sets.push({ r: b, l: load }); continue; }
      if ((mt = t.match(new RegExp('^' + R + '@(\\+?\\d+(?:\\.\\d+)?)(lb|lbs|kg)?$')))) { sets.push({ r: +mt[1], l: lbl(mt[2] + (mt[3] === 'kg' ? 'kg' : '')) }); continue; }
      if ((mt = t.match(new RegExp('^' + R + '$')))) { const v = +mt[1]; const more = spec.slice(k + 1).some(x => /^\d/.test(x)); if (!sets.length && !load && more && v >= 25 && v % 1 === 0) { load = v + ' lb'; continue; } sets.push({ r: v, l: load }); continue; }
      if (/[a-z]/.test(t)) words.push(spec[k]);
    }
    sets.forEach(s => { if (!s.l) s.l = load; });
    return { sets, load, kipped, words };
  }
  const specOf = str => str.replace(/[–—]/g, '-').replace(/:/g, ' ').replace(/[,;]/g, ' ').replace(/\s+\/\s+/g, ' ').replace(/\s+x\s+/gi, 'x').trim().split(/\s+/).filter(Boolean);
  function noteOf(note, P) { const w = [...new Set(P.words.map(x => x.toLowerCase()))].join(' '); return [note, w, P.sets.some(s => s.sec) ? 'seconds' : '', P.kipped ? '+' + P.kipped + ' kipped' : ''].filter(Boolean).join(' · '); }
  function parseLogLine(raw) {
    let line = raw.replace(/[–—]/g, '-').trim(); if (!line) return null;
    const note = (line.match(/\(([^)]*)\)\s*$/) || [])[1] || ''; line = line.replace(/\(([^)]*)\)\s*$/, '').trim();
    const toks = line.split(/\s+/); let i = 0; const name = [];
    for (; i < toks.length; i++) { const t = toks[i]; if (/\d/.test(t) && !NAME_DIGITS.test(t) || /^[@+]/.test(t) || /^bw:?$/i.test(t)) break; name.push(t); }
    const q = name.join(' ').replace(/:$/, '').trim(); if (!q) return null;
    const P = parseSets(specOf(toks.slice(i).join(' ').replace(/\//g, ' ')));
    const hit = best(q);
    return { q, ex: hit ? hit.id : null, sets: P.sets, load: P.load, note: noteOf(note, P) };
  }
  // Notes layout: a header line of names ("pullups / overhead press") followed by one line of sets per exercise, in order.
  // "warmups:" / "working:" lines stay on the same exercise; warm-up sets go in a Warm-up block and don't count toward muscle volume.
  const isHeader = line => { const t = line.trim().replace(/[–—]/g, '-'); return /[a-z]/i.test(t) && !t.split(/\s+/).some(w => /\d/.test(w) && !NAME_DIGITS.test(w)) && !/^(warm-?ups?|working|work sets?)\s*:?/i.test(t); };
  const setLabel = line => { const m = line.trim().match(/^(warm-?ups?|warm-?up sets?|working|work sets?|working sets?)\s*:?\s*(.*)$/i); return m ? { warm: /^warm/i.test(m[1]), rest: m[2] } : null; };
  const isSetsLine = line => !!setLabel(line) || /^[\d@+]/.test(line.trim());
  function parseRunning(text, date0) {
    const sessions = []; let cur = null, block = null, queue = null, qi = 0, lastItem = null, labItem = null;
    const start = d => { cur = { date: d, blocks: [] }; sessions.push(cur); block = null; queue = null; };
    const ensure = () => { if (!cur) start(date0); };
    yearCtx = null;
    String(text || '').split('\n').forEach(line => {
      if (!line.trim()) { block = null; queue = null; return; }
      const yr = line.trim().match(/^(20\d\d)$/); if (yr) { yearCtx = +yr[1]; return; }
      const d = dateLine(line); if (d) { start(d); return; }
      if (isHeader(line)) {
        const names = line.trim().split(/\s+\/\s+|\s*\/\s*(?=[a-z])/i).map(s => s.trim()).filter(Boolean);
        if (names.length > 1 || !/[@+]|\bbw\b/i.test(line)) {
          ensure(); block = { label: '', items: [] }; cur.blocks.push(block); qi = 0; lastItem = null; labItem = null;
          queue = names.map(q => { const hit = best(q.replace(/:$/, '')); const it = { q: q.replace(/:$/, ''), ex: hit ? hit.id : null, sets: [], load: '', note: '', warm: [] }; block.items.push(it); return it; });
          return;
        }
      }
      if (queue && isSetsLine(line)) {
        const lab = setLabel(line); const P = parseSets(specOf(lab ? lab.rest : line));
        let it;
        if (lab && labItem) it = labItem;
        else { it = queue[qi] || lastItem || queue[queue.length - 1]; if (queue[qi]) qi++; }
        labItem = lab ? it : null;
        if (lab && lab.warm) it.warm.push(...P.sets); else it.sets.push(...P.sets);
        if (!it.load) it.load = P.load; const n = noteOf('', P); if (n) it.note = [it.note, n].filter(Boolean).join(' · ');
        lastItem = it; return;
      }
      queue = null;
      const it = parseLogLine(line); if (!it) return;
      ensure();
      if (!block) { block = { label: '', items: [] }; cur.blocks.push(block); }
      it.warm = []; block.items.push(it); lastItem = it;
    });
    // pull warm-up sets into their own block ahead of the exercise's block
    sessions.forEach(s => { const out = []; s.blocks.forEach(b => { const w = b.items.filter(i => i.warm && i.warm.length).map(i => ({ q: i.q, ex: i.ex, sets: i.warm, load: i.warm[0].l || '', note: '' })); if (w.length) out.push({ label: 'Warm-up', items: w }); b.items.forEach(i => delete i.warm); out.push(b); }); s.blocks = out; });
    return sessions;
  }
  function lastFor(id, before) {
    const D = dash.data('lift_sets'); const F = D && D.status === 'ok' ? D.data : [];
    for (let i = F.length - 1; i >= 0; i--) { const f = F[i]; if (f.ex === id && f.date < before && !f.assumed) return f; }
    return null;
  }
  // Last time's sets. When the load changed between sets (2 x 8 @ 53, then 6 @ 72), each load is shown with its own sets.
  function lastSets(f) {
    const per = f && f.per ? f.per.split(',') : []; const L = f && f.lds != null ? String(f.lds).split('|') : [];
    if (!per.length || L.length !== per.length || new Set(L.map(l => loadNum(l) + (/^\+/.test(l) ? '+' : ''))).size < 2) return null;
    const g = []; per.forEach((r, k) => { const last = g[g.length - 1]; if (last && loadNum(last.l) === loadNum(L[k])) last.r.push(r); else g.push({ l: L[k], r: [r] }); });
    return g;
  }
  const lastTxt = f => { if (!f) return 'first time'; const g = lastSets(f); const head = 'last ' + fmtD(f.date, '%-d %b') + ': ';
    if (g) return head + g.map(x => x.r.join(' / ') + (x.l ? ' @ ' + x.l : '')).join(' · ');
    return head + (f.per ? f.per.split(',').join(' / ') : f.reps + ' reps') + (f.load ? ' @ ' + f.load : ''); };
  function planToText(p) {
    const L = parseLift(p); if (!L) return '';
    return L.blocks.map(b => b.items.map(it => ex(it.ex).name + (it.load && it.load !== 'BW' ? ' ' + (/^[+@]/.test(it.load) ? it.load.replace(/\s*lb$/, '') : '@' + it.load.replace(/\s*lb$/, '')) : '') + ': ').join('\n')).join('\n\n');
  }
  const DKEY = 'griffin-lift-draft';
  const draft = () => { try { return JSON.parse(localStorage.getItem(DKEY) || 'null'); } catch (e) { return null; } };
  const saveDraft = d => { try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch (e) {} };
  let logState = null, lastSaved = '';
  function renderLog() {
    const el = $('llog'); if (!el) return;
    syncUserLib();
    if (!logState) { const d = draft(); logState = d && d.text ? d : { date: today(), sid: '', text: '' }; }
    const st = logState; const plans = sessions().filter(p => p.date === st.date);
    if (!st.sid && plans.length && !st.text) { st.sid = plans[0].id; st.text = planToText(plans[0]); }
    if (el.dataset.built !== '1') {
      el.dataset.built = '1';
      el.replaceChildren(
        h('div', { class: 'll-top' }, h('input', { type: 'date', id: 'll-date', 'aria-label': 'Date' }), h('select', { id: 'll-sid', 'aria-label': 'Session' })),
        h('textarea', { id: 'll-text', class: 'll-text', rows: 12, autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Running list', placeholder: 'Type it like your notes:\n\n11/28\nbench press\nwarmups: 4@95, 4@115\nworking: 6@155, 5@155, 7@145\npull-ups / overhead press\n12, 10, 9\n7@95, 5.5@95, 5.5@95\n\nNames on one line (a / b = superset), then one line of sets per exercise in the same order. Or one line each: kb press 53: 8 8 7' }),
        h('div', { id: 'll-prev', class: 'll-prev' }),
        h('div', { class: 'll-bar' }, h('span', { id: 'll-sum', class: 'll-sum' }), h('button', { class: 'tb-btn', type: 'button', id: 'll-clear', text: 'Clear' }), h('button', { class: 'tb-btn primary', type: 'button', id: 'll-save', text: 'Save' })));
      $('ll-date').addEventListener('change', e => { st.date = e.target.value || today(); st.sid = ''; st.text = ''; logState = st; saveDraft(st); paint(true); });
      $('ll-sid').addEventListener('change', e => { st.sid = e.target.value; const p = sessions().find(x => x.id === st.sid); if (p && (!st.text.trim() || confirmReplace())) st.text = planToText(p); saveDraft(st); paint(true); });
      let tm; $('ll-text').addEventListener('input', e => { lastSaved = ''; st.text = e.target.value; saveDraft(st); clearTimeout(tm); tm = setTimeout(() => paint(false), 250); });
      $('ll-clear').addEventListener('click', () => { st.text = ''; st.sid = ''; saveDraft(st); paint(true); });
      $('ll-save').addEventListener('click', saveRunning);
    }
    paint(true);
  }
  const confirmReplace = () => window.confirm('Replace what you typed with this session\'s exercises?');
  function paint(full) {
    const st = logState; const plans = sessions().filter(p => p.date === st.date);
    if (full) {
      $('ll-date').value = st.date;
      $('ll-sid').replaceChildren(h('option', { value: '', text: plans.length ? 'New session' : 'New session (nothing planned)' }), ...plans.map(p => h('option', { value: p.id, text: (p.title || 'Lift') + (+p.lift_done ? ' (logged)' : '') })));
      $('ll-sid').value = st.sid || '';
      if ($('ll-text').value !== st.text) $('ll-text').value = st.text;
    }
    const S = parseRunning(st.text, st.date); let n = 0, unk = 0;
    const prev = $('ll-prev'); prev.replaceChildren();
    S.forEach(s => {
      if (S.length > 1 || s.date !== st.date) prev.appendChild(h('div', { class: 'll-day', text: fmtD(s.date, '%a %-d %b %Y') }));
      s.blocks.forEach(b => b.items.forEach((it, ii) => {
        n += it.sets.length; if (!it.ex) unk++;
        const x = ex(it.ex); const last = it.ex ? lastFor(it.ex, s.date) : null;
        prev.appendChild(h('button', { type: 'button', class: 'll-row' + (it.ex ? '' : ' bad') + (b.items.length > 1 ? ' ss' : '') },
          h('span', { class: 'll-n' }, h('b', { text: it.ex ? x.name : 'No match for "' + it.q + '"' }), h('small', { text: it.ex ? lastTxt(last) : 'Tap to pick, or edit the line' })),
          h('span', { class: 'll-s', text: it.sets.length ? it.sets.map(z => z.r).join(' / ') + (it.sets[0].l ? ' @ ' + it.sets[0].l.replace(/ lb$/, '') : '') : '–' })));
      }));
    });
    // tap a row to fix its exercise: rewrite that line's name with the picked one
    [...prev.querySelectorAll('.ll-row')].forEach((row, idx) => { row.onclick = () => fixLine(idx); });
    $('ll-sum').textContent = !n && lastSaved ? lastSaved : n ? n + ' sets' + (S.length > 1 ? ' · ' + S.length + ' days' : '') + (unk ? ' · ' + unk + ' to fix' : '') : '';
    $('ll-save').disabled = !n || unk > 0;
  }
  function fixLine(idx) {
    const lines = logState.text.split('\n'); let k = -1, li = -1;
    for (let i = 0; i < lines.length; i++) { if (!lines[i].trim() || dateLine(lines[i])) continue; if (!parseLogLine(lines[i])) continue; k++; if (k === idx) { li = i; break; } }
    if (li < 0) return; const it = parseLogLine(lines[li]); const holder = { ex: it.ex };
    picker(holder, () => { const rest = lines[li].trim().slice(lines[li].trim().toLowerCase().indexOf(it.q.toLowerCase()) + it.q.length); lines[li] = ex(holder.ex).name + rest; logState.text = lines.join('\n'); saveDraft(logState); $('ll-text').value = logState.text; paint(false); }, it.q);
    const pk = sheet().querySelector('.lb-pick'); if (pk) { modal().hidden = false; sheet().classList.add('lb-wide'); [...sheet().children].forEach(c => { if (c !== pk) c.remove(); }); const obs = new MutationObserver(() => { if (!sheet().contains(pk)) { modal().hidden = true; obs.disconnect(); } }); obs.observe(sheet(), { childList: true }); }
  }
  function saveRunning() {
    const st = logState; const S = parseRunning(st.text, st.date); if (!S.length) return;
    const all = sessions(); const sh = sheet(); sh.replaceChildren(); sh.classList.add('lb-wide');
    const legacy = new Set((dash.data('lifts') && dash.data('lifts').data || []).map(r => r.date).concat((dash.data('lift_legs') && dash.data('lift_legs').data || []).map(r => r.date)));
    sh.append(h('div', { class: 'cal-sh-head' }, h('h3', { text: 'Review before saving' }), h('span', { class: 'rf-note', text: S.length + (S.length > 1 ? ' days' : ' day') })),
      h('p', { class: 'rf-note', text: 'Check each exercise matched the right lift. Nothing is written until you approve.' }));
    S.forEach(s => {
      const target = (s.date === st.date && st.sid) ? all.find(p => p.id === st.sid) : planFor(s.date, s.blocks.flatMap(b => b.items.map(i => i.ex)), all);
      const where = target ? 'Fills in "' + (target.title || 'Lift') + '" planned that day' : 'New logged session' + (legacy.has(s.date) ? ' (replaces the older log entry for that date)' : '');
      const rows = []; s.blocks.forEach(b => b.items.forEach(it => rows.push(h('tr', { class: it.ex ? '' : 'bad' },
        h('td', null, b.label === 'Warm-up' ? h('span', { class: 'lr-wu', text: 'Warm-up' }) : (b.items.length > 1 ? h('span', { class: 'lr-ss', text: 'Superset' }) : '')),
        h('td', null, h('b', { text: it.ex ? ex(it.ex).name : 'No match: "' + it.q + '"' }), h('div', { class: 'lm-sub', text: 'you wrote "' + it.q + '"' })),
        h('td', { class: 'num', text: String(it.sets.length) }),
        h('td', { text: it.sets.map(z => z.r + (z.l ? ' @ ' + z.l.replace(/ lb$/, '') : '')).join(', ') }),
        h('td', { text: it.note || '' })))));
      sh.append(h('div', { class: 'lr-day' }, h('div', { class: 'lr-dh' }, h('b', { text: fmtD(s.date, '%a %-d %b %Y') }), h('span', { class: 'rf-note', text: where })),
        h('div', { class: 'lr-tw' }, h('table', { class: 'lr-t' }, h('thead', null, h('tr', null, h('th', { text: '' }), h('th', { text: 'Exercise' }), h('th', { class: 'num', text: 'Sets' }), h('th', { text: 'Reps @ load' }), h('th', { text: 'Note' }))), h('tbody', null, rows)))));
    });
    const unk = S.some(s => s.blocks.some(b => b.items.some(i => !i.ex)));
    const msg = h('p', { class: 'rf-note', text: unk ? 'Rows in red have no match. Go back and tap them to pick the exercise.' : '' });
    sh.append(msg, h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn', type: 'button', text: 'Back to edit', onclick: close }),
      h('button', { class: 'tb-btn primary', type: 'button', text: 'Approve and save', disabled: unk, onclick: async e => { e.currentTarget.disabled = true; msg.textContent = 'Saving…'; const ok = await commitRunning(S, st); if (ok) close(); else { msg.textContent = 'Not saved. Your list is kept; try again.'; e.currentTarget.disabled = false; } } })));
    modal().hidden = false;
  }
  // ---------- one session per day: match a log to what was planned, merge duplicates ----------
  const hasLog = p => (p.L || parseLift(p) || { blocks: [] }).blocks.some(b => b.items.some(i => Array.isArray(i.log) && i.log.some(s => +s.r > 0)));
  // The planned session a log for this date belongs in: not yet logged, most exercises in common, then the first one that day.
  function planFor(date, exIds, all) {
    const C = (all || sessions()).filter(p => p.date === date && !+p.lift_done && !hasLog(p)); if (!C.length) return null;
    const want = new Set(exIds || []); const score = p => flat(p.L || parseLift(p) || { blocks: [] }).filter(i => want.has(i.ex)).length;
    return C.slice().sort((a, b) => score(b) - score(a) || (a.order || 0) - (b.order || 0))[0];
  }
  // An empty "Lift" placeholder (the coach's weekly plan puts these on lift days): a new session that day fills it in instead of adding a second one.
  const placeholder = date => sessions().find(p => p.date === date && !p.L.blocks.length && !+p.lift_done) || null;
  // Fold other sessions on a day into one: logged sets fill the matching planned exercise (an exercise logged in both keeps the fuller log); anything unplanned is added as its own block.
  function mergedLift(target, others) {
    const T = target.L || parseLift(target) || { blocks: [] }; let blocks = JSON.parse(JSON.stringify(T.blocks)); let title = target.title || '';
    others.forEach(o => {
      const L = JSON.parse(JSON.stringify((o.L || parseLift(o) || { blocks: [] }).blocks));
      if (!blocks.length) { blocks = L; if (!title || /^lift$/i.test(title)) title = o.title || title; return; }
      const items = blocks.flatMap(b => b.items); const used = new Set();
      L.forEach(b => { const nb = { label: b.label || '', items: [] };
        b.items.forEach(it => { const log = Array.isArray(it.log) ? it.log.filter(z => +z.r > 0) : [];
          const m = items.find(x => x.ex === it.ex && !used.has(x) && !(Array.isArray(x.log) && x.log.length)) || items.find(x => x.ex === it.ex && !used.has(x));
          const mlog = m && Array.isArray(m.log) ? m.log.filter(z => +z.r > 0) : [];
          if (m && log.length && mlog.length) { used.add(m); if (log.length > mlog.length) { m.log = log; if ((+m.sets || 0) < log.length) { m.sets = log.length; delete m.on; } } if (it.form && !m.form) m.form = it.form; } // the same exercise logged in both: one log, the fuller one
          else if (m && log.length) { used.add(m); m.log = log; if ((+m.sets || 0) < log.length) { m.sets = log.length; delete m.on; } if (it.form) m.form = it.form; if (!m.load) m.load = it.load || ''; }
          else if (log.length || !items.some(x => x.ex === it.ex)) nb.items.push(it); });
        if (nb.items.length) blocks.push(nb); });
    });
    return { blocks, title };
  }
  async function mergeSessions(target, others) {
    if (!target || !others.length) return false;
    const { blocks, title } = mergedLift(target, others); const L = { v: 1, blocks: clean(blocks) };
    const logged = L.blocks.some(b => b.items.some(i => Array.isArray(i.log) && i.log.length));
    const upd = { lift: JSON.stringify(L), title: title || target.title || 'Lift', planned_min: estMin(L), lift_done: logged || others.some(o => +o.lift_done) ? 1 : +target.lift_done || 0 };
    const c = others.find(o => o.coros_id); if (c && !target.coros_id) { upd.coros_id = c.coros_id; upd.coros_date = c.coros_date || null; }
    return write(async (db, uid) => { if (db.batch) { const bt = db.batch(); bt.update(db.doc(wPath(uid, target.id)), upd); others.forEach(o => bt.delete(db.doc(wPath(uid, o.id)))); await bt.commit(); return; } await db.doc(wPath(uid, target.id)).update(upd); for (const o of others) await db.doc(wPath(uid, o.id)).delete(); });
  }
  // Which session on a day the others merge into: the planned one (no sets logged) if there is one, else the first.
  const mergeTarget = list => list.find(p => !hasLog(p) && p.L.blocks.length) || list.find(p => !hasLog(p)) || list[0];

  async function commitRunning(S, st) {
    const btn = $('ll-save'); if (btn) btn.disabled = true;
    const all = sessions(); let ok = true;
    for (const s of S) {
      const blocks = s.blocks.map(b => ({ label: b.label || '', items: b.items.filter(i => i.ex && i.sets.length).map(i => ({ ex: i.ex, sets: i.sets.length, reps: i.sets.length ? String(i.sets[0].r) : '', load: i.load || (i.sets[0] && i.sets[0].l) || '', note: i.note, log: i.sets.map(z => ({ r: z.r, l: z.l || i.load || '' })) })) })).filter(b => b.items.length);
      if (!blocks.length) continue;
      const target = (s.date === st.date && st.sid) ? all.find(p => p.id === st.sid) : planFor(s.date, s.blocks.flatMap(b => b.items.map(i => i.ex)), all);
      if (target) {
        const L = parseLift(target) || { blocks: [] }; const items = flat(L); const used = new Set(); const extra = [];
        blocks.forEach(b => { const nb = { label: b.label || '', items: [] }; b.items.forEach(it => { const m = items.find(x => x.ex === it.ex && !used.has(x)); if (m) { used.add(m); m.log = it.log; if (!m.reps) m.reps = it.reps; if (!m.load) m.load = it.load; if (it.note) m.note = it.note; } else nb.items.push(it); }); if (nb.items.length) extra.push(nb); });
        L.blocks.push(...extra);
        ok = await write((db, uid) => db.doc(wPath(uid, target.id)).update({ lift: JSON.stringify({ v: 1, blocks: L.blocks }), lift_done: 1 })) && ok;
      } else {
        const L = { v: 1, blocks }; const m = muscleSets(blocks.flatMap(b => b.items)); const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => MNAME[k]);
        const data = { date: s.date, kind: 'lift', title: top.join(' + ') || 'Lift', notes: '', steps: '[]', planned_mi: 0, planned_min: estMin(L), planned_pts: 0, order: all.filter(p => p.date === s.date).length, lift: JSON.stringify(L), lift_done: 1 };
        ok = await write((db, uid) => db.doc(wPath(uid, newId())).set(data)) && ok;
      }
    }
    if (ok) { logState = { date: st.date, sid: '', text: '' }; saveDraft(logState); lastSaved = 'Saved ' + S.reduce((a, s) => a + s.blocks.reduce((x, b) => x + b.items.reduce((y, i) => y + i.sets.length, 0), 0), 0) + ' sets. They\'re on the calendar and in Muscles.'; setTimeout(() => { if ($('ll-text')) paint(true); }, 50); }
    else if (btn) btn.disabled = false;
    return ok;
  }

  // ---------- templates: manage ----------
  function renderTemplates() {
    const tl = $('lplan-tpl'); if (!tl) return;
    const T = templates();
    const startFrom = t => { edit(null, ($('lplan-date') && $('lplan-date').value) || today()); ed.blocks = JSON.parse(JSON.stringify(t.L.blocks)); ed.title = t.title; render(); };
    tl.replaceChildren(h('div', { class: 'lb-tplh' }, h('b', { text: 'Templates' }), h('button', { class: 'tb-btn', type: 'button', text: '+ New template', onclick: () => { edit(null, today()); ed.tpl = 'new'; render(); } })),
      T.length ? h('div', { class: 'lb-tplrow' }, T.map(t => h('div', { class: 'lb-tpl' },
        h('button', { class: 'lb-tpl-go', type: 'button', title: 'Plan this on the chosen date', onclick: () => startFrom(t) }, h('b', { text: t.title }), h('small', { text: flat(t.L).length + ' exercises · ' + flat(t.L).map(i => ex(i.ex).name.split(' ').slice(-2).join(' ')).slice(0, 3).join(', ') + (flat(t.L).length > 3 ? '…' : '') })),
        h('button', { class: 'tb-btn', type: 'button', text: 'Edit', onclick: () => { edit(null, today()); ed.tpl = t.id; ed.title = t.title; ed.blocks = JSON.parse(JSON.stringify(t.L.blocks)); render(); } }),
        h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Delete template ' + t.title, onclick: async e => { const b = e.currentTarget; if (b.dataset.armed) { await write((db, uid) => db.doc('data/users/' + uid + '/lift/templates/' + t.id).delete()); } else { b.dataset.armed = 1; b.textContent = 'Delete?'; } } }))))
        : h('p', { class: 'rf-note', text: 'Save any session as a template (button on each card, or in the builder), or start one here.' }));
  }

  // ---------- phone: install hint ----------
  function iosHint() {
    const el = $('ll-hint'); if (!el) return;
    const ios = /iphone|ipad/i.test(navigator.userAgent), standalone = window.navigator.standalone || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    el.hidden = !(ios && !standalone) || localStorage.getItem('griffin-hint-off') === '1';
    const off = $('ll-hint-off'); if (off && !off.dataset.on) { off.dataset.on = '1'; off.addEventListener('click', () => { localStorage.setItem('griffin-hint-off', '1'); el.hidden = true; }); }
  }

  // ---------- wiring ----------
  function wire() {
    const nb = $('lplan-new'); if (nb && !nb.dataset.w) { nb.dataset.w = 1; nb.addEventListener('click', () => edit(null, $('lplan-date').value || today())); }
    const qb = $('lplan-parse'); if (qb && !qb.dataset.w) { qb.dataset.w = 1; qb.addEventListener('click', () => { const t = $('lplan-text').value; if (!t.trim()) return; fromText(t, $('lplan-date').value || today()); }); }
    const dt = $('lplan-date'); if (dt && !dt.value) dt.value = today();
    const rg = $('lm-range'); if (rg && !rg.dataset.w) { rg.dataset.w = 1; rg.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { mRange = b.dataset.r; rg.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); renderMuscles(); })); }
  }
  const visible = id => { const p = $(id); return p && !p.hidden; };
  function draw() { wire(); iosHint(); if (visible('lift-log')) renderLog(); if (visible('lift-plan')) renderPlan(); if (visible('lift-muscles')) renderMuscles(); }
  dash.onData(draw); window.addEventListener('rf-tab', draw);
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (visible('lift-muscles')) renderMuscles(); }, 150); });

  // Calendar hooks: lift plans open here; day summaries for the activity popup.
  function daySummary(date) { return sessions().filter(p => p.date === date && p.L.blocks.length).map(p => ({ title: p.title, lines: p.L.blocks.map((b, bi) => (b.label || L_(bi, p.L.blocks)) + ': ' + b.items.map(it => { const x = ex(it.ex); const lg = +p.lift_done && it.log && it.log.length ? it.log.map(s => s.r).join('/') : (it.sets + '×' + (it.reps || '?')); return x.name + ' ' + lg + (it.load ? ' @ ' + it.load : ''); }).join(' + ')), done: !!+p.lift_done })); }
  window.RFLiftPlan = { isBW, lbOf, toLoad, numIn, parseLogLine, parseRunning, dateLine, edit, log: logSession, parse, search, ex, daySummary, asText, muscleSets, MNAME, flat, parseLift,
    _: { parseRunning, matchName, picker, reviewLog: (text, date) => { logState = { date: date || today(), sid: '', text: String(text || '') }; saveRunning(); }, ex, MNAME, legacyId, legItems, best, EX, GROUPS, EQN, MUS, today, addDays, n1, newId, wPath, write, sessions, templates, clean, estMin, repNum, loadNum, lastFor, lastTxt, lastSets, planFor, placeholder, hasLog, mergeSessions, mergeTarget, chipsFor, syncUserLib, letter, L_, ownForm, modal, sheet, open, close, renderPlan, renderLog: () => renderLog(), uses: () => useCount, setUses: m => { useCount = m; }, facts: () => { const D = dash.data('lift_sets'); return D && D.status === 'ok' ? D.data : []; }, commitRunning: (S, st) => commitRunning(S, st) } };
})();
