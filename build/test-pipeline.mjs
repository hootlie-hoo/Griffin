import fs from 'fs'; import JSZip from 'jszip'; import { parseFit, buildAll } from './src/pipeline.js';
const zip = await JSZip.loadAsync(fs.readFileSync(process.argv[2]));
const acts = [], runsRaw = []; let n = 0, bad = 0; const t0 = Date.now();
for (const [name, f] of Object.entries(zip.files)) { if (f.dir || !/\.fit$/i.test(name)) continue; const b = await f.async('uint8array'); const r = parseFit(b, name.replace(/^.*\//, '').replace(/\.fit$/i, ''), 'America/New_York'); n++; if (!r) { bad++; continue; } acts.push(r.act); if (r.run) runsRaw.push(r.run); }
console.log('files', n, 'bad', bad, 'acts', acts.length, 'runs', runsRaw.length, 'sec', (Date.now() - t0) / 1000);
const races = fs.readFileSync(process.argv[3], 'utf8').trim().split('\n'); const hdr = races.shift().split(',');
const R = races.map(l => { const v = l.split(','); return Object.fromEntries(hdr.map((h, i) => [h, v[i]])); });
const out = buildAll({ acts, runsRaw, races: R, settings: {} });
const y = out.runs.filter(r => r.date.startsWith('2026')); const c = {}; y.forEach(r => c[r.type] = (c[r.type] || 0) + 1);
console.log('2026 runs', y.length, JSON.stringify(c), 'miles', Math.round(y.reduce((a, r) => a + +r.miles, 0)), 'reps', out.reps.length, 'splits', out.marathon_splits.length, 'blocks', out.blocks.length);
console.log('last runs', out.runs.slice(-4).map(r => [r.date, r.type, r.miles, r.work].join(' ')).join(' || '));
console.log('blocks', JSON.stringify(out.blocks.slice(-1)));

