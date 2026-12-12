// Deep Cut's pictures: the five creatures, the arena they fight in, the bubble they shoot, the mark on one that
// has been knocked out, the speech bubble over the one answering, the splash of a hit and the sparkle of a
// creature changing form. Everything the game draws comes through this file.
//
// The pictures are files in /img (cut from the sheets in assets-in/). To change one, give another path in ART.
//   creatures   five images, one per level (Minnow, Puffer, Octopus, Dolphin, Shark), facing RIGHT on a
//               transparent background. Any size: each is shown whole in a square box (outlier.css makes the
//               small ones smaller in it, so a creature visibly grows), and mirrored with CSS to face left.
//   arena       the underwater background of the stage: { wide, tall }. It covers the stage, cropped at the
//               edges, pinned to the bottom; a narrow screen gets the tall one.
//   bubble      what a creature shoots, on a transparent background.
//   ko          the mark over a creature that is out of the game (stars going round), on a transparent background.
//   talk        the speech bubble: { body, tail }. The body is stretched to its words as nine pieces (its corners
//               are 36, 32, 40 and 44 pixels of a 184 x 132 picture: see .talk in outlier.css); the tail is put
//               on its lower edge, under the creature speaking.
//   splash      what bursts on a creature that is hit.
//   spark       what flashes on a creature that changes form.
// An entry left as null is drawn in code (bubble and ko from a small pixel map: see MAPS; the speech bubble as a
// plain box; no splash, no sparkle), so the game is whole without any image file. Add ?v=2 to a path when its file changes: browsers keep pictures for a day.
export const ART = {
  creatures: ['/img/fish-1.png?v=1', '/img/fish-2.png?v=1', '/img/fish-3.png?v=1', '/img/fish-4.png?v=1', '/img/fish-5.png?v=1'],
  arena: { wide: '/img/arena-wide.webp?v=1', tall: '/img/arena-tall.webp?v=1' },
  bubble: null,
  ko: '/img/fx-ko.png?v=1',
  talk: { body: '/img/fx-talk.png?v=1', tail: '/img/fx-talk-tail.png?v=1' },
  splash: '/img/fx-splash.png?v=1',
  spark: '/img/fx-spark.png?v=1',
};

// ---------- the stand-ins ----------
// Each is a few rows of letters, one letter a pixel: '.' is nothing, '#' the outline, the others a colour of the
// map's own palette. A creature is centred in a box of BOX x BOX pixels.
export const BOX = 24;
const INK = '#17172B';
export const MAPS = {
  creatures: [
    { // 1 Minnow
      pal: { a: '#6FE0D0', b: '#35A99C', c: '#EFFFFA', d: '#FF9A3D', w: '#FFFFFF' },
      rows: [
        '.....######..',
        '#...#aaaaaa#.',
        '##.#aaaaawwa#',
        '#d##aaaaaw#a#',
        '#dd#baaaaaaa#',
        '#d##bcccccca#',
        '##.#ccccccc#.',
        '#...#######..',
      ],
    },
    { // 2 Puffer
      pal: { a: '#FFD75E', b: '#D9962B', c: '#FFF7DB', d: '#FF8A3D', p: '#FF7A9A', w: '#FFFFFF' },
      rows: [
        '.......b....b....',
        '....b...####...b.',
        '.....b##aaaa##b..',
        '.....#aaaaaaaa#..',
        '.....#aaaaawww#..',
        '##..#aaaaaaw##a#.',
        '#d###aaaaaaw##a#.',
        '#d###aaddaaaaaap#',
        '##..#badcccccccp#',
        '.....#bccccccc#..',
        '.....#cccccccc#..',
        '.....b##cccc##b..',
        '....b...####...b.',
        '.......b....b....',
      ],
    },
    { // 3 Octopus
      pal: { a: '#FF7F6E', b: '#D14F55', c: '#FFC9BD', p: '#7A1F3D', w: '#FFFFFF' },
      rows: [
        '......######......',
        '....##aaaaaa##....',
        '...#aaaaaaaaaa#...',
        '..#aacaaaaaaaaa#..',
        '..#acaaaaaaaaaa#..',
        '..#aaaaaawwaaww#..',
        '..#aaaaaaw#aaw##..',
        '..#baaaaaaaaaaa#..',
        '..#bbaaaaaappaa#..',
        '.##baaaaaaaaaab##.',
        '.#aa#aa#aa#aa#aa#.',
        '#aa##ac#ac#ac##aa#',
        '#ac##ac#ac#ac##ca#',
        '.##..##.##.##..##.',
      ],
    },
    { // 4 Dolphin
      pal: { a: '#7DB4FF', b: '#3F74D6', c: '#EEF6FF', w: '#FFFFFF' },
      rows: [
        '........###...........',
        '........#bb#..........',
        '.....####bbb#####.....',
        '#..##bbbbbbbbbbbbb##..',
        '##.#bbbbbbbbbbbbbbbb#.',
        '#b##baaaaaaaaaaaw#aa#.',
        '#bb#aaaaaaaaaaaaaaaaa#',
        '#b##aaaacccccccccc####',
        '##..##cccccccccc##....',
        '#.....####aaa###......',
        '.........#aa#.........',
        '.........###..........',
      ],
    },
    { // 5 Shark
      pal: { a: '#8794B5', b: '#55628A', c: '#F4F6FF', w: '#FFFFFF' },
      rows: [
        '..........##............',
        '#.........#b#...........',
        '##........#bb#..........',
        '#b#....####bbb######....',
        '#bb#.##bbbbbbbbbbbbbb##.',
        '.#bb##bbbbbbbbbbbbbbw#b#',
        '..#bbbbaaaaaaaaaaaaaaaa#',
        '.#bb##aaa#a#a#aaaaa#####',
        '#bb#.#cccccccccccccwww#.',
        '#b#...##ccccccccccc###..',
        '##......###aa#######....',
        '#.........#aa#..........',
        '..........###...........',
      ],
    },
  ],
  bubble: {
    pal: { c: '#BFF3FF', w: '#FFFFFF' },
    rows: [
      '..####..',
      '.#cccc#.',
      '#cwwccc#',
      '#cwcccc#',
      '#cccccc#',
      '#cccccc#',
      '.#cccc#.',
      '..####..',
    ],
  },
  ko: {
    pal: { r: '#FF4D5E' },
    rows: [
      '.#########.',
      '#rrrrrrrrr#',
      '#r#r#r###r#',
      '#r#r#r#r#r#',
      '#r##rr#r#r#',
      '#r#r#r#r#r#',
      '#r#r#r###r#',
      '#rrrrrrrrr#',
      '.#########.',
    ],
  },
};

// a map as a picture (a data: address), made once
const made = new Map();
function stamp(ctx, map, x0, y0) {
  map.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      ctx.fillStyle = ch === '#' ? INK : map.pal[ch] || INK;
      ctx.fillRect(x0 + x, y0 + y, 1, 1);
    }
  });
}
function standIn(key, map, box = 0) {
  if (made.has(key)) return made.get(key);
  const w = Math.max(...map.rows.map((r) => r.length)), h = map.rows.length;
  const canvas = document.createElement('canvas');
  canvas.width = box || w;
  canvas.height = box || h;
  stamp(canvas.getContext('2d'), map, box ? Math.floor((box - w) / 2) : 0, box ? Math.floor((box - h) / 2) : 0);
  const src = canvas.toDataURL('image/png');
  made.set(key, src);
  return src;
}

// ---------- what the game asks for ----------
export const LEVELS = MAPS.creatures.length;
const lv = (level) => Math.min(LEVELS, Math.max(1, Math.round(Number(level)) || 1));
// where the picture of a creature of this level (1 to 5) is
export const spriteSrc = (level) => ART.creatures[lv(level) - 1] || standIn(`c${lv(level)}`, MAPS.creatures[lv(level) - 1], BOX);
export const bubbleSrc = () => ART.bubble || standIn('bubble', MAPS.bubble);
export const koSrc = () => ART.ko || standIn('ko', MAPS.ko);
// the stylesheet draws the mark, the speech bubble, the splash and the sparkle: it is told here which of them are
// pictures (data-fx on the page) and where they are (--art-…)
{
  const page = document.documentElement, on = [];
  const give = (name, src) => { if (src) page.style.setProperty(`--art-${name}`, `url("${src}")`); return !!src; };
  if (ART.ko) on.push('ko');
  if (ART.talk && give('talk', ART.talk.body) && give('talk-tail', ART.talk.tail)) on.push('talk');
  if (give('splash', ART.splash)) on.push('splash');
  if (give('spark', ART.spark)) on.push('spark');
  page.dataset.fx = on.join(' ');
}
// a creature, as HTML: an <img> in a fixed box (the box's size is the stylesheet's business)
export const spriteHTML = (level, cls = '') => `<img class="sprite px${cls ? ' ' + cls : ''}" data-lv="${lv(level)}" src="${spriteSrc(level)}" alt="" draggable="false">`;

// ---------- the arena ----------
// Puts the background behind everything in `el` (which must be positioned and clip what overflows): the picture
// in ART.arena, or a drawn sea: water that deepens downwards, a sandy floor, weed, a rock or two.
// Returns { paint } to call when the theme changes.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const SEA = {
  light: { top: '#9BE7F7', deep: '#4FB4EA', far: '#D6F8FF', sand: '#F3DDA4', sand2: '#D8B46C', weed: '#2FAE7A', weed2: '#1F8A62', rock: '#8D93B8', rock2: '#676D94' },
  dark: { top: '#1D2F7A', deep: '#0F1746', far: '#3A57B8', sand: '#3B4183', sand2: '#2A2F66', weed: '#1FA08A', weed2: '#147566', rock: '#4A5196', rock2: '#353B78' },
};
const WEEDS = [0.06, 0.19, 0.44, 0.63, 0.81, 0.93];
const ROCKS = [[0.12, 7, 3], [0.52, 9, 4], [0.87, 6, 3]];
const SPECKS = [[0.08, 0.22], [0.27, 0.12], [0.36, 0.55], [0.58, 0.2], [0.71, 0.42], [0.9, 0.16], [0.16, 0.6], [0.8, 0.66], [0.47, 0.34], [0.95, 0.5]];
function drawSea(canvas, w, h) {
  const C = SEA[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  const floor = Math.max(3, Math.min(7, Math.round(h * 0.09)));
  // the water: one blue giving way to a deeper one in an ordered dither
  ctx.fillStyle = C.top;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = C.deep;
  for (let y = 0; y < h; y++) {
    const t = (y / h - 0.1) / 0.9;
    for (let x = 0; x < w; x++) if (t * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5) ctx.fillRect(x, y, 1, 1);
  }
  // specks of light far off
  ctx.fillStyle = C.far;
  SPECKS.forEach(([fx, fy], k) => {
    const x = Math.round(fx * w), y = Math.round(fy * (h - floor - 4));
    ctx.fillRect(x, y, 1, 1);
    if (k % 3 === 0) ctx.fillRect(x + 1, y - 2, 1, 1);
    if (k % 4 === 1) { ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3); }
  });
  // weed, swaying one pixel either way as it climbs
  WEEDS.forEach((fx, k) => {
    const x = Math.round(fx * w), tall = Math.round((0.1 + (k % 3) * 0.045) * h) + 3;
    for (let i = 0; i < tall; i++) {
      const sway = [0, 1, 1, 0, -1, -1][(i + k) % 6];
      ctx.fillStyle = i % 4 < 2 ? C.weed : C.weed2;
      ctx.fillRect(x + sway, h - floor - i, 2, 1);
    }
  });
  // the floor, with a ragged edge
  ctx.fillStyle = C.sand;
  ctx.fillRect(0, h - floor, w, floor);
  for (let x = 0; x < w; x++) if ((x * 7 + (x >> 2)) % 5 < 2) ctx.fillRect(x, h - floor - 1, 1, 1);
  ctx.fillStyle = C.sand2;
  for (let x = 0; x < w; x++) {
    if ((x * 5 + 3) % 11 === 0) ctx.fillRect(x, h - floor + 1 + (x % 2), 2, 1);
    if (x % 2 === 0) ctx.fillRect(x, h - 1, 1, 1);
  }
  ROCKS.forEach(([fx, rw, rh]) => {
    const x = Math.round(fx * w), y = h - floor + 1;
    ctx.fillStyle = C.rock2;
    ctx.fillRect(x, y - rh, rw, rh);
    ctx.fillRect(x + 1, y - rh - 1, rw - 2, 1);
    ctx.fillStyle = C.rock;
    ctx.fillRect(x + 1, y - rh, rw - 3, 1);
    ctx.fillRect(x + 1, y - rh + 1, 2, 1);
  });
}
export function mountArena(el) {
  if (ART.arena) {
    el.classList.add('has-img');
    const a = typeof ART.arena === 'string' ? { wide: ART.arena } : ART.arena;
    let now = '';
    const pick = () => {
      const src = a.tall && (window.innerWidth < 600 || el.clientHeight > el.clientWidth) ? a.tall : a.wide || a.tall;
      if (src !== now) { now = src; el.style.backgroundImage = `url("${src}")`; }
    };
    new ResizeObserver(pick).observe(el);
    pick();
    return { paint() {} };
  }
  const canvas = document.createElement('canvas');
  canvas.className = 'px arena-bg';
  canvas.setAttribute('aria-hidden', 'true');
  el.prepend(canvas);
  const paint = () => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const s = Math.max(2, Math.round(parseFloat(getComputedStyle(el).getPropertyValue('--px')) || 4));
    const w = Math.ceil(r.width / s), h = Math.ceil(r.height / s);
    canvas.style.width = `${w * s}px`;
    canvas.style.height = `${h * s}px`;
    drawSea(canvas, w, h);
  };
  new ResizeObserver(paint).observe(el);
  paint();
  return { paint };
}
