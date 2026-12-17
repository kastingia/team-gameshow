// 진행자(큰 화면) 스크립트 - 연수원랜드
const code = location.pathname.split('/').pop();
let key = new URLSearchParams(location.search).get('k');
try { if (!key) key = localStorage.getItem('hostkey:' + code); else localStorage.setItem('hostkey:' + code, key); } catch (e) {}
// 첫 화면의 '이전 방으로 돌아가기' 목록에 기록
function rememberRoom(title) {
  try {
    const list = JSON.parse(localStorage.getItem('hostRooms') || '[]').filter((x) => x.code !== code);
    list.unshift({ code, key, title: title || '연수원랜드', at: Date.now() });
    localStorage.setItem('hostRooms', JSON.stringify(list.slice(0, 5)));
  } catch (e) {}
}
if (key) rememberRoom();

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const socket = io({ reconnectionDelay: 500, reconnectionDelayMax: 3000 });
let S = null, lastView = '', timerEnd = 0, goAt = 0, muted = false;
const loops = [];
const stopLoops = () => { loops.forEach((t) => clearInterval(t)); loops.length = 0; };
$('#roomCode').textContent = code;

// ---------- 효과음 ----------
let actx = null;
function tone(freq, dur = 0.15, type = 'sine', vol = 0.25, when = 0) {
  if (muted || !actx) return;
  const t = actx.currentTime + when, o = actx.createOscillator(), g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  tick: () => tone(660, 0.12, 'square', 0.15),
  go: () => { tone(880, 0.35, 'square', 0.2); tone(1320, 0.35, 'square', 0.12, 0.05); },
  ding: () => tone(1046, 0.25, 'triangle', 0.25),
  flip: () => tone(500, 0.06, 'triangle', 0.15),
  bell: () => { tone(1568, 0.5, 'sine', 0.3); tone(2093, 0.4, 'sine', 0.15, 0.02); },
  boom: () => { tone(90, 0.35, 'sawtooth', 0.3); tone(60, 0.4, 'square', 0.2, 0.05); },
  fanfare: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.25, i * 0.14)),
  reveal: () => { tone(392, 0.15, 'triangle', 0.2); tone(587, 0.3, 'triangle', 0.2, 0.12); },
  roll: () => tone(300 + Math.random() * 500, 0.05, 'square', 0.06),
  gun: () => { noise(0.25, 0.5); tone(120, 0.2, 'sawtooth', 0.2); },
  cheer: () => { noise(1.2, 0.18, 900); [523, 659, 784].forEach((f, i) => tone(f, 0.25, 'triangle', 0.15, 0.1 + i * 0.08)); },
  drum: () => { for (let i = 0; i < 10; i++) tone(110 + (i % 2) * 20, 0.06, 'triangle', 0.12, i * 0.05); },
  fizz: () => { noise(0.5, 0.12, 3000); tone(220, 0.4, 'sine', 0.12); tone(160, 0.4, 'sine', 0.1, 0.2); },
};
// 효과음용 잡음 (출발 총소리·환호·김빠짐)
function noise(dur, vol, hp = 200) {
  if (muted || !actx) return;
  const n = actx.sampleRate * dur, buf = actx.createBuffer(1, n, actx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = actx.createBufferSource(), f = actx.createBiquadFilter(), g = actx.createGain();
  src.buffer = buf; f.type = 'highpass'; f.frequency.value = hp; g.gain.value = vol;
  src.connect(f).connect(g).connect(actx.destination); src.start();
}
$('#unlock').onclick = () => { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} $('#unlock').remove(); };
const toggleMute = () => { muted = !muted; $('#soundBtn').textContent = muted ? '🔇' : '🔊'; };
const toggleFs = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); };
$('#soundBtn').onclick = toggleMute; $('#fsBtn').onclick = toggleFs;

// ---------- 연결 ----------
// ---------- 접속 · 자동 백업 · 복구 ----------
const SNAP = 'snap:' + code;
socket.on('snapshot', (snap) => { try { localStorage.setItem(SNAP, JSON.stringify(snap)); } catch (e) {} });
function loadSnap() { try { const s = JSON.parse(localStorage.getItem(SNAP) || 'null'); return s && s.key === key ? s : null; } catch (e) { return null; } }
async function restore(snap) {
  const r = await fetch('/api/rooms/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ snapshot: snap }) }).then((x) => x.json()).catch(() => ({ ok: false, reason: '서버에 연결할 수 없어요' }));
  return r;
}
function joinHost() {
  socket.emit('host:join', { code, key }, async (r) => {
    if (r && r.ok) { netBanner(''); return; }
    const snap = loadSnap();
    if (snap) {
      // 서버가 다시 시작돼 방이 사라짐 → 이 브라우저의 백업으로 같은 방 번호를 자동 복구
      stage.innerHTML = `<div class="center"><div style="font-size:80px">🛠️</div><h2 class="big">방을 복구하는 중…</h2><p class="sub">방 ${code} · 참가자 ${snap.players.length}명 · 진행한 게임 ${snap.played.length}개</p></div>`;
      const res = await restore(snap);
      if (res.ok) return joinHost();
      stage.innerHTML = `<div class="center"><h2 class="big">복구하지 못했어요</h2><p class="sub">${esc(res.reason || '')}</p><p style="margin-top:24px"><a class="btn primary" href="/" style="text-decoration:none">새 게임방 만들기</a></p></div>`;
      return;
    }
    stage.innerHTML = `<div class="center"><h2 class="big">방을 찾을 수 없어요</h2><p class="sub">이 브라우저에 방 ${code}의 진행자 정보가 없어요.<br>처음 방을 만든 노트북·브라우저에서 열거나, 저장해 둔 진행자 주소로 들어가 주세요.</p><p style="margin-top:24px"><a class="btn primary" href="/" style="text-decoration:none">첫 화면으로</a></p></div>`;
  });
}
socket.on('connect', joinHost);
const netBox = document.createElement('div');
netBox.style.cssText = 'position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:99;padding:8px 18px;border-radius:999px;font-weight:800;background:#ff5a5f;color:#fff;display:none';
document.body.appendChild(netBox);
function netBanner(t) { netBox.textContent = t; netBox.style.display = t ? 'block' : 'none'; }
socket.on('disconnect', () => netBanner('🔄 서버와 연결이 끊겼어요 · 다시 연결하는 중…'));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !socket.connected) socket.connect(); });
// 진행자 화면이 열려 있는 동안 무료 서버가 잠들지 않도록 4분마다 깨움
setInterval(() => { fetch('/healthz', { cache: 'no-store' }).catch(() => {}); }, 4 * 60 * 1000);
const cmd = (type, extra = {}) => socket.emit('host:cmd', { type, ...extra });

socket.on('state', (s) => {
  const prev = S; S = s;
  if (s.game && s.game.remainingMs != null) timerEnd = Date.now() + s.game.remainingMs;
  if (s.game && s.game.countdownMs != null) goAt = Date.now() + s.game.countdownMs;
  $('#title').textContent = s.title; document.title = `진행 화면 · ${s.title}`;
  if (!prev) rememberRoom(s.title);
  $('#hideLbl').textContent = s.hideResults ? '숨김 (최종 우승만 발표)' : '공개';
  if (prev) {
    if (prev.phase !== s.phase) {
      if (s.phase === 'play') sfx.go(); if (s.phase === 'intro' || s.phase === 'bet') sfx.ding();
      if (s.phase === 'intro' && s.games[s.cur]?.surprise) { FX.flash('#ffd34d', 700, 0.6); sfx.cheer(); }
    }
    if (s.phase === 'final' && prev.finalStep !== s.finalStep) {
      if (s.final && s.finalStep === s.final.list.length) { sfx.fanfare(); sfx.cheer(); FX.flash('#ffd34d', 600, 0.5); FX.rain(5000); confetti(); } else sfx.drum();
    }
    if (s.phase === 'play' && prev.game && s.game) {
      if (s.game.submitted.length > prev.game.submitted.length) sfx.tick();
    }
  }
  render();
});

// ---------- 공통 ----------
const teamOf = (id) => (S.teams.find((t) => t.id === id)) || { name: '?', color: '#888' };
const curGame = () => (S.cur != null ? S.games[S.cur] : null);
const P = (pid) => S.players.find((p) => p.pid === pid);
const solo = () => S.mode === 'solo';
const medal = (r) => (r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : r);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const dotFor = (p) => (solo() ? '' : `<span class="dot" style="background:${teamOf(p.team).color}"></span>`);

function render() {
  if (!S) return;
  const view = S.phase + ':' + S.cur;
  const same = view === lastView; lastView = view;
  if (!same) { stopLoops(); FX.bubbles(false); stage.classList.remove('surStage'); }
  $('#nextBtn').style.visibility = S.phase === 'countdown' ? 'hidden' : 'visible';
  $('#nextBtn').textContent = ({ lobby: '게임 시작 ▶', board: '다음 게임 ▶', intro: curGame()?.type === 'bet' ? '배팅 받기 ▶' : '시작 ▶', bet: '배팅 마감 · 시작 ▶', play: '지금 종료 ■', result: '다음 ▶', standings: '다음 ▶', final: '다음 공개 ▶', draw: '추첨! 🎁' })[S.phase] || '다음 ▶';
  switch (S.phase) {
    case 'lobby': return renderLobby();
    case 'board': return renderBoard();
    case 'intro': return renderIntro();
    case 'bet': return same ? updateBet() : renderBet();
    case 'countdown': return same ? null : renderCountdown();
    case 'play': return same ? updatePlay() : renderPlay();
    case 'result': return renderResult();
    case 'standings': return renderStandings();
    case 'final': return renderFinal();
    case 'draw': return same ? updateDraw() : renderDraw();
  }
}

// ---------- 대기실 ----------
function renderLobby() {
  const joinUrl = `${location.origin}/play/${code}`;
  const online = S.players.filter((p) => p.online).length;
  const modeSw = `<div class="modeSw"><button data-mode="solo" class="${solo() ? 'on' : ''}">👤 개인전</button><button data-mode="team" class="${solo() ? '' : 'on'}">👥 팀전</button></div>`;
  const right = solo()
    ? `<div class="names">${S.players.map((p) => `<span class="chip ${p.online ? '' : 'off'}" data-kick="${p.pid}" title="클릭해서 내보내기">${esc(p.name)}</span>`).join('') || '<span class="muted" style="font-size:20px">QR을 찍고 들어오세요!</span>'}</div>`
    : `<div class="teams">${S.teams.map((t) => {
        const mem = S.players.filter((p) => p.team === t.id);
        return `<div class="team" style="border-top-color:${t.color}"><h4 data-rename="${t.id}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)}<small>${mem.length}명</small></h4>
          <div class="members">${mem.map((p) => `<span class="chip ${p.online ? '' : 'off'}" data-kick="${p.pid}">${esc(p.name)}</span>`).join('') || '<span class="muted">아직 없음</span>'}</div></div>`;
      }).join('')}</div>`;
  stage.innerHTML = `<div class="lobby">
    <div class="qrbox">
      <div class="muted" style="font-size:20px;font-weight:700;margin-bottom:12px">📱 폰 카메라로 스캔해서 참가!</div>
      <img src="/qr/play/${code}.png" alt="참가 QR">
      <div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="muted" style="margin-top:16px">또는 방 번호</div><div class="room">${code}</div>
    </div>
    <div>
      <div class="teamsHead"><h3>참가자 <span style="color:var(--accent)">${online}</span>명</h3>${modeSw}
        ${solo() ? '' : `<button class="btn" id="shuffle">🔀 팀 자동 배정</button><div class="stepper"><span class="muted">팀 수</span><button class="btn" id="tMinus">−</button><b>${S.teams.length}</b><button class="btn" id="tPlus">+</button></div>`}
      </div>${right}
    </div></div>`;
  stage.querySelectorAll('[data-mode]').forEach((b) => b.onclick = () => cmd('mode', { mode: b.dataset.mode }));
  if (!solo()) {
    $('#shuffle').onclick = () => { if (confirm('참가자 전원을 팀에 고르게 다시 배정할까요?')) cmd('shuffle'); };
    $('#tMinus').onclick = () => cmd('teams', { n: S.teams.length - 1 });
    $('#tPlus').onclick = () => cmd('teams', { n: S.teams.length + 1 });
    stage.querySelectorAll('[data-rename]').forEach((el) => el.onclick = () => { const t = S.teams[+el.dataset.rename]; const n = prompt('팀 이름', t.name); if (n) cmd('rename', { team: t.id, name: n }); });
  }
  stage.querySelectorAll('[data-kick]').forEach((el) => el.onclick = () => { if (confirm(`'${el.textContent}' 님을 내보낼까요?`)) cmd('kick', { pid: el.dataset.kick }); });
}

// ---------- 게임판 ----------
const nextIndex = () => S.games.findIndex((_, i) => !S.played.includes(i));
function renderBoard() {
  const nx = nextIndex();
  stage.innerHTML = `<div class="center">
    <h2 class="big">${nx === -1 ? '모든 게임 완료! 🎉' : '게임을 골라 주세요'}</h2>
    <p class="sub">${nx === -1 ? 'Space를 누르면 최종 발표가 시작됩니다' : `Space: 다음 순서 <b style="color:var(--accent)">${S.games[nx].surprise && !S.played.includes(nx) ? '❓ 서프라이즈' : esc(S.games[nx].name)}</b> · 숫자키나 카드 클릭으로 바로 선택`}</p>
    <div class="board">${S.games.map((g, i) => {
      const hidden = g.surprise && !S.played.includes(i);
      return `<div class="gcard ${S.played.includes(i) ? 'done' : ''} ${i === nx ? 'nextup' : ''} ${g.surprise ? 'sur' : ''}" data-g="${i}">
        <div class="k">${i + 1}</div><div class="e">${hidden ? '❓' : g.emoji}</div><div class="n">${hidden ? 'SURPRISE' : esc(g.name)}</div><div class="t">${hidden ? '점수 역전의 기회!' : esc(g.tagline)}</div></div>`;
    }).join('')}</div></div>`;
  stage.querySelectorAll('[data-g]').forEach((el) => el.onclick = () => cmd('game', { index: +el.dataset.g }));
}

// ---------- 소개 ----------
function renderIntro() {
  const g = curGame();
  const online = S.players.filter((p) => p.online).length;
  stage.innerHTML = `<div class="introWrap"><div class="center intro" style="align-items:flex-start;text-align:left">
    ${g.surprise ? '<div class="surBadge pop">🎉 SURPRISE GAME 🎉</div>' : ''}
    <div style="display:flex;align-items:center;gap:20px"><div class="e pop" style="font-size:96px">${g.emoji}</div><div><h2 class="big up">${esc(g.name)}</h2><p class="sub" style="margin-top:4px">${esc(g.tagline)}</p></div></div>
    <ul class="rules">${g.rules.map((r, i) => `<li data-n="${i + 1}" class="up" style="animation-delay:${200 + i * 150}ms">${esc(r)}</li>`).join('')}</ul>
    <div class="scoring up" style="animation-delay:700ms">🏅 ${esc(g.scoring)}</div>
    <p class="sub" style="margin-top:18px">참가 <b style="color:var(--text)">${online}</b>명 · <b style="color:var(--accent)">Space로 ${g.type === 'bet' ? '배팅 시작' : '시작'}</b></p>
  </div>
  <div class="demoPhone pop"><div class="demoTag">▶ 플레이 방법</div><canvas id="demo"></canvas></div></div>`;
  if (window.GameDemo) GameDemo.mount($('#demo'), g.id);
  if (g.surprise) stage.classList.add('surStage');
}

// ---------- 배팅 ----------
function renderBet() {
  const g = curGame();
  stage.classList.add('surStage');
  stage.innerHTML = `<div class="center">
    <div class="surBadge">💰 배팅 타임</div>
    <h2 class="big" style="margin-top:14px">${g.emoji} 폰에서 ${g.id === 'horse' ? '말을 고르고 ' : ''}점수를 거세요!</h2>
    <p class="sub">${g.id === 'shake' ? '내 점수의 10~50% 배팅 · 당첨 확률 = 100% − 배팅 비율' : '내 점수의 0~100% 배팅 · 1등 +100% · 2등 +50% · 3등 −50% · 4등 −100%'}</p>
    ${g.id === 'horse' ? `<div class="betHorses" id="bh"></div>` : '<div style="font-size:120px;margin:20px 0">🍺</div>'}
    <div class="subCount">배팅 완료 <b id="betN">0</b> / ${S.players.filter((p) => p.online).length}명 · 준비되면 Space</div>
  </div>`;
  updateBet();
}
function updateBet() {
  const g = curGame();
  $('#betN').textContent = S.game.bets || 0;
  if (g.id === 'horse') $('#bh').innerHTML = S.horses.map((h, i) => `<div class="bh" style="border-color:${h.color}"><div class="e">🏇</div><div class="n" style="color:${h.color}">${i + 1}번 ${esc(h.name)}</div><div class="c">${S.game.betHorses[i]}명 선택</div></div>`).join('');
}

// ---------- 카운트다운 ----------
function renderCountdown() {
  const g = curGame();
  stage.innerHTML = `<div class="center"><div class="sub">${g.emoji} ${esc(g.name)}</div><div class="count" id="cd">${g.cd}</div><div class="sub">${g.id === 't82' ? '0이 되면 시계가 자동으로 시작돼요!' : '폰을 보세요!'}</div></div>`;
  let last = null;
  loops.push(setInterval(() => {
    const el = $('#cd'); if (!el) return;
    const left = Math.ceil((goAt - Date.now()) / 1000);
    const txt = left > 0 ? String(left) : 'GO!';
    if (txt !== last) { el.textContent = txt; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); if (left > 0) sfx.tick(); last = txt; }
  }, 80));
}

// ---------- 진행 ----------
function head(g) { return `<div class="playHead"><h3>${g.emoji} ${esc(g.name)}</h3><div class="left" id="left"></div></div><div class="bar"><i id="barFill"></i></div>`; }
function startTimer(totalMs) {
  loops.push(setInterval(() => {
    const left = Math.max(0, timerEnd - Date.now());
    const l = $('#left'); if (l) l.textContent = Math.ceil(left / 1000) + '초';
    const b = $('#barFill'); if (b) b.style.width = Math.min(100, (left / totalMs) * 100) + '%';
  }, 200));
}

function renderPlay() {
  const g = curGame();
  if (g.id === 'halli') {
    stage.innerHTML = `${head(g)}
      <div class="hall">
        <div class="ai" id="ai0"><div class="who">🤖 AI 알파</div><div class="hcard empty" id="c0"></div></div>
        <div class="bell" id="bellIco">🔔</div>
        <div class="ai" id="ai1"><div class="who">🤖 AI 베타</div><div class="hcard empty" id="c1"></div></div>
      </div>
      <div class="hRound" id="hRound"><span class="muted">같은 과일이 딱 5개가 되면 폰의 🔔을 탭! · 라운드 <b id="hR">1</b>/4</span></div>`;
    startTimer(g.limit * 1000);
    return;
  }
  if (g.id === 'horse') {
    stage.innerHTML = `${head(g)}<div class="raceMsg" id="rmsg">출발!</div>
      <div class="track">${S.horses.map((h, i) => `
        <div class="lane" style="border-color:${h.color}"><span class="name" style="color:${h.color}">${i + 1}번 ${esc(h.name)} · ${S.game.betHorses ? S.game.betHorses[i] : 0}명</span><div class="finish"></div><span class="horse" id="h${i}">🏇</span><span class="place" id="pl${i}"></span></div>`).join('')}</div>`;
    raceShown = []; raceTick = 0; lastMsg = '';
    stage.classList.add('surStage');
    stage.querySelectorAll('.lane').forEach((l) => l.classList.add('run'));
    const tr = $('.track'); tr.insertAdjacentHTML('beforeend', '<span class="crown" id="crown">👑</span>');
    sfx.gun(); FX.flash('#fff', 300, 0.7);
    const [cx, cy] = FX.center(stage); FX.floatText(cx, cy, '🏁 출발!', '#ffd34d', 90);
    startTimer(g.limit * 1000);
    return;
  }
  if (g.id === 'shake') {
    stage.innerHTML = `${head(g)}<div class="center" style="height:auto;margin-top:6px"><div class="bigBeer" id="bigBeer">🍺</div><h2 class="big" style="font-size:46px">폰에서 뚜껑을 따세요!</h2>
      <div class="sum3" style="margin-top:12px"><div class="b">💥 당첨<b id="wN" style="color:var(--ok)">0</b></div><div class="b">😢 꽝<b id="lN" style="color:var(--bad)">0</b></div><div class="b">🫧 부글부글<b id="oN">0</b></div></div>
      <div class="boomGrid" id="bg"></div></div>`;
    stage.classList.add('surStage'); FX.bubbles(true);
    shakeSeen = new Set(Object.keys(S.game.reveals || {}));
    startTimer(g.limit * 1000);
    updatePlay();
    return;
  }
  stage.innerHTML = `${head(g)}<div class="subCount">기록 제출 <b id="subN">0</b> / <span id="subT">0</span></div><div class="subGrid" id="subGrid"></div>`;
  startTimer((g.play || g.limit) * 1000);
  updatePlay();
}

function updatePlay() {
  const g = curGame();
  if (g.id === 'shake') {
    const rv = S.game.reveals || {}, opened = new Set(S.game.opened || []);
    const vals = Object.values(rv);
    $('#wN').textContent = vals.filter((x) => x).length; $('#lN').textContent = vals.filter((x) => !x).length;
    $('#oN').textContent = [...opened].filter((pid) => rv[pid] == null).length;
    $('#bg').innerHTML = S.game.participants.map((pid) => {
      const p = P(pid); if (!p) return '';
      const st = rv[pid] === true ? ['boom', '💥'] : rv[pid] === false ? ['lose', '😢'] : opened.has(pid) ? ['wobble', '🫧'] : ['', '🍺'];
      return `<span class="chip ${st[0]}" data-pid="${pid}">${st[1]} ${esc(p.name)}</span>`;
    }).join('');
    if ([...opened].some((pid) => rv[pid] == null)) { const b = $('#bigBeer'); if (b) b.classList.add('fast'); }
    // 새로 공개된 결과마다 이펙트
    let k = 0;
    for (const [pid, win] of Object.entries(rv)) {
      if (shakeSeen.has(pid)) continue; shakeSeen.add(pid);
      const el = stage.querySelector(`[data-pid="${pid}"]`); if (!el) continue;
      const [x, y] = FX.center(el); const name = P(pid)?.name || ''; let kk = k;
      setTimeout(() => {
        const ty = y - 40 - (kk % 3) * 48; // 여러 명이 동시에 공개돼도 글자가 겹치지 않게
        if (win) { FX.foam(x, y, 70); FX.burst(x, y, { n: 60, speed: 11 }); FX.floatText(x, ty, `💥 ${name} 당첨!`, '#ffd34d', 36); FX.flash('#ffd34d', 300, 0.25); sfx.boom(); sfx.cheer(); FX.shake($('#bigBeer'), 500, 14); }
        else { FX.puff(x, y); FX.floatText(x, ty, `😢 ${name} 꽝`, '#9aa1d4', 30); FX.shake(el, 400, 8); sfx.fizz(); }
      }, k++ * 320);
    }
    return;
  }
  if (g.type !== 'skill') return;
  const done = new Set(S.game.submitted);
  $('#subN').textContent = done.size; $('#subT').textContent = S.game.participants.length;
  $('#subGrid').innerHTML = S.game.participants.map((pid) => { const p = P(pid); return p ? `<span class="chip ${done.has(pid) ? 'on' : ''}">${dotFor(p)}${esc(p.name)}${done.has(pid) ? ' ✓' : ''}</span>` : ''; }).join('');
}

// 할리갈리 카드
function cardHtml(c) { return `<div class="fr">${Array(c.n).fill(S.fruits[c.f]).join('')}</div>`; }
socket.on('halli', (m) => {
  if (!S || S.phase !== 'play' || curGame()?.id !== 'halli') return;
  if (m.type === 'flip') {
    if (m.reset) ['c0', 'c1'].forEach((id) => { const c = $('#' + id); c.className = 'hcard empty'; c.innerHTML = ''; });
    const c = $('#c' + m.p); c.className = 'hcard'; c.innerHTML = cardHtml(m.card); void c.offsetWidth; c.classList.add('flipIn');
    $('#ai0').classList.toggle('turn', m.p === 0); $('#ai1').classList.toggle('turn', m.p === 1);
    $('#hR').textContent = m.round + 1;
    $('#bellIco').classList.remove('ring');
    if (m.reset) $('#hRound').innerHTML = `<span class="muted">같은 과일이 딱 5개가 되면 폰의 🔔을 탭! · 라운드 <b id="hR">${m.round + 1}</b>/4</span>`;
    sfx.flip();
  } else if (m.type === 'round') {
    const b = $('#bellIco'); b.classList.remove('ring'); void b.offsetWidth; b.classList.add('ring'); sfx.bell();
    $('#hRound').innerHTML = m.list.length
      ? `🔔 라운드 ${m.round} · ${m.list.slice(0, 3).map((x, i) => `${medal(i + 1)} <b>${esc(x.name)}</b> ${(x.rt / 1000).toFixed(2)}초`).join(' &nbsp; ')}<div class="muted" style="font-size:18px;margin-top:6px">종 친 사람 ${m.total}명</div>`
      : `🔔 라운드 ${m.round} · 아무도 못 쳤어요! 😱`;
  }
});

// 경마
let raceShown = [], raceTick = 0, lastMsg = '', shakeSeen = new Set();
socket.on('race', ({ horses, order, msg }) => {
  if (!S || S.phase !== 'play' || curGame()?.id !== 'horse') return;
  raceTick++;
  horses.forEach((h) => {
    const el = document.getElementById('h' + h.id); if (!el) return;
    el.style.left = `calc(4% + ${h.pos / 100} * (100% - 4% - 90px))`;
    if (h.pos < 100 && raceTick % 2 === 0) { const r = el.getBoundingClientRect(); FX.dust(r.left + r.width * 0.15, r.top + r.height * 0.8); }
  });
  // 선두 말 머리 위 왕관
  const lead = [...horses].sort((a, b) => b.pos - a.pos)[0];
  const cr = $('#crown'), le = lead && document.getElementById('h' + lead.id);
  if (cr && le) { const tr = $('.track').getBoundingClientRect(), r = le.getBoundingClientRect(); cr.style.left = r.left - tr.left + r.width / 2 + 'px'; cr.style.top = r.top - tr.top - 14 + 'px'; }
  // 이벤트 (폭주·비틀·추격)
  const m = $('#rmsg');
  if (m && msg && msg !== lastMsg) {
    lastMsg = msg; m.textContent = msg; m.classList.remove('pop'); void m.offsetWidth; m.classList.add('pop');
    const id = Number((msg.match(/(\d)번/) || [])[1]) - 1;
    const col = msg.includes('🔥') ? '#ff8a3d' : msg.includes('😵') ? '#2f9bff' : '#a66bff';
    FX.flash(col, 400, 0.3); sfx.tick();
    const lane = document.getElementById('h' + id)?.parentElement;
    if (lane) { FX.shake(lane, 500, 8); const [x, y] = FX.center(document.getElementById('h' + id)); FX.burst(x, y, { n: 30, speed: 7, colors: [col, '#fff'], shape: 'spark', g: 0.05, life: 40 }); }
  }
  order.forEach((id, i) => {
    if (raceShown.includes(id)) return; raceShown.push(id);
    const pl = document.getElementById('pl' + id); if (pl) pl.textContent = `${i + 1}등`;
    const lane = document.getElementById('h' + id)?.parentElement;
    if (lane) { const r = lane.getBoundingClientRect(); FX.burst(r.right - 60, r.top + r.height / 2, { n: i === 0 ? 120 : 40, speed: i === 0 ? 14 : 8 }); }
    if (i === 0) { sfx.fanfare(); sfx.cheer(); FX.flash('#ffd34d', 500, 0.45); FX.rain(2200); const [cx, cy] = FX.center(stage); FX.floatText(cx, cy, `🏆 ${id + 1}번 ${S.horses[id].name} 1등!`, '#ffd34d', 70); }
    else sfx.ding();
  });
});

// ---------- 결과 ----------
function bars(rows, valKey, max) {
  const m = max || Math.max(1, ...rows.map((r) => Math.abs(r[valKey])));
  return rows.map((r, i) => `<div class="tbar" style="animation-delay:${i * 100}ms">
      <div class="rk">${medal(r.rank || i + 1)}</div><div class="nm" style="color:${r.color || 'var(--text)'}">${esc(r.name)}</div>
      <div class="track2"><div class="fill" style="width:0;background:${r.color || 'linear-gradient(90deg,var(--accent),var(--accent2))'}" data-w="${(Math.max(0, r[valKey]) / m) * 100}"></div></div>
      <div class="sc">${r[valKey]}</div></div>`).join('');
}
const growBars = () => requestAnimationFrame(() => requestAnimationFrame(() => stage.querySelectorAll('.fill').forEach((f) => { f.style.width = f.dataset.w + '%'; })));

// TOP 5를 5위부터 1위까지 차례로 공개
const T5_STEP = 650;
function top5Html(rows) {
  const list = rows.slice(0, 5), n = list.length;
  return `<div class="top5">${list.map((r, i) => `<div class="t5 ${i === 0 ? 'first' : ''}" style="animation-delay:${(n - 1 - i) * T5_STEP + 300}ms">
    <span class="r">${medal(r.rank)}${r.rank > 3 ? '위' : ''}</span>${r.dot || ''}<span style="color:${r.color || 'inherit'}">${esc(r.name)}</span>
    <span class="rec">${esc(r.sub || '')}</span><span class="p" style="color:${r.mainColor || 'var(--text)'}">${r.main}</span></div>`).join('') || '<div class="muted" style="text-align:center">기록이 없어요</div>'}</div>`;
}
function top5Fx(n, big) {
  for (let k = 0; k < n; k++) loops.push(setTimeout(() => (k === n - 1 ? null : sfx.reveal()), k * T5_STEP + 300));
  loops.push(setTimeout(() => {
    const el = stage.querySelector('.t5.first'); if (!el) return;
    const [x, y] = FX.center(el); FX.burst(x, y, { n: big ? 140 : 80, speed: big ? 14 : 10 }); sfx.fanfare();
    if (big) FX.rain(2000);
  }, (n - 1) * T5_STEP + 600));
}
function renderResult() {
  const g = curGame(), R = S.result;
  if (S.hideResults) { stage.innerHTML = `<div class="center"><div style="font-size:100px">🤫</div><h2 class="big">${esc(g.name)} 종료!</h2><p class="sub">결과는 마지막 최종 발표에서 공개됩니다</p></div>`; return; }
  if (R.type === 'bet') return renderBetResult(g, R);
  const rows = R.players.filter((p) => p.record !== '미참여' && p.record !== '미제출').map((p) => ({ name: p.name, rank: p.rank, dot: dotFor(p), sub: p.record, main: `+${p.pts}`, mainColor: 'var(--ok)' }));
  const n = Math.min(5, rows.length);
  if (solo()) {
    stage.innerHTML = `<div class="center" style="justify-content:flex-start"><h2 class="big" style="font-size:46px">${g.emoji} ${esc(g.name)} · TOP 5</h2>${top5Html(rows)}</div>`;
  } else {
    stage.innerHTML = `<div class="res"><div><h3>${g.emoji} ${esc(g.name)} · 팀 결과 <span class="muted" style="font-size:16px">(팀원 평균 획득 점수)</span></h3>${bars(R.teams, 'score', 100)}</div><div><h3>⭐ 개인 TOP 5</h3>${top5Html(rows)}</div></div>`;
    growBars();
  }
  top5Fx(n, false);
}
function renderBetResult(g, R) {
  const bettors = R.players.filter((p) => p.bet > 0);
  const wins = bettors.filter((p) => p.win), loses = bettors.filter((p) => !p.win);
  const worst = [...bettors].sort((a, b) => a.pts - b.pts)[0];
  const orderTxt = R.order ? `<p class="sub" style="margin-bottom:6px">🏁 ${R.order.map((id, i) => `${i + 1}등 <b style="color:${S.horses[id].color}">${id + 1}번 ${esc(S.horses[id].name)}</b>`).join(' · ')}</p>` : '';
  const rows = [...bettors].sort((a, b) => b.pts - a.pts).map((p, i) => ({ name: p.name, rank: i + 1, dot: dotFor(p), sub: p.record, main: signed(p.pts), mainColor: p.pts >= 0 ? 'var(--ok)' : 'var(--bad)' }));
  stage.innerHTML = `<div class="center" style="justify-content:flex-start">
    <h2 class="big" style="font-size:44px">${g.emoji} ${esc(g.name)} 결과</h2>${orderTxt}
    <div class="sum3"><div class="b">🎉 성공<b style="color:var(--ok)">${wins.length}명</b></div><div class="b">💸 실패<b style="color:var(--bad)">${loses.length}명</b></div>
      ${worst && worst.pts < 0 ? `<div class="b">😱 최대 손실<b>${esc(worst.name)} ${worst.pts}</b></div>` : ''}</div>
    <h3 style="font-size:24px;margin-top:4px">💰 이번 판 많이 딴 TOP 5</h3>${top5Html(rows)}</div>`;
  stage.classList.add('surStage');
  top5Fx(Math.min(5, rows.length), true);
}

function renderStandings() {
  if (solo()) {
    const rows = [...S.players].sort((a, b) => b.pts - a.pts).map((p) => ({ name: p.name, rank: p.rank, main: `${p.pts}점`, sub: '' }));
    stage.innerHTML = `<div class="center" style="justify-content:flex-start"><h2 class="big" style="font-size:44px">📊 전체 순위 TOP 5</h2>
      <p class="sub" style="margin-bottom:6px">${S.played.length} / ${S.games.length} 게임 진행 · 서프라이즈 게임에서 뒤집힐 수 있어요!</p>${top5Html(rows)}</div>`;
    top5Fx(Math.min(5, rows.length), false);
  } else {
    const rows = S.teamTable.map((t, i) => ({ ...t, rank: i + 1 }));
    stage.innerHTML = `<div style="max-width:1100px;margin:0 auto"><h2 class="big" style="font-size:42px;margin-bottom:4px">📊 팀 순위</h2><p class="sub" style="margin-bottom:18px">팀원 누적 점수 평균 · ${S.played.length} / ${S.games.length} 게임</p>${bars(rows, 'total')}</div>`;
    growBars();
  }
}

// ---------- 최종 발표 ----------
function renderFinal() {
  const F = S.final, n = F.list.length, step = S.finalStep;
  if (step > n) {
    if (F.mode === 'team') {
      stage.innerHTML = `<div class="center"><h2 class="big">🌟 개인 MVP</h2><div class="mvp">${F.mvp.map((m, i) => `<div class="m" style="animation-delay:${i * 200}ms"><div class="e">${['🥇', '🥈', '🥉'][i]}</div><div class="n">${esc(m.name)}</div><div class="muted">${esc(teamOf(m.team).name)} · ${m.pts}점</div></div>`).join('')}</div><p class="sub" style="margin-top:30px">메뉴(☰) → 행운권 추첨으로 이어가세요 🎁</p></div>`;
    }
    return;
  }
  const from = n - step;
  const winner = step === n ? F.list[0] : null;
  stage.innerHTML = `<div class="center">
    <h2 class="big ${winner ? 'pop' : ''}">${winner ? `🏆 우승 <span style="color:${winner.color || 'var(--accent)'}">${esc(winner.name)}</span>!` : `🏆 최종 발표 ${F.mode === 'solo' ? 'TOP ' + n : ''}`}</h2>
    <p class="sub">${step === 0 ? 'Space를 누를 때마다 5위부터 한 명씩 공개합니다' : winner ? (F.mode === 'team' ? '축하합니다! Space: 개인 MVP' : '축하합니다! 🎉 메뉴(☰) → 행운권 추첨으로 이어가세요') : '두구두구두구…'}</p>
    <div class="finalList">${F.list.map((t, i) => {
      const shown = i >= from;
      return `<div class="frow ${shown ? 'show' : 'hidden'} ${shown && i === 0 ? 'first' : ''}"><span class="r">${shown ? medal(t.rank) + (t.rank > 3 ? '위' : '') : '?'}</span>
        <span style="color:${shown ? (t.color || 'inherit') : 'inherit'}">${shown ? esc(t.name) : '???'}</span><span class="t">${shown ? t.pts + '점' : ''}</span></div>`;
    }).join('')}</div></div>`;
}

// ---------- 추첨 ----------
let rolling = null, lastDrawAt = 0;
function renderDraw() {
  const d = S.draw;
  stage.innerHTML = `<div class="drawWrap"><div class="center">
      <div class="sub">🎁 행운권 추첨 · <span id="nextPrize"></span></div><div class="slot" id="slot">❔</div><div class="prize" id="prizeTxt"></div>
      <button class="btn primary" style="font-size:22px;padding:16px 40px;margin-top:20px" id="drawBtn">추첨하기</button></div>
    <div class="side"><h4>⚙️ 추첨 설정</h4><p class="muted" style="font-size:13px;margin-bottom:6px">경품 (한 줄에 하나, 위에서부터 순서대로)</p>
      <textarea id="prizes">${esc(d.prizes.join('\n'))}</textarea>
      <label style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="excl" ${d.excludeWinners ? 'checked' : ''}> 이미 당첨된 사람 제외</label>
      <div style="display:flex;gap:8px"><button class="btn" id="saveP">저장</button><button class="btn danger" id="clearW">당첨 기록 초기화</button></div>
      <h4 style="margin-top:18px">🎉 당첨자</h4><div id="winners"></div></div></div>`;
  $('#drawBtn').onclick = () => cmd('draw');
  $('#saveP').onclick = () => cmd('drawSettings', { prizes: $('#prizes').value.split('\n'), excludeWinners: $('#excl').checked });
  $('#excl').onchange = () => cmd('drawSettings', { excludeWinners: $('#excl').checked });
  $('#clearW').onclick = () => { if (confirm('당첨 기록을 지울까요?')) cmd('drawSettings', { clear: true }); };
  lastDrawAt = d.last ? d.last.at : 0;
  updateDraw(true);
}
function updateDraw(initial) {
  const d = S.draw;
  $('#winners').innerHTML = d.winners.map((w, i) => `<div class="w">${i + 1}. <b>${esc(w.name)}</b> <span class="muted">${esc(w.prize)}</span></div>`).join('') || '<div class="muted">아직 없음</div>';
  $('#nextPrize').textContent = `다음 경품: ${d.prizes[d.winners.length] || '행운상'}`;
  if (!initial && d.last && d.last.at !== lastDrawAt) { lastDrawAt = d.last.at; if (d.last.empty) { $('#slot').textContent = '대상자 없음'; return; } spin(d.last); }
  else if (initial && d.last && !d.last.empty) { $('#slot').textContent = d.last.name; $('#slot').classList.add('win'); $('#prizeTxt').textContent = `🎉 ${d.last.prize}`; }
}
function spin(w) {
  const names = S.players.map((p) => p.name), slot = $('#slot');
  slot.classList.remove('win'); $('#prizeTxt').textContent = ''; clearTimeout(rolling);
  let i = 0;
  const go = () => {
    if (i >= 32) { slot.textContent = w.name; slot.classList.add('win'); $('#prizeTxt').textContent = `🎉 ${w.prize} 당첨!`; sfx.fanfare(); confetti(); return; }
    slot.textContent = names[Math.floor(Math.random() * names.length)] || '?'; sfx.roll();
    i++; rolling = setTimeout(go, 40 + i * i * 0.22);
  };
  go();
}

// ---------- 컨페티 ----------
function confetti() {
  const c = $('#confetti'), ctx = c.getContext('2d'); c.width = innerWidth; c.height = innerHeight;
  const cols = ['#ffd34d', '#ff5a8a', '#2f9bff', '#2ee59d', '#a66bff'];
  const ps = Array.from({ length: 180 }, () => ({ x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4, r: Math.random() * 6.28, s: 6 + Math.random() * 8, c: cols[Math.floor(Math.random() * 5)] }));
  let f = 0;
  (function step() {
    ctx.clearRect(0, 0, c.width, c.height);
    ps.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.04; p.r += 0.1; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); });
    if (++f < 260) requestAnimationFrame(step); else ctx.clearRect(0, 0, c.width, c.height);
  })();
}

// ---------- 조작 ----------
$('#nextBtn').onclick = () => cmd('next');
$('#menuBtn').onclick = () => $('#menuOv').classList.add('open');
$('#menuOv').onclick = (e) => { if (e.target.id === 'menuOv') $('#menuOv').classList.remove('open'); };
$('#remoteOv').onclick = (e) => { if (e.target.id === 'remoteOv') $('#remoteOv').classList.remove('open'); };
$('#remoteClose').onclick = () => $('#remoteOv').classList.remove('open');
$('#title').onclick = () => { const t = prompt('행사 이름', S?.title); if (t) cmd('title', { title: t }); };
$('#menu').onclick = (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const a = b.dataset.act; $('#menuOv').classList.remove('open');
  if (a === 'title') { const t = prompt('행사 이름', S?.title); if (t) cmd('title', { title: t }); }
  else if (['lobby', 'board', 'standings', 'final', 'draw'].includes(a)) {
    if (S && ['play', 'countdown', 'bet'].includes(S.phase) && !confirm('진행 중인 게임을 중단할까요? (점수 미반영)')) return;
    cmd('goto', { phase: a });
  } else if (a === 'hide') cmd('hide', { value: !S.hideResults });
  else if (a === 'hostlink') {
    const url = `${location.origin}/host/${code}?k=${key}`;
    navigator.clipboard?.writeText(url).then(() => alert('진행자 주소를 복사했어요.\n카톡 나와의 채팅 등에 붙여 넣어 두면 다른 기기에서도 진행자로 들어올 수 있어요.\n(참가자에게는 보내지 마세요)'), () => prompt('아래 진행자 주소를 복사해 두세요', url));
  }
  else if (a === 'remote') { $('#remoteQr').src = `/qr/remote/${code}.png?k=${encodeURIComponent(key)}`; $('#remoteOv').classList.add('open'); }
  else if (a === 'reset') { if (confirm('모든 점수와 진행 기록을 초기화할까요? (참가자는 유지)')) cmd('reset'); }
};
document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if ([' ', 'ArrowRight', 'PageDown', 'Enter'].includes(e.key)) { e.preventDefault(); if ($('#unlock')) $('#unlock').click(); else cmd('next'); }
  else if (/^[1-9]$/.test(e.key)) { const i = +e.key - 1; if (S && i < S.games.length) cmd('game', { index: i }); }
  else if (e.key === 'f' || e.key === 'F') toggleFs();
  else if (e.key === 'm' || e.key === 'M') toggleMute();
  else if (e.key === 'Escape') { $('#menuOv').classList.remove('open'); $('#remoteOv').classList.remove('open'); }
});
