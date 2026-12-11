// 참가자(폰) 스크립트
const code = location.pathname.split('/').pop();
const $ = (s) => document.querySelector(s);
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const socket = io();
const PKEY = 'pid:' + code;
let pid = null; try { pid = localStorage.getItem(PKEY); } catch (e) {}
let S = null, joined = false, lastKey = '', myRecord = null, pickTeam = null, goAt = 0, timers = [];
const buzz = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
$('#roomLbl').textContent = '#' + code;

function clearAll() { timers.forEach((t) => { clearInterval(t); clearTimeout(t); cancelAnimationFrame(t); }); timers = []; }

socket.on('connect', () => {
  socket.emit('player:hello', { code, pid }, (r) => {
    if (!r || !r.ok) { view.innerHTML = `<div class="center"><div class="big">😢</div><h2>방을 찾을 수 없어요</h2><p class="muted">방 번호를 다시 확인해 주세요</p><a class="btn" href="/" style="text-decoration:none;margin-top:12px">처음으로</a></div>`; return; }
    joined = !!r.joined;
    if (!joined) { pid = null; try { localStorage.removeItem(PKEY); } catch (e) {} }
    lastKey = ''; render();
  });
});
socket.on('state', (s) => { S = s; if (s.game && s.game.countdownMs != null) goAt = Date.now() + s.game.countdownMs; render(); });
socket.on('my:record', (r) => { myRecord = r.record; lastKey = ''; render(); });

const me = () => S && S.players.find((p) => p.pid === pid);
const teamOf = (id) => (S && S.teams.find((t) => t.id === id)) || { name: '?', color: '#888' };
const game = () => (S && S.cur != null ? S.games[S.cur] : null);

function renderMe() {
  const m = me();
  $('#me').innerHTML = m ? `<span class="dot" style="background:${teamOf(m.team).color}"></span>${esc(m.name)} · ${esc(teamOf(m.team).name)} · ${m.pts}점` : '';
}

function render() {
  if (!S) return;
  if (joined && !me()) { joined = false; pid = null; try { localStorage.removeItem(PKEY); } catch (e) {} } // 내보내진 경우
  renderMe();
  const g = S.game;
  const isPart = joined && g && g.participants.includes(pid);
  const submitted = isPart && g.submitted.includes(pid);
  const key = [joined, S.phase, S.cur, isPart, submitted, S.finalStep, S.draw.last && S.draw.last.at, S.phase === 'lobby' ? JSON.stringify(S.teams.map((t) => t.name + t.members)) + (me()?.team) : '', S.phase === 'result' ? JSON.stringify(S.result && S.result.game) : ''].join('|');
  if (key === lastKey) return;
  lastKey = key;
  clearAll();
  if (S.phase !== 'play' && S.phase !== 'result') myRecord = null;

  if (!joined) return renderJoin();
  switch (S.phase) {
    case 'lobby': return renderLobby();
    case 'intro': return renderIntro();
    case 'countdown': return renderCountdown();
    case 'play':
      if (!isPart) return wait('👀', '이번 게임은 관전!', '다음 게임부터 참여할 수 있어요');
      if (submitted) return wait('✅', '기록 제출 완료', myRecord ? `<div class="rec">${esc(myRecord)}</div><p class="muted">다른 사람을 기다리는 중…</p>` : '다른 사람을 기다리는 중…');
      return playGame();
    case 'result': return renderResult();
    case 'final': return renderFinal();
    case 'draw': return renderDraw();
    default: return wait('📺', '큰 화면을 봐 주세요', '곧 다음 게임이 시작돼요');
  }
}

function wait(emoji, title, sub) {
  view.innerHTML = `<div class="center"><div class="big pop">${emoji}</div><h2>${title}</h2><div class="muted" style="font-size:17px">${sub || ''}</div></div>`;
}

// ---------- 입장 ----------
function renderJoin() {
  let saved = ''; try { saved = localStorage.getItem('pname') || ''; } catch (e) {}
  view.innerHTML = `<div class="card up">
    <h2>👋 게임쇼 참가</h2>
    <p class="muted" style="margin-top:4px">${esc(S.title)}</p>
    <div style="margin-top:16px;font-weight:700">이름 (최대 12자)</div>
    <input class="name" id="nm" maxlength="12" placeholder="예: 차명로" value="${esc(saved)}">
    <div style="font-weight:700;margin-bottom:8px">팀 선택 <span class="muted" style="font-weight:500">(안 고르면 자동 배정)</span></div>
    <div class="tgrid">${S.teams.map((t) => `<button class="tbtn ${pickTeam === t.id ? 'sel' : ''}" data-t="${t.id}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)} <span class="muted">${t.members}</span></button>`).join('')}</div>
    <button class="btn primary cta" id="go">입장하기</button>
    <p class="muted" id="err" style="margin-top:8px;color:var(--bad)"></p>
  </div>`;
  view.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { pickTeam = +b.dataset.t; view.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#go').onclick = () => {
    const name = $('#nm').value.trim();
    if (!name) { $('#err').textContent = '이름을 입력해 주세요'; return; }
    try { localStorage.setItem('pname', name); } catch (e) {}
    socket.emit('player:join', { name, team: pickTeam }, (r) => {
      if (!r || !r.ok) { $('#err').textContent = (r && r.reason) || '입장 실패'; return; }
      pid = r.pid; joined = true; try { localStorage.setItem(PKEY, pid); } catch (e) {}
      lastKey = ''; // 곧 도착하는 state로 다시 그림
    });
  };
}

function renderLobby() {
  const m = me();
  view.innerHTML = `<div class="center">
    <div class="big pop">🙌</div><h2>입장 완료!</h2>
    <p class="muted">큰 화면에 내 이름이 보이면 성공이에요</p>
    <div class="card" style="width:100%;margin-top:18px">
      <div style="font-weight:700;margin-bottom:10px">내 팀 (시작 전까지 변경 가능)</div>
      <div class="tgrid">${S.teams.map((t) => `<button class="tbtn ${m.team === t.id ? 'sel' : ''}" data-t="${t.id}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)} <span class="muted">${t.members}</span></button>`).join('')}</div>
    </div></div>`;
  view.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => socket.emit('player:team', { team: +b.dataset.t }));
}

function renderIntro() {
  const g = game();
  view.innerHTML = `<div class="center">
    <div class="big pop">${g.emoji}</div><h2>${esc(g.name)}</h2><p class="muted">${esc(g.tagline)}</p>
    <ul class="rules card" style="width:100%;margin-top:10px">${g.rules.map((r, i) => `<li data-n="${i + 1}">${esc(r)}</li>`).join('')}</ul>
    <p class="muted" style="margin-top:8px">진행자가 시작하면 바로 시작돼요!</p></div>`;
}

function renderCountdown() {
  const g = game();
  view.innerHTML = `<div class="center"><div class="muted" style="font-size:20px">${g.emoji} ${esc(g.name)}</div><div class="count" id="cd">3</div><div class="muted">준비!</div></div>`;
  let last = '';
  timers.push(setInterval(() => {
    const left = Math.ceil((goAt - Date.now()) / 1000);
    const t = left > 0 ? String(left) : 'GO!';
    if (t !== last) { last = t; const el = $('#cd'); if (el) { el.textContent = t; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } buzz(30); }
  }, 80));
}

function submit(value) { socket.emit('player:submit', { value }); }

function playGame() {
  const g = game();
  ({ t82: playT82, target: playTarget, n16: () => playNumbers(false), r16: () => playNumbers(true), horse: playHorse })[g.id]();
}

// ---------- 블라인드 8.2초 ----------
function playT82() {
  view.innerHTML = `<div class="center">
    <div class="muted" style="font-size:18px">목표</div><div style="font-size:34px;font-weight:900;color:var(--accent)">8.20초</div>
    <div class="clock" id="clk">0.00</div>
    <div class="muted" id="msg">START를 누르면 시작! 3초 뒤 시계가 사라져요</div>
    <button class="round start" id="btn">START</button></div>`;
  let t0 = 0, running = false, raf = 0;
  const clk = $('#clk'), btn = $('#btn');
  const loop = () => {
    const e = performance.now() - t0;
    if (e < 3000) clk.textContent = (e / 1000).toFixed(2);
    else { clk.textContent = '?.??'; clk.classList.add('blind'); $('#msg').textContent = '속으로 세세요… 🤫'; }
    raf = requestAnimationFrame(loop); timers.push(raf);
  };
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (!running) {
      running = true; t0 = performance.now(); buzz(20);
      btn.className = 'round stop'; btn.textContent = 'STOP'; loop();
    } else {
      const e = performance.now() - t0; cancelAnimationFrame(raf); buzz(60);
      btn.disabled = true;
      clk.classList.remove('blind'); clk.textContent = (e / 1000).toFixed(2);
      submit(Math.round(e));
    }
  });
}

// ---------- 1→16 / 16→1 셔플 ----------
function playNumbers(reverse) {
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let slots = shuffle(Array.from({ length: 16 }, (_, i) => i + 1)); // 칸별 숫자 (null=사라짐)
  let next = reverse ? 16 : 1;
  let penalty = 0; const t0 = performance.now(); let done = false;
  view.innerHTML = `<div class="hud"><span class="n">다음 <b id="nx">${next}</b></span><span class="t" id="tm">0.00</span></div>
    <div class="grid16" id="g"></div>
    <p class="muted" style="text-align:center">${reverse ? '16 → 1 거꾸로! 누를 때마다 섞여요 🌀' : '1부터 16까지 순서대로!'} · 오답 +1초</p>`;
  const G = $('#g');
  const draw = () => {
    G.innerHTML = slots.map((n, i) => `<button class="cell ${n == null ? 'gone' : ''}" data-i="${i}">${n ?? ''}</button>`).join('');
  };
  draw();
  G.addEventListener('pointerdown', (ev) => {
    const c = ev.target.closest('.cell'); if (!c || done) return; ev.preventDefault();
    const i = +c.dataset.i; const n = slots[i]; if (n == null) return;
    if (n === next) {
      buzz(15); slots[i] = null;
      next += reverse ? -1 : 1;
      if ((reverse && next < 1) || (!reverse && next > 16)) {
        done = true; const total = performance.now() - t0 + penalty;
        $('#tm').textContent = (total / 1000).toFixed(2); submit(Math.round(total)); return;
      }
      $('#nx').textContent = next;
      if (reverse) {
        // 남은 숫자를 16칸 전체에 다시 흩뿌리기
        const left = slots.filter((x) => x != null);
        const pos = shuffle(Array.from({ length: 16 }, (_, k) => k)).slice(0, left.length);
        slots = Array(16).fill(null); pos.forEach((p, k) => { slots[p] = left[k]; });
        draw();
      } else { c.classList.add('gone'); }
    } else {
      penalty += 1000; buzz([40, 30, 40]);
      c.classList.remove('wrong'); void c.offsetWidth; c.classList.add('wrong');
    }
  });
  timers.push(setInterval(() => { if (!done) $('#tm').textContent = ((performance.now() - t0 + penalty) / 1000).toFixed(2); }, 50));
}

// ---------- 과녁 명중 ----------
function playTarget() {
  view.innerHTML = `<div class="shots" id="shots"><span>1발 -</span><span>2발 -</span><span>3발 -</span></div>
    <canvas id="tgt" width="600" height="600"></canvas>
    <div style="text-align:center;font-size:20px;font-weight:800" id="msg">세로선이 과녁 가운데 올 때 탭!</div>
    <div style="text-align:center;margin-top:6px" class="muted">합계 <b id="sum" style="color:var(--accent);font-size:24px">0</b>점</div>`;
  const cv = $('#tgt'), ctx = cv.getContext('2d');
  const W = 600, C = 300, R = 270;
  const RINGS = [[1.0, 2, '#f4f5ff'], [0.8, 4, '#3a4080'], [0.6, 6, '#2f9bff'], [0.4, 8, '#ff5a5f'], [0.2, 10, '#ffd34d']];
  const PERIODS = [2.3, 1.8, 1.35]; // 왕복 시간(초), 발마다 빨라짐
  let shot = 0, stage = 'x', lockX = 0, lockY = 0, st = performance.now(), off = Math.random(), hits = [], sum = 0, done = false;
  const tri = (u) => { const f = u - Math.floor(u); return f < 0.5 ? f * 2 : 2 - f * 2; };
  const posNow = () => 20 + tri((performance.now() - st) / 1000 / PERIODS[shot] + off) * (W - 40);
  const scoreAt = (x, y) => { const d = Math.hypot(x - C, y - C) / R; for (let k = RINGS.length - 1; k >= 0; k--) if (d <= RINGS[k][0]) return RINGS[k][1]; return 0; };
  function frame() {
    ctx.clearRect(0, 0, W, W);
    RINGS.forEach(([r, , col]) => { ctx.beginPath(); ctx.arc(C, C, R * r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); });
    ctx.fillStyle = '#111'; ctx.font = 'bold 22px sans-serif'; ctx.textAlign = 'center';
    hits.forEach((h) => { ctx.beginPath(); ctx.arc(h.x, h.y, 13, 0, Math.PI * 2); ctx.fillStyle = '#111'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke(); });
    if (!done) {
      ctx.lineWidth = 6; ctx.strokeStyle = '#ff2e63';
      if (stage === 'x') { const x = posNow(); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, W); ctx.stroke(); }
      else if (stage === 'y') {
        ctx.strokeStyle = 'rgba(255,46,99,.5)'; ctx.beginPath(); ctx.moveTo(lockX, 0); ctx.lineTo(lockX, W); ctx.stroke();
        ctx.strokeStyle = '#ff2e63'; const y = posNow(); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
    }
    timers.push(requestAnimationFrame(frame));
  }
  frame();
  cv.addEventListener('pointerdown', (ev) => {
    ev.preventDefault(); if (done || stage === 'show') return;
    buzz(20);
    if (stage === 'x') { lockX = posNow(); stage = 'y'; st = performance.now(); off = Math.random(); $('#msg').textContent = '이번엔 가로선! 가운데서 탭!'; return; }
    lockY = posNow(); const s = scoreAt(lockX, lockY);
    hits.push({ x: lockX, y: lockY }); sum += s; stage = 'show';
    $('#shots').children[shot].textContent = `${shot + 1}발 ${s}점`;
    $('#sum').textContent = sum; $('#msg').textContent = s >= 10 ? '🎯 정중앙!!' : s >= 6 ? '👍 좋아요!' : s > 0 ? '아깝다!' : '빗나감 😅';
    buzz(s >= 8 ? [30, 40, 30] : 40);
    timers.push(setTimeout(() => {
      shot++;
      if (shot >= 3) { done = true; submit(sum); return; }
      stage = 'x'; st = performance.now(); off = Math.random(); $('#msg').textContent = `${shot + 1}발째 · 더 빨라져요!`;
    }, 900));
  });
}

// ---------- 경마 ----------
function playHorse() {
  const m = me(); const t = teamOf(m.team);
  view.innerHTML = `<div class="center">
    <div style="font-weight:800;font-size:18px"><span class="dot" style="background:${t.color}"></span> ${esc(t.name)}의 말 🏇 <span id="rk" class="pill"></span></div>
    <div class="mini" style="max-width:340px"><i id="prog" style="width:0;background:${t.color}"></i></div>
    <button class="tap" id="tap" style="background:${t.color}">달려!</button>
    <div class="muted" style="margin-top:14px">내 탭 <b id="cnt" style="color:var(--text);font-size:22px">0</b></div></div>`;
  let pending = 0, count = 0;
  const btn = $('#tap');
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault(); pending++; count++; $('#cnt').textContent = count;
    btn.classList.add('hit'); setTimeout(() => btn.classList.remove('hit'), 60); buzz(8);
  });
  timers.push(setInterval(() => { if (pending) { socket.emit('horse:tap', { n: pending }); pending = 0; } }, 150));
}
socket.on('race', ({ lanes }) => {
  const m = me(); if (!m) return;
  const my = lanes.find((l) => l.id === m.team); if (!my) return;
  const p = $('#prog'); if (p) p.style.width = my.pos + '%';
  const rank = [...lanes].sort((a, b) => b.pos - a.pos).findIndex((l) => l.id === m.team) + 1;
  const rk = $('#rk'); if (rk) rk.textContent = my.done ? '🏁 골인!' : `현재 ${rank}위`;
  const b = $('#tap'); if (b && my.done) { b.disabled = true; b.textContent = '골인!'; }
});

// ---------- 결과 ----------
function renderResult() {
  const g = game(); const R = S.result;
  if (S.hideResults) return wait('🤫', `${g.name} 종료!`, `${myRecord ? `내 기록 <b style="color:var(--accent)">${esc(myRecord)}</b><br>` : ''}결과는 마지막에 공개돼요`);
  const mine = R && R.players.find((p) => p.pid === pid);
  const m = me(); const tr = R && R.teams.findIndex((t) => t.id === m.team);
  if (!mine) return wait('📺', '큰 화면에서 결과 확인!', '');
  view.innerHTML = `<div class="center">
    <div class="big pop">${mine.rank === 1 ? '🥇' : mine.rank === 2 ? '🥈' : mine.rank === 3 ? '🥉' : '🎮'}</div>
    <h2>${esc(g.name)} 결과</h2>
    <div class="rec">${esc(mine.record)}</div>
    <div class="card" style="width:100%;margin-top:10px;font-size:18px;line-height:1.9">
      ${mine.rank ? `개인 순위 <b>${mine.rank}위</b> / ${R.players.filter((p) => p.rank != null).length}명<br>` : ''}
      획득 점수 <b style="color:var(--accent)">+${mine.pts}</b><br>
      ${tr >= 0 ? `우리 팀 <b style="color:${teamOf(m.team).color}">${tr + 1}위</b> (${R.teams[tr].score}점)` : ''}
    </div></div>`;
}

function renderFinal() {
  const F = S.final; const m = me(); const n = F.teams.length;
  const idx = F.teams.findIndex((t) => t.id === m.team);
  const shown = idx >= n - S.finalStep;
  if (S.finalStep > n) return wait('🌟', '개인 MVP 발표 중!', '큰 화면을 봐 주세요');
  if (!shown) return wait('🥁', '최종 발표 중…', '큰 화면을 봐 주세요! 우리 팀은 아직 안 불렸어요');
  if (idx === 0) return wait('🏆', '우리 팀 우승!!', `${esc(teamOf(m.team).name)} 축하합니다 🎉`);
  wait('👏', `우리 팀 최종 ${idx + 1}위`, `${F.teams[idx].total}점 · 수고하셨어요!`);
}

const drawSeen = {};
function renderDraw() {
  const L = S.draw.last;
  if (L && !drawSeen[L.at]) drawSeen[L.at] = Date.now();
  const age = L ? Date.now() - drawSeen[L.at] : 0;
  if (L && !L.empty && L.pid === pid && age < 4500) { // 큰 화면 슬롯이 멈춘 뒤 공개
    timers.push(setTimeout(() => { lastKey = ''; render(); }, 4500 - age));
    return wait('🥁', '추첨 중…', '두근두근');
  }
  if (L && !L.empty && L.pid === pid && age < 120000) return wait('🎉', '당첨!!', `<b style="color:var(--accent);font-size:22px">${esc(L.prize)}</b><br>앞으로 나와 주세요!`);
  wait('🎁', '행운권 추첨 중', '두근두근… 큰 화면을 봐 주세요');
}
