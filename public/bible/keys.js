// The keyboard, in one place: which key is which ability, how the arrows walk a set of buttons, and whether the
// player is using the keyboard just now.
//
// Abilities sit under the left hand, in the order they stand on the deck:
//   Q W E   the three for myself       Oracle, Trace, Ironfist
//   A S D   the three for the others   Babel, Eclipse, Disarm
// A key is known by where it is on the keyboard (event.code), so Caps Lock and the language being typed do not
// matter. What is printed on that key differs on some keyboards (AZERTY has A where QWERTY has Q): where the browser
// can tell (navigator.keyboard, Chromium), the corner marks show the letter really printed there.
// The marks are only pictures (deck.css: .sk-key). Whether they are shown is the style sheet's business (a mouse
// and a wide enough window); whether a key works is decided here, and the two do not depend on each other.

export const SKILL_CODES = { KeyQ: 'book', KeyW: 'compass', KeyE: 'fist', KeyA: 'babel', KeyS: 'dark', KeyD: 'blank' };
const CODE_OF = Object.fromEntries(Object.entries(SKILL_CODES).map(([code, kind]) => [kind, code]));
const LABEL = { KeyQ: 'Q', KeyW: 'W', KeyE: 'E', KeyA: 'A', KeyS: 'S', KeyD: 'D' };

// the letter printed on the key that casts `kind`, and that key's code
export const keyLabel = (kind) => LABEL[CODE_OF[kind]] || '';
export const codeOf = (kind) => CODE_OF[kind] || '';
// is there a mouse (or a trackpad) here? What a phone or a tablet under a finger does not have: the marks and the
// line in an ability's note are for a desk
const fine = typeof matchMedia === 'function' ? matchMedia('(hover: hover) and (pointer: fine)') : null;
export const finePointer = () => !!fine && fine.matches;
// the corner mark for a skill's button
export const keycap = (kind) => (CODE_OF[kind] ? `<kbd class="sk-key" data-code="${CODE_OF[kind]}" aria-hidden="true">${LABEL[CODE_OF[kind]]}</kbd>` : '');

if (typeof navigator !== 'undefined' && navigator.keyboard && typeof navigator.keyboard.getLayoutMap === 'function') {
  navigator.keyboard.getLayoutMap().then((map) => {
    for (const code of Object.keys(LABEL)) {
      const ch = map.get(code);
      if (typeof ch === 'string' && /^\p{L}$/u.test(ch)) LABEL[code] = ch.toUpperCase();
    }
    for (const el of document.querySelectorAll('.sk-key[data-code]')) el.textContent = LABEL[el.dataset.code] || el.textContent;
    for (const el of document.querySelectorAll('[data-keyshort]')) el.setAttribute('aria-keyshortcuts', LABEL[el.dataset.keyshort] || '');
  }).catch(() => { /* the letters of a QWERTY keyboard stay */ });
}

// Is this key press an ability's? Gives its kind ('book', 'compass', ...) or null. Not while something is being
// typed (a field, the chat, an input method putting a word together), not with Ctrl / Alt / Cmd / Shift held (those
// are the browser's and the system's), and not while a sheet that stops the game is open.
export function skillOf(e) {
  const kind = SKILL_CODES[e.code];
  if (!kind || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.isComposing || e.keyCode === 229) return null;
  const el = e.target instanceof Element ? e.target : null;
  if (el && (el.isContentEditable || el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'))) return null;
  if (document.querySelector('dialog[open], .brief-veil, .qr-big')) return null;
  return kind;
}

// ---------- the arrows ----------
// The button that lies `dir` ('left', 'right', 'up', 'down') of `cur` among `els`, by where they are drawn, or null
// at an edge (the arrows stop there: they do not wrap). Left and right stay in the row; up and down go to the nearest
// row and, in it, to the button nearest across. Rows are found from the page as it is laid out now, so a tray that
// wrapped differently, a short last row, or buttons of different widths need nothing told.
export function neighbour(els, cur, dir) {
  if (!cur) return null;
  const c = cur.getBoundingClientRect();
  const cx = (c.left + c.right) / 2, cy = (c.top + c.bottom) / 2;
  const across = dir === 'left' || dir === 'right';
  let best = null, score = Infinity;
  for (const el of els) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;      // hidden
    const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    const shared = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);      // how much of their heights the two share
    const sameRow = shared > Math.min(c.height, r.height) / 2;
    if (across) {
      if (!sameRow) continue;
      const d = dir === 'left' ? cx - x : x - cx;
      if (d > 0.5 && d < score) { score = d; best = el; }
    } else {
      if (sameRow) continue;
      const d = dir === 'up' ? cy - y : y - cy;
      if (d <= 0.5) continue;
      const off = cx >= r.left && cx <= r.right ? 0 : Math.min(Math.abs(cx - r.left), Math.abs(cx - r.right));
      const s = Math.round(d) * 10000 + off;      // the nearest row first, then the nearest across
      if (s < score) { score = s; best = el; }
    }
  }
  return best;
}
export const dirOf = (key) => ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[key] || null);

// ---------- keyboard or pointer ----------
// What the player used last. Focus is only moved for them (to the next thing to choose, back to where they were
// after the deck is painted again) while it is the keyboard: someone using a mouse or a finger has no use for it.
let byKey = false;
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => { if (!e.metaKey && !e.ctrlKey && !e.altKey) byKey = true; }, true);
  document.addEventListener('pointerdown', () => { byKey = false; }, true);
}
export const usingKeys = () => byKey;
