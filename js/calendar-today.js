// What sits on top of the calendar: today, tomorrow and this week (wide screens), and the whole calendar on a phone
// (day strip, day card, week list, month at a glance). calendar.js owns the data and the sheets and passes both in as `c`.
(function () {
  const $ = id => document.getElementById(id);
  const { h, fmtD, addDays, monday, zc } = window.RF;
  const n1 = v => (Math.round((+v || 0) * 10) / 10).toString();
  const TYPE = { E: 'Easy', L: 'Long', M: 'Marathon pace', T: 'Threshold', I: 'Intervals', R: 'Reps', Race: 'Race' };
  const SHOW = { E: 'Easy', M: 'M', T: 'T', I: 'I', R: 'R', Race: 'Race' };
  const LIFT = window.RF.zc('Strength');
  const week = mon => Array.from({ length: 7 }, (_, i) => addDays(mon, i));

  // One day as a flat list, planned and recorded together: { kind, type, z, title, sub, tag, cls, st, mi, open, p }
  //   st: done | open | unsynced | missed | logged
  function items(d, c) {
    const M = c.matchDay(d), out = [];
    const type = p => { const t = c.totals(c.parseSteps(p.steps), p.kind || 'run', c.P); return p.kind === 'race' ? 'Race' : t.dom; };
    const name = p => p.title || c.autoTitle({ kind: p.kind || 'run', steps: c.parseSteps(p.steps) }, c.P);
    const withMi = (t, mi) => (mi > 0 && !/\d/.test(t) ? t + ', ' + n1(mi) + ' mi' : t);
    M.merged.forEach(m => {
      const pct = Math.round(m.pct * 100) + '%', cls = m.pct >= 0.9 ? 'ok' : 'warn';
      if (m.kind === 'run') {
        const mi = m.acts.reduce((a, r) => a + (+r.miles || 0), 0), main = m.acts.reduce((a, r) => (+r.miles > +a.miles ? r : a), m.acts[0]);
        out.push({ kind: 'run', type: main.type, z: zc(main.type), title: name(m.p), sub: [n1(mi) + ' mi', c.runLine(main)].filter(Boolean).join(' · '), tag: 'Done ' + pct, cls, st: 'done', mi, open: () => c.openRun(main, m), p: m.p });
      } else out.push({ kind: m.kind, type: m.kind === 'lift' ? 'Strength' : 'E', z: m.kind === 'lift' ? LIFT : zc('E'), title: name(m.p), sub: c.otherLine(m.acts[0]), tag: 'Done ' + pct, cls, st: 'done', mi: 0, open: () => c.openOther(m.acts[0], m), p: m.p });
    });
    M.runs.forEach(r => out.push({ kind: 'run', type: r.type, z: zc(r.type), title: (TYPE[r.type] || 'Run') + ', ' + n1(r.miles) + ' mi', sub: c.runLine(r), tag: 'Done', cls: 'ok', st: 'done', mi: +r.miles || 0, open: () => c.openRun(r) }));
    M.others.forEach(a => { const lift = a.sport === 'training'; out.push({ kind: lift ? 'lift' : 'other', type: lift ? 'Strength' : 'E', z: lift ? LIFT : zc('E'), title: a.activity || 'Activity', sub: c.otherLine(a), tag: 'Done', cls: 'ok', st: 'done', mi: 0, open: () => c.openOther(a) }); });
    M.plans.forEach(({ p, st }) => {
      const kind = p.kind || 'run', run = kind === 'run' || kind === 'race', steps = c.parseSteps(p.steps), t = c.totals(steps, kind, c.P);
      let sub = p.notes || '';
      if (run && steps.length) sub = steps.every(s => (s.zone || 'E') === 'E') ? 'About ' + Math.round(t.min) + ' min, no pace target' : (/\d mi\b/.test(withMi(name(p), t.mi)) ? '' : n1(t.mi) + ' mi: ') + steps.map(s => c.stepText(s, c.P)).join(' + ');
      if (kind === 'lift') { const LP = window.RFLiftPlan, L = LP && LP.parseLift(p); const ex = L ? L.blocks.filter(b => b.label !== 'Warm-up').flatMap(b => b.items.map(i => LP.ex(i.ex).name)) : []; sub = ex.length ? ex.slice(0, 4).join(', ') + (ex.length > 4 ? ' and ' + (ex.length - 4) + ' more' : '') : sub || 'No exercises yet'; }
      const watch = st !== 'open' || !run ? '' : p.coros_id && !(window.Coros && Coros.synced && !Coros.synced(p)) ? 'On watch' : window.Coros && steps.length && p.date >= c.today ? 'Syncing' : '';
      const [tag, cls] = st === 'missed' ? ['Missed', 'bad'] : st === 'unsynced' ? [kind === 'lift' ? 'Not logged yet' : 'Not synced yet', 'mut'] : st === 'logged' ? ['Logged', 'ok'] : [watch, 'watch'];
      out.push({ kind: run ? 'run' : kind, type: kind === 'lift' ? 'Strength' : type(p), z: kind === 'lift' ? LIFT : zc(type(p)), title: run ? withMi(name(p), t.mi) : name(p), sub, tag, cls, st, mi: t.mi, open: () => c.openEditor(p), p });
    });
    return out.filter(x => x.kind !== 'note').sort((a, b) => (a.kind === 'lift') - (b.kind === 'lift'));
  }
  const row = x => h('button', { class: 'ct-row ' + x.st, type: 'button', style: '--z:' + x.z, onclick: x.open }, h('i', { class: 'ct-bar' }), h('span', { class: 'ct-tx' }, h('b', { text: x.title }), x.sub ? h('small', { text: x.sub }) : null), x.tag ? h('span', { class: 'ct-tag ' + x.cls, text: x.tag }) : null);
  const name = (d, c) => (d === c.today ? 'Today, ' : '') + fmtD(d, '%a %-d %b');

  // Miles, lifts and form for one week.
  function sums(mon, c) {
    const w = c.S.wk.get(mon) || {}, all = week(mon).flatMap(d => items(d, c)), lifts = all.filter(x => x.kind === 'lift');
    const ld = lifts.filter(x => x.st === 'done' || x.st === 'logged').length, lp = lifts.length;
    const wait = week(mon).filter(d => c.matchDay(d).plans.some(o => o.st === 'unsynced' && (o.p.kind || 'run') !== 'lift'));
    let form = null; if (mon === monday(c.today)) { const F = ((dash.data('fitness') || {}).data || []).filter(r => +r.projected !== 1); if (F.length) form = F[F.length - 1].tsb; } else if (w.tsb != null && mon <= c.S.last) form = w.tsb;
    const plan = +w.planned_mi || +w.target_mi || 0;
    return { done: n1(w.actual_mi), plan: plan ? n1(plan) : '', ld, lp, form, wait, meta: c.S.wmeta.get(mon) || {} };
  }
  const miles = s => [h('b', { text: s.done }), s.plan ? ' of ' + s.plan + ' mi' : ' mi'];
  const lifts = s => (s.lp ? [h('b', { text: String(s.ld) }), ' of ' + s.lp + (s.lp === 1 ? ' lift' : ' lifts')] : ['No lifts']);

  // ---------- wide screens: three cards above the grid ----------
  function cards(c) {
    const box = $('cal-top'); if (!box) return;
    const day = (label, d) => {
      const its = items(d, c), t = its.map(x => x.title).join(' + ');
      return h('button', { class: 'ct-card ct-big', type: 'button', onclick: () => (its.length === 1 ? its[0].open() : c.openDay(d)) }, h('span', { class: 'ct-ey', text: label }), h('b', { class: 'ct-h', text: t || 'Nothing planned' }), h('small', { text: its.length ? its.map(x => (['done', 'missed', 'unsynced', 'logged'].includes(x.st) ? x.tag + '. ' : '') + x.sub).filter(Boolean).join(' · ') : 'Click to plan a workout.' }));
    };
    const mon = monday(c.today), s = sums(mon, c);
    box.replaceChildren(day(name(c.today, c), c.today), day('Tomorrow', addDays(c.today, 1)),
      h('button', { class: 'ct-card ct-big', type: 'button', onclick: () => c.openWeek(mon) }, h('span', { class: 'ct-ey', text: 'This week' }), h('b', { class: 'ct-h', text: s.done + (s.plan ? ' of ' + s.plan : '') + ' mi' }), h('small', { text: [s.lp ? s.ld + ' of ' + s.lp + (s.lp === 1 ? ' lift' : ' lifts') : '', s.form != null ? 'Form ' + n1(s.form) : '', s.meta.focus].filter(Boolean).join('. ') || 'Click to plan the week.' })));
  }

  // ---------- phones ----------
  const tap = (d, c, fn) => () => { if (c.clip) c.pasteTo(d); else fn(); };
  const say = its => its.map(x => (x.kind === 'lift' ? 'lift' : x.title) + (x.tag && x.st !== 'open' ? ', ' + x.tag.toLowerCase() : '')).join('; ') || 'nothing planned';
  function strip(c) {
    return h('div', { class: 'ct-strip', role: 'group', 'aria-label': 'Days this week' }, week(monday(c.anchor)).map(d => {
      const its = items(d, c); const dots = []; its.forEach(x => { const k = x.st === 'missed' || x.st === 'unsynced' ? x.st : ''; if (!dots.some(y => y[0] === x.z && y[1] === k)) dots.push([x.z, k]); });
      return h('button', { type: 'button', class: (d === c.today ? 'now ' : '') + (d === c.sel ? 'sel' : ''), 'aria-pressed': String(d === c.sel), 'aria-label': fmtD(d, '%A %-d %B') + ': ' + say(its), onclick: tap(d, c, () => c.select(d)) }, h('small', { text: fmtD(d, '%a') }), h('b', { text: String(+d.slice(8)) }), h('span', { class: 'ct-dots' }, dots.slice(0, 3).map(([z, k]) => h('i', { class: k, style: '--z:' + z }))));
    }));
  }
  function dayCard(c) {
    const d = c.sel, its = items(d, c), LP = window.RFLiftPlan;
    const due = d <= c.today && LP && its.find(x => x.kind === 'lift' && x.p && !['done', 'logged'].includes(x.st) && ((LP.parseLift(x.p) || {}).blocks || []).length);
    return h('section', { class: 'ct-card', id: 'ct-day' }, h('h2', { class: 'ct-ey', text: name(d, c) }),
      its.length ? h('div', { class: 'ct-rows' }, its.map(row)) : h('p', { class: 'ct-none', text: d < c.today ? 'Nothing recorded or planned.' : 'Nothing planned.' }),
      h('div', { class: 'ct-btns' }, due ? h('button', { class: 'tb-btn primary', type: 'button', text: 'Log lift', onclick: () => LP.log(due.p) }) : null, h('button', { class: 'tb-btn', type: 'button', text: its.length ? 'Edit day' : 'Plan a workout', onclick: () => c.openDay(d) })));
  }
  function next(c) {
    if (c.sel !== c.today) return null;
    for (let i = 1; i <= 30; i++) { const d = addDays(c.today, i), x = items(d, c)[0]; if (x) return h('section', { class: 'ct-card' }, h('h2', { class: 'ct-ey', text: 'Next, ' + (i === 1 ? 'tomorrow' : fmtD(d, '%a %-d %b')) }), h('div', { class: 'ct-rows' }, row(x))); }
    return null;
  }
  const stats = (mon, c) => { const s = sums(mon, c); return h('div', { class: 'ct-stats' }, h('span', null, miles(s)), h('span', null, lifts(s)), s.form != null ? h('span', null, 'Form ', h('b', { text: n1(s.form) })) : null); };
  const span = ds => (ds.length === 1 ? fmtD(ds[0], '%-d %b') + ' has' : fmtD(ds[0], '%-d') + ' to ' + fmtD(ds[ds.length - 1], '%-d %b') + ' have');
  function weekCard(mon, c, brief) {
    const s = sums(mon, c), dl = c.plannedOnly(week(mon)), has = c.weekRows(mon).length, on = window.GriffinCoros && GriffinCoros.connected();
    const refresh = s.wait.length && on;
    return h('section', { class: 'ct-card' }, h('h2', { class: 'ct-ey', text: 'Week of ' + fmtD(mon, '%-d %b') }), brief ? null : stats(mon, c),
      s.meta.target_mi != null ? h('p', { class: 'ct-none', text: 'Target ' + s.meta.target_mi + ' mi.' }) : null, s.meta.focus ? h('p', { class: 'ct-none', text: s.meta.focus }) : null, s.meta.notes ? h('p', { class: 'ct-none', text: s.meta.notes }) : null,
      s.wait.length ? h('p', { class: 'ct-none', text: span(s.wait) + ' no watch data yet. ' + (on ? 'Refresh from COROS to fill ' + (s.wait.length === 1 ? 'it' : 'them') + ' in.' : 'Connect your watch or import the files to fill ' + (s.wait.length === 1 ? 'it' : 'them') + ' in.') }) : null,
      h('div', { class: 'ct-btns' }, refresh ? h('button', { class: 'tb-btn primary', type: 'button', text: 'Refresh', onclick: () => { const b = document.querySelector('#sync-bar .sync-on'); if (b) b.click(); } }) : null,
        h('button', { class: 'tb-btn' + (refresh ? '' : ' primary'), type: 'button', text: 'Plan week', onclick: () => c.openWeek(mon) }), has ? h('button', { class: 'tb-btn', type: 'button', text: 'Copy', 'aria-label': 'Copy week', onclick: () => c.copyWeek(mon) }) : null,
        dl.length ? h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete', 'aria-label': 'Delete ' + dl.length + ' planned workouts this week', onclick: () => c.removePlans(dl, 'week of ' + fmtD(mon, '%-d %b')) }) : null));
  }
  function list(c) {
    return h('div', { class: 'ct-list' }, week(monday(c.anchor)).map(d => {
      const its = items(d, c), x = its.find(y => y.kind !== 'lift'), l = its.filter(y => y.kind === 'lift'), main = x || l[0];
      return h('button', { type: 'button', class: 'ct-li' + (d === c.today ? ' now' : '') + (main ? ' ' + main.st : ' none'), style: '--z:' + (main ? main.z : 'transparent'), 'aria-label': fmtD(d, '%A %-d %B') + ': ' + say(its), onclick: tap(d, c, () => (its.length === 1 ? its[0].open() : c.openDay(d))) },
        h('span', { class: 'd', text: fmtD(d, '%a %-d') }), h('i', { class: 'ct-bar' }), h('b', { text: main ? main.title : 'Nothing planned' }), main && ['done', 'logged', 'missed', 'unsynced'].includes(main.st) ? h('span', { class: 'ct-tag ' + main.cls, text: main.st === 'unsynced' ? 'Not synced' : main.tag.replace(/^Done (?=\d)/, '') }) : null, x && l.length ? h('span', { class: 'ct-lift', text: 'Lift' }) : null);
    }));
  }
  function month(c) {
    const cells = [], seen = new Set(); let done = false, plan = false, wait = false, missed = false, lift = false; const m = c.anchor.slice(0, 7);
    for (let d = c.range.a; d <= c.range.z; d = addDays(d, 1)) {
      const its = items(d, c), runs = its.filter(x => x.kind === 'run'), L = its.filter(x => x.kind === 'lift'), oth = its.filter(x => x.kind !== 'run' && x.kind !== 'lift');
      const got = runs.filter(x => x.st === 'done'), use = got.length ? got : runs, top = use.length ? use.reduce((a, x) => (x.type !== 'E' && a.type === 'E' ? x : a), use[0]) : null, out = d.slice(0, 7) !== m;
      if (!out) { if (top) { seen.add(top.type === 'L' ? 'E' : top.type); if (top.st === 'done') done = true; if (top.st === 'open') plan = true; if (top.st === 'unsynced') wait = true; if (top.st === 'missed') missed = true; } if (L.length) lift = true; }
      const day = d;
      cells.push(h('button', { type: 'button', class: 'ct-dc' + (out ? ' out' : '') + (d === c.today ? ' now' : '') + (d === c.sel ? ' sel' : ''), 'aria-pressed': String(d === c.sel), 'aria-label': fmtD(d, '%A %-d %B') + ': ' + say(its), onclick: tap(d, c, () => { c.select(day); const e = $('ct-day'); if (e) e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }) }, h('b', { text: String(+d.slice(8)) }),
        top ? h('span', { class: 'ct-pill ' + top.st, style: '--z:' + top.z, text: n1(use.reduce((a, x) => a + x.mi, 0)) }) : oth.length ? h('i', { class: 'ct-oth ' + oth[0].st }) : null, L.length ? h('i', { class: 'ct-lm ' + (L.some(x => x.st === 'missed') ? 'missed' : L.every(x => ['done', 'logged'].includes(x.st)) ? 'done' : 'open') }) : null));
    }
    const k = (cls, z, t) => h('span', null, h('i', { class: cls, style: '--z:' + z }), t);
    return [h('div', { class: 'ct-mg' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => h('span', { class: 'ct-wd', text: x[0], 'aria-hidden': 'true' })), cells),
      h('div', { class: 'ct-key', 'aria-hidden': 'true' }, Object.keys(SHOW).filter(t => seen.has(t)).map(t => k('ct-pill done', zc(t), SHOW[t])), lift ? k('ct-lm done', LIFT, 'Lift') : null, plan ? k('ct-pill open', zc('E'), 'Planned') : null, wait ? k('ct-pill unsynced', zc('E'), 'Not synced yet') : null, missed ? k('ct-pill missed', zc('E'), 'Missed') : null)];
  }
  function phone(c) {
    const top = $('cal-top'), grid = $('cal-grid'), wk = c.view === 'week', mon = monday(c.anchor), kids = a => a.flat().filter(Boolean);
    top.replaceChildren(...(wk ? kids([strip(c), dayCard(c), next(c), stats(mon, c)]) : []));
    grid.replaceChildren(...kids(wk ? [list(c), weekCard(mon, c, true)] : [month(c), dayCard(c), weekCard(monday(c.sel), c)]));
  }
  window.CalToday = { items, row, cards, phone };
})();
