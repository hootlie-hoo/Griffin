// Nutrition history import: MacroFactor exports (.xlsx) and Cronometer exports (daily summary and weight .csv).
// Everything is read on the device. Returns { days: {date: {...}}, foods: [...], prefs: {...}, notes: [...] }.
(function (root) {
  // ---------- tiny .xlsx reader (zip + sheet XML), no libraries ----------
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(buf);
  }
  async function unzip(ab) {
    const u = new Uint8Array(ab), v = new DataView(ab); let e = -1;
    for (let i = u.length - 22; i >= Math.max(0, u.length - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('Not a zip / xlsx file');
    const n = v.getUint16(e + 10, true); let p = v.getUint32(e + 16, true); const files = {}; const td = new TextDecoder();
    for (let k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const meth = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const name = td.decode(u.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      const ds = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      files[name] = { meth, data: u.subarray(ds, ds + csize) };
    }
    return { read: async name => { const f = files[name]; if (!f) return null; const b = f.meth === 8 ? await inflate(f.data) : f.data; return td.decode(b); }, names: Object.keys(files) };
  }
  const ent = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
  const colIx = ref => { const m = /^([A-Z]+)/.exec(ref || ''); let n = 0; if (m) for (const ch of m[1]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  async function readXlsx(ab) {
    const z = await unzip(ab);
    const ssx = await z.read('xl/sharedStrings.xml'); const ss = [];
    if (ssx) { const re = /<si>([\s\S]*?)<\/si>/g; let m; while ((m = re.exec(ssx))) { let t = ''; const tr = /<t[^>]*>([\s\S]*?)<\/t>/g; let q; while ((q = tr.exec(m[1]))) t += q[1]; ss.push(ent(t)); } }
    const wb = await z.read('xl/workbook.xml') || ''; const rels = await z.read('xl/_rels/workbook.xml.rels') || '';
    const target = {}; rels.replace(/<Relationship [^>]*?Id="([^"]+)"[^>]*?Target="([^"]+)"[^>]*>/g, (_, id, t) => { target[id] = t.replace(/^\/?xl\//, '').replace(/^\//, ''); });
    rels.replace(/<Relationship [^>]*?Target="([^"]+)"[^>]*?Id="([^"]+)"[^>]*>/g, (_, t, id) => { if (!target[id]) target[id] = t.replace(/^\/?xl\//, ''); });
    const sheets = {}; const list = []; wb.replace(/<sheet [^>]*?name="([^"]+)"[^>]*?r:id="([^"]+)"[^>]*>/g, (_, nm, id) => { list.push([ent(nm), target[id]]); });
    for (const [nm, t] of list) {
      const x = await z.read('xl/' + t); if (!x) continue; const rows = [];
      const rr = /<row[^>]*>([\s\S]*?)<\/row>/g; let m;
      while ((m = rr.exec(x))) {
        const row = []; const cr = /<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g; let c;
        while ((c = cr.exec(m[1]))) {
          const at = c[1]; const ref = (/r="([A-Z]+\d+)"/.exec(at) || [])[1]; const ty = (/t="([^"]+)"/.exec(at) || [])[1]; const body = c[2] || '';
          const vv = (/<v>([\s\S]*?)<\/v>/.exec(body) || [])[1]; let val = null;
          if (ty === 's') val = ss[+vv]; else if (ty === 'inlineStr') val = ent(((/<t[^>]*>([\s\S]*?)<\/t>/.exec(body)) || [])[1] || ''); else if (ty === 'str') val = vv != null ? ent(vv) : null; else if (ty === 'b') val = vv === '1'; else if (vv != null) val = +vv;
          row[ref ? colIx(ref) : row.length] = val;
        }
        rows.push(row);
      }
      sheets[nm] = rows;
    }
    return sheets;
  }
  // header row -> objects
  const objs = rows => { if (!rows || rows.length < 2) return []; const H = rows[0].map(h => String(h == null ? '' : h).trim()); return rows.slice(1).filter(r => r && r.some(v => v != null && v !== '')).filter(r => String(r[0]) !== H[0]).map(r => { const o = {}; H.forEach((h, i) => { if (h) o[h] = r[i] == null ? null : r[i]; }); return o; }); };
  // dates: Excel serials, YYYY-MM-DD, or day-first D/M/YYYY (MacroFactor)
  function dateOf(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return new Date(Math.round((v - 25569) * 864e5)).toISOString().slice(0, 10);
    const s = String(v).trim(); let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[1] + '-' + m[2] + '-' + m[3];
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return m[3] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
    return null;
  }
  const n = v => (v == null || v === '' || !isFinite(+String(v).replace(/,/g, ''))) ? null : +String(v).replace(/,/g, '');
  const r1 = v => Math.round(v * 10) / 10;
  const pick = (o, ...ks) => { for (const k of ks) if (o[k] != null && o[k] !== '') return o[k]; return null; };

  // ---------- CSV ----------
  function csv(text) {
    const rows = []; let row = [], cur = '', q = false; text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    return rows.filter(r => r.some(c => c !== ''));
  }

  // ---------- merging ----------
  function bag() { return { days: {}, foods: [], prefs: {}, notes: [] }; }
  const day = (B, d) => (B.days[d] = B.days[d] || { date: d });
  const food = (name, servLabel, g, per) => {
    const label = servLabel || 'serving'; const grams = +g > 0 ? +g : 0;
    const base = grams || 100; const f = 100 / base; // per 100 g; for foods with no weight, 1 serving counts as 100 g
    return { name: String(name).trim(), per100: { kcal: r1(per.kcal * f), p: r1((per.p || 0) * f), c: r1((per.c || 0) * f), f: r1((per.f || 0) * f), fib: r1((per.fib || 0) * f) }, servings: [{ label, g: base }], src: 'import' };
  };

  function fromMacroFactor(S, B) {
    const got = [];
    const cm = objs(S['Calories & Macros']); const micro = new Map(objs(S['Micronutrients']).map(o => [dateOf(o.Date), o]));
    cm.forEach(o => { const d = dateOf(o.Date); const k = n(o['Calories (kcal)']); if (!d || !k) return; const mi = micro.get(d) || {}; day(B, d).intake = { kcal: k, p: n(o['Protein (g)']) || 0, c: n(o['Carbs (g)']) || 0, f: n(o['Fat (g)']) || 0, fib: n(mi['Fiber (g)']) || 0, src: 'macrofactor' }; });
    if (cm.length) got.push(cm.length + ' days of calories and macros');
    const qe = objs(S['Quick Export']);
    qe.forEach(o => { const d = dateOf(o.Date); if (!d) return; const x = day(B, d); const k = n(o['Calories (kcal)']); if (k && !x.intake) x.intake = { kcal: k, p: n(o['Protein (g)']) || 0, c: n(o['Carbs (g)']) || 0, f: n(o['Fat (g)']) || 0, fib: n(o['Fiber (g)']) || 0, src: 'macrofactor' }; const w = n(o['Weight (lb)']); if (w) x.weight = w; const e = n(o.Expenditure); if (e) x.mf_exp = e; const t = n(o['Trend Weight (lb)']); if (t) x.mf_trend = t; });
    if (qe.length) got.push(qe.length + ' days from the quick export');
    const sw = objs(S['Scale Weight']); sw.forEach(o => { const d = dateOf(o.Date), w = n(o['Weight (lb)']); if (d && w) day(B, d).weight = w; });
    if (sw.length) got.push(sw.length + ' weigh-ins');
    objs(S['Weight Trend']).forEach(o => { const d = dateOf(o.Date), w = n(o['Trend Weight (lb)']); if (d && w) day(B, d).mf_trend = w; });
    const ex = objs(S['Expenditure']); ex.forEach(o => { const d = dateOf(o.Date), e = n(o.Expenditure); if (d && e) day(B, d).mf_exp = e; });
    if (ex.length) got.push(ex.length + ' days of MacroFactor expenditure');
    objs(S['Partial Logging']).forEach(o => { const d = dateOf(o.Date); if (d && /yes/i.test(o['Partial Logging'] || '')) day(B, d).partial = true; });
    // foods: food log entries, custom foods and recipes become "My foods"
    const seen = new Set();
    const add = f => { const k = f.name.toLowerCase(); if (!f.name || seen.has(k) || !(f.per100.kcal >= 0)) return; seen.add(k); B.foods.push(f); };
    objs(S['Food Log']).forEach(o => { const q = n(o['Serving Qty']) || 1; const g = n(o['Serving Weight (g)']); const k = n(o['Calories (kcal)']); if (k == null || !o['Food Name']) return; add(food(o['Food Name'], o['Serving Size'] === 'g' ? 'g' : o['Serving Size'], o['Serving Size'] === 'g' ? 1 : g, { kcal: k / q, p: (n(o['Protein (g)']) || 0) / q, c: (n(o['Carbs (g)']) || 0) / q, f: (n(o['Fat (g)']) || 0) / q, fib: (n(o['Fiber (g)']) || 0) / q })); });
    objs(S['Custom Foods']).forEach(o => { const k = n(o['Calories (kcal)']); if (k == null) return; const q = n(o['Serving Qty']) || 1; add(food(o['Food Name'], o['Serving Size'] || 'serving', n(o['Serving Weight (g)']), { kcal: k / q, p: (n(o['Protein (g)']) || 0) / q, c: (n(o['Carbs (g)']) || 0) / q, f: (n(o['Fat (g)']) || 0) / q, fib: (n(o['Fiber (g)']) || 0) / q })); });
    objs(S['Recipes']).forEach(o => { const k = n(o['Calories (kcal)']); if (k == null || !o['Recipe Name']) return; const q = n(o['Serving Qty']) || 1; const f = food(o['Recipe Name'], 'serving', 0, { kcal: k / q, p: (n(o['Protein (g)']) || 0) / q, c: (n(o['Carbs (g)']) || 0) / q, f: (n(o['Fat (g)']) || 0) / q, fib: (n(o['Fiber (g)']) || 0) / q }); f.recipe = true; add(f); });
    if (seen.size) got.push(seen.size + ' foods and recipes');
    // profile, goal and program
    const up = objs(S['User Profile'])[0];
    if (up) { const h = n(up['Height (in)']); B.prefs.profile = { sex: up.Sex || 'Male', birth: dateOf(up.Birthday), heightIn: h ? (h > 100 ? r1(h / 2.54) : h) : null, activity: 1.55 }; got.push('your profile'); }
    const wg = objs(S['Weight Goals']).filter(o => o.Goal && o.Goal !== 'Goal');
    const live = wg.filter(o => /progress/i.test(o.Status || '')).pop() || wg.pop();
    if (live) { B.prefs.goal = { kind: /gain/i.test(live.Goal) ? 'gain' : /loss|lose/i.test(live.Goal) ? 'lose' : 'maintain', goalLb: n(live['Goal Weight (lb)']), ratePct: n(live['Goal Rate per Week (%)']) || 0, start: dateOf(live['Start Date']), startLb: n(live['Starting Trend Weight (lb)']) || n(live['Starting Scale Weight (lb)']) }; got.push('your weight goal'); }
    const ps = objs(S['Nutrition Program Settings']);
    if (ps.length) {
      const last = ps.map(o => dateOf(o['Program Update Date'])).filter(Boolean).sort().pop(); const cur = ps.filter(o => dateOf(o['Program Update Date']) === last);
      const wk = {}; cur.forEach(o => { const w = String(o['Program Weekday'] || '').slice(0, 3); wk[w] = { kcal: n(o['Calories (kcal)']), p: n(o['Protein (g)']), f: n(o['Fat (g)']) }; });
      const vals = Object.values(wk).filter(x => x.kcal); if (vals.length) {
        const avg = vals.reduce((a, x) => a + x.kcal, 0) / vals.length; const lb = n(cur[0]['Weight (lb)']) || 0;
        B.prefs.weekday = Object.fromEntries(Object.entries(wk).map(([k, x]) => [k, Math.round(x.kcal / avg * 1000) / 1000]));
        B.prefs.macros = { proteinPerLb: lb ? Math.round(vals[0].p / lb * 100) / 100 : 0.9, fatPct: Math.round(vals.reduce((a, x) => a + x.f * 9 / x.kcal, 0) / vals.length * 1000) / 1000 };
        B.prefs.distrib = vals.some(x => Math.abs(x.kcal - avg) > 20) ? 'custom' : 'flat';
        // per weekday: share of the week and macro split, each adding to 100
        const tot = vals.reduce((a, x) => a + x.kcal, 0) * 7 / vals.length;
        B.prefs.days = Object.fromEntries(Object.entries(wk).filter(([, x]) => x.kcal).map(([k, x]) => { const p = Math.round(x.p * 4 / x.kcal * 100), f = Math.round(x.f * 9 / x.kcal * 100); return [k, { share: Math.round(x.kcal / tot * 10000) / 100, p, f, c: Math.max(0, 100 - p - f) }]; }));
        B.prefs.program = { at: last, exp: n(cur[0]['Expenditure (kcal)']), trend: lb, avg: Math.round(avg), protein: vals[0].p, fatPct: B.prefs.macros.fatPct };
        got.push('your current program (' + Math.round(avg) + ' kcal a day on average)');
      }
    }
    // the targets MacroFactor gave each day: every program update holds until the next one
    if (ps.length) {
      const WDN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      const ups = {}; ps.forEach(o => { const u = dateOf(o['Program Update Date']); const k = n(o['Calories (kcal)']); if (!u || !k) return; (ups[u] = ups[u] || {})[o['Program Weekday']] = { kcal: k, p: n(o['Protein (g)']) || 0, c: n(o['Carbs (g)']) || 0, f: n(o['Fat (g)']) || 0 }; });
      const us = Object.keys(ups).sort(); const last = Object.keys(B.days).sort().pop(); let nT = 0;
      if (us.length && last) for (let d = us[0], i = 0; d <= last; d = new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10)) {
        while (i + 1 < us.length && us[i + 1] <= d) i++;
        const t = ups[us[i]][WDN[new Date(d + 'T00:00:00Z').getUTCDay()]]; if (t) { day(B, d).target = { ...t, src: 'macrofactor' }; nT++; }
      }
      if (nT) got.push(nT + ' days of MacroFactor targets');
    }
    return got;
  }

  function fromCronometerDaily(rows, B) {
    const H = rows[0]; const ix = k => H.indexOf(k); const iD = ix('Date'), iG = ix('Group'), iK = ix('Energy (kcal)'), iP = ix('Protein (g)'), iC = ix('Carbs (g)'), iF = ix('Fat (g)'), iFi = ix('Fiber (g)'), iDone = ix('Completed');
    const per = {};
    rows.slice(1).forEach(r => { const d = dateOf(r[iD]); if (!d) return; const g = iG >= 0 ? r[iG] : 'Total'; const o = per[d] = per[d] || { tot: null, sum: { kcal: 0, p: 0, c: 0, f: 0, fib: 0 }, done: false }; const v = { kcal: n(r[iK]) || 0, p: n(r[iP]) || 0, c: n(r[iC]) || 0, f: n(r[iF]) || 0, fib: n(r[iFi]) || 0 }; if (g === 'Total') o.tot = v; else for (const k in v) o.sum[k] += v[k]; if (iDone >= 0 && /true/i.test(r[iDone])) o.done = true; });
    let c = 0; Object.entries(per).forEach(([d, o]) => { const v = o.tot || o.sum; if (!(v.kcal > 0)) return; day(B, d).intake = { kcal: Math.round(v.kcal), p: Math.round(v.p), c: Math.round(v.c), f: Math.round(v.f), fib: Math.round(v.fib), src: 'cronometer' }; c++; });
    return [c + ' days of Cronometer totals'];
  }
  function fromWeightCsv(rows, B) {
    const H = rows[0].map(h => h.trim()); const iD = H.findIndex(h => /date/i.test(h)); const iW = H.findIndex(h => /weight/i.test(h)); if (iD < 0 || iW < 0) return [];
    const kg = /kg/i.test(H[iW]); let c = 0; rows.slice(1).forEach(r => { const d = dateOf(r[iD]), w = n(r[iW]); if (d && w) { day(B, d).weight = r1(kg ? w * 2.2046 : w); c++; } }); return [c + ' weigh-ins'];
  }

  // Read any number of files. MacroFactor wins over Cronometer for the same day (it is the newer source here).
  async function read(files) {
    const B = bag(); const order = [];
    for (const f of files) {
      const name = f.name || ''; const ab = await f.arrayBuffer();
      if (/\.xlsx$/i.test(name) || (new Uint8Array(ab.slice(0, 2))[0] === 0x50)) { order.push([2, name, () => readXlsx(ab).then(S => fromMacroFactor(S, B))]); continue; }
      const text = new TextDecoder().decode(ab); if (/^\s*</.test(text)) { B.notes.push(name + ': skipped (a chart file, not data)'); continue; }
      const rows = csv(text); if (!rows.length) { B.notes.push(name + ': empty'); continue; }
      const H = rows[0].join(',');
      if (/Energy \(kcal\)/.test(H) && /Group|Date/.test(H)) order.push([1, name, () => fromCronometerDaily(rows, B)]);
      else if (/weight/i.test(H) && rows[0].length <= 4) order.push([0, name, () => fromWeightCsv(rows, B)]);
      else B.notes.push(name + ': not a format Griffin knows yet');
    }
    order.sort((a, b) => a[0] - b[0]);
    for (const [, name, fn] of order) { try { const got = await fn(); B.notes.push(name + ': ' + (got.length ? got.join(', ') : 'nothing found')); } catch (e) { B.notes.push(name + ': could not read (' + (e.message || e) + ')'); } }
    return B;
  }

  const api = { read, readXlsx, csv, dateOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NutriImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
