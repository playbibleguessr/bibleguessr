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

export const FITS = ['fit1', 'fit2', 'fit3', 'fit4', 'fit5', 'fit6', 'fit7', 'fit8', 'fit9', 'fit10', 'fit11', 'fit12', 'fit13', 'fit14', 'fit15', 'fit16', 'fit17', 'fit18', 'fit19', 'fit20', 'fit21', 'fit22', 'fit23', 'fit24', 'fit25', 'fit26', 'fit27', 'fit28', 'fit29', 'fit30'];
export const NAMES = {
  zh: { fit1: '冠军', fit2: '牧羊人', fit3: '渔夫', fit4: '牛仔', fit5: '面包师', fit6: '冬日', fit7: '胜利者', fit8: '百夫长', fit9: '木匠', fit10: '东方博士', fit11: '天使', fit12: '法老', fit13: '消防员', fit14: '飞行员', fit15: '海盗', fit16: '大祭司', fit17: '园丁', fit18: '邮差', fit19: '鼓手', fit20: '侦探', fit21: '巨星', fit22: '背带裤', fit23: '小红雨衣', fit24: '睡衣', fit25: '远足', fit26: '毛线衫', fit27: '采蘑菇', fit28: '小画家', fit29: '露营', fit30: '报佳音' },
  en: { fit1: 'Champion', fit2: 'Shepherd', fit3: 'Fisherman', fit4: 'Cowboy', fit5: 'Baker', fit6: 'Winter', fit7: 'Victor', fit8: 'Centurion', fit9: 'Carpenter', fit10: 'Magi', fit11: 'Angel', fit12: 'Pharaoh', fit13: 'Firefighter', fit14: 'Aviator', fit15: 'Pirate', fit16: 'High Priest', fit17: 'Gardener', fit18: 'Mail Carrier', fit19: 'Drummer', fit20: 'Detective', fit21: 'Superstar', fit22: 'Overalls', fit23: 'Red Raincoat', fit24: 'Pajamas', fit25: 'Hiker', fit26: 'Cozy Knit', fit27: 'Mushroom Picker', fit28: 'Little Painter', fit29: 'Camper', fit30: 'Caroler' },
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
// How far each outfit reaches over the animal's head, in picture pixels (standing; measured from /img/fit/ on
// 2026-12-19): a name over a dressed fighter is lifted by this much so a hat never covers it (brawl.css .ft-body)
const HAT = {
  fit1: { cat: 17, corgi: 0, duck: 30, fox: 9, frog: 35, hamster: 22, hedgehog: 13, koala: 17, lamb: 29, lion: 21, otter: 34, panda: 24, penguin: 35, pig: 29, rabbit: 0, raccoon: 20 },
  fit2: { cat: 0, corgi: 0, duck: 10, fox: 0, frog: 31, hamster: 5, hedgehog: 4, koala: 0, lamb: 0, lion: 0, otter: 12, panda: 9, penguin: 23, pig: 12, rabbit: 0, raccoon: 4 },
  fit3: { cat: 8, corgi: 0, duck: 24, fox: 1, frog: 44, hamster: 13, hedgehog: 16, koala: 12, lamb: 20, lion: 16, otter: 28, panda: 18, penguin: 28, pig: 28, rabbit: 0, raccoon: 20 },
  fit4: { cat: 12, corgi: 0, duck: 23, fox: 8, frog: 44, hamster: 22, hedgehog: 16, koala: 29, lamb: 28, lion: 23, otter: 33, panda: 26, penguin: 32, pig: 37, rabbit: 0, raccoon: 27 },
  fit5: { cat: 38, corgi: 26, duck: 48, fox: 36, frog: 56, hamster: 43, hedgehog: 34, koala: 43, lamb: 52, lion: 35, otter: 54, panda: 52, penguin: 57, pig: 54, rabbit: 0, raccoon: 43 },
  fit6: { cat: 30, corgi: 22, duck: 31, fox: 26, frog: 48, hamster: 34, hedgehog: 29, koala: 34, lamb: 39, lion: 30, otter: 46, panda: 34, penguin: 47, pig: 41, rabbit: 0, raccoon: 38 },
  fit7: { cat: 0, corgi: 0, duck: 8, fox: 0, frog: 22, hamster: 0, hedgehog: 1, koala: 0, lamb: 0, lion: 0, otter: 0, panda: 1, penguin: 5, pig: 0, rabbit: 0, raccoon: 0 },
  fit8: { cat: 30, corgi: 14, duck: 43, fox: 22, frog: 64, hamster: 43, hedgehog: 25, koala: 30, lamb: 38, lion: 26, otter: 46, panda: 35, penguin: 48, pig: 41, rabbit: 0, raccoon: 38 },
  fit9: { cat: 10, corgi: 1, duck: 20, fox: 9, frog: 38, hamster: 25, hedgehog: 9, koala: 18, lamb: 17, lion: 17, otter: 30, panda: 18, penguin: 25, pig: 24, rabbit: 0, raccoon: 20 },
  fit10: { cat: 16, corgi: 0, duck: 33, fox: 15, frog: 56, hamster: 31, hedgehog: 20, koala: 29, lamb: 28, lion: 18, otter: 40, panda: 26, penguin: 33, pig: 38, rabbit: 1, raccoon: 30 },
  fit11: { cat: 35, corgi: 34, duck: 40, fox: 31, frog: 41, hamster: 36, hedgehog: 39, koala: 36, lamb: 39, lion: 38, otter: 41, panda: 40, penguin: 42, pig: 42, rabbit: 34, raccoon: 37 },
  fit12: { cat: 0, corgi: 0, duck: 10, fox: 9, frog: 27, hamster: 8, hedgehog: 3, koala: 12, lamb: 8, lion: 1, otter: 16, panda: 12, penguin: 19, pig: 18, rabbit: 0, raccoon: 11 },
  fit13: { cat: 22, corgi: 2, duck: 33, fox: 9, frog: 54, hamster: 30, hedgehog: 17, koala: 14, lamb: 30, lion: 18, otter: 34, panda: 31, penguin: 34, pig: 38, rabbit: 0, raccoon: 25 },
  fit14: { cat: 0, corgi: 1, duck: 6, fox: 1, frog: 28, hamster: 4, hedgehog: 0, koala: 1, lamb: 8, lion: 1, otter: 13, panda: 4, penguin: 9, pig: 10, rabbit: 0, raccoon: 0 },
  fit15: { cat: 12, corgi: 1, duck: 32, fox: 6, frog: 42, hamster: 29, hedgehog: 14, koala: 24, lamb: 27, lion: 12, otter: 34, panda: 29, penguin: 34, pig: 35, rabbit: 0, raccoon: 23 },
  fit16: { cat: 17, corgi: 6, duck: 32, fox: 12, frog: 48, hamster: 34, hedgehog: 19, koala: 30, lamb: 23, lion: 10, otter: 38, panda: 28, penguin: 36, pig: 37, rabbit: 1, raccoon: 25 },
  fit17: { cat: 12, corgi: 0, duck: 19, fox: 4, frog: 40, hamster: 23, hedgehog: 11, koala: 18, lamb: 22, lion: 10, otter: 30, panda: 24, penguin: 28, pig: 25, rabbit: 0, raccoon: 13 },
  fit18: { cat: 17, corgi: 1, duck: 30, fox: 14, frog: 39, hamster: 25, hedgehog: 7, koala: 22, lamb: 25, lion: 12, otter: 30, panda: 28, penguin: 32, pig: 30, rabbit: 0, raccoon: 25 },
  fit19: { cat: 41, corgi: 29, duck: 56, fox: 38, frog: 63, hamster: 54, hedgehog: 45, koala: 48, lamb: 58, lion: 38, otter: 62, panda: 62, penguin: 63, pig: 54, rabbit: 3, raccoon: 52 },
  fit21: { cat: 0, corgi: 0, duck: 0, fox: 1, frog: 0, hamster: 0, hedgehog: 0, koala: 0, lamb: 0, lion: 2, otter: 1, panda: 0, penguin: 2, pig: 0, rabbit: 0, raccoon: 0 },
  // fit22–fit27: the invite series (围炉系列, the user's W88–W93, installed 2026-12-24)
  fit22: { cat: 8, corgi: 1, duck: 15, fox: 1, frog: 28, hamster: 22, hedgehog: 6, koala: 10, lamb: 18, lion: 6, otter: 18, panda: 18, penguin: 25, pig: 23, rabbit: 0, raccoon: 10 },
  fit23: { cat: 8, corgi: 0, duck: 4, fox: 2, frog: 26, hamster: 14, hedgehog: 14, koala: 14, lamb: 13, lion: 6, otter: 23, panda: 16, penguin: 20, pig: 22, rabbit: 0, raccoon: 12 },
  fit24: { cat: 12, corgi: 0, duck: 12, fox: 10, frog: 29, hamster: 16, hedgehog: 16, koala: 25, lamb: 25, lion: 11, otter: 31, panda: 24, penguin: 26, pig: 33, rabbit: 0, raccoon: 21 },
  fit25: { cat: 1, corgi: 1, duck: 19, fox: 10, frog: 48, hamster: 14, hedgehog: 23, koala: 20, lamb: 32, lion: 20, otter: 37, panda: 16, penguin: 22, pig: 41, rabbit: 1, raccoon: 10 },
  fit26: { cat: 21, corgi: 14, duck: 42, fox: 23, frog: 48, hamster: 42, hedgehog: 27, koala: 36, lamb: 43, lion: 26, otter: 49, panda: 37, penguin: 44, pig: 53, rabbit: 0, raccoon: 35 },
  fit27: { cat: 12, corgi: 1, duck: 32, fox: 8, frog: 48, hamster: 32, hedgehog: 34, koala: 25, lamb: 39, lion: 20, otter: 46, panda: 36, penguin: 42, pig: 39, rabbit: 0, raccoon: 24 },
  // fit28–fit30: one more for each invite tier (the user's W94–W96, installed 2026-12-24)
  fit28: { cat: 9, corgi: 2, duck: 26, fox: 12, frog: 37, hamster: 25, hedgehog: 19, koala: 26, lamb: 31, lion: 14, otter: 34, panda: 27, penguin: 30, pig: 40, rabbit: 1, raccoon: 24 },
  fit29: { cat: 10, corgi: 2, duck: 19, fox: 0, frog: 48, hamster: 23, hedgehog: 8, koala: 8, lamb: 17, lion: 1, otter: 26, panda: 18, penguin: 28, pig: 19, rabbit: 0, raccoon: 11 },
  fit30: { cat: 0, corgi: 1, duck: 6, fox: 1, frog: 25, hamster: 9, hedgehog: 0, koala: 3, lamb: 8, lion: 0, otter: 14, panda: 6, penguin: 13, pig: 10, rabbit: 0, raccoon: 3 },
  fit20: { cat: 18, corgi: 6, duck: 31, fox: 9, frog: 44, hamster: 32, hedgehog: 20, koala: 27, lamb: 23, lion: 9, otter: 42, panda: 30, penguin: 38, pig: 33, rabbit: 0, raccoon: 22 },
};
// the same, for animal FIGHTERS[an] in outfit `key` (0: nothing over the head)
export const hatOf = (an, key) => (isItem(key) && FIGHTERS[an] && HAT[key] && HAT[key][FIGHTERS[an].key]) || 0;
// a picture redrawn after it went live gets a new number here, so browsers fetch it again (fit21, 2026-12-23: the gold armour
// was redrawn as the purple Superstar suit, W87)
const VER = { fit21: 3, fit29: 2 };      // fit29 v2: the koala and pig got their hats (the user's W97, 2026-12-24)
const srcOf = (an, pose, key) => `/img/fit/${key}-${FIGHTERS[an].key}-${pose === 'p' ? 'p' : 's'}.png?v=${VER[key] || 1}`;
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
