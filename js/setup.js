// Onboarding and settings: load data, profile, races, AI key, backup.
(function () {
  const { h, fmtD } = window.RF;
  const S = () => GriffinStore.settings();
  const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return 'UTC'; } };
  let worker = null, tab = 'data';
  const wk = () => worker || (worker = new Worker(GriffinStore.WORKER));
  async function run(msg, onProgress) {
    try { await GriffinStore.freshen(['runs', 'reps', 'daily', 'races', 'activities']); } catch (e) { throw new Error('Griffin could not reach your account. Check your connection and try again'); }
    return new Promise((res, rej) => { const w = wk(); w.onmessage = e => { const m = e.data; if (m.type === 'progress') onProgress && onProgress(m); else if (m.type === 'done') { syncUp().finally(() => { window.dispatchEvent(new Event('griffin-data')); res(m.result); }); } else if (m.type === 'error') rej(new Error(m.message)); }; w.postMessage(msg); });
  }
  const rebuild = () => run({ type: 'build', settings: S() });
  // Signed in: copy the freshly built datasets to the user's cloud space so every device sees them.
  async function syncUp() { if (!GriffinStore.cloud || !window.GriffinCloud) return; for (const k of ['runs', 'reps', 'daily', 'races', 'blocks', 'marathon_splits', 'activities', 'wellness']) { const v = await GriffinStore.idbGet('ds:' + k); if (Array.isArray(v)) { try { await window.GriffinCloud.putDs(GriffinStore.uid, k, v); } catch (e) { console.error(e); } } } }
  const toSec = v => { const p = String(v || '').trim().split(':').map(Number); if (p.some(isNaN) || !p.length) return null; return p.reduce((a, x) => a * 60 + x, 0); };
  const hmsS = s => { s = Math.round(+s || 0); const H = Math.floor(s / 3600), M = Math.floor(s % 3600 / 60), X = s % 60; return (H ? H + ':' + String(M).padStart(2, '0') : M) + ':' + String(X).padStart(2, '0'); };

  // ---------- modal shell ----------
  const modal = h('div', { class: 'gf-modal', id: 'gf-modal', hidden: true, onclick: e => { if (e.target === modal) close(); } });
  const sheet = h('div', { class: 'gf-sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Settings' });
  modal.appendChild(sheet); document.body.appendChild(modal);
  // Settings: a short grouped list; each line opens its own page with a way back. open(page) goes straight to one.
  const PAGE = { profile: ['Profile', () => profilePane()], races: ['Races', () => racesPane()], connections: ['Connections', () => connectionsPane()], data: ['Import and export', () => importPane()], backup: ['Backup', () => backupPane()], ai: ['Coach and AI', () => aiPane()], remove: ['Delete my data', () => deletePane()] };
  const signedIn = () => !!(GriffinStore.cloud && window.GriffinCloud);
  const races = () => (Array.isArray(S().races) ? S().races : (dash.data('races').data || [])).length;
  const day = d => new Date(d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  function homePane() {
    const AI = window.GriffinAI && GriffinAI.ready(), L = window.GriffinLocalAI, last = window.GriffinBackup && GriffinBackup.last();
    const li = (t, sub, go, cls) => h('button', { type: 'button', class: 'gl-i' + (cls ? ' ' + cls : ''), onclick: typeof go === 'string' ? () => { tab = go; render(); } : go }, h('span', null, h('b', { text: t }), sub ? h('small', { text: sub }) : null), h('i', { 'aria-hidden': 'true', text: '\u203a' }));
    const group = (t, ...k) => h('section', { class: 'gl-g' }, h('h3', { text: t }), h('div', { class: 'gl' }, k));
    return h('div', { class: 'gl-all' },
      group('Training', li('Profile', 'Heart rate, bodyweight, notes', 'profile'), li('Races', races() ? races() + ' on file' : 'None yet; one sets your paces', 'races')),
      group('Data', li('Connections', window.GriffinCoros && GriffinCoros.connected() ? 'COROS connected' : 'COROS not connected', 'connections'), li('Import and export', 'Watch files, lift history, CSV', 'data'), li('Backup', last ? 'Last: ' + day(last) : 'No backup yet', 'backup')),
      group('Coach', li('Coach and AI', L && L.prefs().on ? 'On-device model' : AI ? 'Your own AI key' : 'Built-in answers', 'ai')),
      signedIn() ? group('Account', li('Sign out', 'Your data stays in your account', () => GriffinCloud.signOut()), li('Delete my account', 'Removes everything Griffin stores', 'remove', 'bad')) : group('This browser', li('Delete all data', 'Removes everything kept in this browser', 'remove', 'bad')));
  }
  let from = null;
  function open(t) { tab = t === 'lifts' ? 'data' : PAGE[t] ? t : 'home'; if (modal.hidden) from = document.activeElement; modal.hidden = false; render(); }
  function close() { modal.hidden = true; if (from && from.isConnected) from.focus({ preventScroll: true }); from = null; }
  const stops = () => [...sheet.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex="0"]')].filter(x => !x.disabled && x.offsetParent);
  document.addEventListener('keydown', e => {
    if (modal.hidden || document.querySelector('.cal-modal:not([hidden])')) return;
    if (e.key === 'Escape') { if (tab === 'home') close(); else { tab = 'home'; render(); } return; }
    if (e.key !== 'Tab') return; const f = stops(), i = f.indexOf(document.activeElement); if (!f.length) return;
    if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
  });
  function render() {
    shelve(); const p = PAGE[tab];
    const back = p ? h('button', { class: 'tb-btn gl-back', type: 'button', 'aria-label': 'Back to Settings', text: '\u2039', onclick: () => { tab = 'home'; render(); } }) : null;
    const title = h('h2', { tabindex: '-1', text: p ? p[0] : 'Settings' });
    sheet.replaceChildren(h('div', { class: 'gf-head' }, back, title, h('button', { class: 'tb-btn', type: 'button', text: 'Close', onclick: close })), p ? p[1]() : homePane());
    modal.scrollTop = 0; if (!modal.hidden) title.focus({ preventScroll: true });
  }
  // The COROS and Garmin cards are kept up to date by coros.js, so they are moved in and out rather than drawn twice.
  const cards = () => ['int-coros', 'int-garmin'].map(id => document.getElementById(id)).filter(Boolean);
  function shelve() { const home = document.getElementById('integrations'); if (home) cards().forEach(c => home.appendChild(c)); }
  const connectionsPane = () => h('div', { class: 'gf-pane' }, ...cards());
  const importPane = () => h('div', { class: 'gf-pane' }, h('h3', { class: 'gf-h3', text: 'Watch files' }), dataPane(), liftsPane());
  const field = (label, input, hint) => h('label', { class: 'gf-f' }, h('span', { text: label }), input, hint ? h('small', { text: hint }) : null);
  const note = (t, cls) => h('p', { class: 'rf-note' + (cls ? ' ' + cls : ''), text: t });

  // Where data is kept, said as it is: signed in, it is saved to the account.
  const KEPT = () => window.GriffinCloud && GriffinCloud.enabled() && !(GriffinCloud.localMode && GriffinCloud.localMode()) ? 'What you add is saved to your private Griffin account.' : 'What you add stays in this browser on this device.';

  // ---------- data ----------
  // Read watch files; true when they went in. say(text) and bar(0 to 1) show progress.
  async function importFiles(files, say, bar) {
    files = [...files].filter(f => /\.(zip|fit)$/i.test(f.name)); if (!files.length) { say('Choose a .zip or .fit files.'); return false; }
    say('Reading files\u2026');
    try {
      const r = await run({ type: 'import', files, tz: tz(), settings: S() }, m => { bar(m.done / Math.max(1, m.total)); say(m.phase === 'build' ? 'Classifying runs and building your history\u2026' : 'Parsed ' + m.done + ' of ' + m.total + ' files'); });
      say('Done. ' + r.added + ' new activities (' + r.activities + ' total, ' + r.runs + ' runs' + (r.from ? ', ' + fmtD(r.from) + ' to ' + fmtD(r.to) : '') + ').' + (r.skipped ? ' ' + r.skipped + ' files could not be read.' : '') + (S().races && S().races.length ? '' : ' Next, add a recent race so paces and run types are calibrated to you.'));
      GriffinStore.saveSettings({ last_import: new Date().toISOString() }); return true;
    } catch (e) { say('Import failed: ' + e.message); return false; }
  }
  function dataPane() {
    const status = h('p', { class: 'rf-note', id: 'gf-status' });
    const bar = h('div', { class: 'gf-bar' }, h('i'));
    const inp = h('input', { type: 'file', accept: '.zip,.fit', multiple: true, hidden: true });
    const drop = h('div', { class: 'gf-drop', tabindex: '0', onclick: () => inp.click(), onkeydown: e => { if (e.key === 'Enter') inp.click(); } },
      h('b', { text: 'Drop your watch export here' }), h('span', { text: 'A COROS export .zip, a Garmin export, or any .fit files. Click to choose.' }));
    const go = async files => { drop.classList.add('busy'); await importFiles(files, t => { status.textContent = t; }, f => { bar.firstChild.style.width = Math.round(f * 100) + '%'; }); drop.classList.remove('busy'); };
    inp.addEventListener('change', () => go(inp.files));
    drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); go(e.dataTransfer.files); });
    const A = dash.data('activities'); const n = (A.data || []).length;
    return h('div', { class: 'gf-pane' },
      note(n ? 'Loaded: ' + n + ' activities' + (S().last_import ? ', last import ' + fmtD(S().last_import.slice(0, 10)) : '') + '. Import a newer export any time; duplicates are skipped.' : 'Nothing loaded yet. ' + KEPT()),
      drop, inp, bar, status,
      h('details', { class: 'gf-help' }, h('summary', { text: 'How to get your export' }),
        h('p', { text: 'COROS: in the COROS app or Training Hub, request a bulk export of your activity data (Settings > Account / Privacy, "Export data"). You get an email with a .zip of .fit files.' }),
        h('p', { text: 'Garmin: request your data export at Garmin Account Data Management. Inside the archive, the activity .fit files can be dropped here (zip and all).' }),
        h('p', { text: 'Anything else that exports .fit files works too.' })));
  }

  // ---------- profile ----------
  function profilePane() {
    const s = S();
    const name = h('input', { type: 'text', value: s.name || '', placeholder: 'Your first name' });
    const rest = h('input', { type: 'number', min: '30', max: '100', value: s.rest_hr || '', placeholder: '50' });
    const max = h('input', { type: 'number', min: '140', max: '230', value: s.max_hr || '', placeholder: 'from your data' });
    const vd = h('input', { type: 'number', min: '25', max: '85', step: '0.1', value: s.vdot || '', placeholder: '45' });
    const bw = h('input', { type: 'number', min: '60', max: '500', step: '0.5', inputmode: 'decimal', value: s.bw_lb || '', placeholder: 'lb' });
    const cn = h('textarea', { rows: 4, placeholder: 'e.g. Building to a half on 20 Mar, about 40 mi/wk, Wed and Sat quality, Mon / Fri lift.' }); cn.value = s.coach_notes || '';
    const ln = h('textarea', { rows: 3, placeholder: 'e.g. 6-8 reps then add load, 3 working sets.' }); ln.value = s.lift_notes || '';
    const msg = note('');
    return h('div', { class: 'gf-pane' },
      h('div', { class: 'gf-grid' }, field('Name', name), field('Resting HR', rest, 'Used for the load model'), field('Max HR', max, 'Blank = estimated from your data'), field('Fallback VDOT', vd, 'Only used before Griffin has any races or runs; after that VDOT comes from your races and workouts'), field('Bodyweight (lb)', bw, 'Only used when there is no weight from COROS or your food log')),
      field('Notes for the coach', cn, 'Goals, schedule, rules. The planner and coach read this.'), field('Lifting notes', ln),
      h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Save', onclick: async () => { GriffinStore.saveSettings({ name: name.value.trim(), rest_hr: +rest.value || null, max_hr: +max.value || null, vdot: +vd.value || null, bw_lb: +bw.value || null, coach_notes: cn.value.trim(), lift_notes: ln.value.trim() }); msg.textContent = 'Saved. Rebuilding…'; try { await rebuild(); msg.textContent = 'Saved.'; } catch (e) { msg.textContent = 'Saved, but the rebuild stopped: ' + (e.message || e) + '.'; } } })), msg);
  }

  // ---------- races ----------
  const PRESET = [['5K', 3.107], ['10K', 6.214], ['10 mi', 10], ['Half', 13.109], ['Marathon', 26.219]];
  // Your races list: Settings once saved, else the races dataset (races carried over from the original hub live there).
  const base = () => Array.isArray(S().races) ? S().races : (((window.dash && dash.data('races')) || {}).data || []).map(r => ({ date: r.date, race: r.race, distance_mi: +r.distance_mi, time_s: +r.time_s, fitness_marker: +r.fitness_marker ? 1 : 0, goal: +r.goal ? 1 : 0 }));
  async function addRace(r) { GriffinStore.saveSettings({ races: [...base(), r] }); await rebuild(); }
  function racesPane() {
    const list = base().slice().sort((a, b) => a.date < b.date ? 1 : -1);
    const date = h('input', { type: 'date' }), nm = h('input', { type: 'text', placeholder: 'Brooklyn Half 26' });
    const dist = h('input', { type: 'number', step: '0.001', min: '0.5', placeholder: '13.109' });
    const pre = h('select', { onchange: () => { if (pre.value) dist.value = pre.value; } }, h('option', { value: '', text: 'Distance…' }), ...PRESET.map(([l, v]) => h('option', { value: String(v), text: l })));
    const time = h('input', { type: 'text', placeholder: '1:27:13' });
    const fm = h('input', { type: 'checkbox', checked: true }), goal = h('input', { type: 'checkbox' });
    const msg = note('');
    const save = async races => { GriffinStore.saveSettings({ races }); msg.textContent = 'Rebuilding…'; try { await rebuild(); render(); } catch (e) { msg.textContent = 'Races saved, but the rebuild stopped: ' + (e.message || e) + '.'; } };
    return h('div', { class: 'gf-pane' },
      note('Races calibrate everything: paces, run types (easy, threshold, intervals) and VDOT over time. Tick "all-out" for real efforts; goal races get a build-block breakdown.'),
      h('div', { class: 'gf-grid' }, field('Date', date), field('Name', nm), field('Distance (mi)', h('div', { class: 'gf-row' }, pre, dist)), field('Time', time, 'h:mm:ss or mm:ss')),
      h('div', { class: 'gf-row' }, h('label', { class: 'gf-chk' }, fm, ' All-out effort'), h('label', { class: 'gf-chk' }, goal, ' Goal race (show build block)'),
        h('button', { class: 'tb-btn primary', type: 'button', text: 'Add race', onclick: () => { const t = toSec(time.value); if (!date.value || !(+dist.value > 0) || !t) { msg.textContent = 'Date, distance and time are required.'; return; } save([...base(), { date: date.value, race: nm.value.trim() || 'Race', distance_mi: +dist.value, time_s: t, fitness_marker: fm.checked ? 1 : 0, goal: goal.checked ? 1 : 0 }]); } })),
      msg,
      list.length ? h('div', { class: 'rf-tbl-wrap short' }, h('table', null, h('thead', null, h('tr', null, ...['Date', 'Race', 'Mi', 'Time', 'All-out', 'Goal', ''].map(t => h('th', { text: t })))),
        h('tbody', null, ...list.map(r => h('tr', null, h('td', { text: r.date }), h('td', { text: r.race }), h('td', { text: String(r.distance_mi) }), h('td', { text: hmsS(r.time_s) }), h('td', { text: +r.fitness_marker ? 'Yes' : '' }), h('td', { text: +r.goal ? 'Yes' : '' }),
          h('td', null, h('button', { class: 'tb-btn', type: 'button', text: 'Remove', onclick: () => save(base().filter(x => !(x.date === r.date && x.race === r.race))) }))))))) : note('No races yet.'));
  }

  // ---------- lifting log ----------
  function liftsPane() {
    const msg = note('');
    const pick = (key, need) => { const i = h('input', { type: 'file', accept: '.csv', hidden: true }); i.addEventListener('change', async () => { const f = i.files[0]; if (!f) return; const rows = d3.csvParse(await f.text()); const miss = need.filter(c => !rows.columns.includes(c)); if (miss.length) { msg.textContent = 'Missing columns: ' + miss.join(', '); return; } await GriffinStore.set('ds:' + key, rows.map(r => ({ ...r }))); window.dispatchEvent(new Event('griffin-data')); msg.textContent = 'Loaded ' + rows.length + ' rows.'; }); return i; };
    const li = pick('lifts', ['date', 'lift', 'series', 'total']), lg = pick('lift_legs', ['date', 'legs_trained']);
    const tmpl = (name, text) => h('button', { class: 'tb-btn', type: 'button', text: 'Template: ' + name, onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'text/csv' })), download: name }); a.click(); } });
    const LI = window.GriffinLiftImport;
    const how = [['Hevy', 'Profile > Settings > Export & Import Data > Export Data > Export Workouts'], ['Strong', 'Settings > Export Strong Data'], ['FitNotes', 'its CSV spreadsheet export'], ['JEFIT', 'jefit.com > Settings > Data Controls > Export Data'], ['StrongLifts', 'its CSV export'], ['Boostcamp and other apps', 'no built-in export, so use any CSV with date, exercise, weight and reps columns (the template below shows the layout)'], ['Your own notes', 'a .txt file in the Lift > Log format, dates on their own lines']];
    return h('div', { class: 'gf-pane' },
      h('h3', { class: 'gf-h3', text: 'Import history from another app' }),
      note('Bring in past workouts from your old tracker. Griffin reads the export, matches each exercise name to its library, and shows you every match before anything is saved. Importing the same file again updates those workouts instead of adding copies.'),
      h('ul', { class: 'li-apps' }, ...how.map(([a, t]) => h('li', null, h('b', { text: a + ': ' }), t))),
      h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Choose export file', onclick: () => { if (!LI || !LI.choose) return; close(); LI.choose(); } }),
        h('button', { class: 'tb-btn', type: 'button', text: 'Template: lift-history.csv', onclick: () => { const a = h('a', { href: URL.createObjectURL(new Blob([LI ? LI.TEMPLATE : ''], { type: 'text/csv' })), download: 'lift-history.csv' }); a.click(); } })),
      h('h3', { class: 'gf-h3', text: 'Older lifting-log CSV' }),
      note('Strength sessions from your watch show up automatically. To track sets and progression, load a lifting log as CSV: one row per lift per session, with total reps across your working sets.'),
      h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Load lifts CSV', onclick: () => li.click() }), h('button', { class: 'tb-btn', type: 'button', text: 'Load leg-work CSV', onclick: () => lg.click() }), li, lg),
      h('div', { class: 'cal-acts' }, tmpl('lifts.csv', 'date,lift,series,total,weighted,detail,form_note\n2026-11-03,Pull-ups,Bodyweight,30,,"10,10,10",\n2026-11-03,Overhead press (SA),35lb,24,24,"8,8,8",\n'), tmpl('lift_legs.csv', 'date,legs_trained,leg_detail\n2026-11-03,1,"goblet squat 53, swings 72"\n')),
      h('h3', { class: 'gf-h3', text: 'Export your lifting log' }),
      note('Downloads your log in the same two-file format as above: every row you loaded, unchanged, then each session logged in Griffin since, written the same way (working sets only, warm-ups left out).'),
      h('div', { class: 'cal-acts' },
        h('button', { class: 'tb-btn primary', type: 'button', text: 'Export lifts CSV', onclick: async () => { const X = window.GriffinLiftExport; if (!X) return; const R = await X.exportLifts(); msg.textContent = R.lifts.length + ' rows exported (' + R.added + ' from sessions logged in Griffin).'; } }),
        h('button', { class: 'tb-btn', type: 'button', text: 'Export leg-work CSV', onclick: async () => { const X = window.GriffinLiftExport; if (!X) return; const R = await X.exportLegs(); msg.textContent = R.legs.length + ' leg-work rows exported (' + R.addedLegs + ' from sessions logged in Griffin).'; } })),
      msg);
  }

  // ---------- AI ----------
  function aiPane() {
    const c = S().ai || {}; const P = GriffinAI.providers;
    const prov = h('select', null, h('option', { value: '', text: 'Choose a provider…' }), ...Object.entries(P).map(([k, p]) => h('option', { value: k, text: p.label, selected: k === c.provider })));
    const key = h('input', { type: 'password', value: c.key || '', placeholder: 'Paste your API key', autocomplete: 'off' });
    const m = c.models || {};
    const mq = h('input', { type: 'text', value: m.quick || '' }), md = h('input', { type: 'text', value: m.default || '' }), mc = h('input', { type: 'text', value: m.complex || '' });
    const ph = () => { const d = (P[prov.value] || {}).models || {}; mq.placeholder = d.quick || 'model id'; md.placeholder = d.default || 'model id'; mc.placeholder = d.complex || 'model id'; };
    prov.addEventListener('change', ph); ph();
    const msg = note('');
    return h('div', { class: 'gf-pane' }, localPane(),
      h('h4', { text: 'Your own AI key (optional)' }),
      note('The week planner and coach run on your own AI account. Your key is stored only in this browser and sent only to the provider you pick. Usage is billed to you by that provider.'),
      h('div', { class: 'gf-grid' }, field('Provider', prov), field('API key', key)),
      h('div', { class: 'gf-grid' }, field('Planner model (fast)', mq), field('Default model', md), field('Coach model (strongest)', mc)),
      note('Leave a model blank to use the default shown (Anthropic only). For OpenAI, Google and OpenRouter, enter model ids from the provider\'s docs; OpenRouter ids look like "anthropic/claude-sonnet-5-5".'),
      h('div', { class: 'cal-acts' },
        h('button', { class: 'tb-btn', type: 'button', text: 'Test', onclick: async () => { save(); msg.textContent = 'Testing…'; try { const r = await GriffinAI.sample('Reply with the single word: ready', { modelTier: 'quick' }); msg.textContent = 'Provider replied: ' + (r.text || '').slice(0, 80); } catch (e) { msg.textContent = 'Failed: ' + (e.message || e.code || e); } } }),
        h('button', { class: 'tb-btn danger', type: 'button', text: 'Remove key', onclick: () => { GriffinStore.saveSettings({ ai: {} }); render(); } }),
        h('button', { class: 'tb-btn primary', type: 'button', text: 'Save', onclick: () => { save(); msg.textContent = 'Saved.'; } })), msg);
    function save() { GriffinStore.saveSettings({ ai: { provider: prov.value, key: key.value.trim(), models: { quick: mq.value.trim(), default: md.value.trim(), complex: mc.value.trim() } } }); }
  }

  // On-device AI (js/localai.js): a free open-weight model in this browser. Settings are per device (localStorage), not synced.
  function localPane() {
    const A = window.GriffinLocalAI; if (!A) return null;
    const p = A.prefs(); const msg = note(''); const stat = note('Checking this device…');
    const on = h('input', { type: 'checkbox', checked: !!p.on });
    const run = h('select', null, h('option', { value: 'processor', text: 'Processor (works on any computer)', selected: !A.onCard() }), h('option', { value: 'card', text: 'Graphics card (faster, not reliable on every computer)', selected: A.onCard() }));
    const sel = h('select'), fill = () => sel.replaceChildren(...A.models().map(m => h('option', { value: m.key, text: m.label + ', ' + m.size, selected: m.key === A.model().key }))); fill();
    const dl = h('button', { class: 'tb-btn primary', type: 'button', text: 'Download model' });
    const rm = h('button', { class: 'tb-btn danger', type: 'button', text: 'Remove from this device' });
    const refresh = async () => {
      const s = await A.support(); dl.disabled = on.disabled = !s.ok; if (!s.ok) { stat.textContent = s.why; return; }
      const has = A.loaded() || await A.cached(); stat.textContent = has ? A.model().label.replace(/ \(.*/, '') + ' is on this device' + (A.loaded() ? ' and loaded.' : '. It loads the first time you ask the Coach.') : 'Not downloaded yet: ' + A.model().size + ', once per device.' + (A.onCard() ? ' Needs about ' + A.model().vram + ' GB of graphics memory.' : '');
      dl.hidden = has; rm.hidden = !has;
      if (A.crashed()) stat.textContent += ' The last try ran out of memory and the page reloaded, so "Use in the Coach" was turned off.' + (A.PHONE ? ' Close other apps and tabs, then try again.' : ' Try the smaller model.');
    };
    on.addEventListener('change', () => { A.setPrefs({ on: on.checked }); msg.textContent = on.checked ? 'The Coach will send open questions to the on-device model.' : 'The Coach is back to its built-in answers' + (window.GriffinAI && GriffinAI.ready() ? ' and your key.' : '.'); });
    sel.addEventListener('change', () => { A.setPrefs({ model: sel.value }); msg.textContent = ''; refresh(); });
    run.addEventListener('change', () => { A.setPrefs({ run: run.value }); msg.textContent = ''; fill(); refresh(); });
    dl.addEventListener('click', async () => {
      dl.disabled = true; sel.disabled = true;
      try { await A.load(r => { msg.textContent = 'Downloading: ' + Math.round((r.progress || 0) * 100) + '%. Keep this tab open.'; }); A.setPrefs({ on: true }); on.checked = true; msg.textContent = 'Done. Open the Coach and ask anything about your training.'; }
      catch (e) { msg.textContent = 'Download failed: ' + (e.message || e); }
      dl.disabled = false; sel.disabled = false; refresh();
    });
    rm.addEventListener('click', async () => { rm.disabled = true; try { await A.remove(); msg.textContent = 'Removed. Storage is freed.'; } catch (e) { msg.textContent = 'Could not remove: ' + (e.message || e); } rm.disabled = false; refresh(); });
    refresh();
    return h('div', null,
      h('h4', { text: 'On-device AI (free, no key)' }),
      note('A small open model (Qwen3, Apache-2.0) runs in this browser. Your data stays on this device and nothing is billed. It downloads once, from GitHub. Answers are basic next to large cloud models. On a phone it needs a recent browser and is slow.'),
      h('div', { class: 'gf-grid' }, A.canPick ? field('Run on', run) : null, field('Model', sel), h('label', { class: 'gf-f' }, h('span', { text: 'Use in the Coach' }), on)),
      stat, h('div', { class: 'cal-acts' }, dl, rm), msg);
  }

  // ---------- backup ----------
  function backupPane() {
    const msg = note('');
    const inp = h('input', { type: 'file', accept: '.json', hidden: true });
    inp.addEventListener('change', async () => { try { const j = JSON.parse(await inp.files[0].text()); if (j.settings && typeof j.settings === 'object') { const st = { ...j.settings }; delete st.ai; GriffinStore.saveSettings(st); } msg.textContent = 'Restoring…'; if (j.plan && window.RFLiftPlan && window.RFLiftPlan._) { const I = window.RFLiftPlan._; const inFile = Object.entries(j.plan).filter(([k, v]) => v && v.kind === 'lift' && +v.lift_done); const ids = new Set(inFile.map(([k]) => k.split('/').pop())); const dates = new Set(inFile.map(([, v]) => v.date)); const P = dash.data('plan'); const dup = ((P && P.data) || []).filter(p => p.kind === 'lift' && +p.lift_done && dates.has(p.date) && !ids.has(p.id)); for (const p of dup) await I.write((db, uid) => db.doc(I.wPath(uid, p.id)).delete()); } if (j.plan) await GriffinStore.importPlan(j.plan); const got = []; for (const k of ['runs', 'reps', 'daily', 'races', 'blocks', 'marathon_splits', 'activities', 'lifts', 'lift_legs', 'wellness']) if (Array.isArray(j[k]) && j[k].length) { await GriffinStore.set('ds:' + k, j[k]); got.push(k); } if (got.includes('runs')) window.dispatchEvent(new Event('griffin-data')); else { try { await rebuild(); } catch (e) { console.warn('rebuild skipped', e); } } msg.textContent = 'Restored ' + Object.keys(j.plan || {}).length + ' plan items' + (got.length ? ' and ' + got.join(', ') : '') + '.' + (got.includes('runs') ? '' : ' Run history isn\'t in this file; import your watch export to add it.'); } catch (e) { console.error('restore', e); msg.textContent = e instanceof SyntaxError ? 'Could not read that file.' : 'Restore stopped partway: ' + (e.message || e) + '. Try again; items already restored are kept.'; } });
    return h('div', { class: 'gf-pane' },
      note('Backups hold everything: plan, templates, favorites, profile, Season plan, lifting log and run history. Nutrition logs are not included yet. Your API key is never included.'),
      h('div', { class: 'cal-acts' },
        h('button', { class: 'tb-btn primary', type: 'button', text: 'Download backup', onclick: async () => { const out = await window.GriffinBackup.payload(); const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })), download: 'griffin-backup-' + new Date().toISOString().slice(0, 10) + '.json' }); a.click(); } }),
        h('button', { class: 'tb-btn', type: 'button', text: 'Restore backup', onclick: () => inp.click() }), inp),
      window.GriffinBackup ? window.GriffinBackup.section() : null, msg);
  }
  function deletePane() {
    const msg = note('');
    return h('div', { class: 'gf-pane' },
      GriffinStore.cloud && window.GriffinCloud ? h('div', { class: 'cal-acts' },
        note('Delete my account removes everything Griffin stores for you: plan, logs, run history, settings and connections, then your Griffin sign-in. It cannot be undone. Download a backup first if you want a copy. Google asks you to sign in once more to confirm.'),
        h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete my account and data', onclick: async e => { const b = e.target; if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Click again to delete your account for good'; return; } b.disabled = true; msg.textContent = 'Deleting…'; try { await GriffinCloud.deleteAccount(); } catch (err) { console.error('delete account', err); b.disabled = false; b.dataset.armed = ''; b.textContent = 'Delete my account and data'; msg.textContent = 'Not deleted: ' + (err.message || err); } } }))
      : h('div', { class: 'cal-acts left' }, note('Removes your plan, logs, run history and settings from this browser. It cannot be undone. Download a backup first if you want a copy.'), h('button', { class: 'tb-btn danger', type: 'button', text: 'Delete all data in this browser', onclick: async e => { if (e.target.dataset.armed !== '1') { e.target.dataset.armed = '1'; e.target.textContent = 'Click again to delete everything'; return; } await GriffinStore.clear(); localStorage.removeItem('griffin-db'); localStorage.removeItem('griffin-settings'); location.reload(); } })), msg);
  }

  // ---------- header button + empty state ----------
  const btn = h('button', { class: 'tb-btn gf-gear', type: 'button', text: 'Settings', onclick: () => open() });
  const top = document.getElementById('hx-actions') || document.querySelector('.hx'); if (top) top.appendChild(btn);
  window.GriffinSetup = { open, rebuild, importFiles, addRace, PRESET, toSec, KEPT };
})();
