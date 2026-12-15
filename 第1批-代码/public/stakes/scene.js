// Stakes: the stage, in pixels.
//
// Every player has a lane: a dark plinth with their tower on it and, in front of it, a trapdoor. The block staked
// on a question waits on the trapdoor. A right answer sends it to the top of the tower; a wrong one opens the
// trapdoor under it.
//
// A lane is one small canvas drawn with the isometric renderer (/js/iso.js) and scaled up by a whole number.
// Everything is placed in whole steps of that grid: a block is exactly BH steps tall, so the foot of one block is
// the top of the block under it, always. Nothing here is simulated; a move is a handful of drawn frames.
//
// Under each canvas is a plate (plain HTML) for the player's face, name and total. The lanes are laid out side by
// side by the page; a plate can never be under a block or over another plate.
//
// This file only draws and moves things. The rules, the screens and the room are in app.js.
import { createIso, tones, rgb, textDecal } from '/js/iso.js';

// ---------- sizes, in steps of the grid ----------
const BW = 8;                 // a block is 8 x 8 on the floor
const BH = 9;                 // and 9 tall, which looks like a cube from here
const PW = 10;                // the plinth under a tower
const PH = 3;
const GAP = 11;               // the trapdoor's middle, this far in front of the tower's middle (along both axes)
const SILL = 1;               // the frame round the trapdoor stands this far off the floor
export const LANE_W = 44;     // a lane's canvas, in art pixels
const FOOT = 2 * GAP + PW + 6;   // art pixels from the row where (0, 0, 0) lands down to the lane's lower edge
const HEAD = BW + PH + 3;        // and up from it to the top of an empty plinth, with a little air
const FRAME_MS = 70;

const INK = '#17172B';
const T = (hex) => tones(hex);
// ten blocks, the least the palest; the bonus block is the odd one out
const RAMP = ['#FFF3C4', '#FFE27A', '#FFCF45', '#FFB52E', '#FF9A3D', '#FF7F45', '#FF6452', '#FF4D5E', '#FF5F93', '#F472D0'].map(T);
const BONUS = T('#8C84FF');
const CRATE = T('#44446A');
const PLINTH = T('#2B2B4A');
const SILL_C = T('#3A3A5E');
const WHITE = { top: rgb('#FFFFFF'), left: rgb('#FFFFFF'), right: rgb('#E9E9F4'), line: rgb('#A9A9C8'), hi: rgb('#FFFFFF') };
const SHADOW = { top: rgb(INK), left: rgb(INK), right: rgb(INK), line: 0, hi: 0 };
const inkInt = rgb(INK);
const limeInt = rgb('#B9F03F');
// the trapdoor: hazard stripes when shut, a dark hole with a lit far wall when open
const DOOR = { top: rgb('#FFC531'), left: rgb('#FFC531'), right: rgb('#D9930B'), line: rgb('#A86A08'), hi: rgb('#FFE27A') };
const HOLE = { top: rgb('#05061A'), left: rgb('#05061A'), right: rgb('#05061A'), line: rgb(INK), hi: rgb('#05061A') };
const stripes = { k: 2, c: inkInt, rows: Array.from({ length: 16 }, (_, v) => Array.from({ length: 16 }, (_, u) => (v === 7 || v === 8 ? '.' : (u + (v > 8 ? 2 : 0)) % 4 < 2 ? '#' : '.')).join('')) };
const farWall = { k: 2, c: rgb('#2B2B4A'), rows: Array.from({ length: 16 }, (_, v) => Array.from({ length: 16 }, (_, u) => (u < 3 || v < 3 ? '#' : '.')).join('')) };

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// the number on a block's two faces that look at us
const faceCache = new Map();
function faces(text, color) {
  const key = `${text}/${color}`;
  if (!faceCache.has(key)) {
    const wide = String(text).length > 1;
    faceCache.set(key, {
      left: textDecal(text, color, { x: wide ? 2 : 6, y: 1, bold: true }),
      right: textDecal(text, color, { x: wide ? 1 : 4, y: 1, bold: true }),
    });
  }
  return faceCache.get(key);
}
// what a block looks like: { c, left, right }. `b` is { v, bonus, cover }.
function look(b, flash = false) {
  if (b.cover) return { c: flash ? WHITE : CRATE, ...faces('?', limeInt) };
  const c = b.bonus ? BONUS : RAMP[clamp(b.v, 1, 10) - 1];
  return { c: flash ? WHITE : c, ...faces(b.v, inkInt) };
}
// one block with the middle of its foot at (x, y, z); `cut` takes that much off its foot (it is sinking)
function block(iso, b, x, y, z, id, { flash = false, cut = 0 } = {}) {
  if (cut >= BH) return;
  const L = look(b, flash);
  iso.box({ x: x - BW / 2, y: y - BW / 2, z, w: BW, d: BW, h: BH - cut, c: L.c, id, left: L.left, right: L.right });
}

// ---------- one lane ----------
// s: { tower: [{ v, bonus }], stake: { v, bonus, cover } | null, fx: { kind, f, ... } | null, lift, cursor }
function drawLane(iso, W, H, s) {
  const ox = W >> 1;
  iso.begin(W, H, ox, H - FOOT + s.lift);
  const fx = s.fx;
  // the floor under it
  iso.box({ x: -PW / 2 + 1, y: -PW / 2 + 1, z: 0, w: PW + 1, d: PW + 1, h: 0, c: SHADOW, sieve: true, noLine: true, id: 59999 });
  iso.box({ x: GAP - PW / 2 + 1, y: GAP - PW / 2 + 1, z: 0, w: PW + 1, d: PW + 1, h: 0, c: SHADOW, sieve: true, noLine: true, id: 59999 });
  // the plinth, and the frame of the trapdoor in front of it
  iso.box({ x: -PW / 2, y: -PW / 2, z: 0, w: PW, d: PW, h: PH, c: PLINTH, id: 1 });
  iso.box({ x: GAP - PW / 2, y: GAP - PW / 2, z: 0, w: PW, d: PW, h: SILL, c: SILL_C, id: 2 });
  const open = !!fx && fx.kind === 'lose' && fx.f < fx.shut;
  iso.box({ x: GAP - BW / 2, y: GAP - BW / 2, z: SILL, w: BW, d: BW, h: 0, c: open ? HOLE : DOOR, id: 3, noLine: true, top: open ? farWall : stripes, bias: 0.01 });
  // the tower
  let n = s.tower.length;
  const landing = fx && fx.kind === 'win' && fx.f >= fx.land;
  if (fx && fx.kind === 'win' && !landing && fx.adds) n -= 1;      // the block on its way is not on the tower yet
  for (let k = 0; k < n; k++) {
    const top = k === n - 1;
    block(iso, s.tower[k], 0, 0, PH + k * BH, 10 + k, { flash: top && landing && fx.adds && fx.f === fx.land });
  }
  // the block at stake
  let cursorAt = null;
  if (fx && fx.kind === 'win') {
    if (!landing) {
      const p = fx.path[Math.min(fx.f, fx.path.length - 1)];
      block(iso, fx.b, p[0], p[0], p[1], 40);
    } else if (!fx.adds && fx.f === fx.land) block(iso, fx.b, 0, 0, fx.path[fx.path.length - 1][1], 40, { flash: true });
  } else if (fx && fx.kind === 'lose') {
    block(iso, fx.b, GAP, GAP, SILL, 40, { cut: (fx.f + 1) * 3 });
  } else if (s.stake) {
    const up = fx && fx.kind === 'in' ? [6, 2][fx.f] || 0 : 0;
    block(iso, s.stake, GAP, GAP, SILL + up, 40, { flash: !!fx && fx.kind === 'show' && fx.f === 0 });
    if (s.cursor) cursorAt = iso.at(GAP - BW / 2, GAP + BW / 2, SILL + BH + up);   // the block's left corner
  }
  iso.end();
  // the cursor beside a block that is still a choice, not yet a stake
  if (cursorAt) {
    const g = iso.ctx;
    const x = cursorAt[0] - 6 + (s.beat ? 1 : 0), y = cursorAt[1] + 1;
    CURSOR.forEach((row, r) => {
      for (let k = 0; k < row.length; k++) {
        if (row[k] === '.') continue;
        g.fillStyle = row[k] === '#' ? INK : '#B9F03F';
        g.fillRect(x + k, y + r, 1, 1);
      }
    });
  }
}
const CURSOR = ['##...', '#o#..', '#oo#.', '#ooo#', '#oo#.', '#o#..', '##...'];

// ---------- a block on its own, for the rack ----------
// Draws into `canvas` (34 x 27 art pixels): the block `b`, or the socket it was taken from when `gone`.
export const SPRITE_W = 34, SPRITE_H = 27;
const spriteIso = new WeakMap();
export function drawBlock(canvas, b, { gone = false } = {}) {
  let iso = spriteIso.get(canvas);
  if (!iso) { iso = createIso(canvas); spriteIso.set(canvas, iso); }
  iso.begin(SPRITE_W, SPRITE_H, SPRITE_W / 2, BW + BH + 1);
  if (gone) iso.box({ x: -BW / 2, y: -BW / 2, z: 0, w: BW, d: BW, h: 0, c: SHADOW, sieve: true, noLine: true, id: 59999 });
  else block(iso, b, 0, 0, 0, 1);
  iso.end();
}

// ---------- the stage ----------
// root: the element the lanes go in. It is given two children: the lane that is yours, which stays put, and a strip
// with everyone else's, which scrolls sideways when there are more lanes than fit.
export function createStage(root) {
  root.innerHTML = '<div class="lanes-mine"></div><div class="lanes-rest"></div>';
  const mineEl = root.firstElementChild;
  const restEl = root.lastElementChild;
  const lanes = new Map();      // id -> lane
  let order = [];
  let scale = 2, artH = 0, most = 1, overflow = false;
  let timer = 0, beatTimer = 0, beat = 0;

  function makeLane(id, me) {
    const el = document.createElement('div');
    el.className = `lane${me ? ' me' : ''}`;
    el.dataset.id = id;
    el.innerHTML = '<div class="lane-art"><canvas class="px" aria-hidden="true"></canvas><div class="lane-fx" aria-hidden="true"></div></div><div class="plate"></div>';
    const canvas = el.querySelector('canvas');
    const iso = createIso(canvas);
    iso.ctx = canvas.getContext('2d');
    return { id, me, el, canvas, iso, art: el.firstElementChild, fxEl: el.querySelector('.lane-fx'), plate: el.lastElementChild, tower: [], stake: null, fx: null, cursor: false, done: null };
  }

  // Who has a lane, in order. `list`: [{ id, me }]. Lanes that stay keep their towers.
  function setLanes(list) {
    const keep = new Set(list.map((x) => x.id));
    for (const [id, lane] of lanes) if (!keep.has(id)) { settle(lane); lane.el.remove(); lanes.delete(id); }
    order = [];
    for (const x of list) {
      let lane = lanes.get(x.id);
      if (lane && lane.me !== !!x.me) { lane.el.remove(); lanes.delete(x.id); lane = null; }
      if (!lane) { lane = makeLane(x.id, !!x.me); lanes.set(x.id, lane); }
      order.push(lane);
    }
    // yours first, then the others in the order they sat down
    const mine = order.filter((l) => l.me), rest = order.filter((l) => !l.me);
    mine.forEach((l, k) => { if (mineEl.children[k] !== l.el) mineEl.insertBefore(l.el, mineEl.children[k] || null); });
    rest.forEach((l, k) => { if (restEl.children[k] !== l.el) restEl.insertBefore(l.el, restEl.children[k] || null); });
    fit();
  }

  // How many blocks the tallest tower of this game could have: the picture is sized so that it fits.
  function setMost(n) { n = Math.max(1, n); if (n !== most) { most = n; fit(); } }

  // Size everything for the room there is: the largest whole-number scale at which every lane fits side by side
  // and the tallest tower fits under the top. When even the smallest scale does not fit across, the strip scrolls.
  function fit() {
    const n = order.length;
    root.classList.toggle('empty', !n);
    if (!n) return;
    const cs = getComputedStyle(root);
    const gap = parseFloat(cs.columnGap) || 0;
    const availW = root.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    const availH = order[0].art.clientHeight;
    if (availW <= 0 || availH <= 0) return;
    const need = FOOT + HEAD + BH * most;
    const cap = Number(cs.getPropertyValue('--scale-max')) || 5;
    let s = clamp(Math.floor(Math.min((availW - gap * (n - 1)) / (n * LANE_W), availH / need)), 2, cap);
    overflow = n * LANE_W * s + gap * (n - 1) > availW;
    let laneW;
    if (overflow) {
      // show a whole number of lanes and half of the next one, so it is plain that there are more
      s = 2;
      const min = LANE_W * s;
      const whole = Math.max(1, Math.floor((availW + gap) / (min + gap) - 0.5));
      laneW = Math.max(min, Math.floor((availW - gap * whole) / (whole + 0.5)));
    } else laneW = Math.min(Math.floor((availW - gap * (n - 1)) / n), Math.max(LANE_W * s + 24, 200));
    scale = s;
    artH = Math.max(FOOT + HEAD, Math.floor(availH / s));
    root.classList.toggle('scrolls', overflow);
    root.style.setProperty('--lane-w', `${laneW}px`);
    root.style.setProperty('--art', `${s}px`);
    for (const lane of order) {
      lane.canvas.style.width = `${LANE_W * s}px`;
      lane.canvas.style.height = `${artH * s}px`;
    }
    paintAll();
  }
  // when a tower would poke out of the top, the whole row sinks until it fits
  function liftNow() {
    let tall = 0;
    for (const l of order) tall = Math.max(tall, l.tower.length + (l.fx && l.fx.kind === 'win' && !l.fx.adds ? 1 : 0));
    return Math.max(0, FOOT + HEAD + BH * tall - artH);
  }
  function paint(lane, lift = liftNow()) {
    if (!artH) return;
    drawLane(lane.iso, LANE_W, artH, { tower: lane.tower, stake: lane.stake, fx: lane.fx, lift, cursor: lane.cursor, beat });
  }
  function paintAll() { const lift = liftNow(); for (const lane of order) paint(lane, lift); }

  // ---------- frames ----------
  function tick() {
    let busy = false;
    for (const lane of order) {
      const fx = lane.fx;
      if (!fx) continue;
      fx.f += 1;
      if (fx.at && fx.at[fx.f]) fx.at[fx.f]();
      if (fx.f >= fx.len) { lane.fx = null; const done = lane.done; lane.done = null; if (done) done(); } else busy = true;
    }
    paintAll();
    if (!busy) { clearInterval(timer); timer = 0; }
  }
  function run(lane, fx) {
    settle(lane);
    return new Promise((resolve) => {
      lane.fx = { f: 0, ...fx };
      lane.done = resolve;
      if (fx.at && fx.at[0]) fx.at[0]();
      paintAll();
      if (!timer) timer = setInterval(tick, FRAME_MS);
    });
  }
  // finish whatever a lane is in the middle of, at once
  function settle(lane) {
    const fx = lane.fx;
    if (!fx) return;
    if (fx.at) for (let f = fx.f + 1; f < fx.len; f++) if (fx.at[f]) fx.at[f]();
    lane.fx = null;
    const done = lane.done; lane.done = null;
    if (done) done();
  }
  // the arrow over an unconfirmed block nods
  function beats() {
    const any = order.some((l) => l.cursor && l.stake);
    if (any && !beatTimer && !reduced) beatTimer = setInterval(() => { beat ^= 1; for (const l of order) if (l.cursor && l.stake && !l.fx) paint(l); }, 420);
    else if (!any && beatTimer) { clearInterval(beatTimer); beatTimer = 0; beat = 0; }
  }

  const same = (a, b) => !!a && !!b && a.v === b.v && !!a.bonus === !!b.bonus && !!a.cover === !!b.cover;

  return {
    setLanes, setMost, fit,
    has: (id) => lanes.has(id),
    plate: (id) => (lanes.has(id) ? lanes.get(id).plate : null),
    lane: (id) => (lanes.has(id) ? lanes.get(id).el : null),
    get scale() { return scale; },
    get scrolls() { return overflow; },

    // segs: the blocks of a tower, foot first, as { v, bonus }
    setTower(id, segs) {
      const lane = lanes.get(id);
      if (!lane) return;
      settle(lane);
      lane.tower = segs.map((b) => ({ v: b.v, bonus: !!b.bonus }));
      paintAll();
    },
    // What waits on the trapdoor: { v, bonus, cover } or null. `hop`: it drops in from just above.
    // `cursor`: it is still a choice (an arrow nods over it).
    setStake(id, b, { hop = false, cursor = false } = {}) {
      const lane = lanes.get(id);
      if (!lane) return;
      const changed = !same(lane.stake, b) && !(lane.stake === null && b === null);
      lane.cursor = !!b && cursor;
      if (changed) {
        settle(lane);
        lane.stake = b ? { v: b.v, bonus: !!b.bonus, cover: !!b.cover } : null;
        if (b && hop && !reduced) run(lane, { kind: 'in', len: 2 });
      }
      beats();
      paint(lane);
    },
    stakeOf: (id) => (lanes.has(id) ? lanes.get(id).stake : null),

    // A covered block turns over: it flashes and shows its number.
    show(id, b) {
      const lane = lanes.get(id);
      if (!lane) return Promise.resolve();
      const was = lane.stake;
      settle(lane);
      lane.stake = { v: b.v, bonus: !!b.bonus, cover: false };
      lane.cursor = false;
      beats();
      if (reduced || (was && !was.cover && same(was, lane.stake))) { paint(lane); return Promise.resolve(); }
      return run(lane, { kind: 'show', len: 2 });
    },
    // The block at stake goes onto the tower. `adds`: false for a block worth nothing, which only winks out.
    // onLand runs on the frame it touches down.
    win(id, { adds = true, onLand = null, instant = false } = {}) {
      const lane = lanes.get(id);
      if (!lane || !lane.stake) return Promise.resolve();
      settle(lane);
      const b = { ...lane.stake, cover: false };
      lane.stake = null;
      lane.cursor = false;
      beats();
      const k = lane.tower.length;
      if (adds) lane.tower = [...lane.tower, { v: b.v, bonus: b.bonus }];
      if (instant || reduced) { paintAll(); if (onLand) onLand(); return Promise.resolve(); }
      // up off the trapdoor, back over the tower, and down onto it: [how far along the diagonal, how high]
      const z1 = PH + k * BH;
      const path = [[GAP, SILL + 5], [Math.round(GAP * 0.6), Math.max(SILL + 12, Math.round(z1 * 0.6) + 10)], [Math.round(GAP * 0.2), z1 + 9], [0, z1 + 4], [0, z1]];
      return run(lane, { kind: 'win', b, adds, path, land: path.length - 1, len: path.length + 1, at: { [path.length - 1]: () => { if (onLand) onLand(); } } });
    },
    // The trapdoor opens and the block at stake is gone. onGone runs when the last of it has dropped out of sight.
    lose(id, { onGone = null, instant = false } = {}) {
      const lane = lanes.get(id);
      if (!lane || !lane.stake) return Promise.resolve();
      settle(lane);
      const b = { ...lane.stake, cover: false };
      lane.stake = null;
      lane.cursor = false;
      beats();
      if (instant || reduced) { paintAll(); if (onGone) onGone(); return Promise.resolve(); }
      return run(lane, { kind: 'lose', b, shut: 7, len: 8, at: { 3: () => { if (onGone) onGone(); } } });
    },

    // Where the block on a lane's trapdoor is on the screen, for a block flying in from the rack:
    // { left, top, width, height } of its picture, in client pixels.
    spot(id) {
      const lane = lanes.get(id);
      if (!lane || !artH) return null;
      const r = lane.canvas.getBoundingClientRect();
      const k = r.width / LANE_W;
      const oy = artH - FOOT + liftNow();
      // the sprite's top-left: the block's top corner is one art pixel in and one down
      const left = (LANE_W >> 1) - SPRITE_W / 2;
      const top = oy + 2 * GAP - SILL - BH - BW - 1;
      return { left: r.left + left * k, top: r.top + top * k, width: SPRITE_W * k, height: SPRITE_H * k };
    },

    // A number that rises off a lane: "+7" in gold, "−5" in red. kind: 'up' | 'down' | 'down struck' (a block lost:
    // its number, crossed out).
    float(id, text, kind) {
      const lane = lanes.get(id);
      if (!lane || !text) return null;
      const el = document.createElement('b');
      el.className = `gain ${kind}`;
      el.textContent = text;
      lane.fxEl.replaceChildren(el);
      setTimeout(() => { if (el.parentNode) el.remove(); }, 1500);
      return el;
    },
    // A lane jolts or flashes: cls 'shake' | 'flash'.
    jolt(id, cls) {
      const lane = lanes.get(id);
      if (!lane || reduced) return;
      lane.el.classList.remove('shake', 'flash');
      void lane.el.offsetWidth;
      lane.el.classList.add(cls);
      setTimeout(() => lane.el.classList.remove(cls), 320);
    },
    // Bring a lane into view in the strip (the leader at the end, the one who just scored).
    reveal(id) {
      const lane = lanes.get(id);
      if (!lane || lane.me || !overflow) return;
      const a = lane.el.offsetLeft, b = a + lane.el.offsetWidth;
      if (a < restEl.scrollLeft || b > restEl.scrollLeft + restEl.clientWidth) restEl.scrollTo({ left: Math.max(0, a - 8), behavior: 'instant' });
    },
    scrollBy(dir) { restEl.scrollBy({ left: dir * (parseFloat(root.style.getPropertyValue('--lane-w')) || 88), behavior: 'instant' }); },
    rest: restEl,
  };
}
