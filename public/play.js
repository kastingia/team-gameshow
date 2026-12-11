// 참가자(폰) 스크립트 v2
const code = location.pathname.split('/').pop();
const $ = (s) => document.querySelector(s);
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const socket = io();
const PKEY = 'pid:' + code;
let pid = null; try { pid = localStorage.getItem(PKEY); } catch (e) {}
let S = null, joined = false, lastKey = '', goAt = 0, timers = [];
let my = { record: null, pts: null, bet: null, threshold: null };
let pickTeam = null;
const buzz = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
const clearAll = () => { timers.forEach((t) => { clearInterval(t); clearTimeout(t); cancelAnimationFrame(t); }); timers = []; motionOff(); };
$('#roomLbl').textContent = '#' + code;

socket.on('connect', () => socket.emit('player:hello', { code, pid }, (r) => {
  if (!r || !r.ok) { view.innerHTML = `<div class="center"><div class="big">😢</div><h2>방을 찾을 수 없어요</h2><p class="muted">방 번호를 다시 확인해 주세요</p><a class="btn" href="/" style="text-decoration:none;margin-top:12px">처음으로</a></div>`; return; }
  joined = !!r.joined;
  if (!joined) { pid = null; try { localStorage.removeItem(PKEY); } catch (e) {} }
  lastKey = ''; render();
}));
socket.on('state', (s) => {
  const prevPhase = S && S.phase, prevCur = S && S.cur;
  S = s;
  if (s.game && s.game.countdownMs != null) goAt = Date.now() + s.game.countdownMs;
  if (prevCur !== s.cur || (s.phase === 'intro' && prevPhase !== 'intro')) my = { record: null, pts: null, bet: null, threshold: null };
  render();
});
socket.on('my', (m) => { Object.assign(my, m); if (m.record != null || m.bet) { lastKey = ''; render(); } });

const me = () => S && S.players.find((p) => p.pid === pid);
const teamOf = (id) => (S && S.teams.find((t) => t.id === id)) || { name: '?', color: '#888' };
const game = () => (S && S.cur != null ? S.games[S.cur] : null);
const solo = () => S.mode === 'solo';

function renderMe() {
  const m = me();
  $('#me').innerHTML = m ? `${solo() ? '' : `<span class="dot" style="background:${teamOf(m.team).color}"></span>`}${esc(m.name)} · ${m.pts}점 · ${m.rank}위` : '';
}

function render() {
  if (!S) return;
  if (joined && !me()) { joined = false; pid = null; try { localStorage.removeItem(PKEY); } catch (e) {} }
  renderMe();
  const g = S.game;
  const isPart = joined && g && g.participants.includes(pid);
  const submitted = isPart && g.submitted.includes(pid);
  const key = [joined, S.mode, S.phase, S.cur, isPart, submitted, S.finalStep, S.draw.last && S.draw.last.at,
    S.phase === 'lobby' ? JSON.stringify(S.teams.map((t) => t.name + t.members)) + me()?.team : '',
    S.phase === 'bet' ? JSON.stringify(my.bet) : '', S.phase === 'result' ? (S.result && S.result.game) : ''].join('|');
  if (key === lastKey) return;
  lastKey = key;
  clearAll();
  if (!joined) return renderJoin();
  switch (S.phase) {
    case 'lobby': return renderLobby();
    case 'intro': return renderIntro();
    case 'bet': return renderBet();
    case 'countdown': return renderCountdown();
    case 'play':
      if (!isPart) return wait('👀', '이번 게임은 관전!', '다음 게임부터 참여할 수 있어요');
      if (submitted) return wait('✅', '기록 제출 완료', `<div class="rec">${esc(my.record || '')}</div>${my.pts != null ? `<div style="font-size:22px;font-weight:800;margin-top:6px">+${my.pts}점</div>` : ''}<p class="muted">다른 사람을 기다리는 중…</p>`);
      return playGame();
    case 'result': return renderResult();
    case 'final': return renderFinal();
    case 'draw': return renderDraw();
    default: { const m = me(); return wait('📺', '큰 화면을 봐 주세요', `현재 <b style="color:var(--accent)">${m.rank}위</b> · ${m.pts}점<br>곧 다음 게임이 시작돼요`); }
  }
}
function wait(emoji, title, sub) { view.innerHTML = `<div class="center"><div class="big pop">${emoji}</div><h2>${title}</h2><div class="muted" style="font-size:17px;line-height:1.6">${sub || ''}</div></div>`; }

// ---------- 입장 ----------
function teamButtons(sel) { return `<div class="tgrid">${S.teams.map((t) => `<button class="tbtn ${sel === t.id ? 'sel' : ''}" data-t="${t.id}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)} <span class="muted">${t.members}</span></button>`).join('')}</div>`; }
function renderJoin() {
  let saved = ''; try { saved = localStorage.getItem('pname') || ''; } catch (e) {}
  view.innerHTML = `<div class="card up"><h2>👋 게임쇼 참가</h2><p class="muted" style="margin-top:4px">${esc(S.title)} · ${solo() ? '개인전' : '팀전'}</p>
    <div style="margin-top:16px;font-weight:700">이름 (최대 12자)</div>
    <input class="name" id="nm" maxlength="12" placeholder="예: 차명로" value="${esc(saved)}">
    ${solo() ? '' : `<div style="font-weight:700;margin-bottom:8px">팀 선택 <span class="muted" style="font-weight:500">(안 고르면 자동 배정)</span></div>${teamButtons(pickTeam)}`}
    <button class="btn primary cta" id="go">입장하기</button><p class="muted" id="err" style="margin-top:8px;color:var(--bad)"></p></div>`;
  view.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { pickTeam = +b.dataset.t; view.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#go').onclick = () => {
    const name = $('#nm').value.trim();
    if (!name) { $('#err').textContent = '이름을 입력해 주세요'; return; }
    try { localStorage.setItem('pname', name); } catch (e) {}
    socket.emit('player:join', { name, team: pickTeam }, (r) => {
      if (!r || !r.ok) { $('#err').textContent = (r && r.reason) || '입장 실패'; return; }
      pid = r.pid; joined = true; try { localStorage.setItem(PKEY, pid); } catch (e) {}
      lastKey = '';
    });
  };
}
function renderLobby() {
  const m = me();
  view.innerHTML = `<div class="center"><div class="big pop">🙌</div><h2>입장 완료!</h2><p class="muted">큰 화면에 내 이름이 보이면 성공이에요</p>
    ${solo() ? '' : `<div class="card" style="width:100%;margin-top:18px"><div style="font-weight:700;margin-bottom:10px">내 팀 (시작 전까지 변경 가능)</div>${teamButtons(m.team)}</div>`}</div>`;
  view.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => socket.emit('player:team', { team: +b.dataset.t }));
}
function renderIntro() {
  const g = game();
  view.innerHTML = `<div class="center">${g.surprise ? '<div class="pill" style="background:#3b2a05;border-color:var(--accent);color:var(--accent)">🎉 SURPRISE GAME</div>' : ''}
    <div class="big pop">${g.emoji}</div><h2>${esc(g.name)}</h2><p class="muted">${esc(g.tagline)}</p>
    <ul class="rules card" style="width:100%;margin-top:10px">${g.rules.map((r, i) => `<li data-n="${i + 1}">${esc(r)}</li>`).join('')}</ul>
    <div style="color:var(--accent);font-weight:700;margin-top:8px">🏅 ${esc(g.scoring)}</div>
    <p class="muted" style="margin-top:8px">${g.type === 'bet' ? '곧 배팅이 시작돼요!' : '진행자가 시작하면 바로 시작돼요!'}</p></div>`;
}

// ---------- 배팅 ----------
async function askMotion() {
  try { if (window.DeviceMotionEvent && typeof DeviceMotionEvent.requestPermission === 'function') await DeviceMotionEvent.requestPermission(); } catch (e) {}
}
function renderBet() {
  const g = game(), m = me();
  const max = Math.max(100, m.pts);
  const b = my.bet;
  let amt = b ? b.amount : Math.min(max, Math.round(max / 2 / 10) * 10);
  let horse = b ? b.horse : null;
  view.innerHTML = `<div class="betBox up">
    <h2 style="text-align:center">${g.emoji} ${esc(g.name)}${g.id === 'shake' ? ' 배팅' : ''}</h2>
    <p class="muted" style="text-align:center;margin-top:4px">내 점수 <b style="color:var(--text)">${m.pts}점</b> · 최대 ${max}점까지</p>
    ${g.id === 'horse' ? `<div class="hgrid">${S.horses.map((h, i) => `<button class="hbtn" data-h="${i}" style="${horse === i ? `border-color:${h.color};background:#24203a` : ''}"><span class="e">🏇</span><span style="color:${h.color}">${i + 1}번 ${esc(h.name)}</span></button>`).join('')}</div>` : '<div style="text-align:center;font-size:70px;margin:8px 0">🍺</div>'}
    <div class="card" style="margin-top:6px">
      <div class="amt" id="amt">${amt}</div>
      <input type="range" id="rng" min="0" max="${max}" step="10" value="${amt}">
      <div class="quick"><button data-q="0">0</button><button data-q=".25">25%</button><button data-q=".5">50%</button><button data-q="1">올인</button></div>
      <div class="outcome"><span class="ok" id="oWin"></span><span class="no" id="oLose"></span></div>
    </div>
    <button class="btn primary cta" id="ok">${b ? '✅ 배팅 완료 (다시 바꾸기)' : '배팅 확정'}</button>
    <p class="muted" style="text-align:center;margin-top:8px" id="note">${g.id === 'shake' ? '확정을 누르면 흔들기 센서 사용을 물어볼 수 있어요 → 허용' : '진행자가 마감하기 전까지 바꿀 수 있어요'}</p></div>`;
  const upd = () => {
    $('#amt').textContent = amt; $('#rng').value = amt;
    $('#oWin').textContent = `성공 → ${m.pts + amt}점`; $('#oLose').textContent = `실패 → ${Math.max(0, m.pts - amt)}점`;
  };
  upd();
  $('#rng').oninput = (e) => { amt = +e.target.value; upd(); };
  view.querySelectorAll('[data-q]').forEach((x) => x.onclick = () => { amt = Math.round((max * +x.dataset.q) / 10) * 10; if (x.dataset.q === '1') amt = max; upd(); });
  view.querySelectorAll('[data-h]').forEach((x) => x.onclick = () => {
    horse = +x.dataset.h;
    view.querySelectorAll('[data-h]').forEach((y) => { const h = S.horses[+y.dataset.h]; y.style.borderColor = +y.dataset.h === horse ? h.color : ''; y.style.background = +y.dataset.h === horse ? '#24203a' : ''; });
  });
  $('#ok').onclick = async () => {
    if (g.id === 'horse' && horse == null) { $('#note').textContent = '👆 먼저 말을 골라 주세요!'; $('#note').style.color = 'var(--bad)'; return; }
    if (g.id === 'shake') await askMotion();
    socket.emit('player:bet', { amount: amt, horse });
    buzz(30);
  };
}

function renderCountdown() {
  const g = game();
  view.innerHTML = `<div class="center"><div class="muted" style="font-size:20px">${g.emoji} ${esc(g.name)}</div><div class="count" id="cd">${g.cd}</div><div class="muted">${g.id === 't82' ? '0이 되면 시계가 자동으로 시작돼요!' : g.id === 'shake' ? '폰을 꽉 잡으세요!' : '준비!'}</div></div>`;
  let last = '';
  timers.push(setInterval(() => {
    const left = Math.ceil((goAt - Date.now()) / 1000);
    const t = left > 0 ? String(left) : 'GO!';
    if (t !== last) { last = t; const el = $('#cd'); if (el) { el.textContent = t; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); } buzz(30); }
  }, 80));
}

const submit = (data) => socket.emit('player:submit', data);
function playGame() {
  ({ t82: playT82, target: playTarget, n16: () => playNumbers(false), r16: () => playNumbers(true), halli: playHalli, hoop: playHoop, gugu: playGugu, horse: playHorse, shake: playShake })[game().id]();
}

// ---------- 블라인드 8.2초 (자동 시작) ----------
function playT82() {
  view.innerHTML = `<div class="center"><div class="muted" style="font-size:18px">목표</div><div style="font-size:34px;font-weight:900;color:var(--accent)">8.20초</div>
    <div class="clock" id="clk">0.00</div><div class="muted" id="msg">시계가 돌아가고 있어요! 3초 뒤 사라져요</div>
    <button class="round stop" id="btn">STOP</button></div>`;
  const t0 = performance.now(), clk = $('#clk'), btn = $('#btn');
  let stopped = false;
  const loop = () => {
    if (stopped) return;
    const e = performance.now() - t0;
    if (e < 3000) clk.textContent = (e / 1000).toFixed(2);
    else if (!clk.classList.contains('blind')) { clk.textContent = '?.??'; clk.classList.add('blind'); $('#msg').textContent = '속으로 세세요… 🤫'; }
    timers.push(requestAnimationFrame(loop));
  };
  loop();
  btn.addEventListener('pointerdown', (ev) => {
    ev.preventDefault(); if (stopped) return;
    stopped = true; const e = performance.now() - t0; buzz(60);
    btn.disabled = true; clk.classList.remove('blind'); clk.textContent = (e / 1000).toFixed(2);
    submit({ ms: Math.round(e) });
  });
}

// ---------- 1→16 / 16→1 ----------
function playNumbers(reverse) {
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let slots = shuffle(Array.from({ length: 16 }, (_, i) => i + 1));
  let next = reverse ? 16 : 1, penalty = 0, done = false;
  const t0 = performance.now();
  view.innerHTML = `<div class="hud"><span class="n">다음 <b id="nx">${next}</b></span><span class="t" id="tm">0.00</span></div><div class="grid16" id="g"></div>
    <p class="muted" style="text-align:center">${reverse ? '16 → 1 거꾸로! 누를 때마다 섞여요 🌀' : '1부터 16까지 순서대로!'} · 오답 +1초</p>`;
  const G = $('#g');
  const draw = () => { G.innerHTML = slots.map((n, i) => `<button class="cell ${n == null ? 'gone' : ''}" data-i="${i}">${n ?? ''}</button>`).join(''); };
  draw();
  G.addEventListener('pointerdown', (ev) => {
    const c = ev.target.closest('.cell'); if (!c || done) return; ev.preventDefault();
    const i = +c.dataset.i, n = slots[i]; if (n == null) return;
    if (n === next) {
      buzz(15); slots[i] = null; next += reverse ? -1 : 1;
      if ((reverse && next < 1) || (!reverse && next > 16)) { done = true; const total = performance.now() - t0 + penalty; $('#tm').textContent = (total / 1000).toFixed(2); submit({ ms: Math.round(total) }); return; }
      $('#nx').textContent = next;
      if (reverse) {
        const left = slots.filter((x) => x != null);
        const pos = shuffle(Array.from({ length: 16 }, (_, k) => k)).slice(0, left.length);
        slots = Array(16).fill(null); pos.forEach((p, k) => { slots[p] = left[k]; }); draw();
      } else c.classList.add('gone');
    } else { penalty += 1000; buzz([40, 30, 40]); c.classList.remove('wrong'); void c.offsetWidth; c.classList.add('wrong'); }
  });
  timers.push(setInterval(() => { if (!done) $('#tm').textContent = ((performance.now() - t0 + penalty) / 1000).toFixed(2); }, 50));
}

// ---------- 과녁 (10겹) ----------
function playTarget() {
  view.innerHTML = `<div class="shots" id="shots"><span>1발 -</span><span>2발 -</span><span>3발 -</span></div>
    <canvas id="tgt" width="600" height="600"></canvas>
    <div style="text-align:center;font-size:20px;font-weight:800" id="msg">세로선이 과녁 가운데 올 때 탭!</div>
    <div style="text-align:center;margin-top:6px" class="muted">합계 <b id="sum" style="color:var(--accent);font-size:24px">0</b>점 · 정중앙 30점</div>`;
  const cv = $('#tgt'), ctx = cv.getContext('2d');
  const W = 600, C = 300, R = 280;
  const PTS = [30, 27, 24, 21, 18, 15, 12, 9, 6, 3];
  const COLS = ['#ffd34d', '#ffd34d', '#ff5a5f', '#ff5a5f', '#2f9bff', '#2f9bff', '#2b2f55', '#2b2f55', '#f4f5ff', '#f4f5ff'];
  const PERIODS = [2.3, 1.8, 1.35];
  let shot = 0, stage = 'x', lockX = 0, st = performance.now(), off = Math.random(), hits = [], shots = [], done = false;
  const tri = (u) => { const f = u - Math.floor(u); return f < 0.5 ? f * 2 : 2 - f * 2; };
  const posNow = () => 20 + tri((performance.now() - st) / 1000 / PERIODS[shot] + off) * (W - 40);
  const scoreAt = (x, y) => { const d = Math.hypot(x - C, y - C) / R; const k = Math.floor(d * 10); return k < 10 ? PTS[k] : 0; };
  function frame() {
    ctx.clearRect(0, 0, W, W);
    for (let k = 9; k >= 0; k--) { ctx.beginPath(); ctx.arc(C, C, (R * (k + 1)) / 10, 0, Math.PI * 2); ctx.fillStyle = COLS[k]; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke(); }
    ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'center';
    [0, 3, 6, 9].forEach((k) => ctx.fillText(PTS[k], C, C - (R * (k + 0.5)) / 10 + 6));
    hits.forEach((h) => { ctx.beginPath(); ctx.arc(h.x, h.y, 12, 0, Math.PI * 2); ctx.fillStyle = '#111'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke(); });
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
    const lockY = posNow(), s = scoreAt(lockX, lockY);
    hits.push({ x: lockX, y: lockY }); shots.push(s); stage = 'show';
    $('#shots').children[shot].textContent = `${shot + 1}발 ${s}점`;
    $('#sum').textContent = shots.reduce((a, b) => a + b, 0);
    $('#msg').textContent = s === 30 ? '🎯 정중앙!!' : s >= 21 ? '👍 좋아요!' : s > 0 ? '아깝다!' : '빗나감 😅';
    buzz(s >= 24 ? [30, 40, 30] : 40);
    timers.push(setTimeout(() => {
      shot++;
      if (shot >= 3) { done = true; submit({ shots }); return; }
      stage = 'x'; st = performance.now(); off = Math.random(); $('#msg').textContent = `${shot + 1}발째 · 더 빨라져요!`;
    }, 900));
  });
}

// ---------- 할리갈리 ----------
let H = null;
function cardHtml(c) { return c ? `<div class="fr">${Array(c.n).fill(S.fruits[c.f]).join('')}</div>` : ''; }
function playHalli() {
  H = { i: -1, shownAt: 0, rung: -1, score: 0 };
  view.innerHTML = `<div class="center" style="justify-content:flex-start;padding-top:6px">
    <div class="muted">라운드 <b id="hr" style="color:var(--text)">1</b>/4 · 같은 과일 <b style="color:var(--accent)">딱 5개</b>면 종!</div>
    <div class="hcards" style="margin-top:10px">
      <div class="hc" id="pa0"><div class="who">🤖 AI 알파</div><div class="hcard empty" id="k0"></div></div>
      <div class="hc" id="pa1"><div class="who">🤖 AI 베타</div><div class="hcard empty" id="k1"></div></div>
    </div>
    <button class="bellBtn" id="bell">🔔</button><div class="fb" id="fb"></div></div>`;
  $('#bell').addEventListener('pointerdown', (ev) => {
    ev.preventDefault();
    if (H.i < 0 || H.rung === H.i) return;
    H.rung = H.i; buzz(25);
    socket.emit('halli:ring', { i: H.i, rt: Math.round(performance.now() - H.shownAt) });
  });
}
socket.on('halli', (m) => {
  if (!H || !$('#bell')) return;
  if (m.type === 'flip') {
    if (m.reset) { ['k0', 'k1'].forEach((id) => { const k = $('#' + id); k.className = 'hcard empty'; k.innerHTML = ''; }); $('#fb').textContent = ''; }
    const k = $('#k' + m.p); k.className = 'hcard'; k.innerHTML = cardHtml(m.card); void k.offsetWidth; k.classList.add('flipIn');
    $('#pa0').classList.toggle('turn', m.p === 0); $('#pa1').classList.toggle('turn', m.p === 1);
    $('#hr').textContent = m.round + 1;
    H.i = m.i; H.shownAt = performance.now();
  } else if (m.type === 'ok') { $('#fb').innerHTML = '<span class="ok">✅ 땡! 종 쳤다</span>'; }
  else if (m.type === 'false') { $('#fb').innerHTML = '<span class="no">❌ 헛종! −5점</span>'; buzz([60, 40, 60]); }
  else if (m.type === 'round') {
    const mine = m.list.findIndex((x) => x.pid === pid);
    $('#fb').innerHTML = mine >= 0 ? `<span class="ok">🔔 ${mine + 1}등! +${m.list[mine].pts}점</span>` : (m.list.length ? `🥇 ${esc(m.list[0].name)} ${(m.list[0].rt / 1000).toFixed(2)}초` : '아무도 못 쳤어요!');
    H.rung = H.i;
  }
});

// ---------- 농구 ----------
function playHoop() {
  const DUR = (game().play || 20) * 1000;
  view.innerHTML = `<div class="hud"><span class="n">골 <b id="mk">0</b></span><span class="t" id="ht">20.0</span></div>
    <canvas id="hoop" width="400" height="600"></canvas>
    <p class="muted" style="text-align:center">공을 <b style="color:var(--text)">위로 쓸어올려</b> 던지세요 · 비스듬히 쓸면 방향 조절</p>`;
  const cv = $('#hoop'), ctx = cv.getContext('2d');
  const W = 400, BX = 200, BY = 520, HY = 150;
  let makes = 0, t0 = performance.now(), ball = null, msg = '', msgT = 0, phase0 = Math.random() * 6, done = false, start = null;
  const speed = () => 1.5 + makes * 0.28;
  let ang = phase0, lastT = performance.now();
  const hoopX = () => 200 + 135 * Math.sin(ang);
  function frame(now) {
    const dt = (now - lastT) / 1000; lastT = now; ang += dt * speed();
    const left = Math.max(0, DUR - (now - t0));
    $('#ht').textContent = (left / 1000).toFixed(1);
    ctx.clearRect(0, 0, W, 600);
    const hx = hoopX();
    ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.fillRect(hx - 55, HY - 70, 110, 62);
    ctx.strokeStyle = '#ff5a5f'; ctx.lineWidth = 4; ctx.strokeRect(hx - 22, HY - 52, 44, 34);
    ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 2;
    for (let k = -3; k <= 3; k++) { ctx.beginPath(); ctx.moveTo(hx + k * 11, HY); ctx.lineTo(hx + k * 7, HY + 40); ctx.stroke(); }
    let drawRim = () => { ctx.strokeStyle = '#ff7a1a'; ctx.lineWidth = 7; ctx.beginPath(); ctx.ellipse(hx, HY, 40, 9, 0, 0, Math.PI * 2); ctx.stroke(); };
    if (ball) {
      const u = Math.min(1, (now - ball.t) / 650);
      const x = ball.x0 + (ball.x1 - ball.x0) * u;
      const y = u < 0.75 ? BY - (BY - 70) * Math.sin((u / 0.75) * Math.PI / 2) : 70 + (HY - 70) * ((u - 0.75) / 0.25);
      const r = 34 - 14 * u;
      if (u >= 0.75) drawRim();
      ctx.font = `${r * 2}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🏀', x, y);
      if (u < 0.75) drawRim();
      if (u >= 1) {
        const ok = Math.abs(ball.x1 - hx) < 30;
        if (ok) { makes++; $('#mk').textContent = makes; msg = makes % 3 === 0 ? '🔥 불붙었다!' : '골!! 🎉'; buzz([20, 30, 20]); } else { msg = '아깝다!'; buzz(40); }
        msgT = now; ball = null;
      }
    } else {
      drawRim();
      if (!done) { ctx.font = '68px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🏀', BX, BY); }
    }
    if (msg && now - msgT < 700) { ctx.font = 'bold 40px sans-serif'; ctx.fillStyle = msg.startsWith('아') ? '#ff9fb6' : '#ffd34d'; ctx.textAlign = 'center'; ctx.fillText(msg, 200, 330); }
    if (left <= 0 && !done) { done = true; submit({ makes }); return; }
    timers.push(requestAnimationFrame(frame));
  }
  timers.push(requestAnimationFrame(frame));
  const pt = (ev) => { const r = cv.getBoundingClientRect(); return { x: ((ev.clientX - r.left) / r.width) * 400, y: ((ev.clientY - r.top) / r.height) * 600 }; };
  cv.addEventListener('pointerdown', (ev) => { ev.preventDefault(); start = pt(ev); });
  cv.addEventListener('pointerup', (ev) => {
    ev.preventDefault(); if (!start || ball || done) return;
    const e = pt(ev), dy = start.y - e.y, dx = e.x - start.x; start = null;
    if (dy < -20) return;
    ball = { t: performance.now(), x0: BX, x1: Math.max(30, Math.min(370, BX + dx * 1.6)) };
  });
}

// ---------- 구구단 ----------
function playGugu() {
  const DUR = (game().play || 30) * 1000;
  let correct = 0, wrong = 0, done = false, cur = null;
  const t0 = performance.now();
  view.innerHTML = `<div class="hud"><span class="n">정답 <b id="gc">0</b>/10 · 오답 <span id="gw">0</span></span><span class="t" id="gt">30.0</span></div>
    <div class="q" id="q"></div><div class="opts" id="o"></div>`;
  const shuffle = (a) => a.sort(() => Math.random() - 0.5);
  const next = () => {
    const a = 2 + Math.floor(Math.random() * 8), b = 2 + Math.floor(Math.random() * 8), ans = a * b;
    const set = new Set([ans]);
    const cands = shuffle([ans + a, ans - a, ans + b, ans - b, ans + 1, ans - 1, ans + 10, (a + 1) * (b - 1)]).filter((x) => x > 0);
    for (const c of cands) { if (set.size >= 4) break; set.add(c); }
    cur = { a, b, ans };
    $('#q').textContent = `${a} × ${b}`;
    $('#o').innerHTML = shuffle([...set]).map((v) => `<button data-v="${v}">${v}</button>`).join('');
  };
  const finish = () => { if (done) return; done = true; submit({ correct, wrong }); };
  $('#o').addEventListener('pointerdown', (ev) => {
    const b = ev.target.closest('button'); if (!b || done) return; ev.preventDefault();
    if (+b.dataset.v === cur.ans) { correct++; $('#gc').textContent = correct; b.classList.add('right'); buzz(15); if (correct >= 10) return finish(); setTimeout(next, 150); }
    else { wrong++; $('#gw').textContent = wrong; b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong'); buzz([40, 30, 40]); }
  });
  next();
  timers.push(setInterval(() => { const left = Math.max(0, DUR - (performance.now() - t0)); $('#gt').textContent = (left / 1000).toFixed(1); if (left <= 0) finish(); }, 50));
}

// ---------- 경마 (관전) ----------
function playHorse() {
  const b = my.bet;
  const mine = b && b.amount ? b.horse : null;
  view.innerHTML = `<div class="center" style="justify-content:flex-start;padding-top:10px">
    <h2>🏇 레이스 중!</h2>
    <p class="muted">${mine != null ? `내 말 <b style="color:${S.horses[mine].color}">${mine + 1}번 ${esc(S.horses[mine].name)}</b> · 배팅 ${b.amount}점 · 1·2등이면 성공!` : '이번엔 배팅 안 했어요 · 구경해요'}</p>
    <div class="card" style="width:100%;margin-top:12px">${S.horses.map((h, i) => `<div class="mlane ${i === mine ? 'mine' : ''}"><span style="width:70px;color:${h.color}">${i + 1}번 ${esc(h.name)}</span><div class="tr"><i id="mh${i}" style="width:0;background:${h.color}"></i></div><span id="mp${i}" style="width:34px"></span></div>`).join('')}</div>
    <div style="font-size:22px;font-weight:900;color:var(--accent);margin-top:14px;min-height:30px" id="rm"></div></div>`;
}
socket.on('race', ({ horses, order, msg }) => {
  if (!$('#mh0')) return;
  horses.forEach((h) => { const el = $('#mh' + h.id); if (el) el.style.width = h.pos + '%'; });
  order.forEach((id, i) => { const el = $('#mp' + id); if (el) el.textContent = `${i + 1}등`; });
  if (msg) $('#rm').textContent = msg;
});

// ---------- 맥주 흔들기 ----------
let motionHandler = null;
function motionOff() { if (motionHandler) { window.removeEventListener('devicemotion', motionHandler); motionHandler = null; } }
function playShake() {
  const DUR = 5000;
  const th = my.threshold || 3200;
  let energy = 0, boom = false, prev = null, done = false;
  const t0 = performance.now();
  view.innerHTML = `<div class="center" style="justify-content:flex-start;padding-top:6px">
    <div class="clock" id="st" style="font-size:54px">5.0</div>
    <div class="beer shaking" id="beer"><div class="liq"></div><div class="foam" id="foam"></div></div>
    <h2 id="sm">흔들어! 흔들어! 🍺</h2><p class="muted">센서가 안 되면 맥주를 마구 연타!</p></div>`;
  const bump = (v) => {
    if (done || boom) return;
    energy += v;
    $('#foam').style.height = Math.min(38, (energy / th) * 38) + '%';
    if (energy >= th) {
      boom = true; buzz([80, 40, 120]);
      socket.emit('shake:boom', { energy: Math.round(energy) });
      $('#beer').classList.remove('shaking');
      $('#beer').outerHTML = '<div class="boomTxt">💥🍺💥</div>';
      $('#sm').textContent = '빵!! 터졌다! 성공 🎉';
    }
  };
  motionHandler = (e) => {
    const a = e.accelerationIncludingGravity || e.acceleration; if (!a || a.x == null) return;
    if (prev) bump(Math.min(40, Math.abs(a.x - prev.x) + Math.abs(a.y - prev.y) + Math.abs(a.z - prev.z)));
    prev = { x: a.x, y: a.y, z: a.z };
  };
  window.addEventListener('devicemotion', motionHandler);
  view.addEventListener('pointerdown', () => bump(120));
  timers.push(setInterval(() => {
    const left = Math.max(0, DUR - (performance.now() - t0));
    const el = $('#st'); if (el) el.textContent = (left / 1000).toFixed(1);
    if (left <= 0 && !done) { done = true; motionOff(); if (!boom) { const b = $('#beer'); if (b) b.classList.remove('shaking'); $('#sm').textContent = '😢 안 터졌어요… 실패'; } }
  }, 50));
}

// ---------- 결과 ----------
function renderResult() {
  const g = game(), R = S.result;
  const mine = R && R.players.find((p) => p.pid === pid);
  const m = me();
  if (S.hideResults) return wait('🤫', `${g.name} 종료!`, `${mine ? `내 기록 <b style="color:var(--accent)">${esc(mine.record)}</b><br>` : ''}결과는 마지막에 공개돼요`);
  if (!mine) return wait('📺', '큰 화면에서 결과 확인!', '');
  if (R.type === 'bet') {
    if (!mine.bet) return wait('🙂', '배팅 안 함', `${esc(mine.record)}<br>현재 ${m.pts}점 · ${m.rank}위`);
    return wait(mine.win ? '🎉' : '💸', mine.win ? '성공!' : '실패…', `<div class="rec" style="color:${mine.win ? 'var(--ok)' : 'var(--bad)'}">${mine.pts > 0 ? '+' : ''}${mine.pts}점</div>${esc(mine.record)}<br>현재 <b style="color:var(--text)">${m.pts}점 · ${m.rank}위</b>`);
  }
  view.innerHTML = `<div class="center"><div class="big pop">${mine.rank === 1 ? '🥇' : mine.rank === 2 ? '🥈' : mine.rank === 3 ? '🥉' : '🎮'}</div>
    <h2>${esc(g.name)} 결과</h2><div class="rec">+${mine.pts}점</div><div class="muted" style="font-size:18px">${esc(mine.record)}</div>
    <div class="card" style="width:100%;margin-top:12px;font-size:18px;line-height:1.9">이번 게임 <b>${mine.rank}위</b> / ${R.players.length}명<br>누적 <b style="color:var(--accent)">${m.pts}점 · 전체 ${m.rank}위</b></div></div>`;
}
function renderFinal() {
  const F = S.final, n = F.list.length, step = S.finalStep, m = me();
  if (F.mode === 'team') {
    const idx = F.list.findIndex((t) => t.id === m.team);
    if (step > n) return wait('🌟', '개인 MVP 발표 중!', '큰 화면을 봐 주세요');
    if (idx < n - step) return wait('🥁', '최종 발표 중…', '우리 팀은 아직 안 불렸어요');
    return idx === 0 ? wait('🏆', '우리 팀 우승!!', '축하합니다 🎉') : wait('👏', `우리 팀 최종 ${idx + 1}위`, '수고하셨어요!');
  }
  const idx = F.list.findIndex((p) => p.pid === pid);
  if (idx >= 0 && idx >= n - step) return idx === 0 ? wait('🏆', '최종 우승!!', `${m.pts}점 · 축하합니다 🎉`) : wait('👏', `최종 ${F.list[idx].rank}위!`, `${m.pts}점 · 축하합니다`);
  if (step > n || (idx < 0 && step >= n)) return wait('👏', `최종 ${m.rank}위`, `${m.pts}점 · 수고하셨어요!`);
  wait('🥁', '최종 발표 중…', '두구두구… 큰 화면을 봐 주세요!');
}
const drawSeen = {};
function renderDraw() {
  const L = S.draw.last;
  if (L && !drawSeen[L.at]) drawSeen[L.at] = Date.now();
  const age = L ? Date.now() - drawSeen[L.at] : 0;
  if (L && !L.empty && L.pid === pid && age < 4500) { timers.push(setTimeout(() => { lastKey = ''; render(); }, 4500 - age)); return wait('🥁', '추첨 중…', '두근두근'); }
  if (L && !L.empty && L.pid === pid && age < 120000) return wait('🎉', '당첨!!', `<b style="color:var(--accent);font-size:22px">${esc(L.prize)}</b><br>앞으로 나와 주세요!`);
  wait('🎁', '행운권 추첨 중', '두근두근… 큰 화면을 봐 주세요');
}
