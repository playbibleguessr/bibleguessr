// Rooms for BibleGuessr (see "实时房间" in server.js):
// the first person into a room is its host, only the host can broadcast, and everyone shares a small
// "presence" object (name, team, current guess). Nothing connects until a player opens multiplayer.
let socket = null;

let onInvited = null;      // what to do with a friend's invitation (app.js: onInvite)
let onAcct = null;         // the server about my account: { k: 'ban' } (banned just now) or { k: 'mute', u } (a line not passed on)
function connect() {
  if (socket) return socket;
  socket = window.io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 5000 });
  socket.on('invited', (m) => { if (onInvited) { try { onInvited(m); } catch (e) { console.error(e); } } });
  socket.on('acct', (m) => { if (onAcct && m && typeof m === 'object') { try { onAcct(m); } catch (e) { console.error(e); } } });
  return socket;
}

// Which account this connection belongs to (so a finished brawl is written to my profile). A connection made while
// signed in is known by its cookie; one made before is told here, with a one-use ticket from POST /auth/ticket
// (null: signed out). Nothing to do while there is no connection: the next one carries the cookie.
export function identify(ticket) {
  if (socket && socket.connected) socket.emit('who', { t: ticket || null });
}
export const isLive = () => !!(socket && socket.connected);

function whenConnected() {
  return new Promise((resolve) => {
    if (!window.io) { resolve(false); return; }
    const s = connect();
    if (s.connected) { resolve(true); return; }
    const timer = setTimeout(() => resolve(false), 10000);
    s.once('connect', () => { clearTimeout(timer); resolve(true); });
  });
}

// ---------- friends on line, and asking one into my room (2026-12-16) ----------
// Signed in, the page keeps its line to the server from the start (goLive), not only once a room is opened: that is
// how the server knows who is on line, and how a friend's invitation reaches this page wherever it is.
//   goLive()              connect now (the socket.io script must be loaded): resolves to whether it did
//   palsOnline()          my friends who are on line now, as friend codes
//   invite(room, code)    ask the friend with that code into the room I am in: { ok } or { ok: false, code }
//   onInvite(fn)          fn({ from: { c, name, an, w }, code }) when a friend asks me into room `code`
export const goLive = () => whenConnected();
export function onInvite(fn) { onInvited = fn; }
export function onAccount(fn) { onAcct = fn; }
const ask = (event, data) => new Promise((resolve) => {
  if (!socket || !socket.connected) { resolve({ ok: false, code: 'unavailable' }); return; }
  socket.timeout(8000).emit(event, data, (err, res) => resolve(err || !res || typeof res !== 'object' ? { ok: false, code: 'unavailable' } : res));
});
export const palsOnline = async () => { const res = await ask('pals', {}); return res.ok && Array.isArray(res.on) ? res.on.filter((c) => typeof c === 'string') : []; };
export const invite = (room, code) => ask('invite', { room, to: code });

// Join a room. Resolves to the room, or throws { code } ('unavailable', 'room_full', 'busy', ...).
// `first.ownerKey` is set when this join made us the host.
// `key`: the host key for this room, when we were handed one (the host arriving after taking the room to this
// game from another one, see moveRoom in /js/arcade.js).
// (opts.solo: a room for one, for a bout on the Champion's Road: nobody else can come in, and it is on no board)
export async function openRoom(name, key = null, opts = {}) {
  if (!(await whenConnected())) throw { code: 'unavailable' };
  const R = { name, ownerKey: key, rid: null, pass: null, me: null, peers: new Map(), mine: {}, joined: false, left: false };
  const fns = { peers: new Set(), conn: new Set(), owner: new Set(), topics: new Map() };
  let again = 0;      // the wait before the next try to get back in
  const firePeers = () => fns.peers.forEach((fn) => { try { fn(list()); } catch (e) { console.error(e); } });
  const list = () => [...R.peers].map(([peer, presence]) => ({ peer, presence, isMe: peer === R.me }));

  // `back`: we were in this room and the line dropped. We then say which room it was (rid: the same number can be
  // somebody else's room by now) and who we were in it (pass), so that we are the same player and not a second one.
  const join = (back = false) => new Promise((resolve) => {
    const id = socket.id;
    socket.timeout(10000).emit('join', { room: name, ownerKey: R.ownerKey, ...(opts.solo ? { solo: true } : {}), ...(back ? { back: true, rid: R.rid, pass: R.pass, id: R.mine.id } : {}) }, (err, res) => {
      if (R.left || id !== socket.id) { resolve({ ok: false, code: 'stale' }); return; }      // the line dropped again meanwhile, or we have walked out
      if (err || !res || !res.ok) { resolve(res || { ok: false, code: 'unavailable' }); return; }
      R.me = res.me;
      R.ownerKey = res.ownerKey || null;   // the server says whether we hold the host's seat
      R.rid = res.rid || null;
      R.pass = res.pass || null;
      R.peers = new Map(res.peers.map((p) => [p.peer, p.presence || {}]));
      R.peers.set(R.me, { ...R.mine });
      if (Object.keys(R.mine).length) socket.emit('presence', { room: name, presence: R.mine });
      R.joined = true;
      firePeers();
      resolve(res);
    });
  });

  // after a dropped connection, walk back into the same room (the host key gets the host seat back). What the page
  // hears (onConnection): 'down' the line dropped; 'syncing' it is up again and we are asking for our place; 'up' we
  // are in; 'gone' we could not get back: the tries are used up, or the room is no longer there. A room that is
  // missing is asked for a few times: after the server restarts it is there again once its host has come back.
  const say = (state) => fns.conn.forEach((fn) => { try { fn(state); } catch (e) { console.error(e); } });
  const WAITS = [600, 1200, 2400, 4000, 6000, 8000];
  async function rejoin(k = 0) {
    clearTimeout(again);
    if (R.left || R.joined || !socket.connected) return;
    const res = await join(true);
    if (R.left || R.joined && !res.ok || res.code === 'stale') return;
    if (res.ok) { say('up'); return; }
    if (k >= WAITS.length) { say('gone'); return; }
    again = setTimeout(() => rejoin(k + 1), WAITS[k]);
  }
  const onConnect = () => { if (R.joined || R.left || !R.rid) return; say('syncing'); rejoin(); };
  const onDisconnect = () => { clearTimeout(again); R.joined = false; say('down'); };
  // the host is gone for good and the seat is mine now (server.js: passOwner)
  const onOwner = (m) => {
    if (!m || m.room !== name || typeof m.ownerKey !== 'string') return;
    R.ownerKey = m.ownerKey;
    fns.owner.forEach((fn) => { try { fn(); } catch (e) { console.error(e); } });
  };
  const onPeer = (m) => {
    if (m.room !== name || m.peer === R.me) return;
    if (m.kind === 'leave') R.peers.delete(m.peer);
    else R.peers.set(m.peer, m.presence || {});
    firePeers();
  };
  const onEv = (m) => {
    if (m.room !== name) return;
    (fns.topics.get(m.topic) || []).forEach((fn) => { try { fn(m.data, m.peer === R.me, m.peer); } catch (e) { console.error(e); } });
  };
  socket.on('connect', onConnect);
  socket.on('disconnect', onDisconnect);
  socket.on('peer', onPeer);
  socket.on('ev', onEv);
  socket.on('owner', onOwner);

  const close = () => {
    if (R.left) return;
    R.left = true;
    clearTimeout(again);
    socket.off('connect', onConnect);
    socket.off('disconnect', onDisconnect);
    socket.off('peer', onPeer);
    socket.off('ev', onEv);
    socket.off('owner', onOwner);
    if (socket.connected) socket.emit('leave', { room: name });
  };

  const first = await join();
  if (!first.ok) { close(); throw { code: first.code || 'unavailable' }; }

  return {
    name,
    first,
    get me() { return R.me; },
    get isHost() { return !!R.ownerKey; },
    connected: () => socket.connected,
    peers: list,
    // change part of what the others see about us; a null value removes that key
    presence(patch) {
      for (const [k, v] of Object.entries(patch || {})) {
        if (v === null || v === undefined) delete R.mine[k];
        else R.mine[k] = v;
      }
      if (R.me) R.peers.set(R.me, { ...R.mine });
      if (R.joined) socket.emit('presence', { room: name, presence: R.mine });
      firePeers();
    },
    // host only: send something to everyone in the room, ourselves included
    emit: (topic, data) => new Promise((resolve) => {
      socket.timeout(8000).emit('emit', { room: name, topic, data }, (err, res) => resolve(!err && !!res && res.ok));
    }),
    // ask the server itself for something (the brawl is run there, not by the host): resolves to its answer, { ok, ... }
    send: (event, data = {}) => new Promise((resolve) => {
      if (!socket.connected || !R.joined) { resolve({ ok: false, code: 'unavailable' }); return; }
      socket.timeout(8000).emit(event, { ...data, room: name }, (err, res) => resolve(err || !res || typeof res !== 'object' ? { ok: false, code: 'unavailable' } : res));
    }),
    // anyone: a small move of the lobby's sparring, passed on to everyone else in the room as topic 'spar'
    // (the server keeps nothing and lets through only what it knows: see 'spar' in server.js)
    say(data) { if (R.joined && socket.connected) socket.emit('spar', { room: name, data }); },
    // anyone: a line of chat. The server tidies it and hands it to everyone in the room, ourselves included, as
    // topic 'chat' with { t: the text } (and holds back anyone typing too fast: see 'chat' in server.js).
    // false: there is no line to the room just now, nothing was sent
    chat(text) { if (!R.joined || !socket.connected) return false; socket.emit('chat', { room: name, text }); return true; },
    on(topic, fn) {
      if (!fns.topics.has(topic)) fns.topics.set(topic, []);
      fns.topics.get(topic).push(fn);
    },
    onPeers(fn) { fns.peers.add(fn); },
    onConnection(fn) { fns.conn.add(fn); },      // fn('down' | 'syncing' | 'up' | 'gone')
    onOwner(fn) { fns.owner.add(fn); },          // the host's seat has passed to me
    leave: close,
  };
}
