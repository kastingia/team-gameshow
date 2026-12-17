// 연수원랜드 - 게임별 소개 영상 (캔버스 애니메이션, 반복 재생)
// GameDemo.mount(canvas, gameId) → 캔버스가 화면에서 사라지면 자동으로 멈춤
(function () {
  const W = 300, H = 540;
  const COL = { bg: '#121633', card: '#1d2246', line: '#2c3366', text: '#f4f5ff', muted: '#9aa1d4', acc: '#ffd34d', ok: '#2ee59d', bad: '#ff5a5f' };
  const lerp = (a, b, u) => a + (b - a) * Math.max(0, Math.min(1, u));
  const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; };
  const between = (t, a, b) => t >= a && t < b;

  function txt(c, s, x, y, size, color = COL.text, align = 'center', weight = 800) {
    c.font = `${weight} ${size}px Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif`;
    c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(s, x, y);
  }
  function emoji(c, s, x, y, size) { c.font = `${size}px 'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y); }
  function rrect(c, x, y, w, h, r, fill, stroke) {
    c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 2; c.stroke(); }
  }
  // 손가락: (x, y)가 손끝, press면 파동 표시
  function finger(c, x, y, press) {
    if (press) { c.beginPath(); c.arc(x, y, 22, 0, Math.PI * 2); c.fillStyle = 'rgba(255,211,77,.35)'; c.fill(); }
    emoji(c, '👆', x + 4, y + 24, 38);
  }
  function caption(c, s) { rrect(c, 14, H - 58, W - 28, 42, 21, 'rgba(255,211,77,.14)'); txt(c, s, W / 2, H - 37, 15, COL.acc); }
  function bg(c) { c.fillStyle = COL.bg; c.fillRect(0, 0, W, H); }
  function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  const SCENES = {
    target: { T: 6.2, draw(c, t) {
      bg(c); txt(c, '🎯 과녁 명중', W / 2, 34, 20);
      const cx = 150, cy = 230, R = 115;
      const cols = ['#ffd34d', '#ffd34d', '#ff5a5f', '#ff5a5f', '#2f9bff', '#2f9bff', '#2b2f55', '#2b2f55', '#f4f5ff', '#f4f5ff'];
      for (let k = 9; k >= 0; k--) { c.beginPath(); c.arc(cx, cy, (R * (k + 1)) / 10, 0, 7); c.fillStyle = cols[k]; c.fill(); c.strokeStyle = 'rgba(0,0,0,.3)'; c.lineWidth = 1; c.stroke(); }
      const lx = 156, ly = 234;
      c.lineWidth = 4;
      if (t < 1.6) { const x = cx + 110 * Math.sin((2 * Math.PI * t) / 1.6) + (t > 1.45 ? 6 : 0); c.strokeStyle = '#ff2e63'; c.beginPath(); c.moveTo(x, cy - 125); c.lineTo(x, cy + 125); c.stroke(); caption(c, '① 세로선이 가운데 올 때 탭!'); }
      else if (t < 3.0) {
        c.strokeStyle = 'rgba(255,46,99,.45)'; c.beginPath(); c.moveTo(lx, cy - 125); c.lineTo(lx, cy + 125); c.stroke();
        const y = cy + 110 * Math.sin((2 * Math.PI * (t - 1.6)) / 1.4) + (t > 2.85 ? 4 : 0);
        c.strokeStyle = '#ff2e63'; c.beginPath(); c.moveTo(cx - 125, y); c.lineTo(cx + 125, y); c.stroke(); caption(c, '② 가로선이 가운데 올 때 탭!');
      } else {
        c.beginPath(); c.arc(lx, ly, 9, 0, 7); c.fillStyle = '#111'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke();
        const s = Math.min(1, (t - 3) * 4); c.save(); c.translate(W / 2, 410); c.scale(s, s); txt(c, '정중앙 30점!', 0, 0, 30, COL.acc); c.restore();
        caption(c, '3발 쏘고, 발마다 빨라져요');
      }
      finger(c, 232, 330, between(t, 1.5, 1.7) || between(t, 2.9, 3.1));
    } },

    t82: { T: 8, draw(c, t) {
      bg(c); txt(c, '⏱️ 블라인드 8.2초', W / 2, 34, 20); txt(c, '목표 8.20초', W / 2, 80, 18, COL.acc);
      if (t < 1.5) { const n = 3 - Math.floor(t / 0.5); txt(c, String(n), W / 2, 210, 110, COL.acc, 'center', 900); caption(c, '카운트다운 후 자동으로 시작!'); }
      else {
        const v = (t - 1.5) * 2;
        if (t < 5.6) { txt(c, v < 3 ? v.toFixed(2) : '?.??', W / 2, 200, 72, v < 3 ? COL.text : COL.muted, 'center', 900); caption(c, v < 3 ? '처음 3초만 보여요' : '속으로 세다가 8.2초에 STOP!'); }
        else { txt(c, '8.21', W / 2, 200, 72, COL.ok, 'center', 900); txt(c, '오차 0.01초 👏', W / 2, 260, 20, COL.ok); caption(c, '8.2초에 가까울수록 고득점'); }
      }
      const pr = between(t, 5.5, 5.75);
      c.beginPath(); c.arc(W / 2, 395 + (pr ? 4 : 0), 70, 0, 7); c.fillStyle = t >= 1.5 ? COL.bad : '#55303a'; c.fill();
      txt(c, 'STOP', W / 2, 395 + (pr ? 4 : 0), 30, '#fff');
      if (t > 4.6 && t < 6.6) finger(c, W / 2 + 10, 405, pr);
    } },

    n16: grid16(false),
    r16: grid16(true),

    shake: { T: 7.5, draw(c, t) {
      bg(c); txt(c, '🍺 맥주 뚜껑 따기', W / 2, 34, 20);
      const pct = t < 0.5 ? 10 : t < 1.5 ? Math.round(lerp(10, 30, ease(t - 0.5)) / 5) * 5 : 30;
      txt(c, `${pct}% 배팅`, W / 2, 84, 30, COL.acc, 'center', 900);
      const x0 = 50, x1 = 250, kx = lerp(x0, x1, (pct - 10) / 40);
      rrect(c, x0, 116, x1 - x0, 8, 4, COL.line); rrect(c, x0, 116, kx - x0, 8, 4, COL.acc); c.beginPath(); c.arc(kx, 120, 11, 0, 7); c.fillStyle = '#fff'; c.fill();
      txt(c, `당첨 확률 ${100 - pct}%`, W / 2, 156, 18, COL.ok);
      const shaking = between(t, 2.1, 5.1);
      const ox = shaking ? Math.sin(t * 60) * 5 : 0;
      if (t < 5.1) {
        rrect(c, 115 + ox, 200, 70, 150, 16, 'rgba(255,255,255,.08)', 'rgba(255,255,255,.4)');
        const foam = shaking ? (t - 2.1) / 3 : 0;
        rrect(c, 118 + ox, 260, 64, 87, 12, '#f0a500');
        rrect(c, 118 + ox, 260 - 55 * foam, 64, 55 * foam + 4, 10, '#fffbe9');
        if (shaking) txt(c, (5.1 - t).toFixed(1), W / 2, 380, 26, COL.text, 'center', 900);
      } else { const s = Math.min(1, (t - 5.1) * 4); c.save(); c.translate(W / 2, 290); c.scale(s, s); emoji(c, '💥🍺💥', 0, 0, 56); txt(c, '당첨!', 0, 70, 32, COL.ok); c.restore(); }
      rrect(c, 40, 420, 220, 52, 26, t < 2.1 ? COL.acc : '#6b5a20'); txt(c, '🍺 뚜껑 따기!', W / 2, 446, 20, '#1b1600');
      if (between(t, 0.4, 1.6)) finger(c, kx, 122, true);
      else if (between(t, 1.6, 2.4)) finger(c, W / 2 + 30, 448, between(t, 1.9, 2.1));
      caption(c, t < 2.1 ? '많이 걸수록 확률은 낮아져요' : t < 5.1 ? '5초 뒤 결과 공개…' : '당첨 +배팅 / 꽝 −배팅');
    } },

    halli: { T: 7, draw(c, t) {
      bg(c); txt(c, '🔔 할리갈리', W / 2, 34, 20);
      const flips = [{ t: 0.5, p: 0, f: '🍌', n: 2 }, { t: 1.4, p: 1, f: '🍋', n: 3 }, { t: 2.3, p: 0, f: '🍓', n: 2 }, { t: 3.2, p: 1, f: '🍓', n: 3 }];
      const top = [null, null]; flips.forEach((f) => { if (t >= f.t) top[f.p] = f; });
      const five = t >= 3.2;
      [0, 1].forEach((p) => {
        const x = p ? 160 : 40, y = 90;
        txt(c, p ? '🤖 AI 베타' : '🤖 AI 알파', x + 50, y - 16, 13, COL.muted);
        const f = top[p];
        if (!f) { rrect(c, x, y, 100, 135, 14, null, COL.line); return; }
        rrect(c, x, y, 100, 135, 14, '#fffaf0', five && f.f === '🍓' ? COL.acc : null);
        if (five && f.f === '🍓') { c.lineWidth = 4; c.strokeStyle = COL.acc; c.stroke(); }
        for (let k = 0; k < f.n; k++) emoji(c, f.f, x + 50 + (k - (f.n - 1) / 2) * 26, y + 67, 28);
      });
      const hit = t >= 3.9;
      const bx = W / 2 + (hit && t < 4.4 ? Math.sin(t * 80) * 5 : 0);
      c.beginPath(); c.arc(bx, 330, 62, 0, 7); c.fillStyle = '#f0b400'; c.fill(); emoji(c, '🔔', bx, 330, 60);
      if (hit) txt(c, '🍓 2 + 3 = 5개! 땡!', W / 2, 425, 22, COL.ok);
      if (between(t, 3.4, 4.6)) finger(c, W / 2 + 10, 340, between(t, 3.85, 4.05));
      caption(c, hit ? '빨리 칠수록 고득점 · 헛종은 감점' : '같은 과일이 딱 5개면 종!');
    } },

    hoop: { T: 5, draw(c, t) {
      bg(c); txt(c, '🏀 움직이는 농구골대', W / 2, 34, 20);
      const hx = (tt) => 150 + 85 * Math.sin(1.8 * tt + 0.3), HY = 150;
      const x = hx(t);
      rrect(c, x - 45, HY - 60, 90, 52, 4, 'rgba(255,255,255,.9)'); c.strokeStyle = '#ff5a5f'; c.lineWidth = 3; c.strokeRect(x - 18, HY - 45, 36, 28);
      c.strokeStyle = 'rgba(255,255,255,.6)'; c.lineWidth = 2; for (let k = -3; k <= 3; k++) { c.beginPath(); c.moveTo(x + k * 9, HY); c.lineTo(x + k * 6, HY + 32); c.stroke(); }
      const rim = () => { c.strokeStyle = '#ff7a1a'; c.lineWidth = 6; c.beginPath(); c.ellipse(x, HY, 32, 7, 0, 0, 7); c.stroke(); };
      const land = hx(1.85);
      if (between(t, 1.2, 1.85)) {
        const u = (t - 1.2) / 0.65;
        const bxp = lerp(150, land, u), byp = u < 0.75 ? 450 - 390 * Math.sin((u / 0.75) * Math.PI / 2) : 60 + (HY - 60) * ((u - 0.75) / 0.25);
        if (u >= 0.75) rim(); emoji(c, '🏀', bxp, byp, 52 - 22 * u); if (u < 0.75) rim();
      } else { rim(); if (t < 1.2 || t > 2.6) emoji(c, '🏀', 150, 450, 54); }
      if (between(t, 1.85, 3.0)) txt(c, '골!! 🎉', W / 2, 300, 34, COL.acc, 'center', 900);
      if (between(t, 0.6, 1.25)) { const u = ease((t - 0.7) / 0.4); finger(c, 150, lerp(480, 380, u), t > 0.7); }
      caption(c, '공을 위로 쓸어올려 던져요');
    } },

    gugu: { T: 6, draw(c, t) {
      bg(c); txt(c, '✖️ 구구단 스피드', W / 2, 34, 20);
      const q = t < 3 ? { s: '7 × 8', o: [54, 56, 63, 48], a: 56, tap: 1.5 } : { s: '6 × 9', o: [56, 63, 54, 45], a: 54, tap: 4.5 };
      txt(c, `정답 ${t < 1.5 ? 0 : t < 4.5 ? 1 : 2}/10`, 30, 80, 15, COL.muted, 'left'); txt(c, (t * 1.7).toFixed(1) + '초', 270, 80, 15, COL.muted, 'right');
      txt(c, q.s, W / 2, 170, 58, COL.text, 'center', 900);
      let fx = 0, fy = 0;
      q.o.forEach((v, i) => {
        const x = 30 + (i % 2) * 125, y = 250 + Math.floor(i / 2) * 90;
        const done = v === q.a && t >= q.tap;
        rrect(c, x, y, 115, 78, 16, done ? '#143e30' : COL.card, done ? COL.ok : COL.line);
        txt(c, String(v), x + 57, y + 39, 32, COL.text, 'center', 900);
        if (v === q.a) { fx = x + 70; fy = y + 45; }
      });
      if (between(t, q.tap - 0.7, q.tap + 0.4)) finger(c, fx, fy, between(t, q.tap - 0.05, q.tap + 0.15));
      caption(c, '10문제를 가장 빨리 푼 사람이 1등');
    } },

    horse: { T: 9.5, draw(c, t) {
      bg(c); txt(c, '🏇 경마 배팅', W / 2, 34, 20);
      const H4 = [['1번 번개', '#ffd34d'], ['2번 질풍', '#2f9bff'], ['3번 천둥', '#ff5a5f'], ['4번 흑룡', '#a66bff']];
      if (t < 3.3) {
        H4.forEach(([n, col], i) => {
          const x = 30 + (i % 2) * 125, y = 70 + Math.floor(i / 2) * 82;
          const sel = i === 2 && t >= 0.8;
          rrect(c, x, y, 115, 72, 14, sel ? '#2a2446' : COL.card, sel ? col : COL.line);
          if (sel) { c.lineWidth = 3; c.strokeStyle = col; c.stroke(); }
          emoji(c, '🏇', x + 57, y + 26, 26); txt(c, n, x + 57, y + 56, 14, col);
        });
        const pct = t < 1.8 ? 0 : t < 2.5 ? Math.round(lerp(0, 50, ease((t - 1.8) / 0.6)) / 10) * 10 : 50;
        txt(c, `${pct}%`, W / 2, 268, 34, COL.acc, 'center', 900);
        const kx = lerp(40, 260, pct / 100); rrect(c, 40, 296, 220, 8, 4, COL.line); rrect(c, 40, 296, kx - 40, 8, 4, COL.acc); c.beginPath(); c.arc(kx, 300, 11, 0, 7); c.fillStyle = '#fff'; c.fill();
        txt(c, '1등 +100% · 2등 +50% · 3등 −50% · 4등 −100%', W / 2, 336, 12, COL.muted);
        rrect(c, 40, 372, 220, 52, 26, COL.acc); txt(c, '배팅 확정', W / 2, 398, 20, '#1b1600');
        if (between(t, 0.4, 1.1)) finger(c, 200, 230, between(t, 0.7, 0.9));
        else if (between(t, 1.7, 2.6)) finger(c, kx, 302, true);
        else if (between(t, 2.7, 3.3)) finger(c, W / 2 + 20, 402, between(t, 2.9, 3.1));
        caption(c, '말을 고르고 0~100% 배팅');
      } else {
        const rates = [24, 18, 21, 16]; // 1번 1등, 3번(내 말) 2등
        const pos = rates.map((r, i) => Math.min(100, (t - 3.3) * r + Math.sin(t * 3 + i) * 3));
        const order = pos.map((p, i) => [p, i]).filter((x) => x[0] >= 100).map((x) => x[1]);
        H4.forEach(([n, col], i) => {
          const y = 90 + i * 70;
          txt(c, n, 26, y, 14, col, 'left');
          rrect(c, 26, y + 14, 248, 22, 11, COL.card, i === 2 ? COL.acc : null);
          rrect(c, 26, y + 14, Math.max(22, 2.48 * pos[i]), 22, 11, col);
          emoji(c, '🏇', 26 + Math.max(14, 2.48 * pos[i] - 6), y + 25, 22);
          const k = order.indexOf(i); if (k >= 0) txt(c, `${k + 1}등`, 274, y, 14, COL.acc, 'right');
        });
        if (pos[2] >= 100) { txt(c, '내 말 2등! +50% 🎉', W / 2, 405, 24, COL.ok); }
        caption(c, '레이스는 운! 역전과 이변이 있어요');
      }
    } },
  };

  function grid16(rev) {
    const T = rev ? 6.5 : 6;
    const base = [7, 12, 1, 15, 4, 9, 14, 2, 11, 3, 16, 6, 13, 8, 5, 10];
    const taps = rev ? [16, 15, 14, 13] : [1, 2, 3, 4, 5];
    const times = taps.map((_, i) => 0.8 + i * (rev ? 1.2 : 0.8));
    const layout = (step) => {
      if (!rev || step === 0) return base.map((n) => (taps.slice(0, step).includes(n) ? null : n));
      const left = base.filter((n) => !taps.slice(0, step).includes(n)).sort((a, b) => b - a);
      const r = rng(step * 97 + 3); const slots = [...Array(16).keys()].sort(() => r() - 0.5);
      const out = Array(16).fill(null); left.forEach((n, i) => { out[slots[i]] = n; }); return out;
    };
    return { T, draw(c, t) {
      bg(c); txt(c, rev ? '🌀 16→1 셔플' : '🔢 1→16 스피드', W / 2, 34, 20);
      const step = times.filter((x) => t >= x).length;
      const cells = layout(step);
      const nextN = taps[Math.min(step, taps.length - 1)];
      txt(c, `다음 ${step < taps.length ? nextN : '…'}`, 30, 84, 17, COL.acc, 'left'); txt(c, (t * 1.3).toFixed(2), 270, 84, 17, COL.text, 'right');
      const x0 = 22, y0 = 112, sz = 64;
      let target = null;
      cells.forEach((n, i) => {
        const x = x0 + (i % 4) * sz, y = y0 + Math.floor(i / 4) * sz;
        if (n == null) return;
        rrect(c, x + 3, y + 3, sz - 6, sz - 6, 12, COL.card, COL.line);
        txt(c, String(n), x + sz / 2, y + sz / 2, 24, COL.text, 'center', 900);
        if (n === nextN) target = [x + sz / 2, y + sz / 2];
      });
      if (step < taps.length && target) {
        const tt = times[step];
        if (between(t, tt - 0.6, tt + 0.05)) finger(c, target[0], target[1], t > tt - 0.12);
      }
      caption(c, rev ? '거꾸로! 누를 때마다 섞여요' : '1부터 순서대로 빠르게!');
    } };
  }

  function mount(canvas, id) {
    const sc = SCENES[id]; if (!sc || !canvas) return () => {};
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr; canvas.height = H * dpr;
    const c = canvas.getContext('2d'); c.scale(dpr, dpr);
    const t0 = performance.now(); let raf = 0, alive = true;
    const loop = (now) => {
      if (!alive || !canvas.isConnected) return;
      const t = ((now - t0) / 1000) % sc.T;
      c.save(); sc.draw(c, t); c.restore();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { alive = false; cancelAnimationFrame(raf); };
  }
  window.GameDemo = { mount, has: (id) => !!SCENES[id] };
})();
