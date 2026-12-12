// The menu: a game console. Its screen shows a picture of the game under the cursor and types out what it
// is; the cartridge of that game sits in the slot on top. The cross and the keys on the console work, the
// cartridges beside it work, and so do the arrow keys and Enter. Until someone touches the page it shows each
// game in turn, like a console left on in a shop.
import { barTools, sound, haptic, typeOut, ditherBehind, themeVar, getLang } from './arcade.js';
import { lifeBehind } from './life.js';

const LINES = {
  bible: ['One verse. Which book is it from?', '给你一节经文，猜它出自哪卷书。'],
  stakes: ['Bet your blocks, then answer. Miss and they fall.', '先押积木再答题，答错就塌。'],
  outlier: ['Rare answers grow your fish. Last one swimming wins.', '答案越冷门，小鱼长得越快。活到最后的赢。'],
  atlas: ['A place from the Bible. Find it on the map.', '圣经里的一个地方，在地图上把它找出来。'],
  soon: ['A new game is on the way.', '新游戏还在做。'],
};
const NAMES = { bible: 'Bible Guessr', stakes: 'Stakes', outlier: 'Deep Cut', atlas: 'Atlas', soon: '??????' };
const ORDER = ['bible', 'stakes', 'outlier', 'atlas', 'soon'];

const root = document.documentElement;
const box = document.getElementById('console');
const stage = document.getElementById('start');          // the screen: it is the link that starts the game
const canvas = document.getElementById('diorama');
const sayName = document.getElementById('say-name');
const sayLine = document.getElementById('say-line');
const start = stage;
const cartIn = document.getElementById('cart-in');
const hero = document.getElementById('hero');
const slots = [...document.querySelectorAll('.slot')];
const worlds = [...document.querySelectorAll('.world .w')];       // the scene of each game, filling the page
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;

// ---------- what the screen shows ----------
// Each game shows the pictures drawn for it (files in /img), in front of a few stars that twinkle.
const HEROES = {
  bible: '<img class="hero-book" src="/img/book-closed.png?v=1" alt="">',
  stakes: '<img class="hero-blocks" src="/img/hero-stakes.png?v=1" alt="">',
  outlier: '<img class="hero-shark" src="/img/fish-5.png?v=1" alt=""><img class="hero-fish" src="/img/fish-1.png?v=1" alt="">',
  atlas: '<img class="hero-map" src="/img/hero-atlas.png?v=1" alt="">',
  soon: '<img class="hero-gift" src="/img/hero-soon.png?v=1" alt="">',
};

let scale = 2, artW = 0, artH = 0;
function fit() {
  const room = stage.getBoundingClientRect();
  const say = stage.querySelector('.say').getBoundingClientRect();
  const w = room.width, h = Math.max(60, room.height - say.height - 20);
  // one art pixel is a whole number of screen pixels: on a sharp screen that allows halves and thirds
  const dpr = Math.max(1, Math.min(3, Math.round(window.devicePixelRatio || 1)));
  scale = Math.max(1, Math.min(4, Math.floor(Math.min(w / 92, h / 72) * dpr) / dpr));
  artW = Math.floor(w / scale);
  artH = Math.floor(h / scale);
  canvas.style.width = artW * scale + 'px';
  canvas.style.height = artH * scale + 'px';
}

// a few stars that twinkle behind the model
const STARS = [[0.1, 0.2], [0.86, 0.34], [0.22, 0.7], [0.9, 0.72], [0.7, 0.5], [0.06, 0.48], [0.4, 0.1], [0.6, 0.9]];
let frame = 0;
function draw() {
  if (!artW) return;
  canvas.width = artW;        // setting the size clears it
  canvas.height = artH;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = root.dataset.theme === 'dark' ? '#F1F2FF' : '#FBFBFF';
  STARS.forEach(([sx, sy], k) => {
    const phase = (Math.floor(frame / 4) + k * 3) % 8;
    if (phase > 2 && !still) return;
    const x = Math.round(sx * artW), y = Math.round(sy * artH);
    ctx.fillRect(x, y, 1, 1);
    if (phase === 1 || still) { ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); }
  });
}

// ---------- choosing ----------
let current = 'bible';
let typing = null;
function say() {
  if (typing) typing.skip();
  sayName.textContent = NAMES[current];
  typing = typeOut(sayLine, LINES[current][getLang() === 'zh' ? 1 : 0], { cps: 60 });
}
function choose(id, { quiet = false, focus = false } = {}) {
  const slot = slots.find((s) => s.dataset.game === id);
  if (!slot) return;
  if (focus) slot.focus({ preventScroll: true });
  if (id === current && slot.classList.contains('on')) return;
  const first = !slots.some((s) => s.classList.contains('on'));
  current = id;
  slots.forEach((s) => s.classList.toggle('on', s === slot));
  worlds.forEach((w) => w.classList.toggle('on', w.dataset.w === id));
  root.dataset.game = id;
  if (id === 'soon') { start.setAttribute('aria-disabled', 'true'); start.removeAttribute('href'); }
  else { start.removeAttribute('aria-disabled'); start.href = slot.getAttribute('href'); }
  // the other cartridge goes into the slot
  cartIn.src = `/img/cart-${id}.png?v=1`;
  if (!still && !first) { cartIn.classList.remove('drop'); void cartIn.offsetWidth; cartIn.classList.add('drop'); }
  hero.innerHTML = HEROES[id] || '';
  backdrop.paint();
  if (!still && !first) { canvas.classList.remove('swap'); void canvas.offsetWidth; canvas.classList.add('swap'); }
  draw();
  say();
  if (!quiet) sound.play('land');
}
const step = (by) => { const i = ORDER.indexOf(current); choose(ORDER[(i + by + ORDER.length) % ORDER.length]); };

// Starting: the cartridge is pushed home, the screen blinks, and then the game's page opens.
let leaving = false;
function nope() {
  sound.play('wrong');
  const slot = slots.find((s) => s.dataset.game === 'soon');
  if (slot) { slot.classList.remove('shake'); void slot.offsetWidth; slot.classList.add('shake'); }
}
function launch(href) {
  if (leaving) return;
  if (current === 'soon' || !href) { nope(); return; }
  leaving = true;
  sound.unlock(); sound.play('start'); haptic('tap');
  box.classList.add('go');
  setTimeout(() => { location.href = href; }, still ? 0 : 260);
}
const plain = (e) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button);   // not "open in a new tab"

// the screen's backdrop: one colour dithered into another
const backdrop = ditherBehind(stage, () => ({ from: themeVar('--game-2'), to: themeVar('--game') }), { scale: 2, start: 0.05, end: 1.15 });
// two games have no scene of their own yet: theirs is a sea and a night sky, dithered
// what moves in each world (life.js); only the world on show is drawn
const LIFE = { bible: 'study', stakes: 'dusk', outlier: 'sea', atlas: 'table', soon: 'night' };
worlds.forEach((w) => lifeBehind(w, LIFE[w.dataset.w], { on: () => w.classList.contains('on') }));
const page = { paint() {} };      // the other worlds are pictures (hub.css)

// leave it alone and it shows each game in turn
let attract = setInterval(() => {
  const order = ORDER.slice(0, 4);
  choose(order[(order.indexOf(current) + 1) % order.length], { quiet: true });
}, 4200);
const wake = () => { if (attract) { clearInterval(attract); attract = 0; } };

// The cartridges. With a mouse, pointing at one puts it in the console and a click starts it. With a finger
// the first touch puts it in (its name comes up on the screen) and the second starts it.
slots.forEach((slot) => {
  const id = slot.dataset.game;
  if (fine) slot.addEventListener('pointerenter', () => { wake(); choose(id); });
  slot.addEventListener('focus', () => { wake(); choose(id, { quiet: true }); });
  slot.addEventListener('click', (e) => {
    if (!plain(e)) return;
    e.preventDefault();
    wake();
    if (id === 'soon') { choose('soon'); nope(); return; }
    if (!fine && id !== current) { sound.unlock(); choose(id); return; }
    choose(id, { quiet: true });
    launch(slot.getAttribute('href'));
  });
});
start.addEventListener('click', (e) => { if (!plain(e)) return; e.preventDefault(); wake(); launch(start.getAttribute('href')); });

// the console's own keys
const flash = (el) => { if (!el) return; el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 110); };
box.querySelectorAll('.pad').forEach((b) => b.addEventListener('click', () => { wake(); step(Number(b.dataset.pad)); }));
document.getElementById('key-a').addEventListener('click', () => { wake(); launch(start.getAttribute('href')); });
document.getElementById('pill-r').addEventListener('click', () => { wake(); launch(start.getAttribute('href')); });
document.getElementById('pill-l').addEventListener('click', () => { wake(); step(1); });
// B: any other game, picked for you
document.getElementById('key-b').addEventListener('click', () => {
  wake();
  const others = ORDER.slice(0, 4).filter((g) => g !== current);
  choose(others[Math.floor(Math.random() * others.length)]);
});

document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  const dir = k === 'ArrowDown' || k === 's' || k === 'S' ? 'down' : k === 'ArrowUp' || k === 'w' || k === 'W' ? 'up'
    : k === 'ArrowRight' || k === 'd' || k === 'D' ? 'right' : k === 'ArrowLeft' || k === 'a' || k === 'A' ? 'left' : '';
  if (dir) {
    e.preventDefault();
    wake();
    flash(box.querySelector(`.pad[data-dir="${dir}"]`));
    const i = ORDER.indexOf(current);
    const by = dir === 'down' || dir === 'right' ? 1 : -1;
    choose(ORDER[(i + by + ORDER.length) % ORDER.length], { focus: true });
  } else if ((k === 'Enter' || k === ' ') && (document.activeElement === document.body || document.activeElement === start)) {
    e.preventDefault();
    wake();
    flash(document.getElementById('key-a'));
    launch(start.getAttribute('href'));
  }
});

barTools({ onLang: say });
window.addEventListener('clack-theme', () => { backdrop.paint(); page.paint(); draw(); });
new ResizeObserver(() => { fit(); draw(); }).observe(stage);
// coming back with the Back button: the page is as it was left, with the console switched back on
window.addEventListener('pageshow', (e) => { leaving = false; box.classList.remove('go'); if (e.persisted) { backdrop.paint(); page.paint(); say(); } });

fit();
choose('bible', { quiet: true });
if (!still) setInterval(() => { frame++; draw(); }, 110);
