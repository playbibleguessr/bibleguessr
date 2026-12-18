// Bible Guessr · leaves drifting over the menu (2026-12-18, the user's wish; the leaves are their picture W68,
// cut into one strip of twelve: img/leaves.png, each 96 x 96).
//
// A light wind blows from the left: the leaves come in at the top and the left edge, drift down and to the right,
// sway, tip and turn over as they go, and are blown in again once they have left the window. Most of them are far
// off, behind the hall's screen, ring and signs (smaller, slower, a little darker); a few are close, in front of
// everything, larger and quicker. None of them can be pressed or catches a click. Only on the menu; nothing for a
// reader who asked for less motion, and nothing while the page is hidden.

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const narrow = matchMedia('(max-width: 599px)');
const KINDS = 12;
const rand = (a, b) => a + Math.random() * (b - a);

export function leavesOnMenu() {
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
      l.t += dt;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      const sway = Math.sin(l.t * l.w + l.ph);
      const x = l.x + sway * l.amp;
      const y = l.y + Math.cos(l.t * l.w * 2 + l.ph) * l.amp * 0.18;
      const tip = sway * 28 + l.t * l.spin * 20;                 // tips with the sway and slowly turns round
      const flip = Math.cos(l.t * l.w * 1.3 + l.ph);              // turning over: seen edge-on now and then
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
  let wait = 0;
  addEventListener('resize', () => { clearTimeout(wait); wait = setTimeout(() => { if (onMenu()) build(); }, 200); });
  document.addEventListener('visibilitychange', check);
  new MutationObserver(check).observe(document.body, { attributes: true, attributeFilter: ['data-view'] });
  check();
}
