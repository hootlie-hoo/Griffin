// Shared set-up: serves the site from a local port, opens it in Chromium with made-up data, and stands in for Google and COROS.
// Every number here is invented. Nothing leaves the machine: any request to another host is blocked.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/json', png: 'image/png', woff2: 'font/woff2', csv: 'text/csv' };
const TODAY = '2026-03-18'; // a Wednesday
const NOW = new Date(TODAY + 'T15:00:00Z');
const day = n => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

let server, browser;
async function start() {
  server = http.createServer((q, r) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html'));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'Content-Type': TYPES[f.split('.').pop()] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
  });
  await new Promise(res => server.listen(0, '127.0.0.1', res));
  browser = await chromium.launch();
}
async function stop() { await browser.close(); server.close(); }

// Five weeks of invented training that ends `lastDay` days before today.
function data(lastDay = 1) {
  const runs = [], activities = [], daily = [];
  for (let i = 35; i >= lastDay; i--) {
    const d = day(-i), id = String(1000 + i);
    if (i % 7 === 3) continue;
    const mi = i % 7 === 0 ? 10 : 5;
    runs.push({ id, date: d, type: 'E', miles: String(mi), avg_pace: '9:00', avg_pace_s: '540', avg_hr: '140', work: '', ql_v: '1', vdot: '45', vdot_src: 'race' });
    activities.push({ id, date: d, start: '07:00', sport: 'running', activity: 'Run', miles: String(mi), duration_s: String(mi * 540), pace_s: '540', avg_hr: '140', max_hr: '160' });
    daily.push({ date: d, miles: String(mi), meters: String(mi * 1609), beats: '6300', pts: String(mi), q_pts: '0', lifts: '0' });
  }
  return { runs, activities, daily, reps: [], races: [{ date: day(-60), race: 'Test 5K', distance_mi: '3.107', time: '22:00', time_s: '1320', vdot: '45', fitness_marker: '1' }] };
}
const LIFT = { v: 1, blocks: [{ label: '', items: [{ ex: 'pullups', sets: 3, reps: '5', load: '', note: '' }] }] };
const plan = () => ({
  w1: { date: day(0), kind: 'run', title: 'Easy run', notes: '', steps: JSON.stringify([{ reps: 1, dist: 5, unit: 'mi', zone: 'E' }]), planned_mi: 5, order: 0 },
  w2: { date: day(1), kind: 'lift', title: 'Pull day', notes: '', steps: '[]', order: 0, lift: JSON.stringify(LIFT), lift_done: 0 },
  w3: { date: day(-1), kind: 'run', title: 'Yesterday easy', notes: '', steps: JSON.stringify([{ reps: 1, dist: 4, unit: 'mi', zone: 'E' }]), planned_mi: 4, order: 0 }
});
const USER = { uid: 'u1', email: 'runner@example.com' };
// The same data as Firestore documents for a signed-in account.
function cloudDocs(d = data(), at = '2026-03-17T00:00:00Z') {
  const b = 'data/users/u1/', docs = { [b + 'prefs_consent']: { version: null } };
  for (const [k, v] of Object.entries(d)) { docs[b + 'ds_' + k] = { chunks: 1, at, rows: v.length }; docs[b + 'ds_' + k + '__0'] = { part: JSON.stringify(v) }; }
  for (const [k, v] of Object.entries(plan())) docs[b + 'plan/workouts/' + k] = v;
  return docs;
}

// COROS stand-in: `records` is the text querySportRecords answers with; every tool call is noted in `calls`.
const record = (id, date, km, min) => `1. Run — ${date}\n   LabelId: ${id}\n   SportType: 100\n   startTimestamp=${Date.parse(date + 'T12:00:00Z') / 1000}\n   Distance: ${km} km\n   Duration: ${min}:00\n   Avg HR: 141`;
// Laps as COROS answers them: rows of [metres, seconds, heart rate], plus the lap total.
const laps = rows => { const L = rows.map(([d, t, hr], i) => ({ lapIndex: i + 1, distance: d * 100, time: t, avgHr: hr, maxHr: hr + 5 })), sum = k => L.reduce((a, l) => a + l[k], 0);
  return { lapGroups: [{ type: 2, laps: L }, { type: -1, laps: [{ lapIndex: 1, distance: sum('distance'), time: sum('time'), avgHr: 150, maxHr: 180 }] }] }; };
function coros(ctx, o) {
  const calls = [];
  const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'mcp-session-id', 'content-type': 'application/json' };
  return ctx.route(/mcp\.coros\.com/, async r => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H });
    const m = r.request().postDataJSON() || {}; let result = {};
    if (m.method === 'tools/call') {
      calls.push(m.params.name); if (o.delay) await new Promise(x => setTimeout(x, o.delay));
      if (o.on) await o.on(m.params.name);
      result = { content: [{ type: 'text', text: m.params.name === 'querySportRecords' ? o.records || 'No records' : m.params.name === 'queryActivityLapData' && o.laps ? JSON.stringify(o.laps) : 'None' }] };
    }
    return r.fulfill({ status: 200, headers: H, body: JSON.stringify({ jsonrpc: '2.0', id: m.id, result }) });
  }).then(() => calls);
}

// open({ ds, plan, phone, fb, coros, block, sw }) -> { page, ctx, errors, calls }
//   no fb: local mode with `ds` in the browser. fb: signed-in (or signed-out) mode on the Firebase stand-in.
async function open(o = {}) {
  const ctx = await browser.newContext({ viewport: o.desktop ? { width: 1280, height: 850 } : { width: 390, height: 844 }, timezoneId: 'America/New_York', isMobile: !o.desktop, hasTouch: !o.desktop, serviceWorkers: o.sw ? 'allow' : 'block' });
  const base = 'http://127.0.0.1:' + server.address().port;
  await ctx.route(u => u.origin !== base, r => r.abort());
  let calls = []; if (o.coros) calls = await coros(ctx, o.coros);
  const errors = []; const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e.message)));
  await page.clock.setFixedTime(NOW);
  const tok = o.coros ? { cid: 'c', access: 'a', refresh: 'r', exp: NOW.getTime() + 36e5 } : null;
  if (o.fb) {
    if (o.fb.docs && o.fb.docs['data/users/u1/prefs_consent'] && o.fb.docs['data/users/u1/prefs_consent'].version === null) {
      const cfg = fs.readFileSync(path.join(ROOT, 'js/config.js'), 'utf8'); const w = {}; new Function('window', cfg)(w); o.fb.docs['data/users/u1/prefs_consent'].version = w.GriffinConfig.legal.version;
    }
    await ctx.route(/firebase-(app|auth|firestore)-compat/, r => o.block ? (o.block === 'stall' ? undefined : r.abort()) : r.fulfill({ contentType: 'text/javascript', body: /app-compat/.test(r.request().url()) ? fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8') : '' }));
    await page.addInitScript(([f, t]) => { window.__fb = f; if (t) localStorage.setItem('griffin-coros-u1', JSON.stringify(t)); }, [o.fb, tok]);
  } else {
    await page.goto(base + '/health-data.html');
    await page.evaluate(async ([ds, pl, t]) => {
      localStorage.setItem('griffin-mode', 'local'); if (t) localStorage.setItem('griffin-coros', JSON.stringify(t));
      localStorage.setItem('griffin-db', JSON.stringify(Object.fromEntries(Object.entries(pl).map(([k, v]) => ['data/users/local/plan/workouts/' + k, v]))));
      const db = await new Promise((res, rej) => { const q = indexedDB.open('griffin', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onsuccess = () => res(q.result); q.onerror = rej; });
      const x = db.transaction('kv', 'readwrite'); for (const k in ds) x.objectStore('kv').put(ds[k], 'ds:' + k); await new Promise(res => { x.oncomplete = res; }); db.close();
    }, [o.ds || {}, o.plan || {}, tok]);
  }
  await page.goto(base + '/', { waitUntil: o.block ? 'domcontentloaded' : 'load' }); if (!o.block) await page.waitForFunction(() => window.dash && dash.data('runs').status === 'ok' || document.querySelector('.gc-gate'));
  await page.waitForTimeout(400);
  return { page, ctx, errors, calls, base };
}
module.exports = { start, stop, open, data, plan, cloudDocs, record, laps, day, USER, TODAY, ROOT };
