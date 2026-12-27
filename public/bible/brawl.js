// BibleGuessr · the brawl: everyone picks a little animal in boxing gloves and steps into the ring. A verse comes
// up on the big screen over it; you say where it is from and tap the rival your punch is for, and the closer and
// the quicker you were, the harder it lands. The last one standing wins.
//
// The server runs the game (site/brawl.js: the verse, the clock, who hit whom and for how much; the numbers are
// in site/brawl-config.js). This file only shows it and sends what the player does:
//   bw:answer  book, chapter, verse, and whom to punch      bw:aim    whom I have tapped
//   bw:skill   one of the four skills                       bw:sync   "what is going on?" (after a dropped line)
// and it is told, on the room's 'bw' topic: begin, round, in, fx, result, stop (see on() below).
//
// The look is in brawl.css. The fighters, the ring, the hall and the screen's case are pictures (img/boxer-*.png,
// ring.png, hall.webp, jumbo.png); what moves in the hall is drawn by js/life.js.
import { createRod } from '/bible/rod.js';
import { createPicker } from '/bible/pick.js';
import { createTape } from '/bible/tape.js';
import { skillOf, keycap, keyLabel, codeOf, usingKeys } from '/bible/keys.js';
import { sound, haptic, icon, toast, medal, champBadge } from '/js/arcade.js';
import { setFighters, wearKey, dressed, hatOf, PAD_X, PAD_T } from '/bible/wardrobe.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let reduced = calm.matches;
calm.addEventListener('change', () => { reduced = calm.matches; });
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const buzz = (kind) => { if (!navigator.userActivation || navigator.userActivation.hasBeenActive) haptic(kind); };

// ---------- the fighters ----------
// Sixteen little animals in red gloves, two pictures each: standing (img/boxer-<key>.png) and throwing a punch
// (img/punch-<key>.png). w and h are the standing picture's size, all cut at one scale so a lion stays bigger than a
// frog; cx is where the animal's weight is across its picture (0..1: the gloves reach out in front, so it is rarely
// the middle), and it is that point that stands on a fighter's spot. pw, ph and pcx are the same three for the
// punch: the two pictures are hung by the same point, so the body stays where it is and only the arm goes out.
// A fighter faces right as drawn: the ring turns round the ones that stand on its right side (brawl.css).
// To add an animal: its two pictures, one more entry here, and `animals` in site/brawl-config.js to match. The
// first eight keep their places: a browser remembers its player's animal by number.
export const FIGHTERS = [
  { key: 'corgi', w: 201, h: 264, cx: 0.474, pw: 225, ph: 263, pcx: 0.438 }, { key: 'cat', w: 222, h: 243, cx: 0.499, pw: 229, ph: 246, pcx: 0.448 },
  { key: 'rabbit', w: 201, h: 272, cx: 0.459, pw: 229, ph: 263, pcx: 0.436 }, { key: 'hamster', w: 197, h: 230, cx: 0.449, pw: 213, ph: 234, pcx: 0.421 },
  { key: 'penguin', w: 209, h: 234, cx: 0.455, pw: 229, ph: 238, pcx: 0.426 }, { key: 'panda', w: 210, h: 251, cx: 0.461, pw: 232, ph: 254, pcx: 0.425 },
  { key: 'frog', w: 205, h: 217, cx: 0.432, pw: 223, ph: 221, pcx: 0.403 }, { key: 'duck', w: 210, h: 234, cx: 0.477, pw: 220, ph: 238, pcx: 0.457 },
  { key: 'lion', w: 221, h: 260, cx: 0.49, pw: 279, ph: 258, pcx: 0.503 }, { key: 'lamb', w: 199, h: 247, cx: 0.46, pw: 211, ph: 245, pcx: 0.437 },
  { key: 'fox', w: 225, h: 255, cx: 0.483, pw: 246, ph: 254, pcx: 0.448 }, { key: 'raccoon', w: 221, h: 235, cx: 0.485, pw: 235, ph: 237, pcx: 0.463 },
  { key: 'koala', w: 204, h: 252, cx: 0.446, pw: 228, ph: 250, pcx: 0.404 }, { key: 'pig', w: 216, h: 244, cx: 0.484, pw: 241, ph: 242, pcx: 0.445 },
  { key: 'otter', w: 225, h: 235, cx: 0.475, pw: 242, ph: 233, pcx: 0.44 }, { key: 'hedgehog', w: 221, h: 239, cx: 0.444, pw: 233, ph: 238, pcx: 0.421 },
];
const F_UNIT = 12;      // picture pixels to one --f, the length a fighter is sized by (brawl.css)
setFighters(FIGHTERS);
// `punch`: also hang the punch picture (only where the animal will throw one: in the ring).
// `wear`: what it has on, { fit: 'fit3' } (an outfit; wardrobe.js). A dressed animal's pictures are bigger than its
// own (room for a cape and a hat): --gx and --gy say by how much, and a picture that has been swapped for the
// dressed one is marked .gear (brawl.css). Until it has been fetched the plain one shows.
export function fighterHTML(an, cls = '', punch = false, wear = null) {
  const n = FIGHTERS.length;
  const k = ((Number(an) % n) + n) % n;
  const f = FIGHTERS[k];
  const key = wearKey(wear);
  const s = key ? dressed(k, 's', key) : null;
  const p = key && punch ? dressed(k, 'p', key) : null;
  const hit = punch ? `<img class="hit${p ? ' gear' : ''}"${key ? ' data-pose="p"' : ''} src="${p || `/img/punch-${f.key}.png?v=3`}" alt="" width="${f.pw}" height="${f.ph}" draggable="false">` : '';
  const vars = (punch ? `;--pw:${(f.pw / f.w).toFixed(4)};--ph:${(f.ph / f.h).toFixed(4)};--pcx:${f.pcx}` : '') + (key ? `;--gx:${(PAD_X / f.w).toFixed(4)};--gy:${(PAD_T / f.h).toFixed(4)};--hat:${(hatOf(k, key) / f.h).toFixed(4)}` : '');
  return `<span class="fighter${cls ? ' ' + cls : ''}"${key ? ` data-wear="${key}" data-an="${k}"` : ''} style="--w:${(f.w / F_UNIT).toFixed(2)};--h:${(f.h / F_UNIT).toFixed(2)};--cx:${f.cx}${vars}"><img${s ? ' class="gear"' : ''}${key ? ' data-pose="s"' : ''} src="${s || `/img/boxer-${f.key}.png?v=3`}" alt="" width="${f.w}" height="${f.h}" draggable="false">${hit}</span>`;
}

// The verse on the big screen is never cut by the screen's frame. It is set as large as the glass allows: a short
// one in big letters, a long one smaller (SAY_SIZES). One that will not go in even at the smallest of those has the
// screen let down for it: the spot is marked .deep and told how tall to be (--say-h), and the stylesheet makes it
// so for as long as the verse is up. It is let down only as far as the fighters' heads at first, in letters no
// smaller than 12 (SAY_DEEP), and over the ring itself, as little as will do, only for a verse too long even for
// that (the longest ones, on a low screen: SAY_LAST, down to 10 on the smallest phone). What will not go in even so
// scrolls. `box` is the .say, with the whole
// verse laid out in it (what is not yet written is only unseen), so the size is settled once and does not change
// as it is typed.
const SAY_SIZES = [48, 42, 36, 30, 24, 21, 18, 16, 14];
const SAY_DEEP = [16, 14, 12];
const SAY_LAST = [12, 11, 10];
export function fitSay(box) {
  if (!box || !box.clientHeight) return;
  const spot = box.closest('.jumbo-spot');
  if (spot) { spot.classList.remove('deep'); spot.style.removeProperty('--say-h'); }
  box.style.overflowY = 'hidden';      // measured without a scroll bar, and one that fits to within a pixel gets none
  // how much taller the glass would have to be for the verse at this size: 0 when it fits as it is
  const lack = (px) => { box.style.fontSize = `${px}px`; return box.scrollWidth > box.clientWidth + 1 ? Infinity : Math.max(0, box.scrollHeight - box.clientHeight - 1); };
  if (SAY_SIZES.some((px) => !lack(px))) return;
  const hall = spot && spot.parentElement;
  if (hall) {
    const at = spot.getBoundingClientRect(), foot = hall.getBoundingClientRect().bottom;
    const heads = Math.min(foot, ...[...hall.querySelectorAll('.ft')].map((f) => f.getBoundingClientRect().top));
    const drop = (px, room) => {
      const need = lack(px);
      if (need && need > room) return false;
      if (need) { spot.style.setProperty('--say-h', `${Math.ceil(at.height + need + 1)}px`); spot.classList.add('deep'); }
      return true;
    };
    if (SAY_DEEP.some((px) => drop(px, heads - 3 - at.bottom)) || SAY_LAST.some((px) => drop(px, foot - 3 - at.bottom))) return;
  }
  box.style.fontSize = '10px';
  box.style.overflowY = '';      // too long even so: this one scrolls
}

// the skills' icons, 12 x 12 like the site's others
const PIX = {
  fist: ['............', '....#####...', '...#######..', '..#########.', '.##########.', '.###.######.', '.###.######.', '..##.#####..', '...#######..', '............', '...#######..', '...#######..'],
  babel: ['............', '........#...', '.........#..', '.##########.', '.........#..', '........#...', '...#........', '..#.........', '.##########.', '..#.........', '...#........', '............'],
  book: ['............', '.####..####.', '#....##....#', '#.##.##.##.#', '#....##....#', '#.##.##.##.#', '#....##....#', '#.##.##.##.#', '#....##....#', '.####..####.', '.....##.....', '............'],
  blank: ['............', '............', '....####....', '....#..#....', '#####..#####', '#...#..#...#', '#...#..#...#', '#####..#####', '....#..#....', '....####....', '............', '............'],
  dark: ['............', '..##....##..', '..##....##..', '.##########.', '.##########.', '.##########.', '..########..', '...######...', '....####....', '.....##.....', '.....##.....', '.....##.....'],
  compass: ['.....#......', '.....#......', '....###.....', '....###.....', '...#####....', '###########.', '...#####....', '....###.....', '....###.....', '.....#......', '.....#......', '............'],
  left: ['............', '........##..', '......####..', '....######..', '..########..', '##########..', '##########..', '..########..', '....######..', '......####..', '........##..', '............'],
};
// All six skills have a drawn picture (img/sk-*.png; the Iron Fist's glove and Babel's tower came on 2026-12-13,
// Trace's brass compass, W71, on 2026-12-22). The squares above are what is shown for a name with no picture: the
// arrow (and the old compass squares, kept as a fallback).
// (The Reroll of 2026-12-19 was taken out on 2026-12-20; its picture, img/sk-swap.png, is kept but not used.)
const PIX_ART = { book: 'book', compass: 'compass', blank: 'lock', dark: 'plug', fist: 'fist', babel: 'babel' };
export function skillPix(name, size = 0) { return pix(name, size); }
function pix(name, size = 0) {
  if (PIX_ART[name]) return `<img class="pix-art" src="/img/sk-${PIX_ART[name]}.png?v=1" alt="" width="${size || 24}" height="${size || 24}" draggable="false">`;
  let out = '';
  PIX[name].forEach((row, y) => {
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
const T = {
  en: {
    round: 'Round {n}', lastRound: 'Final round', dmg: 'Damage', left: 'Standing',
    punch: 'Punch', answer: 'Answer', punched: 'Punched', answered: 'Answered', noPunch: 'No punch', waitAll: 'Waiting for other players…',
    book: 'Book', chapter: 'Chapter', verse: 'Verse', close: 'Close', ot: 'OT', nt: 'NT', ntLine: 'New Testament', rod: 'Where in the Bible',
    t_exact: 'Perfect hit', t_heavy: 'Heavy hit', t_hit: 'Hit', t_graze: 'Graze', t_miss: 'Miss', t_none: 'No punch',
    lg_name: 'Fight log', lg_cast: '{a} used {s}', lg_exact: '{a} landed a perfect hit on {b}', lg_heavy: '{a} landed a heavy hit on {b}', lg_hit: '{a} hit {b}', lg_graze: '{a} grazed {b}', lg_out: '{a} eliminated {b}', lg_ko: '{b} was knocked out',
    s_book: 'Oracle', s_compass: 'Trace', s_fist: 'Ironfist', s_blank: 'Disarm', s_babel: 'Babel', s_dark: 'Eclipse', punchFist: 'Ironfist',
    anyone: 'Random', e_cd: 'On cooldown: {n} more round', e_cds: 'On cooldown: {n} more rounds', cdLeft: 'Rounds left: {n}', e_mp: 'Not enough mana: needs {n}', e_early: 'Not available yet', e_target: 'No opponent can be affected right now',
    e_wait0: 'Available once the verse appears', e_waitHalf: 'Available once half the verse is shown', e_waitPart: 'Available once {n}% of the verse is shown', e_waitAll: 'Available once the whole verse is shown', e_waitSecs: 'Available {n}s after the verse appears', cost: '{n} Mana',
    e_closed: 'The round has ended', e_mode: 'Not available in this mode', e_net: 'Connection dropped for a moment. Try again.', e_answered: "You've already punched this round", e_ghost: 'Ghosts can only use abilities on opponents', e_used: 'Already used this round', e_pick: 'Pick a verse first', e_one: 'This match already uses a single book set', e_fist: "Trace can't be used once Ironfist is active. Use Trace first.", e_same: 'Already traced from this verse. Pick another.',
    e_dark: 'Unavailable while your verse is blacked out', e_late: 'Unavailable in the last {n}s of a round',
    dialOn: '{n} verses later', dialOn1: '1 verse later', dialBack: '{n} verses earlier', dialBack1: '1 verse earlier', dialHere: 'Exact match',
    set_0: 'Pentateuch', set_1: 'Historical Books', set_2: 'Poetry and Wisdom', set_3: 'Major Prophets', set_4: 'Minor Prophets', set_5: 'Gospels and Acts', set_6: "Paul's Letters", set_7: 'General Letters and Revelation',
    blanked: '{a} disarmed you. Use the slider this round.', darked: '{a} used Eclipse. Your verse is blacked out this round.', babeled: '{a} used Babel. Your verse is reversed this round.', aFoe: 'An opponent',
    combo: '{n} COMBO', onFire: 'ON FIRE!', fisted: 'Ironfist: guess the book only. The right book scores full points; the wrong book scores zero.', full: 'Mana ready. Lit abilities can be used.',
    ghost: "You're a ghost. Keep guessing to earn mana, and use abilities on the players still standing.",
    target: 'Target', truth: 'It was',
    watching: 'Spectating', fight: 'FIGHT!', ko: 'KO!', winner: 'WINNER!',
    again: 'Play again', waitHost: 'Waiting for the host…', leave: 'Leave room', share: 'Share result',
    f_acc: 'Accuracy', f_sec: 'Avg. time', f_book: 'Correct books', f_exact: 'Correct verses', f_s: 's', rounds: 'Rounds: {n}',
    cpu: 'CPU {n}', me: 'You', hp: 'HP', mp: 'MP',
    roundOf: 'Round {n}/{m}', score: 'Score', vsCpu: 'vs. CPU', lv_easy: 'Easy', lv_normal: 'Normal', lv_hard: 'Hard', back: 'Back', m_solo: 'Solo', bonus: 'Knockout bonus',
    m_ffa: 'Brawl', m_teams: 'Team Duel', m_royale: 'Battle Royale', team0: 'Red team', team1: 'Blue team', teamWin: '{x} wins', farOut: 'Furthest guess is eliminated', out: 'Out', road: "Champion's Road",
  },
  zh: {
    round: '第 {n} 回合', lastRound: '最后一回合', dmg: '伤害', left: '存活',
    punch: '出拳', answer: '作答', punched: '已出拳', answered: '已作答', noPunch: '未出拳', waitAll: '等待其他玩家…',
    book: '书卷', chapter: '章', verse: '节', close: '关闭', ot: '旧约', nt: '新约', ntLine: '新约', rod: '出自哪里',
    t_exact: '完美命中', t_heavy: '重击', t_hit: '命中', t_graze: '擦伤', t_miss: '未命中', t_none: '未出拳',
    lg_name: '战况', lg_cast: '{a}使用了{s}', lg_exact: '{a}完美命中{b}', lg_heavy: '{a}重击{b}', lg_hit: '{a}命中{b}', lg_graze: '{a}擦伤{b}', lg_out: '{a}淘汰了{b}', lg_ko: '{b}被击倒',
    s_book: '天启', s_compass: '寻迹', s_fist: '铁拳', s_blank: '缴械', s_babel: '巴别', s_dark: '熄灯', punchFist: '铁拳',
    anyone: '随机', e_cd: '冷却中，还需 {n} 回合', e_cds: '冷却中，还需 {n} 回合', cdLeft: '还需 {n} 回合', e_mp: '法力值不足，需要 {n}', e_early: '暂时无法使用', e_target: '当前没有可作用的对手',
    e_wait0: '经文出现后才能使用', e_waitHalf: '经文显示一半后才能使用', e_waitPart: '经文显示 {n}% 后才能使用', e_waitAll: '经文完整显示后才能使用', e_waitSecs: '经文出现 {n} 秒后才能使用', cost: '{n} 法力值',
    e_closed: '本回合已结束', e_mode: '该模式不可用', e_net: '网络出现波动，请重试', e_answered: '本回合已出拳', e_ghost: '幽灵只能对对手使用技能', e_used: '本回合已使用', e_pick: '请先选定一节经文', e_one: '本局已限定此分类', e_fist: '铁拳生效后无法使用寻迹，请先使用寻迹', e_same: '已从这一节寻迹，请换一节',
    e_dark: '经文被熄灯遮蔽时无法使用', e_late: '回合最后 {n} 秒无法使用',
    dialOn: '往后 {n} 节', dialOn1: '往后 1 节', dialBack: '往前 {n} 节', dialBack1: '往前 1 节', dialHere: '正是这一节',
    set_0: '摩西五经', set_1: '历史书', set_2: '诗歌智慧书', set_3: '大先知书', set_4: '小先知书', set_5: '福音书和使徒行传', set_6: '保罗书信', set_7: '普通书信和启示录',
    blanked: '{a}缴了你的械：本回合只能使用滑块', darked: '{a}使用了熄灯：本回合看不到经文', babeled: '{a}使用了巴别：本回合经文颠倒', aFoe: '对手',
    combo: '{n} 连中', onFire: '势不可挡！', fisted: '铁拳：本回合只猜书卷，猜对得满分，猜错得 0 分', full: '法力值已足够，亮起的技能可以使用',
    ghost: '你已成为幽灵：继续作答可积攒法力值，并对场上玩家使用技能',
    target: '目标', truth: '出自',
    watching: '观战中', fight: 'FIGHT!', ko: 'KO!', winner: 'WINNER!',
    again: '再来一局', waitHost: '等待房主…', leave: '退出房间', share: '分享战绩',
    f_acc: '准确率', f_sec: '平均用时', f_book: '猜对书卷', f_exact: '猜对经文', f_s: '秒', rounds: '共 {n} 回合',
    cpu: '电脑 {n}', me: '我', hp: '生命', mp: '法力',
    roundOf: '第 {n}/{m} 回合', score: '得分', vsCpu: '电脑', lv_easy: '简单', lv_normal: '普通', lv_hard: '困难', back: '返回', m_solo: '单人', bonus: '击倒奖励',
    m_ffa: '大乱斗', m_teams: '队伍对决', m_royale: '大逃杀', team0: '红队', team1: '蓝队', teamWin: '{x}获胜', farOut: '猜得最远者出局', out: '出局', road: '冠军之路',
  },
};
const ERR = { mode: 'e_mode', mp: 'e_mp', early: 'e_early', closed: 'e_closed', answered: 'e_answered', ghost: 'e_ghost', used: 'e_used', pick: 'e_pick', one: 'e_one', fist: 'e_fist', same: 'e_same', target: 'e_target', dark: 'e_dark', cd: 'e_cd', late: 'e_late', unavailable: 'e_net' };
// The six skills, in the order they stand on the deck (what each is called is in T: s_book and so on). Each has its
// price in mana and its moment: how much of the verse must be up before it can be used (cost and from, in
// site/brawl-config.js). The first three are for me; the other three fall on every rival still in the fight who has
// not punched yet, for this round only. Disarm stands last: it is the dearest (the user, 2026-12-19).
//   book     Oracle: I am told which of the eight sets the answer is in (Paul's letters, say). Not in a game whose
//            range is one set already (2026-12-20 evening; before that it told the Testament, and first the book)
//   compass  Trace (寻迹; the user's name, for now): once I have chosen a verse, I am told which way the answer is from
//            it and exactly how many verses away it is (the user, 2026-12-20: not a band)
//   fist     Ironfist: the book alone is my answer; the right book is full marks, a wrong one nothing. Rests a round.
//            Once it is on, Trace cannot be used: Trace first, then Ironfist
//   babel  Babel: their verse is turned back to front   dark  Eclipse: their screen is dead   blank  Disarm: their three keys are gone
// My own three can all be used in one round, one after another (the user, 2026-12-20: they used to exclude each other).
const SKILLS = ['book', 'compass', 'fist', 'babel', 'dark', 'blank'];
const SELF = new Set(['book', 'compass', 'fist']);
const FOE = SKILLS.filter((k) => !SELF.has(k));
// A verse turned back to front, letter by letter (Babel). Brackets and quotation marks are swapped for their partners,
// so they still open and close the right way round.
const PAIRS = { '(': ')', ')': '(', '（': '）', '）': '（', '“': '”', '”': '“', '‘': '’', '’': '‘', '「': '」', '」': '「', '『': '』', '』': '『', '《': '》', '》': '《', '[': ']', ']': '[' };
// Chinese is turned a character at a time. English keeps every word spelt as it is and only the order of the
// words is turned (the user's rule, 2026-12-13), so the brackets stay with their words as they are.
const backwards = (text, byWord) => (byWord
  ? text.split(/\s+/).filter(Boolean).reverse().join(' ')
  : Array.from(text).reverse().map((c) => PAIRS[c] || c).join(''));
// What the five skills do, for the guide a room's screen opens (app.js puts it up). rules: { skills } as the server
// has them (bw:rules), so the price, the rest between two uses and the moment are the ones the game is played with.
const GUIDE = { en: {"book": "Reveals which book set the answer is in, such as Paul's Letters.", "compass": "Pick a verse first. Reveals whether the answer comes before or after it, and exactly how many verses away.", "fist": "Guess the book only. The right book scores full points; the wrong book scores zero. Trace can't be used afterward this round.", "blank": "Removes opponents' Book, Chapter, and Verse keys for the round. They can only use the slider.", "babel": "Reverses the verse for opponents and cuts the round timer to 15 seconds for everyone.", "dark": "Blacks out the verse for opponents."}, zh: {"book": "揭示答案所属的书卷分类，例如保罗书信。", "compass": "先选定一节经文，揭示答案在其之前还是之后，以及相隔的节数。", "fist": "本回合只猜书卷：猜对得满分，猜错得 0 分。生效后本回合无法再使用寻迹。", "blank": "移除对手的书卷、章、节按键，本回合只能用滑块选择经文。", "babel": "颠倒对手看到的经文，并将本回合倒计时缩短至 15 秒（对所有人生效）。", "dark": "遮蔽对手的经文。"} };
const GUIDE_T = { en: {"gCost": "{n} Mana", "gCd": "{n}-round cooldown", "gCds": "{n}-round cooldown", "gWait": "Available {n}s after the verse appears", "gSelf": "Self", "gFoe": "All opponents", "gUntil": "Unavailable in the last {n}s of a round", "gKey": "Shortcut: {k}"}, zh: {"gCost": "{n} 法力值", "gCd": "冷却 {n} 回合", "gCds": "冷却 {n} 回合", "gWait": "经文出现 {n} 秒后可用", "gSelf": "作用于自己", "gFoe": "作用于所有对手", "gUntil": "回合最后 {n} 秒不可用", "gKey": "快捷键：{k}"} };
// only: 'self' lists just the three skills for oneself, with no heading (the daily duel's first-time introduction,
// app.js: openBrief)
export function skillGuideHTML(lang, rules, only = '') {
  const L = lang === 'zh' ? 'zh' : 'en';
  const w = (key, vars = {}) => GUIDE_T[L][key].replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
  const row = (k) => {
    const r = (rules && rules.skills && rules.skills[k]) || {};
    const secs = r.after > 0 ? Math.round(r.after / 100) / 10 : 0;
    return `<li class="gd-row${SELF.has(k) ? '' : ' foe'}">
      <span class="gd-ico" aria-hidden="true">${pix(k, 28)}</span>
      <b>${T[L]['s_' + k]}${keycap(k)}</b>
      <span class="gd-num"><i class="num">${w('gCost', { n: r.cost })}</i>${r.cd > 0 ? `<small>${w(r.cd === 1 ? 'gCd' : 'gCds', { n: r.cd })}</small>` : ''}</span>
      <p>${GUIDE[L][k]}${secs ? `<small>${w('gWait', { n: secs })}</small>` : ''}${r.until > 0 ? `<small>${w('gUntil', { n: Math.round(r.until / 1000) })}</small>` : ''}</p>
    </li>`;
  };
  if (only === 'self') return `<div class="gd-body"><section class="gd-group"><ul class="gd-list">${SKILLS.filter((k) => SELF.has(k)).map(row).join('')}</ul></section></div>`;
  return `<div class="gd-body">
    <section class="gd-group"><p class="gd-fam">${w('gSelf')}</p><ul class="gd-list">${SKILLS.filter((k) => SELF.has(k)).map(row).join('')}</ul></section>
    <section class="gd-group foe"><p class="gd-fam foe">${w('gFoe')}</p><ul class="gd-list">${FOE.map(row).join('')}</ul></section>
  </div>`;
}
// how a skill looks and sounds when it is used (fx(), further down): how long the caster gathers itself before it
// lets go, the colours of the two families (blue for one's own, violet for one thrown at the others), each one's voice
const CAST_MS = 220;
const FAMILY = { self: ['#61BAC6', '#FFF9E1', '#B3DBD2'], foe: ['#C5B2D8', '#FFF9E1', '#E4D5DE'] };
const GOLD = ['#F0C04A', '#FFF9E1', '#F6DD93'];
// The line of a Trace reading: the words, and the arrow on the side the answer lies (after the words for later, before
// them for earlier). n is how many verses away; over: further than that (the cap, 5,000), written "5,000+".
export function dialLine(dial, t, arrowSvg) {
  if (dial.way === 0) return esc(t('dialHere'));
  const num = `${Number(dial.n).toLocaleString('en-US')}${dial.over ? '+' : ''}`;
  const one = dial.n === 1 && !dial.over;
  const words = esc(t(dial.way > 0 ? (one ? 'dialOn1' : 'dialOn') : (one ? 'dialBack1' : 'dialBack'), { n: num }));
  return dial.way > 0 ? `${words}<i class="dial-way on">${arrowSvg}</i>` : `<i class="dial-way">${arrowSvg}</i>${words}`;
}
const VOICE = { book: 'skillBook', compass: 'skillCompass', fist: 'skillFist', blank: 'skillBlank', babel: 'skillBabel', dark: 'skillDark' };

// The ring the fighters stand in is a picture (img/ring.png): seen from the front and a little above, the red corner
// on the left and the blue one on the right. Where the fighters are stood on it is spots(), further down.

export function createBrawl(env) {
  const { bible, els, me } = env;      // els: { hud, stageIn, app, rim }
  const lang = () => env.lang();
  const t = (key, vars = {}) => (T[lang()][key] ?? T.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  // ---------- the fight log (fightlog.js, 2026-12-20): a line for each skill used and each punch that lands ----------
  const flog = env.log || null;
  const who = (p) => ({ text: nameOf(p), me: p.id === me.id });
  function logLine(key, vars) { if (flog) flog.add(T[lang()][key] ?? T.en[key] ?? key, vars); }
  const bookName = (b) => (lang() === 'zh' ? bible.books[b].zh : bible.books[b].en);
  const refText = (r) => `${bookName(r.b)} ${r.c}:${r.v}`;
  const selText = (sel) => {
    if (!sel || sel.b === null) return '';
    if (sel.c === null) return bookName(sel.b);
    if (sel.v === null) return bible.books[sel.b].ch.length === 1 ? bookName(sel.b) : lang() === 'zh' ? `${bookName(sel.b)} ${sel.c} 章` : `${bookName(sel.b)} ${sel.c}`;
    return `${bookName(sel.b)} ${sel.c}:${sel.v}`;
  };
  // a whole verse chosen (a book, a chapter and a verse), and which of the eight sets a book is in (the game's own
  // split, brawl-config.js cats: the one the Oracle tells and the one a graze is judged by)
  const whole = (sel) => !!sel && sel.b !== null && sel.c !== null && sel.v !== null;
  const setOfBook = (b) => (G && Array.isArray(G.cfg.cats) ? G.cfg.cats[bible.books[b].g] : null) ?? 0;
  // (the boxer of a Champion's Road bout is called by its stage: env.rivalName)
  // (the animal of the daily duel and the computer of a solo fight are called by their animal: env.animal)
  const nameOf = (p) => (p.id === '~r' && env.rivalName && G && Number.isInteger(G.cfg.road) ? env.rivalName(G.cfg.road) : (p.id === '~d' || p.id === '~c') && env.animal ? env.animal(p.an) : p.bot ? t('cpu', { n: p.name.replace(/\D/g, '') || '' }) : p.name);

  // G: the game on screen. phase: intro | ask | wait (I have punched) | show (the round is being settled) | over
  let G = null;
  let rod = null;         // the bare bar, when a rival has taken my keys
  let picker = null;      // the three keys and their chooser (pick.js)
  let speedText = '';     // how much a punch thrown now is worth, as the punch keys say it
  let ticker = 0;
  let typing = 0;
  let rising = 0;         // the daily duel's scale, while its marker climbs
  let fitter = null;      // watches the glass of the big screen, so the verse on it is sized again when it changes
  let sizer = null;       // watches the arena, so the fighters are stood clear of the big board again when it changes
  let sized = null;       // the arena it watches
  // a font that comes in after the verse was sized changes how wide its words are (the pixel fonts load in pieces, as
  // their letters are first used): size it again then (2026-12-16)
  if (document.fonts) document.fonts.addEventListener('loadingdone', () => { const box = $('#say'); if (G && box && box.isConnected) fitSay(box); });
  let lastWarn = 0;
  let syncing = false;
  let deckH = 0;       // how tall the deck is while a verse is asked: it keeps that height, so the arena over it never jumps
                      // (the tallest it has been this game; measured again for a new game and in a new language, 2026-12-16)
  // A phone says "resize" whenever its address bar slides away or its keyboard opens: the page is as wide as it
  // was, so the deck is as tall as it was, and forgetting its height there let the deck shrink (and the arena
  // over it grow) at the next thing drawn in it. Only a new width means the keys must be measured again, and
  // that is done when the keys are next drawn, never in the middle of a round.
  let deckW = window.innerWidth, deckStale = false;
  window.addEventListener('resize', () => {
    if (window.innerWidth !== deckW) { deckW = window.innerWidth; deckStale = true; }
    layTape();
  });
  const timers = new Set();
  const after = (ms, fn) => { const id = setTimeout(() => { timers.delete(id); if (G) fn(); }, Math.max(0, ms)); timers.add(id); return id; };
  const clearTimers = () => { for (const id of timers) clearTimeout(id); timers.clear(); };
  const mine = () => (G ? G.pl.get(me.id) || null : null);
  const ftEl = (id) => $$('.ft', els.stageIn).find((el) => el.dataset.id === id) || null;
  const living = () => G.ids.map((id) => G.pl.get(id)).filter((p) => p.alive);

  // mode: how this room is played (the host chose it; site/brawl.js): ffa, everyone for themselves · teams, two
  // sides with one health bar each (tm: what is left in each; a fighter's team is p.team, 0 red on the left, 1 blue
  // on the right) · royale, no health at all, the furthest guess of a round is out.
  // A fighter's own full health is p.max (the boxer of a Champion's Road bout has more or less than I have).
  function fresh(cfg, list) {
    const mode = ['teams', 'royale'].includes(cfg.mode) ? cfg.mode : 'ffa';
    const teamOf = (p) => (p.tm === 1 ? 1 : 0);
    const seats = mode === 'teams' ? [...list.filter((p) => teamOf(p) === 0), ...list.filter((p) => teamOf(p) === 1)] : list;
    return {
      cfg, mode, tm: mode === 'teams' ? [cfg.teamHp, cfg.teamHp] : null,
      pl: new Map(list.map((p) => [p.id, { id: p.id, name: p.name, an: p.an, w: p.w && typeof p.w === 'object' ? p.w : null, ch: p.ch === 1, bot: !!p.bot, team: mode === 'teams' ? teamOf(p) : -1, max: p.mx > 0 ? p.mx : cfg.hp, hp: p.hp ?? (mode === 'teams' ? cfg.teamHp : p.mx > 0 ? p.mx : cfg.hp), mp: p.mp ?? 0, alive: p.alive === undefined ? true : !!p.alive, in: !!p.in, pt: Number(p.pt) || 0 }])),
      ids: seats.map((p) => p.id), r: 0, mult: 1, phase: 'intro', text: null, t0: 0, ends: 0, ms: cfg.seconds * 1000,
      sel: { b: null, c: null, v: null }, bare: false, tt: 0, aim: null, locked: null, blind: false,
      // fx: what has been done to me this round · hex: who is under which of the three · back: my verse is shown back
      // to front · fist: I have armed the Iron Fist (the book alone is my answer) · cat: the set I was told (Oracle:
      // 0 to 7) · dial: what my Trace said ({ b, c, v } it measured from, way 1 later / -1 earlier / 0 this one, n how
      // many verses, over: further than 5,000, bare: measured off a bare bar) · at: where my thumb is on a wiped bar
      fx: { blank: false, babel: false, dark: false }, hex: { blank: new Set(), babel: new Set(), dark: new Set() }, back: false, fist: false, cat: null, dial: null, used: {}, cd: {}, at: null, busy: false, toldFull: false,
      // streak: rounds in a row in which I named the right book or better (only for show) · own: which abilities I can
      // pay for and are rested, so that the moment one comes back can be told
      streak: 0, streakR: 0, own: null,
      result: null, final: null, shown: -1, sum: [], card: '',
    };
  }

  // ---------- on and off the screen ----------
  function open() {
    if (flog) flog.show(true, t('lg_name'));
    env.show('play');
    els.rim.classList.remove('on', 'hit');
    els.stageIn.dataset.phase = 'brawl';
    els.hud.innerHTML = '';
    delete els.hud.dataset.teams;
    // a Champion's Road bout has a ring of its own, the title fight's (img/ring-road.png, the user's W66, 2026-12-18);
    // its backdrop and its screen are in road.css
    els.stageIn.innerHTML = `
      <div class="arena" id="arena">
        <div class="jumbo-spot"><i class="jumbo-rig"></i><div class="jumbo" id="jumbo" data-state="off"></div></div>
        <div class="ring-box" id="field"><img class="ring-art" id="ring-art" src="${G && Number.isInteger(G.cfg.road) ? '/img/ring-road.png?v=1' : '/img/ring.png?v=4'}" alt="" decoding="sync" draggable="false"><div class="ring" id="ring"></div></div>
        <div class="arena-fx" id="fx" aria-hidden="true"></div>
      </div>`;
    paintRing();
    paintScreen();
    paintHud();
    paintDeck();
    paintScale();
  }
  function close() {
    cancelAnimationFrame(rising);
    if (env.gauge && G && G.cfg.daily) env.gauge.innerHTML = '';
    hideTip();
    if (flog) flog.show(false);
    clearTimers();
    clearInterval(ticker);
    cancelAnimationFrame(typing);
    if (fitter) { fitter.disconnect(); fitter = null; }
    if (sizer) { sizer.disconnect(); sizer = null; sized = null; }
    els.rim.classList.remove('on', 'hit');
    delete els.stageIn.dataset.phase;
    delete els.hud.dataset.teams;
    rod = null;
    dropPicker();
    G = null;
  }

  // ---------- what the server says ----------
  function on(d) {
    if (!d || typeof d !== 'object') return;
    if (d.k === 'begin') { begin(d); return; }
    if (d.k === 'stop') { if (G) { close(); env.stopped(); } return; }
    // the daily duel is written up (my place on the day's board, or a ticket to claim it once signed in): app.js has the screen for it
    if (d.k === 'daily') { if (env.dailyOut) env.dailyOut(d); return; }
    if (!G) { sync(); return; }
    if (d.k === 'round') round(d);
    else if (d.k === 'in') { const p = G.pl.get(d.id); if (p) { p.in = true; markFighter(p); if (d.id !== me.id && G.phase !== 'show') sound.play('tick'); paintWait(); paintSkills(); } }
    else if (d.k === 'fx') fx(d);
    else if (d.k === 'result') { if (d.r === G.r) result(d); else sync(); }
  }
  // ask the server where things stand: on walking in, and whenever the line has been down
  async function sync() {
    const room = env.room();
    if (!room || syncing) return;
    syncing = true;
    const res = await room.send('bw:sync');
    syncing = false;
    if (!env.room()) return;
    if (!res.ok) { if (res.code === 'no_game' && G) { close(); env.stopped(); } return; }
    const s = res.snap;
    if (G && s.state === 'intro') return;      // its start has been heard since: nothing more to learn
    if (catchUp(s)) return;
    // What only this page knows is kept: a word already said this game, my run of good guesses, and, in the round I
    // left, what I had chosen and not yet sent (with the tray I had open)
    const told = !!(G && G.toldFull);
    const run = G ? { streak: G.streak, streakR: G.streakR, own: G.own } : null;
    const keep = G && s.state === 'ask' && s.r === G.r && s.me && !s.me.ans && (G.phase === 'ask' || G.phase === 'wait')
      ? { sel: { ...(G.phase === 'wait' && G.locked ? G.locked : G.sel) }, at: G.at, bare: G.bare, level: picker && picker.isOpen ? picker.level : null } : null;
    close();
    G = fresh(s.cfg, s.pl);
    G.toldFull = told;
    if (run) Object.assign(G, run);
    G.r = s.r;
    G.mult = s.mult;
    if (s.me && s.me.cd) G.cd = { ...s.me.cd };
    if (G.tm && Array.isArray(s.tm)) G.tm = [Number(s.tm[0]) || 0, Number(s.tm[1]) || 0];
    open();
    if (s.state === 'ask') {
      round({ r: s.r, mult: s.mult, en: s.en, zh: s.zh, ms: s.ms, lead: Math.max(0, -s.since), typed: s.typed, pl: s.pl.map((p) => [p.id, p.hp, p.mp, p.alive]) }, s, keep);
      if (keep && keep.level && G.phase === 'ask' && picker) picker.open(keep.level, true);
    } else if (s.last) {
      G.text = { en: s.en, zh: s.zh };
      G.result = s.last;
      if (s.state === 'over') { G.phase = 'over'; G.final = s.last.final; if (s.dout && env.dailyOut) env.dailyOut(s.dout); renderFinal(); return; }
      G.phase = 'show';
      settleRows(s.last);
      paintScreen();
      screen('ref');
      paintHud();
      paintDeck();
    } else if (s.state === 'intro') screen('card', 'fight');
  }

  // Back to the tab, or back on the line, in the very round I left with nothing done to me meanwhile: only the numbers
  // are brought up to date (the clock, the bars, who has punched), and the deck and what I was choosing stay as they are.
  function catchUp(s) {
    if (!G || s.state !== 'ask' || s.r !== G.r || (G.phase !== 'ask' && G.phase !== 'wait') || s.pl.length !== G.pl.size) return false;
    const m = s.me;
    if (!!m !== !!mine()) return false;
    if (m && (!!m.ans !== !!(G.phase === 'wait' && G.locked) || FOE.some((k) => !!m[k] !== G.fx[k]) || !!m.fist !== G.fist || (m.book ?? null) !== G.cat || !!m.compass !== !!G.dial)) return false;
    for (const p of s.pl) {
      const q = G.pl.get(p.id);
      if (!q || q.alive !== !!p.alive) return false;
      q.hp = p.hp; q.mp = p.mp; q.in = !!p.in;
    }
    if (G.tm && Array.isArray(s.tm)) G.tm = [Number(s.tm[0]) || 0, Number(s.tm[1]) || 0];
    G.t0 = Date.now() - s.since;
    G.ends = Date.now() + s.left;
    for (const k of FOE) G.hex[k] = new Set((s.hex && s.hex[k]) || []);
    if (m) { if (m.cd) G.cd = { ...m.cd }; G.aim = m.aim || null; }
    markAll();
    paintTeams();
    paintWait();
    tick();
    return true;
  }

  function begin(d) {
    close();
    deckH = 0;
    G = fresh(d.cfg, d.pl);
    open();
    sound.play('start');
    screen('card', 'fight');
    // (a fight that starts from the menu's own ring: zoom.js carries the two animals over, nobody walks in)
    if (!reduced && !(env.carried && env.carried())) $$('.ft', els.stageIn).forEach((el, k) => { el.classList.add('walk-in'); el.style.setProperty('--wait', `${k * 70}ms`); });
  }

  // ---------- a round ----------
  function round(d, snap = null, keep = null) {
    clearTimers();
    clearInterval(ticker);
    cancelAnimationFrame(typing);
    for (const [id, hp, mp, alive] of d.pl) { const p = G.pl.get(id); if (p) { p.hp = hp; p.mp = mp; p.alive = !!alive; p.in = false; } }
    if (G.tm && Array.isArray(d.tm)) G.tm = [Number(d.tm[0]) || 0, Number(d.tm[1]) || 0];
    Object.assign(G, {
      r: d.r, mult: d.mult, text: { en: d.en, zh: d.zh }, ms: d.ms, phase: 'ask',
      t0: snap ? Date.now() - snap.since : Date.now() + d.lead, ends: snap ? Date.now() + snap.left : Date.now() + d.lead + d.ms,
      sel: { b: null, c: null, v: null }, bare: false, aim: null, locked: null, blind: false,
      fx: { blank: false, babel: false, dark: false }, hex: { blank: new Set(), babel: new Set(), dark: new Set() }, back: false, fist: false, cat: null, dial: null, used: {}, at: null, busy: false,
      result: null, shown: -1, sum: [],
    });
    lastWarn = 0;
    if (snap) {
      for (const p of snap.pl) { const q = G.pl.get(p.id); if (q) q.in = !!p.in; }
      for (const kind of FOE) for (const id of (snap.hex && snap.hex[kind]) || []) G.hex[kind].add(id);
      if (snap.me) {
        G.aim = snap.me.aim || null;
        G.fx = { blank: !!snap.me.blank, babel: !!snap.me.babel, dark: !!snap.me.dark };
        G.back = G.fx.babel;
        if (snap.me.fist) { G.fist = true; G.used.fist = true; }
        if (Number.isInteger(snap.me.book)) { G.cat = snap.me.book; G.used.book = true; }
        if (snap.me.compass && Number.isInteger(snap.me.compass.way)) { const c = snap.me.compass; G.dial = { b: c.b, c: c.c, v: c.v, way: c.way, n: c.n, over: !!c.over, bare: !!snap.me.blank }; G.used.compass = true; }
        if (G.fx.blank) G.bare = true;
        if (snap.me.ans) { G.locked = { ...snap.me.ans }; G.sel = { ...snap.me.ans }; G.blind = G.fx.blank; G.phase = 'wait'; }
      }
      if (keep && G.phase === 'ask') {
        G.sel = keep.sel;
        if (G.bare) {
          if (keep.bare) G.at = keep.at; else G.at = barAt(G.sel);
        } else if (keep.bare) G.sel = { b: null, c: null, v: null };
        else if (G.cat !== null && G.sel.b !== null && setOfBook(G.sel.b) !== G.cat) G.sel = { b: null, c: null, v: null };
        if (G.fist && !G.bare) { G.sel.c = null; G.sel.v = null; }
      }
    }
    // the first time I have the price of a skill: a word about what the lit keys are for
    const my = mine();
    if (my && !G.toldFull && my.mp >= Math.min(...SKILLS.filter((k) => my.alive || !SELF.has(k)).map((k) => G.cfg.skills[k].cost))) { G.toldFull = true; after(Math.max(0, G.t0 - Date.now()) + 500, () => toast(t('full'))); }
    $$('.ft', els.stageIn).forEach((el) => { el.classList.remove('walk-in', 'win', 'ko', 'lunge', 'hurt', 'nudge', 'gather', 'let-go', 'wiped', 'dimmed'); delete el.dataset.turn; });
    G.ids.forEach((id) => markFighter(G.pl.get(id)));
    paintTeams();
    paintHud();
    paintScreen();
    // the screen says which round this is; then the verse starts to come up on it, and the clock starts
    const lead = Math.max(0, G.t0 - Date.now());
    if (lead > 250) { screen('card', 'round'); after(lead, () => { screen('on'); sound.play('tick'); lightRing(); }); } else screen('on');
    paintDeck();
    if (d.r > 1 && !snap) sound.play('turn');      // not when the page has only caught up (back to the tab, back on the line)
    ticker = setInterval(tick, 100);
    tick();
    typing = requestAnimationFrame(type);
  }

  // what the round is called: its number, or that it is the last (the server ends a game that has run its full length)
  // (the daily duel has five rounds and says which of them this is)
  const roundName = () => (G.cfg.daily ? t('roundOf', { n: Math.max(1, G.r), m: G.cfg.daily.n }) : G.cfg.maxRounds && G.r >= G.cfg.maxRounds ? t('lastRound') : t('round', { n: Math.max(1, G.r) }));
  // the clock, and everything that waits on it
  function tick() {
    if (!G || (G.phase !== 'ask' && G.phase !== 'wait')) return;
    const now = Date.now();
    const leftMs = G.ends - now;
    const el = $('#clock');
    if (el) {
      const secs = clamp(Math.ceil(Math.min(leftMs, G.ms) / 1000), 0, G.cfg.seconds);
      const low = secs <= 5 && now >= G.t0;
      $('#clock-num').textContent = String(secs);
      el.classList.toggle('low', low);
      const bar = $('#clock-bar');
      bar.classList.toggle('low', low);
      bar.style.setProperty('--at', `${clamp(leftMs / G.ms, 0, 1) * 100}%`);
      const asking = G.phase === 'ask' && !!mine();
      els.rim.classList.toggle('on', low && asking && secs > 0);
      if (low && asking && secs > 0 && secs !== lastWarn) { lastWarn = secs; sound.play(secs <= 2 ? 'warnLast' : 'warn', secs <= 3 ? 1 : 0.75); pulse($('#clock-num'), 'beat', 240); }
    }
    // (the speed goes by the round's own length, as the server counts it: a Babel brings the end forward, not this)
    speedText = `×${(1 + G.cfg.speedBonus * clamp((G.t0 + G.ms - now) / G.ms, 0, 1)).toFixed(2)}`;
    for (const el of $$('.speed', els.app)) el.textContent = speedText;
    paintSkills();
    if (leftMs <= 0 && G.phase === 'ask') {
      // time is up: what I have chosen goes as it is, with or without a rival tapped
      if (mine() && G.sel.b !== null) punch(true);
      else { G.phase = 'wait'; G.locked = null; els.rim.classList.remove('on'); paintDeck(); markAll(); }
    }
  }

  // ---------- the strip over the arena ----------
  function paintHud() {
    if (!G) return;
    const asking = G.phase === 'ask' || G.phase === 'wait';
    // on the right: how many still stand (a team duel: how many a side; a Champion's Road bout: which stage)
    const road = Number.isInteger(G.cfg.road);
    const sides = G.tm ? [0, 1].map((k) => G.ids.filter((id) => G.pl.get(id).team === k).length) : null;
    // the strip's first line is written again at every turn of the fight; a team duel's two bars lie under it in
    // the same strip and are left alone, so they go on draining while it is rewritten
    let row = $('#hud-row');
    if (!row) { els.hud.insertAdjacentHTML('afterbegin', '<div class="hud-row" id="hud-row"></div>'); row = $('#hud-row'); }
    row.innerHTML = `
      <p class="bw-round"><b>${roundName()}</b>${G.mode === 'royale' ? `<span class="chip game">${t('m_royale')}</span>` : `<span class="chip game">${t('dmg')}<b class="num">×${G.mult.toFixed(1)}</b></span>`}</p>
      <div class="clock" id="clock" role="timer" ${asking ? '' : 'hidden'}><b class="num" id="clock-num"></b><div class="meter flow" id="clock-bar"><i></i></div></div>
      <p class="bw-left">${G.cfg.daily ? `<small>${t('score')}</small><b class="num" id="hud-score">${fmtN(scoreShown())}</b>` : G.cfg.cpu ? `<small>${t('vsCpu')}</small><b class="bw-lv">${t('lv_' + G.cfg.cpu)}</b>` : road ? `<small>${t('road')}</small><b class="num">${G.cfg.road + 1}<i>/${env.roadStages ? env.roadStages() : 16}</i></b>` : sides ? `<small>${t('m_teams')}</small><b class="num">${sides[0]}<i>v${sides[1]}</i></b>` : `<small>${t('left')}</small><b class="num">${living().length}<i>/${G.ids.length}</i></b>`}</p>`;
  }

  // ---------- the daily duel's scale ----------
  // The daily duel keeps score as solo used to (the user's wish, 2026-12-25): every verse is worth up to cfg.daily.top
  // by how near the guess was, and the scale beside the hall (the one solo's bag had: brawl.css .sc-in) climbs with
  // it, a lamp for every verse's worth. The server counts (site/brawl.js: pts); this only shows it.
  const fmtN = (n) => Math.round(n).toLocaleString(lang() === 'zh' ? 'zh-CN' : 'en-US');
  const myPts = () => { const p = mine(); return p ? p.pt : 0; };
  const scoreShown = () => (G && Number.isFinite(G.ptShown) ? G.ptShown : myPts());
  const scaleMax = () => (G.cfg.daily ? G.cfg.daily.n * G.cfg.daily.top : 1);
  function setScale(total) {
    const side = env.gauge;
    const el = side && $('#sc-in', side);
    G.ptShown = total;
    const hud = $('#hud-score');
    if (hud) hud.textContent = fmtN(total);
    if (!el) return;
    const max = scaleMax(), n = G.cfg.daily.n;
    el.style.setProperty('--at', clamp(total / max, 0, 1.02).toFixed(4));
    $('#sc-read', side).textContent = fmtN(total);
    for (const lamp of el.querySelectorAll('.sc-lamp')) lamp.classList.toggle('on', total / max >= Number(lamp.dataset.k) / n - 1e-9);
    side.setAttribute('aria-label', `${fmtN(total)} / ${fmtN(max)}`);
  }
  function paintScale() {
    const side = env.gauge;
    if (!G || !G.cfg.daily || !side) return;
    const n = G.cfg.daily.n;
    side.innerHTML = `<div class="sc-in" id="sc-in" style="--at:0">
        <b class="sc-read num" id="sc-read">0</b>
        <div class="sc-tube"><i class="sc-fill"></i>${Array.from({ length: n - 1 }, (_, k) => `<i class="sc-lamp" data-k="${k + 1}" style="bottom:${((k + 1) / n) * 100}%"></i>`).join('')}<i class="sc-puck"></i></div>
      </div>`;
    setScale(scoreShown());
  }
  // the marker runs up to the new score and the numbers count along (as solo's did)
  function riseTo(to) {
    cancelAnimationFrame(rising);
    const from = scoreShown();
    if (!(to > from) || reduced) { setScale(to); return; }
    const ms = 800, t0 = performance.now();
    let last = 0;
    const step = (now) => {
      if (!G) { rising = 0; return; }
      const k = clamp((now - t0) / ms, 0, 1);
      const e = 1 - (1 - k) ** 3;
      setScale(Math.round(from + (to - from) * e));
      if (k < 0.85 && now - last > 80) { last = now; sound.note(2 + ((from + (to - from) * e) / scaleMax()) * 10, 0.3); }
      if (k < 1) { rising = requestAnimationFrame(step); return; }
      rising = 0;
      setScale(to);
    };
    rising = requestAnimationFrame(step);
  }

  // ---------- the fighters in the ring ----------
  // Two sides that face each other across the middle: the first half of the seats on the left, looking right, the
  // rest on the right, looking left. Each side stands in two staggered rows, so that no name sits on another.
  // x is in hundredths of the ring's width, read off its picture: the floor is narrower at the back, and the big
  // near posts stand at its two ends. How far down the floor each row stands is in brawl.css.
  function spots(n, left = Math.ceil(n / 2)) {
    return Array.from({ length: n }, (_, k) => {
      const onLeft = k < left;
      const m = onLeft ? left : n - left;            // how many stand on this side
      const j = onLeft ? k : k - left;               // 0 is the one nearest the middle
      const x = Math.min(43, 32 + 5 * (m - 1)) - j * (m > 1 ? Math.min(14, 28 / (m - 1)) : 0);
      const front = (m - 1 - j) % 2 === 0;           // the outermost stands at the front, and they alternate inwards
      return { x: onLeft ? x : 100 - x, row: front ? 'f' : 'b', side: onLeft ? 'l' : 'r' };
    });
  }
  function paintRing() {
    const ringEl = $('#ring');
    if (!ringEl || !G) return;
    const at = G.tm ? spots(G.ids.length, G.ids.filter((id) => G.pl.get(id).team === 0).length) : spots(G.ids.length);
    $('#arena').dataset.mode = G.mode;
    // the fewer there are, the bigger they stand (brawl.css sizes a fighter from --crowd): in a team duel, by the
    // fuller side
    const n = G.tm ? 2 * Math.max(...[0, 1].map((k) => G.ids.filter((id) => G.pl.get(id).team === k).length)) : G.ids.length;
    $('#arena').style.setProperty('--crowd', n <= 2 ? '1.2' : n <= 4 ? '1' : n <= 6 ? '0.86' : '0.76');
    // how wide a name over a head may be, in letters: the whole of it while there is room, less in a full ring
    $('#arena').style.setProperty('--nm', n <= 4 ? '14.5' : n <= 6 ? '10' : '6.5');
    ringEl.innerHTML = G.ids.map((id, k) => {
      const p = G.pl.get(id);
      const { x, row, side } = at[k];
      return `
        <div class="ft${id === me.id ? ' me' : ''}" data-id="${esc(id)}" data-side="${side}" data-row="${row}" style="left:${x.toFixed(2)}%;--k:${k}">
          <i class="ft-pick"></i>
          <p class="ft-name"><span>${esc(nameOf(p))}</span>${p.ch ? champBadge(true) : ''}</p>
          <div class="ft-bars"><i class="hpb"><u></u><b></b></i><i class="mpb"><b></b></i><i class="ft-hex"></i><i class="ft-up num"></i></div>
          <i class="ft-shock"></i>
          <button class="ft-body" type="button" aria-label="${esc(nameOf(p))}">${fighterHTML(p.an, '', true, p.w)}</button>
          <span class="ft-pop"></span>
        </div>`;
    }).join('');
    $$('.ft-body', ringEl).forEach((b) => b.addEventListener('click', () => tapFighter(b.closest('.ft').dataset.id)));
    G.ids.forEach((id) => markFighter(G.pl.get(id)));
    paintTeams();
    clearHeads();
    const arena = $('#arena');
    if (sized !== arena && typeof ResizeObserver === 'function') {
      if (sizer) sizer.disconnect();
      sizer = new ResizeObserver(() => { if (G) clearHeads(); });
      sizer.observe(arena);
      sized = arena;
    }
  }
  // Nobody in the ring reaches up onto the big board (2026-12-25, the user's wish: a name over a tall animal or a
  // tall hat lay on the board's frame). --fs makes every fighter smaller by the same share (brawl.css), and is 1
  // whenever the tallest of them, name and hat included, already ends under the board's foot. It is worked out
  // from where things are laid out, not from where a punch or a walk has them just now, and a board let down for a
  // long verse (.deep) is taken at its usual height.
  function clearHeads() {
    const arena = $('#arena'), ring = $('#ring');
    const spot = arena && $('.jumbo-spot', arena), board = spot && $('.jumbo', spot);
    if (!ring || !board) return;
    const fts = $$('.ft', ring);
    if (!fts.length) return;
    arena.style.setProperty('--fs', '1');
    const deep = spot.classList.contains('deep');
    if (deep) spot.classList.remove('deep');
    // (the frame's picture hangs a little under the board's own box: 0.42 of --jb, and its border there is 0.98)
    // (where the layout has things, not where they are drawn: at the start of a fight the camera move, zoom.js, is
    // still carrying the board and the ring from their places on the menu, and measured as drawn the board was too
    // high: the animals were made full size, and shrank at the next repaint, e.g. a change of language)
    const down = (el) => { let y = 0; for (let e = el; e; e = e.offsetParent) y += e.offsetTop; return y; };
    const foot = down(board) + board.offsetHeight + (parseFloat(getComputedStyle(board).borderBottomWidth) || 0) * 0.43 + 4;
    if (deep) spot.classList.add('deep');
    const top = down(ring);
    let fs = 1;
    fts.forEach((ft) => {
      const body = $('.ft-body', ft);
      const all = ft.offsetHeight, grows = body ? body.offsetHeight : 0;      // the animal is as tall as --f makes it; its name and bars are not
      if (grows > 0) fs = Math.min(fs, (top + ft.offsetTop - foot - (all - grows)) / grows);
    });
    arena.style.setProperty('--fs', clamp(fs, 0.6, 1).toFixed(3));
  }
  // A fight of two (the daily duel, solo against the computer): the two of them as they stand, left and right.
  // Their health is on two bars in the strip over the big screen, the way a team duel's is, and not over their
  // heads (2026-12-25, the user's wish). null in every other fight.
  const duo = () => (G && !G.tm && G.cfg && (G.cfg.daily || G.cfg.cpu) && G.ids.length === 2 ? G.ids.map((id) => G.pl.get(id)) : null);
  // A team duel: each team's one health bar, in the strip over the big screen (red on the left, blue on the right,
  // each over the side its team stands on). It is built once, as the fight opens, and only its numbers change
  // after that, so nothing in the hall moves when it is hit. What a bar starts with is what the host set.
  // A fight of two has the same two bars, one a fighter, each with its fighter's name.
  function paintTeams() {
    const host = els.hud;
    if (!host || !G) return;
    let box = $('#team-bars');
    const two = duo();
    const arena = $('#arena');
    if (arena) arena.toggleAttribute('data-duo', !!two);
    if (!G.tm && !two) { if (box) box.remove(); delete host.dataset.teams; return; }
    if (!box) {
      host.insertAdjacentHTML('beforeend', `<div class="team-bars" id="team-bars">${[0, 1].map((k) => `<p class="team-bar" data-team="${k}"><b class="tb-name"></b><i class="tb-meter"><u></u><b></b></i><span class="tb-num num"></span></p>`).join('')}</div>`);
      box = $('#team-bars');
      host.dataset.teams = '1';
    }
    const my = mine();
    box.classList.toggle('duo', !!two);
    [0, 1].forEach((k) => {
      const el = box.children[k];
      const name = two ? nameOf(two[k]) : t('team' + k);
      const hp = two ? two[k].hp : G.tm[k];
      const max = two ? two[k].max || G.cfg.hp : G.cfg.teamHp;
      if ($('.tb-name', el).textContent !== name) $('.tb-name', el).textContent = name;
      el.style.setProperty('--hp', `${clamp(hp / (max || 1), 0, 1) * 100}%`);
      const num = String(Math.max(0, Math.round(hp)));
      if ($('.tb-num', el).textContent !== num) $('.tb-num', el).textContent = num;
      el.classList.toggle('mine', !!my && (two ? two[k].id === my.id : my.team === k));
      el.classList.toggle('down', hp <= 0);
    });
  }
  // a team's bar jolts when a punch lands on it
  function joltTeam(k) {
    const el = $('#team-bars') && $('#team-bars').children[k];
    if (!el || reduced) return;
    el.classList.remove('struck');
    void el.offsetWidth;
    el.classList.add('struck');
  }
  const sameSide = (a, b) => !!G && !!G.tm && !!a && !!b && a.team === b.team;
  // Whom my punch is for: the rival I tapped. Nobody until I tap one (with a single rival left there is nothing to
  // choose). Choosing is not needed: a punch sent with nobody chosen goes to a rival the server picks at random
  // (defaultTarget in site/brawl.js), and a rival can still be tapped after the punch, until the round is settled.
  function aimId() {
    const p = mine();
    if (!G || !p || !p.alive || G.mode === 'royale') return null;      // nobody is punched in a battle royale
    const foes = living().filter((q) => q.id !== me.id && !sameSide(p, q));
    if (foes.length === 1) return foes[0].id;
    return G.aim && foes.some((q) => q.id === G.aim) ? G.aim : null;
  }
  // have I chosen nobody yet? (the arrows over the rivals say one can be tapped; the punch does not wait for it)
  // (only where everyone is for themselves: a team's punch falls on the other team's one bar whoever it is thrown at)
  const needAim = () => { const p = mine(); return !!G && G.mode === 'ffa' && G.phase === 'ask' && !!p && p.alive && !aimId(); };
  // whom one of the two skills for the others would catch now: every rival still in the fight who has not punched
  // yet and is not under it already
  const caught = (kind) => living().filter((q) => q.id !== me.id && !q.in && !G.hex[kind].has(q.id) && !sameSide(mine(), q));
  // A punch is harder the further behind its thrower is: by how much mine would be, thrown at this rival now (the
  // server's own sum, upOf in site/brawl.js, on the health everyone has at the start of the round)
  const upOf = (mineHp, theirs, full = G.cfg.hp) => 1 + (G.cfg.behindBonus || 0) * clamp((theirs - mineHp) / (full || 1), 0, 1);
  // ...and it is written beside the health of every rival who has more of it than I have, while a verse is asked
  function markUp(p) {
    const el = p ? ftEl(p.id) : null;
    const tag = el && $('.ft-up', el);
    if (!tag) return;
    const my = mine();
    const asking = G.phase === 'ask' || G.phase === 'wait';
    // (a team duel: by the two teams' bars; a battle royale has no health)
    const rival = asking && my && my.alive && p.alive && p.id !== me.id && G.mode !== 'royale' && !sameSide(my, p);
    const pct = !rival ? 0 : Math.round(((G.tm ? upOf(G.tm[my.team], G.tm[p.team], G.cfg.teamHp) : upOf(my.hp, p.hp)) - 1) * 100);
    const text = pct >= 5 ? `+${pct}%` : '';
    if (tag.textContent !== text) tag.textContent = text;
  }
  function markFighter(p) {
    const el = p ? ftEl(p.id) : null;
    if (!el) return;
    const asking = G.phase === 'ask' || G.phase === 'wait';
    el.classList.toggle('ghost', !p.alive);
    el.classList.toggle('charged', p.mp >= Math.min(...FOE.map((k) => G.cfg.skills[k].cost)));      // the price of something to throw at the others
    el.classList.toggle('in', !!p.in && asking);
    el.classList.toggle('aim', asking && aimId() === p.id);
    // whoever a tap would aim at: its button can be reached with Tab, and it lights up under a mouse
    const can = canAim(p);
    const body = $('.ft-body', el);
    el.classList.toggle('can', can);
    if (body.tabIndex !== (can ? 0 : -1)) body.tabIndex = can ? 0 : -1;
    if (can) body.setAttribute('aria-pressed', String(G.aim === p.id)); else body.removeAttribute('aria-pressed');
    el.classList.toggle('pickme', p.alive && p.id !== me.id && needAim());      // an arrow over it: tap one
    // under a skill this round: a small plate beside its bars for each (b: disarmed, r: its verse turned round, d: its
    // screen dead). They are only written again when they change, so each comes up once.
    const hex = asking ? `${G.hex.blank.has(p.id) ? 'b' : ''}${G.hex.babel.has(p.id) ? 'r' : ''}${G.hex.dark.has(p.id) ? 'd' : ''}` : '';
    if (el.dataset.hex !== hex) { el.dataset.hex = hex; $('.ft-hex', el).innerHTML = [...hex].map((c) => `<b class="hx-${c}"></b>`).join(''); }
    el.style.setProperty('--hp', `${clamp(p.hp / (p.max || G.cfg.hp), 0, 1) * 100}%`);
    el.style.setProperty('--mp', `${clamp(p.mp / G.cfg.mp, 0, 1) * 100}%`);
    if (G.tm) el.dataset.team = String(p.team);
    if (p.id === me.id) { paintBars(); G.ids.forEach((id) => markUp(G.pl.get(id))); } else markUp(p);
  }
  const markAll = () => { if (G) G.ids.forEach((id) => markFighter(G.pl.get(id))); };
  function canAim(p) {
    const my = mine();
    return !!p && !!my && (G.phase === 'ask' || G.phase === 'wait') && my.alive && p.alive && p.id !== me.id && G.mode !== 'royale' && !sameSide(my, p);
  }
  // (tapped once more, or Esc: nobody is aimed at again. Where there is only one rival there is nothing to undo)
  function tapFighter(id) {
    if (!G || !canAim(G.pl.get(id))) return;
    if (G.aim === id && living().filter(canAim).length > 1) { setAim(null); return; }
    setAim(id);
  }
  function setAim(id) {
    G.aim = id;
    sound.play(id ? 'select' : 'back');
    buzz('tap');
    markAll();
    paintKeys();
    paintWait();
    env.room().send('bw:aim', { aim: id, r: G.r });
  }
  // words that jump out over a fighter's head: the verdict, the damage
  function pop(el, text, cls) {
    const host = el && (cls.startsWith('combo') ? el : $('.ft-pop', el));      // (that one goes under the feet: over the head it would lie on the big screen)
    if (!host) return;
    const b = document.createElement('b');
    b.className = `bw-pop ${cls}`;
    b.textContent = text;
    // a damage number that comes while another is still up stands beside it, not on it
    if (cls.startsWith('dmg')) {
      const taken = new Set($$('.dmg', host).map((x) => x.dataset.at));
      const slot = ['0', '1', '-1', '2', '-2'].find((k) => !taken.has(k)) ?? '0';
      b.dataset.at = slot;
      b.style.setProperty('--at', slot);
    }
    host.append(b);
    setTimeout(() => b.remove(), 1450);
  }

  // ---------- the big screen over the ring ----------
  // What is on it: nothing yet (off) · a card: FIGHT!, which round this is, the winner (card) · the verse, written a
  // letter at a time (on) · where the verse is from (ref). Everyone looks at the same screen, but two skills change
  // it for some: whoever is under Babel reads the verse back to front, and whoever is caught in a blackout has
  // nothing at all, both for the rest of the round.
  const shownText = () => { const text = (G.text && G.text[lang()]) || ''; return G.back && (G.phase === 'ask' || G.phase === 'wait') ? backwards(text, lang() !== 'zh') : text; };
  function cardHTML() {
    // what is on a card stands in .card-in, which the stylesheet lays out by the height of the glass
    if (G.card === 'fight') return `<div class="card-in"><b class="big latin">${t('fight')}</b></div>`;
    if (G.card === 'round') return `<div class="card-in"><b class="big">${roundName()}</b>${G.mode === 'royale' ? `<span class="chip game">${t('farOut')}</span>` : `<span class="chip game">${t('dmg')}<b class="num">×${G.mult.toFixed(1)}</b></span>`}</div>`;
    if (G.card === 'win') {
      const w = G.result ? G.pl.get(G.result.win) : null;
      const who = G.tm && G.result && Number.isInteger(G.result.wt) ? t('team' + G.result.wt) : w ? nameOf(w) : '';
      return `<div class="card-in"><b class="big latin gold">${t('winner')}</b>${who ? `<span class="card-name">${esc(who)}</span>` : ''}</div>`;
    }
    return '';
  }
  function paintScreen() {
    const el = $('#jumbo');
    if (!el || !G) return;
    const zh = lang() === 'zh';
    const dark = G.fx.dark && (G.phase === 'ask' || G.phase === 'wait');
    el.innerHTML = `
      <div class="jumbo-glass"><div class="jumbo-pic" id="glass">
        <div class="say" id="say" lang="${zh ? 'zh-Hans' : 'en'}" tabindex="0">
          <p class="line" id="line"><span id="typed"></span><span class="unwritten" id="untyped"></span></p>
        </div>
        <div class="jumbo-ref"><b id="jumbo-ref">${G.result ? esc(refText(G.result.ref)) : ''}</b></div>
        <div class="jumbo-card" id="jumbo-card">${cardHTML()}</div>
        ${dark ? `<div class="power-cut">${pix('dark', 36)}</div>` : ''}
      </div></div>`;
    G.shown = -1;
    typeTo();
    // the verse is set as large as will fit the glass
    const box = $('#say');
    if (fitter) fitter.disconnect();
    fitSay(box);
    fitter = new ResizeObserver(() => { if (G && box.isConnected) fitSay(box); });
    fitter.observe(box);
  }
  // How much of the verse is up is a matter of the clock alone. Since 2026-12-13 the whole verse comes up at once,
  // the moment the round starts (the server's pace, `type` in brawl-config.js, is nought); with a pace above
  // nought it is written a letter at a time, as it used to be.
  function typeTo() {
    const typed = $('#typed');
    const rest = $('#untyped');
    if (!typed || !G || !G.text) return true;
    const chars = Array.from(shownText());
    const per = Math.min(lang() === 'zh' ? G.cfg.type.zhMs : G.cfg.type.enMs, G.cfg.type.maxMs / (chars.length || 1));
    const all = G.phase === 'show' || G.phase === 'over';
    const since = Date.now() - G.t0;
    const n = all ? chars.length : since < 0 ? 0 : reduced || !(per > 0) ? chars.length : clamp(Math.floor(since / per), 0, chars.length);
    if (n !== G.shown) {
      if (n > G.shown && G.shown >= 0 && Math.floor(n / 3) > Math.floor(G.shown / 3) && !all && !G.fx.dark && !G.back) sound.play('type', 0.5);
      G.shown = n;
      typed.textContent = chars.slice(0, n).join('');
      rest.textContent = chars.slice(n).join('');
      // keep the line being written in sight
      const box = $('#say');
      if (box && box.scrollHeight > box.clientHeight + 2 && n < chars.length) {
        const lh = parseFloat(getComputedStyle(box).lineHeight) || 24;
        const first = rest.getClientRects()[0];
        const want = first ? first.top - box.getBoundingClientRect().top + box.scrollTop : 0;
        if (want > box.scrollTop + box.clientHeight - lh * 1.2) box.scrollTop = want - box.clientHeight + lh * 1.6;
      }
      typed.classList.toggle('caret', n < chars.length);
    }
    return n >= chars.length;
  }
  function type() {
    if (!G || (G.phase !== 'ask' && G.phase !== 'wait')) return;
    if (!typeTo()) typing = requestAnimationFrame(type);
  }
  // switch what the screen shows; `card` says which card, when it is to show one
  function screen(state, card = '') {
    const el = $('#jumbo');
    if (!el || !G) return;
    if (card) { G.card = card; const c = $('#jumbo-card'); if (c) c.innerHTML = cardHTML(); }
    el.dataset.state = state;
    const glass = $('#glass');
    if (glass && !reduced) { glass.classList.remove('tune'); void glass.offsetWidth; glass.classList.add('tune'); }
  }
  // the ring flares under the lamps and settles: a round has begun
  function lightRing() {
    const box = $('#field');
    if (!box || reduced) return;
    box.classList.remove('lit');
    void box.offsetWidth;
    box.classList.add('lit');
  }

  // ---------- the deck: my bars, the skills, and where I say the verse is ----------
  function barsHTML() {
    const p = mine();
    const at = p ? ` style="--hp:${myHpPct(p)}%;--mp:${clamp(p.mp / G.cfg.mp, 0, 1) * 100}%"` : '';
    return `<div class="bw-bars" id="bw-bars" data-mode="${G.mode}"${at}><p class="bw-bar hp"><small>${t('hp')}</small><i><u></u><b></b></i><span class="num" id="my-hp"></span></p><p class="bw-bar mp"><small>${t('mp')}</small><i><b></b></i><span class="num" id="my-mp"></span></p></div>`;
  }
  // my health as the deck shows it: my own, or in a team duel my team's one bar
  const myHp = (p) => (G.tm ? G.tm[p.team] : p.hp);
  const myHpPct = (p) => clamp(myHp(p) / (G.tm ? G.cfg.teamHp || 1 : p.max || G.cfg.hp), 0, 1) * 100;
  function paintBars() {
    const p = mine();
    const el = $('#bw-bars');
    if (!p || !el) return;
    el.style.setProperty('--hp', `${myHpPct(p)}%`);
    el.style.setProperty('--mp', `${clamp(p.mp / G.cfg.mp, 0, 1) * 100}%`);
    el.classList.toggle('ghost', !p.alive);
    el.classList.toggle('full', p.mp >= G.cfg.mp);      // a full bar: a skill can be had
    el.classList.toggle('low', p.alive && G.mode !== 'royale' && myHpPct(p) <= 25);      // a quarter left: the bar and its number change, and stay so
    const hp = Math.max(0, Math.round(myHp(p)));
    if (Number(el.dataset.hp) > hp) pulse($('.bw-bar.hp', el), 'struck', 320);
    if (el.dataset.mp !== undefined && p.mp > Number(el.dataset.mp)) floatMp(p.mp - Number(el.dataset.mp), true);
    el.dataset.hp = String(hp);
    el.dataset.mp = String(p.mp);
    $('#my-hp').textContent = String(hp);
    $('#my-mp').textContent = String(p.mp);
  }
  // what my mana just did, going up off its number: what an ability cost, or what a guess earned
  function floatMp(n, gain) {
    const bar = $('.bw-bar.mp', els.app);
    if (!bar || reduced || !(n > 0)) return;
    const up = document.createElement('em');
    up.className = `mp-spent num${gain ? ' gain' : ''}`;
    up.textContent = `${gain ? '+' : '-'}${n}`;
    bar.append(up);
    setTimeout(() => up.remove(), 1000);
  }
  // a skill's key: its icon, its name, and its price in the corner
  const skillsHTML = () => `<div class="skills" id="skills">${SKILLS.map((k) => {
    const cost = G.cfg.skills[k].cost;
    return `<button class="skill${SELF.has(k) ? '' : ' foe'}" type="button" data-kind="${k}" data-keyshort="${codeOf(k)}" aria-keyshortcuts="${keyLabel(k)}" aria-label="${esc(`${t('s_' + k)}, ${t('cost', { n: cost })}`)}">${keycap(k)}${pix(k, 24)}<span>${t('s_' + k)}</span><i class="cost num">${cost}</i>${G.cfg.skills[k].cd > 0 ? '<b class="cd num" aria-hidden="true"></b>' : ''}</button>`;
  }).join('')}</div>`;
  // How the verse comes up in the language I read it in: how long one letter takes, and the whole of it (typeTo()
  // writes it at this pace).
  function pace() {
    const n = Array.from((G.text && G.text[lang()]) || '').length || 1;
    const per = Math.max(0, Math.min(lang() === 'zh' ? G.cfg.type.zhMs : G.cfg.type.enMs, G.cfg.type.maxMs / n)) || 0;
    return { per, all: per * n };
  }
  // When a skill may first be used this round: once that much of the verse is up (`from` in the server's numbers: 0 is
  // the first letter, 0.5 half of the verse, 1 all of it). The server holds the same line by whichever of the two
  // languages is written faster, so a key that is lit here is never refused there for being early.
  // (A skill with `after` goes by the clock alone: that many milliseconds from the verse's first letter.)
  function opensAt(k) {
    const def = G.cfg.skills[k];
    if (Number.isFinite(def.after)) return G.t0 + def.after;
    const { per, all } = pace();
    return G.t0 + Math.max(per, all * (def.from || 0));
  }
  const early = (k) => {
    if (Number.isFinite(G.cfg.skills[k].after)) return { why: 'e_waitSecs', vars: { n: Math.round(G.cfg.skills[k].after / 100) / 10 } };
    const from = G.cfg.skills[k].from || 0;
    return from <= 0 ? { why: 'e_wait0' } : from >= 1 ? { why: 'e_waitAll' } : from === 0.5 ? { why: 'e_waitHalf' } : { why: 'e_waitPart', vars: { n: Math.round(from * 100) } };
  };
  // A skill with a rest (`cd` rounds, in the server's numbers: the three for the others, and the Iron Fist) cools down
  // after I use it: how many rounds until it can be used again, 0 when it can. A fighter who is down has no cooling at all. The round it was
  // thrown in counts as cooling too, so the key shows the number from the moment it is used.
  function cooling(k) {
    const p = mine();
    const def = G.cfg.skills[k];
    if (!p || !p.alive || !def || !(def.cd > 0)) return 0;
    const until = G.cd[k] || 0;
    return until && G.r <= until ? Math.min(def.cd, until - G.r + 1) : 0;      // (before the first round G.r is 0, and nothing is resting)
  }
  // The daily duel has only the three skills for myself (the user's rule, 2026-12-26; the computer casts none): the
  // three for rivals are grey for the whole game, and say so under a mouse or a tap
  const barred = (k) => !!(G && G.cfg.daily && G.cfg.daily.self && !SELF.has(k));
  // can I use this skill now? If not, why not (the words a tap on it will say)
  function skillState(k) {
    const p = mine();
    const def = G.cfg.skills[k];
    if (barred(k)) return { ok: false, why: 'e_mode' };
    if (!p || !def || (G.phase !== 'ask' && G.phase !== 'wait') || Date.now() >= G.ends) return { ok: false, why: 'e_closed' };
    const self = SELF.has(k);
    if (self && !p.alive) return { ok: false, why: 'e_ghost' };
    if (self && G.phase !== 'ask') return { ok: false, why: 'e_answered' };
    // (a dead screen or keys taken away stop none of my skills: since 2026-12-21 the user's rule; before it, a
    // blackout shut my own three for the round)
    // (Oracle and Ironfist once a round; Trace as often as the mana lasts, each time from another verse: the user,
    // 2026-12-24. Only its last reading is kept beside the punch)
    if (self && k !== 'compass' && G.used[k]) return { ok: false, why: 'e_used' };
    // the Oracle in a game whose verses are all from one set: there is nothing to tell (pressed, it says so, free)
    if (k === 'book' && G.cfg.one) return { ok: false, why: 'e_one' };
    // Ironfist is on: the book alone is my answer, so Trace (which wants a whole verse) is shut for the round
    if (k === 'compass' && G.fist) return { ok: false, why: 'e_fist' };
    // (a skill that shuts for the last seconds of a round: none does today)
    if (def.until > 0 && Date.now() > G.ends - def.until) return { ok: false, why: 'e_late', vars: { n: Math.round(def.until / 1000) } };
    const cool = cooling(k);
    if (cool > 0) return { ok: false, why: cool > 1 ? 'e_cds' : 'e_cd', vars: { n: cool } };
    if (p.mp < def.cost) return { ok: false, why: 'e_mp', vars: { n: def.cost } };
    if (Date.now() < opensAt(k)) return { ok: false, ...early(k) };      // not enough of the verse is up yet
    if (!self && !caught(k).length) return { ok: false, why: 'e_target' };
    // Trace measures from a verse: a book, a chapter and a verse must all be chosen (on a bare bar the thumb is one)
    if (k === 'compass' && !whole(G.sel)) return { ok: false, why: 'e_pick' };
    if (k === 'compass' && G.dial && G.dial.b === G.sel.b && G.dial.c === G.sel.c && G.dial.v === G.sel.v) return { ok: false, why: 'e_same' };
    return { ok: true, why: '' };
  }
  function paintSkills() {
    if (!G) return;
    const p = mine();
    const now = Date.now();
    const asking = G.phase === 'ask' || G.phase === 'wait';
    const back = [];      // the ones that have just come back to me
    const own = G.own;
    G.own = {};
    for (const b of $$('.skill', els.app)) {
      const k = b.dataset.kind;
      const def = G.cfg.skills[k];
      const st = skillState(k);
      // Mine to use: it is paid for and rested. When that becomes so, its key answers once the moment it opens (not at
      // the start of a fight, nor every round: only when the mana or the rest had been wanting).
      const has = !!p && !!def && p.mp >= def.cost && cooling(k) === 0 && !barred(k);
      G.own[k] = !has ? 'no' : st.ok || !own ? 'yes' : own[k] === 'yes' ? 'yes' : 'soon';
      if (has && st.ok && own && (own[k] === 'soon' || own[k] === 'no')) back.push(b);
      b.classList.toggle('ready', st.ok && !G.busy);
      b.classList.toggle('pending', G.busy === k);      // pressed, and the server has not answered yet
      b.classList.toggle('active', asking && ((k === 'book' && G.cat !== null) || (k === 'fist' && G.fist)));      // at work this round
      b.classList.toggle('off', barred(k));
      b.classList.toggle('poor', !p || !def || p.mp < def.cost);      // I have not got its price: the price in its corner is dull
      // a skill that shuts for the last seconds of a round (Babel, the last 15): a line along its foot shrinks with
      // the clock, and is gone when the skill shuts. Another player's Babel brings the clock down, and the line with it
      const late = asking && def && def.until > 0;
      b.classList.toggle('timed', !!late);
      if (late) b.style.setProperty('--left', `${Math.round(clamp((G.ends - def.until - now) / Math.max(1, G.ms - def.until), 0, 1) * 1000) / 10}%`);
      // Cooling: the key is dark. In the round it was thrown that is all; in the rounds after, the number of rounds
      // it is still shut for (this one counted) stands where its icon was: 2, then 1 for a skill that cools two.
      const cool = cooling(k);
      const count = cool > 0 && def && (G.cd[k] || 0) - G.r < def.cd ? String(cool) : '';
      b.classList.toggle('cooling', cool > 0);
      b.classList.toggle('counting', count !== '');
      const cdEl = $('.cd', b);
      if (cdEl && cdEl.textContent !== count) cdEl.textContent = count;
      // Its moment has not come: a line along its foot fills as the verse comes up, and is full when it opens.
      const opens = asking && def ? opensAt(k) : 0;
      const shut = asking && now < opens;
      b.classList.toggle('shut', shut);
      if (shut) b.style.setProperty('--open', `${Math.round(clamp((now - G.t0) / Math.max(1, opens - G.t0), 0, 1) * 100)}%`);
      b.setAttribute('aria-disabled', String(!st.ok));
    }
    if (!Object.keys(G.own).length) G.own = own;      // no keys on the deck just now (a round being settled)
    if (back.length) { back.forEach((b) => pulse(b, 'came', 460)); sound.play('ready'); }
  }
  // ---------- a skill's note, under a mouse that rests on its key (2026-12-14) ----------
  // For a mouse only: a finger has the skill guide in the room, and its tap must cast at once. One plate for all
  // five keys, hung in the page's body so that nothing clips it, standing over the key it is for. It says what the
  // guide says (name, price, what it does, how long it rests, when it opens), and while the skill is resting, for
  // how many more rounds. The first one waits a moment, so that a mouse only crossing the row raises nothing; from
  // one key to the next there is no wait.
  const fineMouse = window.matchMedia ? window.matchMedia('(hover: hover) and (pointer: fine)') : null;
  let tipEl = null;
  let tipFor = null;
  let tipWait = 0;
  let tipShut = 0;
  function tipHTML(k) {
    const def = G.cfg.skills[k];
    if (barred(k)) return `<p class="tip-head"><b>${t('s_' + k)}</b></p><p class="tip-note">${esc(t('e_mode'))}</p>`;
    const L = lang() === 'zh' ? 'zh' : 'en';
    const w = (key, vars = {}) => GUIDE_T[L][key].replace(/\{(\w+)\}/g, (_, x) => String(vars[x]));
    const cool = cooling(k);
    const secs = def.after > 0 ? Math.round(def.after / 100) / 10 : 0;
    const notes = [];
    // why it cannot be used just now, first (a rest and the moment it opens have their own lines below)
    const st = skillState(k);
    if (!st.ok && !['e_cd', 'e_cds', 'e_waitSecs', 'e_late'].includes(st.why)) notes.push(t(st.why, st.vars));
    if (cool > 0) notes.push(t(cool === 1 ? 'e_cd' : 'e_cds', { n: cool }));
    else if (def.cd > 0) notes.push(w(def.cd === 1 ? 'gCd' : 'gCds', { n: def.cd }));
    if (secs) notes.push(w('gWait', { n: secs }));
    if (def.until > 0) notes.push(w('gUntil', { n: Math.round(def.until / 1000) }));
    const short = fineMouse && fineMouse.matches && keyLabel(k) ? `<p class="tip-key">${esc(w('gKey', { k: keyLabel(k) }))}</p>` : '';
    return `<p class="tip-head"><b>${t('s_' + k)}</b><i class="num">${w('gCost', { n: def.cost })}</i></p><p class="tip-what">${GUIDE[L][k]}</p>${notes.map((n) => `<p class="tip-note">${esc(n)}</p>`).join('')}${short}`;
  }
  function showTip(b) {
    tipWait = 0;
    if (!G || !b || !b.isConnected || !G.cfg.skills[b.dataset.kind]) return;
    if (!tipEl) {
      tipEl = document.createElement('div');
      tipEl.className = 'skill-tip';
      tipEl.id = 'skill-tip';
      tipEl.setAttribute('role', 'tooltip');
      tipEl.hidden = true;
      document.body.appendChild(tipEl);
    }
    if (tipFor && tipFor !== b) tipFor.removeAttribute('aria-describedby');
    tipFor = b;
    tipEl.classList.toggle('foe', !SELF.has(b.dataset.kind));
    tipEl.innerHTML = tipHTML(b.dataset.kind);
    tipEl.hidden = false;
    // over its key and inside the window; under the key where there is no room over it
    const r = b.getBoundingClientRect();
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const x = Math.round(clamp(r.left + r.width / 2 - w / 2, 8, Math.max(8, window.innerWidth - w - 8)));
    const over = r.top - h - 12;
    tipEl.classList.toggle('under', over < 8);
    tipEl.style.left = `${x}px`;
    tipEl.style.top = `${Math.round(over < 8 ? r.bottom + 12 : over)}px`;
    tipEl.style.setProperty('--at', `${Math.round(clamp(r.left + r.width / 2 - x, 12, w - 12))}px`);
    b.setAttribute('aria-describedby', 'skill-tip');
  }
  function hideTip() {
    clearTimeout(tipWait);
    tipWait = 0;
    if (tipFor) { tipFor.removeAttribute('aria-describedby'); tipFor = null; }
    if (tipEl && !tipEl.hidden) { tipEl.hidden = true; tipShut = Date.now(); }
  }
  const skillAt = (node) => (node instanceof Element ? node.closest('.skill') : null);
  els.app.addEventListener('pointerover', (e) => {
    if (!G || e.pointerType !== 'mouse' || (fineMouse && !fineMouse.matches)) return;
    const b = skillAt(e.target);
    if (!b || b === tipFor || b === skillAt(e.relatedTarget)) return;
    clearTimeout(tipWait);
    const up = !!tipEl && !tipEl.hidden;
    tipWait = setTimeout(() => showTip(b), up || Date.now() - tipShut < 300 ? 0 : 140);
  });
  els.app.addEventListener('pointerout', (e) => {
    const b = skillAt(e.target);
    if (!b) return;
    const to = skillAt(e.relatedTarget);
    if (to === b) return;
    if (!to) hideTip(); else { clearTimeout(tipWait); tipWait = 0; }
  });
  // a finger's way to the same note (2026-12-26): a key held down for a moment shows it, and that press casts
  // nothing. The note stays a few seconds after the finger lifts, or until the next touch.
  let holdWait = 0, holdOff = 0, held = false;
  const holdEnd = () => { clearTimeout(holdWait); holdWait = 0; if (held) { clearTimeout(holdOff); holdOff = setTimeout(hideTip, 3500); } };
  els.app.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') return;
    clearTimeout(holdWait); clearTimeout(holdOff);
    held = false;
    if (tipEl && !tipEl.hidden) hideTip();
    const b = skillAt(e.target);
    if (!G || !b) return;
    holdWait = setTimeout(() => { holdWait = 0; if (!b.isConnected) return; held = true; showTip(b); }, 420);
  });
  for (const ev of ['pointerup', 'pointercancel']) els.app.addEventListener(ev, (e) => { if (e.pointerType !== 'mouse') holdEnd(); });
  els.app.addEventListener('click', (e) => { if (held && skillAt(e.target)) { held = false; e.preventDefault(); e.stopPropagation(); } }, true);
  els.app.addEventListener('contextmenu', (e) => { if (skillAt(e.target) && (held || holdWait)) e.preventDefault(); });
  // the keyboard's way to the same note: a key reached with Tab
  els.app.addEventListener('focusin', (e) => { const b = skillAt(e.target); if (b && G && b.matches(':focus-visible')) showTip(b); });
  els.app.addEventListener('focusout', (e) => { if (skillAt(e.target)) hideTip(); });
  window.addEventListener('blur', hideTip);

  // The deck was painted anew and whatever had the focus in it is gone. For someone on the keyboard the focus goes
  // to what is next: the first of the three keys not chosen yet, or the punch once all are (the bare bar, when the
  // keys were taken). Never taken from a field being typed in, a sheet, or anything outside the deck; and someone on
  // a mouse or a finger is left alone.
  function keyHome() {
    if (!G || G.phase !== 'ask' || !usingKeys()) return;
    const at = document.activeElement;
    if (at && at !== document.body && at.isConnected) return;
    if (document.querySelector('dialog[open], .brief-veil, .qr-big')) return;
    const to = $('#rod', els.app) || $('.pick.next:not(:disabled)', els.app) || $('#go:not(:disabled)', els.app) || $('.pick:not(:disabled)', els.app);
    if (to) to.focus({ preventScroll: true });
  }
  // The deck is about to be painted anew (a skill changed it): for someone on the keyboard, what had the focus has
  // it again afterwards, and a chooser that was up comes up again at the same level, on the same button if it can
  // still be pressed. Call the function this gives back once the deck is painted.
  function holdFocus() {
    if (!usingKeys()) return () => {};
    const at = document.activeElement;
    const lv = picker && picker.isOpen ? picker.level : null;
    const k = lv && at && at.classList.contains('ch-key') ? at.dataset.k : null;
    const sel = !at || !els.app.contains(at) ? '' : at.id === 'go' ? '#go' : at.matches('.pick') ? `.pick[data-level="${at.dataset.level}"]` : at.matches('.skill') ? `.skill[data-kind="${at.dataset.kind}"]` : '';
    return () => {
      if (!G || G.phase !== 'ask') return;
      if (lv && picker && picker.open(lv, true)) { picker.focusKey(k); return; }
      const el = sel ? $(sel, els.app) : null;
      if (el && !el.disabled) el.focus({ preventScroll: true });
      else if (lv || sel) { const next = $('.pick.next:not(:disabled)', els.app) || $('#go:not(:disabled)', els.app); if (next) next.focus({ preventScroll: true }); }
    };
  }
  async function useSkill(k) {
    hideTip();      // pressed: the note has been read
    if (!G || G.busy) return;
    const st = skillState(k);
    if (!st.ok) { sound.play('wrong'); pulse($(`.skill[data-kind="${k}"]`, els.app), 'refused', 260); toast(t(st.why, st.vars)); return; }
    const r = G.r;
    const self = SELF.has(k);
    const sent = { ...G.sel };      // (Trace measures from this)
    G.busy = k;
    if (self) G.used[k] = true;
    paintSkills();
    const res = await env.room().send('bw:skill', { kind: k, r, ...(k === 'compass' ? { at: { b: G.sel.b, c: G.sel.c, v: G.sel.v } } : {}) });
    if (!G) return;
    G.busy = false;
    if (G.r !== r || G.phase === 'show' || G.phase === 'over') { paintSkills(); return; }
    if (!res.ok) {
      if (self) G.used[k] = false;
      if (res.code === 'cd' && res.n > 0) G.cd[k] = G.r + res.n - 1;      // the server's count is the one that holds
      const no = res.code === 'early' ? early(k) : res.code === 'mp' ? { why: 'e_mp', vars: { n: G.cfg.skills[k].cost } } : res.code === 'cd' ? { why: res.n > 1 ? 'e_cds' : 'e_cd', vars: { n: res.n || 1 } } : { why: ERR[res.code] || 'e_net' };
      sound.play('wrong');
      toast(t(no.why, no.vars));
      paintSkills();
      return;
    }
    if (res.cd) G.cd[k] = res.cd;      // it cools until that round is over
    if (k === 'book') {
      // The set is told. The book key says its name, and in its tray only that set's books keep their colour: the rest
      // are grey and cannot be pressed (pick.js: cat). A book already chosen in another set is dropped. On the bare
      // bar its name is all I get.
      G.cat = Number.isInteger(res.cat) ? res.cat : null;
      if (G.phase === 'ask') {
        if (!G.bare && G.sel.b !== null && G.cat !== null && setOfBook(G.sel.b) !== G.cat) G.sel = { b: null, c: null, v: null };
        const back = holdFocus();
        paintDeck();
        back();
        pulse($('.pick[data-level="book"], .well-gift', els.app), 'stamped', 700);      // struck into its key, as the light comes down in the ring
      }
    } else if (k === 'compass') {
      // How far the answer is from the verse I had chosen, and which way: it stands beside the punch until the round
      // is over. (Off a bare bar, the verse it was measured from is not named: I am not told where my thumb is.)
      G.dial = { b: sent.b, c: sent.c, v: sent.v, way: Math.sign(Number(res.way) || 0), n: Number(res.n) || 0, over: !!res.over, bare: G.bare };
      if (G.phase === 'ask') {
        const back = holdFocus();
        paintDeck();
        back();
        pulse($('#dial', els.app), 'stamped', 700);
      }
    } else if (k === 'fist') {
      // Armed: from now on the book alone is my answer (the server takes no chapter or verse from me this round).
      // What I had chosen of a chapter and a verse is dropped, their two keys are shut (pick.js: only), and the
      // punch key takes the skill's name.
      G.fist = true;
      if (G.phase === 'ask') {
        if (!G.bare) { G.sel.c = null; G.sel.v = null; }
        const back = holdFocus();
        paintDeck();
        back();
        toast(t('fisted'));
        const go = $('#go');
        if (go && !go.disabled) go.focus({ preventScroll: true });
      }
    }
    paintSkills();
    // on my own deck: the key answers the press, and the price goes up off my mana bar
    pulse($(`.skill[data-kind="${k}"]`, els.app), 'fired', 340);
    floatMp(G.cfg.skills[k].cost, false);
  }

  // ---------- a skill is used: what everyone sees ----------
  // Three beats. The first two are the same for every skill, so they read as one family; the third is each
  // skill's own.
  //   0 ms      The price leaves the caster's mana bar: motes drop out of the very part of the bar that is about to
  //             go, into the fighter (the dearer the skill, the more of them), and the fighter gathers itself. They
  //             leave one after another and all arrive together.
  //   CAST_MS   It is let go, all at once: the bar drops, the fighter flashes white and hops with an outline in its
  //             family's colour, a ring opens on the canvas under its feet, sparks fly out to the eight points of a
  //             compass, and the skill's plate (icon, name, what it cost) stands over its head.
  //   then      book: a shaft of gold light comes down on the caster from the big screen, dust going up it
  //             compass: a needle of gold motes swings once round the caster
  //             fist: bars shoot out of the caster the way it faces, and a star cracks where they end
  //             wipe: a wiper goes out from the caster to both ropes, and whoever it passes loses their colour as it
  //                   goes by (so the nearest is caught first)
  //             blackout: the lamps over the ring stutter, a fuse blows in the truss, and the dark runs out from the
  //                   caster to those it catches
  //             babel: a gold wiper goes out from the caster to both ropes, and whoever it passes is spun round
  // What it does to me (my slider wiped, my screen dead) happens when it reaches my fighter, not before.
  // Nothing here stops play: it is all drawn over the ring, the clock runs on, and the verse stays as it is for anyone
  // the skill has not caught. With motion turned down nothing flies: the plate shows, and what the skill does is
  // simply so.
  const pulses = new WeakMap();
  // play a one-shot look from its start, and take its class off again when it is over (left on, it would stand in the
  // way of the next look on the same element)
  function pulse(el, cls, ms) {
    if (!el || reduced) return;
    const set = pulses.get(el) || new Map();
    pulses.set(el, set);
    clearTimeout(set.get(cls));
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    set.set(cls, setTimeout(() => el.classList.remove(cls), ms));
  }
  // one small thing drawn over the arena; it is taken away when its motion ends
  function bit(cls, css = {}) {
    const el = document.createElement('i');
    el.className = cls;
    Object.assign(el.style, css);
    $('#fx').append(el);
    return el;
  }
  function fly(el, frames, opts) {
    const a = el.animate(frames, { fill: 'both', ...opts });
    a.onfinish = () => el.remove();
    a.oncancel = () => el.remove();
    return a;
  }
  // Where a fighter is, in the arena's own pixels: the middle of its body (x, y), the top of its head and its feet,
  // the top of everything it carries (head: its name is the highest), its mana bar, and how low the big screen hangs
  // (roof).
  function placeOf(el) {
    const host = $('#fx');
    if (!el || !host) return null;
    const box = host.getBoundingClientRect();
    const r = $('.fighter', el).getBoundingClientRect();
    const m = $('.mpb', el).getBoundingClientRect();
    const scr = $('#jumbo');
    return {
      x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top, top: r.top - box.top, foot: r.bottom - box.top, w: r.width, h: r.height,
      head: el.getBoundingClientRect().top - box.top, bar: { x: m.left - box.left, y: m.top - box.top, w: m.width },
      roof: scr ? scr.getBoundingClientRect().bottom - box.top : 0, W: box.width, side: el.dataset.side || 'l',
    };
  }
  function fieldBox() {
    const box = $('#fx').getBoundingClientRect();
    const f = $('#field').getBoundingClientRect();
    return { x: f.left - box.left, y: f.top - box.top, w: f.width, h: f.height };
  }
  function fx(d) {
    const f = G.pl.get(d.f);
    const was = f ? f.mp : 0;
    if (f && Number.isFinite(d.mp)) f.mp = d.mp;      // what it has left is so from now; its bar drops when the skill is let go
    const kind = d.kind;
    if (!Object.prototype.hasOwnProperty.call(G.cfg.skills, kind)) { if (f) markFighter(f); return; }
    if (f) logLine('lg_cast', { a: who(f), s: { text: t('s_' + kind), icon: pix(kind, 16), foe: !SELF.has(kind) } });
    const price = f && was > f.mp ? was - f.mp : G.cfg.skills[kind].cost;
    const to = !SELF.has(kind) && Array.isArray(d.to) ? d.to : [];
    for (const id of to) G.hex[kind].add(id);
    // Babel: the round's clock drops to what the server says is left (15 seconds), for everyone, the caster too
    if (Number.isFinite(d.left) && d.left < G.ends - Date.now()) {
      G.ends = Date.now() + d.left;
      lastWarn = -1;
      tick();
      pulse($('#clock'), 'cut', 700);
    }
    const from = ftEl(d.f);
    const at = placeOf(from);
    paintSkills();
    if (reduced || !at) {
      if (f) markFighter(f);
      if (at) plate(at, kind, price);
      sound.play(VOICE[kind]);
      for (const id of to) landOn(id, kind, f);
      return;
    }
    sound.play('charge');
    draw(from, at, kind, price, f ? f.mp / G.cfg.mp : 0);
    after(CAST_MS, () => {
      if (f) markFighter(f);
      release(from, at, kind, price);
      sound.play(VOICE[kind]);
      ENDING[kind](at, to, f);
    });
  }
  // beat one: the price leaves the bar. `left` is how full the bar will be afterwards (0 to 1).
  function draw(from, at, kind, price, left) {
    const cols = FAMILY[SELF.has(kind) ? 'self' : 'foe'];
    const n = clamp(Math.round(price / 12.5), 2, 8);
    const size = Math.max(3, Math.round(at.w / 12));
    const span = price / G.cfg.mp;
    for (let k = 0; k < n; k++) {
      const x0 = at.bar.x + at.bar.w * clamp(left + span * ((k + 0.5) / n), 0, 1);
      const x1 = at.x + ((k + 0.5) / n - 0.5) * at.w * 0.4;
      const wait = Math.round(110 * (k / n) ** 1.5);      // each leaves sooner after the one before
      const m = bit('mote', { width: `${size}px`, height: `${size}px`, background: cols[k % cols.length] });
      fly(m, [
        { transform: `translate(${x0}px, ${at.bar.y}px)` },
        { transform: `translate(${x0 + (k % 2 ? size * 2 : -size * 2)}px, ${at.bar.y - size * 3}px)`, offset: 0.3 },
        { transform: `translate(${x1}px, ${at.y}px)` },
      ], { duration: CAST_MS - wait, delay: wait, easing: 'linear' });
    }
    pulse(from, 'gather', CAST_MS + 40);
  }
  // beat two: it is let go
  function release(from, at, kind, price) {
    const cols = FAMILY[SELF.has(kind) ? 'self' : 'foe'];
    from.style.setProperty('--cast', cols[0]);
    from.classList.remove('gather');
    pulse(from, 'let-go', 500);
    pulse($('.mpb', from), 'spent', 300);
    // sparks to the eight points of a compass; the four straight ones are bigger and go further
    const size = Math.max(3, Math.round(at.w / 11));
    for (let k = 0; k < 8; k++) {
      const a = (Math.PI / 4) * k;
      const far = at.w * (k % 2 ? 0.7 : 0.98);
      const big = k % 2 ? size : size + 2;
      const px = (u) => `translate(${at.x + Math.cos(a) * far * u}px, ${at.y + Math.sin(a) * far * u}px)`;
      fly(bit('mote', { width: `${big}px`, height: `${big}px`, background: cols[k % cols.length] }),
        [{ transform: px(0.3), opacity: 1 }, { transform: px(1), opacity: 1, offset: 0.72 }, { transform: px(1.12), opacity: 0 }],
        { duration: k % 2 ? 300 : 360, easing: 'linear' });
    }
    plate(at, kind, price);
  }
  // the skill's plate over the caster's head: its icon, its name, what it cost
  function plate(at, kind, price) {
    const host = $('#fx');
    if (!host) return;
    const el = document.createElement('b');
    el.className = `cast-plate${SELF.has(kind) ? '' : ' foe'}`;
    el.innerHTML = `<i class="cp-ico">${pix(kind, 24)}</i><span class="cp-name">${esc(t('s_' + kind))}</span><i class="cp-cost num">-${price}</i>`;
    host.append(el);
    // over everything the fighter carries, but never on the big screen (the verse is being read there: for a fighter
    // at the back the plate stands on its own name instead), and never off the sides of the arena
    el.style.left = `${Math.round(clamp(at.x - el.offsetWidth / 2, 6, Math.max(6, at.W - el.offsetWidth - 6)))}px`;
    el.style.top = `${Math.round(Math.max(at.roof + 6, at.head - el.offsetHeight - 12))}px`;
    setTimeout(() => el.remove(), 1500);
  }
  // beat three, each skill's own. `at` is where the caster stands, `to` whom it catches.
  const ENDING = {
    // a shaft of gold light from the big screen down on the caster, and dust going up it
    book(at) {
      const w = Math.round(at.w * 0.84);
      const top = Math.min(at.roof, at.top);
      fly(bit('fx-beam', { left: `${Math.round(at.x - w / 2)}px`, top: `${Math.round(top)}px`, width: `${w}px`, height: `${Math.round(Math.max(0, at.foot - top))}px` }), [
        { clipPath: 'inset(0 0 100% 0)' },
        { clipPath: 'inset(0 0 0% 0)', offset: 0.22 },
        { clipPath: 'inset(0 0% 0 0%)', offset: 0.6 },
        { clipPath: 'inset(0 30% 0 30%)', offset: 0.8 },
        { clipPath: 'inset(0 50% 0 50%)' },
      ], { duration: 620, easing: 'linear' });
      const size = Math.max(3, Math.round(at.w / 13));
      [0, 40, 60, 130, 150, 240].forEach((wait, k) => {
        const x = at.x + (((k * 37) % 100) / 100 - 0.5) * w;
        const up = (y, o) => ({ transform: `translate(${x}px, ${y}px)`, opacity: o });
        fly(bit('mote', { width: `${size}px`, height: `${size}px`, background: GOLD[k % 3] }),
          [up(at.foot - size, 1), { ...up(at.top - at.h * 0.1, 1), offset: 0.8 }, up(at.top - at.h * 0.35, 0)],
          { duration: 440 + (k % 3) * 70, delay: wait, easing: 'linear' });
      });
    },
    // a needle of gold motes swings once round the caster, in steps, and settles
    compass(at) {
      const size = Math.max(3, Math.round(at.w / 12));
      const far = at.w * 0.62;
      for (let k = 0; k < 8; k++) {
        const spot = (turn) => { const a = (Math.PI / 4) * (k + turn * 8) - Math.PI / 2; return `translate(${Math.round(at.x + Math.cos(a) * far)}px, ${Math.round(at.y + Math.sin(a) * far * 0.8)}px)`; };
        fly(bit('mote', { width: `${size + (k % 2 ? 0 : 1)}px`, height: `${size + (k % 2 ? 0 : 1)}px`, background: GOLD[k % 3] }),
          [{ transform: spot(0), opacity: 0 }, { transform: spot(0), opacity: 1, offset: 0.1 }, { transform: spot(0.5), opacity: 1, offset: 0.55 }, { transform: spot(1), opacity: 1, offset: 0.85 }, { transform: spot(1), opacity: 0 }],
          { duration: 620, delay: k * 18, easing: 'steps(12, end)' });
      }
    },
    // the glove is cocked: three bars shoot out of the caster the way it faces, and a star cracks where they end
    fist(at) {
      const dir = at.side === 'r' ? -1 : 1;
      const u = Math.max(2, Math.round(at.w / 20));      // how thick a bar is
      [0, 40, 80].forEach((wait, j) => {
        const w = Math.round(at.w * (0.75 - j * 0.16));
        const x0 = dir > 0 ? at.x + at.w * 0.15 : at.x - at.w * 0.15 - w;
        const y = at.y + [0, -1, 1][j] * u * 3.5;
        const go = (far, o) => ({ transform: `translateX(${Math.round(dir * at.w * far)}px)`, opacity: o });
        fly(bit('fx-line', { width: `${w}px`, height: `${u}px`, background: j ? '#FFF9E1' : '#F0C04A', left: `${Math.round(x0)}px`, top: `${Math.round(y - u / 2)}px` }),
          [go(0, 0), { ...go(0.25, 1), offset: 0.3 }, { ...go(0.6, 1), offset: 0.8 }, go(0.75, 0)],
          { duration: 420 - wait, delay: wait, easing: 'linear' });
      });
      after(200, () => pow(at.x + dir * at.w * 1.05, at.y, false));
    },
    // a wiper goes out from the caster to both ropes; whoever it passes loses their colour as it goes by
    blank(at, to, f0) {
      const f = fieldBox();
      const speed = f.w / 440;      // pixels a millisecond
      // as tall as the fighters stand: from the highest name to the lowest pair of feet
      const all = $$('.ft', els.stageIn).map(placeOf).filter(Boolean);
      const top = Math.min(at.head, ...all.map((p) => p.head)) - 4;
      const foot = Math.max(at.foot, ...all.map((p) => p.foot)) + 6;
      for (const dir of [-1, 1]) {
        const end = dir < 0 ? f.x : f.x + f.w;
        const far = Math.abs(end - at.x);
        if (far < 12) continue;
        fly(bit(`fx-sweep${dir < 0 ? ' leftward' : ''}`, { top: `${Math.round(top)}px`, height: `${Math.round(foot - top)}px` }), [
          { transform: `translateX(${at.x}px)`, opacity: 1 },
          { transform: `translateX(${end}px)`, opacity: 1, offset: 0.92 },
          { transform: `translateX(${end}px)`, opacity: 0 },
        ], { duration: far / speed, easing: 'linear' });
      }
      for (const id of to) { const p = placeOf(ftEl(id)); after(p ? Math.abs(p.x - at.x) / speed : 0, () => landOn(id, 'blank', f0)); }
    },
    // a gold wiper goes out from the caster to both ropes; whoever it passes is spun round, as their verse is
    babel(at, to, f0) {
      const f = fieldBox();
      const speed = f.w / 440;      // pixels a millisecond
      const all = $$('.ft', els.stageIn).map(placeOf).filter(Boolean);
      const top = Math.min(at.head, ...all.map((p) => p.head)) - 4;
      const foot = Math.max(at.foot, ...all.map((p) => p.foot)) + 6;
      for (const dir of [-1, 1]) {
        const end = dir < 0 ? f.x : f.x + f.w;
        const far = Math.abs(end - at.x);
        if (far < 12) continue;
        fly(bit(`fx-sweep turn${dir < 0 ? ' leftward' : ''}`, { top: `${Math.round(top)}px`, height: `${Math.round(foot - top)}px` }), [
          { transform: `translateX(${at.x}px)`, opacity: 1 },
          { transform: `translateX(${end}px)`, opacity: 1, offset: 0.92 },
          { transform: `translateX(${end}px)`, opacity: 0 },
        ], { duration: far / speed, easing: 'linear' });
      }
      for (const id of to) { const p = placeOf(ftEl(id)); after(p ? Math.abs(p.x - at.x) / speed : 0, () => landOn(id, 'babel', f0)); }
    },
    // the lamps over the ring stutter, a fuse blows up in the truss, and the dark runs out from the caster
    dark(at, to, f0) {
      const arena = $('#arena');
      if (arena) { arena.classList.remove('flick'); void arena.offsetWidth; arena.classList.add('flick'); }
      const f = fieldBox();
      [[0.5, 0, 9], [0.2, 90, 6], [0.8, 130, 7]].forEach(([u, wait, n]) => after(wait, () => shower(f.x + f.w * u, Math.max(0, at.roof - 4), n)));
      const speed = f.w / 260;
      for (const id of to) { const p = placeOf(ftEl(id)); after(60 + (p ? Math.abs(p.x - at.x) / speed : 0), () => landOn(id, 'dark', f0)); }
    },
  };
  // It reaches someone: the plate for it comes up beside their bars, and they show it (the colour goes out of them
  // and falls as dust, or they are spun round, or the light goes off them). If it is me, it now does to me what it
  // does.
  function landOn(id, kind, by = null) {
    const p = G.pl.get(id);
    const el = ftEl(id);
    if (p) markFighter(p);
    if (el && !reduced) {
      pulse(el, kind === 'dark' ? 'dimmed' : kind === 'babel' ? 'turned' : 'wiped', kind === 'dark' ? 660 : 560);
      const at = kind === 'blank' ? placeOf(el) : null;
      if (at) {
        const size = Math.max(3, Math.round(at.w / 13));
        [0, 30, 50, 90, 100, 150].forEach((wait, k) => {
          const x = at.x + ((k + 0.5) / 6 - 0.5) * at.w * 0.8;
          const lean = k % 2 ? 3 : -3;
          fly(bit('mote', { width: `${size}px`, height: `${size}px`, background: ['#EEE1BA', '#B0B4A6', '#FFF9E1'][k % 3] }), [
            { transform: `translate(${x}px, ${at.top + at.h * (0.25 + ((k * 53) % 50) / 100)}px)`, opacity: 1 },
            { transform: `translate(${x + lean}px, ${at.foot - size}px)`, opacity: 1, offset: 0.85 },
            { transform: `translate(${x + lean * 2}px, ${at.foot - size}px)`, opacity: 0 },
          ], { duration: 340 + (k % 3) * 60, delay: wait, easing: 'linear' });
        });
      }
    }
    if (id === me.id && (G.phase === 'ask' || G.phase === 'wait')) suffer(kind, by);
    paintSkills();
  }
  // sparks that fall: from a blown fuse over the ring, from the foot of a screen that has just died
  function shower(x, y, n = 5) {
    if (reduced || !$('#fx')) return;
    for (let k = 0; k < n; k++) {
      const dx = (Math.random() - 0.5) * 46;
      const fall = 60 + Math.random() * 80;
      const size = k % 3 ? 4 : 6;
      fly(bit('mote', { width: `${size}px`, height: `${size}px`, background: ['#F0C04A', '#FFF9E1', '#EA8B3C'][k % 3] }), [
        { transform: `translate(${x}px, ${y}px)`, opacity: 1 },
        { transform: `translate(${x + dx * 0.6}px, ${y + fall * 0.3}px)`, opacity: 1, offset: 0.4 },
        { transform: `translate(${x + dx}px, ${y + fall}px)`, opacity: 0 },
      ], { duration: 380 + Math.random() * 300, delay: Math.random() * 120, easing: 'linear' });
    }
  }
  // My verse turns back to front: the glass flips over on its middle, and the words on its other face run the other
  // way. (They are swapped while it is edge-on.)
  function turnText() {
    const swap = () => { if (!G) return; G.back = true; G.shown = -1; typeTo(); };
    const box = $('#say');
    if (!box || reduced) { swap(); return; }
    pulse(box, 'turn', 340);
    after(160, swap);
  }
  // it has caught me
  function suffer(kind, by) {      // by: whoever used it
    if (G.fx[kind]) return;
    G.fx[kind] = true;
    sound.play('snared');
    buzz('bad');
    toast(t(kind === 'blank' ? 'blanked' : kind === 'babel' ? 'babeled' : 'darked', { a: by ? nameOf(by) : t('aFoe') }), 3000);
    if (kind === 'babel') { turnText(); return; }
    if (kind === 'dark') {
      paintScreen();
      paintSkills();      // my own two skills go dead with the screen
      const scr = $('#jumbo');
      const host = $('#fx');
      if (scr && host && !reduced) {
        scr.classList.remove('struck'); void scr.offsetWidth; scr.classList.add('struck');
        // and sparks drop from the foot of the dead screen
        const box = host.getBoundingClientRect();
        const r = scr.getBoundingClientRect();
        [[0.55, 0, 9], [0.2, 80, 6], [0.84, 150, 7]].forEach(([u, wait, n]) => after(wait, () => shower(r.left - box.left + r.width * u, r.bottom - box.top - 2, n)));
      }
    } else if (G.phase === 'ask') goBlank();
  }
  // My keys are taken away: one bare bar for the whole Bible is left, with only its two ends named. The thumb stands
  // over the place I had chosen (the middle of the book or the chapter, if that was as far as I had got), and what I
  // had chosen still stands until I move it; after that the bar alone says where I am.
  // They go as I watch: the three keys drop off the deck one after the other, and then the two names at the bar's
  // ends blink, because they are all that is left to go by.
  function barAt(sel) {
    if (sel.b === null) return null;
    const bk = bible.books[sel.b];
    const i = sel.c === null ? bible.starts[sel.b] + Math.floor(bk.n / 2)
      : sel.v === null ? bible.chapStart(sel.b, sel.c) + Math.floor(bk.ch[sel.c - 1] / 2) : bible.indexOf(sel.b, sel.c, sel.v);
    return (i + 0.5) / bible.total;
  }
  function goBlank() {
    G.at = barAt(G.sel);
    G.bare = true;
    const old = $('#picks', els.app);
    const ghost = old && !reduced ? old.cloneNode(true) : null;
    paintDeck();
    const well = $('.well.bare', els.app);
    if (ghost && well) {
      ghost.removeAttribute('id');
      ghost.classList.add('picks-ghost');
      ghost.inert = true;
      well.append(ghost);
      const keys = [...ghost.children];
      keys.forEach((el, k) => {
        const fall = el.animate([
          { transform: 'none', opacity: 1 },
          { transform: 'translateY(-6px)', opacity: 1, offset: 0.25 },
          { transform: 'translateY(72px)', opacity: 0 },
        ], { duration: 420, delay: 90 * k, easing: 'linear', fill: 'both' });
        if (k === keys.length - 1) fall.onfinish = () => ghost.remove();
      });
    }
    pulse($('#rod', els.app), 'wiped-now', 2000);
  }

  // the deck shows the keys while a verse is asked, and before the first one comes up (nothing on it works yet)
  const choosing = () => G.phase === 'ask' || G.phase === 'intro';
  function dropPicker() { if (picker) { picker.close(false); picker = null; } }
  // something was chosen in the chooser (pick.js has changed G.sel already)
  function onPick(sel) {
    if (!G || G.phase !== 'ask') return;
    paintKeys();
    if (sel.v !== null || G.fist) { const go = $('#go'); if (go && !go.disabled) go.focus({ preventScroll: true }); }      // nothing left to choose: the punch is next
    paintSkills();      // (Trace lights once a whole verse is chosen)
  }
  // My keys were taken: k is how far along the bare bar the thumb stands, and the verse that far through the Bible
  // is my answer
  function onRod(k) {
    if (!G || G.phase !== 'ask' || !G.bare) return;
    G.at = k;
    Object.assign(G.sel, bible.refAt(clamp(Math.floor(k * bible.total), 0, bible.total - 1)));
    paintKeys();
    const bar = $('#rod', els.app);
    if (bar) bar.setAttribute('aria-valuetext', `${Math.round(k * 100)}%`);
    paintSkills();
  }

  function paintDeck() {
    if (!G) return;
    const p = mine();
    rod = null;
    dropPicker();
    if (G.phase === 'over') return;
    if (!p) {
      els.app.innerHTML = `<section class="deck console bw-deck" data-phase="watch"><p class="waiting"><span class="blink">${t('watching')}</span></p></section>`;
      return;
    }
    const top = `<div class="bw-top">${barsHTML()}${skillsHTML()}</div>`;
    const hold = deckH ? ` style="min-height:${deckH}px"` : '';
    if (choosing()) {
      // the three keys; or, when a rival has taken them, the bare bar (a Testament that was told is still named over it)
      const given = G.cat !== null ? `<p class="well-gift"><b>${esc(t('set_' + G.cat))}</b></p>` : '';
      els.app.innerHTML = `
        <section class="deck console bw-deck" data-phase="ask"${G.bare ? ' data-bare' : ''}${G.phase === 'intro' ? ' inert' : ''}>
          ${top}
          ${G.bare ? `<div class="well bare">${given}<div id="rod" tabindex="0" role="slider" aria-label="${esc(t('rod'))}"></div></div>` : '<div class="picks" id="picks"></div>'}
          <div class="deck-row">${dialHTML()}<button class="btn punch key-go wide" id="go" type="button"></button></div>
        </section>`;
      if (G.bare) {
        rod = createRod({ root: $('#rod'), bible, lang, onChange: onRod, sets: G.cfg.cats });
        rod.pick({ level: 'blank', sel: { at: G.at } });
      } else {
        picker = createPicker({ root: $('#picks'), bible, lang, t, sets: G.cfg.cats, onChange: onPick });
        picker.set({ sel: G.sel, cat: G.cat, catName: G.cat !== null ? t('set_' + G.cat) : '', only: G.fist });
      }
      $('#go').addEventListener('click', () => punch());
      paintKeys();
      keyHome();
      const deck = $('.bw-deck', els.app);
      if (deckStale) { deckH = 0; deckStale = false; }
      deckH = Math.max(deckH, deck.offsetHeight);
      if (deckH) deck.style.minHeight = `${deckH}px`;
    } else if (G.phase === 'wait') {
      els.app.innerHTML = `
        <section class="deck console bw-deck" data-phase="wait"${hold}>
          ${top}
          <div class="bw-said well" id="bw-said"></div>
        </section>`;
      paintWait();
    } else {
      els.app.innerHTML = `
        <section class="deck console bw-deck" data-phase="show"${hold}>
          <div class="bw-top">${barsHTML()}</div>
          <div class="bw-sum well" id="bw-sum"></div>
        </section>`;
      paintBars();      // the bars first: the lane is fitted to the height they leave the well
      paintSum();
    }
    $$('.skill', els.app).forEach((b) => b.addEventListener('click', () => useSkill(b.dataset.kind)));
    if (tipFor && !tipFor.isConnected) hideTip();      // the deck was drawn anew under the note: its key is gone
    paintBars();
    paintSkills();
  }
  // What my Trace said, beside the punch: the verse it measured from (not off a bare bar), and which way the answer is
  // and how many verses away, with an arrow the way to go (the Bible runs left to right, Genesis to Revelation, as on
  // the lane): "100 verses later →", "← 100 verses earlier", "Exactly right!" (the user's words, 2026-12-20)
  function dialHTML() {
    const dial = G.dial;
    if (!dial) return '';
    return `<p class="dial-read${dial.way === 0 ? ' here' : ''}" id="dial">${dial.bare ? '' : `<small>${esc(selText(dial))}</small>`}<b>${dialLine(dial, t, pix('left', 14))}</b></p>`;
  }
  // after my punch: what I said, whom it is for, who is still thinking
  function paintWait() {
    const el = $('#bw-said');
    if (!el || !G || G.phase !== 'wait') return;
    const p = mine();
    const target = aimId() ? G.pl.get(aimId()) : null;
    const pending = G.ids.map((id) => G.pl.get(id)).filter((q) => !q.in).length;
    el.innerHTML = `
      <p class="said-ref"><span class="chip ${G.locked ? 'go' : 'warn'}">${icon(G.locked ? 'check' : 'cross', 18)}${t(G.locked ? (p.alive ? 'punched' : 'answered') : 'noPunch')}</span>${G.locked ? `<b>${G.blind ? '??' : esc(selText(G.locked))}</b>` : ''}</p>
      ${p.alive && G.locked && G.mode === 'ffa' ? `<p class="said-aim"><small>${t('target')}</small>${target ? `${fighterHTML(target.an, 'mini', false, target.w)}<b>${esc(nameOf(target))}</b>` : `<b>${t('anyone')}</b>`}</p>` : ''}
      <p class="said-wait">${pending > 0 ? `<span class="blink">${t('waitAll')}</span>` : ''}</p>`;
  }
  // ---------- while the round is settled: the lane ----------
  // Where everyone guessed (tape.js): one plain bar that is the Bible, Genesis to Revelation, the verse marked on it
  // in gold; my own guess hangs over the bar, the rivals' under it, each an animal's head. They are shown one after
  // another, the furthest from the verse first and the nearest last; a note sounds as each lands, a step higher
  // every time, and the post rings for the nearest.
  const given = (x) => x !== null && x !== undefined;
  const tape = createTape({ books: bible.books, bookName, fighters: FIGHTERS, fighterHTML, t });
  // the round as the lane wants it: the verse, and everyone who answered (a ghost's answer too)
  function tapeData() {
    const d = G.result;
    const tierOf = new Map(d.tiers.map(([id, tier, exact]) => [id, exact ? 'exact' : tier]));
    const who = (d.ans || []).filter(([id, b]) => G.pl.has(id) && bible.books[b]).map(([id, b, c, v]) => {
      const q = G.pl.get(id);
      const a = { b, c: given(c) ? c : null, v: given(v) ? v : null };
      return { id, name: nameOf(q), an: q.an, w: q.w, ...a, tier: tierOf.get(id) || 'miss', me: id === me.id, out: !q.alive, said: selText(a) };
    });
    // a battle royale: the gold frame is the round's winner's, the one whose punch put the others out (the server's
    // own settling, in hits), not merely the nearest head (2026-12-20)
    const win = G.mode === 'royale' ? ((d.hits || []).find((h) => h.out) || {}).f ?? null : undefined;
    return { ref: d.ref, truth: t('truth'), who, win };
  }
  // The lane is as big as the well lets it be: what is left of the well's height once a row of lines is under it.
  // My own verdict (what it got, and what I said) is the one line of words that goes with the lane. It stands in
  // the lane's top row, beside my head, wherever there is room for it there: the row is there anyway, and the lane
  // gets the height the line would take under it (on a phone that is the difference between heads one can read and
  // heads one cannot). On a narrow deck it is set in two short rows there, so that it nearly always fits. With no
  // room beside the head, or no head of mine (I never punched), it goes under the lane.
  // The verdict comes a moment after the lane is drawn, so its width is measured before it is there: the widest
  // verdict there is, with what I said.
  const TIERS = ['t_exact', 't_heavy', 't_hit', 't_graze', 't_miss', 't_none'];
  function layTape() {
    const el = $('#bw-sum');
    const root = el && $('#tape', el);
    if (!root || !G || !G.result) return;
    root.style.height = '0px';
    const lines = $('#sum-lines', el);
    const tight = el.clientWidth < 560;
    lines.style.cssText = '';
    // how wide it would be beside the head
    el.classList.remove('cap-l');
    el.classList.add('cap');
    el.classList.toggle('tight', tight);
    const kept = lines.innerHTML;
    const widest = TIERS.map((k) => t(k)).sort((a, b) => b.length - a.length)[0];
    lines.innerHTML = `<li class="tier"><b>${esc(widest)}</b>${G.locked ? `<span>${esc(selText(G.locked))}</span>` : ''}</li>`;
    const w = lines.firstElementChild.offsetWidth + 6;
    lines.innerHTML = kept;
    // how high it would be under the lane
    el.classList.remove('cap');
    const cs = getComputedStyle(el);
    const ls = getComputedStyle(lines);
    const lh = parseFloat(ls.lineHeight) || parseFloat(ls.fontSize) * 1.2;
    const pad = parseFloat(cs.paddingTop);
    const row = Math.max(lines.offsetHeight, Math.round(lh) + 2) + (parseFloat(cs.rowGap) || 0);
    // (a hat may stand out of the lane into the well's padding, not out of the well)
    const at = tape.lay(root, tapeData(), { h: el.clientHeight - pad - parseFloat(cs.paddingBottom), spill: Math.max(0, pad - 2), words: { w, row } });
    if (!at || at.under) return;
    el.classList.add('cap');
    el.classList.toggle('cap-l', at.side === 'l');
    // (one row: level with the frame round my head; two rows: with the whole head)
    const y = root.offsetTop + at.top + Math.round(at.size * (tight ? 0.5 : 0.67));
    const side = at.side === 'r' ? `left:${root.offsetLeft + at.x}px` : `right:${el.clientWidth - root.offsetLeft - root.offsetWidth + at.x}px`;
    lines.style.cssText = `top:${y}px;${side}`;
  }
  // while the round is settled: the lane, and with it what my own answer was and what it got
  function paintSum() {
    const el = $('#bw-sum');
    if (!el || !G || !G.result) return;
    if (!$('#tape', el)) {
      el.classList.add('has-tape');
      const d = tapeData();
      el.innerHTML = `${tape.html(d)}<ul class="sum-lines" id="sum-lines"></ul>`;
      layTape();
      // The reveal is heard as well: a note as each head lands, climbing the scale so that the last note before the
      // bell is always the same high one, and the bell itself for the nearest. Once for a round, however often the
      // lane is drawn again; with reduced motion nothing moves, so only the bell.
      const tm = tape.timing(d);
      if (tm.n && G.rang !== G.result) {
        G.rang = G.result;
        const bell = () => { sound.play(tm.mine ? 'nearMe' : 'near'); if (tm.mine) buzz('ok'); };
        if (reduced) { if (tm.ring) bell(); } else {
          tm.lands.forEach((at, k) => {
            if (tm.ring && k === tm.n - 1) after(at, bell);
            else after(at, () => sound.note(Math.max(0, 9 - (tm.n - 2) + k), 0.8));
          });
        }
      }
    }
    $('#sum-lines', el).innerHTML = G.sum.map((s) => `<li class="${s.cls}">${s.html}</li>`).join('');
  }
  const say = (cls, html) => { G.sum.push({ cls, html }); paintSum(); };

  // The punch goes with whatever has been chosen: the server counts a book alone as "the same book" at best, a
  // chapter as "the same chapter". It never waits for a rival to be chosen.
  function paintKeys() {
    const go = $('#go');
    const p = mine();
    if (!go || !G || !p) return;
    const word = t(!p.alive ? 'answer' : G.fist ? 'punchFist' : 'punch');
    if (go.dataset.act !== word) {
      go.dataset.act = word;
      // (how much a punch thrown now is worth: not in a battle royale, where nothing is punched for health)
      go.innerHTML = `<span>${esc(word)}</span>${G.mode === 'royale' ? '' : `<b class="num speed">${speedText}</b>`}`;
    }
    go.disabled = G.sel.b === null;
  }
  // With or without a rival chosen: with none, the server picks one of those still standing at random.
  async function punch(late = false) {
    const p = mine();
    if (!G || G.phase !== 'ask' || !p || G.sel.b === null) return;
    const room = env.room();
    const r = G.r;
    const aim = aimId();
    G.phase = 'wait';
    G.locked = G.fist ? { b: G.sel.b, c: null, v: null } : { ...G.sel };      // the Iron Fist: the book alone
    G.blind = G.bare;      // punched off the bare bar: I am not told where it fell until the round is settled
    els.rim.classList.remove('on');
    sound.play('land');
    buzz('tap');
    const el = ftEl(me.id);
    if (el && !reduced) { el.classList.remove('jab'); void el.offsetWidth; el.classList.add('jab'); setTimeout(() => el.classList.remove('jab'), 400); }
    paintDeck();
    markAll();
    const res = await room.send('bw:answer', { r, b: G.locked.b, c: G.locked.c, v: G.locked.v, aim, ...(late === true ? { late: true } : {}) });
    if (!G || G.r !== r || G.phase !== 'wait') return;
    if (res.ok) return;
    if (res.code === 'unavailable' && Date.now() < G.ends) {
      // it never got there: hand the choice back
      G.phase = 'ask';
      G.locked = null;
      sound.play('wrong');
      toast(t('e_net'));
      paintDeck();
      markAll();
    } else if (res.code !== 'unavailable') sync();      // refused: what the server has of me is what holds
  }

  // ---------- a round is settled ----------
  function settleRows(d) {
    for (const [id, hp, mp, alive] of d.pl) { const p = G.pl.get(id); if (p) { p.hp = hp; p.mp = mp; p.alive = !!alive; } }
    if (G.tm && Array.isArray(d.tm)) G.tm = [Number(d.tm[0]) || 0, Number(d.tm[1]) || 0];
    markAll();
    paintTeams();
    paintHud();
  }
  function burst(x, y, n = 10, colors = ['#F0C04A', '#E45841', '#FFF9E1']) {
    const host = $('#fx');
    if (!host || reduced) return;
    for (let k = 0; k < n; k++) {
      const s = document.createElement('i');
      s.className = 'spark';
      s.style.background = colors[k % colors.length];
      host.append(s);
      const a = (Math.PI * 2 * k) / n + Math.random() * 0.5;
      const far = 30 + Math.random() * 50;
      const fly = s.animate([
        { transform: `translate(${x}px, ${y}px)`, opacity: 1 },
        { transform: `translate(${x + Math.cos(a) * far}px, ${y + Math.sin(a) * far + 18}px)`, opacity: 0 },
      ], { duration: 520 + Math.random() * 260, easing: 'linear' });
      fly.onfinish = () => s.remove();
    }
  }
  // the drawn star where a punch lands (a bigger burst for a heavy one): it is there for a moment, over the sparks
  function pow(x, y, big, gold = false) {
    const host = $('#fx');
    if (!host || reduced) return;
    const s = document.createElement('i');
    s.className = `pow${big ? ' big' : ''}${gold ? ' gold' : ''}`;
    s.style.left = `${x}px`;
    s.style.top = `${y}px`;
    host.append(s);
    setTimeout(() => s.remove(), 320);
  }
  const spotOf = (el) => {
    const host = $('#fx');
    if (!el || !host) return null;
    const box = host.getBoundingClientRect();
    const r = $('.fighter', el).getBoundingClientRect();
    return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top };
  };

  function result(d) {
    clearTimers();
    clearInterval(ticker);
    cancelAnimationFrame(typing);
    els.rim.classList.remove('on');
    const A = G.cfg.anim;
    G.phase = 'show';
    G.result = d;
    G.sum = [];
    paintHud();
    markAll();
    paintDeck();
    // the screen switches to where the verse is from
    const refEl = $('#jumbo-ref');
    if (refEl) refEl.textContent = refText(d.ref);
    screen('ref');
    sound.play('turn');
    let at = A.reveal ?? 1200;

    // everyone's verdict, over their heads
    after(at, () => {
      d.tiers.forEach(([id, tier, exact], k) => after(k * 70, () => {
        const el = ftEl(id);
        pop(el, t(exact ? 't_exact' : 't_' + tier), `tier ${exact ? 'best' : tier}`);
        if (exact) pulse(el, 'gilded', 760);
        const q = G.pl.get(id);
        if (tier === 'miss' && q && q.alive) whiff(el);
      }));
      if (d.tiers.some(([id, tier]) => tier === 'miss' && G.pl.get(id) && G.pl.get(id).alive)) after(120, () => sound.play('swing'));
      const row = d.tiers.find((x) => x[0] === me.id);
      if (!row) return;
      const [, tier, exact] = row;
      // the daily duel: what this verse was worth goes on the scale
      const got = Array.isArray(d.pts) ? d.pts.find((x) => x[0] === me.id) : null;
      if (got) { const p = mine(); if (p) p.pt = got[2]; riseTo(got[2]); }
      // rounds in a row in which I named the right book or better: a word at my own feet from the second on. It is
      // only a word: it changes nothing. A round I sat out, or a worse guess, ends it.
      const good = exact || tier === 'heavy' || tier === 'hit';
      G.streak = good ? (G.streakR === d.r - 1 ? G.streak : 0) + 1 : 0;
      G.streakR = d.r;
      if (G.streak >= 2) after(340, () => pop(ftEl(me.id), G.streak >= 4 ? t('onFire') : t('combo', { n: G.streak }), `combo${G.streak >= 4 ? ' fire' : ''}`));
      say(`tier ${tier}`, `<b>${t(exact ? 't_exact' : 't_' + tier)}</b>${G.locked ? `<span>${esc(selText(G.locked))}</span>` : ''}`);
      if (exact) { sound.play('win'); buzz('ok'); } else if (tier === 'heavy' || tier === 'hit') { sound.play('right'); buzz('ok'); } else if (tier === 'graze') sound.play('select'); else sound.play('wrong');
    });
    at += A.tiers;

    // the punches, the best first (each told in the log as it lands, with how well its thrower guessed)
    const tierOf = new Map(d.tiers.map(([id, tier, exact]) => [id, exact ? 'exact' : tier]));
    for (const h of d.hits) {
      const when = at;
      after(when, () => playHit(h, d.per, tierOf.get(h.f)));
      at += d.per;
    }

    // the mana everyone earned
    after(at - 200, () => { for (const [id, , mp] of d.pl) { const p = G.pl.get(id); if (p) { p.mp = mp; markFighter(p); } } });

    // whoever is out of health goes down, and comes back as a ghost
    if (d.ko.length) {
      after(at, () => {
        sound.play('faint');
        for (const id of d.ko) {
          const el = ftEl(id);
          const p = G.pl.get(id);
          if (G.mode !== 'royale') { pop(el, t('ko'), 'tier ko'); if (p) logLine('lg_ko', { b: who(p) }); }
          if (el && !reduced) el.classList.add('ko');
          after(A.ko - 500, () => { if (p) { p.alive = false; p.hp = 0; } if (el) el.classList.remove('ko'); markAll(); paintHud(); });
          if (id === me.id && !d.win) after(A.ko - 300, () => { toast(t('ghost'), 4200); buzz('bad'); });
        }
      });
      at += A.ko;
    }
    after(at, () => settleRows(d));

    if (d.win) {
      after(at, () => {
        // (a team duel: the whole winning team)
        for (const p of G.pl.values()) if (p.id === d.win || (G.tm && Number.isInteger(d.wt) && p.team === d.wt)) { const el = ftEl(p.id); if (el) el.classList.add('win'); }
        screen('card', 'win');
        // (whoever fought and did not win hears another tune)
        const my = mine();
        const won = !my || my.id === d.win || (G.tm && Number.isInteger(d.wt) && my.team === d.wt);
        sound.play(won ? 'evolve' : 'lose');
        // the daily duel: a knockout counts the verses that were left as full marks
        const mineF = Array.isArray(d.final) ? d.final.find((f) => f.id === me.id) : null;
        if (G.cfg.daily && mineF && mineF.bonus > 0) { const p = mine(); if (p) { p.pt = mineF.sc; pop(ftEl(me.id), `+${fmtN(mineF.bonus)}`, 'tier exact'); riseTo(p.pt); } }
        const host = $('#fx');
        if (host && !reduced) {
          const box = host.getBoundingClientRect();
          for (let k = 0; k < 9; k++) after(k * 380, () => { burst(box.width * (0.12 + Math.random() * 0.76), box.height * (0.1 + Math.random() * 0.45), 12, ['#F0C04A', '#E68C9E', '#61BAC6', '#BAC94F', '#FFF9E1']); if (won && k % 2 === 0) sound.play('coin'); });
        }
      });
      after(at + A.win - 500, () => { G.phase = 'over'; G.final = d.final; renderFinal(); });
    }
  }

  // A miss: the glove goes out where it stands, into the air, and a gust goes by it. Nobody is touched.
  function whiff(el) {
    if (!el || reduced) return;
    const p = spotOf(el);
    const dir = el.dataset.side === 'r' ? -1 : 1;
    pulse(el, 'whiff', 670);
    if (!p) return;
    const w = $('.fighter', el).getBoundingClientRect().width;
    [0, 50, 100].forEach((wait, j) => {
      const long = Math.round(w * (0.55 - j * 0.12));
      const x = p.x + dir * w * 0.45 - (dir < 0 ? long : 0);
      fly(bit('fx-gust', { width: `${long}px`, left: `${Math.round(x)}px`, top: `${Math.round(p.y + [0, -1, 1][j] * w * 0.17)}px` }), [
        { transform: 'translateX(0)', opacity: 0 }, { transform: `translateX(${dir * w * 0.12}px)`, opacity: 0.9, offset: 0.3 }, { transform: `translateX(${dir * w * 0.5}px)`, opacity: 0 },
      ], { duration: 300, delay: 140 + wait, easing: 'linear' });
    });
  }
  // How a punch looks and sounds, by how well its thrower guessed (the server's own tiers). stop: how long the two
  // stand still at the moment it lands, for the eye only; it comes out of this punch's own time (`per`), so nothing
  // after it is late, and the game itself waits for nothing.
  const LANDS = {
    graze: { stop: 0, sparks: 3, big: false, shake: 0, sound: 'hitLight' },
    hit: { stop: 0, sparks: 6, big: false, shake: 0, sound: 'hurt' },
    heavy: { stop: 60, sparks: 9, big: true, shake: 2, sound: 'hitHeavy' },
    exact: { stop: 90, sparks: 14, big: true, shake: 3, sound: 'hitPerfect', gold: true },
  };
  // the ring alone jolts, a few pixels and at once over (never the page, the verse or the deck)
  function jolt(px) {
    const ring = $('#field');
    if (!ring || reduced || !px) return;
    ring.animate([{ translate: '0 0' }, { translate: `${-px}px ${px}px` }, { translate: `${px}px 0` }, { translate: `${-px / 2}px 0` }, { translate: '0 0' }], { duration: 150, easing: 'steps(5, end)' });
  }
  // one punch: the fighter turns to its target, runs at it, lands it, and walks back
  function playHit(h, per, tier = 'hit') {
    const land = LANDS[tier] || LANDS.hit;
    const stop = reduced ? 0 : land.stop;
    const run = per - stop;
    const a = ftEl(h.f);
    const b = ftEl(h.t);
    const target = G.pl.get(h.t);
    let dir = 1;
    if (a && b) {
      const ra = $('.fighter', a).getBoundingClientRect();
      const rb = $('.fighter', b).getBoundingClientRect();
      const dx = rb.left + rb.width / 2 - (ra.left + ra.width / 2);
      const dy = rb.bottom - ra.bottom;
      const dist = Math.hypot(dx, dy) || 1;
      const reach = Math.max(0, dist - rb.width * 0.62);
      dir = dx < 0 ? -1 : 1;
      if (!reduced) {
        a.style.setProperty('--dx', `${(dx / dist) * reach}px`);
        a.style.setProperty('--dy', `${(dy / dist) * reach}px`);
        a.style.setProperty('--per', `${run}ms`);
        a.dataset.turn = dir < 0 ? 'l' : 'r';
        a.classList.remove('lunge');
        void a.offsetWidth;
        a.classList.add('lunge');
        after(per, () => { a.classList.remove('lunge'); delete a.dataset.turn; });
      }
    }
    after(run * 0.4, () => {
      // the two of them stand still for a blink as it lands, and the one hit is white meanwhile
      if (stop) for (const el of [a, b]) pulse(el, 'held', stop);
      // (a team duel: the punch comes off the target's team bar · a battle royale: it only knocks the furthest out)
      if (target && G.tm) { G.tm[target.team] = h.hp; for (const q of G.pl.values()) if (q.team === target.team) q.hp = h.hp; paintTeams(); joltTeam(target.team); paintBars(); }
      else if (target && !h.out) { target.hp = h.hp; markFighter(target); if (duo()) { paintTeams(); joltTeam(G.ids.indexOf(target.id)); } }
      if (h.out) pop(b, t('out'), 'tier ko'); else if (h.d > 0) pop(b, `-${h.d}`, `dmg ${LANDS[tier] ? tier : 'hit'}`);
      // the log: who hit whom, and how hard (a punch that did nothing is not told)
      const thrower = G.pl.get(h.f);
      if (thrower && target && (h.out || h.d > 0)) {
        const key = h.out ? 'lg_out' : ['exact', 'heavy', 'hit', 'graze'].includes(tier) ? `lg_${tier}` : 'lg_hit';
        logLine(key, { a: who(thrower), b: who(target), n: h.out ? 0 : h.d });
      }
      if (b && !reduced) { b.style.setProperty('--kx', String(dir)); b.classList.toggle('soft', tier === 'graze'); b.classList.remove('hurt'); void b.offsetWidth; b.classList.add('hurt'); }
      sound.play(h.out && !land.big ? 'hitHeavy' : land.sound);
      const spot = spotOf(b);
      if (spot) { burst(spot.x, spot.y, land.sparks, land.gold ? ['#F0C04A', '#FFF9E1', '#F6DD93'] : undefined); if (tier !== 'graze') pow(spot.x, spot.y, land.big || !!h.out, land.gold); }
      jolt(h.out ? 3 : land.shake);
      if (h.t === me.id) { buzz('bad'); flashHit(h.out ? 1 : h.d / ((G.cfg.top || 1000) * 2.2)); }
    });
  }
  // I have been hit: the edges of the whole screen glow red and fade, redder for a harder punch
  function flashHit(d) {      // d: how hard, 0 to 1 (1 = about two full punches in one round, or a knockout)
    const el = els.rim;
    el.style.setProperty('--pow', String(clamp(0.4 + d, 0.4, 1)));
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  }

  // ---------- the end ----------
  function renderFinal() {
    if (!G || !G.final) return;
    clearTimers();
    clearInterval(ticker);
    rod = null;
    dropPicker();
    if (flog) flog.show(false);
    env.show('final');
    const rows = G.final;
    // a Champion's Road bout ends on the road's own screen (road.js): won or lost, and what comes next
    if (Number.isInteger(G.cfg.road) && env.roadFinal) {
      const mineRow = rows.find((f) => f.id === me.id);
      env.roadFinal({ stage: G.cfg.road, win: !!mineRow && mineRow.place === 1, rounds: G.r, row: mineRow || null });
      return;
    }
    // the daily duel ends on its own screen (app.js: the score, the day's board, or what signing in would give)
    if (G.cfg.daily && env.dailyFinal) {
      const mineRow = rows.find((f) => f.id === me.id);
      const foe = G.ids.map((id) => G.pl.get(id)).find((p) => p.id !== me.id);
      env.dailyFinal({ cfg: G.cfg.daily, row: mineRow || null, win: !!mineRow && mineRow.place === 1, rounds: G.r, foe: foe ? foe.an : 0 });
      return;
    }
    const duel = !!G.cfg.cpu;      // solo: one fight with the computer
    const champ = G.pl.get(rows[0].id);
    // a team duel: the winning team stands on the card together
    const wonTeam = G.tm ? (rows[0].tm === 1 ? 1 : 0) : -1;
    const champs = wonTeam >= 0 ? rows.filter((f) => f.tm === wonTeam).map((f) => G.pl.get(f.id)).filter(Boolean) : champ ? [champ] : [];
    // Each fighter's four numbers (the user's list, 2026-12-13), all counted by the server:
    //   accuracy: how near the guesses were: the very verse is 100%, 8,786 verses off (where solo's score reaches 0) or
    //   more is 0%, a straight line between (2026-12-19, the user's rule; the server works it out: site/brawl.js accOf)
    //   avg. time: seconds from the verse appearing to the punch (the whole clock for a round with no punch)
    //   books: rounds with the right book (a right chapter or verse counts too) · verses: rounds with the very verse
    const stat = (label, value) => `<span class="st"><small>${label}</small><b class="num">${value}</b></span>`;
    const secs = (n) => (Number.isFinite(n) ? `${n.toFixed(1)}<i class="u">${t('f_s')}</i>` : '–');
    els.stageIn.innerHTML = `
      <article class="dialog final-card bw-final">
        <span class="who"><span class="chip gold">${icon('crown', 18)}${t('winner')}</span></span>
        <div class="bw-champ${champs.length > 1 ? ' many' : ''}" style="--n:${champs.length || 1}">${champs.map((c) => fighterHTML(c.an, 'win', false, c.w)).join('')}</div>
        <p class="bw-champ-name">${wonTeam >= 0 ? esc(t('teamWin', { x: t('team' + wonTeam) })) : champ ? esc(nameOf(champ)) : ''}</p>
        <p class="final-sub"><span class="chip game">${duel ? `${t('m_solo')} · ${t('lv_' + G.cfg.cpu)}` : t('m_' + G.mode)}</span><span class="chip game">${t('rounds', { n: G.r })}</span></p>
      </article>`;
    els.app.innerHTML = `
      <div class="col final">
        <div class="final-keys">
          ${env.isHost() ? `<button class="btn wide" id="again" type="button">${t('again')}</button>` : `<p class="waiting"><span class="blink">${t('waitHost')}</span></p>`}
          ${rows.some((f) => f.id === me.id) && env.share && !duel ? `<button class="btn alt" id="share" type="button">${t('share')}</button>` : ''}
        </div>
        <section class="standings"><ol class="board bw-board">${rows.map((f) => {
    const p = G.pl.get(f.id);
    if (!p) return '';
    return `<li class="${f.id === me.id ? 'me' : ''}"${G.tm ? ` data-team="${f.tm === 1 ? 1 : 0}"` : ''}><span class="rank">${G.tm ? `<i class="team-dot" title="${esc(t('team' + (f.tm === 1 ? 1 : 0)))}"></i>` : medal(f.place)}</span><span class="who">${fighterHTML(p.an, 'mini', false, p.w)}<span class="nm">${esc(nameOf(p))}</span>${p.ch ? champBadge(true) : ''}</span><span class="sts">${stat(t('f_acc'), `${f.acc ?? 0}%`)}${stat(t('f_sec'), secs(f.sec))}${stat(t('f_book'), f.book ?? 0)}${stat(t('f_exact'), f.exact ?? 0)}</span></li>`;
  }).join('')}</ol></section>
        <div class="final-acts"><button class="back" id="back" type="button">${icon('back', 18)}${t(duel ? 'back' : 'leave')}</button></div>
      </div>`;
    $('#back').addEventListener('click', () => env.leave());
    const again = $('#again');
    if (again) { again.addEventListener('click', () => env.again()); again.focus({ preventScroll: true }); }
    // my own result, to pass on (share.js): my place and my four numbers, nobody else's
    const shareKey = $('#share');
    const mineRow = rows.find((f) => f.id === me.id), mineP = G.pl.get(me.id);
    if (shareKey && mineRow && mineP) shareKey.addEventListener('click', () => env.share({
      mode: 'brawl', kind: G.mode, an: mineP.an, wear: mineP.w, place: mineRow.place, of: rows.length, won: mineRow.place === 1,
      acc: mineRow.acc ?? 0, sec: Number.isFinite(mineRow.sec) ? mineRow.sec : null, book: mineRow.book ?? 0, exact: mineRow.exact ?? 0,
    }));
  }

  // ---------- the keyboard ----------
  // Abilities by where their keys are (keys.js): Q W E are my own three, A S D the three for the others, in the
  // order they stand on the deck. A key is the same as a press on the ability's button: it goes through useSkill(),
  // which refuses what a press would refuse and says why. (1 to 6 still cast them too, as they did before; not while
  // a chooser is up, where a number typed is a chapter or a verse.)
  // B, C and V open the choosers of books, chapters and verses (pick.js: in one, the arrows walk the buttons, a number
  // typed goes to it, Enter or Space chooses, Esc shuts it); Enter punches. On the bare bar the arrows move the thumb.
  // A key held down does nothing more than its first press.
  function key(e) {
    if (!G || !mine()) return false;
    const k = e.key;
    const casting = G.phase === 'ask' || G.phase === 'wait';
    // the letters first: with a chooser up they still cast (the chooser comes back up afterwards: holdFocus())
    const kind = casting ? skillOf(e) : null;
    if (kind) { if (!e.repeat) useSkill(kind); return true; }
    // the chooser next, while it is up: a number typed there is a chapter or a verse
    if (G.phase === 'ask' && picker && picker.isOpen && picker.key(e)) return true;
    // (the three for the others can still be thrown after my own punch is in)
    if (/^[1-6]$/.test(k) && casting) { if (!e.repeat) useSkill(SKILLS[Number(k) - 1]); return true; }
    // Esc first takes the aim off whoever I had chosen (the next one asks to leave)
    if (k === 'Escape' && casting && G.aim && living().filter(canAim).length > 1) { setAim(null); return true; }
    if (G.phase !== 'ask') return false;
    if (k === 'Enter') { const b = $('#go'); if (b && !b.disabled && !e.repeat) b.click(); return true; }
    if (picker && picker.key(e)) return true;
    if ((k === 'ArrowLeft' || k === 'ArrowRight') && rod) { rod.step((k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)); return true; }
    if ((k === 'Home' || k === 'End') && rod) { rod.step(k === 'Home' ? -99999 : 99999); return true; }
    return false;
  }

  // the language changed: say everything again
  function render() {
    if (!G) return;
    if (G.phase === 'over') { renderFinal(); return; }
    if (choosing()) deckH = 0;      // painted again (a new language): the keys are measured again as they are now
    paintRing();
    paintHud();
    paintScreen();
    paintDeck();
    paintScale();
    tick();
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && G && G.phase !== 'over') sync(); });

  // watching(id): a fight is on and this person is not one of its fighters (their chat gets the [Spectator] tag, 2026-12-24)
  return { on, sync, render, key, close, refresh() { if (rod) rod.refresh(); }, watching(id) { return !!G && G.phase !== 'over' && !G.pl.has(id); }, get active() { return !!G; }, get over() { return !!G && G.phase === 'over'; } };
}
