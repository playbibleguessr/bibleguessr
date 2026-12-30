// BibleGuessr: one verse is shown, you say where in the Bible it is, and you score by how close you are.
//
// What lives where:
//   data.json      the 66 books and how many verses each chapter has
//   context.json   a line about each chapter, shown with the answer when the server has no note about the verse
//   levels.json    which verses are easy, normal and hard
//   /bible/verses  the server's copy of every verse in the Bible; the game asks it for the few verses it needs
//                  (both are built by bible-tools/build_bible.py from the Berean Standard Bible and the Chinese Union Version)
//   pick.js        the picker: three keys (book, chapter, verse) and the chooser each one opens
//   rod.js         the rod: the track of the 66 books, where the answer is marked once a verse is answered
//   net.js         multiplayer rooms
//   app.js         this file: the rules, the screens, solo play and the host's side of a room
// The look (colours, buttons, the dialogue window, the pixel icons) is shared with the other games:
// /css/arcade.css and /js/arcade.js. bible.css only lays this game's screens out.
import { createRod, SETS } from '/bible/rod.js';
import { createPicker } from '/bible/pick.js';
import { skillOf, keycap, keyLabel, codeOf, finePointer, usingKeys } from '/bible/keys.js';
import { openRoom, identify, isLive, goLive, palsOnline, invite, onInvite, onAccount } from '/bible/net.js';
import { lifeBehind } from '/js/life.js';
import { sceneFrame, watchScene, followScene } from '/bible/scene.js';
import { createBrawl, FIGHTERS, fighterHTML, skillGuideHTML, skillPix, dialLine } from '/bible/brawl.js';
import { createGym } from '/bible/gym.js';
import { createHall } from '/bible/hall.js';
import { createChat } from '/bible/chat.js';
import { createFightLog } from '/bible/fightlog.js';
import { createPapers } from '/bible/papers.js';
import { createAccount } from '/bible/account.js';
import { createShop, shopIcon } from '/bible/shop.js';
import { createShare } from '/bible/share.js';
import { createRoad } from '/bible/road.js';
import { createDaily } from '/bible/daily.js';
import { zoomSnap, zoomPlay, zoomStop, GLIDE } from '/bible/zoom.js';
import { leavesOnMenu } from '/bible/leaves.js';
import { dressed, ready, PAD_X } from '/bible/wardrobe.js';
import { wearKey } from '/bible/wardrobe.js';
import { sound, haptic, icon, avatar, ditherBehind, themeVar, countTo, toast, barTools, getLang, playerName, medal, trophy } from '/js/arcade.js';

// ---------- the rules ----------
const TOP = 3000;        // points for naming the exact verse
const HALF = 700;        // every 700 verses of distance halves the score; past about 8,800 it rounds down to 0
const scoreFor = (distance) => Math.round(TOP * Math.pow(0.5, distance / HALF));

// ---------- small helpers ----------
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
// A buzz on a phone, but only once the player has touched the page: before that the browser refuses and says so in the console.
const buzz = (kind) => { if (!navigator.userActivation || navigator.userActivation.hasBeenActive) haptic(kind); };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const store = {
  get(key, fallback) { try { const v = localStorage.getItem(key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } },
};
// ---------- invite links (the Hearthside series, 2026-12-24) ----------
// /?i=<code> is a friend's invitation (their friend code). The code is kept in this browser for two weeks and handed
// to the server once I am signed in (sendRef, from the sign-in's onChange); the server counts it only for a new
// account, and only once that account has finished a game (site/accounts.js: inviteDo, SERIES). The address loses
// the code at once, so it is not shared on by mistake. Since 2026-12-28 the address on a shared result carries it too
// (share.js), and the strip that says who invited me shows only in the tab that opened such a link (REF_TAB): a code
// remembered from an earlier link still counts when I sign up, but it no longer puts that friend's name over a page
// somebody else sent me to (the user opened a shared daily duel and read the name of an older inviter).
const REF_KEY = 'clack-bible-ref';
const REF_TAB = 'clack-bible-ref-tab';
let refHere = '';      // the code of the link this tab was opened by
try { refHere = sessionStorage.getItem(REF_TAB) || ''; } catch { /* no storage */ }
const REF_VIEWS = ['menu', 'setup', 'rooms'];
const NUDGE_KEY = 'clack-bible-nudge-off';      // the accounts that shut the menu's invite bubble on this browser
let nudgeEl = null;      // where the link's strip may show (refCall)
let refEl = null, refWho = null, refAsking = false;
{
  const q = new URLSearchParams(location.search);
  if (q.has('i')) {
    const c = String(q.get('i') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (/^[A-HJKMNP-Z2-9]{8}$/.test(c)) { store.set(REF_KEY, { c, t: Date.now() }); refHere = c; try { sessionStorage.setItem(REF_TAB, c); } catch { /* no storage */ } }
    q.delete('i');
    history.replaceState(history.state, '', `${location.pathname}${q.toString() ? `?${q}` : ''}${location.hash}`);
  }
}

// ---------- the Bible ----------
const [raw, rawLevels] = await Promise.all([
  fetch('/bible/data.json').then((r) => r.json()).catch(() => null),
  fetch('/bible/levels.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
]);
if (!raw) {
  const zh = getLang() === 'zh';
  document.querySelector('#app').innerHTML = `<section class="panel oops"><p class="lead">${zh ? '游戏加载失败' : "Couldn't load the game."}</p><button class="btn" onclick="location.reload()">${zh ? '重试' : 'Try again'}</button></section>`;
  throw new Error('data.json did not load');
}
const bible = (() => {
  const books = raw.books.map((b) => ({ ...b, n: b.ch.reduce((a, c) => a + c, 0) }));
  const starts = [];
  const chapters = [];   // every chapter in order: { b, c, start, n }
  let at = 0;
  books.forEach((bk, b) => {
    starts.push(at);
    bk.ch.forEach((n, c) => { chapters.push({ b, c: c + 1, start: at, n }); at += n; });
  });
  const chapterIndex = [];
  let k = 0;
  books.forEach((bk) => { chapterIndex.push(k); k += bk.ch.length; });
  const chapStart = (b, c) => chapters[chapterIndex[b] + c - 1].start;
  const groups = raw.groups.map((g, gi) => {
    const mine = books.map((bk, b) => (bk.g === gi ? b : -1)).filter((b) => b >= 0);
    return { ...g, start: starts[mine[0]], n: mine.reduce((a, b) => a + books[b].n, 0) };
  });
  // a place in the whole Bible -> book, chapter, verse
  const refAt = (i) => {
    let lo = 0;
    let hi = chapters.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (chapters[mid].start <= i) lo = mid; else hi = mid - 1; }
    const ch = chapters[lo];
    return { b: ch.b, c: ch.c, v: i - ch.start + 1 };
  };
  const indexOf = (b, c, v) => chapStart(b, c) + v - 1;
  const ntStart = starts[books.findIndex((bk) => raw.groups[bk.g].t === 1)];   // where the New Testament begins
  // gaps: the few verses the English translation does not have (they keep their place; the game never asks them)
  return { total: raw.total, books, groups, starts, chapStart, refAt, indexOf, ntStart, translations: raw.translations, gaps: new Set(Array.isArray(raw.gaps) ? raw.gaps : []) };
})();

// Three levels. Every verse is easy (nearly everyone has heard it), normal, or hard (hardly anyone reads it).
// levels.json says which, as runs of [level, how many verses] from Genesis 1:1 on; it is built by
// bible-tools/build_levels.py from the lists in bible-tools/levels.txt. pools[k] is every stretch of the Bible
// at level k, as [first place, how many]. If the file did not load, every verse counts as normal.
const LEVELS = ['easy', 'normal', 'hard'];
const pools = (() => {
  const out = [[], [], []];
  const runs = rawLevels && Array.isArray(rawLevels.runs) ? rawLevels.runs : [];
  let at = 0;
  for (let k = 0; k + 1 < runs.length; k += 2) {
    if (out[runs[k]]) out[runs[k]].push([at, runs[k + 1]]);
    at += runs[k + 1];
  }
  return at === bible.total ? out : [[], [[0, bible.total]], []];
})();

// The words of the verses. A verse is known by its place in the whole Bible, counted from 0 (Genesis 1:1) to 31,101.
const texts = new Map();   // place -> { en, zh }
async function loadVerses(places) {
  const missing = [...new Set(places)].filter((i) => Number.isInteger(i) && !texts.has(i));
  if (!missing.length) return true;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`/bible/verses?i=${missing.join(',')}`);
      if (res.ok) {
        for (const [i, en, zh] of (await res.json()).v) texts.set(i, { en, zh });
        return true;
      }
    } catch { /* offline, or the server is waking up: try again */ }
    await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
  }
  return false;
}

// A line of context to go with each answer: what its chapter is about. There is one for each of the 1,189
// chapters, in both languages, in context.json (built by bible-tools/build_context.py). It is fetched in the
// background; if it has not come, or does not come, the answer is simply shown without it.
let contexts = null;
const contextsReady = fetch('/bible/context.json').then((r) => (r.ok ? r.json() : null)).then((d) => { contexts = d; }).catch(() => {});
function contextOf(place) {
  const r = bible.refAt(place);
  const book = contexts && contexts[lang] && contexts[lang][r.b];
  return (book && book[r.c - 1]) || '';
}

// A note about the verse itself, shown with the answer in place of the line about its chapter: who is speaking,
// to whom, what is going on. The server keeps one for every verse (/bible/context in server.js). It is asked for
// as soon as a round begins, so it is usually there by the time the answer is shown. If it is not there yet, or
// cannot be had, the line about the chapter stands in for it.
const notes = new Map();   // place -> { en, zh } once it has come, or a promise while it is on its way
function loadNote(place) {
  if (!Number.isInteger(place) || notes.has(place)) return notes.get(place);
  const job = fetch(`/bible/context?i=${place}`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => (d && typeof d.en === 'string' && typeof d.zh === 'string' ? d : null))
    .catch(() => null)
    .then((d) => { if (d) notes.set(place, d); else notes.delete(place); return d; });
  notes.set(place, job);
  return job;
}
const noteOf = (place) => { const n = notes.get(place); return n && typeof n.en === 'string' ? n[lang] : ''; };

// ---------- words ----------
const T = {
  en: {
    home: 'All games', quit: 'Quit', back: 'Back', leaveAgain: 'Press again to quit', homeAsk: 'Return to the main menu?',
    title: 'Where is it written?',
    tag: 'The closer the guess, the harder the punch', soloSub: 'vs. the computer', cpuLv: 'Computer', lv_easy: 'Easy', lv_normal: 'Normal', lv_hard: 'Hard', e_duel: "Couldn't start the match. Try again.",
    why_hit: 'Right book', why_heavy: 'Right chapter', why_best: 'Right verse', p_hit: 'Hit', p_heavy: 'Heavy hit', p_best: 'Perfect hit',
    solo: 'Solo', multi: 'Multiplayer', best: 'Best {n}', seats: '2–24 players',
    scaleH: 'Verses off → points', exact: 'Exact',
    source: '{t} · {n} verses',
    more: 'More', l_faq: 'FAQ', l_about: 'About', brief_h: 'Your three abilities', brief_mp: 'Abilities cost mana (MP), the blue bar under your health. You regain mana every round: the closer your guess, the more you get back.', brief_hover: 'Click an ability during a round to use it. Hover over one to see what it does.', brief_hold: 'Tap an ability during a round to use it. Press and hold one to see what it does.', brief_ok: 'Got it', l_mail: 'Write to us', l_give: 'Support us', l_privacy: 'Privacy', l_terms: 'Terms',
    level: 'Verse difficulty', d_easy: 'Easy', d_normal: 'Normal', d_hard: 'Hard',
    verses: 'Verses', nVerses: '{n} verses', time: 'Timer', t_0: 'No limit', secs: '{n}s', sampleTag: 'Sample',
    scope: 'Books', s_all: 'All', s_ot: 'OT', s_nt: 'NT', s_more: 'More', setsTitle: 'Book sets', setsAny: 'pick any', setsN: '{n} sets',
    set_0: 'Pentateuch', set_1: 'Historical Books', set_2: 'Poetry and Wisdom', set_3: 'Major Prophets', set_4: 'Minor Prophets', set_5: 'Gospels and Acts', set_6: "Paul's Letters", set_7: 'General Letters and Revelation',
    // (the same eight, short enough for the line over the keys, which is only as wide as the four keys)
    setS_0: 'Pentateuch', setS_1: 'History', setS_2: 'Poetry', setS_3: 'Major Prophets', setS_4: 'Minor Prophets', setS_5: 'Gospels & Acts', setS_6: "Paul's Letters", setS_7: 'Letters & Rev.',
    sc_all: 'Whole Bible', sc_ot: 'Old Testament', sc_nt: 'New Testament',
    start: 'Start', fetching: 'Loading…', e_verses: "Couldn't load the verses", retry: 'Try again',
    step: 'Verse {r}/{n}', score: 'Score', rank: 'Rank',
    book: 'Book', chapter: 'Chapter', verse: 'Verse', close: 'Close', ot: 'OT', nt: 'NT', ntLine: 'New Testament',
    road: "Champion's Road", quitBout: 'Quit', roadSub: '16 boxers', roadAt: '{a}/{b} defeated', party: 'Party', partySub: 'Dozens in one room', soon: 'Coming soon',
    dare: 'Challenge a friend', dareAgain: 'Copy link', dareMaking: 'Creating link…', dareCopied: 'Link copied. Send it to a friend.', dareFail: "Couldn't create the link. Try again.", dareText: 'I scored {score} on these {n} verses in BibleGuessr. Can you beat me?',
    dareFrom: "{name}'s challenge", dareSet: '{n} verses, {d}', dareGo: 'Take the challenge', dareGone: 'This challenge has expired', dareWin: 'You win by {x}', dareLose: '{x} behind', dareTie: 'Draw', dareBoard: 'Challenge results', dareYou: 'You', darePass: 'Pass it on',
    punch: 'Punch', punchFist: 'Ironfist', mana: 'MP', skKey: 'Shortcut: {k}', sk_book: 'Oracle', sk_compass: 'Trace', sk_fist: 'Ironfist', skTip_book: "Reveals which book set the answer is in, such as Paul's Letters.", skTip_compass: 'Pick a verse first. Reveals whether the answer comes before or after it, and exactly how many verses away.', skPick: 'Pick a verse first', skOne: 'This match already uses a single book set', skFist: "Trace can't be used once Ironfist is active. Use Trace first.", skCd: 'On cooldown for this verse', dialOn: '{n} verses later', dialOn1: '1 verse later', dialBack: '{n} verses earlier', dialBack1: '1 verse earlier', dialHere: 'Exact match', skSame: 'Already traced from this verse. Pick another.', skTip_fist: "Guess the book only. The right book scores full points; the wrong book scores zero. Trace can't be used afterward this round.", skCost: '{n} Mana',
    slide: 'Slide through the whole Bible', stepBack: 'One verse back', stepOn: 'One verse forward',
    locked: 'Locked in', waitingFor: 'Waiting for {n}…', waitingAll: 'All guesses are in', noGuess: 'No guess',
    v_exact: 'Perfect', v_chapter: 'Right chapter', v_book: 'Right book', v_close: 'Close', v_warm: 'Warm', v_far: 'Far off', v_lost: 'Way off', v_none: "Time's up",
    youSaid: 'You guessed {x}', away1: '1 verse off', away: '{n} verses off',
    about: 'The verse', g_from: 'It was',
    next: 'Next verse', finish: 'View results', waitHost: 'Waiting for the host…',
    outOf: 'out of {n}', newBest: 'New personal best', again: 'Play again', recap: 'Verse by verse', place: 'Rank {a} of {b}',
    r_0: 'Just visiting', r_1: 'Sunday reader', r_2: 'Daily reader', r_3: 'Verse hunter', r_4: 'Walking concordance',
    name: 'Name', namePh: 'Up to 14 characters', create: 'Create room', join: 'Join', code: 'Room number',
    askIn: 'Invite friends', ask: 'Invite', asked: 'Invited', offline: 'Offline', askNone: 'No friends yet. Add one with a friend code on your profile.',
    askSent: 'Invite sent to {name}', askOff: '{name} is offline', askHere: '{name} is already here', askFail: "Couldn't send the invite. Try again.",
    inviteYou: 'invites you to play', inviteGo: 'Join', inviteNo: 'Not now',
    refDone: 'You and {name} are now friends.',
    refIn: '{name} invited you. Finish one match to count toward their invite rewards.', refPal: 'You and {name} are now friends. Finish one match to count toward their invite rewards.',
    refYou: 'invited you to BibleGuessr', refWhy: 'Sign up and finish one match to help them unlock an outfit.', refGo: 'Sign up', refNo: 'Not now', nudgeSay: 'Invite new players,\nunlock exclusive outfits', nudgeNo: "Don't show again", friendWord: 'your friend', guide: "Abilities", guideFail: "Can't reach the server. Try again.", chat: 'Chat', chatPh: 'Say something', chatSend: 'Send', chatEmo: 'Send an emoji', chatEmoShut: 'Close', mutedEver: 'You have been muted', mutedTill: 'You are muted until {d}', nameTaken: 'That name is taken', nameAnimal: 'Animal names are reserved for guests. Choose another name.', leafIn: 'Sign in to collect coins from the leaves', leafDone: "You've collected today's leaf coins. Come back tomorrow.",
    room: 'Room', roomOf: "{n}'s room", rnEdit: 'Rename room', copy: 'Copy link', copied: 'Copied', players: 'Players', host: 'Host', me: 'You',
    mode: 'Mode', m_ffa: 'Free-for-all', m_teams: 'Teams',
    startGame: 'Fight', waitStart: 'Waiting for the host to start…', needTeams: 'Each team needs at least one player',
    team0: 'Red', team1: 'Blue', joinTeam: 'Join {x}', wins: '{x} wins', tie: 'Draw',
    e_name: 'Enter a name first', e_code: 'Room numbers are 4 digits', e_none: 'Room not found', e_full: 'Room is full', e_net: "Can't reach the server. Try again.",
    connecting: 'Connecting…', hostGone: 'The host left. The room has been closed.', leave: 'Leave room',
    reconnecting: 'Connection lost. Reconnecting…', syncing: 'Back online. Catching up…', offline: 'Still offline. Check your connection.', roomLost: 'Connection lost. This room is no longer open.', nowHost: "The host left. You're the host now.",
    sample: 'In the beginning God created the heavens and the earth.', sampleRef: 'Genesis 1:1',
    bookBtn: 'Flip to another verse',
    hpOpt: 'Health', hpTeam: 'Team health', secOpt: 'Round time', hpChip: '{n} HP', enter: 'Join room', toMenu: 'Main menu',
    vis: 'Show this room on the room board', v_pub: 'Public', v_priv: 'Private',
    rb_new: 'Create room', rb_join: 'Join', rb_watch: 'Watch', chatWatch: 'Spectator', rb_full: 'Full', rb_round: 'Round {n}', rb_none: 'No open rooms', rb_open: 'Waiting for players', rb_play: 'In progress',
    brawl: 'Multiplayer', brawlSub: '2–8 players', m_brawl: 'Multiplayer',
    gm: 'Mode', gm_ffa: 'Brawl', gm_teams: 'Team Duel', gm_royale: 'Battle Royale', swap: 'Switch teams', oneTeam: 'Each team needs at least one player. Switch teams or add CPU fighters.',
    fighter: 'Your fighter', bots: 'CPU fighters', cpu: 'CPU {n}', cpus: 'CPU ×{n}',
    needTwo: 'A match needs 2–8 players. Add CPU fighters or invite friends.', e_brawl: "Couldn't start the match. Try again.",
    an_corgi: 'Corgi', an_cat: 'Cat', an_rabbit: 'Rabbit', an_hamster: 'Hamster', an_penguin: 'Penguin', an_panda: 'Panda', an_frog: 'Frog', an_duck: 'Duck',
    an_lion: 'Lion', an_lamb: 'Lamb', an_fox: 'Fox', an_raccoon: 'Raccoon', an_koala: 'Koala', an_pig: 'Pig', an_otter: 'Otter', an_hedgehog: 'Hedgehog',
  },
  zh: {
    home: '全部游戏', quit: '退出', back: '返回', leaveAgain: '再点一次退出', homeAsk: '返回主菜单？',
    title: '看经文，猜出处',
    tag: '猜得越准，拳头越狠', soloSub: '对战电脑', cpuLv: '电脑强度', lv_easy: '简单', lv_normal: '普通', lv_hard: '困难', e_duel: '对战未能开始，请重试',
    why_hit: '猜对书卷', why_heavy: '猜对章', why_best: '猜对经文', p_hit: '命中', p_heavy: '重击', p_best: '完美命中',
    solo: '单人', multi: '多人', best: '最高分 {n}', seats: '2–24 人',
    scaleH: '差几节，得几分', exact: '猜中',
    source: '{t} · 全本 {n} 节',
    more: '更多', l_faq: '常见问题', l_about: '关于', brief_h: '你的三个技能', brief_mp: '释放技能需要消耗法力值，即生命值条下方的蓝色条。每回合根据猜测的准确度恢复法力值：猜得越准，恢复越多。', brief_hover: '对战中点击技能即可释放。将鼠标停在技能上，可查看说明。', brief_hold: '对战中点击技能即可释放。长按技能，可查看说明。', brief_ok: '确认', l_mail: '写信给我们', l_give: '支持我们', l_privacy: '隐私', l_terms: '条款',
    level: '经文难度', d_easy: '简单', d_normal: '普通', d_hard: '困难',
    verses: '题数', nVerses: '{n} 题', time: '每题时间', t_0: '不限时', secs: '{n} 秒', sampleTag: '例题',
    scope: '范围', s_all: '全本', s_ot: '旧约', s_nt: '新约', s_more: '分类', setsTitle: '书卷分类', setsAny: '可多选', setsN: '{n} 类',
    set_0: '摩西五经', set_1: '历史书', set_2: '诗歌智慧书', set_3: '大先知书', set_4: '小先知书', set_5: '福音书和使徒行传', set_6: '保罗书信', set_7: '普通书信和启示录',
    setS_0: '摩西五经', setS_1: '历史书', setS_2: '诗歌智慧书', setS_3: '大先知书', setS_4: '小先知书', setS_5: '福音书和使徒行传', setS_6: '保罗书信', setS_7: '普通书信和启示录',
    sc_all: '全本', sc_ot: '旧约', sc_nt: '新约',
    start: '开始', fetching: '经文加载中…', e_verses: '经文加载失败', retry: '重试',
    step: '第 {r}/{n} 题', score: '得分', rank: '排名',
    book: '书卷', chapter: '章', verse: '节', close: '关闭', ot: '旧约', nt: '新约', ntLine: '新约',
    road: '冠军之路', quitBout: '退出', roadSub: '16 位拳手', roadAt: '已击败 {a}/{b}', party: '聚会模式', partySub: '几十人同场', soon: '即将推出',
    dare: '挑战朋友', dareAgain: '复制链接', dareMaking: '正在生成链接…', dareCopied: '链接已复制，发送给朋友即可', dareFail: '链接生成失败，请重试', dareText: '这 {n} 节经文我在 BibleGuessr 拿了 {score} 分，你能赢我吗？',
    dareFrom: '{name} 的战书', dareSet: '{n} 题，{d}', dareGo: '接受挑战', dareGone: '这封战书已过期', dareWin: '领先 {x} 分', dareLose: '落后 {x} 分', dareTie: '平局', dareBoard: '这封战书的战绩', dareYou: '我', darePass: '转发战书',
    punch: '出拳', punchFist: '铁拳', mana: '法力', skKey: '快捷键：{k}', sk_book: '天启', sk_compass: '寻迹', sk_fist: '铁拳', skTip_book: '揭示答案所属的书卷分类，例如保罗书信。', skTip_compass: '先选定一节经文，揭示答案在其之前还是之后，以及相隔的节数。', skPick: '请先选定一节经文', skOne: '本局已限定此分类', skFist: '铁拳生效后无法使用寻迹，请先使用寻迹', skCd: '冷却中，本题无法使用', dialOn: '往后 {n} 节', dialOn1: '往后 1 节', dialBack: '往前 {n} 节', dialBack1: '往前 1 节', dialHere: '正是这一节', skSame: '已从这一节寻迹，请换一节', skTip_fist: '本回合只猜书卷：猜对得满分，猜错得 0 分。生效后本回合无法再使用寻迹。', skCost: '{n} 法力值',
    slide: '在整本圣经里滑动选经文', stepBack: '上一节', stepOn: '下一节',
    locked: '已锁定', waitingFor: '等待 {n} 人…', waitingAll: '全员已作答', noGuess: '未作答',
    v_exact: '精准命中', v_chapter: '同一章', v_book: '同一卷', v_close: '非常接近', v_warm: '比较接近', v_far: '相差较远', v_lost: '相差甚远', v_none: '时间到',
    youSaid: '你猜的是 {x}', away1: '差 1 节', away: '差 {n} 节',
    about: '这节经文', g_from: '出自',
    next: '下一题', finish: '查看结果', waitHost: '等待房主…',
    outOf: '满分 {n}', newBest: '新纪录', again: '再来一局', recap: '逐题回顾', place: '第 {a} 名，共 {b} 人',
    r_0: '初来乍到', r_1: '主日学学员', r_2: '读经达人', r_3: '查经班长', r_4: '行走的圣经',
    name: '昵称', namePh: '最多 14 个字', create: '创建房间', join: '加入', code: '房间号',
    askIn: '邀请好友', ask: '邀请', asked: '已邀请', offline: '不在线', askNone: '暂无好友。可在个人主页的「好友」中通过好友码添加。',
    askSent: '已向 {name} 发出邀请', askOff: '{name} 不在线', askHere: '{name} 已在房间中', askFail: '邀请发送失败，请重试',
    inviteYou: '邀请你一起玩', inviteGo: '加入', inviteNo: '暂不',
    refDone: '你和 {name} 已成为好友',
    refIn: '{name} 邀请了你。完成一局对战，即可为对方累计一次邀请', refPal: '你和 {name} 已成为好友。完成一局对战，即可为对方累计一次邀请',
    refYou: '邀请你来玩 BibleGuessr', refWhy: '注册并完成一局对战，助对方解锁限定套装', refGo: '注册', refNo: '暂不', nudgeSay: '邀请新玩家，解锁限定套装', nudgeNo: '不再显示', friendWord: '邀请你的朋友', guide: "技能", guideFail: '无法连接服务器，请重试', chat: '聊天', chatPh: '说点什么', chatSend: '发送', chatEmo: '发表情', chatEmoShut: '关闭', mutedEver: '你已被禁言', mutedTill: '你已被禁言至 {d}', nameTaken: '该昵称已被使用', nameAnimal: '动物名称仅供未登录的玩家使用，请换一个昵称', leafIn: '登录后点击落叶可拾取金币', leafDone: '今日的落叶金币已拾取完，明天再来',
    room: '房间号', roomOf: '{n}的房间', rnEdit: '修改房间名', copy: '复制链接', copied: '已复制', players: '玩家', host: '房主', me: '我',
    mode: '玩法', m_ffa: '个人赛', m_teams: '团队赛',
    startGame: '开打', waitStart: '等待房主开始…', needTeams: '每队至少 1 人',
    team0: '红队', team1: '蓝队', joinTeam: '加入{x}', wins: '{x}获胜', tie: '平局',
    e_name: '请先填写昵称', e_code: '房间号为 4 位数字', e_none: '房间不存在', e_full: '房间已满', e_net: '无法连接服务器，请重试',
    connecting: '连接中…', hostGone: '房主已离开，房间已解散', leave: '退出房间',
    reconnecting: '连接中断，正在重新连接…', syncing: '已重新连接，正在同步…', offline: '仍未连接，请检查网络', roomLost: '连接中断，房间已关闭', nowHost: '房主已离开，你现在是房主',
    sample: '起初，神创造天地。', sampleRef: '创世记 1:1',
    bookBtn: '翻到另一节',
    hpOpt: '生命值', hpTeam: '队伍生命值', secOpt: '每回合时间', hpChip: '{n} 生命值', enter: '进入房间', toMenu: '返回主菜单',
    vis: '在房间列表里显示这个房间', v_pub: '公开', v_priv: '不公开',
    rb_new: '创建房间', rb_join: '加入', rb_watch: '观战', chatWatch: '观战', rb_full: '已满', rb_round: '第 {n} 回合', rb_none: '暂无公开房间', rb_open: '等待中', rb_play: '对战中',
    brawl: '多人模式', brawlSub: '2–8 人对战', m_brawl: '多人模式',
    gm: '玩法', gm_ffa: '大乱斗', gm_teams: '队伍对决', gm_royale: '大逃杀', swap: '换队', oneTeam: '两队都需要至少 1 人：请换队或添加电脑对手',
    fighter: '你的拳手', bots: '电脑对手', cpu: '电脑 {n}', cpus: '电脑 ×{n}',
    needTwo: '对战需要 2–8 人：请添加电脑对手或邀请好友', e_brawl: '对战未能开始，请重试',
    an_corgi: '柯基', an_cat: '猫', an_rabbit: '兔子', an_hamster: '仓鼠', an_penguin: '企鹅', an_panda: '熊猫', an_frog: '青蛙', an_duck: '鸭子',
    an_lion: '狮子', an_lamb: '小羊', an_fox: '狐狸', an_raccoon: '浣熊', an_koala: '考拉', an_pig: '小猪', an_otter: '水獭', an_hedgehog: '刺猬',
  },
};
// The language is kept in the browser under one key ('clack-language': the name is from before the game was
// BibleGuessr, and stays so that nobody's saved choice is lost):
// the one the player picked in the bar; until they pick, Chinese if their browser is set to Chinese, else English.
let lang = getLang();
const t = (key, vars = {}) => (T[lang][key] ?? T.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
const bookName = (b) => (lang === 'zh' ? bible.books[b].zh : bible.books[b].en);
const refText = (i) => { const r = bible.refAt(i); return `${bookName(r.b)} ${r.c}:${r.v}`; };
// a guess in the words it was made in: a book, a book and a chapter, or the whole reference
const selText = (sel) => {
  if (!sel || sel.b === null) return '';
  if (sel.c === null || (sel.v === null && bible.books[sel.b].ch.length === 1)) return bookName(sel.b);
  if (sel.v === null) return lang === 'zh' ? `${bookName(sel.b)} ${sel.c} 章` : `${bookName(sel.b)} ${sel.c}`;
  return `${bookName(sel.b)} ${sel.c}:${sel.v}`;
};
const awayText = (d) => (d === 1 ? t('away1') : t('away', { n: fmt(d) }));
// how big a name can be set: short names large, long ones a size or two down (see .slot and .ref in bible.css)
const lenOf = (s, zh, en) => { const n = [...String(s)].length; const at = lang === 'zh' ? zh : en; return n <= at[0] ? 'l' : n <= at[1] ? 'm' : 's'; };

// ---------- who is playing ----------
const me = store.get('clack-bible-me', null) || { id: Math.random().toString(36).slice(2, 10), name: '' };
if (playerName.get()) me.name = playerName.get();     // the name typed in any game is the name in all of them
store.set('clack-bible-me', me);
let account = null;      // signing in (account.js); made further down, once the sheets have somewhere to go
let shop = null;         // the shop (shop.js), made with it
const myWear = () => (account ? account.wear() : null);      // what my animal has on (the shop); nothing for a guest
// Names are one to a player (2026-12-18): a signed-in player's goes through the account (account.js says no if it is
// taken); a guest may not go by a name some account holds. Animal names are everyone's. Asked of the server; if it
// cannot be reached the guest goes in, and the server has the last word in the room anyway.
// (Signed in, the server counts my own name as free to me, and says no to an animal's: nameWhy says which.)
let nameWhy = '';
async function nameFree(n) {
  nameWhy = '';
  if (!n) return true;
  try {
    const r = await fetch(`/auth/name?n=${encodeURIComponent(n)}`, { cache: 'no-store', credentials: 'same-origin' });
    const d = r.ok ? await r.json() : null;
    if (d && d.free === false) { nameWhy = d.why === 'reserved' ? 'nameAnimal' : 'nameTaken'; return false; }
    return true;
  } catch { return true; }
}
function setName(name) {
  me.name = String(name || '').trim().slice(0, 14);
  store.set('clack-bible-me', me);
  if (me.name) playerName.set(me.name);
  if (account) { account.sync(); paintAccount(); }      // signed in: the account keeps the name too
}
// Where everyone plays for themselves a player's colour is the order they joined in; in teams it is the team's
// (red, then blue: the first two player colours).
const slotOf = (row) => {
  if (!S.st) return 0;
  if (S.st.mode === 'teams') return row[2] === 1 ? 1 : 0;
  return Math.max(0, S.st.pl.findIndex((x) => x[0] === row[0]));
};
// the animal this player fights as, solo and in a brawl: which of FIGHTERS (brawl.js), remembered in the browser.
// Signed in, it is the one chosen in the shop (the account keeps it, and it is the same everywhere, dressed in what
// the account wears); a guest is whichever the lot gave this browser, with nothing on (2026-12-16, the user's rule).
let fighter = (() => { const v = store.get('clack-bible-fighter', null); return Number.isInteger(v) && v >= 0 && v < FIGHTERS.length ? v : Math.floor(Math.random() * FIGHTERS.length); })();
// solo: a guest's animal is drawn by lot for every game (startSolo); signed in, it is my own
let soloFighter = fighter;
const signedIn = () => !!(account && account.user());
let wasSignedIn = false;
// a brawl is for those signed in, wherever the server offers a way to sign in; anyone may still come into a room by
// its link or its code to scan, and gives a name and picks an animal at its door
const needSignIn = () => !!account && account.offered() && !account.user();
// I am animal k from now on (the shop's first leaf): everywhere at once, and the account is told
function pickFighter(k) {
  if (!Number.isInteger(k) || k < 0 || k >= FIGHTERS.length || k === fighter) return;
  fighter = k;
  store.set('clack-bible-fighter', fighter);
  if (S.view !== 'play' && S.view !== 'final') soloFighter = fighter;
  if (account) { account.sync(); paintShopKey(); }
  gym.refresh();
  if (S.room) { S.room.presence({ an: fighter }); if (S.isHost) hostPeers(); }
  if (S.view === 'menu' || S.view === 'setup' || S.view === 'rooms' || S.view === 'lobby' || S.view === 'door') render();
}
// my name was changed on my card (account.js)
function renameMe(name) {
  setName(name);
  if (S.room) { S.room.presence({ n: me.name }); if (S.isHost) hostPeers(); }
  if (S.view === 'lobby' || S.view === 'door') render();
}
const whoHTML = (row, tags = '') => `<span class="who">${avatar(row[0], slotOf(row))}<span class="nm">${esc(row[1])}</span>${tags}</span>`;

// two icons this game needs that the shared set does not have, drawn the same way: 12 x 12, one colour
const PIX = {
  users: ['............', '..###...###.', '.#####.#####', '.#####.#####', '..###...###.', '............', '.#####.#####', '#######.####', '#######.####', '#######.####', '............', '............'],
  pen: ['............', '.........##.', '........####', '.......####.', '......####..', '.....####...', '....####....', '...####.....', '..####......', '.###........', '.##.........', '............'],
  left: ['............', '........##..', '......####..', '....######..', '..########..', '##########..', '##########..', '..########..', '....######..', '......####..', '........##..', '............'],
};
function pix(name, size = 0) {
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

// ---------- the page ----------
const app = $('#app');
const hud = $('#hud');
const stage = $('#stage');
const stageIn = $('#stage-in');
const rim = $('#rim');
const netFlag = $('#net');
const narrow = matchMedia('(max-width: 599px)');

// ---------- the stage: the study, and the book ----------
// The stage is a picture of a study at night (bible.css puts it there). The page behind everything is dithered.
const backdrop = { paint() {} };
const pageBack = { paint() {} };      // the page's backdrop is the picture of the study (bible.css)
lifeBehind(document.body, 'study', { on: () => !('hall' in document.body.dataset) });      // and this is what moves in it
watchScene();      // the square's picture is hung by its ground line, under the ring (scene.js)
lifeBehind(document.body, 'arena', { on: () => 'hall' in document.body.dataset, cls: 'life-hall', frame: sceneFrame });   // a fight is fought in the square: lanterns, leaves, birds
leavesOnMenu({ onCatch: catchLeaf, can: () => Date.now() - leafAt > 1100 });      // and on the menu, leaves drift through the air (leaves.js)

// A leaf caught on the menu is one coin for the signed-in (the server counts it, at most 30 a day: accounts.js leafDo).
// The coin is heard and shown at once ("+1" rising from where the leaf was); the purse in the bar follows the server's
// answer. A guest's leaf just bursts, and once a visit they are told that signing in turns leaves into coins.
let leafAt = 0, leafLeft = null, leafTold = false;
function catchLeaf(x, y) {
  leafAt = Date.now();
  sound.unlock();
  if (!signedIn()) {
    sound.play('move');
    if (!leafTold) { leafTold = true; toast(t('leafIn'), 2600); }
    return;
  }
  if (leafLeft === 0) { sound.play('move'); toast(t('leafDone'), 2600); return; }
  sound.play('coin');
  const gain = document.createElement('b');
  gain.className = 'leaf-gain num';
  gain.setAttribute('aria-hidden', 'true');
  gain.innerHTML = `${shopIcon('coin')}+1`;
  gain.style.left = `${Math.round(x)}px`;
  gain.style.top = `${Math.round(y)}px`;
  document.body.append(gain);
  setTimeout(() => gain.remove(), 1000);
  fetch('/auth/leaf', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', credentials: 'same-origin' })
    .then((r) => r.json().catch(() => ({}))).then((d) => {
      if (Number.isFinite(d.left)) leafLeft = d.left;
      if (Number.isFinite(d.coins) && account) { account.coinsAre(d.coins); paintShopKey(); }
      if (d.error === 'enough') { gain.remove(); toast(t('leafDone'), 2600); }
    }).catch(() => {});
}

// The book is a picture too: shut on the menus, open while a verse is being asked. It takes whatever room the
// stage has left over (bible.css sizes it), and steps aside when there is none.
const scene = (() => {
  const box = $('#scene-box');
  box.innerHTML = '<button class="book-btn" id="book-btn" type="button"><img class="book" id="book" src="/img/book-closed.png?v=3" alt="" loading="lazy" draggable="false"></button>';
  const img = $('#book');
  $('#book-btn').addEventListener('click', () => onBook());
  let model = 'shut';
  box.dataset.model = model;
  setTimeout(() => { new Image().src = '/img/book-open.png?v=3'; }, 6000);      // have it ready before the first verse (not in the way of the menu's own pictures)
  return {
    set(next) {
      if (next === model) return;
      model = next;
      box.dataset.model = next;
      img.src = `/img/book-${next === 'open' ? 'open' : 'closed'}.png?v=2`;
    },
    draw() {},
  };
})();

// ---------- top bar ----------
// Outside a game the bar's link goes back to all the games. During a round, or in a room, it is the way out to
// this game's menu, and it asks for a second tap first: a round left by mistake cannot be had back, and a host
// who leaves closes the room for everyone.
const barHome = $('.bar-home');
barHome.insertAdjacentHTML('afterbegin', icon('back', 24));
let leaveArmed = 0;
const inGame = () => S.view === 'play' || !!S.room;
function disarmLeave() { clearTimeout(leaveArmed); leaveArmed = 0; }
function paintHome() {
  const label = t(inGame() ? (S.road ? 'quitBout' : S.room ? 'leave' : 'quit') : 'home');
  $('span', barHome).textContent = label;
  barHome.setAttribute('aria-label', label);
  barHome.hidden = !inGame();      // this is the only game: outside one there is nowhere to go back to
  if (!inGame()) disarmLeave();
}
function askLeave() {
  if (leaveArmed) { disarmLeave(); sound.play('back'); leaveGame(); return; }
  toast(t('leaveAgain'), 2600);
  leaveArmed = setTimeout(disarmLeave, 3000);
}
barHome.addEventListener('click', (e) => {
  if (!inGame()) return;
  e.preventDefault();
  askLeave();
});
// The game's name in the bar is the way back to the menu from anywhere: a press on it asks (a small sign drops
// from the bar), and a second press, on the name or on the sign, goes. The sign leaves by itself after a few
// seconds, or at a press anywhere else. On the menu itself the name does nothing.
const barName = $('.bar-name');
barName.setAttribute('role', 'button');
barName.tabIndex = 0;
let homeAsk = null;
let homeAskTimer = 0;
function dropHomeAsk() {
  clearTimeout(homeAskTimer);
  if (homeAsk) { homeAsk.remove(); homeAsk = null; }
  barName.setAttribute('aria-expanded', 'false');
}
function goHome() {
  dropHomeAsk();
  sound.play('back');
  if (location.hash) history.replaceState(null, '', location.pathname);      // a room's link, at its door
  leaveGame(true);
}
function askHome() {
  if (S.view === 'menu') return;
  if (homeAsk) { goHome(); return; }
  homeAsk = document.createElement('button');
  homeAsk.type = 'button';
  homeAsk.className = 'home-ask';
  homeAsk.innerHTML = `${icon('back', 18)}<span>${esc(t('homeAsk'))}</span>`;
  homeAsk.addEventListener('click', goHome);
  $('#bar').append(homeAsk);
  barName.setAttribute('aria-expanded', 'true');
  sound.play('select');
  buzz('tap');
  homeAskTimer = setTimeout(dropHomeAsk, 4000);
}
barName.addEventListener('click', askHome);
barName.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); askHome(); } });
document.addEventListener('pointerdown', (e) => { if (homeAsk && e.target instanceof Node && !homeAsk.contains(e.target) && !barName.contains(e.target)) dropHomeAsk(); }, true);
const paintBar = barTools({ onLang: (next) => { lang = next; closeSpan(); dropHomeAsk(); paintHome(); paintReach(); paintAccount(); paintShopKey(); freeDeck(); render(); chat.words(); papers.refresh(); share.refresh(); if (account) account.refresh(); if (shop) shop.refresh(); if (refEl) { dropRefCall(); refCall(); } if (nudgeEl) { dropNudge(); paintNudge(); } } });

// ---------- state ----------
// n: how many verses, s: which part of the Bible, t: seconds per verse (0 = no limit), d: how well known the verses are
// A brawl's two own settings: how much health everyone starts with, and how many seconds a round lasts. The choices
// are the server's (hpChoices, teamHpChoices and secondsChoices in site/brawl-config.js): keep the lists the same.
// In a team duel the health is a whole team's, and goes up to 600 (the user's rule, 2026-12-17).
const HP_MIN = 2000, HP_MAX = 8000, HP_TEAM_MAX = 8000, HP_STEP = 1000;   // 要和 brawl-config.js 的 hpChoices / teamHpChoices 一样（2026-12-21 起两种都是 2000–8000）
const hpMax = (gm) => (gm === 'teams' ? HP_TEAM_MAX : HP_MAX);
const TEAM_HP = 5000;   // a team duel's health when the host has not moved the slider (brawl-config.js teamHp); a brawl's is DEFAULT_CFG.hp
const hpDefault = (gm) => (gm === 'teams' ? TEAM_HP : DEFAULT_CFG.hp);
const SEC_MIN = 10, SEC_MAX = 60, SEC_STEP = 5;
const DEFAULT_CFG = { n: 5, s: 'all', t: 0, d: 'easy', hp: 3000, sec: 20 };
const GAME_MODES = ['ffa', 'teams', 'royale'];
const CPU_LEVELS = ['easy', 'normal', 'hard'];      // solo: how strong the computer is (site/brawl-config.js cpu)
const N_MIN = 3, N_MAX = 20, T_MIN = 10, T_MAX = 120, T_STEP = 5;
// My saved room settings. Health saved before 2026-12-21's last change (when the default became 3000) is dropped
// once, so a host who never moved the slider starts from the new default rather than an old one.
function savedCfg() {
  const c = store.get('clack-bible-cfg', null);
  if (c && typeof c === 'object' && store.get('clack-bible-hpv', 0) !== 3) {
    delete c.hp;
    store.set('clack-bible-cfg', c);
  }
  store.set('clack-bible-hpv', 3);
  return c;
}
function tidyCfg(c) {
  const src = c && typeof c === 'object' ? c : {};
  const n = Number.isFinite(src.n) ? Math.min(N_MAX, Math.max(N_MIN, Math.round(src.n))) : DEFAULT_CFG.n;
  const s = scopeOk(src.s) ? src.s : 'all';      // 'c' and the sets chosen, in order: any of the eight sets of books
  const t0 = Number.isFinite(src.t) && src.t > 0 ? Math.min(T_MAX, Math.max(T_MIN, Math.round(src.t / T_STEP) * T_STEP)) : 0;
  const stepped = (v, min, max, step, or) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.min(max, Math.max(min, Math.round(Number(v) / step) * step)) : or);
  // pv: whether a room of mine is on the board of rooms ('pub') or can only be come to by its link ('priv')
  // gm: how a room is played ('ffa' the brawl, 'teams' a team duel, 'royale' a battle royale: site/brawl.js)
  const gm = GAME_MODES.includes(src.gm) ? src.gm : 'ffa';
  return { gm, n, s, t: t0, d: LEVELS.includes(src.d) ? src.d : DEFAULT_CFG.d, hp: Number(src.hp) >= HP_MIN ? stepped(src.hp, HP_MIN, hpMax(gm), HP_STEP, hpDefault(gm)) : hpDefault(gm), sec: stepped(src.sec, SEC_MIN, SEC_MAX, SEC_STEP, DEFAULT_CFG.sec), pv: src.pv === 'priv' ? 'priv' : 'pub', lv: CPU_LEVELS.includes(src.lv) ? src.lv : 'normal' };
}
const S = {
  view: '',              // menu | setup | entry | lobby | play | final | brawl
  mode: 'solo',          // solo | ffa | teams | brawl
  cfg: tidyCfg(savedCfg()),
  play: null,            // the round on screen
  rounds: [],            // this game so far, for the summary: { r, truth, guess, d, s, sel }
  total: 0,
  room: null, code: '', isHost: false, st: null,
  error: '', notice: '',
  sample: null,          // the verse on the menus' scroll, once the book has been tapped: { q }
};
let rod = null;          // the rod on screen, once a verse is answered
let picker = null;       // the three keys and their chooser, while a verse is asked

// Change screen. Returns true when it is a different screen from the one before, so the new one can step in.
// A brawl is one screen here ('brawl') laid out as one of two others: `css` says which, 'play' while it is
// fought and 'final' for its results.
function setView(v, css = v) {
  const fresh = v !== S.view;
  zoomStop();      // a camera move still on its way belongs to the screen before
  // the square's picture follows the ring from the menu into solo's desk and into a fight that starts in that very
  // hall (scene.js: followScene); on any other screen it is hung by the rule
  if (!(v === 'setup' || (v === 'brawl' && css === 'play' && !!S.duel))) followScene(false);
  if (v !== 'lobby') { closeGuide(); closeAsk(); const why = document.getElementById('start-why'); if (why) why.remove(); }
  if (v !== 'menu') papers.close();
  if (css !== 'final') share.close();      // the sheet that passes a result on belongs to the last screen
  if (account && (v === 'play' || v === 'brawl' || v === 'final')) account.close();      // a round starting puts the account sheet away
  if (shop && (v === 'play' || v === 'brawl' || v === 'final')) shop.close();
  if (REF_VIEWS.includes(v)) setTimeout(refCall, 0); else dropRefCall();      // the invite link's strip is for the menus only
  setTimeout(paintNudge, 0);      // the invite bubble under my coins: the main menu only
  // a brawl's results: the server has written it up, so my purse is read again (and what it gained is said)
  if (account && v === 'brawl' && css === 'final' && fresh !== null && document.body.dataset.view !== 'final') setTimeout(() => account.pull(true), 1500);
  S.view = v;
  document.body.dataset.view = css;
  // a fight is fought in the hall, not the study: a brawl, and solo from its first verse to its score
  // (since 2026-12-11 the menus and the room are in the hall as well: hall.js puts on what happens there)
  const hall = true;
  document.body.dataset.hall = '';
  // a bout on the Champion's Road is fought in the lane the road is shown in, at night (road.css; the user's wish, 2026-12-17)
  if (S.road && v === 'brawl') document.body.dataset.bout = 'road'; else delete document.body.dataset.bout;
  if (v !== 'daily') daily.close();
  // a fight of two that began in the menu's hall (the daily duel, solo): the two stand as large as they did there (brawl.css)
  if (v === 'brawl' && css === 'play' && S.duel) document.body.dataset.duel = S.duel.kind; else delete document.body.dataset.duel;
  if (css === 'play' || css === 'final') hallway.close();
  hud.classList.toggle('night', hall);
  const atBag = v === 'play' && S.mode === 'solo';
  if (!atBag) gym.close();
  // the scale stands beside everything else on the screen while a game with a score is on (brawl.css): a challenge
  // link's verses at the bag, and the daily duel (brawl.js fills it there)
  const scored = atBag || (v === 'brawl' && css === 'play' && !!S.duel && S.duel.kind === 'daily');
  if (scored) document.body.dataset.gym = ''; else delete document.body.dataset.gym;
  hud.hidden = css !== 'play';
  $('#book-btn').setAttribute('aria-label', t('bookBtn'));
  if (css !== 'play') { rimOff(); rod = null; dropPicker(); delete stageIn.dataset.phase; scene.set('shut'); }
  paintHome();
  chat.show(!!S.room && !S.road && !S.duel);      // the chat is there whenever there is a room, on every screen of it (not in a bout on the road: nobody else is there)
  if (v !== 'menu') road.close();
  if (css !== 'lobby') closeSpan();      // the tray of sets belongs to a desk: solo's is drawn anew each time, a room's stays while its desk is repainted
  if (fresh) { dropHomeAsk(); window.scrollTo(0, 0); }
  return fresh;
}
function stepIn(...els) {
  if (reduced) return;
  for (const el of els) { if (!el) continue; el.classList.remove('step-in'); void el.offsetWidth; el.classList.add('step-in'); }
}
function render() {
  if (S.view === 'menu') renderMenu();
  else if (S.view === 'setup') renderSetup();
  else if (S.view === 'rooms') renderRooms();
  else if (S.view === 'entry') { const nick = $('#nick') ? $('#nick').value : null; renderEntry(doorCode); if (nick !== null) $('#nick').value = nick; }
  else if (S.view === 'door') { const typed = $('#nick') ? $('#nick').value : null; renderDoor(doorCode); if (typed !== null && $('#nick')) $('#nick').value = typed; }
  else if (S.view === 'lobby') { if (S.st) renderLobby(); else renderHolding(); }
  else if (S.view === 'dare') renderDare(dareAt);
  else if (S.view === 'final') renderFinal(true);
  else if (S.view === 'play') renderPlay();
  else if (S.view === 'brawl') brawl.render();
  else if (S.view === 'daily') daily.refresh();
  if (road.isOpen()) road.refresh();
}

// ---------- solo, in the hall ----------
// One player has the hall to themselves: an animal, a heavy bag that wears out as the score grows, and a scale at
// the right of the screen that the score climbs. /bible/gym.js shows it; the game itself is under "solo" below.
const gym = createGym({ host: stageIn, side: $('#gauge'), lang: () => lang, fighter: () => soloFighter, wear: myWear, top: TOP, fmt });

// ---------- the hall, outside a fight ----------
// The menu is a title screen that can be played with: the player's animal spars with the computer's in the ring,
// and today's verse runs along its apron. In a room the big screen carries the room's number while the ring fills
// with whoever is in (/bible/hall.js).
const placeOf = (b, c, v) => bible.chapStart(b, c) + v - 1;
const hallway = createHall({
  host: stageIn, lang: () => lang, fighter: () => fighter, wear: myWear,
  ref: (b, c, v) => refText(placeOf(b, c, v)),
  tag: () => t('tag'),
  sound: (name, v) => sound.play(name, v),
  store,
  // a move of the room's sparring, said to the others in the room
  spar: (m) => { if (S.room && S.view === 'lobby') S.room.say(m); },
});

// ---------- the brawl ----------
// The other way to play in a room: the server runs it (site/brawl.js) and /bible/brawl.js shows it.
// the fight log over the deck's top right corner (fightlog.js, 2026-12-20): what the fight tells it is brawl.js's
const fightLog = createFightLog({ stage: $('#stage'), ring: stageIn });
const brawl = createBrawl({
  bible, me, els: { hud, stageIn, app, rim }, log: fightLog,
  lang: () => lang, room: () => S.room, isHost: () => S.isHost,
  show: (css) => setView('brawl', css),
  // the server called the brawl off: back to the room
  stopped: () => { if (!S.room) return; if (S.road || S.duel) { leaveGame(); return; } if (S.isHost && host.phase === 'brawl') hostToLobby(); if (S.st && S.st.ph === 'lobby') renderLobby(); else renderHolding(); },
  leave: () => leaveGame(),
  again: () => (S.duel ? duelAgain() : hostToLobby()),
  // the daily duel and solo (2026-12-25): the scale beside the hall, what the two rivals are called, whether the
  // fight is starting from the hall on screen (zoom.js carries its animals over), and the daily's own last screen
  gauge: $('#gauge'),
  animal: (an) => t('an_' + FIGHTERS[((an % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length].key),
  carried: () => !!(S.duel && S.duel.carrying),
  dailyFinal: (d) => daily.final(d),
  dailyOut: (d) => daily.out(d),
  share: (d) => share.show(d),
  // a bout on the Champion's Road: what its boxer is called, how many stages there are, and what happens when it ends
  rivalName: (k) => road.nameOf(k),
  roadStages: () => road.stages(),
  roadFinal: (d) => roadDone(d),
});

// ---------- the room's chat ----------
// A dock at the foot of the hall and a bubble over the speaker's animal (/bible/chat.js). The server passes the
// lines on; who said one is the connection it came from, and that connection's presence names the player.
// The papers: the questions (the menu's small print opens them), a letter to us and support us (papers.js,
// 2026-12-15). The last two are keys in the bar, beside the language and the sound, on every screen but a round
// being played (the user's wish, 2026-12-15); support us is there only once the server has said where it leads.
// the sheet that passes a result on (share.js); the picture on it shows my own animal in what it wears
const share = createShare({
  host: () => $('#shell') || document.body, lang: () => lang, icon, sound: (k) => sound.play(k), toast, fmt,
  code: () => (account && signedIn() ? account.code() : ''),
  picture: async (an, wear) => {
    const f = FIGHTERS[an] || FIGHTERS[0];
    const key = wearKey(wear);
    if (key) {
      await ready(FIGHTERS.indexOf(f), 's', key);
      const url = dressed(FIGHTERS.indexOf(f), 's', key);
      if (url) return { url, x: PAD_X + f.w * f.cx, tall: f.h };
    }
    return { url: `/img/boxer-${f.key}.png?v=3`, x: f.w * f.cx, tall: f.h };
  },
});
const papers = createPapers({ host: () => $('#shell') || document.body, lang: () => lang, icon, sound: (k) => sound.play(k) });
function paintReach() {
  for (const [id, ic, key] of [['#tb-mail', 'mail', 'l_mail'], ['#tb-give', 'heart', 'l_give']]) {
    const b = $(id);
    if (!b) continue;
    b.innerHTML = `${icon(ic, 20)}<span>${esc(t(key))}</span>`;
    b.setAttribute('aria-label', t(key));
    b.title = t(key);
  }
}
for (const b of document.querySelectorAll('.tb-reach[data-paper]')) b.addEventListener('click', () => papers.show(b.dataset.paper));
paintReach();
// ---------- the account (account.js): one more key in the bar, first of the three ----------
// Signed out it says 登录; signed in it is a little figure and my name (my animal stands by the coins). It is shown only when the server offers a way to
// sign in. What the account holds (name, animal) is taken over what this browser remembers.
function paintAccount() {
  const b = $('#tb-acct');
  if (!b || !account) return;
  b.hidden = !account.offered();
  const u = account.user();
  b.classList.toggle('in', !!u);
  b.classList.toggle('asks', !!u && account.asks() > 0);      // a friend request is waiting: a dot
  if (u) {
    const f = FIGHTERS[fighter];
    const name = me.name || t('an_' + f.key);
    b.innerHTML = `${icon('user', 20)}<span translate="no">${esc(name)}</span>`;
    b.setAttribute('aria-label', `${account.words('me')}: ${name}`);
    b.title = account.words('me');
  } else {
    b.innerHTML = `<span>${esc(account.words('in'))}</span>`;
    b.setAttribute('aria-label', account.words('in'));
    b.removeAttribute('title');
  }
}
// The shop's key, beside it: my animal in what it wears, my purse and the coin after it (a guest sees the coin and the word). There whenever the
// account key is.
function paintShopKey() {
  const b = $('#tb-shop');
  if (!b || !account || !shop) return;
  b.hidden = !account.offered();
  const c = account.coins();
  b.innerHTML = `${c === null ? '' : `<i class="tb-face">${fighterHTML(fighter, '', false, myWear())}</i>`}${c === null ? `${shopIcon('coin')}<span>${esc(shop.words('shop'))}</span>` : `<b class="num">${fmt(c)}</b>${shopIcon('coin')}`}`;
  b.setAttribute('aria-label', c === null ? shop.words('shop') : `${shop.words('shop')}: ${fmt(c)} ${shop.words('coins')}`);
  b.title = shop.words('shop');
  placeNudge();      // the coin count's width moves the key: the bubble under it follows
}
// What I wear changed (bought, put on, taken off, signed in or out): my animal is drawn again wherever it stands,
// and a room I am in is told, so the server puts the new outfit in my presence.
let wornAs = '';
function paintWear() {
  const now = wearKey(myWear());
  if (now === wornAs) return;
  wornAs = now;
  gym.refresh();
  if (S.room) S.room.presence({ an: fighter });
  if (S.view === 'menu' || S.view === 'setup' || S.view === 'rooms' || S.view === 'lobby') render();
}
function takeAccount({ name, an }) {
  let changed = false;
  if (typeof name === 'string' && name && name !== me.name) { me.name = name.slice(0, 14); store.set('clack-bible-me', me); playerName.set(me.name); changed = true; }
  if (Number.isInteger(an) && an >= 0 && an < FIGHTERS.length && an !== fighter) { fighter = an; store.set('clack-bible-fighter', fighter); changed = true; if (S.view !== 'play' && S.view !== 'final') { soloFighter = fighter; gym.refresh(); } }
  if (!changed) return;
  if (S.room) { S.room.presence({ n: me.name, an: fighter }); if (S.isHost) hostPeers(); }
  if (S.view === 'menu' || S.view === 'setup' || S.view === 'rooms' || S.view === 'lobby') render();
}
account = createAccount({
  host: () => $('#shell') || document.body, lang: () => lang, icon, sound: (k) => sound.play(k), toast,
  face: (an) => { const f = FIGHTERS[((an % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length]; return { src: `/img/boxer-${f.key}.png?v=3`, w: f.w, h: f.h }; },
  local: { name: () => me.name, an: () => fighter, label: () => me.name || t('an_' + FIGHTERS[fighter].key), take: takeAccount, rename: renameMe },
  room: () => (S.room && /^[0-9]{4}$/.test(String(S.code || '')) ? `room-${S.code}` : ''),
  onChange: () => {
    paintAccount(); paintShopKey(); tellConnection().then(paintWear);
    stayLive();
    sendRef();
    refCall();
    paintNudge();
    if (!signedIn()) dropInvite();
    if (!signedIn() || !wasSignedIn) S.roadAt = null;      // the road's progress is an account's: another's is never shown
    learnRoad();
    // Signed out: the animal chosen in the shop belongs to the account, not to this browser. A guest is whichever
    // animal the lot gives (the user's rule, 2026-12-16), so one is drawn now, as on a first visit.
    if (wasSignedIn && !signedIn() && !S.room) {
      fighter = (fighter + 1 + Math.floor(Math.random() * (FIGHTERS.length - 1))) % FIGHTERS.length;      // never the one just worn: signing out visibly hands the account's animal back
      soloFighter = fighter;
      store.set('clack-bible-fighter', fighter);
      gym.refresh();
      if (S.view === 'menu' || S.view === 'setup') render();
    }
    wasSignedIn = signedIn();
    if (S.view === 'door') render();      // the door asks a guest for a name and an animal, and nobody else
    // signed in from the sheet the brawl's sign brought up: straight on to the rooms
    if (account && account.user() && account.reason() === 'brawl' && S.view === 'menu') { account.close(); attempt += 1; S.mode = 'brawl'; renderRooms(); }
    // signed in from the sheet the shop's key brought up: on into the shop (never over a game)
    else if (account && account.user() && account.reason() === 'shop' && shop && !['play', 'brawl', 'final'].includes(S.view)) { account.close(); shop.show(); }
    // signed in from the sheet the road's sign brought up: on to the road
    else if (account && account.user() && account.reason() === 'road' && S.view === 'menu') { account.close(); road.open(); }
    // signed in from the sheet solo's sign brought up: on to solo's desk
    else if (account && account.user() && account.reason() === 'solo' && S.view === 'menu') { account.close(); attempt += 1; S.mode = 'solo'; renderSetup(); }
    // signed in from the daily duel's last screen: the sheet is put away, and the game just played is handed in
    else if (account && account.user() && account.reason() === 'daily') account.close();
    // the daily duel is an account's: whose it is has changed (a guest's game of today is handed in on signing in)
    if (signedIn()) daily.claim().then((took) => { if (!took) daily.learn(true).then(() => daily.refresh()); }); else daily.learn(true).then(() => daily.refresh());
    // signed out at solo's desk: solo is for the signed-in
    if (needSignIn() && S.view === 'setup') renderMenu();
    // signed out with the road open: it shuts (the road is for the signed-in)
    if (needSignIn()) road.close();
    // signed out with the shop open: it shuts
    if (!signedIn() && shop && shop.isOpen()) shop.close();
  },
  fmt,
  figure: (an, wear, cls = '') => fighterHTML(an, cls, false, wear),
  mark: (name) => shopIcon(name),
  animal: (an) => t('an_' + FIGHTERS[((an % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length].key),
});
// the invitation this browser came by (REF_KEY), handed in once I am signed in. Settled either way (taken, or not one
// the server will count: an old account, my own code, one already invited), it is forgotten; a busy server or a
// lost line leaves it for the next time.
let refSending = false;
async function sendRef() {
  const r = store.get(REF_KEY, null);
  if (!r || !signedIn() || refSending) return;
  if (typeof r.c !== 'string' || !(Date.now() - Number(r.t) < 14 * 86400000)) { store.set(REF_KEY, null); return; }
  refSending = true;
  const played = daily.hasTicket();      // the daily duel I played as a guest is being handed in with this (daily.claim): it is my first game
  try {
    const res = await fetch('/auth/invite', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ code: r.c }) });
    if (res.status === 401 || res.status === 429 || res.status >= 500) return;
    const d = await res.json().catch(() => ({}));
    store.set(REF_KEY, null);
    dropRefCall();
    if (res.ok && (d.friends || !played)) toast(t(played ? 'refDone' : d.friends ? 'refPal' : 'refIn', { name: (typeof d.name === 'string' && d.name.slice(0, 14)) || t('friendWord') }), 4200);
  } catch { /* the next sign-in tries again */ } finally { refSending = false; }
}
// Someone who came by an invite link and is not signed in: a strip over the bar says who invited them and what
// signing up does for that friend, with a key to the sign-in sheet and one that puts it away for good (2026-12-24,
// the user's wish). Like a friend's call into a room it lies over the bar and nothing else, never over a verse; it is
// shown on the menus only and leaves when a game starts, when they sign in, or when they put it away.
function dropRefCall() { if (refEl) { refEl.remove(); refEl = null; } }
async function refCall() {
  const r = store.get(REF_KEY, null);
  if (signedIn()) { dropRefCall(); return; }
  if (!r || typeof r.c !== 'string' || r.no || r.c !== refHere || refEl || inviteEl || !account || !account.offered() || !REF_VIEWS.includes(S.view)) return;
  if (!(Date.now() - Number(r.t) < 14 * 86400000)) { store.set(REF_KEY, null); return; }
  if (!refWho || refWho.c !== r.c) {
    if (refAsking) return;
    refAsking = true;
    try {
      const res = await fetch(`/auth/invite?code=${encodeURIComponent(r.c)}`, { cache: 'no-store' });
      if (res.status === 404) { store.set(REF_KEY, null); return; }      // no such code (the account is gone): nothing to say
      if (!res.ok) return;
      const d = await res.json();
      refWho = { c: r.c, name: typeof d.name === 'string' ? d.name : '', an: Number.isInteger(d.an) ? d.an : 0, w: d.wear && typeof d.wear === 'object' ? d.wear : null };
    } catch { return; } finally { refAsking = false; }
    if (refEl || signedIn() || !REF_VIEWS.includes(S.view) || !$('#bar')) return;
  }
  const name = palName(refWho);
  refEl = document.createElement('div');
  refEl.className = 'bar-invite ref-call';
  refEl.setAttribute('role', 'dialog');
  refEl.setAttribute('aria-label', `${name} ${t('refYou')}`);
  refEl.innerHTML = `<i class="tb-face">${fighterHTML(refWho.an, '', false, refWho.w)}</i><p><b translate="no">${esc(name)}</b><span>${esc(t('refYou'))}</span><small>${esc(t('refWhy'))}</small></p><button class="btn small gold" id="ref-go" type="button">${esc(t('refGo'))}</button><button class="tb-btn" id="ref-no" type="button" aria-label="${esc(t('refNo'))}" title="${esc(t('refNo'))}">${icon('cross', 18)}</button>`;
  $('#bar').append(refEl);
  $('#ref-no', refEl).addEventListener('click', () => { sound.play('back'); store.set(REF_KEY, { ...store.get(REF_KEY, r), no: true }); dropRefCall(); });
  $('#ref-go', refEl).addEventListener('click', () => { sound.play('select'); account.show(); });
}
// The bubble under my coins on the main menu (the user's ask, 2026-12-24): someone signed in who has finished a game
// and still lacks some of the Hearthside Series is asked to invite players. It bobs; pressing it opens the shop on the
// series; its ✕ shuts it for good, for this account on this browser (NUDGE_KEY). The server says when it is due
// (accounts.js: nudgeOf), so it goes by itself once the whole series is won.
function dropNudge() { if (nudgeEl) { nudgeEl.remove(); nudgeEl = null; } }
function placeNudge() {
  const key = $('#tb-shop'), bar = $('#bar');
  if (!nudgeEl || !key || !bar) return;
  const k = key.getBoundingClientRect(), b = bar.getBoundingClientRect();
  const w = nudgeEl.offsetWidth, mid = k.left + k.width / 2 - b.left;
  const left = Math.max(8, Math.min(b.width - w - 8, mid - w / 2));      // under the coins, kept inside the screen
  nudgeEl.style.left = `${Math.round(left)}px`;
  nudgeEl.style.setProperty('--tail', `${Math.round(Math.max(14, Math.min(w - 14, mid - left)))}px`);
}
function paintNudge() {
  const key = $('#tb-shop');
  const off = store.get(NUDGE_KEY, []);
  const want = !!account && account.nudge() && S.view === 'menu' && !inviteEl && !!key && !key.hidden && !(Array.isArray(off) && off.includes(account.id()));
  if (!want) { dropNudge(); return; }
  if (!nudgeEl) {
    nudgeEl = document.createElement('div');
    nudgeEl.className = 'coin-nudge';
    nudgeEl.innerHTML = `<button class="coin-nudge-go" type="button"></button><button class="coin-nudge-no" type="button">${icon('cross', 14)}</button>`;
    $('#bar').append(nudgeEl);
    $('.coin-nudge-go', nudgeEl).addEventListener('click', () => { sound.play('select'); if (!shop || !account.user()) return; account.close(); shop.show('series'); });
    $('.coin-nudge-no', nudgeEl).addEventListener('click', () => {
      sound.play('back');
      const was = store.get(NUDGE_KEY, []);
      const ids = (Array.isArray(was) ? was : []).filter((x) => typeof x === 'string').slice(-19);
      store.set(NUDGE_KEY, [...ids, account.id()]);
      dropNudge();
    });
  }
  $('.coin-nudge-go', nudgeEl).textContent = t('nudgeSay');
  const no = $('.coin-nudge-no', nudgeEl);
  no.setAttribute('aria-label', t('nudgeNo')); no.title = t('nudgeNo');
  placeNudge();
}
window.addEventListener('resize', placeNudge);
// The live connection (rooms, brawls) is told who I am whenever that changes, so a finished brawl lands on my profile.
// A connection made later carries the sign-in cookie by itself.
let toldAs = null;
async function tellConnection() {
  if (!account || !isLive()) return;
  const u = account.user();
  const id = u ? u.id : '';
  if (toldAs === id) return;
  toldAs = id;
  identify(id ? await account.ticket() : null);
}
// Signed in, the page keeps its line to the server from the start: the server then knows I am on line, and a friend's
// invitation to their room can reach me wherever I am (net.js: goLive; 2026-12-16).
let goingLive = false;
async function stayLive() {
  if (!signedIn() || isLive() || goingLive) return;
  goingLive = true;
  const ok = (await loadIo()) && (await goLive());
  goingLive = false;
  if (ok) tellConnection();
}
$('#tb-acct')?.addEventListener('click', () => account.show());
shop = createShop({
  host: () => $('#shell') || document.body, lang: () => lang, icon, sound: (k) => sound.play(k), toast, account, fmt,
  fighter: () => fighter,
  figure: (an, wear) => fighterHTML(an, '', false, wear),
  animals: FIGHTERS, animalName: (k) => t('an_' + FIGHTERS[k].key), choose: pickFighter,
});
// The shop is for the signed-in only (the user's rule, 2026-12-17): a guest who presses its key gets the sign-in
// sheet, which says why, and walks on into the shop once signed in.
$('#tb-shop')?.addEventListener('click', () => {
  if (needSignIn()) { sound.play('select'); account.close(); account.show('shop'); return; }
  account.close(); shop.show();
});
paintShopKey();

// ---------- the Champion's Road (road.js; 2026-12-17; the menu's third sign opens it) ----------
// Sixteen boxers, one after another. The page is road.js; a bout is a brawl of two that the server runs (site/brawl.js)
// in a room for one, which nobody else can enter and no board lists. How far I have come is my account's; a guest's
// is kept here on the device (and wins no coins).
let roadTable = null;
const roadLocal = () => Math.min(16, Math.max(0, Math.round(Number(store.get('bg-road', 0))) || 0));
const road = createRoad({
  host: () => $('#shell') || document.body, lang: () => lang, icon, sound: (k) => sound.play(k), fmt,
  fighterHTML, fighters: FIGHTERS, bible, coin: shopIcon('coin'),
  me: () => ({ an: fighter, wear: myWear(), name: me.name }),
  signedIn: () => signedIn(),
  table: async () => {
    if (roadTable) return roadTable;
    try { const r = await fetch('/bible/road', { cache: 'no-cache' }); const d = r.ok ? await r.json() : null; if (d && Array.isArray(d.stages)) roadTable = d; } catch { /* the page says it could not be loaded */ }
    return roadTable;
  },
  reached: async () => {
    if (!signedIn()) return needSignIn() ? 0 : roadLocal();      // (a guest's own count only where there is no signing in at all)
    try { const r = await fetch('/auth/stats', { cache: 'no-store', credentials: 'same-origin' }); const d = r.ok ? await r.json() : null; if (d && d.stats && Number.isInteger(d.stats.road)) { S.roadAt = d.stats.road; return d.stats.road; } } catch { /* what was known last will do */ }
    return Number.isInteger(S.roadAt) ? S.roadAt : 0;
  },
  fight: (k) => roadFight(k),
});
// What the road's sign on the menu says under its name: how many I have beaten, once that is known (an account's
// is asked of the server once; a guest's is kept on this device), and how many there are until then.
function roadSubText() {
  const n = signedIn() ? (Number.isInteger(S.roadAt) ? S.roadAt : 0) : needSignIn() ? 0 : roadLocal();
  return n > 0 ? t('roadAt', { a: n, b: 16 }) : t('roadSub');
}
function paintRoadSign() { const el = $('#road-sign .hs-sub'); if (el && el.textContent !== roadSubText()) el.textContent = roadSubText(); }
async function learnRoad() {
  if (signedIn() && !Number.isInteger(S.roadAt) && !S.roadAsked) {
    S.roadAsked = true;
    try { const r = await fetch('/auth/stats', { cache: 'no-store', credentials: 'same-origin' }); const d = r.ok ? await r.json() : null; if (d && d.stats && Number.isInteger(d.stats.road)) S.roadAt = d.stats.road; } catch { /* the sign says how many boxers there are */ }
    S.roadAsked = false;
  }
  paintRoadSign();
}
async function roadFight(k) {
  const mine = ++attempt;
  if (!(await loadIo())) return 'fail';
  const before = signedIn() ? (Number.isInteger(S.roadAt) ? S.roadAt : 0) : roadLocal();
  for (let tries = 0; tries < 8; tries++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    let room;
    try { room = await openRoom(`bg-${code}`, null, { solo: true }); } catch (e) { if (e && (e.code === 'room_gone' || e.code === 'room_full')) continue; return 'fail'; }
    if (mine !== attempt) { room.leave(); return ''; }
    if (!room.first.ownerKey) { room.leave(); continue; }      // somebody has this number
    room.presence({ id: me.id, n: me.name || t('an_' + FIGHTERS[fighter].key), an: fighter });
    S.room = room; S.code = ''; S.isHost = true; S.st = null; S.mode = 'brawl';
    S.road = { k, before };
    room.on('bw', (data) => { if (S.room === room) brawl.on(data); });
    room.onConnection((state) => onLine(room, state));
    let res = null;      // (asked again while the server has not yet heard who is in the room: see duelStart)
    for (let n = 0; n < 10; n++) {
      res = await room.send('bw:start', { road: k });
      if (S.room !== room || !res || res.ok || res.code !== 'too_few') break;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (S.room !== room) return '';
    if (!res || !res.ok) { roadQuit(); return res && res.code === 'locked' ? 'locked' : 'fail'; }
    road.close();
    return '';
  }
  return 'fail';
}
// out of the bout's room, without a word to anybody (there is nobody else in it)
function roadQuit() {
  const room = S.room;
  S.road = null; S.room = null; S.st = null; S.isHost = false; S.code = '';
  netFlag.hidden = true;
  brawl.close();
  if (room) { room.send('bw:stop'); setTimeout(() => room.leave(), 200); }
}
// the bout is over: back to the menu, with the road open on how it went
function roadDone(d) {
  const info = S.road;
  roadQuit();
  if (!signedIn() && d.win && d.stage === roadLocal()) store.set('bg-road', d.stage + 1);
  const first = !!(d.win && info && d.stage === info.before);
  if (signedIn() && first) S.roadAt = d.stage + 1;
  S.play = null;
  S.mode = 'solo';
  renderMenu();
  road.open({ stage: d.stage, win: !!d.win, rounds: d.rounds, first });
  if (account && signedIn()) setTimeout(() => account.pull(true), 800);      // the coins a first win gave: my purse is read again
}
papers.links().then((url) => { if (url && $('#tb-give')) $('#tb-give').hidden = false; });
const chat = createChat({ stage: $('#stage'), ring: stageIn, t: (key) => t(key), send: (text) => !!S.room && S.room.chat(text) });

// ---------- choosing verses ----------
// Every verse at the chosen level, in the part of the Bible being played, is as likely as any other.
// The rules: no verse twice in one game, and none of the few that have no English words.
function chooseVerses(cfg, skip = null, tries = Infinity) {
  const runs = scopeRuns(cfg.s);
  let pool = [];
  for (const [a, n] of pools[LEVELS.indexOf(cfg.d)] || []) {
    for (const [ra, rz] of runs) { const x = Math.max(a, ra), z = Math.min(a + n, rz); if (z > x) pool.push([x, z - x]); }
  }
  let size = pool.reduce((sum, [, n]) => sum + n, 0);
  if (size < cfg.n * 3) { pool = runs.map(([a, z]) => [a, z - a]); size = pool.reduce((sum, [, n]) => sum + n, 0); }   // the levels did not load: any verse will do
  const picked = new Set();
  while (picked.size < cfg.n && tries-- > 0) {
    let k = Math.floor(Math.random() * size);
    for (const [a, n] of pool) {
      if (k < n) { if (!bible.gaps.has(a + k) && !(skip && skip.has(a + k))) picked.add(a + k); break; }
      k -= n;
    }
  }
  return [...picked];
}
// ---------- menu ----------
// the stage on the menus: one verse and where it is from, which is the whole game in a picture
// The verse is written on a scroll: two rods and the parchment between them. A new one unrolls from the middle,
// and then its words are written onto it (every letter has its place from the start, so nothing moves meanwhile).
const RODS = '<i class="rod l"></i><i class="rod r"></i>';
let inkEnd = null;
function writeOut(art, el, text, delay = 0) {
  if (inkEnd) inkEnd();
  const chars = Array.from(text);
  if (reduced || !chars.length) return;
  const ms = Math.min(1500, Math.max(420, chars.length * (lang === 'zh' ? 30 : 12)));
  const done = document.createElement('span');
  const rest = document.createElement('span');
  rest.className = 'unwritten';
  rest.textContent = text;
  el.textContent = '';
  el.append(done, rest);
  let raf = 0, t0 = 0, i = 0;
  const end = () => { cancelAnimationFrame(raf); if (el.isConnected) el.textContent = text; art.removeEventListener('pointerdown', end); if (inkEnd === end) inkEnd = null; };
  const step = (now) => {
    if (!el.isConnected) { if (inkEnd === end) inkEnd = null; return; }
    if (!t0) t0 = now + delay;
    const want = Math.min(chars.length, Math.max(0, Math.ceil(((now - t0) / ms) * chars.length)));
    if (want > i) {
      if (Math.floor(want / 4) > Math.floor(i / 4)) sound.play('type', 0.4);
      i = want;
      done.textContent = chars.slice(0, i).join('');
      rest.textContent = chars.slice(i).join('');
    }
    if (i >= chars.length) { end(); return; }
    raf = requestAnimationFrame(step);
  };
  inkEnd = end;
  art.addEventListener('pointerdown', end);       // a tap on the scroll, and it is all there
  raf = requestAnimationFrame(step);
}
function unroll(art) {
  if (reduced || !art) return;
  art.classList.add('unroll');
  art.addEventListener('animationend', (e) => { if (e.target === art) art.classList.remove('unroll'); });
}
const sampleHTML = () => {
  const q = S.sample && texts.has(S.sample.q) ? S.sample.q : null;
  return `<article class="dialog sample scroll">${RODS}<span class="who"><span class="chip go">${icon('check', 18)}${q === null ? t('sampleRef') : esc(refText(q))}</span></span><p class="verse-text" lang="${lang === 'zh' ? 'zh-Hans' : 'en'}">${q === null ? t('sample') : esc(texts.get(q)[lang])}</p></article>`;
};
function paintSample(fresh) {
  stageIn.innerHTML = sampleHTML();
  if (!fresh) return;
  const art = $('.dialog.sample', stageIn);
  unroll(art);
  writeOut(art, $('.verse-text', art), $('.verse-text', art).textContent, 380);
}
// The book answers a tap. On the menus it opens at another well-known verse, which unrolls on the scroll; during
// a round it only hops.
const SAMPLES = [[18, 23, 1], [42, 3, 16], [39, 5, 14], [19, 3, 5], [49, 4, 13], [45, 13, 13], [22, 40, 31], [18, 119, 105], [57, 11, 1], [0, 1, 3]];     // [book, chapter, verse]
let sampleAt = -1, sampleBusy = false, sampleShut = 0;
async function onBook() {
  const btn = $('#book-btn');
  if (!reduced) { btn.classList.remove('hop'); void btn.offsetWidth; btn.classList.add('hop'); }
  if (S.view === 'play' || sampleBusy || !$('.dialog.sample', stageIn)) { sound.play('move'); return; }
  sampleBusy = true;
  sound.play('select');
  buzz('tap');
  const k = (sampleAt + 1) % SAMPLES.length;
  const [b, c, v] = SAMPLES[k];
  const q = bible.chapStart(b, c) + v - 1;
  const ok = texts.has(q) || await loadVerses([q]);
  sampleBusy = false;
  if (!ok || !texts.has(q) || S.view === 'play' || !$('.dialog.sample', stageIn)) return;
  sampleAt = k;
  S.sample = { q };
  scene.set('open');
  clearTimeout(sampleShut);
  sampleShut = setTimeout(() => { if (S.view !== 'play') scene.set('shut'); }, 1800);
  paintSample(true);
}
// how the score falls as a guess gets further from the verse: six bars
function scaleHTML() {
  const steps = [0, 100, 350, 700, 1400, 2800];
  return `<ol class="scale">${steps.map((d) => `<li><b class="num">${fmt(scoreFor(d))}</b><i style="--h:${Math.max(1, Math.round((scoreFor(d) / TOP) * 14))}"></i><span>${d === 0 ? t('exact') : fmt(d)}</span></li>`).join('')}</ol>`;
}
// The menu is the hall itself. The four ways in (solo, multiplayer, the Champion's Road, and one that is not open
// yet) are four signs standing in front of the ring, which
// hall.js draws; under the hall there is only a line of small print, and what went wrong if something did. A room is
// joined by its link or its code to scan (renderDoor), so there is no box for a room's number here (2026-12-12).
// (solo's sign shows my animal and a rival since 2026-12-25, when solo became a fight with the computer; the
// multiplayer sign shows three)
const menuSigns = () => [
  // (the order is the hall's: the first two stand on the ring's left, one over the other, and the last two on its
  // right; in one row, and in a phone's two columns, they read the same way. 2026-12-25, the user's layout)
  { id: 'solo', name: t('solo'), sub: t('soloSub'), with: 'rival', art: 'l' },
  { id: 'road-sign', name: t('road'), sub: roadSubText(), with: 'belt', art: 'road' },
  { id: 'create', name: t('brawl'), sub: t('brawlSub'), with: 'crowd', art: 'r' },
  { id: 'party-sign', name: t('party'), sub: t('partySub'), with: 'crowd', art: 'soon', soon: t('soon') },
];
function renderMenu() {
  const from = S.view;
  const snap = from === 'setup' ? zoomSnap(stageIn) : null;
  const fresh = setView('menu');
  hallway.attract({ signs: menuSigns(), daily: daily.keyState() });
  app.innerHTML = `
    <div class="col menu">
      ${S.notice ? `<p class="notice-box" role="status">${icon('cross', 18)}<span>${esc(S.notice)}</span></p>` : ''}
      <p class="status${S.error ? ' error' : ''}" id="error" role="alert">${S.error ? `${icon('cross', 18)}<span>${esc(S.error)}</span>` : ''}</p>
      <p class="source muted">${t('source', { t: bible.translations[lang], n: fmt(bible.total) })}</p>
      <nav class="menu-links" aria-label="${esc(t('more'))}">
        <button type="button" data-paper="faq">${esc(t('l_faq'))}</button>
        <a href="${lang === 'zh' ? '/about/zh' : '/about'}">${esc(t('l_about'))}</a>
        <a href="/privacy">${esc(t('l_privacy'))}</a>
        <a href="/terms">${esc(t('l_terms'))}</a>
      </nav>
    </div>`;
  for (const b of app.querySelectorAll('[data-paper]')) b.addEventListener('click', () => papers.show(b.dataset.paper));
  S.notice = '';
  S.error = '';
  const solo = $('#solo'), create = $('#create');
  // the signs outlive this screen being painted again (the hall is only built anew when it must be): one handler each
  // (since 2026-12-25 solo is for the signed-in: a guest plays the daily duel, and gets the sign-in sheet here)
  if (solo) solo.onclick = () => { if (needSignIn()) { sound.play('select'); account.show('solo'); return; } attempt += 1; S.mode = 'solo'; renderSetup(); };
  // the daily duel's key: straight into the fight, in this very ring; once today's is played, the day's board
  const dailyKey = $('#hall-daily');
  if (dailyKey) dailyKey.onclick = () => dailyGo();
  daily.learn();
  warmFight();      // what a fight needs is fetched while the menu stands idle
  if (create) create.disabled = false;
  // The brawl's sign leads to the board of rooms (renderRooms, 2026-12-14): a room is made or joined there.
  if (create) create.onclick = () => {
    if (needSignIn()) { sound.play('select'); account.show('brawl'); return; }      // a guest: the sign-in sheet, which says why
    attempt += 1; S.mode = 'brawl'; renderRooms();
  };
  // the third sign opens the Champion's Road over the menu (road.js); the fourth is a way in that is not open yet
  const roadSign = $('#road-sign');
  // (since 2026-12-17 the road is for the signed-in, like the rooms: a guest gets the sign-in sheet, which says why)
  if (roadSign) roadSign.onclick = () => { sound.play('select'); if (needSignIn()) { account.show('road'); return; } road.open(); };
  learnRoad();
  // back from solo's desk the hall is the one already standing (nothing in it steps in again; where the desk had
  // moved the ring, a phone, it is carried back)
  if (from === 'setup') { zoomPlay(snap, stageIn); if (fresh) stepIn(app); } else if (fresh) stepIn(app, stageIn);
}

// What a fight needs and the menu does not (the line to the server, the crowd, the props, the desk's plates, the
// skills' pictures) is fetched once the menu has been standing a moment, so that nothing arrives late while the ring
// is coming nearer. The pictures are the ones the style sheets name, at the addresses they name them by.
let warmed = false;
function warmFight() {
  if (warmed) return;
  warmed = true;
  const go = () => {
    loadIo();
    const urls = new Set(['book', 'compass', 'fist', 'babel', 'lock', 'plug'].map((n) => `/img/sk-${n}.png?v=1`));      // brawl.js: pix()
    const want = /url\("?(\/img\/(?:fan-|prop-|plate-|counter|scale|fx-|ground)[^")]*)"?\)/g;
    const walk = (list) => {
      for (const r of list) {
        if (r.cssRules && r.cssRules.length) { walk(r.cssRules); continue; }
        const text = r.cssText || '';
        if (!text.includes('/img/')) continue;
        for (const m of text.matchAll(want)) urls.add(m[1]);
      }
    };
    for (const sheet of document.styleSheets) { try { walk(sheet.cssRules); } catch { /* another site's sheet (the fonts) */ } }
    for (const u of urls) { const im = new Image(); im.decoding = 'async'; im.src = u; }
  };
  // (after the page's own pictures are all in, and a moment more)
  const soon = () => setTimeout(() => { if (window.requestIdleCallback) window.requestIdleCallback(go, { timeout: 3000 }); else go(); }, 900);
  if (document.readyState === 'complete') soon(); else window.addEventListener('load', soon, { once: true });
}

// ---------- a fight for one: the daily duel and solo (2026-12-25) ----------
// Both are a brawl of two that the server runs (site/brawl.js) in a room for one, as a bout on the Champion's Road
// is: nobody else can enter it and no board lists it. S.duel says which is on: { kind: 'daily' | 'solo', ask: what
// was asked of the server, ran: the rival's animal, carrying: the hall on screen is being carried into the fight }.
// A fight asked for from the menu or from solo's desk starts in the hall that is standing there: the same ring
// comes nearer and the bars come up, with no other screen in between (zoom.js).
// A player's first daily duel (2026-12-26, the user's choice): the fight's screen comes up as always, and over it a
// board introduces the three skills. The first verse waits for the board to be closed (its key, its cross, Escape
// or a press beside it): the server holds it (bw:start { hold }, then bw:go; site/brawl.js), and starts by itself
// if no word comes for a long while. Once per browser for the signed-in (BRIEF_KEY),
// every time the key is pressed for a guest (the user, 2026-12-28); never for a duel left in the middle.
const BRIEF_KEY = 'clack-bible-daily-brief';
let briefEl = null, briefRoom = null;
function closeBrief(go = true) {
  const el = briefEl, room = briefRoom;
  if (!el) return;
  briefEl = null; briefRoom = null;
  document.removeEventListener('keydown', briefKey, true);
  store.set(BRIEF_KEY, true);
  if (go && room && S.room === room) { sound.play('select'); room.send('bw:go', {}); }
  if (!go) { el.remove(); return; }
  el.classList.add('out');
  setTimeout(() => el.remove(), 160);
}
function briefKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeBrief(); } }
function openBrief(room, cfg) {
  if (briefEl) closeBrief(false);
  if (S.room !== room || !S.duel || !cfg || !cfg.skills) { room.send('bw:go', {}); return; }
  const touch = window.matchMedia && window.matchMedia('(hover: none), (pointer: coarse)').matches;
  const el = document.createElement('div');
  el.className = 'brief-veil';
  el.innerHTML = `<div class="brief console" role="dialog" aria-modal="true" aria-labelledby="brief-h">
      <div class="ch-head"><p class="ch-title" id="brief-h"><span>${esc(t('brief_h'))}</span></p><button class="ch-close" id="brief-x" type="button" aria-label="${esc(t('close'))}">${icon('cross', 18)}</button></div>
      ${skillGuideHTML(lang, { skills: cfg.skills }, 'self')}
      <p class="gd-rule">${esc(t('brief_mp'))}</p>
      <p class="brief-how">${esc(t(touch ? 'brief_hold' : 'brief_hover'))}</p>
      <button class="btn gold brief-ok" id="brief-ok" type="button">${esc(t('brief_ok'))}</button>
    </div>`;
  document.body.append(el);
  briefEl = el; briefRoom = room;
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('#brief-x, #brief-ok')) closeBrief(); });
  document.addEventListener('keydown', briefKey, true);
  $('#brief-ok', el).focus({ preventScroll: true });
}
const daily = createDaily({
  stage: stageIn, app, lang: () => lang, fmt, store, fighterHTML,
  coin: shopIcon('coin'),
  me: () => ({ an: fighter, wear: myWear(), name: me.name }),
  animal: (an) => t('an_' + FIGHTERS[((an % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length].key),
  ref: () => { const r = store.get(REF_KEY, null); return r && typeof r.c === 'string' && Date.now() - Number(r.t) < 14 * 86400000 ? r.c : ''; },
  signedIn: () => signedIn(), canSignIn: () => needSignIn(),
  signIn: () => { sound.play('select'); account.show('daily'); },
  card: (d) => account.peek(d),
  share: (d) => share.show(d),
  toast: (text) => toast(text, 3200),
  purse: () => { if (account && signedIn()) setTimeout(() => account.pull(true), 600); },
  show: () => setView('daily', 'final'),
  back: () => { duelQuit(); S.mode = 'solo'; renderMenu(); },
  replay: () => { const ran = S.duel ? S.duel.ran : undefined; duelQuit(); duelStart('daily', { daily: 1 }, ran).then((r) => { if (r) { S.error = t('e_duel'); S.mode = 'solo'; renderMenu(); } }); },
  solo: () => { duelQuit(); S.mode = 'solo'; renderMenu(); renderSetup(); },
  // what the server said about today (my score, my place) is in: the key on the menu says it
  changed: () => { if (S.view === 'menu') hallway.dailyKey(daily.keyState()); },
});
let duelBusy = false;
async function duelStart(kind, ask, ran) {
  if (duelBusy) return '';
  duelBusy = true;
  const mine = ++attempt;
  const fromHall = S.view === 'menu' || S.view === 'setup';
  const rival = Number.isInteger(ran) ? ran : hallway.rival();
  if (fromHall) hallway.going(true);
  const fail = (code) => { duelBusy = false; if (S.view === 'menu' || S.view === 'setup') hallway.going(false); return code || 'fail'; };
  if (!(await loadIo())) return fail('fail');
  daily.fresh();
  for (let tries = 0; tries < 8; tries++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    let room;
    try { room = await openRoom(`bg-${code}`, null, { solo: true }); } catch (e) { if (e && (e.code === 'room_gone' || e.code === 'room_full')) continue; return fail('fail'); }
    if (mine !== attempt) { room.leave(); duelBusy = false; return ''; }
    if (!room.first.ownerKey) { room.leave(); continue; }      // somebody has this number
    room.presence({ id: me.id, n: me.name || t('an_' + FIGHTERS[fighter].key), an: fighter });
    S.room = room; S.code = ''; S.isHost = true; S.st = null; S.mode = 'brawl';
    S.duel = { kind, ask, ran: rival, carrying: false };
    room.on('bw', (data) => {
      if (S.room !== room) return;
      // the fight begins while the hall it was asked from is still standing: that hall is carried into it
      if (data && data.k === 'begin' && S.duel && (S.view === 'menu' || S.view === 'setup')) {
        const snap = zoomSnap(stageIn);
        followScene(true);
        S.duel.carrying = true;
        brawl.on(data);
        S.duel.carrying = false;
        zoomPlay(snap, stageIn, { ...GLIDE, rise: [$('.bw-deck', app)], fade: [hud, kind === 'daily' ? $('#gauge') : null] });
        // (the board comes up once the hall has drawn near)
        if (ask.hold) setTimeout(() => openBrief(room, data.cfg), 560);
        return;
      }
      // (the fight went on without waiting for the board, or was called off: the board goes)
      if (briefEl && briefRoom === room) closeBrief(false);
      brawl.on(data);
    });
    room.onConnection((state) => onLine(room, state));
    // (my name and animal reach the server a moment after the room is entered, since it looks the name up: a start
    // that comes before them is told there is nobody to fight, and is asked again)
    let res = null;
    for (let k = 0; k < 10; k++) {
      res = await room.send('bw:start', { ...ask, ran: rival });
      if (S.room !== room || !res || res.ok || res.code !== 'too_few') break;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (S.room !== room) { duelBusy = false; return ''; }
    if (!res || !res.ok) { duelQuit(); return fail(res && res.code); }
    duelBusy = false;
    return '';
  }
  return fail('fail');
}
// out of the fight's room, without a word to anybody (there is nobody else in it)
function duelQuit() {
  const room = S.room;
  if (!S.duel) return;
  // (a daily duel left in the middle: the key on the menu learns how far it got, and says "continue")
  if (S.duel.kind === 'daily') setTimeout(() => daily.learn(true), 500);
  S.duel = null; S.room = null; S.st = null; S.isHost = false; S.code = '';
  closeBrief(false);
  netFlag.hidden = true;
  zoomStop();
  brawl.close();
  if (room) { room.send('bw:stop'); setTimeout(() => room.leave(), 200); }
}
// "play again" on a solo fight's last screen: the same fight once more, against the same animal
async function duelAgain() {
  const was = S.duel;
  if (!was || duelBusy) return;
  duelQuit();
  const r = await duelStart(was.kind, was.ask, was.ran);
  if (r) { S.error = t('e_duel'); S.mode = 'solo'; renderMenu(); }
}
// the daily duel's key was pressed
async function dailyGo() {
  if (duelBusy) return;
  sound.play('select');
  // today's is played (an account plays it once a day): the key leads to the day's board
  if (signedIn() && daily.done()) { daily.board(); return; }
  // (a guest, or an account's first daily duel in this browser: the first verse waits for the skills' introduction to be closed)
  const hold = (!signedIn() || !store.get(BRIEF_KEY, false)) && !daily.keyState().run;
  const r = await duelStart('daily', hold ? { daily: 1, hold: true } : { daily: 1 });
  if (!r) return;
  if (r === 'done') { await daily.learn(true); if (S.view === 'menu') daily.board(); return; }
  if (S.view === 'menu') { sound.play('wrong'); toast(t('e_duel'), 2600); }
}

// ---------- the board of rooms (2026-12-14) ----------
// What the brawl's sign leads to: every room that is open, the ones still filling first (they can be joined) and
// then the ones where a fight is on (they can be watched, and whoever watches is in the next fight), and a key
// that makes a room of my own, which is the screen the sign used to lead to. The server says what is open
// (GET /bible/rooms, asked every few seconds while this screen is up): a room's number, its host's name, the
// animals in it, and how far its fight has got. The names are other people's words: always put in as text.
// gone: a room that has just been closed under me (mine, or one whose host left). The server still counts it for a
// moment, and the board must not offer it.
const board = { run: 0, timer: 0, shown: null, busy: false, fails: 0, gone: { code: '', until: 0 } };
const ROOMS_EVERY = 3000;
function roomsOK(d) {
  return !!d && Array.isArray(d.rooms) && d.rooms.every((r) => r && /^\d{4}$/.test(r.c) && typeof r.h === 'string' && Array.isArray(r.f) && ['open', 'full', 'play'].includes(r.s));
}
function boutHTML(r, max) {
  const playing = r.s === 'play';
  const key = r.s === 'open' ? `<button class="btn game small bout-go" type="button" data-code="${r.c}">${t('rb_join')}</button>`
    : playing ? `<button class="btn alt small bout-go" type="button" data-code="${r.c}">${t('rb_watch')}</button>`
      : `<b class="bout-shut">${t('rb_full')}</b>`;
  return `
    <li class="bout-row" data-s="${r.s}">
      <i class="bout-lamp" aria-hidden="true"></i>
      <p class="bout-who"><b title="${esc((typeof r.t === 'string' && r.t ? r.t : r.h).slice(0, 14))}">${esc((typeof r.t === 'string' && r.t ? r.t : r.h).slice(0, 14))}</b><small class="num" translate="no">${r.c}</small><small class="bout-mode">${t('gm_' + (GAME_MODES.includes(r.m) ? r.m : 'ffa'))}</small></p>
      <div class="bout-ring" aria-hidden="true">${r.f.slice(0, max).map((an) => fighterHTML(an, 'mini')).join('')}${playing ? '' : '<i class="bout-seat"></i>'.repeat(Math.max(0, max - r.f.length))}</div>
      <b class="bout-n num">${playing ? esc(t('rb_round', { n: Math.max(1, Number(r.r) || 1) })) : `${Math.min(Number(r.n) || 0, max)}/${max}`}</b>
      ${key}
    </li>`;
}
function paintRooms(d) {
  const list = $('#bouts-list');
  if (!list) return;
  const now = `${lang}|${JSON.stringify(d)}`;
  if (now === board.shown) return;
  board.shown = now;
  const max = Number.isInteger(d.max) && d.max > 1 ? d.max : 8;
  const open = d.rooms.filter((r) => r.s !== 'play');
  const playing = d.rooms.filter((r) => r.s === 'play');
  // the key the keyboard was on stays the keyboard's, when its room is still on the board
  const held = document.activeElement && document.activeElement.closest ? document.activeElement.closest('.bout-go') : null;
  const heldCode = held ? held.dataset.code : '';
  const cap = (key, n) => `<li class="bout-cap"><span>${t(key)}</span><b class="num">${n}</b></li>`;
  list.innerHTML = (open.length ? cap('rb_open', open.length) + open.map((r) => boutHTML(r, max)).join('') : '')
    + (playing.length ? cap('rb_play', playing.length) + playing.map((r) => boutHTML(r, max)).join('') : '');
  $('#bouts').dataset.state = d.rooms.length ? 'list' : 'none';
  if (heldCode) { const again = $(`.bout-go[data-code="${heldCode}"]`, list); if (again) again.focus({ preventScroll: true }); }
  if (board.busy) $$('.bout-go', list).forEach((b) => { b.disabled = true; });
}
async function pullRooms() {
  let d = null;
  try {
    const res = await fetch('/bible/rooms', { cache: 'no-store' });
    if (res.ok) d = await res.json();
  } catch (e) { d = null; }
  if (S.view !== 'rooms') return;
  if (!roomsOK(d)) {
    // the board keeps what it last showed; only when the server has been out of reach a while does it say so
    board.fails += 1;
    if (board.fails === 3 && !board.busy) boardSay('e_net');
    return;
  }
  if (board.fails >= 3 && !board.busy) boardSay('');
  board.fails = 0;
  if (board.gone.code && Date.now() < board.gone.until) d = { ...d, rooms: d.rooms.filter((r) => r.c !== board.gone.code) };
  paintRooms(d);
}
function watchRooms() {
  clearTimeout(board.timer);
  const mine = ++board.run;
  const tick = async () => {
    if (S.view !== 'rooms' || mine !== board.run) return;
    if (!document.hidden) await pullRooms();
    if (S.view !== 'rooms' || mine !== board.run) return;
    board.timer = setTimeout(tick, ROOMS_EVERY);
  };
  tick();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.view === 'rooms') watchRooms(); });
function boardSay(key, bad = true) {
  const el = $('#error');
  if (!el) return;
  el.className = `status${key && bad ? ' error shake' : ''}`;
  el.innerHTML = !key ? '' : bad ? `${icon('cross', 18)}<span>${t(key)}</span>` : `<span class="caret">${t(key)}</span>`;
  if (key && bad) sound.play('wrong');
}
function boardBusy(on) {
  board.busy = on;
  $$('.bout-go, #create').forEach((b) => { b.disabled = on; });
}
function renderRooms() {
  if (needSignIn()) { S.mode = 'solo'; renderMenu(); return; }      // a guest has no board of rooms (one who leaves a room they came into by its link lands here)
  const fresh = setView('rooms');
  S.mode = 'brawl';
  // the hall is not on this screen: its sparring stops, and the menu builds it again
  hallway.close();
  stageIn.replaceChildren();
  board.shown = null;
  board.busy = false;
  board.fails = 0;
  app.innerHTML = `
    <div class="bouts" id="bouts" data-state="wait">
      <section class="bouts-card">
        <h2 class="bouts-title">${t('brawl')}</h2>
        <ol class="bouts-list" id="bouts-list"></ol>
        <p class="bouts-none"><img src="/img/room-quiet.png?v=1" alt="" width="382" height="463" draggable="false"><span>${t('rb_none')}</span></p>
      </section>
      <div class="rig console" data-rig="rooms">
        <button class="rig-back" id="back" type="button">${icon('back', 18)}<span>${t('back')}</span></button>
        <p class="status" id="error" role="alert"></p>
        <button class="btn rig-start" id="create" type="button"><img class="btn-door" src="/img/room-door.png?v=1" alt="" width="57" height="84" draggable="false">${t('rb_new')}</button>
      </div>
    </div>`;
  $('#back').addEventListener('click', () => { attempt += 1; S.mode = 'solo'; sound.play('back'); renderMenu(); });
  // back here because the room was closed (its host left): the desk says so, once
  if (S.notice) { const el = $('#error'); el.className = 'status error'; el.innerHTML = `${icon('cross', 18)}<span>${esc(S.notice)}</span>`; S.notice = ''; }
  // Nobody is asked for a name at the door: a new player goes in under their animal's, and can change it in the room.
  const goIn = async (enter) => {
    if (board.busy) return;
    if (!me.name) setName(t('an_' + FIGHTERS[fighter].key));
    boardBusy(true);
    boardSay('connecting', false);
    const err = await enter();
    if (S.view !== 'rooms') return;       // in the room, or back at the menu
    boardBusy(false);
    boardSay(err || '');
    if (err) pullRooms();                 // the room may have gone, or filled: show the board as it is now
  };
  $('#create').addEventListener('click', () => goIn(createRoom));
  $('#bouts-list').addEventListener('click', (e) => {
    const b = e.target.closest('.bout-go');
    if (!b || b.disabled) return;
    sound.play('select');
    buzz('tap');
    goIn(() => joinRoom(b.dataset.code));
  });
  watchRooms();
  if (fresh) stepIn(app);
}

// the time slider runs from 10 seconds to 2 minutes, and one step past the end means "no limit"
const T_OFF = T_MAX + T_STEP;
const timeText = (v) => (v > T_MAX ? t('t_0') : t('secs', { n: v }));
// how many books each of the eight sets has, Genesis to Revelation (the first five sets are the Old Testament)
const SET_BOOKS = [5, 12, 5, 5, 12, 5, 13, 9];
// Where the verses of a game come from (2026-12-17, the user's wish: every set of books can be chosen, in solo and
// in a room; 2026-12-18: as many of them as one likes): 'all', 'ot', 'nt', or 'c' and the sets chosen, smallest
// first, each once: 'c0' is the five books of Moses alone, 'c26' poetry and wisdom with Paul's letters. They are the sets the strip under the keys is coloured by, and the ones a brawl calls
// "the same group" (site/brawl.js reads the same words and has the same eight).
const SET_SPAN = SET_BOOKS.map((n, k) => { const a = SET_BOOKS.slice(0, k).reduce((x, y) => x + y, 0); return [a, a + n - 1]; });
function scopeOk(s) { return typeof s === 'string' && (['all', 'ot', 'nt'].includes(s) || (s.length > 1 && /^c0?1?2?3?4?5?6?7?$/.test(s))); }
// the sets a range is made of ([] for the whole Bible or a Testament)
const setsOf = (s) => (scopeOk(s) && s[0] === 'c' ? [...s.slice(1)].map(Number) : []);
// the verses of a range, as runs [first, after last): sets side by side make one run
function scopeRuns(s) {
  const ks = setsOf(s);
  if (!ks.length) return [[s === 'nt' ? bible.ntStart : 0, s === 'ot' ? bible.ntStart : bible.total]];
  const runs = [];
  for (const k of ks) {
    const [a, z] = SET_SPAN[k], from = bible.starts[a], to = bible.starts[z] + bible.books[z].n, last = runs[runs.length - 1];
    if (last && last[1] === from) last[1] = to; else runs.push([from, to]);
  }
  return runs;
}
// the word beside 范围: one set by its short name, more by how many
const spanWord = (s) => { const ks = setsOf(s); return ks.length === 1 ? t('setS_' + ks[0]) : ks.length ? t('setsN', { n: ks.length }) : ''; };
// the strip under the keys: the sets not in play are dark (a Testament is done by its own rule in hall.css)
const rodOff = (s, k) => { const ks = setsOf(s); return ks.length > 0 && !ks.includes(k); };
// the desk's own word for a set that is chosen (beside 范围), and its fourth key lit
function paintSpan() {
  const ks = setsOf(S.cfg.s);
  const name = $('#span-name'), more = $('#span-more'), rodEl = $('.span-rod');
  if (name) name.textContent = spanWord(S.cfg.s);
  if (more) more.setAttribute('aria-pressed', String(ks.length > 0));
  if (rodEl) { rodEl.dataset.s = S.cfg.s; $$('s', rodEl).forEach((x, k) => x.classList.toggle('off', rodOff(S.cfg.s, k))); }
  $$('#span-tray .set-key').forEach((b) => b.setAttribute('aria-checked', String(ks.includes(Number(b.dataset.set)))));
  $$('.choice button[data-key="s"]').forEach((o) => o.setAttribute('aria-checked', String(o.dataset.val === S.cfg.s)));
}
// The eight sets, in a tray over the desk (the same board as the room's skill guide: it lies on the desk and takes
// no room from it, so nothing behind moves). A key is the set's colour, its name, and its first and last book.
// Any number of them can be lit (2026-12-18, the user's wish): a key turns its set on or off at once and the tray
// stays open; the last set lit cannot be put out (there would be nothing to ask). Coming from the whole Bible or a
// Testament, the first key pressed is the only set lit.
let spanDone = null;
function closeSpan(back = false) {
  const el = $('#span-tray');
  if (!el) return;
  el.remove();
  spanDone = null;
  document.removeEventListener('keydown', spanKey, true);
  document.removeEventListener('pointerdown', spanAway, true);
  window.removeEventListener('resize', placeGuide);
  window.removeEventListener('scroll', placeGuide);
  const key = $('#span-more');
  if (key) { key.setAttribute('aria-expanded', 'false'); if (back) key.focus({ preventScroll: true }); }      // (the page is not to jump to the key on a small phone)
}
function spanKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeSpan(true); } }
function spanAway(e) {
  const el = $('#span-tray');
  if (el && e.target instanceof Node && !el.contains(e.target) && !(e.target instanceof Element && e.target.closest('#span-more'))) closeSpan();
}
function openSpan(onChange, onLive) {
  if ($('#span-tray')) { closeSpan(true); return; }
  closeGuide(); closeAsk();
  const now = setsOf(S.cfg.s);
  const el = document.createElement('div');
  el.className = 'guide console span-tray';
  el.id = 'span-tray';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('setsTitle'));
  el.innerHTML = `<div class="ch-head"><p class="ch-title"><span>${t('setsTitle')}</span><small class="set-any">${esc(t('setsAny'))}</small></p><button class="ch-close" id="span-close" type="button" aria-label="${esc(t('close'))}">${icon('cross', 18)}</button></div>
    <div class="set-keys" role="group" aria-label="${esc(t('setsTitle'))}">${SET_BOOKS.map((n, k) => `<button class="set-key" type="button" role="checkbox" data-set="${k}" aria-checked="${now.includes(k)}" style="--c:var(--set-${k})"><i aria-hidden="true"></i><b>${esc(t('set_' + k))}</b><small>${esc(bookName(SET_SPAN[k][0]))} – ${esc(bookName(SET_SPAN[k][1]))}</small></button>`).join('')}</div>`;
  document.body.append(el);
  spanDone = { onChange, onLive };
  $('#span-close', el).addEventListener('click', () => closeSpan(true));
  for (const b of $$('.set-key', el)) b.addEventListener('click', () => {
    const done = spanDone;
    const k = Number(b.dataset.set), lit = setsOf(S.cfg.s);
    const next = lit.includes(k) ? lit.filter((x) => x !== k) : [...lit, k].sort((x, y) => x - y);
    if (!next.length) { buzz('tap'); return; }      // the last one lit stays lit
    S.cfg.s = `c${next.join('')}`;
    store.set('clack-bible-cfg', S.cfg);
    paintSpan();
    sound.play('select');
    buzz('tap');
    if (done && done.onLive) done.onLive('s', S.cfg.s);
    if (done && done.onChange) done.onChange();
  });
  placeGuide();
  document.addEventListener('keydown', spanKey, true);
  document.addEventListener('pointerdown', spanAway, true);
  window.addEventListener('resize', placeGuide);
  window.addEventListener('scroll', placeGuide, { passive: true });
  const key = $('#span-more');
  if (key) key.setAttribute('aria-expanded', 'true');
  ($('.set-key[aria-checked="true"]', el) || $('#span-close', el)).focus({ preventScroll: true });
}
// What a game is set by, as it stands on the desk under the hall (hall.css, .rig): each a word, what it stands at,
// and a slider or a row of keys. Not editable: a guest's view of what the host has set.
function optionsHTML(cfg, editable = true, fight = null) {
  const pct = (v, min, max) => `${((v - min) / (max - min)) * 100}%`;
  // (off: this setting has no say in the mode chosen, so nobody can move it: health in a battle royale)
  const slider = (key, label, min, max, step, value, text, off = false) => `
    <div class="cell cell-range${off ? ' idle' : ''}"><label for="opt-${key}">${label}</label><b class="val" id="val-${key}">${off ? '–' : text}</b>
      <input class="range" type="range" id="opt-${key}" data-key="${key}" min="${min}" max="${max}" step="${step}" value="${value}" aria-valuetext="${esc(text)}" style="--fill-to:${pct(value, min, max)}" ${editable && !off ? '' : 'disabled'}>
    </div>`;
  const row = (key, label, choices, more = '') => `
    <div class="cell cell-pick"><span id="lab-${key}">${label}</span>
      <div class="choice" role="radiogroup" aria-labelledby="lab-${key}">${choices.map(([val, text]) => `<button type="button" role="radio" data-key="${key}" data-val="${val}" aria-checked="${String(cfg[key]) === String(val)}" ${editable ? '' : 'disabled'}>${text}</button>`).join('')}</div>${more}
    </div>`;
  const tv = cfg.t || T_OFF;
  // which Testament: under its keys, the sixty-six books in the colours of their sets, lit where the verses come from
  // (the fourth key opens the tray of the eight sets, openSpan; a set that is chosen is named beside the word, and
  // the key is lit. The keys keep their size whatever is chosen, so the desk never changes shape.)
  const sets = setsOf(cfg.s);
  const scopeRow = `
    <div class="cell cell-pick cell-span"><span id="lab-s">${t('scope')}<em class="span-name" id="span-name">${esc(spanWord(cfg.s))}</em></span>
      <div class="choice" role="radiogroup" aria-labelledby="lab-s">${[['all', t('s_all')], ['ot', t('s_ot')], ['nt', t('s_nt')]].map(([val, text]) => `<button type="button" role="radio" data-key="s" data-val="${val}" aria-checked="${cfg.s === val}" ${editable ? '' : 'disabled'}>${text}</button>`).join('')}<button class="span-more" id="span-more" type="button" aria-haspopup="dialog" aria-expanded="${$('#span-tray') ? 'true' : 'false'}" aria-pressed="${sets.length > 0}" ${editable ? '' : 'disabled'}><span>${t('s_more')}</span><i class="span-caret" aria-hidden="true"></i></button></div>
      <i class="span-rod" data-s="${cfg.s}" aria-hidden="true">${SET_BOOKS.map((n, k) => `<s${rodOff(cfg.s, k) ? ' class="off"' : ''} style="flex:${n};background:var(--set-${k})"></s>`).join('')}</i>
    </div>`;
  // a brawl: how well known the verses are, which Testament, everyone's health (how long a game is), the seconds
  // in a round, and how many fighters the computer plays
  // First of all, how the room is played: the brawl, a team duel, a battle royale (the host's choice, 2026-12-17).
  if (fight) {
    return row('gm', t('gm'), GAME_MODES.map((m) => [m, t('gm_' + m)]))
      + row('d', t('level'), LEVELS.map((d) => [d, t('d_' + d)]))
      + scopeRow
      // (the three sliders in the order of the three choices over them, one under each on a wide desk, hall.css:
      // seconds under the mode, computer rivals under the level, health under the verse range. The user's wish,
      // 2026-12-26. A full room has no place for a computer rival: its slider stays, at rest, so the desk keeps
      // its three columns.)
      + slider('sec', t('secOpt'), SEC_MIN, SEC_MAX, SEC_STEP, cfg.sec, t('secs', { n: cfg.sec }))
      + (fight.max > 0 ? slider('bots', t('bots'), 0, fight.max, 1, Math.min(fight.n, fight.max), String(Math.min(fight.n, fight.max))) : slider('bots', t('bots'), 0, 1, 1, 0, '0', true))
      + slider('hp', t(cfg.gm === 'teams' ? 'hpTeam' : 'hpOpt'), HP_MIN, hpMax(cfg.gm), HP_STEP, cfg.hp, String(cfg.hp), cfg.gm === 'royale');
  }
  // solo (since 2026-12-25 a fight with the computer): how strong the computer is, how well known the verses are,
  // which books, my health and its, and the seconds in a round
  return row('lv', t('cpuLv'), CPU_LEVELS.map((d) => [d, t('lv_' + d)]))
    + row('d', t('level'), LEVELS.map((d) => [d, t('d_' + d)]))
    + scopeRow
    // (the two sliders are one column, health over seconds: left to wrap, the second stood alone on a row of its
    // own and ran the width of the desk. 2026-12-25, the user's report)
    + `<div class="cell-duo">${slider('hp', t('hpOpt'), HP_MIN, HP_MAX, HP_STEP, Math.min(cfg.hp, HP_MAX), String(Math.min(cfg.hp, HP_MAX)))}${slider('sec', t('secOpt'), SEC_MIN, SEC_MAX, SEC_STEP, cfg.sec, t('secs', { n: cfg.sec }))}</div>`;
}
// onChange runs when a choice is settled: a button pressed, or a slider let go.
// onLive(key, value) runs at every step on the way (a slider as it moves), for the hall to show it at once.
function wireOptions(onChange, onLive) {
  $$('.choice button[data-key]').forEach((b) => b.addEventListener('click', () => {
    const key = b.dataset.key;
    S.cfg[key] = b.dataset.val;
    store.set('clack-bible-cfg', S.cfg);
    $$(`.choice button[data-key="${key}"]`).forEach((o) => o.setAttribute('aria-checked', String(o === b)));
    if (key === 's') paintSpan();
    sound.play('select');
    buzz('tap');
    if (onLive) onLive(key, b.dataset.val);
    if (onChange) onChange();
  }));
  const moreKey = $('#span-more');
  if (moreKey) moreKey.addEventListener('click', () => openSpan(onChange, onLive));
  $$('.range').forEach((el) => {
    const key = el.dataset.key;
    const read = () => {
      const v = Number(el.value);
      const text = key === 't' ? timeText(v) : key === 'sec' ? t('secs', { n: v }) : String(v);
      const changed = $(`#val-${key}`).textContent !== text;
      S.cfg[key] = key === 't' ? (v > T_MAX ? 0 : v) : v;
      $(`#val-${key}`).textContent = text;
      el.setAttribute('aria-valuetext', text);
      el.style.setProperty('--fill-to', `${((v - Number(el.min)) / (Number(el.max) - Number(el.min))) * 100}%`);
      return changed;
    };
    el.addEventListener('input', () => { if (read()) { sound.note(((Number(el.value) - Number(el.min)) / (Number(el.max) - Number(el.min))) * 10, 0.6); buzz('tap'); if (onLive) onLive(key, Number(el.value)); } });
    el.addEventListener('change', () => { read(); store.set('clack-bible-cfg', S.cfg); if (onChange) onChange(); });
  });
}
const backHTML = (label) => `<button class="back" id="back" type="button">${icon('back', 18)}${label}</button>`;

// Solo's settings: the hall with an example verse on its big screen, and the desk under it.
// The example is a verse of the level and the Testament chosen, a new one whenever either changes.
let sampleRun = 0;
async function showSample() {
  const mine = ++sampleRun;
  const [id] = chooseVerses({ ...S.cfg, n: 1 });
  const ok = await loadVerses([id]);
  if (mine !== sampleRun || S.view !== 'setup' || !ok || !texts.has(id)) return;
  hallway.sample(texts.get(id)[lang] || texts.get(id).en, t('sampleTag'));
}
// (the big screen's foot: how long a round is; the lamps that counted a game's verses went with the bag)
const paintCard = () => hallway.card({ n: 0, max: 0, time: t('secs', { n: S.cfg.sec }) });
function renderSetup() {
  // solo is for the signed-in (2026-12-25): anyone else is at the menu, with the sheet that says so
  if (needSignIn()) { if (S.view !== 'menu') renderMenu(); account.show('solo'); return; }
  const fromMenu = S.view === 'menu';
  // where the ring stands on the menu: it stays there when the desk comes up under the hall (hall.js: pin)
  // (measured where the hall stands, not where its stepping in has got to: that is ended first)
  if (fromMenu) for (const an of stageIn.getAnimations()) { try { an.finish(); } catch { /* one that never ends */ } }
  const keep = fromMenu ? hallway.rects() : null;
  const snap = fromMenu ? zoomSnap(stageIn) : null;
  if (fromMenu) followScene(true);
  const fresh = setView('setup');
  if (S.cfg.gm === 'teams' || S.cfg.gm === 'royale') S.cfg = { ...S.cfg, hp: Math.min(S.cfg.hp, HP_MAX) };
  hallway.attract({ signs: menuSigns(), prep: true });
  app.innerHTML = `
    <div class="rig console" data-rig="solo">
      <button class="rig-back" id="back" type="button">${icon('back', 18)}<span>${t('back')}</span></button>
      <div class="rig-cells">${optionsHTML(S.cfg)}</div>
      <div class="rig-go">
        <button class="btn rig-start" id="start" type="button">${icon('play', 24)}${t('start')}</button>
        <p class="status" id="setup-note" role="status"></p>
      </div>
    </div>`;
  $('#back').addEventListener('click', () => { sound.play('back'); renderMenu(); });
  wireOptions(null, (key) => { if (key === 'd' || key === 's') showSample(); else if (key === 'sec') paintCard(); });
  $('#start').addEventListener('click', soloGo);
  paintCard();
  showSample();
  // the hall is the menu's own: held exactly where it stood, or (where the desk leaves it no room there, a phone)
  // carried to where it stands now
  const held = hallway.pin(keep);
  if (snap && !held) zoomPlay(snap, stageIn, { rise: [$('.rig', app)] });
  else if (fresh) stepIn(app);
}

// ---------- solo ----------
// Since 2026-12-25 solo is one fight with the computer (the user's design): no bag and no score, all six skills
// for both, and the computer as strong as the desk says. The server runs it (site/brawl.js, bw:start { solo }).
// What is left of the old solo below (the bag, the scale, the score) plays a friend's challenge link, renderDare.
let solo = null;
async function soloGo() {
  const btn = $('#start');
  const note = $('#setup-note');
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  sound.play('start');
  const r = await duelStart('solo', { solo: { lv: S.cfg.lv, d: S.cfg.d, s: S.cfg.s, hp: Math.min(S.cfg.hp, HP_MAX), sec: S.cfg.sec } });
  if (!r || S.view !== 'setup') return;
  btn.disabled = false;
  if (r === 'sign_in') { account.show('solo'); return; }
  note.className = 'status error shake';
  note.innerHTML = `${icon('cross', 18)}<span>${t('e_duel')}</span>`;
  sound.play('wrong');
}
function soloLock(guess) {
  const truth = S.play.q;
  // A book alone, or a book and a chapter, counts as the verse in the middle of it. That is never a bullseye: should
  // the middle be the very verse, it is still one verse off.
  const part = !!S.play.locked && S.play.locked.v === null;
  const d = guess === null ? 0 : Math.max(Math.abs(guess - truth), part ? 1 : 0);
  // Ironfist: the book alone was asked of me. The right book is full marks, a wrong book is nothing (the user,
  // 2026-12-19; a wrong book used to score by how far off it was). How far off stays what it was.
  const fisted = !!S.play.fist && guess !== null && bible.refAt(guess).b === bible.refAt(truth).b;
  const mine = guess === null ? null : { g: guess, d, s: fisted ? TOP : S.play.fist ? 0 : scoreFor(d) };
  // what this answer gives back to the mana bar: the bar fills once the answer is up
  if (solo) {
    const gain = soloGain(truth, S.play.locked, !!S.play.fist);
    solo.was = solo.mp;
    solo.mp = Math.min(SOLO_MP.cap, solo.mp + gain);
  }
  reveal({ truth, mine, others: [] });
  loadNote(solo.ids[solo.r + 1]);   // the note about the next verse, while this answer is being read
}
function soloNext() {
  solo.r += 1;
  if (solo.r >= solo.ids.length) { finishGame(); return; }
  beginRound({ r: solo.r, n: solo.ids.length, q: solo.ids[solo.r], ends: deadline(S.cfg.t) });
}
function finishGame() {
  if (S.mode === 'solo') {
    const best = store.get('clack-bible-best', null);
    const n = S.rounds.length || 1;
    // a game with no points is never a record, not even the first one played
    S.newBest = S.total > 0 && (!best || S.total / n > best.total / best.n);
    if (S.newBest) store.set('clack-bible-best', { total: S.total, n });
    // the player's record, kept for the day players have accounts and a page of their own (nothing shows it yet):
    // of every verse answered, how many had the right book, the right chapter, the very verse. A verse left
    // unanswered counts as answered and wrong.
    const rec = store.get('clack-bible-record', null) || { n: 0, book: 0, chap: 0, exact: 0 };
    // the same game for my profile, when I am signed in (account.js: report): per verse how far off, how long, book right or not
    const sheet = [];
    for (const r of S.rounds) {
      rec.n += 1;
      const row = { d: Number.isInteger(r.guess) && Number.isInteger(r.d) ? r.d : null, ms: Math.round(r.ms || 0), bk: false };
      if (r.late) row.late = true;      // the clock ran out: answered, but no time for the average
      if (r.zero) row.z = true;      // an Ironfist on the wrong book: nothing (the profile's accuracy counts it as 0 too)
      // an Ironfist on the right book is full marks in the game, so the profile counts it as the very verse: 100%, a
      // correct verse and a correct book (2026-12-23, the user: the same as multiplayer and the road, brawl.js accOf)
      if (r.fist && row.d !== null) row.d = 0;
      sheet.push(row);
      if (!Number.isInteger(r.guess)) continue;
      const a = bible.refAt(r.truth), b = bible.refAt(r.guess);
      if (a.b !== b.b) continue;
      row.bk = true;
      rec.book += 1;
      if (a.c !== b.c) continue;
      rec.chap += 1;
      if (r.d === 0) rec.exact += 1;
    }
    store.set('clack-bible-record', rec);
    if (account && sheet.length) account.report({ t: solo && solo.t0 ? Date.now() - solo.t0 : 0, rounds: sheet });
    if (solo && solo.duel) { ownCfg(); dareReport(solo); }
  }
  renderFinal();
}

// ---------- solo: a challenge by link (2026-12-17) ----------
// After a game the last screen has a key that makes a link (/#c-CODE). A friend who opens it plays the same verses
// with the same settings, and at the end the two results stand side by side; everyone who took it is on a short
// board. Nobody needs to be here at the same time. The server keeps the verses' numbers, the settings, and for each
// player a name, an animal and the points per verse, for thirty days (site/challenge.js; the privacy page says so).
// Names are put in as text.
const hashDare = () => (location.hash.match(/^#c-([a-z2-9]{7})$/) || [])[1];
const dareSum = (sc) => sc.reduce((a, b) => a + b, 0);
const dareName = () => me.name || t('an_' + FIGHTERS[soloFighter].key);
const dareLink = (code) => `${location.origin}/#c-${code}`;
async function dareCall(path, body) {
  try {
    const res = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
    const data = await res.json().catch(() => null);
    return res.ok && data && Array.isArray(data.ids) ? data : { error: res.status === 404 ? 'gone' : 'fail' };
  } catch { return { error: 'fail' }; }
}
// what the server sent, looked over before it is used: verses that are in this Bible, scores as long as the verses
function tidyDare(d) {
  if (!d || typeof d.c !== 'string' || !Array.isArray(d.ids) || !d.ids.length || d.ids.length > 20) return null;
  if (!d.ids.every((i) => Number.isInteger(i) && i >= 0 && i < bible.total)) return null;
  const who = (p) => (p && typeof p.n === 'string' && Array.isArray(p.sc) && p.sc.length === d.ids.length && p.sc.every((x) => Number.isInteger(x))
    ? { n: p.n.slice(0, 14), an: Number.isInteger(p.an) && p.an >= 0 && p.an < FIGHTERS.length ? p.an : 0, sc: p.sc } : null);
  const by = who(d.by);
  if (!by) return null;
  return { c: d.c, ids: d.ids, cfg: tidyCfg({ ...S.cfg, ...(d.cfg || {}), n: d.ids.length }), by, rs: (Array.isArray(d.rs) ? d.rs : []).map(who).filter(Boolean) };
}
// the key on the last screen: make the link (once for a game), then hand it on
async function dareSend(btn) {
  if (!solo || btn.disabled) return;
  const say = (word) => { const el = $('span', btn); if (el) el.textContent = t(word); };
  if (!solo.dare) {
    btn.disabled = true;
    say('dareMaking');
    const d = solo.duel
      ? { c: solo.duel.c }      // a challenge I took is passed on as it is
      : await dareCall('/bible/challenge', { ids: solo.ids, cfg: { d: solo.cfg.d, s: solo.cfg.s, t: solo.cfg.t }, by: { n: dareName(), an: soloFighter, sc: S.rounds.map((r) => r.s) } });
    btn.disabled = false;
    if (S.view !== 'final') return;
    if (!d || d.error || !d.c) { say(solo.duel ? 'darePass' : 'dare'); sound.play('wrong'); toast(t('dareFail'), 2600); return; }
    solo.dare = d.c;
  }
  const url = dareLink(solo.dare);
  const text = t('dareText', { score: fmt(S.total), n: solo.ids.length });
  say('dareAgain');
  const line = $('#dare-link');
  if (line) { line.textContent = url.replace(/^https?:\/\//, ''); line.hidden = false; }
  // a phone's own share sheet where there is one; anywhere else the link goes on the clipboard (and is on screen
  // to be copied by hand if the clipboard is not allowed)
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ text, url }); return; } catch { /* closed, or not allowed: the clipboard next */ } }
  try { await navigator.clipboard.writeText(`${text} ${url}`); sound.play('select'); toast(t('dareCopied'), 2600); } catch { /* the link is on screen */ }
}
// my result on a challenge I took goes to its board, once
async function dareReport(game) {
  const duel = game.duel;
  if (!duel || duel.sent) return;
  duel.sent = true;
  duel.mine = { n: dareName(), an: soloFighter, sc: S.rounds.map((r) => r.s) };
  const d = tidyDare(await dareCall('/bible/challenge/result', { c: duel.c, me: duel.mine }));
  if (!d || solo !== game) return;
  duel.rs = d.rs;
  duel.posted = true;
  const el = $('#dare-board');
  if (el && S.view === 'final') el.innerHTML = dareBoardHTML(duel);
}
// everyone on a challenge: who made it, who took it, best first; mine is marked
function dareBoardHTML(duel) {
  const rows = [{ ...duel.by, by: true }, ...duel.rs.map((p) => ({ ...p }))];
  // until the server has my result (or if it never takes it), I am on the board from what I have here
  if (duel.mine && !duel.posted) rows.push({ ...duel.mine, me: true });
  else if (duel.mine) { const k = rows.findIndex((p) => !p.by && p.n === duel.mine.n && p.an === duel.mine.an && dareSum(p.sc) === dareSum(duel.mine.sc)); if (k >= 0) rows[k].me = true; }
  rows.sort((a, b) => dareSum(b.sc) - dareSum(a.sc));
  return `<h3>${t('dareBoard')}</h3><ol class="board dare-rows">${rows.map((p, k) => `
    <li class="${p.me ? 'me' : ''}"><span class="rank">${k + 1}</span><span class="dare-who">${fighterHTML(p.an, 'mini', false, p.me ? myWear() : null)}<b>${esc(p.n)}</b>${p.me ? `<i class="chip go">${t('dareYou')}</i>` : ''}</span><span class="pts num">${fmt(dareSum(p.sc))}</span></li>`).join('')}</ol>`;
}
// The door of a challenge: who sent it and what they scored on the big screen, the two of us in the ring, one key.
let dareAt = '';
async function renderDare(code) {
  dareAt = code;
  const d = tidyDare(await dareCall(`/bible/challenge?c=${encodeURIComponent(code)}`));
  if (dareAt !== code || S.room || S.view === 'play' || S.view === 'brawl') return;
  if (!d) { dareAt = ''; history.replaceState(null, '', location.pathname); S.notice = t('dareGone'); renderMenu(); return; }
  const fresh = setView('dare', 'lobby');
  S.mode = 'solo';
  const total = dareSum(d.by.sc);
  const signed = signedIn();
  let animal = t('an_' + FIGHTERS[fighter].key);
  const glass = `<div class="hall-room plain dare-glass"><div class="hr-r"><small>${esc(t('dareFrom', { name: d.by.n }))}</small><p class="hr-code num">${fmt(total)}</p><small>${esc(t('dareSet', { n: d.ids.length, d: t('d_' + d.cfg.d) }))}</small></div></div>`;
  const stand = (name) => hallway.lineup({ code: `c-${code}`, plain: true, glass, people: [{ id: me.id, name: name || animal, an: fighter, me: true, w: myWear() }, { id: 'dare-by', name: d.by.n, an: d.by.an }] });
  stand(me.name);
  app.innerHTML = `
    <div class="col lobby door">
      <section class="panel tight door-card">
        ${signed || me.name ? '' : `<label class="field"><span>${t('name')}</span><input id="nick" type="text" maxlength="14" autocomplete="nickname" autocapitalize="off" spellcheck="false" enterkeyhint="go" placeholder="${esc(animal)}" value=""></label>`}
        <button class="btn wide" id="enter" type="button">${t('dareGo')}</button>
      </section>
      <p class="status" id="error" role="alert"></p>
      <button class="back" id="back" type="button">${icon('back', 18)}${t('toMenu')}</button>
    </div>`;
  const nick = $('#nick');
  const btn = $('#enter');
  const go = async () => {
    if (btn.disabled) return;
    if (nick && nick.value.trim()) setName(nick.value);
    btn.disabled = true;
    const note = $('#error');
    note.className = 'status';
    note.innerHTML = `<span class="caret">${t('fetching')}</span>`;
    const ok = await loadVerses(d.ids);
    if (S.view !== 'dare' || dareAt !== code) return;
    if (!ok) { btn.disabled = false; note.className = 'status error shake'; note.innerHTML = `${icon('cross', 18)}<span>${t('e_verses')}</span>`; sound.play('wrong'); return; }
    dareAt = '';
    history.replaceState(null, '', location.pathname);
    S.cfg = d.cfg;      // this game is played as the challenge was (my own settings come back with the score)
    solo = { ids: d.ids, r: 0, t0: Date.now(), mp: SOLO_MP.start, cd: {}, cfg: d.cfg, duel: d };
    soloFighter = fighter;
    S.newBest = false; S.rounds = []; S.total = 0;
    freeDeck();
    sound.play('start');
    beginRound({ r: 0, n: solo.ids.length, q: solo.ids[0], ends: deadline(S.cfg.t) });
  };
  btn.addEventListener('click', go);
  if (nick) {
    nick.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
    nick.addEventListener('input', () => stand(nick.value.trim().slice(0, 14)));
  }
  $('#back').addEventListener('click', () => { dareAt = ''; history.replaceState(null, '', location.pathname); ownCfg(); renderMenu(); });
  if (fresh) stepIn(app, stageIn);
  btn.focus({ preventScroll: true });
}

// ---------- solo: mana and the three skills for myself (2026-12-17; the three of 2026-12-20) ----------
// Solo is where the brawl is practised: an answer gives mana back by how near it was, as in the brawl (same chapter
// 40 to 55, same book 30, same part of the Bible 20, anything else 10, none for no answer: site/brawl-config.js,
// tiers), and the brawl's three skills for oneself can be bought with it, at the brawl's prices (SOLO_SKILL, the
// same numbers as brawl-config.js: change both). Oracle tells which of the eight sets the answer is in (not in a game
// of one set: there it only says so, free); Trace (寻迹, code name compass), once a verse is chosen, tells which way the
// answer is from it and exactly how many verses away; Ironfist asks for the book alone and
// gives full marks for the right one, and then rests for a verse; once it is on, Trace cannot be used. All three can be
// used on one verse, one after another (the user, 2026-12-20), and Trace again and again while the mana lasts (2026-12-24). A game starts with 50, so the first verse can already
// try one. An Ironfist's right book gives back what a right book gives (30), not a bullseye's 55: it must not pay for
// itself.
// (Reroll, 2026-12-19, was taken out on 2026-12-20.)
const SOLO_MP = { cap: 200, start: 50, heavy: 40, heavyMax: 55, hit: 30, graze: 20, miss: 10 };
const SOLO_SKILL = { book: { cost: 25 }, compass: { cost: 50 }, fist: { cost: 75, cd: 1 } };
const SOLO_SKILLS = ['book', 'compass', 'fist'];
// a Trace reading: which way (1 later, -1 earlier, 0 this one) and exactly how many verses away, or past 5,000 just
// "5,000+" (as in the brawl: brawl-config.js skills.compass.cap)
const DIAL_CAP = 5000;
const dialOf = (d) => (Math.abs(d) > DIAL_CAP ? { way: Math.sign(d), n: DIAL_CAP, over: true } : { way: Math.sign(d), n: Math.abs(d), over: false });
// a whole verse chosen; which of the eight sets a book is in; is the game's range one set alone (no Oracle then)
const whole = (sel) => !!sel && sel.b !== null && sel.c !== null && sel.v !== null;
const setOfBook = (b) => SETS[bible.books[b].g] ?? 0;
const soloOneSet = () => !!solo && !!solo.cfg && setsOf(solo.cfg.s).length === 1;
// what the three keys of the picker are told: what is chosen, the set the Oracle told (and its name), Ironfist
const pickTo = (p) => ({ sel: p.sel, cat: p.cat ?? null, catName: Number.isInteger(p.cat) ? t('set_' + p.cat) : '', only: !!p.fist });
// how many more verses a skill rests for, this one counted (0: it can be used). solo.cd[k] is the last verse it rests on
function soloCooling(k) {
  const until = solo && solo.cd ? solo.cd[k] : undefined;
  return S.play && Number.isInteger(until) && S.play.r <= until ? until - S.play.r + 1 : 0;
}
function soloGain(truth, said, fist) {
  if (!said || said.b === null) return 0;
  const ref = bible.refAt(truth);
  if (said.b === ref.b) {
    if (fist || said.c !== ref.c) return SOLO_MP.hit;
    if (said.v === null) return SOLO_MP.heavy;
    const n = bible.books[ref.b].ch[ref.c - 1];
    const near = Math.min(1, Math.max(0, n > 1 ? 1 - Math.abs(said.v - ref.v) / (n - 1) : 1));
    return Math.round(SOLO_MP.heavy + (SOLO_MP.heavyMax - SOLO_MP.heavy) * near);
  }
  // (an Ironfist on the wrong book is nothing, 2026-12-19: it gives back what a miss gives, as in the brawl)
  return !fist && bible.books[said.b].g === bible.books[ref.b].g ? SOLO_MP.graze : SOLO_MP.miss;
}
// The bar and the two keys: over the three keys while a verse is asked, and over the answer too (where the bar fills
// with what the answer gave back and the keys rest), so the deck is the same from the one to the other.
function soloTopHTML(asking) {
  if (S.mode !== 'solo' || !solo) return '';
  const p = S.play;
  const mp = asking ? solo.mp : solo.was ?? solo.mp;
  const list = SOLO_SKILLS;
  const keys = list.map((k) => `<button class="skill" type="button" data-kind="${k}" data-blip="off" data-keyshort="${codeOf(k)}" aria-keyshortcuts="${keyLabel(k)}" title="${esc(t('skTip_' + k) + (finePointer() ? `\n${t('skKey', { k: keyLabel(k) })}` : ''))}" aria-label="${esc(`${t('sk_' + k)}, ${t('skCost', { n: SOLO_SKILL[k].cost })}. ${t('skTip_' + k)}`)}">${keycap(k)}${skillPix(k)}<span>${t('sk_' + k)}</span><i class="cost num">${SOLO_SKILL[k].cost}</i>${SOLO_SKILL[k].cd ? '<b class="cd num" aria-hidden="true"></b>' : ''}</button>`).join('');
  return `
        <div class="bw-top gym-top${list.length > 2 ? ' n3' : ''}" id="gym-top"${asking ? '' : ' data-rest="1"'}>
          <div class="bw-bars" id="solo-bars" style="--mp:${(mp / SOLO_MP.cap) * 100}%"><p class="bw-bar mp"><small>${t('mana')}</small><i><b></b></i><span class="num" id="solo-mp">${mp}</span></p></div>
          <div class="skills${list.length > 2 ? ' n3' : ''}" id="solo-skills">${keys}</div>
        </div>`;
}
// The keys: lit when they can be used now. One used on this verse stays pressed; Ironfist, the verse after it was
// used, is dark with the number of verses it still rests for; Trace is lit only once a whole verse is chosen and while
// Ironfist is off; Oracle is never lit in a game of one set.
function paintSoloTop() {
  const p = S.play;
  const top = $('#gym-top');
  if (!top || !solo || !p) return;
  const asking = p.phase === 'ask';
  for (const b of $$('.skill', top)) {
    const k = b.dataset.kind;
    const on = !!(p.used && p.used[k]);
    const cool = on ? 0 : soloCooling(k);
    const poor = solo.mp < SOLO_SKILL[k].cost;
    const can = asking && !on && cool === 0;
    const again = !!p.dial && whole(p.sel) && p.dial.b === p.sel.b && p.dial.c === p.sel.c && p.dial.v === p.sel.v;      // the verse just traced
    const wait = (k === 'compass' && (!whole(p.sel) || !!p.fist || again)) || (k === 'book' && soloOneSet());
    b.classList.toggle('fired-on', on);
    b.classList.toggle('cut', !asking);
    b.classList.toggle('cooling', asking && cool > 0);
    b.classList.toggle('counting', asking && cool > 0);
    const cdEl = $('.cd', b);
    if (cdEl) cdEl.textContent = asking && cool > 0 ? String(cool) : '';
    b.classList.toggle('poor', can && poor);
    b.classList.toggle('ready', can && !poor && !wait);
    b.setAttribute('aria-disabled', String(!can || poor || wait));
  }
}
function soloSkill(k) {
  const p = S.play;
  if (S.mode !== 'solo' || !solo || !p || p.phase !== 'ask' || !SOLO_SKILLS.includes(k)) return;
  const def = SOLO_SKILL[k];
  const keyEl = () => $(`#gym-top .skill[data-kind="${k}"]`);
  const nope = (word) => {
    const key = keyEl();
    sound.play('wrong');
    buzz('bad');
    if (key && !reduced) { key.classList.remove('nope'); void key.offsetWidth; key.classList.add('nope'); }
    if (word) toast(word, 1600);
  };
  if (p.used[k]) { nope(); return; }
  // Trace can be used again and again on one verse while the mana lasts (the user, 2026-12-24), each time from
  // another verse; only its last reading stands beside the punch
  if (k === 'compass' && p.dial && whole(p.sel) && p.dial.b === p.sel.b && p.dial.c === p.sel.c && p.dial.v === p.sel.v) { nope(t('skSame')); return; }
  if (soloCooling(k) > 0) { nope(t('skCd')); return; }
  if (k === 'book' && soloOneSet()) { nope(t('skOne')); return; }      // free: nothing is taken
  if (k === 'compass' && p.fist) { nope(t('skFist')); return; }
  if (solo.mp < def.cost) { nope(); return; }
  if (k === 'compass' && !whole(p.sel)) { nope(t('skPick')); return; }
  solo.mp -= def.cost;
  if (k !== 'compass') p.used[k] = true;
  if (def.cd) solo.cd[k] = p.r + def.cd;
  if (k === 'book') {
    // Oracle: the set is told. The book key says its name, and in its tray the other sets' books are grey; the
    // slider's thumb stays inside it. A book already chosen in another set is dropped.
    p.cat = setOfBook(bible.refAt(p.q).b);
    if (p.sel.b !== null && setOfBook(p.sel.b) !== p.cat) { p.sel.b = null; p.sel.c = null; p.sel.v = null; }
  } else if (k === 'compass') {
    // Trace: which way the answer is from the one chosen (later in the Bible, or earlier) and how many verses away
    p.dial = { b: p.sel.b, c: p.sel.c, v: p.sel.v, ...dialOf(p.q - bible.indexOf(p.sel.b, p.sel.c, p.sel.v)) };
  } else {
    // Ironfist: the book alone is asked for
    p.fist = true;
    p.sel.c = null; p.sel.v = null;
  }
  const key = keyEl();
  p.guess = guessOf(p.sel);
  // (on the keyboard: a chooser that was up comes up again at the same level, on the same button if it can still be
  // pressed; where it cannot come up, the focus goes to what is next)
  const upLv = usingKeys() && picker && picker.isOpen ? picker.level : null;
  const upK = upLv && document.activeElement && document.activeElement.classList.contains('ch-key') ? document.activeElement.dataset.k : null;
  if (picker) {
    picker.close(false);
    picker.set(pickTo(p));
    if (upLv) { if (picker.open(upLv, true)) picker.focusKey(upK); else { const to = $('.pick.next:not(:disabled)') || $('#go:not(:disabled)'); if (to) to.focus({ preventScroll: true }); } }
  }
  paintSlideSkill();
  if (slidePut) slidePut();
  paintKeys();
  paintDial();
  // the price comes off the bar, and what it cost goes up off the number
  const bars = $('#solo-bars');
  const num = $('#solo-mp');
  if (bars) bars.style.setProperty('--mp', `${(solo.mp / SOLO_MP.cap) * 100}%`);
  if (num) {
    num.textContent = String(solo.mp);
    if (!reduced) { const gone = document.createElement('i'); gone.className = 'mp-spent num'; gone.textContent = `-${def.cost}`; num.parentElement.append(gone); setTimeout(() => gone.remove(), 950); }
  }
  if (key) { key.classList.remove('fired'); void key.offsetWidth; key.classList.add('fired'); }
  paintSoloTop();
  sound.play(k === 'book' ? 'right' : k === 'compass' ? 'skillCompass' : 'land');
  buzz('ok');
}
// What Trace said, beside the punch (as in the brawl): the verse it measured from, and which way the answer is and
// how many verses away, with an arrow the way to go (Genesis to the left, Revelation to the right, as on the slider)
function dialHTML(dial) {
  if (!dial) return '';
  return `<p class="dial-read${dial.way === 0 ? ' here' : ''}" id="dial"><small>${esc(selText(dial))}</small><b>${dialLine(dial, t, skillPix('left', 14))}</b></p>`;
}
function paintDial() {
  const p = S.play;
  const go = $('#go');
  const old = $('#dial');
  if (old) old.remove();
  if (!p || !go || !p.dial) return;
  go.insertAdjacentHTML('beforebegin', dialHTML(p.dial));
  const el = $('#dial');
  if (el && !reduced) { el.classList.add('stamped'); setTimeout(() => el.classList.remove('stamped'), 700); }
}
// the slider under a skill: Oracle lights the told set's stretch of the strip (the thumb stays inside it);
// Ironfist leaves the strip as it is (the thumb then only names a book)
function paintSlideSkill() {
  const p = S.play;
  const strip = $('.slide-books');
  if (!p || !strip) return;
  const told = Number.isInteger(p.cat) ? p.cat : null;
  strip.classList.toggle('told', told !== null);
  [...strip.children].forEach((el, k) => el.classList.toggle('lit', told !== null && setOfBook(k) === told));
}

// ---------- a round: asking ----------
// A timed verse's clock starts a moment after the verse has stepped in, not on the instant.
const LEAD_MS = 600;
const deadline = (seconds) => (seconds ? Date.now() + LEAD_MS + seconds * 1000 : 0);
let ticker = 0;
let lastWarn = 0;
function beginRound({ r, n, q, ends }) {
  clearInterval(ticker);
  S.play = { r, n, q, ends, at: Date.now(), phase: 'ask', sel: { b: null, c: null, v: null }, guess: null, result: null, failed: false, locked: null, cat: null, dial: null, fist: false, used: {} };
  lastWarn = 0;
  const fresh = setView('play');
  scene.set('open');
  renderPlay();
  // solo's arena stays as it is from verse to verse: only the bag is new
  stepIn(S.mode === 'solo' && !fresh ? null : stageIn, $('.deck'));
  showVerse(q);
  loadNote(q);   // so the note about this verse is ready when the answer is shown
  if (r > 0) sound.play('turn');
  if (ends) ticker = setInterval(tick, 100);
}
// the verse's words: usually here already, otherwise fetched now
async function showVerse(q) {
  const p = S.play;
  if (texts.has(q)) return;
  const ok = await loadVerses([q]);
  if (S.play !== p || S.view !== 'play') return;
  if (p.phase === 'ask') p.at = Math.max(p.at, Date.now() - (p.ends ? LEAD_MS : 0));      // the time starts when the words are up, not before they came
  p.failed = !ok;
  paintStage();
}

// ---------- the time left ----------
// A number and a bar of cells that empties. In the last five seconds both turn red and the screen's edges flash.
function rimOff() { rim.classList.remove('on'); }
function tick() {
  const p = S.play;
  if (!p || !p.ends) return;
  const leftMs = p.ends - Date.now();
  paintClock(leftMs);
  if (leftMs <= 0 && p.phase === 'ask') lockIn(true);
}
function paintClock(leftMs) {
  const el = $('#clock');
  const p = S.play;
  if (!el || el.hidden || !p) return;
  const total = S.cfg.t || 1;
  const secs = Math.min(total, Math.max(0, Math.ceil(leftMs / 1000)));
  const low = secs <= 5;
  const asking = p.phase === 'ask';
  $('#clock-num').textContent = String(secs);
  el.classList.toggle('low', low);
  const bar = $('#clock-bar');
  bar.classList.toggle('low', low);
  bar.style.setProperty('--at', `${Math.min(1, Math.max(0, leftMs / (total * 1000))) * 100}%`);
  el.setAttribute('aria-valuenow', String(secs));
  rim.classList.toggle('on', low && asking && secs > 0);
  if (low && asking && secs > 0 && secs !== lastWarn) { lastWarn = secs; sound.play('warn'); }
}

// ---------- the strip over the stage: which verse, the clock, the score ----------
const tierOf = (s) => (s >= 1500 ? 'hi' : s >= 300 ? 'mid' : 'lo');
function paintHud() {
  const p = S.play;
  if (!p) return;
  const mp = S.mode !== 'solo';
  const st = S.st;
  const teams = mp && st && st.mode === 'teams';
  const done = new Map(S.rounds.map((r) => [r.r, r]));
  const pips = Array.from({ length: p.n }, (_, k) => {
    const r = done.get(k);
    return `<li class="${r ? `done ${tierOf(r.s)}` : k === p.r ? 'now' : ''}"></li>`;
  }).join('');
  const timed = !!p.ends && p.phase !== 'show';
  const rank = mp && st && !teams ? myRank() : null;
  const tally = teams
    ? [0, 1].map((k) => `<p class="tm${myTeam() === k ? ' mine' : ''}" style="--c:var(--p-${k})"><small>${t('team' + k)}</small><b class="num">${fmt(st.tt ? st.tt[k] : 0)}</b></p>`).join('')
    : `${rank ? `<p class="rk"><small>${t('rank')}</small><b class="num">${rank.place}<i>/${rank.of}</i></b></p>` : ''}<p class="sc"><small>${t('score')}</small><b class="num" id="total">${fmt(S.total)}</b></p>`;
  hud.innerHTML = `
    <ol class="pips${p.n > 10 ? ' many' : ''}" aria-label="${esc(t('step', { r: p.r + 1, n: p.n }))}">${pips}</ol>
    <div class="clock" id="clock" role="timer" ${timed ? '' : 'hidden'}><b class="num" id="clock-num"></b><div class="meter flow" id="clock-bar"><i></i></div></div>
    <div class="tally">${tally}</div>`;
  if (timed) paintClock(p.ends - Date.now());
}

function guessOf(sel) {
  if (sel.b === null) return null;
  const bk = bible.books[sel.b];
  if (sel.c === null) return bible.starts[sel.b] + Math.floor(bk.n / 2);
  const cs = bible.chapStart(sel.b, sel.c);
  if (sel.v === null) return cs + Math.floor(bk.ch[sel.c - 1] / 2);
  return cs + sel.v - 1;
}

function renderPlay() {
  if (!S.play) return;
  paintHud();
  paintStage();
  paintDeck();
}

// ---------- the stage while a round is on ----------
// Solo: the hall. The verse is on the big screen; once it is answered the screen says where it is from, and the
// punch is thrown (gym.js).
function paintGym() {
  const p = S.play;
  const text = texts.has(p.q) ? texts.get(p.q)[lang] : null;
  if (p.phase === 'show') {
    const { truth, mine } = p.result;
    gym.show({ key: p.r, ref: refText(truth), text: text || '', score: mine ? mine.s : 0, verdict: t('v_' + verdictOf(truth, mine)), punched: !!mine, total: S.total, max: p.n * TOP });
    wireShow();
    return;
  }
  gym.ask({
    key: p.r, text, failed: p.failed, total: S.total, max: p.n * TOP,
    words: { fetching: t('fetching'), oops: t('e_verses'), retry: t('retry') },
    onRetry: () => { p.failed = false; paintStage(); showVerse(p.q); },
  });
}
function paintStage() {
  const p = S.play;
  if (!p) return;
  if (S.mode === 'solo') { paintGym(); return; }
  const showing = p.phase === 'show';
  stageIn.dataset.phase = showing ? 'show' : 'ask';
  if (showing) { stageIn.innerHTML = showHTML(); wireShow(); return; }
  const who = `<span class="who"><span class="chip ink">${t('step', { r: p.r + 1, n: p.n })}</span><span class="chip game">${t('d_' + S.cfg.d)}</span></span>`;
  const text = texts.has(p.q) ? texts.get(p.q)[lang] : null;
  if (p.failed) {
    stageIn.innerHTML = `<article class="dialog verse scroll oops">${RODS}${who}<p class="verse-text">${icon('cross', 24)}${t('e_verses')}</p><button class="btn small" id="retry" type="button">${t('retry')}</button></article>`;
    $('#retry').addEventListener('click', () => { p.failed = false; paintStage(); showVerse(p.q); });
    return;
  }
  const rolled = p.rolled === p.q;       // a verse's scroll unrolls once, when it first comes
  p.rolled = p.q;
  if (text === null) {
    stageIn.innerHTML = `<article class="dialog verse scroll">${RODS}${who}<p class="verse-text muted"><span class="caret">${t('fetching')}</span></p></article>`;
    if (!rolled) { unroll($('.dialog.verse', stageIn)); sound.play('move'); }
    return;
  }
  const short = [...text].length <= (lang === 'zh' ? 26 : 72);
  stageIn.innerHTML = `<article class="dialog verse scroll${short ? ' short' : ''}">${RODS}${who}<div class="verse-text" id="verse-text" tabindex="0" lang="${lang === 'zh' ? 'zh-Hans' : 'en'}"><p>${esc(text)}</p></div><i class="more" hidden></i></article>`;
  const inked = p.inked === p.q;         // and its words are written once
  p.inked = p.q;
  if (!rolled) { unroll($('.dialog.verse', stageIn)); sound.play('move'); }
  if (!inked) writeOut($('.dialog.verse', stageIn), $('#verse-text p'), text, rolled ? 0 : 360);
  // a verse too long for its window scrolls inside it; the arrow says there is more
  const box = $('#verse-text');
  const more = $('.more', stageIn);
  const check = () => { more.hidden = box.scrollHeight - box.clientHeight - box.scrollTop < 6; };
  box.addEventListener('scroll', check, { passive: true });
  new ResizeObserver(check).observe(box);
  check();
}

// ---------- solo: a slider through the whole Bible (2026-12-16, the user's wish: easier practice) ----------
// Under the three keys lies the whole Bible as one line, every book a stretch as long as it has verses, in its
// family's colour (the four names under it are where Genesis, Psalms, Matthew and Revelation begin). A thumb is
// dragged along it: wherever it stands is a verse, and the three keys say which at once. The keys and the slider
// are one choice: a book, chapter or verse pressed in a chooser moves the thumb too (to the first verse of what was
// chosen). A drag is coarse (a pixel is some thirty verses), so two small keys at the ends step one verse at a
// time, as the arrow keys do while the slider has the focus; hold one down to keep stepping.
const SLIDE_WAYS = [0, 18, 39, 65];
let slidePut = null;      // moves the thumb to where p.sel is (set while solo's keys are up)
function slideHTML() {
  const strip = bible.books.map((bk) => `<i style="flex:${bk.n} 1 0;--c:var(--set-${SETS[bk.g] ?? 0})"></i>`).join('');
  const ways = SLIDE_WAYS.map((b, k) => `<span style="--at:${((bible.starts[b] / bible.total) * 100).toFixed(2)}%"${k === SLIDE_WAYS.length - 1 ? ' class="end"' : ''}>${esc(lang === 'zh' ? bible.books[b].zh : bible.books[b].en)}</span>`).join('');
  return `
        <div class="slide" id="slide">
          <button class="slide-step" type="button" data-step="-1" data-blip="off" aria-label="${esc(t('stepBack'))}">${icon('back', 18)}</button>
          <div class="slide-way">
            <div class="slide-books" aria-hidden="true">${strip}</div>
            <input class="slide-in unset" id="slide-in" type="range" min="0" max="${bible.total - 1}" step="1" value="0" aria-label="${esc(t('slide'))}">
            <div class="slide-names" aria-hidden="true">${ways}</div>
          </div>
          <button class="slide-step on" type="button" data-step="1" data-blip="off" aria-label="${esc(t('stepOn'))}">${icon('back', 18)}</button>
        </div>`;
}
function wireSlide() {
  const p = S.play;
  const input = $('#slide-in');
  slidePut = null;
  if (!p || !input) return;
  const last = bible.total - 1;
  const put = () => {
    const has = p.sel.b !== null;
    input.classList.toggle('unset', !has);
    if (has) input.value = String(bible.indexOf(p.sel.b, p.sel.c ?? 1, p.sel.v ?? 1));
    input.style.setProperty('--at', `${(Number(input.value) / last) * 100}%`);
    input.setAttribute('aria-valuetext', has ? selText(p.sel) : t('noGuess'));
  };
  let lastBook = p.sel.b;
  const take = (i) => {
    if (S.play !== p || p.phase !== 'ask') return;
    // Oracle told the set: the thumb stays inside it (its books run side by side). Ironfist: the thumb names a book
    // and no more.
    const inSet = Number.isInteger(p.cat) ? bible.books.map((bk, b) => b).filter((b) => setOfBook(b) === p.cat) : [];
    const lo = inSet.length ? bible.starts[inSet[0]] : 0;
    const hi = inSet.length ? (inSet[inSet.length - 1] + 1 < bible.books.length ? bible.starts[inSet[inSet.length - 1] + 1] - 1 : last) : last;
    const r = bible.refAt(Math.min(hi, Math.max(lo, Math.round(i))));
    p.sel.b = r.b; p.sel.c = p.fist ? null : r.c; p.sel.v = p.fist ? null : r.v;
    if (picker) { picker.close(false); picker.set(pickTo(p)); }
    p.guess = guessOf(p.sel);
    paintKeys();
    paintSoloTop();      // (Trace lights once a whole verse is chosen)
    put();
    if (r.b !== lastBook) { lastBook = r.b; sound.play('tick', 0.5); }      // a click as the thumb crosses into another book
  };
  input.addEventListener('input', () => take(Number(input.value)));
  // the two keys: one verse at a press, and on and on while held (slowly, then fast)
  for (const b of $$('.slide-step')) {
    const step = Number(b.dataset.step);
    let timer = 0;
    // (Ironfist: a press goes to the next book, since a verse on would name the same one)
    const hop = () => { const b = Math.min(bible.books.length - 1, Math.max(0, p.sel.b + step)); return bible.starts[b]; };
    const once = () => take(p.sel.b === null ? (step > 0 ? 0 : last) : p.fist ? hop() : Number(input.value) + step);
    const stop = () => { clearTimeout(timer); timer = 0; };
    b.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      once();
      let wait = 360;
      const again = () => { once(); wait = Math.max(40, wait * 0.8); timer = setTimeout(again, wait); };
      timer = setTimeout(again, wait);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(ev, stop);
    b.addEventListener('click', (e) => { if (e.detail === 0) once(); });      // the keyboard's press (a pointer's was taken above)
  }
  slidePut = put;
  put();
}

// ---------- the deck: three keys to choose with, and the punch ----------
function dropPicker() { if (picker) { picker.close(false); picker = null; } slidePut = null; }
function paintDeck() {
  const p = S.play;
  dropPicker();
  if (!p) return;
  if (p.phase === 'ask') {
    app.innerHTML = `
      <section class="deck console${S.mode === 'solo' ? ' gym-deck' : ''}" data-phase="ask">${soloTopHTML(true)}
        <div class="picks" id="picks"></div>${S.mode === 'solo' ? slideHTML() : ''}
        <div class="deck-row">${dialHTML(p.dial)}<button class="btn punch key-go wide" id="go" type="button">${t('punch')}</button></div>
      </section>`;
    picker = createPicker({ root: $('#picks'), bible, lang: () => lang, t, onChange: onPick });
    picker.set(pickTo(p));
    wireSlide();
    paintSlideSkill();
    for (const b of $$('#gym-top .skill')) b.addEventListener('click', () => soloSkill(b.dataset.kind));
    paintSoloTop();
    $('#go').addEventListener('click', () => lockIn(false));
    paintKeys();
    // someone on the keyboard: the deck was painted anew, so the focus goes to what is next to choose (never taken
    // from a field or a sheet, and a mouse or a finger is left alone)
    if (usingKeys() && (!document.activeElement || document.activeElement === document.body) && !document.querySelector('dialog[open], .qr-big')) {
      const to = $('.pick.next:not(:disabled)') || $('#go:not(:disabled)') || $('.pick:not(:disabled)');
      if (to) to.focus({ preventScroll: true });
    }
    holdDeck();
    return;
  }
  if (p.phase === 'wait') {
    app.innerHTML = `
      <section class="deck console" data-phase="wait">
        <div class="locked">
          <p class="locked-ref"><span class="chip go">${icon('check', 18)}${t('locked')}</span><b>${p.guess === null ? t('noGuess') : esc(selText(p.locked))}</b></p>
          <ul class="ins" id="ins"></ul>
        </div>
        <div id="rod"></div>
        <div class="deck-row"><button class="btn wide" id="waiting" type="button" disabled></button></div>
      </section>`;
    rod = createRod({ root: $('#rod'), bible, lang: () => lang });
    rod.hold({ level: p.sel.v !== null ? 'verse' : p.sel.c !== null ? 'chapter' : 'book', sel: p.sel });
    paintWait();
    return;
  }
  // the answer
  const { truth, mine } = p.result;
  const mp = S.mode !== 'solo';
  const canNext = !mp || S.isHost;
  const last = p.r + 1 >= p.n;
  // solo: how it went and a word about the verse are here too, since the stage is busy with the punch
  const verdict = verdictOf(truth, mine);
  const said = mine ? t('youSaid', { x: `<b>${esc(selText(p.locked) || refText(mine.g))}</b>` }) : t('noGuess');
  const chip = { hi: 'go', mid: 'gold', lo: 'warn' }[VERDICT_TIER[verdict]];
  app.innerHTML = showDeckHTML({ mp, canNext, last, chip, verdict, gain: mine ? mine.s : 0, said, note: mp ? '' : noteOf(truth) || contextOf(truth) });
  const pins = mp && S.st
    ? S.st.pl.filter((x) => x[4] >= 0).map((x) => ({ index: x[4], id: x[0], slot: slotOf(x), mine: x[0] === me.id }))
    : (mine ? [{ index: mine.g, id: me.id, slot: 0, mine: true, html: fighterHTML(soloFighter, 'mini', false, myWear()) }] : []);      // solo: my own animal stands where I guessed
  rod = createRod({ root: $('#rod'), bible, lang: () => lang });
  rod.show({ truth, pins, label: mine && mine.d > 0 ? awayText(mine.d) : '' });
  const next = $('#next');
  if (next) next.addEventListener('click', () => { if (mp) hostNext(); else soloNext(); });
  paintSoloTop();
  // solo: what the answer gave back goes into the bar, once, a moment after the answer is up
  if (!mp && solo && Number.isInteger(solo.was)) {
    const from = solo.was, to = solo.mp;
    solo.was = null;
    const fill = () => {
      const bars = $('#solo-bars'), num = $('#solo-mp');
      if (!bars || !num || S.play !== p) return;
      bars.style.setProperty('--mp', `${(to / SOLO_MP.cap) * 100}%`);
      if (to > from && !reduced) { bars.classList.add('gain'); countTo(num, to, { from, ms: 500, tick: false, fmt: (n) => String(Math.round(n)) }); setTimeout(() => bars.classList.remove('gain'), 700); } else num.textContent = String(to);
    };
    if (reduced) fill(); else setTimeout(fill, 420);
  }
  holdDeck();
}
// The answer's deck. Solo: how it went, the rod with my animal on it, and a word about the verse; in a room, the rod
// with everyone's marks.
function showDeckHTML({ mp, canNext, last, chip, verdict, gain, said, note }) {
  return `
    <section class="deck console${mp ? '' : ' gym-deck'}" data-phase="show">${mp ? '' : soloTopHTML(false)}
      ${mp ? '' : `<div class="readout gym-res" id="result"><span class="chip ${chip}">${t('v_' + verdict)}</span><b class="gain num" id="gain">+${fmt(gain)}</b><p class="said">${said}</p></div>`}
      <div class="deck-row">${canNext ? `<button class="btn wide" id="next" type="button">${last ? t('finish') : t('next')}${icon('play', 24)}</button>` : `<p class="waiting"><span class="blink">${t('waitHost')}</span></p>`}</div>
      <div class="well"><div id="rod"></div></div>
      ${mp ? '' : `<p class="gym-note" id="context" tabindex="0">${esc(note)}</p>`}
    </section>`;
}
// Solo: the deck is as tall all game as the taller of its two faces, the three keys and the answer, so the ring over
// it, and the picture hung by the ring, stay where they are from the one to the other. Until 2026-12-16 only the keys
// were measured; the answer is taller, and every punch lifted the ring (171px on a phone, 30 on a small laptop) and
// the picture with it. The answer's face is measured before the first answer: laid out unseen beside the keys.
// A phone says "resize" when its address bar slides away or its keyboard opens: the page is as wide as it was,
// so the deck is too, and nothing is measured again (until 2026-12-17 it was, and while an answer was up only the
// answer's face was measured: the deck came out shorter and the ring and the square jumped). A new width does
// mean measuring again; if an answer is up then, the keys are measured when they are next drawn.
let deckH = 0, deckW = window.innerWidth, deckStale = false;
window.addEventListener('resize', () => {
  if (window.innerWidth === deckW) return;
  deckW = window.innerWidth;
  deckH = 0;
  holdDeck();
  deckStale = !!(S.play && S.mode === 'solo' && S.play.phase !== 'ask');
});
function holdDeck() {
  const deck = $('.deck');
  const p = S.play;
  if (!deck || !p || S.mode !== 'solo' || S.view !== 'play') return;
  if (deckStale && p.phase === 'ask') { deckH = 0; deckStale = false; }
  if (!deckH) {
    deck.style.minHeight = '';
    deckH = deck.offsetHeight;
    if (p.phase === 'ask') deckH = Math.max(deckH, answerHeight(deck));
  } else deckH = Math.max(deckH, deck.offsetHeight);      // a face taller than was measured holds that from now on
  deck.style.minHeight = `${deckH}px`;
}
// How tall the answer's deck will be. The word about the verse is as long as the deck lets it be (past that it
// scrolls), and the guess is a miss, which has the most to say.
function answerHeight(deck) {
  const p = S.play;
  const box = document.createElement('div');
  box.setAttribute('aria-hidden', 'true');
  box.inert = true;
  box.style.cssText = `position:absolute;left:0;top:0;width:${deck.offsetWidth}px;visibility:hidden;pointer-events:none`;
  box.innerHTML = showDeckHTML({
    mp: false, canNext: true, last: false, chip: 'gold', verdict: 'close', gain: 1000,
    said: t('youSaid', { x: `<b>${esc(refText(p.q))}</b>` }),
    note: (lang === 'zh' ? '关于这节经文的一句话，' : 'a word about this verse, ').repeat(40),
  });
  for (const el of box.querySelectorAll('[id]')) el.removeAttribute('id');
  deck.after(box);
  createRod({ root: $('.well > div', box), bible, lang: () => lang })
    .show({ truth: p.q, pins: [{ index: p.q, id: me.id, slot: 0, mine: true, html: fighterHTML(soloFighter, 'mini', false, myWear()) }], label: awayText(12) });
  const h = box.firstElementChild.offsetHeight;
  box.remove();
  return h;
}
// a new game, or the words in another language: the deck is measured again (2026-12-16)
function freeDeck() { deckH = 0; deckStale = false; const deck = $('.deck'); if (deck) deck.style.minHeight = ''; }

// The punch goes with whatever has been chosen: with only a book the guess is that book, with a chapter that chapter
// (guessOf). It wants a book at least.
function paintKeys() {
  const p = S.play;
  const go = $('#go');
  if (!p || p.phase !== 'ask' || !go) return;
  go.disabled = p.sel.b === null;
  const word = t(p.fist ? 'punchFist' : 'punch');
  if (go.textContent !== word) go.textContent = word;
}
// something was chosen in the chooser (pick.js has changed p.sel already)
function onPick(sel) {
  const p = S.play;
  if (!p || p.phase !== 'ask') return;
  p.guess = guessOf(sel);
  paintKeys();
  if (S.mode === 'solo') paintSoloTop();      // (Trace lights once a whole verse is chosen)
  if (slidePut) slidePut();      // solo: the slider's thumb goes where the keys say
  if (sel.v !== null) { const go = $('#go'); if (go) go.focus({ preventScroll: true }); }      // nothing left to choose: the punch is next
}

function lockIn(timedOut) {
  const p = S.play;
  if (!p || p.phase !== 'ask') return;
  if (!timedOut && p.sel.b === null) return;
  rimOff();
  const guess = guessOf(p.sel);
  p.guess = guess;
  p.locked = { ...p.sel };
  p.lockAt = Date.now();      // when the punch was thrown (or the clock ran out): the profile's answer time ends here
  p.late = !!timedOut;      // the clock ran out and took what was chosen: not counted in the average time (2026-12-24)
  if (S.mode === 'solo') { clearInterval(ticker); soloLock(guess); return; }
  sound.play('land');
  buzz('tap');
  p.phase = 'wait';
  S.room.presence({ a: { r: p.r, g: guess === null ? -1 : guess } });
  paintHud();
  paintDeck();
  if (S.isHost) hostCollect();
}

// ---------- a round: waiting for the others ----------
function paintWait() {
  const st = S.st;
  const ins = $('#ins');
  if (!ins) return;
  const players = st ? st.pl.filter((x) => x[7]) : [];
  const pending = players.filter((x) => !x[6]).length;
  ins.innerHTML = players.map((x) => `<li class="${x[6] ? 'in' : ''}" title="${esc(x[1])}">${avatar(x[0], slotOf(x))}</li>`).join('');
  $('#waiting').textContent = pending > 0 ? t('waitingFor', { n: pending }) : t('waitingAll');
}

// ---------- a round: the answer ----------
function verdictOf(truth, mine) {
  if (!mine) return 'none';
  // a punch thrown with only the book chosen is "the same book" at best, with the chapter "the same chapter"
  const said = S.play && S.play.locked;
  const depth = !said || said.v !== null ? 2 : said.c !== null ? 1 : 0;
  if (mine.d === 0 && depth === 2) return 'exact';
  const a = bible.refAt(truth);
  const b = bible.refAt(mine.g);
  if (a.b === b.b && a.c === b.c && depth >= 1) return 'chapter';
  if (a.b === b.b) return 'book';
  if (mine.s >= 1500) return 'close';
  if (mine.s >= 300) return 'warm';
  if (mine.s > 0) return 'far';
  return 'lost';
}
const VERDICT_TIER = { exact: 'hi', chapter: 'hi', book: 'hi', close: 'mid', warm: 'mid', far: 'lo', lost: 'lo', none: 'lo' };

// result: { truth, mine: { g, d, s } | null, others: [{ id, name, team, g, d, s, total }] }
// The answer lands all at once: the reference, the verdict, the markers on the rod. Only the points count up.
function reveal(result) {
  const p = S.play;
  clearInterval(ticker);
  rimOff();
  p.phase = 'show';
  p.result = result;
  p.counted = true;
  const gained = result.mine ? result.mine.s : 0;
  const before = S.total;
  // ms: how long this verse took me, from the moment it was up to the punch (2026-12-19, the user's rule: not to the
  // answer coming in; the profile's average time, solo only; the server counts it only for verses I answered)
  const shut = p.lockAt || Date.now();
  S.rounds.push({ r: p.r, truth: result.truth, guess: result.mine ? result.mine.g : null, d: result.mine ? result.mine.d : null, s: gained, sel: p.locked, zero: !!p.fist && !!result.mine && bible.refAt(result.mine.g).b !== bible.refAt(result.truth).b, fist: !!p.fist && !!result.mine && bible.refAt(result.mine.g).b === bible.refAt(result.truth).b, ms: Math.max(0, shut - (p.at || shut) - (p.ends ? LEAD_MS : 0)), late: !!p.late });
  S.total = S.mode === 'solo' ? before + gained : myTotalFromState();
  renderPlay();
  stepIn($('#result'), $('.deck'));
  const verdict = verdictOf(result.truth, result.mine);
  const tier = VERDICT_TIER[verdict];
  const box = $('#result');
  if (verdict === 'exact') { sound.play('win'); buzz('ok'); }
  else if (tier === 'hi') { sound.play('right'); buzz('ok'); }
  else if (tier === 'mid') { sound.play('select'); buzz('tap'); }
  else { sound.play('wrong'); buzz('bad'); if (box && !reduced) box.classList.add('shake'); }
  if (tier !== 'lo' && !reduced && S.mode !== 'solo') { stage.classList.remove('flash'); void stage.offsetWidth; stage.classList.add('flash'); }
  // the points count up from nothing, and land with a coin
  const gain = $('#gain');
  if (gain && gained > 0) {
    countTo(gain, gained, { from: 0, ms: 600, tick: verdict !== 'exact', fmt: (n) => `+${fmt(n)}` });
    setTimeout(() => { if (S.play === p && verdict !== 'exact') sound.play('coin'); }, 640);
  }
  const total = $('#total');
  if (total && S.total !== before) countTo(total, S.total, { from: before, ms: 600, tick: false, fmt });
  const next = $('#next');
  if (next) next.focus({ preventScroll: true });
}

function showHTML() {
  const p = S.play;
  const { truth, mine } = p.result;
  const verdict = verdictOf(truth, mine);
  const ref = refText(truth);
  const text = texts.has(truth) ? texts.get(truth)[lang] : '';
  const mp = S.mode !== 'solo';
  const said = mine
    ? `${t('youSaid', { x: `<b>${esc(selText(p.locked) || refText(mine.g))}</b>` })}${mine.d > 0 ? `<i class="dot"></i>${awayText(mine.d)}` : ''}`
    : t('noGuess');
  return `
    <div class="reveal${mp ? ' mp' : ''}">
      <div class="reveal-main">
        <div class="result t-${VERDICT_TIER[verdict]}" id="result">
          <p class="verdict">${t('v_' + verdict)}</p>
          <p class="gain num" id="gain">+${fmt(mine ? mine.s : 0)}</p>
          <h2 class="ref" data-len="${lenOf(ref, [9, 10], [12, 17])}">${esc(ref)}</h2>
          <p class="said">${said}</p>
        </div>
        <article class="dialog note"><span class="who"><span class="chip ink">${t('about')}</span></span>
          ${text ? `<blockquote class="quote" lang="${lang === 'zh' ? 'zh-Hans' : 'en'}">${esc(text)}</blockquote>` : ''}
          <p class="note-text" id="context">${esc(noteOf(truth) || contextOf(truth))}</p>
        </article>
      </div>
      ${mp ? `<section class="standings" id="standings">${standingsHTML()}</section>` : ''}
    </div>`;
}
function wireShow() {
  const p = S.play;
  const { truth } = p.result;
  const same = () => (S.play === p && p.phase === 'show' ? $('#context') : null);
  // the line about the chapter may still be on its way the first time an answer is shown
  if (!contexts) contextsReady.then(() => { const el = same(); if (el && !noteOf(truth)) el.textContent = contextOf(truth); });
  // and so may the note about the verse: the line about its chapter stands in until it comes
  if (!noteOf(truth)) Promise.resolve(loadNote(truth)).then(() => {
    const el = same();
    if (!el || !noteOf(truth) || el.textContent === noteOf(truth)) return;
    el.textContent = noteOf(truth);
    stepIn(el);
  });
}
// everyone in the room, best total first, with what this verse gave them
function standingsHTML() {
  const st = S.st;
  if (!st) return '';
  const teams = st.mode === 'teams';
  const counting = teams ? new Set([0, 1].map((k) => (teamBest(st, k) || [])[0])) : null;
  const rows = [...st.pl].sort((a, b) => b[3] - a[3]);
  let place = 0;
  let lastTotal = null;
  const head = teams && st.ta
    ? `<div class="team-round">${[0, 1].map((k) => `<p class="tm" style="--c:var(--p-${k})"><b>${t('team' + k)}</b><small class="num">+${fmt(st.ta[k])}</small><b class="num">${fmt(st.tt ? st.tt[k] : 0)}</b></p>`).join('')}</div>`
    : '';
  return `${head}<ol class="board">${rows.map((x, k) => {
    if (x[3] !== lastTotal) { place = k + 1; lastTotal = x[3]; }
    return `<li class="${x[0] === me.id ? 'me' : ''}${x[7] ? '' : ' away'}${counting && !counting.has(x[0]) ? ' spare' : ''}"><span class="rank">${place}</span>${whoHTML(x)}<span class="row-r">${x[4] >= 0 ? `<small class="num">+${fmt(x[5])}</small>` : `<small>${t('noGuess')}</small>`}<b class="pts">${fmt(x[3])}</b></span></li>`;
  }).join('')}</ol>`;
}

// ---------- the end ----------
function renderFinal(again = false) {
  const fresh = setView('final');
  clearInterval(ticker);
  const n = S.rounds.length || 1;
  const max = n * TOP;
  const avg = S.total / n;
  const title = t(`r_${avg >= 2600 ? 4 : avg >= 2000 ? 3 : avg >= 1300 ? 2 : avg >= 600 ? 1 : 0}`);
  const mp = S.mode !== 'solo';
  const st = S.st;
  const teams = mp && st && st.mode === 'teams';
  const teamTotals = teams ? [0, 1].map((k) => (st.tt ? st.tt[k] : 0)) : null;
  const rank = mp && st && !teams ? myRank() : null;
  const sub = teams
    ? (teamTotals[0] === teamTotals[1] ? t('tie') : t('wins', { x: t('team' + (teamTotals[0] > teamTotals[1] ? 0 : 1)) }))
    : rank ? t('place', { a: rank.place, b: rank.of }) : title;
  // a challenge taken: the two of us side by side, each with a total, and who won by how much
  const duel = !mp && solo && solo.duel ? solo.duel : null;
  const theirs = duel ? dareSum(duel.by.sc) : 0;
  const gap = S.total - theirs;
  stageIn.innerHTML = duel ? `
    <article class="dialog final-card dare-card">
      <span class="who"><span class="chip ink">${esc(t('dareFrom', { name: duel.by.n }))}</span></span>
      <div class="dare-pair">
        <p class="dare-side${gap >= 0 ? ' won' : ''}">${fighterHTML(soloFighter, gap >= 0 ? 'win' : '', false, myWear())}<b class="dare-name me">${esc(dareName())}</b><b class="final-num num" id="final-total">${fmt(S.total)}</b></p>
        <i class="dare-vs" aria-hidden="true">VS</i>
        <p class="dare-side${gap <= 0 ? ' won' : ''}">${fighterHTML(duel.by.an, gap <= 0 ? 'win' : '', false, null)}<b class="dare-name">${esc(duel.by.n)}</b><b class="final-num num">${fmt(theirs)}</b></p>
      </div>
      <p class="final-sub"><span class="chip ${gap > 0 ? 'go' : gap < 0 ? 'warn' : 'gold'}">${gap > 0 ? t('dareWin', { x: fmt(gap) }) : gap < 0 ? t('dareLose', { x: fmt(-gap) }) : t('dareTie')}</span></p>
    </article>` : `
    ${mp ? '' : `<div class="gym-champ">${fighterHTML(soloFighter, avg >= 1300 ? 'win' : '', false, myWear())}</div>`}
    <article class="dialog final-card">
      <span class="who"><span class="chip ink">${t('score')}</span>${S.newBest ? `<span class="chip gold">${icon('star', 18)}${t('newBest')}</span>` : ''}</span>
      <p class="final-row">${trophy()}<b class="final-num num" id="final-total">${fmt(S.total)}</b></p>
      <p class="final-sub"><span class="muted">${t('outOf', { n: fmt(max) })}</span><span class="chip game">${esc(sub)}</span></p>
    </article>`;
  app.innerHTML = `
    <div class="col final">
      <div class="final-keys">
        ${!mp || S.isHost ? `<button class="btn wide" id="again" type="button">${t('again')}</button>` : `<p class="waiting"><span class="blink">${t('waitHost')}</span></p>`}
        ${mp ? '' : `<button class="btn alt" id="share" type="button">${esc(share.word('title'))}</button>`}
        ${mp || !solo ? '' : `<button class="btn alt" id="dare" type="button"><span>${t(solo.dare ? 'dareAgain' : duel ? 'darePass' : 'dare')}</span></button>`}
        ${mp || !solo ? '' : `<p class="dare-link num" id="dare-link" translate="no"${solo.dare ? '' : ' hidden'}>${solo.dare ? esc(dareLink(solo.dare).replace(/^https?:\/\//, '')) : ''}</p>`}
      </div>
      ${mp ? `<section class="standings" id="final-board">${finalBoardHTML()}</section>` : ''}
      ${duel ? `<section class="recap dare-board" id="dare-board">${dareBoardHTML(duel)}</section>` : ''}
      <section class="recap"><h3>${t('recap')}</h3><ol class="board">${S.rounds.map((r, k) => `
        <li class="${tierOf(r.s)}"><span class="rank">${k + 1}</span><span class="rc"><b>${esc(refText(r.truth))}</b><small>${r.guess === null ? t('noGuess') : `${t('youSaid', { x: esc(selText(r.sel) || refText(r.guess)) })}<i class="dot"></i>${r.d === 0 ? t('exact') : awayText(r.d)}`}</small></span><span class="pts">+${fmt(r.s)}${duel ? `<small class="dare-pts${duel.by.sc[k] > r.s ? ' more' : ''}">${esc(duel.by.n)} +${fmt(duel.by.sc[k] ?? 0)}</small>` : ''}</span></li>`).join('')}</ol></section>
      <div class="final-acts">
        ${backHTML(mp ? t('leave') : t('back'))}
      </div>
    </div>`;
  $('#back').addEventListener('click', () => leaveGame());      // not leaveGame itself: the click would be taken for toMenu
  const btn = $('#again');
  if (btn) btn.addEventListener('click', () => { if (mp) hostToLobby(); else renderSetup(); });
  const shareKey = $('#share');
  if (shareKey) shareKey.addEventListener('click', () => share.show({ mode: 'solo', an: soloFighter, wear: myWear(), score: S.total, max, n, rank: title }));
  const dareKey = $('#dare');
  if (dareKey) dareKey.addEventListener('click', () => dareSend(dareKey));
  if (again || !fresh) return;
  stepIn(app, stageIn);
  countTo($('#final-total'), S.total, { from: 0, ms: 900, fmt });
  sound.play(duel ? (gap >= 0 ? 'win' : 'lose') : avg >= 1300 ? 'win' : avg >= 600 ? 'right' : 'lose');
  if (btn) btn.focus({ preventScroll: true });
}
function finalBoardHTML() {
  const st = S.st;
  if (!st) return '';
  const teams = st.mode === 'teams';
  const rows = [...st.pl].sort((a, b) => b[3] - a[3]);
  let place = 0;
  let lastTotal = null;
  const head = teams
    ? `<div class="team-round">${[0, 1].map((k) => `<p class="tm" style="--c:var(--p-${k})"><b>${t('team' + k)}</b><b class="num">${fmt(st.tt ? st.tt[k] : 0)}</b></p>`).join('')}</div>`
    : '';
  return `${head}<ol class="board">${rows.map((x, k) => {
    if (x[3] !== lastTotal) { place = k + 1; lastTotal = x[3]; }
    return `<li class="${x[0] === me.id ? 'me' : ''}${x[7] ? '' : ' away'}"><span class="rank">${medal(place)}</span>${whoHTML(x)}<b class="pts">${fmt(x[3])}</b></li>`;
  }).join('')}</ol>`;
}

// Out of a round or a room. Whoever was in a room lands on the board of rooms (2026-12-14, the user's wish: the
// way out of a room is the way back to the other rooms), unless they asked for the menu by name (toMenu).
function leaveGame(toMenu = false) {
  attempt += 1;
  // the daily duel or a solo fight: back to the menu
  if (S.duel) { clearInterval(ticker); disarmLeave(); duelQuit(); S.play = null; S.mode = 'solo'; renderMenu(); return; }
  // a bout on the Champion's Road: back to the menu and the road
  if (S.road) { clearInterval(ticker); disarmLeave(); roadQuit(); S.play = null; S.mode = 'solo'; renderMenu(); if (!toMenu) road.open(); return; }
  const wasInRoom = !!S.room;
  clearInterval(ticker);
  clearTimeout(hostWatch);
  clearTimeout(arriveWatch);
  disarmLeave();
  netFlag.hidden = true;
  brawl.close();
  if (S.room) {
    const room = S.room;
    // A host who leaves hands the room on (2026-12-26): the server gives the seat to whoever has been here longest,
    // and a fight that is on goes on. With nobody else here the room closes, as before.
    const others = room.peers().some((x) => !x.isMe && x.presence && typeof x.presence.n === 'string' && x.presence.n.trim());
    if (S.isHost && !others && host.phase === 'brawl') room.send('bw:stop');
    if (S.isHost) { clearTimeout(sendTimer); clearTimeout(host.timer); }
    if ((S.isHost && !others) || S.notice) board.gone = { code: String(S.code || ''), until: Date.now() + 4000 };
    setTimeout(() => room.leave(), 200);
    S.room = null; S.st = null; S.isHost = false; S.code = '';
    history.replaceState(null, '', location.pathname);
    ownCfg();
  }
  S.play = null;
  if (wasInRoom && !toMenu) { renderRooms(); return; }
  if (solo && solo.duel) ownCfg();
  S.mode = 'solo';
  renderMenu();
}
// Leave a room without a word: the room is moving to another game, and everyone is going with it.
function quietLeave() {
  clearInterval(ticker);
  clearTimeout(hostWatch);
  clearTimeout(arriveWatch);
  clearTimeout(sendTimer);
  clearTimeout(host.timer);
  rimOff();
  brawl.close();
  const room = S.room;
  S.room = null;
  if (room && S.isHost && host.phase === 'brawl') room.send('bw:stop');
  if (room) room.leave();
  ownCfg();
}
// In a room the settings shown are the host's (onState). Out of it they are my own again, as I last saved them: a
// guest who went back to solo found the host's verses, seconds and level there, and saved them for good at the
// first touch (2026-12-16).
function ownCfg() { S.cfg = tidyCfg(savedCfg()); }

// ---------- multiplayer: getting into a room ----------
let ioLoading = null;
const loadIo = () => (ioLoading ||= new Promise((resolve) => {
  if (window.io) { resolve(true); return; }
  const s = document.createElement('script');
  s.src = '/socket.io/socket.io.js';
  s.onload = () => resolve(true);
  s.onerror = () => { ioLoading = null; resolve(false); };
  document.head.append(s);
}));

// (There used to be a screen here that asked for a name before a room could be made or joined. The menu does both
// now, and the name is changed in the room: renderMenu, renderLobby.)
function renderEntry(prefill = '') { S.mode = 'brawl'; if (/^\d{4}$/.test(prefill)) renderDoor(prefill); else renderMenu(); }

// The door of a room, for someone who came by its link or its code to scan: a name and one way in, and nothing
// else. The menu's two cards are not here, so nobody opens a room of their own by mistake (2026-12-12). The big
// screen shows the room's number and my animal stands in the ring. A way back to the menu is offered only when the
// room could not be entered.
let doorCode = '';
function renderDoor(code) {
  const fresh = setView('door', 'lobby');
  S.mode = 'brawl';
  doorCode = code;
  // Signed in, I am who my account says: only the way in is here. A guest gives a name and picks one of the
  // sixteen animals (2026-12-16: this used to be done at the room's desk).
  const signed = signedIn();
  let animal = t('an_' + FIGHTERS[fighter].key);
  const stand = (name) => hallway.lineup({ code, plain: true, people: [{ id: me.id, name: name || animal, an: fighter, me: true, w: myWear() }] });
  stand(me.name);
  const failed = S.error;
  app.innerHTML = `
    <div class="col lobby door">
      <section class="panel tight door-card">
        ${signed ? '' : `<label class="field"><span>${t('name')}</span><input id="nick" type="text" maxlength="14" autocomplete="nickname" autocapitalize="off" spellcheck="false" enterkeyhint="go" placeholder="${esc(animal)}" value="${esc(me.name)}"></label>
        <div class="fighters door-an" role="radiogroup" aria-label="${esc(t('fighter'))}">${FIGHTERS.map((f, k) => `<button type="button" role="radio" data-an="${k}" aria-checked="${fighter === k}" aria-label="${esc(t('an_' + f.key))}">${fighterHTML(k)}</button>`).join('')}</div>`}
        <button class="btn wide" id="enter" type="button">${t('enter')}</button>
      </section>
      <p class="status${failed ? ' error' : ''}" id="error" role="alert">${failed ? `${icon('cross', 18)}<span>${esc(failed)}</span>` : ''}</p>
      ${failed ? `<button class="back" id="back" type="button">${icon('back', 18)}${t('toMenu')}</button>` : ''}
    </div>`;
  S.error = '';
  const nick = $('#nick');
  const btn = $('#enter');
  const go = async () => {
    if (btn.disabled) return;
    const wanted = String((nick ? nick.value : me.name) || animal).trim().slice(0, 14) || animal;
    btn.disabled = true;
    const note = $('#error');
    if (!(await nameFree(wanted))) {
      if (S.view !== 'door') return;
      btn.disabled = false;
      note.className = 'status error';
      note.innerHTML = `${icon('cross', 18)}<span>${esc(t(nameWhy || 'nameTaken'))}</span>`;
      sound.play('wrong');
      if (nick) { nick.focus(); nick.select(); }
      return;
    }
    if (S.view !== 'door') return;
    setName(wanted);
    note.className = 'status';
    note.innerHTML = `<span class="caret">${t('connecting')}</span>`;
    const err = await joinRoom(code);
    if (err && S.view === 'door') { S.error = t(err); sound.play('wrong'); renderDoor(code); }
  };
  btn.addEventListener('click', go);
  if (nick) {
    nick.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } });
    nick.addEventListener('input', () => stand(nick.value.trim().slice(0, 14)));
  }
  $$('.door-an [data-an]').forEach((b) => b.addEventListener('click', () => {
    fighter = Number(b.dataset.an);
    soloFighter = fighter;
    store.set('clack-bible-fighter', fighter);
    animal = t('an_' + FIGHTERS[fighter].key);
    $$('.door-an [data-an]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
    if (nick) nick.placeholder = animal;
    sound.play('select');
    buzz('tap');
    stand(nick ? nick.value.trim().slice(0, 14) : me.name);
  }));
  const back = $('#back');
  if (back) back.addEventListener('click', () => { attempt += 1; history.replaceState(null, '', location.pathname); S.mode = 'solo'; renderMenu(); });
  if (fresh) { stepIn(app, stageIn); if (nick && !narrow.matches) nick.focus({ preventScroll: true }); }
}

// Each attempt to get into a room has a number. Going back while one is on its way makes it stale, and a stale
// attempt that then succeeds walks straight out again.
let attempt = 0;
async function createRoom() {
  const mine = ++attempt;
  if (!(await loadIo())) return 'e_net';
  for (let tries = 0; tries < 8; tries++) {
    const code = String(1000 + Math.floor(Math.random() * 9000));
    let room;
    try { room = await openRoom(`bg-${code}`); } catch (e) { if (e && e.code === 'room_gone') continue; return e && e.code === 'busy' ? 'e_full' : 'e_net'; }
    if (mine !== attempt) { room.leave(); return ''; }
    if (!room.first.ownerKey) { room.leave(); continue; }   // somebody already has this number
    enterRoom(room, code, true);
    return '';
  }
  return 'e_net';
}
async function joinRoom(code) {
  const mine = ++attempt;
  if (!(await loadIo())) return 'e_net';
  let room;
  try { room = await openRoom(`bg-${code}`); } catch (e) { return e && e.code === 'room_full' ? 'e_full' : e && e.code === 'room_gone' ? 'e_none' : 'e_net'; }
  if (mine !== attempt) { room.leave(); return ''; }
  if (room.first.ownerKey) { room.leave(); return 'e_none'; }   // the room was empty: nobody is hosting it
  enterRoom(room, code, false);
  return '';
}
// the host walks into the room that was kept for them when they brought everyone over from another game
async function hostRoom(code, key) {
  const mine = ++attempt;
  if (!(await loadIo())) return 'e_net';
  let room;
  try { room = await openRoom(`bg-${code}`, key); } catch (e) { return e && e.code === 'room_full' ? 'e_full' : 'e_net'; }
  if (mine !== attempt) { room.leave(); return ''; }
  enterRoom(room, code, room.isHost);
  return '';
}

let hostWatch = 0;
let arriveWatch = 0;
// Which team I am on in a team duel (0 red, 1 blue), once it is known: the host puts whoever has not chosen on the
// smaller side, I take that as my own and say so in my presence, which is what the server goes by when the fight
// starts (site/brawl.js). The desk's key changes it.
let myTm = null;
function enterRoom(room, code, asHost) {
  S.room = room;
  S.code = code;
  S.isHost = asHost;
  S.st = null;
  S.rounds = [];
  S.total = 0;
  if (S.mode === 'solo') S.mode = 'brawl';
  history.replaceState(null, '', `#room-${code}`);
  // the host's word on whether the room is on the board of rooms: the server lists a room unless its host says not to
  // (gm: how the host means to play it, for the board of rooms)
  myTm = null;
  // (rn: the room's name, if the host gave it one: the board of rooms shows it. A name is this room's only: every
  // new room starts as "<host>'s room" again, whatever the last one was called (the user's rule, 2026-12-26). It is
  // kept with the room's number, so the host coming back into the same room finds the name they gave it.)
  if (asHost) host.rn = rnKept(code);
  room.presence(asHost ? { id: me.id, n: me.name, an: fighter, pv: S.cfg.pv === 'priv' ? 1 : 0, gm: S.cfg.gm, rn: host.rn } : { id: me.id, n: me.name, an: fighter });
  room.on('st', onState);
  room.on('bw', (data) => { if (S.room === room) brawl.on(data); });
  // what somebody else did in the ring while the room waits: the server says whose connection it came from, and
  // that connection's presence says which player it is
  room.on('spar', (data, mine, peer) => {
    if (S.room !== room || mine || S.view !== 'lobby') return;
    const from = room.peers().find((x) => x.peer === peer);
    const id = from && from.presence && from.presence.id;
    if (typeof id === 'string' && id !== me.id) hallway.hear(id, data);
  });
  // a line of chat: from me (the server sends my own back, so everyone sees the lines in one order) or from somebody
  // whose presence is known. The text is the server's tidied copy; chat.js still treats it as plain text.
  room.on('chat', (data, mine, peer) => {
    if (S.room !== room || !data || typeof data.t !== 'string') return;
    const from = room.peers().find((x) => x.peer === peer);
    const pr = (from && from.presence) || {};
    // somebody with no name is not a player of this page's making (everyone here gives a name on the way in): not shown
    if (!mine && !(typeof pr.n === 'string' && pr.n.trim())) return;
    const id = mine ? me.id : typeof pr.id === 'string' ? pr.id : '';
    // a fight is on and the speaker is not in it: their line says so (2026-12-24, the user)
    const tag = S.view === 'brawl' && brawl.watching(id) ? t('chatWatch') : '';
    chat.hear({ id, name: mine ? me.name : typeof pr.n === 'string' ? pr.n.slice(0, 14) : '', me: mine, tag }, data.t);
  });
  // the host is taking the whole room to another game: go too
  room.onPeers(() => { if (!S.room) return; if (S.isHost) hostPeers(); else watchHost(); });
  room.onConnection((state) => onLine(room, state));
  room.onOwner(() => { if (S.room === room) takeOver(); });
  if (asHost) { hostInit(); hostPeers(); return; }
  renderHolding();
  // a guest who followed the room here may be ahead of the host; if the host never comes, do not wait for ever
  clearTimeout(arriveWatch);
  arriveWatch = setTimeout(() => { if (S.room === room && !S.st) { S.notice = t('hostGone'); leaveGame(); } }, 45000);
}
// in the room, before the host's first word
function renderHolding() {
  const fresh = setView('lobby');
  paintLineup();
  app.innerHTML = `<div class="col lobby"><div class="col-head">${backHTML(t('leave'))}</div><section class="panel holding"><p class="lead"><span class="caret">${t('waitHost')}</span></p></section></div>`;
  $('#back').addEventListener('click', () => leaveGame());      // not leaveGame itself: the click would be taken for toMenu
  if (fresh) stepIn(app, stageIn);
}

// ---------- the line to the server ----------
// What net.js says about it (net.js: onConnection), as the one small flag under the bar. While it is down nothing can
// be sent (net.js refuses), and the way out in the bar works all the same.
let lineSlow = 0;
function onLine(room, state) {
  if (S.room !== room) return;
  clearTimeout(lineSlow);
  if (state === 'gone') { S.notice = t('roomLost'); sound.play('wrong'); leaveGame(!!S.road); return; }
  netFlag.hidden = state === 'up';
  netFlag.textContent = t(state === 'syncing' ? 'syncing' : 'reconnecting');
  if (state === 'down') lineSlow = setTimeout(() => { if (S.room === room && !netFlag.hidden) netFlag.textContent = t('offline'); }, 20000);
  if (state !== 'up') return;
  // away so long that the host's seat went to somebody else: I am a guest here now
  if (S.isHost && !room.isHost && !S.duel && !S.road) { S.isHost = false; clearTimeout(sendTimer); if (S.view === 'lobby' && S.st) renderLobby(); }
  if (S.isHost && !S.duel && !S.road) hostPeers();
  if (S.view === 'brawl') brawl.sync();
}
// The host is gone and the server has given the seat to me: I go on from the host's last word (the settings, the
// people, the room's name, whether a fight is on), so nothing in the room changes but whose crown it is.
function takeOver() {
  const st = S.st;
  if (S.isHost || S.duel || S.road) return;
  clearTimeout(hostWatch);
  clearTimeout(arriveWatch);
  S.isHost = true;
  hostInit();
  if (st) {
    Object.assign(host, { cfg: tidyCfg(st.cfg), seq: st.seq + 1000, bots: Number.isInteger(st.bots) ? st.bots : 0, rn: tidyRn(st.rn), phase: st.ph === 'brawl' ? 'brawl' : 'lobby' });
    for (const x of st.pl) host.players.set(x[0], { name: x[1], team: x[2], total: 0, g: -1, s: 0, in: false, on: !!x[7], tw: null, an: Number.isInteger(x[8]) ? x[8] : 0 });
  } else host.phase = brawl.active ? 'brawl' : 'lobby';
  S.cfg = tidyCfg({ ...host.cfg, pv: host.cfg.pv });
  S.room.presence({ pv: host.cfg.pv === 'priv' ? 1 : 0, gm: host.cfg.gm, rn: host.rn });
  toast(t('nowHost'), 3000);
  sound.play('join');
  hostPeers();
  if (brawl.over) brawl.render();      // the last screen has a key for the host
}

// a guest notices when the host has gone for good (the server hands the seat on after 12 seconds: this is for when
// nobody could take it)
function watchHost() {
  clearTimeout(hostWatch);
  if (!S.st || !S.room) return;
  const hostHere = () => S.room.peers().some((p) => p.presence && p.presence.id === S.st.h);
  if (hostHere()) return;
  hostWatch = setTimeout(() => {
    if (!S.room || S.isHost || !S.st) return;
    if (hostHere()) return;
    S.notice = t('hostGone');
    leaveGame();
  }, 25000);
}

// ---------- multiplayer: what everyone does with the host's broadcasts ----------
// st: { seq, ph, mode, cfg, r, n, q, nq, left, h, pl: [[id, name, team, total, guess, score, answered, connected]], tt, ta }
//   q is the verse being asked (its place in the Bible) and nq the one after it, so its words can be fetched ahead of time
//   tt is each team's total, ta what each team got this round: the score of its closest guess
const myRow = () => (S.st ? S.st.pl.find((x) => x[0] === me.id) : null);
const myTeam = () => { const row = myRow(); return row ? row[2] : 0; };
const myTotalFromState = () => { const row = myRow(); return row ? row[3] : S.total; };
function myRank() {
  const st = S.st;
  if (!st) return null;
  const sorted = [...st.pl].sort((a, b) => b[3] - a[3]);
  const k = sorted.findIndex((x) => x[0] === me.id);
  return k < 0 ? null : { place: sorted.filter((x) => x[3] > sorted[k][3]).length + 1, of: sorted.length };
}

function onState(st) {
  if (!S.room) return;
  if (S.st && st.seq < S.st.seq) return;
  const before = S.st;
  S.st = st;
  S.mode = st.mode;
  // what the host has set is what I see; whether a room of my own is on the board stays my own choice
  S.cfg = tidyCfg({ ...S.cfg, ...st.cfg, pv: S.cfg.pv });
  clearTimeout(arriveWatch);
  if (!S.isHost) watchHost();
  const inBible = (i) => Number.isInteger(i) && i >= 0 && i < bible.total;
  if ((st.ph === 'ask' || st.ph === 'show') && !inBible(st.q)) return;
  if (inBible(st.nq)) { loadVerses([st.nq]); loadNote(st.nq); }
  if (st.ph === 'closed') { S.notice = t('hostGone'); const room = S.room; S.room = null; room.leave(); ownCfg(); S.st = null; S.play = null; S.isHost = false; netFlag.hidden = true; board.gone = { code: String(S.code || ''), until: Date.now() + 4000 }; S.code = ''; history.replaceState(null, '', location.pathname); renderRooms(); return; }
  // a brawl is on: the server runs it, so ask the server where it stands (unless its start has already been heard)
  if (st.ph === 'brawl') { if (!brawl.active) brawl.sync(); return; }
  if (st.ph === 'lobby') {
    brawl.close();
    const row = myRow();
    if (tidyCfg(st.cfg).gm === 'teams' && row && myTm === null && (row[2] === 0 || row[2] === 1)) { myTm = row[2]; S.room.presence({ tm: myTm }); }
    if (!before || before.ph !== 'lobby') { S.rounds = []; S.total = 0; S.play = null; }
    if (before && st.pl.length > before.pl.length && before.ph === 'lobby') sound.play('join');
    renderLobby();
    return;
  }
  if (st.ph === 'ask') {
    const p = S.play;
    if (!p || p.r !== st.r || S.view !== 'play') {
      S.room.presence({ a: null });
      if (st.r === 0) { S.rounds = []; S.total = 0; if (S.view !== 'play') sound.play('start'); } else S.total = myTotalFromState();
      beginRound({ r: st.r, n: st.n, q: st.q, ends: st.left ? Date.now() + st.left : 0 });
    } else if (p.phase === 'wait') paintWait();
    return;
  }
  if (st.ph === 'show') {
    const p = S.play;
    if (p && p.r === st.r && p.phase === 'show') { const el = $('#standings'); if (el) el.innerHTML = standingsHTML(); return; }
    if (!p || p.r !== st.r) {
      // walked in during a reveal: show it without a guess of our own
      S.play = { r: st.r, n: st.n, q: st.q, ends: 0, phase: 'ask', sel: { b: null, c: null, v: null }, guess: null, result: null, failed: false, locked: null };
      setView('play');
      scene.set('open');
      showVerse(st.q);
    }
    const truth = st.q;
    const row = myRow();
    const mine = row && row[4] >= 0 ? { g: row[4], d: Math.abs(row[4] - truth), s: row[5] } : null;
    const others = st.pl.filter((x) => x[0] !== me.id).map((x) => ({ id: x[0], name: x[1], team: x[2], g: x[4] >= 0 ? x[4] : null, d: x[4] >= 0 ? Math.abs(x[4] - truth) : null, s: x[5], total: x[3] }));
    reveal({ truth, mine, others });
    return;
  }
  if (st.ph === 'end') {
    S.total = myTotalFromState();
    if (S.view !== 'final') finishGame();
    else { const el = $('#final-board'); if (el) el.innerHTML = finalBoardHTML(); }
  }
}

// the player whose guess counts for team k this round: the closest one
const teamBest = (st, k) => st.pl.filter((x) => x[2] === k && x[4] >= 0).sort((a, b) => b[5] - a[5])[0] || null;

// ---------- multiplayer: the lobby ----------
let qrLoading = null;
const loadQr = () => (qrLoading ||= new Promise((resolve) => {
  const s = document.createElement('script');
  s.src = '/vendor/qrcode.js';
  s.onload = () => resolve(true);
  s.onerror = () => { qrLoading = null; resolve(false); };
  document.head.append(s);
}));
function qrSVG(text) {
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
  return `<svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="${lang === 'zh' ? '二维码' : 'QR code'}"><rect width="${n + 4}" height="${n + 4}" fill="#FFF9E1"/><path d="${d}" fill="#212E3D"/></svg>`;
}
// the room's number, its code to scan and its link: what the stage shows while people gather
const roomLink = () => `${location.origin}/#room-${S.code}`;
const roomCardHTML = () => `
  <article class="dialog room-card">
    <span class="who"><span class="chip ink">${t('room')}</span></span>
    <p class="digits" aria-label="${esc(S.code)}">${[...S.code].map((ch) => `<b>${ch}</b>`).join('')}</p>
    <div class="invite"><div class="qr" id="qr"></div><div class="invite-r"><p class="link">${esc(roomLink())}</p><button class="btn alt small" id="copy" type="button">${icon('copy', 18)}<span>${t('copy')}</span></button></div></div>
  </article>`;
// ---------- the room's skill guide ----------
// The key on the room's desk (beside the name) opens a tray with the five skills: what each does, its price, how
// long it rests. The tray lies over the desk itself, as wide as it and standing on the same line, and grows upwards
// if it needs more room (the user asked for the guide to be in the wooden settings board, 2026-12-13).
// The numbers are asked of the server once (bw:rules), so they are the ones the game is played with.
let skillRules = null;
function closeGuide(back = false) {
  const el = $('#guide-tray');
  if (!el) return;
  el.remove();
  document.removeEventListener('keydown', guideKey, true);
  document.removeEventListener('pointerdown', guideAway, true);
  window.removeEventListener('resize', placeGuide);
  window.removeEventListener('scroll', placeGuide);
  const key = $('#guide');
  if (key) { key.setAttribute('aria-expanded', 'false'); if (back) key.focus(); }
}
// Escape shuts the tray and goes no further: the page's own Escape asks whether to leave the room
function guideKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeGuide(true); } }
function guideAway(e) {
  const el = $('#guide-tray');
  if (el && e.target instanceof Node && !el.contains(e.target) && !(e.target instanceof Element && e.target.closest('#guide'))) closeGuide();
}
// where the tray lies: over the room's desk, whatever size the window has just become
function placeGuide() {
  const el = $('#guide-tray') || $('#ask-tray') || $('#span-tray');      // the tray of friends to ask in lies in the same place (openAsk), and so does the tray of the sets of books (openSpan), which solo's desk has too
  if (!el) return;
  const desk = $('.rig[data-rig="room"]') || $('.rig[data-rig="solo"]');
  if (!desk) { closeGuide(); closeAsk(); closeSpan(); return; }
  const r = desk.getBoundingClientRect();
  const vh = window.innerHeight;
  const foot = Math.max(0, vh - r.bottom);                           // a desk that runs below the window: the tray stands at the window's foot
  const bar = $(".bar");
  const top = bar ? bar.getBoundingClientRect().bottom + 4 : 4;      // and it never climbs over the bar
  el.style.left = `${r.left}px`;
  el.style.width = `${r.width}px`;
  el.style.bottom = `${foot}px`;
  // at least as tall as the part of the desk that is in the window, so the desk is covered board for board
  el.style.minHeight = `${Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, top))}px`;
  el.style.maxHeight = `${Math.max(120, vh - foot - top)}px`;
}
async function openGuide() {
  if ($('#guide-tray')) { closeGuide(true); return; }
  const room = S.room;
  if (!skillRules && room) {
    const res = await room.send('bw:rules');
    if (res.ok && res.skills) skillRules = { skills: res.skills, mp: res.mp };
  }
  if (S.view !== 'lobby' || S.room !== room || $('#guide-tray')) return;
  if (!skillRules) { toast(t('guideFail')); return; }
  const el = document.createElement('div');
  el.className = 'guide console';
  el.id = 'guide-tray';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('guide'));
  el.innerHTML = `<div class="ch-head"><p class="ch-title"><span>${t('guide')}</span></p><button class="ch-close" id="guide-close" type="button" aria-label="${esc(t('close'))}">${icon('cross', 18)}</button></div>${skillGuideHTML(lang, skillRules)}`;
  document.body.append(el);
  $('#guide-close', el).addEventListener('click', () => closeGuide(true));
  placeGuide();
  document.addEventListener('keydown', guideKey, true);
  document.addEventListener('pointerdown', guideAway, true);
  window.addEventListener('resize', placeGuide);
  window.addEventListener('scroll', placeGuide, { passive: true });
  const key = $('#guide');
  if (key) key.setAttribute('aria-expanded', 'true');
  $('#guide-close', el).focus();
}

// ---------- asking friends into the room (2026-12-16, the user's wish) ----------
// The desk's key 邀请好友 opens a tray over the desk, as the skill guide does: my friends, those on line first (a lit
// lamp) with a key that asks them in. The server passes the invitation on, to friends only (server.js: 'invite').
// Who is on line is asked again every few seconds while the tray is up. Names are other people's words: text only.
const askedAt = new Map();      // friend code -> when I last asked them (the key rests for a while)
const ASK_REST = 8000;
let askWatch = 0;
function closeAsk(back = false) {
  const el = $('#ask-tray');
  clearInterval(askWatch);
  if (!el) return;
  el.remove();
  document.removeEventListener('keydown', askKey, true);
  document.removeEventListener('pointerdown', askAway, true);
  window.removeEventListener('resize', placeGuide);
  window.removeEventListener('scroll', placeGuide);
  const key = $('#ask-in');
  if (key) { key.setAttribute('aria-expanded', 'false'); if (back) key.focus(); }
}
function askKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closeAsk(true); } }
function askAway(e) {
  const el = $('#ask-tray');
  if (el && e.target instanceof Node && !el.contains(e.target) && !(e.target instanceof Element && e.target.closest('#ask-in'))) closeAsk();
}
const palName = (f) => String(f.name || '').slice(0, 14) || t('an_' + FIGHTERS[(((f.an | 0) % FIGHTERS.length) + FIGHTERS.length) % FIGHTERS.length].key);
function paintAsk(list, on) {
  const el = $('#ask-tray');
  if (!el) return;
  const live = new Set(on);
  const now = Date.now();
  const rows = [...list].sort((a, b) => Number(live.has(b.c)) - Number(live.has(a.c))).map((f) => {
    const here = live.has(f.c), rest = now - (askedAt.get(f.c) || 0) < ASK_REST;
    return `<li class="ask-row${here ? '' : ' off'}">${shopIcon(here ? 'lampOn' : 'lampOff')}<i class="ask-an">${fighterHTML(Number.isInteger(f.an) ? f.an : 0, 'mini', false, f.wear)}</i><span class="nm" translate="no">${esc(palName(f))}</span><button class="btn small${here && !rest ? ' gold' : ''}" type="button" data-ask="${esc(f.c)}" ${here && !rest ? '' : 'disabled'}>${t(rest ? 'asked' : here ? 'ask' : 'offline')}</button></li>`;
  }).join('');
  const keep = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.ask || '' : null;
  el.innerHTML = `<div class="ch-head"><p class="ch-title"><span>${t('askIn')}</span></p><button class="ch-close" id="ask-close" type="button" aria-label="${esc(t('close'))}">${icon('cross', 18)}</button></div>${list.length ? `<ul class="ask-list">${rows}</ul>` : `<p class="ask-none">${esc(t('askNone'))}</p>`}`;
  $('#ask-close', el).addEventListener('click', () => closeAsk(true));
  for (const b of el.querySelectorAll('[data-ask]')) b.addEventListener('click', async () => {
    const f = list.find((x) => x.c === b.dataset.ask);
    if (!f || !S.room) return;
    b.disabled = true;
    const res = await invite(S.room.name, f.c);
    if (res.ok) { askedAt.set(f.c, Date.now()); sound.play('select'); toast(t('askSent', { name: palName(f) }), 2400); setTimeout(() => paintAsk(list, on), ASK_REST + 100); }
    else { sound.play('wrong'); toast(t(res.code === 'off' ? 'askOff' : res.code === 'here' ? 'askHere' : 'askFail', { name: palName(f) }), 2600); }
    paintAsk(list, res.code === 'off' ? on.filter((c) => c !== f.c) : on);
  });
  if (keep !== null) (keep ? el.querySelector(`[data-ask="${CSS.escape(keep)}"]:not(:disabled)`) || $('#ask-close', el) : $('#ask-close', el)).focus({ preventScroll: true });
}
async function openAsk() {
  if ($('#ask-tray')) { closeAsk(true); return; }
  closeGuide();
  const room = S.room;
  await stayLive();
  let [list, on] = await Promise.all([account.pals(), palsOnline()]);
  if (S.view !== 'lobby' || S.room !== room || !room || $('#ask-tray')) return;
  const el = document.createElement('div');
  el.className = 'guide console ask';
  el.id = 'ask-tray';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', t('askIn'));
  document.body.append(el);
  paintAsk(list, on);
  placeGuide();
  document.addEventListener('keydown', askKey, true);
  document.addEventListener('pointerdown', askAway, true);
  window.addEventListener('resize', placeGuide);
  window.addEventListener('scroll', placeGuide, { passive: true });
  const key = $('#ask-in');
  if (key) key.setAttribute('aria-expanded', 'true');
  $('#ask-close', el).focus();
  clearInterval(askWatch);
  askWatch = setInterval(async () => {
    if (!$('#ask-tray') || S.view !== 'lobby') { closeAsk(); return; }
    const next = await palsOnline();
    if (!$('#ask-tray') || next.slice().sort().join() === on.slice().sort().join()) return;
    on = next;
    paintAsk(list, on);
  }, 5000);
}
// A friend asks me into their room: a strip over the bar says who, with a key that takes me there and one that
// does not. It is over the bar and nothing else (never the verse), wherever I am, and leaves by itself.
let inviteEl = null, inviteTimer = 0;
function dropInvite() { clearTimeout(inviteTimer); if (inviteEl) { inviteEl.remove(); inviteEl = null; paintNudge(); } }
function showInvite(m) {
  const code = m && typeof m.code === 'string' ? m.code : '';
  if (!/^\d{4}$/.test(code) || !m.from || typeof m.from !== 'object' || !signedIn()) return;
  if (S.room && String(S.code) === code) return;
  dropInvite();
  const from = { name: typeof m.from.name === 'string' ? m.from.name : '', an: Number.isInteger(m.from.an) ? m.from.an : 0, w: m.from.w && typeof m.from.w === 'object' ? m.from.w : null };
  const name = palName(from);
  inviteEl = document.createElement('div');
  inviteEl.className = 'bar-invite';
  inviteEl.setAttribute('role', 'alertdialog');
  inviteEl.setAttribute('aria-label', `${name} ${t('inviteYou')}`);
  inviteEl.innerHTML = `<i class="tb-face">${fighterHTML(from.an, '', false, from.w)}</i><p><b translate="no">${esc(name)}</b><span>${esc(t('inviteYou'))}</span></p><button class="btn small gold" id="inv-go" type="button">${esc(t('inviteGo'))}</button><button class="tb-btn" id="inv-no" type="button" aria-label="${esc(t('inviteNo'))}" title="${esc(t('inviteNo'))}">${icon('cross', 18)}</button>`;
  $('#bar').append(inviteEl);
  dropNudge();      // the room invite covers the bar, coins and all: the bubble under them goes until it is gone
  $('#inv-no', inviteEl).addEventListener('click', () => { sound.play('back'); dropInvite(); });
  $('#inv-go', inviteEl).addEventListener('click', () => acceptInvite(code));
  sound.play('select');
  buzz('tap');
  inviteTimer = setTimeout(dropInvite, 20000);
}
async function acceptInvite(code) {
  dropInvite();
  if (!signedIn() || (S.room && String(S.code) === code)) return;
  sound.play('select');
  if (shop) shop.close();
  if (account) account.close();
  closeGuide();
  closeAsk();
  if (S.room || S.view === 'play' || S.view === 'final' || S.view === 'brawl') leaveGame(true);      // whatever I was at is left
  if (location.hash) history.replaceState(null, '', location.pathname);
  attempt += 1;
  S.mode = 'brawl';
  if (!me.name) setName(t('an_' + FIGHTERS[fighter].key));
  renderRooms();
  if (S.view !== 'rooms') return;
  boardBusy(true);
  boardSay('connecting', false);
  const err = await joinRoom(code);
  if (S.view !== 'rooms') return;       // in the room
  boardBusy(false);
  boardSay(err || '');
  if (err) pullRooms();
}
onInvite(showInvite);
// The server about my account (2026-12-18, the owner's back office): banned just now, the page starts again and
// /auth/me says so; muted, a line typed in a room was not passed on, and the chat says why.
onAccount((m) => {
  if (m.k === 'ban') { location.reload(); return; }
  if (m.k === 'mute') {
    const u = Number(m.u);
    const when = u > 0 ? new Date(u).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    chat.notice(when ? t('mutedTill', { d: when }) : t('mutedEver'));
  }
});

function wireRoomCard() {
  const link = roomLink();
  const copy = $('#copy');
  if (copy) copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(link); toast(t('copied')); $('span', copy).textContent = t('copied'); } catch { /* the clipboard is not allowed here: the link is on screen to be copied by hand */ }
  });
  loadQr().then((ok) => {
    const el = $('#qr');
    if (!ok || !el || !window.qrcode) return;
    el.innerHTML = qrSVG(link);
    // a tap on the code shows it large, for a friend's phone to scan across the table (2026-12-19, the user)
    el.setAttribute('role', 'button');
    el.tabIndex = 0;
    el.setAttribute('aria-label', lang === 'zh' ? '放大二维码' : 'Enlarge QR code');
  });
}
function bigQr() {
  if (!window.qrcode || !S.code || document.querySelector('.qr-big')) return;
  const back = document.activeElement;
  const el = document.createElement('div');
  el.className = 'qr-big';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', lang === 'zh' ? '二维码' : 'QR code');
  el.innerHTML = `<div class="qr-big-card">${qrSVG(roomLink())}<p class="num" translate="no">${esc(S.code)}</p></div><button class="ch-close qr-big-x" type="button" aria-label="${esc(t('close'))}">${icon('cross', 18)}</button>`;
  const shut = () => { el.remove(); document.removeEventListener('keydown', key, true); if (back && back.focus) back.focus(); };
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); } };
  el.addEventListener('click', shut);
  document.addEventListener('keydown', key, true);
  document.body.append(el);
  $('.qr-big-x', el).focus();
  sound.play('move');
}
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#qr') && $('#qr svg')) bigQr(); });
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.id === 'qr' && $('#qr svg')) { e.preventDefault(); bigQr(); } });

// Who stands in the ring while the room fills: everyone who is here, then the computer's fighters. Before the
// host's first word it is only me.
// what someone in the room has on: the server writes it into their presence from their account (server.js)
// the Champion's Road badge of someone in the room: the server puts ch: 1 on their presence when they have beaten the road
const champIn = (id) => { const p = S.room && S.room.peers().find((x) => x.presence && x.presence.id === id); return !!(p && p.presence.ch === 1); };
const wearIn = (id) => { const p = S.room && S.room.peers().find((x) => x.presence && x.presence.id === id); return p && p.presence.w && typeof p.presence.w === 'object' ? p.presence.w : null; };
function lineupOf() {
  const st = S.st;
  if (!st) return [{ id: me.id, name: me.name, an: fighter, me: true, host: S.isHost, w: myWear() }];
  const anOf = (x) => (Number.isInteger(x[8]) ? x[8] : 0);
  const here = st.pl.filter((x) => x[7]);
  const bots = st.mode === 'brawl' ? Math.min(Math.max(0, 8 - here.length), Math.max(0, st.bots | 0)) : 0;
  const freeAn = FIGHTERS.map((_, k) => k).filter((k) => !here.some((x) => anOf(x) === k));
  const list = [
    ...here.map((x) => ({ id: x[0], name: x[0] === me.id ? me.name || x[1] : x[1], an: x[0] === me.id ? fighter : anOf(x), me: x[0] === me.id, host: x[0] === st.h, w: x[0] === me.id ? myWear() : wearIn(x[0]), ch: x[0] === me.id ? !!(account && account.champ()) : champIn(x[0]), tm: x[0] === me.id && myTm !== null ? myTm : x[2] === 1 ? 1 : 0 })),
    ...Array.from({ length: bots }, (_, k) => ({ id: `cpu-${k}`, name: t('cpu', { n: k + 1 }), an: freeAn[k] ?? k, bot: true, tm: -1 })),
  ];
  if (tidyCfg(st.cfg).gm !== 'teams') return list;
  // a team duel: the computer's fighters fill the smaller side, as the server will (site/brawl.js); red stands first
  const count = [0, 1].map((k) => list.filter((p) => p.tm === k).length);
  for (const p of list) if (p.tm < 0) { p.tm = count[0] <= count[1] ? 0 : 1; count[p.tm] += 1; }
  return [...list.filter((p) => p.tm === 0), ...list.filter((p) => p.tm === 1)];
}
// the hall for a room: the number on the big screen, the people in the ring (a team duel: each team on its side,
// under the bar it will share)
// ---------- the room's name (2026-12-24, the user) ----------
// The host can give the room a name. It stands on the big screen over the room's number for everyone in the room,
// and on the board of rooms in place of the host's name. With none given it is "<host>'s room". The host's own
// screen has it as a key with a pencil: pressed, it turns into a line to type on, in the same place (Enter or a tap
// elsewhere keeps it, Esc puts the old one back). Other people's words: always put in as text, at most 14 letters.
const RN_MAX = 14;
const tidyRn = (s) => Array.from(String(s ?? '').replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, RN_MAX).join('').trim();
// the name I gave the room with this number, if I gave it one (kept as "<number>|<name>"; a name kept before
// 2026-12-26 has no number and belongs to no room)
function rnKept(code) {
  const kept = String(store.get('clack-bible-rn', '') ?? '');
  const cut = kept.indexOf('|');
  return cut > 0 && kept.slice(0, cut) === String(code) ? tidyRn(kept.slice(cut + 1)) : '';
}
function roomTitle() {
  const st = S.st;
  const own = tidyRn(S.isHost ? host.rn : st && st.rn);
  if (own) return own;
  const h = st && Array.isArray(st.pl) ? st.pl.find((x) => x[0] === st.h) : null;
  const who = S.isHost ? me.name : h ? h[1] : '';
  return who ? t('roomOf', { n: who }) : t('room');
}
function paintRoomName() {
  const slot = document.getElementById('hr-name');
  if (!slot || slot.querySelector('input')) return;
  const title = roomTitle();
  const key = `${S.isHost ? 1 : 0}|${lang}|${title}`;
  if (slot.dataset.key === key) return;
  slot.dataset.key = key;
  slot.innerHTML = S.isHost
    ? `<button class="hr-name-key" id="rn-key" type="button" aria-label="${esc(`${t('rnEdit')}: ${title}`)}" title="${esc(t('rnEdit'))}"><span>${esc(title)}</span>${pix('pen')}</button>`
    : `<span>${esc(title)}</span>`;
}
function setRoomName(v) {
  const rn = tidyRn(v);
  if (!S.isHost || rn === host.rn) return;
  host.rn = rn;
  store.set('clack-bible-rn', rn && S.code ? `${S.code}|${rn}` : '');
  if (S.room) S.room.presence({ rn });
  hostSend();
}
function editRoomName() {
  const slot = document.getElementById('hr-name');
  if (!slot || !S.isHost || slot.querySelector('input')) return;
  const was = tidyRn(host.rn);
  slot.dataset.key = '';
  slot.innerHTML = `<input class="hr-name-in" id="rn-in" type="text" maxlength="${RN_MAX}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="${esc(t('rnEdit'))}" placeholder="${esc(t('roomOf', { n: me.name || '' }))}" value="${esc(was)}">`;
  const box = slot.querySelector('input');
  let done = false;
  const finish = (keep, back) => {
    if (done) return;
    done = true;
    if (keep) setRoomName(box.value);
    slot.innerHTML = '';
    paintRoomName();
    sound.play(keep ? 'select' : 'back');
    if (back) { const k = document.getElementById('rn-key'); if (k) k.focus({ preventScroll: true }); }
  };
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); e.stopPropagation(); finish(true, true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false, true); }
  });
  box.addEventListener('blur', () => finish(true, false));
  box.focus({ preventScroll: true });
  box.select();
}
document.addEventListener('click', (e) => { if (e.target instanceof Element && e.target.closest('#rn-key')) { buzz('tap'); editRoomName(); } });

function paintLineup() {
  const people = lineupOf();
  const cfg = S.st ? tidyCfg(S.st.cfg) : null;
  const duel = !!cfg && cfg.gm === 'teams';
  const left = duel ? people.filter((p) => p.tm === 0).length : 0;
  if (hallway.lineup({ code: S.code, people, hp: S.st && S.st.mode === 'brawl' ? cfg.hp : 0, mode: cfg ? cfg.gm : 'ffa', teams: duel ? { left } : null })) wireRoomCard();
  paintRoomName();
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

let cardFor = '';   // the room number and language the stage's card was last drawn for
const visKeyHTML = () => {
  const open = S.cfg.pv !== 'priv';
  return `<button class="rig-guide rig-vis" id="vis" type="button" role="switch" aria-checked="${open}" aria-label="${esc(t('vis'))}"><i class="vis-lamp" aria-hidden="true"></i><span>${t(open ? 'v_pub' : 'v_priv')}</span></button>`;
};
function renderLobby() {
  const fresh = setView('lobby');
  const st = S.st;
  if (!st) return;
  if (sliderHeld) { lobbyStale = true; return; }
  // nor a name that is being typed (a Chinese one is typed in pieces): the ring is kept up to date meanwhile
  if (document.activeElement && document.activeElement.id === 'nick' && app.contains(document.activeElement)) { lobbyStale = true; paintLineup(); return; }
  lobbyStale = false;
  const focused = document.activeElement && app.contains(document.activeElement) ? document.activeElement.id : '';
  const teams = st.mode === 'teams';
  const fight = st.mode === 'brawl';
  const tagsOf = (x) => `${x[0] === st.h ? `<span class="chip gold">${icon('crown', 18)}${t('host')}</span>` : ''}${x[0] === me.id ? `<span class="chip ink">${t('me')}</span>` : ''}`;
  // in a brawl everyone is shown as the animal they picked, and the computer's fighters are on the list too
  const anOf = (x) => (Number.isInteger(x[8]) ? x[8] : 0);
  const here = st.pl.filter((x) => x[7]);
  const maxBots = Math.max(0, 8 - here.length);
  const bots = fight ? Math.min(maxBots, Math.max(0, st.bots | 0)) : 0;
  const freeAn = FIGHTERS.map((_, k) => k).filter((k) => !here.some((x) => anOf(x) === k));
  const rowHTML = (x) => (fight ? `<span class="who">${fighterHTML(anOf(x), 'mini')}<span class="nm">${esc(x[1])}</span>${tagsOf(x)}</span>` : whoHTML(x, tagsOf(x)));
  const roster = (list) => list.map((x) => `<li class="${x[7] ? '' : 'away'}${x[0] === me.id ? ' me' : ''}">${rowHTML(x)}</li>`).join('')
    + Array.from({ length: bots }, (_, k) => `<li class="bot"><span class="who">${fighterHTML(freeAn[k] ?? k, 'mini')}<span class="nm">${t('cpu', { n: k + 1 })}</span></span></li>`).join('');
  const seats = here.length + bots;
  const teamsOk = fight ? seats >= 2 && seats <= 8 : !teams || [0, 1].every((k) => st.pl.some((x) => x[2] === k && x[7]));
  const cfg = tidyCfg(st.cfg);
  // Who I am is not chosen at the desk any more (2026-12-16, the user's wish): signed in, it is my account's name
  // and animal (my card, the shop); a guest chose at the door. The desk's first row is its keys: asking friends in
  // (signed in), the host's switch, the skill guide. Only where the server offers no way to sign in at all is the
  // old row still here, or nobody could say who they are.
  // (a team duel with everybody on one side cannot start: the desk says what to do about it)
  const sides = cfg.gm === 'teams' ? lineupOf() : null;
  const lopsided = !!sides && seats >= 2 && (!sides.some((p) => p.tm === 0) || !sides.some((p) => p.tm === 1));
  // (too few fighters, or a team duel with an empty side: the start key is grey, and only pressing it says why,
  // for a few seconds; no standing sentence on the desk: the user's wish, 2026-12-18)
  const why = !teamsOk ? (fight ? 'needTwo' : 'needTeams') : lopsided ? 'oneTeam' : '';
  if (!why || !S.isHost) { const tip = document.getElementById('start-why'); if (tip) tip.remove(); }      // the key is lit now: its words go
  const whyNow = S.isHost && why && fight && Date.now() < (S.whyTill || 0) && !window.matchMedia('(max-width: 899px)').matches;
  const noteHTML = `<p class="status${S.error ? ' error' : ''}" id="lobby-note" role="status">${S.error ? `${icon('cross', 18)}<span>${esc(S.error)}</span>` : whyNow ? t(why) : S.isHost && why && !fight ? t(why) : ''}</p>`;
  // The note (two fighters are needed; fetching; an error) has the free end of the desk's row of keys: beside the
  // start key it lay over the settings once they took two rows (the user's report, 2026-12-17).
  const bare = !!(fight && account && account.offered());
  const keysHTML = `<div class="rig-keys">
          ${signedIn() ? `<button class="rig-guide rig-ask" id="ask-in" type="button" aria-haspopup="dialog" aria-expanded="${$('#ask-tray') ? 'true' : 'false'}">${pix('users', 18)}<span>${t('askIn')}</span></button>` : ''}
          ${S.isHost ? visKeyHTML() : ''}
          <button class="rig-guide" id="guide" type="button" aria-haspopup="dialog" aria-expanded="${$('#guide-tray') ? 'true' : 'false'}">${icon('info', 18)}<span>${t('guide')}</span></button>
          <button class="rig-guide rig-swap" id="swap" type="button" data-team="${myTm === 1 ? 1 : 0}" ${cfg.gm === 'teams' ? '' : 'tabindex="-1" aria-hidden="true" style="visibility:hidden"'}><i class="swap-dot" aria-hidden="true"></i><span>${t('swap')}</span></button>
          ${noteHTML}
        </div>`;
  const pickerHTML = !fight ? '' : bare ? `
      <div class="rig-me bare">${keysHTML}</div>` : `
      <div class="rig-me">
        <label class="rig-name" for="nick"><span>${t('fighter')}</span><input class="well" id="nick" type="text" maxlength="14" autocomplete="nickname" autocapitalize="off" spellcheck="false" enterkeyhint="done" aria-label="${esc(t('name'))}" placeholder="${esc(t('namePh'))}" value="${esc(me.name)}"></label>
        <div class="fighters" role="radiogroup" aria-label="${esc(t('fighter'))}">${FIGHTERS.map((f, k) => `<button type="button" role="radio" data-an="${k}" aria-checked="${fighter === k}" aria-label="${esc(t('an_' + f.key))}">${fighterHTML(k)}</button>`).join('')}</div>
        <div class="rig-keys">
          ${S.isHost ? visKeyHTML() : ''}
          <button class="rig-guide" id="guide" type="button" aria-haspopup="dialog" aria-expanded="${$('#guide-tray') ? 'true' : 'false'}">${icon('info', 18)}<span>${t('guide')}</span></button>
        </div>
      </div>`;
  paintLineup();
  // A brawl's room: who I am, what the host has set (a guest sees it and cannot move it), and the bell.
  // (The rooms with a score are no longer offered: their markup is the other branch, as it was.)
  app.innerHTML = fight ? `
    <div class="rig console" data-rig="room">
      <button class="rig-back" id="back" type="button">${icon('back', 18)}<span>${t('leave')}</span></button>
      ${pickerHTML}
      <div class="rig-cells">${optionsHTML(cfg, S.isHost, { n: bots, max: maxBots })}</div>
      <div class="rig-go">
        ${S.isHost
    ? `<button class="btn rig-start${why ? ' is-off' : ''}" id="start" type="button" ${host.starting ? 'disabled' : why ? `aria-disabled="true" data-why="${why}"` : ''}><img class="btn-bell" src="/img/bell.png?v=4" alt="" width="357" height="350" draggable="false">${t('startGame')}</button>`
    : `<p class="waiting"><span class="blink">${t('waitStart')}</span></p>`}
        ${bare ? '' : noteHTML}
      </div>
    </div>` : `
    <div class="col lobby">
      <div class="col-head">${backHTML(t('leave'))}</div>
      ${teams
    ? `<div class="team-cols">${[0, 1].map((k) => `<section class="panel tight team" style="--c:var(--p-${k})"><div class="team-head"><h3><i class="sw"></i>${t('team' + k)}<small class="num">${st.pl.filter((x) => x[2] === k).length}</small></h3>${myTeam() !== k ? `<button class="btn alt small" type="button" data-team="${k}">${t('joinTeam', { x: t('team' + k) })}</button>` : ''}</div><ul class="roster">${roster(st.pl.filter((x) => x[2] === k))}</ul></section>`).join('')}</div>`
    : (fight ? '' : `<section class="panel tight"><h3>${t('players')}<small class="num">${st.pl.length}</small></h3><ul class="roster">${roster(st.pl)}</ul></section>`)}
      ${pickerHTML}
      ${S.isHost ? `
      <section class="panel"><div class="opts">
        ${optionsHTML(cfg, true, fight ? { n: bots, max: maxBots } : null)}
      </div></section>
      <button class="btn wide" id="start" type="button" ${teamsOk && !host.starting ? '' : 'disabled'}>${fight ? '<img class="btn-bell" src="/img/bell.png?v=4" alt="" width="357" height="350" draggable="false">' : icon('play', 24)}${t('startGame')}</button>
      <p class="status${S.error ? ' error' : ''}" id="lobby-note" role="status">${S.error ? `${icon('cross', 18)}<span>${esc(S.error)}</span>` : teamsOk ? '' : t(fight ? 'needTwo' : 'needTeams')}</p>`
    : `
      <section class="panel sunk rules"><span class="chip">${t('m_' + st.mode)}</span><span class="chip">${t('d_' + cfg.d)}</span>${fight ? `${bots ? `<span class="chip">${t('cpus', { n: bots })}</span>` : ''}<span class="chip">${t('hpChip', { n: cfg.hp })}</span><span class="chip">${icon('clock', 18)}${t('secs', { n: cfg.sec })}</span>` : `<span class="chip">${t('nVerses', { n: cfg.n })}</span><span class="chip">${icon('clock', 18)}${cfg.t ? t('secs', { n: cfg.t }) : t('t_0')}</span>`}<span class="chip">${t('sc_' + cfg.s)}</span></section>
      <p class="waiting"><span class="blink">${t('waitStart')}</span></p>`}
    </div>`;
  S.error = '';
  // the key that opens the skill guide is drawn with the desk, so it is wired each time; a guide that is open stays
  // where the desk now is
  const guideKeyEl = $('#guide');
  if (guideKeyEl) guideKeyEl.addEventListener('click', () => { closeAsk(); closeSpan(); openGuide(); });
  const askKeyEl = $('#ask-in');
  if (askKeyEl) askKeyEl.addEventListener('click', () => { closeSpan(); openAsk(); });
  // the other team: my presence says so, the host's next word stands me on the other side for everyone
  const swapKey = $('#swap');
  if (swapKey) swapKey.addEventListener('click', () => {
    if (!S.room || !S.st || tidyCfg(S.st.cfg).gm !== 'teams') return;
    myTm = myTm === 1 ? 0 : 1;
    swapKey.dataset.team = String(myTm);
    S.room.presence({ tm: myTm });
    sound.play('select');
    buzz('tap');
    paintLineup();
    if (S.isHost) hostPeers();
  });
  placeGuide();
  $('#back').addEventListener('click', () => leaveGame());      // not leaveGame itself: the click would be taken for toMenu
  $$('[data-team]').forEach((b) => b.addEventListener('click', () => { S.room.presence({ tw: Number(b.dataset.team) }); if (S.isHost) hostPeers(); }));
  $$('.fighters [data-an]').forEach((b) => b.addEventListener('click', () => {
    fighter = Number(b.dataset.an);
    store.set('clack-bible-fighter', fighter);
    if (account) { account.sync(); paintAccount(); }
    $$('.fighters [data-an]').forEach((o) => o.setAttribute('aria-checked', String(o === b)));
    sound.play('select');
    buzz('tap');
    S.room.presence({ an: fighter });
    paintLineup();
    if (S.isHost) hostPeers();
  }));
  // my name: kept when the field is left, or Enter pressed. Left empty, it goes back to the animal's.
  const nick = $('#nick');
  if (nick) {
    nick.addEventListener('change', async () => {
      const wanted = String(nick.value || t('an_' + FIGHTERS[fighter].key)).trim().slice(0, 14);
      if (!(await nameFree(wanted))) { nick.value = me.name; toast(t(nameWhy || 'nameTaken')); sound.play('wrong'); return; }
      setName(wanted);
      nick.value = me.name;
      if (!S.room) return;
      S.room.presence({ n: me.name });
      paintLineup();
      if (S.isHost) hostPeers();
    });
    nick.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nick.blur(); } });
    nick.addEventListener('blur', () => setTimeout(() => { if (lobbyStale && S.view === 'lobby' && S.st) renderLobby(); }, 80));
  }
  if (S.isHost) {
    wireOptions(() => {
      if (Number.isInteger(S.cfg.bots)) host.bots = S.cfg.bots;
      const was = host.cfg.gm;
      host.cfg = tidyCfg(S.cfg);
      if (host.cfg.gm !== was && S.room) S.room.presence({ gm: host.cfg.gm });      // the board of rooms says how this room is played
      hostSend();
    }, (key, v) => {
      // a team duel: the health set here is a whole team's, and the slider's name says so
      // (and a change of mode puts the slider at that mode's own default: 5000 for a team, 3000 otherwise)
      if (key === 'gm') {
        const lab = $('label[for="opt-hp"]'), el = $('#opt-hp');
        if (lab) lab.textContent = t(v === 'teams' ? 'hpTeam' : 'hpOpt');
        if (el) {
          const hp = hpDefault(v);
          el.max = String(hpMax(v));
          el.value = String(hp);
          S.cfg.hp = hp;
          store.set('clack-bible-cfg', S.cfg);
          el.setAttribute('aria-valuetext', String(hp));
          el.style.setProperty('--fill-to', `${((hp - HP_MIN) / (hpMax(v) - HP_MIN)) * 100}%`);
          if (v !== 'royale') $('#val-hp').textContent = String(hp);
        }
        return;
      }
      if (key === 'hp') hallway.health(v);
    });
    // the host's switch: is this room on the board of rooms, or only come to by its link. One key, lit while it is
    // on the board; the server takes the host's word from their presence (server.js, brawlRooms)
    const vis = $('#vis');
    if (vis) vis.addEventListener('click', () => {
      S.cfg.pv = S.cfg.pv === 'priv' ? 'pub' : 'priv';
      store.set('clack-bible-cfg', S.cfg);
      host.cfg = tidyCfg(S.cfg);
      if (S.room) S.room.presence({ pv: host.cfg.pv === 'priv' ? 1 : 0 });
      vis.outerHTML = visKeyHTML();
      sound.play('select');
      buzz('tap');
      hostSend();           // the lobby is drawn again with the host's next word, and the new key is wired then
    });
    $('#start').addEventListener('click', hostStart);
  }
  if (focused) { const el = document.getElementById(focused); if (el) el.focus({ preventScroll: true }); }
  if (fresh) stepIn(app, stageIn);
}

// ---------- multiplayer: the host's side ----------
// The host's browser runs the game: it picks the verses, collects the guesses and tells everyone the result.
// tt: each team's total so far; ta: what each team got in the round just revealed
// Every room is a brawl's now (the rooms with a score, free-for-all and teams, are no longer offered; their code
// is still here below, unused). A brawl is the exception to all of this: the server runs it (site/brawl.js). The host only starts it and calls it off, and
// says so in the same broadcasts (ph 'brawl'); bots is how many fighters the computer plays in it.
const host = { phase: 'lobby', mode: 'brawl', cfg: { ...DEFAULT_CFG }, ids: [], r: 0, ends: 0, seq: 0, players: new Map(), timer: 0, tt: [0, 0], ta: null, starting: false, bots: 0, rn: '' };
function hostInit() {
  Object.assign(host, { phase: 'lobby', mode: 'brawl', cfg: tidyCfg(S.cfg), ids: [], r: 0, ends: 0, seq: 0, players: new Map(), tt: [0, 0], ta: null, starting: false });
  clearTimeout(host.timer);
}
function hostTeams() {
  // anyone without a team goes to the smaller one
  const size = [0, 1].map((k) => [...host.players.values()].filter((p) => p.team === k).length);
  for (const p of host.players.values()) {
    if (p.team !== 0 && p.team !== 1) { p.team = size[0] <= size[1] ? 0 : 1; size[p.team] += 1; }
  }
}
function hostPeers() {
  if (!S.room || !S.isHost) return;
  const seen = new Set();
  for (const peer of S.room.peers()) {
    const pr = peer.presence || {};
    if (typeof pr.id !== 'string' || typeof pr.n !== 'string' || !pr.n.trim()) continue;
    const id = pr.id.slice(0, 16);
    seen.add(id);
    let p = host.players.get(id);
    if (!p) { p = { name: '', team: null, total: 0, g: -1, s: 0, in: false, on: true, tw: null, an: 0 }; host.players.set(id, p); }
    p.name = pr.n.trim().slice(0, 14);
    if (Number.isInteger(pr.an) && pr.an >= 0 && pr.an < FIGHTERS.length) p.an = pr.an;
    p.on = true;
    if ((pr.tm === 0 || pr.tm === 1) && host.phase === 'lobby') p.team = pr.tm;      // the team they chose (a team duel)
    // a guess for the round in play
    if (host.phase === 'ask' && !p.in && pr.a && pr.a.r === host.r && Number.isInteger(pr.a.g) && pr.a.g >= -1 && pr.a.g < bible.total) { p.g = pr.a.g; p.in = true; }
  }
  for (const [id, p] of host.players) {
    if (!seen.has(id)) { p.on = false; if (host.phase === 'lobby') host.players.delete(id); }
  }
  hostTeams();
  hostSend();
  hostCollect();
}
function hostCollect() {
  if (host.phase !== 'ask') return;
  const waiting = [...host.players.values()].filter((p) => p.on && !p.in);
  if (waiting.length === 0) { clearTimeout(host.timer); host.timer = setTimeout(hostReveal, 500); }
}
let sendTimer = 0;
function hostSend() {
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    if (!S.room || !S.isHost) return;
    host.seq += 1;
    const showing = host.phase === 'show' || host.phase === 'end';
    S.room.emit('st', {
      seq: host.seq, ph: host.phase, mode: host.mode, cfg: host.cfg, r: host.r, n: host.ids.length || host.cfg.n,
      q: host.ids.length ? host.ids[Math.min(host.r, host.ids.length - 1)] : null,
      nq: host.r + 1 < host.ids.length ? host.ids[host.r + 1] : null,
      left: host.phase === 'ask' && host.ends ? Math.max(1, host.ends - Date.now()) : 0, h: me.id,
      pl: [...host.players].map(([id, p]) => [id, p.name, p.team ?? 0, p.total, showing ? p.g : -1, showing ? p.s : 0, p.in ? 1 : 0, p.on ? 1 : 0, p.an]),
      tt: host.tt, ta: host.ta, bots: host.bots, rn: host.rn,
    });
  }, 60);
}
async function hostStart() {
  if (host.starting || host.phase !== 'lobby') return;
  const key = $('#start');
  if (key && key.dataset.why) {            // the grey key: it says why it cannot start yet, then the words go
    S.whyTill = Date.now() + 4000;
    if (window.matchMedia('(max-width: 899px)').matches) {
      // a phone: the desk's note band is at the foot of the desk, out of sight; the words come over the key itself,
      // on the skills' note board
      let tip = document.getElementById('start-why');
      if (!tip) { tip = document.createElement('p'); tip.id = 'start-why'; tip.className = 'skill-tip start-why'; tip.setAttribute('role', 'status'); document.body.appendChild(tip); }
      tip.innerHTML = t(key.dataset.why).split(/(?<=[：:])\s*/).map((part) => `<span class="tip-what">${esc(part)}</span>`).join('');      // a line for each half of the sentence
      const r = key.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      const x = Math.round(Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8));
      tip.style.left = `${x}px`;
      tip.style.top = `${Math.round(r.top - h - 10)}px`;
      tip.style.setProperty('--at', `${Math.round(r.left + r.width / 2 - x)}px`);
    } else {
      const note = $('#lobby-note');
      if (note) { note.className = 'status'; note.textContent = t(key.dataset.why); }
    }
    sound.play('wrong');
    buzz('tap');
    clearTimeout(hostStart.hush);
    hostStart.hush = setTimeout(() => {
      if (Date.now() < (S.whyTill || 0)) return;
      const n = $('#lobby-note'), tip = document.getElementById('start-why');
      if (n && !n.classList.contains('error')) n.textContent = '';
      if (tip) tip.remove();
    }, 4050);
    return;
  }
  host.starting = true;
  const btn = $('#start');
  if (btn) btn.disabled = true;
  const note = $('#lobby-note');
  if (note) { note.className = 'status'; note.innerHTML = `<span class="caret">${t('fetching')}</span>`; }
  if (host.mode === 'brawl') {
    // the server picks the verses and keeps the clock: ask it to begin. It tells everyone in the room itself.
    host.phase = 'brawl';
    const res = await S.room.send('bw:start', { m: host.cfg.gm, d: host.cfg.d, s: host.cfg.s, bots: host.bots, hp: host.cfg.hp, sec: host.cfg.sec });
    host.starting = false;
    if (!S.room || !S.isHost) return;
    if (!res.ok) {
      host.phase = 'lobby';
      S.error = t(res.code === 'too_few' || res.code === 'too_many' ? 'needTwo' : res.code === 'one_team' ? 'oneTeam' : 'e_brawl');
      sound.play('wrong');
      renderLobby();
    }
    hostSend();
    return;
  }
  const ids = chooseVerses(host.cfg);
  const ok = await loadVerses(ids);                // the host needs the words too
  host.starting = false;
  if (!S.room || !S.isHost || host.phase !== 'lobby') return;
  if (!ok) { S.error = t('e_verses'); sound.play('wrong'); renderLobby(); return; }
  host.ids = ids;
  host.r = 0;
  host.tt = [0, 0];
  for (const p of host.players.values()) { p.total = 0; }
  hostAsk();
}
function hostAsk() {
  host.phase = 'ask';
  host.ta = null;
  host.ends = deadline(host.cfg.t);
  for (const p of host.players.values()) { p.g = -1; p.s = 0; p.in = false; }
  clearTimeout(host.timer);
  if (host.ends) host.timer = setTimeout(hostReveal, LEAD_MS + host.cfg.t * 1000 + 1800);   // a little grace for slow connections
  hostSend();
}
function hostReveal() {
  if (host.phase !== 'ask') return;
  clearTimeout(host.timer);
  const truth = host.ids[host.r];
  for (const p of host.players.values()) {
    p.s = p.g >= 0 ? scoreFor(Math.abs(p.g - truth)) : 0;
    p.total += p.s;
  }
  // a team scores what its closest guess scored; nobody else on the team adds to it
  host.ta = host.mode === 'teams' ? [0, 1].map((k) => Math.max(0, ...[...host.players.values()].filter((p) => p.team === k).map((p) => p.s))) : null;
  if (host.ta) host.tt = host.tt.map((v, k) => v + host.ta[k]);
  host.phase = 'show';
  hostSend();
}
function hostNext() {
  if (!S.isHost || host.phase !== 'show') return;
  if (host.r + 1 >= host.ids.length) { host.phase = 'end'; hostSend(); return; }
  host.r += 1;
  hostAsk();
}
function hostToLobby() {
  if (!S.isHost) return;
  if (host.phase === 'brawl' && S.room) S.room.send('bw:stop');
  host.phase = 'lobby';
  host.ids = [];
  host.r = 0;
  host.ta = null;
  host.tt = [0, 0];
  for (const [id, p] of host.players) { p.total = 0; p.g = -1; p.s = 0; p.in = false; if (!p.on) host.players.delete(id); }
  hostSend();
}

// ---------- the keyboard ----------
// One listener for the whole game; nothing is added or taken away as rounds and games come and go.
// While a verse is being asked: Q, W and E are my three abilities and, in a fight with others, A, S and D the three
// for the opponents (keys.js; 1 to 6 still work as before). B, C and V open the choosers of books, chapters and
// verses (in one, the arrows walk the buttons, a number typed goes to it, Enter or Space chooses, Esc shuts it), the
// arrows walk the three keys and the punch, and Enter punches. Enter also moves on from an answer and starts a game;
// Esc goes back a screen. A key held down counts once: its repeats choose nothing and punch nothing.
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const el = e.target instanceof Element ? e.target : document.body;
  if (el.closest('.bar, .chat')) return;      // nor a key pressed in the room's chat: 1 to 6 and Enter are words there, not skills and punches
  if (el.closest('dialog')) return;      // nor one in a sheet of letter paper (papers.js): its Esc shuts the sheet only, and must not also go back a screen or arm leaving the room (2026-12-16)
  const typing = el.matches('input, textarea, select');
  const k = e.key;
  // Enter or Space held down on a key of the deck or of a chooser: the first press was the press. (Without this a
  // held Enter would choose a book, then the first chapter, then the first verse, then punch.)
  if (e.repeat && (k === 'Enter' || k === ' ') && el.closest('.pick, .chooser, .key-go, .skill')) { e.preventDefault(); return; }
  if (S.view === 'brawl') {
    if (k === 'Enter' && el.matches('button:not(.rod-nudge), a')) return;       // the button under the finger gets it
    if (brawl.key(e)) { e.preventDefault(); return; }
    if (k === 'Escape') { e.preventDefault(); askLeave(); }
    if (k === 'Enter' && !typing && $('#again')) { e.preventDefault(); $('#again').click(); }
    return;
  }
  if (S.view === 'play' && S.play) {
    const p = S.play;
    if (p.phase === 'ask') {
      // solo: 1, 2 and 3 are the skills (not while a chooser is up: a number typed there is a chapter or a verse)
      // (Q, W and E by where the keys are: they cast with a chooser up too, and the chooser stays as it was)
      const kind = S.mode === 'solo' ? skillOf(e) : null;
      if (kind) { e.preventDefault(); if (!e.repeat && SOLO_SKILLS.includes(kind)) soloSkill(kind); return; }
      if (S.mode === 'solo' && (k === '1' || k === '2' || k === '3') && !el.matches('input:not([type="range"]), textarea, select') && !(picker && picker.isOpen)) { e.preventDefault(); if (!e.repeat) soloSkill(SOLO_SKILLS[Number(k) - 1]); return; }
      if (picker && picker.key(e)) { e.preventDefault(); return; }
      // Enter is the punch (a key of the deck or the chooser that has the focus gets its own press instead)
      if (k === 'Enter') {
        if (el.closest('.pick, .chooser, #go')) return;
        e.preventDefault();
        const b = $('#go');
        if (b && !b.disabled && !e.repeat) { b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 90); b.click(); }
        return;
      }
      if (k === 'Escape') { e.preventDefault(); askLeave(); return; }
    } else if (p.phase === 'show') {
      if (k === 'Enter' && !el.matches('button, a')) { const b = $('#next'); if (b) { e.preventDefault(); b.click(); } return; }
      if (k === 'Escape') { e.preventDefault(); askLeave(); return; }
    } else if (k === 'Escape') { e.preventDefault(); askLeave(); }
    return;
  }
  if (k === 'Escape') {
    const back = $('#back');
    if (S.room) { e.preventDefault(); askLeave(); } else if (back) { e.preventDefault(); sound.play('back'); back.click(); }
    return;
  }
  if (k === 'Enter' && !typing && !el.matches('button, a')) {
    const go = $('#start') || $('#again') || $('#enter');
    if (go && !go.disabled) { e.preventDefault(); go.click(); }
    return;
  }
  // the two cards on the menu: the arrows move between them
  if (S.view === 'menu' && (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown')) {
    const cards = $$('.mode-card');
    const at = cards.indexOf(document.activeElement);
    const to = cards[at < 0 ? 0 : (at + (k === 'ArrowLeft' || k === 'ArrowUp' ? -1 : 1) + cards.length) % cards.length];
    if (to) { e.preventDefault(); to.focus(); sound.play('move'); }
  }
});

// ---------- start ----------
paintBar();
const hashRoom = () => (location.hash.match(/^#room-(\d{4})$/) || [])[1];
if (hashRoom()) { S.mode = 'brawl'; renderEntry(hashRoom()); } else { renderMenu(); if (hashDare()) renderDare(hashDare()); }
// a room link opened while the page is already showing: go to the join screen with the number filled in
window.addEventListener('hashchange', () => {
  const code = hashRoom();
  if (code && !S.room && (S.view === 'menu' || S.view === 'entry' || S.view === 'setup' || S.view === 'door')) { S.mode = 'brawl'; renderEntry(code); }
  // a challenge's link opened while the page is already showing
  const dare = hashDare();
  if (dare && !S.room && (S.view === 'menu' || S.view === 'setup' || S.view === 'final' || S.view === 'dare')) renderDare(dare);
});
window.addEventListener('pageshow', (e) => { if (e.persisted) { lang = getLang(); paintBar(); backdrop.paint(); pageBack.paint(); render(); } });
