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
    desc: 'What BibleGuessr is and how to play it: read a Bible verse and guess its book, chapter and verse. The Daily Duel, solo, multiplayer rooms and the Champion’s Road, explained.',
    h1: 'About BibleGuessr',
    lead: 'BibleGuessr is a free online Bible trivia game. You are shown a verse and guess where it is from: the book, the chapter and the verse. The closer your guess, the harder your punch lands.',
    play: 'Play BibleGuessr',
    parts: [
      ['How it works', ['Each round a verse from the Bible appears on the big screen of a boxing hall. You pick its book, chapter and verse with three keys and press Punch. The exact verse scores full marks; the further off you are, counted in verses through the whole Bible, the less you score. All 31,102 verses of the Bible are in the game.']],
      ['Ways to play', [[
        ['Daily Duel', 'the same five verses for everyone each day, fought one-on-one against a computer animal, with a daily leaderboard. No account is needed.'],
        ['Solo', 'a fight against the computer at three strengths, on the books and the difficulty you choose.'],
        ['Multiplayer', 'rooms for 2 to 8 players in real time, in three modes: Brawl, Team Duel and Battle Royale.'],
        ['Champion’s Road', 'sixteen animal boxers, each stronger than the last, each quizzing you on the books it knows best.'],
      ]]],
      ['Translations and languages', ['The game can be played in English and in Chinese, and you can switch at any time. English uses the Berean Standard Bible (BSB) and Chinese the Chinese Union Version (和合本). Both are in the public domain.']],
      ['Free, with no ads', ['BibleGuessr costs nothing to play, shows no ads and uses no tracking tools. The coins that dress up your animal are earned by playing and are never sold.']],
      ['Who makes it', ['BibleGuessr is made and run by one person. Ideas, bug reports and corrections are welcome at <a href="mailto:playbibleguessr@gmail.com">playbibleguessr@gmail.com</a>.']],
    ],
    faq: 'Questions and answers',
    foot: [['Privacy', '/privacy'], ['Terms', '/terms']],
  },
  zh: {
    lang: 'zh-Hans', path: '/about/zh', home: '‹ BibleGuessr',
    title: '关于 BibleGuessr - 猜圣经经文的在线游戏怎么玩',
    desc: 'BibleGuessr 是什么、怎么玩：看一节圣经经文，猜出它在哪卷书、第几章、第几节。每日挑战、单人、多人房间和冠军之路的介绍。',
    h1: '关于 BibleGuessr',
    lead: 'BibleGuessr 是一个免费的在线圣经问答游戏。屏幕上出一节经文，你来猜它出自哪里：哪卷书、第几章、第几节。猜得越准，拳头越狠。',
    play: '开始玩 BibleGuessr',
    parts: [
      ['怎么玩', ['每一回合，拳击馆的大屏幕上出一节圣经经文。你用三个键选出书卷、章和节，再按「出拳」。猜中那一节拿满分；离得越远（按整本圣经的顺序数差几节），分数越少。整本圣经的 31,102 节经文都在游戏里。']],
      ['有哪些玩法', [[
        ['每日挑战', '每天所有人打同样的五节经文，和一只电脑小动物一对一，有当天的排行榜。不用登录就能玩。'],
        ['单人', '和电脑对打，电脑有三档强度，书卷范围和经文难度自己选。'],
        ['多人模式', '2 到 8 个人的实时房间，三种玩法：大乱斗、队伍对决、大逃杀。'],
        ['冠军之路', '一路挑战 16 位动物拳手，一个比一个强，每位只考自己擅长的那几卷书。'],
      ]]],
      ['译本和语言', ['游戏有中文和英文，随时可以切换。中文用和合本，英文用 Berean Standard Bible（BSB）。两个译本都属于公共领域。']],
      ['免费，没有广告', ['BibleGuessr 不花钱，不放广告，也不用追踪工具。给小动物换衣服用的金币只能靠玩游戏得到，不能用钱买。']],
      ['谁做的', ['BibleGuessr 由个人制作和运营。有建议、发现问题或经文有误，欢迎写信到 <a href="mailto:playbibleguessr@gmail.com">playbibleguessr@gmail.com</a>。']],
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
