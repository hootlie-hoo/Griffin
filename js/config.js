// Site settings.
// firebase: paste your Firebase web app config here to turn on Google sign-in and per-user cloud storage (see README, "Accounts").
//           Leave null for local-only mode (data stays in each browser).
// googleClientId: optional, one-tap Drive backups for people who use Griffin without signing in.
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
  // features: switches for tabs that are still being built. nutrition: true brings back the Nutrition tab (code is kept in js/nutrition.js).
  features: { nutrition: false },
  // COROS: self-service MCP + OAuth (no approval). clientId was registered for this address; other addresses register themselves.
  coros: { clientId: '8c93e895-f3d1-4935-96c8-bf7c8e943842', redirect: 'https://hootlie-hoo.github.io/Griffin/' }
};
