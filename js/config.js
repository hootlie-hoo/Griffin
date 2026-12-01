// Site settings.
// firebase: paste your Firebase web app config here to turn on Google sign-in and per-user cloud storage (see README, "Accounts").
//           Leave null for local-only mode (data stays in each browser).
// googleClientId: optional, one-tap Drive backups for people who use Griffin without signing in.
// coros: COROS sync / watch push needs a server and a COROS developer app; see README.
window.GriffinConfig = {
  firebase: {
    apiKey: '',            // from Firebase console > Project settings > Your apps (web app). Sign-in stays off until this is set.
    appId: '',             // same place, looks like 1:557861384544:web:...
    authDomain: 'griffin-c9695.firebaseapp.com',
    projectId: 'griffin-c9695',
    messagingSenderId: '557861384544'
  },
  googleClientId: '',
  coros: false
};
