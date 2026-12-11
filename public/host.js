// 진행자(큰 화면) 스크립트
const code = location.pathname.split('/').pop();
const params = new URLSearchParams(location.search);
let key = params.get('k');
try { if (!key) key = localStorage.getItem('hostkey:' + code); else localStorage.setItem('hostkey:' + code, key); } catch (e) {}

const $ = (s) => document.querySelector(s);
const stage = $('#stage');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const socket = io();
let S = null;            // 최신 상태
let lastView = '';       // 다시 그릴지 판단
let timerEnd = 0;        // 로컬 기준 종료 시각
let goAt = 0;
let muted = false;

$('#roomCode').textContent = code;

// ---------- 효과음 ----------
let actx = null;
function tone(freq, dur = 0.15, type = 'sine', vol = 0.25, when = 0) {
  if (muted || !actx) return;
  const t = actx.currentTime + when;
  const o = actx.createOscillator(); const g = actx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
const sfx = {
  tick: () => tone(660, 0.12, 'square', 0.15),
  go: () => { tone(880, 0.35, 'square', 0.2); tone(1320, 0.35, 'square', 0.12, 0.05); },
  ding: () => tone(1046, 0.25, 'triangle', 0.25),
  fanfare: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.25, i * 0.14)),
  reveal: () => { tone(392, 0.15, 'triangle', 0.2); tone(587, 0.3, 'triangle', 0.2, 0.12); },
  roll: () => tone(300 + Math.random() * 500, 0.05, 'square', 0.06),
};
$('#unlock').onclick = () => {
  try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  $('#unlock').remove();
};
function toggleMute() { muted = !muted; $('#soundBtn').textContent = muted ? '🔇' : '🔊'; }
function toggleFs() { if (!document.fullscreenElement) document.documentElement.requestFullscreen?.(); else document.exitFullscreen?.(); }
$('#soundBtn').onclick = toggleMute;
$('#fsBtn').onclick = toggleFs;

// ---------- 연결 ----------
function joinHost() {
  socket.emit('host:join', { code, key }, (r) => {
    if (!r || !r.ok) {
      stage.innerHTML = `<div class="center"><h2 class="big">방을 찾을 수 없어요</h2><p class="sub">서버가 재시작되었거나 주소가 잘못됐어요</p><p style="margin-top:24px"><a class="btn primary" href="/" style="text-decoration:none">새 게임방 만들기</a></p></div>`;
    }
  });
}
socket.on('connect', joinHost);
const cmd = (type, extra = {}) => socket.emit('host:cmd', { type, ...extra });

socket.on('state', (s) => {
  const prev = S;
  S = s;
  if (s.game && s.game.remainingMs != null) timerEnd = Date.now() + s.game.remainingMs;
  if (s.game && s.game.countdownMs != null) goAt = Date.now() + s.game.countdownMs;
  $('#title').textContent = s.title;
  document.title = `진행 화면 · ${s.title}`;
  $('#hideLbl').textContent = s.hideResults ? '숨김 (최종 우승만 발표)' : '공개';
  playSounds(prev, s);
  render();
});

function playSounds(prev, s) {
  if (!prev) return;
  if (prev.phase !== s.phase) {
    if (s.phase === 'play') sfx.go();
    if (s.phase === 'result') sfx.fanfare();
    if (s.phase === 'intro') sfx.ding();
  }
  if (s.phase === 'final' && prev.finalStep !== s.finalStep) {
    const n = s.final ? s.final.teams.length : 0;
    if (s.finalStep === n) { sfx.fanfare(); confetti(); } else sfx.reveal();
  }
  if (s.phase === 'play' && prev.game && s.game && s.game.submitted.length > prev.game.submitted.length) sfx.tick();
}

// ---------- 화면 ----------
function teamOf(id) { return S.teams.find((t) => t.id === id) || { name: '?', color: '#888' }; }
function curGame() { return S.cur != null ? S.games[S.cur] : null; }

function render() {
  if (!S) return;
  const view = S.phase + ':' + S.cur;
  const sameView = view === lastView;
  lastView = view;
  $('#nextBtn').style.visibility = S.phase === 'countdown' ? 'hidden' : 'visible';
  $('#nextBtn').textContent = ({ lobby: '게임 시작 ▶', board: '다음 게임 ▶', intro: '시작 ▶', play: '지금 종료 ■', result: '다음 ▶', standings: '다음 ▶', final: '다음 공개 ▶', draw: '추첨! 🎁' })[S.phase] || '다음 ▶';

  switch (S.phase) {
    case 'lobby': return renderLobby();
    case 'board': return renderBoard();
    case 'intro': return renderIntro();
    case 'countdown': return renderCountdown();
    case 'play': return sameView ? updatePlay() : renderPlay();
    case 'result': return renderResult();
    case 'standings': return renderStandings();
    case 'final': return renderFinal();
    case 'draw': return sameView ? updateDraw() : renderDraw();
  }
}

function renderLobby() {
  const joinUrl = `${location.origin}/play/${code}`;
  const online = S.players.filter((p) => p.online).length;
  const locked = S.played.length > 0;
  stage.innerHTML = `
  <div class="lobby">
    <div class="qrbox">
      <div class="muted" style="font-size:20px;font-weight:700;margin-bottom:12px">📱 폰 카메라로 스캔해서 참가!</div>
      <img src="/qr/play/${code}.png" alt="참가 QR">
      <div class="url">${esc(joinUrl.replace(/^https?:\/\//, ''))}</div>
      <div class="muted" style="margin-top:16px">또는 방 번호</div>
      <div class="room">${code}</div>
    </div>
    <div>
      <div class="teamsHead">
        <h3>참가자 <span style="color:var(--accent)">${online}</span>명</h3>
        <button class="btn" id="shuffle">🔀 팀 자동 배정</button>
        <div class="stepper">
          <span class="muted">팀 수</span>
          <button class="btn" id="tMinus" ${locked ? 'disabled' : ''}>−</button><b>${S.teams.length}</b><button class="btn" id="tPlus" ${locked ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <div class="teams">
        ${S.teams.map((t) => {
          const mem = S.players.filter((p) => p.team === t.id);
          return `<div class="team" style="border-top-color:${t.color}">
            <h4 data-rename="${t.id}" title="클릭해서 팀 이름 변경"><span class="dot" style="background:${t.color}"></span>${esc(t.name)}<small>${mem.length}명</small></h4>
            <div class="members">${mem.map((p) => `<span class="chip ${p.online ? '' : 'off'}" data-kick="${p.pid}" title="클릭해서 내보내기">${esc(p.name)}</span>`).join('') || '<span class="muted">아직 없음</span>'}</div>
          </div>`;
        }).join('')}
      </div>
    </div>
  </div>`;
  $('#shuffle').onclick = () => { if (confirm('참가자 전원을 팀에 고르게 다시 배정할까요?')) cmd('shuffle'); };
  $('#tMinus').onclick = () => cmd('teams', { n: S.teams.length - 1 });
  $('#tPlus').onclick = () => cmd('teams', { n: S.teams.length + 1 });
  stage.querySelectorAll('[data-rename]').forEach((el) => el.onclick = () => {
    const t = S.teams[+el.dataset.rename]; const n = prompt('팀 이름', t.name); if (n) cmd('rename', { team: t.id, name: n });
  });
  stage.querySelectorAll('[data-kick]').forEach((el) => el.onclick = () => {
    if (confirm(`'${el.textContent}' 님을 내보낼까요?`)) cmd('kick', { pid: el.dataset.kick });
  });
}

function nextIndex() { for (let i = 0; i < S.games.length; i++) if (!S.played.includes(i)) return i; return -1; }

function renderBoard() {
  const nx = nextIndex();
  stage.innerHTML = `<div class="center">
    <h2 class="big">${nx === -1 ? '모든 게임 완료! 🎉' : '게임을 골라 주세요'}</h2>
    <p class="sub">${nx === -1 ? 'Space를 누르면 최종 발표가 시작됩니다' : `Space: 다음 순서 <b style="color:var(--accent)">${esc(S.games[nx].name)}</b> · 숫자키나 카드 클릭으로 바로 선택`}</p>
    <div class="board">${S.games.map((g, i) => `
      <div class="gcard ${S.played.includes(i) ? 'done' : ''} ${i === nx ? 'nextup' : ''}" data-g="${i}" style="animation-delay:${i * 80}ms">
        <div class="k">${i + 1}</div><div class="e">${g.emoji}</div><div class="n">${esc(g.name)}</div><div class="t">${esc(g.tagline)}</div>
      </div>`).join('')}</div>
  </div>`;
  stage.querySelectorAll('[data-g]').forEach((el) => el.onclick = () => cmd('game', { index: +el.dataset.g }));
}

function renderIntro() {
  const g = curGame();
  const online = S.players.filter((p) => p.online && p.team != null).length;
  stage.innerHTML = `<div class="center intro">
    <div class="e pop">${g.emoji}</div>
    <h2 class="big up">${esc(g.name)}</h2>
    <p class="sub">${esc(g.tagline)}</p>
    <ul class="rules">${g.rules.map((r, i) => `<li data-n="${i + 1}" class="up" style="animation-delay:${200 + i * 150}ms">${esc(r)}</li>`).join('')}</ul>
    <p class="sub" style="margin-top:22px">참가 <b style="color:var(--text)">${online}</b>명 · 제한시간 ${g.limit}초 · <b style="color:var(--accent)">Space로 시작</b></p>
  </div>`;
}

let cdTimer = null;
function renderCountdown() {
  const g = curGame();
  stage.innerHTML = `<div class="center"><div class="sub">${g.emoji} ${esc(g.name)}</div><div class="count" id="cd">3</div><div class="sub">폰을 보세요!</div></div>`;
  clearInterval(cdTimer);
  let last = null;
  cdTimer = setInterval(() => {
    const el = $('#cd'); if (!el || S.phase !== 'countdown') return clearInterval(cdTimer);
    const left = Math.ceil((goAt - Date.now()) / 1000);
    const txt = left > 0 ? String(left) : 'GO!';
    if (txt !== last) { el.textContent = txt; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); if (left > 0) sfx.tick(); last = txt; }
  }, 80);
}

let playTimer = null;
function renderPlay() {
  const g = curGame();
  if (g.id === 'horse') {
    const lanes = [...new Set(S.game.participants.map((pid) => S.players.find((p) => p.pid === pid)?.team).filter((x) => x != null))].sort((a, b) => a - b);
    stage.innerHTML = `
      <div class="playHead"><h3>${g.emoji} ${esc(g.name)}</h3><div class="left" id="left"></div></div>
      <div class="bar"><i id="barFill"></i></div>
      <div class="track">${lanes.map((id) => { const t = teamOf(id); return `
        <div class="lane" style="border-color:${t.color}"><span class="name" style="color:${t.color}">${esc(t.name)}</span><div class="finish"></div><span class="horse" id="h${id}">🏇</span><span class="place" id="pl${id}"></span></div>`; }).join('')}
      </div>`;
    raceFinish = [];
  } else {
    stage.innerHTML = `
      <div class="playHead"><h3>${g.emoji} ${esc(g.name)}</h3><div class="left" id="left"></div></div>
      <div class="bar"><i id="barFill"></i></div>
      <div class="subCount">기록 제출 <b id="subN">0</b> / <span id="subT">0</span></div>
      <div class="subGrid" id="subGrid"></div>`;
    updatePlay();
  }
  clearInterval(playTimer);
  const total = g.limit * 1000;
  playTimer = setInterval(() => {
    if (S.phase !== 'play') return clearInterval(playTimer);
    const left = Math.max(0, timerEnd - Date.now());
    const l = $('#left'); if (l) l.textContent = (left / 1000).toFixed(0) + '초';
    const b = $('#barFill'); if (b) b.style.width = (left / total) * 100 + '%';
  }, 200);
}

function updatePlay() {
  const g = curGame();
  if (g.id === 'horse') return;
  const parts = S.game.participants;
  const done = new Set(S.game.submitted);
  $('#subN').textContent = done.size;
  $('#subT').textContent = parts.length;
  $('#subGrid').innerHTML = parts.map((pid) => {
    const p = S.players.find((x) => x.pid === pid); if (!p) return '';
    const t = teamOf(p.team);
    return `<span class="chip ${done.has(pid) ? 'on' : ''}"><span class="dot" style="background:${t.color}"></span>${esc(p.name)}${done.has(pid) ? ' ✓' : ''}</span>`;
  }).join('');
}

let raceFinish = [];
socket.on('race', ({ lanes }) => {
  if (!S || S.phase !== 'play') return;
  lanes.forEach((l) => {
    const h = document.getElementById('h' + l.id);
    if (h) h.style.left = `calc(4% + ${l.pos / 100} * (100% - 4% - 90px))`;
    if (l.done && !raceFinish.includes(l.id)) {
      raceFinish.push(l.id);
      const pl = document.getElementById('pl' + l.id);
      if (pl) pl.textContent = raceFinish.length + '위';
      raceFinish.length === 1 ? sfx.fanfare() : sfx.ding();
    }
  });
});

function teamBars(rows, valKey, max) {
  const m = max || Math.max(1, ...rows.map((r) => r[valKey]));
  return rows.map((r, i) => `
    <div class="tbar" style="animation-delay:${i * 120}ms">
      <div class="rk">${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1}</div>
      <div class="nm" style="color:${r.color}">${esc(r.name)}</div>
      <div class="track2"><div class="fill" style="width:0;background:${r.color}" data-w="${(r[valKey] / m) * 100}"></div></div>
      <div class="sc">${r[valKey]}</div>
    </div>`).join('');
}
function growBars() { requestAnimationFrame(() => requestAnimationFrame(() => stage.querySelectorAll('.fill').forEach((f) => { f.style.width = f.dataset.w + '%'; }))); }

function renderResult() {
  const g = curGame();
  if (S.hideResults) {
    stage.innerHTML = `<div class="center"><div style="font-size:100px">🤫</div><h2 class="big">${esc(g.name)} 종료!</h2><p class="sub">결과는 마지막 최종 발표에서 공개됩니다</p></div>`;
    return;
  }
  const R = S.result;
  const isHorse = R.game === 'horse';
  const top = R.players.filter((p) => p.rank != null).slice(0, 6);
  stage.innerHTML = `<div class="res">
    <div><h3>${g.emoji} ${esc(g.name)} · 팀 결과 <span class="muted" style="font-size:16px">${isHorse ? '(도착 순위 점수)' : '(팀원 평균 점수)'}</span></h3>${teamBars(R.teams, 'score', 100)}</div>
    <div><h3>${isHorse ? '🔥 탭 수 TOP' : '⭐ 개인 TOP'}</h3>
      <div class="plist">${top.map((p, i) => { const t = teamOf(p.team); return `
        <div class="prow" style="animation-delay:${300 + i * 100}ms"><span class="rk">${p.rank}</span><span class="dot" style="background:${t.color}"></span><span>${esc(p.name)}</span><span class="rec">${esc(p.record)}</span></div>`; }).join('') || '<div class="muted">기록이 없어요</div>'}
      </div>
    </div>
  </div>`;
  growBars();
}

function renderStandings() {
  const rows = [...S.teams].filter((t) => t.members > 0 || t.total > 0).sort((a, b) => b.total - a.total).map((t) => ({ ...t, score: t.total }));
  stage.innerHTML = `<div style="max-width:1100px;margin:0 auto">
    <h2 class="big" style="font-size:44px;margin-bottom:6px">📊 전체 순위</h2>
    <p class="sub" style="margin-bottom:20px">${S.played.length} / ${S.games.length} 게임 진행</p>
    ${teamBars(rows, 'score')}
  </div>`;
  growBars();
}

function renderFinal() {
  const F = S.final; const n = F.teams.length; const step = S.finalStep;
  // 꼴찌부터 한 팀씩 공개: step k → 아래쪽 k개 팀 공개
  const revealedFrom = n - step; // 이 인덱스 이상 공개
  if (step > n) {
    stage.innerHTML = `<div class="center"><h2 class="big">🌟 개인 MVP</h2><p class="sub">전체 게임 누적 개인 점수</p>
      <div class="mvp">${F.mvp.map((m, i) => { const t = teamOf(m.team); return `<div class="m" style="animation-delay:${i * 200}ms"><div class="e">${['🥇', '🥈', '🥉'][i]}</div><div class="n">${esc(m.name)}</div><div class="muted" style="color:${t.color}">${esc(t.name)} · ${m.pts}점</div></div>`; }).join('')}</div>
      <p class="sub" style="margin-top:30px">메뉴(☰) → 행운권 추첨으로 이어가세요 🎁</p></div>`;
    return;
  }
  const winner = step === n ? F.teams[0] : null;
  stage.innerHTML = `<div class="center">
    <h2 class="big">${winner ? `🏆 우승 <span style="color:${winner.color}">${esc(winner.name)}</span>!` : '🏆 최종 발표'}</h2>
    <p class="sub">${step === 0 ? 'Space를 누를 때마다 꼴찌부터 한 팀씩 공개합니다' : winner ? '축하합니다! Space: 개인 MVP 발표' : '두구두구두구…'}</p>
    <div class="finalList">${F.teams.map((t, i) => {
      const shown = i >= revealedFrom;
      return `<div class="frow ${shown ? 'show' : 'hidden'} ${shown && i === 0 ? 'first' : ''}">
        <span class="r">${shown ? (i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : i + 1 + '위') : '?'}</span>
        <span style="color:${shown ? t.color : 'inherit'}">${shown ? esc(t.name) : '???'}</span>
        <span class="t">${shown ? t.total + '점' : ''}</span></div>`;
    }).join('')}</div></div>`;
}

let rolling = null; let lastDrawAt = 0;
function renderDraw() {
  const d = S.draw;
  stage.innerHTML = `<div class="drawWrap">
    <div class="center">
      <div class="sub">🎁 행운권 추첨 · <span id="nextPrize"></span></div>
      <div class="slot" id="slot">❔</div>
      <div class="prize" id="prizeTxt"></div>
      <button class="btn primary" style="font-size:22px;padding:16px 40px;margin-top:20px" id="drawBtn">추첨하기</button>
    </div>
    <div class="side">
      <h4>⚙️ 추첨 설정</h4>
      <p class="muted" style="font-size:13px;margin-bottom:6px">경품 (한 줄에 하나, 위에서부터 순서대로)</p>
      <textarea id="prizes">${esc(d.prizes.join('\n'))}</textarea>
      <label style="display:flex;gap:8px;align-items:center;margin:10px 0"><input type="checkbox" id="excl" ${d.excludeWinners ? 'checked' : ''}> 이미 당첨된 사람 제외</label>
      <div style="display:flex;gap:8px"><button class="btn" id="saveP">저장</button><button class="btn danger" id="clearW">당첨 기록 초기화</button></div>
      <h4 style="margin-top:18px">🎉 당첨자</h4><div id="winners"></div>
    </div>
  </div>`;
  $('#drawBtn').onclick = () => cmd('draw');
  $('#saveP').onclick = () => cmd('drawSettings', { prizes: $('#prizes').value.split('\n'), excludeWinners: $('#excl').checked });
  $('#excl').onchange = () => cmd('drawSettings', { excludeWinners: $('#excl').checked });
  $('#clearW').onclick = () => { if (confirm('당첨 기록을 지울까요?')) cmd('drawSettings', { clear: true }); };
  lastDrawAt = d.last ? d.last.at : 0;
  updateDraw(true);
}
function updateDraw(initial) {
  const d = S.draw;
  $('#winners').innerHTML = d.winners.map((w, i) => `<div class="w">${i + 1}. <b>${esc(w.name)}</b> <span class="muted">${esc(teamOf(w.team).name)} · ${esc(w.prize)}</span></div>`).join('') || '<div class="muted">아직 없음</div>';
  $('#nextPrize').textContent = `다음 경품: ${d.prizes[d.winners.length] || '행운상'}`;
  if (!initial && d.last && d.last.at !== lastDrawAt) {
    lastDrawAt = d.last.at;
    if (d.last.empty) { $('#slot').textContent = '대상자 없음'; return; }
    spin(d.last);
  } else if (initial && d.last && !d.last.empty) {
    $('#slot').textContent = d.last.name; $('#slot').classList.add('win'); $('#prizeTxt').textContent = `🎉 ${d.last.prize}`;
  }
}
function spin(w) {
  const names = S.players.map((p) => p.name);
  const slot = $('#slot'); slot.classList.remove('win'); $('#prizeTxt').textContent = '';
  clearTimeout(rolling);
  let i = 0; const steps = 32;
  const go = () => {
    if (i >= steps) { slot.textContent = w.name; slot.classList.add('win'); $('#prizeTxt').textContent = `🎉 ${w.prize} 당첨!`; sfx.fanfare(); confetti(); return; }
    slot.textContent = names[Math.floor(Math.random() * names.length)] || '?'; sfx.roll();
    i++; rolling = setTimeout(go, 40 + i * i * 0.22);
  };
  go();
}

// ---------- 컨페티 ----------
function confetti() {
  const c = $('#confetti'); const ctx = c.getContext('2d');
  c.width = innerWidth; c.height = innerHeight;
  const cols = ['#ffd34d', '#ff5a8a', '#2f9bff', '#2ee59d', '#a66bff'];
  const ps = Array.from({ length: 180 }, () => ({ x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.5, vx: (Math.random() - 0.5) * 4, vy: 2 + Math.random() * 4, r: Math.random() * 6.28, s: 6 + Math.random() * 8, c: cols[Math.floor(Math.random() * cols.length)] }));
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
  const a = b.dataset.act;
  $('#menuOv').classList.remove('open');
  if (a === 'title') { const t = prompt('행사 이름', S?.title); if (t) cmd('title', { title: t }); }
  else if (['lobby', 'board', 'standings', 'final', 'draw'].includes(a)) {
    if (S && ['play', 'countdown'].includes(S.phase) && !confirm('진행 중인 게임을 중단할까요? (점수 미반영)')) return;
    cmd('goto', { phase: a });
  }
  else if (a === 'hide') cmd('hide', { value: !S.hideResults });
  else if (a === 'remote') { $('#remoteQr').src = `/qr/remote/${code}.png?k=${encodeURIComponent(key)}`; $('#remoteOv').classList.add('open'); }
  else if (a === 'reset') { if (confirm('모든 점수와 진행 기록을 초기화할까요? (참가자는 유지)')) cmd('reset'); }
};
document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  if ([' ', 'ArrowRight', 'PageDown', 'Enter'].includes(e.key)) { e.preventDefault(); if (!$('#unlock')) cmd('next'); else $('#unlock').click(); }
  else if (/^[1-9]$/.test(e.key)) { const i = +e.key - 1; if (S && i < S.games.length) cmd('game', { index: i }); }
  else if (e.key === 'f' || e.key === 'F') toggleFs();
  else if (e.key === 'm' || e.key === 'M') toggleMute();
  else if (e.key === 'Escape') { $('#menuOv').classList.remove('open'); $('#remoteOv').classList.remove('open'); }
});
