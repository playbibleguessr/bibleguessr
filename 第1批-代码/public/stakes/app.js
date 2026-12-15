// Stakes: you are shown a question's category, you stake one of your blocks on it, and then you answer.
// A right answer puts the block on your tower. A wrong one opens the trapdoor under it.
//
// What lives where:
//   scene.js   the stage, in pixels: a lane for every player (plinth, tower, trapdoor) and the blocks' pictures
//   net.js     the connection: the server's question bank, and multiplayer rooms
//   app.js     this file: the rules, the screens, solo play and the host's side of a room
// The questions and their answers stay on the server (stakes.js there). This page is handed a round's category,
// then its question, and gets the answer back only with the verdicts.
import { createStage, drawBlock, SPRITE_W, SPRITE_H } from '/stakes/scene.js';
import { openRoom, ask } from '/stakes/net.js';
import { lifeBehind } from '/js/life.js';
import { sound, haptic, icon, avatar, barTools, getLang, countTo, typeOut, toast, ditherBehind, themeVar, playerName, swapMenu, wireSwap, followRoom, arrival, medal, trophy } from '/js/arcade.js';

// ---------- the rules ----------
const N_MIN = 3, N_MAX = 10;                    // how many questions, which is also the highest block
const T_MIN = 10, T_MAX = 120, T_STEP = 5;      // seconds to answer
const STAKE_MS = 20000;      // in a room with a time limit, this long to choose a block
const LEAD_MS = 700;         // a moment to read before a clock starts
const GRACE_MS = 1800;       // what the host allows a slow connection after the clock runs out
const MAX_PLAYERS = 16;
const ANSWER_CHARS = 60;
const SHOWN_CHARS = 18;      // how much of someone's answer the others are shown
// the bonus question is played with one of three wagers: nothing, half the top block, or all of it
const wagers = (n) => [0, Math.ceil(n / 2), n];
const maxScore = (n, bonus) => (n * (n + 1)) / 2 + (bonus ? n : 0);

// A player's game so far is written as one letter for each finished round: a to j for a stake of 1 to 10, and
// x, y, z for the three bonus wagers. A capital letter is a right answer. Everything else about a player (their
// total, the blocks they still hold, their tower) is worked out from it.
const HIST = /^[a-jA-JxyzXYZ]{0,11}$/;
const letterFor = (value, ok) => { const ch = String.fromCharCode(96 + value); return ok ? ch.toUpperCase() : ch; };
const bonusLetter = (k, ok) => (ok ? 'XYZ' : 'xyz')[Math.max(0, k)];
function readHist(hist, n) {
  const used = new Set();
  const segs = [];       // the tower, foot first: a block's value, or { bonus } for a bonus block
  const rounds = [];     // { v, ok, bonus }
  let total = 0;
  let cut = 0;           // points a lost bonus took off the total
  for (const ch of String(hist || '')) {
    const low = ch.toLowerCase();
    const ok = ch !== low;
    const b = 'xyz'.indexOf(low);
    if (b >= 0) {
      const v = wagers(n)[b];
      total += ok ? v : -v;
      if (ok && v > 0) segs.push({ bonus: v });
      if (!ok) cut = v;
      rounds.push({ v, ok, bonus: true });
    } else {
      const v = low.charCodeAt(0) - 96;
      used.add(v);
      if (ok) { segs.push(v); total += v; }
      rounds.push({ v, ok, bonus: false });
    }
  }
  const have = [];
  for (let v = 1; v <= n; v++) if (!used.has(v)) have.push(v);
  return { total, have, segs, cut, rounds };
}

// ---------- small helpers ----------
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, p) => a + (b - a) * p;
const int = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
const range = (n) => Array.from({ length: n }, (_, k) => k + 1);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const touchy = matchMedia('(hover: none), (max-width: 699px)');   // a phone: the keyboard comes when the field is tapped, not before
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};
const cleanText = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ANSWER_CHARS);
// A name as it goes into the host's list: nothing that is not a printed character, and at most 14 of them.
function cleanName(s) {
  let out = '';
  for (const ch of String(s).normalize('NFC').trim()) {
    const c = ch.codePointAt(0);
    if (c < 32 || c === 127 || (c >= 0xD800 && c <= 0xDFFF)) continue;
    if (out.length + ch.length > 14) break;
    out += ch;
  }
  return out.trim();
}
// two pictures the shared set does not have, drawn the same way: a 12 x 12 grid, one <rect> for each run
const OWN_ICONS = {
  users: ['............', '...###......', '..#####..##.', '..#####.####', '..#####.####', '...###...##.', '............', '.#######.##.', '#########.##', '#########.##', '#########.##', '............'],
  door: ['............', '.##########.', '.#........#.', '.#.######.#.', '.#.#....#.#.', '.#.#....#.#.', '.#.#....#.#.', '.#.#..#.#.#.', '.#.#....#.#.', '.#.#....#.#.', '.#.######.#.', '.##########.'],
};
function ownIcon(name, size = 0) {
  let out = '';
  OWN_ICONS[name].forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '#') continue;
      let w = 1;
      while (row[x + w] === '#') w++;
      out += `<rect x="${x}" y="${y}" width="${w}" height="1"/>`;
      x += w;
    }
  });
  return `<svg class="ico" viewBox="0 0 12 12"${size ? ` width="${size}" height="${size}"` : ''} fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${out}</svg>`;
}

// ---------- words ----------
// English is plain and short. The Chinese is written for the screen it is on, not translated from the English.
const T = {
  en: {
    title: 'How sure are you?', s1: 'Category', s2: 'Stake', s3: 'Answer',
    solo: 'Solo', multi: 'Multiplayer', best: 'Best', seats: '2–16 players', back: 'Back',
    o_n: 'Questions', o_t: 'Time per question', o_bonus: 'Bonus round', o_bible: 'Bible only',
    t_0: 'No limit', secs: '{n}s', settings: 'Settings',
    c_n: '{n} questions', c_bonus: 'Bonus round', c_bible: 'Bible only', c_mixed: 'All topics',
    start: 'Start', dealing: 'Dealing', e_deal: 'The questions did not load. Try again.',
    qPre: 'Q', qPost: '', bonusRound: 'Bonus', score: 'Score', rank: 'Place',
    cat: 'Category', pick: 'Pick a block', last: 'Last block', bonusAsk: 'How much?', bonusOdds: 'Right +{v} · wrong −{v}', bonusZero: 'Nothing to lose',
    stake: 'Stake {v}', stakeNone: 'Stake', yours: 'Your blocks', staked: 'Staked {v}',
    waitN: 'Waiting for {n}', waitAll: 'Everyone is in', goOn: 'Go on',
    answerPh: 'Your answer', answer: 'Answer', youSaid: 'You: {x}',
    judging: 'Checking', trouble: 'Bad connection. Retrying',
    right: 'Right', wrong: 'Wrong', noAnswer: 'No answer', ans: 'Answer', said: 'You said',
    next: 'Next', toBonus: 'Bonus round', finish: 'Results', waitHost: 'Waiting for the host',
    again: 'Play again', newBest: 'New best', recap: 'Round by round', menu: 'Menu',
    r_0: 'Rubble', r_1: 'Bungalow', r_2: 'Townhouse', r_3: 'High-rise', r_4: 'Skyscraper',
    wins: '{name} wins', youWin: 'You win', tie: 'A tie at the top', place: '#{n}',
    watching: 'The table is full. You are watching.',
    lost: 'That game was lost. Start a new one.',
    you: 'You', clock: 'Time left',
    name: 'Nickname', namePh: 'Up to 14 characters', create: 'Create a room', createBtn: 'Create',
    join: 'Join a room', joinBtn: 'Join', codePh: '0000',
    room: 'Room', scan: 'Scan to join', copy: 'Copy link', copied: 'Copied', host: 'Host', open: 'Open seat',
    waitStart: 'Waiting for the host to start', waitHostIn: 'Waiting for the host',
    e_name: 'Enter a nickname first', e_code: 'A room number has 4 digits', e_none: 'No such room', e_full: 'That room is full', e_net: 'Cannot reach the server. Try again.',
    connecting: 'Connecting', hostGone: 'The host left. The room is closed.', closed: 'The host left. The room is closed.',
    reconnecting: 'Connection lost. Reconnecting',
    leave: 'Leave', leaveRoom: 'Leave room', leaveSure: 'Leave?',
    away: 'Away', stakedSt: 'Staked', answeredSt: 'Answered', stage: 'The table', more: 'More players',
  },
  zh: {
    title: '有几成把握？', s1: '看类别', s2: '下注', s3: '答题',
    solo: '单人', multi: '联机', best: '最高分', seats: '2–16 人', back: '返回',
    o_n: '题数', o_t: '每题时间', o_bonus: '加分题', o_bible: '只出圣经题',
    t_0: '不限时', secs: '{n} 秒', settings: '设置',
    c_n: '{n} 题', c_bonus: '有加分题', c_bible: '只出圣经题', c_mixed: '综合题',
    start: '开始', dealing: '出题中', e_deal: '题目没加载出来，再试一次',
    qPre: '第', qPost: '题', bonusRound: '加分题', score: '得分', rank: '排名',
    cat: '类别', pick: '选积木下注', last: '最后一块', bonusAsk: '押多少？', bonusOdds: '答对 +{v}，答错 −{v}', bonusZero: '不押，不赔',
    stake: '押 {v}', stakeNone: '下注', yours: '我的积木', staked: '已押 {v}',
    waitN: '还差 {n} 人', waitAll: '人齐了', goOn: '不等了',
    answerPh: '输入答案', answer: '确定', youSaid: '你答：{x}',
    judging: '判分中', trouble: '网络不稳，重试中',
    right: '答对了', wrong: '答错了', noAnswer: '没作答', ans: '答案', said: '你答',
    next: '下一题', toBonus: '加分题', finish: '看结果', waitHost: '等房主',
    again: '再来一局', newBest: '新纪录', recap: '每题回顾', menu: '菜单',
    r_0: '一片废墟', r_1: '小平房', r_2: '小洋楼', r_3: '高楼', r_4: '摩天大楼',
    wins: '{name} 赢了', youWin: '你赢了', tie: '并列第一', place: '第 {n} 名',
    watching: '满员了，先观战',
    lost: '这局断了，重开一局',
    you: '我', clock: '剩余时间',
    name: '昵称', namePh: '最多 14 个字', create: '创建房间', createBtn: '创建',
    join: '加入房间', joinBtn: '加入', codePh: '0000',
    room: '房间号', scan: '扫码加入', copy: '复制链接', copied: '已复制', host: '房主', open: '空位',
    waitStart: '等房主开始', waitHostIn: '等房主',
    e_name: '先填昵称', e_code: '房间号是 4 位数字', e_none: '没有这个房间', e_full: '房间满了', e_net: '连不上服务器，再试一次',
    connecting: '连接中', hostGone: '房主走了，房间已解散', closed: '房主走了，房间已解散',
    reconnecting: '断线了，重连中',
    leave: '退出', leaveRoom: '退出房间', leaveSure: '确定退出？',
    away: '掉线', stakedSt: '已下注', answeredSt: '答好了', stage: '牌桌', more: '更多玩家',
  },
};
// One language for every game on the site, kept in the browser under one key that all the games read and write.
let lang = getLang();
const t = (key, vars = {}) => (T[lang][key] ?? T.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const L = (pair) => (pair ? pair[lang === 'zh' ? 1 : 0] || pair[0] || '' : '');
const dots = '<i class="busy"></i>';

// Where a Bible answer is found comes from the server as "Gen 6:14". In Chinese the book gets its Chinese name.
const BOOKS_ZH = Object.fromEntries('Gen 创世记|Exod 出埃及记|Lev 利未记|Num 民数记|Deut 申命记|Josh 约书亚记|Judg 士师记|Ruth 路得记|1 Sam 撒母耳记上|2 Sam 撒母耳记下|1 Kgs 列王纪上|2 Kgs 列王纪下|1 Chr 历代志上|2 Chr 历代志下|Ezra 以斯拉记|Neh 尼希米记|Esth 以斯帖记|Job 约伯记|Ps 诗篇|Prov 箴言|Eccl 传道书|Song 雅歌|Isa 以赛亚书|Jer 耶利米书|Lam 耶利米哀歌|Ezek 以西结书|Dan 但以理书|Hos 何西阿书|Joel 约珥书|Amos 阿摩司书|Obad 俄巴底亚书|Jonah 约拿书|Mic 弥迦书|Nah 那鸿书|Hab 哈巴谷书|Zeph 西番雅书|Hag 哈该书|Zech 撒迦利亚书|Mal 玛拉基书|Matt 马太福音|Mark 马可福音|Luke 路加福音|John 约翰福音|Acts 使徒行传|Rom 罗马书|1 Cor 哥林多前书|2 Cor 哥林多后书|Gal 加拉太书|Eph 以弗所书|Phil 腓立比书|Col 歌罗西书|1 Thess 帖撒罗尼迦前书|2 Thess 帖撒罗尼迦后书|1 Tim 提摩太前书|2 Tim 提摩太后书|Titus 提多书|Phlm 腓利门书|Heb 希伯来书|Jas 雅各书|1 Pet 彼得前书|2 Pet 彼得后书|1 John 约翰一书|2 John 约翰二书|3 John 约翰三书|Jude 犹大书|Rev 启示录'
  .split('|').map((s) => { const k = s.lastIndexOf(' '); return [s.slice(0, k), s.slice(k + 1)]; }));
function refText(ref) {
  if (!ref || lang !== 'zh') return ref || '';
  const m = /^((?:[123] )?[A-Za-z]+) (.+)$/.exec(ref);
  return m && BOOKS_ZH[m[1]] ? `${BOOKS_ZH[m[1]]} ${m[2]}` : ref;
}

// ---------- who is playing ----------
const kept = store.get('clack-stakes-me', null);
const me = kept && typeof kept.id === 'string' ? kept : { id: Math.random().toString(36).slice(2, 10), name: '' };
// the name typed in any of the games is offered in all of them
me.name = cleanName(playerName.get() || me.name || (store.get('clack-atlas-me', null) || store.get('clack-bible-me', null) || {}).name || '');
store.set('clack-stakes-me', me);
// A player's colour and face come from where they sit: the order they came to the table in.
const seatOf = (id) => (S.st ? Math.max(0, S.st.pl.findIndex((x) => x[0] === id)) : 0);

// ---------- the page ----------
const app = $('#app');
const hud = $('#hud');
const stageEl = $('#stage');
const stageTop = $('#stage-top');
const lanesEl = $('#lanes');
const deck = $('#deck');
const rimEl = $('#rim');
const netFlag = $('#net-flag');
const stage = createStage(lanesEl);
// the page's own backdrop: one colour dithered into another
const backdropEl = document.createElement('div');
backdropEl.className = 'backdrop';
backdropEl.setAttribute('aria-hidden', 'true');
document.body.prepend(backdropEl);
lifeBehind(backdropEl, 'dusk');      // the backdrop is the picture of the town at dusk (stakes.css); this is what moves in it
const pagePaint = { paint() {} };
const stagePaint = { paint() {} };      // the stage has no backdrop of its own: it is a window onto the page's
// your own lane stands in a lit column: every other pixel of it is paper
function paintSpot() {
  const c = document.createElement('canvas');
  c.width = 2; c.height = 2;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255, 222, 150, 0.3)';
  g.fillRect(0, 0, 1, 1); g.fillRect(1, 1, 1, 1);
  lanesEl.style.setProperty('--spot', `url(${c.toDataURL()})`);
}
paintSpot();
new ResizeObserver(() => { stage.fit(); paintNav(); }).observe(lanesEl);
// when there are more lanes than fit, two keys move the strip a lane at a time
const navPrev = $('#lanes-prev'), navNext = $('#lanes-next');
navPrev.innerHTML = icon('back', 24);
navNext.innerHTML = icon('back', 24);
function paintNav() {
  const on = stage.scrolls;
  navPrev.hidden = navNext.hidden = !on;
  if (!on) return;
  const el = stage.rest;
  navPrev.disabled = el.scrollLeft <= 2;
  navNext.disabled = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
  stageEl.style.setProperty('--lane-edge', `${el.offsetLeft + 4}px`);
  navPrev.setAttribute('aria-label', t('more'));
  navNext.setAttribute('aria-label', t('more'));
}
navPrev.addEventListener('click', () => { stage.scrollBy(-1); paintNav(); });
navNext.addEventListener('click', () => { stage.scrollBy(1); paintNav(); });
stage.rest.addEventListener('scroll', paintNav, { passive: true });

// ---------- the lanes ----------
let tableOn = '';          // 'demo' | 'lobby' | 'play' | 'final'
let lanesNow = { ids: [], me: '' };
function setLanes(ids, mine, ghosts = 0) {
  lanesNow = { ids, me: mine };
  const list = ids.map((id) => ({ id, me: id === mine }));
  for (let k = 0; k < ghosts; k++) list.push({ id: `ghost-${k}`, ghost: true });
  app.dataset.lanes = list.length > 4 ? 'many' : 'few';
  stage.setLanes(list);
  for (let k = 0; k < ghosts; k++) setPlate(`ghost-${k}`, `<span class="nm">${t('open')}</span>`, 'ghost');
  paintNav();
}
const lanesChanged = (st) => st.pl.length !== lanesNow.ids.length || st.pl.some((x, k) => x[0] !== lanesNow.ids[k]);
// A plate is written again only when what it says has changed, so a total that is counting up is left alone.
const plateSeen = new WeakMap();
function setPlate(id, html, cls = '') {
  const el = stage.plate(id);
  if (!el) return;
  const key = `${cls}|${html}`;
  if (plateSeen.get(el) === key) return;
  plateSeen.set(el, key);
  el.innerHTML = html;
  const lane = stage.lane(id);
  lane.classList.toggle('away', cls === 'away');
  lane.classList.toggle('ghost', cls === 'ghost');
}
// what a plate says: the face, the total, the name and (in a room) one line for what they have done
function plateHTML(x, total, line) {
  return `${avatar(x[0], seatOf(x[0]))}<b class="pts">${total === null ? '' : total}</b><span class="nm">${esc(x[1])}</span>${line ? `<span class="st ${line.cls || ''}">${line.ico ? icon(line.ico) : ''}${line.html || esc(line.text || '')}</span>` : ''}`;
}
function paintPlates() {
  const st = S.st;
  if (!st) return;
  const p = S.play;
  const final = S.view === 'final';
  const lobby = S.view === 'lobby';
  const upTo = final ? 99 : p && p.shown ? st.r + 1 : st.r;
  const totals = st.pl.map((x) => readHist(x[2].slice(0, upTo), st.n).total);
  st.pl.forEach((x, k) => {
    let line = null;
    if (!solo()) {
      if (!x[5]) line = { text: t('away') };
      else if (lobby) line = x[0] === st.h ? { ico: 'crown', text: t('host') } : x[0] === me.id ? { text: t('you') } : { html: '&nbsp;' };
      else if (final) { const place = totals.filter((v) => v > totals[k]).length + 1; line = { ico: place === 1 ? 'crown' : '', text: t('place', { n: place }) }; }
      else if (p && p.phase === 'show') { const did = roundOf(x, st); line = { ico: did.ok ? 'check' : 'cross', text: x[4] || '—', cls: did.ok ? 'ok' : 'no' }; }
      else if (p && p.phase === 'cat') line = x[3] >= 1 ? { ico: 'check', text: t('stakedSt'), cls: 'ok' } : { html: dots };
      else if (p && p.phase === 'ask') line = x[3] >= 2 ? { ico: 'check', text: t('answeredSt'), cls: 'ok' } : { html: dots };
      else line = { html: dots };
    }
    const shown = solo() && !me.name ? [x[0], t('you'), ...x.slice(2)] : x;
    setPlate(x[0], plateHTML(shown, lobby ? null : totals[k], line), x[5] ? '' : 'away');
  });
}

// ---------- the stage when no game is on ----------
// On the menu and the screens before a game the stage plays the game to itself: a category comes up, a block goes
// on the trapdoor, and it is right or wrong. Three beats, and the three words over it light up in turn.
const DEMO_CATS = [['History', '历史'], ['Space', '太空'], ['Animals', '动物'], ['Music', '音乐'], ['Genesis', '创世记'], ['Sports', '体育'], ['Food & drink', '饮食'], ['Film & TV', '影视'], ['Paul', '保罗'], ['Literature', '文学']];
const demo = { n: 0, have: [], total: 0, run: 0, step: 0, cat: DEMO_CATS[0] };
function demoPlate() { setPlate('demo', `${avatar(me.id, 0)}<b class="pts">${demo.total}</b>`); }
function demoWords() {
  stageTop.innerHTML = `<div class="steps">${[1, 2, 3].map((k) => `<span class="chip${demo.step === k ? ' on' : ''}" data-s="${k}"><b>${k}</b>${t(`s${k}`)}</span>`).join('')}</div><span class="chip ink demo-cat" id="demo-cat">${esc(L(demo.cat))}</span>`;
}
function demoStep(k) { demo.step = k; $$('.steps .chip', stageTop).forEach((el) => el.classList.toggle('on', Number(el.dataset.s) === k)); }
function demoStart(n = S.cfg.n) {
  if (tableOn === 'demo' && demo.n === n) { demoWords(); return; }
  tableOn = 'demo';
  Object.assign(demo, { n, have: range(n), total: 0, run: demo.run + 1, step: 0 });
  setLanes(['demo'], 'demo');
  stage.setMost(Math.min(n, 6));
  stage.setStake('demo', null);
  stage.setTower('demo', reduced ? [{ v: 3 }, { v: 1 }] : []);
  if (reduced) { stage.setStake('demo', { v: Math.min(n, 5) }); demo.total = 4; }
  demoPlate();
  demoWords();
  if (!reduced) demoLoop(demo.run);
}
async function demoLoop(run) {
  const over = () => run !== demo.run || tableOn !== 'demo';
  await wait(500);
  while (!over()) {
    demo.cat = DEMO_CATS[Math.floor(Math.random() * DEMO_CATS.length)];
    const chip = $('#demo-cat');
    if (chip) { chip.textContent = L(demo.cat); chip.classList.remove('step-in'); void chip.offsetWidth; chip.classList.add('step-in'); }
    demoStep(1);
    await wait(800);
    if (over()) return;
    const v = demo.have[Math.floor(Math.random() * demo.have.length)];
    demo.have = demo.have.filter((x) => x !== v);
    demoStep(2);
    stage.setStake('demo', { v }, { hop: true });
    await wait(900);
    if (over()) return;
    demoStep(3);
    if (Math.random() < 0.64) {
      await stage.win('demo', { onLand: () => { if (over()) return; stage.jolt('demo', 'flash'); stage.float('demo', `+${v}`, 'up'); demo.total += v; demoPlate(); } });
    } else {
      await stage.lose('demo', { onGone: () => { if (!over()) stage.jolt('demo', 'shake'); } });
    }
    await wait(1100);
    if (over()) return;
    if (!demo.have.length) {
      // every block has been played: the tower is cleared away and it starts again
      await wait(1200);
      if (over()) return;
      stage.setTower('demo', []);
      Object.assign(demo, { have: range(demo.n), total: 0 });
      demoPlate();
    }
  }
}

// ---------- top bar ----------
$('.bar-home').insertAdjacentHTML('afterbegin', icon('back', 24));
barTools({ onLang: (next) => { lang = next; render(); paintNav(); } });
window.addEventListener('clack-theme', () => { pagePaint.paint(); stagePaint.paint(); paintSpot(); });
window.addEventListener('pageshow', (e) => { if (e.persisted) { pagePaint.paint(); stagePaint.paint(); paintSpot(); if (getLang() !== lang) { lang = getLang(); render(); } } });

// ---------- state ----------
// n: how many questions; t: seconds to answer (0 = no limit); bonus: the bonus question at the end; bible: Bible questions only
const DEFAULT_CFG = { n: 10, t: 30, bonus: true, bible: false };
function tidyCfg(c) {
  const src = c && typeof c === 'object' ? c : {};
  const n = Number.isFinite(src.n) ? clamp(Math.round(src.n), N_MIN, N_MAX) : DEFAULT_CFG.n;
  const secs = !Number.isFinite(src.t) ? DEFAULT_CFG.t : src.t > 0 ? clamp(Math.round(src.t / T_STEP) * T_STEP, T_MIN, T_MAX) : 0;
  return { n, t: secs, bonus: typeof src.bonus === 'boolean' ? src.bonus : DEFAULT_CFG.bonus, bible: typeof src.bible === 'boolean' ? src.bible : DEFAULT_CFG.bible };
}
const S = {
  view: '',              // menu | setup | entry | lobby | play | final
  mode: 'solo',          // solo | multi
  cfg: tidyCfg(store.get('clack-stakes-cfg', null)),
  st: null,              // the game as the host last told it (in a solo game this page is the host)
  play: null,            // the round on screen, as this player has it
  rounds: [],            // this player's game so far, for the summary
  newBest: false,
  room: null, code: '', isHost: false,
  error: '', notice: '',
  arrive: null,          // { code, key }: a room we followed here from another game and have not walked into yet
};
// A new screen steps in. The stage stays where it is; what changes is the deck.
function setView(v, cls) {
  const fresh = S.view !== v;
  S.view = v;
  document.body.dataset.view = v;
  const front = v === 'menu' || v === 'setup' || v === 'entry';
  app.toggleAttribute('data-front', front);
  hud.hidden = v !== 'play';
  if (v !== 'play') hud.innerHTML = '';
  if (!front) stageTop.innerHTML = '';
  if (v !== 'play') rimEl.classList.remove('on');
  stageEl.setAttribute('aria-label', t('stage'));
  deck.className = `deck ${cls}${fresh && !reduced ? ' step-in' : ''}`;
  disarm();
  if (fresh) window.scrollTo(0, 0);
  return fresh;
}
const solo = () => S.mode === 'solo';
// what has stepped in is in: the class comes off, so the next step-in starts from nothing
document.addEventListener('animationend', (e) => { if (e.animationName === 'step-in' && e.target instanceof Element) e.target.classList.remove('step-in'); });

function render() {
  if (S.view === 'menu') renderMenu();
  else if (S.view === 'setup') renderSetup();
  else if (S.view === 'entry') renderEntry();
  else if (S.view === 'lobby') { if (S.st) renderLobby(); else renderWaiting(); }
  else if (S.view === 'final') renderFinal();
  else if (S.view === 'play') { paintHud(); paintCard(true); paintAct(true); paintRack(true); paintPlates(); if (S.play) paintClock(S.play.ends - Date.now(), true); }
  netFlag.textContent = t('reconnecting');
}

// ---------- leaving ----------
// Leaving a game that is on (or, for a host, a room with people in it) takes two presses: the first asks.
let armed = null;
let armTimer = 0;
function disarm() {
  clearTimeout(armTimer);
  if (armed && armed.isConnected) { armed.classList.remove('warn'); const s = $('span', armed); if (s) s.textContent = armed.dataset.label || ''; }
  armed = null;
}
function pressLeave(btn) {
  const sure = S.view === 'play' || (S.room && S.isHost && S.st && S.st.pl.length > 1);
  if (!sure || armed === btn) { disarm(); leaveGame(); return; }
  disarm();
  armed = btn;
  btn.classList.add('warn');
  const s = $('span', btn);
  if (s) { btn.dataset.label = s.textContent; s.textContent = t('leaveSure'); }
  sound.play('warn');
  armTimer = setTimeout(disarm, 2600);
}
const backHTML = (key = 'back') => `<button class="back" id="back" type="button">${icon('back', 18)}<span>${t(key)}</span></button>`;

// ---------- menu ----------
function renderMenu() {
  setView('menu', 'front');
  demoStart();
  const best = store.get('clack-stakes-best', null);
  deck.innerHTML = `
    <h1 class="title">${t('title')}</h1>
    ${S.notice ? `<p class="notice-box" role="alert">${icon('skull', 24)}<span>${esc(S.notice)}</span></p>` : ''}
    <nav class="modes">
      <button class="mode-card" type="button" data-mode="solo"><span class="m-ico">${icon('user', 36)}</span><span class="m-name">${t('solo')}</span>${best && best.max > 0 ? `<span class="m-sub">${t('best')} <b class="num">${int(best.total)}</b>/${int(best.max)}</span>` : ''}</button>
      <button class="mode-card" type="button" data-mode="multi"><span class="m-ico">${ownIcon('users', 36)}</span><span class="m-name">${t('multi')}</span><span class="m-sub">${t('seats')}</span></button>
    </nav>`;
  S.notice = '';
  $$('.mode-card', deck).forEach((b) => b.addEventListener('click', () => {
    S.mode = b.dataset.mode;
    if (solo()) renderSetup(); else renderEntry();
  }));
}

// ---------- options ----------
// the time slider runs from 10 seconds to 2 minutes, and one step past the end means "no limit"
const T_OFF = T_MAX + T_STEP;
const timeText = (v) => (v > T_MAX ? t('t_0') : t('secs', { n: v }));
const fillTo = (v, min, max) => `${Math.round(((v - min) / (max - min)) * 100)}%`;
function optionsHTML(cfg) {
  const slider = (key, label, min, max, step, value, text) => `
    <div class="opt opt-range"><label for="opt-${key}">${label}</label>
      <input class="range" type="range" id="opt-${key}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}" aria-valuetext="${esc(text)}" style="--fill-to:${fillTo(value, min, max)}">
      <b class="val${key === 'n' ? ' num' : ''}" id="val-${key}">${text}</b>
    </div>`;
  const toggle = (key, label, on) => `
    <div class="opt"><span id="lab-${key}">${label}</span><button class="switch" type="button" role="switch" id="opt-${key}" data-key="${key}" aria-checked="${on}" aria-labelledby="lab-${key}"><i></i></button></div>`;
  const tv = cfg.t || T_OFF;
  return slider('n', t('o_n'), N_MIN, N_MAX, 1, cfg.n, String(cfg.n))
    + slider('t', t('o_t'), T_MIN, T_OFF, T_STEP, tv, timeText(tv))
    + toggle('bonus', t('o_bonus'), cfg.bonus)
    + toggle('bible', t('o_bible'), cfg.bible);
}
// the same choices as a guest sees them: not theirs to change, so plain plates
function rulesHTML(cfg) {
  return `<div class="roster">${[t('c_n', { n: cfg.n }), cfg.t ? t('secs', { n: cfg.t }) : t('t_0'), cfg.bonus ? t('c_bonus') : '', cfg.bible ? t('c_bible') : t('c_mixed')].filter(Boolean).map((s) => `<span class="chip">${s}</span>`).join('')}</div>`;
}
// onChange runs when a choice is settled: a slider let go, a switch thrown
function wireOptions(onChange) {
  $$('.range', deck).forEach((el) => {
    const key = el.dataset.key;
    const read = () => {
      const v = Number(el.value);
      const text = key === 't' ? timeText(v) : String(v);
      const changed = $(`#val-${key}`).textContent !== text;
      S.cfg[key] = key === 't' ? (v > T_MAX ? 0 : v) : v;
      $(`#val-${key}`).textContent = text;
      el.setAttribute('aria-valuetext', text);
      el.style.setProperty('--fill-to', fillTo(v, Number(el.min), Number(el.max)));
      return changed;
    };
    el.addEventListener('input', () => {
      if (!read()) return;
      sound.note(key === 'n' ? S.cfg.n : Math.round(Number(el.value) / T_STEP) % 10, 0.5);
      if (key === 'n' && tableOn === 'demo') demoStart(S.cfg.n);     // the stage plays with as many blocks as there are questions
    });
    el.addEventListener('change', () => { read(); store.set('clack-stakes-cfg', S.cfg); if (onChange) onChange(); });
  });
  $$('.switch', deck).forEach((el) => el.addEventListener('click', () => {
    const key = el.dataset.key;
    S.cfg[key] = !S.cfg[key];
    el.setAttribute('aria-checked', String(S.cfg[key]));
    store.set('clack-stakes-cfg', S.cfg);
    if (onChange) onChange();
  }));
}

function renderSetup() {
  setView('setup', 'front');
  demoStart();
  deck.innerHTML = `
    ${backHTML()}
    <h1 class="title small">${t('solo')}</h1>
    <section class="panel"><div class="opts">${optionsHTML(S.cfg)}</div></section>
    <button class="btn wide" id="start" type="button">${icon('play', 24)}<span>${t('start')}</span></button>
    <p class="error" id="setup-note" role="alert"></p>`;
  $('#back').addEventListener('click', renderMenu);
  wireOptions();
  $('#start').addEventListener('click', startSolo);
}

// ---------- solo ----------
// A solo game runs on the same engine as a room: this page is the host, with one player, and what the host
// would broadcast is simply applied here (see hostSend).
let ioLoading = null;
const loadIo = () => (ioLoading ||= new Promise((resolve) => {
  if (window.io) { resolve(true); return; }
  const s = document.createElement('script');
  s.src = '/socket.io/socket.io.js';
  s.onload = () => resolve(true);
  s.onerror = () => { ioLoading = null; resolve(false); };
  document.head.append(s);
}));
async function startSolo() {
  const btn = $('#start');
  const note = $('#setup-note');
  if (!btn || btn.disabled) return;
  const label = $('span', btn);
  const fail = () => {
    if (S.view !== 'setup') return;
    btn.disabled = false; label.textContent = t('start'); label.classList.remove('busy');
    note.textContent = t('e_deal');
    sound.play('wrong');
    btn.classList.remove('shake'); void btn.offsetWidth; btn.classList.add('shake');
  };
  btn.disabled = true;
  note.textContent = '';
  label.textContent = t('dealing'); label.classList.add('busy');
  if (!(await loadIo())) { fail(); return; }
  if (S.view !== 'setup') return;
  S.mode = 'solo';
  S.isHost = true;
  S.room = null;
  S.st = null;
  hostInit();
  host.players.set(me.id, newPlayer(me.name || t('you')));
  if (!(await hostStart())) { S.isHost = false; fail(); } else sound.play('start');
}

// ---------- the round on screen ----------
const myRow = () => (S.st ? S.st.pl.find((x) => x[0] === me.id) || null : null);
const isBonus = (st) => !!st.bo && st.r === st.n;
const roundsIn = (st) => st.n + (st.bo ? 1 : 0);
const seg = (s) => (typeof s === 'number' ? { v: s } : { v: s.bonus, bonus: true });
// what this player can stake in the round on screen
function myOptions() {
  const st = S.st;
  const row = myRow();
  if (!st || !row) return [];
  return isBonus(st) ? wagers(st.n) : readHist(row[2].slice(0, st.r), st.n).have;
}
const lowest = () => { const o = myOptions(); return o.length ? Math.min(...o) : null; };
function rankOf(st, upTo) {
  const totals = st.pl.map((x) => [x[0], readHist(x[2].slice(0, upTo), st.n).total]);
  const mine = totals.find((x) => x[0] === me.id);
  return mine ? { place: totals.filter((x) => x[1] > mine[1]).length + 1, of: totals.length } : null;
}

// Put the stage the way the host's list says it is: a lane for everyone, their towers as they stood after
// `upTo` rounds.
function layTable(st, upTo) {
  setLanes(st.pl.map((x) => x[0]), me.id);
  stage.setMost(roundsIn(st));
  for (const x of st.pl) stage.setTower(x[0], readHist(x[2].slice(0, upTo), st.n).segs.map(seg));
  paintPlates();
}

// The parts of a round's screen are made once and then only written into, so that a field being typed in is
// never rebuilt under the fingers.
function playShell() {
  if ($('#qbox')) return;
  hud.innerHTML = `
    <button class="btn alt small hud-back" id="back" type="button">${icon('back', 18)}<span></span></button>
    <div class="hud-round"><p class="hud-q" id="hq"></p><ol class="pips" id="pips"></ol></div>
    <div class="clock hud-clock" id="clock" role="timer" hidden><b class="num"></b><div class="meter flow"><i></i></div></div>
    <div class="hud-score"><p class="hud-rank" id="hrank" hidden><small></small><b class="num"></b></p><p class="hud-pts"><small id="hpts-l"></small><b class="num" id="total">0</b></p></div>`;
  deck.innerHTML = `
    <div class="dialog q-box" id="qbox"></div>
    <div class="act" id="act"></div>
    <div class="rackbox" id="rackbox">
      <div class="rack-head"><p class="hint" id="hint"></p><span class="keys" aria-hidden="true"><kbd class="key">←</kbd><kbd class="key">→</kbd><kbd class="key">Enter</kbd></span><button class="btn" id="lock" type="button"></button></div>
      <div class="rack" id="rack" role="radiogroup"></div>
    </div>`;
  $('#back').addEventListener('click', () => pressLeave($('#back')));
  $('#lock').addEventListener('click', () => lockStake());
  cardKey = ''; actKey = ''; rackKey = '';
}

// A new round, or walking into one that is already going.
function beginRound(st) {
  stopClock();
  tableOn = 'play';
  S.play = { r: st.r, phase: 'cat', pick: null, locked: false, sent: false, text: '', ends: 0, span: 0, shown: false, mineDone: false };
  if (st.r === 0) S.rounds = [];
  if (setView('play', 'play')) deck.innerHTML = '';
  playShell();
  layTable(st, st.r);
  for (const x of st.pl) stage.setStake(x[0], null);
  enterCat(st, st.ph !== 'cat');
  return S.play;
}
function enterCat(st, passing = false) {
  const p = S.play;
  p.phase = 'cat';
  paintCovers(st);
  if (passing) return;
  if (st.left) { p.span = st.span || STAKE_MS; p.ends = Date.now() + st.left; startClock(); }
  paintAll();
  sound.play('turn');
  // one block left is no choice: it is put on the trapdoor, and the player only has to say go
  const only = myRow() && !isBonus(st) ? myOptions() : [];
  if (only.length === 1) pickStake(only[0], true);
}
function paintAll(fresh = false) { paintHud(); paintCard(); paintAct(fresh); paintRack(); paintPlates(); }
// the others' stakes are covered until the answer: a crate with a question mark on the trapdoor of everyone who has staked
function paintCovers(st) {
  for (const x of st.pl) {
    if (x[0] === me.id) continue;
    stage.setStake(x[0], x[3] >= 1 ? { v: 0, cover: true } : null, { hop: true });
  }
}

// ----- staking -----
let flight = 0;
function pickStake(value, quiet = false) {
  const p = S.play;
  if (S.view !== 'play' || !p || p.phase !== 'cat' || p.locked) return;
  if (value !== null && !myOptions().includes(value)) return;
  if (p.pick === value) return;
  const from = value === null ? null : $(`.blk[data-v="${value}"]`, deck);
  const rect = from && from.offsetParent ? from.getBoundingClientRect() : null;
  p.pick = value;
  const run = ++flight;
  if (value === null) { stage.setStake(me.id, null); if (!quiet) sound.play('back'); } else {
    const b = { v: value, bonus: isBonus(S.st) };
    stage.setStake(me.id, null);
    if (!quiet) { sound.play('select'); haptic('tap'); }
    fly(b, rect, () => { if (run === flight && S.play === p && p.pick === value) stage.setStake(me.id, b, { hop: true, cursor: !p.locked }); });
  }
  paintRack();
}
// the block leaves the rack and crosses to the trapdoor in a few steps
function fly(b, from, arrive) {
  const to = stage.spot(me.id);
  if (reduced || !from || !to) { arrive(); return; }
  const c = document.createElement('canvas');
  c.className = 'px fly';
  drawBlock(c, b);
  document.body.append(c);
  const steps = 4;
  let k = 0;
  const place = () => {
    const q = k / steps;
    const w = Math.round(lerp(from.width, to.width, q));
    c.style.cssText = `left:${Math.round(lerp(from.left, to.left, q))}px;top:${Math.round(lerp(from.top, to.top, q) - Math.sin(Math.PI * q) * 36)}px;width:${w}px;height:${Math.round(w * SPRITE_H / SPRITE_W)}px`;
  };
  place();
  const id = setInterval(() => {
    k += 1;
    if (k >= steps) { clearInterval(id); c.remove(); arrive(); } else place();
  }, 45);
}
function lockStake(auto = false) {
  const p = S.play;
  if (!p || p.phase !== 'cat' || p.locked || !myRow()) return;
  if (p.pick === null) {
    if (!auto) return;
    p.pick = isBonus(S.st) ? 0 : lowest();      // out of time with nothing chosen: the smallest block
    if (p.pick === null) return;
  }
  p.locked = true;
  flight += 1;
  stage.setStake(me.id, { v: p.pick, bonus: isBonus(S.st) });
  sendUp({ r: p.r, k: p.pick });
  paintAct();
  paintRack();
}
// What this player has done in the round goes to the host: in a room through their presence, in a solo game
// straight into the host's list.
function sendUp(a) {
  if (S.room) S.room.presence({ a });
  else if (S.isHost) { const pl = host.players.get(me.id); if (pl && hostTake(pl, a)) { hostSend(); hostProgress(); } }
}

// ----- answering -----
function enterAsk(st) {
  const p = S.play;
  p.phase = 'ask';
  if (!p.locked && myRow()) {
    // the host went on without this player's stake: by the rules that is the smallest block
    p.locked = true;
    p.pick = isBonus(st) ? 0 : lowest();
  }
  flight += 1;
  if (myRow() && p.pick !== null) stage.setStake(me.id, { v: p.pick, bonus: isBonus(st) });
  paintCovers(st);
  stopClock();
  if (st.left) { p.span = st.span || S.cfg.t * 1000; p.ends = Date.now() + st.left; startClock(); }
  paintAll();
  const el = $('#answer');
  if (el && !touchy.matches) el.focus({ preventScroll: true });
}
function sendAnswer(auto = false) {
  const p = S.play;
  if (!p || p.phase !== 'ask' || p.sent || !myRow()) return;
  const el = $('#answer');
  const text = cleanText(el ? el.value : p.text);
  if (!text && !auto) {
    if (el) { el.focus(); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); sound.play('back'); }
    return;
  }
  p.sent = true;
  p.text = text;
  sendUp({ r: p.r, k: p.pick, t: text });
  paintCard();
  paintAct();
}
function enterJudge() {
  const p = S.play;
  p.phase = 'judge';
  if (!p.sent) { p.sent = true; p.text = ''; }
  stopClock();
  paintAll();
}

// ----- the answer -----
// What a player did in round r, from their letters: { v, ok, bonus }.
const roundOf = (row, st) => readHist(row[2], st.n).rounds[st.r] || { v: 0, ok: false, bonus: isBonus(st) };
// The answer is on the card at once. On the stage every lane settles at the same moment: the covers come off,
// then right goes up onto the tower and wrong goes down the trapdoor.
async function enterShow(st, instant = false) {
  const p = S.play;
  const stale = () => S.play !== p || S.view !== 'play';
  if (!p.sent) p.text = '';
  p.phase = 'show';
  p.locked = true;
  p.sent = true;
  p.shown = false;
  flight += 1;
  stopClock();
  const row = myRow();
  const rows = st.pl.map((x) => ({ id: x[0], ...roundOf(x, st), total: readHist(x[2].slice(0, st.r + 1), st.n).total }));
  // the stake is what the host has; if this page thought otherwise (a message that never arrived), the host is right
  const mine = row ? roundOf(row, st) : null;
  if (mine) p.pick = mine.v;
  // kept for the list at the end of the game
  if (mine) S.rounds[st.r] = { c: st.c, a: st.a, v: mine.v, ok: mine.ok, bonus: mine.bonus };
  paintAll(true);
  if (mine) haptic(mine.ok ? 'ok' : 'bad');
  await Promise.all(rows.map((x) => stage.show(x.id, { v: x.v, bonus: x.bonus })));
  if (stale()) return;
  await Promise.all(rows.map(async (x) => {
    const own = x.id === me.id;
    // the lane's total, and for this player the score in the strip, move when the block has landed or gone
    const settle = () => {
      const el = stage.plate(x.id) && $('.pts', stage.plate(x.id));
      if (el) countTo(el, x.total, { ms: 320, tick: false });
      if (own) { p.mineDone = true; paintHud(); }
    };
    if (x.ok) {
      await stage.win(x.id, { adds: !(x.bonus && x.v === 0), instant, onLand: () => {
        if (stale() || instant) return;
        stage.jolt(x.id, 'flash');
        const g = stage.float(x.id, `+${x.v}`, 'up');
        if (g && x.v > 1) countTo(g, x.v, { from: 0, ms: 240, tick: own, fmt: (n) => `+${n}` });
        if (own) { sound.play('land'); setTimeout(() => { if (!stale()) sound.play('right'); }, 110); } else if (rows.length <= 4) sound.play('land', 0.3);
        settle();
      } });
    } else {
      if (own && !instant) sound.play('drop');
      await stage.lose(x.id, { instant, onGone: () => {
        if (stale() || instant) return;
        stage.jolt(x.id, 'shake');
        stage.float(x.id, x.bonus ? (x.v ? `−${x.v}` : '') : `<s>${x.v}</s>`, 'down');
        if (own) sound.play('wrong');
        settle();
      } });
    }
  }));
  if (stale()) return;
  p.shown = true;
  paintHud();
  paintAct();
  paintRack();
  paintPlates();
  const leader = rows.slice().sort((a, b) => b.total - a.total)[0];
  if (leader) stage.reveal(leader.id);
}
function nextRound() {
  if (!S.isHost || !S.play || S.play.phase !== 'show' || !S.play.shown) return;
  hostNext();
}

// ----- the strip: where the game is, the clock, the score -----
function paintHud() {
  const st = S.st;
  const p = S.play;
  if (!st || !p || !$('#hq')) return;
  const upTo = p.shown ? st.r + 1 : st.r;
  const row = myRow();
  const h = row ? readHist(row[2].slice(0, p.mineDone ? st.r + 1 : upTo), st.n) : null;
  const rank = !solo() && row ? rankOf(st, upTo) : null;
  $('#hq').innerHTML = isBonus(st) ? `<span class="tag">${t('bonusRound')}</span>` : `<span>${t('qPre')}</span><b class="num">${st.r + 1}</b><span class="of">/${st.n}</span><span>${t('qPost')}</span>`;
  // one mark for each question: lit for a right answer, red for a wrong one, and the one being played
  $('#pips').innerHTML = Array.from({ length: roundsIn(st) }, (_, k) => {
    const done = h && h.rounds[k];
    return `<li class="${done ? (done.ok ? 'ok' : 'no') : k === st.r ? 'now' : ''}${st.bo && k === st.n ? ' bonus' : ''}"></li>`;
  }).join('');
  const rk = $('#hrank');
  rk.hidden = !rank;
  if (rank) { $('small', rk).textContent = t('rank'); $('.num', rk).innerHTML = `${rank.place}<i>/${rank.of}</i>`; }
  $('#hpts-l').textContent = t('score');
  const total = $('#total');
  const now = h ? h.total : 0;
  if (total.dataset.v !== String(now)) {
    const was = Number(total.dataset.v);
    total.dataset.v = String(now);
    if ((p.shown || p.mineDone) && Number.isFinite(was) && was !== now && !reduced) {
      countTo(total, now, { from: was, ms: 420, tick: false });
      total.classList.toggle('up', now > was);
      setTimeout(() => total.classList.remove('up'), 900);
    } else total.textContent = String(now);
  }
  const back = $('#back');
  back.setAttribute('aria-label', t(solo() ? 'leave' : 'leaveRoom'));
  back.title = t(solo() ? 'leave' : 'leaveRoom');
}

// ----- the card: the category, then the question, then the answer -----
let cardKey = '';
let typing = null;
function paintCard(force = false) {
  const st = S.st;
  const p = S.play;
  const card = $('#qbox');
  if (!st || !p || !card) return;
  deck.dataset.phase = p.phase;
  const key = [p.r, p.phase, lang, p.pick, myRow() ? 1 : 0, p.phase === 'show' ? 1 : 0].join('|');
  if (!force && key === cardKey) return;
  const fresh = key.split('|').slice(0, 2).join('|') !== cardKey.split('|').slice(0, 2).join('|');
  cardKey = key;
  if (typing) { typing.skip(); typing = null; }
  const cat = esc(L(st.c));
  const bonus = isBonus(st);
  const stakeChip = p.pick !== null && myRow() ? `<span class="chip q-stake ${bonus ? 'ink' : 'gold'}">${t('stake', { v: p.pick })}</span>` : '';
  card.classList.toggle('shown', p.phase === 'show');
  card.classList.toggle('multi', !solo());
  if (p.phase === 'cat') {
    card.innerHTML = `<span class="chip who ${bonus ? 'ink' : 'game'}"><span>${bonus ? t('bonusRound') : t('cat')}</span></span><h2 class="q-cat">${cat}</h2><div class="q-veil" aria-hidden="true"><i></i><i></i><i></i></div>`;
  } else if (p.phase === 'show') {
    const mine = myRow() ? roundOf(myRow(), st) : null;
    const ref = st.a ? refText(st.a[2]) : '';
    const gain = !mine ? '' : mine.ok ? `+${mine.v}` : mine.bonus ? (mine.v ? `−${mine.v}` : '0') : `<s>${mine.v}</s>`;
    card.innerHTML = `<span class="chip who game"><span>${cat}</span></span>${stakeChip}
      ${mine ? `<p class="q-verdict ${mine.ok ? 'ok' : 'no'}" role="status">${icon(mine.ok ? 'check' : 'cross', 24)}<span class="v-word">${mine.ok ? t('right') : p.text ? t('wrong') : t('noAnswer')}</span><b class="v-gain">${gain}</b></p>` : ''}
      <p class="q-text">${esc(L(st.q))}</p>
      <p class="q-ans"><small>${t('ans')}</small><b>${esc(L(st.a))}</b>${ref ? `<span class="ref">${esc(ref)}</span>` : ''}</p>
      ${mine && p.text ? `<p class="q-said"><small>${t('said')}</small><span>${esc(p.text)}</span></p>` : ''}`;
  } else {
    card.innerHTML = `<span class="chip who game"><span>${cat}</span></span>${stakeChip}<p class="q-text" id="qtext"></p>`;
    const el = $('#qtext');
    const q = L(st.q);
    // the question types itself out, fast: all of it is there before the clock starts
    if (fresh && p.phase === 'ask' && !reduced) typing = typeOut(el, q, { cps: Math.max(110, q.length / 0.5) });
    else el.textContent = q;
  }
  if (fresh && !reduced) {
    const mine = p.phase === 'show' && myRow() ? roundOf(myRow(), st) : null;
    card.classList.remove('step-in', 'flash', 'shake');
    void card.offsetWidth;
    card.classList.add(mine ? (mine.ok ? 'flash' : 'shake') : 'step-in');
  }
}

// ----- under the card: the answer field, who is still to come, everyone's result -----
let actKey = '';
function waitLine(st, isIn) {
  if (solo()) return '';
  const left = st.pl.filter((x) => x[5] && !isIn(x)).length;
  return `<span class="waitline" id="waitline">${left ? t('waitN', { n: left }) : t('waitAll')}</span>${S.isHost && left ? `<button class="btn alt small" id="go-on" type="button">${t('goOn')}</button>` : ''}`;
}
function paintAct(fresh = false) {
  const st = S.st;
  const p = S.play;
  const act = $('#act');
  if (!st || !p || !act) return;
  const row = myRow();
  const left = solo() ? 0 : st.pl.filter((x) => x[5] && !(p.phase === 'cat' ? x[3] >= 1 : x[3] >= 2)).length;
  const key = [p.r, p.phase, lang, row ? 1 : 0, p.locked ? 1 : 0, p.sent ? 1 : 0, p.shown ? 1 : 0, S.isHost ? 1 : 0, st.tr, p.phase === 'show' ? st.seq : '', p.phase === 'ask' && !p.sent ? '' : left].join('|');
  if (!fresh && key === actKey) {
    // the same thing as before, with a different count of who is still to come
    const wl = $('#waitline');
    if (wl && p.phase === 'ask' && !p.sent) wl.textContent = left ? t('waitN', { n: left }) : t('waitAll');
    return;
  }
  actKey = key;
  if (!row) act.innerHTML = `<p class="notice-box">${icon('user', 24)}<span>${t('watching')}</span></p>`;
  else if (p.phase === 'cat' && !p.locked) act.innerHTML = '';
  else if (p.phase === 'cat') act.innerHTML = solo() ? '' : `<div class="waitbox"><span class="chip gold">${t('staked', { v: p.pick })}</span>${waitLine(st, (x) => x[3] >= 1)}</div>`;
  else if (p.phase === 'ask' && !p.sent) {
    act.innerHTML = `<form class="answer" id="answer-form" autocomplete="off"><input type="text" id="answer" maxlength="${ANSWER_CHARS}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="send" placeholder="${esc(t('answerPh'))}" aria-label="${esc(t('answerPh'))}" value="${esc(p.text)}"><button class="btn" id="send">${t('answer')}</button></form>${solo() ? '' : `<div class="waitbox">${waitLine(st, (x) => x[3] >= 2)}</div>`}`;
    $('#answer-form').addEventListener('submit', (e) => { e.preventDefault(); sendAnswer(); });
    $('#answer').addEventListener('input', (e) => { p.text = e.target.value; });
  } else if (p.phase === 'ask') act.innerHTML = `<div class="waitbox"><span class="chip"><span>${t('youSaid', { x: esc(p.text) })}</span></span>${waitLine(st, (x) => x[3] >= 2)}</div>`;
  else if (p.phase === 'judge') act.innerHTML = `<p class="judging">${t(st.tr ? 'trouble' : 'judging')}${dots}</p>`;
  else if (p.phase === 'show') {
    const last = st.r + 1 >= roundsIn(st);
    const label = last ? t('finish') : st.bo && st.r + 1 === st.n ? t('toBonus') : t('next');
    act.innerHTML = `${solo() ? '' : resultsHTML(st)}
      <div class="actions">${S.isHost ? `<span class="keys muted" aria-hidden="true"></span><button class="btn" id="next" type="button" ${p.shown ? '' : 'disabled'}>${label}${icon('play', 18)}</button>` : `<p class="muted">${t('waitHost')}${dots}</p>`}</div>`;
    const next = $('#next');
    if (next) next.addEventListener('click', nextRound);
  }
  const go = $('#go-on');
  if (go) go.addEventListener('click', hostForce);
}
// everyone, the leader first: what they answered, what it did to them, and their total
function resultsHTML(st) {
  const all = st.pl.map((x) => ({ x, h: readHist(x[2].slice(0, st.r + 1), st.n), did: roundOf(x, st) })).sort((a, b) => b.h.total - a.h.total);
  return `<ol class="board res">${all.map(({ x, h, did }) => {
    const delta = did.ok ? `+${did.v}` : did.bonus ? (did.v ? `−${did.v}` : '0') : `<s>${did.v}</s>`;
    return `<li class="${x[0] === me.id ? 'me' : ''}${x[5] ? '' : ' away'}">
      <span class="rank">${all.filter((y) => y.h.total > h.total).length + 1}</span>
      <span class="who">${avatar(x[0], seatOf(x[0]))}<span class="nm">${esc(x[1])}</span></span>
      <span class="r-delta ${did.ok ? 'ok' : 'no'}">${delta}</span>
      <b class="pts">${h.total}</b>
      <span class="r-said ${did.ok ? 'ok' : 'no'}">${icon(did.ok ? 'check' : 'cross')}${x[4] ? esc(x[4]) : esc(t('noAnswer'))}</span>
    </li>`;
  }).join('')}</ol>`;
}

// ----- the rack: this player's blocks, as blocks -----
let rackKey = '';
function paintRack(force = false) {
  const st = S.st;
  const p = S.play;
  const box = $('#rackbox');
  if (!st || !p || !box) return;
  const row = myRow();
  box.hidden = !row;
  if (!row) return;
  const bonus = isBonus(st);
  const values = bonus ? wagers(st.n) : range(st.n);
  const upTo = p.shown ? st.r + 1 : st.r;
  const have = bonus ? (p.shown ? values.filter((v) => v !== p.pick) : values) : readHist(row[2].slice(0, upTo), st.n).have;
  const open = p.phase === 'cat' && !p.locked;
  const out = p.pick !== null && !p.shown ? p.pick : null;     // on the trapdoor, not in the rack
  const key = [st.r, st.n, bonus ? 1 : 0, have.join(','), out, open ? 1 : 0].join('|');
  if (force || key !== rackKey) {
    rackKey = key;
    const rack = $('#rack');
    rack.classList.toggle('few', values.length < 5);
    rack.style.setProperty('--n', String(values.length));
    rack.setAttribute('aria-label', t(bonus ? 'bonusRound' : 'yours'));
    rack.innerHTML = values.map((v) => {
      const gone = !have.includes(v);
      return `<button type="button" class="blk${v === out ? ' out' : ''}${gone ? ' gone' : ''}" role="radio" aria-checked="${v === out}" aria-label="${v}" data-v="${v}" ${open && !gone ? '' : 'disabled'}><canvas class="px" aria-hidden="true"></canvas></button>`;
    }).join('');
    $$('.blk', rack).forEach((b) => {
      const v = Number(b.dataset.v);
      drawBlock(b.firstElementChild, { v, bonus }, { gone: b.classList.contains('gone') || b.classList.contains('out') });
      b.addEventListener('click', () => pickStake(S.play && S.play.pick === v ? null : v));
    });
  }
  // the line over the rack, and the key that makes the choice a stake
  const lock = $('#lock');
  const hint = $('#hint');
  lock.hidden = !open;
  $('.rack-head .keys').hidden = !open;
  if (open) {
    lock.disabled = p.pick === null;
    lock.textContent = p.pick === null ? t('stakeNone') : t('stake', { v: p.pick });
    hint.textContent = bonus ? (p.pick === null ? t('bonusAsk') : p.pick > 0 ? t('bonusOdds', { v: p.pick }) : t('bonusZero')) : t(myOptions().length === 1 ? 'last' : 'pick');
  } else hint.textContent = t(bonus ? 'bonusRound' : 'yours');
}

// ---------- the time left ----------
// The clock is in the strip: the seconds as a big number beside a bar of cells that empties. It runs while a block
// is being chosen in a timed room, and while a timed question is open. For the last five seconds it turns red, and
// for anyone who still has something to do the edges of the screen flash.
let ticker = 0;
let clockText = '';
const stillToDo = (p) => (p.phase === 'cat' && !p.locked) || (p.phase === 'ask' && !p.sent);
function startClock() {
  clearInterval(ticker);
  const p = S.play;
  const el = $('#clock');
  if (!p || !p.ends || !p.span || !el) { stopClock(); return; }
  el.hidden = false;
  clockText = '';
  paintClock(p.ends - Date.now(), true);
  ticker = setInterval(tick, 100);
}
function tick() {
  const p = S.play;
  if (!p || !p.ends || S.view !== 'play' || (p.phase !== 'cat' && p.phase !== 'ask')) { stopClock(); return; }
  const leftMs = p.ends - Date.now();
  paintClock(leftMs);
  if (leftMs > 0) return;
  if (p.phase === 'cat' && !p.locked) lockStake(true);
  else if (p.phase === 'ask' && !p.sent) sendAnswer(true);
}
// quiet: the clock has just been put up, so nothing ticks
function paintClock(leftMs, quiet = false) {
  const p = S.play;
  const el = $('#clock');
  if (!p || !p.span || !el || el.hidden) return;
  const total = p.span;
  const secs = Math.max(0, Math.ceil(Math.min(leftMs, total) / 1000));
  const low = leftMs <= 5000;
  const busy = stillToDo(p);
  el.classList.toggle('low', low);
  const meter = $('.meter', el);
  meter.classList.toggle('low', low);
  meter.firstElementChild.style.setProperty('--at', `${clamp(leftMs / total, 0, 1) * 100}%`);
  const text = String(secs);
  if (text !== clockText) {
    clockText = text;
    $('.num', el).textContent = text;
    el.setAttribute('aria-label', `${t('clock')} ${secs}`);
    // the last five seconds can be heard, by whoever still has something to do
    if (!quiet && busy && secs > 0 && secs <= 5) sound.play('tick', 1.4);
  }
  rimEl.classList.toggle('on', low && busy && leftMs > 0);
}
function stopClock() {
  clearInterval(ticker);
  const el = $('#clock');
  if (el) { el.hidden = true; el.classList.remove('low'); }
  rimEl.classList.remove('on');
  clockText = '';
}

// ---------- keys ----------
window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const typingIn = e.target instanceof HTMLInputElement && e.target.type !== 'range';
  const onButton = e.target instanceof HTMLElement && e.target.closest('button, a, input[type="range"]');
  const p = S.play;
  if (e.key === 'Escape') {
    // Esc goes back: out of a choice, out of a field, out of a screen
    if (S.view === 'play' && p && p.phase === 'cat' && !p.locked && p.pick !== null && !(myOptions().length === 1 && !isBonus(S.st))) { pickStake(null); return; }
    if (typingIn && S.view !== 'play') e.target.blur();
    const back = $('#back');
    if (back) { sound.play('back'); back.click(); }
    return;
  }
  if (S.view === 'play' && p) {
    if (p.phase === 'cat' && !p.locked && !typingIn && myRow()) {
      const opts = myOptions();
      if (/^\d$/.test(e.key)) {
        // 1 to 9 choose that block and 0 the block of ten (in the bonus round, the wager of nothing)
        let v = Number(e.key);
        if (v === 0 && !opts.includes(0)) v = 10;
        if (opts.includes(v)) { pickStake(v); e.preventDefault(); }
      } else if (e.key.startsWith('Arrow') && opts.length) {
        // left and right walk along the blocks still held; up and down change row
        const at = opts.indexOf(p.pick);
        const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown';
        let to;
        if (at < 0) to = fwd ? opts[0] : opts[opts.length - 1];
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || isBonus(S.st) || S.st.n <= 5) to = opts[(at + (fwd ? 1 : -1) + opts.length) % opts.length];
        else { const want = p.pick + (fwd ? 5 : -5); const row = opts.filter((v) => Math.ceil(v / 5) === Math.ceil(want / 5) && want >= 1 && want <= S.st.n); to = row.length ? row.reduce((a, b) => (Math.abs(b - want) < Math.abs(a - want) ? b : a)) : p.pick; }
        pickStake(to);
        e.preventDefault();
      } else if (e.key === 'Enter' && !(onButton && e.target.id !== 'lock' && !e.target.classList.contains('blk'))) {
        if (p.pick !== null) { sound.play('select'); lockStake(); }
        e.preventDefault();
      }
    } else if (p.phase === 'show' && p.shown && e.key === 'Enter' && !typingIn) {
      const b = $('#next');
      if (b && document.activeElement !== b) { sound.play('select'); b.click(); e.preventDefault(); }
    }
    return;
  }
  if (typingIn) return;
  if (e.key === 'Enter' && !onButton) {
    // Enter is the screen's main key
    const main = S.view === 'setup' || S.view === 'lobby' ? $('#start') : S.view === 'final' ? $('#again') : null;
    if (main && !main.disabled) { sound.play('select'); main.click(); e.preventDefault(); }
  } else if (S.view === 'menu' && (e.key.startsWith('Arrow'))) {
    // the arrows walk the two ways to play
    const cards = $$('.mode-card', deck);
    const at = cards.indexOf(document.activeElement);
    const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    cards[at < 0 ? (dir > 0 ? 0 : cards.length - 1) : (at + dir + cards.length) % cards.length].focus();
    sound.play('move');
    e.preventDefault();
  }
});

// ---------- the end ----------
function finishGame() {
  const st = S.st;
  stopClock();
  S.newBest = false;
  const row = myRow();
  const total = row ? readHist(row[2], st.n).total : 0;
  const max = maxScore(st.n, !!st.bo);
  if (solo()) {
    const best = store.get('clack-stakes-best', null);
    S.newBest = total > 0 && (!best || !(best.max > 0) || total / max > best.total / best.max);
    if (S.newBest) store.set('clack-stakes-best', { total, max });
  }
  tableOn = 'final';
  S.play = null;
  renderFinal(true);
  // the towers are stood up as they finished
  for (const x of st.pl) stage.setStake(x[0], null);
  layTable(st, 99);
  const totals = st.pl.map((x) => readHist(x[2], st.n).total);
  const top = Math.max(...totals);
  const lead = st.pl[totals.indexOf(top)];
  if (lead) stage.reveal(lead[0]);
  const share = max ? total / max : 0;
  sound.play(solo() ? (share >= 0.46 ? 'win' : 'lose') : (row && total === top ? 'win' : 'right'));
}
function renderFinal(first = false) {
  setView('final', 'cols final');
  const st = S.st;
  if (!st) return;
  const row = myRow();
  const total = row ? readHist(row[2], st.n).total : 0;
  const max = maxScore(st.n, !!st.bo);
  const share = max ? total / max : 0;
  let title;
  if (solo()) title = t(`r_${share >= 0.88 ? 4 : share >= 0.68 ? 3 : share >= 0.46 ? 2 : share >= 0.24 ? 1 : 0}`);
  else {
    const totals = st.pl.map((x) => [x[0], x[1], readHist(x[2], st.n).total]).sort((a, b) => b[2] - a[2]);
    const top = totals.filter((x) => x[2] === totals[0][2]);
    title = top.length > 1 ? t('tie') : top[0][0] === me.id ? t('youWin') : t('wins', { name: esc(top[0][1]) });
  }
  const board = solo() ? '' : `<ol class="board">${st.pl.map((x) => ({ x, h: readHist(x[2], st.n) })).sort((a, b) => b.h.total - a.h.total)
    .map(({ x, h }, k, all) => { const place = all.filter((y) => y.h.total > h.total).length + 1; return `<li class="${x[0] === me.id ? 'me' : ''}${x[5] ? '' : ' away'}"><span class="rank">${medal(place)}</span><span class="who">${avatar(x[0], seatOf(x[0]))}<span class="nm">${esc(x[1])}</span>${place === 1 ? icon('crown', 18) : ''}</span><b class="pts">${h.total}</b></li>`; }).join('')}</ol>`;
  const recap = S.rounds.filter(Boolean).length ? `<section class="panel recap"><h3>${t('recap')}</h3><ol>${S.rounds.map((r, k) => (r ? `<li class="${r.ok ? 'ok' : 'no'}"><span class="rk">${r.bonus ? icon('star', 18) : k + 1}</span><span class="rc"><b>${esc(L(r.a))}</b><small>${esc(L(r.c))}</small></span><span class="rd">${r.ok ? `+${r.v}` : r.bonus ? (r.v ? `−${r.v}` : '0') : `<s>${r.v}</s>`}</span></li>` : '')).join('')}</ol></section>` : '';
  deck.innerHTML = `
    <div class="col">
      <button class="back" id="back" type="button">${icon('back', 18)}<span>${t(solo() ? 'menu' : 'leaveRoom')}</span></button>
      <h1 class="title">${title}</h1>
      ${row ? `<p class="final-score">${trophy()}<b class="num" id="final-total">${first && !reduced ? 0 : total}</b><span class="of">/${max}</span>${S.newBest ? `<span class="chip gold">${icon('star')}${t('newBest')}</span>` : ''}</p>` : ''}
      <div class="lobby-go">${S.isHost ? `<button class="btn wide" id="again" type="button">${t('again')}</button>` : `<p class="wait">${icon('clock', 24)}<span>${t('waitHost')}${dots}</span></p>`}</div>
      ${S.isHost && S.room ? swapMenu('stakes', lang) : ''}
    </div>
    <div class="col">${board}${recap}</div>`;
  $('#back').addEventListener('click', () => pressLeave($('#back')));
  if (first && row && !reduced) countTo($('#final-total'), total, { from: 0, ms: 700 });
  const again = $('#again');
  if (again) again.addEventListener('click', () => {
    if (solo()) { hostInit(); S.isHost = false; S.st = null; tableOn = ''; renderSetup(); } else hostToLobby();
  });
  if (S.isHost && S.room) wireSwap($('.swap', deck), S.room, { before: quietLeave });
  paintPlates();
}

function leaveGame() {
  stopClock();
  clearTimeout(hostWatch);
  if (S.room) {
    const room = S.room;
    if (S.isHost) { clearTimeout(sendTimer); room.emit('st', { seq: host.seq + 1000, ph: 'closed', cfg: host.cfg, h: me.id, pl: [] }); }
    setTimeout(() => room.leave(), 200);
    history.replaceState(null, '', location.pathname);
  }
  hostInit();
  S.room = null; S.st = null; S.isHost = false; S.code = ''; S.play = null; S.arrive = null;
  netFlag.hidden = true;
  tableOn = '';
  renderMenu();
}
// Going to another game with the room: stop the clocks and walk out without a word. Nobody is told the host left.
function quietLeave() {
  stopClock();
  clearTimeout(hostWatch);
  clearTimeout(host.timer);
  clearTimeout(sendTimer);
  host.job += 1;
  const room = S.room;
  S.room = null;
  if (room) room.leave();
}

// ---------- multiplayer: getting into a room ----------
function renderEntry(prefill = '') {
  // drawn again while it is on screen (the language changed): what has been typed stays
  const typed = S.view === 'entry' && $('#nick') && $('#code') ? { nick: $('#nick').value, code: $('#code').value } : null;
  setView('entry', 'front');
  demoStart();
  const code = prefill || (typed ? typed.code : '') || (S.arrive ? S.arrive.code : '');
  deck.innerHTML = `
    ${backHTML()}
    <h1 class="title small">${t('multi')}</h1>
    <label class="field"><span>${t('name')}</span><input type="text" id="nick" maxlength="14" autocomplete="nickname" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="${esc(t('namePh'))}" value="${esc(typed ? typed.nick : me.name)}"></label>
    <div class="entry-two">
      <section class="panel"><h3>${t('create')}</h3><button class="btn game" id="create" type="button">${t('createBtn')}</button></section>
      <section class="panel"><h3>${t('join')}</h3><div class="join-row"><input type="text" id="code" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" enterkeyhint="go" placeholder="${esc(t('codePh'))}" aria-label="${esc(t('room'))}" value="${esc(code)}"><button class="btn" id="join" type="button">${t('joinBtn')}</button></div></section>
    </div>
    <p class="error" id="error" role="alert">${esc(S.error)}</p>`;
  S.error = '';
  $('#back').addEventListener('click', () => { S.arrive = null; history.replaceState(null, '', location.pathname); renderMenu(); });
  const buttons = () => $$('#create, #join', deck);
  const fail = (key, at) => {
    if (S.view !== 'entry') return;
    $('#error').textContent = t(key);
    $('#error').classList.remove('busy');
    buttons().forEach((b) => { b.disabled = false; });
    sound.play('wrong');
    if (at) { at.focus(); at.classList.remove('shake'); void at.offsetWidth; at.classList.add('shake'); }
  };
  const busy = () => { buttons().forEach((b) => { b.disabled = true; }); $('#error').textContent = t('connecting'); $('#error').classList.add('busy'); };
  const named = () => {
    me.name = cleanName($('#nick').value);
    store.set('clack-stakes-me', me);
    if (!me.name) { fail('e_name', $('#nick')); return false; }
    playerName.set(me.name);
    return true;
  };
  $('#create').addEventListener('click', async () => {
    if (!named()) return;
    busy();
    const err = await createRoom();
    if (err) fail(err);
  });
  const doJoin = async () => {
    if (!named()) return;
    const want = $('#code').value.trim();
    if (!/^\d{4}$/.test(want)) { fail('e_code', $('#code')); return; }
    busy();
    const key = S.arrive && S.arrive.code === want ? S.arrive.key : null;
    const err = await joinRoom(want, key);
    if (err) fail(err);
  };
  $('#join').addEventListener('click', doJoin);
  $('#code').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 4); });
  $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doJoin(); } });
  $('#nick').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if ($('#code').value) doJoin(); else $('#code').focus(); } });
  if (!touchy.matches) (me.name ? (code ? $('#join') : $('#create')) : $('#nick')).focus({ preventScroll: true });
}

async function createRoom() {
  if (!(await loadIo())) return 'e_net';
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    let room;
    try { room = await openRoom(`st-${code}`); } catch (e) { return e && e.code === 'busy' ? 'e_full' : 'e_net'; }
    if (!room.first.ownerKey) { room.leave(); continue; }   // somebody already has this number
    enterRoom(room, code, true);
    return '';
  }
  return 'e_net';
}
// `key`: the host's key for this room, when we brought the room here from another game.
async function joinRoom(code, key = null) {
  if (!(await loadIo())) return 'e_net';
  let room;
  try { room = await openRoom(`st-${code}`, key); } catch (e) { return e && e.code === 'room_full' ? 'e_full' : 'e_net'; }
  if (key && room.isHost) { enterRoom(room, code, true); return ''; }
  if (room.first.ownerKey) { room.leave(); return 'e_none'; }   // the room was empty: nobody is hosting it
  enterRoom(room, code, false);
  return '';
}

let hostWatch = 0;
function enterRoom(room, code, asHost) {
  S.mode = 'multi';
  S.room = room;
  S.code = code;
  S.isHost = asHost;
  S.st = null;
  S.play = null;
  S.rounds = [];
  S.arrive = null;
  history.replaceState(null, '', `#room-${code}`);
  room.presence({ id: me.id, n: me.name, a: null });
  room.on('st', onState);
  // the host takes the whole room to another game: follow
  room.on('goto', (data, mine) => { if (!mine && S.room === room) followRoom(data, { before: quietLeave }); });
  room.onPeers(() => { if (S.room !== room) return; if (S.isHost) hostPeers(); else watchHost(); });
  room.onConnection((up) => { if (S.room !== room) return; netFlag.textContent = t('reconnecting'); netFlag.hidden = up; });
  if (asHost) { hostInit(); hostPeers(); } else {
    renderWaiting('waitHostIn');
    // a guest who followed the room here may be in before the host: wait, but not for ever
    clearTimeout(hostWatch);
    hostWatch = setTimeout(() => { if (S.room === room && !S.st) { S.notice = t('hostGone'); leaveGame(); } }, 45000);
  }
}
// in the room, and the host has not said anything yet
let waitingFor = 'waitHostIn';
function renderWaiting(what = waitingFor) {
  waitingFor = what;
  setView('lobby', 'cols lobby');
  tableOn = '';
  setLanes([], me.id, 3);
  deck.innerHTML = `<div class="col">${backHTML('leaveRoom')}<section class="panel room"><h3>${t('room')}</h3><div class="digits">${[...S.code].map((ch) => `<b>${esc(ch)}</b>`).join('')}</div></section><div class="lobby-go"><p class="wait">${icon('clock', 24)}<span>${t(what)}${dots}</span></p></div></div>`;
  $('#back').addEventListener('click', leaveGame);
}

// a guest notices when the host has gone for good
function watchHost() {
  if (!S.st || !S.room) return;
  clearTimeout(hostWatch);
  const hostHere = () => S.room.peers().some((p) => p.presence && p.presence.id === S.st.h);
  if (hostHere()) return;
  hostWatch = setTimeout(() => {
    if (!S.room || S.isHost || !S.st) return;
    if (hostHere()) return;
    S.notice = t('hostGone');
    leaveGame();
  }, 9000);
}

// ---------- what everyone does with the host's word ----------
// st: { seq, ph, cfg, r, n, bo, c, q, a, left, span, h, tr, pl: [[id, name, letters, state, answer, connected]] }
//   ph      lobby | cat (the category is up, blocks are being staked) | ask | judge | show | end | closed
//   r       the round, from 0; n the number of questions; bo whether a bonus round follows them
//   c q a   the category, the question and the answer, each as [English, Chinese] (a also has where it is found)
//   left    milliseconds left on the clock, span how long that clock runs in all; tr: the host cannot reach the judge
//   letters a player's finished rounds (see readHist); state 1 once they have staked, 2 once they have answered
const PHASES = ['lobby', 'cat', 'ask', 'judge', 'show', 'end', 'closed'];
const ORDER = ['cat', 'ask', 'judge', 'show'];
function tidyState(st) {
  if (!st || typeof st !== 'object' || !Array.isArray(st.pl) || !PHASES.includes(st.ph)) return null;
  const pair = (v, len, more = 0) => (Array.isArray(v) && typeof v[0] === 'string' ? Array.from({ length: 2 + more }, (_, k) => String(v[k] ?? '').slice(0, len)) : null);
  const n = clamp(int(st.n) || N_MAX, N_MIN, N_MAX);
  const out = {
    seq: Number(st.seq) || 0, ph: st.ph, cfg: tidyCfg(st.cfg), n, r: clamp(int(st.r), 0, n), bo: st.bo ? 1 : 0,
    c: pair(st.c, 80), q: pair(st.q, 320), a: pair(st.a, 80, 1),
    left: Math.max(0, Number(st.left) || 0), span: Math.max(0, Number(st.span) || 0), h: String(st.h || ''), tr: st.tr ? 1 : 0,
    pl: st.pl.slice(0, MAX_PLAYERS).filter((x) => Array.isArray(x) && typeof x[0] === 'string')
      .map((x) => [x[0].slice(0, 16), cleanName(x[1] ?? '') || '?', typeof x[2] === 'string' && HIST.test(x[2]) ? x[2] : '', int(x[3]), String(x[4] ?? '').slice(0, SHOWN_CHARS), x[5] ? 1 : 0]),
  };
  if (ORDER.includes(out.ph) && (!out.c || (out.ph !== 'cat' && !out.q) || (out.ph === 'show' && !out.a))) return null;
  // everyone's letters have to cover the rounds that are over
  if (out.ph === 'show' && out.pl.some((x) => x[2].length <= out.r)) return null;
  return out;
}

function onState(raw) {
  if (!S.room && !(solo() && S.isHost)) return;
  const st = tidyState(raw);
  if (!st || (S.st && st.seq < S.st.seq)) return;
  S.st = st;
  if (S.room) { S.cfg = tidyCfg(st.cfg); if (!S.isHost) watchHost(); }
  if (st.ph === 'closed') { S.notice = t('closed'); const room = S.room; S.room = null; if (room) room.leave(); S.st = null; S.play = null; tableOn = ''; netFlag.hidden = true; history.replaceState(null, '', location.pathname); sound.play('lose'); renderMenu(); return; }
  if (st.ph === 'lobby') { stopClock(); S.play = null; S.rounds = []; renderLobby(); return; }
  if (st.ph === 'end') { if (S.view !== 'final') finishGame(); else renderFinal(); return; }
  let p = S.play;
  if (!p || p.r !== st.r || S.view !== 'play') {
    if (S.room) S.room.presence({ a: null });
    p = beginRound(st);
    if (st.ph === 'cat') return;
  } else if (lanesChanged(st)) {
    // someone sat down or was dropped from the list while the round is on
    layTable(st, p.shown ? st.r + 1 : st.r);
  }
  const walkedIn = p.phase === 'cat' && st.ph !== 'cat' && !p.locked && p.pick === null && ORDER.indexOf(st.ph) > 1;
  if (ORDER.indexOf(st.ph) > ORDER.indexOf(p.phase)) {
    if (st.ph === 'ask') enterAsk(st);
    else if (st.ph === 'judge') { if (p.phase === 'cat') enterAsk(st); enterJudge(); } else if (st.ph === 'show') enterShow(st, walkedIn);
    return;
  }
  // the same step of the same round: who has staked or answered may have changed
  if (p.phase === 'cat' || p.phase === 'ask') paintCovers(st);
  paintHud();
  paintCard();
  if (p.phase !== 'show' || p.shown) { paintAct(); paintPlates(); }
}

// ---------- multiplayer: the lobby ----------
let qrLoading = null;
const loadQr = () => (qrLoading ||= new Promise((resolve) => {
  const s = document.createElement('script');
  s.src = '/vendor/qrcode.js';
  s.onload = () => resolve(true);
  s.onerror = () => resolve(false);
  document.head.append(s);
}));
function qrSVG(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="${n + 4}" height="${n + 4}" fill="#FFFFFF"/><path d="${d}" fill="#17172B"/></svg>`;
}

// A slider being dragged must not be rebuilt under the finger, so the lobby waits for it to be let go.
let sliderHeld = false;
let lobbyStale = false;
window.addEventListener('pointerdown', (e) => { if (e.target instanceof Element && e.target.matches('.range')) sliderHeld = true; }, true);
for (const ev of ['pointerup', 'pointercancel']) {
  window.addEventListener(ev, () => {
    if (!sliderHeld) return;
    sliderHeld = false;
    setTimeout(() => { if (lobbyStale && S.view === 'lobby' && S.st) renderLobby(); }, 120);   // after the slider's own "change"
  }, true);
}

function renderLobby() {
  setView('lobby', 'cols lobby');
  const st = S.st;
  if (!st) return;
  // the stage in the lobby: a plinth for everyone who has come in, and open seats beside them while there are few
  if (tableOn !== 'lobby' || lanesChanged(st)) {
    const more = tableOn === 'lobby' && st.pl.length > lanesNow.ids.length;
    tableOn = 'lobby';
    setLanes(st.pl.map((x) => x[0]), me.id, Math.max(0, 3 - st.pl.length));
    stage.setMost(3);
    for (const x of st.pl) { stage.setStake(x[0], null); stage.setTower(x[0], []); }
    if (more) sound.play('join');
  }
  paintPlates();
  stageTop.innerHTML = `<span class="chip ink">${icon('user')}<span>${st.pl.length}/${MAX_PLAYERS}</span></span>`;
  if (sliderHeld) { lobbyStale = true; return; }
  lobbyStale = false;
  const focused = document.activeElement && deck.contains(document.activeElement) ? document.activeElement.id : '';
  const link = `${location.origin}/stakes/#room-${S.code}`;
  const seated = !!myRow() || st.pl.length < MAX_PLAYERS;
  deck.innerHTML = `
    <div class="col">
      <button class="back" id="back" type="button">${icon('back', 18)}<span>${t('leaveRoom')}</span></button>
      <section class="panel room">
        <h3>${t('room')}</h3>
        <div class="digits" role="img" aria-label="${esc(S.code)}">${[...S.code].map((ch) => `<b>${esc(ch)}</b>`).join('')}</div>
        <div class="share"><button class="btn alt small" id="copy" type="button">${icon('copy', 18)}<span>${t('copy')}</span></button></div>
        <div class="qr-side"><div class="qr" id="qr"></div><span>${t('scan')}</span></div>
      </section>
      <div class="lobby-go">
        ${S.isHost ? `<button class="btn wide" id="start" type="button" ${host.starting ? 'disabled' : ''}>${icon('play', 24)}<span${host.starting ? ' class="busy"' : ''}>${t(host.starting ? 'dealing' : 'start')}</span></button>` : `<p class="wait">${icon(seated ? 'clock' : 'user', 24)}<span>${seated ? `${t('waitStart')}${dots}` : t('watching')}</span></p>`}
        <p class="error" id="lobby-note" role="alert">${esc(S.notice)}</p>
      </div>
    </div>
    <div class="col">
      <section class="panel"><h3>${t('settings')}</h3>${S.isHost ? `<div class="opts">${optionsHTML(tidyCfg(st.cfg))}</div>` : rulesHTML(tidyCfg(st.cfg))}</section>
      ${S.isHost ? swapMenu('stakes', lang) : ''}
    </div>`;
  $('#back').addEventListener('click', () => pressLeave($('#back')));
  $('#copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); $('#copy span').textContent = t('copied'); toast(t('copied')); sound.play('coin'); } catch { toast(link, 5000); }
  });
  loadQr().then((ok) => { const el = $('#qr'); if (ok && el && window.qrcode) el.innerHTML = qrSVG(link); });
  if (S.isHost) {
    wireOptions(() => { host.cfg = tidyCfg(S.cfg); hostSend(); });
    wireSwap($('.swap', deck), S.room, { before: quietLeave });
    $('#start').addEventListener('click', async () => {
      const btn = $('#start');
      if (btn.disabled) return;
      btn.disabled = true;
      S.notice = '';
      const label = $('span', btn);
      label.textContent = t('dealing'); label.classList.add('busy');
      if (await hostStart()) sound.play('start');
      else if (S.view === 'lobby') { S.notice = S.notice || t('e_deal'); sound.play('wrong'); renderLobby(); }
    });
  }
  if (focused) { const el = document.getElementById(focused); if (el) el.focus({ preventScroll: true }); }
}

// ---------- the host's side ----------
// The host's browser runs the game (in a solo game, this page). It asks the server for each round's category and
// question, collects the stakes and the answers, hands the answers in to be judged and tells everyone the result.
// A player: name; hist, their finished rounds as letters; k, the block staked in this round; t, their answer.
const host = { phase: 'lobby', cfg: { ...DEFAULT_CFG }, game: '', n: 0, bonus: false, r: 0, cat: null, q: null, ans: null, ends: 0, span: 0, seq: 0, players: new Map(), timer: 0, starting: false, busy: false, trouble: false, job: 0 };
const newPlayer = (name) => ({ name, hist: '', k: null, t: null, shown: '', on: true });
function hostInit() {
  clearTimeout(host.timer);
  clearTimeout(sendTimer);
  Object.assign(host, { phase: 'lobby', cfg: tidyCfg(S.cfg), game: '', n: 0, bonus: false, r: 0, cat: null, q: null, ans: null, ends: 0, span: 0, seq: 0, players: new Map(), starting: false, busy: false, trouble: false, job: host.job + 1 });
}
const hosting = () => S.isHost && (solo() || !!S.room);
const hostBonus = () => host.bonus && host.r === host.n;
const hostRounds = () => host.n + (host.bonus ? 1 : 0);
const stakeFor = (pl) => (hostBonus() ? 0 : Math.min(...readHist(pl.hist, host.n).have));      // what someone who staked nothing is given
const validStake = (pl, k) => Number.isInteger(k) && (hostBonus() ? wagers(host.n).includes(k) : readHist(pl.hist, host.n).have.includes(k));
// the questions this browser has dealt lately, so the next game brings new ones
const seen = () => { const v = store.get('clack-stakes-seen', []); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-500) : []; };

// What a player says they did in the round. A stake is taken once, while blocks are being staked; an answer
// once, while the question is open.
function hostTake(pl, a) {
  if (!a || typeof a !== 'object' || a.r !== host.r) return false;
  let changed = false;
  if (host.phase === 'cat' && pl.k === null && validStake(pl, a.k)) { pl.k = a.k; changed = true; }
  if (host.phase === 'ask' && pl.t === null && typeof a.t === 'string') { pl.t = cleanText(a.t); changed = true; }
  return changed;
}
function hostPeers() {
  if (!S.room || !S.isHost) return;
  const here = new Set();
  for (const peer of S.room.peers()) {
    const pr = peer.presence || {};
    if (typeof pr.id !== 'string' || !/^[a-z0-9]{1,16}$/i.test(pr.id) || typeof pr.n !== 'string') continue;
    const name = cleanName(pr.n);
    if (!name) continue;
    let pl = host.players.get(pr.id);
    if (!pl) {
      if (host.players.size >= MAX_PLAYERS) continue;      // the table is full: they can watch
      pl = newPlayer(name);
      // someone who sits down part-way has lost their smallest blocks, one for each round they missed
      const missed = host.phase === 'lobby' ? 0 : host.phase === 'show' || host.phase === 'end' ? host.r + 1 : host.r;
      for (let k = 0; k < missed; k++) pl.hist += k < host.n ? letterFor(k + 1, false) : 'x';
      host.players.set(pr.id, pl);
    }
    here.add(pr.id);
    pl.name = name;
    pl.on = true;
    hostTake(pl, pr.a);
  }
  for (const [id, pl] of host.players) {
    if (!here.has(id)) { pl.on = false; if (host.phase === 'lobby') host.players.delete(id); }
  }
  hostSend();
  hostProgress();
}
// once everyone at the table has staked, the question; once everyone has answered, the verdict
function hostProgress() {
  if (!hosting() || host.busy) return;
  const waiting = (test) => [...host.players.values()].some((pl) => pl.on && test(pl));
  if (host.phase === 'cat' && !waiting((pl) => pl.k === null)) { clearTimeout(host.timer); host.timer = setTimeout(hostAsk, solo() ? 0 : 450); }
  else if (host.phase === 'ask' && !waiting((pl) => pl.t === null)) { clearTimeout(host.timer); host.timer = setTimeout(hostJudge, solo() ? 0 : 450); }
}
function hostForce() {
  if (!hosting() || host.busy) return;
  if (host.phase === 'cat') hostAsk(); else if (host.phase === 'ask') hostJudge();
}

// Everything the room needs to know goes out as one message, and the server passes on nothing over 4,096 bytes.
// A player's row is at most about 135 bytes (an id of up to 16, a name of up to 14 characters at 3 bytes each,
// 11 letters, 18 characters of answer at 3 bytes each); sixteen of them are under 2,200. The question in both
// languages, the answer and the rest are under 1,200.
let sendTimer = 0;
function hostSend() {
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    if (!hosting()) return;
    host.seq += 1;
    const ph = host.phase;
    const st = {
      seq: host.seq, ph, cfg: host.cfg, r: host.r, n: host.n || host.cfg.n, bo: (ph === 'lobby' ? host.cfg.bonus : host.bonus) ? 1 : 0,
      c: ph === 'lobby' ? null : host.cat, q: ph === 'ask' || ph === 'judge' || ph === 'show' ? host.q : null, a: ph === 'show' ? host.ans : null,
      left: (ph === 'cat' || ph === 'ask') && host.ends ? Math.max(1, host.ends - Date.now()) : 0, span: host.span, h: me.id, tr: host.trouble ? 1 : 0,
      pl: [...host.players].map(([id, pl]) => [id, pl.name, pl.hist, ph === 'cat' ? (pl.k !== null ? 1 : 0) : ph === 'ask' || ph === 'judge' ? (pl.t !== null ? 2 : 1) : 0, ph === 'show' ? pl.shown : '', pl.on ? 1 : 0]),
    };
    if (S.room) S.room.emit('st', st); else onState(st);
  }, solo() ? 0 : 60);
}

// Ask the server's question bank, twice if the first try does not get through.
async function bank(event, payload, ms) {
  let res = await ask(event, payload, ms);
  if (!res.ok && (res.code === 'unavailable' || res.code === 'rate_limited')) { await wait(900); res = await ask(event, payload, ms); }
  return res;
}
// the game cannot go on (the server no longer has it, or cannot be reached): back to where a new one can be started
function hostLost(key = 'lost') {
  S.notice = t(key);
  if (solo()) { leaveGame(); return; }
  hostToLobby();
}
// Resolves to true once the game is dealt and its first category is up.
async function hostStart() {
  if (host.starting || host.phase !== 'lobby' || !hosting()) return false;
  host.starting = true;
  const job = host.job;
  const res = await bank('st:deal', { n: host.cfg.n, bonus: host.cfg.bonus, bible: host.cfg.bible, skip: seen() });
  if (job !== host.job) return false;
  host.starting = false;
  if (!hosting() || host.phase !== 'lobby' || !res.ok || typeof res.game !== 'string') return false;
  host.game = res.game;
  host.n = clamp(int(res.n), N_MIN, N_MAX);
  host.bonus = !!res.bonus;
  host.r = 0;
  S.notice = '';
  for (const pl of host.players.values()) { pl.hist = ''; pl.k = null; pl.t = null; pl.shown = ''; }
  return hostCat();
}
async function hostCat() {
  host.busy = true;
  const job = ++host.job;
  clearTimeout(host.timer);
  const res = await bank('st:cat', { game: host.game, r: host.r });
  if (job !== host.job || !hosting()) return false;
  host.busy = false;
  if (!res.ok || !Array.isArray(res.c)) { hostLost(res.code === 'no_game' ? 'lost' : 'e_net'); return false; }
  host.cat = res.c;
  host.q = null;
  host.ans = null;
  host.trouble = false;
  for (const pl of host.players.values()) { pl.k = null; pl.t = null; pl.shown = ''; }
  host.phase = 'cat';
  // in a room with a time limit, choosing a block is timed too, so that one slow player does not hold everyone up
  const timed = !solo() && host.cfg.t > 0;
  host.span = timed ? STAKE_MS : 0;
  host.ends = timed ? Date.now() + LEAD_MS + STAKE_MS : 0;
  if (host.ends) host.timer = setTimeout(hostAsk, host.ends - Date.now() + GRACE_MS);
  hostSend();
  return true;
}
async function hostAsk() {
  if (host.phase !== 'cat' || host.busy || !hosting()) return;
  host.busy = true;
  const job = ++host.job;
  clearTimeout(host.timer);
  const res = await bank('st:ask', { game: host.game, r: host.r });
  if (job !== host.job || !hosting()) return;
  host.busy = false;
  if (!res.ok || !Array.isArray(res.q)) { hostLost(res.code === 'no_game' ? 'lost' : 'e_net'); return; }
  host.q = res.q;
  if (typeof res.id === 'string') store.set('clack-stakes-seen', [...seen(), res.id].slice(-500));
  // anyone who has not staked by now has staked their smallest block (in the bonus round, nothing)
  for (const pl of host.players.values()) if (pl.k === null) pl.k = stakeFor(pl);
  host.phase = 'ask';
  host.span = host.cfg.t * 1000;
  host.ends = host.span ? Date.now() + LEAD_MS + host.span : 0;
  if (host.ends) host.timer = setTimeout(hostJudge, host.ends - Date.now() + GRACE_MS);
  hostSend();
  hostProgress();
}
async function hostJudge() {
  if (host.phase !== 'ask' || host.busy || !hosting()) return;
  host.busy = true;
  const job = ++host.job;
  clearTimeout(host.timer);
  host.phase = 'judge';
  host.trouble = false;
  hostSend();
  const answers = [...host.players].map(([id, pl]) => [id, pl.t || '']);
  let res = null;
  // the judge may take a while (it asks Claude about answers it has not seen before); a lost connection is tried again
  for (let attempt = 0; attempt < 12; attempt++) {
    res = await ask('st:judge', { game: host.game, r: host.r, answers }, 34000);
    if (job !== host.job || !hosting()) return;
    if (res.ok || res.code === 'no_game' || res.code === 'too_early') break;
    host.trouble = true;
    hostSend();
    await wait(3000);
    if (job !== host.job || !hosting()) return;
  }
  host.busy = false;
  if (!res || !res.ok || !Array.isArray(res.res) || !Array.isArray(res.a)) { hostLost(res && res.code === 'unavailable' ? 'e_net' : 'lost'); return; }
  const right = new Map(res.res);
  const bonusRound = hostBonus();
  for (const [id, pl] of host.players) {
    const ok = right.get(id) === 1;
    const k = pl.k === null ? stakeFor(pl) : pl.k;
    pl.hist += bonusRound ? bonusLetter(wagers(host.n).indexOf(k), ok) : letterFor(k, ok);
    pl.shown = (pl.t || '').slice(0, SHOWN_CHARS);
  }
  host.ans = res.a;
  host.phase = 'show';
  host.trouble = false;
  hostSend();
}
function hostNext() {
  if (!hosting() || host.phase !== 'show' || host.busy) return;
  if (host.r + 1 >= hostRounds()) { host.phase = 'end'; hostSend(); return; }
  host.r += 1;
  hostCat();
}
function hostToLobby() {
  if (!S.isHost || !S.room) return;
  clearTimeout(host.timer);
  host.job += 1;
  host.busy = false;
  host.starting = false;
  host.phase = 'lobby';
  host.game = '';
  host.r = 0;
  host.cat = null;
  host.q = null;
  host.ans = null;
  for (const [id, pl] of host.players) { pl.hist = ''; pl.k = null; pl.t = null; pl.shown = ''; if (!pl.on) host.players.delete(id); }
  hostSend();
}

// ---------- start ----------
// Followed a room here from another game (see arrival() in /js/arcade.js)? Then straight into it: the host with
// the key they were handed, everyone else as a guest. Only someone with no name yet stops at the door.
async function arriveNow() {
  const { code, key } = S.arrive;
  S.mode = 'multi';
  S.code = code;
  renderWaiting('connecting');
  const err = await joinRoom(code, key);
  if (err) { S.error = t(err); S.arrive = null; sound.play('wrong'); renderEntry(code); }
}
const hashRoom = (location.hash.match(/^#room-(\d{4})$/) || [])[1];
S.arrive = arrival('stakes');
if (S.arrive) { S.mode = 'multi'; if (me.name) arriveNow(); else renderEntry(S.arrive.code); }
else if (hashRoom) { S.mode = 'multi'; renderEntry(hashRoom); } else renderMenu();
// a room link opened while the page is already showing: go to the join screen with the number filled in
window.addEventListener('hashchange', () => {
  const code = (location.hash.match(/^#room-(\d{4})$/) || [])[1];
  if (code && !S.room && (S.view === 'menu' || S.view === 'entry' || S.view === 'setup')) { S.mode = 'multi'; renderEntry(code); }
});
