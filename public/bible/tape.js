// Bible Guessr · the brawl's round summary ("the lane"): once a round is settled, where everyone guessed.
// brawl.js hands it the round (the verse, and who said what) and it draws itself into the deck's well; the look is
// in brawl.css ("the lane").
//
// One plain bar is the whole Bible in order: Genesis at its left end, Revelation at its right.
//   - The verse is marked on it by a thin gold post at its very place: the hall's big screen already names it.
//   - My own guess comes from straight above: my animal's head, and a straight stem down to my mark on the bar.
//   - Everyone else's guess comes from below, each head straight under its own mark on a straight wire, with its
//     name under it (2026-12-23, the user's rules: a head is never pushed sideways away from its mark, so that
//     where a head hangs is where its guess is, and no line has to be followed by eye).
//       · Two heads that would touch: the second drops to a second row, both still straight under their marks,
//         as long as its wire passes clear of the first row's faces and names.
//       · Heads that still cannot be told apart that way (the same verse, a pixel or two apart, a crowd): one small
//         crowd hanging from one shared wire. Each one's own mark stays on the bar, joined under it by a short
//         bracket. Inside the crowd they go down from the nearest to the furthest: the nearest whole and next to
//         the bar, the others smaller and a little overlapped, each with its name beside it. Two who picked the
//         very same verse: the later one says 「同点」 ("Same").
//       · A crowd too tall for the room keeps its nearest, the round's nearest and furthest; the rest fold into
//         a 「+N」 key that opens a list.
//   - The nearest of all (everyone tied for it) is marked 「最近」, their mark and wire turn gold; the furthest is
//     marked 「最远」, quietly. Both marks stay until the next round. In a battle royale the round's winner (the
//     server's own settling) is a separate mark, 「胜者」, and keeps the gold frame.
//   - They are shown one after another, the furthest from the verse first and the nearest last, in one to two
//     seconds in all. A note sounds as each lands, a step higher every time; the nearest bumps towards the bar as
//     it lands, a gold line runs from its mark to the verse, and the post rings (brawl.js plays the sounds at the
//     moments timing() names).
// (History: four coloured steps round the verse; from 2026-12-12 one plain bar that was the Bible in order; on
// 2026-12-16 a bar of distances, then the Bible in order again with heads; until 2026-12-23 the rivals were set
// side by side under the bar and joined to their marks by bent wires. The bar of distances is kept in
// archive/lane-distance-2026-12-16/.)
const $ = (sel, el) => el.querySelector(sel);
const $$ = (sel, el) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const given = (x) => x !== null && x !== undefined;

const INK = '#13202F';
const MARK = '#FDF5D9';       // a rival's mark on the bar, and its wire
const MINE = '#C6D858';       // mine: the colour my own name has everywhere
const GOLD = '#F0C04A';       // the nearest's mark and wire (and the verse's post)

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
// better than large heads with small type); failing that, a crowd is folded (+N) rather than every head shrunk;
// failing that, the first that fits at MIN, else the smaller.
// tm, tr: how wide my head and a rival's are; nm: the names; tg: the marks (最近 / 最远); zt: the words at the
// bar's ends; out: how far the post stands out of the bar, over and under it; bar: how thick the bar is; post,
// mark, wire: how thick those are; stem: between my head and the bar; minW: the narrowest lane this size is used on.
const SIZES = [
  { key: 'l', tm: 60, tr: 48, nm: 18, tg: 14, zt: 18, out: 6, bar: 24, post: 6, mark: 4, wire: 3, stem: 6, minW: 860 },
  { key: 'm', tm: 48, tr: 40, nm: 12, tg: 12, zt: 12, out: 5, bar: 18, post: 4, mark: 4, wire: 2, stem: 5, minW: 0 },
];
const KEEP = 0.75;
const MIN = 0.6;
const GROW = 1.3;
const POP = 0.3;       // how much of a head's width is kept clear over it, for ears and a hat
const EDGE = 5;        // the bar's first and last pixels are its rim: no mark stands there
const GAP = 3;         // the least room between two things side by side
const SUB = 0.72;      // a crowd's other heads, against its nearest's
const STACK = 0.8;     // how far down each of them comes after the one before, against its own height
const SAME_PX = 2;     // marks this close on the bar are one crowd whatever else there is room for
const SPREAD = 1;      // the furthest apart two marks of one crowd may be, in a rival's head widths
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
export function createTape({ books, bookName, fighters, fighterHTML, t = (k) => k }) {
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
  // stand on the verse itself), k (their turn in the reveal, the furthest first, and of two as near as each other
  // mine last), d (when they set off), and the marks, all from the true distances, never from where a head hangs:
  //   near: the nearest of all (every one tied for it; nobody when fewer than two answered);
  //   far: the furthest of all (every one tied for it; only with three or more, and not when all are as near);
  //   win: in a battle royale (d.win, 2026-12-20), the round's winner as the server settled it (the one whose punch
  //     put the others out), who may hang further off than the nearest (an Ironfist on the wrong book);
  //   best: framed in gold and the last to land, with the post ringing: the winner in a battle royale (nobody if
  //     nobody won), else the nearest.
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
    order.forEach((r, k) => {
      const near = n >= 2 && r.off - least < 1e-9;
      const win = won && r.q.id === d.win;
      out.set(r.q.id, {
        at: r.at, off: r.off, near, win, best: n >= 2 && (won ? win : near),
        far: n >= 3 && most - least > 1e-9 && most - r.off < 1e-9,
        k, d: Math.round(LEAD + (n > 1 ? span * Math.pow(k / (n - 1), EASE) : 0)),
      });
    });
    return { ref, of: out, order: order.map((r) => r.q) };
  }
  // The reveal's moments, in milliseconds from when the lane is drawn. lands: when each head lands, in the order
  // they come; at: when the last one does; ring: whether the post rings then (somebody was nearest, or won);
  // mine: it was I.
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
  // the marks a head carries: 最近 / 胜者 / 最远
  function tagsHTML(r, me) {
    const tags = [r.near ? ['near', 'ln_near'] : null, r.win ? ['win', 'ln_win'] : null, r.far ? ['far', 'ln_far'] : null, me ? null : ['same', 'ln_same']].filter(Boolean);
    return `<span class="ln-tags">${tags.map(([c, k]) => `<b class="ln-tag ${c}">${esc(t(k))}</b>`).join('')}</span>`;
  }

  // d: { ref: { b, c, v }, truth: the words before the verse's name, who: [{ id, name, an, w (what it wears), b, c, v
  // (c and v may be null), tier ('exact' for full marks, else the server's verdict), me, out (a ghost), said (the
  // answer in words) }], win (a battle royale only) }
  function html(d) {
    const pl = places(d);
    const tm = timing(d);
    const who = d.who.map((q) => {
      const r = pl.of.get(q.id);
      const cls = ['ln-who', q.me ? 'me' : '', q.out ? 'out' : '', r.best ? 'best' : '', r.near ? 'near' : '', r.far ? 'far' : ''].filter(Boolean).join(' ');
      return `<span class="${cls}" style="--d:${r.d}ms" data-id="${esc(q.id)}" title="${esc(`${q.name}: ${q.said}`)}">${faceHTML(q.an, q.w)}${q.me ? '' : `<em class="ln-nm"><i class="ln-same">${esc(t('ln_same'))}</i>${esc(q.name)}</em>`}${tagsHTML(r, q.me)}</span>`;
    }).join('');
    const name = `${bookName(d.ref.b)} ${d.ref.c}:${d.ref.v}`;
    const marks = (key, f) => { const qs = pl.order.filter((q) => pl.of.get(q.id)[f]); return qs.length ? ` ${t(key)}: ${qs.map((q) => q.name).join(', ')}.` : ''; };
    const label = `${d.truth} ${name}.${marks('ln_near', 'near')}${marks('ln_far', 'far')}${marks('ln_win', 'win')} ${pl.order.slice().reverse().map((q) => `${q.name}, ${q.said}`).join('; ')}`;
    const sparks = SPARKS.map(([x, y]) => `<i style="--sx:${x}px;--sy:${y}px"></i>`).join('');
    return `
      <div class="lane${tm.ring ? ' ring' : ''}${tm.mine ? ' mine' : ''}" id="tape" role="group" aria-label="${esc(label)}" style="--t:${tm.at}ms">
        <i class="ln-bar"><span class="ln-end a">${esc(bookName(0))}</span><span class="ln-end z">${esc(bookName(books.length - 1))}</span></i>
        <svg class="ln-wires" shape-rendering="crispEdges" aria-hidden="true"></svg>
        <i class="ln-link" hidden></i>
        <i class="ln-post"></i>
        ${who}
        <span class="ln-keys"></span>
        <ul class="ln-list" hidden></ul>
        <i class="ln-sparks" aria-hidden="true">${sparks}</i>
      </div>`;
  }

  // ----- the rivals under the bar: where each head can hang -----
  // Everything is worked out as boxes first (l, t, r, b, in the lane's pixels), and only then put on the page.
  const box = (l, t, w, h) => ({ l, t, r: l + w, b: t + h });
  const touch = (a, b) => a.l < b.r + GAP && b.l < a.r + GAP && a.t < b.b + 1 && b.t < a.b + 1;
  const crosses = (w, b) => w.x > b.l - 2 && w.x < b.r + 2 && w.t < b.b && b.t < w.b;
  // whether a way of hanging (o) can go in beside those already hung: no box on another's, no wire through another's
  function fits(o, placed) {
    for (const p of placed) {
      for (const a of o.boxes) for (const b of p.boxes) if (touch(a, b)) return false;
      for (const w of o.wires) for (const b of p.boxes) if (crosses(w, b)) return false;
      for (const w of p.wires) for (const b of o.boxes) if (crosses(w, b)) return false;
    }
    return true;
  }
  // Which of a crowd's others are shown when only `rows` of them have room: the round's nearest, the winner and the
  // furthest first (mode 'must': all of these, or the crowd does not hang so), then the nearer ones. Mode 'all':
  // every one, or the crowd does not hang so. Returns null for "does not hang so".
  function shown(subs, rows, mode) {
    if (rows >= subs.length) return subs;
    if (mode === 'all') return null;
    const rank = (it) => (it.r.near ? 0 : it.r.win ? 1 : it.r.far ? 2 : 3);
    const must = subs.filter((it) => rank(it) < 3);
    if (mode === 'must' && must.length > rows) return null;
    const keep = subs.slice().sort((a, b) => rank(a) - rank(b)).slice(0, rows);
    return subs.filter((it) => keep.includes(it));
  }
  // The ways one rival or one crowd can hang, the likeliest first. g: the sizes and heights (lay: geo); W: the
  // lane's width; lim: how low anything may come; mode: how much of a crowd may be folded away (shown()).
  function ways(u, g, W, lim, mode, bare = false) {
    const T = g.tr;
    // A head, and under it a line with its marks and its name, in the middle or leaning one way (to keep clear of
    // a wire, or of the lane's end). nl/nt, tag: where the name and the marks go, from the head's own corner.
    // The line is boxed from the head's top down: no other head may hang over it, where its words could be taken
    // for that head's. cut: the name's width, if it has to be cut short to leave room.
    const head = (it, top, lean, cut = 0) => {
      const hl = Math.round(clamp(it.x - T / 2, 0, W - T));
      const nw = cut < 0 ? 0 : cut || it.nw;      // (cut -1: no name at all, only the marks)
      const tw = it.tw ? it.tw + (nw ? 3 : 0) : 0;
      const lw = tw + nw;
      let ll = lean === 'c' ? hl + T / 2 - lw / 2 : lean === 'r' ? hl : hl + T - lw;
      ll = Math.round(clamp(ll, 0, Math.max(0, W - lw)));
      const nt = T + 3;
      const boxes = [box(hl, top - g.ear, T, T + g.ear), box(ll, top - g.ear, lw, g.ear + nt + Math.max(g.nameH, it.th || 0))];
      return { it, top, hl, nl: ll + tw - hl, nt, cut, tag: it.tw ? { l: ll - hl, t: nt + Math.round((g.nameH - it.th) / 2) } : null, boxes, end: [ll, ll + lw] };
    };
    // the name in full, else cut to about half, else to a letter or two
    // (and, as the last resort with bare, none at all)
    const cuts = (it) => [0, ...[Math.round(it.nw * 0.6), Math.min(it.nw, Math.round(g.nameH * 2.2))].filter((w, i, a) => w < it.nw && a.indexOf(w) === i), ...(bare ? [-1] : [])];
    const low = (boxes) => boxes.every((b) => b.b <= lim);
    const out = [];
    if (u.length === 1) {
      const it = u[0];
      for (const [row, top] of [[1, g.y1], [2, g.y2]]) {
        for (const [lean, cut] of cuts(it).flatMap((c) => ['c', 'l', 'r'].map((l) => [l, c]))) {
          const h = head(it, top, lean, cut);
          if (low(h.boxes)) out.push({ kind: 'one', row, heads: [h], boxes: h.boxes, wires: [{ x: it.x, t: g.barBot, b: top }] });
        }
      }
      // last of all, a head with no name under it (its marks still are): its name is in the list it opens
      if (bare) {
        const hl = Math.round(clamp(it.x - T / 2, 0, W - T));
        const boxes = [box(hl, g.y1 - g.ear, T, T + g.ear)];
        let tag = null;
        if (it.tw) {
          const tl = Math.round(clamp(hl + T / 2 - it.tw / 2, 0, W - it.tw));
          tag = { l: tl - hl, t: T + 3 };
          boxes.push(box(tl, g.y1 + T + 3, it.tw, it.th));
        }
        if (low(boxes)) out.push({ kind: 'one', row: 1, heads: [{ it, top: g.y1, hl, nl: 0, nt: T + 3, tag, boxes, bare: true }], boxes, wires: [{ x: it.x, t: g.barBot, b: g.y1 }] });
      }
      return out;
    }
    // a crowd: the nearest first; two that picked the same verse stay together, in the order they came
    const m = u.slice().sort((a, b) => a.r.off - b.r.off || a.at - b.at || a.r.k - b.r.k);
    const subs = m.slice(1);
    const s = g.s;
    // how many of the others have room under the nearest
    const rows = lim >= g.yS + s ? Math.floor((lim - g.yS - s) / g.step) + 1 : 0;
    const vis = shown(subs, rows, mode) || [];
    const hidden = subs.filter((it) => !vis.includes(it));
    // (none of the others shown under it: that is the row beside it with none shown, below)
    for (const side of shown(subs, rows, mode) && vis.length ? ['r', 'l'] : []) {
      for (const lean of ['c', 'l', 'r']) {
        const lead = head(m[0], g.y1, lean);
        const cx = lead.hl + T / 2;
        const sl = Math.round(clamp(cx - s / 2, 0, W - s));
        const heads = [lead];
        const boxes = lead.boxes.slice();
        // the row the +N key goes at the end of: the last one shown
        let tail = { l: lead.end[0], r: lead.end[1], t: lead.top + lead.nt };
        vis.forEach((it, i) => {
          const top = g.yS + i * g.step;
          const nt = Math.round(s * 0.34 + (s * 0.66 - g.nameH) / 2);
          const nl = side === 'r' ? s + 3 : -3 - it.nw;
          const tag = it.tw ? { l: side === 'r' ? nl + it.nw + 3 : nl - 3 - it.tw, t: Math.round(s * 0.34 + (s * 0.66 - it.th) / 2) } : null;
          const parts = [box(sl, top, s, s), box(sl + nl, top + nt, it.nw, g.nameH)];
          if (tag) parts.push(box(sl + tag.l, top + tag.t, it.tw, it.th));
          heads.push({ it, top, hl: sl, nl, nt, tag, sub: true, side, z: vis.length - i });
          boxes.push(...parts);
          tail = { l: Math.min(...parts.map((b) => b.l)), r: Math.max(...parts.map((b) => b.r)), t: top + nt };
        });
        let key = null;
        if (hidden.length) {
          const kl = side === 'r' ? tail.r + 4 : tail.l - 4 - g.keyW;
          key = { l: Math.round(kl), t: tail.t, n: hidden.length };
          boxes.push(box(key.l, key.t, g.keyW, g.keyH));
        }
        if (boxes.some((b) => b.l < 0 || b.r > W) || !low(boxes)) continue;
        out.push({ kind: 'crowd', row: 1, heads, hidden, key, lead: m[0], all: m, boxes, wires: [{ x: m[0].x, t: g.barBot, b: g.y1 }] });
      }
    }
    // In a lane too low for that (most of them: the well leaves room for one row of heads and names): the others
    // beside the nearest, smaller and a little overlapped, outwards from it in the order of their distance, their
    // bottoms level with its. Their names are in the list the crowd opens; their marks (and 「同点」) over their heads.
    // Those there is no room for go into a +N key at the end.
    const fs = Math.round(T * 0.8);      // (a little larger than in the column: they overlap more)
    const st = Math.round(fs * 0.7);
    for (let n = subs.length; n >= 0; n--) {
      const vis2 = shown(subs, n, mode);
      if (!vis2 || (n < subs.length && vis2.length !== n)) continue;
      const hid2 = subs.filter((it) => !vis2.includes(it));
      for (const side of ['r', 'l']) {
        for (const cut of cuts(m[0])) {
          const lead = head(m[0], g.y1, side === 'r' ? 'l' : 'r', cut);
          const heads = [lead];
          const boxes = lead.boxes.slice();
          const top = g.y1 + T - fs;
          let edge = side === 'r' ? lead.hl + T : lead.hl;
          // (the marks over the heads go one after another, clear of the nearest's head; one with no room is left
          // to the list)
          let room = side === 'r' ? lead.hl + T + 1 : lead.hl - 1;
          vis2.forEach((it, i) => {
            const hl = side === 'r' ? lead.hl + T + 2 + i * st : lead.hl - 2 - fs - i * st;
            const tw = it.fw + (it.same ? g.sameW + 3 : 0) - (it.fw || it.same ? 3 : 0);
            const th = tw > 0 ? Math.max(it.th || 0, g.sameH) : 0;
            let tag = null;
            if (tw) {
              let tl = Math.round(hl + fs / 2 - tw / 2);
              tl = side === 'r' ? Math.max(tl, room) : Math.min(tl + tw, room) - tw;
              if (tl >= 0 && tl + tw <= W) {
                tag = { l: tl - hl, t: -th - 2 };
                boxes.push(box(tl, top - th - 2, tw, th));
                room = side === 'r' ? tl + tw + 3 : tl - 3;
              }
            }
            heads.push({ it, top, hl, tag, sub: true, fan: true, size: fs, side, z: vis2.length - i });
            boxes.push(box(hl, top, fs, fs));
            edge = side === 'r' ? hl + fs : hl;
          });
          let key = null;
          if (hid2.length && vis2.length) {
            key = { l: Math.round(side === 'r' ? edge + 4 : edge - 4 - g.keyW), t: Math.round(top + fs / 2 - g.keyH / 2), n: hid2.length };
          } else if (hid2.length) {
            // none of them shown: the key is pinned to the nearest's own frame, so that it is not taken for a neighbour's
            key = { l: Math.round(side === 'r' ? lead.hl + T - g.keyW + 4 : lead.hl - 4), t: Math.round(g.y1 + T * 0.34 - g.keyH / 2), n: hid2.length };
          }
          if (key) boxes.push(box(key.l, key.t, g.keyW, g.keyH));
          if (boxes.some((b) => b.l < 0 || b.r > W) || !low(boxes)) continue;
          out.push({ kind: 'crowd', row: 1, heads, hidden: hid2, key, lead: m[0], all: m, boxes, wires: [{ x: m[0].x, t: g.barBot, b: g.y1 }] });
        }
      }
    }
    return out;
  }
  // Hang them all, from Genesis to Revelation. A rival who cannot hang anywhere joins the crowd on its left, and
  // the whole is tried again; marks a pixel or two apart are one crowd from the start. null: they do not all go in
  // above lim this way.
  function hang(rivals, g, W, lim, mode, loose = false, bare = false) {
    const sorted = rivals.slice().sort((a, b) => a.x - b.x || a.r.off - b.r.off);
    let units = [];
    for (const it of sorted) {
      const u = units[units.length - 1];
      if (u && it.x - u[u.length - 1].x <= SAME_PX) u.push(it); else units.push([it]);
    }
    for (let tries = 0; tries <= sorted.length; tries++) {
      // each in the first way that leaves room for those after it (a few thousand tries at most); bad: the one
      // the search got stuck at furthest along
      const opts = units.map((u) => ways(u, g, W, lim, mode, bare));
      const placed = [];
      let steps = 0;
      let bad = 0;
      const go = (i) => {
        if (i === units.length) return true;
        bad = Math.max(bad, i);
        for (const o of opts[i]) {
          if (++steps > 4000) return false;
          if (!fits(o, placed)) continue;
          placed.push(o);
          if (go(i + 1)) return true;
          placed.pop();
        }
        return false;
      };
      if (go(0)) return { placed, bottom: placed.reduce((a, p) => Math.max(a, ...p.boxes.map((b) => b.b)), 0) };
      if (units.length < 2) return null;
      // it joins the nearer of its two neighbours on the bar; but a crowd never reaches far along the bar: its
      // heads hang by the nearest's mark, and a head whose own mark is further off than that would be read as a
      // guess where it hangs (the user's report, 2026-12-23)
      const reach = (a, b) => b[b.length - 1].x - a[0].x;
      const span = Math.max(SAME_PX, Math.round(g.tr * SPREAD));
      const cand = [bad - 1, bad + 1].filter((n) => n >= 0 && n < units.length)
        .map((n) => (n < bad ? [n, bad] : [bad, n]))
        .map(([a, b]) => ({ a, gap: units[b][0].x - units[a][units[a].length - 1].x, ok: loose || reach(units[a], units[b]) <= span }))
        .filter((c) => c.ok)
        .sort((p, q) => p.gap - q.gap);
      if (!cand.length) return null;
      const a = cand[0].a;
      units = [...units.slice(0, a), [...units[a], ...units[a + 1]], ...units.slice(a + 2)];
    }
    return null;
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
    const keys = $('.ln-keys', root);
    const list = $('.ln-list', root);
    const ends = $$('.ln-end', root);
    const pl = places(d);
    const xOf = (at) => Math.round(EDGE + (at / Math.max(1, total - 1)) * (W - 2 * EDGE));
    const items = d.who.map((q, i) => {
      const el = heads[i];
      const r = pl.of.get(q.id);
      el.classList.remove('sub', 'fold', 'same', 'flip', 'fan', 'bare');
      delete el.dataset.crowd;
      for (const p of [el, $('.ln-nm', el), $('.ln-tags', el)]) if (p) p.removeAttribute('style');
      el.style.setProperty('--d', `${r.d}ms`);
      return { q, el, r, at: r.at, x: xOf(r.at), nm: $('.ln-nm', el), tags: $('.ln-tags', el) };
    });
    const mine = items.find((it) => it.q.me) || null;
    const rivals = items.filter((it) => it !== mine);
    list.hidden = true;
    keys.innerHTML = '';
    // 「同点」: a rival who picked the very verse a nearer one (or an earlier one, as near) picked
    const seen = new Set();
    for (const it of rivals.slice().sort((a, b) => a.r.off - b.r.off || a.at - b.at || a.r.k - b.r.k)) {
      const key = it.at.toFixed(3);
      it.same = seen.has(key);
      if (it.same) it.el.classList.add('same');
      seen.add(key);
    }
    root.style.setProperty('--nw', `${Math.max(48, Math.floor(W / 3))}px`);

    // ----- the sizes: what the type of each size makes of the names, the marks and the +N key -----
    const probe = document.createElement('button');
    probe.className = 'ln-more';
    probe.textContent = t('ln_more', { n: 8 });
    keys.append(probe);
    const chip = document.createElement('b');
    chip.className = 'ln-tag';
    chip.style.position = 'absolute';
    chip.textContent = t('ln_same');
    keys.append(chip);
    const typeOf = new Map();
    const measure = (sz) => {
      if (typeOf.has(sz.key)) return typeOf.get(sz.key);
      root.style.setProperty('--nm', `${sz.nm}px`);
      root.style.setProperty('--tg', `${sz.tg}px`);
      let nameH = 0;
      for (const it of rivals) { it.nw = it.nm.offsetWidth; nameH = Math.max(nameH, it.nm.offsetHeight); }
      for (const it of items) {
        it.tw = it.tags ? it.tags.offsetWidth : 0;
        it.th = it.tags ? it.tags.offsetHeight : 0;
        // (beside the nearest of a crowd, a head says only 胜者 / 最远 / 同点: one tied for nearest is framed in gold)
        it.fw = it.tags ? $$('.ln-tag.win, .ln-tag.far', it.tags).reduce((a, e) => a + e.offsetWidth + 3, 0) : 0;
      }
      const m = { nameH, keyW: probe.offsetWidth, keyH: probe.offsetHeight, sameW: chip.offsetWidth, sameH: chip.offsetHeight, nw: rivals.map((it) => it.nw), tw: items.map((it) => [it.tw, it.th, it.fw]) };
      typeOf.set(sz.key, m);
      return m;
    };
    const use = (sz) => {
      const m = measure(sz);
      rivals.forEach((it, i) => { it.nw = m.nw[i]; });
      items.forEach((it, i) => { [it.tw, it.th, it.fw] = m.tw[i]; });
      return m;
    };
    // the heights of everything, for one size and one scale of the heads
    const geo = (sz, k) => {
      const m = use(sz);
      const tm = mine ? Math.round(sz.tm * k) : 0;
      const tr = rivals.length ? Math.round(sz.tr * k) : 0;
      const yMe = mine ? Math.max(0, Math.ceil(tm * POP) - spill) : 0;      // the top of my head's frame
      const barTop = (mine ? yMe + tm + sz.stem : sz.out + 3) + sz.out + 2;
      const barBot = barTop + sz.bar;
      const pop = Math.ceil(tr * POP);
      const ear = Math.round(pop * 0.5);
      const y1 = barBot + 2 + sz.out + 4 + pop;                      // the top of the first row's frames
      const s = Math.round(tr * SUB);
      return {
        sz, k, tm, tr, s, step: Math.round(s * STACK), pop, ear, yMe, barTop, barBot, y1,
        y2: y1 + tr + 3 + m.nameH + 4 + ear,                          // the second row's
        yS: y1 + tr + 3 + m.nameH + 3,                                // a crowd's first other
        nameH: m.nameH, keyW: m.keyW, keyH: m.keyH, sameW: m.sameW, sameH: m.sameH,
      };
    };
    const most = (g) => (rivals.length ? 0 : g.barBot + 2 + g.sz.out + 3);
    // one size and one scale: how they hang above h (mode: how much of a crowd may be folded away, shown())
    const tryAt = (sz, k, h, mode, bare) => {
      const g = geo(sz, k);
      if (h && most(g) > h) return null;
      const L = hang(rivals, g, W, h || Infinity, mode, false, bare);
      return L ? { g, L, height: Math.max(L.bottom, most(g)) } : null;
    };
    const sizes = SIZES.filter((sz) => W >= sz.minW);
    // Every head shown, at no less than KEEP; else a crowd folded (+N), keeping the nearest, the winner and the
    // furthest in sight; else any fold; and only then heads down to MIN.
    const choose = (h) => {
      // (then, before any crowd may reach far along the bar, a lone head may do without its name)
      for (const [floor, mode, bare] of [[KEEP, 'all'], [KEEP, 'must'], [KEEP, 'any'], [MIN, 'any'], [KEEP, 'any', true], [MIN, 'any', true]]) {
        for (const sz of sizes) {
          for (let k = GROW; k >= floor - 1e-9; k -= 0.05) { const got = tryAt(sz, k, h, mode, bare); if (got) return got; }
        }
      }
      const g = geo(SIZES[SIZES.length - 1], MIN);
      // (nothing else would do: the crowds may then reach as far as they must)
      const L = hang(rivals, g, W, h || Infinity, 'any', true) || hang(rivals, g, W, Infinity, 'any', true) || { placed: [], bottom: 0 };
      return { g, L, height: Math.max(L.bottom, most(g)) };
    };
    const mineX = mine ? mine.x : 0;
    const mineLeft = (g) => clamp(mineX - Math.round(g.tm / 2), 0, Math.max(0, W - g.tm));
    const wordGap = (g) => Math.round(g.tm * 0.22);
    // first as if the caller's words stood beside my head; if they have no room there, again with them under the lane
    let got = choose(room.h);
    let below = !!words;
    const myTag = () => (mine && mine.tw ? mine.tw + 6 : 0);
    if (words && mine && Math.max(mineLeft(got.g), W - mineLeft(got.g) - got.g.tm) - wordGap(got.g) - myTag() >= words.w) below = false;
    if (below && words && room.h) got = choose(room.h - words.row);
    probe.remove();
    chip.remove();
    const { g, L } = got;
    const size = g.sz;
    use(size);
    root.dataset.size = size.key;
    root.style.setProperty('--nm', `${size.nm}px`);
    root.style.setProperty('--tg', `${size.tg}px`);
    root.style.setProperty('--tm', `${g.tm}px`);
    root.style.setProperty('--tr', `${g.tr}px`);
    root.style.setProperty('--ts', `${g.s}px`);
    root.style.setProperty('--zt', `${size.zt}px`);
    root.style.height = `${got.height}px`;
    const hw = size.post / 2;
    bar.style.cssText = `left:0;top:${g.barTop}px;width:${W}px;height:${size.bar}px`;

    // ----- left to right: the Bible, Genesis to Revelation -----
    const tx = xOf(pl.ref);
    const postTop = g.barTop - size.out;
    const postBot = g.barBot + size.out;
    post.style.cssText = `left:${tx - hw}px;top:${postTop}px;width:${size.post}px;height:${postBot - postTop}px`;
    sparks.style.left = `${tx}px`;
    sparks.style.top = `${postTop}px`;
    // a name at the bar's end gives way to the post
    for (const el of ends) el.hidden = false;
    ends[0].hidden = tx - hw - 7 < ends[0].offsetLeft + ends[0].offsetWidth;
    ends[1].hidden = tx + hw + 7 > ends[1].offsetLeft;
    // where a stem or a wire meets the bar: on the post's end, for an answer that stands on the verse itself
    const under = (x) => Math.abs(x - tx) <= hw + size.mark / 2 + 1;
    const topAt = (x) => (under(x) ? postTop : g.barTop) - 2;
    const footAt = (x) => (under(x) ? postBot : g.barBot) + 2;
    const brk = postBot + 3;      // the bracket under a crowd's marks

    const ink = size.wire + 2;
    const line = (path, col) => `<path d="${path}" stroke="${INK}" stroke-width="${ink}"/><path d="${path}" stroke="${col}" stroke-width="${size.wire}"/>`;
    const notch = (x, col) => (under(x) ? '' : `<rect x="${x - size.mark / 2 - 1}" y="${g.barTop - 3}" width="${size.mark + 2}" height="${size.bar + 6}" fill="${INK}"/><rect x="${x - size.mark / 2}" y="${g.barTop - 2}" width="${size.mark}" height="${size.bar + 4}" fill="${col}"/>`);
    const colOf = (it) => (it.r.near ? GOLD : MARK);
    let wires = '';
    // ----- under the bar: each rival straight under its mark, or in its crowd -----
    const put = (h) => {
      const { el, nm } = h.it;
      el.style.left = `${h.hl}px`;
      el.style.top = `${h.top}px`;
      if (nm && !h.fan) nm.style.cssText = `left:${h.nl}px;top:${h.nt}px;translate:none${h.cut > 0 ? `;max-width:${h.cut}px` : ''}`;
      if (h.it.tags) h.it.tags.style.cssText = h.tag ? `left:${h.tag.l}px;top:${h.tag.t}px` : 'display:none';
    };
    const crowds = [];
    for (const p of L.placed) {
      if (p.kind === 'one') {
        const h = p.heads[0];
        const it = h.it;
        put(h);
        if (h.bare || h.cut < 0) {
          it.el.classList.add('bare');
          it.el.dataset.crowd = String(crowds.length);
          crowds.push([it]);
        }
        // how far a hat may stand out over its head: up to the bar, or up to the first row for one in the second
        it.el.style.setProperty('--pop', `${p.row === 1 ? h.top - g.barBot - 1 : h.top - g.y1 - g.tr}px`);
        const y0 = footAt(it.x);
        // (the wire ends behind the head: where the frame begins)
        wires += `<g class="w" style="--d:${it.r.d}ms">${line(`M${it.x} ${y0 - 2}V${h.top + Math.round(g.tr * 0.4)}`, colOf(it))}${notch(it.x, colOf(it))}</g>`;
        continue;
      }
      // a crowd: every mark on the bar, a bracket under them, one wire down the middle of the crowd
      const first = Math.min(...p.all.map((it) => it.r.d));
      const xs = p.all.map((it) => it.x);
      const lo = Math.min(...xs);
      const hi = Math.max(...xs);
      for (const h of p.heads) {
        put(h);
        if (h.cut < 0) h.it.el.classList.add('bare');
        h.it.el.dataset.crowd = String(crowds.length);
        if (h.sub) {
          h.it.el.classList.add('sub');
          h.it.el.classList.toggle('fan', !!h.fan);
          if (h.size) h.it.el.style.setProperty('--T', `${h.size}px`);
          h.it.el.classList.toggle('flip', h.side === 'l');
          h.it.el.style.setProperty('--pop', `${Math.round(g.s * (h.fan ? 0.3 : 0.2))}px`);
          h.it.el.style.zIndex = String(10 + h.z);
        } else h.it.el.style.setProperty('--pop', `${h.top - brk - 3}px`);
      }
      for (const it of p.hidden) it.el.classList.add('fold');
      crowds.push(p.all);
      const lastTop = p.heads.length > 1 ? p.heads[p.heads.length - 1].top + Math.round(g.s * 0.4) : g.y1 + Math.round(g.tr * 0.4);
      const tip = p.key ? Math.max(lastTop, p.key.t) : lastTop;
      let marks = '';
      for (const it of p.all) marks += `<g class="w" style="--d:${it.r.d}ms">${line(`M${it.x} ${footAt(it.x) - 2}V${brk}`, colOf(it))}${notch(it.x, colOf(it))}</g>`;
      wires += `<g class="w" style="--d:${first}ms">${line(`M${lo} ${brk}H${hi}M${p.lead.x} ${brk}V${tip}`, p.lead.r.near ? GOLD : MARK)}</g>${marks}`;
      if (p.key) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ln-more';
        b.dataset.f = String(crowds.length - 1);
        b.style.cssText = `left:${p.key.l}px;top:${p.key.t}px;--d:${first}ms`;
        b.textContent = t('ln_more', { n: p.key.n });
        b.title = t('ln_moreAll', { n: p.key.n });
        b.setAttribute('aria-expanded', 'false');
        keys.append(b);
      }
    }
    // A crowd's +N key, or any of its heads, opens the list of the whole crowd, nearest first: heads, names, answers
    // and marks
    root.onclick = (e) => {
      const b = e.target.closest('.ln-more') || e.target.closest('.ln-who[data-crowd]');
      const f = b ? (b.dataset.f ?? b.dataset.crowd) : null;
      const open = !list.hidden && list.dataset.f;
      list.hidden = true;
      for (const k of $$('.ln-more', keys)) k.setAttribute('aria-expanded', 'false');
      if (!b || open === f) return;
      const all = crowds[Number(f)] || [];
      const marks = (it) => ['near', 'win', 'far'].filter((k) => it.r[k]).map((k) => `<i class="ln-tag ${k}">${esc(t('ln_' + k))}</i>`).join('') + (it.same ? `<i class="ln-tag same">${esc(t('ln_same'))}</i>` : '');
      list.innerHTML = all.map((it) => `<li>${faceHTML(it.q.an, it.q.w)}<b>${esc(it.q.name)}</b><span>${esc(it.q.said)}</span>${marks(it)}</li>`).join('');
      list.dataset.f = f;
      list.hidden = false;
      const key = $(`.ln-more[data-f="${f}"]`, keys);
      if (key) key.setAttribute('aria-expanded', 'true');
      // Inside the well (the hall's front row stands over anything that leaves it): in as many columns as its
      // height needs, under what was pressed if it goes in there, else as low as it goes in; never out of the
      // lane's sides.
      const well = root.parentElement;
      const top0 = 4 - root.offsetTop;
      const bot0 = well.clientHeight - root.offsetTop - 4;
      list.style.gridTemplateRows = '';
      list.style.gridAutoFlow = '';
      const row = list.firstElementChild ? list.firstElementChild.offsetHeight + 4 : 30;
      const pad = 12;      // (its padding)
      const rows = Math.max(1, Math.floor((bot0 - top0 - pad) / row));
      if (all.length > rows) { list.style.gridTemplateRows = `repeat(${rows}, auto)`; list.style.gridAutoFlow = 'column'; }
      const lw = list.offsetWidth;
      const lh = list.offsetHeight;
      const kb = b.offsetTop + b.offsetHeight + 3;
      list.style.left = `${clamp(b.offsetLeft, 0, Math.max(0, W - lw))}px`;
      list.style.top = `${Math.round(Math.max(top0, Math.min(kb, bot0 - lh)))}px`;
    };

    // ----- over the bar: my head, on a stem straight down to my mark -----
    // (the caller's line of words goes beside it, on the side with more room)
    let where = { under: true };
    if (mine) {
      const sl = mineLeft(g);
      mine.el.style.left = `${sl}px`;
      mine.el.style.top = `${g.yMe}px`;
      const right = W - (sl + g.tm) >= sl;
      // my marks beside my head, level with its frame, on the side with more room; my words, if they stand there
      // too, come after them
      const tg = myTag();
      if (mine.tags) {
        const tl = right ? g.tm + wordGap(g) : -wordGap(g) - mine.tw;
        mine.tags.style.cssText = `left:${tl}px;top:${Math.round(g.tm * 0.67 - mine.th / 2)}px`;
      }
      if (!below) where = right ? { side: 'r', x: sl + g.tm + wordGap(g) + tg, top: g.yMe, size: g.tm } : { side: 'l', x: W - sl + wordGap(g) + tg, top: g.yMe, size: g.tm };
      const col = mine.r.near ? GOLD : MINE;
      const y1 = topAt(mine.x);
      wires += `<g class="w own" style="--d:${mine.r.d}ms">${line(`M${mine.x} ${g.yMe + g.tm - 2}V${y1 + 2}`, col)}${notch(mine.x, col)}</g>`;
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${got.height}`);
    svg.innerHTML = wires;

    // ----- the gold line from the nearest's mark to the verse: along the bar's top if it is mine, else its foot -----
    const gold = pl.order.slice().reverse().find((q) => pl.of.get(q.id).near);
    const last = gold ? items.find((it) => it.q.id === gold.id) : null;
    if (last && Math.abs(last.x - tx) > hw + 1) {
      const a = Math.min(last.x, tx);
      const b = Math.max(last.x, tx);
      link.style.cssText = `left:${a}px;top:${last === mine ? g.barTop - 5 : g.barBot + 2}px;width:${b - a}px;transform-origin:${last.x < tx ? '0' : '100%'} 50%;--ld:${last.r.d + DROP}ms`;
      link.hidden = false;
    } else link.hidden = true;
    return where;
  }

  return { html, lay, timing, places };
}
