// Lift history import: workout exports from other apps become logged lift sessions in Griffin.
// Reads Hevy, Strong (both layouts), FitNotes (Android and iOS), JEFIT, StrongLifts, any CSV with a date, an exercise
// and reps or weight columns (Griffin's template among them), and free-text notes in the Lift > Log format.
// Exercise names are matched to the library (names and gym aliases); a review screen shows every name before anything
// is saved. Sessions are written as plan/workouts docs (kind 'lift', lift_done 1) through Firestore doc/batch writes, so
// cloud.js stamps them for delta sync. Each doc id comes from the file's own session key: importing the same file again
// updates those sessions instead of adding copies.
(function () {
  // ---------- small helpers ----------
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const pad = n => String(n).padStart(2, '0');
  const iso = (y, m, d) => (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 1990 && y < 2100) ? y + '-' + pad(m) + '-' + pad(d) : null;
  const localIso = t => { const D = new Date(t); return isNaN(D) ? null : iso(D.getFullYear(), D.getMonth() + 1, D.getDate()); };
  const mon = w => MON[w.toLowerCase().slice(0, 4)] || MON[w.toLowerCase().slice(0, 3)];
  const year = y => (+y < 100 ? 2000 + +y : +y);
  // Dates as the apps write them: 2026-06-08 20:13, 2026/06/08, 8 Jun 2026, 20:13, Jun 8, 2026, 6/8/2026, ISO with Z, unix seconds.
  // order: 'mdy' or 'dmy' for slash dates (decided per file, see slashOrder).
  function dateOf(v, order) {
    const s = String(v == null ? '' : v).trim(); if (!s) return null; let m;
    if (/^\d{9,10}$/.test(s)) return localIso(+s * 1000);
    if (/^\d{12,13}$/.test(s)) return localIso(+s);
    if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})T[\d:.]+(Z|[+-]\d{2}:?\d{2})$/))) return localIso(s);
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) return iso(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/))) return order === 'dmy' ? iso(year(m[3]), +m[2], +m[1]) : iso(year(m[3]), +m[1], +m[2]);
    if ((m = s.match(/^(?:[a-z]+,?\s+)?(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3,})\.?,?[\s-]+(\d{4})/i)) && mon(m[2])) return iso(+m[3], mon(m[2]), +m[1]);
    if ((m = s.match(/^(?:[a-z]+,?\s+)?([a-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/i)) && mon(m[1])) return iso(+m[3], mon(m[1]), +m[2]);
    return null;
  }
  // Slash dates: if any first part is over 12 the file is day-first; if any second part is, month-first; else month-first.
  function slashOrder(vals) {
    let d = 0, m = 0;
    vals.forEach(v => { const x = String(v || '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/); if (!x) return; if (+x[1] > 12) d++; if (+x[2] > 12) m++; });
    return d > m ? 'dmy' : 'mdy';
  }
  function num(v, dec) {
    let s = String(v == null ? '' : v).trim(); if (!s) return null;
    s = dec ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,(?=\d{3}\b)/g, '');
    s = s.replace(/[^\d.+-]/g, ''); const n = parseFloat(s); return isFinite(n) ? n : null;
  }
  // h:mm:ss, mm:ss, "1h 5m", "40s", or plain seconds
  function secs(v) {
    const s = String(v == null ? '' : v).trim(); if (!s) return 0;
    if (/^\d+(\.\d+)?$/.test(s)) return +s;
    if (/^\d+(:\d{1,2}){1,2}$/.test(s)) return s.split(':').reduce((a, x) => a * 60 + +x, 0);
    let t = 0, m; const re = /(\d+(?:\.\d+)?)\s*(h|m|s)/gi; while ((m = re.exec(s))) t += +m[1] * ({ h: 3600, m: 60, s: 1 })[m[2].toLowerCase()]; return t;
  }
  function hash(s) { let a = 0x811c9dc5, b = 0x1000193; for (let i = 0; i < s.length; i++) { a ^= s.charCodeAt(i); a = Math.imul(a, 16777619) >>> 0; b = Math.imul(b ^ s.charCodeAt(i), 2246822519) >>> 0; } return a.toString(36) + b.toString(36); }

  // ---------- CSV ----------
  function sniff(text) {
    const first = (text.split(/\r?\n/).find(l => l.trim()) || '');
    const c = { ',': 0, ';': 0, '\t': 0 }; let q = false;
    for (const ch of first) { if (ch === '"') q = !q; else if (!q && ch in c) c[ch]++; }
    return c['\t'] > c[','] && c['\t'] > c[';'] ? '\t' : c[';'] > c[','] ? ';' : ',';
  }
  function csv(text, delim) {
    const rows = []; let row = [], cur = '', q = false; const D = delim || ',';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === D) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => String(c).trim() !== ''));
  }
  const key = hd => String(hd || '').trim().toLowerCase();
  function objs(rows) { const H = rows[0].map(c => String(c).trim()); return { H, list: rows.slice(1).map(r => { const o = {}; H.forEach((k, i) => { o[k] = r[i] == null ? '' : String(r[i]).trim(); }); return o; }) }; }
  const col = (H, ...tests) => { for (const t of tests) { const hit = H.find(hd => typeof t === 'string' ? key(hd) === t : t.test(key(hd))); if (hit) return hit; } return null; };
  const unitOf = s => /(^|[^a-z])kgs?\b|\(kg/i.test(s) ? 'kg' : /(^|[^a-z])(lbs?|#)(?![a-z])|\(lb|pounds?/i.test(s) ? 'lb' : null;

  // ---------- one session builder for every format ----------
  // add(sessionKey, {date, title}, name, set) collects sets in file order. set: {r, w, sec, warm, l (final load text), note, ss (superset id)}
  function collector() {
    const S = new Map();
    const add = (k, meta, name, set) => {
      if (!meta.date || !name) return false;
      let s = S.get(k); if (!s) { s = { key: k, date: meta.date, title: meta.title || '', notes: meta.notes || '', items: [] }; S.set(k, s); }
      const last = s.items[s.items.length - 1];
      // same exercise as the row before, or the same exercise in the same superset (rows alternate between its exercises)
      let it = last && last.q === name && (last.ss || '') === (set.ss || '') ? last : set.ss ? s.items.find(i => i.q === name && i.ss === set.ss) : null;
      if (!it) { it = { q: name, ss: set.ss || '', sets: [], warm: [], note: '' }; s.items.push(it); }
      if (set.note && !it.note.includes(set.note)) it.note = [it.note, set.note].filter(Boolean).join(' · ').slice(0, 200);
      (set.warm ? it.warm : it.sets).push({ r: set.r, w: set.w, sec: set.sec ? 1 : 0, ...(set.wUnit ? { wUnit: set.wUnit } : {}), ...(set.l != null ? { l: set.l } : {}) });
      return true;
    };
    // blocks: warm-up sets first in their own block, then one block per item, items sharing a superset id together.
    const done = () => [...S.values()].map(s => {
      const blocks = []; const warm = s.items.filter(i => i.warm.length).map(i => ({ q: i.q, sets: i.warm, note: '' }));
      if (warm.length) blocks.push({ label: 'Warm-up', items: warm });
      const bySS = new Map();
      s.items.filter(i => i.sets.length).forEach(i => { const it = { q: i.q, sets: i.sets, note: i.note }; if (i.ss && bySS.has(i.ss)) { bySS.get(i.ss).items.push(it); return; } const b = { label: '', items: [it] }; if (i.ss) bySS.set(i.ss, b); blocks.push(b); });
      return { key: s.key, date: s.date, title: s.title, notes: s.notes, blocks };
    }).filter(s => s.blocks.length).sort((a, b) => a.date.localeCompare(b.date));
    return { add, done };
  }
  // A set worth keeping: reps, or a hold in seconds. Rows with only distance (cardio) or nothing are left out.
  const setFrom = (reps, w, sec) => (reps > 0 ? { r: Math.round(reps * 2) / 2, w: w > 0 ? w : 0 } : sec > 0 ? { r: Math.round(sec), w: w > 0 ? w : 0, sec: 1 } : null);

  // ---------- formats ----------
  const F = {};
  // Hevy: title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,weight_lbs|weight_kg,reps,distance_*,duration_seconds,rpe
  F.hevy = {
    label: 'Hevy', test: H => !!col(H, 'exercise_title') && !!col(H, 'start_time'),
    read(H, list, dec) {
      const wl = col(H, 'weight_lbs'), wk = col(H, 'weight_kg');
      const unit = wl && !wk ? 'lb' : wk && !wl ? 'kg' : wl ? 'lb' : null;
      const C = collector(); let skipped = 0;
      list.forEach(o => {
        const w = wl && wk ? (num(o[wl], dec) || (num(o[wk], dec) || 0) * 2.20462) : num(o[wl || wk], dec) || 0;
        const dist = num(o[col(H, /^distance/)], dec) > 0;
        const st = setFrom(num(o.reps, dec), w, dist ? 0 : num(o.duration_seconds, dec));
        if (!st) { skipped++; return; }
        const type = key(o.set_type);
        st.warm = type === 'warmup' || type === 'warm_up'; st.ss = o.superset_id || ''; st.note = o.exercise_notes || '';
        if (!C.add(o.title + '|' + o.start_time, { date: dateOf(o.start_time), title: o.title, notes: o.description }, o.exercise_title, st)) skipped++;
      });
      return { unit, sessions: C.done(), skipped };
    }
  };
  // Strong, older: Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE (no unit in the file)
  // Strong, newer: Workout #;Date;Workout Name;Duration (sec);Exercise Name;Set Order;Weight (kg);Reps;RPE;Distance (meters);Seconds;Notes;Workout Notes
  // Set Order is the set number, or W / D / F for warm-up, drop and failure sets; "Rest Timer" rows are not sets.
  F.strong = {
    label: 'Strong', test: H => !!col(H, 'exercise name') && !!col(H, 'set order'),
    read(H, list, dec) {
      const wc = col(H, /^weight\b/), dc = col(H, 'date'), nc = col(H, 'workout name'), wn = col(H, 'workout #'), ex = col(H, 'exercise name'), so = col(H, 'set order');
      const unit = unitOf(wc || ''); const C = collector(); let skipped = 0;
      list.forEach(o => {
        const order = key(o[so]); if (order && !/^(\d+|w|d|f)$/.test(order)) { skipped++; return; }
        const st = setFrom(num(o[col(H, 'reps')], dec), num(o[wc], dec), num(o[col(H, /^distance/)], dec) > 0 ? 0 : secs(o[col(H, 'seconds')]));
        if (!st) { skipped++; return; }
        st.warm = order === 'w'; st.note = o[col(H, 'notes')] || '';
        if (!C.add((wn ? o[wn] : '') + '|' + o[dc] + '|' + o[nc], { date: dateOf(o[dc]), title: o[nc], notes: o[col(H, 'workout notes')] }, o[ex], st)) skipped++;
      });
      return { unit, sessions: C.done(), skipped };
    }
  };
  // FitNotes Android: Date,Exercise,Category,Weight (kgs)|Weight (lbs),Reps,Distance,Distance Unit,Time[,Comment]
  //   newer Android: Date,Exercise,Category,Weight,Weight Unit,Reps,...   iOS: Weight (kg)|Weight (lbs), Notes, Kind
  F.fitnotes = {
    label: 'FitNotes', test: H => !!col(H, 'exercise') && !!col(H, 'category') && !!col(H, /^weight/) && !!col(H, 'reps'),
    read(H, list, dec) {
      const wc = col(H, /^weight(\s*\(|$)/), uc = col(H, 'weight unit'); const fixed = unitOf(wc || '');
      const units = new Set(); const C = collector(); let skipped = 0;
      list.forEach(o => {
        const u = uc ? unitOf(o[uc]) : fixed; if (u) units.add(u);
        const st = setFrom(num(o[col(H, 'reps')], dec), num(o[wc], dec), /cardio/i.test(o[col(H, 'category')] || '') || num(o[col(H, 'distance')], dec) > 0 ? 0 : secs(o[col(H, 'time')]));
        if (!st) { skipped++; return; }
        if (uc && u) st.wUnit = u;
        st.note = o[col(H, 'comment', 'notes')] || '';
        if (!C.add(o[col(H, 'date')], { date: dateOf(o[col(H, 'date')]) }, o[col(H, 'exercise')], st)) skipped++;
      });
      return { unit: fixed || (units.size === 1 ? [...units][0] : units.size ? 'lb' : null), sessions: C.done(), skipped, mixed: units.size > 1 };
    }
  };
  // StrongLifts: Date (yyyy/mm/dd),Workout,Workout Name,...,Exercise,...,Set 1 (Reps),Set 1 (KG|LB),... (0 reps = unused slot)
  F.stronglifts = {
    label: 'StrongLifts', test: H => H.some(hd => /^set \d+ \(reps\)$/i.test(hd.trim())) && !!col(H, 'exercise'),
    read(H, list, dec) {
      const dc = col(H, /^date/), nc = col(H, 'workout name', 'workout'); const n = H.filter(hd => /^set \d+ \(reps\)$/i.test(hd.trim())).length;
      const wcol = i => col(H, new RegExp('^set ' + i + ' \\((kg|lb|lbs)\\)$')); const unit = unitOf(wcol(1) || '');
      const C = collector(); let skipped = 0;
      list.forEach(o => {
        for (let i = 1; i <= n; i++) { const st = setFrom(num(o[col(H, 'set ' + i + ' (reps)')], dec), num(o[wcol(i)], dec), 0); if (st) C.add(o[dc] + '|' + o[nc], { date: dateOf(o[dc]), title: o[nc] }, o[col(H, 'exercise')], st); }
      });
      return { unit, sessions: C.done(), skipped };
    }
  };
  // Any other table: a date, an exercise, and reps or weight. One row per set, or one row per exercise with Sets,
  // or lists in one cell ("8,8,7"). Griffin's own template is this format.
  const G = {
    date: [/^(date|day|workout date|session date|start[ _]?time|datetime|timestamp|logged at|performed at)\b/, /date/],
    ex: ['exercise', 'exercise name', 'exercise_name', 'exercise title', 'exercise_title', 'lift', 'movement', 'ename', 'name', /exercise/],
    reps: [/^reps?\b/, /^repetitions/, /\breps?\b/],
    w: [/^(weight|load|kg|kgs|lb|lbs)\b/, /weight/],
    unit: ['unit', 'units', 'weight unit', 'weight_unit'],
    sets: ['sets', 'set count', '# sets', 'num sets'],
    title: ['workout', 'workout name', 'workout_name', 'title', 'session', 'routine', 'program day', 'day name'],
    note: ['notes', 'note', 'comment', 'comments', 'exercise notes'],
    sec: ['seconds', 'duration (sec)', 'duration_seconds', 'time (s)', 'hold'],
    type: ['set type', 'set_type', 'type', 'warmup', 'warm-up', 'warm up']
  };
  F.generic = {
    label: 'CSV', test: H => !!col(H, ...G.date) && !!col(H, ...G.ex) && !!(col(H, ...G.reps) || col(H, ...G.w)),
    read(H, list, dec) {
      const c = Object.fromEntries(Object.entries(G).map(([k, t]) => [k, col(H, ...t)]));
      const order = slashOrder(list.map(o => o[c.date])); const fixed = unitOf(c.w || '');
      const units = new Set(); let tagged = 0; const C = collector(); let skipped = 0;
      const many = v => String(v == null ? '' : v).split(/[,;/|]\s*|\s+(?=\d)/).map(x => num(x, dec)).filter(x => x != null);
      list.forEach((o, i) => {
        const date = dateOf(o[c.date], order); const u = c.unit ? unitOf(o[c.unit]) : fixed || unitOf(o[c.w] || ''); if (u) { units.add(u); tagged++; }
        const R = c.reps ? (dec ? [num(o[c.reps], dec)].filter(x => x != null) : many(o[c.reps])) : []; const W = c.w ? (dec ? [num(o[c.w], dec)].filter(x => x != null) : many(o[c.w])) : [];
        const n = c.sets ? Math.max(1, Math.min(20, Math.round(num(o[c.sets]) || 1))) : 1;
        const warm = c.type ? /warm/i.test(o[c.type]) || (/^(1|yes|true|y)$/i.test(o[c.type]) && /warm/.test(key(c.type))) : false;
        const per = R.length > 1 ? R : Array(R.length === 1 ? n : 0).fill(R[0]);
        const sec = c.sec ? secs(o[c.sec]) : 0;
        const add = (r, w) => { const st = setFrom(r, w, r > 0 ? 0 : sec); if (!st) return false; st.warm = warm; st.note = c.note ? o[c.note] : ''; if (u) st.wUnit = u; return C.add(date + '|' + (c.title ? o[c.title] : ''), { date, title: c.title ? o[c.title] : '' }, o[c.ex], st); };
        let ok = false;
        if (per.length) per.forEach((r, j) => { ok = add(r, W.length > 1 ? W[j] : W[0]) || ok; });
        else if (sec) ok = add(0, W[0]);
        if (!ok) skipped++;
      });
      return { unit: fixed || (units.size === 1 && tagged === list.length ? [...units][0] : null), sessions: C.done(), skipped, mixed: units.size > 1 };
    }
  };
  // JEFIT: one text file of sections ("### EXERCISE LOGS ###"), each a header row then rows, ended by a line of #.
  // EXERCISE LOGS: belongsession, ename, mydate, logs ("40x8,40x8,40x5", weight x reps); WORKOUT SESSIONS: _id, starttime (unix s).
  // The weight unit is in the SETTING section (mass), else asked on the review screen.
  function jefitSections(text) {
    const out = {}; let name = null, rows = [];
    const flush = () => { if (name) out[name] = (out[name] || []).concat(rows); rows = []; };
    text.split(/\r?\n/).forEach(line => {
      const m = line.match(/^#{3}\s*([A-Z][A-Z _]+?)\s*#+\s*$/); if (m) { flush(); name = m[1].trim().toUpperCase(); return; }
      if (/^#+\s*$/.test(line)) { flush(); name = null; return; }
      if (name) rows.push(line);
    });
    flush();
    // within a section, blocks are separated by blank lines and each starts with its own header row
    const tables = {};
    Object.entries(out).forEach(([k, lines]) => { tables[k] = []; lines.join('\n').split(/\n\s*\n/).forEach(b => { const r = csv(b.trim(), ','); if (r.length > 1) tables[k].push(objs(r)); }); });
    return tables;
  }
  F.jefit = {
    label: 'JEFIT', sniff: text => /^#{3}\s*EXERCISE LOGS/m.test(text),
    readText(text) {
      const T = jefitSections(text);
      const find = (sec, col0) => ((T[sec] || []).find(t => t.H.some(hd => key(hd) === col0)) || { list: [] }).list;
      const sess = new Map(find('WORKOUT SESSIONS', '_id').map(o => [o._id, o]));
      let unit = null; (T.SETTING || T.SETTINGS || []).forEach(t => t.list.forEach(o => { const m = Object.entries(o).find(([k]) => key(k) === 'mass'); if (m) unit = unitOf(m[1]) || unit; }));
      const C = collector(); let skipped = 0;
      find('EXERCISE LOGS', 'logs').forEach(o => {
        const s = sess.get(o.belongsession) || {}; const st0 = +(s.starttime || s.starttimie || 0);
        const date = st0 > 1e8 ? localIso(st0 * 1000) : dateOf(o.mydate || s.mydate);
        const sets = String(o.logs || '').split(',').map(t => t.trim().match(/^(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)/i)).filter(Boolean);
        if (!sets.length) { skipped++; return; }
        sets.forEach(m => { const st = setFrom(+m[2], +m[1], 0); if (st) C.add('j' + (o.belongsession || date), { date }, o.ename || o.exercisename, st); });
      });
      return { unit, sessions: C.done(), skipped };
    }
  };
  // Free text in the Lift > Log format (dates, then one exercise per line or name rows + set rows): uses that parser.
  F.text = {
    label: 'Notes',
    readText(text) {
      const LP = window.RFLiftPlan; if (!LP || !LP.parseRunning) return { unit: 'lb', sessions: [], skipped: 0 };
      const today = window.RF && window.RF.today ? window.RF.today() : new Date().toISOString().slice(0, 10);
      const S = LP.parseRunning(text, today);
      return { unit: 'lb', sessions: S.map((s, i) => ({ key: 't' + s.date + '|' + i, date: s.date, title: '', notes: '', blocks: s.blocks.map(b => ({ label: b.label || '', items: b.items.filter(it => it.sets && it.sets.length).map(it => ({ q: it.q, sets: it.sets.map(z => ({ r: z.r, w: 0, sec: z.sec ? 1 : 0, l: z.l || it.load || '' })), note: it.note || '' })) })).filter(b => b.items.length) })).filter(s => s.blocks.length), skipped: 0 };
    }
  };

  // read(text, fileName) -> { fmt, label, unit (null when the file doesn't say), sessions, skipped, mixed }
  function read(text, name) {
    text = String(text || '').replace(/^﻿/, '');
    if (F.jefit.sniff(text)) return { fmt: 'jefit', label: F.jefit.label, ...F.jefit.readText(text) };
    if (!/\.(txt|md)$/i.test(name || '')) {
      const delim = sniff(text); const rows = csv(text, delim);
      if (rows.length > 1) {
        const { H, list } = objs(rows); const dec = delim === ';' && list.slice(0, 50).some(o => Object.values(o).some(v => /^\d+,\d+$/.test(v)));
        for (const k of ['hevy', 'strong', 'stronglifts', 'fitnotes', 'generic']) if (F[k].test(H)) return { fmt: k, label: F[k].label, ...F[k].read(H, list, dec) };
      }
      if (/\.(csv|tsv)$/i.test(name || '')) return { fmt: 'unknown', label: 'CSV', unit: null, sessions: [], skipped: 0, header: rows[0] || [] };
    }
    return { fmt: 'text', label: F.text.label, ...F.text.readText(text) };
  }
  const TEMPLATE = 'date,workout,exercise,set,weight,unit,reps,seconds,warmup,notes\n' +
    '2026-11-03,Upper A,Bench press,1,95,lb,8,,yes,\n2026-11-03,Upper A,Bench press,2,155,lb,6,,,\n2026-11-03,Upper A,Bench press,3,155,lb,5,,,\n' +
    '2026-11-03,Upper A,Weighted pull-up,1,25,lb,6,,,added weight\n2026-11-03,Upper A,Plank,1,,,,60,,\n2026-11-05,Legs,Goblet squat,1,24,kg,10,,,\n';

  const api = { read, dateOf, csv, sniff, secs, hash, TEMPLATE };
  window.GriffinLiftImport = api;
  if (!window.RF || !window.RF.h || typeof document === 'undefined') return;

  // ---------- review and save ----------
  const { h, fmtD, toast } = window.RF;
  const LP = () => window.RFLiftPlan; const I = () => window.RFLiftPlan._;
  const MAPKEY = 'liftImportMap';
  const norm = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const kgToLb = w => Math.round(w * 2.20462 * 2) / 2;
  function choose(files) {
    const inp = h('input', { type: 'file', accept: '.csv,.tsv,.txt,.md', hidden: true });
    inp.addEventListener('change', async () => { const f = inp.files[0]; if (!f) return; try { review(read(await f.text(), f.name), f.name); } catch (e) { console.error('lift import', e); toast('Could not read that file.'); } });
    document.body.appendChild(inp); inp.click(); setTimeout(() => inp.remove(), 60000);
  }
  function review(R, fileName) {
    const gm = document.getElementById('gf-modal'); if (gm) gm.hidden = true; // opened from Settings: the review takes its place
    const X = I(); X.syncUserLib(); const sh = X.sheet(); sh.replaceChildren(); sh.classList.add('lb-wide');
    const close = () => { X.close(); };
    if (!R.sessions.length) {
      sh.append(h('div', { class: 'cal-sh-head' }, h('h3', { text: 'Import lift history' })),
        h('p', { class: 'rf-note', text: R.fmt === 'unknown' ? 'Griffin couldn\'t find a date column, an exercise column and a reps or weight column in that file. Its columns are: ' + (R.header || []).join(', ') + '. Rename them to match the template (Settings > Import and export), or paste the sets into Lift > Log.' : 'No sets found in that file.' }),
        h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: close })));
      X.modal().hidden = false; return;
    }
    const saved = (GriffinStore.settings()[MAPKEY]) || {};
    // unique names with set counts; match each once
    const names = new Map();
    R.sessions.forEach(s => s.blocks.forEach(b => b.items.forEach(it => { const k = norm(it.q); const n = names.get(k) || { q: it.q, sets: 0, days: new Set() }; n.sets += it.sets.length; n.days.add(s.date); names.set(k, n); })));
    names.forEach((n, k) => {
      const remembered = saved[k] && X.EX.has(saved[k]) ? saved[k] : null;
      const m = remembered ? { x: X.ex(remembered), sure: true } : X.matchName(n.q);
      n.ex = m.x ? m.x.id : null; n.sure = !!m.sure; n.on = true; n.was = remembered ? 'saved' : m.x ? (m.sure ? 'match' : 'check') : 'none';
    });
    const facts = X.facts(); const logged = new Set(facts.filter(f => f.src === 'logged').map(f => f.date)); const legacy = new Set(facts.filter(f => f.src !== 'logged').map(f => f.date));
    const ownIds = new Set(R.sessions.map(s => docId(R, s)));
    const P = dash.data('plan'); const plan = (P && P.data) || [];
    const clash = new Set(plan.filter(p => p.kind === 'lift' && +p.lift_done && !ownIds.has(p.id)).map(p => p.date));
    const st = { unit: R.unit || 'lb', skipDup: true };
    const dates = R.sessions.map(s => s.date); const from = dates[0], to = dates[dates.length - 1];
    const totalSets = R.sessions.reduce((a, s) => a + s.blocks.reduce((x, b) => x + b.items.reduce((y, i) => y + i.sets.length, 0), 0), 0);
    const unitSel = h('select', { 'aria-label': 'Weight unit in this file', onchange: e => { st.unit = e.target.value; } }, h('option', { value: 'lb', text: 'lb', selected: st.unit === 'lb' }), h('option', { value: 'kg', text: 'kg', selected: st.unit === 'kg' }));
    const dupBox = h('input', { type: 'checkbox', checked: true, onchange: e => { st.skipDup = e.target.checked; sum(); } });
    const tbody = h('tbody'); const msg = h('p', { class: 'rf-note' }); const go = h('button', { class: 'tb-btn primary', type: 'button', text: 'Import' });
    const nDup = R.sessions.filter(s => clash.has(s.date)).length;
    sh.append(h('div', { class: 'cal-sh-head' }, h('h3', { text: 'Import lift history' }), h('span', { class: 'rf-note', text: R.label + (fileName ? ' · ' + fileName : '') })),
      h('p', { class: 'rf-note', text: R.sessions.length + ' workout' + (R.sessions.length === 1 ? '' : 's') + ', ' + totalSets.toLocaleString() + ' sets, ' + fmtD(from, '%-d %b %Y') + (to !== from ? ' to ' + fmtD(to, '%-d %b %Y') : '') + '.' + (R.skipped ? ' ' + R.skipped.toLocaleString() + (R.skipped === 1 ? ' row has' : ' rows have') + ' no reps or hold time (cardio, empty or timer rows) and ' + (R.skipped === 1 ? 'is' : 'are') + ' left out.' : '') }),
      h('div', { class: 'li-opts' },
        R.fmt === 'text' ? null : h('label', { class: 'li-row' }, 'Weights in this file are in ', unitSel, R.unit ? ' (from the file)' : ' (the file doesn\'t say; check this)'),
        R.mixed ? h('p', { class: 'rf-note cal-warn', text: 'This file mixes kg and lb rows; each row keeps its own unit.' }) : null,
        nDup ? h('label', { class: 'li-row' }, dupBox, ' Skip ' + nDup + (nDup === 1 ? ' day that already has' : ' days that already have') + ' a lift logged in Griffin') : null,
        legacy.size && R.sessions.some(s => legacy.has(s.date)) ? h('p', { class: 'rf-note', text: 'Days covered by your older lifting-log CSV use the imported sets instead.' }) : null),
      h('p', { class: 'rf-note', text: 'Check how each exercise name matched. Amber rows are a best guess; red rows need a pick. Untick a row to leave that exercise out. Nothing is saved until you import.' }),
      h('div', { class: 'lr-tw' }, h('table', { class: 'lr-t li-t' }, h('thead', null, h('tr', null, h('th', { text: '' }), h('th', { text: 'In your file' }), h('th', { class: 'num', text: 'Sets' }), h('th', { text: 'Griffin exercise' }))), tbody)),
      msg, h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: close }), go));
    const order = { none: 0, check: 1, match: 2, saved: 3 };
    function rows() {
      const list = [...names.entries()].sort((a, b) => order[a[1].was] - order[b[1].was] || b[1].sets - a[1].sets);
      tbody.replaceChildren(...list.map(([k, n]) => {
        const cls = !n.on ? 'off' : !n.ex ? 'bad' : n.sure ? '' : 'warn';
        const pick = h('button', { class: 'tb-btn li-pick', type: 'button', text: n.ex ? X.ex(n.ex).name : 'Pick an exercise', onclick: () => { const holder = { ex: n.ex }; X.picker(holder, () => { n.ex = holder.ex; n.sure = true; n.was = 'match'; n.picked = true; rows(); sum(); }, n.q); } });
        return h('tr', { class: cls }, h('td', null, h('input', { type: 'checkbox', checked: n.on, 'aria-label': 'Import ' + n.q, onchange: e => { n.on = e.target.checked; rows(); sum(); } })),
          h('td', null, h('b', { text: n.q }), h('div', { class: 'lm-sub', text: n.days.size + ' day' + (n.days.size === 1 ? '' : 's') + (n.was === 'saved' ? ' · matched like last time' : n.was === 'check' && n.on ? ' · best guess' : '') })),
          h('td', { class: 'num', text: n.sets.toLocaleString() }), h('td', null, pick));
      }));
    }
    function chosen() { return R.sessions.filter(s => !(st.skipDup && clash.has(s.date))).map(s => ({ ...s, blocks: s.blocks.map(b => ({ ...b, items: b.items.filter(it => { const n = names.get(norm(it.q)); return n && n.on && n.ex; }) })).filter(b => b.items.length) })).filter(s => s.blocks.length); }
    function sum() {
      const need = [...names.values()].filter(n => n.on && !n.ex).length; const S = chosen();
      go.disabled = !!need || !S.length; go.textContent = 'Import ' + S.length + ' workout' + (S.length === 1 ? '' : 's');
      msg.textContent = need ? need + ' exercise name' + (need === 1 ? '' : 's') + ' still need a pick (or untick them).' : '';
    }
    go.onclick = async () => {
      go.disabled = true; const S = chosen(); msg.textContent = 'Saving 0 of ' + S.length + '…';
      try {
        const n = await save(R, S, names, st.unit, (k) => { msg.textContent = 'Saving ' + k + ' of ' + S.length + '…'; });
        const map = { ...saved }; names.forEach((x, k) => { if (x.on && x.ex) map[k] = x.ex; }); const keep = Object.fromEntries(Object.entries(map).slice(-800));
        GriffinStore.saveSettings({ [MAPKEY]: keep });
        close(); toast('Imported ' + n + ' workout' + (n === 1 ? '' : 's') + '. They\'re on the calendar and in Progress and Muscles.');
      } catch (e) { console.error('lift import save', e); msg.textContent = 'Not everything was saved (' + (e.saved || 0) + ' of ' + S.length + '). Import the file again to finish; workouts already saved are updated, not copied.'; go.disabled = false; }
    };
    rows(); sum(); X.modal().hidden = false;
  }
  const docId = (R, s) => 'i' + R.fmt.slice(0, 2) + hash(R.fmt + '|' + s.key + '|' + s.date);
  function loadFor(id, set, unit, name) {
    if (set.l != null) return set.l; // free text: already a Griffin load ("+12 lb", "BW", "1.5 pood")
    const w = set.w > 0 ? ((set.wUnit || unit) === 'kg' ? kgToLb(set.w) : Math.round(set.w * 2) / 2) : 0;
    if (/assist/i.test(name || '') || /assist/.test(id)) return ''; // assistance weight, not load: kept in the note
    return LP().toLoad(id, w);
  }
  async function save(R, S, names, unit, prog) {
    const X = I(); const c = await dash.ctx(); if (!c) throw new Error('signed out');
    const P = dash.data('plan'); const plan = (P && P.data) || []; const base = 'data/users/' + c.uid + '/plan/workouts/';
    const docs = S.map(s => {
      const blocks = s.blocks.map(b => ({ label: b.label || '', items: b.items.map(it => {
        const id = names.get(norm(it.q)).ex; const log = it.sets.map(z => ({ r: z.r, l: loadFor(id, z, unit, it.q) }));
        const asst = /assist/i.test(it.q) && it.sets.some(z => z.w > 0) ? 'assisted ' + it.sets.map(z => z.w).filter(Boolean).join('/') + ' ' + unit : '';
        const note = [it.note, it.sets.some(z => z.sec) ? 'seconds' : '', asst].filter(Boolean).join(' · ');
        return { ex: id, sets: log.length, reps: String(log[0].r), load: log.map(z => z.l).find(Boolean) || '', note, log };
      }) }));
      const L = { v: 1, blocks }; const m = LP().muscleSets(blocks.flatMap(b => b.items));
      const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => X.MNAME[k]);
      const id = docId(R, s); const same = plan.filter(p => p.date === s.date && p.id !== id).length;
      return [id, { date: s.date, kind: 'lift', title: (s.title || '').slice(0, 80) || top.join(' + ') || 'Lift', notes: (s.notes || '').slice(0, 500), steps: '[]', planned_mi: 0, planned_min: X.estMin(L), planned_pts: 0, order: same, lift: JSON.stringify(L), lift_done: 1, src: 'import:' + R.fmt }];
    });
    let done = 0;
    try {
      if (GriffinStore.cloud) { for (let i = 0; i < docs.length; i += 400) { const b = c.db.batch(); docs.slice(i, i + 400).forEach(([id, d]) => b.set(c.db.doc(base + id), d)); await b.commit(); done = Math.min(docs.length, i + 400); prog(done); } }
      else { await GriffinStore.importPlan(Object.fromEntries(docs.map(([id, d]) => [base + id, d]))); done = docs.length; }
    } catch (e) { e.saved = done; throw e; }
    return docs.length;
  }
  api.choose = choose; api.review = review;
})();
