// Web Worker that runs the on-device model for js/localai.js, off the page's main thread.
import { WebWorkerMLCEngineHandler } from './vendor/web-llm.js?v=0.2.89';
const handler = new WebWorkerMLCEngineHandler();
self.onmessage = msg => handler.onmessage(msg);
