// The Coach's on-device model on the processor: llama.cpp through wllama, no graphics card needed. Runs inside local-model.html, a hidden
// frame that js/localai.js opens and talks to over a message port: {id, do, ...} in, {id, ok | err | progress | text} out.
import { Wllama, LoggerWithoutDebug } from './vendor/wllama/wllama.js?v=4.1.0';
const STORE = 'griffin-models', WASM = new URL('js/vendor/wllama/wllama.wasm?v=4.1.0', document.baseURI).href;
let engine = null, stopping = null;

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function get(url) {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error('GitHub answered ' + r.status); return r; }
    catch (e) { if (i >= 3) throw e; await new Promise(r => setTimeout(r, 1500 * (i + 1))); }
  }
}
// The model file, joined from its parts. Each part is checked and kept as it arrives, so a stopped download carries on where it left off.
async function model(from, onProgress) {
  const c = await caches.open(STORE), at = from + 'manifest.json'; let m = await c.match(at);
  if (!m) { m = await get(at); await c.put(at, m.clone()); }
  const f = (await m.json()).files[0], blobs = []; let got = 0;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the browser not to clear it when space runs low
  for (const [i, p] of f.parts.entries()) {
    let r = await c.match(from + p);
    if (!r) {
      const rd = (await get(from + p)).body.getReader(), bits = []; let n = 0;
      for (;;) { const { done, value } = await rd.read(); if (done) break; bits.push(value); n += value.length; onProgress({ step: 'download', progress: (got + n) / f.size }); }
      const b = new Blob(bits); if (hex(await crypto.subtle.digest('SHA-256', await b.arrayBuffer())) !== f.part_sha256[i]) throw new Error('Part ' + (i + 1) + ' of the model did not arrive intact. Try again; the parts that did are kept.');
      try { await c.put(from + p, new Response(b)); }
      catch (x) { throw x.name === 'QuotaExceededError' ? new Error('This browser has no room for the model (it needs ' + (f.size / 1e9).toFixed(1) + ' GB). Free some disk space, or pick the smaller model in Settings > Coach and AI.') : x; }
      r = await c.match(from + p);
    }
    const b = await r.blob(); blobs.push(b); got += b.size; onProgress({ step: 'download', progress: got / f.size });
  }
  return new Blob(blobs);
}
const act = {
  async load({ from, ctx }, say) {
    const file = await model(from, say); say({ step: 'start', progress: 1 });
    if (engine) { const old = engine; engine = null; await old.exit().catch(() => {}); }
    const w = new Wllama({ default: WASM }, { logger: LoggerWithoutDebug, suppressNativeLog: true }); w.setCompat(null); // compat files would come from another site
    await w.loadModel([file], { n_ctx: ctx, n_gpu_layers: 0, n_parallel: 1 }); engine = w;
    return { threads: w.getNumThreads() };
  },
  // The start of the prompt (instructions and data) stays in the model's memory between questions, so only the first one has to read it all.
  async chat({ messages, max }, say) {
    stopping = new AbortController(); let text = '';
    try {
      const s = await engine.createChatCompletion({ messages, stream: true, max_tokens: max, temperature: 0.3, top_p: 0.9, cache_prompt: true, chat_template_kwargs: { enable_thinking: false }, abortSignal: stopping.signal });
      for await (const x of s) { const d = x.choices[0] && x.choices[0].delta && x.choices[0].delta.content; if (d) { text += d; say({ text }); } }
    } catch (e) { if (!stopping.signal.aborted) throw e; } finally { stopping = null; }
    return { text };
  },
  async stop() { if (stopping) stopping.abort(); return {}; }
};
addEventListener('message', e => {
  if (e.origin !== location.origin || e.data !== 'griffin-model' || !e.ports[0]) return;
  const port = e.ports[0];
  port.onmessage = async ({ data }) => {
    try { port.postMessage({ id: data.id, ok: await act[data.do](data, x => port.postMessage({ id: data.id, ...x })) }); }
    catch (x) { console.error('model', x); port.postMessage({ id: data.id, err: String(x && x.message || x) }); }
  };
  port.postMessage({ ready: true, cores: self.crossOriginIsolated });
});
parent.postMessage('griffin-model-ready', location.origin);
