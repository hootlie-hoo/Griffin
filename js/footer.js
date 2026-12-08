// Footer: shows the support button only when GriffinConfig.support.url is set.
(function () {
  const url = ((window.GriffinConfig || {}).support || {}).url;
  if (!url || !/^https:\/\//.test(url)) return;
  const btn = document.getElementById('sf-coffee'), pitch = document.getElementById('sf-pitch');
  if (btn) { btn.href = url; btn.hidden = false; }
  if (pitch) pitch.hidden = false;
})();
