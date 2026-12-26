// BibleGuessr · the Champion's Road (2026-12-17).
//
// Solo's long game: sixteen boxers, one after another, each harder than the last and each asking only its own part
// of the Bible (the hamster the four Gospels, the duck the Law, ... the lion all of it). A bout is one against one
// and is fought with the brawl's rules, by the server (site/brawl.js; the numbers are site/road-config.js, and the
// page reads them from /bible/road). Whoever is beaten gives up a title; the sixteenth is the title fight.
//
// This file is the page the menu's third sign opens: the sixteen as a pyramid of medals with the champion at its
// top, and beside it the poster of the bout chosen: me against that boxer, what it asks, how strong it is, what
// beating it gives. After a bout the poster says how it went.
//
// The pictures (2026-12-17, the user's W59 to W62): the stair street that climbs to a lit ring behind it all
// (img/road.png), four medals (img/road-medal-0..3.png: iron for a boxer not beaten yet, then bronze, silver and
// gold by how high the boxer stands), the champion's belt at the top (img/road-belt.png) and the poster's paper
// (img/road-bill.png). The animals, the crown and the KO burst are the game's own; nothing is drawn in code. How far I have come is the account's (the server keeps it and pays the coins, once a
// stage); a guest's is kept on this device, and wins nothing but the titles.
import { HEADS } from '/bible/tape.js';
import { SETS } from '/bible/rod.js';

// the sixteen, in order: the boxer's ring name, the title beating it gives, and what it asks (the stage's books,
// its animal and its numbers are the server's)
const CAST = [
  { en: ['Gospel Hamster', 'Gospel Rookie', 'The Four Gospels'], zh: ['福音仓鼠', '福音新秀', '四福音书'] },
  { en: ['Psalm Lamb', 'Psalm Singer', 'Poetry and Wisdom'], zh: ['诗篇小羊', '诗篇歌手', '诗歌智慧书'] },
  { en: ['Torah Duck', 'Student of the Law', 'The Law'], zh: ['律法鸭', '律法学徒', '律法书'] },
  { en: ['Epistle Pig', 'Letter Carrier', "Paul's Letters"], zh: ['书信小猪', '书信邮差', '保罗书信'] },
  { en: ['Judge Corgi', 'Hero of Canaan', 'Historical Books, Part 1'], zh: ['士师柯基', '迦南勇士', '历史书（上）'] },
  { en: ['King Frog', 'Royal Scribe', 'Historical Books, Part 2'], zh: ['列王蛙', '列王史官', '历史书（下）'] },
  { en: ['Patmos Rabbit', 'Watcher of Patmos', 'General Letters and Revelation'], zh: ['拔摩兔', '拔摩守望者', '普通书信和启示录'] },
  { en: ['Prophet Koala', "Prophet's Pupil", 'Major Prophets'], zh: ['先知考拉', '先知门徒', '大先知书'] },
  { en: ['Otter of the Twelve', 'Keeper of the Twelve', 'Minor Prophets'], zh: ['小先知水獭', '十二先知通', '小先知书'] },
  { en: ['Apostle Penguin', 'New Testament Pro', 'The New Testament'], zh: ['使徒企鹅', '新约行家', '新约全书'] },
  { en: ['Chronicle Fox', 'Old Testament Historian', 'Law and History'], zh: ['史官狐', '旧约史家', '律法书和历史书'] },
  { en: ['Wisdom Cat', 'Sage', 'Poetry, Wisdom, and Prophets'], zh: ['智慧猫', '智者', '诗歌智慧书和先知书'] },
  { en: ['Covenant Hedgehog', 'Old Testament Master', 'The Old Testament'], zh: ['旧约刺猬', '旧约大师', '旧约全书'] },
  { en: ['Scholar Panda', 'New Testament Master', 'The New Testament'], zh: ['博士熊猫', '新约大师', '新约全书'] },
  { en: ['Prophecy Raccoon', 'Voice of the Prophets', 'All the Prophets'], zh: ['预言浣熊', '先知之声', '全部先知书'] },
  { en: ['The Champion Lion', 'Champion of the Book', 'The Whole Bible'], zh: ['冠军狮王', '圣经冠军', '整本圣经'] },
];
// the pyramid's rows, top first: which stages stand in each (the champion alone at the top)
const ROWS = [[15], [13, 14], [10, 11, 12], [6, 7, 8, 9], [0, 1, 2, 3, 4, 5]];
// which medal a beaten boxer wears: bronze on the bottom row, silver on the next, gold above
const METAL = (k) => (k >= 10 ? 3 : k >= 6 ? 2 : 1);

const WORDS = {
  en: {
    title: "Champion's Road", back: 'Back', bout: 'Bout {n}', titleBout: 'Title fight', none: 'No title yet', of: '{a}/{b}',
    asks: 'Covers', level: 'Difficulty', d_easy: 'Easy', d_normal: 'Normal', d_hard: 'Hard', hp: 'Health',
    m_acc: 'Accuracy', m_pace: 'Speed', m_cast: 'Abilities', wins: 'Win the title', prize: 'First win', coins: '{n} coins',
    go: 'Fight', again: 'Fight again', next: 'Next boxer', retry: 'Try again', going: 'Entering the ring…', shut: 'Defeat {name} first',
    won: 'Defeated', now: 'Up next', locked: 'Locked', you: 'You',
    r_win: 'Victory', r_lose: '{name} wins', r_title: 'New title', r_rounds: '{n} rounds', r_crown: 'You are the champion',
    fail: "Couldn't start the bout. Try again.", lockedErr: 'Defeat the earlier boxers first', loading: 'Setting up the ring…', offline: "Couldn't load Champion's Road. Try again.",
    guest: 'Not signed in: progress is saved on this device only, and no coins are earned',
  },
  zh: {
    title: '冠军之路', back: '返回', bout: '第 {n} 战', titleBout: '冠军战', none: '还没有称号', of: '{a}/{b}',
    asks: '范围', level: '经文难度', d_easy: '简单', d_normal: '普通', d_hard: '困难', hp: '生命值',
    m_acc: '准确度', m_pace: '速度', m_cast: '技能', wins: '获胜可得称号', prize: '首胜', coins: '{n} 金币',
    go: '开打', again: '再战一场', next: '下一位', retry: '重试', going: '正在进场…', shut: '需先击败{name}',
    won: '已击败', now: '下一个对手', locked: '未解锁', you: '你',
    r_win: '胜利', r_lose: '{name}获胜', r_title: '新称号', r_rounds: '共 {n} 回合', r_crown: '你已成为冠军',
    fail: '对战未能开始，请重试', lockedErr: '需先击败前面的拳手', loading: '正在布置擂台…', offline: '冠军之路加载失败，请重试',
    guest: '未登录：进度仅保存在本设备，且不发放金币',
  },
};

// env: host() · lang() · icon(name, size) · sound(name) · fmt(n) · fighterHTML(an, cls, punch, wear) · fighters
//   bible: { books: [{ en, zh, n, g }] } · me(): { an, wear, name } · signedIn() · coin: html of the coin
//   table(): resolves to what /bible/road says · reached(): resolves to how many stages I have beaten
//   fight(k): starts the bout; resolves to '' or a word for what went wrong ('locked', 'fail')
export function createRoad(env) {
  const lang = () => (env.lang() === 'zh' ? 'zh' : 'en');
  const w = (k, vars) => { let s = WORDS[lang()][k] ?? WORDS.en[k] ?? k; if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, String(b)); return s; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root) => root.querySelector(sel);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const nameOf = (k) => (CAST[k] ? CAST[k][lang()][0] : '');
  const titleOf = (k) => (CAST[k] ? CAST[k][lang()][1] : '');
  const rangeOf = (k) => (CAST[k] ? CAST[k][lang()][2] : '');

  let dlg = null;
  let table = null;       // the server's stages
  let reached = 0;        // how many I have beaten
  let pick = 0;           // the stage whose poster is up
  let result = null;      // { stage, win, rounds, first } : the bout just fought, until another stage is chosen
  let busy = false;
  let note = '';
  let turn = 0;

  // an animal's head, cut from its standing picture (tape.js knows where each head is)
  function headHTML(an, cls = '') {
    const f = env.fighters[an] || env.fighters[0];
    const [l, t, s] = HEADS[f.key] || [0, 0, f.w];
    const x = f.w > s ? (l / (f.w - s)) * 100 : 0, y = f.h > s ? (t / (f.h - s)) * 100 : 0;
    return `<span class="road-head${cls ? ' ' + cls : ''}" style="background-image:url('/img/boxer-${esc(f.key)}.png?v=3');background-size:${((f.w / s) * 100).toFixed(1)}% ${((f.h / s) * 100).toFixed(1)}%;background-position:${x.toFixed(1)}% ${y.toFixed(1)}%"></span>`;
  }
  const stateOf = (k) => (k < reached ? 'won' : k === reached ? 'now' : 'shut');
  // five pips for how strong a boxer is at something
  const pips = (n) => `<i class="road-pips" style="--n:${Math.max(0, Math.min(5, n))}" aria-hidden="true">${'<b></b>'.repeat(5)}</i>`;
  function meters(s) {
    const acc = Math.round(1 + 4 * Math.min(1, Math.max(0, (s.odds.heavy + s.odds.hit - 0.2) / 0.55)));
    const pace = Math.round(1 + 4 * Math.min(1, Math.max(0, (0.725 - (s.pace[0] + s.pace[1]) / 2) / 0.325)));
    const cast = s.cast > 0 ? Math.round(1 + 4 * Math.min(1, s.cast / 0.6)) : 0;
    return [['m_acc', acc], ['m_pace', pace], ['m_cast', cast]];
  }
  // the Bible as one strip, the books this boxer asks lit and the rest dull
  function stripHTML(s) {
    const books = env.bible.books;
    const [a, z] = s.books;
    const bookName = (b) => (lang() === 'zh' ? books[b].zh : books[b].en);
    const strip = books.map((bk, k) => `<i class="${k >= a && k <= z ? 'on' : ''}" style="flex:${bk.n} 1 0;--c:var(--set-${SETS[bk.g] ?? 0})"></i>`).join('');
    return `<div class="road-strip" aria-hidden="true">${strip}</div><p class="road-span">${esc(a === z ? bookName(a) : `${bookName(a)} – ${bookName(z)}`)}</p>`;
  }

  function pyramidHTML() {
    return ROWS.map((row, r) => `<div class="road-row" data-row="${r}">${row.map((k) => {
      const s = table.stages[k];
      const st = stateOf(k);
      const belt = k === table.stages.length - 1;
      return `<button class="road-node${belt ? ' belt' : ''}" type="button" role="option" data-k="${k}" data-state="${st}" aria-selected="${k === pick}" aria-label="${esc(`${w(k === 15 ? 'titleBout' : 'bout', { n: k + 1 })}: ${nameOf(k)}, ${w(st === 'won' ? 'won' : st === 'now' ? 'now' : 'locked')}`)}">
        <span class="road-medal" data-m="${belt ? 'belt' : st === 'won' ? METAL(k) : 0}">${headHTML(s.an)}</span>
        <i class="road-num num">${k + 1}</i>
      </button>`;
    }).join('')}</div>`).join('');
  }

  function posterHTML() {
    const k = pick;
    const s = table.stages[k];
    const st = stateOf(k);
    const me = env.me();
    const res = result && result.stage === k ? result : null;
    const coins = table.coins.base + table.coins.step * k + (k === table.stages.length - 1 ? table.coins.crown : 0);
    const myName = me.name || w('you');
    const head = res
      ? `<p class="road-verdict ${res.win ? 'win' : 'lose'}">${esc(res.win ? (k === 15 ? w('r_crown') : w('r_win')) : w('r_lose', { name: nameOf(k) }))}</p>`
      : `<p class="road-bout">${esc(w(k === 15 ? 'titleBout' : 'bout', { n: k + 1 }))}</p>`;
    const prize = res
      ? `<p class="road-won">${res.win ? `<span><small>${esc(w(res.first ? 'r_title' : 'wins'))}</small><b>${esc(titleOf(k))}</b></span>` : ''}${res.win && res.first && env.signedIn() ? `<span class="road-coins">${env.coin}<b class="num">+${env.fmt(coins)}</b></span>` : ''}<span class="road-rounds">${esc(w('r_rounds', { n: res.rounds }))}</span></p>`
      : `<p class="road-won"><span><small>${esc(w('wins'))}</small><b>${esc(titleOf(k))}</b></span>${st !== 'won' && env.signedIn() ? `<span class="road-coins"><small>${esc(w('prize'))}</small>${env.coin}<b class="num">+${env.fmt(coins)}</b></span>` : ''}</p>`;
    // the key: fight, fight again, the next boxer after a win, or what stands in the way
    const after = res && res.win && k + 1 < table.stages.length;
    const key = busy
      ? `<button class="btn rig-start road-go" type="button" disabled><span>${esc(w('going'))}</span></button>`
      : after
        ? `<button class="btn rig-start road-go" type="button" data-act="next"><span>${esc(w('next'))}</span></button>`
        : st === 'shut'
          ? `<button class="btn rig-start road-go" type="button" disabled><span>${esc(w('shut', { name: nameOf(reached) }))}</span></button>`
          : `<button class="btn rig-start road-go" type="button" data-act="fight"><img class="btn-bell" src="/img/bell.png?v=4" alt="" draggable="false"><span>${esc(w(res && !res.win ? 'retry' : st === 'won' ? 'again' : 'go'))}</span></button>`;
    return `
      <div class="road-bill${res ? (res.win ? ' is-win' : ' is-lose') : ''}" data-state="${st}">
        ${head}
        <div class="road-pair">
          <p class="road-side me${res && !res.win ? ' down' : ''}">${env.fighterHTML(me.an, res && res.win ? 'win' : '', false, me.wear)}<b>${esc(myName)}</b></p>
          <span class="road-mid" aria-hidden="true">${k === table.stages.length - 1 ? '<img class="road-belt" src="/img/road-belt.png?v=1" alt="" width="436" height="235" draggable="false">' : ''}<i class="road-vs">VS</i></span>
          <p class="road-side foe${st === 'shut' ? ' dark' : ''}${res && res.win ? ' down' : ''}">${env.fighterHTML(s.an, res && !res.win ? 'win' : '')}${res && res.win ? '<i class="road-ko" aria-hidden="true"></i>' : ''}<b>${esc(nameOf(k))}</b></p>
        </div>
        <div class="road-facts">
          <p class="road-ask"><small>${esc(w('asks'))}</small><b>${esc(rangeOf(k))}</b><span class="road-lv">${esc(w('level'))} ${esc(w('d_' + s.d))}</span></p>
          ${stripHTML(s)}
          <ul class="road-meters">
            <li><small>${esc(w('hp'))}</small><b class="num">${s.hp}</b></li>
            ${meters(s).map(([word, n]) => `<li><small>${esc(w(word))}</small>${pips(n)}</li>`).join('')}
          </ul>
        </div>
        ${prize}
        ${key}
        <p class="road-note${note ? ' error' : ''}" role="status">${esc(note || (!env.signedIn() ? w('guest') : ''))}</p>
      </div>`;
  }

  // Only what has changed is written: on an iPhone the page keeps its focus on the back key at the top (a tap does
  // not move it), and Safari brings a focused key back into view when what is in it is written again, so choosing a
  // boxer far down threw the page back to its top (2026-12-18, the user's phone). The page's place is kept as well.
  const put = (el, prop, v) => { if (el && el[prop] !== v) el[prop] = v; };
  function paint() {
    if (!dlg) return;
    const keep = [dlg.scrollTop, window.scrollY];
    draw();
    if (dlg.scrollTop !== keep[0]) dlg.scrollTop = keep[0];
    if (window.scrollY !== keep[1]) window.scrollTo(window.scrollX, keep[1]);
  }
  function draw() {
    const body = $('.road-body', dlg);
    put($('.road-title', dlg), 'textContent', w('title'));
    put($('.road-back span', dlg), 'textContent', w('back'));
    if (!table) { body.innerHTML = `<p class="road-wait${note ? ' error' : ''}">${esc(note || w('loading'))}</p>`; put($('.road-rank', dlg), 'innerHTML', ''); return; }
    const rank = $('.road-rank', dlg);
    const rankHTML = `<img src="/img/crown.png?v=1" alt="" width="168" height="130" draggable="false"><b>${esc(reached > 0 ? titleOf(reached - 1) : w('none'))}</b><span class="num">${esc(w('of', { a: reached, b: table.stages.length }))}</span>`;
    if (rank.dataset.html !== rankHTML) { rank.innerHTML = rankHTML; rank.dataset.html = rankHTML; }
    // the pyramid is kept while it stays the same: choosing a boxer only moves the mark, so no medal jumps
    const peak = $('.road-peak', body);
    const sig = `${lang()}|${reached}`;
    if (!peak || peak.dataset.sig !== sig) {
      body.innerHTML = `<div class="road-peak" role="listbox" aria-label="${esc(w('title'))}" data-sig="${sig}">${pyramidHTML()}</div><section class="road-card" aria-live="polite">${posterHTML()}</section>`;
    } else {
      for (const b of peak.querySelectorAll('.road-node')) b.setAttribute('aria-selected', String(Number(b.dataset.k) === pick));
      $('.road-card', body).innerHTML = posterHTML();
    }
  }
  function again(el, cls) { if (!el || reduced) return; el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  async function fight() {
    if (busy || !table) return;
    const k = pick;
    if (k > reached) return;
    busy = true; note = '';
    paint();
    const mine = turn;
    const err = await env.fight(k);
    if (turn !== mine) return;      // the page was shut, or the bout is on (the page shuts itself for it)
    busy = false;
    note = err ? w(err === 'locked' ? 'lockedErr' : 'fail') : '';
    if (err) env.sound('wrong');
    paint();
  }

  function onClick(e) {
    const node = e.target.closest('.road-node');
    if (node && !busy) {
      const k = Number(node.dataset.k);
      if (k === pick) return;
      pick = k; result = result && result.stage === k ? result : null; note = '';
      env.sound('move');
      node.focus({ preventScroll: true });      // the focus goes where the finger went, not left on the back key at the top
      paint();
      again($('.road-bill', dlg), 'swap');
      return;
    }
    const key = e.target.closest('.road-go');
    if (!key || key.disabled) return;
    if (key.dataset.act === 'next') { pick = Math.min(table.stages.length - 1, pick + 1); result = null; note = ''; env.sound('select'); paint(); again($('.road-bill', dlg), 'swap'); return; }
    if (key.dataset.act === 'fight') { env.sound('select'); fight(); }
  }

  // res: the bout just fought, { stage, win, rounds, first }, or nothing
  async function open(res = null) {
    close();
    const mine = (turn += 1);
    result = res;
    busy = false; note = '';
    dlg = document.createElement('dialog');
    dlg.className = 'road';
    dlg.setAttribute('aria-labelledby', 'road-title');
    dlg.innerHTML = `
      <div class="road-in">
        <header class="road-top">
          <button class="shop-back road-back" type="button">${env.icon('back', 18)}<span></span></button>
          <h2 class="road-title" id="road-title"></h2>
          <p class="road-rank"></p>
        </header>
        <div class="road-body"></div>
      </div>`;
    env.host().append(dlg);
    const el = dlg;
    $('.road-back', dlg).addEventListener('click', () => { env.sound('back'); close(); });
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); env.sound('back'); close(); });
    dlg.addEventListener('close', () => { if (dlg === el) close(); });
    paint();
    dlg.showModal();
    if (!res) env.sound('select');
    const [tb, got] = await Promise.all([table ? Promise.resolve(table) : env.table(), env.reached()]);
    if (turn !== mine || !dlg) return;
    if (!tb || !Array.isArray(tb.stages) || tb.stages.length !== CAST.length) { note = w('offline'); paint(); return; }
    table = tb;
    // (a bout just won counts at once, should the server's record be a moment behind)
    reached = Math.min(table.stages.length, Math.max(Number.isInteger(got) ? got : 0, res && res.win ? res.stage + 1 : 0));
    pick = res ? res.stage : Math.min(table.stages.length - 1, reached);
    paint();
    if (res) { again($('.road-bill', dlg), res.win ? 'cheer' : 'swap'); env.sound(res.win ? 'win' : 'lose'); }
  }
  function close() {
    turn += 1;
    busy = false;
    if (!dlg) return;
    const el = dlg;
    dlg = null;
    if (el.open) el.close();
    el.remove();
  }

  return {
    open, close,
    isOpen: () => !!dlg,
    refresh: () => paint(),
    stages: () => CAST.length,
    nameOf, titleOf,
  };
}
