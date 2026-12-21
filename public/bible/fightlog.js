// The fight log (2026-12-20, the user's request).
//
// At the foot of the arena on the right, over the deck's top right corner, as the chat dock stands on the left: a
// line for every skill somebody uses ("电脑 1 使用了 天启") and for every punch that lands ("电脑 1 重击了 电脑 2
// -23"), told as it happens. A punch that misses is not told. The newest line is at the foot; a few are kept. Only on
// a wide screen (a phone has no room beside the ring: hall.css hides it there).
// Like the chat it never stands on the glass of the big screen (the verse must stay readable): when the screen
// comes down for a long verse, the oldest lines step aside. A name is only ever written as text, never as markup.

const KEEP = 5;            // lines kept
const LOOK_MS = 300;       // while it shows, how often it looks again at where the big screen's glass ends

// stage: the hall's own box (the log is hung in it, as the chat dock is) · ring: where the arena is drawn
export function createFightLog({ stage, ring }) {
  const el = document.createElement('div');
  el.className = 'fight-log';
  el.id = 'fight-log';
  el.hidden = true;
  el.setAttribute('role', 'log');
  el.setAttribute('aria-live', 'off');      // it moves fast in a fight: read on request, not spoken over the round
  stage.appendChild(el);
  let looking = 0;

  // keep off the glass: the oldest lines step aside while the log would reach it
  function fit() {
    if (el.hidden) return;
    const lines = [...el.children];
    for (const l of lines) l.classList.remove('cut');
    const glass = ring.querySelector('.jumbo-glass');
    if (!glass) return;
    const g = glass.getBoundingClientRect();
    if (!g.height) return;
    const box = el.getBoundingClientRect();
    if (box.right < g.left || box.left > g.right) return;
    for (const l of lines) {
      if (el.getBoundingClientRect().top >= g.bottom + 4) break;
      if (l === lines[lines.length - 1]) break;      // the newest line always stays
      l.classList.add('cut');
    }
  }

  // pattern: the words, with {a} (who did it), {b} (who it was done to) and {s} (the skill) in their places
  // vars: { a: { text, me }, b: { text, me }, s: { text, icon (markup this page made itself), foe }, n: damage }
  function add(pattern, vars = {}) {
    if (el.hidden || typeof pattern !== 'string') return;
    const p = document.createElement('p');
    p.className = 'fl-line';
    for (const bit of pattern.split(/(\{[abs]\})/)) {
      if (!bit) continue;
      const k = /^\{([abs])\}$/.exec(bit);
      if (!k) { p.append(document.createTextNode(bit)); continue; }
      const v = vars[k[1]];
      if (!v) continue;
      const s = document.createElement('b');
      if (k[1] === 's') {
        s.className = `fl-sk${v.foe ? ' foe' : ''}`;
        if (v.icon) s.insertAdjacentHTML('afterbegin', v.icon);
        s.append(document.createTextNode(String(v.text || '')));
      } else {
        s.className = `fl-who${v.me ? ' me' : ''}`;
        s.textContent = String(v.text || '?');
      }
      p.append(s);
    }
    if (Number.isFinite(vars.n) && vars.n > 0) {
      const n = document.createElement('i');
      n.className = 'fl-dmg num';
      n.textContent = `-${Math.round(vars.n)}`;
      p.append(n);
    }
    el.append(p);
    while (el.children.length > KEEP) el.firstElementChild.remove();
    fit();
  }

  function clear() { el.textContent = ''; }

  // on: a fight is being played (label: what the log is called, for a screen reader)
  function show(on, label = '') {
    if (label) el.setAttribute('aria-label', label);
    if (on === !el.hidden) return;
    el.hidden = !on;
    clearInterval(looking);
    looking = 0;
    if (on) { looking = setInterval(fit, LOOK_MS); fit(); } else clear();
  }

  return { add, clear, show };
}
