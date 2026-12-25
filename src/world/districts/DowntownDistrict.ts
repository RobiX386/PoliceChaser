import * as THREE from 'three';
import type { DistrictBuildContext } from '../map/OrganicCityBuilder';
import type { LandmarkPlotDef, ParkingLotDef } from '../map/CityBlueprint';

interface PlacedRect {
  x: number;
  z: number;
  halfW: number;
  halfD: number;
}

interface SharedPropAssets {
  trunkMat: THREE.MeshStandardMaterial;
  palmFrondMat: THREE.MeshStandardMaterial;
  leafMatA: THREE.MeshStandardMaterial;
  leafMatB: THREE.MeshStandardMaterial;
  poleMat: THREE.MeshStandardMaterial;
  lampGlowMat: THREE.MeshStandardMaterial;
  woodMat: THREE.MeshStandardMaterial;
  metalDarkMat: THREE.MeshStandardMaterial;
  metalLightMat: THREE.MeshStandardMaterial;
  coneOrangeMat: THREE.MeshStandardMaterial;
  coneStripeMat: THREE.MeshStandardMaterial;
  newsRedMat: THREE.MeshStandardMaterial;
  newsBlueMat: THREE.MeshStandardMaterial;
  newsWindowMat: THREE.MeshStandardMaterial;
  benchAdMat: THREE.MeshStandardMaterial;
  flowerBedMat: THREE.MeshStandardMaterial;
  flowerColors: THREE.MeshStandardMaterial[];
  beaconRedMat: THREE.MeshStandardMaterial;
  helipadTex: THREE.CanvasTexture;
  // Shared reusable geometries
  palmTrunkGeo: THREE.CylinderGeometry;
  palmFrondGeo: THREE.ConeGeometry;
  leafTrunkGeo: THREE.CylinderGeometry;
  leafCrownMainGeo: THREE.DodecahedronGeometry;
  leafCrownSubGeo: THREE.DodecahedronGeometry;
  coneBaseGeo: THREE.BoxGeometry;
  coneBodyGeo: THREE.ConeGeometry;
  coneBandGeo: THREE.CylinderGeometry;
  lampBaseGeo: THREE.CylinderGeometry;
  lampPoleGeo: THREE.CylinderGeometry;
  lampArmGeo: THREE.BoxGeometry;
  lampHeadGeo: THREE.BoxGeometry;
  parkBaseGeo: THREE.CylinderGeometry;
  parkPoleGeo: THREE.CylinderGeometry;
  parkGlobeGeo: THREE.DodecahedronGeometry;
  parkCapGeo: THREE.ConeGeometry;
  newsBodyGeo: THREE.BoxGeometry;
  newsCapGeo: THREE.BoxGeometry;
  newsWindowGeo: THREE.BoxGeometry;
  newsCoinGeo: THREE.BoxGeometry;
  benchSeatGeo: THREE.BoxGeometry;
  benchBackGeo: THREE.BoxGeometry;
  benchLegGeo: THREE.BoxGeometry;
}

const DOWNTOWN_BOUNDS = {
  minX: 4,
  maxX: 295,
  minZ: -295,
  maxZ: 20,
} as const;

const TOWER_TINTS = [0xe2e8f0, 0xdbeafe, 0xefe9dc, 0xd1e7e8, 0xd6dce8, 0xe8dfd5];
const PODIUM_COLORS = [0xcbd5e1, 0xd8d3c8, 0xb8c5d6, 0xd1ccc0, 0x94a3b8];
const ROOF_TRIM_COLORS = [0x475569, 0x334155, 0x525d6b, 0x64748b];

function createSeededRng(initialSeed: number): () => number {
  let state = initialSeed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function createHelipadTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for helipad');

  // Dark weathered helipad asphalt deck
  ctx.fillStyle = '#28313d';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle surface grain
  const rng = createSeededRng(90210);
  for (let i = 0; i < 2200; i++) {
    const gx = rng() * 512;
    const gy = rng() * 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(gx, gy, 2.5, 2.5);
  }

  // Outer yellow caution dashed ring
  ctx.save();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 12;
  ctx.setLineDash([28, 18]);
  ctx.beginPath();
  ctx.arc(256, 256, 224, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Crisp white landing circle
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 22;
  ctx.beginPath();
  ctx.arc(256, 256, 184, 0, Math.PI * 2);
  ctx.stroke();

  // Bold geometric white 'H'
  ctx.fillStyle = '#f8fafc';
  const barW = 36;
  const barH = 200;
  const leftX = 166;
  const rightX = 310;
  const topY = 156;
  ctx.fillRect(leftX, topY, barW, barH);
  ctx.fillRect(rightX, topY, barW, barH);
  ctx.fillRect(leftX, 238, rightX - leftX + barW, 36);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createPoliceSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for police sign');

  ctx.fillStyle = '#0f2342';
  ctx.fillRect(0, 0, 512, 128);

  // Gold civic border
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, 496, 112);

  // Subtle blue accent underline
  ctx.fillStyle = '#3b82f6';
  ctx.fillRect(26, 98, 460, 6);

  // Star badges on left & right
  const drawBadge = (cx: number, cy: number) => {
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 22 : 10;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  };
  drawBadge(58, 60);
  drawBadge(454, 60);

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 58px Segoe UI, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('POLICE HQ', 256, 58);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createSharedAssets(ctx: DistrictBuildContext): SharedPropAssets {
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff7dc,
    emissive: 0xffd57a,
    emissiveIntensity: 0.45,
  });
  ctx.emissiveMaterials.push(lampGlowMat);

  return {
    trunkMat: new THREE.MeshStandardMaterial({ color: 0x856445, roughness: 0.92, flatShading: true }),
    palmFrondMat: new THREE.MeshStandardMaterial({ color: 0x4b8a32, roughness: 0.85, flatShading: true }),
    leafMatA: new THREE.MeshStandardMaterial({ color: 0x46792a, roughness: 0.9, flatShading: true }),
    leafMatB: new THREE.MeshStandardMaterial({ color: 0x5c9134, roughness: 0.9, flatShading: true }),
    poleMat: new THREE.MeshStandardMaterial({ color: 0x2c3543, roughness: 0.55, metalness: 0.45, flatShading: true }),
    lampGlowMat,
    woodMat: new THREE.MeshStandardMaterial({ color: 0x9c6638, roughness: 0.86, flatShading: true }),
    metalDarkMat: new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5, metalness: 0.55 }),
    metalLightMat: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.5 }),
    coneOrangeMat: new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55, flatShading: true }),
    coneStripeMat: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 }),
    newsRedMat: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55, flatShading: true }),
    newsBlueMat: new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.55, flatShading: true }),
    newsWindowMat: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.35 }),
    benchAdMat: new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.5 }),
    flowerBedMat: new THREE.MeshStandardMaterial({ color: 0x3b6826, roughness: 0.95, flatShading: true }),
    flowerColors: [
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.8, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.8, flatShading: true }),
      new THREE.MeshStandardMaterial({ color: 0xc084fc, roughness: 0.8, flatShading: true }),
    ],
    beaconRedMat: new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff1f1f,
      emissiveIntensity: 1.85,
      toneMapped: false,
    }),
    helipadTex: createHelipadTexture(),
    palmTrunkGeo: new THREE.CylinderGeometry(0.17, 0.32, 1.0, 6),
    palmFrondGeo: new THREE.ConeGeometry(0.62, 3.1, 4),
    leafTrunkGeo: new THREE.CylinderGeometry(0.26, 0.4, 2.2, 6),
    leafCrownMainGeo: new THREE.DodecahedronGeometry(2.15, 1),
    leafCrownSubGeo: new THREE.DodecahedronGeometry(1.45, 1),
    coneBaseGeo: new THREE.BoxGeometry(0.58, 0.08, 0.58),
    coneBodyGeo: new THREE.ConeGeometry(0.24, 0.82, 7),
    coneBandGeo: new THREE.CylinderGeometry(0.11, 0.16, 0.18, 7),
    lampBaseGeo: new THREE.CylinderGeometry(0.22, 0.28, 0.55, 6),
    lampPoleGeo: new THREE.CylinderGeometry(0.1, 0.15, 5.4, 6),
    lampArmGeo: new THREE.BoxGeometry(0.14, 0.14, 1.45),
    lampHeadGeo: new THREE.BoxGeometry(0.45, 0.22, 0.72),
    parkBaseGeo: new THREE.CylinderGeometry(0.2, 0.28, 0.6, 6),
    parkPoleGeo: new THREE.CylinderGeometry(0.09, 0.12, 3.4, 6),
    parkGlobeGeo: new THREE.DodecahedronGeometry(0.36, 1),
    parkCapGeo: new THREE.ConeGeometry(0.36, 0.22, 6),
    newsBodyGeo: new THREE.BoxGeometry(0.68, 1.12, 0.56),
    newsCapGeo: new THREE.BoxGeometry(0.74, 0.14, 0.62),
    newsWindowGeo: new THREE.BoxGeometry(0.5, 0.44, 0.05),
    newsCoinGeo: new THREE.BoxGeometry(0.18, 0.14, 0.06),
    benchSeatGeo: new THREE.BoxGeometry(2.35, 0.12, 0.62),
    benchBackGeo: new THREE.BoxGeometry(2.35, 0.56, 0.12),
    benchLegGeo: new THREE.BoxGeometry(0.12, 0.52, 0.56),
  };
}

function createPalmTree(assets: SharedPropAssets, x: number, y: number, z: number, height: number, yaw: number): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(assets.palmTrunkGeo, assets.trunkMat);
  trunk.scale.set(1, height, 1);
  trunk.position.y = height * 0.5;
  trunk.rotation.z = 0.07;
  trunk.castShadow = true;
  g.add(trunk);

  const topOffsetX = -Math.sin(0.07) * height * 0.5;
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const frond = new THREE.Mesh(assets.palmFrondGeo, assets.palmFrondMat);
    frond.position.set(topOffsetX + Math.cos(angle) * 1.15, height - 0.15, Math.sin(angle) * 1.15);
    frond.rotation.z = -Math.PI * 0.42;
    frond.rotation.y = -angle;
    frond.castShadow = true;
    g.add(frond);
  }
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  return g;
}

function createLeafyTree(
  assets: SharedPropAssets,
  x: number,
  y: number,
  z: number,
  scale: number,
  altShade: boolean,
): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(assets.leafTrunkGeo, assets.trunkMat);
  trunk.position.y = 1.1;
  trunk.castShadow = true;
  g.add(trunk);

  const foliageMat = altShade ? assets.leafMatB : assets.leafMatA;
  const crown1 = new THREE.Mesh(assets.leafCrownMainGeo, foliageMat);
  crown1.position.y = 3.2;
  crown1.scale.set(1.18, 0.88, 1.18);
  crown1.castShadow = true;
  g.add(crown1);

  const crown2 = new THREE.Mesh(assets.leafCrownSubGeo, foliageMat);
  crown2.position.set(0.95, 3.85, 0.55);
  crown2.castShadow = true;
  g.add(crown2);

  const crown3 = new THREE.Mesh(assets.leafCrownSubGeo, foliageMat);
  crown3.position.set(-0.9, 3.55, -0.5);
  crown3.scale.setScalar(0.88);
  crown3.castShadow = true;
  g.add(crown3);

  g.scale.setScalar(scale);
  g.position.set(x, y, z);
  return g;
}

function createStreetLamp(assets: SharedPropAssets, x: number, y: number, z: number, yaw: number): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(assets.lampBaseGeo, assets.poleMat);
  base.position.y = 0.27;
  const pole = new THREE.Mesh(assets.lampPoleGeo, assets.poleMat);
  pole.position.y = 2.95;
  pole.castShadow = true;

  const arm = new THREE.Mesh(assets.lampArmGeo, assets.poleMat);
  arm.position.set(0, 5.55, 0.65);

  const head = new THREE.Mesh(assets.lampHeadGeo, assets.lampGlowMat);
  head.position.set(0, 5.46, 1.25);

  g.add(base, pole, arm, head);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  return g;
}

function createParkLamp(assets: SharedPropAssets, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(assets.parkBaseGeo, assets.poleMat);
  base.position.y = 0.3;
  const pole = new THREE.Mesh(assets.parkPoleGeo, assets.poleMat);
  pole.position.y = 2.1;
  pole.castShadow = true;

  const globe = new THREE.Mesh(assets.parkGlobeGeo, assets.lampGlowMat);
  globe.position.y = 4.0;

  const cap = new THREE.Mesh(assets.parkCapGeo, assets.poleMat);
  cap.position.y = 4.35;

  g.add(base, pole, globe, cap);
  g.position.set(x, y, z);
  return g;
}

function createNewspaperBox(assets: SharedPropAssets, x: number, y: number, z: number, yaw: number, isRed: boolean): THREE.Group {
  const g = new THREE.Group();
  const mat = isRed ? assets.newsRedMat : assets.newsBlueMat;
  const body = new THREE.Mesh(assets.newsBodyGeo, mat);
  body.position.y = 0.56;
  body.castShadow = true;

  const cap = new THREE.Mesh(assets.newsCapGeo, mat);
  cap.position.y = 1.16;

  const windowPanel = new THREE.Mesh(assets.newsWindowGeo, assets.newsWindowMat);
  windowPanel.position.set(0, 0.76, 0.28);

  const coinSlot = new THREE.Mesh(assets.newsCoinGeo, assets.metalLightMat);
  coinSlot.position.set(0.2, 1.0, 0.28);

  g.add(body, cap, windowPanel, coinSlot);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  return g;
}

function createBusStopBench(assets: SharedPropAssets, x: number, y: number, z: number, yaw: number, withAdBack: boolean): THREE.Group {
  const g = new THREE.Group();
  const seat = new THREE.Mesh(assets.benchSeatGeo, assets.woodMat);
  seat.position.y = 0.52;
  seat.castShadow = true;

  const back = new THREE.Mesh(
    assets.benchBackGeo,
    withAdBack ? assets.benchAdMat : assets.woodMat,
  );
  back.position.set(0, 0.88, -0.26);
  back.castShadow = true;

  for (const sx of [-0.96, 0.96]) {
    const leg = new THREE.Mesh(assets.benchLegGeo, assets.metalDarkMat);
    leg.position.set(sx, 0.26, 0);
    g.add(leg);
  }

  g.add(seat, back);
  g.position.set(x, y, z);
  g.rotation.y = yaw;
  return g;
}

function createTrafficCone(assets: SharedPropAssets, x: number, y: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(assets.coneBaseGeo, assets.metalDarkMat);
  base.position.y = 0.04;
  const cone = new THREE.Mesh(assets.coneBodyGeo, assets.coneOrangeMat);
  cone.position.y = 0.45;
  cone.castShadow = true;
  const stripe = new THREE.Mesh(assets.coneBandGeo, assets.coneStripeMat);
  stripe.position.y = 0.55;
  g.add(base, cone, stripe);
  g.position.set(x, y, z);
  return g;
}

function createParkedPoliceCruiser(
  ctx: DistrictBuildContext,
  assets: SharedPropAssets,
  x: number,
  z: number,
  yaw: number,
  id: string,
): THREE.Group {
  const g = new THREE.Group();
  const w = 2.05;
  const chassisH = 0.62;
  const length = 4.55;

  const blackMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.36, metalness: 0.25, flatShading: true });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4, metalness: 0.15, flatShading: true });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x162234, roughness: 0.14, metalness: 0.78 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.92 });
  const blueLightMat = new THREE.MeshStandardMaterial({
    color: 0x1d8cff,
    emissive: 0x1d8cff,
    emissiveIntensity: 0.9,
  });
  const redLightMat = new THREE.MeshStandardMaterial({
    color: 0xff2233,
    emissive: 0xff1122,
    emissiveIntensity: 0.9,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfff3c4,
    emissiveIntensity: 0.4,
  });

  const chassisBottom = 0.28;
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(w, chassisH, length), blackMat);
  chassis.position.y = chassisBottom + chassisH * 0.5;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  g.add(chassis);

  // Iconic white patrol door band
  const doors = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, chassisH * 0.84, length * 0.44), whiteMat);
  doors.position.set(0, chassisBottom + chassisH * 0.5, -0.05);
  g.add(doors);

  // White cabin + dark window glass
  const cabinW = w * 0.84;
  const cabinH = 0.56;
  const cabinL = length * 0.48;
  const cabinZ = -0.22;
  const cabinY = chassisBottom + chassisH + cabinH * 0.5 - 0.04;

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabinW, cabinH, cabinL), whiteMat);
  cabin.position.set(0, cabinY, cabinZ);
  cabin.castShadow = true;
  g.add(cabin);

  const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(cabinW + 0.04, cabinH * 0.62, cabinL * 0.82), glassMat);
  sideGlass.position.set(0, cabinY + 0.02, cabinZ);
  g.add(sideGlass);
  const frontBackGlass = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.82, cabinH * 0.62, cabinL + 0.04), glassMat);
  frontBackGlass.position.set(0, cabinY + 0.02, cabinZ);
  g.add(frontBackGlass);

  // Police roof unit number decal
  const roofY = chassisBottom + chassisH + cabinH - 0.03;
  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(cabinW * 0.8, 1.4),
    new THREE.MeshStandardMaterial({ map: ctx.textures.policeRoofDecal, roughness: 0.45 }),
  );
  decal.rotation.x = -Math.PI / 2;
  decal.position.set(0, roofY + 0.01, cabinZ - 0.25);
  g.add(decal);

  // Roof lightbar
  const barZ = cabinZ + cabinL * 0.24;
  const barBase = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.76, 0.12, 0.3), assets.metalDarkMat);
  barBase.position.set(0, roofY + 0.05, barZ);
  g.add(barBase);

  const redLamp = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.34, 0.16, 0.28), redLightMat);
  redLamp.position.set(-cabinW * 0.19, roofY + 0.12, barZ);
  const blueLamp = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.34, 0.16, 0.28), blueLightMat);
  blueLamp.position.set(cabinW * 0.19, roofY + 0.12, barZ);
  g.add(redLamp, blueLamp);

  // Front push bar
  const pushBar = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 0.16, 0.22), assets.metalDarkMat);
  pushBar.position.set(0, chassisBottom + 0.28, length * 0.5 + 0.12);
  g.add(pushBar);

  // Headlights
  for (const sx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.06), headlightMat);
    hl.position.set(sx, chassisBottom + 0.34, length * 0.5 + 0.02);
    g.add(hl);
  }

  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.28, 10);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.3, 8);
  rimGeo.rotateZ(Math.PI / 2);

  for (const [wx, wz] of [
    [-w * 0.48, length * 0.32],
    [w * 0.48, length * 0.32],
    [-w * 0.48, -length * 0.32],
    [w * 0.48, -length * 0.32],
  ]) {
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.position.set(wx, 0.35, wz);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, assets.metalLightMat);
    rim.position.set(wx, 0.35, wz);
    g.add(tire, rim);
  }

  g.position.set(x, 0.02, z);
  g.rotation.y = yaw;

  // Solid collider aligned with parked cruiser
  const cos = Math.abs(Math.cos(yaw));
  const sin = Math.abs(Math.sin(yaw));
  const hx = (w * cos + length * sin) * 0.5;
  const hz = (w * sin + length * cos) * 0.5;
  ctx.physics.createStaticBox(id, 'building', x, 0.75, z, hx, 0.75, hz);

  return g;
}

/**
 * Landmark 1: Police HQ (lm_police_hq) + 4 neatly parked cruisers in lot_police_hq
 */
function buildPoliceHQ(
  ctx: DistrictBuildContext,
  lm: LandmarkPlotDef,
  lot: ParkingLotDef | undefined,
  assets: SharedPropAssets,
): void {
  const hqGroup = new THREE.Group();
  hqGroup.position.set(lm.x, 0, lm.z);
  hqGroup.rotation.y = lm.rotationY;

  // Dedicated per-landmark materials so X-Ray camera occlusion fades ONLY Police HQ cleanly!
  const limestoneMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.78, flatShading: true });
  const limestoneLightMat = new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.74, flatShading: true });
  const navyMat = new THREE.MeshStandardMaterial({ color: 0x1b2e4b, roughness: 0.58, flatShading: true });
  const darkSlateMat = new THREE.MeshStandardMaterial({ color: 0x2a3a52, roughness: 0.62, flatShading: true });
  const lobbyGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1d3b5c,
    emissive: 0x60a5fa,
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.65,
  });
  const blueAccentMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    emissive: 0x3b82f6,
    emissiveIntensity: 0.5,
    roughness: 0.28,
  });
  const mastMetalMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.4, metalness: 0.6 });
  const helipadMat = new THREE.MeshStandardMaterial({ map: assets.helipadTex, roughness: 0.8 });
  const signMat = new THREE.MeshStandardMaterial({
    map: createPoliceSignTexture(),
    emissive: 0x1e40af,
    emissiveIntensity: 0.22,
    roughness: 0.4,
  });

  // Cloned facade textures for the upper executive tier windows
  const hqFacadeTex = ctx.textures.downtownFacade.clone();
  hqFacadeTex.repeat.set(3, 1);
  hqFacadeTex.needsUpdate = true;
  const hqEmissiveTex = ctx.textures.downtownEmissive.clone();
  hqEmissiveTex.repeat.set(3, 1);
  hqEmissiveTex.needsUpdate = true;

  const upperFacadeMat = new THREE.MeshStandardMaterial({
    color: 0xbcd0ea,
    map: hqFacadeTex,
    emissiveMap: hqEmissiveTex,
    emissive: new THREE.Color(0x93c5fd),
    emissiveIntensity: 0.3,
    roughness: 0.55,
  });

  // Register glowing Police HQ trim & windows in emissiveMaterials for day/sunset/night scaling
  ctx.emissiveMaterials.push(blueAccentMat, lobbyGlassMat, upperFacadeMat, signMat);

  // 1. Wide Civic Plinth (54 x 38)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(lm.width, 0.55, lm.depth), limestoneLightMat);
  plinth.position.set(0, 0.275, 0);
  plinth.receiveShadow = true;
  hqGroup.add(plinth);

  // 2. Stepped Civic Base Podium (50 x 6.4 x 31, shifted slightly north so grand portico fits within 38m depth)
  const baseW = lm.width - 4;
  const baseH = 6.4;
  const baseD = lm.depth - 7;
  const baseZ = -2.0;

  const podium = new THREE.Mesh(new THREE.BoxGeometry(baseW, baseH, baseD), limestoneMat);
  podium.position.set(0, 0.55 + baseH * 0.5, baseZ);
  podium.castShadow = true;
  podium.receiveShadow = true;
  hqGroup.add(podium);

  // Recessed navy window ribbon wrapping base podium
  const baseGlassBand = new THREE.Mesh(new THREE.BoxGeometry(baseW + 0.14, 2.35, baseD + 0.14), lobbyGlassMat);
  baseGlassBand.position.set(0, 0.55 + baseH * 0.55, baseZ);
  hqGroup.add(baseGlassBand);

  // Architectural limestone pilasters along front & rear base walls
  for (let px = -baseW * 0.44; px <= baseW * 0.45; px += 7.4) {
    for (const sz of [-1, 1]) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(1.15, baseH, 0.75), limestoneLightMat);
      pilaster.position.set(px, 0.55 + baseH * 0.5, baseZ + sz * (baseD * 0.5 + 0.12));
      pilaster.castShadow = true;
      hqGroup.add(pilaster);
    }
  }

  // Podium roof cornice & glowing Police Blue trim band
  const podiumTopY = 0.55 + baseH;
  const podiumCornice = new THREE.Mesh(new THREE.BoxGeometry(baseW + 1.0, 0.6, baseD + 1.0), limestoneLightMat);
  podiumCornice.position.set(0, podiumTopY + 0.3, baseZ);
  podiumCornice.castShadow = true;
  hqGroup.add(podiumCornice);

  const podiumBlueTrim = new THREE.Mesh(new THREE.BoxGeometry(baseW + 1.24, 0.34, baseD + 1.24), blueAccentMat);
  podiumBlueTrim.position.set(0, podiumTopY + 0.72, baseZ);
  hqGroup.add(podiumBlueTrim);

  // 3. Front Grand Entrance Portico (+Z face, looking toward dt_precinct_ave & motor pool)
  const porticoW = 20;
  const porticoD = 5.4;
  const porticoZ = baseZ + baseD * 0.5 + porticoD * 0.5;

  // Entrance steps
  const step1 = new THREE.Mesh(new THREE.BoxGeometry(porticoW + 2.4, 0.35, porticoD + 1.1), limestoneLightMat);
  step1.position.set(0, 0.72, porticoZ + 0.1);
  step1.receiveShadow = true;
  const step2 = new THREE.Mesh(new THREE.BoxGeometry(porticoW + 0.8, 0.35, porticoD - 0.5), limestoneMat);
  step2.position.set(0, 1.05, porticoZ - 0.35);
  step2.receiveShadow = true;
  hqGroup.add(step1, step2);

  // Grand recessed lobby doors
  const lobbyDoor = new THREE.Mesh(new THREE.BoxGeometry(11.6, 4.4, 0.8), lobbyGlassMat);
  lobbyDoor.position.set(0, 3.3, baseZ + baseD * 0.5 + 0.22);
  hqGroup.add(lobbyDoor);

  // 4 Monumental civic columns
  for (const cx of [-8.2, -3.2, 3.2, 8.2]) {
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.54, 4.7, 10), limestoneLightMat);
    col.position.set(cx, 3.45, porticoZ + porticoD * 0.34);
    col.castShadow = true;
    hqGroup.add(col);
  }

  // Portico canopy roof + Police Blue LED trim + 'POLICE HQ' sign
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(porticoW + 1.2, 1.15, porticoD + 0.6), navyMat);
  canopy.position.set(0, 6.2, porticoZ);
  canopy.castShadow = true;
  hqGroup.add(canopy);

  const canopyBlueStrip = new THREE.Mesh(new THREE.BoxGeometry(porticoW + 1.45, 0.28, porticoD + 0.84), blueAccentMat);
  canopyBlueStrip.position.set(0, 6.86, porticoZ);
  hqGroup.add(canopyBlueStrip);

  const hqSign = new THREE.Mesh(new THREE.BoxGeometry(12.4, 2.7, 0.38), signMat);
  hqSign.position.set(0, 8.35, baseZ + baseD * 0.5 + 0.45);
  hqGroup.add(hqSign);

  // 4. Stepped Upper Navy Command Tier
  const upperW = baseW - 7.5;
  const upperH = 6.2;
  const upperD = baseD - 5.5;
  const upperBaseY = podiumTopY + 0.9;
  const upperTopY = upperBaseY + upperH;

  const upperBody = new THREE.Mesh(new THREE.BoxGeometry(upperW, upperH, upperD), upperFacadeMat);
  upperBody.position.set(0, upperBaseY + upperH * 0.5, baseZ);
  upperBody.castShadow = true;
  upperBody.receiveShadow = true;
  hqGroup.add(upperBody);

  // Solid navy corner buttresses framing the upper glazed tier
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const buttress = new THREE.Mesh(new THREE.BoxGeometry(3.2, upperH + 0.5, 3.2), navyMat);
      buttress.position.set(sx * (upperW * 0.5 - 1.2), upperBaseY + upperH * 0.5 + 0.15, baseZ + sz * (upperD * 0.5 - 1.2));
      buttress.castShadow = true;
      hqGroup.add(buttress);
    }
  }

  // Upper roof parapet + glowing Police Blue crown rim
  const roofParapet = new THREE.Mesh(new THREE.BoxGeometry(upperW + 1.0, 0.75, upperD + 1.0), navyMat);
  roofParapet.position.set(0, upperTopY + 0.35, baseZ);
  roofParapet.castShadow = true;
  roofParapet.receiveShadow = true;
  hqGroup.add(roofParapet);

  const roofBlueRim = new THREE.Mesh(new THREE.BoxGeometry(upperW + 1.26, 0.32, upperD + 1.26), blueAccentMat);
  roofBlueRim.position.set(0, upperTopY + 0.82, baseZ);
  hqGroup.add(roofBlueRim);

  const roofDeckY = upperTopY + 0.75;

  // 5. Rooftop Helipad (East-Center side of upper roof, super visible from helicopter camera!)
  const heliX = 8.2;
  const heliZ = baseZ;
  const heliR = 8.2;

  const helipadPlinth = new THREE.Mesh(new THREE.CylinderGeometry(heliR + 0.7, heliR + 1.1, 0.5, 16), darkSlateMat);
  helipadPlinth.position.set(heliX, roofDeckY + 0.25, heliZ);
  helipadPlinth.receiveShadow = true;
  hqGroup.add(helipadPlinth);

  const helipadSurface = new THREE.Mesh(new THREE.CylinderGeometry(heliR, heliR, 0.08, 24), helipadMat);
  helipadSurface.position.set(heliX, roofDeckY + 0.54, heliZ);
  helipadSurface.receiveShadow = true;
  hqGroup.add(helipadSurface);

  // 4 Red Corner Beacon Lights around the Helipad
  const beaconOffset = heliR * 0.76;
  for (const [bx, bz] of [
    [heliX - beaconOffset, heliZ - beaconOffset],
    [heliX + beaconOffset, heliZ - beaconOffset],
    [heliX - beaconOffset, heliZ + beaconOffset],
    [heliX + beaconOffset, heliZ + beaconOffset],
  ]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 0.55, 6), darkSlateMat);
    post.position.set(bx, roofDeckY + 0.55, bz);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 8), assets.beaconRedMat);
    bulb.position.set(bx, roofDeckY + 0.92, bz);
    hqGroup.add(post, bulb);
  }

  // 6. Rooftop Command Penthouse + Tall Radar/Comms Mast (West side of upper roof)
  const cmdX = -11.5;
  const cmdZ = baseZ;
  const cmdW = 12.5;
  const cmdH = 3.2;
  const cmdD = 14.5;

  const cmdPenthouse = new THREE.Mesh(new THREE.BoxGeometry(cmdW, cmdH, cmdD), darkSlateMat);
  cmdPenthouse.position.set(cmdX, roofDeckY + cmdH * 0.5, cmdZ);
  cmdPenthouse.castShadow = true;
  hqGroup.add(cmdPenthouse);

  const cmdBlueBand = new THREE.Mesh(new THREE.BoxGeometry(cmdW + 0.2, 0.28, cmdD + 0.2), blueAccentMat);
  cmdBlueBand.position.set(cmdX, roofDeckY + cmdH - 0.2, cmdZ);
  hqGroup.add(cmdBlueBand);

  const mastBaseY = roofDeckY + cmdH;
  const mastPedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.35, 1.1, 8), navyMat);
  mastPedestal.position.set(cmdX, mastBaseY + 0.55, cmdZ);
  hqGroup.add(mastPedestal);

  const mastPole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 8.8, 8), mastMetalMat);
  mastPole.position.set(cmdX, mastBaseY + 5.2, cmdZ);
  mastPole.castShadow = true;
  hqGroup.add(mastPole);

  // Crossbar antenna arms
  const crossArm1 = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.16, 0.16), mastMetalMat);
  crossArm1.position.set(cmdX, mastBaseY + 6.4, cmdZ);
  const crossArm2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 3.4), mastMetalMat);
  crossArm2.position.set(cmdX, mastBaseY + 7.6, cmdZ);
  hqGroup.add(crossArm1, crossArm2);

  // Radar scanner bar & white dome
  const radarDome = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 8), limestoneLightMat);
  radarDome.position.set(cmdX + 2.8, mastBaseY + 0.85, cmdZ - 3.2);
  const radarBar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.38, 0.42), limestoneLightMat);
  radarBar.position.set(cmdX, mastBaseY + 4.4, cmdZ);
  radarBar.rotation.y = 0.55;
  hqGroup.add(radarDome, radarBar);

  // Top aviation warning red beacon on comms mast
  const tipBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.36, 8, 8), assets.beaconRedMat);
  tipBeacon.position.set(cmdX, mastBaseY + 9.7, cmdZ);
  hqGroup.add(tipBeacon);

  ctx.group.add(hqGroup);

  // Solid physics collider for Police HQ
  ctx.physics.createStaticBox(lm.id, 'building', lm.x, 7.5, lm.z, lm.width * 0.5, 7.5, lm.depth * 0.5);

  // Register X-Ray occluder with all Police HQ materials
  ctx.addOccluder({
    minX: lm.x - lm.width * 0.5 - 1.5,
    maxX: lm.x + lm.width * 0.5 + 1.5,
    minY: 0,
    maxY: mastBaseY + 9.8,
    minZ: lm.z - lm.depth * 0.5 - 1.5,
    maxZ: lm.z + lm.depth * 0.5 + 1.5,
    materials: [
      limestoneMat,
      limestoneLightMat,
      navyMat,
      darkSlateMat,
      lobbyGlassMat,
      blueAccentMat,
      mastMetalMat,
      helipadMat,
      signMat,
      upperFacadeMat,
    ],
    opacity: 1,
  });

  // 7. Park 4 static low-poly police cruisers neatly along the NORTH edge of lot_police_hq
  // Leaving the center repair_downtown station (cx: 172, cz: -146, radius 12m) completely clear!
  const lotCx = lot?.cx ?? 172;
  const lotCz = lot?.cz ?? -146;
  const lotHalfD = (lot?.depth ?? 44) * 0.5;
  const parkZ = lotCz - lotHalfD + 5.0; // -163.0 -> 17m north of repair station center (> 12m clear!)
  const cruiserOffsetsX = [-18, -7, 7, 18];

  cruiserOffsetsX.forEach((ox, idx) => {
    const cx = lotCx + ox;
    const cruiser = createParkedPoliceCruiser(ctx, assets, cx, parkZ, 0, `hq_parked_cruiser_${idx}`);
    ctx.group.add(cruiser);
  });

  // Destructible motor-pool safety cones at the outer north corners of the lot (far from center 12m radius)
  for (const conePos of [
    [lotCx - 25.5, parkZ + 2.5],
    [lotCx - 25.5, parkZ - 1.5],
    [lotCx + 25.5, parkZ + 2.5],
    [lotCx + 25.5, parkZ - 1.5],
  ]) {
    const cone = createTrafficCone(assets, conePos[0], 0.02, conePos[1]);
    ctx.addDestructible(cone, conePos[0], conePos[1], 0.65, 0xf97316);
  }
}

/**
 * Landmark 2: Lush Downtown Civic Park (lm_civic_park)
 */
function buildCivicPark(
  ctx: DistrictBuildContext,
  lm: LandmarkPlotDef,
  assets: SharedPropAssets,
): void {
  const { x: cx, z: cz, width: w, depth: d } = lm;

  // Stone outer curb
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xc9c4b0, roughness: 0.88, flatShading: true });
  const curb = new THREE.Mesh(new THREE.BoxGeometry(w, 0.34, d), curbMat);
  curb.position.set(cx, 0.17, cz);
  curb.receiveShadow = true;
  ctx.group.add(curb);

  // Raised lush green lawn
  const parkGrassTex = ctx.textures.grass.clone();
  parkGrassTex.repeat.set(5, 5);
  parkGrassTex.needsUpdate = true;
  const lawnMat = new THREE.MeshStandardMaterial({ map: parkGrassTex, roughness: 0.92 });
  const lawn = new THREE.Mesh(new THREE.BoxGeometry(w - 2.4, 0.38, d - 2.4), lawnMat);
  lawn.position.set(cx, 0.21, cz);
  lawn.receiveShadow = true;
  ctx.group.add(lawn);

  // Criss-cross stone walkways + central circular plaza
  const walkTex = ctx.textures.sidewalk.clone();
  walkTex.repeat.set(1, 7);
  walkTex.needsUpdate = true;
  const walkMatNS = new THREE.MeshStandardMaterial({ map: walkTex, roughness: 0.88 });

  const walkTexEW = ctx.textures.sidewalk.clone();
  walkTexEW.repeat.set(7, 1);
  walkTexEW.needsUpdate = true;
  const walkMatEW = new THREE.MeshStandardMaterial({ map: walkTexEW, roughness: 0.88 });

  const plazaMat = new THREE.MeshStandardMaterial({ map: ctx.textures.sidewalk, roughness: 0.86 });

  const pathNS = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.06, d - 0.4), walkMatNS);
  pathNS.position.set(cx, 0.41, cz);
  pathNS.receiveShadow = true;

  const pathEW = new THREE.Mesh(new THREE.BoxGeometry(w - 0.4, 0.06, 5.8), walkMatEW);
  pathEW.position.set(cx, 0.415, cz);
  pathEW.receiveShadow = true;

  const centralPlaza = new THREE.Mesh(new THREE.CylinderGeometry(10.6, 11.1, 0.09, 28), plazaMat);
  centralPlaza.position.set(cx, 0.42, cz);
  centralPlaza.receiveShadow = true;

  ctx.group.add(pathNS, pathEW, centralPlaza);

  // Central Tiered Fountain & Civic Sculpture (solid collider!)
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe2dfd5, roughness: 0.78, flatShading: true });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.22,
    roughness: 0.16,
    metalness: 0.25,
  });
  const sprayMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    transparent: true,
    opacity: 0.72,
    roughness: 0.2,
  });
  const bronzeMat = new THREE.MeshStandardMaterial({
    color: 0xd99b26,
    roughness: 0.35,
    metalness: 0.72,
    flatShading: true,
  });

  const fountainGroup = new THREE.Group();
  fountainGroup.position.set(cx, 0.46, cz);

  const outerBasin = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.65, 0.92, 16), stoneMat);
  outerBasin.position.y = 0.46;
  outerBasin.castShadow = true;
  outerBasin.receiveShadow = true;

  const lowerWater = new THREE.Mesh(new THREE.CylinderGeometry(4.65, 4.65, 0.14, 16), waterMat);
  lowerWater.position.y = 0.86;

  const midPedestal = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.55, 1.5, 12), stoneMat);
  midPedestal.position.y = 1.45;
  midPedestal.castShadow = true;

  const midBowl = new THREE.Mesh(new THREE.CylinderGeometry(2.75, 1.85, 0.56, 14), stoneMat);
  midBowl.position.y = 2.25;
  midBowl.castShadow = true;

  const midWater = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.35, 0.12, 14), waterMat);
  midWater.position.y = 2.52;

  const topSpire = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.72, 1.45, 8), stoneMat);
  topSpire.position.y = 3.2;
  topSpire.castShadow = true;

  const sculptureFinial = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), bronzeMat);
  sculptureFinial.position.y = 4.35;
  sculptureFinial.castShadow = true;

  const waterPlume = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.6, 10), sprayMat);
  waterPlume.position.y = 3.25;

  fountainGroup.add(outerBasin, lowerWater, midPedestal, midBowl, midWater, topSpire, sculptureFinial, waterPlume);
  ctx.group.add(fountainGroup);

  // Solid collider for central fountain
  ctx.physics.createStaticBox('civic_park_fountain', 'building', cx, 1.5, cz, 5.4, 1.5, 5.4);

  // 4 Destructible Park Benches facing the central fountain on plaza diagonals
  const diagR = 8.7;
  for (let i = 0; i < 4; i++) {
    const angle = Math.PI * 0.25 + (i * Math.PI) / 2;
    const bx = cx + Math.cos(angle) * diagR;
    const bz = cz + Math.sin(angle) * diagR;
    const yaw = Math.atan2(cx - bx, cz - bz);
    const bench = createBusStopBench(assets, bx, 0.46, bz, yaw, false);
    ctx.addDestructible(bench, bx, bz, 1.05, 0x9c6638);
  }

  // 4 Additional Park Benches along the cardinal walkways
  const walkwayBenches: Array<[number, number, number]> = [
    [cx - 4.3, cz - 17, Math.PI * 0.5],
    [cx + 4.3, cz + 17, -Math.PI * 0.5],
    [cx - 17, cz + 4.3, Math.PI],
    [cx + 17, cz - 4.3, 0],
  ];
  for (const [bx, bz, yaw] of walkwayBenches) {
    const bench = createBusStopBench(assets, bx, 0.42, bz, yaw, false);
    ctx.addDestructible(bench, bx, bz, 1.05, 0x9c6638);
  }

  // 8 Decorative Glowing Park Lamps (4 around central plaza + 4 at cardinal park entrances)
  const parkLamps: Array<[number, number]> = [
    [cx - 4.2, cz - 9.8],
    [cx + 4.2, cz + 9.8],
    [cx - 9.8, cz + 4.2],
    [cx + 9.8, cz - 4.2],
    [cx + 4.2, cz - 24.5],
    [cx - 4.2, cz + 24.5],
    [cx - 24.5, cz - 4.2],
    [cx + 24.5, cz + 4.2],
  ];
  for (const [lx, lz] of parkLamps) {
    const lamp = createParkLamp(assets, lx, 0.4, lz);
    ctx.addDestructible(lamp, lx, lz, 0.75, 0xffd57a);
  }

  // Lush Palm Trees, Leafy Trees & Blooming Flowerbeds in all 4 quadrant lawns
  const quadrants: Array<[number, number]> = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ];
  quadrants.forEach(([sx, sz], qi) => {
    // Tall corner palm tree framing the park
    ctx.group.add(createPalmTree(assets, cx + sx * 22.0, 0.4, cz + sz * 22.0, 7.6 + (qi % 2) * 0.9, qi * 1.4));
    // Inner palm tree near walkway
    ctx.group.add(createPalmTree(assets, cx + sx * 12.2, 0.4, cz + sz * 21.0, 6.8 + ((qi + 1) % 2) * 0.8, qi * 2.1));
    // Two rich leafy shade trees in quadrant center
    ctx.group.add(createLeafyTree(assets, cx + sx * 17.5, 0.4, cz + sz * 13.0, 1.15 + (qi % 2) * 0.18, qi % 2 === 0));
    ctx.group.add(createLeafyTree(assets, cx + sx * 10.5, 0.4, cz + sz * 15.8, 0.92 + ((qi + 1) % 2) * 0.14, qi % 2 !== 0));

    // Low blooming flowerbed cluster
    const fx = cx + sx * 14.5;
    const fz = cz + sz * 8.2;
    const bed = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.32, 2.2), assets.flowerBedMat);
    bed.position.set(fx, 0.56, fz);
    bed.receiveShadow = true;
    ctx.group.add(bed);

    for (let f = 0; f < 5; f++) {
      const blossom = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.32, 0),
        assets.flowerColors[(qi + f) % assets.flowerColors.length],
      );
      blossom.position.set(fx - 1.5 + f * 0.75, 0.82, fz + ((f % 2) * 0.45 - 0.22));
      ctx.group.add(blossom);
    }
  });
}

/**
 * Stepped / Tiered Mid-Rise & Skyscraper Builder (10m–22m height)
 * Uses cloned downtownFacade & downtownEmissive, registered in emissiveMaterials & addOccluder.
 */
function buildDowntownTower(
  ctx: DistrictBuildContext,
  assets: SharedPropAssets,
  x: number,
  z: number,
  w: number,
  d: number,
  totalH: number,
  archetype: number,
  rng: () => number,
  id: string,
): void {
  const towerGroup = new THREE.Group();
  towerGroup.position.set(x, 0, z);

  // Clone facade & emissive textures with repeat scaled to building dimensions
  const repX = Math.max(1, Math.round(w / 10));
  const repY = Math.max(1, Math.round(totalH / 8));

  const facadeTex = ctx.textures.downtownFacade.clone();
  facadeTex.repeat.set(repX, repY);
  facadeTex.needsUpdate = true;

  const emissiveTex = ctx.textures.downtownEmissive.clone();
  emissiveTex.repeat.set(repX, repY);
  emissiveTex.needsUpdate = true;

  const tint = TOWER_TINTS[Math.floor(rng() * TOWER_TINTS.length)];
  const facadeMat = new THREE.MeshStandardMaterial({
    color: tint,
    map: facadeTex,
    emissiveMap: emissiveTex,
    emissive: new THREE.Color(0xffd27d),
    emissiveIntensity: 0.25,
    roughness: 0.62,
  });
  ctx.emissiveMaterials.push(facadeMat);

  // Dedicated podium, glass, and trim materials so X-Ray fade stays local to this building
  const podiumMat = new THREE.MeshStandardMaterial({
    color: PODIUM_COLORS[Math.floor(rng() * PODIUM_COLORS.length)],
    roughness: 0.8,
    flatShading: true,
  });
  const lobbyGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1e3a5f,
    emissive: 0x93c5fd,
    emissiveIntensity: 0.18,
    roughness: 0.18,
    metalness: 0.68,
  });
  ctx.emissiveMaterials.push(lobbyGlassMat);

  const trimMat = new THREE.MeshStandardMaterial({
    color: ROOF_TRIM_COLORS[Math.floor(rng() * ROOF_TRIM_COLORS.length)],
    roughness: 0.72,
    flatShading: true,
  });

  const occluderMaterials: THREE.MeshStandardMaterial[] = [facadeMat, podiumMat, lobbyGlassMat, trimMat];

  // 1. Base Podium / Glazed Ground Lobby (3.2–4.0m tall)
  const podiumH = 3.2 + rng() * 0.8;
  const podium = new THREE.Mesh(new THREE.BoxGeometry(w, podiumH, d), podiumMat);
  podium.position.y = podiumH * 0.5;
  podium.castShadow = true;
  podium.receiveShadow = true;
  towerGroup.add(podium);

  // Ground-floor glass lobby band
  const lobbyGlass = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, podiumH * 0.58, d + 0.12), lobbyGlassMat);
  lobbyGlass.position.y = podiumH * 0.44;
  towerGroup.add(lobbyGlass);

  // Podium cornice ledge
  const ledge = new THREE.Mesh(new THREE.BoxGeometry(w + 0.55, 0.42, d + 0.55), trimMat);
  ledge.position.y = podiumH + 0.2;
  ledge.castShadow = true;
  towerGroup.add(ledge);

  const shaftBaseY = podiumH + 0.4;
  const remainingH = Math.max(6.2, totalH - shaftBaseY);

  let topY = shaftBaseY;

  if (archetype === 0) {
    // Archetype 0: Classic 3-Tier Setback Skyscraper + Mechanical Penthouse + Twin Antennas
    const midW = w * 0.84;
    const midD = d * 0.84;
    const midH = remainingH * 0.62;

    const midTower = new THREE.Mesh(new THREE.BoxGeometry(midW, midH, midD), facadeMat);
    midTower.position.y = shaftBaseY + midH * 0.5;
    midTower.castShadow = true;
    midTower.receiveShadow = true;
    towerGroup.add(midTower);

    const midTrim = new THREE.Mesh(new THREE.BoxGeometry(midW + 0.45, 0.36, midD + 0.45), trimMat);
    midTrim.position.y = shaftBaseY + midH + 0.18;
    towerGroup.add(midTrim);

    const crownW = midW * 0.72;
    const crownD = midD * 0.72;
    const crownH = remainingH * 0.38;
    const crownBaseY = shaftBaseY + midH + 0.36;

    const crown = new THREE.Mesh(new THREE.BoxGeometry(crownW, crownH, crownD), facadeMat);
    crown.position.y = crownBaseY + crownH * 0.5;
    crown.castShadow = true;
    crown.receiveShadow = true;
    towerGroup.add(crown);

    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(crownW + 0.35, 0.45, crownD + 0.35), trimMat);
    roofCap.position.y = crownBaseY + crownH + 0.22;
    towerGroup.add(roofCap);

    // Mechanical penthouse + dual antennas
    const mechH = 1.65;
    const mech = new THREE.Mesh(new THREE.BoxGeometry(crownW * 0.52, mechH, crownD * 0.52), trimMat);
    mech.position.set(0, crownBaseY + crownH + 0.45 + mechH * 0.5, 0);
    mech.castShadow = true;
    towerGroup.add(mech);

    for (const ax of [-crownW * 0.14, crownW * 0.14]) {
      const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.11, 3.4, 5), trimMat);
      antenna.position.set(ax, crownBaseY + crownH + 0.45 + mechH + 1.7, 0);
      towerGroup.add(antenna);
    }
    topY = crownBaseY + crownH + 0.45 + mechH + 3.4;
  } else if (archetype === 1) {
    // Archetype 1: Asymmetric Terraced Modern Tower + Rooftop HVAC Cluster
    const offX = (rng() > 0.5 ? 1 : -1) * w * 0.1;
    const offZ = (rng() > 0.5 ? 1 : -1) * d * 0.08;
    const mainW = w * 0.76;
    const mainD = d * 0.78;
    const mainH = remainingH * 0.74;

    const mainShaft = new THREE.Mesh(new THREE.BoxGeometry(mainW, mainH, mainD), facadeMat);
    mainShaft.position.set(offX, shaftBaseY + mainH * 0.5, offZ);
    mainShaft.castShadow = true;
    mainShaft.receiveShadow = true;
    towerGroup.add(mainShaft);

    const upperW = mainW * 0.68;
    const upperD = mainD * 0.68;
    const upperH = remainingH * 0.26;
    const upperY = shaftBaseY + mainH;

    const upperBlock = new THREE.Mesh(new THREE.BoxGeometry(upperW, upperH, upperD), facadeMat);
    upperBlock.position.set(offX * 0.6, upperY + upperH * 0.5, offZ * 0.6);
    upperBlock.castShadow = true;
    towerGroup.add(upperBlock);

    const parapet = new THREE.Mesh(new THREE.BoxGeometry(upperW + 0.35, 0.4, upperD + 0.35), trimMat);
    parapet.position.set(offX * 0.6, upperY + upperH + 0.2, offZ * 0.6);
    towerGroup.add(parapet);

    // Rooftop HVAC units
    for (let h = 0; h < 2; h++) {
      const hvac = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.95, 1.5), trimMat);
      hvac.position.set(offX * 0.6 + (h === 0 ? -1.4 : 1.4), upperY + upperH + 0.85, offZ * 0.6);
      towerGroup.add(hvac);
    }
    topY = upperY + upperH + 1.4;
  } else if (archetype === 2) {
    // Archetype 2: Executive Helipad Skyscraper
    const midW = w * 0.86;
    const midD = d * 0.86;
    const midH = remainingH;

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(midW, midH, midD), facadeMat);
    shaft.position.y = shaftBaseY + midH * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    towerGroup.add(shaft);

    const collar = new THREE.Mesh(new THREE.BoxGeometry(midW + 0.5, 0.55, midD + 0.5), trimMat);
    collar.position.y = shaftBaseY + midH + 0.25;
    towerGroup.add(collar);

    const roofY = shaftBaseY + midH + 0.52;
    const heliR = Math.min(midW, midD) * 0.36;
    const heliMat = new THREE.MeshStandardMaterial({ map: assets.helipadTex, roughness: 0.8 });
    occluderMaterials.push(heliMat);

    const padBase = new THREE.Mesh(new THREE.CylinderGeometry(heliR + 0.35, heliR + 0.5, 0.35, 16), trimMat);
    padBase.position.y = roofY + 0.18;
    const padTop = new THREE.Mesh(new THREE.CylinderGeometry(heliR, heliR, 0.06, 16), heliMat);
    padTop.position.y = roofY + 0.38;
    towerGroup.add(padBase, padTop);

    // Side stair bulkhead
    const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.5, 2.2), trimMat);
    bulkhead.position.set(-midW * 0.36, roofY + 0.75, -midD * 0.36);
    towerGroup.add(bulkhead);

    topY = roofY + 1.6;
  } else {
    // Archetype 3: Stepped Civic Mid-Rise with Corner Pilasters + Rooftop Spire
    const bodyW = w * 0.88;
    const bodyD = d * 0.88;
    const bodyH = remainingH * 0.72;

    const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), facadeMat);
    body.position.y = shaftBaseY + bodyH * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    towerGroup.add(body);

    // Corner vertical piers for architectural articulation
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.4, bodyH + 0.4, 1.4), podiumMat);
        pier.position.set(sx * (bodyW * 0.5 - 0.5), shaftBaseY + bodyH * 0.5, sz * (bodyD * 0.5 - 0.5));
        towerGroup.add(pier);
      }
    }

    const atticW = bodyW * 0.68;
    const atticD = bodyD * 0.68;
    const atticH = remainingH * 0.28;
    const atticY = shaftBaseY + bodyH;

    const attic = new THREE.Mesh(new THREE.BoxGeometry(atticW, atticH, atticD), podiumMat);
    attic.position.y = atticY + atticH * 0.5;
    attic.castShadow = true;
    towerGroup.add(attic);

    const roofRim = new THREE.Mesh(new THREE.BoxGeometry(atticW + 0.4, 0.36, atticD + 0.4), trimMat);
    roofRim.position.y = atticY + atticH + 0.18;
    towerGroup.add(roofRim);

    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.22, 3.0, 6), trimMat);
    spire.position.y = atticY + atticH + 1.85;
    towerGroup.add(spire);

    topY = atticY + atticH + 3.4;
  }

  ctx.group.add(towerGroup);

  // Solid physics collider covering podium footprint
  ctx.physics.createStaticBox(id, 'building', x, totalH * 0.5, z, w * 0.5, totalH * 0.5, d * 0.5);

  // Register for X-Ray camera occlusion fade
  ctx.addOccluder({
    minX: x - w * 0.5 - 1.2,
    maxX: x + w * 0.5 + 1.2,
    minY: 0,
    maxY: topY + 0.5,
    minZ: z - d * 0.5 - 1.2,
    maxZ: z + d * 0.5 + 1.2,
    materials: occluderMaterials,
    opacity: 1,
  });
}

function rectsOverlap(a: PlacedRect, b: PlacedRect, gap: number): boolean {
  return (
    Math.abs(a.x - b.x) < a.halfW + b.halfW + gap &&
    Math.abs(a.z - b.z) < a.halfD + b.halfD + gap
  );
}

function isPointInsideAnyRect(x: number, z: number, rects: PlacedRect[], margin: number): boolean {
  for (const r of rects) {
    if (Math.abs(x - r.x) <= r.halfW + margin && Math.abs(z - r.z) <= r.halfD + margin) {
      return true;
    }
  }
  return false;
}

/**
 * Populate Downtown Roundabout Island & Avenues with Palm Trees, Glowing Street Lamps,
 * and Destructible Urban Props (lamps, red/blue newspaper boxes, bus-stop benches, traffic cones).
 */
function buildDowntownStreetLife(
  ctx: DistrictBuildContext,
  assets: SharedPropAssets,
  occupiedRects: PlacedRect[],
  rng: () => number,
): void {
  const { blueprint } = ctx;
  const rb = blueprint.roundabout;

  // 1. Roundabout Central Green Island: ring of palm trees, flower planters, and destructible lamps!
  const islandPalmR = 12.6;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const px = rb.x + Math.cos(a) * islandPalmR;
    const pz = rb.z + Math.sin(a) * islandPalmR;
    ctx.group.add(createPalmTree(assets, px, 0.4, pz, 7.2 + (i % 3) * 0.65, a));
  }

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    const lx = rb.x + Math.cos(a) * 16.0;
    const lz = rb.z + Math.sin(a) * 16.0;
    const lamp = createParkLamp(assets, lx, 0.4, lz);
    ctx.addDestructible(lamp, lx, lz, 0.75, 0xffd57a);

    // Colorful flowerbeds between palms & central monument
    const fx = rb.x + Math.cos(a) * 8.2;
    const fz = rb.z + Math.sin(a) * 8.2;
    const planter = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.55, 0.42, 8), assets.flowerBedMat);
    planter.position.set(fx, 0.6, fz);
    ctx.group.add(planter);
    for (let k = 0; k < 3; k++) {
      const ka = a + (k * Math.PI * 2) / 3;
      const flower = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.32, 0),
        assets.flowerColors[(i + k) % assets.flowerColors.length],
      );
      flower.position.set(fx + Math.cos(ka) * 0.65, 0.9, fz + Math.sin(ka) * 0.65);
      ctx.group.add(flower);
    }
  }

  // 2. Avenue Sidewalk Street Furniture, Palm Trees & Destructible Props
  const placedProps: Array<{ x: number; z: number }> = [];
  const isPropSpotFree = (px: number, pz: number, minPropSpacing = 5.5): boolean => {
    if (
      px < DOWNTOWN_BOUNDS.minX - 2 ||
      px > DOWNTOWN_BOUNDS.maxX + 2 ||
      pz < DOWNTOWN_BOUNDS.minZ - 2 ||
      pz > DOWNTOWN_BOUNDS.maxZ + 2
    ) {
      return false;
    }
    if (blueprint.isPointOnRoad(px, pz, 1.25)) return false;
    if (blueprint.isPointInRiver(px, pz, 3.0)) return false;
    if (blueprint.isPointInParkingLot(px, pz, 1.2)) return false;
    if (isPointInsideAnyRect(px, pz, occupiedRects, 1.6)) return false;

    for (const rs of blueprint.repairStations) {
      if (Math.hypot(px - rs.x, pz - rs.z) < rs.radius + 3.0) return false;
    }
    for (const p of placedProps) {
      if (Math.hypot(px - p.x, pz - p.z) < minPropSpacing) return false;
    }
    return true;
  };

  const downtownRoadIds = new Set([
    'central_spine_north',
    'downtown_roundabout',
    'dt_spoke_west',
    'dt_spoke_north',
    'dt_spoke_east',
    'dt_precinct_ave',
    'midtown_diagonal',
    'midtown_cross_east',
  ]);

  let slotIndex = 0;
  for (const road of blueprint.roads) {
    if (!downtownRoadIds.has(road.id)) continue;
    const pts = road.points;
    const segCount = road.closed ? pts.length : pts.length - 1;
    const stepLen = road.id === 'downtown_roundabout' ? 16 : 20;

    for (let i = 0; i < segCount; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 6) continue;

      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;

      const steps = Math.max(1, Math.floor(len / stepLen));
      for (let s = 1; s <= steps; s++) {
        const t = (s - 0.5) / steps;
        const mx = a.x + dx * t;
        const mz = a.z + dz * t;

        // Skip segments outside Downtown quadrant
        if (mx < -15 || mx > DOWNTOWN_BOUNDS.maxX + 10 || mz < DOWNTOWN_BOUNDS.minZ - 10 || mz > DOWNTOWN_BOUNDS.maxZ + 10) {
          continue;
        }

        // For the CCW roundabout ring, (nx, nz) points inward; side = -1 places props on the outer sidewalk
        const sides = road.id === 'downtown_roundabout' ? [-1] : [-1, 1];
        for (const side of sides) {
          const offset = road.width * 0.5 + 2.15;
          const px = mx + nx * side * offset;
          const pz = mz + nz * side * offset;

          if (!isPropSpotFree(px, pz, 6.2)) continue;

          // Yaw pointing inward toward the street
          const inwardYaw = Math.atan2(-nx * side, -nz * side);
          const pick = slotIndex % 6;
          slotIndex++;

          if (pick === 0 || pick === 3) {
            // Glowing destructible street lamp
            const lamp = createStreetLamp(assets, px, 0.02, pz, inwardYaw);
            ctx.addDestructible(lamp, px, pz, 0.85, 0xffd57a);
            placedProps.push({ x: px, z: pz });
          } else if (pick === 1) {
            // Tall avenue palm tree set slightly further back on sidewalk
            const palmX = mx + nx * side * (road.width * 0.5 + 2.85);
            const palmZ = mz + nz * side * (road.width * 0.5 + 2.85);
            if (isPropSpotFree(palmX, palmZ, 5.0)) {
              ctx.group.add(createPalmTree(assets, palmX, 0.02, palmZ, 7.2 + rng() * 2.2, rng() * Math.PI * 2));
              placedProps.push({ x: palmX, z: palmZ });
            }
          } else if (pick === 2) {
            // Red & blue newspaper dispenser boxes (pair or single)
            const isRed = rng() > 0.45;
            const box = createNewspaperBox(assets, px, 0.02, pz, inwardYaw, isRed);
            ctx.addDestructible(box, px, pz, 0.75, isRed ? 0xdc2626 : 0x2563eb);
            placedProps.push({ x: px, z: pz });

            // Companion opposite-color newspaper box 0.95m along the curb
            const bx2 = px + tx * 0.95;
            const bz2 = pz + tz * 0.95;
            if (isPropSpotFree(bx2, bz2, 0.7)) {
              const box2 = createNewspaperBox(assets, bx2, 0.02, bz2, inwardYaw, !isRed);
              ctx.addDestructible(box2, bx2, bz2, 0.75, !isRed ? 0xdc2626 : 0x2563eb);
            }
          } else if (pick === 4) {
            // Bus-stop bench oriented parallel to the avenue facing the curb
            const bench = createBusStopBench(assets, px, 0.02, pz, inwardYaw, true);
            ctx.addDestructible(bench, px, pz, 1.1, 0x38bdf8);
            placedProps.push({ x: px, z: pz });
          } else {
            // Cluster of 2–3 destructible orange traffic cones near curb corners
            const coneCount = 2 + (slotIndex % 2);
            for (let c = 0; c < coneCount; c++) {
              const cx = px + tx * (c - 0.5) * 1.15;
              const cz = pz + tz * (c - 0.5) * 1.15;
              if (blueprint.isPointOnRoad(cx, cz, 0.8)) continue;
              const cone = createTrafficCone(assets, cx, 0.02, cz);
              ctx.addDestructible(cone, cx, cz, 0.65, 0xf97316);
            }
            placedProps.push({ x: px, z: pz });
          }
        }
      }
    }
  }
}

export function buildDowntownDistrict(ctx: DistrictBuildContext): void {
  const rng = createSeededRng(0x504f4c49);
  const assets = createSharedAssets(ctx);

  const occupiedRects: PlacedRect[] = [];

  // Reserve all blueprint landmarks so Downtown towers never intrude on them
  for (const lm of ctx.blueprint.landmarks) {
    occupiedRects.push({
      x: lm.x,
      z: lm.z,
      halfW: lm.width * 0.5,
      halfD: lm.depth * 0.5,
    });
  }

  // 1. Build the 2 signature Downtown Landmarks at their exact blueprint positions
  const policeHqLm = ctx.blueprint.landmarks.find((l) => l.id === 'lm_police_hq');
  const policeLot = ctx.blueprint.parkingLots.find((p) => p.id === 'lot_police_hq');
  if (policeHqLm) {
    buildPoliceHQ(ctx, policeHqLm, policeLot, assets);
  }

  const civicParkLm = ctx.blueprint.landmarks.find((l) => l.id === 'lm_civic_park');
  if (civicParkLm) {
    buildCivicPark(ctx, civicParkLm, assets);
  }

  // 2. Fill remaining Downtown plots with unique stepped/tiered mid-rise & skyscraper buildings
  const rb = ctx.blueprint.roundabout;
  const rbClearRadius = rb.radius + rb.roadWidth * 0.5 + 4.5;

  const canPlaceTower = (x: number, z: number, halfW: number, halfD: number): boolean => {
    // Strictly inside Downtown quadrant
    if (
      x - halfW < DOWNTOWN_BOUNDS.minX ||
      x + halfW > DOWNTOWN_BOUNDS.maxX ||
      z - halfD < DOWNTOWN_BOUNDS.minZ ||
      z + halfD > DOWNTOWN_BOUNDS.maxZ
    ) {
      return false;
    }

    // Avoid roundabout (including central island!)
    const diagR = Math.hypot(halfW, halfD);
    if (Math.hypot(x - rb.x, z - rb.z) < rbClearRadius + diagR) {
      return false;
    }

    // Avoid repair stations with generous clearance
    for (const rs of ctx.blueprint.repairStations) {
      if (Math.hypot(x - rs.x, z - rs.z) < Math.max(rs.radius, 12) + diagR) {
        return false;
      }
    }

    // Check roads, river, parking lots, world edges via context helper
    if (!ctx.isPlotClear(x, z, halfW + 1.0, halfD + 1.0)) {
      return false;
    }

    // Avoid landmarks & already-placed towers with walkable gap
    const candidate: PlacedRect = { x, z, halfW, halfD };
    for (const existing of occupiedRects) {
      if (rectsOverlap(candidate, existing, 4.0)) {
        return false;
      }
    }
    return true;
  };

  let towerCounter = 0;

  // Pass 1: Prime tall & wide stepped skyscrapers across Downtown
  for (let gx = 16; gx <= 284; gx += 25) {
    for (let gz = -282; gz <= 10; gz += 25) {
      const jitterX = (rng() - 0.5) * 6.5;
      const jitterZ = (rng() - 0.5) * 6.5;
      const x = gx + jitterX;
      const z = gz + jitterZ;
      const w = 16.5 + rng() * 6.5;
      const d = 15.5 + rng() * 6.5;

      if (!canPlaceTower(x, z, w * 0.5, d * 0.5)) continue;

      // Taller skyline closer to the Downtown Roundabout & financial core (12–22m)
      const distToCore = Math.hypot(x - rb.x, z - rb.z);
      const coreBoost = Math.max(0, 1 - distToCore / 210) * 5.0;
      const height = Math.min(22, Math.max(10, 11.5 + coreBoost + rng() * 6.2));

      // Archetype selection (give ~20% of tall wide plots executive helipads)
      const roll = rng();
      let archetype: number;
      if (height >= 16.5 && w >= 18.5 && d >= 18.0 && roll < 0.28) {
        archetype = 2;
      } else if (roll < 0.5) {
        archetype = 0;
      } else if (roll < 0.78) {
        archetype = 1;
      } else {
        archetype = 3;
      }

      buildDowntownTower(ctx, assets, x, z, w, d, height, archetype, rng, `dt_tower_${towerCounter++}`);
      occupiedRects.push({ x, z, halfW: w * 0.5, halfD: d * 0.5 });
    }
  }

  // Pass 2: Mid-rise infill towers (10–15m) for tighter avenue pockets
  for (let gx = 20; gx <= 284; gx += 18) {
    for (let gz = -280; gz <= 10; gz += 18) {
      const x = gx + (rng() - 0.5) * 4.0;
      const z = gz + (rng() - 0.5) * 4.0;
      const w = 12.0 + rng() * 4.0;
      const d = 12.0 + rng() * 4.0;

      if (!canPlaceTower(x, z, w * 0.5, d * 0.5)) continue;

      const height = 10.0 + rng() * 5.2;
      const archetype = rng() < 0.5 ? 3 : 1;
      buildDowntownTower(ctx, assets, x, z, w, d, height, archetype, rng, `dt_infill_${towerCounter++}`);
      occupiedRects.push({ x, z, halfW: w * 0.5, halfD: d * 0.5 });
    }
  }

  // 3. Downtown Street Life (roundabout palms, avenue palms, glowing street lamps, destructible props)
  buildDowntownStreetLife(ctx, assets, occupiedRects, rng);
}
