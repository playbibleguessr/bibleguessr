// The shop (2026-12-16): the loft over the hall where the tortoise keeps the outfits.
//
// What is sold is whole outfits, one worn at a time (the loose hats, gloves, capes, scarves and belts of the first
// make looked stuck on and were withdrawn the same day; wardrobe.js). An outfit's tile shows the animal I am trying
// things on as, already wearing it.
//
// One room over the whole screen. On the floor the tortoise stands at his counter, the mirror beside him, and my
// animal on the fitting stage, trying things on; on the wall hangs the board with what there is; under it the plank
// names what I have on and carries the key that takes it off. The purse is at the top.
//
// One press does it (2026-12-28, the user's wish): an animal or an outfit of mine is on at once; an outfit I could buy
// opens a small window that asks; one I cannot pay for, or that is never sold, is only tried on, and a line at the
// foot of the screen says what is missing. Coins come from playing only (site/accounts.js): nothing here is sold for money. Everything is
// a look and changes nothing in a game.
//
// The board's first leaf is the animals (2026-12-16, the user's wish): which of the sixteen I am, everywhere, once I
// am signed in. They cost nothing. A guest is whichever animal the lot gave them and wears nothing.
//
// The server owns the list, the prices, my purse and my wardrobe (GET and POST /auth/shop); the pictures and the
// names are in wardrobe.js. What I put on shows at once and the server is told; if it says no, the old clothes are back.
import { KINDS, NAMES, isItem, iconOf } from '/bible/wardrobe.js';

const WORDS = {
  zh: {
    shop: '商店', back: '返回', animal: '动物', fit: '套装',
    buy: '购买', no: '取消', ask: '购买「{name}」？', off: '脱下', signin: '登录后购买', short: '还差 {n}', coins: '金币', signin2: '登录后选择',
    bought: '已购买：{name}', e_poor: '金币不足', e_short: '金币不足，还差 {n}', e_more: '再邀请 {n} 人即可解锁', e_prize: '通关冠军之路即可获得', e_busy: '操作过快，请稍后再试', e_net: '连接失败，请重试', owned: '已拥有', wearing: '穿戴中', prize: '冠军之路奖励',
    series: '围炉系列', refHow: '邀请新玩家即可解锁这些套装：朋友通过你的链接注册并完成一局对战，即计为邀请 1 人。', refCode: '邀请码', refCount: '已邀请人数：', refCopy: '复制邀请链接', refCopied: '已复制。朋友通过此链接登录并完成一局对战，即计为邀请 1 人', refHand: '无法自动复制，请手动复制：{link}',
    tier: '邀请 {n} 人', tierOpen: '已解锁', tierLeft: '{have}/{n}', needN: '{n} 人', more: '再邀请 {n} 人',
  },
  en: {
    shop: 'Shop', back: 'Back', animal: 'Animals', fit: 'Outfits',
    buy: 'Buy', no: 'Cancel', ask: 'Buy {name}?', off: 'Take off', signin: 'Sign in to buy', short: 'Need {n} more', coins: 'coins', signin2: 'Sign in to choose',
    bought: 'Bought: {name}', e_poor: 'Not enough coins', e_short: 'Not enough coins. You need {n} more.', e_more: 'Invite {n} more to unlock', e_prize: "Complete Champion's Road to unlock", e_busy: 'Too fast. Try again in a moment.', e_net: 'No connection. Try again.', owned: 'Owned', wearing: 'Wearing', prize: "Champion's Road prize",
    series: 'Hearthside Series', refHow: 'Invite new players to unlock these outfits. A friend counts once they sign up through your link and finish a match.', refCode: 'Invite code', refCount: 'Players invited: ', refCopy: 'Copy invite link', refCopied: 'Copied. A friend counts once they sign in through this link and finish one match.', refHand: "Couldn't copy automatically. Copy it manually: {link}",
    tier: 'Invite {n}', tierOpen: 'Unlocked', tierLeft: '{have}/{n}', needN: '{n}', more: 'Invite {n} more',
  },
};
// the leaves of the board: the animals, the outfits on sale, and (once its pictures are in) the invite series
const FIT = KINDS[0];      // one thing is worn at a time: an outfit
const leavesOf = (series) => ['animal', ...KINDS, ...(series ? ['series'] : [])];
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
// the strip of small pictures (img/shop-icons.png): ten squares in a row
const ICON = { coin: 0, coins: 1, lock: 2, tick: 3, hanger: 4, lampOn: 5, lampOff: 6, star: 7, glass: 8, letter: 9 };
export const shopIcon = (name, cls = '') => `<i class="sico${cls ? ' ' + cls : ''}" style="--k:${ICON[name] ?? 0}" aria-hidden="true"></i>`;

// animals: [{ key }] in the game's order · animalName(k) · choose(k): I am animal k from now on
export function createShop({ host, lang, icon, sound = () => {}, toast: tell = () => {}, account, fighter, figure, animals = [], animalName = (k) => String(k), choose = () => {}, fmt = (n) => String(n) }) {
  // one line at a time: pressing through the outfits I cannot pay for must not pile them up
  const toast = (text, ms) => { for (const el of document.querySelectorAll('.toasts > .toast')) el.remove(); tell(text, ms); };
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
  let on = {};               // what I wear (shown the moment it is pressed)
  let real = {};             // and what the server last said I wear
  let trying = {};           // what the animal on the stage has on
  let tryAn = 0;             // and which animal it is
  let kind = 'animal';
  let pick = '';             // what the plank is about: a piece's id, or 'an:<k>' for an animal
  let ask = null;            // the small window that asks before buying
  let buying = false;
  let line = Promise.resolve();      // what the server is told goes one after another, so the last press wins
  let turns = 0;             // counts the changes of clothes: one overtaken by a later press is not sent
  // the invite series (围炉系列, 2026-12-24): { code my invite code, n friends who count, tiers: [{ n, ids }] } or null.
  // Its outfits are never sold: a tier's are mine once enough friends I invited have signed up and finished a game
  // (site/accounts.js: SERIES). The leaf only shows once the server lists any of them (their pictures are in).
  let series = null;

  // d: what the server says I have. keep: I have changed again since it was asked, so what is worn stays as pressed
  const take = (d, keep = false) => {
    const had = coins;
    if (Array.isArray(d.items)) items = d.items.filter((it) => it && isItem(it.id) && KINDS.includes(it.kind));
    if ('coins' in d) coins = Number.isFinite(d.coins) ? d.coins : null;
    if (Array.isArray(d.own)) own = new Set(d.own);
    if (d.on && typeof d.on === 'object') { real = { ...d.on }; if (!keep) on = { ...real }; }
    if ('series' in d || Array.isArray(d.items)) series = d.series && typeof d.series === 'object' && /^[A-Z0-9]{8}$/.test(String(d.series.code || '')) && Array.isArray(d.series.tiers) ? { code: d.series.code, n: Math.max(0, Number(d.series.n) || 0), tiers: d.series.tiers.filter((x) => x && Number.isInteger(x.n) && Array.isArray(x.ids)) } : series;
    if (!items.some((it) => it.series)) series = null;
    if (kind === 'series' && !series) kind = 'fit';
    if (account && coins !== null) account.purse({ coins, wear: on });
    return had !== null && coins !== null && had !== coins;
  };
  const anOf = (id) => (typeof id === 'string' && id.startsWith('an:') ? Number(id.slice(3)) : -1);

  // how a tile stands: is it mine, is it on, is it beyond my purse, and the tag under its picture
  function stateOf(it) {
    const mine = own.has(it.id), worn = on[it.kind] === it.id;
    // the Champion's Road prize (price null) is never sold: its tag is the champion's badge, not a price
    const prize = it.price === null && !it.series;
    const dear = coins !== null && !mine && it.price !== null && coins < it.price;
    // an invite outfit not yet mine: a lock and how many friends its tier asks for
    const tag = worn ? `${shopIcon('hanger')}<span class="sr">${esc(w('wearing'))}</span>` : mine ? `${shopIcon('tick')}<span class="sr">${esc(w('owned'))}</span>` : it.series ? `${shopIcon('lock')}<small>${esc(w('needN', { n: it.need }))}</small><span class="sr">${esc(w('tier', { n: it.need }))}</span>` : prize ? `<img class="shop-prize" src="/img/champ-badge.png?v=2" alt="" draggable="false"><span class="sr">${esc(w('prize'))}</span>` : `${shopIcon(dear ? 'lock' : 'coin')}<b class="num">${fmt(it.price)}</b>`;
    return { mine, worn, dear, prize, tag };
  }
  function tileHTML(it) {
    const { mine, worn, dear, prize, tag } = stateOf(it);
    return `<button class="shop-tile fit${prize ? ' prize' : ''}${it.series ? ' ref' : ''}${mine ? ' mine' : ''}${worn ? ' worn' : ''}${dear ? ' dear' : ''}" type="button" role="option" data-id="${it.id}" aria-selected="${pick === it.id}" aria-label="${esc(nameOf(it.id))}"><span class="shop-pic" data-pic="${it.id}"></span><span class="shop-tag">${tag}</span></button>`;
  }
  const isMe = (k) => coins !== null && fighter() === k;
  const animalTag = (k) => `${isMe(k) ? shopIcon('hanger') : ''}<small>${esc(animalName(k))}</small>`;
  const animalHTML = (a, k) => `<button class="shop-tile an${isMe(k) ? ' worn' : ''}" type="button" role="option" data-id="an:${k}" aria-selected="${pick === `an:${k}`}" aria-label="${esc(animalName(k))}"><span class="shop-pic" style="background-image:url('/img/boxer-${esc(a.key)}.png?v=3')"></span><span class="shop-tag">${animalTag(k)}</span></button>`;
  const moreOf = (it) => Math.max(1, it.need - (series ? series.n : 0));
  function plankHTML() {
    const none = '<p class="shop-name">&nbsp;</p>';
    if (!pick) return none;
    const k = anOf(pick);
    const it = k < 0 ? items.find((x) => x.id === pick) : null;
    if (k < 0 && !it) return none;
    let key = '';
    if (coins === null) key = `<button class="btn small gold shop-act" type="button" data-do="signin">${esc(w(it ? 'signin' : 'signin2'))}</button>`;
    else if (it) {
      const { mine, worn, dear, prize } = stateOf(it);
      const lacks = (word) => `<button class="btn small shop-act" type="button" disabled>${esc(word)}</button>`;
      if (worn) key = `<button class="btn small alt shop-act" type="button" data-do="off">${esc(w('off'))}</button>`;
      else if (mine) key = '';
      else if (it.series) key = lacks(w('more', { n: moreOf(it) }));
      else if (prize) key = lacks(w('prize'));
      else if (dear) key = lacks(w('short', { n: fmt(it.price - coins) }));
    }
    return `<p class="shop-name">${esc(it ? nameOf(it.id) : animalName(k))}</p>${key}`;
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
  const purseHTML = () => (coins === null ? '' : `${shopIcon('coins')}<b class="num">${fmt(coins)}</b><span class="sr">${esc(w('coins'))}</span>`);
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
    paintPurse();
    const leaves = leavesOf(!!series);
    $('.shop-tabs', dlg).style.setProperty('--n', String(leaves.length));
    $('.shop-tabs', dlg).innerHTML = leaves.map((k) => `<button type="button" role="tab" data-kind="${k}" aria-selected="${k === kind}">${esc(w(k))}</button>`).join('');
    paintGrid();
    $('.shop-plank', dlg).innerHTML = plankHTML();
    $('.shop-me', dlg).innerHTML = meHTML();
  }
  let pursed = '';
  function paintPurse() { pursed = purseHTML(); const el = $('.shop-purse', dlg); el.classList.remove('bump'); el.innerHTML = pursed; }
  const paintMe = () => { if (dlg) $('.shop-me', dlg).innerHTML = meHTML(); };
  // the tiles as they now stand, without hanging the board again (no picture blinks, the scroll and the focus stay)
  function mark() {
    if (!dlg) return;
    for (const el of dlg.querySelectorAll('.shop-tile')) {
      const id = el.dataset.id, k = anOf(id);
      const it = k < 0 ? items.find((x) => x.id === id) : null;
      if (k < 0 && !it) continue;
      const st = it ? stateOf(it) : { worn: isMe(k), mine: false, dear: false, tag: animalTag(k) };
      for (const c of ['mine', 'worn', 'dear']) el.classList.toggle(c, st[c]);
      el.setAttribute('aria-selected', String(id === pick));
      $('.shop-tag', el).innerHTML = st.tag;
    }
    if (pursed !== purseHTML()) paintPurse();      // written again only when it changed: its flash must not play at every press
    $('.shop-plank', dlg).innerHTML = plankHTML();
  }
  // the stage, the plank and the red frame go back to what I really have on
  function rest() {
    trying = { ...on };
    tryAn = fighter();
    pick = kind === 'animal' ? `an:${tryAn}` : on[FIT] || '';
  }
  const showNow = (move) => { mark(); paintMe(); if (dlg) again($('.shop-me', dlg), move); };

  async function post(body) {
    try {
      const res = await fetch('/auth/shop', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
      return { ok: res.ok, status: res.status, ...(await res.json().catch(() => ({}))) };
    } catch { return { ok: false, status: 0, error: 'net' }; }
  }
  // the server's answer, taken in; true when it said yes. The room may have been left meanwhile: it still counts.
  function settle(d, keep) {
    if (d.status === 401) { coins = null; on = { ...real }; if (dlg) { rest(); paint(); } return false; }
    const spent = take(d, keep);
    if (!d.ok) {
      if (!keep) { on = { ...real }; if (coins !== null) account.purse({ coins, wear: on }); }
      sound('wrong');
      toast(w(d.error === 'poor' ? 'e_poor' : d.error === 'busy' ? 'e_busy' : 'e_net'), 2600);
    }
    if (spent && dlg) { mark(); again($('.shop-purse', dlg), 'bump'); }
    return !!d.ok;
  }
  // put on outfit `id` ('' takes off what is worn): seen at once, and the server is told
  function dress(id) {
    const turn = ++turns;
    on = { ...on };
    if (id) on[FIT] = id; else delete on[FIT];
    rest();
    sound('select');
    showNow('pop');
    line = line.then(async () => {
      if (turn !== turns) return;      // something else was pressed since: only the last one is sent
      const d = await post(id ? { do: 'wear', id } : { do: 'off', kind: FIT });
      const keep = turn !== turns;
      if (!settle(d, keep) && !keep && dlg && !ask) { rest(); showNow('pop'); }
    }).catch(() => {});
  }
  function buy(it) {
    buying = true;
    const turn = ++turns;
    line = line.then(async () => {
      const ok = settle(await post({ do: 'buy', id: it.id }), turn !== turns);
      buying = false;
      if (ok) { sound('win'); toast(w('bought', { name: nameOf(it.id) }), 2200); }
      if (dlg) { rest(); showNow(ok ? 'cheer' : 'pop'); }
    }).catch(() => { buying = false; });
  }
  // The small window that asks before coins are spent: my animal in the outfit, its name, and two keys. It lies over
  // the shop; Esc, a press beside it, or 取消 puts it away and nothing is bought.
  function offer(it) {
    const box = document.createElement('dialog');
    const at = performance.now();
    const early = () => performance.now() - at < 350;      // the second half of a double press must not buy, nor shut it
    box.className = 'shop-ask';
    box.setAttribute('aria-labelledby', 'shop-ask-h');
    box.innerHTML = `<div class="shop-ask-in"><span class="shop-pic"></span><p class="shop-ask-h" id="shop-ask-h">${esc(w('ask', { name: nameOf(it.id) }))}</p><div class="shop-ask-keys"><button class="btn small alt" type="button" data-no>${esc(w('no'))}</button><button class="btn small gold shop-pay" type="button" data-yes>${esc(w('buy'))}${shopIcon('coin')}<b class="num">${fmt(it.price)}</b></button></div></div>`;
    iconOf(it.id, tryAn).then((url) => { if (url) $('.shop-pic', box).style.backgroundImage = `url("${url}")`; });
    let yes = false;
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      if (early()) return;
      if (e.target.closest('[data-yes]')) { yes = true; box.close(); }
      else if (e.target === box || e.target.closest('[data-no]')) { sound('back'); box.close(); }
    });
    // Esc shuts this window only: a browser may otherwise put the shop away along with it
    box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); sound('back'); box.close(); } });
    box.addEventListener('close', () => {
      if (ask === box) ask = null;
      box.remove();
      if (yes) buy(it); else if (dlg) { rest(); showNow('pop'); }
    });
    ask = box;
    dlg.append(box);
    box.showModal();
    $('[data-yes]', box).focus();
  }
  // a tile was pressed
  function press(id) {
    if (buying) return;
    const k = anOf(id);
    if (coins === null) { pick = id; if (k >= 0) tryAn = k; else trying = { [FIT]: id }; sound('tick'); showNow('pop'); return; }
    if (k >= 0) {
      if (fighter() === k) { rest(); sound('tick'); showNow('pop'); return; }
      choose(k);
      rest();
      sound('select');
      showNow('cheer');
      return;
    }
    const it = items.find((x) => x.id === id);
    if (!it) return;
    if (on[FIT] === id) { rest(); sound('tick'); showNow('pop'); return; }
    if (own.has(id)) { dress(id); return; }
    // not mine: it is tried on, and I am asked, or told what is missing
    pick = id;
    trying = { ...on, [FIT]: id };
    showNow('pop');
    if (it.price !== null && coins >= it.price) { sound('tick'); offer(it); return; }
    sound('wrong');
    toast(it.series ? w('e_more', { n: moreOf(it) }) : it.price === null ? w('e_prize') : w('e_short', { n: fmt(it.price - coins) }), 2600);
  }
  function act(what) {
    if (what === 'signin') { close(true); account.show(); return; }
    if (what === 'copyref') { copyRef(); return; }
    if (what === 'off' && !buying) dress('');
  }

  // now: at once (the dialog was shut by Esc, or something else is about to take the screen)
  function close(now = false) {
    if (!dlg) return;
    const d = dlg;
    dlg = null;
    if (ask) { const a = ask; ask = null; a.close(); }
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
    if (account.coins() !== null) coins = account.coins();
    rest();
    paint();
    const mine = dlg;
    $('.shop-back', dlg).addEventListener('click', () => { sound('back'); close(); });
    dlg.addEventListener('close', () => { if (dlg === mine) close(true); });
    dlg.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-kind]');
      if (tab) {
        if (tab.dataset.kind === kind) return;
        kind = tab.dataset.kind;
        rest();
        sound('tick');
        paint();
        again($('.shop-grid', dlg), 'swap');
        return;
      }
      const tile = e.target.closest('.shop-tile');
      if (tile) {
        press(tile.dataset.id);
        return;
      }
      const key = e.target.closest('.shop-act[data-do]');
      if (key) act(key.dataset.do);
    });
    dlg.showModal();
    sound('select');
    const was = turns;
    try {
      const res = await fetch('/auth/shop', { cache: 'no-store', credentials: 'same-origin' });
      const d = await res.json();
      if (dlg !== mine) return;
      take(d, turns !== was);      // something was put on while this was on its way: that stays
      if (!ask) rest();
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
