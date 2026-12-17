// What the animals wear (2026-12-16, made again the same day): whole outfits.
//
// The first make laid loose pieces (a hat, a cape, a belt…) over the animals' own pictures, and the user found it
// looked stuck on. Now every outfit is drawn on the animal itself: the user had all sixteen animals redrawn in each
// of the eight outfits, standing and punching (pictures W43–W58, sixteen sheets), and each animal was cut out of its
// sheet and lined up with its own plain picture (assets-in/outfit.swift, then assets-in/quant.swift for the size).
// Nothing is drawn here.
//   /img/fit/<outfit>-<animal>-s.png   standing        /img/fit/<outfit>-<animal>-p.png   punching
// A dressed picture is the animal's own picture with clear room added round it (PAD_X left and right, PAD_T above)
// for a hat, a cape or a scarf that flies; the animal sits in it exactly where it sits in its own picture, so
// everything that already moves a fighter (the bob, the jab, the turn) moves its clothes with it (brawl.css:
// .fighter img.gear).
//
// One outfit at a time: what is worn is { fit: 'fit3' }. The server owns what an account has and wears, and the
// prices (site/accounts.js: PRICES). To add an outfit: its two sheets cut into /img/fit/, an id here (FITS, NAMES)
// and a price there.
// (The loose pieces, their pictures and the marks that placed them are kept in archive/loose-gear-2026-12-16/.)

export const KINDS = ['fit'];
export const PAD_X = 112;      // clear room left and right of the animal's own picture
export const PAD_T = 110;      // and over its head

export const FITS = ['fit1', 'fit2', 'fit3', 'fit4', 'fit5', 'fit6', 'fit7', 'fit8'];
export const NAMES = {
  zh: { fit1: '冠军', fit2: '牧羊人', fit3: '渔夫', fit4: '牛仔', fit5: '面包师', fit6: '冬日', fit7: '胜利者', fit8: '百夫长' },
  en: { fit1: 'Champion', fit2: 'Shepherd', fit3: 'Fisherman', fit4: 'Cowboy', fit5: 'Baker', fit6: 'Winter', fit7: 'Victor', fit8: 'Centurion' },
};
export const kindOf = (id) => String(id).replace(/\d+$/, '');
export const isItem = (id) => typeof id === 'string' && FITS.includes(id);

// what is worn, as one short word: "fit3", or "" for nothing (or for something this page does not know)
export function wearKey(wear) {
  const id = wear && typeof wear === 'object' ? wear.fit : '';
  return isItem(id) ? id : '';
}

// ---------- pictures ----------
let FIGHTERS = [];
export function setFighters(list) { FIGHTERS = list; }
const srcOf = (an, pose, key) => `/img/fit/${key}-${FIGHTERS[an].key}-${pose === 'p' ? 'p' : 's'}.png?v=1`;
const made = new Map();        // "an|pose|key" -> the picture's address, once it has been fetched
const making = new Map();
const failed = new Set();      // a picture that would not load is not asked for again and again: the animal stays plain

function fetchPic(src) {
  return new Promise((done, fail) => {
    const im = new Image();
    im.onload = () => done(im);
    im.onerror = () => fail(new Error('picture ' + src));
    im.src = src;
  });
}

// The dressed picture of FIGHTERS[an] ('s' standing, 'p' punching) if it is ready, else null: it is then being
// fetched, and every fighter on the page that waits for it is given it when it is (see sweep). Until then the plain
// animal shows, so nobody is ever a hole in the ring.
export function dressed(an, pose, key) {
  if (!isItem(key) || !FIGHTERS[an]) return null;
  const id = `${an}|${pose}|${key}`;
  if (made.has(id)) return made.get(id);
  if (!making.has(id) && !failed.has(id)) {
    const src = srcOf(an, pose, key);
    making.set(id, fetchPic(src).then(() => { made.set(id, src); making.delete(id); sweep(); }, () => { failed.add(id); making.delete(id); }));
  }
  return null;
}
export const ready = (an, pose, key) => { dressed(an, pose, key); return making.get(`${an}|${pose}|${key}`) || Promise.resolve(); };

// give every waiting fighter its dressed picture
let due = false;
function sweep() {
  due = false;
  for (const im of document.querySelectorAll('.fighter[data-wear] img[data-pose]:not(.gear)')) {
    const box = im.parentElement;
    const url = dressed(Number(box.dataset.an), im.dataset.pose, box.dataset.wear);
    if (url) { im.src = url; im.classList.add('gear'); }
  }
}
// fighters are written into the page as text all over the game: whenever the page changes, look once
if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  const start = () => new MutationObserver(() => { if (!due) { due = true; setTimeout(sweep, 0); } }).observe(document.body, { childList: true, subtree: true });
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
}

// ---------- the shelf ----------
// An outfit's picture for the shop: animal `an` standing in it, cut down to the animal and what it wears (standing,
// no outfit reaches further than SHELF_L left of the animal's own box, SHELF_R right of it or SHELF_T over it), so a
// tile can show it as large as it will go. Every outfit is cut the same, so one animal is the same size on every
// tile. The address of the cut picture, made once; '' if it cannot be made.
const SHELF_L = 60, SHELF_R = 6, SHELF_T = 68;
const icons = new Map();
export function iconOf(id, an = 0) {
  if (!isItem(id) || !FIGHTERS[an]) return Promise.resolve('');
  const key = `${id}|${an}`;
  if (!icons.has(key)) {
    icons.set(key, fetchPic(srcOf(an, 's', id)).then((im) => {
      const f = FIGHTERS[an];
      const c = document.createElement('canvas');
      c.width = f.w + SHELF_L + SHELF_R;
      c.height = f.h + SHELF_T;
      c.getContext('2d').drawImage(im, PAD_X - SHELF_L, PAD_T - SHELF_T, c.width, c.height, 0, 0, c.width, c.height);
      return new Promise((done) => c.toBlob((blob) => done(blob ? URL.createObjectURL(blob) : ''), 'image/png'));
    }).catch(() => { icons.delete(key); return ''; }));
  }
  return icons.get(key);
}
