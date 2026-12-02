// COROS, straight from the browser: "Build on COROS MCP" (self-service, no approval).
// OAuth 2.0 with PKCE as a public client against COROS's authorization server, then MCP tool calls over HTTPS.
// Each person connects their own COROS account on each device; tokens stay on that device.
(function () {
  const { h, fmtD } = window.RF;
  const CFG = (window.GriffinConfig || {}).coros || {};
  const META = 'https://mcp.coros.com/.well-known/oauth-authorization-server';
  const MCP = CFG.mcp || 'https://mcp.coros.com/mcp';
  const RESOURCE = CFG.resource || 'https://mcpus.coros.com/mcp';
  const REDIRECT = CFG.redirect || (location.origin + location.pathname);
  const SCOPE = 'openid mcp.tools offline_access';
  const P = () => window.Plan;
  const ymd = s => s.replace(/-/g, '');
  const uidKey = () => { const u = window.GriffinCloud && GriffinCloud.state && GriffinCloud.state.user; return 'griffin-coros' + (u ? '-' + u.uid : ''); };
  const load = () => { try { return JSON.parse(localStorage.getItem(uidKey()) || 'null'); } catch (e) { return null; } };
  // The sign-in also lives in your own locked account space (data/users/{uid}/prefs_coros), so connecting once works on every
  // device you're signed in on (phone included). Local-only mode keeps it on this device.
  const cloudRef = () => (window.GriffinStore && GriffinStore.cloud && GriffinStore.uid) ? GriffinStore.db.doc('data/users/' + GriffinStore.uid + '/prefs_coros') : null;
  const putCloud = v => { const r = cloudRef(); if (!r) return Promise.resolve(); return r.set(v ? { json: JSON.stringify(v), at: Date.now() } : { json: 'null', off: Date.now() }).catch(e => console.error('coros cloud', e)); };
  async function getCloud() { const r = cloudRef(); if (!r) return undefined; try { const d = await r.get({ source: 'server' }).catch(() => r.get()); if (!d.exists) return null; return d.data().off ? 'off' : JSON.parse(d.data().json || 'null'); } catch (e) { console.error('coros cloud', e); return undefined; } }
  const keepLocal = v => { try { if (v) localStorage.setItem(uidKey(), JSON.stringify(v)); else localStorage.removeItem(uidKey()); } catch (e) {} };
  const store = v => { keepLocal(v); putCloud(v); };
  // adopt the account's sign-in on this device, or share this device's sign-in with the account (first run after this change)
  async function adopt() {
    const c = await getCloud(); if (c === undefined) return; const l = load();
    if (c === 'off') { if (l) keepLocal(null); return; } // disconnected from another device
    if (c && (!l || c.refresh !== l.refresh || c.access !== l.access)) { if (!l || (c.exp || 0) >= (l.exp || 0)) keepLocal(c); else putCloud(l); }
    else if (!c && l) putCloud(l);
  }
  let meta = null; const getMeta = async () => meta || (meta = await fetch(META).then(r => r.json()));

  // ---- client id: the one registered for Griffin's address, or register this copy of Griffin once ----
  async function clientId() {
    if (CFG.clientId && REDIRECT === CFG.redirect) return CFG.clientId;
    const k = 'griffin-coros-client-' + REDIRECT; const have = localStorage.getItem(k); if (have) return have;
    const m = await getMeta();
    const r = await fetch(m.registration_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: 'Griffin', redirect_uris: [REDIRECT], grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: SCOPE }) });
    if (!r.ok) throw new Error('COROS would not register this app (' + r.status + ')');
    const j = await r.json(); localStorage.setItem(k, j.client_id); return j.client_id;
  }
  const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));

  async function connect() {
    const m = await getMeta(); const cid = await clientId();
    const verifier = rand(48), state = rand(16);
    const challenge = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
    const pk = JSON.stringify({ verifier, state, cid, back: location.hash || '', t: Date.now() });
    try { sessionStorage.setItem('griffin-coros-pkce', pk); } catch (e) {} try { localStorage.setItem('griffin-coros-pkce', pk); } catch (e) {}
    const q = new URLSearchParams({ response_type: 'code', client_id: cid, redirect_uri: REDIRECT, scope: SCOPE, state, code_challenge: challenge, code_challenge_method: 'S256', resource: RESOURCE });
    location.assign(m.authorization_endpoint + '?' + q);
  }
  async function token(params) {
    const m = await getMeta();
    const r = await fetch(m.token_endpoint, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
    const j = await r.json().catch(() => ({})); if (!r.ok || !j.access_token) throw new Error((j && (j.error_description || j.error)) || 'COROS sign-in failed (' + r.status + ')');
    return j;
  }
  // back from COROS with ?code=…&state=…
  async function finishRedirect() {
    const u = new URL(location.href); const code = u.searchParams.get('code'), st = u.searchParams.get('state'); if (!code || !st) return false;
    let s = null; for (const S of [sessionStorage, localStorage]) { try { const v = JSON.parse(S.getItem('griffin-coros-pkce') || 'null'); if (v && v.state === st) { s = v; break; } } catch (e) {} }
    if (!s || (s.t && Date.now() - s.t > 30 * 60e3)) return false;
    try { sessionStorage.removeItem('griffin-coros-pkce'); localStorage.removeItem('griffin-coros-pkce'); } catch (e) {}
    ['code', 'state', 'scope', 'iss', 'session_state'].forEach(k => u.searchParams.delete(k)); history.replaceState(null, '', u.pathname + (u.search || '') + (s.back || ''));
    try {
      const j = await token({ grant_type: 'authorization_code', code, redirect_uri: REDIRECT, client_id: s.cid, code_verifier: s.verifier, resource: RESOURCE });
      store({ cid: s.cid, access: j.access_token, refresh: j.refresh_token || '', exp: Date.now() + (+j.expires_in || 3600) * 1000 });
      return true;
    } catch (e) { flash('COROS: ' + e.message); return false; }
  }
  async function access() {
    const t = load(); if (!t) throw { code: 'not_connected', message: 'Connect COROS first.' };
    if (Date.now() < t.exp - 60e3) return t.access;
    // another device may have refreshed already (refresh tokens can rotate): take the account's copy first
    const c = await getCloud(); if (c === 'off') { keepLocal(null); paintHeader(); throw { code: 'not_connected', message: 'COROS was disconnected. Connect again on the Integrations tab.' }; } if (c && c.refresh !== t.refresh) { keepLocal(c); if (Date.now() < c.exp - 60e3) return c.access; }
    const cur = load(); if (!cur || !cur.refresh) { store(null); paintHeader(); throw { code: 'expired', message: 'COROS sign-in expired. Connect again on the Integrations tab.' }; }
    const tryRefresh = async x => { const j = await token({ grant_type: 'refresh_token', refresh_token: x.refresh, client_id: x.cid, resource: RESOURCE }); const n = { ...x, access: j.access_token, refresh: j.refresh_token || x.refresh, exp: Date.now() + (+j.expires_in || 3600) * 1000 }; store(n); return n.access; };
    try { return await tryRefresh(cur); }
    catch (e) {
      const c2 = await getCloud(); if (c2 && c2 !== 'off' && c2.refresh !== cur.refresh) { keepLocal(c2); try { return Date.now() < c2.exp - 60e3 ? c2.access : await tryRefresh(c2); } catch (e2) {} }
      store(null); paintHeader(); throw { code: 'expired', message: 'COROS sign-in expired. Connect again on the Integrations tab.' };
    }
  }

  // ---- MCP over streamable HTTP ----
  let session = null, ready = null, rid = 1;
  function parse(text, id) { // JSON or server-sent events
    const t = String(text || '').trim(); if (!t) return null;
    if (t[0] === '{' || t[0] === '[') { const j = JSON.parse(t); return Array.isArray(j) ? j.find(x => x.id === id) || j[0] : j; }
    let hit = null; t.split(/\n\n+/).forEach(ev => { const data = ev.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n'); if (!data) return; try { const j = JSON.parse(data); if (j.id === id || (!hit && (j.result || j.error))) hit = j; } catch (e) {} });
    return hit;
  }
  async function rpc(method, params, notify) {
    const tok = await access(); const id = notify ? undefined : rid++;
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + tok, 'MCP-Protocol-Version': '2025-06-18', 'Accept-Language': 'en-US,en;q=0.9' };
    if (session) headers['Mcp-Session-Id'] = session;
    const r = await fetch(MCP, { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', method, ...(params ? { params } : {}), ...(notify ? {} : { id }) }) });
    const sid = r.headers.get('mcp-session-id'); if (sid) session = sid;
    if (r.status === 401) { const t = load(); if (t) { t.exp = 0; store(t); } throw { code: 'auth', message: 'COROS sign-in needs refreshing. Try again.' }; }
    if (r.status === 404 && session) { session = null; ready = null; throw { code: 'session', message: 'COROS session reset. Try again.' }; }
    if (notify) return null;
    const j = parse(await r.text(), id); if (!j) throw { code: 'empty', message: 'No answer from COROS (' + r.status + ').' };
    if (j.error) throw { code: j.error.code, message: j.error.message || 'COROS error' };
    return j.result;
  }
  async function init() {
    if (!ready) ready = (async () => { await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Griffin', version: '1' } }); await rpc('notifications/initialized', null, true); })().catch(e => { ready = null; throw e; });
    return ready;
  }
  async function call(tool, input) {
    await init();
    let res; try { res = await rpc('tools/call', { name: tool, arguments: input || {} }); }
    catch (e) { if (e && (e.code === 'auth' || e.code === 'session')) { await init(); res = await rpc('tools/call', { name: tool, arguments: input || {} }); } else throw e; }
    if (res && res.isError) throw { code: 'tool', message: txt(res).slice(0, 300) };
    return res;
  }
  // COROS sometimes returns the text JSON-encoded (wrapped in quotes with literal \n); decode it
  const unq = t => { t = String(t == null ? '' : t); const s = t.trim(); if (s[0] === '"' && s[s.length - 1] === '"') { try { const v = JSON.parse(s); if (typeof v === 'string') return v; } catch (e) {} } if (!/\n/.test(t) && /\\n/.test(t)) return t.replace(/\\n/g, '\n').replace(/\\"/g, '"'); return t; };
  const txt = r => unq(typeof r === 'string' ? r : (r && (r.text || (Array.isArray(r.content) && r.content.map(c => unq(c.text || '')).join('\n')))) || JSON.stringify(r || ''));
  const err = e => 'COROS refused it: ' + String((e && (e.message || e.code)) || 'unknown error').slice(0, 200);

  // ---- push runs (same mapping the Training Hub uses) ----
  function buildCourse(row) {
    const steps = P().parseSteps(row.steps), pc = P().paces();
    const tgt = (d, u) => u === 'min' ? { targetType: 2, targetValue: Math.max(1, Math.round(d * 60)) } : u === 'sec' ? { targetType: 2, targetValue: Math.max(1, Math.round(d)) } : { targetType: 1, targetValue: Math.max(1, Math.round(u === 'mi' ? d * 1609.344 : u === 'km' ? d * 1000 : d)) };
    const paceRange = (sMi, w) => ({ intensityType: 2, intensityValueStart: Math.round((sMi - w) / 1.609344), intensityValueEnd: Math.round((sMi + w) / 1.609344) });
    const sections = [];
    steps.forEach((st, i) => {
      const c = P().stepCalc(st, pc); const isE = c.zone === 'E';
      const type = isE ? (i === 0 ? 1 : i === steps.length - 1 ? 4 : 2) : 2;
      const work = { sectionType: type, ...tgt(+st.dist || 0, st.unit || 'mi'), ...(isE ? {} : paceRange(c.pace, 4)) };
      if (c.reps > 1) { const sets = [{ ...work, sectionType: 2 }]; if (+st.rdist > 0) sets.push({ sectionType: 3, ...tgt(+st.rdist, st.runit || 'm'), ...(st.rzone === 'Rest' ? {} : { intensityType: 2, intensityValueStart: Math.round(480 / 1.609344), intensityValueEnd: Math.round(600 / 1.609344) }) }); sections.push({ intervalGroup: true, repeats: Math.min(20, c.reps), sets }); }
      else sections.push(work);
    });
    const t = steps.map(s => P().stepText(s, pc)).join('; ');
    return { sportType: 1, courseName: String(row.title || 'Run').slice(0, 100), courseDescription: ((row.notes ? row.notes.trim() + ' ' : '') + t + '. Easy running has no pace target.').slice(0, 900), sections };
  }
  const hashOf = r => { const t = JSON.stringify([r.date, r.title || '', r.notes || '', typeof r.steps === 'string' ? r.steps : JSON.stringify(r.steps || [])]); let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return String(x >>> 0); };
  const idFrom = p => { const s = typeof p === 'string' ? p : JSON.stringify(p || ''); const m = s.match(/idInPlan["'\s:=\\]*"?(\d{3,})/i); return m ? m[1] : null; };
  const window90 = d => { const t = P().todayISO(); const max = new Date(Date.parse(t + 'T00:00:00Z') + 90 * 864e5).toISOString().slice(0, 10); return d >= t && d <= max; };
  async function push(row) {
    if ((row.kind || 'run') !== 'run' && row.kind !== 'race') return { ok: false, message: 'Only runs go to the watch this way. For a lift, schedule one of your COROS strength workouts.' };
    if (!window90(row.date)) return { ok: false, message: 'COROS takes workouts from today to 90 days out.' };
    if (!P().parseSteps(row.steps).length) return { ok: false, message: 'Add steps before sending it to the watch.' };
    const course = buildCourse(row);
    try {
      let id = null;
      if (row.coros_id && /^\d+$/.test(String(row.coros_id)) && row.coros_date === row.date) { await call('queryScheduledWorkoutDetails', { date: ymd(row.date), idInPlan: String(row.coros_id) }); id = idFrom(await call('updateScheduledWorkout', { date: ymd(row.date), idInPlan: String(row.coros_id), course })) || row.coros_id; }
      else id = idFrom(await call('createScheduledWorkout', { date: ymd(row.date), course }));
      if (row.id) await P().write((db, uid) => db.doc(P().wPath(uid, row.id)).update({ coros_id: id || 'sent', coros_date: row.date, coros_hash: hashOf(row) }));
      return { ok: true, message: (row.coros_id ? 'Updated on' : 'Sent to') + ' your COROS calendar for ' + fmtD(row.date, '%a %-d %b') + '. Sync the watch to pull it down.' };
    } catch (e) { return { ok: false, message: err(e) }; }
  }
  const strength = {
    async list() {
      try { const t = txt(await call('queryWorkoutLibrary', { sportType: 4 })); const items = []; const re = /\d+\.\s+(.+?)\s+\[[^\]]*\][^\n]*\n\s*Workout ID:\s*(\d+)(?:\s*\n\s*Estimated Time:\s*([\d:]+))?/g; let m; while ((m = re.exec(t))) items.push({ name: m[1].trim(), id: m[2], time: m[3] || '' }); return { ok: true, items }; }
      catch (e) { return { ok: false, message: err(e) }; }
    },
    async schedule(workoutId, row) {
      if (!window90(row.date)) return { ok: false, message: 'COROS takes workouts from today to 90 days out.' };
      try { const id = idFrom(await call('scheduleWorkout', { workoutId: String(workoutId), date: ymd(row.date) })); if (row.id) await P().write((db, uid) => db.doc(P().wPath(uid, row.id)).update({ coros_id: id || 'scheduled', coros_date: row.date })); return { ok: true, message: 'Scheduled on your COROS calendar for ' + fmtD(row.date, '%a %-d %b') + '. Sync the watch to pull it down.' }; }
      catch (e) { return { ok: false, message: err(e) }; }
    }
  };

  // ---- refresh: new activities since the latest one Griffin has, merged into your datasets ----
  const SPORT = { 100: ['running', 'Run'], 101: ['running', 'Treadmill run'], 102: ['running', 'Trail run'], 103: ['running', 'Track run'], 104: ['hiking', 'Hike'], 200: ['cycling', 'Ride'], 201: ['cycling', 'Indoor ride'], 300: ['swimming', 'Swim'], 301: ['swimming', 'Swim'], 402: ['training', 'Strength'], 900: ['walking', 'Walk'], 902: ['floor_climbing', 'Stair climb'], 903: ['fitness_equipment', 'Elliptical'], 701: ['rowing', 'Row'] };
  const secs = t => { const p = String(t || '').split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0; };
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'UTC'; } };
  function parseRecords(t) {
    return String(t).split(/\n(?=\d+\.\s)/).map(b => {
      const g = re => (b.match(re) || [])[1];
      const label = g(/LabelId:\s*(\d+)/), st = +g(/SportType:\s*(\d+)/), date = g(/—\s*(\d{4}-\d{2}-\d{2})/); if (!label || !date) return null;
      const startTs = +g(/startTimestamp=(\d+)/) || 0; const km = +g(/Distance:\s*([\d.]+)\s*km/) || 0; const dur = secs(g(/Duration:\s*([\d:]+)/));
      const [sport, act] = SPORT[st] || ['generic', (b.match(/^\d+\.\s+(.+?)\s+—/) || [])[1] || 'Other'];
      const start = startTs ? new Date(startTs * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz() }) : '';
      const mi = km * 0.621371;
      return { id: label, date, start, sport, activity: act, miles: mi.toFixed(2), duration_s: String(dur), pace_s: mi > 0.1 && sport === 'running' ? String(Math.round(dur / mi)) : '', avg_hr: g(/Avg HR:\s*(\d+)/) || '', max_hr: '', calories: g(/Calories:\s*(\d+)/) || '', ascent_m: '', _st: st };
    }).filter(Boolean);
  }
  // Runs are classified from their laps with the same rules as a watch-file import (VDOT bands, Daniels points),
  // so an interval day reads as intervals even though warm-up, jogs and cool-down pull the average pace down.
  const PROV = 'Provisional';
  let wk = null;
  const classify = items => new Promise((res, rej) => {
    wk = wk || new Worker('js/import-worker.js'); const w = wk;
    const done = e => { const m = e.data; if (m.type === 'done') { w.removeEventListener('message', done); res(m.result); } else if (m.type === 'error') { w.removeEventListener('message', done); rej(new Error(m.message)); } };
    w.addEventListener('message', done); w.postMessage({ type: 'classify', items, settings: GriffinStore.settings() });
  });
  const pj = t => { try { return JSON.parse(t); } catch (e) { const i = String(t).indexOf('{'); try { return i >= 0 ? JSON.parse(String(t).slice(i)) : null; } catch (e2) { return null; } } };
  async function rawRun(rec) {
    const j = pj(txt(await call('queryActivityLapData', { labelId: String(rec.id), sportType: rec._st })));
    const G = t => ((j && j.lapGroups) || []).find(g => g.type === t);
    let g = G(2); if (!g || g.laps.length < 2) g = G(10) || g; if (!g || !g.laps || !g.laps.length) throw new Error('no laps');
    const laps = g.laps.map(l => ({ d: (+l.distance || 0) / 100, t: +l.time || 0, hr: +l.avgHr || 0 }));
    const tot = ((G(-1) || {}).laps || [])[0];
    const meters = tot && +tot.distance ? tot.distance / 100 : laps.reduce((x, l) => x + l.d, 0), t = tot && +tot.time ? +tot.time : laps.reduce((x, l) => x + l.t, 0);
    // Easy-run figures from whole mile splits after the first (stands in for the watch file's "after 10 minutes").
    let easy = null; const sp = G(10);
    if (sp && sp.laps.length > 2) { const xs = sp.laps.slice(1).filter(l => +l.distance >= 150000 && +l.avgHr); const d = xs.reduce((x, l) => x + l.distance / 100, 0), tt = xs.reduce((x, l) => x + +l.time, 0); if (d > 1000) easy = { d, t: tt, h: xs.reduce((x, l) => x + l.avgHr * l.time, 0) }; }
    return { id: String(rec.id), date: rec.date, meters, t, hr: +rec.avg_hr || (tot && +tot.avgHr) || 0, tread: rec._st === 101 ? 1 : 0, laps, easy };
  }
  // No laps available: fall back to the plan for that day, then to average pace. Marked provisional so the next refresh retries.
  function guess(a) {
    const pc = P().paces(), D = dash.data('plan'); const pl = ((D && D.data) || []).filter(p => p.date === a.date && (p.kind === 'run' || p.kind === 'race'));
    for (const p of pl) { let dom = ''; try { dom = P().totals(P().parseSteps(p.steps), p.kind, pc).dom; } catch (e) {} if (dom && dom !== 'E') return [dom, 'from your plan']; }
    const p = +a.pace_s; return [p && p <= pc.T * 1.03 ? 'T' : p && p <= pc.M * 1.02 ? 'M' : 'E', 'from average pace'];
  }
  async function refresh() {
    await GriffinStore.ready(); const acts = ((await GriffinStore.get('ds:activities')) || []).slice();
    const today = P().todayISO(); const lastD = acts.reduce((m, a) => a.date > m ? a.date : m, '') || new Date(Date.parse(today + 'T00:00:00Z') - 60 * 864e5).toISOString().slice(0, 10);
    const runs = (await GriffinStore.get('ds:runs')) || [], reps = (await GriffinStore.get('ds:reps')) || [], daily = (await GriffinStore.get('ds:daily')) || [];
    const isProv = r => /^(From COROS refresh, provisional|Provisional)/.test(r.work || '') && !+r.type_manual;
    const prov = runs.filter(isProv);
    const fromD = [lastD, ...prov.map(r => r.date)].reduce((m, d) => d < m ? d : m);
    const from = new Date(Date.parse(fromD + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
    let recs; try { recs = parseRecords(txt(await call('querySportRecords', { startDate: ymd(from), endDate: ymd(today), limit: 100 }))); } catch (e) { return { ok: false, message: err(e) }; }
    const have = new Set(acts.map(a => String(a.id).split('_')[0]));
    const fresh = recs.filter(r => !have.has(r.id));
    const recBy = new Map(recs.map(r => [r.id, r]));
    const redo = prov.map(r => recBy.get(String(r.id).split('_')[0])).filter(Boolean);
    if (!fresh.length && !redo.length) return { ok: true, message: 'Up to date. Nothing new on COROS since ' + fmtD(lastD, '%-d %b') + '.' };
    const blankRun = runs[0] ? Object.fromEntries(Object.keys(runs[0]).map(k => [k, ''])) : {};
    const blankAct = acts[0] ? Object.fromEntries(Object.keys(acts[0]).map(k => [k, ''])) : {};
    const DK = ['miles', 'meters', 'beats', 'm_mi', 't_mi', 'i_mi', 'r_mi', 'pts', 'q_pts', 'race_pts', 'lifts'];
    const blankDay = Object.fromEntries([...(daily[0] ? Object.keys(daily[0]) : []), ...DK].map(k => [k, k === 'date' ? '' : '0']));
    const dd = new Map(daily.map(d => [d.date, d]));
    const dayOf = d => { if (!dd.has(d)) dd.set(d, { ...blankDay, date: d }); return dd.get(d); };
    const bump = (d, k, v) => { const o = dayOf(d); o[k] = String(Math.round(((+o[k] || 0) + v) * 100) / 100); };
    fresh.forEach(r => { const { _st, ...a } = r; acts.push({ ...blankAct, ...a }); if (a.sport === 'training') bump(a.date, 'lifts', 1); });
    const todo = [...fresh.filter(r => r.sport === 'running' && +r.miles > 0), ...redo];
    const raws = await Promise.all(todo.map(r => rawRun(r).catch(e => { console.warn('laps', r.id, e); return null; })));
    let out = []; const okRaw = raws.filter(Boolean);
    if (okRaw.length) { try { out = await classify(okRaw); } catch (e) { console.warn('classify', e); } }
    const byId = new Map(); okRaw.forEach((v, i) => { if (out[i]) byId.set(v.id, out[i]); });
    let firm = 0, soft = 0; const names = [];
    todo.forEach(r => {
      const id = String(r.id), old = runs.findIndex(x => String(x.id).split('_')[0] === id), was = old >= 0 ? runs[old] : null;
      const x = byId.get(id);
      if (was) { runs.splice(old, 1); for (let i = reps.length - 1; i >= 0; i--) if (String(reps[i].run_id).split('_')[0] === id) reps.splice(i, 1); }
      if (x) {
        const row = { ...blankRun }; for (const k in x.run) row[k] = x.run[k] == null ? '' : String(x.run[k]); row.id = was ? was.id : id; runs.push(row);
        x.reps.forEach(p => { const o = {}; for (const k in p) o[k] = p[k] == null ? '' : String(p[k]); reps.push(o); });
        // A provisional row already counted its miles and meters; add the rest.
        for (const k in x.add) if (!(was && (k === 'miles' || k === 'meters'))) bump(x.date, k, x.add[k]);
        firm++; names.push((x.run.type === 'E' ? 'Easy' : x.run.type) + ' ' + fmtD(x.date, '%-d %b'));
      } else if (!was) {
        const [type, why] = guess(r), p = +r.pace_s;
        runs.push({ ...blankRun, id, date: r.date, type, miles: r.miles, avg_pace: p ? Math.floor(p / 60) + ':' + String(Math.round(p % 60)).padStart(2, '0') : '', avg_pace_s: r.pace_s, avg_hr: r.avg_hr, work: PROV + ' type ' + why + '; laps not available yet', treadmill: r._st === 101 ? '1' : '0' });
        bump(r.date, 'miles', +r.miles); bump(r.date, 'meters', +r.miles * 1609.344); soft++;
      } else { const [type, why] = guess(r); runs.push({ ...was, type, work: PROV + ' type ' + why + '; laps not available yet' }); soft++; }
    });
    runs.sort((x, y) => x.date.localeCompare(y.date));
    await GriffinStore.set('ds:activities', acts); await GriffinStore.set('ds:runs', runs); await GriffinStore.set('ds:reps', reps); await GriffinStore.set('ds:daily', [...dd.values()].sort((x, y) => x.date.localeCompare(y.date)));
    window.dispatchEvent(new Event('griffin-data'));
    const parts = [];
    if (fresh.length) parts.push('Added ' + fresh.length + ' new activit' + (fresh.length === 1 ? 'y' : 'ies') + ' from COROS');
    if (firm) parts.push('classified from laps: ' + names.join(', '));
    if (soft) parts.push(soft + ' run' + (soft === 1 ? '' : 's') + ' still provisional (laps not ready), will retry');
    return { ok: true, message: parts.join('. ') + '.' };
  }

  // ---- auto-sync: planned runs from today to 90 days out go to COROS on their own ----
  // A run is sent when it's new, or re-sent when its date, title, notes or steps change. Runs one at a time, a few seconds after changes settle.
  const isRun = p => (p.kind || 'run') === 'run' || p.kind === 'race';
  const needs = p => isRun(p) && p.id && window90(p.date) && P().parseSteps(p.steps).length && (!p.coros_hash || p.coros_hash !== hashOf(p) || p.coros_date !== p.date);
  let syncT = null, syncing = false; const tried = new Map(); // id+hash -> time of last failure (retry after 10 min)
  const pending = () => { const D = dash.data('plan'); return ((D && D.data) || []).filter(needs).filter(p => { const k = p.id + ':' + hashOf(p); const t = tried.get(k); return !t || Date.now() - t > 6e5; }); };
  function scheduleSync(ms) { if (!load() || !window.Plan) return; clearTimeout(syncT); syncT = setTimeout(sync, ms == null ? 1500 : ms); }
  async function sync() {
    if (syncing || !load()) return; const list = pending(); if (!list.length) return;
    syncing = true; let ok = 0, bad = '';
    try {
      for (const p of list.slice(0, 15)) {
        flash('Syncing ' + (p.title || 'run') + ' to COROS…');
        const r = await push(p); if (r.ok) ok++; else { tried.set(p.id + ':' + hashOf(p), Date.now()); bad = (p.title || p.date) + ': ' + r.message; }
        await new Promise(res => setTimeout(res, 800));
      }
    } finally { syncing = false; }
    flash(bad ? (ok ? ok + ' synced to COROS. ' : '') + 'Not synced: ' + bad : ok + (ok === 1 ? ' run' : ' runs') + ' synced to COROS. Sync the watch to pull them down.');
    if (pending().length) scheduleSync(2000);
  }
  dash.onData(() => scheduleSync());
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') { if (load() && pending().length) { clearTimeout(syncT); sync(); } return; }
    const had = !!load(); await adopt(); if (!!load() !== had) paintHeader(); else scheduleSync(500);
    autoPull();
  });
  // Pull new activities on open and on return to the app, at most every 10 minutes.
  let pulling = false;
  async function autoPull() {
    if (pulling || !load() || document.visibilityState === 'hidden') return;
    let last = 0; try { last = +localStorage.getItem('griffin-coros-pull') || 0; } catch (e) {}
    if (Date.now() - last < 6e5) return;
    pulling = true; try { localStorage.setItem('griffin-coros-pull', String(Date.now())); } catch (e) {}
    try { const r = await refresh(); if (r && r.ok && !/^Up to date/.test(r.message) && window.RF && RF.toast) RF.toast(r.message); } catch (e) { console.warn('auto pull', e); } finally { pulling = false; }
  }
  setTimeout(autoPull, 4000);

  // ---- UI: Refresh bar under the nav; Connect / Disconnect on the Integrations page ----
  let msgEl = null; const flash = t => { document.querySelectorAll('.cx-msg').forEach(m => { m.textContent = t || ''; }); };
  const doConnect = async e => { const b = e.currentTarget; b.disabled = true; try { await connect(); } catch (er) { flash('COROS: ' + (er.message || er)); b.disabled = false; } };
  // the connect prompt only where watch data matters (not on lift pages or Integrations itself)
  function syncVis() { const bar = document.getElementById('sync-bar'); if (!bar) return; const pane = document.querySelector('.rf-pane:not([hidden])'); bar.hidden = !load() && !!pane && /^(lift-|integrations)/.test(pane.id); }
  window.addEventListener('rf-tab', () => setTimeout(syncVis, 0));
  function paintHeader() {
    const on = !!load();
    const bar = document.getElementById('sync-bar');
    if (bar) {
      if (on) { const b = h('button', { class: 'tb-btn sync-btn', type: 'button', text: '↻ Refresh from COROS', onclick: async () => { b.disabled = true; flash('Checking COROS…'); const r = await refresh(); flash(r.message); b.disabled = false; } }); bar.replaceChildren(b, h('span', { class: 'cx-msg', 'aria-live': 'polite' })); }
      else bar.replaceChildren(h('button', { class: 'linkish sync-link', type: 'button', text: 'Connect your watch to sync runs, sleep and HRV →', onclick: () => window.RF && window.RF.show('integrations') }));
      syncVis();
    }
    const card = document.getElementById('int-coros');
    if (card) {
      const st = card.querySelector('.int-st'), act = card.querySelector('.int-act');
      st.textContent = on ? (cloudRef() ? 'Connected on all your devices' : 'Connected on this device') : 'Not connected'; st.className = 'int-st' + (on ? ' ok' : '');
      act.replaceChildren(...(on ? [h('button', { class: 'tb-btn', type: 'button', text: 'Refresh now', onclick: async e => { const b = e.currentTarget; b.disabled = true; flash('Checking COROS…'); const r = await refresh(); flash(r.message); b.disabled = false; } }), h('button', { class: 'tb-btn', type: 'button', text: 'Disconnect', title: 'Forget the COROS sign-in', onclick: () => { store(null); session = null; ready = null; delete window.Coros; paintHeader(); flash('Disconnected. Your data in Griffin stays.'); } })]
        : [h('button', { class: 'tb-btn primary', type: 'button', text: 'Connect COROS', onclick: doConnect })]), h('span', { class: 'cx-msg', 'aria-live': 'polite' }));
    }
    if (on) { window.Coros = { push, strength, refresh, call, auto: true, synced: p => !!(p && p.coros_hash && p.coros_hash === hashOf(p)) }; scheduleSync(1500); }
    else delete window.Coros;
  }
  (async () => {
    if (window.GriffinStore && GriffinStore.ready) { try { await GriffinStore.ready(); } catch (e) {} }
    const back = await finishRedirect();
    if (!back) await adopt();
    paintHeader(); if (back) { flash('COROS connected. Checking for new activities…'); const r = await refresh(); flash(r.message); window.dispatchEvent(new Event('rf-tab')); }
  })();
  window.GriffinCoros = { connect, call, refresh, push, parseRecords, text: txt, connected: () => !!load() };
})();
