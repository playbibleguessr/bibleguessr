// BibleGuessr · the hall before a fight. The menus and the room are in the same boxing hall as the game (brawl.css
// draws it: the ring, the big screen, the fighters), and this file puts on what happens there meanwhile.
//
// attract()  the menu and solo's settings (there the ring holds the heavy bag instead of a challenger: bagPlay):
//            a title screen that can be played with. The big screen carries the
//            game's name. On the menu the two ways in (solo, a brawl) are two lit signs that stand in the hall at
//            the ring's sides (in front of it on a narrow screen): attract({ signs }) puts them up. In the ring stand the player's animal and a challenger: the pointer leads the player's
//            animal about the ring and a click throws its punch; the challenger is the computer's, and it comes at
//            you. Whoever is knocked down, the bell rings, and the next animal in line walks in. Along the ring's
//            apron a band of lamps carries today's verse, and a tap on it says where the verse is from.
// lineup()   a room that is filling. The big screen carries the room's number, its code to scan and its link;
//            everyone who is in stands in the ring as the animal they picked, the computer's fighters too.
//            While they wait they can spar, each leading their own animal with the pointer (hear() takes in what
//            the others do; env.spar(m) says what I do).
//
// It only shows things: app.js says who is in the room. The verses of the day are /daily.json
// (bible-tools/build_daily.py writes it): one a day, the same for everyone whose calendar shows the same date.
import { icon, typeOut, champBadge } from '/js/arcade.js';
import { fighterHTML, FIGHTERS } from '/bible/brawl.js';
import { wearKey } from '/bible/wardrobe.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const T = {
  en: {
    today: "Today's verse", where: 'Where?', bell: 'Ring the bell', hint: mouse ? 'Click to punch' : 'Tap to punch', miss: 'Miss',
    room: 'Room', copy: 'Copy link', host: 'Host', me: 'You', team0: 'Red team', team1: 'Blue team',
  },
  zh: {
    today: '今日经文', where: '出处？', bell: '敲铃开打', hint: mouse ? '点击出拳' : '点一下出拳', miss: '打空',
    room: '房间号', copy: '复制链接', host: '房主', me: '我', team0: '红队', team1: '蓝队',
  },
};

// ---------- the verse of the day ----------
// /daily.json is { v: [[book, 书卷, chapter, verse, words, 经文, short book], ...] } in the order they are shown.
// Add ?day=1 to the address to see tomorrow's verse, ?day=2 for the day after, and so on.
const DAY_MS = 864e5;
const AHEAD = Math.round(Number(new URLSearchParams(location.search).get('day'))) || 0;
const dayNumber = () => { const d = new Date(Date.now() + AHEAD * DAY_MS); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS); };
let dailyList = null;
const dailyVerses = () => {
  if (!dailyList) {
    dailyList = fetch('/daily.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => (d.v && d.v.length ? d.v : null))
      .catch(() => { dailyList = null; return null; });      // no verse today: the band stays dark, and is asked for again next time
  }
  return dailyList;
};
const RIBBON_SPEED = 46;      // px a second, when a verse is longer than the band

// ---------- sparring on the menu ----------
// Places are in hundredths of the ring's width. Lengths that depend on how big the animals stand are in
// fighter-widths. Times are ms.
const SPAR = {
  hp: 80, jab: 8, hit: 14,                  // what each starts with · what the player's punch takes · what the challenger's takes
  tougher: [12, 144, 25, 260],              // every challenger beaten in a row: the next has this much more (up to this), and draws back this much quicker (down to this)
  left: 15, right: 85, home: [31, 69],      // the ropes · where each stands when nothing is on
  walk: 58, stalk: 30, rush: 62, flee: 120, shove: 260,      // speeds: hundredths of the ring a second
  gap: 0.6, reach: 0.96, knock: 0.4,        // as near as two can stand · how far a punch lands · how far a hit throws
  land: 95,                                 // from the start of a punch to where it lands
  cool: 320,                                // before the player can punch again
  reel: 240,                                // a hit challenger is out of its stride for this long
  wind: 400,                                // the challenger draws back before it punches: the time to get out of the way
  quiet: 4000,                              // nothing from the player for this long: the challenger holds off
  over: 14000,                              // and for this long: the bout is called off
  rest: 2800,                               // somebody is down: until the next one walks in
};

// ---------- the ring's canvas has depth (2026-12-16, the user's wish) ----------
// An animal the pointer leads walks to and fro on the canvas as well as along it. `y` is where its feet are, in
// hundredths of the ring's height: from the far ropes (far) to the canvas's near edge (near); f and b are the two rows
// everyone stands in (brawl.css). The canvas is drawn narrower at the back, so the ropes stand further in there
// (l, r: at the far edge, at the near one). Whoever stands nearer is drawn over whoever stands further back, and a
// punch lands only on what is about as deep in the ring as the glove (band). walk: hundredths of the height a second.
// The pointer leads the animal by its middle, not by its feet (lead: how far up it that is, in its own heights), so
// pointing at somebody's chest brings mine level with them.
const FLOOR = { far: 45, near: 68.5, f: 66, b: 46, l: [27, 14], r: [73, 86], band: 6.5, walk: 44, lead: 0.42 };
const deep = (y) => clamp((y - FLOOR.far) / (FLOOR.near - FLOOR.far), 0, 1);
const ropeL = (y) => FLOOR.l[0] + (FLOOR.l[1] - FLOOR.l[0]) * deep(y);
const ropeR = (y) => FLOOR.r[0] + (FLOOR.r[1] - FLOOR.r[0]) * deep(y);
const rowY = (row) => (row === 'b' ? FLOOR.b : FLOOR.f);
const level = (a, b) => Math.abs(a.y - b.y) <= FLOOR.band;
// put an animal where it stands (--ys: a low ring's rows stand a little lower, brawl.css)
function stand(el, x, y) {
  if (!el) return;
  el.style.left = `${x.toFixed(2)}%`;
  el.style.top = `calc(${y.toFixed(2)}% + var(--ys, 0%))`;
  el.style.setProperty('--z', String(Math.round(y)));
}
// where the pointer is on the ring: x in hundredths of its width, y the depth it asks for
function pointAt(ring, e) {
  const r = ring.getBoundingClientRect();
  if (!r.width || !r.height) return { x: 50, y: FLOOR.f };
  const body = ring.querySelector('.fighter');
  const up = body ? (body.offsetHeight / r.height) * 100 * FLOOR.lead : 12;
  return { x: ((e.clientX - r.left) / r.width) * 100, y: clamp(((e.clientY - r.top) / r.height) * 100 + up, FLOOR.far, FLOOR.near) };
}
// a step in depth towards `to`, no longer than `most`: says whether it moved
function stepY(F, to, most) {
  const d = to - F.y;
  if (Math.abs(d) < 0.05) return false;
  F.y += clamp(d, -most, most);
  return true;
}

// where n fighters stand in the ring: half on each side, facing in (the same places as in a brawl)
function spots(n, left = Math.ceil(n / 2)) {
  return Array.from({ length: n }, (_, k) => {
    const onLeft = k < left;
    const m = onLeft ? left : n - left;
    const j = onLeft ? k : k - left;
    const x = Math.min(43, 32 + 5 * (m - 1)) - j * (m > 1 ? Math.min(14, 28 / (m - 1)) : 0);
    const front = (m - 1 - j) % 2 === 0;
    return { x: onLeft ? x : 100 - x, row: front ? 'f' : 'b', side: onLeft ? 'l' : 'r' };
  });
}

// env: { host, lang(), fighter(), ref(b, c, v), tag(), sound(name, v), store: { get, set },
//        spar(m): say a move of the room's sparring to the others in the room (optional) }
export function createHall(env) {
  const { host } = env;
  const lang = () => env.lang();
  const t = (key) => (T[lang()] || T.en)[key] ?? key;
  let rest = 'name';        // what the title screen's big screen shows between knockouts: the game's name, or (while solo is being set) an example verse
  let typing = null;        // the example verse, while it is being typed out
  let mode = '';           // '' | 'show' | 'lineup'
  let run = 0;             // every start has a number: whatever an older start still has waiting gives up
  let shown = '';          // what the arena on screen was built for
  let worded = '';         // in which language a room's words on screen are written
  let people = '';         // who the ring on screen was drawn for
  let seen = new Set();    // who has already walked in
  let ticking = 0;         // the sparring's animation frame
  let fitter = null;
  let foeNow = -1;         // which animal is the challenger in the menu's ring just now (the daily duel and solo start against it)
  let pinned = false;      // the ring and the big screen are held where the menu had them (pin)
  const timers = new Set();
  const live = (mine) => mine === run && host.isConnected && !!$('#hall-arena', host);
  const sleep = (ms, mine) => new Promise((done) => {
    const id = setTimeout(() => { timers.delete(id); done(live(mine)); }, ms);
    timers.add(id);
  });
  function stop() {
    run += 1;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    cancelAnimationFrame(ticking);
    ticking = 0;
    if (fitter) { fitter.disconnect(); fitter = null; }
  }
  const frame = (cls, glass, ring, tail = '', more = '') => `
    <div class="arena hall-arena ${cls}" id="hall-arena">
      ${more}
      <div class="jumbo-spot"><i class="jumbo-rig"></i><div class="jumbo" id="hall-jumbo" data-state="off">
        <div class="jumbo-glass"><div class="jumbo-pic" id="hall-glass">${glass}</div></div>
      </div></div>
      <div class="ring-box">
        <img class="ring-art" src="/img/ring.png?v=4" alt="" draggable="false">
        <div class="ring" id="hall-ring">${ring}</div>
      </div>
      ${tail}
    </div>`;
  function screen(state) {
    const el = $('#hall-jumbo', host);
    if (!el || el.dataset.state === state) return;
    el.dataset.state = state;
    const glass = $('#hall-glass', host);
    if (glass && !reduced) { glass.classList.remove('tune'); void glass.offsetWidth; glass.classList.add('tune'); }
  }
  function pop(el, text, cls) {
    const at = el && $('.ft-pop', el);
    if (!at) return;
    const b = document.createElement('b');
    b.className = `bw-pop ${cls}`;
    b.textContent = text;
    at.append(b);
    setTimeout(() => b.remove(), 1500);
  }
  // start a one-shot animation over again, even while it is still running
  const again = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

  // ---------- the menu: a title screen that can be played with ----------
  const rival = () => (env.fighter() + 3) % FIGHTERS.length;
  const myWear = () => (env.wear ? env.wear() : null);      // what I have on (the shop)
  const ft = (id, an, side, x, k, more = '', wear = null) => `
    <div class="ft" id="${id}" data-side="${side}" data-row="f" style="left:${x}%;--k:${k}">
      ${more}<div class="ft-bars"><i class="hpb"><u></u><b></b></i></div>
      <div class="ft-body">${fighterHTML(an, '', true, wear)}</div><span class="ft-pop"></span>
    </div>`;
  // The menu's ways in: shop signs standing in a row in front of the ring (two rows of two on a phone), each with
  // the player's animal on it and something to say what it is: the bag, a rival, the champion's belt, a crowd.
  // signs: [{ id, name, sub, with: 'bag' | 'rival' | 'belt' | 'crowd', art: which board (skin.css), soon: the
  // word on a sign whose way in is not open yet (it cannot be pressed) }], or null for none (solo's settings are in
  // the same hall without them). app.js gives each its click.
  const beside = (s) => {
    const me = fighterHTML(env.fighter(), '', false, myWear());
    const n = env.fighters ? env.fighters.length : 16;
    if (s.with === 'rival') return me + fighterHTML(rival());
    if (s.with === 'belt') return `${me}<img class="hs-belt" src="/img/road-belt.png?v=1" alt="" width="436" height="235" draggable="false">`;
    if (s.with === 'crowd') return fighterHTML((env.fighter() + 5) % n) + me + fighterHTML((env.fighter() + 11) % n);
    return `${me}<i class="mini-bag"></i>`;
  };
  const signHTML = (s) => `
      <button class="hall-sign${s.soon ? ' soon' : ''}" id="${esc(s.id)}" type="button" data-art="${esc(s.art || 'l')}"${s.soon ? ` disabled aria-label="${esc(`${s.name}: ${s.soon}`)}"` : ''}>
        <span class="hs-case"><span class="hs-glass">
          <span class="hs-pair${s.with === 'crowd' ? ' crowd' : ''}">${beside(s)}</span>
          <b class="hs-name" style="--n:${[...String(s.name)].length}">${esc(s.name)}</b>
          <small class="hs-sub">${esc(s.sub)}</small>
        </span></span>
        ${s.soon ? `<i class="hs-soon">${esc(s.soon)}</i>` : ''}
        <i class="hs-chain" aria-hidden="true"></i>
      </button>`;
  function putSigns(signs) {
    const arena = $('#hall-arena', host);
    if (!arena) return;
    const want = signs && signs.length ? JSON.stringify(signs) : '';
    const box = $('.hall-signs', arena);
    arena.classList.toggle('signed', !!want);
    if (box && box.dataset.for === want) return;
    if (box) box.remove();
    // the two trees the boards hang from in a wide hall (hall.css): they stand behind everything else in the hall
    // (in a strip as wide as the window, which cuts them at the window's sides: .hall-grove)
    if (!want) { for (const grove of arena.querySelectorAll('.hall-grove')) grove.remove(); return; }
    if (!$('.hall-grove', arena)) arena.insertAdjacentHTML('afterbegin', '<i class="hall-grove" aria-hidden="true"><i class="hall-hang a"></i><i class="hall-hang b"></i><i class="hall-tree a"></i><i class="hall-tree b"></i></i>');
    arena.insertAdjacentHTML('beforeend', `<nav class="hall-signs">${signs.map(signHTML).join('')}</nav>`);
    $('.hall-signs', arena).dataset.for = want;
  }
  // prep: solo is being set under the hall, so the big screen is the example verse's (sample, card). The ring is
  // the menu's own, with the challenger in it (since 2026-12-25 solo is a fight with the computer, not the heavy
  // bag), so going from the menu to the desk and back builds nothing anew and nothing in the hall moves.
  // daily: what the daily duel's key says, { name, sub, chip, done } (the menu only; app.js gives it its click).
  function attract({ signs = null, prep = false, daily = null } = {}) {
    const key = `show/${lang()}/${env.fighter()}/${wearKey(myWear())}`;
    rest = prep ? 'sample' : 'name';
    if (mode === 'show' && shown === key && $('#hall-arena', host)) {
      if (!prep) unpin();
      putSigns(signs);
      $('#hall-arena', host).classList.toggle('prep', prep);
      $('#hall-arena', host).classList.remove('going');
      dailyKey(daily);
      if ($('#hall-jumbo', host).dataset.state !== 'ko') screen(rest);
      return;
    }
    stop();
    pinned = false;
    mode = 'show';
    shown = key;
    const known = !!env.store.get('clack-bible-sparred', false);
    host.innerHTML = frame(`hall-title${known ? ' known' : ''}`, `
        <div class="hall-name"><img class="hn-emblem" src="/img/emblem.png?v=4" alt="" width="381" height="373" draggable="false"><div class="hn-words"><h1 class="hn-mark" translate="no">BibleGuessr</h1><p class="hn-tag">${esc(env.tag())}</p></div></div>
        <div class="hall-ko" aria-hidden="true"><b>K.O.</b></div>
        <ul class="hall-skills" id="hall-skills"></ul>
        <div class="hall-sample"><p class="smp-verse" id="smp-verse"><i class="smp-tag" id="smp-tag"></i><span id="smp-text"></span></p><div class="smp-foot"><ol class="smp-pips" id="smp-pips" aria-hidden="true"></ol><b class="smp-time" id="smp-time"></b></div></div>`, `
        ${ft('hall-a', env.fighter(), 'l', SPAR.home[0], 0, `<i class="hall-hint" aria-hidden="true">${esc(t('hint'))}</i>`, myWear())}
        <b class="hall-mark" id="hall-mark" aria-hidden="true">VS</b>
        ${ft('hall-b', rival(), 'r', SPAR.home[1], 1)}
        <button class="hall-bell" id="hall-bell" type="button" aria-label="${esc(t('bell'))}"><img src="/img/bell.png?v=4" alt="" width="357" height="350" draggable="false"><img class="rung" src="/img/bell-ring.png?v=4" alt="" width="418" height="350" draggable="false"></button>
        <button class="hall-ribbon" id="hall-ribbon" type="button" hidden></button>`,
    '<button class="hall-daily" id="hall-daily" type="button" hidden><i class="hd-wind" aria-hidden="true"><s style="--i:0"></s><s style="--i:1"></s><s style="--i:2"></s><s style="--i:3"></s><s style="--i:4"></s><s style="--i:5"></s><s style="--i:6"></s><s style="--i:7"></s><s style="--i:8"></s><s style="--i:9"></s><s style="--i:10"></s><s style="--i:11"></s><s style="--i:12"></s><s style="--i:13"></s></i><span class="hd-face"><b class="hd-name"></b><small class="hd-sub"></small></span><i class="hd-chip" hidden></i></button>');
    $('#hall-arena', host).style.setProperty('--crowd', '1.3');
    $('#hall-jumbo', host).dataset.state = rest;
    $('#hall-arena', host).classList.toggle('prep', prep);
    putSigns(signs);
    dailyKey(daily);
    today(run);
    spar(run);
  }
  // The big screen introduces the daily duel's three skills (app.js: dailyGo, the first time the key is pressed):
  // rows is their list, '' puts the name back. While it is up it is what the screen rests on (a knockout in the
  // menu's sparring comes back to it).
  function brief(rows) {
    const el = $('#hall-skills', host);
    if (!el || mode !== 'show') return;
    if (rows) { el.innerHTML = rows; rest = 'skills'; } else if (rest === 'skills') rest = 'name'; else return;
    if ($('#hall-jumbo', host).dataset.state !== 'ko') screen(rest);
  }
  // The daily duel's key, between the ring and the signs: the first thing to press on the menu (the user's wish,
  // 2026-12-25). name: what it is called · sub: the small line under it · chip: a plate on its corner (how many
  // days in a row), or '' · done: today's is played (the key leads to the day's board, and stops calling out).
  function dailyKey(d) {
    const el = $('#hall-daily', host);
    if (!el) return;
    if (!d) { el.hidden = true; return; }
    el.hidden = false;
    el.classList.toggle('done', !!d.done);
    const name = $('.hd-name', el), sub = $('.hd-sub', el), chip = $('.hd-chip', el);
    if (name.textContent !== d.name) { name.textContent = d.name; name.style.setProperty('--n', String([...String(d.name)].length)); }
    if (sub.textContent !== d.sub) sub.textContent = d.sub;
    chip.hidden = !d.chip;
    if (chip.textContent !== (d.chip || '')) chip.textContent = d.chip || '';
  }
  // Where the ring and the big screen stand on the page just now, and how large an animal is drawn in the ring.
  // The menu's signs give way to solo's desk, which is taller than the small print it replaces, so the hall over
  // it is a little lower, and everything laid out by the hall's height would shift. pin() holds the ring, the
  // screen and the animals exactly where rects() found them (nothing in the hall moves when the desk comes up);
  // a window that changes size lets go of them, and so does the menu coming back.
  function rects() {
    const arena = $('#hall-arena', host);
    const ring = arena && $('.ring-box', arena), spot = arena && $('.jumbo-spot', arena);
    const f = arena && $('#hall-a .fighter', arena);
    if (!ring || !spot || !f) return null;
    const r = ring.getBoundingClientRect(), p = spot.getBoundingClientRect();
    return { ring: { w: r.width, bottom: r.bottom }, spot: { w: p.width, h: p.height }, f: parseFloat(getComputedStyle(f).getPropertyValue('--f')) || 0, fw: f.getBoundingClientRect().width };
  }
  function unpin() {
    if (!pinned) return;
    pinned = false;
    const arena = $('#hall-arena', host);
    if (!arena) return;
    const ring = $('.ring-box', arena), spot = $('.jumbo-spot', arena);
    for (const k of ['--rw', '--f', 'bottom']) ring.style.removeProperty(k);
    for (const k of ['width', 'height']) spot.style.removeProperty(k);
  }
  // true when they are held; false when the desk leaves no room for the ring where it was (a phone)
  function pin(keep) {
    const arena = $('#hall-arena', host);
    if (!keep || !arena) return false;
    const ring = $('.ring-box', arena), spot = $('.jumbo-spot', arena);
    const a = arena.getBoundingClientRect();
    const bottom = a.bottom - keep.ring.bottom;
    if (bottom < 0) return false;
    ring.style.setProperty('--rw', `${keep.ring.w}px`);
    ring.style.bottom = `${bottom}px`;
    spot.style.width = `${keep.spot.w}px`;
    spot.style.height = `${keep.spot.h}px`;
    // the animals: as large as they were (their size is worked out from the hall's height)
    const f = $('#hall-a .fighter', arena);
    // (--f is a sum the browser works out where it is used, so it is measured on a ruler a hundred of them long)
    let one = 0;
    if (f) {
      const ruler = document.createElement('i');
      ruler.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;height:0;width:calc(var(--f) * 100)';
      f.parentNode.appendChild(ruler);
      one = ruler.getBoundingClientRect().width / 100;
      ruler.remove();
    }
    const wide = f ? f.getBoundingClientRect().width : 0;
    if (one > 0 && wide > 0 && keep.fw > 0) ring.style.setProperty('--f', `${(one * keep.fw / wide).toFixed(3)}px`);
    pinned = true;
    return true;
  }
  window.addEventListener('resize', () => unpin());

  // Today's verse on the band of lamps along the ring's apron. It says the verse and asks where it is from; a tap
  // answers, and the answer stays up for the rest of the day. A verse too long for the band runs along it.
  // (It was taken off when the daily duel's key was laid on the apron, 2026-12-25, and put back the same day at
  // the user's wish: the key now hangs under the ring.)
  async function today(mine) {
    const list = await dailyVerses();
    if (!live(mine)) return;
    const el = $('#hall-ribbon', host);
    if (!el || !list) return;
    const n = dayNumber();
    const v = list[((n % list.length) + list.length) % list.length];
    const zh = lang() === 'zh';
    const text = v[zh ? 5 : 4];
    const ref = `${v[zh ? 1 : 0]} ${v[2]}:${v[3]}`;
    let told = env.store.get('clack-bible-day', 0) === n;
    const words = `<span class="hr-text">${esc(text)}</span>`;
    el.innerHTML = `<b class="hr-tag">${esc(t('today'))}</b><span class="hr-run" lang="${zh ? 'zh-Hans' : 'en'}"><span class="hr-move">${words}${words}</span></span><i class="hr-ref"></i>`;
    const move = $('.hr-move', el), box = $('.hr-run', el);
    const paint = () => {
      $('.hr-ref', el).textContent = told ? ref : t('where');
      el.classList.toggle('told', told);
      el.setAttribute('aria-label', `${t('today')}: ${text} ${told ? ref : t('where')}`);
    };
    // runs only if one telling of the verse is wider than the band
    const fit = () => {
      move.classList.remove('run');
      const first = move.firstElementChild;
      const one = first.getBoundingClientRect().width;                                       // the verse and the gap after it
      const words = one - (parseFloat(getComputedStyle(first).paddingRight) || 0);
      const long = words > box.clientWidth - (parseFloat(getComputedStyle(box).paddingLeft) || 0);
      el.classList.toggle('long', long);
      if (!long || reduced) return;
      move.style.animationDuration = `${Math.max(8, Math.round(one / RIBBON_SPEED))}s`;
      void move.offsetWidth;
      move.classList.add('run');
    };
    paint();
    el.hidden = false;
    el.addEventListener('click', () => {
      if (told) return;
      told = true;
      env.store.set('clack-bible-day', n);
      env.sound('select');
      paint();
      fit();
    });
    fit();
    fitter = new ResizeObserver(fit);
    fitter.observe(el);
    // and when a font comes in after it was measured (the pixel fonts load in pieces): it may run where it fits, or
    // stand still where it does not (2026-12-16)
    if (document.fonts) {
      const again = () => { if (el.isConnected) fit(); else document.fonts.removeEventListener('loadingdone', again); };
      document.fonts.addEventListener('loadingdone', again);
    }
  }

  // The ring on the menu. The player's animal (a) follows the pointer along the ring and punches on a click; the
  // challenger (b) is run from here. Nothing is at stake and nothing is kept but the tally on the canvas.
  function spar(mine) {
    const arena = $('#hall-arena', host), ring = $('#hall-ring', host);
    const mark = $('#hall-mark', host), bell = $('#hall-bell', host);
    const A = { el: $('#hall-a', host), x: SPAR.home[0], y: FLOOR.f, hp: SPAR.hp, most: SPAR.hp, shove: 0, busy: 0 };
    const B = { el: $('#hall-b', host), x: SPAR.home[1], y: FLOOR.f, hp: SPAR.hp, most: SPAR.hp, shove: 0, an: rival() };
    foeNow = B.an;
    const score = [0, 0];
    let streak = 0;            // challengers beaten one after another
    let on = false;            // a bout is being fought
    let down = false;          // somebody is on the canvas: nothing happens until the next one walks in
    let armed = !reduced;      // does the animal follow the pointer? (asked for less motion: only once the ring has been clicked)
    let inside = false;        // the pointer is over the ring
    let aim = null;            // where it is
    let heard = 0;             // when the player last did anything
    let missed = 0;            // when "miss" was last said
    let last = 0;
    let foe = { does: 'wait', until: 0, took: 0, tookAt: 0 };

    const width = () => { const w = ring.clientWidth; return w ? ($('.fighter', A.el).offsetWidth / w) * 100 : 16; };
    const place = (F) => stand(F.el, F.x, F.y);
    const bar = (F) => F.el.style.setProperty('--hp', `${Math.round((F.hp / F.most) * 100)}%`);
    const fill = () => { for (const F of [A, B]) { F.hp = F.most; F.shove = 0; bar(F); } };
    // the two never stand in each other: one may step level with the other only where there is room beside it
    const roomFor = (F, y) => Math.abs(y - (F === A ? B : A).y) > FLOOR.band || B.x - A.x >= width() * SPAR.gap - 0.05;
    const walkY = (F, to, most) => { const was = F.y; if (!stepY(F, to, most)) return false; if (!roomFor(F, F.y)) { F.y = was; return false; } return true; };
    // a step towards `to`, no longer than `most`: says whether it moved
    const step = (F, to, most) => {
      const d = to - F.x;
      if (Math.abs(d) < 0.05) return false;
      F.x += clamp(d, -most, most);
      return true;
    };
    function ding() {
      again(bell, 'struck');
      again($('.ring-box', arena), 'lit');
    }
    function wake() {
      if (ticking || !live(mine)) return;
      last = performance.now();
      ticking = requestAnimationFrame(tick);
    }

    function begin() {
      if (on || down) return;
      on = true;
      fill();
      arena.classList.add('bout', 'known');
      env.store.set('clack-bible-sparred', true);
      foe = { does: 'stalk', until: performance.now() + 450 + Math.random() * 500, took: 0, tookAt: 0 };
      ding();
      env.sound('bell');
      wake();
    }
    // nobody has played for a while: both go back to their corners
    function callOff() {
      on = false;
      arena.classList.remove('bout');
      B.el.classList.remove('wind');
      fill();
      foe = { does: 'wait', until: 0, took: 0, tookAt: 0 };
    }

    // the player's punch
    function swing() {
      const now = performance.now();
      if (down || now < A.busy) return;
      A.busy = now + SPAR.cool;
      if (!on) begin();
      again(A.el, 'jab');
      env.sound('move', 0.6);
      sleep(SPAR.land, mine).then((ok) => {
        if (!ok || down || !on) return;
        if (B.x - A.x <= width() * SPAR.reach && level(A, B)) { hit(B, SPAR.jab, 1); return; }
        // it met nothing: said once in a while, not at every swing
        if (performance.now() - missed > 1600) { missed = performance.now(); pop(A.el, t('miss'), 'tier'); }
      });
    }
    function hit(F, dmg, dir) {
      const now = performance.now();
      F.hp = Math.max(0, F.hp - dmg);
      bar(F);
      pop(F.el, `-${dmg}`, 'dmg');
      F.el.style.setProperty('--kx', String(dir));
      again(F.el, 'hurt');
      F.shove = dir * width() * SPAR.knock;
      env.sound(F === A ? 'hurt' : 'land');
      if (F === B) {
        foe.took = now - foe.tookAt < 1500 ? foe.took + 1 : 1;
        foe.tookAt = now;
        // a punch already drawn back is thrown all the same; anything else it was doing is knocked out of it
        if (foe.does !== 'wind' && foe.does !== 'thrown') { foe.does = 'reel'; foe.until = now + SPAR.reel; }
      }
      if (F.hp <= 0) fall(F);
    }
    function fall(F) {
      const won = F === B;
      on = false;
      down = true;
      score[won ? 0 : 1] += 1;
      A.shove = B.shove = 0;
      B.el.classList.remove('wind');
      F.el.classList.remove('hurt', 'jab', 'go');
      F.el.classList.add('ko');
      (won ? A : B).el.classList.add('win');
      pop(F.el, 'K.O.', 'tier ko');
      mark.textContent = `${score[0]} : ${score[1]}`;
      mark.classList.add('scored');      // not 'tally': that is the score bar's name (bible.css), and its rules would reach the mark
      screen('ko');
      ding();
      env.sound('bell3');
      env.sound('faint');
      sleep(520, mine).then((ok) => { if (ok) env.sound(won ? 'win' : 'lose'); });
      sleep(SPAR.rest, mine).then((ok) => { if (ok) next(won); });
    }
    // The winner stays on. A beaten challenger is followed by the next animal in line; a beaten player comes back.
    function next(won) {
      const F = won ? B : A;
      down = false;
      aim = null;            // both go back to their corners, wherever the pointer was left: it leads again once it moves
      arena.classList.remove('bout');
      screen(rest);
      for (const X of [A, B]) X.el.classList.remove('ko', 'win', 'hurt', 'jab', 'wind', 'go');
      streak = won ? streak + 1 : 0;
      B.most = Math.min(SPAR.tougher[1], SPAR.hp + streak * SPAR.tougher[0]);
      fill();
      if (won) {
        do { B.an = (B.an + 1) % FIGHTERS.length; } while (B.an === env.fighter());
        foeNow = B.an;
        $('.ft-body', B.el).innerHTML = fighterHTML(B.an, '', true);
      }
      F.x = SPAR.home[won ? 1 : 0];
      F.y = FLOOR.f;
      place(F);
      again(F.el, 'walk-in');
      foe = { does: 'wait', until: 0, took: 0, tookAt: 0 };
      wake();
    }

    // what the challenger does next
    function think(now, dt, w) {
      const near = A.x + (level(A, B) ? w * SPAR.gap : w * 0.2);
      const to = (x) => clamp(x, near, ropeR(B.y));
      // it comes level with the player as it closes in, a little slower than the player walks: a step aside while it
      // draws back is a way out of its punch
      if (foe.does === 'stalk' || foe.does === 'rush') walkY(B, A.y, FLOOR.walk * 0.55 * dt);
      switch (foe.does) {
        case 'stalk':       // comes to a step and a half off and waits there; crowded, it gives a little ground, no more
          if (B.x - A.x > w * 1.6) step(B, to(A.x + w * 1.6), SPAR.stalk * dt);
          else if (B.x - A.x < w * 1.05) step(B, to(A.x + w * 1.05), SPAR.stalk * dt);
          if (now >= foe.until) { foe.does = 'rush'; foe.until = now + 1100; }
          break;
        case 'rush':        // comes in
          step(B, to(A.x + w * 0.78), SPAR.rush * dt);
          if (B.x - A.x <= w * 0.86 || now >= foe.until) { foe.does = 'wind'; foe.until = now + Math.max(SPAR.tougher[3], SPAR.wind - streak * SPAR.tougher[2]); again(B.el, 'wind'); }
          break;
        case 'wind':        // draws back: this is when to get out of the way
          if (now >= foe.until) {
            B.el.classList.remove('wind');
            again(B.el, 'jab');
            foe.does = 'thrown';
            foe.until = now + SPAR.land;
          }
          break;
        case 'thrown':
          if (now >= foe.until) {
            foe.does = 'open';
            foe.until = now + 520 + Math.random() * 380;
            if (B.x - A.x <= w * SPAR.reach && level(A, B)) hit(A, SPAR.hit, -1);
          }
          break;
        case 'open':        // its guard is down for a moment after it has punched
          if (now >= foe.until) { foe.does = 'stalk'; foe.until = now + 450 + Math.random() * 700; }
          break;
        case 'reel':        // it has been hit
          if (now < foe.until) break;
          if (foe.took < 3) { foe.does = 'rush'; foe.until = now + 900; break; }
          // three in a row is enough: it gets out, or with the ropes at its back it hits out at once
          foe.took = 0;
          if (B.x < ropeR(B.y) - w * 0.5) { foe.does = 'flee'; foe.until = now + 300; } else { foe.does = 'wind'; foe.until = now + 240; again(B.el, 'wind'); }
          break;
        case 'flee':
          step(B, to(A.x + w * 2.4), SPAR.flee * dt);
          if (now >= foe.until) { foe.does = 'stalk'; foe.until = now + 250 + Math.random() * 350; }
          break;
        default:
      }
    }

    function tick(now) {
      ticking = 0;
      if (!live(mine)) return;
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      const w = width();
      let moved = false;
      // nobody has played for a long while: the bout is off, and this same turn starts them home
      if (on && !down && now - heard > SPAR.over) { callOff(); moved = true; }
      if (!down) {
        // being knocked back
        for (const F of [A, B]) {
          if (!F.shove) continue;
          const d = Math.sign(F.shove) * Math.min(Math.abs(F.shove), SPAR.shove * dt);
          F.x = clamp(F.x + d, ropeL(F.y), ropeR(F.y));
          F.shove -= d;
          if (Math.abs(F.shove) < 0.05) F.shove = 0;
          moved = true;
        }
        // the player's animal: to the pointer while it is over the ring (along it and into it), home when nothing is on
        const led = inside && armed && aim !== null;
        let goal = A.x, goalY = A.y;
        if (led) { goal = aim.x; goalY = aim.y; } else if (!on) { goal = SPAR.home[0]; goalY = FLOOR.f; }
        const wentY = walkY(A, goalY, FLOOR.walk * dt);
        const apart = level(A, B) ? w * SPAR.gap : w * 0.2;      // beside each other only if one stands deeper in the ring
        const wentX = step(A, clamp(goal, ropeL(A.y), Math.max(ropeL(A.y), B.x - apart)), SPAR.walk * dt);
        const walked = wentX || wentY;
        A.el.classList.toggle('go', walked);
        // the challenger
        const before = B.x, beforeY = B.y;
        if (on) {
          if (now - heard <= SPAR.quiet) think(now, dt, w);
          else B.el.classList.remove('wind');
        } else {
          step(B, SPAR.home[1], SPAR.stalk * dt);
          walkY(B, FLOOR.f, FLOOR.walk * 0.55 * dt);
        }
        B.x = clamp(B.x, ropeL(B.y), ropeR(B.y));
        if (level(A, B)) {
          if (B.x - A.x < w * SPAR.gap) B.x = Math.min(ropeR(B.y), A.x + w * SPAR.gap);
          if (B.x - A.x < w * SPAR.gap) A.x = B.x - w * SPAR.gap;
        }
        const ran = Math.abs(B.x - before) > 0.02 || Math.abs(B.y - beforeY) > 0.02;
        B.el.classList.toggle('go', ran && !B.shove);
        moved = moved || walked || ran;
        place(A);
        place(B);
      }
      // nothing on and nobody moving: the ring is left alone until the pointer comes back
      if (on || down || moved || (inside && armed)) ticking = requestAnimationFrame(tick);
    }

    const at = (e) => pointAt(ring, e);
    ring.addEventListener('pointermove', (e) => {
      inside = true;
      aim = at(e);
      heard = performance.now();
      wake();
    });
    const left = () => { inside = false; };
    ring.addEventListener('pointerleave', left);
    ring.addEventListener('pointercancel', left);
    ring.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button')) return;
      armed = true;
      inside = true;
      aim = at(e);
      heard = performance.now();
      swing();
      wake();
    });
    bell.addEventListener('click', () => {
      armed = true;
      heard = performance.now();
      if (down) return;
      if (on) { ding(); env.sound('bell'); return; }
      begin();
    });
  }

  // ---------- solo's settings: the heavy bag ----------
  // What solo is: one animal and a heavy bag. So while solo is being set the ring holds the player's animal and the
  // bag of the game itself (gym.js hangs the same one), and no challenger (2026-12-14, the user's wish). The pointer
  // leads the animal along the ring as on the menu, and a click throws its punch: near enough, the bag takes it and
  // swings, harder on every fourth blow of a run; too far off, the glove meets nothing. A tap on a phone walks the
  // animal up to the bag first and then throws the punch. Nothing is at stake and the bag never wears.
  const BAG = {
    at: 55,              // where the bag hangs, in hundredths of the ring's width (brawl.css: .gym-bag)
    stand: 0.42,         // as near as the animal can stand: its middle this far (in its own widths) from the bag's side
    near: 0.22,          // and a punch lands from no further back than this (in its own widths)
    cool: 300,           // before the next punch
    run: 900,            // blows no further apart than this are one run
    heavy: 4,            // every so many blows of a run, a heavy one
    stay: 1400,          // with no pointer to lead it (a phone), the animal stays where it punched for this long
    y: FLOOR.f,          // how deep in the ring the bag hangs
  };
  function bagPlay(mine) {
    const arena = $('#hall-arena', host), ring = $('#hall-ring', host);
    const A = { el: $('#hall-a', host), x: SPAR.home[0], y: FLOOR.f, busy: 0 };
    const bag = $('#hall-bag', host), swingEl = $('#hall-bag-swing', host), art = $('#hall-bag-art', host);
    let armed = !reduced;      // does the animal follow the pointer? (asked for less motion: only once the ring has been clicked)
    let inside = false;        // the pointer is over the ring
    let aim = null;            // where it is
    let queued = false;        // a tap from far off: walk up to the bag, then punch
    let missed = 0;            // when "miss" was last said
    let blows = 0, lastBlow = 0;
    let stay = 0;              // until when it stands where it last punched
    let last = 0;
    const width = () => { const w = ring.clientWidth; return w ? ($('.fighter', A.el).offsetWidth / w) * 100 : 16; };
    // the bag's near side, in hundredths of the ring (from how it is laid out, not from where it has swung to)
    const side = () => { const w = ring.clientWidth; return w ? BAG.at - (art.offsetWidth / w) * 50 : BAG.at - 5; };
    const reach = (w) => side() - w * BAG.stand;
    const atBag = () => Math.abs(A.y - BAG.y) <= FLOOR.band;      // as deep in the ring as the bag hangs
    const place = () => stand(A.el, A.x, A.y);
    function wake() {
      if (ticking || !live(mine)) return;
      last = performance.now();
      ticking = requestAnimationFrame(tick);
    }
    function strike() {
      const now = performance.now();
      blows = now - lastBlow < BAG.run ? blows + 1 : 1;
      lastBlow = now;
      const heavy = blows % BAG.heavy === 0;
      swingEl.classList.remove('fresh', 'sw-1', 'sw-2', 'sw-3');
      void swingEl.offsetWidth;
      swingEl.classList.add(heavy ? 'sw-3' : blows % 2 ? 'sw-1' : 'sw-2');
      env.sound('land');
      if (heavy) env.sound('hurt', 0.6);
      // a star where the glove met it
      const r = ring.getBoundingClientRect(), b = bag.getBoundingClientRect();
      const star = document.createElement('i');
      star.className = `gym-pow g${heavy ? 3 : 1}`;
      star.style.left = `${b.left - r.left + (b.width - art.offsetWidth) / 2 + art.offsetWidth * 0.08}px`;
      star.style.top = `${b.bottom - r.top - art.offsetHeight * 0.39}px`;
      ring.append(star);
      setTimeout(() => star.remove(), 400);
    }
    function swing() {
      const now = performance.now();
      if (now < A.busy) return;
      A.busy = now + BAG.cool;
      stay = now + BAG.stay;
      if (!arena.classList.contains('known')) { arena.classList.add('known'); env.store.set('clack-bible-sparred', true); }
      again(A.el, 'jab');
      env.sound('move', 0.6);
      sleep(SPAR.land, mine).then((ok) => {
        if (!ok) return;
        const w = width();
        if (reach(w) - A.x <= w * BAG.near && atBag()) { strike(); return; }
        if (performance.now() - missed > 1600) { missed = performance.now(); pop(A.el, t('miss'), 'tier'); }
      });
    }
    function tick(now) {
      ticking = 0;
      if (!live(mine)) return;
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      const w = width();
      // to the pointer while it is over the ring, up to the bag for a punch that is owed, home otherwise
      let goal = SPAR.home[0], goalY = FLOOR.f;
      if (queued) { goal = 100; goalY = BAG.y; }
      else if (inside && armed && aim !== null) { goal = aim.x; goalY = aim.y; }
      else if (now < stay) { goal = A.x; goalY = A.y; }
      const wentY = stepY(A, goalY, FLOOR.walk * dt);
      const most = Math.max(ropeL(A.y), reach(w));
      const to = clamp(goal, ropeL(A.y), most);
      const d = to - A.x;
      const wentX = Math.abs(d) >= 0.05;
      if (wentX) A.x += clamp(d, -SPAR.walk * dt, SPAR.walk * dt);
      const walked = wentX || wentY;
      A.el.classList.toggle('go', walked);
      place();
      if (queued && most - A.x < 0.1 && Math.abs(A.y - BAG.y) < 0.2) { queued = false; swing(); }      // it has walked all the way up
      if (walked || queued || now < stay || (inside && armed)) ticking = requestAnimationFrame(tick);
    }
    const at = (e) => pointAt(ring, e);
    ring.addEventListener('pointermove', (e) => { inside = true; aim = at(e); wake(); });
    const left = (e) => { inside = false; if (e.pointerType !== 'mouse') aim = null; wake(); };
    ring.addEventListener('pointerleave', left);
    ring.addEventListener('pointercancel', left);
    ring.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button')) return;
      armed = true;
      inside = true;
      aim = at(e);
      const w = width();
      // within reach, or the pointer is leading the animal somewhere else: punch where it stands. A tap at the bag
      // from further off (a phone has no pointer to lead with): walk up first
      if ((reach(w) - A.x <= w * BAG.near && atBag()) || aim.x < reach(w) - w) { queued = false; swing(); } else queued = true;
      wake();
    });
  }

  // ---------- a room that is filling ----------
  // While everyone waits, the ring is for sparring, as it is on the menu, but among the people of the room: the
  // pointer leads my own animal along the ring and a click throws its punch, and everybody else does the same with
  // theirs. The computer's fighters stand where they are and hit back at whoever hits them. Nothing is at stake and
  // nothing is kept: whoever goes down is up again in a moment. Nobody can walk through anybody, so each fights
  // whoever stands next to it; a punch goes the way the animal faces, and a click behind it turns it round.
  // Each page runs its own animal and says what it does (env.spar(m): the server passes it on to the others, who
  // take it in with hear()): where it walks, when it swings, whom it hit. A hit is called by the page that threw it.
  // A computer's fighter is run by the page of whoever roused it.
  //   { k: 'm', x, f, h }   I stand at x (hundredths of the ring's width) and face f (1 right, -1 left); h: 1 when I
  //                         am back where the room stood me
  //   { k: 'j', x, f }      I swing
  //   { k: 'h', to, d, by, hp } a punch lands on `to`, thrown towards d, and leaves it hp; by: the computer's
  //                         fighter that threw it
  //   { k: 'w', by, d }     the computer's fighter `by` draws back to punch towards d
  const LOBBY = {
    hp: 80, jab: 8,        // what each starts with · what a punch takes
    rest: 2600,            // somebody is down: until it is up again
    idle: 5000,            // nothing from me for this long: my animal walks back to where it stood
    turn: 0.5,             // the pointer is this far behind my animal (in its own widths) before it turns round to
                           // walk there: nearer than that it steps back, still facing whoever knocked it there
    every: 90,             // at most this often do I say where I am
    wind: 420,             // a computer's fighter draws back for this long before it hits back
    busy: 1500,            // and from being roused it is taken up for this long
  };
  let bout = null;         // the sparring of the room on screen
  function startBout(ring) {
    const mine = run;
    const arena = $('#hall-arena', host);
    const F = new Map();       // everyone in the ring, by id
    let me = null;
    let armed = !reduced;      // does my animal follow the pointer? (asked for less motion: only once the ring has been clicked)
    let inside = false;        // the pointer is over the ring
    let aim = null;            // where it is
    let heard = -1e9;          // when I last did anything
    let missed = 0;
    let last = 0;
    const sent = { at: 0, x: null, y: null, f: 0, h: 1 };      // what I last said of where I am
    const say = (m) => { if (env.spar) env.spar(m); };
    const r1 = (x) => Math.round(x * 10) / 10;
    const width = () => { const el = $('.fighter', ring), w = ring.clientWidth; return el && w ? (el.offsetWidth / w) * 100 : 12; };
    const place = (f) => { if (!f.el) return; stand(f.el, f.x, f.y); f.el.dataset.turn = f.face > 0 ? 'r' : 'l'; };
    const bar = (f) => { if (f.el) f.el.style.setProperty('--hp', `${Math.round((f.hp / LOBBY.hp) * 100)}%`); };
    // Nobody walks through anybody (two on one spot hide each other): a step stops short of whoever stands in its
    // way, as near as the two on the menu come to each other. Those who are down are stepped over.
    function clear(f, to) {
      const dir = Math.sign(to - f.x);
      if (!dir) return to;
      const gap = width() * SPAR.gap;
      let stop = to;
      for (const o of F.values()) {
        if (o === f || o.down || !o.el || (o.x - f.x) * dir <= 0 || !level(o, f)) continue;      // not in the way (or deeper in the ring, or nearer: it is walked past)
        const lim = o.x - dir * gap;                                               // as near as I may come to it
        if ((stop - lim) * dir > 0) stop = (lim - f.x) * dir > 0 ? lim : f.x;
      }
      return stop;
    }
    // the same, into the ring and out of it: a step in depth stops short of whoever stands beside me
    function clearY(f, to) {
      const dir = Math.sign(to - f.y);
      if (!dir) return to;
      const gap = width() * SPAR.gap;
      let stop = to;
      for (const o of F.values()) {
        if (o === f || o.down || !o.el || Math.abs(o.x - f.x) >= gap || (o.y - f.y) * dir <= 0) continue;
        const lim = o.y - dir * (FLOOR.band + 0.1);
        if ((stop - lim) * dir > 0) stop = (lim - f.y) * dir > 0 ? lim : f.y;
      }
      return stop;
    }
    const goY = (f, goal, most) => stepY(f, mineToRun(f) ? clearY(f, goal) : goal, most);
    // (somebody else's animal is drawn where their page says it is: it was their page that kept it clear)
    const mineToRun = (f) => f === me || f.bot;
    const step = (f, goal, most) => { const d = (mineToRun(f) ? clear(f, goal) : goal) - f.x; if (Math.abs(d) < 0.05) return false; f.x += clamp(d, -most, most); return true; };
    const jab = (f) => { if (f.el) { f.el.classList.remove('wind'); again(f.el, 'jab'); } };
    function wake() {
      if (ticking || !live(mine)) return;
      last = performance.now();
      ticking = requestAnimationFrame(tick);
    }

    // the ring has been drawn again (somebody came, left, or changed animal): everyone keeps where they were
    function sync(list, at) {
      const here = new Set(list.map((p) => p.id));
      for (const id of [...F.keys()]) if (!here.has(id)) F.delete(id);
      let came = false;
      me = null;
      list.forEach((p, k) => {
        const face = at[k].side === 'l' ? 1 : -1;
        let f = F.get(p.id);
        if (!f) {
          f = { id: p.id, x: at[k].x, y: rowY(at[k].row), face, hp: LOBBY.hp, shove: 0, busy: 0, down: 0, to: at[k].x, toY: rowY(at[k].row), away: false, riled: 0 };
          F.set(p.id, f);
          came = true;
        }
        f.el = ring.querySelector(`.ft[data-id="${CSS.escape(p.id)}"]`);
        f.home = at[k].x;
        f.homeY = rowY(at[k].row);
        f.homeFace = face;
        f.bot = !!p.bot;
        if (!f.away) { f.x = f.home; f.y = f.homeY; f.face = face; }
        if (p.me) me = f;
        if (f.down && f.el) f.el.classList.add('ko');
        place(f);
        bar(f);
      });
      if (me && sent.x === null) { sent.x = r1(me.x); sent.y = r1(me.y); sent.f = me.face; }
      if (came && me && me.away) tell(true);      // whoever has just come in is told where I stand
      wake();
    }

    // say where I am, if that has changed, and not too often. False: there is something still to say.
    function tell(force) {
      if (!me) return true;
      const now = performance.now();
      const x = r1(me.x), y = r1(me.y), h = me.away ? 0 : 1;
      if (!force && x === sent.x && y === sent.y && me.face === sent.f && h === sent.h) return true;
      if (!force && now - sent.at < LOBBY.every) return false;
      sent.at = now; sent.x = x; sent.y = y; sent.f = me.face; sent.h = h;
      say(h ? { k: 'm', x, y, f: me.face, h: 1 } : { k: 'm', x, y, f: me.face });
      return true;
    }

    // whom a punch thrown by f lands on: the nearest one standing in front of it, within reach
    function inReach(f) {
      const w = width();
      let best = null, near = Infinity;
      for (const o of F.values()) {
        if (o === f || o.down || !o.el || !level(o, f)) continue;
        const d = (o.x - f.x) * f.face;      // how far in front of it
        if (d < -w * 0.15 || d > w * SPAR.reach) continue;
        if (Math.abs(d) < near) { near = Math.abs(d); best = o; }
      }
      return best;
    }
    // my punch
    function swing() {
      const now = performance.now();
      if (!me || me.down || now < me.busy) return;
      me.busy = now + SPAR.cool;
      if (aim !== null && Math.abs(aim.x - me.x) > 0.8) me.face = aim.x > me.x ? 1 : -1;
      me.away = true;
      place(me);
      jab(me);
      env.sound('move', 0.6);
      if (!arena.classList.contains('known')) { arena.classList.add('known'); env.store.set('clack-bible-sparred', true); }
      sent.at = now; sent.x = r1(me.x); sent.y = r1(me.y); sent.f = me.face; sent.h = 0;
      say({ k: 'j', x: sent.x, y: sent.y, f: me.face });
      sleep(SPAR.land, mine).then((ok) => {
        if (!ok || !me || me.down) return;
        const got = inReach(me);
        if (got) {
          hit(got, me.face, me);
          say({ k: 'h', to: got.id, d: me.face, hp: got.hp });
          if (got.bot) rile(got, me);
        } else if (performance.now() - missed > 1600) { missed = performance.now(); pop(me.el, t('miss'), 'tier'); }
      });
    }
    // left: what the one who was hit has left, as the page that threw the punch counts it (so every page agrees
    // on who is down, whoever came in late)
    function hit(t, dir, by, left) {
      if (t.down || !t.el) return;
      t.hp = Number.isFinite(left) ? clamp(left, 0, LOBBY.hp) : Math.max(0, t.hp - LOBBY.jab);
      bar(t);
      pop(t.el, `-${LOBBY.jab}`, 'dmg');
      t.el.style.setProperty('--kx', String(dir));
      t.el.classList.remove('wind');
      again(t.el, 'hurt');
      t.shove = dir * width() * SPAR.knock;
      t.away = true;
      if (t === me) env.sound('hurt'); else if (by === me) env.sound('land');
      if (t.hp <= 0) fall(t, by);
      wake();
    }
    function fall(t, by) {
      t.down = performance.now() + LOBBY.rest;
      t.shove = 0;
      t.el.classList.remove('hurt', 'jab', 'go', 'wind');
      t.el.classList.add('ko');
      pop(t.el, 'K.O.', 'tier ko');
      env.sound('faint');
      if (t === me || by === me) { again($('.ring-box', arena), 'lit'); env.sound('bell'); }
      if (by && by.el && !by.down) {
        by.el.classList.add('win');
        sleep(1300, mine).then((ok) => { if (ok && by.el) by.el.classList.remove('win'); });
      }
    }
    // up again, back where the room stood it, with all it started with
    function rise(t) {
      t.down = 0;
      t.hp = LOBBY.hp;
      t.x = t.home;
      t.y = t.homeY;
      t.to = t.home;
      t.toY = t.homeY;
      t.face = t.homeFace;
      t.away = false;
      t.shove = 0;
      if (t.el) { t.el.classList.remove('ko', 'win', 'hurt', 'jab', 'wind', 'go'); again(t.el, 'walk-in'); }
      bar(t);
      place(t);
      if (t === me) { aim = null; tell(true); }
    }
    // A computer's fighter that I hit comes back at me: it draws back (the time to get out of its way), then punches
    // where I was. My page runs it and says so, so everyone sees the same.
    function drawBack(b, d) {
      b.face = d;
      b.riled = performance.now() + LOBBY.busy;
      place(b);
      if (b.el) again(b.el, 'wind');
    }
    function rile(b, at) {
      const now = performance.now();
      if (b.down || now < b.riled) return;      // it is at it already
      b.riled = now + LOBBY.busy;
      sleep(SPAR.reel, mine).then((ok) => {
        if (!ok || b.down || !F.has(b.id)) return;
        const d = at.x >= b.x ? 1 : -1;
        drawBack(b, d);
        say({ k: 'w', by: b.id, d });
        return sleep(LOBBY.wind, mine).then((ok2) => {
          if (!ok2 || b.down || !F.has(b.id)) return;
          jab(b);
          return sleep(SPAR.land, mine).then((ok3) => {
            if (!ok3 || b.down || at.down || !F.has(at.id)) return;
            const far = (at.x - b.x) * d;
            if (far < -width() * 0.15 || far > width() * SPAR.reach || !level(at, b)) return;
            hit(at, d, b);
            say({ k: 'h', by: b.id, to: at.id, d, hp: at.hp });
          });
        });
      });
    }

    // what somebody else's page says its animal did (id: whose page)
    function hear(id, m) {
      const f = F.get(id);
      if (!m || typeof m !== 'object' || !f || f === me) return;
      if (m.k === 'm' || m.k === 'j') {
        if (f.down) return;
        if (m.h === 1) f.away = false;
        else if (Number.isFinite(m.x)) {
          f.to = clamp(m.x, SPAR.left, SPAR.right);
          if (Number.isFinite(m.y)) f.toY = clamp(m.y, FLOOR.far, FLOOR.near);
          f.away = true;
          if (Math.abs(f.to - f.x) > width() * 2) { f.x = f.to; f.y = f.toY; }      // far from where I have it (I have just come in): it is put there, not walked there
        }
        if (m.f === 1 || m.f === -1) f.face = m.f;
        place(f);
        if (m.k === 'j') jab(f);
      } else if (m.k === 'h') {
        const bot = typeof m.by === 'string' ? F.get(m.by) : null;
        const by = bot && bot.bot ? bot : f;
        const got = F.get(m.to);
        if (got && got !== by) hit(got, m.d === -1 ? -1 : 1, by, m.hp);
      } else if (m.k === 'w') {
        const b = typeof m.by === 'string' ? F.get(m.by) : null;
        if (!b || !b.bot || b.down) return;
        drawBack(b, m.d === -1 ? -1 : 1);
        sleep(LOBBY.wind, mine).then((ok) => { if (ok && !b.down && F.has(b.id)) jab(b); });
      }
      wake();
    }

    function tick(now) {
      ticking = 0;
      if (!live(mine)) return;
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      const led = inside && armed && aim !== null;
      let busy = false;
      for (const f of F.values()) {
        if (!f.el) continue;
        if (f.down) { if (now >= f.down) rise(f); busy = true; continue; }
        if (f.shove) {      // being knocked back
          const d = Math.sign(f.shove) * Math.min(Math.abs(f.shove), SPAR.shove * dt);
          const far = clamp(f.x + d, Math.min(f.x, ropeL(f.y)), Math.max(f.x, ropeR(f.y)));
          const to = mineToRun(f) ? clear(f, far) : far;
          f.shove = Math.abs(to - f.x) < Math.abs(d) - 0.01 ? 0 : f.shove - d;      // against the ropes, or against somebody: it goes no further
          f.x = to;
          if (Math.abs(f.shove) < 0.05) f.shove = 0;
          f.el.classList.remove('go');
          place(f);
          busy = true;
          continue;
        }
        let goal = f.x, goalY = f.y, speed = SPAR.walk, homing = false;
        if (f === me) {
          if (led) {
            goalY = aim.y;
            goal = clamp(aim.x, ropeL(f.y), ropeR(f.y));      // the ropes stand further in at the back
            f.away = true;
            if (Math.abs(aim.x - f.x) > width() * LOBBY.turn) f.face = aim.x > f.x ? 1 : -1;
          } else if (f.away && now - heard > LOBBY.idle) { goal = f.home; goalY = f.homeY; homing = true; }
          busy = busy || f.away;      // left alone it goes home in a while: the clock is watched until then
        } else if (f.bot) {
          if (f.away && now >= f.riled) { goal = f.home; goalY = f.homeY; homing = true; speed = SPAR.stalk; }
          busy = busy || f.away;
        } else {
          goal = f.away ? f.to : f.home;
          goalY = f.away ? f.toY : f.homeY;
          homing = !f.away;
          speed = SPAR.walk * 1.4;      // a little quicker than it walks there, so it keeps up
        }
        const wentY = goY(f, goalY, FLOOR.walk * (speed / SPAR.walk) * dt);
        const walked = step(f, clamp(goal, SPAR.left, SPAR.right), speed * dt) || wentY;
        if (homing && !walked) { f.away = false; f.face = f.homeFace; }
        f.el.classList.toggle('go', walked);
        place(f);
        busy = busy || walked;
      }
      const told = tell(false);
      if (busy || !told || led) ticking = requestAnimationFrame(tick);
    }

    const at = (e) => pointAt(ring, e);
    ring.addEventListener('pointermove', (e) => {
      inside = true;
      aim = at(e);
      heard = performance.now();
      wake();
    });
    const left = () => { inside = false; };
    ring.addEventListener('pointerleave', left);
    ring.addEventListener('pointercancel', left);
    ring.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button')) return;
      armed = true;
      inside = true;
      aim = at(e);
      heard = performance.now();
      swing();
      wake();
    });
    return { ring, sync, hear };
  }

  // code: the room's number · link: what the code to scan says · people: who stands in the ring, in order:
  // { id, name, an, me, host, bot }. Returns true when the screen was built anew, so the caller can fill in the
  // code to scan (#qr) and wire the button that copies the link (#copy).
  // plain: only the number (the door of a room, before I am in it: nothing there to scan or copy, and nobody to
  // spar with)
  // mode: how the room will be played ('ffa', 'teams', 'royale'). A team duel (teams: { left: how many of `people`
  // are the red team, who come first in it }) stands each team on its own side, each name on its team's colour;
  // a battle royale has no health bars at all.
  // (glass: what the big screen carries in place of the room's number: the door of a challenge by link, app.js)
  // (#hr-name: the line over the number where the room's name stands, 2026-12-24; app.js paints it: paintRoomName)
  function lineup({ code, people: list, plain = false, hp = 0, mode: game = 'ffa', teams = null, glass = '' }) {
    const key = `${plain ? 'door' : 'room'}/${code}/${glass ? lang() : ''}`;
    const fresh = mode !== 'lineup' || shown !== key || !$('#hall-arena', host);
    if (fresh) {
      stop();
      mode = 'lineup';
      shown = key;
      people = '';
      seen = new Set();
      bout = null;
      host.innerHTML = frame(`hall-lineup${plain ? ' door' : ''}${env.store.get('clack-bible-sparred', false) ? ' known' : ''}`, glass || `
        <div class="hall-room${plain ? ' plain' : ''}">
          ${plain ? '' : '<div class="qr" id="qr"></div>'}
          <div class="hr-r${plain ? '' : ' named'}">${plain ? `<small>${esc(t('room'))}</small>` : '<p class="hr-name" id="hr-name"></p>'}<p class="hr-code num" translate="no">${esc(code)}</p>${plain ? '' : `<button class="btn alt small" id="copy" type="button">${icon('copy', 18)}<span>${esc(t('copy'))}</span></button>`}</div>
        </div>`, '');
      $('#hall-jumbo', host).dataset.state = 'room';
    }
    // in another language the words are put in again where they stand, and nobody walks in again (until
    // 2026-12-16 the whole room was built anew, and every fighter walked back to its spot)
    if (!fresh && worded !== lang()) {
      const said = (sel, word) => { for (const el of host.querySelectorAll(sel)) el.textContent = t(word); };
      said('.hall-room .hr-r small', 'room');
      said('#copy span', 'copy');
      said('.hall-hint', 'hint');
      said('.ft-name .chip.gold', 'host');
    }
    worded = lang();
    // a duel to come: who is on which team is said by the colour of each name (brawl.css). The two team bars are
    // the fight's own, in the strip over its big screen: here they lay on the screen and on the names (2026-12-17)
    const arena = $('#hall-arena', host);
    arena.dataset.mode = game;      // (`mode` is this file's own: which of its scenes is up)
    const now = JSON.stringify([game, teams ? teams.left : -1, ...list.map((p) => [p.id, p.name, p.an, !!p.me, !!p.host, !!p.bot, wearKey(p.w), !!p.ch])]);
    if (now !== people) {
      people = now;
      const n = list.length;
      const at = teams ? spots(n, teams.left) : spots(n);
      const crowd = teams ? 2 * Math.max(teams.left, n - teams.left) : n;
      $('#hall-arena', host).style.setProperty('--crowd', crowd <= 2 ? '1.2' : crowd <= 4 ? '1' : crowd <= 6 ? '0.86' : '0.76');
      // how wide a name may be, in letters: two to a side stand in different rows, so the whole of it has room;
      // more than that and the next one in the same row is nearer
      $('#hall-arena', host).style.setProperty('--nm', n <= 4 ? '14.5' : n <= 6 ? '10' : '6.5');
      // my own name is written in green (it used to have a green "me" before it, which left the name no room)
      $('#hall-ring', host).innerHTML = list.map((p, k) => {
        const { x, row, side } = at[k];
        const walk = !reduced && !seen.has(p.id);
        return `
          <div class="ft${p.me ? ' me' : ''}${p.bot ? ' bot' : ''}${walk ? ' walk-in' : ''}" data-id="${esc(p.id)}" data-side="${side}" data-row="${row}"${teams ? ` data-team="${k < teams.left ? 0 : 1}"` : ''} style="left:${x.toFixed(2)}%;--k:${k}">
            ${p.me && !plain ? `<i class="hall-hint" aria-hidden="true">${esc(t('hint'))}</i>` : ''}
            <p class="ft-name">${p.host ? `<i class="chip gold">${esc(t('host'))}</i>` : ''}<span>${esc(p.name)}</span>${p.ch ? champBadge(true) : ''}</p>
            <div class="ft-bars">${hp && game === 'ffa' ? '<i class="hpb"><u></u><b></b></i>' : ''}</div>
            <div class="ft-body">${fighterHTML(p.an, '', true, p.w)}</div><span class="ft-pop"></span>
          </div>`;
      }).join('');
      seen = new Set(list.map((p) => p.id));
      if (!plain) {
        const ring = $('#hall-ring', host);
        if (!bout || bout.ring !== ring) bout = startBout(ring);
        bout.sync(list, at);
      }
    }
    health(game === 'ffa' ? hp : 0);
    return fresh;
  }
  // what somebody else in the room did in the ring (app.js hands it on: id is that player's)
  function hear(id, m) {
    if (mode === 'lineup' && bout && bout.ring.isConnected) bout.hear(id, m);
  }
  // Everyone's health in a room that is filling: a bar over each fighter, as long as the host has made it (a cell
  // for every 1000, one slider step, twelve at most; since 2026-12-21). The host's slider calls this as it moves.
  function health(hp) {
    const el = $('#hall-arena', host);
    if (el && mode === 'lineup' && hp > 0) el.style.setProperty('--cells', String(Math.min(12, Math.max(1, Math.round(hp / 1000)))));
  }
  // Solo's settings, on the title screen's big screen. sample: an example of the verses that will be asked, put up
  // the way a verse of the game is. card: a lamp for each verse of the game (n of max), and the time for each.
  function sample(text, tag) {
    const el = $('#smp-text', host);
    if (!el) return;
    if (typing) typing.skip();
    const zh = lang() === 'zh';
    const n = [...text].length;
    $('#smp-tag', host).textContent = tag;
    el.lang = zh ? 'zh-Hans' : 'en';
    // a short verse is set large, a long one small (hall.css), so the screen is neither empty nor crowded
    el.parentElement.dataset.len = n <= (zh ? 26 : 70) ? 's' : n <= (zh ? 62 : 170) ? 'm' : 'l';
    typing = typeOut(el, text, { cps: zh ? 30 : 90, blip: false });
    typing.skip();      // up at once, as a verse of the game is since 2026-12-13
  }
  function card({ n, max, time }) {
    const pips = $('#smp-pips', host);
    if (!pips) return;
    if (pips.children.length !== max) pips.innerHTML = '<li></li>'.repeat(max);
    [...pips.children].forEach((li, k) => li.classList.toggle('on', k < n));
    $('#smp-time', host).textContent = time;
  }

  return {
    attract, lineup, health, sample, card, hear, dailyKey, brief, rects, pin,
    // which animal stands against mine in the menu's ring
    rival: () => (mode === 'show' && foeNow >= 0 && foeNow !== env.fighter() ? foeNow : rival()),
    // a fight is about to start from this very hall (zoom.js carries the ring over): the signs and keys step back
    going(on = true) { const el = $('#hall-arena', host); if (el) el.classList.toggle('going', !!on); },
    // a game is starting, or its results are up: the stage is somebody else's now
    close() { stop(); mode = ''; shown = ''; people = ''; bout = null; },
  };
}
