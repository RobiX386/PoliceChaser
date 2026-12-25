import * as THREE from 'three';
import type { DistrictBuildContext } from '../map/OrganicCityBuilder';

type HouseStyle = 'ranch' | 'villa' | 'cottage';

interface PlacedBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

interface PlacedHouseRecord {
  x: number;
  z: number;
  localHalfW: number;
  localHalfD: number;
  rotY: number;
  style: HouseStyle;
}

interface SharedMaterials {
  stuccoPalette: THREE.MeshStandardMaterial[];
  roofTerracotta: THREE.MeshStandardMaterial;
  roofGreen: THREE.MeshStandardMaterial;
  trimWhite: THREE.MeshStandardMaterial;
  windowFrame: THREE.MeshStandardMaterial;
  windowGlow: THREE.MeshStandardMaterial;
  doorWood: THREE.MeshStandardMaterial;
  garageDoor: THREE.MeshStandardMaterial;
  garageRib: THREE.MeshStandardMaterial;
  chimneyBrick: THREE.MeshStandardMaterial;
  foundation: THREE.MeshStandardMaterial;
  driveway: THREE.MeshStandardMaterial;
  patio: THREE.MeshStandardMaterial;
  poolWater: THREE.MeshStandardMaterial;
  poolCoping: THREE.MeshStandardMaterial;
  hedgeDark: THREE.MeshStandardMaterial;
  hedgeMid: THREE.MeshStandardMaterial;
  trunkWood: THREE.MeshStandardMaterial;
  palmTrunk: THREE.MeshStandardMaterial;
  foliageA: THREE.MeshStandardMaterial;
  foliageB: THREE.MeshStandardMaterial;
  foliageC: THREE.MeshStandardMaterial;
  palmFrondA: THREE.MeshStandardMaterial;
  palmFrondB: THREE.MeshStandardMaterial;
  awnings: THREE.MeshStandardMaterial[];
  umbrellaColors: number[];
  umbrellaMats: THREE.MeshStandardMaterial[];
  metalPole: THREE.MeshStandardMaterial;
  mailboxWhite: THREE.MeshStandardMaterial;
  mailboxSlate: THREE.MeshStandardMaterial;
  flagRed: THREE.MeshStandardMaterial;
  hydrantRed: THREE.MeshStandardMaterial;
  hydrantCap: THREE.MeshStandardMaterial;
  picketWood: THREE.MeshStandardMaterial;
  trashGreen: THREE.MeshStandardMaterial;
  trashBlue: THREE.MeshStandardMaterial;
  trashLid: THREE.MeshStandardMaterial;
}

interface SharedGeometries {
  unitBox: THREE.BoxGeometry;
  hipRoof: THREE.ConeGeometry;
  porchColumn: THREE.CylinderGeometry;
  leafyTrunk: THREE.CylinderGeometry;
  leafyCrown: THREE.DodecahedronGeometry;
  palmSeg: THREE.CylinderGeometry;
  palmFrond: THREE.ConeGeometry;
  umbrellaCone: THREE.ConeGeometry;
  umbrellaPole: THREE.CylinderGeometry;
  hydrantBody: THREE.CylinderGeometry;
  hydrantDome: THREE.SphereGeometry;
}

function createRng(initialSeed: number): () => number {
  let s = initialSeed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Transforms a local XZ offset by a Y-axis rotation (matching Three.js Object3D.rotation.y). */
function rotateXZ(lx: number, lz: number, rotY: number): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [lx * c + lz * s, -lx * s + lz * c];
}

/** Computes axis-aligned half-extents for a rectangle rotated by a cardinal multiple of PI/2. */
function rotatedHalfExtents(hw: number, hd: number, rotY: number): [number, number] {
  const c = Math.abs(Math.cos(rotY));
  const s = Math.abs(Math.sin(rotY));
  return [hw * c + hd * s, hw * s + hd * c];
}

function createSharedMaterials(ctx: DistrictBuildContext): SharedMaterials {
  const stuccoHexes = [0xf4e8d1, 0xe9d6b8, 0xf0cfb8, 0xf3e4b5, 0xeac8bc, 0xdbe4d0];
  const stuccoPalette = stuccoHexes.map(
    (color) =>
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.86,
        flatShading: true,
      }),
  );

  const roofTerracotta = new THREE.MeshStandardMaterial({
    map: ctx.textures.roofTerracotta,
    roughness: 0.8,
  });
  const roofGreen = new THREE.MeshStandardMaterial({
    map: ctx.textures.roofGreen,
    roughness: 0.82,
  });

  const windowGlow = new THREE.MeshStandardMaterial({
    color: 0x3b5875,
    emissive: new THREE.Color(0xffd27d),
    emissiveIntensity: 0.14,
    roughness: 0.25,
    metalness: 0.3,
  });
  ctx.emissiveMaterials.push(windowGlow);

  const awningHexes = [0xd9534f, 0x2f855a, 0x2b6cb0, 0xd97706];
  const awnings = awningHexes.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, flatShading: true }),
  );

  const umbrellaColors = [0xf43f5e, 0xf59e0b, 0x0ea5e9, 0x10b981, 0xf97316];
  const umbrellaMats = umbrellaColors.map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, flatShading: true }),
  );

  return {
    stuccoPalette,
    roofTerracotta,
    roofGreen,
    trimWhite: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.72, flatShading: true }),
    windowFrame: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75, flatShading: true }),
    windowGlow,
    doorWood: new THREE.MeshStandardMaterial({ color: 0x7c4a2d, roughness: 0.8, flatShading: true }),
    garageDoor: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.72, flatShading: true }),
    garageRib: new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.8, flatShading: true }),
    chimneyBrick: new THREE.MeshStandardMaterial({ color: 0x9b4d3e, roughness: 0.9, flatShading: true }),
    foundation: new THREE.MeshStandardMaterial({ color: 0x9c988d, roughness: 0.92, flatShading: true }),
    driveway: new THREE.MeshStandardMaterial({ color: 0xbcb8ac, roughness: 0.92 }),
    patio: new THREE.MeshStandardMaterial({ color: 0xe6e1d3, roughness: 0.88 }),
    poolWater: new THREE.MeshStandardMaterial({
      color: 0x18d6e8,
      emissive: new THREE.Color(0x0891b2),
      emissiveIntensity: 0.28,
      roughness: 0.16,
      metalness: 0.15,
    }),
    poolCoping: new THREE.MeshStandardMaterial({ color: 0xf5f3ed, roughness: 0.78, flatShading: true }),
    hedgeDark: new THREE.MeshStandardMaterial({ color: 0x2d5a1e, roughness: 0.94, flatShading: true }),
    hedgeMid: new THREE.MeshStandardMaterial({ color: 0x3b6e26, roughness: 0.94, flatShading: true }),
    trunkWood: new THREE.MeshStandardMaterial({ color: 0x6b4d35, roughness: 0.92, flatShading: true }),
    palmTrunk: new THREE.MeshStandardMaterial({ color: 0x8d6c4c, roughness: 0.9, flatShading: true }),
    foliageA: new THREE.MeshStandardMaterial({ color: 0x3f7825, roughness: 0.88, flatShading: true }),
    foliageB: new THREE.MeshStandardMaterial({ color: 0x528f31, roughness: 0.88, flatShading: true }),
    foliageC: new THREE.MeshStandardMaterial({ color: 0x66a33c, roughness: 0.88, flatShading: true }),
    palmFrondA: new THREE.MeshStandardMaterial({ color: 0x488c2f, roughness: 0.84, flatShading: true }),
    palmFrondB: new THREE.MeshStandardMaterial({ color: 0x5ca33b, roughness: 0.84, flatShading: true }),
    awnings,
    umbrellaColors,
    umbrellaMats,
    metalPole: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.45, metalness: 0.55 }),
    mailboxWhite: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7, flatShading: true }),
    mailboxSlate: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65, flatShading: true }),
    flagRed: new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.6, flatShading: true }),
    hydrantRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.52, flatShading: true }),
    hydrantCap: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.4 }),
    picketWood: new THREE.MeshStandardMaterial({ color: 0xf1ece0, roughness: 0.82, flatShading: true }),
    trashGreen: new THREE.MeshStandardMaterial({ color: 0x2f6f44, roughness: 0.72, flatShading: true }),
    trashBlue: new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.72, flatShading: true }),
    trashLid: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75, flatShading: true }),
  };
}

function createSharedGeometries(): SharedGeometries {
  const hipRoof = new THREE.ConeGeometry(1, 1, 4);
  hipRoof.rotateY(Math.PI / 4);

  return {
    unitBox: new THREE.BoxGeometry(1, 1, 1),
    hipRoof,
    porchColumn: new THREE.CylinderGeometry(0.16, 0.2, 1, 8),
    leafyTrunk: new THREE.CylinderGeometry(0.26, 0.42, 1, 6),
    leafyCrown: new THREE.DodecahedronGeometry(1, 1),
    palmSeg: new THREE.CylinderGeometry(0.17, 0.24, 1, 6),
    palmFrond: new THREE.ConeGeometry(0.55, 3.1, 4),
    umbrellaCone: new THREE.ConeGeometry(1.55, 0.58, 7),
    umbrellaPole: new THREE.CylinderGeometry(0.055, 0.065, 2.35, 6),
    hydrantBody: new THREE.CylinderGeometry(0.24, 0.3, 0.92, 8),
    hydrantDome: new THREE.SphereGeometry(0.24, 8, 6),
  };
}

function makeBox(
  geo: THREE.BoxGeometry,
  mat: THREE.Material,
  sx: number,
  sy: number,
  sz: number,
  x: number,
  y: number,
  z: number,
  castShadow = true,
  receiveShadow = true,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  return m;
}

/**
 * Adds a recessed framed window onto a vertical facade.
 * `face`: '+z' | '-z' | '+x' | '-x'
 */
function addRecessedWindow(
  parent: THREE.Group,
  geos: SharedGeometries,
  frameMat: THREE.Material,
  glassMat: THREE.Material,
  face: '+z' | '-z' | '+x' | '-x',
  u: number,
  y: number,
  wallOffset: number,
  winW: number,
  winH: number,
): void {
  const frameDepth = 0.22;
  const sillExtra = 0.16;
  const g = new THREE.Group();

  // Outer perimeter frame & sill
  g.add(makeBox(geos.unitBox, frameMat, winW + 0.24, 0.12, frameDepth, 0, winH * 0.5 + 0.05, 0, false, false));
  g.add(
    makeBox(
      geos.unitBox,
      frameMat,
      winW + 0.24 + sillExtra,
      0.14,
      frameDepth + 0.08,
      0,
      -winH * 0.5 - 0.06,
      0.03,
      false,
      false,
    ),
  );
  g.add(makeBox(geos.unitBox, frameMat, 0.12, winH, frameDepth, -winW * 0.5 - 0.06, 0, 0, false, false));
  g.add(makeBox(geos.unitBox, frameMat, 0.12, winH, frameDepth, winW * 0.5 + 0.06, 0, 0, false, false));
  // Center vertical mullion
  g.add(makeBox(geos.unitBox, frameMat, 0.07, winH, 0.14, 0, 0, 0.02, false, false));
  // Recessed glowing glass pane
  g.add(makeBox(geos.unitBox, glassMat, winW, winH, 0.08, 0, 0, -0.04, false, false));

  if (face === '+z') {
    g.position.set(u, y, wallOffset + 0.06);
  } else if (face === '-z') {
    g.position.set(u, y, -wallOffset - 0.06);
    g.rotation.y = Math.PI;
  } else if (face === '+x') {
    g.position.set(wallOffset + 0.06, y, u);
    g.rotation.y = Math.PI * 0.5;
  } else {
    g.position.set(-wallOffset - 0.06, y, u);
    g.rotation.y = -Math.PI * 0.5;
  }
  parent.add(g);
}

/**
 * Builds a pitched gable roof with triangular stucco gable ends, sloped shingled roof slabs,
 * and crisp white ridge & eave fascia trim. Ridge runs along the local X axis.
 */
function buildGableRoof(
  geos: SharedGeometries,
  w: number,
  d: number,
  roofH: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
  trimMat: THREE.Material,
  baseY: number,
): THREE.Group {
  const g = new THREE.Group();
  const ox = 0.5;
  const oz = 0.58;
  const hz = d * 0.5 + oz;
  const slopeLen = Math.hypot(hz, roofH);
  const slopeAngle = Math.atan2(roofH, hz);

  // Solid triangular attic gable body
  const tri = new THREE.Shape();
  tri.moveTo(-d * 0.5, 0);
  tri.lineTo(d * 0.5, 0);
  tri.lineTo(0, roofH);
  tri.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false });
  gableGeo.translate(0, 0, -w * 0.5);
  gableGeo.rotateY(Math.PI * 0.5);
  const gableMesh = new THREE.Mesh(gableGeo, wallMat);
  gableMesh.position.y = baseY;
  gableMesh.castShadow = true;
  gableMesh.receiveShadow = true;
  g.add(gableMesh);

  // Two sloped roof planes with overhangs
  for (const side of [-1, 1] as const) {
    const slab = new THREE.Mesh(geos.unitBox, roofMat);
    slab.scale.set(w + ox * 2, 0.24, slopeLen + 0.12);
    slab.position.set(0, baseY + roofH * 0.5 + 0.08, side * hz * 0.5);
    slab.rotation.x = side * slopeAngle;
    slab.castShadow = true;
    slab.receiveShadow = true;
    g.add(slab);

    // Crisp white eave fascia trim
    const eave = makeBox(geos.unitBox, trimMat, w + ox * 2 + 0.08, 0.22, 0.14, 0, baseY - 0.04, side * hz, false, false);
    g.add(eave);
  }

  // Airtight ridge beam cap
  g.add(makeBox(geos.unitBox, trimMat, w + ox * 2 + 0.1, 0.22, 0.3, 0, baseY + roofH + 0.12, 0, false, false));
  return g;
}

/**
 * Style 1: L-Shaped California Ranch Home with attached garage, pitched roofs,
 * recessed front entry, warm night windows, and concrete driveway.
 */
function buildRanchHouse(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  id: number,
  x: number,
  z: number,
  rotY: number,
  rand: () => number,
): { halfW: number; halfD: number; localHalfW: number; localHalfD: number } {
  const mainW = 13.4 + rand() * 2.0;
  const mainD = 7.4 + rand() * 1.1;
  const mainH = 3.9 + rand() * 0.55;
  const roofH = 2.6 + rand() * 0.5;

  const garW = 6.0 + rand() * 0.8;
  const garD = 6.2 + rand() * 0.9;
  const garH = 3.4 + rand() * 0.3;
  const garSide = rand() > 0.5 ? 1 : -1;

  const wallMat = mats.stuccoPalette[Math.floor(rand() * mats.stuccoPalette.length)];
  const roofMat = rand() > 0.45 ? mats.roofTerracotta : mats.roofGreen;

  const g = new THREE.Group();
  const baseY = 0.22;

  // Main living wing sits slightly toward -Z; garage protrudes toward +Z
  const mainZ = -garD * 0.32;
  const garX = garSide * (mainW * 0.5 - garW * 0.5);
  const garZ = mainZ + mainD * 0.5 + garD * 0.5 - 0.6;

  // Foundation plinths
  g.add(makeBox(geos.unitBox, mats.foundation, mainW + 0.4, baseY + 0.08, mainD + 0.4, 0, (baseY - 0.04) * 0.5, mainZ, false, true));
  g.add(makeBox(geos.unitBox, mats.foundation, garW + 0.4, baseY + 0.08, garD + 0.4, garX, (baseY - 0.04) * 0.5, garZ, false, true));

  // Main house body + gable roof
  g.add(makeBox(geos.unitBox, wallMat, mainW, mainH, mainD, 0, baseY + mainH * 0.5, mainZ));
  const mainRoof = buildGableRoof(geos, mainW, mainD, roofH, wallMat, roofMat, mats.trimWhite, baseY + mainH);
  mainRoof.position.z = mainZ;
  g.add(mainRoof);

  // Attached garage body + perpendicular gable roof
  g.add(makeBox(geos.unitBox, wallMat, garW, garH, garD, garX, baseY + garH * 0.5, garZ));
  const garRoof = buildGableRoof(geos, garD + 0.8, garW, 2.0, wallMat, roofMat, mats.trimWhite, baseY + garH);
  garRoof.rotation.y = Math.PI * 0.5;
  garRoof.position.set(garX, 0, garZ - 0.35);
  g.add(garRoof);

  // Sectional white garage door with horizontal ribs
  const gDoorW = garW - 1.3;
  const gDoorH = 2.45;
  const gDoorZ = garZ + garD * 0.5 + 0.05;
  g.add(makeBox(geos.unitBox, mats.garageDoor, gDoorW, gDoorH, 0.14, garX, baseY + gDoorH * 0.5, gDoorZ, false, true));
  for (let r = 0; r < 4; r++) {
    g.add(
      makeBox(
        geos.unitBox,
        mats.garageRib,
        gDoorW - 0.2,
        0.07,
        0.18,
        garX,
        baseY + 0.45 + r * 0.55,
        gDoorZ + 0.02,
        false,
        false,
      ),
    );
  }

  // Concrete driveway apron in front of garage
  const driveLen = 4.6;
  g.add(
    makeBox(
      geos.unitBox,
      mats.driveway,
      garW - 0.3,
      0.06,
      driveLen,
      garX,
      0.02,
      garZ + garD * 0.5 + driveLen * 0.5,
      false,
      true,
    ),
  );

  // Recessed front entry porch & wooden door on the non-garage side of main wing
  const entryX = -garSide * (mainW * 0.24);
  const entryZ = mainZ + mainD * 0.5;
  g.add(makeBox(geos.unitBox, mats.patio, 3.6, 0.22, 2.1, entryX, 0.11, entryZ + 1.0, false, true));
  g.add(makeBox(geos.unitBox, mats.doorWood, 1.25, 2.25, 0.16, entryX, baseY + 1.12, entryZ + 0.04, false, false));
  g.add(makeBox(geos.unitBox, mats.trimWhite, 1.5, 2.42, 0.1, entryX, baseY + 1.2, entryZ + 0.01, false, false));
  // Small entry awning & post
  g.add(makeBox(geos.unitBox, roofMat, 3.8, 0.24, 2.0, entryX, baseY + 2.85, entryZ + 0.95, true, true));
  const post = new THREE.Mesh(geos.porchColumn, mats.trimWhite);
  post.scale.set(0.75, 2.65, 0.75);
  post.position.set(entryX - garSide * 1.5, baseY + 1.32, entryZ + 1.7);
  post.castShadow = true;
  g.add(post);

  // Recessed glowing windows on front, rear, and sides
  const winY = baseY + mainH * 0.54;
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '+z', entryX - garSide * 2.0, winY, mainD * 0.5 + mainZ, 1.7, 1.35);
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '-z', -mainW * 0.26, winY, mainD * 0.5 - mainZ, 2.1, 1.35);
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '-z', mainW * 0.24, winY, mainD * 0.5 - mainZ, 2.1, 1.35);
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '+x', mainZ, winY, mainW * 0.5, 1.8, 1.3);
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '-x', mainZ, winY, mainW * 0.5, 1.8, 1.3);

  // Chimney on the outer side of the main living wing
  const chimX = -garSide * (mainW * 0.5 + 0.32);
  const chimH = mainH + roofH + 0.8;
  g.add(makeBox(geos.unitBox, mats.chimneyBrick, 1.0, chimH, 1.3, chimX, baseY + chimH * 0.5, mainZ));

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  ctx.group.add(g);

  // Register two exact static physics boxes (main wing + garage wing)
  const [mwx, mwz] = rotateXZ(0, mainZ, rotY);
  const [mhx, mhz] = rotatedHalfExtents(mainW * 0.5, mainD * 0.5, rotY);
  ctx.physics.createStaticBox(`sub_ranch_${id}_main`, 'building', x + mwx, baseY + mainH * 0.5, z + mwz, mhx, mainH * 0.5 + 0.2, mhz);

  const [gwx, gwz] = rotateXZ(garX, garZ, rotY);
  const [ghx, ghz] = rotatedHalfExtents(garW * 0.5, garD * 0.5, rotY);
  ctx.physics.createStaticBox(`sub_ranch_${id}_gar`, 'building', x + gwx, baseY + garH * 0.5, z + gwz, ghx, garH * 0.5 + 0.2, ghz);

  const localHalfW = mainW * 0.5 + 0.8;
  const localHalfD = Math.max(Math.abs(mainZ - mainD * 0.5), Math.abs(garZ + garD * 0.5 + driveLen * 0.5)) + 0.6;
  const [rhw, rhd] = rotatedHalfExtents(localHalfW, localHalfD, rotY);
  return { halfW: rhw, halfD: rhd, localHalfW, localHalfD };
}

/**
 * Style 2: 2-Story Colonial Villa with front columned porch, upper balcony rail,
 * brick chimney, hip roof, glowing 2-story windows, and independent X-Ray occlusion fade.
 */
function buildColonialVilla(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  id: number,
  x: number,
  z: number,
  rotY: number,
  rand: () => number,
): { halfW: number; halfD: number; localHalfW: number; localHalfD: number } {
  const w = 12.2 + rand() * 2.2;
  const d = 9.4 + rand() * 1.5;
  const h = 7.4 + rand() * 1.0;
  const roofH = 3.2 + rand() * 0.6;
  const porchD = 2.6;
  const porchW = w * 0.78;
  const baseY = 0.28;

  // Clone per-villa materials so X-Ray occlusion fades ONLY this specific 2-story villa!
  const wallMat = mats.stuccoPalette[Math.floor(rand() * mats.stuccoPalette.length)].clone();
  const roofMat = (rand() > 0.42 ? mats.roofTerracotta : mats.roofGreen).clone();
  const trimMat = mats.trimWhite.clone();
  const winMat = mats.windowGlow.clone();
  const brickMat = mats.chimneyBrick.clone();
  ctx.emissiveMaterials.push(winMat);

  const g = new THREE.Group();
  const bodyZ = -porchD * 0.35;

  // Foundation plinth
  g.add(makeBox(geos.unitBox, mats.foundation, w + 0.5, baseY + 0.1, d + 0.5, 0, (baseY - 0.04) * 0.5, bodyZ, false, true));

  // Main 2-story villa volume
  g.add(makeBox(geos.unitBox, wallMat, w, h, d, 0, baseY + h * 0.5, bodyZ));

  // Mid-level horizontal belt trim & upper eave soffit
  g.add(makeBox(geos.unitBox, trimMat, w + 0.32, 0.24, d + 0.32, 0, baseY + h * 0.5, bodyZ, false, true));
  g.add(makeBox(geos.unitBox, trimMat, w + 1.0, 0.26, d + 1.0, 0, baseY + h, bodyZ, true, true));

  // Rectangular hip roof
  const roof = new THREE.Mesh(geos.hipRoof, roofMat);
  roof.scale.set((w + 1.15) / Math.SQRT2, roofH, (d + 1.15) / Math.SQRT2);
  roof.position.set(0, baseY + h + roofH * 0.5, bodyZ);
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Tall side brick chimney with stone cap
  const chimSide = rand() > 0.5 ? 1 : -1;
  const chimH = h + roofH + 1.25;
  const chimX = chimSide * (w * 0.5 + 0.35);
  g.add(makeBox(geos.unitBox, brickMat, 1.15, chimH, 1.5, chimX, baseY + chimH * 0.5, bodyZ - 0.6));
  g.add(makeBox(geos.unitBox, trimMat, 1.4, 0.22, 1.75, chimX, baseY + chimH + 0.1, bodyZ - 0.6, false, false));

  // Front columned porch (+Z side)
  const porchZ = bodyZ + d * 0.5 + porchD * 0.5;
  g.add(makeBox(geos.unitBox, mats.patio, porchW, 0.38, porchD, 0, 0.19, porchZ, false, true));
  // Front entry step
  g.add(makeBox(geos.unitBox, mats.patio, 2.8, 0.2, 0.9, 0, 0.1, porchZ + porchD * 0.5 + 0.45, false, true));
  // Stone walkway stub
  g.add(makeBox(geos.unitBox, mats.driveway, 2.2, 0.05, 3.2, 0, 0.02, porchZ + porchD * 0.5 + 2.4, false, true));

  // 4 crisp white porch columns
  const porchRoofY = baseY + h * 0.47;
  const colH = porchRoofY - 0.38;
  const colXs = [-porchW * 0.44, -porchW * 0.16, porchW * 0.16, porchW * 0.44];
  for (const cx of colXs) {
    const col = new THREE.Mesh(geos.porchColumn, trimMat);
    col.scale.set(1, colH, 1);
    col.position.set(cx, 0.38 + colH * 0.5, porchZ + porchD * 0.42);
    col.castShadow = true;
    g.add(col);
  }
  // Porch roof slab + subtle upper balcony railing
  g.add(makeBox(geos.unitBox, trimMat, porchW + 0.45, 0.26, porchD + 0.35, 0, porchRoofY + 0.1, porchZ));
  g.add(makeBox(geos.unitBox, roofMat, porchW + 0.35, 0.22, porchD + 0.2, 0, porchRoofY + 0.32, porchZ));
  g.add(makeBox(geos.unitBox, trimMat, porchW, 0.12, 0.12, 0, porchRoofY + 1.05, porchZ + porchD * 0.42, false, false));

  // Grand double-trimmed front door
  g.add(makeBox(geos.unitBox, mats.doorWood, 1.5, 2.45, 0.18, 0, baseY + 1.25, bodyZ + d * 0.5 + 0.05, false, false));
  g.add(makeBox(geos.unitBox, trimMat, 1.9, 2.65, 0.12, 0, baseY + 1.32, bodyZ + d * 0.5 + 0.02, false, false));

  // Symmetrical 2-story recessed windows on all 4 facades
  const y1 = baseY + h * 0.25;
  const y2 = baseY + h * 0.74;
  const frontOffsets = [-w * 0.32, w * 0.32];
  for (const u of frontOffsets) {
    addRecessedWindow(g, geos, trimMat, winMat, '+z', u, y1, d * 0.5 + bodyZ, 1.65, 1.55);
    addRecessedWindow(g, geos, trimMat, winMat, '+z', u, y2, d * 0.5 + bodyZ, 1.65, 1.5);
  }
  // Center upper balcony window
  addRecessedWindow(g, geos, trimMat, winMat, '+z', 0, y2, d * 0.5 + bodyZ, 1.8, 1.65);

  // Rear windows (3 across both stories)
  for (const u of [-w * 0.3, 0, w * 0.3]) {
    addRecessedWindow(g, geos, trimMat, winMat, '-z', u, y1, d * 0.5 - bodyZ, 1.65, 1.5);
    addRecessedWindow(g, geos, trimMat, winMat, '-z', u, y2, d * 0.5 - bodyZ, 1.65, 1.45);
  }
  // Side windows
  for (const sideFace of ['+x', '-x'] as const) {
    addRecessedWindow(g, geos, trimMat, winMat, sideFace, bodyZ - d * 0.22, y1, w * 0.5, 1.5, 1.45);
    addRecessedWindow(g, geos, trimMat, winMat, sideFace, bodyZ + d * 0.22, y1, w * 0.5, 1.5, 1.45);
    addRecessedWindow(g, geos, trimMat, winMat, sideFace, bodyZ - d * 0.22, y2, w * 0.5, 1.5, 1.45);
    addRecessedWindow(g, geos, trimMat, winMat, sideFace, bodyZ + d * 0.22, y2, w * 0.5, 1.5, 1.45);
  }

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  ctx.group.add(g);

  // Physics collider covering main body + front porch
  const totalD = d + porchD * 0.85;
  const colCenterLocalZ = bodyZ + porchD * 0.42;
  const [cwx, cwz] = rotateXZ(0, colCenterLocalZ, rotY);
  const [hx, hz] = rotatedHalfExtents(w * 0.5, totalD * 0.5, rotY);
  ctx.physics.createStaticBox(`sub_villa_${id}`, 'building', x + cwx, baseY + h * 0.5, z + cwz, hx, h * 0.5 + 0.3, hz);

  // Register tall 2-story villa for X-Ray camera occlusion fade
  const [occHx, occHz] = rotatedHalfExtents(w * 0.5 + 0.6, totalD * 0.5 + 0.6, rotY);
  ctx.addOccluder({
    minX: x + cwx - occHx,
    maxX: x + cwx + occHx,
    minY: 0,
    maxY: baseY + h + roofH,
    minZ: z + cwz - occHz,
    maxZ: z + cwz + occHz,
    materials: [wallMat, roofMat, trimMat, winMat, brickMat],
    opacity: 1.0,
  });

  const localHalfW = w * 0.5 + 0.9;
  const localHalfD = totalD * 0.5 + 1.5;
  const [rhw, rhd] = rotatedHalfExtents(localHalfW, localHalfD, rotY);
  return { halfW: rhw, halfD: rhd, localHalfW, localHalfD };
}

/**
 * Style 3: Cozy Pitched-Roof Cottage with projecting bay window, striped window awning,
 * warm stucco walls, brick chimney, and charming entry stoop.
 */
function buildCozyCottage(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  id: number,
  x: number,
  z: number,
  rotY: number,
  rand: () => number,
): { halfW: number; halfD: number; localHalfW: number; localHalfD: number } {
  const w = 9.0 + rand() * 1.6;
  const d = 8.0 + rand() * 1.4;
  const h = 3.75 + rand() * 0.5;
  const roofH = 3.0 + rand() * 0.55;
  const baseY = 0.22;

  const wallMat = mats.stuccoPalette[Math.floor(rand() * mats.stuccoPalette.length)];
  const roofMat = rand() > 0.5 ? mats.roofGreen : mats.roofTerracotta;
  const awningMat = mats.awnings[Math.floor(rand() * mats.awnings.length)];

  const g = new THREE.Group();

  // Foundation & cottage body
  g.add(makeBox(geos.unitBox, mats.foundation, w + 0.36, baseY + 0.08, d + 0.36, 0, (baseY - 0.04) * 0.5, 0, false, true));
  g.add(makeBox(geos.unitBox, wallMat, w, h, d, 0, baseY + h * 0.5, 0));

  // Steep cozy gable roof
  g.add(buildGableRoof(geos, w, d, roofH, wallMat, roofMat, mats.trimWhite, baseY + h));

  // Cute brick chimney piercing the rear slope
  const chimX = (rand() > 0.5 ? 1 : -1) * w * 0.26;
  const chimH = h + roofH + 0.55;
  g.add(makeBox(geos.unitBox, mats.chimneyBrick, 0.95, chimH, 0.95, chimX, baseY + chimH * 0.5, -d * 0.22));

  // Front stoop + timber door
  const doorX = -w * 0.22;
  g.add(makeBox(geos.unitBox, mats.patio, 2.4, 0.22, 1.6, doorX, 0.11, d * 0.5 + 0.75, false, true));
  g.add(makeBox(geos.unitBox, mats.doorWood, 1.15, 2.15, 0.16, doorX, baseY + 1.08, d * 0.5 + 0.04, false, false));
  g.add(makeBox(geos.unitBox, mats.trimWhite, 1.38, 2.32, 0.1, doorX, baseY + 1.16, d * 0.5 + 0.01, false, false));
  // Small pitched canopy over entry door
  g.add(makeBox(geos.unitBox, roofMat, 2.2, 0.18, 1.4, doorX, baseY + 2.65, d * 0.5 + 0.65));

  // Projecting bay window on the front-right + colorful awning
  const bayX = w * 0.22;
  const bayW = 2.6;
  const bayD = 0.85;
  g.add(makeBox(geos.unitBox, wallMat, bayW, h * 0.76, bayD, bayX, baseY + h * 0.38, d * 0.5 + bayD * 0.5));
  g.add(makeBox(geos.unitBox, awningMat, bayW + 0.3, 0.2, bayD + 0.55, bayX, baseY + h * 0.78, d * 0.5 + bayD * 0.65));
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '+z', bayX, baseY + h * 0.48, d * 0.5 + bayD, 1.85, 1.25);

  // Rear & side glowing windows
  const winY = baseY + h * 0.52;
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '-z', -w * 0.22, winY, d * 0.5, 1.65, 1.25);
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '-z', w * 0.22, winY, d * 0.5, 1.65, 1.25);
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '+x', 0, winY, w * 0.5, 1.75, 1.25);
  addRecessedWindow(g, geos, mats.windowFrame, mats.windowGlow, '-x', 0, winY, w * 0.5, 1.75, 1.25);

  // Small walkway pad in front
  g.add(makeBox(geos.unitBox, mats.driveway, 1.8, 0.05, 2.6, doorX, 0.02, d * 0.5 + 2.7, false, true));

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  ctx.group.add(g);

  const [hx, hz] = rotatedHalfExtents(w * 0.5, d * 0.5 + 0.25, rotY);
  ctx.physics.createStaticBox(`sub_cottage_${id}`, 'building', x, baseY + h * 0.5, z, hx, h * 0.5 + 0.2, hz);

  const localHalfW = w * 0.5 + 0.7;
  const localHalfD = d * 0.5 + 1.4;
  const [rhw, rhd] = rotatedHalfExtents(localHalfW, localHalfD, rotY);
  return { halfW: rhw, halfD: rhd, localHalfW, localHalfD };
}

/**
 * Builds a sunlit California/Miami backyard swimming pool with white patio border,
 * turquoise water, coping stones, sun lounger, and a smashable patio umbrella!
 */
function buildBackyardPool(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  x: number,
  z: number,
  rotY: number,
  rand: () => number,
): void {
  const g = new THREE.Group();
  const deckW = 7.4;
  const deckD = 5.2;
  const waterW = 5.4;
  const waterD = 3.2;

  // White patio surround
  g.add(makeBox(geos.unitBox, mats.patio, deckW, 0.08, deckD, 0, 0.03, 0, false, true));

  // Crisp raised white pool coping strips
  const copingT = 0.28;
  g.add(makeBox(geos.unitBox, mats.poolCoping, waterW + copingT * 2, 0.14, copingT, 0, 0.08, -(waterD * 0.5 + copingT * 0.5), false, true));
  g.add(makeBox(geos.unitBox, mats.poolCoping, waterW + copingT * 2, 0.14, copingT, 0, 0.08, waterD * 0.5 + copingT * 0.5, false, true));
  g.add(makeBox(geos.unitBox, mats.poolCoping, copingT, 0.14, waterD, -(waterW * 0.5 + copingT * 0.5), 0.08, 0, false, true));
  g.add(makeBox(geos.unitBox, mats.poolCoping, copingT, 0.14, waterD, waterW * 0.5 + copingT * 0.5, 0.08, 0, false, true));

  // Bright turquoise swimming pool water
  g.add(makeBox(geos.unitBox, mats.poolWater, waterW, 0.06, waterD, 0, 0.09, 0, false, true));

  // Minimalist white poolside sun lounger
  g.add(makeBox(geos.unitBox, mats.trimWhite, 0.72, 0.22, 1.85, -deckW * 0.38, 0.18, -deckD * 0.18, true, true));

  g.position.set(x, 0, z);
  g.rotation.y = rotY;
  ctx.group.add(g);

  // Destructible colorful patio umbrella on the corner of the pool deck!
  const [uxOff, uzOff] = rotateXZ(deckW * 0.36, -deckD * 0.32, rotY);
  const ux = x + uxOff;
  const uz = z + uzOff;
  const colorIdx = Math.floor(rand() * mats.umbrellaMats.length);
  const umb = new THREE.Group();
  const pole = new THREE.Mesh(geos.umbrellaPole, mats.metalPole);
  pole.position.y = 1.18;
  pole.castShadow = true;
  const canopy = new THREE.Mesh(geos.umbrellaCone, mats.umbrellaMats[colorIdx]);
  canopy.position.y = 2.38;
  canopy.castShadow = true;
  umb.add(pole, canopy);
  umb.position.set(ux, 0.06, uz);
  umb.rotation.z = (rand() - 0.5) * 0.14;
  ctx.addDestructible(umb, ux, uz, 0.9, mats.umbrellaColors[colorIdx]);
}

/** Multi-lobed sunlit suburban leafy tree. */
function createLeafyTree(
  mats: SharedMaterials,
  geos: SharedGeometries,
  x: number,
  z: number,
  scale: number,
  rand: () => number,
): THREE.Group {
  const g = new THREE.Group();
  const trunkH = 2.3 * scale;
  const trunk = new THREE.Mesh(geos.leafyTrunk, mats.trunkWood);
  trunk.scale.set(scale, trunkH, scale);
  trunk.position.y = trunkH * 0.5;
  trunk.castShadow = true;
  g.add(trunk);

  const foliageMats = [mats.foliageA, mats.foliageB, mats.foliageC];
  const primaryMat = foliageMats[Math.floor(rand() * foliageMats.length)];
  const accentMat = foliageMats[(Math.floor(rand() * foliageMats.length) + 1) % foliageMats.length];

  const lobes: Array<[number, number, number, number, number, number, THREE.Material]> = [
    [0, 3.35 * scale, 0, 2.35 * scale, 1.85 * scale, 2.35 * scale, primaryMat],
    [1.05 * scale, 3.85 * scale, 0.55 * scale, 1.55 * scale, 1.35 * scale, 1.55 * scale, accentMat],
    [-0.95 * scale, 3.55 * scale, -0.65 * scale, 1.5 * scale, 1.3 * scale, 1.5 * scale, primaryMat],
    [0.25 * scale, 4.35 * scale, -0.4 * scale, 1.25 * scale, 1.1 * scale, 1.25 * scale, accentMat],
  ];

  for (const [lx, ly, lz, sx, sy, sz, mat] of lobes) {
    const lobe = new THREE.Mesh(geos.leafyCrown, mat);
    lobe.position.set(lx, ly, lz);
    lobe.scale.set(sx, sy, sz);
    lobe.castShadow = true;
    g.add(lobe);
  }

  g.position.set(x, 0, z);
  g.rotation.y = rand() * Math.PI * 2;
  return g;
}

/** Graceful curved California palm tree with arched fronds. */
function createPalmTree(
  mats: SharedMaterials,
  geos: SharedGeometries,
  x: number,
  z: number,
  height: number,
  rand: () => number,
): THREE.Group {
  const g = new THREE.Group();
  const segCount = 3;
  const segH = height / segCount;
  let curX = 0;
  let curY = 0;

  for (let i = 0; i < segCount; i++) {
    const tilt = 0.06 + i * 0.055;
    const taper = 1 - i * 0.16;
    const seg = new THREE.Mesh(geos.palmSeg, mats.palmTrunk);
    seg.scale.set(taper, segH + 0.15, taper);
    seg.position.set(curX + Math.sin(tilt) * segH * 0.5, curY + Math.cos(tilt) * segH * 0.5, 0);
    seg.rotation.z = -tilt;
    seg.castShadow = true;
    g.add(seg);
    curX += Math.sin(tilt) * segH;
    curY += Math.cos(tilt) * segH;
  }

  const frondCount = 7;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2 + rand() * 0.2;
    const frond = new THREE.Mesh(geos.palmFrond, i % 2 === 0 ? mats.palmFrondA : mats.palmFrondB);
    frond.position.set(curX + Math.cos(angle) * 1.15, curY - 0.12, Math.sin(angle) * 1.15);
    frond.rotation.order = 'YXZ';
    frond.rotation.y = -angle;
    frond.rotation.z = -Math.PI * 0.43;
    frond.castShadow = true;
    g.add(frond);
  }

  g.position.set(x, 0, z);
  g.rotation.y = rand() * Math.PI * 2;
  return g;
}

/** Destructible white suburban mailbox with red flag. */
function addMailboxProp(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  x: number,
  z: number,
  rotY: number,
): void {
  const g = new THREE.Group();
  g.add(makeBox(geos.unitBox, mats.mailboxWhite, 0.14, 1.22, 0.14, 0, 0.61, 0));
  g.add(makeBox(geos.unitBox, mats.mailboxWhite, 0.34, 0.3, 0.6, 0, 1.28, 0.08));
  g.add(makeBox(geos.unitBox, mats.mailboxSlate, 0.3, 0.24, 0.06, 0, 1.28, 0.38, false, false));
  g.add(makeBox(geos.unitBox, mats.flagRed, 0.05, 0.26, 0.08, 0.2, 1.38, 0.14, false, false));
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;
  ctx.addDestructible(g, x, z, 0.72, 0xf8fafc);
}

/** Destructible red fire hydrant (bursts blue water particles on smash!). */
function addFireHydrantProp(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  x: number,
  z: number,
): void {
  const g = new THREE.Group();
  const body = new THREE.Mesh(geos.hydrantBody, mats.hydrantRed);
  body.position.y = 0.46;
  body.castShadow = true;
  const dome = new THREE.Mesh(geos.hydrantDome, mats.hydrantRed);
  dome.position.y = 0.92;
  dome.castShadow = true;
  const nozzle = makeBox(geos.unitBox, mats.hydrantCap, 0.68, 0.18, 0.18, 0, 0.66, 0, false, false);
  const topNut = makeBox(geos.unitBox, mats.hydrantCap, 0.16, 0.14, 0.16, 0, 1.15, 0, false, false);
  g.add(body, dome, nozzle, topNut);
  g.position.set(x, 0.02, z);
  ctx.addDestructible(g, x, z, 0.78, 0x38bdf8);
}

/** Destructible wooden picket fence section (3 posts + rails). */
function addPicketFenceProp(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  x: number,
  z: number,
  rotY: number,
): void {
  const g = new THREE.Group();
  const width = 2.0;
  for (let i = -2; i <= 2; i++) {
    g.add(makeBox(geos.unitBox, mats.picketWood, 0.16, 1.08, 0.08, i * 0.42, 0.54, 0));
  }
  g.add(makeBox(geos.unitBox, mats.picketWood, width, 0.1, 0.09, 0, 0.3, -0.04, false, false));
  g.add(makeBox(geos.unitBox, mats.picketWood, width, 0.1, 0.09, 0, 0.78, -0.04, false, false));
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;
  ctx.addDestructible(g, x, z, 0.85, 0xe7dcc6);
}

/** Destructible suburban curbside trash bin. */
function addTrashBinProp(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  x: number,
  z: number,
  isBlue: boolean,
  rotY: number,
): void {
  const g = new THREE.Group();
  const bodyMat = isBlue ? mats.trashBlue : mats.trashGreen;
  g.add(makeBox(geos.unitBox, bodyMat, 0.58, 0.96, 0.58, 0, 0.48, 0));
  g.add(makeBox(geos.unitBox, mats.trashLid, 0.64, 0.12, 0.64, 0, 1.0, 0));
  g.position.set(x, 0.02, z);
  g.rotation.y = rotY;
  ctx.addDestructible(g, x, z, 0.72, isBlue ? 0x3b82f6 : 0x22c55e);
}

/**
 * Builds the Suburbs Gas & Repair Canopy right beside `repair_suburbs` (-176, -48).
 * - Clean cantilevered overhead canopy at height y = 5.2 extending over the drive-through repair pad
 * - Illuminated emerald + warm-white fascia & downlights pushed to ctx.emissiveMaterials
 * - 4 corner support pillars placed safely outside BOTH the road (isPlotClear verified) and the
 *   central drive-through path & 10m repair radius
 * - Adjacent mini-mart kiosk + destructible fuel pumps & price sign
 */
function buildSuburbsGasAndRepairStation(
  ctx: DistrictBuildContext,
  mats: SharedMaterials,
  geos: SharedGeometries,
  placedBoxes: PlacedBox[],
): void {
  const repair = ctx.blueprint.repairStations.find((r) => r.id === 'repair_suburbs');
  const rx = repair ? repair.x : -176;
  const rz = repair ? repair.z : -48;

  const g = new THREE.Group();

  // Concrete service apron pad under the station & pull-in bay
  const apronMat = new THREE.MeshStandardMaterial({ color: 0xa6a8a2, roughness: 0.9 });
  const canopyWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55, flatShading: true });
  const pillarSteelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.45 });
  const emeraldAccentMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: new THREE.Color(0x10b981),
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const fasciaGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: new THREE.Color(0xffe699),
    emissiveIntensity: 0.5,
    roughness: 0.25,
  });
  const martGlassMat = new THREE.MeshStandardMaterial({
    color: 0x2d4a66,
    emissive: new THREE.Color(0xffda85),
    emissiveIntensity: 0.35,
    roughness: 0.2,
    metalness: 0.3,
  });
  ctx.emissiveMaterials.push(emeraldAccentMat, fasciaGlowMat, martGlassMat);

  // Apron slab
  g.add(makeBox(geos.unitBox, apronMat, 26, 0.06, 22, rx - 14.5, 0.015, rz, false, true));

  // Overhead canopy centered at (rx - 9.0, 5.2, rz) spanning X ∈ [rx - 18.5, rx + 0.5]
  // Underside at y = 4.98 cleanly clears tall vehicles AND the floating emerald repair beacon!
  const canopyX = rx - 9.0;
  const canopyY = 5.2;
  const canopyW = 19.0;
  const canopyD = 14.4;
  const canopyH = 0.44;

  // Main canopy deck
  g.add(makeBox(geos.unitBox, canopyWhiteMat, canopyW, canopyH, canopyD, canopyX, canopyY, rz, true, true));

  // Illuminated emerald fascia bands along all 4 perimeter edges
  g.add(makeBox(geos.unitBox, emeraldAccentMat, canopyW + 0.16, 0.22, 0.14, canopyX, canopyY + 0.12, rz + canopyD * 0.5 + 0.04, false, false));
  g.add(makeBox(geos.unitBox, emeraldAccentMat, canopyW + 0.16, 0.22, 0.14, canopyX, canopyY + 0.12, rz - canopyD * 0.5 - 0.04, false, false));
  g.add(makeBox(geos.unitBox, emeraldAccentMat, 0.14, 0.22, canopyD + 0.16, canopyX + canopyW * 0.5 + 0.04, canopyY + 0.12, rz, false, false));
  g.add(makeBox(geos.unitBox, emeraldAccentMat, 0.14, 0.22, canopyD + 0.16, canopyX - canopyW * 0.5 - 0.04, canopyY + 0.12, rz, false, false));

  // Warm illuminated lower fascia accent stripe
  g.add(makeBox(geos.unitBox, fasciaGlowMat, canopyW + 0.12, 0.12, 0.12, canopyX, canopyY - 0.12, rz + canopyD * 0.5 + 0.03, false, false));
  g.add(makeBox(geos.unitBox, fasciaGlowMat, canopyW + 0.12, 0.12, 0.12, canopyX, canopyY - 0.12, rz - canopyD * 0.5 - 0.03, false, false));
  g.add(makeBox(geos.unitBox, fasciaGlowMat, 0.12, 0.12, canopyD + 0.12, canopyX + canopyW * 0.5 + 0.03, canopyY - 0.12, rz, false, false));
  g.add(makeBox(geos.unitBox, fasciaGlowMat, 0.12, 0.12, canopyD + 0.12, canopyX - canopyW * 0.5 - 0.03, canopyY - 0.12, rz, false, false));

  // Recessed LED downlight panels on underside of canopy
  for (const dx of [-5.5, 0, 5.5]) {
    for (const dz of [-3.4, 3.4]) {
      g.add(makeBox(geos.unitBox, fasciaGlowMat, 2.2, 0.06, 1.1, canopyX + dx, canopyY - canopyH * 0.5 - 0.02, rz + dz, false, false));
    }
  }

  // 4 corner support pillars positioned safely outside the road AND the central drive-through path
  // Distance from repair pad (-176, -48) is >10.8m; distance from suburbs_north_connector road is >13m!
  const pillarCoords: Array<[number, number]> = [
    [rx - 17.4, rz - 6.1],
    [rx - 17.4, rz + 6.1],
    [rx - 9.2, rz - 6.1],
    [rx - 9.2, rz + 6.1],
  ];
  const pillarH = canopyY - canopyH * 0.5;
  pillarCoords.forEach(([px, pz], idx) => {
    if (!ctx.isPlotClear(px, pz, 0.9, 0.9)) return;
    g.add(makeBox(geos.unitBox, pillarSteelMat, 0.68, pillarH, 0.68, px, pillarH * 0.5, pz));
    // High-visibility protective bumper base
    g.add(makeBox(geos.unitBox, emeraldAccentMat, 0.88, 1.05, 0.88, px, 0.52, pz));
    ctx.physics.createStaticBox(`sub_gas_pillar_${idx}`, 'building', px, pillarH * 0.5, pz, 0.46, pillarH * 0.5, 0.46);
  });

  // Adjacent suburban gas & repair mini-mart kiosk west of the canopy
  const martX = rx - 24.5;
  const martZ = rz;
  const martW = 7.4;
  const martD = 12.4;
  const martH = 4.1;
  if (ctx.isPlotClear(martX, martZ, martW * 0.5 + 0.5, martD * 0.5 + 0.5)) {
    g.add(makeBox(geos.unitBox, mats.stuccoPalette[0], martW, martH, martD, martX, martH * 0.5, martZ));
    g.add(makeBox(geos.unitBox, canopyWhiteMat, martW + 0.5, 0.45, martD + 0.5, martX, martH + 0.22, martZ));
    g.add(makeBox(geos.unitBox, emeraldAccentMat, martW + 0.6, 0.24, martD + 0.6, martX, martH + 0.18, martZ, false, false));
    // Glowing storefront glass facing east toward the repair bay
    g.add(makeBox(geos.unitBox, martGlassMat, 0.14, 2.3, martD - 2.6, martX + martW * 0.5 + 0.04, 1.55, martZ, false, false));
    // Roof AC unit
    g.add(makeBox(geos.unitBox, mats.metalPole, 1.8, 0.75, 2.2, martX - 0.8, martH + 0.8, martZ - 2.0));
    ctx.physics.createStaticBox('sub_gas_mart', 'building', martX, martH * 0.5, martZ, martW * 0.5, martH * 0.5, martD * 0.5);
  }

  ctx.group.add(g);

  // Destructible retro fuel pumps beside the inner pillars (smashable!)
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.45, flatShading: true });
  for (const dz of [-3.1, 3.1]) {
    const px = rx - 13.3;
    const pz = rz + dz;
    if (ctx.isPlotClear(px, pz, 0.7, 0.7)) {
      const pump = new THREE.Group();
      pump.add(makeBox(geos.unitBox, canopyWhiteMat, 0.82, 1.55, 0.55, 0, 0.78, 0));
      pump.add(makeBox(geos.unitBox, pumpMat, 0.88, 0.34, 0.6, 0, 1.62, 0));
      pump.add(makeBox(geos.unitBox, martGlassMat, 0.55, 0.38, 0.6, 0, 1.12, 0, false, false));
      pump.position.set(px, 0.04, pz);
      ctx.addDestructible(pump, px, pz, 0.85, 0x10b981);
    }
  }

  // Reserve the entire gas & repair plaza so no houses, pools, or trees spawn inside it
  placedBoxes.push({
    minX: rx - 30,
    maxX: rx + 11,
    minZ: rz - 15,
    maxZ: rz + 15,
  });
}

/**
 * Builds the sunny California/Miami Suburbs quadrant (NW of the city, x ∈ [-295, -24], z ∈ [-295, 18]):
 * - 3 handcrafted house styles (L-shaped ranch + garage, 2-story colonial villa, cozy cottage)
 * - Backyard swimming pools with white patio borders & smashable umbrellas
 * - Trimmed dark-green hedges framing yards and narrow back-alleys
 * - Multi-lobed leafy trees & curved California palms
 * - Suburbs Gas & Repair Canopy with illuminated fascia near repair_suburbs (-176, -48)
 * - Destructible mailboxes, fire hydrants, picket fences, and trash bins
 */
export function buildSuburbsDistrict(ctx: DistrictBuildContext): void {
  const rand = createRng(48271);
  const mats = createSharedMaterials(ctx);
  const geos = createSharedGeometries();

  const placedBoxes: PlacedBox[] = [];
  const placedHouses: PlacedHouseRecord[] = [];

  const inSuburbsBounds = (x: number, z: number, hw: number, hd: number): boolean =>
    x - hw >= -295 && x + hw <= -24 && z - hd >= -295 && z + hd <= 18;

  const overlapsPlaced = (x: number, z: number, hw: number, hd: number, pad = 0): boolean => {
    const minX = x - hw - pad;
    const maxX = x + hw + pad;
    const minZ = z - hd - pad;
    const maxZ = z + hd + pad;
    for (const b of placedBoxes) {
      if (maxX > b.minX && minX < b.maxX && maxZ > b.minZ && minZ < b.maxZ) {
        return true;
      }
    }
    return false;
  };

  const canPlacePlot = (x: number, z: number, hw: number, hd: number, pad = 1.6): boolean => {
    if (!inSuburbsBounds(x, z, hw, hd)) return false;
    if (overlapsPlaced(x, z, hw, hd, pad)) return false;
    return ctx.isPlotClear(x, z, hw, hd);
  };

  // 1. Suburbs Gas & Repair Canopy near repair_suburbs (-176, -48)
  buildSuburbsGasAndRepairStation(ctx, mats, geos, placedBoxes);

  // 2. Curated organic neighborhood home clusters across all 8 pockets of the Suburbs quadrant
  // Rotations: 0 (+Z south), PI (-Z north), PI/2 (+X east), -PI/2 (-X west)
  const S = 0;
  const N = Math.PI;
  const E = Math.PI * 0.5;
  const W = -Math.PI * 0.5;

  const curatedLots: Array<{ x: number; z: number; rotY: number; style: HouseStyle }> = [
    // Pocket 1: NW Outer Crescent (north of suburbs_crescent, west of suburbs_north_connector)
    { x: -272, z: -198, rotY: S, style: 'cottage' },
    { x: -244, z: -214, rotY: S, style: 'ranch' },
    { x: -212, z: -222, rotY: S, style: 'villa' },
    { x: -178, z: -234, rotY: S, style: 'ranch' },
    { x: -264, z: -236, rotY: E, style: 'ranch' },
    { x: -232, z: -252, rotY: S, style: 'villa' },
    { x: -196, z: -266, rotY: S, style: 'cottage' },
    { x: -162, z: -270, rotY: E, style: 'villa' },
    { x: -226, z: -282, rotY: S, style: 'cottage' },
    { x: -176, z: -206, rotY: W, style: 'cottage' },

    // Pocket 2: NE Crescent (north of suburbs_crescent, east of suburbs_north_connector)
    { x: -108, z: -242, rotY: S, style: 'villa' },
    { x: -76, z: -228, rotY: S, style: 'ranch' },
    { x: -46, z: -216, rotY: W, style: 'cottage' },
    { x: -106, z: -276, rotY: W, style: 'ranch' },
    { x: -72, z: -268, rotY: S, style: 'villa' },
    { x: -42, z: -260, rotY: W, style: 'ranch' },
    { x: -42, z: -282, rotY: S, style: 'cottage' },

    // Pocket 3: West-Mid Strip (west of suburbs_alley_1, between crescent & south loop)
    { x: -274, z: -134, rotY: E, style: 'ranch' },
    { x: -270, z: -104, rotY: E, style: 'cottage' },
    { x: -276, z: -78, rotY: S, style: 'villa' },
    { x: -254, z: -148, rotY: N, style: 'cottage' },
    { x: -254, z: -84, rotY: W, style: 'cottage' },

    // Pocket 4: Central-West (between suburbs_alley_1 and suburbs_north_connector)
    { x: -206, z: -162, rotY: N, style: 'villa' },
    { x: -182, z: -168, rotY: E, style: 'ranch' },
    { x: -198, z: -128, rotY: W, style: 'ranch' },
    { x: -194, z: -96, rotY: E, style: 'cottage' },
    { x: -214, z: -78, rotY: W, style: 'villa' },
    { x: -218, z: -20, rotY: N, style: 'cottage' },

    // Pocket 5: Central-East Upper Triangle (between crescent, north connector & alley_2)
    { x: -130, z: -180, rotY: N, style: 'villa' },
    { x: -100, z: -172, rotY: N, style: 'ranch' },
    { x: -132, z: -144, rotY: W, style: 'cottage' },
    { x: -102, z: -144, rotY: S, style: 'cottage' },

    // Pocket 6: Central-East Lower-West (between north connector, alley_2, alley_3 & south loop)
    { x: -144, z: -88, rotY: W, style: 'ranch' },
    { x: -120, z: -84, rotY: E, style: 'villa' },
    { x: -146, z: -52, rotY: W, style: 'cottage' },
    { x: -120, z: -48, rotY: S, style: 'ranch' },
    { x: -144, z: -24, rotY: S, style: 'cottage' },

    // Pocket 7: East Pocket (east of alley_2 & alley_3, west of central_spine_north)
    { x: -74, z: -132, rotY: W, style: 'villa' },
    { x: -46, z: -132, rotY: E, style: 'cottage' },
    { x: -74, z: -96, rotY: W, style: 'ranch' },
    { x: -48, z: -94, rotY: S, style: 'cottage' },
    { x: -74, z: -60, rotY: S, style: 'ranch' },

    // Pocket 8: South Waterfront Strip (south of suburbs_south_loop, overlooking Harbor River)
    { x: -272, z: -12, rotY: N, style: 'ranch' },
    { x: -240, z: -4, rotY: N, style: 'cottage' },
    { x: -210, z: 4, rotY: N, style: 'villa' },
    { x: -138, z: 6, rotY: N, style: 'cottage' },
    { x: -106, z: 4, rotY: N, style: 'villa' },
    { x: -70, z: -26, rotY: N, style: 'ranch' },
    { x: -46, z: -46, rotY: W, style: 'villa' },
    { x: -46, z: -10, rotY: N, style: 'cottage' },
  ];

  const styleDims: Record<HouseStyle, [number, number]> = {
    ranch: [8.4, 7.6],
    villa: [7.8, 7.6],
    cottage: [5.8, 5.8],
  };

  let houseId = 0;
  const tryPlaceHouse = (cx: number, cz: number, rotY: number, style: HouseStyle): boolean => {
    const [baseHw, baseHd] = styleDims[style];
    const [hw, hd] = rotatedHalfExtents(baseHw, baseHd, rotY);

    // Small organic nudge search if a candidate clips a curved avenue
    const nudges: Array<[number, number]> = [
      [0, 0],
      [4, 0],
      [-4, 0],
      [0, 4],
      [0, -4],
      [5, 5],
      [-5, -5],
    ];
    for (const [nx, nz] of nudges) {
      const x = cx + nx;
      const z = cz + nz;
      if (!canPlacePlot(x, z, hw, hd, 1.8)) continue;

      let placedSize: { halfW: number; halfD: number; localHalfW: number; localHalfD: number };
      if (style === 'ranch') {
        placedSize = buildRanchHouse(ctx, mats, geos, houseId++, x, z, rotY, rand);
      } else if (style === 'villa') {
        placedSize = buildColonialVilla(ctx, mats, geos, houseId++, x, z, rotY, rand);
      } else {
        placedSize = buildCozyCottage(ctx, mats, geos, houseId++, x, z, rotY, rand);
      }

      placedBoxes.push({
        minX: x - placedSize.halfW,
        maxX: x + placedSize.halfW,
        minZ: z - placedSize.halfD,
        maxZ: z + placedSize.halfD,
      });
      placedHouses.push({
        x,
        z,
        localHalfW: placedSize.localHalfW,
        localHalfD: placedSize.localHalfD,
        rotY,
        style,
      });
      return true;
    }
    return false;
  };

  for (const lot of curatedLots) {
    const jx = (rand() - 0.5) * 3.6;
    const jz = (rand() - 0.5) * 3.6;
    tryPlaceHouse(lot.x + jx, lot.z + jz, lot.rotY, lot.style);
  }

  // Secondary organic infill for any remaining spacious suburban clearings (capped for airy yards)
  const cardinalRots = [S, N, E, W];
  const infillStyles: HouseStyle[] = ['cottage', 'ranch', 'cottage', 'villa'];
  for (let attempt = 0; attempt < 95 && placedHouses.length < 52; attempt++) {
    const x = -286 + rand() * 252;
    const z = -286 + rand() * 296;
    const rotY = cardinalRots[Math.floor(rand() * cardinalRots.length)];
    const style = infillStyles[Math.floor(rand() * infillStyles.length)];
    const [baseHw, baseHd] = styleDims[style];
    const [hw, hd] = rotatedHalfExtents(baseHw, baseHd, rotY);
    if (!canPlacePlot(x, z, hw, hd, 4.2)) continue;
    tryPlaceHouse(x, z, rotY, style);
  }

  // 3. Backyard Swimming Pools beside villas, ranches & select cottages
  let poolCount = 0;
  for (const h of placedHouses) {
    if (poolCount >= 20) break;
    const poolChance = h.style === 'villa' ? 0.85 : h.style === 'ranch' ? 0.65 : 0.35;
    if (rand() > poolChance) continue;

    // Prefer backyard (-Z in house local space) or side yard (+X / -X)
    const offsets: Array<[number, number, number]> = [
      [0, -(h.localHalfD + 4.4), h.rotY],
      [h.localHalfW + 4.8, -1.0, h.rotY + Math.PI * 0.5],
      [-(h.localHalfW + 4.8), -1.0, h.rotY + Math.PI * 0.5],
    ];
    for (const [lx, lz, pRot] of offsets) {
      const [ox, oz] = rotateXZ(lx, lz, h.rotY);
      const px = h.x + ox;
      const pz = h.z + oz;
      const [phw, phd] = rotatedHalfExtents(3.9, 2.8, pRot);
      if (!canPlacePlot(px, pz, phw, phd, 1.0)) continue;

      buildBackyardPool(ctx, mats, geos, px, pz, pRot, rand);
      placedBoxes.push({
        minX: px - phw,
        maxX: px + phw,
        minZ: pz - phd,
        maxZ: pz + phd,
      });
      poolCount++;
      break;
    }
  }

  // 4. Trimmed Dark-Green Hedges framing narrow back-alleys & residential yards
  const alleyIds = new Set(['suburbs_alley_1', 'suburbs_alley_2', 'suburbs_alley_3']);
  for (const road of ctx.blueprint.roads) {
    if (!alleyIds.has(road.id)) continue;
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 6) continue;
      const yaw = Math.atan2(dx, dz);
      const nx = -dz / segLen;
      const nz = dx / segLen;
      const steps = Math.max(2, Math.floor(segLen / 11));

      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const mx = a.x + dx * t;
        const mz = a.z + dz * t;

        for (const side of [-1, 1] as const) {
          const hx = mx + nx * side * 9.2;
          const hz = mz + nz * side * 9.2;
          const hedgeLen = 6.2 + rand() * 2.2;
          const checkR = hedgeLen * 0.36;
          if (!inSuburbsBounds(hx, hz, checkR, checkR)) continue;
          if (!ctx.isPlotClear(hx, hz, checkR, checkR)) continue;
          if (overlapsPlaced(hx, hz, 1.2, 1.2, 0.4)) continue;

          const hedge = makeBox(
            geos.unitBox,
            (s + (side > 0 ? 1 : 0)) % 2 === 0 ? mats.hedgeDark : mats.hedgeMid,
            1.25,
            1.35 + rand() * 0.25,
            hedgeLen,
            hx,
            0.68,
            hz,
          );
          hedge.rotation.y = yaw;
          ctx.group.add(hedge);
        }
      }

      // Pair of destructible trash bins near alley ends
      const binX = a.x + nx * 8.6;
      const binZ = a.z + nz * 8.6;
      if (inSuburbsBounds(binX, binZ, 0.8, 0.8) && ctx.isPlotClear(binX, binZ, 0.8, 0.8) && !overlapsPlaced(binX, binZ, 0.8, 0.8, 0.5)) {
        addTrashBinProp(ctx, mats, geos, binX, binZ, rand() > 0.5, yaw);
      }
    }
  }

  // Yard-framing hedges & destructible suburban props (mailboxes, picket fences, hydrants, trash bins)
  for (let idx = 0; idx < placedHouses.length; idx++) {
    const h = placedHouses[idx];

    // Trimmed yard hedge on side/back corner of yard
    if (rand() > 0.32) {
      const sideSign = rand() > 0.5 ? 1 : -1;
      const [ox, oz] = rotateXZ(sideSign * (h.localHalfW + 1.4), -h.localHalfD * 0.15, h.rotY);
      const hx = h.x + ox;
      const hz = h.z + oz;
      const hedgeL = 5.4 + rand() * 2.6;
      const [hhw, hhd] = rotatedHalfExtents(0.65, hedgeL * 0.5, h.rotY);
      if (inSuburbsBounds(hx, hz, hhw, hhd) && ctx.isPlotClear(hx, hz, hhw, hhd) && !overlapsPlaced(hx, hz, hhw, hhd, 0.3)) {
        const hedge = makeBox(
          geos.unitBox,
          idx % 2 === 0 ? mats.hedgeDark : mats.hedgeMid,
          1.2,
          1.2,
          hedgeL,
          hx,
          0.6,
          hz,
        );
        hedge.rotation.y = h.rotY;
        ctx.group.add(hedge);
      }
    }

    // Destructible white mailbox near front yard/driveway edge
    const [mbOx, mbOz] = rotateXZ(h.localHalfW * 0.55, h.localHalfD + 1.7, h.rotY);
    const mbX = h.x + mbOx;
    const mbZ = h.z + mbOz;
    if (inSuburbsBounds(mbX, mbZ, 0.8, 0.8) && ctx.isPlotClear(mbX, mbZ, 0.7, 0.7) && !overlapsPlaced(mbX, mbZ, 0.6, 0.6, 0.2)) {
      addMailboxProp(ctx, mats, geos, mbX, mbZ, h.rotY);
    }

    // Destructible wooden picket fence segments along front yard border
    if (rand() > 0.38) {
      const count = 2 + (rand() > 0.5 ? 1 : 0);
      for (let f = 0; f < count; f++) {
        const [fOx, fOz] = rotateXZ(-h.localHalfW * 0.65 + f * 2.15, h.localHalfD + 1.9, h.rotY);
        const fx = h.x + fOx;
        const fz = h.z + fOz;
        if (inSuburbsBounds(fx, fz, 1.0, 0.6) && ctx.isPlotClear(fx, fz, 0.9, 0.6) && !overlapsPlaced(fx, fz, 0.8, 0.5, 0.2)) {
          addPicketFenceProp(ctx, mats, geos, fx, fz, h.rotY);
        }
      }
    }

    // Occasional destructible trash bin beside house/garage
    if (rand() > 0.55) {
      const [tbOx, tbOz] = rotateXZ(-(h.localHalfW + 1.15), h.localHalfD * 0.45, h.rotY);
      const tbx = h.x + tbOx;
      const tbz = h.z + tbOz;
      if (inSuburbsBounds(tbx, tbz, 0.7, 0.7) && ctx.isPlotClear(tbx, tbz, 0.7, 0.7) && !overlapsPlaced(tbx, tbz, 0.5, 0.5, 0.2)) {
        addTrashBinProp(ctx, mats, geos, tbx, tbz, rand() > 0.5, h.rotY);
      }
    }

    // Red fire hydrant near select residential street corners
    if (idx % 4 === 1) {
      const [hyOx, hyOz] = rotateXZ(-(h.localHalfW + 1.6), h.localHalfD + 1.9, h.rotY);
      const hyx = h.x + hyOx;
      const hyz = h.z + hyOz;
      if (inSuburbsBounds(hyx, hyz, 0.8, 0.8) && ctx.isPlotClear(hyx, hyz, 0.7, 0.7) && !overlapsPlaced(hyx, hyz, 0.6, 0.6, 0.3)) {
        addFireHydrantProp(ctx, mats, geos, hyx, hyz);
      }
    }
  }

  // 5. Lush Organic Greenery: Multi-lobed leafy trees & California palm trees
  const treePositions: Array<[number, number]> = [];
  const tryPlaceTree = (tx: number, tz: number, preferPalm: boolean): boolean => {
    if (!inSuburbsBounds(tx, tz, 1.8, 1.8)) return false;
    if (!ctx.isPlotClear(tx, tz, 1.6, 1.6)) return false;
    if (overlapsPlaced(tx, tz, 1.8, 1.8, 0.8)) return false;
    for (const [ex, ez] of treePositions) {
      if (Math.hypot(tx - ex, tz - ez) < 5.6) return false;
    }

    const tree = preferPalm
      ? createPalmTree(mats, geos, tx, tz, 6.8 + rand() * 2.8, rand)
      : createLeafyTree(mats, geos, tx, tz, 0.9 + rand() * 0.48, rand);
    ctx.group.add(tree);
    treePositions.push([tx, tz]);
    return true;
  };

  // Yard trees tucked warmly near every suburban home
  for (const h of placedHouses) {
    const yardSpots: Array<[number, number]> = [
      [h.localHalfW + 2.8, h.localHalfD * 0.35],
      [-(h.localHalfW + 2.8), -h.localHalfD * 0.45],
      [h.localHalfW * 0.65, -(h.localHalfD + 3.0)],
    ];
    let added = 0;
    for (const [lx, lz] of yardSpots) {
      if (added >= 2) break;
      const [ox, oz] = rotateXZ(lx + (rand() - 0.5) * 1.6, lz + (rand() - 0.5) * 1.6, h.rotY);
      const isPalm = h.z > -45 ? rand() > 0.32 : rand() > 0.58;
      if (tryPlaceTree(h.x + ox, h.z + oz, isPalm)) {
        added++;
      }
    }
  }

  // Organic scatter of additional leafy groves & sunny California palms across greenbelts & riverfront
  for (let i = 0; i < 190 && treePositions.length < 135; i++) {
    const tx = -291 + rand() * 263;
    const tz = -291 + rand() * 305;
    // More palms along the sunny southern riverfront and outer avenues!
    const preferPalm = tz > -35 ? rand() > 0.25 : rand() > 0.62;
    tryPlaceTree(tx, tz, preferPalm);
  }
}
