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

  function isStaticView(view) {
    return view === 'speed' || view === 'calendar' || (view === 'tasks' && prefersReducedMotion);
  }

  // View crossfade opacities
  const layerAlpha = {
    tasks: activeView === 'tasks' ? 1 : 0,
    calendar: activeView === 'calendar' ? 1 : 0,
    timer: activeView === 'timer' ? 1 : 0,
    speed: activeView === 'speed' ? 1 : 0,
  };

  function snapLayerAlpha(view) {
    layerAlpha.tasks = view === 'tasks' ? 1 : 0;
    layerAlpha.calendar = view === 'calendar' ? 1 : 0;
    layerAlpha.timer = view === 'timer' ? 1 : 0;
    layerAlpha.speed = view === 'speed' ? 1 : 0;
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

  // 14 deterministic radial crepuscular light shafts radiating from Snell's window
  const rayRand = createSeededRng(0x3a91e7b5);
  const snellRays = Array.from({ length: 14 }, (_, i) => ({
    angle: (i / 14) * Math.PI * 2 + (rayRand() - 0.5) * 0.24,
    halfWidth: 0.036 + rayRand() * 0.044,
    length: 0.62 + rayRand() * 0.36,
    rotSpeed: 0.022 + rayRand() * 0.018,
    shimmerPhase: rayRand() * Math.PI * 2,
    shimmerSpeed: 0.28 + rayRand() * 0.26,
    alpha: 0.08 + rayRand() * 0.08,
  }));

  // Soft overlapping radial refraction wave bands for the Snell's window outer water
  const snellWaveBands = [
    { rInner: 0.42, rOuter: 0.88, aspectX: 1.08, aspectY: 0.96, tilt: 0.18, rotSpeed: 0.012, driftAmp: 0.022, driftFreq: 0.19, driftPhase: 0.4, color: '112, 194, 226', alpha: 0.044 },
    { rInner: 0.56, rOuter: 1.14, aspectX: 1.15, aspectY: 0.92, tilt: -0.24, rotSpeed: -0.010, driftAmp: 0.026, driftFreq: 0.16, driftPhase: 1.9, color: '72, 162, 206', alpha: 0.044 },
    { rInner: 0.78, rOuter: 1.44, aspectX: 1.20, aspectY: 0.98, tilt: 0.35, rotSpeed: 0.008, driftAmp: 0.030, driftFreq: 0.14, driftPhase: 3.1, color: '37, 119, 168', alpha: 0.050 },
    { rInner: 1.02, rOuter: 1.80, aspectX: 1.26, aspectY: 1.04, tilt: -0.42, rotSpeed: -0.007, driftAmp: 0.032, driftFreq: 0.12, driftPhase: 4.5, color: '28, 102, 152', alpha: 0.046 },
    { rInner: 1.32, rOuter: 2.20, aspectX: 1.32, aspectY: 1.08, tilt: 0.12, rotSpeed: 0.006, driftAmp: 0.028, driftFreq: 0.11, driftPhase: 5.4, color: '18, 76, 122', alpha: 0.042 },
    { rInner: 1.62, rOuter: 2.64, aspectX: 1.38, aspectY: 1.12, tilt: -0.16, rotSpeed: -0.005, driftAmp: 0.024, driftFreq: 0.09, driftPhase: 2.3, color: '12, 58, 100', alpha: 0.036 },
  ];

  // 12 deterministic feathered rippling arc highlights replacing thin wireframe rings
  const rippleArcRand = createSeededRng(0x2e85c4f1);
  const snellRippleArcs = Array.from({ length: 12 }, (_, i) => {
    const ringTier = i / 11;
    return {
      radiusMul: 0.72 + ringTier * 1.28 + (rippleArcRand() - 0.5) * 0.10,
      startAngle: (i / 12) * Math.PI * 2 + (rippleArcRand() - 0.5) * 0.45,
      span: 0.64 + rippleArcRand() * 0.58,
      rotSpeed: (i % 2 === 0 ? 1 : -1) * (0.014 + rippleArcRand() * 0.016),
      wobbleFreqA: 4 + (i % 3),
      wobbleFreqB: 7 + (i % 2) * 2,
      wobbleAmp: 0.010 + ringTier * 0.008 + rippleArcRand() * 0.005,
      wobbleSpeed: 0.30 + rippleArcRand() * 0.22,
      phase: rippleArcRand() * Math.PI * 2,
      shimmerSpeed: 0.24 + rippleArcRand() * 0.20,
      widthMul: 1 + ringTier * 0.42,
      alpha: 0.040 + (1 - Math.abs(ringTier - 0.32)) * 0.024,
      isInner: ringTier < 0.46,
    };
  });

  // 200 deterministic trevally/jack silhouettes orbiting clockwise in organic micro-pods
  // within a tight cohesive doughnut ring (r ∈ [0.27, 0.72]), leaving outer corners calm.
  const vortexRand = createSeededRng(0x6c4d91a3);
  const vortexFish = [];

  function lerpChannel(a, b, u) {
    return Math.round(a + (b - a) * u);
  }

  function makeFishDepthColors(depth) {
    const d = Math.max(0, Math.min(1, depth));
    let r;
    let g;
    let b;
    if (d <= 0.5) {
      const u = d / 0.5;
      r = lerpChannel(22, 13, u);
      g = lerpChannel(62, 39, u);
      b = lerpChannel(98, 68, u);
    } else {
      const u = (d - 0.5) / 0.5;
      r = lerpChannel(13, 8, u);
      g = lerpChannel(39, 24, u);
      b = lerpChannel(68, 46, u);
    }
    const finR = Math.max(5, r - 3);
    const finG = Math.max(16, g - 5);
    const finB = Math.max(32, b - 7);
    return {
      fillRgb: `${r}, ${g}, ${b}`,
      finRgb: `${finR}, ${finG}, ${finB}`,
    };
  }

  function pushVortexFish(spec) {
    const baseRadius = Math.max(0.278, Math.min(0.698, spec.baseRadius));
    const depth = Math.max(0, Math.min(1, spec.depth));
    const colors = makeFishDepthColors(depth);
    vortexFish.push({
      baseAngle: spec.baseAngle,
      baseRadius,
      omega: Math.max(0.048, spec.omega),
      scale: spec.scale,
      aspect: spec.aspect,
      phase: vortexRand() * Math.PI * 2,
      swayFreq: spec.swayFreq,
      depth,
      fillRgb: colors.fillRgb,
      finRgb: colors.finRgb,
      alpha: spec.alpha,
    });
  }

  // 14 inner scout fish near the Snell's window perimeter
  for (let i = 0; i < 14; i++) {
    const baseRadius = 0.282 + vortexRand() * 0.068;
    const depth = 0.18 + vortexRand() * 0.72;
    pushVortexFish({
      baseAngle: (i / 14) * Math.PI * 2 + (vortexRand() - 0.5) * 0.36,
      baseRadius,
      omega: 0.086 + vortexRand() * 0.018,
      scale: (0.64 + depth * 0.28 + vortexRand() * 0.14) * 0.80,
      aspect: 0.90 + vortexRand() * 0.22,
      swayFreq: 1.75 + vortexRand() * 0.65,
      depth,
      alpha: 0.44 + depth * 0.32 + vortexRand() * 0.08,
    });
  }

  // 26 organic micro-pods (5–8 staggered fish each, 166 fish total) inside the cohesive ring
  const podSizes = [
    5, 5, 5, 5,
    6, 6, 6, 6, 6, 6, 6, 6, 6, 6,
    7, 7, 7, 7, 7, 7, 7, 7, 7, 7,
    8, 8,
  ];
  for (let i = podSizes.length - 1; i > 0; i--) {
    const j = Math.floor(vortexRand() * (i + 1));
    const tmp = podSizes[i];
    podSizes[i] = podSizes[j];
    podSizes[j] = tmp;
  }
  const podCount = podSizes.length;
  for (let p = 0; p < podCount; p++) {
    const count = podSizes[p];
    const bandU = ((p * 0.61803398875) % 1);
    const podRadius = Math.max(
      0.34,
      Math.min(0.61, 0.345 + bandU * 0.255 + (vortexRand() - 0.5) * 0.032)
    );
    const radialNorm = (podRadius - 0.34) / 0.27;
    const spiralTwist = -(podRadius - 0.34) * 3.1;
    const podAngle =
      (p / podCount) * Math.PI * 2 +
      spiralTwist +
      (vortexRand() - 0.5) * 0.28;
    const podOmega =
      0.092 - radialNorm * 0.026 + (vortexRand() - 0.5) * 0.008;
    const podDepth = 0.12 + vortexRand() * 0.78;
    const angSpread = 0.085 + (count - 5) * 0.018;
    const radSpread = 0.026 + (count - 5) * 0.006;

    for (let k = 0; k < count; k++) {
      const rank = count > 1 ? k / (count - 1) - 0.5 : 0;
      const echelon = (k % 2 === 0 ? -1 : 1) * (0.35 + vortexRand() * 0.65);
      const fishRadius = podRadius + echelon * radSpread + (vortexRand() - 0.5) * 0.016;
      const fishAngle = podAngle + rank * angSpread * 2 + (vortexRand() - 0.5) * 0.055;
      const depth = Math.max(0, Math.min(1, podDepth + (vortexRand() - 0.5) * 0.52));
      pushVortexFish({
        baseAngle: fishAngle,
        baseRadius: fishRadius,
        omega: podOmega + (vortexRand() - 0.5) * 0.003,
        scale: (0.76 + depth * 0.34 + vortexRand() * 0.18) * 0.80,
        aspect: 0.88 + vortexRand() * 0.24,
        swayFreq: 1.50 + vortexRand() * 0.65,
        depth,
        alpha: 0.46 + depth * 0.36 + vortexRand() * 0.08,
      });
    }
  }

  // 20 outer perimeter fish softly defining the doughnut boundary (corners remain calm open water)
  for (let i = 0; i < 20; i++) {
    const baseRadius = 0.61 + vortexRand() * 0.088;
    const radialNorm = (baseRadius - 0.61) / 0.088;
    const depth = 0.04 + vortexRand() * 0.68;
    pushVortexFish({
      baseAngle: (i / 20) * Math.PI * 2 + (vortexRand() - 0.5) * 0.34,
      baseRadius,
      omega: 0.050 + (1 - radialNorm) * 0.016 + vortexRand() * 0.005,
      scale: (0.72 + depth * 0.32 + vortexRand() * 0.16) * 0.80,
      aspect: 0.88 + vortexRand() * 0.22,
      swayFreq: 1.25 + vortexRand() * 0.50,
      depth,
      alpha: 0.34 + (1 - radialNorm) * 0.16 + depth * 0.22 + vortexRand() * 0.06,
    });
  }

  // Painter's order: draw farther blue-scattered silhouettes behind closer dark slate-navy fish.
  vortexFish.sort((a, b) => a.depth - b.depth);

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

  function drawSnellsWindowBackdrop(t, viewAlpha) {
    if (viewAlpha <= 0.01) return;
    const cx = width * 0.5;
    const cy = height * 0.49;
    const minDim = Math.min(width, height);
    const outerRadius = Math.max(Math.hypot(width, height) * 0.58, minDim * 0.72);
    const snellRadius = minDim * 0.34;
    const rayReach = Math.max(outerRadius * 0.92, minDim * 0.76);

    ctx.save();

    // Deep midnight-pelagic Snell's window radial water gradient.
    // Center alpha stays restrained (~0.52 over the abyssal void) so #E8F1F8 text remains crisp.
    const waterGrad = ctx.createRadialGradient(cx, cy, minDim * 0.02, cx, cy, outerRadius);
    waterGrad.addColorStop(0.0, `rgba(126, 204, 233, ${0.52 * viewAlpha})`);
    waterGrad.addColorStop(0.16, `rgba(62, 152, 198, ${0.46 * viewAlpha})`);
    waterGrad.addColorStop(0.32, `rgba(34, 114, 164, ${0.42 * viewAlpha})`);
    waterGrad.addColorStop(0.56, `rgba(10, 47, 86, ${0.56 * viewAlpha})`);
    waterGrad.addColorStop(0.82, `rgba(2, 8, 20, ${0.86 * viewAlpha})`);
    waterGrad.addColorStop(1.0, `rgba(1, 5, 13, ${0.96 * viewAlpha})`);
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, 0, width, height);

    // Soft, wide, overlapping translucent radial wave bands simulating organic subsurface swells
    for (const band of snellWaveBands) {
      const pulse = 1 + Math.sin(t * band.driftFreq * 1.35 + band.driftPhase) * 0.045;
      const rIn = snellRadius * band.rInner * pulse;
      const rOut = snellRadius * band.rOuter * pulse;
      const bandAlpha = band.alpha * (0.86 + Math.sin(t * band.driftFreq + band.driftPhase) * 0.14) * viewAlpha;
      if (bandAlpha <= 0.004) continue;

      const driftX = Math.cos(t * band.driftFreq * 0.9 + band.driftPhase) * minDim * band.driftAmp;
      const driftY = Math.sin(t * band.driftFreq * 1.1 + band.driftPhase * 1.3) * minDim * band.driftAmp * 0.72;

      ctx.save();
      ctx.translate(cx + driftX, cy + driftY);
      ctx.rotate(band.tilt + t * band.rotSpeed);
      ctx.scale(band.aspectX, band.aspectY);

      const bandGrad = ctx.createRadialGradient(0, 0, rIn, 0, 0, rOut);
      bandGrad.addColorStop(0.0, `rgba(${band.color}, 0)`);
      bandGrad.addColorStop(0.28, `rgba(${band.color}, ${bandAlpha * 0.46})`);
      bandGrad.addColorStop(0.50, `rgba(${band.color}, ${bandAlpha})`);
      bandGrad.addColorStop(0.74, `rgba(${band.color}, ${bandAlpha * 0.40})`);
      bandGrad.addColorStop(1.0, `rgba(${band.color}, 0)`);

      ctx.fillStyle = bandGrad;
      ctx.beginPath();
      ctx.arc(0, 0, rOut, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Softly feathered undulating arc highlights framing the Snell's window aperture and outer water
    const arcSegs = 22;
    const rippleAspectX = Math.max(1, (width * 0.54) / Math.max(1, minDim * 0.54));
    const rippleAspectY = Math.max(1, (height * 0.52) / Math.max(1, minDim * 0.54));
    const featherPasses = [
      { widthFactor: 0.048, alphaFactor: 0.24 },
      { widthFactor: 0.022, alphaFactor: 0.36 },
      { widthFactor: 0.009, alphaFactor: 0.42 },
    ];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const arc of snellRippleArcs) {
      const shimmer = 0.80 + Math.sin(t * arc.shimmerSpeed + arc.phase) * 0.20;
      const peakAlpha = arc.alpha * shimmer * viewAlpha;
      if (peakAlpha <= 0.004) continue;

      const tierFrac = Math.max(0, Math.min(1, (arc.radiusMul - 0.72) / 1.28));
      const arcAspectX = 1 + (rippleAspectX - 1) * tierFrac * 0.42;
      const arcAspectY = 1 + (rippleAspectY - 1) * tierFrac * 0.42;
      const startA = arc.startAngle + t * arc.rotSpeed + Math.sin(t * 0.19 + arc.phase) * 0.07;
      const baseR = snellRadius * arc.radiusMul;
      const rgb = arc.isInner ? '126, 204, 233' : '46, 136, 184';

      let startX = 0;
      let startY = 0;
      let endX = 0;
      let endY = 0;

      ctx.beginPath();
      for (let s = 0; s <= arcSegs; s++) {
        const u = s / arcSegs;
        const a = startA + u * arc.span;
        const wobble =
          Math.sin(a * arc.wobbleFreqA + t * arc.wobbleSpeed + arc.phase) * (minDim * arc.wobbleAmp) +
          Math.cos(a * arc.wobbleFreqB - t * arc.wobbleSpeed * 0.72 + arc.phase * 1.4) * (minDim * arc.wobbleAmp * 0.48);
        const rr = baseR + wobble;
        const px = cx + Math.cos(a) * rr * arcAspectX;
        const py = cy + Math.sin(a) * rr * arcAspectY;
        if (s === 0) {
          startX = px;
          startY = py;
          ctx.moveTo(px, py);
        } else {
          ctx.lineTo(px, py);
        }
        if (s === arcSegs) {
          endX = px;
          endY = py;
        }
      }

      const arcGrad = ctx.createLinearGradient(startX, startY, endX, endY);
      arcGrad.addColorStop(0.0, `rgba(${rgb}, 0)`);
      arcGrad.addColorStop(0.24, `rgba(${rgb}, ${peakAlpha * 0.56})`);
      arcGrad.addColorStop(0.50, `rgba(${rgb}, ${peakAlpha})`);
      arcGrad.addColorStop(0.76, `rgba(${rgb}, ${peakAlpha * 0.56})`);
      arcGrad.addColorStop(1.0, `rgba(${rgb}, 0)`);
      ctx.strokeStyle = arcGrad;

      for (const pass of featherPasses) {
        ctx.globalAlpha = pass.alphaFactor;
        ctx.lineWidth = minDim * pass.widthFactor * arc.widthMul;
        ctx.stroke();
      }
    }
    ctx.restore();

    // 14 feathered rotating radial crepuscular light shafts in screen mode
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const layerWeights = [
      { widthMul: 1.45, alphaMul: 0.25 },
      { widthMul: 0.95, alphaMul: 0.35 },
      { widthMul: 0.52, alphaMul: 0.40 },
    ];
    for (const ray of snellRays) {
      const shimmer = 0.78 + Math.sin(t * ray.shimmerSpeed + ray.shimmerPhase) * 0.22;
      const peakAlpha = ray.alpha * shimmer * viewAlpha;
      if (peakAlpha <= 0.004) continue;

      const angle = ray.angle + t * ray.rotSpeed;
      const len = rayReach * ray.length;
      const innerStart = snellRadius * 0.16;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);

      // Start transparent near center to avoid stacking into a blinding white hotspot
      const rayGrad = ctx.createLinearGradient(innerStart, 0, len, 0);
      rayGrad.addColorStop(0.0, 'rgba(126, 204, 233, 0)');
      rayGrad.addColorStop(0.22, `rgba(126, 204, 233, ${peakAlpha})`);
      rayGrad.addColorStop(0.56, `rgba(37, 119, 168, ${peakAlpha * 0.58})`);
      rayGrad.addColorStop(1.0, 'rgba(10, 47, 86, 0)');

      for (const pass of layerWeights) {
        const spread = Math.tan(ray.halfWidth * pass.widthMul);
        const yInner = innerStart * spread * 0.85;
        const yOuter = len * spread;
        ctx.globalAlpha = pass.alphaMul;
        ctx.fillStyle = rayGrad;
        ctx.beginPath();
        ctx.moveTo(innerStart, -yInner);
        ctx.lineTo(len, -yOuter);
        ctx.lineTo(len, yOuter);
        ctx.lineTo(innerStart, yInner);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();

    ctx.restore();
  }

  function drawVortexFishSchool(t, viewAlpha) {
    if (viewAlpha <= 0.01) return;
    const cx = width * 0.5;
    const cy = height * 0.49;
    const minDim = Math.min(width, height);
    const rxBase = Math.max(width * 0.48, minDim * 0.54);
    const ryBase = Math.max(height * 0.46, minDim * 0.48);
    const baseSize = Math.max(10.5, Math.min(20, minDim * 0.022));

    ctx.save();
    for (const f of vortexFish) {
      const fishAlpha = f.alpha * viewAlpha;
      if (fishAlpha <= 0.005) continue;

      // Positive angular increment moves clockwise in Canvas2D (+Y is down).
      const theta = f.baseAngle + t * f.omega;
      const r = Math.max(
        0.27,
        Math.min(0.72, f.baseRadius * (1 + 0.025 * Math.sin(t * 0.24 + f.baseAngle * 2)))
      );
      const x = cx + Math.cos(theta) * r * rxBase;
      const y = cy + Math.sin(theta) * r * ryBase;

      // Elliptical tangent velocity: top (-PI/2) points right (+vx), right (0) points down (+vy).
      // Local -Y always points outward from Snell's window center; +Y always points inward.
      const vx = -Math.sin(theta) * rxBase;
      const vy = Math.cos(theta) * ryBase;
      const swayPhase = t * (Math.PI * 2 * f.swayFreq) + f.phase;
      const sway = Math.sin(swayPhase) * 0.068;
      const heading = Math.atan2(vy, vx) + sway;

      const L = baseSize * f.scale;
      const H = L * 0.20 * f.aspect;
      const pedWag = Math.sin(swayPhase - 0.35) * H * 0.16;
      const tailWag = Math.sin(swayPhase - 0.7) * H * 0.42;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(heading);

      // Oblique 3/4 trevally/jack profile: plump teardrop-oval chest (deepest near x = +0.20..+0.30*L),
      // compact outward (-Y) dorsal crest, slender peduncle, deeply-forked crescent caudal fin.
      ctx.fillStyle = `rgba(${f.fillRgb}, ${fishAlpha})`;
      ctx.beginPath();
      ctx.moveTo(L * 0.56, H * 0.02);
      ctx.bezierCurveTo(L * 0.52, -H * 0.54, L * 0.37, -H * 0.96, L * 0.21, -H * 0.94);
      ctx.bezierCurveTo(L * 0.13, -H * 0.93, L * 0.07, -H * 1.18, -L * 0.01, -H * 1.22);
      ctx.quadraticCurveTo(-L * 0.09, -H * 0.92, -L * 0.21, -H * 0.62);
      ctx.bezierCurveTo(-L * 0.32, -H * 0.42 + pedWag * 0.34, -L * 0.43, -H * 0.20 + pedWag * 0.78, -L * 0.52, pedWag - H * 0.13);
      ctx.quadraticCurveTo(-L * 0.69, tailWag * 0.65 - H * 0.44, -L * 0.93, tailWag - H * 1.02);
      ctx.quadraticCurveTo(-L * 0.77, tailWag * 0.90 - H * 0.36, -L * 0.69, tailWag * 0.88);
      ctx.quadraticCurveTo(-L * 0.77, tailWag * 0.90 + H * 0.36, -L * 0.93, tailWag + H * 1.02);
      ctx.quadraticCurveTo(-L * 0.69, tailWag * 0.65 + H * 0.44, -L * 0.52, pedWag + H * 0.13);
      ctx.bezierCurveTo(-L * 0.39, H * 0.22 + pedWag * 0.74, -L * 0.21, H * 0.56 + pedWag * 0.24, -L * 0.03, H * 0.78);
      ctx.bezierCurveTo(L * 0.18, H * 0.96, L * 0.42, H * 0.82, L * 0.56, H * 0.02);
      ctx.closePath();
      ctx.fill();

      // Faint subtle tucked pectoral fin hint hugging the lower (+Y) flank
      ctx.fillStyle = `rgba(${f.finRgb}, ${fishAlpha * 0.42})`;
      ctx.beginPath();
      ctx.moveTo(L * 0.22, H * 0.38);
      ctx.quadraticCurveTo(L * 0.09, H * 0.78, -L * 0.04, H * 0.88);
      ctx.quadraticCurveTo(L * 0.03, H * 0.66, L * 0.09, H * 0.44);
      ctx.closePath();
      ctx.fill();

      // Restrained sunlit rim stroke strictly along the inner (+Y) belly/flank facing Snell's window
      const rimAlpha = Math.min(
        0.24,
        fishAlpha * (0.34 - r * 0.24) * (0.65 + f.depth * 0.35)
      );
      if (rimAlpha > 0.015) {
        ctx.beginPath();
        ctx.moveTo(L * 0.47, H * 0.28);
        ctx.bezierCurveTo(L * 0.25, H * 0.82, -L * 0.04, H * 0.74, -L * 0.41, pedWag * 0.74 + H * 0.19);
        ctx.strokeStyle = `rgba(126, 204, 233, ${rimAlpha})`;
        ctx.lineWidth = Math.max(0.55, L * 0.036);
        ctx.lineCap = 'round';
        ctx.stroke();
      }

      ctx.restore();
    }
    ctx.restore();
  }

  function drawStarfish(cx, cy, radius, rotation, alpha) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.globalAlpha = alpha;
    const g = ctx.createRadialGradient(-radius * 0.22, -radius * 0.3, 2, 0, 0, radius * 1.1);
    g.addColorStop(0, 'rgba(125, 211, 252, 0.98)');
    g.addColorStop(0.52, 'rgba(37, 124, 190, 0.95)');
    g.addColorStop(1, 'rgba(5, 39, 86, 0.98)');
    ctx.shadowColor = 'rgba(56, 189, 248, 0.38)';
    ctx.shadowBlur = 22;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + i * Math.PI / 5;
      const r = i % 2 === 0 ? radius : radius * 0.43;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (!i) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.48)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    for (let arm = 0; arm < 5; arm++) {
      const a = -Math.PI / 2 + arm * Math.PI * 2 / 5;
      ctx.save();
      ctx.rotate(a);
      ctx.strokeStyle = 'rgba(224, 242, 254, 0.24)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, -radius * 0.15);
      ctx.quadraticCurveTo(-radius * 0.06, -radius * 0.55, 0, -radius * 0.86);
      ctx.stroke();
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        ctx.arc(Math.sin(k * 5 + arm) * radius * 0.08, -radius * (0.35 + k * 0.14), 1.4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(224, 242, 254, 0.48)';
        ctx.fill();
      }
      ctx.restore();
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

  function drawCalendarBathymetry(viewAlpha) {
    if (viewAlpha <= 0.01) return;

    const maxDim = Math.max(width, height);
    ctx.save();
    ctx.globalAlpha = viewAlpha;

    // Deep velvety vertical pelagic base gradient
    const baseGrad = ctx.createLinearGradient(0, 0, 0, height);
    baseGrad.addColorStop(0, '#041124');
    baseGrad.addColorStop(0.52, '#020814');
    baseGrad.addColorStop(1, '#01050c');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    // Soft overhead skylight radial bloom
    const skylightX = width * 0.63;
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

    // Faint secondary lower-right horizon lift
    const horizonX = width * 0.86;
    const horizonY = height * 0.86;
    const horizonR = Math.max(1, maxDim * 0.48);
    const horizonGrad = ctx.createRadialGradient(
      horizonX, horizonY, 0,
      horizonX, horizonY, horizonR
    );
    horizonGrad.addColorStop(0, 'rgba(18, 72, 122, 0.11)');
    horizonGrad.addColorStop(1, 'rgba(1, 5, 12, 0)');
    ctx.fillStyle = horizonGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle left-rail quiet zone deepening
    const leftEdge = width * 0.34;
    const leftGrad = ctx.createLinearGradient(0, 0, leftEdge, 0);
    leftGrad.addColorStop(0, 'rgba(1, 6, 16, 0.16)');
    leftGrad.addColorStop(1, 'rgba(1, 6, 16, 0)');
    ctx.fillStyle = leftGrad;
    ctx.fillRect(0, 0, leftEdge, height);

    // 12 sweeping Bezier bathymetric contour curves (reset globalAlpha to avoid double-attenuation)
    ctx.globalAlpha = 1;
    ctx.lineCap = 'round';
    const contourCount = 12;
    for (let i = 0; i < contourCount; i++) {
      const u = i / (contourCount - 1);
      const drift = Math.sin(u * Math.PI) * 0.032;
      const x0 = width * (0.30 + u * 0.14);
      const y0 = height * (0.56 + u * 0.48);
      const x3 = width * 1.04;
      const y3 = height * (0.08 + u * 0.56);
      const cp1x = width * (0.52 + u * 0.08 + drift * 0.6);
      const cp1y = height * (0.54 + u * 0.38 - drift * 0.9);
      const cp2x = width * (0.76 + u * 0.05 - drift * 0.5);
      const cp2y = height * (0.30 + u * 0.44 + drift * 0.7);

      const isMajor = (i + 1) % 4 === 0;
      const peakAlpha = (isMajor ? 0.095 : 0.055) * viewAlpha;
      const strokeGrad = ctx.createLinearGradient(x0, y0, x3, y3);
      strokeGrad.addColorStop(0, 'rgba(142, 204, 238, 0)');
      strokeGrad.addColorStop(0.5, `rgba(142, 204, 238, ${peakAlpha})`);
      strokeGrad.addColorStop(1, 'rgba(142, 204, 238, 0)');

      ctx.strokeStyle = strokeGrad;
      ctx.lineWidth = isMajor ? 1.25 : 1;
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x3, y3);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawFrameContent(motionDt) {
    ctx.clearRect(0, 0, width, height);

    if (layerAlpha.calendar > 0.01) {
      drawCalendarBathymetry(layerAlpha.calendar);
    }

    const beamIntensity = layerAlpha.timer * 1.0 + layerAlpha.speed * 0.22;
    drawSunbeams(time, beamIntensity);

    if (layerAlpha.tasks > 0.01) {
      drawSnellsWindowBackdrop(time, layerAlpha.tasks);
      drawVortexFishSchool(time, layerAlpha.tasks);
    }

    if (layerAlpha.speed > 0.01) {
      drawStarfish(width * 0.12, height * 0.78 + Math.sin(time * 0.5) * 8, Math.min(48, width * 0.045), time * 0.07, layerAlpha.speed * 0.72);
      drawStarfish(width * 0.88, height * 0.80 + Math.sin(time * 0.42 + 1.4) * 10, Math.min(35, width * 0.034), -time * 0.06 + 0.3, layerAlpha.speed * 0.62);
    }

    if (layerAlpha.timer > 0.01) {
      if (motionDt > 0) {
        for (const w of whales) {
          w.driftPhase += motionDt * 0.10;
          const laneCenter = (w.laneMin + w.laneMax) * 0.5;
          const laneRadius = (w.laneMax - w.laneMin) * 0.5;
          w.x = laneCenter + Math.sin(w.driftPhase) * laneRadius;
        }
      }
      for (const whale of whales) drawWhale(whale, time, layerAlpha.timer);
    }

    const particleAlphaFactor = layerAlpha.tasks * 1.0 + layerAlpha.timer * 0.95 + layerAlpha.speed * 0.28;
    if (particleAlphaFactor > 0.01) {
      ctx.save();
      ctx.globalAlpha = particleAlphaFactor;
      updateAndDrawParticles(motionDt, time, layerAlpha.speed > 0.7 ? 0.55 : 1);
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
    if (rafId === null && !document.hidden && !isStaticView(activeView)) {
      lastFrame = performance.now();
      lastRenderTime = 0;
      rafId = requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    rafId = null;
    if (document.hidden || isStaticView(activeView)) return;
    if (activeView === 'tasks' && lastRenderTime > 0 && now - lastRenderTime < TASKS_FRAME_INTERVAL) {
      rafId = requestAnimationFrame(frame);
      return;
    }
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    lastRenderTime = now;
    const motionDt = dt * motionScale;
    time += motionDt;

    const fadeSpeed = 8.0 * dt;
    ['tasks', 'calendar', 'timer', 'speed'].forEach((k) => {
      const target = activeView === k ? 1 : 0;
      layerAlpha[k] += (target - layerAlpha[k]) * Math.min(1, fadeSpeed);
      if (Math.abs(target - layerAlpha[k]) < 0.01) layerAlpha[k] = target;
    });

    drawFrameContent(motionDt);

    if (!document.hidden && !isStaticView(activeView)) {
      rafId = requestAnimationFrame(frame);
    }
  }

  function handleResize() {
    resize();
    if (!document.hidden && isStaticView(activeView)) {
      drawStaticFrame();
    }
  }
  window.addEventListener('resize', handleResize);

  function onReducedMotionChange(event) {
    prefersReducedMotion = !!event.matches;
    motionScale = prefersReducedMotion ? 0.12 : 1;
    if (isStaticView(activeView)) {
      stopLoop();
      snapLayerAlpha(activeView);
      if (!document.hidden) {
        drawStaticFrame();
      }
    } else if (!document.hidden) {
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
    } else if (isStaticView(activeView)) {
      drawStaticFrame();
    } else {
      startLoop();
    }
  });

  if (!document.hidden) {
    if (isStaticView(activeView)) {
      drawStaticFrame();
    } else {
      startLoop();
    }
  }

  window.OceanFX = {
    setView(view, immediate = false) {
      const prevDpr = dpr;
      activeView = view;
      const dprChanged = getTargetDpr(activeView) !== prevDpr;
      if (dprChanged) {
        resize();
      }
      if (immediate || isStaticView(activeView)) {
        snapLayerAlpha(activeView);
      }
      if (isStaticView(activeView)) {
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
  };
})();
