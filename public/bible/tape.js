// Bible Guessr · the brawl's round summary ("the lane"): once a round is settled, where the verse is and where
// everyone guessed. brawl.js hands it the round (the verse, and who said what) and it draws itself into the deck's
// well; the look is in brawl.css ("the lane").
//
// A player must be able to read three things off it in a second: where the verse is, where their own guess fell and
// how far off that was, and where the others guessed. So:
//   - The line is one plain bar, the whole Bible in order and to one scale: Genesis at its left end, Revelation at
//     its right (both named beside it), and a verse takes the same room wherever it is. There is nothing else on it.
//   - The verse is a gold post through the bar, its name on a plate at the post's head.
//   - My own guess is over the bar: my fighter stands there alone, and beside it how far off I was. A white rule
//     over the bar runs from my spot to the post.
//   - Everyone else's guess is under the bar: each rival who answered stands there with its name, wired up to the
//     very spot it guessed.
//   - Whoever was nearest wears a crown and a gold name.
// (Until 2026-12-12 the line was four coloured steps round the verse, each to its own scale; the user asked for one
// plain bar, with their own guess over it and the others' under it.)
const $ = (sel, el) => el.querySelector(sel);
const $$ = (sel, el) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const given = (x) => x !== null && x !== undefined;

const INK = '#13202F';
const MARK = '#FDF5D9';       // a guess's mark on the bar, my rule, my wire
const WIRE = '#B9C3BF';       // a rival's wire
const GOLD = '#F0C04A';       // the nearest rival's wire
const ORDER = { exact: 0, heavy: 1, hit: 2, graze: 3, miss: 4, none: 5 };
// The lane comes in four sizes, the biggest that fits the well is used. f: the fighters' scale (and fMax: how far
// they may grow into whatever height is left over); nm, big: the two sizes of type; bar: how thick the bar is; lz:
// the room for the wires between the bar and the rivals; sp: how far the post stands out under the bar; post, mark,
// wire: how thick those are; pad: the room over my fighter for a crown; minW: the narrowest lane this size is used on.
const SIZES = [
  { key: 'xl', f: 3, fMax: 3.8, nm: 18, big: 24, bar: 20, lz: 28, sp: 9, post: 8, mark: 4, wire: 3, pad: 11, minW: 1080 },
  { key: 'l', f: 2.3, fMax: 3.1, nm: 18, big: 24, bar: 16, lz: 24, sp: 8, post: 8, mark: 4, wire: 3, pad: 11, minW: 860 },
  { key: 'm', f: 1.6, fMax: 2.3, nm: 12, big: 18, bar: 12, lz: 16, sp: 6, post: 6, mark: 2, wire: 2, pad: 8, minW: 560 },
  { key: 's', f: 1.1, fMax: 1.6, nm: 12, big: 18, bar: 8, lz: 13, sp: 5, post: 4, mark: 2, wire: 2, pad: 6, minW: 0 },
];
// the crown the nearest wears: nine pixels by six
const CROWN = '<svg class="tape-crown" viewBox="0 0 9 6" shape-rendering="crispEdges" aria-hidden="true"><path fill="#F0C04A" d="M0 0h1v2h1v1h1V2h1V0h1v2h1v1h1V2h1V0h1v5H0z"/><path fill="#F6DF9A" d="M0 0h1v1H0zM4 0h1v1H4zM8 0h1v1H8z"/><path fill="#B5872B" d="M0 5h9v1H0z"/></svg>';
const P = 2;        // the ink rim round the bar
const GAP = 5;      // between my row and my rule

// books: the Bible's books in order, each with ch (how many verses each of its chapters has); bookName(b),
// t(key, vars): words; fighterHTML(an, cls): a fighter's picture.
export function createTape({ books, bookName, t, fighterHTML }) {
  const sizeOf = books.map((bk) => bk.ch.reduce((a, n) => a + n, 0));
  const starts = [];
  let total = 0;
  for (const n of sizeOf) { starts.push(total); total += n; }
  const oneChapter = (b) => books[b].ch.length === 1;
  const chapterOf = (a) => (given(a.c) ? a.c : oneChapter(a.b) ? 1 : null);
  // How far through the Bible an answer is, in verses (halves: the middle of a verse). An answer that names a whole
  // book and no more stands in the middle of that book; a chapter and no verse, in the middle of the chapter.
  function spot(a) {
    const c = chapterOf(a);
    if (c === null) return starts[a.b] + sizeOf[a.b] / 2;
    let before = starts[a.b];
    for (let k = 1; k < c; k++) before += books[a.b].ch[k - 1];
    return before + (given(a.v) ? a.v - 0.5 : books[a.b].ch[c - 1] / 2);
  }
  // how far off an answer is, in the largest thing it differs by: books, else chapters, else verses
  function awayText(a, ref) {
    const say = (k, one, many) => (k === 1 ? t(one) : t(many, { n: k }));
    if (a.tier === 'exact') return t('t_exact');      // the very verse (or the right book, with the Iron Fist)
    if (a.b !== ref.b) return say(Math.abs(a.b - ref.b), 'awayBook', 'awayBooks');
    const c = chapterOf(a);
    if (c === null) return t('sameBook');
    if (c !== ref.c) return say(Math.abs(c - ref.c), 'awayChap', 'awayChaps');
    if (!given(a.v)) return t('sameChap');
    if (a.v === ref.v) return t('t_exact');
    return say(Math.abs(a.v - ref.v), 'awayVerse', 'awayVerses');
  }
  // Who was nearest: the best verdict, and among those the smallest miss. Nobody, when fewer than two answered.
  function nearest(d) {
    const best = new Set();
    if (d.who.length < 2) return best;
    const key = (q) => {
      const ref = d.ref;
      if (q.tier === 'exact') return [0, 0];
      let far = Infinity;
      if (q.b !== ref.b) far = Math.abs(q.b - ref.b);
      else {
        const c = chapterOf(q);
        if (c !== null && c !== ref.c) far = Math.abs(c - ref.c);
        else if (c !== null && given(q.v)) far = Math.abs(q.v - ref.v);
      }
      return [ORDER[q.tier] ?? 5, far];
    };
    const keys = d.who.map(key);
    const top = keys.reduce((a, k) => (k[0] < a[0] || (k[0] === a[0] && k[1] < a[1]) ? k : a));
    d.who.forEach((q, i) => { if (keys[i][0] === top[0] && keys[i][1] === top[1]) best.add(q.id); });
    return best;
  }

  // d: { ref: { b, c, v }, truth: the words before the verse's name, who: [{ id, name, an, b, c, v (c and v may be
  // null), tier ('exact' for full marks), me, out (a ghost), said (the answer in words) }] }
  function html(d) {
    const best = nearest(d);
    const who = d.who.map((q, k) => {
      const cls = ['tape-who', q.me ? 'me' : '', q.out ? 'out' : '', best.has(q.id) ? 'best' : ''].filter(Boolean).join(' ');
      return `<span class="${cls}" style="--k:${k}" title="${esc(`${q.name}: ${q.said}`)}">${best.has(q.id) ? CROWN : ''}${fighterHTML(q.an, 'mini')}${q.me ? '' : `<em class="tape-nm">${esc(q.name)}</em>`}</span>`;
    }).join('');
    const mine = d.who.find((q) => q.me);
    const name = `${bookName(d.ref.b)} ${d.ref.c}:${d.ref.v}`;
    const label = `${d.truth} ${name}. ${d.who.map((q) => `${q.name}: ${q.said}`).join('; ')}`;
    return `
      <div class="tape" id="tape" role="img" aria-label="${esc(label)}">
        <i class="tape-bar"></i>
        <i class="tape-post"></i>
        <svg class="tape-wires" shape-rendering="crispEdges" aria-hidden="true"></svg>
        ${who}
        ${mine ? `<b class="tape-away${mine.tier === 'exact' ? ' exact' : ''}"><i>${esc(t('me'))}</i><i>${esc(awayText(mine, d.ref))}</i></b>` : ''}
        <b class="tape-flag"><i>${esc(name)}</i></b>
        <span class="tape-end l">${esc(t('tapeFirst'))}</span><span class="tape-end r">${esc(t('tapeLast'))}</span>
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

  // Everything on the lane, in pixels. room.h: how high the lane may be (the biggest size that fits is used).
  function lay(root, d, room = {}) {
    if (!root || !d) return;
    const W = root.clientWidth;
    if (W < 200) return;
    const heads = $$('.tape-who', root);
    const flag = $('.tape-flag', root);
    const chip = $('.tape-away', root);
    const post = $('.tape-post', root);
    const bar = $('.tape-bar', root);
    const svg = $('.tape-wires', root);
    const ends = $$('.tape-end', root);
    const mineAt = d.who.findIndex((q) => q.me);
    const mineEl = mineAt < 0 ? null : heads[mineAt];
    const rivalEls = heads.filter((el) => el !== mineEl);

    // ----- which size -----
    let size = SIZES[SIZES.length - 1];
    let rowH = 0;
    let meH = 0;
    let need = 0;
    const fit = (sz, f) => {
      root.dataset.size = sz.key;
      root.style.setProperty('--head-f', `${f}px`);
      root.style.setProperty('--nm', `${sz.nm}px`);
      root.style.setProperty('--big', `${sz.big}px`);
      rowH = rivalEls.reduce((a, el) => Math.max(a, el.offsetHeight), 0);
      meH = Math.max(mineEl ? mineEl.offsetHeight : 0, flag.offsetHeight, chip ? chip.offsetHeight : 0);
      need = sz.pad + meH + GAP + sz.wire + 3 + P + sz.bar + P + (rowH ? sz.lz + rowH : sz.sp + 2);
    };
    for (const sz of SIZES) {
      if (W < sz.minW) continue;
      size = sz;
      fit(sz, sz.f);
      if (!room.h || need <= room.h) break;
    }
    // what height is left over goes to the fighters: they grow until the lane fills it
    if (room.h && need < room.h) {
      const r2 = (x) => Math.round(x * 100) / 100;
      let f = r2(Math.min(size.fMax, size.f + Math.floor(((room.h - need) / 47) * 20) / 20));      // 47: two rows of fighters, a pixel of scale each
      for (; f > size.f; f = r2(f - 0.05)) { fit(size, f); if (need <= room.h) break; }
      if (f <= size.f) fit(size, size.f);
    }
    const hw = size.post / 2;

    // ----- left to right: the bar between the names of its two ends, everyone's spot on it -----
    const lw = ends[0] ? ends[0].offsetWidth : 0;
    const rw = ends[1] ? ends[1].offsetWidth : 0;
    const bx = lw + 8;                                              // the bar's left end
    const bw = Math.max(60, W - lw - rw - 16);                      // and how long it is
    const xOf = (v) => bx + (v / total) * bw;
    const at = spot(d.ref);
    const tx = Math.round(clamp(xOf(at), bx + hw, bx + bw - hw));   // the middle of the post
    const items = d.who.map((q, i) => {
      const el = heads[i];
      const exact = q.tier === 'exact';
      const v = spot(q);
      const side = v < at ? 0 : 1;                                  // which side of the post it guessed on
      // a guess that was not the verse never stands on the post itself, however near it was: its mark shows beside it
      let x = Math.round(xOf(v));
      x = exact ? tx : clamp(side ? Math.max(x, tx + hw + size.mark) : Math.min(x, tx - hw - size.mark), bx + 1, bx + bw - 1);
      return { q, el, exact, side, x, w: el.offsetWidth, h: el.offsetHeight };
    });
    const mine = mineAt < 0 ? null : items[mineAt];
    const rivals = items.filter((it) => it !== mine).sort((a, b) => a.x - b.x);
    // everyone looks towards the post
    for (const it of items) it.el.classList.toggle('flip', it.exact ? it === mine && tx > W - tx : it.side === 1);
    rivals.forEach((it) => { it.want = it.x - it.w / 2; });
    spread(rivals, W, 2).forEach((left, i) => { rivals[i].left = left; rivals[i].hx = left + Math.round(rivals[i].w / 2); });

    // ----- top to bottom: my row, my rule, the bar, the wires, the rivals -----
    const yMe = size.pad;                                           // the top of my row
    const feet = yMe + meH;                                         // and its foot
    const yRule = feet + GAP;                                       // the white rule from my spot to the post
    const barTop = yRule + size.wire + 3 + P;
    const barBot = barTop + size.bar;
    const yRow = barBot + P + size.lz;                              // the rivals' heads
    const height = rowH ? yRow + rowH : barBot + P + size.sp + 2;
    root.style.height = `${height}px`;
    bar.style.cssText = `left:${bx}px;top:${barTop}px;width:${bw}px;height:${size.bar}px`;
    ends.forEach((el) => { el.style.top = `${barTop + Math.round((size.bar - el.offsetHeight) / 2)}px`; });

    // ----- under the bar: the rivals, their wires, their marks on the bar -----
    const ink = size.wire + 2;
    let wires = '';
    const notch = (x, y0, y1, w, fill = MARK) => `<rect x="${x - w / 2 - 1}" y="${y0 - 1}" width="${w + 2}" height="${y1 - y0 + 2}" fill="${INK}"/><rect x="${x - w / 2}" y="${y0}" width="${w}" height="${y1 - y0}" fill="${fill}"/>`;
    const yKnee = barBot + P + 5;      // where a wire leaves the bar's foot and turns towards its fighter
    rivals.forEach((it, k) => {
      it.el.style.left = `${it.left}px`;
      it.el.style.top = `${yRow}px`;
      it.el.style.setProperty('--k', k);
      const col = it.el.classList.contains('best') ? GOLD : WIRE;
      const y0 = it.exact ? barBot + size.sp : barBot;
      const path = `M${it.x} ${y0}V${Math.max(y0, yKnee)}L${it.hx} ${yRow - 3}V${yRow + 2}`;
      const mark = it.exact ? '' : notch(it.x, barTop, barBot + 3, size.mark, col === GOLD ? GOLD : MARK);
      wires += `<g class="w" style="--k:${k}"><path d="${path}" stroke="${INK}" stroke-width="${ink}"/><path d="${path}" stroke="${col}" stroke-width="${size.wire}"/>${mark}</g>`;
    });

    // ----- over the bar: the plate on the post's head, my fighter, how far off I was -----
    const fw = flag.offsetWidth;
    const fh = flag.offsetHeight;
    // I stand on the side of the post I guessed on (spot on: the roomier side); the plate hangs on the other
    const side = !mine ? -1 : mine.exact ? (W - tx >= tx ? 1 : 0) : mine.side;
    const fl = side < 0 ? clamp(Math.round(tx - fw / 2), 0, Math.max(0, W - fw)) : side === 0 ? clamp(tx - hw, 0, Math.max(0, W - fw)) : clamp(tx + hw - fw, 0, Math.max(0, W - fw));
    const fTop = yMe + Math.round((meH - fh) / 2);
    flag.style.left = `${fl}px`;
    flag.style.top = `${fTop}px`;
    const pTop = fTop + fh - 2;
    post.style.cssText = `left:${tx - hw}px;top:${pTop}px;width:${size.post}px;height:${barBot + size.sp - pTop}px`;
    if (mine) {
      const w = mine.w;
      const gap = size.key === 's' ? 4 : 8;
      // what is left of the row on each side of the post and its plate
      const free = [[0, Math.min(tx - hw - 3, fl - 4)], [Math.max(tx + hw + 3, fl + fw + 4), W]];
      // my fighter: over my spot if it can be, and on my side of the post unless there is no room for it there
      const home = free[side][1] - free[side][0] >= w ? side : 1 - side;
      const [lo, hi] = free[home];
      let sl = 0;
      let cl = 0;
      let cw = 0;
      // How far off I was. Between me and the post where there is room (it reads as the rule's own label), else
      // on my other side, else my fighter makes room for it, else beyond the plate. False: it fits nowhere.
      const seat = () => {
        cw = chip.offsetWidth;
        sl = clamp(mine.x - Math.round(w / 2), lo, Math.max(lo, hi - w));
        const inner = home === 0 ? hi - (sl + w) : sl - lo;          // the room between me and the post
        const outer = home === 0 ? sl - lo : hi - (sl + w);
        if (inner >= cw + 2 * gap) cl = home === 0 ? sl + w + Math.round((inner - cw) / 2) : lo + Math.round((inner - cw) / 2);
        else if (outer >= cw + gap) cl = home === 0 ? sl - gap - cw : sl + w + gap;
        else if (hi - lo >= w + gap + cw) {
          // it goes at one end of the room and my fighter moves over: whichever end moves me less
          const want = sl;
          const atLo = lo + cw + gap;              // my place with it at the near end of the row
          const atHi = hi - cw - gap - w;          // and with it at the far end
          if (Math.abs(atLo - want) <= Math.abs(atHi - want)) { sl = atLo; cl = lo; } else { sl = atHi; cl = hi - cw; }
        } else {
          const [olo, ohi] = free[1 - home];
          if (ohi - olo < cw) { cl = clamp(home === 0 ? sl - gap - cw : sl + w + gap, 0, Math.max(0, W - cw)); return false; }
          cl = home === 0 ? olo : ohi - cw;
        }
        return true;
      };
      chip.classList.remove('tight');
      if (!seat()) { chip.classList.add('tight'); seat(); }      // no room: it is written without "me"
      const cx = sl + Math.round(w / 2);
      mine.el.style.left = `${sl}px`;
      mine.el.style.top = `${feet - mine.h}px`;
      chip.style.left = `${cl}px`;
      chip.style.top = `${yMe + Math.round((meH - chip.offsetHeight) / 2)}px`;
      // my mark runs through the bar and out of its top, the rule joins it to the post, a wire leads up to me
      let own = '';
      if (!mine.exact) {
        const a = Math.min(mine.x, tx);
        const b = Math.max(mine.x, tx);
        own += `<rect x="${a - 1}" y="${yRule - 1}" width="${b - a + 2}" height="${size.wire + 2}" fill="${INK}"/><rect x="${a}" y="${yRule}" width="${b - a}" height="${size.wire}" fill="${MARK}"/>`;
        own += notch(mine.x, yRule, barBot, size.mark + 2);
        const lead = `M${mine.x} ${yRule + 1}L${cx} ${feet - 2}`;
        own += `<path d="${lead}" stroke="${INK}" stroke-width="${ink}"/><path d="${lead}" stroke="${MARK}" stroke-width="${size.wire}"/>`;
      }
      wires += `<g class="w own">${own}</g>`;
    }
    svg.setAttribute('viewBox', `0 0 ${W} ${height}`);
    svg.innerHTML = wires;
  }

  return { html, lay, awayText };
}
