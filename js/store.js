// Local-first storage. Everything a user loads stays in their own browser:
//  - big datasets (runs, reps, daily, activities...) in IndexedDB
//  - plan, weeks, paces in a small localStorage "db" that mimics the doc / collection API the hub was written against
//  - settings (HR, races, AI provider + key) in localStorage
(function () {
  const DBN = 'griffin', ST = 'kv'; let dbp = null;
  const idb = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open(DBN, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = (mode, fn) => idb().then(db => new Promise((res, rej) => { const t = db.transaction(ST, mode); const s = t.objectStore(ST); const out = fn(s); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }));
  const get = k => tx('readonly', s => s.get(k));
  const set = (k, v) => tx('readwrite', s => { s.put(v, k); });
  const del = k => tx('readwrite', s => { s.delete(k); });
  const clear = () => tx('readwrite', s => { s.clear(); });

  // ---- settings ----
  const SKEY = 'griffin-settings';
  const settings = () => { try { return JSON.parse(localStorage.getItem(SKEY) || '{}'); } catch (e) { return {}; } };
  const saveSettings = patch => { const s = { ...settings(), ...patch }; localStorage.setItem(SKEY, JSON.stringify(s)); window.dispatchEvent(new Event('griffin-settings')); return s; };

  // ---- tiny document db for the plan ----
  const DKEY = 'griffin-db';
  const all = () => { try { return JSON.parse(localStorage.getItem(DKEY) || '{}'); } catch (e) { return {}; } };
  const subs = [];
  const notify = () => subs.forEach(s => { try { s(); } catch (e) { console.error(e); } });
  const save = m => { localStorage.setItem(DKEY, JSON.stringify(m)); setTimeout(notify, 0); };
  const parent = p => p.slice(0, p.lastIndexOf('/'));
  const db = {
    doc: path => ({
      get: async () => { const v = all()[path]; return { id: path.split('/').pop(), exists: !!v, data: () => v }; },
      set: async d => { const m = all(); m[path] = JSON.parse(JSON.stringify(d)); save(m); },
      update: async d => { const m = all(); m[path] = { ...(m[path] || {}), ...JSON.parse(JSON.stringify(d)) }; save(m); },
      delete: async () => { const m = all(); delete m[path]; save(m); },
      onSnapshot: (next) => { const fire = () => { const v = all()[path]; next({ id: path.split('/').pop(), exists: !!v, data: () => v }); }; subs.push(fire); setTimeout(fire, 0); return () => subs.splice(subs.indexOf(fire), 1); }
    }),
    collection: path => ({
      onSnapshot: (next) => { const fire = () => { const m = all(); next({ docs: Object.keys(m).filter(k => parent(k) === path).map(k => ({ id: k.split('/').pop(), data: () => m[k] })) }); }; subs.push(fire); setTimeout(fire, 0); return () => subs.splice(subs.indexOf(fire), 1); }
    })
  };
  window.addEventListener('storage', e => { if (e.key === DKEY) notify(); });

  // ---- cloud mode (js/cloud.js): same API, backed by the signed-in user's Firestore space ----
  const G = {
    // One address for the import worker. The tag is the first 10 characters of the file's SHA-256, so it changes exactly when
    // the worker does: sha256sum js/import-worker.js | cut -c1-10
    WORKER: 'js/import-worker.js?v=1de659d6fd',
    // Before changing a whole dataset: take the account's copy if another device saved a newer one. True when something came down.
    freshen: names => G.cloud && window.GriffinCloud ? window.GriffinCloud.freshen(G.uid, names) : Promise.resolve(false),
    current: names => G.cloud && window.GriffinCloud ? window.GriffinCloud.current(G.uid, names) : Promise.resolve(true),
    get, del, clear, settings, db, uid: 'local', cloud: false,
    idbGet: get, idbSet: set, localSettings: settings, localPlan: () => all(),
    set: async (k, v) => { if (k.startsWith('ds:')) await G.ready(); await set(k, v); if (G.cloud && k.startsWith('ds:') && window.GriffinCloud) { try { await window.GriffinCloud.putDs(G.uid, k.slice(3), v); } catch (e) { console.error('cloud save', e); } } },
    saveSettings: patch => { const s = saveSettings(patch); if (!G.cloud && window.GriffinCloud && GriffinCloud.device()) { G.ready().then(() => { if (G.cloud) G.saveSettings(patch); }); return s; } // changed on the device copy before sign-in answered
      if (G.cloud) { const c = { ...s }; delete c.ai; G.db.doc('data/users/' + G.uid + '/prefs_settings').set({ json: JSON.stringify(c) }).catch(e => console.error(e)); } return s; },
    useCloud: (fs, uid) => { G.db = fs; G.uid = uid; G.cloud = true; },
    exportPlan: () => { const m = all(); return Object.fromEntries(Object.entries(m).filter(([k]) => !/prefs_(garmin|coros)/.test(k))); },
    importPlan: async m => {
      // Only this account's own documents (data/users/<any>/...) are restored, re-pointed at the signed-in uid.
      // Firestore allows 500 writes per batch, so cloud restores go in batches of 400.
      m = Object.fromEntries(Object.entries(m || {}).filter(([k, v]) => /^data\/users\/[^/]+\/./.test(k) && !/prefs_(garmin|coros|consent)/.test(k) && v && typeof v === 'object'));
      if (!G.cloud) return save({ ...all(), ...m });
      const E = Object.entries(m);
      for (let i = 0; i < E.length; i += 400) { const b = G.db.batch(); E.slice(i, i + 400).forEach(([k, v]) => b.set(G.db.doc(k.replace(/^data\/users\/[^/]+\//, 'data/users/' + G.uid + '/')), v)); await b.commit(); }
    }
  };
  G.ready = () => (window.GriffinCloud ? window.GriffinCloud.ready : Promise.resolve(null));
  window.GriffinStore = G;
})();
