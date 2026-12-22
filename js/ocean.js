/**
 * ocean.js — Ultra-rich 3D-depth procedural deep-ocean canvas backdrop:
 * - Multi-plane parallax depth: overhead surface dome, caustic light ribbons, feathered volumetric sunbeams,
 *   far/mid/near reef ridges, glowing micro-bubbles & drifting depth-of-field bokeh plankton
 * - Tasks view fallback: fixed jellyfish silhouettes; the WebGL scene supplies
 *   the animated multi-part 3D jellyfish when WebGL is available
 * - Timer view: TWO majestic articulated swimming whales (1 BIG + 1 SMALL calf) with rim lighting & bubbles
 * - Speed view: calm, minimal ambient blue stillness (fast.com-inspired)
 */
(function () {
  // The locally bundled WebGL scene replaces this Canvas2D renderer when it
  // initializes successfully. Keep this renderer as the graceful fallback.
  if (window.Abyssal3D && window.Abyssal3D.active) return;
  const canvas = document.getElementById('oceanCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  let width = 0;
  let height = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let activeView = document.body.dataset.view || 'tasks';
  let time = 0;
  let lastFrame = performance.now();
  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const motionScale = prefersReducedMotion ? 0.12 : 1;
  let rafId = null;

  // View crossfade opacities
  const layerAlpha = {
    tasks: activeView === 'tasks' ? 1 : 0,
    timer: activeView === 'timer' ? 1 : 0,
    speed: activeView === 'speed' ? 1 : 0,
  };

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  // Feathered volumetric god-rays
  const rays = [
    { offset: -0.28, width: 0.14, speed: 0.19, phase: 0.3, alpha: 0.14 },
    { offset: -0.14, width: 0.18, speed: 0.16, phase: 1.5, alpha: 0.19 },
    { offset: 0.00,  width: 0.24, speed: 0.13, phase: 2.8, alpha: 0.24 },
    { offset: 0.13,  width: 0.16, speed: 0.22, phase: 4.0, alpha: 0.18 },
    { offset: 0.27,  width: 0.13, speed: 0.17, phase: 5.3, alpha: 0.12 },
  ];

  // Layered particles: rising glass bubbles + tiny distant marine snow + soft near bokeh orbs
  const particles = Array.from({ length: 105 }, (_, i) => {
    const kind = i < 28 ? 'bubble' : i < 40 ? 'bokeh' : 'snow';
    return {
      kind,
      x: Math.random(),
      y: Math.random(),
      r: kind === 'bokeh' ? 6 + Math.random() * 14 : kind === 'bubble' ? 1.8 + Math.random() * 3.4 : 0.7 + Math.random() * 1.5,
      speedY: kind === 'bubble' ? 0.02 + Math.random() * 0.032 : kind === 'bokeh' ? 0.006 + Math.random() * 0.009 : 0.004 + Math.random() * 0.01,
      driftX: (Math.random() - 0.5) * 0.009,
      phase: Math.random() * Math.PI * 2,
      depth: kind === 'bokeh' ? 0.9 + Math.random() * 0.35 : 0.2 + Math.random() * 0.85,
      alpha: kind === 'bokeh' ? 0.045 + Math.random() * 0.055 : kind === 'bubble' ? 0.25 + Math.random() * 0.3 : 0.16 + Math.random() * 0.38,
    };
  });

  // 4 static 3D bioluminescent jellyfish across real depth planes
  const jellies = [
    {
      // Bright foreground jellyfish, with smaller, softer forms behind it.
      baseX: 0.82, baseY: 0.32, size: 106, phase: 0.2, depth: 0.95, alpha: 0.98, tilt: -0.12,
      hueShift: 0, tentacles: 17,
    },
    {
      // Medium midground-left jellyfish
      baseX: 0.12, baseY: 0.42, size: 58, phase: 1.9, depth: 0.78, alpha: 0.74, tilt: 0.16,
      hueShift: 8, tentacles: 11,
    },
    {
      // Mid-lower left floating jellyfish
      baseX: 0.18, baseY: 0.76, size: 44, phase: 3.4, depth: 0.62, alpha: 0.56, tilt: 0.10,
      hueShift: -6, tentacles: 8,
    },
    {
      // Smaller deep-background jellyfish near bottom-right for 3D depth separation
      baseX: 0.88, baseY: 0.72, size: 36, phase: 4.8, depth: 0.45, alpha: 0.44, tilt: -0.10,
      hueShift: 12, tentacles: 7,
    },
  ];

  // TWO swimming whales for Timer & Stopwatch view:
  // 1) BIG adult humpback whale
  // 2) SMALL calf whale
  const whales = [
    {
      name: 'big',
      // Keep the adult in a slow left-side lane so it frames, rather than
      // crossing, the timer card.
      x: 0.18,
      laneMin: 0.12,
      laneMax: 0.24,
      y: 0.47,
      scale: 1.08,
      dir: 1,
      speed: 0.013,
      phase: 0.0,
      tailFreq: 1.12,
      bobAmp: 10,
      bobFreq: 0.35,
      alpha: 0.78,
      depth: 0.46,
      angleBias: -0.045,
      bubbles: [],
    },
    {
      name: 'small',
      // The calf holds a higher, more distant lane on the opposite side.
      x: 0.83,
      laneMin: 0.76,
      laneMax: 0.91,
      y: 0.34,
      scale: 0.72,
      dir: 1,
      speed: 0.015,
      phase: 1.9,
      tailFreq: 1.52,
      bobAmp: 8,
      bobFreq: 0.50,
      alpha: 0.62,
      depth: 0.30,
      angleBias: -0.035,
      bubbles: [],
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

  function getJellyfishPosition(j) {
    return {
      x: width * j.baseX,
      y: height * j.baseY,
      size: j.size * (width < 720 ? 0.64 : 1),
    };
  }

  /**
   * Renders a rich, volumetric 3D bioluminescent jellyfish with:
   * - multi-layer glowing halo
   * - long gossamer trailing tentacles
   * - ruffled translucent ribbon oral arms
   * - sculpted radial-ribbed 3D bell with a glowing inner core
   * - layered, shimmering oral arms and tentacles
   * - specular glass highlights and bioluminescent glints
   */
  function drawJellyfish3D(j, viewAlpha) {
    if (viewAlpha <= 0.01) return;

    const { x, y, size: s } = getJellyfishPosition(j);
    const bellW = s * 0.96;
    const bellH = s * 0.72;
    const glow = 1;
    const hue = 188 + (j.hueShift || 0);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(j.tilt);
    ctx.globalAlpha = Math.min(1, j.alpha * viewAlpha);

    // 1. Deep 3D bioluminescent aura halo
    const halo = ctx.createRadialGradient(0, -bellH * 0.12, s * 0.08, 0, bellH * 0.12, s * 1.85);
    halo.addColorStop(0, `hsla(${hue}, 96%, 67%, ${Math.min(0.62, 0.34 * glow)})`);
    halo.addColorStop(0.34, `hsla(${hue + 18}, 100%, 50%, ${Math.min(0.4, 0.2 * glow)})`);
    halo.addColorStop(0.72, `rgba(23, 75, 235, ${0.08 * glow})`);
    halo.addColorStop(1, 'rgba(2, 12, 32, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, s * 2.05, 0, Math.PI * 2);
    ctx.fill();

    // 2. Back trailing gossamer tentacles (drawn behind oral arms for true 3D depth)
    ctx.lineCap = 'round';
    const tCount = j.tentacles;
    for (let i = 0; i < tCount; i++) {
      const ratio = tCount > 1 ? i / (tCount - 1) - 0.5 : 0;
      const anchorX = ratio * bellW * 1.32;
      const length = s * (2.25 + ((i * 37) % 5) * 0.32);

      ctx.beginPath();
      ctx.moveTo(anchorX, bellH * 0.06);
      const segs = 9;
      let endX = anchorX;
      let endY = bellH * 0.14;
      for (let k = 1; k <= segs; k++) {
        const f = k / segs;
        const curve =
          Math.sin(i * 0.72 + f * 4.4 + j.phase) * (7 + f * 22) +
          Math.cos(-f * 2.6 + i) * (5 * f);
        endX = anchorX + curve + ratio * 20 * f;
        endY = bellH * 0.06 + length * f;
        ctx.lineTo(endX, endY);
      }

      const tGrad = ctx.createLinearGradient(anchorX, bellH * 0.06, endX, endY);
      const bright = i % 2 === 0;
      tGrad.addColorStop(0, `rgba(190, 248, 255, ${bright ? 0.52 * glow : 0.34 * glow})`);
      tGrad.addColorStop(0.48, `rgba(42, 194, 255, ${bright ? 0.3 * glow : 0.2 * glow})`);
      tGrad.addColorStop(1, 'rgba(22, 111, 255, 0)');
      ctx.strokeStyle = tGrad;
      ctx.lineWidth = bright ? 0.82 : 0.5;
      ctx.shadowColor = 'rgba(45, 196, 255, 0.65)';
      ctx.shadowBlur = bright ? 7 : 4;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Tiny bioluminescent sparkle node along outer tentacles
      if (bright && i % 4 === 0) {
        const sparkAlpha = 0.35;
        ctx.fillStyle = `rgba(224, 242, 254, ${sparkAlpha})`;
        ctx.beginPath();
        ctx.arc(anchorX + Math.sin(i) * 10, bellH * 0.06 + length * 0.58, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Layered, frilled oral arms: broad translucent folds beneath the bell.
    for (let a = 0; a < 4; a++) {
      const offset = (a - 1.5) * s * 0.12;
      const armLen = s * (2.2 + ((a + 1) % 3) * 0.2);
      const baseWidth = s * (0.105 + (a % 2) * 0.018);
      const left = [];
      const right = [];
      const center = [];
      const steps = 30;

      for (let k = 0; k <= steps; k++) {
        const f = k / steps;
        const sway = Math.sin(a * 1.55 + f * 4.2 + j.phase) * s * 0.12 * f;
        const centerX = offset + sway + Math.sin(f * 3.2 + a) * s * 0.035 * f;
        const centerY = bellH * 0.06 + armLen * f;
        const ruffle = 0.22 + 0.78 * (0.5 + 0.5 * Math.sin(f * 24 + a * 2.4 + j.phase));
        const halfWidth = baseWidth * ruffle * (0.24 + 0.76 * (1 - f));
        left.push([centerX - halfWidth, centerY]);
        right.push([centerX + halfWidth, centerY]);
        center.push([centerX, centerY]);
      }

      const armGrad = ctx.createLinearGradient(offset - baseWidth, bellH * 0.05, offset + baseWidth, armLen);
      armGrad.addColorStop(0, `rgba(190, 250, 255, ${Math.min(0.68, 0.42 * glow)})`);
      armGrad.addColorStop(0.34, `rgba(68, 200, 255, ${Math.min(0.5, 0.32 * glow)})`);
      armGrad.addColorStop(0.72, `rgba(22, 111, 255, ${0.22 * glow})`);
      armGrad.addColorStop(1, 'rgba(14, 63, 185, 0)');

      ctx.shadowColor = 'rgba(32, 165, 255, 0.72)';
      ctx.shadowBlur = 12;
      ctx.fillStyle = armGrad;
      ctx.beginPath();
      ctx.moveTo(left[0][0], left[0][1]);
      for (let k = 1; k < left.length; k++) ctx.lineTo(left[k][0], left[k][1]);
      for (let k = right.length - 1; k >= 0; k--) ctx.lineTo(right[k][0], right[k][1]);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = `rgba(157, 238, 255, ${0.24 * glow})`;
      ctx.lineWidth = Math.max(0.7, s * 0.009);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(center[0][0], center[0][1]);
      for (let k = 1; k < center.length; k++) ctx.lineTo(center[k][0], center[k][1]);
      ctx.strokeStyle = `rgba(210, 250, 255, ${0.34 * glow})`;
      ctx.lineWidth = Math.max(0.8, s * 0.012);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // 4. Soft cyan-lit rim underneath the smooth translucent bell.
    const bowlGrad = ctx.createRadialGradient(0, bellH * 0.02, bellW * 0.12, 0, bellH * 0.1, bellW);
    bowlGrad.addColorStop(0, `hsla(${hue - 3}, 98%, 71%, ${Math.min(0.6, 0.36 * glow)})`);
    bowlGrad.addColorStop(0.62, `hsla(${hue + 23}, 90%, 45%, 0.28)`);
    bowlGrad.addColorStop(1, 'rgba(3, 22, 58, 0.14)');
    ctx.fillStyle = bowlGrad;
    ctx.beginPath();
    ctx.ellipse(0, bellH * 0.04, bellW * 0.94, bellH * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();

    // 5. Inner glowing 3D core / clover rings (seen through the translucent dome!)
    const coreGrad = ctx.createRadialGradient(-bellW * 0.08, -bellH * 0.2, 2, 0, -bellH * 0.16, bellW * 0.58);
    coreGrad.addColorStop(0, `hsla(${hue - 4}, 100%, 91%, ${Math.min(0.94, 0.72 * glow)})`);
    coreGrad.addColorStop(0.36, `hsla(${hue}, 100%, 63%, ${Math.min(0.68, 0.4 * glow)})`);
    coreGrad.addColorStop(0.76, 'rgba(0, 115, 255, 0.16)');
    coreGrad.addColorStop(1, 'rgba(14, 165, 233, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.ellipse(0, -bellH * 0.16, bellW * 0.48, bellH * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Translucent inner lobes hint through the blue glass without cluttering the bell.
    ctx.strokeStyle = `rgba(179, 246, 255, ${Math.min(0.46, 0.25 * glow)})`;
    ctx.lineWidth = Math.max(0.8, s * 0.012);
    for (let g = -1; g <= 1; g++) {
      ctx.beginPath();
      ctx.ellipse(g * bellW * 0.17, -bellH * 0.13, bellW * 0.1, bellH * 0.2, g * 0.12, Math.PI * 1.08, Math.PI * 1.92);
      ctx.stroke();
    }

    // 6. Outer sculpted translucent 3D glass bell dome
    const bellGrad = ctx.createRadialGradient(
      -bellW * 0.22, -bellH * 0.56, bellW * 0.03,
      0, -bellH * 0.24, bellW * 1.18
    );
    bellGrad.addColorStop(0, `hsla(${hue - 5}, 100%, 91%, ${Math.min(0.98, 0.9 * glow)})`);
    bellGrad.addColorStop(0.18, `hsla(${hue}, 100%, 65%, ${Math.min(0.92, 0.76 * glow)})`);
    bellGrad.addColorStop(0.46, `hsla(${hue + 19}, 100%, 50%, ${0.62 * glow})`);
    bellGrad.addColorStop(0.76, `hsla(${hue + 29}, 83%, 47%, ${0.38 * glow})`);
    bellGrad.addColorStop(1, 'rgba(3, 18, 70, 0.2)');

    ctx.beginPath();
    ctx.moveTo(-bellW, bellH * 0.04);
    ctx.bezierCurveTo(-bellW * 0.98, -bellH * 1.08, bellW * 0.98, -bellH * 1.08, bellW, bellH * 0.04);
    ctx.quadraticCurveTo(0, bellH * 0.16, -bellW, bellH * 0.04);
    ctx.closePath();
    ctx.fillStyle = bellGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();
    const crownGlow = ctx.createRadialGradient(-bellW * 0.18, -bellH * 0.62, 1, -bellW * 0.16, -bellH * 0.42, bellW * 0.92);
    crownGlow.addColorStop(0, `rgba(197, 250, 255, ${Math.min(0.58, 0.38 * glow)})`);
    crownGlow.addColorStop(0.42, `rgba(39, 197, 255, ${Math.min(0.34, 0.2 * glow)})`);
    crownGlow.addColorStop(1, 'rgba(0, 80, 255, 0)');
    ctx.fillStyle = crownGlow;
    ctx.fillRect(-bellW, -bellH * 1.2, bellW * 2, bellH * 1.4);

    // Fine fan-shaped radial ribs give the bell a visible glass-dome structure.
    ctx.lineCap = 'round';
    for (let rib = -9; rib <= 9; rib++) {
      const spread = rib / 9;
      ctx.strokeStyle = rib % 3 === 0
        ? `rgba(180, 248, 255, ${0.3 * glow})`
        : `rgba(45, 170, 255, ${0.25 * glow})`;
      ctx.lineWidth = rib % 3 === 0 ? 1.15 : 0.72;
      ctx.beginPath();
      ctx.moveTo(0, -bellH * 0.94);
      ctx.bezierCurveTo(
        spread * bellW * 0.16, -bellH * 0.72,
        spread * bellW * 0.52, -bellH * 0.18,
        spread * bellW * 0.98, bellH * 0.035
      );
      ctx.stroke();
    }

    ctx.strokeStyle = `rgba(153, 241, 255, ${0.16 * glow})`;
    ctx.lineWidth = Math.max(1, s * 0.035);
    ctx.beginPath();
    ctx.ellipse(0, -bellH * 0.35, bellW * 0.72, bellH * 0.26, 0, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.8, s * 0.012);
    ctx.beginPath();
    ctx.ellipse(0, -bellH * 0.54, bellW * 0.48, bellH * 0.17, 0, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    ctx.strokeStyle = `rgba(164, 248, 255, ${0.42 * glow})`;
    ctx.lineWidth = Math.max(1, s * 0.022);
    ctx.beginPath();
    ctx.ellipse(0, bellH * 0.035, bellW * 0.98, bellH * 0.115, 0, 0, Math.PI);
    ctx.stroke();
    ctx.restore();

    // Outer luminous rim and a soft specular highlight across the upper-left crown.
    ctx.beginPath();
    ctx.moveTo(-bellW, bellH * 0.04);
    ctx.bezierCurveTo(-bellW * 0.98, -bellH * 1.08, bellW * 0.98, -bellH * 1.08, bellW, bellH * 0.04);
    ctx.quadraticCurveTo(0, bellH * 0.16, -bellW, bellH * 0.04);
    ctx.closePath();
    ctx.strokeStyle = `rgba(164, 244, 255, ${Math.min(0.9, 0.64 * glow)})`;
    ctx.lineWidth = Math.max(1.2, s * 0.018);
    ctx.shadowColor = 'rgba(47, 199, 255, 0.8)';
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;

    const specGrad = ctx.createLinearGradient(-bellW * 0.6, -bellH * 0.72, bellW * 0.1, -bellH * 0.18);
    specGrad.addColorStop(0, `rgba(255, 255, 255, ${Math.min(0.72, 0.46 * glow)})`);
    specGrad.addColorStop(1, 'rgba(150, 239, 255, 0)');
    ctx.fillStyle = specGrad;
    ctx.beginPath();
    ctx.ellipse(-bellW * 0.28, -bellH * 0.42, bellW * 0.36, bellH * 0.17, -0.45, 0, Math.PI * 2);
    ctx.fill();

    // Scattered specular plankton glints make the translucent bell feel wet and glassy.
    ctx.shadowColor = 'rgba(86, 224, 255, 0.95)';
    for (let i = 0; i < 16 + Math.round(j.depth * 10); i++) {
      const spread = Math.sin(i * 12.9898 + j.phase * 2.3);
      const band = (i * 0.61803398875) % 1;
      const shimmer = 0.28 + 0.72 * (0.5 + 0.5 * Math.sin(i * 3.1 + j.phase));
      const px = spread * bellW * 0.9 + Math.sin(i) * 2.4;
      const py = -bellH * (0.78 - band * 0.54);
      const radius = 0.55 + (i % 4) * 0.38;
      ctx.globalAlpha = Math.min(1, j.alpha * viewAlpha * shimmer);
      ctx.fillStyle = `rgba(218, 250, 255, ${0.42 + shimmer * 0.48})`;
      ctx.shadowBlur = 4 + shimmer * 7;
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();

      if (i % 6 === 0) {
        ctx.strokeStyle = `rgba(176, 244, 255, ${0.35 + shimmer * 0.5})`;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        ctx.moveTo(px - radius * 2.4, py);
        ctx.lineTo(px + radius * 2.4, py);
        ctx.moveTo(px, py - radius * 2.4);
        ctx.lineTo(px, py + radius * 2.4);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = Math.min(1, j.alpha * viewAlpha);
    ctx.shadowBlur = 0;

    ctx.restore();
  }

  function drawReefSilhouettes(viewAlpha) {
    if (viewAlpha <= 0.01) return;
    ctx.save();

    // Far parallax ridge
    ctx.globalAlpha = viewAlpha * 0.56;
    const gFar = ctx.createLinearGradient(0, height * 0.70, 0, height);
    gFar.addColorStop(0, 'rgba(12, 48, 108, 0.45)');
    gFar.addColorStop(1, 'rgba(1, 8, 22, 0.96)');
    ctx.fillStyle = gFar;
    ctx.beginPath();
    ctx.moveTo(-40, height + 10);
    ctx.lineTo(-40, height * 0.78);
    ctx.bezierCurveTo(
      width * 0.16, height * 0.68,
      width * 0.32, height * 0.82,
      width * 0.52, height * 0.84
    );
    ctx.bezierCurveTo(
      width * 0.72, height * 0.86,
      width * 0.84, height * 0.70,
      width + 40, height * 0.76
    );
    ctx.lineTo(width + 40, height + 10);
    ctx.closePath();
    ctx.fill();

    // Near foreground ridge (moves faster for crisp 3D depth parallax!)
    ctx.globalAlpha = viewAlpha * 0.86;
    const gNear = ctx.createLinearGradient(0, height * 0.76, 0, height);
    gNear.addColorStop(0, 'rgba(7, 32, 74, 0.62)');
    gNear.addColorStop(1, 'rgba(1, 6, 18, 0.99)');
    ctx.fillStyle = gNear;
    ctx.beginPath();
    ctx.moveTo(-60, height + 10);
    ctx.lineTo(-60, height * 0.84);
    ctx.bezierCurveTo(
      width * 0.12, height * 0.76,
      width * 0.28, height * 0.92,
      width * 0.45, height * 0.94
    );
    ctx.bezierCurveTo(
      width * 0.64, height * 0.95,
      width * 0.78, height * 0.80,
      width + 60, height * 0.82
    );
    ctx.lineTo(width + 60, height + 10);
    ctx.closePath();
    ctx.fill();

    // Cyan rim highlight along near reef silhouette
    const rimGrad = ctx.createLinearGradient(0, height * 0.78, width, height * 0.84);
    rimGrad.addColorStop(0, 'rgba(56, 189, 248, 0.26)');
    rimGrad.addColorStop(0.5, 'rgba(56, 189, 248, 0.06)');
    rimGrad.addColorStop(1, 'rgba(125, 211, 252, 0.28)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.restore();
  }

  function drawBottomFlora(viewAlpha, t) {
    if (viewAlpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = viewAlpha;

    // Keep the center quiet so the task interface stays legible. A few large,
    // differently shaped plants frame the lower corners like a real reef.
    const clusters = [
      { x: 0.018, h: 0.28, type: 'kelp', phase: 0.1, scale: 1.05 },
      { x: 0.082, h: 0.19, type: 'fan', phase: 1.7, scale: 0.86 },
      { x: 0.155, h: 0.13, type: 'anemone', phase: 2.2, scale: 0.74 },
      { x: 0.845, h: 0.14, type: 'anemone', phase: 0.8, scale: 0.78 },
      { x: 0.918, h: 0.21, type: 'fan', phase: 2.8, scale: 0.88 },
      { x: 0.982, h: 0.31, type: 'kelp', phase: 1.2, scale: 1.12 },
    ];
    const mobileScale = width < 700 ? 0.68 : 1;

    for (const plant of clusters) {
      const tall = height * plant.h;
      const x = plant.x * width;
      const sway = Math.sin(t * 0.34 + plant.phase) * 12 * plant.scale * mobileScale;
      const side = plant.x < 0.5 ? 1 : -1;
      ctx.save();
      ctx.translate(x, height + 5);
      ctx.scale(mobileScale, mobileScale);
      ctx.lineCap = 'round';

      if (plant.type === 'kelp') {
        // Broad ribbon blades with a darker center and a fine lit edge.
        for (let blade = 0; blade < 3; blade++) {
          const offset = (blade - 1) * 11 * plant.scale;
          const bladeHeight = tall * (0.68 + blade * 0.11);
          const bend = sway * (0.72 + blade * 0.15) + offset * 0.35;
          const phase = plant.phase + blade * 1.9;
          const bendAt = (f) => bend * f + Math.sin(t * 0.3 + phase + f * 2.1) * 7 * f;
          const bladeGrad = ctx.createLinearGradient(offset - 12, 0, offset + 24, -bladeHeight);
          bladeGrad.addColorStop(0, 'rgba(3, 39, 74, 0.72)');
          bladeGrad.addColorStop(0.42, 'rgba(8, 94, 130, 0.62)');
          bladeGrad.addColorStop(0.82, 'rgba(35, 172, 196, 0.58)');
          bladeGrad.addColorStop(1, 'rgba(155, 242, 239, 0.11)');
          ctx.beginPath();
          ctx.moveTo(offset, 0);
          ctx.bezierCurveTo(offset + bend * 0.1, -bladeHeight * 0.34, offset + bend * 0.88, -bladeHeight * 0.66, offset + bend, -bladeHeight);
          ctx.bezierCurveTo(offset + bend + side * 12, -bladeHeight * 0.68, offset + bend * 0.2 + side * 8, -bladeHeight * 0.3, offset + 9, 0);
          ctx.closePath();
          ctx.fillStyle = bladeGrad;
          ctx.shadowColor = 'rgba(42, 208, 220, 0.18)';
          ctx.shadowBlur = 14;
          ctx.fill();
          ctx.shadowBlur = 0;

          ctx.beginPath();
          ctx.moveTo(offset + 3, -2);
          ctx.bezierCurveTo(offset + bend * 0.18, -bladeHeight * 0.38, offset + bend * 0.72, -bladeHeight * 0.68, offset + bend, -bladeHeight * 0.94);
          ctx.strokeStyle = 'rgba(132, 238, 238, 0.34)';
          ctx.lineWidth = 1.05;
          ctx.stroke();

          // Sparse side veins catch the simulated surface light.
          for (let vein = 1; vein <= 3; vein++) {
            const f = vein * 0.19;
            const y = -bladeHeight * f;
            const cx = offset + bendAt(f);
            ctx.beginPath();
            ctx.moveTo(cx, y);
            ctx.quadraticCurveTo(cx + side * 8, y - 5, cx + side * (14 + blade * 2), y - 3);
            ctx.strokeStyle = 'rgba(125, 221, 232, 0.13)';
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      } else if (plant.type === 'fan') {
        // Gorgonian fan coral: raised base, radial branches, and a fine mesh.
        const coralH = tall * 0.82;
        const coralW = Math.max(30, Math.min(72, width * 0.052)) * plant.scale;
        const baseY = -coralH * 0.08;
        const topY = -coralH;
        const coralGlow = ctx.createLinearGradient(0, topY, 0, 0);
        coralGlow.addColorStop(0, 'rgba(119, 229, 232, 0.44)');
        coralGlow.addColorStop(0.5, 'rgba(34, 153, 183, 0.42)');
        coralGlow.addColorStop(1, 'rgba(6, 48, 91, 0.82)');

        // Arc-shaped outer branches form the recognisable fan silhouette.
        for (let branch = 0; branch <= 10; branch++) {
          const u = branch / 10 - 0.5;
          const tipX = side * coralW * u;
          const tipY = topY + Math.abs(u) * coralH * 0.18;
          ctx.beginPath();
          ctx.moveTo(0, baseY);
          ctx.bezierCurveTo(tipX * 0.1, -coralH * 0.34, tipX * 0.72, tipY + coralH * 0.12, tipX, tipY);
          ctx.strokeStyle = branch % 2 ? coralGlow : 'rgba(128, 232, 232, 0.44)';
          ctx.lineWidth = branch === 5 ? 2 : 1.15;
          ctx.stroke();
        }
        for (let rib = -4; rib <= 4; rib++) {
          const u = rib / 5;
          ctx.beginPath();
          ctx.moveTo(0, -coralH * 0.24);
          ctx.quadraticCurveTo(u * coralW * 0.46, -coralH * 0.56, u * coralW * 0.88, topY + Math.abs(u) * coralH * 0.18);
          ctx.strokeStyle = 'rgba(97, 202, 216, 0.18)';
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.ellipse(0, baseY + 2, coralW * 0.34, coralH * 0.1, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(4, 29, 67, 0.86)';
        ctx.fill();
      } else {
        // Small anemone cushions with independently swaying, glowing tips.
        const domeW = Math.max(22, Math.min(42, width * 0.032)) * plant.scale;
        const domeH = tall * 0.33;
        const domeY = -domeH * 0.24;
        const dome = ctx.createRadialGradient(-domeW * 0.22, domeY - domeH * 0.5, 2, 0, domeY, domeW * 1.5);
        dome.addColorStop(0, 'rgba(104, 218, 227, 0.44)');
        dome.addColorStop(0.55, 'rgba(18, 113, 155, 0.62)');
        dome.addColorStop(1, 'rgba(3, 31, 70, 0.94)');
        ctx.beginPath();
        ctx.ellipse(0, domeY, domeW, domeH, 0, Math.PI, 0);
        ctx.lineTo(domeW, domeH * 0.4);
        ctx.quadraticCurveTo(0, domeH * 0.8, -domeW, domeH * 0.4);
        ctx.closePath();
        ctx.fillStyle = dome;
        ctx.fill();

        for (let tentacle = 0; tentacle < 17; tentacle++) {
          const u = tentacle / 16 - 0.5;
          const startX = u * domeW * 1.65;
          const wave = Math.sin(t * 0.6 + plant.phase + tentacle * 0.65) * 5;
          const length = tall * (0.38 + (tentacle % 4) * 0.035);
          const endX = startX + wave + u * 12;
          const endY = domeY - length;
          ctx.beginPath();
          ctx.moveTo(startX, domeY - domeH * 0.12);
          ctx.bezierCurveTo(startX + wave * 0.16, domeY - length * 0.42, endX - wave * 0.2, endY + length * 0.14, endX, endY);
          ctx.strokeStyle = tentacle % 3 === 0 ? 'rgba(112, 232, 235, 0.40)' : 'rgba(50, 167, 197, 0.27)';
          ctx.lineWidth = tentacle % 4 === 0 ? 1.35 : 0.8;
          ctx.stroke();
          if (tentacle % 3 === 0) {
            ctx.beginPath();
            ctx.arc(endX, endY, 1.5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(169, 246, 239, 0.52)';
            ctx.fill();
          }
        }
      }
      ctx.restore();
    }

    // Reef-polyp silhouettes anchor the scene and catch only a trace of light.
    for (const sideIndex of [0, 1]) {
      const x = sideIndex ? width * 0.94 : width * 0.06;
      const y = height * 0.965;
      const direction = sideIndex ? -1 : 1;
      for (let polyp = 0; polyp < 5; polyp++) {
        const bx = x + direction * (polyp - 2) * 7;
        const rise = height * (0.036 + (polyp % 3) * 0.014);
        ctx.beginPath();
        ctx.moveTo(bx, y);
        ctx.bezierCurveTo(bx + direction * 4, y - rise * 0.42, bx - direction * 2, y - rise * 0.72, bx + direction * 3, y - rise);
        ctx.strokeStyle = 'rgba(51, 164, 187, 0.25)';
        ctx.lineWidth = 2.3;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(bx + direction * 3, y - rise, 1.8, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(139, 230, 226, 0.3)';
        ctx.fill();
      }
    }
    ctx.restore();
  }
  function drawStarfish(cx,cy,radius,rotation,alpha){
    ctx.save();ctx.translate(cx,cy);ctx.rotate(rotation);ctx.globalAlpha=alpha;const g=ctx.createRadialGradient(-radius*.22,-radius*.3,2,0,0,radius*1.1);g.addColorStop(0,'rgba(125,211,252,.98)');g.addColorStop(.52,'rgba(37,124,190,.95)');g.addColorStop(1,'rgba(5,39,86,.98)');ctx.shadowColor='rgba(56,189,248,.38)';ctx.shadowBlur=22;ctx.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2===0?radius:radius*.43,x=Math.cos(a)*r,y=Math.sin(a)*r;if(!i)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.closePath();ctx.fillStyle=g;ctx.fill();ctx.shadowBlur=0;ctx.strokeStyle='rgba(186,230,253,.48)';ctx.lineWidth=1.2;ctx.stroke();
    for(let arm=0;arm<5;arm++){const a=-Math.PI/2+arm*Math.PI*2/5;ctx.save();ctx.rotate(a);ctx.strokeStyle='rgba(224,242,254,.24)';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(0,-radius*.15);ctx.quadraticCurveTo(-radius*.06,-radius*.55,0,-radius*.86);ctx.stroke();for(let k=0;k<3;k++){ctx.beginPath();ctx.arc(Math.sin(k*5+arm)*radius*.08,-radius*(.35+k*.14),1.4,0,Math.PI*2);ctx.fillStyle='rgba(224,242,254,.48)';ctx.fill();}ctx.restore();}ctx.restore();
  }
  function drawWhale(w, t, viewAlpha) {
    if (viewAlpha <= 0.01) return;

    // Reflect gently at the edge of each composition lane. This keeps both
    // silhouettes visible while leaving the center open for the timer UI.
    if (w.x < w.laneMin) {
      w.x = w.laneMin;
      w.dir = 1;
    } else if (w.x > w.laneMax) {
      w.x = w.laneMax;
      w.dir = -1;
    }

    const baseScale = Math.min(width, height * 1.25) / 5.2;
    const mobileScale = width < 640 ? 0.98 : 1;
    const L = Math.max(86, baseScale * w.scale * mobileScale);
    const H = L * 0.285;

    const cx = w.x * width;
    const cy = w.y * height + Math.sin(t * w.bobFreq + w.phase) * w.bobAmp;

    const tailSwing = Math.sin(t * w.tailFreq + w.phase);
    const tailSwingLag = Math.sin(t * w.tailFreq + w.phase - 0.85);
    const flipAngle = Math.sin(t * w.tailFreq * 0.52 + w.phase + 0.5) * 0.14;
    const bodyTilt = w.angleBias + Math.cos(t * w.bobFreq + w.phase) * 0.035;

    if (viewAlpha > 0.25 && Math.random() < (w.name === 'big' ? 0.14 : 0.09)) {
      const emitX = cx - w.dir * (L * 0.48);
      const emitY = cy + (Math.random() - 0.5) * H * 0.7;
      w.bubbles.push({
        x: emitX,
        y: emitY,
        r: (1 + Math.random() * 2.2) * (w.name === 'big' ? 1 : 0.72),
        vy: 14 + Math.random() * 18,
        vx: (Math.random() - 0.5) * 8 - w.dir * 6,
        life: 1,
        decay: 0.22 + Math.random() * 0.18,
      });
    }

    ctx.save();
    for (let i = w.bubbles.length - 1; i >= 0; i--) {
      const b = w.bubbles[i];
      b.y -= b.vy * 0.016;
      b.x += b.vx * 0.016;
      b.life -= b.decay * 0.016;
      if (b.life <= 0) {
        w.bubbles.splice(i, 1);
        continue;
      }
      ctx.strokeStyle = `rgba(186, 230, 253, ${b.life * 0.46 * viewAlpha})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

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
    ctx.fillStyle = 'rgba(7, 35, 78, 0.72)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-L * 0.05, H * 0.48, -L * 0.20, H * 0.86, -L * 0.31, H * 0.92);
    ctx.bezierCurveTo(-L * 0.22, H * 0.60, -L * 0.12, H * 0.26, -L * 0.07, -H * 0.06);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    const aura = ctx.createRadialGradient(0, -H * 0.2, L * 0.08, 0, 0, L * 0.72);
    aura.addColorStop(0, 'rgba(56, 189, 248, 0.18)');
    aura.addColorStop(1, 'rgba(2, 12, 32, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.ellipse(0, 0, L * 0.72, H * 2.1, 0, 0, Math.PI * 2);
    ctx.fill();

    const bodyGrad = ctx.createLinearGradient(0, -H * 0.95, 0, H * 0.95);
    if (w.name === 'big') {
      bodyGrad.addColorStop(0, 'rgba(125, 211, 252, 0.86)');
      bodyGrad.addColorStop(0.24, 'rgba(18, 78, 156, 0.94)');
      bodyGrad.addColorStop(0.68, 'rgba(6, 32, 78, 0.96)');
      bodyGrad.addColorStop(1, 'rgba(96, 165, 250, 0.68)');
    } else {
      bodyGrad.addColorStop(0, 'rgba(186, 230, 253, 0.92)');
      bodyGrad.addColorStop(0.28, 'rgba(24, 96, 186, 0.92)');
      bodyGrad.addColorStop(0.70, 'rgba(10, 46, 108, 0.94)');
      bodyGrad.addColorStop(1, 'rgba(125, 211, 252, 0.72)');
    }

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

    // A broad, low-contrast shoulder sheen gives the body a glassy volume
    // without turning it into a bright sticker over the timer controls.
    const shoulderGlow = ctx.createRadialGradient(L * 0.18, -H * 0.22, 1, L * 0.18, -H * 0.22, L * 0.37);
    shoulderGlow.addColorStop(0, w.name === 'big' ? 'rgba(165, 231, 255, 0.20)' : 'rgba(210, 244, 255, 0.22)');
    shoulderGlow.addColorStop(0.48, 'rgba(63, 167, 224, 0.10)');
    shoulderGlow.addColorStop(1, 'rgba(20, 80, 145, 0)');
    ctx.fillStyle = shoulderGlow;
    ctx.beginPath();
    ctx.ellipse(L * 0.16, -H * 0.20, L * 0.31, H * 0.43, -0.10, 0, Math.PI * 2);
    ctx.fill();

    // Fine caustic glints follow the arched back and subtly reveal the
    // humpback's shoulder ridges as it rolls through the water.
    ctx.save();
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(137, 224, 255, 0.28)';
    ctx.shadowBlur = w.name === 'big' ? 9 : 6;
    ctx.beginPath();
    ctx.moveTo(L * 0.43, -H * 0.06);
    ctx.bezierCurveTo(L * 0.35, -H * 0.34, L * 0.18, -H * 0.50, L * 0.02, -H * 0.48 + yMid);
    ctx.bezierCurveTo(-L * 0.08, -H * 0.46 + yMid, -L * 0.16, -H * 0.39 + yMid, -L * 0.23, -H * 0.40 + yMid);
    ctx.strokeStyle = w.name === 'big' ? 'rgba(205, 245, 255, 0.25)' : 'rgba(224, 249, 255, 0.34)';
    ctx.lineWidth = w.name === 'big' ? 1.6 : 1.1;
    ctx.stroke();
    ctx.shadowBlur = 0;

    for (let ridge = 0; ridge < 4; ridge++) {
      const rx = L * (0.17 + ridge * 0.052);
      const ry = -H * (0.425 - ridge * 0.012);
      ctx.beginPath();
      ctx.ellipse(rx, ry, L * 0.017, H * 0.035, -0.22, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(205, 244, 255, ${w.name === 'big' ? 0.12 : 0.17})`;
      ctx.fill();
    }
    ctx.restore();

    // Rim-light along back
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(L * 0.49, 0);
    ctx.bezierCurveTo(L * 0.45, -H * 0.35, L * 0.30, -H * 0.57, L * 0.10, -H * 0.55);
    ctx.bezierCurveTo(-L * 0.06, -H * 0.53, -L * 0.18, -H * 0.45 + yMid, -L * 0.25, -H * 0.48 + yMid);
    ctx.strokeStyle = w.name === 'big' ? 'rgba(186, 230, 253, 0.58)' : 'rgba(224, 242, 254, 0.74)';
    ctx.lineWidth = w.name === 'big' ? 2.1 : 1.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    // Ventral throat pleats
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.24)';
    ctx.lineWidth = w.name === 'big' ? 1.1 : 0.8;
    for (let g = 0; g < 4; g++) {
      const gy = H * (0.20 + g * 0.068);
      ctx.beginPath();
      ctx.moveTo(L * 0.42, gy * 0.72);
      ctx.quadraticCurveTo(L * 0.22, gy + H * 0.08, L * 0.04, gy + H * 0.02);
      ctx.stroke();
    }
    ctx.restore();

    // Eye glint
    ctx.fillStyle = 'rgba(224, 242, 254, 0.82)';
    ctx.beginPath();
    ctx.arc(L * 0.295, H * 0.06, Math.max(1.2, L * 0.0085), 0, Math.PI * 2);
    ctx.fill();

    // Near pectoral flipper
    ctx.save();
    ctx.translate(L * 0.14, H * 0.20);
    ctx.rotate(0.28 + flipAngle);
    const finGrad = ctx.createLinearGradient(0, 0, -L * 0.28, H * 0.92);
    finGrad.addColorStop(0, 'rgba(30, 96, 175, 0.95)');
    finGrad.addColorStop(0.55, 'rgba(14, 62, 126, 0.88)');
    finGrad.addColorStop(1, 'rgba(125, 211, 252, 0.68)');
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
      ctx.strokeStyle = 'rgba(178, 226, 251, 0.16)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.42)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  function updateAndDrawParticles(dt, t, speedFactor) {
    ctx.save();
    for (const p of particles) {
      p.y -= p.speedY * dt * (p.kind === 'bubble' ? 1 : 0.48) * speedFactor;
      p.x += (p.driftX + Math.sin(t * 0.6 + p.phase) * 0.004) * dt;
      if (p.y < -0.06) {
        p.y = 1.06;
        p.x = Math.random();
      }
      if (p.x < -0.06) p.x = 1.06;
      if (p.x > 1.06) p.x = -0.06;

      const px = p.x * width;
      const py = p.y * height;
      const twinkle = 0.65 + Math.sin(t * 1.4 + p.phase) * 0.35;
      const a = p.alpha * twinkle;

      if (p.kind === 'bokeh') {
        const bg = ctx.createRadialGradient(px, py, 0, px, py, p.r);
        bg.addColorStop(0, `rgba(186, 230, 253, ${a * 1.3})`);
        bg.addColorStop(0.55, `rgba(56, 189, 248, ${a * 0.45})`);
        bg.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = bg;
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.kind === 'bubble') {
        ctx.strokeStyle = `rgba(186, 230, 253, ${a * 0.85})`;
        ctx.fillStyle = `rgba(125, 211, 252, ${a * 0.16})`;
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = `rgba(224, 242, 254, ${a * 0.95})`;
        ctx.beginPath();
        ctx.arc(px - p.r * 0.3, py - p.r * 0.3, p.r * 0.25, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(147, 210, 253, ${a})`;
        ctx.beginPath();
        ctx.arc(px, py, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  function frame(now) {
    rafId = null;
    if (document.hidden) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000));
    lastFrame = now;
    const motionDt = dt * motionScale;
    time += motionDt;

    const fadeSpeed = 8.0 * dt;
    ['tasks', 'timer', 'speed'].forEach((k) => {
      const target = activeView === k ? 1 : 0;
      layerAlpha[k] += (target - layerAlpha[k]) * Math.min(1, fadeSpeed);
      if (Math.abs(target - layerAlpha[k]) < 0.01) layerAlpha[k] = target;
    });

    ctx.clearRect(0, 0, width, height);

    const beamIntensity = layerAlpha.tasks * 1.05 + layerAlpha.timer * 1.0 + layerAlpha.speed * 0.22;
    drawSunbeams(time, beamIntensity);

    // Tasks view: deep 3D reef ridges + 4 fixed 3D jellyfish
    if (layerAlpha.tasks > 0.01) {
      drawReefSilhouettes(layerAlpha.tasks);
      drawBottomFlora(layerAlpha.tasks, time);
      // Draw far jellyfish first, hero foreground jellyfish last
      for (let i = jellies.length - 1; i >= 0; i--) {
        drawJellyfish3D(jellies[i], layerAlpha.tasks);
      }
    }

    if (layerAlpha.speed > 0.01) {
      drawStarfish(width*.12,height*.78+Math.sin(time*.5)*8,Math.min(48,width*.045),time*.07,layerAlpha.speed*.72);
      drawStarfish(width*.88,height*.80+Math.sin(time*.42+1.4)*10,Math.min(35,width*.034),-time*.06+.3,layerAlpha.speed*.62);
    }

    // Timer view: BIG whale + SMALL whale
    if (layerAlpha.timer > 0.01) {
      for (const w of whales) {
        w.x += w.dir * w.speed * motionDt;
        if (w.dir === 1 && w.x > 1.28) w.x = -0.28;
        else if (w.dir === -1 && w.x < -0.28) w.x = 1.28;
      }
      drawWhale(whales[1], time, layerAlpha.timer);
      drawWhale(whales[0], time, layerAlpha.timer);
    }

    const particleAlphaFactor = layerAlpha.tasks * 1.0 + layerAlpha.timer * 0.95 + layerAlpha.speed * 0.28;
    ctx.save();
    ctx.globalAlpha = particleAlphaFactor;
    updateAndDrawParticles(motionDt, time, layerAlpha.speed > 0.7 ? 0.55 : 1);
    ctx.restore();

    rafId = requestAnimationFrame(frame);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
    } else if (rafId === null) {
      lastFrame = performance.now();
      rafId = requestAnimationFrame(frame);
    }
  });

  if (!document.hidden) rafId = requestAnimationFrame(frame);

  window.OceanFX = {
    setView(view, immediate = false) {
      activeView = view;
      if (immediate) {
        layerAlpha.tasks = view === 'tasks' ? 1 : 0;
        layerAlpha.timer = view === 'timer' ? 1 : 0;
        layerAlpha.speed = view === 'speed' ? 1 : 0;
      }
    },
  };
})();
