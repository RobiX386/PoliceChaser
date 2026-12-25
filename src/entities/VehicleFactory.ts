import * as THREE from 'three';

export type VehicleBodyStyle = 'patrol' | 'heavy' | 'muscle' | 'hyper' | 'van' | 'sedan';

export interface VehicleVisual {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  frontWheels: THREE.Object3D[];
  brakeLightMat: THREE.MeshStandardMaterial;
  boostFlame?: THREE.Mesh;
  sirenRedMat?: THREE.MeshStandardMaterial;
  sirenBlueMat?: THREE.MeshStandardMaterial;
  sirenRedLight?: THREE.PointLight;
  sirenBlueLight?: THREE.PointLight;
  headLight?: THREE.SpotLight;
  updateVisuals: (opts: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    roll: number;
    pitch: number;
    steerAngle: number;
    braking: boolean;
    boosting: boolean;
    sirensOn: boolean;
    isNight: boolean;
    time: number;
    hpRatio?: number;
  }) => void;
}

function createFloatingHpBar(): {
  sprite: THREE.Sprite;
  updateHp: (ratio: number) => void;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 24;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.4, 0.62, 1);

  let lastPct = -1;
  const updateHp = (ratio: number) => {
    const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
    if (pct === lastPct) return;
    lastPct = pct;

    ctx.clearRect(0, 0, 128, 24);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(2, 4, 124, 16);

    const fillW = Math.round((118 * pct) / 100);
    ctx.fillStyle = pct > 55 ? '#22c55e' : pct > 25 ? '#f59e0b' : '#ef4444';
    ctx.fillRect(5, 7, fillW, 10);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 4, 124, 16);
    tex.needsUpdate = true;
  };

  updateHp(1);
  return { sprite, updateHp };
}

/**
 * Extrudes a 2D side-view automotive silhouette [(z, y), ...] across width X with smooth chamfered bevels!
 * +Z is front of the car, +Y is up.
 */
export function buildSculptedBodyGeometry(
  profileZY: Array<[number, number]>,
  width: number,
  bevel = 0.12,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(profileZY[0][0], profileZY[0][1]);
  for (let i = 1; i < profileZY.length; i++) {
    shape.lineTo(profileZY[i][0], profileZY[i][1]);
  }
  shape.closePath();

  const innerW = Math.max(0.2, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerW,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 3,
    curveSegments: 8,
  });

  // ExtrudeGeometry extrudes along +Z from 2D (X, Y).
  // Center along Z, then rotateY(-PI/2) so shape X -> car +Z (front), shape Y -> car +Y (up), extrusion -> car X (width)!
  geo.translate(0, 0, -innerW * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Returns normalized lower-body & greenhouse cabin 2D side silhouettes for each vehicle class.
 * Coordinates are in normalized [zFrac (-0.5 rear .. +0.5 front), yFrac (0 bottom .. 1 top)].
 */
function getClassProfiles(style: VehicleBodyStyle): {
  lower: Array<[number, number]>;
  cabin: Array<[number, number]>;
  cabinWidthRatio: number;
  roofYFrac: number;
  roofZRange: [number, number];
} {
  switch (style) {
    case 'hyper':
      return {
        lower: [
          [-0.49, 0.18],
          [-0.5, 0.44],
          [-0.36, 0.58],
          [0.18, 0.54],
          [0.44, 0.36],
          [0.51, 0.2],
          [0.48, 0.1],
          [-0.46, 0.1],
        ],
        cabin: [
          [-0.32, 0.54],
          [-0.14, 0.96],
          [0.08, 0.95],
          [0.3, 0.48],
        ],
        cabinWidthRatio: 0.78,
        roofYFrac: 0.96,
        roofZRange: [-0.14, 0.08],
      };
    case 'muscle':
      return {
        lower: [
          [-0.49, 0.16],
          [-0.5, 0.52],
          [-0.34, 0.58],
          [0.24, 0.56],
          [0.48, 0.46],
          [0.5, 0.24],
          [0.47, 0.12],
          [-0.46, 0.12],
        ],
        cabin: [
          [-0.4, 0.55],
          [-0.2, 0.96],
          [0.06, 0.96],
          [0.22, 0.54],
        ],
        cabinWidthRatio: 0.82,
        roofYFrac: 0.96,
        roofZRange: [-0.2, 0.06],
      };
    case 'heavy':
      return {
        lower: [
          [-0.49, 0.18],
          [-0.5, 0.56],
          [0.24, 0.58],
          [0.48, 0.5],
          [0.5, 0.26],
          [0.47, 0.16],
          [-0.46, 0.16],
        ],
        cabin: [
          [-0.46, 0.55],
          [-0.42, 0.98],
          [0.14, 0.98],
          [0.28, 0.56],
        ],
        cabinWidthRatio: 0.88,
        roofYFrac: 0.98,
        roofZRange: [-0.42, 0.14],
      };
    case 'van':
      return {
        lower: [
          [-0.5, 0.16],
          [-0.5, 0.98],
          [0.24, 0.98],
          [0.36, 0.56],
          [0.5, 0.46],
          [0.5, 0.2],
          [0.46, 0.14],
          [-0.46, 0.14],
        ],
        cabin: [
          [0.14, 0.58],
          [0.14, 0.94],
          [0.24, 0.94],
          [0.36, 0.56],
        ],
        cabinWidthRatio: 0.92,
        roofYFrac: 0.98,
        roofZRange: [-0.42, 0.2],
      };
    case 'patrol':
    case 'sedan':
    default:
      return {
        lower: [
          [-0.49, 0.16],
          [-0.5, 0.5],
          [-0.36, 0.56],
          [0.22, 0.54],
          [0.47, 0.44],
          [0.5, 0.24],
          [0.47, 0.13],
          [-0.46, 0.13],
        ],
        cabin: [
          [-0.34, 0.54],
          [-0.18, 0.97],
          [0.1, 0.97],
          [0.26, 0.52],
        ],
        cabinWidthRatio: 0.82,
        roofYFrac: 0.97,
        roofZRange: [-0.18, 0.1],
      };
  }
}

let cachedSirenRedTex: THREE.CanvasTexture | null = null;
let cachedSirenBlueTex: THREE.CanvasTexture | null = null;
let cachedHeadlightBeamTex: THREE.CanvasTexture | null = null;

function getRadialGlowTex(inner: string, mid: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const gctx = c.getContext('2d')!;
  const gr = gctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.45, mid);
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  gctx.fillStyle = gr;
  gctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function getHeadlightBeamTex(): THREE.CanvasTexture {
  if (cachedHeadlightBeamTex) return cachedHeadlightBeamTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  // Soft dual warm-white headlight cones fanning forward on the asphalt (+Z = bottom of canvas after rotateX)
  for (const bx of [44, 84]) {
    const gr = ctx.createRadialGradient(bx, 18, 4, bx, 120, 130);
    gr.addColorStop(0, 'rgba(255, 250, 224, 0.72)');
    gr.addColorStop(0.35, 'rgba(240, 245, 255, 0.34)');
    gr.addColorStop(0.75, 'rgba(210, 230, 255, 0.1)');
    gr.addColorStop(1, 'rgba(210, 230, 255, 0)');
    ctx.fillStyle = gr;
    ctx.beginPath();
    ctx.moveTo(bx - 6, 8);
    ctx.lineTo(bx + 6, 8);
    ctx.lineTo(bx + 44, 252);
    ctx.lineTo(bx - 44, 252);
    ctx.closePath();
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  cachedHeadlightBeamTex = t;
  return t;
}

export function createVehicleVisual(opts: {
  width: number;
  height: number;
  length: number;
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  isPolice: boolean;
  bodyStyle?: VehicleBodyStyle;
  isSuspect?: boolean;
  isTaxi?: boolean;
  showHpBar?: boolean;
  roofDecal?: THREE.Texture;
  /** Real WebGL PointLight/SpotLight enabled (use true ONLY on player car to keep mobile/laptop 60 FPS!). */
  enableDynamicLights?: boolean;
}): VehicleVisual {
  const {
    width,
    height,
    length,
    primaryColor,
    secondaryColor,
    accentColor,
    isPolice,
    bodyStyle = isPolice ? 'patrol' : 'sedan',
    isSuspect = false,
    isTaxi = false,
    showHpBar = false,
    roofDecal,
    enableDynamicLights = isPolice,
  } = opts;

  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const primaryBaseColor = new THREE.Color(primaryColor);
  const charredColor = new THREE.Color(0x23262c);
  const baseRoughness = bodyStyle === 'hyper' ? 0.18 : 0.26;
  const baseClearcoat = 0.85;
  const isHeroVehicle = isPolice || isSuspect;

  // Hero vehicles (police & suspects) get clearcoat automotive paint; civilian traffic uses fast MeshStandardMaterial!
  const primaryMat = isHeroVehicle
    ? new THREE.MeshPhysicalMaterial({
        color: primaryColor,
        roughness: baseRoughness,
        metalness: bodyStyle === 'hyper' ? 0.48 : 0.32,
        clearcoat: baseClearcoat,
        clearcoatRoughness: 0.14,
      })
    : new THREE.MeshStandardMaterial({
        color: primaryColor,
        roughness: 0.34,
        metalness: 0.28,
      });
  const secondaryMat = isHeroVehicle
    ? new THREE.MeshPhysicalMaterial({
        color: secondaryColor,
        roughness: 0.28,
        metalness: 0.2,
        clearcoat: 0.75,
        clearcoatRoughness: 0.18,
      })
    : new THREE.MeshStandardMaterial({
        color: secondaryColor,
        roughness: 0.35,
        metalness: 0.2,
      });
  const accentMat = isHeroVehicle
    ? new THREE.MeshPhysicalMaterial({
        color: accentColor,
        roughness: 0.25,
        metalness: 0.35,
        clearcoat: 0.7,
      })
    : new THREE.MeshStandardMaterial({
        color: accentColor,
        roughness: 0.32,
        metalness: 0.3,
      });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x151922,
    roughness: 0.42,
    metalness: 0.65,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.18,
    metalness: 0.88,
  });
  const glassMat = isHeroVehicle
    ? new THREE.MeshPhysicalMaterial({
        color: 0x0f1a2b,
        roughness: 0.08,
        metalness: 0.75,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
      })
    : new THREE.MeshStandardMaterial({
        color: 0x0f1a2b,
        roughness: 0.14,
        metalness: 0.7,
      });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.92 });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfff3c4,
    emissiveIntensity: 1.8,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xff2222,
    emissiveIntensity: 0.45,
  });

  const isTall = bodyStyle === 'heavy' || bodyStyle === 'van';
  const wheelRadius = isTall ? 0.44 : 0.36;
  const wheelWidth = isTall ? 0.34 : 0.28;
  const totalH = height + 0.12;
  const profile = getClassProfiles(bodyStyle);

  const scalePts = (pts: Array<[number, number]>): Array<[number, number]> =>
    pts.map(([zf, yf]) => [zf * length, yf * totalH]);

  // 1. Sculpted beveled lower body shell
  const lowerGeo = buildSculptedBodyGeometry(scalePts(profile.lower), width, 0.12);
  const lowerMesh = new THREE.Mesh(lowerGeo, primaryMat);
  lowerMesh.castShadow = true;
  lowerMesh.receiveShadow = true;
  bodyTilt.add(lowerMesh);

  // 2. Sculpted tapered greenhouse cabin (with recessed tinted glass!)
  const cabinW = width * profile.cabinWidthRatio;
  if (bodyStyle !== 'van') {
    // Tinted glass inner greenhouse slightly wider/longer than roof pillar frame
    const glassGeo = buildSculptedBodyGeometry(scalePts(profile.cabin), cabinW, 0.08);
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.castShadow = true;
    bodyTilt.add(glassMesh);

    // Sculpted painted roof cap sitting cleanly atop the sloped greenhouse
    const roofLen = (profile.roofZRange[1] - profile.roofZRange[0]) * length;
    const roofCenterZ = ((profile.roofZRange[0] + profile.roofZRange[1]) * 0.5) * length;
    const roofTopY = profile.roofYFrac * totalH;
    const roofCap = new THREE.Mesh(
      new THREE.BoxGeometry(cabinW * 0.92, 0.1, roofLen * 0.98),
      isPolice && bodyStyle === 'patrol' ? secondaryMat : primaryMat,
    );
    roofCap.position.set(0, roofTopY + 0.02, roofCenterZ);
    roofCap.castShadow = true;
    bodyTilt.add(roofCap);
  } else {
    // Armored van windshield inset
    const vanGlassGeo = buildSculptedBodyGeometry(scalePts(profile.cabin), cabinW + 0.04, 0.05);
    const vanGlass = new THREE.Mesh(vanGlassGeo, glassMat);
    bodyTilt.add(vanGlass);
  }

  const roofTopY = profile.roofYFrac * totalH + 0.08;
  const roofCenterZ = ((profile.roofZRange[0] + profile.roofZRange[1]) * 0.5) * length;
  const roofLen = (profile.roofZRange[1] - profile.roofZRange[0]) * length;

  // 3. Sculpted Side Wing Mirrors (instantly breaks boxy silhouette!)
  const mirrorY = totalH * 0.58;
  const mirrorZ = length * 0.16;
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.18), primaryMat);
    mirror.position.set(side * (width * 0.52), mirrorY, mirrorZ);
    bodyTilt.add(mirror);
  }

  // 4. Front Grille, Lower Splitter & Dual Chrome Exhaust Pipes
  const grilleY = totalH * 0.34;
  const grille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.54, totalH * 0.15, 0.08), darkTrimMat);
  grille.position.set(0, grilleY, length * 0.5 + 0.01);
  bodyTilt.add(grille);

  const exhaustGeo = new THREE.CylinderGeometry(0.075, 0.075, 0.22, 8);
  exhaustGeo.rotateX(Math.PI / 2);
  for (const sx of [-width * 0.28, width * 0.28]) {
    const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
    pipe.position.set(sx, totalH * 0.18, -length * 0.5 - 0.04);
    bodyTilt.add(pipe);
  }

  // 5. Class-Specific Sculpted Accessories
  if (bodyStyle === 'patrol') {
    // Classic white center door wrap
    const doorWrap = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.025, totalH * 0.34, length * 0.42),
      secondaryMat,
    );
    doorWrap.position.set(0, totalH * 0.34, -0.04);
    bodyTilt.add(doorWrap);

    // Curved steel wrap-around push bar
    const barMain = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, width * 0.74, 8), darkTrimMat);
    barMain.rotation.z = Math.PI / 2;
    barMain.position.set(0, totalH * 0.32, length * 0.5 + 0.16);
    bodyTilt.add(barMain);
    for (const sx of [-width * 0.22, width * 0.22]) {
      const upright = new THREE.Mesh(new THREE.BoxGeometry(0.11, totalH * 0.32, 0.22), darkTrimMat);
      upright.position.set(sx, totalH * 0.3, length * 0.5 + 0.12);
      bodyTilt.add(upright);
    }
  } else if (bodyStyle === 'heavy') {
    // Heavy steel bullbar + side running boards + accent armor band + rear spare tire
    const bull = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 0.36, 0.32), darkTrimMat);
    bull.position.set(0, totalH * 0.32, length * 0.5 + 0.16);
    bull.castShadow = true;
    bodyTilt.add(bull);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.16, length * 0.86), accentMat);
    stripe.position.set(0, totalH * 0.46, 0);
    bodyTilt.add(stripe);

    for (const sx of [-1, 1]) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, length * 0.54), darkTrimMat);
      step.position.set(sx * (width * 0.52), totalH * 0.16, 0);
      bodyTilt.add(step);
    }

    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.24, 16), tireMat);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, totalH * 0.52, -length * 0.5 - 0.12);
    bodyTilt.add(spare);
  } else if (bodyStyle === 'muscle') {
    // Sculpted V8 hood scoop + racing stripe + pedestal spoiler
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(width * 0.32, 0.18, length * 0.24), darkTrimMat);
    scoop.position.set(0, totalH * 0.58, length * 0.24);
    bodyTilt.add(scoop);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(width * 0.22, 0.04, length * 0.92), accentMat);
    stripe.position.set(0, totalH * 0.56, 0);
    bodyTilt.add(stripe);

    const wing = new THREE.Mesh(new THREE.BoxGeometry(width * 0.96, 0.09, 0.38), darkTrimMat);
    wing.position.set(0, totalH * 0.68, -length * 0.44);
    wing.castShadow = true;
    bodyTilt.add(wing);
    for (const sx of [-width * 0.34, width * 0.34]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.22, 0.16), darkTrimMat);
      strut.position.set(sx, totalH * 0.58, -length * 0.44);
      bodyTilt.add(strut);
    }
  } else if (bodyStyle === 'hyper') {
    // Low carbon GT wing + glowing neon side skirts + rear diffuser
    const neonMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.5,
    });
    for (const sx of [-1, 1]) {
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, length * 0.7), neonMat);
      skirt.position.set(sx * (width * 0.5 + 0.02), totalH * 0.16, 0);
      bodyTilt.add(skirt);
    }
    const wing = new THREE.Mesh(new THREE.BoxGeometry(width * 1.04, 0.08, 0.44), darkTrimMat);
    wing.position.set(0, totalH * 0.82, -length * 0.44);
    wing.castShadow = true;
    bodyTilt.add(wing);
    for (const sx of [-width * 0.34, width * 0.34]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.34, 0.18), darkTrimMat);
      strut.position.set(sx, totalH * 0.64, -length * 0.44);
      bodyTilt.add(strut);
    }
  } else if (bodyStyle === 'van') {
    const band = new THREE.Mesh(new THREE.BoxGeometry(width + 0.03, 0.22, length * 0.88), accentMat);
    band.position.set(0, totalH * 0.56, -0.05);
    bodyTilt.add(band);
  } else if (isSuspect) {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, 0.08, 0.36), secondaryMat);
    wing.position.set(0, totalH * 0.68, -length * 0.44);
    wing.castShadow = true;
    bodyTilt.add(wing);
  } else if (isTaxi) {
    const sign = new THREE.Mesh(
      new THREE.BoxGeometry(0.72, 0.22, 0.3),
      new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.75 }),
    );
    sign.position.set(0, roofTopY + 0.12, roofCenterZ);
    bodyTilt.add(sign);
  }

  // Police roof unit number decal ('080')
  if (isPolice && roofDecal) {
    const decalPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(cabinW * 0.78, Math.min(roofLen * 0.72, 1.35)),
      new THREE.MeshStandardMaterial({ map: roofDecal, roughness: 0.45 }),
    );
    decalPlane.rotation.x = -Math.PI / 2;
    decalPlane.position.set(0, roofTopY + 0.01, roofCenterZ - roofLen * 0.12);
    bodyTilt.add(decalPlane);
  }

  // 6. Sleek Headlights & Tail Light Bar
  const hlX = width * 0.34;
  const hlY = totalH * 0.36;
  for (const sign of [-1, 1]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.1), headlightMat);
    hl.position.set(sign * hlX, hlY, length * 0.49);
    bodyTilt.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.16, 0.1), brakeLightMat);
    tl.position.set(sign * hlX, hlY + 0.06, -length * 0.49);
    bodyTilt.add(tl);
  }

  // 7. Smooth 20-Segment Tires + Metallic Alloy Rims + Brake Hub
  const wheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.62, wheelRadius * 0.62, wheelWidth + 0.02, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(wheelRadius * 0.22, wheelRadius * 0.22, wheelWidth + 0.04, 10);
  hubGeo.rotateZ(Math.PI / 2);

  const frontWheels: THREE.Object3D[] = [];
  const wheelZ = length * 0.31;
  const wheelX = width * 0.48;
  const wheelCoords: Array<[number, number, boolean]> = [
    [-wheelX, wheelZ, true],
    [wheelX, wheelZ, true],
    [-wheelX, -wheelZ, false],
    [wheelX, -wheelZ, false],
  ];
  for (const [wx, wz, isFront] of wheelCoords) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, wheelRadius, wz);
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, chromeMat);
    const hub = new THREE.Mesh(hubGeo, darkTrimMat);
    pivot.add(tire, rim, hub);
    root.add(pivot);
    if (isFront) frontWheels.push(pivot);
  }

  // Pulsing concentric red target rings under suspect
  let targetRingInner: THREE.Mesh | undefined;
  let targetRingOuter: THREE.Mesh | undefined;
  if (isSuspect) {
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xdc2626,
      transparent: true,
      opacity: 0.84,
      depthWrite: false,
    });
    targetRingInner = new THREE.Mesh(new THREE.RingGeometry(2.65, 3.1, 32), ringMat);
    targetRingInner.rotation.x = -Math.PI / 2;
    targetRingInner.position.y = 0.07;
    root.add(targetRingInner);

    const outerMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    targetRingOuter = new THREE.Mesh(new THREE.RingGeometry(3.65, 4.1, 32), outerMat);
    targetRingOuter.rotation.x = -Math.PI / 2;
    targetRingOuter.position.y = 0.065;
    root.add(targetRingOuter);
  }

  // Floating mini HP bar
  let hpBar: { sprite: THREE.Sprite; updateHp: (ratio: number) => void } | undefined;
  if (showHpBar) {
    hpBar = createFloatingHpBar();
    hpBar.sprite.position.set(0, height + 1.55, 0);
    root.add(hpBar.sprite);
  }

  let boostFlame: THREE.Mesh | undefined;
  let sirenRedMat: THREE.MeshStandardMaterial | undefined;
  let sirenBlueMat: THREE.MeshStandardMaterial | undefined;
  let sirenRedLight: THREE.PointLight | undefined;
  let sirenBlueLight: THREE.PointLight | undefined;
  let sirenRedGlow: THREE.Mesh | undefined;
  let sirenBlueGlow: THREE.Mesh | undefined;
  let headLight: THREE.SpotLight | undefined;

  if (isPolice) {
    const flameGeo = new THREE.ConeGeometry(0.38, 2.3, 10);
    flameGeo.rotateX(-Math.PI / 2);
    boostFlame = new THREE.Mesh(
      flameGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 }),
    );
    boostFlame.position.set(0, totalH * 0.26, -length * 0.5 - 1.05);
    boostFlame.visible = false;
    bodyTilt.add(boostFlame);

    // Sleek low-profile aerodynamic LED police lightbar
    const barY = roofTopY + 0.07;
    const barZ = roofCenterZ + roofLen * 0.24;
    const barBase = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.72, 0.1, 0.28), darkTrimMat);
    barBase.position.set(0, barY, barZ);
    bodyTilt.add(barBase);

    sirenRedMat = new THREE.MeshStandardMaterial({
      color: 0xff2233,
      emissive: 0xff1122,
      emissiveIntensity: 2.8,
      toneMapped: false,
    });
    sirenBlueMat = new THREE.MeshStandardMaterial({
      color: 0x1d8cff,
      emissive: 0x1d8cff,
      emissiveIntensity: 2.8,
      toneMapped: false,
    });

    const redLamp = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.32, 0.14, 0.28), sirenRedMat);
    redLamp.position.set(-cabinW * 0.18, barY + 0.06, barZ);
    bodyTilt.add(redLamp);

    const blueLamp = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.32, 0.14, 0.28), sirenBlueMat);
    blueLamp.position.set(cabinW * 0.18, barY + 0.06, barZ);
    bodyTilt.add(blueLamp);

    if (enableDynamicLights) {
      sirenRedLight = new THREE.PointLight(0xff1e2d, 0, 36, 1.35);
      sirenRedLight.position.set(-0.7, barY + 0.75, barZ);
      bodyTilt.add(sirenRedLight);

      sirenBlueLight = new THREE.PointLight(0x258bff, 0, 36, 1.35);
      sirenBlueLight.position.set(0.7, barY + 0.75, barZ);
      bodyTilt.add(sirenBlueLight);
    }

    // Projected soft asphalt siren glow halos (ZERO shader light cost — runs fast on laptop & mobile!)
    if (!cachedSirenRedTex) {
      cachedSirenRedTex = getRadialGlowTex('rgba(255,36,54,0.68)', 'rgba(255,20,40,0.24)');
    }
    if (!cachedSirenBlueTex) {
      cachedSirenBlueTex = getRadialGlowTex('rgba(38,145,255,0.68)', 'rgba(20,120,255,0.24)');
    }
    const glowGeo = new THREE.PlaneGeometry(8.5, 8.5);
    glowGeo.rotateX(-Math.PI / 2);
    sirenRedGlow = new THREE.Mesh(
      glowGeo,
      new THREE.MeshBasicMaterial({
        map: cachedSirenRedTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sirenRedGlow.position.set(-1.35, 0.08, barZ);
    root.add(sirenRedGlow);

    sirenBlueGlow = new THREE.Mesh(
      glowGeo,
      new THREE.MeshBasicMaterial({
        map: cachedSirenBlueTex,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    sirenBlueGlow.position.set(1.35, 0.08, barZ);
    root.add(sirenBlueGlow);

    if (enableDynamicLights) {
      headLight = new THREE.SpotLight(0xfff6dd, 0, 76, Math.PI / 4, 0.5, 1.15);
      headLight.position.set(0, hlY + 0.3, length * 0.45);
      const target = new THREE.Object3D();
      target.position.set(0, 0, length * 0.5 + 22);
      bodyTilt.add(target);
      headLight.target = target;
      bodyTilt.add(headLight);
    }
  }

  // Zero-cost projected headlight road beam cone at night (makes night driving crisp even on LOW/Mobile!)
  const beamLen = isPolice ? 17.5 : isSuspect ? 14.5 : 10.5;
  const beamWidth = isPolice ? 7.6 : isSuspect ? 6.2 : 4.8;
  const beamGeo = new THREE.PlaneGeometry(beamWidth, beamLen);
  beamGeo.rotateX(-Math.PI / 2);
  const headlightBeamMat = new THREE.MeshBasicMaterial({
    map: getHeadlightBeamTex(),
    transparent: true,
    opacity: isPolice ? 0.68 : 0.48,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const headlightBeam = new THREE.Mesh(beamGeo, headlightBeamMat);
  headlightBeam.position.set(0, 0.09, length * 0.48 + beamLen * 0.5);
  headlightBeam.visible = false;
  root.add(headlightBeam);

  return {
    root,
    bodyTilt,
    frontWheels,
    brakeLightMat,
    boostFlame,
    sirenRedMat,
    sirenBlueMat,
    sirenRedLight,
    sirenBlueLight,
    headLight,
    updateVisuals: ({
      x,
      y,
      z,
      yaw,
      roll,
      pitch,
      steerAngle,
      braking,
      boosting,
      sirensOn,
      isNight,
      time,
      hpRatio,
    }) => {
      root.position.set(x, Math.max(0, y - height * 0.5), z);
      root.rotation.y = yaw;
      bodyTilt.rotation.z = roll;
      bodyTilt.rotation.x = pitch;

      for (const fw of frontWheels) {
        fw.rotation.y = steerAngle;
      }

      brakeLightMat.emissiveIntensity = braking ? 2.8 : 0.45;

      if (hpBar && hpRatio !== undefined) {
        hpBar.updateHp(hpRatio);
      }

      // Progressive visual chassis damage: paint scuffing, flickering headlights, and charred wreck!
      if (hpRatio !== undefined) {
        const clampedHp = Math.max(0, Math.min(1, hpRatio));
        if (clampedHp <= 0.001) {
          primaryMat.color.copy(charredColor);
          primaryMat.roughness = 0.92;
          if ('clearcoat' in primaryMat) primaryMat.clearcoat = 0.05;
          headlightMat.emissiveIntensity = 0;
        } else {
          const wear = Math.max(0, 1 - clampedHp / 0.7);
          primaryMat.color.copy(primaryBaseColor).lerp(charredColor, wear * 0.42);
          primaryMat.roughness = baseRoughness + wear * 0.5;
          if ('clearcoat' in primaryMat) primaryMat.clearcoat = baseClearcoat * (1 - wear * 0.7);
          // Electrical headlight flicker when critically damaged (< 38% HP)
          if (clampedHp < 0.38) {
            const flicker = Math.sin(time * 38 + x) * Math.sin(time * 17) > -0.25;
            headlightMat.emissiveIntensity = flicker ? 1.6 : 0.12;
          } else {
            headlightMat.emissiveIntensity = 1.8;
          }
        }
      }

      if (targetRingInner && targetRingOuter) {
        const alive = hpRatio === undefined || hpRatio > 0;
        targetRingInner.visible = alive;
        targetRingOuter.visible = alive;
        if (alive) {
          const pulse = 1 + Math.sin(time * 7) * 0.08;
          targetRingInner.scale.setScalar(pulse);
          targetRingOuter.scale.setScalar(1 + Math.sin(time * 7 - 0.8) * 0.12);
        }
      }

      if (boostFlame) {
        boostFlame.visible = boosting;
        if (boosting) {
          const pulse = 0.85 + Math.sin(time * 45) * 0.25;
          boostFlame.scale.set(1, 1, pulse);
        }
      }

      if (sirenRedMat && sirenBlueMat) {
        if (sirensOn) {
          // Authentic double-strobe LED police flash pattern (red-red / blue-blue)
          const cycle = (time * 3.4) % 1;
          const redOn = (cycle >= 0.0 && cycle < 0.14) || (cycle >= 0.2 && cycle < 0.36);
          const blueOn = (cycle >= 0.5 && cycle < 0.64) || (cycle >= 0.7 && cycle < 0.86);
          const pointPower = isNight ? 36 : 11.5;
          const glowOpacity = isNight ? 0.92 : 0.44;

          sirenRedMat.emissiveIntensity = redOn ? 4.4 : 0.22;
          sirenBlueMat.emissiveIntensity = blueOn ? 4.4 : 0.22;
          if (sirenRedLight && sirenBlueLight) {
            sirenRedLight.intensity = redOn ? pointPower : 0;
            sirenBlueLight.intensity = blueOn ? pointPower : 0;
          }

          if (sirenRedGlow && sirenBlueGlow) {
            (sirenRedGlow.material as THREE.MeshBasicMaterial).opacity = redOn ? glowOpacity : 0;
            (sirenBlueGlow.material as THREE.MeshBasicMaterial).opacity = blueOn ? glowOpacity : 0;
          }
        } else {
          sirenRedMat.emissiveIntensity = 0.2;
          sirenBlueMat.emissiveIntensity = 0.2;
          if (sirenRedLight && sirenBlueLight) {
            sirenRedLight.intensity = 0;
            sirenBlueLight.intensity = 0;
          }
          if (sirenRedGlow && sirenBlueGlow) {
            (sirenRedGlow.material as THREE.MeshBasicMaterial).opacity = 0;
            (sirenBlueGlow.material as THREE.MeshBasicMaterial).opacity = 0;
          }
        }
      }

      const aliveNow = hpRatio === undefined || hpRatio > 0;
      const damagedFlicker =
        hpRatio !== undefined && hpRatio < 0.38 && hpRatio > 0
          ? Math.sin(time * 38 + x) > -0.2
            ? 1
            : 0.2
          : 1;

      headlightBeam.visible = isNight && aliveNow;
      if (headlightBeam.visible) {
        headlightBeamMat.opacity = (isPolice ? 0.72 : isSuspect ? 0.54 : 0.42) * damagedFlicker;
      }

      if (headLight) {
        headLight.intensity = isNight && aliveNow ? 44 * damagedFlicker : 0;
      }
    },
  };
}
