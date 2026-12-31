/* Abyssal's local WebGL scene controller. Requires the pinned local Three.js build. */
(function () {
  let activeView = document.body.dataset.view || 'tasks';
  const api = {
    active: false,
    setView(view) {
      if (!api.active) return;
    },
  };
  window.Abyssal3D = api;

  const stage = document.querySelector('.ocean-stage');
  const THREE = window.THREE;
  if (!stage || !THREE || !THREE.WebGLRenderer) return;

  let renderer;
  try {
    const canvas = document.createElement('canvas');
    canvas.className = 'ocean-3d-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'low-power',
      premultipliedAlpha: false,
      stencil: false,
    });
  } catch (error) {
    console.warn('Abyssal 3D scene unavailable; using the canvas fallback.', error);
    return;
  }

  const getTargetPixelRatio = () => Math.min(window.devicePixelRatio || 1, 2);
  let currentPixelRatio = getTargetPixelRatio();

  const vignette = stage.querySelector('.ocean-vignette');
  stage.insertBefore(renderer.domElement, vignette || null);
  renderer.setClearColor(0x000611, 0);
  renderer.setPixelRatio(currentPixelRatio);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.32;

  const scene = new THREE.Scene();
  // A tiny authored environment gives the physical glass a reflected light
  // source. The texture is local and procedural, with no remote HDR dependency.
  const environmentCanvas = document.createElement('canvas');
  environmentCanvas.width = 512;
  environmentCanvas.height = 256;
  const environmentContext = environmentCanvas.getContext('2d');
  const environmentWash = environmentContext.createLinearGradient(0, 0, 0, 256);
  environmentWash.addColorStop(0, '#07172b');
  environmentWash.addColorStop(0.42, '#0a4261');
  environmentWash.addColorStop(0.56, '#061b39');
  environmentWash.addColorStop(1, '#010611');
  environmentContext.fillStyle = environmentWash;
  environmentContext.fillRect(0, 0, 512, 256);
  for (let band = 0; band < 7; band++) {
    const x = 46 + band * 67;
    const glow = environmentContext.createLinearGradient(x - 18, 0, x + 18, 0);
    glow.addColorStop(0, 'rgba(25, 140, 190, 0)');
    glow.addColorStop(0.5, `rgba(132, 190, 198, ${band === 3 ? 0.28 : 0.13})`);
    glow.addColorStop(1, 'rgba(25, 140, 190, 0)');
    environmentContext.fillStyle = glow;
    environmentContext.fillRect(x - 18, 0, 36, 256);
  }
  environmentContext.fillStyle = 'rgba(215, 224, 220, 0.38)';
  environmentContext.fillRect(206, 76, 104, 4);
  environmentContext.fillRect(382, 110, 50, 2);
  const environmentMap = new THREE.CanvasTexture(environmentCanvas);
  environmentMap.mapping = THREE.EquirectangularReflectionMapping;
  environmentMap.colorSpace = THREE.SRGBColorSpace;
  scene.environment = environmentMap;
  scene.environmentIntensity = 0.48;

  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 80);
  camera.position.set(0, 1.15, 15.4);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0x9caeb1, 0x101619, 0.95));
  const moon = new THREE.DirectionalLight(0xd1d2cc, 1.35);
  moon.position.set(-3.5, 5.5, 8);
  scene.add(moon);
  const cyanLight = new THREE.PointLight(0x71a1ad, 8, 15, 2);
  cyanLight.position.set(-4.2, 2.2, 3.5);
  scene.add(cyanLight);
  const deepBlueLight = new THREE.PointLight(0x375d8b, 7, 16, 2);
  deepBlueLight.position.set(4.4, -2.1, -1);
  scene.add(deepBlueLight);

  const taskLayer = new THREE.Group();
  const calendarLayer = new THREE.Group();
  calendarLayer.name = 'Calendar pelagic bathymetry layer';
  const timerLayer = new THREE.Group();
  const stars = new THREE.Group();
  scene.add(taskLayer, calendarLayer, timerLayer, stars);

  const referenceLoader = new THREE.TextureLoader();

  const whales = window.AbyssalWhales && typeof window.AbyssalWhales.createPair === 'function'
    ? window.AbyssalWhales.createPair(THREE)
    : null;
  if (whales) {
    whales.group.visible = false;
    timerLayer.add(whales.group);
  }

  const whaleMeta = window.AbyssalWhaleReferenceMeta || { width: 1652, height: 790 };
  const whaleAspect = whaleMeta.height / Math.max(1, whaleMeta.width);
  const whaleWidth = 7.4;
  const whaleHeight = whaleWidth * whaleAspect;
  const referenceWhale = new THREE.Group();
  referenceWhale.name = 'Reference humpback whale artwork';
  const whaleGeometry = new THREE.PlaneGeometry(whaleWidth, whaleHeight, 64, 28);

  // Custom lightweight underwater shader: preserves razor-sharp HD texture + smooth alpha,
  // layers delicate drifting caustic light shimmer across sunlit skin ridges, and softly
  // attenuates distant passes with abyssal water depth absorption.
  const whaleUniforms = {
    uMap: { value: null },
    uTime: { value: 0 },
    uDepthTint: { value: 0.0 },
    uMotion: { value: 1.0 },
  };
  const whaleMaterial = new THREE.ShaderMaterial({
    uniforms: whaleUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uTime;
      uniform float uDepthTint;
      uniform float uMotion;
      varying vec2 vUv;

      float causticPattern(vec2 p, float t) {
        float w1 = sin(p.x * 9.0 + t * 0.9 + cos(p.y * 7.0 - t * 0.6) * 1.4);
        float w2 = sin(p.x * 15.0 - t * 0.7 + sin(p.y * 11.0 + t * 0.5) * 1.2);
        float ridge = 1.0 - abs(w1 * 0.55 + w2 * 0.45);
        return pow(clamp(ridge, 0.0, 1.0), 4.0);
      }

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.01) discard;

        float luma = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
        float dorsalMask = smoothstep(0.22, 0.85, vUv.y);
        float sheen = causticPattern(vUv * vec2(1.9, 1.2), uTime * uMotion);
        float causticAmount = sheen * (0.04 + luma * 0.14) * (0.45 + 0.55 * dorsalMask);

        vec3 col = tex.rgb + vec3(0.28, 0.72, 0.96) * causticAmount;
        // Subtle abyssal depth tint when swimming on a deeper/farther pass
        vec3 deepWater = vec3(0.02, 0.09, 0.22);
        col = mix(col, deepWater, clamp(uDepthTint, 0.0, 0.48));
        gl_FragColor = vec4(col, tex.a * (1.0 - uDepthTint * 0.28));
      }
    `,
  });

  const whaleMesh = new THREE.Mesh(whaleGeometry, whaleMaterial);
  whaleMesh.name = 'Biomechanically rigged realistic whale';
  referenceWhale.add(whaleMesh);
  referenceWhale.visible = false;
  timerLayer.add(referenceWhale);
  const whalePositions = whaleGeometry.attributes.position;
  const whaleBasePositions = Float32Array.from(whalePositions.array);
  const whaleUvs = whaleGeometry.attributes.uv.array;

  // Soft trailing micro-bubbles / silt motes shed directly off the animated tail flukes
  // during power strokes so water displacement and forward thrust are visibly felt.
  const WAKE_COUNT = 38;
  const wakePositions = new Float32Array(WAKE_COUNT * 3);
  const wakeAlpha = new Float32Array(WAKE_COUNT);
  const wakeSize = new Float32Array(WAKE_COUNT);
  const wakeVel = Array.from({ length: WAKE_COUNT }, () => ({ x: 0, y: 0, z: 0 }));
  const wakeAge = new Float32Array(WAKE_COUNT);
  const wakeLife = new Float32Array(WAKE_COUNT);
  let wakeHead = 0;
  let wakeSpawnTimer = 0;
  const wakeGeometry = new THREE.BufferGeometry();
  wakeGeometry.setAttribute('position', new THREE.BufferAttribute(wakePositions, 3));
  wakeGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(wakeAlpha, 1));
  wakeGeometry.setAttribute('aSize', new THREE.BufferAttribute(wakeSize, 1));
  const wakeMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute float aAlpha;
      attribute float aSize;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (22.0 / max(1.0, -mvPos.z));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        if (vAlpha <= 0.005) discard;
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float glow = pow(1.0 - d, 2.2);
        gl_FragColor = vec4(0.45, 0.86, 1.0, glow * vAlpha);
      }
    `,
  });
  const wakePoints = new THREE.Points(wakeGeometry, wakeMaterial);
  wakePoints.name = 'Whale fluke wake stream';
  wakePoints.frustumCulled = false;
  timerLayer.add(wakePoints);

  function spawnWakeMote(x, y, z, driftX, driftY, size) {
    const i = wakeHead;
    wakeHead = (wakeHead + 1) % WAKE_COUNT;
    wakePositions[i * 3] = x + (Math.random() - 0.5) * 0.14;
    wakePositions[i * 3 + 1] = y + (Math.random() - 0.5) * 0.22;
    wakePositions[i * 3 + 2] = z + (Math.random() - 0.5) * 0.2;
    wakeVel[i].x = driftX + (Math.random() - 0.5) * 0.16;
    wakeVel[i].y = driftY + 0.06 + Math.random() * 0.16;
    wakeVel[i].z = (Math.random() - 0.5) * 0.08;
    wakeAge[i] = 0;
    wakeLife[i] = 2.4 + Math.random() * 2.6;
    wakeSize[i] = size * (0.7 + Math.random() * 0.9);
    wakeAlpha[i] = 0.0;
  }

  // Exact anatomical spine centerline in UV-space (verified on leveled 1652x790 cutout).
  function whaleSpineLocalY(u) {
    const v = 0.46 + (u - 0.62) * 0.12 - 0.12 * Math.exp(-Math.pow((u - 0.28) / 0.22, 2));
    return (v - 0.5) * whaleHeight;
  }

  // Computes true dorsoventral cetacean flexion curve along the whale's spine:
  // rigid heavy head/thorax fulcrum -> progressive peduncle bend -> lagging hydrofoil flukes.
  function evalSpineOffset(u, strokePhase, motionAmount) {
    const fulcrumU = 0.64;
    const s = THREE.MathUtils.clamp((fulcrumU - u) / 0.56, 0, 1);
    const amp = Math.pow(s, 1.85);
    const bodyWave = amp * 0.58 * Math.sin(strokePhase - s * 2.55);
    // Extra hydrofoil articulation in the tail flukes (u < 0.20) lagging ~70 deg behind peduncle
    const flukeWeight = Math.pow(THREE.MathUtils.clamp((0.22 - u) / 0.18, 0, 1), 1.35);
    const flukeLag = flukeWeight * 0.34 * Math.sin(strokePhase - 3.65);
    // Subtle counter-pitch nod on the heavy chest/head (conservation of angular momentum)
    const headLead = THREE.MathUtils.clamp((u - fulcrumU) / 0.34, 0, 1);
    const headRecoil = headLead * 0.095 * Math.sin(strokePhase - 0.45);
    return (bodyWave + flukeLag + headRecoil) * motionAmount;
  }

  const useWhaleFallback = (error) => {
    console.warn('Whale reference artwork could not be loaded; using the procedural fallback.', error);
    if (whales) whales.group.visible = true;
  };
  if (typeof window.AbyssalWhaleReference === 'string') {
    referenceLoader.load(
      window.AbyssalWhaleReference,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        whaleUniforms.uMap.value = texture;
        whaleMaterial.needsUpdate = true;
        referenceWhale.visible = true;
        if (whales) whales.group.visible = false;
      },
      undefined,
      useWhaleFallback
    );
  } else {
    useWhaleFallback(new Error('Embedded whale artwork is missing.'));
  }

  // A soft three-dimensional marine-snow field gives the black water the depth
  // of the user's reference without laying a flat image over the scene.
  const starPositions = [];
  const starColors = [];
  let seed = 82171;
  function random() {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < 430; i++) {
    starPositions.push((random() - 0.5) * 19, (random() - 0.5) * 11, -1.5 - random() * 18);
    const cyan = 0.55 + random() * 0.45;
    starColors.push(0.24 * cyan, 0.76 * cyan, cyan);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  starGeometry.setAttribute('color', new THREE.Float32BufferAttribute(starColors, 3));
  const starMaterial = new THREE.PointsMaterial({
    size: 0.033,
    sizeAttenuation: true,
    vertexColors: true,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  stars.add(new THREE.Points(starGeometry, starMaterial));

  // Layer 1 — Pre-baked seamlessly tiling Voronoi-ridge surface caustics (single quad).
  const CAUSTIC_SIZE = 256;
  const CAUSTIC_POINTS = 32;
  let causticSeed = 51971;
  function causticRand() {
    causticSeed = (causticSeed * 1664525 + 1013904223) >>> 0;
    return causticSeed / 4294967296;
  }
  const causticPtsX = new Float32Array(CAUSTIC_POINTS);
  const causticPtsY = new Float32Array(CAUSTIC_POINTS);
  for (let i = 0; i < CAUSTIC_POINTS; i++) {
    causticPtsX[i] = causticRand();
    causticPtsY[i] = causticRand();
  }
  const causticCanvas = document.createElement('canvas');
  causticCanvas.width = CAUSTIC_SIZE;
  causticCanvas.height = CAUSTIC_SIZE;
  const causticCtx = causticCanvas.getContext('2d');
  const causticImg = causticCtx.createImageData(CAUSTIC_SIZE, CAUSTIC_SIZE);
  const cData = causticImg.data;
  for (let py = 0; py < CAUSTIC_SIZE; py++) {
    const uvy = (py + 0.5) / CAUSTIC_SIZE;
    for (let px = 0; px < CAUSTIC_SIZE; px++) {
      const uvx = (px + 0.5) / CAUSTIC_SIZE;
      let d1 = 10;
      let d2 = 10;
      for (let i = 0; i < CAUSTIC_POINTS; i++) {
        let dx = uvx - causticPtsX[i];
        let dy = uvy - causticPtsY[i];
        dx = dx - Math.round(dx);
        dy = dy - Math.round(dy);
        const distSq = dx * dx + dy * dy;
        if (distSq < d1) {
          d2 = d1;
          d1 = distSq;
        } else if (distSq < d2) {
          d2 = distSq;
        }
      }
      const ridge = Math.pow(Math.max(0, Math.min(1, 1 - (Math.sqrt(d2) - Math.sqrt(d1)) * 18.0)), 1.85);
      const v = Math.round(ridge * 255);
      const idx = (py * CAUSTIC_SIZE + px) * 4;
      cData[idx] = v;
      cData[idx + 1] = v;
      cData[idx + 2] = v;
      cData[idx + 3] = 255;
    }
  }
  causticCtx.putImageData(causticImg, 0, 0);
  const causticTexture = new THREE.CanvasTexture(causticCanvas);
  causticTexture.wrapS = THREE.RepeatWrapping;
  causticTexture.wrapT = THREE.RepeatWrapping;
  causticTexture.minFilter = THREE.LinearMipmapLinearFilter;
  causticTexture.magFilter = THREE.LinearFilter;
  causticTexture.generateMipmaps = true;

  // Seeded non-zero time offset so reduced-motion renders a lush initial frame immediately.
  const INITIAL_ELAPSED_TIME = 14.0;

  // Task Layer Draw Call 1 — Full-viewport Snell's window, rippling ocean ceiling,
  // dual-layer Voronoi caustic web, and radial crepuscular god-rays.
  const initialAspect = Math.max(0.25, Math.max(1, window.innerWidth) / Math.max(1, window.innerHeight));
  const vortexBackdropUniforms = {
    uTime: { value: INITIAL_ELAPSED_TIME },
    uAspect: { value: initialAspect },
    uCausticMap: { value: causticTexture },
  };
  const vortexBackdropMaterial = new THREE.ShaderMaterial({
    uniforms: vortexBackdropUniforms,
    depthTest: false,
    depthWrite: false,
    transparent: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy * 2.0, 0.9999, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uAspect;
      uniform sampler2D uCausticMap;
      varying vec2 vUv;

      // 5-octave perspective-warped directional ocean swells with smooth analytical ridge normals
      vec3 evalOceanWaves(vec2 uv, float t) {
        float sum = 0.0;
        float gradX = 0.0;
        float gradY = 0.0;
        float amp = 0.50;
        float wsum = 0.0;
        // Mild organic liquid warp so swells curve naturally instead of forming straight grids
        vec2 q = uv + vec2(
          sin(uv.y * 2.4 + t * 0.14) * 0.045 + cos(uv.x * 1.9 - t * 0.11) * 0.025,
          cos(uv.x * 2.3 - t * 0.12) * 0.045 + sin(uv.y * 2.1 + t * 0.15) * 0.025
        );
        vec2 dirX = vec2(1.0, 0.0);
        vec2 dirY = vec2(0.0, 1.0);
        mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
        mat2 rotT = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          float fi = float(i);
          float signT = (i == 1 || i == 3) ? -0.86 : 1.0;
          float phase = t * (0.34 + fi * 0.095) * signT;
          float freq = 1.0 + fi * 0.44;
          float wx = q.x * 10.6 * freq + phase + sin(q.y * 4.8 * freq - phase * 0.62) * 0.64;
          float wy = q.y * 12.2 * freq - phase * 0.74 + cos(q.x * 5.6 * freq + phase * 0.54) * 0.56;
          float s1 = sin(wx);
          float c1 = cos(wx);
          float s2 = cos(wy);
          float c2 = -sin(wy);
          float blend = s1 * 0.56 + s2 * 0.44;
          float absB = sqrt(blend * blend + 0.012);
          float ridge = clamp(1.0 - absB, 0.0, 1.0);
          float sharpRidge = ridge * ridge;
          float swell = mix(s1 * 0.5 + 0.5, sharpRidge, 0.68);
          sum += swell * amp;

          // Exact analytical slope of the swell height (crisp ridge crest normals!)
          float dWxDx = 10.6 * freq;
          float dWxDy = cos(q.y * 4.8 * freq - phase * 0.62) * 3.072 * freq;
          float dWyDx = -sin(q.x * 5.6 * freq + phase * 0.54) * 3.136 * freq;
          float dWyDy = 12.2 * freq;
          float dBlendX = c1 * dWxDx * 0.56 + c2 * dWyDx * 0.44;
          float dBlendY = c1 * dWxDy * 0.56 + c2 * dWyDy * 0.44;
          float dSharpFactor = -2.0 * ridge * (blend / absB);
          float dSwellX = mix(0.5 * c1 * dWxDx, dSharpFactor * dBlendX, 0.68);
          float dSwellY = mix(0.5 * c1 * dWxDy, dSharpFactor * dBlendY, 0.68);
          vec2 dDome = (dirX * dSwellX + dirY * dSwellY) * (amp / max(freq * 1.15, 1.0));
          gradX += dDome.x;
          gradY += dDome.y;

          wsum += amp;
          q = rot * q * 1.38 + vec2(0.23 * fi, -0.31 * fi);
          dirX = rotT * dirX;
          dirY = rotT * dirY;
          amp *= 0.56;
        }
        return vec3(sum / max(wsum, 0.001), gradX * 0.14, gradY * 0.14);
      }

      void main() {
        vec2 p = (vUv - vec2(0.50, 0.49)) * vec2(uAspect, 1.0);
        vec2 dp = p * vec2(0.92, 1.0);
        float r = length(dp);
        vec2 radialDir = (r > 0.0001) ? (dp / r) : vec2(0.0, 1.0);
        float theta = (r > 0.0001) ? atan(dp.y, dp.x) : 0.0;

        // Wide-angle upward ceiling perspective: swells compress organically toward the horizon
        vec2 ceilingUv = dp * (1.18 + r * 1.35);
        vec3 waveData = evalOceanWaves(ceilingUv, uTime);
        float waveHeight = clamp(waveData.x, 0.0, 1.0);
        vec2 waveSlope = waveData.yz;
        // Grazing specular facing toward the bright Snell's window opening
        float slopeLen = sqrt(dot(waveSlope, waveSlope) + 1.0);
        vec2 surfTilt = waveSlope / slopeLen;
        float towardSun = clamp(-dot(surfTilt, radialDir) * 1.45 + 0.30, 0.0, 1.0);

        // Delicate high-clarity capillary refraction ripples inside and framing Snell's window
        float capA = sin(dp.x * 42.0 + uTime * 0.92 + sin(dp.y * 32.0 - uTime * 0.62) * 1.08);
        float capB = sin(dp.y * 48.0 - uTime * 0.80 + cos(dp.x * 36.0 + uTime * 0.71) * 0.98);
        float capC = sin((dp.x * 0.71 - dp.y * 0.70) * 60.0 + uTime * 1.08);
        float capillary = capA * 0.42 + capB * 0.36 + capC * 0.22;

        float rWarped = max(0.0, r + (waveHeight - 0.5) * (0.048 + 0.028 * smoothstep(0.14, 0.48, r)) + capillary * 0.009);

        // Dual-layer softly drifting low-frequency refraction shimmer (no sharp Voronoi net lines)
        float ca1 = uTime * 0.015;
        float ca2 = -uTime * 0.011;
        float s1 = sin(ca1);
        float c1r = cos(ca1);
        mat2 rotC1 = mat2(c1r, -s1, s1, c1r);

        vec2 refractShift = waveSlope * 0.042 + vec2(capA, capB) * 0.005;
        // Organic directional liquid wave interference inside Snell's window
        vec2 refrUv = dp * 15.5 + waveSlope * 1.35;
        float dappleA = 0.5 + 0.5 * sin(refrUv.x * 1.12 + uTime * 0.54 + sin(refrUv.y * 0.86 - uTime * 0.38) * 1.32);
        float dappleB = 0.5 + 0.5 * sin(refrUv.y * 1.34 - uTime * 0.46 + cos(refrUv.x * 0.94 + uTime * 0.42) * 1.24);
        float dappleC = 0.5 + 0.5 * sin((refrUv.x * 0.68 - refrUv.y * 0.73) * 1.52 + uTime * 0.58);
        float liquidDapple = smoothstep(0.26, 0.90, dappleA * 0.42 + dappleB * 0.36 + dappleC * 0.22);

        // Very soft, wide-blurred low-frequency caustic shimmer (0.14 weight; zero honeycomb web)
        vec2 blurUv = rotC1 * (dp * 1.40 + refractShift) + vec2(uTime * 0.013, -uTime * 0.009);
        vec2 bOff = vec2(0.062, 0.038);
        float softCaustic = 0.25 * (
          texture2D(uCausticMap, blurUv + bOff, 2.6).r +
          texture2D(uCausticMap, blurUv - bOff, 2.6).r +
          texture2D(uCausticMap, blurUv + vec2(bOff.x, -bOff.y), 2.6).r +
          texture2D(uCausticMap, blurUv + vec2(-bOff.x, bOff.y), 2.6).r
        );
        // Gentle drifting rim shimmer around the critical-angle ring (no sharp radial web)
        float rimFlow = 0.5 + 0.5 * sin(theta * 9.0 + uTime * 0.22 + waveHeight * 2.6 + capA * 0.65);
        float rimRipple = smoothstep(0.20, 0.95, rimFlow * 0.65 + liquidDapple * 0.35);

        // Subtle organic break-ring modulation around total internal reflection edge
        float breakCenter = 0.245 + (waveHeight - 0.5) * 0.038 + 0.012 * sin(theta * 5.0 + uTime * 0.14);
        float breakDist = (r - breakCenter) / 0.036;
        float breakRing = exp(-(breakDist * breakDist));
        float breakSpark = breakRing * (0.38 + 0.62 * rimRipple) * (0.45 + 0.55 * smoothstep(0.30, 0.65, waveHeight));

        // Multi-harmonic integer-frequency crepuscular god-rays (zero atan seam)
        float raysA = 0.5 + 0.5 * sin(theta * 7.0 + uTime * 0.055 + sin(theta * 3.0 - uTime * 0.030) * 0.45);
        float raysB = 0.5 + 0.5 * sin(theta * 13.0 - uTime * 0.042 + 1.2 + waveHeight * 1.10);
        float raysC = 0.5 + 0.5 * sin(theta * 21.0 + uTime * 0.031 + 2.7 + dappleB * 0.32);
        float raysD = 0.5 + 0.5 * cos(theta * 34.0 - uTime * 0.024 + 0.5 + liquidDapple * 0.42);
        float rayProfile =
          pow(max(raysA, 0.0001), 2.2) * 0.42 +
          pow(max(raysB, 0.0001), 3.0) * 0.34 +
          pow(max(raysC, 0.0001), 3.8) * 0.19 +
          pow(max(raysD, 0.0001), 4.4) * 0.14;
        float rayMask = smoothstep(0.08, 0.21, r) * (1.0 - smoothstep(0.28, 0.68, r));
        float rayShimmer = 0.85 + 0.15 * sin(uTime * 0.44 + theta * 5.0 - r * 5.5);
        float godRays = clamp(rayProfile * rayMask * rayShimmer * (0.88 + 0.32 * breakSpark), 0.0, 1.0);

        // Abyssal midnight-pelagic palette (direct sRGB output; legible center + crisp water contrast)
        vec3 cAbyss = vec3(0.004, 0.020, 0.051);    // #01050d
        vec3 cDeep = vec3(0.016, 0.086, 0.173);     // #04162c
        vec3 cOuter = vec3(0.039, 0.192, 0.345);    // #0a3158
        vec3 cGlow = vec3(0.094, 0.353, 0.541);     // #185a8a
        vec3 cCyan = vec3(0.165, 0.435, 0.605);     // smooth mid-window refraction cyan
        vec3 cCore = vec3(0.220, 0.470, 0.640);     // controlled luminous core for #E8F1F8 & #8BA8C4 legibility
        vec3 cCaustic = vec3(0.350, 0.660, 0.810);  // subtle liquid shimmer peak

        // Sculpted glossy outer ocean-surface swells (r > 0.25)
        float ceilingLit = exp(-max(0.0, r - 0.20) * 1.95);
        vec3 waveTrough = mix(cAbyss, cDeep, 0.18 + 0.52 * ceilingLit);
        vec3 waveCrest = mix(cDeep, cOuter, 0.38 + 0.62 * ceilingLit);
        float crestFactor = smoothstep(0.24, 0.61, waveHeight);
        float ridgeEdge = smoothstep(0.49, 0.67, waveHeight);
        vec3 col = mix(waveTrough, waveCrest, crestFactor);

        // Sharp directional underside swell highlights catching sideways light from the window
        float outerWaterMask = smoothstep(0.17, 0.30, rWarped);
        float glintFalloff = exp(-max(0.0, rWarped - 0.24) * 2.25);
        float swellGlint = pow(max(towardSun, 0.0001), 2.15) * smoothstep(0.32, 0.64, waveHeight) * outerWaterMask * glintFalloff;
        float crestRimGlint = ridgeEdge * pow(max(towardSun, 0.0001), 1.35) * outerWaterMask * (0.28 + 0.72 * glintFalloff);
        col = mix(col, cGlow, clamp(swellGlint * 0.90 + crestRimGlint * 0.52, 0.0, 0.84));

        // Broad luminous Snell's window corona (keeps outer wave troughs crisp instead of washing them out)
        float outerHalo = exp(-rWarped * rWarped * 4.4);
        float corona = exp(-rWarped * rWarped * 10.2);
        col = mix(col, cOuter, clamp(outerHalo * 0.54, 0.0, 0.62));
        col = mix(col, cGlow, clamp(corona * 0.76, 0.0, 0.78));

        // Central Snell's window aperture with smooth liquid wave refraction
        float snellEdge = 1.0 - smoothstep(0.13, 0.295, rWarped);
        float snellCore = 1.0 - smoothstep(0.0, 0.23, rWarped);
        float innerGlow = pow(max(snellCore, 0.0001), 1.30);
        col = mix(col, mix(cCyan, cCore, 0.52), clamp(snellEdge * 0.68, 0.0, 0.72));
        col = mix(col, cCore, clamp(innerGlow * 0.88, 0.0, 0.90));

        // Smooth liquid wave refraction dappling + soft blurred caustic shimmer (0.14 weight)
        float causticMask = (1.0 - smoothstep(0.20, 0.42, rWarped)) * (0.45 + 0.55 * snellEdge);
        float rimCaustic = smoothstep(0.13, 0.22, rWarped) * (1.0 - smoothstep(0.25, 0.39, rWarped));
        float centerEase = mix(0.58, 1.0, smoothstep(0.05, 0.19, rWarped));
        float causticAmt = (liquidDapple * 0.44 + softCaustic * 0.14 + rimRipple * 0.18 * rimCaustic) * causticMask * centerEase
          + breakSpark * 0.36
          + max(0.0, capillary) * 0.12 * (snellEdge * 0.44 + rimCaustic * 0.68);
        col = mix(col, cCaustic, clamp(causticAmt * 0.56, 0.0, 0.60));

        // Radial volumetric crepuscular god-rays sweeping out across circling fish & swells
        float rayMix = clamp(1.0 - smoothstep(0.16, 0.62, r), 0.0, 1.0);
        vec3 rayCol = mix(cGlow, vec3(0.32, 0.63, 0.79), rayMix);
        col = mix(col, rayCol, clamp(godRays * 0.52, 0.0, 0.54));

        // Quiet deep-pelagic corner vignette fading seamlessly to #01050d at far edges
        vec2 cornerVec = (vUv - vec2(0.5)) * vec2(1.08, 1.04);
        float cornerFade = smoothstep(0.48, 0.88, length(cornerVec));
        col = mix(col, cAbyss, clamp(cornerFade * 0.86, 0.0, 0.92));

        // Screen-space dither to prevent 8-bit gradient banding
        float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
        col = clamp(col + dither, 0.0, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const vortexBackdropMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), vortexBackdropMaterial);
  vortexBackdropMesh.name = 'Snells window ocean backdrop';
  vortexBackdropMesh.frustumCulled = false;
  vortexBackdropMesh.renderOrder = -10;
  taskLayer.add(vortexBackdropMesh);

  // Camera-aligned foreground group anchoring the vortex school & sunlit snow to the Snell's window center
  const vortexFishGroup = new THREE.Group();
  vortexFishGroup.name = 'Snells window vortex layers';
  taskLayer.add(vortexFishGroup);

  // Task Layer Draw Call 2 — 620-fish 3D laterally-compressed Bigeye Trevally / Jack vortex school (single InstancedMesh).
  const FISH_COUNT = 620;
  let vFishSeed = 94723;
  function vFishRand() {
    vFishSeed = (vFishSeed * 1664525 + 1013904223) >>> 0;
    return vFishSeed / 4294967296;
  }

  // True 3D laterally-compressed Bigeye Trevally / Jack mesh:
  // +X forward (-0.54..+0.48), +Y lateral thickness (max ±0.050), +Z dorsal-ventral depth (body +0.134..-0.114,
  // vertical dorsal crest +0.195, anal fin -0.165, deeply-forked crescent caudal fin +0.165..-0.155,
  // tucked flank-hugging pectorals ±0.070).
  function buildJackFishGeometry() {
    const positions = [];
    const normals = [];
    const fishParts = [];
    const indices = [];

    function pushVert(x, y, z, finMask) {
      const idx = positions.length / 3;
      positions.push(x, y, z);
      normals.push(0, 0, 0);
      fishParts.push(THREE.MathUtils.clamp((0.48 - x) / 1.02, 0, 1), finMask);
      return idx;
    }

    function addTriNormal(a, b, c) {
      const ax = positions[a * 3];
      const ay = positions[a * 3 + 1];
      const az = positions[a * 3 + 2];
      const abx = positions[b * 3] - ax;
      const aby = positions[b * 3 + 1] - ay;
      const abz = positions[b * 3 + 2] - az;
      const acx = positions[c * 3] - ax;
      const acy = positions[c * 3 + 1] - ay;
      const acz = positions[c * 3 + 2] - az;
      const nx = aby * acz - abz * acy;
      const ny = abz * acx - abx * acz;
      const nz = abx * acy - aby * acx;
      normals[a * 3] += nx;
      normals[a * 3 + 1] += ny;
      normals[a * 3 + 2] += nz;
      normals[b * 3] += nx;
      normals[b * 3 + 1] += ny;
      normals[b * 3 + 2] += nz;
      normals[c * 3] += nx;
      normals[c * 3 + 1] += ny;
      normals[c * 3 + 2] += nz;
    }

    // 1) Lofted 3D fusiform torso: 7 oval cross-section stations (8 pts each) + blunt nose & peduncle caps
    const RING_SEGS = 8;
    const stations = [
      { x:  0.445, halfW: 0.022, zTop: 0.056, zBot: -0.044 }, // blunt snout front
      { x:  0.410, halfW: 0.036, zTop: 0.098, zBot: -0.080 }, // forehead / jaw
      { x:  0.260, halfW: 0.050, zTop: 0.134, zBot: -0.114 }, // deep plump shoulder
      { x:  0.080, halfW: 0.046, zTop: 0.124, zBot: -0.108 }, // mid-flank
      { x: -0.100, halfW: 0.032, zTop: 0.086, zBot: -0.076 }, // rear taper
      { x: -0.240, halfW: 0.018, zTop: 0.044, zBot: -0.039 }, // pre-peduncle
      { x: -0.340, halfW: 0.011, zTop: 0.024, zBot: -0.022 }, // slender caudal peduncle
    ];
    const noseIdx = pushVert(0.48, 0.0, 0.005, 0.0);
    const ringStarts = [];
    for (let s = 0; s < stations.length; s++) {
      const st = stations[s];
      const zCenter = (st.zTop + st.zBot) * 0.5;
      const zHalf = (st.zTop - st.zBot) * 0.5;
      ringStarts.push(positions.length / 3);
      for (let k = 0; k < RING_SEGS; k++) {
        const ang = (k / RING_SEGS) * Math.PI * 2;
        const y = Math.sin(ang) * st.halfW;
        const z = zCenter + Math.cos(ang) * zHalf;
        pushVert(st.x, y, z, 0.0);
      }
    }
    const tailPoleIdx = pushVert(-0.346, 0.0, 0.001, 0.0);

    const torsoTriStart = indices.length;
    // Nose cap (outward CCW)
    for (let k = 0; k < RING_SEGS; k++) {
      const kNext = (k + 1) % RING_SEGS;
      indices.push(noseIdx, ringStarts[0] + kNext, ringStarts[0] + k);
    }
    // Fusiform quad strips (outward CCW)
    for (let s = 0; s < stations.length - 1; s++) {
      const r0 = ringStarts[s];
      const r1 = ringStarts[s + 1];
      for (let k = 0; k < RING_SEGS; k++) {
        const kNext = (k + 1) % RING_SEGS;
        indices.push(r0 + k, r0 + kNext, r1 + k);
        indices.push(r0 + kNext, r1 + kNext, r1 + k);
      }
    }
    // Peduncle cap (outward CCW)
    const lastRing = ringStarts[stations.length - 1];
    for (let k = 0; k < RING_SEGS; k++) {
      const kNext = (k + 1) % RING_SEGS;
      indices.push(tailPoleIdx, lastRing + k, lastRing + kNext);
    }
    for (let i = torsoTriStart; i < indices.length; i += 3) {
      addTriNormal(indices[i], indices[i + 1], indices[i + 2]);
    }
    const torsoVertEnd = positions.length / 3;
    for (let v = 0; v < torsoVertEnd; v++) {
      const nx = normals[v * 3];
      const ny = normals[v * 3 + 1];
      const nz = normals[v * 3 + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-6) {
        normals[v * 3] = nx / len;
        normals[v * 3 + 1] = ny / len;
        normals[v * 3 + 2] = nz / len;
      } else {
        normals[v * 3] = 0;
        normals[v * 3 + 1] = 0;
        normals[v * 3 + 2] = 1;
      }
    }

    // Helper for separate vertical X-Z fins (clean (0, +1, 0) normals; DoubleSide flips back-face in fragment shader)
    function pushFinVert(x, y, z, finMask, nx, ny, nz) {
      const idx = pushVert(x, y, z, finMask);
      normals[idx * 3] = nx;
      normals[idx * 3 + 1] = ny;
      normals[idx * 3 + 2] = nz;
      return idx;
    }

    // 2) Vertical deeply-forked crescent caudal (tail) fin in X-Z plane
    const cuRoot = pushFinVert(-0.330, 0.0,  0.024, 0.58, 0, 1, 0);
    const clRoot = pushFinVert(-0.330, 0.0, -0.022, 0.58, 0, 1, 0);
    const cNotch = pushFinVert(-0.420, 0.0,  0.000, 0.78, 0, 1, 0);
    const cuLead = pushFinVert(-0.405, 0.0,  0.088, 0.76, 0, 1, 0);
    const cuTrail = pushFinVert(-0.455, 0.0,  0.072, 0.88, 0, 1, 0);
    const cuTip = pushFinVert(-0.540, 0.0,  0.165, 1.00, 0, 1, 0);
    const clLead = pushFinVert(-0.405, 0.0, -0.082, 0.76, 0, 1, 0);
    const clTrail = pushFinVert(-0.455, 0.0, -0.068, 0.88, 0, 1, 0);
    const clTip = pushFinVert(-0.540, 0.0, -0.155, 1.00, 0, 1, 0);
    indices.push(
      cuRoot, clRoot, cNotch,
      cuRoot, cNotch, cuLead,
      cuLead, cNotch, cuTrail,
      cuLead, cuTrail, cuTip,
      cNotch, clRoot, clLead,
      cNotch, clLead, clTrail,
      clLead, clTip, clTrail
    );

    // 3) Compact swept dorsal fin (+Z) in X-Z plane
    const d0 = pushFinVert( 0.180, 0.0, 0.116, 0.60, 0, 1, 0);
    const d1 = pushFinVert( 0.060, 0.0, 0.195, 1.00, 0, 1, 0);
    const d2 = pushFinVert(-0.020, 0.0, 0.145, 0.86, 0, 1, 0);
    const d3 = pushFinVert(-0.040, 0.0, 0.086, 0.60, 0, 1, 0);
    const d4 = pushFinVert(-0.180, 0.0, 0.096, 0.82, 0, 1, 0);
    const d5 = pushFinVert(-0.220, 0.0, 0.042, 0.60, 0, 1, 0);
    indices.push(
      d0, d3, d1,
      d1, d3, d2,
      d3, d5, d2,
      d2, d5, d4
    );

    // 4) Compact swept anal fin (-Z) in X-Z plane
    const a0 = pushFinVert( 0.050, 0.0, -0.095, 0.60, 0, 1, 0);
    const a1 = pushFinVert(-0.040, 0.0, -0.165, 1.00, 0, 1, 0);
    const a2 = pushFinVert(-0.120, 0.0, -0.112, 0.85, 0, 1, 0);
    const a3 = pushFinVert(-0.100, 0.0, -0.066, 0.60, 0, 1, 0);
    const a4 = pushFinVert(-0.200, 0.0, -0.072, 0.80, 0, 1, 0);
    const a5 = pushFinVert(-0.230, 0.0, -0.035, 0.60, 0, 1, 0);
    indices.push(
      a0, a1, a3,
      a1, a2, a3,
      a3, a2, a5,
      a2, a4, a5
    );

    // 5) Subtle tucked pectoral fins swept tightly along lower flanks (max ±0.070 lateral)
    const pecTriStart = indices.length;
    const prStart = positions.length / 3;
    const pr0 = pushVert( 0.200,  0.040, -0.018, 0.60);
    const pr1 = pushVert( 0.130,  0.036, -0.048, 0.60);
    const pr2 = pushVert( 0.080,  0.062, -0.044, 0.84);
    const pr3 = pushVert(-0.020,  0.070, -0.072, 1.00);
    indices.push(pr0, pr1, pr2, pr1, pr3, pr2);

    const pl0 = pushVert( 0.200, -0.040, -0.018, 0.60);
    const pl1 = pushVert( 0.130, -0.036, -0.048, 0.60);
    const pl2 = pushVert( 0.080, -0.062, -0.044, 0.84);
    const pl3 = pushVert(-0.020, -0.070, -0.072, 1.00);
    indices.push(pl0, pl2, pl1, pl1, pl2, pl3);

    for (let i = pecTriStart; i < indices.length; i += 3) {
      addTriNormal(indices[i], indices[i + 1], indices[i + 2]);
    }
    const totalVerts = positions.length / 3;
    for (let v = prStart; v < totalVerts; v++) {
      const nx = normals[v * 3];
      const ny = normals[v * 3 + 1];
      const nz = normals[v * 3 + 2];
      const len = Math.hypot(nx, ny, nz);
      if (len > 1e-6) {
        normals[v * 3] = nx / len;
        normals[v * 3 + 1] = ny / len;
        normals[v * 3 + 2] = nz / len;
      } else {
        normals[v * 3] = 0;
        normals[v * 3 + 1] = positions[v * 3 + 1] >= 0 ? 1 : -1;
        normals[v * 3 + 2] = 0;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('aFishPart', new THREE.Float32BufferAttribute(fishParts, 2));
    geo.setIndex(indices);
    return geo;
  }

  const fishGeo = buildJackFishGeometry();

  // Build cohesive multi-depth vortex school grouped into organic micro-pods & echelons,
  // then sort once back-to-front by depthZ for authentic painter's-order depth layering.
  const fishInstances = [];
  // 20 delicate inner scouts straying across the sunlit rim
  for (let i = 0; i < 20; i++) {
    const baseRadius = 0.22 + vFishRand() * 0.08;
    const baseAngle = ((i + vFishRand() * 0.72) / 20) * Math.PI * 2;
    const depthZ = (vFishRand() * 2 - 1) * 2.7;
    const angularSpeed = 0.082 + vFishRand() * 0.016;
    const fishScale = 0.66 + vFishRand() * 0.28;
    const opacity = 0.80 + vFishRand() * 0.14;
    fishInstances.push({
      baseAngle,
      baseRadius,
      depthZ,
      angularSpeed,
      fishScale,
      swimPhase: vFishRand() * Math.PI * 2,
      tailFreq: 1.7 + vFishRand() * 0.9,
      opacity,
      bankJitter: (vFishRand() * 2 - 1) * 0.16,
      yawJitter: (vFishRand() * 2 - 1) * 0.12,
      pitchJitter: (vFishRand() * 2 - 1) * 0.08,
    });
  }

  // 480 main vortex ring fish clustered into organic micro-pods (4-8 fish trailing/flanking each pod)
  const MAIN_COUNT = 480;
  let mainAdded = 0;
  let podCounter = 0;
  const POD_RING_SLOTS = 76;
  while (mainAdded < MAIN_COUNT) {
    const podSize = Math.min(MAIN_COUNT - mainAdded, 4 + Math.floor(vFishRand() * 5));
    const slotBase = (podCounter % POD_RING_SLOTS) / POD_RING_SLOTS;
    const podT = Math.pow(vFishRand(), 0.94);
    const podR = THREE.MathUtils.clamp(0.30 + podT * 0.34 + (vFishRand() - 0.5) * 0.04, 0.29, 0.65);
    const podAngle = (slotBase + (vFishRand() - 0.5) * 0.045) * Math.PI * 2 + podT * 0.62;
    const podDepth = (vFishRand() * 2 - 1) * 2.35;
    const radFrac = (podR - 0.28) / 0.40;
    const podSpeed = THREE.MathUtils.clamp(0.064 + (1.0 - radFrac) * 0.028 + (vFishRand() - 0.5) * 0.008, 0.056, 0.098);
    const podBankBase = (vFishRand() * 2 - 1) * 0.07;

    for (let j = 0; j < podSize; j++) {
      const rank = j;
      const side = (j % 2 === 0 ? 1 : -1);
      // Staggered echelon trail behind the pod leader
      const angOff = -rank * (0.042 + vFishRand() * 0.024) + (vFishRand() - 0.5) * 0.028;
      const radOff = side * Math.ceil(rank * 0.5) * (0.018 + vFishRand() * 0.014) + (vFishRand() - 0.5) * 0.022;
      const baseRadius = THREE.MathUtils.clamp(podR + radOff, 0.28, 0.68);
      const baseAngle = podAngle + angOff;
      const depthZ = THREE.MathUtils.clamp(podDepth + (vFishRand() * 2 - 1) * 0.72, -3.0, 3.0);
      // Keep intra-pod speed tightly matched so micro-pods stay cohesive indefinitely
      const angularSpeed = THREE.MathUtils.clamp(podSpeed + (vFishRand() - 0.5) * 0.0014, 0.052, 0.098);
      const sizeBias = 1.0 - ((baseRadius - 0.28) / 0.40) * 0.16;
      const fishScale = THREE.MathUtils.clamp(0.66 + vFishRand() * 0.56 * sizeBias + (rank === 0 ? 0.06 : 0.0), 0.62, 1.24);
      const opacity = 0.80 + vFishRand() * 0.16;
      fishInstances.push({
        baseAngle,
        baseRadius,
        depthZ,
        angularSpeed,
        fishScale,
        swimPhase: vFishRand() * Math.PI * 2,
        tailFreq: 1.7 + vFishRand() * 0.9,
        opacity,
        bankJitter: THREE.MathUtils.clamp(podBankBase + (vFishRand() * 2 - 1) * 0.11, -0.16, 0.16),
        yawJitter: (vFishRand() * 2 - 1) * 0.12,
        pitchJitter: (vFishRand() * 2 - 1) * 0.08,
      });
    }
    mainAdded += podSize;
    podCounter++;
  }

  // 120 outer tapering perimeter fish (r ∈ [0.64, 0.84]); leaves r > 0.86 clean open rippling water
  for (let i = 0; i < 120; i++) {
    const baseRadius = 0.64 + Math.pow(vFishRand(), 0.88) * 0.20;
    const baseAngle = vFishRand() * Math.PI * 2;
    const depthZ = (vFishRand() * 2 - 1) * 2.95;
    const angularSpeed = 0.052 + vFishRand() * 0.018;
    const fishScale = 0.62 + vFishRand() * 0.46;
    const opacity = 0.52 + vFishRand() * 0.30;
    fishInstances.push({
      baseAngle,
      baseRadius,
      depthZ,
      angularSpeed,
      fishScale,
      swimPhase: vFishRand() * Math.PI * 2,
      tailFreq: 1.7 + vFishRand() * 0.9,
      opacity,
      bankJitter: (vFishRand() * 2 - 1) * 0.16,
      yawJitter: (vFishRand() * 2 - 1) * 0.12,
      pitchJitter: (vFishRand() * 2 - 1) * 0.08,
    });
  }

  fishInstances.sort((a, b) => a.depthZ - b.depthZ);

  const fishOrbits = new Float32Array(FISH_COUNT * 4);
  const fishStyles = new Float32Array(FISH_COUNT * 4);
  const fishPoses = new Float32Array(FISH_COUNT * 3);
  for (let i = 0; i < FISH_COUNT; i++) {
    const f = fishInstances[i];
    fishOrbits[i * 4] = f.baseAngle;
    fishOrbits[i * 4 + 1] = f.baseRadius;
    fishOrbits[i * 4 + 2] = f.depthZ;
    fishOrbits[i * 4 + 3] = f.angularSpeed;

    fishStyles[i * 4] = f.fishScale;
    fishStyles[i * 4 + 1] = f.swimPhase;
    fishStyles[i * 4 + 2] = f.tailFreq;
    fishStyles[i * 4 + 3] = f.opacity;

    fishPoses[i * 3] = f.bankJitter;
    fishPoses[i * 3 + 1] = f.yawJitter;
    fishPoses[i * 3 + 2] = f.pitchJitter;
  }
  fishGeo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(fishOrbits, 4));
  fishGeo.setAttribute('aStyle', new THREE.InstancedBufferAttribute(fishStyles, 4));
  fishGeo.setAttribute('aPose', new THREE.InstancedBufferAttribute(fishPoses, 3));

  const vortexFishUniforms = {
    uTime: { value: INITIAL_ELAPSED_TIME },
    uVortexScale: { value: new THREE.Vector2(13.4, 10.2) },
    uFishUnit: { value: 0.45 },
  };
  const vortexFishMat = new THREE.ShaderMaterial({
    uniforms: vortexFishUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    vertexShader: `
      attribute vec2 aFishPart;
      attribute vec4 aOrbit;
      attribute vec4 aStyle;
      attribute vec3 aPose;
      uniform float uTime;
      uniform vec2 uVortexScale;
      uniform float uFishUnit;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying vec2 vPosXY;
      varying float vNormRad;
      varying float vDepth01;
      varying float vFinMask;
      varying float vAlpha;

      void main() {
        // Strictly clockwise orbit in camera-aligned vortexFishGroup (+X right, +Y up, +Z camera, -Z surface)
        float theta = aOrbit.x - uTime * aOrbit.w;
        float r = aOrbit.y * (1.0 + 0.028 * sin(uTime * 0.24 + aOrbit.x * 2.0))
          + 0.012 * sin(uTime * 0.43 + aStyle.y);

        float cx = cos(theta) * r * uVortexScale.x;
        float cy = sin(theta) * r * uVortexScale.y;

        // Forward tangent & outward radial unit vectors (guarded against zero length)
        vec3 rawFwd = vec3(sin(theta) * uVortexScale.x, -cos(theta) * uVortexScale.y, 0.0);
        vec3 baseFwd = rawFwd / max(length(rawFwd), 0.0001);
        vec3 rawRad = vec3(cos(theta), sin(theta), 0.0);
        vec3 radOut = rawRad / max(length(rawRad), 0.0001);

        float yawWobble = aPose.y + sin(uTime * 0.62 + aStyle.y) * 0.032;
        float pitchWobble = aPose.z + sin(uTime * 0.48 + aStyle.y * 1.4) * 0.022;
        vec3 fwdPert = baseFwd + radOut * yawWobble + vec3(0.0, 0.0, -pitchWobble);
        vec3 fwd = fwdPert / max(length(fwdPert), 0.0001);

        // Wide-angle dome perspective + natural inward turn bank (-radOut leans dorsal ridge inward toward the core,
        // opening the true 3/4 side profile and vertical deeply-forked crescent tail toward the diver below!)
        float bankAngle = clamp((r - 0.16) * 1.18 + aPose.x, 0.10, 0.82);
        vec3 dorsalRaw = vec3(0.0, 0.0, -cos(bankAngle)) - radOut * sin(bankAngle);
        vec3 latRaw = cross(dorsalRaw, fwd);
        float latLen = length(latRaw);
        vec3 lateral = (latLen > 0.0001) ? (latRaw / latLen) : vec3(0.0, 1.0, 0.0);
        vec3 dorsal = cross(fwd, lateral);

        // True carangiform side-to-side undulation along p.y (rigid head/shoulders, flexing rear & forked tail)
        vec3 p = position;
        float tailT = clamp((0.18 - p.x) / 0.72, 0.0, 1.0);
        float tailW = tailT * tailT;
        float waveArg = uTime * aStyle.z * 6.2831853 + aStyle.y - aFishPart.x * 4.2;
        p.y += sin(waveArg) * 0.095 * tailW;

        // Subtle flank normal bend tracking the lateral body wave
        float waveSlope = cos(waveArg) * (4.2 / 1.02) * 0.095 * tailW
          - sin(waveArg) * 0.095 * (2.0 * tailT / 0.72) * step(0.0001, tailT);
        vec3 nLocal = normal;
        nLocal.x -= nLocal.y * waveSlope;

        float s = aStyle.x * uFishUnit;
        vec3 localPos = vec3(cx, cy, aOrbit.z) + (fwd * p.x + lateral * p.y + dorsal * p.z) * s;
        vec3 nWorldRaw = fwd * nLocal.x + lateral * nLocal.y + dorsal * nLocal.z;
        vWorldNormal = nWorldRaw / max(length(nWorldRaw), 0.0001);

        vec3 toCam = vec3(0.0, 0.0, 19.5) - localPos;
        vViewDir = toCam / max(length(toCam), 0.0001);
        vPosXY = vec2(cx, cy);
        vNormRad = r;
        vDepth01 = clamp((aOrbit.z + 3.0) / 6.0, 0.0, 1.0);
        vFinMask = aFishPart.y;
        vAlpha = aStyle.w;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(localPos, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      varying vec2 vPosXY;
      varying float vNormRad;
      varying float vDepth01;
      varying float vFinMask;
      varying float vAlpha;

      void main() {
        vec3 N = vWorldNormal / max(length(vWorldNormal), 0.0001);
        if (!gl_FrontFacing) N = -N;
        vec3 V = vViewDir / max(length(vViewDir), 0.0001);
        // Light toward Snell's window center & sunlit ocean surface (-Z)
        vec3 lRaw = vec3(-vPosXY * 0.16, -1.0);
        vec3 L = lRaw / max(length(lRaw), 0.0001);

        float ndl = dot(N, L);
        float wrapLit = clamp(ndl * 0.52 + 0.48, 0.0, 1.0);
        float ndv = clamp(abs(dot(N, V)), 0.0, 1.0);
        float fresnel = (1.0 - ndv) * (1.0 - ndv);
        float backlit = 1.0 - smoothstep(0.22, 0.68, vNormRad);
        float sunEdge = clamp(ndl * 0.45 + 0.55, 0.0, 1.0);

        // Deep pelagic slate-navy shadowed underside (slightly warmer charcoal-blue near center, never flat black)
        vec3 baseCore = mix(vec3(0.015, 0.045, 0.084), vec3(0.022, 0.056, 0.096), backlit);
        vec3 flankLitCol = vec3(0.036, 0.098, 0.158);
        vec3 fishCol = mix(baseCore, flankLitCol, wrapLit * (0.28 + 0.34 * backlit));

        // Subtle wet-flank Fresnel rim + delicate backlit fin translucency facing Snell's window
        vec3 rimCol = vec3(0.11, 0.30, 0.46);
        float rimMask = fresnel * sunEdge * (0.35 + 0.65 * backlit);
        float finGlow = vFinMask * backlit * (0.28 + 0.42 * sunEdge + 0.25 * fresnel);
        fishCol = mix(fishCol, rimCol, clamp(rimMask * 0.48 + finGlow * 0.52, 0.0, 0.62));

        // Beer-Lambert underwater depth scatter blending higher/farther fish softly into pelagic water
        vec3 scatterCol = mix(vec3(0.012, 0.042, 0.086), vec3(0.055, 0.165, 0.275), backlit);
        float depthScatter = (1.0 - vDepth01) * 0.48;
        float radialScatter = smoothstep(0.46, 0.86, vNormRad) * 0.56;
        vec3 col = mix(fishCol, scatterCol, clamp(depthScatter + radialScatter, 0.0, 0.78));

        float outerFade = 1.0 - smoothstep(0.74, 0.90, vNormRad);
        float depthAlpha = 0.68 + 0.32 * vDepth01;
        float finAlpha = mix(1.0, 0.76, vFinMask * 0.68);
        float alpha = vAlpha * outerFade * depthAlpha * finAlpha;
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.96));
      }
    `,
  });
  const vortexFishSchool = new THREE.InstancedMesh(fishGeo, vortexFishMat, FISH_COUNT);
  vortexFishSchool.name = 'Clockwise pelagic vortex school';
  vortexFishSchool.frustumCulled = false;
  vortexFishSchool.renderOrder = -5;
  const fishIdentity = new THREE.Matrix4();
  for (let i = 0; i < FISH_COUNT; i++) {
    vortexFishSchool.setMatrixAt(i, fishIdentity);
  }
  vortexFishSchool.instanceMatrix.needsUpdate = true;
  vortexFishGroup.add(vortexFishSchool);

  // Task Layer Draw Call 3 — 110 sunlit micro-bubbles & marine snow (single Points draw call).
  const SNOW_COUNT = 110;
  let vSnowSeed = 73313;
  function vSnowRand() {
    vSnowSeed = (vSnowSeed * 1664525 + 1013904223) >>> 0;
    return vSnowSeed / 4294967296;
  }
  const snowPolar = new Float32Array(SNOW_COUNT * 3);
  const snowAttr = new Float32Array(SNOW_COUNT * 4);
  for (let i = 0; i < SNOW_COUNT; i++) {
    snowPolar[i * 3] = vSnowRand() * Math.PI * 2;
    snowPolar[i * 3 + 1] = 0.06 + Math.pow(vSnowRand(), 0.78) * 0.86;
    snowPolar[i * 3 + 2] = (vSnowRand() * 2 - 1) * 2.6;

    snowAttr[i * 4] = 0.65 + vSnowRand() * 0.70;     // crisp pinpoint radius px
    snowAttr[i * 4 + 1] = 0.22 + vSnowRand() * 0.30; // base alpha
    snowAttr[i * 4 + 2] = 0.008 + vSnowRand() * 0.016; // gentle clockwise eddy speed
    snowAttr[i * 4 + 3] = vSnowRand() * Math.PI * 2; // drift phase
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPolar, 3));
  snowGeo.setAttribute('aSnow', new THREE.BufferAttribute(snowAttr, 4));
  const vortexSnowUniforms = {
    uTime: { value: INITIAL_ELAPSED_TIME },
    uPixelRatio: { value: currentPixelRatio },
    uViewportW: { value: Math.max(1, window.innerWidth) },
    uVortexScale: { value: new THREE.Vector2(13.4, 10.2) },
  };
  const vortexSnowMat = new THREE.ShaderMaterial({
    uniforms: vortexSnowUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `
      attribute vec4 aSnow;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uViewportW;
      uniform vec2 uVortexScale;
      varying float vAlpha;
      varying float vSun;

      void main() {
        // Very subtle clockwise eddy + gentle vertical buoyancy drift
        float theta = position.x - uTime * aSnow.z;
        float r = position.y + 0.012 * sin(uTime * 0.26 + aSnow.w);
        float px = cos(theta) * r * uVortexScale.x + sin(uTime * 0.34 + aSnow.w) * 0.16;
        float rise = mod(aSnow.w * 0.31830989 + uTime * 0.045, 2.0) - 1.0;
        float riseFade = smoothstep(-1.0, -0.62, rise) * (1.0 - smoothstep(0.62, 1.0, rise));
        float py = sin(theta) * r * uVortexScale.y + rise * 0.65;

        float depth01 = clamp((position.z + 2.6) / 5.2, 0.0, 1.0);
        float sunHit = 1.0 - smoothstep(0.08, 0.42, r);
        float outerFade = 1.0 - smoothstep(0.76, 0.94, r);
        float vpScale = clamp(uViewportW / 1440.0, 0.72, 1.25);

        gl_Position = projectionMatrix * modelViewMatrix * vec4(px, py, position.z, 1.0);
        gl_PointSize = clamp(aSnow.x * (1.15 + 0.35 * sunHit) * uPixelRatio * (0.75 + 0.30 * depth01) * vpScale, 1.0, 3.6);
        vSun = sunHit;
        vAlpha = min(0.52, aSnow.y * riseFade * outerFade * (0.72 + 0.46 * sunHit) * (0.58 + 0.42 * depth01));
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vSun;

      void main() {
        float r = length(gl_PointCoord - vec2(0.5)) * 2.0;
        if (r > 1.0) discard;
        float disc = 1.0 - smoothstep(0.12, 0.92, r);
        vec3 col = mix(vec3(0.46, 0.72, 0.86), vec3(0.72, 0.90, 0.96), vSun * 0.78);
        gl_FragColor = vec4(col, disc * vAlpha);
      }
    `,
  });
  const vortexSnowPoints = new THREE.Points(snowGeo, vortexSnowMat);
  vortexSnowPoints.name = 'Sunlit vortex marine snow';
  vortexSnowPoints.frustumCulled = false;
  vortexSnowPoints.renderOrder = -2;
  vortexFishGroup.add(vortexSnowPoints);

  // Calendar Layer Draw Call 1 — Static 4K "Pelagic Bathymetry & Overhead Skylight" backdrop.
  // Single full-viewport clip-space quad, zero animation uniforms, extension-free GLSL ES 1.00.
  const initialCalHeight = Math.max(1, window.innerHeight);
  const calendarBackdropUniforms = {
    uAspect: { value: initialAspect },
    uInvHeightPx: { value: 1.0 / Math.max(1, initialCalHeight * currentPixelRatio) },
  };
  const calendarBackdropMaterial = new THREE.ShaderMaterial({
    uniforms: calendarBackdropUniforms,
    depthTest: false,
    depthWrite: false,
    transparent: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy * 2.0, 0.9999, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uAspect;
      uniform float uInvHeightPx;
      varying vec2 vUv;

      // Analytical bathymetric elevation & exact gradient (h, dh/dp.x, dh/dp.y).
      // Sweeping continental-shelf tilt, broad basin arc, and 5 rotated harmonics.
      vec3 evalBathymetry(vec2 p) {
        float h = dot(p, vec2(0.42, -0.34));
        vec2 g = vec2(0.42, -0.34);

        // Broad continental-shelf rise curving gently across the lower-right abyss
        vec2 bc = p - vec2(0.42, -0.26);
        float bScale = 1.65;
        float bExp = exp(-dot(bc, bc) * bScale);
        h += 0.36 * bExp;
        g += (-0.72 * bScale * bExp) * bc;

        // 4 rotated smooth sinusoidal harmonics for expansive topographic contours
        vec2 k1 = vec2(2.35, 1.48);
        float a1 = dot(p, k1) + 0.42;
        h += 0.165 * sin(a1);
        g += (0.165 * cos(a1)) * k1;

        vec2 k2 = vec2(-1.62, 2.55);
        float a2 = dot(p, k2) - 0.85;
        h += 0.115 * sin(a2);
        g += (0.115 * cos(a2)) * k2;

        vec2 k3 = vec2(3.75, -1.90);
        float a3 = dot(p, k3) + 1.72;
        h += 0.068 * sin(a3);
        g += (0.068 * cos(a3)) * k3;

        vec2 k4 = vec2(-3.20, -3.45);
        float a4 = dot(p, k4) + 0.24;
        h += 0.036 * sin(a4);
        g += (0.036 * cos(a4)) * k4;

        // Smooth C-infinity ridge harmonic lending a delicate trench inflection
        vec2 k5 = vec2(1.45, -3.95);
        float a5 = dot(p, k5) + 2.15;
        float s5 = sin(a5);
        float c5 = cos(a5);
        float ab5 = sqrt(s5 * s5 + 0.08);
        h += -0.042 * ab5;
        g += (-0.042 * (s5 * c5) / ab5) * k5;

        return vec3(h, g.x, g.y);
      }

      // Precision-stable hash free of trig banding across 4K displays
      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        // Base depth-zone pelagic canvas (Morning -> Afternoon -> Evening)
        vec3 cMorning = vec3(0.016, 0.067, 0.141);   // #041124
        vec3 cAfternoon = vec3(0.008, 0.031, 0.078); // #020814 (--abyss-void)
        vec3 cEvening = vec3(0.004, 0.020, 0.047);   // #01050c
        vec3 col = mix(cEvening, cAfternoon, smoothstep(0.0, 0.52, vUv.y));
        col = mix(col, cMorning, smoothstep(0.46, 1.0, vUv.y));

        // Overhead atmospheric skylight above main timeline pane, tapering out by mid-afternoon
        vec2 skyDelta = vec2((vUv.x - 0.63) * uAspect, vUv.y - 1.06);
        vec2 skyScaled = skyDelta * vec2(0.78, 1.05);
        float skyBloom = exp(-dot(skyScaled, skyScaled) * 2.65) * smoothstep(0.32, 0.96, vUv.y);
        col += vec3(0.032, 0.118, 0.195) * skyBloom;

        // Faint secondary abyssal horizon lift in far lower-right
        vec2 liftDelta = vec2((vUv.x - 0.86) * uAspect, vUv.y - 0.14);
        vec2 liftScaled = liftDelta * vec2(0.90, 1.12);
        float horizonLift = exp(-dot(liftScaled, liftScaled) * 3.4) * 0.35;
        col += vec3(0.016, 0.064, 0.116) * horizonLift;

        // Subtle left rail quiet zone (~10% deeper toward #010610)
        float railQuiet = 1.0 - smoothstep(0.16, 0.34, vUv.x);
        col = mix(col, vec3(0.004, 0.024, 0.063), 0.10 * railQuiet);

        // Isotropic pixel-exact 1px anti-aliased bathymetric contours (zero fwidth/dFdx/dFdy)
        vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
        vec3 elev = evalBathymetry(p);
        float gradLen = length(elev.yz);

        float minorFreq = 11.5;
        float dMin = abs(fract(elev.x * minorFreq + 0.5) - 0.5) / max(gradLen * minorFreq * uInvHeightPx, 0.0001);
        float minorLine = 1.0 - smoothstep(0.45, 1.45, dMin);

        float majorFreq = minorFreq * 0.25;
        float dMaj = abs(fract(elev.x * majorFreq + 0.5) - 0.5) / max(gradLen * majorFreq * uInvHeightPx, 0.0001);
        float majorLine = 1.0 - smoothstep(0.55, 1.65, dMaj);

        float lineAlpha = max(minorLine * 0.048, majorLine * 0.088);

        // Spatial restraint mask: fade sidebar rail, hush upper-mid event area, soften outer borders
        float railMask = smoothstep(0.24, 0.52, vUv.x);
        float eventHush = 1.0 - 0.55 * exp(-(
          ((vUv.x - 0.55) * (vUv.x - 0.55)) / 0.09 +
          ((vUv.y - 0.65) * (vUv.y - 0.65)) / 0.08
        ));
        float sweepBoost = 0.72 + 0.42 * exp(-(
          ((vUv.x - 0.84) * (vUv.x - 0.84)) / 0.14 +
          ((vUv.y - 0.24) * (vUv.y - 0.24)) / 0.14
        ));
        float edgeMask =
          smoothstep(0.0, 0.06, vUv.x) * (1.0 - smoothstep(0.95, 1.0, vUv.x)) *
          smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.95, 1.0, vUv.y));
        float contourMask = clamp(railMask * eventHush * sweepBoost * edgeMask, 0.0, 1.15);

        vec3 contourTint = mix(vec3(0.56, 0.80, 0.94), vec3(0.404, 0.773, 0.910), clamp(skyBloom * 0.85, 0.0, 1.0));
        col = mix(col, contourTint, clamp(lineAlpha * contourMask, 0.0, 0.12));

        // Tactile matte micro-grain (+-0.0045) + anti-banding dither (+-0.5/255)
        vec2 fp = mod(gl_FragCoord.xy, 512.0);
        float grain = (hash12(fp) - 0.5) * 0.009;
        float dither = (hash12(fp + vec2(17.13, 31.71)) - 0.5) / 255.0;
        col = clamp(col + grain + dither, 0.0, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const calendarBackdropMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), calendarBackdropMaterial);
  calendarBackdropMesh.name = 'Pelagic bathymetry calendar backdrop';
  calendarBackdropMesh.frustumCulled = false;
  calendarBackdropMesh.renderOrder = -10;
  calendarLayer.add(calendarBackdropMesh);

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let prefersReducedMotion = Boolean(reducedMotionQuery && reducedMotionQuery.matches);

  const isStaticView = (view) => view === 'speed' || view === 'calendar' || (view === 'tasks' && prefersReducedMotion);
  function renderStaticFrame() {
    if (api.active && !document.hidden) {
      renderer.render(scene, camera);
    }
  }
  taskLayer.visible = activeView === 'tasks';
  calendarLayer.visible = activeView === 'calendar';
  timerLayer.visible = activeView === 'timer';
  stars.visible = activeView === 'timer' || activeView === 'speed';
  api.active = true;
  document.body.classList.add('has-webgl-ocean');

  if (reducedMotionQuery) {
    const handleReducedMotionChange = (event) => {
      prefersReducedMotion = Boolean(event.matches);
      lastRenderAt = 0;
      if (isStaticView(activeView)) {
        stop();
        renderStaticFrame();
      } else {
        start();
      }
    };
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', handleReducedMotionChange);
    } else if (typeof reducedMotionQuery.addListener === 'function') {
      reducedMotionQuery.addListener(handleReducedMotionChange);
    }
  }

  let frameId = 0;
  let elapsedTime = INITIAL_ELAPSED_TIME;
  let lastTime = 0;
  let lastRenderAt = 0;
  // ~30 fps is silky-smooth for slow deep-sea drifting while drastically reducing GPU/battery draw.
  // Under prefers-reduced-motion, step down to a calm ~12 fps cadence to further save battery.
  const FRAME_INTERVAL = 1000 / 32;
  const TASKS_FRAME_INTERVAL = 1000 / 30;
  const REDUCED_FRAME_INTERVAL = 1000 / 12;
  let whaleLayout = { baseScale: 0.72, baseY: 0.1, z: -0.35, halfW: 7.9, compact: false };
  // Real humpback cruising stroke frequency ~0.27 Hz (one full up/down beat every ~3.7s).
  // State integrates actual thrust -> surge -> glide velocity along a curved migration path.
  const whaleState = {
    x: -4.4,
    y: 0.15,
    dir: 1,            // +1 heading right, -1 heading left
    heading: 0.08,     // world pitch angle tracking velocity tangent
    speed: 1.05,
    strokePhase: 0.4,
    passY: 0.15,
    passAmp: 1.15,
    passFreq: 0.24,
    passPhase: 0.3,
    passScaleMult: 1.0,
    passDepthTint: 0.0,
    passZ: -0.35,
  };
  function initWhalePass(dir, firstPass) {
    const compact = whaleLayout.compact;
    whaleState.dir = dir;
    whaleState.passDepthTint = firstPass ? 0.0 : (Math.random() * 0.14);
    whaleState.passScaleMult = firstPass ? 1.0 : (0.82 + Math.random() * 0.26);
    whaleState.passZ = firstPass ? -0.35 : (-0.35 - Math.random() * 1.1);
    whaleState.passY = compact ? -3.65 : ((Math.random() - 0.5) * 1.9);
    whaleState.passAmp = compact ? 0.35 : (0.85 + Math.random() * 0.85);
    whaleState.passFreq = compact ? 0.42 : (0.20 + Math.random() * 0.10);
    whaleState.passPhase = Math.random() * Math.PI * 2;
    const scale = whaleLayout.baseScale * whaleState.passScaleMult;
    const displayW = whaleWidth * scale;
    const margin = whaleLayout.halfW + displayW * 0.66;
    if (firstPass) {
      // Open cleanly on the left side gliding gracefully toward the frosted glass card
      whaleState.x = compact ? -whaleLayout.halfW * 0.6 : -whaleLayout.halfW * 0.58;
      whaleState.passY = compact ? -3.65 : 0.18;
      whaleState.passAmp = compact ? 0.3 : 1.05;
      whaleState.passFreq = 0.23;
      whaleState.passPhase = 0.55;
      whaleState.y = whaleState.passY + Math.sin(whaleState.x * whaleState.passFreq + whaleState.passPhase) * whaleState.passAmp;
      whaleState.heading = Math.atan2(
        Math.cos(whaleState.x * whaleState.passFreq + whaleState.passPhase) * whaleState.passAmp * whaleState.passFreq,
        1
      );
      whaleState.speed = compact ? 0.55 : 1.08;
    } else {
      whaleState.x = -dir * margin;
      whaleState.y = whaleState.passY + Math.sin(whaleState.x * whaleState.passFreq + whaleState.passPhase) * whaleState.passAmp;
      whaleState.heading = 0;
      whaleState.speed = compact ? 0.55 : 1.02;
    }
    whaleUniforms.uDepthTint.value = whaleState.passDepthTint;
  }
  function updateWhaleFrustum() {
    const dist = camera.position.z - whaleState.passZ;
    const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * dist;
    whaleLayout.halfW = halfH * camera.aspect;
  }
  const _camDir = new THREE.Vector3();
  const _camUp = new THREE.Vector3();
  function syncPixelRatio(forceResize = false) {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const pr = getTargetPixelRatio();
    const prChanged = pr !== currentPixelRatio;
    if (prChanged) {
      currentPixelRatio = pr;
      renderer.setPixelRatio(pr);
    }
    if (prChanged || forceResize) {
      renderer.setSize(width, height, false);
    }
    if (vortexSnowUniforms.uPixelRatio.value !== pr) {
      vortexSnowUniforms.uPixelRatio.value = pr;
    }
    calendarBackdropUniforms.uInvHeightPx.value = 1.0 / Math.max(1, height * pr);
    return { width, height, prChanged };
  }

  function resize(skipRender = false) {
    const { width, height } = syncPixelRatio(true);
    const aspect = Math.max(0.25, width / height);
    camera.aspect = aspect;
    camera.position.z = width < 650 ? 16.7 : 15.4;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    const compact = width < 760;
    const wide = width >= 1320;

    vortexBackdropUniforms.uAspect.value = aspect;
    calendarBackdropUniforms.uAspect.value = aspect;

    // Anchor the 3D fish vortex & snow along the camera's forward ray at dist = 19.5,
    // nudged by -0.01 * frustumHeight so local (0,0,0) aligns strictly to vUv = (0.50, 0.49).
    const VORTEX_DIST = 19.5;
    camera.getWorldDirection(_camDir);
    _camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const vortexHalfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * VORTEX_DIST;
    const vortexHalfW = vortexHalfH * aspect;
    vortexFishGroup.position
      .copy(camera.position)
      .addScaledVector(_camDir, VORTEX_DIST)
      .addScaledVector(_camUp, -0.01 * 2.0 * vortexHalfH);
    vortexFishGroup.quaternion.copy(camera.quaternion);

    const vortexScaleX = Math.min(vortexHalfH * 2.12, vortexHalfW * 1.90);
    const vortexScaleY = Math.min(vortexHalfH * 1.62, vortexHalfW * 1.65);
    vortexFishUniforms.uVortexScale.value.set(vortexScaleX, vortexScaleY);
    vortexSnowUniforms.uVortexScale.value.set(vortexScaleX, vortexScaleY);

    const sizeRatio = THREE.MathUtils.clamp(Math.min(vortexHalfH, vortexHalfW) / vortexHalfH, 0.52, 1.0);
    vortexFishUniforms.uFishUnit.value = 0.45 * sizeRatio;
    vortexSnowUniforms.uViewportW.value = width;

    if (referenceWhale) {
      whaleLayout.compact = compact;
      whaleLayout.baseScale = compact ? 0.54 : (wide ? 0.72 : 0.62);
      whaleLayout.baseY = compact ? -3.65 : 0.1;
      updateWhaleFrustum();
    }
    if (!skipRender && isStaticView(activeView)) {
      renderStaticFrame();
    }
  }
  resize(true);
  initWhalePass(1, true);
  window.addEventListener('resize', () => resize(), { passive: true });

  function render(now) {
    frameId = 0;
    if (document.hidden || !api.active || isStaticView(activeView)) return;
    const targetInterval = activeView === 'tasks'
      ? TASKS_FRAME_INTERVAL - 1.5
      : (prefersReducedMotion ? REDUCED_FRAME_INTERVAL : FRAME_INTERVAL);
    if (lastRenderAt && now - lastRenderAt < targetInterval) {
      frameId = requestAnimationFrame(render);
      return;
    }
    lastRenderAt = now;
    const maxDt = prefersReducedMotion ? 0.1 : 0.06;
    const rawDt = lastTime ? (now - lastTime) / 1000 : 0;
    const dt = Math.min(maxDt, Math.max(0, rawDt));
    lastTime = now;
    elapsedTime += dt * (prefersReducedMotion ? 0.12 : 1);
    const time = elapsedTime;

    if (activeView === 'tasks') {
      vortexBackdropUniforms.uTime.value = time;
      vortexFishUniforms.uTime.value = time;
      vortexSnowUniforms.uTime.value = time;
    } else if (activeView === 'timer') {
      const motionAmount = prefersReducedMotion ? 0.22 : 1;
      if (referenceWhale.visible) {
        updateWhaleFrustum();
        const scale = whaleLayout.baseScale * whaleState.passScaleMult;
        const displayW = whaleWidth * scale;
        const exitEdge = whaleLayout.halfW + displayW * 0.68;

        // 1) Advance fluke stroke at real adult humpback cruising cadence (~0.27 Hz = ~3.7s/beat)
        const strokeOmega = (Math.PI * 2 * 0.27) * (prefersReducedMotion ? 0.35 : 1);
        whaleState.strokePhase += strokeOmega * dt;

        // 2) Stroke -> Surge -> Glide physics: thrust spikes on downstroke & upstroke,
        //    then water drag smoothly decays speed during the weightless coast between kicks.
        const flukeVel = Math.cos(whaleState.strokePhase - 3.0);
        const thrust = Math.pow(Math.abs(flukeVel), 1.55);
        const baseCruise = (whaleLayout.compact ? 0.56 : 1.04) * (prefersReducedMotion ? 0.32 : 1);
        const targetSpeed = baseCruise * (0.72 + 0.68 * thrust);
        const speedDamp = 1 - Math.exp(-dt * 2.6);
        whaleState.speed += (targetSpeed - whaleState.speed) * speedDamp;

        // 3) Integrate curved dive-and-rise migration trajectory so the nose ALWAYS points where it swims!
        const pathArg = whaleState.x * whaleState.passFreq + whaleState.passPhase;
        const targetY = whaleState.passY + Math.sin(pathArg) * whaleState.passAmp;
        const pathSlope = Math.cos(pathArg) * whaleState.passAmp * whaleState.passFreq;
        const yCorrection = (targetY - whaleState.y) * 0.45;
        const targetHeading = THREE.MathUtils.clamp(
          Math.atan2(pathSlope + yCorrection, 1.0),
          -0.29,
          0.29
        );
        whaleState.heading += (targetHeading - whaleState.heading) * (1 - Math.exp(-dt * 2.0));

        whaleState.x += Math.cos(whaleState.heading) * whaleState.speed * dt * whaleState.dir;
        whaleState.y += Math.sin(whaleState.heading) * whaleState.speed * dt * whaleState.dir;

        // Once the trailing tail tip clears the far edge, start a fresh organic pass in the opposite direction
        if (whaleState.dir > 0 && whaleState.x > exitEdge) {
          initWhalePass(-1, false);
        } else if (whaleState.dir < 0 && whaleState.x < -exitEdge) {
          initWhalePass(1, false);
        }

        // Apply world transform: body pitch tracks velocity tangent + subtle heavy-chest counter-recoil
        const chestRecoil = -Math.sin(whaleState.strokePhase - 0.55) * 0.042 * motionAmount;
        referenceWhale.scale.set(scale * whaleState.dir, scale, scale);
        referenceWhale.position.set(whaleState.x, whaleState.y, whaleState.passZ);
        referenceWhale.rotation.z = (whaleState.heading * whaleState.dir + chestRecoil) * whaleState.dir;
        referenceWhale.rotation.y = Math.sin(time * 0.22) * 0.065 * motionAmount * whaleState.dir;
        referenceWhale.rotation.x = Math.cos(time * 0.25) * 0.025 * motionAmount;

        // Update underwater caustic shader uniforms
        whaleUniforms.uTime.value = time;
        whaleUniforms.uMotion.value = motionAmount;

        // 4) True volume-preserving articulated cetacean spine deformation (64x28 mesh)
        const du = 0.015;
        for (let vertex = 0; vertex < whalePositions.count; vertex++) {
          const offset = vertex * 3;
          const u = whaleUvs[vertex * 2];
          const v = whaleUvs[vertex * 2 + 1];
          const bx = whaleBasePositions[offset];
          const by = whaleBasePositions[offset + 1];

          // Exact anatomical spine curve & local dorsoventral flexion angle
          const spineY0 = whaleSpineLocalY(u);
          const waveY = evalSpineOffset(u, whaleState.strokePhase, motionAmount);
          const waveYNext = evalSpineOffset(Math.min(1, u + du), whaleState.strokePhase, motionAmount);
          const slope = (waveYNext - waveY) / (du * whaleWidth);
          const theta = Math.atan(slope);

          // Rotate cross-section offset strictly perpendicular to local spine tangent (no rubbery pinching!)
          const n = by - spineY0;
          let dx = -n * Math.sin(theta);
          let dy = waveY + n * Math.cos(theta) - n;

          // Independent wing-like pectoral fin feathering (lagging behind body stroke!)
          const isUpperFin = (u > 0.32 && u < 0.65 && v > 0.64);
          const isLowerFin = (u > 0.32 && u < 0.61 && v < 0.30);
          let finZ = 0;
          if (isUpperFin) {
            const distFromShoulder = Math.hypot((u - 0.62) * 1.4, (v - 0.66) * 1.25);
            const finW = THREE.MathUtils.clamp((distFromShoulder - 0.06) / 0.36, 0, 1);
            const finPhase = whaleState.strokePhase - 1.25 - distFromShoulder * 2.1;
            dy += Math.sin(finPhase) * 0.24 * finW * motionAmount;
            dx -= Math.cos(finPhase) * 0.08 * finW * motionAmount;
            finZ = Math.cos(finPhase) * 0.26 * finW * motionAmount;
          } else if (isLowerFin) {
            const distFromShoulder = Math.hypot((u - 0.57) * 1.35, (v - 0.28) * 1.35);
            const finW = THREE.MathUtils.clamp((distFromShoulder - 0.05) / 0.30, 0, 1);
            const finPhase = whaleState.strokePhase - 1.05 - distFromShoulder * 1.9;
            dy += Math.sin(finPhase) * 0.16 * finW * motionAmount;
            dx -= Math.cos(finPhase) * 0.06 * finW * motionAmount;
            finZ = -Math.cos(finPhase) * 0.22 * finW * motionAmount;
          }

          // Subtle 3D volumetric wave depth along body
          const sTail = THREE.MathUtils.clamp((0.64 - u) / 0.56, 0, 1);
          const dz = Math.sin(whaleState.strokePhase - sTail * 2.1) * 0.09 * sTail * motionAmount + finZ;

          whalePositions.array[offset] = bx + dx;
          whalePositions.array[offset + 1] = by + dy;
          whalePositions.array[offset + 2] = whaleBasePositions[offset + 2] + dz;
        }
        whalePositions.needsUpdate = true;

        // 5) Shed delicate wake micro-bubbles off the TRUE animated tail fluke position during power strokes
        const flukeLocalY = evalSpineOffset(0.06, whaleState.strokePhase, motionAmount) + whaleSpineLocalY(0.06);
        const flukeLocalX = -0.45 * whaleWidth;
        const rot = referenceWhale.rotation.z;
        const cosR = Math.cos(rot);
        const sinR = Math.sin(rot);
        const sx = flukeLocalX * scale * whaleState.dir;
        const sy = flukeLocalY * scale;
        const flukeWorldX = whaleState.x + (sx * cosR - sy * sinR);
        const flukeWorldY = whaleState.y + (sx * sinR + sy * cosR);

        wakeSpawnTimer -= dt * (0.45 + thrust * 1.55);
        let wakeSpawned = false;
        if (wakeSpawnTimer <= 0 && motionAmount > 0.3) {
          wakeSpawnTimer = 0.095;
          spawnWakeMote(
            flukeWorldX,
            flukeWorldY,
            whaleState.passZ - 0.12,
            -whaleState.dir * (0.12 + thrust * 0.28),
            -flukeVel * 0.14,
            0.48 + thrust * 0.62
          );
          wakeSpawned = true;
        }
        let wakeActive = wakeSpawned;
        for (let i = 0; i < WAKE_COUNT; i++) {
          if (wakeLife[i] <= 0) continue;
          wakeActive = true;
          wakeAge[i] += dt;
          if (wakeAge[i] >= wakeLife[i]) {
            wakeAlpha[i] = 0;
            wakeLife[i] = 0;
            continue;
          }
          const p = wakeAge[i] / wakeLife[i];
          wakePositions[i * 3] += wakeVel[i].x * dt;
          wakePositions[i * 3 + 1] += wakeVel[i].y * dt;
          wakePositions[i * 3 + 2] += wakeVel[i].z * dt;
          wakeVel[i].x *= 1 - dt * 0.7;
          wakeVel[i].y = wakeVel[i].y * (1 - dt * 0.5) + 0.03 * dt;
          wakeAlpha[i] = Math.sin(p * Math.PI) * 0.62 * (1 - p * 0.5);
        }
        if (wakeActive) {
          wakeGeometry.attributes.position.needsUpdate = true;
          wakeGeometry.attributes.aAlpha.needsUpdate = true;
        }
        if (wakeSpawned) {
          wakeGeometry.attributes.aSize.needsUpdate = true;
        }
      } else if (whales && whales.group.visible) {
        whales.update(time, dt);
      }
    }
    renderer.render(scene, camera);
    frameId = requestAnimationFrame(render);
  }

  function stop() {
    if (frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    }
    lastTime = 0;
    lastRenderAt = 0;
  }

  function start() {
    if (!frameId && !document.hidden && api.active && !isStaticView(activeView)) {
      lastTime = 0;
      lastRenderAt = 0;
      frameId = requestAnimationFrame(render);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stop();
    } else if (isStaticView(activeView)) {
      renderStaticFrame();
    } else {
      start();
    }
  });
  if (isStaticView(activeView)) {
    renderStaticFrame();
  } else {
    start();
  }

  api.setView = (view) => {
    activeView = view;
    taskLayer.visible = view === 'tasks';
    calendarLayer.visible = view === 'calendar';
    timerLayer.visible = view === 'timer';
    stars.visible = view === 'timer' || view === 'speed';
    if (!api.active) return;
    const { prChanged } = syncPixelRatio(false);
    if (isStaticView(view)) {
      stop();
      renderStaticFrame();
      return;
    }
    if (view === 'timer') {
      initWhalePass(1, true);
      if (whales) whales.reset && whales.reset();
    }
    if (prChanged && !document.hidden) {
      lastRenderAt = 0;
      renderer.render(scene, camera);
    }
    start();
  };
  window.OceanFX = api;

  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    api.active = false;
    stop();
    document.body.classList.remove('has-webgl-ocean');
  });

  renderer.domElement.addEventListener('webglcontextrestored', () => {
    api.active = true;
    document.body.classList.add('has-webgl-ocean');
    resize(true);
    if (isStaticView(activeView)) {
      renderStaticFrame();
    } else {
      start();
    }
  });
})();
