// Atlas: a verse names a place, you drop a pin on that place on the map, and you score by how close you are.
//
// What lives where:
//   places.json     the places: where each one is, how the two texts spell it, a line about it, and the verses that name it
//                   (built by atlas-tools/build_places.py)
//   /bible/verses   the server's copy of every verse in the Bible; the game asks it for the few verses it needs
//   /bible/data.json   the books and how many verses each chapter has, to turn a verse's number into "John 2:1"
//   map.js          the map, the pin and the answer shown on it
//   art.js          the pixel art: pins, the flag, a few icons
//   net.js          multiplayer rooms
//   app.js          this file: the rules, the screens, solo play and the host's side of a room
//
// The screen is laid out like a console game. While a round is on: a strip across the top (the round, the clock,
// the score), the map as the stage, and over the map's lower edge a window that speaks: what to find and the
// verse, then the result. Every other screen has the map on one side and a column of controls on the other.
import { createMap, distanceKm } from '/atlas/map.js';
import { openRoom } from '/atlas/net.js';
import { lifeBehind } from '/js/life.js';
import { sound, haptic, icon, avatar, toast, countTo, typeOut, dither, themeVar, barTools, getLang, playerName, swapMenu, wireSwap, followRoom, arrival, SLOT_COUNT, medal, trophy } from '/js/arcade.js';
import { pinArt, shadowArt, pix } from '/atlas/art.js';

// ---------- the rules ----------
const TOP = 3000;          // points for a pin on the spot
const NEAR_KM = 5;         // "on the spot" is anywhere within this many kilometres
const HALF_KM = 75;        // past that, every 75 km halves the score; past about 950 km it rounds down to 0
const scoreFor = (km) => (km <= NEAR_KM ? TOP : Math.round(TOP * 0.5 ** ((km - NEAR_KM) / HALF_KM)));
// the word for a pin, by how far it was from the place: [up to this many km, which word]
const VERDICTS = [[5, 'exact'], [25, 'near'], [75, 'close'], [200, 'region'], [600, 'far'], [Infinity, 'lost']];
const verdictOf = (km) => (km === null ? 'none' : VERDICTS.find(([most]) => km <= most)[1]);
const N_MIN = 3, N_MAX = 20;                    // how many verses in a game
const T_MIN = 10, T_MAX = 120, T_STEP = 5;      // seconds for each verse
// A game draws its places from all of them. The better known a place is, the more often it comes up: a place's
// tier in places.json (0 best known, 1, 2 least known) gives it this many chances.
const CHANCES = [3, 2, 1];

// ---------- timings and sizes ----------
const LEAD_MS = 870;       // a timed round's clock starts this long after the round does: the verse is being said
const TYPE_MS = 700;       // the longest a verse takes to type itself into the window
const LOW_MS = 5000;       // the last seconds of a round: the clock turns red and the edges of the screen flash
const MAX_NAMED = 6;       // at the reveal in a room, how many of the other players' pins carry a name: the nearest six
// The map is the whole world, and a pin can go anywhere on it.
const BOX = { lat: [-85.1, 85.1], lon: [-180, 180] };

// ---------- small helpers ----------
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const round4 = (v) => Math.round(v * 1e4) / 1e4;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = matchMedia('(max-width: 900px)');   // the phone layout (see atlas.css)
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};
// play an animation class again from its start
const replay = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

// ---------- the page ----------
const app = $('#app');
const stage = $('#stage');
const mapView = $('#map');
const hud = $('#hud');
const deck = $('#deck');
const cutNote = $('#cut-note');
const netChip = $('#net');
$('.bar-home').insertAdjacentHTML('afterbegin', icon('back', 24));
// the game's emblem: a big pin that hovers over the map on the menu
const emblem = document.createElement('div');
emblem.className = 'emblem';
emblem.setAttribute('aria-hidden', 'true');
emblem.innerHTML = pinArt() + shadowArt();
stage.append(emblem);
// and a compass rose in the corner of the menu's map
emblem.insertAdjacentHTML('afterend', '<img class="compass rimmed" src="/img/compass.png?v=1" alt="" aria-hidden="true" draggable="false">');

// The page behind everything: one colour giving way to another in a dither, as on the menu of games.
lifeBehind(document.body, 'table');      // what moves on the map table behind the page (life.js)
const backdrop = document.createElement('canvas');
backdrop.className = 'px backdrop';
backdrop.setAttribute('aria-hidden', 'true');
document.body.prepend(backdrop);
function paintBackdrop() {
  const s = 2;
  const w = Math.ceil(innerWidth / s);
  const h = Math.ceil(innerHeight / s);
  dither(backdrop, { from: themeVar('--bg'), to: themeVar('--bg-2'), w, h, start: 0.35, end: 1.5 });
  backdrop.style.width = `${w * s}px`;
  backdrop.style.height = `${h * s}px`;
}
paintBackdrop();
let backdropQueued = 0;
window.addEventListener('resize', () => { cancelAnimationFrame(backdropQueued); backdropQueued = requestAnimationFrame(paintBackdrop); });

// ---------- words ----------
// English is plain and short. The Chinese is written for the screen it is on, not translated from the English.
const T = {
  en: {
    tagline: 'A place from the Bible. Find it on the map.',
    e_load: 'The game did not load. Refresh to try again.',
    solo: 'Solo', multi: 'Multiplayer', ffa: 'Everyone', teams: 'Teams',
    best: 'Best', pts: 'pts', km: '{n} km', kmUnit: 'km',
    credit: 'Places: OpenBible.info (CC BY 4.0). Map: OpenFreeMap, © OpenMapTiles, © OpenStreetMap.',
    e_map: 'The map did not load. Check your connection and refresh.',
    menu: 'Menu', leave: 'Leave room', sure: 'Leave?', quit: 'Quit?', quitAria: 'Quit the game',
    rounds: 'Rounds', time: 'Time per round', t_0: 'No limit', secs: '{n}s',
    start: 'Start', fetching: 'Loading…', e_verses: 'The verses did not load. Try again.',
    step: 'Round {r} of {n}', score: 'Score', rank: 'Rank',
    tap: 'Tap the map', confirm: 'Confirm',
    you: 'You', clock: '{n} seconds left', unfold: 'Show the verse', zoomIn: 'Zoom in', zoomOut: 'Zoom out', credits: 'Map credits',
    locked: 'Locked in', waitN: 'Waiting for {n}', waitAll: 'Everyone is in', noGuess: 'No pin',
    v_exact: 'Bullseye!', v_near: 'So close', v_close: 'Close', v_region: 'Right region', v_far: 'Far off', v_lost: 'Lost', v_none: 'Time’s up',
    cutBy: '{name} is in. 15s left', cutYou: 'First in. Others get 15s',
    next: 'Next', finish: 'Results', waitHost: 'Waiting for host…',
    outOf: '/ {n}', again: 'Play again',
    r_0: 'Just visiting', r_1: 'Day tripper', r_2: 'Pilgrim', r_3: 'Pathfinder', r_4: 'Mapmaker',
    newBest: 'New best',
    name: 'Name', create: 'Create room', join: 'Join', code: 'Room number', or: 'or',
    room: 'Room', copy: 'Copy link', copied: 'Copied',
    players: 'Players', host: 'Host', mode: 'Mode', alone: 'Start when everyone is in',
    waitStart: 'Waiting for host to start…', needTeams: 'Each team needs a player',
    team0: 'Blue', team1: 'Red', joinTeam: 'Join {x}',
    e_name: 'Enter a name', e_code: 'Room numbers have 4 digits', e_none: 'No such room', e_full: 'That room is full', e_net: 'No connection. Try again.',
    connecting: 'Connecting…', hostGone: 'The host left. Room closed.', closed: 'The host left. Room closed.',
    reconnecting: 'Connection lost. Reconnecting…',
  },
  zh: {
    tagline: '圣经里的一个地方，在地图上把它找出来。',
    e_load: '游戏没加载出来，刷新再试',
    solo: '单人', multi: '联机', ffa: '个人赛', teams: '团队赛',
    best: '最高分', pts: '分', km: '{n} 公里', kmUnit: '公里',
    credit: '地点：OpenBible.info（CC BY 4.0）　地图：OpenFreeMap，© OpenMapTiles，© OpenStreetMap',
    e_map: '地图没加载出来，检查网络后刷新',
    menu: '菜单', leave: '退出房间', sure: '确定退出？', quit: '退出？', quitAria: '退出这一局',
    rounds: '题数', time: '每题时间', t_0: '不限时', secs: '{n} 秒',
    start: '开始', fetching: '加载中…', e_verses: '经文没加载出来，再试一次',
    step: '第 {r} 题（共 {n} 题）', score: '得分', rank: '排名',
    tap: '点地图下钉', confirm: '确定',
    you: '我', clock: '还剩 {n} 秒', unfold: '展开经文', zoomIn: '放大', zoomOut: '缩小', credits: '地图来源',
    locked: '已确定', waitN: '还差 {n} 人', waitAll: '人齐了', noGuess: '没下钉',
    v_exact: '正中！', v_near: '就差一点', v_close: '不远', v_region: '方向对了', v_far: '差远了', v_lost: '迷路了', v_none: '时间到',
    cutBy: '{name} 钉好了，还剩 15 秒', cutYou: '你最快！其他人还剩 15 秒',
    next: '下一题', finish: '看结果', waitHost: '等房主…',
    outOf: '/ {n}', again: '再来一局',
    r_0: '路过的', r_1: '一日游', r_2: '朝圣者', r_3: '探路人', r_4: '活地图',
    newBest: '新纪录',
    name: '昵称', create: '创建房间', join: '加入', code: '房间号', or: '或者',
    room: '房间号', copy: '复制链接', copied: '已复制',
    players: '玩家', host: '房主', mode: '玩法', alone: '人齐了就开始',
    waitStart: '等房主开始…', needTeams: '每队至少 1 人',
    team0: '蓝队', team1: '红队', joinTeam: '去{x}',
    e_name: '先填昵称', e_code: '房间号是 4 位数字', e_none: '没有这个房间', e_full: '房间满了', e_net: '连不上，再试一次',
    connecting: '连接中…', hostGone: '房主走了，房间已解散', closed: '房主走了，房间已解散',
    reconnecting: '断线了，重连中…',
  },
};
// One language for every game on the site, kept in the browser under one key that all the games read and write
// (see getLang in /js/arcade.js): English until the player picks Chinese in any of them.
let lang = getLang();
const t = (key, vars = {}) => (T[lang][key] ?? T.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

// ---------- the places and the Bible ----------
const [raw, rawBible] = await Promise.all([
  fetch('/atlas/places.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
  fetch('/bible/data.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
]);
if (!raw || !Array.isArray(raw.places) || !rawBible) {
  barTools({ onLang: () => location.reload() });
  app.innerHTML = `<div class="col"><div class="panel note-card">${icon('skull', 24)}<p>${t('e_load')}</p></div><div class="actions"><button class="btn" id="reload">${lang === 'zh' ? '刷新' : 'Refresh'}</button></div></div>`;
  $('#reload').addEventListener('click', () => location.reload());
  throw new Error('places.json or data.json did not load');
}
const places = new Map(raw.places.map((p) => [p.id, p]));
// A verse is known by its place in the whole Bible, counted from 0 (Genesis 1:1) to 31,101.
const bible = (() => {
  const chapters = [];   // every chapter in order: { b, c, start }
  let at = 0;
  rawBible.books.forEach((bk, b) => bk.ch.forEach((n, c) => { chapters.push({ b, c: c + 1, start: at }); at += n; }));
  const refAt = (i) => {
    let lo = 0;
    let hi = chapters.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (chapters[mid].start <= i) lo = mid; else hi = mid - 1; }
    const ch = chapters[lo];
    return { b: ch.b, c: ch.c, v: i - ch.start + 1 };
  };
  return { total: at, books: rawBible.books, refAt };
})();

// The words of the verses, fetched a few at a time.
const texts = new Map();   // verse -> { en, zh }
async function loadVerses(verses) {
  const missing = [...new Set(verses)].filter((i) => Number.isInteger(i) && !texts.has(i));
  if (!missing.length) return true;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`/bible/verses?i=${missing.join(',')}`);
      if (res.ok) {
        for (const [i, en, zh] of (await res.json()).v) texts.set(i, { en, zh });
        return true;
      }
    } catch { /* offline, or the server is waking up: try again */ }
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  return false;
}

const refText = (i) => { const r = bible.refAt(i); return `${lang === 'zh' ? bible.books[r.b].zh : bible.books[r.b].en} ${r.c}:${r.v}`; };
// a distance: one decimal under ten kilometres, whole kilometres from there on
const kmNum = (km) => (km < 9.95 ? km.toFixed(1) : fmt(km));
const kmText = (km) => t('km', { n: kmNum(km) });

// ---------- who is playing ----------
// A new player starts with the name they used in any of the other games.
const me = store.get('clack-atlas-me', null) || { id: Math.random().toString(36).slice(2, 10), name: '' };
if (!me.name) me.name = playerName.get() || (store.get('clack-bible-me', null) || {}).name || '';
store.set('clack-atlas-me', me);
// Everyone in a room has a colour and a face of their own, the same on every screen: the order they joined in
// picks the colour (--p-0 to --p-7 in arcade.css). In a team game the two teams are blue and red.
const TEAM_SLOT = [1, 0];
const slotOf = (id) => { const k = S.st ? S.st.pl.findIndex((x) => x[0] === id) : -1; return Math.max(0, k) % SLOT_COUNT; };
const slotFor = (id, team) => (S.st && S.st.mode === 'teams' ? TEAM_SLOT[team === 1 ? 1 : 0] : slotOf(id));
const who = (id, name, slot, extra = '') => `<span class="who">${avatar(id, slot)}<span class="nm">${esc(name)}</span>${extra}</span>`;

// ---------- the map ----------
const map = createMap({
  view: mapView,
  lang: () => lang,
  texts: () => ({ you: t('you'), failed: t('e_map'), zoomIn: t('zoomIn'), zoomOut: t('zoomOut'), credits: t('credits') }),
  hooks: { drop: () => { sound.play('land', 0.5); haptic('tap'); }, lift: () => sound.play('move'), reach: () => sound.play('land') },
  onPin: (pin) => pinMoved(pin),
});

// What the player's fingers do on the map is watched here for two reasons: on a phone the verse folds down to one
// line as soon as they drag or pinch the map; and a pin still in the hand when the round is locked has to be set
// down (see dropFingers).
const fingers = new Map();   // the pointers that are down on the map, and where each went down
mapView.addEventListener('pointerdown', (e) => {
  if (e.target instanceof Element && e.target.closest('.map-zoom, .maplibregl-ctrl')) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (fingers.size > 1) foldVerse();
});
mapView.addEventListener('pointermove', (e) => {
  const from = fingers.get(e.pointerId);
  if (from && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 5) foldVerse();
});
for (const ev of ['pointerup', 'pointercancel']) mapView.addEventListener(ev, (e) => fingers.delete(e.pointerId));
// The round is locked (the button, Enter, or the clock running out): whatever the player was doing to the map
// stops there. map.js is told the pointers were cancelled, so a pin that was in the hand is set down where it is
// and cannot be carried on to somewhere other than the answer that was just given.
function dropFingers() {
  for (const id of [...fingers.keys()]) {
    try { mapView.releasePointerCapture(id); } catch { /* it was not being held */ }
    mapView.dispatchEvent(new PointerEvent('pointercancel', { pointerId: id, bubbles: true }));
  }
  fingers.clear();
}

// ---------- the window over the map ----------
// One window (the "deck") sits over the lower edge of the map. While a round is open it names the place to find
// and says the verse, with the button under it; then it shows who is still to answer; then the result. On the
// menu it says what the game is. The map is told how much of itself the window covers, so it keeps what matters
// clear of it: the opening view, and at the reveal the flag and every pin.
let lastPad = '';
function syncPad() {
  const pad = {};
  if (!deck.hidden) {
    const tag = parseFloat(getComputedStyle(deck).getPropertyValue('--px')) * 4 || 16;   // the plate that sticks up from the window's top edge
    pad.bottom = Math.max(0, Math.round(stage.clientHeight - deck.offsetTop + tag));
  }
  const key = JSON.stringify(pad);
  if (key === lastPad) return;
  lastPad = key;
  stage.style.setProperty('--deck-pad', `${pad.bottom || 0}px`);
  map.setPadding(pad);
}
// On every screen but a round's the map sits in its frame showing the whole region: it can be dragged, not pinned.
let mapOn = '';          // 'idle' on those screens, 'play' while a round is on
let recapOn = false;     // the map is showing a finished game's rounds (see renderFinal)
function idleMap() {
  stopTyping();
  if (mapOn === 'idle' && !recapOn) return;
  mapOn = 'idle';
  recapOn = false;
  map.setPinning(false);
  map.reset({ animate: false });
}
let layoutQueued = 0;
function onLayout() {
  if (layoutQueued) return;
  layoutQueued = requestAnimationFrame(() => {
    layoutQueued = 0;
    if (S.view === 'play' && !narrow.matches) setFolded(false);
    syncPad();
  });
}
new ResizeObserver(onLayout).observe(stage);
new ResizeObserver(onLayout).observe(deck);
narrow.addEventListener('change', onLayout);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(onLayout);

// The place's name, as this verse spells it, is marked in the verse. The spellings are listed longest first; in
// English one inside a longer word does not count ("Tyre" in "Tyrenians"), though one joined to another name by a
// hyphen does ("Beth-lehem" in "Beth-lehem-judah"). Only the first place it occurs is marked.
const isLetter = (ch) => !!ch && /[A-Za-z]/.test(ch);
function markUp(text, place) {
  for (const s of (place.find && place.find[lang]) || []) {
    let at = -1;
    while ((at = text.indexOf(s, at + 1)) >= 0) {
      if (lang === 'en' && (isLetter(text[at - 1]) || isLetter(text[at + s.length]))) continue;
      return { before: text.slice(0, at), name: s, after: text.slice(at + s.length), found: true };
    }
  }
  return { before: text, name: place[lang], after: '', found: false };
}

// The verse types itself into the window, the way a console game speaks, but quickly: all of it is there within
// TYPE_MS however long it is, and a tap says the rest at once. The words still to come are in the window from the
// start, unseen, so the window has its full size at once and nothing moves as it fills.
let typing = null;
function stopTyping() { if (typing) typing.stop(); }
function typeVerse(el, m, instant) {
  stopTyping();
  const segs = [[m.before, false], ...(m.found ? [[m.name, true], [m.after, false]] : [])].filter(([s]) => s);
  el.innerHTML = segs.map(([s, mark]) => `${mark ? '<mark></mark>' : '<span></span>'}<span class="unsaid">${esc(s)}</span>`).join('');
  const nodes = segs.map(([s], k) => ({ chars: Array.from(s), on: el.children[k * 2], off: el.children[k * 2 + 1] }));
  const total = nodes.reduce((n, x) => n + x.chars.length, 0);
  const show = (n) => {
    let left = n;
    for (const x of nodes) {
      const k = Math.min(left, x.chars.length);
      x.on.textContent = x.chars.slice(0, k).join('');
      x.off.textContent = x.chars.slice(k).join('');
      left -= k;
    }
  };
  if (instant || reduced || !total) { show(total); return; }
  show(0);
  const ms = Math.min(TYPE_MS, (total / 110) * 1000);
  let raf = 0;
  let t0 = 0;
  let shown = 0;
  const step = (now) => {
    if (!t0) t0 = now;
    const n = Math.min(total, Math.ceil(((now - t0) / ms) * total));
    if (n > shown) { shown = n; show(n); sound.play('type'); }
    if (n >= total) { typing = null; return; }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  typing = { stop() { cancelAnimationFrame(raf); show(total); typing = null; } };
}

// Put the round's verse in the window, in the page's language. typed: say it (a new round); otherwise it is
// simply there (the language changed, or the window was drawn again).
function writeVerse(typed) {
  const p = S.play;
  const el = $('#verse-text');
  if (!p || !el) return;
  const place = places.get(p.pid);
  const words = texts.get(p.verse);
  el.lang = lang === 'zh' ? 'zh-Hans' : 'en';
  if (!words) {
    // still on its way, or it could not be fetched: the place's name alone, so the round can still be played
    $('#find b').textContent = place[lang];
    el.innerHTML = p.noVerse ? `<span class="muted">${esc(t('e_verses'))}</span>` : `<span class="muted blink">${esc(t('fetching'))}</span>`;
    return;
  }
  const m = markUp(words[lang], place);
  $('#find b').textContent = m.name;
  typeVerse(el, m, !typed);
}
// A new round's verse. If it still has to be fetched, it is said when it has arrived.
let dealt = 0;           // goes up with every new round, so a step that was waiting knows it is stale
async function sayVerse() {
  const p = S.play;
  const mine = ++dealt;
  if (!texts.has(p.verse)) {
    writeVerse(false);
    const ok = await loadVerses([p.verse]);
    if (mine !== dealt || S.play !== p || p.phase !== 'ask') return;   // another round began while this verse was on its way
    p.noVerse = !ok;
  }
  writeVerse(true);
  syncPad();
}

// On a phone the verse folds down to one line, to leave the map clear, and unfolds when it is tapped.
function setFolded(on) {
  const fold = !!on && narrow.matches;
  if (S.play) S.play.folded = fold;
  const verse = $('#verse');
  if (!verse || deck.classList.contains('folded') === fold) return;
  if (fold) stopTyping();
  deck.classList.toggle('folded', fold);
  verse.setAttribute('aria-expanded', String(!fold));
  if (fold) verse.scrollTop = 0;
  syncPad();
}
function foldVerse() {
  if (S.view === 'play' && S.play && S.play.phase === 'ask' && !S.play.folded && narrow.matches) setFolded(true);
}

// ---------- top bar ----------
barTools({ onLang: (next) => setLang(next) });
window.addEventListener('clack-theme', paintBackdrop);
window.addEventListener('pageshow', (e) => { if (e.persisted) paintBackdrop(); });

function setLang(next) {
  if (next === lang) return;
  lang = next;
  map.relabel();
  render();
  showAgain();
  if (netChip.textContent) netChip.textContent = t('reconnecting');
}

// ---------- state ----------
// n: how many verses, t: seconds per verse (0 = no limit)
const DEFAULT_CFG = { n: 5, t: 0 };
function tidyCfg(c) {
  const src = c && typeof c === 'object' ? c : {};
  const n = Number.isFinite(src.n) ? Math.min(N_MAX, Math.max(N_MIN, Math.round(src.n))) : DEFAULT_CFG.n;
  const t0 = Number.isFinite(src.t) && src.t > 0 ? Math.min(T_MAX, Math.max(T_MIN, Math.round(src.t / T_STEP) * T_STEP)) : 0;
  return { n, t: t0 };
}
const S = {
  view: 'menu',          // menu | setup | entry | lobby | play | final
  mode: 'solo',          // solo | ffa | teams
  cfg: tidyCfg(store.get('clack-atlas-cfg', null)),
  play: null,            // the round on screen
  rounds: [],            // this game so far, for the summary: { pid, km, s }
  total: 0,
  room: null, code: '', isHost: false, st: null,
  error: '', notice: '',
};
// Going to a screen. Returns whether it is a different one from before (it then steps in).
function setView(v) {
  const fresh = S.view !== v || (v !== 'play' && !app.firstElementChild);
  S.view = v;
  document.body.dataset.view = v;
  hud.hidden = v !== 'play';
  if (v !== 'play') { cutNote.hidden = true; if (v !== 'menu') deck.hidden = true; }
  disarm();
  return fresh;
}

function render() {
  if (S.view === 'menu') renderMenu();
  else if (S.view === 'setup') renderSetup();
  else if (S.view === 'entry') renderEntry();
  else if (S.view === 'lobby') renderLobby();
  else if (S.view === 'final') renderFinal();
  else if (S.view === 'play') renderPlay();
}

// ---------- choosing the rounds ----------
// A game is so many different places, drawn from all of them (the better known ones more often, see CHANCES), and
// for each of them one of the verses that name it. A round is written [the place's id, the verse's number].
function chooseRounds(cfg) {
  const left = raw.places.map((place) => ({ place, chances: CHANCES[place.tier] || 1 }));
  const out = [];
  while (out.length < cfg.n && left.length) {
    let x = Math.random() * left.reduce((sum, o) => sum + o.chances, 0);
    let k = left.findIndex((o) => (x -= o.chances) < 0);
    if (k < 0) k = left.length - 1;
    const { place } = left.splice(k, 1)[0];
    out.push([place.id, place.verses[Math.floor(Math.random() * place.verses.length)]]);
  }
  return out;
}
// a round as it comes from the host: only one this game knows is taken
function roundOf(q) {
  if (!Array.isArray(q) || !places.has(q[0]) || !Number.isInteger(q[1]) || q[1] < 0 || q[1] >= bible.total) return null;
  return { pid: q[0], verse: q[1] };
}
// a pin as it travels between players: [latitude, longitude] to four decimals (about ten metres), or null for no pin
const isPin = (g) => Array.isArray(g) && g.length === 2 && g.every(Number.isFinite)
  && g[0] >= BOX.lat[0] && g[0] <= BOX.lat[1] && g[1] >= BOX.lon[0] && g[1] <= BOX.lon[1];
const kmFrom = (g, place) => distanceKm({ lat: g[0], lon: g[1] }, place);

// ---------- leaving ----------
// "Back" on a screen that would throw something away (a game in play, a room) asks once: the first press arms the
// key, which then says what it will do, and a second press within a few seconds does it.
let armed = 0;
function disarm() {
  clearTimeout(armed);
  armed = 0;
  for (const b of $$('.armed')) { b.classList.remove('armed'); const s = $('.arm-text', b); if (s) s.textContent = s.dataset.was || ''; }
}
function confirmLeave(button, word, go) {
  if (armed && button.classList.contains('armed')) { disarm(); go(); return; }
  disarm();
  const s = $('.arm-text', button);
  if (s) { s.dataset.was = s.textContent; s.textContent = word; }
  button.classList.add('armed');
  sound.play('warn');
  armed = setTimeout(disarm, 2600);
}
const backHTML = (word) => `<button class="back" id="back" type="button">${icon('back', 18)}<span class="arm-text">${esc(word)}</span></button>`;

// ---------- menu ----------
// How the score falls as a pin gets further from the place: six bars of blocks.
function scaleHTML() {
  const steps = [NEAR_KM, 25, 75, 150, 300, 600];
  return `<ol class="scale panel sunk tight" aria-hidden="true">${steps.map((km, k) => {
    const cells = Math.max(1, Math.round((scoreFor(km) / TOP) * 8));
    return `<li class="${k === 0 ? 'top' : ''}"><b class="num">${fmt(scoreFor(km))}</b><i style="--cells:${cells}"></i><span>${km}</span></li>`;
  }).join('')}<li class="unit"><b>${t('pts')}</b><i></i><span>${t('kmUnit')}</span></li></ol>`;
}
function noticeHTML() {
  if (!S.notice) return '';
  const html = `<div class="panel tight note-card shake" role="status">${icon('skull', 24)}<p>${esc(S.notice)}</p></div>`;
  S.notice = '';
  return html;
}
function renderMenu() {
  const fresh = setView('menu');
  idleMap();
  const best = store.get('clack-atlas-best', null);
  app.innerHTML = `
    <div class="col${fresh ? ' step-in' : ''}">
      ${noticeHTML()}
      <nav class="modes">
        <button class="mode-card" type="button" data-mode="solo"><span class="m-art" aria-hidden="true">${pinArt()}</span><span class="m-name">${t('solo')}</span>${best && best.n > 0 ? `<span class="m-best">${icon('crown', 18)}<b class="num">${fmt(best.total)}</b><span class="num">/ ${fmt(best.n * TOP)}</span></span>` : ''}</button>
        <button class="mode-card" type="button" data-mode="ffa"><span class="m-art trio" aria-hidden="true">${pinArt('p1')}${pinArt('p0')}${pinArt('p3')}</span><span class="m-name">${t('multi')}</span></button>
      </nav>
      ${scaleHTML()}
      <p class="credit">${t('credit')}</p>
    </div>`;
  // the window on the stage says what the game is
  deck.hidden = false;
  deck.className = 'deck dialog say';
  deck.innerHTML = `<p class="who say-name" translate="no">Atlas</p><p class="say-line"><span class="sizer" aria-hidden="true">${t('tagline')}</span><span id="say-line"></span></p>`;
  const said = typeOut($('#say-line'), t('tagline'), { cps: 60, blip: fresh });
  const line = { stop() { said.skip(); if (typing === line) typing = null; } };
  typing = line;
  said.done.then(() => { if (typing === line) typing = null; });
  syncPad();
  $$('.mode-card').forEach((b) => b.addEventListener('click', () => {
    S.mode = b.dataset.mode;
    if (S.mode === 'solo') renderSetup(); else renderEntry();
  }));
}

// the time slider runs from 10 seconds to 2 minutes, and one step past the end means "no limit"
const T_OFF = T_MAX + T_STEP;
const timeText = (v) => (v > T_MAX ? t('t_0') : t('secs', { n: v }));
function optionsHTML(cfg, editable = true) {
  const slider = (key, label, min, max, step, value, text) => `
    <div class="opt opt-range"><label for="opt-${key}">${label}</label><b class="val num" id="val-${key}">${text}</b>
      <input class="range" type="range" id="opt-${key}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}" aria-valuetext="${esc(text)}" style="--fill-to:${((value - min) / (max - min)) * 100}%" ${editable ? '' : 'disabled'}>
    </div>`;
  const tv = cfg.t || T_OFF;
  return slider('n', t('rounds'), N_MIN, N_MAX, 1, cfg.n, String(cfg.n))
    + slider('t', t('time'), T_MIN, T_OFF, T_STEP, tv, timeText(tv));
}
// onChange runs when a choice is settled: a slider let go
function wireOptions(onChange) {
  $$('.range').forEach((el) => {
    const key = el.dataset.key;
    const read = () => {
      const v = Number(el.value);
      const text = key === 't' ? timeText(v) : String(v);
      const changed = $(`#val-${key}`).textContent !== text;
      S.cfg[key] = key === 't' ? (v > T_MAX ? 0 : v) : v;
      $(`#val-${key}`).textContent = text;
      el.setAttribute('aria-valuetext', text);
      el.style.setProperty('--fill-to', `${((v - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100}%`);
      return changed;
    };
    el.addEventListener('input', () => { if (read()) sound.note(key === 'n' ? (S.cfg.n - N_MIN) % 11 : Math.round(Number(el.value) / T_STEP) % 11, 0.6); });
    el.addEventListener('change', () => { read(); store.set('clack-atlas-cfg', S.cfg); if (onChange) onChange(); });
  });
}

function renderSetup() {
  const fresh = setView('setup');
  idleMap();
  app.innerHTML = `
    <div class="col${fresh ? ' step-in' : ''}">
      ${backHTML(t('menu'))}
      <h1 class="title small">${t('solo')}</h1>
      <section class="panel"><div class="opts">${optionsHTML(S.cfg)}</div></section>
      <div class="actions"><button class="btn wide" id="start" type="button">${icon('play', 18)}${t('start')}</button></div>
      <p class="status" id="setup-note" role="status"></p>
    </div>`;
  syncPad();
  $('#back').addEventListener('click', renderMenu);
  wireOptions();
  $('#start').addEventListener('click', startSolo);
}

// ---------- solo ----------
let solo = null;
async function startSolo() {
  const btn = $('#start');
  const note = $('#setup-note');
  if (!btn || btn.disabled) return;
  const qs = chooseRounds(S.cfg);
  btn.disabled = true;
  note.className = 'status blink';
  note.textContent = t('fetching');
  const ok = await loadVerses(qs.map((q) => q[1]));
  if (S.view !== 'setup') return;                  // went back to the menu while the verses were on their way
  if (!ok) { btn.disabled = false; note.className = 'status error'; note.textContent = t('e_verses'); replay(note, 'shake'); sound.play('wrong'); return; }
  sound.play('start');
  solo = { qs, r: 0 };
  S.newBest = false;
  S.rounds = [];
  S.total = 0;
  soloAsk();
}
function soloAsk() {
  const [pid, verse] = solo.qs[solo.r];
  beginRound({ r: solo.r, n: solo.qs.length, pid, verse, ends: deadline(S.cfg.t) });
}
function soloLock(guess) {
  const place = places.get(S.play.pid);
  const km = guess ? kmFrom(guess, place) : null;
  reveal({ mine: guess ? { g: guess, km, s: scoreFor(km) } : null, others: [] });
}
function soloNext() {
  solo.r += 1;
  if (solo.r >= solo.qs.length) { finishGame(); return; }
  soloAsk();
}
function finishGame() {
  S.newBest = false;                                 // only a solo game is measured against the player's best
  if (S.mode === 'solo') {
    const best = store.get('clack-atlas-best', null);
    const n = S.rounds.length;
    S.newBest = !best || !(best.n > 0) || S.total / n > best.total / best.n;
    if (S.newBest) store.set('clack-atlas-best', { total: S.total, n });
  }
  renderFinal(true);
  // the end of a game is announced once, here, not every time its screen is drawn again
  const avg = S.total / (S.rounds.length || 1);
  sound.play(avg >= 2000 ? 'win' : avg >= 600 ? 'right' : 'lose');
}

// ---------- a round: asking ----------
// In a room your pin is your own colour, as it is on every other screen, and carries a word to tell it from the
// others'. On your own it is the first colour.
function paintMe() {
  const mp = S.mode !== 'solo' && !!S.st;
  const slot = mp ? slotFor(me.id, myTeam()) : 0;
  mapView.style.setProperty('--me', `var(--p-${slot})`);
  mapView.dataset.me = slot;                    // map.css tints the pin's picture to this colour
  mapView.style.setProperty('--me-lo', `var(--p-${slot}-lo)`);
  mapView.classList.toggle('mp', mp);
}
// A timed round's clock starts once the verse has been said.
const deadline = (seconds) => (seconds ? Date.now() + LEAD_MS + seconds * 1000 : 0);
// In a room with a time limit, the first pin to be locked in leaves everyone else this long (unless they had less).
const CUT_MS = 15000;
let ticker = 0;
// cut: who pinned first, if the round's time has already been cut (for someone who walks into a room part-way)
function beginRound({ r, n, pid, verse, ends, cut = '' }) {
  stopClock();
  stopReveal();
  const first = mapOn !== 'play';                    // the map is about to go from its frame to the whole screen
  mapOn = 'play';
  S.play = { r, n, pid, verse, ends, cut, phase: 'ask', pin: null, guess: null, result: null, counted: false, folded: false, noVerse: false };
  const fresh = setView('play');
  paintMe();
  app.innerHTML = '';
  renderAsk(true);
  if (fresh) replay(hud, 'step-in');
  replay(deck, 'step-in');
  sayVerse();
  syncPad();
  map.reset({ animate: !first });
  map.setPinning(true);
  startClock();
}

// ---------- the strip over the map: the round, the clock, the score ----------
hud.innerHTML = `
  <div class="hud-left"><button class="hud-back" id="quit" type="button">${icon('back', 24)}<span class="arm-text"></span></button><p class="hud-round" id="hud-round"></p></div>
  <div class="clock" id="clock" role="timer" hidden><b class="num"></b></div>
  <div class="hud-tally" id="hud-tally"></div>
  <div class="meter flow" id="meter" aria-hidden="true"><i></i></div>`;
$('#quit').addEventListener('click', (e) => confirmLeave(e.currentTarget, t('quit'), leaveGame));
const clockEl = $('#clock');
const clockNum = $('.num', clockEl);
const clockMeter = $('#meter');
const rimEl = document.createElement('div');
rimEl.className = 'rim';
rimEl.setAttribute('aria-hidden', 'true');
document.body.append(rimEl);

// shown: the score to show (at the reveal the old one, which then counts up to the new)
function paintHud(shown = S.total) {
  const p = S.play;
  if (!p) return;
  const mp = S.mode !== 'solo';
  const teams = mp && S.st && S.st.mode === 'teams';
  const rank = mp && S.st && !teams ? myRank() : null;
  $('#quit').setAttribute('aria-label', t('quitAria'));
  const round = $('#hud-round');
  round.innerHTML = `${icon('pin', 18)}<b class="num">${p.r + 1}</b><span class="num">/${p.n}</span>`;
  round.setAttribute('aria-label', t('step', { r: p.r + 1, n: p.n }));
  $('#hud-tally').innerHTML = teams
    ? [0, 1].map((k) => `<p class="hud-team${myTeam() === k ? ' mine' : ''}" style="--c:var(--p-${TEAM_SLOT[k]})" aria-label="${esc(t('team' + k))}"><i></i><b class="num">${fmt(S.st.tt ? S.st.tt[k] : 0)}</b></p>`).join('')
    : `${rank ? `<p class="hud-rank" aria-label="${esc(t('rank'))}">${icon('crown', 18)}<b class="num">${rank.place}</b><span class="num">/${rank.of}</span></p>` : ''}<p class="hud-score" aria-label="${esc(t('score'))}">${icon('star', 18)}<b class="num" id="total">${fmt(shown)}</b></p>`;
}

// ---------- the time left ----------
// A timed round's clock: the seconds left as a number, beside a bar of cells that go out one by one. It runs for
// as long as the round is open: while you are choosing, and after you have pinned, while the others are. In the
// last five seconds it turns red and blinks, each second sounds, and for anyone still choosing the edges of the
// screen flash (the rim).
const secondsLeft = (leftMs) => Math.max(0, Math.ceil(leftMs / 1000));
let clockText = '';     // what the number shows
let cellsOn = -1;
let rimOn = false;
let noteTimer = 0;

function startClock() {
  clearInterval(ticker);
  const p = S.play;
  const total = S.cfg.t * 1000;
  if (!p || !p.ends || !total || (p.phase !== 'ask' && p.phase !== 'wait')) { stopClock(); return; }
  clockEl.hidden = false;
  document.body.classList.add('timed');
  clockText = '';
  cellsOn = -1;
  paintClock(p.ends - Date.now(), true);
  ticker = setInterval(tick, 100);
}
function tick() {
  const p = S.play;
  if (!p || !p.ends || S.view !== 'play' || (p.phase !== 'ask' && p.phase !== 'wait')) { stopClock(); return; }
  const leftMs = p.ends - Date.now();
  paintClock(leftMs);
  if (leftMs <= 0 && p.phase === 'ask') lockIn(true);
}
// quiet: the clock has just been put up, so nothing sounds
function paintClock(leftMs, quiet = false) {
  const p = S.play;
  const total = S.cfg.t * 1000;
  const secs = secondsLeft(Math.min(leftMs, total));     // while the verse is being said the clock stands at the full time
  const text = String(secs);
  const low = leftMs <= LOW_MS && leftMs > 0;
  const choosing = p.phase === 'ask';
  clockEl.classList.toggle('low', low);
  clockMeter.classList.toggle('low', low);
  clockMeter.style.setProperty('--at', `${Math.min(1, Math.max(0, leftMs) / total) * 100}%`);
  if (text !== clockText) {
    clockText = text;
    clockNum.textContent = text;
    clockEl.setAttribute('aria-label', t('clock', { n: secs }));
    // the last five seconds can be heard, by whoever is still choosing
    if (!quiet && choosing && secs > 0 && secs <= 5) { sound.play('warn'); haptic('tap'); }
  }
  // the red at the edges of the screen is for those who still have a pin to place
  const rim = low && choosing;
  if (rim !== rimOn) { rimOn = rim; rimEl.classList.toggle('on', rim); }
}
function stopClock() {
  clearInterval(ticker);
  clearTimeout(noteTimer);
  clockEl.hidden = true;
  clockEl.classList.remove('low');
  clockMeter.classList.remove('low');
  cutNote.hidden = true;
  document.body.classList.remove('timed');
  rimEl.classList.remove('on');
  rimOn = false;
  clockText = '';
}
// Someone has locked in the round's first pin (st.cut is who), and the host has cut what is left to 15 seconds:
// the clock jumps, and a plate under the strip says why for a few seconds.
function cutClock(st) {
  const p = S.play;
  p.cut = st.cut;
  const ends = Date.now() + st.left;
  if (ends >= p.ends) return;
  p.ends = ends;
  paintClock(p.ends - Date.now(), true);
  replay(clockEl, 'shake');
  const whoCut = st.pl.find((x) => x[0] === st.cut);
  cutNote.textContent = st.cut === me.id ? t('cutYou') : t('cutBy', { name: whoCut ? whoCut[1] : '' });
  cutNote.hidden = false;
  replay(cutNote, 'step-in');
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { cutNote.hidden = true; }, 4000);
  if (p.phase === 'ask') { sound.play('hurt'); haptic('bad'); }
}

function renderPlay() {
  const p = S.play;
  if (!p) return;
  if (p.phase === 'ask') renderAsk(false);
  else if (p.phase === 'wait') renderWait();
  else renderShow();
}

// fresh: a new round (its verse is about to be said); otherwise the window is being drawn again as it was
function renderAsk(fresh) {
  const p = S.play;
  paintHud();
  deck.hidden = false;
  deck.className = `deck dialog ask${p.folded ? ' folded' : ''}`;
  deck.innerHTML = `
    <p class="who find" id="find">${icon('pin', 18)}<b></b></p>
    <div class="verse" id="verse" role="button" tabindex="0" aria-expanded="${!p.folded}" aria-label="${esc(t('unfold'))}"><p class="verse-text" id="verse-text" aria-live="polite"></p></div>
    <button class="btn wide" id="lock" type="button"></button>`;
  const verse = $('#verse');
  verse.addEventListener('click', () => {
    if (typing) { stopTyping(); return; }
    if (narrow.matches) { sound.play('move'); setFolded(!p.folded); }
  });
  verse.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); verse.click(); } });
  $('#lock').addEventListener('click', () => lockIn(false));
  paintLock();
  if (!fresh) writeVerse(false);
  syncPad();
}
// The button is also the hint: until there is a pin it says what to do, and cannot be pressed.
function paintLock() {
  const p = S.play;
  const lock = $('#lock');
  if (!p || !lock) return;
  lock.disabled = !p.pin;
  lock.innerHTML = p.pin ? `${icon('check', 18)}${t('confirm')}` : `${icon('pin', 18)}${t('tap')}`;
}

// the map says the pin has been dropped, moved or taken away
function pinMoved(pin) {
  const p = S.play;
  if (!p || p.phase !== 'ask') return;
  const had = !!p.pin;
  p.pin = pin;
  paintLock();
  if (pin && !had) replay($('#lock'), 'flash');
  if (pin) foldVerse();
}

function lockIn(timedOut) {
  const p = S.play;
  if (!p || p.phase !== 'ask') return;
  const pin = map.getPin();          // where the pin is at this moment, even if it is in the player's hand
  if (!timedOut && !pin) return;
  dropFingers();
  stopTyping();
  map.setPinning(false);
  p.guess = pin ? [round4(pin.lat), round4(pin.lon)] : null;
  if (S.mode === 'solo') { soloLock(p.guess); return; }
  p.phase = 'wait';
  if (p.ends) paintClock(p.ends - Date.now());       // the clock runs on for the others; the red at the edges is no longer for you
  S.room.presence({ a: { r: p.r, g: p.guess } });
  renderWait();
  replay(deck, 'step-in');
  if (S.isHost) hostCollect();
}

// ---------- a round: waiting for the others ----------
function renderWait() {
  const p = S.play;
  const st = S.st;
  const players = st ? st.pl.filter((x) => x[7]) : [];
  const pending = players.filter((x) => !x[6]).length;
  paintHud();
  deck.hidden = false;
  deck.className = 'deck dialog wait';
  deck.innerHTML = `
    <p class="who ${p.guess ? 'ok' : 'none'}">${icon(p.guess ? 'check' : 'clock', 18)}<b>${t(p.guess ? 'locked' : 'v_none')}</b></p>
    <p class="wait-line${pending > 0 ? ' blink' : ''}" role="status">${pending > 0 ? t('waitN', { n: pending }) : t('waitAll')}</p>
    <ul class="roster wait-roster">${players.map((x) => `<li class="${x[6] ? 'in' : ''}">${who(x[0], x[1], slotFor(x[0], x[2]))}${x[6] ? icon('check', 18) : icon('dots', 18)}</li>`).join('')}</ul>`;
  syncPad();
}

// ---------- a round: the reveal ----------
// What the map is asked to show for the round's result. In a room everyone who pinned is on it, with their face
// and in their own colour (their team's in a team game); the nearest few carry their names.
function revealOpts() {
  const p = S.play;
  const { mine, others } = p.result;
  const place = places.get(p.pid);
  const pins = others.filter((o) => o.g).sort((a, b) => a.km - b.km);
  return {
    truth: { lat: place.lat, lon: place.lon, name: place[lang] },
    mine: mine ? { lat: mine.g[0], lon: mine.g[1] } : null,
    tag: mine ? kmText(mine.km) : '',
    others: pins.map((o, k) => {
      const slot = slotFor(o.id, o.team);
      return { name: k < MAX_NAMED ? o.name : '', color: `var(--p-${slot})`, lo: `var(--p-${slot}-lo)`, face: avatar(o.id, slot), lat: o.g[0], lon: o.g[1] };
    }),
  };
}
// The map shows a reveal as it was made. If the language has changed since, it is put up again at once, without
// the motion, so the names on it are in the page's language.
let onMap = '';          // which reveal the map is showing: the round and the language
function showAgain() {
  const p = S.play;
  if (S.view !== 'play' || !p || p.phase !== 'show' || !p.counted) return;
  const key = `${p.r}/${lang}`;
  if (key === onMap) return;
  onMap = key;
  stopReveal();
  map.reveal({ ...revealOpts(), instant: true });
}
// While the view is moving to the answer the map takes no clicks, drags or wheel (map.js ignores them too; this
// keeps the cursor from promising otherwise). revealRun goes up when a reveal starts and when one is called off.
let revealRun = 0;
function stopReveal() {
  revealRun += 1;
  document.body.classList.remove('revealing');
}

// The answer arrives all at once: the result is in the window (the verdict, the distance counting up, the
// points), the flag and the lines are on the map, and the view moves to take them in. Nothing waits for anything.
// result: { mine: { g, km, s } | null, others: [{ id, name, team, g, km, s }] }
// instant: for someone who walks into a room while an answer is on show: it is simply put up, with no motion
function reveal(result, { instant = false } = {}) {
  const p = S.play;
  stopClock();
  stopTyping();
  map.setPinning(false);
  p.phase = 'show';
  p.result = result;
  p.counted = true;
  const { mine } = result;
  const gained = mine ? mine.s : 0;
  const was = S.total;
  S.rounds.push({ pid: p.pid, km: mine ? mine.km : null, s: gained, g: mine ? mine.g : null });
  S.total += gained;
  renderShow(!instant, was);
  syncPad();
  onMap = `${p.r}/${lang}`;
  if (instant) { map.reveal({ ...revealOpts(), instant: true }); return; }
  const run = ++revealRun;
  document.body.classList.add('revealing');
  map.reveal(revealOpts()).then(() => { if (run === revealRun) document.body.classList.remove('revealing'); });
  // what it sounds like: the numbers tick up, and when they stop, how well it went
  const verdict = verdictOf(mine ? mine.km : null);
  const good = verdict === 'exact' || verdict === 'near' || verdict === 'close';
  haptic(good ? 'ok' : verdict === 'region' ? 'tap' : 'bad');
  setTimeout(() => {
    if (run !== revealRun || S.play !== p) return;
    sound.play(verdict === 'exact' ? 'win' : good ? 'right' : verdict === 'region' ? 'coin' : verdict === 'none' ? 'lose' : 'wrong');
  }, reduced ? 0 : 640);
  const next = $('#next');
  if (next) next.focus({ preventScroll: true });
}

// The result. fresh: this is the moment the answer arrived, so the verdict is stamped on and the numbers count up.
// was: the score before this round's points, from which the score in the strip counts up.
function renderShow(fresh = false, was = S.total) {
  const p = S.play;
  const { mine, others } = p.result;
  const place = places.get(p.pid);
  const verdict = verdictOf(mine ? mine.km : null);
  const gained = mine ? mine.s : 0;
  const mp = S.mode !== 'solo';
  const last = p.r + 1 >= p.n;
  const canNext = !mp || S.isHost;
  const teams = mp && S.st && S.st.mode === 'teams';
  const listed = mp ? [...others, { id: me.id, name: me.name, team: myTeam(), g: mine ? mine.g : null, km: mine ? mine.km : null, s: gained, me: true }]
    .sort((a, b) => b.s - a.s || (a.km ?? Infinity) - (b.km ?? Infinity)) : [];
  const counting = teams ? new Set([0, 1].map((k) => (teamBest(S.st, k) || [])[0])) : null;
  const hadFocus = !!document.activeElement && document.activeElement.id === 'next';
  paintHud(was);
  deck.hidden = false;
  deck.className = `deck dialog show v-${verdict}${mp ? ' mp' : ''}${fresh ? ' fresh' : ''}`;
  deck.innerHTML = `
    <p class="who verdict" role="status"><b>${t('v_' + verdict)}</b></p>
    <div class="res">
      <p class="res-dist">${mine ? `<b class="num" id="dist">${kmNum(mine.km)}</b><span>${t('kmUnit')}</span>` : `<b class="num">--</b><span>${t('noGuess')}</span>`}</p>
      <p class="res-gain"><img class="star-pic rimmed" src="/img/star.png?v=1" alt="" draggable="false"><b class="num" id="gain">+${fmt(gained)}</b></p>
    </div>
    <div class="res-info">
      <p class="res-place">${pix('flag', 18)}<b>${esc(place[lang])}</b><span class="res-ref">${esc(refText(p.verse))}</span></p>
      <p class="res-note">${esc(place.note[lang])}</p>
    </div>
    ${teams ? teamRoundHTML() : ''}
    <div class="res-act">${canNext ? `<button class="btn wide" id="next" type="button">${last ? t('finish') : t('next')}${pix('next', 18)}</button>` : `<p class="status blink">${t('waitHost')}</p>`}</div>
    ${mp ? `<ol class="board res-board">${listed.map((o, k) => `<li class="${o.me ? 'me' : ''}${counting && !counting.has(o.id) ? ' spare' : ''}"><span class="rank">${k + 1}</span>${who(o.id, o.name, slotFor(o.id, o.team))}<span class="b-d">${o.g ? kmText(o.km) : t('noGuess')}</span><span class="pts">+${fmt(o.s)}</span></li>`).join('')}</ol>` : ''}`;
  const next = $('#next');
  if (next) next.addEventListener('click', () => { if (mp) hostNext(); else soloNext(); });
  if (next && hadFocus) next.focus({ preventScroll: true });
  if (fresh && !reduced) {
    // the distance and the points count up together; the score in the strip follows
    if (mine) {
      const tenths = mine.km < 9.95;
      countTo($('#dist'), tenths ? Math.round(mine.km * 10) : Math.round(mine.km), { from: 0, ms: 600, fmt: (v) => (tenths ? (v / 10).toFixed(1) : fmt(v)) });
    }
    if (gained) {
      countTo($('#gain'), gained, { from: 0, ms: 600, tick: !mine, fmt: (v) => `+${fmt(v)}` });
      const total = $('#total');
      if (total) countTo(total, was + gained, { from: was, ms: 600, tick: false, fmt });
    }
  } else {
    const total = $('#total');
    if (total) total.textContent = fmt(S.total);
  }
}

// ---------- the end ----------
// fresh: the game has just ended (the score counts up); otherwise the screen is being drawn again
function renderFinal(fresh = false) {
  const stepIn = setView('final') || fresh;
  stopClock();
  S.play = null;
  idleMap();
  const n = S.rounds.length || 1;
  const max = n * TOP;
  const avg = S.total / n;
  const title = t(`r_${avg >= 2600 ? 4 : avg >= 2000 ? 3 : avg >= 1300 ? 2 : avg >= 600 ? 1 : 0}`);
  const mp = S.mode !== 'solo';
  const st = S.st;
  const teams = mp && st && st.mode === 'teams';
  const board = mp && st ? [...st.pl].sort((a, b) => b[3] - a[3]) : [];
  const teamTotals = teams ? [0, 1].map((k) => (st.tt ? st.tt[k] : 0)) : null;
  app.innerHTML = `
    <div class="col${stepIn ? ' step-in' : ''}">
      ${backHTML(mp ? t('leave') : t('menu'))}
      <section class="panel final-top">
        <p class="chip game rank-title">${title}</p>
        <p class="final-total">${trophy()}<b class="num" id="final-total">${fmt(S.total)}</b><span class="num">${t('outOf', { n: fmt(max) })}</span></p>
        ${S.newBest ? `<p class="chip gold new-best">${icon('crown', 18)}${t('newBest')}</p>` : ''}
      </section>
      ${teams ? `<div class="team-final">${[0, 1].map((k) => `<p class="hud-team${teamTotals[k] >= teamTotals[1 - k] ? ' lead' : ''}" style="--c:var(--p-${TEAM_SLOT[k]})"><i></i><span>${t('team' + k)}</span><b class="num">${fmt(teamTotals[k])}</b>${teamTotals[k] >= teamTotals[1 - k] ? icon('crown', 18) : ''}</p>`).join('')}</div>` : ''}
      ${mp ? `<ol class="board">${board.map((x, k) => `<li class="${x[0] === me.id ? 'me' : ''}${x[7] ? '' : ' away'}"><span class="rank">${medal(k + 1)}</span>${who(x[0], x[1], slotFor(x[0], x[2]))}<span class="pts">${fmt(x[3])}</span></li>`).join('')}</ol>` : ''}
      <ol class="board recap">${S.rounds.map((r, k) => `<li tabindex="0" role="button" aria-pressed="false" data-blip><span class="rank">${k + 1}</span><span class="r-name">${esc(places.get(r.pid)[lang])}</span><span class="b-d">${r.km === null ? t('noGuess') : kmText(r.km)}</span><span class="pts">+${fmt(r.s)}</span></li>`).join('')}</ol>
      <div class="actions">${!mp || S.isHost ? `<button class="btn wide" id="again" type="button">${t('again')}</button>` : `<p class="status blink">${t('waitHost')}</p>`}</div>
      ${mp && S.isHost ? swapMenu('atlas', lang) : ''}
    </div>`;
  syncPad();
  $('#back').addEventListener('click', (e) => (mp ? confirmLeave(e.currentTarget, t('sure'), leaveGame) : leaveGame()));
  const again = $('#again');
  if (again) again.addEventListener('click', () => { if (mp) hostToLobby(); else renderSetup(); });
  if (mp && S.isHost) wireRoomSwap();
  if (fresh && !reduced && S.total > 0) countTo($('#final-total'), S.total, { from: 0, ms: 700, fmt });

  // Every round is on the map: the place, numbered as in the list, joined to where the pin was. A row of the list,
  // or its spot on the map, brings that round forward; a click keeps it there, and another click lets it go.
  recapOn = true;
  const rows = $$('.recap li');
  let kept = null;
  let hover = 0;
  const show = (k) => {
    rows.forEach((li, i) => { li.classList.toggle('on', i === k); li.setAttribute('aria-pressed', String(i === kept)); });
    map.focus(k);
  };
  const choose = (k) => {
    clearTimeout(hover);
    kept = kept === k ? null : k;
    show(kept);
    if (kept !== null && narrow.matches) stage.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  };
  map.recap(S.rounds.map((r) => {
    const place = places.get(r.pid);
    return { truth: { lat: place.lat, lon: place.lon, name: place[lang] }, mine: r.g ? { lat: r.g[0], lon: r.g[1] } : null, tag: r.km === null ? '' : kmText(r.km) };
  }), { onPick: choose });
  rows.forEach((li, k) => {
    li.addEventListener('click', () => choose(k));
    li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); choose(k); } });
    // a mouse passing over the list does not send the map flying: only one that stops on a row
    li.addEventListener('pointerenter', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(hover); hover = setTimeout(() => show(k), 140); });
    li.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'mouse') return; clearTimeout(hover); hover = setTimeout(() => show(kept), 140); });
  });
}

function leaveGame() {
  stopClock();
  stopReveal();
  clearTimeout(hostWatch);
  if (S.room) {
    const room = S.room;
    if (S.isHost) { clearTimeout(sendTimer); clearTimeout(host.timer); room.emit('st', { seq: host.seq + 1000, ph: 'closed', mode: host.mode, cfg: host.cfg, h: me.id, pl: [] }); }
    setTimeout(() => room.leave(), 200);
    S.room = null; S.st = null; S.isHost = false; S.code = '';
    netChip.hidden = true;
    history.replaceState(null, '', location.pathname);
  }
  S.play = null;
  if (S.mode !== 'solo') S.mode = 'ffa';
  renderMenu();
}
// Leaving a room without a word, because the whole room is going to another game: clocks stop, nobody is told
// "the host left", and the page is about to change.
function leaveQuietly() {
  stopClock();
  stopReveal();
  clearTimeout(hostWatch);
  clearTimeout(sendTimer);
  clearTimeout(host.timer);
  const room = S.room;
  S.room = null;
  netChip.hidden = true;
  if (room) room.leave();
}
// the host's row of cartridges: one press takes everyone in the room to another game
let swapping = false;
function wireRoomSwap() {
  const root = $('.swap', app);
  if (!root || !S.room) return;
  root.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || !e.target.closest('.cart[data-game]:not(:disabled)')) return;
    if (swapping) { e.stopPropagation(); return; }
    swapping = true;
  }, true);
  wireSwap(root, S.room, { before: leaveQuietly, onFail: () => { swapping = false; } });
}

// ---------- multiplayer: getting into a room ----------
let ioLoading = null;
const loadIo = () => (ioLoading ||= new Promise((resolve) => {
  if (window.io) { resolve(true); return; }
  const s = document.createElement('script');
  s.src = '/socket.io/socket.io.js';
  s.onload = () => resolve(true);
  s.onerror = () => { ioLoading = null; resolve(false); };
  document.head.append(s);
}));

// A host who arrives from another game with the room (see arrival() in /js/arcade.js) but has no name yet: the
// key to the room is kept here while they type one.
let heldKey = null;      // { code, key }
function renderEntry(prefill = '') {
  // drawn again while it is on screen (the language changed): what has been typed stays
  const typed = S.view === 'entry' && $('#nick') && $('#code') ? { nick: $('#nick').value, code: $('#code').value } : null;
  const fresh = setView('entry');
  idleMap();
  app.innerHTML = `
    <div class="col${fresh ? ' step-in' : ''}">
      ${backHTML(t('menu'))}
      <h1 class="title small">${t('multi')}</h1>
      <section class="panel entry">
        <label class="field"><span>${t('name')}</span><input id="nick" type="text" maxlength="14" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" value="${esc(typed ? typed.nick : (playerName.get() || me.name))}"></label>
        <button class="btn wide game" id="create" type="button">${t('create')}</button>
        <p class="or" aria-hidden="true"><span>${t('or')}</span></p>
        <div class="field"><label for="code">${t('code')}</label>
          <div class="join-row"><input id="code" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" enterkeyhint="go" placeholder="0000" value="${esc(prefill || (typed ? typed.code : ''))}"><button class="btn" id="join" type="button">${t('join')}</button></div>
        </div>
      </section>
      <p class="status error" id="error" role="alert">${esc(S.error)}</p>
    </div>`;
  S.error = '';
  syncPad();
  $('#back').addEventListener('click', renderMenu);
  const say = (text, bad) => {
    const el = $('#error');
    if (!el) return;
    el.textContent = text;
    el.className = `status ${bad ? 'error' : 'blink'}`;
    if (bad) { replay(el, 'shake'); sound.play('wrong'); haptic('bad'); }
  };
  const fail = (key, field) => {
    say(t(key), true);
    $$('#create, #join').forEach((b) => { b.disabled = false; });
    if (field) { replay(field, 'shake'); field.focus(); }
  };
  const named = () => {
    me.name = cleanName($('#nick').value);
    store.set('clack-atlas-me', me);
    if (!me.name) { fail('e_name', $('#nick')); return false; }
    playerName.set(me.name);
    return true;
  };
  const busy = () => { $$('#create, #join').forEach((b) => { b.disabled = true; }); say(t('connecting'), false); };
  $('#create').addEventListener('click', async () => {
    if (!named()) return;
    busy();
    const err = await createRoom();
    if (err && S.view === 'entry') fail(err);
  });
  const doJoin = async () => {
    if (!named()) return;
    const code = $('#code').value.trim();
    if (!/^\d{4}$/.test(code)) { fail('e_code', $('#code')); return; }
    busy();
    const err = heldKey && heldKey.code === code ? await hostRoom(code, heldKey.key) : await joinRoom(code);
    if (err && S.view === 'entry') fail(err, err === 'e_none' ? $('#code') : null);
  };
  $('#join').addEventListener('click', doJoin);
  $('#code').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
  $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); doJoin(); } });
  $('#nick').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); if (/^\d{4}$/.test($('#code').value.trim())) doJoin(); else $('#create').click(); } });
  if (fresh && !('ontouchstart' in window)) ($('#nick').value ? (prefill ? $('#join') : $('#create')) : $('#nick')).focus({ preventScroll: true });
}

async function createRoom() {
  if (!(await loadIo())) return 'e_net';
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    let room;
    try { room = await openRoom(`at-${code}`); } catch (e) { return e && e.code === 'busy' ? 'e_full' : 'e_net'; }
    if (!room.first.ownerKey) { room.leave(); continue; }   // somebody already has this number
    enterRoom(room, code, true);
    return '';
  }
  return 'e_net';
}
async function joinRoom(code) {
  if (!(await loadIo())) return 'e_net';
  let room;
  try { room = await openRoom(`at-${code}`); } catch (e) { return e && e.code === 'room_full' ? 'e_full' : 'e_net'; }
  if (room.first.ownerKey) { room.leave(); return 'e_none'; }   // the room was empty: nobody is hosting it
  enterRoom(room, code, false);
  return '';
}
// The host of a room that has just come over from another game: the server kept this room for them, and the key
// they were handed gives them its host's seat.
async function hostRoom(code, key) {
  if (!(await loadIo())) return 'e_net';
  let room;
  try { room = await openRoom(`at-${code}`, key); } catch (e) { return e && e.code === 'room_full' ? 'e_full' : 'e_net'; }
  heldKey = null;
  enterRoom(room, code, room.isHost);
  return '';
}

// the room's number, and one line about what is happening: connecting, or waiting for the host's first word
function renderDoor(code, line) {
  const fresh = setView('lobby');
  idleMap();
  app.innerHTML = `
    <div class="col${fresh ? ' step-in' : ''}">
      ${backHTML(t('leave'))}
      <section class="panel room-card"><h3>${t('room')}</h3><p class="digits" aria-label="${esc(code)}">${[...code].map((ch) => `<b>${esc(ch)}</b>`).join('')}</p></section>
      <p class="status blink" role="status">${esc(line)}</p>
    </div>`;
  syncPad();
  $('#back').addEventListener('click', leaveGame);
}

let hostWatch = 0;
function enterRoom(room, code, asHost) {
  S.room = room;
  S.code = code;
  S.isHost = asHost;
  S.st = null;
  S.rounds = [];
  S.total = 0;
  swapping = false;
  history.replaceState(null, '', `#room-${code}`);
  room.presence({ id: me.id, n: me.name });
  room.on('st', onState);
  // the host has taken the room to another game: follow, without a word about anyone leaving
  room.on('goto', (data, mine) => { if (!mine && S.room === room) followRoom(data, { before: leaveQuietly }); });
  room.onPeers(() => { if (S.room !== room) return; if (S.isHost) hostPeers(); else watchHost(); });
  room.onConnection((up) => { if (S.room !== room) return; netChip.textContent = up ? '' : t('reconnecting'); netChip.hidden = up; });
  if (asHost) { hostInit(); hostPeers(); sound.play('join'); } else {
    renderDoor(code, t('waitHost'));
    // someone who followed a room here can be ahead of its host; if the host never comes, the room is given up
    clearTimeout(hostWatch);
    hostWatch = setTimeout(() => { if (S.room === room && !S.st) { S.notice = t('hostGone'); leaveGame(); sound.play('lose'); } }, 45000);
  }
}

// a guest notices when the host has gone for good
function watchHost() {
  if (!S.st || !S.room) return;
  clearTimeout(hostWatch);
  const hostHere = () => S.room.peers().some((p) => p.presence && p.presence.id === S.st.h);
  if (hostHere()) return;
  hostWatch = setTimeout(() => {
    if (!S.room || S.isHost || !S.st) return;
    if (hostHere()) return;
    S.notice = t('hostGone');
    leaveGame();
    sound.play('lose');
  }, 9000);
}

// ---------- multiplayer: what everyone does with the host's broadcasts ----------
// st: { seq, ph, mode, cfg, r, n, q, nq, left, h, pl: [[id, name, team, total, pin, score, answered, connected]], tt, ta }
//   q is the round being asked, [the place's id, the verse's number], and nq the one after it, so its words can be fetched ahead of time
//   pin is [latitude, longitude], or null for none; it and the score stay hidden until the answer is shown
//   tt is each team's total, ta what each team got this round: the score of its closest pin
const myRow = () => (S.st ? S.st.pl.find((x) => x[0] === me.id) : null);
const myTeam = () => { const row = myRow(); return row ? row[2] : 0; };
const myTotalFromState = () => { const row = myRow(); return row ? row[3] : S.total; };
function myRank() {
  const st = S.st;
  if (!st) return null;
  const sorted = [...st.pl].sort((a, b) => b[3] - a[3]);
  const k = sorted.findIndex((x) => x[0] === me.id);
  return k < 0 ? null : { place: sorted.filter((x) => x[3] > sorted[k][3]).length + 1, of: sorted.length };
}
// the round's result as this player sees it, from the host's list
function resultFrom(st, place) {
  const row = myRow();
  const seen = (x) => { const g = isPin(x[4]) ? x[4] : null; return { g, km: g ? kmFrom(g, place) : null, s: x[5] }; };
  const mine = row && isPin(row[4]) ? seen(row) : null;
  const others = st.pl.filter((x) => x[0] !== me.id).map((x) => ({ id: x[0], name: x[1], team: x[2], ...seen(x) }));
  return { mine, others };
}

function onState(st) {
  if (!S.room) return;
  if (S.st && st.seq < S.st.seq) return;
  const before = S.st;
  S.st = st;
  S.mode = st.mode;
  S.cfg = tidyCfg({ ...S.cfg, ...st.cfg });
  if (!S.isHost) watchHost();
  const q = roundOf(st.q);
  if ((st.ph === 'ask' || st.ph === 'show') && !q) return;
  const nq = roundOf(st.nq);
  if (nq) loadVerses([nq.verse]);
  if (st.ph === 'closed') { S.notice = t('closed'); const room = S.room; S.room = null; room.leave(); S.st = null; S.play = null; S.isHost = false; S.code = ''; S.mode = 'ffa'; netChip.hidden = true; clearTimeout(hostWatch); stopClock(); stopReveal(); history.replaceState(null, '', location.pathname); renderMenu(); sound.play('lose'); return; }
  if (st.ph === 'lobby') {
    if (!before || before.ph !== 'lobby') { S.rounds = []; S.total = 0; S.play = null; }
    // someone has walked in
    if (before && before.ph === 'lobby' && st.pl.length > before.pl.length) sound.play('join');
    renderLobby();
    return;
  }
  if (st.ph === 'ask') {
    const p = S.play;
    if (!p || p.r !== st.r || S.view !== 'play') {
      S.room.presence({ a: null });
      if (st.r === 0) { S.rounds = []; S.total = 0; if (S.view !== 'play') sound.play('start'); } else S.total = myTotalFromState();
      beginRound({ r: st.r, n: st.n, pid: q.pid, verse: q.verse, ends: st.left ? Date.now() + st.left : 0, cut: st.cut || '' });
    } else {
      if (st.cut && !p.cut && p.ends && st.left) cutClock(st);
      if (p.phase === 'wait') renderWait();
    }
    return;
  }
  if (st.ph === 'show') {
    const p = S.play;
    const place = places.get(q.pid);
    if (p && p.r === st.r && p.phase === 'show') {
      // someone came or went while the answer is on show: the list is drawn again, the map stays as it is
      p.result = { mine: p.result.mine, others: resultFrom(st, place).others };
      renderShow();
      syncPad();
      return;
    }
    let walkedIn = false;
    if (!p || p.r !== st.r || S.view !== 'play') {
      // walked in during a reveal: show it without a pin of our own
      walkedIn = true;
      stopReveal();
      mapOn = 'play';
      S.play = { r: st.r, n: st.n, pid: q.pid, verse: q.verse, ends: 0, phase: 'ask', pin: null, guess: null, result: null, counted: false, folded: false, noVerse: false };
      setView('play');
      app.innerHTML = '';
      paintMe();
    }
    reveal(resultFrom(st, place), { instant: walkedIn });
    S.total = myTotalFromState();          // the host's count is the one that stands
    return;
  }
  if (st.ph === 'end') { S.total = myTotalFromState(); if (S.view !== 'final') finishGame(); }
}

// the player whose pin counts for team k this round: the closest one
const teamBest = (st, k) => st.pl.filter((x) => x[2] === k && isPin(x[4])).sort((a, b) => b[5] - a[5])[0] || null;
function teamRoundHTML() {
  const st = S.st;
  if (!st || !st.ta) return '';
  return `<div class="team-round">${[0, 1].map((k) => {
    const best = teamBest(st, k);
    return `<p class="hud-team" style="--c:var(--p-${TEAM_SLOT[k]})"><i></i><span>${t('team' + k)}</span><b class="num">+${fmt(st.ta[k])}</b>${best ? `<small>${esc(best[1])}</small>` : ''}</p>`;
  }).join('')}</div>`;
}

// ---------- multiplayer: the lobby ----------
let qrLoading = null;
const loadQr = () => (qrLoading ||= new Promise((resolve) => {
  const s = document.createElement('script');
  s.src = '/vendor/qrcode.js';
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.head.append(s);
}));
function qrSVG(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="${n + 4}" height="${n + 4}" fill="#FFFFFF"/><path d="${d}" fill="#17172B"/></svg>`;
}

// A slider being dragged must not be rebuilt under the finger, so the lobby waits for it to be let go.
let sliderHeld = false;
let lobbyStale = false;
window.addEventListener('pointerdown', (e) => { if (e.target instanceof Element && e.target.matches('.range')) sliderHeld = true; }, true);
for (const ev of ['pointerup', 'pointercancel']) {
  window.addEventListener(ev, () => {
    if (!sliderHeld) return;
    sliderHeld = false;
    setTimeout(() => { if (lobbyStale && S.view === 'lobby' && S.st) renderLobby(); }, 120);   // after the slider's own "change"
  }, true);
}

function renderLobby() {
  const st = S.st;
  if (!st) { renderDoor(S.code, t('waitHost')); return; }
  if (sliderHeld && S.view === 'lobby') { lobbyStale = true; return; }
  lobbyStale = false;
  const fresh = setView('lobby') || !$('.lobby', app);
  idleMap();
  const focused = document.activeElement && app.contains(document.activeElement) ? document.activeElement.id : '';
  const scrolled = app.scrollTop;
  const link = `${location.origin}/atlas/#room-${S.code}`;
  const teams = st.mode === 'teams';
  const tags = (x) => `${x[0] === st.h ? `<span class="tag-host" aria-label="${esc(t('host'))}">${icon('crown', 18)}</span>` : ''}`;
  const roster = (list) => list.map((x) => `<li class="${x[7] ? '' : 'away'}${x[0] === me.id ? ' me' : ''}">${who(x[0], x[1], slotFor(x[0], x[2]), tags(x))}</li>`).join('');
  const teamsOk = !teams || [0, 1].every((k) => st.pl.some((x) => x[2] === k && x[7]));
  const alone = st.pl.filter((x) => x[7]).length < 2;
  app.innerHTML = `
    <div class="col lobby${fresh ? ' step-in' : ''}">
      ${backHTML(t('leave'))}
      <section class="panel room-card">
        <h3>${t('room')}</h3>
        <p class="digits" aria-label="${esc(S.code)}">${[...S.code].map((ch) => `<b>${esc(ch)}</b>`).join('')}</p>
        <div class="invite"><div class="qr" id="qr"></div><div class="invite-side"><p class="link">${esc(link)}</p><button class="btn alt small" id="copy" type="button">${icon('copy', 18)}<span>${t('copy')}</span></button></div></div>
      </section>
      ${teams
    ? `<div class="team-cols">${[0, 1].map((k) => `<section class="panel tight team" style="--c:var(--p-${TEAM_SLOT[k]})"><h3 class="hud-team"><i></i><span>${t('team' + k)}</span><b class="num">${st.pl.filter((x) => x[2] === k).length}</b></h3><ul class="roster">${roster(st.pl.filter((x) => x[2] === k))}</ul>${myTeam() !== k ? `<button class="btn alt small" type="button" data-team="${k}">${t('joinTeam', { x: t('team' + k) })}</button>` : ''}</section>`).join('')}</div>`
    : `<section class="panel tight"><h3>${t('players')} <b class="num">${st.pl.length}</b></h3><ul class="roster">${roster(st.pl)}</ul></section>`}
      <div class="actions">${S.isHost
    ? `<button class="btn wide" id="start" type="button" ${teamsOk && !host.starting ? '' : 'disabled'}>${icon('play', 18)}${t('start')}</button><p class="status">${teamsOk ? (alone ? t('alone') : '') : t('needTeams')}</p>`
    : `<p class="status blink">${t('waitStart')}</p>`}</div>
      <section class="panel"><div class="opts">
        <div class="opt"><span id="opt-mode">${t('mode')}</span><div class="choice" role="radiogroup" aria-labelledby="opt-mode">${['ffa', 'teams'].map((m) => `<button type="button" role="radio" id="mode-${m}" data-mode="${m}" aria-checked="${st.mode === m}" tabindex="${st.mode === m ? 0 : -1}" ${S.isHost ? '' : 'disabled'}>${t(m)}</button>`).join('')}</div></div>
        ${optionsHTML(tidyCfg(st.cfg), S.isHost)}
      </div></section>
      ${S.isHost ? swapMenu('atlas', lang) : ''}
    </div>`;
  syncPad();
  app.scrollTop = scrolled;
  $('#back').addEventListener('click', (e) => confirmLeave(e.currentTarget, t('sure'), leaveGame));
  $('#copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); $('#copy span').textContent = t('copied'); sound.play('coin'); } catch { toast(link, 4000); }
  });
  loadQr().then((ok) => { const el = $('#qr'); if (ok && el && window.qrcode) el.innerHTML = qrSVG(link); });
  $$('[data-team]').forEach((b) => b.addEventListener('click', () => { S.room.presence({ tw: Number(b.dataset.team) }); if (S.isHost) hostPeers(); }));
  if (S.isHost) {
    $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { if (b.getAttribute('aria-checked') === 'true') return; host.mode = b.dataset.mode; hostTeams(); hostSend(); }));
    wireOptions(() => { host.cfg = tidyCfg(S.cfg); hostSend(); });
    $('#start').addEventListener('click', hostStart);
    wireRoomSwap();
  }
  if (focused) { const el = document.getElementById(focused); if (el) el.focus({ preventScroll: true }); }
}

// ---------- multiplayer: the host's side ----------
// The host's browser runs the game: it picks the rounds, collects the pins and tells everyone the result.
// tt: each team's total so far; ta: what each team got in the round just revealed;
// cut: who pinned first in the round in play, once that has cut everyone else's time (see hostPeers)
const host = { phase: 'lobby', mode: 'ffa', cfg: { ...DEFAULT_CFG }, qs: [], r: 0, ends: 0, cut: '', seq: 0, players: new Map(), timer: 0, tt: [0, 0], ta: null, starting: false };
function hostInit() {
  Object.assign(host, { phase: 'lobby', mode: S.mode === 'teams' ? 'teams' : 'ffa', cfg: tidyCfg(S.cfg), qs: [], r: 0, ends: 0, cut: '', seq: 0, players: new Map(), tt: [0, 0], ta: null, starting: false });
  clearTimeout(host.timer);
}
// A name as it goes into the host's list: nothing that is not a printed character, and at most 14 of them.
// (What a player sends is theirs to choose; the list has to stay a known size. See hostSend.)
function cleanName(s) {
  let out = '';
  for (const ch of String(s).normalize('NFC').trim()) {
    const c = ch.codePointAt(0);
    if (c < 32 || c === 127 || (c >= 0xD800 && c <= 0xDFFF)) continue;
    if (out.length + ch.length > 14) break;
    out += ch;
  }
  return out.trim();
}
function hostTeams() {
  // anyone without a team goes to the smaller one
  const size = [0, 1].map((k) => [...host.players.values()].filter((p) => p.team === k).length);
  for (const p of host.players.values()) {
    if (p.team !== 0 && p.team !== 1) { p.team = size[0] <= size[1] ? 0 : 1; size[p.team] += 1; }
  }
}
function hostPeers() {
  if (!S.room || !S.isHost) return;
  const seen = new Set();
  let first = '';                 // whose pin has just come in
  for (const peer of S.room.peers()) {
    const pr = peer.presence || {};
    if (typeof pr.id !== 'string' || !/^[a-z0-9]{1,16}$/i.test(pr.id) || typeof pr.n !== 'string') continue;
    const name = cleanName(pr.n);
    if (!name) continue;
    const id = pr.id;
    seen.add(id);
    let p = host.players.get(id);
    if (!p) { p = { name: '', team: null, total: 0, g: null, s: 0, in: false, on: true, tw: null }; host.players.set(id, p); }
    p.name = name;
    p.on = true;
    if ((pr.tw === 0 || pr.tw === 1) && pr.tw !== p.tw) { p.tw = pr.tw; if (host.phase === 'lobby') p.team = pr.tw; }
    // a pin for the round in play (null is an answer too: the player ran out of time)
    if (host.phase === 'ask' && !p.in && pr.a && pr.a.r === host.r && (pr.a.g === null || isPin(pr.a.g))) {
      p.g = pr.a.g ? [round4(pr.a.g[0]), round4(pr.a.g[1])] : null;
      p.in = true;
      if (!first) first = id;
    }
  }
  for (const [id, p] of host.players) {
    if (!seen.has(id)) { p.on = false; if (host.phase === 'lobby') host.players.delete(id); }
  }
  // In a timed round the first pin to come in leaves everyone else 15 seconds. If less than that was left anyway,
  // nothing changes and the time runs out as it would have.
  if (first && !host.cut && host.ends && host.ends - Date.now() > CUT_MS && [...host.players.values()].some((p) => p.on && !p.in)) {
    host.cut = first;
    host.ends = Date.now() + CUT_MS;
    clearTimeout(host.timer);
    host.timer = setTimeout(hostReveal, CUT_MS + 1800);
  }
  hostTeams();
  hostSend();
  hostCollect();
}
function hostCollect() {
  if (host.phase !== 'ask') return;
  const waiting = [...host.players.values()].filter((p) => p.on && !p.in);
  if (waiting.length === 0) { clearTimeout(host.timer); host.timer = setTimeout(hostReveal, 500); }
}
// Everything the room needs to know goes out as one message, and the server passes on nothing over 4,096 bytes.
// The room holds 30 people at most. A player's row is at most 100 bytes: an id of up to 16 letters and digits in
// quotes (18), a name of up to 14 characters at up to 3 bytes each in quotes (44), the team (1), a total of up to
// 60,000 (5), a pin such as [31.7767,35.2342] (17), a score (4), two flags (2), seven commas and two brackets (9).
// Thirty rows and the commas between them are 3,029 bytes; the rest of the message is under 300 (it ends with who
// pinned first: one more id). About 3,330 in all.
let sendTimer = 0;
function hostSend() {
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    if (!S.room || !S.isHost) return;
    host.seq += 1;
    const showing = host.phase === 'show' || host.phase === 'end';
    S.room.emit('st', {
      seq: host.seq, ph: host.phase, mode: host.mode, cfg: host.cfg, r: host.r, n: host.qs.length || host.cfg.n,
      q: host.qs.length ? host.qs[Math.min(host.r, host.qs.length - 1)] : null,
      nq: host.r + 1 < host.qs.length ? host.qs[host.r + 1] : null,
      left: host.phase === 'ask' && host.ends ? Math.max(1, host.ends - Date.now()) : 0, h: me.id,
      pl: [...host.players].map(([id, p]) => [id, p.name, p.team ?? 0, p.total, showing ? p.g : null, showing ? p.s : 0, p.in ? 1 : 0, p.on ? 1 : 0]),
      tt: host.tt, ta: host.ta, cut: host.phase === 'ask' ? host.cut : '',
    });
  }, 60);
}
async function hostStart() {
  if (host.starting || host.phase !== 'lobby') return;
  host.starting = true;
  const btn = $('#start');
  if (btn) btn.disabled = true;
  const qs = chooseRounds(host.cfg);
  const ok = await loadVerses(qs.map((q) => q[1]));   // the host needs the words too
  host.starting = false;
  if (!S.room || !S.isHost || host.phase !== 'lobby') return;
  if (!ok) { toast(t('e_verses')); sound.play('wrong'); renderLobby(); return; }
  host.qs = qs;
  host.r = 0;
  host.tt = [0, 0];
  for (const p of host.players.values()) { p.total = 0; }
  hostAsk();
}
function hostAsk() {
  host.phase = 'ask';
  host.ta = null;
  host.cut = '';
  host.ends = deadline(host.cfg.t);
  for (const p of host.players.values()) { p.g = null; p.s = 0; p.in = false; }
  clearTimeout(host.timer);
  if (host.ends) host.timer = setTimeout(hostReveal, host.ends - Date.now() + 1800);   // a little grace for slow connections
  hostSend();
}
function hostReveal() {
  if (host.phase !== 'ask') return;
  clearTimeout(host.timer);
  const place = places.get(host.qs[host.r][0]);
  for (const p of host.players.values()) {
    p.s = p.g ? scoreFor(kmFrom(p.g, place)) : 0;
    p.total += p.s;
  }
  // a team scores what its closest pin scored; nobody else on the team adds to it
  host.ta = host.mode === 'teams' ? [0, 1].map((k) => Math.max(0, ...[...host.players.values()].filter((p) => p.team === k).map((p) => p.s))) : null;
  if (host.ta) host.tt = host.tt.map((v, k) => v + host.ta[k]);
  host.phase = 'show';
  hostSend();
}
function hostNext() {
  if (!S.isHost || host.phase !== 'show') return;
  if (host.r + 1 >= host.qs.length) { host.phase = 'end'; hostSend(); return; }
  host.r += 1;
  hostAsk();
}
function hostToLobby() {
  if (!S.isHost) return;
  host.phase = 'lobby';
  host.qs = [];
  host.r = 0;
  host.ta = null;
  host.tt = [0, 0];
  for (const [id, p] of host.players) { p.total = 0; p.g = null; p.s = 0; p.in = false; if (!p.on) host.players.delete(id); }
  hostSend();
}

// ---------- keys ----------
// Enter confirms the pin, then goes on to the next round; Esc goes back; the arrows move through a row of
// choices; + and - zoom the map.
window.addEventListener('keydown', (e) => {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
  const el = e.target instanceof Element ? e.target : null;
  const typing_ = !!el && !!el.closest('input, textarea');
  if (e.key === 'Escape') {
    const back = S.view === 'play' ? $('#quit') : $('#back');
    if (back) { e.preventDefault(); sound.play('back'); back.click(); }
    return;
  }
  if (e.key === 'Enter' && !e.repeat) {
    if (el && el.closest('button, a, [role="button"], input:not([type="range"])')) return;      // the key belongs to whatever has the focus
    // The key is used up here. (Confirming a pin puts the focus on "Next"; without this the same press would go
    // on to press that too.)
    e.preventDefault();
    if (S.view === 'play' && S.play && S.play.phase === 'ask') { if (map.getPin()) sound.play('select'); lockIn(false); }
    else if (S.view === 'play' && S.play && S.play.phase === 'show') { const next = $('#next'); if (next) { sound.play('select'); next.click(); } }
    else if (S.view === 'setup') { sound.play('select'); startSolo(); }
    else if (S.view === 'final') { const again = $('#again'); if (again) { sound.play('select'); again.click(); } }
    return;
  }
  if (S.view === 'play' && !typing_ && (e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_')) { map.zoom(e.key === '+' || e.key === '=' ? 1 : -1); return; }
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (!step || !el) return;
  // a row of choices: the arrows move the choice; the two ways to play: the arrows move the focus
  const group = el.closest('.choice, .modes');
  if (!group) return;
  const keys = $$('button:not(:disabled)', group);
  const at = keys.indexOf(el.closest('button'));
  if (at < 0 || keys.length < 2) return;
  e.preventDefault();
  const to = keys[(at + step + keys.length) % keys.length];
  sound.play('move');
  to.focus();
  if (group.matches('.choice')) to.click();
});

// ---------- start ----------
// Arriving with a room from another game (the host took everyone here): the host opens the room it was handed the
// key to and is in its lobby at once; everyone else walks straight in. Only someone who has never given a name
// sees the usual screen first, with the number filled in.
async function arrive({ code, key }) {
  S.mode = 'ffa';
  const name = cleanName(playerName.get() || me.name);
  heldKey = key ? { code, key } : null;
  if (!name) { renderEntry(code); return; }
  me.name = name;
  store.set('clack-atlas-me', me);
  playerName.set(name);
  renderDoor(code, t('connecting'));
  const err = key ? await hostRoom(code, key) : await joinRoom(code);
  if (err) { S.error = t(err); renderEntry(code); }
}
const arrived = arrival('atlas');
const hashRoom = (location.hash.match(/^#room-(\d{4})$/) || [])[1];
if (arrived) arrive(arrived);
else if (hashRoom) { S.mode = 'ffa'; renderEntry(hashRoom); } else renderMenu();
// a room link opened while the page is already showing: go to the join screen with the number filled in
window.addEventListener('hashchange', () => {
  const code = (location.hash.match(/^#room-(\d{4})$/) || [])[1];
  if (code && !S.room && (S.view === 'menu' || S.view === 'entry' || S.view === 'setup')) { S.mode = 'ffa'; renderEntry(code); }
});
