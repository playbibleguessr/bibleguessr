// ---------- sharing a result (2026-12-16, the user's wish) ----------
// A key on the last screen of a game (solo and brawl) opens a sheet of letter paper with a picture of the result
// and the ways to pass it on:
//   分享      the phone's or the computer's own share sheet (navigator.share), with the picture where it can carry one
//   保存图片  the picture as a file (for the places with no web address to share to: WeChat, Instagram)
//   复制文字  the words and the game's address, on the clipboard
//   and a row of places by name, each a plain link to that place's own "share this" page, which opens in a new tab
//   with the words and the address filled in. No logos: names only.
//   微信 and Instagram (2026-12-17, the user's wish) have no such page: neither takes a picture or words from a web
//   address. Their two keys do what does reach them. On a phone, the phone's own share sheet is opened with the
//   picture, and the app is chosen there. On a computer the picture is saved as a file and the words are put on the
//   clipboard, and one line under the keys says so. Inside WeChat's own browser (which can do neither) the line
//   says to press and hold the picture. Nothing is sent to either company by this page.
// What goes out: the result (a score, a place, the four numbers) and the game's address. Never the player's name,
// and nothing leaves until the player presses one of the keys.
// The picture is put together here from pictures the game already has (the square, the ring, the big screen, the
// emblem, the player's own animal in what it wears), with the numbers set on the big screen's glass.

const SITE = 'https://bibleguessr.io';
const W = 1200, H = 630;
const PIX = '"Fusion Pixel 12px Proportional Simplified Chinese", "Jersey 10", "PingFang SC", "Microsoft YaHei", monospace';
const DISP = '"Jersey 10", "Fusion Pixel 12px Proportional Simplified Chinese", "PingFang SC", monospace';

const WORDS = {
  en: {
    title: 'Share your result', send: 'Share', save: 'Save picture', copy: 'Copy text', copied: 'Copied', close: 'Close',
    making: 'Making the picture…', failed: "The picture couldn't be made. The text can still be shared.",
    alt: 'A picture of the result',
    wx: 'WeChat', ig: 'Instagram', savedPic: 'Picture saved', andCopied: ' and text copied',
    wxGo: 'Open WeChat and send the picture to a friend, or post it to Moments.',
    igGo: 'Open Instagram and pick this picture for a post or a story.',
    wxHold: 'In WeChat, press and hold the picture above, then send it to a friend.',
    notYet: 'The picture is still being made. Try again in a moment.',
    daily: 'Daily Duel', t_daily: "I scored {score} out of {max} in today's Bible Guessr Daily Duel. Same five verses for everyone. Can you beat that?",
    solo: 'Solo', brawl: 'Brawl', teams: 'Team Duel', royale: 'Battle Royale', teamWon: 'Team won', teamLost: 'Team lost', verses: 'Verses', outOf: 'Out of', rank: 'Title', fighters: 'fighters',
    place: '#{a}', acc: 'Accuracy', sec: 'Avg. time', book: 'Correct books', exact: 'Correct verses', s: 's',
    tag: 'Read a verse. Guess where it is from.',
    t_solo: "I scored {score} out of {max} on Bible Guessr ({n} verses, solo). Read a verse, guess where it's from. Can you beat that?",
    t_brawl: "I finished #{a} of {b} in a Bible Guessr brawl with {acc}% accuracy. Read a verse, guess where it's from. Fancy a round?",
    t_royale: "I finished #{a} of {b} in a Bible Guessr battle royale with {acc}% accuracy. Read a verse, guess where it's from. Fancy a round?",
    t_teamWon: "My team won a Bible Guessr team duel, and I guessed with {acc}% accuracy. Read a verse, guess where it's from. Fancy a round?",
    t_teamLost: "My team lost a close Bible Guessr team duel; I guessed with {acc}% accuracy. Read a verse, guess where it's from. Fancy a round?",
  },
  zh: {
    title: '分享战绩', send: '分享', save: '保存图片', copy: '复制文字', copied: '已复制', close: '关闭',
    making: '正在做图…', failed: '图没做出来，文字还是可以分享。',
    alt: '这一局战绩的图',
    wx: '微信', ig: 'Instagram', savedPic: '图片已保存', andCopied: '，文字已复制',
    wxGo: '打开微信，把图片发给朋友或发到朋友圈。',
    igGo: '打开 Instagram，发帖或发限时动态时选这张图。',
    wxHold: '在微信里：长按上面的图片，就能发送给朋友。',
    notYet: '图片还在做，稍等一下再点。',
    daily: '每日挑战', t_daily: '今天的 Bible Guessr 每日挑战我拿了 {score} 分（满分 {max}）。每天所有人同样的五节经文，你能比我高吗？',
    solo: '单人', brawl: '大乱斗', teams: '队伍对决', royale: '大逃杀', teamWon: '我队获胜', teamLost: '我队惜败', verses: '题数', outOf: '满分', rank: '称号', fighters: '人',
    place: '第 {a} 名', acc: '准确率', sec: '平均用时', book: '猜对书卷', exact: '猜对经文', s: '秒',
    tag: '看一句经文，猜它的出处',
    t_solo: '我在 Bible Guessr 单人模式 {n} 题拿了 {score} 分（满分 {max}）。看一句经文猜出处，你能猜得更准吗？',
    t_brawl: '我在 Bible Guessr 大乱斗 {b} 人里拿了第 {a} 名，准确率 {acc}%。看一句经文猜出处，来打一场？',
    t_royale: '我在 Bible Guessr 大逃杀 {b} 人里拿了第 {a} 名，准确率 {acc}%。看一句经文猜出处，来打一场？',
    t_teamWon: '我们队在 Bible Guessr 队伍对决里赢了，我的准确率 {acc}%。看一句经文猜出处，来打一场？',
    t_teamLost: '我们队在 Bible Guessr 队伍对决里惜败，我的准确率 {acc}%。看一句经文猜出处，来打一场？',
  },
};
// the places, by name: how each one's "share this" page is addressed (t: the words, u: the game's address)
const PLACES = [
  { k: 'x', name: 'X', url: (t, u) => `https://twitter.com/intent/tweet?text=${t}&url=${u}` },
  { k: 'fb', name: 'Facebook', url: (t, u) => `https://www.facebook.com/sharer/sharer.php?u=${u}` },
  { k: 'wa', name: 'WhatsApp', url: (t, u) => `https://wa.me/?text=${t}%20${u}` },
  { k: 'tg', name: 'Telegram', url: (t, u) => `https://t.me/share/url?url=${u}&text=${t}` },
  { k: 'th', name: 'Threads', url: (t, u) => `https://www.threads.net/intent/post?text=${t}%20${u}` },
  { k: 'rd', name: 'Reddit', url: (t, u) => `https://www.reddit.com/submit?url=${u}&title=${t}` },
  { k: 'wb', name: '微博', url: (t, u) => `https://service.weibo.com/share/share.php?url=${u}&title=${t}` },
  { k: 'ln', name: 'LINE', url: (t, u) => `https://social-plugins.line.me/lineit/share?url=${u}&text=${t}` },
];

// the two apps with no "share this" page of their own (see the head of this file)
const APPS = ['wx', 'ig'];

const load = (src) => new Promise((done, fail) => { const im = new Image(); im.decoding = 'async'; im.onload = () => done(im); im.onerror = () => fail(new Error(`no picture: ${src}`)); im.src = src; });

// d: { mode: 'solo', an, wear, score, max, n, rank (words) } | { mode: 'brawl', an, wear, place, of, acc, sec, book, exact }
// picture(an, wear): resolves to { url, x, tall } : the animal's standing picture, where its middle is across, and how
// tall the animal itself is in it (both in the picture's own pixels; a dressed picture has room around the animal)
export function createShare({ host, lang, icon, sound = () => {}, toast = () => {}, fmt = (n) => String(n), picture }) {
  const w = (k, vars) => { let s = (WORDS[lang()] || WORDS.en)[k] ?? WORDS.en[k]; if (vars) for (const [a, b] of Object.entries(vars)) s = s.replace(`{${a}}`, String(b)); return s; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root) => root.querySelector(sel);
  let dlg = null;
  let data = null;
  let pic = null;        // { url, blob } once the picture is made; false if it could not be
  let turn = 0;
  let note = '';         // the line under the places, once WeChat's or Instagram's key has been pressed

  const textOf = (d) => (d.mode === 'daily' ? w('t_daily', { score: fmt(d.score), max: fmt(d.max) }) : d.mode === 'brawl'
    ? w(d.kind === 'teams' ? (d.won ? 't_teamWon' : 't_teamLost') : d.kind === 'royale' ? 't_royale' : 't_brawl', { a: d.place, b: d.of, acc: d.acc })
    : w('t_solo', { score: fmt(d.score), max: fmt(d.max), n: d.n }));

  // ---------- the picture ----------
  // words with a hard dark edge under them, the way the game's own signs are lettered
  function say(g, text, x, y, { font, fill = '#FBF1D2', shade = '#141C28', drop = 3, align = 'center', max = 0 }) {
    g.font = font;
    g.textAlign = align;
    g.textBaseline = 'alphabetic';
    const fit = max || undefined;
    if (drop) { g.fillStyle = shade; g.fillText(text, x + drop, y + drop, fit); }
    g.fillStyle = fill;
    g.fillText(text, x, y, fit);
  }
  // the big screen's case (img/jumbo.png, cut in nine as skin.css cuts it, 85 98 95 95: the brass corners, the two
  // runs of bulbs, the steel sides) around a glass gw x gh
  function screen(g, im, x, y, gw, gh, k) {
    const T = 85, R = 98, B = 95, L = 95, sw = im.width, sh = im.height;
    const l = Math.round(L * k), r = Math.round(R * k), t = Math.round(T * k), b = Math.round(B * k);
    const mw = sw - L - R, mh = sh - T - B;
    const n = Math.max(1, Math.round(gw / (mw * k)));      // the run of bulbs repeats whole
    g.drawImage(im, L, T, mw, mh, x + l, y + t, gw, gh);                                   // the glass
    for (let i = 0; i < n; i += 1) {
      const dx = x + l + Math.round((gw * i) / n), dw = Math.round((gw * (i + 1)) / n) - Math.round((gw * i) / n);
      g.drawImage(im, L, 0, mw, T, dx, y, dw, t);
      g.drawImage(im, L, sh - B, mw, B, dx, y + t + gh, dw, b);
    }
    g.drawImage(im, 0, T, L, mh, x, y + t, l, gh);
    g.drawImage(im, sw - R, T, R, mh, x + l + gw, y + t, r, gh);
    g.drawImage(im, 0, 0, L, T, x, y, l, t);
    g.drawImage(im, sw - R, 0, R, T, x + l + gw, y, r, t);
    g.drawImage(im, 0, sh - B, L, B, x, y + t + gh, l, b);
    g.drawImage(im, sw - R, sh - B, R, B, x + l + gw, y + t + gh, r, b);
    return { x: x + l, y: y + t, w: gw, h: gh };
  }
  async function make(d) {
    const me = await picture(d.an, d.wear);
    const [bg, ring, jumbo, emblem, body] = await Promise.all([
      load('/img/square.png?v=5'), load('/img/ring.png?v=4'), load('/img/jumbo.png?v=4'), load('/img/emblem.png?v=4'), load(me.url),
    ]);
    // the two pixel faces, with the very letters that will be set (the Chinese face comes in pieces)
    const cells = d.mode === 'brawl' || d.mode === 'daily'
      ? [[w('acc'), `${d.acc}%`], [w('sec'), Number.isFinite(d.sec) ? `${d.sec.toFixed(1)} ${w('s')}` : '–'], [w('book'), String(d.book)], [w('exact'), String(d.exact)]]
      : [[w('verses'), String(d.n)], [w('outOf'), fmt(d.max)], [w('rank'), d.rank]];
    const head = d.mode === 'daily' ? `${w('daily')}  ${d.day || ''}` : d.mode === 'brawl' ? `${w(d.kind === 'teams' ? 'teams' : d.kind === 'royale' ? 'royale' : 'brawl')}  ${d.of} ${w('fighters')}` : w('solo');
    const big = d.mode === 'daily' ? fmt(d.score) : d.mode === 'brawl' ? (d.kind === 'teams' ? w(d.won ? 'teamWon' : 'teamLost') : w('place', { a: d.place })) : fmt(d.score);
    const all = [head, big, w('tag'), ...cells.flat()].join('');
    if (document.fonts && document.fonts.load) {
      await Promise.race([
        Promise.all([document.fonts.load(`40px ${DISP}`, `BIBLE GUESSR bibleguessr.io 0123456789#%,.${all}`), document.fonts.load(`40px ${PIX}`, all)]).catch(() => {}),
        new Promise((r) => setTimeout(r, 2500)),
      ]);
    }
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    // the square, covering; then the end of the afternoon drawn down a little so the screen and the words stand out
    const s = Math.max(W / bg.width, H / bg.height);
    g.drawImage(bg, Math.round((W - bg.width * s) / 2), Math.round(H - bg.height * s), Math.round(bg.width * s), Math.round(bg.height * s));
    g.fillStyle = 'rgba(20, 28, 40, 0.34)';
    g.fillRect(0, 0, W, H);
    // the big screen, hung behind the ring
    const k = 0.8;
    const glass = screen(g, jumbo, 446, 22, 576, 252, k);
    const cx = glass.x + glass.w / 2;
    say(g, head, cx, glass.y + 40, { font: `32px ${PIX}`, fill: '#C9D6E2', shade: '#0C121B', drop: 2, max: glass.w - 40 });
    say(g, big, cx, glass.y + 148, { font: `128px ${DISP}`, fill: '#F6C544', shade: '#6E4310', drop: 5, max: glass.w - 40 });
    const cw = glass.w / cells.length;
    // one size for all the labels: the longest decides it, so none is squeezed beside the others
    g.font = `22px ${PIX}`;
    const widest = Math.max(1, ...cells.map(([label]) => g.measureText(label).width));
    const lf = Math.max(14, Math.min(22, Math.floor(22 * (cw - 14) / widest)));
    cells.forEach(([label, value], i) => {
      const x = glass.x + cw * (i + 0.5);
      say(g, label, x, glass.y + 190, { font: `${lf}px ${PIX}`, fill: '#8FA5BA', shade: '#0C121B', drop: 2, max: cw - 14 });
      say(g, value, x, glass.y + 234, { font: `${/[^\x00-\x7F]/.test(value) ? 30 : 42}px ${DISP}`, fill: '#FBF1D2', shade: '#0C121B', drop: 2, max: cw - 14 });
    });
    // the ring, and my animal on its canvas
    const rs = 0.6, rw = Math.round(ring.width * rs), rh = Math.round(ring.height * rs);
    const rx = -30, ry = H - rh + 62;
    g.drawImage(ring, rx, ry, rw, rh);
    const feet = ry + Math.round(rh * 0.6), mid = rx + Math.round(rw * 0.47);
    const fs = 300 / me.tall;      // the animal itself 300 high, whatever room its picture keeps for a hat or a cape
    const bw = Math.round(body.width * fs), bh = Math.round(body.height * fs);
    g.fillStyle = 'rgba(20, 28, 40, 0.3)';                                                  // its shadow on the canvas
    g.fillRect(mid - 84, feet - 8, 168, 14);
    g.drawImage(body, mid - Math.round(me.x * fs), feet - bh, bw, bh);
    // the name of the game over the animal, and where to find it under the screen
    g.drawImage(emblem, 34, 28, 68, Math.round((68 * emblem.height) / emblem.width));
    say(g, 'BIBLE GUESSR', 116, 82, { font: `64px ${DISP}`, fill: '#F6C544', shade: '#141C28', drop: 4, align: 'left' });
    say(g, w('tag'), W - 46, 512, { font: `26px ${PIX}`, fill: '#FBF1D2', drop: 3, align: 'right', max: 500 });
    say(g, 'bibleguessr.io', W - 46, 584, { font: `64px ${DISP}`, fill: '#F6C544', drop: 4, align: 'right' });
    const blob = await new Promise((done) => c.toBlob(done, 'image/png'));
    if (!blob) throw new Error('no picture');
    return { blob, url: URL.createObjectURL(blob) };
  }

  // ---------- the sheet ----------
  function paint() {
    if (!dlg || !data) return;
    const text = textOf(data);
    const t = encodeURIComponent(text), u = encodeURIComponent(SITE);
    const first = lang() === 'zh' ? ['wb'] : [];
    const places = [...PLACES].sort((a, b) => Number(first.includes(b.k)) - Number(first.includes(a.k)));
    $('.paper-title', dlg).textContent = w('title');
    $('.paper-x', dlg).setAttribute('aria-label', w('close'));
    $('.paper-body', dlg).innerHTML = `
      <div class="share">
        <div class="share-pic${pic ? '' : ' wait'}">${pic ? `<img src="${pic.url}" width="${W}" height="${H}" alt="${esc(w('alt'))}" draggable="false">` : `<span>${esc(w(pic === false ? 'failed' : 'making'))}</span>`}</div>
        <p class="share-text" id="share-text">${esc(text)} <span translate="no">${SITE.replace('https://', '')}</span></p>
        <div class="share-keys">
          ${navigator.share ? `<button class="btn small gold" type="button" data-do="send">${esc(w('send'))}</button>` : ''}
          ${pic ? `<a class="btn small" data-do="save" href="${pic.url}" download="bible-guessr.png">${esc(w('save'))}</a>` : ''}
          <button class="btn small alt" type="button" data-do="copy">${icon('copy', 18)}<span>${esc(w('copy'))}</span></button>
        </div>
        <div class="share-to">${(lang() === 'zh' ? APPS : [...APPS].reverse()).map((k) => `<button type="button" data-app="${k}" translate="no">${esc(w(k))}</button>`).join('')}${places.map((p) => `<a href="${esc(p.url(t, u))}" target="_blank" rel="noopener noreferrer" translate="no">${esc(p.name)}</a>`).join('')}</div>
        <p class="share-note" id="share-note" role="status"${note ? '' : ' hidden'}>${esc(note)}</p>
      </div>`;
    for (const b of dlg.querySelectorAll('[data-app]')) b.addEventListener('click', () => toApp(b.dataset.app, text));
    const send = $('[data-do="send"]', dlg);
    if (send) send.addEventListener('click', async () => {
      const out = { text, url: SITE };
      try {
        if (pic && pic.blob && typeof File === 'function') {
          const files = [new File([pic.blob], 'bible-guessr.png', { type: 'image/png' })];
          if (navigator.canShare && navigator.canShare({ files })) out.files = files;
        }
        await navigator.share(out);
      } catch { /* the player shut the share sheet, or this browser will not share: the other keys are still here */ }
    });
    $('[data-do="copy"]', dlg).addEventListener('click', async (e) => {
      const b = e.currentTarget;
      try { await navigator.clipboard.writeText(`${text} ${SITE}`); sound('select'); $('span', b).textContent = w('copied'); toast(w('copied')); }
      catch { const r = document.createRange(); r.selectNodeContents($('#share-text', dlg)); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }      // the clipboard is not allowed here: the words are marked, to be copied by hand
    });
  }
  // WeChat's key and Instagram's: see the head of this file
  async function toApp(k, text) {
    const say = (line) => { note = line; const el = dlg && $('#share-note', dlg); if (el) { el.textContent = line; el.hidden = !line; } };
    if (!dlg) return;
    if (/MicroMessenger/i.test(navigator.userAgent)) { sound('select'); say(w('wxHold')); return; }
    if (!pic) { say(w(pic === false ? 'failed' : 'notYet')); return; }
    sound('select');
    // a phone: its own share sheet carries the picture to the app
    const phone = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (phone && navigator.share && pic.blob && typeof File === 'function') {
      try {
        const files = [new File([pic.blob], 'bible-guessr.png', { type: 'image/png' })];
        if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, text: `${text} ${SITE}` }); return; }
      } catch (e) { if (e && e.name === 'AbortError') return; /* this browser will not share a file: the picture is saved instead */ }
    }
    if (!dlg || !pic) return;
    // otherwise: the picture as a file and the words on the clipboard, to be taken to the app by hand
    const a = document.createElement('a');
    a.href = pic.url; a.download = 'bible-guessr.png';
    document.body.append(a); a.click(); a.remove();
    let copied = false;
    try { await navigator.clipboard.writeText(`${text} ${SITE}`); copied = true; } catch { /* the clipboard is not allowed here: the line says only what was done */ }
    const stop = lang() === 'zh' ? '。' : '. ';
    say(`${w('savedPic')}${copied ? w('andCopied') : ''}${stop}${w(k === 'wx' ? 'wxGo' : 'igGo')}`);
  }
  function drop() { if (pic && pic.url) URL.revokeObjectURL(pic.url); pic = null; }
  function close() {
    turn += 1;
    const d = dlg;
    dlg = null;
    data = null;
    if (d) { if (d.open) d.close(); d.remove(); }
    drop();
  }
  function show(d) {
    close();
    data = d;
    note = '';
    const mine = (turn += 1);
    dlg = document.createElement('dialog');
    dlg.className = 'paper paper-share';
    dlg.setAttribute('aria-labelledby', 'share-title');
    dlg.innerHTML = `<div class="paper-in"><div class="paper-head"><h2 class="paper-title" id="share-title"></h2><button class="paper-x" type="button">${icon('cross', 18)}</button></div><div class="paper-body"></div></div>`;
    host().append(dlg);
    paint();
    $('.paper-x', dlg).addEventListener('click', () => { sound('back'); close(); });
    const el = dlg;
    dlg.addEventListener('close', () => { if (dlg === el) close(); });
    dlg.addEventListener('pointerdown', (e) => { if (e.target === el) { sound('back'); close(); } });
    dlg.showModal();
    sound('select');
    make(d).then((p) => { if (turn === mine) { pic = p; paint(); } else URL.revokeObjectURL(p.url); }, (err) => { console.error(err); if (turn === mine) { pic = false; paint(); } });
  }

  return {
    show,
    close,
    isOpen: () => !!dlg,
    word: (k) => w(k),
    // the language changed: the sheet is written again and the picture made again in the new words
    refresh() {
      if (!dlg || !data) return;
      const d = data, mine = (turn += 1);
      note = '';
      drop();
      paint();
      make(d).then((p) => { if (turn === mine) { pic = p; paint(); } else URL.revokeObjectURL(p.url); }, () => { if (turn === mine) { pic = false; paint(); } });
    },
    _test: { textOf, PLACES, APPS, SITE },
  };
}
