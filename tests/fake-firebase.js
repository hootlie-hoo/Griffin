// A small in-memory stand-in for the Firebase SDK, used only by the tests. It covers the calls Griffin makes.
// window.__fb (set before the page loads) = { user: {uid, email} | null, docs: {path: data}, hang: bool, fail: 'message', popup: 'code' }
(function () {
  const F = window.__fb || {}; const docs = window.__docs = F.docs || {}; const subs = []; window.__reads = 0; window.__writes = [];
  const DEL = { __op: 'delete' }, NOW = { __op: 'now' };
  const clean = (d, old) => { const o = { ...(old || {}) }; for (const k in d) { if (d[k] === DEL) delete o[k]; else o[k] = d[k] === NOW ? { toMillis: () => Date.now() } : d[k]; } return o; };
  const fire = () => setTimeout(() => subs.forEach(f => f()), 0);
  const gate = async () => { if (F.hang) await new Promise(() => {}); if (F.fail) throw Object.assign(new Error(F.fail), { code: F.fail }); };
  const snap = p => ({ id: p.split('/').pop(), ref: new DocumentReference(p), exists: p in docs, data: () => docs[p], metadata: {} });
  class DocumentReference {
    constructor(p) { this.path = p; this.id = p.split('/').pop(); }
    async get(o) { if (o && o.source === 'cache') return snap(this.path); window.__reads++; await gate(); return snap(this.path); }
    async set(d, o) { await gate(); docs[this.path] = clean(d, o && o.merge ? docs[this.path] : null); window.__writes.push(this.path); fire(); }
    async update(d) { await gate(); docs[this.path] = clean(d, docs[this.path]); window.__writes.push(this.path); fire(); }
    async delete() { await gate(); delete docs[this.path]; window.__writes.push(this.path); fire(); }
    onSnapshot(o, n) { const next = typeof o === 'function' ? o : n; const f = () => F.hang || F.fail || next(snap(this.path)); subs.push(f); setTimeout(f, 0); return () => subs.splice(subs.indexOf(f), 1); }
  }
  class WriteBatch {
    constructor() { this.q = []; }
    set(r, d, o) { this.q.push(() => { docs[r.path] = clean(d, o && o.merge ? docs[r.path] : null); window.__writes.push(r.path); }); return this; }
    update(r, d) { this.q.push(() => { docs[r.path] = clean(d, docs[r.path]); window.__writes.push(r.path); }); return this; }
    delete(r) { this.q.push(() => { delete docs[r.path]; window.__writes.push(r.path); }); return this; }
    async commit() { await gate(); this.q.forEach(f => f()); fire(); }
  }
  class Coll {
    constructor(p) { this.path = p; }
    _s() { const ds = Object.keys(docs).filter(k => k.slice(0, k.lastIndexOf('/')) === this.path).map(snap); return { docs: ds, size: ds.length, empty: !ds.length, metadata: {}, forEach: f => ds.forEach(f), docChanges: () => ds.map(doc => ({ type: 'added', doc })) }; }
    where() { return this; } orderBy() { return this; } limit() { return this; }
    async get() { window.__reads++; await gate(); return this._s(); }
    onSnapshot(o, n) { const next = typeof o === 'function' ? o : n; const f = () => F.hang || F.fail || next(this._s()); subs.push(f); setTimeout(f, 0); return () => subs.splice(subs.indexOf(f), 1); }
  }
  const fs = { doc: p => new DocumentReference(p), collection: p => new Coll(p), batch: () => new WriteBatch(), enablePersistence: async () => {}, terminate: async () => {}, clearPersistence: async () => {}, runTransaction: async fn => { await gate(); const q = []; const r = await fn({ get: x => x.get(), set: (x, d, o) => q.push(() => { docs[x.path] = clean(d, o && o.merge ? docs[x.path] : null); window.__writes.push(x.path); }) }); q.forEach(f => f()); fire(); return r; } };
  const auth = { currentUser: F.user || null, getRedirectResult: async () => null, onAuthStateChanged: f => { setTimeout(() => f(F.user || null), 0); return () => {}; }, signOut: async () => {}, signInWithPopup: async () => { throw Object.assign(new Error(F.popup || 'auth/network-request-failed'), { code: F.popup || 'auth/network-request-failed' }); }, signInWithRedirect: async () => {} };
  const firestore = () => fs; Object.assign(firestore, { DocumentReference, WriteBatch, FieldValue: { serverTimestamp: () => NOW, delete: () => DEL }, Timestamp: { fromMillis: v => ({ toMillis: () => v }), now: () => ({ toMillis: () => Date.now() }) } });
  const authF = () => auth; authF.GoogleAuthProvider = class { setCustomParameters() {} addScope() {} };
  window.firebase = { initializeApp() {}, auth: authF, firestore };
})();
