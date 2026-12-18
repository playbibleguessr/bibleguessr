// Rooms for Bible Guessr. Uses the same room server as Outlier (see "实时房间" in server.js):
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
  const R = { name, ownerKey: key, me: null, peers: new Map(), mine: {}, joined: false };
  const fns = { peers: new Set(), conn: new Set(), topics: new Map() };
  const firePeers = () => fns.peers.forEach((fn) => { try { fn(list()); } catch (e) { console.error(e); } });
  const list = () => [...R.peers].map(([peer, presence]) => ({ peer, presence, isMe: peer === R.me }));

  const join = () => new Promise((resolve) => {
    socket.timeout(10000).emit('join', { room: name, ownerKey: R.ownerKey, ...(opts.solo ? { solo: true } : {}) }, (err, res) => {
      if (err || !res || !res.ok) { resolve(res || { ok: false, code: 'unavailable' }); return; }
      R.me = res.me;
      R.ownerKey = res.ownerKey || null;   // the server says whether we hold the host's seat
      R.peers = new Map(res.peers.map((p) => [p.peer, p.presence || {}]));
      R.peers.set(R.me, { ...R.mine });
      if (Object.keys(R.mine).length) socket.emit('presence', { room: name, presence: R.mine });
      R.joined = true;
      firePeers();
      resolve(res);
    });
  });

  // after a dropped connection, walk back into the same room (the host key gets the host seat back)
  const onConnect = () => { if (!R.joined) join(); fns.conn.forEach((fn) => fn(true)); };
  const onDisconnect = () => { R.joined = false; fns.conn.forEach((fn) => fn(false)); };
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

  const close = () => {
    socket.off('connect', onConnect);
    socket.off('disconnect', onDisconnect);
    socket.off('peer', onPeer);
    socket.off('ev', onEv);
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
      if (!socket.connected) { resolve({ ok: false, code: 'unavailable' }); return; }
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
    onConnection(fn) { fns.conn.add(fn); },
    // host only: take everyone to the same room in another game ('bible', 'stakes', 'outlier', 'atlas').
    // Resolves to { ok, game, code, ownerKey } and everyone in the room gets a 'goto' with { game, code }.
    move: (to) => new Promise((resolve) => {
      socket.timeout(8000).emit('move', { room: name, to }, (err, res) => resolve(err || !res || typeof res !== 'object' ? { ok: false, code: 'unavailable' } : res));
    }),
    leave: close,
  };
}
