// Atlas's own art: the pins, the flag on the answer, and a few icons the shared set does not have.
// The player's pin and the flag are pictures (in /img); map.css gives them a white rim so they read on any part
// of a busy map, and tints the one pin picture to each player's colour. The rest is drawn the way /js/arcade.js
// draws its icons: rows of characters, one <rect> for each run of the same character, in an <svg> with hard edges.

import { BOAT, BOAT_FILLS } from '/js/life.js';

// rows -> the <rect>s. `fills` says what colour each character is; '.' is nothing.
function rects(rows, fills) {
  let out = '';
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const ch = row[x];
      let w = 1;
      while (row[x + w] === ch) w++;
      if (fills[ch]) out += `<rect x="${x}" y="${y}" width="${w}" height="1" fill="${fills[ch]}"/>`;
      x += w;
    }
  });
  return out;
}
// Give a drawing a rim one pixel wide (the character '~'), so it reads on any part of a busy map.
function rimmed(rows) {
  const w = rows[0].length + 2;
  const g = ['.'.repeat(w), ...rows.map((r) => `.${r}.`), '.'.repeat(w)].map((r) => r.split(''));
  const solid = (x, y) => !!g[y] && !!g[y][x] && g[y][x] !== '.' && g[y][x] !== '~';
  for (let y = 0; y < g.length; y++) {
    for (let x = 0; x < w; x++) {
      if (g[y][x] !== '.') continue;
      if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) g[y][x] = '~';
    }
  }
  return g.map((r) => r.join(''));
}
// A drawing as an <svg>. Its size on screen is set in CSS: --w and --h are its size in art pixels.
export function sprite(rows, fills, { cls = '', rim = false, inner = '' } = {}) {
  const art = rim ? rimmed(rows) : rows;
  const w = art[0].length;
  const h = art.length;
  return `<svg class="spr${cls ? ' ' + cls : ''}" viewBox="0 0 ${w} ${h}" style="--w:${w};--h:${h}" shape-rendering="crispEdges" aria-hidden="true">${rects(art, fills)}${inner}</svg>`;
}

const INK = '#17172B';
const WHITE = '#FBFBFF';
// k: the outline   c: the player's colour   s: the same in shade   h: a glint   e: the eye   ~: the rim
const PIN_FILLS = { k: INK, c: 'var(--c, #FF4D5E)', s: 'var(--c-lo, #B8203A)', h: WHITE, e: WHITE, '~': WHITE };

// The player's pin: a picture, shown 11 x 15 art pixels big, standing on its point (the middle of its bottom
// edge). `cls` may name a player's colour (p0 ... p7): map.css tints it; p1 is the blue picture.
export const pinArt = (cls = '') => `<img class="spr pin-art pin-pic${cls ? ' ' + cls : ''}" style="--w:11;--h:15" src="/img/pin-${/\bp1\b/.test(cls) ? 'blue' : 'red'}.png?v=1" alt="" draggable="false">`;

// Someone else's pin: their face in a frame, on a point. `face` is what avatar() in /js/arcade.js returns.
const FACE_PIN = [
  'kkkkkkkkk',
  'kccccccck',
  'kccccccck',
  'kccccccck',
  'kccccccck',
  'kccccccck',
  'kccccccck',
  'kccccccck',
  'kkkkkkkkk',
  '..kccsk..',
  '...ksk...',
  '....k....',
];
export function facePinArt(face) {
  // the face (an <img> from avatar()) goes inside the frame as an <image>: x and y count the rim
  const src = (/src="([^"]+)"/.exec(String(face)) || [])[1];
  const inner = src ? `<image href="${src}" x="2" y="2" width="7" height="7" preserveAspectRatio="xMidYMid slice"/>` : '';
  return sprite(FACE_PIN, PIN_FILLS, { cls: 'pin-art face-pin', rim: true, inner });
}

// The answer: a flag on a pole, standing on the place (the foot of the pole, at the left of the picture).
export const flagArt = () => '<img class="spr flag-art flag-pic" style="--w:10.3;--h:15" src="/img/flag.png?v=1" alt="" draggable="false">';

// the shadow a pin throws on the map: every other pixel, the way an old console draws something see-through
const SHADOW = ['.k.k.k.', 'k.k.k.k', '.k.k.k.'];
// a boat for the seas of the map (scenery); the drawing is life.js's, with a rim so it reads on the water
export const boatArt = () => sprite(BOAT, { ...BOAT_FILLS, '~': '#FBFBFF' }, { cls: 'boat-art', rim: true });
export const shadowArt = () => sprite(SHADOW, { k: INK }, { cls: 'shadow-art' });

// ---------- icons, 12 x 12, like icon() in /js/arcade.js ----------
const ICONS = {
  plus: ['............', '............', '.....##.....', '.....##.....', '.....##.....', '..########..', '..########..', '.....##.....', '.....##.....', '.....##.....', '............', '............'],
  minus: ['............', '............', '............', '............', '............', '..########..', '..########..', '............', '............', '............', '............', '............'],
  info: ['............', '.....##.....', '.....##.....', '............', '....###.....', '.....##.....', '.....##.....', '.....##.....', '.....##.....', '....####....', '............', '............'],
  flag: ['............', '..##........', '..########..', '..########..', '..#######...', '..########..', '..########..', '..##........', '..##........', '..##........', '.####.......', '............'],
  // an arrow to the right, for "next"
  next: ['............', '.....##.....', '......##....', '.......##...', '.#########..', '.##########.', '.#########..', '.......##...', '......##....', '.....##.....', '............', '............'],
  wait: ['............', '.##########.', '..#......#..', '..########..', '...######...', '....####....', '....#..#....', '...#.##.#...', '..#.####.#..', '..########..', '.##########.', '............'],
};
export function pix(name, size = 0, cls = '') {
  const rows = ICONS[name] || ICONS.plus;
  const dim = size ? ` width="${size}" height="${size}"` : '';
  return `<svg class="ico${cls ? ' ' + cls : ''}" viewBox="0 0 12 12"${dim} fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${rects(rows, { '#': 'currentColor' })}</svg>`;
}
