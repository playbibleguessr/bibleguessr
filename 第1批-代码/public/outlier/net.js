// The connection for Outlier. Two things go over it:
//   ask()       the judge, which stays on the server (see judge() and the "sample" event in server.js): the page
//               says which question and which answer, the server asks Claude and sends back the verdict.
//   openRoom()  rooms, on the same room server as the other games (see "实时房间" in server.js): the first person
//               into a room is its host, only the host can broadcast, and everyone shares a small "presence"
//               object (name, language, what they are typing, what they answered).
// Nothing connects until a game is started (or warm() is called to get ready for one).
let socket = null;
let ioLoading = null;

// socket.io's own script, fetched the first time it is needed
const loadIo = () => (ioLoading ||= new Promise((resolve) => {
  if (window.io) { resolve(true); return; }
  const s = document.createElement('script');
  s.src = '/socket.io/socket.io.js';
  s.onload = () => resolve(!!window.io);
  s.onerror = () => { ioLoading = null; s.remove(); resolve(false); };
  document.head.append(s);
}));

function connect() {
  if (socket) return socket;
  socket = window.io({ transports: ['websocket', 'polling'], reconnectionDelayMax: 5000 });
  return socket;
}

function whenConnected() {
  return new Promise((resolve) => {
    loadIo().then((ok) => {
      if (!ok) { resolve(false); return; }
      const s = connect();
      if (s.connected) { resolve(true); return; }
      const timer = setTimeout(() => resolve(false), 10000);
      s.once('connect', () => { clearTimeout(timer); resolve(true); });
    });
  });
}

// Get the connection up before it is needed. Resolves to whether the server can be reached.
export const warm = () => whenConnected();

// Ask the server for something. Resolves to its answer, or { ok: false, code } if it could not be reached
// in `ms`.
export async function ask(event, payload, ms = 12000) {
  if (!(await whenConnected())) return { ok: false, code: 'unavailable' };
  return new Promise((resolve) => {
    socket.timeout(ms).emit(event, payload, (err, res) => resolve(err || !res || typeof res !== 'object' ? { ok: false, code: 'unavailable' } : res));
  });
}

// Join a room. Resolves to the room, or throws { code } ('unavailable', 'room_full', 'busy', ...).
// `first.ownerKey` is set when this join made us the host.
// `key`: the host key for this room, when we were handed one (the host arriving after taking the room to this
// game from another one, see wireSwap() in /js/arcade.js).
export async function openRoom(name, key = null) {
  if (!(await whenConnected())) throw { code: 'unavailable' };
  const R = { name, ownerKey: key, me: null, peers: new Map(), mine: {}, joined: false };
  const fns = { peers: new Set(), conn: new Set(), topics: new Map() };
  const firePeers = () => fns.peers.forEach((fn) => { try { fn(list()); } catch (e) { console.error(e); } });
  const list = () => [...R.peers].map(([peer, presence]) => ({ peer, presence, isMe: peer === R.me }));

  const join = () => new Promise((resolve) => {
    socket.timeout(10000).emit('join', { room: name, ownerKey: R.ownerKey }, (err, res) => {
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
    (fns.topics.get(m.topic) || []).forEach((fn) => { try { fn(m.data, m.peer === R.me); } catch (e) { console.error(e); } });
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
