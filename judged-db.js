// 判过的答案数据库：所有玩家共用。一个答案第一次出现时问 Claude，结果记在这里；以后同一道题里
// 再有人写同样的答案，直接从这里拿，不再花钱。
//
// 记录放在三个地方：
//   1. 内存：判分时只查内存，所以命中的答案立刻就有结果。
//   2. 文件：DATA_DIR 里的 judged-v3.jsonl，每判一个新答案追加一行。服务器所在的磁盘不会被清空时
//      （自己的电脑；Render 付费实例挂了磁盘，并把 DATA_DIR 设成磁盘的路径），这一份就够了。
//   3. Upstash Redis（可选）：Render 的免费实例每次休眠、重启、重新部署都会把文件清空，记录得放到外面。
//      在 Render 的环境变量里填上 UPSTASH_REDIS_REST_URL 和 UPSTASH_REDIS_REST_TOKEN 就会启用：
//      每道题一个 hash，哪道题第一次被答到，就把那道题的记录读回内存；每判一个新答案就写进去。
//
// 文件名和 Upstash 里的名字都带版本号（v3）：判分标准变了就换一个号，旧记录不再沿用。
'use strict';

const fs = require('fs');
const path = require('path');

function createJudgedDb({ version = 'v3', dataDir, restUrl = '', restToken = '', readOnly = false, log = console.log } = {}) {
  const file = path.join(dataDir, `judged-${version}.jsonl`);
  const remote = restUrl && restToken ? { url: restUrl.replace(/\/$/, ''), token: restToken } : null;
  const groups = new Map();     // 题号|语言 -> Map(答案 -> 记录)
  const fetched = new Map();    // 题号|语言 -> 从 Upstash 读这道题的 Promise（每道题只读一次）
  const waiting = [];           // 还没成功写到 Upstash 的记录：[hash 名, 答案, JSON]
  const stats = { records: 0, hits: 0, asked: 0, fromFile: 0, fromRemote: 0, remoteErrors: 0, lastError: '' };

  const groupOf = (g) => { let m = groups.get(g); if (!m) { m = new Map(); groups.set(g, m); } return m; };
  const hashName = (g) => `outlier:judged:${version}:${g}`;
  const good = (rec) => rec && typeof rec === 'object' && rec.v && typeof rec.v.valid === 'boolean' && typeof rec.v.name === 'string';
  function keep(g, ans, rec) {
    const m = groupOf(g);
    if (!m.has(ans)) stats.records += 1;
    m.set(ans, rec);
  }

  // ---------- 文件 ----------
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const [g, ans, rec] = JSON.parse(line);
        if (typeof g === 'string' && typeof ans === 'string' && good(rec)) { keep(g, ans, rec); stats.fromFile += 1; }
      } catch { /* 半行（上次写到一半就停了）：跳过 */ }
    }
  } catch { /* 第一次启动，还没有文件 */ }
  let fileOk = true;
  function appendFile(g, ans, rec) {
    if (readOnly || !fileOk) return;
    fs.appendFile(file, JSON.stringify([g, ans, rec]) + '\n', (err) => {
      if (err && fileOk) { fileOk = false; log(`判过的答案写不进文件 ${file}：${err.message}（只留在内存${remote ? '和 Upstash' : ''}里）`); }
    });
  }

  // ---------- Upstash（REST）----------
  // 一条命令：POST 一个 JSON 数组，回 { result } 或 { error }
  async function redis(command) {
    const res = await fetch(remote.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${remote.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(command),
      signal: AbortSignal.timeout(8000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.error) throw new Error(body && body.error ? String(body.error).slice(0, 120) : `HTTP ${res.status}`);
    return body.result;
  }
  function remoteFailed(what, e) {
    stats.remoteErrors += 1;
    stats.lastError = `${what}：${e.message}`;
    if (stats.remoteErrors <= 3 || stats.remoteErrors % 50 === 0) log(`Upstash ${what}失败（第 ${stats.remoteErrors} 次）：${e.message}`);
  }
  // 这道题以前判过的答案，从 Upstash 读回内存。读不到也不要紧：当作没判过，照常问 Claude。
  function load(g) {
    if (!remote) return Promise.resolve();
    let job = fetched.get(g);
    if (!job) {
      job = redis(['HGETALL', hashName(g)]).then((result) => {
        // 回来的是 [答案, 记录, 答案, 记录, ...]；万一是 { 答案: 记录 } 也认
        const pairs = Array.isArray(result) ? result : result && typeof result === 'object' ? Object.entries(result).flat() : [];
        const have = groupOf(g);
        for (let k = 0; k + 1 < pairs.length; k += 2) {
          const ans = String(pairs[k]);
          let rec = pairs[k + 1];
          try { if (typeof rec === 'string') rec = JSON.parse(rec); } catch { continue; }
          if (good(rec) && !have.has(ans)) { keep(g, ans, rec); stats.fromRemote += 1; }
        }
        // 文件里有、Upstash 里没有的（比如刚接上 Upstash），补写过去
        const there = new Set();
        for (let k = 0; k < pairs.length; k += 2) there.add(String(pairs[k]));
        for (const [ans, rec] of have) if (!there.has(ans)) pushRemote(g, ans, rec);
      }).catch((e) => {
        remoteFailed('读取', e);
        setTimeout(() => fetched.delete(g), 60000).unref();   // 一分钟后这道题可以再试
      });
      fetched.set(g, job);
    }
    return job;
  }
  let flushing = false;
  async function flush() {
    if (flushing || !remote || readOnly) return;
    flushing = true;
    while (waiting.length) {
      const [name, ans, json] = waiting[0];
      try { await redis(['HSET', name, ans, json]); waiting.shift(); } catch (e) { remoteFailed('写入', e); break; }
    }
    flushing = false;
    if (waiting.length) setTimeout(flush, 30000).unref();   // 没写完的过半分钟再试
  }
  function pushRemote(g, ans, rec) {
    if (!remote || readOnly) return;
    if (waiting.length > 5000) waiting.shift();
    waiting.push([hashName(g), ans, JSON.stringify(rec)]);
    flush();
  }

  return {
    // 判这道题之前先调一次（接了 Upstash 时把这道题的记录读回来；没接就立刻返回）
    load,
    get(g, ans) { return (groups.get(g) || new Map()).get(ans) || null; },
    countHits(n = 1) { stats.hits += n; },
    put(g, ans, rec) {
      if (!good(rec)) return;
      keep(g, ans, rec);
      appendFile(g, ans, rec);
      pushRemote(g, ans, rec);
    },
    countAsked(n = 1) { stats.asked += n; },
    stats: () => ({ ...stats, backend: remote ? 'upstash + file' : 'file', file, waiting: waiting.length }),
  };
}

module.exports = { createJudgedDb };
