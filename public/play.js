// 참가자(폰) 스크립트 v2
const code = location.pathname.split('/').pop();
const $ = (s) => document.querySelector(s);
const view = $('#view');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const socket = io({ reconnectionDelay: 500, reconnectionDelayMax: 3000, timeout: 15000 });
const PKEY = 'pid:' + code;
let pid = null; try { pid = localStorage.getItem(PKEY); } catch (e) {}
let S = null, joined = false, lastKey = '', goAt = 0, timers = [];
let my = { record: null, pts: null, bet: null, shake: null };
let pickTeam = null, toastMsg = '';
const buzz = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };
const clearAll = () => { timers.forEach((t) => { clearInterval(t); clearTimeout(t); cancelAnimationFrame(t); }); timers = []; };
$('#roomLbl').textContent = '#' + code;

// ---------- 연결 상태 (끊기면 자동 재연결 + 안내 띠) ----------
const net = document.createElement('div');
net.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99;padding:10px;text-align:center;font-weight:800;background:#ff5a5f;color:#fff;display:none';
document.body.appendChild(net);
const netShow = (t) => { net.textContent = t; net.style.display = t ? 'block' : 'none'; };
socket.on('disconnect', () => netShow('🔄 연결이 끊겼어요 · 자동으로 다시 연결하는 중…'));
socket.io.on('reconnect_attempt', (n) => netShow(`🔄 다시 연결하는 중… (${n})`));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !socket.connected) socket.connect(); });
window.addEventListener('online', () => { if (!socket.connected) socket.connect(); });
let helloRetry = null;
function hello() {
  clearTimeout(helloRetry);
  socket.emit('player:hello', { code, pid }, (r) => {
    if (!r || !r.ok) {
      // 서버가 다시 시작돼 방이 잠깐 없을 수 있음 → 진행자가 복구할 때까지 자동 재시도
      netShow('');
      view.innerHTML = `<div class="center"><div class="big">⏳</div><h2>방을 찾는 중이에요</h2><p class="muted">방 번호 ${code} · 진행자가 방을 다시 열면 자동으로 이어져요<br>번호가 틀렸다면 처음으로 돌아가 주세요</p><a class="btn" href="/" style="text-decoration:none;margin-top:12px">처음으로</a></div>`;
      lastKey = ''; helloRetry = setTimeout(hello, 4000); return;
    }
    netShow('');
    onHello(r);
  });
}
socket.on('connect', hello);
function onHello(r) {
  joined = !!r.joined;
  if (!joined) { pid = null; try { localStorage.removeItem(PKEY); } catch (e) {} }
  lastKey = ''; render();
}
socket.on('state', (s) => {
  const prevPhase = S && S.phase, prevCur = S && S.cur;
  S = s;
  if (s.game && s.game.countdownMs != null) goAt = Date.now() + s.game.countdownMs;
  if (prevCur !== s.cur || (s.phase === 'intro' && prevPhase !== 'intro')) my = { record: null, pts: null, bet: null, shake: null };
  render();
});
socket.on('my', (m) => { Object.assign(my, m); if (m.record != null || m.bet) { lastKey = ''; render(); } if (m.shake) onShakeResult(); });
// 같은 이름으로 다른 기기(브라우저)에서 다시 들어온 경우
socket.on('kicked', () => { joined = false; socket.disconnect(); view.innerHTML = `<div class="center"><div class="big">📱</div><h2>다른 화면에서 다시 접속했어요</h2><p class="muted">새로 연 화면에서 계속 참여하세요</p></div>`; });

const me = () => S && S.players.find((p) => p.pid === pid);
const teamOf = (id) => (S && S.teams.find((t) => t.id === id)) || { name: '?', color: '#888' };
const game = () => (S && S.cur != null ? S.games[S.cur] : null);
const solo = () => S.mode === 'solo';

function renderMe() {
  const m = me();
  $('#me').innerHTML = m ? `${solo() ? '' : `<span class="dot" style="background:${teamOf(m.team).color}"></span>`}${esc(m.name)}` : '';
}

function render() {
  if (!S) return;
  if (joined && !me()) { joined = false; pid = null; try { localStorage.removeItem(PKEY); } catch (e) {} }
  renderMe();
  const g = S.game;
  const isPart = joined && g && g.participants.includes(pid);
  const submitted = isPart && g.submitted.includes(pid);
  if (!joined) {
    // 입장 화면은 한 번만 그림 (다른 사람이 들어와도 입력 중인 이름이 지워지지 않게)
    if (lastKey !== 'join:' + S.mode) { lastKey = 'join:' + S.mode; clearAll(); renderJoin(); }
    else S.teams.forEach((t) => { const c = view.querySelector(`[data-t="${t.id}"] .muted`); if (c) c.textContent = t.members; });
    return;
  }
  const key = [joined, S.mode, S.phase, S.cur, isPart, submitted, S.finalStep, S.draw.last && S.draw.last.at,
    S.phase === 'lobby' && S.mode === 'team' ? JSON.stringify(S.teams.map((t) => t.name + t.members)) + me()?.team : '',
    S.phase === 'bet' ? JSON.stringify(my.bet) : '', S.phase === 'result' ? (S.result && S.result.game) : ''].join('|');
  if (key === lastKey) return;
  lastKey = key;
  clearAll();
  switch (S.phase) {
    case 'lobby': return renderLobby();
    case 'intro': return renderIntro();
    case 'bet': return renderBet();
    case 'countdown': return renderCountdown();
    case 'play':
      if (!isPart) return wait('👀', '이번 게임은 관전!', '다음 게임부터 참여할 수 있어요');
      if (submitted) return wait('✅', '기록 제출 완료', `<div class="rec">${esc(my.record || '')}</div><p class="muted">다른 사람을 기다리는 중…</p>`);
      return playGame();
    case 'result': return renderResult();
    case 'final': return renderFinal();
    case 'draw': return renderDraw();
    default: return wait('📺', '큰 화면을 봐 주세요', '곧 다음 게임이 시작돼요');
  }
}
function wait(emoji, title, sub) {
  view.innerHTML = `<div class="center"><div class="big pop">${emoji}</div><h2>${title}</h2><div class="muted" style="font-size:17px;line-height:1.6">${sub || ''}</div>${toastMsg ? `<div class="pill" style="margin-top:14px;color:var(--accent)">${esc(toastMsg)}</div>` : ''}</div>`;
  toastMsg = '';
}

// ---------- 입장 ----------
function teamButtons(sel) { return `<div class="tgrid">${S.teams.map((t) => `<button class="tbtn ${sel === t.id ? 'sel' : ''}" data-t="${t.id}"><span class="dot" style="background:${t.color}"></span>${esc(t.name)} <span class="muted">${t.members}</span></button>`).join('')}</div>`; }
function renderJoin() {
  let saved = ''; try { saved = localStorage.getItem('pname') || ''; } catch (e) {}
  view.innerHTML = `<div class="card up"><h2>🎡 연수원랜드 입장</h2><p class="muted" style="margin-top:4px">${esc(S.title)} · ${solo() ? '개인전' : '팀전'}</p>
    <div style="margin-top:16px;font-weight:700">이름 (최대 12자)</div>
    <input class="name" id="nm" maxlength="12" placeholder="예: 차명로" value="${esc(saved)}">
    <p class="muted" style="font-size:13px;margin:-8px 0 12px">연결이 끊겼다면 같은 이름으로 들어오면 점수가 이어져요</p>
    ${solo() ? '' : `<div style="font-weight:700;margin-bottom:8px">팀 선택 <span class="muted" style="font-weight:500">(안 고르면 자동 배정)</span></div>${teamButtons(pickTeam)}`}
    <button class="btn primary cta" id="go">입장하기</button><p class="muted" id="err" style="margin-top:8px;color:var(--bad)"></p></div>`;
  view.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { pickTeam = +b.dataset.t; view.querySelectorAll('[data-t]').forEach((x) => x.classList.toggle('sel', x === b)); });
  $('#nm').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#go').click(); });
  $('#go').onclick = () => {
    const name = $('#nm').value.trim();
    if (!name) { $('#err').textContent = '이름을 입력해 주세요'; return; }
    try { localStorage.setItem('pname', name); } catch (e) {}
    $('#go').disabled = true; $('#go').textContent = '입장 중…';
    const send = (force) => socket.timeout(8000).emit('player:join', { name, team: pickTeam, force }, (err, r) => {
      $('#go').disabled = false; $('#go').textContent = '입장하기';
      if (err) { $('#err').textContent = '응답이 늦어요. 한 번 더 눌러 주세요'; return; }
      if (r && r.dup) {
        $('#err').innerHTML = `${esc(r.reason)}<br>본인이 맞으면 이어하기를, 아니면 이름 뒤에 숫자를 붙여 주세요.<br><button class="btn" id="again" style="margin-top:8px">🔄 본인이에요 · 이어하기</button>`;
        $('#again').onclick = () => send(true);
        return;
      }
      if (!r || !r.ok) { $('#err').textContent = (r && r.reason) || '입장 실패'; return; }
      pid = r.pid; joined = true; try { localStorage.setItem(PKEY, pid); } catch (e) {}
      if (r.late) toastMsg = `앞서 진행된 게임 ${r.late}개는 미참여 점수(각 50점)로 반영됐어요`;
      if (r.rejoined) toastMsg = '다시 연결됐어요! 이어서 참여해요';
      lastKey = '';
    });
    send(false);
  };
}
function renderLobby() {
  const m = me();
  view.innerHTML = `<div class="center"><div class="big pop">🙌</div><h2>입장 완료!</h2><p class="muted">큰 화면에 내 이름이 보이면 성공이에요</p>${toastMsg ? `<div class="pill" style="margin-top:10px;color:var(--accent)">${esc(toastMsg)}</div>` : ''}
    ${solo() ? '' : `<div class="card" style="width:100%;margin-top:18px"><div style="font-weight:700;margin-bottom:10px">내 팀 (시작 전까지 변경 가능)</div>${teamButtons(m.team)}</div>`}</div>`;
  view.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => socket.emit('player:team', { team: +b.dataset.t }));
}
function renderIntro() {
  const g = game();
  view.innerHTML = `<div class="center">${g.surprise ? '<div class="pill" style="background:#3b2a05;border-color:var(--accent);color:var(--accent)">🎉 SURPRISE GAME</div>' : ''}
    <h2>${g.emoji} ${esc(g.name)}</h2><p class="muted">${esc(g.tagline)}</p>
    <canvas id="demo" style="width:170px;aspect-ratio:300/540;border-radius:20px;border:6px solid #2b2f55;margin-top:8px"></canvas>
    <ul class="rules card" style="width:100%;margin-top:10px">${g.rules.map((r, i) => `<li data-n="${i + 1}">${esc(r)}</li>`).join('')}</ul>
    <div style="color:var(--accent);font-weight:700;margin-top:8px">🏅 ${esc(g.scoring)}</div>
    <p class="muted" style="margin-top:8px">${g.type === 'bet' ? '곧 배팅이 시작돼요!' : '진행자가 시작하면 바로 시작돼요!'}</p></div>`;
  if (window.GameDemo) GameDemo.mount($('#demo'), g.id);
}

// ---------- 배팅 ----------
function renderBet() {
  const g = game(), m = me();
  const [lo, hi, step] = g.id === 'shake' ? [10, 50, 5] : [0, 100, 10];
  const b = my.bet;
  let pct = b ? b.pct : g.id === 'shake' ? 20 : 50;
  let horse = b ? b.horse : null;
  const RATE = ['+100%', '+50%', '−50%', '−100%'];
  view.innerHTML = `<div class="betBox up">
    <h2 style="text-align:center">${g.emoji} ${esc(g.name)}</h2>
    <p class="muted" style="text-align:center;margin-top:4px">내 점수 <b style="color:var(--text)">${m.pts}점</b> · ${lo}~${hi}% 배팅 가능</p>
    ${g.id === 'horse' ? `<div class="hgrid">${S.horses.map((h, i) => `<button class="hbtn" data-h="${i}" style="${horse === i ? `border-color:${h.color};background:#24203a` : ''}"><span class="e">🏇</span><span style="color:${h.color}">${i + 1}번 ${esc(h.name)}</span></button>`).join('')}</div>
      <div class="muted" style="text-align:center;font-size:14px">내 말 순위별: 1등 +100% · 2등 +50% · 3등 −50% · 4등 −100%</div>` : '<div style="text-align:center;font-size:70px;margin:8px 0">🍺</div>'}
    <div class="card" style="margin-top:8px">
      <div class="amt"><span id="pct">${pct}</span>%<span style="font-size:22px;color:var(--muted)"> · <span id="amt"></span>점</span></div>
      <input type="range" id="rng" min="${lo}" max="${hi}" step="${step}" value="${pct}">
      <div class="quick">${(g.id === 'shake' ? [10, 20, 30, 50] : [0, 30, 50, 100]).map((q) => `<button data-q="${q}">${q === 100 ? '올인' : q + '%'}</button>`).join('')}</div>
      <div id="out" style="margin-top:12px;font-size:15px;line-height:1.7"></div>
    </div>
    <button class="btn primary cta" id="ok">${b ? '✅ 배팅 완료 (다시 바꾸기)' : '배팅 확정'}</button>
    <p class="muted" style="text-align:center;margin-top:8px" id="note">${g.id === 'horse' ? '0%면 점수 변동 없이 구경만 해요 · ' : ''}진행자가 마감하기 전까지 바꿀 수 있어요</p></div>`;
  const upd = () => {
    const amt = Math.round((m.pts * pct) / 100);
    $('#pct').textContent = pct; $('#rng').value = pct; $('#amt').textContent = amt;
    if (g.id === 'shake') $('#out').innerHTML = `당첨 확률 <b style="color:var(--accent);font-size:20px">${100 - pct}%</b><div class="outcome" style="margin-top:4px"><span class="ok">당첨 → ${m.pts + amt}점</span><span class="no">꽝 → ${m.pts - amt}점</span></div>`;
    else $('#out').innerHTML = amt ? `<div class="outcome"><span class="ok">1등 ${m.pts + amt} · 2등 ${m.pts + Math.round(amt / 2)}</span><span class="no">3등 ${m.pts - Math.round(amt / 2)} · 4등 ${m.pts - amt}</span></div>` : '<span class="muted">0% → 점수 변동 없이 구경</span>';
  };
  upd();
  $('#rng').oninput = (e) => { pct = +e.target.value; upd(); };
  view.querySelectorAll('[data-q]').forEach((x) => x.onclick = () => { pct = +x.dataset.q; upd(); });
  view.querySelectorAll('[data-h]').forEach((x) => x.onclick = () => {
    horse = +x.dataset.h;
    view.querySelectorAll('[data-h]').forEach((y) => { const h = S.horses[+y.dataset.h]; y.style.borderColor = +y.dataset.h === horse ? h.color : ''; y.style.background = +y.dataset.h === horse ? '#24203a' : ''; });
  });
  $('#ok').onclick = () => {
    if (g.id === 'horse' && horse == null && pct > 0) { $('#note').textContent = '👆 먼저 말을 골라 주세요!'; $('#note').style.color = 'var(--bad)'; return; }
    socket.emit('player:bet', { pct, horse: horse ?? 0 });
    buzz(30);
  };
}

function renderCountdown() {
  const g = game();
  view.innerHTML = `<div class="center"><div class="muted" style="font-size:20px">${g.emoji} ${esc(g.name)}</div><div class="count" id="cd">${g.cd}</div><div class="muted">${g.id === 't82' ? '0이 되면 시계가 자동으로 시작돼요!' : '준비!'}</div></div>`;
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
  let shot = 0, stage = 'x', lockX = 0, st = performance.now(), off = Math.random(), hits = [], shots = [], dists = [], done = false;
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
    hits.push({ x: lockX, y: lockY }); shots.push(s); dists.push(Math.hypot(lockX - C, lockY - C) / R); stage = 'show';
    $('#shots').children[shot].textContent = `${shot + 1}발 ${s}점`;
    $('#sum').textContent = shots.reduce((a, b) => a + b, 0);
    $('#msg').textContent = s === 30 ? '🎯 정중앙!!' : s >= 21 ? '👍 좋아요!' : s > 0 ? '아깝다!' : '빗나감 😅';
    buzz(s >= 24 ? [30, 40, 30] : 40);
    timers.push(setTimeout(() => {
      shot++;
      if (shot >= 3) { done = true; submit({ dist: dists }); return; }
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
    $('#fb').innerHTML = mine >= 0 ? `<span class="ok">🔔 땡! 반응 ${(m.list[mine].rt / 1000).toFixed(2)}초</span>` : '라운드 끝! 다음 카드 준비…';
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
  let makes = 0, lastAt = 0, t0 = performance.now(), ball = null, msg = '', msgT = 0, phase0 = Math.random() * 6, done = false, start = null;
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
        if (ok) { makes++; lastAt = Math.round(now - t0); $('#mk').textContent = makes; msg = makes % 3 === 0 ? '🔥 불붙었다!' : '골!! 🎉'; buzz([20, 30, 20]); } else { msg = '아깝다!'; buzz(40); }
        msgT = now; ball = null;
      }
    } else {
      drawRim();
      if (!done) { ctx.font = '68px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('🏀', BX, BY); }
    }
    if (msg && now - msgT < 700) { ctx.font = 'bold 40px sans-serif'; ctx.fillStyle = msg.startsWith('아') ? '#ff9fb6' : '#ffd34d'; ctx.textAlign = 'center'; ctx.fillText(msg, 200, 330); }
    if (left <= 0 && !done) { done = true; submit({ makes, lastAt }); return; }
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
  const DUR = (game().play || 45) * 1000;
  let correct = 0, wrong = 0, done = false, cur = null;
  const t0 = performance.now();
  view.innerHTML = `<div class="hud"><span class="n">정답 <b id="gc">0</b>/10 · 오답 <span id="gw">0</span></span><span class="t" id="gt">0.0</span></div>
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
  const finish = () => { if (done) return; done = true; submit({ correct, wrong, ms: Math.round(Math.min(DUR, performance.now() - t0)) }); };
  $('#o').addEventListener('pointerdown', (ev) => {
    const b = ev.target.closest('button'); if (!b || done) return; ev.preventDefault();
    if (+b.dataset.v === cur.ans) { correct++; $('#gc').textContent = correct; b.classList.add('right'); buzz(15); if (correct >= 10) return finish(); setTimeout(next, 150); }
    else { wrong++; $('#gw').textContent = wrong; b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong'); buzz([40, 30, 40]); }
  });
  next();
  timers.push(setInterval(() => { const el = performance.now() - t0; if (!done) $('#gt').textContent = (Math.min(el, DUR) / 1000).toFixed(1); if (el >= DUR) finish(); }, 50));
}

// ---------- 경마 (관전) ----------
function playHorse() {
  phoneMsg = ''; phoneDone = new Set();
  const b = my.bet;
  const mine = b && b.amount ? b.horse : null;
  view.innerHTML = `<div class="center" style="justify-content:flex-start;padding-top:10px">
    <h2>🏇 레이스 중!</h2>
    <p class="muted">${mine != null ? `내 말 <b style="color:${S.horses[mine].color}">${mine + 1}번 ${esc(S.horses[mine].name)}</b> · ${b.pct}% 배팅 (${b.amount}점)<br>1등 +100% · 2등 +50% · 3등 −50% · 4등 −100%` : '이번엔 배팅 안 했어요 · 구경해요'}</p>
    <div class="card" style="width:100%;margin-top:12px">${S.horses.map((h, i) => `<div class="mlane ${i === mine ? 'mine' : ''}"><span style="width:70px;color:${h.color}">${i + 1}번 ${esc(h.name)}</span><div class="tr"><i id="mh${i}" style="width:0;background:${h.color}"></i></div><span id="mp${i}" style="width:34px"></span></div>`).join('')}</div>
    <div style="font-size:22px;font-weight:900;color:var(--accent);margin-top:14px;min-height:30px" id="rm"></div></div>`;
}
let phoneMsg = '', phoneDone = new Set();
socket.on('race', ({ horses, order, msg }) => {
  if (!$('#mh0')) return;
  horses.forEach((h) => { const el = $('#mh' + h.id); if (el) el.style.width = h.pos + '%'; });
  const b = my.bet, mine = b && b.amount ? b.horse : null;
  order.forEach((id, i) => {
    const el = $('#mp' + id); if (el) el.textContent = `${i + 1}등`;
    if (phoneDone.has(id)) return; phoneDone.add(id);
    if (id === mine) {
      const lane = $('#mh' + id); const [x, y] = lane ? FX.center(lane) : [innerWidth / 2, innerHeight / 2];
      if (i <= 1) { FX.flash('#2ee59d', 500, 0.4); FX.burst(x, y, { n: 90, speed: 11 }); if (i === 0) FX.rain(2500); buzz([60, 40, 160]); FX.floatText(innerWidth / 2, innerHeight * 0.75, i === 0 ? '🏆 1등! +100%' : '🥈 2등! +50%', '#2ee59d', 34); }
      else { FX.flash('#ff5a5f', 450, 0.3); FX.shake(view, 400, 10); buzz(300); FX.floatText(innerWidth / 2, innerHeight * 0.75, i === 2 ? '😵 3등… −50%' : '💸 4등… −100%', '#ff9fb6', 30); }
    }
  });
  if (msg && msg !== phoneMsg) {
    phoneMsg = msg; $('#rm').textContent = msg;
    const id = Number((msg.match(/(\d)번/) || [])[1]) - 1;
    if (id === mine) { FX.flash(msg.includes('😵') ? '#2f9bff' : '#ff8a3d', 350, 0.35); buzz(msg.includes('😵') ? [200] : [40, 30, 40, 30, 40]); }
  }
});

// ---------- 맥주 흔들기 ----------
function playShake() {
  const b = my.bet;
  if (!b || !b.pct) return wait('🙂', '배팅 안 함', '이번 게임은 점수 변동이 없어요 · 큰 화면을 봐 주세요');
  view.innerHTML = `<div class="center" style="justify-content:flex-start;padding-top:6px">
    <div class="muted">${b.pct}% 배팅 (${b.amount}점) · 당첨 확률 <b style="color:var(--accent)">${100 - b.pct}%</b></div>
    <div class="clock" id="st" style="font-size:54px;min-height:64px"></div>
    <div class="beer" id="beer"><div class="liq"></div><div class="foam" id="foam"></div></div>
    <h2 id="sm">뚜껑을 따 볼까요?</h2>
    <button class="btn primary cta" id="open" style="max-width:320px">🍺 뚜껑 따기!</button></div>`;
  $('#open').onclick = () => { $('#open').disabled = true; buzz(40); socket.emit('shake:open'); };
  if (my.shake) onShakeResult();
}
// 결과는 서버에서 바로 정해지지만 5초 동안 흔들리는 연출 뒤에 공개
function onShakeResult() {
  const r = my.shake; if (!r || !$('#beer')) return;
  if ($('#open')) $('#open').remove();
  const beer = $('#beer'); beer.classList.add('shaking');
  $('#sm').textContent = '부글부글… 🫧';
  if ((r.waitMs || 0) > 300) FX.bubbles(true);
  const end = Date.now() + (r.waitMs || 0);
  const tick = setInterval(() => {
    const left = Math.max(0, end - Date.now());
    const el = $('#st'); if (el) el.textContent = left ? (left / 1000).toFixed(1) : '';
    const f = $('#foam'); if (f) f.style.height = Math.min(38, (1 - left / 5000) * 38) + '%';
    if (!left) {
      clearInterval(tick);
      FX.bubbles(false);
      const [bx, by] = FX.center(beer);
      if (r.win) {
        buzz([80, 40, 120, 40, 200]); beer.outerHTML = '<div class="boomTxt">💥🍺💥</div>'; $('#sm').textContent = '빵!! 당첨 🎉';
        FX.flash('#ffd34d', 500, 0.5); FX.foam(bx, by - 40, 90); FX.burst(bx, by, { n: 80, speed: 11 }); FX.rain(2500);
      } else {
        beer.classList.remove('shaking'); $('#foam').style.height = '4%'; $('#sm').textContent = '피식… 꽝 😢'; buzz(300);
        FX.flash('#ff5a5f', 450, 0.35); FX.puff(bx, by - 60, 24); FX.shake(view, 500, 12);
      }
    }
  }, 50);
  timers.push(tick);
}

// ---------- 결과 ----------
function renderResult() {
  const g = game(), R = S.result;
  const mine = R && R.players.find((p) => p.pid === pid);
  const m = me();
  if (!mine) return wait('📺', '큰 화면을 봐 주세요', '');
  if (R.type === 'bet') {
    if (S.hideResults) return wait('🤫', `${g.name} 종료!`, '결과는 마지막에 공개돼요');
    if (!mine.bet) return wait('🙂', esc(mine.record), `${mine.pts ? `+${mine.pts}점<br>` : '점수 변동 없음<br>'}내 점수 <b style="color:var(--text)">${m.pts}점</b>`);
    if (mine.win) setTimeout(() => FX.burst(innerWidth / 2, innerHeight * 0.35, { n: 70 }), 300);
    return wait(mine.win ? '🎉' : '💸', mine.win ? (g.id === 'shake' ? '당첨!' : '성공!') : (g.id === 'shake' ? '꽝…' : '아쉬워요…'), `<div class="rec" style="color:${mine.win ? 'var(--ok)' : 'var(--bad)'}">${mine.pts > 0 ? '+' : ''}${mine.pts}점</div>${esc(mine.record)}<br>내 점수 <b style="color:var(--text)">${m.pts}점</b>`);
  }
  wait(g.emoji, `${esc(g.name)} 종료!`, `내 기록<div class="rec">${esc(mine.record)}</div>순위와 점수는 큰 화면에서 발표돼요`);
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
  if (idx >= 0 && idx >= n - step) {
    if (idx === 0) { setTimeout(() => { FX.rain(4000); FX.flash('#ffd34d', 600, 0.5); }, 200); return wait('🏆', '최종 우승!!', `${m.pts}점 · 축하합니다 🎉`); }
    setTimeout(() => FX.burst(innerWidth / 2, innerHeight * 0.35, { n: 60 }), 200);
    return wait('👏', `최종 ${F.list[idx].rank}위!`, `${m.pts}점 · 축하합니다`);
  }
  if (step >= n) return wait('👏', '수고하셨어요!', 'TOP 5 발표가 끝났어요 · 함께해 주셔서 감사해요');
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
