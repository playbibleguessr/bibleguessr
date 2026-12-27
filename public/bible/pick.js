// The picker: how a verse is chosen, in solo and in the brawl alike.
//
// Three keys stand in the deck: the book, the chapter and the verse, each saying what has been chosen for it ("--"
// until something has). Pressing one opens a chooser over the deck, a tray of buttons: the sixty-six books in the
// colours of their eight sets (deck.css; the same colours the rod's track has), or the numbers of the chapters or the
// verses. Pressing a button there is the choice, and the chooser goes straight on to what is still to be chosen: the
// book's chapters come up once a book is pressed, the chapter's verses once a chapter is, with no key to press in
// between. It shuts when the verse is chosen (or its cross is pressed, or anywhere outside it), so the ring is in
// view whenever nothing is being looked for. To change a choice, press its key once more.
// The chooser never reaches over the big screen: the verse stays in view while a place for it is looked for. Where it
// holds more than it can show (a phone, the Psalms) it scrolls up and down, and an arrow at its foot says so; the
// books then have two keys at the chooser's head that go straight to the Old Testament and to the New.
//
//   const picker = createPicker({ root, bible, lang, t, sets, onChange });
//   picker.set({ sel, cat, catName, only })   paint the three keys. sel is { b, c, v } and is changed in place when
//                                something is chosen; cat is a set that was told (the Oracle: one of the eight, 0 to 7,
//                                as `sets` counts them) and catName its name: the book key says the name, and in its
//                                tray only that set's books keep their colour, the others are grey and cannot be
//                                pressed (the user, 2026-12-20); only: the book alone is asked for (the Iron Fist): the
//                                chapter's key and the verse's are shut, and nothing comes up after a book is chosen
//   picker.open(level)           'book' | 'chapter' | 'verse'
//   picker.close()
//   picker.isOpen
//   picker.key(event)            the keyboard: true if the key was the picker's
//   picker.refresh()             the language changed
// onChange(sel, level) is called once a choice has been made. t(word) gives 'book', 'chapter', 'verse', 'close',
// 'ot', 'nt' and 'ntLine'.
//   picker.level                 the level whose chooser is up, or null
//   picker.focusKey(k)           in the chooser that is up: the focus to the button whose data-k is k, if it can be pressed
// On the keyboard: B, C and V open the three choosers (so does Enter or Space on a key that has the focus). In one,
// the arrows walk the buttons as they are drawn (left and right along the row, up and down to the nearest button in
// the next row, stopping at the edges; a grey book is passed over), Home and End go to the first and the last, a
// number typed goes to that chapter or verse, Enter or Space chooses the button that has the focus (walking alone
// chooses nothing) and Esc shuts it. The buttons of a chooser are one stop for Tab (the one last walked to), and Tab
// stays inside the chooser while it is up. With no chooser up, the arrows walk the three keys and the punch.
import { sound, haptic, icon } from '/js/arcade.js';
import { SETS } from '/bible/rod.js';
import { neighbour, dirOf } from '/bible/keys.js';

const LEVELS = ['book', 'chapter', 'verse'];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = calm.matches;
calm.addEventListener('change', () => { reduced = calm.matches; });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const buzz = (kind) => { if (!navigator.userActivation || navigator.userActivation.hasBeenActive) haptic(kind); };

export function createPicker({ root, bible, lang, t, sets = SETS, onChange = () => {} }) {
  const books = bible.books;
  const zh = () => lang() === 'zh';
  const nameOf = (b) => (zh() ? books[b].zh : books[b].en);
  const setOf = (b) => sets[books[b].g] ?? 0;
  const oneChapter = (b) => books[b].ch.length === 1;
  const firstNew = Math.max(0, books.findIndex((bk) => bible.groups[bk.g] && bible.groups[bk.g].t === 1));      // Matthew
  let sel = { b: null, c: null, v: null };
  let cat = null;         // the set the Oracle told (0 to 7), or null
  let catName = '';       // and its name
  let only = false;       // the book alone is asked for: the other two keys are shut
  let open = null;        // the level whose chooser is up
  let sheet = null;
  let typed = '';         // the digits typed so far in a chooser of numbers
  let typedAt = 0;

  root.innerHTML = LEVELS.map((lv) => `<button class="pick" type="button" data-level="${lv}" data-blip="off" aria-haspopup="dialog" aria-expanded="false"><small></small><b></b>${icon('play', 12, 'pick-more')}</button>`).join('');
  const keyOf = (lv) => root.querySelector(`.pick[data-level="${lv}"]`);
  root.addEventListener('click', (e) => {
    const key = e.target.closest('.pick');
    if (!key || key.disabled) return;
    if (open === key.dataset.level) close(); else show(key.dataset.level);
  });

  // what there is to choose from at each level, as things stand
  const can = (lv) => (lv === 'book' ? true : only ? false : lv === 'chapter' ? sel.b !== null && !oneChapter(sel.b) : sel.c !== null);
  const valueOf = (lv) => (lv === 'book' ? (sel.b === null ? null : nameOf(sel.b)) : only ? null : lv === 'chapter' ? (sel.c === null ? null : String(sel.c)) : (sel.v === null ? null : String(sel.v)));
  // the key to press next: the first thing not chosen yet
  const nextOf = () => (sel.b === null ? 'book' : only ? null : sel.c === null ? 'chapter' : sel.v === null ? 'verse' : null);

  function paint(popped = null) {
    const next = nextOf();
    for (const lv of LEVELS) {
      const el = keyOf(lv);
      const val = valueOf(lv);
      const b = el.querySelector('b');
      const text = val ?? '--';
      el.querySelector('small').textContent = lv === 'book' && cat !== null && catName ? catName : t(lv);
      if (b.textContent !== text) {
        b.textContent = text;
        if (popped === lv && !reduced) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
      }
      el.classList.toggle('empty', val === null);
      el.classList.toggle('next', lv === next && can(lv));
      el.classList.toggle('gift', lv === 'book' && cat !== null);
      el.classList.toggle('off', only && lv !== 'book');
      el.disabled = !can(lv);
      el.setAttribute('aria-expanded', String(open === lv));
      el.setAttribute('aria-label', val === null ? t(lv) : `${t(lv)} ${val}`);
      if (lv === 'book') {
        const n = [...text].length;
        const at = zh() ? [4, 5] : [8, 11];
        el.dataset.len = n <= at[0] ? 'l' : n <= at[1] ? 'm' : 's';
        if (sel.b === null) el.style.removeProperty('--c'); else el.style.setProperty('--c', `var(--set-${setOf(sel.b)})`);
      }
    }
  }

  // ---------- the chooser ----------
  // A book's name on its button. The two longest Chinese names go on two lines; in English the number of a letter
  // stays with its name.
  function label(b) {
    const name = nameOf(b);
    if (zh()) return [...name].length > 5 ? `${esc(name.slice(0, -2))}<br>${esc(name.slice(-2))}` : esc(name);
    return esc(name.replace(/^(\d) /, '$1 '));
  }
  function buttons(lv) {
    if (lv === 'book') {
      // Between Malachi and Matthew a bar runs the whole width of the tray with the New Testament's name on it, so
      // the place where one ends and the other begins is seen going by as the tray is scrolled.
      // (a set the Oracle told: every other set's books are grey and cannot be pressed)
      const bar = `<p class="ch-div" role="separator" aria-label="${esc(t('ntLine'))}"><span>${esc(t('ntLine'))}</span></p>`;
      return books.map((bk, b) => {
        const n = [...nameOf(b)].length;
        const len = zh() ? (n > 4 ? 's' : 'l') : (n > 11 ? 's' : n > 8 ? 'm' : 'l');      // how large its name can be written
        const off = cat !== null && setOf(b) !== cat;
        return `${b === firstNew ? bar : ''}<button class="ch-key${off ? ' dim' : ''}" type="button" tabindex="-1" data-k="${b}" data-len="${len}" data-blip="off" style="--c:var(--set-${setOf(b)})" aria-pressed="${sel.b === b}"${off ? ' disabled' : ''}>${label(b)}</button>`;
      }).join('');
    }
    const n = lv === 'chapter' ? books[sel.b].ch.length : books[sel.b].ch[sel.c - 1];
    const now = lv === 'chapter' ? sel.c : sel.v;
    let out = '';
    for (let k = 1; k <= n; k++) out += `<button class="ch-key num" type="button" tabindex="-1" data-k="${k - 1}" data-blip="off" aria-pressed="${now === k}">${k}</button>`;
    return out;
  }
  // what the chooser is for, with what has been chosen so far before it: "Genesis 12 › Verse"
  function title(lv) {
    const so = lv === 'book' ? '' : lv === 'chapter' ? nameOf(sel.b) : (oneChapter(sel.b) ? nameOf(sel.b) : `${nameOf(sel.b)} ${sel.c}`);
    return `${so ? `<span>${esc(so)}</span>${icon('back', 12, 'sep')}` : ''}<b>${esc(t(lv))}</b>`;
  }
  // The chooser stands over the deck and as far up as the foot of the big screen, and is no taller than it needs to
  // be (never shorter than the deck, which it covers).
  function place() {
    const deck = root.closest('.deck') || root;
    const r = deck.getBoundingClientRect();
    const screen = document.querySelector('#stage .jumbo');
    const roof = screen ? screen.getBoundingClientRect().bottom + 8 : r.top - innerHeight * 0.4;
    const top = Math.max(8, Math.min(roof, r.top));
    sheet.style.left = `${r.left}px`;
    sheet.style.width = `${r.width}px`;
    sheet.style.bottom = `${Math.max(0, innerHeight - r.bottom)}px`;
    sheet.style.minHeight = `${r.height}px`;
    sheet.style.maxHeight = `${Math.max(r.height, r.bottom - top)}px`;
  }
  const body = () => sheet.querySelector('.ch-body');
  // as it scrolls: is there more below, and which Testament is in view
  const more = () => {
    if (!sheet) return;
    const el = body();
    sheet.querySelector('.ch-more').hidden = el.scrollHeight - el.clientHeight - el.scrollTop < 6;
    const jump = sheet.querySelector('.ch-jump');
    if (!jump) return;
    jump.hidden = el.scrollHeight <= el.clientHeight + 4;
    const mark = sheet.querySelector('.ch-div');
    const inNew = !!mark && el.scrollTop + el.clientHeight / 2 >= mark.offsetTop;
    jump.children[0].setAttribute('aria-pressed', String(!inNew));
    jump.children[1].setAttribute('aria-pressed', String(inNew));
  };
  // `follow`: it comes up by itself after a choice in the one before it, in the same place, so it does not step in
  // again and makes no sound of its own
  function show(lv, follow = false) {
    if (!can(lv)) return false;
    shut();
    open = lv;
    typed = '';
    sheet = document.createElement('section');
    sheet.className = follow ? 'chooser console follow' : 'chooser console';
    sheet.dataset.level = lv;
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', t(lv));
    if (lv !== 'book') sheet.style.setProperty('--c', `var(--set-${setOf(sel.b)})`);
    sheet.innerHTML = `
      <header class="ch-head"><p class="ch-title">${title(lv)}</p>${lv === 'book' ? `<div class="ch-jump" hidden><button type="button" data-to="0" data-blip="off">${esc(t('ot'))}</button><button type="button" data-to="${firstNew}" data-blip="off">${esc(t('nt'))}</button></div>` : ''}<button class="ch-close" type="button" aria-label="${esc(t('close'))}">${icon('cross', 18)}</button></header>
      <div class="ch-body"><div class="ch-grid">${buttons(lv)}</div></div>
      <i class="ch-more" aria-hidden="true" hidden>${icon('play', 12)}</i>`;
    document.body.append(sheet);
    place();
    // an English name too long for its button even so is written short (1 Thess)
    if (lv === 'book' && !zh()) for (const el of sheet.querySelectorAll('.ch-key')) if (el.scrollWidth > el.clientWidth) el.textContent = books[Number(el.dataset.k)].se;
    sheet.querySelector('.ch-close').addEventListener('click', () => close());
    sheet.querySelector('.ch-grid').addEventListener('click', (e) => { const b = e.target.closest('.ch-key'); if (b) choose(Number(b.dataset.k)); });
    // one stop for Tab among the buttons: the one that has the focus (however it came by it)
    sheet.querySelector('.ch-grid').addEventListener('focusin', (e) => { const b = e.target.closest('.ch-key'); if (b) rove(b); });
    body().addEventListener('scroll', more, { passive: true });
    const jump = sheet.querySelector('.ch-jump');
    if (jump) jump.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      // the New Testament starts at its bar, which comes to the top of the tray
      const to = b && (Number(b.dataset.to) === firstNew ? sheet.querySelector('.ch-div') : sheet.querySelector(`.ch-key[data-k="${b.dataset.to}"]`));
      if (!to) return;
      body().scrollTop = Math.max(0, to.offsetTop - 8);
      sound.play('move');
      buzz('tap');
    });
    // what is chosen already is in view, and has the focus (the first button that can be pressed, if nothing is)
    const cur = sheet.querySelector('.ch-key[aria-pressed="true"]:not(:disabled)') || sheet.querySelector('.ch-key:not(:disabled)');
    if (cur) {
      const el = body();
      el.scrollTop = Math.max(0, cur.offsetTop - (el.clientHeight - cur.offsetHeight) / 2);
      rove(cur);
      cur.focus({ preventScroll: true });
    }
    more();
    document.addEventListener('pointerdown', outside, true);
    trayW = window.innerWidth;
    window.addEventListener('resize', shutNow);
    if (!follow) { sound.play('zoomIn'); buzz('tap'); }
    paint();
    return true;
  }
  // the one button of the chooser that Tab stops at
  function rove(to) {
    if (!sheet) return;
    for (const el of sheet.querySelectorAll('.ch-key[tabindex="0"]')) if (el !== to) el.tabIndex = -1;
    if (to) to.tabIndex = 0;
  }
  // a press anywhere else shuts it. The press itself still counts where it fell (a rival in the ring is still aimed at)
  function outside(e) {
    if (!sheet || sheet.contains(e.target) || root.contains(e.target)) return;
    close();
  }
  function shut() {
    if (!sheet) return false;
    document.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('resize', shutNow);
    sheet.remove();
    sheet = null;
    open = null;
    return true;
  }
  // (a phone's address bar sliding away is a "resize" too: the tray stays open unless the page's width changed)
  let trayW = 0;
  const shutNow = (e) => { if (e && e.type === 'resize' && window.innerWidth === trayW) return; if (shut()) paint(); };
  function close(back = true) {
    const lv = open;
    if (!shut()) return false;
    if (back) { sound.play('zoomOut'); const key = keyOf(lv); if (key && root.isConnected && !key.disabled) key.focus({ preventScroll: true }); }
    paint();
    return true;
  }
  function choose(k) {
    const lv = open;
    if (!lv) return;
    if (lv === 'book') {
      if (sel.b !== k) { sel.b = k; sel.c = oneChapter(k) && !only ? 1 : null; sel.v = null; }
    } else if (lv === 'chapter') {
      if (sel.c !== k + 1) { sel.c = k + 1; sel.v = null; }
    } else sel.v = k + 1;
    shut();
    sound.play(lv === 'book' ? 'pickBook' : 'pickNum');
    buzz('tap');
    paint(lv);
    // What is still to be chosen comes up by itself: the chapters after a book, the verses after a chapter (or after
    // a book of one chapter). With nothing left, the caller gives the focus to the punch.
    const next = nextOf();
    const on = lv !== 'verse' && next && next !== 'book' && root.isConnected && can(next);
    if (on) show(next, true);
    else if (next && root.isConnected) keyOf(next).focus({ preventScroll: true });
    onChange(sel, lv);
  }

  // ---------- the keyboard ----------
  function key(e) {
    const k = e.key;
    if (!sheet) {
      // the arrows walk the three keys and the punch under them, as they are drawn
      const dir = dirOf(k);
      const deck = root.closest('.deck') || root;
      const at = document.activeElement;
      if (dir && at && deck.contains(at) && at.matches('.pick, .key-go') && !root.closest('[inert]')) {
        const to = neighbour([...deck.querySelectorAll('.pick:not(:disabled), .key-go:not(:disabled)')], at, dir);
        if (to) to.focus({ preventScroll: true });
        return true;
      }
      if (e.repeat) return false;      // a key held down opens nothing again
      const lv = { b: 'book', c: 'chapter', v: 'verse' }[k.toLowerCase()];
      if (lv && root.isConnected && !root.closest('[inert]')) return show(lv);
      return false;
    }
    if (k === 'Escape') { close(); return true; }
    const keys = [...sheet.querySelectorAll('.ch-key:not(:disabled)')];      // (a grey book is passed over)
    const inGrid = keys.includes(document.activeElement);
    const cur = inGrid ? document.activeElement : sheet.querySelector('.ch-key[tabindex="0"]:not(:disabled)') || keys[0];
    const go = (el) => { if (el) { if (el !== document.activeElement) sound.play('step'); el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); more(); } return true; };
    // Tab stays in the chooser while it is up: its buttons (one stop), the two Testament keys where they show, the cross
    if (k === 'Tab') {
      const stops = [...sheet.querySelectorAll('.ch-jump:not([hidden]) button, .ch-close')];
      if (cur) stops.push(cur);
      const order = stops.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      const i = order.indexOf(document.activeElement);
      const to = order[(i < 0 ? 0 : i + (e.shiftKey ? -1 : 1) + order.length) % order.length];
      if (to) to.focus({ preventScroll: true });
      return true;
    }
    if (/^\d$/.test(k) && open !== 'book') {
      if (e.repeat) return true;      // a digit held down is one digit
      const now = performance.now();
      typed = now - typedAt < 900 ? typed + k : k;
      typedAt = now;
      let n = Number(typed);
      if (n < 1 || n > keys.length) { typed = k; n = Number(k); }
      if (n >= 1 && n <= keys.length) go(keys[n - 1]);
      return true;
    }
    if (k === 'Home') return go(keys[0]);
    if (k === 'End') return go(keys[keys.length - 1]);
    const dir = dirOf(k);
    if (!dir) return k.length === 1 && k !== ' ';      // a letter or a number is nobody else's while it is up (Space is the focused button's own press)
    // from the cross or a Testament key, an arrow comes back to the buttons
    if (!inGrid) return go(cur);
    // The arrows go by where the buttons are drawn, not by a count of columns: the bar between the Testaments leaves
    // the row before it short, and a phone wraps the tray differently from a wide screen. At an edge they stop.
    return go(neighbour(keys, cur, dir));
  }

  paint();
  return {
    set(to) { sel = to.sel; cat = Number.isInteger(to.cat) ? to.cat : null; catName = to.catName || ''; only = !!to.only; if (open && !can(open)) shut(); paint(); },
    open: show,
    close,
    key,
    refresh() { const lv = open; shut(); paint(); if (lv) show(lv); },
    get isOpen() { return !!sheet; },
    get level() { return open; },
    focusKey(k) { const el = sheet && k !== null && k !== undefined ? sheet.querySelector(`.ch-key[data-k="${Number(k)}"]:not(:disabled)`) : null; if (el) { el.focus({ preventScroll: true }); el.scrollIntoView({ block: 'nearest' }); more(); } return !!el; },
  };
}
