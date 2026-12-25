// Bible Guessr · solo, in the hall. The same hall, ring and big screen as the brawl (brawl.css draws them), but the
// player's animal is alone in the ring with a heavy bag. A verse comes up on the screen; where the player says it is
// from is the punch: the closer the guess, the harder it lands.
//
// The bag and the score are the whole game's, not one verse's. One bag hangs there from the first verse to the last,
// and it is as worn as the score is high: a dent at a fifth of the game's full marks, a split seam at two fifths,
// torn and spilling sand at three, burst at four. The score runs up a tall scale that stands at the right of the
// whole screen, outside the hall's ring (#gauge, laid by index.html): each punch adds to it, and it never goes back.
//
// This file only shows it. The game itself (which verse, the clock, the score, the deck where the guess is made) is
// app.js, which calls ask() when a verse is put and show() when it has been answered.
//
// The bag is five pictures, one for each way it can be left (img/bag-0.png … bag-4.png), with its sand (bag-stream,
// bag-pile). The scale is drawn here in boxes (brawl.css) until its picture is made.
import { sound } from '/js/arcade.js';
import { fighterHTML, fitSay } from '/bible/brawl.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// How hard one punch worth `score` of `top` points lands, 0 to 4: how far the bag swings, and the colour of the word
// that jumps out of it (4 is the exact verse).
export const gradeOf = (score, top) => (score >= top ? 4 : score >= top / 2 ? 3 : score >= top / 5 ? 2 : score > 0 ? 1 : 0);
// What the bag has come to with `total` of the game's `max` points won, 0 to 4: whole · dented · a split seam ·
// torn, spilling sand · burst. A step for every fifth of the full marks.
export const wearOf = (total, max) => clamp(Math.floor((total / (max || 1)) * 5 + 1e-9), 0, 4);

// how fast the verse is written on the screen: a letter (or a character) every so many thousandths of a second,
// and never longer than MAX for the whole verse
// How fast a verse is written on the screen: ms a letter, and the most a whole verse may take. Nought: the whole
// verse is up at once (2026-12-13, as in the brawl; it was { zh: 60, en: 24, max: 3200 }).
const TYPE = { zh: 0, en: 0, max: 0 };

// easing for the scale's marker: up fast, a little past, and back
const overshoot = (k) => { const c = 1.9; const x = k - 1; return 1 + (c + 1) * x * x * x + c * x * x; };

export function createGym(env) {
  const { host, side } = env;              // the stage the arena is laid in (#stage-in), and where the scale stands
  const lang = () => env.lang();
  // G: what is on screen. key: which verse of the game · phase: ask | show · t0: when its words began to be written
  // · max: the game's full marks
  let G = null;
  let fitter = null;
  // a font that comes in after the verse was sized changes how wide its words are: size it again then (2026-12-16)
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { if (G && G.text !== null) fitSay($('#say', host)); if (G && G.phase === 'show') fitAns(); });
  let typing = 0;
  let rising = 0;
  const timers = new Set();
  const after = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); if (G && host.isConnected) fn(); }, Math.max(0, ms)); timers.add(id); return id; };
  const stopAll = () => { for (const id of timers) clearTimeout(id); timers.clear(); cancelAnimationFrame(typing); cancelAnimationFrame(rising); };
  const arena = () => $('#arena.gym', host);

  function build() {
    host.dataset.phase = 'gym';
    host.innerHTML = `
      <div class="arena gym" id="arena" style="--crowd:1.3">
        <div class="jumbo-spot"><i class="jumbo-rig"></i><div class="jumbo" id="jumbo" data-state="off">
          <div class="jumbo-glass"><div class="jumbo-pic" id="glass">
            <div class="say" id="say" tabindex="0"><p class="line"><span id="typed"></span><span class="unwritten" id="untyped"></span></p></div>
            <div class="jumbo-ans" id="jumbo-ans"><p class="ans-ref"><b id="jumbo-ref"></b></p><p class="ans-verse" id="ans-verse"></p></div>
            <div class="jumbo-card" id="jumbo-card"></div>
          </div></div>
        </div></div>
        <div class="ring-box" id="field">
          <img class="ring-art" src="/img/ring.png?v=4" alt="" draggable="false">
          <div class="ring" id="ring">
            <i class="bag-shadow" aria-hidden="true"></i>
            <i class="bag-pile" id="bag-pile" aria-hidden="true"></i>
            <div class="gym-bag" id="bag" data-grade="0" aria-hidden="true"><div class="bag-swing" id="bag-swing"><i class="bag-chain"></i><span class="bag-art" id="bag-art">${[0, 1, 2, 3, 4].map((k) => `<img data-g="${k}" src="/img/bag-${k}.png?v=3" alt="" draggable="false">`).join('')}</span><i class="bag-sand"></i></div></div>
            <span class="ft-pop gym-pop" id="bag-pop"></span>
            <div class="ft me" id="gym-me" data-side="l" data-row="f" style="left:31%;--k:0"><div class="ft-body">${fighterHTML(env.fighter(), '', true, env.wear ? env.wear() : null)}</div></div>
          </div>
        </div>
      </div>`;
    // the scale: a number on its head, and under it a slot the score climbs. Four lamps beside the slot, one at
    // every fifth of the way: where the bag gives a little more.
    if (side) {
      side.innerHTML = `<div class="sc-in" id="sc-in" style="--at:0">
          <b class="sc-read num" id="sc-read">0</b>
          <div class="sc-tube"><i class="sc-fill"></i>${[1, 2, 3, 4].map((k) => `<i class="sc-lamp" data-k="${k}" style="bottom:${k * 20}%"></i>`).join('')}<i class="sc-puck"></i></div>
        </div>`;
    }
    // the verse is set as large as the glass allows, and again whenever the glass changes size
    if (fitter) fitter.disconnect();
    fitter = new ResizeObserver(() => { if (G && G.text !== null) fitSay($('#say', host)); if (G && G.phase === 'show') fitAns(); });
    fitter.observe($('#say', host));
  }

  // ---------- the big screen ----------
  function screen(state) {
    const el = $('#jumbo', host);
    if (!el || el.dataset.state === state) return;
    el.dataset.state = state;
    if (state !== 'ans') { el.parentElement.classList.remove('roomy'); el.parentElement.style.height = ''; }      // let down for a long verse's answer: drawn up again
    const glass = $('#glass', host);
    if (glass && !reduced) { glass.classList.remove('tune'); void glass.offsetWidth; glass.classList.add('tune'); }
  }
  // the words come one at a time; how far they have got is a matter of the clock alone
  function typeTo() {
    const typed = $('#typed', host), rest = $('#untyped', host);
    if (!typed || !G || G.text === null) return true;
    const chars = Array.from(G.text);
    const per = Math.min(lang() === 'zh' ? TYPE.zh : TYPE.en, TYPE.max / (chars.length || 1));
    const since = Date.now() - G.t0;
    const n = G.phase !== 'ask' ? chars.length : since < 0 ? 0 : reduced || !(per > 0) ? chars.length : clamp(Math.floor(since / per), 0, chars.length);
    if (n !== G.shown) {
      if (n > G.shown && G.shown >= 0 && Math.floor(n / 3) > Math.floor(G.shown / 3) && n < chars.length) sound.play('type', 0.5);
      G.shown = n;
      typed.textContent = chars.slice(0, n).join('');
      rest.textContent = chars.slice(n).join('');
      typed.classList.toggle('caret', n < chars.length);
      // keep the line being written in sight
      const box = $('#say', host);
      if (box && box.scrollHeight > box.clientHeight + 2 && n < chars.length) {
        const lh = parseFloat(getComputedStyle(box).lineHeight) || 24;
        const first = rest.getClientRects()[0];
        const want = first ? first.top - box.getBoundingClientRect().top + box.scrollTop : 0;
        if (want > box.scrollTop + box.clientHeight - lh * 1.2) box.scrollTop = want - box.clientHeight + lh * 1.6;
      }
    }
    return n >= chars.length;
  }
  function type() {
    cancelAnimationFrame(typing);
    if (!G || G.phase !== 'ask') return;
    if (!typeTo()) typing = requestAnimationFrame(type);
  }

  // ---------- the bag and the scale, as they stand ----------
  function setBag(wear) {
    const bag = $('#bag', host);
    if (!bag) return;
    bag.dataset.grade = String(wear);
    const pile = $('#bag-pile', host);
    pile.dataset.on = wear >= 3 ? String(wear) : '';
  }
  // total: the number on its head · at: how far up the slot the marker stands (the game's full marks are the top)
  function setScale(total, at = total / G.max) {
    const el = side && $('#sc-in', side);
    if (!el) return;
    el.style.setProperty('--at', clamp(at, 0, 1.02).toFixed(4));
    $('#sc-read', side).textContent = env.fmt(total);
    for (const lamp of el.querySelectorAll('.sc-lamp')) lamp.classList.toggle('on', total / G.max >= Number(lamp.dataset.k) / 5 - 1e-9);
    side.setAttribute('aria-label', `${env.fmt(total)} / ${env.fmt(G.max)}`);
  }
  const again = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
  function pop(text, cls) {
    const at = $('#bag-pop', host);
    if (!at || !text) return;
    const b = document.createElement('b');
    b.className = `bw-pop tier ${cls}`;
    b.textContent = text;
    at.append(b);
    setTimeout(() => b.remove(), 1500);
  }

  // ---------- a verse is put ----------
  // text: the verse's words (null while they are on their way) · failed: they could not be had · words: what to say
  // on the screen meanwhile · onRetry: try again for them · total: the score so far · max: the game's full marks
  function ask({ key, text, failed, words, onRetry, total = 0, max = env.top }) {
    const made = !arena();
    if (made) build();
    if (!G || G.key !== key || made) {
      stopAll();
      rising = 0;
      G = { key, phase: 'ask', text: null, t0: 0, shown: -1, done: null, max };
      // the bag and the scale are as the last punch left them: nothing is new for a new verse
      setBag(wearOf(total, max));
      setScale(total);
      $('#gym-me', host).classList.remove('swing', 'win');
    }
    G.phase = 'ask';
    const card = $('#jumbo-card', host);
    if (failed) {
      card.innerHTML = `<div class="card-in"><p class="card-say bad">${esc(words.oops)}</p><button class="btn small" id="gym-retry" type="button">${esc(words.retry)}</button></div>`;
      $('#gym-retry', host).addEventListener('click', onRetry);
      screen('card');
      return;
    }
    if (text === null) {
      card.innerHTML = `<p class="card-say"><span class="caret">${esc(words.fetching)}</span></p>`;
      screen('card');
      return;
    }
    if (G.text !== text) {
      if (!G.t0) { G.t0 = Date.now() + 260; if (!reduced) sound.play('tick'); }
      G.text = text;
      G.shown = -1;
      const say = $('#say', host);
      say.lang = lang() === 'zh' ? 'zh-Hans' : 'en';
      // all of it is laid out at once (what is not yet written is only unseen), so its size can be settled now
      $('#typed', host).textContent = '';
      $('#untyped', host).textContent = text;
      screen('on');      // first: the screen is drawn up from the last answer, so the verse is measured on the glass as it hangs
      fitSay(say);
    }
    screen('on');
    type();
  }

  // ---------- it has been answered ----------
  // ref: where the verse is from · text: its words · score: what this punch
  // won, and the word for how near it was · punched: false when no guess was made at all (time ran out) · total: the
  // score with this punch in it · max: the game's full marks
  // The answer on the big screen: where the verse is from, and under it the whole verse, never cut short. The verse
  // is set as large as the glass allows. A long one that will not fit the screen as it hangs has the screen let
  // down over the far side of the ring (.roomy) for as long as the answer is up, no further than the verse needs
  // (ANS_DROPS, in hundredths of the hall's height: the last of them reaches the fighter's head). A verse too long
  // even for that (the longest ones, on a phone) has the reference over it set smaller (.tight) and the screen let
  // down over the ring itself (ANS_FAR): the punch has landed by then. Only if all of that fails does it scroll.
  const ANS_SIZES = [24, 21, 18, 16, 14];
  const ANS_DROPS = [46, 52, 58, 64];
  const ANS_FAR = [76, 88, 98];
  function fitAns() {
    const box = $('#jumbo-ans', host), v = $('#ans-verse', host), spot = $('.jumbo-spot', host);
    if (!box || !v || !spot) return;
    const fits = (sizes) => sizes.some((px) => { v.style.fontSize = `${px}px`; return v.scrollHeight <= v.clientHeight + 1; });
    const drops = (list, sizes) => sizes.some((px) => list.some((drop) => { spot.style.height = `${drop}cqh`; return fits([px]); }));
    v.style.overflowY = 'hidden';
    spot.classList.remove('roomy');
    spot.style.height = '';
    box.classList.remove('tight');
    if (!box.clientHeight || fits(ANS_SIZES)) return;
    spot.classList.add('roomy');
    if (drops(ANS_DROPS.slice(0, 2), [18, 16])) return;      // clear of the fighter's head, at a size easy to read
    if (drops(ANS_DROPS, [18, 16, 14])) return;
    box.classList.add('tight');
    if (drops([ANS_DROPS[ANS_DROPS.length - 1], ...ANS_FAR], [14, 13, 12])) return;
    v.style.overflowY = 'auto';
  }
  function show({ key, ref, text, score, verdict, punched, total = score, max = env.top }) {
    if (!arena()) build();
    const fresh = !!G && G.key === key && G.phase === 'ask';
    if (!G || G.key !== key) G = { key, phase: 'show', text, t0: 0, shown: -1, done: null, max };
    cancelAnimationFrame(typing);
    G.phase = 'show';
    G.max = max;
    $('#jumbo-ref', host).textContent = ref;
    const v = $('#ans-verse', host);
    v.textContent = text;
    v.lang = lang() === 'zh' ? 'zh-Hans' : 'en';
    v.scrollTop = 0;
    screen('ans');
    fitAns();
    const grade = punched ? gradeOf(score, env.top) : 0;
    const wear = wearOf(total, max);
    if (!fresh || reduced) {
      // nothing to act out (the page was only painted again, or the reader asked for less motion): as it ended
      if (!fresh && G.done === null && rising) return;       // the punch is still being thrown: leave it be
      cancelAnimationFrame(rising);
      rising = 0;
      setBag(wear);
      setScale(total);
      G.done = grade;
      return;
    }
    G.done = null;
    // after the deck under the arena has been laid out again: where things stand is measured for the punch
    requestAnimationFrame(() => { if (G && G.key === key && G.phase === 'show') punch({ grade, wear, score, total, verdict, punched }); });
  }

  // The punch is slow enough to be watched: the animal draws back, runs at the bag, holds the blow a moment, and
  // walks back. PUNCH_MS is all of it; the glove meets the bag LAND of the way through (brawl.css: gym-run).
  const PUNCH_MS = 1500;
  const LAND = 0.44;
  function punch({ grade, wear, score, total, verdict, punched }) {
    const me = $('#gym-me', host);
    const bag = $('#bag', host);
    const art = $('#bag-art', host);
    if (!me || !bag) return;
    rising = 1;      // from now until the scale has settled
    const land = () => {
      if (punched) {
        const was = Number(bag.dataset.grade) || 0;
        setBag(wear);
        again($('#bag-swing', host), `sw-${grade}`);
        sound.play('land');
        if (grade >= 3) sound.play('hurt', 0.6);
        // a star where the glove met it
        const star = document.createElement('i');
        star.className = `gym-pow g${grade}`;
        const a = art.getBoundingClientRect(), r = $('#ring', host).getBoundingClientRect();
        star.style.left = `${a.left - r.left + a.width * 0.08}px`;
        star.style.top = `${a.top - r.top + a.height * 0.61}px`;
        $('#ring', host).append(star);
        setTimeout(() => star.remove(), 400);
        if (wear === 4 && was < 4) burst(a, r);       // this is the punch that bursts it
      }
      pop(verdict, ['', 'graze', 'hit', 'heavy', 'best'][grade]);
      rise(total - score, total, grade);
    };
    if (!punched) { land(); return; }
    // far enough that the glove of the punch picture meets the bag's side
    const glove = ($('.fighter img.hit', me) || $('.fighter', me)).getBoundingClientRect(), b = art.getBoundingClientRect();
    me.style.setProperty('--dx', `${Math.max(0, b.left + b.width * 0.02 - glove.right).toFixed(1)}px`);
    me.style.setProperty('--per', `${PUNCH_MS}ms`);
    again(me, 'swing');
    sound.play('move', 0.5);
    after(PUNCH_MS * LAND, land);
    after(PUNCH_MS, () => { me.classList.remove('swing'); if (grade === 4) me.classList.add('win'); });
  }
  // what flies out of a bag that bursts
  function burst(a, r) {
    const ring = $('#ring', host);
    const FILLS = ['#DCB264', '#DCB264', '#B88B44', '#C8523E', '#F0D9AA', '#90453C'];
    for (let i = 0; i < 18; i++) {
      const bit = document.createElement('i');
      bit.className = 'gym-bit';
      const ang = (-Math.PI * (0.08 + 0.84 * (i / 17)));           // a fan over the top, left to right
      const far = a.width * (0.9 + Math.random() * 1.3);
      bit.style.left = `${a.left - r.left + a.width * (0.3 + Math.random() * 0.4)}px`;
      bit.style.top = `${a.top - r.top + a.height * (0.55 + Math.random() * 0.25)}px`;
      bit.style.setProperty('--dx', `${(Math.cos(ang) * far).toFixed(1)}px`);
      bit.style.setProperty('--dy', `${(Math.sin(ang) * far * 0.9).toFixed(1)}px`);
      bit.style.setProperty('--fall', `${(a.height * (0.5 + Math.random() * 0.4)).toFixed(1)}px`);
      bit.style.background = FILLS[i % FILLS.length];
      bit.style.animationDelay = `${Math.round(Math.random() * 60)}ms`;
      ring.append(bit);
      setTimeout(() => bit.remove(), 1100);
    }
  }
  // the scale's marker runs up from where it stood to the new score, a little past it, and settles; the number on
  // its head counts along
  function rise(from, to, grade) {
    const ms = 900, t0 = performance.now();
    const a0 = from / G.max, a1 = to / G.max;
    let lastTick = 0;
    const step = (now) => {
      if (!G || !arena()) { rising = 0; return; }
      const k = clamp((now - t0) / ms, 0, 1);
      setScale(Math.round(from + (to - from) * clamp(k * 1.25, 0, 1)), a0 + (a1 - a0) * overshoot(k));
      if (to > from && k < 0.8 && now - lastTick > 70) { lastTick = now; sound.note(2 + (a0 + (a1 - a0) * k) * 10, 0.35); }
      if (k < 1) { rising = requestAnimationFrame(step); return; }
      rising = 0;
      setScale(to);
      G.done = grade;
    };
    rising = requestAnimationFrame(step);
  }

  return {
    ask, show,
    // the animal was changed while the arena is up
    refresh() { const me = $('#gym-me .ft-body', host); if (me) me.innerHTML = fighterHTML(env.fighter(), '', true, env.wear ? env.wear() : null); },
    close() { stopAll(); rising = 0; G = null; if (fitter) { fitter.disconnect(); fitter = null; } if (side) side.innerHTML = ''; },
  };
}
