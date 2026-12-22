/* Abyssal's local WebGL scene controller. Requires the pinned local Three.js build. */
(function () {
  const api = {
    active: false,
    setView(view) {
      activeView = view;
      taskLayer.visible = view === 'tasks';
      timerLayer.visible = view === 'timer';
      reef.visible = view === 'tasks';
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
      powerPreference: 'default',
      premultipliedAlpha: false,
    });
  } catch (error) {
    console.warn('Abyssal 3D scene unavailable; using the canvas fallback.', error);
    return;
  }

  const vignette = stage.querySelector('.ocean-vignette');
  stage.insertBefore(renderer.domElement, vignette || null);
  renderer.setClearColor(0x000611, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2.0));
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
  const timerLayer = new THREE.Group();
  const reef = new THREE.Group();
  const stars = new THREE.Group();
  scene.add(taskLayer, timerLayer, reef, stars);

  const referenceJelly = new THREE.Group();
  referenceJelly.name = 'Reference jellyfish artwork';
  const referenceGeometry = new THREE.PlaneGeometry(5.2, 5.2 * 897 / 707, 24, 44);
  const referenceMaterial = new THREE.MeshBasicMaterial({
    transparent: true,
    alphaTest: 0.02,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const referenceMesh = new THREE.Mesh(referenceGeometry, referenceMaterial);
  referenceMesh.name = 'Gently animated reference image';
  referenceJelly.add(referenceMesh);
  referenceJelly.visible = false;
  taskLayer.add(referenceJelly);
  const referencePositions = referenceGeometry.attributes.position;
  const referenceBasePositions = Float32Array.from(referencePositions.array);
  const referenceUvs = referenceGeometry.attributes.uv.array;

  const jellyCreatures = [];
  if (window.AbyssalJellyfish && typeof window.AbyssalJellyfish.create === 'function') {
    const hero = window.AbyssalJellyfish.create(THREE, {
      scale: 1.22,
      radius: 1.82,
      domeHeight: 1.68,
      bellBottom: 1.05,
      tentacles: 28,
      tentacleLength: 4.5,
      tint: 0x268cff,
      shellColor: 0x4c9fec,
      deepColor: 0x10247d,
      ribColor: 0x82e7ff,
      glowColor: 0x20dfff,
    });
    hero.group.position.set(2.05, -0.15, 0.7);
    hero.group.rotation.x = -0.045;
    hero.group.visible = false;
    taskLayer.add(hero.group);
    jellyCreatures.push(hero);

    const farJelly = window.AbyssalJellyfish.create(THREE, { scale: 0.38, tint: 0x4eabff, distant: true, seed: 3 });
    farJelly.group.position.set(-4.7, 0.7, -3.4);
    farJelly.group.rotation.z = -0.16;
    farJelly.group.visible = false;
    taskLayer.add(farJelly.group);
    jellyCreatures.push(farJelly);
  }

  const referenceLoader = new THREE.TextureLoader();
  const useProceduralFallback = (error) => {
    console.warn('Jellyfish reference artwork could not be loaded; using the procedural model.', error);
    if (jellyCreatures[0]) jellyCreatures[0].group.visible = true;
    if (jellyCreatures[1]) jellyCreatures[1].group.visible = true;
  };
  if (typeof window.AbyssalJellyfishReference === 'string') {
    referenceLoader.load(
      window.AbyssalJellyfishReference,
      (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        referenceMaterial.map = texture;
        referenceMaterial.needsUpdate = true;
        referenceJelly.visible = true;
      },
      undefined,
      useProceduralFallback
    );
  } else {
    useProceduralFallback(new Error('Embedded artwork is missing.'));
  }

  const jellyMotion = jellyCreatures.map((creature, index) => ({
    creature,
    baseY: creature.group.position.y,
    phase: index * 1.7,
  }));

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
        texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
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

  // Rising luminous underwater bubble field for the main Tasks view.
  // Renders as crisp glassy circular rims with tiny top-left specular highlights.
  const BUBBLE_COUNT = 95;
  const bubblePositions = new Float32Array(BUBBLE_COUNT * 3);
  const bubbleSizes = new Float32Array(BUBBLE_COUNT);
  const bubbleAlphas = new Float32Array(BUBBLE_COUNT);
  const bubbleSeeds = [];
  for (let i = 0; i < BUBBLE_COUNT; i++) {
    const baseX = (random() - 0.5) * 18.5;
    const y = (random() - 0.5) * 12.2;
    const z = -0.6 - random() * 6.5;
    const depthScale = 1 - Math.min(0.65, (-z - 0.6) / 10);
    const speed = (0.34 + random() * 0.72) * (0.7 + depthScale * 0.5);
    const swayAmp = 0.08 + random() * 0.24;
    const swayFreq = 0.45 + random() * 0.85;
    const phase = random() * Math.PI * 2;
    const size = (6 + Math.pow(random(), 1.9) * 20) * (0.65 + depthScale * 0.55);
    const alpha = (0.16 + random() * 0.34) * (0.55 + depthScale * 0.55);
    bubblePositions[i * 3] = baseX;
    bubblePositions[i * 3 + 1] = y;
    bubblePositions[i * 3 + 2] = z;
    bubbleSizes[i] = size;
    bubbleAlphas[i] = alpha;
    bubbleSeeds.push({ baseX, speed, swayAmp, swayFreq, phase, baseAlpha: alpha });
  }
  const bubbleGeometry = new THREE.BufferGeometry();
  bubbleGeometry.setAttribute('position', new THREE.BufferAttribute(bubblePositions, 3));
  bubbleGeometry.setAttribute('aSize', new THREE.BufferAttribute(bubbleSizes, 1));
  bubbleGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(bubbleAlphas, 1));
  const bubbleMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2.0) },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying float vAlpha;
      void main() {
        vAlpha = aAlpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (14.5 / max(2.0, -mvPos.z));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      void main() {
        vec2 p = (gl_PointCoord - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;
        // Soft hollow glass bubble ring + delicate upper-left specular glint
        float rim = smoothstep(0.56, 0.90, r) * (1.0 - smoothstep(0.92, 1.0, r));
        float fill = (1.0 - r) * 0.14;
        float glint = pow(clamp(1.0 - length(p - vec2(-0.34, 0.34)) * 2.3, 0.0, 1.0), 3.0) * 0.85;
        float alpha = (rim * 0.85 + fill + glint) * vAlpha;
        vec3 col = mix(vec3(0.32, 0.78, 1.0), vec3(0.86, 0.97, 1.0), glint);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const bubbles = new THREE.Points(bubbleGeometry, bubbleMaterial);
  bubbles.name = 'Rising ocean bubbles';
  bubbles.frustumCulled = false;
  taskLayer.add(bubbles);

  // Sculpted ribbon blades create a low reef frame. Their curved geometry sits
  // in real depth and catches the same cool lighting as the animals.
  const fronds = [];
  function addKelp(side, index) {
    const segments = 34;
    const positions = [];
    const colors = [];
    const indices = [];
    const baseX = side * (5.9 + index * 0.46);
    const height = 2.8 + index * 0.45;
    const width = 0.10 + (index % 2) * 0.05;
    for (let i = 0; i <= segments; i++) {
      const f = i / segments;
      const y = -4.85 + f * height;
      const bend = side * (0.04 + f * f * (0.52 + index * 0.07));
      const centerX = baseX - bend;
      const taper = (0.34 + Math.sin(f * Math.PI) * 0.75) * width;
      positions.push(centerX - taper, y, -1.1 - index * 0.16, centerX + taper, y, -1.1 - index * 0.16);
      const glow = 0.34 + f * 0.42;
      colors.push(0.025, glow * 0.43, glow * 0.55, 0.06, glow * 0.83, glow * 0.9);
      if (i < segments) {
        const a = i * 2;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.54,
      roughness: 0.26,
      metalness: 0.02,
      clearcoat: 0.8,
      emissive: 0x064d6b,
      emissiveIntensity: 0.34,
      depthWrite: false,
    });
    const blade = new THREE.Mesh(geometry, material);
    blade.rotation.z = side * 0.035;
    reef.add(blade);
    fronds.push({ blade, phase: index * 0.9 + side });
  }
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) addKelp(side, i);

  function addFanCoral(side, x, scale, phase) {
    const group = new THREE.Group();
    group.position.set(x, -4.72, -1.5 - scale * 0.4);
    group.scale.setScalar(scale);
    const color = new THREE.Color(0x1389a8);
    const lit = new THREE.Color(0x80efff);
    const makeTube = (points, radius, opacity) => {
      const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2] || 0)));
      const geometry = new THREE.TubeGeometry(path, 18, radius, 5, false);
      const material = new THREE.MeshPhysicalMaterial({
        color,
        emissive: lit,
        emissiveIntensity: 0.13,
        roughness: 0.34,
        clearcoat: 0.7,
        transparent: true,
        opacity,
      });
      const mesh = new THREE.Mesh(geometry, material);
      group.add(mesh);
    };
    for (let branch = -5; branch <= 5; branch++) {
      const u = branch / 5;
      const spread = 0.92 * u;
      const top = 1.5 - Math.abs(u) * 0.35;
      makeTube([[0, 0, 0], [spread * 0.23, 0.55, 0.02], [spread * 0.66, 1.08, 0], [spread, top, 0.04]], branch === 0 ? 0.024 : 0.014, 0.54);
    }
    const stemGeo = new THREE.CylinderGeometry(0.045, 0.10, 0.48, 8);
    const stemMat = new THREE.MeshPhysicalMaterial({ color: 0x053352, roughness: 0.55, transparent: true, opacity: 0.88 });
    const stem = new THREE.Mesh(stemGeo, stemMat);
    stem.position.y = 0.18;
    group.add(stem);
    group.rotation.y = side * 0.18;
    reef.add(group);
    fronds.push({ blade: group, phase });
  }
  addFanCoral(-1, -6.1, 0.88, 0.2);
  addFanCoral(1, 6.15, 0.84, 1.4);

  let activeView = document.body.dataset.view || 'tasks';
  taskLayer.visible = activeView === 'tasks';
  timerLayer.visible = activeView === 'timer';
  reef.visible = activeView === 'tasks';
  api.active = true;
  document.body.classList.add('has-webgl-ocean');

  const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let frameId = 0;
  let startTime = performance.now();
  let lastTime = startTime;
  let lastRenderAt = 0;
  // ~30 fps is silky-smooth for slow deep-sea drifting while drastically reducing GPU/battery draw.
  const FRAME_INTERVAL = 1000 / 32;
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
  function resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = width < 650 ? 16.7 : 15.4;
    camera.updateProjectionMatrix();
    const compact = width < 760;
    const wide = width >= 1320;
    if (jellyCreatures[0]) {
      jellyCreatures[0].group.position.x = compact ? 0.25 : (wide ? 7 : 5.25);
      jellyCreatures[0].group.scale.setScalar(compact ? 1.02 : (wide ? 1.22 : 1.16));
    }
    if (jellyCreatures[1]) {
      jellyCreatures[1].group.position.x = compact ? -3.2 : -4.7;
      jellyCreatures[1].group.scale.setScalar(compact ? 0.26 : 0.38);
    }
    if (referenceJelly) {
      referenceJelly.position.set(compact ? 0 : (wide ? 4.7 : 3.6), compact ? 1.35 : 0.5, 0.8);
      referenceJelly.scale.setScalar(compact ? 0.58 : (wide ? 1.1 : 0.96));
    }
    if (referenceWhale) {
      whaleLayout.compact = compact;
      whaleLayout.baseScale = compact ? 0.54 : (wide ? 0.72 : 0.62);
      whaleLayout.baseY = compact ? -3.65 : 0.1;
      updateWhaleFrustum();
    }
  }
  resize();
  initWhalePass(1, true);
  window.addEventListener('resize', resize, { passive: true });

  function render(now) {
    frameId = 0;
    if (document.hidden) return;
    if (lastRenderAt && now - lastRenderAt < FRAME_INTERVAL) {
      frameId = requestAnimationFrame(render);
      return;
    }
    lastRenderAt = now;
    const dt = Math.min(0.06, (now - lastTime) / 1000);
    lastTime = now;
    const time = (now - startTime) / 1000 * (prefersReducedMotion ? 0.12 : 1);

    if (activeView === 'tasks') {
      const motionAmount = prefersReducedMotion ? 0.18 : 1;
      jellyMotion.forEach(({ creature, baseY, phase }) => {
        creature.update(time, dt, motionAmount);
        creature.group.position.y = baseY + Math.sin(time * 0.34 + phase) * 0.032 * motionAmount;
      });
      if (referenceJelly.visible) {
        referenceJelly.position.y = (window.innerWidth < 760 ? 1.35 : 0.5)
          + Math.sin(time * 0.28) * 0.025 * motionAmount;
        for (let vertex = 0; vertex < referencePositions.count; vertex++) {
          const offset = vertex * 3;
          const u = referenceUvs[vertex * 2];
          const v = referenceUvs[vertex * 2 + 1];
          const depth = THREE.MathUtils.clamp((0.72 - v) / 0.72, 0, 1);
          const phase = time * 0.42 + (u - 0.5) * 5.4 + (1 - v) * 4.1;
          referencePositions.array[offset] = referenceBasePositions[offset]
            + Math.sin(phase) * 0.055 * depth * motionAmount;
          referencePositions.array[offset + 1] = referenceBasePositions[offset + 1];
          referencePositions.array[offset + 2] = referenceBasePositions[offset + 2]
            + Math.cos(phase * 0.82) * 0.035 * depth * motionAmount;
        }
        referencePositions.needsUpdate = true;
      }
      fronds.forEach(({ blade, phase }) => {
        blade.rotation.z = Math.sin(time * 0.25 + phase) * 0.035;
      });
      // Gently rise and sway the ocean bubbles across the main Tasks backdrop
      const bPos = bubbleGeometry.attributes.position.array;
      const bAlpha = bubbleGeometry.attributes.aAlpha.array;
      for (let i = 0; i < BUBBLE_COUNT; i++) {
        const s = bubbleSeeds[i];
        let y = bPos[i * 3 + 1] + s.speed * dt * (prefersReducedMotion ? 0.3 : 1);
        if (y > 6.4) {
          y = -6.4 - Math.random() * 0.8;
          s.baseX = (Math.random() - 0.5) * 18.5;
        }
        bPos[i * 3] = s.baseX + Math.sin(time * s.swayFreq + s.phase) * s.swayAmp * motionAmount;
        bPos[i * 3 + 1] = y;
        const fadeEdge = THREE.MathUtils.clamp((6.4 - Math.abs(y)) / 1.4, 0, 1);
        bAlpha[i] = s.baseAlpha * fadeEdge;
      }
      bubbleGeometry.attributes.position.needsUpdate = true;
      bubbleGeometry.attributes.aAlpha.needsUpdate = true;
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
        }
        for (let i = 0; i < WAKE_COUNT; i++) {
          if (wakeLife[i] <= 0) continue;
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
        wakeGeometry.attributes.position.needsUpdate = true;
        wakeGeometry.attributes.aAlpha.needsUpdate = true;
        wakeGeometry.attributes.aSize.needsUpdate = true;
      } else if (whales && whales.group.visible) {
        whales.update(time, dt);
      }
    }
    renderer.render(scene, camera);
    frameId = requestAnimationFrame(render);
  }

  function start() {
    if (!frameId && !document.hidden) {
      lastTime = performance.now();
      frameId = requestAnimationFrame(render);
    }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && frameId) {
      cancelAnimationFrame(frameId);
      frameId = 0;
    } else if (!document.hidden) start();
  });
  start();

  api.setView = (view) => {
    activeView = view;
    taskLayer.visible = view === 'tasks';
    timerLayer.visible = view === 'timer';
    reef.visible = view === 'tasks';
    if (view === 'timer') {
      initWhalePass(1, true);
      if (whales) whales.reset && whales.reset();
    }
    start();
  };
  window.OceanFX = api;

  renderer.domElement.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    api.active = false;
    document.body.classList.remove('has-webgl-ocean');
  });
})();
