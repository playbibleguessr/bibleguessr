// ---------- the papers that open from the main menu (2026-12-15) ----------
// Three sheets of letter paper, each opened as a modal <dialog> over the hall:
//   faq   the common questions (faq.js)
//   mail  a letter to the people who make the game: POST /bible/mail (the server's mailbox.js sends it on by email)
//   give  support us: a few words and a key that leaves for the payment page (GET /bible/links says where; with
//         no address set on the server there is no link and no key)
// The questions open from the line of small print under the hall (app.js); the letter and support us from two keys
// in the bar, beside the language and the sound (app.js: paintReach). The mailbox, board and jar pictures that stood in the
// square for a day were taken off at the user's word (2026-12-15). Esc, the ✕ or a click outside the sheet closes one. Whatever is typed in
// the letter is kept if the language is switched while it is open (refresh) or the sheet is closed by mistake.

import { FAQ } from '/bible/faq.js';

const WORDS = {
  en: {
    faq: 'Questions', mail: 'Write to us', give: 'Support us', close: 'Close', privacy: 'Privacy', terms: 'Terms',
    m_ph: 'An idea, a bug, or anything you want to tell us', m_reply: 'Want a reply? Your email (optional)',
    m_note: 'Please leave out your real name, phone number or address.', m_send: 'Send',
    m_sent: 'Sent. Thank you!', m_again: 'Write another',
    m_short: 'Write a little more first', m_bad: "That email address doesn't look right", m_busy: 'Too many letters at once. Try again in a few minutes.',
    m_fail: "It didn't go through. Try again in a moment.",
    g_text: "Bible Guessr is free and has no ads. Servers and Bible licences cost money, so if you enjoy the game, you can help with the bills.",
    g_go: 'Support on the payment page', g_note: 'A support payment is a voluntary gift, not a purchase, and is not tax-deductible.',
    f_more: 'How we handle information and the rules for playing:',
  },
  zh: {
    faq: '常见问题', mail: '写信给我们', give: '支持我们', close: '关闭', privacy: '隐私政策', terms: '服务条款',
    m_ph: '建议、发现的问题，或者想对我们说的话', m_reply: '想要回复？留个邮箱（可以不填）',
    m_note: '请不要写真实姓名、电话或住址。', m_send: '寄出',
    m_sent: '寄出了，谢谢你！', m_again: '再写一封',
    m_short: '再多写几个字吧', m_bad: '这个邮箱好像不对', m_busy: '寄得太快了，过几分钟再试',
    m_fail: '没寄出去，过一会儿再试',
    g_text: 'Bible Guessr 免费、没有广告。服务器和经文授权都要花钱，如果你喜欢这个游戏，可以帮我们分担一点。',
    g_go: '去付款页面支持', g_note: '支持是自愿的赠与，不是购买，也不能抵税。',
    f_more: '我们怎么处理信息，以及一起玩的规矩：',
  },
};
const MAX_TEXT = 1000;

export function createPapers({ host, lang, icon, sound = () => {} }) {
  const w = (k) => (WORDS[lang()] || WORDS.en)[k] ?? WORDS.en[k];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let open = null;                // which sheet is up
  let dlg = null;
  let draft = { text: '', reply: '' };
  let sent = false;               // the letter just went: the sheet says thank you until it is closed
  let give = undefined;           // the tip jar's address: undefined until asked, null for none
  let asking = null;

  // where the tip jar leads (asked once; nothing is shown for it until the answer is in)
  function links() {
    if (give !== undefined) return Promise.resolve(give);
    if (!asking) asking = fetch('/bible/links', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})).then((d) => {
      give = typeof d.give === 'string' && /^https:\/\//.test(d.give) ? d.give : null;
      return give;
    });
    return asking;
  }

  const legal = () => `<p class="paper-small">${esc(w('f_more'))} <a href="/privacy" target="_blank" rel="noopener">${esc(w('privacy'))}</a><span class="paper-gap"></span><a href="/terms" target="_blank" rel="noopener">${esc(w('terms'))}</a></p>`;

  function faqHTML() {
    const list = FAQ[lang()] || FAQ.en;
    return `<div class="faq">${list.map(([q, a], k) => `<details class="faq-q"${k === 0 ? ' open' : ''}><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>${legal()}`;
  }
  function mailHTML() {
    if (sent) return `<div class="mail-done" role="status"><img class="mail-env" src="/img/envelope.png?v=1" alt="" width="314" height="197" draggable="false"><p>${esc(w('m_sent'))}</p><button class="btn small" type="button" id="mail-again">${esc(w('m_again'))}</button></div>`;
    return `<form class="mail-form" id="mail-form" novalidate>
        <label class="paper-sr" for="mail-text">${esc(w('mail'))}</label>
        <textarea id="mail-text" name="text" rows="6" maxlength="${MAX_TEXT}" placeholder="${esc(w('m_ph'))}">${esc(draft.text)}</textarea>
        <p class="mail-count" aria-hidden="true"><span id="mail-n">${[...draft.text].length}</span>/${MAX_TEXT}</p>
        <label class="mail-reply-l" for="mail-reply">${esc(w('m_reply'))}</label>
        <input id="mail-reply" name="reply" type="email" inputmode="email" autocomplete="email" maxlength="120" value="${esc(draft.reply)}">
        <div class="paper-trap" aria-hidden="true"><label for="mail-web">Website</label><input id="mail-web" name="website" type="text" tabindex="-1" autocomplete="off"></div>
        <p class="paper-small">${esc(w('m_note'))}</p>
        <div class="mail-go"><p class="mail-say" id="mail-say" role="status"></p><button class="btn" type="submit" id="mail-send">${esc(w('m_send'))}</button></div>
      </form>${legal()}`;
  }
  function giveHTML() {
    if (!give) return '';
    return `<div class="give"><p>${esc(w('g_text'))}</p><a class="btn" href="${esc(give)}" target="_blank" rel="noopener noreferrer">${icon('heart', 18)}<span>${esc(w('g_go'))}</span></a><p class="paper-small">${esc(w('g_note'))} <a href="/terms" target="_blank" rel="noopener">${esc(w('terms'))}</a></p></div>`;
  }

  function paint() {
    if (!dlg) return;
    $('.paper-title', dlg).textContent = w(open);
    $('.paper-x', dlg).setAttribute('aria-label', w('close'));
    const body = $('.paper-body', dlg);
    body.innerHTML = open === 'faq' ? faqHTML() : open === 'mail' ? mailHTML() : giveHTML();
    body.lang = lang() === 'zh' ? 'zh-Hans' : 'en';
    if (open === 'mail') wireMail();
    const again = $('#mail-again', dlg);
    if (again) again.addEventListener('click', () => { sent = false; paint(); $('#mail-text', dlg)?.focus(); });
  }

  function wireMail() {
    const form = $('#mail-form', dlg);
    if (!form) return;
    const text = $('#mail-text', form), reply = $('#mail-reply', form), say = $('#mail-say', form), n = $('#mail-n', form), btn = $('#mail-send', form);
    const tell = (k, bad = true) => { say.textContent = k ? w(k) : ''; say.classList.toggle('bad', bad); };
    text.addEventListener('input', () => { draft.text = text.value; n.textContent = String([...text.value].length); tell(''); });
    reply.addEventListener('input', () => { draft.reply = reply.value; tell(''); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { text: text.value.trim(), reply: reply.value.trim(), lang: lang(), website: $('#mail-web', form).value };
      if ([...body.text].length < 2) { tell('m_short'); text.focus(); return; }
      if (body.reply && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.reply)) { tell('m_bad'); reply.focus(); return; }
      btn.disabled = true;
      tell('');
      let res = null;
      try {
        res = await fetch('/bible/mail', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      } catch { /* no network */ }
      if (!dlg || open !== 'mail') return;
      btn.disabled = false;
      const d = res ? await res.json().catch(() => ({})) : {};
      if (res && res.ok && d.ok) {
        draft = { text: '', reply: '' };
        sent = true;
        sound('select');
        paint();
        $('#mail-again', dlg)?.focus();
        return;
      }
      tell(d.error === 'text' ? 'm_short' : d.error === 'reply' ? 'm_bad' : d.error === 'busy' ? 'm_busy' : 'm_fail');
    });
  }

  function close() {
    if (!dlg) return;
    const d = dlg;
    dlg = null;
    open = null;
    sent = false;
    if (d.open) d.close();
    d.remove();
  }

  // kind: 'faq' | 'mail' | 'give'
  async function show(kind) {
    if (kind === 'give' && !(await links())) return;
    if (dlg && open === kind) return;
    close();
    open = kind;
    dlg = document.createElement('dialog');
    dlg.className = `paper paper-${kind}`;
    dlg.setAttribute('aria-labelledby', 'paper-title');
    dlg.innerHTML = `<div class="paper-in"><div class="paper-head"><h2 class="paper-title" id="paper-title"></h2><button class="paper-x" type="button">${icon('cross', 18)}</button></div><div class="paper-body"></div></div>`;
    host().append(dlg);
    paint();
    $('.paper-x', dlg).addEventListener('click', () => { sound('back'); close(); });
    const mine = dlg;      // Esc closes the dialog itself: tidy up, but only if it is still this one that is up
    dlg.addEventListener('close', () => { if (dlg === mine) close(); });
    // a click on the dim outside the sheet: the dialog itself is under the pointer, not the sheet
    dlg.addEventListener('pointerdown', (e) => { if (e.target === dlg) { sound('back'); close(); } });
    dlg.showModal();
    sound('select');
    if (kind === 'mail' && !sent) $('#mail-text', dlg)?.focus({ preventScroll: true });
  }

  const $ = (sel, root) => root.querySelector(sel);

  return {
    show,
    close,
    links,
    isOpen: () => !!dlg,
    // the language changed: the open sheet is written again (what was typed in the letter is kept)
    refresh() { if (dlg) paint(); },
  };
}
