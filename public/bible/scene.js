// Bible Guessr · where the square's picture lies.
//
// The fight is on a village green at the back of an old small town, at the end of the afternoon (2026-12-25, the
// user's W99 and W100; until then a paved square in front of an old boxing hall).
// The square is one picture behind the whole page (brawl.css: body::before), in two shapes: wide (img/square.png)
// and tall for a phone held upright (img/square-tall.png). Laid simply to cover the window, its open ground would
// be wherever the window's shape put it, and the ring would as often stand on the houses as on the grass. So the
// picture is hung by its ground line instead: a line a little way into the grass, in front of the fence, is kept
// at the ring's far foot, and the picture is made large enough to reach the window's top and sides from
// there, and down to the window's foot (or, where a counter stands under the ring, only a little past the counter's
// top: under that the green's grass carries on, img/ground.png, so the picture need not be blown up to
// reach). It is centred on the ring, and of the two shapes the one that needs the less blowing up is used. That is worked out here, every time the ring moves or the window changes, and
// handed to the style sheet as lengths (--sq-w, --sq-x, --sq-y and --sq-fade, on the body) and to js/life.js (sceneFrame),
// which draws what moves in the square on exactly the same picture.
//
// Nothing here is part of the game: it only places a picture.

// each picture: its size, and how far down it the open ground begins (0..1)
// (dots: how many of its drawn squares it is across)
const PICS = {
  // (the fence's foot is at 0.444 of the wide picture and 0.328 of the tall one: the ring stands clear of it, on the
  // grass. The line is where the menu's ring has its far foot when the whole picture just fills the window, top to
  // foot: put lower in the picture, the picture would have to be blown up to reach the window's foot.)
  wide: { w: 2000, h: 1116, ground: 0.6, dots: 640 },
  tall: { w: 1116, h: 2000, ground: 0.45, dots: 372 },
};
// how far down the ring's own picture its far foot meets the ground: the ground line is put there
const RING_FOOT = 0.6;

const frame = { key: '', pic: 'wide', ox: 0, oy: 0, dw: 0, dh: 0, W: 0, H: 0, rw: 0 };
// The camera follows the ring (followScene, 2026-12-25): the daily duel and solo start in the very hall the menu
// stands in, and the ring comes a little nearer (zoom.js). The picture must then come nearer with it, as one thing
// with the ring: the same picture of the two, drawn larger by exactly as much as the ring is. Left to the rule
// below, a counter coming up under the ring (the fight's deck) would let it be drawn much smaller instead, or swap
// it for the other picture, and the square would fall away behind a ring that is coming closer.
// follow: { pic, dw, rw } the picture, how wide it was drawn and how wide the ring was when the following began.
let follow = null;

// how large a picture must be drawn for its ground line to lie on `line` and the picture to reach the window's top,
// its two sides and down to `foot`
const need = (P, W, line, foot) => Math.max(W / P.w, line / (P.ground * P.h), (foot - line) / ((1 - P.ground) * P.h));

// Where a thing stands on the page with every slide and jolt round it taken away. Each screen steps in (a short
// slide up from three dots lower, arcade.css .step-in), and things in the hall jolt now and then; a ring measured in
// the middle of that would hang the picture a little off, and it would stay off until something else made it be
// worked out again (2026-12-16: in a room the square jumped 12px at the first punch, the first thing that did).
// Only what an animation moves is taken away: a shift that is part of the layout stays (the ring box itself is
// centred with translateX(-50%), brawl.css). Nothing round the ring is scaled or turned, so only shifts count.
const shift = (v, size) => (String(v).trim().endsWith('%') ? parseFloat(v) / 100 * size : parseFloat(v)) || 0;
const moves = (a) => {
  try { return a.effect.getKeyframes().some((k) => 'transform' in k || 'translate' in k); } catch { return false; }
};
function still(el) {
  const r = el.getBoundingClientRect();
  let dx = 0, dy = 0;
  for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
    if (typeof e.getAnimations !== 'function' || !e.getAnimations().some(moves)) continue;
    const cs = getComputedStyle(e);
    if (cs.transform && cs.transform !== 'none') {
      const m = new DOMMatrixReadOnly(cs.transform);
      dx += m.m41; dy += m.m42;
    }
    if (cs.translate && cs.translate !== 'none') {
      const [x = '0', y = '0'] = cs.translate.split(/\s+/);
      dx += shift(x, e.offsetWidth); dy += shift(y, e.offsetHeight);
    }
  }
  return { left: r.left - dx, top: r.top - dy, width: r.width, height: r.height };
}

function place() {
  const W = window.innerWidth, H = window.innerHeight;
  if (!W || !H) return;
  const box = document.querySelector('.arena .ring-box');
  const r = box ? still(box) : null;
  const has = r && r.width > 0 && r.height > 0;
  let pic, s, ox, oy, dw, dh;
  if (!has) {
    // no ring on this screen (or not yet): leave the picture where it was; with none hung yet, simply cover the window
    if (frame.key && frame.W === W && frame.H === H) return;
    pic = W < H * 0.86 ? 'tall' : 'wide';
    const P = PICS[pic];
    s = Math.max(W / P.w, H / P.h);
    dw = Math.ceil(P.w * s); dh = dw * P.h / P.w;
    ox = Math.round((W - dw) / 2); oy = Math.round(H - dh);
  } else {
    // the ground line and the middle of the picture, on the page
    const line = Math.min(H * 0.9, Math.max(H * 0.2, r.top + r.height * RING_FOOT));
    const mid = r.left + r.width / 2;
    // how far down the picture has to reach: the window's foot, or just past the top of a counter under the ring
    // (the trays that open over the desk, the verse chooser and the skill guide, are not counters)
    let foot = H;
    for (const c of document.querySelectorAll('.console:not(.chooser):not(.guide)')) {
      const b = still(c);
      if (b.width > W * 0.6 && b.top > r.top + r.height * 0.8 && b.top < foot) foot = Math.min(H, b.top + 28);
    }
    // which picture: the tall one for a window held upright, and also wherever the wide one would have to be blown
    // up much further than the tall one to put ground under the ring (a low window with the ring high in it). The
    // one in use is kept until the other is clearly better, so a tray opening does not swap them back and forth.
    // (until 2026-12-25 the wide one was kept unless the tall one needed a fifth less, and which of the two the
    // menu got depended on what had been on screen before; now it is the one that needs less, with a small margin
    // either way for the one in use)
    const wide = need(PICS.wide, W, line, foot), tall = need(PICS.tall, W, line, foot);
    const upright = W < H * 0.86;
    const lock = follow && follow.rw > 0 && (follow.pic === 'tall' || !upright) ? follow : null;
    pic = lock ? lock.pic : upright || tall < wide * (frame.pic === 'tall' ? 1.08 : 0.93) ? 'tall' : 'wide';
    const P = PICS[pic];
    s = pic === 'tall' ? tall : wide;
    if (lock) s = Math.max(s, (lock.dw / P.w) * (r.width / lock.rw));      // as much nearer as the ring is
    dw = Math.ceil(P.w * s); dh = dw * P.h / P.w;
    ox = Math.round(Math.min(0, Math.max(W - dw, mid - dw / 2)));
    oy = Math.round(Math.min(0, Math.max(foot - dh, line - P.ground * dh)));
  }
  // where the picture stops short of the window's foot, its last twelve rows of squares go over to the bare ground
  const fade = oy + dh < H - 1 ? Math.round(dw / PICS[pic].dots * 12) : 0;
  const key = `${pic} ${dw} ${ox} ${oy} ${fade}`;
  if (key === frame.key) return;
  Object.assign(frame, { key, pic, ox, oy, dw, dh, W, H, rw: has ? r.width : frame.rw });
  const at = document.body;
  at.dataset.sq = pic;
  at.style.setProperty('--sq-w', `${dw}px`);
  at.style.setProperty('--sq-x', `${ox}px`);
  at.style.setProperty('--sq-y', `${oy}px`);
  at.style.setProperty('--sq-fade', `${fade}px`);
}

// where the picture lies now: for js/life.js
export const sceneFrame = () => frame;
// The camera move between two layouts of the hall (zoom.js, 2026-12-25) carries the picture from where it lay to
// where it lies with a transform, so while it runs the picture must not be hung again from a ring that is itself
// being moved and scaled: holdScene(true) keeps it where it is, holdScene(false) lets it be placed again.
// placeScene() places it at once, from the page as it is laid out now.
let held = false;
export function holdScene(on) { held = !!on; }
// from now on the picture follows the ring as it is hung now (true), or is hung by the rule again (false)
export function followScene(on) {
  if (!on) { follow = null; return; }
  if (!follow && frame.key && frame.rw > 0) follow = { pic: frame.pic, dw: frame.dw, rw: frame.rw };
}
export function placeScene() { place(); }

// keep it placed: the ring moves when the screen changes, when the window does, and when a desk under it grows
export function watchScene() {
  let due = false;
  const soon = () => { if (due) return; due = true; requestAnimationFrame(() => { due = false; if (!held) place(); }); };
  // the ring's own box and the hall it stands in are watched too: they change size when a tray opens under them
  let seen = null;
  const sizes = new ResizeObserver(soon);
  new ResizeObserver(soon).observe(document.documentElement);
  const look = () => {
    const box = document.querySelector('.arena .ring-box');
    if (box === seen) return;
    sizes.disconnect();
    seen = box;
    if (box) { sizes.observe(box); if (box.parentElement) sizes.observe(box.parentElement); }
  };
  new MutationObserver(() => { look(); soon(); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-view'] });
  window.addEventListener('resize', soon);
  // and once a screen has stepped in, or anything else has finished moving, look once more: a place already right
  // is left as it is (place() does nothing when nothing has changed)
  document.addEventListener('animationend', soon, true);
  document.addEventListener('transitionend', soon, true);
  look();
  place();
}
