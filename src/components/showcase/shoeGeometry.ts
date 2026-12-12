import * as THREE from 'three';
import type { ShoeItem, ShoeMaterialFinish } from './shoesData';

interface ProceduralTextureSet {
  colorMap?: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Generates a subtle procedural leather / suede / knit texture pair
 * so every shoe catches studio light authentically with zero external 404s.
 */
function createUpperTextures(
  finish: ShoeMaterialFinish,
  maxAnisotropy: number
): ProceduralTextureSet {
  const size = 256;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  if (finish === 'knit') {
    bCtx.fillStyle = '#707070';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#d4d4d4';
    rCtx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 8) {
      for (let x = 0; x < size; x += 8) {
        const offset = (y / 8) % 2 === 0 ? 0 : 4;
        bCtx.fillStyle = 'rgba(220,220,220,0.65)';
        bCtx.fillRect((x + offset) % size, y, 3, 5);
        bCtx.fillStyle = 'rgba(40,40,40,0.45)';
        bCtx.fillRect((x + offset + 3) % size, y + 2, 2, 4);
      }
    }
  } else if (finish === 'suede') {
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#ececec';
    rCtx.fillRect(0, 0, size, size);
    const imgB = bCtx.getImageData(0, 0, size, size);
    const imgR = rCtx.getImageData(0, 0, size, size);
    for (let i = 0; i < imgB.data.length; i += 4) {
      const n = Math.floor(Math.random() * 85 - 42);
      const vb = Math.max(0, Math.min(255, 128 + n));
      imgB.data[i] = vb;
      imgB.data[i + 1] = vb;
      imgB.data[i + 2] = vb;
      imgB.data[i + 3] = 255;

      const vr = Math.max(195, Math.min(255, 232 + Math.floor(n * 0.45)));
      imgR.data[i] = vr;
      imgR.data[i + 1] = vr;
      imgR.data[i + 2] = vr;
      imgR.data[i + 3] = 255;
    }
    bCtx.putImageData(imgB, 0, 0);
    rCtx.putImageData(imgR, 0, 0);
  } else {
    // Tumbled full-grain leather
    bCtx.fillStyle = '#888888';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#686868';
    rCtx.fillRect(0, 0, size, size);
    for (let i = 0; i < 650; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const rad = 2 + Math.random() * 4.5;
      const shade = 105 + Math.floor(Math.random() * 75);
      bCtx.fillStyle = `rgba(${shade},${shade},${shade},0.35)`;
      bCtx.beginPath();
      bCtx.arc(x, y, rad, 0, Math.PI * 2);
      bCtx.fill();

      const rs = 75 + Math.floor(Math.random() * 45);
      rCtx.fillStyle = `rgba(${rs},${rs},${rs},0.25)`;
      rCtx.beginPath();
      rCtx.arc(x, y, rad * 1.1, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(finish === 'knit' ? 3 : 2, finish === 'knit' ? 2.5 : 2);
  bumpMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(finish === 'knit' ? 3 : 2, finish === 'knit' ? 2.5 : 2);
  roughnessMap.anisotropy = maxAnisotropy;

  return { bumpMap, roughnessMap };
}

/**
 * Generates a soft blurred radial contact shadow texture for under each floating shoe.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.38, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(0.7, 'rgba(0, 0, 0, 0.08)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft radial colored light-pool texture for beneath the center shoe.
 */
export function createGlowPoolTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.45)');
  grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.12)');
  grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildFootprintShape(halfLen: number, heelWidth: number, ballWidth: number, toeWidth: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-halfLen, 0);
  s.bezierCurveTo(-halfLen, -heelWidth, -halfLen * 0.45, -heelWidth * 0.92, -halfLen * 0.12, -ballWidth * 0.72);
  s.bezierCurveTo(halfLen * 0.2, -ballWidth * 1.02, halfLen * 0.74, -toeWidth * 1.08, halfLen, -toeWidth * 0.3);
  s.bezierCurveTo(halfLen * 1.07, 0, halfLen * 1.07, 0.01, halfLen, toeWidth * 0.34);
  s.bezierCurveTo(halfLen * 0.72, toeWidth * 1.02, halfLen * 0.22, ballWidth * 0.96, -halfLen * 0.15, ballWidth * 0.68);
  s.bezierCurveTo(-halfLen * 0.46, heelWidth * 0.88, -halfLen, heelWidth, -halfLen, 0);
  return s;
}

/**
 * Builds a richly sculpted 14-part procedural 3D sneaker model centered around (0, 0, 0)
 * facing +X (toe pointing right, heel pointing left).
 * Normalized so its longest axis is ~2.25 units.
 */
export function buildProceduralShoe(shoe: ShoeItem, maxAnisotropy = 4): THREE.Group {
  const group = new THREE.Group();
  group.name = `shoe_${shoe.id}`;

  const silhouette = shoe.silhouette || 'runner';
  const finish: ShoeMaterialFinish = shoe.materialFinish || 'leather';
  const isHighTop = silhouette === 'hightop';
  const isTrail = silhouette === 'trail';
  const isRunner = silhouette === 'runner' || silhouette === 'knit';

  const { bumpMap, roughnessMap } = createUpperTextures(finish, maxAnisotropy);

  const primaryMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(shoe.color),
    roughness: finish === 'suede' ? 0.92 : finish === 'knit' ? 0.84 : 0.38,
    metalness: finish === 'leather' ? 0.05 : 0.0,
    clearcoat: finish === 'leather' ? 0.38 : 0.0,
    clearcoatRoughness: 0.35,
    bumpMap,
    bumpScale: finish === 'knit' ? 0.018 : finish === 'suede' ? 0.014 : 0.008,
    roughnessMap,
    envMapIntensity: 1.05,
  });

  const secondaryMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(shoe.secondaryColor || '#F1F0F3'),
    roughness: finish === 'suede' ? 0.78 : 0.44,
    metalness: 0.04,
    clearcoat: 0.18,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.95,
  });

  const accentMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(shoe.accentColor || shoe.color),
    roughness: 0.24,
    metalness: 0.38,
    clearcoat: 0.75,
    clearcoatRoughness: 0.18,
    envMapIntensity: 1.35,
  });

  const midsoleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(shoe.soleColor || '#F7F6F4'),
    roughness: 0.48,
    metalness: 0.02,
    envMapIntensity: 0.85,
  });

  const outsoleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(shoe.outsoleColor || '#222126'),
    roughness: 0.88,
    metalness: 0.04,
    envMapIntensity: 0.65,
  });

  const laceMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(shoe.laceColor || '#FFFFFF'),
    roughness: 0.85,
    metalness: 0.0,
  });

  const collarMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(shoe.secondaryColor || '#24232A').lerp(new THREE.Color('#1B1B20'), 0.45),
    roughness: 0.9,
    metalness: 0.0,
  });

  const metalMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#D4D6DC'),
    roughness: 0.18,
    metalness: 0.92,
    envMapIntensity: 1.5,
  });

  const airUnitMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(shoe.accentColor || '#FFFFFF'),
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.78,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    emissive: new THREE.Color(shoe.accentColor || '#000000'),
    emissiveIntensity: 0.25,
  });

  const model = new THREE.Group();
  model.position.y = -0.34;

  // 1. Outsole rubber base (contoured footprint)
  const footprint = buildFootprintShape(1.06, 0.31, 0.39, 0.3);
  const outsoleGeo = new THREE.ExtrudeGeometry(footprint, {
    depth: isTrail ? 0.085 : 0.06,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.016,
    bevelSegments: 3,
    curveSegments: 22,
  });
  outsoleGeo.rotateX(Math.PI / 2);
  const outsoleMesh = new THREE.Mesh(outsoleGeo, outsoleMat);
  outsoleMesh.position.set(0, 0.06, 0);
  outsoleMesh.castShadow = true;
  outsoleMesh.receiveShadow = true;
  model.add(outsoleMesh);

  // 2. Sculpted beveled midsole (slightly flared at heel for runner silhouette)
  const midsoleShape = new THREE.Shape();
  midsoleShape.moveTo(-1.12, 0.06);
  midsoleShape.quadraticCurveTo(-1.18, 0.19, -1.04, isRunner ? 0.3 : 0.24);
  midsoleShape.lineTo(-0.35, 0.24);
  midsoleShape.quadraticCurveTo(0.28, 0.21, 0.78, 0.17);
  midsoleShape.quadraticCurveTo(1.12, 0.15, 1.13, 0.08);
  midsoleShape.quadraticCurveTo(1.12, 0.02, 0.85, 0.01);
  midsoleShape.lineTo(-0.85, 0.01);
  midsoleShape.quadraticCurveTo(-1.12, 0.02, -1.12, 0.06);

  const midsoleWidth = 0.62;
  const midsoleGeo = new THREE.ExtrudeGeometry(midsoleShape, {
    depth: midsoleWidth,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.032,
    bevelSegments: 5,
    curveSegments: 24,
  });
  midsoleGeo.translate(0, 0, -midsoleWidth / 2);
  // Subtle taper toward toe box so it reads like a real sculpted last
  const posAttr = midsoleGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const t = THREE.MathUtils.clamp((x + 1.15) / 2.3, 0, 1);
    const widthScale = THREE.MathUtils.lerp(0.92, 0.8, Math.pow(t, 1.6)) + Math.sin(t * Math.PI) * 0.14;
    const toeLift = t > 0.66 ? Math.pow((t - 0.66) / 0.34, 2) * 0.11 : 0;
    posAttr.setZ(i, z * widthScale);
    posAttr.setY(i, posAttr.getY(i) + toeLift);
  }
  midsoleGeo.computeVertexNormals();
  const midsoleMesh = new THREE.Mesh(midsoleGeo, midsoleMat);
  midsoleMesh.position.y = 0.02;
  midsoleMesh.castShadow = true;
  midsoleMesh.receiveShadow = true;
  model.add(midsoleMesh);

  // 3. Recessed tread lugs on outsole underside
  const lugGeo = new THREE.BoxGeometry(0.11, 0.035, 0.24);
  for (let i = 0; i < 6; i++) {
    const lx = -0.78 + i * 0.3;
    const lugL = new THREE.Mesh(lugGeo, outsoleMat);
    lugL.position.set(lx, isTrail ? -0.025 : -0.015, 0.14);
    model.add(lugL);
    const lugR = new THREE.Mesh(lugGeo, outsoleMat);
    lugR.position.set(lx + 0.04, isTrail ? -0.025 : -0.015, -0.14);
    model.add(lugR);
  }

  // 4. Translucent air-cushion heel window (runner & knit styles)
  if (isRunner || isTrail) {
    const airGeo = new THREE.CapsuleGeometry(0.068, 0.34, 6, 12);
    airGeo.rotateZ(Math.PI / 2);
    const airMesh = new THREE.Mesh(airGeo, airUnitMat);
    airMesh.position.set(-0.62, 0.16, 0);
    airMesh.scale.set(1, 0.72, 4.95);
    model.add(airMesh);
  }

  // 5. Main sculpted upper body (extruded side profile with organic Z rounding)
  const collarTopY = isHighTop ? 0.98 : isRunner ? 0.74 : 0.7;
  const upperShape = new THREE.Shape();
  upperShape.moveTo(-0.98, 0.24);
  upperShape.quadraticCurveTo(-1.04, 0.56, -0.88, collarTopY);
  upperShape.quadraticCurveTo(-0.66, collarTopY + 0.04, -0.44, isHighTop ? 0.8 : 0.62);
  upperShape.quadraticCurveTo(-0.22, isHighTop ? 0.72 : 0.6, 0.05, 0.74);
  upperShape.quadraticCurveTo(0.26, 0.68, 0.52, 0.54);
  upperShape.quadraticCurveTo(0.86, 0.44, 1.02, 0.31);
  upperShape.quadraticCurveTo(1.06, 0.22, 0.96, 0.18);
  upperShape.lineTo(-0.9, 0.18);
  upperShape.quadraticCurveTo(-0.98, 0.19, -0.98, 0.24);

  const upperDepth = 0.5;
  const upperGeo = new THREE.ExtrudeGeometry(upperShape, {
    depth: upperDepth,
    bevelEnabled: true,
    bevelThickness: 0.095,
    bevelSize: 0.036,
    bevelSegments: 5,
    curveSegments: 24,
  });
  upperGeo.translate(0, 0, -upperDepth / 2);
  const uPos = upperGeo.attributes.position;
  for (let i = 0; i < uPos.count; i++) {
    const x = uPos.getX(i);
    const y = uPos.getY(i);
    const z = uPos.getZ(i);
    const t = THREE.MathUtils.clamp((x + 1.0) / 2.05, 0, 1);
    const yNorm = THREE.MathUtils.clamp((y - 0.18) / (collarTopY - 0.14), 0, 1);
    // Taper inward at top ankle collar & toward toe box
    const widthProfile =
      THREE.MathUtils.lerp(0.95, 0.76, Math.pow(t, 1.55)) + Math.sin(t * Math.PI) * 0.12;
    const crownTaper = 1 - yNorm * 0.22;
    const toeLift = t > 0.66 ? Math.pow((t - 0.66) / 0.34, 2) * 0.095 : 0;
    uPos.setZ(i, z * widthProfile * crownTaper);
    uPos.setY(i, y + toeLift);
  }
  upperGeo.computeVertexNormals();
  const upperMesh = new THREE.Mesh(upperGeo, primaryMat);
  upperMesh.castShadow = true;
  upperMesh.receiveShadow = true;
  model.add(upperMesh);

  // 6. Toe box mudguard / bumper cap
  const toeGeo = new THREE.SphereGeometry(0.32, 20, 16);
  const toeMesh = new THREE.Mesh(toeGeo, secondaryMat);
  toeMesh.scale.set(1.24, 0.52, 0.88);
  toeMesh.position.set(0.68, 0.33, 0);
  toeMesh.castShadow = true;
  model.add(toeMesh);

  // 7. Molded heel counter cup (locks the back silhouette)
  const heelGeo = new THREE.CylinderGeometry(0.31, 0.35, isHighTop ? 0.5 : 0.34, 20, 1, false, Math.PI * 0.5, Math.PI);
  heelGeo.rotateY(Math.PI);
  const heelMesh = new THREE.Mesh(heelGeo, secondaryMat);
  heelMesh.position.set(-0.74, isHighTop ? 0.46 : 0.38, 0);
  heelMesh.scale.set(0.98, 1, 0.94);
  heelMesh.castShadow = true;
  model.add(heelMesh);

  // 8. Padded ankle collar opening (dark lining)
  const collarGeo = new THREE.TorusGeometry(0.24, 0.058, 12, 24);
  collarGeo.rotateX(Math.PI / 2);
  const collarMesh = new THREE.Mesh(collarGeo, collarMat);
  collarMesh.scale.set(1.42, 0.88, 0.95);
  collarMesh.position.set(-0.46, isHighTop ? 0.9 : 0.65, 0);
  collarMesh.rotation.z = isHighTop ? -0.1 : -0.22;
  model.add(collarMesh);

  // 9. Dark interior sockliner recess
  const cavityGeo = new THREE.CylinderGeometry(0.2, 0.16, 0.14, 18);
  const cavityMesh = new THREE.Mesh(
    cavityGeo,
    new THREE.MeshStandardMaterial({ color: '#111216', roughness: 0.95 })
  );
  cavityMesh.scale.set(1.38, 1, 0.88);
  cavityMesh.position.set(-0.46, isHighTop ? 0.85 : 0.6, 0);
  cavityMesh.rotation.z = isHighTop ? -0.1 : -0.22;
  model.add(cavityMesh);

  // 10. Sculpted tongue + woven accent label patch
  const tongueGeo = new THREE.CapsuleGeometry(0.14, isHighTop ? 0.34 : 0.24, 8, 14);
  const tongueMesh = new THREE.Mesh(tongueGeo, secondaryMat);
  tongueMesh.position.set(-0.08, isHighTop ? 0.83 : 0.72, 0);
  tongueMesh.rotation.z = 0.64;
  tongueMesh.scale.set(0.6, 1, 1.32);
  tongueMesh.castShadow = true;
  model.add(tongueMesh);

  const labelGeo = new THREE.BoxGeometry(0.08, 0.09, 0.16);
  const labelMesh = new THREE.Mesh(labelGeo, accentMat);
  labelMesh.position.set(-0.02, isHighTop ? 0.96 : 0.81, 0);
  labelMesh.rotation.z = 0.64;
  model.add(labelMesh);

  // 11. Sculpted side accent swoop / racing stripe (both left & right flanks)
  const stripeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.49, 0.295),
    new THREE.Vector3(-0.22, 0.37, 0.338),
    new THREE.Vector3(0.28, 0.44, 0.312),
    new THREE.Vector3(0.62, 0.48, 0.258),
  ]);
  const stripeGeoR = new THREE.TubeGeometry(stripeCurve, 22, isRunner ? 0.044 : 0.036, 10, false);
  const stripeR = new THREE.Mesh(stripeGeoR, accentMat);
  stripeR.scale.set(1, 0.78, 0.45);
  stripeR.position.z = 0.165;
  model.add(stripeR);

  const stripeCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.62, 0.49, -0.295),
    new THREE.Vector3(-0.22, 0.37, -0.338),
    new THREE.Vector3(0.28, 0.44, -0.312),
    new THREE.Vector3(0.62, 0.48, -0.258),
  ]);
  const stripeGeoL = new THREE.TubeGeometry(stripeCurveL, 22, isRunner ? 0.044 : 0.036, 10, false);
  const stripeL = new THREE.Mesh(stripeGeoL, accentMat);
  stripeL.scale.set(1, 0.78, 0.45);
  stripeL.position.z = -0.165;
  model.add(stripeL);

  // 12. Metallic eyelets + crisscrossed tubular shoelaces
  const laceCount = isHighTop ? 6 : 5;
  const eyeletGeo = new THREE.TorusGeometry(0.022, 0.008, 8, 12);
  for (let i = 0; i < laceCount; i++) {
    const f = i / Math.max(1, laceCount - 1);
    const lx = THREE.MathUtils.lerp(0.46, -0.02, f);
    const ly = THREE.MathUtils.lerp(0.51, isHighTop ? 0.8 : 0.7, f);
    const halfSpan = THREE.MathUtils.lerp(0.14, 0.175, f);

    const eyeR = new THREE.Mesh(eyeletGeo, metalMat);
    eyeR.position.set(lx, ly, halfSpan + 0.02);
    eyeR.rotation.x = Math.PI / 2;
    model.add(eyeR);

    const eyeL = new THREE.Mesh(eyeletGeo, metalMat);
    eyeL.position.set(lx, ly, -(halfSpan + 0.02));
    eyeL.rotation.x = Math.PI / 2;
    model.add(eyeL);

    // Flat curved lace bar spanning across the vamp
    const laceCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(lx - (i % 2 === 0 ? 0.022 : -0.022), ly + 0.008, -halfSpan),
      new THREE.Vector3(lx, ly + 0.042, 0),
      new THREE.Vector3(lx + (i % 2 === 0 ? 0.022 : -0.022), ly + 0.008, halfSpan),
    ]);
    const laceGeo = new THREE.TubeGeometry(laceCurve, 12, 0.017, 6, false);
    const laceMesh = new THREE.Mesh(laceGeo, laceMat);
    laceMesh.scale.set(1.2, 0.62, 1);
    model.add(laceMesh);
  }

  // 13. Rear heel pull tab loop
  const tabCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.92, collarTopY - 0.12, 0),
    new THREE.Vector3(-1.05, collarTopY + 0.06, 0),
    new THREE.Vector3(-0.94, collarTopY + 0.08, 0),
    new THREE.Vector3(-0.88, collarTopY - 0.04, 0),
  ]);
  const tabGeo = new THREE.TubeGeometry(tabCurve, 12, 0.024, 6, false);
  const tabMesh = new THREE.Mesh(tabGeo, accentMat);
  tabMesh.scale.set(1, 1, 1.8);
  model.add(tabMesh);

  // 14. Subtle metallic heel clip
  const clipGeo = new THREE.BoxGeometry(0.14, 0.08, 0.44);
  const clipMesh = new THREE.Mesh(clipGeo, metalMat);
  clipMesh.position.set(-0.92, 0.25, 0);
  model.add(clipMesh);

  group.add(model);

  // Normalize bounding box so every shoe sits centered with consistent hero scale
  const box = new THREE.Box3().setFromObject(group);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  model.position.sub(center);
  const maxDim = Math.max(size.x, size.y, size.z);
  if (maxDim > 0.001) {
    const targetSize = 2.25;
    group.scale.setScalar(targetSize / maxDim);
  }

  return group;
}

/**
 * Disposes all geometries, materials, and textures owned by a Three.js Object3D subtree.
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((mat) => {
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.bumpMap?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        std.emissiveMap?.dispose();
        mat.dispose();
      });
    }
  });
}
