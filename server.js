// 연수원랜드 - 서버 (개인전 기본, 팀전 선택 가능)
// Node.js + Express + Socket.io, 방 정보는 메모리에 저장 (서버 재시작 시 초기화)
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  pingInterval: 10000, pingTimeout: 25000,
  // 잠깐 끊겼다 다시 붙으면(2분 이내) 놓친 메시지까지 복구
  connectionStateRecovery: { maxDisconnectionDuration: 2 * 60 * 1000, skipMiddlewares: true },
});
const PUB = path.join(__dirname, 'public');

app.use(express.json({ limit: '300kb' }));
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
  try { res.type('png').send(await QRCode.toBuffer(url, { width: 640, margin: 1 })); } catch (e) { res.status(500).end(); }
});
app.post('/api/rooms', (req, res) => { const r = createRoom(); res.json({ code: r.code, key: r.key }); });
// 진행자 '이전 방' 확인: 방이 살아 있고 열쇠가 맞는지
app.get('/api/rooms/:code/check', (req, res) => {
  const r = rooms.get(req.params.code);
  res.json({ exists: !!r, ok: !!r && r.key === req.query.k, players: r ? r.players.size : 0, played: r ? r.played.length : 0 });
});
// 서버가 재시작돼 방이 사라졌을 때, 진행자 브라우저에 저장된 백업으로 같은 방 번호를 되살림
app.post('/api/rooms/restore', (req, res) => {
  const snap = req.body && req.body.snapshot;
  if (!snap || !/^\d{4}$/.test(String(snap.code)) || typeof snap.key !== 'string') return res.status(400).json({ ok: false, reason: '백업 데이터가 올바르지 않아요' });
  const ex = rooms.get(snap.code);
  if (ex) return ex.key === snap.key ? res.json({ ok: true, existed: true }) : res.status(409).json({ ok: false, reason: '같은 방 번호를 다른 방이 쓰고 있어요' });
  restoreRoom(snap);
  res.json({ ok: true, restored: true });
});

// ---------------- 게임 정의 ----------------
// type: skill(폰에서 기록 제출) | halli(서버 진행) | bet(서프라이즈 배팅)
const GAMES = [
  { id: 'target', name: '과녁 명중', emoji: '🎯', type: 'skill', limit: 45, cd: 3,
    tagline: '두 번 탭으로 조준하는 3발 사격',
    rules: ['세로선이 좌우로 움직일 때 탭 → 가로 위치 고정', '가로선이 위아래로 움직일 때 탭 → 세로 위치 고정', '3발, 발마다 빨라져요'],
    scoring: '중심에서 가까운 거리 합계로 순위 → '+'기록 순위를 정규분포 점수로: 1등 100점 · 꼴찌 60점 · 동점은 높은 점수 · 미참여 50점' },
  { id: 't82', name: '블라인드 8.2초', emoji: '⏱️', type: 'skill', limit: 25, cd: 5,
    tagline: '3초 뒤 시계가 사라진다',
    rules: ['카운트다운이 끝나면 모두 동시에 시계가 자동으로 시작돼요', '3초가 지나면 숫자가 가려져요', '정확히 8.2초라고 생각될 때 STOP!'],
    scoring: '8.2초와의 오차가 작은 순 → '+'기록 순위를 정규분포 점수로: 1등 100점 · 꼴찌 60점 · 동점은 높은 점수 · 미참여 50점' },
  { id: 'n16', name: '1→16 스피드', emoji: '🔢', type: 'skill', limit: 45, cd: 3,
    tagline: '섞인 숫자판을 1부터 16까지',
    rules: ['4×4 판에 섞인 숫자를 1부터 순서대로 탭', '틀리게 누르면 +1초 벌칙'],
    scoring: '걸린 시간(벌칙 포함) 짧은 순 → '+'기록 순위를 정규분포 점수로: 1등 100점 · 꼴찌 60점 · 동점은 높은 점수 · 미참여 50점' },
  { id: 'shake', name: '맥주 뚜껑 따기', emoji: '🍺', type: 'bet', surprise: true, limit: 25, cd: 3,
    tagline: '서프라이즈! 적게 걸면 안전하게, 많이 걸면 짜릿하게',
    rules: ['내 점수의 10~50%를 걸어요', '뚜껑 따기 버튼을 누르면 5초 뒤에 결과가 나와요', '당첨 확률 = 100% − 배팅 비율 (10% 걸면 90%, 50% 걸면 50%)'],
    scoring: '당첨 +배팅 점수 / 꽝 −배팅 점수 · 이 게임에 불참한 사람은 50점' },
  { id: 'r16', name: '16→1 셔플', emoji: '🌀', type: 'skill', limit: 60, cd: 3,
    tagline: '거꾸로 + 누를 때마다 판이 섞인다',
    rules: ['이번엔 16부터 1까지 거꾸로!', '하나 누를 때마다 남은 숫자가 전부 자리를 바꿔요', '틀리면 +1초 벌칙'],
    scoring: '걸린 시간(벌칙 포함) 짧은 순 → '+'기록 순위를 정규분포 점수로: 1등 100점 · 꼴찌 60점 · 동점은 높은 점수 · 미참여 50점' },
  { id: 'halli', name: '할리갈리', emoji: '🔔', type: 'halli', limit: 90, cd: 3,
    tagline: 'AI 두 명의 카드 대결, 과일 5개면 종을 쳐라!',
    rules: ['AI 알파와 AI 베타가 번갈아 카드를 뒤집어요', '보이는 두 카드에서 같은 과일이 딱 5개가 되면 🔔 종을 탭!', '아닐 때 치면 -5점 · 총 4번의 종 라운드'],
    scoring: '라운드마다 빨리 친 순서대로 득점, 헛종 감점 → 합계 순 → '+'기록 순위를 정규분포 점수로: 1등 100점 · 꼴찌 60점 · 동점은 높은 점수 · 미참여 50점' },
  { id: 'hoop', name: '움직이는 농구골대', emoji: '🏀', type: 'skill', limit: 30, cd: 3, play: 20,
    tagline: '20초 동안 몇 골?',
    rules: ['골대가 좌우로 움직여요', '공을 위로 쓸어올려 던지기 (옆으로 비스듬히 쓸면 방향 조절)', '넣을 때마다 골대가 빨라져요'],
    scoring: '골 수 많은 순 (같으면 마지막 골이 빠른 순) → '+'기록 순위를 정규분포 점수로: 1등 100점 · 꼴찌 60점 · 동점은 높은 점수 · 미참여 50점' },
  { id: 'gugu', name: '구구단 스피드', emoji: '✖️', type: 'skill', limit: 50, cd: 3, play: 45,
    tagline: '10문제를 누가 제일 빨리?',
    rules: ['구구단 문제의 답을 4개 중에서 골라요', '10문제를 맞히면 끝 · 오답은 1개당 +3초', '45초 안에 못 끝내면 남은 문제 1개당 +5초'],
    scoring: '10문제 푼 시간 짧은 순 (오답 1개당 +3초) → '+'기록 순위를 정규분포 점수로: 1등 100점 · 꼴찌 60점 · 동점은 높은 점수 · 미참여 50점' },
  { id: 'horse', name: '경마 배팅', emoji: '🏇', type: 'bet', surprise: true, limit: 40, cd: 3,
    tagline: '마지막 서프라이즈! 내 점수를 걸고 말을 고르세요',
    rules: ['4마리 중 한 마리를 고르고, 내 점수의 0~100%(올인)를 걸어요', '레이스는 완전히 운! 역전과 이변이 일어나요', '내 말의 순위에 따라 점수가 달라져요'],
    scoring: '1등 +100% · 2등 +50% · 3등 −50% · 4등 −100% (배팅 점수 기준) · 0%면 점수 변동 없음' },
];

const TEAM_COLORS = ['#ff5a5f', '#2f9bff', '#ffc83d', '#2ecc71', '#a66bff', '#ff8a3d', '#1fd1c1', '#ff6fb5'];
const TEAM_NAMES = ['레드', '블루', '옐로', '그린', '퍼플', '오렌지', '민트', '핑크'];
const HORSES = [
  { id: 0, name: '번개', color: '#ffd34d' }, { id: 1, name: '질풍', color: '#2f9bff' },
  { id: 2, name: '천둥', color: '#ff5a5f' }, { id: 3, name: '흑룡', color: '#a66bff' },
];
const FRUITS = ['🍓', '🍌', '🍋', '🍇'];

// ---------------- 방 ----------------
const rooms = new Map();
const makeTeams = (n) => Array.from({ length: n }, (_, i) => ({ id: i, name: `${TEAM_NAMES[i]}팀`, color: TEAM_COLORS[i] }));

function createRoom(fixedCode) {
  let code = fixedCode;
  if (!code) do { code = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(code));
  const room = {
    code, key: crypto.randomBytes(6).toString('hex'), title: '연수원랜드',
    mode: 'solo', teams: makeTeams(4), players: new Map(),
    phase: 'lobby', played: [], cur: null, game: null, hideResults: false, lastResult: null, finalStep: 0,
    draw: { prizes: ['스타벅스 기프티콘', '치킨 기프티콘', '편의점 상품권'], winners: [], excludeWinners: true, last: null },
    timers: [], touched: Date.now(),
  };
  rooms.set(code, room);
  return room;
}
function snapshot(room) {
  return {
    v: 1, code: room.code, key: room.key, title: room.title, mode: room.mode, teams: room.teams,
    players: [...room.players.values()].map((p) => ({ pid: p.pid, name: p.name, team: p.team, pts: p.pts })),
    played: room.played, hideResults: room.hideResults, draw: room.draw, savedAt: Date.now(),
  };
}
function restoreRoom(s) {
  const room = createRoom(String(s.code));
  room.key = s.key;
  room.title = String(s.title || room.title).slice(0, 30);
  room.mode = s.mode === 'team' ? 'team' : 'solo';
  if (Array.isArray(s.teams) && s.teams.length >= 2) room.teams = makeTeams(Math.min(8, s.teams.length)).map((t, i) => ({ ...t, name: String(s.teams[i].name || t.name).slice(0, 10) }));
  for (const p of (s.players || []).slice(0, 300)) {
    if (!p || !p.pid) continue;
    room.players.set(String(p.pid), { pid: String(p.pid), name: String(p.name).slice(0, 12), team: Number(p.team) || 0, online: false, sid: null, pts: Math.max(0, Math.round(Number(p.pts) || 0)) });
  }
  room.played = (s.played || []).map(Number).filter((i) => i >= 0 && i < GAMES.length);
  room.hideResults = !!s.hideResults;
  if (s.draw && Array.isArray(s.draw.prizes)) room.draw = { prizes: s.draw.prizes.slice(0, 30), winners: (s.draw.winners || []).slice(0, 100), excludeWinners: s.draw.excludeWinners !== false, last: null };
  room.phase = room.played.length ? 'board' : 'lobby';
  return room;
}
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.touched > 12 * 3600 * 1000) { clearTimers(r); rooms.delete(code); }
}, 30 * 60 * 1000);

function clearTimers(room) { room.timers.forEach((t) => { clearTimeout(t); clearInterval(t); }); room.timers = []; }
const later = (room, ms, fn) => room.timers.push(setTimeout(fn, ms));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const ri = (n) => Math.floor(Math.random() * n);

function ranking(room) {
  const list = [...room.players.values()].sort((a, b) => b.pts - a.pts);
  let rank = 0, prev = null;
  list.forEach((p, i) => { if (p.pts !== prev) { rank = i + 1; prev = p.pts; } p.rank = rank; });
  return list;
}
function teamTable(room) {
  return room.teams.map((t) => {
    const mem = [...room.players.values()].filter((p) => p.team === t.id);
    return { id: t.id, name: t.name, color: t.color, members: mem.length, total: mem.length ? Math.round(mem.reduce((s, p) => s + p.pts, 0) / mem.length) : 0 };
  }).filter((t) => t.members > 0).sort((a, b) => b.total - a.total);
}
const BET_RANGE = { shake: [10, 50], horse: [0, 100] }; // 배팅 가능 비율(%)
const NOSHOW = 50; // 미참여 점수

function publicState(room) {
  const g = room.game;
  const def = room.cur != null ? GAMES[room.cur] : null;
  ranking(room);
  return {
    code: room.code, title: room.title, mode: room.mode, phase: room.phase,
    games: GAMES.map(({ id, name, emoji, tagline, rules, scoring, limit, type, surprise, cd, play }) => ({ id, name, emoji, tagline, rules, scoring, limit, type, surprise, cd, play })),
    played: room.played, cur: room.cur,
    teams: room.teams.map((t) => ({ ...t, members: [...room.players.values()].filter((p) => p.team === t.id).length })),
    teamTable: teamTable(room),
    players: [...room.players.values()].map((p) => ({ pid: p.pid, name: p.name, team: p.team, online: p.online, pts: p.pts, rank: p.rank })),
    hideResults: room.hideResults,
    game: g && {
      id: g.id,
      remainingMs: g.endAt ? Math.max(0, g.endAt - Date.now()) : null,
      countdownMs: g.goAt ? Math.max(0, g.goAt - Date.now()) : null,
      participants: g.participants,
      submitted: Object.keys(g.subs),
      bets: def && def.type === 'bet' ? Object.values(g.bets).filter((b) => b.pct > 0).length : null,
      betHorses: def && def.id === 'horse' ? HORSES.map((h) => Object.values(g.bets).filter((b) => b.horse === h.id).length) : null,
      reveals: def && def.id === 'shake' ? (g.reveals || {}) : null,
      opened: def && def.id === 'shake' ? Object.keys(g.shake || {}) : null,
    },
    horses: HORSES,
    fruits: FRUITS,
    result: ['result', 'standings'].includes(room.phase) ? room.lastResult : null,
    finalStep: room.finalStep,
    final: room.phase === 'final' ? finalData(room) : null,
    draw: room.draw,
  };
}
// 많은 사람이 한꺼번에 들어와도 서버가 버티도록 상태 전송을 짧게 묶어서 보냄
function broadcast(room) {
  room.touched = Date.now();
  if (room._bt) return;
  room._bt = setTimeout(() => {
    room._bt = null;
    if (!rooms.has(room.code)) return;
    io.to(room.code).emit('state', publicState(room));
    io.to(room.code + ':host').emit('snapshot', snapshot(room)); // 진행자 브라우저에 자동 백업
  }, 60);
}
const onlinePlayers = (room) => [...room.players.values()].filter((p) => p.online);

// ---------------- 진행 흐름 ----------------
function startIntro(room, idx) {
  clearTimers(room);
  room.cur = idx; room.phase = 'intro';
  room.game = { id: GAMES[idx].id, subs: {}, bets: {}, participants: [], goAt: null, endAt: null };
  broadcast(room);
}
function startBet(room) { room.phase = 'bet'; broadcast(room); }
function startCountdown(room) {
  const def = GAMES[room.cur], g = room.game;
  room.phase = 'countdown';
  g.participants = onlinePlayers(room).map((p) => p.pid);
  const ms = def.cd * 1000 + 400;
  g.goAt = Date.now() + ms;
  later(room, ms, () => startPlay(room));
  broadcast(room);
}
function startPlay(room) {
  const def = GAMES[room.cur], g = room.game;
  room.phase = 'play'; g.goAt = null; g.startAt = Date.now();
  g.endAt = Date.now() + def.limit * 1000;
  later(room, def.limit * 1000, () => endGame(room));
  if (def.id === 'halli') startHalli(room);
  if (def.id === 'horse') startRace(room);
  if (def.id === 'shake') startShake(room);
  broadcast(room);
}
const nextUnplayed = (room) => GAMES.findIndex((_, i) => !room.played.includes(i));

function hostNext(room) {
  switch (room.phase) {
    case 'lobby': room.phase = 'board'; break;
    case 'board': {
      const i = nextUnplayed(room);
      if (i === -1) { room.phase = 'final'; room.finalStep = 0; break; }
      return startIntro(room, i);
    }
    case 'intro': return GAMES[room.cur].type === 'bet' ? startBet(room) : startCountdown(room);
    case 'bet': return startCountdown(room);
    case 'countdown': return;
    case 'play': return endGame(room);
    case 'result': room.phase = room.hideResults ? 'board' : 'standings'; break;
    case 'standings': room.phase = 'board'; break;
    case 'final': room.finalStep = Math.min(room.finalStep + 1, finalSteps(room)); break;
    case 'draw': return doDraw(room);
  }
  broadcast(room);
}

// ---------------- 실력 게임 채점 (정규분포 점수) ----------------
// 각 기록을 key(낮을수록 좋음)로 바꾼 뒤, 순위를 정규분포 분위수로 환산해 점수를 매긴다.
const TARGET_PTS = [30, 27, 24, 21, 18, 15, 12, 9, 6, 3, 0];
function scoreSkill(def, d) {
  switch (def.id) {
    case 'target': {
      const dist = Array.isArray(d.dist) ? d.dist.slice(0, 3).map(Number) : null; // 중심~탄착 거리 / 반지름
      if (!dist || dist.length !== 3 || !dist.every((x) => x >= 0 && x < 3)) return null;
      const rings = dist.map((x) => TARGET_PTS[Math.min(10, Math.floor(x * 10))]);
      return { key: dist.reduce((a, x) => a + Math.min(x, 1.2), 0), record: `${rings.join('+')} = ${rings.reduce((a, b) => a + b, 0)}점` };
    }
    case 't82': {
      const ms = Number(d.ms); if (!(ms > 300 && ms < 30000)) return null;
      const err = Math.abs(ms - 8200) / 1000;
      return { key: err, record: `${(ms / 1000).toFixed(2)}초 (오차 ${err.toFixed(2)})` };
    }
    case 'n16': case 'r16': {
      const ms = Number(d.ms); if (!(ms >= 2500 && ms < 300000)) return null;
      return { key: ms, record: `${(ms / 1000).toFixed(2)}초` };
    }
    case 'hoop': {
      const m = Math.round(Number(d.makes)), last = Number(d.lastAt) || 20000;
      if (!(m >= 0 && m <= 30)) return null;
      return { key: -m * 100000 + (m ? Math.min(last, 99999) : 0), record: `${m}골` };
    }
    case 'gugu': {
      const c = Math.round(Number(d.correct)), w = Math.round(Number(d.wrong)), ms = Number(d.ms);
      if (!(c >= 0 && c <= 10 && w >= 0 && w < 80 && ms > 1000 && ms < 120000)) return null;
      const t = ms / 1000 + w * 3 + (10 - c) * 5;
      return { key: t, record: c === 10 ? `${(ms / 1000).toFixed(1)}초 · 오답 ${w}` : `${c}/10 · 오답 ${w}` };
    }
  }
  return null;
}

// 표준정규 분포 역함수 (Acklam 근사)
function invNorm(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const dd = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((dd[0] * q + dd[1]) * q + dd[2]) * q + dd[3]) * q + 1); }
  if (p > 1 - pl) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((dd[0] * q + dd[1]) * q + dd[2]) * q + dd[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
// entries: [{pid, key}] (key 낮을수록 좋음) → pid별 {pts, rank}
// 1등 100점, 꼴찌 60점, 가운데는 정규분포 분위수에 비례 (평균 약 80점, 중간 점수대에 몰림)
function normalPoints(entries) {
  const n = entries.length, out = {};
  if (!n) return out;
  const sorted = [...entries].sort((a, b) => a.key - b.key);
  const zmax = n > 1 ? invNorm((n - 0.5) / n) : 1;
  let i = 0;
  while (i < n) {
    let j = i; while (j + 1 < n && Math.abs(sorted[j + 1].key - sorted[i].key) < 1e-9) j++;
    const p = (n - (i + 1) + 0.5) / n; // 동점이면 그중 가장 높은 순위의 점수
    const pts = n === 1 ? 100 : Math.round(80 + (20 * invNorm(p)) / zmax);
    for (let k = i; k <= j; k++) out[sorted[k].pid] = { pts: clamp(pts, 60, 100), rank: i + 1 };
    i = j + 1;
  }
  return out;
}

// ---------------- 할리갈리 ----------------
function makes5(a, b) {
  const c = {};
  [a, b].forEach((x) => { if (x) c[x.f] = (c[x.f] || 0) + x.n; });
  return Object.values(c).some((v) => v === 5);
}
function buildHalli(nBells) {
  const seq = [];
  for (let b = 0; b < nBells; b++) {
    const top = [null, null];
    const k = 3 + ri(4);
    for (let j = 0; j <= k; j++) {
      const p = seq.length % 2;
      const other = top[1 - p];
      let card;
      if (j < k) {
        do { card = { f: ri(4), n: 1 + ri(4) }; } while (makes5(card, other));
      } else card = other ? { f: other.f, n: 5 - other.n } : { f: ri(4), n: 5 };
      top[p] = card;
      seq.push({ p, card, bell: j === k, round: b, reset: j === 0 });
    }
  }
  return seq;
}
function startHalli(room) {
  const g = room.game;
  g.h = { seq: buildHalli(4), i: -1, open: null, pts: {}, falses: {}, rtSum: {}, flipAt: 0, roundsDone: 0, lastRound: null };
  later(room, 1500, () => halliFlip(room));
}
function halliFlip(room) {
  const g = room.game; if (!g || !g.h || room.phase !== 'play') return;
  const h = g.h; h.i++;
  if (h.i >= h.seq.length) return endGame(room);
  const s = h.seq[h.i];
  h.flipAt = Date.now();
  io.to(room.code).emit('halli', { type: 'flip', i: h.i, p: s.p, card: s.card, reset: s.reset, round: s.round });
  if (s.bell) {
    h.open = { i: h.i, presses: {} };
    later(room, 2800, () => halliResolve(room));
  } else {
    const gap = Math.max(950, 1500 - h.i * 25);
    later(room, gap, () => halliFlip(room));
  }
}
function halliResolve(room) {
  const g = room.game; if (!g || !g.h || room.phase !== 'play') return;
  const h = g.h, o = h.open; h.open = null;
  const N = Math.max(2, g.participants.length);
  const order = Object.entries(o.presses).sort((a, b) => a[1] - b[1]);
  const list = order.map(([pid, rt], k) => {
    const pts = Math.round(25 - (k * 17) / (N - 1));
    h.pts[pid] = (h.pts[pid] || 0) + pts;
    h.rtSum[pid] = (h.rtSum[pid] || 0) + rt;
    return { pid, name: room.players.get(pid)?.name || '?', rt, pts };
  });
  h.roundsDone++;
  h.lastRound = list;
  io.to(room.code).emit('halli', { type: 'round', round: h.roundsDone, list: list.map(({ pid, name, rt }) => ({ pid, name, rt })), total: list.length });
  if (h.roundsDone >= 4) later(room, 2500, () => endGame(room));
  else later(room, 2600, () => halliFlip(room));
}

// ---------------- 경마 (운) ----------------
function startRace(room) {
  const g = room.game;
  g.race = { horses: HORSES.map((hh) => ({ id: hh.id, pos: 0, speed: rnd(0.55, 0.75), boost: 0, finishedAt: null })), order: [], nextEvent: Date.now() + 1800, msg: '' };
  room.timers.push(setInterval(() => raceTick(room), 100));
}
function raceTick(room) {
  const g = room.game; if (!g || !g.race || room.phase !== 'play') return;
  const r = g.race, now = Date.now();
  if (now > r.nextEvent) {
    r.nextEvent = now + rnd(1500, 2600);
    const running = r.horses.filter((x) => !x.finishedAt);
    if (running.length) {
      const hh = running[ri(running.length)]; const name = HORSES[hh.id].name;
      const ev = ri(3);
      if (ev === 0) { hh.boost = 1.0; hh.boostUntil = now + 1100; r.msg = `🔥 ${hh.id + 1}번 ${name} 폭주!`; }
      else if (ev === 1) { hh.boost = -0.45; hh.boostUntil = now + 1100; r.msg = `😵 ${hh.id + 1}번 ${name} 비틀!`; }
      else { const last = [...running].sort((a, b) => a.pos - b.pos)[0]; last.boost = 1.2; last.boostUntil = now + 1300; r.msg = `🚀 꼴찌 ${last.id + 1}번 ${HORSES[last.id].name} 추격!`; }
    }
  }
  for (const hh of r.horses) {
    if (hh.finishedAt) continue;
    if (Math.random() < 0.12) hh.speed = rnd(0.5, 0.82);
    if (hh.boostUntil && now > hh.boostUntil) hh.boost = 0;
    hh.pos = Math.min(100, hh.pos + Math.max(0.05, hh.speed + hh.boost + rnd(-0.12, 0.12)));
    if (hh.pos >= 100) { hh.finishedAt = now; r.order.push(hh.id); }
  }
  io.to(room.code).emit('race', { horses: r.horses.map((x) => ({ id: x.id, pos: x.pos })), order: r.order, msg: r.msg });
  if (r.order.length === HORSES.length && !r.ending) { r.ending = true; later(room, 1500, () => endGame(room)); }
}

// ---------------- 맥주 뚜껑 따기 ----------------
// 배팅 비율 x% → 당첨 확률 (100 - x)%. 버튼을 누르면 바로 결과를 정하고 5초 뒤 공개.
function startShake(room) { const g = room.game; g.shake = {}; g.reveals = {}; }
function shakeOpen(room, pid) {
  const g = room.game; const b = g.bets[pid];
  if (!b || !b.pct || g.shake[pid]) return null;
  const win = Math.random() * 100 < 100 - b.pct;
  g.shake[pid] = { win, at: Date.now() };
  later(room, 5000, () => {
    if (room.phase !== 'play' || room.game !== g) return;
    g.reveals[pid] = win; broadcast(room);
    const bettors = Object.keys(g.bets).filter((x) => g.participants.includes(x) && g.bets[x].pct);
    if (bettors.every((x) => g.reveals[x] != null)) later(room, 2500, () => endGame(room));
  });
  return win;
}

// ---------------- 종료/정산 ----------------
function endGame(room) {
  if (room.phase !== 'play') return;
  clearTimers(room);
  const def = GAMES[room.cur], g = room.game;
  const rows = [];
  const add = (pid, gain, record, extra = {}) => {
    const p = room.players.get(pid); if (!p) return;
    const before = p.pts;
    p.pts = Math.max(0, p.pts + gain);
    rows.push({ pid, name: p.name, team: p.team, pts: p.pts - before, record, ...extra });
  };
  let extra = {};

  if (def.type === 'skill') {
    const np = normalPoints(g.participants.filter((pid) => g.subs[pid]).map((pid) => ({ pid, key: g.subs[pid].key })));
    for (const pid of g.participants) { const s = g.subs[pid]; add(pid, s ? np[pid].pts : NOSHOW, s ? s.record : '미제출'); }
  } else if (def.id === 'halli') {
    const h = g.h || { pts: {}, falses: {}, rtSum: {} };
    const np = normalPoints(g.participants.map((pid) => ({ pid, key: -(h.pts[pid] || 0) * 10000 + Math.min(9999, (h.rtSum && h.rtSum[pid]) || 9999) })));
    for (const pid of g.participants) {
      const raw = h.pts[pid] || 0;
      add(pid, np[pid].pts, `종 ${raw}점${h.falses[pid] ? ` (헛종 ${h.falses[pid]})` : ''}`);
    }
  } else if (def.id === 'horse') {
    const order = g.race ? g.race.order.concat(HORSES.map((x) => x.id).filter((x) => !g.race.order.includes(x))) : [0, 1, 2, 3];
    extra.order = order;
    const RATE = [1, 0.5, -0.5, -1]; // 1등 +100%, 2등 +50%, 3등 −50%, 4등 −100%
    for (const pid of g.participants) {
      const b = g.bets[pid], p = room.players.get(pid);
      const amt = b && p ? Math.round((p.pts * b.pct) / 100) : 0;
      if (!b || !amt) { add(pid, 0, '배팅 안 함', { bet: 0 }); continue; }
      const place = order.indexOf(b.horse) + 1;
      const rate = RATE[place - 1];
      add(pid, Math.round(amt * rate), `${b.horse + 1}번 ${HORSES[b.horse].name} ${place}등 · ${b.pct}% 배팅 (${rate > 0 ? '+' : ''}${rate * 100}%)`, { bet: amt, win: rate > 0 });
    }
  } else if (def.id === 'shake') {
    for (const pid of g.participants) {
      const b = g.bets[pid], p = room.players.get(pid);
      if (!b || !b.pct || !p) { add(pid, 0, '배팅 안 함', { bet: 0 }); continue; }
      const res = g.shake[pid] || { win: Math.random() * 100 < 100 - b.pct }; // 버튼을 안 눌렀으면 자동으로 뚜껑 따기
      const amt = Math.round((p.pts * b.pct) / 100);
      add(pid, res.win ? amt : -amt, `${b.pct}% 배팅 (당첨확률 ${100 - b.pct}%) · ${res.win ? '💥 당첨' : '😢 꽝'}`, { bet: amt, win: res.win });
    }
  }
  // 이번 게임에 참여하지 못한 사람(늦게 들어왔거나 연결이 끊긴 사람)은 미참여 점수
  for (const p of room.players.values()) if (!g.participants.includes(p.pid)) add(p.pid, NOSHOW, '미참여');
  rows.sort((a, b) => b.pts - a.pts);
  let rank = 0, prev = null;
  rows.forEach((r, i) => { if (r.pts !== prev) { rank = i + 1; prev = r.pts; } r.rank = rank; });

  const teams = room.teams.map((t) => {
    const mem = rows.filter((r) => r.team === t.id);
    return mem.length ? { id: t.id, name: t.name, color: t.color, score: Math.round(mem.reduce((s, r) => s + r.pts, 0) / mem.length) } : null;
  }).filter(Boolean).sort((a, b) => b.score - a.score);

  if (!room.played.includes(room.cur)) room.played.push(room.cur);
  room.lastResult = { game: def.id, type: def.type, players: rows, teams, ...extra };
  g.endAt = null;
  room.phase = 'result';
  broadcast(room);
}

// ---------------- 최종 발표 / 추첨 ----------------
function finalData(room) {
  if (room.mode === 'team') {
    const teams = teamTable(room);
    const mvp = ranking(room).slice(0, 3).map((p) => ({ name: p.name, team: p.team, pts: p.pts }));
    return { mode: 'team', list: teams.map((t, i) => ({ rank: i + 1, name: t.name, color: t.color, pts: t.total, id: t.id })), mvp };
  }
  const all = ranking(room);
  return { mode: 'solo', list: all.slice(0, 5).map((p) => ({ rank: p.rank, name: p.name, pts: p.pts, pid: p.pid })), all: all.map((p) => ({ rank: p.rank, name: p.name, pts: p.pts, pid: p.pid })) };
}
// 개인전: 5위→1위 공개로 끝 / 팀전: 팀 순위 공개 후 개인 MVP 한 단계 더
const finalSteps = (room) => { const f = finalData(room); return f.list.length + (f.mode === 'team' ? 1 : 0); };

function doDraw(room) {
  const d = room.draw;
  let pool = [...room.players.values()];
  if (d.excludeWinners) pool = pool.filter((p) => !d.winners.some((w) => w.pid === p.pid));
  if (!pool.length) { d.last = { empty: true, at: Date.now() }; return broadcast(room); }
  const w = pool[crypto.randomInt(pool.length)];
  const entry = { pid: w.pid, name: w.name, team: w.team, prize: d.prizes[d.winners.length] || '행운상', at: Date.now() };
  d.winners.push(entry); d.last = entry;
  broadcast(room);
}
function autoTeam(room) {
  const counts = room.teams.map((t) => [...room.players.values()].filter((p) => p.team === t.id).length);
  return counts.indexOf(Math.min(...counts));
}

// ---------------- 소켓 ----------------
io.on('connection', (socket) => {
  let room = null, role = null, pid = null;
  const me = () => room && pid && room.players.get(pid);

  socket.on('host:join', ({ code, key } = {}, cb) => {
    const r = rooms.get(String(code));
    if (!r || r.key !== key) return cb && cb({ ok: false });
    room = r; role = 'host'; socket.join(r.code); socket.join(r.code + ':host');
    cb && cb({ ok: true }); socket.emit('state', publicState(r)); socket.emit('snapshot', snapshot(r));
  });

  socket.on('player:hello', ({ code, pid: saved } = {}, cb) => {
    const r = rooms.get(String(code));
    if (!r) return cb && cb({ ok: false });
    room = r; role = 'player'; socket.join(r.code);
    const p = saved && r.players.get(saved);
    if (p) {
      pid = p.pid; p.online = true; p.sid = socket.id;
      cb && cb({ ok: true, joined: true, pid });
      const g = r.game;
      if (g && g.bets[pid]) socket.emit('my', { bet: g.bets[pid] });
      if (g && g.shake && g.shake[pid]) socket.emit('my', { shake: { win: g.shake[pid].win, waitMs: Math.max(0, 5000 - (Date.now() - g.shake[pid].at)) } });
      if (g && g.subs && g.subs[pid]) socket.emit('my', { record: g.subs[pid].record });
      broadcast(r);
    } else { cb && cb({ ok: true, joined: false }); socket.emit('state', publicState(r)); }
  });

  socket.on('player:join', ({ name, team, force } = {}, cb) => {
    if (!room || role !== 'player') return cb && cb({ ok: false });
    name = String(name || '').trim().replace(/\s+/g, ' ').slice(0, 12);
    if (!name) return cb && cb({ ok: false, reason: '이름을 입력해 주세요' });
    // 같은 이름이 이미 있으면 그 사람으로 이어하기 (재접속·브라우저 변경 대비)
    const same = [...room.players.values()].find((p) => p.name.replace(/\s+/g, '') === name.replace(/\s+/g, ''));
    if (same) {
      if (same.online && !force) return cb && cb({ ok: false, dup: true, reason: `'${same.name}' 님이 이미 접속 중이에요` });
      const old = same.sid && io.sockets.sockets.get(same.sid);
      if (old && old.id !== socket.id) old.emit('kicked');
      pid = same.pid; same.online = true; same.sid = socket.id;
      cb && cb({ ok: true, pid, rejoined: true });
      const g = room.game;
      if (g && g.bets[pid]) socket.emit('my', { bet: g.bets[pid] });
      if (g && g.shake && g.shake[pid]) socket.emit('my', { shake: { win: g.shake[pid].win, waitMs: 0 } });
      if (g && g.subs && g.subs[pid]) socket.emit('my', { record: g.subs[pid].record });
      return broadcast(room);
    }
    team = Number(team);
    if (!(team >= 0 && team < room.teams.length)) team = autoTeam(room);
    pid = crypto.randomBytes(5).toString('hex');
    // 늦게 들어온 사람: 이미 끝난 게임마다 미참여 점수 50점
    room.players.set(pid, { pid, name, team, online: true, sid: socket.id, pts: room.played.length * NOSHOW, late: room.played.length });
    cb && cb({ ok: true, pid, late: room.played.length }); broadcast(room);
  });

  socket.on('player:team', ({ team } = {}) => {
    const p = me(); if (!p || !['lobby', 'board'].includes(room.phase)) return;
    team = Number(team); if (team >= 0 && team < room.teams.length) { p.team = team; broadcast(room); }
  });

  socket.on('player:submit', (data = {}) => {
    if (!room || !pid || room.phase !== 'play') return;
    const def = GAMES[room.cur], g = room.game;
    if (def.type !== 'skill' || !g.participants.includes(pid) || g.subs[pid]) return;
    const s = scoreSkill(def, data); if (!s) return;
    g.subs[pid] = s;
    socket.emit('my', { record: s.record });
    broadcast(room);
    if (g.participants.every((x) => g.subs[x] || !room.players.get(x)?.online)) later(room, 1500, () => endGame(room));
  });

  socket.on('player:bet', ({ pct: pct0, horse } = {}) => {
    const p = me(); if (!p || room.phase !== 'bet') return;
    const def = GAMES[room.cur]; if (def.type !== 'bet') return;
    const [lo, hi] = BET_RANGE[def.id];
    let pct = clamp(Math.round(Number(pct0) || 0), 0, hi);
    if (pct && pct < lo) pct = lo;
    const b = { pct, amount: Math.round((p.pts * pct) / 100) };
    if (def.id === 'horse') { const h = Number(horse); if (!(h >= 0 && h < HORSES.length)) return; b.horse = h; }
    room.game.bets[pid] = b;
    socket.emit('my', { bet: b });
    broadcast(room);
  });

  socket.on('halli:ring', ({ i, rt } = {}) => {
    if (!room || !pid || room.phase !== 'play') return;
    const g = room.game; if (!g.h || !g.participants.includes(pid)) return;
    const h = g.h;
    if (h.open && i === h.open.i) {
      if (h.open.presses[pid] == null) { h.open.presses[pid] = clamp(Number(rt) || 3000, 80, 5000); socket.emit('halli', { type: 'ok' }); }
    } else if (i === h.i && !(h.seq[i] && h.seq[i].bell)) {
      h.wrong = h.wrong || {};
      const k = pid + ':' + i;
      if (!h.wrong[k]) { h.wrong[k] = 1; h.pts[pid] = (h.pts[pid] || 0) - 5; h.falses[pid] = (h.falses[pid] || 0) + 1; socket.emit('halli', { type: 'false' }); }
    }
  });

  socket.on('shake:open', () => {
    if (!room || !pid || room.phase !== 'play') return;
    const g = room.game; if (!g.shake || !g.participants.includes(pid)) return;
    const win = shakeOpen(room, pid);
    if (win != null) { socket.emit('my', { shake: { win, waitMs: 5000 } }); broadcast(room); }
  });

  // ----- 진행자 -----
  socket.on('host:cmd', (msg = {}) => {
    if (role !== 'host' || !room) return;
    const r = room;
    switch (msg.type) {
      case 'next': hostNext(r); break;
      case 'goto':
        if (!['lobby', 'board', 'standings', 'final', 'draw'].includes(msg.phase)) break;
        clearTimers(r);
        if (['play', 'countdown', 'bet', 'intro'].includes(r.phase)) r.game = null;
        r.phase = msg.phase; if (msg.phase === 'final') r.finalStep = 0;
        broadcast(r); break;
      case 'game': {
        const i = Number(msg.index);
        if (i >= 0 && i < GAMES.length && !['play', 'countdown'].includes(r.phase)) startIntro(r, i);
        break;
      }
      case 'mode': if (['solo', 'team'].includes(msg.mode)) { r.mode = msg.mode; broadcast(r); } break;
      case 'teams': {
        const n = clamp(Number(msg.n) || 4, 2, 8);
        const old = r.teams;
        r.teams = makeTeams(n).map((t, i) => (old[i] ? { ...t, name: old[i].name } : t));
        for (const p of r.players.values()) if (p.team >= n) p.team = autoTeam(r);
        broadcast(r); break;
      }
      case 'rename': { const t = r.teams[Number(msg.team)]; const n = String(msg.name || '').trim().slice(0, 10); if (t && n) { t.name = n; broadcast(r); } break; }
      case 'title': { const s = String(msg.title || '').trim().slice(0, 30); if (s) { r.title = s; broadcast(r); } break; }
      case 'shuffle': [...r.players.values()].sort(() => Math.random() - 0.5).forEach((p, i) => { p.team = i % r.teams.length; }); broadcast(r); break;
      case 'kick': r.players.delete(String(msg.pid)); broadcast(r); break;
      case 'hide': r.hideResults = !!msg.value; broadcast(r); break;
      case 'reset':
        clearTimers(r);
        for (const p of r.players.values()) p.pts = 0;
        r.played = []; r.game = null; r.lastResult = null; r.cur = null; r.phase = 'lobby';
        broadcast(r); break;
      case 'drawSettings':
        if (Array.isArray(msg.prizes)) r.draw.prizes = msg.prizes.map((s) => String(s).trim().slice(0, 30)).filter(Boolean).slice(0, 30);
        if (typeof msg.excludeWinners === 'boolean') r.draw.excludeWinners = msg.excludeWinners;
        if (msg.clear) { r.draw.winners = []; r.draw.last = null; }
        broadcast(r); break;
      case 'draw': doDraw(r); break;
    }
  });

  socket.on('disconnect', () => {
    const p = role === 'player' && me();
    if (p && p.sid === socket.id) { p.online = false; broadcast(room); }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`연수원랜드 서버 실행 중: http://localhost:${PORT}`));
