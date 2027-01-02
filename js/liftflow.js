// Lift builder and guided logger.
// Builder (Lift > Plan): tap or drag exercises from the library into blocks; tap "Superset" on a block and the
// next exercises you tap join it; link / unlink blocks; steppers for sets. Same feel as the run builder.
// Guided logger (Lift > Log): tap today's session, enter reps / load for each exercise in the current superset
// round, save, and it moves to the next round and block. Text entry stays available and goes through a review screen.
(function () {
  const LP = window.RFLiftPlan; if (!LP || !LP._) return;
  const I = LP._; const { h, fmtD } = window.RF; const $ = id => document.getElementById(id);
  const ex = LP.ex, MNAME = LP.MNAME;
  const clone = o => JSON.parse(JSON.stringify(o));
  const WU = 'Warm-up';
  const cleanLoad = v => { const t = String(v || ''); if (/^bw$|bodyweight/i.test(t.trim())) return 'BW'; const m = t.match(/(\+)?\s*(\d+(?:\.\d+)?)\s*(kg|lb|lbs|#|p)?\b/i); if (!m) return ''; return (m[1] ? '+' : '') + m[2] + (m[3] && /kg/i.test(m[3]) ? ' kg' : m[3] && /p/i.test(m[3]) ? ' pood' : ' lb'); };

  // ---------- library filters ----------
  const MF = [['All', null], ['Chest', ['chest']], ['Back', ['lats', 'middle back', 'traps']], ['Shoulders', ['shoulders']], ['Arms', ['biceps', 'triceps', 'forearms']], ['Legs', ['quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors']], ['Core', ['abdominals', 'lower back']]];
  const EF = [['Any', null], ['KB', 'kettlebells'], ['DB', 'dumbbell'], ['Barbell', 'barbell'], ['Bodyweight', 'body only'], ['Rings', 'rings'], ['Cable', 'cable'], ['Machine', 'machine']];
  const STARTERS = [
    ['KB full body', 'pullups;weighted-pull-ups,single-arm-kettlebell-overhead-press;weighted-decline-push-up-kb-handles,two-arm-kettlebell-swing;one-arm-kettlebell-row,kettlebell-split-squat;two-hand-kettlebell-curl,weighted-ring-dips', [WU]],
    ['Gym upper (bench day)', 'barbell-bench-press-medium-grip;pullups,standing-military-press;bent-over-barbell-row,barbell-incline-bench-press-medium-grip;two-hand-kettlebell-curl,ez-bar-skullcrusher', []],
    ['Legs + core', 'kettlebell-split-squat,kettlebell-b-stance-rdl;goblet-squat,weighted-hip-bridge;kettlebell-lateral-squat,plank', []],
    ['Pull focus', 'weighted-pull-ups;one-arm-dumbbell-row,hammer-curls;ring-row,two-hand-kettlebell-curl', []],
    ['Push focus', 'barbell-bench-press-medium-grip;standing-military-press,weighted-ring-dips;weighted-decline-push-up-kb-handles,ez-bar-skullcrusher', []]
  ].map(([title, spec, labels]) => ({ title, blocks: spec.split(';').map((b, i) => ({ label: labels[i] || '', items: b.split(',').map(id => ({ ex: id, sets: 3, reps: i === 0 && labels[0] === WU ? '5' : '', load: '', note: '' })) })) }));

  // ---------- builder state ----------
  let B = blank(); let F = { q: '', m: 0, e: 0 }; let swap = null; let lastAdd = ''; // swap = {bi, ii} when replacing an exercise
  function blank(date) { return { id: null, date: date || I.today(), title: '', notes: '', order: null, done: 0, extra: {}, tpl: null, blocks: [], active: null }; }
  const working = () => B.blocks.flatMap(b => b.label === WU ? [] : b.items);
  function autoName() { const m = LP.muscleSets(working()); const G = I.GROUPS; const hit = g => G.find(x => x[0] === g)[1].some(k => (m.get(k) || 0) >= 2); if (hit('Push') && hit('Pull') && hit('Legs')) return 'Full body'; const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => MNAME[k]); return top.length ? top.join(' + ') : 'Lift'; }
  function prefill(id) { // last time's reps and load for this exercise, so a new row starts from history
    const f = I.lastFor(id, B.date); if (!f) return { reps: '', load: '' };
    const per = f.per ? f.per.split(',').map(Number) : []; const r = per.length ? Math.round(per.reduce((a, b) => a + b, 0) / per.length) : '';
    return { reps: r ? String(r) : '', load: cleanLoad(f.load) };
  }
  function addEx(id, bi) {
    const pf = prefill(id); const it = { ex: id, sets: 3, reps: pf.reps, load: pf.load, note: '' };
    if (swap) { const o = B.blocks[swap.bi].items[swap.ii]; B.blocks[swap.bi].items[swap.ii] = { ...o, ex: id, reps: o.reps || pf.reps, load: pf.load || o.load }; swap = null; render(); return; }
    const target = bi != null ? bi : B.active;
    if (target != null && B.blocks[target]) { const b = B.blocks[target]; it.sets = (b.items[0] && b.items[0].sets) || 3; b.items.push(it); }
    else { B.blocks.push({ label: '', items: [it] }); }
    const bi2 = target != null ? target : B.blocks.length - 1; lastAdd = 'Added ' + ex(id).name + ' to ' + blockName(bi2) + ' · ' + B.blocks.length + (B.blocks.length > 1 ? ' blocks' : ' block');
    render(); flashLast(bi2); if (innerWidth <= 900 && window.RF && RF.toast) RF.toast(lastAdd);
  }
  function flashLast(bi) { requestAnimationFrame(() => { const el = $('lbx-canvas') && $('lbx-canvas').querySelectorAll('.lbx-block')[bi]; if (el) { el.classList.add('pulse'); setTimeout(() => el.classList.remove('pulse'), 600); } }); }

  // ---------- library (left) ----------
  function results() {
    const mus = MF[F.m][1], eq = EF[F.e][1];
    let list;
    if (!F.q.trim()) {
      const u = new Map(); I.facts().forEach(f => u.set(f.ex, (u.get(f.ex) || 0) + 1)); I.setUses(u);
      list = [...u.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => I.EX.get(id)).filter(Boolean);
      if (mus || eq) list = LP.search('', {}).filter(x => (!mus || x.pri.some(m => mus.includes(m))) && (!eq || x.eq === eq)).sort((a, b) => (u.get(b.id) || 0) - (u.get(a.id) || 0) || (b.mech === 1) - (a.mech === 1) || a.name.localeCompare(b.name));
    } else list = LP.search(F.q, {}).filter(x => (!mus || x.pri.some(m => mus.includes(m)) || x.sec.some(m => mus.includes(m))) && (!eq || x.eq === eq));
    return list.slice(0, 40);
  }
  function renderLib() {
    const el = $('lbx-lib'); if (!el) return;
    const head = $('lbx-libh');
    head.replaceChildren(swap ? h('div', { class: 'lbx-mode swap' }, h('span', { text: 'Replacing ' + ex(B.blocks[swap.bi].items[swap.ii].ex).name + ': tap the new exercise' }), h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: () => { swap = null; render(); } }))
      : B.active != null && B.blocks[B.active] ? h('div', { class: 'lbx-mode' }, h('span', { text: 'Adding to ' + blockName(B.active) + '. Tap exercises to superset them.' }), h('button', { class: 'tb-btn', type: 'button', text: 'Done', onclick: () => { B.active = null; render(); } }))
      : h('div', { class: 'lbx-mode idle' + (lastAdd ? ' added' : ''), text: lastAdd || 'Tap an exercise to add it as a new block, or drag it onto a block to superset.' }));
    const R = results(); const u = I.uses();
    el.replaceChildren(...(R.length ? R.map(x => { const b = h('button', { type: 'button', class: 'lbx-ex', draggable: true, onclick: () => addEx(x.id) },
      h('b', { text: x.name }), h('small', { text: [I.EQN[x.eq] || x.eq, x.pri.map(m => MNAME[m]).join(', ')].filter(Boolean).join(' · ') + (u.get(x.id) ? ' · done ' + u.get(x.id) + '×' : '') }));
      b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/lb-ex', x.id); e.dataTransfer.effectAllowed = 'copy'; }); return b; })
      : [h('p', { class: 'rf-note', text: F.q ? 'No match. Add it as your own exercise below.' : 'Nothing logged yet in this group. Search above.' })]));
    if (!F.q.trim() && !MF[F.m][1] && !EF[F.e][1] && R.length) el.prepend(h('div', { class: 'rp-lh', text: 'Your usual' }));
  }
  function renderFilters() {
    const el = $('lbx-filt'); if (!el) return;
    const row = (arr, k) => h('div', { class: 'chips' }, arr.map(([lab], i) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(F[k] === i), text: lab, onclick: () => { F[k] = i; renderFilters(); renderLib(); } })));
    el.replaceChildren(row(MF, 'm'), row(EF, 'e'));
  }
  function renderTpl() {
    const el = $('lbx-tpl'); if (!el) return;
    const T = I.templates();
    const item = (t, mine) => h('div', { class: 'rp-li' },
      h('button', { class: 'rp-lgo', type: 'button', onclick: () => { B.blocks = clone(t.L ? t.L.blocks : t.blocks).map(b => ({ ...b, items: b.items.map(i => { const { log, ...r } = i; return r; }) })); B.title = t.title; if (mine) B.tplSrc = t.id; render(); } },
        h('b', { text: t.title }), h('small', { text: (t.L ? t.L.blocks : t.blocks).map(b => b.items.map(i => ex(i.ex).name.replace(/^(Weighted|Single-Arm|Two-Hand|Two-Arm|One-Arm|Barbell|Kettlebell)\s+/i, '').split(' ').slice(0, 2).join(' ')).join(' + ')).slice(0, 3).join(' · ') + '…' })),
      mine ? h('button', { class: 'tb-btn', type: 'button', text: 'Edit', onclick: () => { B = blank(); B.tpl = t.id; B.title = t.title; B.blocks = clone(t.L.blocks); render(); top(); } }) : null,
      mine ? h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Delete template ' + t.title, onclick: async e => { const b = e.currentTarget; if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Delete?'; return; } await I.write((db, uid) => db.doc('data/users/' + uid + '/lift/templates/' + t.id).delete()); } }) : null);
    el.replaceChildren(h('div', { class: 'rp-lh', text: 'Your templates' }), ...(T.length ? T.map(t => item(t, true)) : [h('p', { class: 'rf-note', text: 'Build a session, then Save as template.' })]),
      h('div', { class: 'rp-lh', text: 'Starters' }), ...STARTERS.map(t => item(t, false)));
  }

  // ---------- canvas (right) ----------
  const blockName = bi => { const b = B.blocks[bi]; if (!b) return ''; if (b.label === WU) return 'Warm-up'; return (b.items.length > 1 ? 'Superset ' : 'Block ') + I.L_(bi, B.blocks); };
  function stepper(get, set, lab) {
    const v = h('input', { type: 'text', inputmode: 'numeric', value: String(get() || ''), 'aria-label': lab, oninput: e => { set(+e.target.value || ''); summary(); } });
    return h('span', { class: 'lbx-step' }, h('button', { type: 'button', class: 'tb-btn', text: '−', 'aria-label': 'Fewer ' + lab, onclick: () => { set(Math.max(1, (+get() || 1) - 1)); v.value = get(); summary(); } }), v, h('button', { type: 'button', class: 'tb-btn', text: '+', 'aria-label': 'More ' + lab, onclick: () => { set((+get() || 0) + 1); v.value = get(); summary(); } }));
  }
  function itemEl(b, bi, it, ii) {
    const x = ex(it.ex); const ss = b.items.length > 1;
    const txt = (k, ph, w) => h('input', { type: 'text', value: it[k] || '', placeholder: ph, style: 'width:' + w, 'aria-label': k, oninput: e => { it[k] = e.target.value; } });
    const row = h('div', { class: 'lbx-item', draggable: true },
      h('span', { class: 'rp-grip', title: 'Drag to move', text: '⠿' }),
      h('span', { class: 'lb-tag', text: b.label === WU ? 'W' : I.L_(bi, B.blocks) + (ss ? ii + 1 : '') }),
      h('button', { type: 'button', class: 'lbx-name', title: 'Tap to swap for another exercise', onclick: () => { swap = { bi, ii }; render(); const q = $('lbx-q'); if (q) { q.focus(); } } }, h('b', { text: x.name }), h('small', { text: x.pri.map(m => MNAME[m]).join(', ') + (x.sec.length ? ' · ' + x.sec.map(m => MNAME[m]).join(', ') : '') })),
      h('div', { class: 'lbx-nums' }, h('label', null, 'Sets', stepper(() => it.sets, v => { it.sets = v; }, 'sets')), h('label', null, 'Reps', LP.numIn({ value: parseInt(it.reps) || '', ph: '8', w: '3.6em', label: 'Reps', on: v => { it.reps = v === '' ? '' : String(Math.round(+v)); } })), h('label', null, LP.isBW(it.ex) ? 'Added lb' : 'Lb', LP.numIn({ dec: true, value: LP.lbOf(it.load), ph: LP.isBW(it.ex) ? 'BW' : 'lb', w: '5em', label: 'Load in lb', on: v => { it.load = LP.toLoad(it.ex, v); } }))),
      h('div', { class: 'rp-x' },
        ss ? h('button', { class: 'tb-btn', type: 'button', text: 'Unlink', title: 'Move into its own block', onclick: () => { b.items.splice(ii, 1); B.blocks.splice(bi + 1, 0, { label: '', items: [it] }); render(); } }) : null,
        h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Remove ' + x.name, onclick: () => { b.items.splice(ii, 1); if (!b.items.length) { B.blocks.splice(bi, 1); if (B.active === bi) B.active = null; } render(); } })));
    row.addEventListener('dragstart', e => { e.stopPropagation(); e.dataTransfer.setData('text/lb-item', bi + ':' + ii); e.dataTransfer.effectAllowed = 'move'; row.classList.add('dragging'); });
    row.addEventListener('dragend', () => row.classList.remove('dragging'));
    row.querySelector('.rp-grip').addEventListener('pointerdown', e => touchDrag(e, bi, ii, row));
    return row;
  }
  function blockEl(b, bi) {
    const ss = b.items.length > 1, wu = b.label === WU, act = B.active === bi;
    const mv = d => { const j = bi + d; if (j < 0 || j >= B.blocks.length) return; [B.blocks[bi], B.blocks[j]] = [B.blocks[j], B.blocks[bi]]; if (B.active === bi) B.active = j; render(); };
    const el = h('div', { class: 'lbx-block' + (ss ? ' ss' : '') + (wu ? ' wu' : '') + (act ? ' active' : ''), 'data-bi': bi },
      h('div', { class: 'lbx-bh' },
        h('b', { text: blockName(bi) }), h('span', { class: 'lbx-kind', text: wu ? 'not counted in volume' : ss ? 'alternate, rest after each round' : 'straight sets' }),
        h('div', { class: 'rp-x' },
          h('button', { class: 'tb-btn', type: 'button', text: wu ? 'Working' : 'Warm-up', title: wu ? 'Count this block as working sets' : 'Mark as warm-up', onclick: () => { b.label = wu ? '' : WU; render(); } }),
          h('button', { class: 'tb-btn', type: 'button', text: '↑', 'aria-label': 'Move block up', disabled: bi === 0, onclick: () => mv(-1) }),
          h('button', { class: 'tb-btn', type: 'button', text: '↓', 'aria-label': 'Move block down', disabled: bi === B.blocks.length - 1, onclick: () => mv(1) }),
          h('button', { class: 'tb-btn', type: 'button', text: '⧉', title: 'Duplicate block', 'aria-label': 'Duplicate block', onclick: () => { B.blocks.splice(bi + 1, 0, clone(b)); render(); } }),
          h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Remove block', onclick: () => { B.blocks.splice(bi, 1); B.active = null; render(); } }))),
      b.items.map((it, ii) => itemEl(b, bi, it, ii)),
      h('button', { class: 'lbx-addss' + (act ? ' on' : ''), type: 'button', text: act ? 'Tap exercises on the left to add them here · Done' : '+ Superset with…', onclick: () => { B.active = act ? null : bi; swap = null; render(); } }));
    el.addEventListener('dragover', e => { e.preventDefault(); e.stopPropagation(); el.classList.add('over'); });
    el.addEventListener('dragleave', () => el.classList.remove('over'));
    el.addEventListener('drop', e => { e.preventDefault(); e.stopPropagation(); el.classList.remove('over'); dropOn(e.dataTransfer, { bi }); });
    return el;
  }
  function linkEl(bi) { // between block bi and bi+1
    const a = B.blocks[bi], b = B.blocks[bi + 1]; if (!a || !b || a.label === WU || b.label === WU) return h('div', { class: 'lbx-gap', 'data-gap': bi + 1 });
    return h('div', { class: 'lbx-gap', 'data-gap': bi + 1 }, h('button', { class: 'lbx-link', type: 'button', text: '⇅ Superset these', title: 'Merge into one superset', onclick: () => { a.items.push(...b.items); B.blocks.splice(bi + 1, 1); render(); } }));
  }
  function dropOn(dt, at) {
    const id = dt.getData('text/lb-ex'), src = dt.getData('text/lb-item');
    if (id) { if (at.bi != null) addEx(id, at.bi); else { const pf = prefill(id); B.blocks.splice(at.gap, 0, { label: '', items: [{ ex: id, sets: 3, reps: pf.reps, load: pf.load, note: '' }] }); render(); } return; }
    if (src) moveItem(...src.split(':').map(Number), at);
  }
  function moveItem(bi, ii, at) {
    const from = B.blocks[bi]; if (!from) return; const [it] = from.items.splice(ii, 1);
    let tb = at.bi, gap = at.gap;
    if (!from.items.length) { B.blocks.splice(bi, 1); if (tb != null && tb > bi) tb--; if (gap != null && gap > bi) gap--; }
    if (tb != null && B.blocks[tb]) B.blocks[tb].items.push(it); else B.blocks.splice(gap != null ? gap : B.blocks.length, 0, { label: '', items: [it] });
    render();
  }
  function touchDrag(e, bi, ii, row) {
    if (e.pointerType === 'mouse') return; e.preventDefault(); row.classList.add('dragging'); let at = null;
    const mv = ev => { document.querySelectorAll('.lbx-block.over,.lbx-gap.over').forEach(x => x.classList.remove('over')); const t = document.elementFromPoint(ev.clientX, ev.clientY); const g = t && t.closest('.lbx-gap'), bl = t && t.closest('.lbx-block'); if (g) { at = { gap: +g.dataset.gap }; g.classList.add('over'); } else if (bl) { at = { bi: +bl.dataset.bi }; bl.classList.add('over'); } else at = null; };
    const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); row.classList.remove('dragging'); document.querySelectorAll('.lbx-block.over,.lbx-gap.over').forEach(x => x.classList.remove('over')); if (at && !(at.bi === bi)) moveItem(bi, ii, at); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  }
  function summary() {
    const el = $('lbx-sum'); if (!el) return; const it = working(); const m = LP.muscleSets(it); const sets = it.reduce((a, i) => a + (+i.sets || 0), 0);
    el.replaceChildren(h('div', { class: 'rp-kpi' }, h('b', { text: String(sets) }), h('small', { text: 'working sets' })), h('div', { class: 'rp-kpi' }, h('b', { text: String(I.estMin({ blocks: B.blocks })) }), h('small', { text: 'min' })),
      h('div', { class: 'lb-mchips' }, m.size ? I.chipsFor(m, 8) : h('span', { class: 'rf-note', text: 'Muscles show here as you add exercises.' })));
    const t = $('lbx-title'); if (t) t.placeholder = autoName();
  }
  function renderCanvas() {
    const cv = $('lbx-canvas'); if (!cv) return;
    const kids = []; B.blocks.forEach((b, bi) => { kids.push(linkEl(bi - 1 < 0 ? -1 : bi - 1)); kids.push(blockEl(b, bi)); }); kids.push(h('div', { class: 'lbx-gap end', 'data-gap': B.blocks.length }));
    kids[0] = h('div', { class: 'lbx-gap', 'data-gap': 0 });
    cv.replaceChildren(...kids);
    if (!B.blocks.length) cv.appendChild(h('div', { class: 'rp-empty', text: 'Tap exercises on the left (or a template) to start. Each tap adds a block; "+ Superset with…" on a block makes the next taps join it.' }));
    cv.querySelectorAll('.lbx-gap').forEach(g => { g.addEventListener('dragover', e => { e.preventDefault(); g.classList.add('over'); }); g.addEventListener('dragleave', () => g.classList.remove('over')); g.addEventListener('drop', e => { e.preventDefault(); g.classList.remove('over'); dropOn(e.dataTransfer, { gap: +g.dataset.gap }); }); });
    const hd = $('lbx-head'); if (hd) hd.textContent = B.tpl ? (B.tpl === 'new' ? 'New template' : 'Edit template') : B.id ? 'Edit session' : 'Build a session';
    $('lbx-date').hidden = !!B.tpl; $('lbx-date').value = B.date; $('lbx-title').value = B.title || '';
    $('lbx-del').hidden = !B.id || !!B.done || B.blocks.some(b => b.items.some(i => Array.isArray(i.log) && i.log.length)); $('lbx-save').textContent = B.tpl ? 'Save template' : B.id ? 'Save changes' : 'Save to calendar';
    $('lbx-savetpl').hidden = !!B.tpl;
    summary();
  }
  function render() { I.syncUserLib(); renderLib(); renderCanvas(); }
  const msg = t => { const m = $('lbx-msg'); if (m) m.textContent = t || ''; };
  const top = () => { const p = $('lift-plan'); if (p && p.scrollIntoView) p.scrollIntoView({ block: 'start' }); };

  // ---------- save ----------
  function rowData() {
    const L = { v: 1, blocks: I.clean(B.blocks) };
    const d = { date: B.date, kind: 'lift', title: (B.title || '').trim() || autoName(), notes: B.notes || '', steps: '[]', planned_mi: 0, planned_min: I.estMin(L), planned_pts: 0, order: B.order || 0, lift: JSON.stringify(L), lift_done: B.done ? 1 : 0 };
    if (B.extra && B.extra.coros_id && B.extra.coros_date === B.date) { d.coros_id = B.extra.coros_id; d.coros_date = B.extra.coros_date; }
    return d;
  }
  async function save() {
    if (!B.blocks.length) { msg('Add at least one exercise.'); return; }
    if (B.tpl) return saveTpl();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(B.date || '')) { msg('Pick a date.'); return; }
    if (B.order == null) { const P = dash.data('plan'); B.order = ((P && P.data) || []).filter(p => p.date === B.date).length; }
    if (!B.id) { const ph = I.placeholder(B.date); if (ph) { B.id = ph.id; B.order = ph.order || 0; if (ph.coros_id) B.extra = { coros_id: ph.coros_id, coros_date: ph.coros_date }; } }
    const id = B.id || I.newId(); const data = rowData();
    if (await I.write((db, uid) => db.doc(I.wPath(uid, id)).set(data))) { msg('Saved to ' + fmtD(B.date, '%a %-d %b') + '.'); B.id = id; renderCanvas(); } else msg('That wasn\'t saved. Try again.');
  }
  async function saveTpl() {
    if (!B.blocks.length) { msg('Add at least one exercise.'); return; }
    const title = (B.title || '').trim() || autoName(); const L = { v: 1, blocks: I.clean(B.blocks).map(b => ({ ...b, items: b.items.map(({ log, ...i }) => i) })) };
    const id = B.tpl && B.tpl !== 'new' ? B.tpl : 't' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    const ok = await I.write((db, uid) => db.doc('data/users/' + uid + '/lift/templates/' + id).set({ title, lift: JSON.stringify(L) }));
    msg(ok ? 'Saved template "' + title + '".' : 'Template wasn\'t saved.'); if (ok && B.tpl) { B = blank(); render(); }
  }

  // ---------- public: open the builder with a session ----------
  function editIn(row, date) {
    const L = row ? (LP.parseLift(row) || { blocks: [] }) : { blocks: [] };
    B = blank(row ? row.date : date); if (row) Object.assign(B, { id: row.id, title: row.title || '', notes: row.notes || '', order: row.order, done: +row.lift_done || 0, extra: { coros_id: row.coros_id, coros_date: row.coros_date }, blocks: clone(L.blocks) });
    if (row && !L.blocks.length && row.notes && /\d\s*x/i.test(row.notes)) B.blocks = LP.parse(row.notes);
    if (window.RF.show) window.RF.show('lift-plan', 'lift'); wire(); render(); msg(''); top();
  }
  function repeat(p) { editIn(p); B.id = null; B.order = null; B.done = 0; B.extra = {}; B.date = I.today() > p.date ? I.today() : p.date; B.blocks.forEach(b => b.items.forEach(i => { delete i.log; })); render(); msg('Copy of ' + (p.title || 'session') + '. Pick a date and save.'); }

  function wire() {
    const q = $('lbx-q'); if (!q || q.dataset.w) return; q.dataset.w = 1;
    q.addEventListener('input', e => { F.q = e.target.value; renderLib(); });
    $('lbx-date').addEventListener('input', e => { B.date = e.target.value; });
    $('lbx-title').addEventListener('input', e => { B.title = e.target.value; });
    $('lbx-save').addEventListener('click', save);
    $('lbx-savetpl').addEventListener('click', saveTpl);
    $('lbx-clear').addEventListener('click', () => { B = blank($('lbx-date').value); swap = null; render(); msg(''); });
    $('lbx-del').addEventListener('click', async e => { const b = e.currentTarget; if (!B.id) return; if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Click again to delete'; return; } delete b.dataset.armed; b.textContent = 'Delete'; const id = B.id; if (await I.write((db, uid) => db.doc(I.wPath(uid, id)).delete())) { B = blank(); render(); msg('Deleted.'); } });
    $('lbx-textgo').addEventListener('click', () => { const t = $('lbx-text').value; const add = LP.parse(t); if (!add.length) { msg('Couldn\'t read that. Try "3x8 bench press 135, superset 3x10 rows 50".'); return; } B.blocks.push(...add); $('lbx-text').value = ''; render(); });
    const own = I.ownForm(x => addEx(x.id), () => F.q); $('lbx-own').replaceChildren(own);
    renderFilters();
  }

  // ============ guided logger ============
  let G = null; // { id, row, blocks, bi, round, rest }
  const GKEY = 'griffin-guided';
  const gsave = () => { try { localStorage.setItem(GKEY, JSON.stringify({ id: G.id, blocks: G.blocks, bi: G.bi, round: G.round })); } catch (e) {} };
  const sessionsOn = d => I.sessions().filter(p => p.date === d);
  let gDate = null, textMode = false;
  function renderGuided() {
    const el = $('lg'); if (!el) return;
    if (!gDate) gDate = I.today();
    $('llog').hidden = !textMode; el.hidden = textMode;
    const tg = $('lg-mode'); if (tg) { tg.textContent = textMode ? 'Log set by set' : 'Type it instead'; }
    if (textMode) { I.renderLog(); return; }
    if (tg) tg.closest('.rf-card-h').hidden = !!G; // while logging, only the session's own title shows
    if (G) return drawRound();
    const all = sessionsOn(gDate); const S = all.filter(p => p.L.blocks.length); const empty = all.filter(p => !p.L.blocks.length && !+p.lift_done);
    const dt = h('input', { type: 'date', value: gDate, 'aria-label': 'Date', onchange: e => { gDate = e.target.value || I.today(); renderGuided(); } });
    const nav = d => h('button', { class: 'tb-btn', type: 'button', text: d < 0 ? '‹' : '›', 'aria-label': d < 0 ? 'Previous day' : 'Next day', onclick: () => { gDate = I.addDays(gDate, d); renderGuided(); } });
    el.replaceChildren(...[h('div', { class: 'lg-top' }, nav(-1), dt, nav(1)),
      all.length > 1 ? mergeBar(all) : null,
      empty.length && !S.length ? h('div', { class: 'lg-list' }, empty.map(p => h('button', { type: 'button', class: 'lg-sess', onclick: () => editIn(p) },
        h('span', { class: 'eyebrow', text: 'Planned · no exercises yet' }), h('b', { text: p.title || 'Lift' }), h('small', { text: 'Tap to pick the exercises, then log it here.' })))) : null,
      S.length ? h('div', { class: 'lg-list' }, S.map(p => {
        const items = LP.flat(p.L); const done = +p.lift_done; const started = items.some(i => Array.isArray(i.log) && i.log.length);
        return h('button', { type: 'button', class: 'lg-sess' + (done ? ' done' : ''), onclick: () => start(p) },
          h('span', { class: 'eyebrow', text: done ? 'Logged · tap to edit' : started ? 'In progress · tap to resume' : 'Tap to start' }), h('b', { text: p.title || 'Lift' }),
          h('small', { text: p.L.blocks.map((b, bi) => (b.label === WU ? 'W' : I.L_(bi, p.L.blocks)) + ' ' + b.items.map(i => ex(i.ex).name).join(' + ')).join('  ·  ') }));
      })) : empty.length ? null : h('div', { class: 'lg-none' }, h('p', { class: 'rf-note', text: 'Nothing planned on ' + fmtD(gDate, '%a %-d %b') + '.' }),
        h('div', { class: 'cal-acts left' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Plan one', onclick: () => editIn(null, gDate) }), h('button', { class: 'tb-btn', type: 'button', text: 'Type what you did', onclick: () => { textMode = true; renderGuided(); } })))].filter(Boolean));
  }
  // Two sessions on one day (a log that didn't land in the planned lift): fold them into one.
  function mergeBar(list) {
    const T = I.mergeTarget(list); const others = list.filter(p => p !== T);
    const note = h('span', { class: 'rf-note', text: list.length + ' lift sessions on this day. Two by mistake? Merge them into "' + (T.title || 'Lift') + '": logged sets fill the matching exercises (an exercise logged twice keeps the fuller log); the rest are added as extra blocks.' });
    const b = h('button', { class: 'tb-btn', type: 'button', text: 'Merge into one', onclick: async e => { const bt = e.currentTarget; if (!bt.dataset.armed) { bt.dataset.armed = 1; bt.textContent = 'Tap again to merge'; return; } bt.disabled = true; const ok = await I.mergeSessions(T, others); note.textContent = ok ? 'Merged.' : 'Not merged. Try again.'; bt.disabled = false; delete bt.dataset.armed; bt.textContent = 'Merge into one'; } });
    return h('div', { class: 'lg-merge' }, note, b);
  }
  // Rounds an exercise takes part in. Normally rounds 1..sets; after a one-round swap it lists them (it.on), and the sets logged line up with that list.
  const act = it => Array.isArray(it.on) && it.on.length && it.on.length === (+it.sets || 0) ? it.on : null;
  const slot = (it, r) => { const o = act(it); return o ? o.indexOf(r) : r; };
  const inRound = (it, r) => { const o = act(it); return o ? o.includes(r) : r < (+it.sets || 0) || it.log.length > r; };
  const openRound = b => { const R = rounds(b); for (let r = 0; r < R; r++) if (b.items.some(it => { const o = act(it); const k = slot(it, r); return (o ? k >= 0 : r < (+it.sets || 0)) && !it.log[k]; })) return r; return R - 1; };
  function start(p) {
    const L = LP.parseLift(p) || { blocks: [] };
    let saved = null; try { saved = JSON.parse(localStorage.getItem(GKEY) || 'null'); } catch (e) {}
    const blocks = saved && saved.id === p.id ? saved.blocks : clone(L.blocks).map(b => ({ ...b, items: b.items.map(i => ({ ...i, log: Array.isArray(i.log) ? i.log : [] })) }));
    G = { id: p.id, row: p, blocks, bi: 0, round: 0 };
    if (saved && saved.id === p.id) { G.bi = saved.bi; G.round = saved.round; } else { const k = blocks.findIndex(b => b.items.some(i => (i.log || []).length < (+i.sets || 0))); G.bi = k < 0 ? 0 : k; G.round = k < 0 ? 0 : openRound(blocks[G.bi]); }
    drawRound();
  }
  const rounds = b => Math.max(1, ...b.items.map(i => { const o = act(i); return o ? Math.max(...o) + 1 : +i.sets || 0; }));
  function guess(it, r) { // reps / load to prefill for this round
    const k = Math.max(0, slot(it, r)); const prev = it.log[k - 1] || it.log[it.log.length - 1];
    const last = I.lastFor(it.ex, G.row.date); const lp = last && last.per ? last.per.split(',').map(Number) : [];
    const ll = last && last.lds != null ? String(last.lds).split('|') : []; const hasLl = ll.length === lp.length && ll.length > 0;
    // Last time's load for each set (2 x 53 then 72): while today's sets track last time's, the next set starts from last time's same set.
    const follow = prev && hasLl && k > 0 && k < ll.length && LP.lbOf(prev.l) === LP.lbOf(ll[k - 1]);
    const reps = it.log[k] ? it.log[k].r : prev ? (follow && lp[k] ? lp[k] : prev.r) : (I.repNum(it.reps) || lp[k] || lp[lp.length - 1] || '');
    const load = it.log[k] ? it.log[k].l : prev ? (follow ? cleanLoad(ll[k]) : prev.l) : (it.load || (hasLl ? cleanLoad(ll[Math.min(k, ll.length - 1)]) : last ? cleanLoad(last.load) : ''));
    return { r: reps, l: load };
  }
  // ---- mid-workout changes: swap, add or drop an exercise; form notes ----
  let pick = null, pickQ = ''; // pick = { mode: 'add' } or { mode: 'swap', ii, scope: 'one' | 'rest' }
  async function changed(note) { gsave(); await persist(false); const m = $('lg-msg'); if (m && note) m.textContent = note; }
  // scope 'one': only this round changes; the exercise stays in every other round. 'rest': this round and the ones after it.
  function swapIn(ii, id, scope) {
    const b = G.blocks[G.bi]; const it = b.items[ii]; const r = G.round;
    const o = act(it) || Array.from({ length: Math.max(+it.sets || 0, it.log.length) }, (_, i) => i);
    let mv = scope === 'one' ? o.filter(x => x === r) : o.filter(x => x >= r); if (!mv.length) mv = [r];
    const keep = o.filter(x => !mv.includes(x));
    const logAt = x => { const k = o.indexOf(x); return k >= 0 ? it.log[k] : null; };
    const mvLog = mv.map(logAt); const moved = mvLog.every(Boolean) ? mvLog : mvLog.slice(0, mvLog.findIndex(z => !z)); // logged sets of the swapped rounds go with the new exercise
    if (!keep.length) { b.items[ii] = { ...it, ex: id, sets: mv.length, on: mv, load: moved.length ? it.load : '', log: moved }; }
    else {
      it.log = keep.map(logAt).filter(Boolean); it.on = keep; it.sets = keep.length;
      b.items.splice(ii + 1, 0, { ex: id, sets: mv.length, on: mv, reps: it.reps || '', load: '', note: '', log: moved });
    }
    G.round = Math.min(G.round, rounds(b) - 1);
  }
  // Take a round out of this block (an extra round added by mistake), sets logged in it included.
  function dropRound(b, r) {
    b.items.forEach(it => {
      const o = act(it); const k = slot(it, r);
      if (o) { if (k >= 0 && it.log[k]) it.log.splice(k, 1); it.on = o.filter(x => x !== r).map(x => x > r ? x - 1 : x); it.sets = it.on.length; return; }
      if (!inRound(it, r)) return; if (it.log[r]) it.log.splice(r, 1); it.sets = Math.max(0, (+it.sets || 0) - 1);
    });
    b.items = b.items.filter(it => (+it.sets || 0) > 0 || it.log.length);
    if (!b.items.length) { G.blocks.splice(G.bi, 1); G.round = 0; return; }
    G.round = Math.min(r, rounds(b) - 1);
  }
  function addIn(id) { G.blocks.splice(G.bi + 1, 0, { label: '', items: [{ ex: id, sets: 3, reps: '', load: '', note: '', log: [] }] }); }
  function dropEx(ii) {
    const b = G.blocks[G.bi]; const it = b.items[ii];
    if (it.log.length) { const o = act(it); it.sets = it.log.length; if (o) it.on = o.slice(0, it.log.length); } else b.items.splice(ii, 1);
    if (!b.items.length) { G.blocks.splice(G.bi, 1); G.round = 0; }
    else G.round = Math.min(G.round, rounds(b) - 1);
  }
  function pickerView() {
    const head = h('div', { class: 'lg-ch' }, h('b', { text: pick.mode === 'add' ? 'Add an exercise' : 'Swap ' + ex(G.blocks[G.bi].items[pick.ii].ex).name }), h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: () => { pick = null; drawRound(); } }));
    const R = rounds(G.blocks[G.bi]); const n = G.round + 1;
    const scope = pick.mode === 'swap' && R > 1 ? h('div', { class: 'chips lg-scope', role: 'group', 'aria-label': 'Which rounds' }, [['one', 'Round ' + n + ' only'], ['rest', G.round === 0 ? 'All rounds' : 'Round ' + n + ' onward']].map(([k, t]) =>
      h('button', { type: 'button', class: 'chip', 'aria-pressed': String(pick.scope === k), text: t, onclick: e => { pick.scope = k; e.currentTarget.parentNode.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === e.currentTarget))); } }))) : null;
    const q = h('input', { type: 'search', class: 'lg-pq', placeholder: 'Search, e.g. db curl, goblet, ring row', value: pickQ, 'aria-label': 'Search exercises' });
    const list = h('div', { class: 'lg-plist' });
    const fill = () => {
      const u = I.uses(); const t = pickQ.trim();
      const R = t ? LP.search(t).slice(0, 10) : [...I.EX.values()].filter(x => u.get && u.get(x.id)).sort((a, b) => (u.get(b.id) || 0) - (u.get(a.id) || 0)).slice(0, 10);
      list.replaceChildren(...(R.length ? R.map(x => h('button', { type: 'button', class: 'lg-pi', onclick: async () => { const one = pick.scope === 'one' && rounds(G.blocks[G.bi]) > 1; if (pick.mode === 'add') addIn(x.id); else swapIn(pick.ii, x.id, one ? 'one' : 'rest'); const nm = x.name; const mode = pick.mode; pick = null; pickQ = ''; drawRound(); await changed(mode === 'add' ? nm + ' added after this block.' : 'Swapped in ' + nm + (one ? ' for round ' + (G.round + 1) + ' only.' : '.')); } }, h('b', { text: x.name }), h('small', { text: x.eq || '' })))
        : [h('p', { class: 'rf-note', text: t ? 'No match.' : 'Type to search.' })]));
    };
    q.addEventListener('input', () => { pickQ = q.value; fill(); }); fill();
    requestAnimationFrame(() => q.focus());
    return h('div', { class: 'lg-card lg-pick' }, head, scope, q, list);
  }
  function noteEl(it) {
    const ta = h('textarea', { rows: 2, placeholder: 'e.g. full ROM, slow negatives, elbow tucked; grip slipped on set 3', 'aria-label': 'Form note' }); ta.value = it.form || '';
    ta.addEventListener('change', async () => { it.form = ta.value.trim(); await changed('Note saved.'); });
    return h('div', { class: 'lg-note', hidden: !it.form }, ta);
  }
  // Weights one tap apart: real kettlebell sizes for kettlebell lifts, 5 lb for everything else. Empty means bodyweight.
  const KB = [9, 13, 18, 26, 35, 44, 53, 62, 70, 80, 88, 97, 106];
  const stepLoad = (it, v, d) => { v = +v || 0; const n = ex(it.ex).eq === 'kettlebells' ? (d > 0 ? KB.find(k => k > v) || v + 5 : [...KB].reverse().find(k => k < v) || 0) : d > 0 ? v + 5 : Math.max(0, v - 5); return n > 0 ? String(n) : ''; };
  document.addEventListener('click', e => document.querySelectorAll('.lg-menu[open]').forEach(m => { if (!m.contains(e.target)) m.open = false; }));
  document.addEventListener('keydown', e => { if (e.key !== 'Escape') return; const m = document.querySelector('.lg-menu[open]'); if (m) { e.stopImmediatePropagation(); m.open = false; m.querySelector('summary').focus(); } }, true);
  function drawRound() {
    const mode = $('lg-mode'); if (mode) mode.closest('.rf-card-h').hidden = true;
    const el = $('lg'); const b = G.blocks[G.bi]; const finished = G.bi >= G.blocks.length || !b; const R = finished ? 0 : rounds(b);
    const total = G.blocks.reduce((a, x) => a + x.items.reduce((y, i) => y + (+i.sets || 0), 0), 0), got = G.blocks.reduce((a, x) => a + x.items.reduce((y, i) => y + Math.min(+i.sets || 0, i.log.length), 0), 0);
    const head = h('div', { class: 'lg-head' }, h('button', { class: 'tb-btn', type: 'button', text: '\u2039', 'aria-label': 'Back to sessions', onclick: () => { G = null; pick = null; renderGuided(); } }), h('h3', { text: G.row.title || 'Lift' }), h('span', { text: got + ' of ' + total + ' sets' }));
    const bar = h('div', { class: 'lg-bar' }, h('i', { style: 'width:' + (total ? got / total * 100 : 0) + '%' }));
    const tabs = h('div', { class: 'chips lg-blocks' }, G.blocks.map((x, i) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(i === G.bi), text: (x.label === WU ? 'W' : I.L_(i, G.blocks)) + (x.items.every(it => it.log.length >= (+it.sets || 0)) ? ' ✓' : ''), onclick: () => { G.bi = i; G.round = openRound(x); gsave(); drawRound(); } })));
    if (finished || !b) return el.replaceChildren(head, bar, tabs, finishView());
    if (pick) return el.replaceChildren(head, bar, tabs, pickerView());
    const inputs = [];
    const where = (b.label === WU ? 'Warm-up' : (b.items.length > 1 ? 'Superset ' : 'Block ') + I.L_(G.bi, G.blocks)) + ', round ' + (G.round + 1) + ' of ' + R;
    const mi = (t, fn, title) => h('button', { type: 'button', text: t, title, onclick: async e => { const keep = await fn(e.currentTarget); const m = document.querySelector('.lg-menu[open]'); if (m && keep !== 'open') m.open = false; } });
    const addRound = () => { const R0 = rounds(b); const on = b.items.filter(it => inRound(it, R0 - 1)); (on.length ? on : b.items).forEach(it => { const o = act(it); if (o) it.on = [...o, R0]; it.sets = (+it.sets || 0) + 1; }); G.round = rounds(b) - 1; gsave(); drawRound(); };
    const cutRound = async bt => { const logged = b.items.some(it => { const k = slot(it, G.round); return k >= 0 && it.log[k]; }); if (logged && !bt.dataset.armed) { bt.dataset.armed = 1; bt.textContent = 'Tap again: delete round ' + (G.round + 1) + ' and its sets'; return 'open'; } const n = G.round + 1; dropRound(b, G.round); drawRound(); await changed('Round ' + n + ' removed.'); };
    const cards = b.items.map((it, ii) => {
      if (act(it) && slot(it, G.round) < 0) return null; // swapped out for this round only
      const x = ex(it.ex), g = guess(it, G.round), kk = slot(it, G.round), bw = LP.isBW(it.ex);
      const rv = LP.numIn({ cls: 'lg-reps', value: g.r ? Math.round(+g.r) : '', label: 'Reps for ' + x.name });
      const lv = LP.numIn({ dec: true, cls: 'lg-load', value: LP.lbOf(g.l), ph: bw ? 'BW' : '0', label: (bw ? 'Added lb for ' : 'Lb for ') + x.name });
      const sk = { checked: !act(it) && G.round >= (+it.sets || 0) && it.log.length <= G.round };
      inputs.push({ it, rv, lv, sk });
      const num = (i, unit, less, more, dn, up) => h('div', { class: 'lg-num' }, h('button', { type: 'button', class: 'tb-btn', text: '\u2212', 'aria-label': less + ' for ' + x.name, onclick: () => { i.value = dn(); } }), i, h('button', { type: 'button', class: 'tb-btn', text: '+', 'aria-label': more + ' for ' + x.name, onclick: () => { i.value = up(); } }), h('small', { text: unit, 'aria-hidden': 'true' }));
      const note = noteEl(it), nums = h('div', { class: 'lg-nums' }, num(rv, 'reps', 'One fewer rep', 'One more rep', () => Math.max(0, (+rv.value || 0) - 1), () => (+rv.value || 0) + 1), num(lv, bw ? 'added lb' : 'lb', 'Less weight', 'More weight', () => stepLoad(it, lv.value, -1), () => stepLoad(it, lv.value, 1)));
      const off = h('div', { class: 'lg-off' }, h('span', { text: 'Skipped this round.' }), h('button', { class: 'linkish', type: 'button', text: 'Undo', onclick: () => skip(false) }));
      const skip = v => { sk.checked = v; nums.hidden = v; off.hidden = !v; }; skip(sk.checked);
      const menu = h('details', { class: 'lg-menu', ontoggle: e => { if (e.currentTarget.open) e.currentTarget.lastChild.scrollIntoView({ block: 'nearest' }); } }, h('summary', { 'aria-label': 'More for ' + x.name, text: '\u22ef' }), h('div', null,
        mi('Swap exercise', () => { pick = { mode: 'swap', ii, scope: G.round > 0 ? 'one' : 'rest' }; pickQ = ''; drawRound(); }),
        mi(it.form ? 'Edit form note' : 'Add a form note', () => { note.hidden = false; note.querySelector('textarea').focus(); }),
        mi('Skip this round', () => skip(true)),
        mi(it.log.length ? 'Stop here, keep the sets logged' : 'Remove from today', async () => { dropEx(ii); drawRound(); await changed(it.log.length ? 'Kept ' + it.log.length + ' set' + (it.log.length === 1 ? '' : 's') + ' of ' + x.name + '.' : x.name + ' removed.'); }),
        h('hr'), mi('Add a round', addRound), R > 1 ? mi('Remove round ' + (G.round + 1), cutRound) : null,
        mi('Add an exercise after this', () => { pick = { mode: 'add' }; pickQ = ''; drawRound(); }), mi(b.items.length > 1 ? 'Skip this superset' : 'Skip this block', () => { G.bi++; G.round = 0; gsave(); drawRound(); })));
      return h('div', { class: 'lg-ex' }, h('div', { class: 'lg-exn' }, h('div', null, h('b', { text: x.name }), h('small', { text: 'Plan ' + (it.sets || '?') + ' \u00d7 ' + (it.reps || '?') + (it.load ? ' @ ' + it.load : '') + ' \u00b7 ' + I.lastTxt(I.lastFor(it.ex, G.row.date)) })), menu), nums, off,
        it.log.length ? h('div', { class: 'lg-done', text: 'Today: ' + it.log.map((s, k) => (k === kk ? '\u25b8' : '') + s.r + (s.l ? '@' + String(s.l).replace(/ lb$/, '') : '')).join('  ') }) : null, note);
    });
    const msgEl = h('p', { class: 'rf-note', id: 'lg-msg' });
    const saveBtn = h('button', { class: 'tb-btn primary lg-go', type: 'button', text: G.round + 1 < R ? 'Save round, next' : (G.bi + 1 < G.blocks.length ? 'Save round, next block' : 'Save last round'), onclick: async () => {
      el.querySelectorAll('.lg-ex').forEach((row, k) => { const ta = row.querySelector('.lg-note textarea'); if (ta && inputs[k]) inputs[k].it.form = ta.value.trim(); });
      inputs.forEach(({ it, rv, lv, sk }) => { const o = act(it); const k = slot(it, G.round);
        if (sk.checked || rv.value === '' || !(+rv.value > 0)) { if (it.log[k]) it.log.splice(k, 1); if (o) { it.on = o.filter(x => x !== G.round); it.sets = it.on.length; } return; }
        const s = { r: Math.round(+rv.value), l: LP.toLoad(it.ex, lv.value) }; if (it.log[k]) it.log[k] = s; else { while (it.log.length < k) it.log.push({ r: 0, l: '' }); it.log.push(s); } it.log = it.log.filter(z => +z.r > 0); });
      b.items = b.items.filter(it => (+it.sets || 0) > 0 || it.log.length); if (!b.items.length) { G.blocks.splice(G.bi, 1); G.bi--; G.round = R; }
      saveBtn.disabled = true; const ok = await persist(false); saveBtn.disabled = false;
      if (!ok) { msgEl.textContent = 'Not saved to your account. It\'s kept on this phone; try again.'; }
      if (G.round + 1 < R) G.round++; else { G.bi++; G.round = 0; while (G.bi < G.blocks.length && G.blocks[G.bi].items.every(it => it.log.length >= (+it.sets || 0))) G.bi++; }
      gsave(); restStart(b); drawRound();
    } });
    const foot = h('div', { class: 'lg-foot' }, h('button', { class: 'tb-btn', type: 'button', text: 'Back', disabled: G.bi === 0 && G.round === 0, onclick: () => { if (G.round > 0) G.round--; else if (G.bi > 0) { G.bi--; G.round = rounds(G.blocks[G.bi]) - 1; } gsave(); drawRound(); } }), saveBtn);
    el.replaceChildren(...[head, bar, tabs, restEl(), h('p', { class: 'ct-ey', text: where }), ...cards, msgEl, foot].filter(Boolean));
    const first = inputs[0]; if (first && window.matchMedia && !window.matchMedia('(pointer:coarse)').matches) first.rv.select();
  }
  // rest timer: starts after each saved round; tap to dismiss
  let rest = null, restTm = null;
  function restStart(b) { const secs = b.label === WU ? 45 : b.items.length > 1 ? 90 : 120; rest = { end: Date.now() + secs * 1000 }; clearInterval(restTm); restTm = setInterval(() => { const r = $('lg-rest'); if (!r || !rest) { clearInterval(restTm); return; } const left = Math.round((rest.end - Date.now()) / 1000); if (left <= 0) { rest = null; r.remove(); clearInterval(restTm); if (navigator.vibrate) navigator.vibrate(200); return; } r.querySelector('b').textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0'); }, 500); }
  function restEl() { if (!rest) return null; const left = Math.max(0, Math.round((rest.end - Date.now()) / 1000)); return h('button', { type: 'button', class: 'lg-rest', id: 'lg-rest', title: 'Tap to skip rest', onclick: e => { rest = null; e.currentTarget.remove(); } }, h('span', { text: 'Rest ' }), h('b', { text: Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') }), h('small', { text: ' tap to skip' })); }
  function finishView() {
    const rows = G.blocks.flatMap((b, bi) => b.items.map(it => h('div', { class: 'lb-cl' }, h('b', { text: (b.label === WU ? 'W ' : I.L_(bi, G.blocks) + ' ') + ex(it.ex).name }), h('span', { class: 'lb-did', text: (it.log.length ? it.log.map(s => s.r + (s.l ? '@' + String(s.l).replace(/ lb$/, '') : '')).join(' / ') : 'skipped') + (it.form ? '  ·  ' + it.form : '') }))));
    const msgEl = h('p', { class: 'rf-note' });
    return h('div', { class: 'lg-card' }, h('div', { class: 'lg-ch' }, h('b', { text: 'Workout complete' })), ...rows, msgEl,
      h('div', { class: 'lg-foot' }, h('button', { class: 'tb-btn', type: 'button', text: 'Back', onclick: () => { G.bi = G.blocks.length - 1; G.round = rounds(G.blocks[G.bi]) - 1; drawRound(); } }),
        h('button', { class: 'tb-btn primary lg-go', type: 'button', text: 'Finish and save', onclick: async e => { e.currentTarget.disabled = true; const ok = await persist(true); if (ok) { try { localStorage.removeItem(GKEY); } catch (er) {} G = null; rest = null; renderGuided(); const n = $('lg-flash'); if (n) { n.textContent = 'Saved. It\'s on the calendar and in Muscles.'; setTimeout(() => { n.textContent = ''; }, 4000); } } else { msgEl.textContent = 'Not saved. Try again.'; e.currentTarget.disabled = false; } } })));
  }
  async function persist(done) {
    const blocks = G.blocks.map(b => ({ ...b, items: b.items.map(i => ({ ...i, log: i.log.filter(s => +s.r > 0).map(s => ({ r: +s.r, l: String(s.l || '') })) })) }));
    const any = blocks.some(b => b.items.some(i => i.log.length));
    const all = blocks.every(b => b.items.every(i => i.log.length >= (+i.sets || 0)));
    const upd = { lift: JSON.stringify({ v: 1, blocks: I.clean(blocks) }) }; if (done) upd.lift_done = any ? 1 : 0; else if (any && (+G.row.lift_done || all)) upd.lift_done = 1; // every set logged counts as finished even without the last tap
    return I.write((db, uid) => db.doc(I.wPath(uid, G.id)).update(upd));
  }
  function logIn(p) { if (window.RF.show) window.RF.show('lift-log', 'lift'); textMode = false; gDate = p.date; start(p); }

  function wireLog() {
    const t = $('lg-mode'); if (!t || t.dataset.w) return; t.dataset.w = 1;
    t.addEventListener('click', () => { textMode = !textMode; renderGuided(); });
  }
  const visible = id => { const p = $(id); return p && !p.hidden; };
  function draw() {
    if (visible('lift-plan')) { wire(); renderLib(); renderTpl(); if (!$('lbx-canvas').children.length || !B.blocks.length) renderCanvas(); }
    if (visible('lift-log')) { wireLog(); if (!G) renderGuided(); }
  }
  dash.onData(() => { if (visible('lift-plan')) { wire(); renderTpl(); renderLib(); if (!B.blocks.length) renderCanvas(); } if (visible('lift-log')) { wireLog(); if (!G) renderGuided(); } });
  window.addEventListener('rf-tab', draw); setTimeout(draw, 0); window.addEventListener('hashchange', () => setTimeout(draw, 0));
  // A session saved or merged elsewhere (the calendar): drop the older copies the logger and the planner hold, so they can't be saved over it.
  function forget(id) {
    try { if ((JSON.parse(localStorage.getItem(GKEY) || 'null') || {}).id === id) localStorage.removeItem(GKEY); } catch (e) {}
    if (G && G.id === id) { G = null; rest = null; } if (B.id === id) { B = blank(); swap = null; }
  }
  LP.forget = forget; LP.starters = STARTERS; LP.edit = editIn; LP.repeat = repeat; LP.log = logIn; LP.build = () => B; LP.guided = () => G;
})();
