const express = require('express');
const http = require('http');
const os = require('os');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
// A hosting service sets these. On your own laptop they are empty and nothing changes.
const PORT = process.env.PORT || 3000;
const HOST_KEY = process.env.HOST_KEY || Math.random().toString(36).slice(2, 8);
const ONLINE_URL = process.env.RENDER_EXTERNAL_URL;

function lanIP() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list) {
      if (n.family === 'IPv4' && !n.internal) return n.address;
    }
  }
  return 'localhost';
}
const IP = lanIP();
const BASE_URL = ONLINE_URL || `http://${IP}:${PORT}`;
const PLAYER_URL = `${BASE_URL}/`;
const HOST_URL = `${BASE_URL}/?host=${HOST_KEY}`;

const players = new Map(); // id -> {id, name, role, socketId}; id survives reconnects
let round = 0;
let started = false;
let hostSocket = null;

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function assignRoles() {
  const ids = shuffle([...players.keys()]);
  const special = ['Narrator', 'Detective', 'Mafia', 'Doctor'];
  ids.forEach((id, i) => {
    players.get(id).role = i < special.length ? special[i] : 'Villager';
  });
}

function publicList() {
  return [...players.values()].map(p => ({ id: p.id, name: p.name }));
}

function secretList() {
  return [...players.values()].map(p => ({ id: p.id, name: p.name, role: p.role || null, online: !!p.socketId }));
}

function toPlayer(p, event, data) {
  if (p.socketId) io.to(p.socketId).emit(event, data);
}

function sendState(p) {
  if (started && p.role) toPlayer(p, 'role', p.role);
  else toPlayer(p, 'joined', { name: p.name, started });
}

function pushToHost() {
  if (hostSocket) {
    hostSocket.emit('players', { list: secretList(), started, round });
  }
}

io.on('connection', socket => {
  socket.on('hostJoin', key => {
    if (key !== HOST_KEY) return;
    hostSocket = socket;
    socket.emit('urls', { PLAYER_URL });
    pushToHost();
  });

  socket.on('join', data => {
    const id = String((data && data.id) || '').slice(0, 40);
    const name = String((data && data.name) || '').trim().slice(0, 20);
    if (!id || !name) return;
    socket.data.playerId = id;
    const existing = players.get(id);
    if (existing) {
      existing.name = name;
      existing.socketId = socket.id;
      sendState(existing);
    } else {
      players.set(id, { id, name, role: null, socketId: socket.id });
      if (started) {
        assignRoles();
        players.forEach(sendState);
      } else {
        sendState(players.get(id));
      }
    }
    pushToHost();
  });

  // A phone that locked or lost Wi-Fi comes back with the same id and keeps its role.
  socket.on('resume', id => {
    const p = players.get(String(id));
    if (!p) return socket.emit('unknown');
    socket.data.playerId = p.id;
    p.socketId = socket.id;
    sendState(p);
    pushToHost();
  });

  socket.on('start', () => {
    if (socket !== hostSocket || players.size < 4) return;
    started = true;
    round++;
    assignRoles();
    players.forEach(sendState);
    pushToHost();
  });

  socket.on('lobby', () => {
    if (socket !== hostSocket) return;
    started = false;
    players.forEach(p => { p.role = null; toPlayer(p, 'waiting'); });
    pushToHost();
  });

  socket.on('kick', id => {
    if (socket !== hostSocket) return;
    const p = players.get(id);
    if (p) toPlayer(p, 'kicked');
    players.delete(id);
    pushToHost();
  });

  socket.on('disconnect', () => {
    const p = players.get(socket.data.playerId);
    if (p && p.socketId === socket.id) {
      p.socketId = null;
      pushToHost();
    }
    if (socket === hostSocket) hostSocket = null;
  });
});

app.get('/qr.png', async (req, res) => {
  res.type('png');
  res.send(await QRCode.toBuffer(PLAYER_URL, { width: 360, margin: 2 }));
});

app.use(express.static(__dirname + '/public'));

server.listen(PORT, '0.0.0.0', () => {
  console.log('\nMidnight Mafia is running.');
  console.log('Players join at:  ' + PLAYER_URL);
  // Do not print a key you chose yourself into a hosting service's logs.
  console.log('Host opens:       ' + (process.env.HOST_KEY ? BASE_URL + '/?host=<your HOST_KEY>' : HOST_URL) + '\n');
});
