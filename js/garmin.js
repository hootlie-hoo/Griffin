// Garmin Personal API: the user creates a key in Garmin Connect once; Griffin stores it in their account.
// Garmin's API refuses calls made directly from a web page (no CORS), so data calls go through a relay
// set in GriffinConfig.garmin.relay. Without a relay the key is saved and the card says sync isn't on yet.
(function () {
  const $ = id => document.getElementById(id);
  const CFG = (window.GriffinConfig && window.GriffinConfig.garmin) || {};
  const path = () => 'data/users/' + (GriffinStore.uid || 'local') + '/prefs_garmin';
  let saved = null;
  const msg = t => { const m = $('gm-msg'); if (m) m.textContent = t || ''; };
  async function load() { try { await GriffinStore.ready(); const d = await GriffinStore.db.doc(path()).get(); saved = d && d.exists ? d.data() : null; } catch (e) { console.error('garmin load', e); saved = null; } paint(); }
  async function save(key) {
    key = String(key || '').trim(); if (key.length < 16) { msg('That doesn\'t look like a full key. Copy it again from Garmin Connect.'); return; }
    const rec = { key, last4: key.slice(-4), saved_at: new Date().toISOString() };
    try { await GriffinStore.db.doc(path()).set(rec); saved = rec; $('gm-key').value = ''; msg(''); paint(); if (CFG.relay) test(); }
    catch (e) { console.error('garmin save', e); msg('Could not save the key: ' + (e.message || e)); }
  }
  async function remove() { try { await GriffinStore.db.doc(path()).delete(); } catch (e) {} saved = null; msg('Key removed from Griffin. You can also delete it in Garmin Connect.'); paint(); }
  async function token() {
    const r = await fetch(CFG.relay.replace(/\/$/, '') + '/token', { method: 'POST', headers: { Authorization: 'ApiKey ' + saved.key } });
    const t = (await r.text()).trim(); if (!r.ok) throw new Error('Garmin refused the key (' + r.status + '). It may have expired; create a new one.'); return t.replace(/^"|"$/g, '');
  }
  async function test() {
    if (!saved) return; if (!CFG.relay) { paint(); return; }
    msg('Checking with Garmin…');
    try { const t = await token(); const r = await fetch(CFG.relay.replace(/\/$/, '') + '/api/userprofile-service/userprofile/settings', { headers: { Authorization: 'Bearer ' + t } }); if (!r.ok) throw new Error('Garmin answered ' + r.status); msg('Garmin connected.'); }
    catch (e) { msg(e.message || String(e)); }
  }
  function paint() {
    const st = $('gm-st'), act = $('gm-act'), keyRow = document.querySelector('#int-garmin .int-key'), steps = document.querySelector('#int-garmin .int-steps'); if (!st) return; const soon = $('gm-soon'), setup = $('gm-setup'); if (soon) soon.hidden = !!CFG.relay; if (setup && CFG.relay) setup.open = true;
    const b = (t, fn, cls) => { const x = document.createElement('button'); x.type = 'button'; x.className = 'tb-btn' + (cls ? ' ' + cls : ''); x.textContent = t; x.onclick = fn; return x; };
    if (saved) {
      st.textContent = CFG.relay ? 'Key saved' : 'Key saved, sync not on yet'; st.className = 'int-st' + (CFG.relay ? ' ok' : ' warn');
      keyRow.hidden = true; steps.hidden = true;
      const info = document.createElement('span'); info.className = 'rf-note'; info.textContent = 'Key ending ' + saved.last4 + ', saved ' + new Date(saved.saved_at).toLocaleDateString() + '.';
      act.replaceChildren(info, ...(CFG.relay ? [b('Test connection', test)] : []), b('Replace key', () => { if (setup) setup.open = true; keyRow.hidden = false; steps.hidden = false; $('gm-key').focus(); }), b('Remove', remove));
      if (!CFG.relay && !$('gm-msg').textContent) msg('Your key is stored in your Griffin account. Garmin blocks apps that run in a web browser from calling it directly, so Griffin needs a small relay to sync Garmin data. Until that relay is switched on, nothing is pulled from Garmin.');
    } else { st.textContent = CFG.relay ? 'Not connected' : 'Coming later'; st.className = 'int-st'; keyRow.hidden = false; steps.hidden = false; act.replaceChildren(); }
  }
  const wire = () => { const s = $('gm-save'); if (!s || s.dataset.w) return; s.dataset.w = '1'; s.onclick = () => save($('gm-key').value); $('gm-key').addEventListener('keydown', e => { if (e.key === 'Enter') save($('gm-key').value); }); };
  wire(); load();
  window.addEventListener('rf-tab', () => { const p = $('integrations'); if (p && !p.hidden) paint(); });
  window.GriffinGarmin = { load, save, remove, test, saved: () => saved };
})();
