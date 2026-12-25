import * as THREE from 'three';
import type { DistrictBuildContext } from '../map/OrganicCityBuilder';
import type { RoadPathDef } from '../map/CityBlueprint';

interface PlacedRect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface BoutiqueCandidate {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  awningSide: 'north' | 'south' | 'east' | 'west';
  hasBillboard?: boolean;
}

interface BillboardDef {
  title: string;
  subtitle: string;
  bg: string;
  border: string;
  text: string;
  accent: string;
}

const COMMERCIAL_BOUNDS = {
  minX: -4,
  maxX: 295,
  minZ: 38,
  maxZ: 295,
} as const;

const BOUTIQUE_WALL_PALETTE = [
  '#f3e2c7', // warm cream
  '#f2c9b8', // sunlit peach-terracotta
  '#cde4e6', // coastal seafoam
  '#f7e6a8', // buttercream
  '#e8c9d4', // coral blush
  '#d7e6c8', // soft sage
  '#e3d4c0', // sandstone
  '#cfe0f2', // sky pastel
];

const BOUTIQUE_TRIM_PALETTE = [
  0xd96b43, // terracotta
  0x0ea5e9, // azure
  0x14b8a6, // turquoise
  0xf59e0b, // amber
  0xec4899, // magenta-coral
  0xef4444, // crimson
];

const AWNING_STRIPE_PAIRS: ReadonlyArray<[string, string]> = [
  ['#e05a47', '#fff8ee'], // coral & cream
  ['#14b8a6', '#f8fafc'], // turquoise & white
  ['#f59e0b', '#fffbeb'], // sunny yellow & cream
  ['#2563eb', '#f8fafc'], // royal blue & white
  ['#ec4899', '#fff1f2'], // berry pink & cream
  ['#ea580c', '#fff7ed'], // tangerine & cream
];

const PARKED_CAR_COLORS = [
  0xe11d48, // cherry red
  0xfacc15, // sun yellow
  0x0284c7, // ocean blue
  0x14b8a6, // mint teal
  0xf97316, // tangerine
  0xf8fafc, // pearl white
  0x8b5cf6, // lavender
  0xf43f5e, // coral pink
  0x2563eb, // electric blue
  0x84cc16, // lime green
  0xbe123c, // burgundy
  0x38bdf8, // sky blue
  0xeab308, // goldenrod
  0xcbd5e1, // silver
];

const UMBRELLA_COLORS = [0xef4444, 0x0ea5e9, 0xf59e0b, 0x10b981, 0xec4899, 0xf97316];

const BILLBOARD_DEFS: ReadonlyArray<BillboardDef> = [
  {
    title: 'MIDTOWN SURF',
    subtitle: 'BOARDS & BEACHWEAR',
    bg: '#0c4a6e',
    border: '#38bdf8',
    text: '#fef08a',
    accent: '#22d3ee',
  },
  {
    title: 'SOLAR FASHION',
    subtitle: 'SUMMER COLLECTION',
    bg: '#701a75',
    border: '#f472b6',
    text: '#fdf2f8',
    accent: '#fbbf24',
  },
  {
    title: 'PALM MARKET',
    subtitle: 'FRESH & ORGANIC 24H',
    bg: '#14532d',
    border: '#4ade80',
    text: '#fef9c3',
    accent: '#fb923c',
  },
  {
    title: 'HEAT ARCADE',
    subtitle: 'HIGH SCORE LOUNGE',
    bg: '#1e1b4b',
    border: '#f43f5e',
    text: '#38bdf8',
    accent: '#facc15',
  },
  {
    title: 'METRO TECH',
    subtitle: 'AUDIO & ELECTRONICS',
    bg: '#0f172a',
    border: '#06b6d4',
    text: '#e0f2fe',
    accent: '#a855f7',
  },
  {
    title: 'COASTAL CAFE',
    subtitle: 'BAKERY & GELATO',
    bg: '#7c2d12',
    border: '#fbbf24',
    text: '#fffbeb',
    accent: '#f472b6',
  },
  {
    title: 'SUNSET VINYL',
    subtitle: 'RECORDS & STEREO',
    bg: '#4c1d95',
    border: '#facc15',
    text: '#fef08a',
    accent: '#fb7185',
  },
];

function createRng(initialSeed: number): () => number {
  let s = initialSeed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function inCommercialQuadrant(x: number, z: number, pad = 0): boolean {
  return (
    x >= COMMERCIAL_BOUNDS.minX + pad &&
    x <= COMMERCIAL_BOUNDS.maxX - pad &&
    z >= COMMERCIAL_BOUNDS.minZ + pad &&
    z <= COMMERCIAL_BOUNDS.maxZ - pad
  );
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx2d = c.getContext('2d');
  if (!ctx2d) throw new Error('2D canvas unavailable');
  return [c, ctx2d];
}

function makeTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = repeatX === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = repeatY === 1 ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createStripedAwningTexture(colorA: string, colorB: string): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 64);
  const stripeW = 16;
  for (let x = 0; x < 128; x += stripeW) {
    g.fillStyle = (x / stripeW) % 2 === 0 ? colorA : colorB;
    g.fillRect(x, 0, stripeW, 54);
  }
  // Crisp scalloped valance bar along bottom edge
  g.fillStyle = colorA;
  g.fillRect(0, 54, 128, 10);
  g.fillStyle = 'rgba(0,0,0,0.16)';
  g.fillRect(0, 52, 128, 3);
  return makeTexture(c, 2, 1);
}

function createMarqueeSignTexture(def: BillboardDef): THREE.CanvasTexture {
  const [c, g] = makeCanvas(512, 160);
  g.fillStyle = def.bg;
  g.fillRect(0, 0, 512, 160);

  // Subtle horizontal neon scanline sheen
  g.fillStyle = 'rgba(255,255,255,0.05)';
  for (let y = 0; y < 160; y += 8) {
    g.fillRect(0, y, 512, 3);
  }

  // Outer glowing neon border
  g.strokeStyle = def.border;
  g.lineWidth = 10;
  g.strokeRect(10, 10, 492, 140);

  // Inner accent pinstripe
  g.strokeStyle = def.accent;
  g.lineWidth = 3;
  g.strokeRect(22, 22, 468, 116);

  // Corner decorative bulbs
  g.fillStyle = def.accent;
  for (const [bx, by] of [
    [32, 32],
    [480, 32],
    [32, 128],
    [480, 128],
  ]) {
    g.beginPath();
    g.arc(bx, by, 5, 0, Math.PI * 2);
    g.fill();
  }

  // Bold main title
  g.fillStyle = def.text;
  g.font = '900 54px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(def.title, 256, 68);

  // Subtitle bar
  g.fillStyle = def.accent;
  g.font = '700 22px "Segoe UI", Arial, sans-serif';
  g.fillText(def.subtitle, 256, 118);

  return makeTexture(c, 1, 1);
}

function createStorefrontWindowTextures(): {
  albedo: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
} {
  const [cA, gA] = makeCanvas(256, 128);
  const [cE, gE] = makeCanvas(256, 128);

  // Cream plaster surround
  gA.fillStyle = '#efe3cf';
  gA.fillRect(0, 0, 256, 128);
  gE.fillStyle = '#000000';
  gE.fillRect(0, 0, 256, 128);

  // Four sunlit retail display panes
  for (let i = 0; i < 4; i++) {
    const x = 10 + i * 62;
    gA.fillStyle = '#2d4b63';
    gA.fillRect(x, 14, 50, 96);

    // Subtle glass highlight streak
    gA.fillStyle = 'rgba(186, 230, 253, 0.35)';
    gA.beginPath();
    gA.moveTo(x + 6, 14);
    gA.lineTo(x + 22, 14);
    gA.lineTo(x + 8, 110);
    gA.lineTo(x, 110);
    gA.closePath();
    gA.fill();

    // Warm interior display glow for dusk/night
    gE.fillStyle = i % 2 === 0 ? '#ffe099' : '#bae6fd';
    gE.fillRect(x + 4, 22, 42, 82);
  }

  return {
    albedo: makeTexture(cA, 2, 1),
    emissive: makeTexture(cE, 2, 1),
  };
}

function createDinerBandTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(256, 64);
  const sq = 16;
  for (let y = 0; y < 64; y += sq) {
    for (let x = 0; x < 256; x += sq) {
      const dark = ((x / sq) + (y / sq)) % 2 === 0;
      g.fillStyle = dark ? '#1e293b' : '#f8fafc';
      g.fillRect(x, y, sq, sq);
    }
  }
  // Chrome top & bottom rails
  g.fillStyle = '#e2e8f0';
  g.fillRect(0, 0, 256, 6);
  g.fillRect(0, 58, 256, 6);
  return makeTexture(c, 3, 1);
}

/**
 * Builds the Commercial / Midtown District (SE Quadrant: x in [-4, 295], z in [38, 295]):
 * - Signature Midtown Plaza Shopping Mall with translucent blue skylight atrium,
 *   colorful striped awnings, glowing marquee sign, and palm entrance planters
 * - Midtown Mall Parking Lot populated with 14 low-poly parked cars (solid colliders),
 *   wide driving aisles, >=16m clear zone around repair_commercial, destructible floodlights
 *   & shopping-cart return corrals
 * - Retro Roadside Diner, Coffee Drive-Thru, and vibrant Boutique Commercial Buildings
 * - Destructible café umbrella tables, streetlamps, traffic cones, signage boards, trash bins
 * - Sunlit California palm trees lining Midtown avenues
 */
export function buildCommercialDistrict(ctx: DistrictBuildContext): void {
  const rand = createRng(42077);
  const placedBoxes: PlacedRect[] = [];

  const registerPlaced = (x: number, z: number, halfW: number, halfD: number): void => {
    placedBoxes.push({
      minX: x - halfW,
      maxX: x + halfW,
      minZ: z - halfD,
      maxZ: z + halfD,
    });
  };

  const overlapsPlaced = (x: number, z: number, halfW: number, halfD: number, pad = 1.5): boolean => {
    const aMinX = x - halfW - pad;
    const aMaxX = x + halfW + pad;
    const aMinZ = z - halfD - pad;
    const aMaxZ = z + halfD + pad;
    for (const b of placedBoxes) {
      if (aMinX < b.maxX && aMaxX > b.minX && aMinZ < b.maxZ && aMaxZ > b.minZ) {
        return true;
      }
    }
    return false;
  };

  // Locate commercial repair station so we keep a generous 16m+ clear zone around it
  const repairStation = ctx.blueprint.repairStations.find((rs) => rs.id === 'repair_commercial') ?? {
    id: 'repair_commercial',
    name: 'Midtown Mall Auto Bay',
    x: 152,
    z: 174,
    radius: 10,
    district: 'commercial' as const,
  };
  const REPAIR_CLEAR_RADIUS = 16.5;

  const isClearOfRepair = (x: number, z: number, extra = 0): boolean => {
    const minDist = REPAIR_CLEAR_RADIUS + extra;
    const dx = x - repairStation.x;
    const dz = z - repairStation.z;
    return dx * dx + dz * dz >= minDist * minDist;
  };

  const isPropSpotClear = (
    x: number,
    z: number,
    roadMargin = 1.6,
    allowParkingLot = false,
  ): boolean => {
    if (!inCommercialQuadrant(x, z, 2)) return false;
    if (ctx.blueprint.isPointOnRoad(x, z, roadMargin)) return false;
    if (ctx.blueprint.isPointInRiver(x, z, 3.0)) return false;
    if (!allowParkingLot && ctx.blueprint.isPointInParkingLot(x, z, 1.2)) return false;
    if (!isClearOfRepair(x, z, 1.0)) return false;
    if (overlapsPlaced(x, z, 1.0, 1.0, 0.8)) return false;
    return true;
  };

  // === Shared Textures, Geometries & Materials (60 FPS friendly) ===
  const awningTextures = AWNING_STRIPE_PAIRS.map(([a, b]) => createStripedAwningTexture(a, b));
  const storefrontTex = createStorefrontWindowTextures();
  const billboardMaterials = BILLBOARD_DEFS.map((def) => {
    const tex = createMarqueeSignTexture(def);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissiveMap: tex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.3,
      roughness: 0.4,
    });
    ctx.emissiveMaterials.push(mat);
    return mat;
  });

  // Shared non-occluded materials
  const palmTrunkMat = new THREE.MeshStandardMaterial({
    color: 0x8d6748,
    roughness: 0.92,
    flatShading: true,
  });
  const palmFrondMat = new THREE.MeshStandardMaterial({
    color: 0x4b8f32,
    roughness: 0.84,
    flatShading: true,
  });
  const palmFrondLightMat = new THREE.MeshStandardMaterial({
    color: 0x65a83e,
    roughness: 0.84,
    flatShading: true,
  });
  const shrubMat = new THREE.MeshStandardMaterial({
    color: 0x3f7d2b,
    roughness: 0.9,
    flatShading: true,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.55,
    metalness: 0.45,
    flatShading: true,
  });
  const silverMetalMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.38,
    metalness: 0.65,
    flatShading: true,
  });
  const acBodyMat = new THREE.MeshStandardMaterial({
    color: 0xd6d3d1,
    roughness: 0.82,
    flatShading: true,
  });
  const acGrillMat = new THREE.MeshStandardMaterial({
    color: 0x374151,
    roughness: 0.85,
  });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff7dc,
    emissive: new THREE.Color(0xffd984),
    emissiveIntensity: 0.5,
    roughness: 0.25,
  });
  ctx.emissiveMaterials.push(lampGlowMat);

  const floodGlowMat = new THREE.MeshStandardMaterial({
    color: 0xf0f9ff,
    emissive: new THREE.Color(0xfff1c2),
    emissiveIntensity: 0.6,
    roughness: 0.2,
  });
  ctx.emissiveMaterials.push(floodGlowMat);

  // Shared parked-car materials & geometries
  const carGlassMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.2,
    metalness: 0.55,
    flatShading: true,
  });
  const carTireMat = new THREE.MeshStandardMaterial({
    color: 0x18181b,
    roughness: 0.9,
    flatShading: true,
  });
  const carHeadlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    roughness: 0.3,
  });
  const carTaillightMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.35,
  });
  const carBodyGeo = new THREE.BoxGeometry(1.96, 0.64, 4.15);
  const carCabinGeo = new THREE.BoxGeometry(1.66, 0.58, 2.15);
  const carWindshieldGeo = new THREE.BoxGeometry(1.68, 0.44, 2.2);
  const carWheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.24, 8);
  carWheelGeo.rotateZ(Math.PI / 2);
  const carBumperGeo = new THREE.BoxGeometry(1.92, 0.22, 0.16);
  const carLightGeo = new THREE.BoxGeometry(0.34, 0.16, 0.08);

  // Shared prop geometries
  const palmFrondGeo = new THREE.ConeGeometry(0.58, 3.1, 4);
  const coneOrangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.65, flatShading: true });
  const coneStripeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const coneGeo = new THREE.ConeGeometry(0.26, 0.78, 8);
  const coneCollarGeo = new THREE.CylinderGeometry(0.14, 0.18, 0.16, 8);
  const coneBaseGeo = new THREE.BoxGeometry(0.58, 0.08, 0.58);

  const binBodyMat = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.65, flatShading: true });
  const binBodyGeo = new THREE.CylinderGeometry(0.34, 0.28, 0.92, 8);
  const binLidGeo = new THREE.SphereGeometry(0.34, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.5);

  const tableTopMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6, flatShading: true });
  const tableTopGeo = new THREE.CylinderGeometry(0.82, 0.82, 0.1, 10);
  const tablePoleGeo = new THREE.CylinderGeometry(0.06, 0.08, 2.45, 6);
  const umbrellaGeo = new THREE.ConeGeometry(1.55, 0.65, 8);
  const chairSeatGeo = new THREE.BoxGeometry(0.42, 0.08, 0.42);
  const chairLegGeo = new THREE.CylinderGeometry(0.04, 0.05, 0.45, 5);

  const acBoxGeo = new THREE.BoxGeometry(2.1, 1.05, 1.65);
  const acFanGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.08, 8);

  // === Reusable Builders ===

  const addPalmTree = (x: number, z: number, height: number, baseY = 0.05): void => {
    const g = new THREE.Group();
    const leanX = (rand() - 0.5) * 0.14;
    const leanZ = (rand() - 0.5) * 0.14;

    const lowerH = height * 0.52;
    const upperH = height * 0.5;
    const lowerTrunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.36, lowerH, 6),
      palmTrunkMat,
    );
    lowerTrunk.position.y = lowerH * 0.5;
    lowerTrunk.rotation.set(leanZ * 0.5, 0, leanX * 0.5);
    lowerTrunk.castShadow = true;
    g.add(lowerTrunk);

    const upperTrunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.16, 0.24, upperH, 6),
      palmTrunkMat,
    );
    upperTrunk.position.set(
      -Math.sin(leanX * 0.5) * lowerH * 0.65,
      lowerH + upperH * 0.44,
      Math.sin(leanZ * 0.5) * lowerH * 0.65,
    );
    upperTrunk.rotation.set(leanZ, 0, leanX);
    upperTrunk.castShadow = true;
    g.add(upperTrunk);

    const topX = -Math.sin(leanX * 0.5) * lowerH * 0.65 - Math.sin(leanX) * upperH * 0.48;
    const topY = lowerH + upperH * 0.9;
    const topZ = Math.sin(leanZ * 0.5) * lowerH * 0.65 + Math.sin(leanZ) * upperH * 0.48;

    const frondCount = 7;
    const phase = rand() * Math.PI * 2;
    for (let i = 0; i < frondCount; i++) {
      const angle = phase + (i / frondCount) * Math.PI * 2;
      const frond = new THREE.Mesh(
        palmFrondGeo,
        i % 2 === 0 ? palmFrondMat : palmFrondLightMat,
      );
      frond.position.set(
        topX + Math.cos(angle) * 1.25,
        topY - 0.08 + (i % 2) * 0.16,
        topZ + Math.sin(angle) * 1.25,
      );
      frond.rotation.order = 'YXZ';
      frond.rotation.y = -angle + Math.PI * 0.5;
      frond.rotation.x = Math.PI * 0.44 + (i % 2) * 0.08;
      frond.castShadow = true;
      g.add(frond);
    }

    g.position.set(x, baseY, z);
    ctx.group.add(g);
  };

  const addRooftopAC = (parent: THREE.Object3D, x: number, y: number, z: number, rotY = 0): void => {
    const unit = new THREE.Group();
    const box = new THREE.Mesh(acBoxGeo, acBodyMat);
    box.castShadow = true;
    box.receiveShadow = true;
    unit.add(box);
    const fan = new THREE.Mesh(acFanGeo, acGrillMat);
    fan.position.y = 0.54;
    unit.add(fan);
    unit.position.set(x, y + 0.52, z);
    unit.rotation.y = rotY;
    parent.add(unit);
  };

  const addCafeUmbrellaTable = (x: number, z: number, baseY = 0.05): void => {
    const color = UMBRELLA_COLORS[Math.floor(rand() * UMBRELLA_COLORS.length)];
    const g = new THREE.Group();

    const pole = new THREE.Mesh(tablePoleGeo, darkMetalMat);
    pole.position.y = 1.22;
    pole.castShadow = true;
    g.add(pole);

    const top = new THREE.Mesh(tableTopGeo, tableTopMat);
    top.position.y = 0.82;
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);

    const canopyMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.68,
      flatShading: true,
    });
    const umbrella = new THREE.Mesh(umbrellaGeo, canopyMat);
    umbrella.position.y = 2.52;
    umbrella.castShadow = true;
    g.add(umbrella);

    // Two cozy side chairs
    for (const side of [-1, 1]) {
      const seat = new THREE.Mesh(chairSeatGeo, canopyMat);
      seat.position.set(side * 1.05, 0.46, 0);
      seat.castShadow = true;
      g.add(seat);
      const leg = new THREE.Mesh(chairLegGeo, darkMetalMat);
      leg.position.set(side * 1.05, 0.22, 0);
      g.add(leg);
    }

    g.position.set(x, baseY, z);
    g.rotation.y = rand() * Math.PI * 2;
    ctx.addDestructible(g, x, z, 1.15, color);
  };

  const addTrafficCone = (x: number, z: number): void => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(coneBaseGeo, darkMetalMat);
    base.position.y = 0.04;
    const cone = new THREE.Mesh(coneGeo, coneOrangeMat);
    cone.position.y = 0.44;
    cone.castShadow = true;
    const collar = new THREE.Mesh(coneCollarGeo, coneStripeMat);
    collar.position.y = 0.5;
    g.add(base, cone, collar);
    g.position.set(x, 0.02, z);
    ctx.addDestructible(g, x, z, 0.55, 0xf97316);
  };

  const addTrashBin = (x: number, z: number): void => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(binBodyGeo, binBodyMat);
    body.position.y = 0.46;
    body.castShadow = true;
    const lid = new THREE.Mesh(binLidGeo, silverMetalMat);
    lid.position.y = 0.92;
    lid.castShadow = true;
    g.add(body, lid);
    g.position.set(x, 0.04, z);
    ctx.addDestructible(g, x, z, 0.6, 0x2563eb);
  };

  const addSidewalkSignBoard = (x: number, z: number, yaw = 0): void => {
    const accentColor = UMBRELLA_COLORS[Math.floor(rand() * UMBRELLA_COLORS.length)];
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.7, flatShading: true });
    const faceMat = new THREE.MeshStandardMaterial({ color: 0xfefce8, roughness: 0.75 });

    const panelA = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.25, 0.08), frameMat);
    panelA.position.set(0, 0.62, 0.22);
    panelA.rotation.x = -0.22;
    panelA.castShadow = true;

    const panelB = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.25, 0.08), frameMat);
    panelB.position.set(0, 0.62, -0.22);
    panelB.rotation.x = 0.22;
    panelB.castShadow = true;

    const insertA = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.96, 0.09), faceMat);
    insertA.position.copy(panelA.position);
    insertA.rotation.copy(panelA.rotation);

    const insertB = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.96, 0.09), faceMat);
    insertB.position.copy(panelB.position);
    insertB.rotation.copy(panelB.rotation);

    g.add(panelA, panelB, insertA, insertB);
    g.position.set(x, 0.04, z);
    g.rotation.y = yaw;
    ctx.addDestructible(g, x, z, 0.7, accentColor);
  };

  const addStreetlamp = (x: number, z: number, armYaw: number): void => {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 5.6, 6), darkMetalMat);
    pole.position.y = 2.8;
    pole.castShadow = true;
    g.add(pole);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.14, 0.16), darkMetalMat);
    arm.position.set(0.68, 5.5, 0);
    arm.castShadow = true;
    g.add(arm);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.22, 0.34), lampGlowMat);
    head.position.set(1.26, 5.38, 0);
    g.add(head);

    g.position.set(x, 0.04, z);
    g.rotation.y = armYaw;
    ctx.addDestructible(g, x, z, 0.85, 0xffd984);
  };

  const addParkingFloodlightPole = (x: number, z: number, yaw: number): void => {
    const g = new THREE.Group();
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.55, 0.7, 8),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85, flatShading: true }),
    );
    plinth.position.y = 0.35;
    plinth.castShadow = true;
    g.add(plinth);

    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 8.6, 6), darkMetalMat);
    pole.position.y = 4.6;
    pole.castShadow = true;
    g.add(pole);

    const crossbar = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.22, 0.24), darkMetalMat);
    crossbar.position.y = 8.85;
    crossbar.castShadow = true;
    g.add(crossbar);

    for (const side of [-1, 1]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.82, 0.4, 0.52), darkMetalMat);
      housing.position.set(side * 0.95, 8.95, 0.15);
      housing.rotation.x = 0.25;
      g.add(housing);

      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.28, 0.12), floodGlowMat);
      lens.position.set(side * 0.95, 8.88, 0.42);
      lens.rotation.x = 0.25;
      g.add(lens);
    }

    g.position.set(x, 0.02, z);
    g.rotation.y = yaw;
    ctx.addDestructible(g, x, z, 1.0, 0xfff1c2);
  };

  const addCartCorral = (x: number, z: number, yaw: number): void => {
    const g = new THREE.Group();
    const corralAccent = rand() > 0.5 ? 0x0ea5e9 : 0xe11d48;
    const accentMat = new THREE.MeshStandardMaterial({
      color: corralAccent,
      roughness: 0.55,
      flatShading: true,
    });

    // Side rails (U-shape open at one end)
    for (const sx of [-1.05, 1.05]) {
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.4), silverMetalMat);
      railTop.position.set(sx, 0.95, 0);
      railTop.castShadow = true;
      g.add(railTop);

      const railMid = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 3.4), silverMetalMat);
      railMid.position.set(sx, 0.48, 0);
      g.add(railMid);

      for (const sz of [-1.6, 0, 1.6]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 6), accentMat);
        post.position.set(sx, 0.5, sz);
        post.castShadow = true;
        g.add(post);
      }
    }

    // Back rail & overhead "CARTS" sign arch
    const backRail = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.1, 0.1), silverMetalMat);
    backRail.position.set(0, 0.95, -1.65);
    g.add(backRail);

    for (const sx of [-1.05, 1.05]) {
      const archPost = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6), accentMat);
      archPost.position.set(sx, 1.1, -1.6);
      g.add(archPost);
    }
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 0.14), accentMat);
    signBoard.position.set(0, 2.15, -1.6);
    signBoard.castShadow = true;
    g.add(signBoard);

    // Three nested miniature shopping carts inside the corral
    for (let i = 0; i < 3; i++) {
      const cz = -0.95 + i * 0.62;
      const basket = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.44, 0.72), silverMetalMat);
      basket.position.set(0, 0.58, cz);
      basket.castShadow = true;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.09, 0.09), accentMat);
      handle.position.set(0, 0.85, cz + 0.36);
      g.add(basket, handle);
    }

    g.position.set(x, 0.03, z);
    g.rotation.y = yaw;
    ctx.addDestructible(g, x, z, 1.45, corralAccent);
  };

  const addParkedCar = (id: string, x: number, z: number, colorHex: number, yaw: number): void => {
    const g = new THREE.Group();
    const paintMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.42,
      metalness: 0.22,
      flatShading: true,
    });

    // Lower body chassis
    const body = new THREE.Mesh(carBodyGeo, paintMat);
    body.position.y = 0.58;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // Cabin roof & tinted window block
    const cabin = new THREE.Mesh(carCabinGeo, paintMat);
    cabin.position.set(0, 1.15, -0.15);
    cabin.castShadow = true;
    g.add(cabin);

    const glass = new THREE.Mesh(carWindshieldGeo, carGlassMat);
    glass.position.set(0, 1.1, -0.15);
    g.add(glass);

    // Front & rear bumpers
    const frontBumper = new THREE.Mesh(carBumperGeo, darkMetalMat);
    frontBumper.position.set(0, 0.34, 2.08);
    const rearBumper = new THREE.Mesh(carBumperGeo, darkMetalMat);
    rearBumper.position.set(0, 0.34, -2.08);
    g.add(frontBumper, rearBumper);

    // Headlights (+Z) & taillights (-Z)
    for (const sx of [-0.66, 0.66]) {
      const hl = new THREE.Mesh(carLightGeo, carHeadlightMat);
      hl.position.set(sx, 0.62, 2.07);
      const tl = new THREE.Mesh(carLightGeo, carTaillightMat);
      tl.position.set(sx, 0.62, -2.07);
      g.add(hl, tl);
    }

    // 4 wheels
    for (const [wx, wz] of [
      [-0.96, 1.28],
      [0.96, 1.28],
      [-0.96, -1.28],
      [0.96, -1.28],
    ]) {
      const wheel = new THREE.Mesh(carWheelGeo, carTireMat);
      wheel.position.set(wx, 0.32, wz);
      g.add(wheel);
    }

    g.position.set(x, 0.02, z);
    g.rotation.y = yaw;
    ctx.group.add(g);

    // Compact static physics box collider so players can weave/drift cleanly between rows
    ctx.physics.createStaticBox(id, 'building', x, 0.82, z, 1.04, 0.82, 2.12);
  };

  // =========================================================================
  // 1. SIGNATURE LANDMARK: MIDTOWN PLAZA SHOPPING MALL (lm_shopping_mall)
  // =========================================================================
  const buildShoppingMall = (): void => {
    const lm = ctx.blueprint.landmarks.find((l) => l.id === 'lm_shopping_mall') ?? {
      id: 'lm_shopping_mall',
      kind: 'shopping_mall' as const,
      district: 'commercial' as const,
      x: 162,
      z: 78,
      width: 68,
      depth: 44,
      rotationY: 0,
    };

    const { x, z, width: w, depth: d } = lm;
    const mainH = 9.4;
    const mallGroup = new THREE.Group();

    // Per-building opaque materials for smooth X-Ray occlusion
    const creamWallMat = new THREE.MeshStandardMaterial({
      color: 0xf4e6cf,
      roughness: 0.78,
      flatShading: true,
    });
    const terracottaMat = new THREE.MeshStandardMaterial({
      color: 0xd96b43,
      roughness: 0.75,
      flatShading: true,
    });
    const warmTrimMat = new THREE.MeshStandardMaterial({
      color: 0xfbf5ea,
      roughness: 0.72,
      flatShading: true,
    });
    const roofDeckMat = new THREE.MeshStandardMaterial({
      color: 0xc2b9a7,
      roughness: 0.88,
      flatShading: true,
    });
    const storefrontMat = new THREE.MeshStandardMaterial({
      map: storefrontTex.albedo,
      emissiveMap: storefrontTex.emissive,
      emissive: new THREE.Color(0xffdfa0),
      emissiveIntensity: 0.28,
      roughness: 0.55,
    });
    ctx.emissiveMaterials.push(storefrontMat);

    // Raised sunlit tiled plaza base extending gently south toward the parking lot
    const plazaPad = new THREE.Mesh(
      new THREE.BoxGeometry(w + 8, 0.26, d + 12),
      new THREE.MeshStandardMaterial({ map: ctx.textures.sidewalk, roughness: 0.9 }),
    );
    plazaPad.position.set(x, 0.13, z + 3.0);
    plazaPad.receiveShadow = true;
    mallGroup.add(plazaPad);

    // Main central retail hall
    const mainHall = new THREE.Mesh(new THREE.BoxGeometry(w - 6, mainH, d - 2), creamWallMat);
    mainHall.position.set(x, mainH * 0.5 + 0.24, z);
    mainHall.castShadow = true;
    mainHall.receiveShadow = true;
    mallGroup.add(mainHall);

    // Projecting bright terracotta anchor wings on west & east ends
    for (const side of [-1, 1]) {
      const wingW = 15;
      const wingH = mainH + 1.2;
      const wing = new THREE.Mesh(new THREE.BoxGeometry(wingW, wingH, d), terracottaMat);
      wing.position.set(x + side * (w * 0.5 - wingW * 0.5), wingH * 0.5 + 0.24, z);
      wing.castShadow = true;
      wing.receiveShadow = true;
      mallGroup.add(wing);

      // Crisp cream cornice band topping each anchor wing
      const wingCap = new THREE.Mesh(new THREE.BoxGeometry(wingW + 0.8, 0.75, d + 0.8), warmTrimMat);
      wingCap.position.set(x + side * (w * 0.5 - wingW * 0.5), wingH + 0.45, z);
      wingCap.castShadow = true;
      mallGroup.add(wingCap);
    }

    // Main cornice parapet & roof slab
    const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(w - 5, 0.7, d - 1), roofDeckMat);
    roofSlab.position.set(x, mainH + 0.52, z);
    roofSlab.receiveShadow = true;
    mallGroup.add(roofSlab);

    // Storefront display glass strips along the south face (facing lot_mall) and north face
    const southFaceZ = z + d * 0.5;
    for (const sx of [-20, 20]) {
      const winPanel = new THREE.Mesh(new THREE.BoxGeometry(21, 3.8, 0.4), storefrontMat);
      winPanel.position.set(x + sx, 2.35, southFaceZ - 0.85);
      mallGroup.add(winPanel);
    }
    const northWin = new THREE.Mesh(new THREE.BoxGeometry(44, 3.6, 0.4), storefrontMat);
    northWin.position.set(x, 2.3, z - d * 0.5 + 0.9);
    mallGroup.add(northWin);

    // Grand central recessed glass entrance vestibule on south face
    const entranceArch = new THREE.Mesh(new THREE.BoxGeometry(15.5, mainH + 2.6, 3.2), creamWallMat);
    entranceArch.position.set(x, (mainH + 2.6) * 0.5 + 0.24, southFaceZ - 0.6);
    entranceArch.castShadow = true;
    mallGroup.add(entranceArch);

    const entranceTrim = new THREE.Mesh(new THREE.BoxGeometry(16.4, 0.85, 3.8), terracottaMat);
    entranceTrim.position.set(x, mainH + 2.95, southFaceZ - 0.5);
    entranceTrim.castShadow = true;
    mallGroup.add(entranceTrim);

    const entryGlassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x7dd3fc),
      emissiveIntensity: 0.35,
      roughness: 0.2,
      metalness: 0.4,
    });
    ctx.emissiveMaterials.push(entryGlassMat);

    const entryPortal = new THREE.Mesh(new THREE.BoxGeometry(10.5, 5.2, 0.6), entryGlassMat);
    entryPortal.position.set(x, 2.9, southFaceZ + 0.95);
    mallGroup.add(entryPortal);

    // Projecting entrance canopy over the front doors
    const entryCanopy = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.45, 4.4), terracottaMat);
    entryCanopy.position.set(x, 5.85, southFaceZ + 2.4);
    entryCanopy.castShadow = true;
    mallGroup.add(entryCanopy);

    // Glowing "MIDTOWN PLAZA" neon marquee sign mounted high on the south entrance facade
    const mallSignTex = createMarqueeSignTexture({
      title: 'MIDTOWN PLAZA',
      subtitle: 'SHOPPING • DINING • CINEMA',
      bg: '#1c1938',
      border: '#38bdf8',
      text: '#fff7ed',
      accent: '#fb923c',
    });
    const mallSignMat = new THREE.MeshStandardMaterial({
      map: mallSignTex,
      emissiveMap: mallSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    ctx.emissiveMaterials.push(mallSignMat);

    const signHousing = new THREE.Mesh(new THREE.BoxGeometry(19.6, 4.6, 0.8), darkMetalMat);
    signHousing.position.set(x, mainH + 0.5, southFaceZ + 1.25);
    signHousing.castShadow = true;
    mallGroup.add(signHousing);

    const signFace = new THREE.Mesh(new THREE.PlaneGeometry(19.0, 4.2), mallSignMat);
    signFace.position.set(x, mainH + 0.5, southFaceZ + 1.68);
    mallGroup.add(signFace);

    // Colorful striped storefront awnings along the south face (3 west, 3 east of entrance)
    const awningSlots = [-28, -20, -12, 12, 20, 28];
    const awningMats: THREE.MeshStandardMaterial[] = [];
    awningSlots.forEach((ox, idx) => {
      const aMat = new THREE.MeshStandardMaterial({
        map: awningTextures[idx % awningTextures.length],
        roughness: 0.72,
      });
      awningMats.push(aMat);
      const awning = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 3.4), aMat);
      awning.position.set(x + ox, 4.65, southFaceZ + 0.85);
      awning.rotation.x = 0.34;
      awning.castShadow = true;
      mallGroup.add(awning);
    });

    // Raised translucent blue-tinted central skylight atrium!
    // Kept separate from occluder materials so its 0.62 glass translucency stays pristine.
    const atriumGlassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: new THREE.Color(0x0ea5e9),
      emissiveIntensity: 0.14,
      roughness: 0.14,
      metalness: 0.35,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    ctx.emissiveMaterials.push(atriumGlassMat);

    const atriumBaseH = 1.6;
    const atriumW = 34;
    const atriumD = 20;
    const atriumY = mainH + 0.85;

    const atriumCurb = new THREE.Mesh(new THREE.BoxGeometry(atriumW + 1.2, atriumBaseH, atriumD + 1.2), warmTrimMat);
    atriumCurb.position.set(x, atriumY + atriumBaseH * 0.5, z);
    atriumCurb.castShadow = true;
    mallGroup.add(atriumCurb);

    // Translucent glass clerestory walls + pitched translucent skylight roof
    const glassWall = new THREE.Mesh(new THREE.BoxGeometry(atriumW, 2.2, atriumD), atriumGlassMat);
    glassWall.position.set(x, atriumY + atriumBaseH + 1.1, z);
    mallGroup.add(glassWall);

    const glassVault = new THREE.Mesh(
      new THREE.CylinderGeometry(atriumD * 0.5, atriumD * 0.5, atriumW, 8, 1, false, 0, Math.PI),
      atriumGlassMat,
    );
    glassVault.rotation.z = Math.PI / 2;
    glassVault.rotation.y = Math.PI;
    glassVault.scale.set(0.32, 1, 1);
    glassVault.position.set(x, atriumY + atriumBaseH + 2.15, z);
    mallGroup.add(glassVault);

    // Crisp architectural white steel ribs spanning the skylight atrium
    for (let rx = -14; rx <= 14; rx += 7) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.6, atriumD + 0.8), warmTrimMat);
      rib.position.set(x + rx, atriumY + atriumBaseH + 1.9, z);
      rib.castShadow = true;
      mallGroup.add(rib);
    }
    const ridgeBeam = new THREE.Mesh(new THREE.BoxGeometry(atriumW + 0.8, 0.45, 0.55), warmTrimMat);
    ridgeBeam.position.set(x, atriumY + atriumBaseH + 5.3, z);
    mallGroup.add(ridgeBeam);

    // Rooftop AC units tucked on east/west wings
    addRooftopAC(mallGroup, x - 26, mainH + 1.4, z - 8, 0);
    addRooftopAC(mallGroup, x - 26, mainH + 1.4, z + 6, Math.PI * 0.5);
    addRooftopAC(mallGroup, x + 26, mainH + 1.4, z - 8, Math.PI);
    addRooftopAC(mallGroup, x + 26, mainH + 1.4, z + 6, 0);

    // Palm entrance planters flanking the grand south mall plaza (clear of z=122 road!)
    const planterStoneMat = new THREE.MeshStandardMaterial({
      color: 0xd6cfc2,
      roughness: 0.88,
      flatShading: true,
    });
    const planterOffsets = [-24, -10.5, 10.5, 24];
    for (const pxOffset of planterOffsets) {
      const px = x + pxOffset;
      const pz = southFaceZ + 5.2;
      if (ctx.blueprint.isPointOnRoad(px, pz, 2.5)) continue;

      const planter = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.72, 3.8), planterStoneMat);
      planter.position.set(px, 0.56, pz);
      planter.castShadow = true;
      planter.receiveShadow = true;
      mallGroup.add(planter);

      const soil = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 3.2), shrubMat);
      soil.position.set(px, 0.94, pz);
      mallGroup.add(soil);

      // Decorative tropical shrubs around palm base
      for (const [sx, sz] of [
        [-1.0, -0.9],
        [1.0, 0.9],
      ]) {
        const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65, 0), shrubMat);
        bush.position.set(px + sx, 1.25, pz + sz);
        bush.castShadow = true;
        mallGroup.add(bush);
      }

      addPalmTree(px, pz, 7.2 + rand() * 1.6, 0.92);
    }

    ctx.group.add(mallGroup);

    // Register mall footprint, solid physics collider & X-Ray occlusion
    registerPlaced(x, z, w * 0.5 + 1.5, d * 0.5 + 4.5);
    ctx.physics.createStaticBox(
      lm.id,
      'building',
      x,
      mainH * 0.5 + 0.24,
      z,
      w * 0.5,
      mainH * 0.5 + 0.24,
      d * 0.5,
    );
    ctx.addOccluder({
      minX: x - w * 0.5 - 1.5,
      maxX: x + w * 0.5 + 1.5,
      minY: 0,
      maxY: mainH + 5.5,
      minZ: z - d * 0.5 - 1.5,
      maxZ: z + d * 0.5 + 2.5,
      materials: [creamWallMat, terracottaMat, warmTrimMat, roofDeckMat, storefrontMat, ...awningMats],
      opacity: 1,
    });

    // Destructible outdoor café umbrella tables, signage & bins on the sunny mall plaza
    for (const ox of [-17, 17]) {
      const tx = x + ox;
      const tz = southFaceZ + 5.6;
      if (!ctx.blueprint.isPointOnRoad(tx, tz, 2.0)) {
        addCafeUmbrellaTable(tx, tz, 0.26);
      }
    }
    for (const ox of [-6.5, 6.5]) {
      const bx = x + ox;
      const bz = southFaceZ + 6.8;
      if (!ctx.blueprint.isPointOnRoad(bx, bz, 1.5)) {
        addTrashBin(bx, bz);
      }
    }
    if (!ctx.blueprint.isPointOnRoad(x - 31, southFaceZ + 5.2, 1.5)) {
      addSidewalkSignBoard(x - 31, southFaceZ + 5.2, 0.2);
    }
    if (!ctx.blueprint.isPointOnRoad(x + 31, southFaceZ + 5.2, 1.5)) {
      addSidewalkSignBoard(x + 31, southFaceZ + 5.2, -0.2);
    }
  };

  // =========================================================================
  // 2. MIDTOWN MALL PARKING LOT (lot_mall: cx 152, cz 174, 84x62)
  // =========================================================================
  const buildMallParkingLot = (): void => {
    const lot = ctx.blueprint.parkingLots.find((p) => p.id === 'lot_mall') ?? {
      id: 'lot_mall',
      name: 'Midtown Mall Parking',
      district: 'commercial' as const,
      cx: 152,
      cz: 174,
      width: 84,
      depth: 62,
      rotationY: 0,
      stallRows: 3,
    };

    // Align parked cars cleanly to the painted stall columns from RoadMeshBuilder.ts:
    // Canvas x stall centers = 72 + k * 36 (out of 512), k = 0..10
    // Canvas y stall rows (3 rows) = 78 (north), 256 (middle), 434 (south)
    const stallX = (k: number): number => lot.cx - lot.width * 0.5 + ((72 + k * 36) / 512) * lot.width;
    const northRowZ = lot.cz - lot.depth * 0.5 + (78 / 512) * lot.depth; // ~152.45
    const midRowZ = lot.cz; // 174.0
    const southRowZ = lot.cz - lot.depth * 0.5 + (434 / 512) * lot.depth; // ~195.55

    // 14 parked cars distributed across outer stalls, leaving wide central driving aisles
    // and keeping a >21m clear radius around repair_commercial (152, 174)!
    const carSlots: Array<{ x: number; z: number; faceSouth: boolean }> = [
      // North stall row (6 cars, generous drift gaps between clusters)
      { x: stallX(0), z: northRowZ - 1.2, faceSouth: true },
      { x: stallX(1), z: northRowZ - 1.2, faceSouth: false },
      { x: stallX(3), z: northRowZ - 1.2, faceSouth: true },
      { x: stallX(6), z: northRowZ - 1.2, faceSouth: false },
      { x: stallX(8), z: northRowZ - 1.2, faceSouth: true },
      { x: stallX(10), z: northRowZ - 1.2, faceSouth: false },
      // South stall row (6 cars)
      { x: stallX(0), z: southRowZ + 1.2, faceSouth: false },
      { x: stallX(2), z: southRowZ + 1.2, faceSouth: true },
      { x: stallX(4), z: southRowZ + 1.2, faceSouth: false },
      { x: stallX(7), z: southRowZ + 1.2, faceSouth: true },
      { x: stallX(9), z: southRowZ + 1.2, faceSouth: false },
      { x: stallX(10), z: southRowZ + 1.2, faceSouth: true },
      // Outer far-west & far-east stalls of middle row (2 cars, ~30m from repair center)
      { x: stallX(0), z: midRowZ, faceSouth: true },
      { x: stallX(10), z: midRowZ, faceSouth: false },
    ];

    carSlots.forEach((slot, idx) => {
      if (!isClearOfRepair(slot.x, slot.z, 2.5)) return;
      const color = PARKED_CAR_COLORS[idx % PARKED_CAR_COLORS.length];
      const baseYaw = slot.faceSouth ? 0 : Math.PI;
      const jitter = (rand() - 0.5) * 0.08;
      addParkedCar(`lot_mall_car_${idx}`, slot.x, slot.z, color, baseYaw + jitter);
    });

    // 6 Destructible tall parking-lot floodlight poles along outer perimeter islands
    const halfW = lot.width * 0.5;
    const halfD = lot.depth * 0.5;
    const floodSpots: Array<[number, number, number]> = [
      [lot.cx - halfW + 3.2, lot.cz - halfD + 3.2, 0],
      [lot.cx + halfW - 3.2, lot.cz - halfD + 3.2, 0],
      [lot.cx - halfW + 3.2, lot.cz + halfD - 3.2, Math.PI],
      [lot.cx + halfW - 3.2, lot.cz + halfD - 3.2, Math.PI],
      [lot.cx, lot.cz - halfD + 2.8, 0],
      [lot.cx, lot.cz + halfD - 2.8, Math.PI],
    ];
    for (const [fx, fz, fyaw] of floodSpots) {
      if (isClearOfRepair(fx, fz, 2.0)) {
        addParkingFloodlightPole(fx, fz, fyaw);
      }
    }

    // 4 Destructible shopping-cart return corrals in open outer stalls
    const corralSpots: Array<[number, number, number]> = [
      [stallX(5), northRowZ - 0.5, 0],
      [stallX(5), southRowZ + 0.5, Math.PI],
      [stallX(1), midRowZ, Math.PI * 0.5],
      [stallX(9), midRowZ, -Math.PI * 0.5],
    ];
    for (const [cx, cz, cyaw] of corralSpots) {
      if (isClearOfRepair(cx, cz, 2.5)) {
        addCartCorral(cx, cz, cyaw);
      }
    }

    // Destructible traffic cones marking the parking lot's north/south entry aprons
    for (const [kx, kz] of [
      [lot.cx - 14, lot.cz - halfD + 1.5],
      [lot.cx - 12.2, lot.cz - halfD + 1.5],
      [lot.cx + 12.2, lot.cz + halfD - 1.5],
      [lot.cx + 14, lot.cz + halfD - 1.5],
    ]) {
      if (isClearOfRepair(kx, kz, 2.0)) {
        addTrafficCone(kx, kz);
      }
    }
  };

  // =========================================================================
  // 3. RETRO ROADSIDE DINER ("SUNSET DINER") & COFFEE DRIVE-THRU ("PALM BREW")
  // =========================================================================
  const buildRetroDiner = (): void => {
    const candidates: Array<[number, number]> = [
      [40, 74],
      [36, 78],
      [44, 82],
      [26, 74],
    ];
    const w = 20;
    const d = 13;
    const h = 5.4;

    let chosen: [number, number] | null = null;
    for (const [cx, cz] of candidates) {
      if (
        inCommercialQuadrant(cx, cz, 12) &&
        ctx.isPlotClear(cx, cz, w * 0.5 + 3.0, d * 0.5 + 4.0) &&
        !overlapsPlaced(cx, cz, w * 0.5, d * 0.5, 3.0)
      ) {
        chosen = [cx, cz];
        break;
      }
    }
    if (!chosen) return;

    const [x, z] = chosen;
    const dinerGroup = new THREE.Group();

    const turquoiseMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      roughness: 0.58,
      flatShading: true,
    });
    const creamMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      roughness: 0.72,
      flatShading: true,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.25,
      metalness: 0.72,
    });
    const checkBandMat = new THREE.MeshStandardMaterial({
      map: createDinerBandTexture(),
      roughness: 0.55,
    });
    const dinerGlowMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: new THREE.Color(0xffd27d),
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
    ctx.emissiveMaterials.push(dinerGlowMat);

    const dinerAwningMat = new THREE.MeshStandardMaterial({
      map: awningTextures[0],
      roughness: 0.68,
    });

    // Paved diner patio apron
    const patio = new THREE.Mesh(
      new THREE.BoxGeometry(w + 6, 0.22, d + 7),
      new THREE.MeshStandardMaterial({ map: ctx.textures.sidewalk, roughness: 0.9 }),
    );
    patio.position.set(x, 0.11, z + 1.5);
    patio.receiveShadow = true;
    dinerGroup.add(patio);

    // Main streamlined retro diner body
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(w, 2.2, d), turquoiseMat);
    lowerBody.position.set(x, 1.32, z);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    dinerGroup.add(lowerBody);

    // Checkered retro waist band
    const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, 0.72, d + 0.18), checkBandMat);
    band.position.set(x, 2.55, z);
    dinerGroup.add(band);

    // Wrap-around glowing panoramic diner windows
    const glassWrap = new THREE.Mesh(new THREE.BoxGeometry(w - 0.5, 1.55, d - 0.5), dinerGlowMat);
    glassWrap.position.set(x, 3.62, z);
    dinerGroup.add(glassWrap);

    // Cream & chrome overhanging roof fascia
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1.6, 1.1, d + 1.6), creamMat);
    roof.position.set(x, 4.95, z);
    roof.castShadow = true;
    dinerGroup.add(roof);

    const chromeTrim = new THREE.Mesh(new THREE.BoxGeometry(w + 1.9, 0.26, d + 1.9), chromeMat);
    chromeTrim.position.set(x, 4.5, z);
    dinerGroup.add(chromeTrim);

    // Cantilevered coral/white striped awning on south side facing the patio
    const awning = new THREE.Mesh(new THREE.BoxGeometry(w - 2, 0.28, 2.8), dinerAwningMat);
    awning.position.set(x, 4.15, z + d * 0.5 + 1.15);
    awning.rotation.x = 0.28;
    awning.castShadow = true;
    dinerGroup.add(awning);

    // Glowing rooftop "SUNSET DINER" neon marquee
    const dinerSignTex = createMarqueeSignTexture({
      title: 'SUNSET DINER',
      subtitle: 'BURGERS • SHAKES • 24 HRS',
      bg: '#164e63',
      border: '#f43f5e',
      text: '#fef08a',
      accent: '#2dd4bf',
    });
    const dinerSignMat = new THREE.MeshStandardMaterial({
      map: dinerSignTex,
      emissiveMap: dinerSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.48,
      roughness: 0.35,
    });
    ctx.emissiveMaterials.push(dinerSignMat);

    const signBack = new THREE.Mesh(new THREE.BoxGeometry(11.6, 3.0, 0.55), darkMetalMat);
    signBack.position.set(x, 7.1, z + 1.5);
    signBack.castShadow = true;
    dinerGroup.add(signBack);

    const signFront = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 2.7), dinerSignMat);
    signFront.position.set(x, 7.1, z + 1.8);
    dinerGroup.add(signFront);

    const signRear = new THREE.Mesh(new THREE.PlaneGeometry(11.2, 2.7), dinerSignMat);
    signRear.position.set(x, 7.1, z + 1.2);
    signRear.rotation.y = Math.PI;
    dinerGroup.add(signRear);

    addRooftopAC(dinerGroup, x - 6, 5.5, z - 3, 0);

    ctx.group.add(dinerGroup);
    registerPlaced(x, z, w * 0.5 + 2.0, d * 0.5 + 3.0);
    ctx.physics.createStaticBox('midtown_retro_diner', 'building', x, h * 0.5 + 0.22, z, w * 0.5, h * 0.5, d * 0.5);
    ctx.addOccluder({
      minX: x - w * 0.5 - 1.2,
      maxX: x + w * 0.5 + 1.2,
      minY: 0,
      maxY: 8.8,
      minZ: z - d * 0.5 - 1.2,
      maxZ: z + d * 0.5 + 2.2,
      materials: [turquoiseMat, creamMat, chromeMat, checkBandMat, dinerGlowMat, dinerAwningMat],
      opacity: 1,
    });

    // Sunny outdoor diner patio with destructible café tables, menu board & palms
    for (const ox of [-5.5, 0, 5.5]) {
      const tx = x + ox;
      const tz = z + d * 0.5 + 3.6;
      if (!ctx.blueprint.isPointOnRoad(tx, tz, 1.5)) {
        addCafeUmbrellaTable(tx, tz, 0.22);
      }
    }
    addSidewalkSignBoard(x + w * 0.5 + 1.8, z + d * 0.5 + 2.5, -0.4);
    addPalmTree(x - w * 0.5 - 2.0, z + d * 0.5 + 2.5, 7.6, 0.2);
    addPalmTree(x + w * 0.5 + 2.0, z - d * 0.5 - 1.5, 8.0, 0.2);
  };

  const buildCoffeeDriveThru = (): void => {
    const candidates: Array<[number, number]> = [
      [28, 174],
      [30, 192],
      [112, 260],
      [24, 158],
    ];
    const kioskW = 10;
    const kioskD = 9;
    const h = 4.8;

    let chosen: [number, number] | null = null;
    for (const [cx, cz] of candidates) {
      if (
        inCommercialQuadrant(cx, cz, 12) &&
        ctx.isPlotClear(cx, cz, kioskW * 0.5 + 6.5, kioskD * 0.5 + 4.0) &&
        !overlapsPlaced(cx, cz, kioskW * 0.5 + 5.0, kioskD * 0.5 + 2.0, 2.5)
      ) {
        chosen = [cx, cz];
        break;
      }
    }
    if (!chosen) return;

    const [x, z] = chosen;
    const coffeeGroup = new THREE.Group();

    const espressoMat = new THREE.MeshStandardMaterial({
      color: 0x5c3a21,
      roughness: 0.78,
      flatShading: true,
    });
    const latteMat = new THREE.MeshStandardMaterial({
      color: 0xf5e8d3,
      roughness: 0.76,
      flatShading: true,
    });
    const mintAccentMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      roughness: 0.62,
      flatShading: true,
    });
    const coffeeAwningMat = new THREE.MeshStandardMaterial({
      map: awningTextures[1],
      roughness: 0.7,
    });

    // Asphalt/concrete drive-thru apron
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(kioskW + 13, 0.16, kioskD + 8),
      new THREE.MeshStandardMaterial({ color: 0x626966, roughness: 0.9 }),
    );
    pad.position.set(x + 2.5, 0.08, z);
    pad.receiveShadow = true;
    coffeeGroup.add(pad);

    // Kiosk main building
    const core = new THREE.Mesh(new THREE.BoxGeometry(kioskW, h, kioskD), latteMat);
    core.position.set(x, h * 0.5 + 0.16, z);
    core.castShadow = true;
    core.receiveShadow = true;
    coffeeGroup.add(core);

    // Espresso wood-tone lower wainscot & fascia roof
    const wainscot = new THREE.Mesh(new THREE.BoxGeometry(kioskW + 0.25, 1.6, kioskD + 0.25), espressoMat);
    wainscot.position.set(x, 0.96, z);
    coffeeGroup.add(wainscot);

    const roofFascia = new THREE.Mesh(new THREE.BoxGeometry(kioskW + 1.4, 0.9, kioskD + 1.4), espressoMat);
    roofFascia.position.set(x, h + 0.4, z);
    roofFascia.castShadow = true;
    coffeeGroup.add(roofFascia);

    // Drive-thru service window + cantilevered drive-thru canopy on the east (+X) side!
    const serviceWindowMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: new THREE.Color(0xfde68a),
      emissiveIntensity: 0.35,
    });
    ctx.emissiveMaterials.push(serviceWindowMat);
    const serviceWindow = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.8, 3.8), serviceWindowMat);
    serviceWindow.position.set(x + kioskW * 0.5 + 0.06, 2.75, z);
    coffeeGroup.add(serviceWindow);

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.45, kioskD + 0.4), mintAccentMat);
    canopy.position.set(x + kioskW * 0.5 + 3.2, 4.35, z);
    canopy.castShadow = true;
    coffeeGroup.add(canopy);

    // Outer canopy support pillars (leaving wide drive-thru lane clear under canopy!)
    for (const sz of [-kioskD * 0.42, kioskD * 0.42]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 4.2, 6), espressoMat);
      pillar.position.set(x + kioskW * 0.5 + 6.1, 2.2, z + sz);
      pillar.castShadow = true;
      coffeeGroup.add(pillar);
    }

    // Striped awning over front walk-up window
    const awning = new THREE.Mesh(new THREE.BoxGeometry(kioskW - 1.6, 0.25, 2.2), coffeeAwningMat);
    awning.position.set(x, 3.8, z + kioskD * 0.5 + 0.95);
    awning.rotation.x = 0.32;
    awning.castShadow = true;
    coffeeGroup.add(awning);

    // Oversized whimsical rooftop coffee cup sculpture!
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.15, 2.6, 10), latteMat);
    cup.position.set(x - 1.8, h + 2.1, z);
    cup.castShadow = true;
    coffeeGroup.add(cup);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.28, 0.95, 10), mintAccentMat);
    sleeve.position.set(x - 1.8, h + 2.05, z);
    coffeeGroup.add(sleeve);

    const cupLid = new THREE.Mesh(new THREE.CylinderGeometry(1.66, 1.62, 0.36, 10), espressoMat);
    cupLid.position.set(x - 1.8, h + 3.5, z);
    coffeeGroup.add(cupLid);

    // Glowing "PALM BREW" coffee drive-thru sign
    const coffeeSignTex = createMarqueeSignTexture({
      title: 'PALM BREW',
      subtitle: 'ESPRESSO DRIVE-THRU',
      bg: '#29170c',
      border: '#34d399',
      text: '#fef3c7',
      accent: '#fbbf24',
    });
    const coffeeSignMat = new THREE.MeshStandardMaterial({
      map: coffeeSignTex,
      emissiveMap: coffeeSignTex,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.45,
      roughness: 0.35,
    });
    ctx.emissiveMaterials.push(coffeeSignMat);

    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.1, 0.45), darkMetalMat);
    signBoard.position.set(x + 2.2, h + 1.9, z + 1.6);
    coffeeGroup.add(signBoard);

    const signFront = new THREE.Mesh(new THREE.PlaneGeometry(6.9, 1.9), coffeeSignMat);
    signFront.position.set(x + 2.2, h + 1.9, z + 1.85);
    coffeeGroup.add(signFront);

    ctx.group.add(coffeeGroup);
    registerPlaced(x + 2.0, z, kioskW * 0.5 + 5.5, kioskD * 0.5 + 2.5);
    // Collider only on the kiosk core so players can blast right through the drive-thru lane!
    ctx.physics.createStaticBox('midtown_coffee_drivethru', 'building', x, h * 0.5 + 0.16, z, kioskW * 0.5, h * 0.5, kioskD * 0.5);
    ctx.addOccluder({
      minX: x - kioskW * 0.5 - 1.0,
      maxX: x + kioskW * 0.5 + 6.8,
      minY: 0,
      maxY: h + 3.8,
      minZ: z - kioskD * 0.5 - 1.0,
      maxZ: z + kioskD * 0.5 + 2.0,
      materials: [espressoMat, latteMat, mintAccentMat, coffeeAwningMat, serviceWindowMat],
      opacity: 1,
    });

    // Destructible drive-thru cones, menu board & walk-up umbrella table
    addCafeUmbrellaTable(x - 1.5, z + kioskD * 0.5 + 2.8, 0.16);
    addSidewalkSignBoard(x + kioskW * 0.5 + 3.2, z - kioskD * 0.5 - 1.8, 0);
    addTrafficCone(x + kioskW * 0.5 + 1.2, z + kioskD * 0.5 + 1.8);
    addTrafficCone(x + kioskW * 0.5 + 5.4, z + kioskD * 0.5 + 1.8);
    addTrashBin(x - kioskW * 0.5 - 1.4, z + kioskD * 0.5 + 1.2);
  };

  // =========================================================================
  // 4. BOUTIQUE COMMERCIAL BUILDINGS ACROSS CLEAR MIDTOWN PLOTS
  // =========================================================================
  const buildBoutiqueBuilding = (c: BoutiqueCandidate, index: number): void => {
    const { x, z, w, d, h, awningSide, hasBillboard } = c;
    if (!inCommercialQuadrant(x, z, Math.max(w, d) * 0.5 + 2)) return;
    if (!ctx.isPlotClear(x, z, w * 0.5 + 1.4, d * 0.5 + 1.4)) return;
    if (overlapsPlaced(x, z, w * 0.5, d * 0.5, 2.4)) return;

    const bGroup = new THREE.Group();
    const wallHex = BOUTIQUE_WALL_PALETTE[index % BOUTIQUE_WALL_PALETTE.length];
    const trimHex = BOUTIQUE_TRIM_PALETTE[index % BOUTIQUE_TRIM_PALETTE.length];

    const wallMat = new THREE.MeshStandardMaterial({
      color: wallHex,
      roughness: 0.8,
      flatShading: true,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: trimHex,
      roughness: 0.72,
      flatShading: true,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.88,
      flatShading: true,
    });
    const awningMat = new THREE.MeshStandardMaterial({
      map: awningTextures[index % awningTextures.length],
      roughness: 0.72,
    });

    // Sidewalk base apron
    const apron = new THREE.Mesh(
      new THREE.BoxGeometry(w + 2.8, 0.2, d + 2.8),
      new THREE.MeshStandardMaterial({ map: ctx.textures.sidewalk, roughness: 0.92 }),
    );
    apron.position.set(x, 0.1, z);
    apron.receiveShadow = true;
    bGroup.add(apron);

    // Main commercial massing
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
    body.position.set(x, h * 0.5 + 0.2, z);
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    // Colored architectural parapet band & flat roof slab
    const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.55, 0.85, d + 0.55), trimMat);
    parapet.position.set(x, h + 0.4, z);
    parapet.castShadow = true;
    bGroup.add(parapet);

    const roof = new THREE.Mesh(new THREE.BoxGeometry(w - 0.8, 0.35, d - 0.8), roofMat);
    roof.position.set(x, h + 0.72, z);
    roof.receiveShadow = true;
    bGroup.add(roof);

    // Ground-floor display window strip + colorful striped awning facing the street
    const isNS = awningSide === 'north' || awningSide === 'south';
    const spanLen = isNS ? w * 0.76 : d * 0.76;
    const winMat = new THREE.MeshStandardMaterial({
      map: storefrontTex.albedo,
      emissiveMap: storefrontTex.emissive,
      emissive: new THREE.Color(0xffdfa0),
      emissiveIntensity: 0.26,
      roughness: 0.55,
    });
    ctx.emissiveMaterials.push(winMat);
    const winMesh = new THREE.Mesh(
      new THREE.BoxGeometry(isNS ? spanLen : 0.28, 3.0, isNS ? 0.28 : spanLen),
      winMat,
    );

    const awning = new THREE.Mesh(
      new THREE.BoxGeometry(isNS ? spanLen + 0.6 : 2.5, 0.28, isNS ? 2.5 : spanLen + 0.6),
      awningMat,
    );
    awning.castShadow = true;

    if (awningSide === 'south') {
      winMesh.position.set(x, 1.9, z + d * 0.5 + 0.04);
      awning.position.set(x, 3.9, z + d * 0.5 + 1.05);
      awning.rotation.x = 0.34;
    } else if (awningSide === 'north') {
      winMesh.position.set(x, 1.9, z - d * 0.5 - 0.04);
      awning.position.set(x, 3.9, z - d * 0.5 - 1.05);
      awning.rotation.x = -0.34;
    } else if (awningSide === 'east') {
      winMesh.position.set(x + w * 0.5 + 0.04, 1.9, z);
      awning.position.set(x + w * 0.5 + 1.05, 3.9, z);
      awning.rotation.z = -0.34;
    } else {
      winMesh.position.set(x - w * 0.5 - 0.04, 1.9, z);
      awning.position.set(x - w * 0.5 - 1.05, 3.9, z);
      awning.rotation.z = 0.34;
    }
    bGroup.add(winMesh, awning);

    // Upper-story boutique accent window row on taller shops (h >= 8.5)
    if (h >= 8.5) {
      const upperWinMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.35,
        metalness: 0.35,
      });
      const count = Math.max(2, Math.floor(spanLen / 4.2));
      for (let i = 0; i < count; i++) {
        const offset = -spanLen * 0.4 + (count > 1 ? (i / (count - 1)) * spanLen * 0.8 : 0);
        const pane = new THREE.Mesh(
          new THREE.BoxGeometry(isNS ? 2.1 : 0.2, 2.0, isNS ? 0.2 : 2.1),
          upperWinMat,
        );
        if (awningSide === 'south') pane.position.set(x + offset, h - 2.0, z + d * 0.5 + 0.06);
        else if (awningSide === 'north') pane.position.set(x + offset, h - 2.0, z - d * 0.5 - 0.06);
        else if (awningSide === 'east') pane.position.set(x + w * 0.5 + 0.06, h - 2.0, z + offset);
        else pane.position.set(x - w * 0.5 - 0.06, h - 2.0, z + offset);
        bGroup.add(pane);
      }
    }

    // Rooftop AC units (1 or 2)
    addRooftopAC(bGroup, x - w * 0.22, h + 0.88, z - d * 0.2, rand() * Math.PI);
    if (w >= 16 || d >= 16) {
      addRooftopAC(bGroup, x + w * 0.22, h + 0.88, z + d * 0.18, rand() * Math.PI);
    }

    // Vibrant glowing rooftop signage billboard on featured commercial buildings
    if (hasBillboard) {
      const bbW = Math.min(11.5, Math.max(8.0, (isNS ? w : d) * 0.72));
      const bbH = 3.2;
      const bbGroup = new THREE.Group();
      const bbMat = billboardMaterials[index % billboardMaterials.length];

      for (const sx of [-bbW * 0.34, bbW * 0.34]) {
        const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 2.2, 5), darkMetalMat);
        strut.position.set(sx, 1.1, 0);
        bbGroup.add(strut);
      }

      const backing = new THREE.Mesh(new THREE.BoxGeometry(bbW, bbH, 0.38), darkMetalMat);
      backing.position.y = 2.6;
      backing.castShadow = true;
      bbGroup.add(backing);

      const frontFace = new THREE.Mesh(new THREE.PlaneGeometry(bbW - 0.3, bbH - 0.28), bbMat);
      frontFace.position.set(0, 2.6, 0.21);
      bbGroup.add(frontFace);

      const backFace = new THREE.Mesh(new THREE.PlaneGeometry(bbW - 0.3, bbH - 0.28), bbMat);
      backFace.position.set(0, 2.6, -0.21);
      backFace.rotation.y = Math.PI;
      bbGroup.add(backFace);

      bbGroup.position.set(x, h + 0.85, z);
      if (awningSide === 'east') bbGroup.rotation.y = Math.PI * 0.5;
      else if (awningSide === 'west') bbGroup.rotation.y = -Math.PI * 0.5;
      else if (awningSide === 'north') bbGroup.rotation.y = Math.PI;
      bGroup.add(bbGroup);
    }

    ctx.group.add(bGroup);
    registerPlaced(x, z, w * 0.5 + 1.0, d * 0.5 + 1.0);
    ctx.physics.createStaticBox(`comm_shop_${index}`, 'building', x, h * 0.5 + 0.2, z, w * 0.5, h * 0.5, d * 0.5);
    ctx.addOccluder({
      minX: x - w * 0.5 - 1.2,
      maxX: x + w * 0.5 + 1.2,
      minY: 0,
      maxY: h + (hasBillboard ? 4.8 : 1.5),
      minZ: z - d * 0.5 - 1.2,
      maxZ: z + d * 0.5 + 1.2,
      materials: [wallMat, trimMat, roofMat, awningMat, winMat],
      opacity: 1,
    });

    // Occasional destructible storefront props (umbrella table, signage board, or trash bin)
    const propDist = 3.2;
    let px = x;
    let pz = z;
    if (awningSide === 'south') pz = z + d * 0.5 + propDist;
    else if (awningSide === 'north') pz = z - d * 0.5 - propDist;
    else if (awningSide === 'east') px = x + w * 0.5 + propDist;
    else px = x - w * 0.5 - propDist;

    if (isPropSpotClear(px, pz, 1.4, false)) {
      const roll = rand();
      if (roll < 0.42) {
        addCafeUmbrellaTable(px, pz, 0.05);
      } else if (roll < 0.72) {
        addSidewalkSignBoard(px, pz, rand() * Math.PI);
      } else {
        addTrashBin(px, pz);
      }
    }
  };

  const buildAllBoutiques = (): void => {
    const candidates: BoutiqueCandidate[] = [
      // Zone 1: NW Midtown (around Retro Diner, west of midtown_diagonal)
      { x: 18, z: 54, w: 16, d: 14, h: 8.8, awningSide: 'south', hasBillboard: true },
      { x: 18, z: 96, w: 16, d: 14, h: 7.4, awningSide: 'south' },
      { x: 64, z: 54, w: 16, d: 14, h: 9.6, awningSide: 'east', hasBillboard: true },
      { x: 58, z: 98, w: 15, d: 12, h: 7.2, awningSide: 'south' },
      { x: 40, z: 99, w: 14, d: 11, h: 6.8, awningSide: 'south' },

      // Zone 2: SW Midtown (west of midtown_diagonal, south of z=122)
      { x: 24, z: 148, w: 18, d: 14, h: 8.6, awningSide: 'north', hasBillboard: true },
      { x: 44, z: 154, w: 14, d: 14, h: 7.8, awningSide: 'east' },
      { x: 42, z: 196, w: 15, d: 14, h: 9.2, awningSide: 'east', hasBillboard: true },
      { x: 18, z: 214, w: 18, d: 16, h: 7.6, awningSide: 'east' },
      { x: 28, z: 248, w: 18, d: 16, h: 8.4, awningSide: 'east', hasBillboard: true },
      { x: 26, z: 276, w: 18, d: 14, h: 7.2, awningSide: 'north' },

      // Zone 3: East Midtown Strip (between x=228 avenue and east highway ring)
      { x: 268, z: 60, w: 22, d: 18, h: 10.4, awningSide: 'west', hasBillboard: true },
      { x: 268, z: 92, w: 20, d: 18, h: 8.6, awningSide: 'west' },
      { x: 268, z: 124, w: 22, d: 18, h: 9.8, awningSide: 'west', hasBillboard: true },
      { x: 268, z: 156, w: 20, d: 18, h: 8.2, awningSide: 'west' },
      { x: 264, z: 186, w: 18, d: 14, h: 7.8, awningSide: 'west' },
      { x: 246, z: 256, w: 18, d: 16, h: 9.0, awningSide: 'north', hasBillboard: true },

      // Zone 4: South Midtown Strip (between midtown_south_ave z=225 and south highway ring)
      { x: 96, z: 262, w: 20, d: 16, h: 8.8, awningSide: 'north', hasBillboard: true },
      { x: 128, z: 262, w: 20, d: 16, h: 7.6, awningSide: 'north' },
      { x: 160, z: 262, w: 22, d: 16, h: 9.8, awningSide: 'north', hasBillboard: true },
      { x: 192, z: 262, w: 20, d: 16, h: 8.2, awningSide: 'north' },
      { x: 220, z: 262, w: 16, d: 15, h: 7.4, awningSide: 'north' },

      // Zone 5: Compact boutiques flanking Midtown Mall & Parking Lot where clear
      { x: 208, z: 64, w: 13, d: 14, h: 7.6, awningSide: 'east' },
      { x: 208, z: 94, w: 13, d: 14, h: 8.2, awningSide: 'south' },
      { x: 112, z: 78, w: 12, d: 16, h: 7.4, awningSide: 'west' },
      { x: 92, z: 158, w: 13, d: 14, h: 7.2, awningSide: 'west' },
      { x: 92, z: 190, w: 13, d: 14, h: 7.8, awningSide: 'west' },
      { x: 207, z: 158, w: 13, d: 14, h: 7.6, awningSide: 'east' },
      { x: 207, z: 190, w: 13, d: 14, h: 8.0, awningSide: 'east' },
    ];

    candidates.forEach((c, idx) => buildBoutiqueBuilding(c, idx));
  };

  // =========================================================================
  // 5. PALM-LINED MIDTOWN AVENUES & DESTRUCTIBLE STREET PROPS
  // =========================================================================
  const buildMidtownAvenuesAndProps = (): void => {
    const midtownRoadIds = new Set([
      'midtown_diagonal',
      'midtown_cross_east',
      'midtown_mall_ring',
      'midtown_south_ave',
      'midtown_east_ramp',
    ]);

    const placedStreetItems: Array<{ x: number; z: number }> = [];
    const isFarFromStreetItems = (x: number, z: number, minD: number): boolean => {
      const minDSq = minD * minD;
      for (const p of placedStreetItems) {
        const dx = p.x - x;
        const dz = p.z - z;
        if (dx * dx + dz * dz < minDSq) return false;
      }
      return true;
    };

    const decorateRoad = (road: RoadPathDef): void => {
      const pts = road.points;
      const offsetDist = road.width * 0.5 + 2.4;
      let palmAccum = 10;
      let lampAccum = 18;
      let lampSideToggle = 1;

      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const segLen = Math.hypot(dx, dz);
        if (segLen < 1) continue;
        const ux = dx / segLen;
        const uz = dz / segLen;
        // Right normal
        const nx = -uz;
        const nz = ux;

        for (let d = 0; d < segLen; d += 4) {
          const px = a.x + ux * d;
          const pz = a.z + uz * d;

          palmAccum += 4;
          if (palmAccum >= 24) {
            palmAccum = 0;
            for (const side of [-1, 1]) {
              const tx = px + nx * side * (offsetDist + 0.8);
              const tz = pz + nz * side * (offsetDist + 0.8);
              if (
                isPropSpotClear(tx, tz, 1.5, false) &&
                isFarFromStreetItems(tx, tz, 9.0)
              ) {
                addPalmTree(tx, tz, 7.2 + rand() * 2.2, 0.04);
                placedStreetItems.push({ x: tx, z: tz });
              }
            }
          }

          lampAccum += 4;
          if (lampAccum >= 32) {
            lampAccum = 0;
            const side = lampSideToggle;
            lampSideToggle *= -1;
            const lx = px + nx * side * offsetDist;
            const lz = pz + nz * side * offsetDist;
            if (
              isPropSpotClear(lx, lz, 1.2, false) &&
              isFarFromStreetItems(lx, lz, 7.5)
            ) {
              // Point lamp arm inward toward road centerline
              const inwardX = -nx * side;
              const inwardZ = -nz * side;
              const armYaw = Math.atan2(-inwardZ, inwardX);
              addStreetlamp(lx, lz, armYaw);
              placedStreetItems.push({ x: lx, z: lz });
            }
          }
        }
      }
    };

    for (const road of ctx.blueprint.roads) {
      if (midtownRoadIds.has(road.id)) {
        decorateRoad(road);
      }
    }

    // Extra commercial sidewalk micro-scenes (traffic cone clusters, café clusters, bins)
    const coneClusters: Array<[number, number]> = [
      [86, 112],
      [216, 112],
      [78, 214],
      [216, 214],
      [112, 46],
    ];
    for (const [cx, cz] of coneClusters) {
      if (!isPropSpotClear(cx, cz, 1.2, false)) continue;
      addTrafficCone(cx, cz);
      if (isPropSpotClear(cx + 1.5, cz + 0.4, 1.2, false)) {
        addTrafficCone(cx + 1.5, cz + 0.4);
      }
      if (isPropSpotClear(cx + 0.7, cz + 1.5, 1.2, false)) {
        addTrafficCone(cx + 0.7, cz + 1.5);
      }
    }
  };

  // === Execute Commercial District Construction in Priority Order ===
  buildShoppingMall();
  buildMallParkingLot();
  buildRetroDiner();
  buildCoffeeDriveThru();
  buildAllBoutiques();
  buildMidtownAvenuesAndProps();
}
