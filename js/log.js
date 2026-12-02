(function () {
  const { fp, fail, h, fmtD, hms, pill } = window.RF;
  const $ = id => document.getElementById(id);
  const LABEL = { E: 'Easy', M: 'M-pace', T: 'Threshold', I: 'Intervals', R: 'Reps', Race: 'Race' };
  let kind = 'all', limit = 150, openKey = null, yearsSet = false, cache = null, cacheVer = -1;
  function build() {
    const R = dash.data('runs'), A = dash.data('activities');
    if (R.status !== 'ok' || A.status !== 'ok') return null;
    const rows = R.data.map(r => { const mi = +r.miles || 0; return { key: 'r' + r.id, date: r.date, type: r.type, run: true, miles: mi, sec: mi * (+r.avg_pace_s || 0), pace: r.avg_pace || '', hr: r.avg_hr || '', work: r.work || '', easy: r.easy_pace ? r.easy_pace + '/mi at HR ' + (r.easy_hr || '—') : '' }; });
    const first = rows.reduce((a, r) => (!a || r.date < a ? r.date : a), '');
    A.data.forEach(a => {
      const isRun = a.sport === 'running'; if (isRun && a.date >= first) return;
      const extra = [a.start ? 'Started ' + a.start : '', a.calories ? a.calories + ' kcal' : '', +a.ascent_m > 0 ? a.ascent_m + ' m climb' : '', a.max_hr ? 'Max HR ' + a.max_hr : ''].filter(Boolean).join(' · ');
      rows.push({ key: 'a' + a.id, date: a.date, type: isRun ? 'Run' : a.activity, run: isRun, other: !isRun, miles: +a.miles || 0, sec: +a.duration_s || 0, pace: isRun && +a.pace_s ? fp(+a.pace_s) : '', hr: a.avg_hr || '', work: isRun ? 'Before the classified log' + (extra ? ' · ' + extra : '') : extra, easy: '' });
    });
    return rows.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (a.run === b.run ? 0 : a.run ? -1 : 1));
  }
  const keep = r => { if (kind === 'runs') return r.run; if (kind === 'quality') return ['M', 'T', 'I', 'R'].includes(r.type); if (kind === 'easy') return r.type === 'E'; if (kind === 'long') return r.miles >= 10 && r.run; if (kind === 'race') return r.type === 'Race'; if (kind === 'strength') return r.type === 'Strength'; if (kind === 'other') return r.other && r.type !== 'Strength'; return true; };
  function render() {
    const tb = document.querySelector('#lg-table tbody'); const wrap = $('lg-wrap');
    const R = dash.data('runs'), A = dash.data('activities');
    if (R.status === 'error' || A.status === 'error') { fail(wrap); return; }
    if (!cache || cacheVer !== dash.version()) { cache = build(); cacheVer = dash.version(); }
    const all = cache; if (!all) return; wrap.classList.remove('dash-skeleton');
    const ys = $('lg-year');
    if (!yearsSet) { const yrs = [...new Set(all.map(r => r.date.slice(0, 4)))].sort().reverse(); ys.replaceChildren(new Option('All years', ''), ...yrs.map(y => new Option(y, y))); yearsSet = true; }
    $('lg-kinds').querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.k === kind)));
    if ($('log').hidden) return;
    const q = ($('lg-search').value || '').trim().toLowerCase(); const y = ys.value;
    const rows = all.filter(r => keep(r) && (!y || r.date.startsWith(y)) && (!q || (r.date + ' ' + (LABEL[r.type] || r.type) + ' ' + r.work).toLowerCase().includes(q)));
    const mi = rows.reduce((a, r) => a + r.miles, 0), sec = rows.reduce((a, r) => a + r.sec, 0);
    $('lg-sum').replaceChildren(h('b', { text: d3.format(',')(rows.length) }), ' activities · ', h('b', { text: d3.format(',')(Math.round(mi)) }), ' mi · ', h('b', { text: d3.format(',')(Math.round(sec / 3600)) }), ' h');
    tb.replaceChildren();
    rows.slice(0, limit).forEach(r => {
      const tr = h('tr', { class: 'click' + (openKey === r.key ? ' open' : ''), tabindex: '0', 'aria-expanded': String(openKey === r.key) },
        h('td', { text: fmtD(r.date, '%a %-d %b %Y') }), h('td', null, pill(r.type)),
        h('td', { class: 'num', text: r.miles > 0.05 ? r.miles.toFixed(2) + ' mi' : '' }), h('td', { class: 'num', text: r.sec ? hms(r.sec) : '' }),
        h('td', { class: 'num', text: r.pace ? r.pace + '/mi' : '' }), h('td', { class: 'num', text: r.hr ? String(r.hr) : '' }),
        h('td', { class: 'wrap', text: r.work.length > 90 ? r.work.slice(0, 88) + '…' : r.work }));
      const toggle = () => { if (window.GriffinSession) return GriffinSession.open(r.key.slice(1)); openKey = openKey === r.key ? null : r.key; render(); };
      tr.addEventListener('click', toggle); tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      tb.appendChild(tr);
      if (openKey === r.key) { const bits = [LABEL[r.type] || r.type, (r.miles > 0.05 ? r.miles.toFixed(2) + ' mi in ' : '') + hms(r.sec) + (r.pace ? ' (' + r.pace + '/mi)' : ''), r.hr ? 'Avg HR ' + r.hr : '', r.easy ? 'Easy portion ' + r.easy : '', r.work]; tb.appendChild(h('tr', { class: 'xrow' }, h('td', { colspan: '7', text: bits.filter(Boolean).join(' · ') }))); }
    });
    const more = $('lg-more'); more.hidden = rows.length <= limit; more.textContent = 'Show ' + Math.min(150, rows.length - limit) + ' more';
  }
  $('lg-kinds').addEventListener('click', e => { const b = e.target.closest('.chip'); if (!b) return; kind = b.dataset.k; limit = 150; render(); });
  $('lg-search').addEventListener('input', () => { limit = 150; render(); });
  $('lg-year').addEventListener('change', () => { limit = 150; render(); });
  $('lg-more').addEventListener('click', () => { limit += 150; render(); });
  dash.onData(render); window.addEventListener('rf-tab', render);
})();
