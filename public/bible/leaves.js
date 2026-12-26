// Bible Guessr · leaves drifting over the menu (2026-12-18, the user's wish; the leaves are their picture W68,
// cut into one strip of twelve: img/leaves.png, each 96 x 96).
//
// A light wind blows from the left: the leaves come in at the top and the left edge, drift down and to the right,
// sway, tip and turn over as they go, and are blown in again once they have left the window. Most of them are far
// off (smaller, slower, a little darker); a few are close, larger and quicker. All of them are drawn in front of
// the hall's screen, ring, boards and banner (since 2026-12-25, the user's wish; the far ones used to go behind). Only on the menu; nothing for a reader who asked for less motion, and nothing while
// the page is hidden.
//
// A leaf can be caught (2026-12-18, the user's wish: one coin a leaf). The leaves take no clicks themselves: a press
// on the menu is looked at first, and if it fell on a leaf, the leaf bursts away and `onCatch(x, y)` is told, and the
// press goes no further. A close leaf is caught wherever it is (it is drawn over everything but the bar); a far one only
// where it is not over a key, sign, picture or screen: a small leaf drifting across a key must not take its press. `can()` says whether a leaf may be caught now.

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 599px)');
const KINDS = 12;
const rand = (a, b) => a + Math.random() * (b - a);

export function leavesOnMenu({ onCatch = null, can = () => true } = {}) {
  if (reduced.matches) return;
  const layers = ['far', 'near'].map((d) => {
    const el = document.createElement('div');
    el.className = `sky-leaves ${d}`;
    el.setAttribute('aria-hidden', 'true');
    document.body.append(el);
    return el;
  });
  let leaves = [];
  let raf = 0, last = 0, W = 0, H = 0;

  // one leaf: where it is, how big, how it moves; `fresh` puts it anywhere on the window, otherwise it is blown in
  function place(l, fresh) {
    const u = Math.min(W, H);
    const far = l.depth === 'far';
    l.s = Math.round(far ? rand(0.03, 0.045) * u + 8 : rand(0.055, 0.07) * u + 12);
    l.s = Math.min(l.s, far ? 44 : 68);
    const pace = far ? rand(0.55, 0.85) : rand(1, 1.35);
    l.vx = rand(26, 46) * pace;
    l.vy = rand(22, 38) * pace;
    l.amp = rand(10, 26) * (far ? 0.8 : 1.2);      // how far it sways
    l.w = rand(0.7, 1.3);                          // how quickly
    l.ph = rand(0, Math.PI * 2);
    l.spin = rand(0.6, 1.6) * (Math.random() < 0.5 ? -1 : 1);
    l.t = rand(0, 20);
    if (fresh) { l.x = rand(-0.1, 1) * W; l.y = rand(-0.1, 1) * H; }
    else if (Math.random() < H / (W + H)) { l.x = -l.s * 2; l.y = rand(-0.1, 0.75) * H; }      // from the left edge
    else { l.x = rand(-0.2, 0.85) * W; l.y = -l.s * 2; }                                       // from the top
    l.gone = 0; l.el.style.opacity = '';
    const k = Math.floor(Math.random() * KINDS);
    l.el.style.width = l.el.style.height = `${l.s}px`;
    l.el.style.backgroundSize = `${l.s * KINDS}px ${l.s}px`;
    l.el.style.backgroundPosition = `${-k * l.s}px 0`;
  }

  function build() {
    W = innerWidth; H = innerHeight;
    for (const l of leaves) l.el.remove();
    const counts = narrow.matches ? { far: 5, near: 2 } : { far: 9, near: 3 };
    leaves = [];
    for (const [i, depth] of ['far', 'near'].entries()) {
      for (let n = 0; n < counts[depth]; n++) {
        const el = document.createElement('i');
        layers[i].append(el);
        const l = { el, depth };
        place(l, true);
        leaves.push(l);
      }
    }
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    for (const l of leaves) {
      if (l.gone) {      // caught: it swells, spins and is gone in a quarter of a second, then is blown in again
        const k = Math.min(1, (now - l.gone) / 260);
        l.el.style.transform = `translate3d(${l.cx - l.s / 2}px, ${l.cy - l.s / 2}px, 0) rotate(${(k * 200).toFixed(0)}deg) scale(${(1 + k * 0.7).toFixed(2)})`;
        l.el.style.opacity = String(1 - k);
        if (k >= 1) place(l, false);
        continue;
      }
      l.t += dt;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      const sway = Math.sin(l.t * l.w + l.ph);
      const x = l.x + sway * l.amp;
      const y = l.y + Math.cos(l.t * l.w * 2 + l.ph) * l.amp * 0.18;
      const tip = sway * 28 + l.t * l.spin * 20;                 // tips with the sway and slowly turns round
      const flip = Math.cos(l.t * l.w * 1.3 + l.ph);              // turning over: seen edge-on now and then
      l.cx = x + l.s / 2; l.cy = y + l.s / 2;
      l.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${tip.toFixed(1)}deg) scaleX(${(Math.sign(flip) * Math.max(0.2, Math.abs(flip))).toFixed(2)})`;
      if (l.x > W + l.s * 2 + l.amp || l.y > H + l.s * 2) place(l, false);
    }
  }

  const onMenu = () => document.body.dataset.view === 'menu' && !document.hidden;
  function check() {
    const on = onMenu();
    for (const el of layers) el.hidden = !on;
    if (on && !raf) {
      if (!leaves.length || W !== innerWidth || H !== innerHeight) build();
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else if (!on && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  // a press: did it fall on a leaf? (the close ones first: they are in front)
  const coarse = matchMedia('(pointer: coarse)');
  const BLOCK = 'button, a, input, textarea, select, img, [role="button"], .hall-sign, .jumbo-spot';
  function hit(x, y) {
    const pad = coarse.matches ? 14 : 6;
    let best = null, bestD = Infinity;
    for (const l of leaves) {
      if (l.gone || l.cx === undefined) continue;
      const d = Math.hypot(l.cx - x, l.cy - y);
      const r = Math.max(l.s * 0.6, 16) + pad;
      if (d > r) continue;
      const near = l.depth === 'near';
      if (!near) {
        const under = document.elementFromPoint(x, y);
        if (under && under.closest && under.closest(BLOCK)) continue;
      }
      const score = d - (near ? 1000 : 0);
      if (score < bestD) { bestD = score; best = l; }
    }
    return best;
  }
  let swallow = 0;
  addEventListener('pointerdown', (e) => {
    if (!onCatch || !raf || e.button > 0 || !e.isPrimary || document.querySelector('dialog[open]')) return;
    const under = document.elementFromPoint(e.clientX, e.clientY);
    if (under && under.closest && under.closest('#bar, .toast, [role="dialog"]')) return;
    if (!can()) return;
    const l = hit(e.clientX, e.clientY);
    if (!l) return;
    e.preventDefault();
    e.stopPropagation();
    l.gone = performance.now();
    swallow = l.gone;
    onCatch(l.cx, l.cy);
  }, { capture: true });
  // the click that follows a caught leaf's press is not a click on whatever lies under the leaf
  addEventListener('click', (e) => { if (swallow && performance.now() - swallow < 800) { swallow = 0; e.preventDefault(); e.stopPropagation(); } }, { capture: true });

  let wait = 0;
  addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (onMenu()) build(); }, 200); });
  document.addEventListener('visibilitychange', check);
  new MutationObserver(check).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  check();
}
