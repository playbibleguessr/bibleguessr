// Bible Guessr · the brawl's round summary ("the lane"): once a round is settled, where everyone guessed.
// brawl.js hands it the round (the verse, and who said what) and it draws itself into the deck's well; the look is
// in brawl.css ("the lane").
//
// One plain bar is the whole Bible in order: Genesis at its left end, Revelation at its right.
//   - The verse is marked on it by a thin gold post at its very place, and by nothing else: the hall's big screen
//     already names it (the user, 2026-12-16, of a name plate that lay on the bar there: one thing too many).
//   - My own guess comes from straight above: my animal's head, and a stem down to my mark on the bar.
//   - Everyone else's guess comes from below: their heads in a row under the bar, each with its name and a wire up
//     to its mark. Heads, not whole animals: they are read faster, and stay large in the little room there is.
//   - Nothing is written about how far off anybody was, or who was nearest or furthest: where a head hangs says it.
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
export function createTape({ books, bookName, fighters, fighterHTML }) {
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
      return `<span class="${cls}" style="--d:${r.d}ms" title="${esc(`${q.name}: ${q.said}`)}">${faceHTML(q.an, q.w)}${q.me ? '' : `<em class="ln-nm">${esc(q.name)}</em>`}</span>`;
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

  // Set side by side, in the order they come, as near where each wants to be as they can without one standing on
  // another: `want` is each one's left edge, `w` its width. Returns the left edges.
  function spread(list, W, gap) {
    const widths = list.reduce((a, it) => a + it.w, 0);
    const g = list.length > 1 ? Math.min(gap, (W - widths) / (list.length - 1)) : 0;      // too many for the line: they overlap, evenly
    let off = 0;
    const pre = list.map((it) => { const o = off; off += it.w + g; return o; });
    const hi = Math.max(0, W - (off - g));
    const blocks = [];
    list.forEach((it, i) => {
      let cur = { sum: it.want - pre[i], n: 1 };
      while (blocks.length && blocks[blocks.length - 1].sum / blocks[blocks.length - 1].n > cur.sum / cur.n) { const p = blocks.pop(); cur = { sum: p.sum + cur.sum, n: p.n + cur.n }; }
      blocks.push(cur);
    });
    const out = [];
    for (const blk of blocks) for (let k = 0; k < blk.n; k++) out.push(Math.round(clamp(blk.sum / blk.n, 0, hi) + pre[out.length]));
    return out;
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
    root.classList.remove('dense');

    // ----- which size, and how big the heads -----
    let size = SIZES[SIZES.length - 1];
    let tm = 0;
    let tr = 0;
    let capH = 0;
    let over = 0;
    // The rivals stand side by side: none is wider than its share of the line, and a name longer than that is cut
    // short (--nw).
    const share = rivalEls.length ? Math.floor((W - 3 * (rivalEls.length - 1)) / rivalEls.length) : W;
    root.style.setProperty('--nw', `${Math.max(20, share)}px`);
    // (the top row: my head and the room over it; the foot: the wires, the rivals and their names)
    const headTop = () => Math.max(0, Math.ceil(tm * POP) - spill);
    const topOf = (sz) => (mineEl ? headTop() + tm + sz.stem : over + 3);
    const fit = (sz, k, h) => {
      size = sz;
      tm = mineEl ? Math.round(sz.tm * k) : 0;
      tr = rivalEls.length ? Math.round(sz.tr * k) : 0;
      root.dataset.size = sz.key;
      root.style.setProperty('--tm', `${tm}px`);
      root.style.setProperty('--tr', `${tr}px`);
      root.style.setProperty('--nm', `${sz.nm}px`);
      root.style.setProperty('--zt', `${sz.zt}px`);
      capH = rivalEls.reduce((a, el) => Math.max(a, el.offsetHeight - tr), 0);      // the name under a rival's head
      over = sz.out;
      const foot = rivalEls.length ? over + 4 + Math.ceil(tr * POP) + tr + capH : over + 3;
      return tr <= share && (!h || topOf(sz) + over + 2 + sz.bar + 2 + foot <= h);
    };
    const sizes = SIZES.filter((sz) => W >= sz.minW);
    const choose = (h) => {
      // the biggest heads a size can have here: 0 if it does not fit even at MIN
      const most = (sz) => { for (let k = GROW; k >= MIN - 1e-9; k -= 0.05) if (fit(sz, k, h)) return k; return 0; };
      for (const floor of [KEEP, MIN]) {
        for (const sz of sizes) { const k = most(sz); if (k >= floor - 1e-9) { fit(sz, k, h); return; } }
      }
      fit(SIZES[SIZES.length - 1], MIN, h);
    };
    const xOf = (at) => Math.round(EDGE + (at / Math.max(1, total - 1)) * (W - 2 * EDGE));
    const mineX = mineAt < 0 ? 0 : xOf(pl.of.get(d.who[mineAt].id).at);
    const mineLeft = () => clamp(mineX - Math.round(tm / 2), 0, Math.max(0, W - tm));
    const wordGap = () => Math.round(tm * 0.22);
    // first as if the caller's words stood beside my head; if they have no room there, again with them under the lane
    choose(room.h);
    let below = !!words;
    if (words && mineEl && Math.max(mineLeft(), W - mineLeft() - tm) - wordGap() >= words.w) below = false;
    if (below && words && room.h) choose(room.h - words.row);
    const hw = size.post / 2;

    // ----- top to bottom: my head, its stem, the bar, the wires, the rivals -----
    const yMe = mineEl ? headTop() : 0;      // the top of my head's frame
    const barTop = topOf(size) + over + 2;
    const barBot = barTop + size.bar;
    const yRow = barBot + 2 + over + 4 + Math.ceil(tr * POP);              // the top of the rivals' frames
    const height = rivalEls.length ? yRow + tr + capH : barBot + 2 + over + 3;
    root.style.height = `${height}px`;
    // how far a hat may stand out over its head: up to the well's edge for me, up to the bar for a rival
    if (mineEl) mineEl.style.setProperty('--pop', `${yMe + spill}px`);
    for (const el of rivalEls) el.style.setProperty('--pop', `${yRow - barBot - 1}px`);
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

    const items = d.who.map((q, i) => { const el = heads[i]; const r = pl.of.get(q.id); return { q, el, r, x: xOf(r.at), w: el.offsetWidth }; });
    const mine = mineAt < 0 ? null : items[mineAt];
    const rivals = items.filter((it) => it !== mine).sort((a, b) => a.x - b.x || b.r.off - a.r.off);
    // too many names for the line: the heads alone
    if (rivals.length > 1 && rivals.reduce((a, it) => a + it.w, 0) + 3 * (rivals.length - 1) > W) {
      root.classList.add('dense');
      for (const it of rivals) it.w = it.el.offsetWidth;
    }
    rivals.forEach((it) => { it.want = it.x - it.w / 2; });
    spread(rivals, W, 3).forEach((left, i) => { rivals[i].left = left; rivals[i].hx = left + Math.round(rivals[i].w / 2); });

    const ink = size.wire + 2;
    const line = (path, col) => `<path d="${path}" stroke="${INK}" stroke-width="${ink}"/><path d="${path}" stroke="${col}" stroke-width="${size.wire}"/>`;
    const notch = (x, col) => (under(x) ? '' : `<rect x="${x - size.mark / 2 - 1}" y="${barTop - 3}" width="${size.mark + 2}" height="${size.bar + 6}" fill="${INK}"/><rect x="${x - size.mark / 2}" y="${barTop - 2}" width="${size.mark}" height="${size.bar + 4}" fill="${col}"/>`);
    let wires = '';
    // ----- under the bar: the rivals, each on a wire from its mark -----
    const pop = Math.ceil(tr * POP);
    rivals.forEach((it) => {
      it.el.style.left = `${it.left}px`;
      it.el.style.top = `${yRow}px`;
      const col = MARK;
      const y0 = footAt(it.x);
      // (the wire ends behind the head: where the frame begins)
      wires += `<g class="w" style="--d:${it.r.d}ms">${line(`M${it.x} ${y0 - 2}V${Math.min(y0 + 3, yRow - pop)}L${it.hx} ${yRow - pop + 2}V${yRow + Math.round(tr * 0.4)}`, col)}${notch(it.x, col)}</g>`;
    });
    // ----- over the bar: my head, on a stem straight down to my mark -----
    // (the caller's line of words goes beside it, on the side with more room)
    let where = { under: true };
    if (mine) {
      const sl = mineLeft();
      const cx = sl + Math.round(mine.w / 2);
      mine.el.style.left = `${sl}px`;
      mine.el.style.top = `${yMe}px`;
      if (!below) where = W - (sl + tm) >= sl ? { side: 'r', x: sl + tm + wordGap(), top: yMe, size: tm } : { side: 'l', x: W - sl + wordGap(), top: yMe, size: tm };
      const col = MINE;
      const y1 = topAt(mine.x);
      wires += `<g class="w own" style="--d:${mine.r.d}ms">${line(`M${cx} ${yMe + tm - 2}V${yMe + tm + 2}L${mine.x} ${Math.max(yMe + tm + 2, y1 - 3)}V${y1 + 2}`, col)}${notch(mine.x, col)}</g>`;
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
    svg.innerHTML = wires;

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
