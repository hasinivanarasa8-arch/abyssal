/* Abyssal's local WebGL scene controller. Requires the pinned local Three.js build. */
(function () {
  let activeView = document.body.dataset.view || 'tasks';
  const api = {
    active: false,
    setView(view) {
      if (!api.active) return;
    },
    setSpeedTesting() {},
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
  taskLayer.name = 'Tasks sea sparkle layer';
  const calendarLayer = new THREE.Group();
  calendarLayer.name = 'Calendar pelagic backdrop layer';
  const attendanceLayer = new THREE.Group();
  attendanceLayer.name = 'Attendance dither dunes layer';
  const timerLayer = new THREE.Group();
  const stars = new THREE.Group();
  scene.add(taskLayer, calendarLayer, attendanceLayer, timerLayer, stars);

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

  // Seeded non-zero time offset so reduced-motion renders a calm initial frame immediately.
  const INITIAL_ELAPSED_TIME = 14.0;
  const initialWidth = Math.max(1, window.innerWidth);
  const initialHeight = Math.max(1, window.innerHeight);
  const initialAspect = Math.max(0.25, initialWidth / initialHeight);

  // Tasks Layer — Pure Minimal Abyssal Sea Sparkle (2-pass quarter-res wake + carved stipple shader).
  // Strictly WebGL1 + WebGL2 safe GLSL ES 1.00 (zero bitwise ops, zero derivatives, pure float hashes).
  function createSeaWakeTarget(w, h) {
    return new THREE.WebGLRenderTarget(w, h, {
      type: THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: false,
      stencilBuffer: false,
    });
  }
  const initialWakeW = Math.max(64, Math.round(initialWidth * 0.25));
  const initialWakeH = Math.max(64, Math.round(initialHeight * 0.25));
  const seaWakeA = createSeaWakeTarget(initialWakeW, initialWakeH);
  const seaWakeB = createSeaWakeTarget(initialWakeW, initialWakeH);
  let seaWakeRead = seaWakeA;
  let seaWakeWrite = seaWakeB;

  const seaWakeScene = new THREE.Scene();
  const seaWakeCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const seaWakeUniforms = {
    uPrevWake: { value: seaWakeRead.texture },
    uSize: { value: new THREE.Vector2(initialWidth, initialHeight) },
    uTime: { value: INITIAL_ELAPSED_TIME },
    uDt: { value: 0.016 },
    uPointerWas: { value: new THREE.Vector2(-1000, -1000) },
    uPointerAt: { value: new THREE.Vector2(-1000, -1000) },
    uPointerState: { value: new THREE.Vector4(0, 0, 0, 0) },
    uRipple: { value: new THREE.Vector4(-1000, -1000, 0, 0) },
  };
  const seaWakeMaterial = new THREE.ShaderMaterial({
    uniforms: seaWakeUniforms,
    depthTest: false,
    depthWrite: false,
    transparent: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uPrevWake;
      uniform vec2 uSize;
      uniform float uTime;
      uniform float uDt;
      uniform vec2 uPointerWas;
      uniform vec2 uPointerAt;
      uniform vec4 uPointerState;
      uniform vec4 uRipple;
      varying vec2 vUv;

      float hash21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float farFromStretch(vec2 q, vec2 a, vec2 b) {
        vec2 ab = b - a;
        float lenSq = dot(ab, ab);
        float t = (lenSq > 0.0001) ? clamp(dot(q - a, ab) / max(lenSq, 0.0001), 0.0, 1.0) : 0.0;
        return length(q - (a + ab * t));
      }

      void main() {
        vec2 size = max(uSize, vec2(1.0));
        vec2 q = vec2(vUv.x * size.x, (1.0 - vUv.y) * size.y);

        // Slow organic ocean eddies advect previous wake buffer
        vec2 eddy = vec2(
          sin(q.y * 0.021 + uTime * 0.30) + 0.6 * sin(q.y * 0.047 - uTime * 0.40 + q.x * 0.013),
          cos(q.x * 0.019 - uTime * 0.25) + 0.6 * cos(q.x * 0.043 + uTime * 0.35 - q.y * 0.011)
        ) * 14.0 + vec2(2.8, 0.0);
        vec2 sampleUv = clamp(vUv - vec2(eddy.x, -eddy.y) * uDt / size, 0.002, 0.998);
        vec4 was = texture2D(uPrevWake, sampleUv);

        float stir = was.r * exp(-uDt / 2.6);
        float drift = was.g * exp(-uDt / 5.2);
        float rippleSpark = was.b * exp(-uDt / 0.45);
        float rippleRing = was.a * exp(-uDt / 0.14);

        // Center column hush behind centered .view--tasks task list
        float halfCol = min(size.x * 0.44, 520.0);
        float margin = smoothstep(halfCol - 90.0, halfCol + 110.0, abs(q.x - size.x * 0.5));
        float hush = 0.34 + 0.66 * margin;

        // Cursor stretch stamp (only when moving > 0.4px or pressed)
        float moved = step(0.4, length(uPointerAt - uPointerWas));
        float stampActive = max(uPointerState.x * moved, uPointerState.y);
        float d = farFromStretch(q, uPointerWas, uPointerAt);
        float reach = 13.0 + 9.0 * uPointerState.y;
        float power = (0.78 + 0.52 * uPointerState.y) * hush;
        stir = max(stir, power * stampActive * exp(-d / reach));
        drift = max(drift, stir * 0.68);

        // Expanding ripple ring on click / hold
        float ringDist = abs(length(q - uRipple.xy) - (14.0 + 78.0 * uRipple.z));
        float alive = uRipple.w * exp(-uRipple.z * 0.95) * hush;
        rippleSpark = max(rippleSpark, 0.72 * alive * exp(-ringDist / 4.2));
        rippleRing = max(rippleRing, alive * exp(-ringDist / 3.2));

        // Unbiased 1-LSB temporal dither on non-zero channels prevents 8-bit ping-pong decay stalling
        vec4 outVal = vec4(stir, drift, rippleSpark, rippleRing);
        float d1 = (hash21(gl_FragCoord.xy + vec2(fract(uTime * 17.3) * 211.0, 11.7)) - 0.5) / 255.0;
        float d2 = (hash21(gl_FragCoord.xy + vec2(37.1, fract(uTime * 23.1) * 193.0)) - 0.5) / 255.0;
        vec4 dither = vec4(d1, d2, -d1, -d2) * step(vec4(0.001), outVal);
        gl_FragColor = clamp(outVal + dither, 0.0, 1.0);
      }
    `,
  });
  const seaWakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), seaWakeMaterial);
  seaWakeQuad.frustumCulled = false;
  seaWakeScene.add(seaWakeQuad);

  const seaSparkleUniforms = {
    uTime: { value: INITIAL_ELAPSED_TIME },
    uSize: { value: new THREE.Vector2(initialWidth, initialHeight) },
    uDpr: { value: currentPixelRatio },
    uAspect: { value: initialAspect },
    uWake: { value: seaWakeRead.texture },
  };
  const seaSparkleMaterial = new THREE.ShaderMaterial({
    uniforms: seaSparkleUniforms,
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
      uniform vec2 uSize;
      uniform float uDpr;
      uniform float uAspect;
      uniform sampler2D uWake;
      varying vec2 vUv;

      float hash21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      vec3 hash23(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
        p3 += dot(p3, p3.yxz + 33.33);
        return fract((p3.xxy + p3.yzz) * p3.zyx);
      }

      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float cutOf(float val, float aa) {
        return smoothstep(-aa, aa, val);
      }

      void main() {
        vec2 size = max(uSize, vec2(1.0));
        vec2 q = vec2(vUv.x * size.x, (1.0 - vUv.y) * size.y);
        float pxCss = 1.0 / max(uDpr, 1.0);
        float sharp = max(0.75, 1.15 * pxCss);

        // Center-column hush behind centered .view--tasks task list
        float halfCol = min(size.x * 0.44, 520.0);
        float margin = smoothstep(halfCol - 90.0, halfCol + 110.0, abs(q.x - size.x * 0.5));
        float quiet = 0.34 + 0.66 * margin;

        // 1. Exact Abyssal Pelagic Gradient (matching Calendar / Attendance / Speed)
        vec3 cTop = vec3(0.016, 0.067, 0.141); // #041124
        vec3 cMid = vec3(0.008, 0.031, 0.078); // #020814 (--abyss-void)
        vec3 cBot = vec3(0.004, 0.020, 0.047); // #01050c
        vec3 col = mix(cBot, cMid, smoothstep(0.0, 0.52, vUv.y));
        col = mix(col, cTop, smoothstep(0.46, 1.0, vUv.y));

        // Subtle overhead skylight bloom matching Calendar's pelagic light
        vec2 skyDelta = vec2((vUv.x - 0.52) * uAspect, vUv.y - 1.06);
        vec2 skyScaled = skyDelta * vec2(0.76, 1.05);
        float skyBloom = exp(-dot(skyScaled, skyScaled) * 2.55) * smoothstep(0.30, 0.96, vUv.y);
        col += vec3(0.028, 0.104, 0.176) * skyBloom;

        // Very faint lower-right horizon lift
        vec2 liftDelta = vec2((vUv.x - 0.86) * uAspect, vUv.y - 0.14);
        vec2 liftScaled = liftDelta * vec2(0.90, 1.12);
        float horizonLift = exp(-dot(liftScaled, liftScaled) * 3.4) * 0.28;
        col += vec3(0.014, 0.056, 0.104) * horizonLift;

        // Sample interactive wake buffer
        vec4 stirred = texture2D(uWake, vUv);

        // 2. Slate Swell Cuts, Drifting Current Nicks & Thin Ripple Rings
        float rowH = 56.0;
        float yLifted = q.y - 5.5 * stirred.r;
        float row = floor(yLifted / rowH);
        float side = (mod(row, 2.0) < 0.5) ? 1.0 : -1.0;
        float rowY = fract(yLifted / rowH) - 0.5;
        float xs = q.x + side * uTime * 4.5 + row * 131.0;

        float cellW = 260.0;
        float colId = floor(xs / cellW);
        vec3 sr = hash23(vec2(colId, row + 19.0));
        float localX = (fract(xs / cellW) - 0.5) * cellW;
        float swayY = sin(xs * 0.012 + row * 1.7 + uTime * 0.18 * side) * 6.5;
        float halfLen = 58.0 + sr.x * 46.0;
        float uLens = localX / halfLen;
        float archY = (1.0 - clamp(uLens * uLens, 0.0, 1.0)) * (3.2 + sr.y * 2.2) * side;
        float dySwell = rowY * rowH + (sr.z - 0.5) * 14.0 + swayY - archY;
        float lensEnv = max(0.0, 1.0 - uLens * uLens);
        float thickness = (1.35 + sr.y * 1.15) * lensEnv * sqrt(lensEnv);
        float swell = step(0.18, sr.x) * cutOf(thickness - abs(dySwell), sharp * 0.9) * smoothstep(0.0, sharp * 0.65, thickness);

        // Short drifting current nicks on a 48 x 19 lattice (2.0 px/s)
        vec2 nickCell = vec2(48.0, 19.0);
        vec2 nq = q + vec2(uTime * 2.0, 0.0);
        vec2 nId = floor(nq / nickCell);
        vec3 nr = hash23(nId + vec2(71.3, 13.9));
        vec2 nLocal = (fract(nq / nickCell) - 0.5) * nickCell;
        vec2 np = nLocal - (nr.xy - 0.5) * vec2(22.0, 7.0);
        float tilt = (nr.z - 0.5) * 0.22;
        float ct = cos(tilt);
        float st = sin(tilt);
        vec2 nrp = vec2(ct * np.x - st * np.y, st * np.x + ct * np.y);
        float nickLen = 4.5 + nr.x * 5.5;
        float nu = nrp.x / nickLen;
        float nickThick = 0.85 * max(0.0, 1.0 - nu * nu);
        float nick = step(0.58, nr.z) * cutOf(nickThick - abs(nrp.y), sharp * 0.85) * smoothstep(0.0, sharp * 0.55, nickThick);

        float rings = cutOf((stirred.a - 0.32) * 6.0, sharp);

        vec3 cSlate = vec3(0.038, 0.125, 0.228);
        col = mix(col, cSlate, max(max(swell * 0.42, rings * 0.65), nick * 0.34));

        // 3. Three-Tier Carved Stipple Bioluminescence
        vec2 ql = q + vec2(1.4, -1.0);
        float cloudA = vnoise(ql * 0.0042 + vec2(uTime * 0.018, -uTime * 0.009));
        float cloudB = vnoise(ql * 0.0088 - vec2(uTime * 0.013, uTime * 0.010));
        float planktonCloud = smoothstep(0.42, 0.84, cloudA * 0.65 + cloudB * 0.35);

        // Slow diagonal tide-breath front sweeping smoothly every ~115s
        float diag = vUv.x * 0.78 + (1.0 - vUv.y) * 0.62;
        float frontPos = -0.35 + fract(uTime / 115.0) * 2.10;
        float frontDelta = (diag - frontPos) + (cloudA - 0.5) * 0.16;
        float tideFront = exp(-(frontDelta * frontDelta) / 0.032);
        float ambient = (planktonCloud * 0.36 + tideFront * 0.52 * (0.45 + 0.55 * cloudB)) * quiet;

        float field = min(stirred.r + stirred.g * 0.45 + stirred.b, 1.0);
        float energy = clamp(max(field, ambient), 0.0, 1.0);

        // Layer A: Pecks (7.5px rotated lattice)
        mat2 rotA = mat2(0.9171, -0.3986, 0.3986, 0.9171);
        vec2 pa = rotA * ql / 7.5;
        vec2 ia = floor(pa);
        vec2 fa = fract(pa) - 0.5;
        vec3 ra = hash23(ia + vec2(3.1, 7.7));
        vec2 da = (fa - (ra.xy - 0.5) * 0.52) * 7.5;
        float breathA = 0.5 + 0.5 * sin(uTime * (0.65 + ra.z * 0.95) + ra.x * 6.2831853);
        float threshA = mix(0.86, 0.14, clamp(energy * 1.15, 0.0, 1.0));
        float activeA = smoothstep(threshA - 0.08, threshA + 0.14, ra.z * 0.72 + breathA * 0.28);
        float radA = (0.72 + ra.y * 0.55 + field * 0.45) * activeA;
        float peck = cutOf(radA - length(da), sharp * 0.75) * activeA;

        // Layer B: Slanted Rice-Grain Cuts (23px rotated lattice)
        mat2 rotB = mat2(0.8365, 0.5480, -0.5480, 0.8365);
        vec2 pb = rotB * ql / 23.0;
        vec2 ib = floor(pb);
        vec2 fb = fract(pb) - 0.5;
        vec3 rb = hash23(ib + vec2(41.7, 29.3));
        vec2 db = (fb - (rb.xy - 0.5) * 0.44) * 23.0;
        float angB = (rb.z - 0.5) * 0.95 + 0.35;
        float cb = cos(angB);
        float sb = sin(angB);
        vec2 gb = vec2(cb * db.x - sb * db.y, sb * db.x + cb * db.y);
        float breathB = 0.5 + 0.5 * sin(uTime * (0.55 + rb.x * 0.75) + rb.y * 6.2831853);
        float grainDrive = clamp(field * 1.15 + ambient * 0.65, 0.0, 1.0);
        float grainGate = smoothstep(mix(0.92, 0.24, grainDrive), mix(0.99, 0.44, grainDrive), rb.z * 0.78 + breathB * 0.22);
        float gLen = (2.8 + rb.x * 2.9) * (0.65 + 0.45 * grainDrive);
        float gHalfW = (0.55 + rb.y * 0.75) * (0.60 + 0.45 * grainDrive);
        float gu = gb.x / max(gLen, 0.001);
        float gProfile = gHalfW * max(0.0, 1.0 - gu * gu);
        float riceGrain = cutOf(gProfile - abs(gb.y), sharp * 0.75) * smoothstep(0.0, sharp * 0.45, gProfile) * grainGate;

        // Layer C: 4-Point Sparks (41px rotated lattice)
        mat2 rotC = mat2(0.7452, -0.6669, 0.6669, 0.7452);
        vec2 pc = rotC * ql / 41.0;
        vec2 ic = floor(pc);
        vec2 fc = fract(pc) - 0.5;
        vec3 rc = hash23(ic + vec2(97.3, 53.1));
        vec2 dc = (fc - (rc.xy - 0.5) * 0.46) * 41.0;
        float angC = (rc.z - 0.5) * 0.65;
        float cc = cos(angC);
        float sc = sin(angC);
        vec2 scPos = vec2(cc * dc.x - sc * dc.y, sc * dc.x + cc * dc.y);
        float sparkGate = smoothstep(0.28, 0.78, field) * step(0.32, rc.z);
        float arm = (3.4 + rc.x * 3.8) * (0.55 + 0.55 * field);
        vec2 ac = abs(scPos);
        float hArm = max(0.0, 1.0 - ac.x / max(arm, 0.001));
        float vArm = max(0.0, 1.0 - ac.y / max(arm, 0.001));
        float hWidth = 0.95 * hArm * hArm;
        float vWidth = 0.95 * vArm * vArm;
        float starH = cutOf(hWidth - ac.y, sharp * 0.72) * smoothstep(0.0, sharp * 0.45, hWidth);
        float starV = cutOf(vWidth - ac.x, sharp * 0.72) * smoothstep(0.0, sharp * 0.45, vWidth);
        float starCore = cutOf(1.15 - length(ac), sharp * 0.72);
        float spark4 = max(max(starH, starV), starCore) * sparkGate;

        float sparkleMask = clamp(max(max(peck * 0.72, riceGrain * 0.88), spark4), 0.0, 1.0);
        vec3 cBiolum = vec3(0.404, 0.773, 0.910);     // #67C5E8 (--biolum)
        vec3 cBiolumPeak = vec3(0.561, 0.831, 0.949); // #8fd4f2 peak sparks
        float peakMix = clamp(spark4 * 0.85 + riceGrain * field * 0.35, 0.0, 1.0);
        vec3 biolumCol = mix(cBiolum, cBiolumPeak, peakMix);
        float presenceScale = mix(0.54, 1.0, smoothstep(0.06, 0.45, field));
        float biolumAlpha = sparkleMask * mix(0.62, 0.92, margin) * presenceScale;
        col = mix(col, biolumCol, clamp(biolumAlpha, 0.0, 0.92));

        // 4. Matte Micro-Grain (+-0.004) + Anti-Banding Dither (+-0.5/255)
        vec2 fp = mod(gl_FragCoord.xy, 512.0);
        float grain = (hash21(fp) - 0.5) * 0.008;
        float dither = (hash21(fp + vec2(17.13, 31.71)) - 0.5) / 255.0;
        col = clamp(col + grain + dither, 0.0, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const seaSparkleMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), seaSparkleMaterial);
  seaSparkleMesh.name = 'Abyssal sea sparkle tasks backdrop';
  seaSparkleMesh.frustumCulled = false;
  seaSparkleMesh.renderOrder = -10;
  taskLayer.add(seaSparkleMesh);

  const _savedClearColor = new THREE.Color();
  function clearSeaWakeTargets() {
    if (!api.active) return;
    const prevTarget = renderer.getRenderTarget();
    const prevClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(_savedClearColor);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(seaWakeA);
    renderer.clear(true, false, false);
    renderer.setRenderTarget(seaWakeB);
    renderer.clear(true, false, false);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(_savedClearColor, prevClearAlpha);
  }

  // Passive single-pointer tracker for interactive Sea Sparkle wake & click/hold ripples
  const pointer = {
    active: false,
    x: -1000,
    y: -1000,
    prevX: -1000,
    prevY: -1000,
    hasPrev: false,
    isDown: false,
    downAge: 0,
    goneAge: 10,
    movedThisFrame: false,
    rippleAge: 0,
    rippleX: -1000,
    rippleY: -1000,
    rippleActive: false,
    nextHoldRippleAt: 0.9,
  };
  function resetPointerState() {
    pointer.active = false;
    pointer.x = -1000;
    pointer.y = -1000;
    pointer.prevX = -1000;
    pointer.prevY = -1000;
    pointer.hasPrev = false;
    pointer.isDown = false;
    pointer.downAge = 0;
    pointer.goneAge = 10;
    pointer.movedThisFrame = false;
    pointer.rippleActive = false;
    pointer.rippleAge = 0;
    pointer.nextHoldRippleAt = 0.9;
  }

  // Calendar Layer — Clean Pelagic Backdrop (ZERO lines, strictly 0 fps static).
  // Pure GLSL ES 1.00 (zero fwidth, zero bitwise ops).
  const calendarPelagicUniforms = {
    uAspect: { value: initialAspect },
  };
  const calendarPelagicMaterial = new THREE.ShaderMaterial({
    uniforms: calendarPelagicUniforms,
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
      varying vec2 vUv;

      float hash21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      void main() {
        // 1. Unified Abyssal Pelagic Gradient (#041124 -> #020814 -> #01050c)
        vec3 cTop = vec3(0.016, 0.067, 0.141);
        vec3 cMid = vec3(0.008, 0.031, 0.078);
        vec3 cBot = vec3(0.004, 0.020, 0.047);
        vec3 col = mix(cBot, cMid, smoothstep(0.0, 0.52, vUv.y));
        col = mix(col, cTop, smoothstep(0.46, 1.0, vUv.y));

        // 2. Subtle overhead skylight bloom
        vec2 skyDelta = vec2((vUv.x - 0.60) * uAspect, vUv.y - 1.06);
        vec2 skyScaled = skyDelta * vec2(0.76, 1.05);
        float skyBloom = exp(-dot(skyScaled, skyScaled) * 2.55) * smoothstep(0.30, 0.96, vUv.y);
        col += vec3(0.028, 0.104, 0.176) * skyBloom;

        // 3. Subtle lower-right horizon lift
        vec2 liftDelta = vec2((vUv.x - 0.86) * uAspect, vUv.y - 0.14);
        vec2 liftScaled = liftDelta * vec2(0.90, 1.12);
        float horizonLift = exp(-dot(liftScaled, liftScaled) * 3.4) * 0.28;
        col += vec3(0.014, 0.056, 0.104) * horizonLift;

        // 4. Gentle quiet left calendar rail darkening (~10% deeper toward #010610)
        float railQuiet = 1.0 - smoothstep(0.16, 0.34, vUv.x);
        col = mix(col, vec3(0.004, 0.024, 0.063), 0.10 * railQuiet);

        // 5. Matte Micro-Grain (+-0.004) + Anti-Banding Dither (+-0.5/255)
        vec2 fp = mod(gl_FragCoord.xy, 512.0);
        float grain = (hash21(fp) - 0.5) * 0.008;
        float dither = (hash21(fp + vec2(17.13, 31.71)) - 0.5) / 255.0;
        col = clamp(col + grain + dither, 0.0, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const calendarPelagicMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), calendarPelagicMaterial);
  calendarPelagicMesh.name = 'Clean pelagic calendar backdrop';
  calendarPelagicMesh.frustumCulled = false;
  calendarPelagicMesh.renderOrder = -10;
  calendarLayer.add(calendarPelagicMesh);

  // Attendance Layer — "Dither Dunes, Night" (Ordered-Dither Pelagic Sand Ridges).
  // 1 static GPU draw call, strictly 0 fps idle. Pure GLSL ES 1.00 (no bitwise ops).
  const initialInvHeightPx = 1.0 / Math.max(1, initialHeight * currentPixelRatio);
  const ditherDunesUniforms = {
    uSize: { value: new THREE.Vector2(initialWidth, initialHeight) },
    uAspect: { value: initialAspect },
    uInvHeightPx: { value: initialInvHeightPx },
  };
  const ditherDunesMaterial = new THREE.ShaderMaterial({
    uniforms: ditherDunesUniforms,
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
      uniform vec2 uSize;
      uniform float uAspect;
      uniform float uInvHeightPx;
      varying vec2 vUv;

      float hash21(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      // Authentic 4x4 Bayer ordered dither matrix in pure GLSL ES 1.00 (zero bitwise ops)
      float bayer4(vec2 coord) {
        vec2 cell = floor(mod(coord, 4.0));
        vec2 hi = floor(cell * 0.5);
        vec2 lo = cell - hi * 2.0;
        float bLo = 2.0 * abs(lo.x - lo.y) + lo.y;
        float bHi = 2.0 * abs(hi.x - hi.y) + hi.y;
        return (4.0 * bLo + bHi + 0.5) / 16.0;
      }

      void main() {
        vec2 size = max(uSize, vec2(1.0));
        vec2 q = vec2(vUv.x * size.x, (1.0 - vUv.y) * size.y);
        float aaUv = max(uInvHeightPx * 1.25, 0.0005);

        // Crisp 2 CSS-px risograph ordered-dither grid (shimmer-free on HiDPI / 4K)
        float bayer = bayer4(floor(q * 0.5));

        // 1. Unified Abyssal Pelagic Gradient (#041124 -> #020814 -> #01050c)
        vec3 cTop = vec3(0.016, 0.067, 0.141);
        vec3 cMid = vec3(0.008, 0.031, 0.078);
        vec3 cBot = vec3(0.004, 0.020, 0.047);
        vec3 col = mix(cBot, cMid, smoothstep(0.0, 0.52, vUv.y));
        col = mix(col, cTop, smoothstep(0.46, 1.0, vUv.y));

        // Subtle overhead skylight bloom
        vec2 skyDelta = vec2((vUv.x - 0.50) * uAspect, vUv.y - 1.06);
        vec2 skyScaled = skyDelta * vec2(0.76, 1.05);
        float skyBloom = exp(-dot(skyScaled, skyScaled) * 2.55) * smoothstep(0.30, 0.96, vUv.y);
        col += vec3(0.028, 0.104, 0.176) * skyBloom;

        // Subtle lower-right horizon lift
        vec2 liftDelta = vec2((vUv.x - 0.86) * uAspect, vUv.y - 0.14);
        vec2 liftScaled = liftDelta * vec2(0.90, 1.12);
        float horizonLift = exp(-dot(liftScaled, liftScaled) * 3.4) * 0.24;
        col += vec3(0.014, 0.056, 0.104) * horizonLift;

        // Subtle dithered pelagic light-mist band at the upper water horizon
        float mistCurve = 0.78 + 0.026 * sin(vUv.x * 3.9 + 0.5) + 0.012 * cos(vUv.x * 7.4 - 1.1);
        float mistDelta = (vUv.y - mistCurve) / 0.115;
        float mistDensity = exp(-(mistDelta * mistDelta)) * 0.26;
        float mistDither = step(bayer, mistDensity);
        col = mix(col, vec3(0.038, 0.125, 0.228), mistDither * 0.18);

        // Framing masks: stronger ridges & sunlit rim on open left/right margins,
        // hushed calmly behind centered .att-shell list and bottom reminder bar.
        float centerDist = abs(vUv.x - 0.5);
        float marginBoost = smoothstep(0.17, 0.45, centerDist);
        float bottomQuiet = smoothstep(0.02, 0.13, vUv.y);
        float rimHush = (0.26 + 0.74 * marginBoost) * (0.40 + 0.60 * bottomQuiet);
        float edgeLift = pow(max(centerDist * 2.0, 0.0001), 1.85);

        vec3 cBiolum = vec3(0.404, 0.773, 0.910); // #67C5E8
        vec3 cIce = vec3(0.659, 0.831, 0.941);    // #a8d4f0
        vec3 cRim = mix(cBiolum, cIce, 0.24);

        // 2. Four Layered Underwater Sand-Ridge Dunes (Back-to-Front; top 2 removed for checklist clarity)
        float inAnyDune = 0.0;
        for (int i = 2; i < 6; i++) {
          float fi = float(i);
          float depthT = fi / 5.0; // 0 = farthest back, 1 = foreground
          float yBase = 0.54 - fi * 0.086;

          float p1 = fi * 1.37 + 0.45;
          float p2 = fi * 2.19 - 0.80;
          float p3 = fi * 0.91 + 1.65;
          float signTilt = (mod(fi, 2.0) < 0.5) ? 1.0 : -1.0;

          float wave =
            0.034 * sin(vUv.x * (4.0 + fi * 0.36) + p1) +
            0.019 * cos(vUv.x * (7.6 - fi * 0.40) + p2) +
            0.009 * sin(vUv.x * (12.2 + fi * 0.65) + p3);
          float frameHeight = (0.044 + 0.016 * (1.0 - depthT)) * edgeLift;
          float ridgeY = yBase + wave + frameHeight + signTilt * (vUv.x - 0.5) * 0.042;

          // Approximate horizontal ridge slope to catch subtle overhead-right pelagic light
          float slopeGrad =
            0.034 * (4.0 + fi * 0.36) * cos(vUv.x * (4.0 + fi * 0.36) + p1) -
            0.019 * (7.6 - fi * 0.40) * sin(vUv.x * (7.6 - fi * 0.40) + p2);
          float sunCatch = clamp(0.86 + slopeGrad * 0.55, 0.68, 1.16);

          float below = ridgeY - vUv.y;
          float inside = smoothstep(-aaUv, aaUv, below);

          if (inside > 0.001) {
            inAnyDune = max(inAnyDune, inside);
            float dBelow = max(below, 0.0);

            vec3 cTrough = mix(vec3(0.006, 0.024, 0.056), vec3(0.003, 0.016, 0.040), depthT);
            vec3 cSand = mix(vec3(0.026, 0.094, 0.178), vec3(0.046, 0.152, 0.268), 0.30 + 0.70 * depthT);

            // Bayer ordered-dither transition from sunlit upper slope into deep pelagic trough
            float slopeSpan = 0.072 + 0.024 * (1.0 - depthT) + 0.026 * marginBoost;
            float slopeLight = exp(-dBelow / max(slopeSpan, 0.0001)) * sunCatch * (0.68 + 0.32 * marginBoost);
            float ditherSand = step(bayer, clamp(slopeLight * 1.12 - 0.10, 0.0, 1.0));
            vec3 duneCol = mix(cTrough, cSand, ditherSand);

            // Whisper-thin sunlit --biolum dithered rim stipple along the ridge crest
            float rimDensity = exp(-dBelow / 0.0135) * (0.56 + 0.24 * depthT) * rimHush;
            float ditherRim = step(bayer, clamp(rimDensity, 0.0, 0.76));
            duneCol = mix(duneCol, cRim, ditherRim * (0.24 + 0.24 * marginBoost));

            // Razor-thin architectural crest hairline
            float crestHair = (1.0 - smoothstep(0.0, aaUv * 1.55, abs(below))) * (0.12 + 0.16 * marginBoost) * (0.52 + 0.48 * bottomQuiet);
            duneCol = mix(duneCol, cRim, crestHair);

            col = mix(col, duneCol, inside);
          }
        }

        // 3. Matte Micro-Grain (+-0.004) + Anti-Banding Dither (+-0.5/255) on pelagic sky/water
        vec2 fp = mod(gl_FragCoord.xy, 512.0);
        float grain = (hash21(fp) - 0.5) * 0.008 * mix(1.0, 0.35, inAnyDune);
        float dither = (hash21(fp + vec2(17.13, 31.71)) - 0.5) / 255.0;
        col = clamp(col + grain + dither, 0.0, 1.0);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const ditherDunesMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), ditherDunesMaterial);
  ditherDunesMesh.name = 'Dither Dunes Night attendance backdrop';
  ditherDunesMesh.frustumCulled = false;
  ditherDunesMesh.renderOrder = -10;
  attendanceLayer.add(ditherDunesMesh);

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let prefersReducedMotion = Boolean(reducedMotionQuery && reducedMotionQuery.matches);

  window.addEventListener('pointermove', (event) => {
    if (activeView !== 'tasks' || prefersReducedMotion || document.hidden || !api.active) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!pointer.hasPrev) {
      pointer.prevX = pointer.x;
      pointer.prevY = pointer.y;
      pointer.hasPrev = true;
    }
    pointer.active = true;
    pointer.goneAge = 0;
    pointer.movedThisFrame = true;
  }, { passive: true });

  window.addEventListener('pointerdown', (event) => {
    if (activeView !== 'tasks' || prefersReducedMotion || document.hidden) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    if (!pointer.hasPrev || event.pointerType !== 'mouse' || pointer.goneAge > 0.12) {
      pointer.prevX = pointer.x;
      pointer.prevY = pointer.y;
      pointer.hasPrev = true;
    }
    pointer.active = true;
    pointer.isDown = true;
    pointer.downAge = 0;
    pointer.goneAge = 0;
    pointer.nextHoldRippleAt = 0.9;
    pointer.rippleActive = true;
    pointer.rippleAge = 0;
    pointer.rippleX = pointer.x;
    pointer.rippleY = pointer.y;
  }, { passive: true });

  const handlePointerRelease = (event) => {
    pointer.isDown = false;
    if (event && event.pointerType && event.pointerType !== 'mouse') {
      pointer.active = false;
      pointer.hasPrev = false;
    }
  };
  window.addEventListener('pointerup', handlePointerRelease, { passive: true });
  window.addEventListener('pointercancel', handlePointerRelease, { passive: true });

  const handlePointerExit = () => {
    pointer.isDown = false;
    pointer.active = false;
    pointer.hasPrev = false;
  };
  document.documentElement.addEventListener('pointerleave', handlePointerExit, { passive: true });
  window.addEventListener('blur', handlePointerExit, { passive: true });

  const isStaticView = (view) =>
    view === 'attendance' ||
    view === 'calendar' ||
    view === 'speed' ||
    (view === 'tasks' && prefersReducedMotion);

  function renderStaticFrame() {
    if (api.active && !document.hidden) {
      if (activeView === 'tasks') {
        seaSparkleUniforms.uTime.value = elapsedTime;
        seaSparkleUniforms.uWake.value = seaWakeRead.texture;
      }
      renderer.render(scene, camera);
    }
  }
  taskLayer.visible = activeView === 'tasks';
  calendarLayer.visible = activeView === 'calendar';
  attendanceLayer.visible = activeView === 'attendance';
  timerLayer.visible = activeView === 'timer';
  stars.visible = activeView === 'timer';
  api.active = true;
  document.body.classList.add('has-webgl-ocean');

  if (reducedMotionQuery) {
    const handleReducedMotionChange = (event) => {
      prefersReducedMotion = Boolean(event.matches);
      lastRenderAt = 0;
      if (activeView === 'tasks' && prefersReducedMotion && api.active) {
        resetPointerState();
        clearSeaWakeTargets();
        seaSparkleUniforms.uWake.value = seaWakeRead.texture;
      }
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
    const invHeightPx = 1.0 / Math.max(1, height * pr);
    seaSparkleUniforms.uDpr.value = pr;
    ditherDunesUniforms.uInvHeightPx.value = invHeightPx;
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

    seaWakeUniforms.uSize.value.set(width, height);
    seaSparkleUniforms.uSize.value.set(width, height);
    seaSparkleUniforms.uAspect.value = aspect;
    calendarPelagicUniforms.uAspect.value = aspect;
    ditherDunesUniforms.uSize.value.set(width, height);
    ditherDunesUniforms.uAspect.value = aspect;

    const wakeW = Math.max(64, Math.round(width * 0.25));
    const wakeH = Math.max(64, Math.round(height * 0.25));
    if (seaWakeA.width !== wakeW || seaWakeA.height !== wakeH) {
      seaWakeA.setSize(wakeW, wakeH);
      seaWakeB.setSize(wakeW, wakeH);
      clearSeaWakeTargets();
    }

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
  clearSeaWakeTargets();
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
      if (!prefersReducedMotion && dt > 0) {
        const wasX = pointer.hasPrev ? pointer.prevX : pointer.x;
        const wasY = pointer.hasPrev ? pointer.prevY : pointer.y;
        const dist = pointer.hasPrev ? Math.hypot(pointer.x - wasX, pointer.y - wasY) : 0;
        const speed = dist / dt;

        if (!pointer.movedThisFrame || !pointer.active) {
          pointer.goneAge += dt;
        } else {
          pointer.goneAge = 0;
        }

        if (pointer.isDown) {
          pointer.downAge += dt;
          if (dist < 3.0) {
            if (pointer.downAge >= pointer.nextHoldRippleAt) {
              pointer.rippleActive = true;
              pointer.rippleAge = 0;
              pointer.rippleX = pointer.x;
              pointer.rippleY = pointer.y;
              pointer.nextHoldRippleAt = pointer.downAge + 0.9;
            }
          } else {
            pointer.nextHoldRippleAt = pointer.downAge + 0.9;
          }
        } else {
          pointer.downAge = 0;
          pointer.nextHoldRippleAt = 0.9;
        }

        if (pointer.rippleActive) {
          pointer.rippleAge += dt;
          if (pointer.rippleAge > 2.2) {
            pointer.rippleActive = false;
          }
        }

        seaWakeUniforms.uPrevWake.value = seaWakeRead.texture;
        seaWakeUniforms.uTime.value = time;
        seaWakeUniforms.uDt.value = dt;
        seaWakeUniforms.uPointerWas.value.set(wasX, wasY);
        seaWakeUniforms.uPointerAt.value.set(pointer.x, pointer.y);
        seaWakeUniforms.uPointerState.value.set(
          pointer.active && pointer.goneAge < 0.12 ? 1.0 : 0.0,
          pointer.isDown ? 1.0 : 0.0,
          pointer.downAge,
          speed
        );
        seaWakeUniforms.uRipple.value.set(
          pointer.rippleX,
          pointer.rippleY,
          pointer.rippleAge,
          pointer.rippleActive ? 1.0 : 0.0
        );

        renderer.setRenderTarget(seaWakeWrite);
        renderer.render(seaWakeScene, seaWakeCamera);
        renderer.setRenderTarget(null);

        const swap = seaWakeRead;
        seaWakeRead = seaWakeWrite;
        seaWakeWrite = swap;

        if (pointer.active) {
          pointer.prevX = pointer.x;
          pointer.prevY = pointer.y;
          pointer.hasPrev = true;
        }
        pointer.movedThisFrame = false;
      }
      seaSparkleUniforms.uTime.value = time;
      seaSparkleUniforms.uWake.value = seaWakeRead.texture;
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
      resetPointerState();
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

  api.setSpeedTesting = () => {};

  api.setView = (view) => {
    activeView = view;
    taskLayer.visible = view === 'tasks';
    calendarLayer.visible = view === 'calendar';
    attendanceLayer.visible = view === 'attendance';
    timerLayer.visible = view === 'timer';
    stars.visible = view === 'timer';
    if (!api.active) return;
    const { prChanged } = syncPixelRatio(false);
    if (view === 'tasks') {
      resetPointerState();
      clearSeaWakeTargets();
      seaSparkleUniforms.uWake.value = seaWakeRead.texture;
    }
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
    resetPointerState();
    document.body.classList.remove('has-webgl-ocean');
  });

  renderer.domElement.addEventListener('webglcontextrestored', () => {
    api.active = true;
    document.body.classList.add('has-webgl-ocean');
    resize(true);
    clearSeaWakeTargets();
    resetPointerState();
    seaSparkleUniforms.uWake.value = seaWakeRead.texture;
    if (isStaticView(activeView)) {
      renderStaticFrame();
    } else {
      start();
    }
  });
})();
