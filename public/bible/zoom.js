// Bible Guessr · the camera move between two layouts of the hall (2026-12-25).
//
// The daily duel starts where the menu stands: the same ring comes a little nearer, the bars come up, and the fight
// is on, with no other screen in between (the user's wish). Solo starts the same way from its desk. The two
// layouts are laid out by the style sheets as they always were; this only carries what the two have in common from
// where it stood to where it stands, in one move:
//   the ring and the big screen, each from its old box to its new one;
//   the two animals, each from where it stood in the old ring to its place in the new one;
//   the square's picture behind everything (scene.js hangs it from the ring) and what moves in it (js/life.js).
// Whatever is new (the deck, the strip over the arena, the bars over the heads) comes in with it.
//
// How: zoomSnap() reads where things are before the page is laid out anew; zoomPlay() reads where they are after,
// puts each back where it was with a transform, and lets the transform run out. Only transforms and opacity are
// animated, so the move is the compositor's and stays smooth while the page is busy drawing the new screen.
import { sceneFrame, placeScene, holdScene } from './scene.js';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';
export const ZOOM_MS = 560;
// The move into a fight (the daily duel from the menu, solo from its desk): the user found it too quick and asked
// for half a second. It was 560 ms on paper, but on the curve above nearly all of the way is gone in the first
// 150 ms; so this one is paced evenly, a camera that sets off gently and arrives gently, and is seen all the way.
export const GLIDE = { ms: 500, ease: 'cubic-bezier(0.45, 0, 0.25, 1)' };

let running = [];      // the move on its way: its animations
let tidy = null;       // what puts everything back as it was styled, once the move is over or is called off

const rectOf = (el) => {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { l: r.left, t: r.top, w: r.width, h: r.height } : null;
};
// an animal in its ring: where its feet are and how tall it stands, as parts of the ring's box
const standing = (ft, R) => {
  const r = rectOf(ft.querySelector('.fighter'));
  return r ? { side: ft.dataset.side === 'r' ? 'r' : 'l', x: (r.l + r.w / 2 - R.l) / R.w, y: (r.t + r.h - R.t) / R.h, h: r.h / R.h } : null;
};

// where things stand now (before the screen is changed)
export function zoomSnap(root) {
  const R = rectOf(root && root.querySelector('.ring-box'));
  if (!R) return null;
  const f = sceneFrame();
  return {
    ring: R,
    spot: rectOf(root.querySelector('.jumbo-spot')),
    fts: [...root.querySelectorAll('.ring .ft')].map((el) => standing(el, R)).filter(Boolean),
    frame: { key: f.key, pic: f.pic, ox: f.ox, oy: f.oy, dw: f.dw },
  };
}

// the move is called off (another screen is coming up): everything is at once where its layout has it
export function zoomStop() {
  const was = running;
  running = [];
  for (const a of was) { try { a.cancel(); } catch { /* already over */ } }
  if (tidy) { const fn = tidy; tidy = null; fn(); }
}

// The screen has been changed: carry everything from where the snap has it to where it is now.
// rise: what comes up from under (the deck) · fade: what comes up where it stands (the strip, the scale)
// Resolves when the move is over (at once where there is nothing to move, or less motion is asked for).
export function zoomPlay(snap, root, { ms = ZOOM_MS, ease = EASE, rise = [], fade = [] } = {}) {
  zoomStop();
  holdScene(false);
  placeScene();      // the picture is hung for the new layout now, from the ring as it is laid out
  const ring = root && root.querySelector('.ring-box');
  const R = rectOf(ring);
  if (!snap || !R || reduced || typeof ring.animate !== 'function') return Promise.resolve();
  const spot = root.querySelector('.jumbo-spot');
  const P = rectOf(spot);
  // everything is measured before anything is moved
  const fts = [...root.querySelectorAll('.ring .ft')].map((el) => ({ el, now: standing(el, R) })).filter((x) => x.now);
  const F1 = sceneFrame(), F0 = snap.frame;
  const W = window.innerWidth, H = window.innerHeight;
  const undo = [];
  const opts = { duration: ms, easing: ease, fill: 'backwards' };
  const go = (el, frames, o = opts, pseudo = '') => {
    try { running.push(el.animate(frames, pseudo ? { ...o, pseudoElement: pseudo } : o)); } catch { /* an engine without it: that thing is simply where it belongs */ }
  };
  const origin = (el) => { const had = el.style.transformOrigin; el.style.transformOrigin = '0 0'; undo.push(() => { el.style.transformOrigin = had; }); };
  // a box that the style sheet centres with translateX(-50%): from its old box to its own
  const carry = (el, from, to) => {
    if (!el || !from || !to) return;
    const dx = from.l - to.l, dy = from.t - to.t, sx = from.w / to.w, sy = from.h / to.h;
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(sx - 1) < 0.002 && Math.abs(sy - 1) < 0.002) return;
    origin(el);
    go(el, [{ transform: `translateX(-50%) translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sx.toFixed(5)}, ${sy.toFixed(5)})` }, { transform: 'translateX(-50%)' }]);
  };
  carry(ring, snap.ring, R);
  carry(spot, snap.spot, P);
  // the animals: each from where the one on its side stood (they ride on the ring, so this is only what is left over)
  for (const { el, now } of fts) {
    const was = snap.fts.find((f) => f.side === now.side);
    if (!was) { go(el, [{ opacity: 0 }, { opacity: 1 }], { ...opts, duration: ms * 0.6 }); continue; }
    const tx = (was.x - now.x) * R.w, ty = (was.y - now.y) * R.h, k = was.h / now.h;
    origin(el);      // (its own shift is translate(-50%, -100%): the top left corner of its box is where its feet are)
    go(el, [{ translate: `${tx.toFixed(2)}px ${ty.toFixed(2)}px`, scale: k.toFixed(4) }, { translate: '0px 0px', scale: '1' }]);
    // what is over its head is new: it comes up once the animal is nearly home
    for (const more of el.querySelectorAll('.ft-name, .ft-bars')) go(more, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }]);
  }
  // the square's picture: from where it lay to where it lies. The picture's box is the window; drawn smaller than it
  // lies (the camera is coming nearer), the box would not reach the window's edges, so for the move it is made
  // larger all round by as much as it needs (--sq-m, brawl.css).
  if (F0.key && F1.key && F0.key !== F1.key && F0.pic === F1.pic && F1.dw > 0) {
    const s = F0.dw / F1.dw, dx = F0.ox - s * F1.ox, dy = F0.oy - s * F1.oy;
    const m = Math.ceil(Math.max(0, dx / s, dy / s, (W - dx) / s - W, (H - dy) / s - H)) + 2;
    if (m < Math.max(W, H) * 0.6) {
      const at = document.body;
      at.style.setProperty('--sq-m', `${m}px`);
      at.dataset.zoom = '';
      undo.push(() => { delete at.dataset.zoom; at.style.removeProperty('--sq-m'); });
      go(at, [{ transform: `translate(${(dx + m * (1 - s)).toFixed(2)}px, ${(dy + m * (1 - s)).toFixed(2)}px) scale(${s.toFixed(5)})` }, { transform: 'none' }], opts, '::before');
      const life = document.querySelector('body > .life-hall');
      if (life) { origin(life); go(life, [{ transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${s.toFixed(5)})` }, { transform: 'none' }]); }
    }
  }
  for (const el of rise) if (el) go(el, [{ transform: 'translateY(34%)', opacity: 0 }, { transform: 'none', opacity: 1 }]);
  for (const el of fade) if (el) go(el, [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1 }]);
  if (!running.length) return Promise.resolve();
  holdScene(true);
  const mine = running;
  tidy = () => { for (const fn of undo) fn(); holdScene(false); placeScene(); };
  return Promise.allSettled(mine.map((a) => a.finished)).then(() => {
    if (running !== mine) return;      // called off, or another move has begun: that one tidies up
    running = [];
    if (tidy) { const fn = tidy; tidy = null; fn(); }
  });
}
