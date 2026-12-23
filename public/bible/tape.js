// Bible Guessr · the brawl's round summary ("the lane"): once a round is settled, where everyone guessed.
// brawl.js hands it the round (the verse, and who said what) and it draws itself into the deck's well; the look is
// in brawl.css ("the lane").
//
// One plain bar is the whole Bible in order: Genesis at its left end, Revelation at its right.
//   - The verse is marked on it by a thin gold post at its very place, and by nothing else: the hall's big screen
//     already names it (the user, 2026-12-16, of a name plate that lay on the bar there: one thing too many).
//   - My own guess comes from straight above: my animal's head, and a stem down to my mark on the bar.
//   - Everyone else's guess comes from below: their heads in one row under the bar, each with its name and a short
//     wire straight up to its mark. Heads, not whole animals: they are read faster. A rival's head is RIVAL of what
//     the room would give it (mine is not made smaller).
//   - The wires never move off their marks. Heads that would run into each other (with their hats and names) step
//     aside, as far as their wire still meets their top edge near the inner corner; only a crowd that one row still
//     cannot hold sends the few heads it must down to a second row, those left above standing aside so that the
//     wires to the second row pass between them. The rows say nothing about rank. Two on the very same verse stand
//     edge to edge on their one wire. (The user, 2026-12-23, with a drawing of four close guesses near the end of
//     Revelation: two above, moved apart, two below, their wires through the gap. Earlier that day: crowds folded
//     into 「+N」, then magnified strips, then heads simply stacked on their marks; none kept.)
//   - Nothing is written about how far off anybody was; the nearest (all of them, if more than one was as near) are
//     framed in gold and stand in front.
//   - They are shown one after another, the furthest from the verse first and the nearest last, each a little later
//     than the one before (a roll that slows towards its end), in one to two seconds in all. A note sounds as each
//     lands, a step higher every time; the last one, the nearest, is framed in gold, a gold line runs from its mark
//     to the verse, and the post rings (brawl.js plays the sounds at the moments timing() names).
// (The line's history: four coloured steps round the verse; from 2026-12-12 one plain bar that was the Bible in
// order; on 2026-12-16 a bar of distances, the verse at its right end; the same evening the user asked for the
// Bible in order again, simpler than before: one bar, the verse marked, me from above, the others from below,
// heads for the animals, nothing written about distance, and a slower reveal from the furthest to the nearest. The
// bar of distances is kept in archive/lane-distance-2026-12-16/.)
const $ = (sel, el) => el.querySelector(sel);
const $$ = (sel, el) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const given = (x) => x !== null && x !== undefined;

const INK = '#13202F';
const MARK = '#FDF5D9';       // a rival's mark on the bar, and its wire
const MINE = '#C6D858';       // mine: the colour my own name has everywhere
// (gold is the verse's alone on the bar: the nearest's mark keeps its own colour, and only its frame and name turn gold)

// Where each animal's head is in its standing picture (img/boxer-<key>.png; a dressed picture is the same one with
// room added round it, wardrobe.js), in the picture's own pixels: the left and the top of a square, and its side.
// Read off a grid laid over the user's pictures. Ears and hats may stand out of the square's top.
export const HEADS = {
  corgi: [30, 5, 130], cat: [60, 0, 116], rabbit: [28, 30, 132], hamster: [22, 0, 126],
  penguin: [36, 0, 112], panda: [31, 0, 126], frog: [47, 0, 108], duck: [54, 0, 108],
  lion: [40, 0, 132], lamb: [30, 0, 130], fox: [58, 0, 130], raccoon: [58, 0, 126],
  koala: [12, 0, 134], pig: [36, 0, 126], otter: [58, 0, 112], hedgehog: [62, 0, 118],
};
// The lane comes in two sizes of type; the heads are then as big as the height there is lets them be. A size is
// taken if the heads need not shrink under KEEP of what it asks for (large type with heads a little smaller reads
// better than large heads with small type); failing that, the first that fits at MIN, else the smaller.
// tm, tr: how wide my head and a rival's are; nm: the names; zt: the words at the bar's ends; out: how far the post
// stands out of the bar, over and under it;
// bar: how thick the bar is; post, mark, wire: how thick those are; stem: between my head and the bar; minW: the
// narrowest lane this size is used on.
const SIZES = [
  { key: 'l', tm: 60, tr: 48, nm: 18, zt: 18, out: 6, bar: 24, post: 6, mark: 4, wire: 3, stem: 6, minW: 860 },
  { key: 'm', tm: 48, tr: 40, nm: 12, zt: 12, out: 5, bar: 18, post: 4, mark: 4, wire: 2, stem: 5, minW: 0 },
];
const KEEP = 0.75;
const MIN = 0.6;
const GROW = 1.3;
const POP = 0.3;       // how much of a head's width is kept clear over it, for ears and a hat
const EDGE = 5;        // the bar's first and last pixels are its rim: no mark stands there
const RIVAL = 0.8;     // a rival's head, against what the room would give it (the user, 2026-12-23)
const INNER = 3;       // a head moved aside from its wire: how far in from its top corner the wire still meets it
const GAP = 4;         // the least room between two rivals (their heads, hats and names)
const ROW_GAP = 2;     // between a first row's names and a second row's hats
const POP2 = 0.1;      // the room kept over a head in the second row, for ears and a hat (of its width)
const LEAST = 0.45;    // with two rows: the smallest heads may get (k)
// the sparks the post throws when the nearest lands: where each one flies to, in pixels
const SPARKS = [[-30, 4], [-26, -12], [-17, -26], [-6, -34], [7, -33], [18, -24], [27, -10], [30, 6]];
// The reveal, in milliseconds. The first head sets off after LEAD; the last one sets off SPAN[n] later (n: how many
// answered, 5 standing for any more); those between are spread so that the wait grows towards the end (EASE). A
// head takes DROP to land.
const LEAD = 200;
const SPAN = [0, 0, 620, 900, 1150, 1380];
const EASE = 1.35;
const DROP = 240;

// books: the Bible's books in order, each with ch (how many verses each of its chapters has); bookName(b);
// t(key, vars): words; fighters: the animals (brawl.js FIGHTERS); fighterHTML(an, cls, punch, wear): one's picture.
export function createTape({ books, bookName, fighters, fighterHTML, t }) {
  // every verse's place in the Bible, counted from Genesis 1:1
  const first = [];
  let total = 0;
  for (const b of books) { first.push(total); total += b.ch.reduce((a, n) => a + n, 0); }
  const chapterAt = (b, c) => first[b] + books[b].ch.slice(0, c - 1).reduce((a, n) => a + n, 0);
  // where an answer is: a book alone is the middle of the book, a chapter alone the middle of the chapter
  function placeOf(a) {
    const ch = books[a.b].ch;
    const c = given(a.c) ? clamp(a.c, 1, ch.length) : ch.length === 1 ? 1 : null;
    if (c === null) return first[a.b] + (ch.reduce((x, n) => x + n, 0) - 1) / 2;
    const n = ch[c - 1] || 1;
    return chapterAt(a.b, c) + (given(a.v) ? clamp(a.v, 1, n) - 1 : (n - 1) / 2);
  }
  // Everyone in the round: at (their place), off (how many verses from the verse; full marks count as none, and
  // stand on the verse itself), best (framed in gold: the nearest of all, nobody when fewer than two answered), k
  // (their turn in the reveal, the furthest first, and of two as near as each other mine last), d (when they set off).
  // d.win, in a battle royale only (2026-12-20): who won the round, as the server settled it (the one whose punch put
  // the others out). The gold frame is theirs, wherever the heads hang (an Ironfist on the wrong book can hang
  // nearer than the winner and still be out), and theirs is the last head to land; null: nobody's. Where every head
  // hangs is the same as ever.
  function places(d) {
    const ref = placeOf(d.ref);
    const rows = d.who.map((q) => { const at = q.tier === 'exact' ? ref : placeOf(q); return { q, at, off: Math.abs(at - ref) }; });
    const won = d.win !== undefined;
    const order = rows.slice().sort((a, b) => (won ? (a.q.id === d.win ? 1 : 0) - (b.q.id === d.win ? 1 : 0) : 0) || b.off - a.off || (a.q.me ? 1 : 0) - (b.q.me ? 1 : 0));
    const n = order.length;
    const least = n ? Math.min(...order.map((r) => r.off)) : 0;
    const span = SPAN[Math.min(n, SPAN.length - 1)];
    const out = new Map();
    order.forEach((r, k) => out.set(r.q.id, { at: r.at, off: r.off, best: n >= 2 && (won ? r.q.id === d.win : r.off - least < 1e-9), k, d: Math.round(LEAD + (n > 1 ? span * Math.pow(k / (n - 1), EASE) : 0)) }));
    return { ref, of: out, order: order.map((r) => r.q) };
  }
  // The reveal's moments, in milliseconds from when the lane is drawn. lands: when each head lands, in the order
  // they come; at: when the last one does; ring: whether the post rings then (somebody was nearest); mine: it was I.
  function timing(d) {
    const pl = places(d);
    const lands = pl.order.map((q) => pl.of.get(q.id).d + DROP);
    const me = d.who.find((q) => q.me);
    const ring = pl.order.some((q) => pl.of.get(q.id).best);
    return { n: lands.length, lands, at: lands.length ? lands[lands.length - 1] : 0, ring, mine: !!(me && pl.of.get(me.id).best) };
  }

  // an animal's head: its picture, cut to the head and hung in a small frame that the ears and the hat stand out of
  function faceHTML(an, wear) {
    const n = fighters.length;
    const f = fighters[((Number(an) % n) + n) % n];
    const [hx, hy, hs] = HEADS[f.key] || [0, 0, Math.min(f.w, f.h)];
    // (a fighter's picture hangs in its box by its weight, --cx, not by its middle: brawl.css)
    return `<span class="ln-face" style="--hs:${hs};--hx:${(-(hx + (0.5 - f.cx) * f.w)).toFixed(1)};--hy:${-hy}"><i class="ln-chip"></i><span class="ln-cut">${fighterHTML(an, '', false, wear)}</span></span>`;
  }

  // d: { ref: { b, c, v }, truth: the words before the verse's name, who: [{ id, name, an, w (what it wears), b, c, v
  // (c and v may be null), tier ('exact' for full marks, else the server's verdict), me, out (a ghost), said (the
  // answer in words) }] }
  function html(d) {
    const pl = places(d);
    const tm = timing(d);
    const who = d.who.map((q) => {
      const r = pl.of.get(q.id);
      const cls = ['ln-who', q.me ? 'me' : '', q.out ? 'out' : '', r.best ? 'best' : ''].filter(Boolean).join(' ');
      // (the nearer stand in front of the further; the nearest in front of all)
      const z = 4 + r.k + (r.best ? 50 : 0) + (q.me ? 100 : 0);
      const name = q.me ? '' : `<em class="ln-nm"><b>${esc(q.name)}</b></em>`;
      return `<span class="${cls}" style="--d:${r.d}ms;z-index:${z}" title="${esc(`${q.name}: ${q.said}`)}">${faceHTML(q.an, q.w)}${name}</span>`;
    }).join('');
    const name = `${bookName(d.ref.b)} ${d.ref.c}:${d.ref.v}`;
    const label = `${d.truth} ${name}. ${pl.order.slice().reverse().map((q) => `${q.name}, ${q.said}`).join('; ')}`;
    const sparks = SPARKS.map(([x, y]) => `<i style="--sx:${x}px;--sy:${y}px"></i>`).join('');
    return `
      <div class="lane${tm.ring ? ' ring' : ''}${tm.mine ? ' mine' : ''}" id="tape" role="img" aria-label="${esc(label)}" style="--t:${tm.at}ms">
        <i class="ln-bar"><span class="ln-end a">${esc(bookName(0))}</span><span class="ln-end z">${esc(bookName(books.length - 1))}</span></i>
        <svg class="ln-wires" shape-rendering="crispEdges" aria-hidden="true"></svg>
        <i class="ln-link" hidden></i>
        <i class="ln-post"></i>
        ${who}
        <i class="ln-sparks" aria-hidden="true">${sparks}</i>
      </div>`;
  }

  // Everything on the lane, in pixels. room.h: how high the lane may be; room.spill: how far a hat may stand out of
  // its top (into the well's own padding); room.words: a line of words the caller sets with my head (my verdict:
  // brawl.js), { w: how wide it is, row: the height it takes if it has to go under the lane }. The line goes beside
  // my head when there is room for it there, and the lane then has all of room.h; else under the lane.
  // Returns where it goes: { under: true }, or { side: 'r' (it starts x from the lane's left) or 'l' (it ends x
  // from the lane's right), x, top and size: where my head's square is, from the lane's top, and how big }.
  function lay(root, d, room = {}) {
    if (!root || !d) return null;
    const W = root.clientWidth;
    if (W < 200) return null;
    const spill = room.spill || 0;
    const words = room.words || null;
    // laid out again after the reveal is over (the window changed size): nothing plays a second time
    const now = performance.now();
    if (!root.dataset.born) root.dataset.born = String(now);
    else if (now - Number(root.dataset.born) > timing(d).at + 600) root.classList.add('still');
    const heads = $$('.ln-who', root);
    const post = $('.ln-post', root);
    const bar = $('.ln-bar', root);
    const link = $('.ln-link', root);
    const svg = $('.ln-wires', root);
    const sparks = $('.ln-sparks', root);
    const ends = $$('.ln-end', root);
    const pl = places(d);
    const mineAt = d.who.findIndex((q) => q.me);
    const mineEl = mineAt < 0 ? null : heads[mineAt];
    const rivalEls = heads.filter((el) => el !== mineEl);
    const names = rivalEls.map((el) => $('.ln-nm', el));
    for (const nm of names) { nm.classList.remove('nn'); nm.style.removeProperty('--nw'); nm.style.removeProperty('--nx'); }

    // ----- which size, and how big the heads -----
    let size = SIZES[SIZES.length - 1];
    let tm = 0;
    let tr = 0;
    let capH = 0;
    let over = 0;
    // (the top row: my head and the room over it; the foot: the wires, then one or two rows of rivals with their names)
    const headTop = () => Math.max(0, Math.ceil(tm * POP) - spill);
    const topOf = (sz) => (mineEl ? headTop() + tm + sz.stem : over + 3);
    // what a second row adds (named: with a line for names under it)
    const row2 = (named) => ROW_GAP + Math.ceil(tr * POP2) + tr + (named ? capH : 2);
    // k: how big the heads are against the size's own; r: a rival's against that; rows: one or two rows of rivals
    const fit = (sz0, k, h, r = 1, rows = 1, named = true) => {
      // (with two rows there is little height: the bar is thinner, the post and the stem shorter)
      const sz = rows > 1 ? { ...sz0, bar: Math.min(sz0.bar, 12), out: Math.min(sz0.out, 4), stem: Math.min(sz0.stem, 4) } : sz0;
      size = sz;
      tr = rivalEls.length ? Math.round(sz.tr * k * r) : 0;
      tm = mineEl ? Math.round(sz.tm * k) : 0;
      root.dataset.size = sz.key + (rows > 1 ? '2' : '');
      root.style.setProperty('--tm', `${tm}px`);
      root.style.setProperty('--tr', `${tr}px`);
      root.style.setProperty('--nm', `${sz.nm}px`);
      root.style.setProperty('--zt', `${sz.zt}px`);
      capH = names.reduce((a, nm) => Math.max(a, nm.offsetHeight + 3), 0);      // the name under a rival's head
      over = sz.out;
      const foot = rivalEls.length ? over + 4 + Math.ceil(tr * POP) + tr + capH + (rows > 1 ? row2(named) : 0) : over + 3;
      return !h || topOf(sz) + over + 2 + sz.bar + 2 + foot <= h;
    };
    const sizes = SIZES.filter((sz) => W >= sz.minW);
    // the size and k the heads had before they were made smaller (RIVAL): the biggest the room allows
    let k0 = MIN;
    const choose = (h) => {
      // the biggest heads a size can have here: 0 if it does not fit even at MIN
      const most = (sz) => { for (let k = GROW; k >= MIN - 1e-9; k -= 0.05) if (fit(sz, k, h)) return k; return 0; };
      for (const floor of [KEEP, MIN]) {
        for (const sz of sizes) { const k = most(sz); if (k >= floor - 1e-9) { k0 = k; fit(sz, k, h, RIVAL); return; } }
      }
      k0 = MIN;
      fit(SIZES[SIZES.length - 1], MIN, h, RIVAL);
    };
    // The Bible runs between a head's width in from either end of the bar, so that heads crowding at either end can
    // stand aside there too and none has to leave the lane (mine: half its width)
    const inset = () => Math.max(EDGE, Math.ceil(tm / 2) + 1, tr + 1);
    const xOf = (at) => Math.round(inset() + (at / Math.max(1, total - 1)) * (W - 2 * inset()));
    const mineX = () => (mineAt < 0 ? 0 : xOf(pl.of.get(d.who[mineAt].id).at));
    const mineLeft = () => clamp(mineX() - Math.round(tm / 2), 0, Math.max(0, W - tm));
    const wordGap = () => Math.round(tm * 0.22);
    // first as if the caller's words stood beside my head; if they have no room there, again with them under the lane
    choose(room.h);
    let below = !!words;
    if (words && mineEl && Math.max(mineLeft(), W - mineLeft() - tm) - wordGap() >= words.w) below = false;
    const hRoom = below && words && room.h ? room.h - words.row : room.h;
    if (hRoom !== room.h) choose(hRoom);
    const sz0 = size;

    const items = d.who.map((q, i) => { const el = heads[i]; const r = pl.of.get(q.id); return { q, el, r, x: 0 }; });
    const mine = mineAt < 0 ? null : items[mineAt];
    const rivals = items.filter((it) => it !== mine).sort((a, b) => a.r.at - b.r.at || b.r.off - a.r.off);
    // Two marks so close that no head could stand between their wires with room to spare (the same verse, or
    // nearly): their heads may stand edge to edge, a wire meeting a head at its very corner and a wire going by
    // running along a head's edge; their names no wider than their heads, if need be.
    const close = (p, q) => Math.abs(q.x - p.x) < 2 * INNER + GAP;
    // (where the marks are, at the size the heads have now)
    const marks = () => {
      for (const it of items) it.x = xOf(it.r.at);
      // (how far it is to the nearest other mark)
      for (const it of rivals) it.room = Math.min(...rivals.filter((o) => o !== it).map((o) => Math.abs(o.x - it.x)), W);
      for (const it of rivals) it.twin = rivals.some((o) => o !== it && close(o, it));
    };

    // ----- the rivals: where each head stands, and in which row -----
    // Each wire is fixed at its own mark. A head stands with its middle on its wire where it can; where heads (with
    // the room a hat takes over them, and their names) would run into each other, they move aside, the left one a
    // little to the left and the right one to the right, as far as the wire still meets the head's top edge INNER
    // in from its corner. Only where one row cannot hold them do the few that must go down to a second row, the
    // heads left in the first row standing aside to let their wires through. The rows say nothing about who did
    // better.
    // Set side by side in one row (list: in order, each { x: its wire, a / b: how far it reaches to its left / right
    // of its middle, lo / hi: where its middle may be, g: the room it wants to the next }), each as near its wire as it
    // can be; null if they cannot all stand there. Returns their middles.
    const pack = (list) => {
      const n = list.length;
      if (!n) return [];
      const pre = [0];
      for (let i = 1; i < n; i++) pre.push(pre[i - 1] + list[i - 1].b + list[i].a + list[i - 1].g);
      // as near as they can be, in order (pooling those that push each other)
      const blocks = [];
      list.forEach((it, i) => {
        let cur = { sum: it.x - pre[i], n: 1 };
        while (blocks.length && blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n > cur.sum / cur.n) { const p = blocks.pop(); cur = { sum: p.sum + cur.sum, n: p.n + cur.n }; }
        blocks.push(cur);
      });
      const z = [];
      for (const blk of blocks) for (let k = 0; k < blk.n; k++) z.push(blk.sum / blk.n);
      // then kept where each may be
      const L = [];
      const U = [];
      for (let i = 0; i < n; i++) L.push(Math.max(list[i].lo - pre[i], i ? L[i - 1] : -Infinity));
      for (let i = n - 1; i >= 0; i--) U[i] = Math.min(list[i].hi - pre[i], i < n - 1 ? U[i + 1] : Infinity);
      for (let i = 0; i < n; i++) if (L[i] > U[i] + 1e-6) return null;
      return z.map((v, i) => clamp(v, L[i], U[i]) + pre[i]);
    };
    const lit = size.wire / 2 + 1;     // half a wire, with its ink
    // how wide each name may be: whole (cut 0); cut short (1), to a few letters or as much as the nearest other mark
    // leaves room for; the same, but down to its head's width (3); and, for one in a crowd (its
    // head and short name, where it would stand, run into another's), none (2: a crowd stood aside in two rows
    // leaves no room for names that could be read; each is in its head's tooltip)
    const nameW = (it, cut) => {
      if (cut === 2 && it.crowd) return 0;
      const most = cut === 0 ? Infinity : Math.max(cut === 3 ? tr + 4 : Math.max(tr + 6, Math.round(size.nm * 3.4)), it.room - GAP);
      return Math.min(it.fw, most);
    };
    const reach = (it, nw) => {
      if (!nw) return { nx: 0, a: tr / 2, b: tr / 2 };
      const nx = clamp(it.x, nw / 2, W - nw / 2) - it.x;     // (a name at the lane's edge stands in from it)
      return { nx, a: Math.max(tr / 2, nw / 2 - nx), b: Math.max(tr / 2, nw / 2 + nx) };
    };
    // rows: the most rows there may be; cut: names cut short. Returns the best way, or null.
    const arrange = (rows, cut) => {
      for (const it of rivals) it.nw = nameW(it, cut);
      const ways = [];
      const n = rivals.length;
      const masks = [];
      for (let m = rows > 1 ? 1 : 0; m < (rows > 1 ? 1 << n : 1); m++) masks.push(m);
      const bits = (m) => { let c = 0; for (; m; m &= m - 1) c++; return c; };
      masks.sort((p, q) => bits(p) - bits(q) || p - q);
      let least = Infinity;
      for (const m of masks) {
        const down = bits(m);
        if (down > least) break;
        const up = [];
        const low = [];
        rivals.forEach((it, i) => {
          const { nx, a, b } = reach(it, it.nw);
          const inner = it.twin ? 0 : INNER;
          const one = { it, x: it.x, nx, a, b, lo: Math.max(tr / 2, it.x - (tr / 2 - inner)), hi: Math.min(W - tr / 2, it.x + (tr / 2 - inner)), g: GAP };
          if (m & (1 << i)) {
            low.push(one);
            // (its wire runs down through the first row)
            up.push({ pillar: true, x: it.x, a: lit, b: lit, lo: it.x, hi: it.x, g: GAP });
          } else up.push(one);
        });
        // two close ones: no room between them; a wire going by one of them may run along its edge
        const gaps = (list) => list.forEach((p, i) => {
          const q = list[i + 1];
          if (!q || !close(p, q)) return;
          // (a head's edge may lie on a wire going by, never over it; two wires may lie on each other)
          p.g = p.pillar && q.pillar ? -2 * lit : p.pillar || q.pillar ? -lit : 0;
        });
        gaps(up);
        gaps(low);
        const hu = pack(up);
        const hl = hu && pack(low);
        if (!hu || !hl) continue;
        let cost = 0;
        up.forEach((p, i) => { if (!p.pillar) { p.hc = hu[i]; cost += Math.abs(hu[i] - p.x); } });
        low.forEach((p, i) => { p.hc = hl[i]; cost += Math.abs(hl[i] - p.x); });
        least = down;
        ways.push({ cost, down, up: up.filter((p) => !p.pillar), low });
      }
      if (!ways.length) return null;
      ways.sort((p, q) => p.cost - q.cost);
      return ways[0];
    };
    // the names' own widths, at this size
    const measure = () => {
      marks();
      for (const it of rivals) { const nm = $('.ln-nm', it.el); nm.style.removeProperty('--nw'); it.fw = nm.offsetWidth; }
      const half = (it) => Math.max(tr, nameW(it, 1)) / 2;
      for (const it of rivals) it.crowd = rivals.some((o) => o !== it && Math.abs(o.x - it.x) < half(o) + half(it) + GAP);
    };
    measure();
    // one row, names whole, then cut short; else two rows, the heads as big as the height lets them be
    // (the second row has a line for names only if one of those in it keeps its name)
    let way = arrange(1, 0) || arrange(1, 1) || arrange(1, 3);
    if (!way) {
      for (let k = k0; k >= LEAST - 1e-9 && !way; k -= 0.05) {
        if (fit(sz0, k, hRoom, RIVAL, 2, true)) { measure(); way = arrange(2, 0) || arrange(2, 1); }
        if (!way && fit(sz0, k, hRoom, RIVAL, 2, false)) {
          measure();
          way = arrange(2, 2);
          if (way && way.low.some((p) => p.it.nw)) way = null;
        }
      }
    }
    // (and if not even that: one row, each head on its own wire, overlapping)
    let crowd = false;
    if (!way) {
      crowd = true;
      fit(sz0, k0, hRoom, RIVAL);
      measure();
      way = { up: rivals.map((it) => { it.nw = nameW(it, 1); const { nx } = reach(it, it.nw); return { it, x: it.x, nx, hc: clamp(it.x, tr / 2, W - tr / 2) }; }), low: [] };
    }
    const hw = size.post / 2;

    // ----- top to bottom: my head, its stem, the bar, the wires, the rivals -----
    const yMe = mineEl ? headTop() : 0;      // the top of my head's frame
    const barTop = topOf(size) + over + 2;
    const barBot = barTop + size.bar;
    const yRow = barBot + 2 + over + 4 + Math.ceil(tr * POP);              // the top of the first row's frames
    const yRow2 = yRow + tr + capH + ROW_GAP + Math.ceil(tr * POP2);       // and the second's
    const height = rivalEls.length ? (way.low.length ? yRow2 + tr + (way.low.some((p) => p.it.nw) ? capH : 2) : yRow + tr + capH) : barBot + 2 + over + 3;
    root.style.height = `${height}px`;
    // how far a hat may stand out over its head: up to the well's edge for me, up to the bar (or the names over it)
    // for a rival
    if (mineEl) mineEl.style.setProperty('--pop', `${yMe + spill}px`);
    bar.style.cssText = `left:0;top:${barTop}px;width:${W}px;height:${size.bar}px`;

    // ----- left to right: the Bible, Genesis to Revelation -----
    const tx = xOf(pl.ref);
    const postTop = barTop - over;
    const postBot = barBot + over;
    post.style.cssText = `left:${tx - hw}px;top:${postTop}px;width:${size.post}px;height:${postBot - postTop}px`;
    sparks.style.left = `${tx}px`;
    sparks.style.top = `${postTop}px`;
    // a name at the bar's end gives way to the post
    for (const el of ends) el.hidden = false;
    ends[0].hidden = tx - hw - 7 < ends[0].offsetLeft + ends[0].offsetWidth;
    ends[1].hidden = tx + hw + 7 > ends[1].offsetLeft;
    // where a stem or a wire meets the bar: on the post's end, for an answer that stands on the verse itself
    const under = (x) => Math.abs(x - tx) <= hw + size.mark / 2 + 1;
    const topAt = (x) => (under(x) ? postTop : barTop) - 2;
    const footAt = (x) => (under(x) ? postBot : barBot) + 2;

    const ink = size.wire + 2;
    const line = (path, col) => `<path d="${path}" stroke="${INK}" stroke-width="${ink}"/><path d="${path}" stroke="${col}" stroke-width="${size.wire}"/>`;
    const notch = (x, col) => (under(x) ? '' : `<rect x="${x - size.mark / 2 - 1}" y="${barTop - 3}" width="${size.mark + 2}" height="${size.bar + 6}" fill="${INK}"/><rect x="${x - size.mark / 2}" y="${barTop - 2}" width="${size.mark}" height="${size.bar + 4}" fill="${col}"/>`);
    // (drawn the furthest first: the nearer's wires lie over the further's, the nearest's over all)
    const wires = [];
    // ----- under the bar: the rivals, each on a straight wire up to its mark -----
    const taken = [];
    const place = (p, top, pop) => {
      const { it } = p;
      const left = Math.round(p.hc - tr / 2);
      it.el.style.left = `${left}px`;
      it.el.style.top = `${top}px`;
      it.el.style.setProperty('--pop', `${pop}px`);
      const nm = $('.ln-nm', it.el);
      if (!it.nw) nm.classList.add('nn');
      else if (it.nw < it.fw) nm.style.setProperty('--nw', `${Math.floor(it.nw)}px`);
      const nc = clamp(p.hc + p.nx, it.nw / 2, W - it.nw / 2);
      nm.style.setProperty('--nx', `${Math.round(nc - (left + tr / 2))}px`);
      // (crowded beyond help: a name that would lie on one already set is left out, the nearest's set first)
      if (crowd) {
        const l = nc - it.nw / 2;
        if (taken.some(([a, b]) => l < b + GAP && a < l + it.nw + GAP)) nm.classList.add('nn');
        else taken.push([l, l + it.nw]);
      }
      const y0 = footAt(it.x);
      // (the wire ends behind the head)
      wires.push([it, `<g class="w" data-id="${esc(it.q.id)}" style="--d:${it.r.d}ms">${line(`M${it.x} ${y0 - 2}V${top + Math.round(tr * 0.4)}`, MARK)}${notch(it.x, MARK)}</g>`]);
    };
    const order = (list) => list.slice().sort((p, q) => (q.it.r.best ? 1 : 0) - (p.it.r.best ? 1 : 0) || p.it.r.off - q.it.r.off);
    for (const p of order(way.up)) place(p, yRow, yRow - barBot - 1);
    for (const p of order(way.low)) place(p, yRow2, yRow2 - (yRow + tr + capH) - 1);
    // ----- over the bar: my head, on a stem straight down to my mark -----
    // (the caller's line of words goes beside it, on the side with more room)
    let where = { under: true };
    if (mine) {
      const sl = mineLeft();
      mine.el.style.left = `${sl}px`;
      mine.el.style.top = `${yMe}px`;
      if (!below) where = W - (sl + tm) >= sl ? { side: 'r', x: sl + tm + wordGap(), top: yMe, size: tm } : { side: 'l', x: W - sl + wordGap(), top: yMe, size: tm };
      const y1 = topAt(mine.x);
      wires.push([mine, `<g class="w own" data-id="${esc(mine.q.id)}" style="--d:${mine.r.d}ms">${line(`M${mine.x} ${yMe + tm - 2}V${y1 + 2}`, MINE)}${notch(mine.x, MINE)}</g>`]);
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
    svg.innerHTML = wires.sort(([a], [b]) => (a.r.best ? 1 : 0) - (b.r.best ? 1 : 0) || a.r.k - b.r.k).map(([, w]) => w).join('');

    // ----- the gold line from the gold-framed one's mark to the verse: along the bar's top if it is mine, else its foot -----
    const gold = pl.order.slice().reverse().find((q) => pl.of.get(q.id).best);
    const last = gold ? items.find((it) => it.q.id === gold.id) : null;
    if (last && Math.abs(last.x - tx) > hw + 1) {
      const a = Math.min(last.x, tx);
      const b = Math.max(last.x, tx);
      link.style.cssText = `left:${a}px;top:${last === mine ? barTop - 5 : barBot + 2}px;width:${b - a}px;transform-origin:${last.x < tx ? '0' : '100%'} 50%`;
      link.hidden = false;
    } else link.hidden = true;
    return where;
  }

  return { html, lay, timing };
}
