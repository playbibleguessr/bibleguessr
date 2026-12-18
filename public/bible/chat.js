// The room's chat (2026-12-14).
//
// A line typed by anyone in a room goes to the server, which tidies it and hands it to everyone in the room, the
// speaker included ('chat' in server.js; nothing is kept there). Here it shows twice:
//   - as a line in the dock at the foot of the hall: on a wide screen the dock is always there (a field to type
//     in, the last lines over it); on a phone it is one key, which opens the field and the lines;
//   - as a speech bubble over the speaker's animal. The room's ring and the brawl's ring are both made of
//     .ft[data-id] (hall.js, brawl.js), so one bubble does for both, and it is hung again by itself whenever a
//     ring is drawn anew.
// A bubble never covers the glass of the big screen (the verse must stay readable, and a bubble that could cover
// it would be a way to spoil a rival's round): where there is no room over the name it slides down over the
// speaker's own name and bars instead. Text is only ever written as text, never as markup.
import { icon } from '/js/arcade.js';

const MAX = 60;            // characters in one line: CHAT_MAX in server.js
const KEEP = 40;           // lines kept in the dock
const FRESH_MS = 6000;     // a phone with the dock shut shows the newest line this long
const STAY_MS = 16000;     // a wide screen with the field not in use shows a line this long
const BURST = 4;           // lines in a row, then one more every EVERY_MS: the server's own limit (CHAT_BURST and
const EVERY_MS = 1700;     // CHAT_EVERY_MS in server.js), counted a little slower here so that the page stops a line before the server would drop it
const SAY_MS = [2600, 70, 6500];      // a bubble stays this long, plus this for each character, and never longer than this

const tidy = (raw) => Array.from(String(raw ?? '').replace(/\s+/g, ' ').trim()).slice(0, MAX).join('');

// stage: the hall's own box (the dock is hung in it) · ring: where the fighters are drawn · t: the words ·
// send(text): give the line to the room; false when there is no line to the room just now
export function createChat({ stage, ring, t, send }) {
  const el = document.createElement('div');
  el.className = 'chat';
  el.id = 'chat';
  el.hidden = true;
  el.innerHTML = `
    <div class="chat-log" id="chat-log" role="log" aria-live="polite"></div>
    <form class="chat-bar" id="chat-bar" autocomplete="off" novalidate>
      <button class="chat-key" id="chat-key" type="button" aria-expanded="false" aria-controls="chat-in">${icon('chat', 24)}<i class="chat-dot" aria-hidden="true"></i></button>
      <input class="chat-in" id="chat-in" type="text" maxlength="${MAX}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send">
      <button class="chat-send" id="chat-send" type="submit">${icon('play', 18)}</button>
    </form>`;
  stage.appendChild(el);
  const log = el.querySelector('#chat-log');
  const bar = el.querySelector('#chat-bar');
  const key = el.querySelector('#chat-key');
  const field = el.querySelector('#chat-in');
  const sendKey = el.querySelector('#chat-send');

  let open = false;
  let credit = BURST;
  let creditAt = Date.now();
  let shutting = 0;

  function words() {
    key.setAttribute('aria-label', t('chat'));
    field.setAttribute('aria-label', t('chat'));
    field.placeholder = t('chatPh');
    sendKey.setAttribute('aria-label', t('chatSend'));
    log.setAttribute('aria-label', t('chat'));
  }
  words();

  // The lines never stand on the big screen: the verse (or the room's number) stays whole, whatever is said and
  // however far the screen was let down for a long verse. --room is the height left between the screen's frame and
  // the foot of the lines; where the screen is not over the dock at all, there is no limit but the dock's own.
  // And where the screen is let all the way down to the dock itself (the longest verses on the smallest phones),
  // the dock steps aside for as long as that verse is up, unless it is being typed in just then.
  let fitting = 0;
  function fit() {
    let room = '';
    let clash = false;
    const screen = ring.querySelector('.jumbo');
    if (screen && !el.hidden) {
      const s = screen.getBoundingClientRect();
      const k = bar.getBoundingClientRect();
      clash = s.height > 0 && s.bottom > k.top + 2 && s.right > k.left + 2 && s.left < k.right - 2;
      const l = log.getBoundingClientRect();
      const d = el.getBoundingClientRect();
      const top = bar.getBoundingClientRect().top;
      // the lines stand over the bar, or (a phone, the dock shut) one line lies beside the key
      const foot = l.bottom <= top + 1 ? top - 4 : d.bottom;
      if (s.height && s.right > d.left && s.left < d.right) room = `${Math.max(0, Math.floor(foot - s.bottom - 4))}px`;
    }
    el.classList.toggle('aside', clash && !open);
    if (el.style.getPropertyValue('--room') !== room) {
      if (room) el.style.setProperty('--room', room); else el.style.removeProperty('--room');
      log.scrollTop = log.scrollHeight;
    }
  }
  // the screen changes under the lines (a verse comes, a long one lets it down): look again while any line shows
  function watch() {
    fit();
    if (fitting) return;
    fitting = setInterval(() => {
      if (el.hidden || (!open && !log.querySelector('.chat-line:not(.old)'))) { clearInterval(fitting); fitting = 0; return; }
      fit();
    }, 250);
  }

  function setOpen(next) {
    clearTimeout(shutting);
    if (open === next) return;
    open = next;
    el.classList.toggle('open', open);
    key.setAttribute('aria-expanded', String(open));
    if (open) el.classList.remove('unread');
    watch();
    log.scrollTop = log.scrollHeight;
  }

  function submit() {
    const text = tidy(field.value);
    if (!text) { field.value = ''; return; }
    const now = Date.now();
    credit = Math.min(BURST, credit + (now - creditAt) / EVERY_MS);
    creditAt = now;
    // too many lines too fast, or no line to the room just now: the bar shakes its head and the words stay in the field
    if (credit < 1 || !send(text)) { bar.classList.remove('no'); void bar.offsetWidth; bar.classList.add('no'); return; }
    credit -= 1;
    field.value = '';
  }

  key.addEventListener('click', () => {
    if (open) { field.blur(); setOpen(false); return; }
    setOpen(true);
    field.focus({ preventScroll: false });
  });
  field.addEventListener('focus', () => setOpen(true));
  // leaving the field shuts the dock, unless the finger only went to the send key
  field.addEventListener('blur', () => { clearTimeout(shutting); shutting = setTimeout(() => { if (!el.contains(document.activeElement)) setOpen(false); }, 160); });
  bar.addEventListener('submit', (e) => { e.preventDefault(); submit(); field.focus({ preventScroll: true }); });
  field.addEventListener('keydown', (e) => {
    // Enter sends, except the Enter that only settles a word being typed in pieces (Chinese): Safari reports that
    // one with key code 229 and isComposing already false
    if (e.key === 'Enter') { e.preventDefault(); if (!e.isComposing && e.keyCode !== 229) submit(); return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); field.blur(); setOpen(false); }
  });

  // ---------- bubbles ----------
  const live = new Map();       // player id -> { el, at, until, dx, dy }
  let placer = 0;
  const ftOf = (id) => (id ? ring.querySelector(`.ft[data-id="${CSS.escape(id)}"]`) : null);

  // Keep a bubble inside the arena (the arena clips at its sides) and off the glass of the big screen.
  function place(rec) {
    const b = rec.el;
    const ft = b.parentElement;
    const arena = ft && ft.closest('.arena');
    if (!arena) return;
    const f = ft.getBoundingClientRect();
    const a = arena.getBoundingClientRect();
    const w = b.offsetWidth, h = b.offsetHeight;
    const left = f.left + f.width / 2 - w / 2;
    const top = f.top - 8 - h;
    let dx = 0;
    if (left < a.left + 4) dx = a.left + 4 - left;
    else if (left + w > a.right - 4) dx = a.right - 4 - (left + w);
    let dy = 0;
    const glass = arena.querySelector('.jumbo-glass');
    if (glass) {
      const g = glass.getBoundingClientRect();
      if (g.width && left + dx < g.right && left + dx + w > g.left && top < g.bottom + 2) dy = Math.min(g.bottom + 2 - top, f.height);
    }
    dx = Math.round(dx); dy = Math.round(dy);
    // --say-x / --say-y, not --dx / --dy: a fighter's own --dx and --dy are how far its last punch ran (brawl.js),
    // and a bubble that had none of its own took those, so it hung beside its speaker after every punch
    if (dx !== rec.dx) { rec.dx = dx; b.style.setProperty('--say-x', `${dx}px`); }
    if (dy !== rec.dy) { rec.dy = dy; b.style.setProperty('--say-y', `${dy}px`); }
  }
  function hang(rec, id) {
    const ft = ftOf(id);
    if (!ft) return false;
    ft.appendChild(rec.el);
    place(rec);
    return true;
  }
  function drop(id) {
    const rec = live.get(id);
    if (!rec) return;
    clearTimeout(rec.timer);
    rec.el.remove();
    live.delete(id);
    if (!live.size) { clearInterval(placer); placer = 0; }
  }
  function bubble(id, text) {
    if (!id) return;
    drop(id);
    const b = document.createElement('p');
    b.className = 'ft-say';
    const s = document.createElement('span');
    s.textContent = text;
    b.appendChild(s);
    const stay = Math.min(SAY_MS[2], SAY_MS[0] + SAY_MS[1] * Array.from(text).length);
    b.style.setProperty('--say-x', '0px');
    b.style.setProperty('--say-y', '0px');
    const rec = { el: b, dx: 0, dy: 0, timer: 0 };
    live.set(id, rec);
    hang(rec, id);
    rec.timer = setTimeout(() => {
      b.classList.add('out');
      rec.timer = setTimeout(() => { if (live.get(id) === rec) drop(id); }, 180);
    }, stay);
    // fighters walk about in the room, and the big screen can grow under a long verse: keep the bubbles placed
    if (!placer) placer = setInterval(() => { for (const r of live.values()) if (r.el.isConnected) place(r); }, 160);
  }
  // a ring drawn anew has lost its bubbles: hang the live ones again (without their entrance)
  // (and the big screen may have changed under the dock: a verse came or went)
  let restaging = false;
  new MutationObserver(() => {
    if (restaging || el.hidden) return;
    restaging = true;
    requestAnimationFrame(() => {
      restaging = false;
      for (const [id, rec] of live) if (!rec.el.isConnected) { rec.el.classList.add('still'); hang(rec, id); }
      fit();
    });
  }).observe(ring, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] });

  // ---------- a line arrives ----------
  // who: { id: the player's id (for the bubble), name, me: it is my own line }
  function hear(who, raw) {
    const text = tidy(raw);
    if (!text || el.hidden) return;
    const stuck = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    const p = document.createElement('p');
    p.className = `chat-line${who.me ? ' me' : ''}`;
    const b = document.createElement('b');
    b.textContent = who.name || '?';
    const s = document.createElement('span');
    s.textContent = text;
    p.append(b, s);
    log.appendChild(p);
    while (log.children.length > KEEP) log.firstElementChild.remove();
    setTimeout(() => p.classList.add('aged'), FRESH_MS);
    setTimeout(() => p.classList.add('old'), STAY_MS);
    watch();
    if (stuck || who.me || !open) log.scrollTop = log.scrollHeight;
    if (!open && !who.me) el.classList.add('unread');
    bubble(who.id, text);
  }

  // a line from the game itself (muted: what was typed was not passed on), no name, no bubble; the bar shakes its head
  function notice(text) {
    if (el.hidden || !text) return;
    const p = document.createElement('p');
    p.className = 'chat-line sys';
    const s = document.createElement('span');
    s.textContent = String(text);
    p.appendChild(s);
    log.appendChild(p);
    while (log.children.length > KEEP) log.firstElementChild.remove();
    setTimeout(() => p.classList.add('aged'), FRESH_MS);
    setTimeout(() => p.classList.add('old'), STAY_MS);
    watch();
    log.scrollTop = log.scrollHeight;
    bar.classList.remove('no'); void bar.offsetWidth; bar.classList.add('no');
  }

  // on: there is a room. Off, the dock goes and everything said is forgotten.
  function show(on) {
    if (on) { if (el.hidden) { el.hidden = false; words(); } return; }
    if (el.hidden) return;
    if (el.contains(document.activeElement)) document.activeElement.blur();
    setOpen(false);
    el.hidden = true;
    clearInterval(fitting); fitting = 0;
    el.style.removeProperty('--room');
    el.classList.remove('aside');
    el.classList.remove('unread');
    log.textContent = '';
    field.value = '';
    for (const id of [...live.keys()]) drop(id);
  }

  return { hear, notice, show, words, get open() { return open; } };
}
