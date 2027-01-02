/**
 * ocean.js — Procedural deep-ocean Canvas2D fallback renderer.
 * Runs only when the primary WebGL scene (window.Abyssal3D) is unavailable.
 * Automatically pauses its animation loop when the tab/window is hidden.
 */
(function () {
  // The locally bundled WebGL scene replaces this Canvas2D renderer when it
  // initializes successfully. Keep this renderer as the graceful fallback.
  if (window.Abyssal3D && window.Abyssal3D.active) return;
  const canvas = document.getElementById('oceanCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let activeView = document.body.dataset.view || 'tasks';
  function getTargetDpr(view) {
    return Math.min(window.devicePixelRatio || 1, 2);
  }

  let dpr = getTargetDpr(activeView);
  let time = 14.0;
  let lastFrame = performance.now();
  let lastRenderTime = 0;
  const TASKS_FRAME_INTERVAL = 1000 / 30 - 1.5;
  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let prefersReducedMotion = reducedMotionQuery ? reducedMotionQuery.matches : false;
  let motionScale = prefersReducedMotion ? 0.12 : 1;
  let rafId = null;

  function isContinuousView(view) {
    return view === 'timer' || (view === 'tasks' && !prefersReducedMotion);
  }

  function shouldRunLoop() {
    return !document.hidden && isContinuousView(activeView);
  }

  // View crossfade opacities
  const layerAlpha = {
    tasks: activeView === 'tasks' ? 1 : 0,
    calendar: activeView === 'calendar' ? 1 : 0,
    attendance: activeView === 'attendance' ? 1 : 0,
    timer: activeView === 'timer' ? 1 : 0,
  };

  function snapLayerAlpha(view) {
    layerAlpha.tasks = view === 'tasks' ? 1 : 0;
    layerAlpha.calendar = view === 'calendar' ? 1 : 0;
    layerAlpha.attendance = view === 'attendance' ? 1 : 0;
    layerAlpha.timer = view === 'timer' ? 1 : 0;
  }

  function resize() {
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    dpr = getTargetDpr(activeView);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();

  function createSeededRng(seed) {
    let state = seed >>> 0;
    return function () {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  // Feathered volumetric god-rays
  const rays = [
    { offset: -0.28, width: 0.14, speed: 0.19, phase: 0.3, alpha: 0.14 },
    { offset: -0.14, width: 0.18, speed: 0.16, phase: 1.5, alpha: 0.19 },
    { offset: 0.00,  width: 0.24, speed: 0.13, phase: 2.8, alpha: 0.24 },
    { offset: 0.13,  width: 0.16, speed: 0.22, phase: 4.0, alpha: 0.18 },
    { offset: 0.27,  width: 0.13, speed: 0.17, phase: 5.3, alpha: 0.12 },
  ];

  // Sunlit sinking marine-snow specks (#DCEEF9)
  const snowRand = createSeededRng(0x51a7c3d9);
  const particles = Array.from({ length: 75 }, () => ({
    x: snowRand(),
    y: snowRand(),
    r: 0.9 + snowRand() * 1.1,
    speedY: 0.014 + snowRand() * 0.018,
    phase: snowRand() * Math.PI * 2,
    alpha: 0.34 + snowRand() * 0.34,
  }));

  // Pure Minimal Abyssal Sea Sparkle data for the `tasks` view
  const sparkleSwells = [
    { yFrac: 0.15, amp: 10, freq: 2.2, speed: 0.14, dir: 1, phase: 0.4, width: 1.35, alphaMul: 0.84 },
    { yFrac: 0.30, amp: 13, freq: 2.7, speed: 0.12, dir: -1, phase: 1.8, width: 1.65, alphaMul: 1.0 },
    { yFrac: 0.46, amp: 11, freq: 2.4, speed: 0.10, dir: 1, phase: 3.1, width: 1.45, alphaMul: 0.90 },
    { yFrac: 0.61, amp: 14, freq: 2.9, speed: 0.13, dir: -1, phase: 4.5, width: 1.75, alphaMul: 1.0 },
    { yFrac: 0.76, amp: 12, freq: 2.5, speed: 0.11, dir: 1, phase: 5.4, width: 1.50, alphaMul: 0.88 },
    { yFrac: 0.89, amp: 9, freq: 3.1, speed: 0.09, dir: -1, phase: 2.3, width: 1.25, alphaMul: 0.76 },
  ];

  // Deterministic ambient bioluminescent stipple grains (~110 fine pecks + ~45 slanted rice-grain nicks)
  const peckRand = createSeededRng(0x4b7e29a1);
  const sparklePecks = Array.from({ length: 110 }, () => ({
    x: peckRand(),
    y: peckRand(),
    vx: (peckRand() - 0.5) * 0.0046,
    vy: -0.0014 - peckRand() * 0.0032,
    swirlAmp: 0.003 + peckRand() * 0.006,
    swirlFreq: 0.14 + peckRand() * 0.22,
    twinkleFreq: 0.42 + peckRand() * 0.78,
    phase: peckRand() * Math.PI * 2,
    cloudOffset: peckRand() * Math.PI * 2,
    r: 0.65 + peckRand() * 0.90,
    alpha: 0.20 + peckRand() * 0.38,
  }));

  const nickRand = createSeededRng(0x8d3f61c7);
  const sparkleNicks = Array.from({ length: 45 }, () => {
    const angle = -0.46 + (nickRand() - 0.5) * 0.34;
    const halfLen = 1.7 + nickRand() * 2.1;
    return {
      x: nickRand(),
      y: nickRand(),
      vx: (nickRand() - 0.5) * 0.0042,
      vy: -0.0012 - nickRand() * 0.0028,
      swirlAmp: 0.003 + nickRand() * 0.005,
      swirlFreq: 0.12 + nickRand() * 0.18,
      twinkleFreq: 0.36 + nickRand() * 0.64,
      phase: nickRand() * Math.PI * 2,
      cloudOffset: nickRand() * Math.PI * 2,
      dx: Math.cos(angle) * halfLen,
      dy: Math.sin(angle) * halfLen,
      lineWidth: 0.75 + nickRand() * 0.5,
      alpha: 0.18 + nickRand() * 0.32,
    };
  });

  // Interactive cursor wake ring-buffer (~48 stipple grains) & click ripple rings (up to 4)
  const wakeRand = createSeededRng(0x9c21f5e3);
  const WAKE_CAPACITY = 48;
  const wakeGrains = Array.from({ length: WAKE_CAPACITY }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    age: 0,
    life: 2.4,
    r: 1.0,
    isNick: false,
    dx: 0,
    dy: 0,
    lineWidth: 0.9,
    alpha: 0.4,
  }));
  let wakeCursor = 0;

  const RIPPLE_CAPACITY = 4;
  const clickRipples = Array.from({ length: RIPPLE_CAPACITY }, () => ({
    active: false,
    x: 0,
    y: 0,
    age: 0,
    life: 1.85,
    maxR: 72,
  }));
  let rippleCursor = 0;

  let lastPointerX = null;
  let lastPointerY = null;

  function wrap01(v) {
    const m = v % 1;
    return m < 0 ? m + 1 : m;
  }

  function getColumnHush(px) {
    const colWidth = Math.min(Math.max(0, width - 48), 1080);
    const halfCol = colWidth * 0.5;
    const distFromCenter = Math.abs(px - width * 0.5);
    const innerEdge = halfCol * 0.82;
    const outerEdge = halfCol + Math.max(48, width * 0.06);
    const span = Math.max(1, outerEdge - innerEdge);
    const u = Math.max(0, Math.min(1, (distFromCenter - innerEdge) / span));
    const margin = u * u * (3 - 2 * u);
    return 0.35 + 0.65 * margin;
  }

  function clearSeaSparkleInteractions() {
    for (let i = 0; i < WAKE_CAPACITY; i++) wakeGrains[i].active = false;
    for (let i = 0; i < RIPPLE_CAPACITY; i++) clickRipples[i].active = false;
    lastPointerX = null;
    lastPointerY = null;
  }

  function spawnWakeGrain(x, y, vx, vy, isNick) {
    const slot = wakeGrains[wakeCursor];
    wakeCursor = (wakeCursor + 1) % WAKE_CAPACITY;
    slot.active = true;
    slot.x = x;
    slot.y = y;
    slot.vx = vx;
    slot.vy = vy;
    slot.age = 0;
    slot.life = 2.0 + wakeRand() * 0.8;
    slot.r = 0.75 + wakeRand() * 0.95;
    slot.isNick = isNick;
    if (isNick) {
      const angle = -0.45 + (wakeRand() - 0.5) * 0.45;
      const halfLen = 1.9 + wakeRand() * 2.0;
      slot.dx = Math.cos(angle) * halfLen;
      slot.dy = Math.sin(angle) * halfLen;
      slot.lineWidth = 0.8 + wakeRand() * 0.45;
    }
    slot.alpha = 0.28 + wakeRand() * 0.30;
  }

  function spawnClickRipple(x, y) {
    const rp = clickRipples[rippleCursor];
    rippleCursor = (rippleCursor + 1) % RIPPLE_CAPACITY;
    rp.active = true;
    rp.x = x;
    rp.y = y;
    rp.age = 0;
    rp.life = 1.75 + wakeRand() * 0.3;
    rp.maxR = 64 + wakeRand() * 26;
  }

  function handlePointerMove(event) {
    if (activeView !== 'tasks' || prefersReducedMotion || document.hidden) {
      return;
    }
    const x = event.clientX;
    const y = event.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    if (lastPointerX === null || lastPointerY === null) {
      lastPointerX = x;
      lastPointerY = y;
      return;
    }
    const dx = x - lastPointerX;
    const dy = y - lastPointerY;
    const dist = Math.hypot(dx, dy);
    if (dist < 8) return;

    lastPointerX = x;
    lastPointerY = y;

    const invDist = 1 / dist;
    const dirX = dx * invDist;
    const dirY = dy * invDist;
    const count = dist >= 28 ? 2 : 1;

    for (let i = 0; i < count; i++) {
      const spread = (wakeRand() - 0.5) * 14;
      const along = (wakeRand() - 0.5) * Math.min(18, dist * 0.45);
      const gx = x - dirX * along - dirY * spread;
      const gy = y - dirY * along + dirX * spread;
      const driftVx = dirX * (6 + wakeRand() * 10) + (wakeRand() - 0.5) * 9;
      const driftVy = dirY * (6 + wakeRand() * 10) - 3.5 + (wakeRand() - 0.5) * 8;
      spawnWakeGrain(gx, gy, driftVx, driftVy, wakeRand() < 0.30);
    }
  }

  function handleTasksPointerDown(event) {
    if (activeView !== 'tasks' || prefersReducedMotion || document.hidden) {
      return;
    }
    const x = event.clientX;
    const y = event.clientY;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    lastPointerX = x;
    lastPointerY = y;
    spawnClickRipple(x, y);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + wakeRand() * 1.1;
      const spd = 8 + wakeRand() * 10;
      spawnWakeGrain(
        x + Math.cos(a) * 4,
        y + Math.sin(a) * 4,
        Math.cos(a) * spd,
        Math.sin(a) * spd - 2,
        i === 0
      );
    }
  }

  function handlePointerExit() {
    lastPointerX = null;
    lastPointerY = null;
  }

  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  window.addEventListener('pointerdown', handleTasksPointerDown, { passive: true });
  document.documentElement.addEventListener('pointerleave', handlePointerExit, { passive: true });
  window.addEventListener('blur', handlePointerExit, { passive: true });

  // A single, subdued adult humpback frames the timer in the fallback scene.
  const whales = [
    {
      name: 'big',
      x: 0.82,
      laneMin: 0.76,
      laneMax: 0.88,
      y: 0.76,
      scale: 0.78,
      dir: 1,
      phase: 0.0,
      driftPhase: 0,
      tailFreq: 0.52,
      bobAmp: 3,
      bobFreq: 0.12,
      alpha: 0.76,
      depth: 0.46,
      angleBias: -0.018,
    },
  ];

  function drawSunbeams(t, intensity) {
    if (intensity <= 0.01) return;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';

    // Top bright underwater surface portal glow
    const portalX = width * 0.5;
    const portalGrad = ctx.createRadialGradient(
      portalX, -height * 0.05, 16,
      portalX, height * 0.08, Math.max(width, height) * 0.60
    );
    portalGrad.addColorStop(0, `rgba(224, 242, 254, ${0.46 * intensity})`);
    portalGrad.addColorStop(0.22, `rgba(56, 189, 248, ${0.28 * intensity})`);
    portalGrad.addColorStop(0.54, `rgba(14, 116, 198, ${0.12 * intensity})`);
    portalGrad.addColorStop(1, 'rgba(2, 12, 32, 0)');
    ctx.fillStyle = portalGrad;
    ctx.fillRect(0, 0, width, height);

    // Soft feathered volumetric shafts
    for (const ray of rays) {
      const sway = Math.sin(t * ray.speed + ray.phase) * 0.032;
      const topX = width * (0.5 + ray.offset * 0.42 + sway * 0.35);
      const botX = width * (0.5 + ray.offset * 1.48 + sway);
      const angle = Math.atan2(botX - topX, height * 1.05);
      const beamLen = Math.hypot(botX - topX, height * 1.15);
      const halfW = width * ray.width * 0.94;
      const pulse = 0.78 + Math.sin(t * ray.speed * 1.6 + ray.phase) * 0.22;

      ctx.save();
      ctx.translate(topX, -30);
      ctx.rotate(-angle);

      const grad = ctx.createLinearGradient(-halfW, 0, halfW, 0);
      grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
      grad.addColorStop(0.26, `rgba(56, 189, 248, ${ray.alpha * 0.38 * pulse * intensity})`);
      grad.addColorStop(0.5, `rgba(186, 230, 253, ${ray.alpha * 0.84 * pulse * intensity})`);
      grad.addColorStop(0.74, `rgba(56, 189, 248, ${ray.alpha * 0.38 * pulse * intensity})`);
      grad.addColorStop(1, 'rgba(56, 189, 248, 0)');

      ctx.fillStyle = grad;
      ctx.fillRect(-halfW, 0, halfW * 2, beamLen * 0.90);
      ctx.restore();
    }

    // Layered 3D ocean surface refraction waves
    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      const yBase = 10 + k * 14;
      ctx.strokeStyle = `rgba(186, 230, 253, ${(0.18 - k * 0.03) * intensity})`;
      ctx.lineWidth = 2.2 - k * 0.3;
      for (let x = 0; x <= width; x += 24) {
        const wave =
          Math.sin(x * 0.007 + t * (0.85 + k * 0.24) + k * 2.1) * (6 + k * 2.4) +
          Math.cos(x * 0.014 - t * 0.5 + k) * 2.5;
        if (x === 0) ctx.moveTo(x, yBase + wave);
        else ctx.lineTo(x, yBase + wave);
      }
      ctx.stroke();
    }

    // Subtle mid-ocean glowing depth fog ribbon
    const fogGrad = ctx.createRadialGradient(
      width * 0.5, height * 0.65, width * 0.08,
      width * 0.5, height * 0.72, width * 0.75
    );
    fogGrad.addColorStop(0, `rgba(14, 165, 233, ${0.10 * intensity})`);
    fogGrad.addColorStop(1, 'rgba(1, 6, 18, 0)');
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, 0, width, height);

    ctx.restore();
  }

  function drawSeaSparkleTasks(t, dt, viewAlpha) {
    if (viewAlpha <= 0.01) return;

    const maxDim = Math.max(width, height);
    ctx.save();
    ctx.globalAlpha = viewAlpha;

    // Pelagic base gradient (exact match to drawPelagicBackdrop)
    const baseGrad = ctx.createLinearGradient(0, 0, 0, height);
    baseGrad.addColorStop(0, '#041124');
    baseGrad.addColorStop(0.52, '#020814');
    baseGrad.addColorStop(1, '#01050c');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle overhead skylight bloom
    const skylightX = width * 0.56;
    const skylightY = -height * 0.06;
    const skylightR = Math.max(1, maxDim * 0.68);
    const skylightGrad = ctx.createRadialGradient(
      skylightX, skylightY, 0,
      skylightX, skylightY, skylightR
    );
    skylightGrad.addColorStop(0, 'rgba(30, 108, 162, 0.16)');
    skylightGrad.addColorStop(0.45, 'rgba(10, 40, 76, 0.06)');
    skylightGrad.addColorStop(1, 'rgba(1, 5, 12, 0)');
    ctx.fillStyle = skylightGrad;
    ctx.fillRect(0, 0, width, height);

    // Reset globalAlpha before stroked/stippled layers to avoid double-attenuation
    ctx.globalAlpha = 1;

    // Slow slate swell cuts: opposing horizontal sine-wave lens strokes
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const xStep = Math.max(18, Math.floor(width / 44));
    for (let i = 0; i < sparkleSwells.length; i++) {
      const sw = sparkleSwells[i];
      const yBase = height * sw.yFrac;
      const peakAlpha = 0.34 * viewAlpha * sw.alphaMul;
      if (peakAlpha <= 0.004) continue;

      const lensGrad = ctx.createLinearGradient(0, yBase, width, yBase);
      lensGrad.addColorStop(0.0, 'rgba(18, 54, 92, 0)');
      lensGrad.addColorStop(0.22, `rgba(18, 54, 92, ${peakAlpha * 0.72})`);
      lensGrad.addColorStop(0.50, `rgba(18, 54, 92, ${peakAlpha})`);
      lensGrad.addColorStop(0.78, `rgba(18, 54, 92, ${peakAlpha * 0.72})`);
      lensGrad.addColorStop(1.0, 'rgba(18, 54, 92, 0)');

      ctx.strokeStyle = lensGrad;
      ctx.lineWidth = sw.width;
      ctx.beginPath();
      const phaseShift = t * sw.speed * sw.dir + sw.phase;
      for (let x = 0; x <= width + xStep; x += xStep) {
        const cx = Math.min(width, x);
        const u = cx / Math.max(1, width);
        const env = Math.sin(u * Math.PI);
        const wave =
          Math.sin(u * Math.PI * 2 * sw.freq + phaseShift) * sw.amp * (0.45 + 0.55 * env) +
          Math.cos(u * Math.PI * 2 * (sw.freq * 0.55) - phaseShift * 0.7) * (sw.amp * 0.32);
        if (x === 0) ctx.moveTo(cx, yBase + wave);
        else ctx.lineTo(cx, yBase + wave);
        if (cx >= width) break;
      }
      ctx.stroke();
    }

    // Ambient bioluminescent fine stipple pecks
    for (let i = 0; i < sparklePecks.length; i++) {
      const p = sparklePecks[i];
      const nx = wrap01(p.x + t * p.vx + Math.sin(t * p.swirlFreq + p.phase) * p.swirlAmp);
      const ny = wrap01(p.y + t * p.vy + Math.cos(t * p.swirlFreq * 0.82 + p.phase) * p.swirlAmp * 0.65);
      const px = nx * width;
      const py = ny * height;

      const cloud = 0.58 + 0.42 * Math.sin(nx * 5.6 + ny * 2.1 + t * 0.12 + p.cloudOffset);
      const diag = nx * 0.74 + ny * 0.52;
      const tideWave = 0.5 + 0.5 * Math.sin(diag * Math.PI * 2.2 - t * 0.22);
      const tideBreath = 0.48 + 0.52 * tideWave * tideWave;
      const twinkle = 0.68 + 0.32 * Math.sin(t * p.twinkleFreq + p.phase);
      const hush = getColumnHush(px);

      const alpha = p.alpha * cloud * tideBreath * twinkle * hush * viewAlpha;
      if (alpha <= 0.01) continue;

      ctx.fillStyle = `rgba(103, 197, 232, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ambient bioluminescent slanted rice-grain nicks
    ctx.lineCap = 'round';
    for (let i = 0; i < sparkleNicks.length; i++) {
      const n = sparkleNicks[i];
      const nx = wrap01(n.x + t * n.vx + Math.sin(t * n.swirlFreq + n.phase) * n.swirlAmp);
      const ny = wrap01(n.y + t * n.vy + Math.cos(t * n.swirlFreq * 0.80 + n.phase) * n.swirlAmp * 0.65);
      const px = nx * width;
      const py = ny * height;

      const cloud = 0.56 + 0.44 * Math.sin(nx * 5.1 - ny * 2.4 + t * 0.11 + n.cloudOffset);
      const diag = nx * 0.74 + ny * 0.52;
      const tideWave = 0.5 + 0.5 * Math.sin(diag * Math.PI * 2.2 - t * 0.22);
      const tideBreath = 0.48 + 0.52 * tideWave * tideWave;
      const twinkle = 0.66 + 0.34 * Math.sin(t * n.twinkleFreq + n.phase);
      const hush = getColumnHush(px);

      const alpha = n.alpha * cloud * tideBreath * twinkle * hush * viewAlpha;
      if (alpha <= 0.01) continue;

      ctx.strokeStyle = `rgba(103, 197, 232, ${alpha})`;
      ctx.lineWidth = n.lineWidth;
      ctx.beginPath();
      ctx.moveTo(px - n.dx, py - n.dy);
      ctx.lineTo(px + n.dx, py + n.dy);
      ctx.stroke();
    }

    // Interactive cursor wake grains & expanding click ripple rings
    if (!prefersReducedMotion) {
      const drag = dt > 0 ? Math.max(0, 1 - dt * 0.85) : 1;
      for (let i = 0; i < WAKE_CAPACITY; i++) {
        const g = wakeGrains[i];
        if (!g.active) continue;
        if (dt > 0) {
          g.age += dt;
          if (g.age >= g.life) {
            g.active = false;
            continue;
          }
          g.x += g.vx * dt;
          g.y += g.vy * dt;
          g.vx *= drag;
          g.vy *= drag;
        }
        const u = g.age / g.life;
        const fadeIn = Math.min(1, g.age / 0.12);
        const fadeOut = Math.pow(Math.max(0, 1 - u), 1.8);
        const hush = getColumnHush(g.x);
        const alpha = g.alpha * fadeIn * fadeOut * hush * viewAlpha;
        if (alpha <= 0.008) continue;

        if (g.isNick) {
          ctx.strokeStyle = `rgba(103, 197, 232, ${alpha})`;
          ctx.lineWidth = g.lineWidth;
          ctx.beginPath();
          ctx.moveTo(g.x - g.dx, g.y - g.dy);
          ctx.lineTo(g.x + g.dx, g.y + g.dy);
          ctx.stroke();
        } else {
          ctx.fillStyle = `rgba(103, 197, 232, ${alpha})`;
          ctx.beginPath();
          ctx.arc(g.x, g.y, g.r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (let i = 0; i < RIPPLE_CAPACITY; i++) {
        const rp = clickRipples[i];
        if (!rp.active) continue;
        if (dt > 0) {
          rp.age += dt;
          if (rp.age >= rp.life) {
            rp.active = false;
            continue;
          }
        }
        const u = rp.age / rp.life;
        const radius = 6 + (1 - Math.pow(Math.max(0, 1 - u), 2.4)) * rp.maxR;
        const fade = Math.sin(Math.min(1, u * 5) * Math.PI * 0.5) * Math.pow(Math.max(0, 1 - u), 1.7);
        const hush = getColumnHush(rp.x);
        const ringFactor = fade * hush * viewAlpha;
        if (ringFactor <= 0.008) continue;

        ctx.strokeStyle = `rgba(18, 54, 92, ${0.44 * ringFactor})`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, radius, 0, Math.PI * 2);
        ctx.stroke();

        ctx.strokeStyle = `rgba(103, 197, 232, ${0.30 * ringFactor})`;
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, radius * 0.96, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function drawWhale(w, t, viewAlpha) {
    if (viewAlpha <= 0.01) return;

    const baseScale = Math.min(width, height * 1.25) / 5.2;
    const mobileScale = width < 640 ? 0.98 : 1;
    const L = Math.max(86, baseScale * w.scale * mobileScale);
    const H = L * 0.285;

    const cx = w.x * width;
    const whaleY = width < 640 ? 0.96 : w.y;
    const cy = whaleY * height + Math.sin(t * w.bobFreq + w.phase) * w.bobAmp;

    const tailSwing = Math.sin(t * w.tailFreq + w.phase);
    const tailSwingLag = Math.sin(t * w.tailFreq + w.phase - 0.85);
    const flipAngle = Math.sin(t * w.tailFreq * 0.52 + w.phase + 0.5) * 0.14;
    const bodyTilt = w.angleBias + Math.cos(t * w.bobFreq + w.phase) * 0.035;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(bodyTilt);
    ctx.scale(w.dir, 1);
    ctx.globalAlpha = w.alpha * viewAlpha;

    const yMid = tailSwing * H * 0.08;
    const yPed = tailSwing * H * 0.34;
    const yTail = tailSwingLag * H * 0.62;

    // Far pectoral fin
    ctx.save();
    ctx.translate(L * 0.12, H * 0.28);
    ctx.rotate(0.45 - flipAngle * 0.8);
    ctx.fillStyle = 'rgba(30, 42, 47, 0.84)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-L * 0.05, H * 0.48, -L * 0.20, H * 0.86, -L * 0.31, H * 0.92);
    ctx.bezierCurveTo(-L * 0.22, H * 0.60, -L * 0.12, H * 0.26, -L * 0.07, -H * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const aura = ctx.createRadialGradient(0, -H * 0.2, L * 0.08, 0, 0, L * 0.72);
    aura.addColorStop(0, 'rgba(83, 120, 132, 0.035)');
    aura.addColorStop(1, 'rgba(2, 12, 32, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(0, 0, L * 0.72, H * 2.1, 0, 0, Math.PI * 2);
    ctx.fill();

    const bodyGrad = ctx.createLinearGradient(0, -H * 0.95, 0, H * 0.95);
    bodyGrad.addColorStop(0, 'rgba(26, 35, 39, 0.98)');
    bodyGrad.addColorStop(0.24, 'rgba(57, 69, 74, 0.98)');
    bodyGrad.addColorStop(0.68, 'rgba(45, 56, 60, 0.98)');
    bodyGrad.addColorStop(1, 'rgba(163, 168, 161, 0.90)');

    ctx.beginPath();
    ctx.moveTo(L * 0.50, H * 0.04);
    ctx.bezierCurveTo(L * 0.48, -H * 0.34, L * 0.32, -H * 0.58, L * 0.12, -H * 0.56);
    ctx.bezierCurveTo(-L * 0.04, -H * 0.54, -L * 0.16, -H * 0.46 + yMid, -L * 0.23, -H * 0.50 + yMid);
    ctx.bezierCurveTo(-L * 0.26, -H * 0.60 + yMid, -L * 0.29, -H * 0.42 + yMid, -L * 0.34, -H * 0.30 + yPed * 0.55);
    ctx.bezierCurveTo(-L * 0.41, -H * 0.17 + yPed, -L * 0.47, -H * 0.09 + yPed, -L * 0.52, -H * 0.05 + yTail * 0.72);
    ctx.bezierCurveTo(-L * 0.58, -H * 0.32 + yTail, -L * 0.64, -H * 0.58 + yTail, -L * 0.69, -H * 0.66 + yTail);
    ctx.bezierCurveTo(-L * 0.65, -H * 0.36 + yTail, -L * 0.61, -H * 0.14 + yTail, -L * 0.59, 0.0 + yTail * 0.96);
    ctx.bezierCurveTo(-L * 0.61, H * 0.18 + yTail, -L * 0.64, H * 0.42 + yTail, -L * 0.67, H * 0.62 + yTail);
    ctx.bezierCurveTo(-L * 0.61, H * 0.46 + yTail, -L * 0.56, H * 0.24 + yTail, -L * 0.52, H * 0.09 + yTail * 0.72);
    ctx.bezierCurveTo(-L * 0.45, H * 0.18 + yPed, -L * 0.34, H * 0.32 + yPed * 0.5, -L * 0.20, H * 0.42 + yMid);
    ctx.bezierCurveTo(L * 0.04, H * 0.58, L * 0.28, H * 0.48, L * 0.44, H * 0.26);
    ctx.bezierCurveTo(L * 0.48, H * 0.18, L * 0.50, H * 0.11, L * 0.50, H * 0.04);
    ctx.closePath();

    ctx.fillStyle = bodyGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    for (let mark = 0; mark < 42; mark++) {
      const x = ((((mark * 37) % 43) / 42) - 0.5) * L * 0.92;
      const y = ((((mark * 19) % 31) / 30) - 0.5) * H * 1.12;
      const radius = L * (0.008 + (mark % 4) * 0.003);
      ctx.fillStyle = mark % 3 === 0 ? 'rgba(195, 201, 196, 0.10)' : 'rgba(7, 13, 16, 0.08)';
      ctx.beginPath();
      ctx.ellipse(x, y, radius * 2.4, radius, (mark % 5) * 0.24, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    const shoulderGlow = ctx.createRadialGradient(L * 0.18, -H * 0.22, 1, L * 0.18, -H * 0.22, L * 0.37);
    shoulderGlow.addColorStop(0, 'rgba(189, 198, 195, 0.075)');
    shoulderGlow.addColorStop(0.48, 'rgba(86, 107, 111, 0.04)');
    shoulderGlow.addColorStop(1, 'rgba(20, 34, 39, 0)');
    ctx.fillStyle = shoulderGlow;
    ctx.beginPath();
    ctx.ellipse(L * 0.16, -H * 0.20, L * 0.31, H * 0.43, -0.10, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.moveTo(L * 0.43, -H * 0.06);
    ctx.bezierCurveTo(L * 0.35, -H * 0.34, L * 0.18, -H * 0.50, L * 0.02, -H * 0.48 + yMid);
    ctx.bezierCurveTo(-L * 0.08, -H * 0.46 + yMid, -L * 0.16, -H * 0.39 + yMid, -L * 0.23, -H * 0.40 + yMid);
    ctx.strokeStyle = 'rgba(205, 213, 209, 0.15)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.shadowBlur = 0;

    for (let ridge = 0; ridge < 4; ridge++) {
      const rx = L * (0.17 + ridge * 0.052);
      const ry = -H * (0.425 - ridge * 0.012);
      ctx.beginPath();
      ctx.ellipse(rx, ry, L * 0.017, H * 0.035, -0.22, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(199, 207, 204, 0.08)';
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(L * 0.49, 0);
    ctx.bezierCurveTo(L * 0.45, -H * 0.35, L * 0.30, -H * 0.57, L * 0.10, -H * 0.55);
    ctx.bezierCurveTo(-L * 0.06, -H * 0.53, -L * 0.18, -H * 0.45 + yMid, -L * 0.25, -H * 0.48 + yMid);
    ctx.strokeStyle = 'rgba(183, 192, 189, 0.22)';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(177, 185, 180, 0.24)';
    ctx.lineWidth = 0.9;
    for (let g = 0; g < 4; g++) {
      const gy = H * (0.20 + g * 0.068);
      ctx.beginPath();
      ctx.moveTo(L * 0.42, gy * 0.72);
      ctx.quadraticCurveTo(L * 0.22, gy + H * 0.08, L * 0.04, gy + H * 0.02);
      ctx.stroke();
    }
    ctx.restore();

    ctx.fillStyle = 'rgba(10, 15, 17, 0.82)';
    ctx.beginPath();
    ctx.arc(L * 0.295, H * 0.06, Math.max(1.2, L * 0.0085), 0, Math.PI * 2);
    ctx.fill();

    // Near pectoral flipper
    ctx.save();
    ctx.translate(L * 0.14, H * 0.20);
    ctx.rotate(0.28 + flipAngle);
    const finGrad = ctx.createLinearGradient(0, 0, -L * 0.28, H * 0.92);
    finGrad.addColorStop(0, 'rgba(55, 67, 71, 0.96)');
    finGrad.addColorStop(0.55, 'rgba(31, 42, 46, 0.92)');
    finGrad.addColorStop(1, 'rgba(143, 152, 149, 0.72)');
    ctx.fillStyle = finGrad;
    ctx.beginPath();
    ctx.moveTo(0, -H * 0.02);
    ctx.bezierCurveTo(-L * 0.04, H * 0.46, -L * 0.17, H * 0.88, -L * 0.31, H * 1.02);
    ctx.bezierCurveTo(-L * 0.21, H * 0.66, -L * 0.11, H * 0.30, -L * 0.09, -H * 0.06);
    ctx.closePath();
    ctx.fill();
    for (let rib = 0; rib < 3; rib++) {
      const startX = -L * (0.035 + rib * 0.018);
      const endX = -L * (0.25 - rib * 0.042);
      ctx.beginPath();
      ctx.moveTo(startX, H * (0.18 + rib * 0.055));
      ctx.quadraticCurveTo(endX * 0.52, H * (0.58 + rib * 0.035), endX, H * (0.84 + rib * 0.035));
      ctx.strokeStyle = 'rgba(192, 201, 197, 0.09)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(192, 201, 197, 0.16)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function updateAndDrawParticles(dt, t, speedFactor) {
    ctx.save();
    for (const p of particles) {
      p.y += p.speedY * dt * speedFactor;
      if (p.y > 1.03) {
        p.y = -0.03;
        p.x = snowRand();
      }

      const px = p.x * width + Math.sin(t * 0.65 + p.phase) * 1.1;
      const py = p.y * height;

      ctx.fillStyle = `rgba(220, 238, 249, ${p.alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Shared pelagic base gradient (#041124 -> #020814 -> #01050c) + subtle overhead skylight bloom
  function drawPelagicBackdrop(viewAlpha, skylightXFrac = 0.56) {
    const maxDim = Math.max(width, height);
    ctx.globalAlpha = viewAlpha;

    const baseGrad = ctx.createLinearGradient(0, 0, 0, height);
    baseGrad.addColorStop(0, '#041124');
    baseGrad.addColorStop(0.52, '#020814');
    baseGrad.addColorStop(1, '#01050c');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    const skylightX = width * skylightXFrac;
    const skylightY = -height * 0.06;
    const skylightR = Math.max(1, maxDim * 0.68);
    const skylightGrad = ctx.createRadialGradient(
      skylightX, skylightY, 0,
      skylightX, skylightY, skylightR
    );
    skylightGrad.addColorStop(0, 'rgba(30, 108, 162, 0.16)');
    skylightGrad.addColorStop(0.45, 'rgba(10, 40, 76, 0.06)');
    skylightGrad.addColorStop(1, 'rgba(1, 5, 12, 0)');
    ctx.fillStyle = skylightGrad;
    ctx.fillRect(0, 0, width, height);

    // Reset globalAlpha before stroked/stippled layers to avoid double-attenuation
    ctx.globalAlpha = 1;
  }

  function drawCalendarPelagic(viewAlpha) {
    if (viewAlpha <= 0.01) return;

    ctx.save();
    drawPelagicBackdrop(viewAlpha, 0.60);

    // Gentle quiet left-rail darkening gradient matching WebGL
    const railGrad = ctx.createLinearGradient(0, 0, width * 0.34, 0);
    railGrad.addColorStop(0, `rgba(1, 6, 16, ${0.14 * viewAlpha})`);
    railGrad.addColorStop(1, 'rgba(1, 6, 16, 0)');
    ctx.fillStyle = railGrad;
    ctx.fillRect(0, 0, width * 0.34, height);

    ctx.restore();
  }

  // Ordered 4x4 Bayer threshold matrix (normalized 0..1) for crisp Attendance Dither Dunes
  const BAYER4 = [
    [0 / 16, 8 / 16, 2 / 16, 10 / 16],
    [12 / 16, 4 / 16, 14 / 16, 6 / 16],
    [3 / 16, 11 / 16, 1 / 16, 9 / 16],
    [15 / 16, 7 / 16, 13 / 16, 5 / 16],
  ];

  // 4 layered underwater sand-ridge silhouettes across the lower viewport
  const ditherDuneRidges = [
    {
      yBase: 0.62, edgeLift: 0.032,
      freq1: 1.20, phase1: 4.0, amp1: 0.023,
      freq2: 2.70, phase2: 2.8, amp2: 0.010,
      freq3: 4.30, phase3: 1.2, amp3: 0.004,
      topColor: '#09223d', midColor: '#06182e', botColor: '#041021',
      rimAlpha: 0.105, ditherAlpha: 0.28, ditherDensity: 0.82, bandRows: 7, dotSize: 1.35,
    },
    {
      yBase: 0.72, edgeLift: 0.026,
      freq1: 1.45, phase1: 1.1, amp1: 0.020,
      freq2: 2.85, phase2: 4.6, amp2: 0.009,
      freq3: 4.60, phase3: 2.7, amp3: 0.0035,
      topColor: '#06182e', midColor: '#041021', botColor: '#020814',
      rimAlpha: 0.11, ditherAlpha: 0.29, ditherDensity: 0.84, bandRows: 7, dotSize: 1.40,
    },
    {
      yBase: 0.815, edgeLift: 0.020,
      freq1: 1.25, phase1: 3.3, amp1: 0.018,
      freq2: 2.40, phase2: 1.4, amp2: 0.008,
      freq3: 3.90, phase3: 5.1, amp3: 0.003,
      topColor: '#09223d', midColor: '#06182e', botColor: '#041021',
      rimAlpha: 0.115, ditherAlpha: 0.30, ditherDensity: 0.86, bandRows: 8, dotSize: 1.45,
    },
    {
      yBase: 0.905, edgeLift: 0.014,
      freq1: 1.10, phase1: 5.2, amp1: 0.015,
      freq2: 2.20, phase2: 3.5, amp2: 0.007,
      freq3: 3.60, phase3: 0.9, amp3: 0.0025,
      topColor: '#06182e', midColor: '#041021', botColor: '#01050c',
      rimAlpha: 0.12, ditherAlpha: 0.31, ditherDensity: 0.88, bandRows: 8, dotSize: 1.50,
    },
  ];

  function evalDuneCrestY(ridge, u) {
    const centerDist = Math.abs(u - 0.5) * 2;
    const basinLift = -ridge.edgeLift * centerDist * centerDist;
    const wave =
      Math.sin(u * Math.PI * 2 * ridge.freq1 + ridge.phase1) * ridge.amp1 +
      Math.cos(u * Math.PI * 2 * ridge.freq2 + ridge.phase2) * ridge.amp2 +
      Math.sin(u * Math.PI * 2 * ridge.freq3 + ridge.phase3) * ridge.amp3;
    return (ridge.yBase + basinLift + wave) * height;
  }

  function drawAttendanceDitherDunes(viewAlpha) {
    if (viewAlpha <= 0.01) return;

    ctx.save();
    drawPelagicBackdrop(viewAlpha, 0.52);

    const xStep = Math.max(8, Math.floor(width / 96));
    const cellX = 6;
    const cellY = 5;

    for (let rIdx = 0; rIdx < ditherDuneRidges.length; rIdx++) {
      const ridge = ditherDuneRidges[rIdx];
      let minCrestY = height;

      // Build smooth sand-ridge silhouette path
      ctx.beginPath();
      for (let x = 0; x <= width + xStep; x += xStep) {
        const cx = Math.min(width, x);
        const y = evalDuneCrestY(ridge, cx / Math.max(1, width));
        if (y < minCrestY) minCrestY = y;
        if (x === 0) ctx.moveTo(cx, y);
        else ctx.lineTo(cx, y);
        if (cx >= width) break;
      }

      // Subtle bioluminescent crest hairline hushed behind the center column
      const rimGrad = ctx.createLinearGradient(0, 0, width, 0);
      const marginRim = ridge.rimAlpha * viewAlpha;
      const centerRim = marginRim * 0.34;
      rimGrad.addColorStop(0.0, `rgba(103, 197, 232, ${marginRim * 0.55})`);
      rimGrad.addColorStop(0.14, `rgba(103, 197, 232, ${marginRim})`);
      rimGrad.addColorStop(0.50, `rgba(103, 197, 232, ${centerRim})`);
      rimGrad.addColorStop(0.86, `rgba(103, 197, 232, ${marginRim})`);
      rimGrad.addColorStop(1.0, `rgba(103, 197, 232, ${marginRim * 0.55})`);

      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();

      const fillGrad = ctx.createLinearGradient(0, minCrestY, 0, Math.min(height, minCrestY + height * 0.30));
      fillGrad.addColorStop(0, ridge.topColor);
      fillGrad.addColorStop(0.42, ridge.midColor);
      fillGrad.addColorStop(1, ridge.botColor);
      ctx.globalAlpha = viewAlpha;
      ctx.fillStyle = fillGrad;
      ctx.fill();
      ctx.globalAlpha = 1;

      // Re-stroke just the upper crest line
      ctx.beginPath();
      for (let x = 0; x <= width + xStep; x += xStep) {
        const cx = Math.min(width, x);
        const y = evalDuneCrestY(ridge, cx / Math.max(1, width));
        if (x === 0) ctx.moveTo(cx, y);
        else ctx.lineTo(cx, y);
        if (cx >= width) break;
      }
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Crisp deterministic Bayer dot-dither band along the ridge crest
      const xOffset = (rIdx % 2) * 3;
      const cols = Math.ceil(width / cellX);
      for (let col = 0; col <= cols; col++) {
        const px = col * cellX + xOffset;
        if (px > width) break;
        const u = px / Math.max(1, width);
        const crestY = evalDuneCrestY(ridge, u);
        if (crestY >= height) continue;

        const nextY = evalDuneCrestY(ridge, Math.min(1, u + 0.008));
        const slope = (nextY - crestY) / Math.max(1, width * 0.008);
        const slopeLight = Math.max(0.45, Math.min(1.15, 0.78 - slope * 1.4));

        const hush = getColumnHush(px);
        const margin = Math.max(0, Math.min(1, (hush - 0.35) / 0.65));
        const colDensity = ridge.ditherDensity * slopeLight * (0.38 + 0.62 * margin);

        for (let row = 0; row < ridge.bandRows; row++) {
          const py = crestY + 2 + row * cellY;
          if (py > height) break;
          const v = (row + 0.5) / ridge.bandRows;
          const density = Math.pow(1 - v, 1.85) * colDensity;
          if (density <= BAYER4[row & 3][col & 3]) continue;

          const dotAlpha = ridge.ditherAlpha * (1 - v * 0.55) * hush * viewAlpha;
          if (dotAlpha <= 0.008) continue;
          ctx.fillStyle = `rgba(103, 197, 232, ${dotAlpha})`;
          ctx.fillRect(px, py, ridge.dotSize, ridge.dotSize);
        }
      }
    }

    ctx.restore();
  }

  function drawFrameContent(motionDt) {
    ctx.clearRect(0, 0, width, height);

    if (layerAlpha.tasks > 0.01) {
      drawSeaSparkleTasks(time, motionDt, layerAlpha.tasks);
    }

    if (layerAlpha.calendar > 0.01) {
      drawCalendarPelagic(layerAlpha.calendar);
    }

    if (layerAlpha.attendance > 0.01) {
      drawAttendanceDitherDunes(layerAlpha.attendance);
    }

    if (layerAlpha.timer > 0.01) {
      drawSunbeams(time, layerAlpha.timer);

      if (motionDt > 0) {
        for (const w of whales) {
          w.driftPhase += motionDt * 0.10;
          const laneCenter = (w.laneMin + w.laneMax) * 0.5;
          const laneRadius = (w.laneMax - w.laneMin) * 0.5;
          w.x = laneCenter + Math.sin(w.driftPhase) * laneRadius;
        }
      }
      for (const whale of whales) drawWhale(whale, time, layerAlpha.timer);

      ctx.save();
      ctx.globalAlpha = layerAlpha.timer * 0.95;
      updateAndDrawParticles(motionDt, time, 1);
      ctx.restore();
    }
  }

  function drawStaticFrame() {
    snapLayerAlpha(activeView);
    drawFrameContent(0);
  }

  function stopLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function startLoop() {
    if (rafId === null && shouldRunLoop()) {
      lastFrame = performance.now();
      lastRenderTime = 0;
      rafId = requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    rafId = null;
    if (!shouldRunLoop()) return;
    const minInterval = activeView === 'tasks' ? TASKS_FRAME_INTERVAL : 0;
    if (minInterval > 0 && lastRenderTime > 0 && now - lastRenderTime < minInterval) {
      rafId = requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    lastRenderTime = now;

    const continuous = isContinuousView(activeView);
    const motionDt = continuous ? dt * motionScale : 0;
    if (continuous) {
      time += motionDt;
    }

    const fadeSpeed = 8.0 * dt;
    ['tasks', 'calendar', 'attendance', 'timer'].forEach((k) => {
      const target = activeView === k ? 1 : 0;
      layerAlpha[k] += (target - layerAlpha[k]) * Math.min(1, fadeSpeed);
      if (Math.abs(target - layerAlpha[k]) < 0.01) layerAlpha[k] = target;
    });

    drawFrameContent(motionDt);

    if (shouldRunLoop()) {
      rafId = requestAnimationFrame(frame);
    }
  }

  function handleResize() {
    resize();
    if (!document.hidden && !shouldRunLoop()) {
      drawStaticFrame();
    }
  }
  window.addEventListener('resize', handleResize);

  function onReducedMotionChange(event) {
    prefersReducedMotion = !!event.matches;
    motionScale = prefersReducedMotion ? 0.12 : 1;
    if (prefersReducedMotion) {
      clearSeaSparkleInteractions();
    }
    if (!shouldRunLoop()) {
      stopLoop();
      snapLayerAlpha(activeView);
      if (!document.hidden) {
        drawStaticFrame();
      }
    } else {
      startLoop();
    }
  }
  if (reducedMotionQuery) {
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', onReducedMotionChange);
    } else if (typeof reducedMotionQuery.addListener === 'function') {
      reducedMotionQuery.addListener(onReducedMotionChange);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopLoop();
      lastPointerX = null;
      lastPointerY = null;
    } else if (!shouldRunLoop()) {
      drawStaticFrame();
    } else {
      startLoop();
    }
  });

  if (!document.hidden) {
    if (!shouldRunLoop()) {
      drawStaticFrame();
    } else {
      startLoop();
    }
  }

  window.OceanFX = {
    setView(view, immediate = false) {
      const prevDpr = dpr;
      const prevView = activeView;
      activeView = view;
      if (activeView !== 'tasks' || prevView !== 'tasks') {
        clearSeaSparkleInteractions();
      }
      const dprChanged = getTargetDpr(activeView) !== prevDpr;
      if (dprChanged) {
        resize();
      }
      const continuous = isContinuousView(activeView);
      if (immediate || !continuous) {
        snapLayerAlpha(activeView);
      }
      if (!continuous) {
        stopLoop();
        if (!document.hidden) {
          drawStaticFrame();
        }
      } else if (!document.hidden) {
        if (immediate || dprChanged) {
          lastRenderTime = 0;
          drawFrameContent(0);
        }
        startLoop();
      }
    },
    setSpeedTesting() {},
  };
})();
