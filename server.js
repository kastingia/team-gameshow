// 회식 팀 대항 게임쇼 - 서버
// Node.js + Express + Socket.io, 방 정보는 메모리에 저장 (서버 재시작 시 초기화)
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { pingInterval: 10000, pingTimeout: 20000 });
const PUB = path.join(__dirname, 'public');

app.use(express.json());
app.use(express.static(PUB, { extensions: ['html'] }));
app.get('/host/:code', (req, res) => res.sendFile(path.join(PUB, 'host.html')));
app.get('/play/:code', (req, res) => res.sendFile(path.join(PUB, 'play.html')));
app.get('/remote/:code', (req, res) => res.sendFile(path.join(PUB, 'remote.html')));
app.get('/healthz', (req, res) => res.send('ok'));

function baseUrl(req) {
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  return `${proto}://${req.get('host')}`;
}

app.get('/qr/:kind/:code.png', async (req, res) => {
  const room = rooms.get(req.params.code);
  if (!room) return res.status(404).end();
  let url;
  if (req.params.kind === 'play') url = `${baseUrl(req)}/play/${room.code}`;
  else if (req.params.kind === 'remote' && req.query.k === room.key) url = `${baseUrl(req)}/remote/${room.code}?k=${room.key}`;
  else return res.status(403).end();
  try {
    const buf = await QRCode.toBuffer(url, { width: 640, margin: 1, color: { dark: '#111111', light: '#ffffff' } });
    res.type('png').send(buf);
  } catch (e) { res.status(500).end(); }
});

app.post('/api/rooms', (req, res) => {
  const room = createRoom();
  res.json({ code: room.code, key: room.key });
});

// ---------------- 게임 정의 ----------------
const GAMES = [
  {
    id: 'target', name: '과녁 명중', emoji: '🎯', limit: 45, kind: 'solo', better: 'high',
    tagline: '두 번 탭으로 조준하는 3발 사격',
    rules: ['세로선이 좌우로 움직일 때 탭 → 가로 위치 고정', '가로선이 위아래로 움직일 때 탭 → 세로 위치 고정', '총 3발, 발마다 빨라져요 · 한가운데 10점'],
  },
  {
    id: 't82', name: '블라인드 8.2초', emoji: '⏱️', limit: 30, kind: 'solo', better: 'low',
    tagline: '3초 뒤 시계가 사라진다',
    rules: ['START를 누르면 시계가 돌아가요', '3초가 지나면 숫자가 가려져요', '속으로 세다가 정확히 8.2초에 STOP! (기회 1번)'],
  },
  {
    id: 'n16', name: '1→16 스피드', emoji: '🔢', limit: 45, kind: 'solo', better: 'low',
    tagline: '섞인 숫자판을 1부터 16까지',
    rules: ['4×4 판에 섞인 숫자를 1부터 순서대로 탭', '틀리게 누르면 +1초 벌칙', '가장 빨리 16을 누른 사람이 1등'],
  },
  {
    id: 'r16', name: '16→1 셔플', emoji: '🌀', limit: 60, kind: 'solo', better: 'low',
    tagline: '거꾸로 + 누를 때마다 판이 섞인다 (변형)',
    rules: ['이번엔 16부터 1까지 거꾸로!', '하나 누를 때마다 남은 숫자가 전부 자리를 바꿔요', '틀리면 +1초 벌칙'],
  },
  {
    id: 'horse', name: '경마 레이스', emoji: '🏇', limit: 45, kind: 'team',
    tagline: '팀원 모두의 탭이 우리 팀 말의 속도',
    rules: ['폰의 큰 버튼을 탭할수록 우리 팀 말이 달려요', '속도는 팀원 평균 탭 수로 계산 (인원 차이 공정)', '결승선 먼저 통과한 순서대로 순위 결정'],
  },
];

const TEAM_COLORS = ['#ff5a5f', '#2f9bff', '#ffc83d', '#2ecc71', '#a66bff', '#ff8a3d', '#1fd1c1', '#ff6fb5'];
const TEAM_NAMES = ['레드', '블루', '옐로', '그린', '퍼플', '오렌지', '민트', '핑크'];

// ---------------- 방 관리 ----------------
const rooms = new Map();

function makeTeams(n) {
  return Array.from({ length: n }, (_, i) => ({ id: i, name: `${TEAM_NAMES[i]}팀`, color: TEAM_COLORS[i], total: 0 }));
}

function createRoom() {
  let code;
  do { code = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(code));
  const room = {
    code,
    key: crypto.randomBytes(6).toString('hex'),
    title: '회식 팀 대항 게임쇼',
    teams: makeTeams(4),
    players: new Map(),
    phase: 'lobby',
    played: [],
    cur: null,
    game: null,
    hideResults: false,
    lastResult: null,
    finalStep: 0,
    draw: { prizes: ['스타벅스 기프티콘', '치킨 기프티콘', '편의점 상품권'], winners: [], excludeWinners: true, last: null },
    timers: [],
    touched: Date.now(),
  };
  rooms.set(code, room);
  return room;
}

// 12시간 이상 쓰지 않은 방 정리
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.touched > 12 * 3600 * 1000) { clearTimers(r); rooms.delete(code); }
}, 30 * 60 * 1000);

function clearTimers(room) {
  room.timers.forEach((t) => { clearTimeout(t); clearInterval(t); });
  room.timers = [];
}

function publicState(room) {
  const g = room.game;
  return {
    code: room.code,
    title: room.title,
    phase: room.phase,
    games: GAMES.map((x) => ({ id: x.id, name: x.name, emoji: x.emoji, tagline: x.tagline, rules: x.rules, limit: x.limit, kind: x.kind })),
    played: room.played,
    cur: room.cur,
    teams: room.teams.map((t) => ({ ...t, members: [...room.players.values()].filter((p) => p.team === t.id).length })),
    players: [...room.players.values()].map((p) => ({ pid: p.pid, name: p.name, team: p.team, online: p.online, pts: p.pts })),
    hideResults: room.hideResults,
    game: g && {
      id: g.id,
      remainingMs: g.endAt ? Math.max(0, g.endAt - Date.now()) : null,
      countdownMs: g.goAt ? Math.max(0, g.goAt - Date.now()) : null,
      participants: g.participants,
      submitted: Object.keys(g.subs),
    },
    result: room.phase === 'result' || room.phase === 'standings' ? room.lastResult : null,
    finalStep: room.finalStep,
    final: room.phase === 'final' ? finalData(room) : null,
    draw: { prizes: room.draw.prizes, winners: room.draw.winners, excludeWinners: room.draw.excludeWinners, last: room.draw.last },
  };
}

function broadcast(room) {
  room.touched = Date.now();
  io.to(room.code).emit('state', publicState(room));
}

// ---------------- 진행 흐름 ----------------
function onlinePlayers(room) {
  return [...room.players.values()].filter((p) => p.online && p.team != null);
}

function startIntro(room, idx) {
  clearTimers(room);
  room.cur = idx;
  room.phase = 'intro';
  room.game = { id: GAMES[idx].id, subs: {}, participants: [], goAt: null, endAt: null };
  broadcast(room);
}

function startCountdown(room) {
  const g = room.game;
  room.phase = 'countdown';
  g.participants = onlinePlayers(room).map((p) => p.pid);
  g.goAt = Date.now() + 3500;
  room.timers.push(setTimeout(() => startPlay(room), 3500));
  broadcast(room);
}

function startPlay(room) {
  const def = GAMES[room.cur];
  const g = room.game;
  room.phase = 'play';
  g.goAt = null;
  g.startAt = Date.now();
  g.endAt = Date.now() + def.limit * 1000;
  room.timers.push(setTimeout(() => endGame(room), def.limit * 1000));
  if (def.id === 'horse') startRace(room);
  broadcast(room);
}

function nextUnplayed(room) {
  for (let i = 0; i < GAMES.length; i++) if (!room.played.includes(i)) return i;
  return -1;
}

function hostNext(room) {
  switch (room.phase) {
    case 'lobby': room.phase = 'board'; break;
    case 'board': {
      const i = nextUnplayed(room);
      if (i === -1) { room.phase = 'final'; room.finalStep = 0; } else return startIntro(room, i);
      break;
    }
    case 'intro': return startCountdown(room);
    case 'countdown': return;
    case 'play': return endGame(room);
    case 'result': room.phase = room.hideResults ? 'board' : 'standings'; break;
    case 'standings': room.phase = 'board'; break;
    case 'final': {
      // 꼴찌부터 1등까지 한 팀씩 공개 → 마지막 단계에 개인 MVP
      room.finalStep = Math.min(room.finalStep + 1, finalData(room).teams.length + 1);
      break;
    }
    case 'draw': return doDraw(room);
  }
  broadcast(room);
}

// ---------------- 제출/채점 ----------------
function validate(def, data) {
  const v = Number(data && data.value);
  if (!Number.isFinite(v)) return null;
  switch (def.id) {
    case 'target': return v >= 0 && v <= 30 ? Math.round(v) : null;
    case 't82': return v > 300 && v < 60000 ? Math.round(v) : null; // 누른 시간(ms)
    case 'n16': case 'r16': return v >= 1500 && v < 200000 ? Math.round(v) : null; // 걸린 시간(ms, 벌칙 포함)
  }
  return null;
}

function scoreKey(def, raw) {
  if (def.id === 't82') return Math.abs(raw - 8200); // 오차, 낮을수록 좋음
  return raw;
}

function formatRecord(def, raw) {
  if (raw == null) return '미제출';
  switch (def.id) {
    case 'target': return `${raw}점`;
    case 't82': { const d = (raw - 8200) / 1000; return `${(raw / 1000).toFixed(2)}초 (${d >= 0 ? '+' : ''}${d.toFixed(2)})`; }
    case 'n16': case 'r16': return `${(raw / 1000).toFixed(2)}초`;
  }
  return String(raw);
}

function rankPoints(rank, n) {
  if (n <= 1) return 100;
  return Math.round(100 - ((rank - 1) * 90) / (n - 1));
}

function endGame(room) {
  if (room.phase !== 'play') return;
  clearTimers(room);
  const def = GAMES[room.cur];
  const g = room.game;
  let result;

  if (def.kind === 'team') result = scoreHorse(room);
  else {
    const entries = g.participants.map((pid) => {
      const p = room.players.get(pid);
      const raw = g.subs[pid] != null ? g.subs[pid] : null;
      return { pid, name: p ? p.name : '?', team: p ? p.team : null, raw, key: raw == null ? null : scoreKey(def, raw) };
    });
    const valid = entries.filter((e) => e.key != null);
    valid.sort((a, b) => (def.better === 'high' ? b.key - a.key : a.key - b.key));
    let rank = 0, prev = null;
    valid.forEach((e, i) => { if (e.key !== prev) { rank = i + 1; prev = e.key; } e.rank = rank; e.pts = rankPoints(rank, valid.length); });
    entries.forEach((e) => { if (e.key == null) { e.rank = null; e.pts = 0; } });

    const teamRows = room.teams.map((t) => {
      const mem = entries.filter((e) => e.team === t.id);
      if (!mem.length) return null;
      const avg = Math.round(mem.reduce((s, e) => s + e.pts, 0) / mem.length);
      return { id: t.id, name: t.name, color: t.color, score: avg, n: mem.length };
    }).filter(Boolean);

    teamRows.forEach((r) => { room.teams[r.id].total += r.score; });
    entries.forEach((e) => { const p = room.players.get(e.pid); if (p) p.pts += e.pts; });

    result = {
      game: def.id,
      teams: teamRows.sort((a, b) => b.score - a.score),
      players: [...valid, ...entries.filter((e) => e.key == null)].map((e) => ({
        pid: e.pid, name: e.name, team: e.team, rank: e.rank, pts: e.pts, record: formatRecord(def, e.raw),
      })),
    };
  }

  if (!room.played.includes(room.cur)) room.played.push(room.cur);
  room.lastResult = result;
  room.game.endAt = null;
  room.phase = 'result';
  broadcast(room);
}

// ---------------- 경마 ----------------
function startRace(room) {
  const g = room.game;
  const teamIds = [...new Set(g.participants.map((pid) => room.players.get(pid)?.team).filter((t) => t != null))];
  g.race = {
    lanes: teamIds.sort((a, b) => a - b).map((id) => ({ id, pos: 0, size: g.participants.filter((pid) => room.players.get(pid)?.team === id).length, finishedAt: null, pending: 0 })),
    taps: {},
    rate: {},
    firstFinish: null,
  };
  const tick = setInterval(() => raceTick(room), 100);
  room.timers.push(tick);
}

function raceTick(room) {
  const g = room.game;
  if (!g || !g.race || room.phase !== 'play') return;
  const r = g.race;
  const now = Date.now();
  for (const lane of r.lanes) {
    if (lane.finishedAt) { lane.pending = 0; continue; }
    // 팀원 1인당 평균 탭 → 이동. 초당 6탭이면 약 20초 완주
    const step = (lane.pending / Math.max(1, lane.size)) * 0.85 * (0.9 + Math.random() * 0.25);
    lane.pending = 0;
    lane.pos = Math.min(100, lane.pos + step);
    if (lane.pos >= 100) { lane.finishedAt = now; if (!r.firstFinish) r.firstFinish = now; }
  }
  io.to(room.code).emit('race', { lanes: r.lanes.map((l) => ({ id: l.id, pos: l.pos, done: !!l.finishedAt })) });
  const allDone = r.lanes.every((l) => l.finishedAt);
  if (allDone || (r.firstFinish && now - r.firstFinish > 8000)) {
    room.timers.push(setTimeout(() => endGame(room), 1200));
    r.firstFinish = -1; // 종료 예약됨 표시
    r.lanes.forEach((l) => { if (!l.finishedAt) l.frozen = true; });
  }
}

function scoreHorse(room) {
  const g = room.game;
  const r = g.race || { lanes: [], taps: {} };
  const order = [...r.lanes].sort((a, b) => {
    if (a.finishedAt && b.finishedAt) return a.finishedAt - b.finishedAt;
    if (a.finishedAt) return -1;
    if (b.finishedAt) return 1;
    return b.pos - a.pos;
  });
  const teamRows = order.map((l, i) => {
    const t = room.teams[l.id];
    return { id: l.id, name: t.name, color: t.color, score: rankPoints(i + 1, order.length), n: l.size, pos: Math.round(l.pos) };
  });
  teamRows.forEach((row) => { room.teams[row.id].total += row.score; });
  const players = g.participants.map((pid) => {
    const p = room.players.get(pid);
    const taps = r.taps[pid] || 0;
    const row = teamRows.find((x) => x.id === p?.team);
    const pts = taps > 0 && row ? row.score : 0;
    if (p) p.pts += pts;
    return { pid, name: p ? p.name : '?', team: p ? p.team : null, taps, pts, record: `${taps}탭` };
  }).sort((a, b) => b.taps - a.taps);
  players.forEach((p, i) => { p.rank = p.taps > 0 ? i + 1 : null; });
  return { game: 'horse', teams: teamRows, players };
}

// ---------------- 최종 발표 / 추첨 ----------------
function finalData(room) {
  const teams = room.teams
    .map((t) => ({ id: t.id, name: t.name, color: t.color, total: t.total, members: [...room.players.values()].filter((p) => p.team === t.id).length }))
    .filter((t) => t.members > 0 || t.total > 0)
    .sort((a, b) => b.total - a.total);
  teams.forEach((t, i) => { t.rank = i + 1; });
  const mvp = [...room.players.values()].sort((a, b) => b.pts - a.pts).slice(0, 3).map((p) => ({ name: p.name, team: p.team, pts: p.pts }));
  return { teams, mvp };
}

function doDraw(room) {
  const d = room.draw;
  let pool = [...room.players.values()].filter((p) => p.team != null);
  if (d.excludeWinners) pool = pool.filter((p) => !d.winners.some((w) => w.pid === p.pid));
  if (!pool.length) { d.last = { empty: true, at: Date.now() }; return broadcast(room); }
  const w = pool[crypto.randomInt(pool.length)];
  const prize = d.prizes[d.winners.length] || '행운상';
  const entry = { pid: w.pid, name: w.name, team: w.team, prize, at: Date.now() };
  d.winners.push(entry);
  d.last = entry;
  broadcast(room);
}

// ---------------- 소켓 ----------------
io.on('connection', (socket) => {
  let room = null;
  let role = null; // 'host' | 'player'
  let pid = null;

  const isHost = () => role === 'host' && room;

  socket.on('host:join', ({ code, key } = {}, cb) => {
    const r = rooms.get(String(code));
    if (!r || r.key !== key) return cb && cb({ ok: false });
    room = r; role = 'host';
    socket.join(r.code);
    cb && cb({ ok: true });
    socket.emit('state', publicState(r));
  });

  socket.on('player:hello', ({ code, pid: savedPid } = {}, cb) => {
    const r = rooms.get(String(code));
    if (!r) return cb && cb({ ok: false, reason: 'noroom' });
    room = r; role = 'player';
    socket.join(r.code);
    const p = savedPid && r.players.get(savedPid);
    if (p) { pid = p.pid; p.online = true; p.sid = socket.id; cb && cb({ ok: true, joined: true, pid }); broadcast(r); }
    else { cb && cb({ ok: true, joined: false }); socket.emit('state', publicState(r)); }
  });

  socket.on('player:join', ({ name, team } = {}, cb) => {
    if (!room || role !== 'player') return cb && cb({ ok: false });
    name = String(name || '').trim().slice(0, 12);
    if (!name) return cb && cb({ ok: false, reason: '이름을 입력해 주세요' });
    team = Number(team);
    if (!(team >= 0 && team < room.teams.length)) team = autoTeam(room);
    pid = crypto.randomBytes(5).toString('hex');
    room.players.set(pid, { pid, name, team, online: true, sid: socket.id, pts: 0 });
    cb && cb({ ok: true, pid });
    broadcast(room);
  });

  socket.on('player:team', ({ team } = {}) => {
    const p = room && pid && room.players.get(pid);
    if (!p || !['lobby', 'board'].includes(room.phase)) return;
    team = Number(team);
    if (team >= 0 && team < room.teams.length) { p.team = team; broadcast(room); }
  });

  socket.on('player:submit', (data) => {
    if (!room || !pid || room.phase !== 'play') return;
    const g = room.game; const def = GAMES[room.cur];
    if (def.kind !== 'solo' || !g.participants.includes(pid) || g.subs[pid] != null) return;
    const v = validate(def, data);
    if (v == null) return;
    g.subs[pid] = v;
    socket.emit('my:record', { record: formatRecord(def, v) });
    broadcast(room);
    if (g.participants.every((x) => g.subs[x] != null || !room.players.get(x)?.online)) {
      room.timers.push(setTimeout(() => endGame(room), 1500));
    }
  });

  socket.on('horse:tap', ({ n } = {}) => {
    if (!room || !pid || room.phase !== 'play') return;
    const g = room.game;
    if (!g.race || !g.participants.includes(pid)) return;
    const p = room.players.get(pid);
    const lane = g.race.lanes.find((l) => l.id === p.team);
    if (!lane || lane.finishedAt || lane.frozen) return;
    // 초당 15탭 상한 (오토클릭 방지)
    const now = Date.now();
    const rt = g.race.rate[pid] || (g.race.rate[pid] = { t: now, c: 0 });
    if (now - rt.t > 1000) { rt.t = now; rt.c = 0; }
    const allowed = Math.max(0, Math.min(Number(n) || 0, 15 - rt.c));
    rt.c += allowed;
    lane.pending += allowed;
    g.race.taps[pid] = (g.race.taps[pid] || 0) + allowed;
  });

  // ----- 진행자 명령 -----
  socket.on('host:cmd', (msg = {}) => {
    if (!isHost()) return;
    const r = room;
    switch (msg.type) {
      case 'next': hostNext(r); break;
      case 'goto': {
        clearTimers(r);
        if (r.phase === 'play' || r.phase === 'countdown') { r.game = null; }
        if (['lobby', 'board', 'standings', 'final', 'draw'].includes(msg.phase)) {
          r.phase = msg.phase;
          if (msg.phase === 'final') r.finalStep = 0;
          broadcast(r);
        }
        break;
      }
      case 'game': {
        const i = Number(msg.index);
        if (i >= 0 && i < GAMES.length && !['play', 'countdown'].includes(r.phase)) startIntro(r, i);
        break;
      }
      case 'teams': {
        const n = Math.max(2, Math.min(8, Number(msg.n) || 4));
        if (r.played.length) break; // 게임 시작 후에는 팀 수 변경 불가
        const old = r.teams;
        r.teams = makeTeams(n).map((t, i) => (old[i] ? { ...t, name: old[i].name } : t));
        for (const p of r.players.values()) if (p.team >= n) p.team = autoTeam(r);
        broadcast(r);
        break;
      }
      case 'rename': {
        const t = r.teams[Number(msg.team)];
        const name = String(msg.name || '').trim().slice(0, 10);
        if (t && name) { t.name = name; broadcast(r); }
        break;
      }
      case 'title': { const s = String(msg.title || '').trim().slice(0, 30); if (s) { r.title = s; broadcast(r); } break; }
      case 'shuffle': {
        const list = [...r.players.values()].sort(() => Math.random() - 0.5);
        list.forEach((p, i) => { p.team = i % r.teams.length; });
        broadcast(r);
        break;
      }
      case 'kick': { r.players.delete(String(msg.pid)); broadcast(r); break; }
      case 'hide': { r.hideResults = !!msg.value; broadcast(r); break; }
      case 'reset': {
        clearTimers(r);
        r.teams.forEach((t) => { t.total = 0; });
        for (const p of r.players.values()) p.pts = 0;
        r.played = []; r.game = null; r.lastResult = null; r.cur = null; r.phase = 'lobby';
        broadcast(r);
        break;
      }
      case 'drawSettings': {
        if (Array.isArray(msg.prizes)) r.draw.prizes = msg.prizes.map((s) => String(s).trim().slice(0, 30)).filter(Boolean).slice(0, 30);
        if (typeof msg.excludeWinners === 'boolean') r.draw.excludeWinners = msg.excludeWinners;
        if (msg.clear) { r.draw.winners = []; r.draw.last = null; }
        broadcast(r);
        break;
      }
      case 'draw': doDraw(r); break;
    }
  });

  socket.on('disconnect', () => {
    if (room && role === 'player' && pid) {
      const p = room.players.get(pid);
      if (p && p.sid === socket.id) { p.online = false; broadcast(room); }
    }
  });
});

function autoTeam(room) {
  const counts = room.teams.map((t) => [...room.players.values()].filter((p) => p.team === t.id).length);
  return counts.indexOf(Math.min(...counts));
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`게임쇼 서버 실행 중: http://localhost:${PORT}`));
