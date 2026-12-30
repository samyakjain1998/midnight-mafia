const express = require('express');
const http = require('http');
const os = require('os');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const MIN_PLAYERS = 4;
const MAX_PLAYERS = 12;
const MAX_ROOMS = 200;
const ROOM_IDLE_MS = 2 * 60 * 60 * 1000;   // empty rooms are removed after 2 hours
const HOST_AWAY_MS = 60 * 1000;            // then another player may take over

function lanIP() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list) {
      if (n.family === 'IPv4' && !n.internal) return n.address;
    }
  }
  return 'localhost';
}
// Render sets RENDER_EXTERNAL_URL. On a laptop, use the Wi-Fi address.
const BASE_URL = process.env.RENDER_EXTERNAL_URL || `http://${lanIP()}:${PORT}`;

// code -> room. A player's "key" is secret and stays on their phone; "pid" is what others see.
const rooms = new Map();

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

const suggestedMafia = n => (n >= 10 ? 3 : n >= 7 ? 2 : 1);

// The counts the host picked; mafia follows the suggestion until the host changes it.
function chosenCounts(room) {
  const c = room.picked;
  return { mafia: c.mafia === null ? suggestedMafia(room.players.size) : c.mafia, detective: c.detective, doctor: c.doctor };
}

// Why a round cannot start, or '' if it can. One player is always the narrator.
function problem(n, c) {
  if (n < MIN_PLAYERS) return `Need ${MIN_PLAYERS - n} more to start`;
  const others = n - 1;
  if (c.mafia < 1) return 'Add at least 1 mafia';
  if (c.mafia + c.detective + c.doctor > others) return 'Too many special roles for this group';
  if (c.mafia >= others - c.mafia) return 'Too many mafia: they must be fewer than the rest';
  return '';
}

function deal(room) {
  const c = room.dealt;
  const roles = ['Narrator'];
  for (let i = 0; i < c.mafia; i++) roles.push('Mafia');
  for (let i = 0; i < c.detective; i++) roles.push('Detective');
  for (let i = 0; i < c.doctor; i++) roles.push('Doctor');
  while (roles.length < room.players.size) roles.push('Villager');
  shuffle([...room.players.values()]).forEach((p, i) => { p.role = roles[i]; });
  room.deals++;
}

function stateFor(room, p) {
  const n = room.players.size;
  const isHost = p.key === room.hostKey;
  const counts = room.started ? room.dealt : chosenCounts(room);
  const next = chosenCounts(room);
  const host = room.players.get(room.hostKey);
  const everyone = [...room.players.values()];
  const narratorView = room.started && p.role === 'Narrator';
  return {
    code: room.code,
    joinUrl: `${BASE_URL}/?room=${room.code}`,
    me: { pid: p.pid, name: p.name, role: p.role },
    isHost,
    canClaimHost: !isHost && !!host && !host.socketId && Date.now() - host.leftAt >= HOST_AWAY_MS,
    started: room.started,
    round: room.round,
    deals: room.deals,
    players: everyone.map(q => ({ pid: q.pid, name: q.name, online: !!q.socketId, isHost: q.key === room.hostKey })),
    // What is in play now, and what the host has lined up for the next deal.
    counts: { ...counts, narrator: 1, villager: Math.max(0, n - 1 - counts.mafia - counts.detective - counts.doctor) },
    next: isHost ? { ...next, villager: Math.max(0, n - 1 - next.mafia - next.detective - next.doctor) } : null,
    problem: isHost ? problem(n, next) : '',
    allRoles: narratorView ? everyone.map(q => ({ name: q.name, role: q.role })) : null
  };
}

function update(room) {
  room.touched = Date.now();
  room.players.forEach(p => { if (p.socketId) io.to(p.socketId).emit('state', stateFor(room, p)); });
}

const clean = (value, max) => String(value || '').trim().slice(0, max);

function addPlayer(room, key, name, socket) {
  room.players.set(key, { key, pid: ++room.lastPid, name, role: null, socketId: socket.id, leftAt: 0 });
}

function attach(socket, room, p) {
  detach(socket, room.code);
  p.socketId = socket.id;
  socket.data = { code: room.code, key: p.key };
}

// Mark this connection's player offline, unless it is staying in the same room.
function detach(socket, keepCode) {
  const room = rooms.get(socket.data.code);
  if (!room || room.code === keepCode) return;
  const p = room.players.get(socket.data.key);
  if (p && p.socketId === socket.id) {
    p.socketId = null;
    p.leftAt = Date.now();
    update(room);
    if (p.key === room.hostKey) setTimeout(() => rooms.has(room.code) && update(room), HOST_AWAY_MS + 500);
  }
}

function remove(room, p) {
  room.players.delete(p.key);
  if (!room.players.size) return rooms.delete(room.code);
  if (p.key === room.hostKey) {
    const next = [...room.players.values()].find(q => q.socketId) || room.players.values().next().value;
    room.hostKey = next.key;
  }
  update(room);
}

io.on('connection', socket => {
  // Run a handler only for someone who is in a room, optionally only its host.
  const inRoom = (event, hostOnly, fn) => socket.on(event, data => {
    const room = rooms.get(socket.data.code);
    const me = room && room.players.get(socket.data.key);
    if (!me || me.socketId !== socket.id) return;
    if (hostOnly && me.key !== room.hostKey) return;
    fn(room, me, data);
  });

  socket.on('create', data => {
    const key = clean(data && data.key, 40);
    const name = clean(data && data.name, 20);
    if (!key || !name) return;
    if (rooms.size >= MAX_ROOMS) return socket.emit('problem', 'Too many rooms right now. Try again later.');
    const room = { code: newCode(), players: new Map(), lastPid: 0, hostKey: key, started: false, round: 0, deals: 0,
                   picked: { mafia: null, detective: 1, doctor: 1 }, dealt: null, touched: Date.now() };
    rooms.set(room.code, room);
    addPlayer(room, key, name, socket);
    attach(socket, room, room.players.get(key));
    update(room);
  });

  socket.on('join', data => {
    const key = clean(data && data.key, 40);
    const name = clean(data && data.name, 20);
    const room = rooms.get(clean(data && data.code, 4).toUpperCase());
    if (!key || !name) return;
    if (!room) return socket.emit('problem', 'No room with that code. Check it and try again.');
    let p = room.players.get(key);
    if (p) {
      p.name = name;
      attach(socket, room, p);
    } else {
      if (room.players.size >= MAX_PLAYERS) return socket.emit('problem', `That room is full (${MAX_PLAYERS} players).`);
      addPlayer(room, key, name, socket);
      attach(socket, room, room.players.get(key));
      if (room.started) deal(room);   // a late joiner reshuffles everyone
    }
    update(room);
  });

  // A phone that locked, refreshed or lost signal comes back and keeps its role.
  socket.on('resume', data => {
    const room = rooms.get(clean(data && data.code, 4).toUpperCase());
    const p = room && room.players.get(clean(data && data.key, 40));
    if (!p) return socket.emit('gone', { roomExists: !!room });
    attach(socket, room, p);
    update(room);
  });

  inRoom('setCount', true, (room, me, data) => {
    const role = data && data.role;
    const step = data && data.step;
    if (!['mafia', 'detective', 'doctor'].includes(role) || ![1, -1].includes(step)) return;
    room.picked[role] = Math.min(MAX_PLAYERS - 1, Math.max(0, chosenCounts(room)[role] + step));
    update(room);
  });

  inRoom('start', true, room => {
    const counts = chosenCounts(room);
    if (problem(room.players.size, counts)) return;
    room.dealt = counts;
    room.started = true;
    room.round++;
    deal(room);
    update(room);
  });

  inRoom('lobby', true, room => {
    room.started = false;
    room.players.forEach(p => { p.role = null; });
    update(room);
  });

  inRoom('kick', true, (room, me, pid) => {
    const p = [...room.players.values()].find(q => q.pid === pid);
    if (!p || p === me) return;
    if (p.socketId) io.to(p.socketId).emit('kicked');
    remove(room, p);
  });

  inRoom('leave', false, (room, me) => {
    socket.data = {};
    socket.emit('left');
    remove(room, me);
  });

  inRoom('claimHost', false, (room, me) => {
    if (!stateFor(room, me).canClaimHost) return;
    room.hostKey = me.key;
    update(room);
  });

  socket.on('disconnect', () => detach(socket, null));
});

setInterval(() => {
  for (const room of rooms.values()) {
    const anyone = [...room.players.values()].some(p => p.socketId);
    if (!anyone && Date.now() - room.touched > ROOM_IDLE_MS) rooms.delete(room.code);
  }
}, 10 * 60 * 1000);

app.get('/qr/:code.png', async (req, res) => {
  const code = clean(req.params.code, 4).toUpperCase();
  if (!rooms.has(code)) return res.sendStatus(404);
  res.type('png');
  res.send(await QRCode.toBuffer(`${BASE_URL}/?room=${code}`, { width: 360, margin: 2 }));
});

app.use(express.static(__dirname + '/public'));

server.listen(PORT, '0.0.0.0', () => {
  console.log('\nMidnight Mafia is running.');
  console.log('Open:  ' + BASE_URL + '/\n');
});
