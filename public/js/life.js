// What moves in a scene.
//
// The backdrop is one still picture. lifeBehind() lays a clear canvas exactly over it and draws the few things that
// move there: dust in the window's light in the study, lanterns, leaves and birds over the square.
//
// Everything is drawn in squares the size of the picture's own pixels (or half of one), on whole screen pixels, so it
// reads as part of the picture. Things that belong to a spot in the picture (the candle, a crane) are given in the
// picture's own coordinates, 0..1 across and down, and stay on that spot however the window crops the picture.
// Nothing is drawn for a reader who asked for less motion.

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const IW = 2000, IH = 1116;       // every scene picture
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const lerp = (a, b, k) => a + (b - a) * k;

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

// ---------- the square a fight is fought in (BibleGuessr) ----------
// Its picture (img/square.png, and img/square-tall.png on a phone held upright) is a village green at the back of
// an old small town at the end of the afternoon: houses and shops with paper lanterns, a string of bulbs, a wall
// and a fence, worn grass. Over it: the lanterns' light breathes, the bulbs on the string wink, dry leaves blow across the ground, and
// now and then a few birds cross over the roofs. The picture does not simply cover the window (bible/scene.js hangs
// it by its ground line), so this layer is given where it lies (`frame`), and which of the two pictures it is.
// Spots are in the wide picture's own coordinates, 0..1 across and down; the tall picture has its own.
const SQUARE = {
  // (2026-12-25, the village green: four paper lanterns under the first eave, the lamp post by the bench, a lantern
  // on the right-hand house; a string of bulbs top right and a short one between the first two houses.
  // ground: where the grass begins, for the leaves)
  // (2026-12-26, the user's choice: the wide picture is a village by a lake under snowy mountains, W109 (its second
  // drawing). Four paper lanterns under the eave on the left and three bulbs under the right-hand eave: read off
  // the picture as it is installed, 1920 x 1071. The village green's own spots, for going back to it
  // (archive/square-village-2026-12-26/):
  //   lanterns: [[0.0146, 0.111], [0.0427, 0.111], [0.0688, 0.112], [0.0948, 0.112], [0.1807, 0.322], [0.813, 0.146]],
  //   bulbs: [[0.806, 0.013], [0.8135, 0.0205], [0.822, 0.027], [0.8307, 0.0327], [0.8396, 0.0373], [0.848, 0.04], [0.1547, 0.157], [0.1615, 0.1606], [0.1677, 0.1625], [0.1745, 0.1606], [0.1807, 0.157]],
  // The tall picture, a phone held upright, is the same village by the lake, W110: four lanterns under the left
  // eave, five bulbs under the right one, at the picture's edge.)
  wide: {
    lanterns: [[0.225, 0.3105], [0.2443, 0.3044], [0.2617, 0.2988], [0.2776, 0.2932]],
    bulbs: [[0.7747, 0.281], [0.7823, 0.2829], [0.7891, 0.2824]],
    sky: 0.05, ground: 0.46,
  },
  tall: {
    lanterns: [[0.2408, 0.2411], [0.2796, 0.2368], [0.3125, 0.2324], [0.3439, 0.2293]],
    bulbs: [[0.9152, 0.2228], [0.9345, 0.2252], [0.9538, 0.2233], [0.9731, 0.228], [0.9925, 0.2238]],
    sky: 0.06, ground: 0.345,
  },
};
const LEAVES = ['#C9A24A', '#B5653A', '#8E9A5B', '#D9B66A'];
function arena(e, def) {
  const { g } = e;
  const leaves = Array.from({ length: 12 }, () => ({ x: Math.random(), y: Math.random(), sp: rand(0.025, 0.06), ph: rand(0, 6.28), sw: rand(0.6, 1.4), c: pick(LEAVES) }));
  const flock = { on: false, next: rand(4, 9), x: 0, y: 0, dir: 1, n: 3 };
  const lamp = new Map();
  return (dt, t) => {
    const { W, H, u, d } = e;
    const sq = SQUARE[e.pic] || SQUARE.wide;
    const street = document.body.dataset.view === 'final';      // the results are read in the back street: another picture
    if (!street) {
      // the lanterns: a warm light that breathes, each in its own time
      sq.lanterns.forEach(([x, y], i) => {
        let l = lamp.get(i);
        if (!l) { l = { a: 0.1, to: 0.1, next: 0 }; lamp.set(i, l); }
        if (t > l.next) { l.next = t + rand(0.25, 0.7); l.to = rand(0.07, 0.16); }
        l.a += (l.to - l.a) * Math.min(1, dt * 5);
        glow(g, e.X(x), e.Y(y), e.dw * 0.017, u, '#FFC15A', l.a);
      });
      // the string of bulbs: one or another winks bright for a moment
      g.fillStyle = '#FFF6D2';
      sq.bulbs.forEach(([x, y], i) => {
        const k = Math.sin(t * 1.7 + i * 2.4);
        if (k < 0.7) return;
        g.globalAlpha = (k - 0.7) * 3;
        g.fillRect(Math.round(e.X(x) - u / 2), Math.round(e.Y(y) - u / 2), u, u);
      });
      g.globalAlpha = 1;
    }
    // dry leaves over the ground: they go with the wind, dip and lift, and turn (one square, then two)
    const top = street ? H * 0.55 : e.Y(sq.ground) - u * 6;
    for (const l of leaves) {
      l.x += l.sp * dt;
      if (l.x > 1.04) { l.x = -0.04; l.y = Math.random(); l.c = pick(LEAVES); }
      // on whole screen pixels, not on the picture's coarser grid: a leaf glides rather than hops
      const x = Math.round(l.x * W);
      const y = Math.round(top + l.y * (H - top) + Math.sin(t * l.sw + l.ph) * u * 3);
      if (y < top - u * 4) continue;
      g.fillStyle = l.c;
      g.globalAlpha = 0.9;
      const flat = Math.sin(t * l.sw * 2.2 + l.ph) > 0;
      g.fillRect(x, y, flat ? u * 2 : u, u);
      g.fillStyle = 'rgba(40, 44, 78, 0.28)';
      g.fillRect(x + u, y + u * 3, flat ? u * 2 : u, d);
    }
    g.globalAlpha = 1;
    // a few birds over the roofs, now and then
    if (!flock.on && t > flock.next) { flock.on = true; flock.dir = Math.random() < 0.5 ? 1 : -1; flock.x = flock.dir > 0 ? -0.05 : 1.05; flock.y = rand(0.02, Math.max(0.04, sq.sky)); flock.n = 2 + Math.floor(Math.random() * 3); }
    if (flock.on && !street) {
      flock.x += flock.dir * 0.085 * dt;
      g.fillStyle = '#3A3F5C';
      for (let i = 0; i < flock.n; i++) {
        const x = Math.round((flock.x - flock.dir * i * 0.022) * W);
        const y = Math.round(e.Y(flock.y) + (i % 2 ? u * 4 : 0) + Math.sin(t * 2 + i) * u);
        const up = Math.floor(t * 5 + i) % 2;
        g.fillRect(x, y, u, u);
        g.fillRect(x - u, y + (up ? -u : u), u, u);
        g.fillRect(x + u, y + (up ? -u : u), u, u);
      }
      if (flock.x < -0.12 || flock.x > 1.12) { flock.on = false; flock.next = t + rand(14, 30); }
    } else if (flock.on) { flock.on = false; flock.next = t + rand(14, 30); }
  };
}

const SCENES = {
  arena: { src: '/img/square.png?v=8', pos: [0.5, 1], art: 3.2, make: arena },
  study: { src: '/img/room.webp?v=1', pos: [0.5, 0.62], art: 6, make: study },
};

// ---------- the layers, and the one clock that runs them ----------
const layers = new Set();
let running = false, last = 0;
function tick(now) {
  requestAnimationFrame(tick);
  // every frame the screen shows (2026-12-18: held to 24 a second, the scene was seen to stutter)
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  for (const layer of layers) if (layer.on()) layer.frame(dt, now / 1000);
}

// Lay the moving things of scene `kind` over `host`'s backdrop (the host is the element whose background the picture
// is, or the page's body for a backdrop fixed to the window). `on` says whether this layer is the one being shown.
// `frame`, for a picture that is not simply laid to cover: a function that says where it lies now ({ ox, oy, dw, dh,
// pic, key }: its top left corner and its size on the page, which picture, and a word that changes when any of it does).
export function lifeBehind(host, kind, { on = () => true, cls = '', frame = null } = {}) {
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
  let placed = '';
  const measure = () => {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    const f = frame ? frame() : null;
    const key = f && f.dw ? f.key : '';
    if (!W || !H || (W === e.W && H === e.H && key === placed)) return;
    if (W !== e.W || H !== e.H) { canvas.width = W; canvas.height = H; }
    e.W = W; e.H = H;
    placed = key;
    if (key) {                                    // the picture lies where its page has put it
      e.dw = f.dw; e.dh = f.dh; e.ox = f.ox; e.oy = f.oy; e.pic = f.pic;
      e.u = Math.max(2, Math.round(def.art * (f.pic === 'tall' ? f.dh : f.dw) / IW));
    } else {
      const s = Math.max(W / IW, H / IH);         // the picture covers the window
      e.dw = IW * s; e.dh = IH * s;
      e.ox = (W - e.dw) * def.pos[0];
      e.oy = (H - e.dh) * def.pos[1];
      e.u = Math.max(2, Math.round(def.art * s));
    }
    e.d = Math.max(1, Math.round(e.u / 2));
  };
  new ResizeObserver(measure).observe(canvas);
  measure();
  const draw = def.make(e, def);
  layers.add({ on: () => e.W > 0 && on(), frame(dt, t) { if (frame) measure(); g.clearRect(0, 0, e.W, e.H); draw(dt, t); } });
  if (!running) { running = true; requestAnimationFrame(tick); }
  return canvas;
}
