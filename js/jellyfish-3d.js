/*
 * Abyssal Jellyfish — a lightweight procedural Three.js model.
 *
 * Usage:
 *   const creature = window.AbyssalJellyfish.create(THREE);
 *   scene.add(creature.group);
 *   creature.update(elapsedSeconds, deltaSeconds, motionAmount);
 *   creature.dispose();
 *
 * The model uses only procedural meshes and curves. Its vertical axis is +Y
 * and its overall center is close to the origin, so callers can place and
 * scale the returned group like any other scene object.
 */
(function (root) {
  'use strict';

  const TAU = Math.PI * 2;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function createJellyfish(THREE, options = {}) {
    if (!THREE) throw new Error('A Three.js namespace is required.');

    const group = new THREE.Group();
    group.name = 'AbyssalJellyfish';
    group.scale.setScalar(options.scale ?? 1);

    // Defaults make a hero roughly 6.3 world units tall by 3.5 wide.
    // Use `scale` for smaller distant companions without losing geometry detail.
    const radius = options.radius ?? 1.72;
    const domeHeight = options.domeHeight ?? 2.05;
    const bellBottom = options.bellBottom ?? 1.08;
    const radialSegments = Math.max(40, options.radialSegments ?? 76);
    const tentacleCount = clamp(options.tentacles ?? 22, 12, 36) | 0;
    const unit = radius / 1.72;
    const seed = options.seed ?? 1;
    const phaseFor = (index) => {
      const n = Math.sin((index + 1) * 127.1 + seed * 311.7) * 43758.5453;
      return (n - Math.floor(n)) * TAU;
    };

    const bellRig = new THREE.Group();
    bellRig.name = 'Glass bell';
    bellRig.position.y = bellBottom;
    group.add(bellRig);

    const tint = new THREE.Color(options.tint ?? 0x21dfff);
    const shellColor = new THREE.Color(options.shellColor ?? 0x9cefff).lerp(tint, 0.12);
    const deepColor = new THREE.Color(options.deepColor ?? 0x1642a3).lerp(tint, 0.1);
    const ribColor = new THREE.Color(options.ribColor ?? 0xa8f8ff).lerp(tint, 0.16);
    const glowColor = new THREE.Color(options.glowColor ?? tint);
    const scallopCount = 24;
    const scallopPhase = seed * 0.73;

    function domePoint(theta, angle, radialScale = 1, yLift = 0) {
      const edge = Math.pow(Math.sin(theta), 6);
      const wave = Math.sin(angle * scallopCount + scallopPhase) * edge;
      const radial = radius * Math.sin(theta) * (1 + 0.012 * wave) * radialScale;
      const y = domeHeight * Math.cos(theta) - 0.016 * unit * wave + yLift;
      return new THREE.Vector3(Math.cos(angle) * radial, y, Math.sin(angle) * radial);
    }

    // A smooth, open-bottom hemispherical shell with per-vertex color falloff.
    function makeDomeGeometry() {
      const rings = Math.max(20, Math.round(radialSegments * 0.48));
      const positions = [0, domeHeight, 0];
      const colors = [];
      const indices = [];
      const topColor = shellColor.clone();
      colors.push(topColor.r, topColor.g, topColor.b);

      for (let ring = 1; ring <= rings; ring++) {
        const theta = (Math.PI * 0.5 * ring) / rings;
        const edgeMix = Math.pow(ring / rings, 1.12);
        const vertexColor = shellColor.clone().lerp(deepColor, edgeMix * 0.52);
        for (let segment = 0; segment < radialSegments; segment++) {
          const angle = (segment / radialSegments) * TAU;
          const point = domePoint(theta, angle);
          positions.push(point.x, point.y, point.z);
          const shimmer = 0.96 + 0.04 * Math.sin(angle * 5 + ring * 0.22);
          colors.push(vertexColor.r * shimmer, vertexColor.g * shimmer, vertexColor.b * shimmer);
        }
      }

      // Apex fan.
      for (let segment = 0; segment < radialSegments; segment++) {
        const a = 1 + segment;
        const b = 1 + ((segment + 1) % radialSegments);
        indices.push(0, a, b);
      }

      // Quads between the circular latitude bands.
      for (let ring = 1; ring < rings; ring++) {
        const upper = 1 + (ring - 1) * radialSegments;
        const lower = upper + radialSegments;
        for (let segment = 0; segment < radialSegments; segment++) {
          const next = (segment + 1) % radialSegments;
          const a = upper + segment;
          const b = upper + next;
          const c = lower + next;
          const d = lower + segment;
          indices.push(a, d, b, b, d, c);
        }
      }

      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();
      return geometry;
    }

    const shellMaterial = new THREE.MeshPhysicalMaterial({
      color: 0xd9fbff,
      vertexColors: true,
      metalness: 0.08,
      roughness: 0.2,
      clearcoat: 1,
      clearcoatRoughness: 0.12,
      transmission: 0.18,
      thickness: 0.22,
      ior: 1.34,
      transparent: true,
      opacity: 0.61,
      side: THREE.DoubleSide,
      depthWrite: false,
      emissive: glowColor,
      emissiveIntensity: 0.12,
    });
    const shell = new THREE.Mesh(makeDomeGeometry(), shellMaterial);
    shell.name = 'Translucent umbrella dome';
    bellRig.add(shell);

    // A second, dim inner membrane gives the open shell thickness and catches
    // the light from inside without hiding the radial ribs.
    const innerDome = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 0.965, radialSegments, 28, 0, TAU, 0, Math.PI * 0.5),
      new THREE.MeshPhysicalMaterial({
        color: 0x0b6998,
        roughness: 0.25,
        metalness: 0.12,
        clearcoat: 0.85,
        transparent: true,
        opacity: 0.12,
        side: THREE.BackSide,
        depthWrite: false,
        emissive: 0x087aa5,
        emissiveIntensity: 0.16,
      })
    );
    innerDome.scale.y = (domeHeight / radius) * 0.965;
    innerDome.position.y = 0.012;
    innerDome.name = 'Inner membrane';
    bellRig.add(innerDome);

    // Thick bioluminescent lip, plus a fine inner edge that sells the glass.
    const rimRig = new THREE.Group();
    rimRig.name = 'Luminous bell rim';
    bellRig.add(rimRig);
    const rimMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x8ffaff,
      emissive: 0x1bdfff,
      emissiveIntensity: 1.05,
      roughness: 0.16,
      metalness: 0.18,
      clearcoat: 1,
      transparent: true,
      opacity: 0.96,
    });
    const rimPoints = [];
    for (let i = 0; i < 120; i++) {
      const angle = (i / 120) * TAU;
      rimPoints.push(domePoint(Math.PI * 0.5, angle, 0.985, 0.006));
    }
    const rimCurve = new THREE.CatmullRomCurve3(rimPoints, true, 'catmullrom', 0.5);
    const rim = new THREE.Mesh(new THREE.TubeGeometry(rimCurve, 180, 0.076 * unit, 12, true), rimMaterial);
    rim.name = 'Thick cyan rim';
    rimRig.add(rim);
    const innerRim = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.89, 0.022 * unit, 8, 96),
      new THREE.MeshBasicMaterial({ color: 0xc9ffff, transparent: true, opacity: 0.62 })
    );
    innerRim.rotation.x = Math.PI * 0.5;
    innerRim.name = 'Inner rim highlight';
    rimRig.add(innerRim);

    // Many very small pearls make the lip feel softly scalloped, not metallic.
    const rimPearlGeometry = new THREE.SphereGeometry(0.022 * unit, 8, 6);
    const rimPearlMaterial = new THREE.MeshBasicMaterial({ color: 0xd5ffff, transparent: true, opacity: 0.72 });
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU;
      const pearl = new THREE.Mesh(rimPearlGeometry, rimPearlMaterial);
      const pearlPoint = domePoint(Math.PI * 0.5, a, 0.985, 0.006);
      pearl.position.copy(pearlPoint);
      pearl.scale.set(0.7, 0.8 + (i % 3) * 0.12, 0.7);
      rimRig.add(pearl);
    }

    // Fine radial ribs follow the surface of the dome and remain readable
    // through the glass. Every fourth rib is a little brighter.
    const ribMaterials = [
      new THREE.MeshBasicMaterial({
        color: ribColor,
        transparent: true,
        opacity: 0.54,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      new THREE.MeshBasicMaterial({
        color: 0x3dc6e8,
        transparent: true,
        opacity: 0.32,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    ];
    const ribs = new THREE.Group();
    ribs.name = 'Radial glass ribs';
    bellRig.add(ribs);
    const ribCount = Math.max(48, Math.round(radialSegments * 0.78));
    for (let rib = 0; rib < ribCount; rib++) {
      const angle = (rib / ribCount) * TAU;
      const points = [];
      for (let step = 0; step <= 24; step++) {
        const theta = 0.035 + (Math.PI * 0.5 - 0.035) * (step / 24);
        points.push(domePoint(theta, angle, 0.982, 0.008));
      }
      const curve = new THREE.CatmullRomCurve3(points);
      const line = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 30, rib % 4 === 0 ? 0.012 * unit : 0.008 * unit, 5, false),
        ribMaterials[rib % 4 === 0 ? 0 : 1]
      );
      ribs.add(line);
    }

    // Inner volume: a soft, ellipsoidal glow and four translucent gonad lobes.
    const core = new THREE.Group();
    core.name = 'Living inner glow';
    bellRig.add(core);
    const coreGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.84 * unit, 36, 24),
      new THREE.MeshBasicMaterial({
        color: glowColor,
        transparent: true,
        opacity: 0.34,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    coreGlow.scale.set(1, 0.62, 1);
    coreGlow.position.y = 0.34 * unit;
    core.add(coreGlow);

    const bloomHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.94 * unit, 32, 20),
      new THREE.MeshBasicMaterial({
        color: 0x16aeca,
        transparent: true,
        opacity: 0.13,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    bloomHalo.scale.set(1, 0.47, 1);
    bloomHalo.position.y = 0.30 * unit;
    core.add(bloomHalo);

    const lobeMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x8ef5ff,
      emissive: 0x12bdda,
      emissiveIntensity: 0.42,
      roughness: 0.22,
      metalness: 0.08,
      clearcoat: 0.9,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const lobeGeometry = new THREE.SphereGeometry(0.3 * unit, 24, 16);
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * TAU + Math.PI * 0.25;
      const lobe = new THREE.Mesh(lobeGeometry, lobeMaterial);
      lobe.position.set(Math.cos(angle) * 0.28 * unit, (0.42 + (i % 2) * 0.035) * unit, Math.sin(angle) * 0.28 * unit);
      lobe.scale.set(0.76, 1.55, 0.76);
      core.add(lobe);
    }
    const nucleus = new THREE.Mesh(
      new THREE.SphereGeometry(0.14 * unit, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xd9ffff, transparent: true, opacity: 0.8 })
    );
    nucleus.position.y = 0.48 * unit;
    core.add(nucleus);

    // A visible subumbrellar canal network adds depth below the bell. The
    // fine radial vessels join a raised inner ring and end in small lit nodes.
    const canalRig = new THREE.Group();
    canalRig.name = 'Subumbrellar radial canals';
    bellRig.add(canalRig);
    const canalMaterial = new THREE.MeshBasicMaterial({
      color: 0x55e9f5,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerCanalRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.38 * unit, 0.022 * unit, 8, 48),
      new THREE.MeshBasicMaterial({ color: 0x78f4f4, transparent: true, opacity: 0.44, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    innerCanalRing.rotation.x = Math.PI * 0.5;
    innerCanalRing.position.y = 0.035 * unit;
    canalRig.add(innerCanalRing);
    const canalNodeGeometry = new THREE.SphereGeometry(0.035 * unit, 10, 8);
    const canalNodeMaterial = new THREE.MeshBasicMaterial({ color: 0x9afaff, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
    const canalCount = 16;
    for (let canal = 0; canal < canalCount; canal++) {
      const angle = (canal / canalCount) * TAU;
      const points = [];
      for (let step = 0; step <= 5; step++) {
        const f = step / 5;
        const r = (0.4 + f * 0.43) * radius;
        const bend = Math.sin(f * Math.PI) * 0.055 * unit;
        const a = angle + bend;
        points.push(new THREE.Vector3(Math.cos(a) * r, 0.032 * unit + Math.sin(f * Math.PI) * 0.026 * unit, Math.sin(a) * r));
      }
      const vessel = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 14, canal % 4 === 0 ? 0.012 * unit : 0.008 * unit, 5, false),
        canalMaterial
      );
      vessel.name = 'Radial canal';
      canalRig.add(vessel);
      if (canal % 2 === 0) {
        const node = new THREE.Mesh(canalNodeGeometry, canalNodeMaterial);
        node.position.copy(points[points.length - 1]);
        canalRig.add(node);
      }
    }

    // Four broad, translucent oral arms. Each has a swept ribbon surface,
    // scalloped edges, a fine central vein, and a slow independent sway.
    const oralArms = [];
    const armMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x5ddff5,
      emissive: 0x16b6d0,
      emissiveIntensity: 0.72,
      roughness: 0.28,
      metalness: 0.08,
      clearcoat: 0.85,
      transparent: true,
      opacity: 0.63,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const armVeinMaterial = new THREE.MeshBasicMaterial({
      color: 0xb7fbff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const armEdgeMaterial = new THREE.MeshBasicMaterial({
      color: 0x65efff,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    function makeFrilledArm(phase) {
      const rows = 34;
      const positions = [];
      const colors = [];
      const indices = [];
      const spinePoints = [];
      const leftEdgePoints = [];
      const rightEdgePoints = [];
      for (let row = 0; row <= rows; row++) {
        const f = row / rows;
        const centerX = Math.sin(f * 3.8 + phase) * 0.11 * unit * f;
        const centerY = -0.04 * unit - f * 2.32 * unit;
        const centerZ = 0.035 * unit + f * 0.46 * unit + Math.cos(f * 2.6 + phase) * 0.035 * unit * f;
        const scallop = 0.7 + 0.3 * (0.5 + 0.5 * Math.sin(f * 28 + phase));
        const halfWidth = (0.285 * unit * (1 - f * 0.83) + 0.034 * unit) * scallop;
        const edgeRipple = Math.sin(f * 38 + phase) * 0.025 * unit;
        const leftX = centerX - halfWidth - edgeRipple;
        const rightX = centerX + halfWidth + edgeRipple * 0.72;
        positions.push(leftX, centerY, centerZ, rightX, centerY, centerZ);
        const edgeFade = 1 - f * 0.62;
        colors.push(0.62 * edgeFade, 0.98 * edgeFade, 1, 0.45 * edgeFade, 0.86 * edgeFade, 1);
        spinePoints.push(new THREE.Vector3(centerX, centerY, centerZ + 0.008));
        leftEdgePoints.push(new THREE.Vector3(leftX, centerY, centerZ + 0.004));
        rightEdgePoints.push(new THREE.Vector3(rightX, centerY, centerZ + 0.004));
        if (row < rows) {
          const a = row * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      geometry.setIndex(indices);
      geometry.computeVertexNormals();

      const arm = new THREE.Group();
      arm.position.set(Math.sin(phase) * 0.18 * unit, bellBottom - 0.02, Math.cos(phase) * 0.18 * unit);
      const ribbonMaterial = armMaterial.clone();
      ribbonMaterial.vertexColors = true;
      const ribbon = new THREE.Mesh(geometry, ribbonMaterial);
      ribbon.name = 'Frilled oral ribbon';
      arm.add(ribbon);
      const spineCurve = new THREE.CatmullRomCurve3(spinePoints);
      const spine = new THREE.Mesh(new THREE.TubeGeometry(spineCurve, 44, 0.006, 5, false), armVeinMaterial);
      spine.name = 'Oral arm vein';
      arm.add(spine);
      const leftEdge = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(leftEdgePoints), 44, 0.011 * unit, 5, false),
        armEdgeMaterial
      );
      const rightEdge = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rightEdgePoints), 44, 0.011 * unit, 5, false),
        armEdgeMaterial
      );
      leftEdge.name = 'Frilled edge light';
      rightEdge.name = 'Frilled edge light';
      arm.add(leftEdge, rightEdge);
      arm.rotation.y = phase;
      arm.userData.baseAngle = phase;
      arm.userData.phase = phase;
      oralArms.push(arm);
      group.add(arm);
    }
    for (let i = 0; i < 4; i++) makeFrilledArm((i / 4) * TAU + Math.PI * 0.25);

    // Fine trailing tentacles are individual procedural tube meshes so each
    // can drift by a few degrees without deforming or re-uploading geometry.
    const tentacleMaterial = new THREE.MeshPhysicalMaterial({
      color: 0x6ce9fb,
      emissive: 0x1084b1,
      emissiveIntensity: 0.4,
      roughness: 0.3,
      metalness: 0.05,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const tentacleTipMaterial = new THREE.MeshBasicMaterial({
      color: 0xd0ffff,
      transparent: true,
      opacity: 0.56,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const tipGeometry = new THREE.SphereGeometry(0.018 * unit, 8, 6);
    const tentacles = [];
    const tentacleLength = options.tentacleLength ?? 4.2;
    for (let i = 0; i < tentacleCount; i++) {
      const angle = (i / tentacleCount) * TAU + phaseFor(i) * 0.12;
      const anchorRadius = radius * (0.52 + 0.4 * ((i % 5) / 5));
      const anchorX = Math.cos(angle) * anchorRadius;
      const anchorZ = Math.sin(angle) * anchorRadius;
      const phase = phaseFor(i + 31);
      const drift = 0.07 + (i % 4) * 0.018;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.02, 0),
        new THREE.Vector3(Math.sin(phase) * drift * 0.16, -tentacleLength * 0.25, Math.cos(phase) * drift * 0.16),
        new THREE.Vector3(Math.sin(phase + 1.2) * drift, -tentacleLength * 0.62, Math.cos(phase + 1.2) * drift),
        new THREE.Vector3(Math.sin(phase + 2.3) * drift * 0.62, -tentacleLength, Math.cos(phase + 2.3) * drift * 0.62),
      ]);
      const filament = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 34, i % 5 === 0 ? 0.014 * unit : 0.008 * unit, 5, false),
        tentacleMaterial
      );
      filament.name = 'Trailing filament';
      const tendril = new THREE.Group();
      tendril.position.set(anchorX, bellBottom - 0.025, anchorZ);
      tendril.rotation.y = angle;
      tendril.add(filament);
      tendril.userData.phase = phase;
      tendril.userData.baseAngle = angle;

      for (const beadAt of [0.4 + (i % 3) * 0.04, 0.76]) {
        const bead = new THREE.Mesh(tipGeometry, tentacleTipMaterial);
        bead.position.copy(curve.getPoint(beadAt));
        const beadScale = 0.7 + (i % 4) * 0.12;
        bead.scale.setScalar(beadScale);
        tendril.add(bead);
      }
      tentacles.push(tendril);
      group.add(tendril);
    }

    // Local light keeps the translucent interior alive even when the parent
    // scene uses a restrained, dark environment.
    const innerLight = new THREE.PointLight(0x45dfff, 0.62, 2.8, 2);
    innerLight.position.set(0, bellBottom + 0.32 * unit, 0);
    group.add(innerLight);
    const rimLight = new THREE.PointLight(0x1a8eff, 0.34, 3.2, 2);
    rimLight.position.set(0, bellBottom + 0.06 * unit, 0);
    group.add(rimLight);

    // Animate only existing transforms: a tiny bell pulse, slow buoyant drift,
    // and independent phased motion on each arm and filament.
    function update(time, dt = 0, motionAmount = 1) {
      const amount = clamp(motionAmount, 0, 1);
      const pulse = Math.sin(time * 0.74 + seed * 0.4);
      const secondary = Math.sin(time * 0.42 + seed * 1.7);
      bellRig.scale.y = 1 + 0.007 * amount * pulse;
      bellRig.rotation.y = Math.sin(time * 0.13 + seed) * 0.022 * amount;
      rimRig.scale.set(1 + 0.005 * amount * pulse, 1, 1 + 0.005 * amount * pulse);
      core.rotation.y = time * 0.065 * amount;
      core.scale.setScalar(1 + 0.012 * amount * pulse);
      innerLight.intensity = 0.58 + 0.045 * amount * (0.5 + 0.5 * pulse);
      rimLight.intensity = 0.30 + 0.035 * amount * (0.5 + 0.5 * secondary);
      for (const arm of oralArms) {
        const phase = arm.userData.phase;
        arm.rotation.y = arm.userData.baseAngle + Math.sin(time * 0.23 + phase) * 0.026 * amount;
        arm.rotation.x = Math.sin(time * 0.29 + phase) * 0.016 * amount;
      }
      for (const tendril of tentacles) {
        const phase = tendril.userData.phase;
        tendril.rotation.x = Math.sin(time * 0.32 + phase) * 0.045 * amount;
        tendril.rotation.z = Math.cos(time * 0.27 + phase) * 0.036 * amount;
        tendril.rotation.y = tendril.userData.baseAngle + Math.sin(time * 0.18 + phase) * 0.022 * amount;
      }
    }

    function dispose() {
      const geometries = new Set();
      const materials = new Set();
      group.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        if (object.material) {
          const list = Array.isArray(object.material) ? object.material : [object.material];
          for (const material of list) materials.add(material);
        }
      });
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      group.clear();
    }

    update(0, 0);
    return { group, update, dispose };
  }

  root.AbyssalJellyfish = Object.freeze({ create: createJellyfish });
})(window);
