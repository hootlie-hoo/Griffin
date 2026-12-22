// Small data layer: CSV files, per-viewer store rows and derived calcs, with change notifications.
window.dash = (function () {
  const FILES = { runs: 'data/runs.csv', reps: 'data/reps.csv', daily: 'data/daily.csv', races: 'data/races.csv', blocks: 'data/blocks.csv', marathon_splits: 'data/splits.csv', activities: 'data/activities.csv', lifts: 'data/lifts.csv', lift_legs: 'data/lift_legs.csv', wellness: 'data/wellness.csv' };
  const STORE = { plan: { coll: 'plan/workouts' }, weeks: { coll: 'plan/weeks' }, paces: { doc: 'paces' }, liftlib: { doc: 'prefs_liftlib' }, lifttpl: { coll: 'lift/templates' }, runfav: { coll: 'run/favorites' }, nday: { coll: 'nutrition/days' }, nfoods: { coll: 'nutrition/foods' }, nprefs: { doc: 'prefs_nutrition' }, season: { doc: 'season' } };
  const src = {}; const calcs = {}; const memo = {}; const subs = []; let ver = 0; let queued = false;
  Object.keys(FILES).forEach(k => { src[k] = { status: 'loading', data: [] }; });
  Object.keys(STORE).forEach(k => { src[k] = { status: 'loading', data: [] }; });
  const emit = () => { ver++; Object.keys(memo).forEach(k => delete memo[k]); if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); }); };
  // Datasets live in the browser (IndexedDB), written by the importer. Reload them whenever an import finishes.
  let out = false; // signed out while the device copy was being read
  const loadNow = () => Promise.all(Object.keys(FILES).map(k => GriffinStore.get('ds:' + k).then(rows => { const r = Array.isArray(rows) && !out ? rows : []; r.columns = r.length ? Object.keys(r[0]) : []; src[k] = { status: 'ok', data: r, columns: r.columns }; }).catch(() => { src[k] = { status: 'ok', data: [] }; }))).then(emit);
  const loadAll = () => GriffinStore.ready().then(loadNow);
  // The account's copy on this device shows at once. When sign-in answers, load again only if something newer came down.
  const Cl = window.GriffinCloud, early = Cl ? Cl.device() : null;
  if (!early) loadAll();
  else {
    loadNow();
    Object.entries(STORE).forEach(([k, s]) => GriffinStore.idbGet((s.coll ? 'sync:' : 'doc:') + (s.coll || k)).then(C => {
      if (out || !C || C.uid !== early || src[k].status !== 'loading') return; src[k] = { status: 'ok', data: s.coll ? C.docs.filter(d => !d._del) : C.data }; emit();
    }).catch(() => {}));
    GriffinStore.ready().then(u => {
      if (u) { if (Cl.state.changed) { window.dispatchEvent(new Event('griffin-settings')); return loadNow(); } return; }
      if (!Cl.state.error) { out = true; Object.keys(src).forEach(k => { src[k] = { status: 'ok', data: [] }; }); emit(); } // signed out, or new terms to accept: show nothing
    });
  }
   window.addEventListener('griffin-data', loadAll); window.addEventListener('griffin-settings', () => emit());
  let uidP = null;
  const ctx = () => { if (!uidP) uidP = GriffinStore.ready().then(() => ({ db: GriffinStore.db, uid: GriffinStore.uid })); return uidP; };
  // Signed in, collections sync by change time: this browser keeps its own copy (IndexedDB) and Firestore sends only the
  // documents changed since the last visit (writes are stamped with _u in js/cloud.js), so a page load costs a few reads
  // instead of one per document. A full re-read runs once a week per browser as a safety net.
  const NUTRI = !!(((window.GriffinConfig || {}).features || {}).nutrition);
  const SYNC_V = 1, FULL_EVERY = 7 * 864e5, OVERLAP = 6e4; const live = {};
  const ms = v => v && typeof v.toMillis === 'function' ? v.toMillis() : (typeof v === 'number' ? v : 0);
  const publish = k => { src[k] = { status: 'ok', data: [...live[k].docs.values()].filter(d => !d._del) }; emit(); };
  function syncColl(c, k, coll, err) {
    const key = 'sync:' + coll; const ref = c.db.collection('data/users/' + c.uid + '/' + coll);
    const L = live[k] = { docs: new Map(), at: 0, fullAt: 0 }; let t = 0;
    const save = () => { clearTimeout(t); t = setTimeout(() => GriffinStore.idbSet(key, { v: SYNC_V, uid: c.uid, at: L.at, fullAt: L.fullAt, docs: [...L.docs.values()] }).catch(() => {}), 800); };
    L.save = save; const take = d => { const x = { id: d.id, ...d.data() }; x._u = ms(x._u); if (x._u > L.at) L.at = x._u; L.docs.set(d.id, x); };
    (async () => {
      const C = await GriffinStore.idbGet(key).catch(() => null);
      if (C && C.v === SYNC_V && C.uid === c.uid && (GriffinCloud.state.offline || Date.now() - C.fullAt < FULL_EVERY)) { C.docs.forEach(x => L.docs.set(x.id, x)); L.at = C.at; L.fullAt = C.fullAt; publish(k); }
      else { const snap = await ref.get({ source: 'server' }); // never from Firestore's partial offline cache
        L.docs.clear(); L.at = 0; snap.docs.forEach(take); L.fullAt = Date.now(); publish(k); save(); }
      ref.where('_u', '>', firebase.firestore.Timestamp.fromMillis(Math.max(0, L.at - OVERLAP))).onSnapshot(snap => {
        let n = 0; snap.docChanges().forEach(ch => { if (ch.type !== 'removed') { take(ch.doc); n++; } }); if (n) { publish(k); save(); }
      }, err);
    })().catch(err);
  }
  // Own writes show at once (a pending server time does not match the change-time query until Firestore confirms it).
  window.addEventListener('griffin-write', e => {
    const { coll, id, op, data: d } = e.detail || {}; const k = Object.keys(live).find(x => STORE[x].coll === coll); if (!k) return;
    const L = live[k], prev = L.docs.get(id);
    if (op === 'delete') L.docs.delete(id); else L.docs.set(id, { ...(op === 'merge' && prev ? prev : {}), ...d, id });
    publish(k); L.save();
  });
  ctx().then(c => {
    if (early && !GriffinStore.cloud) return; // no account yet: the block above decides what shows
    if (!c) { Object.keys(STORE).forEach(k => { src[k] = { status: 'ok', data: [], offline: true }; }); emit(); return; }
    Object.entries(STORE).forEach(([k, s]) => {
      const base = 'data/users/' + c.uid + '/';
      const err = e => { if (e) console.error('sync ' + k, e); src[k] = { status: 'ok', data: src[k].data || [], stale: true }; emit(); };
      if (GriffinStore.cloud && !NUTRI && (k === 'nfoods' || k === 'nprefs')) { src[k] = { status: 'ok', data: [] }; return; } // Nutrition tab is off
      if (k === 'season' && !(((window.GriffinConfig || {}).features || {}).season)) { src[k] = { status: 'ok', data: [] }; return; } // Season tab is off
      if (s.coll && GriffinStore.cloud) syncColl(c, k, s.coll, err);
      else if (s.coll) c.db.collection(base + s.coll).onSnapshot(snap => { src[k] = { status: 'ok', data: snap.docs.map(d => ({ id: d.id, ...d.data() })) }; emit(); }, err);
      else c.db.doc(base + s.doc).onSnapshot(d => {
        if (!d.exists && d.metadata && d.metadata.fromCache && src[k].data.length) return; // offline and not in Firestore's cache: keep our copy
        src[k] = { status: 'ok', data: d.exists ? [{ id: d.id, ...d.data() }] : [] }; emit(); if (GriffinStore.cloud) GriffinStore.idbSet('doc:' + k, { uid: c.uid, data: src[k].data }).catch(() => {});
      }, err);
    });
  }).catch(() => { Object.keys(STORE).forEach(k => { src[k] = { status: 'ok', data: [], offline: true }; }); emit(); });

  function data(id) {
    if (src[id]) return src[id];
    const c = calcs[id]; if (!c) return { status: 'missing', data: [] };
    if (memo[id]) return memo[id];
    const ins = c.inputs.map(data);
    let out;
    if (ins.some(x => x.status === 'error')) out = { status: 'error', data: null };
    else if (ins.some(x => x.status !== 'ok')) out = { status: 'loading', data: null };
    else { try { out = { status: 'ok', data: c.fn(...ins.map(x => x.data)) }; } catch (e) { console.error('calc ' + id, e); out = { status: 'error', data: null, message: String(e) }; } }
    memo[id] = out; return out;
  }
  const palette = ['var(--c0)', 'var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)'];
  return {
    data, ctx, version: () => ver,
    calc: (id, def) => { calcs[id] = def; },
    onData: fn => { subs.push(fn); try { fn(); } catch (e) { console.error(e); } },
    colors: palette,
    setLink: id => { try { history.replaceState(null, '', '#' + id); } catch (e) {} },
    touch: emit
  };
})();
