// ---------- the account: signing in, signing out, deleting it (2026-12-16) ----------
// One key in the bar (app.js paints it: 「登录」, or my animal and name once I am in) opens a sheet of letter paper,
// the same sheet as the letter and the questions (papers.js, .paper in skin.css):
//   not signed in   a tick (13 or older, and the terms), then Google, Discord, or a code sent to an email address
//   signed in       my profile: my animal and name, level, play time, and my numbers solo beside brawl (the server
//                   keeps them: GET /auth/stats); under them how I signed in, sign out, delete the account
// The server does the work (accounts.js on the server, everything under /auth/). Which ways it offers comes with
// GET /bible/links; with none set up there the key is never shown.
// Google and Discord are whole-page trips: the page comes back as /?signin=ok (or fail, denied, age, off, busy),
// which is read once here and taken out of the address.
// My name and animal: what the account holds wins over what this browser remembers; an account that holds none yet
// is given this browser's. After that every change here is sent on (sync).

import { champBadge } from '/js/arcade.js';

const WORDS = {
  en: {
    in: 'Sign in', me: 'Profile', close: 'Close',
    lv: 'Level', time: 'Play time', solo: 'Solo', brawl: 'Multi', acc: 'Accuracy', sec: 'Avg. time', book: 'Correct books', exact: 'Correct verses',
    solo_sub: "Solo + Champion's Road", brawl_sub: 'Brawl + Team Duel + Battle Royale', road: "Champion's Road",
    games: 'Games', wins: 'Wins', t_h: '{h} h {m} min', t_m: '{m} min', s: 's', up: 'Level {n} reached', earned: '+{n} coins',
    tab_me: 'Stats', tab_fr: 'Friends', my_fr: 'My friends', mycode: 'My friend code', copy: 'Copy', copied: 'Copied', code_ph: 'Friend code or name', add: 'Add',
    asks: 'Requests', accept: 'Accept', decline: 'Decline', sent: 'Request pending', cancel: 'Cancel', none_fr: 'No friends yet', lvn: 'Level {n}',
    unfriend: 'Remove friend', unfriend2: 'Press again to remove', add_fr: 'Add friend', acc_fr: 'Accept request', is_fr: 'Friends', f_sent: 'Request sent', f_friends: 'You are now friends', f_self: "That's you",
    f_none: 'No player found with that friend code or name', f_code: 'Enter a friend code or name', f_full: 'Your friends list is full', f_theirs: 'Their friends list is full', f_gone: 'That request is no longer available',
    agree_a: "I'm 13 or older and agree to the ", agree_b: ' and the ', agree_c: '', terms: 'Terms', privacy: 'Privacy Policy',
    google: 'Sign in with Google', discord: 'Sign in with Discord',
    mail: 'Or use an email code', mail_ph: 'you@example.com', send: 'Send code',
    code: 'We sent a 6-digit code to {x}. It expires in 10 minutes.', enter: 'Sign in', other: 'Use a different email',
    e_agree: 'Check the box above first', e_email: 'Enter a valid email address', e_busy: 'Too many attempts. Try again in a few minutes.',
    e_send: "Couldn't send the email. Try again in a moment.", e_code: 'Incorrect code', e_expired: 'That code has expired. Request a new one.',
    e_fail: 'Something went wrong. Try again in a moment.',
    banEver: 'This account has been banned.', banTill: 'This account is banned until {d}.', banWhy: 'Reason: {w}.', banAsk: 'Questions? Write to us.',
    ok: 'Signed in', denied: 'Sign-in canceled', fail: 'Sign-in failed. Try again.',
    how: 'Signed in with', w_google: 'Google', w_discord: 'Discord', w_email: 'email',
    rename: 'Rename', name_ph: 'Your name', taken: 'That name is taken', reserved: 'Animal names are reserved for guests. Choose another name.', why_brawl: 'Sign in to play Multiplayer.', why_shop: 'Sign in to enter the shop.', why_road: "Sign in to play Champion's Road.", why_solo: 'Sign in to play Solo.', why_daily: 'Sign in to join the leaderboard and earn coins.',
    out: 'Sign out', outed: 'Signed out', del: 'Delete my account', del2: 'Press again to delete permanently. This cannot be undone.', deleted: 'Your account has been deleted',
  },
  zh: {
    in: '登录', me: '个人主页', close: '关闭',
    lv: '等级', time: '游戏时长', solo: '单人', brawl: '多人', acc: '准确率', sec: '平均用时', book: '猜对书卷', exact: '猜对经文',
    solo_sub: '单人模式 + 冠军之路', brawl_sub: '大乱斗 + 队伍对决 + 大逃杀', road: '冠军之路',
    games: '局数', wins: '胜场', t_h: '{h} 小时 {m} 分', t_m: '{m} 分钟', s: '秒', up: '升至 {n} 级', earned: '+{n} 金币',
    tab_me: '数据', tab_fr: '好友', my_fr: '我的好友', mycode: '我的好友码', copy: '复制', copied: '已复制', code_ph: '好友码或昵称', add: '添加',
    asks: '好友请求', accept: '接受', decline: '拒绝', sent: '等待对方回应', cancel: '撤回', none_fr: '暂无好友', lvn: '等级 {n}',
    unfriend: '删除好友', unfriend2: '再点一次确认删除', add_fr: '加好友', acc_fr: '接受好友请求', is_fr: '已是好友', f_sent: '请求已发送', f_friends: '你们已成为好友', f_self: '这是你自己',
    f_none: '未找到该好友码或昵称', f_code: '请输入好友码或昵称', f_full: '你的好友已满', f_theirs: '对方的好友已满', f_gone: '该请求已失效',
    agree_a: '我已满 13 岁，并同意', agree_b: '和', agree_c: '', terms: '服务条款', privacy: '隐私政策',
    google: '用 Google 登录', discord: '用 Discord 登录',
    mail: '或使用邮箱验证码', mail_ph: 'you@example.com', send: '发送验证码',
    code: '6 位验证码已发送至 {x}，10 分钟内有效。', enter: '登录', other: '更换邮箱',
    e_agree: '请先勾选上面的选项', e_email: '请输入有效的邮箱地址', e_busy: '尝试次数过多，请几分钟后再试',
    e_send: '邮件发送失败，请稍后再试', e_code: '验证码不正确', e_expired: '验证码已过期，请重新发送',
    e_fail: '操作失败，请稍后再试',
    banEver: '该账号已被封禁。', banTill: '该账号已被封禁至 {d}。', banWhy: '原因：{w}。', banAsk: '如有疑问，请写信给我们。',
    ok: '登录成功', denied: '登录已取消', fail: '登录失败，请重试',
    how: '登录方式', w_google: 'Google', w_discord: 'Discord', w_email: '邮箱',
    rename: '改名', name_ph: '你的昵称', taken: '该昵称已被使用', reserved: '动物名称仅供未登录的玩家使用，请换一个昵称', why_brawl: '登录后才能进入多人模式。', why_shop: '登录后才能进入商店。', why_road: '登录后才能挑战冠军之路。', why_solo: '登录后才能进入单人模式。', why_daily: '登录后成绩可上榜，并可领取金币。',
    out: '退出登录', outed: '已退出登录', del: '删除我的账号', del2: '再点一次将永久删除，无法恢复', deleted: '账号已删除',
  },
};
// Google's own mark, as its sign-in guidelines ask for on any button that signs in with Google
const G_MARK = '<svg class="acct-g" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';
const AGE_KEY = 'clack-bible-age13';      // the tick, remembered in this browser so it is not asked every time

// host()        where the sheet is put
// lang()        'en' | 'zh'
// icon(name,n)  the game's icons
// face(an)      { src, w, h }: the picture of animal number `an`
// local         this browser's name and animal: name(), an(), label() (the name shown: mine, or my animal's), take({ name, an })
// room()        'room-1234' when I am in a room (so a trip to Google comes back to it), else ''
// onChange()    I signed in or out, or what the server offers became known: the bar's key is painted again
// fmt(n)        a number as this language writes it
// animal(an)    the name of animal number `an` (a friend who has set no name goes by it)
export function createAccount({ host, lang, icon, sound = () => {}, toast = () => {}, face, local, room = () => '', onChange = () => {}, fmt = (n) => String(n), animal = () => '', figure = null, mark = () => '' }) {
  const w = (k, vars) => { let s = (WORDS[lang()] || WORDS.en)[k] ?? WORDS.en[k]; if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, b); return s; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root) => root.querySelector(sel);
  let ways = { google: false, discord: false, email: false };
  let user = null;
  let dlg = null;
  let step = 'start';       // the email part: 'start' (an address) | 'code' (the six digits)
  let email = '';
  let say = '';             // what went wrong, under the form (a key of WORDS)
  let armed = 0;            // deleting: the first click arms it for a few seconds
  let syncing = 0;
  let stats = null;         // my numbers, as GET /auth/stats last gave them (null: not known yet)
  let tab = 'me';           // which leaf of my sheet is up: 'me' (my card) | 'friends'
  let why = '';             // what the sign-in sheet was opened for ('brawl': the menu's sign; 'shop': the shop's key), said at its head
  const WHYS = ['brawl', 'shop', 'road', 'solo', 'daily'];
  let spent = '';           // the same, for the one telling (onChange) that follows a sign-in made from that sheet
  const WHY_KEY = 'bg-signin-why';      // kept for the trip to Google or Discord and back (this tab only)
  let naming = false;       // my name on my card is a field just now
  let nameNote = '';        // why the name just typed was not taken ('taken' or 'reserved'), said under it
  let book = null;          // my friends, as GET /auth/friends last gave them: { code, friends, asks, sent, max }
  let card = null;          // somebody else's page is up: { who, stats, leaf: 'me' (their numbers) | 'friends' (theirs, not mine), pals: that list once it is in }
  let asks = 0;             // how many friend requests wait for my answer (the dot on the bar's key)
  let sayGood = false;      // the line under the friend-code field is good news, not a refusal
  let coins = null;         // my purse (null: a guest, or not known yet)
  let champ = false;        // have I beaten the whole Champion's Road (the badge beside my name)
  let mycode = '';          // my friend code, which is my invite code too (the address on a shared result carries it)
  let nudge = false;        // should the menu's bubble under my coins ask me to invite players (the server decides: played once, series not all mine)
  let wear = {};            // what I have on: { fit: 'fit3' }, an outfit (the shop, wardrobe.js)

  const agreed = () => { try { return localStorage.getItem(AGE_KEY) === '1'; } catch { return false; } };
  const post = async (path, body) => {
    try {
      const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
      return { ok: res.ok, ...(await res.json().catch(() => ({}))) };
    } catch { return { ok: false, error: 'net' }; }
  };

  // ---------- how long the site is open (my profile's play time, 2026-12-19) ----------
  // The user's rule: all the time on the site counts, even standing on the menu. While I am signed in and the page can
  // be seen, the seconds are counted here and told to the server every two minutes and whenever the page is hidden or
  // left (accounts.js: tickDo, which takes no more than has really passed, so two tabs count once).
  let shown = 0;            // seconds seen and not told yet
  let shownAt = 0;          // when the stretch being counted began (0: not counting)
  function lap() {
    const t = Date.now();
    if (shownAt) shown += Math.min(t - shownAt, 600000) / 1000;
    shownAt = user && document.visibilityState === 'visible' ? t : 0;
  }
  function tellTime(leaving = false) {
    lap();
    if (!user) { shown = 0; return; }
    const s = Math.floor(shown);
    if (s < 5) return;
    shown -= s;
    fetch('/auth/tick', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ s }), credentials: 'same-origin', keepalive: leaving })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || !Number.isFinite(d.time) || !stats) return;
        stats.time = d.time;
        const el = dlg && tab === 'me' && !card && dlg.querySelector('.acct-time b');
        if (el) el.textContent = timeText(d.time);
      })
      .catch(() => {});
  }
  setInterval(() => tellTime(), 120000);
  document.addEventListener('visibilitychange', () => tellTime(document.visibilityState === 'hidden'));
  window.addEventListener('pagehide', () => tellTime(true));

  // may I go by this name? '' if so, else why not ('taken', 'reserved'); if the server cannot be asked, '' (it has
  // the last word when the name is sent, took() below)
  async function nameCheck(n) {
    try {
      const r = await fetch(`/auth/name?n=${encodeURIComponent(n)}`, { cache: 'no-store', credentials: 'same-origin' });
      const d = r.ok ? await r.json() : null;
      return d && d.free === false ? (d.why === 'reserved' ? 'reserved' : 'taken') : '';
    } catch { return ''; }
  }
  // what the server said to a change of name or animal: the account as it now is. A name someone else has (or an
  // animal's name) is refused (2026-12-18: names are one to a player): this browser goes back to the account's name.
  function took(d) {
    if (!d || !d.user || !user || d.user.id !== user.id) return;
    const asked = local.name();
    const had = user.name;
    user = d.user;
    if (user.name && user.name !== asked) local.take({ name: user.name });
    const refused = d.error === 'taken' || d.error === 'reserved';
    if (refused) { sound('wrong'); nameNote = d.error; toast(w(d.error, { n: asked }), 4200); }
    if (user.name !== had || refused) { onChange(); if (dlg && !naming) paint(); }
  }
  // I am `u` now (or nobody). What the account holds wins; what it lacks it is given from this browser.
  function settle(u, waiting = 0, purse = null) {
    const was = user ? user.id : '';
    user = u && typeof u.id === 'string' ? u : null;
    if (!user) { coins = null; wear = {}; champ = false; nudge = false; mycode = ''; }
    else if (purse) { coins = Number.isFinite(purse.coins) ? purse.coins : coins; wear = purse.wear && typeof purse.wear === 'object' ? { ...purse.wear } : wear; if (typeof purse.champ === 'boolean') champ = purse.champ; if (typeof purse.nudge === 'boolean') nudge = purse.nudge; if (typeof purse.code === 'string') mycode = purse.code; }
    if ((user ? user.id : '') !== was) { stats = null; book = null; card = null; tab = 'me'; }
    asks = user ? Math.max(0, Number(waiting) || 0) : 0;
    lap();
    if (!user) shown = 0;
    if (user) {
      const mine = {};
      if (user.name) mine.name = user.name;
      if (Number.isInteger(user.an)) mine.an = user.an;
      if (Object.keys(mine).length) local.take(mine);
      const give = {};
      // no name on the account yet: this browser's name, or none, in which case the server picks a random English one
      if (!user.name) { give.name = local.name() || ''; give.auto = true; }
      if (!Number.isInteger(user.an)) give.an = local.an();
      if (Object.keys(give).length) post('/auth/me', give).then(took);
    }
    onChange();
  }

  // ---------- the sheets ----------
  function signInHTML() {
    const agree = `<label class="acct-agree"><input type="checkbox" id="acct-ok"${agreed() ? ' checked' : ''}><span>${esc(w('agree_a'))}<a href="/terms" target="_blank" rel="noopener">${esc(w('terms'))}</a>${esc(w('agree_b'))}<a href="/privacy" target="_blank" rel="noopener">${esc(w('privacy'))}</a>${esc(w('agree_c'))}</span></label>`;
    const trips = `${ways.google ? `<button class="acct-way acct-google" type="button" data-way="google">${G_MARK}<span>${esc(w('google'))}</span></button>` : ''}${ways.discord ? `<button class="acct-way acct-discord" type="button" data-way="discord"><span>${esc(w('discord'))}</span></button>` : ''}`;
    const mail = !ways.email ? '' : step === 'code'
      ? `<form class="acct-mail" id="acct-code-form" novalidate>
          <label for="acct-code">${esc(w('code', { x: email }))}</label>
          <div class="acct-row"><input id="acct-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" spellcheck="false"><button class="btn small" type="submit">${esc(w('enter'))}</button></div>
          <button class="acct-link" type="button" id="acct-other">${esc(w('other'))}</button>
        </form>`
      : `<form class="acct-mail" id="acct-mail-form" novalidate>
          <label for="acct-email">${esc(w(trips ? 'mail' : 'in'))}</label>
          <div class="acct-row"><input id="acct-email" type="email" inputmode="email" autocomplete="email" maxlength="254" spellcheck="false" autocapitalize="off" placeholder="${esc(w('mail_ph'))}" value="${esc(email)}"><button class="btn small" type="submit">${esc(w('send'))}</button></div>
        </form>`;
    return `<div class="acct">${why ? `<p class="acct-why">${esc(w('why_' + why))}</p>` : ''}${agree}${trips ? `<div class="acct-ways">${trips}</div>` : ''}${mail}<p class="acct-say bad" id="acct-say" role="status">${say ? esc(w(say)) : ''}</p></div>`;
  }
  // how long I have played, in this language's words
  const timeText = (ms) => { const m = Math.floor((Number(ms) || 0) / 60000); return m >= 60 ? w('t_h', { h: fmt(Math.floor(m / 60)), m: String(m % 60) }) : w('t_m', { m: String(m) }); };
  // My numbers in two columns of their own (2026-12-19, the user: one look must tell solo from multiplayer): solo, which
  // takes in the Champion's Road, in vermilion on the left; multiplayer in teal on the right. Each column has its name
  // over it and six brass plates under it, each plate a word and its number. On a phone the columns stack.
  // What has no number yet (nothing played) is a dash. st: what GET /auth/stats gives (mine or a friend's), or null.
  function modesHTML(st) {
    const s = st ? st.solo : null, b = st ? st.brawl : null;
    const dash = '<span class="tape-none">–</span>';
    const pct = (m) => (m && m.acc !== null ? `${m.acc}<small>%</small>` : dash);
    const sec = (m) => (m && m.sec !== null ? `${m.sec.toFixed(1)}<small>${esc(w('s'))}</small>` : dash);
    const cnt = (m, k) => (m && m.rounds ? fmt(m[k]) : dash);
    const road = st && Number.isInteger(st.road) && st.roads ? `${st.road}<small>/${st.roads}</small>` : dash;
    const col = (key, m, last) => `<section class="den-mode" data-m="${key}">
          <h3 class="den-mode-h"><span>${esc(w(key))}</span><small>${esc(w(key + '_sub'))}</small></h3>
          <ul class="den-plates">${[['acc', pct(m)], ['sec', sec(m)], ['book', cnt(m, 'book')], ['exact', cnt(m, 'exact')], ['games', m ? fmt(m.games) : dash], last]
            .map(([k, v]) => `<li><span>${esc(w(k))}</span><b class="num">${v}</b></li>`).join('')}</ul>
        </section>`;
    return `<div class="den-modes">${col('solo', s, ['road', road])}${col('brawl', b, ['wins', b ? fmt(b.wins) : dash])}</div>`;
  }
  // a player's card, mine or a friend's: the animal, the name, the level and its bar, the play time, the numbers
  // The animal stands on the fitting stage in what it wears; beside it the badge with the level in its middle, the
  // name, and the gauge that fills toward the next level. Under them the numbers, each row a brass plate.
  const standHTML = (an, on, cls = '') => {
    const k = Number.isInteger(an) ? an : 0;
    if (figure) return figure(k, on, cls);
    const f = face(k);
    return `<img src="${esc(f.src)}" alt="" width="${f.w}" height="${f.h}" draggable="false">`;
  };
  function cardHTML(name, an, st, on = null, mine = false, after = '') {
    const nameHTML = !mine ? `<span>${esc(name)}</span>${champBadge(!!(st && st.champ))}${after}`
      : naming ? `<input class="den-name-in" id="acct-name-in" type="text" maxlength="14" autocomplete="nickname" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="${esc(w('name_ph'))}" placeholder="${esc(w('name_ph'))}" value="${esc(name)}">`
        : `<span>${esc(name)}</span>${champBadge(!!(st && st.champ))}<button class="acct-link den-rename" type="button" id="acct-rename">${esc(w('rename'))}</button>`;
    const noteHTML = mine && nameNote ? `<small class="den-name-note" role="alert">${esc(w(nameNote))}</small>` : '';
    const part = st && st.need ? Math.max(0, Math.min(1, st.into / st.need)) : 0;
    const xp = st && st.need ? `${fmt(st.into)} / ${fmt(st.need)}` : '';
    return `<div class="den-hero">
          <div class="den-stand"><img class="den-stage" src="/img/shop-stage.png?v=1" alt="" width="288" height="168" draggable="false"><div class="den-me">${standHTML(an, on || (st && st.wear) || null)}</div></div>
          <div class="den-id">
            <p class="den-badge"><span class="sr">${esc(w('lv'))}</span><b class="num">${st ? st.level : '–'}</b></p>
            <p class="acct-name" translate="no">${nameHTML}${noteHTML}</p>
            <div class="den-gauge" role="img" aria-label="${xp}"><i style="--part:${part.toFixed(3)}"></i></div>
            <p class="acct-xpn num">${xp || '&nbsp;'}</p>
            <p class="acct-time"><span>${esc(w('time'))}</span><b>${st ? esc(timeText(st.time)) : '–'}</b></p>
          </div>
        </div>
        ${modesHTML(st)}`;
  }
  // ---------- friends ----------
  // The second leaf of the sheet. My friend code (what a friend types to ask me), a field for theirs, the requests
  // waiting for my answer, my friends (press one to see their card), and what I have asked and not yet heard about.
  // The server speaks of people by their friend code only (accounts.js: friends).
  const nameOf = (who) => who.name || animal(Number.isInteger(who.an) ? who.an : 0);
  const codeText = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
  // a friend is their animal as it is dressed now, with the name under it (2026-12-18, the user's wish: no lockers;
  // a friend is added from the field above)
  const rowIn = (who) => `<span class="fr-an">${standHTML(who.an, who.wear || null, 'mini')}</span><span class="fr-name" translate="no">${esc(nameOf(who))}</span><span class="fr-lv">${esc(w('lvn', { n: String(who.level) }))}</span>`;
  // the friends of whoever's page is up (the user's wish, 2026-12-31: that leaf used to show mine). Only to be looked at:
  // the server gives no friend codes with them, so none of them opens a page of its own
  function theirsHTML() {
    const list = card.pals;
    return `<h3 class="fr-h">${esc(w('tab_fr'))}${list ? `<span class="num">${list.length}</span>` : ''}</h3>
        ${list && list.length ? `<ul class="fr-list">${list.map((who) => `<li class="fr-row">${rowIn(who)}</li>`).join('')}</ul>` : `<p class="fr-none">${list ? esc(w('none_fr')) : '&nbsp;'}</p>`}`;
  }
  async function loadTheirs() {
    const seen = card, id = user.id;
    const d = await fetch(`/auth/friend/pals?c=${encodeURIComponent(seen.who.c || '')}`, { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!dlg || !user || user.id !== id || card !== seen) return;
    if (!d || !Array.isArray(d.friends)) { if (!seen.pals) { sound('wrong'); toast(w('e_fail'), 3200); } return; }
    seen.pals = d.friends;
    if (seen.leaf === 'friends') paint(`.acct-tabs [data-tab="friends"]`);
  }
  function friendsHTML() {
    if (card) {
      return `<div class="acct-foot"><button class="acct-link fr-back" type="button" id="fr-back">${icon('back', 14)}<span>${esc(w('my_fr'))}</span></button><button class="acct-link acct-del" type="button" id="fr-remove">${esc(w(armed ? 'unfriend2' : 'unfriend'))}</button></div>
        ${card.leaf === 'friends' ? theirsHTML() : cardHTML(nameOf(card.who), card.who.an, card.stats, (card.stats && card.stats.wear) || null)}`;
    }
    const b = book;
    const list = (people, tail, first = '') => `<ul class="fr-list">${first}${people.map((who) => `<li class="fr-row">${tail(who)}</li>`).join('')}</ul>`;
    return `<p class="fr-code"><span>${esc(w('mycode'))}</span><b class="num" translate="no">${b ? codeText(b.code) : '–'}</b><button class="acct-link" type="button" id="fr-copy"${b ? '' : ' disabled'}>${esc(w('copy'))}</button></p>
        <form class="acct-mail" id="fr-add" novalidate><div class="acct-row"><input id="fr-in" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="20" placeholder="${esc(w('code_ph'))}" aria-label="${esc(w('code_ph'))}"><button class="btn small" type="submit">${esc(w('add'))}</button></div></form>
        <p class="acct-say${sayGood ? ' good' : ''}" id="fr-say" role="status">${say ? esc(w(say)) : ''}</p>
        ${b && b.asks.length ? `<h3 class="fr-h">${esc(w('asks'))}</h3>${list(b.asks, (who) => `${rowIn(who)}<button class="btn small" type="button" data-do="accept" data-c="${esc(who.c)}">${esc(w('accept'))}</button><button class="acct-link" type="button" data-do="decline" data-c="${esc(who.c)}">${esc(w('decline'))}</button>`)}` : ''}
        <h3 class="fr-h">${esc(w('tab_fr'))}${b ? `<span class="num">${b.friends.length} / ${b.max}</span>` : ''}</h3>
        ${b ? (b.friends.length ? list(b.friends, (who) => `<button class="fr-open" type="button" data-card="${esc(who.c)}">${rowIn(who)}</button>`) : `<p class="fr-none">${esc(w('none_fr'))}</p>`) : `<p class="fr-none">&nbsp;</p>`}
        ${b && b.sent.length ? `<h3 class="fr-h">${esc(w('sent'))}</h3>${list(b.sent, (who) => `${rowIn(who)}${mark('glass')}<button class="acct-link" type="button" data-do="cancel" data-c="${esc(who.c)}">${esc(w('cancel'))}</button>`)}` : ''}`;
  }
  // Somebody's card off the daily duel's board: anybody's, not a friend's. It stands on the 数据 leaf, where my own
  // card stands (the user's wish, 2026-12-26), and by the name is the way to ask them to be a friend: a key, or,
  // once asked or already friends, the words for that. (My own row on the board has neither.)
  function peekHTML() {
    if (card.leaf === 'friends') return `<div class="fr">${theirsHTML()}</div>`;
    const rel = card.rel;
    const after = rel === 'friends' ? `<small class="pk-state">${esc(w('is_fr'))}</small>`
      : rel === 'sent' ? `<small class="pk-state">${esc(w('f_sent'))}</small>`
        : rel !== 'self' && card.who.c ? `<button class="btn small pk-add" type="button" id="pk-add">${esc(w(rel === 'asked' ? 'acc_fr' : 'add_fr'))}</button>` : '';
    return cardHTML(nameOf(card.who), card.who.an, card.stats, (card.stats && card.stats.wear) || null, false, after);
  }
  function wirePeek() {
    const b = $('#pk-add', dlg);
    if (!b) return;
    b.addEventListener('click', async () => {
      if (b.disabled || !user || !card || !card.peek) return;
      const seen = card, id = user.id;
      b.disabled = true;
      const d = await post('/auth/friends', { do: 'add', code: seen.who.c });
      if (!user || user.id !== id) return;
      takeBook(d);
      // (they are friends already, or my request is already with them: the server says so with an ok)
      if (d.ok) { seen.rel = d.state === 'friends' ? 'friends' : 'sent'; sound('select'); } else { sound('wrong'); toast(w(F_SAY[d.error] || 'e_fail'), 3200); }
      if (dlg && card === seen) paint(seen.rel === 'sent' || seen.rel === 'friends' ? '' : '#pk-add');
    });
  }
  function meHTML() {
    const how = user.methods.map((m) => (m === 'email' && user.mail ? `${w('w_email')} ${user.mail}` : w('w_' + m))).join(lang() === 'zh' ? '、' : ', ');
    const tabs = [['me', 'tab_me'], ['friends', 'tab_fr']].map(([k, word]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${(card ? card.leaf : tab) === k}">${esc(w(word))}${k === 'friends' && asks && !card ? `<b class="acct-n num">${asks}</b>` : ''}</button>`).join('');
    // (own: my own page, the data leaf. Its foot, how I signed in with sign out and delete under it, stays in view
    // and the numbers scroll above it: on a low window the foot used to be cut off by the frame, and the user could
    // not find sign out, 2026-12-26.)
    return `<div class="acct acct-me${!(card && card.peek) && tab !== 'friends' ? ' own' : ''}">
        <div class="acct-tabs" role="tablist">${tabs}</div>
        ${card && card.peek ? peekHTML() : tab === 'friends' ? `<div class="fr">${friendsHTML()}</div>` : `${cardHTML(local.label(), local.an(), stats, wear, true)}
        <p class="acct-how">${esc(w('how'))}${lang() === 'zh' ? '：' : ': '}${esc(how)}</p>
        <div class="acct-foot"><button class="acct-link" type="button" id="acct-out">${esc(w('out'))}</button><button class="acct-link acct-del" type="button" id="acct-del">${esc(w(armed ? 'del2' : 'del'))}</button></div>`}
      </div>`;
  }
  // my numbers, fresh from the server; the open sheet is written again when they are in
  function loadStats() {
    if (!user) return;
    const id = user.id;
    fetch('/auth/stats', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d || !d.stats || !user || user.id !== id) return;
      stats = d.stats;
      champ = !!stats.champ;
      if (dlg && tab === 'me') paint();
    }).catch(() => {});
  }
  // what the server says my friends' leaf holds now: kept, and the count of waiting requests with it (the bar's dot)
  function takeBook(d) {
    if (!d || typeof d.code !== 'string' || !Array.isArray(d.friends) || !Array.isArray(d.asks) || !Array.isArray(d.sent)) return false;
    book = { code: d.code, friends: d.friends, asks: d.asks, sent: d.sent, max: d.max || 50 };
    if (asks !== book.asks.length) { asks = book.asks.length; onChange(); }
    return true;
  }
  function loadBook() {
    if (!user) return;
    const id = user.id;
    fetch('/auth/friends', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!user || user.id !== id || !takeBook(d)) return;
      if (dlg && tab === 'friends' && !card && document.activeElement !== $('#fr-in', dlg)) paint();
    }).catch(() => {});
  }
  const F_SAY = { sent: 'f_sent', friends: 'f_friends', self: 'f_self', none: 'f_none', code: 'f_code', full: 'f_full', theirs: 'f_theirs', gone: 'f_gone', busy: 'e_busy' };
  async function friendDo(what, code, quiet = false, name = '') {
    const id = user ? user.id : '';
    const d = await post('/auth/friends', { do: what, code, ...(name ? { name } : {}) });
    if (!user || user.id !== id) return false;
    takeBook(d);
    sayGood = !!d.ok;
    say = d.ok ? (quiet || d.state === 'ok' ? '' : F_SAY[d.state] || '') : F_SAY[d.error] || 'e_fail';
    sound(d.ok ? 'select' : 'wrong');
    return !!d.ok;
  }

  function paint(focus = '') {
    if (!dlg) return;
    if (!!user !== dlg.classList.contains('den')) { close(); show(); return; }      // signed in or out while it was up: the other room
    $('.paper-title', dlg).textContent = user ? '' : w('in');      // my own sheet has no heading (2026-12-16): the board says what it is
    if (user) dlg.setAttribute('aria-label', w('me')); else dlg.removeAttribute('aria-label');
    $('.paper-x', dlg).setAttribute('aria-label', w('close'));
    const body = $('.paper-body', dlg);
    body.innerHTML = user ? meHTML() : signInHTML();
    body.lang = lang() === 'zh' ? 'zh-Hans' : 'en';
    if (user) wireMe(); else wireSignIn();
    if (focus) $(focus, dlg)?.focus({ preventScroll: true });
  }
  // a banned account (the owner's back office, 2026-12-18): until when, why, and where to ask
  const banLine = (b) => {
    const u = Number(b && b.u);
    const when = u > 0 ? new Date(u).toLocaleString(lang() === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const why = b && typeof b.w === 'string' ? b.w.replace(/[。.!！]+$/, '').slice(0, 200) : '';
    return [when ? w('banTill', { d: when }) : w('banEver'), why ? w('banWhy', { w: why }) : '', w('banAsk')].filter(Boolean).join(lang() === 'zh' ? '' : ' ');
  };
  const tell = (k) => { say = k || ''; const el = dlg && $('#acct-say', dlg); if (el) el.textContent = k ? w(k) : ''; };

  function wireSignIn() {
    const tick = $('#acct-ok', dlg);
    const line = $('.acct-agree', dlg);
    // nothing goes on without the tick: the line is shaken and the reason said
    const may = () => {
      if (tick.checked) return true;
      tell('e_agree');
      line.classList.remove('shake'); void line.offsetWidth; line.classList.add('shake');
      sound('wrong');
      return false;
    };
    tick.addEventListener('change', () => {
      try { if (tick.checked) localStorage.setItem(AGE_KEY, '1'); else localStorage.removeItem(AGE_KEY); } catch { /* private mode */ }
      if (tick.checked && say === 'e_agree') tell('');
    });
    for (const b of dlg.querySelectorAll('.acct-way')) b.addEventListener('click', () => {
      if (!may()) return;
      const r = room();
      try { if (why) sessionStorage.setItem(WHY_KEY, why); else sessionStorage.removeItem(WHY_KEY); } catch { /* no storage: back on the menu, then */ }
      location.assign(`/auth/${b.dataset.way}?age=1${/^room-\d{4}$/.test(r) ? `&r=${r}` : ''}`);
    });
    const mailForm = $('#acct-mail-form', dlg);
    if (mailForm) {
      const field = $('#acct-email', mailForm), btn = $('button[type="submit"]', mailForm);
      field.addEventListener('input', () => { email = field.value; if (say) tell(''); });
      mailForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!may()) return;
        const addr = field.value.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(addr)) { tell('e_email'); field.focus(); return; }
        btn.disabled = true;
        tell('');
        const d = await post('/auth/email/start', { email: addr, age: true, lang: lang() });
        if (!dlg || user) return;
        btn.disabled = false;
        if (d.ok) { email = addr; step = 'code'; say = ''; sound('select'); paint('#acct-code'); return; }
        tell(d.error === 'email' ? 'e_email' : d.error === 'busy' ? 'e_busy' : d.error === 'send' ? 'e_send' : d.error === 'age' ? 'e_agree' : 'e_fail');
      });
    }
    const codeForm = $('#acct-code-form', dlg);
    if (codeForm) {
      const field = $('#acct-code', codeForm), btn = $('button[type="submit"]', codeForm);
      field.addEventListener('input', () => { field.value = field.value.replace(/\D/g, '').slice(0, 6); if (say) tell(''); if (field.value.length === 6) codeForm.requestSubmit(); });
      codeForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!/^\d{6}$/.test(field.value) || btn.disabled) { if (!btn.disabled) tell('e_code'); return; }
        btn.disabled = true;
        const d = await post('/auth/email/verify', { email, code: field.value });
        if (!dlg) return;
        btn.disabled = false;
        if (d.ok && d.user) { step = 'start'; email = ''; say = ''; spent = why; close(); settle(d.user); spent = ''; pull(); sound('win'); toast(w('ok')); return; }
        if (d.error === 'expired') { step = 'start'; say = 'e_expired'; paint('#acct-email'); return; }
        if (d.error === 'banned') { step = 'start'; email = ''; say = ''; close(); sound('wrong'); toast(banLine(d.banned), 9000); return; }
        field.value = '';
        field.focus();
        tell(d.error === 'busy' ? 'e_busy' : d.error === 'code' ? 'e_code' : 'e_fail');
      });
      $('#acct-other', codeForm).addEventListener('click', () => { step = 'start'; say = ''; paint('#acct-email'); });
    }
  }

  function wireMe() {
    for (const b of dlg.querySelectorAll('.acct-tabs [data-tab]')) b.addEventListener('click', () => {
      // on somebody else's page the two leaves are theirs (my own row on the daily's board is me: mine)
      if (card && card.rel !== 'self') {
        if (card.leaf === b.dataset.tab) return;
        card.leaf = b.dataset.tab; clearTimeout(armed); armed = 0;
        sound('select');
        paint(`.acct-tabs [data-tab="${card.leaf}"]`);
        if (card.leaf === 'friends') loadTheirs();
        return;
      }
      if (tab === b.dataset.tab && !card) return;
      tab = b.dataset.tab; card = null; say = ''; clearTimeout(armed); armed = 0;
      sound('select');
      paint(`.acct-tabs [data-tab="${tab}"]`);
      if (tab === 'friends') loadBook(); else loadStats();
    });
    if (card && card.peek) { wirePeek(); return; }
    if (tab === 'friends') { wireFriends(); return; }
    // my name: a press on 改名 makes it a field; Enter, or leaving the field, keeps what was typed (nothing typed: as it was)
    const ren = $('#acct-rename', dlg);
    if (ren) ren.addEventListener('click', () => { naming = true; nameNote = ''; sound('select'); paint('#acct-name-in'); const f = $('#acct-name-in', dlg); if (f) f.select(); });
    const field = $('#acct-name-in', dlg);
    if (field) {
      let kept = false;
      // a name someone else has (or an animal's) is not taken: 该名称已被使用 is said under the name, and with Enter
      // the field stays open with what was typed, to be changed; on leaving the field the name stays as it was
      const keep = async (save, enter = false) => {
        if (kept) return;
        kept = true;
        const v = field.value.trim().slice(0, 14);
        if (save && v && v !== local.name() && local.rename) {
          const why = await nameCheck(v);
          if (!dlg || tab !== 'me') return;
          if (why) {
            nameNote = why;
            naming = enter;
            sound('wrong');
            paint(enter ? '#acct-name-in' : undefined);
            const f = enter ? $('#acct-name-in', dlg) : null;
            if (f) { f.value = v; f.select(); }
            return;
          }
          nameNote = '';
          naming = false;
          local.rename(v);
        } else { naming = false; nameNote = ''; }
        if (dlg) paint();
      };
      field.addEventListener('keydown', (e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter') { e.preventDefault(); keep(true, true); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); keep(false); }
      });
      field.addEventListener('blur', () => keep(true));
    }
    const out = $('#acct-out', dlg);
    if (out) out.addEventListener('click', async (e) => {
      e.currentTarget.disabled = true;
      await post('/auth/logout', {});
      close();
      settle(null);
      sound('back');
      toast(w('outed'));
    });
    $('#acct-del', dlg).addEventListener('click', async (e) => {
      if (!armed) {
        armed = setTimeout(() => { armed = 0; if (dlg && user) paint(); }, 6000);
        paint('#acct-del');
        return;
      }
      clearTimeout(armed); armed = 0;
      e.currentTarget.disabled = true;
      const d = await post('/auth/delete', { sure: true });
      if (!d.ok) { if (dlg) paint(); toast(w('e_fail')); return; }
      close();
      settle(null);
      toast(w('deleted'), 3200);
    });
  }
  function wireFriends() {
    if (card) {
      $('#fr-back', dlg).addEventListener('click', () => { card = null; say = ''; clearTimeout(armed); armed = 0; sound('back'); paint(); loadBook(); });
      $('#fr-remove', dlg).addEventListener('click', async (e) => {
        if (!armed) {
          armed = setTimeout(() => { armed = 0; if (dlg && user) paint(); }, 6000);
          paint('#fr-remove');
          return;
        }
        clearTimeout(armed); armed = 0;
        e.currentTarget.disabled = true;
        const code = card.who.c;
        await friendDo('remove', code, true);
        card = null;
        if (dlg) paint();
      });
      return;
    }
    const copy = $('#fr-copy', dlg);
    copy.addEventListener('click', async () => {
      if (!book) return;
      try { await navigator.clipboard.writeText(book.code); toast(w('copied')); sound('select'); } catch { /* no clipboard here: the code is on the page to be read */ }
    });
    const form = $('#fr-add', dlg), field = $('#fr-in', dlg);
    field.addEventListener('input', () => { if (say) { say = ''; $('#fr-say', dlg).textContent = ''; } });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      // a friend code (8 letters and digits, dashes and spaces allowed) or a name: the server tries the code first
      const typed = field.value.trim();
      const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const btn = $('button[type="submit"]', form);
      if (btn.disabled) return;
      if (!typed) { say = 'f_code'; sayGood = false; paint('#fr-in'); sound('wrong'); return; }
      btn.disabled = true;
      const done = await friendDo('add', code.length === 8 ? code : '', false, typed.slice(0, 20));
      if (!dlg || tab !== 'friends' || card) return;
      paint('#fr-in');
      if (!done) $('#fr-in', dlg).value = field.value;
    });
    for (const b of dlg.querySelectorAll('.fr [data-do]')) b.addEventListener('click', async () => {
      b.disabled = true;
      await friendDo(b.dataset.do, b.dataset.c, b.dataset.do !== 'accept');
      if (dlg && tab === 'friends' && !card) paint();
    });
    for (const b of dlg.querySelectorAll('.fr [data-card]')) b.addEventListener('click', async () => {
      const id = user.id, code = b.dataset.card;
      b.disabled = true;
      const d = await fetch(`/auth/friend?c=${encodeURIComponent(code)}`, { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!dlg || !user || user.id !== id || tab !== 'friends') return;
      if (!d || !d.who) { loadBook(); return; }      // no longer a friend: the list is read again
      card = { who: d.who, stats: d.stats || null, leaf: 'me', pals: null }; say = '';
      sound('select');
      paint('#fr-back');
    });
  }

  function close() {
    if (!dlg) return;
    const d = dlg;
    dlg = null;
    clearTimeout(armed); armed = 0;
    if (d.open) d.close();
    d.remove();
  }

  function show(reason = '') {
    if (dlg) return;
    if (!user && !ways.google && !ways.discord && !ways.email) return;
    say = ''; sayGood = false; card = null; naming = false; nameNote = '';
    why = !user && WHYS.includes(reason) ? reason : '';
    tab = user && asks ? 'friends' : 'me';      // a request is waiting: the sheet opens on it
    dlg = document.createElement('dialog');
    dlg.className = user ? 'den' : 'paper paper-acct';
    dlg.setAttribute('aria-labelledby', 'acct-title');
    dlg.innerHTML = `<div class="paper-in"><div class="paper-head"><h2 class="paper-title" id="acct-title"></h2><button class="paper-x" type="button">${icon('cross', 18)}</button></div><div class="paper-body"></div></div>`;
    host().append(dlg);
    paint();
    loadStats();
    if (user) loadBook();
    $('.paper-x', dlg).addEventListener('click', () => { sound('back'); close(); });
    const mine = dlg;
    dlg.addEventListener('close', () => { if (dlg === mine) close(); });
    dlg.addEventListener('pointerdown', (e) => { if (e.target === dlg) { sound('back'); close(); } });
    dlg.showModal();
    sound('select');
  }

  // ---------- at the start: what is offered, who I am, and how a trip to Google or Discord ended ----------
  // my purse and what I wear, read again (after a brawl, which the server writes up by itself); a purse that grew
  // while I played is said in a toast
  function pull(say = false) {
    if (!user) return Promise.resolve();
    const id = user.id;
    return fetch('/auth/me', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (!d || !d.user || !user || user.id !== id) return;
      const before = coins;
      coins = Number.isFinite(d.coins) ? d.coins : coins;
      wear = d.wear && typeof d.wear === 'object' ? { ...d.wear } : wear;
      if (typeof d.nudge === 'boolean') nudge = d.nudge;
      if (typeof d.code === 'string') mycode = d.code;
      if (say && before !== null && coins > before) toast(w('earned', { n: fmt(coins - before) }), 2600);
      onChange();
    }).catch(() => {});
  }

  const back = new URLSearchParams(location.search).get('signin');
  if (back) {
    const u = new URL(location.href);
    u.searchParams.delete('signin');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  }
  const ready = Promise.all([
    fetch('/bible/links', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
    fetch('/auth/me', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})),
  ]).then(([links, me]) => {
    const s = (links && links.signin) || {};
    ways = { google: s.google === true, discord: s.discord === true, email: s.email === true };
    // back from Google or Discord, signed in from the sheet the brawl's sign brought up: the app is told what for
    try { const kept = sessionStorage.getItem(WHY_KEY); if (back === 'ok' && me && me.user && WHYS.includes(kept)) spent = kept; sessionStorage.removeItem(WHY_KEY); } catch { /* no storage */ }
    settle(me && me.user ? me.user : null, me && me.asks, me);
    spent = '';
    if (me && me.banned) toast(banLine(me.banned), 9000);
    else if (back === 'banned') toast(w('banEver'), 6000);
    else if (back === 'ok' && user) toast(w('ok'));
    else if (back === 'denied') toast(w('denied'));
    else if (back === 'age') { show(); if (!agreed()) tell('e_agree'); }
    else if (back === 'busy') toast(w('e_busy'), 3200);
    else if (back && !user) toast(w('fail'), 3200);
  });

  return {
    ready,
    show,
    close,
    isOpen: () => !!dlg,
    // somebody's card off the daily duel's board (the server's /auth/daily/card: { who, stats, rel }), on my own
    // sheet, on its 数据 leaf
    peek(d) {
      if (!user || !d || !d.who) return;
      if (dlg) close();
      show();
      if (!dlg) return;
      tab = 'me'; card = { who: d.who, stats: d.stats || null, leaf: 'me', pals: null, peek: true, rel: typeof d.rel === 'string' ? d.rel : 'self' };
      paint();
    },
    user: () => user,
    asks: () => asks,
    reason: () => spent || (dlg ? why : ''),
    // my friends, fresh from the server: [{ c, name, an, level, wear }] (the room's desk asks, to invite them)
    pals: async () => {
      if (!user) return [];
      const id = user.id;
      try { const r = await fetch('/auth/friends', { cache: 'no-store', credentials: 'same-origin' }); const d = r.ok ? await r.json() : null; if (user && user.id === id) takeBook(d); } catch { /* what I have will do */ }
      return book ? book.friends : [];
    },      // what the sign-in sheet on screen was opened for
    // the shop: how many coins I have (null for a guest) and what I wear; the shop tells me when either changes
    coins: () => coins,
    wear: () => wear,
    champ: () => !!user && champ,
    nudge: () => !!user && nudge,
    code: () => (user ? mycode : ''),
    id: () => (user ? user.id : ''),
    // just my coins changed (a leaf caught on the menu): nothing else is read again or told
    coinsAre(n) { if (user && Number.isFinite(n)) { coins = n; if (dlg && tab === 'me') paint(); } },
    purse(p) { if (!user || !p) return; if (Number.isFinite(p.coins)) coins = p.coins; if (p.wear && typeof p.wear === 'object') wear = { ...p.wear }; if (dlg && tab === 'me') paint(); onChange(); },
    pull,
    // is there anything to show a key for: someone signed in, or a way to sign in
    offered: () => !!user || ways.google || ways.discord || ways.email,
    words: (k) => w(k),
    // A solo game is over: it goes on my profile. game: { t, rounds: [{ d, ms, bk }] } (see soloDone in the server's
    // accounts.js). Nothing happens for a guest. A new level is said in a toast.
    report(game) {
      if (!user) return;
      const id = user.id;
      post('/auth/stats', game).then((d) => {
        if (!d.ok || !d.stats || !user || user.id !== id) return;
        stats = d.stats;
        champ = !!stats.champ;
        if (dlg) paint();
        if (Number.isFinite(d.purse)) { coins = d.purse; onChange(); }
        if (d.up) { sound('win'); toast(w('up', { n: String(d.stats.level) }), 3200); }
        else if (d.coins > 0) toast(w('earned', { n: fmt(d.coins) }), 2600);
        if (!nudge) pull();      // a first game finished: the invite bubble may be due now
      });
    },
    // a one-use ticket that tells the live connection who I am (net.js: identify); null for a guest
    ticket: async () => { if (!user) return null; const d = await post('/auth/ticket', {}); return d.ok && typeof d.t === 'string' ? d.t : null; },
    // the language changed: the open sheet is written again
    refresh() { if (dlg) paint(); },
    // my name or animal changed in this browser: the account is told, a moment later (one message for a burst of changes)
    sync() {
      if (!user) return;
      clearTimeout(syncing);
      syncing = setTimeout(() => {
        if (!user) return;
        const give = {};
        if (local.name() && local.name() !== user.name) { give.name = local.name(); if (!user.name) give.auto = true; }
        if (local.an() !== user.an) give.an = local.an();
        if (Object.keys(give).length) post('/auth/me', give).then(took);
      }, 800);
    },
  };
}
