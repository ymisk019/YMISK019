'use strict';

/**
 * Turbo Clash 2D - Server
 * Express + Socket.io
 * - إنشاء غرف بالرمز
 * - الانضمام برمز
 * - مزامنة حركة اللاعبين والكرة
 * - Ping منخفض (بث بمعدل ثابت + قياس RTT)
 * - إعادة اتصال تلقائية (بمعرف جلسة ثابت)
 * - حفظ نتائج المباريات (في الذاكرة، بديل بسيط عن قاعدة بيانات)
 * - حماية أساسية من الغش (تحقق من حدود السرعة/الموقع المرسلة من العميل)
 */

const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 2000,
  pingTimeout: 5000,
  cors: { origin: '*' }
});

app.use(express.static(__dirname));
app.use(express.json());

// ------------------------------------------------------------------
// تخزين في الذاكرة (بديل مبسّط لقاعدة بيانات حقيقية)
// ------------------------------------------------------------------
const rooms = new Map(); // code -> room
const matchHistory = []; // آخر النتائج المحفوظة
const sessions = new Map(); // sessionId -> { code, slot } لإعادة الاتصال

const ARENA_W = 1600;
const ARENA_H = 900;
const MAX_SPEED = 900; // px/s حد أقصى منطقي لكشف الغش
const MAX_JUMP_V = 900;

function genCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

function makeRoom(code, mode, hostName) {
  return {
    code,
    mode: mode || '1v1', // '1v1' | '2v2'
    maxPlayers: mode === '2v2' ? 4 : 2,
    players: new Map(), // socketId -> playerState
    ball: { x: ARENA_W / 2, y: ARENA_H / 2, vx: 0, vy: 0, updatedAt: Date.now(), owner: null },
    score: { blue: 0, orange: 0 },
    timeLeft: 180,
    status: 'waiting', // waiting | playing | ended
    createdAt: Date.now(),
    hostName: hostName || 'مضيف',
    tickTimer: null
  };
}

function publicRoomState(room) {
  return {
    code: room.code,
    mode: room.mode,
    status: room.status,
    score: room.score,
    timeLeft: room.timeLeft,
    players: Array.from(room.players.values()).map(p => ({
      id: p.id, name: p.name, team: p.team, car: p.car, color: p.color,
      x: p.x, y: p.y, angle: p.angle, vx: p.vx, vy: p.vy, onGround: p.onGround, boosting: p.boosting
    })),
    ball: room.ball
  };
}

function startTicking(room) {
  if (room.tickTimer) return;
  room.status = 'playing';
  room.tickTimer = setInterval(() => {
    if (room.status !== 'playing') return;
    room.timeLeft -= 0.1;
    if (room.timeLeft <= 0) {
      room.timeLeft = 0;
      room.status = 'ended';
      matchHistory.push({
        code: room.code,
        score: { ...room.score },
        players: Array.from(room.players.values()).map(p => ({ name: p.name, team: p.team })),
        endedAt: Date.now()
      });
      if (matchHistory.length > 200) matchHistory.shift();
      io.to(room.code).emit('match_ended', { score: room.score });
      clearInterval(room.tickTimer);
      room.tickTimer = null;
    }
  }, 100);
}

io.on('connection', (socket) => {
  let currentRoomCode = null;

  // إعادة الاتصال: العميل يرسل sessionId قديم إن وجد
  socket.on('resume_session', ({ sessionId }) => {
    const sess = sessions.get(sessionId);
    if (sess && rooms.has(sess.code)) {
      const room = rooms.get(sess.code);
      const oldPlayer = room.players.get(sess.socketId);
      if (oldPlayer) {
        room.players.delete(sess.socketId);
        oldPlayer.id = socket.id;
        room.players.set(socket.id, oldPlayer);
        sessions.set(sessionId, { code: room.code, socketId: socket.id });
        socket.join(room.code);
        currentRoomCode = room.code;
        socket.emit('resumed', { room: publicRoomState(room), sessionId });
        io.to(room.code).emit('room_update', publicRoomState(room));
        return;
      }
    }
    socket.emit('resume_failed');
  });

  socket.on('create_room', ({ name, mode, car, color }, cb) => {
    let code = genCode();
    let attempts = 0;
    while (rooms.has(code) && attempts < 10) { code = genCode(); attempts++; }
    const room = makeRoom(code, mode, name);
    room.players.set(socket.id, {
      id: socket.id, name: (name || 'لاعب').slice(0, 16), team: 'blue', car: car || 0,
      color: color || '#4fc3f7', x: 200, y: 700, vx: 0, vy: 0, angle: 0, onGround: true, boosting: false
    });
    rooms.set(code, room);
    socket.join(code);
    currentRoomCode = code;
    const sessionId = socket.id + '-' + Date.now();
    sessions.set(sessionId, { code, socketId: socket.id });
    cb && cb({ ok: true, code, sessionId, room: publicRoomState(room) });
  });

  socket.on('join_room', ({ code, name, car, color }, cb) => {
    code = (code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return cb && cb({ ok: false, error: 'الغرفة غير موجودة' });
    if (room.players.size >= room.maxPlayers) return cb && cb({ ok: false, error: 'الغرفة ممتلئة' });

    const blueCount = Array.from(room.players.values()).filter(p => p.team === 'blue').length;
    const orangeCount = Array.from(room.players.values()).filter(p => p.team === 'orange').length;
    const team = blueCount <= orangeCount ? 'blue' : 'orange';
    const startX = team === 'blue' ? 200 : ARENA_W - 200;

    room.players.set(socket.id, {
      id: socket.id, name: (name || 'لاعب').slice(0, 16), team, car: car || 0,
      color: color || (team === 'blue' ? '#4fc3f7' : '#ff7043'),
      x: startX, y: 700, vx: 0, vy: 0, angle: 0, onGround: true, boosting: false
    });
    socket.join(code);
    currentRoomCode = code;
    const sessionId = socket.id + '-' + Date.now();
    sessions.set(sessionId, { code, socketId: socket.id });

    cb && cb({ ok: true, code, sessionId, room: publicRoomState(room) });
    io.to(code).emit('room_update', publicRoomState(room));

    if (room.players.size >= 2 && room.status === 'waiting') {
      io.to(code).emit('match_starting', { in: 3 });
      setTimeout(() => startTicking(room), 3000);
    }
  });

  // تحديث حالة اللاعب (حركة) - مع تحقق أساسي من صحة القيم لمنع الغش الفاضح
  socket.on('player_state', (state) => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room) return;
    const p = room.players.get(socket.id);
    if (!p) return;

    const speed = Math.hypot(state.vx || 0, state.vy || 0);
    if (speed > MAX_SPEED * 1.5) return; // رفض تحديث غير منطقي (غش محتمل)
    if (Math.abs(state.vy || 0) > MAX_JUMP_V * 1.5) return;
    if (state.x < -50 || state.x > ARENA_W + 50 || state.y < -400 || state.y > ARENA_H + 100) return;

    p.x = state.x; p.y = state.y; p.vx = state.vx; p.vy = state.vy;
    p.angle = state.angle; p.onGround = !!state.onGround; p.boosting = !!state.boosting;
    socket.to(currentRoomCode).emit('opponent_state', { id: socket.id, ...state });
  });

  // مزامنة الكرة: نثق مؤقتًا بمن يملك آخر لمسة (owner) لتبسيط الفيزياء الموزعة
  socket.on('ball_state', (state) => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room) return;
    const speed = Math.hypot(state.vx || 0, state.vy || 0);
    if (speed > MAX_SPEED * 2) return;
    room.ball = { ...state, updatedAt: Date.now(), owner: socket.id };
    socket.to(currentRoomCode).emit('ball_sync', room.ball);
  });

  socket.on('goal_scored', ({ team }) => {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (!room) return;
    if (team === 'blue') room.score.blue++; else room.score.orange++;
    io.to(currentRoomCode).emit('score_update', room.score);
  });

  socket.on('ping_check', (t0, cb) => { cb && cb(t0); });

  socket.on('chat_message', (msg) => {
    if (!currentRoomCode) return;
    io.to(currentRoomCode).emit('chat_message', { id: socket.id, text: String(msg).slice(0, 200) });
  });

  socket.on('leave_room', () => cleanup());
  socket.on('disconnect', () => cleanup());

  function cleanup() {
    if (!currentRoomCode) return;
    const room = rooms.get(currentRoomCode);
    if (room) {
      room.players.delete(socket.id);
      io.to(currentRoomCode).emit('room_update', publicRoomState(room));
      if (room.players.size === 0) {
        if (room.tickTimer) clearInterval(room.tickTimer);
        setTimeout(() => {
          const r = rooms.get(currentRoomCode);
          if (r && r.players.size === 0) rooms.delete(currentRoomCode);
        }, 30000); // مهلة سماح لإعادة الاتصال
      }
    }
    currentRoomCode = null;
  }
});

app.get('/api/history', (req, res) => {
  res.json(matchHistory.slice(-20).reverse());
});

app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.get((req.params.code || '').toUpperCase());
  if (!room) return res.status(404).json({ error: 'not found' });
  res.json(publicRoomState(room));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚗⚽ Turbo Clash 2D يعمل الآن على http://localhost:${PORT}`);
});
