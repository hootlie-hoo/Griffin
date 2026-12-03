// Small data layer: CSV files, per-viewer store rows and derived calcs, with change notifications.
window.dash = (function () {
  const FILES = { runs: 'data/runs.csv', reps: 'data/reps.csv', daily: 'data/daily.csv', races: 'data/races.csv', blocks: 'data/blocks.csv', marathon_splits: 'data/splits.csv', activities: 'data/activities.csv', lifts: 'data/lifts.csv', lift_legs: 'data/lift_legs.csv', wellness: 'data/wellness.csv' };
  const STORE = { plan: { coll: 'plan/workouts' }, weeks: { coll: 'plan/weeks' }, paces: { doc: 'paces' }, liftlib: { doc: 'prefs_liftlib' }, lifttpl: { coll: 'lift/templates' }, runfav: { coll: 'run/favorites' }, nday: { coll: 'nutrition/days' }, nfoods: { coll: 'nutrition/foods' }, nprefs: { doc: 'prefs_nutrition' } };
  const src = {}; const calcs = {}; const memo = {}; const subs = []; let ver = 0; let queued = false;
  Object.keys(FILES).forEach(k => { src[k] = { status: 'loading', data: [] }; });
  Object.keys(STORE).forEach(k => { src[k] = { status: 'loading', data: [] }; });
  const emit = () => { ver++; Object.keys(memo).forEach(k => delete memo[k]); if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; subs.forEach(fn => { try { fn(); } catch (e) { console.error(e); } }); }); };
  // Datasets live in the browser (IndexedDB), written by the importer. Reload them whenever an import finishes.
  const loadAll = () => GriffinStore.ready().then(() => Promise.all(Object.keys(FILES).map(k => GriffinStore.get('ds:' + k).then(rows => { const r = Array.isArray(rows) ? rows : []; r.columns = r.length ? Object.keys(r[0]) : []; src[k] = { status: 'ok', data: r, columns: r.columns }; }).catch(() => { src[k] = { status: 'ok', data: [] }; })))).then(emit);
  loadAll(); window.addEventListener('griffin-data', loadAll); window.addEventListener('griffin-settings', () => emit());
  let uidP = null;
  const ctx = () => { if (!uidP) uidP = GriffinStore.ready().then(() => ({ db: GriffinStore.db, uid: GriffinStore.uid })); return uidP; };
  ctx().then(c => {
    if (!c) { Object.keys(STORE).forEach(k => { src[k] = { status: 'ok', data: [], offline: true }; }); emit(); return; }
    Object.entries(STORE).forEach(([k, s]) => {
      const base = 'data/users/' + c.uid + '/';
      const timer = 0;
      const err = () => { clearTimeout(timer); src[k] = { status: 'ok', data: src[k].data || [], stale: true }; emit(); };
      if (s.coll) c.db.collection(base + s.coll).onSnapshot(snap => { clearTimeout(timer); src[k] = { status: 'ok', data: snap.docs.map(d => ({ id: d.id, ...d.data() })) }; emit(); }, err);
      else c.db.doc(base + s.doc).onSnapshot(d => { clearTimeout(timer); src[k] = { status: 'ok', data: d.exists ? [{ id: d.id, ...d.data() }] : [] }; emit(); }, err);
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
