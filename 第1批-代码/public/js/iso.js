// A tiny isometric pixel-art renderer: boxes in, pixels out.
//
// It draws at one canvas pixel per "art pixel"; the page scales the canvas up by a whole number with
// `image-rendering: pixelated`, so every edge stays a hard staircase however big it is shown.
//
// The view is the classic 2:1 one. A point (x, y, z) lands at
//     screen x = 2 * (x - y)      screen y = (x + y) - z
// so one step along x goes two pixels right and one down, one step along y goes two left and one down, and
// one step up is one pixel up. Sizes are given in those steps: a box with w = d = 8 and h = 8 looks like a cube.
//
//   const iso = createIso(canvas);
//   iso.begin(width, height, originX, originY);     // clears; (originX, originY) is where (0, 0, 0) lands
//   iso.box({ x, y, z, w, d, h, c: tones('#FFB52E'), id: 3, left: decal, right: decal, top: decal });
//   iso.end();                                      // outlines, then onto the canvas
//
// Boxes may be given in any order and may overlap: each pixel keeps whatever is nearest the viewer.
// `id` groups boxes into one object: an outline is drawn round each object, not between its own boxes.
// A decal is a small bitmap printed on a face: { rows: ['.##.', '#..#', ...], x, y, c } (x, y in face pixels
// from the face's top-left as you look at it; `c` its colour as an int from rgb()).

// "#RRGGBB" -> the 32-bit value a canvas pixel holds
export function rgb(hex) {
  const n = parseInt(hex.replace('#', ''), 16);
  return (255 << 24) | ((n & 255) << 16) | (n & 0xff00) | (n >> 16 & 255);
}
const mix = (hex, toward, t) => {
  const a = parseInt(hex.replace('#', ''), 16);
  const b = parseInt(toward.replace('#', ''), 16);
  const ch = (s) => Math.round((a >> s & 255) + ((b >> s & 255) - (a >> s & 255)) * t);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
};
// The four colours a box needs, worked out from one: a lit top, the face colour, a face in shade, and a line.
export function tones(hex, { line = null, top = 0.28, shade = 0.22 } = {}) {
  return {
    top: rgb(mix(hex, '#FFFFFF', top)),
    left: rgb(hex),
    right: rgb(mix(hex, '#17172B', shade)),
    line: rgb(line || mix(hex, '#17172B', 0.36)),   // a soft edge in the object's own colour: no black outline
    hi: rgb(mix(hex, '#FFFFFF', 0.6)),
  };
}

export function createIso(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, ox = 0, oy = 0;
  let img = null, col = null, dep = null, obj = null, face = null;
  let lines = [0];      // object id -> outline colour
  let his = [0];        // object id -> highlight colour
  let auto = 0;

  function begin(width, height, originX, originY) {
    width = Math.max(1, Math.round(width));
    height = Math.max(1, Math.round(height));
    if (width !== W || height !== H) {
      W = width; H = height;
      canvas.width = W; canvas.height = H;
      img = ctx.createImageData(W, H);
      col = new Uint32Array(img.data.buffer);
      dep = new Float32Array(W * H);
      obj = new Uint16Array(W * H);
      face = new Uint8Array(W * H);
    }
    col.fill(0); dep.fill(-1e9); obj.fill(0); face.fill(0);
    ox = Math.round(originX); oy = Math.round(originY);
    lines = [0]; his = [0]; auto = 60000;
  }

  const ink = (decal, u, v) => {
    if (!decal) return false;
    const row = decal.rows[v - (decal.y || 0)];
    return !!row && row.charCodeAt(u - (decal.x || 0)) === 35;   // '#'
  };

  // One box. Sides: 1 = top, 2 = left (the face towards the lower left), 3 = right.
  function box(b) {
    const x0 = b.x, y0 = b.y, z0 = b.z || 0;
    const x1 = x0 + b.w, y1 = y0 + b.d, z1 = z0 + (b.h || 0);
    const id = b.id || (auto = auto > 65000 ? 60000 : auto + 1);
    const c = b.c;
    lines[id] = b.noLine ? 0 : c.line;
    his[id] = b.noLine ? 0 : c.hi;
    const pxMin = Math.max(0, Math.floor(2 * (x0 - y1) + ox));
    const pxMax = Math.min(W, Math.ceil(2 * (x1 - y0) + ox));
    const pyMin = Math.max(0, Math.floor(x0 + y0 - z1 + oy));
    const pyMax = Math.min(H, Math.ceil(x1 + y1 - z0 + oy));
    const sieve = !!b.sieve;     // a see-through thing (a shadow): only every other pixel is drawn
    for (let py = pyMin; py < pyMax; py++) {
      const Y = py + 0.5 - oy;
      for (let px = pxMin; px < pxMax; px++) {
        if (sieve && ((px + py) & 1)) continue;
        const hx = (px + 0.5 - ox) / 2;
        let side = 0, depth = 0, u = 0, v = 0, paint = 0;
        const s = Y + z1;
        const xt = (hx + s) / 2, yt = (s - hx) / 2;
        if (xt >= x0 && xt < x1 && yt >= y0 && yt < y1) {
          side = 1; depth = xt + yt + z1; paint = c.top;
          if (b.top) { u = Math.floor((xt - x0) * (b.top.k || 1)); v = Math.floor((yt - y0) * (b.top.k || 1)); if (ink(b.top, u, v)) paint = b.top.c; }
        } else if (z1 > z0) {
          const xl = hx + y1, zl = xl + y1 - Y;
          if (xl >= x0 && xl < x1 && zl > z0 && zl <= z1) {
            side = 2; depth = xl + y1 + zl; paint = c.left;
            if (b.left) { u = Math.floor((xl - x0) * 2); v = Math.floor(z1 - zl); if (ink(b.left, u, v)) paint = b.left.c; }
          } else {
            const yr = x1 - hx, zr = x1 + yr - Y;
            if (yr >= y0 && yr < y1 && zr > z0 && zr <= z1) {
              side = 3; depth = x1 + yr + zr; paint = c.right;
              if (b.right) { u = Math.floor((y1 - yr) * 2); v = Math.floor(z1 - zr); if (ink(b.right, u, v)) paint = b.right.c; }
            }
          }
        }
        if (!side) continue;
        const i = py * W + px;
        if (depth + (b.bias || 0) <= dep[i]) continue;
        dep[i] = depth + (b.bias || 0);
        col[i] = paint;
        obj[i] = id;
        face[i] = side;
      }
    }
  }

  // Outlines: a pixel on the rim of an object (next to nothing, or next to something further away) takes the
  // object's line colour. The front edges of a top face get a lighter line, which is what makes a block read
  // as a block.
  function end() {
    const out = new Uint32Array(col);
    for (let py = 0; py < H; py++) {
      for (let px = 0; px < W; px++) {
        const i = py * W + px;
        const id = obj[i];
        if (!id || !lines[id]) continue;
        const d = dep[i];
        let rim = false;
        // left, right, up, down
        const n0 = px > 0 ? i - 1 : -1, n1 = px < W - 1 ? i + 1 : -1, n2 = py > 0 ? i - W : -1, n3 = py < H - 1 ? i + W : -1;
        for (const n of [n0, n1, n2, n3]) {
          if (n < 0) { rim = true; break; }
          if (obj[n] !== id && (obj[n] === 0 || dep[n] < d - 0.75)) { rim = true; break; }
        }
        if (rim) { out[i] = lines[id]; continue; }
        if (face[i] === 1 && n3 >= 0 && obj[n3] === id && face[n3] !== 1) out[i] = his[id];
      }
    }
    img.data.set(new Uint8ClampedArray(out.buffer));
    ctx.putImageData(img, 0, 0);
  }

  return {
    begin, box, end,
    get width() { return W; },
    get height() { return H; },
    // where a point lands on the canvas, in art pixels
    at: (x, y, z = 0) => [2 * (x - y) + ox, x + y - z + oy],
  };
}

// ---------- pixel digits and letters for printing on faces ----------
// 5 wide, 7 tall. Enough for the numbers on blocks and a "?".
const GLYPHS = {
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '..#..', '..#..', '..#..'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '?': ['.###.', '#...#', '....#', '...#.', '..#..', '.....', '..#..'],
  '+': ['.....', '..#..', '..#..', '#####', '..#..', '..#..', '.....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
};
// A decal of `text` (digits, ?, +, -), `scale` times the 5x7 size and twice as heavy when `bold`.
export function textDecal(text, c, { scale = 1, x = 0, y = 0, bold = false } = {}) {
  const chars = String(text).split('').filter((ch) => GLYPHS[ch]);
  const rows = [];
  for (let r = 0; r < 7; r++) {
    let line = '';
    chars.forEach((ch, k) => {
      let g = GLYPHS[ch][r];
      if (bold) { let h = ''; for (let i = 0; i < 5; i++) h += g[i] === '#' || (i > 0 && g[i - 1] === '#') ? '#' : '.'; g = h + (g[4] === '#' ? '#' : '.'); }
      line += (k ? '.' : '') + g;
    });
    let wide = '';
    for (const ch of line) wide += ch.repeat(scale);
    for (let s = 0; s < scale; s++) rows.push(wide);
  }
  return { rows, x, y, c, w: rows[0] ? rows[0].length : 0, h: rows.length };
}
