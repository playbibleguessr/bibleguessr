// Bible Guessr · the brawl's round summary ("the lane"): once a round is settled, where everyone guessed.
// brawl.js hands it the round (the verse, and who said what) and it draws itself into the deck's well; the look is
// in brawl.css ("the lane").
//
// One plain bar is the whole Bible in order: Genesis at its left end, Revelation at its right.
//   - The verse is marked on it by a thin gold post at its very place, and by nothing else: the hall's big screen
//     already names it (the user, 2026-12-16, of a name plate that lay on the bar there: one thing too many).
//   - My own guess comes from straight above: my animal's head, and a stem down to my mark on the bar.
//   - Everyone else's guess comes from below: their heads in one row under the bar, each with its name and a short
//     wire straight up to its mark. Heads, not whole animals: they are read faster.
//   - Every head hangs straight under (mine straight over) its own mark, its middle on the mark, wherever the
//     others are: heads that guessed near each other overlap, and two on the same verse hang one on the other, the
//     nearer in front. Nobody is pushed aside, staggered, grouped or magnified (the user, 2026-12-23, after trying
//     all of that: a head moved off its place says the wrong thing). So the rivals' heads are smaller than mine, about
//     three quarters of what they were, to overlap less.
//   - Nothing is written about how far off anybody was. The nearest (all of them, if more than one was as near) are
//     framed in gold and stand in front of everyone, wire and name too; the furthest has a quiet 「最远」 by its name.
//     Names that would run into one already shown are left out (the nearest's first, then the furthest's, then the
//     nearer ones'); the furthest keeps its mark even then.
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
const RIVAL = 0.75;    // a rival's head, against what the room would give it (2026-12-23)
const ME = 1.3;        // and mine, against a rival's
const NGAP = 4;        // the least room between two names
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
  // stand on the verse itself), best (framed in gold: the nearest of all, nobody when fewer than two answered), far
  // (the furthest, when they are not all as near as each other), k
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
    const most = n ? Math.max(...order.map((r) => r.off)) : 0;
    const span = SPAN[Math.min(n, SPAN.length - 1)];
    const out = new Map();
    order.forEach((r, k) => out.set(r.q.id, { at: r.at, off: r.off, best: n >= 2 && (won ? r.q.id === d.win : r.off - least < 1e-9), far: n >= 2 && most - least > 1e-9 && most - r.off < 1e-9, k, d: Math.round(LEAD + (n > 1 ? span * Math.pow(k / (n - 1), EASE) : 0)) }));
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
      const far = r.far && !r.best && !q.me;
      const cls = ['ln-who', q.me ? 'me' : '', q.out ? 'out' : '', r.best ? 'best' : '', far ? 'far' : ''].filter(Boolean).join(' ');
      // (the nearer stand in front of the further; the nearest in front of all)
      const z = 4 + r.k + (r.best ? 50 : 0) + (q.me ? 100 : 0);
      const name = q.me ? '' : `<em class="ln-nm">${far ? `<i class="ln-far">${esc(t('ln_far'))}</i>` : ''}<b>${esc(q.name)}</b></em>`;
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
    for (const nm of names) nm.classList.remove('nn', 'tag');

    // ----- which size, and how big the heads -----
    let size = SIZES[SIZES.length - 1];
    let tm = 0;
    let tr = 0;
    let capH = 0;
    let over = 0;
    // (the top row: my head and the room over it; the foot: the wires, the rivals and their names)
    const headTop = () => Math.max(0, Math.ceil(tm * POP) - spill);
    const topOf = (sz) => (mineEl ? headTop() + tm + sz.stem : over + 3);
    // k: how big the heads are against the size's own; a rival's is RIVAL of that, mine ME of a rival's
    const fit = (sz, k, h) => {
      size = sz;
      tr = rivalEls.length ? Math.round(sz.tr * k * RIVAL) : 0;
      tm = mineEl ? Math.round((tr || sz.tr * k * RIVAL) * ME) : 0;
      root.dataset.size = sz.key;
      root.style.setProperty('--tm', `${tm}px`);
      root.style.setProperty('--tr', `${tr}px`);
      root.style.setProperty('--nm', `${sz.nm}px`);
      root.style.setProperty('--zt', `${sz.zt}px`);
      capH = names.reduce((a, nm) => Math.max(a, nm.offsetHeight + 3), 0);      // the name under a rival's head
      over = sz.out;
      const foot = rivalEls.length ? over + 4 + Math.ceil(tr * POP) + tr + capH : over + 3;
      return !h || topOf(sz) + over + 2 + sz.bar + 2 + foot <= h;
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
    // Every mark has its head's middle straight under it (or over it), so the Bible runs between the middles of a
    // head at either end, not from the bar's very ends.
    const inset = () => Math.max(EDGE, Math.ceil(Math.max(tm, tr) / 2) + 1);
    const xOf = (at) => Math.round(inset() + (at / Math.max(1, total - 1)) * (W - 2 * inset()));
    const mineAtOf = () => (mineAt < 0 ? 0 : xOf(pl.of.get(d.who[mineAt].id).at));
    const mineLeft = () => mineAtOf() - Math.round(tm / 2);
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

    const items = d.who.map((q, i) => { const el = heads[i]; const r = pl.of.get(q.id); return { q, el, r, x: xOf(r.at) }; });
    const mine = mineAt < 0 ? null : items[mineAt];
    const rivals = items.filter((it) => it !== mine);

    // ----- the rivals' names: each under its own head, shifted only as far as the lane's edge needs; one that would
    // run into a name already set is left out (the furthest then keeps its 「最远」 alone) -----
    const taken = [];
    // (the furthest's 「最远」 alone may also stand a little to one side, as long as it stays under its own head)
    const setName = (it, tagOnly) => {
      const nm = $('.ln-nm', it.el);
      nm.classList.toggle('tag', tagOnly);
      nm.style.removeProperty('--nx');
      const w = nm.offsetWidth;
      const free = (l) => l >= 0 && l + w <= W && !taken.some(([a, b]) => l < b + NGAP && a < l + w + NGAP);
      const c = clamp(it.x - w / 2, 0, W - w);
      const sides = tagOnly ? taken.flatMap(([a, b]) => [b + NGAP, a - NGAP - w]).filter((l) => l <= it.x + tr / 2 - 4 && l + w >= it.x - tr / 2 + 4) : [];
      const l = [c, ...sides.sort((p, q) => Math.abs(p - c) - Math.abs(q - c))].find(free);
      if (l === undefined) return false;
      taken.push([l, l + w]);
      nm.style.setProperty('--nx', `${Math.round(l + w / 2 - it.x)}px`);
      return true;
    };
    const rank = (it) => (it.r.best ? 0 : it.el.classList.contains('far') ? 1 : 2);
    for (const it of rivals.slice().sort((a, b) => rank(a) - rank(b) || a.r.off - b.r.off)) {
      if (setName(it, false)) continue;
      if (it.el.classList.contains('far') && setName(it, true)) continue;
      $('.ln-nm', it.el).classList.add('nn');
    }

    const ink = size.wire + 2;
    const line = (path, col) => `<path d="${path}" stroke="${INK}" stroke-width="${ink}"/><path d="${path}" stroke="${col}" stroke-width="${size.wire}"/>`;
    const notch = (x, col) => (under(x) ? '' : `<rect x="${x - size.mark / 2 - 1}" y="${barTop - 3}" width="${size.mark + 2}" height="${size.bar + 6}" fill="${INK}"/><rect x="${x - size.mark / 2}" y="${barTop - 2}" width="${size.mark}" height="${size.bar + 4}" fill="${col}"/>`);
    // (drawn the furthest first: the nearer's wires lie over the further's, the nearest's over all)
    const wires = [];
    // ----- under the bar: the rivals, each on a straight wire up to its mark -----
    for (const it of rivals) {
      it.el.style.left = `${it.x - Math.round(tr / 2)}px`;
      it.el.style.top = `${yRow}px`;
      const y0 = footAt(it.x);
      // (the wire ends behind the head)
      wires.push([it, `<g class="w" style="--d:${it.r.d}ms">${line(`M${it.x} ${y0 - 2}V${yRow + Math.round(tr * 0.4)}`, MARK)}${notch(it.x, MARK)}</g>`]);
    }
    // ----- over the bar: my head, on a stem straight down to my mark -----
    // (the caller's line of words goes beside it, on the side with more room)
    let where = { under: true };
    if (mine) {
      const sl = mine.x - Math.round(tm / 2);
      mine.el.style.left = `${sl}px`;
      mine.el.style.top = `${yMe}px`;
      if (!below) where = W - (sl + tm) >= sl ? { side: 'r', x: sl + tm + wordGap(), top: yMe, size: tm } : { side: 'l', x: W - sl + wordGap(), top: yMe, size: tm };
      const y1 = topAt(mine.x);
      wires.push([mine, `<g class="w own" style="--d:${mine.r.d}ms">${line(`M${mine.x} ${yMe + tm - 2}V${y1 + 2}`, MINE)}${notch(mine.x, MINE)}</g>`]);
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
