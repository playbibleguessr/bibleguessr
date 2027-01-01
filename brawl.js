// BibleGuessr ·「圣经大乱斗」服务器这一半：出题、计时、判命中、算伤害、放技能，全在这里
//
// 页面只负责把结果演出来，所以改不了血量，也提前看不到答案。一局游戏这样进行：
//   bw:start   房主开一局（房间里填了昵称的人都上场，再加上房主要的电脑对手）
//   bw:answer  交答案：哪一卷、哪一章、哪一节，打谁（打谁是玩家自己点的；没点就交上来的，按 defaultTarget 的规矩替他挑）
//   bw:aim     换攻击目标（结算前随时可以换）
//   bw:skill   放技能（每个有自己的价钱，蓝够了才能放；经文出到它规定的地方才能放）：
//                book 天启、compass 寻迹、fist 铁拳是给自己的（寻迹要带上自己选的那一节：b、c、v）；
//                blank 缴械、babel 巴别、dark 熄灯是给场上其他所有还活着、还没出拳的人的，只管这一回合
//   bw:sync    断线重连、半路进房间的人，要一份现在的局面
//   bw:stop    房主收场，回房间
// 服务器发给页面的消息都走房间的 ev 通道，topic 是 bw，data.k 说明是哪一种：
//   begin 开打 · round 新回合（带经文）· in 有人出拳了 · fx 有人放了技能 · result 这回合的结算 · stop 收场
//
// 数值（血量、伤害、倍率、技能耗蓝……）全部在 brawl-config.js。
//
// 玩法（2026-12-17，房主开局时选，g.mode）：
//   ffa     大乱斗：每人一条血，各打各的，最后站着的赢（原来唯一的玩法）
//   teams   队伍对决：两队，每队共用一条血（g.teams[k].hp）。拳打在对面那一队的血条上，哪一队的血先空就输。
//           队友之间打不着，捣乱的技能也只打对面。血条空之前没有人倒下
//   royale  大逃杀：没有血。每回合猜得离正确答案最远的那一个出局，变成幽灵（没出拳的算最远，有几个出局几个）；
//           剩最后一个就是赢家。猜得最近的那位出拳把出局的打倒
// 冠军之路（g.road 是第几关）：一个玩家对一个电脑拳手的 ffa，对手的血、命中率、出题范围在 road-config.js。
'use strict';

const fs = require('fs');

const TIERS = ['miss', 'graze', 'hit', 'heavy'];
const rankOf = (tier) => TIERS.indexOf(tier);                 // 没作答是 -1，排在“打空”后面
const LEVELS = ['easy', 'normal', 'hard'];
const MODES = ['ffa', 'teams', 'royale'];
// 出题范围（见 booksOf）：全本、旧约、新约，或者八个大类里任选几类（2026-12-18 用户要多选）：'c' 加上选中的大类号，
// 从小到大、不重复，比如 'c26' 是诗歌智慧书和保罗书信。别的一律当全本
const scopeOk = (s) => typeof s === 'string' && (['all', 'ot', 'nt'].includes(s) || (s.length > 1 && /^c0?1?2?3?4?5?6?7?$/.test(s)));
const SELF = ['book', 'compass', 'fist'];         // 给自己用的技能
const FOE = ['babel', 'dark', 'blank'];           // 打别人的技能
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// 圣经的结构：66 卷，每卷每章多少节（和页面用的是同一个 data.json），以及哪些经文算简单、普通、困难（levels.json）
function loadBible(dataFile, levelsFile, cats) {
  const raw = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  const books = raw.books.map((b) => ({ ch: b.ch, cat: cats[b.g] ?? 0, nt: raw.groups[b.g].t === 1, start: 0, first: 0, n: 0 }));
  const chapters = [];
  let at = 0;
  books.forEach((bk, b) => {
    bk.start = at;
    bk.first = chapters.length;
    bk.ch.forEach((n, c) => { chapters.push({ b, c: c + 1, start: at, n }); at += n; });
    bk.n = at - bk.start;
  });
  const total = at;
  const refAt = (i) => {
    let lo = 0;
    let hi = chapters.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (chapters[mid].start <= i) lo = mid; else hi = mid - 1; }
    const ch = chapters[lo];
    return { b: ch.b, c: ch.c, v: i - ch.start + 1 };
  };
  const chapterOf = (b, c) => chapters[books[b].first + c - 1];
  const ntStart = books[books.findIndex((bk) => bk.nt)].start;
  // 每一节的难度（0 简单、1 普通、2 困难）
  let level = new Uint8Array(total).fill(1);
  try {
    const runs = JSON.parse(fs.readFileSync(levelsFile, 'utf8')).runs;
    const out = new Uint8Array(total).fill(1);
    let k = 0;
    for (let j = 0; j + 1 < runs.length; j += 2) { if (runs[j] >= 0 && runs[j] <= 2) out.fill(runs[j], k, Math.min(total, k + runs[j + 1])); k += runs[j + 1]; }
    if (k === total) level = out;
  } catch { /* 没有难度表：所有经文都算普通 */ }
  return { books, chapters, total, refAt, chapterOf, ntStart, level };
}

// dailyOf(uid)：这个账号今天的每日挑战打完了没有（accounts.js 内存里的那一份）
// onDaily(uid 或 null, e)：一场每日挑战打完了，交出去记（登录了的记到账号和排行榜上；游客的留一张条子，登录以后可以认领）。
//   回一个 Promise，里面是要告诉页面的（名次、连续几天、金币，或者条子）
function createBrawl({ io, rooms, text, dataFile, levelsFile, cfg, log = console.log, random = Math.random, now = Date.now, onFinal = null, wearOf = () => null, champOf = () => false, road = null, roadOf = () => null, needUser = () => false, dailyOf = () => false, onDaily = null, runOf = null, runKeep = null }) {
  const B = loadBible(dataFile, levelsFile, cfg.cats);
  const games = new Map();      // 房间名 -> 这个房间正在打的一局
  const rnd = (a, b) => a + random() * (b - a);
  const pickOne = (list) => list[Math.floor(random() * list.length)];

  // 发给页面的那一份数值。血量和每回合秒数是房主开局时选的（bw:start），每一局自己记着：g.hp、g.seconds
  const pub = {
    mp: cfg.mp, leadMs: cfg.leadMs, cap: cfg.capPerRound, top: cfg.heavyMax,
    roundStep: cfg.roundStep, speedBonus: cfg.speedBonus, behindBonus: cfg.behindBonus || 0, maxRounds: cfg.maxRounds,
    tiers: cfg.tiers, skills: cfg.skills, cats: cfg.cats, anim: cfg.anim,
  };
  // one：这一局出题的范围只有一类（天启放不了，页面上那个键直接提示「本局已限定此分类」）
  // daily：这一局是每日挑战（n 一共几节，top 每节满分，ranked 算不算数，at 从第几回合接着打：中途离开又回来的）
  // cpu：这一局是单人模式打电脑，电脑是哪一档（easy / normal / hard）
  const pubOf = (g) => ({ ...pub, hp: g.hp, seconds: g.seconds, type: g.type, mode: g.mode || 'ffa', teamHp: g.teamHp || 0, road: Number.isInteger(g.road) ? g.road : null, one: oneSet(g.opts) ? 1 : 0,
    maxRounds: g.maxR || cfg.maxRounds,
    ...(g.daily ? { daily: { n: g.daily.list.length, top: cfg.daily.top, ranked: g.daily.ranked ? 1 : 0, official: g.daily.official ? 1 : 0, day: g.daily.day, self: cfg.daily.selfOnly ? 1 : 0 } } : {}),
    ...(g.solo ? { cpu: g.solo } : {}) });
  // 一回合多少毫秒；整节经文最多用多久出完（回合短的时候跟着缩短，不然字还没出完时间就到了）
  const msOf = (g) => g.ms || cfg.seconds * 1000;
  const typeCap = (ms) => Math.min(cfg.type.maxMs, Math.round(ms * (cfg.type.share || 1)));
  // 一节经文在大屏幕上打完要多久：中英文字数不一样，各算各的。
  // typeMsOf 是慢的那个（发给页面）；typeMinOf 是快的那个：技能“经文出到多少才能放”按它把关，
  // 这样不管玩家看的是哪种语言，页面上亮了的技能服务器都认
  const typeEach = (i, cap) => [
    Math.min(cfg.type.zhMs * [...text.zh[i]].length, cap),
    Math.min(cfg.type.enMs * [...text.en[i]].length, cap),
  ];
  const typeMsOf = (i, cap = cfg.type.maxMs) => Math.max(...typeEach(i, cap));
  const typeMinOf = (i, cap = cfg.type.maxMs) => Math.min(...typeEach(i, cap));
  const send = (g, data) => io.to(`r:${g.room}`).emit('ev', { room: g.room, topic: 'bw', data, peer: null });
  const multOf = (r) => Math.round((1 + cfg.roundStep * (r - 1)) * 100) / 100;
  // 刚断线的人：BACK_MS 之内还算在场，这回合先等等他（网络抖一下，一两秒就连回来了，选到一半的经文还在他页面上）
  const BACK_MS = 6000;
  const back = (p) => !!p.lost && now() - p.lost < BACK_MS;
  const here = (g, p) => { const room = rooms.get(g.room); return !!room && !!p.sid && room.members.has(p.sid); };
  const rowsOf = (g) => [...g.players.values()].map((p) => [p.id, p.hp, p.mp, p.alive ? 1 : 0]);
  // 队伍对决里两队各剩多少血（别的玩法是 null）
  const tmOf = (g) => (g.teams ? g.teams.map((t) => t.hp) : null);

  // ---------- 出题 ----------
  // 这一局出题的范围是哪几卷（从第几卷到第几卷，两头都算）：
  //   books  冠军之路每位对手自己的那一段
  //   s      all 整本 · ot 旧约 · nt 新约 · c0…c7 八个大类里的一类（和判“擦边”用的是同一个分法，cfg.cats；
  //          页面上叫摩西五经、历史书……，public/bible/app.js 的 SET_BOOKS；2026-12-17 用户要的）
  // 这一局能出题的书卷（从小到大）：冠军之路上是那位拳手的那一段，房间里是房主选的范围
  function booksOf(opts) {
    const every = B.books.map((x, b) => b);
    if (opts && Array.isArray(opts.books)) return every.filter((b) => b >= opts.books[0] && b <= opts.books[1]);
    const s = opts && scopeOk(opts.s) ? opts.s : 'all';
    if (s[0] === 'c') {
      const cats = new Set([...s.slice(1)].map(Number));
      const mine = every.filter((b) => cats.has(B.books[b].cat));
      if (mine.length) return mine;
    }
    if (s === 'ot') return every.filter((b) => !B.books[b].nt);
    if (s === 'nt') return every.filter((b) => B.books[b].nt);
    return every;
  }
  // 这一局出题的书卷是不是全在同一类里（比如房主只选了保罗书信，或者冠军之路上一位律法书的拳手）：这样的局天启没有用，放不了
  const oneSet = (opts) => new Set(booksOf(opts).map((b) => B.books[b].cat)).size === 1;
  // 第一卷和最后一卷（只拿来看个大概；选了不挨着的几类，中间隔着的书卷不算在里面，见 booksOf）
  function spanOf(opts) { const b = booksOf(opts); return [b[0], b[b.length - 1]]; }
  // 挨在一起的书卷连成一段经文：[[第一节, 节数], …]
  function runsOf(opts) {
    const runs = [];
    for (const b of booksOf(opts)) {
      const a = B.books[b].start, n = B.books[b].n, last = runs[runs.length - 1];
      if (last && last[0] + last[1] === a) last[1] += n; else runs.push([a, n]);
    }
    return runs;
  }
  // 一局能出的题（2026-12-20 改）：房主选的范围里，每种难度各一份，每份再分「够长的」和「太短的」两堆。
  // 永远不出的：英文译本里没有的那几节（文字是空的），和「双胞胎」（见 TWINS）。
  // lists[难度][0 够长 / 1 太短] 是经文号；size 是一共几节；from、to 是范围的头和尾（只拿来看个大概）
  // 双胞胎（2026-12-20）：正文和别处一字不差的经文，比如出埃及记 20:2 和申命记 5:6。玩家看到这样一节，分不出系统抽中的是
  // 哪一处，答了另一处也只算擦伤，所以整组都不出：中文、英文各查一遍，任何一种语言里撞上别处的就算（空的不算）。
  // 整本圣经一起查，因为玩家并不知道题目是从哪个范围抽的。只管这里（多人模式和冠军之路）；单人模式出题在页面上，照旧
  const TWINS = new Set();
  for (const lang of ['zh', 'en']) {
    const seen = new Map();
    (text[lang] || []).forEach((t, i) => {
      const key = String(t || '').replace(/\s+/g, ' ').trim();
      if (!key) return;
      const first = seen.get(key);
      if (first === undefined) seen.set(key, i);
      else { TWINS.add(first); TWINS.add(i); }
    });
  }
  // 太短的（中文少于 minZh 个字，或者英文少于 minEn 个字母）：1，够长的 0
  const SHORT = new Uint8Array(B.total);
  for (let i = 0; i < B.total; i++) SHORT[i] = text.zh[i] && text.en[i] && ([...text.zh[i]].length < cfg.minZh || text.en[i].length < cfg.minEn) ? 1 : 0;
  function poolFor(opts) {
    const runs = runsOf(opts);
    const from = runs[0][0], to = runs[runs.length - 1][0] + runs[runs.length - 1][1];
    const lists = LEVELS.map(() => [[], []]);
    let size = 0;
    for (const [a, n] of runs) {
      for (let i = a; i < a + n; i++) {
        if (!text.en[i] || !text.zh[i] || TWINS.has(i)) continue;
        lists[B.level[i]][SHORT[i]].push(i);
        size += 1;
      }
    }
    return { d: LEVELS.includes(opts.d) ? opts.d : 'normal', lists, size, from, to };
  }

  // 挑一节（2026-12-20 用户定的规矩）：先出选的难度里还没出过的，哪怕只剩一节；够长的先出，太短的（cfg.minZh、minEn）
  // 只在这个难度够长的都出过以后。这个难度的都出完了，才放宽到挨着的难度（简单 → 普通 → 困难；困难反过来；
  // 普通 → 简单和困难一起），范围始终是房主选的那个。整个范围都出过了，才从出过的里面再挑（不挑眼前这一节）。
  // d 可以另给一个难度（2026-12-19 的「翻篇」用过，它 2026-12-20 删掉了）。双胞胎一个都不在 lists 里，所以哪一步都不会出
  const NEAR = { easy: [[0], [1], [2]], normal: [[1], [0, 2]], hard: [[2], [1], [0]] };
  function pickVerse(g, from = g.pool, d = from.d) {
    const steps = NEAR[d] || NEAR.normal;
    const fresh = (i) => !g.used.has(i);
    const pick = (list, ok) => {
      for (let tries = 0; tries < 24 && list.length; tries++) { const i = list[Math.floor(random() * list.length)]; if (ok(i)) return i; }
      const left = list.filter(ok);
      return left.length ? left[Math.floor(random() * left.length)] : -1;
    };
    for (const ok of [fresh, (i) => i !== g.truth]) {
      for (const lv of steps) {
        for (const len of [0, 1]) {
          const i = pick(lv.length === 1 ? from.lists[lv[0]][len] : lv.flatMap((x) => from.lists[x][len]), ok);
          if (i >= 0) return i;
        }
      }
    }
    // 范围里一节能出的都没有（不会有这种范围：最小的一卷也有能出的经文）：就出范围里的第一节
    return from.from;
  }

  // ---------- 每日挑战出哪五节（2026-12-25）----------
  // 一天是太平洋时间的一天（brawl-config.js 的 dailyDate）。同一天所有人是同样的五节：拿日期当种子，一节一节抽，
  // 每一节一半机会是简单的、一半是普通的，只抽够长的，不抽双胞胎，五节不出自同一卷。
  // dayOf 回的是那个日期的号数（从 1970-01-01 数第几天），dayKey 把号数换回 '2026-12-25'
  const dayOf = (t = now()) => Math.floor(Date.parse(`${cfg.dailyDate(t)}T00:00:00Z`) / 864e5);
  const dayKey = (day = dayOf()) => new Date(day * 864e5).toISOString().slice(0, 10);
  const seeded = (seed) => {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  };
  const DAILY = cfg.daily || null;
  const dailyPool = DAILY ? poolFor({ d: 'normal', s: 'all' }) : null;
  function dailyList(day, rand = seeded(Math.imul(day, 2654435761) ^ 0x5bd1e995)) {
    const out = [];
    const books = new Set();
    for (let tries = 0; out.length < DAILY.rounds && tries < 400; tries++) {
      const easy = dailyPool.lists[0][0], normal = dailyPool.lists[1][0];
      const list = rand() < 0.5 && easy.length ? easy : normal.length ? normal : easy;
      if (!list.length) break;
      const i = list[Math.floor(rand() * list.length)];
      const b = B.refAt(i).b;
      if (out.includes(i) || books.has(b)) continue;
      books.add(b);
      out.push(i);
    }
    return out;
  }
  // 登录了的人打到一半的每日挑战（账号 -> 打到哪了；2026-12-25 晚用户改的规矩）：中途离开再回来，从上一节结算完的
  // 地方接着打：血、蓝、成绩都是那时候的。看到了还没出拳就走的那一节不算，回来还是它；出了拳或者时间走完、
  // 已经揭晓了答案的那一节算打过了（不然看完答案再重来就全中了）。
  // 内存里一份，另交给 runKeep 存到账号上（服务器重启也还在；runOf 是开打时先看账号上存的那一份）。
  // 注意：登录着的账号在主菜单点一下每日挑战，当天那一次正式的就开始了；检查线上别用真账号点
  const dailyRuns = new Map();
  // 游客今天开过一局了没有（页面存在浏览器里的那个编号 -> 哪一天）。游客每次打的都是当天那五节、从第一节开始；
  // 只有当天的第一局打完能留一张条子（登录以后认领上榜），之后再打的不留：不然背下答案再登录就能上榜
  const guestDay = new Map();

  // ---------- 判命中 ----------
  // ans: { b, c, v }，c 和 v 可以是 null（只猜了书卷，或者只猜到章）。fist: 这一拳是用了“铁拳”打的（章和节不算）
  // 伤害（2026-12-21 晚上用户定的）：满分 heavyMax（500），每一档少 1 点，越远一档越宽（bands：3 / 4 / 5 / 10 节），
  // 差 dmgZero 节（3000）或更远是 0；差几节和结算横轴、准确率是同一个量法（posOf：只猜书卷算那卷的正中间，只猜到章算那一章的正中间）。
  // 以前是分档的：同一章 12–18、同一卷 7、同一大类 3，所以同一卷里差 1 章和差 50 章打得一样重（用户觉得不对）。
  // 档（tier）现在只是头顶那两个字和回蓝：同一章是重击、同一卷是普攻；书卷不对但还有伤害（差不到 dmgZero 节）是擦伤，没有伤害是打空
  // 差 off 节一共掉了几档：bands 是 [到差几节为止, 这一段每几节一档]，越远一档越宽（brawl-config.js）
  function stepsOff(off) {
    let lost = 0, from = 0;
    for (const [to, w] of cfg.bands || [[cfg.dmgZero || 3000, (cfg.dmgZero || 3000) / cfg.heavyMax]]) {
      if (off >= to) { lost += (to - from) / w; from = to; continue; }
      return lost + Math.floor((off - from) / w + 1e-9);
    }
    return lost;
  }
  function judge(ans, ref) {
    const T = cfg.tiers;
    if (!ans) return { tier: 'none', base: 0, mp: cfg.noAnswerMp };
    // 铁拳没猜对书卷：0 分（2026-12-19 用户定的）。算打空：没有伤害，回的蓝和打空一样；zero 让准确率、奖励也记 0
    if (ans.fist && ans.b !== ref.b) return { tier: 'miss', base: 0, mp: T.miss.mp, zero: true };
    // 铁拳：这一拳只看书卷，书卷对了就是满分，和正好猜中那一节一样（伤害、回蓝、“全中”都一样）
    if (ans.fist) return { tier: 'heavy', base: cfg.heavyMax, mp: cfg.heavyMpMax, exact: true };
    const off = Math.abs(posOf(ans) - posOf(ref));
    const base = off >= (cfg.dmgZero || 3000) ? 0 : Math.max(0, cfg.heavyMax - stepsOff(off));
    if (ans.b === ref.b) {
      if (ans.c === ref.c) {
        // 同一章：回的蓝同一章里离得越近越多，正好那一节最多（exact 只用来在页面上写一句“全中”、记一次数）
        if (ans.v === null) return { tier: 'heavy', base, mp: T.heavy.mp };
        const n = B.chapterOf(ref.b, ref.c).n;
        const near = clamp(n > 1 ? 1 - Math.abs(ans.v - ref.v) / (n - 1) : 1, 0, 1);      // 正好那一节是 1，差得最远是 0
        return { tier: 'heavy', base, mp: Math.round(T.heavy.mp + (cfg.heavyMpMax - T.heavy.mp) * near), exact: ans.v === ref.v };
      }
      return { tier: 'hit', base, mp: T.hit.mp };
    }
    if (base > 0) return { tier: 'graze', base, mp: T.graze.mp };
    return { tier: 'miss', base: 0, mp: T.miss.mp };
  }

  // ---------- 结算界面上的「准确率」 ----------
  // 一个答案落在整本圣经这条线上的哪里（按节数算）。只猜了书卷：那卷书的正中间；只猜到章：那一章的正中间。
  // 和页面上回合结算那条横轴（public/bible/tape.js）摆的位置是同一个算法
  function posOf(a) {
    const bk = B.books[a.b];
    if (a.c === null || a.c === undefined) return bk.start + bk.n / 2;
    const ch = B.chapterOf(a.b, a.c);
    return a.v === null || a.v === undefined ? ch.start + ch.n / 2 : ch.start + a.v - 0.5;
  }
  // 这一回合猜得有多准，0 到 1：正好那一节是 1，差到 accZero 节（单人模式得分变成 0 的地方）或更远是 0，中间是直线。
  // 没出拳是 0。用了铁拳、书卷对了：游戏里算满分，这里也是 1（j 是 judge 的结果）
  function accOf(ans, ref, j) {
    if (!ans || (j && j.zero)) return 0;
    if (j && j.exact) return 1;
    return clamp(1 - Math.abs(posOf(ans) - posOf(ref)) / (cfg.accZero || 8786), 0, 1);
  }
  // 打完一局给的经验和金币（accounts.js record）还按原来那条曲线算：0.5 ^ (差几节 ÷ 700)。2026-12-19 只改了显示的准确率，
  // 没改奖励，所以这里另记一份
  function payOf(ans, ref, j) {
    if (!ans || (j && j.zero)) return 0;
    if (j && j.exact) return 1;
    return Math.pow(0.5, Math.abs(posOf(ans) - posOf(ref)) / 700);
  }
  // 一局的准确率，取整到百分之一。不是每一回合都全中的话，最多写 99，免得四舍五入出一个假的 100
  function accPct(st) {
    if (!st.n) return 0;
    const pct = Math.round((st.acc / st.n) * 100);
    return pct >= 100 && st.exact < st.n ? 99 : pct;
  }

  // 每个人自己点要打谁。时间到了还没点的（还有点的那个人已经不在场上的）：随机打一个还站着的对手。
  function defaultTarget(g, a, fighters) {
    const foes = fighters.filter((p) => p !== a);
    return foes.length ? pickOne(foes) : null;
  }
  // 血最多的那个对手（不算自己）。血一样多，就是座位上排在自己后面最近的那个。电脑不随便挑人的时候打他
  function topTarget(g, a) {
    const seats = [...g.players.values()];
    const at = seats.indexOf(a);
    let best = null;
    for (let k = 1; k < seats.length; k++) {
      const p = seats[(at + k) % seats.length];
      if (p === a || !p.alive) continue;
      if (!best || p.hp > best.hp) best = p;
    }
    return best;
  }

  // ---------- 结算：只动数字，不碰网络。返回要发给页面的那份结果 ----------
  // 落后加成：打的人的血比挨打的人少多少。页面上对手头顶的“+32%”是同一条算式（public/bible/brawl.js 的 upOf）
  const upOf = (g, mine, theirs, full = g.hp || cfg.hp) => 1 + (cfg.behindBonus || 0) * clamp((theirs - mine) / full, 0, 1);
  // 平均用时（秒，一位小数；没有算得上的回合是 null）：自己按下出拳的回合，从经文出现到出拳的平均。
  // 每日挑战里，时间到了自动出的拳也算，算整个回合（2026-12-27 用户定的）；别的玩法和个人主页不算
  const secOf = (g, s) => {
    const n = s.tn + (g.daily ? s.ltn : 0), t = s.ms + (g.daily ? s.lms : 0);
    return n ? Math.round(t / n / 100) / 10 : null;
  };
  function settle(g) {
    const { ref, r } = g;
    const mode = g.mode || 'ffa';
    const mult = mode === 'royale' ? 1 : 1 + cfg.roundStep * (r - 1);
    const ms = msOf(g);
    const maxR = g.maxR || cfg.maxRounds;      // 每日挑战只打五回合（g.maxR）
    const pl = [...g.players.values()];
    const startHp = new Map(pl.map((p) => [p.id, p.hp]));
    const fighters = pl.filter((p) => p.alive);

    for (const p of pl) {
      const j = judge(p.ans, ref);
      // 快慢按这回合本来的长短算（从经文出现起用了多久）：巴别把倒计时提前了，已经出了拳的人不吃亏，谁也不多拿
      const left = p.ans ? clamp(g.startAt + ms - p.ans.at, 0, ms) : 0;
      const speed = 1 + cfg.speedBonus * (left / ms);
      // 幽灵照样答题，但打不出伤害。pow 是没取整的力道（准 × 回合 × 快），打谁定了以后再乘落后加成
      const pow = p.alive ? j.base * mult * speed : 0;
      // 结算界面的四个数用的：counts 这一回合算不算数（回合开始时还站着，或者倒下以后照样出了拳；
      // 倒下以后不再出拳的回合不算，免得把人越拖越低）、acc 猜得多准、used 从经文出现到出拳用了多少毫秒（没出拳算整个回合）
      // far：离正确答案多少节（大逃杀按它排谁最远；没出拳是无穷远，用铁拳猜对书卷是 0）
      // took：这回合已经有几拳打在他身上（大乱斗里第二拳起减半，见下面）
      p.round = { tier: j.tier, exact: !!j.exact, mp: j.mp, raw: Math.round(pow), pow, taken: 0, took: 0, at: p.ans ? p.ans.at : Infinity,
        // （铁拳没猜对书卷是 0 分：排在所有猜了的人后面，只比没出拳的近）
        far: p.ans ? (j.exact ? 0 : j.zero ? B.total : Math.abs(posOf(p.ans) - posOf(ref))) : Infinity,
        // used 从这节经文出现算起
        counts: p.alive || !!p.ans, acc: accOf(p.ans, ref, j), pay: payOf(p.ans, ref, j),
        // 每日挑战这一节得几分（满分 DAILY.top，和以前单人模式的秤是同一条曲线：payOf）
        pts: g.daily ? Math.round(DAILY.top * payOf(p.ans, ref, j)) : 0, used: p.ans ? clamp(p.ans.at - g.startAt, 0, ms) : ms };
    }

    // 出拳：最准的先打。大家是同时出的拳，所以这回合被打倒的人，自己那一拳照样算数
    const order = fighters.filter((p) => p.round.pow > 0)
      .sort((a, b) => rankOf(b.round.tier) - rankOf(a.round.tier) || b.round.raw - a.round.raw || a.round.at - b.round.at);
    const hits = [];
    // 同时倒下的人谁排前面：这回合命中等级高的，再比回合开始时的血
    const better = (a, b) => rankOf(b.round.tier) - rankOf(a.round.tier) || startHp.get(b.id) - startHp.get(a.id) || b.round.raw - a.round.raw || a.round.at - b.round.at;
    let fallen = [];
    let win = null;
    let winTeam = -1;

    if (mode === 'teams') {
      // 队伍对决：拳打在对面那一队共用的血条上。点了对面的谁，就冲着谁打（只是演出来的样子）；没点就随便挑一个
      // 2026-12-21 用户定的：每队一回合只打一拳，用这一队离正确答案最近的那个人的答案（一样近的，先出拳的），由他的小动物上去打；
      // 队里别人的答案不算伤害（回蓝照常）。所以一局多长和每队几个人关系不大，血量和大乱斗一样
      const T = g.teams;
      const startT = T.map((t) => t.hp);
      const dealt = [0, 0];
      const takenT = [0, 0];
      const lead = [0, 1].map((k) => order.filter((a) => a.team === k).sort((a, b) => a.round.far - b.round.far || a.round.at - b.round.at)[0]).filter(Boolean);
      for (const a of order) {
        if (!lead.includes(a)) continue;
        const foes = fighters.filter((p) => p.team !== a.team);
        let t = a.aim ? g.players.get(a.aim) : null;
        if (!t || !foes.includes(t)) t = foes.length ? pickOne(foes) : null;
        if (!t) continue;
        // 落后加成按两队的血差算；一队一回合最多掉 capPerRound × 这一队的人数（现在每队只打一拳，碰不到）
        const up = upOf(g, startT[a.team], startT[t.team], g.teamHp);
        // 不到 1 点算打空（这一拳不打）；打得出的至少 1 点，到了上限也是（2026-12-21：以前到了上限会打出 0 点）
        if (a.round.pow * up < 1) { a.round.tier = 'miss'; continue; }
        const d = Math.max(1, Math.min(Math.round(a.round.pow * up), cfg.capPerRound * T[t.team].n - takenT[t.team]));
        takenT[t.team] += d;
        t.round.taken += d;
        T[t.team].hp = Math.max(0, T[t.team].hp - d);
        dealt[a.team] += d;
        a.stats.dmg += d;
        a.stats.best = Math.max(a.stats.best, d);
        hits.push({ f: a.id, t: t.id, d, tier: a.round.tier, hp: T[t.team].hp, up: Math.round(up * 100) / 100 });
      }
      const dead = T.map((t) => t.hp <= 0);
      // 两队一起空：这回合打得多的那一队赢，剩一滴血（一样多：回合开始时血多的）
      if (dead[0] && dead[1]) { winTeam = dealt[0] === dealt[1] ? (startT[0] >= startT[1] ? 0 : 1) : (dealt[0] > dealt[1] ? 0 : 1); T[winTeam].hp = 1; }
      else if (dead[0] || dead[1]) winTeam = dead[0] ? 1 : 0;
      else if (maxR && r >= maxR) winTeam = T[0].hp === T[1].hp ? (dealt[0] >= dealt[1] ? 0 : 1) : (T[0].hp > T[1].hp ? 0 : 1);
      for (const p of pl) p.hp = T[p.team].hp;      // 每个人身上的血就是自己那一队的血
      if (winTeam >= 0) {
        for (const p of pl) p.place = p.team === winTeam ? 1 : 2;
        if (T[1 - winTeam].hp <= 0) { fallen = pl.filter((p) => p.team !== winTeam); for (const p of fallen) { p.alive = false; p.out = r; } }
        win = pl.find((p) => p.team === winTeam) || null;
      }
    } else {
      if (mode === 'royale') {
        // 大逃杀：没出拳的全出局；都出了拳，就是离得最远的那一个（一样远：出拳晚的）。总要有人留下
        const said = fighters.filter((p) => p.ans);
        let outs = [];
        if (!said.length) outs = fighters.length > 1 ? [pickOne(fighters)] : [];
        else {
          outs = fighters.filter((p) => !p.ans);
          if (!outs.length && fighters.length > 1) outs = [fighters.slice().sort((x, y) => y.round.far - x.round.far || y.round.at - x.round.at)[0]];
        }
        // 留下的人里猜得最近的那位出拳，把出局的打倒
        const best = fighters.filter((p) => !outs.includes(p)).sort((x, y) => x.round.far - y.round.far || x.round.at - y.round.at)[0];
        for (const o of outs) {
          o.hp = 0;
          if (best) hits.push({ f: best.id, t: o.id, d: 0, tier: best.round.tier === 'none' ? 'miss' : best.round.tier, hp: 0, up: 1, out: 1 });
        }
      } else {
        for (const a of order) {
          let t = a.aim ? g.players.get(a.aim) : null;
          if (!t || t === a || !fighters.includes(t)) t = defaultTarget(g, a, fighters);
          if (!t) continue;
          // 落后加成：回合开始时自己的血比对方少多少（占开局满血的几成），这一拳就重几成。大家同时出拳，所以都按回合开始时的血算
          const up = upOf(g, startHp.get(a.id), startHp.get(t.id));
          const full = a.round.pow * up;
          // 不到 1 点：算打空，这一拳不打（2026-12-21 用户定的：最小伤害是 1，再小就是打空）
          if (full < 1) { a.round.tier = 'miss'; continue; }
          // 一个人一回合挨好几拳（2026-12-21 用户定的）：第一拳照算，第二拳起每一拳比前一拳再减一半（× 0.5、× 0.25……），
          // 按打出去的先后（最准的先打）；减完最少 1 点。一回合最多掉 capPerRound 点血，但打得出的一拳至少 1 点（以前到了上限会打出 0 点）
          const d = Math.max(1, Math.min(Math.round(full * Math.pow(0.5, t.round.took)), cfg.capPerRound - t.round.taken));
          t.round.took += 1;
          t.round.taken += d;
          // 每日挑战：五节一定打满，最后一回合之前谁也不会倒下，血最少剩 1（2026-12-25 用户定的）
          t.hp = Math.max(g.daily && g.maxR && r < g.maxR ? 1 : 0, t.hp - d);
          a.stats.dmg += d;
          a.stats.best = Math.max(a.stats.best, d);
          hits.push({ f: a.id, t: t.id, d, tier: a.round.tier, hp: t.hp, up: Math.round(up * 100) / 100 });
        }
      }
      // 倒下的人。同时倒下：这回合命中等级高的排前面，再比回合开始时的血
      fallen = fighters.filter((p) => p.hp <= 0).sort(better);
      const standing = fighters.filter((p) => p.hp > 0);
      if (standing.length === 1) win = standing[0];
      else if (standing.length === 0 && fallen.length) { win = fallen.shift(); win.hp = 1; }      // 一起倒下的人里最好的那个站着，剩一滴血
      else if (standing.length > 1 && maxR && r >= maxR) {
        // 打满了还没分出胜负：到此为止，按血排名次（血一样多，这回合打得好的排前面）
        standing.sort((a, b) => b.hp - a.hp || better(a, b));
        standing.forEach((p, k) => { p.place = k + 1; });
        win = standing[0];
      }
      const ahead = standing.length + (win && standing.length === 0 ? 1 : 0);
      fallen.forEach((p, k) => { p.alive = false; p.out = r; p.place = ahead + k + 1; });
      if (win) win.place = 1;
    }

    // 回蓝：答题的（答得越近越多）+ 挨打的（这回合被打掉的血越多越多；回合倍率不算在里面，所以前后期攒得一样快）。
    // 幽灵不挨打，只有答题那一份
    const perDamage = g.daily && Number.isFinite(DAILY.mpPerDamage) ? DAILY.mpPerDamage : cfg.mpPerDamage;      // 每日挑战挨打回得少
    for (const p of pl) {
      p.mp = Math.min(cfg.mp, p.mp + p.round.mp + Math.round((p.round.taken / mult) * perDamage));
      p.stats.rounds += 1;
      p.stats.pts += p.round.pts;
      if (rankOf(p.round.tier) >= 1) p.stats.hits += 1;
      if (p.round.exact) p.stats.exact += 1;
      if (p.round.counts) {
        p.stats.n += 1;
        p.stats.acc += p.round.acc;
        p.stats.pay += p.round.pay;
        // 用时只算出了拳的回合：从经文出来到按下出拳（2026-12-19 用户定的）。没出拳的回合没有用时，只在准确率里算 0
        // 时间到了自动出的拳不算用时（tn 是算了用时的回合数，2026-12-24）
        // 自动出的拳另外记在 ltn 里（几回合）、lms 里（每回合按整个回合的长短算）：只有每日挑战的平均用时把它们算上（2026-12-27 用户定的，见 secOf）
        if (p.ans) { p.stats.said += 1; if (!p.ans.late) { p.stats.tn += 1; p.stats.ms += p.round.used; } else { p.stats.ltn += 1; p.stats.lms += ms; } }
        if (rankOf(p.round.tier) >= rankOf('hit')) p.stats.book += 1;      // 书卷对了（普攻或重击）
      }
    }

    // 每日挑战提前分出了胜负：赢的人剩下没打的每一节都按满分算（输的人那几节是 0 分）
    if (g.daily && win) for (const p of pl) p.stats.bonus = p === win ? Math.max(0, g.daily.list.length - r) * DAILY.top : 0;
    const A = cfg.anim;
    const per = hits.length > 5 ? A.hitFast : A.hit;
    const playMs = A.reveal + A.tiers + hits.length * per
      + (fallen.length ? A.ko : 0) + (win ? A.win : A.rest);
    return {
      k: 'result', r, i: g.truth, ref, per,
      tiers: pl.map((p) => [p.id, p.round.tier, p.round.exact ? 1 : 0]),
      // 每个人答的是哪：[谁, 卷, 章, 节]（章、节没选就是 null；没作答的人不在里面）。页面拿它在结算的横轴上摆位置
      ans: pl.filter((p) => p.ans).map((p) => [p.id, p.ans.b, p.ans.c, p.ans.v]),
      hits,
      pl: rowsOf(g),
      ...(g.teams ? { tm: tmOf(g) } : {}),
      ko: fallen.map((p) => p.id),
      // 每日挑战：[谁, 这一节得几分, 一共几分]
      ...(g.daily ? { pts: pl.map((p) => [p.id, p.round.pts, p.stats.pts]) } : {}),
      win: win ? win.id : null,
      ...(winTeam >= 0 ? { wt: winTeam } : {}),
      playMs,
      final: win ? pl.slice().sort((a, b) => a.place - b.place || b.stats.acc - a.stats.acc).map((p) => ({
        // 结算界面每个人的四个数：acc 准确率（百分之几）、sec 出了拳的回合平均每回合用了几秒（一位小数；一拳没出是 null）、book 猜对书卷的回合数
        // （书卷对了就算，章和节也对的当然也算，用铁拳猜对的也算）、exact 正好猜中那一节的回合数（铁拳猜对书卷按游戏规则是满分，也算）。
        // dmg 和 best（总伤害、最强一击）页面现在不显示了，数还留着
        id: p.id, place: p.place, out: p.out, exact: p.stats.exact, book: p.stats.book, dmg: p.stats.dmg, best: p.stats.best,
        acc: accPct(p.stats), sec: secOf(g, p.stats),
        ...(g.teams ? { tm: p.team } : {}),
        ...(g.daily ? { sc: p.stats.pts + (p.stats.bonus || 0), bonus: p.stats.bonus || 0, cast: castOf(p.stats) } : {}),
      })) : null,
    };
  }

  // ---------- 一局 ----------
  function stop(g, tell = true) {
    if (games.get(g.room) !== g) return;
    for (const t of g.timers) clearTimeout(t);
    g.timers.clear();
    games.delete(g.room);
    if (tell) send(g, { k: 'stop' });
  }
  // 定时器：到点时这一局要是已经收场（或者房间没了），就什么也不做
  function later(g, delay, fn) {
    const t = setTimeout(() => {
      g.timers.delete(t);
      if (games.get(g.room) !== g) return;
      if (!rooms.has(g.room)) { stop(g, false); return; }
      try { fn(); } catch (e) { log('大乱斗出错：', e && e.stack ? e.stack : e); stop(g); }
    }, delay);
    if (t.unref) t.unref();
    g.timers.add(t);
    return t;
  }

  function nextRound(g) {
    g.r += 1;
    g.truth = g.daily ? g.daily.list[Math.min(g.r, g.daily.list.length) - 1] : pickVerse(g);
    g.used.add(g.truth);
    g.ref = B.refAt(g.truth);
    g.state = 'ask';
    const ms = msOf(g);
    g.startAt = now() + cfg.leadMs;
    g.endsAt = g.startAt + ms;
    g.typeMs = typeMsOf(g.truth, typeCap(ms));
    g.typeMin = typeMinOf(g.truth, typeCap(ms));
    g.hex = { blank: new Set(), babel: new Set(), dark: new Set() };      // 这回合谁中了哪一招
    g.last = null;
    g.closing = false;
    for (const p of g.players.values()) { p.ans = null; p.aim = null; p.round = null; p.fx = {}; }
    send(g, { k: 'round', r: g.r, mult: multOf(g.r), en: text.en[g.truth], zh: text.zh[g.truth], ms, lead: cfg.leadMs, typed: g.typeMs, pl: rowsOf(g), ...(g.teams ? { tm: tmOf(g) } : {}) });
    g.roundTimer = later(g, cfg.leadMs + ms + cfg.graceMs, () => finish(g));
    for (const p of g.players.values()) if (p.bot) planBot(g, p);
  }

  function finish(g) {
    if (g.state !== 'ask') return;
    clearTimeout(g.roundTimer);
    g.timers.delete(g.roundTimer);
    for (const t of g.botTimers) { clearTimeout(t); g.timers.delete(t); }
    g.botTimers = [];
    // 还没出拳的电脑，现在出（大家都答完了提前结算的话，它也算答得早）
    // 每日挑战（算数的那一局）：人已经走了、这一节又没出拳，就不结算了：这一局停在上一节，回来还是这一节
    if (g.daily && g.daily.run) {
      const me = [...g.players.values()].find((p) => !p.bot);
      if (me && !me.ans && !here(g, me)) { stop(g, false); return; }
    }
    for (const p of g.players.values()) if (p.bot && !p.ans) botAnswer(g, p, true);
    const result = settle(g);
    g.state = result.win ? 'over' : 'show';
    if (g.daily && g.daily.run) saveRun(g);
    if (result.win) tellFinal(g);
    g.last = result;
    send(g, result);
    if (result.win) later(g, 15 * 60 * 1000, () => stop(g, false));       // 打完了：留一刻钟给大家看结果
    else later(g, result.playMs, () => nextRound(g));
  }

  // 在场的人都出拳了，就不用等到时间走完
  function checkAllIn(g) {
    if (g.state !== 'ask' || g.closing) return;
    const waiting = [...g.players.values()].filter((p) => !p.ans && (p.bot || here(g, p) || back(p)));
    if (waiting.some((p) => !p.bot)) return;
    g.closing = true;
    g.allIn = later(g, cfg.allInMs, () => { g.closing = false; g.allIn = null; finish(g); });
  }

  // 记下一个答案。用了“铁拳”的人只记书卷：章和节交上来也不算
  // late：时间到了才自动出的拳（自己没按出拳键）。照样算答了，但不算进平均用时（2026-12-24 用户：平均用时是自己按下出拳的回合的平均）
  const noted = (p, a, at, late) => ({ ...(p.fx.fist ? { b: a.b, c: null, v: null, fist: true } : { b: a.b, c: a.c, v: a.v }), at, ...(late ? { late: true } : {}) });
  // 页面交上来的东西带着它看到的是第几回合（r）：网络慢、或者从断线里补发过来的上一回合的，不算到这一回合头上。
  // 没带 r 的（旧页面）照旧收
  const stale = (g, p) => Number.isInteger(p.r) && p.r !== g.r;
  function answer(g, p, a, late) {
    if (g.state !== 'ask' || p.ans) return false;
    p.ans = noted(p, a, now(), late);
    send(g, { k: 'in', id: p.id });
    checkAllIn(g);
    return true;
  }

  // ---------- 技能 ----------
  // 每个技能有自己的价钱，蓝够了才能放；还要等经文出到它规定的地方（价钱 cost 和时机 from 都在 brawl-config.js）。
  //   book     天启：告诉自己正确答案属于八类里的哪一类（cfg.cats，比如保罗书信）。出题范围只有一类的局放不了（不扣蓝）。
  //            （2026-12-20 晚起；以前先是直接告诉哪一卷，2026-12-20 白天是新约还是旧约）
  //   compass  寻迹：自己先选好一节（书卷、章、节），告诉自己正确的经文在它往后还是往前、差几节（准确的节数，见 dialOf）；
  //            正好就是这一节就说是。开了铁拳以后放不了（铁拳只交书卷，要查距离得先查再开铁拳）
  //   fist     铁拳：这一回合自己只猜书卷，书卷对了就是满分；书卷不对是 0 分。冷却 1 回合
  // 给自己的三个一回合里可以连着放（2026-12-20 用户定的；以前天启和铁拳一回合只能用一个）。天启、铁拳一回合一次；
  // 寻迹蓝够就能放好几次，每次换一节量（2026-12-24 用户定的），页面上只留最后一次的结果。
  //   blank    缴械：其他人选书卷、章、节的按钮没了，只剩一根没有刻度、没有颜色的滑块。第一个字出来就能用
  //   babel    巴别：其他人大屏幕上的经文整节倒过来，这一回合的倒计时（所有人的）马上变成 cut 毫秒（15 秒）。
  //            剩下不到 until（15 秒）就放不了（2026-12-21 用户定的）
  //   dark     熄灯：其他人的大屏幕黑掉。经文第一个字出现 3 秒以后才能用（skills.dark.after）
  // 后三个打的是场上其他所有还活着、还没出拳的人，只管这一回合。同一招一个人一回合只中一次：
  // 两个人都放了“缴械”，各自打到对方，别人只算一次；一个放“缴械”一个放“熄灯”，两个都生效。
  // 幽灵只能放后三个。被熄灯、被缴械的人什么都照样能放（2026-12-21 用户定的；以前被熄灯的人这一回合放不了给自己的三个）。
  // 有冷却的（cd，见 brawl-config.js：后三个和铁拳）：活着的人放了一次，要再等 cd 回合才能再放；幽灵没有冷却。
  // 冷却是每个人、每个技能各算各的（用户 2026-12-20 再说了一次）：别人放了同一招不影响我，我放了这一招不影响我的别的招。
  // p.cd[kind] 记的是“到第几回合为止还不能放”。
  // 这个技能还要等几回合（0 = 现在就能放）。放的那一回合剩下的时间也算在冷却里
  function cdLeft(g, p, kind) {
    const def = cfg.skills[kind];
    if (!def || !(def.cd > 0) || !p.alive || !p.cd) return 0;
    const until = p.cd[kind] || 0;
    return g.r <= until ? Math.min(def.cd, until - g.r + 1) : 0;
  }
  // 一个技能这回合几时能放：经文第一个字出现以后多少毫秒（after 是写死的毫秒数，from 是经文出到几成）
  const opensAfter = (g, def) => (Number.isFinite(def.after) ? def.after : g.typeMin * (def.from || 0));
  // 寻迹报给页面的：way 方向（1 往后，-1 往前，0 正是这一节）和 n 差几节（准确的节数；用户 2026-12-20 定的，
  // 当天试过只报距离档，用户不要）。比 cap（5000）还远：n 就是 cap，over = 1，页面写「5,000+」，准确的数不发
  function dialOf(d) {
    const cap = (cfg.skills.compass && cfg.skills.compass.cap) || Infinity;
    const n = Math.abs(d);
    return n > cap ? { way: Math.sign(d), n: cap, over: 1 } : { way: Math.sign(d), n, over: 0 };
  }
  // at：寻迹要的那一节（页面交上来的 { b, c, v }）。电脑放寻迹不带，见下面
  function cast(g, p, kind, at = null) {
    const def = Object.prototype.hasOwnProperty.call(cfg.skills, kind) ? cfg.skills[kind] : null;
    if (!def || g.state !== 'ask' || now() >= g.endsAt) return { ok: false, code: 'closed' };
    if (g.daily && DAILY.selfOnly && !SELF.includes(kind)) return { ok: false, code: 'mode' };      // 每日挑战：只有对自己的三个
    if (now() < g.startAt + opensAfter(g, def)) return { ok: false, code: 'early' };      // 这个技能这回合还没到能用的时候
    if (def.until > 0 && now() > g.endsAt - def.until) return { ok: false, code: 'late' };  // 回合快结束了（现在没有技能用它）
    const cool = cdLeft(g, p, kind);
    if (cool > 0) return { ok: false, code: 'cd', n: cool };          // 还在冷却（只有活着的人才有）
    if (p.mp < def.cost) return { ok: false, code: 'mp' };
    const out = { ok: true };
    const fx = { k: 'fx', kind, f: p.id };
    if (SELF.includes(kind)) {
      if (!p.alive) return { ok: false, code: 'ghost' };          // 幽灵只能捣乱
      if (p.ans) return { ok: false, code: 'answered' };
      // 天启、铁拳一回合一次；寻迹蓝够就能一回合放好几次（2026-12-24 用户定的），只是同一节不能连着量两次（不扣蓝）
      if (kind !== 'compass' && p.fx[kind] !== undefined) return { ok: false, code: 'used' };
      if (kind === 'book') {
        if (oneSet(g.opts)) return { ok: false, code: 'one' };   // 这一局本来就只有这一类：不扣蓝
        p.fx.book = B.books[g.ref.b].cat;                       // 八类里的第几类（0 摩西五经 … 7 普通书信和启示录）
        out.cat = p.fx.book;
      } else if (kind === 'compass') {
        if (p.fx.fist) return { ok: false, code: 'fist' };      // 开了铁拳就只交书卷了：不扣蓝
        // 从哪一节量：真人交上来的那一节（书卷、章、节都要有，而且是圣经里真有的一节）；电脑随便在出题的那一段里挑一节
        let i = -1;
        if (at && typeof at === 'object') {
          const { b, c, v } = at;
          if (Number.isInteger(b) && b >= 0 && b < B.books.length && Number.isInteger(c) && c >= 1 && c <= B.books[b].ch.length && Number.isInteger(v) && v >= 1 && v <= B.books[b].ch[c - 1]) i = B.chapterOf(b, c).start + v - 1;
        }
        if (i < 0 && p.bot) { const span = booksOf(g.opts); const b = pickOne(span.length ? span : [0]); i = B.books[b].start + Math.floor(random() * B.books[b].n); }
        if (i < 0) return { ok: false, code: 'pick' };            // 还没选好一节：不扣蓝
        if (p.fx.compass && p.fx.compass.i === i) return { ok: false, code: 'same' };   // 刚量过这一节：不扣蓝
        // d：正确的经文比这一节往后几节（负数是往前，0 就是这一节）。页面拿到方向和差几节
        p.fx.compass = { i, d: g.truth - i };
        Object.assign(out, dialOf(p.fx.compass.d));
      } else p.fx.fist = true;                                    // 铁拳：从现在起这一回合他只交书卷（answer 里的 noted）
      if (p.alive && def.cd > 0) { p.cd[kind] = g.r + def.cd; out.cd = p.cd[kind]; }      // 铁拳的冷却
    } else {
      const hit = [...g.players.values()].filter((t) => t !== p && t.alive && !t.ans && !g.hex[kind].has(t.id) && !(g.teams && t.team === p.team));
      if (!hit.length) return { ok: false, code: 'target' };       // 都出拳了，或者都已经中过这一招：不白扣蓝
      for (const t of hit) { g.hex[kind].add(t.id); t.fx[kind] = true; }
      fx.to = hit.map((t) => t.id);
      if (def.cut > 0) cutClock(g, def.cut);
      if (def.cut > 0) fx.left = Math.max(0, g.endsAt - now());      // 页面按它把倒计时拨过去
      if (p.alive && def.cd > 0) { p.cd[kind] = g.r + def.cd; out.cd = p.cd[kind]; }      // 冷却：到这一回合为止不能再放
    }
    p.mp -= def.cost;
    p.stats.cast += 1;      // 放出来了才算一次（没扣蓝的不算）；寻迹一回合放几次就是几次。每日挑战的结算界面和排行榜上有这个数（2026-12-31 用户要的）
    fx.mp = p.mp;
    out.mp = p.mp;
    send(g, fx);
    return out;
  }
  // 巴别：这一回合还剩不止 ms 毫秒的话，就只剩 ms 毫秒（所有人一起）。结算的定时器跟着提前；还没出拳的电脑重新在剩下的时间里挑个时候出拳
  // （原来定的时候要是更早，就还是那个时候，botAnswer 只算第一次）
  function cutClock(g, ms) {
    const t = now();
    if (g.endsAt - t <= ms) return;
    g.endsAt = t + ms;
    clearTimeout(g.roundTimer);
    g.timers.delete(g.roundTimer);
    g.roundTimer = later(g, g.endsAt - t + cfg.graceMs, () => finish(g));
    for (const p of g.players.values()) {
      if (!p.bot || p.ans) continue;
      const pace = p.pace || [cfg.bot.answerFrom, cfg.bot.answerTo];
      g.botTimers.push(later(g, Math.max(0, g.startAt - t) + (g.endsAt - Math.max(t, g.startAt)) * rnd(pace[0], pace[1]), () => { botAnswer(g, p, false); }));
    }
  }

  // ---------- 电脑对手 ----------
  function planBot(g, p) {
    // 电脑打谁：有时随便挑一个还站着的，其余时候打血最多的
    // （队伍对决：对面随便一个；大逃杀不用挑）
    if (p.alive && g.mode !== 'royale') {
      const foes = [...g.players.values()].filter((t) => t !== p && t.alive && !(g.teams && t.team === p.team));
      const t = g.teams || random() < cfg.bot.randomAim ? (foes.length ? pickOne(foes) : null) : topTarget(g, p);
      if (t) p.aim = t.id;
    }
    // 冠军之路的对手有自己的快慢（p.pace）
    const pace = p.pace || [cfg.bot.answerFrom, cfg.bot.answerTo];
    const at = cfg.leadMs + msOf(g) * rnd(pace[0], pace[1]);
    g.botTimers.push(later(g, at, () => { botAnswer(g, p, false); }));
    // 蓝够了：也许放一个技能（放哪个见 botSkill）。什么时候放：这个技能能用了以后，再过一小会儿
    const kind = g.daily && DAILY.selfOnly ? null : botSkill(p, g);      // 每日挑战的电脑不放技能
    if (kind) {
      const def = cfg.skills[kind];
      const opens = opensAfter(g, def);
      const when = cfg.leadMs + opens + (opens > 0 ? rnd(200, 2200) : rnd(600, 4200));
      g.botTimers.push(later(g, when, () => { if (p.mp >= def.cost) cast(g, p, kind); }));
    }
  }
  // 电脑这回合放不放技能、放哪个。它心里先认准一个（六个里随便挑；幽灵只挑打别人的三个），攒够那个的价钱以后，
  // 每回合有 bot.cast 的机会放出去，放完再认准下一个。这样便宜的不会被用个不停，贵的也攒得到
  function botSkill(p, g = null) {
    // 还在冷却的不挑
    // （出题范围只有一类的局，天启放不了，也不挑）
    const can = (p.alive ? [...SELF, ...FOE] : FOE).filter((k) => !g || (cdLeft(g, p, k) === 0 && !(k === 'book' && oneSet(g.opts))));
    if (!can.length) return null;
    // 每日挑战的电脑（eager）：不先认准一个再攒，蓝够放哪个就放哪个，挑放得起的里面最贵的（一样贵的随便挑一个）。
    // 只打五回合，照老办法常常一次都放不出来（2026-12-25 用户：电脑也要放技能）
    if (p.eager) {
      const afford = can.filter((k) => cfg.skills[k].cost <= p.mp);
      if (!afford.length) return null;
      const top = Math.max(...afford.map((k) => cfg.skills[k].cost));
      // 只放得起最便宜的那一档（天启）时，一半的时候先不放，攒着放贵一点的：不然五回合里几乎回回都是天启，对手看不出它放了什么
      const dear = Math.min(...can.map((k) => cfg.skills[k].cost)) < top;
      if (random() >= (Number.isFinite(p.castP) ? p.castP : cfg.bot.cast) * (dear ? 1 : 0.5)) return null;
      return pickOne(afford.filter((k) => cfg.skills[k].cost === top));
    }
    if (!can.includes(p.want)) p.want = pickOne(can);
    if (p.mp < cfg.skills[p.want].cost || random() >= (Number.isFinite(p.castP) ? p.castP : cfg.bot.cast)) return null;
    const kind = p.want;
    p.want = null;
    return kind;
  }
  // 电脑先抽一个命中等级，再照着它编一个答案。用了“天启”（知道是哪一类）至少擦边，用了“寻迹”至少猜对书卷；
  // 被缴械、被熄灯、经文被倒过来，各降一级。用了“铁拳”的只交书卷：抽到书卷对的（普攻或重击），就是满分
  function botAnswer(g, p, late) {
    if (g.state !== 'ask' || p.ans) return;
    const odds = p.odds || cfg.bot.odds;      // 冠军之路的对手有自己的命中率
    let roll = random();
    let tier = 'miss';
    for (const name of TIERS.slice().reverse()) { if (roll < odds[name]) { tier = name; break; } roll -= odds[name]; }
    let rank = rankOf(tier);
    if (p.fx.book !== undefined) rank = Math.max(rank, rankOf('graze'));
    if (p.fx.compass) rank = Math.max(rank, rankOf('hit'));
    rank -= (p.fx.blank ? 1 : 0) + (p.fx.dark ? 1 : 0) + (p.fx.babel ? 1 : 0);
    tier = TIERS[clamp(rank, 0, TIERS.length - 1)];
    const { ref } = g;
    const bk = B.books[ref.b];
    const n = B.chapterOf(ref.b, ref.c).n;
    // 猜错书卷的时候猜哪一卷：只在这一局出题的那一段里猜（booksOf）。冠军之路上律法书的拳手猜错了也还是律法书里的
    // 一卷，不会猜到启示录去（用户 2026-12-17 定的）；房间里选了旧约、新约或者某一类，电脑对手也只在那里面猜。
    // 擦伤：另一卷，但离得不到 dmgZero 节（只交书卷，算那卷的正中间；有同一大类的就先挑同一大类的）；打空：离得更远的一卷
    // （2026-12-21 伤害改成直线以后的意思，见 judge）。那一段里没有这样的书卷：就在这一段里随便另挑一卷，判成什么由 judge 说了算。
    // 整段只有一卷：改猜这一卷的另一章
    let wrongBooks = [];
    if (tier === 'graze' || tier === 'miss') {
      const inSpan = booksOf(g.opts).filter((b) => b !== ref.b);
      const close = (b) => Math.abs(B.books[b].start + B.books[b].n / 2 - posOf(ref)) < (cfg.dmgZero || 3000);
      const fit = inSpan.filter((b) => close(b) === (tier === 'graze'));
      const kin = fit.filter((b) => B.books[b].cat === bk.cat);
      wrongBooks = tier === 'graze' && kin.length ? kin : fit.length ? fit : inSpan;
      if (!wrongBooks.length) tier = 'hit';
    }
    let a = { b: ref.b, c: ref.c, v: ref.v };
    if (tier === 'heavy') {
      if (n < 2) a.v = ref.v;
      else { let v = ref.v + pickOne([-1, 1]) * (1 + Math.floor(random() * 6)); v = clamp(v, 1, n); if (v === ref.v) v = ref.v > 1 ? ref.v - 1 : ref.v + 1; a.v = v; }
    } else if (tier === 'hit') {
      if (bk.ch.length < 2) a.v = n > 1 ? (ref.v > 1 ? ref.v - 1 : ref.v + 1) : ref.v;
      else { let c = 1 + Math.floor(random() * bk.ch.length); if (c === ref.c) c = c > 1 ? c - 1 : c + 1; a = { b: ref.b, c, v: null }; }
    } else if (tier === 'graze' || tier === 'miss') {
      a = { b: pickOne(wrongBooks), c: null, v: null };
    }
    if (late) p.ans = noted(p, a, Math.min(now(), g.endsAt), true); else answer(g, p, a);
  }

  // ---------- 谁是谁 ----------
  // 这条连接登录的是哪个账号（server.js 在连接上记的 data.uid；没登录是 null）
  const sockOf = (sid) => (sid && io.sockets && io.sockets.sockets ? io.sockets.sockets.get(sid) || null : null);
  const uidOf = (sid) => { const s = sockOf(sid); return s && s.data && typeof s.data.uid === 'string' ? s.data.uid : null; };
  // 一局打完：登录了的人，各自的成绩交给 onFinal 记到账号上（个人主页的数据）。电脑不记；中途被房主停掉的局也不记。
  // 人还连着的按现在的登录算（中途退出登录就不记），已经走了的按开打时的算。
  function tellFinal(g) {
    const t = now() - g.bornAt;
    for (const p of g.players.values()) {
      if (p.bot) continue;
      const s = sockOf(p.sid);
      const uid = s ? uidOf(p.sid) : p.uid;
      const e = { n: p.stats.n, acc: p.stats.acc, pay: p.stats.pay, ms: p.stats.ms, tn: p.stats.tn, book: p.stats.book, exact: p.stats.exact, said: p.stats.said, t, win: p.place === 1, ...(Number.isInteger(g.road) ? { road: g.road } : {}), ...(g.solo ? { cpu: g.solo } : {}) };
      // 每日挑战：成绩交给 onDaily（算数的记到开打时的那个账号和排行榜上；游客打的当天那五节留一张条子）。它回的话（名次、
      // 连续几天、金币，或者条子）再发给页面（k: 'daily'）
      if (g.daily) {
        const d = g.daily;
        if (d.run) d.run.over = true;
        const entry = { day: d.day, sc: p.stats.pts + (p.stats.bonus || 0), acc: accPct(p.stats), sec: secOf(g, p.stats), book: p.stats.book, exact: p.stats.exact, cast: castOf(p.stats), win: p.place === 1 };
        const tell = (out) => { g.dailyOut = out && typeof out === 'object' ? out : {}; if (games.get(g.room) === g) send(g, { k: 'daily', ...g.dailyOut }); };
        if (!onDaily) { tell(null); continue; }
        Promise.resolve().then(() => onDaily(d.ranked ? d.uid : null, { ...e, t: t + (d.run ? d.run.tBase || 0 : 0), daily: entry, ranked: !!d.ranked, official: d.ranked ? true : !!d.first }))
          .then(tell, (err) => { log('每日挑战：成绩没交出去：', err && err.message ? err.message : err); tell(null); });
        continue;
      }
      if (!uid || !onFinal) continue;
      try { onFinal(uid, e); } catch (err) { log('大乱斗：成绩没交出去：', err && err.message ? err.message : err); }
    }
  }
  // 每日挑战打到一半：记下打到哪了（见 dailyRuns）
  const castOf = (s) => (Number.isFinite(s.cast) ? s.cast : null);      // 一共用了几次技能；不知道是 null
  const blankStats = () => ({ exact: 0, dmg: 0, best: 0, hits: 0, rounds: 0, n: 0, said: 0, tn: 0, ltn: 0, acc: 0, pay: 0, ms: 0, lms: 0, book: 0, pts: 0, bonus: 0, cast: 0 });
  function saveRun(g) {
    const run = g.daily.run;
    const me = [...g.players.values()].find((p) => !p.bot), bot = [...g.players.values()].find((p) => p.bot);
    if (!run || !me || !bot) return;
    Object.assign(run, { done: g.r, hp: [me.hp, bot.hp], mp: [me.mp, bot.mp], stats: { ...me.stats }, cd: [{ ...me.cd }, { ...bot.cd }], an: bot.an, t0: (run.tBase || 0) + (now() - g.bornAt) });
    if (g.daily.uid && runKeep && g.state !== 'over') { try { runKeep(g.daily.uid, { ...run, day: dayKey(run.day) }); } catch (err) { log('每日挑战：进度没存上：', err && err.message ? err.message : err); } }
  }
  // 账号上存的那一份进度（runOf 给的，日期是 '2026-12-25' 那样的字）读成内存里的样子；不像话的不要
  function runFrom(raw, day) {
    if (!raw || typeof raw !== 'object' || raw.day !== dayKey(day)) return null;
    const done = Number.isInteger(raw.done) ? raw.done : 0;
    if (done < 1 || done >= DAILY.rounds) return null;
    const pair = (v, max) => (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isFinite(n) && n >= 0 && n <= max) ? [v[0], v[1]] : null);
    const hp = pair(raw.hp, DAILY.hp), mp = pair(raw.mp, cfg.mp);
    if (!hp || !mp || hp[0] <= 0 || hp[1] <= 0) return null;
    const stats = blankStats();
    for (const k of Object.keys(stats)) if (raw.stats && Number.isFinite(raw.stats[k]) && raw.stats[k] >= 0) stats[k] = raw.stats[k];
    if (!(raw.stats && Number.isFinite(raw.stats.cast))) stats.cast = NaN;      // 还没开始记技能次数时存下的进度：前面几节用了几次不知道，这一局就不写这个数
    const cdOf = (o) => { const out = {}; if (o && typeof o === 'object') for (const k of Object.keys(cfg.skills)) if (Number.isInteger(o[k]) && o[k] > 0 && o[k] < 99) out[k] = o[k]; return out; };
    const cd = Array.isArray(raw.cd) ? [cdOf(raw.cd[0]), cdOf(raw.cd[1])] : [{}, {}];
    return { day, done, hp, mp, stats, cd, an: Number.isInteger(raw.an) && raw.an >= 0 && raw.an < cfg.animals ? raw.an : -1, t0: Number.isFinite(raw.t0) && raw.t0 > 0 ? Math.min(raw.t0, 864e5) : 0, tBase: 0, over: false };
  }
  // 上场的人按昵称旁的那个编号认（页面存在浏览器里的），断线重连换了连接也还是他
  function playerOf(g, socket) {
    for (const p of g.players.values()) if (p.sid === socket.id) return p;
    const room = rooms.get(g.room);
    const pr = room && room.members.get(socket.id);
    const p = pr && typeof pr.id === 'string' ? g.players.get(pr.id.slice(0, 16)) : null;
    if (p && !p.bot && !room.members.has(p.sid)) { p.sid = socket.id; return p; }
    return null;
  }

  function snapshot(g, p) {
    const t = now();
    const asking = g.state === 'ask';
    return {
      k: 'snap', cfg: pubOf(g), state: g.state, r: g.r, mult: multOf(g.r), ms: msOf(g),
      pl: [...g.players.values()].map((q) => ({ id: q.id, name: q.name, an: q.an, bot: q.bot ? 1 : 0, hp: q.hp, mp: q.mp, alive: q.alive ? 1 : 0, in: q.ans ? 1 : 0, place: q.place, ...(g.daily ? { pt: q.stats.pts } : {}), ...(q.wear ? { w: q.wear } : {}), ...(q.ch ? { ch: 1 } : {}), ...(g.teams ? { tm: q.team } : {}), ...(q.max ? { mx: q.max } : {}) })),
      ...(g.teams ? { tm: tmOf(g) } : {}),
      en: g.truth >= 0 ? text.en[g.truth] : '', zh: g.truth >= 0 ? text.zh[g.truth] : '',
      left: asking ? Math.max(0, g.endsAt - t) : 0,
      since: asking ? t - g.startAt : 0,                 // 负数：大屏幕还在报回合数，经文还没开始出
      typed: asking ? g.typeMs : 0,
      hex: asking ? { blank: [...g.hex.blank], babel: [...g.hex.babel], dark: [...g.hex.dark] } : { blank: [], babel: [], dark: [] },
      // book：用了天启的，是八类里的第几类；compass：用了寻迹的，量的那一节（b、c、v）、方向和差几节（dialOf）
      me: p ? { id: p.id, ans: p.ans ? { b: p.ans.b, c: p.ans.c, v: p.ans.v } : null, aim: p.aim, blank: !!p.fx.blank, babel: !!p.fx.babel, dark: !!p.fx.dark, fist: !!p.fx.fist, cd: { ...p.cd }, book: p.fx.book ?? null, compass: asking && p.fx.compass ? { ...B.refAt(p.fx.compass.i), ...dialOf(p.fx.compass.d) } : null } : null,
      last: asking ? null : g.last,
      ...(g.dailyOut ? { dout: g.dailyOut } : {}),
    };
  }

  // ---------- 接上一个连接 ----------
  function attach(socket, allow) {
    const on = (name, fn) => socket.on(name, (p, ack) => {
      const done = typeof ack === 'function' ? ack : () => {};
      if (!p || typeof p !== 'object' || typeof p.room !== 'string' || !/^bg-\d{4}$/.test(p.room) || !allow()) return done({ ok: false, code: 'invalid_argument' });
      const room = rooms.get(p.room);
      if (!room || !room.members.has(socket.id)) return done({ ok: false, code: 'not_permitted' });
      try { done(fn(p, room) || { ok: true }); } catch (e) { log('大乱斗出错：', e && e.stack ? e.stack : e); done({ ok: false, code: 'error' }); }
    });
    const withGame = (fn) => (p, room) => {
      const g = games.get(p.room);
      if (!g) return { ok: false, code: 'no_game' };
      return fn(g, playerOf(g, socket), p, room);
    };

    on('bw:start', (p, room) => {
      if (room.owner !== socket.id) return { ok: false, code: 'not_permitted' };
      if (!text) return { ok: false, code: 'no_text' };
      const seats = [];
      for (const [sid, pr] of room.members) {
        if (!pr || typeof pr.id !== 'string' || typeof pr.n !== 'string' || !pr.n.trim() || pr.id.startsWith('~')) continue;
        const id = pr.id.slice(0, 16);
        if (seats.some((s) => s.id === id)) continue;
        seats.push({ id, sid, name: clean(pr.n, 14), an: Number.isInteger(pr.an) ? ((pr.an % cfg.animals) + cfg.animals) % cfg.animals : -1, bot: false, uid: uidOf(sid), wear: wearOf(uidOf(sid)) || null, ch: !!champOf(uidOf(sid)), tm: pr.tm === 0 || pr.tm === 1 ? pr.tm : -1 });
      }
      // 冠军之路：只有房主自己上场，对手是那一关的电脑拳手。登录了的人只能打自己打到的那一关和以前的
      const stage = road && Number.isInteger(p.road) ? road.stageOf(p.road) : null;
      if (p.road !== undefined && !stage) return { ok: false, code: 'invalid_argument' };
      if (stage) {
        const mine = seats.filter((s) => s.sid === socket.id);
        if (!mine.length) return { ok: false, code: 'too_few' };
        // 冠军之路只给登录了的人打（2026-12-17 用户定的：不登录只能玩单人）。needUser：这个站开了登录没有
        if (needUser() && !mine[0].uid) return { ok: false, code: 'sign_in' };
        const reached = roadOf(mine[0].uid);
        if (Number.isInteger(reached) && p.road > reached) return { ok: false, code: 'locked' };
        seats.length = 0;
        seats.push(mine[0], { id: '~r', sid: null, name: 'CPU', an: stage.an, bot: true, max: stage.hp, odds: stage.odds, castP: stage.cast, pace: stage.pace });
      }
      // 每日挑战、单人模式打电脑（2026-12-25）：和冠军之路一样只有房主自己上场，对手是一个电脑。
      //   p.daily        每日挑战（不登录也能打）
      //   p.solo         单人模式：{ lv 电脑哪一档, d 经文难度, s 范围, hp, sec }（要登录）
      //   p.ran          对手是哪只小动物（主菜单擂台上站着的那只，接着打；不合规矩就另挑一只）
      const duel = stage ? null : p.daily ? 'daily' : p.solo && typeof p.solo === 'object' ? 'solo' : null;
      if (duel === 'daily' && !DAILY) return { ok: false, code: 'invalid_argument' };
      let daily = null, cpuLv = null;
      if (duel) {
        const mine = seats.filter((s) => s.sid === socket.id);
        if (!mine.length) return { ok: false, code: 'too_few' };
        const meSeat = mine[0];
        const ran = Number.isInteger(p.ran) && p.ran >= 0 && p.ran < cfg.animals && p.ran !== meSeat.an ? p.ran : -1;
        seats.length = 0;
        if (duel === 'solo') {
          // 单人模式只给登录了的人打（2026-12-25 用户定的：不登录只能打每日挑战）
          if (needUser() && !meSeat.uid) return { ok: false, code: 'sign_in' };
          cpuLv = cfg.cpu && Object.prototype.hasOwnProperty.call(cfg.cpu, p.solo.lv) ? p.solo.lv : 'normal';
          const c = cfg.cpu[cpuLv];
          seats.push(meSeat, { id: '~c', sid: null, name: 'CPU', an: ran, bot: true, odds: c.odds, castP: c.cast, pace: c.pace });
        } else {
          const day = dayOf();
          let run = null, ranked = false, first = false;
          const official = true;      // 打的都是当天的五节（以前游客再打是随机的）
          if (meSeat.uid) {
            if (dailyOf(meSeat.uid)) return { ok: false, code: 'done' };
            run = dailyRuns.get(meSeat.uid) || null;
            if (run && run.day !== day) run = null;
            if (run && run.over) return { ok: false, code: 'done' };
            if (!run) run = runFrom(runOf ? runOf(meSeat.uid) : null, day);      // 服务器重启过：账号上存的那一份
            if (!run) {
              if (dailyRuns.size > 4000) for (const [k, v] of dailyRuns) if (v.day !== day) dailyRuns.delete(k);
              run = { day, done: 0, hp: null, mp: null, stats: null, cd: null, an: -1, t0: 0, tBase: 0, over: false };
            }
            dailyRuns.set(meSeat.uid, run);
            run.tBase = run.t0 || 0;
            ranked = true;
          } else {
            first = guestDay.get(meSeat.id) !== day;
            if (guestDay.size > 20000) for (const [k, v] of guestDay) if (v !== day) guestDay.delete(k);
            guestDay.set(meSeat.id, day);
          }
          const list = dailyList(day);
          if (list.length < DAILY.rounds) return { ok: false, code: 'no_text' };
          daily = { day: dayKey(day), list, ranked, official, first, uid: meSeat.uid || null, run };
          const b = DAILY.bot;
          seats.push(meSeat, { id: '~d', sid: null, name: 'CPU', an: run && run.an >= 0 && run.an !== meSeat.an ? run.an : ran, bot: true, odds: b.odds, castP: b.cast, eager: !!b.eager, pace: b.pace });
        }
      }
      const mode = stage || duel ? 'ffa' : MODES.includes(p.m) ? p.m : 'ffa';
      if (seats.length > cfg.maxPlayers) return { ok: false, code: 'too_many' };
      const bots = stage || duel ? 0 : Number.isInteger(p.bots) ? clamp(p.bots, 0, cfg.maxPlayers - seats.length) : 0;
      for (let k = 0; k < bots; k++) seats.push({ id: `~b${k + 1}`, sid: null, name: `CPU ${k + 1}`, an: -1, bot: true });
      if (seats.length < cfg.minPlayers) return { ok: false, code: 'too_few' };
      // 队伍对决：每个人在房间里选的那一队（presence 的 tm：0 或 1）；没选的和电脑补到人少的那一队。两队都要有人
      if (mode === 'teams') {
        const count = [0, 0];
        for (const s of seats) if (s.tm === 0 || s.tm === 1) count[s.tm] += 1;
        for (const s of seats) if (s.tm !== 0 && s.tm !== 1) { s.tm = count[0] <= count[1] ? 0 : 1; count[s.tm] += 1; }
        if (!count[0] || !count[1]) return { ok: false, code: 'one_team' };
      }
      // 没挑角色的人和电脑，先用还没人用的
      const free = Array.from({ length: cfg.animals }, (_, n) => n).filter((n) => !seats.some((s) => s.an === n));
      for (const s of seats) if (s.an < 0) s.an = free.length ? free.shift() : Math.floor(random() * cfg.animals);

      const old = games.get(p.room);
      if (old) stop(old, false);
      const set = duel === 'solo' ? p.solo : p;      // 单人模式的设置在 p.solo 里
      const opts = stage ? { d: stage.d, s: 'all', books: stage.books } : daily ? { d: 'normal', s: 'all' } : { d: LEVELS.includes(set.d) ? set.d : 'easy', s: scopeOk(set.s) ? set.s : 'all' };
      // 血量和每回合秒数：房主用滑块选的，只认 brawl-config.js 里列出来的那几档（冠军之路是定好的）
      const hpList = (mode === 'teams' && cfg.teamHpChoices) || cfg.hpChoices || [];      // 队伍对决的档位更多（到 600）
      const hp = stage ? road.hp : daily ? DAILY.hp : hpList.includes(set.hp) ? set.hp : (mode === 'teams' && cfg.teamHp) || cfg.hp;
      const seconds = stage ? road.seconds : daily ? DAILY.seconds : (cfg.secondsChoices || []).includes(set.sec) ? set.sec : cfg.seconds;
      // 队伍对决：房主滑块上的血量就是每队的血量（两队一样多，不再乘以人数；2026-12-17 用户定的）
      const teamN = mode === 'teams' ? [0, 1].map((k) => seats.filter((s) => s.tm === k).length) : null;
      const teamHp = teamN ? hp : 0;
      const g = {
        mode, teamHp, teams: teamN ? teamN.map((n) => ({ hp: teamHp, n })) : null, road: stage ? p.road : null,
        daily, solo: cpuLv, maxR: daily ? DAILY.rounds : 0, dailyOut: null,
        bornAt: now(), hp, seconds, ms: seconds * 1000, type: { ...cfg.type, maxMs: typeCap(seconds * 1000) },
        room: p.room, opts, pool: poolFor(opts), state: 'intro', r: 0, truth: -1, ref: null, startAt: 0, endsAt: 0,
        players: new Map(), used: new Set(), hex: { blank: new Set(), babel: new Set(), dark: new Set() }, typeMs: 0, typeMin: 0, timers: new Set(), botTimers: [], roundTimer: null, closing: false, last: null,
      };
      for (const s of seats) {
        g.players.set(s.id, { ...s, team: teamN ? s.tm : -1, hp: teamN ? teamHp : s.max || g.hp, mp: daily && Number.isFinite(DAILY.mpStart) ? DAILY.mpStart : cfg.mpStart, alive: true, out: 0, place: 0, ans: null, aim: null, round: null, fx: {}, cd: {}, stats: blankStats() });
      }
      // 每日挑战打到一半又回来的：血、蓝、冷却、成绩接着上一节结算完的来，从下一节打起
      const run = daily ? daily.run : null;
      if (run && run.done > 0) {
        const me = g.players.get(seats[0].id), bot = g.players.get('~d');
        if (run.stats) me.stats = { ...blankStats(), ...run.stats };
        if (run.hp) { me.hp = run.hp[0]; bot.hp = run.hp[1]; }
        if (run.mp) { me.mp = run.mp[0]; bot.mp = run.mp[1]; }
        if (run.cd) { me.cd = { ...run.cd[0] }; bot.cd = { ...run.cd[1] }; }
        g.r = run.done;
      }
      games.set(p.room, g);
      const introMs = daily ? DAILY.intro : cfg.anim.intro;
      send(g, { k: 'begin', cfg: pubOf(g), pl: seats.map((s) => { const q = g.players.get(s.id); return { id: s.id, name: s.name, an: s.an, bot: s.bot ? 1 : 0, ...(s.wear ? { w: s.wear } : {}), ...(s.ch ? { ch: 1 } : {}), ...(teamN ? { tm: s.tm } : {}), ...(s.max ? { mx: s.max } : {}), ...(daily ? { hp: q.hp, mp: q.mp, pt: q.stats.pts } : {}) }; }), intro: introMs, ...(daily && g.r > 0 ? { at: g.r } : {}) });
      // 每日挑战从第一节打起、页面说要先看技能介绍（p.hold）：第一节等 bw:go 来了才出，最多等 DAILY.hold
      if (daily && p.hold === true && !(run && run.done > 0) && DAILY.hold > 0) g.hold = later(g, DAILY.hold, () => { g.hold = null; nextRound(g); });
      else later(g, introMs, () => nextRound(g));
      return { ok: true };
    });

    // 技能介绍看完了：出第一节
    on('bw:go', withGame((g, me) => {
      if (!me || !g.hold) return { ok: false, code: 'closed' };
      clearTimeout(g.hold);
      g.timers.delete(g.hold);
      g.hold = null;
      later(g, DAILY.go || 0, () => nextRound(g));
      return { ok: true };
    }));

    on('bw:stop', (p, room) => {
      if (room.owner !== socket.id) return { ok: false, code: 'not_permitted' };
      const g = games.get(p.room);
      if (g) stop(g);
      return { ok: true };
    });

    // 房间里的「技能」简介要用的数：每个技能的蓝耗、冷却、几时能放，和蓝条上限（开打之前也能问）
    on('bw:rules', () => ({ ok: true, skills: cfg.skills, mp: cfg.mp }));
    on('bw:sync', withGame((g, me) => ({ ok: true, snap: snapshot(g, me) })));

    on('bw:answer', withGame((g, me, p) => {
      if (!me) return { ok: false, code: 'not_playing' };
      if (stale(g, p)) return { ok: false, code: 'closed' };
      const b = p.b;
      if (!Number.isInteger(b) || b < 0 || b >= B.books.length) return { ok: false, code: 'invalid_argument' };
      const bk = B.books[b];
      let c = Number.isInteger(p.c) && p.c >= 1 && p.c <= bk.ch.length ? p.c : null;
      if (c === null && bk.ch.length === 1) c = 1;
      const v = c !== null && Number.isInteger(p.v) && p.v >= 1 && p.v <= bk.ch[c - 1] ? p.v : null;
      if (typeof p.aim === 'string') me.aim = p.aim.slice(0, 16);
      return answer(g, me, { b, c, v }, p.late === true) ? { ok: true } : { ok: false, code: 'closed' };
    }));

    on('bw:aim', withGame((g, me, p) => {
      if (!me || g.state !== 'ask' || stale(g, p)) return { ok: false, code: 'closed' };
      me.aim = typeof p.aim === 'string' ? p.aim.slice(0, 16) : null;
      return { ok: true };
    }));

    // 寻迹：p.at 是自己选的那一节 { b, c, v }（cast 里再查一遍）
    on('bw:skill', withGame((g, me, p) => (me ? stale(g, p) ? { ok: false, code: 'closed' } : cast(g, me, String(p.kind), p.at && typeof p.at === 'object' ? { b: p.at.b, c: p.at.c, v: p.at.v } : null) : { ok: false, code: 'not_playing' })));
  }

  // 有人离开了房间（server.js 的 leaveRoom 叫的）：剩下的人要是都出过拳了，就不必再等他，和“所有在场的人都出拳了
  // 就提前结算”是同一条规矩。自己按了退出的（gone 不是真）马上不等；断线的先等 BACK_MS。场上一个连着的人都没有的
  // 时候不提前（他们也许马上就连回来）
  const away = (name, sid, gone) => {
    const g = games.get(name);
    const p = g && [...g.players.values()].find((x) => x.sid === sid);
    if (!p) return;
    p.lost = gone ? now() : 0;
    if (g.state !== 'ask' || (g.daily && g.daily.run)) return;
    const r = g.r;
    const look = () => { if (g.state === 'ask' && g.r === r && [...g.players.values()].some((x) => !x.bot && here(g, x))) checkAllIn(g); };
    if (gone) later(g, BACK_MS + 50, look); else look();
  };

  // 后台重置了一个账号今天的每日挑战：这边记着的「打完了 / 打到哪了」也忘掉
  const dailyForget = (uid) => { if (typeof uid === 'string') dailyRuns.delete(uid); };
  return { attach, away, games, dayKey, dailyForget, _test: { dailyList, dailyRuns, guestDay, dayOf, nextRound, finish, spanOf, booksOf, runsOf, scopeOk, judge, settle, tellFinal, accOf, cast, cdLeft, dialOf, oneSet, botAnswer, botSkill, planBot, poolFor, pickVerse, twins: TWINS, answer, typeMsOf, typeMinOf, bible: B } };
}

module.exports = { createBrawl };
