// Nutrition tab: food log, weigh-ins, adaptive expenditure, goal planning and progress.
// Data lives in the signed-in person's space (or this device): nutrition/days/{date}, nutrition/foods/{id}, prefs_nutrition.
(function () {
  const { h, toast, today, addDays, monday, fmtD } = window.RF; const C = window.NutriCalc;
  const $ = id => document.getElementById(id);
  const MEALS = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
  const DIST = { flat: 'Same every day', training: 'Follow training', custom: 'Custom' };
  const st = { view: 'today', date: today(), range: 91 };
  const r0 = v => Math.round(+v || 0), r1 = v => Math.round((+v || 0) * 10) / 10;
  const fmtK = v => v == null ? '—' : r0(v).toLocaleString('en-US');
  const sgn = v => (v > 0 ? '+' : v < 0 ? '−' : '±') + Math.abs(r1(v));
  const clone = o => JSON.parse(JSON.stringify(o));
  const newId = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  // ---------- data ----------
  const days = () => (dash.data('nday').data || []);
  const dayDoc = d => days().find(x => (x.date || x.id) === d) || null;
  const prefs = () => { const p = (dash.data('nprefs').data || [])[0]; if (!p) return {}; const o = { ...p }; delete o.id; return o; };
  const foods = () => (dash.data('nfoods').data || []);
  async function put(path, val) { const c = await dash.ctx(); if (!c) throw new Error('signed out'); const base = 'data/users/' + c.uid + '/'; await c.db.doc(base + path).set(clone(val)); }
  async function del(path) { const c = await dash.ctx(); if (!c) throw new Error('signed out'); await c.db.doc('data/users/' + c.uid + '/' + path).delete(); }
  const saveDay = (d, doc) => put('nutrition/days/' + d, { ...doc, date: d }).catch(e => { console.error(e); toast("That wasn't saved. Check that you're signed in and try again."); });
  const savePrefs = p => put('prefs_nutrition', p).catch(e => { console.error(e); toast("That wasn't saved. Check that you're signed in and try again."); });
  // many docs at once (import): Firestore batches of 400, or one write on this device
  async function putMany(map) {
    const c = await dash.ctx(); if (!c) throw new Error('signed out'); const base = 'data/users/' + c.uid + '/'; const keys = Object.keys(map);
    if (GriffinStore.cloud) { for (let i = 0; i < keys.length; i += 400) { const b = c.db.batch(); keys.slice(i, i + 400).forEach(k => b.set(c.db.doc(base + k), clone(map[k]))); await b.commit(); } }
    else await GriffinStore.importPlan(Object.fromEntries(keys.map(k => [base + k, clone(map[k])])));
  }

  // ---------- model ----------
  function model() {
    const P = prefs(); const T = today(); const rows = C.build(days(), P, T);
    const last = rows.length ? rows[rows.length - 1] : null;
    const E = last && last.exp; const lb = last && last.trend;
    let prog = P.program && P.program.avg ? P.program : null; let live = false;
    if (P.mode === 'manual' && E && lb) { prog = C.program(P, E, lb, T); }
    else if (!prog && E && lb) { prog = C.program(P, E, lb, T); live = true; }
    const gap = prog ? C.diff(prog.at, T) : 0; const due = P.mode !== 'manual' && prog && !live && E && lb && (gap >= 7 || (gap >= 4 && C.wdOf(T) === (P.checkin || 'Sun')));
    return { P, rows, by: new Map(rows.map(r => [r.date, r])), E, lb, prog, live, due, pr: C.progress(rows, P, T) };
  }
  // training minutes per day for a week: planned sessions, or what was run when nothing was planned
  function loads(ws) {
    const out = {}; const end = addDays(ws, 6); const plan = (dash.data('plan').data || []).filter(p => p.date >= ws && p.date <= end);
    plan.forEach(p => { const k = p.kind || 'run'; let m = +p.planned_min || 0; if (k === 'lift') m = (m || 45) * 0.5; out[p.date] = (out[p.date] || 0) + m; });
    (dash.data('runs').data || []).filter(r => r.date >= ws && r.date <= end && r.date <= today() && !out[r.date]).forEach(r => { out[r.date] = (out[r.date] || 0) + (+r.miles || 0) * (+r.avg_pace_s || 540) / 60; });
    return out;
  }
  const targetsFor = (M, d) => M.prog ? C.weekTargets(M.prog, M.P, monday(d), loads(monday(d)))[d] : null;
  // a past day shows the target it had (stored on the day); today and later use the current plan
  const targetOn = (M, d) => { const r = M.by.get(d); return d < today() ? (r && r.tgt) || null : targetsFor(M, d); };
  // keep today's target on today's record, so the history of targets survives plan changes
  let lastTg = '';
  function storeToday(M) {
    const T = today(); const tg = targetsFor(M, T); if (!tg) return; const key = T + JSON.stringify(tg); if (key === lastTg) return; lastTg = key;
    const doc = dayDoc(T); const o = doc && doc.target; if (o && o.kcal === tg.kcal && o.p === tg.p && o.c === tg.c && o.f === tg.f) return;
    const nd = { ...(doc || { items: [] }) }; delete nd.id; nd.target = { ...tg, src: 'griffin' }; saveDay(T, nd);
  }
  const planFor = d => (dash.data('plan').data || []).filter(p => p.date === d && p.kind !== 'rest');

  // ---------- shell ----------
  function render() {
    const pane = $('nutrition'); if (!pane || pane.hidden) return;
    const D = dash.data('nday'), PR = dash.data('nprefs');
    if (D.status !== 'ok' || PR.status !== 'ok') return;
    const M = model(); storeToday(M);
    pane.querySelectorAll('[data-nv]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.nv === st.view)));
    const body = $('nu-body'); body.replaceChildren();
    if (!days().length && !M.P.goal) body.append(welcome());
    if (M.due && st.view !== 'plan') body.append(checkin(M));
    if (st.view === 'today') todayView(body, M); else if (st.view === 'progress') progressView(body, M); else planView(body, M);
  }
  function welcome() {
    return h('div', { class: 'rf-card nu-welcome' }, h('div', null, h('p', { class: 'eyebrow', text: 'Get started' }), h('h3', { text: 'Bring your history, then set a goal' })),
      h('p', { class: 'rf-note', text: 'Import a MacroFactor or Cronometer export so Griffin can estimate your expenditure from day one, or start logging today. Expenditure adapts as you log food and weigh in.' }),
      h('div', { class: 'gf-row' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Import history', onclick: () => { st.view = 'plan'; render(); setTimeout(() => { const el = $('nu-import'); if (el) el.scrollIntoView({ block: 'start' }); }, 50); } }), h('button', { class: 'tb-btn', type: 'button', text: 'Set a goal', onclick: () => { st.view = 'plan'; render(); } })));
  }
  function checkin(M) {
    const next = C.program(M.P, M.E, M.lb, today()); const was = M.prog;
    const wk = M.pr && M.pr.d7 != null ? sgn(M.pr.d7) + ' lb this week' : '';
    const box = h('div', { class: 'rf-card nu-check' },
      h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'Weekly check-in' }), h('h3', { text: 'New targets: ' + fmtK(next.avg) + ' kcal a day on average' }))),
      h('p', { class: 'rf-note', text: 'Expenditure is ' + fmtK(next.exp) + ' kcal (was ' + fmtK(was.exp) + '). Trend weight ' + r1(M.lb) + ' lb' + (wk ? ', ' + wk : '') + '. Average target moves ' + (next.avg >= was.avg ? 'up ' : 'down ') + Math.abs(next.avg - was.avg) + ' kcal from ' + fmtK(was.avg) + '.' }),
      h('div', { class: 'gf-row' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Accept new targets', onclick: async () => { await savePrefs({ ...M.P, program: next }); toast('Targets updated.'); } }),
        h('button', { class: 'tb-btn', type: 'button', text: 'Keep current targets', onclick: async () => { await savePrefs({ ...M.P, program: { ...was, at: today() } }); } })));
    return box;
  }

  // ---------- Today: food log (layout follows openCalory's log page, MIT) ----------
  const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* private mode */ } } };
  st.logView = LS.get('griffin-nutri-log') === 'time' ? 'time' : 'meals'; st.sel = null; st.open = null;
  const mealNow = () => { const hr = new Date().getHours(); return hr < 11 ? 'Breakfast' : hr < 15 ? 'Lunch' : hr < 21 ? 'Dinner' : 'Snacks'; };
  const clock = t => +t > 0 ? new Date(+t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  function todayView(body, M) {
    const d = st.date; const doc = dayDoc(d) || { date: d, items: [] }; const it = C.intake(doc) || { kcal: 0, p: 0, c: 0, f: 0, fib: 0 };
    const tg = targetOn(M, d); const items = (doc.items || []);
    if (st.sel && st.sel.date !== d) st.sel = null;
    // header: date and day switcher
    const dIn = h('input', { type: 'date', class: 'nu-dpick', 'aria-label': 'Choose date', value: d, onchange: e => { if (e.target.value) { st.date = e.target.value; render(); } } });
    body.append(h('div', { class: 'nu-lhead' },
      h('div', { class: 'nu-lhead-t' }, h('label', { class: 'nu-dlab' }, h('span', { text: d === today() ? 'Today, ' + fmtD(d, '%b %-d') : fmtD(d, '%a, %b %-d') + (d.slice(0, 4) !== today().slice(0, 4) ? ' ' + d.slice(0, 4) : '') }), dIn), h('h2', { text: 'Food log' })),
      h('div', { class: 'nu-lhead-b' },
        d !== today() ? h('button', { class: 'nu-pill', type: 'button', text: 'Today', onclick: () => { st.date = today(); render(); } }) : null,
        h('button', { class: 'nu-circ', type: 'button', 'aria-label': 'Previous day', text: '‹', onclick: () => { st.date = addDays(st.date, -1); render(); } }),
        h('button', { class: 'nu-circ', type: 'button', 'aria-label': 'Next day', text: '›', onclick: () => { st.date = addDays(st.date, 1); render(); } }))));
    const grid = h('div', { class: 'nu-log' }); body.append(grid);
    // left: what's eaten against the day's target
    const left = tg ? r0(tg.kcal - it.kcal) : null;
    const meter = (lab, v, t, cls) => h('div', { class: 'nu-m ' + cls }, h('span', { class: 'nu-m-l', text: lab }), h('span', { class: 'nu-m-v' }, h('b', { text: r0(v) }), t ? h('small', { text: '/' + r0(t) + 'g' }) : h('small', { text: 'g' })), h('div', { class: 'nu-bar' }, h('i', { class: cls, style: 'width:' + (t ? Math.min(100, v / t * 100) : 0).toFixed(1) + '%' })));
    const pl = planFor(d); const plTxt = pl.map(p => (p.title || (p.kind === 'lift' ? 'Lift' : 'Run')) + (+p.planned_mi ? ' ' + r1(p.planned_mi) + ' mi' : '')).join(', ');
    const tgAvg = M.prog ? M.prog.avg : null; const diffK = tg && tgAvg ? tg.kcal - tgAvg : 0;
    const r = M.by.get(d); const wIn = h('input', { type: 'number', step: '0.1', inputmode: 'decimal', id: 'nu-w', 'aria-label': 'Weight in lb', placeholder: 'lb', value: doc.weight != null ? String(doc.weight) : '' });
    grid.append(h('aside', { class: 'nu-aside' },
      h('div', { class: 'rf-card nu-cons' },
        h('div', { class: 'nu-cons-h' }, h('div', null, h('span', { class: 'nu-cap', text: 'Daily consumed' }), h('div', { class: 'nu-big' }, fmtK(it.kcal), h('small', { text: tg ? ' / ' + fmtK(tg.kcal) + ' kcal' : ' kcal' }))),
          left != null ? h('span', { class: 'nu-left' + (left < 0 ? ' over' : ''), text: left < 0 ? '+' + fmtK(-left) + ' over' : fmtK(left) + ' left' }) : null),
        h('div', { class: 'nu-bar nu-bar-k' }, h('i', { class: 'k' + (left != null && left < 0 ? ' over' : ''), style: 'width:' + (tg ? Math.min(100, it.kcal / tg.kcal * 100) : 0).toFixed(1) + '%' })),
        h('div', { class: 'nu-ms' }, meter('Protein', it.p, tg && tg.p, 'p'), meter('Carbs', it.c, tg && tg.c, 'c'), meter('Fat', it.f, tg && tg.f, 'f')),
        h('div', { class: 'nu-fib' }, h('span', { text: 'Fiber' }), h('b', { text: r0(it.fib) + 'g' })),
        doc.intake && !items.length ? h('p', { class: 'rf-note', text: 'Imported total (' + (doc.intake.src || 'import') + '). Logging food here replaces it for this day.' }) : null,
        !tg ? h('p', { class: 'rf-note', text: 'Set a goal under Plan to get daily targets.' }) : null),
      plTxt || Math.abs(diffK) >= 20 ? h('div', { class: 'nu-train' }, plTxt ? h('b', { text: plTxt }) : null, Math.abs(diffK) >= 20 ? h('span', { text: (plTxt ? ' · ' : 'Target ') + (diffK > 0 ? '+' : '−') + Math.abs(diffK) + ' kcal vs your daily average' }) : null) : null,
      h('div', { class: 'rf-card nu-weigh' }, h('div', null, h('span', { class: 'nu-cap', text: 'Weigh-in' }), h('span', { class: 'nu-trend', text: r && r.trend ? 'Trend ' + r1(r.trend) + ' lb' : 'Weigh in most mornings.' })),
        h('div', { class: 'gf-row' }, wIn, h('button', { class: 'tb-btn primary', type: 'button', text: 'Save', onclick: async () => { const v = +wIn.value; const nd = { ...(dayDoc(d) || { items: [] }) }; delete nd.id; if (v > 0) { nd.weight = r1(v); nd.weight_src = 'griffin'; } else delete nd.weight; await saveDay(d, nd); toast(v > 0 ? 'Weight saved.' : 'Weight cleared.'); } })))));
    // right: logged entries
    const sec = h('section', { class: 'nu-entries', 'aria-labelledby': 'nu-ent-h' }); grid.append(sec);
    const prev = dayDoc(addDays(d, -1)); const prevN = prev ? (prev.items || []).length : 0; const sel = st.sel;
    const seg = h('div', { class: 'nu-seg', role: 'group', 'aria-label': 'Group entries' }, [['meals', 'Meals'], ['time', 'Timeline']].map(([k, l]) => h('button', { type: 'button', text: l, 'aria-pressed': String(st.logView === k), onclick: () => { st.logView = k; LS.set('griffin-nutri-log', k); render(); } })));
    sec.append(h('div', { class: 'nu-ent-h' },
      h('div', { class: 'nu-ent-t' }, h('h3', { id: 'nu-ent-h', text: 'Logged entries' }), items.length ? h('span', { text: items.length + (items.length === 1 ? ' item' : ' items') }) : null),
      h('div', { class: 'nu-acts' }, seg,
        items.length ? h('button', { class: 'nu-pill', type: 'button', 'aria-pressed': String(!!sel), text: sel ? 'Cancel' : 'Select', onclick: () => { st.sel = sel ? null : { date: d, ids: new Set() }; render(); } }) : null,
        !sel ? h('button', { class: 'nu-pill', type: 'button', text: 'Copy from date', onclick: () => copyFrom(d) }) : null,
        !sel && prevN ? h('button', { class: 'nu-pill', type: 'button', text: 'Copy yesterday (' + prevN + ')', onclick: async () => { await addItems(d, prev.items.map(x => ({ ...x }))); toast('Copied ' + prevN + ' items from yesterday.'); } }) : null,
        !sel ? h('button', { class: 'nu-pill solid', type: 'button', text: '+ Add', 'data-add': '1', onclick: () => openAdd(d, mealNow()) }) : null)));
    if (!items.length && st.logView !== 'meals') {
      sec.append(h('div', { class: 'rf-card nu-empty' }, h('b', { text: 'No entries logged yet' }), h('p', { class: 'rf-note', text: 'Search the food library, type a barcode, or copy a day you already logged.' }),
        h('div', { class: 'gf-row' }, h('button', { class: 'nu-pill solid', type: 'button', text: '+ Log food', onclick: () => openAdd(d, mealNow()) }))));
      return;
    }
    const row = x => {
      const on = sel && sel.ids.has(x.id); const open = !sel && st.open === x.id;
      const li = h('li', { class: 'nu-row' + (on ? ' on' : '') + (open ? ' open' : '') });
      const main = h('div', { class: 'nu-row-m' },
        sel ? h('input', { type: 'checkbox', checked: on, 'aria-label': 'Select ' + x.name, onchange: () => { on ? sel.ids.delete(x.id) : sel.ids.add(x.id); render(); } }) : null,
        h('button', { class: 'nu-row-b', type: 'button', 'aria-expanded': sel ? null : String(open), onclick: () => { if (sel) { on ? sel.ids.delete(x.id) : sel.ids.add(x.id); } else st.open = open ? null : x.id; render(); } },
          h('span', { class: 'nu-row-n', text: x.name }),
          h('span', { class: 'nu-row-s' }, h('span', { text: [portionText(x), clock(x.t)].filter(Boolean).join(' · ') }), st.logView === 'time' ? h('span', { class: 'nu-mpill', text: x.meal || 'Snacks' }) : null)),
        h('span', { class: 'nu-row-k' }, h('b', { text: fmtK(x.kcal) + ' kcal' }), h('small', null, h('span', { class: 'p', text: r0(x.p) + 'P' }), ' · ', h('span', { class: 'c', text: r0(x.c) + 'C' }), ' · ', h('span', { class: 'f', text: r0(x.f) + 'F' }))),
        !sel ? h('button', { class: 'nu-trash', type: 'button', 'aria-label': 'Delete ' + x.name, onclick: async () => { await removeItem(d, x.id); toast('Deleted ' + x.name + '.'); } }, trashIco()) : null);
      li.append(main);
      if (open) li.append(h('div', { class: 'nu-row-x' },
        h('span', null, 'Fiber ', h('b', { text: r1(x.fib) + 'g' }), x.g && x.unit !== 'g' ? ' · ' + r0(x.g) + ' g' : '', x.brand ? ' · ' + x.brand : '', ' · ', h('em', { text: srcName(x) })),
        h('span', { class: 'gf-row' }, h('button', { class: 'nu-pill', type: 'button', text: 'Edit', onclick: () => openEdit(d, x) }), h('button', { class: 'nu-pill', type: 'button', text: 'Log again', onclick: async () => { const y = { ...x }; delete y.id; await addItems(d, [y]); toast('Logged ' + x.name + ' again.'); } }))));
      return li;
    };
    if (st.logView === 'time') sec.append(h('ul', { class: 'rf-card nu-rows' }, items.slice().sort((a, b) => (b.t || 0) - (a.t || 0)).map(row)));
    else MEALS.forEach(m => {
      const mi = items.filter(x => (x.meal || 'Snacks') === m); const k = mi.reduce((a, x) => a + (+x.kcal || 0), 0);
      sec.append(h('div', { class: 'rf-card nu-meal', 'data-meal': m }, h('div', { class: 'nu-meal-h' }, h('h4', { text: m }), h('span', { class: 'nu-k', text: mi.length ? fmtK(k) + ' kcal' : '' }), !sel ? h('button', { class: 'nu-circ sm', type: 'button', 'aria-label': 'Add to ' + m, text: '+', onclick: () => openAdd(d, m) }) : null),
        mi.length ? h('ul', { class: 'nu-rows' }, mi.map(row)) : null));
    });
    if (sel && sel.ids.size) {
      const picked = items.filter(x => sel.ids.has(x.id)); const to = h('input', { type: 'date', 'aria-label': 'Copy to date', value: addDays(d, 1) });
      sec.append(h('div', { class: 'nu-selbar', role: 'region', 'aria-label': 'Selected entries' },
        h('b', { text: picked.length + ' selected · ' + fmtK(picked.reduce((a, x) => a + (+x.kcal || 0), 0)) + ' kcal' }),
        h('span', { class: 'gf-row' }, to, h('button', { class: 'nu-pill solid', type: 'button', text: 'Copy to date', onclick: async () => { if (!to.value) return; await addItems(to.value, picked.map(x => ({ ...x }))); toast('Copied ' + picked.length + ' to ' + fmtD(to.value, '%a %-d %b') + '.'); st.sel = null; render(); } }),
          h('button', { class: 'nu-pill', type: 'button', text: 'Delete selected', onclick: async () => { const nd = cur(d); nd.items = nd.items.filter(x => !sel.ids.has(x.id)); st.sel = null; await saveDay(d, nd); toast('Deleted ' + picked.length + ' entries.'); } }))));
    }
  }
  const SRCN = { catalog: 'Food library', off: 'Open Food Facts', ai: 'AI estimate', import: 'Imported', usda: 'USDA' };
  const srcName = x => x.unit === 'quick' ? 'Quick add' : (SRCN[x.src] || 'My food');
  function trashIco() { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>'; return s; }
  function copyFrom(d) {
    const from = h('input', { type: 'date', id: 'nu-cfrom', 'aria-label': 'Copy from', value: addDays(d, -1), max: today() });
    const info = h('p', { class: 'rf-note', role: 'status' }); const go = h('button', { class: 'tb-btn primary', type: 'button', text: 'Copy' });
    const upd = () => { const x = dayDoc(from.value); const n = x ? (x.items || []).length : 0; info.textContent = n ? n + ' items, ' + fmtK((x.items || []).reduce((a, y) => a + (+y.kcal || 0), 0)) + ' kcal' : 'No food logged on that day.'; go.disabled = !n; };
    from.addEventListener('change', upd);
    go.onclick = async () => { const x = dayDoc(from.value); if (!x || !(x.items || []).length) return; await addItems(d, x.items.map(y => ({ ...y }))); toast('Copied ' + x.items.length + ' items.'); closeModal(); };
    shell('Copy food to ' + fmtD(d, '%a %-d %b'), [h('div', { class: 'nu-add' }, h('label', { class: 'gf-f' }, 'From', from), info, h('div', { class: 'gf-row' }, go))]); upd();
  }
  const portionText = x => x.unit === 'quick' ? 'Quick add' : (r1(x.qty) + ' ' + x.unit + (x.unit !== 'g' && x.g ? ' (' + r0(x.g) + ' g)' : ''));

  // ---------- add / edit food ----------
  let modal = null;
  function closeModal() { if (modal) { modal.remove(); modal = null; } }
  function shell(title, kids) {
    closeModal();
    modal = h('div', { class: 'gf-modal nu-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onclick: e => { if (e.target === modal) closeModal(); } },
      h('div', { class: 'gf-sheet nu-sheet' }, h('div', { class: 'gf-head' }, h('h2', { text: title }), h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: closeModal })), kids));
    document.body.appendChild(modal);
    modal.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
    return modal;
  }
  function openAdd(d, meal) {
    const tabs = [['mine', 'My foods'], ['search', 'Search'], ['quick', 'Quick add'], ['ai', 'Describe it']];
    let tab = 'mine';
    const seg = h('div', { class: 'seg nu-tabs', role: 'group', 'aria-label': 'Add food by' });
    const pane = h('div', { class: 'nu-add' });
    const mealSel = h('select', { id: 'nu-meal', 'aria-label': 'Meal' }, MEALS.map(m => h('option', { value: m, text: m, selected: m === meal })));
    const paint = () => { seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.t === tab))); pane.replaceChildren(); ({ mine: mineTab, search: searchTab, quick: quickTab, ai: aiTab })[tab](pane, d, () => mealSel.value); };
    tabs.forEach(([k, l]) => seg.append(h('button', { type: 'button', 'data-t': k, text: l, onclick: () => { tab = k; paint(); } })));
    shell('Add to ' + fmtD(d, '%a %-d %b'), [h('div', { class: 'gf-row' }, seg, h('label', { class: 'gf-f nu-inl' }, 'Meal', mealSel)), pane]);
    paint();
  }
  function foodRow(f, onpick) {
    const s = f.servings && f.servings[0]; const k = s ? f.per100.kcal * s.g / 100 : f.per100.kcal;
    return h('button', { class: 'nu-item', type: 'button', onclick: () => onpick(f) }, h('span', { class: 'nu-in' }, h('b', { text: f.name }), h('small', { text: [f.brand, s ? s.label + (s.label !== 'g' && s.g && s.label !== 'serving' && !/\d\s*(g|ml)\b/i.test(s.label) ? ' (' + r0(s.g) + ' g)' : '') : '100 g', f.source || (f.recipe ? 'Recipe' : '')].filter(Boolean).join(' · ') })), h('span', { class: 'nu-k', text: fmtK(k) }));
  }
  function mineTab(pane, d, meal) {
    const q = h('input', { type: 'search', class: 'lbx-q', placeholder: 'Filter your foods', 'aria-label': 'Filter your foods', autocomplete: 'off' });
    const list = h('div', { class: 'nu-list' });
    const draw = () => { const s = q.value.trim().toLowerCase(); const all = foods().slice().sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')) || (b.used || 0) - (a.used || 0) || a.name.localeCompare(b.name)); const hit = all.filter(f => !s || (f.name + ' ' + (f.brand || '')).toLowerCase().includes(s)).slice(0, 60); list.replaceChildren(...(hit.length ? hit.map(f => foodRow(f, x => portion(pane, d, meal, x))) : [h('p', { class: 'rf-note', text: all.length ? 'No match. Try Search.' : 'Foods you log, import or create show up here.' })])); };
    q.addEventListener('input', draw); pane.append(q, list); draw(); setTimeout(() => q.focus(), 30);
  }
  function searchTab(pane, d, meal) {
    const q = h('input', { type: 'search', class: 'lbx-q', placeholder: 'Search foods, or type a barcode number', 'aria-label': 'Search foods', autocomplete: 'off' });
    const list = h('div', { class: 'nu-list' }); const msg = h('p', { class: 'rf-note', role: 'status' });
    let seq = 0;
    const go = async () => {
      const s = q.value.trim(); if (s.length < 2) return; const my = ++seq; msg.textContent = 'Searching…'; list.replaceChildren();
      const res = await searchFoods(s); if (my !== seq) return;
      msg.textContent = res.items.length ? (res.errors.length ? 'Some sources did not answer: ' + res.errors.join(', ') + '.' : '') : (res.errors.length ? 'Search failed: ' + res.errors.join(', ') + '.' : 'Nothing found.');
      list.replaceChildren(...res.items.map(f => foodRow(f, x => portion(pane, d, meal, x))));
    };
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(go, 450); }); q.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(t); go(); } });
    const note = h('p', { class: 'rf-note nu-cat-note' });
    const paintCat = () => { if (!note.isConnected && pane.isConnected) return; const S = catState; note.textContent = S.status === 'loading' ? 'Loading the food library' + (S.total ? ' (' + Math.round(S.got / S.total * 100) + '% of ' + (S.total / 1048576).toFixed(1) + ' MB)' : '') + '. This happens once; after that it opens from your browser cache.' : S.status === 'error' ? 'The food library could not load. Check your connection and try again.' : (S.meta ? S.meta.n.toLocaleString('en-US') + ' foods' : 'Food library') + ' from openCalory (USDA, Canadian Nutrient File, Open Food Facts and curated packs), searched on this device. Data under the Open Database License. Check packaged foods against the label.'; };
    window.addEventListener('griffin-foodcat', paintCat); cat('load').catch(() => {}); paintCat();
    pane.append(q, msg, list, note); setTimeout(() => q.focus(), 30);
  }
  function quickTab(pane, d, meal) {
    const f = (id, lab, ph) => h('label', { class: 'gf-f' }, lab, h('input', { id, type: id === 'nq-name' ? 'text' : 'number', inputmode: id === 'nq-name' ? 'text' : 'decimal', placeholder: ph }));
    pane.append(h('div', { class: 'gf-grid' }, f('nq-name', 'Name', 'Quick add'), f('nq-k', 'Calories', 'kcal'), f('nq-p', 'Protein (g)', '0'), f('nq-c', 'Carbs (g)', '0'), f('nq-f', 'Fat (g)', '0')),
      h('p', { class: 'rf-note', text: 'Leave calories blank to work them out from the macros.' }),
      h('div', { class: 'gf-row' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Add', onclick: async () => { const v = id => +($(id).value) || 0; const p = v('nq-p'), c = v('nq-c'), fa = v('nq-f'); const k = v('nq-k') || r0(p * 4 + c * 4 + fa * 9); if (!k) { toast('Enter calories or macros.'); return; } await addItems(d, [{ meal: meal(), name: $('nq-name').value.trim() || 'Quick add', unit: 'quick', qty: 1, g: 0, per100: null, kcal: k, p, c, f: fa, fib: 0 }]); closeModal(); } })));
  }
  function aiTab(pane, d, meal) {
    if (!window.GriffinAI || !GriffinAI.ready()) { pane.append(h('p', { class: 'rf-note', text: 'Describe a meal in words and your AI model estimates it. Add an AI provider and key in Settings to use this.' })); return; }
    const ta = h('textarea', { rows: 3, id: 'nu-ai', placeholder: 'e.g. chicken burrito bowl with rice, black beans, salsa and guac', 'aria-label': 'Describe what you ate' });
    const out = h('div', { class: 'nu-list' }); const msg = h('p', { class: 'rf-note', role: 'status' });
    const btn = h('button', { class: 'tb-btn primary', type: 'button', text: 'Estimate', onclick: async () => {
      const s = ta.value.trim(); if (!s) return; btn.disabled = true; msg.textContent = 'Estimating…'; out.replaceChildren();
      try {
        const r = await GriffinAI.sample([{ role: 'user', content: 'Estimate the nutrition of this meal as eaten by an adult. Break it into its main foods. Reply with only a JSON array, no prose: [{"name":string,"grams":number,"kcal":number,"protein":number,"carbs":number,"fat":number,"fiber":number}]. Meal: ' + s }], { modelTier: 'quick' });
        const m = /\[[\s\S]*\]/.exec(r.text || ''); const arr = m ? JSON.parse(m[0]) : [];
        const its = arr.filter(x => x && x.name && +x.kcal >= 0).map(x => { const g = +x.grams || 0; const per = g ? v => r1((+v || 0) / g * 100) : null; return { meal: meal(), name: String(x.name).slice(0, 80), unit: g ? 'g' : 'quick', qty: g || 1, g, per100: g ? { kcal: per(x.kcal), p: per(x.protein), c: per(x.carbs), f: per(x.fat), fib: per(x.fiber) } : null, kcal: r0(x.kcal), p: r1(x.protein), c: r1(x.carbs), f: r1(x.fat), fib: r1(x.fiber), src: 'ai' }; });
        if (!its.length) throw new Error('No foods came back.');
        const boxes = its.map(x => { const cb = h('input', { type: 'checkbox', checked: true }); out.append(h('label', { class: 'nu-item nu-ai-row' }, cb, h('span', { class: 'nu-in' }, h('b', { text: x.name }), h('small', { text: (x.g ? r0(x.g) + ' g · ' : '') + 'P ' + r0(x.p) + ' C ' + r0(x.c) + ' F ' + r0(x.f) })), h('span', { class: 'nu-k', text: fmtK(x.kcal) }))); return [cb, x]; });
        msg.textContent = 'Estimated total ' + fmtK(its.reduce((a, x) => a + x.kcal, 0)) + ' kcal. These are estimates; adjust after adding if needed.';
        out.append(h('div', { class: 'gf-row' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Add selected', onclick: async () => { const sel = boxes.filter(([cb]) => cb.checked).map(([, x]) => x); if (sel.length) await addItems(d, sel); closeModal(); } })));
      } catch (e) { msg.textContent = 'Could not estimate: ' + (e.message || e); }
      btn.disabled = false;
    } });
    pane.append(ta, h('div', { class: 'gf-row' }, btn), msg, out);
  }
  // portion picker for a food (new) or an item (edit)
  function portion(pane, d, meal, f, item) {
    const units = [...(f.servings || []).filter(s => s.label !== 'g'), { label: 'g', g: 1 }, { label: 'oz', g: 28.35 }];
    pane.replaceChildren();
    const qty = h('input', { type: 'number', step: 'any', inputmode: 'decimal', id: 'nu-qty', 'aria-label': 'Amount', value: String(item ? item.qty : 1) });
    const unit = h('select', { id: 'nu-unit', 'aria-label': 'Unit' }, units.map((u, i) => h('option', { value: String(i), text: u.label + (u.label !== 'g' && u.label !== 'oz' && u.g && !/\d\s*(g|ml)\b/i.test(u.label) ? ' (' + r0(u.g) + ' g)' : ''), selected: item ? u.label === item.unit : i === 0 })));
    if (item && !units.some(u => u.label === item.unit)) { qty.value = String(item.g || 100); unit.value = String(units.findIndex(u => u.label === 'g')); }
    const read = h('div', { class: 'nu-read' });
    const calc = () => { const u = units[+unit.value]; const g = (+qty.value || 0) * u.g; const m = k => (f.per100[k] || 0) * g / 100; return { g, u, kcal: r0(m('kcal')), p: r1(m('p')), c: r1(m('c')), f: r1(m('f')), fib: r1(m('fib')) }; };
    const upd = () => { const x = calc(); read.replaceChildren(h('b', { text: fmtK(x.kcal) + ' kcal' }), h('span', { text: 'P ' + r0(x.p) + ' g · C ' + r0(x.c) + ' g · F ' + r0(x.f) + ' g · ' + r0(x.g) + ' g' })); };
    qty.addEventListener('input', upd); unit.addEventListener('change', upd);
    const save = async () => {
      const x = calc(); if (!(x.g > 0)) { toast('Enter an amount.'); return; }
      const row = { meal: item ? item.meal : meal(), name: f.name, brand: f.brand || '', qty: +qty.value, unit: x.u.label, g: r1(x.g), per100: f.per100, servings: (f.servings || []).slice(0, 4), kcal: x.kcal, p: x.p, c: x.c, f: x.f, fib: x.fib, src: f.src || '', food: f.id || '' };
      if (item) await updateItem(d, item.id, row); else await addItems(d, [row]);
      remember(f); closeModal();
    };
    pane.append(h('div', { class: 'nu-pick' }, h('b', { text: f.name }), f.brand ? h('small', { text: f.brand }) : null),
      h('div', { class: 'gf-row' }, qty, unit), read,
      h('div', { class: 'gf-row' }, item ? h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete', onclick: async () => { await removeItem(d, item.id); closeModal(); } }) : null, h('button', { class: 'tb-btn primary', type: 'button', text: item ? 'Save' : 'Add', onclick: save })));
    upd(); setTimeout(() => { qty.focus(); qty.select(); }, 30);
  }
  function openEdit(d, x) {
    const m = shell(x.name, [h('div', { class: 'nu-add' })]); const pane = m.querySelector('.nu-add');
    const mealSel = h('select', { 'aria-label': 'Meal' }, MEALS.map(k => h('option', { value: k, text: k, selected: k === x.meal })));
    mealSel.addEventListener('change', () => updateItem(d, x.id, { meal: mealSel.value }));
    pane.before(h('label', { class: 'gf-f nu-inl' }, 'Meal', mealSel));
    if (!x.per100) {
      pane.append(h('p', { class: 'rf-note', text: (x.unit === 'quick' ? 'Quick add: ' : '') + fmtK(x.kcal) + ' kcal · P ' + r0(x.p) + ' C ' + r0(x.c) + ' F ' + r0(x.f) }), h('div', { class: 'gf-row' }, h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete', onclick: async () => { await removeItem(d, x.id); closeModal(); } })));
      return;
    }
    portion(pane, d, () => x.meal, { name: x.name, brand: x.brand, per100: x.per100, servings: x.servings || [], src: x.src, id: x.food }, x);
  }
  const cur = d => { const nd = { ...(dayDoc(d) || { date: d }) }; delete nd.id; nd.items = (nd.items || []).slice(); return nd; };
  async function addItems(d, rows) { const nd = cur(d); rows.forEach(r => nd.items.push({ ...r, id: newId(), t: Date.now() })); delete nd.intake; await saveDay(d, nd); }
  async function updateItem(d, id, patch) { const nd = cur(d); nd.items = nd.items.map(x => x.id === id ? { ...x, ...patch } : x); await saveDay(d, nd); }
  async function removeItem(d, id) { const nd = cur(d); nd.items = nd.items.filter(x => x.id !== id); await saveDay(d, nd); }
  function slug(s) { return 'f_' + String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }
  function remember(f) { const id = f.id && f.id.startsWith('f_') ? f.id : slug(f.name + ' ' + (f.brand || '')); const old = foods().find(x => x.id === id) || {}; put('nutrition/foods/' + id, { name: f.name, brand: f.brand || '', per100: f.per100, servings: (f.servings || []).slice(0, 4), src: f.src || old.src || '', recipe: !!(f.recipe || old.recipe), used: (old.used || 0) + 1, last: today() }).catch(() => {}); }

  // ---------- food search: openCalory's food library (ODbL-1.0), searched on the device in a worker ----------
  const CAT_URL = 'data/foods.tsv.gz?v=2026.11.25';
  let worker = null, wseq = 0; const waits = new Map(); let catState = { status: 'idle', got: 0, total: 0, meta: null };
  function cat(type, q, limit) {
    if (!worker) {
      worker = new Worker('js/foodcat-worker.js'); catState.status = 'loading';
      worker.onmessage = e => { const m = e.data; if (m.type === 'progress') { catState.got = m.got; catState.total = m.total; window.dispatchEvent(new Event('griffin-foodcat')); return; } const w = waits.get(m.id); if (!w) return; waits.delete(m.id); if (m.ok) { if (m.meta) { catState.meta = m.meta; } catState.status = 'ready'; w.res(m); } else { catState.status = 'error'; w.rej(new Error(m.error)); } window.dispatchEvent(new Event('griffin-foodcat')); };
      worker.onerror = e => { catState.status = 'error'; waits.forEach(w => w.rej(new Error(e.message || 'Food library failed to load'))); waits.clear(); window.dispatchEvent(new Event('griffin-foodcat')); };
    }
    const id = ++wseq; return new Promise((res, rej) => { waits.set(id, { res, rej }); worker.postMessage({ id, type, q, limit, url: new URL(CAT_URL, location.href).href }); });
  }
  const OFF_F = 'code,product_name,brands,nutriments,serving_size,serving_quantity';
  const offMap = x => { const n = x.nutriments || {}; const k = n['energy-kcal_100g'] != null ? +n['energy-kcal_100g'] : (n['energy_100g'] != null ? +n['energy_100g'] / 4.184 : null); if (k == null || !x.product_name) return null; const sv = []; if (+x.serving_quantity > 0) sv.push({ label: x.serving_size || (r0(x.serving_quantity) + ' g'), g: +x.serving_quantity }); sv.push({ label: '100 g', g: 100 }); const br = (Array.isArray(x.brands) ? x.brands : String(x.brands || '').split(','))[0]; return { name: String(x.product_name).trim(), brand: br ? String(br).replace(/^[a-z]{2}:/, '').trim() : '', per100: { kcal: r1(k), p: r1(n.proteins_100g), c: r1(n.carbohydrates_100g), f: r1(n.fat_100g), fib: r1(n.fiber_100g) }, servings: sv, src: 'off', source: 'Open Food Facts (online)', code: x.code }; };
  async function offCode(code) { const r = await fetch('https://world.openfoodfacts.org/api/v2/product/' + encodeURIComponent(code) + '.json?fields=' + OFF_F); if (!r.ok) throw new Error('Open Food Facts ' + r.status); const j = await r.json(); const f = j.product ? offMap({ ...j.product, code }) : null; return f ? [f] : []; }
  // Text searches the library. A barcode number checks the library first, then Open Food Facts online.
  async function searchFoods(q) {
    const errors = [];
    if (/^\d{8,14}$/.test(q)) {
      let items = []; try { items = (await cat('code', q)).items; } catch (e) { errors.push('food library'); }
      if (!items.length) { try { items = await offCode(q); } catch (e) { errors.push('Open Food Facts'); } }
      return { items, errors };
    }
    try { return { items: (await cat('search', q, 40)).items, errors }; } catch (e) { return { items: [], errors: ['food library (' + (e.message || e) + ')'] }; }
  }

  // ---------- Progress ----------
  function progressView(body, M) {
    const pr = M.pr; const g = M.P.goal;
    if (!pr) { body.append(h('div', { class: 'rf-card' }, h('p', { class: 'rf-note', text: 'Weigh in a few times (Today) or import your history (Plan) to see progress.' }))); return; }
    const kp = (lab, val, det, cls) => h('div', { class: 'rf-kpi' }, h('span', { class: 'lab', text: lab }), h('span', { class: 'val', text: val }), h('span', { class: 'det' + (cls ? ' ' + cls : ''), text: det }));
    const wk7 = M.rows.slice(-7).filter(r => r.kcal != null); const avg7 = wk7.length ? wk7.reduce((a, r) => a + r.kcal, 0) / wk7.length : null;
    const tgts = M.rows.slice(-7).map(r => targetOn(M, r.date)).filter(Boolean); const tg7 = tgts.length ? tgts.reduce((a, t) => a + t.kcal, 0) / tgts.length : null;
    const goodDir = v => !g || g.kind === 'maintain' ? '' : ((g.kind === 'gain') === (v > 0) ? 'up' : 'down');
    body.append(h('div', { class: 'rf-kpis' },
      kp('Trend weight', r1(pr.trend) + ' lb', pr.d7 != null ? sgn(pr.d7) + ' lb in 7 days' + (pr.scale ? ' · scale ' + r1(pr.scale) : '') : '', pr.d7 != null ? goodDir(pr.d7) : ''),
      g && g.kind !== 'maintain' && pr.pct != null ? kp('Goal progress', Math.round(pr.pct * 100) + '%', (pr.reached ? 'Goal reached' : r1(Math.abs(pr.left)) + ' lb to ' + r1(g.goalLb)) + (pr.etaNow ? ' · on track for ' + fmtD(pr.etaNow, '%-d %b') : '')) : kp('Goal', g ? 'Maintain' : 'Not set', g ? 'Holding near ' + r1(pr.trend) + ' lb' : 'Set one under Plan'),
      kp('Rate, last 4 weeks', pr.rate != null ? sgn(pr.rate) + ' lb/wk' : '—', pr.plan ? 'Plan ' + sgn(pr.plan) + ' lb/wk' : ''),
      kp('Expenditure', fmtK(M.E), M.rows.length > 8 && M.rows[M.rows.length - 8].exp ? sgn(M.E - M.rows[M.rows.length - 8].exp) + ' kcal vs last week' : ''),
      kp('Intake, 7-day average', fmtK(avg7), tg7 ? 'Target ' + fmtK(tg7) + (avg7 ? ' · ' + Math.round(avg7 / tg7 * 100) + '% of target' : '') : '')));
    const rng = h('div', { class: 'chips', role: 'group', 'aria-label': 'Range' }, [[30, '1M'], [91, '3M'], [182, '6M'], [365, '1Y'], [0, 'All']].map(([v, l]) => h('button', { class: 'chip', type: 'button', text: l, 'aria-pressed': String(st.range === v), onclick: () => { st.range = v; render(); } })));
    const wc = h('div', { class: 'rf-chart nu-chart', id: 'nu-wchart' }); const ec = h('div', { class: 'rf-chart nu-chart', id: 'nu-echart' });
    const wl = h('div', { class: 'rf-legend' }); const el = h('div', { class: 'rf-legend' });
    body.append(h('div', { class: 'rf-card' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'Weight' }), h('h3', { text: g && g.kind !== 'maintain' && pr.etaNow ? 'At this pace you reach ' + r1(g.goalLb) + ' lb around ' + fmtD(pr.etaNow, '%-d %b') : 'Scale and trend weight' })), rng), wl, wc));
    body.append(h('div', { class: 'rf-card' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'Energy' }), h('h3', { text: 'Expenditure and intake' }))), el, ec,
      h('details', { class: 'rf-how' }, h('summary', { text: 'How expenditure is estimated' }), h('p', { class: 'rf-note', text: 'Each day Griffin takes your average intake over the last five weeks and subtracts the energy that went into or came out of body weight (trend weight change × 2,500 kcal per lb). The estimate moves 1.5% of the way toward that each day, so it changes slowly and steadily. It needs at least 10 logged days in the window; otherwise it holds. These settings were tuned so that, from the same food and weigh-ins, Griffin reproduces MacroFactor\'s expenditure within about 35 kcal. Imported MacroFactor values are used as-is for the days they cover, and Griffin continues from the last one. MacroFactor starts every new account from a generic estimate and raises it over its first weeks, so the drop in October is MacroFactor starting up, not a change in you. The target line shows the target each day actually had, from MacroFactor\'s program history when imported and from Griffin after that.' }))));
    requestAnimationFrame(() => { drawWeight(wc, wl, M); drawEnergy(ec, el, M); });
    body.append(weeklyTable(M));
  }
  function win(M) { const T = today(); const a = st.range ? addDays(T, -st.range) : (M.rows[0] || {}).date || T; return [a, T]; }
  const tt = d => Date.parse(d + 'T00:00:00Z');
  function axes(svg, x, y, W, H, m, yfmt) {
    svg.append('g').selectAll('line').data(y.ticks(4)).join('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', d => y(d)).attr('y2', d => y(d)).attr('stroke', 'var(--cds-chart-grid)');
    svg.append('g').selectAll('text').data(y.ticks(4)).join('text').attr('x', m.l - 6).attr('y', d => y(d) + 4).attr('text-anchor', 'end').attr('class', 'nu-ax').text(yfmt);
    const span = x.domain()[1] - x.domain()[0];
    svg.append('g').selectAll('text').data(x.ticks(Math.max(2, Math.floor(W / 100)))).join('text').attr('x', d => x(d)).attr('y', H - 6).attr('text-anchor', 'middle').attr('class', 'nu-ax').text(d => d3.utcFormat(span > 300 * 864e5 ? '%b %Y' : '%-d %b')(d));
  }
  function drawWeight(el, lg, M) {
    el.replaceChildren(); const g = M.P.goal; const pr = M.pr; const [a, b] = win(M);
    const rows = M.rows.filter(r => r.date >= a && r.date <= b && r.trend != null); if (!rows.length) { el.append(h('p', { class: 'rf-note', text: 'No weigh-ins in this range.' })); return; }
    const goalOn = g && g.kind !== 'maintain' && g.goalLb; const eta = goalOn && (pr.etaNow || pr.etaPlan);
    const end = eta && eta > b ? (C.diff(b, eta) < Math.max(30, C.diff(a, b)) ? eta : addDays(b, Math.max(30, C.diff(a, b)))) : b;
    const W = Math.max(300, el.clientWidth || 640), H = 280, m = { l: 46, r: 14, t: 12, b: 26 };
    const vals = rows.flatMap(r => [r.trend, r.w].filter(v => v != null)); if (goalOn) vals.push(g.goalLb);
    const x = d3.scaleUtc().domain([tt(a), tt(end)]).range([m.l, W - m.r]);
    const y = d3.scaleLinear().domain([d3.min(vals) - 1, d3.max(vals) + 1]).nice(4).range([H - m.b, m.t]);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('height', H).attr('class', 'nu-svg');
    axes(svg, x, y, W, H, m, d => d);
    if (goalOn) {
      svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(g.goalLb)).attr('y2', y(g.goalLb)).attr('class', 'nu-goal');
      if (g.start && g.startLb && pr.plan) { const s = g.start < a ? a : g.start; const s0 = g.startLb + C.lbPerWeek(g, g.startLb) * C.diff(g.start, s) / 7; const dEnd = addDays(g.start, Math.ceil(Math.abs((g.goalLb - g.startLb) / C.lbPerWeek(g, g.startLb)) * 7)); svg.append('line').attr('x1', x(tt(s))).attr('y1', y(s0)).attr('x2', x(tt(dEnd < end ? dEnd : end))).attr('y2', y(dEnd < end ? g.goalLb : s0 + C.lbPerWeek(g, g.startLb) * C.diff(s, end) / 7)).attr('class', 'nu-planline'); }
    }
    svg.append('g').selectAll('circle').data(rows.filter(r => r.w != null)).join('circle').attr('cx', r => x(tt(r.date))).attr('cy', r => y(r.w)).attr('r', rows.length > 200 ? 1.8 : 2.6).attr('class', 'nu-dot');
    svg.append('path').attr('class', 'nu-trendline').attr('d', d3.line().curve(d3.curveMonotoneX).x(r => x(tt(r.date))).y(r => y(r.trend))(rows));
    const last = rows[rows.length - 1];
    if (goalOn && pr.etaNow && !pr.reached) svg.append('line').attr('x1', x(tt(last.date))).attr('y1', y(last.trend)).attr('x2', x(tt(pr.etaNow <= end ? pr.etaNow : end))).attr('y2', y(pr.etaNow <= end ? g.goalLb : last.trend + pr.rate * C.diff(last.date, end) / 7)).attr('class', 'nu-proj');
    svg.append('text').attr('x', Math.min(W - m.r - 4, x(tt(last.date)) + 6)).attr('y', y(last.trend) - 8).attr('class', 'nu-lab').attr('text-anchor', x(tt(last.date)) > W - 80 ? 'end' : 'start').text(r1(last.trend) + ' lb');
    if (goalOn) svg.append('text').attr('x', W - m.r - 2).attr('y', y(g.goalLb) + (y(g.goalLb) < m.t + 16 ? 14 : -6)).attr('text-anchor', 'end').attr('class', 'nu-lab goal').text('Goal ' + r1(g.goalLb) + (eta ? ' · ' + fmtD(eta, '%-d %b') : ''));
    RF.legend(lg, [['Trend weight', 'var(--gr)'], ['Scale', 'var(--color-fg-muted)', 'dot']].concat(goalOn ? [['Goal', 'var(--color-ok)'], ['Planned path', 'var(--cds-chart-reference)'], ['Projection at current rate', 'var(--gr)']] : []));
  }
  function drawEnergy(el, lg, M) {
    el.replaceChildren(); const [a, b] = win(M); const rows = M.rows.filter(r => r.date >= a && r.date <= b); if (!rows.length) return;
    const W = Math.max(300, el.clientWidth || 640), H = 240, m = { l: 46, r: 14, t: 12, b: 26 };
    const roll = rows.map((r, i) => { const w = rows.slice(Math.max(0, i - 6), i + 1).filter(z => z.kcal != null); return { date: r.date, v: w.length >= 3 ? w.reduce((s, z) => s + z.kcal, 0) / w.length : null }; });
    const tg = rows.map(r => { const t = targetOn(M, r.date); return { date: r.date, v: t ? t.kcal : null }; }); const tgOn = tg.some(t => t.v != null);
    const vals = [...rows.map(r => r.kcal), ...rows.map(r => r.exp), ...tg.map(t => t.v)].filter(v => v != null); if (!vals.length) return;
    const x = d3.scaleUtc().domain([tt(a), tt(b)]).range([m.l, W - m.r]); const y = d3.scaleLinear().domain([Math.min(1500, d3.min(vals)), d3.max(vals) * 1.05]).nice(4).range([H - m.b, m.t]);
    const svg = d3.select(el).append('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('height', H).attr('class', 'nu-svg');
    axes(svg, x, y, W, H, m, d => d >= 1000 ? (d / 1000) + 'k' : d);
    const bw = Math.max(1, (W - m.l - m.r) / Math.max(1, C.diff(a, b)) - 1);
    svg.append('g').selectAll('rect').data(rows.filter(r => r.kcal != null)).join('rect').attr('x', r => x(tt(r.date)) - bw / 2).attr('width', bw).attr('y', r => y(r.kcal)).attr('height', r => y.range()[0] - y(r.kcal)).attr('class', 'nu-ibar');
    const line = (pts, cls, curve) => svg.append('path').attr('class', cls).attr('d', d3.line().defined(p => p.v != null).curve(curve || d3.curveMonotoneX).x(p => x(tt(p.date))).y(p => y(p.v))(pts));
    line(roll, 'nu-roll'); line(rows.map(r => ({ date: r.date, v: r.exp })), 'nu-exp'); if (tgOn) line(tg, 'nu-tgt', d3.curveStepAfter);
    RF.legend(lg, [['Expenditure', 'var(--gr)'], ['Intake, 7-day average', 'var(--c2)'], ['Daily intake', 'var(--cds-chart-muted)']].concat(tgOn ? [['Target (as set each day)', 'var(--color-ok)']] : []));
  }
  function weeklyTable(M) {
    const wk = new Map(); M.rows.forEach(r => { const k = monday(r.date); const o = wk.get(k) || { k, kc: [], ex: [], t0: null, t1: null }; if (r.kcal != null) o.kc.push(r.kcal); if (r.exp) o.ex.push(r.exp); if (r.trend != null) { if (o.t0 == null) o.t0 = r.trend; o.t1 = r.trend; } wk.set(k, o); });
    const list = [...wk.values()].reverse().slice(0, 12); const avg = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : null;
    const body = h('tbody', null, list.map(o => { const ai = avg(o.kc), ae = avg(o.ex); return h('tr', null, h('td', { text: fmtD(o.k, '%-d %b') }), h('td', { class: 'num', text: fmtK(ai) }), h('td', { class: 'num', text: fmtK(ae) }), h('td', { class: 'num', text: ai && ae ? sgn(r0(ai - ae)) : '—' }), h('td', { class: 'num', text: o.t0 != null ? sgn(o.t1 - o.t0) : '—' }), h('td', { class: 'num', text: o.kc.length + '/7' })); }));
    return h('div', { class: 'rf-card' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'By week' }), h('h3', { text: 'Last 12 weeks' }))),
      h('div', { class: 'rf-tbl-wrap' }, h('table', null, h('thead', null, h('tr', null, h('th', { text: 'Week of' }), h('th', { class: 'num', text: 'Intake' }), h('th', { class: 'num', text: 'Expenditure' }), h('th', { class: 'num', text: 'Balance' }), h('th', { class: 'num', text: 'Trend lb' }), h('th', { class: 'num', text: 'Logged' }))), body)));
  }

  // ---------- Plan (weekly targets editor follows openCalory's goals form, MIT) ----------
  const RATE_M = { pct: ['% of body weight a week', [0.1, 0.25, 0.44, 0.5, 0.75, 1]], lb: ['lb a week', [0.25, 0.5, 0.75, 1, 1.5]], kcal: ['kcal a day', [100, 150, 250, 350, 500]] };
  const MAC = [['p', 'Protein', 4], ['c', 'Carbs', 4], ['f', 'Fat', 9]];
  // keep a day's macro split at 100%: the edited field holds, carbs (or fat, when carbs is edited) takes up the rest
  function split100(s, k, v) {
    const o = { p: +s.p || 0, c: +s.c || 0, f: +s.f || 0 }; o[k] = Math.max(0, Math.min(100, Math.round(+v || 0)));
    const absorb = k === 'c' ? 'f' : 'c'; const other = ['p', 'c', 'f'].find(x => x !== k && x !== absorb);
    o[absorb] = 100 - o[k] - o[other]; if (o[absorb] < 0) { o[other] = 100 - o[k]; o[absorb] = 0; }
    return o;
  }
  // set one weekday's share of the week; the other days scale so the 7 still add to 100%
  function share100(days, w, share) {
    const s = Math.max(1, Math.min(60, +share || 0)); const rest = C.WD.filter(x => x !== w); const was = rest.reduce((a, x) => a + days[x].share, 0) || 1;
    const out = {}; C.WD.forEach(x => { out[x] = { ...days[x], share: x === w ? s : days[x].share * (100 - s) / was }; }); return out;
  }
  function planView(body, M) {
    const P = M.P; const g = P.goal || { kind: 'maintain' }; const mac = P.macros || {}; const pf = P.profile || {};
    const F = (lab, el, note) => h('label', { class: 'gf-f' }, lab, el, note ? h('small', { text: note }) : null);
    const sel = (id, opts, v) => h('select', { id }, opts.map(([k, l]) => h('option', { value: String(k), text: l, selected: String(k) === String(v) })));
    const inp = (id, v, ph, step) => h('input', { id, type: 'number', step: step || 'any', inputmode: 'decimal', value: v == null ? '' : String(v), placeholder: ph || '' });
    const lb = M.lb || g.startLb || 0;
    const rm = g.rateMode || 'pct'; const rv = rm === 'lb' ? g.rateLb : rm === 'kcal' ? g.rateKcal : (g.ratePct != null ? g.ratePct : 0.25);
    // draft of the weekly layout, edited in place
    const dr = { distrib: P.distrib || 'flat', days: null, pick: C.wdOf(today()) };
    const hero = h('div', { class: 'rf-card nu-phero', role: 'status' });
    const rateV = inp('np-rate-v', rv, '', 'any'); const rateM = sel('np-rate-m', Object.entries(RATE_M).map(([k, [l]]) => [k, l]), rm);
    const chips = h('div', { class: 'chips nu-rchips' }); const eq = h('small', { class: 'nu-eq' });
    const goalCard = h('div', { class: 'rf-card' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'Goal' }), h('h3', { text: 'Weight goal and rate' }))),
      h('div', { class: 'gf-grid' }, F('Direction', sel('np-kind', [['lose', 'Lose weight'], ['maintain', 'Maintain'], ['gain', 'Gain weight']], g.kind)), F('Goal weight (lb)', inp('np-goal', g.goalLb, lb ? r1(lb) : '')), F('Started', h('input', { id: 'np-start', type: 'date', value: g.start || today() }), 'Starting weight ' + (g.startLb ? r1(g.startLb) + ' lb' : 'is your trend on this day'))),
      h('div', { class: 'nu-rate' }, h('span', { class: 'nu-cap', text: 'Rate' }), h('div', { class: 'gf-row' }, rateV, rateM), chips, eq),
      h('div', { class: 'gf-grid' }, F('Energy per lb of change (kcal)', inp('np-kpl', g.kcalPerLb, '', '50'), 'Leave blank for 1,700 on a gain (part of a gain is water, glycogen and muscle) or 3,500 on a cut. Only used when the rate is in % or lb.')));
    const bars = h('div', { class: 'nu-sbars', role: 'img' }); const tbl = h('div', { class: 'nu-dtbl' }); const wkNote = h('p', { class: 'rf-note' });
    const dseg = h('div', { class: 'nu-seg', role: 'group', 'aria-label': 'Spread across the week' }, Object.entries(DIST).map(([k, l]) => h('button', { type: 'button', 'data-dist': k, text: l, onclick: () => { dr.distrib = k; upd(); } })));
    const weekCard = h('div', { class: 'rf-card' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'This week' }), h('h3', { text: 'Daily targets' })), dseg), bars,
      h('div', { class: 'rf-legend nu-mleg' }, MAC.map(([k, l]) => h('span', { class: k, text: l }))), wkNote, tbl);
    const progCard = h('div', { class: 'rf-card' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'Targets' }), h('h3', { text: 'How targets are set' }))),
      h('div', { class: 'gf-grid' }, F('Mode', sel('np-mode', [['coached', 'Coached: adapts weekly'], ['manual', 'Manual: fixed calories']], P.mode || 'coached')), F('Check-in day', sel('np-ci', C.WD.map(w => [w, w]), P.checkin || 'Sun')), F('Protein (g per lb)', inp('np-prot', mac.proteinPerLb != null ? mac.proteinPerLb : 0.9, '0.9', '0.05')), F('Fat (% of calories)', inp('np-fat', mac.fatPct != null ? Math.round(mac.fatPct * 100) : 27, '27', '1'))),
      h('p', { class: 'rf-note', id: 'np-base' }),
      h('div', { class: 'gf-grid', id: 'np-manual' }, F('Calories a day', inp('np-mk', (P.manual || {}).kcal, 'kcal')), F('Protein (g)', inp('np-mp', (P.manual || {}).p)), F('Fat (g)', inp('np-mf', (P.manual || {}).f))));
    const profCard = h('div', { class: 'rf-card' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'Starting estimate' }), h('h3', { text: 'Profile' }))),
      h('p', { class: 'rf-note', text: 'Used only to estimate expenditure before Griffin has enough logged days and weigh-ins. After that your data takes over.' }),
      h('div', { class: 'gf-grid' }, F('Sex', sel('np-sex', [['Male', 'Male'], ['Female', 'Female']], pf.sex || 'Male')), F('Birthday', h('input', { id: 'np-birth', type: 'date', value: pf.birth || '' })), F('Height (in)', inp('np-h', pf.heightIn, '70')), F('Activity outside training', sel('np-act', [[1.35, 'Mostly sitting'], [1.55, 'Some walking'], [1.75, 'On my feet'], [1.95, 'Very active']], pf.activity || 1.55)), F('Known expenditure (kcal)', inp('np-seed', P.seedExp, 'optional'), 'From another app, if you have one.')));
    const saveRow = h('div', { class: 'gf-row nu-save' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Save plan', onclick: () => savePlan(M, dr) }), h('span', { class: 'rf-note', id: 'np-msg', role: 'status' }));
    body.append(hero, goalCard, weekCard, progCard, profCard, saveRow, importCard());
    const E = M.E || 2500, L0 = M.lb || lb || 165;
    const drawChips = () => { const m = rateM.value; chips.replaceChildren(...RATE_M[m][1].map(v => h('button', { class: 'chip', type: 'button', text: (m === 'kcal' ? '±' : '') + v, 'aria-pressed': String(+rateV.value === v), onclick: () => { rateV.value = String(v); upd(); } }))); };
    const drawTable = (D, prog, wkT) => {
      tbl.replaceChildren(); if (dr.distrib !== 'custom') return;
      const head = h('div', { class: 'nu-dr nu-dr-h' }, ['Day', 'kcal', 'Week %', 'P %', 'C %', 'F %', ''].map(t => h('span', { text: t })));
      const rows = C.WD.map((w, i) => {
        const s = dr.days[w]; const dt = addDays(monday(today()), i); const t = wkT[dt]; const tot = s.p + s.c + s.f;
        const num = (k, v, aria, on) => h('input', { type: 'number', inputmode: 'numeric', step: k === 'kcal' ? '10' : '1', value: String(v), 'aria-label': w + ' ' + aria, 'data-k': k, onchange: e => on(e.target.value) });
        return h('div', { class: 'nu-dr' + (dr.pick === w ? ' pick' : ''), 'data-wd': w, onclick: e => { if (e.target.tagName !== 'INPUT') { dr.pick = w; upd(); } } },
          h('b', { text: w }),
          num('kcal', t.kcal, 'calories', v => { dr.days = share100(dr.days, w, (+v || 0) / (prog.avg * 7) * 100); dr.pick = w; upd(); }),
          h('span', { class: 'nu-share', text: r1(s.share) + '%' }),
          ...MAC.map(([k, l]) => num(k, Math.round(s[k]), l + ' percent', v => { dr.days = { ...dr.days, [w]: { ...s, ...split100(s, k, v) } }; dr.pick = w; upd(); })),
          h('span', { class: 'nu-tot' + (Math.round(tot) === 100 ? ' ok' : ' bad'), text: Math.round(tot) + '%', title: 'P ' + t.p + ' g · C ' + t.c + ' g · F ' + t.f + ' g' }));
      });
      const sumS = C.WD.reduce((a, w) => a + dr.days[w].share, 0); const sumK = Object.values(wkT).reduce((a, t) => a + t.kcal, 0);
      const foot = h('div', { class: 'nu-dr nu-dr-f' }, h('b', { text: 'Week' }), h('span', { text: fmtK(sumK) }), h('span', { class: 'nu-tot' + (Math.round(sumS) === 100 ? ' ok' : ' bad'), text: Math.round(sumS) + '%' }), h('span', { class: 'nu-dr-avg', text: 'Average ' + fmtK(sumK / 7) + ' kcal a day' }));
      const pk = dr.days[dr.pick];
      const presets = h('div', { class: 'gf-row nu-presets' },
        h('button', { class: 'nu-pill', type: 'button', text: 'Even', onclick: () => { C.WD.forEach(w => { dr.days[w] = { ...dr.days[w], share: 100 / 7 }; }); upd(); } }),
        h('button', { class: 'nu-pill', type: 'button', text: 'Higher weekend (+250 Sat, Sun)', onclick: () => { const a = prog.avg; const k = C.WD.map(w => w === 'Sat' || w === 'Sun' ? a + 250 : a - 500 / 5); const s = k.reduce((x, y) => x + y, 0); C.WD.forEach((w, i) => { dr.days[w] = { ...dr.days[w], share: k[i] / s * 100 }; }); upd(); } }),
        h('button', { class: 'nu-pill', type: 'button', text: 'From this week\'s training', onclick: () => { const t = C.weekTargets(prog, { ...D, distrib: 'training' }, monday(today()), loads(monday(today()))); const ks = Object.values(t).map(x => x.kcal); const s = ks.reduce((x, y) => x + y, 0); C.WD.forEach((w, i) => { dr.days[w] = { ...dr.days[w], share: ks[i] / s * 100 }; }); upd(); } }),
        h('button', { class: 'nu-pill', type: 'button', text: 'Use ' + dr.pick + '\'s split every day', onclick: () => { C.WD.forEach(w => { dr.days[w] = { ...dr.days[w], p: pk.p, c: pk.c, f: pk.f }; }); upd(); } }),
        h('button', { class: 'nu-pill', type: 'button', text: 'Reset splits', onclick: () => { const b = C.baseSplit(prog); C.WD.forEach(w => { dr.days[w] = { ...dr.days[w], ...b }; }); upd(); } }));
      tbl.append(presets, head, ...rows, foot);
    };
    const drawBars = (wkT) => {
      const L = loads(monday(today())); const mx = Math.max(...Object.values(wkT).map(t => t.kcal), 1);
      bars.setAttribute('aria-label', 'Daily targets this week: ' + Object.entries(wkT).map(([d, t]) => C.wdOf(d) + ' ' + t.kcal + ' kcal').join(', '));
      bars.replaceChildren(...Object.entries(wkT).map(([d, t]) => {
        const w = C.wdOf(d); const tot = t.p * 4 + t.c * 4 + t.f * 9 || 1; const H = Math.max(40, t.kcal / mx * 170);
        return h('button', { class: 'nu-sb' + (d === today() ? ' today' : '') + (dr.distrib === 'custom' && dr.pick === w ? ' pick' : ''), type: 'button', 'data-wd': w, title: w + ': ' + t.kcal + ' kcal, P ' + t.p + ' g, C ' + t.c + ' g, F ' + t.f + ' g', onclick: () => { if (dr.distrib !== 'custom') { dr.distrib = 'custom'; } dr.pick = w; upd(); setTimeout(() => { const el = tbl.querySelector('[data-wd="' + w + '"] input'); if (el) el.focus(); }, 30); } },
          h('span', { class: 'nu-sb-k', text: fmtK(t.kcal) }),
          h('span', { class: 'nu-sb-col', style: 'height:' + H.toFixed(0) + 'px' }, h('i', { class: 'f', style: 'flex:' + (t.f * 9 / tot).toFixed(3) }), h('i', { class: 'c', style: 'flex:' + (t.c * 4 / tot).toFixed(3) }), h('i', { class: 'p', style: 'flex:' + (t.p * 4 / tot).toFixed(3) })),
          h('b', { text: w }), h('small', { text: t.p + 'P · ' + t.c + 'C · ' + t.f + 'F' }), L[d] ? h('small', { class: 'nu-sb-run', text: r0(L[d]) + ' min' }) : null);
      }));
    };
    const upd = () => {
      const D = readPlan(M, dr); const mode = D.mode; $('np-manual').hidden = mode !== 'manual';
      dseg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dist === dr.distrib)));
      const gk = D.goal.kind; ['np-goal', 'np-rate-v', 'np-rate-m', 'np-kpl'].forEach(id => { $(id).disabled = gk === 'maintain'; });
      $('np-kpl').placeholder = gk === 'lose' ? '3500' : '1700';
      drawChips();
      const prog = C.program(D, E, L0, today()); if (!dr.days) dr.days = C.dayPlan(D, prog);
      const b = C.baseSplit(prog); $('np-base').textContent = 'Default split: protein ' + b.p + '%, carbs ' + b.c + '%, fat ' + b.f + '% of calories (adds to 100%). ' + (dr.distrib === 'custom' ? 'In Custom, each day keeps its own split below.' : '');
      const wkT = C.weekTargets(prog, { ...D, days: dr.days }, monday(today()), loads(monday(today())));
      const perWk = C.lbPerWeek(D.goal, L0); const dK = Math.round(C.goalDelta(D.goal, L0));
      eq.textContent = gk === 'maintain' ? 'Maintaining: targets match expenditure.' : '= ' + sgn(perWk) + ' lb a week (' + r1(Math.abs(perWk) / L0 * 100) + '% of body weight) = ' + (dK >= 0 ? '+' : '−') + fmtK(Math.abs(dK)) + ' kcal a day vs expenditure';
      wkNote.textContent = dr.distrib === 'training' ? 'Adds about 7 kcal per training minute above your weekly average (from planned runs and lifts), all as carbs. The weekly total stays the same.' : dr.distrib === 'custom' ? 'Tap a bar or edit a row. Changing a day\'s calories moves the other days so the week still adds to 100%; changing a macro moves carbs (or fat, when you change carbs) so the day adds to 100%.' : 'Same calories and macros every day. Pick Custom to set each day.';
      drawBars(wkT); drawTable(D, prog, wkT);
      const left = D.goal.goalLb ? D.goal.goalLb - L0 : 0; const eta = perWk && left && Math.sign(perWk) === Math.sign(left) ? addDays(today(), Math.ceil(Math.abs(left / perWk) * 7)) : null;
      const avgM = k => Object.values(wkT).reduce((a, t) => a + t[k], 0) / 7;
      hero.replaceChildren(h('p', { class: 'eyebrow', text: M.E ? 'Your plan' : 'Your plan (estimated until you log a few days)' }),
        h('div', { class: 'nu-big' }, fmtK(prog.avg), h('small', { text: ' kcal a day on average' })),
        h('div', { class: 'nu-hchips' }, MAC.map(([k, l, kc]) => h('span', { class: 'nu-hc ' + k }, h('b', { text: r0(avgM(k)) + 'g' }), ' ' + l + ' · ' + Math.round(avgM(k) * kc / prog.avg * 100) + '%'))),
        h('p', { class: 'rf-note', text: 'Expenditure ' + fmtK(E) + ' kcal. ' + (gk === 'maintain' ? 'Maintaining.' : (gk === 'gain' ? 'Gaining ' : 'Losing ') + r1(Math.abs(perWk)) + ' lb a week (' + (dK >= 0 ? '+' : '−') + fmtK(Math.abs(dK)) + ' kcal a day).') + (eta ? ' Reach ' + r1(D.goal.goalLb) + ' lb around ' + fmtD(eta, '%-d %b %Y') + '.' : '') + (M.prog && !M.live && mode !== 'manual' && Math.abs(M.prog.avg - prog.avg) >= 10 ? ' Current targets average ' + fmtK(M.prog.avg) + ' kcal until you save or the next check-in.' : '') }));
    };
    // switching units keeps the same rate, restated
    let rmPrev = rm;
    rateM.addEventListener('change', () => {
      const m = rateM.value; const G = readPlan(M, dr).goal; const was = { ...G, rateMode: rmPrev, ratePct: +rateV.value, rateLb: +rateV.value, rateKcal: +rateV.value };
      const wk = Math.abs(C.lbPerWeek({ ...was, kind: G.kind === 'maintain' ? 'gain' : G.kind }, L0));
      rateV.value = String(m === 'pct' ? Math.round(wk / L0 * 10000) / 100 : m === 'lb' ? Math.round(wk * 100) / 100 : Math.round(wk * C.kplOf(G) / 7 / 10) * 10);
      rmPrev = m; upd();
    });
    body.querySelectorAll('input,select').forEach(el => { if (!el.closest('#nu-import') && !el.closest('.nu-dtbl') && el !== rateM) { el.addEventListener('input', upd); el.addEventListener('change', upd); } });
    upd();
  }
  function readPlan(M, dr) {
    const v = id => $(id) ? $(id).value : ''; const n = id => { const x = +v(id); return isFinite(x) && v(id) !== '' ? x : null; };
    const P = { ...M.P }; const old = P.goal || {};
    const kind = v('np-kind'); const start = v('np-start') || today();
    const startRow = M.rows.filter(r => r.date <= start && r.trend != null).pop();
    const rm = v('np-rate-m') || 'pct'; const rv = Math.abs(n('np-rate-v') || 0);
    P.goal = { kind, goalLb: kind === 'maintain' ? null : n('np-goal'), rateMode: rm, ratePct: rm === 'pct' ? rv : null, rateLb: rm === 'lb' ? rv : null, rateKcal: rm === 'kcal' ? rv : null, kcalPerLb: n('np-kpl'), start, startLb: old.start === start && old.startLb ? old.startLb : (startRow ? r1(startRow.trend) : (M.lb ? r1(M.lb) : null)) };
    if (kind === 'maintain') { P.goal.ratePct = 0; }
    P.mode = v('np-mode') || 'coached'; P.macros = { proteinPerLb: n('np-prot') || 0.9, fatPct: (n('np-fat') || 27) / 100 }; P.distrib = dr ? dr.distrib : (P.distrib || 'flat'); P.checkin = v('np-ci') || 'Sun';
    P.manual = { kcal: n('np-mk'), p: n('np-mp'), f: n('np-mf') };
    if (dr && dr.days) { P.days = Object.fromEntries(C.WD.map(w => { const s = dr.days[w]; const p = Math.round(s.p), f = Math.round(s.f); return [w, { share: Math.round(s.share * 100) / 100, p, f, c: Math.max(0, 100 - p - f) }]; })); delete P.weekday; }
    P.profile = { sex: v('np-sex') || 'Male', birth: v('np-birth') || null, heightIn: n('np-h'), activity: +v('np-act') || 1.55 }; P.seedExp = n('np-seed');
    return P;
  }
  async function savePlan(M, dr) {
    const P = readPlan(M, dr); const msg = $('np-msg');
    if (P.goal.kind !== 'maintain' && !(P.goal.goalLb > 0)) { msg.textContent = 'Enter a goal weight.'; return; }
    if (P.goal.kind !== 'maintain' && !(C.lbPerWeek(P.goal, M.lb || 165))) { msg.textContent = 'Enter a rate above zero.'; return; }
    if (P.goal.kind !== 'maintain' && M.lb && Math.sign(P.goal.goalLb - M.lb) !== (P.goal.kind === 'gain' ? 1 : -1)) { msg.textContent = 'That goal weight is on the wrong side of your current trend (' + r1(M.lb) + ' lb).'; return; }
    if (P.mode === 'manual' && !(P.manual.kcal > 0)) { msg.textContent = 'Enter your calorie target for manual mode.'; return; }
    if (P.days) { const bad = C.WD.filter(w => { const s = P.days[w]; return s.p + s.c + s.f !== 100; }); const sh = C.WD.reduce((a, w) => a + P.days[w].share, 0); if (bad.length || Math.abs(sh - 100) > 0.5) { msg.textContent = bad.length ? 'Macros for ' + bad.join(', ') + ' do not add to 100%.' : 'Daily shares add to ' + r1(sh) + '%, not 100%.'; return; } }
    // the saved program starts now, from today's expenditure (recomputed with the new profile/seed)
    const rows = C.build(days(), P, today()); const last = rows[rows.length - 1];
    if (last && last.exp && last.trend) P.program = C.program(P, last.exp, last.trend, today());
    await savePrefs(P); const done = 'Plan saved. ' + (P.program ? 'Targets average ' + fmtK(P.program.avg) + ' kcal a day.' : ''); toast(done); if ($('np-msg')) $('np-msg').textContent = done;
  }
  function importCard() {
    const fi = h('input', { type: 'file', id: 'nu-file', multiple: true, accept: '.xlsx,.csv', hidden: true });
    const drop = h('label', { class: 'gf-drop', for: 'nu-file' }, h('b', { text: 'Choose MacroFactor or Cronometer exports' }), h('span', { text: 'MacroFactor: Settings, Data management, Export (.xlsx). Cronometer: Settings, Account, Export data (daily nutrition and weight .csv). You can pick several files at once.' }));
    const out = h('div', { class: 'nu-imp-out', role: 'status' });
    fi.addEventListener('change', async () => {
      const files = [...fi.files]; if (!files.length) return; out.replaceChildren(h('p', { class: 'rf-note', text: 'Reading ' + files.length + ' file' + (files.length > 1 ? 's' : '') + '…' }));
      let B; try { B = await NutriImport.read(files); } catch (e) { out.replaceChildren(h('p', { class: 'rf-note cal-warn', text: 'Could not read: ' + (e.message || e) })); return; }
      const ds = Object.values(B.days); const withI = ds.filter(d => d.intake).length, withW = ds.filter(d => d.weight).length;
      const kept = ds.filter(d => { const ex = dayDoc(d.date); return ex && (ex.items || []).length && d.intake; }).length;
      const dates = ds.map(d => d.date).sort();
      out.replaceChildren(h('ul', { class: 'int-list' }, B.notes.map(t => h('li', { text: t }))),
        h('p', { class: 'rf-note', text: ds.length ? withI + ' days of food and ' + withW + ' weigh-ins from ' + fmtD(dates[0]) + ' to ' + fmtD(dates[dates.length - 1]) + '. ' + (kept ? kept + ' days you already logged in Griffin keep their food. ' : '') + (B.prefs.goal || B.prefs.program ? 'Your goal, targets and profile from MacroFactor replace the ones here.' : '') : 'Nothing to import.' }),
        ds.length ? h('div', { class: 'gf-row' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Import', onclick: async e => { e.target.disabled = true; try { await applyImport(B); out.replaceChildren(h('p', { class: 'rf-note', text: 'Imported. Check Progress.' })); toast('History imported.'); } catch (err) { console.error(err); e.target.disabled = false; out.append(h('p', { class: 'rf-note cal-warn', text: 'Import failed: ' + (err.message || err) })); } } }), h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: () => { fi.value = ''; out.replaceChildren(); } })) : null);
    });
    return h('div', { class: 'rf-card', id: 'nu-import' }, h('div', { class: 'rf-card-h' }, h('div', null, h('p', { class: 'eyebrow', text: 'History' }), h('h3', { text: 'Import from MacroFactor or Cronometer' }))), fi, drop, out);
  }
  async function applyImport(B) {
    const map = {};
    Object.values(B.days).forEach(d => {
      const ex = dayDoc(d.date); const nd = ex ? { ...ex } : { date: d.date, items: [] }; delete nd.id;
      if (d.intake && !(nd.items || []).length) nd.intake = d.intake;
      if (d.weight && nd.weight_src !== 'griffin') { nd.weight = d.weight; nd.weight_src = 'import'; }
      ['mf_exp', 'mf_trend', 'partial'].forEach(k => { if (d[k] != null) nd[k] = d[k]; });
      if (d.target && !(nd.target && nd.target.src === 'griffin')) nd.target = d.target;
      map['nutrition/days/' + d.date] = nd;
    });
    const have = new Set(foods().map(f => f.id));
    B.foods.forEach(f => { const id = slug(f.name); if (!have.has(id)) map['nutrition/foods/' + id] = { ...f, used: 0, last: '' }; });
    const p = B.prefs; if (Object.keys(p).length) { const P = { ...prefs() }; ['profile', 'goal', 'weekday', 'macros', 'distrib', 'program'].forEach(k => { if (p[k]) P[k] = p[k]; }); if (!P.mode) P.mode = 'coached'; map['prefs_nutrition'] = P; }
    await putMany(map);
  }
  // ---------- wiring ----------
  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-nv]'); if (!b) return; st.view = b.dataset.nv; render(); });
  let typing = false;
  document.addEventListener('focusin', e => { typing = !!(e.target.closest && e.target.closest('#nutrition') && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)); });
  document.addEventListener('focusout', () => { typing = false; });
  dash.onData(() => { if (typing && st.view === 'plan') return; render(); });
  window.addEventListener('rf-tab', () => { render(); if (window.RF.top && RF.top() === 'nutrition' && catState.status === 'idle') setTimeout(() => cat('load').catch(() => {}), 1500); });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (st.view === 'progress') render(); }, 200); });
  window.GriffinNutrition = { render, model, searchFoods, _st: st };
})();
