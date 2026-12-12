// The parts of Outlier that are rules rather than screens: the six tiers and what they score, the question
// bank the server writes into the page, and asking the judge about one answer.
import { ask } from '/outlier/net.js';

// How rare an answer is. The judge gives a tier from 1 to 6 (0 = the answer does not count).
export const TIERS = [
  null,
  { zh: '人人都说', en: 'Obvious', pts: 10 },
  { zh: '常见', en: 'Common', pts: 20 },
  { zh: '少见', en: 'Uncommon', pts: 35 },
  { zh: '冷门', en: 'Rare', pts: 55 },
  { zh: '偏门', en: 'Obscure', pts: 80 },
  { zh: '离群', en: 'Outlier', pts: 100 },
];
export const TOP = TIERS[6].pts;
// a Bible question scores double (its "multiplier" in the bank)
export const pointsFor = (q, tier) => (TIERS[tier] ? TIERS[tier].pts * q.multiplier : 0);

export const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : (JSON.parse(v) ?? fallback); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};
// two spellings of one answer: case, width, spaces and punctuation do not count
export const normalize = (s) => String(s || '').normalize('NFKC').toLowerCase().trim().replace(/[\s\p{P}\p{S}]+/gu, '');
export const cleanText = (s, n = 40) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// ---------- the question bank ----------
// The server puts { questions: [...] } into <script id="bank"> (see fillPage in server.js). Each question:
// id, prompt (Chinese), en (English; missing for the ones that only work in Chinese), category ('圣经' or
// none), multiplier.
export const BIBLE = '圣经';
export const SETS = ['all', `only:${BIBLE}`, `no:${BIBLE}`];     // the values the old game saved; kept
let BANK = [];
let BY_ID = new Map();
export function loadBank() {
  try {
    const raw = JSON.parse(document.getElementById('bank').textContent);
    BANK = (Array.isArray(raw) ? raw : raw.questions).map((q, i) => ({
      id: String(q.id || `q${i + 1}`),
      prompt: String(q.prompt),
      en: q.en ? String(q.en) : '',
      category: q.category ? String(q.category) : '',
      multiplier: Math.min(3, Math.max(1, Number(q.multiplier) || 1)),
    }));
  } catch { BANK = []; }
  BY_ID = new Map(BANK.map((q) => [q.id, q]));
  return BANK.length;
}
export const questionById = (id) => BY_ID.get(String(id)) || null;
export const hasBible = () => BANK.some((q) => q.category === BIBLE);
// The questions of one set. `needEn`: only the ones that have an English version (an English game, or a room
// with an English speaker in it).
export function poolOf(set, needEn = false) {
  const [mode, cat] = String(set || 'all').split(':');
  let list = BANK;
  if (mode === 'only') list = BANK.filter((q) => q.category === cat);
  else if (mode === 'no') list = BANK.filter((q) => q.category !== cat);
  if (needEn) { const en = list.filter((q) => q.en); if (en.length) list = en; }
  return list;
}

// ---------- the judge ----------
// Verdicts are kept in this browser (the same key and shape as before the redesign), so the same answer to the
// same question always gets the same verdict and costs nothing the second time. The server keeps its own
// record for everyone as well.
const CACHE_KEY = 'lengmen-ai-judged-v4';
const MODE = 'quick';
const cache = store.get(CACHE_KEY, {}) || {};
function remember(key, j) {
  cache[key] = j;
  const keys = Object.keys(cache);
  if (keys.length > 600) keys.slice(0, keys.length - 600).forEach((k) => delete cache[k]);
  store.set(CACHE_KEY, cache);
}

// what the server sent, checked and cut to size; null if it is not a verdict
function clean(d, raw) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const valid = d.valid === true || d.valid === 'true';
  let tier = Math.round(Number(d.tier));
  if (valid && !(tier >= 1 && tier <= 6)) return null;
  if (!valid) tier = 0;
  const name = cleanText(d.name, 40) || raw;
  const reason = cleanText(d.reason, 80);
  const others = (Array.isArray(d.others) ? d.others : [])
    .map((o) => ({ text: cleanText((o && o.text) ?? o, 40), tier: Math.round(Number(o && o.tier)), alt: cleanText(o && (o.text_en ?? o.text_zh), 40) }))
    .filter((o) => o.text && o.tier >= 1 && o.tier <= 6)
    .slice(0, 4);
  const j = { valid, tier, name, reason, others };
  // the same verdict for someone reading the other language
  const altName = cleanText(d.name_en ?? d.name_zh, 40);
  const altReason = cleanText(d.reason_en ?? d.reason_zh, 80);
  if (altName || altReason) j.alt = { name: altName || name, reason: altReason };
  return j;
}

// The language an answer is judged in: Chinese if it has Chinese in it, otherwise the player's own.
export const answerLang = (text, lang) => (/\p{Script=Han}/u.test(text) ? 'zh' : lang === 'en' ? 'en' : 'zh');

// Judge one answer. Resolves to { ok: true, valid, tier, name, reason, others, alt?, lang, cached? } or
// { ok: false, code }. Codes: rate_limited (the server allows 2 at a time per connection and 40 a minute per
// address), refused, sampling_disabled (no key on the server), unavailable / upstream_error (try again).
export async function judge(q, raw, lang) {
  const text = cleanText(raw, 40);
  const useLang = lang === 'en' && q.en ? 'en' : 'zh';
  const key = `${q.id}|${useLang}|${MODE}|${normalize(text)}`;
  if (cache[key] && typeof cache[key] === 'object') return { ok: true, ...cache[key], lang: useLang, cached: true };
  const res = await ask('sample', { kind: 'one', qid: q.id, lang: useLang, answer: text, mode: MODE }, 60000);
  if (!res || !res.ok) return { ok: false, code: (res && res.code) || 'upstream_error' };
  const j = clean(res.data, text);
  if (!j) return { ok: false, code: 'invalid_json' };
  remember(key, j);
  return { ok: true, ...j, lang: useLang };
}
// A verdict's name and comment as someone reading `lang` should see them.
export const nameIn = (j, lang) => (j.lang === lang || !j.alt ? j.name : j.alt.name || j.name);
export const reasonIn = (j, lang) => (j.lang === lang || !j.alt ? j.reason : j.alt.reason || j.reason);
export const otherIn = (o, judgedIn, lang) => (judgedIn === lang || !o.alt ? o.text : o.alt);
