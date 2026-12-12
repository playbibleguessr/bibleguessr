// What moves in a scene.
//
// Each page's backdrop is one still picture (2000 x 1116, laid to cover the window). lifeBehind() lays a clear canvas
// exactly over it and draws the few things that move there: bubbles and a far school of fish in the sea, dust in the
// window's light and the candle's flame in the study, windows going dark and lit, a crane's lamp and birds over the
// town, a flame on the lamp and a boat on the paper sea of the map table, stars over the night.
//
// Everything is drawn in squares the size of the picture's own pixels (or half of one), on whole screen pixels, so it
// reads as part of the picture. Things that belong to a spot in the picture (the candle, a crane) are given in the
// picture's own coordinates, 0..1 across and down, and stay on that spot however the window crops the picture.
// Nothing is drawn for a reader who asked for less motion.

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const IW = 2000, IH = 1116;       // every scene picture
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;

// ---------- drawings ----------
// rows of characters, one square for each character that has a colour
function stamp(g, rows, fills, x, y, unit, flip = false) {
  const w = rows[0].length;
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < w; c++) {
      const fill = fills[rows[r][c]];
      if (!fill) continue;
      g.fillStyle = fill;
      g.fillRect(Math.round(x) + (flip ? w - 1 - c : c) * unit, Math.round(y) + r * unit, unit, unit);
    }
  }
}
// a round patch of light in squares, its rim thinned to every other square
function glow(g, cx, cy, r, unit, fill, alpha) {
  if (r < unit || alpha <= 0) return;
  g.fillStyle = fill;
  const n = Math.ceil(r / unit);
  const x0 = Math.round(cx / unit), y0 = Math.round(cy / unit);
  for (let j = -n; j <= n; j++) {
    for (let i = -n; i <= n; i++) {
      const dist = Math.hypot(i, j) * unit;
      if (dist > r) continue;
      if (dist > r * 0.72 && (x0 + i + y0 + j) % 2) continue;
      g.globalAlpha = dist > r * 0.45 ? alpha * 0.6 : alpha;
      g.fillRect((x0 + i) * unit, (y0 + j) * unit, unit, unit);
    }
  }
  g.globalAlpha = 1;
}

// The boat: on the map table's paper sea here, and on Atlas's own map (atlas/map.js). It faces right.
export const BOAT = [
  '......k......',
  '......kk.....',
  '.....kkWk....',
  '....kWkWWk...',
  '...kWWkWWWk..',
  '..kWWWkWWWWk.',
  '..kkkkkkkkkk.',
  '......k......',
  'kkkkkkkkkkkkk',
  'kHhhhhhhhhhHk',
  '.kHHHHHHHHHk.',
  '..kkkkkkkkk..',
];
export const BOAT_FILLS = { k: '#2B1B14', W: '#FBFBFF', H: '#8A4F2A', h: '#C9853F' };

const FISH = [['k..kk.', 'kkkkkk', 'k..kk.'], ['...kk.', 'kkkkkk', '...kk.']];
const BIRD = [['k...k', '.kkk.'], ['.....', 'kkkkk'], ['.kkk.', 'k...k']];
// a flame that has to read on pale paper: red at its edge, then orange, yellow at its heart
const FLAME = [['.r.', 'ror', 'oyo', 'oyo', '.o.'], ['..r', '.or', 'oyo', 'oyo', '.o.'], ['r..', 'ro.', 'oyo', 'oyo', '.o.'], ['...', '.r.', 'ror', 'oyo', '.o.']];
const FLAME_FILLS = { r: '#E8501A', o: '#FF8A1F', y: '#FFD84A' };

// ---------- finding small bright things in a picture (lit windows, stars) ----------
// Looks through a band of the picture for patches of the wanted colour no bigger than `max` (at half size), and gives
// each one's box (0..1 of the picture) and the colour of the darkest thing beside it (the wall, the sky).
async function patches(src, { y0, y1, test, max = 14, skip = [] }) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = Math.round(img.naturalWidth / 2), h = Math.round(img.naturalHeight / 2);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const top = Math.floor(y0 * h), hh = Math.ceil(y1 * h) - top;
  const d = g.getImageData(0, top, w, hh).data;
  const want = (i) => test(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  const seen = new Uint8Array(w * hh);
  const out = [];
  const stack = [];
  for (let start = 0; start < w * hh; start++) {
    if (seen[start] || !want(start)) continue;
    let x0 = w, x1 = 0, ya = hh, yb = 0, n = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop();
      const x = i % w, y = (i - x) / w;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < ya) ya = y;
      if (y > yb) yb = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < hh - 1 ? i + w : -1]) {
        if (j >= 0 && !seen[j] && want(j)) { seen[j] = 1; stack.push(j); }
      }
    }
    const bw = x1 - x0 + 1, bh = yb - ya + 1;
    if (bw > max || bh > max || n < 2 || ya === 0) continue;       // too big (the sky, the sun), a speck, or cut by the band's edge
    const nx = (x0 + bw / 2) / w;
    if (skip.some(([a, b]) => nx >= a && nx <= b)) continue;
    // the darkest of what is just beside it
    let wall = null, dark = 1e9;
    const my = Math.round((ya + yb) / 2), mx = Math.round((x0 + x1) / 2);
    for (const [px, py] of [[x0 - 2, my], [x1 + 2, my], [mx, ya - 2], [mx, yb + 2]]) {
      if (px < 0 || px >= w || py < 0 || py >= hh) continue;
      const k = (py * w + px) * 4;
      const sum = d[k] + d[k + 1] + d[k + 2];
      if (sum < dark) { dark = sum; wall = `rgb(${d[k]}, ${d[k + 1]}, ${d[k + 2]})`; }
    }
    out.push({ x: x0 / w, y: (top + ya) / h, w: bw / w, h: bh / h, wall });
  }
  return out;
}

// ---------- the scenes ----------
// Each is given its layer `e` (the canvas' context g, the window's size W and H, the picture's place in it through
// X() and Y(), one picture pixel u and half of one d, all in screen pixels) and gives back what draws one frame.

// The sea: bubbles rise from the bed, the surface glints, specks sink, and now and then a far school swims by.
function sea(e) {
  const { g } = e;
  const vents = [0.05, 0.12, 0.2, 0.33, 0.5, 0.66, 0.8, 0.88, 0.95];
  const bubble = (b, anywhere) => {
    b.x = Math.random() < 0.7 ? pick(vents) + rand(-0.02, 0.02) : Math.random();
    b.y = anywhere ? rand(0.2, 0.95) : rand(0.8, 0.98);
    b.k = Math.random() < 0.5 ? 0 : Math.random() < 0.65 ? 1 : 2;
    b.v = rand(0.035, 0.065) * (1 + b.k * 0.3);
    b.ph = rand(0, 6.28);
    b.amp = rand(0.002, 0.007);
    return b;
  };
  const bubbles = Array.from({ length: 26 }, () => bubble({}, true));
  const glints = Array.from({ length: 10 }, () => ({ x: Math.random(), y: rand(0.01, 0.09), w: Math.round(rand(2, 5)), ph: rand(0, 6.28), sp: rand(0.5, 1.1) }));
  const specks = Array.from({ length: 18 }, () => ({ x: Math.random(), y: Math.random(), ph: rand(0, 6.28) }));
  const school = { on: false, next: rand(2, 5), x: 0, y: 0, dir: 1, fish: [] };
  return (dt, t) => {
    const { W, H, u, d } = e;
    // the surface
    g.fillStyle = '#D5FBFF';
    for (const s of glints) {
      s.x = (s.x + 0.004 * dt) % 1;
      const a = Math.max(0, Math.sin(t * s.sp + s.ph)) * 0.3;
      if (a < 0.03) continue;
      g.globalAlpha = a;
      g.fillRect(Math.round(s.x * W), Math.round(s.y * H), s.w * u, u);
    }
    // what sinks
    g.fillStyle = '#CDEBFF';
    g.globalAlpha = 0.28;
    for (const s of specks) {
      s.y += 0.012 * dt;
      if (s.y > 0.84) { s.y = 0.1; s.x = Math.random(); }
      g.fillRect(Math.round((s.x + Math.sin(t * 0.3 + s.ph) * 0.01) * W), Math.round(s.y * H), d, d);
    }
    g.globalAlpha = 1;
    // the school, far off
    if (!school.on && t > school.next) {
      school.on = true;
      school.dir = Math.random() < 0.5 ? 1 : -1;
      school.x = school.dir > 0 ? -0.14 : 1.14;
      school.y = rand(0.3, 0.6);
      school.fish = Array.from({ length: Math.round(rand(5, 9)) }, () => ({ dx: rand(0, 0.12), dy: rand(-0.035, 0.035), ph: rand(0, 6.28) }));
    }
    if (school.on) {
      school.x += school.dir * 0.04 * dt;
      g.globalAlpha = 0.5;
      for (const f of school.fish) {
        const fx = (school.x - school.dir * f.dx) * W;
        const fy = (school.y + f.dy + Math.sin(t * 1.3 + f.ph) * 0.004) * H;
        stamp(g, FISH[Math.floor(t * 4 + f.ph) % 2], { k: '#143A66' }, fx, fy, d, school.dir < 0);
      }
      g.globalAlpha = 1;
      if (school.x < -0.3 || school.x > 1.3) { school.on = false; school.next = t + rand(7, 16); }
    }
    // the bubbles
    const count = clamp(Math.round(W / 60), 8, bubbles.length);
    for (let i = 0; i < count; i++) {
      const b = bubbles[i];
      b.y -= b.v * dt;
      if (b.y < 0.1) bubble(b, false);
      const x = Math.round((b.x + Math.sin(t * 1.6 + b.ph) * b.amp) * W), y = Math.round(b.y * H);
      const fade = clamp((b.y - 0.12) / 0.2, 0, 1);
      if (b.k === 0) {
        g.globalAlpha = 0.7 * fade; g.fillStyle = '#C9EEFF'; g.fillRect(x, y, d, d);
      } else if (b.k === 1) {
        g.globalAlpha = 0.34 * fade; g.fillStyle = '#AADCFA'; g.fillRect(x, y, d * 2, d * 2);
        g.globalAlpha = 0.9 * fade; g.fillStyle = '#E9FBFF'; g.fillRect(x, y, d, d);
      } else {
        g.globalAlpha = 0.85 * fade; g.fillStyle = '#E9FBFF'; g.fillRect(x + u, y, u, u); g.fillRect(x, y + u, u, u);
        g.globalAlpha = 0.6 * fade; g.fillStyle = '#8CC8EC'; g.fillRect(x + u * 2, y + u, u, u); g.fillRect(x + u, y + u * 2, u, u);
      }
    }
    g.globalAlpha = 1;
  };
}

// The study: dust turns in the light of the window, and the candle's flame is alive.
function study(e) {
  const { g } = e;
  const BEAM = { top: 0.08, foot: 0.42, end: 0.6, l0: 0.44, r0: 0.565, l1: 0.362, r1: 0.638 };
  const motes = Array.from({ length: 34 }, () => ({ a: Math.random(), y: rand(BEAM.top, BEAM.end), ph: rand(0, 6.28), v: rand(0.004, 0.011), tw: rand(0.5, 1.5) }));
  const flame = { lean: 0, tall: 0, glow: 0.07, next: 0 };
  const CANDLE = { x: 0.7643, tip: 0.698, mid: 0.724 };
  return (dt, t) => {
    const { d, u } = e;
    // the dust
    g.fillStyle = '#DDD2FF';
    for (const m of motes) {
      m.y += m.v * dt;
      if (m.y > BEAM.end) { m.y = BEAM.top; m.a = Math.random(); }
      const k = (m.y - BEAM.top) / (BEAM.foot - BEAM.top);
      const nx = lerp(lerp(BEAM.l0, BEAM.l1, k), lerp(BEAM.r0, BEAM.r1, k), m.a) + Math.sin(t * 0.25 + m.ph) * 0.006;
      const fade = m.y < BEAM.foot ? 1 : 1 - (m.y - BEAM.foot) / (BEAM.end - BEAM.foot);
      g.globalAlpha = (0.2 + 0.5 * (0.5 + 0.5 * Math.sin(t * m.tw + m.ph))) * fade;
      g.fillRect(Math.round(e.X(nx)), Math.round(e.Y(m.y)), d, d);
    }
    g.globalAlpha = 1;
    // the candle
    if (t > flame.next) {
      flame.next = t + rand(0.08, 0.17);
      flame.lean = pick([-1, 0, 0, 0, 1]);
      flame.tall = pick([0, 0, 1, 1, 2]);
      flame.glow = rand(0.04, 0.1);
    }
    const cx = e.X(CANDLE.x), mid = e.Y(CANDLE.mid);
    glow(g, cx, mid, 0.04 * e.dw, u, '#FFB060', flame.glow);
    g.fillStyle = '#FFE39A';
    g.globalAlpha = 0.9;
    for (let i = 0; i < flame.tall; i++) g.fillRect(Math.round(cx - d / 2) + flame.lean * d * (i ? 1 : 0), Math.round(e.Y(CANDLE.tip)) - (i + 1) * d, d, d);
    g.globalAlpha = 1;
  };
}

// The town at dusk: lights go out and come on in the windows, the cranes' lamps blink, a welder works on the
// building going up, and birds cross the sky.
function dusk(e, def) {
  const { g } = e;
  let wins = [];
  const MASTS = [[0.4693, 0.5275], [0.6964, 0.4353], [0.93, 0.5096]];      // the top of each crane
  patches(def.src, {
    y0: 0.62, y1: 0.86, max: 12,
    test: (r, gr, b) => r > 205 && gr > 150 && b < 165 && r - b > 85,
    // not the cranes (the sky shows through their masts) nor their hooks
    skip: [[0.455, 0.483], [0.683, 0.71], [0.917, 0.944], [0.53, 0.546], [0.607, 0.622], [0.855, 0.869]],
  }).then((list) => { wins = list.map((w) => ({ ...w, lit: true, next: rand(2, 50) })); }).catch(() => {});
  const flock = { on: false, next: rand(3, 7), x: 0, y: 0, dir: 1, birds: [] };
  const weld = { until: 0, next: rand(2, 5), sparks: [] };
  const WELD = { x: 0.786, y: 0.676 };
  return (dt, t) => {
    const { W, H, u, d } = e;
    // the windows
    for (const w of wins) {
      if (t > w.next) { w.lit = !w.lit; w.next = t + (w.lit ? rand(14, 70) : rand(3, 12)); }
      if (w.lit || !w.wall) continue;
      g.fillStyle = w.wall;
      const x = Math.floor(e.X(w.x)) - 1, y = Math.floor(e.Y(w.y)) - 1;
      g.fillRect(x, y, Math.ceil(e.X(w.x + w.w)) + 1 - x, Math.ceil(e.Y(w.y + w.h)) + 1 - y);
    }
    // the cranes' lamps
    MASTS.forEach(([nx, ny], i) => {
      if ((t * 0.62 + i * 0.37) % 1 > 0.42) return;
      const x = Math.round(e.X(nx) - u / 2), y = Math.round(e.Y(ny) - u);
      g.fillStyle = '#FF3B30';
      g.globalAlpha = 0.4;
      g.fillRect(x - u, y, u * 3, u);
      g.fillRect(x, y - u, u, u * 3);
      g.globalAlpha = 1;
      g.fillRect(x, y, u, u);
    });
    // the welder
    if (t > weld.next) { weld.until = t + rand(0.5, 1.1); weld.next = weld.until + rand(4, 10); }
    const wx = e.X(WELD.x), wy = e.Y(WELD.y);
    if (t < weld.until) {
      if (Math.random() < 0.7) {
        glow(g, wx, wy, u * 3, d, '#BFEFFF', 0.22);
        g.fillStyle = '#F4FDFF';
        g.fillRect(Math.round(wx - d / 2), Math.round(wy - d / 2), d, d);
      }
      if (Math.random() < 0.5) weld.sparks.push({ x: wx, y: wy, vx: rand(-26, 26), vy: rand(-34, -6), life: rand(0.35, 0.7) });
    }
    g.fillStyle = '#FFD27A';
    weld.sparks = weld.sparks.filter((s) => {
      s.life -= dt;
      s.vy += 120 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (s.life <= 0) return false;
      g.globalAlpha = Math.min(1, s.life * 3);
      g.fillRect(Math.round(s.x), Math.round(s.y), d, d);
      return true;
    });
    g.globalAlpha = 1;
    // the birds
    if (!flock.on && t > flock.next) {
      flock.on = true;
      flock.dir = Math.random() < 0.5 ? 1 : -1;
      flock.x = flock.dir > 0 ? -0.1 : 1.1;
      flock.y = rand(0.16, 0.42);
      flock.rise = rand(-0.012, 0.004);
      flock.birds = Array.from({ length: Math.round(rand(3, 6)) }, (_, i) => ({ dx: i * rand(0.012, 0.02), dy: (i % 2 ? 1 : -1) * i * rand(0.006, 0.011), ph: rand(0, 3) }));
    }
    if (flock.on) {
      flock.x += flock.dir * 0.05 * dt;
      flock.y += flock.rise * dt;
      for (const b of flock.birds) {
        stamp(g, BIRD[Math.floor(t * 6 + b.ph) % 3], { k: '#2B2050' }, (flock.x - flock.dir * b.dx) * W, (flock.y + b.dy) * H, d);
      }
      if (flock.x < -0.25 || flock.x > 1.25) { flock.on = false; flock.next = t + rand(8, 18); }
    }
  };
}

// The map table: the lamp burns, the lens of the glass catches the light, dust hangs in the air, and a boat crosses
// the paper sea.
function table(e) {
  const { g } = e;
  const LAMP = { x: 0.7885, y: 0.116 };       // the lip of the lamp's spout
  const LENS = { x: 0.8843, y: 0.7965, r: 0.047 };
  const SEA = [[0.286, 0.563], [0.371, 0.615], [0.457, 0.627], [0.571, 0.647], [0.664, 0.634], [0.718, 0.602]];
  const legs = SEA.slice(1).map((p, i) => Math.hypot(p[0] - SEA[i][0], p[1] - SEA[i][1]));
  const whole = legs.reduce((a, b) => a + b, 0);
  const boat = { at: rand(0, whole), dir: 1 };
  const flame = { frame: 0, glow: 0.07, next: 0 };
  const glint = { at: -1, next: rand(2, 4) };
  const motes = Array.from({ length: 22 }, () => ({ x: Math.random(), y: Math.random(), ph: rand(0, 6.28), tw: rand(0.4, 1.2) }));
  return (dt, t) => {
    const { W, H, u, d } = e;
    // the boat
    boat.at += boat.dir * 0.011 * dt;
    if (boat.at > whole) { boat.at = whole; boat.dir = -1; }
    if (boat.at < 0) { boat.at = 0; boat.dir = 1; }
    let rest = boat.at, k = 0;
    while (k < legs.length - 1 && rest > legs[k]) { rest -= legs[k]; k++; }
    const f = legs[k] ? rest / legs[k] : 0;
    const bx = e.X(lerp(SEA[k][0], SEA[k + 1][0], f)), by = e.Y(lerp(SEA[k][1], SEA[k + 1][1], f));
    const bob = Math.floor(t * 1.6) % 2 ? d : 0;
    const east = SEA[k + 1][0] > SEA[k][0] ? boat.dir > 0 : boat.dir < 0;
    g.fillStyle = '#FBFBFF';
    g.globalAlpha = 0.7;
    for (let i = 1; i <= 3; i++) if ((Math.floor(t * 3) + i) % 2) g.fillRect(Math.round(bx + (east ? -1 : 1) * (7 + i * 2) * d), Math.round(by + 5 * d), d * 2, d);
    g.globalAlpha = 1;
    stamp(g, BOAT, BOAT_FILLS, bx - 6.5 * d, by - 6 * d + bob, d, !east);
    // the dust
    g.fillStyle = '#FFF4DA';
    for (const m of motes) {
      m.x = (m.x + 0.006 * dt) % 1;
      m.y = (m.y + 0.003 * dt) % 1;
      g.globalAlpha = 0.12 + 0.3 * (0.5 + 0.5 * Math.sin(t * m.tw + m.ph));
      g.fillRect(Math.round(m.x * W), Math.round((m.y + Math.sin(t * 0.2 + m.ph) * 0.01) * H), d, d);
    }
    g.globalAlpha = 1;
    // the lamp
    if (t > flame.next) { flame.next = t + rand(0.09, 0.18); flame.frame = Math.floor(rand(0, FLAME.length)); flame.glow = rand(0.05, 0.11); }
    const lx = e.X(LAMP.x), ly = e.Y(LAMP.y);
    glow(g, lx, ly - u * 2, 0.04 * e.dw, u, '#FF9A3C', flame.glow * 1.5);
    stamp(g, FLAME[flame.frame], FLAME_FILLS, lx - 1.5 * u, ly - 5 * u, u);
    // the glass
    if (glint.at < 0 && t > glint.next) glint.at = 0;
    if (glint.at >= 0) {
      glint.at += dt / 0.8;
      const cx = e.X(LENS.x), cy = e.Y(LENS.y), r = LENS.r * e.dw;
      const n = Math.ceil(r / u);
      const sweep = lerp(-2.2, 2.2, glint.at) * n;
      g.fillStyle = '#FFFFFF';
      g.globalAlpha = 0.34 * Math.sin(Math.min(1, glint.at) * Math.PI);
      for (let j = -n; j <= n; j++) {
        for (let i = -n; i <= n; i++) {
          if (Math.hypot(i, j) * u > r * 0.84) continue;
          const across = i + j - sweep;
          if (across >= 0 && across < 3) g.fillRect(Math.round(cx) + i * u, Math.round(cy) + j * u, u, u);
        }
      }
      g.globalAlpha = 1;
      if (glint.at >= 1) { glint.at = -1; glint.next = t + rand(5, 9); }
    }
  };
}

// The night: stars glint, the question mark writes itself star by star, faint stars come and go, and one falls.
function night(e, def) {
  const { g } = e;
  let stars = [];
  // the question mark, from its top hook round and down to its dot
  const MARK = [[0.692, 0.419], [0.707, 0.335], [0.755, 0.275], [0.829, 0.296], [0.861, 0.357], [0.861, 0.457], [0.816, 0.525], [0.776, 0.598], [0.774, 0.659], [0.774, 0.739]];
  let mark = MARK.map(([x, y]) => ({ cx: x, cy: y, until: 0 }));
  patches(def.src, { y0: 0, y1: 0.78, max: 16, test: (r, gr, b) => r > 232 && gr > 205 && b > 120 && b < 228 && r - b > 24 })
    .then((list) => {
      stars = list.map((s) => ({ cx: s.x + s.w / 2, cy: s.y + s.h / 2, until: 0 }));
      // the mark's stars are the found ones nearest to where they were read off the picture
      mark = mark.map((m) => {
        let best = null, near = 0.03;
        for (const s of stars) { const dist = Math.hypot(s.cx - m.cx, (s.cy - m.cy) * 0.56); if (dist < near) { near = dist; best = s; } }
        return best || m;
      });
    }).catch(() => {});
  const faint = Array.from({ length: 16 }, () => ({ x: Math.random(), y: rand(0.02, 0.66), ph: rand(0, 6.28), tw: rand(0.3, 0.9) }));
  const fall = { on: false, next: rand(2, 5), x: 0, y: 0, age: 0 };
  let nextGlint = 1, nextMark = 3, markAt = -1, markFrom = 0;
  const sparkle = (s, t, u) => {
    const k = clamp((s.until - t) / 0.3, 0, 1);
    if (k <= 0) return;
    const x = Math.round(e.X(s.cx) - u / 2), y = Math.round(e.Y(s.cy) - u / 2);
    g.fillStyle = '#FFFFFF';
    g.globalAlpha = Math.min(1, k * 1.6);
    g.fillRect(x, y, u, u);
    g.fillStyle = '#FFF4CF';
    g.globalAlpha = k;
    for (const [i, j] of [[-2, 0], [2, 0], [0, -2], [0, 2]]) g.fillRect(x + i * u, y + j * u, u, u);
    g.globalAlpha = k * 0.5;
    for (const [i, j] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-1, -1], [1, -1], [-1, 1], [1, 1]]) g.fillRect(x + i * u, y + j * u, u, u);
    g.globalAlpha = 1;
  };
  return (dt, t) => {
    const { W, H, u, d } = e;
    // faint ones
    g.fillStyle = '#EDE3FF';
    for (const s of faint) {
      const a = Math.sin(t * s.tw + s.ph);
      if (a <= 0) continue;
      g.globalAlpha = a * 0.55;
      g.fillRect(Math.round(s.x * W), Math.round(s.y * H), d, d);
    }
    g.globalAlpha = 1;
    // a glint on one star or another
    if (stars.length && t > nextGlint) { pick(stars).until = t + 0.3; nextGlint = t + rand(0.35, 1.1); }
    // the mark, star after star
    if (markAt < 0 && t > nextMark) { markAt = 0; markFrom = t; }
    if (markAt >= 0) {
      while (markAt < mark.length && t >= markFrom + markAt * 0.13) { mark[markAt].until = t + 0.42; markAt++; }
      if (markAt >= mark.length) { markAt = -1; nextMark = t + rand(7, 11); }
    }
    for (const s of stars) sparkle(s, t, u);
    for (const s of mark) if (!stars.includes(s)) sparkle(s, t, u);
    // the falling one
    if (!fall.on && t > fall.next) { fall.on = true; fall.age = 0; fall.x = rand(0.05, 0.6); fall.y = rand(0.02, 0.26); }
    if (fall.on) {
      fall.age += dt;
      const head = fall.age * 0.75;
      g.fillStyle = '#FFF6D8';
      for (let i = 0; i < 9; i++) {
        const at = head - i * 0.012;
        if (at < 0) break;
        g.globalAlpha = (1 - i / 9) * clamp(1.4 - fall.age * 2.2, 0, 1);
        g.fillRect(Math.round((fall.x + at) * W), Math.round(fall.y * H + at * 0.42 * W), i ? d : u, i ? d : u);
      }
      g.globalAlpha = 1;
      if (fall.age > 0.65) { fall.on = false; fall.next = t + rand(6, 13); }
    }
  };
}

// ---------- the hall a fight is fought in (Bible Guessr) ----------
// Its picture (img/hall.webp) has the roof's truss and its rows of lamps, the stands full of people behind a rail,
// and the lit floor. Over it: the lamps along the truss flare in turn, three beams swing slowly down from them across
// the stands, a keen few in the back row jump up with their arms in the air, and a camera goes off somewhere in the
// crowd every moment or so.
function arena(e, def) {
  const { g } = e;
  let lamps = [];
  patches(def.src, { y0: 0, y1: 0.2, max: 18, test: (r, gr, b) => r > 150 && gr > 160 && b > 150 })
    .then((list) => { lamps = list.map((s) => ({ cx: s.x + s.w / 2, cy: s.y + s.h / 2 })).sort((a, b) => a.cx - b.cx); })
    .catch(() => {});
  const beams = [{ x: 0.295, ph: 0, sp: 0.31 }, { x: 0.5, ph: 2.1, sp: 0.23 }, { x: 0.705, ph: 4.2, sp: 0.37 }];
  const TOP = 0.18, END = 0.655;                 // from under the lamps down to the rail
  const BACK = 0.414;                            // the tops of the heads in the back row
  const fans = Array.from({ length: 16 }, () => ({ x: rand(0.09, 0.91), ph: rand(0, 6.28), sp: rand(2.4, 5) }));
  const flashes = [];
  let next = 0.4;
  return (dt, t) => {
    const { u, d } = e;
    // the beams: each a fan of rows that widens as it comes down, fainter the further it has come
    const y0 = e.Y(TOP), y1 = e.Y(END);
    const step = u * 2;
    const rows = Math.max(1, Math.ceil((y1 - y0) / step));
    g.fillStyle = '#C9D4FF';
    for (const b of beams) {
      const lean = Math.sin(t * b.sp + b.ph) * 0.36;
      const cx0 = e.X(b.x);
      for (let r = 0; r < rows; r++) {
        const y = r * step;
        const half = e.dw * 0.018 + y * 0.2;
        const cx = cx0 + lean * y;
        g.globalAlpha = 0.075 * (1 - r / rows) + 0.012;
        g.fillRect(Math.round((cx - half) / u) * u, Math.round(y0 + y), Math.max(u, Math.round((half * 2) / u) * u), step);
      }
    }
    g.globalAlpha = 1;
    // the lamps: a flare runs along them
    const side = Math.max(u, Math.round(e.dw * 0.008));
    g.fillStyle = '#FFFFFF';
    lamps.forEach((l, i) => {
      const k = Math.sin(t * 2.6 - i * 0.5);
      if (k < 0.55) return;
      const x = Math.round(e.X(l.cx) - side / 2), y = Math.round(e.Y(l.cy) - side / 2);
      g.globalAlpha = (k - 0.55) * 2;
      g.fillRect(x, y, side, side);
      g.globalAlpha = (k - 0.55) * 0.7;
      g.fillRect(x - d, y - d, side + d * 2, side + d * 2);
    });
    g.globalAlpha = 1;
    // the keen ones in the back row: up on their feet, arms in the air, and down again
    g.fillStyle = '#020204';
    const base = e.Y(BACK);
    for (const f of fans) {
      if (Math.sin(t * f.sp + f.ph) < 0.45) continue;
      const x = Math.round(e.X(f.x) / u) * u, top = Math.round(base - u * 3);
      g.fillRect(x, top, u * 2, u * 4);                      // head and shoulders, standing
      g.fillRect(x - u, top - u, d, u * 3);                  // one arm
      g.fillRect(x + u * 2 + (u - d), top - u, d, u * 3);    // the other
    }
    // a camera goes off: a white square with a cross of light, then only the square, then nothing
    next -= dt;
    if (next <= 0) { flashes.push({ x: rand(0.07, 0.93), y: rand(0.44, 0.64), age: 0 }); next = rand(0.15, 0.8); }
    g.fillStyle = '#FFFFFF';
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.age += dt;
      if (f.age > 0.3) { flashes.splice(i, 1); continue; }
      const x = Math.round(e.X(f.x) / u) * u, y = Math.round(e.Y(f.y) / u) * u;
      g.globalAlpha = f.age < 0.12 ? 1 : 0.45;
      g.fillRect(x, y, u, u);
      if (f.age < 0.12) { g.fillRect(x - u * 2, y + (u - d) / 2, u * 5, d); g.fillRect(x + (u - d) / 2, y - u * 2, d, u * 5); }
    }
    g.globalAlpha = 1;
  };
}

const SCENES = {
  arena: { src: '/img/hall.webp?v=1', pos: [0.5, 0.5], art: 6, make: arena },
  sea: { pos: [0.5, 1], art: 6, make: sea },
  study: { src: '/img/room.webp?v=1', pos: [0.5, 0.62], art: 6, make: study },
  dusk: { src: '/img/stakes-scene.webp?v=1', pos: [0.5, 1], art: 6, make: dusk },
  table: { src: '/img/atlas-scene.webp?v=1', pos: [0.5, 0.5], art: 6, make: table },
  night: { src: '/img/night.webp?v=1', pos: [0.5, 1], art: 6, make: night },
};

// ---------- the layers, and the one clock that runs them ----------
const layers = new Set();
let running = false, last = 0;
function tick(now) {
  requestAnimationFrame(tick);
  if (now - last < 40) return;                // about 24 frames a second
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const layer of layers) if (layer.on()) layer.frame(dt, now / 1000);
}

// Lay the moving things of scene `kind` over `host`'s backdrop (the host is the element whose background the picture
// is, or the page's body for a backdrop fixed to the window). `on` says whether this layer is the one being shown.
export function lifeBehind(host, kind, { on = () => true, cls = '' } = {}) {
  const def = SCENES[kind];
  if (!def || !host || reduced) return null;
  const canvas = document.createElement('canvas');
  canvas.className = cls ? `life ${cls}` : 'life';
  canvas.setAttribute('aria-hidden', 'true');
  host.prepend(canvas);
  const g = canvas.getContext('2d');
  const e = { g, W: 0, H: 0, u: 4, d: 2, ox: 0, oy: 0, dw: 1, dh: 1 };
  e.X = (nx) => e.ox + nx * e.dw;
  e.Y = (ny) => e.oy + ny * e.dh;
  const measure = () => {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H || (W === e.W && H === e.H)) return;
    canvas.width = W;
    canvas.height = H;
    const s = Math.max(W / IW, H / IH);           // the picture covers the window
    e.W = W; e.H = H;
    e.dw = IW * s; e.dh = IH * s;
    e.ox = (W - e.dw) * def.pos[0];
    e.oy = (H - e.dh) * def.pos[1];
    e.u = Math.max(2, Math.round(def.art * s));
    e.d = Math.max(1, Math.round(e.u / 2));
  };
  new ResizeObserver(measure).observe(canvas);
  measure();
  const draw = def.make(e, def);
  layers.add({ on: () => e.W > 0 && on(), frame(dt, t) { g.clearRect(0, 0, e.W, e.H); draw(dt, t); } });
  if (!running) { running = true; requestAnimationFrame(tick); }
  return canvas;
}
