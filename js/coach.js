// Coach panel: chat UI over GriffinBrain (rules engine in the browser; no AI service or key).
(function () {
  const $ = id => document.getElementById(id);
  // Phones: tuck the Coach button away while scrolling down so it doesn't cover buttons; it returns on scroll up or at the bottom.
  (() => { let y0 = scrollY; addEventListener('scroll', () => { const f = document.getElementById('co-fab'); if (!f) return; const y = scrollY, end = y + innerHeight >= document.documentElement.scrollHeight - 80; f.classList.toggle('co-fab-hide', innerWidth <= 640 && y > 160 && y > y0 && !end); y0 = y; }, { passive: true }); })();
  const fab = $('co-fab'), panel = $('co'), log = $('co-log'), form = $('co-form'), ta = $('co-in');
  if (!fab || !panel) return;
  const KEY = 'griffin-coach-v3';
  let hist = []; try { hist = JSON.parse(localStorage.getItem(KEY) || '[]').slice(-40); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(hist.slice(-40))); } catch (e) {} };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const scroll = () => { log.scrollTop = log.scrollHeight; };
  function bubble(role, part, live) {
    const b = el('div', 'co-m ' + role); if (part.text) b.append(el('div', 'co-t', part.text));
    if (part.rows && part.rows.length) { const ul = el('ul', 'co-rows'); part.rows.forEach(r => ul.append(el('li', '', r))); b.append(ul); }
    if (live && part.actions && part.actions.length) {
      const acts = el('div', 'co-acts');
      part.actions.forEach(a => { const btn = el('button', 'tb-btn' + (a.primary ? ' primary' : ''), a.label); btn.type = 'button';
        btn.onclick = async () => { if (a.go) { window.RF && window.RF.show(a.go); return; } btn.disabled = true; try { const r = await a.fn(); acts.querySelectorAll('button').forEach(x => { x.disabled = true; }); if (r) { const note = el('div', 'co-note', r); b.append(note); hist.push({ role: 'a', text: r }); save(); scroll(); } else btn.disabled = false; } catch (e) { btn.disabled = false; b.append(el('div', 'co-note', 'That didn\'t work: ' + (e.message || e))); } };
        acts.append(btn); });
      b.append(acts);
    }
    log.append(b); scroll(); return b;
  }
  function redraw() {
    log.replaceChildren();
    if (!hist.length) { bubble('s', { text: 'Ask me anything about your training, or tell me what to do. Try "What should I push?", "Am I ready today?", "Wednesday 3x2 mi T, 9 mi total", or "Log strength workout" and paste your notes.' }); return; }
    hist.forEach(m => bubble(m.role === 'u' ? 'u' : 'a', m));
  }
  async function send(text) {
    text = String(text || '').trim(); if (!text) return;
    if (!hist.length) log.replaceChildren();
    hist.push({ role: 'u', text }); bubble('u', { text }); save();
    const wait = bubble('a', { text: '…' });
    const prior = hist.slice(0, -1);
    const parts = await window.GriffinBrain.ask(text, { ai: aiMode() }); wait.remove();
    for (const p of parts) {
      if (p.ai) { await aiAnswer(p.text, prior); continue; }
      bubble('a', p, true); hist.push({ role: 'a', text: p.text || '', rows: p.rows || [] });
    }
    save();
  }

  // ---------- AI answers: on-device model (free, no key) first, else the user's own key ----------
  const L = () => window.GriffinLocalAI;
  const aiMode = () => (L() && L().on()) ? 'local' : (window.GriffinAI && GriffinAI.ready()) ? 'key' : null;
  async function aiAnswer(q, prior) {
    const mode = aiMode(); const b = el('div', 'co-m a'); const t = el('div', 'co-t', 'Thinking…'); b.append(t); log.append(b); scroll();
    const fin = (text, keep) => { t.textContent = text; if (keep !== false) hist.push({ role: 'a', text }); save(); scroll(); };
    try {
      if (mode === 'local') {
        const A = L();
        const run = async () => {
          const text = await A.chat(A.messages(q, prior), { onProgress: p => { t.textContent = 'Loading the on-device model: ' + Math.round((p.progress || 0) * 100) + '%. The first time downloads it; after that it loads from this device.'; scroll(); }, onText: x => { t.textContent = x || '…'; scroll(); } });
          fin(text || 'No answer came back. Try asking again in different words.');
        };
        if (!A.loaded() && !(await A.cached())) {
          t.textContent = 'On-device AI is on, but the model is not on this device yet. It downloads once (' + A.model().size + ') and then works offline.';
          const acts = el('div', 'co-acts'); const go = el('button', 'tb-btn primary', 'Download and answer'); go.type = 'button';
          go.onclick = async () => { acts.remove(); try { await run(); } catch (e) { console.error('coach ai', e); fin('The on-device model could not load: ' + (e.message || e)); } };
          acts.append(go); b.append(acts); scroll(); return;
        }
        await run();
      } else if (mode === 'key') {
        const msgs = L() ? L().messages(q, prior) : [{ role: 'user', content: q }];
        const sys = msgs[0].role === 'system' ? msgs.shift().content : '';
        const r = await GriffinAI.sample(sys ? [{ role: 'user', content: sys + '\n\n# Question\n' + msgs.map(m => (m.role === 'user' ? 'Athlete: ' : 'Coach: ') + m.content).join('\n') }] : msgs, { modelTier: 'default' });
        fin(String(r.text || '').trim() || 'No answer came back.');
      } else fin(L() && L().crashed() ? 'The on-device model ran out of memory on this device last time and the page reloaded, so I turned it off. Phones have little memory for it; try it on a computer.' : 'Turn on the free on-device AI in Settings > AI coach to ask open questions.');
    } catch (e) { console.error('coach ai', e); fin('The AI model could not answer: ' + (e.message || e.code || e)); }
  }
  const open = () => { panel.hidden = false; fab.hidden = true; redraw(); ta.focus(); };
  fab.addEventListener('click', open);
  $('co-x').addEventListener('click', () => { panel.hidden = true; fab.hidden = false; });
  $('co-clear').addEventListener('click', () => { hist = []; save(); if (window.GriffinBrain) window.GriffinBrain.state.await = null; redraw(); });
  document.querySelectorAll('[data-co]').forEach(b => b.addEventListener('click', () => send(b.dataset.co)));
  document.querySelectorAll('[data-go-co]').forEach(b => b.addEventListener('click', () => send(b.dataset.goCo)));
  form.addEventListener('submit', e => { e.preventDefault(); const t = ta.value; ta.value = ''; send(t); });
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !/\n/.test(ta.value)) { e.preventDefault(); form.requestSubmit(); } });
  window.GriffinCoach = { open, send };
})();
