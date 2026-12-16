// ---------- 主菜单上的邮箱：玩家写给站长的意见（2026-12-15） ----------
// 页面 POST /bible/mail，内容是 JSON：{ text, reply, lang, website }
//   text     写的话，2 到 MAX_TEXT 个字
//   reply    想要回复时留的邮箱（可以不留），最多 MAX_REPLY 个字，得像个邮箱
//   lang     'zh' 或 'en'
//   website  给机器人的陷阱：页面上看不见这一栏，真人不会填；填了就假装收下、其实丢掉
// 收下的信：
//   1. 用 Resend 发到站长的收件箱（填了 RESEND_API_KEY、MAIL_FROM、MAIL_TO 三个环境变量才会发）
//   2. 同时在 DATA_DIR/mailbox.jsonl 里记一行（Render 免费版的磁盘重启就清空，所以这只是备份，收件箱才是正本）
//   3. 两样都没配好时，至少在服务器日志里打一行，信不会悄悄丢掉
// 防滥用：每个 IP 每 10 分钟最多 3 封、每天最多 10 封；整个网站每天最多 MAX_PER_DAY 封（UTC 零点重置）。
// IP 只在内存里用来数次数，不写进信里，也不存盘。
// 信的内容一律当纯文字处理：发出去的邮件是 text，不是 HTML。

const fs = require('fs');
const path = require('path');

const MAX_TEXT = 1000;
const MAX_REPLY = 120;
const PER_IP_10MIN = 3;
const PER_IP_DAY = 10;
const MAX_PER_DAY = Number(process.env.MAIL_PER_DAY) || 200;
const EMAIL_RE = /^[^\s@<>"',;:()[\]\\]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/;

// 去掉看不见的控制字符（换行和制表符留着），首尾空白去掉
const clean = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‏‪-‮⁦-⁩]/g, '').replace(/\r\n?/g, '\n').trim();

function createMailbox({ dataDir, resendKey = '', from = '', to = '', log = console.log, now = Date.now, send = null } = {}) {
  const file = path.join(dataDir, 'mailbox.jsonl');
  const perIp = new Map();      // ip -> [time, time, ...]（最近一天的）
  let day = '', today = 0;
  const canEmail = !!(resendKey && from && to);
  if (!canEmail) log('邮箱：没有配好 RESEND_API_KEY / MAIL_FROM / MAIL_TO，玩家写的信只会记在日志和磁盘里，不会发到收件箱');

  // 每分钟清一次一天以前的记录
  setInterval(() => {
    const cut = now() - 86400000;
    for (const [ip, list] of perIp) {
      const keep = list.filter((t) => t > cut);
      if (keep.length) perIp.set(ip, keep); else perIp.delete(ip);
    }
  }, 60000).unref();

  function allowed(ip) {
    const t = now();
    const d = new Date(t).toISOString().slice(0, 10);
    if (d !== day) { day = d; today = 0; }
    if (today >= MAX_PER_DAY) return false;
    const list = (perIp.get(ip) || []).filter((x) => x > t - 86400000);
    if (list.length >= PER_IP_DAY || list.filter((x) => x > t - 600000).length >= PER_IP_10MIN) { perIp.set(ip, list); return false; }
    list.push(t);
    perIp.set(ip, list);
    today += 1;
    return true;
  }

  async function email(letter) {
    const head = letter.text.replace(/\s+/g, ' ').slice(0, 40);
    const body = [
      `${letter.lang === 'zh' ? '中文' : 'English'} · ${letter.at}`,
      letter.reply ? `Reply to: ${letter.reply}` : 'No reply address',
      '',
      letter.text,
    ].join('\n');
    const msg = { from, to: [to], subject: `Bible Guessr 意见 · ${head}`, text: body };
    if (letter.reply) msg.reply_to = letter.reply;
    if (send) return send(msg);
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'content-type': 'application/json' },
      body: JSON.stringify(msg),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const why = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${why.slice(0, 160)}`);
    }
  }

  // 返回 { status, body }：200 收下 / 400 内容不对 / 429 太频繁 / 502 发不出去（请玩家稍后再试）
  async function take(raw, ip) {
    if (!raw || typeof raw !== 'object') return { status: 400, body: { error: 'bad' } };
    if (typeof raw.website === 'string' && raw.website.trim()) return { status: 200, body: { ok: true } };      // 机器人：假装收下
    const text = typeof raw.text === 'string' ? clean(raw.text) : '';
    const reply = typeof raw.reply === 'string' ? clean(raw.reply) : '';
    const lang = raw.lang === 'zh' ? 'zh' : 'en';
    if ([...text].length < 2 || [...text].length > MAX_TEXT) return { status: 400, body: { error: 'text' } };
    if (reply && (reply.length > MAX_REPLY || !EMAIL_RE.test(reply))) return { status: 400, body: { error: 'reply' } };
    if (!allowed(ip || '?')) return { status: 429, body: { error: 'busy' } };
    const letter = { at: new Date(now()).toISOString(), lang, reply, text };
    fs.appendFile(file, JSON.stringify(letter) + '\n', (err) => { if (err) log(`邮箱：写不进 ${file}：${err.message}`); });
    if (!canEmail) {
      log(`邮箱：收到一封信（${lang}，${[...text].length} 字${reply ? '，留了回复邮箱' : ''}），没有配好发信，只记在 ${file}`);
      return { status: 200, body: { ok: true } };
    }
    try {
      await email(letter);
      return { status: 200, body: { ok: true } };
    } catch (e) {
      log(`邮箱：发信失败：${e.message}（信已记在 ${file}）`);
      return { status: 502, body: { error: 'send' } };
    }
  }

  return { take, canEmail };
}

module.exports = { createMailbox, MAX_TEXT, MAX_REPLY };
