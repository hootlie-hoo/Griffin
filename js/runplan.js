// Run builder: drag workout components onto a canvas, reorder them, see the shape of the session,
// then save it to the calendar or keep it as a favorite. Uses the calendar's step model and pace math.
(function () {
  const { h, fmtD, zc, esc, tipFor, showTip } = window.RF;
  const $ = id => document.getElementById(id);
  const P = () => window.Plan;
  const n1 = v => (Math.round(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
  const ZN = { E: 'Easy', M: 'Marathon', T: 'Threshold', I: 'Interval', R: 'Repetition' };
  const LV = { E: 1, M: 2, T: 3, I: 4, R: 5 };
  const UNITS = ['mi', 'km', 'm', 'min', 'sec'];
  const clone = o => JSON.parse(JSON.stringify(o));
  const S = (reps, dist, unit, zone, rdist, runit, rzone) => ({ reps, dist, unit, zone, ...(rdist ? { rdist, runit, rzone: rzone || 'E' } : {}) });

  // Components you can drop in. Easy pieces never carry a pace target.
  const PARTS = [
    ['Warm-up', S(1, 2, 'mi', 'E')], ['Easy', S(1, 4, 'mi', 'E')], ['Cool-down', S(1, 1, 'mi', 'E')],
    ['Marathon pace', S(1, 3, 'mi', 'M')], ['Tempo', S(1, 20, 'min', 'T')], ['Cruise reps', S(4, 1, 'mi', 'T', 1, 'min')],
    ['Intervals', S(5, 1000, 'm', 'I', 3, 'min')], ['Reps', S(8, 200, 'm', 'R', 200, 'm')], ['Strides', S(6, 100, 'm', 'R', 100, 'm')],
    ['Jog / rest', S(1, 3, 'min', 'E')]
  ];
  // Starter library (Daniels-style session shapes). Edit any of them and save your own version as a favorite.
  const WU = S(1, 2, 'mi', 'E'), CD = S(1, 1.5, 'mi', 'E');
  const PRESETS = [
    ['Easy run', 'Base', [S(1, 6, 'mi', 'E')]],
    ['Easy + strides', 'Base', [S(1, 5, 'mi', 'E'), S(6, 100, 'm', 'R', 100, 'm')]],
    ['Long run', 'Base', [S(1, 12, 'mi', 'E')]],
    ['Long run, M finish', 'Long', [S(1, 9, 'mi', 'E'), S(1, 3, 'mi', 'M')]],
    ['Cruise 4 x 1 mi', 'Threshold', [WU, S(4, 1, 'mi', 'T', 1, 'min'), CD]],
    ['Tempo 20 min', 'Threshold', [WU, S(1, 20, 'min', 'T'), CD]],
    ['2 x 2 mi T', 'Threshold', [WU, S(2, 2, 'mi', 'T', 2, 'min'), CD]],
    ['5 x 1000 I', 'Intervals', [WU, S(5, 1000, 'm', 'I', 3, 'min'), CD]],
    ['6 x 800 I', 'Intervals', [WU, S(6, 800, 'm', 'I', 400, 'm'), CD]],
    ['2 x 1K + 3 x 800', 'Intervals', [WU, S(2, 1000, 'm', 'I', 3, 'min'), S(3, 800, 'm', 'I', 400, 'm'), CD]],
    ['8 x 200 R', 'Reps', [WU, S(8, 200, 'm', 'R', 200, 'm'), CD]],
    ['8 x 400 R', 'Reps', [WU, S(8, 400, 'm', 'R', 400, 'm'), CD]],
    ['3 x (2M + 1T)', 'Marathon', [WU, S(1, 2, 'mi', 'M'), S(1, 1, 'mi', 'T'), S(1, 2, 'mi', 'M'), S(1, 1, 'mi', 'T'), S(1, 2, 'mi', 'M'), S(1, 1, 'mi', 'T'), CD]],
    ['M-pace 8 mi', 'Marathon', [WU, S(1, 8, 'mi', 'M'), S(1, 1, 'mi', 'E')]],
    ['T + R mix', 'Mixed', [WU, S(3, 1, 'mi', 'T', 1, 'min'), S(1, 3, 'min', 'E'), S(8, 200, 'm', 'R', 200, 'm'), CD]]
  ];

  let W = { date: '', title: '', notes: '', steps: [], favId: null };
  const favs = () => { const d = dash.data('runfav'); return (d && Array.isArray(d.data) ? d.data : []).map(f => ({ ...f, steps: P().parseSteps(f.steps) })).filter(f => f.steps.length); };
  const write = fn => P().write(fn);
  const msg = t => { const m = $('rp-msg'); if (m) m.textContent = t || ''; };

  // ---------- profile: width = time, height = intensity ----------
  function segs(steps, pc) {
    const out = [];
    steps.forEach((st, i) => {
      const c = P().stepCalc(st, pc); const one = c.repMi * c.pace / 60;
      for (let r = 0; r < c.reps; r++) {
        out.push({ i, zone: c.zone, min: one, label: P().stepText({ ...st, reps: 1 }, pc) });
        if (r < c.reps - 1 && +st.rdist > 0) { const rc = P().stepCalc({ reps: 1, dist: st.rdist, unit: st.runit || 'm', zone: 'E' }, pc); const rm = st.rzone === 'Rest' ? (st.runit === 'min' ? +st.rdist : st.runit === 'sec' ? +st.rdist / 60 : rc.min) : rc.min; out.push({ i, zone: st.rzone === 'Rest' ? 'Rest' : 'E', min: rm, rec: true, label: (st.rzone === 'Rest' ? 'Rest ' : 'Jog ') + st.rdist + ' ' + (st.runit || 'm') }); }
      }
    });
    return out;
  }
  function profile(pc) {
    const el = $('rp-prof'); if (!el) return; el.innerHTML = '';
    const G = segs(W.steps, pc); const tot = G.reduce((a, s) => a + s.min, 0);
    if (!tot) { el.appendChild(h('p', { class: 'rf-note', text: innerWidth <= 900 ? 'Tap a component or preset below to build the session.' : 'Drag or tap components on the left to build the session.' })); return; }
    const Wd = el.clientWidth || 600, H = 120;
    const svg = d3.select(el).append('svg').attr('width', '100%').attr('viewBox', '0 0 ' + Wd + ' ' + H).attr('role', 'img').attr('aria-label', 'Workout shape');
    let x = 0; const tip = tipFor(el);
    G.forEach(s => {
      const w = Math.max(1, s.min / tot * Wd); const lv = s.zone === 'Rest' ? 0.3 : LV[s.zone]; const hh = (lv / 5) * (H - 18) + 8;
      svg.append('rect').attr('x', x + 0.5).attr('y', H - hh).attr('width', Math.max(1, w - 1)).attr('height', hh).attr('rx', 2).style('fill', s.zone === 'Rest' ? 'var(--cds-chart-muted)' : zc(s.zone)).style('opacity', s.rec ? 0.55 : 1)
        .on('pointermove', () => showTip(el, tip, x + w / 2, H - hh - 6, '<b>' + esc(s.label) + '</b><div>' + n1(s.min) + ' min</div>')).on('pointerleave', () => { tip.hidden = true; });
      x += w;
    });
  }
  function summary(pc) {
    const t = P().totals(W.steps, 'run', pc); const el = $('rp-sum'); if (!el) return;
    const byZ = {}; segs(W.steps, pc).forEach(s => { const z = s.zone === 'Rest' ? 'E' : s.zone; byZ[z] = (byZ[z] || 0) + s.min; });
    el.replaceChildren(h('div', { class: 'rp-kpi' }, h('b', { text: n1(t.mi) }), h('small', { text: 'mi' })), h('div', { class: 'rp-kpi' }, h('b', { text: String(Math.round(t.min)) }), h('small', { text: 'min' })), h('div', { class: 'rp-kpi' }, h('b', { text: n1(t.pts) }), h('small', { text: 'Daniels pts' })),
      h('div', { class: 'rp-zones' }, Object.keys(LV).filter(z => byZ[z]).map(z => h('span', { class: 'rp-z', style: '--z:' + zc(z) }, z + ' ' + Math.round(byZ[z]) + "'"))));
  }

  // ---------- canvas ----------
  function stepCard(st, i, pc) {
    const c = P().stepCalc(st, pc);
    const num = (k, lab, w) => h('label', null, lab, h('input', { type: 'number', inputmode: 'decimal', min: '0', step: 'any', value: st[k] == null ? '' : st[k], style: 'width:' + w, oninput: e => { st[k] = e.target.value === '' ? '' : +e.target.value; live(); }, onchange: k === 'reps' ? () => renderCanvas() : null }));
    const sel = (k, lab, opts) => { const s = h('select', { onchange: e => { st[k] = e.target.value; if (k === 'zone' && st.zone === 'E') delete st.pace; renderCanvas(); } }, opts.map(o => h('option', { value: o[0], text: o[1] }))); s.value = st[k] || opts[0][0]; return h('label', null, lab, s); };
    const card = h('div', { class: 'rp-step', style: '--z:' + zc(c.zone), 'data-i': i, draggable: true },
      h('span', { class: 'rp-grip', title: 'Drag to reorder', 'aria-hidden': 'true', text: '⠿' }),
      h('div', { class: 'rp-body' },
        h('div', { class: 'rp-head' }, h('b', { text: ZN[c.zone] }), h('span', { class: 'rp-txt', text: P().stepText(st, pc) })),
        h('div', { class: 'rp-fields' }, num('reps', 'Reps', '3.4em'), num('dist', 'Length', '4.4em'), sel('unit', 'Unit', UNITS.map(u => [u, u])), sel('zone', 'Zone', Object.keys(ZN).map(z => [z, z + ' · ' + ZN[z]])),
          c.reps > 1 ? [num('rdist', 'Recovery', '4em'), sel('runit', 'Unit', [['m', 'm'], ['min', 'min'], ['sec', 'sec'], ['mi', 'mi'], ['km', 'km']]), sel('rzone', 'As', [['E', 'Jog'], ['Rest', 'Stand']])] : null)),
      h('div', { class: 'rp-x' },
        h('button', { class: 'tb-btn', type: 'button', text: '↑', 'aria-label': 'Move up', disabled: i === 0, onclick: () => move(i, i - 1) }),
        h('button', { class: 'tb-btn', type: 'button', text: '↓', 'aria-label': 'Move down', disabled: i === W.steps.length - 1, onclick: () => move(i, i + 1) }),
        h('button', { class: 'tb-btn', type: 'button', text: '⧉', title: 'Duplicate', 'aria-label': 'Duplicate', onclick: () => { W.steps.splice(i + 1, 0, clone(st)); renderCanvas(); } }),
        h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Remove', onclick: () => { W.steps.splice(i, 1); renderCanvas(); } })));
    // desktop drag to reorder
    card.addEventListener('dragstart', e => { e.dataTransfer.setData('text/rp-step', String(i)); e.dataTransfer.effectAllowed = 'move'; card.classList.add('dragging'); });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
    // touch drag on the grip
    const grip = card.querySelector('.rp-grip'); grip.addEventListener('pointerdown', e => touchDrag(e, i, card));
    return card;
  }
  function move(a, b) { if (b < 0 || b >= W.steps.length) return; W.steps.splice(b, 0, W.steps.splice(a, 1)[0]); renderCanvas(); }
  function dropIndex(y) { const cards = [...$('rp-canvas').querySelectorAll('.rp-step')]; for (let k = 0; k < cards.length; k++) { const r = cards[k].getBoundingClientRect(); if (y < r.top + r.height / 2) return k; } return cards.length; }
  function marker(k) { const cv = $('rp-canvas'); cv.querySelectorAll('.rp-drop').forEach(x => x.remove()); if (k == null) return; const cards = cv.querySelectorAll('.rp-step'); const m = h('div', { class: 'rp-drop' }); if (cards[k]) cv.insertBefore(m, cards[k]); else cv.appendChild(m); }
  function touchDrag(e, i, card) {
    if (e.pointerType === 'mouse') return; e.preventDefault(); card.classList.add('dragging'); let k = i;
    const mv = ev => { k = dropIndex(ev.clientY); marker(k); };
    const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); marker(null); card.classList.remove('dragging'); const to = k > i ? k - 1 : k; if (to !== i) move(i, to); };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  }
  function live() { const pc = P().paces(); summary(pc); profile(pc); $('rp-canvas').querySelectorAll('.rp-step').forEach((c, i) => { const t = c.querySelector('.rp-txt'); if (t && W.steps[i]) t.textContent = P().stepText(W.steps[i], pc); }); }
  function renderCanvas() {
    const cv = $('rp-canvas'); if (!cv || !window.Plan) return; const pc = P().paces();
    cv.replaceChildren(...W.steps.map((st, i) => stepCard(st, i, pc)));
    if (!W.steps.length) cv.appendChild(h('div', { class: 'rp-empty', text: 'Drop components here' }));
    $('rp-title').placeholder = P().autoTitle({ kind: 'run', steps: W.steps }, pc);
    live();
  }

  // ---------- palette + library ----------
  function renderSide() {
    const pal = $('rp-parts'); if (!pal) return; const pc = P().paces();
    pal.replaceChildren(...PARTS.map(([name, st]) => { const b = h('button', { class: 'rp-part', type: 'button', draggable: true, style: '--z:' + zc(st.zone), title: 'Tap to add, or drag into place', onclick: () => { W.steps.push(clone(st)); renderCanvas(); } }, h('b', { text: name }), h('small', { text: P().stepText(st, pc) })); b.addEventListener('dragstart', e => { e.dataTransfer.setData('text/rp-part', name); e.dataTransfer.effectAllowed = 'copy'; }); return b; }));
    const F = favs(); const lib = $('rp-lib');
    const item = (title, sub, steps, fav) => h('div', { class: 'rp-li' },
      h('button', { class: 'rp-lgo', type: 'button', onclick: () => { W.steps = clone(steps); W.title = title; W.favId = fav ? fav.id : null; $('rp-title').value = title; renderCanvas(); msg(''); } }, h('b', { text: title }), h('small', { text: sub + ' · ' + n1(P().totals(steps, 'run', pc).mi) + ' mi' }), mini(steps, pc)),
      fav ? h('button', { class: 'tb-btn', type: 'button', text: '×', 'aria-label': 'Remove favorite ' + title, onclick: async e => { const b = e.currentTarget; if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Remove?'; return; } await write((db, uid) => db.doc('data/users/' + uid + '/run/favorites/' + fav.id).delete()); } }) : null);
    lib.replaceChildren(
      h('div', { class: 'rp-lh', text: 'Your favorites' }),
      ...(F.length ? F.map(f => item(f.title, 'Favorite', f.steps, f)) : [h('p', { class: 'rf-note', text: 'Build or tweak a session, then Save as favorite.' })]),
      h('div', { class: 'rp-lh', text: 'Starter library' }),
      ...PRESETS.map(([t, cat, st]) => item(t, cat, st, null)));
  }
  function mini(steps, pc) {
    const G = segs(steps, pc); const tot = G.reduce((a, s) => a + s.min, 0) || 1;
    const el = h('span', { class: 'rp-mini' }); G.forEach(s => el.appendChild(h('i', { style: 'flex:' + s.min / tot + ';height:' + (s.zone === 'Rest' ? 15 : LV[s.zone] * 20) + '%;background:' + (s.zone === 'Rest' ? 'var(--cds-chart-muted)' : zc(s.zone)) + (s.rec ? ';opacity:.55' : '') })));
    return el;
  }

  // ---------- save ----------
  async function saveCal(push) {
    const date = $('rp-date').value; if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { msg('Pick a date.'); return; }
    if (!W.steps.length) { msg('Add at least one component.'); return; }
    const pc = P().paces(); const plan = dash.data('plan'); const order = ((plan && plan.data) || []).filter(p => p.date === date).length;
    const row = P().rowFor({ kind: 'run', date, title: $('rp-title').value.trim(), notes: $('rp-notes').value, steps: W.steps, order }, pc);
    const id = P().newId();
    if (!(await write((db, uid) => db.doc(P().wPath(uid, id)).set(row)))) { msg('That wasn\'t saved. Try again.'); return; }
    if (push && window.Coros) { msg('Sending to COROS…'); const r = await window.Coros.push({ id, ...row }); msg('Saved to ' + fmtD(date, '%a %-d %b') + '. ' + r.message); return; }
    msg('Saved to ' + fmtD(date, '%a %-d %b') + '.' + (window.Coros ? ' It will appear on your COROS calendar in a few seconds.' : ''));
  }
  async function saveFav() {
    if (!W.steps.length) { msg('Add at least one component.'); return; }
    const pc = P().paces(); const title = $('rp-title').value.trim() || P().autoTitle({ kind: 'run', steps: W.steps }, pc);
    const id = W.favId || ('f' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40));
    const ok = await write((db, uid) => db.doc('data/users/' + uid + '/run/favorites/' + id).set({ title, steps: JSON.stringify(W.steps) }));
    if (ok) W.favId = id; msg(ok ? 'Saved "' + title + '" to favorites.' : 'Favorite wasn\'t saved.');
  }

  // ---------- wiring ----------
  function wire() {
    const cv = $('rp-canvas'); if (!cv || cv.dataset.w) return; cv.dataset.w = 1;
    cv.addEventListener('dragover', e => { e.preventDefault(); marker(dropIndex(e.clientY)); });
    cv.addEventListener('dragleave', e => { if (!cv.contains(e.relatedTarget)) marker(null); });
    cv.addEventListener('drop', e => {
      e.preventDefault(); const k = dropIndex(e.clientY); marker(null);
      const part = e.dataTransfer.getData('text/rp-part'), si = e.dataTransfer.getData('text/rp-step');
      if (part) { const p = PARTS.find(x => x[0] === part); if (p) W.steps.splice(k, 0, clone(p[1])); renderCanvas(); }
      else if (si !== '') { const i = +si; const to = k > i ? k - 1 : k; move(i, to); }
    });
    $('rp-date').value = $('rp-date').value || P().todayISO();
    $('rp-title').addEventListener('input', e => { W.title = e.target.value; });
    $('rp-clear').addEventListener('click', () => { W = { date: '', title: '', notes: '', steps: [], favId: null }; $('rp-title').value = ''; $('rp-notes').value = ''; renderCanvas(); msg(''); });
    $('rp-save').addEventListener('click', () => saveCal(false));
    $('rp-fav').addEventListener('click', saveFav);
    const pb = $('rp-push'); pb.addEventListener('click', () => { if (window.Coros) saveCal(true); });
  }
  const visible = () => { const p = $('run-plan'); return p && !p.hidden; };
  function draw() { if (!window.Plan || !visible()) return; wire(); const pb = $('rp-push'); if (pb) pb.hidden = true; renderSide(); renderCanvas(); }
  dash.onData(() => { if (window.Plan && visible()) { renderSide(); if (!W.steps.length) renderCanvas(); } }); window.addEventListener('rf-tab', draw);
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (visible()) profile(P().paces()); }, 150); });
  // open an empty builder for a day picked on the calendar
  function open(date) { W = { date: '', title: '', notes: '', steps: [], favId: null }; if (window.RF.show) window.RF.show('run-plan', 'run'); wire(); $('rp-date').value = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : P().todayISO(); $('rp-title').value = ''; $('rp-notes').value = ''; msg(''); renderCanvas(); }
  window.RFRunPlan = { open, load: (steps, title) => { W.steps = clone(steps); W.title = title || ''; if ($('rp-title')) $('rp-title').value = W.title; if (window.RF.show) window.RF.show('run-plan', 'run'); renderCanvas(); } };
})();
