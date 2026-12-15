// Outlier (shown to players as "Deep Cut"). Answer a question with something true that few people would say:
// the rarer, the more it is worth.
//
//   Solo         a run of questions, one answer each. Every answer that counts pours its points into the energy
//                bar (10 for what everyone says, up to 100 for what almost nobody would) and feeds your creature.
//   Multiplayer  a battle of sea creatures, everyone for themselves. Each player is a creature with HP and mana.
//                A question comes up and the players answer it in turn; nobody may repeat an answer. A valid
//                answer adds mana (the rarer, the more) and a full bar evolves the creature. Whoever cannot
//                answer is out for that question; the last one in attacks all the others. The last creature
//                with HP left wins. The host's browser runs the game (see "the host's side" below); everyone
//                else draws what the host broadcasts.
//
// The rules that are not screens (tiers, the question bank, the judge) are in judge.js; the connection is net.js;
// the words are words.js; the pictures are art.js; the look is /css/arcade.css plus outlier.css.
import { icon, avatar, typeOut, countTo, barTools, sound, haptic, getLang, playerName, swapMenu, wireSwap, followRoom, arrival, ditherBehind, themeVar, medal, trophy } from '/js/arcade.js';
import { openRoom, warm } from '/outlier/net.js';
import { lifeBehind } from '/js/life.js';
import { T, RANKS, CUTE, FORMS } from '/outlier/words.js';
import { TIERS, TOP, SETS, pointsFor, store, normalize, cleanText, loadBank, questionById, hasBible, poolOf, judge, answerLang, nameIn, reasonIn, otherIn } from '/outlier/judge.js';
import { spriteSrc, spriteHTML, bubbleSrc, koSrc, mountArena, BOX } from '/outlier/art.js';

// ---------- the rules ----------
const ROUND_CHOICES = [3, 5, 7, 10, 15, 20, 30, 0];   // questions in a solo game; 0 = every question in the set
const SECOND_CHOICES = [10, 15, 20, 30, 45, 60, 0];   // seconds for each; 0 = no limit
const LEVEL = 1000;                                   // with every question in play, the bar is 1000 points and fills over and over
const RANK_AT = [0, 0, 15, 27.5, 45, 67.5, 90];       // the share of the possible points (%) a rank starts above
const MAX_PLAYERS = 8;
// The creatures. Everyone goes through the same five forms (named in words.js FORMS, drawn in art.js).
const MANA_GAIN = TIERS.map((x) => (x ? x.pts : 0));  // mana for a valid answer of tier 1..6: the tier's points, 10/20/35/55/80/100
const MANA_NEED = [60, 90, 120, 150];                 // mana to leave level 1, 2, 3, 4; what is over carries into the next bar
const TOP_LV = MANA_NEED.length + 1;                  // level 5: the bar stays full
const ATK_BASE = [14, 18, 23, 29, 36];                // an attack takes this much, by the attacker's level ...
const GUARD = [1, 0.9, 0.8, 0.7, 0.6];                // ... times this, by the level of the one it hits (then rounded)
const HP_START = 100;                                 // HP each, unless the host sets another
const HP_MIN = 60, HP_MAX = 200, HP_STEP = 20;        // what the host's slider offers
const READ_MS = 2500;      // a new question: this long to read it before the first clock starts
const GRACE_MS = 400;      // an answer sent on the last tick still arrives
const GONE_MS = 5000;      // someone who drops out on their turn has this long to come back
const FAINT_MS = 900;      // someone has gone out for the question: this long before the next clock starts
const ATK_MS = 5000;       // how long the attack that ends a question (and the answers nobody gave) stays up
const HOLD_MS = 15000;     // everyone else has gone: wait this long for them
const EVO_MS = 380;        // on screen: a full mana bar is shown this long before the creature changes
const FLY_MS = 480;        // on screen: how long a bubble takes to reach its target
const PID_RE = /^[a-z0-9]{8}$/;

// Feed a creature (anything with lv and mana) the mana of one answer. Returns how many times it evolved.
function feed(c, gain) {
  let ups = 0;
  if (c.lv < TOP_LV) c.mana += Math.max(0, gain);
  while (c.lv < TOP_LV && c.mana >= MANA_NEED[c.lv - 1]) { c.mana -= MANA_NEED[c.lv - 1]; c.lv += 1; ups += 1; }
  if (c.lv >= TOP_LV) c.mana = 0;
  return ups;
}
// what an attack by a creature of one level takes off a creature of another
const damage = (atkLv, defLv) => Math.round(ATK_BASE[atkLv - 1] * GUARD[defLv - 1]);
// how full a mana bar is, 0 to 100
const manaPct = (lv, mana) => (lv >= TOP_LV ? 100 : Math.min(100, Math.max(0, (mana / MANA_NEED[lv - 1]) * 100)));

// ---------- small helpers ----------
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
const bytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
// a starting HP the slider can show: 60 to 200 in steps of 20
const tidyHp = (v) => (Number(v) > 0 ? clamp(Math.round(Number(v) / HP_STEP) * HP_STEP, HP_MIN, HP_MAX) : HP_START);
const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
const root = document.documentElement;
const app = document.getElementById('app');
// A name as it goes into the host's list: nothing that is not a printed character, and at most 14 of them.
function cleanName(s) {
  let out = '';
  for (const ch of String(s ?? '').normalize('NFC').trim()) {
    const c = ch.codePointAt(0);
    if (c < 32 || (c >= 127 && c < 160) || (c >= 0x200B && c <= 0x200F) || (c >= 0x2028 && c <= 0x202E) || (c >= 0xD800 && c <= 0xDFFF)) continue;
    if (out.length + ch.length > 14) break;
    out += ch;
  }
  return out.trim();
}
// swap an element's insides only when they have changed (so nothing that is animating starts again)
function setHTML(el, html) {
  if (!el || el.__html === html) return false;
  el.__html = html;
  el.innerHTML = html;
  return true;
}
function shake(el) {
  if (!el) return;
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 320);
}
const DOTS = '<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>';
// the question: typed out when it is new, simply there otherwise
let saying = null;
function say(el, text, typed) {
  if (saying) saying.skip();
  saying = null;
  el.style.minHeight = '';
  el.textContent = text;
  el.classList.remove('caret');
  if (!typed) return;
  el.style.minHeight = `${el.offsetHeight}px`;      // the box is its full size from the first letter: nothing under it moves
  const mine = saying = typeOut(el, text, { cps: 70, blip: false });
  mine.done.then(() => { if (saying === mine) saying = null; });
}

// ---------- words ----------
let lang = getLang();
const t = (key, vars = {}) => String(T[lang][key] ?? T.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const tierName = (k) => (TIERS[k] ? TIERS[k][lang] : '');
const formName = (lv) => (FORMS[lang] || FORMS.en)[clamp(int(lv), 1, TOP_LV) - 1];
const qText = (q) => (lang === 'en' && q.en ? q.en : q.prompt);
const SET_KEY = { [SETS[0]]: 'set_all', [SETS[1]]: 'set_bible', [SETS[2]]: 'set_nobible' };
const ERR_KEY = { rate_limited: 'e_rate', refused: 'e_refused', sampling_disabled: 'e_off', invalid_json: 'e_mumble', empty_completion: 'e_mumble' };
const errText = (code) => t(ERR_KEY[code] || 'e_net');

// ---------- what is remembered ----------
// The same keys the game used before it was redrawn, so nobody loses a best score or a name.
const saved = store.get('lengmen-ai', {}) || {};
const cfg = {
  pool: SETS.includes(saved.pool) ? saved.pool : 'all',
  rounds: ROUND_CHOICES.includes(saved.rounds) ? saved.rounds : 7,
  seconds: SECOND_CHOICES.includes(saved.seconds) ? saved.seconds : 20,
  hp: tidyHp(saved.hp),                               // multiplayer: HP each
  turn: clamp(int(saved.turn) || 10, 5, 20),          // multiplayer: seconds a turn
};
let best = Math.max(0, Number(saved.best) || 0);
const save = () => { const { lives, ...old } = store.get('lengmen-ai', {}) || {}; store.set('lengmen-ai', { ...old, ...cfg, best }); };
// the best score of this week (it starts again every Monday)
const weekStart = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};
const weekBest = () => { const w = store.get('lengmen-ai-week', null); return w && w.wk === weekStart() ? Number(w.best) || 0 : 0; };
function recordWeek(score) {
  if (!(score > weekBest())) return false;
  store.set('lengmen-ai-week', { wk: weekStart(), best: score });
  return true;
}
// who this browser is in a room
const me = (() => {
  const m = store.get('lengmen-ai-me', {}) || {};
  if (typeof m.pid !== 'string' || !PID_RE.test(m.pid)) m.pid = Array.from({ length: 8 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
  m.name = cleanName(playerName.get() || m.nick || '');
  return m;
})();
function setName(name) {
  me.name = cleanName(name);
  store.set('lengmen-ai-me', { pid: me.pid, nick: me.name });
  playerName.set(me.name);
}
function cuteName() {
  const set = CUTE[lang] || CUTE.en;
  const pick = (list) => list[Math.floor(Math.random() * list.length)];
  for (let i = 0; i < 30; i++) { const name = pick(set.a) + set.join + pick(set.b); if (name.length <= 14) return name; }
  return set.b[0];
}
store.set('lengmen-ai-me', { pid: me.pid, nick: me.name });

// ---------- state ----------
const S = {
  view: '',            // menu | setup | solo | final | entry | wait | lobby | mp | mpfinal | broken
  notice: '',          // one line for the menu: why you are back here
  game: null,          // the solo game
  room: null, code: '', isHost: false, st: null,     // the room, and the last thing its host said
  arrKey: null,        // the host's key, when we arrived with the room from another game
  link: '',            // the room number a link brought, while the join screen is up
  sent: null, fx: null, hasA: false, moving: false, offline: false,
};
function setView(v) { S.view = v; document.body.dataset.view = v; fitViewport(); }
function show(html) {
  stopClock();
  clearFx();
  app.innerHTML = html;
  const first = app.firstElementChild;
  if (first) { first.classList.add('step-in'); setTimeout(() => first.classList.remove('step-in'), 260); }
  const slot = $('#stage-slot');
  if (slot) slot.replaceWith(stage.el);
  window.scrollTo(0, 0);
}

// ---------- the viewport ----------
// A phone's keyboard covers half the screen. While a game is on, the page is kept to what can actually be seen
// (the "visual viewport") and, when that is short, drawn small: the question, the clock and the field stay in view.
const vv = window.visualViewport;
const coarse = matchMedia('(pointer: coarse)').matches;
function fitViewport() {
  const h = vv ? vv.height : window.innerHeight;
  const playing = S.view === 'solo' || S.view === 'mp';
  const kb = !!vv && coarse && playing && window.innerHeight - vv.height > 120;
  root.style.setProperty('--vvh', `${Math.round(h)}px`);
  root.style.setProperty('--vvt', `${Math.round(kb ? vv.offsetTop : 0)}px`);
  document.body.classList.toggle('kb', kb);
  document.body.classList.toggle('compact', playing && h < 520);
  if (S.view === 'mp') { const q = $('#q-text'); if (q && !saying) q.style.minHeight = ''; fitArena(); }
}
if (vv) { vv.addEventListener('resize', fitViewport); vv.addEventListener('scroll', fitViewport); }
window.addEventListener('resize', fitViewport);

// ---------- the stage on the menu ----------
// The sea, and the five forms a creature goes through, the smallest to the biggest (outlier.css places them).
const stage = (() => {
  const el = document.createElement('section');
  el.className = 'm-stage sea';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = [1, 2, 3, 4, 5].map((n) => `<span class="swim s${n}"><span class="bob">${spriteHTML(n)}</span></span>`).join('');
  return { el, paint() {} };
})();
const pageBack = { paint() {} };      // the page's backdrop is the picture of the sea (outlier.css)
lifeBehind(document.body, 'sea');      // and this is what moves in it
let arenaBg = null;     // the water behind the creatures, while a game is on screen (see mountArena in art.js)
window.addEventListener('clack-theme', () => { stage.paint(); pageBack.paint(); if (arenaBg && $('#arena')) arenaBg.paint(); });

// ---------- the clock ----------
// One clock for whatever is being timed: #clock-num is the seconds left, #clock-bar the bar that drains.
const clock = { on: false, paused: false, ends: 0, left: 0, span: 0, low: 3, mine: false, onZero: null, key: '', last: -1, id: 0 };
function startClock({ ends, span, low = 3, mine = false, onZero = null, key = '' }) {
  Object.assign(clock, { on: true, paused: false, ends, span, low, mine, onZero, key, last: -1 });
  if (!clock.id) clock.id = setInterval(tickClock, 100);
  paintClock();
}
function pauseClock(left, span) {
  Object.assign(clock, { on: true, paused: true, left, span, onZero: null, last: -1 });
  paintClock();
}
function stopClock() {
  clock.on = false;
  clock.onZero = null;
  clearInterval(clock.id);
  clock.id = 0;
  $('#rim').classList.remove('on');
  const box = $('#clock');
  if (box) box.classList.remove('low');
}
function tickClock() {
  if (!clock.on) return;
  paintClock();
  if (!clock.paused && clock.onZero && performance.now() >= clock.ends) { const fn = clock.onZero; clock.onZero = null; fn(); }
}
function paintClock() {
  const num = $('#clock-num'), bar = $('#clock-bar'), box = $('#clock');
  if (!clock.on || !num) return;
  const left = clamp(clock.paused ? clock.left : clock.ends - performance.now(), 0, clock.span);   // while a question is being read the clock stays full
  const sec = Math.ceil(left / 1000);
  const low = !clock.paused && left > 0 && sec <= clock.low;
  if (num.textContent !== String(sec)) num.textContent = sec;
  const by = $('#talk-sec');
  if (by) { if (by.textContent !== String(sec)) by.textContent = sec; by.classList.toggle('low', low); by.classList.toggle('paused', clock.paused); }
  if (bar) { bar.style.setProperty('--at', `${clock.span ? (left / clock.span) * 100 : 0}%`); bar.classList.toggle('low', low); bar.classList.toggle('paused', clock.paused); }
  if (box) { box.classList.toggle('low', low); box.classList.toggle('paused', clock.paused); }
  $('#rim').classList.toggle('on', low && clock.mine);
  if (sec !== clock.last) {
    if (low && clock.last !== -1) { sound.play(clock.mine ? 'warn' : 'tick', clock.mine ? 0.7 : 1); if (clock.mine) haptic('tap'); }
    clock.last = sec;
  }
}

// ---------- shared pieces of screens ----------
// a 12 x 12 drawing of our own, made the way arcade.js makes its icons: rows of '#' and '.'
function pix(rows, size = 12) {
  let out = '';
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) { if (row[x] !== '#') continue; let w = 1; while (row[x + w] === '#') w++; out += `<rect x="${x}" y="${y}" width="${w}" height="1"/>`; x += w; } });
  return `<svg class="ico" viewBox="0 0 12 12" width="${size}" height="${size}" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${out}</svg>`;
}
const DROP = ['............', '.....##.....', '.....##.....', '....####....', '....####....', '...######...', '..########..', '..########..', '..########..', '..########..', '...######...', '....####....'];
// one of a creature's two bars: HP (warm) or mana (blue)
const barRow = (kind) => `<div class="bar-row ${kind}" role="img"><span class="bar-ico">${kind === 'hp' ? icon('heart', 12) : pix(DROP)}</span><div class="meter"><i></i></div><b class="num"></b></div>`;
const lvText = (lv) => `Lv${lv}`;

// ---------- what happens at a creature ----------
// Chips that pop up over a creature, bubbles in flight: decoration, drawn in the arena's #fx layer on top of
// what the state says. All of it can be dropped at any moment (clearFx) and the screen is still right.
const fxT = new Set();
const held = new Map();     // pid -> { hp, lv, mana }: shown in place of the truth while an animation catches up
const hold = (pid, patch) => held.set(pid, { ...(held.get(pid) || {}), ...patch });
function release(pid, ...keys) {
  const h = held.get(pid);
  if (!h) return;
  for (const k of keys) delete h[k];
  if (!Object.keys(h).length) held.delete(pid);
}
function later(ms, fn) {
  const id = setTimeout(() => { fxT.delete(id); fn(); }, ms);
  fxT.add(id);
  return id;
}
function clearFx() {
  for (const id of fxT) clearTimeout(id);
  fxT.clear();
  held.clear();
  const fx = $('#fx');
  if (fx) fx.innerHTML = '';
}
// a class that is on for a moment (an animation that plays once)
function flag(el, cls, ms) {
  if (!el || still) return;
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}
// put `el` (a child of the arena) over `anchor`, kept inside the arena; --tail is where a pointer to the anchor goes
function placeOver(el, anchor, gap = 0) {
  const arena = $('#arena');
  if (!arena || !el || !anchor || !anchor.isConnected) return;
  const A = arena.getBoundingClientRect(), B = anchor.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  const cx = B.left + B.width / 2 - A.left;
  const top = B.top - A.top - h - gap;
  if (top < 2 && arena.classList.contains('tank')) {
    // no room over its head (the tank on a phone is a strip): beside it
    el.style.left = `${Math.round(clamp(B.right - A.left + 4, 2, Math.max(2, A.width - w - 2)))}px`;
    el.style.top = '2px';
    return;
  }
  const left = clamp(cx - w / 2, 2, Math.max(2, A.width - w - 2));
  el.style.left = `${Math.round(left)}px`;
  el.style.top = `${Math.round(Math.max(2, top))}px`;
  el.style.setProperty('--tail', `${Math.round(clamp(cx - left, 8, Math.max(8, w - 8)))}px`);
}
// a chip over a creature for `ms` (0: until the stage is cleared); one with the same key takes its place
function popAt(anchor, html, { ms = 1300, key = '', cls = '' } = {}) {
  const fx = $('#fx');
  if (!fx || !anchor) return null;
  if (key) $$('.pop', fx).filter((x) => x.dataset.key === key).forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = `pop${cls ? ' ' + cls : ''}`;
  el.dataset.key = key;
  el.innerHTML = html;
  el.__anchor = anchor;
  fx.append(el);
  placeOver(el, anchor);
  if (ms > 0) later(ms, () => el.remove());
  return el;
}
// the moment a creature changes form: a flash, and the new form's name
function evolveAt(body, lv, key, loud = 1) {
  if (!body) return;
  sound.play('evolve', loud);
  flag(body, 'evo', 640);
  popAt(body, `<span class="chip gold evo-chip"><b>${esc(t('evolved'))}</b><span>${esc(formName(lv))}</span></span>`, { key, ms: 1900 });
}
// bubbles from one creature to another
function shoot(from, to) {
  const fx = $('#fx'), arena = $('#arena');
  if (!fx || !arena || !from || !to || !fx.animate) return;
  const A = arena.getBoundingClientRect(), F = from.getBoundingClientRect(), T2 = to.getBoundingClientRect();
  const x0 = F.left + F.width / 2 - A.left, y0 = F.top + F.height / 2 - A.top;
  const dx = T2.left + T2.width / 2 - A.left - x0, dy = T2.top + T2.height / 2 - A.top - y0;
  for (let n = 0; n < 3; n++) {
    const img = document.createElement('img');
    img.className = 'blt px';
    img.src = bubbleSrc();
    img.alt = '';
    img.style.left = `${Math.round(x0)}px`;
    img.style.top = `${Math.round(y0)}px`;
    fx.append(img);
    const drift = (n - 1) * 7;
    img.animate([{ transform: 'translate(-50%, -50%)' }, { transform: `translate(calc(-50% + ${Math.round(dx)}px), calc(-50% + ${Math.round(dy + drift)}px))` }], { duration: FLY_MS, delay: n * 70, easing: 'steps(8, end)', fill: 'both' });
    later(FLY_MS + n * 70, () => img.remove());
  }
}
const backBtn = (label = t('back')) => `<button class="back" id="back" type="button">${icon('back', 12)}<span>${esc(label)}</span></button>`;
const tierChip = (k, text, more = '') => `<span class="chip tier t${k}"><b>${esc(text)}</b>${more}</span>`;
const noticeHTML = () => (S.notice ? `<p class="note-box" role="status">${icon('bolt', 12)}<span>${esc(S.notice)}</span></p>` : '');
const bestsHTML = () => { const wk = weekBest(); return `<p class="bests"><span>${icon('crown', 12)}${t('best')} <b class="num">${best || '—'}</b></span><span>${t('week')} <b class="num">${wk || '—'}</b></span></p>`; };
// a slider with its name and its value over it
const rangeOpt = (id, label, value, min, max, text, on = true) => `
  <label class="opt opt-range"><span>${esc(label)}</span><output class="opt-val" id="${id}-val">${text}</output>
  <input class="range" id="${id}" type="range" min="${min}" max="${max}" step="1" value="${value}" style="--fill-to:${max > min ? ((value - min) / (max - min)) * 100 : 0}%"${on ? '' : ' disabled'}></label>`;
const setChoice = (value, on = true) => (hasBible() ? `
  <div class="opt opt-set"><span>${t('set')}</span>
  <div class="choice" id="set" role="radiogroup" aria-label="${esc(t('set'))}">${SETS.map((s) => `<button type="button" role="radio" data-set="${s}" aria-checked="${s === value}"${on ? '' : ' disabled'}>${t(SET_KEY[s])}</button>`).join('')}</div></div>` : '');
function wireRange(id, text, onChange) {
  const el = $(`#${id}`);
  if (!el) return;
  el.addEventListener('input', () => {
    const v = Number(el.value), min = Number(el.min), max = Number(el.max);
    el.style.setProperty('--fill-to', `${((v - min) / (max - min)) * 100}%`);
    $(`#${id}-val`).innerHTML = text(v);
    sound.note(((v - min) / (max - min)) * 8);
    onChange(v);
  });
}
function wireSet(onChange) {
  $$('#set button').forEach((b) => b.addEventListener('click', () => {
    if (b.getAttribute('aria-checked') === 'true') return;
    $$('#set button').forEach((x) => x.setAttribute('aria-checked', String(x === b)));
    onChange(b.dataset.set);
  }));
}
const roundsText = (n, all) => esc(n ? t('nQ', { n }) : t('allQ', { n: all }));
const secsText = (n) => esc(n ? t('secs', { n }) : t('noLimit'));

// ---------- menu ----------
function renderMenu() {
  setView('menu');
  show(`
    <div class="menu">
      <div id="stage-slot"></div>
      <section class="m-side">
        <p class="lead" id="m-lead"></p>
        <ol class="ladder" aria-label="${esc(t('ladder'))}">${[1, 2, 3, 4, 5, 6].map((k) => `<li class="t${k}" style="--h:${TIERS[k].pts}"><b class="num">${TIERS[k].pts}</b><i></i><span>${esc(tierName(k))}</span></li>`).join('')}</ol>
        <div class="modes">
          <button class="mode-card" type="button" data-mode="solo">${icon('user', 36)}<span class="m-name">${t('solo')}</span><span class="m-sub">${t('soloSub')}</span></button>
          <button class="mode-card" type="button" data-mode="multi">${icon('grid', 36)}<span class="m-name">${t('multi')}</span><span class="m-sub">${t('multiSub')}</span></button>
        </div>
        ${bestsHTML()}
        ${noticeHTML()}
      </section>
    </div>`);
  S.notice = '';
  typeOut($('#m-lead'), t('lead'), { cps: 60, blip: false });
  $$('.mode-card').forEach((b) => b.addEventListener('click', () => (b.dataset.mode === 'solo' ? renderSetup() : renderEntry())));
}

// ---------- solo: setting up ----------
function renderSetup() {
  setView('setup');
  const all = () => poolOf(cfg.pool, lang === 'en').length;
  show(`
    <div class="menu">
      <div id="stage-slot"></div>
      <section class="m-side">
        <div class="p-head">${backBtn()}<h1 class="title small">${t('solo')}</h1></div>
        <div class="panel opts">
          ${setChoice(cfg.pool)}
          ${rangeOpt('rounds', t('rounds'), ROUND_CHOICES.indexOf(cfg.rounds), 0, ROUND_CHOICES.length - 1, roundsText(cfg.rounds, all()))}
          ${rangeOpt('seconds', t('perQ'), SECOND_CHOICES.indexOf(cfg.seconds), 0, SECOND_CHOICES.length - 1, secsText(cfg.seconds))}
        </div>
        <div class="actions"><button class="btn wide" id="start" type="button">${icon('play', 24)}<span>${t('start')}</span></button></div>
        ${bestsHTML()}
      </section>
    </div>`);
  $('#back').addEventListener('click', renderMenu);
  wireSet((v) => { cfg.pool = v; save(); $('#rounds-val').innerHTML = roundsText(cfg.rounds, all()); });
  wireRange('rounds', (i) => roundsText(ROUND_CHOICES[i], all()), (i) => { cfg.rounds = ROUND_CHOICES[i]; save(); });
  wireRange('seconds', (i) => secsText(SECOND_CHOICES[i]), (i) => { cfg.seconds = SECOND_CHOICES[i]; save(); });
  $('#start').addEventListener('click', startSolo);
  if (fine) $('#start').focus({ preventScroll: true });
  warm();      // have the line to the judge open by the time the first answer goes in
}

// ---------- solo: playing ----------
// S.game: order (the questions), i (which one is up), results (one per question answered: { q, raw, how, j, points }),
// score, max (every answer an Outlier), lv and mana (the creature: fed like one in a room, but nothing hits it),
// phase: ask | judging | verdict | error.
const rankOf = (score, max) => {
  if (!(score > 0) || !max) return 0;
  const pct = (score / max) * 100;
  let r = 1;
  for (let k = 2; k <= 6; k++) if (pct > RANK_AT[k]) r = k;
  return r;
};
function startSolo() {
  const pool = poolOf(cfg.pool, lang === 'en');
  if (!pool.length) return;
  const n = cfg.rounds ? Math.min(cfg.rounds, pool.length) : pool.length;
  const order = shuffle([...pool]).slice(0, n);
  const level = !cfg.rounds;
  const max = order.reduce((a, q) => a + TOP * q.multiplier, 0);
  S.game = { order, i: 0, results: [], score: 0, lv: 1, mana: 0, max, level, cap: level ? LEVEL : max, seconds: cfg.seconds, bestAtStart: best, rank: 0, phase: 'ask', err: '', job: 0, typing: false, final: null };
  sound.play('start');
  renderSolo();
  soloAsk(true);
}
function renderSolo() {
  setView('solo');
  const g = S.game;
  show(`
    <div class="play solo" id="solo">
      <div class="main">
        <header class="hud">
          <p class="hud-q" id="hud-q"></p>
          <div class="clock" id="clock"><b class="num" id="clock-num"></b><div class="meter flow" id="clock-bar"><i></i></div></div>
          <button class="quiet" id="quit" type="button">${icon('cross', 12)}<span>${t(g.level ? 'finish' : 'quit')}</span></button>
        </header>
        <div class="s-stage">
        <section class="arena tank" id="arena">
          <div class="pet" id="pet"><div class="crit-body" id="pet-body"><div class="bob">${spriteHTML(g.lv)}</div></div></div>
          <div class="pet-card"><b class="pet-lv num" id="pet-lv"></b><span class="pet-name" id="pet-name"></span>${barRow('mp')}</div>
          <div class="fx" id="fx"></div>
        </section>
        <section class="power" id="power">
          <div class="score-row"><b class="score num" id="score">${g.score}</b><span class="gain-slot" id="gain"></span><span class="rank" id="rank"></span></div>
          <div class="ebar" id="ebar"></div>
          <p class="ebar-foot"><span id="bar-left"></span><span id="bar-right"></span></p>
        </section>
        </div>
        <section class="dialog q-box" id="qbox"><span class="chip ink who" id="q-who"></span><p class="q-text" id="q-text"></p></section>
        <section class="mine" id="mine" aria-live="polite"></section>
        <section class="others" id="others"></section>
        <div class="deck" id="deck">
          <input id="ans" type="text" maxlength="40" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send">
          <button class="btn" id="go" type="button"></button>
          <button class="quiet" id="zero" type="button" hidden></button>
        </div>
      </div>
      <aside class="trail" id="trail"></aside>
    </div>`);
  const input = $('#ans');
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    soloEnter();
  });
  $('#go').addEventListener('click', soloEnter);
  $('#zero').addEventListener('click', soloNext);
  armed($('#quit'), t('quit2'), () => (g.level && g.results.length ? soloFinal() : leaveSolo()), () => !g.level);
  arenaBg = mountArena($('#arena'));
}
// the creature in its tank: its form, its level, its mana (`c`: what to show, when that is not yet the truth)
function paintPet(c = S.game) {
  const row = $('#arena .bar-row.mp');
  if (!c || !row) return;
  const img = $('#pet .sprite');
  if (img.dataset.lv !== String(c.lv)) { img.dataset.lv = c.lv; img.src = spriteSrc(c.lv); }
  $('#pet-lv').textContent = lvText(c.lv);
  $('#pet-name').textContent = formName(c.lv);
  $('.meter', row).style.setProperty('--at', `${manaPct(c.lv, c.mana)}%`);
  const text = c.lv >= TOP_LV ? t('max') : `${c.mana}/${MANA_NEED[c.lv - 1]}`;
  $('.num', row).textContent = text;
  row.setAttribute('aria-label', `${t('mana')} ${text}`);
}
// an answer counted: the mana goes in, and the creature may change
function feedPet(tier) {
  const g = S.game, body = $('#pet-body');
  const was = { lv: g.lv, mana: g.mana };
  const gain = MANA_GAIN[tier];
  const ups = feed(g, gain);
  if (was.lv < TOP_LV) popAt(body, `<span class="chip mana">${pix(DROP)}<b class="num">+${gain}</b></span>`, { key: 'pet', ms: 1200 });
  later(220, () => sound.play('mana', 0.7));
  if (!ups) { paintPet(); return; }
  if (still) { paintPet(); evolveAt(body, g.lv, 'pet'); return; }
  paintPet({ lv: was.lv, mana: MANA_NEED[was.lv - 1] });       // the bar fills to the top, then the creature changes
  later(EVO_MS, () => { if (S.game !== g || S.view !== 'solo') return; paintPet(); evolveAt(body, g.lv, 'pet'); haptic('ok'); });
}
// a button that has to be pressed twice (it says so after the first press) when `need()` says there is something to lose
function armed(btn, again, act, need = () => true) {
  let timer = 0;
  const label = btn.querySelector('span');
  const first = label.textContent;
  btn.addEventListener('click', () => {
    if (!need() || btn.classList.contains('armed')) { clearTimeout(timer); act(); return; }
    btn.classList.add('armed');
    label.textContent = again;
    timer = setTimeout(() => { btn.classList.remove('armed'); label.textContent = first; }, 3000);
  });
}
function leaveSolo() {
  stopClock();
  if (S.game) S.game.job += 1;
  S.game = null;
  renderSetup();
}
function soloEnter() {
  const g = S.game;
  if (!g) return;
  if (g.phase === 'ask') soloSubmit('answered');
  else if (g.phase === 'verdict') soloNext();
  else if (g.phase === 'error') soloJudge();
}
function soloAsk(first = false) {
  const g = S.game;
  g.phase = 'ask';
  g.err = '';
  clearFx();
  paintSolo({ type: true });
  const input = $('#ans');
  input.value = '';
  if (fine || (g.typing && !first)) input.focus({ preventScroll: true });
  if (g.seconds > 0) startClock({ ends: performance.now() + g.seconds * 1000, span: g.seconds * 1000, low: 5, mine: true, onZero: () => soloSubmit('timeout') });
  else stopClock();
}
function soloSubmit(how) {
  const g = S.game;
  if (!g || g.phase !== 'ask') return;
  const input = $('#ans');
  const text = cleanText(input.value, 40);
  if (!text && how === 'answered') { shake(input); sound.play('wrong', 0.5); input.focus(); return; }
  stopClock();
  g.typing = document.activeElement === input;
  g.results.push({ q: g.order[g.i], raw: text, how, j: null, points: 0 });
  if (!text) { sound.play('wrong'); g.phase = 'verdict'; soloVerdict(); return; }
  sound.play('select');
  soloJudge();
}
async function soloJudge() {
  const g = S.game;
  const r = g.results[g.i];
  const job = ++g.job;
  const gone = () => S.game !== g || g.job !== job;
  g.phase = 'judging';
  g.err = '';
  paintMine();
  paintSoloDeck();
  let res = await judge(r.q, r.raw, lang);
  if (gone()) return;
  if (!res.ok && (res.code === 'unavailable' || res.code === 'upstream_error')) {      // a dropped line: once more by itself
    await wait(900);
    if (gone()) return;
    res = await judge(r.q, r.raw, lang);
    if (gone()) return;
  }
  if (!res.ok) { g.phase = 'error'; g.err = res.code; sound.play('wrong'); paintMine(); paintSoloDeck(); if (fine) $('#go').focus({ preventScroll: true }); return; }
  r.j = res;
  r.points = res.valid ? pointsFor(r.q, res.tier) : 0;
  g.phase = 'verdict';
  soloVerdict();
}
function soloVerdict() {
  const g = S.game;
  const r = g.results[g.i];
  const before = g.score;
  g.score += r.points;
  paintMine(true);
  paintOthers();
  paintSoloDeck();
  paintTrail();
  if (r.points > 0) {
    feedPet(r.j.tier);
    paintBar(true);
    countTo($('#score'), g.score, { from: before, ms: 480, tick: false });
    sound.note(r.j.tier * 1.6);
    setTimeout(() => sound.play(r.j.tier === 6 ? 'right' : 'coin'), 100);
    haptic('ok');
    setHTML($('#gain'), `<span class="gain tier t${r.j.tier} step-in"><b class="num">+${r.points}</b><span class="gn">${esc(tierName(r.j.tier))}</span>${r.q.multiplier > 1 ? `<small>×${r.q.multiplier}</small>` : ''}</span>`);
    paintRank(true);
    if (g.bestAtStart > 0 && before <= g.bestAtStart && g.score > g.bestAtStart) { paintBarFoot(); const el = $('#bar-right'); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  } else if (r.raw) {
    sound.play('wrong');
    haptic('bad');
    shake($('#mine .chip'));
  }
  if (fine) $('#go').focus({ preventScroll: true });
}
function soloNext() {
  const g = S.game;
  if (!g || (g.phase !== 'verdict' && g.phase !== 'error')) return;
  g.job += 1;
  g.i += 1;
  if (g.i >= g.order.length) soloFinal();
  else soloAsk();
}

// what is on screen, piece by piece
function paintSolo({ type = false } = {}) {
  const g = S.game;
  const q = g.order[g.i];
  $('#hud-q').innerHTML = `${esc(g.level ? t('qN', { i: g.i + 1 }) : t('qOf', { i: g.i + 1, n: g.order.length }))}${q.multiplier > 1 ? ` <span class="chip gold">×${q.multiplier}</span>` : ''}`;
  $('#clock').hidden = !(g.seconds > 0);
  $('#q-who').textContent = q.category ? t('bible') : t('qN', { i: g.i + 1 });
  say($('#q-text'), qText(q), type && g.phase === 'ask');
  if (g.phase === 'ask') setHTML($('#gain'), '');
  $('#score').textContent = g.score;
  paintPet();
  paintBar(false);
  paintRank(false);
  paintMine();
  paintOthers();
  paintSoloDeck();
  paintTrail();
}
// The bar: one block for every answer that counted, as wide as its points, in its tier's colour.
function barBlocks(g) {
  const base = g.level ? Math.floor(g.score / g.cap) * g.cap : 0;
  const out = [];
  let at = 0;
  for (const r of g.results) {
    if (!r.points) continue;
    const a = Math.max(at, base), b = Math.min(at + r.points, base + g.cap);
    if (b > a) out.push({ tier: r.j.tier, w: ((b - a) / g.cap) * 100 });
    at += r.points;
  }
  return out;
}
function barHTML(g, pour = false) {
  const blocks = barBlocks(g);
  const pct = g.max ? (g.score / g.max) * 100 : 0;
  const fill = blocks.map((c, n) => `<i class="t${c.tier}${pour && n === blocks.length - 1 ? ' pour' : ''}" style="width:${c.w.toFixed(3)}%"></i>`).join('');
  const ticks = g.level ? '' : RANK_AT.slice(2).map((at) => `<i class="ebar-tick${pct > at ? ' on' : ''}" style="left:${at}%"></i>`).join('');
  const flag = !g.level && g.bestAtStart > 0 && g.bestAtStart < g.max ? `<i class="ebar-best${g.score > g.bestAtStart ? ' on' : ''}" style="left:${((g.bestAtStart / g.max) * 100).toFixed(2)}%"></i>` : '';
  return `<div class="ebar-fill">${fill}</div>${ticks}${flag}`;
}
function paintBar(pour) {
  const g = S.game;
  $('#ebar').innerHTML = barHTML(g, pour && !still);
  paintBarFoot();
}
function paintBarFoot() {
  const g = S.game;
  $('#bar-left').textContent = g.level ? t('level', { n: Math.floor(g.score / g.cap) + 1 }) : `/ ${g.max}`;
  const beaten = g.bestAtStart > 0 && g.score > g.bestAtStart;
  $('#bar-right').innerHTML = beaten ? `<span class="chip gold">${icon('crown', 12)}${t('newBest')}</span>` : g.bestAtStart > 0 ? `${icon('crown', 12)}${t('best')} <b class="num">${g.bestAtStart}</b>` : '';
}
function paintRank(live) {
  const g = S.game;
  const el = $('#rank');
  if (g.level) { el.innerHTML = ''; return; }
  const r = rankOf(g.score, g.max);
  el.innerHTML = `${icon('star', 12)}<span>${esc(RANKS[lang][r][0])}</span>`;
  el.classList.toggle('none', r === 0);
  if (live && r > g.rank) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); setTimeout(() => sound.play('heal'), 260); }
  g.rank = r;
}
function paintMine(land = false) {
  const g = S.game, el = $('#mine');
  const r = g.results[g.i];
  if (!r || g.phase === 'ask') { setHTML(el, ''); return; }
  const j = r.j;
  const late = r.how === 'timeout' ? icon('clock', 12) : '';
  let html;
  if (g.phase === 'judging') html = `<span class="chip big wait"><b>${esc(r.raw)}</b>${DOTS}</span><span class="mine-say">${t('judging')}</span>`;
  else if (g.phase === 'error') html = `<span class="chip big t0"><b>${esc(r.raw)}</b></span><p class="mine-say bad">${icon('cross', 12)}<span>${esc(errText(g.err))}</span></p>`;
  else if (j && j.valid) html = `<span class="chip big tier t${j.tier}${land ? ' land' : ''}">${late}<b>${esc(nameIn(j, lang))}</b><span class="tn">${esc(tierName(j.tier))}</span><span class="num">+${r.points}</span></span>${reasonIn(j, lang) ? `<p class="mine-say">${esc(reasonIn(j, lang))}</p>` : ''}`;
  else if (j) html = `<span class="chip big t0 struck">${icon('cross', 12)}<b>${esc(r.raw)}</b><span class="tn">${t('noGood')}</span></span>${reasonIn(j, lang) ? `<p class="mine-say">${esc(reasonIn(j, lang))}</p>` : ''}`;
  else html = `<span class="chip big t0">${icon('clock', 12)}<b>${t('timeUp')}</b></span>`;
  setHTML(el, html);
}
function paintOthers() {
  const g = S.game, el = $('#others');
  const r = g.results[g.i];
  const j = r && g.phase === 'verdict' ? r.j : null;
  if (!j || !j.others.length) { setHTML(el, ''); return; }
  setHTML(el, `<h3>${t(j.valid ? 'also' : 'these')}</h3><div class="chips">${j.others.map((o) => tierChip(o.tier, otherIn(o, j.lang, lang), `<span class="tn">${esc(tierName(o.tier))}</span>`)).join('')}</div>`);
}
function paintSoloDeck() {
  const g = S.game;
  const input = $('#ans'), go = $('#go'), zero = $('#zero');
  const last = g.i === g.order.length - 1;
  input.hidden = g.phase !== 'ask';
  input.placeholder = t('ansPh');
  input.setAttribute('aria-label', t('ansPh'));
  go.disabled = g.phase === 'judging';
  go.className = `btn${g.phase === 'ask' ? '' : ' wide'}${g.phase === 'error' ? ' gold' : ''}`;
  go.innerHTML = g.phase === 'ask' ? t('send') : g.phase === 'judging' ? `${t('judging')}${DOTS}` : g.phase === 'error' ? t('retry') : `<span>${t(last ? 'results' : 'next')}</span><kbd class="key">↵</kbd>`;
  if (g.phase === 'error' && g.err === 'sampling_disabled') go.disabled = true;
  zero.hidden = g.phase !== 'error';
  zero.textContent = t('zero');
}
// this game's answers so far, down the side of a wide screen
function paintTrail() {
  const g = S.game, el = $('#trail');
  const rows = g.results.map((r, n) => {
    const j = r.j;
    const chip = j && j.valid ? tierChip(j.tier, nameIn(j, lang)) : r.raw ? `<span class="chip tier t0 struck"><b>${esc(r.raw)}</b></span>` : `<span class="chip tier t0">${icon('clock', 12)}</span>`;
    return `<li><span class="num tr-n">${n + 1}</span>${chip}<b class="num tr-p">${r.points ? `+${r.points}` : '0'}</b></li>`;
  });
  const left = g.level ? 0 : Math.min(12, g.order.length) - rows.length;
  for (let n = 0; n < left; n++) rows.push(`<li class="todo"><span class="num tr-n">${g.results.length + n + 1}</span><i></i></li>`);
  setHTML(el, `<h3>${t('run')}</h3><ol>${rows.join('')}</ol>`);
}

// ---------- solo: the end ----------
function soloFinal() {
  const g = S.game;
  stopClock();
  g.job += 1;
  const played = g.level ? g.order.slice(0, g.results.length) : g.order;
  const max = played.reduce((a, q) => a + TOP * q.multiplier, 0);
  const newBest = g.score > best;
  if (newBest) { best = g.score; save(); }
  const weekNew = recordWeek(g.score);
  g.final = { max, newBest, weekNew, rank: rankOf(g.score, max) };
  g.phase = 'final';
  renderFinal(true);
}
function renderFinal(live = false) {
  setView('final');
  const g = S.game, f = g.final;
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (const r of g.results) counts[r.j && r.j.valid ? r.j.tier : 0] += 1;
  const most = Math.max(1, ...counts);
  const rows = g.results.map((r) => {
    const j = r.j;
    const chip = j && j.valid ? tierChip(j.tier, nameIn(j, lang), `<span class="tn">${esc(tierName(j.tier))}</span>`) : r.raw ? `<span class="chip tier t0 struck">${icon('cross', 12)}<b>${esc(r.raw)}</b></span>` : `<span class="chip tier t0">${icon('clock', 12)}<b>${t('timeUp')}</b></span>`;
    return `<li><span class="f-q">${esc(qText(r.q))}${r.q.multiplier > 1 ? ` <span class="chip gold">×${r.q.multiplier}</span>` : ''}</span>${chip}<b class="num">${r.points ? `+${r.points}` : '0'}</b></li>`;
  }).join('');
  const done = { ...g, max: f.max, cap: f.max, level: false };
  show(`
    <div class="final">
      <section class="f-head panel">
        <p class="f-label">${t('score')}</p>
        <p class="f-score">${trophy()}<b class="num" id="f-score">${live ? 0 : g.score}</b><span class="num f-max">/ ${f.max}</span></p>
        <p class="f-best">${f.newBest && g.score > 0 ? `<span class="chip gold">${icon('crown', 12)}${t('newBest')}</span>` : f.weekNew ? `<span class="chip gold">${icon('star', 12)}${t('weekBest')}</span>` : `${icon('crown', 12)}${t('best')} <b class="num">${best}</b>`}</p>
        <div class="ebar">${barHTML(done)}</div>
        <div class="f-rank"><span class="f-rank-ico">${icon('star', 24)}</span><b>${esc(RANKS[lang][f.rank][0])}</b><span class="muted">${esc(RANKS[lang][f.rank][1])}</span></div>
        <div class="f-rank f-form"><span class="form-tile">${spriteHTML(g.lv)}</span><b>${esc(formName(g.lv))}</b><span class="muted">${esc(t('form'))} · <span class="num">${lvText(g.lv)}</span></span></div>
        <div class="actions"><button class="btn" id="again" type="button">${t('again')}</button><button class="btn alt" id="change" type="button">${t('change')}</button></div>
      </section>
      <section class="f-side">
        <ol class="tally">${[6, 5, 4, 3, 2, 1, 0].filter((k) => k > 0 || counts[0]).map((k) => `<li class="t${k}"><span class="tally-n">${esc(k ? tierName(k) : t('missed'))}</span><span class="tally-bar"><i style="width:${(counts[k] / most) * 100}%"></i></span><b class="num">${counts[k]}</b></li>`).join('')}</ol>
        <ol class="f-list">${rows}</ol>
      </section>
    </div>`);
  $('#again').addEventListener('click', startSolo);
  $('#change').addEventListener('click', leaveSolo);
  if (fine) $('#again').focus({ preventScroll: true });
  if (live) {
    sound.play(g.score > 0 ? 'win' : 'lose');
    countTo($('#f-score'), g.score, { from: 0, ms: 700 });
  }
}

// ---------- rooms: getting in ----------
function renderEntry(prefill = '') {
  // a room's number that came with a link stays through a change of language
  if (prefill) S.link = prefill; else if (S.view !== 'entry') S.link = '';
  prefill = S.link;
  const typed = S.view === 'entry' && $('#nick') ? { nick: $('#nick').value, code: $('#code').value } : null;
  setView('entry');
  show(`
    <div class="menu">
      <div id="stage-slot"></div>
      <section class="m-side entry">
        <div class="p-head">${backBtn()}<h1 class="title small">${t('multi')}</h1></div>
        <label class="field"><span>${t('name')}</span><input id="nick" type="text" maxlength="14" autocomplete="nickname" autocapitalize="off" spellcheck="false" placeholder="${esc(t('namePh'))}" value="${esc(typed ? typed.nick : me.name)}"></label>
        <div class="panel tight e-box"${S.arrKey || prefill ? ' hidden' : ''}><h3>${t('create')}</h3><button class="btn wide" id="create" type="button">${icon('play', 24)}<span>${t('createBtn')}</span></button></div>
        <div class="panel tight e-box"><h3>${t('join')}</h3><div class="join-row"><input id="code" type="text" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="${esc(t('codePh'))}" value="${esc(typed ? typed.code : prefill)}"><button class="btn${S.arrKey || prefill ? '' : ' alt'}" id="join" type="button">${t('joinBtn')}</button></div></div>
        <p class="error" id="error" role="alert"></p>
        ${noticeHTML()}
      </section>
    </div>`);
  S.notice = '';
  $('#back').addEventListener('click', () => { S.arrKey = null; history.replaceState(null, '', location.pathname); renderMenu(); });
  const busy = (on) => $$('#create, #join').forEach((b) => { b.disabled = on; });
  const fail = (key) => { if (S.view !== 'entry') return; $('#error').textContent = t(key); busy(false); sound.play('wrong', 0.6); };
  const named = () => { const typedName = cleanName($('#nick').value); setName(typedName || cuteName()); $('#nick').value = me.name; };
  $('#nick').addEventListener('change', () => { const n = cleanName($('#nick').value); if (n) setName(n); });
  $('#create').addEventListener('click', async () => {
    named();
    busy(true);
    $('#error').textContent = t('connecting');
    const err = await createRoom();
    if (err) fail(err);
  });
  const doJoin = async () => {
    const code = $('#code').value.trim();
    if (!/^\d{4}$/.test(code)) { fail('e_code'); $('#code').focus(); return; }
    named();
    busy(true);
    $('#error').textContent = t('connecting');
    const err = await joinRoom(code, S.arrKey);
    if (err) fail(err);
  };
  $('#join').addEventListener('click', doJoin);
  $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') doJoin(); });
  $('#nick').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) (prefill ? doJoin() : $('#code').focus()); });
  if (fine) (me.name && prefill ? $('#join') : me.name ? $('#code') : $('#nick')).focus({ preventScroll: true });
}
const roomError = (e) => (e && e.code === 'room_full' ? 'e_full' : e && e.code === 'busy' ? 'e_busy' : 'e_conn');
async function createRoom() {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    let room;
    try { room = await openRoom(`ice-${code}`); } catch (e) { return roomError(e); }
    if (!room.isHost) { room.leave(); continue; }      // somebody already has this number
    enterRoom(room, code, true);
    return '';
  }
  return 'e_conn';
}
// `key`: the host's key for a room that was moved here from another game
async function joinRoom(code, key = null) {
  let room;
  try { room = await openRoom(`ice-${code}`, key); } catch (e) { return roomError(e); }
  if (room.isHost && !key) { room.leave(); return 'e_none'; }      // the room was empty: nobody is hosting it
  S.arrKey = null;
  enterRoom(room, code, room.isHost);
  return '';
}
function renderWait() {
  setView('wait');
  show(`<div class="wait-screen"><div class="digits">${[...S.code].map((d) => `<b>${esc(d)}</b>`).join('')}</div><p class="lead blink">${t(S.room ? 'waitHost' : 'connecting')}</p><button class="quiet" id="back" type="button">${icon('back', 12)}<span>${t('back')}</span></button></div>`);
  $('#back').addEventListener('click', () => leaveRoom());
}

let firstWord = 0;
function enterRoom(room, code, asHost) {
  S.room = room;
  S.code = code;
  S.isHost = asHost;
  S.st = null;
  S.sent = null;
  S.fx = null;
  S.hasA = false;
  S.moving = false;
  history.replaceState(null, '', `#room-${code}`);
  room.presence({ pid: me.pid, n: me.name, l: lang });
  room.on('st', (data, mine) => { if (!mine && S.room === room) onState(data); });      // the host draws its own word at once (see hostSend)
  room.on('goto', (data, mine) => { if (!mine && S.room === room) followRoom(data, { before: quietLeave }); });
  room.onPeers(() => {
    if (S.room !== room) return;
    if (S.isHost) hostPeers(); else watchHost();
    // what the player whose turn it is has typed so far arrives this way, on the host's screen too
    if (S.view === 'mp') paintDraft();
  });
  room.onConnection((up) => { if (S.room === room) setOffline(!up); });
  if (asHost) { hostInit(); hostPeers(); return; }
  renderWait();
  // nobody is running this room (its host never came, or has gone)
  clearTimeout(firstWord);
  firstWord = setTimeout(() => { if (S.room === room && !S.st) { leaveRoom(); S.notice = t('e_none'); renderEntry(code); } }, 15000);
}
function setOffline(off) {
  S.offline = off;
  const el = $('#net');
  el.hidden = !off;
  el.innerHTML = off ? `${icon('bolt', 12)}<span>${esc(t('reconnecting'))}</span>` : '';
}
// leave without a word (the whole room is going to another game)
function quietLeave() {
  S.moving = true;
  stopClock();
  clearTimeout(host.timer);
  clearTimeout(host.sendTimer);
  clearTimeout(hostWatch);
  clearTimeout(firstWord);
  const room = S.room;
  S.room = null;
  if (room) room.leave();
}
function leaveRoom(notice = '') {
  stopClock();
  clearTimeout(hostWatch);
  clearTimeout(firstWord);
  clearTimeout(host.timer);
  clearTimeout(host.sendTimer);
  const room = S.room;
  if (room) {
    if (S.isHost) room.emit('st', { sid: host.sid, seq: host.seq + 1000, ph: 'closed', h: me.pid, pl: [] });
    setTimeout(() => room.leave(), 200);
  }
  host.job += 1;
  S.room = null; S.st = null; S.isHost = false; S.code = ''; S.arrKey = null;
  setOffline(false);
  history.replaceState(null, '', location.pathname);
  S.notice = notice;
  renderMenu();
}
// a guest notices when the host has gone for good
let hostWatch = 0;
function watchHost() {
  clearTimeout(hostWatch);
  if (!S.room || S.isHost || !S.st) return;
  const here = () => S.room.peers().some((p) => p.presence && p.presence.pid === S.st.h);
  if (here()) return;
  hostWatch = setTimeout(() => {
    if (!S.room || S.isHost || !S.st || here()) return;
    leaveRoom(t('hostGone'));
  }, 9000);
}

// ---------- rooms: what everyone does with the host's word ----------
// st: { sid, seq, g, ph, h, cfg: { hp, secs, pool }, pl: [[pid, name, hp, here, out, level, mana, in]], note,
//       qn, qid, t, k, i, left, span, ac, an: [[slot, tier, 中文, English]], x, tr, last, ko, atk, more, rank }
//   ph      lobby | turn (someone's clock is running) | judge (their answer is with the judge; the clock is
//           stopped) | atk (the question is over: its winner attacks everyone else) | hold (everyone else has
//           dropped) | end | closed
//   pl      the players in the order they joined; a player's place in it (their "slot") is their colour.
//           hp is what they have left (0: out of the game, and `out` says in what order they went: the later,
//           the better their place); level (1 to 5) and mana are their creature; `in` is 1 while they are
//           still in the question being asked
//   g qn    which game this is in this room, and which question of it; qid is the question (each page has
//           the whole bank, so everyone reads it in their own language)
//   t k i   whose turn it is (a slot), the number of this turn, and how many answers they have tried in it
//   left    milliseconds on the clock; span the length of a full turn
//   an ac   the answers accepted for this question (the newest that fit in a message) and how many there are
//   x       the answer being judged; tr: the judge is taking its time
//   last    [n, slot, 'ok' | 'bad' | 'dup' | 'err', text, tier]: the latest verdict, numbered so it is said once.
//           An 'ok' has already put that tier's mana (MANA_GAIN) into the creature in pl, and evolved it
//   ko      [n, slot, 'time' | 'pass' | 'gone']: the latest player to go out for this question, numbered too
//   atk     [slot, [[slot, damage], ...]]: who won the question, and what their attack took off each of the
//           others (pl already has what is left); more: [[tier, 中文, English]] answers nobody gave
//   rank    at the end: slots, winner first
const PHASES = ['lobby', 'turn', 'judge', 'atk', 'hold', 'end', 'closed'];
function tidyState(raw) {
  if (!raw || typeof raw !== 'object' || !PHASES.includes(raw.ph) || !Array.isArray(raw.pl)) return null;
  const c = raw.cfg && typeof raw.cfg === 'object' ? raw.cfg : {};
  const rows = (v, n) => (Array.isArray(v) ? v : []).filter(Array.isArray).slice(-n);
  const slot = (v) => clamp(int(v), 0, MAX_PLAYERS - 1);
  const st = {
    sid: String(raw.sid || '').slice(0, 12), seq: Number(raw.seq) || 0, g: int(raw.g), ph: raw.ph, h: String(raw.h || '').slice(0, 8),
    cfg: { hp: tidyHp(c.hp), secs: clamp(int(c.secs) || 10, 5, 20), pool: SETS.includes(c.pool) ? c.pool : 'all' },
    pl: raw.pl.filter((x) => Array.isArray(x) && typeof x[0] === 'string' && PID_RE.test(x[0])).slice(0, MAX_PLAYERS)
      .map((x) => [x[0], cleanName(x[1]) || '?', clamp(int(x[2]), 0, HP_MAX), x[3] ? 1 : 0, clamp(int(x[4]), 0, MAX_PLAYERS), clamp(int(x[5]) || 1, 1, TOP_LV), clamp(int(x[6]), 0, Math.max(...MANA_NEED)), x[7] ? 1 : 0]),
    note: typeof raw.note === 'string' && T.en[raw.note] ? raw.note : '',
    qn: Math.max(0, int(raw.qn)), q: questionById(raw.qid), t: int(raw.t), k: int(raw.k), i: int(raw.i),
    left: clamp(Number(raw.left) || 0, 0, 90000), span: clamp(Number(raw.span) || 0, 0, 60000),
    ac: Math.max(0, int(raw.ac)),
    an: rows(raw.an, 80).map((a) => [slot(a[0]), clamp(int(a[1]), 1, 6), cleanText(a[2], 40), cleanText(a[3], 40)]).filter((a) => a[2] || a[3]),
    x: cleanText(raw.x, 40), tr: raw.tr ? 1 : 0,
    last: Array.isArray(raw.last) ? [int(raw.last[0]), slot(raw.last[1]), String(raw.last[2]), cleanText(raw.last[3], 40), clamp(int(raw.last[4]), 0, 6)] : null,
    ko: Array.isArray(raw.ko) ? [int(raw.ko[0]), slot(raw.ko[1]), ['time', 'pass', 'gone'].includes(raw.ko[2]) ? raw.ko[2] : 'time'] : null,
    atk: Array.isArray(raw.atk) ? [slot(raw.atk[0]), rows(raw.atk[1], MAX_PLAYERS).map((h) => [slot(h[0]), clamp(int(h[1]), 0, HP_MAX)])] : null,
    more: rows(raw.more, 6).map((m) => [clamp(int(m[0]), 1, 6), cleanText(m[1], 40), cleanText(m[2], 40)]).filter((m) => m[1] || m[2]),
    rank: (Array.isArray(raw.rank) ? raw.rank : []).slice(0, MAX_PLAYERS).map(slot),
  };
  if (['turn', 'judge', 'atk', 'hold'].includes(st.ph) && !st.q) return null;
  if ((st.ph === 'turn' || st.ph === 'judge') && !st.pl[st.t]) return null;
  if (st.ko && !st.pl[st.ko[1]]) st.ko = null;
  if (st.atk) st.atk[1] = st.atk[1].filter((h) => st.pl[h[0]]);
  if (st.ph === 'atk' && (!st.atk || !st.pl[st.atk[0]])) return null;
  if (st.ph === 'end' && !st.rank.length) return null;
  return st;
}
function onState(raw) {
  if (!S.room) return;
  const st = tidyState(raw);
  if (!st) return;
  const prev = S.st;
  if (prev && prev.sid === st.sid && st.seq <= prev.seq) return;
  S.st = st;
  clearTimeout(firstWord);
  if (!S.isHost) watchHost();
  if (st.ph === 'closed') { leaveRoom(t('hostGone')); return; }
  if (st.ph === 'lobby') { renderLobby(); return; }
  if (st.ph === 'end') { renderMpFinal(prev); return; }
  paintMp(prev);
}
const mySlot = () => (S.st ? S.st.pl.findIndex((p) => p[0] === me.pid) : -1);
const pickLang = (zh, en) => (lang === 'zh' ? zh || en : en || zh);

// ---------- rooms: the lobby ----------
let qrLoading = null;
const loadQr = () => (qrLoading ||= new Promise((resolve) => {
  const s = document.createElement('script');
  s.src = '/vendor/qrcode.js';
  s.onload = () => resolve(true);
  s.onerror = () => { qrLoading = null; resolve(false); };
  document.head.append(s);
}));
function qrSVG(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#17172B"/></svg>`;
}
// the HP slider goes in steps: its positions are 0, 1, 2 ... for HP_MIN, HP_MIN + HP_STEP ...
const HP_STOPS = (HP_MAX - HP_MIN) / HP_STEP;
const hpStop = (hp) => Math.round((hp - HP_MIN) / HP_STEP);
const hpAt = (stop) => HP_MIN + stop * HP_STEP;
const hpText = (hp) => `${icon('heart', 12)}<b class="num">${hp}</b>`;
const turnText = (n) => esc(t('secs', { n }));
function renderLobby(force = false) {
  const st = S.st;
  if (!st) return;
  if (S.view !== 'lobby' || force || !$('#lobby')) {
    setView('lobby');
    const link = `${location.origin}/outlier/#room-${S.code}`;
    show(`
      <div class="lobby" id="lobby">
        <section class="l-invite panel">
          <h3>${t('scan')}</h3>
          <div class="digits" role="img" aria-label="${esc(t('room'))} ${esc(S.code)}">${[...S.code].map((d) => `<b>${esc(d)}</b>`).join('')}</div>
          <div class="qr" id="qr"></div>
          <p class="link" id="link">${esc(link)}</p>
          <button class="btn alt small" id="copy" type="button">${icon('copy', 12)}<span>${t('copy')}</span></button>
        </section>
        <section class="l-main">
          <div class="p-head"><button class="back" id="back" type="button">${icon('back', 12)}<span>${t('leave')}</span></button><h1 class="title small">${t('multi')}</h1></div>
          <div class="l-players"><h3>${t('players')} <span class="num" id="l-count"></span></h3><ul class="roster" id="roster"></ul></div>
          <div class="panel opts" id="l-opts">
            ${rangeOpt('hp', t('hp'), hpStop(st.cfg.hp), 0, HP_STOPS, hpText(st.cfg.hp), S.isHost)}
            ${rangeOpt('turn', t('perTurn'), st.cfg.secs, 5, 20, turnText(st.cfg.secs), S.isHost)}
            ${setChoice(st.cfg.pool, S.isHost)}
          </div>
          <div class="actions" id="l-actions"></div>
          ${S.isHost ? swapMenu('outlier', lang) : ''}
        </section>
      </div>`);
    armed($('#back'), t('leave2'), () => leaveRoom(), () => S.isHost && !!S.st && S.st.pl.length > 1);
    $('#copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); } catch { const sel = getSelection(), r = document.createRange(); r.selectNodeContents($('#link')); sel.removeAllRanges(); sel.addRange(r); }
      $('#copy span').textContent = t('copied');
      sound.play('coin', 0.6);
    });
    loadQr().then((ok) => { const el = $('#qr'); if (ok && el && window.qrcode) el.innerHTML = qrSVG(link); });
    if (S.isHost) {
      const change = () => { save(); host.cfg = { hp: cfg.hp, secs: cfg.turn, pool: cfg.pool }; hostSend(); };
      wireRange('hp', (stop) => hpText(hpAt(stop)), (stop) => { cfg.hp = hpAt(stop); change(); });
      wireRange('turn', turnText, (v) => { cfg.turn = v; change(); });
      wireSet((v) => { cfg.pool = v; change(); });
      wireSwap($('.swap'), S.room, { before: quietLeave });
    }
  }
  paintLobby();
}
function paintLobby() {
  const st = S.st;
  const my = mySlot();
  $('#l-count').textContent = `${st.pl.length}/${MAX_PLAYERS}`;
  setHTML($('#roster'), st.pl.map((p, k) => `<li class="pcard${p[0] === me.pid ? ' me' : ''}${p[3] ? '' : ' away'}" style="--c:var(--p-${k % 8});--c-lo:var(--p-${k % 8}-lo)">${avatar(p[0], k)}<span class="nm">${esc(p[1])}</span>${p[0] === st.h ? `<span class="ptag">${icon('crown', 12)}</span>` : ''}${p[0] === me.pid ? `<span class="ptag you">${t('you')}</span>` : ''}</li>`).join('')
    + (st.pl.length < 2 ? '<li class="pcard empty"><i></i></li>' : ''));
  if (!S.isHost) {
    // the host's settings, to look at
    const set = (id, v, text) => { const el = $(`#${id}`); if (!el) return; el.value = v; el.style.setProperty('--fill-to', `${((v - el.min) / (el.max - el.min)) * 100}%`); setHTML($(`#${id}-val`), text); };
    set('hp', hpStop(st.cfg.hp), hpText(st.cfg.hp));
    set('turn', st.cfg.secs, turnText(st.cfg.secs));
    $$('#set button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.set === st.cfg.pool)));
  }
  const note = st.note ? `<p class="note-box">${icon('bolt', 12)}<span>${esc(t(st.note))}</span></p>` : '';
  if (S.isHost) {
    const ok = st.pl.length >= 2;
    if (setHTML($('#l-actions'), `<button class="btn wide" id="start" type="button"${ok ? '' : ' disabled'}>${icon('play', 24)}<span>${t(ok ? 'start' : 'needOne')}</span></button>${note}`)) {
      $('#start').addEventListener('click', () => { if (!hostStart()) shake($('#start')); });
    }
  } else {
    setHTML($('#l-actions'), `<p class="wait-line">${my < 0 && st.pl.length >= MAX_PLAYERS ? esc(t('fullWatch')) : `<span class="blink">${esc(t('waitStart'))}</span>`}</p>${note}`);
  }
}

// ---------- rooms: playing ----------
// Top to bottom: the HUD (which question, the clock, leaving), the arena (every creature, and what the one
// whose turn it is is typing), the question with the answers given so far under it, and the deck.
function mpSkeleton() {
  return `
    <div class="play mp" id="mp">
      <header class="hud">
        <p class="hud-q"><span id="hud-q"></span><span class="hud-room"><span>${t('room')}</span> <b class="num">${esc(S.code)}</b></span></p>
        <div class="hud-mid">
          <div class="clock" id="clock"><b class="num" id="clock-num"></b><div class="meter flow" id="clock-bar"><i></i></div></div>
          <p class="hud-say" id="hud-say" role="status" hidden></p>
        </div>
        <button class="quiet" id="quit" type="button">${icon('cross', 12)}<span>${t('leave')}</span></button>
      </header>
      <section class="arena" id="arena">
        <ul class="crits" id="crits"></ul>
        <div class="talk" id="talk" hidden></div>
        <div class="fx" id="fx" aria-hidden="true"></div>
      </section>
      <section class="dialog q-box" id="qbox"><span class="chip ink who" id="q-who"></span><p class="q-text" id="q-text"></p></section>
      <section class="said" id="said-box"><ol class="said-list" id="said"></ol></section>
      <div class="deck" id="deck">
        <input id="ans" type="text" maxlength="40" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="send">
        <button class="btn" id="send" type="button"></button>
        <button class="btn warn" id="pass" type="button"></button>
        <button class="btn wide" id="skip" type="button" hidden></button>
        <p class="deck-note" id="deck-note" hidden></p>
      </div>
    </div>`;
}
function wireMp() {
  const input = $('#ans');
  input.addEventListener('input', () => { paintTalk(); pushDraft(); });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    mpSend();
  });
  $('#send').addEventListener('click', mpSend);
  $('#pass').addEventListener('click', mpPass);
  $('#skip').addEventListener('click', hostSkip);
  armed($('#quit'), t('leave2'), () => leaveRoom());
}
function paintMp(prev, quiet = false) {
  const st = S.st;
  const fresh = S.view !== 'mp' || !$('#mp');
  if (fresh) { setView('mp'); show(mpSkeleton()); wireMp(); arenaBg = mountArena($('#arena')); prev = null; }
  const same = !!prev && prev.sid === st.sid && prev.g === st.g && prev.ph !== 'lobby' && prev.ph !== 'end';
  const newQ = !same || prev.qn !== st.qn;
  const newTurn = newQ || prev.k !== st.k;
  if (newTurn || prev.i !== st.i) {
    S.sent = null;
    if (S.hasA && S.room) { S.hasA = false; S.room.presence({ a: null }); }
  }
  if (newQ) {
    S.fx = null;
    clearFx();
    $('#hud-q').textContent = t('qN', { i: st.qn });
    $('#q-who').textContent = st.q.category ? t('bible') : t('qN', { i: st.qn });
    say($('#q-text'), qText(st.q), same && !quiet);
    if (same) $('#ans').value = '';
  }
  // what has just happened is shown as it happens only when we saw the state before it; otherwise the
  // screen is simply drawn as the state says
  const live = same && !quiet;
  if (live) mpFeedback(prev, newQ);      // first: it may hold a creature as it was while an animation catches up
  paintCrits();
  if (fresh || newQ) fitArena();
  paintHud();
  paintTalk();
  paintSaid(same && !newQ ? prev : null);
  paintMpDeck();
  if (st.ph === 'atk' && !live) showDamage(false);
  if (st.ph === 'turn') {
    const ends = performance.now() + st.left;
    const key = `${st.g}:${st.k}:${st.i}`;
    if (!(clock.on && !clock.paused && clock.key === key && Math.abs(clock.ends - ends) < 400)) startClock({ ends, span: st.span, low: 3, mine: st.t === mySlot(), key });
  } else if (st.ph === 'judge') pauseClock(st.left, st.span);
  else stopClock();
  if (!quiet) {
    if (!same) sound.play('start');
    if (st.ph === 'turn' && st.t === mySlot() && (!same || newTurn || prev.ph === 'hold')) {
      sound.play('turn');
      haptic('ok');
      if (fine) $('#ans').focus({ preventScroll: true });
    }
  }
  pushDraft();
}

// the creatures. One <li> each, made once and then only changed, so that a bar which moves is seen to move.
const critHTML = (pid, k) => `
  <div class="crit-top"></div>
  <div class="crit-body"><i class="crit-cur" aria-hidden="true"></i><div class="bob"><img class="sprite px" alt="" draggable="false"></div><img class="ko-mark px" src="${koSrc()}" alt="" draggable="false"></div>
  <div class="crit-card">
    <p class="crit-plate">${avatar(pid, k)}<span class="nm"></span><span class="you-tag"></span></p>
    ${barRow('hp')}
    ${barRow('mp')}
  </div>`;
const critOf = (slot) => { const p = S.st && S.st.pl[slot]; return p ? $(`#crits .crit[data-pid="${p[0]}"]`) : null; };
const bodyOf = (slot) => { const el = critOf(slot); return el ? $('.crit-body', el) : null; };
// what one creature should look like now (with anything an animation is still holding back)
function critView(st, p, k) {
  const [pid, name, hp, here, , lv, mana, inQ] = p;
  const h = held.get(pid) || {};
  const hpNow = h.hp ?? hp;
  return {
    k, pid, name, hp: hpNow, hpMax: st.cfg.hp, lv: h.lv ?? lv, mana: h.mana ?? mana, here: !!here, me: pid === me.pid,
    turn: (st.ph === 'turn' || st.ph === 'judge') && st.t === k,
    dead: hpNow <= 0,                       // out of the game
    down: hpNow > 0 && !inQ,                // out for this question
    win: st.ph === 'atk' && st.atk[0] === k,
  };
}
function applyCrit(el, v) {
  const cl = el.classList;
  cl.toggle('on-turn', v.turn);
  cl.toggle('me', v.me);
  cl.toggle('down', v.down);
  cl.toggle('dead', v.dead);
  cl.toggle('away', !v.here);
  cl.toggle('win', v.win);
  el.style.setProperty('--c', `var(--p-${v.k % 8})`);
  el.style.setProperty('--c-lo', `var(--p-${v.k % 8}-lo)`);
  const img = $('.sprite', el);
  if (img.dataset.lv !== String(v.lv)) { img.dataset.lv = v.lv; img.src = spriteSrc(v.lv); }
  const set = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  set($('.nm', el), v.name);
  set($('.you-tag', el), v.me ? t('you') : '');
  const hp = $('.bar-row.hp', el), mp = $('.bar-row.mp', el);
  $('.meter', hp).style.setProperty('--at', `${clamp((v.hp / v.hpMax) * 100, 0, 100)}%`);
  set($('.num', hp), String(v.hp));
  hp.setAttribute('aria-label', `${t('hp')} ${v.hp}`);
  const top = v.lv >= TOP_LV;
  $('.meter', mp).style.setProperty('--at', `${manaPct(v.lv, v.mana)}%`);
  set($('.num', mp), top ? t('max') : lvText(v.lv));
  mp.classList.toggle('max', top);
  mp.setAttribute('aria-label', `${formName(v.lv)} ${lvText(v.lv)}, ${t('mana')} ${top ? t('max') : `${v.mana}/${MANA_NEED[v.lv - 1]}`}`);
}
function paintCrits() {
  const st = S.st, ul = $('#crits');
  if (!ul || !st) return;
  const have = new Map($$('.crit', ul).map((el) => [el.dataset.pid, el]));
  st.pl.forEach((p, k) => {
    let el = have.get(p[0]);
    have.delete(p[0]);
    if (el && el.dataset.k !== String(k)) { el.remove(); el = null; }
    if (!el) {
      el = document.createElement('li');
      el.className = 'crit';
      el.dataset.pid = p[0];
      el.dataset.k = k;
      el.innerHTML = critHTML(p[0], k);
    }
    if (ul.children[k] !== el) ul.insertBefore(el, ul.children[k] || null);
    applyCrit(el, critView(st, p, k));
  });
  have.forEach((el) => el.remove());
  if (ul.dataset.n !== String(st.pl.length)) { ul.dataset.n = st.pl.length; fitArena(); }
}
// How big the creatures can be drawn, and how many to a row: the largest whole-number scale at which every one of
// them (with the room over its head and its card under it) fits the arena. On a wide screen the arena has a row
// of the page to itself; on a narrow one it takes what the list of answers can spare.
function fitArena() {
  const arena = $('#arena'), ul = $('#crits'), said = $('#said-box');
  if (!arena || !ul || !said || !ul.children.length) return;
  const n = ul.children.length;
  const px = parseFloat(getComputedStyle(arena).getPropertyValue('--px')) || 4;
  const compact = document.body.classList.contains('compact');
  const wide = matchMedia('(min-width: 861px)').matches;
  const first = ul.children[0];
  const extra = $('.crit-top', first).offsetHeight + $('.crit-card', first).offsetHeight + px * 3;
  const cs = getComputedStyle(ul);
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const W = ul.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const gapY = parseFloat(cs.rowGap) || 0;
  const room = wide ? arena.clientHeight : arena.offsetHeight + said.offsetHeight - px * (compact ? 8 : 20);
  const maxS = compact ? 2 : wide ? 9 : innerWidth < 600 ? 4 : 5;
  const minW = compact ? 36 : px * 22;      // narrower than this, a card cannot be read
  let best = null;
  for (let rows = 1; rows <= 2; rows++) {
    if (rows === 2 && n < 4) break;
    const cols = Math.ceil(n / rows);
    const cw = W / cols;
    if (rows === 1 && n >= 4 && cw < minW) continue;
    const s = clamp(Math.min(Math.floor((cw - px * 2) / BOX), Math.floor(((room - padY - gapY * (rows - 1)) / rows - extra) / BOX)), 1, maxS);
    if (!best || s > best.s) best = { cols, s };
  }
  ul.style.setProperty('--cols', best.cols);
  ul.classList.toggle('tight', W / best.cols < px * 34);      // narrow cards: the bars go without their icons
  arena.style.setProperty('--s', best.s);
  // everyone faces the middle
  const A = arena.getBoundingClientRect();
  for (const el of ul.children) { const r = el.getBoundingClientRect(); el.classList.toggle('left', r.left + r.width / 2 > A.left + A.width / 2 + 2); }
  placeTalk();
  $$('#fx .pop').forEach((el) => placeOver(el, el.__anchor));
}

// the middle of the HUD: the clock while someone is answering; otherwise what is going on
function paintHud() {
  const st = S.st, line = $('#hud-say'), box = $('#clock');
  const live = st.ph === 'turn' || st.ph === 'judge';
  box.hidden = !live;
  line.hidden = live;
  if (live) return;
  if (st.ph === 'atk') {
    const w = st.atk[0], p = st.pl[w];
    setHTML(line, `<span class="who" style="--c:var(--p-${w % 8})">${avatar(p[0], w)}<span class="nm">${esc(p[1])}</span></span><b>${esc(t('attack'))}</b>`);
  } else setHTML(line, `<span class="blink">${esc(t('hold'))}</span>`);
}
// what a change in the host's word looks, sounds and feels like
function mpFeedback(prev, newQ) {
  const st = S.st, my = mySlot();
  const wasOf = (slot) => { const p = st.pl[slot]; return p ? prev.pl.find((x) => x[0] === p[0]) : null; };
  // a verdict
  if (st.last && (!prev.last || prev.last[0] !== st.last[0])) {
    const [, slot, kind, , tier] = st.last;
    if (kind === 'ok') {
      const p = st.pl[slot], was = wasOf(slot);
      sound.note(2 + tier * 1.4, slot === my ? 1 : 0.6);
      later(90, () => sound.play('mana', slot === my ? 1 : 0.6));
      if (slot === my) { haptic('ok'); $('#ans').value = ''; }
      // the tier's chip pops over the creature, and its mana goes in
      popAt(bodyOf(slot), `<span class="chip tier t${tier}"><b class="num">+${MANA_GAIN[tier]}</b><span class="tn">${esc(tierName(tier))}</span></span>`, { key: `c${slot}`, ms: 1400 });
      if (p && was && p[5] > was[5]) {
        if (still) evolveAt(bodyOf(slot), p[5], `c${slot}`, slot === my ? 1 : 0.7);
        else {
          // the bar is seen to fill first; then the creature changes
          hold(p[0], { lv: was[5], mana: MANA_NEED[was[5] - 1] });
          later(EVO_MS, () => { release(p[0], 'lv', 'mana'); paintCrits(); const now = S.st.pl[slot]; if (now) evolveAt(bodyOf(slot), now[5], `c${slot}`, slot === my ? 1 : 0.7); if (slot === mySlot()) haptic('ok'); });
        }
      }
    } else {
      S.fx = { kind, slot, text: st.last[3], until: performance.now() + 1500 };
      sound.play('wrong', slot === my ? 1 : 0.6);
      if (slot === my) { haptic('bad'); if (fine) $('#ans').select(); else $('#ans').value = ''; }
      later(0, () => shake($('#talk')));
      setTimeout(() => { if (S.fx && performance.now() >= S.fx.until && S.view === 'mp') { S.fx = null; paintTalk(); } }, 1550);
    }
  }
  // someone is out for this question
  const ko = !!st.ko && (!prev.ko || prev.ko[0] !== st.ko[0]);
  if (ko) {
    const [, slot, why] = st.ko;
    sound.play('faint', slot === my ? 1 : 0.7);
    if (slot === my) haptic('bad');
    flag(critOf(slot), 'fainting', 520);
    popAt(bodyOf(slot), `<span class="chip ink">${esc(t(`why_${why}`))}</span>`, { key: `c${slot}`, ms: 1500 });
  }
  // the question is over: its winner attacks
  if (st.ph === 'atk' && prev.ph !== 'atk') attackFx(prev, ko ? 700 : 0);
  else if (newQ) sound.play('wipe');
}
// The attack: bubbles go from the winner to every other creature, and when they land each one shows what it
// lost, its HP drops, and whoever is left with none sinks. Until then those creatures are held at their old HP.
function attackFx(prev, lead) {
  const st = S.st, [w, hits] = st.atk;
  if (still) { sound.play('attack'); showDamage(false); return; }
  for (const [slot] of hits) { const p = st.pl[slot], was = prev.pl.find((x) => x[0] === p[0]); if (was) hold(p[0], { hp: was[2] }); }
  const on = () => S.st && S.st.ph === 'atk' && S.st.g === st.g && S.st.qn === st.qn;
  later(lead, () => {
    if (!on()) return;
    sound.play('attack');
    flag(critOf(w), 'puff', 420);
    for (const [slot] of hits) shoot(bodyOf(w), bodyOf(slot));
    later(FLY_MS + 140, () => {
      for (const [slot] of hits) release(st.pl[slot][0], 'hp');
      if (!on()) return;
      paintCrits();
      sound.play('hurt');
      if (hits.some(([slot]) => slot === mySlot())) haptic('bad');
      showDamage(true);
      if (hits.some(([slot]) => S.st.pl[slot] && S.st.pl[slot][2] <= 0)) later(320, () => sound.play('drop'));
    });
  });
}
// what the attack took off each creature, over its head for as long as the attack is on screen
function showDamage(live) {
  const st = S.st;
  if (!st || st.ph !== 'atk') return;
  for (const [slot, d] of st.atk[1]) {
    popAt(bodyOf(slot), `<b class="num">-${d}</b>`, { key: `d${slot}`, ms: 0, cls: live ? 'dmg' : 'dmg quiet' });
    if (!live) continue;
    const el = critOf(slot);
    flag(el, 'hit', 320);
    if (st.pl[slot][2] <= 0) flag(el, 'sinking', 640);
  }
}
// What the player whose turn it is has typed so far, in a bubble at their creature, with the seconds they have
// left: their own field on their own screen, their presence on everyone else's.
const FX_KEY = { bad: 'wrong', dup: 'said', err: 'hiccup' };
function paintTalk() {
  const st = S.st, el = $('#talk');
  if (!el || !st) return;
  const live = st.ph === 'turn' || st.ph === 'judge';
  el.hidden = !live;
  if (!live) return;
  const p = st.pl[st.t];
  const mine = p[0] === me.pid;
  let text = '', cls = 'talk', tag = '';
  if (st.ph === 'judge') { text = st.x; cls += ' sent'; tag = `<span class="talk-tag">${st.tr ? esc(t('judgeSlow')) : ''}${DOTS}</span>`; } else {
    if (mine) text = ($('#ans') || {}).value || '';
    else { const peer = S.room ? S.room.peers().find((x) => x.presence && x.presence.pid === p[0]) : null; text = peer && typeof peer.presence.d === 'string' ? peer.presence.d.slice(0, 40) : ''; }
    const fx = S.fx && S.fx.slot === st.t && performance.now() < S.fx.until ? S.fx : null;
    if (fx && (!text || cleanText(text, 40) === fx.text)) { text = fx.text; cls += ' struck'; tag = `<span class="talk-tag bad">${icon('cross', 12)}${esc(t(FX_KEY[fx.kind] || 'wrong'))}</span>`; } else {
      cls += ' typing';
      if (!text && mine) tag = `<span class="talk-tag">${esc(t('yourTurn'))}</span>`;
    }
  }
  if (mine) cls += ' mine';
  if (el.className !== cls) el.className = cls;
  el.style.setProperty('--c', `var(--p-${st.t % 8})`);
  if (setHTML(el, `<span class="talk-txt"><span>${esc(text)}</span></span>${tag}<b class="num talk-sec" id="talk-sec"></b><i class="talk-tail"></i>`)) paintClock();
  placeTalk();
}
const paintDraft = paintTalk;
function placeTalk() {
  const st = S.st, el = $('#talk');
  if (!el || el.hidden || !st) return;
  placeOver(el, bodyOf(st.t), (parseFloat(getComputedStyle(el).getPropertyValue('--px')) || 4) * 3);
}
function paintSaid(prev) {
  const st = S.st, el = $('#said');
  if (!el) return;
  const grew = !!prev && st.ac > prev.ac;
  const hidden = st.ac - st.an.length;
  let html = hidden > 0 ? `<li class="said-note">${esc(t('givenN', { n: hidden }))}</li>` : '';
  html += st.an.map((a, n) => `<li class="said-chip t${a[1]}${grew && n === st.an.length - 1 ? ' new' : ''}" style="--c:var(--p-${a[0] % 8})">${avatar(st.pl[a[0]] ? st.pl[a[0]][0] : '?', a[0])}<b>${esc(pickLang(a[2], a[3]))}</b><span class="tn">${esc(tierName(a[1]))}</span></li>`).join('');
  if (!st.an.length) html = `<li class="said-note">${esc(t('noneYet'))}</li>`;
  if (st.ph === 'atk') {
    const more = st.more.map((m) => [m[0], lang === 'zh' ? m[1] || m[2] : m[2]]).filter((m) => m[1]);
    if (more.length) html += `<li class="said-h">${esc(t('also'))}</li>${more.map((m) => `<li class="chip tier ghost t${m[0]}"><b>${esc(m[1])}</b><span class="tn">${esc(tierName(m[0]))}</span></li>`).join('')}`;
  }
  if (setHTML(el, html)) { const box = $('#said-box'); box.scrollTop = box.scrollHeight; }
}
function paintMpDeck() {
  const st = S.st, my = mySlot();
  const mine = st.pl[my];
  const inGame = !!mine && mine[2] > 0;                              // my creature still has HP
  const down = inGame && !mine[7] && st.ph !== 'atk';               // but it is out for this question
  const myTurn = inGame && st.ph === 'turn' && st.t === my;
  const skip = S.isHost && st.ph === 'atk';
  const over = st.pl.filter((p) => p[2] > 0).length <= 1;
  const input = $('#ans'), send = $('#send'), pass = $('#pass'), note = $('#deck-note'), next = $('#skip');
  const ph = t(myTurn ? 'yourTurn' : down ? 'downQ' : 'ansPh');
  input.hidden = !inGame;
  input.placeholder = ph;
  input.setAttribute('aria-label', ph);
  send.hidden = !inGame || skip;
  send.disabled = !myTurn || !!S.sent;
  send.className = `btn${myTurn ? '' : ' alt'}`;
  send.textContent = t('send');
  pass.hidden = !myTurn;
  pass.disabled = !!S.sent;
  pass.textContent = t('pass');
  next.hidden = !skip;
  next.className = 'btn';
  next.innerHTML = `<span>${t(over ? 'results' : 'next')}</span><kbd class="key">↵</kbd>`;
  note.hidden = inGame;
  if (!inGame) note.innerHTML = mine ? `<img class="ko-mark px" src="${koSrc()}" alt=""><span>${t('out')} · ${t('watching')}</span>` : `<span>${t(st.pl.length >= MAX_PLAYERS ? 'fullWatch' : 'lateJoin')}</span>`;
  $('#mp').classList.toggle('my-turn', myTurn);
  if (skip && !inGame && fine && document.activeElement === document.body) next.focus({ preventScroll: true });
}
function mpSend() {
  const st = S.st;
  if (!st || !S.room) return;
  if (S.isHost && st.ph === 'atk') { hostSkip(); return; }
  const input = $('#ans');
  const my = mySlot();
  if (!(st.ph === 'turn' && st.t === my)) { shake(input); return; }
  const text = cleanText(input.value, 40);
  if (!text) { shake(input); return; }
  if (S.sent) return;
  S.sent = { k: st.k, i: st.i };
  sound.play('select');
  const l = answerLang(text, lang);
  draftSent = null;
  if (S.isHost) { S.room.presence({ d: null }); hostAnswer(me.pid, text, l); } else { S.hasA = true; S.room.presence({ a: { k: st.k, i: st.i, t: text, l }, d: null }); }
  paintMpDeck();
}
function mpPass() {
  const st = S.st;
  if (!st || !S.room || S.sent || !(st.ph === 'turn' && st.t === mySlot())) return;
  S.sent = { k: st.k, i: st.i };
  draftSent = null;
  if (S.isHost) { S.room.presence({ d: null }); hostMiss(me.pid, 'pass'); } else { S.hasA = true; S.room.presence({ a: { k: st.k, i: st.i, p: 1 }, d: null }); }
  paintMpDeck();
}
// Tell the room what is in my field while it is my turn: about eight times a second at most.
let draftTimer = 0, draftAt = 0, draftSent = null;
function pushDraft() {
  const st = S.st;
  if (!S.room || !st) return;
  const mineNow = st.ph === 'turn' && st.t === mySlot() && !S.sent;
  const text = mineNow ? String(($('#ans') || {}).value || '').slice(0, 40) : '';
  if ((text || null) === draftSent) return;
  const gap = 125 - (performance.now() - draftAt);
  clearTimeout(draftTimer);
  if (gap > 0) { draftTimer = setTimeout(pushDraft, gap); return; }
  draftAt = performance.now();
  draftSent = text || null;
  S.room.presence({ d: draftSent });
}

// ---------- rooms: the end ----------
function renderMpFinal(prev) {
  const st = S.st;
  const live = S.view !== 'mpfinal' && !!prev && prev.ph !== 'end';
  const again = S.view === 'mpfinal' && !!$('#mpfinal');
  setView('mpfinal');
  const win = st.rank[0];
  const w = st.pl[win];
  const mine = w && w[0] === me.pid;
  if (!w) return;
  if (!again || prev === null) {
    show(`
      <div class="final mpfinal" id="mpfinal">
        <section class="champ panel" style="--c:var(--p-${win % 8});--c-lo:var(--p-${win % 8}-lo)">
          <p class="f-label">${t('lastOne')}</p>
          <div class="champ-face"><img class="champ-crown" src="/img/crown.png?v=1" alt="" draggable="false"><span class="form-tile big"><span class="bob">${spriteHTML(w[5])}</span></span></div>
          <p class="champ-name">${esc(mine ? t('youWin') : w[1])}</p>
          <p class="champ-form"><span class="who">${avatar(w[0], win)}<span class="nm">${esc(w[1])}</span></span><span class="chip ink"><span class="num">${lvText(w[5])}</span>${esc(formName(w[5]))}</span></p>
          <div class="actions" id="f-actions"></div>
        </section>
        <section class="f-side">
          <ol class="board" id="f-board"></ol>
          ${S.isHost ? swapMenu('outlier', lang) : ''}
          <button class="quiet" id="quit" type="button">${icon('cross', 12)}<span>${t('leave')}</span></button>
        </section>
      </div>`);
    armed($('#quit'), t('leave2'), () => leaveRoom(), () => S.isHost);
    if (S.isHost) wireSwap($('.swap'), S.room, { before: quietLeave });
    if (live) { sound.play(mine ? 'win' : 'lose'); if (mine) haptic('ok'); }
  }
  // everyone's place (the later out, the higher), the form they ended in, and what HP the winner had left
  setHTML($('#f-board'), st.rank.map((slot, n) => {
    const p = st.pl[slot];
    if (!p) return '';
    return `<li class="${p[0] === me.pid ? 'me' : ''}${p[3] ? '' : ' away'}"><span class="rank">${medal(n + 1)}</span><span class="who"><span class="form-tile">${spriteHTML(p[5])}</span>${avatar(p[0], slot)}<span class="nm">${esc(p[1])}</span></span><span class="b-form"><span class="num">${lvText(p[5])}</span><span>${esc(formName(p[5]))}</span></span>${p[2] > 0 ? `<span class="b-hp">${icon('heart', 12)}<b class="num">${p[2]}</b></span>` : `<span class="b-hp"><img class="ko-mark px" src="${koSrc()}" alt="${esc(t('out'))}"></span>`}</li>`;
  }).join(''));
  if (S.isHost) {
    const ok = st.pl.filter((p) => p[3]).length >= 2;
    if (setHTML($('#f-actions'), `<button class="btn" id="again" type="button"${ok ? '' : ' disabled'}>${t('again')}</button><button class="btn alt" id="tolobby" type="button">${t('lobby')}</button>`)) {
      $('#again').addEventListener('click', () => { if (!hostStart()) shake($('#again')); });
      $('#tolobby').addEventListener('click', hostToLobby);
      if (fine && ok) $('#again').focus({ preventScroll: true });
    }
  } else setHTML($('#f-actions'), `<p class="wait-line"><span class="blink">${esc(t('waitHost'))}</span></p>`);
}

// ---------- rooms: the host's side ----------
// The host's browser runs the game: it keeps the players in the order they joined, deals the questions, runs each
// turn's clock, hands each answer to the judge, feeds and evolves the creatures, works out each attack and tells
// everyone what happened (one message, see hostState).
// A guest's answer comes in on their presence as a: { k, i, t, l } (turn, try, text, language) or { k, i, p: 1 }
// (they give up the turn).
//
// A question: the players with HP left answer in turn, starting with `first` (who starts moves on by one each
// question). A valid new answer feeds the creature and passes the turn on; a wrong or repeated one leaves the same
// player to try again in the time left; running out of time, passing, or not being here puts them out for the
// question. When one player is left in, the question is theirs: their creature attacks every other one still
// in the game. Whoever is left with no HP is out of the game; the last one with any has won it.
const host = { sid: '', seq: 0, g: 0, phase: 'lobby', cfg: { hp: HP_START, secs: 10, pool: 'all' }, players: new Map(), order: [], waiting: new Map(), used: new Set(), q: null, qn: 0, turn: '', from: '', first: '', k: 0, tries: 0, ends: 0, left: 0, span: 0, x: '', trouble: false, answers: [], said: new Set(), others: new Map(), last: null, ln: 0, ko: null, kn: 0, atk: null, more: [], outs: 0, rank: [], note: '', sig: '', timer: 0, sendTimer: 0, job: 0 };
const hosting = () => S.isHost && !!S.room;
function hostInit() {
  clearTimeout(host.timer);
  clearTimeout(host.sendTimer);
  Object.assign(host, { sid: Math.random().toString(36).slice(2, 8), seq: 0, g: 0, phase: 'lobby', cfg: { hp: cfg.hp, secs: cfg.turn, pool: cfg.pool }, players: new Map(), order: [], waiting: new Map(), used: new Set(), q: null, qn: 0, turn: '', from: '', first: '', k: 0, tries: 0, x: '', trouble: false, answers: [], said: new Set(), others: new Map(), last: null, ln: 0, ko: null, kn: 0, atk: null, more: [], outs: 0, rank: [], note: '', sig: '', job: host.job + 1 });
}
// a player: `in` is whether they are still in the question being asked, `out` the order they left the game in
const newPlayer = (pid, name, l) => ({ pid, name, lang: l, hp: host.cfg.hp, lv: 1, mana: 0, on: true, out: 0, in: false });
const living = () => host.order.map((pid) => host.players.get(pid)).filter((p) => p.hp > 0);
// the next player still in this question, going round from `pid` in the order they joined
function nextIn(pid) {
  const at = Math.max(0, host.order.indexOf(pid));
  for (let n = 1; n <= host.order.length; n++) {
    const p = host.players.get(host.order[(at + n) % host.order.length]);
    if (p.hp > 0 && p.in) return p.pid;
  }
  return '';
}
function hostPeers() {
  if (!hosting()) return;
  const here = new Map();
  for (const peer of S.room.peers()) {
    const pr = peer.presence || {};
    if (typeof pr.pid !== 'string' || !PID_RE.test(pr.pid)) continue;
    const name = cleanName(pr.n);
    if (name) here.set(pr.pid, { name, lang: pr.l === 'zh' ? 'zh' : 'en', a: pr.a });
  }
  here.set(me.pid, { name: me.name, lang, a: null });
  const open = host.phase === 'lobby';
  for (const [pid, info] of here) {
    let p = host.players.get(pid);
    if (!p) {
      // someone new: straight to the table in the lobby, otherwise in from the next question (or the next game)
      if (!open || host.order.length >= MAX_PLAYERS) { host.waiting.set(pid, info); continue; }
      p = newPlayer(pid, info.name, info.lang);
      host.players.set(pid, p);
      host.order.push(pid);
    }
    p.name = info.name;
    p.lang = info.lang;
    p.on = true;
  }
  for (const pid of [...host.waiting.keys()]) if (!here.has(pid)) host.waiting.delete(pid);
  for (const [pid, p] of host.players) {
    if (here.has(pid)) continue;
    if (open) { host.players.delete(pid); host.order = host.order.filter((x) => x !== pid); } else p.on = false;
  }
  if (open) seatWaiting();
  if (host.phase === 'turn') {
    const p = host.players.get(host.turn);
    const a = here.has(host.turn) ? here.get(host.turn).a : null;
    if (p && !p.on) {
      // the player whose turn it is has dropped: a few seconds to come back, then they are out for the question
      if (host.ends > Date.now() + GONE_MS) { host.ends = Date.now() + GONE_MS; armTimeout(); }
    } else if (host.turn !== me.pid && a && typeof a === 'object' && a.k === host.k && a.i === host.tries) {
      if (a.p) { hostMiss(host.turn, 'pass'); return; }
      if (typeof a.t === 'string' && cleanText(a.t, 40)) { hostAnswer(host.turn, a.t, a.l === 'en' ? 'en' : 'zh'); return; }
    }
  } else if (host.phase === 'hold' && living().filter((p) => p.on).length >= 2) { beginTurn(host.from, 0); return; }
  // tell the room only when the table has changed (this also runs every time someone's typing arrives)
  const sig = JSON.stringify([host.order.map((pid) => { const p = host.players.get(pid); return [pid, p.name, p.on]; }), [...host.waiting.keys()]]);
  if (sig !== host.sig) { host.sig = sig; hostSend(); }
}
// Everything the room needs goes out as one message, and the server passes on nothing over 4,096 bytes. Eight
// players are about 700 bytes and the rest under 600, which leaves room for some 50 ordinary answers; if a
// question runs longer than that, the oldest answers are left out of the message (everyone is told how many).
function hostState() {
  host.seq += 1;
  const ph = host.phase;
  const st = {
    sid: host.sid, seq: host.seq, g: host.g, ph, h: me.pid, cfg: host.cfg,
    pl: host.order.map((pid) => { const p = host.players.get(pid); return ph === 'lobby' ? [pid, p.name, host.cfg.hp, p.on ? 1 : 0, 0, 1, 0, 0] : [pid, p.name, p.hp, p.on ? 1 : 0, p.out, p.lv, p.mana, p.in ? 1 : 0]; }),
  };
  if (host.note) st.note = host.note;
  if (ph === 'lobby') return st;
  Object.assign(st, {
    qn: host.qn, qid: host.q ? host.q.id : '', t: host.order.indexOf(host.turn), k: host.k, i: host.tries, span: host.span,
    left: ph === 'turn' ? Math.max(0, host.ends - Date.now()) : ph === 'judge' ? host.left : 0,
    ac: host.answers.length, an: host.answers.map((a) => a.row),
  });
  if (ph === 'judge') { st.x = host.x; if (host.trouble) st.tr = 1; }
  if (host.last) st.last = host.last;
  if (host.ko) st.ko = host.ko;
  if (ph === 'atk') { st.atk = host.atk; st.more = host.more; }
  if (ph === 'end') st.rank = host.rank;
  while (st.an.length > 1 && bytes(st) > 3600) st.an.shift();
  return st;
}
function hostSend() {
  if (!hosting()) return;
  clearTimeout(host.sendTimer);
  host.sendTimer = setTimeout(() => {
    if (!hosting()) return;
    const st = hostState();
    onState(st);                       // the host does not wait for its own message to come back
    if (S.room) S.room.emit('st', st);
  }, 30);
}
function hostStart() {
  if (!hosting() || (host.phase !== 'lobby' && host.phase !== 'end')) return false;
  // whoever has gone is dropped, whoever was waiting sits down
  for (const [pid, p] of [...host.players]) if (!p.on) host.players.delete(pid);
  host.order = host.order.filter((pid) => host.players.has(pid));
  seatWaiting();
  if (host.order.length < 2) { hostSend(); return false; }
  host.g += 1;
  host.qn = 0;
  host.outs = 0;
  host.rank = [];
  host.last = null;
  host.ko = null;
  host.atk = null;
  host.note = '';
  host.first = '';
  // everyone starts as the smallest creature, with the HP the host chose
  for (const p of host.players.values()) Object.assign(p, { hp: host.cfg.hp, lv: 1, mana: 0, out: 0, in: false });
  beginQuestion();
  return true;
}
function seatWaiting() {
  for (const [pid, info] of [...host.waiting]) {
    if (host.order.length >= MAX_PLAYERS) break;
    host.waiting.delete(pid);
    if (host.players.has(pid)) continue;
    host.players.set(pid, newPlayer(pid, info.name, info.lang));
    host.order.push(pid);
  }
}
function drawQuestion() {
  // with anyone reading English at the table, only questions that have an English version
  const needEn = [...host.players.values()].some((p) => p.on && p.lang === 'en');
  const pool = poolOf(host.cfg.pool, needEn);
  let fresh = pool.filter((q) => !host.used.has(q.id));
  if (!fresh.length) { host.used.clear(); fresh = pool; }
  const q = fresh[Math.floor(Math.random() * fresh.length)];
  host.used.add(q.id);
  return q;
}
function beginQuestion() {
  seatWaiting();                     // whoever joined during the last question comes in now: level 1, full HP
  host.q = drawQuestion();
  host.qn += 1;
  host.answers = [];
  host.said = new Set();
  host.others = new Map();
  host.more = [];
  host.ko = null;
  host.atk = null;
  for (const p of host.players.values()) p.in = p.hp > 0;
  // who starts: anyone for the first question; after that, whoever follows the one who started the last
  const pool = living();
  host.first = host.players.has(host.first) ? nextIn(host.first) : pool[Math.floor(Math.random() * pool.length)].pid;
  beginTurn(host.first, READ_MS);
}
const armTimeout = () => { clearTimeout(host.timer); host.timer = setTimeout(hostTimeout, Math.max(0, host.ends - Date.now()) + GRACE_MS); };
// `pid`'s turn begins, its clock starting after `lead` milliseconds
function beginTurn(pid, lead) {
  clearTimeout(host.timer);
  host.job += 1;
  host.from = pid;
  host.x = '';
  host.trouble = false;
  if (living().filter((p) => p.on).length < 2) {
    // everyone else still in the game has dropped: wait a little for them, then the one who stayed has won
    host.phase = 'hold';
    host.timer = setTimeout(() => { if (hosting() && host.phase === 'hold') hostEnd(); }, HOLD_MS);
    hostSend();
    return;
  }
  host.turn = pid;
  host.k += 1;
  host.tries = 0;
  host.span = host.cfg.secs * 1000;
  host.ends = Date.now() + lead + host.span;
  if (!host.players.get(pid).on) host.ends = Math.min(host.ends, Date.now() + lead + GONE_MS);      // not here: a few seconds to come back
  host.phase = 'turn';
  armTimeout();
  hostSend();
}
function hostTimeout() {
  if (!hosting() || host.phase !== 'turn') return;
  if (Date.now() < host.ends) { armTimeout(); return; }
  const p = host.players.get(host.turn);
  hostMiss(host.turn, p && !p.on ? 'gone' : 'time');
}
function hostAnswer(pid, raw, l) {
  if (!hosting() || host.phase !== 'turn' || pid !== host.turn) return;
  const text = cleanText(raw, 40);
  if (!text) return;
  clearTimeout(host.timer);
  const job = ++host.job;
  host.left = clamp(host.ends - Date.now(), 0, host.span);
  host.phase = 'judge';
  host.x = text;
  host.trouble = false;
  hostSend();
  if (host.said.has(normalize(text))) { hostVerdict('dup', text, 0); return; }
  hostJudge(job, text, l);
}
async function hostJudge(job, text, l) {
  const q = host.q;
  const gone = () => job !== host.job || !hosting();
  for (let attempt = 0; attempt < 3; attempt++) {
    const j = await judge(q, text, l);
    if (gone()) return;
    if (j.ok) {
      // the judge also names a few answers that would have counted: kept for when the question ends
      for (const o of j.others) { const key = normalize(o.text); if (key && !host.others.has(key)) host.others.set(key, { tier: o.tier, zh: j.lang === 'zh' ? o.text : o.alt, en: j.lang === 'en' ? o.text : o.alt }); }
      if (!j.valid) { hostVerdict('bad', text, 0); return; }
      const zh = j.lang === 'zh' ? j.name : (j.alt && j.alt.name) || '';
      const en = j.lang === 'en' ? j.name : (j.alt && j.alt.name) || '';
      const keys = [normalize(j.name), normalize(zh), normalize(en), normalize(text)].filter(Boolean);
      if (keys.some((key) => host.said.has(key))) { hostVerdict('dup', text, 0); return; }
      keys.forEach((key) => host.said.add(key));
      host.answers.push({ row: [host.order.indexOf(host.turn), j.tier, zh.slice(0, 40), en && en !== zh ? en.slice(0, 40) : ''] });
      hostVerdict('ok', j.lang === 'zh' ? zh : en, j.tier);
      return;
    }
    if (j.code === 'refused') { hostVerdict('bad', text, 0); return; }
    if (j.code === 'sampling_disabled') { host.note = 'e_judgeOff'; hostToLobby(); return; }
    host.trouble = true;
    hostSend();
    await wait(1500);
    if (gone()) return;
  }
  // the judge cannot be reached: the turn goes on, with a few seconds at least
  host.left = Math.max(host.left, 5000);
  hostVerdict('err', text, 0);
}
function hostVerdict(kind, text, tier) {
  const pid = host.turn;
  host.last = [++host.ln, host.order.indexOf(pid), kind, text.slice(0, 40), tier];
  host.x = '';
  host.trouble = false;
  if (kind === 'ok') {
    // it counts: the creature takes the tier's mana (and evolves if that fills its bar), and the turn passes on
    feed(host.players.get(pid), MANA_GAIN[tier]);
    beginTurn(nextIn(pid), 0);
    return;
  }
  // wrong, or said already: the same player may try again with the time that is left
  host.tries += 1;
  host.phase = 'turn';
  host.ends = Date.now() + host.left;
  if (host.left <= 0) { hostMiss(pid, 'time'); return; }
  armTimeout();
  hostSend();
}
// no answer (time ran out, they passed, or they are not here): out for this question
function hostMiss(pid, why) {
  if (!hosting() || host.phase !== 'turn' || pid !== host.turn) return;
  clearTimeout(host.timer);
  host.job += 1;
  host.players.get(pid).in = false;
  host.ko = [++host.kn, host.order.indexOf(pid), why];
  const left = living().filter((p) => p.in);
  if (left.length > 1) { beginTurn(nextIn(pid), FAINT_MS); return; }
  endQuestion(left[0]);
}
// one player is left in the question: their creature attacks every other one still in the game
function endQuestion(w) {
  clearTimeout(host.timer);
  host.job += 1;
  if (!w) { beginQuestion(); return; }
  const hits = [];
  const fallen = [];
  for (const p of living()) {
    if (p === w) continue;
    const d = damage(w.lv, p.lv);
    p.hp = Math.max(0, p.hp - d);
    hits.push([host.order.indexOf(p.pid), d]);
    if (p.hp === 0) fallen.push(p);
  }
  // out of the game. Of several finished by one attack, the stronger creature takes the higher place
  fallen.sort((a, b) => a.lv - b.lv || a.mana - b.mana || host.order.indexOf(b.pid) - host.order.indexOf(a.pid)).forEach((p) => { p.out = ++host.outs; });
  host.atk = [host.order.indexOf(w.pid), hits];
  // the answers nobody gave: each once, whichever language the judge first named it in
  const seen = new Set(host.said);
  host.more = [...host.others].filter(([key, o]) => {
    const keys = [key, normalize(o.zh), normalize(o.en)].filter(Boolean);
    if (keys.some((x) => seen.has(x))) return false;
    keys.forEach((x) => seen.add(x));
    return true;
  }).map(([, o]) => [o.tier, (o.zh || '').slice(0, 24), (o.en || '').slice(0, 32)]).sort((a, b) => a[0] - b[0]).slice(0, 6);
  host.phase = 'atk';
  host.timer = setTimeout(hostSkip, host.more.length ? ATK_MS : ATK_MS - 1000);
  hostSend();
}
// after the attack: the next question, or the end
function hostSkip() {
  if (!hosting() || host.phase !== 'atk') return;
  clearTimeout(host.timer);
  if (living().length <= 1) { hostEnd(); return; }
  beginQuestion();
}
function hostEnd() {
  clearTimeout(host.timer);
  host.job += 1;
  // the winner first (whoever still has HP; of those, whoever is still here), then the others, last out first
  const list = host.order.map((pid, slot) => ({ slot, ...host.players.get(pid) }));
  list.sort((a, b) => (b.hp > 0) - (a.hp > 0) || (a.hp > 0 ? (b.on - a.on) || (b.hp - a.hp) : b.out - a.out) || a.slot - b.slot);
  host.rank = list.map((p) => p.slot);
  host.phase = 'end';
  hostSend();
}
function hostToLobby() {
  if (!hosting()) return;
  clearTimeout(host.timer);
  host.job += 1;
  host.phase = 'lobby';
  host.q = null;
  host.last = null;
  host.ko = null;
  host.atk = null;
  for (const [pid, p] of [...host.players]) if (!p.on) host.players.delete(pid);
  host.order = host.order.filter((pid) => host.players.has(pid));
  seatWaiting();
  for (const p of host.players.values()) Object.assign(p, { hp: host.cfg.hp, lv: 1, mana: 0, out: 0, in: false });
  hostSend();
}

// ---------- keys ----------
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const el = document.activeElement;
  if (e.key === 'Escape') {
    const b = $('#back') || $('#quit') || $('#change');
    if (b) { e.preventDefault(); b.click(); }
    return;
  }
  // arrows move through a row of choices, and between the two ways to play
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
  if (step && el && el.matches('.choice button, .mode-card, .cart')) {
    const group = $$('button:not(:disabled)', el.parentElement);
    const next = group[(group.indexOf(el) + step + group.length) % group.length];
    if (next && next !== el) { e.preventDefault(); next.focus(); if (next.matches('.choice button')) next.click(); sound.play('move'); }
    return;
  }
  if (step && S.view === 'menu' && (el === document.body || !el)) { e.preventDefault(); $('.mode-card').focus(); return; }
  if (e.key === 'Enter' && !e.isComposing && (el === document.body || !el)) {
    if (S.view === 'solo') { e.preventDefault(); soloEnter(); } else if (S.view === 'mp' && S.isHost && S.st && S.st.ph === 'atk') { e.preventDefault(); hostSkip(); } else if (S.view === 'final') { e.preventDefault(); startSolo(); }
  }
});

// ---------- language ----------
function render() {
  const v = S.view;
  if (v === 'menu') renderMenu();
  else if (v === 'setup') renderSetup();
  else if (v === 'entry') renderEntry();
  else if (v === 'wait') renderWait();
  else if (v === 'final') renderFinal(false);
  else if (v === 'lobby') renderLobby(true);
  else if (v === 'mpfinal') { S.view = ''; renderMpFinal(null); } else if (v === 'solo') {
    const typed = $('#ans').value, focused = document.activeElement === $('#ans');
    const kept = clock.on ? { ...clock } : null;
    renderSolo();
    paintSolo();
    $('#ans').value = typed;
    if (focused) $('#ans').focus({ preventScroll: true });
    if (kept) startClock(kept);
  } else if (v === 'mp') {
    const typed = $('#ans').value, focused = document.activeElement === $('#ans');
    S.view = '';
    paintMp(null, true);
    $('#ans').value = typed;
    if (focused) $('#ans').focus({ preventScroll: true });
    paintDraft();
  } else if (v === 'broken') renderBroken();
  if (S.offline) setOffline(true);
}
function renderBroken() {
  setView('broken');
  show(`<div class="wait-screen"><p class="broken-ico">${icon('skull', 48)}</p><p class="lead">${t('broken')}</p><button class="btn" id="reload" type="button">${t('reload')}</button></div>`);
  $('#reload').addEventListener('click', () => location.reload());
}
barTools({
  onLang: (l) => {
    lang = l;
    if (S.room) S.room.presence({ l });
    render();
  },
});
$('#bar-home').insertAdjacentHTML('afterbegin', icon('back', 24));
// the host closes the room when its page goes away
window.addEventListener('pagehide', () => { if (S.room && S.isHost && !S.moving) S.room.emit('st', { sid: host.sid, seq: host.seq + 1000, ph: 'closed', h: me.pid, pl: [] }); });

// ---------- start ----------
const hashCode = () => (location.hash.match(/^#room-(\d{4})$/) || [])[1] || '';
async function start() {
  fitViewport();
  if (!loadBank()) { renderBroken(); return; }
  const arr = arrival('outlier');
  if (arr) {
    // the room came here from another game: its host walks straight back in as host, everyone else as guests
    S.arrKey = arr.key;
    if (!me.name) { renderEntry(arr.code); return; }
    S.code = arr.code;
    renderWait();
    const err = await joinRoom(arr.code, arr.key);
    if (err) { S.arrKey = arr.key; S.code = ''; renderEntry(arr.code); $('#error').textContent = t(err); }
    return;
  }
  if (hashCode()) renderEntry(hashCode()); else renderMenu();
}
// a room link opened while the page is already showing: the join screen, with the number filled in
window.addEventListener('hashchange', () => { if (hashCode() && !S.room && ['menu', 'setup', 'entry'].includes(S.view)) renderEntry(hashCode()); });
start();
