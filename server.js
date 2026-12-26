// Clack · 网站服务器（主界面 + Outlier + BibleGuessr + Atlas + Stakes）
// 1. 把主界面和游戏页面发给浏览器
// 2. 管理多人房间（替代 claude.ai 的实时房间）
// 3. 用你的 Anthropic API 密钥调用 Claude 判分（密钥只在服务器上，玩家看不到）
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { Server } = require('socket.io');
const prompts = require('./prompts');
const { createJudgedDb } = require('./judged-db.js');
const { createStakes } = require('./stakes.js');
const { createBrawl } = require('./brawl.js');
const { createMailbox } = require('./mailbox.js');
const { createAccounts } = require('./accounts.js');
const { createAbout } = require('./about.js');

// ---------- 设置（都可以在 Render 的环境变量里改）----------
const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const API_URL = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/$/, '') + '/v1/messages';
const MOCK = process.env.MOCK_CLAUDE === '1';                          // 只用来本地测试：不调用 Claude，随机给分
const JUDGE_PER_MINUTE = Number(process.env.JUDGE_PER_MINUTE) || 40;   // 每个 IP 每分钟最多判几次
const JUDGE_PER_DAY = Number(process.env.JUDGE_PER_DAY) || 3000;       // 整个网站每天最多判几次（UTC 零点重置）
const MAX_ROOMS = Number(process.env.MAX_ROOMS) || 200;
const MAX_PEERS = 30;                                                  // 每个房间最多几个人（游戏里最多 24 个玩家）
const MAX_MSG_BYTES = 4096;
const MODELS = {
  // 快速：Haiku 5.5，低 effort、不先思考，一两秒出结果，最省钱
  quick: { model: process.env.MODEL_QUICK || 'claude-haiku-5-5', effort: 'low', thinking: { type: 'disabled' }, maxTokens: 2000 },
  // 仔细：Haiku 5.5 默认的 medium effort，会先想一想，更准但慢一些
  default: { model: process.env.MODEL_CAREFUL || 'claude-haiku-5-5', effort: 'medium', thinking: null, maxTokens: 6000 },
};

const QUESTIONS = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8')).questions;
const QUESTION_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]));

// BibleGuessr 的经文：整本圣经 31,102 节，英文（Berean Standard Bible，2026-12-14 以前是 King James）和中文（和合本）各一份。
// 文件有 7MB，所以留在服务器上，游戏要哪几节就只发哪几节（见下面的 /bible/verses）。
let BIBLE_TEXT = null;
try {
  BIBLE_TEXT = JSON.parse(fs.readFileSync(path.join(__dirname, 'bible-text.json'), 'utf8'));
  if (!Array.isArray(BIBLE_TEXT.en) || !Array.isArray(BIBLE_TEXT.zh) || BIBLE_TEXT.en.length !== BIBLE_TEXT.zh.length) BIBLE_TEXT = null;
} catch { /* 文件不在：BibleGuessr 会提示经文没有加载出来，其他游戏不受影响 */ }
if (!BIBLE_TEXT) console.warn('没有找到 bible-text.json，BibleGuessr 出不了题。');

// BibleGuessr 揭晓答案时显示的那段解释：每一节一段，中英文各一份，全部提前写好放在 bible-notes.json 里
// （怎么写出来的、怎么重新生成，见电脑上的 bible-tools/notes/）。网站只管照着发，不再现场问 Claude。
// 文件有十几 MB，所以也留在服务器上，页面要哪一节就发哪一节（见下面的 /bible/context）。
// 哪一节没有解释（文件不在，或者那一节还没写），页面会改用 context.json 里每章一句的简介。
let BIBLE_NOTES = null;
try {
  const saved = JSON.parse(fs.readFileSync(path.join(__dirname, 'bible-notes.json'), 'utf8'));
  if (saved && Array.isArray(saved.notes)) {
    const ok = (n) => Array.isArray(n) && typeof n[0] === 'string' && typeof n[1] === 'string' && n[0] && n[1];
    BIBLE_NOTES = { notes: saved.notes, count: saved.notes.filter(ok).length, get: (i) => (ok(saved.notes[i]) ? saved.notes[i] : null) };
    console.log(`读到 ${BIBLE_NOTES.count} 节经文的解释`);
  }
} catch { /* 没有这个文件：解释功能关掉，其他不受影响 */ }
if (!BIBLE_NOTES) console.warn('没有找到 bible-notes.json，BibleGuessr 揭晓时只显示每章一句的简介。');
const MAX_VERSES_PER_REQUEST = 40;

// ---------- 网页 ----------
// 网址和文件的对应关系：
//   /                BibleGuessr（2026-12-11 起；原来是选游戏的主界面 public/index.html）
//   /outlier/        Outlier 游戏             public/outlier/index.html（题库在启动时填进去）
//   /atlas/          Atlas 游戏               public/atlas/index.html（经文取自 /bible/verses，不需要 Claude）
//   /stakes/         Stakes 游戏              public/stakes/index.html（题库和答案留在服务器上，见 stakes.js）
//   /bible/          BibleGuessr 游戏        public/bible/index.html（不需要 Claude 判分；揭晓时的经文解释由 Claude 写）
//   /bible/verses    几节经文的中英文         ?i=12,3456  数字是这一节在整本圣经里排第几（从 0 开始）
//   /css /js /outlier /bible 下的其他文件     public/ 里的同名文件
//   /vendor/...      从 node_modules 里拿的库（二维码）
const PUBLIC = path.join(__dirname, 'public');
// ---------- 2026-12-11：只开放 BibleGuessr ----------
// Outlier、Atlas、Stakes 先下架：文件和代码都留着，只是服务器不再把它们给出去，它们的房间也进不去，
// 判分（要花 Claude 的钱）也不再受理。首页 / 直接就是 BibleGuessr（/bible/ 也还能用，旧的房间链接不会坏）。
// 要重新开放某个游戏：把它的名字从 OFFLINE 里删掉。
const OFFLINE = new Set(['outlier', 'atlas', 'stakes']);
const ROOM_GAME = { ice: 'outlier', at: 'atlas', st: 'stakes', bg: 'bible' };
const roomOpen = (name) => name === '' || !OFFLINE.has(ROOM_GAME[String(name).split('-')[0]]);
const pageOffline = (pathname) => [...OFFLINE].some((g) => pathname === `/${g}` || pathname.startsWith(`/${g}/`));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',      // robots.txt 和 sitemap.xml（给搜索引擎看的）
};
const files = new Map();   // 读过的文件留在内存里，顺便压缩好
function load(file, transform) {
  const stat = fs.statSync(file);
  const hit = files.get(file);
  if (hit && hit.mtime === stat.mtimeMs) return hit;
  let body = fs.readFileSync(file);
  if (transform) body = Buffer.from(transform(body.toString('utf8')));
  const type = TYPES[path.extname(file)] || 'application/octet-stream';
  const text = /^text\/|javascript|json|svg|xml/.test(type);
  const entry = { mtime: stat.mtimeMs, body, type, gz: text ? zlib.gzipSync(body, { level: 9 }) : null };
  files.set(file, entry);
  return entry;
}
// 把题库填进游戏页面（"<" 换掉，免得题目里的文字把网页结构弄乱）
const withQuestions = (html) => html.replace('__QUESTIONS__', () => JSON.stringify({ questions: QUESTIONS }).replace(/</g, '\\u003c'));
// 测试模式下，在游戏页面上挂一条提示（正式运行时这一行什么都不显示）
const TEST_NOTE = '<p class="test-note" role="status">测试模式：判分是模拟的，点评和“其他答案”都不是真的。</p>';
const fillPage = (html) => withQuestions(html).replace('<!--TEST_NOTE-->', MOCK ? TEST_NOTE : '');
const STAKES_TEST_NOTE = '<p class="test-note" role="status">测试模式：没有调用 Claude。和标准答案一样、或者以 = 开头的答案算对。</p>';
const fillStakes = (html) => html.replace('<!--TEST_NOTE-->', MOCK ? STAKES_TEST_NOTE : '');
// 「支持我们」通向哪里：DONATE_URL 环境变量（必须是 https 的网址）。没填，「支持我们」就不出现
const DONATE_URL = (() => { try { const u = new URL(process.env.DONATE_URL || ''); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; } })();

// 「关于」页面（about.js）：/about 是英文，/about/zh 是中文。启动时用常见问题（public/bible/faq.js）写好、压缩好，
// 之后原样发出去。给搜进来的人和搜索引擎看的普通页面，主菜单底部有链接通向它。
const ABOUT = (() => {
  try {
    return new Map(Object.entries(createAbout(PUBLIC)).map(([p, html]) => { const body = Buffer.from(html); return [p, { body, gz: zlib.gzipSync(body, { level: 9 }) }]; }));
  } catch (e) { console.error(`关于页面没写出来：${e.message}`); return new Map(); }
})();

function resolveFile(pathname) {
  let p;
  try { p = decodeURIComponent(pathname); } catch { return null; }
  if (p.includes('\0') || p.includes('\\')) return null;
  if (p === '/') return { file: path.join(PUBLIC, 'bible', 'index.html'), cache: 'no-cache' };      // 首页就是 BibleGuessr（原来选游戏的那一页是 public/index.html，还在，只是不用了）
  if (p === '/outlier/' || p === '/outlier/index.html') return { file: path.join(PUBLIC, 'outlier', 'index.html'), cache: 'no-cache', transform: fillPage };
  if (p === '/bible/' || p === '/bible/index.html') return { file: path.join(PUBLIC, 'bible', 'index.html'), cache: 'no-cache' };
  if (p === '/atlas/' || p === '/atlas/index.html') return { file: path.join(PUBLIC, 'atlas', 'index.html'), cache: 'no-cache' };
  if (p === '/stakes/' || p === '/stakes/index.html') return { file: path.join(PUBLIC, 'stakes', 'index.html'), cache: 'no-cache', transform: fillStakes };
  if (p === '/privacy' || p === '/privacy/') return { file: path.join(PUBLIC, 'legal', 'privacy.html'), cache: 'no-cache' };
  if (p === '/terms' || p === '/terms/') return { file: path.join(PUBLIC, 'legal', 'terms.html'), cache: 'no-cache' };
  if (p === '/admin' || p === '/admin/') return { file: path.join(PUBLIC, 'admin', 'index.html'), cache: 'no-store' };      // 站长后台（钥匙在接口那边把关）
  if (p === '/vendor/qrcode.js') return { file: require.resolve('qrcode-generator/qrcode.js'), cache: 'public, max-age=86400' };
  const file = path.normalize(path.join(PUBLIC, p));
  if (!file.startsWith(PUBLIC + path.sep) || !TYPES[path.extname(file)]) return null;
  // pictures change rarely, and are asked for with a version in their address (machine.png?v=1): the browser may keep them for a day
  return { file, cache: /\.(png|jpg|webp)$/.test(file) ? 'public, max-age=86400' : 'no-cache' };
}

const ROAD_JSON = (() => { const R = require('./road-config.js'); return JSON.stringify({ hp: R.hp, seconds: R.seconds, coins: R.coins, stages: Array.from({ length: R.stages }, (_, k) => { const s = R.stageOf(k); return { an: s.an, books: s.books, d: s.d, hp: s.hp, odds: s.odds, cast: s.cast, pace: s.pace }; }) }); })();
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const send = (status, type, body, extra = {}) => {
    res.writeHead(status, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', ...extra });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  if (req.method === 'POST' && url.pathname === '/bible/mail') return takeMail(req, send);
  // 挑战链接（challenge.js）：生成、读、交成绩
  if (url.pathname === '/bible/challenge' || url.pathname === '/bible/challenge/result') { if (challenges && challenges.handle(req, url, send, clientIp(req))) return undefined; return send(405, 'text/plain; charset=utf-8', 'Method Not Allowed'); }
  // 登录、会话、账号（accounts.js）：/auth/ 下面的都归它
  if (url.pathname.startsWith('/auth/')) return accounts.handle(req, res, url);
  // 站长后台的接口（accounts.js 的「站长后台」；页面本身是 public/admin/）
  if (url.pathname.startsWith('/admin/api/')) return accounts.handleAdmin(req, res, url);
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'text/plain; charset=utf-8', 'Method Not Allowed');
  // 主菜单要知道的几件事：捐款罐通向哪里，配好了哪几种登录方式（一种都没配，页面上就没有「登录」）
  // 冠军之路的关卡表（road-config.js）：页面照着它画那 16 位拳手
  if (url.pathname === '/bible/road') return send(200, 'application/json; charset=utf-8', ROAD_JSON, { 'Cache-Control': 'no-cache' });
  if (url.pathname === '/bible/links') return send(200, 'application/json; charset=utf-8', JSON.stringify({ give: DONATE_URL || null, signin: accounts.methods() }), { 'Cache-Control': 'no-cache' });
  if (url.pathname === '/healthz') {
    // 第一行永远是 ok；后面是数据库的情况，方便打开网址看一眼（不含任何密钥）
    const st = judged.stats();
    return send(200, 'text/plain; charset=utf-8', `ok\njudged answers: ${st.records} on record (${st.backend}); since this start: ${st.hits} reused, ${st.asked} sent to Claude${st.backend.includes('upstash') ? `; upstash: ${st.fromRemote} read back, ${st.waiting} waiting to be written, ${st.remoteErrors} errors${st.lastError ? ` (last: ${st.lastError})` : ''}` : ''}\nverse notes: ${typeof BIBLE_NOTES !== 'undefined' && BIBLE_NOTES ? BIBLE_NOTES.count : 0} written in advance\nstakes: ${stakes.count()} questions in ${stakes.cats()} categories; ${stakesJudged.stats().records} judged answers on record; ${stakes.games()} games dealt and still open\nbrawl: ${brawl ? `ready; ${brawl.games.size} games open` : 'off'}`);
  }
  if (url.pathname === '/outlier' || url.pathname === '/bible' || url.pathname === '/atlas' || url.pathname === '/stakes') { res.writeHead(308, { Location: url.pathname + '/' }); return res.end(); }
  // 下架的游戏：页面和它下面的文件都不给，送回首页（302：以后重新开放时浏览器不会记着这次跳转）
  if (pageOffline(url.pathname)) { res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }); return res.end(); }
  {
    const about = ABOUT.get(url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname);
    if (about) {
      const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
      return send(200, 'text/html; charset=utf-8', gz ? about.gz : about.body, { 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
    }
  }
  // 大乱斗的房间表（见 brawlRooms）：不让浏览器留着，每次都是新的
  if (url.pathname === '/bible/rooms') return send(200, 'application/json; charset=utf-8', roomsJSON(), { 'Cache-Control': 'no-store' });
  if (url.pathname === '/bible/verses') {
    if (!BIBLE_TEXT) return send(503, 'application/json; charset=utf-8', '{"error":"no_text"}');
    const wanted = (url.searchParams.get('i') || '').split(',').slice(0, MAX_VERSES_PER_REQUEST + 1);
    const ids = wanted.map((s) => (/^\d{1,5}$/.test(s) ? Number(s) : -1));
    if (!ids.length || ids.length > MAX_VERSES_PER_REQUEST || ids.some((i) => i < 0 || i >= BIBLE_TEXT.en.length)) return send(400, 'application/json; charset=utf-8', '{"error":"bad_request"}');
    // 经文不会变，浏览器可以放心留一天
    return send(200, 'application/json; charset=utf-8', JSON.stringify({ v: ids.map((i) => [i, BIBLE_TEXT.en[i], BIBLE_TEXT.zh[i]]) }), { 'Cache-Control': 'public, max-age=86400' });
  }
  if (url.pathname === '/bible/context') {
    const raw = url.searchParams.get('i') || '';
    const i = /^\d{1,5}$/.test(raw) ? Number(raw) : -1;
    if (!BIBLE_TEXT || i < 0 || i >= BIBLE_TEXT.en.length) return send(400, 'application/json; charset=utf-8', '{"error":"bad_request"}');
    const note = BIBLE_NOTES ? BIBLE_NOTES.get(i) : null;
    if (!note) return send(404, 'application/json; charset=utf-8', '{"error":"no_note"}', { 'Cache-Control': 'no-store' });
    return send(200, 'application/json; charset=utf-8', JSON.stringify({ en: note[0], zh: note[1] }), { 'Cache-Control': 'public, max-age=86400' });
  }
  const target = resolveFile(url.pathname);
  if (!target) return send(404, 'text/plain; charset=utf-8', 'Not Found');
  let entry;
  try { entry = load(target.file, target.transform); } catch { return send(404, 'text/plain; charset=utf-8', 'Not Found'); }
  const gz = entry.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  return send(200, entry.type, gz ? entry.gz : entry.body, { 'Cache-Control': target.cache, ...(gz ? { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' } : {}) });
});

// ---------- 主菜单上的邮箱（mailbox.js）----------
// 只收本网站页面发来的（看 Origin），正文最多 8 KB 的 JSON
const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
function takeMail(req, send) {
  const json = (status, body) => send(status, 'application/json; charset=utf-8', JSON.stringify(body), { 'Cache-Control': 'no-store' });
  const origin = req.headers.origin;
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    if (!origin || (new URL(origin).host !== host && origin !== process.env.ALLOWED_ORIGIN)) return json(403, { error: 'origin' });
  } catch { return json(403, { error: 'origin' }); }
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return json(415, { error: 'type' });
  let size = 0, done = false;
  const parts = [];
  req.on('data', (c) => {
    if (done) return;
    size += c.length;
    if (size > 8192) { done = true; json(413, { error: 'big' }); req.destroy(); return; }
    parts.push(c);
  });
  req.on('end', async () => {
    if (done) return;
    done = true;
    let raw = null;
    try { raw = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return json(400, { error: 'bad' }); }
    const r = await mailbox.take(raw, clientIp(req));
    json(r.status, r.body);
  });
  req.on('error', () => { done = true; });
}

// ---------- 实时房间 ----------
const io = new Server(server, {
  maxHttpBufferSize: 32 * 1024,
  pingInterval: 20000,
  pingTimeout: 25000,
  // 只接受从本网站页面发起的连接
  allowRequest: (req, cb) => {
    const origin = req.headers.origin;
    if (!origin) return cb(null, true);
    try {
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      cb(null, new URL(origin).host === host || origin === process.env.ALLOWED_ORIGIN);
    } catch { cb(null, false); }
  },
});

// name -> { owner, ownerKey, members: Map(socketId -> presence) }
const rooms = new Map();
// 房间里的聊天：一句最多几个字，最多连说几句，之后隔多久才能再说一句
const CHAT_MAX = 60;
const CHAT_BURST = 4;
const CHAT_EVERY_MS = 1500;
// 把一句聊天整理成能转发的样子：只要字符串；换行、制表符和各种控制字符、零宽和改变书写方向的字符都换成空格
// （不然能把别人的界面排乱），连着的空白并成一个，掐头去尾，超过 CHAT_MAX 个字的截掉。不是字符串或者整理完是空的，回 ''。
function tidyChat(raw) {
  if (typeof raw !== 'string' || raw.length > 600) return '';
  const clean = raw.replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(clean).slice(0, CHAT_MAX).join('').trim();
}
const ROOM_RE = /^(ice|bg|at|st)-\d{4}$/;   // ice-1234 是 Outlier 的房间，bg-1234 是 BibleGuessr 的，at-1234 是 Atlas 的，st-1234 是 Stakes 的
const GAME_PREFIX = { outlier: 'ice', bible: 'bg', atlas: 'at', stakes: 'st' };   // 换游戏时用：游戏名 -> 房间名的前缀
const bytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));
const peerList = (room) => [...room.members].map(([peer, presence]) => ({ peer, presence }));

function leaveRoom(socket, name) {
  const room = rooms.get(name);
  socket.leave(`r:${name}`);
  socket.data.rooms.delete(name);
  if (!room || !room.members.delete(socket.id)) return;
  if (room.owner === socket.id) room.owner = null;
  if (room.members.size === 0 && !room.held) rooms.delete(name);
  else io.to(`r:${name}`).emit('peer', { room: name, peer: socket.id, kind: 'leave' });
}

// BibleGuessr 的「圣经大乱斗」：出题、计时、判命中、算伤害都在服务器上（brawl.js），数值在 brawl-config.js
let brawl = null;
try {
  if (BIBLE_TEXT) brawl = createBrawl({ io, rooms, text: BIBLE_TEXT, dataFile: path.join(PUBLIC, 'bible', 'data.json'), levelsFile: path.join(PUBLIC, 'bible', 'levels.json'), cfg: require('./brawl-config.js'),
    // 一局打完，登录了的人的成绩记到账号上（个人主页的数据）
    // （单人模式打电脑的一场记在单人那一栏：e.cpu 是电脑的哪一档）
    onFinal: (uid, e) => { accounts.record(uid, Number.isInteger(e.road) ? 'road' : e.cpu ? 'solo' : 'brawl', e); },
    // 每日挑战：今天打完了没有；打完一场来记（登录了的上排行榜，游客的留一张条子等他登录）
    dailyOf: (uid) => accounts.dailyNow(uid), onDaily: (uid, e) => accounts.dailyDone(uid, e), runOf: (uid) => accounts.runNow(uid), runKeep: (uid, run) => accounts.runKeep(uid, run), wearOf: (uid) => accounts.wearNow(uid), champOf: (uid) => accounts.champNow(uid),
    road: require('./road-config.js'), roadOf: (uid) => accounts.roadNow(uid),
    // 开了任何一种登录方式，冠军之路就只给登录了的人打
    needUser: () => { const m = accounts.methods(); return !!(m.google || m.discord || m.email); } });
} catch (e) { console.warn('圣经大乱斗没有启动：', e && e.message ? e.message : e); }

// ---------- 大乱斗的房间表（2026-12-14）----------
// 点「大乱斗」先看到的那块板：现在开着的房间，谁开的、里面是哪几只小动物、在等人还是已经开打。页面隔几秒来问一次
// （GET /bible/rooms）。只列 BibleGuessr 的房间（bg-1234），而且房主得在、报过名字；刚开还没人报名字的、房主走了的不列。
// 名字是玩家自己起的：这里再整理一遍（去掉控制字符和零宽字符，最多 14 个字），页面当纯文字显示。
// 一秒之内再问，给的是同一份，所以多少人开着这块板，服务器每秒也只数一遍。
const LIST_MAX = 60;        // 最多列几间（等人的在前）
const SEATS = 8;            // 一局最多八个，和 brawl-config.js 的 maxPlayers 一样
const ANIMALS = 16;         // 小动物有几只，和 brawl-config.js 的 animals 一样
const listName = (s) => Array.from(String(s ?? '').replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 14).join('').trim();
const listAnimal = (an) => (Number.isInteger(an) ? ((an % ANIMALS) + ANIMALS) % ANIMALS : 0);
function brawlRooms() {
  const out = [];
  for (const [name, room] of rooms) {
    if (!name.startsWith('bg-')) continue;
    // 房主说了「不公开」的房间不上板（只有房主自己的话算数；只能靠链接或扫码进）
    const ownerSays = room.members.get(room.owner);
    if (room.solo || (ownerSays && ownerSays.pv)) continue;
    const seen = new Set();
    const here = [];
    let host = '';
    for (const [sid, pr] of room.members) {
      if (!pr || typeof pr.id !== 'string' || typeof pr.n !== 'string' || pr.id.startsWith('~')) continue;
      const id = pr.id.slice(0, 16);
      const n = listName(pr.n);
      if (!n || seen.has(id)) continue;
      seen.add(id);
      here.push(listAnimal(pr.an));
      if (sid === room.owner) host = n;
    }
    if (!host) continue;
    const g = brawl ? brawl.games.get(name) : null;
    const playing = !!g && g.state !== 'over';
    // 在等人：屋里的人。已经开打：场上的人（电脑也算），和打到第几回合
    const who = playing ? [...g.players.values()].map((p) => listAnimal(p.an)) : here;
    // m：玩法（开打了按这一局的；还在等人按房主在房间里选的）
    const gm = playing ? g.mode : ownerSays && ['teams', 'royale'].includes(ownerSays.gm) ? ownerSays.gm : 'ffa';
    // t：房主给房间起的名字（2026-12-24 用户要的；没起就不发，页面写房主的名字）。也是玩家自己写的字，一样整理、最多 14 个字
    const title = ownerSays ? listName(ownerSays.rn) : '';
    out.push({ c: name.slice(3), h: host, ...(title ? { t: title } : {}), f: who.slice(0, SEATS), n: who.length, s: playing ? 'play' : here.length >= SEATS ? 'full' : 'open', r: playing ? g.r : 0, m: gm });
  }
  // 等人的在前（人多的更靠前），坐满的其次，已经开打的在后（回合数小的在前）；同样的按房间号，免得每次问顺序都变
  const rank = { open: 0, full: 1, play: 2 };
  out.sort((a, b) => rank[a.s] - rank[b.s] || (a.s === 'play' ? a.r - b.r : b.n - a.n) || (a.c < b.c ? -1 : 1));
  return { max: SEATS, total: out.length, rooms: out.slice(0, LIST_MAX) };
}
let listed = { at: 0, body: '' };
function roomsJSON() {
  const t = Date.now();
  if (t - listed.at >= 1000) listed = { at: t, body: JSON.stringify(brawlRooms()) };
  return listed.body;
}

// ---------- 谁在线、邀请好友进房间（2026-12-16）----------
// 登录了的页面一打开就连着（public/bible/net.js: goLive），所以服务器知道哪些账号现在在线：账号号 -> 这个账号的各条连接。
// 只在内存里，不存库；只有互为好友的人能问到对方在不在线（'pals'），也只有好友能发邀请（'invite'）。
const online = new Map();
function seen(socket, uid) {
  const was = socket.data.uid;
  if (was && online.has(was)) { online.get(was).delete(socket); if (!online.get(was).size) online.delete(was); }
  if (uid) { if (!online.has(uid)) online.set(uid, new Set()); online.get(uid).add(socket); }
}
const INVITE_REST_MS = 8000;      // 同一个好友，隔这么久才能再邀请一次

io.on('connection', (socket) => {
  socket.data.rooms = new Set();
  // 这条连接是哪个账号：连上来时带着登录 cookie 的直接认；之后才登录（或退出）的，页面递一张条子来（'who'，见 accounts.js 的 ticket）
  socket.data.uid = null;
  let told = false;
  // 认出账号（或换了账号、退出、改了名字）以后：把这条连接在各个房间里的"穿着"和名字改成服务器查到的那一份，告诉房间里的其他人
  const dress = () => {
    const wear = accounts.wearNow(socket.data.uid);
    const named = accounts.nameNow(socket.data.uid);
    for (const name of socket.data.rooms) {
      const room = rooms.get(name);
      const presence = room && room.members.get(socket.id);
      if (!presence) continue;
      const had = JSON.stringify([presence.w || null, presence.n, presence.ch || 0]);
      delete presence.w;
      delete presence.ch;
      if (wear && Object.keys(wear).length) presence.w = wear;
      if (accounts.champNow(socket.data.uid)) presence.ch = 1;
      if (named && typeof presence.n === 'string') presence.n = named;
      if (JSON.stringify([presence.w || null, presence.n, presence.ch || 0]) !== had) socket.to(`r:${name}`).emit('peer', { room: name, peer: socket.id, presence, kind: 'update' });
    }
  };
  socket.data.dress = dress;
  const know = (uid) => { seen(socket, uid); socket.data.uid = uid; (uid ? accounts.warm(uid) : Promise.resolve()).then(dress, () => {}); };
  accounts.userOf({ headers: socket.handshake.headers }).then((a) => { if (a && !told) know(a.id); }).catch(() => {});
  socket.on('who', (p) => { told = true; know(p && typeof p.t === 'string' ? accounts.redeem(p.t) : null); });
  socket.data.ip = String(socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || '').split(',')[0].trim();
  // 每个连接每秒最多 30 条消息，防止刷屏
  let tokens = 30;
  // 聊天另有一道更紧的闸：最多连说 CHAT_BURST 句，之后每 CHAT_EVERY_MS 才能再说一句（见下面的 'chat'）。
  // 按时间连续回补（不用定时器）：页面上 chat.js 用同一个算法、回补得稍慢一点，所以页面先拦住、并让输入条晃一下，服务器这道是保底。
  let chatCredit = CHAT_BURST;
  let chatAt = Date.now();
  const refill = setInterval(() => { tokens = Math.min(30, tokens + 30); }, 1000);
  const allow = () => (tokens-- > 0);

  socket.on('join', (p, ack) => {
    if (typeof ack !== 'function') return;
    const name = p && typeof p.room === 'string' ? p.room : null;
    if (name === null || (name !== '' && !ROOM_RE.test(name)) || !roomOpen(name) || !allow()) return ack({ ok: false, code: 'invalid_argument' });
    let room = rooms.get(name);
    if (!room) {
      if (rooms.size >= MAX_ROOMS) return ack({ ok: false, code: 'busy' });
      // solo：一个人用的房间（冠军之路的一场）。只有建它的人（和他断线重连回来）进得去，也不上房间表
      room = { owner: null, ownerKey: null, members: new Map(), solo: !!(p.solo === true && name.startsWith('bg-')) };
      rooms.set(name, room);
    }
    if (room.solo && room.ownerKey && !room.members.has(socket.id) && p.ownerKey !== room.ownerKey) return ack({ ok: false, code: 'room_full' });
    if (!room.members.has(socket.id) && room.members.size >= MAX_PEERS) return ack({ ok: false, code: 'room_full' });
    let ownerKey;
    if (name !== '') {
      if (room.members.size === 0 && !room.ownerKey) {
        // 第一个进房间的人就是房主，拿到一把“房主钥匙”，断线重连时用它拿回房主身份
        room.ownerKey = crypto.randomBytes(16).toString('hex');
        room.owner = socket.id;
        ownerKey = room.ownerKey;
      } else if (p.ownerKey && p.ownerKey === room.ownerKey) {
        room.owner = socket.id;
        ownerKey = room.ownerKey;
      }
    }
    const isNew = !room.members.has(socket.id);
    room.members.set(socket.id, room.members.get(socket.id) || {});
    socket.join(`r:${name}`);
    socket.data.rooms.add(name);
    if (isNew) socket.to(`r:${name}`).emit('peer', { room: name, peer: socket.id, presence: {}, kind: 'join' });
    ack({ ok: true, me: socket.id, peers: peerList(room), ownerKey });
  });

  socket.on('leave', (p) => {
    if (p && typeof p.room === 'string' && socket.data.rooms.has(p.room)) leaveRoom(socket, p.room);
  });

  socket.on('presence', (p) => {
    if (!p || typeof p.room !== 'string' || !allow()) return;
    const room = rooms.get(p.room);
    if (!room || !room.members.has(socket.id)) return;
    const presence = p.presence && typeof p.presence === 'object' && !Array.isArray(p.presence) ? p.presence : {};
    if (bytes(presence) > MAX_MSG_BYTES) return;
    // 穿着什么不听页面说的：由服务器按这条连接登录的账号填（没登录、什么都没穿就没有这一项）
    delete presence.w;
    const wear = accounts.wearNow(socket.data.uid);
    if (wear && Object.keys(wear).length) presence.w = wear;
    // 冠军徽章也一样：服务器按账号查（打通了冠军之路才有 ch: 1）
    delete presence.ch;
    if (accounts.champNow(socket.data.uid)) presence.ch = 1;
    // 名字（2026-12-18 起不能重复）：登录了的，用账号上的名字；没登录的游客不能用哪个账号的名字（小动物的名字谁都能用），
    // 用了就换成「Guest 1234」。要去库里查，所以晚一点点才转告；这中间又报了新的，旧的就不转了。
    const seq = (socket.data.pseq = (socket.data.pseq || 0) + 1);
    const pass = () => {
      if (seq !== socket.data.pseq || !room.members.has(socket.id)) return;
      room.members.set(socket.id, presence);
      socket.to(`r:${p.room}`).emit('peer', { room: p.room, peer: socket.id, presence, kind: 'update' });
    };
    const own = accounts.nameNow(socket.data.uid);
    if (typeof presence.n !== 'string' || !presence.n.trim()) return pass();
    if (own) { presence.n = own; return pass(); }
    accounts.heldBy(presence.n).then((holder) => {
      const mine = accounts.nameNow(socket.data.uid);      // the account may have been recognised in the meantime
      if (mine) presence.n = mine;
      else if (holder && holder !== socket.data.uid) presence.n = `Guest ${1000 + crypto.randomInt(9000)}`;
      pass();
    }, pass);
  });

  socket.on('emit', (p, ack) => {
    const done = typeof ack === 'function' ? ack : () => {};
    if (!p || typeof p.room !== 'string' || typeof p.topic !== 'string' || p.topic.length > 40 || !allow()) return done({ ok: false, code: 'invalid_argument' });
    const room = rooms.get(p.room);
    // 只有房主能广播（和 claude.ai 版一样：房主说了算）
    if (!room || p.room === '' || room.owner !== socket.id) return done({ ok: false, code: 'not_permitted' });
    if (bytes(p.data) > MAX_MSG_BYTES) return done({ ok: false, code: 'invalid_argument' });
    io.to(`r:${p.room}`).emit('ev', { room: p.room, topic: p.topic, data: p.data, peer: socket.id });
    done({ ok: true });
  });

  // 房间里等开打的时候，每个人可以用鼠标带着自己的小动物在擂台上对打（BibleGuessr 的房间，2026-12-13）。
  // 这只是等人时玩的，不影响比赛：谁都能发，服务器不存也不判，只把消息转给房间里的其他人。
  // 消息很小：k 是哪一种（m 走到哪、j 出拳、h 打中了谁、w 电脑对手蓄力），x 是位置（擂台宽度的百分之几），
  // f 和 d 是朝向（1 朝右，-1 朝左），h 是「回到自己的位置了」，to 是被打中的人，by 是出手的电脑对手，
  // hp 是被打中的人还剩多少对打的血（只是擂台上闹着玩的血，跟比赛的血没关系）。
  // 认不出的内容一律丢掉，不原样转发。
  socket.on('spar', (p) => {
    if (!p || typeof p.room !== 'string' || !p.room.startsWith('bg-') || !allow()) return;
    const room = rooms.get(p.room);
    if (!room || !room.members.has(socket.id)) return;
    const d = p.data;
    if (!d || typeof d !== 'object' || Array.isArray(d) || !['m', 'j', 'h', 'w'].includes(d.k)) return;
    const out = { k: d.k };
    if (Number.isFinite(d.x)) out.x = Math.round(Math.min(100, Math.max(0, d.x)) * 10) / 10;
    if (Number.isFinite(d.y)) out.y = Math.round(Math.min(100, Math.max(0, d.y)) * 10) / 10;      // 擂台上的前后位置（2026-12-16）
    if (d.f === 1 || d.f === -1) out.f = d.f;
    if (d.d === 1 || d.d === -1) out.d = d.d;
    if (d.h === 1) out.h = 1;
    if (Number.isFinite(d.hp)) out.hp = Math.round(Math.min(100, Math.max(0, d.hp)));
    if (typeof d.to === 'string' && d.to.length <= 40) out.to = d.to;
    if (typeof d.by === 'string' && /^cpu-\d$/.test(d.by)) out.by = d.by;
    socket.to(`r:${p.room}`).emit('ev', { room: p.room, topic: 'spar', data: out, peer: socket.id });
  });

  // 房间里的打字聊天（2026-12-14）：谁说的由服务器来认（连接的编号），页面再按这个连接的 presence 找到是哪位玩家。
  // 只转发整理过的纯文字：去掉换行和控制字符，最多 CHAT_MAX 个字；空的、太快的一律丢掉，不回话。
  // 服务器不存聊天记录。发的人自己也收到一份（页面等到这一份才显示，所以大家看到的顺序一样）。
  socket.on('chat', (p) => {
    if (!p || typeof p.room !== 'string' || !p.room.startsWith('bg-') || !allow()) return;
    const room = rooms.get(p.room);
    if (!room || !room.members.has(socket.id)) return;
    const text = tidyChat(p.text);
    const now = Date.now();
    // 禁言着的账号：不转发，只告诉他自己（隔一会儿才再说一次）
    const hushed = accounts.mutedNow(socket.data.uid);
    if (hushed !== null) {
      if (text && now - (socket.data.hushTold || 0) > 4000) { socket.data.hushTold = now; socket.emit('acct', { k: 'mute', u: hushed }); }
      return;
    }
    chatCredit = Math.min(CHAT_BURST, chatCredit + (now - chatAt) / CHAT_EVERY_MS);
    chatAt = now;
    if (!text || chatCredit < 1) return;
    chatCredit -= 1;
    io.to(`r:${p.room}`).emit('ev', { room: p.room, topic: 'chat', data: { t: text }, peer: socket.id });
  });

  // 一键换游戏：房主带着整个房间去另一个游戏，大家不用退出去重新组队。
  // 服务器在新游戏里留好一个房间（房号尽量不变），把新房间的“房主钥匙”交给房主，
  // 再通知这个房间里的所有人跟过去（页面收到 goto 就跳到新游戏的同一个房间）。
  // 留出来的房间 40 秒内没人进就收回。
  socket.on('move', (p, ack) => {
    if (typeof ack !== 'function') return;
    if (OFFLINE.size >= 3) return ack({ ok: false, code: 'not_permitted' });      // 别的游戏都下架了：没有地方可换
    if (!p || typeof p.room !== 'string' || !ROOM_RE.test(p.room) || !allow()) return ack({ ok: false, code: 'invalid_argument' });
    const from = rooms.get(p.room);
    if (!from || from.owner !== socket.id) return ack({ ok: false, code: 'not_permitted' });
    const prefix = Object.prototype.hasOwnProperty.call(GAME_PREFIX, p.to) ? GAME_PREFIX[p.to] : null;
    if (!prefix || p.room.startsWith(prefix + '-')) return ack({ ok: false, code: 'invalid_argument' });
    let code = p.room.slice(-4);
    for (let i = 0; rooms.has(`${prefix}-${code}`) && i < 40; i++) code = String(1000 + crypto.randomInt(9000));
    const name = `${prefix}-${code}`;
    if (rooms.has(name) || rooms.size >= MAX_ROOMS) return ack({ ok: false, code: 'busy' });
    const room = { owner: null, ownerKey: crypto.randomBytes(16).toString('hex'), members: new Map(), held: true };
    rooms.set(name, room);
    setTimeout(() => { room.held = false; if (rooms.get(name) === room && room.members.size === 0) rooms.delete(name); }, 40000).unref();
    io.to(`r:${p.room}`).emit('ev', { room: p.room, topic: 'goto', data: { game: p.to, code }, peer: socket.id });
    ack({ ok: true, game: p.to, code, ownerKey: room.ownerKey });
  });

  let busy = 0;
  socket.on('sample', async (p, ack) => {
    if (typeof ack !== 'function') return;
    if (OFFLINE.has('outlier')) return ack({ ok: false, code: 'not_permitted' });      // Outlier 下架了：不判分，不花钱
    if (busy >= 2) return ack({ ok: false, code: 'rate_limited' });
    busy++;
    try {
      ack(await judge(p, socket.data.ip));
    } catch (e) {
      console.error('判分出错：', e && e.message ? e.message : e);
      ack({ ok: false, code: 'upstream_error' });
    } finally {
      busy--;
    }
  });

  if (!OFFLINE.has('stakes')) stakes.attach(socket, allow);   // Stakes 的发题和判题（stakes.js）
  if (brawl) brawl.attach(socket, allow);   // BibleGuessr 的大乱斗（brawl.js）

  // 我的好友里现在谁在线：回好友码的列表（页面上的好友列表本来就是按好友码认人的）
  let palsAt = 0;
  socket.on('pals', async (p, ack) => {
    if (typeof ack !== 'function') return;
    const uid = socket.data.uid;
    const t = Date.now();
    if (!uid || !allow() || t - palsAt < 1500) return ack({ ok: false });
    palsAt = t;
    const list = await accounts.circle(uid);
    ack({ ok: true, on: list.filter((f) => online.has(f.id)).map((f) => f.c) });
  });
  // 邀请一位好友到我所在的房间：只能邀请好友、只能邀请到自己正在里面的大乱斗房间；对方的每个页面都收到一条 'invited'。
  // 名字、动物、穿着都是服务器从发邀请的人的账号里查出来的，不用页面说的。
  const askedAt = new Map();      // 好友码 -> 上次邀请的时间
  socket.on('invite', async (p, ack) => {
    if (typeof ack !== 'function') return;
    const uid = socket.data.uid;
    const name = p && typeof p.room === 'string' ? p.room : '';
    const to = p && typeof p.to === 'string' ? p.to.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) : '';
    if (!uid || !to || !/^bg-\d{4}$/.test(name) || !allow()) return ack({ ok: false, code: 'invalid_argument' });
    const room = rooms.get(name);
    if (!room || !room.members.has(socket.id)) return ack({ ok: false, code: 'room' });
    const t = Date.now();
    if (t - (askedAt.get(to) || 0) < INVITE_REST_MS) return ack({ ok: false, code: 'busy' });
    const pal = (await accounts.circle(uid)).find((f) => f.c === to);
    if (!pal) return ack({ ok: false, code: 'friend' });
    const lines = [...(online.get(pal.id) || [])].filter((s) => !s.data.rooms.has(name));
    if (!lines.length) return ack({ ok: false, code: online.has(pal.id) ? 'here' : 'off' });
    const me = await accounts.cardOf(uid);
    if (!me || socket.data.uid !== uid || !room.members.has(socket.id)) return ack({ ok: false, code: 'unavailable' });
    askedAt.set(to, t);
    if (askedAt.size > 200) askedAt.clear();
    for (const s of lines) s.emit('invited', { from: { c: me.c, name: me.name, an: me.an, w: me.wear }, code: name.slice(3) });
    ack({ ok: true });
  });

  socket.on('disconnect', () => {
    seen(socket, null);
    clearInterval(refill);
    for (const name of [...socket.data.rooms]) leaveRoom(socket, name);
  });
});

// ---------- 判分 ----------
const perIp = new Map();  // ip -> [时间戳...]
let day = new Date().toISOString().slice(0, 10);
let usedToday = 0;
setInterval(() => {
  const cut = Date.now() - 60000;
  for (const [ip, list] of perIp) {
    const keep = list.filter((t) => t > cut);
    if (keep.length) perIp.set(ip, keep); else perIp.delete(ip);
  }
}, 60000).unref();

// ---------- 判过的答案：所有玩家共用，重复的答案不再花钱问 Claude ----------
// 数据库在 judged-db.js：内存 + DATA_DIR 里的文件 +（填了环境变量时）Upstash。
// 版本号 v3：判分标准变了就换一个，旧记录不再沿用。v3：加严了“怎样算有效”（见 prompts.js 开头）
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const judged = createJudgedDb({
  version: 'v3',
  dataDir: DATA_DIR,
  restUrl: process.env.UPSTASH_REDIS_REST_URL || '',
  restToken: process.env.UPSTASH_REDIS_REST_TOKEN || '',
  readOnly: MOCK && process.env.MOCK_SAVE !== '1',   // 测试模式的假结果不存，免得混进正式的记录
});
const mailbox = createMailbox({ dataDir: DATA_DIR, resendKey: process.env.RESEND_API_KEY || '', from: process.env.MAIL_FROM || '', to: process.env.MAIL_TO || '' });
// 账号（accounts.js）。要填的环境变量：GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET，DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET，
// 邮箱验证码用上面发信的 RESEND_API_KEY / MAIL_FROM；SITE_URL 是网站的地址（https://bibleguessr.io）。
// AUTH_DEV=1 只给本机测试用：验证码打在日志里，不发邮件。正式环境不要填。
const accounts = createAccounts({
  dataDir: DATA_DIR,
  restUrl: process.env.UPSTASH_REDIS_REST_URL || '',
  restToken: process.env.UPSTASH_REDIS_REST_TOKEN || '',
  siteUrl: process.env.SITE_URL || '',
  allowedOrigin: process.env.ALLOWED_ORIGIN || '',
  google: { id: process.env.GOOGLE_CLIENT_ID || '', secret: process.env.GOOGLE_CLIENT_SECRET || '' },
  discord: { id: process.env.DISCORD_CLIENT_ID || '', secret: process.env.DISCORD_CLIENT_SECRET || '' },
  resendKey: process.env.RESEND_API_KEY || '',
  mailFrom: process.env.MAIL_FROM || '',
  dev: process.env.AUTH_DEV === '1',
  mustLast: true,
  adminKey: process.env.ADMIN_KEY || '',
});
// 后台要知道谁在线；封禁了一个正登着的账号：告诉他的每个页面（页面会重新载入，看到「已被封禁」），
// 这些连接从此当没登录（比赛、好友在线都不再算他）
accounts.adminWire({
  online: () => [...online.keys()],
  dailyReset: (id) => { if (brawl && typeof brawl.dailyForget === 'function') brawl.dailyForget(id); },
  // 一个账号改了名字：它开着的每条连接在房间里的名字都换掉
  named: (id) => { for (const s of online.get(id) || []) if (s.data && typeof s.data.dress === 'function') s.data.dress(); },
  tell: (kind, id) => {
    if (kind !== 'ban') return;
    for (const s of [...(online.get(id) || [])]) { s.emit('acct', { k: 'ban' }); seen(s, null); s.data.uid = null; }
  },
});
// 挑战链接（challenge.js）：和账号用同一个存储（Upstash，没接就是本机文件），30 天自己过期
const challenges = BIBLE_TEXT ? require('./challenge.js').createChallenges({ kv: accounts.kv, total: BIBLE_TEXT.en.length, animals: require('./brawl-config.js').animals, log: console.log, allowedOrigin: process.env.ALLOWED_ORIGIN || '' }) : null;
{
  const st = judged.stats();
  console.log(`判过的答案：从文件读到 ${st.records} 条（${st.file}）${st.backend.includes('upstash') ? '，已接上 Upstash' : '，没有接 Upstash：这台机器的磁盘要是会被清空，记录就留不住'}`);
}
// 以前的记录文件（judged-cache-v3.json，一整个 JSON）：搬进数据库一次
try {
  const oldFile = process.env.CACHE_FILE || path.join(__dirname, 'judged-cache-v3.json');
  const saved = JSON.parse(fs.readFileSync(oldFile, 'utf8'));
  let moved = 0;
  if (Array.isArray(saved) && !MOCK) for (const [k, rec] of saved) {
    const cut = typeof k === 'string' ? k.lastIndexOf('|') : -1;
    if (cut > 0 && !judged.get(k.slice(0, cut), k.slice(cut + 1))) { judged.put(k.slice(0, cut), k.slice(cut + 1), rec); moved += 1; }
  }
  if (moved) console.log(`把旧文件里的 ${moved} 条记录搬进了数据库`);
} catch { /* 没有旧文件 */ }
const normAns = (s) => String(s ?? '').toLowerCase().normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '');
const pickOthers = (o) => (Array.isArray(o) ? o.filter((x) => x && typeof x.text === 'string' && Number.isInteger(Number(x.tier))).slice(0, 6) : []);
// 只记格式正确的结果。g：题号|语言。带齐了另一种语言的名称和点评的记录，单人和房间都能用
function remember(g, answer, d, others) {
  if (!d || typeof d.valid !== 'boolean' || typeof d.name !== 'string' || !Number.isInteger(Number(d.tier))) return;
  const v = { valid: d.valid, tier: Number(d.tier), name: d.name.slice(0, 40), reason: String(d.reason ?? '').slice(0, 80) };
  for (const f of ['name_en', 'name_zh', 'reason_en', 'reason_zh']) if (typeof d[f] === 'string') v[f] = d[f].slice(0, 80);
  const other = g.endsWith('|en') ? 'zh' : 'en';
  const bilingual = typeof v[`name_${other}`] === 'string' && typeof v[`reason_${other}`] === 'string';
  judged.put(g, normAns(answer), { v, o: pickOthers(others), b: bilingual, t: new Date().toISOString().slice(0, 10) });
}

const cleanText = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

async function judge(p, ip) {
  // 页面只告诉我们“哪道题、哪些答案”，提示词由服务器自己拼，所以密钥只能用来给这个游戏判分
  if (!p || typeof p !== 'object') return { ok: false, code: 'invalid_json' };
  const zh = QUESTION_BY_ID.get(String(p.qid));
  const mode = p.mode === 'default' ? 'default' : 'quick';
  if (!zh) return { ok: false, code: 'refused' };
  // 英文模式：用这道题的英文版本和英文提示词
  const q = p.lang === 'en' && zh.en ? { ...zh, prompt: zh.en, examples: {}, lang: 'en' } : zh;
  const lang = q.lang === 'en' ? 'en' : 'zh';
  const g = `${zh.id}|${lang}`;
  const known = (a) => judged.get(g, normAns(a));
  await judged.load(g);      // 接了 Upstash 时：这道题第一次被答到，先把以前判过的读回来
  let prompt;
  let single = '';
  let list = [];
  let misses = [];
  if (p.kind === 'one') {
    single = cleanText(p.answer, 40);
    if (!single) return { ok: false, code: 'refused' };
    const hit = known(single);
    if (hit) { judged.countHits(1); return { ok: true, data: { ...hit.v, others: hit.o } }; }
    prompt = prompts.buildPrompt(q, single);
  } else if (p.kind === 'batch') {
    list = Array.isArray(p.answers) ? p.answers.map((a) => cleanText(a, 20)).filter(Boolean).slice(0, 24) : [];
    if (!list.length) return { ok: false, code: 'refused' };
    // 多人要用带中英双语的记录
    misses = list.filter((a) => !(known(a) || {}).b);
    if (!misses.length) {
      judged.countHits(list.length);
      let others = [];
      const results = list.map((a, n) => { const h = known(a); if (!others.length && h.o.length) others = h.o; return { i: n + 1, ...h.v }; });
      return { ok: true, data: { results, others } };
    }
    judged.countHits(list.length - misses.length);
    prompt = prompts.buildBatchPrompt(q, misses);
  } else return { ok: false, code: 'refused' };
  // 问完 Claude 以后：记下来，多人的话再和记录里已有的拼回原来的顺序
  const finish = (parsed) => {
    if (p.kind === 'one') {
      remember(g, single, parsed, parsed.others);
      return { ok: true, data: parsed };
    }
    const got = Array.isArray(parsed.results) ? parsed.results : [];
    misses.forEach((a, k) => remember(g, a, got.find((r) => r && Number(r.i) === k + 1), parsed.others));
    let others = pickOthers(parsed.others);
    const results = list.map((a, n) => {
      const k = misses.indexOf(a);
      if (k >= 0) { const d = got.find((r) => r && Number(r.i) === k + 1); return d ? { ...d, i: n + 1 } : null; }
      const h = known(a);
      if (!others.length && h && h.o.length) others = h.o;
      return h ? { i: n + 1, ...h.v } : null;
    }).filter(Boolean);
    return { ok: true, data: { results, others } };
  };

  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; usedToday = 0; }
  if (usedToday >= JUDGE_PER_DAY) return { ok: false, code: 'rate_limited' };
  const now = Date.now();
  const recent = (perIp.get(ip) || []).filter((t) => t > now - 60000);
  if (recent.length >= JUDGE_PER_MINUTE) return { ok: false, code: 'rate_limited' };
  recent.push(now);
  perIp.set(ip, recent);
  usedToday++;
  judged.countAsked(p.kind === 'batch' ? misses.length : 1);

  if (MOCK) return finish(mockJudge(p.kind === 'batch' ? { ...p, answers: misses } : p));
  if (!API_KEY) return { ok: false, code: 'sampling_disabled' };
  const cfg = MODELS[mode];
  const body = {
    model: cfg.model,
    max_tokens: cfg.maxTokens,
    system: '你是答题游戏的裁判。只输出一个 JSON 对象，不要输出任何其他文字，也不要用代码块包起来。',
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: cfg.effort },
  };
  if (cfg.thinking) body.thinking = cfg.thinking;
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(50000),
    });
  } catch (e) {
    console.error('连不上 Claude API：', e.message);
    return { ok: false, code: 'upstream_error' };
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.error(`Claude API 返回 ${res.status}：${text.slice(0, 300)}`);
    if (res.status === 429) return { ok: false, code: 'rate_limited' };
    if (res.status === 401 || res.status === 403) return { ok: false, code: 'sampling_disabled' };
    return { ok: false, code: 'upstream_error' };
  }
  const data = await res.json().catch(() => null);
  if (!data) return { ok: false, code: 'invalid_json' };
  if (data.stop_reason === 'refusal') return { ok: false, code: 'refused' };
  const text = (data.content || []).filter((b) => b && b.type === 'text').map((b) => b.text).join('').trim();
  if (!text) return { ok: false, code: 'empty_completion' };
  const parsed = parseJSON(text);
  if (!parsed) return { ok: false, code: 'invalid_json' };
  strict(parsed);
  if (Array.isArray(parsed.results)) parsed.results.forEach(strict);
  if (data.usage) console.log(`判分 ${p.kind} · ${cfg.model}/${cfg.effort} · 输入 ${data.usage.input_tokens} · 输出 ${data.usage.output_tokens} · 今天第 ${usedToday} 次 · 数据库里已有 ${judged.stats().records} 条，这次启动以来省下 ${judged.stats().hits} 次`);
  return finish(parsed);
}

// ---------- Stakes：题库留在服务器上，答案对不对由 Claude 判 ----------
// 判过的答案另存一份（文件 judged-stakes1.jsonl；接了 Upstash 时也写到那里），和 Outlier 的分开。
const stakesJudged = createJudgedDb({
  version: 'stakes1',
  dataDir: DATA_DIR,
  restUrl: process.env.UPSTASH_REDIS_REST_URL || '',
  restToken: process.env.UPSTASH_REDIS_REST_TOKEN || '',
  readOnly: MOCK && process.env.MOCK_SAVE !== '1',
  log: () => {},
});
// 问 Claude 一次（快速那一档），要它只回一个 JSON。和 Outlier 共用每分钟、每天的次数上限。
async function askClaude(prompt, ip) {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; usedToday = 0; }
  if (usedToday >= JUDGE_PER_DAY) return { ok: false, code: 'rate_limited' };
  const now = Date.now();
  const recent = (perIp.get(ip) || []).filter((t) => t > now - 60000);
  if (recent.length >= JUDGE_PER_MINUTE) return { ok: false, code: 'rate_limited' };
  if (!API_KEY) return { ok: false, code: 'sampling_disabled' };
  recent.push(now);
  perIp.set(ip, recent);
  usedToday++;
  const cfg = MODELS.quick;
  const body = {
    model: cfg.model,
    max_tokens: cfg.maxTokens,
    system: 'You are the judge of a trivia game. Output only one JSON object: no other text, no code fence.',
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: cfg.effort },
  };
  if (cfg.thinking) body.thinking = cfg.thinking;
  let res;
  try {
    res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25000),
    });
  } catch (e) {
    console.error('连不上 Claude API：', e.message);
    return { ok: false, code: 'upstream_error' };
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.error(`Claude API 返回 ${res.status}：${text.slice(0, 300)}`);
    return { ok: false, code: res.status === 429 ? 'rate_limited' : res.status === 401 || res.status === 403 ? 'sampling_disabled' : 'upstream_error' };
  }
  const data = await res.json().catch(() => null);
  if (!data || data.stop_reason === 'refusal') return { ok: false, code: 'refused' };
  const text = (data.content || []).filter((b) => b && b.type === 'text').map((b) => b.text).join('').trim();
  const parsed = text ? parseJSON(text) : null;
  if (!parsed) return { ok: false, code: 'invalid_json' };
  if (data.usage) console.log(`Stakes 判题 · ${cfg.model}/${cfg.effort} · 输入 ${data.usage.input_tokens} · 输出 ${data.usage.output_tokens} · 今天第 ${usedToday} 次`);
  return { ok: true, data: parsed };
}
const stakes = createStakes({ bankFile: path.join(__dirname, 'stakes-questions.json'), judged: stakesJudged, askClaude, mock: MOCK });

// 裁判自己写了“认不出这是什么”，却还判了有效：按无效算。无效的答案一律 0 分。
const UNKNOWN = /认不出|不认识|不知道是什么|无法识别|看不出|^\s*(unknown|unclear|not sure|no idea|unrecogni[sz]ed)\b/i;
function strict(d) {
  if (!d || typeof d !== 'object') return d;
  if (d.valid === true && typeof d.is === 'string' && UNKNOWN.test(d.is)) d.valid = false;
  if (d.valid === false) d.tier = 0;
  return d;
}

function parseJSON(text) {
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  for (const s of [t, t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)]) {
    try {
      const v = JSON.parse(s);
      if (v && typeof v === 'object' && !Array.isArray(v)) return v;
    } catch { /* 试下一个 */ }
  }
  return null;
}

// 本地测试用：答案末尾的数字就是冷门等级，带“错”字的算无效
function mockJudge(p) {
  // 假结果写得一眼能看出是假的，免得被当成 Claude 的真点评
  const en = p.lang === 'en';
  const T = {
    en: { ok: '(Test mode: not a real comment)', bad: '(Test mode: counted as invalid)', others: ['Sample answer A', 'Sample answer B', 'Sample answer C'] },
    zh: { ok: '（测试模式：这不是真的点评）', bad: '（测试模式：按“不算”处理）', others: ['示例答案甲', '示例答案乙', '示例答案丙'] },
  };
  const mine = en ? T.en : T.zh;
  const alt = en ? T.zh : T.en;
  const one = (x) => {
    const t = Number((x.match(/(\d)$/) || [])[1]) || 3;
    const valid = !x.includes('错');
    const name = x.replace(/\d$/, '');
    const d = { valid, name, tier: valid ? Math.min(6, t) : 0, reason: valid ? mine.ok : mine.bad };
    // 多人房间里另一种语言的玩家看到的版本
    d[en ? 'name_zh' : 'name_en'] = name;
    d[en ? 'reason_zh' : 'reason_en'] = valid ? alt.ok : alt.bad;
    return d;
  };
  const others = mine.others.map((text, k) => ({ text, [en ? 'text_zh' : 'text_en']: alt.others[k], tier: k < 2 ? 6 : 5 }));
  if (p.kind === 'batch') return { results: p.answers.map((x, i) => ({ i: i + 1, ...one(cleanText(x, 20)) })), others };
  return { ...one(cleanText(p.answer, 40)), others };
}

server.listen(PORT, () => {
  console.log(`网站已经启动：http://localhost:${PORT}`);
  if (MOCK) console.log('现在是测试模式：不会调用 Claude，答案随机给分。');
  else if (!API_KEY) console.log('注意：没有设置 ANTHROPIC_API_KEY，判分会失败。');
});
