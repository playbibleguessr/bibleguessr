// The rod: Bible Guessr's one control, a slider that looks closer.
//
// The whole Bible is a track of 66 cells, one per book and each as wide as the next, in the colours of the eight sets
// of books (deck.css), with a dark line where one set gives way to the next. A square frame on the track, the thumb,
// picks a cell: drag it, tap the track to jump, or press one of the two keys at the track's ends to go one cell at a
// time (held down, they run). While it moves, a bubble over it says where it is. The same track then shows the
// chapters of the chosen book, or the verses of the chosen chapter: zoom() takes it there the way a lens does, the
// chosen cell opening out until it is the whole track, and closing again on the way back.
// When the answer is shown the track carries the markers: every guess stands above it, the truth below, and a dashed
// line runs between your guess and the truth.
// There is a fourth cut, 'blank' (a rival's skill in the brawl does it): the whole Bible as one bare bar, with no
// colours, no lines, no names and no numbers. Only its two ends are named under it (Genesis 1:1, Revelation 22:21),
// so the player knows what the bar is. The thumb then stands at a place along it, not on a cell, and that place
// (0 at Genesis 1:1, 1 at the end of Revelation) is what onChange is given.
//
// The track is drawn on a canvas at one canvas pixel per CSS pixel and shown with image-rendering: pixelated, so
// every edge is hard on any screen. The numbers, the thumb, the bubble and the markers are ordinary elements over it.
//
//   const rod = createRod({ root, bible, lang, onChange, sets });
//   rod.pick({ level, sel })     the player is choosing: level is 'book' | 'chapter' | 'verse', sel is { b, c, v }
//                                (or level 'blank', sel { at }: how far along the bare bar, null for nowhere yet)
//   rod.zoom({ level, sel })     the same, but it gets there by looking closer (or stepping back) from where it is
//   rod.hold({ level, sel })     the same picture, but locked in: nothing moves
//   rod.show({ truth, pins, label })   the answer: pins are [{ index, id, slot, mine, html }], label the distance in
//                                words (html: what stands for that player instead of a face, e.g. their animal)
//   rod.step(d)                  move the thumb d cells (the arrow keys; the keys at the track's ends do it themselves)
//   rod.refresh()                the language changed
// onChange(k) is called with the cell the thumb is now on (0 is the first book, chapter or verse of the track);
// on the bare bar, with how far along it the thumb is (0 to 1).
import { sound, haptic, avatar, icon, cssHex } from '/js/arcade.js';

// Which of the eight sets each of data.json's ten groups of books belongs to: the Gospels and Acts are one set, the
// other letters and Revelation another. (The brawl counts "same kind of book" by this table too: `cats` in
// site/brawl-config.js. Keep the two the same.)
export const SETS = [0, 1, 2, 3, 4, 5, 5, 6, 7, 7];
const WAYS = [0, 18, 39, 65];          // the books named under the track: Genesis, Psalms, Matthew, Revelation
const DEPTH = { book: 0, chapter: 1, verse: 2 };
const ZOOM_MS = 300;
const INK = '#212E3D';
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
function mix(a, b, t) {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round((x >> s & 255) + ((y >> s & 255) - (x >> s & 255)) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}
export function createRod({ root, bible, lang, onChange = () => {}, sets = SETS }) {
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const books = bible.books;
  const setOf = (b) => sets[books[b].g] ?? 0;
  const zhNow = () => lang() === 'zh';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  root.classList.add('rod');
  root.innerHTML = `<div class="rod-in">
      <div class="rod-top"></div>
      <div class="rod-track">
        <canvas class="px"></canvas><div class="rod-nums"></div>
        <div class="rod-thumb" hidden></div>
        <p class="rod-bubble" aria-hidden="true"><b></b><i></i></p>
        <p class="rod-tip" hidden></p>
      </div>
      <div class="rod-bot"><div class="rod-ruler"></div></div>
      <button class="btn alt rod-nudge" type="button" tabindex="-1" data-d="-1">${icon('play', 24)}</button>
      <button class="btn alt rod-nudge" type="button" tabindex="-1" data-d="1">${icon('play', 24)}</button>
    </div>`;
  const inner = root.firstElementChild;
  const top = inner.querySelector('.rod-top');
  const canvas = inner.querySelector('canvas');
  const nums = inner.querySelector('.rod-nums');
  const ruler = inner.querySelector('.rod-ruler');
  const thumb = inner.querySelector('.rod-thumb');
  const bubble = inner.querySelector('.rod-bubble');
  const tail = bubble.lastElementChild;
  const tip = inner.querySelector('.rod-tip');
  const nudges = [...inner.querySelectorAll('.rod-nudge')];
  const ctx = canvas.getContext('2d');

  let U = 4;                 // one pixel of the interface, in CSS pixels
  let W = 0;                 // the track's inside
  let H = 0;
  let side = 0;              // the room a key takes at each end of the track
  let mode = 'idle';         // pick | hold | show | idle
  let scope = { level: 'book', b: null, c: null };
  let cells = null;          // what the track is cut into at this scope
  let k = null;              // the cell the thumb is on
  let marks = null;          // show: { truth, pins, label }
  let colors = null;
  let drag = null;
  let anim = null;           // a zoom that is under way
  let lastBuzz = 0;
  let quiet = 0;             // the timer that puts the bubble away
  let frac = null;           // the bare bar: how far along it the thumb stands (the track's width may change under it)

  // ---------- what the track shows ----------
  function describe(s) {
    // the bare bar: a cell for every pixel of it, and nothing to tell one from the next
    if (s.level === 'blank') return { flat: true, get n() { return Math.max(1, W); }, tone: () => 0, alt: () => false, heavy: () => false, name: () => '' };
    if (s.level === 'book') {
      return {
        n: books.length,
        tone: setOf,
        alt: (i) => i % 2 === 1,
        heavy: (i) => i > 0 && setOf(i) !== setOf(i - 1),
        name: (i) => (zhNow() ? books[i].zh : books[i].en),
      };
    }
    const n = s.level === 'chapter' ? books[s.b].ch.length : books[s.b].ch[s.c - 1];
    const tone = setOf(s.b);
    const zh = zhNow();
    const word = s.level === 'chapter' ? (zh ? ['第 ', ' 章'] : ['Chapter ', '']) : (zh ? ['第 ', ' 节'] : ['Verse ', '']);
    return {
      n,
      tone: () => tone,
      alt: (i) => Math.floor(i / 10) % 2 === 1,
      heavy: (i) => i > 0 && i % 10 === 0,
      name: (i) => word[0] + (i + 1) + word[1],
    };
  }
  const edge = (n, j) => Math.round((j * W) / n);
  const bound = (j) => edge(cells.n, j);
  const mid = (j) => (bound(j) + bound(j + 1)) / 2;
  function cellAt(x) {
    let j = clamp(Math.floor((x * cells.n) / W), 0, cells.n - 1);
    while (j > 0 && x < bound(j)) j--;
    while (j < cells.n - 1 && x >= bound(j + 1)) j++;
    return j;
  }
  // where a verse (its place in the whole Bible) stands on the track as it is cut now
  function xOf(index) {
    const r = bible.refAt(index);
    if (scope.level === 'book') return ((r.b + (index - bible.starts[r.b] + 0.5) / books[r.b].n) * W) / books.length;
    if (scope.level === 'chapter') return bound(r.c - 1) + ((r.v - 0.5) / books[r.b].ch[r.c - 1]) * (bound(r.c) - bound(r.c - 1));
    return ((r.v - 0.5) * W) / cells.n;
  }

  function readColors() {
    const v = (name) => cssHex(`var(${name})`, root);
    const tone = (base) => { const lo = mix(base, INK, 0.36); return { base, lo, alt: mix(base, lo, 0.34), hi: mix(base, '#FFF9E1', 0.5) }; };
    colors = { sets: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => tone(v(`--set-${n}`))), bare: tone('#6E8090'), go: v('--go'), white: '#FDF5D9' };
  }

  function layout() {
    const cs = getComputedStyle(root);
    U = parseFloat(cs.getPropertyValue('--px')) || 4;
    side = mode === 'pick' ? (parseFloat(cs.getPropertyValue('--nudge')) || 44) + U * 3 : 0;
    const avail = Math.floor(root.clientWidth - 2 * side - 2 * U);        // the frame is drawn outside the track
    if (avail < books.length * 2) { W = 0; return; }
    // every book the same width where there is room for that; on a narrow screen every pixel of the width is used,
    // and a book is a pixel wider or narrower than the one beside it
    const cw = Math.min(16, Math.floor(avail / books.length));
    W = cw >= 6 ? cw * books.length : avail;
    H = U * 8;
    inner.style.width = `${W}px`;
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    canvas.style.width = `${W}px`;
    canvas.style.height = `${H}px`;
    if (cells && cells.flat) k = frac === null ? null : clamp(Math.floor(frac * W), 0, Math.max(0, W - 1));
  }

  // ---------- drawing the track ----------
  // the cells of one cut of the track, laid between x0 and x1 (the whole track, or part of it while it zooms)
  function cellsInto(c, x0, x1) {
    if (c.flat) {
      // The bare bar: a blank strip sunk in the desk, hatched the way a locked key is (its marks were taken, it is
      // not broken), shaded under its top edge, with a lamp at each end: the two ends are all there is to go by.
      ctx.fillStyle = '#2E4256'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#3E556A';
      for (let r = 0; r * U < H; r++) for (let cx = -(r % 4); cx * U < W; cx += 4) ctx.fillRect(cx * U, r * U, U * 2, U);
      ctx.fillStyle = '#1C3044'; ctx.fillRect(0, 0, W, U);
      // the groove the knob rides in, from one lamp to the other
      const gy = Math.round(H / 2 - U / 2);
      ctx.fillStyle = '#101C29'; ctx.fillRect(U * 3, gy, W - U * 6, U);
      ctx.fillStyle = '#556F86'; ctx.fillRect(U * 3, gy + U, W - U * 6, 1);
      ctx.fillStyle = '#F0C04A'; ctx.fillRect(0, 0, U, H); ctx.fillRect(W - U, 0, U, H);
      ctx.fillStyle = '#B5872B'; ctx.fillRect(0, H - 2, U, 2); ctx.fillRect(W - U, H - 2, U, 2);
      return;
    }
    const n = c.n;
    const span = x1 - x0;
    const cw = span / n;
    const sep = cw >= 10 ? 2 : cw >= 3.5 ? 1 : 0;     // thin lines between cells
    const heavy = cw >= 3.5 ? 2 : 1;
    const at = (j) => Math.round(x0 + (span * j) / n);
    for (let i = 0; i < n; i++) {
      const xa = at(i);
      const xb = at(i + 1);
      if (xb <= 0 || xa >= W) continue;
      const tone = colors.sets[c.tone(i)] || colors.sets[0];
      ctx.fillStyle = c.alt(i) ? tone.alt : tone.base;
      ctx.fillRect(xa, 0, xb - xa, H);
      ctx.fillStyle = tone.hi; ctx.fillRect(xa, 0, xb - xa, 2);              // light along the top
      ctx.fillStyle = tone.lo; ctx.fillRect(xa, H - 2, xb - xa, 2);          // shade along the bottom
      if (i > 0 && !c.heavy(i) && sep) ctx.fillRect(xa, 0, sep, H);          // where one cell ends and the next begins
    }
    // where a set of books (or a ten of chapters) ends
    ctx.fillStyle = INK;
    for (let i = 1; i < n; i++) {
      if (!c.heavy(i)) continue;
      const xa = at(i);
      if (xa > -2 && xa < W) ctx.fillRect(xa - (heavy > 1 && cw < 10 ? 1 : 0), 0, heavy, H);
    }
  }
  function column(x0, w, fill) {
    // one cell picked out: a wide one gets a frame and a fill, a narrow one becomes a solid needle
    if (w >= U * 5) {
      ctx.fillStyle = INK; ctx.fillRect(x0, 0, w, H);
      ctx.fillStyle = fill; ctx.fillRect(x0 + 2, 2, w - 4, H - 4);
    } else if (w < 4) {
      const ww = Math.max(w, 3);
      const xa = Math.round(x0 + w / 2 - ww / 2);
      ctx.fillStyle = fill; ctx.fillRect(xa, 0, ww, H);
      ctx.fillStyle = INK; ctx.fillRect(xa - 1, 0, 1, H); ctx.fillRect(xa + ww, 0, 1, H);
    } else {
      ctx.fillStyle = INK; ctx.fillRect(x0 - 1, 0, w + 2, H);
      ctx.fillStyle = fill; ctx.fillRect(x0, 0, w, H);
    }
  }
  function draw() {
    if (!W || !cells) return;
    ctx.clearRect(0, 0, W, H);
    cellsInto(cells, 0, W);
    if (mode === 'show' && marks) {
      const mine = marks.pins.find((p) => p.mine);
      if (mine) { const j = cellAt(xOf(mine.index)); const w = bound(j + 1) - bound(j); if (w >= U * 5) column(bound(j), w, colors.white); }
      const j = cellAt(xOf(marks.truth));
      column(bound(j), bound(j + 1) - bound(j), colors.go);
    } else if (k !== null && mode !== 'idle') {
      column(bound(k), bound(k + 1) - bound(k), colors.white);
    }
  }

  // ---------- the words round the track ----------
  // Under the books only a few of them are named, to steer by. Under chapters and verses: the first and the last
  // number, and a small mark at every fifth or tenth. Where the cells are wide enough, each has its number in it.
  function labels() {
    if (!W) return;
    const cw = W / cells.n;
    let numsHTML = '';
    let rulerHTML = '';
    const tick = (x, long) => `<i class="rod-tick${long ? ' long' : ''}" style="left:${Math.round(x) - 1}px"></i>`;
    const mark = (x, text) => `${tick(x, true)}<span class="rod-mark" data-x="${x}">${esc(text)}</span>`;
    if (cells.flat) {
      // nothing to steer by but the two ends: the first verse of the Bible and the last
      if (mode !== 'show') {
        const last = books.length - 1;
        const name = (b) => (zhNow() ? books[b].zh : books[b].en);
        const end = (x, text, side) => `${tick(x, true)}<span class="rod-mark edge ${side}" data-x="${x}">${esc(text)}</span>`;
        rulerHTML += end(1, `${name(0)} 1:1`, 'l') + end(W - 1, `${name(last)} ${books[last].ch.length}:${books[last].ch[books[last].ch.length - 1]}`, 'r');
      }
    } else if (scope.level === 'book') {
      if (mode !== 'show') for (const b of WAYS) rulerHTML += mark(mid(b), zhNow() ? books[b].sz : books[b].se);
    } else {
      const digits = String(cells.n).length;
      if (cw >= digits * 7 + 5) for (let i = 0; i < cells.n; i++) numsHTML += `<span style="left:${bound(i)}px;width:${bound(i + 1) - bound(i)}px">${i + 1}</span>`;
      if (mode !== 'show') {
        const every = cells.n <= 50 ? 5 : 10;
        for (let i = every - 1; i < cells.n - 1; i += every) rulerHTML += tick(mid(i), false);
        rulerHTML += mark(mid(0), '1');
        if (cells.n > 1) rulerHTML += mark(mid(cells.n - 1), String(cells.n));
      }
    }
    nums.innerHTML = numsHTML;
    ruler.innerHTML = rulerHTML;
    // a name or a number stands under its mark, but never hangs over an end of the track
    ruler.querySelectorAll('.rod-mark').forEach((el) => {
      const w = el.offsetWidth;
      if (el.classList.contains('edge')) { el.style.left = `${el.classList.contains('l') ? 0 : Math.max(0, W - w)}px`; return; }      // flush with the end it names
      el.style.left = `${clamp(Math.round(Number(el.dataset.x) - w / 2), -U, Math.max(-U, W + U - w))}px`;
    });
    markCurrent();
  }
  function markCurrent() {
    nums.querySelectorAll('span').forEach((el, i) => el.classList.toggle('on', mode !== 'show' && i === k));
  }

  // ---------- the thumb: a square frame on the track ----------
  // [left, width] of the frame round cell j of a track cut into n (round the middle of the track when j is null).
  // It is a square where the cells are narrow, and exactly as wide as its cell where they are wide.
  function thumbBox(n, j) {
    const o = U + 2;                 // how far the frame stands out of the track on every side
    const s = H + 2 * o;
    if (j === null) return [Math.round(W / 2 - s / 2), s];
    const x0 = edge(n, j);
    const x1 = edge(n, j + 1);
    if (x1 - x0 >= H) return [x0 - o, x1 - x0 + 2 * o];
    return [clamp(Math.round((x0 + x1) / 2 - s / 2), -o, W + o - s), s];
  }
  function placeThumb() {
    const on = (mode === 'pick' || mode === 'hold') && W > 0;
    thumb.hidden = !on;
    if (!on) return;
    const [l, w] = thumbBox(cells.n, k);
    thumb.style.transform = `translateX(${l}px)`;
    thumb.style.width = `${w}px`;
    thumb.classList.toggle('ghost', k === null);
    nudges[0].disabled = k === 0;
    nudges[1].disabled = k === cells.n - 1;
    root.setAttribute('aria-valuemin', '1');
    root.setAttribute('aria-valuemax', String(cells.n));
    if (k === null) root.removeAttribute('aria-valuenow'); else root.setAttribute('aria-valuenow', String(k + 1));
  }

  // ---------- the bubble: where the thumb is, in large letters over it ----------
  function hush() {
    clearTimeout(quiet);
    bubble.classList.remove('on');
  }
  // `stay`: it is being dragged, so the bubble stays up until it is let go
  function say(stay) {
    clearTimeout(quiet);
    if (mode !== 'pick' || k === null || !W || cells.flat) { bubble.classList.remove('on'); return; }
    tip.hidden = true;
    bubble.firstElementChild.textContent = cells.name(k);
    bubble.style.setProperty('--c', (colors.sets[cells.tone(k)] || colors.sets[0]).base);
    const w = bubble.offsetWidth;
    const x = mid(k);
    const l = clamp(Math.round(x - w / 2), -side, Math.max(-side, W + side - w));
    bubble.style.left = `${l}px`;
    tail.style.left = `${clamp(Math.round(x - l - U * 1.5), U * 2, Math.max(U * 2, w - U * 5))}px`;
    bubble.classList.add('on');
    if (!stay) quiet = setTimeout(hush, 900);
  }

  // ---------- the answer: who guessed where ----------
  function showMarks() {
    if (!W || !marks) return;
    const fw = U * 8;                      // a face
    const half = fw / 2;
    const tx = xOf(marks.truth);
    const lanes = [];
    const maxLanes = 3;
    const order = [...marks.pins].sort((a, b) => (b.mine ? 1 : 0) - (a.mine ? 1 : 0) || Math.abs(a.index - marks.truth) - Math.abs(b.index - marks.truth));
    let html = '';
    order.forEach((p, n) => {
      const x = xOf(p.index);
      const cx = clamp(Math.round(x), half, W - half);
      let lane = lanes.findIndex((row) => row.every(([l, r]) => cx + half + U <= l || cx - half - U >= r));
      if (lane < 0 && lanes.length < maxLanes) { lanes.push([]); lane = lanes.length - 1; }
      const c = `var(--p-${((p.slot % 8) + 8) % 8})`;
      if (lane < 0) { html += `<i class="rod-dot" style="left:${Math.round(x - U)}px;--c:${c}"></i>`; return; }
      lanes[lane].push([cx - half, cx + half]);
      const up = lane * (fw + U * 2);
      html += `<i class="rod-stem" style="left:${Math.round(x - U / 2)}px;height:${up + U * 3}px;--c:${p.mine ? 'var(--line)' : c};z-index:${p.mine ? 3 : 1}"></i>`
        + `<span class="rod-pin${p.mine ? ' me' : ''}${p.html ? ' art' : ''}" style="left:${cx - half}px;bottom:${up + U * 2}px;animation-delay:${n * 40}ms;z-index:${p.mine ? 4 : 2}">${p.html || avatar(p.id, p.slot)}</span>`;
    });
    top.innerHTML = html;
    top.style.height = `${Math.max(1, lanes.length) * (fw + U * 2) + U * 2}px`;

    // below the track: the truth, and how far your guess fell from it
    const mine = marks.pins.find((p) => p.mine);
    const exact = mine && mine.index === marks.truth;
    const tcx = clamp(Math.round(tx), half, W - half);
    let bot = `<i class="rod-stem t" style="left:${Math.round(tx - U / 2)}px"></i><span class="rod-truth${exact ? ' exact' : ''}" style="left:${tcx - half}px">${icon(exact ? 'star' : 'check')}</span>`;
    if (mine && !exact) {
      const mx = xOf(mine.index);
      const l = Math.round(Math.min(mx, tx));
      const r = Math.round(Math.max(mx, tx));
      bot += `<i class="rod-gap" style="left:${l}px;width:${Math.max(U, r - l)}px"></i><i class="rod-gap-end" style="left:${Math.round(mx - U / 2)}px"></i>`;
      if (marks.label) bot += `<span class="rod-far" data-side="${mx < tx ? 'l' : 'r'}">${esc(marks.label)}</span>`;
    }
    const zh = zhNow();
    const ends = scope.level === 'book'
      ? [zh ? books[0].zh : books[0].en, zh ? books[books.length - 1].zh : books[books.length - 1].en]
      : scope.level === 'chapter'
        ? [`${zh ? books[scope.b].zh : books[scope.b].en} 1`, String(cells.n)]
        : [`${zh ? books[scope.b].zh : books[scope.b].en} ${scope.c}:1`, String(cells.n)];
    bot += `<span class="rod-end l">${esc(ends[0])}</span><span class="rod-end r">${esc(ends[1])}</span>`;
    ruler.innerHTML = bot;

    // the distance sits on the dashed line when there is room for it, otherwise beside the truth
    const far = ruler.querySelector('.rod-far');
    const taken = [[tcx - half - U, tcx + half + U * 2]];
    if (far) {
      const w = far.offsetWidth;
      const mx = xOf(mine.index);
      const gap = Math.abs(mx - tx) - half;
      let left;
      if (gap >= w + U * 6) left = (mx + (mx < tx ? tcx - half : tcx + half)) / 2 - w / 2;
      else if (far.dataset.side === 'l') left = tcx + half + U * 3;      // the guess is to the left: write on the right
      else left = tcx - half - U * 3 - w;
      if (left + w > W) left = tcx - half - U * 3 - w;
      if (left < 0) left = tcx + half + U * 3;
      left = clamp(Math.round(left), 0, Math.max(0, W - w));
      far.style.left = `${left}px`;
      taken.push([left - U, left + w + U]);
    }
    ruler.querySelectorAll('.rod-end').forEach((el) => {
      const w = el.offsetWidth;
      const l = el.classList.contains('l') ? 0 : W - w;
      el.hidden = taken.some(([a, b]) => l < b + U * 2 && l + w > a - U * 2);
    });
  }

  function paint() {
    endZoom();
    if (!cells) return;
    root.dataset.mode = mode;
    root.dataset.level = scope.level;
    nudges[0].setAttribute('aria-label', zhNow() ? '退一格' : 'One back');
    nudges[1].setAttribute('aria-label', zhNow() ? '进一格' : 'One forward');
    if (mode !== 'pick') hush();
    if (!W) return;
    draw();
    if (mode !== 'show') { top.style.height = ''; top.innerHTML = ''; }
    labels();
    if (mode === 'show') showMarks();
    placeThumb();
  }

  // ---------- looking closer, stepping back ----------
  // One cell of the outer track opens out until it is the whole track, the inner track coming up inside it as it
  // goes (z runs from 0, the outer track as it stands, to 1, the inner one). Stepping back is the same film run
  // the other way. The thumb's frame goes with the cell: at z = 1 it is round the whole track, and gone.
  function zoomFrame(now) {
    const a = anim;
    if (!a) return;
    const t = clamp((now - a.t0) / ZOOM_MS, 0, 1);
    const e = 1 - (1 - t) ** 4;
    const z = a.inward ? e : 1 - e;
    const c0 = edge(a.outer.n, a.cell);
    const c1 = edge(a.outer.n, a.cell + 1);
    const va = c0 * z;                              // the stretch of the outer track that is in sight
    const vb = W + (c1 - W) * z;
    const sx = W / (vb - va);
    ctx.clearRect(0, 0, W, H);
    cellsInto(a.outer, -va * sx, (W - va) * sx);
    const r0 = Math.round((c0 - va) * sx);
    const r1 = Math.round((c1 - va) * sx);
    const f = clamp((z - 0.08) / 0.55, 0, 1);
    ctx.globalAlpha = 1 - f; ctx.fillStyle = colors.white; ctx.fillRect(r0, 0, r1 - r0, H);
    ctx.globalAlpha = f; cellsInto(a.inner, r0, r1);
    ctx.globalAlpha = 1;
    const o = U + 2;
    thumb.style.transform = `translateX(${Math.round(a.box[0] + (-o - a.box[0]) * z)}px)`;
    thumb.style.width = `${Math.round(a.box[1] + (W + 2 * o - a.box[1]) * z)}px`;
    thumb.style.opacity = String(1 - clamp((z - 0.45) / 0.5, 0, 1));
    if (t < 1) a.raf = requestAnimationFrame(zoomFrame); else endZoom();
  }
  // whatever asks something of the rod while it zooms gets the track as it will be, at once: a zoom never holds
  // a finger up
  function endZoom() {
    if (!anim) return;
    cancelAnimationFrame(anim.raf);
    anim = null;
    root.classList.remove('zooming');
    thumb.style.opacity = '';
    draw();
    placeThumb();
  }

  // ---------- moving the thumb ----------
  function blip(from, to) {
    if (from === to) return;
    if (cells.flat && from !== null && Math.floor(from / 6) === Math.floor(to / 6)) return;      // the bare bar ticks every few pixels, not at each
    let crossed = false;
    if (from !== null) for (let i = Math.min(from, to) + 1; i <= Math.max(from, to); i++) if (cells.heavy(i)) { crossed = true; break; }
    sound.play(crossed ? 'move' : 'tick');
    const now = performance.now();
    if (now - lastBuzz > 45 && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) { lastBuzz = now; haptic('tap'); }
  }
  function set(j, { silent = false } = {}) {
    if (j === k) return false;
    const from = k;
    k = j;
    draw();
    placeThumb();
    markCurrent();
    if (!silent) blip(from, j);
    if (cells.flat) { frac = (j + 0.5) / cells.n; onChange(frac); } else onChange(j);
    return true;
  }
  function step(d) {
    if (mode !== 'pick' || !W) return false;
    endZoom();
    const moved = k === null
      ? set(Math.abs(d) >= cells.n ? (d < 0 ? 0 : cells.n - 1) : clamp(Math.floor(cells.n / 2) + (d < 0 ? -1 : 0), 0, cells.n - 1))
      : set(clamp(k + d, 0, cells.n - 1));
    say(false);
    return moved;
  }

  const localX = (e) => e.clientX - canvas.getBoundingClientRect().left;
  function move(x, t) {
    const j = cellAt(clamp(x, 0, W - 1));
    if (set(j)) { drag.trail.push([j, t]); if (drag.trail.length > 8) drag.trail.shift(); }
    say(true);
  }
  inner.addEventListener('pointerdown', (e) => {
    if (mode !== 'pick' || e.button > 0 || drag || !W) return;
    if (e.target instanceof Element && e.target.closest('.rod-nudge')) return;
    e.preventDefault();
    endZoom();
    try { inner.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    const x = localX(e);
    // taking hold of the thumb keeps it where it is; anywhere else, the thumb jumps to the pointer
    const held = k !== null && e.target instanceof Element && e.target.closest('.rod-thumb');
    drag = { id: e.pointerId, grab: held ? x - mid(k) : 0, trail: k === null ? [] : [[k, e.timeStamp - 1000]], touch: e.pointerType === 'touch' };
    root.classList.add('dragging');
    tip.hidden = true;
    move(x - drag.grab, e.timeStamp);
  });
  inner.addEventListener('pointermove', (e) => {
    if (drag) { if (e.pointerId === drag.id) move(localX(e) - drag.grab, e.timeStamp); return; }
    if (mode !== 'pick' || !fine || e.pointerType === 'touch' || !W || anim || cells.flat) return;
    // a mouse over the track: say what is under it before it is pressed
    const x = localX(e);
    const y = e.clientY - canvas.getBoundingClientRect().top;
    if (x < 0 || x >= W || y < -U * 2 || y > H + U * 2 || bubble.classList.contains('on')) { tip.hidden = true; return; }
    tip.textContent = cells.name(cellAt(x));
    tip.hidden = false;
    tip.style.transform = `translateX(${clamp(Math.round(x - tip.offsetWidth / 2), 0, Math.max(0, W - tip.offsetWidth))}px)`;
  });
  inner.addEventListener('pointerleave', () => { tip.hidden = true; });
  const release = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    root.classList.remove('dragging');
    // a fingertip rolls as it lifts: if that nudged the thumb one cell in the last instant, put it back
    const tr = d.trail;
    if (d.touch && tr.length >= 2) {
      const last = tr[tr.length - 1];
      const prev = tr[tr.length - 2];
      if (e.timeStamp - last[1] < 70 && last[1] - prev[1] > 160 && Math.abs(last[0] - prev[0]) === 1) { set(prev[0], { silent: true }); say(true); }
    }
    clearTimeout(quiet);
    quiet = setTimeout(hush, 500);
  };
  inner.addEventListener('pointerup', release);
  inner.addEventListener('pointercancel', release);
  inner.addEventListener('lostpointercapture', (e) => release(e));

  // the keys at the two ends of the track: one press is one cell; held down, they run
  nudges.forEach((b) => {
    const d = Number(b.dataset.d);
    let wait = 0;
    let run = 0;
    const stop = () => { clearTimeout(wait); clearInterval(run); };
    b.addEventListener('pointerdown', (e) => {
      if (e.button > 0) return;
      stop();
      step(d);
      wait = setTimeout(() => { run = setInterval(() => { if (!b.isConnected || b.disabled || mode !== 'pick') { stop(); return; } step(d); }, 70); }, 380);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, stop);
    b.addEventListener('click', (e) => { if (e.detail === 0) step(d); });   // pressed from the keyboard
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  });

  // ---------- what the game asks of it ----------
  function at(level, sel) {
    scope = { level, b: sel.b, c: sel.c };
    cells = describe(scope);
    frac = level === 'blank' && Number.isFinite(sel.at) ? clamp(sel.at, 0, 1) : null;
    k = level === 'blank' ? null : level === 'book' ? sel.b : level === 'chapter' ? (sel.c === null ? null : sel.c - 1) : (sel.v === null ? null : sel.v - 1);      // on the bare bar, layout() places it
    marks = null;
  }
  // the closest look that still has every one of these verses in it
  function scopeFor(indices) {
    const refs = indices.map((i) => bible.refAt(i));
    const one = refs[0];
    if (refs.every((r) => r.b === one.b && r.c === one.c)) return { level: 'verse', b: one.b, c: one.c };
    if (refs.every((r) => r.b === one.b)) return { level: 'chapter', b: one.b, c: null };
    return { level: 'book', b: null, c: null };
  }
  function pick({ level, sel }) { endZoom(); mode = 'pick'; at(level, sel); layout(); paint(); }

  new ResizeObserver(() => { const was = W; layout(); if (W !== was || !was) paint(); }).observe(root);
  readColors();
  layout();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (root.isConnected) paint(); });

  return {
    pick,
    zoom({ level, sel }) {
      endZoom();
      const from = scope.level;
      if (mode !== 'pick' || !W || !cells || level === from || level === 'blank' || from === 'blank' || still.matches) { pick({ level, sel }); return; }
      const inward = DEPTH[level] > DEPTH[from];
      const was = cells;
      at(level, sel);
      const outer = inward ? was : cells;
      const inner2 = inward ? cells : was;
      const cell = (inward ? from : level) === 'book' ? sel.b : sel.c === null ? null : sel.c - 1;
      if (cell === null || cell < 0 || cell >= outer.n || edge(outer.n, cell + 1) <= edge(outer.n, cell)) { paint(); return; }
      hush();
      tip.hidden = true;
      root.dataset.level = level;
      labels();                        // the new cut's numbers and marks come up as the track opens
      thumb.hidden = false;
      thumb.classList.remove('ghost');
      nudges[0].disabled = nudges[1].disabled = false;
      anim = { outer, inner: inner2, cell, inward, box: thumbBox(outer.n, cell), t0: performance.now(), raf: 0 };
      root.classList.add('zooming');
      zoomFrame(anim.t0);
    },
    hold({ level, sel }) { endZoom(); mode = 'hold'; at(level, sel); layout(); paint(); },
    show({ truth, pins = [], label = '' }) {
      endZoom();
      mode = 'show';
      scope = scopeFor([truth, ...pins.map((p) => p.index)]);
      cells = describe(scope);
      k = null;
      marks = { truth, pins, label };
      layout();
      paint();
    },
    step,
    refresh() { readColors(); if (cells) { cells = describe(scope); paint(); } },
    get dragging() { return !!drag; },
    get level() { return scope.level; },
  };
}
