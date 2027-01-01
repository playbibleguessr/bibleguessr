// BibleGuessr · the daily duel's own screens (2026-12-25, the user's design).
//
// Every day everyone gets the same five verses and fights one animal over them (the fight itself is a brawl of two
// that the server runs: site/brawl.js, shown by /bible/brawl.js; the menu's ring carries straight over into it,
// zoom.js). This file has what is only the daily's:
//   keyState()   what the key on the menu says: its name, today's score and place once played, days in a row
//   final(d)     the fight is over: my score, and under it the day's ten best (each with accuracy, average time,
//                right books, right verses and abilities used; a name or an animal pressed opens that player's card).
//                A guest sees one key instead of the board, "sign in to see the leaderboard" (the three chips of
//                what signing in gives and the count of the day's players were taken off at the user's wish,
//                2026-12-25 late); and may play again (the same five, from the first: a guest's game
//                is always the day's five, 2026-12-25 evening).
//                An account that leaves in the middle goes on, the next time, from the verse after the last one
//                it answered (the server keeps where it was: site/brawl.js).
//   board()      the same screen from the menu, once today's is played
//   out(d)       what the server wrote up after the fight: my place and coins, or a guest's ticket
//   claim()      a guest who signs in the same day hands that ticket in, and the game counts after all
// The server keeps the board (site/accounts.js: /auth/daily); a day is a Pacific day (it turns at midnight in
// Los Angeles, the user's rule), the same for everyone wherever they are.
import { sound, icon, medal, champBadge } from '/js/arcade.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = {
  en: {
    title: 'Daily Duel', keySub: "Today's 5 verses", keyDone: '{sc} · Leaderboard #{r}', keyOn: 'Resume · verse {n} of 5', streak: '{n}-day streak',
    won: 'Won', lost: 'Lost', rank: '#{a} of {n}', coins: '+{n}', practice: 'Practice',
    board: "Today's top 10", resets: 'New verses in {t}', none: 'No scores yet today',
    f_acc: 'Accuracy', f_sec: 'Avg. time', f_book: 'Correct books', f_exact: 'Correct verses', f_cast: 'Abilities used', f_s: 's', sc: 'Score',
    signIn: 'Sign in to see the leaderboard',
    replay: 'Play again', share: 'Share result', back: 'Back', solo: 'Play Solo',
    claimed: "Today's score is on the leaderboard", cardFail: "Couldn't load this profile", you: 'You', outOf: '/ {n}',
  },
  zh: {
    title: '每日挑战', keySub: '今日 5 节经文', keyDone: '{sc} 分 · 排行榜第 {r} 名', keyOn: '继续 · 第 {n} / 5 节', streak: '连续 {n} 天',
    won: '胜利', lost: '失败', rank: '第 {a} 名 / 共 {n} 人', coins: '+{n}', practice: '练习',
    board: '今日排行榜', resets: '{t} 后刷新', none: '今日暂无上榜成绩',
    f_acc: '准确率', f_sec: '平均用时', f_book: '猜对书卷', f_exact: '猜对经文', f_cast: '使用技能', f_s: '秒', sc: '得分',
    signIn: '登录查看排行榜',
    replay: '再玩一次', share: '分享战绩', back: '返回', solo: '前往单人模式',
    claimed: '今日成绩已上榜', cardFail: '玩家资料加载失败', you: '我', outOf: '/ {n}',
  },
};
const TK = 'bg-daily-tk';

export function createDaily(env) {
  const lang = () => env.lang();
  const t = (key, vars = {}) => (T[lang()][key] ?? T.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  const fmt = (n) => env.fmt(n);
  // today, as the server counts days: the date in Los Angeles (a browser without that zone takes UTC-8)
  let ptDay = null;
  try { ptDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }); } catch { ptDay = null; }
  const today = () => {
    try {
      if (ptDay) { const p = {}; for (const x of ptDay.formatToParts(new Date())) p[x.type] = x.value; if (p.year && p.month && p.day) return `${p.year}-${p.month}-${p.day}`; }
    } catch { /* below */ }
    return new Date(Date.now() - 8 * 3600e3).toISOString().slice(0, 10);
  };
  let info = null;        // what the server said last: { day, left, n, coins, me, streak, top } and when (at)
  let asking = null;
  let last = null;        // the fight just fought: { cfg, row, win, rounds, foe }, with what the server wrote up (out)
  let pending = null;     // a write-up that came before the fight's last screen
  let up = false;         // my screen is the one on show
  let ticker = 0;

  // ---------- what the server knows ----------
  function learn(force = false) {
    if (asking) return asking;
    if (!force && info && info.day === today() && Date.now() - info.at < 60000) return Promise.resolve(info);
    asking = fetch('/auth/daily', { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
      asking = null;
      if (d && typeof d.day === 'string') { info = { ...d, at: Date.now() }; env.changed(); }
      return info;
    });
    return asking;
  }
  const mine = () => (info && info.day === today() && env.signedIn() ? info.me : null);
  const leftMs = () => (info ? Math.max(0, info.left - (Date.now() - info.at)) : 0);
  const clock = (ms) => { const s = Math.ceil(ms / 1000); const p = (n) => String(n).padStart(2, '0'); return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`; };

  // what the key on the menu says
  function keyState() {
    const me = mine();
    // (left in the middle: the key says which verse comes next)
    const run = !me && info && info.day === today() && env.signedIn() && Number.isInteger(info.run) && info.run > 0 && info.run < 5 ? info.run : 0;
    return {
      name: t('title'),
      sub: me ? t('keyDone', { sc: fmt(me.sc), r: me.rank }) : run ? t('keyOn', { n: run + 1 }) : t('keySub'),
      chip: env.signedIn() && info && info.streak >= 2 ? t('streak', { n: info.streak }) : '',
      done: !!me,
      run,      // (left in the middle: how many verses are answered)
    };
  }

  // ---------- a guest's ticket ----------
  const ticket = () => { const k = env.store.get(TK, null); return k && k.day === today() && typeof k.tk === 'string' ? k : null; };
  async function claim() {
    const k = ticket();
    if (!k || !env.signedIn()) return false;
    env.store.set(TK, null);
    const ref = env.ref();      // who invited me: the server must know before this game is written up, or it is too late to count (accounts.js: takeRef)
    const d = await fetch('/auth/daily/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ tk: k.tk, ...(ref ? { i: ref } : {}) }) }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    await learn(true);
    if (d && d.ok && d.daily) {
      if (last && !last.out) last.out = { ...d.daily, purse: d.purse };
      env.toast(t('claimed'));
      env.purse();
    }
    if (up) render();
    return !!(d && d.ok);
  }

  // ---------- the screen ----------
  const stat = (label, value) => `<span class="st"><small>${label}</small><b class="num">${value}</b></span>`;
  const secs = (n) => (Number.isFinite(n) ? `${n.toFixed(1)}<i class="u">${t('f_s')}</i>` : '–');
  const nums = (f) => `${stat(t('f_acc'), `${f.acc ?? 0}%`)}${stat(t('f_sec'), secs(f.sec))}${stat(t('f_book'), f.book ?? 0)}${stat(t('f_exact'), f.exact ?? 0)}${stat(t('f_cast'), f.cast ?? '–')}`;      // (a result from before 2026-12-31 has no count of abilities)
  const dayText = (day) => { const d = new Date(`${day}T00:00:00Z`); return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(lang() === 'zh' ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }); };

  function render() {
    if (!up) return;
    const me = env.me();
    const signed = env.signedIn();
    const res = mine();                    // today's result on my account, as the server has it
    const row = last ? last.row : null;    // the fight just fought
    const out = last ? last.out : null;
    // what the card says: the fight just fought, or (opened from the menu) today's result
    const show = row ? { sc: row.sc ?? 0, acc: row.acc, sec: row.sec, book: row.book, exact: row.exact, cast: row.cast, win: !!last.win } : res;
    const official = last ? !!last.cfg.official : true;
    const max = (last ? last.cfg.n * last.cfg.top : 15000);
    const rank = out && out.rank ? out.rank : res ? res.rank : 0;
    const count = out && out.n ? out.n : info ? info.n : 0;
    const streak = out && out.streak ? out.streak : signed && info ? info.streak : 0;
    const chips = [
      show ? `<span class="chip ${show.win ? 'go' : 'warn'}">${t(show.win ? 'won' : 'lost')}</span>` : '',
      signed && rank ? `<span class="chip gold">${icon('crown', 18)}${t('rank', { a: rank, n: Math.max(count, rank) })}</span>` : '',
      signed && streak >= 2 ? `<span class="chip game">${t('streak', { n: streak })}</span>` : '',
      out && out.coins > 0 ? `<span class="chip game dd-coins">${env.coin}<b class="num">${t('coins', { n: out.coins })}</b></span>` : '',
      !official ? `<span class="chip game">${t('practice')}</span>` : '',
    ].filter(Boolean).join('');
    env.stage.innerHTML = `
      <article class="dialog final-card bw-final dd-card">
        <span class="who"><span class="chip gold">${t('title')}</span>${info ? `<span class="chip game">${esc(dayText(info.day))}</span>` : ''}</span>
        <div class="bw-champ">${env.fighterHTML(me.an, show && show.win ? 'win' : '', false, me.wear)}</div>
        ${show ? `<p class="dd-score"><b class="final-num num">${fmt(show.sc)}</b><small class="num">${t('outOf', { n: fmt(max) })}</small></p>
        <p class="dd-four">${nums(show)}</p>` : ''}
        <p class="final-sub">${chips}</p>
      </article>`;
    const top = signed && info && Array.isArray(info.top) ? info.top : null;
    const boardHTML = top ? `
        <section class="standings dd-top">
          <h3 class="dd-h"><span>${t('board')}</span><small class="num" id="dd-left"></small></h3>
          ${top.length ? `<ol class="board bw-board dd-board">${top.map((f) => `
            <li class="${f.me ? 'me' : ''}"><span class="rank">${medal(f.rank)}</span>
              <button class="who dd-who" type="button" data-r="${f.rank}">${env.fighterHTML(f.an, 'mini', false, f.wear || null)}<span class="nm" translate="no">${esc(f.name || env.animal(f.an))}</span>${f.ch ? champBadge(true) : ''}</button>
              <b class="dd-sc num">${fmt(f.sc)}</b>
              <span class="sts">${nums(f)}</span></li>`).join('')}</ol>` : `<p class="dd-none">${t('none')}</p>`}
        </section>` : '';
    const pitch = !signed && env.canSignIn() ? `
        <section class="dd-pitch">
          <button class="btn wide" id="dd-in" type="button">${t('signIn')}</button>
        </section>` : '';
    env.app.innerHTML = `
      <div class="col final dd-final">
        ${pitch}
        <div class="final-keys">
          ${signed ? `<button class="btn wide" id="dd-solo" type="button">${t('solo')}</button>` : `<button class="btn ${pitch ? 'alt ' : ''}wide" id="dd-again" type="button">${t('replay')}</button>`}
          ${show ? `<button class="btn alt" id="dd-share" type="button">${t('share')}</button>` : ''}
        </div>
        ${boardHTML}
        <div class="final-acts"><button class="back" id="dd-back" type="button">${icon('back', 18)}${t('back')}</button></div>
      </div>`;
    const on = (id, fn) => { const el = env.app.querySelector(id); if (el) el.addEventListener('click', fn); };
    on('#dd-back', () => { close(); env.back(); });
    on('#dd-in', () => env.signIn());
    on('#dd-again', () => { close(); env.replay(); });
    on('#dd-solo', () => { close(); env.solo(); });
    on('#dd-share', () => env.share({ mode: 'daily', an: me.an, wear: me.wear, score: show.sc, max, day: info ? dayText(info.day) : '', won: !!show.win, rank: signed ? rank : 0, acc: show.acc ?? 0, sec: Number.isFinite(show.sec) ? show.sec : null, book: show.book ?? 0, exact: show.exact ?? 0 }));
    for (const b of env.app.querySelectorAll('.dd-who')) b.addEventListener('click', async () => {
      if (b.disabled) return;
      b.disabled = true;
      const d = await fetch(`/auth/daily/card?r=${encodeURIComponent(b.dataset.r)}`, { cache: 'no-store', credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      b.disabled = false;
      if (!up) return;
      if (!d || !d.who) { sound.play('wrong'); env.toast(t('cardFail')); return; }
      env.card(d);
    });
    tick();
  }
  function tick() {
    const el = document.getElementById('dd-left');
    if (!el || !info) return;
    const ms = leftMs();
    el.textContent = t('resets', { t: clock(ms) });
    if (ms <= 0 && up) learn(true).then(() => { if (up) render(); });      // a new day: a new board
  }
  function open() {
    up = true;
    env.show();
    clearInterval(ticker);
    ticker = setInterval(tick, 1000);
    render();
  }
  function close() { up = false; last = null; clearInterval(ticker); }

  return {
    learn, keyState, claim, close,
    hasTicket: () => !!ticket(),
    title: () => t('title'),
    isOpen: () => up,
    done: () => !!mine(),
    // the fight is over (brawl.js): its last screen is mine
    final(d) {
      last = { ...d, out: pending };
      pending = null;
      open();
      learn(true).then(() => { if (up) render(); });
    },
    // what the server wrote up: for an account, its place on the board and what it gained; for a guest, a ticket
    out(d) {
      // (d.ref: a game played over again. Its ticket only tells that I have played, for whoever invited me, and never
      // takes the place of the first game's, which carries the score)
      if (d && typeof d.tk === 'string' && !(d.ref && ticket())) env.store.set(TK, { tk: d.tk, day: today() });
      if (last && up) { last.out = d; render(); learn(true).then(() => { if (up) render(); }); } else pending = d;
      if (d && d.ranked) env.purse();
    },
    // a new fight is starting: nothing of the last one is kept
    fresh() { pending = null; last = null; },
    // today's result and the day's board, from the menu
    board() { last = null; open(); learn(true).then(() => { if (up) render(); }); },
    // the language changed, or I signed in or out
    refresh() { if (up) render(); },
  };
}
