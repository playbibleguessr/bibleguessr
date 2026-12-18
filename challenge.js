// Bible Guessr · 挑战链接
//
// 单人打完一局，可以生成一个链接：朋友点开，打同样的那几节经文，打完两个人的成绩并排比较。不用同时在线。
//
// 存什么（隐私政策里写的就是这些，要改先改隐私政策）：
//   这一局的经文编号、难度、范围、限时；发起人的名字、动物、每一题的得分；
//   每个应战的人的名字、动物、每一题的得分（最多 MAX_TAKERS 个，满了以后新的不再记）。
// 不存账号、邮箱、IP。整条记录 TTL 天后自己过期。名字只当文字用（页面上用 textContent / 转义后再放进去）。
// 分数是页面自己算好报上来的（单人模式本来就在页面上算分），所以这只是朋友之间比着玩，不是排行榜。
'use strict';
const crypto = require('crypto');

const TTL = 30 * 24 * 3600;      // 一条挑战留多少秒：30 天
const MAX_VERSES = 20;
const MAX_TAKERS = 30;
const TOP = 3000;                // 一题的满分（public/bible/app.js 的 TOP）
const NAME_MAX = 14;
const CODE_RE = /^[a-z2-9]{7}$/;
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';      // 没有 i l o 0 1：抄的时候不会看错

function createChallenges({ kv, total, animals = 16, now = Date.now, log = () => {}, allowedOrigin = '' }) {
  // ---------- 限流：每个 IP 一个桶 ----------
  // make 生成链接、take 交成绩：10 分钟各 10 次、30 次；read 读一条：1 分钟 60 次
  const LIMITS = { make: [10, 600e3], take: [30, 600e3], read: [60, 60e3] };
  const buckets = new Map();
  function allow(kind, ip) {
    const [max, span] = LIMITS[kind];
    const key = `${kind}|${ip}`;
    const t = now();
    let b = buckets.get(key);
    if (!b || t - b.t >= span) { b = { n: 0, t }; buckets.set(key, b); }
    if (buckets.size > 20000) for (const [k, v] of buckets) if (t - v.t >= 600e3) buckets.delete(k);
    b.n += 1;
    return b.n <= max;
  }

  // ---------- 检查页面发来的东西 ----------
  const tidyName = (s) => (typeof s === 'string' ? Array.from(s.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202f\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, NAME_MAX).join('') : '');
  const tidyAnimal = (n) => (Number.isInteger(n) && n >= 0 && n < animals ? n : 0);
  const tidyScores = (list, n) => (Array.isArray(list) && list.length === n && list.every((x) => Number.isInteger(x) && x >= 0 && x <= TOP) ? list.slice() : null);
  function tidyIds(list) {
    if (!Array.isArray(list) || list.length < 1 || list.length > MAX_VERSES) return null;
    if (!list.every((x) => Number.isInteger(x) && x >= 0 && x < total)) return null;
    return new Set(list).size === list.length ? list.slice() : null;
  }
  const tidyCfg = (c) => {
    const src = c && typeof c === 'object' ? c : {};
    return {
      d: ['easy', 'normal', 'hard'].includes(src.d) ? src.d : 'easy',
      s: typeof src.s === 'string' && (['all', 'ot', 'nt'].includes(src.s) || (src.s.length > 1 && /^c0?1?2?3?4?5?6?7?$/.test(src.s))) ? src.s : 'all',      // c 加上选中的大类号（八类里任选几类，从小到大）
      t: Number.isInteger(src.t) && src.t > 0 && src.t <= 300 ? src.t : 0,
    };
  };
  const person = (raw, n) => {
    const sc = raw && typeof raw === 'object' ? tidyScores(raw.sc, n) : null;
    const name = raw && typeof raw === 'object' ? tidyName(raw.n) : '';
    return sc && name ? { n: name, an: tidyAnimal(raw.an), sc } : null;
  };

  const keyOf = (code) => `bg:c:${code}`;
  const newCode = () => Array.from(crypto.randomBytes(7), (b) => ALPHABET[b % ALPHABET.length]).join('');
  async function load(code) {
    if (typeof code !== 'string' || !CODE_RE.test(code)) return null;
    const raw = await kv.get(keyOf(code));
    if (!raw) return null;
    try { const rec = JSON.parse(raw); return rec && Array.isArray(rec.ids) ? rec : null; } catch { return null; }
  }
  // 页面看到的一条：发起人、应战的人（按总分从高到低）、这一局的设置
  const sum = (sc) => sc.reduce((a, b) => a + b, 0);
  const view = (code, rec) => ({ c: code, ids: rec.ids, cfg: rec.cfg, by: rec.by, rs: [...rec.rs].sort((a, b) => sum(b.sc) - sum(a.sc)), full: rec.rs.length >= MAX_TAKERS });

  // 同一条挑战的两次改动排着队来，后一个读到的是前一个写完的
  const lines = new Map();
  function inTurn(code, job) {
    const run = (lines.get(code) || Promise.resolve()).then(job, job);
    const tail = run.catch(() => {});
    lines.set(code, tail);
    tail.then(() => { if (lines.get(code) === tail) lines.delete(code); });
    return run;
  }

  async function make(raw, ip) {
    if (!allow('make', ip)) return { status: 429, body: { error: 'slow' } };
    const ids = tidyIds(raw && raw.ids);
    const by = ids ? person(raw.by, ids.length) : null;
    if (!ids || !by) return { status: 400, body: { error: 'bad' } };
    const rec = { v: 1, at: now(), ids, cfg: tidyCfg(raw.cfg), by, rs: [] };
    for (let tries = 0; tries < 5; tries++) {
      const code = newCode();
      if (await kv.get(keyOf(code))) continue;
      await kv.set(keyOf(code), JSON.stringify(rec), TTL);
      return { status: 200, body: view(code, rec) };
    }
    return { status: 503, body: { error: 'busy' } };
  }
  async function read(code, ip) {
    if (!allow('read', ip)) return { status: 429, body: { error: 'slow' } };
    const rec = await load(code);
    return rec ? { status: 200, body: view(code, rec) } : { status: 404, body: { error: 'gone' } };
  }
  // 应战的人交成绩。一条挑战最多记 MAX_TAKERS 个；满了以后照样把现在的记录发回去，只是不再多记
  async function take(raw, ip) {
    if (!allow('take', ip)) return { status: 429, body: { error: 'slow' } };
    const code = raw && raw.c;
    if (typeof code !== 'string' || !CODE_RE.test(code)) return { status: 400, body: { error: 'bad' } };
    return inTurn(code, async () => {
      const rec = await load(code);
      if (!rec) return { status: 404, body: { error: 'gone' } };
      const who = person(raw.me, rec.ids.length);
      if (!who) return { status: 400, body: { error: 'bad' } };
      if (rec.rs.length < MAX_TAKERS) {
        rec.rs.push(who);
        // 过期的日子不往后推：从发起那天算起 TTL 秒
        const left = Math.max(60, Math.round(TTL - (now() - (rec.at || now())) / 1000));
        await kv.set(keyOf(code), JSON.stringify(rec), left);
      }
      return { status: 200, body: view(code, rec) };
    });
  }

  // ---------- HTTP ----------
  // GET /bible/challenge?c=CODE · POST /bible/challenge（生成）· POST /bible/challenge/result（交成绩）
  // POST 只收本网站页面发来的（看 Origin），正文是最多 4 KB 的 JSON
  function handle(req, url, send, ip) {
    const json = (status, body) => send(status, 'application/json; charset=utf-8', JSON.stringify(body), { 'Cache-Control': 'no-store' });
    const fail = (e) => { log(`挑战链接：${e && e.message ? e.message : e}`); json(503, { error: 'busy' }); };
    if (req.method === 'GET' && url.pathname === '/bible/challenge') {
      read(url.searchParams.get('c') || '', ip).then((r) => json(r.status, r.body), fail);
      return true;
    }
    if (req.method !== 'POST' || (url.pathname !== '/bible/challenge' && url.pathname !== '/bible/challenge/result')) return false;
    const origin = req.headers.origin;
    try {
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (!origin || (new URL(origin).host !== host && origin !== allowedOrigin)) { json(403, { error: 'origin' }); return true; }
    } catch { json(403, { error: 'origin' }); return true; }
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) { json(415, { error: 'type' }); return true; }
    let size = 0, done = false;
    const parts = [];
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > 4096) { done = true; json(413, { error: 'big' }); req.destroy(); return; }
      parts.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      let raw = null;
      try { raw = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { json(400, { error: 'bad' }); return; }
      (url.pathname === '/bible/challenge' ? make(raw, ip) : take(raw, ip)).then((r) => json(r.status, r.body), fail);
    });
    req.on('error', () => { done = true; });
    return true;
  }

  return { handle, make, read, take, TTL, MAX_TAKERS, MAX_VERSES };
}

module.exports = { createChallenges };
