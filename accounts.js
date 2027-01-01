// ---------- 账号：登录、会话、退出、删除（2026-12-16） ----------
// 三种登录：Google、Discord（都是标准的 OAuth 授权码流程）、邮箱验证码（六位数，用 Resend 发）。
// 页面用到的地址，全在 /auth/ 下面：
//   GET  /auth/me                      现在是谁：{ user } 或 { user: null }
//   GET  /auth/google   ?age=1&r=room-1234    去 Google 登录（age=1：页面上勾了「已满 13 岁并同意条款」）
//   GET  /auth/google/callback         Google 送回来的地方；完了回首页 /?signin=ok（或 fail / denied / age / off）
//   GET  /auth/discord、/auth/discord/callback    同上
//   POST /auth/email/start   { email, age: true, lang }    发验证码
//   POST /auth/email/verify  { email, code }               验证码对了就登录
// 站长后台（2026-12-18）在 /admin/api/ 下面，见文件后面「站长后台」那一节。
//   POST /auth/me            { name, an }                  改名字、换小动物
//   POST /auth/logout
//   POST /auth/delete        { sure: true }                删除账号（账号、登录方式的对应关系、这次的会话，全删）
//
// 存什么（键值库：填了 UPSTASH_REDIS_REST_URL / _TOKEN 用 Upstash，没填就存在 DATA_DIR/accounts.json，只适合本机测试）：
//   bg:a:<账号号>            账号本身：{ id, at, m: { google, discord }, ec, eh, mail, name, an, ok13 }
//   bg:l:<方式>:<对方给的号>   这个 Google / Discord 号、这个邮箱是哪个账号的
//   bg:s:<令牌的指纹>         一次登录（会话），60 天不用就过期
//   bg:c:<邮箱的指纹>         还没用掉的验证码（只存指纹），10 分钟过期，最多试 5 次
//   bg:n:<名字的指纹>         这个名字是哪个账号的（2026-12-18 起名字不能重复，见下面「名字」）
// 邮箱地址本身不存：只存它的 SHA-256 指纹（eh，用来认出「同一个邮箱」）和打了码的样子（mail，c***@gmail.com，
// 给玩家自己看是哪个邮箱）。Google / Discord 给的名字、头像都不取、不存。
// 同一个验证过的邮箱，不管从哪种方式进来，都是同一个账号。
//
// 浏览器里只放一个 cookie：bg_s（登录令牌，HttpOnly，页面上的脚本读不到），另有去登录那几分钟用的 bg_o。
// 所有 POST 只收本站页面发来的（看 Origin）。IP 只在内存里用来数次数，不存。
// 登录的地方（2026-12-22，站长要的）：Cloudflare 按 IP 推出来的城市、州、国家，存在账号的 pl 里（最近 5 个不同的地方），
// 只给后台看；IP 本身不存。见下面「登录的地方」。
// 密钥全部从环境变量来，不写在任何文件里，也不打进日志。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROAD = require('./road-config.js');
const FIGHT = require('./brawl-config.js');      // 每日挑战给几个金币、打赢哪一档电脑给几个（daily.coins、cpu.*.win）

const SESSION_DAYS = 60;
const RENEW_AFTER_MS = 7 * 86400000;      // 会话用了七天以上，再来时顺手续满
const COOKIE = 'bg_s';
const STATE_COOKIE = 'bg_o';
const CODE_TTL = 600;                      // 验证码十分钟内有效
const CODE_TRIES = 5;
const NAME_MAX = 14;
const EMAIL_RE = /^[^\s@<>"',;:()[\]\\]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/;
const ROOM_RE = /^room-\d{4}$/;

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const rand = (n) => crypto.randomBytes(n).toString('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const tidyEmail = (s) => (typeof s === 'string' && s.length <= 254 ? s.trim().toLowerCase() : '');
const mask = (email) => { const at = email.lastIndexOf('@'); return at > 0 ? `${email[0]}***${email.slice(at)}` : ''; };
// 名字：和房间表上的整理法一样（去掉控制字符、零宽字符，空白并成一个，最多 14 个字），页面一律当纯文字显示
const tidyName = (s) => Array.from(String(s ?? '').replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('').trim();

// 在一段时间里最多几次：hit(key) 回 true 就是还可以
function limiter(max, windowMs, now) {
  const seen = new Map();
  setInterval(() => { const cut = now() - windowMs; for (const [k, list] of seen) { const keep = list.filter((t) => t > cut); if (keep.length) seen.set(k, keep); else seen.delete(k); } }, 60000).unref();
  return (key) => {
    const t = now();
    const list = (seen.get(key) || []).filter((x) => x > t - windowMs);
    if (list.length >= max) { seen.set(key, list); return false; }
    list.push(t);
    seen.set(key, list);
    return true;
  };
}

// ---------- 键值库 ----------
function createKv({ dataDir, restUrl, restToken, log, now, fetchFn }) {
  if (restUrl && restToken) {
    const url = restUrl.replace(/\/$/, '');
    const redis = async (command) => {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${restToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(command),
        signal: AbortSignal.timeout(8000),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || body.error) throw new Error(`Upstash：${body && body.error ? String(body.error).slice(0, 120) : `HTTP ${res.status}`}`);
      return body.result;
    };
    return {
      backend: 'upstash',
      get: (k) => redis(['GET', k]),
      set: (k, v, ttl = 0) => redis(ttl ? ['SET', k, v, 'EX', String(ttl)] : ['SET', k, v]),
      del: (...keys) => (keys.length ? redis(['DEL', ...keys]) : Promise.resolve(0)),
      mget: (keys) => (keys.length ? redis(['MGET', ...keys]) : Promise.resolve([])),
      // 没有才写（名字登记用：两个人同时抢一个名字，只有一个写得进去）。写进去了回 true
      setnx: async (k, v) => (await redis(['SET', k, v, 'NX'])) === 'OK',
      // 一页一页列出某种键（后台列出所有玩家、第一次登记名字时用）。回 [下一页的游标（'0' 是完了）, 键]
      scan: async (match, cursor = '0', count = 500) => { const r = await redis(['SCAN', String(cursor), 'MATCH', match, 'COUNT', String(count)]); return [String(r[0]), r[1] || []]; },
    };
  }
  // 没接 Upstash：内存 + 一个文件。Render 的磁盘一重新部署就清空，所以正式用一定要接 Upstash。
  const file = path.join(dataDir, 'accounts.json');
  const map = new Map();      // 键 -> [值, 到期的毫秒数（0 是不过期）]
  try { for (const [k, v, e] of JSON.parse(fs.readFileSync(file, 'utf8'))) map.set(k, [v, e]); } catch { /* 还没有这个文件 */ }
  let timer = null;
  const save = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const t = now();
      const rows = [...map].filter(([, [, e]]) => !e || e > t).map(([k, [v, e]]) => [k, v, e]);
      fs.mkdir(dataDir, { recursive: true }, () => fs.writeFile(file, JSON.stringify(rows), (err) => { if (err) log(`账号：写不进 ${file}：${err.message}`); }));
    }, 200);
    timer.unref();
  };
  return {
    backend: 'file',
    get: async (k) => { const row = map.get(k); if (!row) return null; if (row[1] && row[1] <= now()) { map.delete(k); return null; } return row[0]; },
    set: async (k, v, ttl = 0) => { map.set(k, [String(v), ttl ? now() + ttl * 1000 : 0]); save(); },
    del: async (...keys) => { for (const k of keys) map.delete(k); save(); },
    mget: async (keys) => keys.map((k) => { const row = map.get(k); return row && !(row[1] && row[1] <= now()) ? row[0] : null; }),
    setnx: async (k, v) => { const row = map.get(k); if (row && !(row[1] && row[1] <= now())) return false; map.set(k, [String(v), 0]); save(); return true; },
    scan: async (match, cursor = '0') => { const head = match.replace(/\*$/, ''); return ['0', cursor === '0' ? [...map.keys()].filter((k) => k.startsWith(head)) : []]; },
  };
}

function createAccounts({
  dataDir, restUrl = '', restToken = '', siteUrl = '', allowedOrigin = '',
  google = {}, discord = {}, resendKey = '', mailFrom = '', codesPerDay = 90,
  dev = false, mustLast = false, log = console.log, now = Date.now, fetchFn = (...a) => fetch(...a), sendMail = null,
  adminKey = '',
} = {}) {
  const kv = createKv({ dataDir, restUrl, restToken, log, now, fetchFn });
  // Resend 的试用发信地址（…@resend.dev）只能发给站长自己：别人收不到验证码，所以用它时不开邮箱登录。
  const trialFrom = /@resend\.dev\b/i.test(mailFrom);
  // mustLast（正式环境）：没接 Upstash 就什么登录都不开。账号要是存在一块会被清空的磁盘上，下次部署就全没了。
  const lasting = kv.backend === 'upstash' || dev || !mustLast;
  const on = {
    google: lasting && !!(google.id && google.secret),
    discord: lasting && !!(discord.id && discord.secret),
    email: lasting && !!(sendMail || (resendKey && mailFrom && !trialFrom) || dev),
  };
  if (!lasting) log('账号：没有接 Upstash（UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN），登录先不开');
  else if (trialFrom && resendKey && !dev) log('账号：MAIL_FROM 还是 Resend 的试用地址，邮箱验证码登录先不开（要先在 Resend 验证自己的域名）');
  const site = (() => { try { const u = new URL(siteUrl); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; } })();
  log(`账号：${Object.keys(on).filter((k) => on[k]).join('、') || '没有配好任何登录方式（页面上不会出现「登录」）'}；存在 ${kv.backend === 'upstash' ? 'Upstash' : `${path.join(dataDir, 'accounts.json')}（没有接 Upstash：这台机器的磁盘要是会被清空，账号就留不住）`}${dev ? '；测试模式：验证码打在这份日志里，不发邮件' : ''}`);

  // 防滥用（都只在内存里数）
  const codePerEmailMin = limiter(1, 60000, now);            // 同一个邮箱一分钟一封
  const codePerEmailHour = limiter(5, 3600000, now);
  const codePerIp = limiter(5, 600000, now);
  const codePerIpDay = limiter(20, 86400000, now);
  const tryPerIp = limiter(30, 600000, now);                 // 输验证码
  const startPerIp = limiter(20, 600000, now);               // 去 Google / Discord
  const writePerIp = limiter(30, 600000, now);               // 改名字之类
  let day = '', codesToday = 0;

  // ---------- 小工具 ----------
  const clientIp = (req) => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim() || '?';
  const hostOf = (req) => String(req.headers['x-forwarded-host'] || req.headers.host || '');
  const local = (req) => /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(hostOf(req));
  // 本站的地址：填了 SITE_URL 用它；没填就按这次请求来的地址（本机是 http，其余一律 https）
  const base = (req) => site || `${local(req) ? 'http' : 'https'}://${hostOf(req)}`;
  const cookies = (req) => {
    const out = {};
    for (const part of String(req.headers.cookie || '').split(';')) {
      const k = part.indexOf('=');
      if (k > 0) out[part.slice(0, k).trim()] = part.slice(k + 1).trim();
    }
    return out;
  };
  const cookie = (req, name, value, maxAge, where = '/') => `${name}=${value}; Path=${where}; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${local(req) ? '' : '; Secure'}`;
  const HEAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'Cache-Control': 'no-store' };
  const json = (res, status, body, setCookie = null) => {
    res.writeHead(status, { ...HEAD, 'Content-Type': 'application/json; charset=utf-8', ...(setCookie ? { 'Set-Cookie': setCookie } : {}) });
    res.end(JSON.stringify(body));
  };
  const go = (res, to, setCookie = null) => { res.writeHead(302, { ...HEAD, Location: to, ...(setCookie ? { 'Set-Cookie': setCookie } : {}) }); res.end(); };
  const sameOrigin = (req) => {
    const origin = req.headers.origin;
    try { return !!origin && (new URL(origin).host === hostOf(req) || (!!allowedOrigin && origin === allowedOrigin)); } catch { return false; }
  };
  const readJson = (req) => new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) { reject(Object.assign(new Error('type'), { status: 415 })); return; }
    let size = 0, done = false;
    const parts = [];
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > 4096) { done = true; reject(Object.assign(new Error('big'), { status: 413 })); req.destroy(); return; }
      parts.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      try { const v = JSON.parse(Buffer.concat(parts).toString('utf8')); if (!v || typeof v !== 'object') throw new Error('bad'); resolve(v); } catch { reject(Object.assign(new Error('bad'), { status: 400 })); }
    });
    req.on('error', () => { if (!done) { done = true; reject(Object.assign(new Error('bad'), { status: 400 })); } });
  });

  // ---------- 账号 ----------
  // 封禁、禁言（站长后台定的，2026-12-18）：账号里 ban / mute = { u 到什么时候（毫秒；0 是一直）, w 原因, at 什么时候定的 }。
  // 封禁了：这个账号登不进来，已经登着的也当没登录（还能不登录玩单人，和谁都一样）。
  // 禁言了：房间里打的字服务器不转发。谁被禁言着，记一份在内存里（聊天那一下要马上知道，不能等数据库）：
  // 每次读到账号都顺手更新。
  const live = (x) => !!(x && typeof x === 'object' && (Number(x.u) === 0 || Number(x.u) > now()));
  const hush = new Map();      // 账号号 -> 禁言到什么时候（0 是一直）
  const noteName = (acct) => {
    const was = names.get(acct.id);
    names.set(acct.id, acct.name || '');
    if (names.size > 20000) names.clear();
    if (was !== undefined && was !== (acct.name || '')) namedHook(acct.id, acct.name || '');
  };
  const noteHush = (acct) => { if (acct && live(acct.mute)) hush.set(acct.id, Number(acct.mute.u)); else if (acct) hush.delete(acct.id); };
  const load = async (id) => {
    if (!/^[0-9a-f]{16}$/.test(String(id || ''))) return null;
    let acct = null;
    try { acct = JSON.parse(await kv.get(`bg:a:${id}`)); } catch { return null; }
    if (acct && typeof acct === 'object') { noteHush(acct); noteName(acct); }
    return acct;
  };
  const save = (acct) => { noteHush(acct); noteName(acct); return kv.set(`bg:a:${acct.id}`, JSON.stringify(acct)); };
  const banOf = (acct) => (acct && live(acct.ban) ? { u: Number(acct.ban.u), w: String(acct.ban.w || '') } : null);
  // ---------- 名字（2026-12-18 起不能重复）----------
  // 一个名字只能有一个账号用。比较时不分大小写、全角半角，也不管空格（「Ann」「ann」「A nn」算同一个）。
  // bg:n:<整理后名字的指纹> -> 账号号；改名时先抢新名字（没有才写，两个人同时抢只有一个成），成了再放掉旧的。
  // 十六只小动物的名字（中英文）和「CPU」「CPU 3」这种不给账号用：没起名字的游客默认就叫小动物的名字，房间里的电脑叫 CPU。
  // 自动起名（auto：第一次登录时把这台浏览器上的名字给账号；以前重名的账号）碰上有人用了，就在后面加四位数字；
  // 这台浏览器上没起过名字（空着或只是小动物名）的，给一个随机英文名（2026-12-22 起，见 englishName）。
  const ANIMAL_WORDS = ['柯基', '猫', '兔子', '仓鼠', '企鹅', '熊猫', '青蛙', '鸭子', '狮子', '小羊', '狐狸', '浣熊', '考拉', '小猪', '水獭', '刺猬',
    'corgi', 'cat', 'rabbit', 'hamster', 'penguin', 'panda', 'frog', 'duck', 'lion', 'lamb', 'fox', 'raccoon', 'koala', 'pig', 'otter', 'hedgehog'];
  const nameKey = (n) => tidyName(n).normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const RESERVED = new Set(ANIMAL_WORDS.map(nameKey));
  const reserved = (key) => RESERVED.has(key) || /^cpu\d{0,2}$/.test(key);
  const nameSlot = (key) => `bg:n:${sha(key)}`;
  const names = new Map();      // 账号号 -> 名字（读到、存过账号就记一下；房间里报名字时 server.js 来问，不能等数据库）
  let namedHook = () => {};     // 名字变了告诉 server.js（它把这个人在房间里的名字换掉）
  let dailyResetHook = () => {};      // 后台重置了一个账号今天的每日挑战：告诉对局那边（brawl.js 内存里记着他打完了）
  const heldCache = new Map();  // 名字 -> { id, x 到期 }：游客在房间里报名字时问「这是不是哪个账号的名字」，30 秒内不重复查
  async function holderOf(name) {
    const key = nameKey(name);
    if (!key) return null;
    const hit = heldCache.get(key);
    if (hit && hit.x > now()) return hit.id;
    const id = (await kv.get(nameSlot(key))) || null;
    if (heldCache.size > 5000) heldCache.clear();
    heldCache.set(key, { id, x: now() + 30000 });
    return id;
  }
  // 给这个账号抢名字 key：成了回 true。登记着的账号已经没了、或者早就不叫这个名字了，算空的，可以拿
  async function grab(id, key) {
    const slot = nameSlot(key);
    if (await kv.setnx(slot, id)) { heldCache.delete(key); return true; }
    const holder = await kv.get(slot);
    if (holder === id) return true;
    const other = holder ? await load(holder) : null;
    if (other && nameKey(other.name) === key) return false;
    await kv.set(slot, id);
    heldCache.delete(key);
    return true;
  }
  async function letGo(id, name) {
    const key = nameKey(name);
    if (!key) return;
    const slot = nameSlot(key);
    if ((await kv.get(slot)) === id) await kv.del(slot);
    heldCache.delete(key);
  }
  // 新玩家的随机英文名（2026-12-22，站长要的）：第一次登录时还没有自己的名字（空着，或者只是默认的小动物名）就给一个，
  // 形容词 + 自己那只小动物的英文名，比如 SwiftOtter、BraveLamb；被人用了再试别的，试多了才在后面加数字。不超过 14 个字。
  const NAME_ADJ = ['Brave', 'Swift', 'Lucky', 'Mighty', 'Bold', 'Calm', 'Quick', 'Happy', 'Jolly', 'Clever', 'Gentle', 'Noble',
    'Bright', 'Sunny', 'Merry', 'Kind', 'Steady', 'Humble', 'Cheery', 'Golden', 'Rapid', 'Keen', 'Daring', 'Faithful', 'Hopeful', 'Loyal', 'Plucky', 'Zesty'];
  const NAME_PET = ['Corgi', 'Cat', 'Rabbit', 'Hamster', 'Penguin', 'Panda', 'Frog', 'Duck', 'Lion', 'Lamb', 'Fox', 'Raccoon', 'Koala', 'Pig', 'Otter', 'Hedgehog'];
  const anyOf = (list) => list[crypto.randomInt(list.length)];
  async function englishName(acct) {
    const own = Number.isInteger(acct.an) ? NAME_PET[((acct.an % NAME_PET.length) + NAME_PET.length) % NAME_PET.length] : null;
    for (let k = 0; k < 40; k++) {
      const pet = own && k < 30 ? own : anyOf(NAME_PET);
      const tail = k < 12 ? '' : String(crypto.randomInt(k < 24 ? 10 : 100, k < 24 ? 100 : 10000));
      const name = `${anyOf(NAME_ADJ)}${pet}${tail}`;
      if (name.length > NAME_MAX) continue;
      const key = nameKey(name);
      if (!reserved(key) && await grab(acct.id, key)) return name;
    }
    return '';
  }

  // 把账号的名字改成 wanted（还没存）。回 ''（成了）或者 'taken' / 'reserved'
  // auto（第一次登录时页面替玩家报的名字）：空着或者是默认的小动物名，就给一个随机英文名（englishName）。
  async function claimName(acct, wanted, auto = false, fresh = auto) {
    const name = tidyName(wanted);
    const key = nameKey(name);
    const was = acct.name || '';
    if (auto && was && !key) return '';                 // 已经有名字的，页面空着报上来不算数
    if (fresh && auto && !was && (!key || reserved(key))) {
      const pick = await englishName(acct);
      if (!pick) return 'taken';
      acct.name = pick;
      return '';
    }
    if (!key) { await letGo(acct.id, was); acct.name = ''; return ''; }
    if (key === nameKey(was) && !reserved(key)) { await grab(acct.id, key); acct.name = name; return ''; }
    let pick = '';
    if (!reserved(key) && await grab(acct.id, key)) pick = name;
    else if (!auto) return reserved(key) ? 'reserved' : 'taken';
    else {
      const stem = Array.from(name).slice(0, NAME_MAX - 4).join('').trim();
      for (let k = 0; k < 12 && !pick; k++) {
        const digits = String(crypto.randomInt(k < 8 ? 1000 : 100000, k < 8 ? 10000 : 1000000));
        const tryName = `${stem}${digits}`.slice(-NAME_MAX);
        const tryKey = nameKey(tryName);
        if (!reserved(tryKey) && await grab(acct.id, tryKey)) pick = tryName;
      }
      if (!pick) return 'taken';
    }
    if (was && nameKey(was) !== nameKey(pick)) await letGo(acct.id, was);
    acct.name = pick;
    return '';
  }
  // 第一次开这个功能时（库里还没有 bg:n:ready）：把已有的账号按注册先后登记一遍。名字被更早的人用了、或者正好是小动物的名字的，
  // 自动加四位数字。只做一次。
  async function indexNames() {
    if (await kv.get('bg:n:ready')) return;
    const ids = [];
    let cursor = '0';
    do { const [next, keys] = await kv.scan('bg:a:*', cursor); cursor = next; for (const k of keys) ids.push(k.slice(5)); } while (cursor !== '0');
    const accts = [];
    for (let k = 0; k < ids.length; k += 200) {
      const rows = await kv.mget(ids.slice(k, k + 200).map((id) => `bg:a:${id}`));
      for (const row of rows) { const a = parse(row); if (a && a.id && a.name) accts.push(a); }
    }
    accts.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    let moved = 0;
    for (const a of accts) {
      const had = a.name;
      a.name = '';
      if (await claimName(a, had, true, false)) continue;   // 老账号整理名字：小动物名照旧加数字，不换成英文名
      if (a.name !== had) moved += 1;
      await save(a);
    }
    await kv.set('bg:n:ready', '1');
    log(`账号：名字登记好了（${accts.length} 个有名字的账号${moved ? `，${moved} 个重名的后面加了数字` : ''}）`);
  }

  // 给页面看的样子：不带对方给的号，也不带邮箱的指纹
  const view = (acct) => ({
    id: acct.id, name: acct.name || '', an: Number.isInteger(acct.an) ? acct.an : null, since: acct.at,
    methods: [...Object.keys(acct.m || {}), ...(acct.ec ? ['email'] : [])], mail: acct.mail || '',
  });

  // 这个人（方式 + 对方给的号 + 验证过的邮箱）是哪个账号；没有就新开一个。
  // 新开账号只会从 start / email/start 过来，那里已经确认过勾了「已满 13 岁并同意条款」。
  async function resolve(provider, pid, email) {
    const eh = email ? sha(email) : '';
    let id = provider === 'email' ? null : await kv.get(`bg:l:${provider}:${pid}`);
    let acct = id ? await load(id) : null;
    if (!acct && eh) { id = await kv.get(`bg:l:email:${eh}`); acct = id ? await load(id) : null; }
    const fresh = !acct;
    if (fresh) acct = { id: crypto.randomBytes(8).toString('hex'), at: new Date(now()).toISOString(), m: {}, ec: false, eh: '', mail: '', name: '', an: null, ok13: new Date(now()).toISOString() };
    let changed = fresh;
    if (provider === 'email') { if (!acct.ec) { acct.ec = true; changed = true; } } else if (acct.m[provider] !== pid) {
      if (acct.m[provider]) await kv.del(`bg:l:${provider}:${acct.m[provider]}`);
      acct.m[provider] = pid;
      changed = true;
    }
    if (eh && !acct.eh) { acct.eh = eh; acct.mail = mask(email); changed = true; }
    if (changed) {
      await save(acct);
      if (provider !== 'email') await kv.set(`bg:l:${provider}:${pid}`, acct.id);
      if (acct.eh) await kv.set(`bg:l:email:${acct.eh}`, acct.id);
    }
    if (fresh) log(`账号：新开了一个（${provider}）`);
    return acct;
  }

  // ---------- 登录的地方（2026-12-22）----------
  // Cloudflare 在每个请求上加的头：cf-ipcountry（国家，两个字母，默认就有），cf-ipcity / cf-region（城市、州，要在 Cloudflare 里
  // 打开 Rules → Managed Transforms →「Add visitor location headers」才有）。只是按 IP 推的大概位置，用 VPN 就不准。
  // 账号上 pl = [{ ci 城市, r 州, c 国家, t 最后一次在这儿的时间 }]，新的在前，最多 5 个不同的地方；同一个地方 6 小时内不重写。
  const PLACE_KEEP = 5, PLACE_EVERY = 6 * 3600 * 1000;
  const headWord = (req, name, max) => {
    let v = String(req.headers[name] || '').trim();
    if (/%[0-9A-Fa-f]{2}/.test(v)) { try { v = decodeURIComponent(v); } catch { /* 保留原样 */ } }
    // Node 把头当 latin1 读：带重音的城市名（São Paulo、Zürich）按 UTF-8 发来会变成乱码，这里还原
    if (/[\u0080-\u00ff]/.test(v) && !/[^\u0000-\u00ff]/.test(v)) { const u = Buffer.from(v, 'latin1').toString('utf8'); if (!u.includes('\ufffd')) v = u; }
    v = v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
    return v.length > max ? v.slice(0, max) : v;
  };
  const placeOf = (req) => {
    // 网站在 Render 后面，Render 自己也套着 Cloudflare：我们这边加的 cf-ipcity / cf-region 到不了服务器（2026-12-22 实测），
    // 实际上只有国家（cf-ipcountry，Render 那层加的，玩家伪造不了）。站长说只有国家就行。城市、州的头万一以后到了也照收。
    // 别读不带 cf- 的头（比如 x-bg-city）：那种头玩家自己就能伪造。
    let c = headWord(req, 'cf-ipcountry', 2).toUpperCase();
    if (!/^[A-Z][A-Z0-9]$/.test(c) || c === 'XX') c = '';
    const p = { ci: headWord(req, 'cf-ipcity', 60), r: headWord(req, 'cf-region', 60), c };
    return p.ci || p.r || p.c ? p : null;
  };
  const tidyPlaces = (list) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object')
    .map((x) => ({ ci: String(x.ci || '').slice(0, 60), r: String(x.r || '').slice(0, 60), c: String(x.c || '').slice(0, 2), t: Number(x.t) || 0 }))
    .slice(0, PLACE_KEEP);
  async function notePlace(req, id) {
    const p = placeOf(req);
    if (!p) return;
    const acct = await load(id);
    if (!acct) return;
    const list = tidyPlaces(acct.pl);
    const same = (x) => x.ci === p.ci && x.r === p.r && x.c === p.c;
    if (list.length && same(list[0]) && now() - list[0].t < PLACE_EVERY) return;
    acct.pl = [{ ...p, t: now() }, ...list.filter((x) => !same(x))].slice(0, PLACE_KEEP);
    await save(acct);
  }

  // ---------- 会话 ----------
  async function openSession(req, acct) {
    notePlace(req, acct.id).catch(() => {});
    const token = rand(32);
    await kv.set(`bg:s:${sha(token)}`, JSON.stringify({ id: acct.id, t: now() }), SESSION_DAYS * 86400);
    return cookie(req, COOKIE, token, SESSION_DAYS * 86400);
  }
  // 这次请求是谁：{ acct, token, renew }，没登录是 null。封禁着的账号也当没登录（evenBanned：/auth/me 要知道是封禁了）
  async function who(req, evenBanned = false) {
    const token = cookies(req)[COOKIE];
    if (!token || !/^[A-Za-z0-9_-]{20,80}$/.test(token)) return null;
    let s = null;
    try { s = JSON.parse(await kv.get(`bg:s:${sha(token)}`)); } catch { return null; }
    if (!s || !s.id) return null;
    const acct = await load(s.id);
    if (!acct) return null;
    if (!evenBanned && banOf(acct)) return null;
    return { acct, token, renew: now() - (Number(s.t) || 0) > RENEW_AFTER_MS };
  }
  const clear = (req) => [cookie(req, COOKIE, '', 0), cookie(req, STATE_COOKIE, '', 0, '/auth')];

  // ---------- Google / Discord ----------
  const PROVIDERS = {
    google: {
      authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
      scope: 'openid email', extra: { prompt: 'select_account' }, cfg: google,
      // 令牌是我们自己直接向 Google 要来的（HTTPS），所以里面的身份证明只需要核对是发给我们的、没过期
      async who(d) {
        const claims = JSON.parse(Buffer.from(String(d.id_token || '').split('.')[1] || '', 'base64url').toString('utf8'));
        if (claims.aud !== google.id || !/^(https:\/\/)?accounts\.google\.com$/.test(String(claims.iss)) || !(Number(claims.exp) * 1000 > now()) || !/^\d{1,40}$/.test(String(claims.sub))) throw new Error('claims');
        const email = claims.email_verified === true ? tidyEmail(claims.email) : '';
        return { pid: String(claims.sub), email: EMAIL_RE.test(email) ? email : '' };
      },
    },
    discord: {
      authorize: 'https://discord.com/oauth2/authorize', token: 'https://discord.com/api/oauth2/token',
      scope: 'identify email', extra: {}, cfg: discord,
      async who(d) {
        const res = await fetchFn('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${d.access_token}` }, signal: AbortSignal.timeout(10000) });
        const u = await res.json().catch(() => null);
        if (!res.ok || !u || !/^\d{5,25}$/.test(String(u.id))) throw new Error('user');
        const email = u.verified === true ? tidyEmail(u.email) : '';
        return { pid: String(u.id), email: EMAIL_RE.test(email) ? email : '' };
      },
    },
  };
  const backTo = (req, name) => `${base(req)}/auth/${name}/callback`;

  function start(name, req, res, url) {
    const p = PROVIDERS[name];
    if (!on[name]) return go(res, '/?signin=off');
    if (url.searchParams.get('age') !== '1') return go(res, '/?signin=age');
    if (!startPerIp(clientIp(req))) return go(res, '/?signin=busy');
    const state = rand(24);
    const room = ROOM_RE.test(url.searchParams.get('r') || '') ? url.searchParams.get('r') : '';
    const to = new URL(p.authorize);
    to.search = new URLSearchParams({ client_id: p.cfg.id, redirect_uri: backTo(req, name), response_type: 'code', scope: p.scope, state, ...p.extra }).toString();
    return go(res, to.href, cookie(req, STATE_COOKIE, `${name}.${state}.${room}`, 600, '/auth'));
  }

  async function back(name, req, res, url) {
    const p = PROVIDERS[name];
    const [forName = '', state = '', room = ''] = String(cookies(req)[STATE_COOKIE] || '').split('.');
    const drop = cookie(req, STATE_COOKIE, '', 0, '/auth');
    const home = (why) => `/?signin=${why}${ROOM_RE.test(room) ? `#${room}` : ''}`;
    if (!on[name]) return go(res, home('off'), drop);
    if (url.searchParams.get('error')) return go(res, home('denied'), drop);
    const code = url.searchParams.get('code') || '';
    if (!state || forName !== name || !same(state, url.searchParams.get('state') || '') || !code || code.length > 2000) return go(res, home('fail'), drop);
    let me = null;
    try {
      const tr = await fetchFn(p.token, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({ code, client_id: p.cfg.id, client_secret: p.cfg.secret, redirect_uri: backTo(req, name), grant_type: 'authorization_code' }).toString(),
        signal: AbortSignal.timeout(10000),
      });
      const d = await tr.json().catch(() => null);
      if (!tr.ok || !d) throw new Error(`token HTTP ${tr.status}`);
      me = await p.who(d);
    } catch (e) {
      log(`账号：${name} 登录没成（${String(e && e.message).slice(0, 80)}）`);
      return go(res, home('fail'), drop);
    }
    const acct = await resolve(name, me.pid, me.email);
    // 封禁着的：照样给一次会话，只为了回到首页时 /auth/me 能说出封到什么时候、为什么（说完就把会话删了）
    return go(res, home(banOf(acct) ? 'banned' : 'ok'), [await openSession(req, acct), drop]);
  }

  // ---------- 邮箱验证码 ----------
  async function mailCode(email, code, lang) {
    const zh = lang === 'zh';
    const msg = {
      from: mailFrom, to: [email],
      subject: zh ? `BibleGuessr 登录验证码 ${code}` : `Your BibleGuessr sign-in code: ${code}`,
      text: zh
        ? `你的登录验证码是 ${code}\n\n10 分钟内有效。如果不是你本人在登录 BibleGuessr，请忽略这封邮件。\n\nbibleguessr.io`
        : `Your sign-in code is ${code}\n\nIt expires in 10 minutes. If you didn't request this code, you can safely ignore this email.\n\nbibleguessr.io`,
    };
    if (sendMail) return sendMail(msg, code);
    if (!(resendKey && mailFrom)) { log(`账号（测试模式）：${email} 的登录验证码是 ${code}`); return undefined; }
    const res = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(msg),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${(await res.text().catch(() => '')).slice(0, 160)}`);
    return undefined;
  }

  async function emailStart(req, res, body) {
    if (!on.email) return json(res, 503, { error: 'off' });
    const email = tidyEmail(body.email);
    if (!EMAIL_RE.test(email)) return json(res, 400, { error: 'email' });
    if (body.age !== true) return json(res, 400, { error: 'age' });
    const ip = clientIp(req);
    const d = new Date(now()).toISOString().slice(0, 10);
    if (d !== day) { day = d; codesToday = 0; }
    const eh = sha(email);
    if (codesToday >= codesPerDay || !codePerIp(ip) || !codePerIpDay(ip) || !codePerEmailMin(eh) || !codePerEmailHour(eh)) return json(res, 429, { error: 'busy' });
    codesToday += 1;
    const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
    await kv.set(`bg:c:${eh}`, JSON.stringify({ c: sha(`${code}:${eh}`), n: 0, x: now() + CODE_TTL * 1000 }), CODE_TTL);
    try { await mailCode(email, code, body.lang === 'zh' ? 'zh' : 'en'); } catch (e) {
      log(`账号：验证码没发出去：${String(e && e.message).slice(0, 160)}`);
      await kv.del(`bg:c:${eh}`);
      return json(res, 502, { error: 'send' });
    }
    return json(res, 200, { ok: true });
  }

  async function emailVerify(req, res, body) {
    if (!on.email) return json(res, 503, { error: 'off' });
    const email = tidyEmail(body.email);
    const code = typeof body.code === 'string' ? body.code.replace(/\s+/g, '') : '';
    if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) return json(res, 400, { error: 'code' });
    if (!tryPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const eh = sha(email);
    const key = `bg:c:${eh}`;
    let rec = null;
    try { rec = JSON.parse(await kv.get(key)); } catch { rec = null; }
    const left = rec ? Math.ceil((Number(rec.x) - now()) / 1000) : 0;
    if (!rec || left <= 0) return json(res, 400, { error: 'expired' });
    if (!same(rec.c, sha(`${code}:${eh}`))) {
      rec.n = (Number(rec.n) || 0) + 1;
      if (rec.n >= CODE_TRIES) { await kv.del(key); return json(res, 400, { error: 'expired' }); }
      await kv.set(key, JSON.stringify(rec), left);
      return json(res, 400, { error: 'code' });
    }
    await kv.del(key);
    const acct = await resolve('email', eh, email);
    const ban = banOf(acct);
    if (ban) return json(res, 403, { error: 'banned', banned: ban });
    return json(res, 200, { ok: true, user: view(acct) }, await openSession(req, acct));
  }

  // ---------- 现在是谁、改名字、退出、删除 ----------
  async function me(req, res) {
    const w = await who(req, true);
    if (!w) return json(res, 200, { user: null });
    const ban = banOf(w.acct);
    if (ban) { await kv.del(`bg:s:${sha(w.token)}`); return json(res, 200, { user: null, banned: ban }, clear(req)); }
    notePlace(req, w.acct.id).catch(() => {});
    let again = null;
    if (w.renew) { await kv.set(`bg:s:${sha(w.token)}`, JSON.stringify({ id: w.acct.id, t: now() }), SESSION_DAYS * 86400); again = cookie(req, COOKIE, w.token, SESSION_DAYS * 86400); }
    const st = await loadStats(w.acct.id).catch(() => null);
    return json(res, 200, { user: view(w.acct), asks: await asksOf(w.acct.id).catch(() => 0), coins: st ? st.c : 0, wear: st ? st.on : {}, champ: !!st && st.rd >= ROAD.stages, nudge: !!st && nudgeOf(st),
      code: (await myBook(w.acct.id).catch(() => null) || {}).code || '' }, again);      // 我的好友码，也是邀请码：分享战绩的网址带着它
  }
  async function update(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!writePerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    if (Number.isInteger(body.an) && body.an >= 0 && body.an < 64) w.acct.an = body.an;
    let bad = '';
    if (typeof body.name === 'string') bad = await inTurn(`n:${w.acct.id}`, () => claimName(w.acct, body.name, body.auto === true));
    await save(w.acct);
    if (bad) return json(res, 409, { error: bad, user: view(w.acct) });
    return json(res, 200, { ok: true, user: view(w.acct) });
  }
  async function logout(req, res) {
    const token = cookies(req)[COOKIE];
    if (token && /^[A-Za-z0-9_-]{20,80}$/.test(token)) await kv.del(`bg:s:${sha(token)}`);
    return json(res, 200, { ok: true }, clear(req));
  }
  // 删除账号：账号、每种登录方式的对应关系、这次的会话。别处登着的会话找不到账号，自然就失效了。
  // 数据（bg:t:）和好友簿一起删，别人好友簿里的自己也拿掉。（金币和买的东西就在 bg:t: 那一份里。）
  async function remove(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (body.sure !== true) return json(res, 400, { error: 'sure' });
    await dropFriends(w.acct.id);
    const keys = [`bg:a:${w.acct.id}`, `bg:t:${w.acct.id}`, `bg:s:${sha(w.token)}`];
    for (const [name, pid] of Object.entries(w.acct.m || {})) keys.push(`bg:l:${name}:${pid}`);
    if (w.acct.eh) keys.push(`bg:l:email:${w.acct.eh}`, `bg:c:${w.acct.eh}`);
    await kv.del(...keys);
    await letGo(w.acct.id, w.acct.name);
    worn.delete(w.acct.id);
    dailyDay.delete(w.acct.id);
    await boardForget(w.acct.id).catch(() => {});      // 今天的每日挑战排行榜上也拿掉
    hush.delete(w.acct.id);
    names.delete(w.acct.id);
    await adminForget(w.acct.id);      // 后台记录里关于这个账号的几笔也一起删（隐私页答应了「账号和这些信息会一起删掉」）
    log('账号：删除了一个');
    return json(res, 200, { ok: true }, clear(req));
  }


  // ---------- 金币和商店（2026-12-16）----------
  // 金币只能靠玩游戏挣，不卖、不能换钱、不能送人；东西只管好看，不影响比赛；没有抽奖。
  // 每答一题 COIN_SAID 个 + 准确度 × COIN_ACC 个（一题最多 20 个）；多人模式拿第一再加 COINS_WIN；单人模式打赢电脑按电脑的强度另给
  // （brawl-config.js 的 cpu.*.win）；每天第一次打完每日挑战另给 daily.coins 个。新账号先送 COINS_START 个。
  // 2026-12-25 用户要各个模式都多给一些：以前一题 2 + 8（最多 10 个），拿第一 30 个。
  // 和数据放在同一份里（bg:t:<账号号>）：c 有多少金币，own 买了哪些，on 身上穿着什么（{ fit: 'fit3' }，一次一套）。
  // 东西的编号和价钱只在这里定（页面上的名字和图在 public/bible/wardrobe.js，编号要对得上）。
  // 2026-12-16 起卖的是整套衣服（fit1 冠军、fit2 牧羊人、fit3 渔夫、fit4 牛仔、fit5 面包师、fit6 冬日、fit7 胜利者、
  // fit8 百夫长；2026-12-23 加不卖的 fit21 巨星（见 PRIZE）；2026-12-22 加 fit9 木匠，一张图出两个姿势；同天又加 fit10 东方博士、fit11 天使、fit12 法老、fit13 消防员；之后 fit14 飞行员、fit15 海盗、fit16 大祭司、fit17 园丁；fit18 邮差、fit19 鼓手、fit20 侦探），每一套都是用户让模型把十六只动物重画出来的。下面的先后就是货架上的先后（便宜的在前）。
  const KINDS = ['fit'];
  // 2026-12-22 用户要贵一点：最便宜 500，一个价钱最多两套。平均一局大乱斗约 50 个金币（一小时约 700 个），
  // 所以最便宜的约 10 局，冠军约 80 局
  const PRICES = { fit6: 500, fit17: 500, fit3: 800, fit5: 800, fit9: 1000, fit13: 1000, fit2: 1200, fit4: 1200, fit15: 1500, fit18: 1500, fit7: 1800, fit10: 1800, fit14: 2000, fit19: 2000, fit8: 2500, fit11: 2500, fit12: 3000, fit16: 3000, fit20: 3500, fit1: 4000 };
  // 当天早些时候卖过的单件（帽子、拳套、披风、围巾、腰带）不卖了：贴上去的看着假。谁买过，读到他那份数据时
  // 按当时的价钱把金币退回去，单件从 own、on 里拿掉（tidyStats）。退只会退一次：存回去以后 own 里就没有它们了。
  const RETIRED = {
    hat1: 600, hat2: 300, hat3: 150, hat4: 250, hat5: 150, hat6: 200, hat7: 400, hat8: 350,
    glove1: 500, glove2: 150, glove3: 150, glove4: 150, glove5: 250, glove6: 200, glove7: 350, glove8: 450,
    cape1: 400, cape2: 600, cape3: 250, cape4: 500, cape5: 450, cape6: 300,
    scarf1: 120, scarf2: 150, scarf3: 120, scarf4: 100,
    belt1: 800, belt2: 150, belt3: 100, belt4: 200,
  };
  // 不卖的：打完冠军之路才给（2026-12-23 用户要的：最华丽的一套，排在货架第一个，不能买）。fit21 巨星：紫色亮片礼服、墨镜
  // （用户的 W87；同一天先装过金甲的「传奇」W86，用户觉得丑，换掉了，编号没变，已经有的人照样有）。price 是 null；页面看到 prize 就不给买的键。打完最后一关时给（record），以前就打完了的人读到数据时补上（tidyStats）
  const PRIZE = 'fit21';
  // ---------- 围炉系列（邀请系列，2026-12-24 用户要的）----------
  // 这几套不卖，只能靠邀请新玩家拿：邀请到 3 个人给前两套，到 5 个再给两套，到 10 个再给最后两套（TIERS）。
  // 邀请码就是好友码（myBook），邀请链接是 /?i=<好友码>。怎样算邀请到一个人：
  //   一个新账号（开账号不到 INVITE_DAYS 天、还一局都没打完）登录后把邀请码交上来（/auth/invite，页面从链接里记下的），
  //   记成 st.by（谁邀请的他）；他之后打完第一局（record 里，至少答了 INVITE_SAID 题）才算数（st.byok），邀请人的 st.inv 加 1。
  //   自己邀请自己、一个账号被邀请两次、老账号都不算。这样开小号刷，每个小号也得真的打完一局。
  // 衣服的图装好了才上货架（public/img/fit/ 里有这一套猫站着的图），所以图还没生成的时候系列不出现；
  // 人数照样记着，图一装上，够数的人读到数据时自动拿到（tidyStats）。
  // fit22 背带裤 / fit23 小红雨衣 / fit28 小画家（3 人）、fit24 睡衣 / fit25 远足 / fit29 露营（5 人）、fit26 毛线衫 / fit27 采蘑菇 / fit30 报佳音（10 人）：
  // 用户的 W88–W93，后三套是 W94–W96（同一天加的，每档一套）。已经够数的人下次读数据时自动拿到新的那套（grantSeries）
  const SERIES = 'hearth';
  const INVITE_DAYS = 7, INVITE_SAID = 3, INVITE_MAX = 100000;
  const TIERS = [{ n: 3, ids: ['fit22', 'fit23', 'fit28'] }, { n: 5, ids: ['fit24', 'fit25', 'fit29'] }, { n: 10, ids: ['fit26', 'fit27', 'fit30'] }];
  const FIT_DIR = path.join(__dirname, 'public', 'img', 'fit');
  const hung = (id) => { try { return fs.existsSync(path.join(FIT_DIR, `${id}-cat-s.png`)); } catch { return false; } };
  const SERIES_ITEMS = TIERS.flatMap((t) => t.ids.filter(hung).map((id) => ({ id, kind: 'fit', price: null, series: SERIES, need: t.n })));
  const ITEMS = [{ id: PRIZE, kind: 'fit', price: null, prize: 'road' }, ...SERIES_ITEMS, ...Object.keys(PRICES).map((id) => ({ id, kind: id.replace(/\d+$/, ''), price: PRICES[id] }))];
  const ITEM = new Map(ITEMS.map((it) => [it.id, it]));
  const COINS_START = 100, COINS_WIN = 100, COIN_SAID = 4, COIN_ACC = 16;
  // 每个账号现在穿着什么，记一份在内存里：开打的那一下要马上知道（brawl.js 那里不能等数据库）。
  // 每次读、写那一份数据都顺手更新；连接认出账号时先读一次（warm）。
  const worn = new Map();
  const reached = new Map();      // 账号 -> 冠军之路打到第几关（内存里的一份，开一场之前服务器拿它把关）
  const dailyDay = new Map();     // 账号 -> 最近一次算数的每日挑战是哪一天（内存里的一份，开打之前服务器拿它把关）
  const dailyRun = new Map();     // 账号 -> 今天打到一半的每日挑战（st.dr 的内存里的一份，brawl.js 开打时拿去接着打）

  // ---------- 数据（个人主页上的那些数，2026-12-16）----------
  // 每个账号一份，单放在 bg:t:<账号号>（不和账号本身放一起：改名字和记成绩同时来也不会互相盖掉）：
  //   { xp, s: 单人, b: 大乱斗 }，两边都是 { g 打了几局, n 算数的题数, acc 每题准确度（0 到 1）加起来,
  //     ms 出了拳的题从经文出来到出拳用的毫秒加起来, a 出了拳的题数, book 猜对书卷的题数, exact 正好猜中那一节的题数,
  //     t 对局里玩了多少毫秒（现在不显示了）}，大乱斗另有 win 拿了几次第一。
  //   pt：开着这个网站的时间（毫秒，登录了才算；主菜单上挂着也算，2026-12-19 用户定的，页面每隔一会儿报一次：tickDo）。
  //   v：数是按哪一版规则记的（2 = 准确率按直线算，见 ACC_ZERO）。
  // 准确度（2026-12-19 用户定的）：正好那一节是 1，差 ACC_ZERO 节或更远是 0，中间是直线。ACC_ZERO 是单人模式得分变成 0 的
  // 地方（和大乱斗结算界面上的准确率同一条线，brawl-config.js 的 accZero）。
  // 大乱斗的数是服务器自己打完一局记的（brawl.js 算的）；单人是页面打完一局报上来的，服务器只能查它像不像话，
  // 所以这些数只给自己看。以后要是拿它排名，单人得改成服务器出题判题。
  // 经验：每答一题 10 点 + 准确度 × 90 点（这里的准确度还是原来那条曲线：0.5 ^ (差几节 ÷ 700)，见 record 的 pay）；大乱斗拿第一再加 XP_WIN。第 L 级要攒够 100 × (L − 1) × (L + 2) 点。
  const ACC_ZERO = 8786, OLD_HALF = 700, VERSES = 31102, XP_WIN = 150, LEVEL_MAX = 99;
  const LEAF_DAY = 30, LEAF_GAP = 1000;      // 叶子：一天最多捡几片，两片之间至少隔多少毫秒（leafDo）
  const SOLO_ROUNDS_MAX = 20, ROUND_MS_MAX = 120000, ROUND_T_MAX = 150000;
  const xpFor = (level) => 100 * (level - 1) * (level + 2);
  const levelOf = (xp) => { let l = 1; while (l < LEVEL_MAX && xp >= xpFor(l + 1)) l += 1; return l; };
  const blank = () => ({ g: 0, n: 0, acc: 0, ms: 0, a: 0, book: 0, exact: 0, t: 0 });
  const accFor = (d) => Math.max(0, Math.min(1, 1 - d / ACC_ZERO));
  const num = (v, max) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0; };
  // 打到一半的每日挑战只留认得的那几样，数都收在合理的范围里
  const tidyRun = (r) => {
    const two = (v, max) => (Array.isArray(v) && v.length === 2 ? v.map((n) => Math.floor(num(n, max))) : [0, 0]);
    const flat = (o, max) => { const out = {}; if (o && typeof o === 'object') for (const k of Object.keys(o).slice(0, 24)) if (/^[a-z]{1,12}$/.test(k)) out[k] = num(o[k], max); return out; };
    return { day: r.day, done: Math.floor(num(r.done, 99)), hp: two(r.hp, 1e6), mp: two(r.mp, 1e4), stats: flat(r.stats, 1e9), cd: Array.isArray(r.cd) ? [flat(r.cd[0], 99), flat(r.cd[1], 99)] : [{}, {}], an: Number.isInteger(r.an) ? r.an : -1, t0: Math.floor(num(r.t0, 864e5)) };
  };
  // 每日挑战一共用了几次技能（2026-12-31 起才记）：以前的成绩没有这个数，是 null，页面上写「–」，不当成 0 次
  const castNum = (v) => (Number.isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 999) : null);
  const tidyStats = (raw) => {
    // rd：冠军之路打到第几关了（打赢了几位，0 到 ROAD_STAGES）
    // lf：今天在主菜单上捡了几片叶子（d 哪一天，UTC；n 几片）
    // inv：邀请到了几个人（算数的）；by：谁邀请的我（账号号，没有是 ''）；byok：我打完第一局了没有（打完了邀请人那边才加 1）
    const st = { v: 2, tv: 3, xp: 0, c: COINS_START, own: [], on: {}, s: blank(), b: { ...blank(), win: 0 }, rd: 0, lf: { d: '', n: 0 }, pt: 0, inv: 0, by: '', byok: false, dy: null, dk: 0, dr: null };
    if (!raw || typeof raw !== 'object') return st;
    // dr：打到一半的每日挑战（brawl.js 的 saveRun 交来的：哪一天、打完了几节、两边的血和蓝、成绩、冷却；它自己会再查一遍像不像话）
    if (raw.dr && typeof raw.dr === 'object' && typeof raw.dr.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dr.day) && Number.isInteger(raw.dr.done)) st.dr = tidyRun(raw.dr);
    // dy：最近一次算数的每日挑战（d 哪一天，UTC；sc 得分；acc、sec、book、exact 结算的四个数；win 赢了没有）；dk：连着打了几天
    if (raw.dy && typeof raw.dy === 'object' && typeof raw.dy.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.dy.d)) {
      st.dy = { d: raw.dy.d, sc: Math.floor(num(raw.dy.sc, 1e6)), acc: Math.floor(num(raw.dy.acc, 100)), sec: Number.isFinite(raw.dy.sec) && raw.dy.sec > 0 ? Math.min(raw.dy.sec, 999) : null, book: Math.floor(num(raw.dy.book, 99)), exact: Math.floor(num(raw.dy.exact, 99)), cast: castNum(raw.dy.cast), win: raw.dy.win === true, at: Math.floor(num(raw.dy.at, 1e14)) };
      st.dk = Math.max(1, Math.floor(num(raw.dk, 100000)));
      // 2026-12-25 下午有几个小时按 UTC 算日期：那时候打完的成绩记成了「12-26」，其实是太平洋时间 12-25 打的。
      // 一份成绩记的日期比它打完的那一刻还晚，就按打完的那一刻算（不然这个人 12-26 当天打不了，榜上也留着旧成绩）
      if (st.dy.at > 0) { const real = FIGHT.dailyDate(st.dy.at); if (real < st.dy.d) st.dy.d = real; }
    }
    if (raw.c !== undefined) st.c = Math.floor(num(raw.c, 1e9));
    if (Array.isArray(raw.own)) {
      const had = [...new Set(raw.own.filter((id) => typeof id === 'string'))];
      st.own = had.filter((id) => ITEM.has(id));
      for (const id of had) if (Object.prototype.hasOwnProperty.call(RETIRED, id)) st.c = Math.min(1e9, st.c + RETIRED[id]);      // 不卖了的单件：退钱
    }
    for (const k of KINDS) { const id = raw.on && raw.on[k]; if (typeof id === 'string' && ITEM.has(id) && ITEM.get(id).kind === k && st.own.includes(id)) st.on[k] = id; }
    st.xp = Math.floor(num(raw.xp, 1e9));
    st.rd = Math.floor(num(raw.rd, ROAD.stages));
    if (st.rd >= ROAD.stages && !st.own.includes(PRIZE)) st.own.push(PRIZE);      // 冠军之路的奖励
    st.inv = Math.floor(num(raw.inv, INVITE_MAX));
    if (typeof raw.by === 'string' && /^[0-9a-f]{16}$/.test(raw.by)) { st.by = raw.by; st.byok = raw.byok === true; }
    grantSeries(st);
    if (raw.lf && typeof raw.lf.d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lf.d)) st.lf = { d: raw.lf.d, n: Math.floor(num(raw.lf.n, LEAF_DAY)) };
    for (const m of ['s', 'b']) for (const k of Object.keys(st[m])) st[m][k] = k === 'acc' ? num(raw[m] && raw[m][k], 1e9) : Math.floor(num(raw[m] && raw[m][k], 1e13));
    for (const m of ['s', 'b']) {
      const x = st[m];
      // 以前记的用时把没出拳的题也按整个回合算进去了，换不回来：从新规则起重新记（a 没有的就是旧的一版）
      if (!(raw[m] && raw[m].a !== undefined)) { x.a = 0; x.ms = 0; }
      // tv 不是 3：记的用时里还有时间到了自动出的拳（按整回合算的），2026-12-24 用户要求所有人的平均用时清零重新记
      if (raw.tv !== 3) { x.a = 0; x.ms = 0; }
      x.a = Math.min(x.a, x.n);
      x.acc = Math.min(x.acc, x.n);
      // 旧的一版（v 不是 2）准确度是 0.5 ^ (差几节 ÷ 700)：按平均数换回差了几节，再按直线算，大约换成新的一版
      if (raw.v !== 2 && x.n > 0) x.acc = x.acc > 0 ? Math.round(accFor(-OLD_HALF * Math.log2(x.acc / x.n)) * x.n * 1000) / 1000 : 0;
    }
    // 开着网站的时间：以前没记这个，从对局里玩的时间接着往上加
    st.pt = raw.pt === undefined ? st.s.t + st.b.t : Math.floor(num(raw.pt, 1e13));
    return st;
  };
  // 主菜单金币下面那个「邀请新玩家」的小气泡该不该出（2026-12-24 用户要的）：系列上架了、自己至少打完过一局、
  // 系列的衣服还没拿全
  const nudgeOf = (st) => SERIES_ITEMS.length > 0 && st.s.g + st.b.g > 0 && SERIES_ITEMS.some((it) => !st.own.includes(it.id));
  // 邀请到的人够数了：那一档的衣服（图装好了的）给他
  function grantSeries(st) {
    for (const it of SERIES_ITEMS) if (st.inv >= it.need && !st.own.includes(it.id)) st.own.push(it.id);
  }
  const loadStats = async (id) => {
    let st;
    try { st = tidyStats(JSON.parse(await kv.get(`bg:t:${id}`))); } catch { st = tidyStats(null); }
    worn.set(id, { ...st.on });
    reached.set(id, st.rd);
    dailyDay.set(id, st.dy ? st.dy.d : '');
    dailyRun.set(id, st.dr);
    return st;
  };
  const saveStats = async (id, st) => { await kv.set(`bg:t:${id}`, JSON.stringify(st)); worn.set(id, { ...st.on }); reached.set(id, st.rd); dailyDay.set(id, st.dy ? st.dy.d : ''); dailyRun.set(id, st.dr); };
  // 给页面看的样子。准确率取整到百分之一；不是题题全中的话最多写 99（和大乱斗结算界面同一个规矩）。一题没答过的写 null
  const modeView = (m) => {
    const pct = m.n ? Math.round((m.acc / m.n) * 100) : null;
    return {
      games: m.g, rounds: m.n, acc: pct === null ? null : (pct >= 100 && m.exact < m.n ? 99 : pct),
      sec: m.a ? Math.round(m.ms / m.a / 100) / 10 : null, book: m.book, exact: m.exact, ...(m.win === undefined ? {} : { wins: m.win }),
    };
  };
  const statsView = (st) => {
    const level = levelOf(st.xp);
    const top = level >= LEVEL_MAX;
    return {
      xp: st.xp, level, into: top ? 0 : st.xp - xpFor(level), need: top ? 0 : xpFor(level + 1) - xpFor(level),
      time: st.pt, solo: modeView(st.s), brawl: modeView(st.b), wear: { ...st.on }, road: st.rd, roads: ROAD.stages, champ: st.rd >= ROAD.stages,
    };
  };
  // 同一个账号的成绩一份一份地记：前一份写完才读下一份（单人刚报完、大乱斗正好也打完的时候不会丢一份）
  const turns = new Map();
  const inTurn = (id, fn) => {
    const next = (turns.get(id) || Promise.resolve()).then(fn, fn);
    turns.set(id, next);
    next.then(() => {}, () => {}).then(() => { if (turns.get(id) === next) turns.delete(id); });
    return next;
  };
  // 记一局。e：{ n, acc, pay 发奖励用的准确度（旧曲线，没有就用 acc）, ms, book, exact, said 答了几题, t, win }。回：{ stats, gained 这一局得的经验, up 升级了没有 }
  function record(id, mode, e) {
    if (!/^[0-9a-f]{16}$/.test(String(id || '')) || !['solo', 'brawl', 'road', 'daily'].includes(mode)) return Promise.resolve(null);
    return inTurn(id, async () => {
      if (!(await load(id))) return null;      // 账号已经删了
      const st = await loadStats(id);
      // 冠军之路的一场是一个人对电脑：数记在单人那一栏，不算大乱斗的胜场
      const m = mode === 'brawl' ? st.b : st.s;
      const n = Math.floor(num(e.n, 200));
      const acc = Math.min(num(e.acc, 200), n);
      const pay = e.pay === undefined ? acc : Math.min(num(e.pay, 200), n);
      const said = Math.min(Math.floor(num(e.said, 200)), n);
      // tn：算进平均用时的回合（自己按了出拳的；时间到了自动出的拳不算，2026-12-24）。没给就当全算
      const tn = Math.min(Math.floor(num(e.tn, said)), said);
      const exact = Math.min(Math.floor(num(e.exact, 200)), n);
      const book = Math.max(exact, Math.min(Math.floor(num(e.book, 200)), n));
      m.g += 1; m.n += n; m.acc = Math.round((m.acc + acc) * 1000) / 1000; m.ms += Math.floor(num(e.ms, tn * ROUND_MS_MAX)); m.a += tn;
      m.book += book; m.exact += exact; m.t += Math.floor(num(e.t, Math.max(1, n) * ROUND_T_MAX + 600000));
      const won = mode === 'brawl' && e.win === true;
      if (won) m.win += 1;
      const before = levelOf(st.xp);
      const gained = Math.round(pay * 90) + said * 10 + (won ? XP_WIN : 0);
      st.xp += gained;
      let coins = Math.round(pay * COIN_ACC) + said * COIN_SAID + (won ? COINS_WIN : 0);
      // 单人模式打赢了电脑（服务器自己打完记的才有 cpu；页面报上来的单人成绩没有）：按电脑的强度另给
      if (mode === 'solo' && e.win === true && FIGHT.cpu && Object.prototype.hasOwnProperty.call(FIGHT.cpu, e.cpu)) coins += FIGHT.cpu[e.cpu].win || 0;
      // 每日挑战：今天第一次打完才算数（记下成绩、连续几天，另给一笔金币，上排行榜）
      let daily = null;
      if (mode === 'daily' && e.daily && e.ranked === true) daily = takeDaily(st, e.daily);
      if (daily) coins += daily.coins;
      // 冠军之路：第一次打赢自己打到的那一关，往前走一关，另给一笔金币和经验（重打打过的关只有平常那一份）
      let cleared = false;
      if (mode === 'road' && e.win === true && Number.isInteger(e.road) && e.road === st.rd && st.rd < ROAD.stages) {
        st.rd += 1;
        cleared = true;
        coins += ROAD.coins.base + ROAD.coins.step * e.road + (st.rd >= ROAD.stages ? ROAD.coins.crown : 0);
        if (st.rd >= ROAD.stages && !st.own.includes(PRIZE)) st.own.push(PRIZE);      // 打完了：巨星套装
        st.xp += XP_WIN;
      }
      st.c += coins;
      // 被邀请来的人打完了第一局：邀请人那边算上一个（排在邀请人自己的队里，不等它）
      const credit = st.by && !st.byok && said >= INVITE_SAID ? st.by : '';
      if (credit) st.byok = true;
      await saveStats(id, st);
      if (credit) creditInvite(credit).catch((err) => log(`账号：邀请没记上：${String(err && err.message).slice(0, 120)}`));
      if (daily) { const place = await boardPut(id, st.dy).catch(() => null); if (place) Object.assign(daily, place); }
      return { stats: statsView(st), gained: gained + (cleared ? XP_WIN : 0), up: levelOf(st.xp) > before, coins, purse: st.c, road: st.rd, cleared, ...(daily ? { daily } : {}) };
    });
  }
  // ---------- 每日挑战（2026-12-25 用户要的）----------
  // 一天是太平洋时间的一天（brawl-config.js 的 dailyDate，2026-12-25 晚用户定的）。对局在 brawl.js（每天同样的五节，和电脑一对一），这里只管记：
  //   每个账号最近一次算数的成绩在它自己那份数据里（st.dy、st.dk）；
  //   当天的排行榜是一条 bg:d:<日期>：{ top: 前 BOARD_KEEP 名 [{ u 账号号, sc, sec, acc, book, exact, at }], all: 所有人的得分（算名次用）}。
  //   昨天以前的榜，写新榜的时候顺手删掉。给页面看的只有前 10 名，名字、小动物、等级是看的时候现查的（people）。
  // 游客打完当天那五节：成绩留一张条子（只在内存里，当天有效），他登录以后页面拿条子来认领（/auth/daily/claim），
  // 当天还没有成绩的账号才认得上。
  const DAILY_COINS = (FIGHT.daily && FIGHT.daily.coins) || 100;
  const BOARD_SHOW = 10, BOARD_KEEP = 30, BOARD_ALL = 20000;
  const dayNow = (t = now()) => FIGHT.dailyDate(t);
  const dayBefore = (d) => new Date(Date.parse(`${d}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  const untilNext = () => FIGHT.dailyLeft(now());
  const tidyEntry = (d) => ({ sc: Math.floor(num(d && d.sc, 1e6)), acc: Math.floor(num(d && d.acc, 100)), sec: d && Number.isFinite(d.sec) && d.sec > 0 ? Math.min(d.sec, 999) : null, book: Math.floor(num(d && d.book, 99)), exact: Math.floor(num(d && d.exact, 99)), cast: castNum(d && d.cast), win: !!(d && d.win === true) });
  // 记到这个账号的数据上（还没存）。今天已经有成绩了就不算，回 null
  function takeDaily(st, d) {
    const day = dayNow();
    if (!d || d.day !== day || (st.dy && st.dy.d === day)) return null;
    st.dk = st.dy && st.dy.d === dayBefore(day) ? st.dk + 1 : 1;
    st.dy = { d: day, ...tidyEntry(d), at: now() };
    st.dr = null;      // 打完了：打到一半的那一份不用留了
    return { ranked: 1, coins: DAILY_COINS, streak: st.dk, sc: st.dy.sc };
  }
  // 排行榜：得分高的在前；一样高的，平均用时短的在前（一拳没出的排最后）；还一样，先打完的在前
  const boardOrder = (a, b) => b.sc - a.sc || (a.sec === null ? 1e9 : a.sec) - (b.sec === null ? 1e9 : b.sec) || a.at - b.at;
  const boardKey = (day) => `bg:d:${day}`;
  let boardView = null;      // 给页面看的前十名，留几秒（{ day, at, rows, n }）
  async function boardRead(day) {
    const raw = parse(await kv.get(boardKey(day)));
    const b = { top: [], all: [] };
    if (raw && Array.isArray(raw.top)) b.top = raw.top.filter((x) => x && typeof x.u === 'string' && /^[0-9a-f]{16}$/.test(x.u)).map((x) => ({ u: x.u, ...tidyEntry(x), at: Math.floor(num(x.at, 1e14)) }));
    if (raw && Array.isArray(raw.all)) b.all = raw.all.filter((n) => Number.isFinite(n) && n >= 0).slice(0, BOARD_ALL);
    // 不是这一天打完的不算（同上：按 UTC 算日期的那几个小时，成绩记到了第二天的榜上）；它们的得分也从 all 里拿掉
    const stale = b.top.filter((x) => x.at > 0 && FIGHT.dailyDate(x.at) !== day);
    if (stale.length) {
      b.top = b.top.filter((x) => !stale.includes(x));
      for (const x of stale) { const k = b.all.indexOf(x.sc); if (k >= 0) b.all.splice(k, 1); }
    }
    return b;
  }
  const rankIn = (b, sc) => b.all.filter((n) => n > sc).length + 1;
  // 把一份成绩放上今天的榜（一个一个来，不会互相盖掉）。回 { rank, n }
  function boardPut(id, dy) {
    return inTurn('~daily', async () => {
      const b = await boardRead(dy.d);
      const first = !b.top.length && !b.all.length;
      if (!b.top.some((x) => x.u === id)) {
        b.top.push({ u: id, sc: dy.sc, acc: dy.acc, sec: dy.sec, book: dy.book, exact: dy.exact, cast: dy.cast, win: dy.win, at: dy.at });
        b.top.sort(boardOrder);
        b.top.length = Math.min(b.top.length, BOARD_KEEP);
        if (b.all.length < BOARD_ALL) b.all.push(dy.sc);
        await kv.set(boardKey(dy.d), JSON.stringify(b));
        boardView = null;
        if (first) kv.del(boardKey(dayBefore(dayBefore(dy.d)))).catch(() => {});      // 前天的榜没用了
      }
      const at = b.top.findIndex((x) => x.u === id);
      return { rank: at >= 0 && at < BOARD_SHOW ? at + 1 : rankIn(b, dy.sc), n: b.all.length };
    });
  }
  // 账号删掉了：今天的榜上也拿掉
  // sc：他今天的得分（后台重置时给的）。榜只留前 BOARD_KEEP 名，他要是排在后面、榜上没有他那一行，也要把他的得分从 all
  // （算名次、算人数用的）里拿掉一个
  function boardForget(id, sc = null) {
    return inTurn('~daily', async () => {
      const day = dayNow();
      const b = await boardRead(day);
      const mine = b.top.find((x) => x.u === id);
      const gone = mine ? mine.sc : sc;
      if (!mine && gone === null) return;
      b.top = b.top.filter((x) => x.u !== id);
      const k = gone === null ? -1 : b.all.indexOf(gone);
      if (k >= 0) b.all.splice(k, 1);
      await kv.set(boardKey(day), JSON.stringify(b));
      boardView = null;
    });
  }
  // 前十名给页面看的样子：[{ rank, name, an, level, wear, ch, sc, acc, sec, book, exact }]。账号号不给页面，看名片按名次要（dailyCard）
  async function boardRows(day) {
    if (boardView && boardView.day === day && now() - boardView.at < 8000) return boardView;
    const b = await boardRead(day);
    const top = b.top.slice(0, BOARD_SHOW);
    const ids = top.map((x) => x.u);
    const [accts, stats] = ids.length ? await Promise.all([kv.mget(ids.map((id) => `bg:a:${id}`)), kv.mget(ids.map((id) => `bg:t:${id}`))]) : [[], []];
    const rows = [];
    top.forEach((x, k) => {
      const a = parse(accts[k]);
      if (!a || banOf(a)) return;      // 账号没了，或者被封了：不上榜
      const st = tidyStats(parse(stats[k]));
      rows.push({ u: x.u, rank: rows.length + 1, name: a.name || '', an: Number.isInteger(a.an) ? a.an : 0, level: levelOf(st.xp), wear: { ...st.on }, ch: st.rd >= ROAD.stages ? 1 : 0, sc: x.sc, acc: x.acc, sec: x.sec, book: x.book, exact: x.exact, cast: x.cast });
    });
    boardView = { day, at: now(), rows, n: b.all.length, all: b.all };
    return boardView;
  }
  const rowOut = (r) => ({ rank: r.rank, name: r.name, an: r.an, level: r.level, wear: r.wear, ch: r.ch, sc: r.sc, acc: r.acc, sec: r.sec, book: r.book, exact: r.exact, cast: r.cast });
  // GET /auth/daily：今天是哪一天、还有多久换题、今天多少人上了榜；登录了的再加：我的成绩和名次、连续几天、前十名。
  // 游客看不到榜（用户定的：登录才能看排行榜）
  async function dailyGet(req, res) {
    if (!readPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const w = await who(req);
    const day = dayNow();
    let v = await boardRows(day);
    const out = { day, left: untilNext(), n: v.n, coins: DAILY_COINS, me: null, streak: 0, top: null };
    if (w) {
      const st = await loadStats(w.acct.id);
      const mine = st.dy && st.dy.d === day ? st.dy : null;
      out.streak = st.dy && (st.dy.d === day || st.dy.d === dayBefore(day)) ? st.dk : 0;
      out.top = v.rows.map((r) => ({ ...rowOut(r), ...(r.u === w.acct.id ? { me: 1 } : {}) }));
      // 打到一半的（今天的，还没打完）：打完了几节，主菜单的按钮好写「继续」
      if (!mine && st.dr && st.dr.day === day && st.dr.done > 0) out.run = st.dr.done;
      // 今天打完了、榜上却没有我（被上面说的旧成绩挡在了外面）：补上去。前十名没满，或者我的分够进前十，才用查
      if (mine && !v.rows.some((r) => r.u === w.acct.id) && (v.rows.length < BOARD_SHOW || mine.sc >= v.rows[v.rows.length - 1].sc)) {
        await boardPut(w.acct.id, mine).catch(() => null);
        v = await boardRows(day);
        out.n = v.n;
        out.top = v.rows.map((r) => ({ ...rowOut(r), ...(r.u === w.acct.id ? { me: 1 } : {}) }));
      }
      if (mine) {
        const at = v.rows.findIndex((r) => r.u === w.acct.id);
        out.me = { sc: mine.sc, acc: mine.acc, sec: mine.sec, book: mine.book, exact: mine.exact, cast: mine.cast, win: mine.win, rank: at >= 0 ? at + 1 : v.all.filter((n) => n > mine.sc).length + 1 };
      }
    }
    return json(res, 200, out);
  }
  // GET /auth/daily/card?r=3：今天榜上第 3 名的名片（和好友的名片一样：名字、小动物、等级、那几个数）。登录了才能看
  async function dailyCard(req, res, url) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!friendPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const k = Math.round(Number(url.searchParams.get('r')));
    const v = await boardRows(dayNow());
    const row = Number.isInteger(k) ? v.rows.find((r) => r.rank === k) : null;
    if (!row) return json(res, 404, { error: 'none' });
    // （不用 people()：那是给好友用的，没开过好友页的人还没有好友码，会查不到）
    const a = parse(await kv.get(`bg:a:${row.u}`));
    if (!a || banOf(a)) return json(res, 404, { error: 'none' });
    const st = await loadStats(row.u);
    // 名片上的「加好友」（2026-12-26）：对方的好友码（没开过好友页的现在给一个），和我们现在的关系
    // rel：'self' 这是我自己 · 'friends' 已经是好友 · 'sent' 我发过请求了 · 'asked' 对方在等我答复 · '' 都不是
    let c = '', rel = 'self';
    if (row.u !== w.acct.id) {
      c = (await myBook(row.u)).code;
      const mine = await loadBook(w.acct.id);
      rel = mine.fr.includes(row.u) ? 'friends' : mine.out.includes(row.u) ? 'sent' : mine.in.includes(row.u) ? 'asked' : '';
    }
    return json(res, 200, { who: { name: a.name || '', an: Number.isInteger(a.an) ? a.an : null, level: levelOf(st.xp), wear: { ...st.on }, ...(c ? { c } : {}) }, stats: statsView(st), rel });
  }
  // 游客的条子：条子 -> { day, entry, e }。最多留 CLAIMS_MAX 张，过了当天就没用了
  const claims = new Map();
  const CLAIMS_MAX = 5000;
  function dailyKeep(e) {
    if (!e || !e.daily || e.daily.day !== dayNow()) return {};
    // 不是当天第一局的（比如中途退出过、又从头打完）：成绩不能认领，但这个人确实打完了一局，所以留一张只算邀请的条子（ref，2026-12-28）
    const ref = e.official !== true;
    if (ref && !(num(e.said, 200) >= INVITE_SAID && claims.size < CLAIMS_MAX / 2)) return {};
    if (claims.size >= CLAIMS_MAX) { const day = dayNow(); for (const [k, v] of claims) if (v.day !== day) claims.delete(k); }
    if (claims.size >= CLAIMS_MAX) return {};
    const tk = crypto.randomBytes(16).toString('hex');
    claims.set(tk, { day: e.daily.day, e, ref });
    return ref ? { tk, ref: 1 } : { tk };
  }
  // POST /auth/daily/claim { tk, i 邀请我来的人的邀请码（有的话） }：刚登录的人把没登录时打的那一场认到账号上
  async function dailyClaim(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!writePerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const tk = typeof body.tk === 'string' && /^[0-9a-f]{32}$/.test(body.tk) ? body.tk : '';
    const c = tk ? claims.get(tk) : null;
    if (!c || c.day !== dayNow()) return json(res, 404, { error: 'none' });
    claims.delete(tk);
    if (body.i) await takeRef(w.acct, body.i).catch((err) => log(`账号：邀请没记上：${String(err && err.message).slice(0, 120)}`));
    if (c.ref) { await playedRef(w.acct.id); return json(res, 200, { ok: true, ref: true }); }
    const out = await record(w.acct.id, 'daily', { ...c.e, ranked: true });
    if (!out) return json(res, 401, { error: 'signin' });
    return json(res, 200, { ok: true, daily: out.daily || null, coins: out.coins, purse: out.purse, up: out.up, stats: out.stats });
  }

  // 没登录时打完过一局的人注册了：不记成绩，只把邀请算上
  function playedRef(id) {
    return inTurn(id, async () => {
      const st = await loadStats(id);
      if (!st.by || st.byok) return;
      st.byok = true;
      await saveStats(id, st);
      creditInvite(st.by).catch((err) => log(`账号：邀请没记上：${String(err && err.message).slice(0, 120)}`));
    });
  }
  function creditInvite(id) {
    return inTurn(id, async () => {
      if (!(await load(id))) return;      // 邀请人的账号已经删了
      const st = await loadStats(id);
      st.inv = Math.min(INVITE_MAX, st.inv + 1);
      grantSeries(st);
      await saveStats(id, st);
    });
  }
  // 新账号交上邀请码 { code }：回 { ok, name 邀请人的名字 }，或者 error：none（没有这个码）/ self（自己的）/ old（不是新账号）/ taken（已经有邀请人了）
  const invitePerAcct = limiter(10, 3600000, now);
  async function inviteDo(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!invitePerAcct(w.acct.id) || !writePerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const out = await takeRef(w.acct, body && body.code);
    return json(res, out.error === 'none' ? 404 : out.error ? 409 : 200, out);
  }
  // 把「谁邀请的我」记到新账号上。/auth/invite 用；认领没登录时打的每日挑战时也先走这一步（dailyClaim），因为那一场就是他的第一局，
  // 先记了成绩就不算新账号了
  async function takeRef(acct, raw) {
    const code = tidyCode(raw);
    const from = code ? await kv.get(`bg:fc:${code}`) : null;
    const host = from ? await load(from) : null;
    if (!host) return { error: 'none' };
    const id = acct.id;
    if (from === id) return { error: 'self' };
    const born = Date.parse(acct.at);
    if (!(born > 0) || now() - born > INVITE_DAYS * 86400000) return { error: 'old' };
    const out = await inTurn(id, async () => {
      const st = await loadStats(id);
      if (st.by) return st.by === from ? { ok: true } : { error: 'taken' };
      if (st.s.g + st.b.g > 0) return { error: 'old' };
      st.by = from;
      st.byok = false;
      await saveStats(id, st);
      return { ok: true };
    });
    if (out.error) return out;
    // 被邀请的人和邀请他的人自动成为好友（2026-12-24 用户要的）；谁的好友满了就不加，邀请照样算
    const friends = await befriend(id, from).catch((err) => { log(`账号：邀请后加好友没成：${String(err && err.message).slice(0, 120)}`); return false; });
    return { ok: true, name: host.name || '', friends };
  }
  // 两个人直接成为好友（不用发请求）：已经是好友就什么也不做；任何一边满了就不加，回 false
  async function befriend(a, b) {
    if (a === b) return false;
    await myBook(a); await myBook(b);      // 好友名单里只显示有好友码的人，所以两边先都给一个
    return both(a, b, async () => {
      const x = await loadBook(a), y = await loadBook(b);
      if (x.fr.includes(b) && y.fr.includes(a)) return true;
      if ((!x.fr.includes(b) && x.fr.length >= FRIENDS_MAX) || (!y.fr.includes(a) && y.fr.length >= FRIENDS_MAX)) return false;
      x.in = without(x.in, b); x.out = without(x.out, b); y.in = without(y.in, a); y.out = without(y.out, a);
      if (!x.fr.includes(b)) x.fr.push(b);
      if (!y.fr.includes(a)) y.fr.push(a);
      await saveBook(a, x);
      await saveBook(b, y);
      return true;
    });
  }
  // 拿着邀请链接还没登录的人：页面问这个码是谁的，好在顶上写「某某邀请你来」。只给名字、小动物和穿着
  // （和发好友请求时对方看得到的差不多）；没有这个码回 404
  const refLookPerIp = limiter(30, 600000, now);
  async function inviteWho(req, res, url) {
    if (!refLookPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const code = tidyCode(url.searchParams.get('code'));
    const from = code ? await kv.get(`bg:fc:${code}`) : null;
    const [p] = from ? await people([from]) : [];
    if (!p) return json(res, 404, { error: 'none' });
    return json(res, 200, { name: p.name, an: p.an, wear: p.wear });
  }
  // 商店里系列那一页要的：我的邀请码、邀请到了几个、每一档要几个人
  const seriesView = async (id, st) => ({ id: SERIES, code: (await myBook(id)).code, n: st.inv, tiers: TIERS.map((t) => ({ n: t.n, ids: t.ids.filter(hung) })).filter((t) => t.ids.length) });
  const statPerAcct = limiter(40, 3600000, now);            // 单人一小时最多报 40 局
  const readPerIp = limiter(120, 600000, now);
  async function stats(req, res) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!readPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    return json(res, 200, { stats: statsView(await loadStats(w.acct.id)) });
  }
  // 商店：有什么、多少钱，登录了的话再加上自己有多少金币、买了哪些、穿着哪些。没登录也能看。
  async function shop(req, res) {
    if (!readPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const w = await who(req);
    if (!w) return json(res, 200, { items: ITEMS, coins: null, own: [], on: {} });
    const st = await loadStats(w.acct.id);
    return json(res, 200, { items: ITEMS, coins: st.c, own: st.own, on: st.on, ...(SERIES_ITEMS.length ? { series: await seriesView(w.acct.id, st) } : {}) });
  }
  // { do: 'buy', id } 买下并穿上；{ do: 'wear', id } 穿上已经有的；{ do: 'off', kind } 脱掉（kind 现在只有 'fit'）
  const shopPerAcct = limiter(120, 600000, now);
  async function shopDo(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!shopPerAcct(w.acct.id)) return json(res, 429, { error: 'busy' });
    const id = w.acct.id;
    const out = await inTurn(id, async () => {
      const st = await loadStats(id);
      if (body.do === 'off') {
        if (!KINDS.includes(body.kind)) return { error: 'kind' };
        delete st.on[body.kind];
      } else {
        const it = typeof body.id === 'string' ? ITEM.get(body.id) : null;
        if (!it) return { error: 'item' };
        if (body.do === 'buy') {
          if (st.own.includes(it.id)) return { error: 'owned', coins: st.c, own: st.own, on: st.on };
          if (it.price === null) return { error: 'locked', coins: st.c, own: st.own, on: st.on };      // 冠军之路的奖励、邀请系列，不卖
          if (st.c < it.price) return { error: 'poor', coins: st.c, own: st.own, on: st.on };
          st.c -= it.price;
          st.own.push(it.id);
          st.on[it.kind] = it.id;
        } else if (body.do === 'wear') {
          if (!st.own.includes(it.id)) return { error: 'locked', coins: st.c, own: st.own, on: st.on };
          st.on[it.kind] = it.id;
        } else return { error: 'do' };
      }
      await saveStats(id, st);
      return { ok: true, coins: st.c, own: st.own, on: st.on };
    });
    return json(res, out.error ? (['owned', 'poor', 'locked'].includes(out.error) ? 409 : 400) : 200, out);
  }
  // 主菜单上飘的叶子：登录了的人点中一片，得 1 金币（2026-12-18 用户要的）。叶子是页面自己画的，服务器分不清是手点的
  // 还是脚本点的，所以这样限住：一天最多 LEAF_DAY 片（按 UTC 的日期算），一个账号两片之间至少隔 LEAF_GAP 毫秒。
  const leafPerAcct = limiter(1, LEAF_GAP, now);
  async function leafDo(req, res) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!leafPerAcct(w.acct.id)) return json(res, 429, { error: 'busy' });
    const id = w.acct.id;
    const out = await inTurn(id, async () => {
      const st = await loadStats(id);
      const day = new Date(now()).toISOString().slice(0, 10);
      if (st.lf.d !== day) st.lf = { d: day, n: 0 };
      if (st.lf.n >= LEAF_DAY) return { error: 'enough', coins: st.c, left: 0 };
      st.lf.n += 1;
      st.c = Math.min(1e9, st.c + 1);
      await saveStats(id, st);
      return { ok: true, coins: st.c, left: LEAF_DAY - st.lf.n };
    });
    return json(res, out.error ? 429 : 200, out);
  }
  // 开着网站的时间（个人主页上的「游戏时长」，2026-12-19 用户定的：主菜单上挂着也算）。登录了的页面开着、看得见的时候
  // 自己数秒，每隔一会儿报一次 { s 这段时间看得见几秒 }。服务器不全信：一次最多 TICK_MAX 秒，而且不超过离这个账号上一次报
  // 过去了多久（开了好几个页面也只算一份）。只记一个总数。
  const TICK_MAX = 330;
  const tickAt = new Map();
  const tickPerAcct = limiter(3, 60000, now);
  async function tickDo(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    const id = w.acct.id;
    if (!tickPerAcct(id)) return json(res, 429, { error: 'busy' });
    const t = now();
    const last = tickAt.get(id);
    const secs = Math.min(num(body && body.s, TICK_MAX), last ? (t - last) / 1000 + 2 : TICK_MAX);
    tickAt.set(id, t);
    if (tickAt.size > 20000) for (const [k, v] of tickAt) if (t - v > 3600000) tickAt.delete(k);
    if (secs < 1) return json(res, 200, { ok: true });
    const out = await inTurn(id, async () => {
      if (!(await load(id))) return null;
      const st = await loadStats(id);
      st.pt = Math.min(1e13, st.pt + Math.round(secs * 1000));
      await saveStats(id, st);
      return { ok: true, time: st.pt };
    });
    return json(res, out ? 200 : 401, out || { error: 'signin' });
  }
  // 单人打完一局，页面报上来：{ t 这一局用了多少毫秒, rounds: [{ d 差了几节（没答是 null）, ms 从经文出来到出拳用了多少毫秒, bk 书卷对了没有 }] }
  // 用时只算答了的题（没答的题没有用时，只在准确率里算 0）
  async function soloDone(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    const rounds = body.rounds;
    if (!Array.isArray(rounds) || rounds.length < 1 || rounds.length > SOLO_ROUNDS_MAX) return json(res, 400, { error: 'rounds' });
    const e = { n: rounds.length, acc: 0, pay: 0, ms: 0, book: 0, exact: 0, said: 0, tn: 0, t: 0 };
    for (const r of rounds) {
      if (!r || typeof r !== 'object') return json(res, 400, { error: 'rounds' });
      const ms = Number(r.ms);
      if (!Number.isFinite(ms) || ms < 0) return json(res, 400, { error: 'rounds' });
      if (r.d === null || r.d === undefined) continue;
      if (!Number.isInteger(r.d) || r.d < 0 || r.d >= VERSES) return json(res, 400, { error: 'rounds' });
      e.said += 1;
      // late：时间到了自动交上来的，不算用时（2026-12-24）
      if (r.late !== true) { e.tn += 1; e.ms += Math.min(Math.floor(ms), ROUND_MS_MAX); }
      // z：这一节用了铁拳、书卷没猜对，是 0 分（2026-12-19）：准确率和奖励都按 0 算
      const zero = r.z === true && r.bk !== true && r.d > 0;
      e.acc += zero ? 0 : accFor(r.d);
      e.pay += zero ? 0 : Math.pow(0.5, r.d / OLD_HALF);      // 经验和金币还按原来的曲线发（只改了显示的准确率）
      if (r.d === 0) e.exact += 1;
      if (r.d === 0 || r.bk === true) e.book += 1;
    }
    e.t = Math.max(e.ms, Math.min(num(body.t, rounds.length * ROUND_T_MAX), rounds.length * ROUND_T_MAX));
    if (!statPerAcct(w.acct.id)) return json(res, 429, { error: 'busy' });
    const out = await record(w.acct.id, 'solo', e);
    if (!out) return json(res, 401, { error: 'signin' });
    return json(res, 200, { ok: true, ...out });
  }
  // 一张只能用一次、一分钟内有效的条子：页面拿它告诉已经连着的那条实时连接「我是这个账号」
  // （连接是登录以前就连上的话，它当时带来的 cookie 里还没有登录）。只放在内存里。
  const tickets = new Map();
  async function ticket(req, res) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!readPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const t = now();
    for (const [k, v] of tickets) if (v.x <= t) tickets.delete(k);
    if (tickets.size > 5000) return json(res, 429, { error: 'busy' });
    const key = crypto.randomBytes(24).toString('base64url');
    tickets.set(key, { id: w.acct.id, x: t + 60000 });
    return json(res, 200, { t: key });
  }
  const redeem = (key) => {
    if (typeof key !== 'string' || !tickets.has(key)) return null;
    const v = tickets.get(key);
    tickets.delete(key);
    return v.x > now() ? v.id : null;
  };

  // ---------- 好友（2026-12-16）----------
  // 每个账号一本好友簿，放在 bg:f:<账号号>：{ code 好友码, fr: 好友, in: 别人发来还没答复的请求, out: 自己发出去还没答复的 }（都是账号号）。
  // bg:fc:<好友码> -> 账号号。好友码是 8 个字（去掉了容易看错的 0 O 1 I L），第一次打开好友那一页时才生成。
  // 加好友要对方答应：甲填乙的好友码（2026-12-18 起也可以填乙的名字）发请求，乙接受了才互为好友；要是乙早就向甲发过请求，甲一填就直接成了。
  // 给页面的东西里不带账号号，认人只用好友码。好友之间看得到对方的名字、小动物、等级和个人主页上的那些数；
  // 发了请求还没成好友的，双方只看得到名字、小动物和等级。
  // 一次要动两本好友簿的事（发请求、接受、删除…）两本都排队，按账号号从小到大排，所以不会互相卡住。
  const FRIENDS_MAX = 50, ASKS_MAX = 20, INBOX_MAX = 50;
  const CODE_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const CODE_OK = /^[A-HJKMNP-Z2-9]{8}$/;
  const newCode = () => [...crypto.randomBytes(8)].map((b) => CODE_ABC[b % CODE_ABC.length]).join('');
  const tidyCode = (v) => { const c = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8); return CODE_OK.test(c) ? c : ''; };
  const idList = (v, max) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && /^[0-9a-f]{16}$/.test(x)))].slice(0, max) : []);
  const tidyBook = (raw) => ({
    code: raw && CODE_OK.test(String(raw.code || '')) ? raw.code : '',
    fr: idList(raw && raw.fr, FRIENDS_MAX), in: idList(raw && raw.in, INBOX_MAX), out: idList(raw && raw.out, ASKS_MAX),
  });
  const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
  const loadBook = async (id) => tidyBook(parse(await kv.get(`bg:f:${id}`)));
  const saveBook = (id, book) => kv.set(`bg:f:${id}`, JSON.stringify(book));
  const alone = (id, fn) => inTurn(`f:${id}`, fn);
  const both = (a, b, fn) => { const [x, y] = a < b ? [a, b] : [b, a]; return inTurn(`f:${x}`, () => inTurn(`f:${y}`, fn)); };
  const without = (list, id) => list.filter((x) => x !== id);
  // 我的好友簿；还没有好友码的话现在给一个
  const myBook = (id) => alone(id, async () => {
    const book = await loadBook(id);
    if (book.code) return book;
    for (let k = 0; k < 6; k++) {
      const code = newCode();
      if (await kv.get(`bg:fc:${code}`)) continue;
      await kv.set(`bg:fc:${code}`, id);
      book.code = code;
      await saveBook(id, book);
      return book;
    }
    throw new Error('好友码没生成出来');
  });
  // 一批账号给页面看的样子：[{ c 好友码, name, an, level }]，顺序照给的来；账号已经没了的、还没有好友码的不在里面
  async function people(ids) {
    if (!ids.length) return [];
    const [accts, books, stats] = await Promise.all([
      kv.mget(ids.map((id) => `bg:a:${id}`)), kv.mget(ids.map((id) => `bg:f:${id}`)), kv.mget(ids.map((id) => `bg:t:${id}`)),
    ]);
    const out = [];
    ids.forEach((id, k) => {
      const a = parse(accts[k]), b = tidyBook(parse(books[k]));
      if (!a || !b.code) return;
      const st = tidyStats(parse(stats[k]));
      out.push({ c: b.code, name: a.name || '', an: Number.isInteger(a.an) ? a.an : null, level: levelOf(st.xp), wear: { ...st.on } });
    });
    return out;
  }
  // 邀请好友进房间（2026-12-16，server.js 用）：
  // circle(id)：这个账号的好友，[{ id 账号号, c 好友码 }]。账号号只在服务器里用，页面上只认好友码。
  // cardOf(id)：给被邀请的人看的那一份 { c, name, an, level, wear }，和好友列表里的一样；没有就是 null。
  async function circle(id) {
    if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return [];
    const book = await loadBook(id);
    if (!book.fr.length) return [];
    const books = await kv.mget(book.fr.map((f) => `bg:f:${f}`));
    return book.fr.map((f, k) => ({ id: f, c: tidyBook(parse(books[k])).code })).filter((x) => x.c);
  }
  async function cardOf(id) {
    if (typeof id !== 'string' || !/^[0-9a-f]{16}$/.test(id)) return null;
    const [p] = await people([id]);
    return p || null;
  }
  const listOf = async (id) => {
    const book = await myBook(id);
    const [friends, asks, sent] = await Promise.all([people(book.fr), people(book.in), people(book.out)]);
    // what someone wears is for friends: a request that is still waiting shows name, animal and level only
    const bare = (list) => list.map(({ wear, ...rest }) => rest);
    return { code: book.code, friends, asks: bare(asks), sent: bare(sent), max: FRIENDS_MAX };
  };
  const friendPerIp = limiter(120, 600000, now);
  const askPerAcct = limiter(20, 3600000, now);            // 一小时最多发 20 个请求（也挡住拿好友码一个个去试的）
  async function friends(req, res) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!friendPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    return json(res, 200, await listOf(w.acct.id));
  }
  // 好友的个人主页：只有互为好友才给
  async function friendCard(req, res, url) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!friendPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const code = tidyCode(url.searchParams.get('c'));
    const fid = code ? await kv.get(`bg:fc:${code}`) : null;
    const book = fid ? await loadBook(w.acct.id) : null;
    if (!fid || !book.fr.includes(fid)) return json(res, 404, { error: 'none' });
    const [them] = await people([fid]);
    if (!them) return json(res, 404, { error: 'none' });
    return json(res, 200, { who: them, stats: statsView(await loadStats(fid)) });
  }
  // GET /auth/friend/pals?c=：别人主页上的「好友」那一页（2026-12-31 用户要的）。看得到他主页的人才看得到：互为好友，
  // 或者他在今天每日挑战的榜上。只给名字、小动物和穿着、等级，不给好友码：从这里点不进主页，也发不了请求
  async function friendPals(req, res, url) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!friendPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const code = tidyCode(url.searchParams.get('c'));
    const fid = code ? await kv.get(`bg:fc:${code}`) : null;
    if (!fid) return json(res, 404, { error: 'none' });
    const may = fid === w.acct.id || (await loadBook(w.acct.id)).fr.includes(fid) || (await boardRows(dayNow())).rows.some((r) => r.u === fid);
    const a = may ? parse(await kv.get(`bg:a:${fid}`)) : null;
    if (!a || banOf(a)) return json(res, 404, { error: 'none' });
    const list = await people((await loadBook(fid)).fr);
    return json(res, 200, { friends: list.map(({ c, ...rest }) => rest) });
  }
  // { do: 'add' | 'accept' | 'decline' | 'cancel' | 'remove', code }。回：{ ok, state, …最新的好友那一页 }
  // 'add' 也可以给 name（对方的名字，不分大小写）：先按好友码找，找不到再按名字找。
  async function friendDo(req, res, body) {
    const w = await who(req);
    if (!w) return json(res, 401, { error: 'signin' });
    if (!friendPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
    const me = w.acct.id;
    const act = String(body.do || '');
    if (!['add', 'accept', 'decline', 'cancel', 'remove'].includes(act)) return json(res, 400, { error: 'do' });
    const code = tidyCode(body.code);
    const byName = act === 'add' && typeof body.name === 'string' ? nameKey(body.name) : '';
    if (!code && !byName) return json(res, 400, { error: 'code' });
    if (act === 'add' && !askPerAcct(me)) return json(res, 429, { error: 'busy' });
    let them = code ? await kv.get(`bg:fc:${code}`) : null;
    if (!them && byName) {
      const holder = await kv.get(nameSlot(byName));
      const acct = holder ? await load(holder) : null;
      if (acct && nameKey(acct.name) === byName) them = holder;
      if (them && them !== me) await myBook(them);      // 按名字找到的人可能还没打开过好友页：先给他一个好友码，不然名单里显示不出来
    }
    if (!them || !/^[0-9a-f]{16}$/.test(them) || !(await load(them))) return json(res, 404, { error: 'none' });
    if (them === me) return json(res, 400, { error: 'self' });
    await myBook(me);
    const state = await both(me, them, async () => {
      const a = await loadBook(me), b = await loadBook(them);
      const tie = () => {
        if (a.fr.length >= FRIENDS_MAX) return 'full';
        if (b.fr.length >= FRIENDS_MAX) return 'theirs';
        a.in = without(a.in, them); a.out = without(a.out, them); b.in = without(b.in, me); b.out = without(b.out, me);
        a.fr.push(them); b.fr.push(me);
        return 'friends';
      };
      let out = 'ok';
      if (act === 'add') {
        if (a.fr.includes(them)) return 'friends';
        if (a.out.includes(them)) return 'sent';
        if (a.in.includes(them)) out = tie();      // 对方早就发过请求：直接成了
        else if (a.fr.length >= FRIENDS_MAX || a.out.length >= ASKS_MAX) return 'full';
        else if (b.in.length >= INBOX_MAX || b.fr.length >= FRIENDS_MAX) return 'theirs';
        else { a.out.push(them); b.in.push(me); out = 'sent'; }
      } else if (act === 'accept') {
        if (!a.in.includes(them)) return a.fr.includes(them) ? 'friends' : 'gone';
        out = tie();
      } else if (act === 'decline') {
        a.in = without(a.in, them); b.out = without(b.out, me);
      } else if (act === 'cancel') {
        a.out = without(a.out, them); b.in = without(b.in, me);
      } else {
        a.fr = without(a.fr, them); b.fr = without(b.fr, me);
      }
      if (out === 'full' || out === 'theirs') return out;
      await saveBook(me, a);
      await saveBook(them, b);
      return out;
    });
    const bad = { full: 'full', theirs: 'theirs', gone: 'gone' }[state];
    if (bad) return json(res, 409, { error: bad, ...(await listOf(me)) });
    return json(res, 200, { ok: true, state, ...(await listOf(me)) });
  }
  // 删账号时：把自己从别人的好友簿里拿掉，再删掉自己的好友簿和好友码
  async function dropFriends(id) {
    const book = await loadBook(id);
    for (const other of new Set([...book.fr, ...book.in, ...book.out])) {
      if (other === id) continue;
      await both(id, other, async () => {
        const b = await loadBook(other);
        b.fr = without(b.fr, id); b.in = without(b.in, id); b.out = without(b.out, id);
        await saveBook(other, b);
      });
    }
    await alone(id, () => kv.del(`bg:f:${id}`, ...(book.code ? [`bg:fc:${book.code}`] : [])));
  }
  // 有几个好友请求在等我答复（顶栏的小红点）
  const asksOf = async (id) => (await loadBook(id)).in.length;

  // ---------- 站长后台（2026-12-18）----------
  // 只有站长用：页面在 /admin/（public/admin/），接口在 /admin/api/ 下面。钥匙是环境变量 ADMIN_KEY（站长自己在 Render 里填，
  // 至少 12 个字）；没填就整个后台不开，接口一律回 404。
  // 拿钥匙换一次后台会话：令牌只放在内存里（服务器重启就要重新输钥匙），cookie 是 bg_adm（HttpOnly，只在 /admin 下面带）。
  // 输错钥匙：同一个地方 15 分钟里最多试 5 次，全站一小时最多 30 次。
  // 能做的事：查一个玩家（好友码、名字或账号号），看在线的玩家和所有玩家，加减金币、加减经验，封禁 / 解封，禁言 / 解禁，清掉名字。
  // 每做一件事记一笔（bg:adm:log，最近 300 笔：什么时候、做了什么、对哪个账号、多少、原因），后台页面上看得到。
  const ADMIN_ON = typeof adminKey === 'string' && adminKey.length >= 12;
  const ADMIN_COOKIE = 'bg_adm';
  const ADMIN_HOURS = 12;
  const adminTokens = new Map();      // 令牌的指纹 -> 到期的毫秒数
  const adminTryIp = limiter(5, 900000, now);
  const adminTryAll = limiter(30, 3600000, now);
  const adminPerIp = limiter(600, 600000, now);
  let onlineIds = () => [];
  let tellSockets = () => {};
  if (adminKey && !ADMIN_ON) log('后台：ADMIN_KEY 太短（至少 12 个字），后台先不开');
  else if (ADMIN_ON) log('后台：已开（/admin/）');
  const adminCookie = (req, value, maxAge) => `${ADMIN_COOKIE}=${value}; Path=/admin; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${local(req) ? '' : '; Secure'}`;
  const isAdmin = (req) => {
    const token = cookies(req)[ADMIN_COOKIE];
    if (!token || !/^[A-Za-z0-9_-]{20,80}$/.test(token)) return false;
    const key = sha(token);
    const until = adminTokens.get(key);
    if (!until) return false;
    if (until <= now()) { adminTokens.delete(key); return false; }
    return true;
  };
  const tidyWhy = (v) => Array.from(String(v ?? '').replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, 200).join('');
  const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
  // 所有玩家（后台的「全部玩家」）：扫一遍账号，按注册先后排（新的在前），在内存里放一分钟
  const PAGE = 50;
  let rosterAt = 0, rosterList = [];
  async function roster(fresh) {
    if (!fresh && rosterAt > now() - 60000) return rosterList;
    const ids = [];
    let cursor = '0';
    do { const [next, keys] = await kv.scan('bg:a:*', cursor); cursor = next; for (const k of keys) ids.push(k.slice(5)); } while (cursor !== '0');
    const out = [];
    for (let k = 0; k < ids.length; k += 200) {
      const rows = await kv.mget(ids.slice(k, k + 200).map((id) => `bg:a:${id}`));
      rows.forEach((row) => { const a = parse(row); if (a && /^[0-9a-f]{16}$/.test(String(a.id))) out.push({ id: a.id, at: String(a.at || ''), k: nameKey(a.name || '') }); });
    }
    out.sort((a, b) => b.at.localeCompare(a.at));
    rosterList = out;
    rosterAt = now();
    return out;
  }
  // 一批玩家的样子，和 adminCard 一样，但一次从库里取
  async function adminCards(ids) {
    if (!ids.length) return [];
    const [accts, stats, books] = await Promise.all([
      kv.mget(ids.map((id) => `bg:a:${id}`)), kv.mget(ids.map((id) => `bg:t:${id}`)), kv.mget(ids.map((id) => `bg:f:${id}`)),
    ]);
    const on = new Set(onlineIds());
    const out = [];
    ids.forEach((id, k) => {
      const acct = parse(accts[k]);
      if (!acct) return;
      out.push(cardFrom(id, acct, tidyStats(parse(stats[k])), tidyBook(parse(books[k])), on.has(id)));
    });
    return out;
  }
  const cardFrom = (id, acct, st, book, online) => ({
    id, code: book.code, name: acct.name || '', an: Number.isInteger(acct.an) ? acct.an : null, since: acct.at,
    methods: [...Object.keys(acct.m || {}), ...(acct.ec ? ['email'] : [])], mail: acct.mail || '',
    coins: st.c, xp: st.xp, level: levelOf(st.xp), road: st.rd, games: st.s.g + st.b.g, wins: st.b.win, friends: book.fr.length,
    inv: st.inv,
    // 今天的每日挑战：打完了（sc 得分）、打到一半（run 打完了几节）、还没打（null）
    daily: st.dy && st.dy.d === dayNow() ? { sc: st.dy.sc } : st.dr && st.dr.day === dayNow() ? { run: st.dr.done } : null,
    ban: banOf(acct), mute: live(acct.mute) ? { u: Number(acct.mute.u), w: String(acct.mute.w || '') } : null,
    online, places: tidyPlaces(acct.pl),
  });
  // 后台看到的一个玩家
  async function adminCard(id) {
    const acct = await load(id);
    if (!acct) return null;
    const [st, book] = await Promise.all([loadStats(id), loadBook(id)]);
    const card = cardFrom(id, acct, st, book, onlineIds().includes(id));
    // 谁邀请的他：后台单独看一个人时带上邀请人的名字（账号已经删了的写 gone）
    return card;
  }
  async function adminNote(entry) {
    let list = [];
    try { list = JSON.parse(await kv.get('bg:adm:log')) || []; } catch { list = []; }
    if (!Array.isArray(list)) list = [];
    list.unshift({ t: now(), ...entry });
    await kv.set('bg:adm:log', JSON.stringify(list.slice(0, 300)));
  }
  async function adminForget(id) {
    let list;
    try { list = JSON.parse(await kv.get('bg:adm:log')); } catch { return; }
    if (!Array.isArray(list) || !list.some((e) => e && e.id === id)) return;
    await kv.set('bg:adm:log', JSON.stringify(list.filter((e) => !e || e.id !== id)));
  }
  async function adminAct(body) {
    const id = typeof body.id === 'string' && /^[0-9a-f]{16}$/.test(body.id) ? body.id : '';
    if (!id) return { status: 400, out: { error: 'id' } };
    const act = String(body.do || '');
    const why = tidyWhy(body.why);
    const acct = await load(id);
    if (!acct) return { status: 404, out: { error: 'none' } };
    let note = null;
    if (act === 'coins' || act === 'xp') {
      const n = intIn(body.n, -10000000, 10000000);
      if (!n) return { status: 400, out: { error: 'n' } };
      const got = await inTurn(id, async () => {
        const st = await loadStats(id);
        const key = act === 'coins' ? 'c' : 'xp';
        const was = st[key];
        st[key] = Math.min(1e9, Math.max(0, was + n));
        await saveStats(id, st);
        return st[key] - was;
      });
      note = { do: act, n: got };
    } else if (act === 'inv') {
      // 邀请人数：加或者减；减到某一档以下，那一档的衣服收回（穿着的脱下）
      const n = intIn(body.n, -INVITE_MAX, INVITE_MAX);
      if (!n) return { status: 400, out: { error: 'n' } };
      const got = await inTurn(id, async () => {
        const st = await loadStats(id);
        const was = st.inv;
        st.inv = Math.min(INVITE_MAX, Math.max(0, was + n));
        for (const it of SERIES_ITEMS) if (st.inv < it.need && st.own.includes(it.id)) { st.own = st.own.filter((x) => x !== it.id); if (st.on[it.kind] === it.id) delete st.on[it.kind]; }
        grantSeries(st);
        await saveStats(id, st);
        return st.inv - was;
      });
      note = { do: act, n: got };
    } else if (act === 'ban' || act === 'mute') {
      // 封禁按天（0 是一直），禁言按小时（0 是一直）
      const span = act === 'ban' ? intIn(body.days, 0, 3650) : intIn(body.hours, 0, 87600);
      if (span === null) return { status: 400, out: { error: 'span' } };
      const u = span === 0 ? 0 : now() + span * (act === 'ban' ? 86400000 : 3600000);
      acct[act] = { u, w: why, at: new Date(now()).toISOString() };
      await save(acct);
      note = { do: act, u, w: why };
      if (act === 'ban') tellSockets('ban', id, { u, w: why });
    } else if (act === 'unban' || act === 'unmute') {
      const k = act === 'unban' ? 'ban' : 'mute';
      if (!acct[k]) return { status: 200, out: { ok: true, player: await adminCard(id) } };
      delete acct[k];
      await save(acct);
      note = { do: act };
    } else if (act === 'daily') {
      // 重置今天的每日挑战（2026-12-26 用户要的）：今天的成绩不算了，从今天的榜上拿掉（榜自己重排），打到一半的进度也清掉，
      // 他可以从第一节再打一次。今天打完得的那笔金币收回（再打完会再得）；连续天数退回到今天没打的样子。
      const day = dayNow();
      const was = await inTurn(id, async () => {
        const st = await loadStats(id);
        const done = st.dy && st.dy.d === day ? st.dy : null;
        if (!done && !(st.dr && st.dr.day === day)) return null;
        if (done) {
          st.c = Math.max(0, st.c - DAILY_COINS);
          if (st.dk >= 2) { st.dy = { d: dayBefore(day), sc: 0, acc: 0, sec: null, book: 0, exact: 0, win: false, at: done.at }; st.dk -= 1; } else { st.dy = null; st.dk = 0; }
        }
        st.dr = null;
        await saveStats(id, st);
        return { sc: done ? done.sc : null };
      });
      if (!was) return { status: 200, out: { ok: true, player: await adminCard(id) } };
      await boardForget(id, was.sc).catch(() => {});
      try { dailyResetHook(id); } catch { /* 对局那边记着的「今天打完了」清不掉也不要紧：重启就没了 */ }
      note = { do: 'daily', ...(was.sc === null ? {} : { n: was.sc }) };
    } else if (act === 'name') {
      await letGo(id, acct.name);
      acct.name = '';
      await save(acct);
      note = { do: 'name' };
    } else return { status: 400, out: { error: 'do' } };
    const card = await adminCard(id);
    await adminNote({ id, code: card ? card.code : '', name: card ? card.name : '', ...note, ...(note.w === undefined && why ? { w: why } : {}) });
    log(`后台：${act}（一个账号）`);
    return { status: 200, out: { ok: true, player: card } };
  }
  async function adminHandle(req, res, url) {
    const p = url.pathname;
    try {
      if (!ADMIN_ON) return json(res, 404, { error: 'off' });
      if (!adminPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
      if (req.method === 'GET') {
        if (p === '/admin/api/me') return json(res, 200, { in: isAdmin(req) });
        if (!isAdmin(req)) return json(res, 401, { error: 'login' });
        if (p === '/admin/api/find') {
          const q = String(url.searchParams.get('q') || '').trim();
          let id = /^[0-9a-f]{16}$/i.test(q) ? q.toLowerCase() : '';
          if (!id) { const code = tidyCode(q); id = code ? String(await kv.get(`bg:fc:${code}`) || '') : ''; }
          if (!id && nameKey(q)) id = String(await kv.get(nameSlot(nameKey(q))) || '');
          const card = id ? await adminCard(id) : null;
          return card ? json(res, 200, { player: card }) : json(res, 404, { error: 'none' });
        }
        if (p === '/admin/api/online') {
          const ids = [...new Set(onlineIds())].slice(0, 200);
          const cards = (await Promise.all(ids.map((id) => adminCard(id).catch(() => null)))).filter(Boolean);
          cards.sort((a, b) => (a.name || '~').localeCompare(b.name || '~'));
          return json(res, 200, { players: cards });
        }
        if (p === '/admin/api/all') {
          const list = await roster(url.searchParams.get('fresh') === '1');
          const q = nameKey(url.searchParams.get('q') || '');
          const hits = q ? list.filter((r) => r.k.includes(q)) : list;
          const pages = Math.max(1, Math.ceil(hits.length / PAGE));
          const page = Math.min(pages - 1, Math.max(0, Number.parseInt(url.searchParams.get('page'), 10) || 0));
          const players = await adminCards(hits.slice(page * PAGE, page * PAGE + PAGE).map((r) => r.id));
          return json(res, 200, { total: list.length, found: hits.length, page, pages, players });
        }
        if (p === '/admin/api/log') {
          let list = [];
          try { list = JSON.parse(await kv.get('bg:adm:log')) || []; } catch { list = []; }
          return json(res, 200, { log: Array.isArray(list) ? list.slice(0, 100) : [] });
        }
        return json(res, 404, { error: 'none' });
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'method' });
      if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
      let body = null;
      try { body = await readJson(req); } catch (e) { return json(res, e.status || 400, { error: e.message }); }
      if (p === '/admin/api/login') {
        const ip = clientIp(req);
        if (!adminTryIp(ip) || !adminTryAll('all')) return json(res, 429, { error: 'busy' });
        if (typeof body.key !== 'string' || !same(sha(body.key), sha(adminKey))) { log('后台：有人输错了钥匙'); return json(res, 401, { error: 'key' }); }
        for (const [k, until] of adminTokens) if (until <= now()) adminTokens.delete(k);
        const token = rand(32);
        adminTokens.set(sha(token), now() + ADMIN_HOURS * 3600000);
        log('后台：登录了');
        return json(res, 200, { ok: true }, adminCookie(req, token, ADMIN_HOURS * 3600));
      }
      if (p === '/admin/api/logout') {
        const token = cookies(req)[ADMIN_COOKIE];
        if (token) adminTokens.delete(sha(token));
        return json(res, 200, { ok: true }, adminCookie(req, '', 0));
      }
      if (!isAdmin(req)) return json(res, 401, { error: 'login' });
      if (p === '/admin/api/act') { const r = await adminAct(body); return json(res, r.status, r.out); }
      return json(res, 404, { error: 'none' });
    } catch (e) {
      log(`后台：出错了（${p}）：${String(e && e.message).slice(0, 160)}`);
      if (!res.headersSent) json(res, 500, { error: 'server' });
      return undefined;
    }
  }

  // 服务器把 /auth/ 下面的请求都交到这里
  async function handle(req, res, url) {
    const p = url.pathname;
    try {
      if (req.method === 'GET') {
        if (p === '/auth/me') return await me(req, res);
        if (p === '/auth/stats') return await stats(req, res);
        if (p === '/auth/friends') return await friends(req, res);
        if (p === '/auth/shop') return await shop(req, res);
        if (p === '/auth/friend') return await friendCard(req, res, url);
        if (p === '/auth/friend/pals') return await friendPals(req, res, url);
        if (p === '/auth/daily') return await dailyGet(req, res);
        if (p === '/auth/daily/card') return await dailyCard(req, res, url);
        if (p === '/auth/invite') return await inviteWho(req, res, url);
        if (p === '/auth/name') {
          if (!friendPerIp(clientIp(req))) return json(res, 429, { error: 'busy' });
          const n = String(url.searchParams.get('n') || '').slice(0, 60);
          const key = nameKey(n);
          if (!key) return json(res, 200, { free: true });
          // an animal's name is free to a guest and kept from an account (why: so a page can say which)
          if (reserved(key)) return json(res, 200, (await who(req)) ? { free: false, why: 'reserved' } : { free: true });
          const holder = await kv.get(nameSlot(key));
          const w = holder ? await who(req) : null;
          const free = !holder || !!(w && w.acct.id === holder);
          return json(res, 200, free ? { free } : { free, why: 'taken' });
        }
        const m = /^\/auth\/(google|discord)(\/callback)?$/.exec(p);
        if (m) return m[2] ? await back(m[1], req, res, url) : start(m[1], req, res, url);
        return json(res, 404, { error: 'none' });
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'method' });
      if (!sameOrigin(req)) return json(res, 403, { error: 'origin' });
      const route = { '/auth/email/start': emailStart, '/auth/email/verify': emailVerify, '/auth/me': update, '/auth/logout': logout, '/auth/delete': remove, '/auth/stats': soloDone, '/auth/daily/claim': dailyClaim, '/auth/ticket': ticket, '/auth/friends': friendDo, '/auth/shop': shopDo, '/auth/leaf': leafDo, '/auth/tick': tickDo, '/auth/invite': inviteDo }[p];
      if (!route) return json(res, 404, { error: 'none' });
      let body = null;
      try { body = await readJson(req); } catch (e) { return json(res, e.status || 400, { error: e.message }); }
      return await route(req, res, body);
    } catch (e) {
      log(`账号：出错了（${p}）：${String(e && e.message).slice(0, 160)}`);
      if (!res.headersSent) json(res, 500, { error: 'server' });
      return undefined;
    }
  }

  if (lasting) indexNames().catch((e) => log(`账号：名字没登记完（下次启动再来）：${String(e && e.message).slice(0, 120)}`));

  return {
    handle,
    // 站长后台的接口（/admin/api/）；server.js 告诉它谁在线（onlineIds），以及封禁了谁时怎么通知那个人的连接（tell）
    handleAdmin: adminHandle,
    adminWire: ({ online, tell, named, dailyReset }) => { if (typeof online === 'function') onlineIds = online; if (typeof tell === 'function') tellSockets = tell; if (typeof named === 'function') namedHook = named; if (typeof dailyReset === 'function') dailyResetHook = dailyReset; },
    // 名字（2026-12-18 起不能重复）：这个账号叫什么（内存里的那一份，不知道是 null）；一个名字是哪个账号的（游客在房间里报名字时问，
    // 小动物的名字谁都能用，回 null）
    nameNow: (id) => (typeof id === 'string' && names.has(id) ? names.get(id) : null),
    heldBy: async (name) => { const key = nameKey(name); return !key || reserved(key) ? null : holderOf(name).catch(() => null); },
    // 这个账号现在禁言着吗：禁言到什么时候（0 是一直），没有就是 null（聊天时 server.js 来问，只看内存里的那一份）
    mutedNow: (id) => {
      if (typeof id !== 'string' || !hush.has(id)) return null;
      const u = hush.get(id);
      if (u !== 0 && u <= now()) { hush.delete(id); return null; }
      return u;
    },
    methods: () => ({ ...on }),
    // 别的模块（以后的数据、商店、好友）要知道这次请求是哪个账号时用
    userOf: async (req) => { const w = await who(req).catch(() => null); return w ? w.acct : null; },
    // 数据：记一局（大乱斗打完时 server.js 来叫）；redeem 把页面递来的条子换成账号号
    record: (id, mode, e) => record(id, mode, e).catch((err) => { log(`账号：成绩没记上：${String(err && err.message).slice(0, 120)}`); return null; }),
    redeem,
    // 商店：这个账号现在穿着什么（内存里的那一份，没有就是 null）；warm 先从数据库读一次
    wearNow: (id) => (typeof id === 'string' && worn.get(id)) || null,
    // 冠军之路：这个账号打到第几关了（内存里的那一份；不知道就是 null）
    roadNow: (id) => (typeof id === 'string' && reached.has(id) ? reached.get(id) : null),
    // 打通了冠军之路没有（名字旁边那枚冠军徽章，2026-12-19）
    champNow: (id) => typeof id === 'string' && (reached.get(id) || 0) >= ROAD.stages,
    // 每日挑战：这个账号今天打完了没有（内存里的那一份）；一场打完了来记（登录了的记账号和榜，游客的留条子）
    dailyNow: (id) => typeof id === 'string' && dailyDay.get(id) === dayNow(),
    // 每日挑战打到一半的进度：runNow 是内存里的那一份（今天的才给）；runKeep 存到账号上（一个一个来）
    runNow: (id) => { const r = typeof id === 'string' ? dailyRun.get(id) : null; return r && r.day === dayNow() ? r : null; },
    runKeep: (id, run) => (typeof id === 'string' && run && typeof run === 'object' && typeof run.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(run.day) && Number.isInteger(run.done)
      ? inTurn(id, async () => { if (!(await load(id))) return; const st = await loadStats(id); if (st.dy && st.dy.d === run.day) return; st.dr = tidyRun(run); await saveStats(id, st); }).catch(() => {})
      : Promise.resolve()),
    dailyDone: (id, e) => (id ? record(id, 'daily', e).then((r) => (r && r.daily ? { ...r.daily, purse: r.purse } : { ranked: 0 })) : Promise.resolve(dailyKeep(e))),
    // 别的模块要用同一个库存东西时（挑战链接）
    kv,
    // 好友：谁是这个账号的好友、给别人看的名片（邀请进房间时用）
    circle: (id) => circle(id).catch(() => []),
    cardOf: (id) => cardOf(id).catch(() => null),
    warm: (id) => (typeof id === 'string' && /^[0-9a-f]{16}$/.test(id) ? loadStats(id).then(() => {}, () => {}) : Promise.resolve()),
    backend: kv.backend,
  };
}

module.exports = { createAccounts, tidyName };
