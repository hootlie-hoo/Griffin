// Season -> Calendar import (Premium, needs a Season plan).
// Pulls a week or a month of the Season plan into Calendar planned workouts. The user picks which day gets Q1, Q2 and
// the long run in each week, sees every workout before it is written, and nothing is written until they press Add.
// Sessions are parsed from the plan's short form ("5x1 mi T w/1 min + 4x200R", "2E + 8M + 1E", "L 13"); a session
// that doesn't parse is added as a titled run with no steps (miles from a trailing "(14)" when the plan gives one).
(function () {
  const { h } = window.RF;
  const $ = id => document.getElementById(id);
  const P = () => window.Plan;
  const S = () => (window.GriffinSeason && GriffinSeason.plan) ? GriffinSeason.plan() : null;
  const iso = d => d.toISOString().slice(0, 10);
  const addDays = (s, n) => iso(new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5));
  const dow = s => (new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7;
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const fmt = s => d3.utcFormat('%-d %b')(new Date(s + 'T00:00:00Z'));
  const n1 = v => (Math.round((+v || 0) * 10) / 10).toFixed(1);
  const ZMAP = { E: 'E', M: 'M', T: 'T', I: 'I', H: 'I', R: 'R' };

  // ---------- session text -> calendar steps ----------
  const NUM = '(\\d+(?:\\.\\d+)?)(?:-\\d+(?:\\.\\d+)?)?'; // a range like 30-40 uses its low end
  // One item of a written-out set: "200R", "400 R", "200jg", "200 jog".
  function setItem(t) { const m = String(t).trim().match(/^(\d+(?:\.\d+)?)\s*(m|mi)?\s*(jg|jog|[EMTIHR])$/i); if (!m) return null; const z = /^j/i.test(m[3]) ? 'E' : ZMAP[m[3].toUpperCase()]; const d = +m[1]; return { reps: 1, dist: d, unit: (m[2] || '').toLowerCase() === 'mi' || (!m[2] && d < 100) ? 'mi' : 'm', zone: z }; }
  function tok(p, lastZone) {
    p = p.trim(); let rec = null;
    const w = p.match(/\s*(?:w\/\s*|on\s+)(\d+(?:\.\d+)?)\s*(min|m)?\s*(?:jg|jog)?\s*$/i);
    if (w) { const n = +w[1]; rec = /min/i.test(w[2] || '') || n < 30 ? { rdist: n, runit: 'min', rzone: 'E' } : { rdist: n, runit: 'm', rzone: 'E' }; p = p.slice(0, w.index).trim(); }
    let m;
    // "Ladder 1200-1000-800 at I": each rung at that zone, 400 m jog between (the plan's usual I recovery)
    if ((m = p.match(/^ladder\s+((?:\d+(?:\.\d+)?-)+\d+(?:\.\d+)?)\s*(mi|m|k|km)?\s*(?:at|@)?\s*([EMTIHR])$/i))) { const u = (m[2] || '').toLowerCase(), z = ZMAP[m[3].toUpperCase()], out = []; m[1].split('-').forEach((d, i, a) => { let dist = +d, unit = u === 'mi' ? 'mi' : 'm'; if (u === 'k' || u === 'km') dist *= 1000; else if (!u && dist < 100) unit = 'mi'; out.push({ reps: 1, dist, unit, zone: z }); if (i < a.length - 1) out.push({ reps: 1, dist: 400, unit: 'm', zone: 'E' }); }); return out; }
    // "4 sets[200R/200jg/400R/200jg]": the set written out, repeated
    if ((m = p.match(/^(\d+)\s*(?:R\s+)?sets\s*\[([^\]]+)\]$/i))) { const one = []; for (const it of m[2].split('/')) { const x = setItem(it); if (!x) return null; one.push(x); } const out = []; for (let i = 0; i < +m[1]; i++) out.push(...one.map(x => ({ ...x }))); return out; }
    // "2 sets 8x200R w/200jg BETWEEN800": a rep set repeated, with a jog between sets
    if ((m = p.match(/^(\d+)\s*sets\s+(.+?)(?:\s+BETWEEN(\d+))?$/i))) { const one = tok(m[2], lastZone); if (!one) return null; const out = []; for (let i = 0; i < +m[1]; i++) { if (i && m[3]) out.push({ reps: 1, dist: +m[3], unit: 'm', zone: 'E' }); out.push(...one.map(x => ({ ...x }))); } return out; }
    if ((m = p.match(/^(\d+)\s*ST$/i))) return [{ reps: +m[1], dist: 100, unit: 'm', zone: 'R', rdist: 100, runit: 'm', rzone: 'E' }];
    if ((m = p.match(/^([EMTIR])\s+((?:\d+(?:\.\d+)?-)+\d+(?:\.\d+)?)\s*(mi|m)$/i))) return m[2].split('-').map(d => ({ reps: 1, dist: +d, unit: m[3].toLowerCase(), zone: m[1].toUpperCase() }));
    let zonePre = null; if ((m = p.match(/^([EMTIR])\s+(\d+\s*x.*)$/i))) { zonePre = m[1].toUpperCase(); p = m[2]; }
    // Zones are capitals (E M T I H R) and units lower case, so "8M" is 8 mi at M, not 8 metres.
    m = p.match(new RegExp('^(?:(\\d+)\\s*x\\s*)?' + NUM + '\\s*(mi|K|k|km|m|min|sec)?\\s*([EMTIHR])?$'));
    if (!m) return null;
    const zone = m[4] ? ZMAP[m[4]] : zonePre || (m[1] ? lastZone : null); if (!zone) return null;
    const reps = +(m[1] || 1); let d = +m[2]; let u = (m[3] || '').toLowerCase();
    if (u === 'k' || u === 'km') { u = 'm'; d *= 1000; } else if (!u) u = d >= 100 ? 'm' : 'mi';
    return [{ reps, dist: d, unit: u, zone, ...(reps > 1 && rec ? rec : {}) }];
  }
  function parseSession(txt, block) {
    let s = String(txt || '').replace(/★/g, '').trim();
    // Sets: keep a written-out set "(200R / 200jg / ...)" through the bracket strip, and the ", 800jg between" through the comma cut.
    s = s.replace(/sets\s*\(([^)]*\/[^)]*)\)/gi, (_, x) => 'sets[' + x.replace(/\s+/g, '') + ']').replace(/,\s*(\d+)\s*(?:m\s*)?(?:jg|jog) between/gi, ' BETWEEN$1');
    // "4 R sets (as wk 1)" or "4 R sets": the set is written out elsewhere in the same block
    if (block && /\bsets\b(?!\s*\[)/i.test(s) && !/sets\s+\d/i.test(s)) { const def = (block.weeks || []).map(w => [w.q1, w.q2, w.long]).flat().map(x => String(x || '').match(/sets\s*\(([^)]*\/[^)]*)\)/i)).find(Boolean); if (def) s = s.replace(/\b(\d+)\s*(?:R\s+)?sets\b(\s*\([^)]*\))?/i, (_, n) => n + ' sets[' + def[1].replace(/\s+/g, '') + ']'); }
    const hint = (s.match(/\((?:[^)]*?\b)?(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b[^)]*\)/) || [])[1]; // only a day written in brackets, e.g. "(Tue 16-Mar)"
    let tot = null; const tm = s.match(/\((\d+(?:\.\d+)?)\)\s*$/); if (tm) { tot = +tm[1]; s = s.slice(0, tm.index).trim(); }
    s = s.replace(/\([^)]*\)/g, '').split(/[,;]/)[0].trim().replace(/^(Mr|MT|Steady)\s+/i, '');
    const out = { txt: String(txt || '').replace(/★/g, '').trim(), tot, hint: hint ? DAYS.indexOf(hint) : null, steps: null, easy: false };
    let m = s.match(/^L\s+(\d+(?:\.\d+)?)(?:-\d+(?:\.\d+)?)?\s*(min)?(?:\s*E)?$/i);
    if (m) { out.steps = [{ reps: 1, dist: +m[1], unit: m[2] ? 'min' : 'mi', zone: 'E' }]; out.long = true; return out; }
    const steps = []; let last = null;
    for (const part of s.split(/\s*\+\s*/)) { const st = tok(part, last); if (!st) { out.steps = null; out.easy = /^E\b/i.test(s) || /^\d+(-\d+)?\s*min\s*E\b/i.test(s); return out; } st.forEach(x => { steps.push(x); last = x.zone; }); }
    out.steps = steps; return out;
  }
  const hasWork = st => st.some(x => x.zone !== 'E');
  function withWu(st) { if (!hasWork(st)) return st; const o = st.slice(); if (o[0].zone !== 'E') o.unshift({ reps: 1, dist: 2, unit: 'mi', zone: 'E' }); if (o[o.length - 1].zone !== 'E') o.push({ reps: 1, dist: 2, unit: 'mi', zone: 'E' }); return o; }

  // ---------- state ----------
  const PREF_K = 'griffin-season-slots';
  const loadPref = () => { try { return { q1: 2, q2: 5, long: 6, rest: 4, fill: true, wu: true, ...(JSON.parse(localStorage.getItem(PREF_K) || '{}')) }; } catch (e) { return { q1: 2, q2: 5, long: 6, rest: 4, fill: true, wu: true }; } };
  let st = null; // { span, weeks: [{ mon, w, block, slots: { q1, q2, long } (day index) }], pref }

  const runsIn = (a, z) => { const R = dash.data('runs'); return R.status === 'ok' ? R.data.filter(r => r.date >= a && r.date <= z) : []; };
  const plansIn = (a, z) => { const D = dash.data('plan'); return D.status === 'ok' ? D.data.filter(p => p.date >= a && p.date <= z && !p._del) : []; };

  function weeksFor(SP, span) {
    const C = P().calRange(); let mons = [];
    if (span === 'week') mons = [addDays(C.anchor, -dow(C.anchor))];
    else { const m0 = C.anchor.slice(0, 7); for (let d = C.a; d <= C.z; d = addDays(d, 7)) if (d.slice(0, 7) === m0 || addDays(d, 6).slice(0, 7) === m0) mons.push(d); }
    const out = [];
    const today = P().todayISO(); mons = mons.filter(m => addDays(m, 6) >= today); // past weeks have nothing left to plan
    mons.forEach(mon => { for (const b of SP.blocks) { const w = b.weeks.find(x => x.mon === mon); if (w) { out.push({ mon, w, block: b }); break; } } });
    return out;
  }

  // Build the workouts one week would get, from the current slot choices.
  function buildWeek(W, pref, P_) {
    const today = P().todayISO(), mon = W.mon, sun = addDays(mon, 6), out = [], notes = [];
    const SP = S(); const races = (SP.races || []).filter(r => r.date >= mon && r.date <= sun);
    const taken = new Set();
    races.forEach(r => { const mi = +r.dist_mi || 0; out.push({ date: r.date, kind: 'race', title: r.name || r.short || 'Race', steps: mi ? [{ reps: 1, dist: mi, unit: 'mi', zone: mi > 20 ? 'M' : mi > 10 ? 'T' : 'I' }] : [], src: 'race', txt: r.label || r.name }); taken.add(dow(r.date)); });
    const raceTxt = /\b(half|5k|10k|cim|marathon|race|tt)\b/i;
    ['q1', 'q2', 'long'].forEach(k => {
      const txt = W.w[k]; if (!txt) return;
      const ps = parseSession(txt, W.block);
      if (races.length && raceTxt.test(txt) && !ps.steps) return; // the race itself is placed on its own date
      if (!ps.steps && ps.easy) { notes.push(k.toUpperCase() + ' "' + ps.txt + '" is easy running; covered by the easy days.'); return; }
      const di = W.slots[k]; const date = addDays(mon, di);
      if (date < today) { notes.push(k.toUpperCase() + ' falls on ' + DAYS[di] + ', already past; skipped.'); return; }
      const steps = ps.steps ? (pref.wu && !ps.long ? withWu(ps.steps) : ps.steps) : [];
      out.push({ date, kind: 'run', title: ps.txt, steps, parsed: !!ps.steps, tot: ps.tot, src: k, txt: ps.txt }); taken.add(di);
    });
    // Easy days: the rest of the week's planned miles, spread over the free days (not the rest day, not past, not a day with other plans).
    if (pref.fill && +W.w.mi > 0) {
      const ranMi = runsIn(mon, addDays(today, -1) < mon ? mon : addDays(today, -1)).filter(r => r.date < today).reduce((a, r) => a + (+r.miles || 0), 0);
      const other = plansIn(mon, sun).filter(p => p.src !== 'season' && p.date >= today && ((p.kind || 'run') === 'run' || p.kind === 'race'));
      const otherMi = other.reduce((a, p) => a + (+p.planned_mi || 0), 0); const otherDays = new Set(other.map(p => dow(p.date)));
      const qMi = out.reduce((a, x) => a + (x.steps.length ? P().totals(x.steps, 'run', P_).mi : +x.tot || 0), 0);
      let rem = +W.w.mi - ranMi - otherMi - qMi;
      const free = []; for (let i = 0; i < 7; i++) { const d = addDays(mon, i); if (d >= today && !taken.has(i) && i !== pref.rest && !otherDays.has(i)) free.push(i); }
      let n = free.length; let per = n ? Math.floor(rem / n * 2) / 2 : 0;
      if (per < 3 && rem >= 3) { n = Math.min(free.length, Math.floor(rem / 3)); per = n ? Math.floor(rem / n * 2) / 2 : 0; }
      if (n && per >= 3) { per = Math.min(per, 12); const pick = n === free.length ? free : free.filter((_, i) => i % Math.ceil(free.length / n) === 0).slice(0, n); pick.forEach(i => out.push({ date: addDays(mon, i), kind: 'run', title: 'Easy run', steps: [{ reps: 1, dist: per, unit: 'mi', zone: 'E' }], parsed: true, src: 'easy', txt: 'Easy ' + per + ' mi' })); }
      else if (rem > 0.5) notes.push('About ' + Math.round(rem) + ' easy miles left with no free day to put them on.');
      if (ranMi > 0) notes.push(n1(ranMi) + ' mi already run this week counted toward the ' + W.w.mi + ' mi.');
      if (other.length) notes.push(other.length + ' workout' + (other.length > 1 ? 's' : '') + ' you planned yourself stay as they are and count toward the week.');
    }
    out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    return { rows: out, notes };
  }

  // ---------- view ----------
  function open() {
    const SP = S(); if (!SP || !window.Plan) return;
    const C = P().calRange(); const pref = loadPref();
    st = { span: C.view === 'week' ? 'week' : 'month', pref, weeks: [] };
    load(); draw(); P().showModal();
  }
  function load() {
    const SP = S(); st.weeks = weeksFor(SP, st.span).map(x => {
      const slots = {}; ['q1', 'q2', 'long'].forEach(k => { const hint = parseSession(x.w[k]).hint; slots[k] = hint != null ? hint : st.pref[k]; });
      return { ...x, slots };
    });
  }
  function daySel(val, on) { const s = h('select', { onchange: () => on(+s.value) }, DAYS.map((d, i) => h('option', { value: String(i), text: d }))); s.value = String(val); return s; }
  function draw() {
    const sh = P().sheet(); sh.replaceChildren(); sh.classList.add('lb-wide');
    const SP = S(), P_ = P().paces(), pref = st.pref; const C = P().calRange();
    const head = h('div', null, h('h3', { text: 'Add from your Season plan' }),
      h('p', { class: 'rf-note', text: 'Pick the day for each week\'s Q sessions and long run. Nothing is saved until you press Add. Re-adding a week replaces the workouts Season added there before; workouts you planned yourself are kept.' }));
    const seg = h('div', { class: 'si-seg', role: 'group', 'aria-label': 'How much to add' },
      ['week', 'month'].map(k => h('button', { type: 'button', 'aria-pressed': String(st.span === k), text: k === 'week' ? 'Week of ' + fmt(addDays(C.anchor, -dow(C.anchor))) : d3.utcFormat('%B %Y')(new Date(C.anchor.slice(0, 7) + '-15T00:00:00Z')), onclick: () => { st.span = k; load(); draw(); } })));
    const opts = h('div', { class: 'si-opts' },
      h('label', null, 'Rest day', (() => { const s = h('select', { onchange: () => { pref.rest = +s.value; draw(); } }, [h('option', { value: '-1', text: 'None' }), ...DAYS.map((d, i) => h('option', { value: String(i), text: d }))]); s.value = String(pref.rest); return s; })()),
      h('label', { class: 'si-chk' }, (() => { const c = h('input', { type: 'checkbox', onchange: () => { pref.fill = c.checked; draw(); } }); c.checked = pref.fill; return c; })(), 'Fill the other days with easy runs to the week\'s miles'),
      h('label', { class: 'si-chk' }, (() => { const c = h('input', { type: 'checkbox', onchange: () => { pref.wu = c.checked; draw(); } }); c.checked = pref.wu; return c; })(), 'Add 2 mi warm-up and cool-down to Q sessions that have none'));
    const all = []; let unparsed = 0;
    const cards = st.weeks.length ? st.weeks.map(W => {
      const b = buildWeek(W, pref, P_); b.rows.forEach(r => { all.push(r); if (r.kind === 'run' && !r.parsed) unparsed++; });
      const slotRow = k => W.w[k] ? h('div', { class: 'si-slot' }, h('b', { text: k === 'long' ? 'Long' : k.toUpperCase() }), h('span', { text: W.w[k].replace(/★/g, '').trim() }), daySel(W.slots[k], v => { W.slots[k] = v; if (st.weeks.length === 1 || true) pref[k] = v; draw(); })) : null;
      const byDay = DAYS.map((d, i) => { const date = addDays(W.mon, i); const rs = b.rows.filter(r => r.date === date); return h('div', { class: 'si-day' + (i === pref.rest ? ' rest' : '') }, h('i', { text: d }), rs.length ? rs.map(r => h('span', { class: 'si-w si-' + r.src + (r.kind === 'run' && !r.parsed ? ' raw' : ''), title: r.txt, text: r.kind === 'race' ? r.title : r.src === 'easy' ? r.steps[0].dist + ' E' : (r.steps.length ? n1(P().totals(r.steps, 'run', P_).mi) + ' mi ' : '') + (r.src === 'long' ? 'Long' : r.src.toUpperCase()) })) : h('span', { class: 'si-w none', text: i === pref.rest ? 'Rest' : '—' })); });
      const planned = b.rows.reduce((a, r) => a + (r.steps.length ? P().totals(r.steps, r.kind, P_).mi : +r.tot || 0), 0);
      return h('div', { class: 'si-week' }, h('div', { class: 'si-wh' }, h('b', { text: 'Week of ' + fmt(W.mon) }), h('span', { text: W.block.title + ' · plan ' + (W.w.mi_label || W.w.mi || '—') + ' mi · adding ' + n1(planned) + ' mi' })),
        slotRow('q1'), slotRow('q2'), slotRow('long'), h('div', { class: 'si-days' }, byDay), b.notes.length ? h('ul', { class: 'si-notes' }, b.notes.map(t => h('li', { text: t }))) : null);
    }) : [h('p', { class: 'rf-note', text: 'Your Season plan has no weeks in this ' + st.span + '. Move the calendar to a week or month inside the plan.' })];
    const coros = window.Coros && localStorage.getItem('griffin-coros') ? h('p', { class: 'rf-note', text: 'COROS is connected: runs with steps go to your watch calendar on their own. COROS does not let apps delete workouts, so if you re-add a week, remove the old copies in the COROS app.' }) : null;
    const add = h('button', { class: 'tb-btn primary', type: 'button', text: all.length ? 'Add ' + all.length + ' workout' + (all.length > 1 ? 's' : '') : 'Nothing to add', disabled: !all.length, onclick: () => save(all, add) });
    sh.append(...[head, seg, opts, h('div', { class: 'si-weeks' }, cards), unparsed ? h('p', { class: 'rf-note', text: unparsed + ' session' + (unparsed > 1 ? 's' : '') + ' (dashed) could not be read into steps; they are added by title, and you can open them to add steps.' }) : null, coros,
      h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn', type: 'button', text: 'Cancel', onclick: () => P().closeModal() }), add)].filter(Boolean));
  }
  async function save(rows, btn) {
    btn.disabled = true; btn.textContent = 'Adding…';
    const P_ = P().paces(); const mons = st.weeks.map(W => W.mon); const lo = mons[0], hi = addDays(mons[mons.length - 1], 6), today = P().todayISO();
    const old = plansIn(lo, hi).filter(p => p.src === 'season' && p.date >= today && !+p.lift_done && p.id);
    const existing = d => plansIn(d, d).filter(p => p.src !== 'season').length;
    const docs = rows.map((r, i) => { const d = P().rowFor({ date: r.date, kind: r.kind, title: r.title, notes: 'From Season: ' + (r.txt || r.title), steps: r.steps }, P_); if (!r.steps.length && r.tot) d.planned_mi = r.tot; d.order = existing(r.date) + i % 3; d.src = 'season'; d.season_src = r.src; return [P().newId() + i, d]; });
    const ok = await P().write(async (db, uid) => {
      if (typeof db.batch !== 'function') { for (const p of old) await db.doc(P().wPath(uid, p.id)).delete(); for (const [id, d] of docs) await db.doc(P().wPath(uid, id)).set(d); return; } // local mode
      const ops = [...old.map(p => b => b.delete(db.doc(P().wPath(uid, p.id)))), ...docs.map(([id, d]) => b => b.set(db.doc(P().wPath(uid, id)), d))];
      for (let i = 0; i < ops.length; i += 400) { const b = db.batch(); ops.slice(i, i + 400).forEach(f => f(b)); await b.commit(); }
    });
    if (!ok) { btn.disabled = false; btn.textContent = 'Try again'; RF.toast('That wasn\'t saved. Check your connection and try again.'); return; }
    if (old.length && P().forgetOnCoros) P().forgetOnCoros(old);
    try { localStorage.setItem(PREF_K, JSON.stringify(st.pref)); } catch (e) {}
    P().closeModal(); RF.toast(docs.length + ' workout' + (docs.length > 1 ? 's' : '') + ' added from Season' + (old.length ? ', ' + old.length + ' earlier Season workout' + (old.length > 1 ? 's' : '') + ' replaced' : '') + '.');
  }

  // ---------- button ----------
  function paint() { const b = $('cal-season-btn'); if (b) b.hidden = !S(); }
  const b = $('cal-season-btn'); if (b) b.addEventListener('click', open);
  window.addEventListener('griffin-season', paint);
  if (window.dash) dash.onData(paint);
  window.addEventListener('rf-tab', paint);
  window.GriffinSeasonImport = { parseSession, open };
})();
