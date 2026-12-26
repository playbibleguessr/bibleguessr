// The shop (2026-12-16): the loft over the hall where the tortoise keeps the outfits.
//
// What is sold is whole outfits, one worn at a time (the loose hats, gloves, capes, scarves and belts of the first
// make looked stuck on and were withdrawn the same day; wardrobe.js). An outfit's tile shows the animal I am trying
// things on as, already wearing it.
//
// One room over the whole screen. On the floor the tortoise stands at his counter, the mirror beside him, and my
// animal on the fitting stage, trying things on; on the wall hangs the board with what there is; under it the plank
// names what is picked and carries the one key that acts on it (buy / wear / take off, or sign in for a guest). The
// purse is at the top. Coins come from playing only (site/accounts.js): nothing here is sold for money. Everything is
// a look and changes nothing in a game.
//
// The board's first leaf is the animals (2026-12-16, the user's wish): which of the sixteen I am, everywhere, once I
// am signed in. They cost nothing. A guest is whichever animal the lot gave them and wears nothing.
//
// The server owns the list, the prices, my purse and my wardrobe (GET and POST /auth/shop); the pictures and the
// names are in wardrobe.js. Trying on is on this screen only: what I really wear changes when the server says so.
import { KINDS, NAMES, kindOf, isItem, iconOf } from '/bible/wardrobe.js';

const WORDS = {
  zh: {
    shop: '商店', back: '返回', animal: '动物', fit: '套装',
    buy: '购买', wear: '穿上', off: '脱下', signin: '登录后购买', short: '还差 {n}', coins: '金币',
    choose: '选择', using: '使用中', signin2: '登录后选择', chosen: '已更换为：{name}',
    bought: '已购买：{name}', e_poor: '金币不足', e_busy: '操作过快，请稍后再试', e_net: '连接失败，请重试', owned: '已拥有', wearing: '穿戴中', prize: '冠军之路奖励',
    series: '围炉系列', refHow: '邀请新玩家即可解锁这些套装：朋友通过你的链接注册并完成一局对战，即计为邀请 1 人。', refCode: '邀请码', refCount: '已邀请人数：', refCopy: '复制邀请链接', refCopied: '已复制。朋友通过此链接登录并完成一局对战，即计为邀请 1 人', refHand: '无法自动复制，请手动复制：{link}',
    tier: '邀请 {n} 人', tierOpen: '已解锁', tierLeft: '{have}/{n}', needN: '{n} 人', more: '再邀请 {n} 人',
  },
  en: {
    shop: 'Shop', back: 'Back', animal: 'Animals', fit: 'Outfits',
    buy: 'Buy', wear: 'Wear', off: 'Take off', signin: 'Sign in to buy', short: 'Need {n} more', coins: 'coins',
    choose: 'Choose', using: 'In use', signin2: 'Sign in to choose', chosen: 'Now playing as {name}',
    bought: 'Bought: {name}', e_poor: 'Not enough coins', e_busy: 'Too fast. Try again in a moment.', e_net: 'No connection. Try again.', owned: 'Owned', wearing: 'Wearing', prize: "Champion's Road prize",
    series: 'Hearthside Series', refHow: 'Invite new players to unlock these outfits. A friend counts once they sign up through your link and finish a match.', refCode: 'Invite code', refCount: 'Players invited: ', refCopy: 'Copy invite link', refCopied: 'Copied. A friend counts once they sign in through this link and finish one match.', refHand: "Couldn't copy automatically. Copy it manually: {link}",
    tier: 'Invite {n}', tierOpen: 'Unlocked', tierLeft: '{have}/{n}', needN: '{n}', more: 'Invite {n} more',
  },
};
// the leaves of the board: the animals, the outfits on sale, and (once its pictures are in) the invite series
const leavesOf = (series) => ['animal', ...KINDS, ...(series ? ['series'] : [])];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// the strip of small pictures (img/shop-icons.png): ten squares in a row
const ICON = { coin: 0, coins: 1, lock: 2, tick: 3, hanger: 4, lampOn: 5, lampOff: 6, star: 7, glass: 8, letter: 9 };
export const shopIcon = (name, cls = '') => `<i class="sico${cls ? ' ' + cls : ''}" style="--k:${ICON[name] ?? 0}" aria-hidden="true"></i>`;

// animals: [{ key }] in the game's order · animalName(k) · choose(k): I am animal k from now on
export function createShop({ host, lang, icon, sound = () => {}, toast = () => {}, account, fighter, figure, animals = [], animalName = (k) => String(k), choose = () => {}, fmt = (n) => String(n) }) {
  const w = (k, vars) => { let s = (WORDS[lang()] || WORDS.en)[k] ?? WORDS.en[k]; if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, b); return s; };
  const nameOf = (id) => (NAMES[lang()] || NAMES.en)[id] || NAMES.en[id] || id;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root) => root.querySelector(sel);
  // start a one-shot animation over again, even while it is still running
  const again = (el, cls) => { if (!el || reduced.matches) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

  let dlg = null;
  let items = [];            // [{ id, kind, price }] as the server lists them
  let coins = null;          // my purse (null: a guest)
  let own = new Set();
  let on = {};               // what I really wear
  let trying = {};           // what the animal on the stage has on
  let tryAn = 0;             // and which animal it is
  let kind = 'animal';
  let pick = '';             // what the plank is about: a piece's id, or 'an:<k>' for an animal
  let busy = false;
  // the invite series (围炉系列, 2026-12-24): { code my invite code, n friends who count, tiers: [{ n, ids }] } or null.
  // Its outfits are never sold: a tier's are mine once enough friends I invited have signed up and finished a game
  // (site/accounts.js: SERIES). The leaf only shows once the server lists any of them (their pictures are in).
  let series = null;

  const take = (d) => {
    const had = coins;
    if (Array.isArray(d.items)) items = d.items.filter((it) => it && isItem(it.id) && KINDS.includes(it.kind));
    if ('coins' in d) coins = Number.isFinite(d.coins) ? d.coins : null;
    if (Array.isArray(d.own)) own = new Set(d.own);
    if (d.on && typeof d.on === 'object') on = { ...d.on };
    if ('series' in d || Array.isArray(d.items)) series = d.series && typeof d.series === 'object' && /^[A-Z0-9]{8}$/.test(String(d.series.code || '')) && Array.isArray(d.series.tiers) ? { code: d.series.code, n: Math.max(0, Number(d.series.n) || 0), tiers: d.series.tiers.filter((x) => x && Number.isInteger(x.n) && Array.isArray(x.ids)) } : series;
    if (!items.some((it) => it.series)) series = null;
    if (kind === 'series' && !series) kind = 'fit';
    if (account && coins !== null) account.purse({ coins, wear: on });
    return had !== null && coins !== null && had !== coins;
  };
  const anOf = (id) => (typeof id === 'string' && id.startsWith('an:') ? Number(id.slice(3)) : -1);

  function tileHTML(it) {
    const mine = own.has(it.id), worn = on[it.kind] === it.id;
    // the Champion's Road prize (price null) is never sold: its tag is the champion's badge, not a price
    const prize = it.price === null && !it.series;
    const dear = coins !== null && !mine && it.price !== null && coins < it.price;
    // an invite outfit not yet mine: a lock and how many friends its tier asks for
    const tag = worn ? `${shopIcon('hanger')}<span class="sr">${esc(w('wearing'))}</span>` : mine ? `${shopIcon('tick')}<span class="sr">${esc(w('owned'))}</span>` : it.series ? `${shopIcon('lock')}<small>${esc(w('needN', { n: it.need }))}</small><span class="sr">${esc(w('tier', { n: it.need }))}</span>` : prize ? `<img class="shop-prize" src="/img/champ-badge.png?v=2" alt="" draggable="false"><span class="sr">${esc(w('prize'))}</span>` : `${shopIcon(dear ? 'lock' : 'coin')}<b class="num">${fmt(it.price)}</b>`;
    return `<button class="shop-tile fit${prize ? ' prize' : ''}${it.series ? ' ref' : ''}${mine ? ' mine' : ''}${worn ? ' worn' : ''}${dear ? ' dear' : ''}" type="button" role="option" data-id="${it.id}" aria-selected="${pick === it.id}" aria-label="${esc(nameOf(it.id))}"><span class="shop-pic" data-pic="${it.id}"></span><span class="shop-tag">${tag}</span></button>`;
  }
  function animalHTML(a, k) {
    const mine = coins !== null && fighter() === k;
    return `<button class="shop-tile an${mine ? ' worn' : ''}" type="button" role="option" data-id="an:${k}" aria-selected="${pick === `an:${k}`}" aria-label="${esc(animalName(k))}"><span class="shop-pic" style="background-image:url('/img/boxer-${esc(a.key)}.png?v=3')"></span><span class="shop-tag">${mine ? shopIcon('hanger') : ''}<small>${esc(animalName(k))}</small></span></button>`;
  }
  function plankHTML() {
    const none = '<p class="shop-name">&nbsp;</p>';
    if (!pick) return none;
    const k = anOf(pick);
    if (k >= 0) {
      let key;
      if (coins === null) key = `<button class="btn small gold shop-act" type="button" data-do="signin">${esc(w('signin2'))}</button>`;
      else if (fighter() === k) key = `<button class="btn small shop-act" type="button" disabled>${esc(w('using'))}</button>`;
      else key = `<button class="btn small gold shop-act" type="button" data-do="choose">${esc(w('choose'))}</button>`;
      return `<p class="shop-name">${esc(animalName(k))}</p>${key}`;
    }
    const it = items.find((x) => x.id === pick);
    if (!it) return none;
    const mine = own.has(it.id), worn = on[it.kind] === it.id;
    let key;
    if (it.series && !mine) key = `<button class="btn small shop-act" type="button" disabled>${esc(w('more', { n: Math.max(1, it.need - (series ? series.n : 0)) }))}</button>`;
    else if (it.price === null && !mine) key = `<button class="btn small shop-act" type="button" disabled>${esc(w('prize'))}</button>`;
    else if (coins === null) key = `<button class="btn small gold shop-act" type="button" data-do="signin">${esc(w('signin'))}</button>`;
    else if (worn) key = `<button class="btn small alt shop-act" type="button" data-do="off">${esc(w('off'))}</button>`;
    else if (mine) key = `<button class="btn small game shop-act" type="button" data-do="wear">${esc(w('wear'))}</button>`;
    else if (coins < it.price) key = `<button class="btn small shop-act" type="button" disabled>${esc(w('short', { n: fmt(it.price - coins) }))}</button>`;
    else key = `<button class="btn small gold shop-act" type="button" data-do="buy">${esc(w('buy'))}${shopIcon('coin')}<b class="num">${fmt(it.price)}</b></button>`;
    return `<p class="shop-name">${esc(nameOf(it.id))}</p>${key}`;
  }
  // the series leaf: my invite code and the key that copies its link along the top, then each tier under a line that
  // says how many friends it asks for and how far I have got (2/3), or that it is open
  function seriesHTML() {
    const top = `<p class="shop-how">${esc(w('refHow'))}</p><div class="shop-ref"><div class="ref-ids"><p class="ref-code"><small>${esc(w('refCode'))}</small><b class="num" translate="no">${esc(series.code)}</b></p><p class="ref-count">${esc(w('refCount'))}<b class="num">${fmt(series.n)}</b></p></div><button class="btn small gold shop-act" type="button" data-do="copyref">${esc(w('refCopy'))}</button></div>`;
    return top + series.tiers.map((tr) => {
      const open = series.n >= tr.n;
      const row = `<p class="shop-tier${open ? ' open' : ''}"><span>${esc(w('tier', { n: tr.n }))}</span><b class="num">${open ? `${shopIcon('tick')}<span>${esc(w('tierOpen'))}</span>` : esc(w('tierLeft', { have: Math.min(series.n, tr.n), n: tr.n }))}</b></p>`;
      return row + tr.ids.map((id) => items.find((it) => it.id === id)).filter(Boolean).map(tileHTML).join('');
    }).join('');
  }
  const refLink = () => `${location.origin}/?i=${series ? series.code : ''}`;
  async function copyRef() {
    if (!series) return;
    const link = refLink();
    // a phone's own share sheet where there is one (as the game's other share keys do); the clipboard anywhere else
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ url: link }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(link); sound('select'); toast(w('refCopied'), 3600); } catch { toast(w('refHand', { link }), 6000); }
  }
  const meHTML = () => figure(tryAn, trying);

  function paintGrid() {
    const grid = $('.shop-grid', dlg);
    grid.dataset.leaf = kind;
    if (kind === 'animal') { grid.innerHTML = animals.map(animalHTML).join(''); return; }
    if (kind === 'series' && series) grid.innerHTML = seriesHTML();
    else grid.innerHTML = items.filter((it) => it.kind === kind && !it.series).map(tileHTML).join('');
    // each outfit on the animal that stands on the stage
    for (const el of grid.querySelectorAll('[data-pic]')) iconOf(el.dataset.pic, tryAn).then((url) => { if (url && el.isConnected) el.style.backgroundImage = `url("${url}")`; });
  }
  function paint() {
    if (!dlg) return;
    dlg.lang = lang() === 'zh' ? 'zh-Hans' : 'en';
    $('.shop-title', dlg).textContent = w('shop');
    $('.shop-back span', dlg).textContent = w('back');
    $('.shop-purse', dlg).innerHTML = coins === null ? '' : `${shopIcon('coins')}<b class="num">${fmt(coins)}</b><span class="sr">${esc(w('coins'))}</span>`;
    const leaves = leavesOf(!!series);
    $('.shop-tabs', dlg).style.setProperty('--n', String(leaves.length));
    $('.shop-tabs', dlg).innerHTML = leaves.map((k) => `<button type="button" role="tab" data-kind="${k}" aria-selected="${k === kind}">${esc(w(k))}</button>`).join('');
    paintGrid();
    $('.shop-plank', dlg).innerHTML = plankHTML();
    $('.shop-me', dlg).innerHTML = meHTML();
  }
  const paintMe = () => { if (dlg) $('.shop-me', dlg).innerHTML = meHTML(); };

  async function act(what) {
    if (busy || (!pick && what !== 'copyref')) return;
    if (what === 'signin') { close(true); account.show(); return; }
    if (what === 'copyref') { copyRef(); return; }
    if (what === 'choose') {
      const k = anOf(pick);
      if (k < 0 || coins === null) return;
      choose(k);
      tryAn = k;
      sound('win');
      toast(w('chosen', { name: animalName(k) }), 2200);
      paint();
      again($('.shop-me', dlg), 'cheer');
      return;
    }
    const it = items.find((x) => x.id === pick);
    if (!it) return;
    busy = true;
    let d;
    try {
      const res = await fetch('/auth/shop', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(what === 'off' ? { do: 'off', kind: it.kind } : { do: what, id: it.id }) });
      d = { ok: res.ok, status: res.status, ...(await res.json().catch(() => ({}))) };
    } catch { d = { ok: false, error: 'net' }; }
    busy = false;
    if (!dlg) return;
    if (d.status === 401) { coins = null; paint(); return; }
    const spent = take(d);
    if (d.ok) {
      trying = { ...on };
      sound(what === 'buy' ? 'win' : 'select');
      if (what === 'buy') toast(w('bought', { name: nameOf(it.id) }), 2200);
    } else {
      sound('wrong');
      toast(w(d.error === 'poor' ? 'e_poor' : d.error === 'busy' ? 'e_busy' : 'e_net'), 2600);
    }
    paint();
    if (d.ok) again($('.shop-me', dlg), what === 'buy' ? 'cheer' : 'pop');
    if (spent) again($('.shop-purse', dlg), 'bump');
  }

  // now: at once (the dialog was shut by Esc, or something else is about to take the screen)
  function close(now = false) {
    if (!dlg) return;
    const d = dlg;
    dlg = null;
    const done = () => { if (d.open) d.close(); d.remove(); };
    if (now || reduced.matches || !d.open) { done(); return; }
    d.classList.add('leaving');
    setTimeout(done, 140);
  }
  async function show(start = '') {
    if (!account.user()) return;      // the signed-in only: the app sends a guest to the sign-in sheet instead
    if (dlg) return;
    dlg = document.createElement('dialog');
    dlg.className = 'shop';
    dlg.setAttribute('aria-labelledby', 'shop-title');
    dlg.innerHTML = `<div class="shop-in">
      <header class="shop-top">
        <button class="shop-back" type="button">${icon('back', 16)}<span></span></button>
        <h2 class="shop-title" id="shop-title"></h2>
        <p class="shop-purse"></p>
      </header>
      <div class="shop-floor" aria-hidden="true"><div class="shop-set">
        <img class="shop-keeper" src="/img/shop-keeper.png?v=1" alt="" width="276" height="284" draggable="false">
        <img class="shop-mirror" src="/img/shop-mirror.png?v=1" alt="" width="180" height="305" draggable="false">
        <div class="shop-stand"><img class="shop-stage" src="/img/shop-stage.png?v=1" alt="" width="288" height="168" draggable="false"><div class="shop-me"></div></div>
      </div></div>
      <div class="shop-wall">
        <div class="shop-board"><div class="shop-tabs" role="tablist"></div><div class="shop-grid" role="listbox"></div></div>
        <div class="shop-plank"></div>
      </div>
    </div>`;
    if (start) kind = start;          // opened on one leaf (the menu's invite bubble opens the series)
    host().append(dlg);
    trying = { ...on };
    tryAn = fighter();
    pick = '';
    paint();
    const mine = dlg;
    $('.shop-back', dlg).addEventListener('click', () => { sound('back'); close(); });
    dlg.addEventListener('close', () => { if (dlg === mine) close(true); });
    dlg.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-kind]');
      if (tab) {
        if (tab.dataset.kind === kind) return;
        kind = tab.dataset.kind;
        pick = '';
        sound('tick');
        paint();
        again($('.shop-grid', dlg), 'swap');
        return;
      }
      const tile = e.target.closest('.shop-tile');
      if (tile) {
        const id = tile.dataset.id;
        const k = anOf(id);
        if (k >= 0) { pick = id; tryAn = k; }
        // a second press on what is being tried takes it off the stage again
        else if (pick === id && trying[kindOf(id)] === id && on[kindOf(id)] !== id) { delete trying[kindOf(id)]; if (on[kindOf(id)]) trying[kindOf(id)] = on[kindOf(id)]; pick = ''; }
        else { pick = id; trying[kindOf(id)] = id; }
        sound('tick');
        for (const el of dlg.querySelectorAll('.shop-tile')) el.setAttribute('aria-selected', String(el.dataset.id === pick));
        $('.shop-plank', dlg).innerHTML = plankHTML();
        paintMe();
        again($('.shop-me', dlg), 'pop');
        return;
      }
      const key = e.target.closest('.shop-act[data-do]');
      if (key) act(key.dataset.do);
    });
    dlg.showModal();
    sound('select');
    try {
      const res = await fetch('/auth/shop', { cache: 'no-store', credentials: 'same-origin' });
      const d = await res.json();
      if (dlg !== mine) return;
      take(d);
      trying = { ...on };
      paint();
    } catch { if (dlg === mine) toast(w('e_net'), 2600); }
  }

  return {
    show,
    close: () => close(true),
    isOpen: () => !!dlg,
    refresh() { if (dlg) paint(); },
    words: (k) => w(k),
  };
}
