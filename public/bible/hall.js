// Bible Guessr · the hall before a fight. The menus and the room are in the same boxing hall as the game (brawl.css
// draws it: the ring, the big screen, the fighters), and this file puts on what happens there meanwhile.
//
// attract()  the menu and solo's settings: a title screen that can be played with. The big screen carries the
//            game's name. On the menu the two ways in (solo, a brawl) are two lit signs that stand in the hall at
//            the ring's sides (in front of it on a narrow screen): attract({ signs }) puts them up. In the ring stand the player's animal and a challenger: the pointer leads the player's
//            animal about the ring and a click throws its punch; the challenger is the computer's, and it comes at
//            you. Whoever is knocked down, the bell rings, and the next animal in line walks in. Along the ring's
//            apron a band of lamps carries today's verse, and a tap on it says where the verse is from.
// lineup()   a room that is filling. The big screen carries the room's number, its code to scan and its link;
//            everyone who is in stands in the ring as the animal they picked, the computer's fighters too.
//
// It only shows things: app.js says who is in the room. The verses of the day are /daily.json
// (bible-tools/build_daily.py writes it): one a day, the same for everyone whose calendar shows the same date.
import { icon, typeOut } from '/js/arcade.js';
import { fighterHTML, FIGHTERS } from '/bible/brawl.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const T = {
  en: {
    today: "Today's verse", where: 'Where?', bell: 'Ring the bell', hint: mouse ? 'Click to punch' : 'Tap to punch', miss: 'Miss',
    room: 'Room', copy: 'Copy link', host: 'Host', me: 'You',
  },
  zh: {
    today: '今日经文', where: '出处？', bell: '敲铃开打', hint: mouse ? '点击出拳' : '点一下出拳', miss: '打空',
    room: '房间号', copy: '复制链接', host: '房主', me: '我',
  },
};

// ---------- the verse of the day ----------
// /daily.json is { v: [[book, 书卷, chapter, verse, words, 经文, short book], ...] } in the order they are shown.
// Add ?day=1 to the address to see tomorrow's verse, ?day=2 for the day after, and so on.
const DAY_MS = 864e5;
const AHEAD = Math.round(Number(new URLSearchParams(location.search).get('day'))) || 0;
const dayNumber = () => { const d = new Date(Date.now() + AHEAD * DAY_MS); return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS); };
let dailyList = null;
const dailyVerses = () => {
  if (!dailyList) {
    dailyList = fetch('/daily.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d) => (d.v && d.v.length ? d.v : null))
      .catch(() => { dailyList = null; return null; });      // no verse today: the band stays dark, and is asked for again next time
  }
  return dailyList;
};
const RIBBON_SPEED = 46;      // px a second, when a verse is longer than the band

// ---------- sparring on the menu ----------
// Places are in hundredths of the ring's width. Lengths that depend on how big the animals stand are in
// fighter-widths. Times are ms.
const SPAR = {
  hp: 80, jab: 8, hit: 14,                  // what each starts with · what the player's punch takes · what the challenger's takes
  tougher: [12, 144, 25, 260],              // every challenger beaten in a row: the next has this much more (up to this), and draws back this much quicker (down to this)
  left: 15, right: 85, home: [31, 69],      // the ropes · where each stands when nothing is on
  walk: 58, stalk: 30, rush: 62, flee: 120, shove: 260,      // speeds: hundredths of the ring a second
  gap: 0.6, reach: 0.96, knock: 0.4,        // as near as two can stand · how far a punch lands · how far a hit throws
  land: 95,                                 // from the start of a punch to where it lands
  cool: 320,                                // before the player can punch again
  reel: 240,                                // a hit challenger is out of its stride for this long
  wind: 400,                                // the challenger draws back before it punches: the time to get out of the way
  quiet: 4000,                              // nothing from the player for this long: the challenger holds off
  over: 14000,                              // and for this long: the bout is called off
  rest: 2800,                               // somebody is down: until the next one walks in
};

// where n fighters stand in the ring: half on each side, facing in (the same places as in a brawl)
function spots(n) {
  const left = Math.ceil(n / 2);
  return Array.from({ length: n }, (_, k) => {
    const onLeft = k < left;
    const m = onLeft ? left : n - left;
    const j = onLeft ? k : k - left;
    const x = Math.min(43, 32 + 5 * (m - 1)) - j * (m > 1 ? Math.min(14, 28 / (m - 1)) : 0);
    const front = (m - 1 - j) % 2 === 0;
    return { x: onLeft ? x : 100 - x, row: front ? 'f' : 'b', side: onLeft ? 'l' : 'r' };
  });
}

// env: { host, lang(), fighter(), ref(b, c, v), tag(), sound(name, v), store: { get, set } }
export function createHall(env) {
  const { host } = env;
  const lang = () => env.lang();
  const t = (key) => (T[lang()] || T.en)[key] ?? key;
  let rest = 'name';        // what the title screen's big screen shows between knockouts: the game's name, or (while solo is being set) an example verse
  let typing = null;        // the example verse, while it is being typed out
  let mode = '';           // '' | 'show' | 'lineup'
  let run = 0;             // every start has a number: whatever an older start still has waiting gives up
  let shown = '';          // what the arena on screen was built for
  let people = '';         // who the ring on screen was drawn for
  let seen = new Set();    // who has already walked in
  let ticking = 0;         // the sparring's animation frame
  let fitter = null;
  const timers = new Set();
  const live = (mine) => mine === run && host.isConnected && !!$('#hall-arena', host);
  const sleep = (ms, mine) => new Promise((done) => {
    const id = setTimeout(() => { timers.delete(id); done(live(mine)); }, ms);
    timers.add(id);
  });
  function stop() {
    run += 1;
    for (const id of timers) clearTimeout(id);
    timers.clear();
    cancelAnimationFrame(ticking);
    ticking = 0;
    if (fitter) { fitter.disconnect(); fitter = null; }
  }
  const frame = (cls, glass, ring, more = '') => `
    <div class="arena hall-arena ${cls}" id="hall-arena">
      ${more}
      <div class="jumbo-spot"><i class="jumbo-rig"></i><div class="jumbo" id="hall-jumbo" data-state="off">
        <div class="jumbo-glass"><div class="jumbo-pic" id="hall-glass">${glass}</div></div>
      </div></div>
      <div class="ring-box">
        <img class="ring-art" src="/img/ring.png?v=3" alt="" draggable="false">
        <div class="ring" id="hall-ring">${ring}</div>
      </div>
    </div>`;
  function screen(state) {
    const el = $('#hall-jumbo', host);
    if (!el || el.dataset.state === state) return;
    el.dataset.state = state;
    const glass = $('#hall-glass', host);
    if (glass && !reduced) { glass.classList.remove('tune'); void glass.offsetWidth; glass.classList.add('tune'); }
  }
  function pop(el, text, cls) {
    const at = el && $('.ft-pop', el);
    if (!at) return;
    const b = document.createElement('b');
    b.className = `bw-pop ${cls}`;
    b.textContent = text;
    at.append(b);
    setTimeout(() => b.remove(), 1500);
  }
  // start a one-shot animation over again, even while it is still running
  const again = (el, cls) => { if (!el) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

  // ---------- the menu: a title screen that can be played with ----------
  const rival = () => (env.fighter() + 3) % FIGHTERS.length;
  const ft = (id, an, side, x, k, more = '') => `
    <div class="ft" id="${id}" data-side="${side}" data-row="f" style="left:${x}%;--k:${k}">
      ${more}<div class="ft-bars"><i class="hpb"><u></u><b></b></i></div>
      <div class="ft-body">${fighterHTML(an, '', true)}</div><span class="ft-pop"></span>
    </div>`;
  // The menu's ways in: each a small screen in the big one's steel case and bulbs, on a post, with the player's
  // animal on it (and the bag, or a rival). signs: [{ id, name, sub, with: 'bag' | 'rival' }], or null for none
  // (solo's settings are in the same hall without them). app.js gives each its click.
  const signHTML = (s, k) => `
      <button class="hall-sign" id="${esc(s.id)}" type="button" data-side="${k ? 'r' : 'l'}">
        <span class="hs-case"><span class="hs-glass">
          <span class="hs-pair">${fighterHTML(env.fighter())}${s.with === 'rival' ? fighterHTML(rival()) : '<i class="mini-bag"></i>'}</span>
          <b class="hs-name">${esc(s.name)}</b>
          <small class="hs-sub">${esc(s.sub)}</small>
        </span></span>
        <i class="hs-post" aria-hidden="true"></i>
      </button>`;
  function putSigns(signs) {
    const arena = $('#hall-arena', host);
    if (!arena) return;
    const want = signs && signs.length ? JSON.stringify(signs) : '';
    const box = $('.hall-signs', arena);
    arena.classList.toggle('signed', !!want);
    if (box && box.dataset.for === want) return;
    if (box) box.remove();
    if (!want) return;
    arena.insertAdjacentHTML('beforeend', `<nav class="hall-signs">${signs.map(signHTML).join('')}</nav>`);
    $('.hall-signs', arena).dataset.for = want;
  }
  // prep: solo is being set under the hall, so the big screen is the example verse's (sample, card)
  function attract({ signs = null, prep = false } = {}) {
    const key = `show/${lang()}/${env.fighter()}`;
    rest = prep ? 'sample' : 'name';
    if (mode === 'show' && shown === key && $('#hall-arena', host)) {
      putSigns(signs);
      $('#hall-arena', host).classList.toggle('prep', prep);
      if ($('#hall-jumbo', host).dataset.state !== 'ko') screen(rest);
      return;
    }
    stop();
    mode = 'show';
    shown = key;
    const known = !!env.store.get('clack-bible-sparred', false);
    host.innerHTML = frame(`hall-title${known ? ' known' : ''}`, `
        <div class="hall-name"><img class="hn-emblem" src="/img/emblem.png?v=3" alt="" width="381" height="373" draggable="false"><div class="hn-words"><h1 class="hn-mark" translate="no">Bible Guessr</h1><p class="hn-tag">${esc(env.tag())}</p></div></div>
        <div class="hall-ko" aria-hidden="true"><b>K.O.</b></div>
        <div class="hall-sample"><p class="smp-verse" id="smp-verse"><i class="smp-tag" id="smp-tag"></i><span id="smp-text"></span></p><div class="smp-foot"><ol class="smp-pips" id="smp-pips" aria-hidden="true"></ol><b class="smp-time" id="smp-time"></b></div></div>`, `
        ${ft('hall-a', env.fighter(), 'l', SPAR.home[0], 0, `<i class="hall-hint" aria-hidden="true">${esc(t('hint'))}</i>`)}
        <b class="hall-mark" id="hall-mark" aria-hidden="true">VS</b>
        ${ft('hall-b', rival(), 'r', SPAR.home[1], 1)}
        <button class="hall-ribbon" id="hall-ribbon" type="button" hidden></button>
        <button class="hall-bell" id="hall-bell" type="button" aria-label="${esc(t('bell'))}"><img src="/img/bell.png?v=3" alt="" width="357" height="350" draggable="false"><img class="rung" src="/img/bell-ring.png?v=3" alt="" width="418" height="350" draggable="false"></button>`);
    $('#hall-arena', host).style.setProperty('--crowd', '1.3');
    $('#hall-jumbo', host).dataset.state = rest;
    $('#hall-arena', host).classList.toggle('prep', prep);
    putSigns(signs);
    today(run);
    spar(run);
  }

  // Today's verse on the band of lamps along the ring's apron. It says the verse and asks where it is from; a tap
  // answers, and the answer stays up for the rest of the day. A verse too long for the band runs along it.
  async function today(mine) {
    const list = await dailyVerses();
    if (!live(mine)) return;
    const el = $('#hall-ribbon', host);
    if (!el || !list) return;
    const n = dayNumber();
    const v = list[((n % list.length) + list.length) % list.length];
    const zh = lang() === 'zh';
    const text = v[zh ? 5 : 4];
    const ref = `${v[zh ? 1 : 0]} ${v[2]}:${v[3]}`;
    let told = env.store.get('clack-bible-day', 0) === n;
    const words = `<span class="hr-text">${esc(text)}</span>`;
    el.innerHTML = `<b class="hr-tag">${esc(t('today'))}</b><span class="hr-run" lang="${zh ? 'zh-Hans' : 'en'}"><span class="hr-move">${words}${words}</span></span><i class="hr-ref"></i>`;
    const move = $('.hr-move', el), box = $('.hr-run', el);
    const paint = () => {
      $('.hr-ref', el).textContent = told ? ref : t('where');
      el.classList.toggle('told', told);
      el.setAttribute('aria-label', `${t('today')}: ${text} ${told ? ref : t('where')}`);
    };
    // runs only if one telling of the verse is wider than the band
    const fit = () => {
      move.classList.remove('run');
      const first = move.firstElementChild;
      const one = first.getBoundingClientRect().width;                                       // the verse and the gap after it
      const words = one - (parseFloat(getComputedStyle(first).paddingRight) || 0);
      const long = words > box.clientWidth - (parseFloat(getComputedStyle(box).paddingLeft) || 0);
      el.classList.toggle('long', long);
      if (!long || reduced) return;
      move.style.animationDuration = `${Math.max(8, Math.round(one / RIBBON_SPEED))}s`;
      void move.offsetWidth;
      move.classList.add('run');
    };
    paint();
    el.hidden = false;
    el.addEventListener('click', () => {
      if (told) return;
      told = true;
      env.store.set('clack-bible-day', n);
      env.sound('select');
      paint();
      fit();
    });
    fit();
    fitter = new ResizeObserver(fit);
    fitter.observe(el);
  }

  // The ring on the menu. The player's animal (a) follows the pointer along the ring and punches on a click; the
  // challenger (b) is run from here. Nothing is at stake and nothing is kept but the tally on the canvas.
  function spar(mine) {
    const arena = $('#hall-arena', host), ring = $('#hall-ring', host);
    const mark = $('#hall-mark', host), bell = $('#hall-bell', host);
    const A = { el: $('#hall-a', host), x: SPAR.home[0], hp: SPAR.hp, most: SPAR.hp, shove: 0, busy: 0 };
    const B = { el: $('#hall-b', host), x: SPAR.home[1], hp: SPAR.hp, most: SPAR.hp, shove: 0, an: rival() };
    const score = [0, 0];
    let streak = 0;            // challengers beaten one after another
    let on = false;            // a bout is being fought
    let down = false;          // somebody is on the canvas: nothing happens until the next one walks in
    let armed = !reduced;      // does the animal follow the pointer? (asked for less motion: only once the ring has been clicked)
    let inside = false;        // the pointer is over the ring
    let aim = null;            // where it is
    let heard = 0;             // when the player last did anything
    let missed = 0;            // when "miss" was last said
    let last = 0;
    let foe = { does: 'wait', until: 0, took: 0, tookAt: 0 };

    const width = () => { const w = ring.clientWidth; return w ? ($('.fighter', A.el).offsetWidth / w) * 100 : 16; };
    const place = (F) => { F.el.style.left = `${F.x.toFixed(2)}%`; };
    const bar = (F) => F.el.style.setProperty('--hp', `${Math.round((F.hp / F.most) * 100)}%`);
    const fill = () => { for (const F of [A, B]) { F.hp = F.most; F.shove = 0; bar(F); } };
    // a step towards `to`, no longer than `most`: says whether it moved
    const step = (F, to, most) => {
      const d = to - F.x;
      if (Math.abs(d) < 0.05) return false;
      F.x += clamp(d, -most, most);
      return true;
    };
    function ding() {
      again(bell, 'struck');
      again($('.ring-box', arena), 'lit');
    }
    function wake() {
      if (ticking || !live(mine)) return;
      last = performance.now();
      ticking = requestAnimationFrame(tick);
    }

    function begin() {
      if (on || down) return;
      on = true;
      fill();
      arena.classList.add('bout', 'known');
      env.store.set('clack-bible-sparred', true);
      foe = { does: 'stalk', until: performance.now() + 450 + Math.random() * 500, took: 0, tookAt: 0 };
      ding();
      env.sound('bell');
      wake();
    }
    // nobody has played for a while: both go back to their corners
    function callOff() {
      on = false;
      arena.classList.remove('bout');
      B.el.classList.remove('wind');
      fill();
      foe = { does: 'wait', until: 0, took: 0, tookAt: 0 };
    }

    // the player's punch
    function swing() {
      const now = performance.now();
      if (down || now < A.busy) return;
      A.busy = now + SPAR.cool;
      if (!on) begin();
      again(A.el, 'jab');
      env.sound('move', 0.6);
      sleep(SPAR.land, mine).then((ok) => {
        if (!ok || down || !on) return;
        if (B.x - A.x <= width() * SPAR.reach) { hit(B, SPAR.jab, 1); return; }
        // it met nothing: said once in a while, not at every swing
        if (performance.now() - missed > 1600) { missed = performance.now(); pop(A.el, t('miss'), 'tier'); }
      });
    }
    function hit(F, dmg, dir) {
      const now = performance.now();
      F.hp = Math.max(0, F.hp - dmg);
      bar(F);
      pop(F.el, `-${dmg}`, 'dmg');
      F.el.style.setProperty('--kx', String(dir));
      again(F.el, 'hurt');
      F.shove = dir * width() * SPAR.knock;
      env.sound(F === A ? 'hurt' : 'land');
      if (F === B) {
        foe.took = now - foe.tookAt < 1500 ? foe.took + 1 : 1;
        foe.tookAt = now;
        // a punch already drawn back is thrown all the same; anything else it was doing is knocked out of it
        if (foe.does !== 'wind' && foe.does !== 'thrown') { foe.does = 'reel'; foe.until = now + SPAR.reel; }
      }
      if (F.hp <= 0) fall(F);
    }
    function fall(F) {
      const won = F === B;
      on = false;
      down = true;
      score[won ? 0 : 1] += 1;
      A.shove = B.shove = 0;
      B.el.classList.remove('wind');
      F.el.classList.remove('hurt', 'jab', 'go');
      F.el.classList.add('ko');
      (won ? A : B).el.classList.add('win');
      pop(F.el, 'K.O.', 'tier ko');
      mark.textContent = `${score[0]} : ${score[1]}`;
      mark.classList.add('tally');
      screen('ko');
      ding();
      env.sound('bell3');
      env.sound('faint');
      sleep(520, mine).then((ok) => { if (ok) env.sound(won ? 'win' : 'lose'); });
      sleep(SPAR.rest, mine).then((ok) => { if (ok) next(won); });
    }
    // The winner stays on. A beaten challenger is followed by the next animal in line; a beaten player comes back.
    function next(won) {
      const F = won ? B : A;
      down = false;
      aim = null;            // both go back to their corners, wherever the pointer was left: it leads again once it moves
      arena.classList.remove('bout');
      screen(rest);
      for (const X of [A, B]) X.el.classList.remove('ko', 'win', 'hurt', 'jab', 'wind', 'go');
      streak = won ? streak + 1 : 0;
      B.most = Math.min(SPAR.tougher[1], SPAR.hp + streak * SPAR.tougher[0]);
      fill();
      if (won) {
        do { B.an = (B.an + 1) % FIGHTERS.length; } while (B.an === env.fighter());
        $('.ft-body', B.el).innerHTML = fighterHTML(B.an, '', true);
      }
      F.x = SPAR.home[won ? 1 : 0];
      place(F);
      again(F.el, 'walk-in');
      foe = { does: 'wait', until: 0, took: 0, tookAt: 0 };
      wake();
    }

    // what the challenger does next
    function think(now, dt, w) {
      const near = A.x + w * SPAR.gap;
      const to = (x) => clamp(x, near, SPAR.right);
      switch (foe.does) {
        case 'stalk':       // comes to a step and a half off and waits there; crowded, it gives a little ground, no more
          if (B.x - A.x > w * 1.6) step(B, to(A.x + w * 1.6), SPAR.stalk * dt);
          else if (B.x - A.x < w * 1.05) step(B, to(A.x + w * 1.05), SPAR.stalk * dt);
          if (now >= foe.until) { foe.does = 'rush'; foe.until = now + 1100; }
          break;
        case 'rush':        // comes in
          step(B, to(A.x + w * 0.78), SPAR.rush * dt);
          if (B.x - A.x <= w * 0.86 || now >= foe.until) { foe.does = 'wind'; foe.until = now + Math.max(SPAR.tougher[3], SPAR.wind - streak * SPAR.tougher[2]); again(B.el, 'wind'); }
          break;
        case 'wind':        // draws back: this is when to get out of the way
          if (now >= foe.until) {
            B.el.classList.remove('wind');
            again(B.el, 'jab');
            foe.does = 'thrown';
            foe.until = now + SPAR.land;
          }
          break;
        case 'thrown':
          if (now >= foe.until) {
            foe.does = 'open';
            foe.until = now + 520 + Math.random() * 380;
            if (B.x - A.x <= w * SPAR.reach) hit(A, SPAR.hit, -1);
          }
          break;
        case 'open':        // its guard is down for a moment after it has punched
          if (now >= foe.until) { foe.does = 'stalk'; foe.until = now + 450 + Math.random() * 700; }
          break;
        case 'reel':        // it has been hit
          if (now < foe.until) break;
          if (foe.took < 3) { foe.does = 'rush'; foe.until = now + 900; break; }
          // three in a row is enough: it gets out, or with the ropes at its back it hits out at once
          foe.took = 0;
          if (B.x < SPAR.right - w * 0.5) { foe.does = 'flee'; foe.until = now + 300; } else { foe.does = 'wind'; foe.until = now + 240; again(B.el, 'wind'); }
          break;
        case 'flee':
          step(B, to(A.x + w * 2.4), SPAR.flee * dt);
          if (now >= foe.until) { foe.does = 'stalk'; foe.until = now + 250 + Math.random() * 350; }
          break;
        default:
      }
    }

    function tick(now) {
      ticking = 0;
      if (!live(mine)) return;
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      const w = width();
      let moved = false;
      // nobody has played for a long while: the bout is off, and this same turn starts them home
      if (on && !down && now - heard > SPAR.over) { callOff(); moved = true; }
      if (!down) {
        // being knocked back
        for (const F of [A, B]) {
          if (!F.shove) continue;
          const d = Math.sign(F.shove) * Math.min(Math.abs(F.shove), SPAR.shove * dt);
          F.x = clamp(F.x + d, SPAR.left, SPAR.right);
          F.shove -= d;
          if (Math.abs(F.shove) < 0.05) F.shove = 0;
          moved = true;
        }
        // the player's animal: to the pointer while it is over the ring, home when nothing is on
        let goal = A.x;
        if (inside && armed && aim !== null) goal = aim;
        else if (!on) goal = SPAR.home[0];
        const walked = step(A, clamp(goal, SPAR.left, B.x - w * SPAR.gap), SPAR.walk * dt);
        A.el.classList.toggle('go', walked);
        // the challenger
        const before = B.x;
        if (on) {
          if (now - heard <= SPAR.quiet) think(now, dt, w);
          else B.el.classList.remove('wind');
        } else {
          step(B, SPAR.home[1], SPAR.stalk * dt);
        }
        if (B.x - A.x < w * SPAR.gap) B.x = Math.min(SPAR.right, A.x + w * SPAR.gap);
        if (B.x - A.x < w * SPAR.gap) A.x = B.x - w * SPAR.gap;
        const ran = Math.abs(B.x - before) > 0.02;
        B.el.classList.toggle('go', ran && !B.shove);
        moved = moved || walked || ran;
        place(A);
        place(B);
      }
      // nothing on and nobody moving: the ring is left alone until the pointer comes back
      if (on || down || moved || (inside && armed)) ticking = requestAnimationFrame(tick);
    }

    const at = (e) => { const r = ring.getBoundingClientRect(); return r.width ? ((e.clientX - r.left) / r.width) * 100 : 50; };
    ring.addEventListener('pointermove', (e) => {
      inside = true;
      aim = at(e);
      heard = performance.now();
      wake();
    });
    const left = () => { inside = false; };
    ring.addEventListener('pointerleave', left);
    ring.addEventListener('pointercancel', left);
    ring.addEventListener('pointerdown', (e) => {
      if (e.button || e.target.closest('button')) return;
      armed = true;
      inside = true;
      aim = at(e);
      heard = performance.now();
      swing();
      wake();
    });
    bell.addEventListener('click', () => {
      armed = true;
      heard = performance.now();
      if (down) return;
      if (on) { ding(); env.sound('bell'); return; }
      begin();
    });
  }

  // ---------- a room that is filling ----------
  // code: the room's number · link: what the code to scan says · people: who stands in the ring, in order:
  // { id, name, an, me, host, bot }. Returns true when the screen was built anew, so the caller can fill in the
  // code to scan (#qr) and wire the button that copies the link (#copy).
  // plain: only the number (the door of a room, before I am in it: nothing there to scan or copy)
  function lineup({ code, people: list, plain = false, hp = 0 }) {
    const key = `${plain ? 'door' : 'room'}/${code}/${lang()}`;
    const fresh = mode !== 'lineup' || shown !== key || !$('#hall-arena', host);
    if (fresh) {
      stop();
      mode = 'lineup';
      shown = key;
      people = '';
      seen = new Set();
      host.innerHTML = frame('hall-lineup', `
        <div class="hall-room${plain ? ' plain' : ''}">
          ${plain ? '' : '<div class="qr" id="qr"></div>'}
          <div class="hr-r"><small>${esc(t('room'))}</small><p class="hr-code num" translate="no">${esc(code)}</p>${plain ? '' : `<button class="btn alt small" id="copy" type="button">${icon('copy', 18)}<span>${esc(t('copy'))}</span></button>`}</div>
        </div>`, '');
      $('#hall-jumbo', host).dataset.state = 'room';
    }
    const now = JSON.stringify(list.map((p) => [p.id, p.name, p.an, !!p.me, !!p.host, !!p.bot]));
    if (now !== people) {
      people = now;
      const n = list.length;
      const at = spots(n);
      $('#hall-arena', host).style.setProperty('--crowd', n <= 2 ? '1.2' : n <= 4 ? '1' : n <= 6 ? '0.86' : '0.76');
      $('#hall-ring', host).innerHTML = list.map((p, k) => {
        const { x, row, side } = at[k];
        const walk = !reduced && !seen.has(p.id);
        return `
          <div class="ft${p.me ? ' me' : ''}${p.bot ? ' bot' : ''}${walk ? ' walk-in' : ''}" data-side="${side}" data-row="${row}" style="left:${x.toFixed(2)}%;--k:${k}">
            <p class="ft-name">${p.host ? `<i class="chip gold">${esc(t('host'))}</i>` : ''}${p.me ? `<i class="chip go">${esc(t('me'))}</i>` : ''}<span>${esc(p.name)}</span></p>
            <div class="ft-bars">${hp ? '<i class="hpb"><u></u><b></b></i>' : ''}</div>
            <div class="ft-body">${fighterHTML(p.an)}</div>
          </div>`;
      }).join('');
      seen = new Set(list.map((p) => p.id));
    }
    health(hp);
    return fresh;
  }
  // Everyone's health in a room that is filling: a bar over each fighter, as long as the host has made it (a cell
  // for every fifty). The host's slider calls this as it moves.
  function health(hp) {
    const el = $('#hall-arena', host);
    if (el && mode === 'lineup' && hp > 0) el.style.setProperty('--cells', String(hp / 50));
  }
  // Solo's settings, on the title screen's big screen. sample: an example of the verses that will be asked, typed
  // out as a verse of the game is. card: a lamp for each verse of the game (n of max), and the time for each.
  function sample(text, tag) {
    const el = $('#smp-text', host);
    if (!el) return;
    if (typing) typing.skip();
    const zh = lang() === 'zh';
    const n = [...text].length;
    $('#smp-tag', host).textContent = tag;
    el.lang = zh ? 'zh-Hans' : 'en';
    // a short verse is set large, a long one small (hall.css), so the screen is neither empty nor crowded
    el.parentElement.dataset.len = n <= (zh ? 26 : 70) ? 's' : n <= (zh ? 62 : 170) ? 'm' : 'l';
    typing = typeOut(el, text, { cps: zh ? 30 : 90, blip: false });
  }
  function card({ n, max, time }) {
    const pips = $('#smp-pips', host);
    if (!pips) return;
    if (pips.children.length !== max) pips.innerHTML = '<li></li>'.repeat(max);
    [...pips.children].forEach((li, k) => li.classList.toggle('on', k < n));
    $('#smp-time', host).textContent = time;
  }

  return {
    attract, lineup, health, sample, card,
    // a game is starting, or its results are up: the stage is somebody else's now
    close() { stop(); mode = ''; shown = ''; people = ''; },
  };
}
