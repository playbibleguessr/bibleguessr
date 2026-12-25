// Bible Guessr ·「冠军之路」的数值：一路挑战 16 位动物拳手，一个比一个强，每位只出自己那一段的经文。
// 每一场是一对一：玩家对一个电脑拳手，规矩和大乱斗一样（出题、判命中、算伤害、技能都在 brawl.js）。
//
//   an      对手是哪只小动物（public/bible/brawl.js 里 FIGHTERS 的第几个，从 0 数）
//   books   出题范围：从第几卷到第几卷（从 0 数，两头都算）。0 创世记 … 38 玛拉基书 · 39 马太福音 … 65 启示录
//   d       经文难度（easy / normal / hard）
// 对手的血、命中率、出拳快慢、放不放技能，都按第几关从 first 到 last 匀着变（见 stageOf），想调就改这两头。
// 关卡的名字、称号在页面上（public/bible/road.js），两边的关数要一样。
'use strict';

const STAGES = [
  { an: 3, books: [39, 42], d: 'easy' },       // 1  仓鼠 · 福音书
  { an: 9, books: [17, 21], d: 'easy' },       // 2  小羊 · 诗歌智慧书
  { an: 7, books: [0, 4], d: 'easy' },         // 3  鸭子 · 律法书
  { an: 13, books: [44, 56], d: 'easy' },      // 4  小猪 · 保罗书信
  { an: 0, books: [5, 9], d: 'easy' },         // 5  柯基 · 历史书（上）约书亚记到撒母耳记下
  { an: 6, books: [10, 16], d: 'normal' },     // 6  青蛙 · 历史书（下）列王纪到以斯帖记
  { an: 2, books: [57, 65], d: 'normal' },     // 7  兔子 · 普通书信和启示录
  { an: 12, books: [22, 26], d: 'normal' },    // 8  考拉 · 大先知书
  { an: 14, books: [27, 38], d: 'normal' },    // 9  水獭 · 小先知书
  { an: 4, books: [39, 65], d: 'normal' },     // 10 企鹅 · 新约全书
  { an: 10, books: [0, 16], d: 'normal' },     // 11 狐狸 · 律法书和历史书
  { an: 1, books: [17, 38], d: 'hard' },       // 12 猫 · 诗歌智慧书和先知书
  { an: 15, books: [0, 38], d: 'hard' },       // 13 刺猬 · 旧约全书
  { an: 5, books: [39, 65], d: 'hard' },       // 14 熊猫 · 新约全书（难）
  { an: 11, books: [22, 38], d: 'hard' },      // 15 浣熊 · 先知书（难）
  { an: 8, books: [0, 65], d: 'hard' },        // 16 狮子 · 冠军战：整本圣经
];

const first = { hp: 1200, heavy: 0.05, hit: 0.15, miss: 0.45, cast: 0, from: 0.5, to: 0.95 };
const last = { hp: 3300, heavy: 0.4, hit: 0.35, miss: 0.08, cast: 0.6, from: 0.2, to: 0.6 };
const mix = (k, a, b) => a + (b - a) * (k / (STAGES.length - 1));
const r2 = (v) => Math.round(v * 100) / 100;

// 第 k 关（从 0 数）的全部设置
function stageOf(k) {
  const s = STAGES[k];
  if (!s) return null;
  const heavy = r2(mix(k, first.heavy, last.heavy));
  const hit = r2(mix(k, first.hit, last.hit));
  const miss = r2(mix(k, first.miss, last.miss));
  return {
    ...s,
    hp: Math.round(mix(k, first.hp, last.hp) / 100) * 100,                     // 对手的血（2026-12-21 跟着伤害和默认血量放大：以前 60–160，现在 1200–3300）
    odds: { heavy, hit, graze: r2(Math.max(0, 1 - heavy - hit - miss)), miss },     // 对手每回合抽到哪一档
    cast: k < 3 ? 0 : r2(mix(k, first.cast, last.cast)),                        // 对手蓝够了以后每回合放技能的机会（前三关不放）
    pace: [r2(mix(k, first.from, last.from)), r2(mix(k, first.to, last.to))],   // 对手在回合的哪一段时间里出拳（越早越重）
  };
}

module.exports = {
  hp: 2100,          // 玩家的血（以前是 100；2026-12-21 跟着放大，和默认 3000 血的比例不变）
  seconds: 25,       // 每回合几秒
  stages: STAGES.length,
  stageOf,
  // 第一次打赢一关给的金币：base + step × 第几关（从 0 数）；打赢冠军战再加 crown
  // （2026-12-25 用户要各个模式都多给一些：以前是 20 + 5 × 关，冠军战再加 100）
  coins: { base: 50, step: 10, crown: 300 },
};
