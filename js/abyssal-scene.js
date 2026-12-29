/* Abyssal's local WebGL scene controller. Requires the pinned local Three.js build. */
(function () {
  const api = {
    active: false,
    setView(view) {
      activeView = view;
      taskLayer.visible = view === 'tasks';
      timerLayer.visible = view === 'timer';
      reef.visible = false;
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

  const MAX_PIXEL_RATIO = 2;
  const getTargetPixelRatio = () => Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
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
  const timerLayer = new THREE.Group();
  const reef = new THREE.Group();
  const stars = new THREE.Group();
  scene.add(taskLayer, timerLayer, reef, stars);

  const referenceJelly = new THREE.Group();
  referenceJelly.name = 'Reference jellyfish artwork';

  // Soft ambient depth shadow sculpted behind the bell + oral arms to ground the
  // jellyfish in real underwater volume without darkening its bioluminescent glow.
  const jellyShadowCanvas = document.createElement('canvas');
  jellyShadowCanvas.width = 256;
  jellyShadowCanvas.height = 320;
  const jsCtx = jellyShadowCanvas.getContext('2d');
  // Upper dome ambient shadow
  const domeShadow = jsCtx.createRadialGradient(132, 98, 12, 132, 108, 118);
  domeShadow.addColorStop(0.0, 'rgba(1, 5, 16, 0.58)');
  domeShadow.addColorStop(0.45, 'rgba(1, 6, 18, 0.34)');
  domeShadow.addColorStop(0.78, 'rgba(2, 9, 24, 0.12)');
  domeShadow.addColorStop(1.0, 'rgba(2, 9, 24, 0)');
  jsCtx.fillStyle = domeShadow;
  jsCtx.fillRect(0, 0, 256, 260);
  // Elongated soft tentacle column depth shadow
  jsCtx.save();
  jsCtx.translate(132, 205);
  jsCtx.scale(0.68, 1.15);
  const tailShadow = jsCtx.createRadialGradient(0, 0, 6, 0, 0, 96);
  tailShadow.addColorStop(0.0, 'rgba(1, 5, 16, 0.42)');
  tailShadow.addColorStop(0.55, 'rgba(1, 7, 20, 0.18)');
  tailShadow.addColorStop(1.0, 'rgba(2, 9, 24, 0)');
  jsCtx.fillStyle = tailShadow;
  jsCtx.beginPath();
  jsCtx.arc(0, 0, 96, 0, Math.PI * 2);
  jsCtx.fill();
  jsCtx.restore();
  const jellyShadowTex = new THREE.CanvasTexture(jellyShadowCanvas);
  jellyShadowTex.colorSpace = THREE.SRGBColorSpace;
  const jellyShadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(6.9, 8.6),
    new THREE.MeshBasicMaterial({
      map: jellyShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
      toneMapped: false,
    })
  );
  jellyShadowMesh.position.set(0.28, -0.22, -0.55);
  jellyShadowMesh.renderOrder = -2;
  jellyShadowMesh.name = 'Jellyfish ambient depth shadow';
  referenceJelly.add(jellyShadowMesh);

  // Subtle radial bioluminescent ambient wash radiating from the glowing bell into the abyss
  const jellyGlowCanvas = document.createElement('canvas');
  jellyGlowCanvas.width = 256;
  jellyGlowCanvas.height = 256;
  const jgCtx = jellyGlowCanvas.getContext('2d');
  const bellHalo = jgCtx.createRadialGradient(128, 118, 10, 128, 128, 126);
  bellHalo.addColorStop(0.0, 'rgba(38, 178, 255, 0.24)');
  bellHalo.addColorStop(0.32, 'rgba(16, 104, 218, 0.12)');
  bellHalo.addColorStop(0.68, 'rgba(6, 44, 120, 0.04)');
  bellHalo.addColorStop(1.0, 'rgba(0, 18, 60, 0)');
  jgCtx.fillStyle = bellHalo;
  jgCtx.fillRect(0, 0, 256, 256);
  const jellyGlowTex = new THREE.CanvasTexture(jellyGlowCanvas);
  jellyGlowTex.colorSpace = THREE.SRGBColorSpace;
  const jellyGlowMat = new THREE.MeshBasicMaterial({
    map: jellyGlowTex,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    opacity: 0.45,
    toneMapped: false,
  });
  const jellyGlowMesh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 7.6), jellyGlowMat);
  jellyGlowMesh.position.set(-0.04, 0.95, -0.28);
  jellyGlowMesh.renderOrder = -1;
  jellyGlowMesh.name = 'Jellyfish radial bioluminescent halo';
  referenceJelly.add(jellyGlowMesh);

  const referenceGeometry = new THREE.PlaneGeometry(5.2, 5.2 * 897 / 707, 28, 48);
  const referenceUniforms = {
    uMap: { value: null },
    uTime: { value: 0 },
    uMotion: { value: 1.0 },
  };
  const referenceMaterial = new THREE.ShaderMaterial({
    uniforms: referenceUniforms,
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
      uniform float uMotion;
      varying vec2 vUv;

      float causticPattern(vec2 p, float t) {
        float w1 = sin(p.x * 8.5 + t * 0.72 + cos(p.y * 6.8 - t * 0.48) * 1.35);
        float w2 = sin(p.x * 13.5 - t * 0.54 + sin(p.y * 9.5 + t * 0.42) * 1.15);
        float ridge = 1.0 - abs(w1 * 0.58 + w2 * 0.42);
        return pow(clamp(ridge, 0.0, 1.0), 3.6);
      }

      float grainHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < 0.012) discard;

        float t = uTime * uMotion;
        float luma = dot(tex.rgb, vec3(0.2126, 0.7152, 0.0722));
        float bellMask = smoothstep(0.45, 0.88, vUv.y);
        float breathe = 1.0 + sin(t * 1.25) * (0.025 + 0.025 * bellMask);

        // Calm oversaturated neon blues toward deep ocean sapphire/ice and roll off
        // clipped white-cyan hotspots on the dome so it reads like translucent glass.
        vec3 coolMono = vec3(luma * 0.76, luma * 0.96, luma * 1.12);
        vec3 col = mix(tex.rgb, coolMono, 0.24) * breathe;
        col = col / (1.0 + col * 0.28) * 1.12;

        // Understated shifting underwater caustic shimmer on luminous bell & ruffled arms
        float shimmer = causticPattern(vUv * vec2(1.8, 2.3), t);
        float causticAmount = shimmer * (0.014 + luma * 0.07) * (0.35 + 0.65 * bellMask);
        col += vec3(0.24, 0.74, 0.96) * causticAmount;

        // Whisper of fine organic water grain to soften the overly smooth airbrush look
        float grain = (grainHash(vUv * 420.0 + fract(t * 0.07)) - 0.5) * 0.024;
        col += grain * (0.35 + 0.65 * luma);

        // Soft alpha feathering & dark underwater edge absorption (removes cutout halo)
        vec3 abyss = vec3(0.010, 0.045, 0.125);
        float edgeSoft = smoothstep(0.04, 0.34, tex.a);
        col = mix(abyss, col, 0.38 + 0.62 * edgeSoft);

        // Extended abyssal depth dissolve so lowest tendrils melt seamlessly into water
        float bottomBlend = 1.0 - smoothstep(0.0, 0.34, vUv.y);
        col = mix(col, abyss, 0.11 + bottomBlend * 0.44);

        // Subtle glass translucency guided by luminance & bottom fade
        float alpha = tex.a
          * edgeSoft
          * mix(0.76, 0.96, smoothstep(0.08, 0.68, luma))
          * (0.58 + 0.42 * smoothstep(0.02, 0.24, vUv.y));

        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const referenceMesh = new THREE.Mesh(referenceGeometry, referenceMaterial);
  referenceMesh.name = 'Gently animated reference image';
  referenceJelly.add(referenceMesh);

  // Dedicated jellyfish bubble & glowing micro-bokeh halo clustered near the bell
  // and trailing tentacles, fading smoothly to zero with radial distance.
  let jbSeed = 40993;
  function jbRand() {
    jbSeed = (jbSeed * 1664525 + 1013904223) >>> 0;
    return jbSeed / 4294967296;
  }
  const JELLY_HALO_COUNT = 36;
  const jbPositions = new Float32Array(JELLY_HALO_COUNT * 3);
  const jbSizes = new Float32Array(JELLY_HALO_COUNT);
  const jbAlphas = new Float32Array(JELLY_HALO_COUNT);
  const jbKinds = new Float32Array(JELLY_HALO_COUNT);
  const jbMeta = [];
  for (let i = 0; i < JELLY_HALO_COUNT; i++) {
    const isSpeck = i >= 14; // 14 quiet bubbles + 22 faint marine-snow specks
    // Clustered Gaussian-like radial falloff around the bell & oral arms
    const angle = jbRand() * Math.PI * 2;
    const radialBias = Math.pow(jbRand(), isSpeck ? 1.45 : 1.15);
    const radiusX = 0.55 + radialBias * (isSpeck ? 3.15 : 2.95);
    const radiusY = 0.65 + radialBias * (isSpeck ? 3.95 : 3.65);
    const baseX = Math.cos(angle) * radiusX - 0.05;
    const baseY = Math.sin(angle) * radiusY + 0.15;
    const z = (jbRand() - 0.42) * 0.95; // subtle depth both slightly behind and in front
    const normDist = Math.min(1, Math.hypot(baseX / 3.7, (baseY - 0.15) / 4.4));
    const distFade = Math.pow(Math.max(0, 1 - normDist), 1.55);
    const size = (isSpeck
      ? (2.8 + Math.pow(jbRand(), 1.8) * 7.8) * (0.65 + 0.55 * distFade)
      : (5.2 + Math.pow(jbRand(), 1.7) * 12.8) * (0.68 + 0.48 * distFade)) * 0.7;
    const baseAlpha = (isSpeck ? (0.26 + jbRand() * 0.28) : (0.18 + jbRand() * 0.24)) * distFade;
    const riseSpeed = (isSpeck ? (0.09 + jbRand() * 0.16) : (0.14 + jbRand() * 0.24)) * 0.72;
    const driftAmp = 0.05 + jbRand() * 0.13;
    const driftFreq = 0.35 + jbRand() * 0.65;
    const twinkleFreq = 0.9 + jbRand() * 1.9;
    const phase = jbRand() * Math.PI * 2;
    const ySpan = 1.6 + jbRand() * 2.4;

    jbPositions[i * 3] = baseX;
    jbPositions[i * 3 + 1] = baseY;
    jbPositions[i * 3 + 2] = z;
    jbSizes[i] = size;
    jbAlphas[i] = baseAlpha;
    jbKinds[i] = isSpeck ? 1.0 : 0.0;
    jbMeta.push({ baseX, startY: baseY - ySpan * 0.5, ySpan, curY: baseY, riseSpeed, driftAmp, driftFreq, twinkleFreq, phase, isSpeck });
  }
  const jbGeometry = new THREE.BufferGeometry();
  jbGeometry.setAttribute('position', new THREE.BufferAttribute(jbPositions, 3));
  jbGeometry.setAttribute('aSize', new THREE.BufferAttribute(jbSizes, 1));
  jbGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(jbAlphas, 1));
  jbGeometry.setAttribute('aKind', new THREE.BufferAttribute(jbKinds, 1));
  const jbMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uPixelRatio: { value: currentPixelRatio },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      attribute float aKind;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vKind;
      void main() {
        vAlpha = aAlpha;
        vKind = aKind;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (14.6 / max(2.0, -mvPos.z));
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      varying float vAlpha;
      varying float vKind;
      void main() {
        if (vAlpha <= 0.004) discard;
        vec2 p = (gl_PointCoord - 0.5) * 2.0;
        float r = length(p);
        if (r > 1.0) discard;

        if (vKind > 0.5) {
          // Soft glowing blue-white micro-bokeh speck
          float core = exp(-r * r * 6.5);
          float halo = pow(1.0 - r, 2.4) * 0.58;
          float a = (core * 0.95 + halo) * vAlpha;
          vec3 col = mix(vec3(0.28, 0.76, 1.0), vec3(0.92, 0.98, 1.0), core);
          gl_FragColor = vec4(col, a);
        } else {
          // Delicate translucent glassy bubble rim with crisp top-left glint
          float rim = smoothstep(0.54, 0.88, r) * (1.0 - smoothstep(0.90, 1.0, r));
          float fill = (1.0 - r) * 0.16;
          float glint = pow(clamp(1.0 - length(p - vec2(-0.34, 0.34)) * 2.25, 0.0, 1.0), 3.2) * 0.92;
          float a = (rim * 0.88 + fill + glint) * vAlpha;
          vec3 col = mix(vec3(0.32, 0.80, 1.0), vec3(0.90, 0.98, 1.0), glint);
          gl_FragColor = vec4(col, a);
        }
      }
    `,
  });
  const jellyBubbleHalo = new THREE.Points(jbGeometry, jbMaterial);
  jellyBubbleHalo.name = 'Jellyfish glowing bubble halo';
  jellyBubbleHalo.frustumCulled = false;
  referenceJelly.add(jellyBubbleHalo);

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
        texture.generateMipmaps = true;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        referenceUniforms.uMap.value = texture;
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
      uPixelRatio: { value: currentPixelRatio },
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
  const isStaticView = (view) => view === 'speed' || view === 'calendar';
  function renderStaticFrame() {
    if (api.active && !document.hidden) {
      renderer.render(scene, camera);
    }
  }
  taskLayer.visible = activeView === 'tasks';
  timerLayer.visible = activeView === 'timer';
  // Hide crude procedural green kelp/fan-coral placeholders until chosen reef artwork is added.
  reef.visible = false;
  api.active = true;
  document.body.classList.add('has-webgl-ocean');

  const reducedMotionQuery = window.matchMedia
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let prefersReducedMotion = Boolean(reducedMotionQuery && reducedMotionQuery.matches);
  if (reducedMotionQuery) {
    const handleReducedMotionChange = (event) => {
      prefersReducedMotion = Boolean(event.matches);
      lastRenderAt = 0;
    };
    if (typeof reducedMotionQuery.addEventListener === 'function') {
      reducedMotionQuery.addEventListener('change', handleReducedMotionChange);
    } else if (typeof reducedMotionQuery.addListener === 'function') {
      reducedMotionQuery.addListener(handleReducedMotionChange);
    }
  }

  let frameId = 0;
  let elapsedTime = 0;
  let lastTime = 0;
  let lastRenderAt = 0;
  // ~30 fps is silky-smooth for slow deep-sea drifting while drastically reducing GPU/battery draw.
  // Under prefers-reduced-motion, step down to a calm ~12 fps cadence to further save battery.
  const FRAME_INTERVAL = 1000 / 32;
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
  function resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const pr = getTargetPixelRatio();
    if (pr !== currentPixelRatio) {
      currentPixelRatio = pr;
      renderer.setPixelRatio(pr);
    }
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.position.z = width < 650 ? 16.7 : 15.4;
    camera.updateProjectionMatrix();
    const compact = width < 760;
    const wide = width >= 1320;
    const sideLayout = width >= 1120;
    if (jellyCreatures[0]) {
      jellyCreatures[0].group.position.x = compact ? 0.25 : (wide ? 7 : 5.25);
      jellyCreatures[0].group.scale.setScalar(compact ? 1.02 : (wide ? 1.22 : 1.16));
    }
    if (jellyCreatures[1]) {
      jellyCreatures[1].group.position.x = compact ? -3.2 : -4.7;
      jellyCreatures[1].group.scale.setScalar(compact ? 0.26 : 0.38);
    }
    if (referenceJelly) {
      const jellyZ = 0.8;
      const jellyDist = camera.position.z - jellyZ;
      const jellyHalfH = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * jellyDist;
      const ppu = height / (2 * jellyHalfH);
      let jellyScale;
      let jellyX;
      let jellyBaseY;
      if (compact) {
        jellyScale = 0.58;
        jellyX = 0;
        jellyBaseY = 1.35;
        document.documentElement.style.removeProperty('--tasks-max-w');
      } else if (!sideLayout) {
        jellyScale = THREE.MathUtils.clamp(height / 920, 0.72, 0.9);
        jellyX = 0;
        jellyBaseY = 0.6;
        document.documentElement.style.removeProperty('--tasks-max-w');
      } else {
        // Anchor jellyfish bell right margin cleanly inside the viewport so Task cards
        // expand harmoniously right up toward the jellyfish with zero overlap at any aspect ratio.
        const rightMarginPx = THREE.MathUtils.clamp(width * 0.032, 26, 60);
        const maxScaleByHeight = (height * 0.86) / (6.598 * ppu);
        const desiredScale = THREE.MathUtils.clamp((width / 1440) * 0.98, 0.88, 1.12);
        jellyScale = Math.min(desiredScale, maxScaleByHeight);
        const jellyRightOffsetPx = 2.07 * jellyScale * ppu;
        const jellyLeftOffsetPx = 2.22 * jellyScale * ppu;
        const jellyCenterPx = width - rightMarginPx - jellyRightOffsetPx;
        jellyX = (jellyCenterPx - width * 0.5) / ppu;
        jellyBaseY = 0.42;
        const jellyLeftEdgePx = jellyCenterPx - jellyLeftOffsetPx;
        const padLeftPx = THREE.MathUtils.clamp(width * 0.036, 28, 68);
        const gapPx = THREE.MathUtils.clamp(width * 0.034, 42, 60);
        const safeTasksW = THREE.MathUtils.clamp(Math.floor(jellyLeftEdgePx - padLeftPx - gapPx), 720, 1120);
        document.documentElement.style.setProperty('--tasks-max-w', `${safeTasksW}px`);
      }
      referenceJelly.userData.baseX = jellyX;
      referenceJelly.userData.baseY = jellyBaseY;
      referenceJelly.position.set(jellyX, jellyBaseY, jellyZ);
      referenceJelly.scale.setScalar(jellyScale);
    }
    if (bubbleMaterial && bubbleMaterial.uniforms.uPixelRatio) {
      bubbleMaterial.uniforms.uPixelRatio.value = pr;
    }
    if (jbMaterial && jbMaterial.uniforms.uPixelRatio) {
      jbMaterial.uniforms.uPixelRatio.value = pr;
    }
    if (referenceWhale) {
      whaleLayout.compact = compact;
      whaleLayout.baseScale = compact ? 0.54 : (wide ? 0.72 : 0.62);
      whaleLayout.baseY = compact ? -3.65 : 0.1;
      updateWhaleFrustum();
    }
    if (isStaticView(activeView)) {
      renderStaticFrame();
    }
  }
  resize();
  initWhalePass(1, true);
  window.addEventListener('resize', resize, { passive: true });

  // Ultra-subtle damped pointer parallax so the jellyfish feels suspended behind the glass UI
  const jellyPointer = { tx: 0, ty: 0, x: 0, y: 0 };
  window.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch' || document.hidden || activeView !== 'tasks') return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    jellyPointer.tx = (event.clientX / w - 0.5) * 2;
    jellyPointer.ty = (event.clientY / h - 0.5) * 2;
  }, { passive: true });
  document.addEventListener('pointerleave', () => {
    jellyPointer.tx = 0;
    jellyPointer.ty = 0;
  }, { passive: true });

  function render(now) {
    frameId = 0;
    if (document.hidden || !api.active || isStaticView(activeView)) return;
    const targetInterval = prefersReducedMotion ? REDUCED_FRAME_INTERVAL : FRAME_INTERVAL;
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
      const motionAmount = prefersReducedMotion ? 0.18 : 1;
      jellyMotion.forEach(({ creature, baseY, phase }) => {
        if (!creature.group.visible) return;
        creature.update(time, dt, motionAmount);
        creature.group.position.y = baseY + Math.sin(time * 0.34 + phase) * 0.032 * motionAmount;
      });
      if (referenceJelly.visible) {
        const baseX = typeof referenceJelly.userData.baseX === 'number' ? referenceJelly.userData.baseX : 0;
        const baseY = typeof referenceJelly.userData.baseY === 'number'
          ? referenceJelly.userData.baseY
          : (window.innerWidth < 760 ? 1.35 : 0.42);
        const bellPulse = Math.sin(time * 1.25);
        const thrustUp = Math.sin(time * 1.25 - 0.55);
        const pDamp = 1 - Math.exp(-dt * 2.2);
        jellyPointer.x += (jellyPointer.tx - jellyPointer.x) * pDamp;
        jellyPointer.y += (jellyPointer.ty - jellyPointer.y) * pDamp;

        referenceJelly.position.x = baseX + jellyPointer.x * 0.09 * motionAmount;
        referenceJelly.position.y = baseY + thrustUp * 0.065 * motionAmount - jellyPointer.y * 0.06 * motionAmount;
        referenceJelly.rotation.y = jellyPointer.x * 0.045 * motionAmount;
        referenceJelly.rotation.x = -jellyPointer.y * 0.028 * motionAmount;

        referenceUniforms.uTime.value = time;
        referenceUniforms.uMotion.value = motionAmount;
        jellyGlowMat.opacity = 0.44 + Math.sin(time * 1.25) * 0.06 * motionAmount;

        for (let vertex = 0; vertex < referencePositions.count; vertex++) {
          const offset = vertex * 3;
          const u = referenceUvs[vertex * 2];
          const v = referenceUvs[vertex * 2 + 1];
          // True organic bell contraction & expansion coupled downward into trailing arms
          const bellW = THREE.MathUtils.clamp((v - 0.54) / 0.36, 0, 1);
          const radial = (u - 0.5) * 2.0;
          const depth = THREE.MathUtils.clamp((0.72 - v) / 0.72, 0, 1);
          const phase = time * 0.55 + (u - 0.5) * 5.2 + (1 - v) * 4.4;
          const delayedRipple = Math.sin(time * 1.25 - (1 - v) * 3.1);

          referencePositions.array[offset] = referenceBasePositions[offset]
            - radial * 0.085 * bellW * bellPulse * motionAmount
            + (Math.sin(phase) * 0.048 + delayedRipple * 0.024) * depth * motionAmount;
          referencePositions.array[offset + 1] = referenceBasePositions[offset + 1]
            + 0.048 * bellW * bellPulse * motionAmount;
          referencePositions.array[offset + 2] = referenceBasePositions[offset + 2]
            + 0.07 * bellW * Math.cos(time * 1.25) * motionAmount
            + Math.cos(phase * 0.82) * 0.032 * depth * motionAmount;
        }
        referencePositions.needsUpdate = true;

        // Animate the quiet bubble & marine-snow halo around the jellyfish
        const jbp = jbGeometry.attributes.position.array;
        const jba = jbGeometry.attributes.aAlpha.array;
        const moveDt = dt * (prefersReducedMotion ? 0.25 : 1);
        for (let i = 0; i < JELLY_HALO_COUNT; i++) {
          const m = jbMeta[i];
          m.curY += m.riseSpeed * moveDt;
          if (m.curY > m.startY + m.ySpan) {
            m.curY = m.startY;
          }
          const x = m.baseX + Math.sin(time * m.driftFreq + m.phase) * m.driftAmp * motionAmount;
          const y = m.curY;
          jbp[i * 3] = x;
          jbp[i * 3 + 1] = y;
          const normDist = Math.min(1, Math.hypot(x / 3.7, (y - 0.15) / 4.4));
          const distFade = Math.pow(Math.max(0, 1 - normDist), 1.55);
          const lifeP = (m.curY - m.startY) / m.ySpan;
          const lifeEnv = Math.sin(THREE.MathUtils.clamp(lifeP, 0, 1) * Math.PI);
          const twinkle = 0.62 + 0.38 * Math.sin(time * m.twinkleFreq + m.phase * 1.7);
          jba[i] = (m.isSpeck ? 0.48 : 0.36) * distFade * lifeEnv * twinkle;
        }
        jbGeometry.attributes.position.needsUpdate = true;
        jbGeometry.attributes.aAlpha.needsUpdate = true;
      }
      if (reef.visible) {
        fronds.forEach(({ blade, phase }) => {
          blade.rotation.z = Math.sin(time * 0.25 + phase) * 0.035;
        });
      }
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
    timerLayer.visible = view === 'timer';
    reef.visible = false;
    if (isStaticView(view)) {
      stop();
      renderStaticFrame();
      return;
    }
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
    stop();
    document.body.classList.remove('has-webgl-ocean');
  });

  renderer.domElement.addEventListener('webglcontextrestored', () => {
    api.active = true;
    document.body.classList.add('has-webgl-ocean');
    resize();
    if (isStaticView(activeView)) {
      renderStaticFrame();
    } else {
      start();
    }
  });
})();
