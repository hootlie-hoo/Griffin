// Backups: everything you typed (plan, lift logs, templates, favorites, races, profile, Season plan, lifting CSVs) as one JSON file.
// Reminder: weekly in this-device-only mode, monthly when signed in (data already lives in the account).
//  - With a Google OAuth client ID set (Settings > Backup), it uploads to your Google Drive (drive.file scope: Griffin only sees files it made).
//  - Without one, it opens the share sheet (on iPhone: Save to Files > Google Drive) or downloads the file.
(function () {
  const { h } = window.RF;
  const LKEY = 'griffin-backup-last';
  const S = () => GriffinStore.settings();
  const last = () => localStorage.getItem(LKEY) || '';
  const mark = how => { localStorage.setItem(LKEY, new Date().toISOString()); localStorage.setItem(LKEY + '-how', how); window.dispatchEvent(new Event('griffin-backup')); };
  const clientId = () => (S().gdrive_client_id || (window.GriffinConfig || {}).googleClientId || '').trim();
  const fname = () => 'Griffin backup (' + new Date().toISOString().slice(0, 10) + ').json';

  const DS = ['runs', 'reps', 'daily', 'races', 'blocks', 'marathon_splits', 'activities', 'lifts', 'lift_legs', 'wellness'];
  async function payload() {
    const s = { ...S() }; delete s.ai;
    let plan = GriffinStore.exportPlan();
    if (GriffinStore.cloud) { plan = {}; const base = 'data/users/' + GriffinStore.uid + '/'; for (const c of ['plan/workouts', 'plan/weeks', 'lift/templates', 'run/favorites']) { const q = await GriffinStore.db.collection(base + c).get(); q.docs.forEach(d => { const v = { ...d.data() }; if (v._del) return; delete v._u; plan[base + c + '/' + d.id] = v; }); } for (const d of ['paces', 'prefs_liftlib', 'season']) { const g = await GriffinStore.db.doc(base + d).get(); if (g.exists) plan[base + d] = g.data(); } }
    const out = { app: 'griffin', version: 3, saved: new Date().toISOString(), settings: s, plan };
    for (const k of DS) { const v = await GriffinStore.get('ds:' + k); if (Array.isArray(v) && v.length) out[k] = v; }
    return out;
  }
  const blob = async () => new Blob([JSON.stringify(await payload())], { type: 'application/json' });

  // ---- Google Drive ----
  let gis = null, token = null, tokenExp = 0;
  const loadGis = () => gis || (gis = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = () => res(window.google); s.onerror = () => rej(new Error('Could not load Google sign-in')); document.head.appendChild(s); }));
  async function getToken() {
    if (token && Date.now() < tokenExp - 60e3) return token;
    if (!clientId() && window.GriffinCloud && GriffinCloud.state.user) { token = await GriffinCloud.driveToken(); tokenExp = Date.now() + 3300e3; if (!token) throw new Error('Google did not grant Drive access'); return token; }
    const g = await loadGis();
    return new Promise((res, rej) => {
      const tc = g.accounts.oauth2.initTokenClient({ client_id: clientId(), scope: 'https://www.googleapis.com/auth/drive.file', callback: r => { if (r && r.access_token) { token = r.access_token; tokenExp = Date.now() + (+r.expires_in || 3600) * 1000; res(token); } else rej(new Error((r && r.error) || 'Google sign-in was cancelled')); }, error_callback: e => rej(new Error((e && e.message) || 'Google sign-in was cancelled')) });
      tc.requestAccessToken({ prompt: localStorage.getItem('griffin-gdrive-ok') ? '' : 'consent' });
    });
  }
  // One "Griffin Backups" folder, made once. drive.file scope only sees what Griffin created, so the search finds the folder made on any device.
  const FOLDER = 'Griffin Backups';
  async function folderId(t, fresh) {
    let id = fresh ? '' : localStorage.getItem('griffin-gdrive-folder');
    if (id) return id;
    const q = encodeURIComponent("name='" + FOLDER + "' and mimeType='application/vnd.google-apps.folder' and trashed=false");
    const s = await fetch('https://www.googleapis.com/drive/v3/files?q=' + q + '&fields=files(id)&pageSize=1', { headers: { Authorization: 'Bearer ' + t } });
    if (s.ok) { const f = ((await s.json()).files || [])[0]; if (f) id = f.id; }
    if (!id) {
      const c = await fetch('https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ name: FOLDER, mimeType: 'application/vnd.google-apps.folder' }) });
      if (!c.ok) return '';
      id = (await c.json()).id;
    }
    if (id) localStorage.setItem('griffin-gdrive-folder', id);
    return id;
  }
  async function upload(t, b, parent) {
    const meta = { name: fname(), mimeType: 'application/json' }; if (parent) meta.parents = [parent];
    const form = new FormData(); form.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' })); form.append('file', b);
    return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', { method: 'POST', headers: { Authorization: 'Bearer ' + t }, body: form });
  }
  async function toDrive() {
    const t = await getToken(); const b = await blob();
    let r = await upload(t, b, await folderId(t));
    if (r.status === 404) { localStorage.removeItem('griffin-gdrive-folder'); r = await upload(t, b, await folderId(t, true)); } // folder was deleted
    if (!r.ok) throw new Error('Drive said ' + r.status);
    localStorage.setItem('griffin-gdrive-ok', '1'); mark('drive');
    return (await r.json()).name;
  }
  // ---- share sheet / download ----
  async function toShare() {
    const f = new File([await blob()], fname(), { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: 'Griffin backup' }); mark('share'); return 'shared'; }
    const a = h('a', { href: URL.createObjectURL(f), download: f.name }); document.body.appendChild(a); a.click(); a.remove(); mark('download'); return 'downloaded';
  }
  async function backupNow() {
    if (!(clientId() || (window.GriffinCloud && GriffinCloud.state.user))) return { how: await toShare() };
    try { return { how: 'drive', name: await toDrive() }; }
    catch (e) {
      if (e && e.name === 'AbortError') throw e;
      const why = /popup|redirect|cancel|closed/i.test(String(e && (e.code || e.message))) ? 'Google sign-in window was blocked (iPhone home-screen apps block it)' : /403/.test(String(e && e.message)) ? 'Google Drive API is not switched on for this site yet' : String((e && e.message) || e);
      const how = await toShare(); return { how, why };
    }
  }

  // ---- weekly banner ----
  const cloud = () => !!(window.GriffinStore && GriffinStore.cloud); // signed in: data already lives in your account, so the extra copy is monthly
  const due = () => { const l = last(); return !l || (Date.now() - Date.parse(l)) > (cloud() ? 30 : 7) * 864e5; };
  const snoozed = () => { try { return Date.now() < +(localStorage.getItem('griffin-backup-snooze') || 0); } catch (e) { return false; } };
  const hasData = () => { try { return GriffinStore.cloud || Object.keys(GriffinStore.exportPlan() || {}).length > 0; } catch (e) { return false; } };
  const bar = h('div', { class: 'gb-bar', hidden: true, role: 'status' });
  function paintBar() {
    if (!due() || !hasData() || snoozed()) { bar.hidden = true; return; }
    const msg = h('span', { text: cloud() ? 'Your data is saved to your account. Monthly spare copy' + (last() ? ' due (last ' + new Date(last()).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ').' : '?') : last() ? 'Weekly backup due (last ' + new Date(last()).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + ').' : 'Back up your logs once a week so a cleared browser can\'t lose them.' });
    const go = h('button', { class: 'tb-btn primary', type: 'button', text: (clientId() || (window.GriffinCloud && GriffinCloud.state.user)) ? 'Back up to Drive' : 'Back up now', onclick: async () => { go.disabled = true; try { const r = await backupNow(); msg.textContent = r.how === 'drive' ? 'Saved "' + r.name + '" to Google Drive \u203a Griffin Backups.' : (r.why ? r.why + '. ' : '') + 'Backup ' + r.how + (r.how === 'shared' ? ' (pick Save to Files > Google Drive).' : '.'); setTimeout(() => { bar.hidden = true; }, 2500); } catch (e) { msg.textContent = (e && e.name === 'AbortError') ? 'Cancelled.' : 'Backup failed: ' + (e.message || e); go.disabled = false; } } });
    bar.replaceChildren(msg, go, h('button', { class: 'tb-btn', type: 'button', text: 'Later', onclick: () => { try { localStorage.setItem('griffin-backup-snooze', String(Date.now() + 7 * 864e5)); } catch (e) {} bar.hidden = true; } }));
    bar.hidden = false;
  }
  const nav = document.querySelector('.rf-nav'); if (nav) nav.parentNode.insertBefore(bar, nav);
  window.addEventListener('griffin-backup', paintBar); setTimeout(paintBar, 1500);

  // ---- settings section ----
  function section() {
    const st = h('p', { class: 'rf-note' }); const upd = () => { st.textContent = last() ? 'Last backup ' + new Date(last()).toLocaleString() + ' (' + (localStorage.getItem(LKEY + '-how') || '') + ').' : 'No backup yet.'; };
    upd(); window.addEventListener('griffin-backup', upd);
    const cid = h('input', { type: 'text', value: S().gdrive_client_id || '', placeholder: 'xxxxxxxx.apps.googleusercontent.com', autocomplete: 'off', style: 'width:100%' });
    const msg = h('p', { class: 'rf-note' });
    return h('div', { class: 'gb-sec' },
      h('h4', { text: 'Weekly backup to Google Drive' }),
      h('p', { class: 'rf-note', text: 'Griffin reminds you weekly (monthly when signed in, since your data is already saved to your account). Signed in with Google, one tap saves a dated backup file to a Griffin Backups folder in your Drive (Google asks once to let Griffin create files there). Not signed in, it uses the client ID below if set, otherwise your share sheet (on iPhone choose Save to Files, then Google Drive).' }),
      h('label', { class: 'cal-fl' }, 'Google OAuth client ID (optional)', cid),
      h('details', null, h('summary', { text: 'How to get a client ID (5 minutes, once)' }), h('ol', { class: 'rf-note' },
        h('li', { text: 'Go to console.cloud.google.com, create a project, and enable the Google Drive API.' }),
        h('li', { text: 'OAuth consent screen: External, add yourself as a test user.' }),
        h('li', { text: 'Credentials > Create credentials > OAuth client ID > Web application. Add this site\'s address (e.g. https://your-domain.com) under Authorized JavaScript origins.' }),
        h('li', { text: 'Paste the client ID here and save.' }))),
      h('div', { class: 'cal-acts left' },
        h('button', { class: 'tb-btn', type: 'button', text: 'Save client ID', onclick: () => { GriffinStore.saveSettings({ gdrive_client_id: cid.value.trim() }); token = null; msg.textContent = cid.value.trim() ? 'Saved. Tap Back up now to connect Drive.' : 'Cleared. Backups use the share sheet.'; paintBar(); } }),
        h('button', { class: 'tb-btn primary', type: 'button', text: 'Back up now', onclick: async () => { msg.textContent = 'Working…'; try { const r = await backupNow(); msg.textContent = r.how === 'drive' ? 'Saved "' + r.name + '" to Google Drive \u203a Griffin Backups.' : (r.why ? r.why + '. ' : '') + 'Backup ' + r.how + (r.how === 'shared' ? ' (pick Save to Files > Google Drive).' : '.'); } catch (e) { msg.textContent = (e && e.name === 'AbortError') ? 'Cancelled.' : 'Backup failed: ' + (e.message || e); } } })),
      st, msg);
  }
  window.GriffinBackup = { backupNow, section, payload, paintBar };
})();
