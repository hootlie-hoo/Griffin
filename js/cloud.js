// Accounts: sign in with Google (Firebase Auth) and keep each person's data in their own Firestore space
// at data/users/{uid}/... (locked to that user by firestore.rules). Turned on by GriffinConfig.firebase.
// Without that config, or if someone chooses "this device only", Griffin runs local-only as before.
(function () {
  const cfg = (window.GriffinConfig || {}).firebase;
  const V = '10.14.1';
  const MODE = 'griffin-mode'; // 'local' = user chose no account
  const state = { enabled: !!(cfg && cfg.apiKey), user: null, fs: null, auth: null };
  const load = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });

  const ready = (async () => {
    if (!state.enabled || localStorage.getItem(MODE) === 'local') return null;
    try {
      await load('https://www.gstatic.com/firebasejs/' + V + '/firebase-app-compat.js');
      await Promise.all([load('https://www.gstatic.com/firebasejs/' + V + '/firebase-auth-compat.js'), load('https://www.gstatic.com/firebasejs/' + V + '/firebase-firestore-compat.js')]);
      firebase.initializeApp(cfg);
      state.auth = firebase.auth(); state.fs = firebase.firestore();
      try { await state.fs.enablePersistence({ synchronizeTabs: true }); } catch (e) { /* private mode or another tab: online only */ }
      try { await state.auth.getRedirectResult(); } catch (e) { console.warn(e); }
      const user = await new Promise(res => { const off = state.auth.onAuthStateChanged(u => { off(); res(u); }); });
      if (!user) return null;
      state.user = user;
      GriffinStore.useCloud(state.fs, user.uid);
      await pull(user.uid);
      return user;
    } catch (e) { console.error('Griffin cloud', e); state.error = String(e.message || e); return null; }
  })();

  // ---- datasets: JSON strings, chunked under Firestore's 1 MiB document limit ----
  const CH = 700000;
  const dsRef = (uid, name) => state.fs.doc('data/users/' + uid + '/ds_' + name);
  async function putDs(uid, name, rows) {
    const s = JSON.stringify(rows || []); const n = Math.max(1, Math.ceil(s.length / CH)); const b = state.fs.batch();
    for (let i = 0; i < n; i++) b.set(state.fs.doc('data/users/' + uid + '/ds_' + name + '__' + i), { part: s.slice(i * CH, (i + 1) * CH) });
    b.set(dsRef(uid, name), { chunks: n, at: new Date().toISOString(), rows: (rows || []).length });
    await b.commit();
  }
  async function getDs(uid, name) {
    const m = await dsRef(uid, name).get(); if (!m.exists) return null;
    const n = m.data().chunks || 1; const parts = await Promise.all(Array.from({ length: n }, (_, i) => state.fs.doc('data/users/' + uid + '/ds_' + name + '__' + i).get()));
    try { return JSON.parse(parts.map(p => (p.data() || {}).part || '').join('')); } catch (e) { return null; }
  }
  const DS = ['runs', 'reps', 'daily', 'races', 'blocks', 'marathon_splits', 'activities', 'lifts', 'lift_legs', 'wellness'];
  // On sign-in: cloud wins where it has data; anything only on this device is uploaded (first sign-in migrates local data).
  // Device copies (IndexedDB datasets, settings, AI key) are not per account. Remember which account they belong to,
  // so a second person signing in on the same browser never has the first person's data uploaded into their account.
  const OWNER = 'griffin-owner';
  async function wipeDevice() {
    try { await GriffinStore.clear(); } catch (e) { console.warn('clear device data', e); }
    Object.keys(localStorage).filter(k => k === 'griffin-settings' || k === OWNER || k.startsWith('griffin-coros') || k === 'griffin-usda-key' || k === 'griffin-nutri-view').forEach(k => localStorage.removeItem(k));
  }
  async function pull(uid) {
    const owner = localStorage.getItem(OWNER), foreign = !!owner && owner !== uid;
    if (foreign) await wipeDevice();
    localStorage.setItem(OWNER, uid);
    const prefs = state.fs.doc('data/users/' + uid + '/prefs_settings'); const ps = await prefs.get();
    const local = GriffinStore.localSettings();
    if (ps.exists) { const c = JSON.parse(ps.data().json || '{}'); localStorage.setItem('griffin-settings', JSON.stringify({ ...c, ai: local.ai || {} })); }
    else if (Object.keys(local).length) { const s = { ...local }; delete s.ai; await prefs.set({ json: JSON.stringify(s) }); }
    for (const name of DS) {
      const c = await getDs(uid, name);
      if (c) await GriffinStore.idbSet('ds:' + name, c);
      else { const l = await GriffinStore.idbGet('ds:' + name); if (Array.isArray(l) && l.length) await putDs(uid, name, l); }
    }
    const lp = GriffinStore.localPlan(); const keys = Object.keys(lp);
    if (keys.length && !foreign && !localStorage.getItem('griffin-migrated-' + uid)) {
      for (let i = 0; i < keys.length; i += 400) { const b = state.fs.batch(); keys.slice(i, i + 400).forEach(k => b.set(state.fs.doc(k.replace('data/users/local/', 'data/users/' + uid + '/')), lp[k], { merge: true })); await b.commit(); }
    }
    localStorage.setItem('griffin-migrated-' + uid, '1');
  }

  async function signIn() {
    if (!state.enabled) return;
    localStorage.removeItem(MODE);
    if (!state.auth) { location.reload(); return; }
    const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
    try { await state.auth.signInWithPopup(p); location.reload(); }
    catch (e) { if (/popup|cancelled|blocked/i.test(e.code || '')) await state.auth.signInWithRedirect(p); else throw e; }
  }
  // Signing out removes this account's copies from the browser (datasets, settings, AI key, COROS sign-in, Firestore cache).
  async function signOut() {
    if (state.auth) await state.auth.signOut();
    await wipeDevice();
    if (state.fs) { try { await state.fs.terminate(); await state.fs.clearPersistence(); } catch (e) { console.warn('clear cache', e); } }
    location.reload();
  }
  function localOnly() { localStorage.setItem(MODE, 'local'); location.reload(); }
  // Google Drive token for backups: asks once for the drive.file scope (files Griffin creates only).
  async function driveToken() {
    if (!state.user) return null;
    const p = new firebase.auth.GoogleAuthProvider(); p.addScope('https://www.googleapis.com/auth/drive.file'); p.setCustomParameters({ login_hint: state.user.email || '' });
    const r = await state.user.reauthenticateWithPopup(p); const c = r && (r.credential || firebase.auth.GoogleAuthProvider.credentialFromResult && firebase.auth.GoogleAuthProvider.credentialFromResult(r)); return c && c.accessToken;
  }

  window.GriffinCloud = { ready, state, signIn, signOut, localOnly, putDs, driveToken, enabled: () => state.enabled };

  // ---- header + sign-in gate ----
  document.addEventListener('DOMContentLoaded', () => {});
  ready.then(user => {
    const top = document.getElementById('hx-actions') || document.querySelector('.hx'); const { h } = window.RF || {}; if (!top || !h) return;
    if (!state.enabled) return;
    const box = h('div', { class: 'gc-acct' });
    if (user) box.append(h('span', { class: 'gc-who', text: user.email || user.displayName || 'Signed in' }), h('button', { class: 'tb-btn', type: 'button', text: 'Sign out', onclick: signOut }));
    else box.append(h('button', { class: 'tb-btn primary', type: 'button', text: 'Sign in with Google', onclick: () => signIn().catch(e => alert(e.message)) }));
    top.appendChild(box);
    if (!user && localStorage.getItem(MODE) !== 'local') {
      const gate = h('div', { class: 'gc-gate', role: 'dialog', 'aria-label': 'Sign in' }, h('div', { class: 'gc-card' },
        h('p', { class: 'eyebrow', text: 'Griffin' }), h('h2', { text: 'Your training, on every device' }),
        h('p', { class: 'rf-note', text: 'Sign in with your Google account to keep your logs, plans and watch history in your own private space, synced between your phone and computer. Only you can read it.' }),
        state.error ? h('p', { class: 'rf-note cal-warn', text: 'Could not reach the sign-in service: ' + state.error }) : null,
        h('button', { class: 'tb-btn primary gc-big', type: 'button', text: 'Sign in with Google', onclick: () => signIn().catch(e => alert(e.message)) }),
        h('button', { class: 'tb-btn gc-link', type: 'button', text: 'Use on this device only, without an account', onclick: localOnly })));
      document.body.appendChild(gate);
    }
  });
})();
