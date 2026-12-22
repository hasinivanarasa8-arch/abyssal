/*
 * Abyssal humpback: lightweight procedural Three.js meshes for the timer
 * background. The scene controller owns camera, renderer, lighting and layout.
 *
 * Usage: const pair = window.AbyssalWhales.createPair(THREE);
 *        scene.add(pair.group);
 *        pair.update(timeSeconds, deltaSeconds);
 */
(function (global) {
  'use strict';

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function smoothStep(a, b, value) {
    const t = clamp((value - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  // Radius along the body from the narrow tail stock (-X) to the blunt,
  // broad rostrum (+X). The head holds its volume until close to the nose.
  const BODY_PROFILE = [
    [0.00, 0.030], [0.035, 0.052], [0.09, 0.082], [0.18, 0.138],
    [0.30, 0.215], [0.43, 0.292], [0.57, 0.345], [0.70, 0.350],
    [0.81, 0.318], [0.90, 0.278], [0.96, 0.250], [0.985, 0.190], [1.00, 0.020],
  ];

  function bodyRadiusAt(u) {
    const position = clamp(u, 0, 1);
    for (let i = 0; i < BODY_PROFILE.length - 1; i++) {
      const [u0, r0] = BODY_PROFILE[i];
      const [u1, r1] = BODY_PROFILE[i + 1];
      if (position <= u1) {
        const t = smoothStep(u0, u1, position);
        return r0 + (r1 - r0) * t;
      }
    }
    return BODY_PROFILE[BODY_PROFILE.length - 1][1];
  }

  function bodyCenterYAt(u) {
    const position = clamp(u, 0, 1);
    return 0.18 * Math.sin(Math.PI * position) - 0.025;
  }

  function bodyCrossSectionAt(x) {
    const u = clamp((x + 2.12) / 4.24, 0, 1);
    const radius = bodyRadiusAt(u);
    return { y: radius * 2.02, z: radius * 1.74, centerY: bodyCenterYAt(u) };
  }

  function createSkinTexture(THREE) {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const context = canvas.getContext('2d');
    const base = context.createLinearGradient(0, 0, 0, canvas.height);
    base.addColorStop(0, '#e2e4e0');
    base.addColorStop(0.24, '#d4d8d5');
    base.addColorStop(0.5, '#cbd0cc');
    base.addColorStop(0.76, '#d4d8d5');
    base.addColorStop(1, '#e2e4e0');
    context.fillStyle = base;
    context.fillRect(0, 0, canvas.width, canvas.height);

    let seed = 17391;
    function random() {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    }

    for (let i = 0; i < 980; i++) {
      const x = random() * canvas.width;
      const y = random() * canvas.height;
      const radius = 4 + random() * 38;
      const shade = random() < 0.62 ? '38, 48, 53' : '250, 250, 244';
      context.fillStyle = `rgba(${shade}, ${0.025 + random() * 0.075})`;
      context.beginPath();
      context.ellipse(x, y, radius * (0.55 + random() * 1.1), radius * (0.2 + random() * 0.35), random() * Math.PI, 0, Math.PI * 2);
      context.fill();
    }
    for (let i = 0; i < 4200; i++) {
      const shade = random() < 0.58 ? '33, 42, 47' : '255, 255, 249';
      context.fillStyle = `rgba(${shade}, ${0.025 + random() * 0.08})`;
      const size = 0.5 + random() * 1.8;
      context.fillRect(random() * canvas.width, random() * canvas.height, size, size);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.MirroredRepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  }

  function createRoundedRostrum(THREE) {
    const geometry = new THREE.SphereGeometry(1, 40, 28);
    const position = geometry.getAttribute('position');
    const colors = [];
    const dorsal = new THREE.Color('#424847');
    const side = new THREE.Color('#7e817c');
    const belly = new THREE.Color('#c0c0b7');
    for (let i = 0; i < position.count; i++) {
      const vertical = position.getY(i);
      const shade = dorsal.clone().lerp(side, smoothStep(0.14, 0.92, 1 - Math.abs(vertical)));
      shade.lerp(belly, smoothStep(0.16, 0.92, -vertical) * 0.78);
      colors.push(shade.r, shade.g, shade.b);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.scale(0.54, 0.44, 0.50);
    geometry.translate(1.74, bodyCenterYAt((1.74 + 2.12) / 4.24), 0);
    geometry.computeVertexNormals();
    return geometry;
  }

  function createBodyGeometry(THREE) {
    const rings = 68;
    const around = 40;
    const length = 4.24;
    const positions = [];
    const uvs = [];
    const colors = [];
    const indices = [];
    const dorsal = new THREE.Color('#424847');
    const side = new THREE.Color('#7e817c');
    const belly = new THREE.Color('#c0c0b7');

    for (let i = 0; i <= rings; i++) {
      const u = i / rings;
      const x = (u - 0.5) * length;
      const r = bodyRadiusAt(u);
      const ry = r * 2.02;
      const rz = r * 1.74;
      const centerY = bodyCenterYAt(u);
      for (let j = 0; j < around; j++) {
        const v = j / around;
        const angle = v * Math.PI * 2;
        const vertical = Math.cos(angle);
        const y = centerY + vertical * ry;
        const z = Math.sin(angle) * rz;
        positions.push(x, y, z);
        uvs.push(u, v + 0.5);

        const shade = dorsal.clone().lerp(side, smoothStep(0.14, 0.92, 1 - Math.abs(vertical)));
        const bellyMix = smoothStep(0.16, 0.92, -vertical) * 0.78;
        shade.lerp(belly, bellyMix);
        colors.push(shade.r, shade.g, shade.b);
      }
    }

    for (let i = 0; i < rings; i++) {
      const row = i * around;
      const nextRow = (i + 1) * around;
      for (let j = 0; j < around; j++) {
        const next = (j + 1) % around;
        const a = row + j;
        const b = row + next;
        const c = nextRow + j;
        const d = nextRow + next;
        indices.push(a, b, c, b, d, c);
      }
    }

    const startCenter = positions.length / 3;
    positions.push(-length / 2, 0, 0);
    colors.push(dorsal.r, dorsal.g, dorsal.b);
    const endCenter = positions.length / 3;
    positions.push(length / 2, 0, 0);
    colors.push(dorsal.r, dorsal.g, dorsal.b);
    for (let j = 0; j < around; j++) {
      const next = (j + 1) % around;
      indices.push(startCenter, next, j);
      const end = rings * around;
      indices.push(endCenter, end + j, end + next);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  function createExtrudedFin(THREE, shape, depth, bevel) {
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: bevel,
      bevelThickness: bevel,
      curveSegments: 14,
      steps: 1,
    });
    geometry.translate(0, 0, -depth / 2);
    geometry.computeVertexNormals();
    return geometry;
  }

  function makeTube(THREE, points, radius, material) {
    const curve = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(point[0], point[1], point[2])));
    const geometry = new THREE.TubeGeometry(curve, Math.max(16, points.length * 5), radius, 6, false);
    return new THREE.Mesh(geometry, material);
  }

  function buildWhale(THREE, name, scale, mirror) {
    const root = new THREE.Group();
    root.name = name;
    root.scale.setScalar(scale);
    if (mirror) root.rotation.y = Math.PI;

    // Offset the body and appendages together so nose-to-tail length is about
    // five world units and the complete silhouette is centered at local x=0.
    const model = new THREE.Group();
    model.position.x = 0.34;
    root.add(model);

    const skinTexture = createSkinTexture(THREE);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      map: skinTexture,
      vertexColors: true,
      roughness: 0.88,
      metalness: 0,
      emissive: new THREE.Color('#030608'),
      emissiveIntensity: 0.025,
    });
    const finMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#626764'),
      roughness: 0.86,
      metalness: 0,
    });
    const farFinMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#4a504d'),
      roughness: 0.91,
      metalness: 0,
    });
    const glowLineMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c1c2bb'),
      transparent: true,
      opacity: 0.055,
      depthWrite: false,
    });
    const grooveMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#202a2f'),
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const innerGlowMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c4c5bf'),
      transparent: true,
      opacity: 0.035,
      depthWrite: false,
    });
    const darkMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#101719'),
      roughness: 0.9,
      metalness: 0,
    });
    const eyeLightMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#c4cdca'),
      transparent: true,
      opacity: 0.24,
    });
    const tubercleMaterial = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#59605d'),
      roughness: 0.86,
      metalness: 0,
    });

    const body = new THREE.Mesh(createBodyGeometry(THREE), bodyMaterial);
    body.name = `${name}-body`;
    body.castShadow = true;
    body.receiveShadow = true;
    model.add(body);

    // A shallow, round rostrum overlaps the torso so the nose reads as a
    // broad humpback head instead of tapering to a fish-like point.
    const rostrum = new THREE.Mesh(createRoundedRostrum(THREE), bodyMaterial);
    rostrum.name = `${name}-rounded-rostrum`;
    rostrum.castShadow = true;
    rostrum.receiveShadow = true;
    model.add(rostrum);

    // A restrained dorsal sheen gives the rough skin a little reflected light.
    const backPoints = [-1.68, -1.35, -0.78, -0.12, 0.58, 1.18, 1.65].map((x) => {
      const section = bodyCrossSectionAt(x);
      return [x, section.centerY + section.y * 1.018, 0];
    });
    model.add(makeTube(THREE, backPoints, 0.016, glowLineMaterial));

    const undersideContour = [];
    for (const x of [-1.48, -1.10, -0.66, -0.18, 0.34, 0.82, 1.24, 1.58]) {
      const section = bodyCrossSectionAt(x);
      const vertical = -0.56;
      const z = section.z * Math.sqrt(1 - vertical * vertical) * 1.018;
      undersideContour.push([x, section.centerY + section.y * vertical, z]);
    }
    model.add(makeTube(THREE, undersideContour, 0.014, glowLineMaterial));

    // Humpback throat pleats run lengthwise from the broad lower jaw into the
    // belly. Each fine ridge follows the curved surface on both sides.
    for (const sideSign of [-1, 1]) {
      for (let groove = 0; groove < 6; groove++) {
        const points = [];
        const zOffset = 0.10 + groove * 0.045;
        for (const x of [1.92, 1.68, 1.38, 1.04, 0.68, 0.31, 0.05]) {
          const section = bodyCrossSectionAt(x);
          const z = sideSign * Math.min(zOffset, section.z * 0.78);
          const across = clamp(z / section.z, -0.88, 0.88);
          const y = section.centerY - section.y * Math.sqrt(Math.max(0.12, 1 - across * across)) * 0.98;
          points.push([x, y, z]);
        }
        model.add(makeTube(THREE, points, 0.010, grooveMaterial));
      }
    }

    // The pectoral fins are separate beveled solids with independent pivots.
    const pectoralShape = new THREE.Shape();
    pectoralShape.moveTo(0.16, 0.13);
    pectoralShape.bezierCurveTo(-0.12, -0.10, -0.54, -0.80, -1.42, -1.26);
    pectoralShape.bezierCurveTo(-1.13, -0.78, -0.98, -0.38, -0.70, -0.07);
    pectoralShape.bezierCurveTo(-0.40, 0.23, -0.12, 0.25, 0.16, 0.13);
    const pectoralGeometry = createExtrudedFin(THREE, pectoralShape, 0.085, 0.026);

    const farFin = new THREE.Group();
    farFin.name = `${name}-far-pectoral`;
    farFin.position.set(0.62, -0.13, -0.32);
    farFin.scale.x = -0.72;
    farFin.rotation.x = -0.16;
    const farFinMesh = new THREE.Mesh(pectoralGeometry, farFinMaterial);
    farFinMesh.castShadow = true;
    farFin.add(farFinMesh);
    farFin.add(makeTube(THREE, [
      [0.10, 0.09, 0.105], [-0.16, -0.14, 0.105], [-0.47, -0.48, 0.105],
      [-0.72, -0.70, 0.105],
    ], 0.012, innerGlowMaterial));
    const finKnobGeometry = new THREE.SphereGeometry(0.085, 14, 10);
    for (const [x, y, size] of [[-0.18, -0.16, 0.82], [-0.39, -0.41, 1], [-0.61, -0.65, 0.86]]) {
      const knob = new THREE.Mesh(finKnobGeometry, tubercleMaterial);
      knob.position.set(x, y, 0.04);
      knob.scale.set(0.95, size, 0.72);
      farFin.add(knob);
    }
    model.add(farFin);

    const nearFin = new THREE.Group();
    nearFin.name = `${name}-near-pectoral`;
    nearFin.position.set(0.38, -0.15, 0.35);
    nearFin.rotation.x = 0.20;
    const nearFinMesh = new THREE.Mesh(pectoralGeometry, finMaterial);
    nearFinMesh.castShadow = true;
    nearFin.add(nearFinMesh);
    for (const [x, y, size] of [[-0.18, -0.16, 0.82], [-0.39, -0.41, 1], [-0.61, -0.65, 0.86]]) {
      const knob = new THREE.Mesh(finKnobGeometry, tubercleMaterial);
      knob.position.set(x, y, 0.04);
      knob.scale.set(0.95, size, 0.72);
      nearFin.add(knob);
    }
    nearFin.add(makeTube(THREE, [
      [0.10, 0.09, 0.105], [-0.18, -0.16, 0.105], [-0.52, -0.57, 0.105],
      [-0.90, -0.91, 0.105], [-1.32, -1.18, 0.105],
    ], 0.014, glowLineMaterial));
    model.add(nearFin);

    // Low, rounded dorsal hump on the rear third of the whale.
    const dorsalShape = new THREE.Shape();
    dorsalShape.moveTo(0.25, 0.01);
    dorsalShape.quadraticCurveTo(-0.12, 0.09, -0.40, 0.23);
    dorsalShape.quadraticCurveTo(-0.66, 0.30, -0.83, 0.17);
    dorsalShape.quadraticCurveTo(-0.79, 0.05, -0.57, -0.02);
    dorsalShape.quadraticCurveTo(-0.12, -0.05, 0.25, 0.01);
    dorsalShape.closePath();
    const dorsalFin = new THREE.Mesh(createExtrudedFin(THREE, dorsalShape, 0.13, 0.035), finMaterial);
    dorsalFin.name = `${name}-dorsal-fin`;
    dorsalFin.position.set(-1.12, bodyCrossSectionAt(-1.12).centerY + 0.18, 0);
    dorsalFin.castShadow = true;
    model.add(dorsalFin);

    // Broad paired flukes sit horizontally behind the narrow tail stock.
    const tailShape = new THREE.Shape();
    tailShape.moveTo(0.12, 0);
    tailShape.bezierCurveTo(-0.22, 0.12, -0.55, 0.47, -0.96, 0.68);
    tailShape.bezierCurveTo(-0.91, 0.37, -0.72, 0.16, -0.45, 0.07);
    tailShape.quadraticCurveTo(-0.30, 0, -0.45, -0.07);
    tailShape.bezierCurveTo(-0.72, -0.16, -0.91, -0.37, -0.96, -0.68);
    tailShape.bezierCurveTo(-0.55, -0.47, -0.22, -0.12, 0.12, 0);
    tailShape.closePath();
    const tailPivot = new THREE.Group();
    tailPivot.name = `${name}-tail-pivot`;
    tailPivot.position.set(-1.82, bodyCrossSectionAt(-1.82).centerY + 0.18, 0);
    const tailGeometry = createExtrudedFin(THREE, tailShape, 0.09, 0.025);
    tailGeometry.rotateX(-Math.PI * 0.5);
    tailGeometry.computeVertexNormals();
    const tailMesh = new THREE.Mesh(tailGeometry, finMaterial);
    tailMesh.castShadow = true;
    tailPivot.add(tailMesh);
    model.add(tailPivot);

    // Recessed eyes and tiny catchlights are present on both visible sides.
    for (const sideSign of [-1, 1]) {
      const capX = 1.64;
      const capY = bodyCenterYAt((1.74 + 2.12) / 4.24);
      const capXNorm = (capX - 1.74) / 0.54;
      const capYNorm = 0.12;
      const eyeZ = 0.50 * Math.sqrt(Math.max(0.08, 1 - capXNorm * capXNorm - capYNorm * capYNorm));
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.040, 16, 12), darkMaterial);
      eye.position.set(capX, capY + capYNorm * 0.44, sideSign * eyeZ * 1.01);
      eye.scale.set(1, 0.88, 0.55);
      model.add(eye);

      const catchlight = new THREE.Mesh(new THREE.SphereGeometry(0.010, 10, 8), eyeLightMaterial);
      catchlight.position.set(capX + 0.015, capY + capYNorm * 0.44 + 0.02, sideSign * eyeZ * 1.12);
      model.add(catchlight);

      // A long lower-jaw seam follows the rounded rostrum's visible side.
      const jawLine = [];
      const capVertical = -0.38;
      for (const x of [2.20, 2.12, 2.02, 1.90, 1.75, 1.60, 1.45, 1.30]) {
        const dx = (x - 1.74) / 0.54;
        const surface = Math.max(0.08, 1 - dx * dx - capVertical * capVertical);
        jawLine.push([x, capY + capVertical * 0.44, sideSign * 0.50 * Math.sqrt(surface)]);
      }
      model.add(makeTube(THREE, jawLine, 0.014, grooveMaterial));

      // Humpback cephalic tubercles sit along the upper jaw as small rounded
      // relief, visible in the side view without breaking the smooth skin.
      const headKnobGeometry = new THREE.SphereGeometry(0.066, 14, 10);
      const capVerticalTop = 0.58;
      for (const [x, radiusScale] of [[1.36, 0.82], [1.52, 1], [1.68, 0.90], [1.83, 0.72]]) {
        const dx = (x - 1.74) / 0.54;
        const knob = new THREE.Mesh(headKnobGeometry, tubercleMaterial);
        knob.position.set(
          x,
          capY + capVerticalTop * 0.44,
          sideSign * 0.50 * Math.sqrt(Math.max(0.10, 1 - dx * dx - capVerticalTop * capVerticalTop))
        );
        knob.scale.set(1, radiusScale, 0.90);
        model.add(knob);
      }
    }

    root.userData.rig = {
      model,
      nearFin,
      farFin,
      tailPivot,
      baseY: 0,
      phase: name === 'whale-adult' ? 0.0 : 1.6,
      scale,
    };
    return root;
  }

  function createPair(THREE) {
    if (!THREE || !THREE.Group || !THREE.Mesh) {
      throw new Error('AbyssalWhales.createPair requires a Three.js namespace.');
    }

    const group = new THREE.Group();
    group.name = 'abyssal-whale-pair';
    const adult = buildWhale(THREE, 'whale-adult', 1.04, false);
    const calf = new THREE.Group();
    calf.name = 'whale-calf-hidden-placeholder';
    calf.visible = false;
    adult.position.set(-4.0, -0.45, -1.2);
    adult.userData.rig.baseY = -0.45;
    // Keep the legacy controller handle available while rendering only the
    // reference-matched adult. The reference scene has one whale.
    calf.visible = false;
    group.add(adult, calf);
    group.userData.whales = { adult, calf };

    let disposed = false;
    let motionStart = null;

    function reset() {
      motionStart = null;
      adult.rotation.y = 0;
      adult.rotation.z = 0;
      adult.userData.rig.tailPivot.rotation.set(0, 0, 0);
      adult.userData.rig.nearFin.rotation.x = 0.20;
      adult.userData.rig.farFin.rotation.x = -0.16;
    }

    function update(time, dt) {
      if (disposed) return;
      const t = Number.isFinite(time) ? time : 0;
      if (motionStart === null) motionStart = t;
      const elapsed = Math.max(0, t - motionStart);
      const aspect = Math.max(0.42, (global.innerWidth || 16) / Math.max(1, global.innerHeight || 9));
      const halfWidth = 5.1 * aspect;
      const compact = global.innerWidth < 760;
      const scale = compact ? 0.28 : Math.min(0.82, Math.max(0.60, halfWidth / 10.5));
      const laneCenter = halfWidth - 2.45 * scale - 0.25;
      // The broad sinusoidal turn eases the whale through each reversal.
      const phase = elapsed * 0.11 - 1.20;
      const turn = compact ? 0 : smoothStep(0.58, -0.58, Math.cos(phase));
      const rig = adult.userData.rig;
      const swim = t * 0.58;

      // On phones, keep a small silhouette below the timer panel instead of
      // letting the foreground controls hide the whale completely.
      adult.scale.setScalar(scale);
      adult.position.x = compact ? Math.sin(phase) * 0.18 : laneCenter + Math.sin(phase) * 0.52;
      rig.baseY = compact ? -5.5 : -0.45;
      adult.position.y = rig.baseY + Math.sin(phase * 0.55) * 0.016;
      adult.position.z = compact ? -0.8 : -1.2;
      adult.rotation.y = Math.PI * turn + Math.sin(swim * 0.22) * 0.008;
      adult.rotation.z = Math.sin(swim * 0.24) * 0.008;
      rig.tailPivot.rotation.y = Math.sin(swim * 0.42) * 0.014;
      rig.tailPivot.rotation.z = Math.sin(swim) * 0.085;
      rig.nearFin.rotation.x = 0.20 + Math.sin(swim * 0.55 + 0.4) * 0.04;
      rig.farFin.rotation.x = -0.16 - Math.sin(swim * 0.55 + 0.7) * 0.03;
      rig.model.position.y = Math.sin(swim * 0.34) * 0.010;
    }

    function dispose() {
      if (disposed) return;
      disposed = true;
      const geometries = new Set();
      const materials = new Set();
      group.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        if (Array.isArray(object.material)) object.material.forEach((material) => materials.add(material));
        else if (object.material) materials.add(object.material);
      });
      geometries.forEach((geometry) => geometry.dispose());
      materials.forEach((material) => material.dispose());
      group.clear();
    }

    return { group, update, reset, dispose };
  }

  global.AbyssalWhales = { createPair };
})(window);
