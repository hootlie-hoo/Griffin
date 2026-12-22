// Accounts: sign in with Google (Firebase Auth) and keep each person's data in their own Firestore space
// at data/users/{uid}/... (locked to that user by firestore.rules). Turned on by GriffinConfig.firebase.
// Without that config Griffin runs local-only (self-hosted copies). On the public site everyone signs in and accepts the
// current terms (GriffinConfig.legal.version) before any data is loaded or synced. "This device only" is kept for local
// development (localhost) only.
(function () {
  const cfg = (window.GriffinConfig || {}).firebase;
  const V = '10.14.1';
  const MODE = 'griffin-mode'; // 'local' = user chose no account (localhost only)
  const DEV = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const LOCAL = () => DEV && localStorage.getItem(MODE) === 'local';
  const LEGAL = (window.GriffinConfig || {}).legal || {};
  const TERMS_V = LEGAL.version || '1';
  const PENDING = 'griffin-terms-pending'; // set when the box is ticked on the sign-in card, written to the account after sign-in
  const state = { enabled: !!(cfg && cfg.apiKey), user: null, fs: null, auth: null, needsTerms: false, stage: 'files', offline: false, persist: false, changed: false };
  const consentRef = uid => state.fs.doc('data/users/' + uid + '/prefs_consent');
  // Which account's copy this browser holds, once that account has accepted the current terms here. js/dash.js shows that copy
  // straight away, before sign-in answers, and offline use opens from it.
  const KNOWN = 'griffin-terms-ok', OPEN_OFFLINE = 'griffin-open-offline', PULLED = 'griffin-last-copy';
  const device = () => { if (!state.enabled || LOCAL()) return null; const uid = localStorage.getItem('griffin-owner'); return uid && localStorage.getItem(KNOWN) === uid + ':' + TERMS_V && localStorage.getItem(PULLED) ? uid : null; };
  const openOffline = () => { sessionStorage.setItem(OPEN_OFFLINE, '1'); location.reload(); };
  const askedOffline = !!sessionStorage.getItem(OPEN_OFFLINE);
  async function recordConsent(uid) {
    await consentRef(uid).set({ version: TERMS_V, at: new Date().toISOString(), terms: true, privacy: true, health: true, age: true });
    sessionStorage.removeItem(PENDING);
  }
  // The SDK is served from Griffin's own address, so a network that blocks Google's file host can't stop the page from starting.
  const SDK = f => 'js/vendor/firebase/firebase-' + f + '-compat.js?v=' + V;
  const load = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + src)); document.head.appendChild(s); });

  const ready = (async () => {
    if (!state.enabled || LOCAL()) return null;
    try {
      await load(SDK('app'));
      await Promise.all([load(SDK('auth')), load(SDK('firestore'))]);
      state.stage = 'account';
      firebase.initializeApp(cfg);
      state.auth = firebase.auth(); state.fs = firebase.firestore();
      stampWrites();
      try { await state.fs.enablePersistence({ synchronizeTabs: true }); state.persist = true; } catch (e) { /* private mode or another tab: online only */ }
      try { await state.auth.getRedirectResult(); } catch (e) { console.warn(e); }
      const user = await new Promise(res => { const off = state.auth.onAuthStateChanged(u => { off(); res(u); }); });
      if (!user) return null;
      state.user = user; state.stage = 'data';
      // Terms first: nothing is read from or written to the account's data until the current version is accepted.
      if (sessionStorage.getItem(PENDING) === TERMS_V) await recordConsent(user.uid);
      const known = device() === user.uid;
      // No connection, or the person chose the copy on this device: open it now and send changes later.
      if (known && (navigator.onLine === false || askedOffline)) { state.offline = true; GriffinStore.useCloud(state.fs, user.uid); return user; }
      if (!await accepted(user.uid, known)) { state.needsTerms = true; return null; }
      GriffinStore.useCloud(state.fs, user.uid);
      await pull(user.uid);
      return user;
    } catch (e) { console.error('Griffin cloud', e); state.error = String(e.message || e); return null; }
  })();

  // `live`: ask the server and fail when it can't be reached, instead of answering from Firestore's own offline cache.
  async function accepted(uid, live) {
    const c = await (live ? consentRef(uid).get({ source: 'server' }) : consentRef(uid).get());
    const ok = c.exists && (c.data() || {}).version === TERMS_V;
    if (ok) localStorage.setItem(KNOWN, uid + ':' + TERMS_V); else localStorage.removeItem(KNOWN);
    return ok;
  }
  // Working offline: Firestore holds the changes and sends them itself. Once the account answers, bring its data down too.
  let trying = false;
  async function comeBack() {
    if (!state.offline || trying || navigator.onLine === false) return; trying = true;
    try {
      if (!await accepted(state.user.uid, true)) { sessionStorage.removeItem(OPEN_OFFLINE); location.reload(); return; }
      state.changed = false; await pull(state.user.uid); state.offline = false; sessionStorage.removeItem(OPEN_OFFLINE);
      if (state.changed) { window.dispatchEvent(new Event('griffin-data')); window.dispatchEvent(new Event('griffin-settings')); }
      window.dispatchEvent(new Event('griffin-online'));
    } catch (e) { console.warn('still offline', e); } finally { trying = false; }
  }
  window.addEventListener('online', comeBack); setInterval(comeBack, 60000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') comeBack(); });

  // ---- read budget: synced collections carry _u (server time of the last change) and deletes leave a tombstone (_del),
  // so js/dash.js can ask Firestore only for what changed since this browser last looked (see syncColl there). ----
  const SYNCED = ['plan/workouts', 'plan/weeks', 'lift/templates', 'run/favorites', 'nutrition/days', 'nutrition/foods'];
  let rawDeletes = false; // true only while deleting the account: real deletes, no tombstones
  const syncedColl = path => { const m = /^data\/users\/[^/]+\/(.+)\/[^/]+$/.exec(path || ''); return m && SYNCED.includes(m[1]) ? m[1] : null; };
  // Firestore answers a write only once the server has it, which offline means never. So when there is no connection (or no
  // answer in 5 seconds) a small write counts as saved once it is in this browser's own queue; Firestore sends it later, also
  // after a restart. Datasets and the terms record always wait for the server. Without that queue (a private window) it fails.
  const pause = t => new Promise(r => setTimeout(r, t));
  function sent(p, refs) {
    if (rawDeletes || !refs.length || refs.some(r => /\/(ds_[^/]*|prefs_consent)$/.test(r.path))) return p;
    let queued = false;
    p.catch(e => { console.error('write', e); if (queued && window.RF && RF.toast) RF.toast('A change you made offline was not accepted by your account: ' + String(e.code || e.message || e)); });
    const queue = pause(state.offline || navigator.onLine === false ? 0 : 5000).then(async () => {
      if (!state.persist) throw new Error('No connection, and this browser can\'t hold changes until there is one');
      try { await refs[0].get({ source: 'cache' }); } catch (e) { /* a deleted document is not in the cache */ } queued = true; // answered after the write is queued
    });
    return Promise.race([p, queue]);
  }
  function stampWrites() {
    const F = firebase.firestore, FV = F.FieldValue;
    const tell = (ref, op, data) => window.dispatchEvent(new CustomEvent('griffin-write', { detail: { coll: syncedColl(ref.path), id: ref.id, op, data } }));
    [[F.DocumentReference.prototype, false], [F.WriteBatch.prototype, true]].forEach(([P, isB]) => {
      const oSet = P.set, oUpd = P.update, oDel = P.delete;
      const run = (fn, self, ref, a) => { if (isB) { (self._refs = self._refs || []).push(ref); return fn.apply(self, a); } return sent(fn.apply(self, a), [ref]); };
      const args = (self, a) => isB ? { ref: a[0], i: 1 } : { ref: self, i: 0 };
      P.set = function (...a) {
        const { ref, i } = args(this, a); if (!syncedColl(ref.path)) return run(oSet, this, ref, a);
        const merge = !!(a[i + 1] && a[i + 1].merge); tell(ref, merge ? 'merge' : 'set', a[i]);
        a[i] = { ...a[i], _u: FV.serverTimestamp(), ...(merge ? { _del: FV.delete() } : {}) }; return run(oSet, this, ref, a);
      };
      P.update = function (...a) {
        const { ref, i } = args(this, a); if (!syncedColl(ref.path) || !a[i] || typeof a[i] !== 'object') return run(oUpd, this, ref, a);
        tell(ref, 'merge', a[i]); a[i] = { ...a[i], _u: FV.serverTimestamp() }; return run(oUpd, this, ref, a);
      };
      P.delete = function (...a) {
        const { ref } = args(this, a); if (rawDeletes || !syncedColl(ref.path)) return run(oDel, this, ref, a);
        tell(ref, 'delete'); const t = { _del: true, _u: FV.serverTimestamp() }; return run(oSet, this, ref, isB ? [ref, t] : [t]);
      };
    });
    const commit = F.WriteBatch.prototype.commit; F.WriteBatch.prototype.commit = function () { return sent(commit.call(this), this._refs || []); };
  }

  // ---- datasets: JSON strings, chunked under Firestore's 1 MiB document limit ----
  const CH = 700000;
  const dsRef = (uid, name) => state.fs.doc('data/users/' + uid + '/ds_' + name);
  async function putDs(uid, name, rows) {
    const s = JSON.stringify(rows || []); const n = Math.max(1, Math.ceil(s.length / CH)); const b = state.fs.batch();
    for (let i = 0; i < n; i++) b.set(state.fs.doc('data/users/' + uid + '/ds_' + name + '__' + i), { part: s.slice(i * CH, (i + 1) * CH) });
    const at = new Date().toISOString(); b.set(dsRef(uid, name), { chunks: n, at, rows: (rows || []).length });
    await b.commit(); try { await GriffinStore.idbSet('dsat:' + name, at); } catch (e) {}
  }
  async function getDs(uid, name, meta) {
    const m = meta || await dsRef(uid, name).get(); if (!m.exists) return null;
    const n = m.data().chunks || 1; const parts = await Promise.all(Array.from({ length: n }, (_, i) => state.fs.doc('data/users/' + uid + '/ds_' + name + '__' + i).get()));
    try { return JSON.parse(parts.map(p => (p.data() || {}).part || '').join('')); } catch (e) { return null; }
  }
  // Other devices save to the same account. A dataset is written whole, so a tab left open must not save its old copy over a
  // newer one: freshen() brings down any dataset the account holds in a newer version, current() says whether ours still matches.
  // Both read from the server, never from Firestore's own offline cache, and throw when it can't be reached.
  const metas = (uid, names) => Promise.all(names.map(async n => { const m = await dsRef(uid, n).get({ source: 'server' }); return { n, m, at: m.exists ? m.data().at || '' : '', have: await GriffinStore.idbGet('dsat:' + n) || '' }; }));
  async function freshen(uid, names) {
    let got = false;
    for (const x of await metas(uid, names)) {
      if (!x.at || x.at === x.have) continue;
      const c = await getDs(uid, x.n, x.m); if (!c) throw new Error('Could not read ' + x.n + ' from your account');
      await GriffinStore.idbSet('ds:' + x.n, c); await GriffinStore.idbSet('dsat:' + x.n, x.at); got = true;
    }
    return got;
  }
  const current = async (uid, names) => (await metas(uid, names)).every(x => !x.at || x.at === x.have);
  const DS = ['runs', 'reps', 'daily', 'races', 'blocks', 'marathon_splits', 'activities', 'lifts', 'lift_legs', 'wellness'];
  // On sign-in: cloud wins where it has data; anything only on this device is uploaded (first sign-in migrates local data).
  // Device copies (IndexedDB datasets, settings, AI key) are not per account. Remember which account they belong to,
  // so a second person signing in on the same browser never has the first person's data uploaded into their account.
  const OWNER = 'griffin-owner';
  async function wipeDevice() {
    try { await GriffinStore.clear(); } catch (e) { console.warn('clear device data', e); }
    Object.keys(localStorage).filter(k => k === 'griffin-settings' || k === OWNER || k === KNOWN || k === PULLED || k.startsWith('griffin-coros') || k === 'griffin-usda-key' || k === 'griffin-nutri-view').forEach(k => localStorage.removeItem(k));
  }
  // Brings down what changed; state.changed says whether anything did.
  async function pull(uid) {
    const owner = localStorage.getItem(OWNER), foreign = !!owner && owner !== uid;
    if (foreign) await wipeDevice();
    localStorage.setItem(OWNER, uid);
    const prefs = state.fs.doc('data/users/' + uid + '/prefs_settings'); const ps = await prefs.get();
    const local = GriffinStore.localSettings();
    if (ps.exists) { const c = JSON.parse(ps.data().json || '{}'), s = JSON.stringify({ ...c, ai: local.ai || {} }); if (s !== localStorage.getItem('griffin-settings')) { localStorage.setItem('griffin-settings', s); state.changed = true; } }
    else if (Object.keys(local).length) { const s = { ...local }; delete s.ai; await prefs.set({ json: JSON.stringify(s) }); }
    await Promise.all(DS.map(async name => {
      const m = await dsRef(uid, name).get();
      if (m.exists) {
        // Download the chunks only when the cloud copy changed since this browser last saved or fetched it.
        const at = m.data().at || ''; if (at && at === await GriffinStore.idbGet('dsat:' + name) && await GriffinStore.idbGet('ds:' + name)) return;
        const c = await getDs(uid, name, m); if (c) { await GriffinStore.idbSet('ds:' + name, c); await GriffinStore.idbSet('dsat:' + name, at); state.changed = true; }
      } else { const l = await GriffinStore.idbGet('ds:' + name); if (Array.isArray(l) && l.length) await putDs(uid, name, l); }
    }));
    const lp = GriffinStore.localPlan(); const keys = Object.keys(lp);
    if (keys.length && !foreign && !localStorage.getItem('griffin-migrated-' + uid)) {
      for (let i = 0; i < keys.length; i += 400) { const b = state.fs.batch(); keys.slice(i, i + 400).forEach(k => b.set(state.fs.doc(k.replace('data/users/local/', 'data/users/' + uid + '/')), lp[k], { merge: true })); await b.commit(); }
    }
    localStorage.setItem('griffin-migrated-' + uid, '1'); localStorage.setItem(PULLED, String(Date.now()));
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
  // Delete the account: every document in data/users/{uid} (and the synced subcollections), then the Firebase Auth user,
  // then this browser's copies. Google asks the person to sign in again first, because deleting a user needs a recent sign-in.
  // entitlements/{uid} is server-owned and cannot be removed from here; the owner removes it in the Firebase console.
  async function deleteAccount() {
    const u = state.user; if (!u || !state.fs) throw new Error('Not signed in');
    const p = new firebase.auth.GoogleAuthProvider(); p.setCustomParameters({ login_hint: u.email || '' });
    await u.reauthenticateWithPopup(p);
    const base = 'data/users/' + u.uid; const refs = [];
    for (const c of SYNCED) (await state.fs.collection(base + '/' + c).get()).docs.forEach(d => refs.push(d.ref));
    (await state.fs.collection(base).get()).docs.forEach(d => refs.push(d.ref));
    rawDeletes = true;
    try { for (let i = 0; i < refs.length; i += 400) { const b = state.fs.batch(); refs.slice(i, i + 400).forEach(r => b.delete(r)); await b.commit(); } }
    finally { rawDeletes = false; }
    await u.delete();
    await wipeDevice(); Object.keys(localStorage).filter(k => k.startsWith('griffin')).forEach(k => localStorage.removeItem(k));
    try { await state.fs.terminate(); await state.fs.clearPersistence(); } catch (e) { console.warn('clear cache', e); }
    location.reload();
  }
  function localOnly() { if (!DEV) return; localStorage.setItem(MODE, 'local'); location.reload(); }
  // Google Drive token for backups: asks once for the drive.file scope (files Griffin creates only).
  async function driveToken() {
    if (!state.user) return null;
    const p = new firebase.auth.GoogleAuthProvider(); p.addScope('https://www.googleapis.com/auth/drive.file'); p.setCustomParameters({ login_hint: state.user.email || '' });
    const r = await state.user.reauthenticateWithPopup(p); const c = r && (r.credential || firebase.auth.GoogleAuthProvider.credentialFromResult && firebase.auth.GoogleAuthProvider.credentialFromResult(r)); return c && c.accessToken;
  }

  window.GriffinCloud = { ready, state, signIn, signOut, device, deleteAccount, localOnly, putDs, freshen, current, driveToken, enabled: () => state.enabled, localMode: LOCAL };

  // ---- what to tell someone when sign-in or loading fails ----
  const BLOCKED = /network|offline|unavailable|timeout|internal-error|could not load|failed to (get|fetch)/i;
  const copyDate = () => new Date(+localStorage.getItem(PULLED)).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  // Offered wherever Griffin is stuck and this browser holds a copy.
  const offlineCopy = h => device() ? h('div', { class: 'gc-copy' }, h('strong', { text: 'On this device' }), h('p', { class: 'rf-note', text: 'Last copy: ' + copyDate() + '. You can read it and log a lift now; Griffin sends the lift when you\'re back online.' }),
    h('button', { class: 'tb-btn gc-big', type: 'button', text: 'Open offline copy', onclick: openOffline })) : null;
  const quota = e => /quota|exhausted/i.test(e);
  const tryAgain = h => h('button', { class: 'tb-btn primary gc-big', type: 'button', text: 'Try again', onclick: () => location.reload() });
  function trouble(h, err) {
    const who = state.user ? 'You are signed in as ' + (state.user.email || 'your Google account') + ', but ' : '';
    if (quota(err)) return [h('h2', { text: 'Griffin is over its daily limit' }), h('p', { class: 'rf-note', text: who + (who ? 'the' : 'The') + ' database has hit its limit for today. Nothing was changed or lost. Try again later.' }), tryAgain(h)];
    return [h('h2', { text: state.user ? 'Griffin can\'t load your data' : 'Griffin can\'t reach Google sign\u2011in' }),
      h('p', { class: 'rf-note', text: (state.user ? who + 'Google\'s servers did not answer. ' : '') + 'Your data is safe in your account. Something on this network may be blocking Google, usually a VPN, a work network or an ad blocker.' }),
      h('ol', { class: 'gc-steps' }, h('li', { text: 'Check your connection. If you use a VPN, pause it or exclude ' + location.hostname + ' and googleapis.com.' }), h('li', { text: 'Tap Try again.' })),
      tryAgain(h), offlineCopy(h), err ? h('details', { class: 'gf-help' }, h('summary', { text: 'Technical detail' }), h('p', { class: 'rf-note', text: err })) : null];
  }
  const waiting = h => [h('h2', { text: 'This is taking longer than usual' }),
    h('p', { class: 'rf-note', text: (state.stage === 'data' ? 'Griffin is still loading your data. ' : 'Griffin is still waiting for Google sign-in. ') + 'It keeps trying, and this message closes by itself when it gets through. A slow connection, a VPN, a work network or an ad blocker can cause this.' }),
    tryAgain(h), h('button', { class: 'tb-btn gc-link', type: 'button', text: 'Keep waiting', onclick: () => { if (slow) { slow.remove(); slow = null; } } }), offlineCopy(h)];
  const dialog = (h, label, kids) => h('div', { class: 'gc-gate', role: 'dialog', 'aria-modal': 'true', 'aria-label': label }, h('div', { class: 'gc-card' }, h('p', { class: 'eyebrow', text: 'Griffin' }), ...kids.filter(Boolean)));
  // This script runs before js/core.js defines RF, so wait for the page's scripts before painting anything.
  const pageReady = document.readyState === 'loading' ? new Promise(res => document.addEventListener('DOMContentLoaded', res, { once: true })) : Promise.resolve();
  // Nothing after 12 seconds: say so instead of showing "Loading" for ever. Loading carries on behind the card, which goes
  // away by itself if the account answers.
  const SLOW_MS = 12000; let slow = null, settled = false;
  if (state.enabled && !LOCAL() && !(device() && (askedOffline || navigator.onLine === false))) setTimeout(() => pageReady.then(() => { const { h } = window.RF || {}; if (settled || !h) return; slow = dialog(h, 'Griffin is still waiting', waiting(h)); document.body.appendChild(slow); }), SLOW_MS);

  // ---- header + sign-in gate ----
  ready.then(async user => {
    settled = true; await pageReady; if (slow) { slow.remove(); slow = null; }
    const top = document.getElementById('hx-actions') || document.querySelector('.hx'); const { h } = window.RF || {}; if (!top || !h) return;
    if (!state.enabled) return;
    // A failed sign-in says why on the card, not in a browser alert.
    const failed = e => { console.error('sign in', e); const m = String((e && (e.code + ' ' + e.message)) || e); if (/popup-closed|cancelled-popup/.test(m)) return; if (BLOCKED.test(m)) { document.querySelectorAll('.gc-gate').forEach(x => x.remove()); document.body.appendChild(dialog(h, 'Sign-in problem', trouble(h, m))); } else alert(e.message || m); };
    if (state.offline) {
      const bar = h('div', { class: 'gc-off', role: 'status' }, h('span', { text: 'Offline. Last copy: ' + copyDate() + '. Lifts you log are sent when you\'re back online.' }), h('button', { class: 'linkish', type: 'button', text: 'Try now', onclick: comeBack }));
      const sc = document.scrollingElement, at = sc.scrollTop; document.getElementById('top').after(bar); if (at < 5) sc.scrollTop = 0; window.addEventListener('griffin-online', () => { bar.remove(); if (window.RF && RF.toast) RF.toast('Back online. Your changes are being sent.'); }, { once: true });
    }
    const box = h('div', { class: 'gc-acct' });
    const who = user || state.user;
    if (who && !state.needsTerms) box.append(h('span', { class: 'gc-who', text: who.email || who.displayName || 'Signed in' }), h('button', { class: 'tb-btn', type: 'button', text: 'Sign out', onclick: signOut }));
    else if (!state.needsTerms) box.append(h('button', { class: 'tb-btn primary', type: 'button', text: 'Sign in with Google', onclick: () => signIn().catch(failed) }));
    top.appendChild(box);
    if (user || LOCAL()) return;
    // Sign-in or loading failed: explain it. Signing in again would not help, so the card offers Try again instead.
    if (state.error && !state.needsTerms) { document.body.appendChild(dialog(h, 'Sign-in problem', trouble(h, state.error))); return; }
    // Agreement box: links open the policy pages in a new tab; the button stays disabled until it is ticked.
    const link = (href, text) => h('a', { href, target: '_blank', rel: 'noopener', text });
    const chk = h('input', { type: 'checkbox', id: 'gc-agree' });
    const agree = h('label', { class: 'gc-agree', for: 'gc-agree' }, chk, h('span', {}, 'I am 13 or older and I agree to the ', link('terms.html', 'Terms'), ', the ', link('privacy.html', 'Privacy Policy'), ' and the ', link('health-data.html', 'Consumer Health Data Policy'), ', including Griffin storing my health and fitness data in my account.'));
    const card = h('div', { class: 'gc-card' }, h('p', { class: 'eyebrow', text: 'Griffin' }));
    const gate = h('div', { class: 'gc-gate', role: 'dialog', 'aria-modal': 'true', 'aria-label': state.needsTerms ? 'Accept the terms' : 'Sign in' }, card);
    let go;
    if (state.needsTerms) {
      card.append(h('h2', { text: 'Before you continue' }),
        h('p', { class: 'rf-note', text: 'Signed in as ' + ((state.auth && state.auth.currentUser && state.auth.currentUser.email) || 'your Google account') + '. Griffin needs your agreement to the current terms before it loads your data.' }), agree,
        go = h('button', { class: 'tb-btn primary gc-big', type: 'button', text: 'Agree and continue', disabled: true, onclick: async () => { go.disabled = true; try { await recordConsent(state.auth.currentUser.uid); location.reload(); } catch (e) { go.disabled = false; alert('Could not save your agreement: ' + (e.message || e)); } } }),
        h('button', { class: 'tb-btn gc-link', type: 'button', text: 'Sign out', onclick: signOut }));
    } else {
      card.append(h('h2', { text: 'Your training, on every device' }),
        h('p', { class: 'rf-note', text: 'Sign in with your Google account to keep your logs, plans and watch history in your own private space, synced between your phone and computer. Only you can read it.' }),
        agree,
        go = h('button', { class: 'tb-btn primary gc-big', type: 'button', text: 'Sign in with Google', disabled: true, onclick: () => { sessionStorage.setItem(PENDING, TERMS_V); signIn().catch(failed); } }),
        DEV ? h('button', { class: 'tb-btn gc-link', type: 'button', text: 'Use on this device only (local development)', onclick: localOnly }) : null);
    }
    chk.addEventListener('change', () => { go.disabled = !chk.checked; });
    document.body.appendChild(gate);
  });
})();
