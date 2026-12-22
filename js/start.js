// First visit: three steps (watch, a recent race, the first planned week), each of which can be skipped.
// Shown while there is no data at all, or while set-up is under way. Where the person is lives in settings.start (2, 3 or 'done').
(function () {
  const { h, addDays, today, fmtD } = window.RF; const T = window.GriffinSetup, S = () => GriffinStore.settings();
  const head = document.getElementById('top'); if (!T || !head) return;
  const box = h('main', { class: 'st-up', id: 'st-up', hidden: true }); head.after(box);
  const C = () => window.GriffinCoros, connected = () => !!(C() && C().connected());
  let shown = 0;
  const go = n => { GriffinStore.saveSettings({ start: n }); paint(true); };
  const say = () => h('p', { class: 'rf-note st-say', role: 'status' });
  const card = (cls, title, text, ...k) => h('section', { class: 'ct-card' + cls }, h('b', { class: 'st-t', text: title }), h('p', { class: 'ct-none', text }), ...k);
  const btn = (t, fn, primary) => h('button', { class: 'tb-btn' + (primary ? ' primary' : ''), type: 'button', text: t, onclick: fn });
  const btns = (...k) => h('div', { class: 'ct-btns' }, ...k);

  function watch() {
    const m1 = say(), m2 = say(), inp = h('input', { type: 'file', accept: '.zip,.fit', multiple: true, hidden: true });
    const files = btn('Choose files', () => inp.click());
    inp.addEventListener('change', async () => { files.disabled = true; const ok = await T.importFiles(inp.files, t => { m2.textContent = t; }, () => {}); files.disabled = false; if (ok) go(2); });
    // Connecting leaves the page and comes back, so the next step is saved first.
    const link = btn('Connect COROS', async () => { link.disabled = true; m1.textContent = 'Opening COROS\u2026'; try { GriffinStore.saveSettings({ start: 2 }); await C().connect(); } catch (e) { GriffinStore.saveSettings({ start: null }); m1.textContent = 'COROS: ' + (e.message || e); link.disabled = false; } }, true);
    return ['Connect your watch', [
      card(' st-pick', 'COROS', 'Brings in runs, lifts, sleep and HRV, and sends planned runs to your watch.', btns(link), m1),
      card('', 'Another watch', 'Import a Garmin export or any .fit files.', btns(files), inp, m2),
      card('', 'No watch', 'Plan and log by hand. You can connect one later.', btns(btn('Skip', () => go(2)))),
      h('p', { class: 'ct-none', text: 'Next: a recent race for your paces, then your first planned week. ' + T.KEPT() }),
      h('p', { class: 'st-alt' }, h('button', { class: 'linkish', type: 'button', text: 'Restore a Griffin backup', onclick: () => T.open('backup') }), h('button', { class: 'linkish', type: 'button', text: 'Skip set-up', onclick: () => go('done') }))]];
  }
  const field = (l, i) => h('label', { class: 'gf-f' }, h('span', { text: l }), i);
  function race() {
    const dist = h('select', null, T.PRESET.map(([l, v]) => h('option', { value: String(v), text: l }))), time = h('input', { type: 'text', inputmode: 'numeric', placeholder: 'e.g. 24:30' }), date = h('input', { type: 'date', max: today() }), msg = say();
    const save = btn('Save and continue', async () => {
      const t = T.toSec(time.value); if (!t || !date.value) { msg.textContent = 'Enter the date and your time as mm:ss or h:mm:ss.'; return; }
      save.disabled = true; msg.textContent = 'Working out your paces\u2026';
      try { await T.addRace({ date: date.value, race: dist.selectedOptions[0].text, distance_mi: +dist.value, time_s: t, fitness_marker: 1, goal: 0 }); } catch (e) { msg.textContent = 'Saved, but the paces were not updated: ' + (e.message || e) + '.'; save.disabled = false; return; }
      go(3);
    }, true);
    return ['Add a recent race', [connected() ? h('p', { class: 'ct-none', text: 'COROS is connected. Your history comes in while you do this.' }) : null,
      card('', 'An all-out effort from the last few months', 'It sets your training paces and how Griffin labels your runs.', h('div', { class: 'gf-grid' }, field('Distance', dist), field('Date', date), field('Time', time)), msg, btns(save, btn('Skip', () => go(3))))]];
  }
  function week() {
    const days = Array.from({ length: 7 }, (_, i) => addDays(today(), i)), on = new Set(), mi = h('input', { type: 'number', min: '1', max: '30', step: '0.5', inputmode: 'decimal', value: '3' }), msg = say();
    const add = btn('Add to my calendar', async () => {
      const P = window.Plan, m = +mi.value; if (!on.size || !(m > 0)) { msg.textContent = 'Pick at least one day and a distance.'; return; }
      add.disabled = true;
      for (const d of [...on].sort()) if (!(await P.write((db, uid) => db.doc(P.wPath(uid, P.newId())).set(P.rowFor({ kind: 'run', date: d, title: 'Easy run', notes: '', steps: [{ reps: 1, dist: m, unit: 'mi', zone: 'E' }], order: 0 }, P.paces()))))) { msg.textContent = 'Not saved. Try again.'; add.disabled = false; return; }
      go('done');
    }, true);
    return ['Plan your first week', [card('', 'Which days will you run?', 'Griffin adds an easy run on each. Change or add anything from the calendar.',
      h('div', { class: 'st-days', role: 'group', 'aria-label': 'Days' }, days.map(d => h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', 'aria-label': fmtD(d, '%A %-d %B'), text: fmtD(d, '%a %-d'), onclick: e => { on.has(d) ? on.delete(d) : on.add(d); e.currentTarget.setAttribute('aria-pressed', String(on.has(d))); } }))),
      h('div', { class: 'gf-grid' }, field('Miles per run', mi)), msg, btns(add, btn('Skip', () => go('done'))))]];
  }
  function paint(move) {
    const at = S().start, ok = k => (dash.data(k) || {}).status === 'ok', n = k => ((dash.data(k) || {}).data || []).length;
    const none = ok('activities') && ok('plan') && !n('activities') && !n('lifts') && !n('plan');
    const step = at === 'done' ? 0 : at === 2 || at === 3 ? at : none ? 1 : 0;
    document.body.classList.toggle('st-on', !!step); box.hidden = !step; if (step === shown) return; shown = step; if (!step) { box.replaceChildren(); if (move) window.dispatchEvent(new Event('rf-tab')); return; }
    const [title, kids] = [watch, race, week][step - 1](), t = h('h2', { tabindex: '-1', text: title });
    box.replaceChildren(...[h('p', { class: 'ct-ey', text: 'Set up, step ' + step + ' of 3' }), t, h('div', { class: 'st-bar', 'aria-hidden': 'true' }, [1, 2, 3].map(i => h('i', { class: i <= step ? 'on' : '' }))), ...kids.filter(Boolean), step > 1 ? h('p', { class: 'st-alt' }, h('button', { class: 'linkish', type: 'button', text: 'Back', onclick: () => go(step === 3 ? 2 : null) }), h('button', { class: 'linkish', type: 'button', text: 'Skip set-up', onclick: () => go('done') })) : null].filter(Boolean));
    if (move) { document.scrollingElement.scrollTop = 0; t.focus({ preventScroll: true }); }
  }
  dash.onData(() => paint());
})();
