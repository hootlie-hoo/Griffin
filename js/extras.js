// Nutrition and the avatar are loaded only while they are switched on in js/config.js, so nobody downloads them for nothing.
(function () {
  const F = (window.GriffinConfig || {}).features || {}, v = (document.querySelector('meta[name=griffin-build]') || {}).content || ''; const q = v.slice(v.indexOf('?'));
  const js = f => new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'js/' + f + '.js' + q; s.async = false; s.onload = res; s.onerror = rej; document.body.appendChild(s); });
  const css = f => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = f + '.css' + q; document.head.insertBefore(l, document.querySelector('link[href^="theme.css"]')); };
  const load = (sheet, files) => { css(sheet); Promise.all(files.map(js)).then(() => window.dispatchEvent(new Event('rf-tab'))).catch(e => console.error('extras', e)); };
  if (F.nutrition) load('nutrition', ['nutri-calc', 'nutri-import', 'nutrition']);
  if (F.avatar) load('avatar', ['avatar']);
})();
