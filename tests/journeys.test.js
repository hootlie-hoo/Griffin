// The main journeys, run in a real browser with invented data. Run: cd tests && npm install && npx playwright install chromium && npm test
const { test, before, after } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const T = require('./helpers');
before(T.start); after(T.stop);
const BAD = /\b(null|undefined|NaN)\b|in -\d+ days/;
const journey = (name, fn) => test(name, async () => { const open = []; try { await fn(async o => { const x = await T.open(o); open.push(x); return x; }); for (const x of open) assert.deepEqual(x.errors, [], 'page errors'); } finally { for (const x of open) await x.ctx.close(); } });
const local = o => ({ ds: T.data(), plan: T.plan(), ...o });
const sheet = p => p.locator('#cal-sheet').innerText();

journey('every tab opens and prints no broken values', async open => {
  for (const o of [local(), local({ desktop: true }), {}]) {
    const { page } = await open(o); const skip = page.getByRole('button', { name: 'Skip set-up' }); if (!o.ds) await skip.click();
    for (const t of ['calendar', 'trends-home', 'run-home', 'lift-home', 'wellness', 'season', 'run-plan', 'lift-plan', 'lift-log', 'races', 'recap', 'log', 'integrations']) {
      await page.evaluate(x => RF.show(x), t); await page.waitForTimeout(150);
      const txt = await page.evaluate(() => [...document.querySelectorAll('.rf-pane:not([hidden])')].map(x => x.innerText).join('\n'));
      assert.doesNotMatch(txt, BAD, t);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), t + ' scrolls sideways');
    }
  }
});
journey('plan a run, edit it and delete it', async open => {
  const { page } = await open(local());
  const n = () => page.evaluate(() => dash.data('plan').data.length);
  await page.evaluate(d => Plan.openEditor(null, d), T.day(3)); assert.doesNotMatch(await sheet(page), BAD);
  await page.locator('#cal-sheet').getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForFunction(() => dash.data('plan').data.length === 4);
  await page.evaluate(d => Plan.openEditor(dash.data('plan').data.find(p => p.date === d)), T.day(3)); assert.doesNotMatch(await sheet(page), BAD);
  const del = page.locator('#cal-sheet').getByRole('button', { name: /delete/i }).first(); await del.click(); await del.click(); await page.waitForFunction(() => dash.data('plan').data.length === 3);
  assert.equal(await n(), 3);
});
journey('log a planned lift', async open => {
  const { page } = await open(local()); const lg = page.locator('#lg'), it = () => page.evaluate(() => JSON.parse(dash.data('plan').data.find(p => p.id === 'w2').lift).blocks[0].items[0]);
  await page.evaluate(() => Plan.openEditor(dash.data('plan').data.find(p => p.kind === 'lift'))); assert.doesNotMatch(await sheet(page), BAD);
  await page.locator('#cal-sheet').getByRole('button', { name: 'Log it' }).click(); assert.doesNotMatch(await lg.innerText(), BAD);
  await page.waitForTimeout(400); const box = await lg.getByRole('button', { name: /Save round/ }).boundingBox(); assert.ok(box.y + box.height <= 844 && box.y > 700, 'Save round sits at the bottom of the screen');
  await lg.getByRole('button', { name: /^One more rep/ }).click(); await lg.getByRole('button', { name: /^More weight/ }).click();
  await lg.getByRole('button', { name: /Save round/ }).click(); await page.waitForFunction(() => /round 2 of 3/.test(document.getElementById('lg').innerText));
  await page.waitForFunction(() => /"log":\[\{/.test(dash.data('plan').data.find(p => p.id === 'w2').lift)); // the save lands a moment after the next round shows
  assert.deepEqual((await it()).log, [{ r: 6, l: '+5 lb' }]);
  const menu = async t => { await lg.locator('.lg-menu summary').click(); await lg.getByRole('button', { name: t }).click(); };
  await menu('Add a round'); assert.match(await lg.innerText(), /round 4 of 4/); await menu('Remove round 4'); assert.match(await lg.innerText(), /round 3 of 3/);
  await menu('Skip this round'); assert.match(await lg.innerText(), /Skipped this round/); await lg.getByRole('button', { name: 'Undo' }).click();
  await menu('Add a form note'); await lg.locator('textarea').fill('Full hang'); await lg.locator('textarea').blur(); await page.waitForFunction(() => /Full hang/.test(dash.data('plan').data.find(p => p.id === 'w2').lift));
  await lg.getByRole('button', { name: 'Save last round' }).click(); await lg.getByRole('button', { name: 'Finish and save' }).click(); await page.waitForFunction(() => +dash.data('plan').data.find(p => p.id === 'w2').lift_done === 1);
});
journey('edit a planned lift from the calendar', async open => {
  const { page } = await open({ ...local(), desktop: true }); const sh = page.locator('#cal-sheet'), row = () => page.evaluate(() => { const p = dash.data('plan').data.find(x => x.id === 'w2'); return { ...p, L: JSON.parse(p.lift) }; });
  await page.locator('.cal-it.plan', { hasText: 'Pull day' }).first().click(); assert.match(await sh.innerText(), /Edit planned lift/); assert.doesNotMatch(await sheet(page), BAD);
  await sh.getByLabel('Sets, ').fill('4'); await sh.getByLabel('Reps, ').fill('6-8'); await sh.getByLabel('Added lb, ').fill('25');
  await sh.getByRole('button', { name: '+ Superset with…' }).click(); await sh.locator('.lb-pick input[type=search]').fill('dips'); await page.keyboard.press('Escape'); assert.equal(await sh.locator('.lb-pick').count(), 0); assert.ok(await sh.isVisible(), 'Escape closes the exercise list only');
  await sh.getByRole('button', { name: '+ Superset with…' }).click(); await sh.locator('.lb-pick input[type=search]').fill('dips'); await sh.locator('.lb-ri').first().click(); assert.match(await sh.innerText(), /Superset A/);
  await sh.locator('input[type=date]').first().fill(T.day(2)); await sh.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForFunction(d => dash.data('plan').data.find(x => x.id === 'w2').date === d, T.day(2));
  const r = await row(), [a, b] = r.L.blocks[0].items; assert.deepEqual([a.ex, a.sets, a.reps, a.load, b.sets, r.lift_done, r.title], ['pullups', 4, '6-8', '+25 lb', 4, 0, 'Pull day']); assert.equal((await page.evaluate(() => dash.data('plan').data.length)), 3);
});
journey('edit a logged lift from the calendar', async open => {
  const plan = T.plan(), L = JSON.parse(plan.w2.lift), ds = T.data(), d = T.day(-1); L.blocks[0].items[0].log = [{ r: 5, l: '+25 lb' }, { r: 4, l: '+25 lb' }, { r: 4, l: '+25 lb' }]; L.blocks[0].items.push({ ex: 'dips-chest-version', sets: 3, reps: '8', load: '', note: '', form: 'Lean in', log: [{ r: 8, l: '' }, { r: 8, l: '' }] });
  plan.w2 = { ...plan.w2, date: d, lift: JSON.stringify(L), lift_done: 1, planned_min: 31 }; ds.activities.push({ id: '9', date: d, start: '18:00', sport: 'training', activity: 'Strength', miles: '0', duration_s: '2400', avg_hr: '110' });
  const { page } = await open({ ds, plan }); const sh = page.locator('#cal-sheet'), get = () => page.evaluate(() => { const p = dash.data('plan').data.find(x => x.id === 'w2'); return { done: p.lift_done, min: p.planned_min, its: JSON.parse(p.lift).blocks[0].items }; });
  await page.evaluate(() => localStorage.setItem('griffin-guided', JSON.stringify({ id: 'w2', blocks: [], bi: 0, round: 0 })));
  await page.locator('.ct-li .bx', { hasText: 'Pull day' }).click(); await sh.getByRole('button', { name: 'Edit lift' }).click();
  assert.match(await sh.innerText(), /Edit logged lift/); assert.doesNotMatch(await sheet(page), BAD); assert.equal(await sh.locator('.lb-set').count(), 6, 'a skipped set shows empty');
  await sh.getByRole('button', { name: 'Cancel' }).click(); assert.equal((await get()).min, 31);
  await page.evaluate(() => Plan.openEditor(dash.data('plan').data.find(x => x.id === 'w2')));
  await sh.getByLabel('Reps, set 2, Pull').fill('6'); await sh.getByLabel('Added lb, set 3, Pull').fill('30'); await sh.getByRole('button', { name: /^Remove set 1 of Pull/ }).click(); await sh.getByRole('button', { name: /^Add a set of Pull/ }).click();
  await sh.getByRole('button', { name: 'Save', exact: true }).click(); await page.waitForFunction(() => /"r":6/.test(dash.data('plan').data.find(x => x.id === 'w2').lift));
  const r = await get(); assert.equal(r.done, 1); assert.deepEqual(r.its[0].log, [{ r: 6, l: '+25 lb' }, { r: 4, l: '+30 lb' }, { r: 4, l: '+30 lb' }]); assert.deepEqual([r.its[1].sets, r.its[1].log.length, r.its[1].form], [3, 2, 'Lean in']);
  assert.equal(await page.evaluate(() => localStorage.getItem('griffin-guided')), null, 'the logger starts again from what was saved');
});
journey('phone: the lift opens on a day that also has a run, and a long sheet keeps its background', async open => {
  const plan = T.plan(), step = { reps: 1, dist: 200, unit: 'm', zone: 'R' }, L = JSON.parse(plan.w2.lift); L.blocks = Array.from({ length: 8 }, () => L.blocks[0]); plan.w1.steps = JSON.stringify(Array.from({ length: 14 }, () => step)); plan.w2 = { ...plan.w2, date: T.day(0), lift: JSON.stringify(L) };
  const { page } = await open({ ...local(), plan }); const sh = page.locator('#cal-sheet'), shut = () => page.evaluate(() => Plan.closeModal());
  const solid = async () => { assert.ok(await page.evaluate(() => { const m = document.getElementById('cal-modal'), s = document.getElementById('cal-sheet'); m.scrollTop = m.scrollHeight; return m.scrollHeight > 1.5 * innerHeight && s.getBoundingClientRect().bottom >= innerHeight - 1 && s.offsetHeight >= m.scrollHeight - 1; }), 'the sheet ends before its content'); };
  await page.locator('#ct-day .ct-row', { hasText: 'Pull day' }).click(); assert.match(await sh.innerText(), /Edit planned lift/); await solid(); await shut();
  await page.locator('.ct-li .bx', { hasText: 'Pull day' }).click(); assert.match(await sh.innerText(), /Edit planned lift/); await shut();
  await page.locator('.ct-li .bx', { hasText: 'Easy run' }).last().click(); assert.match(await sh.innerText(), /Edit planned workout/); await solid(); await shut();
  await page.locator('.ct-li', { hasText: 'Pull day' }).locator('.d').click(); assert.ok(await sh.isHidden(), 'the date only chooses the day');
});
journey('a day is "not synced yet" until Griffin has data that covers it', async open => {
  const { page } = await open({ ds: T.data(3), plan: T.plan() });
  const chips = () => page.evaluate(() => [document.querySelectorAll('.ct-li.unsynced').length, document.querySelectorAll('.ct-li.missed').length]);
  assert.deepEqual(await chips(), [1, 0]);
  await page.evaluate(t => { GriffinCoros.checked = () => t; window.dispatchEvent(new Event('griffin-data')); }, T.TODAY); await page.waitForTimeout(500);
  assert.deepEqual(await chips(), [0, 1]);
});
journey('sign-in: the card shows for a new visitor', async open => {
  const { page } = await open({ fb: { user: null } });
  assert.match(await page.locator('.gc-gate').innerText(), /Sign in with Google/);
});
journey('sign-in: blocked or failing services are explained', async open => {
  const a = await open({ fb: { user: null }, block: 'abort' }); assert.match(await a.page.locator('.gc-gate').innerText(), /can't reach Google[\s\S]*Try again/);
  const b = await open({ fb: { user: null } }); await b.page.check('#gc-agree'); await b.page.locator('.gc-gate .gc-big').click();
  await b.page.getByText("can't reach Google", { exact: false }).waitFor();
  const c = await open({ fb: { user: T.USER, fail: 'unavailable' } }); assert.match(await c.page.locator('.gc-gate').innerText(), /can't load your data/);
  const d = await open({ fb: { user: T.USER, fail: 'resource-exhausted' } }); assert.match(await d.page.locator('.gc-gate').innerText(), /daily limit/);
});
journey('sign-in: no answer after 12 seconds is said out loud', async open => {
  const { page } = await open({ fb: { user: null }, block: 'stall' });
  await page.getByText('taking longer than usual').waitFor({ timeout: 15000 });
});
journey('signed in: data loads and a COROS refresh saves a new run once', async open => {
  const { page, calls } = await open({ fb: { user: T.USER, docs: T.cloudDocs() }, coros: { records: T.record('77', T.TODAY, '8.05', 45), delay: 150 } });
  const n = await page.evaluate(() => dash.data('runs').data.length); assert.ok(n > 20);
  await page.evaluate(() => Promise.all([GriffinCoros.refresh(), GriffinCoros.refresh()]));
  assert.equal(await page.evaluate(() => JSON.parse(__docs['data/users/u1/ds_runs__0'].part).length), n + 1);
  assert.equal(await page.evaluate(() => JSON.parse(__docs['data/users/u1/ds_runs__0'].part).filter(r => r.id === '77').length), 1);
  assert.equal(calls.filter(c => c === 'querySportRecords').filter((_, i) => i === 0).length, 1);
  assert.equal(await page.evaluate(() => __writes.filter(w => w === 'data/users/u1/ds_runs').length), 1, 'two refreshes at once share one save');
});
// Another device sets run 1005 to Threshold, before the refresh starts or while it is running.
const otherDevice = page => page.evaluate(() => { const k = 'data/users/u1/ds_runs', rows = JSON.parse(__docs[k + '__0'].part); const r = rows.find(x => x.id === '1005'); r.type = 'T'; r.type_manual = '1'; __docs[k + '__0'] = { part: JSON.stringify(rows) }; __docs[k] = { ...__docs[k], at: '2026-03-18T14:00:00Z' }; });
for (const when of ['before', 'during']) journey('a refresh keeps a change made on another device ' + when + ' it', async open => {
  let page, done = false;
  const x = await open({ fb: { user: T.USER, docs: T.cloudDocs() }, coros: { records: T.record('77', T.TODAY, '8.05', 45), on: async tool => { if (when === 'during' && tool === 'querySportRecords' && !done) { done = true; await otherDevice(page); } } } });
  page = x.page; if (when === 'before') await otherDevice(page);
  await page.evaluate(() => GriffinCoros.refresh());
  const rows = await page.evaluate(() => JSON.parse(__docs['data/users/u1/ds_runs__0'].part));
  assert.equal(rows.find(r => r.id === '1005').type, 'T'); assert.equal(rows.filter(r => r.id === '77').length, 1);
});
journey('a refresh changes nothing when the account cannot be reached', async open => {
  const { page } = await open({ fb: { user: T.USER, docs: T.cloudDocs() }, coros: { records: T.record('77', T.TODAY, '8.05', 45) } });
  const r = await page.evaluate(async () => { __fb.fail = 'unavailable'; return GriffinCoros.refresh(); });
  assert.equal(r.ok, false); assert.equal(await page.evaluate(() => JSON.parse(__docs['data/users/u1/ds_runs__0'].part).some(x => x.id === '77')), false);
});
journey('a backup restores into an empty browser', async open => {
  const a = await open(local()); const file = await a.page.evaluate(async () => JSON.stringify(await GriffinBackup.payload()));
  const b = await open({}); await b.page.evaluate(() => GriffinSetup.open('backup'));
  await b.page.locator('#gf-modal input[type=file][accept=".json"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(file) });
  await b.page.getByText(/^Restored /).waitFor(); await b.page.waitForTimeout(300);
  for (const k of ['runs', 'plan']) assert.equal(await b.page.evaluate(x => dash.data(x).data.length, k), await a.page.evaluate(x => dash.data(x).data.length, k), k);
});
test('the import worker address matches the file', () => {
  const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(T.ROOT, 'js/import-worker.js'))).digest('hex').slice(0, 10);
  assert.ok(fs.readFileSync(path.join(T.ROOT, 'js/store.js'), 'utf8').includes('import-worker.js?v=' + sha), 'update WORKER in js/store.js to ?v=' + sha);
});
journey('phone calendar: opens on today, and the month shows and opens every day', async open => {
  const { page } = await open(local()); const t = s => page.locator(s).innerText();
  assert.equal(await page.evaluate(() => scrollY), 0);
  assert.match(await t('#ct-day'), /Today, Wed 18 Mar[\s\S]*Easy run, 5 mi/); assert.match(await t('#cal-grid'), /Tue\s*17[\s\S]*Wed\s*18\s*Easy run[\s\S]*Thu\s*19\s*Pull day/);
  const day = d => page.locator(`.ct-strip [data-d="${d}"]`), x = d => day(d).evaluate(e => e.getBoundingClientRect().left);
  await day(T.day(1)).click(); assert.match(await t('#ct-day'), /Thu 19 Mar[\s\S]*Pull day/);
  // swipe back: older weeks appear, the row does not jump, and a day out of sight can be chosen
  await page.locator('.ct-strip').evaluate(e => { e.scrollLeft = 0; }); await day(T.day(-60)).waitFor({ state: 'attached' }); await page.locator('.ct-strip').evaluate(e => { e.scrollLeft -= 500; }); await page.waitForTimeout(200);
  const old = T.day(-35), was = await day(old).evaluate(e => { e.scrollIntoView({ inline: 'center', block: 'nearest' }); return e.getBoundingClientRect().left; }); await page.waitForTimeout(100); await day(old).click();
  assert.match(await t('#ct-day'), /Done[\s\S]*Open the run/); assert.ok(Math.abs(await x(old) - was) < 2, 'the day selector jumped'); assert.match(await t('#cal-label'), / to /);
  await page.getByRole('button', { name: 'Back to today' }).click(); assert.match(await t('#ct-day'), /Today/); assert.ok(await x(T.TODAY) >= 0 && await x(T.TODAY) < 390, 'today is out of sight'); await day(T.day(1)).click();
  await page.getByRole('button', { name: 'Month', exact: true }).click(); assert.equal(await page.locator('.ct-dc').count(), 35); assert.equal(await t('#cal-label'), '9 Mar to 12 Apr');
  await page.locator('.ct-dc', { hasText: /^17/ }).click(); assert.match(await t('#ct-day'), /Tue 17 Mar[\s\S]*Yesterday easy/); assert.doesNotMatch(await t('#calendar'), BAD);
  await page.locator('#cal-next').click(); assert.equal(await t('#cal-label'), '6 Apr to 10 May'); await page.getByRole('button', { name: 'Today', exact: true }).click(); assert.equal(await t('#cal-label'), '9 Mar to 12 Apr'); assert.match(await t('#ct-day'), /Today/);
});
journey('phone calendar: copy a week and paste it into another', async open => {
  const { page } = await open(local());
  await page.locator('#cal-more summary').click(); await page.locator('#cal-copy-btn').click(); await page.locator(`.ct-strip [data-d="${T.day(7)}"]`).click();
  await page.waitForFunction(() => dash.data('plan').data.length === 6);
});
journey('desktop calendar: today cards, the more menu, Coach, and focus kept in the editor', async open => {
  const { page } = await open(local({ desktop: true }));
  assert.match(await page.locator('#cal-date').innerText(), /Wednesday, 18 March/); assert.match(await page.locator('#cal-top').innerText(), /Today[\s\S]*Easy run, 5 mi[\s\S]*See the workout/); assert.match(await page.locator('#cal-low').innerText(), /Miles by week/);
  const it = page.locator('.cal-it.plan', { hasText: 'Pull day' }), cell = n => page.locator('.cal-day').filter({ has: page.locator('.cal-dn', { hasText: new RegExp('^' + n + '$') }) });
  assert.equal(await cell(19).locator('.bx.lift.open').count(), 1); assert.match(await cell(17).locator('.bx.run.done').innerText(), /Yesterday easy[\s\S]*5 mi · 9:00\/mi/); await cell(20).scrollIntoViewIfNeeded(); await page.waitForTimeout(100); await it.dragTo(cell(20)); await page.waitForFunction(d => dash.data('plan').data.find(p => p.id === 'w2').date === d, T.day(2));
  await page.locator('#cal-v-week').click(); assert.equal(await page.locator('.week .cal-day').count(), 7); assert.match(await page.locator('#cal-grid .ct-sum').innerText(), /of 9 mi[\s\S]*of 2 runs[\s\S]*of 1 lift/); assert.doesNotMatch(await page.locator('#calendar').innerText(), BAD);
  await page.locator('#cal-more summary').click(); await page.locator('#cal-week-btn').click(); assert.match(await sheet(page), /16 Mar/); await page.keyboard.press('Escape');
  await page.locator('.cal-it', { hasText: 'Pull day' }).hover(); await page.locator('.cal-it', { hasText: 'Pull day' }).locator('.cal-tr').click(); await page.waitForFunction(() => dash.data('plan').data.length === 2); await page.getByRole('button', { name: 'Undo' }).click(); await page.waitForFunction(() => dash.data('plan').data.length === 3);
  await page.locator('#cal-more summary').click(); await page.locator('#cal-paces-btn').click(); assert.match(await sheet(page), /Training paces/); await page.keyboard.press('Escape');
  const plan = page.locator('.cal-plan'); await plan.click();
  for (let i = 0; i < 60; i++) { await page.keyboard.press(i % 7 ? 'Tab' : 'Shift+Tab'); assert.ok(await page.evaluate(() => document.getElementById('cal-sheet').contains(document.activeElement)), 'focus left the editor'); }
  await page.keyboard.press('Escape'); assert.ok(await plan.evaluate(e => e === document.activeElement));
  await page.locator('#co-nav').click(); assert.ok(await page.locator('#co').isVisible()); await page.locator('#co-x').click(); assert.ok(await page.locator('#co').isHidden());
});
journey('week summary: done and planned in the week and month views, and how far back the weekly chart goes', async open => {
  const { page } = await open(local({ desktop: true })); const t = s => page.locator(s).innerText(), chart = page.locator('.ct-weekly');
  assert.equal(await page.locator('.cal-wk').count(), 6); assert.match(await t('.cal-wk >> nth=1'), /^\d+ \/ 9 mi\s+2 \/ 2 runs\s+0 \/ 1 lift\s+1 h 30/);
  assert.match(await chart.innerText(), /Miles by week[\s\S]*of 9\s[\s\S]*Done[\s\S]*Planned/); assert.equal(await chart.locator('.ct-bars button').count(), 8);
  const bar = n => chart.locator('.ct-bars button').nth(n), tip = n => bar(n).locator('.tip'); assert.equal(await chart.locator('.tip:visible').count(), 0);
  await bar(7).hover(); assert.match(await tip(7).innerText(), /Week of 16 Mar\s+1 h 30 of 1 h 21/); assert.ok(await tip(7).isVisible());
  await bar(6).click(); await page.mouse.move(5, 5); assert.ok(await tip(6).isVisible(), 'a click keeps the time in view'); assert.equal(await chart.locator('.tip:visible').count(), 1); await bar(6).click(); await page.mouse.move(5, 5); assert.equal(await tip(6).isVisible(), false);
  await chart.getByLabel('How far back').selectOption('52'); assert.equal(await chart.locator('.ct-bars button').count(), 52); assert.doesNotMatch(await t('#calendar'), BAD);
  await page.reload(); await chart.waitFor(); assert.equal(await chart.locator('.ct-bars button').count(), 52);
  await page.locator('.cal-wk').first().click(); assert.match(await t('.ct-sum'), /mi[\s\S]*runs/); assert.equal(await page.locator('.week .cal-day').count(), 7);
});
journey('phone week: every workout has its own box, filled once done', async open => {
  const p = T.plan(); p.w4 = { ...p.w2, date: T.day(0), title: 'Core' }; const { page } = await open(local({ plan: p })); const li = n => page.locator('.ct-li').nth(n);
  assert.match(await li(1).locator('.bx.run.done').innerText(), /Yesterday easy\s+5 mi/); assert.equal(await li(2).locator('.bx').count(), 2); assert.match(await li(2).locator('.bx.lift.open').innerText(), /Core/); assert.match(await li(4).innerText(), /Rest/);
  assert.ok((await li(3).boundingBox()).height <= 46, 'the boxes are no longer tight'); assert.doesNotMatch(await page.locator('#cal-grid').innerText(), BAD);
});
journey('desktop week: long workouts wrap inside their boxes', async open => {
  const p = T.plan(), st = (reps, dist, unit, zone) => ({ reps, dist, unit, zone, rdist: 1, runit: 'min', rzone: 'E' });
  p.w5 = { date: T.day(2), kind: 'run', title: 'Threshold+repetitions/cutdown session', notes: '', planned_mi: 11.25, planned_min: 95, order: 0, steps: JSON.stringify([st(4, 1.25, 'mi', 'T'), st(4, 200, 'm', 'R')]) };
  const { page } = await open(local({ plan: p, desktop: true })); await page.locator('#cal-v-week').click(); assert.match(await page.locator('.week .bx small', { hasText: '200m R' }).innerText(), /mi · 4 × 1.25 mi T/);
  for (const width of [1440, 1100, 920, 780]) {
    await page.setViewportSize({ width, height: 1000 });
    const out = await page.locator('.week .bx').evaluateAll(bs => bs.flatMap(b => [...b.querySelectorAll('b,small span,.ct-tag')].filter(e => { const r = document.createRange(); r.selectNodeContents(e); return e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' || r.getBoundingClientRect().right > b.getBoundingClientRect().right; }).map(e => e.textContent)));
    assert.deepEqual(out, [], 'text runs out of its box at ' + width + ' px');
  }
});
journey('calendar: each run type has its own color, and lifts and missed workouts share none of them', async open => {
  const p = T.plan(), zones = ['M', 'T', 'I', 'R'], row = (id, n, kind, steps) => { p[id] = { date: T.day(n), kind, title: id, notes: '', planned_mi: kind === 'lift' ? 0 : 5, planned_min: 45, order: 0, steps: JSON.stringify(steps) }; };
  row('cE', 1, 'run', [{ reps: 1, dist: 5, unit: 'mi', zone: 'E' }]); zones.forEach((z, i) => row('c' + z, 2 + i, 'run', [{ reps: 1, dist: 2, unit: 'mi', zone: 'E' }, { reps: 2, dist: 1, unit: 'mi', zone: z }])); row('cRace', 6, 'race', [{ reps: 1, dist: 3.1, unit: 'mi', zone: 'I' }]); row('cLift', 7, 'lift', []);
  const { page } = await open(local({ plan: p, desktop: true })), ink = t => page.locator('.month .bx', { has: page.locator('b', { hasText: new RegExp('^' + t + '$') }) }).locator('.ico').first().evaluate(e => getComputedStyle(e).color);
  const seen = []; for (const t of ['cE', 'cM', 'cT', 'cI', 'cR', 'cRace', 'cLift']) seen.push(await ink(t)); assert.equal(new Set(seen).size, 7, seen.join(' | '));
  assert.match(await page.locator('.cal-key').innerText(), /Easy\s*Marathon, green light\s*Threshold\s*VO2\s*Reps\s*Race\s*Lift/);
});
journey('calendar: a green light keeps the marathon color, planned and finished', async open => {
  const st = (...a) => JSON.stringify(a.map(([dist, zone]) => ({ reps: 1, dist, unit: 'mi', zone }))), p = T.plan(), d = T.data();
  const row = (id, n, title, steps, mi) => { p[id] = { date: T.day(n), kind: 'run', title, notes: '', planned_mi: mi, planned_min: 60, order: 0, steps }; };
  // This week the season plan grades M and T miles: the Sunday run has both. Last week's was starred, and is done. Next month has none.
  row('g1', 4, 'Long mix', st([2, 'E'], [3, 'M'], [3, 'T'], [2, 'M']), 10); row('g2', 2, 'Tempo', st([1, 'E'], [4, 'T']), 5); row('g3', -6, 'Cruise 2x2 T', st([1, 'E'], [4, 'T']), 5); row('g4', 9, 'Later tempo', st([1, 'E'], [4, 'T']), 5);
  d.runs.find(r => r.date === T.day(-6)).type = 'T';
  const block = (id, a, b, mon, q2, rules) => ({ id, title: id, start: T.day(a), end: T.day(b), weeks: [{ mon: T.day(mon), q1: 'Tempo', q2, long: 'L 10', mi: 30, star: true }], gl: { session: 'test', pass: '', reset: '', rules } });
  const json = JSON.stringify({ title: 'Test season', goal: { name: 'Goal', date: T.day(200), dist_mi: 26.2, time_s: 14400 }, blocks: [block('one', -9, -3, -9, 'Cruise 2x2 T \u2605', []), block('two', -2, 4, -2, 'mix', [{ type: 'reps', band: 'T', min_mi: 2.5 }, { type: 'mrun', min_mi: 4 }])] });
  for (const desktop of [true, false]) {
    const { page } = await open(local({ ds: d, plan: p, desktop })); await page.evaluate(async j => { const c = await dash.ctx(); await c.db.doc('data/users/' + c.uid + '/season').set({ json: j }); }, json); await page.waitForFunction(() => GriffinSeason.evaluate() && [...document.querySelectorAll('.cal-key')].some(e => /green/.test(e.textContent))); if (desktop) await page.locator('.month .bx').first().waitFor();
    const ink = async t => page.locator('.bx', { has: page.locator('b', { hasText: new RegExp('^' + t + '$') }) }).locator('.ico').first().evaluate(e => getComputedStyle(e).color);
    const M = await page.evaluate(() => { const e = document.createElement('i'); e.style.color = RF.zc('M'); document.body.append(e); const v = getComputedStyle(e).color; e.remove(); return v; });
    assert.equal(await ink('Long mix'), M, 'planned'); assert.notEqual(await ink('Tempo'), M); if (desktop) { assert.equal(await ink('Cruise 2x2 T'), M, 'finished'); assert.notEqual(await ink('Later tempo'), M); }
  }
});
journey('month view: today stands out, and weeks scroll one at a time under a still button', async open => {
  const { page } = await open(local({ desktop: true })); const label = () => page.locator('#cal-label').innerText(), days = () => page.locator('.cal-day').evaluateAll(e => e.map(x => x.getAttribute('aria-label')));
  assert.equal(await label(), '9 March to 19 April'); assert.equal((await days()).length, 42); assert.equal(await page.locator('.cal-day.past').count(), 9); assert.equal(await page.locator('.cal-day.this').count(), 7); assert.match(await page.locator('.cal-day.today').getAttribute('aria-label'), /Wednesday 18 March/);
  assert.ok(await page.locator('#cal-today').isHidden()); const next = page.getByRole('button', { name: 'Next week', exact: true }), top = () => next.evaluate(e => e.getBoundingClientRect().top);
  await next.scrollIntoViewIfNeeded(); const y = await top(), was = await days(); await next.click(); assert.ok(Math.abs(await top() - y) < 2, 'the button moved'); assert.deepEqual((await days()).slice(0, 35), was.slice(7)); assert.equal(await label(), '16 March to 26 April');
  await next.click(); assert.ok(await next.evaluate(e => e === document.activeElement)); assert.equal(await page.locator('.cal-day.today').count(), 0);
  await page.getByRole('button', { name: 'Week before', exact: true }).click(); assert.equal(await label(), '16 March to 26 April'); await page.locator('#cal-next').click(); assert.equal(await label(), '13 April to 24 May');
  await page.locator('#cal-today').click(); assert.equal(await label(), '9 March to 19 April');
  await next.click(); await page.locator('.cal-it.plan', { hasText: 'Pull day' }).dragTo(page.locator('.cal-day[aria-label*="26 March"]')); await page.waitForFunction(d => dash.data('plan').data.find(p => p.id === 'w2').date === d, T.day(8)); assert.equal(await label(), '16 March to 26 April');
});
journey('phone week summary: the chosen week, in both views', async open => {
  const { page } = await open(local()); const sum = page.locator('.ct-sum');
  assert.match(await sum.innerText(), /of 9 mi[\s\S]*of 2 runs[\s\S]*of 1 lift/); await page.getByRole('button', { name: 'Month', exact: true }).click(); assert.match(await sum.innerText(), /Week of 16 Mar/);
  await page.locator('.ct-dc', { hasText: /^10/ }).first().click(); assert.match(await sum.innerText(), /Week of 9 Mar[\s\S]*runs/); assert.equal(await page.locator('.ct-wm').count(), 5);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the page scrolls sideways');
});
journey('first visit: watch, race and first week, then the calendar', async open => {
  const { page } = await open({}); const h2 = () => page.locator('#st-up h2').innerText(), ok = t => page.locator('#st-up').getByRole('button', { name: t, exact: true });
  assert.equal(await h2(), 'Connect your watch'); assert.doesNotMatch(await page.locator('#st-up').innerText(), BAD); await ok('Skip').click();
  assert.equal(await h2(), 'Add a recent race'); await ok('Save and continue').click(); assert.match(await page.locator('#st-up').innerText(), /Enter the date/);
  await page.locator('#st-up input[type=date]').fill(T.day(-20)); await page.locator('#st-up input[type=text]').fill('24:30'); await ok('Save and continue').click();
  await page.waitForFunction(() => document.querySelector('#st-up h2').textContent === 'Plan your first week'); assert.equal(await page.evaluate(() => GriffinStore.settings().races.length), 1);
  await page.reload(); await page.waitForFunction(() => (document.querySelector('#st-up h2') || {}).textContent === 'Plan your first week');
  await page.locator('.st-days button').nth(1).click(); await page.locator('.st-days button').nth(3).click(); await ok('Add to my calendar').click();
  await page.waitForFunction(() => document.getElementById('st-up').hidden && dash.data('plan').data.length === 2); assert.match(await page.locator('#calendar').innerText(), /Easy run\s*3 mi/);
});
journey('a distance corrected in COROS wins over the laps everywhere', async open => {
  // Made up: 3 km easy, 3 x 1 mi at T with 200 m jogs, then a cool-down lap the treadmill over-read by 2 km.
  const rows = [[3000, 1080, 135], [1609, 430, 168], [200, 80, 160], [1609, 430, 170], [200, 80, 160], [1609, 430, 172], [3500, 720, 140]], got = 11727, km = (got - 2000) / 1000;
  const read = p => p.evaluate(async d => { const g = async k => ((await GriffinStore.get('ds:' + k)) || []).filter(r => r.date === d); return { runs: await g('runs'), acts: await g('activities'), day: (await g('daily'))[0], reps: await g('reps') }; }, T.TODAY);
  const near = (a, b, m) => assert.ok(Math.abs(+a - b) < 0.03, m + ': ' + a + ' vs ' + b);
  const check = (x, mi) => { assert.equal(x.runs.length, 1); assert.equal(x.acts.length, 1); near(x.runs[0].miles, mi, 'run'); near(x.acts[0].miles, mi, 'activity'); near(x.day.miles, mi, 'day'); };
  // Corrected before the first sync: total follows the correction, reps keep their distance, the cool-down is not work.
  const c = { laps: T.laps(rows), records: T.record('88', T.TODAY, String(km), 54) };
  const { page } = await open(local({ coros: c })); await page.evaluate(() => GriffinCoros.refresh());
  let x = await read(page); check(x, km / 1.609344); assert.equal(x.runs[0].type, 'T'); assert.equal(x.reps.length, 3); x.reps.forEach(r => near(r.dist_mi, 1, 'rep'));
  // Corrected again after the sync: the stored run, activity and day total all move, once.
  c.records = T.record('88', T.TODAY, '9.2', 54); await page.evaluate(() => GriffinCoros.refresh()); x = await read(page); check(x, 9.2 / 1.609344); near(x.day.t_mi, 3, 'T miles');
  // A run Griffin already stored with the lap total is put right by one refresh, and the next one finds nothing to do.
  await page.evaluate(async ([d, mi]) => { const R = await GriffinStore.get('ds:runs'), D = await GriffinStore.get('ds:daily'); R.find(r => r.date === d).miles = mi; D.find(r => r.date === d).miles = mi; await GriffinStore.set('ds:runs', R); await GriffinStore.set('ds:daily', D); }, [T.TODAY, (got / 1609.344).toFixed(2)]);
  await page.evaluate(() => GriffinCoros.refresh()); check(await read(page), 9.2 / 1.609344);
  assert.match((await page.evaluate(() => GriffinCoros.refresh())).message, /Up to date/);
});
journey('a run stored with the wrong distance is put right without its laps, on open and on refresh', async open => {
  const wrong = () => { const ds = T.data(); ds.runs.push({ id: '88', date: T.TODAY, type: 'T', miles: '9.00', avg_pace: '7:00', avg_pace_s: '420', avg_hr: '150', work: '', ql_v: '1', vdot: '45' });
    ds.activities.push({ id: '88', date: T.TODAY, start: '08:00', sport: 'running', activity: 'Treadmill run', miles: '8.00', duration_s: '3780', pace_s: '473', avg_hr: '150', max_hr: '170' });
    ds.daily.push({ date: T.TODAY, miles: '9.00', meters: '14484', beats: '9000', pts: '20', q_pts: '10', lifts: '0' }); return ds; };
  const read = p => p.evaluate(async d => { const g = async k => (await GriffinStore.get('ds:' + k)).find(r => r.date === d); return [(await g('runs')).miles, (await g('daily')).miles, (await g('runs')).avg_pace]; }, T.TODAY);
  const a = await open({ ds: wrong() }); await a.page.waitForFunction(() => dash.data('runs').data.some(r => r.id === '88' && r.miles === '8.00'));
  assert.deepEqual(await read(a.page), ['8.00', '8', '7:53']); assert.match(await a.page.locator('.cal-box').first().innerText(), /8(\.0)? mi/);
  // Signed in: the account's copy is corrected too.
  const b = await open({ fb: { user: T.USER, docs: T.cloudDocs(wrong()) } }); await b.page.waitForFunction(() => dash.data('runs').data.some(r => r.id === '88' && r.miles === '8.00'));
  assert.match(await b.page.evaluate(() => __fb.docs['data/users/u1/ds_runs__0'].part), /"id":"88"[^}]*"miles":"8.00"/);
  // Corrected in COROS after the sync, and the laps do not load.
  const c = await open({ ds: wrong(), coros: { records: T.record('88', T.TODAY, '11.27', 63) } }); await c.page.evaluate(() => GriffinCoros.refresh());
  assert.deepEqual((await read(c.page)).slice(0, 2), ['7.00', '7']);
});
journey('settings: every page opens and goes back, and COROS is inside', async open => {
  const { page } = await open(local({ coros: {} })); const s = page.locator('.gf-sheet');
  await page.evaluate(() => GriffinSetup.open());
  for (const [name, text] of [['Profile', /Resting HR/], ['Races', /All-out/], ['Connections', /Connected on this device[\s\S]*Garmin/], ['Import and export', /Drop your watch export[\s\S]*Hevy/], ['Backup', /Restore backup/], ['Coach and AI', /On-device AI/], ['Delete all data', /cannot be undone/]]) {
    await s.locator('.gl-i', { hasText: name }).first().click(); assert.match(await s.innerText(), text, name); assert.doesNotMatch(await s.innerText(), BAD, name); await page.getByRole('button', { name: 'Back to Settings' }).click();
  }
  assert.equal(await page.locator('#integrations #int-coros').count(), 1); await page.keyboard.press('Escape'); assert.ok(await s.isHidden());
  await page.evaluate(() => RF.show('integrations')); assert.match(await s.innerText(), /^[\s\S]*Connections[\s\S]*COROS/);
});
journey('the header says when the watch was last checked', async open => {
  const { page } = await open(local({ coros: {} })); await page.locator('#sync-bar .sync-on').click();
  await page.locator('#sync-bar').getByText('Synced just now').waitFor();
});
journey('no connection: the app opens from the device and a lift can be logged', async open => {
  const { page, ctx } = await open(local({ sw: true }));
  await page.evaluate(async () => { const home = new URL('./', location.href).href; while (!navigator.serviceWorker.controller || !await caches.match(home)) await new Promise(r => setTimeout(r, 50)); }); // the app's files are kept
  await ctx.setOffline(true); await page.reload(); await page.waitForFunction(() => window.dash && dash.data('runs').data.length > 20);
  assert.match(await page.locator('#calendar').innerText(), /Easy run/);
  await page.evaluate(() => Plan.openEditor(dash.data('plan').data.find(p => p.kind === 'lift'))); await page.locator('#cal-sheet').getByRole('button', { name: 'Log it' }).click();
  await page.locator('#lg').getByRole('button', { name: /Save round/ }).click(); await page.waitForFunction(() => /round 2 of 3/.test(document.getElementById('lg').innerText));
  assert.equal(await page.evaluate(() => fetch('/?b=1').then(() => 'answered', () => 'failed')), 'failed', 'the update check always asks the site');
});
journey('signed in, account out of reach: open the offline copy, log a lift, come back', async open => {
  const { page } = await open({ fb: { user: T.USER, docs: T.cloudDocs() } }); await page.waitForTimeout(1000); // the plan copy is written a moment after it arrives
  await page.addInitScript(() => { window.__fb[sessionStorage.getItem('griffin-open-offline') ? 'hang' : 'fail'] = 'unavailable'; });
  await page.reload(); await page.waitForFunction(() => dash.data('runs').data.length > 20 && dash.data('plan').data.length === 3);
  assert.match(await page.locator('.gc-gate').innerText(), /can't load your data[\s\S]*Last copy/); await page.getByRole('button', { name: 'Open offline copy' }).click();
  await page.locator('.gc-off').waitFor(); assert.equal(await page.locator('.gc-gate').count(), 0);
  const w2 = () => page.evaluate(() => dash.data('plan').data.find(p => p.id === 'w2'));
  await page.evaluate(() => Plan.openEditor(dash.data('plan').data.find(p => p.kind === 'lift'))); await page.locator('#cal-sheet').getByRole('button', { name: 'Log it' }).click();
  await page.locator('#lg').getByRole('button', { name: /Save round/ }).click(); await page.waitForFunction(() => /round 2 of 3/.test(document.getElementById('lg').innerText)); await page.waitForFunction(() => /"log":\[\{/.test(dash.data('plan').data.find(p => p.id === 'w2').lift)); assert.match((await w2()).lift, /"log":\[\{"r":5/);
  await page.waitForTimeout(1000); await page.reload(); await page.locator('.gc-off').waitFor(); assert.match((await w2()).lift, /"log":\[\{"r":5/, 'still there after closing the app');
  await page.evaluate(() => { window.__fb.hang = null; window.dispatchEvent(new Event('online')); }); await page.locator('.gc-off').waitFor({ state: 'detached' });
});
journey('signed in: the device copy shows before the account answers', async open => {
  const { page } = await open({ fb: { user: T.USER, docs: T.cloudDocs() } }); await page.waitForTimeout(1000);
  await page.addInitScript(() => { window.__fb.hang = true; }); await page.reload(); await page.waitForFunction(() => dash.data('runs').data.length > 20 && dash.data('plan').data.length === 3, null, { timeout: 3000 });
  await page.addInitScript(() => { window.__fb.hang = false; window.__fb.user = null; }); await page.reload(); await page.locator('.gc-gate').waitFor(); await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => dash.data('runs').data.length), 0, 'signed out: nothing is shown');
});
journey('the on-device model comes from the copy on GitHub, checked and joined', async open => {
  const { page, ctx } = await open(local()); const id = 'Qwen3-1.7B-q4f16_1-MLC', sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const big = Buffer.from('first half, second half'), F = { 'params_shard_0.bin': big, 'tensor-cache.json': Buffer.from('{}'), 'tokenizer.json': Buffer.from('{"t":1}'), 'mlc-chat-config.json': Buffer.from('{"c":1}') };
  const files = Object.entries(F).map(([name, b]) => ({ name, size: b.length, sha256: sha(b), parts: name === 'params_shard_0.bin' ? [name + '.part0', name + '.part1'] : [name] })); let bad = true;
  await ctx.route(/raw\.githubusercontent\.com\/hootlie-hoo\/griffin-models/, r => {
    const n = r.request().url().split('/').pop(), H = { 'access-control-allow-origin': '*' };
    const body = n === 'manifest.json' ? JSON.stringify({ files }) : n.endsWith('.part0') ? big.subarray(0, 10) : n.endsWith('.part1') ? big.subarray(bad ? 11 : 10) : F[n]; return r.fulfill({ status: 200, headers: H, body });
  });
  const run = () => page.evaluate(async id => { const P = []; try { await GriffinLocalAI._fill({ prebuiltAppConfig: { model_list: [{ model_id: id, model: 'https://huggingface.co/mlc-ai/' + id }] } }, id, p => P.push(p.progress)); } catch (e) { return e.message; } return P.at(-1); }, id);
  assert.match(await run(), /did not arrive intact/); bad = false; assert.equal(await run(), 0.9);
  const got = await page.evaluate(async id => { const u = 'https://huggingface.co/mlc-ai/' + id + '/resolve/main/'; const t = async (c, n) => (await (await caches.open(c)).match(u + n)).text(); return [await t('webllm/model', 'params_shard_0.bin'), await t('webllm/model', 'tokenizer.json'), await t('webllm/config', 'mlc-chat-config.json')]; }, id);
  assert.deepEqual(got, [String(big), '{"t":1}', '{"c":1}']);
});
journey('the Coach loads the model again when the graphics card drops it', async open => {
  const { page, ctx } = await open(local());
  // Stand-in for WebLLM: the worker loses its graphics card when told to, and the engine then behaves as the real one does.
  await ctx.route(/js\/localai-worker\.js/, r => r.fulfill({ contentType: 'text/javascript', body: "self.onmessage = e => { if (e.data === 'lose') self.postMessage({ kind: 'griffin-gpu-lost', content: 'test' }); };" }));
  await ctx.route(/js\/vendor\/web-llm\.js/, r => r.fulfill({ contentType: 'text/javascript', body: `
    export const prebuiltAppConfig = { model_list: [] }; export const hasModelInCache = async () => true; export const deleteModelAllInfoInCache = async () => {};
    export async function CreateWebWorkerMLCEngine(worker, id, o, c) {
      const F = window.__llm; F.loads.push(c.context_window_size); F.worker = worker;
      return { interruptGenerate() {}, chat: { completions: { create: async () => {
        const how = F.plan.shift();
        if (how === 'unloaded') throw 'ModelNotLoadedError: Model not loaded before trying to complete ChatCompletionRequest.';
        return (async function* () { yield { choices: [{ delta: { content: 'Run ' } }] }; if (how === 'lose') { worker.postMessage('lose'); await new Promise(() => {}); } yield { choices: [{ delta: { content: 'easy.' } }] }; })();
      } } } };
    }` }));
  await page.evaluate(() => { GriffinLocalAI.setPrefs({ run: 'card' }); Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => ({ features: new Set() }) }, configurable: true }); window.__llm = { loads: [], plan: [] }; });
  const ask = plan => page.evaluate(async plan => { __llm.plan = plan; __llm.loads = []; try { return [await GriffinLocalAI.ask('How am I doing?', []), __llm.loads]; } catch (e) { return [e.message, __llm.loads]; } }, plan);
  assert.deepEqual(await ask([]), ['Run easy.', [4096]]);
  assert.deepEqual(await ask([]), ['Run easy.', []], 'a loaded model is used again');
  await page.evaluate(() => { __llm.worker.postMessage('lose'); }); await page.waitForFunction(() => !GriffinLocalAI.loaded());
  assert.deepEqual(await ask([]), ['Run easy.', [4096]], 'lost while idle: loads again');
  assert.deepEqual(await ask(['lose']), ['Run easy.', [2048]], 'lost while answering: loads again with less memory');
  assert.deepEqual(await ask(['unloaded']), ['Run easy.', [2048]]);
  const [why, loads] = await ask(['lose', 'lose']); assert.match(why, /graphics card stopped the model/); assert.deepEqual(loads, [2048]);
  assert.equal(await page.evaluate(() => GriffinLocalAI.busy()), false);
  // A graphics card that is missing now may be back later: say what to do, and look again.
  await page.reload(); await page.waitForFunction(() => window.GriffinLocalAI);
  const sup = there => page.evaluate(async there => { Object.defineProperty(navigator, 'gpu', { value: { requestAdapter: async () => there ? { features: new Set() } : null }, configurable: true }); return GriffinLocalAI.support(); }, there);
  assert.match((await sup(false)).why, /close every browser window/); assert.equal((await sup(true)).ok, true);
});
journey('the on-device model runs on the processor: download, resume, answer, settings', async open => {
  const { page, ctx } = await open(local({ desktop: true })); const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const P = ['part one ', 'part two'].map(x => Buffer.from(x)), name = 'm.gguf', files = [{ name, size: 17, parts: [name + '.part0', name + '.part1'], part_sha256: P.map(sha) }]; let bad = true; const asked = [];
  await ctx.route(/raw\.githubusercontent\.com\/hootlie-hoo\/griffin-models/, r => { const n = r.request().url().split('/').pop(); asked.push(n); return r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, body: n === 'manifest.json' ? JSON.stringify({ files }) : n.endsWith('.part0') ? P[0] : bad ? 'part bad' : P[1] }); });
  // Stand-in for llama.cpp; the frame, the messages between it and Griffin, and the storage are the real ones.
  await ctx.route(/js\/vendor\/wllama\/wllama\.js/, r => r.fulfill({ contentType: 'text/javascript', body: `export const LoggerWithoutDebug = {}; export class Wllama { setCompat() {} async loadModel([b], p) { this.text = await b.text(); this.p = p; } getNumThreads() { return 2; } async exit() {}
    async createChatCompletion(o) { const t = this.text; return (async function* () { yield { choices: [{ delta: { content: '<think></think>Read: ' } }] }; yield { choices: [{ delta: { content: t + (/# Athlete data/.test(o.messages[0].content) ? ', with data' : '') } }] }; })(); } }` }));
  const load = () => page.evaluate(() => GriffinLocalAI.load().then(() => 'ok', e => e.message));
  assert.match(await load(), /Part 2 of the model did not arrive intact/); assert.equal(await page.evaluate(() => GriffinLocalAI.cached()), false);
  bad = false; asked.length = 0; assert.equal(await load(), 'ok'); assert.deepEqual(asked, [name + '.part1'], 'carries on where it left off');
  await page.evaluate(() => GriffinLocalAI.setPrefs({ on: true })); await page.locator('#co-nav').click();
  await page.getByPlaceholder(/^Ask, plan a run/).fill('Is my mileage building sensibly?'); await page.keyboard.press('Enter');
  await page.waitForFunction(() => /Read: part one part two, with data/.test([...document.querySelectorAll('.co-m.a')].at(-1).innerText));
  const said = await page.evaluate(() => GriffinLocalAI.context()); assert.match(said, /## Key findings[\s\S]*Mileage: the last 4 full weeks average 3\d(\.\d)? mi a week/); assert.doesNotMatch(said, BAD);
  await page.evaluate(() => GriffinLocalAI.remove()); assert.equal(await page.evaluate(() => GriffinLocalAI.cached()), false); assert.equal(await page.locator('iframe[title="On-device model"]').count(), 0);
  // An earlier version turned the model off after a graphics card crash.
  await page.evaluate(() => GriffinLocalAI.setPrefs({ on: false, crashed: 5 })); await page.reload(); await page.waitForFunction(() => window.GriffinLocalAI); assert.equal(await page.evaluate(() => GriffinLocalAI.on()), true);
});
// Moving plans around logged workouts. Today (Wednesday) has a 10 mi run on it; Wednesday's plan was 5 mi and Thursday's 10.
const swap = () => { const p = T.plan(), s = n => JSON.stringify([{ reps: 1, dist: n, unit: 'mi', zone: 'E' }]); delete p.w2; delete p.w3; p.w1 = { ...p.w1, title: 'Wed plan', steps: s(5) }; p.w9 = { ...p.w1, title: 'Thu plan', date: T.day(1), steps: s(10), planned_mi: 10 }; return p; };
const where = page => page.evaluate(() => Object.fromEntries(dash.data('plan').data.map(p => [p.title, p.date])));
const movedTo = (page, t, d) => page.waitForFunction(([t, d]) => dash.data('plan').data.find(p => p.title === t).date === d, [t, d]);
journey('desktop: dragging a finished workout moves its plan and leaves the run, in either order', async open => {
  for (const order of [['Wed plan', 'Thu plan'], ['Thu plan', 'Wed plan']]) {
    const { page } = await open({ ds: T.data(0), plan: swap(), desktop: true }); await page.setViewportSize({ width: 1280, height: 1300 }); await page.locator('#cal-v-week').click();
    const cell = n => page.locator('.cal-day').nth(n), to = { 'Wed plan': 3, 'Thu plan': 2 };
    assert.match(await cell(2).innerText(), /Wed plan[\s\S]*10 mi/);
    for (const t of order) { await page.locator('.cal-it', { hasText: t }).dragTo(cell(to[t])); await movedTo(page, t, T.day(to[t] - 2)); await page.waitForTimeout(150); assert.equal((await page.evaluate(() => dash.data('plan').data.length)), 2); assert.match(await cell(2).innerText(), /10 mi · 9:00/); }
    assert.equal(await cell(2).locator('.bx').count(), 1); assert.match(await cell(2).locator('.bx.done').innerText(), /Thu plan[\s\S]*10 mi/); assert.match(await cell(3).locator('.bx.open').innerText(), /Wed plan/);
    assert.match(await page.locator('#cal-undo').innerText(), /Moved/); await page.locator('#cal-undo').getByRole('button', { name: 'Undo' }).click(); await movedTo(page, order[1], T.day(order[1] === 'Wed plan' ? 0 : 1));
  }
});
journey('phone: hold and drag a finished workout to another day', async open => {
  const { page, ctx } = await open({ ds: T.data(0), plan: swap() }), cdp = await ctx.newCDPSession(page); await page.getByRole('button', { name: 'Later' }).click(); await page.waitForTimeout(500);
  const drag = async (t, n, hold = 450) => {
    const a = page.locator('.ct-li .bx', { hasText: t }); await a.scrollIntoViewIfNeeded(); const p = await a.boundingBox(), q = await page.locator('.ct-li').nth(n).boundingBox(), x = p.x + 60, y = p.y + p.height / 2, y2 = q.y + q.height / 2;
    const send = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
    await send('touchStart', y); await page.waitForTimeout(hold); for (let i = 1; i <= 5; i++) await send('touchMove', y + (y2 - y) * i / 5); if (hold > 350) assert.equal(await page.locator('.cal-ghost').count(), 1); await send('touchEnd'); await page.waitForTimeout(200);
  };
  await drag('Wed plan', 3, 0); assert.deepEqual(await where(page), { 'Wed plan': T.day(0), 'Thu plan': T.day(1) }, 'a quick swipe does not move anything');
  await drag('Wed plan', 3); await movedTo(page, 'Wed plan', T.day(1)); await page.locator('#cal-undo').getByRole('button', { name: 'Dismiss' }).click(); await drag('Thu plan', 2); await movedTo(page, 'Thu plan', T.day(0));
  assert.match(await page.locator('.ct-li').nth(2).innerText(), /Thu plan[\s\S]*10 mi/); assert.equal(await page.locator('.ct-li').nth(2).locator('.bx.done').count(), 1); assert.equal(await page.locator('.cal-ghost').count(), 0);
});
journey('a lift with logged sets keeps them when its plan is dragged away', async open => {
  const p = T.plan(), L = JSON.parse(p.w2.lift); L.blocks[0].items[0].log = [{ r: 5, l: 'BW' }]; p.w2 = { ...p.w2, date: T.day(0), lift: JSON.stringify(L), lift_done: 1 };
  const { page } = await open(local({ plan: p, desktop: true })); await page.locator('#cal-v-week').click();
  await page.locator('.cal-it', { hasText: 'Pull day' }).dragTo(page.locator('.cal-day').nth(4)); await page.waitForFunction(() => dash.data('plan').data.length === 4);
  const r = await page.evaluate(() => dash.data('plan').data.filter(p => p.kind === 'lift').sort((a, b) => a.date.localeCompare(b.date)).map(p => [p.date, +p.lift_done, /"log"/.test(p.lift)]));
  assert.deepEqual(r, [[T.day(0), 1, true], [T.day(2), 0, false]]);
});
journey('COROS: imported plans survive a half-done swap, and a plan moved onto a finished run is not sent', async open => {
  const p = swap(); for (const [k, id] of [['w1', '11'], ['w9', '12']]) p[k] = { ...p[k], coros_id: id, coros_date: p[k].date, coros_src: 1 };
  const { page, calls } = await open({ ds: T.data(0), plan: p, desktop: true, coros: {} }); await page.setViewportSize({ width: 1280, height: 1300 }); await page.locator('#cal-v-week').click();
  await page.waitForFunction(() => dash.data('plan').data.every(p => p.coros_hash), null, { timeout: 20000 }); calls.length = 0; // both sent once, so they count as unedited
  const sent = () => calls.filter(c => c === 'createScheduledWorkout').length;
  await page.locator('.cal-it', { hasText: 'Wed plan' }).dragTo(page.locator('.cal-day').nth(3)); await movedTo(page, 'Wed plan', T.day(1)); assert.match(await page.locator('#cal-undo').innerText(), /remove the copy on Wed 18 Mar/);
  await page.waitForFunction(() => dash.data('plan').data.find(p => p.title === 'Wed plan').coros_date === dash.data('plan').data.find(p => p.title === 'Wed plan').date, null, { timeout: 20000 }); assert.equal(sent(), 1);
  await page.evaluate(() => Coros.pullSchedule()); assert.equal(Object.keys(await where(page)).length, 2, 'nothing was dropped as a double');
  await page.locator('.cal-it', { hasText: 'Thu plan' }).dragTo(page.locator('.cal-day').nth(2)); await movedTo(page, 'Thu plan', T.day(0)); await page.waitForTimeout(4000);
  assert.equal(sent(), 1, 'the plan for the finished run stays off the watch'); await page.evaluate(() => Coros.pullSchedule()); assert.deepEqual(await where(page), { 'Wed plan': T.day(1), 'Thu plan': T.day(0) });
});
