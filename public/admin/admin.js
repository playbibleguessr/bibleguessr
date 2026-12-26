// 站长后台的页面（2026-12-18）。接口在 /admin/api/（accounts.js 的「站长后台」），这里只管显示和按键。
// 别人的名字、原因这些字一律当纯文字放进页面（textContent），不当网页代码。
(() => {
  const $ = (s) => document.querySelector(s);
  const ANIMALS = ['柯基', '猫', '兔子', '仓鼠', '企鹅', '熊猫', '青蛙', '鸭子', '狮子', '小羊', '狐狸', '浣熊', '考拉', '小猪', '水獭', '刺猬'];
  const WAYS = { google: 'Google', discord: 'Discord', email: '邮箱' };
  const ACTS = { coins: '金币', xp: '经验', inv: '邀请人数', daily: '重置每日挑战', ban: '封禁', unban: '解封', mute: '禁言', unmute: '解除禁言', name: '清空名字' };
  const fmt = (n) => Number(n || 0).toLocaleString('zh-CN');
  const when = (ms) => new Date(ms).toLocaleString('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });
  const until = (u) => (Number(u) === 0 ? '永久' : `到 ${when(u)}`);

  // 小工具：做一个元素。kids 里的字当纯文字
  function h(tag, attrs = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }

  async function api(path, body) {
    try {
      const r = await fetch(`/admin/api/${path}`, body === undefined
        ? { cache: 'no-store', credentials: 'same-origin' }
        : { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 && path !== 'login') { show('gate'); return { error: 'login' }; }
      return { status: r.status, ...d };
    } catch { return { error: 'net' }; }
  }
  const ERR = { net: '连不上服务器，再试一次', busy: '试得太多了，过一会儿再来', key: '钥匙不对', none: '没有找到这个玩家', n: '请填一个不为 0 的整数', span: '时长不对', server: '服务器出错了，再试一次', origin: '请从本站打开后台' };
  const errText = (d) => ERR[d && d.error] || '没成功，再试一次';

  // ---------- 进门 ----------
  function show(which) {
    $('#gate').hidden = which !== 'gate';
    $('#off').hidden = which !== 'off';
    $('#desk').hidden = which !== 'desk';
    $('#log-box').hidden = which !== 'desk';
    $('#out').hidden = which !== 'desk';
    if (which === 'gate') setTimeout(() => $('#key').focus(), 0);
  }
  $('#gate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.submitter || $('#gate-form button');
    btn.disabled = true;
    const d = await api('login', { key: $('#key').value });
    btn.disabled = false;
    if (d.ok) { $('#key').value = ''; $('#gate-say').textContent = ''; enter(); return; }
    $('#gate-say').textContent = errText(d);
  });
  $('#out').addEventListener('click', async () => { await api('logout', {}); current = null; paintCard(null); show('gate'); });

  // ---------- 找人 ----------
  let current = null;
  async function open(q) {
    $('#find-say').textContent = '';
    const d = await api(`find?q=${encodeURIComponent(q)}`);
    if (d.player) { current = d.player; paintCard(current); return true; }
    if (d.error !== 'login') $('#find-say').textContent = errText(d);
    return false;
  }
  $('#find').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#q').value.trim();
    if (!q) { $('#find-say').textContent = '请输入名字、好友码（8 个字）或账号号（16 个字）'; return; }
    open(q);
  });

  const nameOf = (p) => p.name || `（没起名字的${ANIMALS[p.an] ?? '玩家'}）`;
  // where a player signed in from (Cloudflare's guess from the IP: city, region, country code)
  let lands = null;
  try { lands = new Intl.DisplayNames(['zh-CN'], { type: 'region' }); } catch { /* codes stay as they are */ }
  const land = (c) => { if (!c) return ''; if (c === 'T1') return 'Tor'; try { return lands ? lands.of(c) : c; } catch { return c; } };
  const placeText = (x) => [x.ci, x.r && x.r !== x.ci ? x.r : '', land(x.c)].filter(Boolean).join('，');
  const places = (p) => Array.isArray(p.places) ? p.places : [];
  const seenAt = (t) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  // the list on the left: who is online now, or every player (newest first, 50 to a page, filtered by name)
  let view = 'on', page = 0, filterAt = 0;
  const row = (p) => h('li', {},
    h('button', { type: 'button', class: 'person', on: { click: () => { current = p; paintCard(p); if (innerWidth <= 760) $('#card').scrollIntoView({ block: 'start' }); } } },
      h('span', { class: 'p-name' }, nameOf(p)),
      h('span', { class: 'p-meta' }, `${p.code || '—'} · ${p.level} 级 · ${fmt(p.coins)} 金币${places(p)[0] ? ` · ${places(p)[0].ci || land(places(p)[0].c)}` : ''}`),
      p.online && view === 'all' ? h('i', { class: 'tag on' }, '在线') : null,
      p.ban ? h('i', { class: 'tag bad' }, '封禁') : null,
      p.mute ? h('i', { class: 'tag warn' }, '禁言') : null));
  async function loadOnline() {
    const d = await api('online');
    if (!d.players) return;
    $('#on-n').textContent = String(d.players.length);
    if (view !== 'on') return;
    $('#on-list').replaceChildren(...(d.players.length ? d.players.map(row) : [h('li', { class: 'none' }, '现在没有登录了的玩家在线')]));
  }
  async function loadAll(fresh = false) {
    const q = $('#filter').value.trim();
    const d = await api(`all?page=${page}&q=${encodeURIComponent(q)}${fresh ? '&fresh=1' : ''}`);
    if (!d.players || view !== 'all' || q !== $('#filter').value.trim()) return;
    page = d.page;
    $('#all-n').textContent = String(d.total);
    $('#on-list').replaceChildren(...(d.players.length ? d.players.map(row) : [h('li', { class: 'none' }, q ? '没有名字里带这几个字的玩家' : '还没有玩家')]));
    $('#pager').hidden = d.pages <= 1;
    $('#page-at').textContent = `${d.page + 1} / ${d.pages}${q ? `（找到 ${d.found} 位）` : ''}`;
    $('#prev').disabled = d.page <= 0;
    $('#next').disabled = d.page >= d.pages - 1;
  }
  function showList(which) {
    view = which;
    $('#tab-on').setAttribute('aria-selected', String(which === 'on'));
    $('#tab-all').setAttribute('aria-selected', String(which === 'all'));
    $('#filter').hidden = which !== 'all';
    $('#pager').hidden = true;
    $('#on-list').replaceChildren();
    if (which === 'on') loadOnline(); else loadAll();
  }
  $('#tab-on').addEventListener('click', () => showList('on'));
  $('#tab-all').addEventListener('click', () => { page = 0; showList('all'); });
  $('#on-again').addEventListener('click', () => (view === 'on' ? loadOnline() : loadAll(true)));
  $('#prev').addEventListener('click', () => { page = Math.max(0, page - 1); loadAll(); });
  $('#next').addEventListener('click', () => { page += 1; loadAll(); });
  $('#filter').addEventListener('input', () => { clearTimeout(filterAt); filterAt = setTimeout(() => { page = 0; loadAll(); }, 250); });

  // ---------- 一位玩家 ----------
  async function act(body, ask = '') {
    if (!current) return;
    if (ask && !window.confirm(ask)) return;
    const d = await api('act', { id: current.id, ...body });
    if (d.player) { current = d.player; paintCard(current, d.ok ? `已完成：${ACTS[body.do] || ''}` : ''); loadLog(); if (view === 'on') loadOnline(); else loadAll(); return; }
    if (d.error !== 'login') paintCard(current, errText(d), true);
  }
  function paintCard(p, note = '', bad = false) {
    const card = $('#card');
    if (!p) { card.replaceChildren(h('p', { class: 'hint' }, '在左边输入名字或好友码查找玩家，或者从名单里点一位。')); return; }
    const amount = (key, label, quick) => {
      const input = h('input', { type: 'number', step: '1', inputmode: 'numeric', placeholder: '数量', 'aria-label': `${label}数量` });
      const send = (sign) => {
        const n = Math.trunc(Number(input.value));
        if (!Number.isFinite(n) || n <= 0) { paintCard(current, '请填一个大于 0 的整数', true); return; }
        act({ do: key, n: sign * n }, sign < 0 ? (key === 'inv' ? `把 ${nameOf(p)} 的邀请人数减 ${fmt(n)}？不够数的那几档衣服会收回。` : `从 ${nameOf(p)} 扣掉 ${fmt(n)} ${label}？`) : '');
      };
      return h('div', { class: 'act' },
        h('h3', {}, label),
        h('div', { class: 'row' },
          input,
          h('button', { type: 'button', class: 'key go', on: { click: () => send(1) } }, '加'),
          h('button', { type: 'button', class: 'key', on: { click: () => send(-1) } }, '扣')),
        h('div', { class: 'chips' }, quick.map((n) => h('button', { type: 'button', class: 'chip', on: { click: () => act({ do: key, n }) } }, `+${fmt(n)}`))));
    };
    const why = h('input', { type: 'text', maxlength: '200', placeholder: '原因（玩家看得到，可以不填）', 'aria-label': '原因' });
    const spans = (key, list, unit) => h('div', { class: 'chips' }, list.map(([n, label]) => h('button', {
      type: 'button', class: `chip${key === 'ban' ? ' red' : ''}`,
      on: { click: () => act({ do: key, [unit]: n, why: why.value }, key === 'ban' ? `封禁 ${nameOf(p)}（${label}）？封禁期间对方登不进来。` : '') },
    }, label)));
    card.replaceChildren(...[
      h('div', { class: 'who' },
        h('div', {},
          h('h2', {}, nameOf(p)),
          h('p', { class: 'meta' }, `${ANIMALS[p.an] ?? '—'} · ${p.level} 级 · 好友码 ${p.code || '还没有'}${p.online ? ' · 在线' : ''}`)),
        h('div', { class: 'tags' }, p.ban ? h('i', { class: 'tag bad' }, `封禁 ${until(p.ban.u)}`) : null, p.mute ? h('i', { class: 'tag warn' }, `禁言 ${until(p.mute.u)}`) : null)),
      h('dl', { class: 'facts' },
        h('div', {}, h('dt', {}, '金币'), h('dd', {}, fmt(p.coins))),
        h('div', {}, h('dt', {}, '经验'), h('dd', {}, fmt(p.xp))),
        h('div', {}, h('dt', {}, '打过的局'), h('dd', {}, fmt(p.games))),
        h('div', {}, h('dt', {}, '冠军之路'), h('dd', {}, `${p.road} / 16`)),
        h('div', {}, h('dt', {}, '好友'), h('dd', {}, fmt(p.friends))),
        h('div', {}, h('dt', {}, '邀请到的人'), h('dd', {}, fmt(p.inv || 0))),
        h('div', {}, h('dt', {}, '注册'), h('dd', { class: 'txt' }, p.since ? new Date(Date.parse(p.since)).toLocaleDateString('zh-CN') : '—')),
        h('div', { class: 'wide' }, h('dt', {}, '登录方式'), h('dd', {}, [p.methods.map((m) => WAYS[m] || m).join('、') || '—', p.mail ? `（${p.mail}）` : ''].join(''))),
        h('div', { class: 'wide' }, h('dt', {}, '最近登录的地方'), places(p).length
          ? h('dd', { class: 'txt' }, ...places(p).map((x) => h('span', { class: 'place' }, `${placeText(x)}（${seenAt(x.t)}）`)))
          : h('dd', { class: 'txt' }, '还没有记录')),
        h('div', { class: 'wide' }, h('dt', {}, '账号号'), h('dd', { class: 'mono' }, p.id))),
      note ? h('p', { class: `say${bad ? ' bad' : ' good'}`, role: 'status' }, note) : null,
      h('div', { class: 'acts' },
        amount('coins', '金币', [100, 500, 1000]),
        amount('xp', '经验', [500, 2000, 10000]),
        amount('inv', '邀请人数（围炉系列：3 / 5 / 10 人解锁）', [1, 3, 5]),
        h('div', { class: 'act wide' },
          h('h3', {}, '禁言和封禁'),
          why,
          h('p', { class: 'sub' }, '禁言（房间里打的字别人看不到）'),
          spans('mute', [[1, '1 小时'], [24, '1 天'], [168, '7 天'], [0, '永久']], 'hours'),
          p.mute ? h('button', { type: 'button', class: 'key', on: { click: () => act({ do: 'unmute' }) } }, '解除禁言') : null,
          h('p', { class: 'sub' }, '封禁（登不进来；正在线的会马上被请出去）'),
          spans('ban', [[1, '1 天'], [7, '7 天'], [30, '30 天'], [0, '永久']], 'days'),
          p.ban ? h('button', { type: 'button', class: 'key', on: { click: () => act({ do: 'unban' }) } }, '解封') : null),
        h('div', { class: 'act wide' },
          h('h3', {}, '每日挑战'),
          h('p', { class: 'sub' }, p.daily ? (Number.isFinite(p.daily.sc) ? `今天打完了：${fmt(p.daily.sc)} 分` : `今天打到一半：答完了 ${p.daily.run} 节`) : '今天还没打'),
          h('button', { type: 'button', class: 'key', disabled: !p.daily, on: { click: () => act({ do: 'daily' }, `重置 ${nameOf(p)} 今天的每日挑战？今天的成绩会从排行榜上拿掉，打完得的 100 金币收回，对方可以再打一次。`) } }, '重置今天的每日挑战')),
        h('div', { class: 'act wide' },
          h('h3', {}, '名字'),
          h('button', { type: 'button', class: 'key', disabled: !p.name, on: { click: () => act({ do: 'name' }, `清空 ${nameOf(p)} 的名字？对方可以再起一个。`) } }, '清空名字'))),
    ].filter(Boolean));      // (replaceChildren would write an empty note as the word null)
  }

  // ---------- 记录 ----------
  async function loadLog() {
    const d = await api('log');
    if (!d.log) return;
    $('#log').replaceChildren(...(d.log.length ? d.log.map((e) => {
      const what = e.do === 'daily' ? `${ACTS.daily}${Number.isFinite(e.n) ? `（原来 ${fmt(e.n)} 分）` : ''}` : e.do === 'coins' || e.do === 'xp' || e.do === 'inv' ? `${ACTS[e.do]} ${e.n > 0 ? '+' : ''}${fmt(e.n)}` : e.do === 'ban' || e.do === 'mute' ? `${ACTS[e.do]} ${until(e.u)}` : ACTS[e.do] || e.do;
      return h('li', {},
        h('time', {}, when(e.t)),
        h('button', { type: 'button', class: 'link', on: { click: () => open(e.id) } }, e.name || e.code || e.id),
        h('span', {}, what),
        e.w ? h('span', { class: 'why' }, `「${e.w}」`) : null);
    }) : [h('li', { class: 'none' }, '还没有操作')]));
  }
  $('#log-again').addEventListener('click', loadLog);

  function enter() { show('desk'); showList(view); loadLog(); api('all?page=0').then((d) => { if (d.total !== undefined) $('#all-n').textContent = String(d.total); }); $('#q').focus(); }
  api('me').then((d) => { if (d.status === 404) show('off'); else if (d.in) enter(); else show('gate'); });
})();
