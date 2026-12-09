// Import worker: unzips exports, parses FIT files, and rebuilds the datasets. Keeps the UI responsive.
import JSZip from 'jszip';
import { parseFit, buildAll, parseDetail, classCtx, classifyRun } from './pipeline.js';

let dbp = null;
const idb = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('griffin', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const get = k => idb().then(db => new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
const put = (k, v) => idb().then(db => new Promise((res, rej) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }));
const str = rows => rows.map(r => { const o = {}; for (const k in r) o[k] = r[k] == null ? '' : String(r[k]); return o; });

// Races: your Settings list once you have one (even empty), else the races dataset (e.g. carried over from the original hub).
const racesOf = async s => Array.isArray((s || {}).races) ? s.races : ((await get('ds:races')) || []);

async function rebuild(settings) {
  const acts = (await get('raw:acts')) || [], runsRaw = (await get('raw:runs')) || [];
  const out = buildAll({ acts, runsRaw, races: await racesOf(settings), settings });
  // No watch files on this device (data came from the cloud or COROS refresh): rebuilding would replace your runs with
  // nothing and sync that up. Only refresh the races list.
  if (!runsRaw.length) { await put('ds:races', str(out.races)); return { activities: 0, runs: 0, races: out.races.length, from: null, to: null, skipped: 'no watch files on this device' }; }
  for (const [k, rows] of Object.entries(out)) await put('ds:' + k, str(rows));
  return { activities: acts.length, runs: out.runs.length, races: out.races.length, from: acts.length ? acts.reduce((m, a) => a.date < m ? a.date : m, acts[0].date) : null, to: acts.length ? acts.reduce((m, a) => a.date > m ? a.date : m, acts[0].date) : null };
}

async function importFiles(files, tz, settings) {
  const acts = new Map(((await get('raw:acts')) || []).map(a => [a.id, a]));
  const runs = new Map(((await get('raw:runs')) || []).map(r => [r.id, r]));
  const jobs = [];
  const addZip = async (buf, prefix) => { const z = await JSZip.loadAsync(buf); for (const [name, f] of Object.entries(z.files)) { if (f.dir) continue; if (/\.fit$/i.test(name)) jobs.push({ name, get: () => f.async('uint8array') }); else if (/\.zip$/i.test(name)) await addZip(await f.async('uint8array'), name); } };
  for (const f of files) { const buf = new Uint8Array(await f.arrayBuffer()); if (/\.zip$/i.test(f.name)) await addZip(buf); else if (/\.fit$/i.test(f.name)) jobs.push({ name: f.name, get: async () => buf }); }
  let added = 0, skipped = 0;
  for (let i = 0; i < jobs.length; i++) {
    const id = jobs[i].name.replace(/^.*\//, '').replace(/\.fit$/i, '');
    const r = parseFit(await jobs[i].get(), id, tz);
    if (r) { if (!acts.has(id)) added++; acts.set(id, r.act); if (r.run) runs.set(id, r.run); } else skipped++;
    if (i % 25 === 0) postMessage({ type: 'progress', done: i + 1, total: jobs.length });
  }
  await put('raw:acts', [...acts.values()]); await put('raw:runs', [...runs.values()]);
  postMessage({ type: 'progress', done: jobs.length, total: jobs.length, phase: 'build' });
  const sum = await rebuild(settings);
  return { ...sum, files: jobs.length, added, skipped };
}

onmessage = async e => {
  const m = e.data;
  try {
    if (m.type === 'import') postMessage({ type: 'done', result: await importFiles(m.files, m.tz, m.settings) });
    else if (m.type === 'detail') postMessage({ type: 'done', result: parseDetail(new Uint8Array(m.bytes)) });
    else if (m.type === 'classify') { const C = classCtx(m.settings, await racesOf(m.settings), m.history || [], m.maxHr || null); postMessage({ type: 'done', result: (m.items || []).map(v => { const rr = C.raceFor(v.date); return classifyRun(v, C, v.race != null ? !!v.race : !!rr && Math.abs(v.meters / 1609.344 - rr.distance_mi) < Math.max(0.6, 0.2 * rr.distance_mi)); }) }); }
    else if (m.type === 'build') postMessage({ type: 'done', result: await rebuild(m.settings) });
  } catch (err) { postMessage({ type: 'error', message: String(err && err.message || err) }); }
};
