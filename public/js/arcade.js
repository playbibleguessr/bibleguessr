// What every page of the 8-bit look shares: pixel icons, player faces, dithered fills, typed-out text, toasts,
// and the top bar's controls.
// The styles that go with it are in /css/arcade.css.
import { sound, haptic } from './sound.js';
export { sound, haptic };

// ---------- language, name ----------
const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
// The language a visitor picked (EN / 中文 in the bar) is kept and always wins. Until they pick one, the page
// follows the language their browser is set to, which is the system's unless they changed it: Chinese of any
// kind (zh, zh-CN, zh_CN, zh-TW, zh-Hant-HK, yue for Cantonese ...) gives Chinese, anything else English. Only the first language on the
// browser's list counts: someone who reads English first and Chinese second gets English.
const systemLang = () => { try { return /^(zh|yue|cmn)(?![a-z])/i.test(String(navigator.language || '')) ? 'zh' : 'en'; } catch { return 'en'; } };
export const getLang = () => { const saved = read('clack-language'); return saved === 'zh' || saved === 'en' ? saved : systemLang(); };
export function setLang(l) {
  write('clack-language', l === 'zh' ? 'zh' : 'en');
  document.documentElement.lang = l === 'zh' ? 'zh-Hans' : 'en';
}
// The name a player typed in any game is offered in the others, and travels with a room that changes game.
export const playerName = {
  get: () => (read('clack-name') || '').slice(0, 14),
  set: (n) => write('clack-name', String(n || '').slice(0, 14)),
};

// ---------- pixel icons ----------
// Each is drawn on a 12 x 12 grid. icon('heart') gives an <svg> that takes the text colour; size it in CSS or
// pass a size that is a multiple of 12.
const ICONS = {
  heart: ['............', '..##...##...', '.####.####..', '###########.', '###########.', '###########.', '.#########..', '..#######...', '...#####....', '....###.....', '.....#......', '............'],
  sun: ['.....##.....', '.....##.....', '.#........#.', '..#.####.#..', '...######...', '##.######.##', '##.######.##', '...######...', '..#.####.#..', '.#........#.', '.....##.....', '.....##.....'],
  moon: ['....#####...', '..####......', '.####.......', '.###........', '###.........', '###.........', '###.........', '####......#.', '.####....##.', '.##########.', '..########..', '....####....'],
  sound: ['............', '.....#......', '....##...#..', '...###....#.', '######.#..#.', '######..#.#.', '######..#.#.', '######.#..#.', '...###....#.', '....##...#..', '.....#......', '............'],
  mute: ['............', '.....#......', '....##......', '...###.#..#.', '######..##..', '######..##..', '######.#..#.', '######......', '...###......', '....##......', '.....#......', '............'],
  back: ['............', '......##....', '.....##.....', '....##......', '...##.......', '..##........', '..##........', '...##.......', '....##......', '.....##.....', '......##....', '............'],
  play: ['............', '..##........', '..####......', '..######....', '..########..', '..##########', '..##########', '..########..', '..######....', '..####......', '..##........', '............'],
  crown: ['............', '............', '.#...##...#.', '.#...##...#.', '.##.####.##.', '.##########.', '.##########.', '.##########.', '.##########.', '............', '.##########.', '............'],
  check: ['............', '............', '..........##', '.........##.', '........##..', '.##....##...', '.###..##....', '..#####.....', '...###......', '....#.......', '............', '............'],
  plus: ['............', '.....##.....', '.....##.....', '.....##.....', '.....##.....', '.##########.', '.##########.', '.....##.....', '.....##.....', '.....##.....', '.....##.....', '............'],
  cross: ['............', '.##......##.', '.###....###.', '..###..###..', '...######...', '....####....', '....####....', '...######...', '..###..###..', '.###....###.', '.##......##.', '............'],
  user: ['............', '....####....', '...######...', '...######...', '...######...', '....####....', '............', '..########..', '.##########.', '.##########.', '.##########.', '............'],
  swap: ['............', '.......#....', '.......##...', '.#########..', '.......##...', '.......#....', '....#.......', '...##.......', '..#########.', '...##.......', '....#.......', '............'],
  copy: ['............', '....#######.', '....#.....#.', '.#######..#.', '.#.....#..#.', '.#.....#..#.', '.#.....#..#.', '.#.....####.', '.#.....#....', '.#######....', '............', '............'],
  star: ['.....##.....', '.....##.....', '....####....', '############', '.##########.', '..########..', '...######...', '..########..', '..###..###..', '.###....###.', '.#........#.', '............'],
  bolt: ['......###...', '.....###....', '....###.....', '...###......', '..########..', '.....###....', '....###.....', '...###......', '..###.......', '..##........', '..#.........', '............'],
  clock: ['............', '...######...', '..#......#..', '.#...##...#.', '.#...##...#.', '.#...##...#.', '.#...####.#.', '.#........#.', '.#........#.', '..#......#..', '...######...', '............'],
  grid: ['............', '.####..####.', '.####..####.', '.####..####.', '.####..####.', '............', '............', '.####..####.', '.####..####.', '.####..####.', '.####..####.', '............'],
  pin: ['...######...', '..########..', '..###..###..', '..###..###..', '..########..', '...######...', '...######...', '....####....', '....####....', '.....##.....', '.....##.....', '............'],
  skull: ['............', '..########..', '.##########.', '.##..##..##.', '.##..##..##.', '.##########.', '.####..####.', '..########..', '..#.#..#.#..', '..#.#..#.#..', '............', '............'],
  dots: ['............', '............', '............', '............', '............', '.##..##..##.', '.##..##..##.', '............', '............', '............', '............', '............'],
  // "what is this": a disc with an i cut out of it (the key that opens BibleGuessr's skill guide)
  info: ['....####....', '..########..', '.####..####.', '.####..####.', '############', '####...#####', '#####..#####', '#####..#####', '.####..####.', '.###....###.', '..########..', '....####....'],
  // a speech bubble with three dots in it: the key that opens a room's chat (BibleGuessr, chat.js)
  mail: ['............', '............', '############', '#.########.#', '##.######.##', '###.####.###', '####.##.####', '#####..#####', '############', '############', '............', '............'],
  chat: ['............', '.##########.', '############', '##..#..#..##', '##..#..#..##', '############', '############', '.##########.', '..####......', '..###.......', '..##........', '............'],
  smile: ['...######...', '..#......#..', '.#........#.', '#..##..##..#', '#..##..##..#', '#..........#', '#.#......#.#', '#..#....#..#', '.#..####..#.', '..#......#..', '...######...', '............'],
};
// rows of '#' and '.' -> the <rect>s that draw them, one per run
function rects(rows, fill = '') {
  let out = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '#') continue;
      let w = 1;
      while (row[x + w] === '#') w++;
      out += `<rect x="${x}" y="${y}" width="${w}" height="1"${fill}/>`;
      x += w;
    }
  });
  return out;
}
export function icon(name, size = 0, cls = '') {
  const rows = ICONS[name] || ICONS.dots;
  const dim = size ? ` width="${size}" height="${size}"` : '';
  return `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 12 12"${dim} fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects(rows)}</svg>`;
}
// A row of hearts: `have` full ones out of `max`.
export function hearts(have, max, popAt = -1) {
  let out = '';
  for (let k = 0; k < max; k++) out += icon('heart', 0, (k < have ? '' : 'lost') + (k === popAt ? ' pop' : ''));
  return `<span class="hearts" role="img" aria-label="${have}/${max}">${out}</span>`;
}

// ---------- faces ----------
// Every player gets an animal: eight pictures (img/avatar-1.png ... 8), one for each place in a room, each on
// the colour that place has everywhere else (--p-0 ... --p-7). `slot` is the order they joined in.
export const SLOT_COUNT = 8;
export const slotColor = (slot) => `var(--p-${((slot % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT})`;
//            red bear, blue panda, lime fox, gold dog, violet rabbit, orange penguin, teal frog, pink cat
const FACES = [8, 4, 3, 2, 5, 7, 6, 1];
export function avatar(id, slot = 0, cls = '') {
  const n = ((slot % SLOT_COUNT) + SLOT_COUNT) % SLOT_COUNT;
  return `<img class="face${cls ? ' ' + cls : ''}" src="/img/avatar-${FACES[n]}.png?v=2" alt="" draggable="false">`;
}

// ---------- places ----------
// On a final board the first three places are a crown and two medals (pictures in /img); the rest are numbers.
export function medal(place) {
  const src = place === 1 ? 'crown' : place === 2 ? 'medal-2' : place === 3 ? 'medal-3' : '';
  return src ? `<img class="medal" src="/img/${src}.png?v=3" alt="${place}" draggable="false">` : String(place);
}
// The Champion's Road badge beside a name (2026-12-19): lit for whoever has beaten all of the road, grey in my own
// profile until then, and its note says why (shown on hover or focus, skin.css .champ). Beside other players' names
// only the lit one is shown, and whether it is lit always comes from the server. Picture: img/champ-badge.png.
const CHAMP_TIP = { zh: ['冠军之路冠军', '通关冠军之路后解锁此徽章'], en: ["Champion's Road champion", "Complete Champion's Road to unlock this badge"] };
export function champBadge(on, cls = '') {
  const tip = (CHAMP_TIP[getLang()] || CHAMP_TIP.en)[on ? 0 : 1].replace(/"/g, '&quot;');
  return `<span class="champ${on ? ' on' : ''}${cls ? ' ' + cls : ''}" tabindex="0" role="img" aria-label="${tip}" data-tip="${tip}"><img src="/img/champ-badge.png?v=2" alt="" draggable="false"></span>`;
}
// the cup, for whoever won
export const trophy = (cls = '') => `<img class="trophy${cls ? ' ' + cls : ''}" src="/img/trophy.png?v=3" alt="" draggable="false">`;

// ---------- dithered fills ----------
// Fill `canvas` (w x h art pixels) with one colour giving way to another in an ordered dither: the 8-bit
// answer to a gradient. `dir`: 'down' (default), 'up', 'right', or 'radial'. `bands` limits how many steps.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const hexInt = (hex) => { const n = parseInt(hex.replace('#', ''), 16); return (255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16 & 255); };
export function dither(canvas, { from, to, w, h, dir = 'down', start = 0, end = 1 }) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  const px = new Uint32Array(img.data.buffer);
  const a = hexInt(from), b = hexInt(to);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let t = dir === 'right' ? x / w : dir === 'up' ? 1 - y / h : dir === 'radial' ? Math.hypot((x - w / 2) / w, (y - h / 2) / h) * 1.9 : y / h;
      t = (t - start) / (end - start);
      px[y * w + x] = t * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5 ? b : a;
    }
  }
  ctx.putImageData(img, 0, 0);
}
// Keep a dithered canvas behind everything in `el`, redrawn when the element changes size or `paint()` is
// called (after a theme or colour change). `colors()` returns { from, to } as #RRGGBB; `scale` is the size of
// one art pixel on screen.
export function ditherBehind(el, colors, { scale = 2, dir = 'down', start = 0, end = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.className = 'px dither-bg';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;';
  el.prepend(canvas);
  const paint = () => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dither(canvas, { ...colors(), w: Math.ceil(r.width / scale), h: Math.ceil(r.height / scale), dir, start, end });
  };
  new ResizeObserver(paint).observe(el);
  paint();
  return { paint, canvas };
}
// a CSS colour (a var(), a name) as #RRGGBB, for the canvas drawings
export function cssHex(value, el = document.documentElement) {
  const probe = document.createElement('i');
  probe.style.cssText = `position:absolute;visibility:hidden;color:${value}`;
  el.appendChild(probe);
  const m = getComputedStyle(probe).color.match(/[\d.]+/g) || [0, 0, 0];
  probe.remove();
  return '#' + m.slice(0, 3).map((v) => Math.round(Number(v)).toString(16).padStart(2, '0')).join('');
}
// (a game's screens are a .night box in either theme: the colours are read from inside it)
export const themeVar = (name) => cssHex(`var(${name})`, document.querySelector('.night') || document.documentElement);

// ---------- words that type themselves out ----------
// Types `text` into `el` a few letters at a time, the way a console game speaks. Returns { done, skip }:
// `done` resolves when it has all been said; skip() says the rest at once.
export function typeOut(el, text, { cps = 45, blip = true } = {}) {
  const chars = Array.from(String(text));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let i = 0, raf = 0, t0 = 0, finished;
  const done = new Promise((r) => { finished = r; });
  const end = () => { cancelAnimationFrame(raf); el.textContent = chars.join(''); el.classList.remove('caret'); finished(); };
  if (still || chars.length === 0) { end(); return { done, skip: end }; }
  el.textContent = '';
  el.classList.add('caret');
  const step = (now) => {
    if (!t0) t0 = now;
    const want = Math.min(chars.length, Math.floor((now - t0) / 1000 * cps) + 1);
    if (want > i) {
      i = want;
      el.textContent = chars.slice(0, i).join('');
      if (blip && chars[i - 1] && chars[i - 1].trim()) sound.play('type');
    }
    if (i >= chars.length) { end(); return; }
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return { done, skip: end };
}
// A number that counts to its new value in steps, with a tick.
export function countTo(el, to, { from = null, ms = 600, tick = true, fmt = (n) => String(n) } = {}) {
  const a = from === null ? Number(String(el.textContent).replace(/[^\d.-]/g, '')) || 0 : from;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || a === to) { el.textContent = fmt(to); return; }
  const steps = Math.min(12, Math.abs(to - a));
  let k = 0;
  const id = setInterval(() => {
    k++;
    el.textContent = fmt(Math.round(a + (to - a) * (k / steps)));
    if (tick) sound.play('tick');
    if (k >= steps) clearInterval(id);
  }, ms / steps);
}

// ---------- toasts ----------
export function toast(text, ms = 2200) {
  let host = document.querySelector('.toasts');
  if (!host) { host = document.createElement('div'); host.className = 'toasts'; host.setAttribute('role', 'status'); document.body.appendChild(host); }
  // over everything, an open <dialog> too (the shop, the profile): there it used to be said behind the dialog, unseen
  if (host.showPopover) { host.popover = 'manual'; if (host.matches(':popover-open')) host.hidePopover(); host.showPopover(); }
  // in a fight it stands just over the desk, not on it: the keys and the slider are in use while the clock runs
  // (in the shop, over the plank: it says what I wear and carries the key that takes it off)
  const desk = document.querySelector('.shop-plank') || document.querySelector('.bw-deck');
  const up = desk && desk.offsetParent ? innerHeight - desk.getBoundingClientRect().top + 8 : 0;
  host.style.bottom = up > 0 && up < innerHeight * 0.75 ? `${Math.round(up)}px` : '';
  const el = document.createElement('p');
  el.className = 'toast in';
  el.textContent = text;
  host.appendChild(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('in')));
  setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.remove(); if (!host.children.length && host.hidePopover && host.matches(':popover-open')) host.hidePopover(); }, 200); }, ms);
}

// ---------- the bar's two controls ----------
// Wires the EN | 中文 switch and the sound key of a page's bar (or the hub's header).
// `onLang(lang)` is called after the language changes. Returns paint(), to call when the page comes back.
export function barTools({ onLang = () => {}, snd = '#tb-sound' } = {}) {
  const sndBtn = document.querySelector(snd);
  const zh = () => getLang() === 'zh';
  const paint = () => {
    document.documentElement.lang = zh() ? 'zh-Hans' : 'en';
    document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lang === getLang())));
    if (sndBtn) { sndBtn.innerHTML = icon(sound.enabled ? 'sound' : 'mute', 24); sndBtn.setAttribute('aria-label', zh() ? (sound.enabled ? '关闭声音' : '开启声音') : (sound.enabled ? 'Turn sound off' : 'Turn sound on')); }
    if (slide) { const n = Math.round(sound.level * 100); slide.value = String(n); slide.style.setProperty('--fill-to', `${((n - 10) / 90) * 100}%`); slide.setAttribute('aria-label', zh() ? '音量' : 'Volume'); slide.setAttribute('aria-valuetext', `${n}%`); slide.parentElement.classList.toggle('off', !sound.enabled); }
  };
  // How loud: a small slider under the key, there while the mouse or the focus is on the two of them, or for a few
  // seconds after a tap. The key itself still turns the sound off and on.
  let slide = null, tapped = 0;
  if (sndBtn) {
    const box = document.createElement('span');
    box.className = 'snd';
    sndBtn.replaceWith(box);
    box.append(sndBtn);
    box.insertAdjacentHTML('beforeend', '<span class="snd-tray"><input class="range" type="range" min="10" max="100" step="10"></span>');
    slide = box.querySelector('input');
    const show = (ms) => { box.classList.add('tapped'); clearTimeout(tapped); tapped = setTimeout(() => box.classList.remove('tapped'), ms); };
    sndBtn.addEventListener('click', () => { if (!matchMedia('(hover: hover)').matches) show(3500); });
    slide.addEventListener('input', () => {
      sound.setLevel(Number(slide.value) / 100);
      if (!sound.enabled) sound.setEnabled(true);
      sound.unlock();
      paint();
      sound.play('tick', 1.5);
      if (!matchMedia('(hover: hover)').matches) show(3500);
    });
    // (Esc puts it away; the arrows on it are its own, not the game's)
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.contains(document.activeElement)) { e.stopPropagation(); document.activeElement.blur(); } });
  }
  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.lang === getLang()) return;
    setLang(b.dataset.lang);
    paint();
    onLang(getLang());
  }));
  if (sndBtn) sndBtn.addEventListener('click', () => {
    sound.setEnabled(!sound.enabled);
    sound.unlock();
    paint();
    if (sound.enabled) sound.play('select');
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) paint(); });
  paint();
  return paint;
}

// ---------- every press makes a sound ----------
// One listener for the whole page: every key gives its sound the moment it is pressed down (2026-12-18: sounds made
// by a click came only when the button was let go, and were heard late). A key that says data-blip="off" makes a
// sound of its own, and so do a few that are not keys to be clicked (a skill, the ringside bell). sound.js skips the
// same key sound when the key's own click asks for it a moment later, and learns which of its three a key makes.
const PRESSABLE = '.btn, .mode-card, .choice button, .seg button, .tb-btn, .icon-btn, .switch, .quiet, .back, .bar-home, button, [role="button"], [data-blip]';
const OWN_SOUND = '.skill, .hall-bell';
const keyKind = (el) => `${el.tagName}.${el.id ? '#' + el.id : ''}.${typeof el.className === 'string' ? el.className.replace(/\s+/g, '.') : ''}`;
document.addEventListener('pointerdown', (e) => {
  sound.unlock();
  sound.unpress();
  if (e.button > 0) return;
  const el = e.target.closest && e.target.closest(PRESSABLE);
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.dataset.blip === 'off' || el.matches(OWN_SOUND) || el.getAttribute('aria-current') === 'true') return;
  sound.press(keyKind(el), el.matches('.btn:not(.alt):not(.small), .mode-card, .hall-sign') ? 'select' : el.matches('.back, .quiet, .bar-home, .paper-x, .ch-close, [class*="back"]') ? 'back' : 'move');
  if (el.matches('.btn, .mode-card')) haptic('tap');
}, { passive: true });
// once the click has been answered (its handlers have run), a key sound asked for is made again
document.addEventListener('click', () => setTimeout(() => sound.unpress(), 0), true);
document.addEventListener('keydown', () => sound.unlock());
