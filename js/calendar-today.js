// The calendar's look and its phone version: today's workout, recovery, the weekly chart and what is coming up on wide screens;
// the day selector, day card, week list and month on a phone. calendar.js owns the data, the sheets and the desktop grid, and passes
// what this file needs in as `c`.
(function () {
  const $ = id => document.getElementById(id);
  const { h, fmtD, addDays, monday, zc, hms, fp } = window.RF;
  const n1 = v => (Math.round((+v || 0) * 10) / 10).toString();
  const TYPE = { E: 'Easy', L: 'Long', M: 'Marathon pace', T: 'Threshold', I: 'Intervals', R: 'Reps', Race: 'Race' };
  const LIFT = zc('Strength');
  const week = mon => Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  // Icons: Lucide (ISC licence, lucide.dev/license).
  const PATHS = {
    run: '<path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0"/><path d="M16 17h4"/><path d="M4 13h4"/>',
    lift: '<path d="M17.596 12.768a2 2 0 1 0 2.829-2.829l-1.768-1.767a2 2 0 0 0 2.828-2.829l-2.828-2.828a2 2 0 0 0-2.829 2.828l-1.767-1.768a2 2 0 1 0-2.829 2.829z"/><path d="m2.5 21.5 1.4-1.4"/><path d="m20.1 3.9 1.4-1.4"/><path d="M5.343 21.485a2 2 0 1 0 2.829-2.828l1.767 1.768a2 2 0 1 0 2.829-2.829l-6.364-6.364a2 2 0 1 0-2.829 2.829l1.768 1.767a2 2 0 0 0-2.828 2.829z"/><path d="m9.6 14.4 4.8-4.8"/>',
    rest: '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
    race: '<path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/>',
    other: '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
    up: '<path d="m18 15-6-6-6 6"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    route: '<path d="M9 5h8.5a1 1 0 0 1 0 7h-11a1 1 0 0 0 0 7H15"/><circle cx="18" cy="19" r="3"/><circle cx="6" cy="5" r="3"/>',
    pace: '<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>',
    heart: '<path d="M2 9.5a5.5 5.5 0 0 1 9.591-3.676.56.56 0 0 0 .818 0A5.49 5.49 0 0 1 22 9.5c0 2.29-1.5 4-3 5.5l-5.492 5.313a2 2 0 0 1-3 .019L5 15c-1.5-1.5-3-3.2-3-5.5"/>',
    trend: '<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>',
    bolt: '<path d="M15.914 4a1.5 1.5 0 0 0-2.474-1.561l-9 9A1.5 1.5 0 0 0 5.5 14h4.002a.5.5 0 0 1 .471.666L8.086 20a1.5 1.5 0 0 0 2.475 1.56l9-9A1.5 1.5 0 0 0 18.5 10h-3.997a.5.5 0 0 1-.472-.667z"/>',
    plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
    miss: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    wait: '<path d="M10.94 5.274A7 7 0 0 1 15.71 10h1.79a4.5 4.5 0 0 1 4.222 6.057"/><path d="M18.796 18.81A4.5 4.5 0 0 1 17.5 19H9A7 7 0 0 1 5.79 5.78"/><path d="m2 2 20 20"/>'
  };
  const icon = (k, size) => { const s = h('span', { class: 'ico', 'aria-hidden': 'true' }); s.innerHTML = '<svg viewBox="0 0 24 24" width="' + (size || 18) + '" height="' + (size || 18) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + PATHS[k] + '</svg>'; return s; };
  const kindOf = x => (x.type === 'Race' ? 'race' : PATHS[x.kind] ? x.kind : 'other');
  const badge = (k, size, style) => h('span', { class: 'kd ' + k, style, 'aria-hidden': 'true' }, icon(k, size));
  // A run's colour is that of its type: what the watch showed once it is done, the hardest part of the plan until then.
  const tone = x => (x && x.kind === 'run' ? '--k:' + x.z : null);
  // The types a day's icon of one kind stands for: the hardest one, so an easy shake-out does not hide the session.
  const lead = (its, k) => { const a = its.filter(x => kindOf(x) === k); return a.find(x => x.green) || a.find(x => x.type !== 'E' && x.type !== 'L') || a[0]; };

  // One day as a flat list, planned and recorded together: { kind, type, z, title, sub, tag, cls, st, mi, open, p }
  //   st: done | open | unsynced | missed | logged. `name` is the title without miles; run, act, min, hard and pace feed the today card.
  function items(d, c) {
    const M = c.matchDay(d), out = [];
    const type = p => { const t = c.totals(c.parseSteps(p.steps), p.kind || 'run', c.P); return p.kind === 'race' ? 'Race' : t.dom; };
    const name = p => p.title || c.autoTitle({ kind: p.kind || 'run', steps: c.parseSteps(p.steps) }, c.P);
    const withMi = (t, mi) => (mi > 0 && !/\d/.test(t) ? t + ', ' + n1(mi) + ' mi' : t);
    M.merged.forEach(m => {
      const pct = m.pct >= 0.9 ? '' : ' ' + Math.round(m.pct * 100) + '%', cls = m.pct >= 0.9 ? 'ok' : 'warn', nm = name(m.p), tip = nm + '. ' + m.note;
      if (m.kind === 'run') {
        const mi = m.acts.reduce((a, r) => a + (+r.miles || 0), 0), main = m.acts.reduce((a, r) => (+r.miles > +a.miles ? r : a), m.acts[0]);
        out.push({ kind: 'run', type: main.type, z: zc(main.type), title: withMi(nm, mi), name: nm, tip, run: { ...main, miles: mi }, sub: [n1(mi) + ' mi', c.runLine(main)].filter(Boolean).join(' · '), tag: 'Done' + pct, cls, st: 'done', mi, open: () => c.openRun(main, m), p: m.p });
      } else out.push({ kind: m.kind, type: m.kind === 'lift' ? 'Strength' : 'E', z: m.kind === 'lift' ? LIFT : zc('E'), title: nm, name: nm, tip, act: m.acts[0], sub: c.otherLine(m.acts[0]), tag: 'Done' + pct, cls, st: 'done', mi: 0, open: () => c.openOther(m.acts[0], m), p: m.p });
    });
    M.runs.forEach(r => out.push({ kind: 'run', type: r.type, z: zc(r.type), title: (TYPE[r.type] || 'Run') + ', ' + n1(r.miles) + ' mi', name: TYPE[r.type] || 'Run', tip: r.work || '', run: r, sub: c.runLine(r), tag: 'Done', cls: 'ok', st: 'done', mi: +r.miles || 0, open: () => c.openRun(r) }));
    M.others.forEach(a => { const lift = a.sport === 'training'; out.push({ kind: lift ? 'lift' : 'other', type: lift ? 'Strength' : 'E', z: lift ? LIFT : zc('E'), title: a.activity || 'Activity', name: a.activity || 'Activity', tip: '', act: a, sub: c.otherLine(a), tag: 'Done', cls: 'ok', st: 'done', mi: 0, open: () => c.openOther(a) }); });
    M.plans.forEach(({ p, st }) => {
      const kind = p.kind || 'run', run = kind === 'run' || kind === 'race', steps = c.parseSteps(p.steps), t = c.totals(steps, kind, c.P);
      let sub = p.notes || '';
      if (run && steps.length) sub = steps.every(s => (s.zone || 'E') === 'E') ? 'About ' + Math.round(t.min) + ' min, no pace target' : (/\d mi\b/.test(withMi(name(p), t.mi)) ? '' : n1(t.mi) + ' mi: ') + steps.map(s => c.stepText(s, c.P)).join(' + ');
      if (kind === 'lift') { const LP = window.RFLiftPlan, L = LP && LP.parseLift(p); const ex = L ? L.blocks.filter(b => b.label !== 'Warm-up').flatMap(b => b.items.map(i => LP.ex(i.ex).name)) : []; sub = ex.length ? ex.slice(0, 4).join(', ') + (ex.length > 4 ? ' and ' + (ex.length - 4) + ' more' : '') : sub || 'No exercises yet'; }
      const watch = st !== 'open' || !run ? '' : p.coros_id && !(window.Coros && Coros.synced && !Coros.synced(p)) ? 'On watch' : window.Coros && steps.length && p.date >= c.today ? 'Syncing' : '';
      const [tag, cls] = st === 'missed' ? ['Missed', 'bad'] : st === 'unsynced' ? [kind === 'lift' ? 'Not logged yet' : 'Not synced yet', 'mut'] : st === 'logged' ? ['Logged', 'ok'] : [watch, 'watch'];
      const hs = run ? steps.filter(s => s.zone && s.zone !== 'E') : [], fast = hs.filter(s => s.zone === t.dom), ps = [...new Set(fast.map(s => fp(c.stepCalc(s, c.P).pace)))];
      out.push({ name: name(p), tip: ['Planned', sub, watch].filter(Boolean).join('. '), min: run ? t.min : c.planMin(p), hardMi: hs.reduce((a, s) => a + c.stepCalc(s, c.P).mi, 0), hard: hs.map(s => c.stepText(s, c.P).replace(/ @ .*$/, '').replace('×', ' × ')).join(' + '), pace: ps.length === 1 ? ps[0] + '/mi ' + t.dom : '', kind: run ? 'run' : kind, type: kind === 'lift' ? 'Strength' : type(p), z: kind === 'lift' ? LIFT : zc(type(p)), title: run ? withMi(name(p), t.mi) : name(p), sub, tag, cls, st, mi: t.mi, open: () => c.openEditor(p), p });
    });
    return out.filter(x => x.kind !== 'note').sort((a, b) => (a.kind === 'lift') - (b.kind === 'lift'));
  }
  const row = x => h('button', { class: 'ct-row ' + x.st, type: 'button', onclick: x.open }, badge(kindOf(x), 17, tone(x)), h('span', { class: 'ct-tx' }, h('b', { text: x.title }), x.sub ? h('small', { text: x.sub }) : null), x.tag ? h('span', { class: 'ct-tag ' + x.cls, text: x.tag }) : null);
  const raw = (d, c) => { const k = 'raw ' + d; if (!c.memo.has(k)) c.memo.set(k, items(d, c)); return c.memo.get(k); };
  // A block's green light keeps the marathon colour, planned or finished, whatever its hardest part is. Only the colour changes, never the run's type.
  // Which run it is: the one planned under a starred session of that week, or else the one that fits what the season plan grades (its M, T, I or R miles).
  const bare = t => String(t || '').toLowerCase().replace(/\u2605|\([^)]*\)|\s/g, '');
  const miles = (x, z, c) => (x.p ? c.parseSteps(x.p.steps).filter(s => (s.zone || 'E') === z).reduce((a, s) => a + c.stepCalc(s, c.P).mi, 0) : x.type === z ? x.mi : 0);
  function green(d, c) {
    const E = season(), g = E && (E.gls || []).find(x => d >= x.win[0] && d <= x.win[1]), k = 'green ' + (g ? g.win[0] : ''); if (c.memo.has(k)) return c.memo.get(k);
    const out = new Map(); c.memo.set(k, out); if (!g) return out;
    for (let y = g.win[0]; y <= g.win[1]; y = addDays(y, 1)) out.set(y, raw(y, c));
    const runs = [...out.values()].flat().filter(x => x.kind === 'run' && x.type !== 'Race'), w = (g.block.weeks || []).find(x => x.star) || {};
    const names = [w.q1, w.q2, w.long].filter(t => /\u2605/.test(t || '')).map(bare).filter(Boolean);
    let hit = runs.filter(x => /green.?light|\u2605/i.test(x.name) || names.some(n => bare(x.name).includes(n)));
    if (!hit.length) {
      const rules = g.block.gl.rules.filter(r => r.type !== 'race').map(r => { const z = r.type === 'mrun' ? 'M' : r.band; return { z, fit: runs.map(x => [x, miles(x, z, c)]).filter(([, m]) => m > 0 && m >= (+r.min_mi || 0) / 2).sort((a, b) => b[1] - a[1]).map(([x]) => x) }; });
      const all = rules.length > 1 && runs.find(x => rules.every(r => r.fit.includes(x))); hit = all ? [all] : rules.map(r => r.fit[0]).filter(Boolean);
    }
    hit.forEach(x => { x.z = zc('M'); x.green = true; }); return out;
  }
  // One day's items, worked out once per redraw. `rest` is a day left open in a week that has something in it.
  function day(d, c) {
    let v = c.memo.get(d); if (v) return v;
    const its = green(d, c).get(d) || raw(d, c), lifts = its.filter(x => x.kind === 'lift'), main = its.find(x => x.kind !== 'lift') || lifts[0] || null;
    v = { its, lifts, main }; c.memo.set(d, v); return v;
  }
  const rest = (d, c) => { const x = day(d, c); return x.its.length ? x.main.kind === 'rest' : week(monday(d)).some(y => day(y, c).its.length); };
  const long = d => fmtD(d, '%A %-d %B');
  // The second line in a workout's box: miles and pace of a run, minutes and heart rate of anything else.
  const mins = m => (m ? Math.round(m) + ' min' : '');
  const detail = (x, full) => (x.run ? [n1(x.mi) + ' mi', x.run.avg_pace ? x.run.avg_pace + '/mi' : ''] : x.act ? [mins((+x.act.duration_s || 0) / 60), +x.act.avg_hr ? 'HR ' + x.act.avg_hr : ''] : [x.mi ? n1(x.mi) + ' mi' : mins(x.min), full ? x.hard : '']).filter(Boolean).join(' · ');
  const isDone = x => x.st === 'done' || x.st === 'logged';
  const say = its => its.map(x => (x.kind === 'lift' ? 'lift' : x.title) + (x.tag && x.st !== 'open' ? ', ' + x.tag.toLowerCase() : '')).join('; ') || 'nothing planned';
  const dueLift = (d, c) => { const LP = window.RFLiftPlan; return d <= c.today && LP ? day(d, c).lifts.find(x => x.p && !isDone(x) && ((LP.parseLift(x.p) || {}).blocks || []).length) : null; };

  // Miles and what is worth saying about one week.
  function sums(mon, c) {
    const w = c.S.wk.get(mon) || {}, wait = week(mon).filter(d => c.matchDay(d).plans.some(o => o.st === 'unsynced' && (o.p.kind || 'run') !== 'lift'));
    return { done: +w.actual_mi || 0, plan: +w.planned_mi || +w.target_mi || 0, wait, meta: c.S.wmeta.get(mon) || {} };
  }
  const span = ds => (ds.length === 1 ? fmtD(ds[0], '%-d %b') + ' has' : fmtD(ds[0], '%-d') + ' to ' + fmtD(ds[ds.length - 1], '%-d %b') + ' have');
  // ---------- a week in numbers ----------
  const hm = m => { m = Math.round(m); return m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : '') : m + ' min'; };
  const mons = new Map(), monOf = d => { let m = mons.get(d); if (!m) mons.set(d, m = monday(d)); return m; };
  // Every week's totals, done and planned: { mi, runs, lifts, min, p: { mi, runs, lifts, min } }.
  // Lifts are watch sessions or logged lifts, whichever is more on a day, as one lift often has both.
  function weeks(c) {
    if (c.memo.has('weeks')) return c.memo.get('weeks');
    const W = new Map(), S = c.S, blank = () => ({ mi: 0, runs: 0, lifts: 0, min: 0, p: { mi: 0, runs: 0, lifts: 0, min: 0 } });
    const at = d => { const k = monOf(d); if (!W.has(k)) W.set(k, blank()); return W.get(k); };
    const ran = new Set(), lifted = new Map();
    for (const a of S.actBy.values()) { at(a.date).min += (+a.duration_s || 0) / 60; if (a.sport === 'running') ran.add(a.date); if (a.sport === 'training') lifted.set(a.date, (lifted.get(a.date) || 0) + 1); }
    for (const [d, rs] of S.runsBy) { const w = at(d); w.runs += rs.length; if (!ran.has(d)) rs.forEach(r => { w.min += (+r.avg_pace_s || 0) * (+r.miles || 0) / 60; }); }
    for (const [d, ps] of S.planBy) {
      const w = at(d), logs = ps.filter(p => p.kind === 'lift' && +p.lift_done).length; if (logs > (lifted.get(d) || 0)) lifted.set(d, logs);
      ps.forEach(p => { const k = p.kind || 'run'; if (k === 'run' || k === 'race') { w.p.runs++; w.p.min += +p.planned_min || c.totals(c.parseSteps(p.steps), k, c.P).min; } else if (k !== 'rest' && k !== 'note') { if (k === 'lift') w.p.lifts++; w.p.min += c.planMin(p); } });
    }
    lifted.forEach((n, d) => { at(d).lifts += n; });
    S.wk.forEach((r, m) => { const w = at(m); w.mi = +r.actual_mi || 0; w.p.mi = +r.planned_mi || +r.target_mi || 0; });
    c.memo.set('weeks', W); W.blank = blank(); return W;
  }
  const inWeek = (m, c) => { const W = weeks(c); return W.get(m) || W.blank; };
  const some = w => w.mi || w.runs || w.lifts || w.min || w.p.mi || w.p.runs || w.p.lifts || w.p.min;
  // [icon, amount done, amount planned, unit] for a week, leaving out what it has none of. Miles and runs always show.
  const figures = w => [['route', w.mi, w.p.mi, 'mi'], ['run', w.runs, w.p.runs, 'run'], ['lift', w.lifts, w.p.lifts, 'lift'], ['clock', w.min, w.p.min, 'time']].filter(([k, a, b]) => a || b || k === 'route' || k === 'run');
  const amt = (v, u) => (u === 'time' ? hm(v) : n1(v)), unit = (n, u) => (u === 'mi' ? 'mi' : u === 'time' ? '' : u + (n1(n) === '1' ? '' : 's'));
  const both = ([, a, b, u]) => (b ? amt(a, u) + ' of ' + amt(b, u) + ' ' + unit(b, u) : amt(a, u) + ' ' + unit(a, u)).trim();
  const inWords = w => figures(w).map(f => both(f) + (f[3] === 'time' && !f[2] ? ' in all' : '')).join(', ') + (figures(w).some(f => f[2]) ? ' planned' : '');
  // One week's miles, runs, lifts and time, each against the plan. Form and fitness only once the week is over: before that they are a forecast.
  function summary(mon, c) {
    const w = inWeek(mon, c), r = c.S.wk.get(mon) || {}, ahead = mon > c.today; if (!some(w)) return null;
    const cell = (k, v, t) => h('div', null, icon(k, 18), h('span', null, h('b', { text: v }), h('small', { text: t })));
    return h('section', { class: 'ct-sum', 'aria-label': 'Week of ' + fmtD(mon, '%-d %B') }, c.view === 'month' ? h('h3', { text: 'Week of ' + fmtD(mon, '%-d %b') }) : c.small ? null : h('h3', { text: 'Week' }),
      figures(w).map(([k, a, b, u]) => cell(k, amt(ahead ? b : a, u), ahead ? (unit(b, u) + ' planned').trim() : b ? 'of ' + amt(b, u) + (u === 'time' ? '' : ' ' + unit(b, u)) : unit(a, u) || 'in all')),
      !c.small && r.tsb != null && addDays(mon, 6) <= c.today ? cell('trend', n1(r.tsb), 'form, ' + n1(r.ctl) + ' fitness') : null);
  }
  // The last column of the month on wide screens.
  function weekEnd(mon, c) {
    const w = inWeek(mon, c), ahead = mon > c.today, F = some(w) ? figures(w) : [];
    return h('button', { type: 'button', class: 'cal-wk' + (ahead ? ' ahead' : '') + when(addDays(mon, 6), c), title: 'Open the week of ' + fmtD(mon, '%-d %b'), 'aria-label': 'Week of ' + fmtD(mon, '%-d %B') + ': ' + (F.length ? inWords(w) : 'nothing yet'), onclick: () => c.goWeek(mon) },
      F.filter(f => f[1] || f[2]).map(([k, a, b, u]) => h('span', null, h('b', { text: amt(ahead ? b : a, u) }), (!ahead && b ? ' / ' + amt(b, u) : '') + (u === 'time' ? '' : ' ' + unit(!ahead && !b ? a : b, u)))));
  }
  // What the colours on screen stand for.
  function key(c) {
    const on = new Set(); for (let d = c.range.a; d <= c.range.z; d = addDays(d, 1)) day(d, c).its.forEach(x => { if (x.kind === 'run') on.add(x.green ? 'M' : x.type === 'L' || !TYPE[x.type] ? 'E' : x.type); else if (x.kind === 'lift') on.add('Lift'); });
    const T = [['E', 'Easy'], ['M', 'Marathon, green light'], ['T', 'Threshold'], ['I', 'VO2'], ['R', 'Reps'], ['Race', 'Race'], ['Lift', 'Lift']].filter(([k]) => on.has(k));
    return T.length > 1 ? h('p', { class: 'cal-key' }, T.map(([k, t]) => h('span', { style: '--k:' + (k === 'Lift' ? 'var(--lift)' : zc(k)) }, h('i'), t))) : null;
  }
  // In the month view: days gone by, and the week that is on. Used as a class name.
  const when = (d, c) => (c.view !== 'month' ? '' : (d < c.today ? ' past' : '') + (monday(d) === monday(c.today) ? ' this' : ''));
  // The buttons above and below the month view: a week more at that end, a week less at the other.
  const roller = (c, n) => h('div', { class: 'cal-roll' }, h('button', { class: 'tb-btn', type: 'button', 'data-roll': n < 0 ? 'up' : 'down', onclick: () => c.roll(n) }, icon(n < 0 ? 'up' : 'down', 17), n < 0 ? 'Week before' : 'Next week'),
    c.small && c.away && n < 0 ? h('button', { class: 'tb-btn', type: 'button', text: 'Today', onclick: c.home }) : null);
  // Under the title, only when there is something to say: the week's focus and notes, and days the watch has not filled in.
  function note(mon, c) {
    const s = sums(mon, c), on = window.GriffinCoros && GriffinCoros.connected(), it = s.wait.length === 1 ? 'it' : 'them', t = [s.meta.focus, s.meta.notes].filter(Boolean).join('. ');
    return [t ? h('p', { class: 'ct-note', text: t }) : null,
      s.wait.length ? h('p', { class: 'ct-note' }, span(s.wait) + ' no watch data yet. ' + (on ? '' : 'Connect your watch or import the files to fill ' + it + ' in.'), on ? h('button', { class: 'linkish', type: 'button', text: 'Refresh from COROS', onclick: () => { const b = document.querySelector('#sync-bar .sync-on'); if (b) b.click(); } }) : null) : null].filter(Boolean);
  }

  // ---------- today's workout ----------
  const ART = '<svg viewBox="0 0 760 300" preserveAspectRatio="xMaxYMid slice"><rect width="760" height="300" fill="url(#ct-sky)"/><defs><linearGradient id="ct-sky"><stop offset="0" stop-color="var(--h0)"/><stop offset="1" stop-color="var(--h1)"/></linearGradient></defs><circle cx="560" cy="112" r="46" fill="var(--h2)"/><path d="M250 190 340 120 400 160 480 84 560 158 640 70 760 150V300H250Z" fill="var(--h3)"/><path d="M200 232C330 150 420 215 520 172S690 150 760 190V300H200Z" fill="var(--h4)"/><path d="M150 270C330 200 470 262 600 218S720 214 760 224V300H150Z" fill="var(--h5)"/><path d="M430 300C520 282 640 280 600 256S500 246 560 228 640 212 622 203C650 212 650 224 606 234S560 246 640 254 640 288 560 300Z" fill="var(--h2)" opacity=".85"/><path d="M640 300C690 262 730 262 760 256V300Z" fill="var(--h6)"/></svg>';
  // The numbers under a workout's name: [icon, value, label].
  function facts(x, c) {
    if (!x) return [];
    if (x.run) { const s = (+x.run.avg_pace_s || 0) * (+x.run.miles || 0), a = c.S.actBy.get(String(x.run.id)); return [['clock', hms(a && +a.duration_s || s), 'time'], ['pace', x.run.avg_pace ? x.run.avg_pace + '/mi' : '', 'pace'], ['heart', +x.run.avg_hr ? x.run.avg_hr + ' bpm' : '', 'avg HR']].filter(f => f[1]); }
    if (x.min) { const m = Math.round(x.min); return [['clock', m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60 ? m % 60 + ' min' : '') : m + ' min', 'time'], ['route', x.hard, 'work'], ['pace', x.pace, 'pace']].filter(f => f[1]); }
    return [];
  }
  const openWord = x => (isDone(x) ? (x.kind === 'run' ? 'Open the run' : 'Open the session') : 'See the workout');
  function buttons(d, c, big) {
    const { main } = day(d, c), due = dueLift(d, c), lone = due && main === due, add = d === c.today && big;
    return h('div', { class: 'ct-btns' }, main && !lone && main.kind !== 'rest' ? h('button', { class: 'tb-btn' + (d === c.today ? ' primary' : ''), type: 'button', text: openWord(main), onclick: main.open }) : null,
      due ? h('button', { class: 'tb-btn' + (lone ? ' primary' : ''), type: 'button', onclick: () => window.RFLiftPlan.log(due.p) }, big ? icon('lift', 17) : null, 'Log lift') : null,
      lone ? h('button', { class: 'tb-btn', type: 'button', text: 'See the workout', onclick: main.open }) : null,
      !main || main.kind === 'rest' ? h('button', { class: 'tb-btn' + (d === c.today ? ' primary' : ''), type: 'button', text: 'Plan a workout', onclick: () => c.openDay(d) }) : add ? null : h('button', { class: 'tb-btn sq', type: 'button', 'aria-label': 'Change or add to ' + long(d), title: 'Change or add', onclick: () => c.openDay(d) }, icon('plus', 19)));
  }
  function hero(c, big) {
    const d = c.today, { its, main } = day(d, c), f = facts(main, c), more = its.filter(x => x !== main);
    const art = h('span', { class: 'ct-art', 'aria-hidden': 'true' }); art.innerHTML = ART;
    const line = !main ? (rest(d, c) ? 'No workout planned.' : 'Your week is open.') : big && f.length ? '' : main.sub;
    return h('section', { class: 'ct-hero' + (big ? ' big' : ''), id: 'ct-day', 'aria-label': 'Today' }, art,
      h('p', { class: 'ct-ey' }, big && main ? icon(kindOf(main), 19) : null, big ? 'Today' : 'Today, ' + fmtD(d, '%a %-d %b'), main && main.tag && main.st !== 'open' ? h('span', { class: 'ct-tag ' + main.cls }, isDone(main) ? icon('check', 15) : null, main.tag) : null),
      h('h2', { text: main ? main.title : rest(d, c) ? 'Rest day' : 'Nothing planned' }),
      big && f.length ? h('div', { class: 'ct-facts' }, f.map(([k, v]) => h('span', null, icon(k, 17), v))) : null,
      line ? h('p', { class: 'ct-sub', text: line }) : null, more.length ? h('div', { class: 'ct-rows' }, more.map(row)) : null, buttons(d, c, big));
  }

  // ---------- wide screens ----------
  function spark(v) {
    const W = 90, H = 28, lo = Math.min(...v), hi = Math.max(...v), pts = v.map((y, i) => [v.length > 1 ? i * (W - 8) / (v.length - 1) + 4 : W - 4, hi > lo ? H - 5 - (y - lo) / (hi - lo) * (H - 10) : H / 2]);
    const s = h('span', { class: 'ct-spark', 'aria-hidden': 'true' }), z = pts[pts.length - 1], f = n => n.toFixed(1);
    s.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '"><polyline fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="' + pts.map(p => f(p[0]) + ',' + f(p[1])).join(' ') + '"/><circle cx="' + f(z[0]) + '" cy="' + f(z[1]) + '" r="3.6" fill="currentColor"/></svg>'; return s;
  }
  // Last seven days of sleep, HRV, resting heart rate and form. Rows with no reading that week are left out.
  function recovery(c) {
    const days = Array.from({ length: 7 }, (_, i) => addDays(c.today, i - 6)), wl = days.map(d => c.S.wlBy.get(d) || {}), F = new Map(((dash.data('fitness') || {}).data || []).filter(r => +r.projected !== 1).map(r => [r.date, r.tsb]));
    const line = (k, cls, name, vals, show) => { const at = days.filter((d, i) => vals[i] != null && vals[i] !== ''), v = vals.filter(x => x != null && x !== '').map(Number); if (!v.length) return null; const last = at[at.length - 1];
      return h('div', { class: 'ct-rec ' + cls }, icon(k, 19), h('span', { class: 'n' }, name, last !== c.today ? h('small', { text: fmtD(last, '%a %-d') }) : null), spark(v), h('b', { text: show(v[v.length - 1]) })); };
    const rows = [line('rest', 'sleep', 'Sleep', wl.map(r => r.sleep_min), hm), line('other', 'hrv', 'HRV', wl.map(r => r.hrv), v => n1(v) + ' ms'), line('heart', 'rhr', 'Resting HR', wl.map(r => r.rhr), v => n1(v) + ' bpm'), line('trend', 'form', 'Form', days.map(d => F.get(d)), n1)].filter(Boolean);
    return rows.length ? h('section', { class: 'ct-card ct-recov' }, h('h3', null, h('button', { type: 'button', class: 'ct-link', text: 'Recovery', title: 'Open Wellness', onclick: () => window.RF.show('wellness') })), rows) : null;
  }
  // The weekly chart: each week's miles against its plan. Pointing at a week, or clicking it, shows its time over all activities.
  const BACK = { 8: '8 weeks', 16: '16 weeks', 26: '6 months', 52: '1 year', 104: '2 years' };
  let back = 8; try { const n = +localStorage.getItem('griffin-weekly'); if (BACK[n]) back = n; } catch (e) { /* storage is off: 8 weeks */ }
  const nice = v => { const p = Math.pow(10, Math.floor(Math.log10(v))); return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map(k => k * p).find(k => k >= v); };
  function byWeek(c) {
    const all = weeks(c), now = monday(c.today); if (![...all].some(([m, w]) => m <= now && w.mi)) return null;
    const n = back, W = Array.from({ length: n }, (_, i) => addDays(now, (i - n + 1) * 7)), V = W.map(m => inWeek(m, c)), HT = 150, wideBars = n === 8, few = n <= 16;
    const max = Math.max(...V.map(w => Math.max(w.mi, w.p.mi))), top = max ? nice(max) : 1, px = v => Math.round(v / top * HT);
    const past = V.slice(0, -1), live = past.slice(Math.max(0, past.findIndex(w => w.mi))), avg = live.reduce((a, w) => a + w.mi, 0) / live.length;
    const set = v => { back = v; try { localStorage.setItem('griffin-weekly', String(v)); } catch (e) { /* storage is off */ } const el = document.querySelector('.ct-weekly'); if (el) el.replaceWith(byWeek(c)); const f = document.querySelector('.ct-back'); if (f) f.focus(); };
    const label = i => { const m = W[i]; if (wideBars) return fmtD(m, '%-d %b'); if (few) return (n - 1 - i) % 2 ? '' : fmtD(m, '%-d %b'); const first = i === 0 || m.slice(0, 7) !== W[i - 1].slice(0, 7), mo = +m.slice(5, 7); return first && i < n - 1 && (n === 26 || mo % (n === 52 ? 2 : 3) === 1) ? fmtD(m, mo === 1 ? '%Y' : '%b') : ''; };
    const miles = w => n1(w.mi) + (w.p.mi ? ' of ' + n1(w.p.mi) : '') + ' mi', time = w => hm(w.min) + (w.p.min ? ' of ' + hm(w.p.min) : '');
    const keep = e => { const b = e.currentTarget, on = b.classList.contains('on'); b.parentNode.querySelectorAll('.on').forEach(x => x.classList.remove('on')); if (!on) b.classList.add('on'); };
    const bar = (w, i) => h('button', { type: 'button', class: W[i] === now ? 'now' : '', 'aria-label': 'Week of ' + fmtD(W[i], '%-d %B %Y') + ': ' + miles(w) + ', time ' + time(w), onclick: keep },
      h('span', { class: 'tip' + (i < n / 6 ? ' l' : i >= n - n / 6 ? ' r' : ''), 'aria-hidden': 'true' }, h('small', { text: 'Week of ' + fmtD(W[i], n > 26 ? '%-d %b %Y' : '%-d %b') }), h('b', { text: time(w) }), few ? null : h('small', { text: miles(w) })),
      few ? h('span', { class: 'v' }, h('b', { text: wideBars ? n1(w.mi) : String(Math.round(w.mi)) }), wideBars && w.p.mi ? h('small', { text: 'of ' + n1(w.p.mi) }) : null) : null,
      h('span', { class: 'plot', style: 'height:' + HT + 'px' }, w.p.mi ? h('i', { class: 'plan', style: 'height:' + px(w.p.mi) + 'px' }) : null, w.mi ? h('i', { class: 'done b-run', style: 'height:' + Math.max(2, px(w.mi)) + 'px' }) : null, w.p.mi ? h('i', { class: 'mark', style: 'bottom:' + (px(w.p.mi) - 1) + 'px' }) : null),
      h('small', { class: 'x', text: label(i) }));
    return h('section', { class: 'ct-card ct-weekly' }, h('div', { class: 'ct-wh' }, h('h3', { text: 'Miles by week' }), h('select', { class: 'ct-back', 'aria-label': 'How far back', onchange: e => set(+e.target.value) }, Object.keys(BACK).map(k => h('option', { value: k, text: BACK[k], ...(+k === n ? { selected: '' } : {}) })))),
      h('p', { class: 'ct-read', text: live.length ? 'Average ' + n1(avg) + ' mi a week over the last ' + live.length + ' full week' + (live.length > 1 ? 's' : '') : '' }),
      h('div', { class: 'ct-bars' + (few ? '' : ' many'), style: 'grid-template-columns:repeat(' + n + ',minmax(0,1fr))' }, few ? null : h('span', { class: 'top', style: 'bottom:' + (HT + 26) + 'px' }, h('small', { text: n1(top) + ' mi' })), V.map(bar)),
      V.some(w => w.p.mi) ? h('div', { class: 'ct-leg' }, h('span', null, h('i', { class: 'b-run' }), 'Done'), h('span', null, h('i', { class: 'plan' }), 'Planned')) : null);
  }
  const away = (d, c) => { const n = Math.round((Date.parse(d) - Date.parse(c.today)) / 864e5); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; };
  const season = () => { try { return window.GriffinSeason && GriffinSeason.evaluate ? GriffinSeason.evaluate() : null; } catch (e) { return null; } };
  const nextRace = (c, E) => {
    const own = [...c.S.planBy].filter(([d]) => d >= c.today).flatMap(([d, ps]) => ps.filter(p => p.kind === 'race').map(p => ({ date: d, name: p.title || 'Race' }))), plan = ((E && E.P.races) || []).filter(r => r.date >= c.today).map(r => ({ date: r.date, name: r.name || r.short || 'Race' }));
    return [...own, ...plan].sort((a, b) => (a.date < b.date ? -1 : 1))[0];
  };
  function ahead(c, E) {
    const out = []; let hard = null, lng = null;
    for (let i = 1; i <= 21 && !(hard && lng); i++) { const d = addDays(c.today, i), x = day(d, c).its.find(y => y.kind === 'run' && y.st === 'open'); if (!x || x.type === 'Race') continue; if (!hard && x.type !== 'E' && x.hardMi >= 1.2) hard = [d, x]; else if (!lng && x.type === 'E' && x.mi >= 10) lng = [d, x]; }
    const item = (k, t, s, fn, x) => h(fn ? 'button' : 'div', { class: 'ct-row', ...(fn ? { type: 'button', onclick: fn } : {}) }, badge(k, 17, tone(x)), h('span', { class: 'ct-tx' }, h('b', { text: t }), h('small', { text: s })));
    [hard && ['bolt', hard], lng && ['run', lng]].filter(Boolean).sort((a, b) => (a[1][0] < b[1][0] ? -1 : 1)).forEach(([k, [d, x]]) => out.push(item(k, x.title, long(d) + ', ' + away(d, c), x.open, x)));
    const gl = E && (E.gls || []).find(g => g.win[1] >= c.today && ['upcoming', 'due', 'manual'].includes(g.status)); if (gl) out.push(item('check', 'Green light: ' + (gl.block.gl.session || 'benchmark'), 'Week of ' + fmtD(gl.win[0], '%-d %B')));
    const r = nextRace(c, E); if (r) out.push(item('race', r.name, long(r.date) + ', ' + away(r.date, c), null, { kind: 'run', z: zc('Race') }));
    return out.length ? h('section', { class: 'ct-card' }, h('h3', { text: 'Coming up' }), h('div', { class: 'ct-rows' }, out)) : null;
  }
  function wide(c) {
    const E = season(), kids = a => a.filter(Boolean), sm = E && E.curB && E.sums && E.sums.get(E.curB.id), r = nextRace(c, E);
    $('cal-date').textContent = fmtD(c.today, '%A, %-d %B');
    $('cal-sub').textContent = [E && E.curB ? E.curB.title + (sm && sm.wkNo ? ', week ' + sm.wkNo + ' of ' + sm.weeks : '') : '', r ? r.name + ' ' + away(r.date, c) : ''].filter(Boolean).map(t => t + '.').join(' ');
    $('cal-top').replaceChildren(...kids([hero(c, true), recovery(c)])); $('cal-low').replaceChildren(...kids([byWeek(c), ahead(c, E)]));
  }

  // ---------- phones ----------
  const tap = (d, c, fn) => () => { if (c.clip) c.pasteTo(d); else fn(); };
  const toDay = () => { const e = $('ct-day'); if (e && e.getBoundingClientRect().top < 60) window.scrollTo({ top: 0, behavior: 'smooth' }); };
  // The day selector: one long row of days that swipes back and forward and grows at either end.
  let from = null, to = null, left = null, shown = null;
  const CELL = 50, PEEK = 21; // one day's width with its gap, and how much of the day before shows at the edge
  function strip(c) {
    if (!from || c.sel < from) from = addDays(monday(c.sel < c.today ? c.sel : c.today), -42); if (!to || c.sel > to) to = addDays(monday(c.sel > c.today ? c.sel : c.today), 34);
    const cell = d => {
      const x = day(d, c), ks = x.its.length ? [...new Set(x.its.map(kindOf))].slice(0, 2) : rest(d, c) ? ['rest'] : [], miss = x.main && x.main.st === 'missed';
      return h('button', { type: 'button', 'data-d': d, tabindex: d === c.sel ? '0' : '-1', class: (d === c.today ? 'now ' : '') + (d === c.sel ? 'sel' : ''), 'aria-pressed': String(d === c.sel), 'aria-label': long(d) + ': ' + (ks[0] === 'rest' ? 'rest' : say(x.its)), onclick: tap(d, c, () => c.select(d)) },
        h('small', { text: d.endsWith('-01') ? fmtD(d, '%b') : fmtD(d, '%a')[0] }), h('b', { text: String(+d.slice(8)) }), h('span', { class: 'ct-ics' + (miss ? ' missed' : '') }, ks.map(k => h('span', { class: 'k-' + k, style: tone(lead(x.its, k)) }, icon(k, 14)))));
    };
    const run = (a, z) => { const o = []; for (let d = a; d <= z; d = addDays(d, 1)) o.push(cell(d)); return o; };
    const el = h('div', { class: 'ct-strip', role: 'group', 'aria-label': 'Days. Swipe for other weeks.' }, run(from, to));
    const idx = d => Math.round((Date.parse(d) - Date.parse(from)) / 864e5);
    el.addEventListener('scroll', () => {
      left = el.scrollLeft;
      if (left < CELL * 7) { const a = addDays(from, -42); el.prepend(...run(a, addDays(from, -1))); from = a; el.scrollLeft = left += CELL * 42; }
      else if (left > el.scrollWidth - el.clientWidth - CELL * 7) { const z = addDays(to, 42); el.append(...run(addDays(to, 1), z)); to = z; }
    }, { passive: true });
    el.addEventListener('keydown', e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key], b = k && e.target.closest('[data-d]'); if (!b) return; e.preventDefault(); c.select(addDays(b.dataset.d, k)); const n = document.querySelector('.ct-strip .sel'); if (n) n.focus(); });
    // Called once it is on the page: stay where it was, unless the chosen day changed and is out of sight.
    el.place = () => { const at = idx(c.sel) * CELL, home = idx(monday(c.sel)) * CELL - PEEK; if (left == null || (shown !== c.sel && (at < left || at + CELL > left + el.clientWidth))) left = home; shown = c.sel; el.scrollLeft = left; };
    return el;
  }
  function dayCard(c) {
    const d = c.sel; if (d === c.today) return hero(c, false);
    const { its, main } = day(d, c), f = main && main.run ? facts(main, c) : [], off = !main && rest(d, c), more = its.filter(x => x !== main);
    return h('section', { class: 'ct-card', id: 'ct-day', 'aria-label': long(d) }, h('div', { class: 'ct-dh' }, main || off ? badge(main ? kindOf(main) : 'rest', 21, tone(main)) : null, h('div', { class: 'ct-tx' }, h('small', null, fmtD(d, '%a %-d %b'), h('button', { class: 'linkish', type: 'button', text: 'Back to today', onclick: () => c.select(c.today) })), h('h2', { text: main ? main.title : off ? 'Rest' : 'Nothing planned' })), main && main.tag ? h('span', { class: 'ct-tag ' + main.cls }, isDone(main) ? icon('check', 15) : null, main.tag) : null),
      f.length ? h('div', { class: 'ct-nums' }, f.map(([, v, l]) => h('span', null, h('b', { text: v.replace(/(\/mi| bpm)$/, '') }), h('small', { text: l === 'pace' ? 'per mile' : l })))) : main && main.sub ? h('p', { class: 'ct-sub', text: main.sub }) : null,
      more.length ? h('div', { class: 'ct-rows' }, more.map(row)) : null, buttons(d, c, false));
  }
  function list(c) {
    return h('div', { class: 'ct-list' }, week(monday(c.sel)).map(d => {
      const { its, main } = day(d, c), off = !main && rest(d, c), idle = t => h('span', { class: 'bx none' }, off || main ? icon('rest', 16) : null, h('b', { text: t }));
      const grab = (el, x) => { if (x.p && x.p.id) c.touchMove(el, x.p); return el; };
      const box = x => (x.kind === 'rest' ? idle(x.name) : grab(h('span', { class: 'bx ' + kindOf(x) + ' ' + x.st, style: tone(x) }, icon(kindOf(x), 17), h('b', { text: x.name }), x.st === 'missed' || x.st === 'unsynced' ? h('span', { class: 'ct-tag ' + x.cls, text: x.st === 'missed' ? 'Missed' : 'Not synced' }) : h('small', { text: detail(x).split(' · ')[0] }), isDone(x) ? h('span', { class: 'ok' }, icon('check', 16)) : null), x));
      return h('button', { type: 'button', 'data-day': d, class: 'ct-li' + (d === c.sel ? ' sel' : '') + (main ? ' ' + main.st : ' none'), 'aria-label': long(d) + ': ' + (off ? 'rest' : say(its)), 'aria-pressed': String(d === c.sel), onclick: e => { const b = e.target.closest('.bx'), x = b && its[[...b.parentNode.children].indexOf(b)]; tap(d, c, () => { if (x && x.open) return x.open(); if (d !== c.sel) c.select(d); toDay(); })(); } }, // a workout opens; the rest of the line chooses the day
        h('span', { class: 'd' }, fmtD(d, '%a'), h('b', { text: String(+d.slice(8)) })), h('span', { class: 'bxs' }, its.length ? its.map(box) : idle(off ? 'Rest' : 'Nothing planned')));
    }));
  }
  function month(c) {
    const cells = []; let missed = false;
    for (let d = c.range.a; d <= c.range.z; d = addDays(d, 1)) {
      const x = day(d, c), ks = x.its.length ? [...new Set(x.its.map(kindOf))].slice(0, 2) : rest(d, c) ? ['rest'] : [], at = d, miss = k => x.its.filter(y => kindOf(y) === k).every(y => y.st === 'missed') && x.its.length > 0;
      if (ks.some(miss)) missed = true;
      cells.push(h('button', { type: 'button', class: 'ct-dc' + when(d, c) + (d === c.today ? ' now' : '') + (d === c.sel ? ' sel' : ''), 'aria-pressed': String(d === c.sel), 'aria-label': long(d) + ': ' + (ks[0] === 'rest' ? 'rest' : say(x.its)), onclick: tap(d, c, () => { c.select(at); toDay(); }) }, h('b', { text: d.endsWith('-01') ? fmtD(d, '%-d %b') : String(+d.slice(8)) }), h('span', { class: 'ct-ics' }, ks.map(k => h('span', { class: (miss(k) ? 'k-miss' : 'k-' + k) + (x.its.some(y => kindOf(y) === k && isDone(y)) ? ' dn' : ''), style: tone(lead(x.its, k)) }, icon(miss(k) ? 'miss' : k, 13))))));
      if (monday(d) === addDays(d, -6)) { const w = inWeek(addDays(d, -6), c), v = d < c.today || w.mi ? w.mi : w.p.mi; cells.push(h('span', { class: 'ct-wm' + when(d, c) + (w.mi ? '' : ' plan'), 'aria-label': n1(v) + (w.mi ? ' miles' : ' miles planned') + ' this week', role: 'img', text: v ? String(Math.round(v)) : '' })); }
    }
    return [h('div', { class: 'ct-card ct-mcard' + (c.range.a <= c.today && c.today <= c.range.z ? ' has-now' : '') }, roller(c, -1), h('div', { class: 'ct-mg' }, ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(x => h('span', { class: 'ct-wd', text: x[0], 'aria-hidden': 'true' })), h('span', { class: 'ct-wd', text: 'mi', 'aria-hidden': 'true' }), cells), roller(c, 1)), missed ? h('p', { class: 'ct-note', text: 'A cross marks a missed workout.' }) : null];
  }
  function phone(c) {
    const o = document.querySelector('.ct-strip'); if (o && o.offsetParent && left != null) left = o.scrollLeft; // where it is now: the scroll event may still be on its way
    const s = strip(c), had = document.activeElement && document.activeElement.closest && document.activeElement.closest('.ct-strip');
    $('cal-top').replaceChildren(s, dayCard(c)); s.place(); if (had) { const n = s.querySelector('.sel'); if (n) n.focus({ preventScroll: true }); }
    $('cal-grid').replaceChildren(...[...(c.view === 'week' ? [summary(monday(c.sel), c), list(c)] : [...month(c), summary(monday(c.sel), c)]), key(c), ...note(monday(c.sel), c)].filter(Boolean)); $('cal-low').replaceChildren();
  }
  window.CalToday = { items, row, icon, badge, kindOf, tone, key, detail, day, rest, note, summary, weekEnd, when, roller, wide, phone };
})();
