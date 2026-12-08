// Avatar companion: a small cartoon buddy each user builds to look like them (Menu > Avatar). It sits in the corner
// and now and then acts out a gag that fits the day: naps on rest days, lifting bits on lift days, running bits on run days.
// All art is drawn here as inline SVG and moved with CSS transforms (avatar.css). No images, no libraries, no timers while hidden.
//
// Items come in packs. "base" is free; the others are flagged premium so they can be sold later. Payment is not built yet:
// the monetization work plugs in with GriffinAvatar.setPaywall(fn) and GriffinAvatar.setEntitlementProvider(fn) (see bottom).
(function () {
  const RF = window.RF || {}, h = RF.h; if (!h || !window.GriffinStore) return;
  // Beta: off unless GriffinConfig.features.avatar is true. Nothing is drawn, added to the menu or scheduled while off.
  const F = (window.GriffinConfig || {}).features || {};
  if (!F.avatar) { const pn = document.getElementById('avatar'); if (pn) pn.remove(); return; }
  const S = () => GriffinStore.settings();

  // ---------- catalog ----------
  // price is left empty on purpose: the monetization plan sets it.
  const PACKS = {
    base: { name: 'Starter', premium: false },
    podium: { name: 'Podium Pack', premium: true, price: null, blurb: 'Gold tank, a finisher medal and a laurel wreath for race weeks.' },
    retro: { name: 'Retro 80s Pack', premium: true, price: null, blurb: 'Neon tee, short shorts, sweatband, aviators, a mullet and dye jobs.' },
    beast: { name: 'Beast Mode Pack', premium: true, price: null, blurb: 'Mohawk, lifting belt, a cape and a sleeveless hoodie.' },
    sidekick: { name: 'Sidekick Pack', premium: true, price: null, blurb: 'A griffin chick and a turtle that keep you company.' }
  };
  const o = (id, name, pack, extra) => ({ id, name, pack: pack || 'base', ...(extra || {}) });
  const SKIN = [o('s1', 'Porcelain', 0, { c: '#fbe2d0' }), o('s2', 'Fair', 0, { c: '#f3cba9' }), o('s3', 'Light', 0, { c: '#e6b088' }), o('s4', 'Medium', 0, { c: '#cf976b' }),
    o('s5', 'Tan', 0, { c: '#b07549' }), o('s6', 'Brown', 0, { c: '#8a5734' }), o('s7', 'Dark', 0, { c: '#663f24' }), o('s8', 'Deep', 0, { c: '#46291a' })];
  const HAIRC = [o('black', 'Black', 0, { c: '#1f1a17' }), o('dark', 'Dark brown', 0, { c: '#3b2618' }), o('brown', 'Brown', 0, { c: '#6a4227' }), o('auburn', 'Auburn', 0, { c: '#8a3b1f' }),
    o('ginger', 'Ginger', 0, { c: '#c4602d' }), o('blonde', 'Blonde', 0, { c: '#d9b25f' }), o('platinum', 'Platinum', 0, { c: '#ece0bf' }), o('gray', 'Gray', 0, { c: '#9b9b9b' }),
    o('violet', 'Violet dye', 'retro', { c: '#8b5cf6' }), o('pink', 'Pink dye', 'retro', { c: '#ec4899' }), o('teal', 'Teal dye', 'retro', { c: '#14b8a6' })];
  const CLOTH = [o('purple', 'Griffin purple', 0, { c: '#7c3aed' }), o('black', 'Black', 0, { c: '#25232b' }), o('charcoal', 'Charcoal', 0, { c: '#4b4f5c' }), o('white', 'White', 0, { c: '#f4f4f2' }),
    o('red', 'Red', 0, { c: '#d6402f' }), o('orange', 'Orange', 0, { c: '#f08a24' }), o('yellow', 'Yellow', 0, { c: '#f2c230' }), o('green', 'Green', 0, { c: '#2f9e5b' }),
    o('teal', 'Teal', 0, { c: '#1597a5' }), o('blue', 'Blue', 0, { c: '#2f6fd6' }), o('navy', 'Navy', 0, { c: '#1f2d5c' }), o('pink', 'Pink', 0, { c: '#e5609a' }),
    o('gold', 'Gold foil', 'podium', { c: '#d8a531' }), o('neon', 'Neon lime', 'retro', { c: '#b6f23a' })];
  const ITEMS = {
    body: [o('slim', 'Slim'), o('average', 'Average'), o('athletic', 'Athletic'), o('broad', 'Broad'), o('stocky', 'Stocky')],
    hair: [o('bald', 'Bald'), o('buzz', 'Buzz'), o('short', 'Short'), o('sidepart', 'Side part'), o('spiky', 'Spiky'), o('curly', 'Curly'), o('afro', 'Afro'),
      o('bob', 'Bob'), o('long', 'Long'), o('ponytail', 'Ponytail'), o('bun', 'Bun'), o('mohawk', 'Mohawk', 'beast'), o('mullet', 'Mullet', 'retro')],
    facial: [o('none', 'None'), o('stubble', 'Stubble'), o('mustache', 'Mustache'), o('goatee', 'Goatee'), o('beard', 'Full beard')],
    glasses: [o('none', 'None'), o('round', 'Round'), o('square', 'Square'), o('aviators', 'Aviators', 'retro')],
    hat: [o('none', 'None'), o('cap', 'Cap'), o('headband', 'Headband'), o('beanie', 'Beanie'), o('sweatband', 'Sweatband', 'retro'), o('laurel', 'Laurel wreath', 'podium')],
    top: [o('tee', 'Tee'), o('tank', 'Tank'), o('singlet', 'Race singlet'), o('longsleeve', 'Long sleeve'), o('hoodie', 'Hoodie'),
      o('goldtank', 'Gold tank', 'podium'), o('retrotee', 'Neon tee', 'retro'), o('sleeveless', 'Sleeveless hoodie', 'beast')],
    bottom: [o('shorts', 'Shorts'), o('joggers', 'Joggers'), o('tights', 'Tights'), o('shortshorts', 'Short shorts', 'retro')],
    extra: [o('none', 'None'), o('watch', 'Watch'), o('headphones', 'Headphones'), o('medal', 'Finisher medal', 'podium'), o('belt', 'Lifting belt', 'beast'), o('cape', 'Cape', 'beast')],
    pet: [o('none', 'None'), o('chick', 'Griffin chick', 'sidekick'), o('turtle', 'Turtle', 'sidekick')]
  };
  const LISTS = { skin: SKIN, hairColor: HAIRC, topColor: CLOTH, bottomColor: CLOTH, shoeColor: CLOTH, ...ITEMS };
  const DEFAULT = { skin: 's3', body: 'average', hair: 'short', hairColor: 'brown', facial: 'none', glasses: 'none', hat: 'none', top: 'tee', topColor: 'purple', bottom: 'shorts', bottomColor: 'charcoal', shoeColor: 'white', extra: 'watch', pet: 'none' };
  const BODY = { slim: { hw: 13, aw: 7.5, lw: 10.5 }, average: { hw: 16, aw: 8.5, lw: 11.5 }, athletic: { hw: 18, aw: 10, lw: 12 }, broad: { hw: 21, aw: 11, lw: 13 }, stocky: { hw: 19, aw: 10.5, lw: 13.5, belly: 1 } };

  // ---------- entitlements and paywall hooks ----------
  let entitlementProvider = null, paywall = null;
  function owned() {
    const cfg = (window.GriffinConfig || {}).avatar || {};
    if (cfg.unlockAll) return new Set(Object.keys(PACKS));
    const got = entitlementProvider ? entitlementProvider() : S().avatarPacks;
    return new Set(['base', ...(Array.isArray(got) || got instanceof Set ? [...got] : [])]);
  }
  const packOf = (slot, id) => { const it = (LISTS[slot] || []).find(x => x.id === id); return it ? it.pack : 'base'; };
  const unlocked = (slot, id, have) => !PACKS[packOf(slot, id)].premium || (have || owned()).has(packOf(slot, id));
  // Clean a config: unknown ids fall back to defaults; locked premium items too, unless this is a try-on preview.
  function resolve(cfg, preview) {
    const have = owned(), out = {};
    Object.keys(DEFAULT).forEach(k => { const v = cfg && cfg[k]; out[k] = (LISTS[k].some(x => x.id === v) && (preview || unlocked(k, v, have))) ? v : DEFAULT[k]; });
    return out;
  }
  const lockedIn = cfg => { const have = owned(); return Object.keys(DEFAULT).filter(k => cfg[k] && !unlocked(k, cfg[k], have)).map(k => ({ slot: k, id: cfg[k], pack: packOf(k, cfg[k]) })); };

  // ---------- drawing ----------
  const col = (list, id) => (list.find(x => x.id === id) || list[0]).c;
  const shade = (hex, f) => { const n = parseInt(hex.slice(1), 16); const ch = s => { let v = (n >> s) & 255; v = f < 0 ? v * (1 + f) : v + (255 - v) * f; return Math.round(Math.max(0, Math.min(255, v))); }; return '#' + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join(''); };
  const CAP = 'M35,46 C35,10 85,10 85,46 C82,36 72,30 60,30 C48,30 38,36 35,46Z';
  function hairBack(st, c) {
    switch (st) {
      case 'long': return `<path d="M34,40 C34,13 86,13 86,40 L89,86 Q74,92 60,88 Q46,92 31,86Z" fill="${c}"/>`;
      case 'bob': return `<path d="M34,40 C34,13 86,13 86,40 L88,66 Q80,72 72,67 L48,67 Q40,72 32,66Z" fill="${c}"/>`;
      case 'ponytail': return `<path d="M82,36 C98,40 98,70 88,84 C86,70 84,52 80,42Z" fill="${c}"/><circle cx="83" cy="38" r="3.6" fill="#e5609a"/>`;
      case 'afro': return `<circle cx="60" cy="36" r="33" fill="${c}"/>`;
      case 'mullet': return `<path d="M37,50 L35,76 Q47,82 60,78 Q73,82 85,76 L83,50Z" fill="${c}"/>`;
      case 'bun': return `<circle cx="60" cy="15" r="9.5" fill="${c}"/>`;
      default: return '';
    }
  }
  function hairFront(st, c) {
    const curls = pts => pts.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r || 5.6}" fill="${c}"/>`).join('');
    switch (st) {
      case 'bald': return '<ellipse cx="51" cy="27" rx="6" ry="2.8" fill="#fff" opacity=".28"/>';
      case 'buzz': return `<path d="${CAP}" fill="${c}" opacity=".55"/>`;
      case 'short': return `<path d="M35,47 C35,9 85,9 85,47 C84,39 80,34 75,33 C66,39 50,38 43,33 C39,37 36,41 35,47Z" fill="${c}"/>`;
      case 'sidepart': return `<path d="M35,47 C35,9 85,9 85,47 C84,37 79,31 71,30 C62,36 50,37 40,35 C38,39 36,43 35,47Z" fill="${c}"/><path d="M70,18 Q71,24 71,30" stroke="${shade(c, -.35)}" stroke-width="1.2" fill="none"/>`;
      case 'spiky': return `<path d="M35,47 L33,27 L42,31 L43,15 L52,25 L58,10 L64,24 L72,13 L75,27 L86,21 L85,47 C82,36 72,31 60,31 C48,31 38,36 35,47Z" fill="${c}"/>`;
      case 'curly': return `<path d="${CAP}" fill="${c}"/>` + curls([[37, 40], [40, 31], [47, 24], [55, 20], [64, 20], [72, 24], [79, 31], [83, 40], [45, 32, 5], [54, 28, 5], [64, 28, 5], [74, 32, 5]]);
      case 'afro': return curls([[38, 40, 6], [43, 32, 6], [51, 28, 6], [60, 27, 6], [69, 28, 6], [77, 32, 6], [82, 40, 6]]);
      case 'bob': case 'long': return `<path d="M35,49 C35,9 85,9 85,49 C82,38 70,30 60,28 C50,30 38,38 35,49Z" fill="${c}"/><path d="M35,44 L33,${st === 'bob' ? 64 : 70} L39,${st === 'bob' ? 62 : 68} L38,46Z M85,44 L87,${st === 'bob' ? 64 : 70} L81,${st === 'bob' ? 62 : 68} L82,46Z" fill="${c}"/>`;
      case 'ponytail': case 'bun': return `<path d="M35,45 C35,11 85,11 85,45 C82,34 72,28 60,28 C48,28 38,34 35,45Z" fill="${c}"/>`;
      case 'mohawk': return `<path d="${CAP}" fill="${c}" opacity=".3"/><path d="M53,31 L49,6 L56,12 L60,1 L64,12 L71,6 L67,31Z" fill="${c}"/>`;
      case 'mullet': return `<path d="M35,47 C35,9 85,9 85,47 C84,39 80,34 75,33 C66,39 50,38 43,33 C39,37 36,41 35,47Z" fill="${c}"/>`;
      default: return '';
    }
  }
  function facial(st, c) {
    const mus = `<path d="M52,54.5 Q56,50.5 60,53 Q64,50.5 68,54.5 Q64,56 60,54.6 Q56,56 52,54.5Z" fill="${c}"/>`;
    const jaw = 'M37,46 C35,81 85,81 83,46 C80,56 74,61 60,61 C46,61 40,56 37,46Z';
    switch (st) {
      case 'stubble': return `<path d="${jaw}" fill="${c}" opacity=".2"/>`;
      case 'mustache': return mus;
      case 'goatee': return mus + `<path d="M54.5,60 Q60,69 65.5,60 Q60,62.5 54.5,60Z" fill="${c}"/>`;
      case 'beard': return `<path d="${jaw}" fill="${c}"/>` + mus;
      default: return '';
    }
  }
  function glasses(st) {
    const k = '#2b2730';
    switch (st) {
      case 'round': return `<g fill="none" stroke="${k}" stroke-width="1.6"><circle cx="51" cy="45.5" r="6"/><circle cx="69" cy="45.5" r="6"/><path d="M57,45 Q60,43 63,45 M45,44.5 L37,43 M75,44.5 L83,43"/></g>`;
      case 'square': return `<g fill="none" stroke="${k}" stroke-width="1.7"><rect x="44" y="40.5" width="13.5" height="10" rx="2"/><rect x="62.5" y="40.5" width="13.5" height="10" rx="2"/><path d="M57.5,44.5 Q60,43 62.5,44.5 M44,43.5 L37,42.5 M76,43.5 L83,42.5"/></g>`;
      case 'aviators': return `<g stroke="#c9a23a" stroke-width="1.3"><path d="M43,41 H57 Q57,52 50,52 Q43,52 43,41Z M63,41 H77 Q77,52 70,52 Q63,52 63,41Z" fill="#2b2730"/><path d="M57,42 H63 M43,41.5 L37,41 M77,41.5 L83,41" fill="none"/></g><path d="M46,43.5 L49,43.5 M66,43.5 L69,43.5" stroke="#fff" stroke-width="1.2" opacity=".6"/>`;
      default: return '';
    }
  }
  function hat(st, c) {
    const d = shade(c, -.25);
    switch (st) {
      case 'cap': return `<path d="M35,37 C35,10 85,10 85,37Z" fill="${c}"/><path d="M60,13 V37" stroke="${d}" stroke-width="1"/><circle cx="60" cy="13" r="2" fill="${d}"/><path d="M32,38 Q60,31 88,38 Q60,45 32,38Z" fill="${d}"/>`;
      case 'headband': return `<path d="M35.5,34 Q60,26 84.5,34 L85,40 Q60,32 35,40Z" fill="${c}"/>`;
      case 'beanie': return `<path d="M35,36 C35,9 85,9 85,36Z" fill="${c}"/><rect x="33" y="31" width="54" height="9" rx="4.5" fill="${d}"/><circle cx="60" cy="10" r="5" fill="${d}"/>`;
      case 'sweatband': return `<path d="M35.5,33 Q60,25 84.5,33 L85,41 Q60,33 35,41Z" fill="#f4f4f2"/><path d="M35.5,35.5 Q60,27.5 84.8,35.5 L84.9,38 Q60,30 35.2,38Z" fill="#ec4899"/>`;
      case 'laurel': { let s = ''; for (let i = 0; i < 6; i++) { const a = (200 + i * 14) * Math.PI / 180, b = (340 - i * 14) * Math.PI / 180; [a, b].forEach((t, j) => { const x = 60 + 25 * Math.cos(t), y = 40 + 23 * Math.sin(t); s += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="4.4" ry="2.1" fill="${i % 2 ? '#e3b23c' : '#c99526'}" transform="rotate(${(t * 180 / Math.PI + (j ? -60 : 60)).toFixed(0)} ${x.toFixed(1)} ${y.toFixed(1)})"/>`; }); } return s; }
      default: return '';
    }
  }
  function pet(st) {
    if (st === 'chick') return `<g class="av-pet"><path d="M121,134 Q113,128 115,122 Q118,128 123,130Z" fill="#6d28d9"/><circle cx="128" cy="133" r="9.5" fill="#8b5cf6"/><ellipse cx="129" cy="136" rx="6" ry="5" fill="#c4b5fd"/><path d="M125,124 L124,119 M128,123.5 L128,118 M131,124 L132,119" stroke="#6d28d9" stroke-width="1.4" stroke-linecap="round"/><circle cx="125.5" cy="131" r="1.3" fill="#1d1a22"/><circle cx="131.5" cy="131" r="1.3" fill="#1d1a22"/><path d="M127,133 L130,133 L128.5,136Z" fill="#f2a12e"/><ellipse cx="119.5" cy="134" rx="2.6" ry="4.5" fill="#7c3aed" transform="rotate(20 119.5 134)"/><path d="M125,142 V145 M131,142 V145" stroke="#f2a12e" stroke-width="1.5" stroke-linecap="round"/></g>`;
    if (st === 'turtle') return `<g class="av-pet"><ellipse cx="117" cy="141" rx="4" ry="3.6" fill="#7fb069"/><circle cx="114.6" cy="140" r=".9" fill="#1d1a22"/><rect x="121" y="140" width="4" height="5" rx="2" fill="#7fb069"/><rect x="132" y="140" width="4" height="5" rx="2" fill="#7fb069"/><path d="M119,141 Q119,127 128,127 Q137,127 137,141Z" fill="#3f7d4a"/><path d="M124,131 L128,129 L132,131 L132,137 L128,139 L124,137Z" fill="none" stroke="#2c5b35" stroke-width="1.1"/></g>`;
    return '';
  }

  // Full figure. Groups that animate (fig, head, arms, legs) carry no transform attribute: CSS moves them around a set origin.
  function svg(cfg, opt) {
    opt = opt || {};
    const c = resolve(cfg, opt.preview);
    const skin = col(SKIN, c.skin), sk2 = shade(skin, -.16), hc = col(HAIRC, c.hairColor), tc = col(CLOTH, c.topColor), bc = col(CLOTH, c.bottomColor), shc = col(CLOTH, c.shoeColor);
    const B = BODY[c.body], hw = B.hw, L = 60 - hw, R = 60 + hw, aw = B.aw, lw = B.lw;
    const ax = { l: L - aw / 2 + 2.5, r: R + aw / 2 - 2.5 }, lx = { l: 60 - hw * .5, r: 60 + hw * .5 };
    const top = c.top, sleeve = { tee: 86, retrotee: 86, longsleeve: 100, hoodie: 100 }[top] || 0;
    const tank = top === 'tank' || top === 'singlet' || top === 'goldtank' || top === 'sleeveless';
    const tcol = top === 'goldtank' ? '#d8a531' : top === 'retrotee' && c.topColor === 'purple' ? '#16b3c4' : tc;
    // arms (sleeve, hand, optional props held in the hand)
    const arm = side => {
      const x = ax[side], s = side === 'l' ? -1 : 1;
      return `<g class="av-arm av-arm-${side}" style="transform-origin:${x}px 76px">`
        + `<path d="M${x},76 L${x},100" stroke="${skin}" stroke-width="${aw}" stroke-linecap="round"/>`
        + (sleeve ? `<path d="M${x},76 L${x},${sleeve}" stroke="${tcol}" stroke-width="${aw + 1.6}" stroke-linecap="round"/>` : '')
        + (top === 'hoodie' ? `<path d="M${x - aw / 2 - .8},98 H${x + aw / 2 + .8}" stroke="${shade(tcol, -.2)}" stroke-width="2.2"/>` : '')
        + `<circle cx="${x}" cy="101.5" r="${aw / 2 + 1.2}" fill="${skin}"/>`
        + (side === 'l' && c.extra === 'watch' ? `<rect x="${x - aw / 2 - .6}" y="93.5" width="${aw + 1.2}" height="4.2" rx="1.2" fill="#25232b"/>` : '')
        + `<g class="av-p av-p-watch"><rect x="${x - aw / 2 - 1.5}" y="92.5" width="${aw + 3}" height="6.5" rx="1.6" fill="#25232b"/><rect x="${x - 2.4}" y="94" width="4.8" height="3.6" rx=".8" fill="#5eead4"/></g>`
        + `<g class="av-p av-p-db"><rect x="${x - 9}" y="100.3" width="18" height="2.6" rx="1.2" fill="#4b4f5c"/><rect x="${x - 11.5}" y="96.5" width="4.5" height="10" rx="1.5" fill="#25232b"/><rect x="${x + 7}" y="96.5" width="4.5" height="10" rx="1.5" fill="#25232b"/></g>`
        + `<g class="av-p av-p-bump"><ellipse cx="${x + s * -1}" cy="86" rx="${aw / 2 + 2.6}" ry="4.5" fill="${skin}"/></g>`
        + '</g>';
    };
    const leg = side => {
      const x = lx[side], b = c.bottom, len = { shorts: 119, shortshorts: 112, joggers: 133, tights: 134 }[b], bcol = b === 'tights' ? shade(bc, -.35) : bc, out = side === 'l' ? -2 : 2;
      return `<g class="av-leg av-leg-${side}" style="transform-origin:${x}px 104px">`
        + `<rect x="${x - lw / 2}" y="102" width="${lw}" height="34" rx="${lw / 2.4}" fill="${skin}"/>`
        + `<rect x="${x - lw / 2 - .6}" y="102" width="${lw + 1.2}" height="${len - 102}" rx="2.5" fill="${bcol}"/>`
        + (b === 'joggers' ? `<rect x="${x - lw / 2 - .6}" y="129" width="${lw + 1.2}" height="4" rx="1.5" fill="${shade(bcol, -.25)}"/>` : '')
        + (b === 'shortshorts' ? `<rect x="${x - lw / 2 - .6}" y="110" width="${lw + 1.2}" height="2" fill="#f4f4f2"/>` : '')
        + `<rect x="${x - lw / 2 - 2 + out}" y="132.5" width="${lw + 4}" height="8" rx="4" fill="${shc}"/><rect x="${x - lw / 2 - 2 + out}" y="138" width="${lw + 4}" height="2.5" rx="1.2" fill="${shade(shc, -.3)}"/>`
        + '</g>';
    };
    const torsoPath = `M${L},79 Q${L},70 ${L + 8},70 H${R - 8} Q${R},70 ${R},79 V106 H${L}Z`;
    const tankPath = `M${L + 4},70 H${L + 9} Q60,${top === 'sleeveless' ? 80 : 86} ${R - 9},70 H${R - 4} Q${R},76 ${R},84 V106 H${L} V84 Q${L},76 ${L + 4},70Z`;
    let torso = `<rect x="55" y="62" width="10" height="11" fill="${sk2}"/>`;
    const cape = c.extra === 'cape' ? `<path d="M${L + 2},72 L${R - 2},72 L${R + 12},128 Q60,134 ${L - 12},128Z" fill="#c62828"/><path d="M${L + 2},72 L${R - 2},72 L${R + 4},80 L${L - 4},80Z" fill="#9f1d1d"/>` : '';
    if (top === 'hoodie' || top === 'sleeveless') torso += `<ellipse cx="60" cy="71" rx="17" ry="6" fill="${shade(tcol, -.18)}"/>`;
    torso += `<path d="${torsoPath}" fill="${skin}"/>`;
    if (B.belly) torso += `<ellipse cx="60" cy="98" rx="${hw - 1}" ry="9" fill="${skin}"/>`;
    if (tank) torso += `<path d="${tankPath}" fill="${tcol}"/>` + (B.belly ? `<ellipse cx="60" cy="98" rx="${hw - 1}" ry="9" fill="${tcol}"/>` : '');
    else torso += `<path d="${torsoPath}" fill="${tcol}"/>` + (B.belly ? `<ellipse cx="60" cy="98" rx="${hw - 1}" ry="9" fill="${tcol}"/>` : '') + `<path d="M53.5,70 Q60,77 66.5,70" stroke="${shade(tcol, -.22)}" stroke-width="2" fill="none"/>`;
    if (top === 'singlet') torso += `<rect x="51.5" y="82" width="17" height="12" rx="1.5" fill="#fff"/><text x="60" y="91.2" text-anchor="middle" font-size="8" font-weight="700" font-family="Inter,system-ui,sans-serif" fill="#25232b">26</text>`;
    if (top === 'goldtank') torso += `<path d="M${L + 5},88 L${R},80 V84 L${L + 3},92Z" fill="#fff" opacity=".35"/>`;
    if (top === 'retrotee') torso += `<rect x="${L}" y="82" width="${hw * 2}" height="4" fill="#ec4899"/><rect x="${L}" y="88" width="${hw * 2}" height="4" fill="#f2c230"/>`;
    if (top === 'hoodie' || top === 'sleeveless') torso += `<rect x="${L + 5}" y="90" width="${hw * 2 - 10}" height="10" rx="4" fill="${shade(tcol, -.12)}"/><path d="M56.5,73 V83 M63.5,73 V83" stroke="#f4f4f2" stroke-width="1.3" stroke-linecap="round"/>`;
    if (top === 'longsleeve') torso += `<path d="M${L + 3},78 V104 M${R - 3},78 V104" stroke="${shade(tcol, -.18)}" stroke-width="1.3"/>`;
    torso += `<rect x="${L}" y="100" width="${hw * 2}" height="6" fill="${c.bottom === 'tights' ? shade(bc, -.35) : bc}"/>`;
    if (c.extra === 'belt') torso += `<rect x="${L - .5}" y="94" width="${hw * 2 + 1}" height="8" rx="1.5" fill="#6b3f1f"/><rect x="56" y="94.5" width="8" height="7" rx="1" fill="none" stroke="#d6b45a" stroke-width="1.6"/>`;
    if (c.extra === 'medal') torso += `<path d="M53,70 L58,86 M67,70 L62,86" stroke="#2f6fd6" stroke-width="3"/><circle cx="60" cy="89" r="5.5" fill="#e0b23a" stroke="#b8891f" stroke-width="1.2"/><path d="M60,86.2 l1,2 2.1,.2 -1.6,1.4 .5,2.1 -2,-1.1 -2,1.1 .5,-2.1 -1.6,-1.4 2.1,-.2Z" fill="#fff4c2"/>`;

    // faces: every expression is drawn; CSS shows the one named by data-face
    const ink = '#1d1a22', brow = shade(hc, -.3);
    const eyesN = `<g class="av-eyes"><ellipse cx="51" cy="45.5" rx="2.5" ry="3.1" fill="${ink}"/><ellipse cx="69" cy="45.5" rx="2.5" ry="3.1" fill="${ink}"/><circle cx="51.9" cy="44.3" r=".9" fill="#fff"/><circle cx="69.9" cy="44.3" r=".9" fill="#fff"/></g>`;
    const ln = d => `<path d="${d}" stroke="${ink}" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    const brows = (dl, dr) => `<path d="${dl} ${dr}" stroke="${brow}" stroke-width="2" fill="none" stroke-linecap="round"/>`;
    const face = {
      n: eyesN + brows('M47.5,39.5 Q51,37.5 54.5,39.5', 'M65.5,39.5 Q69,37.5 72.5,39.5') + ln('M55,55.5 Q60,59.5 65,55.5'),
      h: ln('M48,47 Q51,43 54,47 M66,47 Q69,43 72,47') + brows('M47.5,38.5 Q51,36 54.5,38.5', 'M65.5,38.5 Q69,36 72.5,38.5') + `<path d="M54,55 Q60,63.5 66,55Z" fill="#6b2433"/><path d="M56.5,58.6 Q60,60.8 63.5,58.6" stroke="#ef7c8e" stroke-width="1.6" fill="none"/>`,
      c: ln('M48,46 Q51,48.5 54,46 M66,46 Q69,48.5 72,46') + brows('M47.5,40 Q51,39 54.5,40', 'M65.5,40 Q69,39 72.5,40') + `<ellipse cx="60" cy="57" rx="1.9" ry="1.5" fill="#6b2433"/>`,
      y: ln('M48,46 Q51,48.5 54,46 M66,46 Q69,48.5 72,46') + brows('M47.5,38 Q51,36.5 54.5,38.5', 'M65.5,38.5 Q69,36.5 72.5,38') + `<ellipse cx="60" cy="57.5" rx="4" ry="5" fill="#6b2433"/>`,
      s: ln('M48,43 L53,45.5 L48,48 M72,43 L67,45.5 L72,48') + brows('M47.5,38 L54.5,40.5', 'M72.5,38 L65.5,40.5') + `<rect x="54" y="54.5" width="12" height="5" rx="2" fill="#fff" stroke="${ink}" stroke-width="1.3"/><path d="M54,57 H66 M58,54.5 V59.5 M62,54.5 V59.5" stroke="${ink}" stroke-width=".8"/>`,
      o: `<circle cx="51" cy="45.5" r="3.4" fill="#fff" stroke="${ink}" stroke-width="1.2"/><circle cx="69" cy="45.5" r="3.4" fill="#fff" stroke="${ink}" stroke-width="1.2"/><circle cx="51" cy="45.5" r="1.6" fill="${ink}"/><circle cx="69" cy="45.5" r="1.6" fill="${ink}"/>` + brows('M47,37.5 Q51,35 55,37.5', 'M65,37.5 Q69,35 73,37.5') + `<ellipse cx="60" cy="57.5" rx="2.8" ry="3.4" fill="#6b2433"/>`
    };
    const faces = Object.entries(face).map(([k, v]) => `<g class="av-f av-f-${k}">${v}</g>`).join('');
    const headBack = `<g class="av-head" style="transform-origin:60px 68px">${hairBack(c.hair, hc)}</g>`;
    const head = `<g class="av-head" style="transform-origin:60px 68px">`
      + `<circle cx="36" cy="47" r="5" fill="${skin}"/><circle cx="84" cy="47" r="5" fill="${skin}"/><circle cx="60" cy="44" r="24" fill="${skin}"/>`
      + `<circle cx="60" cy="44" r="24" class="av-flush" fill="#ff3b30" opacity="0"/>`
      + `<circle cx="45.5" cy="53" r="3.3" fill="#ff7f8e" opacity=".3"/><circle cx="74.5" cy="53" r="3.3" fill="#ff7f8e" opacity=".3"/><path d="M59,49 Q61.2,51.6 59,53" stroke="${sk2}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`
      + facial(c.facial, hc) + faces + hairFront(c.hair, hc) + glasses(c.glasses) + hat(c.hat, tcol)
      + (c.extra === 'headphones' ? `<path d="M34,46 C32,10 88,10 86,46" stroke="#25232b" stroke-width="3.2" fill="none"/><rect x="29" y="40" width="9" height="14" rx="4" fill="#25232b"/><rect x="82" y="40" width="9" height="14" rx="4" fill="#25232b"/><rect x="31" y="43" width="4" height="8" rx="2" fill="#7c3aed"/><rect x="85" y="43" width="4" height="8" rx="2" fill="#7c3aed"/>` : '')
      + `<g class="av-p av-p-sweat"><path d="M86,32 q3,5 0,7 q-3,-2 0,-7Z" fill="#7cc6f2"/><path d="M33,36 q2.5,4 0,6 q-2.5,-2 0,-6Z" fill="#7cc6f2"/></g>`
      + '</g>';
    const bar = (bent, cls) => { const y = 101.5, e = bent ? 7 : 0; return `<g class="av-p ${cls}"><path d="M2,${y + e} Q60,${y - e * 1.4} 118,${y + e}" stroke="#8a8f9c" stroke-width="2.6" fill="none"/>`
      + `<rect x="5" y="${y + e - 13}" width="6" height="26" rx="2" fill="#25232b" transform="rotate(${bent ? -14 : 0} 8 ${y + e})"/><rect x="11.5" y="${y + e - 9}" width="4" height="18" rx="1.5" fill="#d6402f" transform="rotate(${bent ? -14 : 0} 13.5 ${y + e})"/>`
      + `<rect x="109" y="${y + e - 13}" width="6" height="26" rx="2" fill="#25232b" transform="rotate(${bent ? 14 : 0} 112 ${y + e})"/><rect x="104.5" y="${y + e - 9}" width="4" height="18" rx="1.5" fill="#d6402f" transform="rotate(${bent ? 14 : 0} 106.5 ${y + e})"/></g>`; };
    const zzz = `<g class="av-p av-p-z" font-family="Inter,system-ui,sans-serif" font-weight="700" fill="#7c3aed"><text class="av-z1" x="88" y="34" font-size="10">z</text><text class="av-z2" x="96" y="22" font-size="13">z</text><text class="av-z3" x="106" y="8" font-size="16">Z</text></g>`;
    const pillow = '<g class="av-p av-p-nap"><ellipse cx="14" cy="141" rx="24" ry="7.5" fill="#f4f4f2" stroke="#c9c7c1"/></g>';
    const props = `<g class="av-p av-p-nap"><path d="M42,146 L42,122 Q42,110 54,110 L110,112 Q120,113 120,124 L120,146Z" fill="#a78bfa"/><path d="M42,122 Q42,110 54,110 L110,112 Q120,113 120,124" fill="none" stroke="#7c3aed" stroke-width="2"/><path d="M58,118 l4,4 m6,-4 l4,4 m6,-4 l4,4 m6,-4 l4,4 m6,-4 l4,4" stroke="#ddd6fe" stroke-width="1.6"/></g>`
      + `<g class="av-p av-p-spark" fill="#f2c230"><path d="M18,62 l2,5 5,2 -5,2 -2,5 -2,-5 -5,-2 5,-2Z"/><path d="M100,58 l1.6,4 4,1.6 -4,1.6 -1.6,4 -1.6,-4 -4,-1.6 4,-1.6Z"/><path d="M10,90 l1.2,3 3,1.2 -3,1.2 -1.2,3 -1.2,-3 -3,-1.2 3,-1.2Z"/></g>`
      + `<g class="av-p av-p-speed" stroke="#a3a2b3" stroke-width="2" stroke-linecap="round"><path d="M-14,84 H2 M-18,100 H0 M-12,116 H4"/></g>`;
    return `<svg class="av-svg" viewBox="-20 0 160 150" aria-hidden="true" focusable="false"><ellipse class="av-shadow" cx="60" cy="144.5" rx="${hw + 12}" ry="4" fill="#000" opacity=".12"/>` + pillow
      + `<g class="av-fig" style="transform-origin:60px 100px">${cape}${headBack}${leg('l')}${leg('r')}<g class="av-torso">${torso}</g>${arm('l')}${arm('r')}${head}</g>`
      + bar(false, 'av-p-bar') + bar(true, 'av-p-bar2') + props + zzz + pet(c.pet) + '</svg>';
  }

  // ---------- gags ----------
  // pose names map to CSS in avatar.css; face is one of n h c y s o; ms is how long it plays.
  const GAGS = {
    rest: [
      { pose: 'nap', face: 'c', ms: 7000, say: ['Rest day. I\'m not lazy, I\'m adapting.', 'Do not disturb. Growing muscles.', 'Recovery is training. Very intense training.', 'Five more minutes…'] },
      { pose: 'doze', face: 'c', ms: 5200, sayAt: .72, say: ['I\'m up! I\'m up!', 'Was not asleep. Was visualizing.'], wake: 'o' },
      { pose: 'yawn', face: 'y', ms: 3600, say: ['Big plans today. Couch, then other couch.', 'Foam roller? Never heard of her.'] }
    ],
    lift: [
      { pose: 'noodle', face: 's', ms: 5200, say: ['The bar is bending. Totally on purpose.', 'This is a warm-up. Please clap.', 'Who put the 45s on?'] },
      { pose: 'curl', face: 'h', ms: 4800, say: ['Curls for the girls, the boys, and everyone.', 'Just one more rep. Then three more.', 'Is it arm day every day? Asking for my arms.'] },
      { pose: 'flex', face: 'h', ms: 3800, say: ['Gains incoming.', 'Pump status: unreasonable.', 'Do you even lift? Oh wait, you do.'] }
    ],
    run: [
      { pose: 'run', face: 's', ms: 5000, say: ['Zone 2. Allegedly.', 'Pace: conversational. Conversation: gasping.', 'Runner\'s high loading…'] },
      { pose: 'sprint', face: 's', ms: 5200, sayAt: .72, say: ['Forgot my keys.', 'Strides done. Feeling fast. Was not fast.', 'Negative split? I split my snacks.'] },
      { pose: 'watch', face: 'o', ms: 4200, say: ['My watch says I ran through the ocean.', 'GPS lost signal. So did my legs.', 'Wait, that was a tempo?'] }
    ],
    idle: [
      { pose: 'wave', face: 'h', ms: 3000, say: ['Tap me. I do tricks.', 'Hydrate or diedrate.', 'Hey, nice calendar.'] },
      { pose: 'yawn', face: 'y', ms: 3600, say: ['Stretching counts as a workout, right?'] },
      { pose: 'flex', face: 'h', ms: 3600, say: ['Just flexing for no reason.'] }
    ]
  };
  // What kind of day is it? Done or planned work today decides; an empty day is a rest day.
  function dayMode() {
    if (!window.dash) return 'idle';
    const t = RF.today ? RF.today() : new Date().toISOString().slice(0, 10), out = new Set();
    const R = dash.data('runs'), A = dash.data('activities'), P = dash.data('plan');
    (R.data || []).forEach(r => { if (r.date === t) out.add('run'); });
    (A.data || []).forEach(a => { if (a.date === t) out.add(a.sport === 'training' ? 'lift' : a.sport === 'running' ? 'run' : 'idle'); });
    (P.data || []).forEach(p => { if (p.date === t) out.add(p.kind === 'lift' ? 'lift' : (p.kind === 'run' || p.kind === 'race') ? 'run' : 'idle'); });
    out.delete('idle'); if (out.size) return [...out][Math.floor(Math.random() * out.size)];
    return R.status === 'ok' && P.status === 'ok' ? 'rest' : 'idle';
  }
  const pick = a => a[Math.floor(Math.random() * a.length)];
  // play one gag on a stage element (.av); returns the line it says
  function play(stage, mode, bubble) {
    const g = typeof mode === 'object' ? mode : pick(GAGS[mode] || GAGS.idle);
    clearTimeout(stage._t1); clearTimeout(stage._t2);
    stage.dataset.pose = g.pose; stage.dataset.face = g.face;
    const line = pick(g.say);
    clearTimeout(stage._t3); clearTimeout(stage._t4);
    if (bubble) { bubble.hidden = true; stage._t3 = setTimeout(() => { bubble.querySelector('span').textContent = line; bubble.hidden = false; }, (g.sayAt || 0) * g.ms); stage._t4 = setTimeout(() => { bubble.hidden = true; }, g.ms + 1400); }
    if (g.wake) stage._t2 = setTimeout(() => { stage.dataset.face = g.wake; }, g.ms * .72);
    stage._t1 = setTimeout(() => { stage.dataset.pose = 'idle'; stage.dataset.face = 'n'; }, g.ms);
    return line;
  }

  // ---------- on-screen companion ----------
  const SNOOZE = 'griffin-avatar-snooze';
  const isOn = () => S().avatarOn !== false;
  const snoozed = () => localStorage.getItem(SNOOZE) === (RF.today ? RF.today() : '');
  const bub = h('div', { class: 'avc-bub', role: 'status', 'aria-live': 'polite', hidden: true }, h('span'));
  const stage = h('button', { class: 'av avc-me', type: 'button', 'aria-label': 'Your Griffin buddy. Tap for a trick.', 'data-pose': 'idle', 'data-face': 'n' });
  const x = h('button', { class: 'avc-x', type: 'button', 'aria-label': 'Hide buddy for today', text: '×' });
  const box = h('div', { class: 'avc', hidden: true }, bub, x, stage);
  document.body.appendChild(box);
  let drawn = '', timer = null;
  function paint() {
    const cfg = S().avatar;
    const key = JSON.stringify(resolve(cfg)); if (key !== drawn) { stage.innerHTML = svg(cfg); drawn = key; }
    box.hidden = !isOn() || snoozed();
    schedule();
  }
  function schedule() {
    clearTimeout(timer);
    if (box.hidden || document.visibilityState !== 'visible') return;
    timer = setTimeout(() => { if (!document.body.classList.contains('gs-on')) play(stage, dayMode(), bub); schedule(); }, 35e3 + Math.random() * 45e3);
  }
  stage.addEventListener('click', () => {
    if (!S().avatar) { RF.show && RF.show('avatar'); return; }
    play(stage, dayMode(), bub);
  });
  x.addEventListener('click', () => { localStorage.setItem(SNOOZE, RF.today()); paint(); RF.toast && RF.toast('Your buddy is off until tomorrow. Turn it off for good in Menu > Avatar.'); });
  document.addEventListener('visibilitychange', schedule);
  window.addEventListener('griffin-settings', paint);
  window.addEventListener('griffin-avatar-packs', () => { drawn = ''; paint(); });
  setTimeout(() => {
    paint();
    if (!box.hidden) setTimeout(() => { if (!S().avatar) { bub.querySelector('span').textContent = 'Hi! Tap me to make me look like you.'; bub.hidden = false; setTimeout(() => { bub.hidden = true; }, 6000); } else play(stage, dayMode(), bub); }, 2500);
  }, 1200);

  // ---------- builder (Menu > Avatar) ----------
  const SECTIONS = [
    { k: 'skin', label: 'Skin tone', kind: 'swatch' }, { k: 'body', label: 'Build', kind: 'thumb', crop: 'body' },
    { k: 'hair', label: 'Hair', kind: 'thumb', crop: 'head' }, { k: 'hairColor', label: 'Hair color', kind: 'swatch' },
    { k: 'facial', label: 'Facial hair', kind: 'thumb', crop: 'head' }, { k: 'glasses', label: 'Glasses', kind: 'thumb', crop: 'head' },
    { k: 'hat', label: 'Headwear', kind: 'thumb', crop: 'head' }, { k: 'top', label: 'Top', kind: 'thumb', crop: 'body' },
    { k: 'topColor', label: 'Top color', kind: 'swatch' }, { k: 'bottom', label: 'Bottoms', kind: 'thumb', crop: 'legs' },
    { k: 'bottomColor', label: 'Bottoms color', kind: 'swatch' }, { k: 'shoeColor', label: 'Shoes', kind: 'swatch' },
    { k: 'extra', label: 'Extras', kind: 'thumb', crop: 'body' }, { k: 'pet', label: 'Sidekick', kind: 'thumb', crop: 'pet' }
  ];
  const CROP = { head: '24 0 72 72', body: '18 40 84 80', legs: '24 92 72 56', pet: '-20 0 160 150' };
  let draft = null;
  const pane = document.getElementById('avatar');
  function build(keepDraft) {
    if (!pane) return;
    if (!keepDraft || !draft) draft = { ...DEFAULT, ...(S().avatar || {}) };
    const have = owned();
    const prev = h('div', { class: 'av avb-stage', 'data-pose': 'idle', 'data-face': 'n' });
    const pbub = h('div', { class: 'avc-bub avb-bub', hidden: true }, h('span'));
    const note = h('p', { class: 'rf-note avb-lock', hidden: true });
    const onT = h('input', { type: 'checkbox', checked: isOn() });
    onT.checked = isOn();
    const redraw = () => {
      prev.innerHTML = svg(draft, { preview: true });
      const lk = lockedIn(draft);
      note.hidden = !lk.length;
      if (lk.length) { const names = [...new Set(lk.map(l => PACKS[l.pack].name))]; note.replaceChildren('Trying on items from the ' + names.join(' and ') + '. Saving keeps your free picks; unlock the pack to keep the rest. ', ...[...new Set(lk.map(l => l.pack))].map(p => h('button', { class: 'linkish', type: 'button', text: 'Unlock ' + PACKS[p].name, onclick: () => unlock(p) }))); }
    };
    const sec = s => {
      const list = LISTS[s.k], grid = h('div', { class: 'avb-opts avb-k-' + s.kind });
      const mark = () => grid.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.id === draft[s.k])));
      list.forEach(it => {
        const lock = PACKS[it.pack].premium && !have.has(it.pack);
        const b = h('button', { class: 'avb-opt' + (lock ? ' locked' : ''), type: 'button', 'data-id': it.id, title: it.name + (lock ? ' (' + PACKS[it.pack].name + ')' : ''), 'aria-label': it.name + (lock ? ', in the ' + PACKS[it.pack].name : '') });
        if (s.kind === 'swatch') b.append(h('i', { style: 'background:' + it.c }));
        else { const t = h('span', { class: 'avb-thumb' }); t.innerHTML = svg({ ...draft, [s.k]: it.id }, { preview: true }).replace('viewBox="-20 0 160 150"', 'viewBox="' + CROP[s.crop] + '"'); b.append(t, h('span', { class: 'avb-name', text: it.name })); }
        if (lock) b.append(h('span', { class: 'avb-badge', text: '★' }));
        b.addEventListener('click', () => { draft[s.k] = it.id; mark(); redraw(); if (s.kind === 'swatch' || s.k === 'body') refreshThumbs(); });
        grid.append(b);
      });
      mark();
      return h('div', { class: 'avb-sec', 'data-k': s.k }, h('p', { class: 'eyebrow', text: s.label }), grid);
    };
    // swatch and build changes recolor every thumbnail
    const refreshThumbs = () => pane.querySelectorAll('.avb-sec').forEach(el => {
      const s = SECTIONS.find(z => z.k === el.dataset.k); if (s.kind !== 'thumb') return;
      el.querySelectorAll('.avb-opt').forEach(b => { b.querySelector('.avb-thumb').innerHTML = svg({ ...draft, [s.k]: b.dataset.id }, { preview: true }).replace('viewBox="-20 0 160 150"', 'viewBox="' + CROP[s.crop] + '"'); });
    });
    const tryBtn = (label, mode) => h('button', { class: 'chip', type: 'button', text: label, onclick: () => play(prev, mode, pbub) });
    const save = () => {
      const keep = resolve({ ...resolve(S().avatar), ...Object.fromEntries(Object.entries(draft).filter(([k, v]) => unlocked(k, v))) }); // locked picks fall back to the last saved look
      const lk = lockedIn(draft); GriffinStore.saveSettings({ avatar: keep, avatarOn: onT.checked });
      if (lk.length) build();
      RF.toast && RF.toast(lk.length ? 'Saved. Locked items were left off.' : 'Saved. Your buddy has the new look.');
    };
    const shop = h('div', { class: 'avb-shop' }, ...Object.entries(PACKS).filter(([, p]) => p.premium).map(([id, p]) => {
      const look = { ...draft }; Object.keys(LISTS).forEach(k => { const it = LISTS[k].find(z => z.pack === id && k !== 'hairColor' && k !== 'bottomColor' && k !== 'shoeColor'); if (it && !(k === 'topColor' && LISTS.top.some(z => z.pack === id))) look[k] = it.id; });
      const art = h('span', { class: 'avb-pack-art av', 'data-pose': 'idle', 'data-face': 'h' }); art.innerHTML = svg(look, { preview: true });
      const items = [...new Set(Object.keys(LISTS).flatMap(k => LISTS[k].filter(z => z.pack === id).map(z => z.name)))];
      return h('div', { class: 'avb-pack' }, art, h('div', null, h('h4', { text: p.name }), h('p', { class: 'rf-note', text: p.blurb }), h('p', { class: 'avb-items', text: items.join(' · ') }),
        have.has(id) ? h('span', { class: 'avb-own', text: 'Unlocked' }) : h('button', { class: 'tb-btn primary', type: 'button', text: p.price ? 'Unlock · ' + p.price : 'Unlock', onclick: () => unlock(id) })));
    }));
    pane.replaceChildren(h('div', { class: 'avb' },
      h('div', { class: 'avb-left' }, h('div', { class: 'rf-card avb-card' }, h('div', { class: 'avb-wrap' }, pbub, prev),
        h('div', { class: 'chips avb-try' }, tryBtn('Rest day', 'rest'), tryBtn('Lift day', 'lift'), tryBtn('Run day', 'run')),
        note,
        h('label', { class: 'avb-on' }, onT, h('span', { text: 'Show my buddy on screen' })),
        h('div', { class: 'cal-acts' }, h('button', { class: 'tb-btn primary', type: 'button', text: 'Save', onclick: save }), h('button', { class: 'tb-btn', type: 'button', text: 'Start over', onclick: () => { draft = { ...DEFAULT }; build(true); } })))),
      h('div', { class: 'avb-right' }, ...SECTIONS.map(sec), h('div', { class: 'avb-sec' }, h('p', { class: 'eyebrow', text: 'Packs' }), shop))));
    redraw();
  }
  async function unlock(packId) {
    if (!PACKS[packId] || !PACKS[packId].premium) return false;
    if (!paywall) { RF.toast && RF.toast(PACKS[packId].name + ' is coming soon. You can try it on now.'); return false; }
    let ok = false; try { ok = !!(await paywall(packId, PACKS[packId])); } catch (e) { console.error('avatar paywall', e); }
    if (ok) { grant(packId); }
    return ok;
  }
  // Record a pack as owned on this account. The payment flow calls this only after a verified purchase (see README).
  function grant(packId) {
    const cur = new Set(S().avatarPacks || []); cur.add(packId);
    GriffinStore.saveSettings({ avatarPacks: [...cur] });
    window.dispatchEvent(new Event('griffin-avatar-packs'));
    if (wasOpen) build(true);
  }
  let wasOpen = false;
  window.addEventListener('rf-tab', () => { const open = !!(pane && RF.sheet && RF.sheet() === 'avatar'); if (open && !wasOpen) build(); wasOpen = open; });

  // menu entry
  const menu = document.getElementById('hx-actions');
  if (menu) { const mb = h('button', { class: 'tb-btn', type: 'button', text: 'Avatar', onclick: () => RF.show && RF.show('avatar') }); const first = menu.querySelector('.tb-btn'); if (first && first.nextSibling) menu.insertBefore(mb, first.nextSibling); else menu.appendChild(mb); }

  // ---------- public API (for the monetization work) ----------
  window.GriffinAvatar = {
    svg, packs: PACKS, catalog: LISTS, defaults: DEFAULT, gags: GAGS,
    owned, isUnlocked: (slot, id) => unlocked(slot, id),
    // fn() returns the owned pack ids (array or Set), for example read from a server-verified entitlements doc
    setEntitlementProvider: fn => { entitlementProvider = typeof fn === 'function' ? fn : null; window.dispatchEvent(new Event('griffin-avatar-packs')); },
    // fn(packId, pack) runs checkout and resolves true once the purchase is confirmed
    setPaywall: fn => { paywall = typeof fn === 'function' ? fn : null; },
    unlock, grant, play: (mode) => play(stage, mode || dayMode(), bub), dayMode
  };
})();
