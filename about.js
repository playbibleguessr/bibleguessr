// The About page (2026-12-26): /about in English, /about/zh in Chinese. A plain page of words, for people who arrive
// from a search and for the search engines themselves: the game is drawn by script, so without this page there is
// little on the site that says in sentences what BibleGuessr is. It is an ordinary page that anyone can open (the
// menu links to it), never text shown only to a crawler.
//
// The questions and answers are not written twice: they are read from public/bible/faq.js, the same list the game
// shows on its FAQ sheet, so a change there changes this page at the next start. Each language has its own address
// (with hreflang lines pointing at each other), and the page needs no script.
const fs = require('fs');
const path = require('path');

const SITE = 'https://bibleguessr.io';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// for a <script type="application/ld+json">: the text must not be able to close the tag
const ld = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

// faq.js is written for the browser (export const FAQ = {...}); read here as the same object
function readFaq(publicDir) {
  const src = fs.readFileSync(path.join(publicDir, 'bible', 'faq.js'), 'utf8');
  const at = src.indexOf('export const FAQ =');
  if (at < 0) throw new Error('faq.js: no FAQ');
  return new Function(`${src.slice(0, at)}return ${src.slice(at + 'export const FAQ ='.length)}`)();
}

const WORDS = {
  en: {
    lang: 'en', path: '/about', home: '‹ BibleGuessr',
    title: 'About BibleGuessr - How to play the Bible verse guessing game',
    desc: 'What BibleGuessr is and how to play: read a Bible verse and guess its book, chapter and verse. A guide to Daily Duel, Solo, Multiplayer rooms and Champion’s Road.',
    h1: 'About BibleGuessr',
    lead: 'BibleGuessr is a free online Bible trivia game. Each round shows you a verse, and you guess where it comes from: the book, the chapter and the verse. The closer your guess, the harder your punch lands.',
    play: 'Play BibleGuessr',
    parts: [
      ['How it works', ['Each round, a Bible verse appears on the verse board above the ring. Pick its book, chapter and verse with the three buttons, then press Punch. An exact match earns full points. The further off your guess, counted in verses through the whole Bible, the fewer points you earn. All 31,102 verses of the Bible are in the game.']],
      ['Game modes', [[
        ['Daily Duel', 'the same five verses for every player each day, played one-on-one against a CPU fighter, with a daily leaderboard. No account needed.'],
        ['Solo', 'a match against a CPU fighter at one of three strengths, on the books and verse difficulty you choose.'],
        ['Multiplayer', 'real-time rooms for 2 to 8 players, with three modes: Brawl, Team Duel and Battle Royale.'],
        ['Champion’s Road', '16 animal boxers, each stronger than the last, each testing you on the books it knows best.'],
      ]]],
      ['Translations and languages', ['BibleGuessr is available in English and Chinese, and you can switch languages at any time. English uses the Berean Standard Bible (BSB), and Chinese uses the Chinese Union Version (和合本). Both are in the public domain.']],
      ['Free, with no ads', ['BibleGuessr is free to play, shows no ads and uses no tracking tools. The coins that buy outfits for your animal are earned by playing and cannot be bought with money.']],
      ['Who makes it', ['BibleGuessr is made and run by one person. Suggestions, bug reports and corrections are welcome at <a href="mailto:playbibleguessr@gmail.com">playbibleguessr@gmail.com</a>.']],
    ],
    faq: 'Frequently asked questions',
    foot: [['Privacy', '/privacy'], ['Terms', '/terms']],
  },
  zh: {
    lang: 'zh-Hans', path: '/about/zh', home: '‹ BibleGuessr',
    title: '关于 BibleGuessr - 猜圣经经文的在线游戏与玩法介绍',
    desc: 'BibleGuessr 是什么、怎么玩：阅读一节圣经经文，猜出它所在的书卷、章和节。介绍每日挑战、单人模式、多人房间和冠军之路。',
    h1: '关于 BibleGuessr',
    lead: 'BibleGuessr 是一款免费的在线圣经问答游戏。每回合给出一节经文，由你猜出它的出处：书卷、章和节。猜得越准，拳头越狠。',
    play: '开始游玩 BibleGuessr',
    parts: [
      ['如何游玩', ['每回合，擂台上方的经文板上会出现一节圣经经文。用三个按键选出书卷、章和节，再按「出拳」。猜中正确经文得满分；相差越远（按整本圣经的顺序计算相差的节数），得分越低。整本圣经的 31,102 节经文全部收录在游戏中。']],
      ['游戏模式', [[
        ['每日挑战', '每天所有玩家挑战相同的 5 节经文，与一名电脑对手一对一对战，设有当天的排行榜。无需登录即可游玩。'],
        ['单人模式', '与电脑对手对战，电脑有三档强度，书卷范围和经文难度可自行选择。'],
        ['多人模式', '2 到 8 名玩家的实时房间，共三种玩法：大乱斗、队伍对决、大逃杀。'],
        ['冠军之路', '依次挑战 16 位动物拳手，他们一位比一位强，每位只考自己擅长的几卷书。'],
      ]]],
      ['译本和语言', ['游戏提供中文和英文，可随时切换。中文使用和合本，英文使用 Berean Standard Bible（BSB）。两个译本均属公共领域。']],
      ['免费，无广告', ['BibleGuessr 免费游玩，没有广告，也不使用追踪工具。为小动物购买套装所用的金币只能通过游戏获得，无法用钱购买。']],
      ['制作者', ['BibleGuessr 由个人制作和运营。如有建议、发现问题或经文有误，欢迎写信至 <a href="mailto:playbibleguessr@gmail.com">playbibleguessr@gmail.com</a>。']],
    ],
    faq: '常见问题',
    foot: [['隐私', '/privacy'], ['条款', '/terms']],
  },
};

function page(k, faq) {
  const W = WORDS[k];
  const sep = k === 'zh' ? '：' : ': ';
  const parts = W.parts.map(([h, body]) => `<h2>${esc(h)}</h2>\n${body.map((b) => (Array.isArray(b)
    ? `<ul>\n${b.map(([name, text]) => `  <li><strong>${esc(name)}</strong>${sep}${esc(text)}</li>`).join('\n')}\n</ul>`
    : `<p>${b}</p>`)).join('\n')}`).join('\n\n');
  const qa = faq.map(([q, a]) => `<h3>${esc(q)}</h3>\n<p>${esc(a)}</p>`).join('\n');
  const data = [
    { '@context': 'https://schema.org', '@type': 'AboutPage', name: W.h1, url: SITE + W.path, inLanguage: W.lang, description: W.desc,
      isPartOf: { '@type': 'WebSite', name: 'BibleGuessr', url: `${SITE}/` },
      about: { '@type': 'VideoGame', name: 'BibleGuessr', alternateName: 'Bible Guessr', url: `${SITE}/`, description: W.lead, genre: ['Trivia', 'Quiz'], inLanguage: ['en', 'zh-Hans'], offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } } },
    { '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: W.lang, mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ];
  return `<!doctype html>
<html lang="${W.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(W.title)}</title>
<meta name="description" content="${esc(W.desc)}">
<link rel="canonical" href="${SITE}${W.path}">
<link rel="alternate" hreflang="en" href="${SITE}/about">
<link rel="alternate" hreflang="zh-Hans" href="${SITE}/about/zh">
<link rel="alternate" hreflang="x-default" href="${SITE}/about">
<meta property="og:type" content="website">
<meta property="og:site_name" content="BibleGuessr">
<meta property="og:title" content="${esc(W.title)}">
<meta property="og:description" content="${esc(W.desc)}">
<meta property="og:url" content="${SITE}${W.path}">
<meta property="og:image" content="${SITE}/img/share.jpg">
<meta name="twitter:card" content="summary_large_image">
${data.map((d) => `<script type="application/ld+json">${ld(d)}</script>`).join('\n')}
<link rel="icon" type="image/png" href="/img/icon-64.png?v=3">
<link rel="stylesheet" href="/legal/legal.css">
</head>
<body>
<div class="top">
  <a class="home" href="/">${esc(W.home)}</a>
  <div class="langs" role="group" aria-label="Language"><a href="/about" hreflang="en"${k === 'en' ? ' aria-current="page"' : ''}>EN</a><a href="/about/zh" hreflang="zh-Hans"${k === 'zh' ? ' aria-current="page"' : ''}>中文</a></div>
</div>

<main class="sheet">
<article>
<h1>${esc(W.h1)}</h1>
<p class="lead">${esc(W.lead)}</p>
<p><a class="play" href="/">${esc(W.play)}</a></p>

${parts}

<h2>${esc(W.faq)}</h2>
${qa}

<p><a class="play" href="/">${esc(W.play)}</a></p>
<p class="other">${W.foot.map(([name, href]) => `<a href="${href}">${esc(name)}</a>`).join(' · ')}</p>
</article>
</main>
</body>
</html>
`;
}

// pages(publicDir) -> { '/about': html, '/about/zh': html }; made once, when the server starts
function createAbout(publicDir) {
  const faq = readFaq(publicDir);
  return { '/about': page('en', faq.en), '/about/zh': page('zh', faq.zh) };
}

module.exports = { createAbout };
