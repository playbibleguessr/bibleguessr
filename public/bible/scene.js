// Bible Guessr · where the square's picture lies.
//
// The fight is in a small square in front of an old boxing hall, in a hillside town at the end of the afternoon.
// The square is one picture behind the whole page (brawl.css: body::before), in two shapes: wide (img/square.png)
// and tall for a phone held upright (img/square-tall.png). Laid simply to cover the window, its open ground would
// be wherever the window's shape put it, and the ring would as often stand on the seats as on the ground. So the
// picture is hung by its ground line instead: the line where the seats end and the open ground begins is kept a
// little above the ring's foot, and the picture is made large enough to reach the window's top and sides from
// there, and down to the window's foot (or, where a counter stands under the ring, only a little past the counter's
// top: under that the square's bare concrete carries on, img/ground.png, so the picture need not be blown up to
// reach). It is centred on the ring, and of the two shapes the one that needs the less blowing up is used. That is worked out here, every time the ring moves or the window changes, and
// handed to the style sheet as lengths (--sq-w, --sq-x, --sq-y and --sq-fade, on the body) and to js/life.js (sceneFrame),
// which draws what moves in the square on exactly the same picture.
//
// Nothing here is part of the game: it only places a picture.

// each picture: its size, and how far down it the open ground begins (0..1)
// (dots: how many of its drawn squares it is across)
const PICS = {
  wide: { w: 2000, h: 1116, ground: 0.742, dots: 640 },
  tall: { w: 1116, h: 2000, ground: 0.517, dots: 372 },
};
// how far down the ring's own picture its far foot meets the ground: the ground line is put there
const RING_FOOT = 0.6;

const frame = { key: '', pic: 'wide', ox: 0, oy: 0, dw: 0, dh: 0, W: 0, H: 0 };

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
    const wide = need(PICS.wide, W, line, foot), tall = need(PICS.tall, W, line, foot);
    pic = W < H * 0.86 || tall < wide * (frame.pic === 'tall' ? 0.92 : 0.8) ? 'tall' : 'wide';
    const P = PICS[pic];
    s = pic === 'tall' ? tall : wide;
    dw = Math.ceil(P.w * s); dh = dw * P.h / P.w;
    ox = Math.round(Math.min(0, Math.max(W - dw, mid - dw / 2)));
    oy = Math.round(Math.min(0, Math.max(foot - dh, line - P.ground * dh)));
  }
  // where the picture stops short of the window's foot, its last twelve rows of squares go over to the bare ground
  const fade = oy + dh < H - 1 ? Math.round(dw / PICS[pic].dots * 12) : 0;
  const key = `${pic} ${dw} ${ox} ${oy} ${fade}`;
  if (key === frame.key) return;
  Object.assign(frame, { key, pic, ox, oy, dw, dh, W, H });
  const at = document.body;
  at.dataset.sq = pic;
  at.style.setProperty('--sq-w', `${dw}px`);
  at.style.setProperty('--sq-x', `${ox}px`);
  at.style.setProperty('--sq-y', `${oy}px`);
  at.style.setProperty('--sq-fade', `${fade}px`);
}

// where the picture lies now: for js/life.js
export const sceneFrame = () => frame;

// keep it placed: the ring moves when the screen changes, when the window does, and when a desk under it grows
export function watchScene() {
  let due = false;
  const soon = () => { if (due) return; due = true; requestAnimationFrame(() => { due = false; place(); }); };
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
