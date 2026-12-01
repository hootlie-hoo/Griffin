// Bring-your-own-key AI, model agnostic. Keys stay in this browser and go straight to the provider.
// GriffinAI.sample(messages, { tools, onText, modelTier }) -> { text }  (same shape the planner / coach expect)
(function () {
  const PROVIDERS = {
    anthropic: { label: 'Anthropic (Claude)', models: { quick: 'claude-haiku-5-5', default: 'claude-sonnet-5-5', complex: 'claude-opus-5-5' } },
    openai: { label: 'OpenAI', base: 'https://api.openai.com/v1', models: {} },
    google: { label: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', models: {} },
    openrouter: { label: 'OpenRouter (any model)', base: 'https://openrouter.ai/api/v1', models: {} }
  };
  const cfg = () => { const s = window.GriffinStore ? GriffinStore.settings() : {}; return s.ai || {}; };
  const modelFor = (c, tier) => (c.models && c.models[tier]) || (c.models && c.models.default) || (PROVIDERS[c.provider] || {}).models[tier] || (PROVIDERS[c.provider] || {}).models.default;
  const MAX_TURNS = 8;

  async function anthropic(c, msgs, o) {
    const tools = (o.tools || []).map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema || { type: 'object', properties: {} } }));
    const conv = msgs.map(m => ({ role: m.role, content: m.content }));
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: o.signal, headers: { 'content-type': 'application/json', 'x-api-key': c.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }, body: JSON.stringify({ model: modelFor(c, o.modelTier || 'default'), max_tokens: 2000, messages: conv, tools: tools.length ? tools : undefined }) });
      const j = await r.json(); if (!r.ok) throw { code: r.status === 429 ? 'rate_limited' : 'provider', message: (j.error && j.error.message) || r.statusText };
      const text = j.content.filter(b => b.type === 'text').map(b => b.text).join('\n');
      if (text && o.onText) o.onText({ text });
      const uses = j.content.filter(b => b.type === 'tool_use');
      if (j.stop_reason !== 'tool_use' || !uses.length) return { text };
      conv.push({ role: 'assistant', content: j.content });
      const results = [];
      for (const u of uses) { const t = (o.tools || []).find(x => x.name === u.name); let out, err = false; try { out = t ? await t.execute(u.input || {}) : { error: 'unknown tool' }; } catch (e) { out = { error: String(e && e.message || e) }; err = true; } results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000), is_error: err }); }
      conv.push({ role: 'user', content: results });
    }
    return { text: 'Stopped after too many tool steps.' };
  }

  async function openaiCompat(c, msgs, o) {
    const p = PROVIDERS[c.provider]; const base = c.base || p.base;
    const tools = (o.tools || []).map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema || { type: 'object', properties: {} } } }));
    const conv = msgs.map(m => ({ role: m.role, content: m.content }));
    const model = modelFor(c, o.modelTier || 'default'); if (!model) throw { code: 'config', message: 'Set a model name for ' + p.label + ' in Settings.' };
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const r = await fetch(base + '/chat/completions', { method: 'POST', signal: o.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + c.key }, body: JSON.stringify({ model, messages: conv, tools: tools.length ? tools : undefined }) });
      const j = await r.json(); if (!r.ok) throw { code: r.status === 429 ? 'rate_limited' : 'provider', message: (j.error && (j.error.message || j.error)) || r.statusText };
      const msg = j.choices[0].message; const text = msg.content || '';
      if (text && o.onText) o.onText({ text });
      if (!msg.tool_calls || !msg.tool_calls.length) return { text };
      conv.push(msg);
      for (const call of msg.tool_calls) { const t = (o.tools || []).find(x => x.name === call.function.name); let out; try { out = t ? await t.execute(JSON.parse(call.function.arguments || '{}')) : { error: 'unknown tool' }; } catch (e) { out = { error: String(e && e.message || e) }; } conv.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(out).slice(0, 60000) }); }
    }
    return { text: 'Stopped after too many tool steps.' };
  }

  async function sample(msgs, o = {}) {
    const c = cfg(); if (!c.provider || !c.key) throw { code: 'not_configured', message: 'Add an AI provider and key in Settings.' };
    if (typeof msgs === 'string') msgs = [{ role: 'user', content: msgs }];
    return c.provider === 'anthropic' ? anthropic(c, msgs, o) : openaiCompat(c, msgs, o);
  }
  window.GriffinAI = { sample, providers: PROVIDERS, ready: () => { const c = cfg(); return !!(c.provider && c.key); } };
})();
