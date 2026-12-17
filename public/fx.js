// 연수원랜드 - 화면 효과 (폭죽·거품·번쩍임·흔들림)
// FX.burst(x, y, opts) · FX.rain(ms) · FX.flash(color) · FX.shake(el) · FX.floatText(x, y, text, color) · FX.bubbles(on)
(function () {
  let cv, ctx, parts = [], running = false, bubbleTimer = null;
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  const CONF = ['#ffd34d', '#ff5a8a', '#2f9bff', '#2ee59d', '#a66bff', '#ff8a3d'];
  function ensure() {
    if (cv) return;
    cv = document.createElement('canvas');
    cv.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:60';
    document.body.appendChild(cv);
    ctx = cv.getContext('2d');
    const fit = () => { cv.width = innerWidth * DPR; cv.height = innerHeight * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); };
    fit(); addEventListener('resize', fit);
  }
  function loop() {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter((p) => p.life > 0);
    for (const p of parts) {
      p.vy += p.g; p.vx *= p.drag; p.vy *= p.drag; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life--;
      const a = Math.min(1, p.life / 25);
      ctx.save(); ctx.globalAlpha = a; ctx.translate(p.x, p.y); ctx.rotate(p.r);
      if (p.emoji) { ctx.font = `${p.s}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(p.emoji, 0, 0); }
      else if (p.shape === 'circle') { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, 7); ctx.fillStyle = p.c; ctx.fill(); }
      else if (p.shape === 'ring') { ctx.beginPath(); ctx.arc(0, 0, p.s / 2, 0, 7); ctx.strokeStyle = p.c; ctx.lineWidth = 2; ctx.stroke(); }
      else if (p.shape === 'spark') { ctx.fillStyle = p.c; ctx.fillRect(-p.s, -1.5, p.s * 2, 3); }
      else { ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); }
      ctx.restore();
    }
    if (parts.length) requestAnimationFrame(loop); else { running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
  }
  function add(p) { ensure(); parts.push(p); if (!running) { running = true; requestAnimationFrame(loop); } }
  const R = (a, b) => a + Math.random() * (b - a);

  const FX = {
    // 한 지점에서 터지는 폭죽
    burst(x, y, o = {}) {
      const n = o.n || 70, sp = o.speed || 9, cols = o.colors || CONF;
      for (let i = 0; i < n; i++) {
        const ang = o.up ? R(-Math.PI * 0.9, -Math.PI * 0.1) : R(0, Math.PI * 2), v = R(sp * 0.35, sp);
        add({ x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v, g: o.g ?? 0.22, drag: 0.985, r: R(0, 6), vr: R(-0.3, 0.3), s: o.size ? R(o.size * 0.6, o.size) : R(6, 13), c: cols[i % cols.length], shape: o.shape || (i % 3 ? 'rect' : 'circle'), emoji: o.emoji && i % (o.emojiEvery || 4) === 0 ? o.emoji : null, life: o.life || R(60, 110) });
      }
    },
    // 하늘에서 쏟아지는 컨페티
    rain(ms = 2500) {
      ensure(); const end = Date.now() + ms;
      const t = setInterval(() => {
        if (Date.now() > end) return clearInterval(t);
        for (let i = 0; i < 8; i++) add({ x: R(0, innerWidth), y: -20, vx: R(-1.5, 1.5), vy: R(2, 5), g: 0.05, drag: 0.995, r: R(0, 6), vr: R(-0.2, 0.2), s: R(8, 14), c: CONF[i % CONF.length], shape: 'rect', life: 220 });
      }, 60);
    },
    // 맥주 거품 분수
    foam(x, y, n = 60) {
      for (let i = 0; i < n; i++) { const a = R(-Math.PI * 0.85, -Math.PI * 0.15), v = R(4, 13); add({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 0.28, drag: 0.98, r: 0, vr: 0, s: R(8, 22), c: i % 4 ? '#fffbe9' : '#ffc93c', shape: 'circle', life: R(50, 90) }); }
    },
    // 김빠지는 연기
    puff(x, y, n = 18) {
      for (let i = 0; i < n; i++) add({ x: x + R(-10, 10), y, vx: R(-1, 1), vy: R(-2.2, -0.6), g: -0.01, drag: 0.98, r: 0, vr: 0, s: R(10, 22), c: 'rgba(160,165,200,.55)', shape: 'circle', life: R(40, 70) });
    },
    // 말발굽 먼지
    dust(x, y) { for (let i = 0; i < 3; i++) add({ x, y: y + R(-6, 6), vx: R(-3, -1), vy: R(-1, 0.3), g: 0.03, drag: 0.96, r: 0, vr: 0, s: R(5, 11), c: 'rgba(205,170,120,.6)', shape: 'circle', life: R(20, 35) }); },
    // 화면 번쩍
    flash(color = '#fff', ms = 350, op = 0.55) {
      const d = document.createElement('div');
      d.style.cssText = `position:fixed;inset:0;z-index:59;pointer-events:none;background:${color};opacity:${op};transition:opacity ${ms}ms ease-out`;
      document.body.appendChild(d); requestAnimationFrame(() => requestAnimationFrame(() => { d.style.opacity = 0; }));
      setTimeout(() => d.remove(), ms + 50);
    },
    // 요소 흔들기
    shake(el, ms = 450, amp = 10) {
      if (!el) return; const t0 = performance.now();
      (function f(now) { const u = (now - t0) / ms; if (u >= 1) { el.style.transform = ''; return; } const k = (1 - u) * amp; el.style.transform = `translate(${R(-k, k)}px,${R(-k, k)}px)`; requestAnimationFrame(f); })(t0);
    },
    // 떠오르는 큰 글자
    floatText(x, y, text, color = '#ffd34d', size = 40) {
      const d = document.createElement('div');
      d.textContent = text;
      d.style.cssText = `position:fixed;left:${x}px;top:${y}px;transform:translate(-50%,-50%) scale(.4);z-index:61;pointer-events:none;font-weight:900;font-size:${size}px;color:${color};text-shadow:0 4px 20px rgba(0,0,0,.6);white-space:nowrap;transition:transform .35s cubic-bezier(.2,1.6,.4,1),top 1.6s ease-out,opacity .5s 1.2s`;
      document.body.appendChild(d);
      requestAnimationFrame(() => requestAnimationFrame(() => { d.style.transform = 'translate(-50%,-50%) scale(1)'; d.style.top = y - 90 + 'px'; d.style.opacity = 0; }));
      setTimeout(() => d.remove(), 1900);
    },
    // 바닥에서 계속 올라오는 맥주 거품 (on/off)
    bubbles(on) {
      clearInterval(bubbleTimer); bubbleTimer = null;
      if (!on) return; ensure();
      bubbleTimer = setInterval(() => { add({ x: R(0, innerWidth), y: innerHeight + 10, vx: R(-0.4, 0.4), vy: R(-3.5, -1.5), g: -0.01, drag: 1, r: 0, vr: 0, s: R(6, 18), c: 'rgba(255,211,77,.55)', shape: 'ring', life: 200 }); }, 70);
    },
    center(el) { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; },
  };
  window.FX = FX;
})();
