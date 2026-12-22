// Site settings.
// firebase: paste your Firebase web app config here to turn on Google sign-in and per-user cloud storage (see README, "Accounts").
//           Leave null for local-only mode (data stays in each browser).
// googleClientId: optional, one-tap Drive backups for people who use Griffin without signing in.
// localai: a copy of the on-device model files on GitHub, tried before Hugging Face (some networks block that). `copy` names an exact commit of
// the griffin-models repo, so the files can't change under us; `models` lists what it holds for the graphics card and `gguf` for the processor. Remove localai to use Hugging Face only.
// coros: COROS sync / watch push needs a server and a COROS developer app; see README.
window.GriffinConfig = {
  firebase: {
    apiKey: 'AIzaSyCASzIxiQdPsqZ0GiCu9OUsFwvgt7m86Ww',
    appId: '1:557861384544:web:b933b0b09f23586fd92e05',
    authDomain: 'griffin-c9695.firebaseapp.com',
    projectId: 'griffin-c9695',
    messagingSenderId: '557861384544'
  },
  googleClientId: '',
  // legal: version of the Terms / Privacy / Consumer Health Data pages. Changing it asks every signed-in person to agree again.
  legal: { version: '2026-12-08-draft' },
  // support: donation page (Ko-fi or Buy Me a Coffee). Empty hides the footer button.
  support: { url: '' },
  // features: switches for tabs that are still being built. nutrition: true brings back the Nutrition tab (code is kept in js/nutrition.js).
  // avatar: true turns on the avatar builder (Menu > Avatar) and the on-screen buddy (beta, code in js/avatar.js).
  // season: true shows the Season tab (year planner toward a goal race, js/season.js). It is a Premium feature: each account
  //         needs entitlements/{uid} with { season: true } (or { premium: true }), written from the Firebase console or a payment webhook.
  features: { nutrition: false, avatar: false, season: true },
  // premium: { unlockAll: true } unlocks Premium features for everyone (testing only).
  premium: { unlockAll: false },
  localai: { copy: 'https://raw.githubusercontent.com/hootlie-hoo/griffin-models/6f1654e38e1e49cfddca122bda80a8ba8fae649d/', models: ['Qwen3-1.7B-q4f16_1-MLC', 'Qwen3-1.7B-q4f32_1-MLC', 'Qwen3-0.6B-q4f16_1-MLC', 'Qwen3-0.6B-q4f32_1-MLC'],
    gguf: { 'qwen3-1.7b': 'Qwen3-1.7B-Q4_K_M-GGUF', 'qwen3-0.6b': 'Qwen3-0.6B-Q4_K_M-GGUF' } },
  // COROS: self-service MCP + OAuth (no approval). clientId was registered for this address; other addresses register themselves.
  coros: { clientId: '8c93e895-f3d1-4935-96c8-bf7c8e943842', redirect: 'https://hootlie-hoo.github.io/Griffin/' }
};
