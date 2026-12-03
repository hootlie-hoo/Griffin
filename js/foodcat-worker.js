// Food library search, off the main thread. Loads data/foods.tsv.gz (openCalory's catalog, ODbL-1.0, converted by
// build/build_foods.py) once, then answers text and barcode searches from memory.
let rows = null, hay = null, nameL = null, codes = null, loading = null, meta = null;
const norm = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9%]+/g, ' ').trim();
const SRC = { uf: 'USDA Foundation', us: 'USDA SR Legacy', un: 'USDA FNDDS', ub: 'USDA Branded', cn: 'Canadian Nutrient File', of: 'Open Food Facts', cu: 'openCalory curated' };

async function load(url) {
  if (rows) return; if (loading) return loading;
  loading = (async () => {
    const r = await fetch(url); if (!r.ok) throw new Error('Food library ' + r.status);
    const total = +r.headers.get('content-length') || 0; let got = 0;
    const counted = new TransformStream({ transform(ch, ctl) { got += ch.byteLength; if (total) postMessage({ type: 'progress', got, total }); ctl.enqueue(ch); } });
    const buf = new Uint8Array(await new Response(r.body.pipeThrough(counted)).arrayBuffer());
    // a server may already have undone the gzip (Content-Encoding); only decompress real gzip bytes
    const text = buf[0] === 0x1f && buf[1] === 0x8b ? await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(buf);
    const lines = text.split('\n'); const head = lines[0].split('\t');
    if (head[0] !== '#griffin-foods') throw new Error('Not a Griffin food file');
    meta = { version: head[1], license: head[2], n: +head[3] };
    rows = []; hay = []; nameL = []; codes = new Map();
    for (let i = 1; i < lines.length; i++) {
      const L = lines[i]; if (!L) continue; const f = L.split('\t'); const ix = rows.length;
      rows.push(L); const n = norm(f[0]); nameL.push(n); hay.push(' ' + n + ' ' + norm(f[1] || '') + ' ' + norm(f[2] || '') + ' ');
      if (f[12]) f[12].split(',').forEach(c => { if (c && !codes.has(c)) codes.set(c, ix); const z = c.replace(/^0+/, ''); if (z && !codes.has(z)) codes.set(z, ix); });
    }
  })();
  try { await loading; } catch (e) { loading = null; throw e; }
}
function food(ix) {
  const f = rows[ix].split('\t'); const n = v => +v || 0;
  const servings = (f[11] || '').split('|').filter(Boolean).map(s => { const [label, g] = s.split('~'); return { label, g: +g }; }).filter(s => s.g > 0);
  servings.push({ label: f[10] === 'ml' ? '100 ml' : '100 g', g: 100 });
  return { id: 'cat_' + ix, name: f[0], brand: f[1], per100: { kcal: n(f[5]), p: n(f[6]), c: n(f[7]), f: n(f[8]), fib: n(f[9]) }, servings, src: 'catalog', source: SRC[f[3]] || '', tier: +f[4] || 4, basis: f[10] };
}
function search(q, limit) {
  const qq = norm(q); if (!qq) return [];
  const toks = qq.split(' ').filter(Boolean); const best = [];
  for (let i = 0; i < hay.length; i++) {
    const h = hay[i]; let ok = true; for (const t of toks) if (h.indexOf(t) < 0) { ok = false; break; } if (!ok) continue;
    const nm = nameL[i]; let s = 0;
    if (nm === qq) s += 60; else if (nm.startsWith(qq)) s += 35;
    for (const t of toks) { if ((' ' + nm + ' ').includes(' ' + t + ' ')) s += 22; else if ((' ' + nm).includes(' ' + t)) s += 14; else if (nm.includes(t)) s += 6; else if (h.includes(' ' + t)) s += 3; }
    const tier = +rows[i].split('\t', 5)[4] || 4; s += (5 - tier) * 25;     // lab-measured and curated foods before crowd-sourced products
    s -= Math.min(30, nm.length / 3);                                       // shorter, plainer names first
    s -= i / 20000;                                                          // file order is the catalog's own search rank
    if (best.length < limit) { best.push([s, i]); if (best.length === limit) best.sort((a, b) => b[0] - a[0]); }
    else if (s > best[limit - 1][0]) { best[limit - 1] = [s, i]; best.sort((a, b) => b[0] - a[0]); }
  }
  best.sort((a, b) => b[0] - a[0]);
  return best.map(([, i]) => food(i));
}
onmessage = async e => {
  const { id, type, q, url, limit } = e.data;
  try {
    await load(url);
    if (type === 'load') postMessage({ id, ok: true, meta });
    else if (type === 'search') postMessage({ id, ok: true, items: search(q, limit || 40) });
    else if (type === 'code') { const c = String(q).trim(); const ix = codes.has(c) ? codes.get(c) : codes.get(c.replace(/^0+/, '')); postMessage({ id, ok: true, items: ix == null ? [] : [food(ix)] }); }
  } catch (err) { postMessage({ id, ok: false, error: String(err && err.message || err) }); }
};
