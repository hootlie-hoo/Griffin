// Web Worker that runs the on-device model for js/localai.js, off the page's main thread.
import { WebWorkerMLCEngineHandler } from './vendor/web-llm.js?v=0.2.89';
// WebLLM drops the model without a word when the graphics card stops it (memory, sleep, a driver restart), so tell the page.
if (self.GPUAdapter) {
  const request = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...a) {
    const d = await request.apply(this, a);
    d.lost.then(i => self.postMessage({ kind: 'griffin-gpu-lost', content: i.message || i.reason || '' }));
    return d;
  };
}
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = msg => handler.onmessage(msg);
