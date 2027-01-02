// COROS, straight from the browser: "Build on COROS MCP" (self-service, no approval).
// OAuth 2.0 with PKCE as a public client against COROS's authorization server, then MCP tool calls over HTTPS.
// Each person connects their own COROS account; the sign-in is kept on the device and in their own locked account space (see cloudRef).
(function () {
  const { h, fmtD } = window.RF;
  const CFG = (window.GriffinConfig || {}).coros || {};
  const META = 'https://mcp.coros.com/.well-known/oauth-authorization-server';
  const MCP = CFG.mcp || 'https://mcp.coros.com/mcp';
  const RESOURCE = CFG.resource || 'https://mcpus.coros.com/mcp';
  // COROS sends people back to the address they started from (custom domain, pages.dev or github.io alike).
  const REDIRECT = location.origin + location.pathname;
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
    const c = await getCloud(); if (c === 'off') { keepLocal(null); paintHeader(); throw { code: 'not_connected', message: 'COROS was disconnected. Connect again in Settings > Connections.' }; } if (c && c.refresh !== t.refresh) { keepLocal(c); if (Date.now() < c.exp - 60e3) return c.access; }
    const cur = load(); if (!cur || !cur.refresh) { store(null); paintHeader(); throw { code: 'expired', message: 'COROS sign-in expired. Connect again in Settings > Connections.' }; }
    const tryRefresh = async x => { const j = await token({ grant_type: 'refresh_token', refresh_token: x.refresh, client_id: x.cid, resource: RESOURCE }); const n = { ...x, access: j.access_token, refresh: j.refresh_token || x.refresh, exp: Date.now() + (+j.expires_in || 3600) * 1000 }; store(n); return n.access; };
    try { return await tryRefresh(cur); }
    catch (e) {
      const c2 = await getCloud(); if (c2 && c2 !== 'off' && c2.refresh !== cur.refresh) { keepLocal(c2); try { return Date.now() < c2.exp - 60e3 ? c2.access : await tryRefresh(c2); } catch (e2) {} }
      store(null); paintHeader(); throw { code: 'expired', message: 'COROS sign-in expired. Connect again in Settings > Connections.' };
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
      const type = isE && steps.length > 1 ? (i === 0 ? 1 : i === steps.length - 1 ? 4 : 2) : 2; // a lone easy run is a run, not a warm-up
      const work = { sectionType: type, ...tgt(+st.dist || 0, st.unit || 'mi'), ...(isE ? {} : paceRange(c.pace, 4)) };
      if (c.reps > 1) { const sets = [{ ...work, sectionType: 2 }]; if (+st.rdist > 0) sets.push({ sectionType: 3, ...tgt(+st.rdist, st.runit || 'm'), ...(st.rzone === 'Rest' ? {} : { intensityType: 2, intensityValueStart: Math.round(480 / 1.609344), intensityValueEnd: Math.round(600 / 1.609344) }) }); sections.push({ intervalGroup: true, repeats: Math.min(20, c.reps), sets }); }
      else sections.push(work);
    });
    const t = steps.map(s => P().stepText(s, pc)).join('; ');
    return { sportType: 1, courseName: String(row.title || 'Run').slice(0, 100), courseDescription: ((row.notes ? row.notes.trim() + ' ' : '') + t + '. Easy running has no pace target.').slice(0, 900), sections };
  }
  const hashOf = r => { const t = JSON.stringify([r.date, r.title || '', r.notes || '', typeof r.steps === 'string' ? r.steps : JSON.stringify(r.steps || [])]); let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return String(x >>> 0); };
  // COROS answers "idInPlan: 495" in text; ids can be short for new accounts, so take any digits
  const idFrom = p => { const s = typeof p === 'string' ? p : JSON.stringify(p || ''); const m = s.match(/idInPlan["'\s:=\\]*"?(\d+)/i); return m ? m[1] : null; };
  const window90 = d => { const t = P().todayISO(); const max = new Date(Date.parse(t + 'T00:00:00Z') + 90 * 864e5).toISOString().slice(0, 10); return d >= t && d <= max; };
  const realId = v => /^\d+$/.test(String(v || ''));
  // What is on one COROS day, parsed from queryTrainingSchedule
  async function dayOnCoros(d) { try { return parseSchedule(txt(await call('queryTrainingSchedule', { startDate: ymd(d), endDate: ymd(d) }))).filter(x => x.date === d); } catch (e) { return []; } }
  const linkedKeys = () => { const D = dash.data('plan'); return new Set(((D && D.data) || []).filter(p => realId(p.coros_id) && p.coros_date).map(p => p.coros_date + ':' + p.coros_id)); };
  async function push(row) {
    if ((row.kind || 'run') !== 'run' && row.kind !== 'race') return { ok: false, message: 'Only runs go to the watch this way. For a lift, schedule one of your COROS strength workouts.' };
    if (+row.coros_plan) return { ok: false, message: 'This workout belongs to a COROS training plan. Change it in the COROS app.' };
    if (+row.coros_ro && realId(row.coros_id) && row.coros_date === row.date) return { ok: false, message: 'COROS doesn\'t let apps change this workout (built in the COROS app with settings apps can\'t edit). Change it in the COROS app.' };
    if (!window90(row.date)) return { ok: false, message: 'COROS takes workouts from today to 90 days out.' };
    if (!P().parseSteps(row.steps).length) return { ok: false, message: 'Add steps before sending it to the watch.' };
    const course = buildCourse(row);
    try {
      let id = null, how = 'Sent to', moved = '';
      // Moved to another day: COROS can't move or delete through apps, so the old copy stays there until removed in the COROS app.
      if (realId(row.coros_id) && row.coros_date && row.coros_date !== row.date) { moved = row.coros_date; await forget([{ coros_id: row.coros_id, coros_date: row.coros_date }]); }
      let target = realId(row.coros_id) && row.coros_date === row.date ? String(row.coros_id) : null;
      // Lost the link (copy, restore, failed save)? Reuse the same-named workout already on that day instead of adding a second one.
      if (!target) { const taken = linkedKeys(); const same = (await dayOnCoros(row.date)).find(x => !x.fromPlan && x.name.trim().toLowerCase() === course.courseName.trim().toLowerCase() && !taken.has(x.date + ':' + x.id)); if (same) target = same.id; }
      if (target) {
        await call('queryScheduledWorkoutDetails', { date: ymd(row.date), idInPlan: target });
        id = idFrom(await call('updateScheduledWorkout', { date: ymd(row.date), idInPlan: target, course })) || target; how = 'Updated on';
      } else {
        id = idFrom(await call('createScheduledWorkout', { date: ymd(row.date), course }));
        // No id in the answer: find it on that day by name so later edits update it instead of adding duplicates
        if (!id) { const taken = linkedKeys(); const hit = (await dayOnCoros(row.date)).filter(x => x.name === course.courseName && !taken.has(x.date + ':' + x.id)).pop(); if (hit) id = hit.id; }
      }
      if (row.id) await P().write((db, uid) => db.doc(P().wPath(uid, row.id)).update({ coros_id: id || null, coros_date: row.date, coros_hash: hashOf(row) }));
      return { ok: true, message: how + ' your COROS calendar for ' + fmtD(row.date, '%a %-d %b') + '. Sync the watch to pull it down.' + (moved ? ' The copy on ' + fmtD(moved, '%a %-d %b') + ' is still on COROS: COROS doesn\'t let apps move or delete workouts, so remove it in the COROS app.' : '') };
    } catch (e) { return { ok: false, message: err(e) }; }
  }
  const strength = {
    async list() {
      try { const t = txt(await call('queryWorkoutLibrary', { sportType: 4 })); const items = []; const re = /\d+\.\s+(.+?)\s+\[[^\]]*\][^\n]*\n\s*Workout ID:\s*(\d+)(?:\s*\n\s*Estimated Time:\s*([\d:]+))?/g; let m; while ((m = re.exec(t))) items.push({ name: m[1].trim(), id: m[2], time: m[3] || '' }); return { ok: true, items }; }
      catch (e) { return { ok: false, message: err(e) }; }
    },
    async schedule(workoutId, row) {
      if (!window90(row.date)) return { ok: false, message: 'COROS takes workouts from today to 90 days out.' };
      try { const id = idFrom(await call('scheduleWorkout', { workoutId: String(workoutId), date: ymd(row.date) })); if (row.id) await P().write((db, uid) => db.doc(P().wPath(uid, row.id)).update({ coros_id: id || null, coros_date: row.date })); return { ok: true, message: 'Scheduled on your COROS calendar for ' + fmtD(row.date, '%a %-d %b') + '. Sync the watch to pull it down.' }; }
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
  const CLS_V = 6, HIST_V = 5, QL_V = '1'; // 6/5: cut-down rep rule; re-classify the last 6 weeks and all history once more
  let wk = null;
  const classify = (items, history, maxHr) => new Promise((res, rej) => {
    wk = wk || new Worker(GriffinStore.WORKER); const w = wk;
    const done = e => { const m = e.data; if (m.type === 'done') { w.removeEventListener('message', done); res(m.result); } else if (m.type === 'error') { w.removeEventListener('message', done); rej(new Error(m.message)); } };
    w.addEventListener('message', done); w.postMessage({ type: 'classify', items, history: history || [], maxHr: maxHr || null, settings: GriffinStore.settings() });
  });
  const pj = t => { try { return JSON.parse(t); } catch (e) { const i = String(t).indexOf('{'); try { return i >= 0 ? JSON.parse(String(t).slice(i)) : null; } catch (e2) { return null; } } };
  async function rawRun(rec) {
    const j = pj(txt(await call('queryActivityLapData', { labelId: String(rec.id), sportType: rec._st })));
    const G = t => ((j && j.lapGroups) || []).find(g => g.type === t);
    let g = G(2); if (!g || g.laps.length < 2) g = G(10) || g; if (!g || !g.laps || !g.laps.length) throw new Error('no laps');
    const laps = g.laps.map(l => ({ d: (+l.distance || 0) / 100, t: +l.time || 0, hr: +l.avgHr || 0 }));
    const maxHr = g.laps.reduce((m, l) => Math.max(m, +l.maxHr || 0), 0);
    const tot = ((G(-1) || {}).laps || [])[0];
    const meters = tot && +tot.distance ? tot.distance / 100 : laps.reduce((x, l) => x + l.d, 0), t = tot && +tot.time ? +tot.time : laps.reduce((x, l) => x + l.t, 0);
    return fitDistance({ id: String(rec.id), date: rec.date, meters, t, hr: +rec.avg_hr || (tot && +tot.avgHr) || 0, tread: rec._st === 101 ? 1 : 0, laps, easy: easyOf(G(10)), maxHr }, (+rec.miles || 0) * 1609.344);
  }
  // Distances this far apart are a real difference, not rounding.
  const offBy = (a, b) => Math.abs(a - b) > Math.max(0.05, 0.02 * Math.max(a, b));
  // You can correct a run's distance in COROS (a treadmill run, say). The activity then carries your figure, but its laps and
  // lap total keep the watch's. Your figure wins. If the last lap reads faster than the run's average on a below-average heart
  // rate, that lap holds the error, so the excess comes off it and the reps stay as run; otherwise every lap scales alike.
  function fitDistance(v, want) {
    if (!(want > 0) || !offBy(v.meters / 1609.344, want / 1609.344)) return v;
    const sum = v.laps.reduce((x, l) => x + l.d, 0), over = sum - want, z = v.laps[v.laps.length - 1];
    if (v.laps.length > 1 && over > 0 && z.d > over && z.hr > 0 && z.hr < v.hr && z.d / z.t > v.meters / v.t) z.d -= over;
    else if (sum > 0) v.laps.forEach(l => { l.d *= want / sum; });
    if (v.easy) v.easy.d *= want / v.meters;
    v.meters = want; return v;
  }
  function easyOf(sp) {
    // Easy-run figures from whole mile splits after the first (stands in for the watch file's "after 10 minutes").
    let easy = null;
    if (sp && sp.laps.length > 2) { const xs = sp.laps.slice(1).filter(l => +l.distance >= 150000 && +l.avgHr); const d = xs.reduce((x, l) => x + l.distance / 100, 0), tt = xs.reduce((x, l) => x + +l.time, 0); if (d > 1000) easy = { d, t: tt, h: xs.reduce((x, l) => x + l.avgHr * l.time, 0) }; }
    return easy;
  }
  // What a classified run added to its day (mirrors classifyRun's totals), rebuilt from its row and reps.
  const PFv = { M: 0.4, T: 0.6, I: 1.0, R: 1.5 }, raceRate = mi => mi < 4 ? 1 : mi < 8 ? .8 : mi < 12 ? .7 : mi < 20 ? .6 : .4;
  function oldAdd(w, wr) {
    const mi = +w.miles || 0, t = mi * (+w.avg_pace_s || 0);
    const o = { miles: mi, meters: mi * 1609.344, beats: (+w.avg_hr || 0) * t / 60, m_mi: 0, t_mi: 0, i_mi: 0, r_mi: 0, pts: 0, q_pts: 0, race_pts: 0 };
    if (w.type === 'Race') { o.race_pts = o.pts = t / 60 * raceRate(mi); return o; }
    let wmin = 0; wr.forEach(p => { const f = PFv[p.band]; if (!f) return; const d = +p.dist_mi || 0, m = d * (+p.pace_s || 0) / 60; o[p.band.toLowerCase() + '_mi'] += d; wmin += m; o.q_pts += m * f; });
    o.pts = o.q_pts + Math.max(0, t / 60 - wmin) * 0.2; return o;
  }
  // No laps available: fall back to the plan for that day, then to average pace. Marked provisional so the next refresh retries.
  function guess(a) {
    const pc = P().paces(), D = dash.data('plan'); const pl = ((D && D.data) || []).filter(p => p.date === a.date && (p.kind === 'run' || p.kind === 'race'));
    for (const p of pl) { let dom = ''; try { dom = P().totals(P().parseSteps(p.steps), p.kind, pc).dom; } catch (e) {} if (dom && dom !== 'E') return [dom, 'from your plan']; }
    const p = +a.pace_s; return [p && p <= pc.T * 1.03 ? 'T' : p && p <= pc.M * 1.02 ? 'M' : 'E', 'from average pace'];
  }
  // The same session can be stored under two ids: a watch-file import uses the FIT file's id, COROS refresh the activity's
  // labelId. So match on what the session is: same day and sport, start within 10 min (when both have one), distance within
  // 2% and timer within 2 min. A start within 2 min and a timer within 30 s is the same session at any distance (corrected in COROS).
  const kid = x => String(x.id).split('_')[0];
  const mins = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const sameAct = (a, b) => {
    if (!a || !b || a.date !== b.date || a.sport !== b.sport) return false;
    const sa = mins(a.start), sb = mins(b.start); if (sa != null && sb != null && Math.abs(sa - sb) > 10) return false;
    const da = +a.duration_s || 0, db = +b.duration_s || 0;
    if (offBy(+a.miles || 0, +b.miles || 0) && !(sa != null && sb != null && Math.abs(sa - sb) <= 2 && da && db && Math.abs(da - db) <= 30)) return false;
    return !(da && db) || Math.abs(da - db) <= 120;
  };
  const filled = a => Object.values(a).filter(v => v !== '' && v != null).length;
  // Repair (12-09-26): remove sessions COROS refresh added a second time. Keeps the original row (its id links to its watch
  // file and any edits); takes the newer classification into it unless you set the type by hand; nets the day totals so each
  // session counts once. Returns how many duplicates went.
  function repairDupes(acts, runs, reps, bump, isProv) {
    const runOf = new Map(runs.map(r => [kid(r), r])); let n = 0;
    const byDate = new Map(); acts.forEach((a, i) => { if (!byDate.has(a.date)) byDate.set(a.date, []); byDate.get(a.date).push(i); });
    const drop = new Set();
    const contrib = (r, rr) => { const o = oldAdd(r, rr); return isProv(r) ? { miles: o.miles, meters: o.meters } : o; };
    const repsOf = k => reps.filter(p => String(p.run_id).split('_')[0] === k);
    const delReps = k => { for (let i = reps.length - 1; i >= 0; i--) if (String(reps[i].run_id).split('_')[0] === k) reps.splice(i, 1); };
    for (const idx of byDate.values()) for (let x = 0; x < idx.length; x++) for (let y = x + 1; y < idx.length; y++) {
      const i = idx[x], j = idx[y]; if (drop.has(i) || drop.has(j) || !sameAct(acts[i], acts[j])) continue;
      const ri = runOf.get(kid(acts[i])), rj = runOf.get(kid(acts[j]));
      // The copy is the one the new classifier wrote (has vdot) when only one has; else the thinner row; else the later one.
      let dup = j;
      if (ri && rj && (+ri.vdot > 0) !== (+rj.vdot > 0)) dup = +ri.vdot > 0 ? i : j;
      else if (filled(acts[i]) !== filled(acts[j])) dup = filled(acts[i]) < filled(acts[j]) ? i : j;
      const keep = dup === i ? j : i, K = acts[keep], N = acts[dup], rK = runOf.get(kid(K)), rN = runOf.get(kid(N));
      if (rN) {
        const kN = kid(rN), repsN = repsOf(kN);
        if (rK && rK !== rN) {
          const kK = kid(rK);
          if (+rN.vdot > 0 && (!(+rK.vdot > 0) || (rN.qlaps && !rK.qlaps))) {
            // Take the lap classification (laps, reps, VDOT, fast laps for Load). A type you set by hand stays.
            const man = +rK.type_manual ? rK.type : null;
            const o = contrib(rK, repsOf(kK)); for (const k in o) bump(rK.date, k, -o[k]); delReps(kK);
            for (const k in rN) if (k !== 'id' && k !== 'type_manual') rK[k] = rN[k];
            if (man) rK.type = man;
            repsN.forEach((p, q) => { p.run_id = rK.id; p.rep_id = rK.id + '_' + q; if (man) p.session = man; });
          } else { const o = contrib(rN, repsN); for (const k in o) bump(rN.date, k, -o[k]); delReps(kN); }
          runs.splice(runs.indexOf(rN), 1); runOf.delete(kN);
        } else if (!rK) { rN.id = K.id; repsN.forEach((p, q) => { p.run_id = K.id; p.rep_id = K.id + '_' + q; }); runOf.delete(kN); runOf.set(kid(K), rN); }
      }
      if (N.sport === 'training') bump(N.date, 'lifts', -1);
      if (!+K.max_hr && +N.max_hr) K.max_hr = N.max_hr;
      drop.add(dup); n++;
    }
    [...drop].sort((a, b) => b - a).forEach(i => acts.splice(i, 1));
    return n;
  }
  const daysAgo = n => new Date(Date.parse(P().todayISO() + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
  const rounded = v => String(Math.max(0, Math.round(v * 100) / 100));
  // The activity's distance is the one you see and can correct. A run row that says otherwise (last 6 weeks) takes it, with its pace,
  // and its day moves by the difference. Needs no laps and no connection to COROS. ql_v is cleared so the next refresh scores the laps again.
  function settle(acts, runs, day) {
    const byId = new Map(acts.filter(a => a.sport === 'running').map(a => [kid(a), a])), from = daysAgo(42); let n = 0;
    runs.forEach(r => {
      const a = r.date >= from && r.type !== 'Race' && byId.get(kid(r)), mi = a ? +a.miles || 0 : 0; if (!(mi > 0) || !offBy(+r.miles || 0, mi)) return;
      const d = day(r.date), by = mi - (+r.miles || 0), t = +a.duration_s || (+r.miles || 0) * (+r.avg_pace_s || 0), p = t ? Math.round(t / mi) : 0;
      if (d) { d.miles = rounded((+d.miles || 0) + by); d.meters = rounded((+d.meters || 0) + by * 1609.344); }
      r.miles = mi.toFixed(2); r.ql_v = ''; if (p) { r.avg_pace_s = String(p); r.avg_pace = Math.floor(p / 60) + ':' + String(p % 60).padStart(2, '0'); }
      n++;
    });
    return n;
  }
  // The same check when Griffin opens, so a wrong figure stored earlier is put right without waiting for a refresh.
  async function settleStored() {
    const get = async k => (await GriffinStore.get('ds:' + k)) || [];
    const look = async () => { const acts = await get('activities'), runs = await get('runs'), daily = await get('daily'), dd = new Map(daily.map(d => [d.date, d])); return { n: settle(acts, runs, d => dd.get(d)), runs, daily }; };
    if (!(await look()).n) return;
    if (GriffinStore.cloud && GriffinCloud.state.offline) return;
    const go = async () => {
      await GriffinStore.freshen(MINE); const x = await look();
      if (x.n && await GriffinStore.current(MINE)) { await GriffinStore.set('ds:runs', x.runs); await GriffinStore.set('ds:daily', x.daily); }
      window.dispatchEvent(new Event('griffin-data'));
    };
    await (navigator.locks ? navigator.locks.request('griffin-coros-refresh', go) : go());
  }
  // Datasets a refresh rewrites whole.
  const MINE = ['activities', 'runs', 'reps', 'daily'];
  async function refresh() {
    await GriffinStore.ready();
    try { if (await GriffinStore.freshen(MINE)) window.dispatchEvent(new Event('griffin-data')); }
    catch (e) { console.warn('freshen', e); return { ok: false, message: 'Griffin could not reach your account to check for newer data, so nothing was changed. Try again.' }; }
    const acts = ((await GriffinStore.get('ds:activities')) || []).slice();
    const today = P().todayISO(); const lastD = acts.reduce((m, a) => a.date > m ? a.date : m, '') || new Date(Date.parse(today + 'T00:00:00Z') - 60 * 864e5).toISOString().slice(0, 10);
    const runs = (await GriffinStore.get('ds:runs')) || [], reps = (await GriffinStore.get('ds:reps')) || [], daily = (await GriffinStore.get('ds:daily')) || [];
    const isProv = r => /^(From COROS refresh, provisional|Provisional)/.test(r.work || '') && !+r.type_manual;
    // Classifier v3 (races from your races list, max HR from the last year): once, re-pull laps for the last 6 weeks.
    const reCls = (+GriffinStore.settings().cls_v || 0) < CLS_V;
    const reFrom = new Date(Date.parse(today + 'T00:00:00Z') - 42 * 864e5).toISOString().slice(0, 10);
    // Runs whose type you set by hand are re-classified lap by lap too (their laps and miles were stuck on the old bands); your label stays.
    // Load needs each run's fast laps (qlaps, from the classifier). A run in the last 6 weeks that was never scored from its
    // laps (hand-typed type, merged duplicate, a refresh cut short) is re-pulled on every refresh until it is: no done-flag to go stale.
    const needQl = r => r.date >= reFrom && +r.miles > 0 && r.type !== 'Race' && r.ql_v !== QL_V;
    // A run whose miles disagree with its activity (distance corrected in COROS) is re-pulled too.
    const actMi = new Map(acts.map(a => [kid(a), +a.miles || 0])), wrongMi = r => r.date >= reFrom && actMi.get(kid(r)) > 0 && offBy(+r.miles || 0, actMi.get(kid(r)));
    const prov = runs.filter(r => isProv(r) || (reCls && r.date >= reFrom) || needQl(r));
    // Always look back a week, so a distance corrected after the run was synced is picked up.
    const fromD = [lastD, new Date(Date.parse(today + 'T00:00:00Z') - 7 * 864e5).toISOString().slice(0, 10), ...prov.concat(runs.filter(wrongMi)).map(r => r.date)].reduce((m, d) => d < m ? d : m);
    const from = new Date(Date.parse(fromD + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
    let recs; try { recs = parseRecords(txt(await call('querySportRecords', { startDate: ymd(from), endDate: ymd(today), limit: 100 }))); } catch (e) { return { ok: false, message: err(e) }; }
    const blankRun = runs[0] ? Object.fromEntries(Object.keys(runs[0]).map(k => [k, ''])) : {};
    const blankAct = acts[0] ? Object.fromEntries(Object.keys(acts[0]).map(k => [k, ''])) : {};
    const DK = ['miles', 'meters', 'beats', 'm_mi', 't_mi', 'i_mi', 'r_mi', 'pts', 'q_pts', 'race_pts', 'lifts'];
    const blankDay = Object.fromEntries([...(daily[0] ? Object.keys(daily[0]) : []), ...DK].map(k => [k, k === 'date' ? '' : '0']));
    const dd = new Map(daily.map(d => [d.date, d]));
    const dayOf = d => { if (!dd.has(d)) dd.set(d, { ...blankDay, date: d }); return dd.get(d); };
    const bump = (d, k, v) => { const o = dayOf(d); o[k] = String(Math.max(0, Math.round(((+o[k] || 0) + v) * 100) / 100)); };
    const fixed = repairDupes(acts, runs, reps, bump, isProv);
    // Another device saved while this refresh was running: stop here and start again from its copy (see refreshSafe).
    const save = async () => { if (!(await GriffinStore.current(MINE))) throw { code: 'changed', message: 'Your data changed on another device.' }; runs.sort((x, y) => x.date.localeCompare(y.date)); await GriffinStore.set('ds:activities', acts); await GriffinStore.set('ds:runs', runs); await GriffinStore.set('ds:reps', reps); await GriffinStore.set('ds:daily', [...dd.values()].sort((x, y) => x.date.localeCompare(y.date))); window.dispatchEvent(new Event('griffin-data')); };
    const fixMsg = fixed ? 'Removed ' + fixed + ' duplicate session' + (fixed === 1 ? '' : 's') + '. ' : '';
    // Already have it: same id, or the same session under its watch-file id.
    const actFor = r => acts.find(a => kid(a) === r.id) || acts.find(a => sameAct(a, r));
    const runFor = r => { const a = actFor(r); return a ? runs.find(x => kid(x) === kid(a)) || null : null; };
    const fresh = recs.filter(r => !actFor(r));
    let moved = 0;
    recs.forEach(r => { const a = r.sport === 'running' && +r.miles > 0 && !fresh.includes(r) && actFor(r); if (a && offBy(+a.miles || 0, +r.miles)) { a.miles = r.miles; a.pace_s = r.pace_s; moved++; } });
    const redo = recs.filter(r => r.sport === 'running' && +r.miles > 0 && !fresh.includes(r) && (w => w && (prov.includes(w) || offBy(+w.miles || 0, +r.miles)))(runFor(r)));
    fresh.forEach(r => { const { _st, ...a } = r; acts.push({ ...blankAct, ...a }); if (a.sport === 'training') bump(a.date, 'lifts', 1); });
    // Pull laps for these COROS records, classify them, and swap the results into runs, reps and day totals.
    const reclass = async todo => {
      const raws = []; for (let i = 0; i < todo.length; i += 6) raws.push(...await Promise.all(todo.slice(i, i + 6).map(r => rawRun(r).catch(e => { console.warn('laps', r.id, e); return null; })))); // 6 at a time: easy on COROS
      let out = []; const okRaw = raws.filter(Boolean);
      // COROS sport records carry no max HR; take it from the laps so the load model and VDOT estimate have it.
      okRaw.forEach(v => { const a = actFor({ ...todo.find(r => String(r.id) === v.id), id: v.id }); if (a && !+a.max_hr && v.maxHr > 0) a.max_hr = String(v.maxHr); });
      // Past runs let the classifier work out your VDOT (training floor, and heart rate vs pace from easy runs and 3+ min reps).
      const MPS = 1609.344, repsBy = new Map(); reps.forEach(p => { const k = String(p.run_id).split('_')[0]; if (!repsBy.has(k)) repsBy.set(k, []); repsBy.get(k).push(p); });
      const hist = runs.filter(r => +r.miles > 0 && +r.avg_pace_s > 0).map(r => {
        const hrp = [], ep = +r.easy_pace_s || (r.type === 'E' ? +r.avg_pace_s : 0), eh = +r.easy_hr || (r.type === 'E' ? +r.avg_hr : 0);
        if (ep > 0 && eh > 0) hrp.push([MPS / ep * 60, eh, +r.miles * ep]);
        (repsBy.get(String(r.id).split('_')[0]) || []).forEach(p => { const ps = +p.pace_s, t = (+p.dist_mi || 0) * ps; if (ps > 0 && +p.hr > 0 && t >= 180) hrp.push([MPS / ps * 60, +p.hr, t]); });
        return { date: r.date, meters: +r.miles * MPS, t: +r.miles * +r.avg_pace_s, tread: +r.treadmill ? 1 : 0, hrp };
      });
      const yr = new Date(Date.parse(today + 'T00:00:00Z') - 365 * 864e5).toISOString().slice(0, 10);
      const st = GriffinStore.settings(), mxs = acts.filter(a => a.date >= yr).map(a => +a.max_hr).filter(v => v > 120 && v < 230).sort((x, y) => x - y);
      const maxHr = +st.max_hr > 120 ? +st.max_hr : mxs.length >= 5 ? mxs[mxs.length - 2] : null; // second-highest: skips one strap spike
      // Race or not: a run Griffin already has keeps its race status (set at import, or by you). A new run counts as the race only
      // if it is the closest of that day's runs to the race distance, so a warm-up or shakeout on race day isn't scored as the race.
      const RL = Array.isArray(st.races) ? st.races : ((await GriffinStore.get('ds:races')) || []);
      okRaw.forEach(v => { const rec = todo.find(r => String(r.id) === v.id), was = rec && runFor(rec); if (was) { v.race = was.type === 'Race' ? 1 : 0; return; }
        const rr = RL.find(r => r.date === v.date || r.date === new Date(Date.parse(v.date + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10)); if (!rr) return;
        const gap = mi => Math.abs(mi - +rr.distance_mi), mine = gap(v.meters / 1609.344);
        if (acts.some(a => a.sport === 'running' && a.date === v.date && String(a.id) !== v.id && gap(+a.miles) < mine)) v.race = 0; });
      if (okRaw.length) { try { out = await classify(okRaw, hist, maxHr); } catch (e) { console.warn('classify', e); } }
      const byId = new Map(); okRaw.forEach((v, i) => { if (out[i]) byId.set(v.id, out[i]); });
      let firm = 0, soft = 0; const names = [];
      todo.forEach(r => {
        const id = String(r.id), was = runFor(r), wk = was ? kid(was) : id;
        const x = byId.get(id), firmWas = was && !isProv(was);
        // A firm run being re-classified with no laps this time: leave it exactly as it was.
        if (firmWas && !x) return;
        const wasReps = was ? reps.filter(p => String(p.run_id).split('_')[0] === wk) : [];
        if (was) { runs.splice(runs.indexOf(was), 1); for (let i = reps.length - 1; i >= 0; i--) if (String(reps[i].run_id).split('_')[0] === wk) reps.splice(i, 1); }
        // A firm run already counted everything on its day: take its old totals off before adding the new ones.
        if (firmWas) { const o = oldAdd(was, wasReps); for (const k in o) bump(was.date, k, -o[k]); }
        // A provisional row only counted its miles and meters.
        else if (was) { bump(was.date, 'miles', -was.miles || 0); bump(was.date, 'meters', -was.miles * 1609.344 || 0); }
        if (x) {
          const row = { ...blankRun }; for (const k in x.run) row[k] = x.run[k] == null ? '' : String(x.run[k]); row.id = was ? was.id : id; row.ql_v = QL_V;
          if (was && +was.type_manual) { row.type = was.type; row.type_manual = '1'; x.reps.forEach(p => { p.session = was.type; }); }
          runs.push(row);
          x.reps.forEach((p, q) => { const o = {}; for (const k in p) o[k] = p[k] == null ? '' : String(p[k]); o.run_id = row.id; o.rep_id = row.id + '_' + q; reps.push(o); });
          for (const k in x.add) bump(x.date, k, x.add[k]);
          firm++; names.push((x.run.type === 'E' ? 'Easy' : x.run.type) + ' ' + fmtD(x.date, '%-d %b'));
        } else if (!was) {
          const [type, why] = guess(r), p = +r.pace_s;
          runs.push({ ...blankRun, id, date: r.date, type, miles: r.miles, avg_pace: p ? Math.floor(p / 60) + ':' + String(Math.round(p % 60)).padStart(2, '0') : '', avg_pace_s: r.pace_s, avg_hr: r.avg_hr, work: PROV + ' type ' + why + '; laps not available yet', treadmill: r._st === 101 ? '1' : '0' });
          bump(r.date, 'miles', +r.miles); bump(r.date, 'meters', +r.miles * 1609.344); soft++;
        } else { const [type, why] = guess(r); runs.push({ ...was, type, miles: r.miles, avg_pace_s: r.pace_s, avg_pace: +r.pace_s ? Math.floor(r.pace_s / 60) + ':' + String(r.pace_s % 60).padStart(2, '0') : '', work: PROV + ' type ' + why + '; laps not available yet' }); bump(was.date, 'miles', +r.miles); bump(was.date, 'meters', +r.miles * 1609.344); soft++; }
      });
      return { firm, soft, names, got: byId.size };
    };
    const todo = [...fresh.filter(r => r.sport === 'running' && +r.miles > 0), ...redo];
    const res = todo.length ? await reclass(todo) : { firm: 0, soft: 0, names: [], got: 0 };
    moved = Math.max(moved, settle(acts, runs, dayOf)); // laps did not load: the corrected distance still counts
    // Save before the history pass, and only then mark the re-classify done: a refresh cut short (page reload, tab closed)
    // must not record the 6-week re-classify as finished when its results were never written.
    if (fresh.length || res.firm || res.soft || fixed || moved) await save();
    if (reCls && (!redo.length || res.got)) GriffinStore.saveSettings({ cls_v: CLS_V });
    // History: once per classifier version, re-pull laps for every older run, a month at a time going back, each judged at the
    // VDOT you had on that date. Resumes where it left off if a refresh runs out of time or COROS errors.
    let hp = null;
    { const S = GriffinStore.settings(), first = runs.reduce((m, r) => r.date && r.date < m ? r.date : m, reFrom);
      let upto = +S.cls_hist_v === HIST_V && S.cls_hist ? S.cls_hist : reFrom, n = 0, err0 = null;
      const until = Date.now() + 150000, back = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') - k * 864e5).toISOString().slice(0, 10);
      while (upto > first && Date.now() < until) {
        let span = 31, rs;
        try { for (;;) { rs = parseRecords(txt(await call('querySportRecords', { startDate: ymd(back(upto, span)), endDate: ymd(back(upto, 1)), limit: 100 }))); if (rs.length < 100 || span <= 4) break; span = Math.ceil(span / 2); } }
        catch (e) { err0 = e; break; }
        const td = rs.filter(r => r.sport === 'running' && +r.miles > 0 && (w => w && !isProv(w))(runFor(r)));
        let k = 0; if (td.length) { k = (await reclass(td)).firm; n += k; }
        upto = back(upto, span);
        // Write each month as it finishes, then move the bookmark, so an interrupted pass resumes without losing work.
        if (k) await save(); GriffinStore.saveSettings({ cls_hist_v: HIST_V, cls_hist: upto });
      }
      if (n || upto !== S.cls_hist || err0) hp = { n, upto, done: upto <= first, err: err0 };
    }
    if (!fresh.length && !res.firm && !res.soft && !fixed && !moved && !(hp && (hp.n || hp.err))) { return { ok: true, message: 'Up to date. Nothing new on COROS since ' + fmtD(lastD, '%-d %b') + '.' }; }
    const { firm, soft, names } = res;
    const parts = fixed ? ['Removed ' + fixed + ' duplicate session' + (fixed === 1 ? '' : 's')] : [];
    if (fresh.length) parts.push('Added ' + fresh.length + ' new activit' + (fresh.length === 1 ? 'y' : 'ies') + ' from COROS');
    if (moved) parts.push('Updated the distance of ' + moved + ' run' + (moved === 1 ? '' : 's') + ' changed in COROS');
    if (firm) parts.push('classified from laps: ' + names.join(', '));
    if (soft) parts.push(soft + ' run' + (soft === 1 ? '' : 's') + ' still provisional (laps not ready), will retry');
    if (hp && hp.n) parts.push('Re-classified ' + hp.n + ' older run' + (hp.n === 1 ? '' : 's') + ' from laps' + (hp.done ? ', all history done' : ' back to ' + fmtD(hp.upto, '%b %Y') + (hp.err ? '' : '; Refresh again to continue')));
    if (hp && hp.err) parts.push('COROS stopped the history pass (' + err(hp.err) + '); Refresh again to resume from ' + fmtD(hp.upto, '%b %Y'));
    return { ok: true, message: parts.join('. ') + '.' };
  }

  // ---- read: workouts on your COROS calendar come into Griffin's plan ----
  // queryTrainingSchedule lists each day as: date, name, source, (Plan ID), idInPlan, Distance, Estimated Time.
  function parseSchedule(t) {
    return String(t || '').split(/\n\s*\n/).map(b => {
      const L = b.split('\n').map(x => x.trim()).filter(Boolean); const di = L.findIndex(x => /^\d{4}-\d{2}-\d{2}$/.test(x)); if (di < 0) return null;
      const g = re => (b.match(re) || [])[1] || ''; const id = g(/idInPlan:\s*(\d+)/); if (!id) return null;
      const src = L.slice(di + 2).find(x => /workout|plan/i.test(x) && !/:/.test(x)) || '';
      return { date: L[di], name: L[di + 1] || 'Workout', id, planId: g(/Plan ID:\s*(\d+)/), fromPlan: !!g(/Plan ID:\s*(\d+)/) || (/training plan/i.test(src) && !/standalone/i.test(src)), km: +g(/Distance:\s*([\d.]+)\s*km/) || 0, min: secs(g(/Estimated Time:\s*([\d:]+)/)) / 60 };
    }).filter(Boolean);
  }
  // COROS course JSON -> Griffin steps. Pace targets map to the nearest of your E/M/T/I/R paces and keep the exact pace.
  function stepsFrom(course, pc) {
    const Z = ['E', 'M', 'T', 'I', 'R'];
    const near = sMi => Z.reduce((b, z) => Math.abs(pc[z] - sMi) < Math.abs(pc[b] - sMi) ? z : b, 'E');
    const zoneOf = x => {
      if (!x || !x.intensityType) return { zone: 'E' };
      if (x.intensityType === 2 && +x.intensityValueStart > 0) { const sMi = Math.round((+x.intensityValueStart + +(x.intensityValueEnd || x.intensityValueStart)) / 2 * 1.609344); const z = near(sMi); return z === 'E' ? { zone: 'E' } : { zone: z, pace: sMi }; }
      if (+x.sectionIntensity) return { zone: ['E', 'E', 'E', 'M', 'T', 'I', 'R'][Math.min(6, +x.sectionIntensity)] };
      if (+x.intensityPercentStart) { const pct = (+x.intensityPercentStart + +(x.intensityPercentEnd || x.intensityPercentStart)) / 2; return { zone: pct < 85 ? 'E' : pct < 95 ? 'M' : pct < 102 ? 'T' : pct < 108 ? 'I' : 'R' }; }
      return { zone: 'E' };
    };
    const len = x => {
      const v = +x.targetValue || 0;
      if (x.targetType === 2) return v % 60 ? { dist: v, unit: 'sec' } : { dist: v / 60, unit: 'min' };
      if (x.targetType === 1 || x.targetType === 3) { const mi = v / 1609.344, q = Math.round(mi * 4) / 4; if (v >= 800 && Math.abs(mi - q) < 0.01 && q > 0) return { dist: q, unit: 'mi' }; if (v >= 1000 && v % 1000 === 0) return { dist: v / 1000, unit: 'km' }; if (v < 1600) return { dist: v, unit: 'm' }; return { dist: Math.round(mi * 100) / 100, unit: 'mi' }; }
      return { dist: 0, unit: 'min' };
    };
    const one = x => ({ reps: 1, ...len(x), ...zoneOf(x) });
    const out = [];
    ((course && course.sections) || []).forEach(sec => {
      if (!sec.intervalGroup) { out.push(one(sec)); return; }
      const reps = Math.max(1, +sec.repeats || 1), sets = sec.sets || [];
      const work = sets.filter(x => x.sectionType !== 3), rec = sets.filter(x => x.sectionType === 3);
      if (work.length === 1 && rec.length <= 1) { const r = rec[0]; const st = { ...one(work[0]), reps }; if (r) { const l = len(r); st.rdist = l.dist; st.runit = l.unit; st.rzone = r.intensityType ? 'E' : 'Rest'; } out.push(st); }
      else for (let k = 0; k < reps && out.length < 60; k++) sets.forEach(x => out.push(one(x))); // mixed repeats: written out in full
    });
    return out;
  }
  // COROS workouts you moved or deleted in Griffin stay on COROS (apps can't remove them); remember them so they aren't brought back.
  const skipKey = () => 'griffin-coros-skip' + uidKey().slice(13);
  const skipRef = () => (window.GriffinStore && GriffinStore.cloud && GriffinStore.uid) ? GriffinStore.db.doc('data/users/' + GriffinStore.uid + '/prefs_coros_skip') : null;
  async function skipped() {
    let L = []; try { L = JSON.parse(localStorage.getItem(skipKey()) || '[]'); } catch (e) {}
    const r = skipRef(); if (r) { try { const d = await r.get(); if (d.exists) L = [...new Set([...L, ...(d.data().keys || [])])]; } catch (e) {} }
    return new Set(L);
  }
  async function forget(rows) {
    const add = (rows || []).filter(p => realId(p.coros_id) && p.coros_date).map(p => p.coros_date + ':' + p.coros_id); if (!add.length) return;
    const cut = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
    const all = [...new Set([...(await skipped()), ...add])].filter(k => k.slice(0, 10) >= cut).slice(-500);
    try { localStorage.setItem(skipKey(), JSON.stringify(all)); } catch (e) {}
    const r = skipRef(); if (r) await r.set({ keys: all, at: Date.now() }).catch(e => console.error('coros skip', e));
  }
  const kindOf = sport => /strength/i.test(sport) ? 'lift' : /run/i.test(sport) || !sport ? 'run' : 'other';
  let schedBusy = null;
  function pullSchedule() { if (!schedBusy) schedBusy = pullSchedule1().finally(() => { schedBusy = null; }); return schedBusy; }
  async function pullSchedule1() {
    if (!window.Plan || !load()) return { ok: false, message: '' };
    const today = P().todayISO(); const from = today, to = new Date(Date.parse(today + 'T00:00:00Z') + 60 * 864e5).toISOString().slice(0, 10);
    let items; try { items = parseSchedule(txt(await call('queryTrainingSchedule', { startDate: ymd(from), endDate: ymd(to) }))); } catch (e) { return { ok: false, message: err(e) }; }
    const D = dash.data('plan'); if (!D || D.status !== 'ok' || D.stale || D.offline) return { ok: true, message: '' }; // plan not loaded yet: never import blind
    const rows = D.data.slice();
    const kk = p => (p.kind === 'race' ? 'run' : p.kind || 'run');
    const own = (d, k) => rows.some(p => !+p.coros_src && p.date === d && kk(p) === k);
    // Clean up earlier imports that doubled a day: unedited COROS copies on days Griffin already plans that kind of session. One that stands
    // alone stays when its day is over: it is the plan that day's run is measured against, and it can still be moved.
    const dupes = rows.filter(p => +p.coros_src && p.coros_hash === hashOf(p) && own(p.date, kk(p)));
    if (dupes.length) { for (const p of dupes) await P().write((db, uid) => db.doc(P().wPath(uid, p.id)).delete()); await forget(dupes); dupes.forEach(p => rows.splice(rows.indexOf(p), 1)); }
    const linked = new Map(rows.filter(p => realId(p.coros_id) && p.coros_date).map(p => [p.coros_date + ':' + p.coros_id, p]));
    const skip = await skipped(); const pc = P().paces();
    let added = 0, linkedNow = 0; const order = new Map();
    for (const it of items) {
      const key = it.date + ':' + it.id; if (linked.has(key) || skip.has(key)) continue;
      // A Griffin workout on that day with the same name (sent before the link was kept): link it, don't duplicate it
      const twin = rows.find(p => p.date === it.date && !realId(p.coros_id) && String(p.title || '').trim().toLowerCase() === it.name.trim().toLowerCase());
      if (twin) { const ok = await P().write((db, uid) => db.doc(P().wPath(uid, twin.id)).update({ coros_id: it.id, coros_date: it.date, coros_hash: hashOf(twin) })); if (ok) { twin.coros_id = it.id; twin.coros_date = it.date; linked.set(key, twin); linkedNow++; } continue; }
      let sport = it.km > 0 ? 'Running' : '', course = null, notes = '', ro = false;
      if (it.km > 0 && own(it.date, 'run')) continue; // Griffin already plans a run that day: the COROS one is the same session
      if (!it.fromPlan) { try { const t = txt(await call('queryScheduledWorkoutDetails', { date: ymd(it.date), idInPlan: it.id })); sport = (t.match(/Sport:\s*([^\n]+)/) || [])[1] || sport; ro = /Editable via MCP:\s*no/i.test(t); notes = ((t.match(/Overview:\s*([^\n]+)/) || [])[1] || '').trim(); const cj = (t.match(/Course JSON:\s*(\{[^\n]*\})/) || [])[1]; if (cj) course = pj(cj); } catch (e) { console.warn('coros detail', it.id, e); } }
      const kind = kindOf(sport);
      if (own(it.date, kind)) continue;
      let steps = kind === 'run' && course ? stepsFrom(course, pc) : [];
      if (kind === 'run' && !steps.length && it.km > 0) steps = [{ reps: 1, dist: Math.round(it.km / 1.609344 * 100) / 100, unit: 'mi', zone: 'E' }];
      const n = order.has(it.date) ? order.get(it.date) : rows.filter(p => p.date === it.date).length; order.set(it.date, n + 1);
      const data = P().rowFor({ kind, date: it.date, title: it.name, notes: notes.slice(0, 500), steps, order: n }, pc);
      if (kind !== 'run' && it.min) data.planned_min = Math.round(it.min);
      Object.assign(data, { coros_id: it.id, coros_date: it.date, coros_src: 1, ...(it.fromPlan ? { coros_plan: 1 } : {}), ...(ro ? { coros_ro: 1 } : {}) }); data.coros_hash = hashOf(data);
      const id = P().newId(); if (await P().write((db, uid) => db.doc(P().wPath(uid, id)).set(data))) { linked.set(key, data); added++; }
    }
    if (!added && !linkedNow) return { ok: true, message: '' };
    return { ok: true, message: 'Brought in ' + (added + linkedNow) + ' workout' + (added + linkedNow === 1 ? '' : 's') + ' from your COROS calendar.' };
  }
  // Bodyweight from the COROS profile, kept as a dated log (settings.bw_log) so lifts can be scored with the weight of their day.
  // A new entry is added when the weight changes, or once a week to confirm it.
  async function pullWeight() {
    try {
      const m = txt(await call('queryUserInfo', {})).match(/Weight:\s*([\d.]+)\s*(kg|lb)/i); if (!m) return;
      const lb = Math.round(+m[1] * (/kg/i.test(m[2]) ? 2.20462 : 1) * 10) / 10; if (!(lb > 60 && lb < 600)) return;
      const d = P().todayISO(); const log = ((GriffinStore.settings().bw_log) || []).filter(x => x && x.date !== d); const last = log[log.length - 1];
      if (last && Math.abs(last.lb - lb) < 0.05 && Date.parse(d) - Date.parse(last.date) < 7 * 864e5) return;
      log.push({ date: d, lb, src: 'coros' }); log.sort((a, b) => a.date.localeCompare(b.date));
      GriffinStore.saveSettings({ bw_log: log.slice(-730) });
    } catch (e) { console.warn('coros weight', e); }
  }
  // The day of this device's last successful check, so the calendar can tell "not synced yet" from "missed".
  const okKey = () => 'griffin-coros-ok' + uidKey().slice(13);
  const checked = () => { try { return localStorage.getItem(okKey()) || ''; } catch (e) { return ''; } };
  // When this device last finished a check, for "Synced 4 min ago" in the header.
  const atKey = () => 'griffin-coros-at' + uidKey().slice(13);
  const syncedAt = () => { try { return +localStorage.getItem(atKey()) || 0; } catch (e) { return 0; } };
  async function refreshSafe() {
    for (let i = 0; ; i++) {
      try { return await refresh(); }
      catch (e) { if (!e || e.code !== 'changed') { console.error('coros refresh', e); return { ok: false, message: 'The refresh stopped: ' + String((e && e.message) || e).slice(0, 160) + '. Try again.' }; } if (i >= 2) return { ok: false, message: 'Your data is changing on another device. Try again in a minute.' }; }
    }
  }
  // One refresh at a time: the button, the automatic check and the first check after connecting share the one that is running,
  // and a second tab waits its turn, then starts from what the first one saved.
  let running = null;
  function refreshAll() {
    if (!running) { const go = () => refreshOnce(); running = (navigator.locks ? navigator.locks.request('griffin-coros-refresh', go) : go()).finally(() => { running = null; paintSync(); }); paintSync(); }
    return running;
  }
  async function refreshOnce() {
    const r = await refreshSafe(); if (r.ok) { try { localStorage.setItem(atKey(), String(Date.now())); } catch (e) {} }
    if (r.ok && checked() !== P().todayISO()) { try { localStorage.setItem(okKey(), P().todayISO()); } catch (e) {} window.dispatchEvent(new Event('griffin-data')); }
    let s = { ok: true, message: '' }; try { s = await pullSchedule(); } catch (e) { console.warn('coros schedule', e); }
    await pullWeight();
    return { ok: r.ok && s.ok, message: [r.message, s.message].filter(Boolean).join(' ') };
  }

  // ---- auto-sync: planned runs from today to 90 days out go to COROS on their own ----
  // A run is sent when it's new, or re-sent when its date, title, notes or steps change. Runs one at a time, a few seconds after changes settle.
  const isRun = p => (p.kind || 'run') === 'run' || p.kind === 'race';
  const needs = p => isRun(p) && p.id && !+p.coros_plan && !+p.coros_ro && window90(p.date) && P().parseSteps(p.steps).length && (!p.coros_hash || p.coros_hash !== hashOf(p) || p.coros_date !== p.date) && !P().ranAlready(p);
  let syncT = null, syncing = false; const tried = new Map(); // id+hash -> time of last failure (retry after 10 min)
  const pending = () => { const D = dash.data('plan'); return ((D && D.data) || []).filter(needs).filter(p => { const k = p.id + ':' + hashOf(p); const t = tried.get(k); return !t || Date.now() - t > 6e5; }); };
  function scheduleSync(ms) { if (!load() || !window.Plan) return; clearTimeout(syncT); syncT = setTimeout(sync, ms == null ? 1500 : ms); }
  async function sync() {
    if (syncing || !load() || navigator.onLine === false) return; const list = pending(); if (!list.length) return;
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
  window.addEventListener('online', () => { if (load()) scheduleSync(5000); });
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
    try { const r = await refreshAll(); if (r && r.message && !/^Up to date\. Nothing new on COROS since [^.]*\.$/.test(r.message) && window.RF && RF.toast) RF.toast(r.message); } catch (e) { console.warn('auto pull', e); } finally { pulling = false; }
  }
  setTimeout(autoPull, 4000);

  // ---- UI: sync status in the header; Connect / Disconnect in Settings > Connections ----
  let msgT = null; const flash = t => { document.querySelectorAll('.cx-msg').forEach(m => { m.textContent = t || ''; }); clearTimeout(msgT); if (/^(Up to date|\d+ runs? synced)/.test(t || '')) msgT = setTimeout(() => flash(''), 8000); };
  const doConnect = async e => { const b = e.currentTarget; b.disabled = true; try { await connect(); } catch (er) { flash('COROS: ' + (er.message || er)); b.disabled = false; } };
  const ago = t => { const m = Math.floor((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.floor(m / 60) + ' h ago' : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
  function paintSync() {
    const bar = document.getElementById('sync-bar'); if (!bar) return;
    if (!load()) { bar.replaceChildren(h('button', { class: 'sync-btn', type: 'button', text: 'Connect watch', onclick: () => window.RF && window.RF.show('integrations') })); return; }
    const t = syncedAt(), say = running ? 'Syncing\u2026' : t ? 'Synced ' + ago(t) : 'Not synced yet'; let b = bar.querySelector('.sync-on');
    if (!b) { b = h('button', { class: 'sync-btn sync-on', type: 'button', onclick: async () => { flash('Checking COROS\u2026'); const r = await refreshAll(); flash(r.message); } }); bar.replaceChildren(b); }
    b.disabled = !!running; b.replaceChildren(h('span', { text: say }), h('i', { class: 'sync-ic', 'aria-hidden': 'true', text: '\u21bb' })); b.title = 'Refresh from COROS'; b.setAttribute('aria-label', say + '. Refresh from COROS');
  }
  setInterval(paintSync, 30000);
  function paintHeader() {
    const on = !!load(); paintSync();
    const card = document.getElementById('int-coros');
    if (card) {
      const st = card.querySelector('.int-st'), act = card.querySelector('.int-act');
      st.textContent = on ? (cloudRef() ? 'Connected on all your devices' : 'Connected on this device') : 'Not connected'; st.className = 'int-st' + (on ? ' ok' : '');
      act.replaceChildren(...(on ? [h('button', { class: 'tb-btn', type: 'button', text: 'Refresh now', onclick: async e => { const b = e.currentTarget; b.disabled = true; flash('Checking COROS…'); const r = await refreshAll(); flash(r.message); b.disabled = false; } }), h('button', { class: 'tb-btn', type: 'button', text: 'Disconnect', title: 'Forget the COROS sign-in', onclick: () => { store(null); session = null; ready = null; delete window.Coros; paintHeader(); flash('Disconnected. Your data in Griffin stays.'); } })]
        : [h('button', { class: 'tb-btn primary', type: 'button', text: 'Connect COROS', onclick: doConnect })]), h('span', { class: 'cx-msg', 'aria-live': 'polite' }));
    }
    if (on) { window.Coros = { push, strength, refresh: refreshAll, pullSchedule, forget, call, auto: true, synced: p => !!(p && p.coros_hash && p.coros_hash === hashOf(p)) }; scheduleSync(1500); }
    else delete window.Coros;
  }
  (async () => {
    if (window.GriffinStore && GriffinStore.ready) { try { await GriffinStore.ready(); } catch (e) {} }
    try { await settleStored(); } catch (e) { console.warn('settle miles', e); }
    const back = await finishRedirect();
    if (!back) await adopt();
    paintHeader(); if (back) { flash('COROS connected. Checking for new activities…'); const r = await refreshAll(); flash(r.message); window.dispatchEvent(new Event('rf-tab')); }
  })();
  window.GriffinCoros = { connect, call, refresh: refreshAll, pullSchedule, push, parseRecords, parseSchedule, stepsFrom, text: txt, connected: () => !!load(), checked };
})();
