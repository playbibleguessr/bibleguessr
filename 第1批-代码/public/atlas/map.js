// The map: Atlas's stage. A modern street map of the whole world (today's countries, cities and roads, like the
// map on a phone), and on top of it everything the game draws, which is pixel art: the pin the player drops and
// nudges into place (with a loupe to see under it), the flag on the answer, the other players' pins with their
// faces, and a line of square dashes from each pin to the flag. It only draws and reports where the pin is; it
// knows nothing about verses, scores or rooms.
//
// The map itself is drawn by MapLibre GL JS (loaded by index.html as window.maplibregl) from OpenFreeMap's vector
// tiles, which are OpenStreetMap data: no key, no account. It is not pixelated: it stays a clean map with names
// you can read, in the page's language where the data has them (English or Chinese), otherwise as they are
// written locally. At night the same map is shown dark (map.css does that; nothing is loaded again).
// Pins, the flag and the spots are MapLibre markers made of this file's own elements (drawn in art.js, placed in
// map.css); the dashed lines are drawn on a canvas laid over the map, in screen pixels.
//
//   createMap({ view, lang, texts, hooks, onPin })
//     view     the element the map fills
//     lang     () => 'en' | 'zh', for the names on the map
//     texts    () => ({ you, failed, zoomIn, zoomOut, credits }): the word on the player's own pin; what to say if
//              the map cannot load; what the keys are called
//     hooks    drop(): a pin has landed.  lift(): the player picked the pin up.  reach(): the view has reached the answer.
//     onPin    called with { lat, lon } whenever the player's pin is placed or moved (null when it is taken away)
//   It returns:
//     setPinning(on)                    whether a tap drops the pin and the pin can be dragged
//     getPin() / setPin(p | null)       the player's pin, as { lat, lon }
//     setPadding({ top, right, bottom, left })   how much of the view is covered by panels, so nothing important hides under them
//     reset({ animate })                take everything off the map and go back to the opening view (the Bible lands)
//     reveal({ truth, mine, others, tag, instant })   show the answer; resolves when the view has moved to it
//         truth   { lat, lon, name }
//         mine    { lat, lon } or null (no guess);  others  [{ name, color, lo, face, lat, lon }]
//         tag     what to write on the line between the player's pin and the flag (the distance)
//         instant  skip the motion
//     recap(rounds, { onPick })         the end of a game: every place asked is a numbered spot, joined to where the player's pin was
//         rounds  [{ truth: { lat, lon, name }, mine: { lat, lon } | null, tag }];  onPick(k)  a spot was clicked
//     focus(k | null)                   bring one of those rounds forward and move the view to it; null: all of them again
//     relabel()                         the language changed
//     zoom(by)                          one step in (1) or out (-1)
//   Also exported: distanceKm(a, b) between two { lat, lon }.
import { cssHex } from '/js/arcade.js';
import { pinArt, facePinArt, flagArt, shadowArt, boatArt, pix } from '/atlas/art.js';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
// the view a round starts from: the Bible lands with Israel in the middle (a narrower box on a tall screen)
const HOME_WIDE = [[16, 26], [54, 40.5]];
const HOME_TALL = [[22, 22], [48, 42]];
const MAX_ZOOM = 17;
const FLY_MS = 800;         // the view moving to take in the answer and the pins
const INK = '#17172B';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rad = (d) => (d * Math.PI) / 180;

export function distanceKm(a, b) {
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Which name a label shows. The tiles carry a place's name in many languages: the page's own comes first, then
// English or any name in Latin letters, then the name as it is written locally.
const NAME = {
  en: ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']],
  zh: ['coalesce', ['get', 'name:zh-Hans'], ['get', 'name:zh'], ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']],
};
// the layers that write a name (not the road numbers on their shields)
const writesName = (layer) => layer.type === 'symbol' && !!layer.layout && layer.layout['text-field'] !== undefined && JSON.stringify(layer.layout['text-field']).includes('name');

export function createMap({ view, lang = () => 'en', texts = () => ({ you: 'You', failed: 'The map did not load.' }), hooks = {}, onPin = null }) {
  const ML = window.maplibregl;
  view.classList.add('map');
  view.innerHTML = `
    <div class="map-gl"></div>
    <canvas class="map-lines" aria-hidden="true"></canvas>
    <p class="map-tag" hidden></p>
    <div class="map-loupe" hidden><div class="map-loupe-gl"></div><i></i></div>
    <div class="map-scale" aria-hidden="true"><i></i><span></span></div>
    <div class="map-zoom"><button type="button" class="map-key" data-zoom="1" data-blip>${pix('plus', 24)}</button><button type="button" class="map-key" data-zoom="-1" data-blip>${pix('minus', 24)}</button></div>
    <div class="map-note" role="status" hidden>${pix('info', 24)}<p></p></div>`;
  const $ = (sel) => view.querySelector(sel);
  const lines = $('.map-lines');
  const tagEl = $('.map-tag');
  const loupe = $('.map-loupe');
  const scale = $('.map-scale');
  const note = $('.map-note');
  const langNow = () => (lang() === 'zh' ? 'zh' : 'en');
  const fail = () => { note.lastElementChild.textContent = texts().failed || 'The map did not load.'; note.hidden = false; };
  const nameKeys = () => {
    const tx = texts();
    for (const b of view.querySelectorAll('.map-zoom button')) b.setAttribute('aria-label', (b.dataset.zoom === '1' ? tx.zoomIn : tx.zoomOut) || (b.dataset.zoom === '1' ? 'Zoom in' : 'Zoom out'));
    const key = view.querySelector('.maplibregl-ctrl-attrib-button');
    if (key) { key.setAttribute('aria-label', tx.credits || 'Map credits'); key.removeAttribute('title'); }
  };

  // Without the map library (the page could not fetch it) there is nothing to draw on: say so, and answer every
  // call harmlessly, so the rest of the page still works.
  if (!ML) {
    fail();
    $('.map-zoom').hidden = true;
    scale.hidden = true;
    const nothing = () => {};
    return { setPinning: nothing, getPin: () => null, setPin: nothing, setPadding: nothing, reset: nothing, reveal: async () => {}, recap: nothing, focus: nothing, zoom: nothing, relabel: () => { note.lastElementChild.textContent = texts().failed || ''; } };
  }

  let vw = view.clientWidth || 1;
  let vh = view.clientHeight || 1;
  let unit = 4;               // one pixel of the interface (--px in arcade.css): 4, or 3 on a phone
  let pad = { top: 0, right: 0, bottom: 0, left: 0 };
  const gl = new ML.Map({
    container: $('.map-gl'),
    bounds: HOME_WIDE,
    maxZoom: MAX_ZOOM,
    renderWorldCopies: false,       // one world: a pin is never on a second copy of it
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    doubleClickZoom: false,         // two quick taps move the pin twice; they do not also zoom
    attributionControl: { compact: true },
    locale: {},
  });
  gl.touchZoomRotate.disableRotation();
  gl.keyboard.disable();
  // The map's credit (who made the map and its data) is a small "i" key that opens when pressed. The map library
  // opens it by itself at times (when it first has something to say, when the map changes size); it is shut again
  // unless the player was the one who opened it.
  const credit = view.querySelector('.maplibregl-ctrl-attrib');
  let creditWanted = false;
  const tidyCredit = () => { if (credit && !creditWanted) { credit.removeAttribute('open'); credit.classList.remove('maplibregl-compact-show'); } };
  if (credit) {
    const key = credit.querySelector('.maplibregl-ctrl-attrib-button');
    if (key) {
      key.innerHTML = pix('info', 24);
      key.classList.add('map-key');
      key.setAttribute('data-blip', '');
      key.addEventListener('click', () => setTimeout(() => { creditWanted = credit.hasAttribute('open'); }, 0));
    }
    for (const ev of ['resize', 'sourcedata', 'styledata']) gl.on(ev, tidyCredit);
    gl.on('dragstart', () => { creditWanted = false; tidyCredit(); });
    tidyCredit();
  }
  nameKeys();
  // the style comes with names in each place's own script; they are switched to the page's language as it loads
  let styled = false;
  gl.setStyle(STYLE_URL, {
    transformStyle: (previous, next) => ({ ...next, layers: next.layers.map((l) => (writesName(l) ? { ...l, layout: { ...l.layout, 'text-field': NAME[langNow()] } } : l)) }),
  });
  gl.once('styledata', () => { styled = true; note.hidden = true; });
  gl.on('error', (e) => { if (!styled) { console.warn('Atlas map:', e && e.error ? e.error.message : e); fail(); } });

  // ---------- what is on the map ----------
  let mine = null;            // { el, marker }: the player's pin
  let others = [];            // [{ ll, color, el, marker }]
  let flag = null;            // { ll, el, marker }: the answer
  let joined = false;         // whether the dashed lines to the answer are drawn
  let tagText = '';           // what is written on the player's own line
  let trail = [];             // the end of a game: [{ T, G, spot, dot, tag }], one for each round (see recap)
  let chosen = -1;            // which of them is brought forward, or -1 for none
  let pinning = false;
  let roamed = false;         // whether the player has moved the map since it last showed the opening view
  let playing = false;        // the view is moving to the answer: the map takes no hands until it has arrived
  let showing = 0;            // goes up with every reveal and every reset, so an older one stops where it is

  const LL = (p) => [clamp(p.lon, -180, 180), clamp(p.lat, -85, 85)];
  const asPin = (ll) => ({ lat: ll.lat, lon: ll.lng });
  const at = (m) => { const p = m.getLngLat(); return [p.lng, p.lat]; };
  // A marker is put on the map; the plate over it (a name) is then centred on it to the whole pixel, so that its
  // letters stay sharp.
  const centre = (plate) => {
    if (!plate) return;
    plate.style.width = '';
    plate.style.marginLeft = '';
    const w = Math.ceil(plate.offsetWidth / 2) * 2;
    if (!w) return;
    plate.style.width = `${w}px`;
    plate.style.marginLeft = `${-w / 2}px`;
  };
  const marker = (el, ll) => {
    const m = new ML.Marker({ element: el, anchor: 'center' }).setLngLat(ll).addTo(gl);
    centre(el.querySelector('.pin-name, .flag-name, .spot > span'));
    return m;
  };

  // ---------- the dashed lines ----------
  // Square dashes on the interface's own pixel grid, in screen pixels, so they are the same size at any zoom.
  // Each is the pin's colour with a dark rim. They are drawn with whole-pixel rectangles: nothing is smoothed.
  const hexes = new Map();
  const hexOf = (color) => {
    if (/^#[0-9a-f]{6}$/i.test(color)) return color;
    if (!hexes.has(color)) hexes.set(color, cssHex(color, view));
    return hexes.get(color);
  };
  const RIM = 2;
  function drawLines() {
    const ctx = lines.getContext('2d');
    const dpr = lines.width / vw || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    ctx.globalAlpha = 1;
    const P = (ll) => gl.project(ll);
    const rims = [];
    const cores = [];
    // A line runs from the place out to a pin: the dashes are spaced from the place, on a grid that starts
    // there, and stop short of the pin (by `gap`), so none sits under the pin's point.
    const line = (place, pin, color, big, gap, alpha = 1) => {
      const dx = pin.x - place.x;
      const dy = pin.y - place.y;
      const len = Math.hypot(dx, dy);
      const size = big ? unit * 2 : unit;
      const step = size * 2.5;
      if (len < gap + step * 2) return;                   // the pin is all but on the place: nothing to join
      const x0 = Math.round(place.x);
      const y0 = Math.round(place.y);
      const ux = dx / len;
      const uy = dy / len;
      // only the dashes inside the view are worked out, however long the line is
      let from = 1;
      let to = Math.floor((len - gap) / step);
      const span = (o, u, most) => {
        if (Math.abs(u) < 1e-6) return o < -size || o > most + size ? [1, 0] : [-Infinity, Infinity];
        const a = (-size - o) / u;
        const b = (most + size - o) / u;
        return [Math.min(a, b), Math.max(a, b)];
      };
      const sx = span(place.x, ux, vw);
      const sy = span(place.y, uy, vh);
      from = Math.max(from, Math.ceil(Math.max(sx[0], sy[0]) / step));
      to = Math.min(to, Math.floor(Math.min(sx[1], sy[1]) / step));
      for (let k = from; k <= to; k++) {
        const x = x0 + Math.round((ux * k * step) / unit) * unit - size / 2;
        const y = y0 + Math.round((uy * k * step) / unit) * unit - size / 2;
        rims.push([x - RIM, y - RIM, size + RIM * 2, alpha]);
        cores.push([x, y, size, color, alpha]);
      }
    };
    const mineColor = hexOf('var(--me, var(--p-0))');
    let tagged = null;         // the two ends of the line that carries the distance
    if (joined && flag) {
      const t = P(flag.ll);
      for (const o of others) line(t, P(o.ll), hexOf(o.color), false, unit * 3);
      if (mine) { const g = P(at(mine.marker)); line(t, g, mineColor, true, unit * 3); tagged = [t, g]; }
    }
    trail.forEach((r, i) => {
      if (!r.G) return;
      const dim = chosen >= 0 && i !== chosen;
      const a = P(r.T);
      const b = P(r.G);
      line(a, b, mineColor, !dim && chosen >= 0, 0, dim ? 0.3 : 1);
      if (i === chosen) tagged = [a, b];
    });
    seatName();
    for (const [x, y, s, a] of rims) { ctx.globalAlpha = a; ctx.fillStyle = INK; ctx.fillRect(x, y, s, s); }
    for (const [x, y, s, c, a] of cores) { ctx.globalAlpha = a; ctx.fillStyle = c; ctx.fillRect(x, y, s, s); }
    ctx.globalAlpha = 1;
    // the distance, on a plate in the middle of the player's own line (or as near to there as is in view)
    const text = chosen >= 0 && trail[chosen] ? trail[chosen].tag || '' : tagText;
    if (tagged && text && Math.hypot(tagged[1].x - tagged[0].x, tagged[1].y - tagged[0].y) > unit * 45) {
      if (tagEl.textContent !== text) tagEl.textContent = text;
      tagEl.hidden = false;
      const w = tagEl.offsetWidth;
      const h = tagEl.offsetHeight;
      const mx = clamp((tagged[0].x + tagged[1].x) / 2, pad.left + w / 2 + unit * 2, vw - pad.right - w / 2 - unit * 2);
      const my = clamp((tagged[0].y + tagged[1].y) / 2, pad.top + h / 2 + unit * 2, vh - pad.bottom - h / 2 - unit * 2);
      tagEl.style.transform = `translate(${Math.round(mx - w / 2)}px, ${Math.round(my - h / 2)}px)`;
    } else tagEl.hidden = true;
  }
  // The answer's name stands over its flag. When a pin stands just there (a near miss to the north), or the
  // player's own line runs up through it, the name goes under the flag's foot instead, if that place is free.
  function seatName() {
    if (!flag) return;
    const plate = flag.el.querySelector('.flag-name');
    const t = gl.project(flag.ll);
    const h = plate.offsetHeight;
    const half = plate.offsetWidth / 2;
    const own = mine ? gl.project(at(mine.marker)) : null;
    const pins = [...(own ? [own] : []), ...others.map((o) => gl.project(o.ll))].filter((p) => Math.abs(p.x - t.x) < half + unit * 6);
    // a pin is fifteen pixels of the interface tall, from its point up
    const hits = (top, bottom) => pins.some((p) => p.y > top && p.y - unit * 15 < bottom);
    // where the player's line is, sideways from the flag, at this height above (+) or below (-) the flag's foot
    const lineAt = (up) => (own && joined && (t.y - own.y) * Math.sign(up) > Math.abs(up) ? Math.abs((own.x - t.x) * up / (t.y - own.y)) : Infinity);
    const over = hits(t.y - unit * 17 - h - 4, t.y - unit * 17 + 4) || lineAt(unit * 17 + h / 2) < half + unit * 2;
    const under = hits(t.y + unit * 3 - 4, t.y + unit * 3 + h + 4) || lineAt(-(unit * 3 + h / 2)) < half + unit * 2;
    flag.el.classList.toggle('under', over && !under);
  }
  // the scale bar: a round number of kilometres, at the latitude in the middle of the view
  function drawScale() {
    const kmPerPx = (40075.017 * Math.cos(rad(gl.getCenter().lat))) / (512 * 2 ** gl.getZoom());
    const nice = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((n) => n / kmPerPx >= 56) || 5000;
    scale.firstElementChild.style.width = `${Math.round(nice / kmPerPx / unit) * unit}px`;
    scale.lastElementChild.textContent = nice < 1 ? `${nice * 1000} m` : `${nice} km`;
  }
  gl.on('move', () => { drawLines(); drawScale(); });
  gl.on('movestart', (e) => { if (e.originalEvent) roamed = true; });     // moved by a hand, not by this file

  // ---------- moving the view ----------
  const hands = ['dragPan', 'scrollZoom', 'touchZoomRotate', 'boxZoom'];
  const lock = () => { gl.stop(); for (const h of hands) gl[h].disable(); };
  const unlock = () => { for (const h of hands) gl[h].enable(); gl.touchZoomRotate.disableRotation(); };
  // go to a view ({ center, zoom }); resolves when the map has stopped there
  function go(cam, ms = 800, how = 'easeTo') {
    if (!cam) return Promise.resolve();
    if (reducedMotion.matches || ms <= 0) { gl.jumpTo(cam); return Promise.resolve(); }
    return new Promise((done) => {
      let over = false;
      const end = () => { if (!over) { over = true; done(); } };
      gl.once('moveend', end);
      setTimeout(end, ms + 600);          // in case the map was already there and never says it has stopped
      gl[how]({ ...cam, duration: ms, essential: true });
    });
  }
  // The view that shows these points, clear of the panels and with room around them. points[0] is the answer and
  // is always in the picture; the rest come in order of importance, and when they are too far apart to fit even
  // with the map zoomed all the way out, the last ones are left out.
  // edge: how much is kept clear around them, [left and right, above, below]: at the sides, half the width of a
  // long name on its plate; above, the flag with its name, or a pin with its name
  function frame(points, maxZoom, edge = [92, 128, 36]) {
    const padding = { left: pad.left + edge[0], right: pad.right + edge[0], top: pad.top + edge[1], bottom: pad.bottom + edge[2] };
    // on a small view the panels and the room asked for can be more than there is: ask for less room then
    const spare = (a, b, size) => { const over = padding[a] + padding[b] - (size - 40); if (over > 0) { padding[a] = Math.max(0, padding[a] - over / 2); padding[b] = Math.max(0, padding[b] - over / 2); } };
    spare('left', 'right', vw);
    spare('top', 'bottom', vh);
    const set = points.slice();
    for (;;) {
      const b = new ML.LngLatBounds(set[0], set[0]);
      for (const p of set) b.extend(p);
      const alone = set.length === 1;
      const cam = gl.cameraForBounds(b, { padding, maxZoom: alone ? (points.length > 1 ? gl.getMinZoom() : Math.min(maxZoom, 6.5)) : maxZoom });
      if (cam && (alone || cam.zoom >= gl.getMinZoom() - 0.01)) return { center: cam.center, zoom: cam.zoom };
      if (alone) return { center: set[0], zoom: gl.getMinZoom() };
      set.pop();
    }
  }
  // the view a round starts from: the Bible lands, with Israel in the middle of the part of the map no panel covers
  function homeView() {
    const fw = Math.max(1, vw - pad.left - pad.right);
    const fh = Math.max(1, vh - pad.top - pad.bottom);
    const cam = gl.cameraForBounds(fh > fw * 1.1 ? HOME_TALL : HOME_WIDE, { padding: { ...pad } });
    return cam ? { center: cam.center, zoom: cam.zoom } : null;
  }
  // where the view goes when it is left alone: a finished game's rounds if they are on the map, or the opening view
  function restView() {
    if (!trail.length) return homeView();
    return frame([...trail.map((r) => r.T), ...trail.filter((r) => r.G).map((r) => r.G)], 6, [44, 60, 36]);
  }

  // ---------- pins ----------
  // A pin is an anchor of no size at the point it marks; its shadow, its body and its name hang off it (map.css).
  function makePin(cls, { name = '', color = '', lo = '', face = '' } = {}) {
    const el = document.createElement('div');
    el.className = `pin ${cls}`;
    if (color) { el.style.setProperty('--c', color); el.style.setProperty('--c-lo', lo || color); }
    el.innerHTML = `<i class="pin-shadow">${shadowArt()}</i><span class="pin-body">${face ? facePinArt(face) : pinArt()}</span><span class="pin-name"></span>`;
    el.querySelector('.pin-name').textContent = name;
    return el;
  }
  // a pin coming down: it falls in a few steps, lands, and bounces once
  const land = (el) => {
    if (reducedMotion.matches || !el.animate) return;
    el.querySelector('.pin-body').animate([
      { transform: `translateY(${-unit * 10}px)`, easing: 'steps(4, end)' },
      { transform: 'translateY(0)', offset: 0.5, easing: 'steps(2, end)' },
      { transform: `translateY(${-unit * 2}px)`, offset: 0.75, easing: 'steps(2, end)' },
      { transform: 'translateY(0)' },
    ], { duration: 280 });
    el.querySelector('.pin-shadow').animate([{ visibility: 'hidden' }, { visibility: 'hidden', offset: 0.45 }, { visibility: 'visible' }], { duration: 280, easing: 'steps(1, end)' });
  };
  function setPin(p, { quiet = false, drop = true } = {}) {
    if (!p) {
      endDrag(false);
      if (mine) { mine.marker.remove(); mine = null; view.classList.remove('has-pin'); if (onPin && !quiet) onPin(null); }
      drawLines();
      return;
    }
    const ll = LL(p);
    if (!mine) {
      const el = makePin('mine', { name: texts().you });
      mine = { el, marker: marker(el, ll) };
      holdable(el);
      view.classList.add('has-pin');
    } else mine.marker.setLngLat(ll);
    drawLines();
    if (drop) { land(mine.el); if (hooks.drop && !quiet) hooks.drop(); }
    if (onPin && !quiet) onPin(getPin());
  }
  const getPin = () => (mine ? asPin(mine.marker.getLngLat()) : null);
  // a tap on the map: the pin goes there
  gl.on('click', (e) => { if (pinning && !playing && !drag) setPin(asPin(e.lngLat)); });

  // ---------- carrying the pin, with a loupe that shows what is under it ----------
  // The map library moves markers itself if asked, but then a finger covers the very spot the pin points at. Here
  // the pin is held a little above a finger, and a loupe above it shows the map under its point, closer up.
  let drag = null;            // { id, dx, dy } while the pin is in the hand
  let glass = null;           // the loupe's own small map, made the first time it is needed
  let glassOff = false;       // it could not be made (the browser gave no second map): do without
  function showLoupe(x, y, ll) {
    if (glassOff || !styled) return;
    loupe.hidden = false;
    const zoom = Math.min(MAX_ZOOM, gl.getZoom() + 2.2);
    if (!glass) {
      try {
        glass = new ML.Map({ container: loupe.firstElementChild, style: gl.getStyle(), center: ll, zoom, interactive: false, attributionControl: false, renderWorldCopies: false, fadeDuration: 0 });
      } catch { glassOff = true; loupe.hidden = true; return; }
    } else glass.jumpTo({ center: ll, zoom });
    const size = loupe.offsetWidth;
    const up = unit * 22;                     // clear of the pin, which stands 15 pixels high and is lifted while it is carried
    const above = y - size - up > 4;
    loupe.style.transform = `translate(${Math.round(clamp(x - size / 2, 6, vw - size - 6))}px, ${Math.round(above ? y - size - up : y + unit * 6)}px)`;
  }
  function carry(e) {
    const r = view.getBoundingClientRect();
    const x = clamp(e.clientX - r.left + drag.dx, 0, vw);
    const y = clamp(e.clientY - r.top + drag.dy, 0, vh);
    const p = gl.unproject([x, y]);
    const ll = [clamp(p.lng, -180, 180), clamp(p.lat, -85, 85)];
    mine.marker.setLngLat(ll);
    drawLines();
    showLoupe(x, y, ll);
  }
  function endDrag(tell = true) {
    if (!drag) return;
    drag = null;
    loupe.hidden = true;
    if (!mine) return;
    mine.el.classList.remove('held');
    if (tell) { land(mine.el); if (hooks.drop) hooks.drop(); if (onPin) onPin(getPin()); }
  }
  function holdable(el) {
    const body = el.querySelector('.pin-body');
    // the map must not take these for a drag or a tap of its own
    const mineOnly = (e) => e.stopPropagation();
    for (const type of ['mousedown', 'click', 'dblclick', 'contextmenu']) body.addEventListener(type, mineOnly);
    body.addEventListener('touchstart', mineOnly, { passive: true });
    body.addEventListener('pointerdown', (e) => {
      if (!pinning || playing || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      try { body.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      const r = view.getBoundingClientRect();
      const tip = gl.project(mine.marker.getLngLat());
      // the pin is held a little above a finger, so the finger does not cover the spot
      drag = { id: e.pointerId, dx: tip.x - (e.clientX - r.left), dy: tip.y - (e.clientY - r.top) - (e.pointerType === 'touch' ? 34 : 0) };
      el.classList.add('held');
      if (hooks.lift) hooks.lift();
      carry(e);
    });
    body.addEventListener('pointermove', (e) => { if (drag && e.pointerId === drag.id) carry(e); });
    const let_go = (e) => { if (drag && e.pointerId === drag.id) endDrag(e.type !== 'pointercancel'); };
    body.addEventListener('pointerup', let_go);
    body.addEventListener('pointercancel', let_go);
  }

  function zoom(by) {
    if (playing) return;
    roamed = true;
    // about the middle of the part of the view that is clear
    const around = gl.unproject([(vw + pad.left - pad.right) / 2, (vh + pad.top - pad.bottom) / 2]);
    gl.easeTo({ zoom: gl.getZoom() + (by > 0 ? 1 : -1), around, duration: reducedMotion.matches ? 0 : 200, essential: true });
  }
  $('.map-zoom').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) zoom(b.dataset.zoom === '1' ? 1 : -1);
  });

  // ---------- the answer ----------
  function clearMarks() {
    for (const o of others) o.marker.remove();
    others = [];
    if (flag) { flag.marker.remove(); flag = null; }
    joined = false;
    tagText = '';
    for (const r of trail) { r.spot.remove(); if (r.dot) r.dot.remove(); }
    trail = [];
    chosen = -1;
    view.classList.remove('picked');
  }
  // the flag: it stands on the place, with the place's name on a plate above it
  function plantFlag(name, ll) {
    const el = document.createElement('div');
    el.className = 'flag';
    el.innerHTML = `<i class="flag-ping"></i><i class="flag-ping"></i><span class="flag-body">${flagArt()}</span><span class="flag-name"></span>`;
    el.querySelector('.flag-name').textContent = name;
    flag = { ll, el, marker: marker(el, ll) };
    return el;
  }
  // The answer is on the map at once: the flag, the other players' pins, and a dashed line from each pin to the
  // flag. Then the view moves to take all of it in, and as it arrives the flag is driven in (it drops, and square
  // rings beat out from its foot) so that it cannot be missed.
  async function reveal({ truth, mine: guess = null, others: rest = [], tag = '', instant = false }) {
    const me = ++showing;
    hexes.clear();              // the player's colour may have changed since the last round
    endDrag(false);
    setPinning(false);
    loupe.hidden = true;
    clearMarks();
    const T = LL(truth);
    if (guess) setPin(guess, { quiet: true, drop: false }); else setPin(null, { quiet: true });
    others = rest.filter((o) => Number.isFinite(o.lat) && Number.isFinite(o.lon)).map((o) => {
      const el = makePin('other', o);
      const ll = LL(o);
      return { ll, color: o.color || INK, el, marker: marker(el, ll) };
    });
    const near = (ll) => distanceKm({ lat: ll[1], lon: ll[0] }, truth);
    const all = [T, ...(mine ? [at(mine.marker)] : []), ...others.map((o) => o.ll).sort((a, b) => near(a) - near(b))];
    const goal = frame(all, 12.5);
    joined = true;
    tagText = tag;
    const f = plantFlag(truth.name, T);
    if (instant || reducedMotion.matches) {
      playing = false;
      unlock();
      gl.jumpTo(goal);
      drawLines();
      return;
    }
    playing = true;
    lock();
    drawLines();
    // the other pins come down one after another, all of them within half a second
    const each = Math.min(90, 480 / Math.max(1, others.length));
    others.forEach((o, i) => {
      o.el.classList.add('late');
      setTimeout(() => { if (me === showing) { o.el.classList.remove('late'); land(o.el); } }, 120 + i * each);
    });
    await go(goal, FLY_MS, 'flyTo');
    if (me !== showing) return;
    playing = false;
    unlock();
    f.classList.add('fresh');
    if (hooks.reach) hooks.reach();
  }
  function reset({ animate = true } = {}) {
    showing += 1;
    hexes.clear();
    playing = false;
    roamed = false;
    unlock();
    clearMarks();
    setPin(null, { quiet: true });
    loupe.hidden = true;
    go(homeView(), animate ? 600 : 0);
    drawLines();
  }
  function setPinning(on) {
    pinning = !!on;
    if (!pinning) endDrag(false);
    view.classList.toggle('pinning', pinning);
  }

  // ---------- the end of a game ----------
  // Every place that was asked is a numbered spot, with a line to where the player's pin was. One of them can be
  // brought forward: the view goes to it, its name shows, and the rest fade.
  function recap(rounds, { onPick = null } = {}) {
    reset({ animate: false });
    setPinning(false);
    trail = rounds.map((r, k) => {
      const T = LL(r.truth);
      const G = r.mine ? LL(r.mine) : null;
      const el = document.createElement('div');
      el.className = 'spot';
      el.innerHTML = '<b data-blip></b><span></span>';
      el.firstElementChild.textContent = String(k + 1);
      el.lastElementChild.textContent = r.truth.name;
      for (const type of ['mousedown', 'dblclick']) el.firstElementChild.addEventListener(type, (e) => e.stopPropagation());
      el.firstElementChild.addEventListener('click', (e) => { e.stopPropagation(); if (onPick) onPick(k); });
      let dot = null;
      if (G) {
        const d = document.createElement('div');
        d.className = 'spot-pin';
        d.innerHTML = '<i></i>';
        dot = marker(d, G);
      }
      return { T, G, el, spot: marker(el, T), dot, tag: r.tag || '' };
    });
    gl.jumpTo(restView());
    drawLines();
  }
  function focus(k) {
    chosen = Number.isInteger(k) && trail[k] ? k : -1;
    view.classList.toggle('picked', chosen >= 0);
    trail.forEach((r, i) => { r.el.classList.toggle('on', i === chosen); if (r.dot) r.dot.getElement().classList.toggle('on', i === chosen); });
    if (!trail.length) return;
    roamed = false;
    const r = trail[chosen];
    go(r ? frame(r.G ? [r.T, r.G] : [r.T], 11, [92, 84, 44]) : restView(), 300);
    drawLines();
  }

  // ---------- names in the page's language ----------
  function nameIn(m, l) {
    const style = m.getStyle();
    if (!style) return;
    for (const layer of style.layers) if (writesName(layer)) m.setLayoutProperty(layer.id, 'text-field', NAME[l]);
  }
  function relabel() {
    if (mine) { const plate = mine.el.querySelector('.pin-name'); plate.textContent = texts().you; centre(plate); }
    if (!note.hidden) note.lastElementChild.textContent = texts().failed || '';
    nameKeys();
    if (styled) nameIn(gl, langNow());
    if (glass) { glass.remove(); glass = null; }         // the loupe's map is made again, in the new language, when next needed
  }

  // ---------- size ----------
  function measure() {
    const w = view.clientWidth;
    const h = view.clientHeight;
    if (!w || !h) return;
    vw = w; vh = h;
    unit = parseFloat(getComputedStyle(view).getPropertyValue('--px')) || 4;
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    lines.width = vw * dpr;
    lines.height = vh * dpr;
    gl.resize();
    gl.setMinZoom(Math.max(0, Math.log2(Math.max(vw, vh) / 512)));      // zoomed all the way out, the world fills the view
    // a map the player has not moved keeps to its opening view, whatever size it becomes
    if (!roamed && !flag) gl.jumpTo(restView());
    drawLines();
    drawScale();
  }
  new ResizeObserver(measure).observe(view);
  measure();

  // ---------- the boats ----------
  // Scenery: a few small boats sail the seas of the map, there and back, at the same slow pace on the screen
  // whatever the zoom. They take no clicks and have nothing to do with the game.
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const ROUTES = [
      [[11.6, 37.25], [12.6, 36.2], [14.5, 35.3], [18, 35.2], [23.5, 34.5], [28.5, 34.3], [33, 34.1], [34.5, 33.2]],      // the Great Sea
      [[33.85, 27.75], [34.7, 26.6], [36.3, 24], [38.3, 20.5], [40.6, 16.8], [41.7, 14.8]],                                // the Red Sea
      [[49.6, 28.6], [51.5, 27.2], [53, 26.5]],                                                                            // the Gulf
      [[29.5, 42.6], [34, 43.3], [38.5, 42.3]],                                                                            // the Black Sea
    ];
    const boats = ROUTES.map((route, i) => {
      const el = document.createElement('div');
      el.className = 'boat';
      el.innerHTML = boatArt();
      const leg = Math.min(route.length - 2, i === 0 ? 4 : 0);
      return { route, el, leg, f: 0.3 + 0.15 * i, dir: i % 2 ? -1 : 1, m: new ML.Marker({ element: el, anchor: 'center' }).setLngLat(route[leg]).addTo(gl) };
    });
    let then = performance.now();
    setInterval(() => {
      const now = performance.now();
      const dt = Math.min(0.5, (now - then) / 1000);
      then = now;
      if (document.hidden) return;
      const degPerPx = 360 / (512 * 2 ** gl.getZoom());
      for (const b of boats) {
        const a = b.route[b.leg], z = b.route[b.leg + 1];
        b.f += (b.dir * 5 * degPerPx * dt) / Math.hypot(z[0] - a[0], z[1] - a[1]);
        if (b.f > 1) { if (b.leg < b.route.length - 2) { b.leg++; b.f = 0; } else { b.f = 1; b.dir = -1; } }
        else if (b.f < 0) { if (b.leg > 0) { b.leg--; b.f = 1; } else { b.f = 0; b.dir = 1; } }
        const p = b.route[b.leg], q = b.route[b.leg + 1];
        b.m.setLngLat([p[0] + (q[0] - p[0]) * b.f, p[1] + (q[1] - p[1]) * b.f]);
        b.el.classList.toggle('west', (q[0] > p[0]) !== (b.dir > 0));
      }
    }, 100);
  }

  return {
    setPinning, getPin,
    setPin: (p) => setPin(p, { quiet: true, drop: false }),
    setPadding(p) {
      pad = { top: 0, right: 0, bottom: 0, left: 0, ...p };
      // the map's own keys, its scale and the credit keep clear of the panels (see map.css)
      for (const side of ['top', 'right', 'bottom', 'left']) view.style.setProperty(`--mp-${side}`, `${pad[side]}px`);
      if (!roamed && !flag) go(restView(), 240);     // still on its opening view: it settles into the room that is left
      else drawLines();
    },
    reset, reveal, recap, focus, relabel, zoom,
  };
}
