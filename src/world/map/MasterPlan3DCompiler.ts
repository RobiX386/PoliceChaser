import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { EventBus } from '../../core/EventBus';
import type { CityTexturePack } from '../../rendering/ProceduralTextures';
import type { CityBlueprint, Vec3 } from './CityBlueprint';
import type {
  DestructibleProp,
  ObstacleAvoidanceSample,
  OccluderBuilding,
  OpenWorldCity,
  SoftObstacleHit,
} from './OrganicCityBuilder';
import {
  HIGHWAY_ELEVATION,
  HIGHWAY_RAMPS,
  MASTER_CITY_2D,
  type MasterBuilding2D,
  type MasterCity2DData,
  type MasterProp2D,
} from './MasterPlanAdapter';
import { createBakedCityGroundTiles } from './BakedGroundTexture';
import { buildSculptedBodyGeometry } from '../../entities/VehicleFactory';

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !hex.startsWith('#')) return fallback;
  const parsed = Number.parseInt(hex.slice(1), 16);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Counter-clockwise upward-facing (+Y) 3D ribbon mesh along any curved/elevated polyline.
 */
function buildRibbonGeo(points: Vec3[], width: number, closed = false, uvScale = 16): THREE.BufferGeometry {
  const pts = closed ? [...points, points[0]] : points;
  const n = pts.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let accum = 0;
  const halfW = width * 0.5;

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (i > 0) accum += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const rx = -tz;
    const rz = tx;

    positions.push(p.x - rx * halfW, p.y, p.z - rz * halfW);
    positions.push(p.x + rx * halfW, p.y, p.z + rz * halfW);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, accum / uvScale, 1, accum / uvScale);

    if (i < n - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2);
      indices.push(base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Extrudes a 2D [x, z] polygon upward to height `h` cleanly in world XZ space
 * with proper architectural UV scaling (~1 repeat per 14m) so facades NEVER hyper-tile!
 */
function createExtrudedPolygonGeo(
  points: [number, number][],
  height: number,
  uvMetersPerTile = 14,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], -points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], -points[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);

  // Normalize ExtrudeGeometry's raw world-meter UVs into architectural tile units
  const uv = geo.getAttribute('uv');
  if (uv) {
    const inv = 1 / uvMetersPerTile;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * inv, uv.getY(i) * inv);
    }
    uv.needsUpdate = true;
  }
  return geo;
}

/**
 * Analytically subtracts excluded 1D intervals [c0, c1] from [0, totalLen] so walls/curbs
 * terminate to the exact millimeter at ramp openings & bridge sides (zero gaps, zero road overlap!).
 */
export function subtractWallIntervals(
  totalLen: number,
  cutouts: Array<[number, number]>,
  minSpan = 0.25,
): Array<[number, number]> {
  let spans: Array<[number, number]> = [[0, totalLen]];
  for (const [raw0, raw1] of cutouts) {
    const c0 = Math.max(0, Math.min(totalLen, raw0));
    const c1 = Math.max(0, Math.min(totalLen, raw1));
    if (c1 <= c0) continue;
    const next: Array<[number, number]> = [];
    for (const [a, b] of spans) {
      if (c1 <= a || c0 >= b) {
        next.push([a, b]);
      } else {
        if (c0 - a >= minSpan) next.push([a, c0]);
        if (b - c1 >= minSpan) next.push([c1, b]);
      }
    }
    spans = next;
  }
  return spans;
}

/**
 * Normalizes a geometry so `mergeGeometries` never complains about mismatched attributes/indices.
 */
function prepForMerge(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (!g.getAttribute('uv')) {
    const count = g.getAttribute('position').count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

/**
 * Normalizes, transforms & stamps uniform vertex color onto a geometry so dozens of
 * tinted houses, awnings, or roofs merge into a SINGLE static draw call!
 */
function prepTintedStaticGeo(
  raw: THREE.BufferGeometry,
  color: THREE.Color,
  x: number,
  y: number,
  z: number,
  rotY = 0,
  rotX = 0,
  rotZ = 0,
): THREE.BufferGeometry {
  const g = prepForMerge(raw);
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ)),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  const count = g.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  raw.dispose();
  return g;
}

function buildStreetlampPoleGeo(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.09, 0.14, 4.9, 8);
  pole.translate(0, 2.45, 0);
  const arm = new THREE.BoxGeometry(0.1, 0.1, 0.95);
  arm.translate(0, 4.82, 0.42);
  const parts = [prepForMerge(pole), prepForMerge(arm)];
  pole.dispose();
  arm.dispose();
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildFireHydrantGeo(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.24, 0.29, 0.88, 10);
  body.translate(0, 0.44, 0);
  const dome = new THREE.SphereGeometry(0.24, 10, 6);
  dome.translate(0, 0.88, 0);
  const nozzle = new THREE.CylinderGeometry(0.09, 0.09, 0.62, 6);
  nozzle.rotateZ(Math.PI / 2);
  nozzle.translate(0, 0.62, 0);
  const parts = [prepForMerge(body), prepForMerge(dome), prepForMerge(nozzle)];
  body.dispose();
  dome.dispose();
  nozzle.dispose();
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Lush organic multi-lobe tree crown (Smash Cops Heat painterly rounded foliage, zero Minecraft blocks!).
 */
function buildOrganicTreeCanopyGeo(): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number, number, number]> = [
    [0, 0.08, 0, 0.92, 0.78, 0.92],
    [0.42, -0.08, 0.28, 0.64, 0.58, 0.64],
    [-0.44, -0.05, 0.22, 0.62, 0.56, 0.62],
    [0.18, -0.1, -0.45, 0.62, 0.54, 0.62],
    [-0.22, 0.28, -0.18, 0.66, 0.58, 0.66],
  ];
  const parts = lobes.map(([x, y, z, sx, sy, sz]) => {
    const s = new THREE.SphereGeometry(1, 14, 10);
    s.scale(sx, sy, sz);
    s.translate(x, y, z);
    return prepForMerge(s);
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Arched 7-frond California palm crown — replaces flat low-poly green cones!
 */
function buildPalmCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const frondCount = 7;
  for (let i = 0; i < frondCount; i++) {
    const angle = (i / frondCount) * Math.PI * 2;
    const plane = new THREE.PlaneGeometry(0.95, 3.1, 2, 5);
    const pos = plane.getAttribute('position');
    for (let v = 0; v < pos.count; v++) {
      const px = pos.getX(v);
      const py = pos.getY(v) + 1.55; // 0 at base -> 3.1 at tip
      const t = py / 3.1;
      // Taper width toward base and pointed tip
      const widthScale = Math.sin(Math.pow(t, 0.7) * Math.PI);
      const archY = Math.sin(t * Math.PI * 0.85) * 0.65 - t * t * 1.15;
      const centerCrease = -Math.abs(px) * 0.22;
      pos.setXYZ(v, px * widthScale, archY + centerCrease, py);
    }
    plane.computeVertexNormals();
    plane.rotateY(angle);
    parts.push(prepForMerge(plane));
  }
  const hub = new THREE.SphereGeometry(0.36, 8, 6);
  hub.translate(0, -0.12, 0);
  parts.push(prepForMerge(hub));

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Smooth multi-tier organic Mediterranean cypress silhouette.
 */
function buildCypressGeo(): THREE.BufferGeometry {
  const tiers: Array<[number, number, number]> = [
    [1.35, 1.0, 1.5],
    [2.65, 0.88, 1.55],
    [3.85, 0.64, 1.35],
    [4.75, 0.36, 0.95],
  ];
  const parts = tiers.map(([y, rx, ry]) => {
    const s = new THREE.SphereGeometry(1, 12, 8);
    s.scale(rx, ry, rx);
    s.translate(0, y, 0);
    return prepForMerge(s);
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

/**
 * Soft organic multi-clump garden shrub.
 */
function buildOrganicBushGeo(): THREE.BufferGeometry {
  const clumps: Array<[number, number, number, number]> = [
    [0, 0.1, 0, 0.82],
    [0.42, -0.05, 0.25, 0.58],
    [-0.4, -0.04, -0.22, 0.62],
  ];
  const parts = clumps.map(([x, y, z, r]) => {
    const s = new THREE.SphereGeometry(r, 12, 8);
    s.scale(1, 0.78, 1);
    s.translate(x, y, z);
    return prepForMerge(s);
  });
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function createHelipadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 10;
  ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(128, 128, 108, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 120px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('H', 128, 134);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createHighwaySignTexture(label: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#15803d';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 44px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label || 'BAYVIEW EXPRESSWAY', 256, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Compiles the approved 2,984-element 2D Master Plan (`master-city-2d.json`)
 * directly 1:1 into a high-craft, 60 FPS Three.js + Rapier3D Open-World City.
 */
export function buildMasterPlan3DCity(
  blueprint: CityBlueprint,
  textures: CityTexturePack,
  physics: PhysicsWorld,
  events: EventBus,
  master: MasterCity2DData = MASTER_CITY_2D,
  groundTileResolution = 2048,
): OpenWorldCity {
  const group = new THREE.Group();
  const destructibles: DestructibleProp[] = [];
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const occluders: OccluderBuilding[] = [];
  const repairBeacons: THREE.Object3D[] = [];

  // === 1. UNIFIED 4096x4096 BAKED GROUND & ROAD ATLAS (ZERO Z-FIGHTING, 100% SEAMLESS INTERSECTIONS!) ===
  // Outer grass skirt beyond 560m city bounds (textured with seamless California lawn)
  const outerGrassTex = textures.grass.clone();
  outerGrassTex.repeat.set(36, 36);
  outerGrassTex.needsUpdate = true;
  const outerGrass = new THREE.Mesh(
    new THREE.PlaneGeometry(master.worldHalf * 2 + 280, master.worldHalf * 2 + 280),
    new THREE.MeshStandardMaterial({ map: outerGrassTex, roughness: 0.96 }),
  );
  outerGrass.rotation.x = -Math.PI / 2;
  outerGrass.position.y = -0.04;
  outerGrass.receiveShadow = true;
  group.add(outerGrass);

  // Seamless 2x2 ground atlas (1024px/tile on mobile LOW = 16MB VRAM, 2048px/tile on laptop/desktop = 64MB VRAM!)
  const bakedTiles = createBakedCityGroundTiles(master, blueprint, groundTileResolution);
  for (const tile of bakedTiles) {
    tile.texture.anisotropy = 8;
    const tileMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(tile.size, tile.size),
      new THREE.MeshStandardMaterial({ map: tile.texture, roughness: 0.9 }),
    );
    tileMesh.rotation.x = -Math.PI / 2;
    tileMesh.position.set(tile.cx, 0.0, tile.cz);
    tileMesh.receiveShadow = true;
    group.add(tileMesh);
  }

  // Shimmering 3D Harbor Canal water ribbon with animated sunlit wave caustics!
  const waterMat = new THREE.MeshStandardMaterial({
    map: textures.water,
    color: 0xdaf6ff,
    emissive: 0x0b435f,
    emissiveIntensity: 0.24,
    roughness: 0.16,
    metalness: 0.34,
  });
  const waterMesh = new THREE.Mesh(
    buildRibbonGeo(
      blueprint.riverPoints.map((p) => ({ x: p.x, y: 0.025, z: p.z })),
      blueprint.riverWidth,
      false,
      24,
    ),
    waterMat,
  );
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Riverbank continuous concrete curb barriers — smooth vertex-averaged offset polyline clipped flush into every bridge rail!
  const curbMat = new THREE.MeshStandardMaterial({ map: textures.sidewalk, color: 0xd6d1c4, roughness: 0.84 });
  const riverCurbOffset = blueprint.riverWidth * 0.5 + 1.1;
  const rPts = blueprint.riverPoints;

  const isBlockedCurbPt = (px: number, pz: number): boolean => {
    // Stay clear of the Elevated Highway retaining wall footprint (inner face sits at ±246m)
    if (Math.abs(px) > 246.2 || Math.abs(pz) > 246.2) return true;
    for (const br of blueprint.bridges) {
      const bdx = br.end.x - br.start.x;
      const bdz = br.end.z - br.start.z;
      const bLenSq = bdx * bdx + bdz * bdz;
      if (bLenSq < 1) continue;
      const t = ((px - br.start.x) * bdx + (pz - br.start.z) * bdz) / bLenSq;
      if (t < 0.02 || t > 0.98) continue;
      const projX = br.start.x + bdx * t;
      const projZ = br.start.z + bdz * t;
      const perpDist = Math.hypot(px - projX, pz - projZ);
      // Clip right at the bridge's side railing centerline (halfW + 0.32m) — 0mm gap & 0mm road overlap!
      if (perpDist < br.width * 0.5 + 0.32) return true;
    }
    return false;
  };

  for (const side of [-1, 1]) {
    // Build continuous vertex-averaged riverbank polyline (zero V-gaps on outer curves!)
    const bankPts = rPts.map((p, idx) => {
      const prev = rPts[Math.max(0, idx - 1)];
      const next = rPts[Math.min(rPts.length - 1, idx + 1)];
      const tdx = next.x - prev.x;
      const tdz = next.z - prev.z;
      const tLen = Math.hypot(tdx, tdz) || 1;
      const nx = -tdz / tLen;
      const nz = tdx / tLen;
      return { x: p.x + nx * side * riverCurbOffset, z: p.z + nz * side * riverCurbOffset };
    });

    for (let i = 0; i < bankPts.length - 1; i++) {
      const a = bankPts[i];
      const b = bankPts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.4) continue;
      const ux = dx / segLen;
      const uz = dz / segLen;
      const yaw = Math.atan2(dx, dz);

      const cutouts: Array<[number, number]> = [];
      const numSamples = Math.max(4, Math.ceil(segLen / 0.25));
      let cutOpen: number | null = null;
      for (let k = 0; k <= numSamples; k++) {
        const d = (k / numSamples) * segLen;
        const blocked = isBlockedCurbPt(a.x + ux * d, a.z + uz * d);
        if (blocked && cutOpen === null) {
          cutOpen = d;
        } else if (!blocked && cutOpen !== null) {
          cutouts.push([cutOpen, d]);
          cutOpen = null;
        }
      }
      if (cutOpen !== null) cutouts.push([cutOpen, segLen]);

      const spans = subtractWallIntervals(segLen, cutouts, 0.15);
      for (let spIdx = 0; spIdx < spans.length; spIdx++) {
        const [d0, d1] = spans[spIdx];
        const spanLen = d1 - d0;
        const dMid = (d0 + d1) * 0.5;
        const bx = a.x + ux * dMid;
        const bz = a.z + uz * dMid;

        // Extend slightly into adjacent miter/bridge railing (+0.32m) for an airtight seal!
        const curb = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.78, spanLen + 0.32), curbMat);
        curb.position.set(bx, 0.39, bz);
        curb.rotation.y = yaw;
        curb.castShadow = true;
        curb.receiveShadow = true;
        group.add(curb);

        const rb = physics.rapier.RigidBodyDesc.fixed()
          .setTranslation(bx, 3.6, bz)
          .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
        const body = physics.world.createRigidBody(rb);
        // Full-height 7.2m invisible river safety barrier (+0.2m seam overlap) so high-speed jumps NEVER enter the canal!
        const col = physics.world.createCollider(
          physics.rapier.ColliderDesc.cuboid(0.68, 3.6, spanLen * 0.5 + 0.2),
          body,
        );
        physics.registerTag(col.handle, { kind: 'building', id: `m_river_wall_${i}_${side}_${spIdx}` });
      }
    }
  }

  const allDistricts = Object.values(master.districts);
  const poolBorderMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7 });
  const vergeMat = new THREE.MeshStandardMaterial({ map: textures.grass, roughness: 0.94 });

  // Roundabout manicured raised green island
  const rb = master.roundabout;
  const islandCurb = new THREE.Mesh(
    new THREE.CylinderGeometry(rb.islandRadius + 1.0, rb.islandRadius + 1.2, 0.34, 28),
    curbMat,
  );
  islandCurb.position.set(rb.x, 0.17, rb.z);
  islandCurb.receiveShadow = true;
  group.add(islandCurb);
  const islandLawn = new THREE.Mesh(
    new THREE.CylinderGeometry(rb.islandRadius, rb.islandRadius, 0.4, 28),
    vergeMat,
  );
  islandLawn.position.set(rb.x, 0.2, rb.z);
  islandLawn.receiveShadow = true;
  group.add(islandLawn);

  // === 2. ALL 3 ELEVATED HARBOR BRIDGES (Cleanly rising out of the baked roads!) ===
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.38, metalness: 0.62 });
  const pierMat = new THREE.MeshStandardMaterial({ map: textures.rooftopConcrete, color: 0xb8bec4, roughness: 0.84 });
  const portalMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.34, metalness: 0.45 });
  const bridgeUrbanMat = new THREE.MeshStandardMaterial({ map: textures.roadStraight, roughness: 0.88 });
  const bridgeHighwayMat = new THREE.MeshStandardMaterial({ map: textures.roadHighway, roughness: 0.85 });

  for (const br of blueprint.bridges) {
    const road = blueprint.roads.find((r) => r.id === br.roadId);
    if (!road) continue;

    // 3D arched road deck ribbon rising seamlessly from y=0.015 up over the blue canal!
    const lifted = road.points.map((p) => ({ x: p.x, y: p.y + 0.018, z: p.z }));
    const deckMesh = new THREE.Mesh(
      buildRibbonGeo(lifted, road.width, false, 16),
      br.id === 'bridge_south_highway' ? bridgeHighwayMat : bridgeUrbanMat,
    );
    deckMesh.receiveShadow = true;
    group.add(deckMesh);

    const dx = br.end.x - br.start.x;
    const dz = br.end.z - br.start.z;
    const totalLen = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const nx = -dz / totalLen;
    const nz = dx / totalLen;

    for (const frac of [0.32, 0.5, 0.68]) {
      const px = br.start.x + dx * frac;
      const pz = br.start.z + dz * frac;
      for (const side of [-0.36, 0.36]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.3, br.deckHeight + 1.2, 1.5), pierMat);
        pier.position.set(px + nx * br.width * side, (br.deckHeight - 1.2) * 0.5, pz + nz * br.width * side);
        pier.castShadow = true;
        group.add(pier);
      }
    }

    const segCount = road.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const frac = (i + 0.5) / segCount;
      const a = road.points[i];
      const b = road.points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const slopePitch = -Math.atan2(b.y - a.y, segLen);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const mz = (a.z + b.z) * 0.5;

      if (my > 0.35) {
        const slab = new THREE.Mesh(new THREE.BoxGeometry(br.width + 0.6, 0.55, segLen + 0.3), pierMat);
        slab.position.set(mx, my - 0.28, mz);
        slab.rotation.set(0, yaw, 0);
        slab.rotateX(slopePitch);
        slab.castShadow = true;
        group.add(slab);
      }

      if (br.id === 'bridge_south_highway' || (frac >= 0.08 && frac <= 0.92)) {
        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.48, 1.05, segLen + 0.15), steelMat);
          rail.position.set(mx + nx * side * (br.width * 0.5 + 0.32), my + 0.52, mz + nz * side * (br.width * 0.5 + 0.32));
          rail.rotation.set(0, yaw, 0);
          rail.rotateX(slopePitch);
          rail.castShadow = true;
          group.add(rail);
        }
      }
    }

    const midX = (br.start.x + br.end.x) * 0.5;
    const midZ = (br.start.z + br.end.z) * 0.5;
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(0.95, 6.8, 1.2), portalMat);
      tower.position.set(
        midX + nx * side * (br.width * 0.5 + 0.45),
        br.deckHeight + 3.4,
        midZ + nz * side * (br.width * 0.5 + 0.45),
      );
      tower.rotation.y = yaw;
      tower.castShadow = true;
      group.add(tower);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(br.width + 1.5, 0.8, 0.95), portalMat);
    crossBeam.position.set(midX, br.deckHeight + 6.6, midZ);
    crossBeam.rotation.y = yaw;
    crossBeam.castShadow = true;
    group.add(crossBeam);

    const railColHalfH = br.id === 'bridge_south_highway' ? 5.0 : 4.2;
    const railColHalfLen = br.id === 'bridge_south_highway' ? totalLen * 0.5 : totalLen * 0.42;
    for (const side of [-1, 1]) {
      const rx = midX + nx * side * (br.width * 0.5 + 0.35);
      const rz = midZ + nz * side * (br.width * 0.5 + 0.35);
      const bodyDesc = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(rx, railColHalfH, rz)
        .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
      const body = physics.world.createRigidBody(bodyDesc);
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(0.4, railColHalfH, railColHalfLen),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: `m_${br.id}_rail_${side}` });
    }
  }

  // === 3. ELEVATED PERIMETER HIGHWAY VIADUCT (y = 5.4m), SEALED RETAINING WALL & 5 SEAMLESS RAMPS ===
  const hwRoad = blueprint.roads.find((r) => r.id === 'hw_ring');
  const hwBarrierMat = new THREE.MeshStandardMaterial({ color: 0xd6d9de, roughness: 0.72 });
  const hwWallMat = new THREE.MeshStandardMaterial({
    map: textures.rooftopConcrete,
    color: 0xaeb5bc,
    roughness: 0.84,
  });
  const hwTrimMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.35 });
  const hwJunctionMat = new THREE.MeshStandardMaterial({ map: textures.asphaltPlain, color: 0x868c92, roughness: 0.86 });

  if (hwRoad && hwRoad.points.length >= 2) {
    // Top 4-lane elevated expressway deck ribbon
    const hwDeckMesh = new THREE.Mesh(
      buildRibbonGeo(
        hwRoad.points.map((p) => ({ x: p.x, y: p.y + 0.02, z: p.z })),
        hwRoad.width,
        false,
        16,
      ),
      bridgeHighwayMat,
    );
    hwDeckMesh.receiveShadow = true;
    group.add(hwDeckMesh);

    const hwInnerOff = hwRoad.width * 0.5 + 0.35;
    const hwOuterOff = -(hwRoad.width * 0.5 + 0.35);
    let hwColIdx = 0;

    for (let i = 0; i < hwRoad.points.length - 1; i++) {
      const pA = hwRoad.points[i];
      const pB = hwRoad.points[i + 1];
      const totalSegLen = Math.hypot(pB.x - pA.x, pB.z - pA.z);
      if (totalSegLen < 0.5) continue;

      const dx = (pB.x - pA.x) / totalSegLen;
      const dz = (pB.z - pA.z) / totalSegLen;
      const yaw = Math.atan2(dx, dz);
      // For clockwise hw_ring, (-dz, dx) always points INWARD toward the city center!
      const inNx = -dz;
      const inNz = dx;
      const isEndEdge = i === 0 || i === hwRoad.points.length - 2;
      const miterPad = isEndEdge ? 0 : 0.34;

      // 1. Solid concrete viaduct embankment + fascia + outer barrier (continuous along full ring segment)
      const subSteps = Math.max(1, Math.ceil(totalSegLen / 24));
      const subLen = totalSegLen / subSteps;
      for (let s = 0; s < subSteps; s++) {
        const tMid = (s + 0.5) / subSteps;
        const mx = pA.x + (pB.x - pA.x) * tMid;
        const mz = pA.z + (pB.z - pA.z) * tMid;
        const pad = s === 0 && i === 0 ? 0 : s === subSteps - 1 && i === hwRoad.points.length - 2 ? 0 : 0.36;

        const baseH = HIGHWAY_ELEVATION - 0.06;
        const baseSlab = new THREE.Mesh(
          new THREE.BoxGeometry(hwRoad.width + 0.5, baseH, subLen + pad),
          hwWallMat,
        );
        baseSlab.position.set(mx, baseH * 0.5, mz);
        baseSlab.rotation.y = yaw;
        baseSlab.castShadow = true;
        baseSlab.receiveShadow = true;
        group.add(baseSlab);

        const fascia = new THREE.Mesh(
          new THREE.BoxGeometry(hwRoad.width + 0.85, 0.52, subLen + pad),
          hwTrimMat,
        );
        fascia.position.set(mx, HIGHWAY_ELEVATION - 0.28, mz);
        fascia.rotation.y = yaw;
        group.add(fascia);
      }

      // Continuous outer Jersey barrier + physics collider for this segment
      const outMidX = (pA.x + pB.x) * 0.5 + inNx * hwOuterOff;
      const outMidZ = (pA.z + pB.z) * 0.5 + inNz * hwOuterOff;
      const outRail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.15, totalSegLen + miterPad), hwBarrierMat);
      outRail.position.set(outMidX, HIGHWAY_ELEVATION + 0.57, outMidZ);
      outRail.rotation.y = yaw;
      outRail.castShadow = true;
      group.add(outRail);

      const outBody = physics.world.createRigidBody(
        physics.rapier.RigidBodyDesc.fixed()
          .setTranslation(outMidX, 4.5, outMidZ)
          .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }),
      );
      const outCol = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(0.45, 4.5, (totalSegLen + miterPad) * 0.5),
        outBody,
      );
      physics.registerTag(outCol.handle, { kind: 'building', id: `m_hw_outer_${hwColIdx++}` });

      // 2. Inner Jersey barrier + retaining wall — ANALYTICALLY CLIPPED to exact millimeter of every ramp portal!
      const rampCutouts: Array<[number, number]> = [];
      for (const ramp of HIGHWAY_RAMPS) {
        const relX = ramp.end.x - pA.x;
        const relZ = ramp.end.z - pA.z;
        const proj = relX * dx + relZ * dz;
        const perp = Math.abs(relX * inNx + relZ * inNz);
        if (perp < 2.5 && proj > -16 && proj < totalSegLen + 16) {
          // Exact centerline of the ramp's guardrails: keeps 100% of ramp.width clear & meets corner cap flush!
          const halfOpening = ramp.width * 0.5 + 0.35;
          rampCutouts.push([proj - halfOpening, proj + halfOpening]);
        }
      }

      const innerSpans = subtractWallIntervals(totalSegLen, rampCutouts, 0.3);
      for (const [d0, d1] of innerSpans) {
        // Only apply slight corner miter pad at true curve joins, NEVER into a ramp opening or south bridge!
        const padStart = d0 <= 0.01 && i !== 0 ? 0.18 : 0;
        const padEnd = d1 >= totalSegLen - 0.01 && i !== hwRoad.points.length - 2 ? 0.18 : 0;
        const spanLen = d1 - d0 + padStart + padEnd;
        const dMid = (d0 + d1) * 0.5 + (padEnd - padStart) * 0.5;
        const ix = pA.x + dx * dMid + inNx * hwInnerOff;
        const iz = pA.z + dz * dMid + inNz * hwInnerOff;

        const inRail = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.15, spanLen), hwBarrierMat);
        inRail.position.set(ix, HIGHWAY_ELEVATION + 0.57, iz);
        inRail.rotation.y = yaw;
        inRail.castShadow = true;
        group.add(inRail);

        const inBody = physics.world.createRigidBody(
          physics.rapier.RigidBodyDesc.fixed()
            .setTranslation(ix, 4.5, iz)
            .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }),
        );
        const inCol = physics.world.createCollider(
          physics.rapier.ColliderDesc.cuboid(0.45, 4.5, spanLen * 0.5),
          inBody,
        );
        physics.registerTag(inCol.handle, { kind: 'building', id: `m_hw_inner_${hwColIdx++}` });
      }
    }
  }

  // 3b. All 5 Dedicated Smooth 3D Highway Ramps + Exact Corner-Matched Guardrails & Colliders
  const hwInnerEdgeDist = (hwRoad ? hwRoad.width * 0.5 : 10) + 0.35; // 10.35m from highway centerline!
  for (const ramp of HIGHWAY_RAMPS) {
    // Sloped asphalt ribbon rising cleanly from y=0.02 out of the city boulevard up to y=5.42
    const rampMesh = new THREE.Mesh(
      buildRibbonGeo(
        ramp.points.map((p) => ({ x: p.x, y: p.y + 0.028, z: p.z })),
        ramp.width,
        false,
        14,
      ),
      bridgeHighwayMat,
    );
    rampMesh.receiveShadow = true;
    group.add(rampMesh);

    const rdx = ramp.end.x - ramp.start.x;
    const rdz = ramp.end.z - ramp.start.z;
    const rTotalLen = Math.hypot(rdx, rdz) || 1;
    const rYaw = Math.atan2(rdx, rdz);
    const rnx = -rdz / rTotalLen;
    const rnz = rdx / rTotalLen;
    // Exact parameter t where the ramp meets the Highway's inner barrier centerline (to the millimeter!)
    const exactCornerT = Math.max(0.5, Math.min(0.95, 1 - hwInnerEdgeDist / rTotalLen));
    const rampRailStartT = 0.04;

    // Seamless flared interchange pad right where the ramp meets the elevated highway deck
    const jPad = new THREE.Mesh(
      new THREE.BoxGeometry(ramp.width + 5.5, 0.08, 19.6),
      hwJunctionMat,
    );
    jPad.position.set(ramp.end.x, HIGHWAY_ELEVATION + 0.015, ramp.end.z);
    jPad.rotation.y = rYaw;
    jPad.receiveShadow = true;
    group.add(jPad);

    // Solid concrete ramp abutment underneath + sloped concrete guardrails terminating EXACTLY at exactCornerT!
    const segCount = ramp.points.length - 1;
    for (let i = 0; i < segCount; i++) {
      const a = ramp.points[i];
      const b = ramp.points[i + 1];
      const t0 = i / segCount;
      const t1 = (i + 1) / segCount;
      const tMid = (t0 + t1) * 0.5;
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const mz = (a.z + b.z) * 0.5;

      // Solid concrete ramp retaining structure down to y=0 (stopping cleanly at highway inner edge)
      if (tMid < exactCornerT + 0.01 && my > 0.12) {
        const abutment = new THREE.Mesh(
          new THREE.BoxGeometry(ramp.width + 0.4, my, segLen + 0.25),
          hwWallMat,
        );
        abutment.position.set(mx, my * 0.5 - 0.03, mz);
        abutment.rotation.y = rYaw;
        abutment.castShadow = true;
        abutment.receiveShadow = true;
        group.add(abutment);
      }

      // Clip this ramp segment's guardrail cleanly to [rampRailStartT, exactCornerT] so it meets the highway corner flush!
      const c0 = Math.max(t0, rampRailStartT);
      const c1 = Math.min(t1, exactCornerT);
      if (c1 > c0 + 0.002) {
        const f0 = (c0 - t0) / (t1 - t0);
        const f1 = (c1 - t0) / (t1 - t0);
        const ax = a.x + (b.x - a.x) * f0;
        const ay = a.y + (b.y - a.y) * f0;
        const az = a.z + (b.z - a.z) * f0;
        const bx = a.x + (b.x - a.x) * f1;
        const by = a.y + (b.y - a.y) * f1;
        const bz = a.z + (b.z - a.z) * f1;
        const clippedHorizLen = Math.hypot(bx - ax, bz - az);
        const clipped3DLen = Math.hypot(clippedHorizLen, by - ay);
        const slopePitch = -Math.atan2(by - ay, clippedHorizLen);
        const rmx = (ax + bx) * 0.5;
        const rmy = (ay + by) * 0.5;
        const rmz = (az + bz) * 0.5;

        for (const side of [-1, 1]) {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(0.68, 1.15, clipped3DLen + 0.08),
            hwBarrierMat,
          );
          rail.position.set(
            rmx + rnx * side * (ramp.width * 0.5 + 0.35),
            rmy + 0.57,
            rmz + rnz * side * (ramp.width * 0.5 + 0.35),
          );
          rail.rotation.set(0, rYaw, 0);
          rail.rotateX(slopePitch);
          rail.castShadow = true;
          group.add(rail);
        }
      }
    }

    // Crisp architectural corner caps flush with the outer edge of the ramp road (0mm protrusion, 0mm gap!)
    const cornerX = ramp.start.x + rdx * exactCornerT;
    const cornerZ = ramp.start.z + rdz * exactCornerT;
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.74, 1.22, 0.74), hwBarrierMat);
      cap.position.set(
        cornerX + rnx * side * (ramp.width * 0.5 + 0.37),
        HIGHWAY_ELEVATION + 0.61,
        cornerZ + rnz * side * (ramp.width * 0.5 + 0.37),
      );
      cap.rotation.y = rYaw;
      cap.castShadow = true;
      group.add(cap);
    }

    // Continuous full-height side wall colliders along both edges of the ramp (exact match: rampRailStartT..exactCornerT!)
    const colFrac = (rampRailStartT + exactCornerT) * 0.5;
    const colLen = rTotalLen * (exactCornerT - rampRailStartT);
    const cmx = ramp.start.x + rdx * colFrac;
    const cmz = ramp.start.z + rdz * colFrac;
    for (const side of [-1, 1]) {
      const rx = cmx + rnx * side * (ramp.width * 0.5 + 0.38);
      const rz = cmz + rnz * side * (ramp.width * 0.5 + 0.38);
      const body = physics.world.createRigidBody(
        physics.rapier.RigidBodyDesc.fixed()
          .setTranslation(rx, 4.5, rz)
          .setRotation({ x: 0, y: Math.sin(rYaw * 0.5), z: 0, w: Math.cos(rYaw * 0.5) }),
      );
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(0.42, 4.5, colLen * 0.5),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: `m_${ramp.id}_wall_${side}` });
    }
  }

  // === 4. ALL 135 NON-BLOCKY HANDCRAFTED BUILDINGS ===
  const helipadTex = createHelipadTexture();
  const chimneyMat = new THREE.MeshStandardMaterial({ map: textures.brickWall, roughness: 0.88 });
  const acUnitMat = new THREE.MeshStandardMaterial({ color: 0x9aa4b0, roughness: 0.55, metalness: 0.32 });
  const eavesTrimMat = new THREE.MeshStandardMaterial({ color: 0xf5f2e8, roughness: 0.72 });
  const awningSharedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 });
  const glassDomeMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.32,
    roughness: 0.14,
    metalness: 0.45,
    transparent: true,
    opacity: 0.78,
  });

  // Shared vertex-colored material buckets for all low-rise buildings (< 6.5m, never X-Ray faded!)
  // Collapses ~380 suburban house/roof/eaves/chimney/awning draw calls into ~10 merged static meshes!
  const staticBuckets: Record<
    string,
    { mat: THREE.MeshStandardMaterial; geos: THREE.BufferGeometry[]; castShadow: boolean }
  > = {
    houseWall: {
      mat: new THREE.MeshStandardMaterial({ map: textures.houseFacade, vertexColors: true, roughness: 0.8 }),
      geos: [],
      castShadow: true,
    },
    commWall: {
      mat: new THREE.MeshStandardMaterial({
        map: textures.commercialFacade,
        vertexColors: true,
        roughness: 0.72,
        metalness: 0.1,
      }),
      geos: [],
      castShadow: true,
    },
    indWall: {
      mat: new THREE.MeshStandardMaterial({
        map: textures.containerCorrugated,
        bumpMap: textures.corrugatedBump,
        bumpScale: 0.14,
        vertexColors: true,
        roughness: 0.68,
        metalness: 0.26,
      }),
      geos: [],
      castShadow: true,
    },
    roofGreen: {
      mat: new THREE.MeshStandardMaterial({
        map: textures.roofGreen,
        bumpMap: textures.roofBump,
        bumpScale: 0.15,
        vertexColors: true,
        roughness: 0.78,
      }),
      geos: [],
      castShadow: true,
    },
    roofTerracotta: {
      mat: new THREE.MeshStandardMaterial({
        map: textures.roofTerracotta,
        bumpMap: textures.roofBump,
        bumpScale: 0.15,
        vertexColors: true,
        roughness: 0.78,
      }),
      geos: [],
      castShadow: true,
    },
    roofSlate: {
      mat: new THREE.MeshStandardMaterial({
        map: textures.roofSlate,
        bumpMap: textures.roofBump,
        bumpScale: 0.14,
        vertexColors: true,
        roughness: 0.78,
      }),
      geos: [],
      castShadow: true,
    },
    roofFlat: {
      mat: new THREE.MeshStandardMaterial({
        map: textures.rooftopConcrete,
        vertexColors: true,
        roughness: 0.86,
      }),
      geos: [],
      castShadow: false,
    },
    eaves: { mat: eavesTrimMat, geos: [], castShadow: false },
    chimney: { mat: chimneyMat, geos: [], castShadow: false },
    acUnit: { mat: acUnitMat, geos: [], castShadow: false },
    awning: { mat: awningSharedMat, geos: [], castShadow: false },
  };
  const whiteCol = new THREE.Color(0xffffff);

  const pushStatic = (
    bucketKey: keyof typeof staticBuckets,
    geo: THREE.BufferGeometry,
    color: THREE.Color,
    x: number,
    y: number,
    z: number,
    rotY = 0,
    rotX = 0,
    rotZ = 0,
  ): void => {
    const bucket = staticBuckets[bucketKey];
    if (bucket.mat.vertexColors) {
      bucket.geos.push(prepTintedStaticGeo(geo, color, x, y, z, rotY, rotX, rotZ));
    } else {
      const g = prepForMerge(geo);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ)),
        new THREE.Vector3(1, 1, 1),
      );
      g.applyMatrix4(m);
      geo.dispose();
      bucket.geos.push(g);
    }
  };

  const compileBuilding = (b: MasterBuilding2D): void => {
    const floors = Math.max(1, b.floors ?? 1);
    const isTower =
      b.kind === 'skyscraper' ||
      b.kind === 'office_stepped' ||
      b.kind === 'hotel' ||
      b.kind === 'police_hq' ||
      b.kind === 'bank';
    const isCommercial =
      b.kind === 'mall' ||
      b.kind === 'strip_mall' ||
      b.kind === 'shop' ||
      b.kind === 'restaurant' ||
      b.kind === 'gas_station' ||
      b.kind === 'cafe';
    const isCommercialOrTower = isTower || isCommercial;

    const height = b.driveThrough
      ? 0.65
      : b.kind === 'silo'
        ? Math.max(7.5, floors * 3.2)
        : isCommercialOrTower
          ? Math.min(20, 4.2 + floors * 1.95)
          : Math.min(9.5, 3.4 + (floors - 1) * 2.6);

    const baseColor = parseHexColor(b.color, 0xd8d2c5);
    const roofColor = parseHexColor(b.roofColor, 0x5f8660);
    const facadeTint = new THREE.Color(baseColor).lerp(whiteCol, 0.32);

    // Estimate final topY up front so low-rise buildings (< 6.5m) go straight into zero-overhead merged static batches!
    const isPitched =
      b.roofStyle === 'green_shingle' ||
      b.roofStyle === 'terracotta' ||
      b.roofStyle === 'gable' ||
      b.roofStyle === 'hip';
    const estRoofLift = isPitched ? Math.min(3.5, Math.min(b.w ?? 10, b.d ?? 10) * 0.34) + 0.2 : 0.4;
    const willBeOccluder = b.driveThrough || isTower || height + estRoofLift >= 6.5;

    // Fast batched path for ~95 low-rise suburban houses & 1-story shops (never need X-Ray camera fade!)
    if (!willBeOccluder && typeof b.radius !== 'number' && !Array.isArray(b.polygon)) {
      const w = b.w ?? 10;
      const d = b.d ?? 10;
      const angle = -(b.angle ?? 0);
      const isInd = b.kind === 'warehouse_bay' || b.kind === 'silo' || b.kind === 'factory';
      const wallKey = isCommercial ? 'commWall' : isInd ? 'indWall' : 'houseWall';
      const wallCol = isInd ? new THREE.Color(baseColor) : facadeTint;

      pushStatic(wallKey, new THREE.BoxGeometry(w, height, d), wallCol, b.x, height * 0.5, b.z, angle);

      let topY = height;
      if (isPitched) {
        pushStatic('eaves', new THREE.BoxGeometry(w + 0.85, 0.28, d + 0.85), whiteCol, b.x, height + 0.08, b.z, angle);
        const roofH = Math.min(3.5, Math.min(w, d) * 0.34);
        const roofKey =
          b.roofStyle === 'green_shingle'
            ? 'roofGreen'
            : b.roofStyle === 'terracotta'
              ? 'roofTerracotta'
              : 'roofSlate';
        const rCol =
          roofKey === 'roofSlate' ? new THREE.Color(roofColor).lerp(whiteCol, 0.35) : whiteCol;
        pushStatic(
          roofKey,
          new THREE.ConeGeometry(Math.hypot(w + 1.0, d + 1.0) * 0.53, roofH, 4),
          rCol,
          b.x,
          height + 0.2 + roofH * 0.5,
          b.z,
          angle + Math.PI / 4,
        );
        topY = height + 0.2 + roofH;
      } else {
        pushStatic('eaves', new THREE.BoxGeometry(w + 0.35, 0.55, d + 0.35), whiteCol, b.x, height + 0.24, b.z, angle);
        pushStatic(
          'roofFlat',
          new THREE.BoxGeometry(w * 0.94, 0.48, d * 0.94),
          new THREE.Color(roofColor).lerp(whiteCol, 0.42),
          b.x,
          height + 0.32,
          b.z,
          angle,
        );
        topY = height + 0.35;
      }

      if (Array.isArray(b.awnings)) {
        for (const aw of b.awnings) {
          const isNS = aw.side === 'N' || aw.side === 'S';
          const ox = aw.side === 'E' ? w * 0.5 + 0.72 : aw.side === 'W' ? -w * 0.5 - 0.72 : 0;
          const oz = aw.side === 'S' ? d * 0.5 + 0.72 : aw.side === 'N' ? -d * 0.5 - 0.72 : 0;
          const rx = aw.side === 'N' ? -0.22 : aw.side === 'S' ? 0.22 : 0;
          const rz = aw.side === 'E' ? -0.22 : aw.side === 'W' ? 0.22 : 0;
          pushStatic(
            'awning',
            new THREE.BoxGeometry(isNS ? w * 0.88 : 1.6, 0.28, isNS ? 1.6 : d * 0.88),
            new THREE.Color(parseHexColor(aw.color, 0xef4444)),
            b.x + ox,
            3.05,
            b.z + oz,
            0,
            rx,
            rz,
          );
        }
      }
      if (b.rooftopDetails?.includes('chimney')) {
        pushStatic('chimney', new THREE.BoxGeometry(0.9, 2.2, 0.9), whiteCol, b.x + 1.8, topY - 0.2, b.z - 1.2);
      }
      if (b.rooftopDetails?.includes('ac_unit')) {
        pushStatic('acUnit', new THREE.BoxGeometry(2.2, 1.0, 1.8), whiteCol, b.x - 1.8, topY + 0.5, b.z + 1.4);
      }

      const bodyDesc = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(b.x, height * 0.5, b.z)
        .setRotation({ x: 0, y: Math.sin(angle * 0.5), z: 0, w: Math.cos(angle * 0.5) });
      const body = physics.world.createRigidBody(bodyDesc);
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(w * 0.48, height * 0.5, d * 0.48),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: b.id });
      return;
    }

    const wallMat = isTower
      ? new THREE.MeshStandardMaterial({
          map: textures.downtownFacade,
          roughnessMap: textures.downtownRoughness,
          emissiveMap: textures.downtownEmissive,
          emissive: new THREE.Color(0xffd584),
          emissiveIntensity: 0.2,
          color: facadeTint,
          roughness: 0.88,
          metalness: 0.24,
        })
      : isCommercial
        ? new THREE.MeshStandardMaterial({
            map: textures.commercialFacade,
            color: facadeTint,
            roughness: 0.72,
            metalness: 0.1,
          })
        : b.kind === 'warehouse_bay' || b.kind === 'silo' || b.kind === 'factory'
          ? new THREE.MeshStandardMaterial({
              map: textures.containerCorrugated,
              bumpMap: textures.corrugatedBump,
              bumpScale: 0.14,
              color: baseColor,
              roughness: 0.68,
              metalness: 0.26,
            })
          : new THREE.MeshStandardMaterial({
              map: textures.houseFacade,
              color: facadeTint,
              roughness: 0.8,
            });

    if (isTower) emissiveMaterials.push(wallMat);

    const roofMat =
      b.roofStyle === 'green_shingle'
        ? new THREE.MeshStandardMaterial({
            map: textures.roofGreen,
            bumpMap: textures.roofBump,
            bumpScale: 0.15,
            roughness: 0.78,
          })
        : b.roofStyle === 'terracotta'
          ? new THREE.MeshStandardMaterial({
              map: textures.roofTerracotta,
              bumpMap: textures.roofBump,
              bumpScale: 0.15,
              roughness: 0.78,
            })
          : b.roofStyle === 'gable' || b.roofStyle === 'hip'
            ? new THREE.MeshStandardMaterial({
                map: textures.roofSlate,
                bumpMap: textures.roofBump,
                bumpScale: 0.14,
                color: new THREE.Color(roofColor).lerp(new THREE.Color(0xffffff), 0.35),
                roughness: 0.78,
              })
            : new THREE.MeshStandardMaterial({
                map: textures.rooftopConcrete,
                color: new THREE.Color(roofColor).lerp(new THREE.Color(0xffffff), 0.42),
                roughness: 0.86,
              });

    const bMaterials: THREE.MeshStandardMaterial[] = [wallMat, roofMat];
    let minX = b.x - 4, maxX = b.x + 4, minZ = b.z - 4, maxZ = b.z + 4;
    let topY = height;

    if (b.driveThrough) {
      // Open overhead canopy / Drive-Through Warehouse bridge (y = 5.4..7.8m, ZERO blocking collider underneath!)
      const canopyY = b.kind === 'warehouse_bay' ? 7.6 : 5.4;
      topY = canopyY + 0.8;
      roofMat.transparent = true;
      let canopyMesh: THREE.Mesh;
      if (Array.isArray(b.polygon) && b.polygon.length >= 3) {
        canopyMesh = new THREE.Mesh(createExtrudedPolygonGeo(b.polygon, 0.7), roofMat);
        canopyMesh.position.y = canopyY;
        canopyMesh.castShadow = true;
        group.add(canopyMesh);
        minX = Math.min(...b.polygon.map((p) => p[0]));
        maxX = Math.max(...b.polygon.map((p) => p[0]));
        minZ = Math.min(...b.polygon.map((p) => p[1]));
        maxZ = Math.max(...b.polygon.map((p) => p[1]));
      } else if (typeof b.radius === 'number') {
        canopyMesh = new THREE.Mesh(new THREE.CylinderGeometry(b.radius, b.radius, 0.65, 18), roofMat);
        canopyMesh.position.set(b.x, canopyY, b.z);
        canopyMesh.castShadow = true;
        group.add(canopyMesh);
        minX = b.x - b.radius; maxX = b.x + b.radius; minZ = b.z - b.radius; maxZ = b.z + b.radius;
      } else {
        const w = b.w ?? 14;
        const d = b.d ?? 10;
        canopyMesh = new THREE.Mesh(new THREE.BoxGeometry(w, 0.7, d), roofMat);
        canopyMesh.position.set(b.x, canopyY, b.z);
        if (b.angle) canopyMesh.rotation.y = -b.angle;
        canopyMesh.castShadow = true;
        group.add(canopyMesh);
        minX = b.x - w * 0.5; maxX = b.x + w * 0.5; minZ = b.z - d * 0.5; maxZ = b.z + d * 0.5;
      }
      // Pad trigger bounds by 6m so the canopy fades transparently BEFORE the car enters the tunnel!
      occluders.push({
        minX: minX - 6,
        maxX: maxX + 6,
        minY: 0,
        maxY: topY + 2,
        minZ: minZ - 6,
        maxZ: maxZ + 6,
        materials: [roofMat],
        opacity: 1,
        isCanopy: true,
        meshes: [canopyMesh],
      });
      return;
    }

    if (typeof b.radius === 'number') {
      // Circular silo or rotunda!
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(b.radius, b.radius, height, 16), wallMat);
      cyl.position.set(b.x, height * 0.5, b.z);
      cyl.castShadow = true;
      cyl.receiveShadow = true;
      group.add(cyl);

      const cap = new THREE.Mesh(new THREE.ConeGeometry(b.radius * 1.02, 1.8, 16), roofMat);
      cap.position.set(b.x, height + 0.9, b.z);
      cap.castShadow = true;
      group.add(cap);

      minX = b.x - b.radius; maxX = b.x + b.radius; minZ = b.z - b.radius; maxZ = b.z + b.radius;
      topY = height + 1.8;
      physics.createStaticBox(b.id, 'building', b.x, height * 0.5, b.z, b.radius * 0.9, height * 0.5, b.radius * 0.9);
    } else if (Array.isArray(b.polygon) && b.polygon.length >= 3) {
      // True non-blocky L-shaped, U-shaped, or chamfered polygon extrusion!
      const bodyMesh = new THREE.Mesh(createExtrudedPolygonGeo(b.polygon, height), wallMat);
      bodyMesh.castShadow = true;
      bodyMesh.receiveShadow = true;
      group.add(bodyMesh);

      const roofCap = new THREE.Mesh(createExtrudedPolygonGeo(b.polygon, 0.55), roofMat);
      roofCap.position.y = height;
      roofCap.castShadow = true;
      group.add(roofCap);

      minX = Math.min(...b.polygon.map((p) => p[0]));
      maxX = Math.max(...b.polygon.map((p) => p[0]));
      minZ = Math.min(...b.polygon.map((p) => p[1]));
      maxZ = Math.max(...b.polygon.map((p) => p[1]));
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;
      const bw = maxX - minX;
      const bd = maxZ - minZ;

      // Stepped upper tower setback for tall Downtown polygon buildings!
      if (isCommercialOrTower && floors >= 4) {
        const tierH = Math.min(7.5, floors * 0.9);
        const tierMesh = new THREE.Mesh(new THREE.BoxGeometry(bw * 0.62, tierH, bd * 0.62), wallMat);
        tierMesh.position.set(cx, height + tierH * 0.5, cz);
        tierMesh.castShadow = true;
        group.add(tierMesh);
        topY = height + tierH;
      }

      // Exact trimesh collider matching the true polygon silhouette (ZERO invisible AABB corners poking into curved roads!)
      const posAttr = bodyMesh.geometry.getAttribute('position');
      const verts = new Float32Array(posAttr.array.length);
      verts.set(posAttr.array as Float32Array);
      const idxAttr = bodyMesh.geometry.getIndex();
      let indices: Uint32Array;
      if (idxAttr) {
        indices = new Uint32Array(idxAttr.array);
      } else {
        indices = new Uint32Array(posAttr.count);
        for (let k = 0; k < posAttr.count; k++) indices[k] = k;
      }
      const rbDesc = physics.rapier.RigidBodyDesc.fixed();
      const body = physics.world.createRigidBody(rbDesc);
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.trimesh(verts, indices),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: b.id });
    } else {
      const w = b.w ?? 10;
      const d = b.d ?? 10;
      const angle = -(b.angle ?? 0);

      const box = new THREE.Mesh(new THREE.BoxGeometry(w, height, d), wallMat);
      box.position.set(b.x, height * 0.5, b.z);
      box.rotation.y = angle;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);

      // Pitched shingle roof with overhanging Smash Cops Heat eaves & white fascia trim!
      if (b.roofStyle === 'green_shingle' || b.roofStyle === 'terracotta' || b.roofStyle === 'gable' || b.roofStyle === 'hip') {
        const eavesTrim = new THREE.Mesh(new THREE.BoxGeometry(w + 0.85, 0.28, d + 0.85), eavesTrimMat);
        eavesTrim.position.set(b.x, height + 0.08, b.z);
        eavesTrim.rotation.y = angle;
        eavesTrim.castShadow = true;
        group.add(eavesTrim);

        const roofH = Math.min(3.5, Math.min(w, d) * 0.34);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(w + 1.0, d + 1.0) * 0.53, roofH, 4), roofMat);
        roof.position.set(b.x, height + 0.2 + roofH * 0.5, b.z);
        roof.rotation.y = angle + Math.PI / 4;
        roof.castShadow = true;
        roof.receiveShadow = true;
        group.add(roof);
        topY = height + 0.2 + roofH;
      } else {
        // Architectural cornice parapet rim + tar-and-gravel flat roof deck
        const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.55, d + 0.35), eavesTrimMat);
        parapet.position.set(b.x, height + 0.24, b.z);
        parapet.rotation.y = angle;
        parapet.castShadow = true;
        group.add(parapet);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, 0.48, d * 0.94), roofMat);
        cap.position.set(b.x, height + 0.32, b.z);
        cap.rotation.y = angle;
        cap.receiveShadow = true;
        group.add(cap);

        if (isCommercialOrTower && floors >= 4) {
          const tierH = Math.min(7, floors * 0.85);
          const tier = new THREE.Mesh(new THREE.BoxGeometry(w * 0.66, tierH, d * 0.66), wallMat);
          tier.position.set(b.x, height + tierH * 0.5, b.z);
          tier.rotation.y = angle;
          tier.castShadow = true;
          group.add(tier);
          const tierCap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.68, 0.4, d * 0.68), roofMat);
          tierCap.position.set(b.x, height + tierH + 0.2, b.z);
          tierCap.rotation.y = angle;
          group.add(tierCap);
          topY = height + tierH + 0.35;
        }
      }

      // Storefront colorful sloped awnings!
      if (Array.isArray(b.awnings)) {
        for (const aw of b.awnings) {
          const awMat = new THREE.MeshStandardMaterial({ color: parseHexColor(aw.color, 0xef4444), roughness: 0.62 });
          const isNS = aw.side === 'N' || aw.side === 'S';
          const awMesh = new THREE.Mesh(
            new THREE.BoxGeometry(isNS ? w * 0.88 : 1.6, 0.28, isNS ? 1.6 : d * 0.88),
            awMat,
          );
          const ox = aw.side === 'E' ? w * 0.5 + 0.72 : aw.side === 'W' ? -w * 0.5 - 0.72 : 0;
          const oz = aw.side === 'S' ? d * 0.5 + 0.72 : aw.side === 'N' ? -d * 0.5 - 0.72 : 0;
          awMesh.position.set(b.x + ox, 3.05, b.z + oz);
          if (aw.side === 'N') awMesh.rotation.x = -0.22;
          else if (aw.side === 'S') awMesh.rotation.x = 0.22;
          else if (aw.side === 'E') awMesh.rotation.z = -0.22;
          else if (aw.side === 'W') awMesh.rotation.z = 0.22;
          awMesh.castShadow = true;
          group.add(awMesh);
        }
      }

      minX = b.x - w * 0.5; maxX = b.x + w * 0.5; minZ = b.z - d * 0.5; maxZ = b.z + d * 0.5;
      const bodyDesc = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(b.x, height * 0.5, b.z)
        .setRotation({ x: 0, y: Math.sin(angle * 0.5), z: 0, w: Math.cos(angle * 0.5) });
      const body = physics.world.createRigidBody(bodyDesc);
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(w * 0.48, height * 0.5, d * 0.48),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: b.id });
    }

    // Rooftop details (Helipad H, Glass Atrium Dome, Chimney, AC Units)
    if (b.roofStyle === 'helipad' || b.rooftopDetails?.includes('helipad')) {
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(11, 11),
        new THREE.MeshStandardMaterial({ map: helipadTex, roughness: 0.6 }),
      );
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(b.x, topY + 0.6, b.z);
      group.add(pad);
    }
    if (b.roofStyle === 'glass_atrium') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(7.5, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), glassDomeMat);
      dome.position.set(b.x, topY + 0.3, b.z);
      group.add(dome);
    }
    if (b.rooftopDetails?.includes('chimney')) {
      pushStatic('chimney', new THREE.BoxGeometry(0.9, 2.2, 0.9), whiteCol, b.x + 1.8, topY - 0.2, b.z - 1.2);
    }
    if (b.rooftopDetails?.includes('ac_unit')) {
      pushStatic('acUnit', new THREE.BoxGeometry(2.2, 1.0, 1.8), whiteCol, b.x - 1.8, topY + 0.5, b.z + 1.4);
    }

    // Register tall buildings for automatic X-Ray camera occlusion fade!
    if (topY >= 6.5) {
      occluders.push({
        minX: minX - 1.0,
        maxX: maxX + 1.0,
        minY: 0,
        maxY: topY + 1.0,
        minZ: minZ - 1.0,
        maxZ: maxZ + 1.0,
        materials: bMaterials,
        opacity: 1,
      });
    }
  };

  for (const d of allDistricts) {
    for (const b of d.buildings) {
      compileBuilding(b);
    }
  }

  // Finalize all batched low-rise building & rooftop detail meshes (~380 draw calls -> ~10 draw calls!)
  for (const bucket of Object.values(staticBuckets)) {
    if (bucket.geos.length === 0) continue;
    const merged = mergeGeometries(bucket.geos, false);
    bucket.geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, bucket.mat);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // === 5. INSTANCED PARKED CARS (Stall markings are already baked crisply into the 4096 ground texture!) ===
  const allStalls = allDistricts.flatMap((d) => d.parkingStalls);
  const occupiedStalls = allStalls.filter((s) => Boolean(s.parkedCarColor));

  if (occupiedStalls.length > 0) {
    // Smooth beveled automotive coupe silhouette for all parked cars (glossy clearcoat, ZERO Minecraft boxes!)
    const carBodyGeo = buildSculptedBodyGeometry(
      [
        [-2.0, 0.22],
        [-2.05, 0.7],
        [-1.4, 0.78],
        [0.9, 0.76],
        [1.92, 0.62],
        [2.04, 0.34],
        [1.92, 0.18],
        [-1.9, 0.18],
      ],
      1.92,
      0.11,
    );
    const carCabinGeo = buildSculptedBodyGeometry(
      [
        [-1.35, 0.74],
        [-0.72, 1.3],
        [0.42, 1.3],
        [1.04, 0.72],
      ],
      1.56,
      0.07,
    );
    const carBodyInst = new THREE.InstancedMesh(
      carBodyGeo,
      new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.32 }),
      occupiedStalls.length,
    );
    carBodyInst.castShadow = true;
    const carCabinInst = new THREE.InstancedMesh(
      carCabinGeo,
      new THREE.MeshStandardMaterial({ color: 0x0f1a2b, roughness: 0.14, metalness: 0.72 }),
      occupiedStalls.length,
    );
    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();

    occupiedStalls.forEach((st, i) => {
      const yaw = -(st.angle ?? 0);
      dummy.position.set(st.x, 0.02, st.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      carBodyInst.setMatrixAt(i, dummy.matrix);
      tmpColor.setHex(parseHexColor(st.parkedCarColor, 0x3b82f6));
      carBodyInst.setColorAt(i, tmpColor);

      carCabinInst.setMatrixAt(i, dummy.matrix);

      // Compact static collider so you can weave/drift cleanly between parked cars!
      const rbDesc = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(st.x, 0.6, st.z)
        .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
      const body = physics.world.createRigidBody(rbDesc);
      const col = physics.world.createCollider(physics.rapier.ColliderDesc.cuboid(0.92, 0.6, 1.95), body);
      physics.registerTag(col.handle, { kind: 'building', id: `parked_car_${i}` });
    });

    carBodyInst.instanceMatrix.needsUpdate = true;
    if (carBodyInst.instanceColor) carBodyInst.instanceColor.needsUpdate = true;
    carCabinInst.instanceMatrix.needsUpdate = true;
    group.add(carBodyInst, carCabinInst);
  }

  // === 6. ALL 146 FENCES, HEDGES, PICKET FENCES & SEAWALLS ===
  // Solid walls/heavy fences -> real Rapier3D static colliders (stop cars!)
  // Picket fences -> breakable wooden panels (smash apart + light speed kick!)
  // Hedges & bushes -> soft foliage drag zones (slow cars down + rustle leaves!)
  const solidSegments: Array<{
    ax: number;
    az: number;
    bx: number;
    bz: number;
    halfWidth: number;
  }> = [];
  const softSegments: Array<{
    ax: number;
    az: number;
    bx: number;
    bz: number;
    halfWidth: number;
    dragRate: number;
    color: number;
    kind: 'hedge' | 'picket_fence';
  }> = [];
  const softCircles: Array<{
    x: number;
    z: number;
    radius: number;
    dragRate: number;
    color: number;
    kind: 'bush';
  }> = [];

  const solidFenceKinds = new Set(['brick_wall', 'seawall', 'chainlink', 'curb_planter']);
  let wallColIdx = 0;

  const fenceMats: Record<string, THREE.MeshStandardMaterial> = {
    hedge: new THREE.MeshStandardMaterial({
      map: textures.hedge,
      bumpMap: textures.foliageBump,
      bumpScale: 0.16,
      color: 0xdbeac8,
      roughness: 0.9,
    }),
    picket_fence: new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.72 }),
    chainlink: new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.45,
      metalness: 0.55,
      transparent: true,
      opacity: 0.68,
    }),
    brick_wall: new THREE.MeshStandardMaterial({ map: textures.brickWall, roughness: 0.86 }),
    seawall: new THREE.MeshStandardMaterial({ map: textures.sidewalk, color: 0xc2beb2, roughness: 0.86 }),
    curb_planter: new THREE.MeshStandardMaterial({
      map: textures.hedge,
      bumpMap: textures.foliageBump,
      bumpScale: 0.14,
      roughness: 0.9,
    }),
  };

  // Batch all static fence/hedge/wall segments into 1 merged mesh per kind (~260 draw calls -> 5 draw calls!)
  const fenceGeoBuckets: Record<string, THREE.BufferGeometry[]> = {
    hedge: [],
    chainlink: [],
    brick_wall: [],
    seawall: [],
    curb_planter: [],
  };
  const picketPlacements: Array<{
    x: number;
    y: number;
    z: number;
    yaw: number;
    sx: number;
    sy: number;
    sz: number;
    radius: number;
  }> = [];

  for (const d of allDistricts) {
    for (const f of d.fencesAndHedges) {
      const h = f.kind === 'brick_wall' ? 1.8 : f.kind === 'chainlink' ? 2.1 : f.kind === 'hedge' ? 1.2 : 1.0;
      const w = f.width ?? 0.75;
      for (let i = 0; i < f.points.length - 1; i++) {
        const [ax, az] = f.points[i];
        const [bx, bz] = f.points[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.4) continue;
        const yaw = Math.atan2(bx - ax, bz - az);

        if (f.kind === 'picket_fence') {
          // Breakable wooden fence panels (~4m chunks) -> instanced in 1 draw call!
          const pieces = Math.max(1, Math.round(len / 4.2));
          const subLen = len / pieces;
          for (let k = 0; k < pieces; k++) {
            const tMid = (k + 0.5) / pieces;
            const px = ax + (bx - ax) * tMid;
            const pz = az + (bz - az) * tMid;
            picketPlacements.push({
              x: px,
              y: h * 0.5,
              z: pz,
              yaw,
              sx: Math.max(0.32, w * 0.6),
              sy: h,
              sz: subLen * 0.96,
              radius: Math.max(1.1, subLen * 0.42),
            });
          }
          continue;
        }

        const mx = (ax + bx) * 0.5;
        const mz = (az + bz) * 0.5;
        const segGeo = prepForMerge(new THREE.BoxGeometry(w, h, len));
        const mat4 = new THREE.Matrix4().compose(
          new THREE.Vector3(mx, h * 0.5, mz),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
          new THREE.Vector3(1, 1, 1),
        );
        segGeo.applyMatrix4(mat4);
        const bucketKey = fenceGeoBuckets[f.kind] ? f.kind : 'hedge';
        fenceGeoBuckets[bucketKey].push(segGeo);

        if (solidFenceKinds.has(f.kind)) {
          // Solid Rapier3D barrier that stops vehicles cleanly!
          const colHalfH = Math.max(1.2, h * 0.65);
          const rbDesc = physics.rapier.RigidBodyDesc.fixed()
            .setTranslation(mx, colHalfH, mz)
            .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
          const body = physics.world.createRigidBody(rbDesc);
          const col = physics.world.createCollider(
            physics.rapier.ColliderDesc.cuboid(Math.max(0.35, w * 0.52), colHalfH, len * 0.5),
            body,
          );
          physics.registerTag(col.handle, { kind: 'building', id: `m_fence_${f.kind}_${wallColIdx++}` });
          solidSegments.push({ ax, az, bx, bz, halfWidth: Math.max(0.45, w * 0.55) });
        } else {
          // Lush trimmed hedge -> slows vehicles down with leaf rustle & spray
          softSegments.push({
            ax,
            az,
            bx,
            bz,
            halfWidth: Math.max(0.45, w * 0.55),
            dragRate: 3.1,
            color: 0x5c9432,
            kind: 'hedge',
          });
        }
      }
    }
  }

  for (const [kind, geos] of Object.entries(fenceGeoBuckets)) {
    if (geos.length === 0) continue;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, fenceMats[kind] ?? fenceMats.hedge);
    mesh.castShadow = kind === 'brick_wall' || kind === 'hedge';
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // === 7. ALL 957 TREES, PALMS, BUSHES & FLOWERS (Lush Organic Sculpted Canopies + Painterly Foliage PBR!) ===
  const allGreenery = allDistricts.flatMap((d) => d.greenery);
  const leafyItems = allGreenery.filter((g) => g.kind === 'leafy_tree');
  const palmItems = allGreenery.filter((g) => g.kind === 'palm_tree');
  const cypressItems = allGreenery.filter((g) => g.kind === 'cypress');
  const bushItems = allGreenery.filter(
    (g) => g.kind === 'bush' || g.kind === 'bush_cluster' || g.kind === 'flower_bush',
  );

  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  const trunkMat = new THREE.MeshStandardMaterial({ map: textures.bark, roughness: 0.9 });
  const canopyMat = new THREE.MeshStandardMaterial({
    map: textures.foliage,
    bumpMap: textures.foliageBump,
    bumpScale: 0.22,
    roughness: 0.86,
  });

  if (leafyItems.length > 0) {
    const tInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.24, 0.4, 2.5, 10), trunkMat, leafyItems.length);
    const cInst = new THREE.InstancedMesh(buildOrganicTreeCanopyGeo(), canopyMat, leafyItems.length);
    tInst.castShadow = true;
    cInst.castShadow = true;
    cInst.receiveShadow = true;
    leafyItems.forEach((g, i) => {
      const r = g.radius ?? 2.4;
      dummy.position.set(g.x, 1.25, g.z);
      dummy.rotation.set(0, i * 0.6, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      tInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(g.x, 2.75 + r * 0.44, g.z);
      dummy.rotation.set(0, i * 1.37, 0);
      dummy.scale.set(r, r * 0.88, r);
      dummy.updateMatrix();
      cInst.setMatrixAt(i, dummy.matrix);
      // Warm sunlit tint blended softly with white so the painterly leaf texture stays luminous
      tmpCol.setHex(parseHexColor(g.color, 0x5d8d35)).lerp(new THREE.Color(0xffffff), 0.58);
      cInst.setColorAt(i, tmpCol);
    });
    tInst.instanceMatrix.needsUpdate = true;
    cInst.instanceMatrix.needsUpdate = true;
    if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true;
    group.add(tInst, cInst);
  }

  if (palmItems.length > 0) {
    const ptInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.17, 0.35, 7.0, 10), trunkMat, palmItems.length);
    const pcInst = new THREE.InstancedMesh(
      buildPalmCrownGeo(),
      new THREE.MeshStandardMaterial({
        map: textures.foliage,
        color: 0xbce38a,
        roughness: 0.78,
        side: THREE.DoubleSide,
      }),
      palmItems.length,
    );
    ptInst.castShadow = true;
    pcInst.castShadow = true;
    palmItems.forEach((g, i) => {
      const s = (g.radius ?? 2.4) / 2.4;
      dummy.position.set(g.x, 3.5 * s, g.z);
      dummy.rotation.set(0.05, i * 0.7, 0.06);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      ptInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(g.x + 0.25 * s, 6.95 * s, g.z);
      dummy.rotation.set(0, i * 0.9, 0);
      dummy.scale.set(s * 1.05, s * 1.05, s * 1.05);
      dummy.updateMatrix();
      pcInst.setMatrixAt(i, dummy.matrix);
    });
    ptInst.instanceMatrix.needsUpdate = true;
    pcInst.instanceMatrix.needsUpdate = true;
    group.add(ptInst, pcInst);
  }

  if (cypressItems.length > 0) {
    const cyInst = new THREE.InstancedMesh(
      buildCypressGeo(),
      new THREE.MeshStandardMaterial({
        map: textures.foliage,
        bumpMap: textures.foliageBump,
        bumpScale: 0.18,
        color: 0x9ac47e,
        roughness: 0.88,
      }),
      cypressItems.length,
    );
    cyInst.castShadow = true;
    cyInst.receiveShadow = true;
    cypressItems.forEach((g, i) => {
      const r = g.radius ?? 1.2;
      dummy.position.set(g.x, 0, g.z);
      dummy.rotation.set(0, i * 0.8, 0);
      dummy.scale.set(r * 0.85, 1.05, r * 0.85);
      dummy.updateMatrix();
      cyInst.setMatrixAt(i, dummy.matrix);
    });
    cyInst.instanceMatrix.needsUpdate = true;
    group.add(cyInst);
  }

  if (bushItems.length > 0) {
    const bInst = new THREE.InstancedMesh(buildOrganicBushGeo(), canopyMat, bushItems.length);
    bInst.castShadow = true;
    bInst.receiveShadow = true;
    bushItems.forEach((g, i) => {
      const r = g.radius ?? 1.1;
      dummy.position.set(g.x, r * 0.45, g.z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(r, r * 0.78, r);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
      const base = parseHexColor(g.color, g.kind === 'flower_bush' ? 0xf472b6 : 0x4f8430);
      tmpCol.setHex(base).lerp(new THREE.Color(0xffffff), g.kind === 'flower_bush' ? 0.25 : 0.55);
      bInst.setColorAt(i, tmpCol);
      softCircles.push({
        x: g.x,
        z: g.z,
        radius: Math.max(0.85, r * 0.9),
        dragRate: 2.3,
        color: base,
        kind: 'bush',
      });
    });
    bInst.instanceMatrix.needsUpdate = true;
    if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
    group.add(bInst);
  }

  // === 8. ALL 1,003 MICRO-PROPS — INSTANCED FOR 60 FPS (~1,800 draw calls -> ~11 draw calls!) ===
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d6,
    emissive: 0xffd57a,
    emissiveIntensity: 0.55,
  });
  emissiveMaterials.push(lampGlowMat);
  const trafficHeadMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    emissive: 0xef4444,
    emissiveIntensity: 0.9,
  });
  emissiveMaterials.push(trafficHeadMat);
  const darkPoleMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.5 });
  const hydrantMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.25 });
  const containerMat = new THREE.MeshStandardMaterial({
    map: textures.containerCorrugated,
    bumpMap: textures.corrugatedBump,
    bumpScale: 0.16,
    roughness: 0.64,
    metalness: 0.28,
  });
  const genericPropMat = new THREE.MeshStandardMaterial({ roughness: 0.58, metalness: 0.15 });
  const umbrellaTopMat = new THREE.MeshStandardMaterial({ roughness: 0.65 });

  interface InstDestructible {
    meshes: THREE.InstancedMesh[];
    instIdx: number;
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    rx: number;
    ry: number;
    rz: number;
    radius: number;
    color: number;
    destroyed: boolean;
    active: boolean;
    vx: number;
    vy: number;
    vz: number;
    rvx: number;
    rvy: number;
    rvz: number;
    life: number;
  }

  const instDestructibles: InstDestructible[] = [];
  const activeFlying: InstDestructible[] = [];
  const CELL_SIZE = 24;
  const cellKey = (gx: number, gz: number): number => (gx + 512) * 1024 + (gz + 512);
  const destructibleGrid = new Map<number, InstDestructible[]>();

  const registerInstDestructible = (item: InstDestructible): void => {
    instDestructibles.push(item);
    const gx = Math.floor(item.x / CELL_SIZE);
    const gz = Math.floor(item.z / CELL_SIZE);
    const k = cellKey(gx, gz);
    let bucket = destructibleGrid.get(k);
    if (!bucket) {
      bucket = [];
      destructibleGrid.set(k, bucket);
    }
    bucket.push(item);
  };

  // Bucket micro-props for single-pass InstancedMesh construction
  const streetlampProps: Array<{ x: number; z: number; yaw: number }> = [];
  const trafficLightProps: Array<{ x: number; z: number; yaw: number }> = [];
  const umbrellaProps: Array<{ x: number; z: number; colHex: number }> = [];
  const hydrantProps: Array<{ x: number; z: number }> = [];
  const containerProps: Array<{ x: number; z: number; yaw: number; w: number; h: number; d: number; colHex: number }> = [];
  const boxProps: Array<{
    x: number;
    y: number;
    z: number;
    yaw: number;
    w: number;
    h: number;
    d: number;
    colHex: number;
    destructible: boolean;
  }> = [];
  const cylProps: Array<{
    x: number;
    y: number;
    z: number;
    yaw: number;
    w: number;
    h: number;
    colHex: number;
    destructible: boolean;
  }> = [];

  const buildHeroOrBucketProp = (p: MasterProp2D, idx: number): void => {
    const colHex = parseHexColor(p.color, 0xcbd5e1);
    const yaw = -(p.angle ?? 0);

    if (p.kind === 'gantry_crane') {
      const cg = new THREE.Group();
      const yellowMat = new THREE.MeshStandardMaterial({ color: colHex, roughness: 0.5, flatShading: true });
      const legGeo = new THREE.BoxGeometry(0.9, 14, 0.9);
      for (const [lx, lz] of [[-5, -4], [5, -4], [-5, 4], [5, 4]]) {
        const leg = new THREE.Mesh(legGeo, yellowMat);
        leg.position.set(lx, 7, lz);
        leg.castShadow = true;
        cg.add(leg);
      }
      const boom = new THREE.Mesh(new THREE.BoxGeometry(36, 1.8, 3.2), yellowMat);
      boom.position.set(10, 14.5, 0);
      boom.castShadow = true;
      cg.add(boom);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.4, 2.8), darkPoleMat);
      cab.position.set(12, 12.2, 0);
      cg.add(cab);
      cg.position.set(p.x, 0, p.z);
      cg.rotation.y = yaw;
      group.add(cg);
      return;
    }

    if (p.kind === 'moored_boat') {
      const bg = new THREE.Group();
      const bw = p.w ?? 8;
      const bd = p.d ?? 22;
      const hull = new THREE.Mesh(
        new THREE.BoxGeometry(bw, 2.4, bd),
        new THREE.MeshStandardMaterial({ color: colHex, roughness: 0.65, flatShading: true }),
      );
      hull.position.y = 1.2;
      hull.castShadow = true;
      const bridge = new THREE.Mesh(
        new THREE.BoxGeometry(bw * 0.72, 3.4, bd * 0.25),
        new THREE.MeshStandardMaterial({ color: 0xf1f5f9, flatShading: true }),
      );
      bridge.position.set(0, 3.8, -bd * 0.25);
      bridge.castShadow = true;
      bg.add(hull, bridge);
      bg.position.set(p.x, 0, p.z);
      bg.rotation.y = yaw;
      group.add(bg);
      return;
    }

    if (p.kind === 'highway_gantry') {
      const gg = new THREE.Group();
      const span = p.w ?? 22;
      for (const side of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, 8.2, 0.9), darkPoleMat);
        post.position.set(side * (span * 0.5 + 0.9), 4.1, 0);
        gg.add(post);
      }
      const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 2.4, 0.7, 0.7), darkPoleMat);
      beam.position.set(0, 8.0, 0);
      gg.add(beam);
      const signTex = createHighwaySignTexture(p.label ?? 'BAYVIEW EXPRESSWAY');
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(Math.min(14, span * 0.65), 2.8, 0.35),
        new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.45 }),
      );
      sign.position.set(0, 8.0, 0);
      gg.add(sign);
      gg.position.set(p.x, HIGHWAY_ELEVATION, p.z);
      gg.rotation.y = yaw;
      group.add(gg);
      return;
    }

    if (p.kind === 'fountain') {
      const r = (p.w ?? 6) * 0.5;
      const fg = new THREE.Group();
      const rim = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r * 1.08, 1.0, 18),
        new THREE.MeshStandardMaterial({ map: textures.sidewalk, color: 0xe6e1d6, roughness: 0.72 }),
      );
      rim.position.y = 0.5;
      const pool = new THREE.Mesh(
        new THREE.CylinderGeometry(r * 0.84, r * 0.84, 1.06, 18),
        new THREE.MeshStandardMaterial({ map: textures.water, color: 0x7dd3fc, roughness: 0.14, metalness: 0.3 }),
      );
      pool.position.y = 0.52;
      fg.add(rim, pool);
      fg.position.set(p.x, 0, p.z);
      group.add(fg);
      physics.createStaticBox(`m_fountain_${idx}`, 'building', p.x, 0.8, p.z, r * 0.9, 0.8, r * 0.9);
      return;
    }

    if (p.kind === 'gazebo') {
      const r = (p.w ?? 6) * 0.5;
      const gz = new THREE.Group();
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(r, 2.2, 10),
        new THREE.MeshStandardMaterial({ map: textures.roofTerracotta, bumpMap: textures.roofBump, bumpScale: 0.12, roughness: 0.78 }),
      );
      roof.position.y = 4.0;
      roof.castShadow = true;
      gz.add(roof);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 3.0, 8), poolBorderMat);
        post.position.set(Math.cos(a) * r * 0.74, 1.5, Math.sin(a) * r * 0.74);
        gz.add(post);
      }
      gz.position.set(p.x, 0, p.z);
      group.add(gz);
      return;
    }

    if (p.kind === 'shipping_container' || p.kind === 'semi_trailer') {
      const cw = p.w ?? 3.0;
      const cd = p.d ?? 9.0;
      const ch = p.kind === 'semi_trailer' ? 3.5 : 3.2;
      containerProps.push({ x: p.x, z: p.z, yaw, w: cw, h: ch, d: cd, colHex });
      const rbDesc = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(p.x, ch * 0.5, p.z)
        .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
      const body = physics.world.createRigidBody(rbDesc);
      const col = physics.world.createCollider(physics.rapier.ColliderDesc.cuboid(cw * 0.48, ch * 0.5, cd * 0.48), body);
      physics.registerTag(col.handle, { kind: 'building', id: `m_cont_${idx}` });
      return;
    }

    if (p.kind === 'streetlamp') {
      streetlampProps.push({ x: p.x, z: p.z, yaw });
      return;
    }
    if (p.kind === 'traffic_light') {
      trafficLightProps.push({ x: p.x, z: p.z, yaw });
      return;
    }
    if (p.kind === 'umbrella_table') {
      umbrellaProps.push({ x: p.x, z: p.z, colHex });
      return;
    }
    if (p.kind === 'fire_hydrant') {
      hydrantProps.push({ x: p.x, z: p.z });
      return;
    }

    const pw = Math.max(0.55, Math.min(2.4, p.w ?? 0.9));
    const pd = Math.max(0.55, Math.min(2.4, p.d ?? 0.9));
    const ph = p.kind === 'gas_pump' ? 1.8 : p.kind === 'bench' ? 0.85 : p.kind === 'stop_sign' ? 2.4 : 1.05;
    const isCyl = p.kind === 'barrel' || p.kind === 'trash_bin' || p.kind === 'bollard' || p.kind === 'barrel_cluster';
    if (isCyl) {
      cylProps.push({ x: p.x, y: ph * 0.5, z: p.z, yaw, w: pw, h: ph, colHex, destructible: p.destructible !== false });
    } else {
      boxProps.push({ x: p.x, y: ph * 0.5, z: p.z, yaw, w: pw, h: ph, d: pd, colHex, destructible: p.destructible !== false });
    }
  };

  let propIdx = 0;
  for (const d of allDistricts) {
    for (const p of d.props) {
      buildHeroOrBucketProp(p, propIdx++);
    }
  }

  // Instantiate all micro-prop & picket-fence batches (~2,000 draw calls -> 11 draw calls!)
  if (picketPlacements.length > 0) {
    const pInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), fenceMats.picket_fence, picketPlacements.length);
    pInst.receiveShadow = true;
    picketPlacements.forEach((pk, i) => {
      dummy.position.set(pk.x, pk.y, pk.z);
      dummy.rotation.set(0, pk.yaw, 0);
      dummy.scale.set(pk.sx, pk.sy, pk.sz);
      dummy.updateMatrix();
      pInst.setMatrixAt(i, dummy.matrix);
      registerInstDestructible({
        meshes: [pInst],
        instIdx: i,
        x: pk.x, y: pk.y, z: pk.z,
        sx: pk.sx, sy: pk.sy, sz: pk.sz,
        rx: 0, ry: pk.yaw, rz: 0,
        radius: pk.radius,
        color: 0xf4f2ec,
        destroyed: false, active: false,
        vx: 0, vy: 0, vz: 0, rvx: 0, rvy: 0, rvz: 0, life: 2.6,
      });
    });
    pInst.instanceMatrix.needsUpdate = true;
    group.add(pInst);
  }

  if (containerProps.length > 0) {
    const cInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), containerMat, containerProps.length);
    cInst.castShadow = true;
    cInst.receiveShadow = true;
    containerProps.forEach((c, i) => {
      dummy.position.set(c.x, c.h * 0.5, c.z);
      dummy.rotation.set(0, c.yaw, 0);
      dummy.scale.set(c.w, c.h, c.d);
      dummy.updateMatrix();
      cInst.setMatrixAt(i, dummy.matrix);
      tmpCol.setHex(c.colHex);
      cInst.setColorAt(i, tmpCol);
    });
    cInst.instanceMatrix.needsUpdate = true;
    if (cInst.instanceColor) cInst.instanceColor.needsUpdate = true;
    group.add(cInst);
  }

  if (streetlampProps.length > 0) {
    const poleGeo = buildStreetlampPoleGeo();
    const headGeo = new THREE.SphereGeometry(0.28, 8, 6);
    headGeo.translate(0, 4.72, 0.85);
    const poleInst = new THREE.InstancedMesh(poleGeo, darkPoleMat, streetlampProps.length);
    const headInst = new THREE.InstancedMesh(headGeo, lampGlowMat, streetlampProps.length);
    streetlampProps.forEach((s, i) => {
      dummy.position.set(s.x, 0, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);
      headInst.setMatrixAt(i, dummy.matrix);
      registerInstDestructible({
        meshes: [poleInst, headInst],
        instIdx: i,
        x: s.x, y: 0, z: s.z,
        sx: 1, sy: 1, sz: 1,
        rx: 0, ry: s.yaw, rz: 0,
        radius: 0.85,
        color: 0xffd57a,
        destroyed: false, active: false,
        vx: 0, vy: 0, vz: 0, rvx: 0, rvy: 0, rvz: 0, life: 2.6,
      });
    });
    poleInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    group.add(poleInst, headInst);
  }

  if (trafficLightProps.length > 0) {
    const poleGeo = buildStreetlampPoleGeo();
    const headGeo = new THREE.BoxGeometry(0.45, 0.85, 0.35);
    headGeo.translate(0, 4.55, 0.85);
    const poleInst = new THREE.InstancedMesh(poleGeo, darkPoleMat, trafficLightProps.length);
    const headInst = new THREE.InstancedMesh(headGeo, trafficHeadMat, trafficLightProps.length);
    trafficLightProps.forEach((s, i) => {
      dummy.position.set(s.x, 0, s.z);
      dummy.rotation.set(0, s.yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleInst.setMatrixAt(i, dummy.matrix);
      headInst.setMatrixAt(i, dummy.matrix);
      registerInstDestructible({
        meshes: [poleInst, headInst],
        instIdx: i,
        x: s.x, y: 0, z: s.z,
        sx: 1, sy: 1, sz: 1,
        rx: 0, ry: s.yaw, rz: 0,
        radius: 0.85,
        color: 0xef4444,
        destroyed: false, active: false,
        vx: 0, vy: 0, vz: 0, rvx: 0, rvy: 0, rvz: 0, life: 2.6,
      });
    });
    poleInst.instanceMatrix.needsUpdate = true;
    headInst.instanceMatrix.needsUpdate = true;
    group.add(poleInst, headInst);
  }

  if (umbrellaProps.length > 0) {
    const stemGeo = new THREE.CylinderGeometry(0.05, 0.07, 2.2, 6);
    stemGeo.translate(0, 1.1, 0);
    const topGeo = new THREE.ConeGeometry(1.42, 0.58, 10);
    topGeo.translate(0, 2.25, 0);
    const stemInst = new THREE.InstancedMesh(stemGeo, darkPoleMat, umbrellaProps.length);
    const topInst = new THREE.InstancedMesh(topGeo, umbrellaTopMat, umbrellaProps.length);
    umbrellaProps.forEach((u, i) => {
      dummy.position.set(u.x, 0, u.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stemInst.setMatrixAt(i, dummy.matrix);
      topInst.setMatrixAt(i, dummy.matrix);
      tmpCol.setHex(u.colHex);
      topInst.setColorAt(i, tmpCol);
      registerInstDestructible({
        meshes: [stemInst, topInst],
        instIdx: i,
        x: u.x, y: 0, z: u.z,
        sx: 1, sy: 1, sz: 1,
        rx: 0, ry: 0, rz: 0,
        radius: 1.0,
        color: u.colHex,
        destroyed: false, active: false,
        vx: 0, vy: 0, vz: 0, rvx: 0, rvy: 0, rvz: 0, life: 2.6,
      });
    });
    stemInst.instanceMatrix.needsUpdate = true;
    topInst.instanceMatrix.needsUpdate = true;
    if (topInst.instanceColor) topInst.instanceColor.needsUpdate = true;
    group.add(stemInst, topInst);
  }

  if (hydrantProps.length > 0) {
    const hInst = new THREE.InstancedMesh(buildFireHydrantGeo(), hydrantMat, hydrantProps.length);
    hydrantProps.forEach((h, i) => {
      dummy.position.set(h.x, 0, h.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hInst.setMatrixAt(i, dummy.matrix);
      registerInstDestructible({
        meshes: [hInst],
        instIdx: i,
        x: h.x, y: 0, z: h.z,
        sx: 1, sy: 1, sz: 1,
        rx: 0, ry: 0, rz: 0,
        radius: 0.75,
        color: 0x38bdf8,
        destroyed: false, active: false,
        vx: 0, vy: 0, vz: 0, rvx: 0, rvy: 0, rvz: 0, life: 2.6,
      });
    });
    hInst.instanceMatrix.needsUpdate = true;
    group.add(hInst);
  }

  if (boxProps.length > 0) {
    const bInst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), genericPropMat, boxProps.length);
    boxProps.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(0, b.yaw, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      bInst.setMatrixAt(i, dummy.matrix);
      tmpCol.setHex(b.colHex);
      bInst.setColorAt(i, tmpCol);
      if (b.destructible) {
        registerInstDestructible({
          meshes: [bInst],
          instIdx: i,
          x: b.x, y: b.y, z: b.z,
          sx: b.w, sy: b.h, sz: b.d,
          rx: 0, ry: b.yaw, rz: 0,
          radius: Math.max(0.75, Math.max(b.w, b.d) * 0.55),
          color: b.colHex,
          destroyed: false, active: false,
          vx: 0, vy: 0, vz: 0, rvx: 0, rvy: 0, rvz: 0, life: 2.6,
        });
      }
    });
    bInst.instanceMatrix.needsUpdate = true;
    if (bInst.instanceColor) bInst.instanceColor.needsUpdate = true;
    group.add(bInst);
  }

  if (cylProps.length > 0) {
    const cyPInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.48, 1, 10), genericPropMat, cylProps.length);
    cylProps.forEach((c, i) => {
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.yaw, 0);
      dummy.scale.set(c.w, c.h, c.w);
      dummy.updateMatrix();
      cyPInst.setMatrixAt(i, dummy.matrix);
      tmpCol.setHex(c.colHex);
      cyPInst.setColorAt(i, tmpCol);
      if (c.destructible) {
        registerInstDestructible({
          meshes: [cyPInst],
          instIdx: i,
          x: c.x, y: c.y, z: c.z,
          sx: c.w, sy: c.h, sz: c.w,
          rx: 0, ry: c.yaw, rz: 0,
          radius: Math.max(0.75, c.w * 0.55),
          color: c.colHex,
          destroyed: false, active: false,
          vx: 0, vy: 0, vz: 0, rvx: 0, rvy: 0, rvz: 0, life: 2.6,
        });
      }
    });
    cyPInst.instanceMatrix.needsUpdate = true;
    if (cyPInst.instanceColor) cyPInst.instanceColor.needsUpdate = true;
    group.add(cyPInst);
  }

  // === 9. REPAIR STATIONS & OUTER 560m PERIMETER WALL ===
  const repairPadMat = new THREE.MeshBasicMaterial({ color: 0x10b981, transparent: true, opacity: 0.42, depthWrite: false });
  const repairRingMat = new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.9, depthWrite: false });

  for (const rs of blueprint.repairStations) {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(rs.radius * 0.65, 24), repairPadMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(rs.x, 0.06, rs.z);
    group.add(pad);

    const ring = new THREE.Mesh(new THREE.RingGeometry(rs.radius * 0.62, rs.radius * 0.75, 24), repairRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rs.x, 0.065, rs.z);
    group.add(ring);

    const crossGroup = new THREE.Group();
    const crossMat = new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 1.4 });
    crossGroup.add(
      new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.65, 0.48), crossMat),
      new THREE.Mesh(new THREE.BoxGeometry(0.65, 2.2, 0.48), crossMat),
    );
    crossGroup.position.set(rs.x, 3.2, rs.z);
    group.add(crossGroup);
    repairBeacons.push(crossGroup);
  }

  const half = blueprint.worldHalf - 6;
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.78, flatShading: true });
  const walls: Array<[number, number, number, number]> = [
    [0, -half, half * 2, 2.2],
    [0, half, half * 2, 2.2],
    [-half, 0, 2.2, half * 2],
    [half, 0, 2.2, half * 2],
  ];
  walls.forEach(([wx, wz, ww, wd], i) => {
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(ww, 2.2, wd), wallMat);
    wallMesh.position.set(wx, 1.1, wz);
    group.add(wallMesh);
    physics.createStaticBox(`m_world_wall_${i}`, 'building', wx, 1.1, wz, ww * 0.5, 1.1, wd * 0.5);
  });

  // === 10. SPATIAL HASH GRIDS & O(1) RUNTIME UPDATE HELPERS ===
  // Index all solid walls, soft hedges & bushes into 24m cells (60x faster per-tick AI queries!)
  const solidGrid = new Map<number, typeof solidSegments>();
  const softSegGrid = new Map<number, typeof softSegments>();
  const softCircleGrid = new Map<number, typeof softCircles>();

  const insertSegIntoGrid = <T extends { ax: number; az: number; bx: number; bz: number }>(
    grid: Map<number, T[]>,
    seg: T,
  ): void => {
    const minGx = Math.floor((Math.min(seg.ax, seg.bx) - 5) / CELL_SIZE);
    const maxGx = Math.floor((Math.max(seg.ax, seg.bx) + 5) / CELL_SIZE);
    const minGz = Math.floor((Math.min(seg.az, seg.bz) - 5) / CELL_SIZE);
    const maxGz = Math.floor((Math.max(seg.az, seg.bz) + 5) / CELL_SIZE);
    for (let gx = minGx; gx <= maxGx; gx++) {
      for (let gz = minGz; gz <= maxGz; gz++) {
        const k = cellKey(gx, gz);
        let arr = grid.get(k);
        if (!arr) {
          arr = [];
          grid.set(k, arr);
        }
        arr.push(seg);
      }
    }
  };

  for (const s of solidSegments) insertSegIntoGrid(solidGrid, s);
  for (const s of softSegments) insertSegIntoGrid(softSegGrid, s);
  for (const c of softCircles) {
    const gx = Math.floor(c.x / CELL_SIZE);
    const gz = Math.floor(c.z / CELL_SIZE);
    const k = cellKey(gx, gz);
    let arr = softCircleGrid.get(k);
    if (!arr) {
      arr = [];
      softCircleGrid.set(k, arr);
    }
    arr.push(c);
  }

  const dirtyInstMeshes = new Set<THREE.InstancedMesh>();
  const zeroMat4 = new THREE.Matrix4().makeScale(0, 0, 0);

  const updateDestructibles = (
    vehicles: Array<{ x: number; z: number; vx: number; vz: number; isPlayer: boolean }>,
    dt: number,
    onPlayerSmash: () => void,
  ): void => {
    // 1. O(1) spatial hash hit checks around each vehicle (~4 nearby props instead of 1,100!)
    for (let vi = 0; vi < vehicles.length; vi++) {
      const v = vehicles[vi];
      const baseGx = Math.floor(v.x / CELL_SIZE);
      const baseGz = Math.floor(v.z / CELL_SIZE);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const cell = destructibleGrid.get(cellKey(baseGx + ox, baseGz + oz));
          if (!cell) continue;
          for (let ci = 0; ci < cell.length; ci++) {
            const prop = cell[ci];
            if (prop.destroyed) continue;
            const dx = prop.x - v.x;
            const dz = prop.z - v.z;
            const hitDist = prop.radius + 1.6;
            if (dx * dx + dz * dz < hitDist * hitDist) {
              prop.destroyed = true;
              prop.active = true;
              const speed = Math.hypot(v.vx, v.vz);
              const launch = Math.max(8, speed * 0.9);
              const len = Math.hypot(dx, dz) || 1;
              prop.vx = (dx / len) * launch + v.vx * 0.4;
              prop.vy = 6 + Math.random() * 5;
              prop.vz = (dz / len) * launch + v.vz * 0.4;
              prop.rvx = (Math.random() - 0.5) * 14;
              prop.rvy = (Math.random() - 0.5) * 10;
              prop.rvz = (Math.random() - 0.5) * 14;
              activeFlying.push(prop);
              events.emit('prop_destroyed', { point: { x: prop.x, y: 1.0, z: prop.z }, color: prop.color });
              if (v.isPlayer) onPlayerSmash();
            }
          }
        }
      }
    }

    // 2. Animate ONLY currently airborne smashed props (0 work when nothing is flying!)
    if (activeFlying.length === 0) return;
    dirtyInstMeshes.clear();

    for (let i = activeFlying.length - 1; i >= 0; i--) {
      const prop = activeFlying[i];
      prop.life -= dt;
      if (prop.life <= 0) {
        prop.active = false;
        for (const m of prop.meshes) {
          m.setMatrixAt(prop.instIdx, zeroMat4);
          dirtyInstMeshes.add(m);
        }
        activeFlying.splice(i, 1);
        continue;
      }

      prop.vy -= 24 * dt;
      prop.x += prop.vx * dt;
      prop.y += prop.vy * dt;
      prop.z += prop.vz * dt;
      if (prop.y < 0.35) {
        prop.y = 0.35;
        prop.vy *= -0.35;
        prop.vx *= 0.72;
        prop.vz *= 0.72;
      }
      prop.rx += prop.rvx * dt;
      prop.ry += prop.rvy * dt;
      prop.rz += prop.rvz * dt;
      const sc = prop.life < 0.6 ? Math.max(0.01, prop.life / 0.6) : 1;

      dummy.position.set(prop.x, prop.y, prop.z);
      dummy.rotation.set(prop.rx, prop.ry, prop.rz);
      dummy.scale.set(prop.sx * sc, prop.sy * sc, prop.sz * sc);
      dummy.updateMatrix();
      for (const m of prop.meshes) {
        m.setMatrixAt(prop.instIdx, dummy.matrix);
        dirtyInstMeshes.add(m);
      }
    }

    for (const m of dirtyInstMeshes) {
      m.instanceMatrix.needsUpdate = true;
    }
  };

  const segmentIntersectsAABB = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    box: OccluderBuilding,
  ): boolean => {
    let tmin = 0;
    let tmax = 1;
    const axes: Array<[number, number, number, number]> = [
      [ax, bx - ax, box.minX, box.maxX],
      [ay, by - ay, box.minY, box.maxY],
      [az, bz - az, box.minZ, box.maxZ],
    ];
    for (const [origin, dir, minB, maxB] of axes) {
      if (Math.abs(dir) < 1e-6) {
        if (origin < minB || origin > maxB) return false;
      } else {
        let t1 = (minB - origin) / dir;
        let t2 = (maxB - origin) / dir;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return false;
      }
    }
    return true;
  };

  const updateOcclusion = (
    camPos: THREE.Vector3,
    targets: Array<{ x: number; y: number; z: number }>,
    dt: number,
  ): void => {
    const fadeSpeed = 12 * dt;
    for (const b of occluders) {
      let occluded = false;
      for (const t of targets) {
        if (
          b.isCanopy &&
          t.x >= b.minX &&
          t.x <= b.maxX &&
          t.z >= b.minZ &&
          t.z <= b.maxZ
        ) {
          occluded = true;
          break;
        }
        if (segmentIntersectsAABB(camPos.x, camPos.y, camPos.z, t.x, t.y + 0.8, t.z, b)) {
          occluded = true;
          break;
        }
      }
      const targetOpacity = occluded ? (b.isCanopy ? 0.12 : 0.2) : 1.0;
      if (Math.abs(b.opacity - targetOpacity) > 0.005) {
        b.opacity += (targetOpacity - b.opacity) * Math.min(1, fadeSpeed);
        const isTrans = b.isCanopy ? true : b.opacity < 0.98;
        for (const mat of b.materials) {
          if (mat.transparent !== isTrans) {
            mat.transparent = isTrans;
            mat.needsUpdate = true;
          }
          mat.opacity = b.opacity;
          mat.depthWrite = b.opacity >= 0.98;
        }
        if (b.meshes) {
          const cast = b.opacity > 0.65;
          for (const m of b.meshes) m.castShadow = cast;
        }
      }
    }
  };

  const updateWorldAnimations = (time: number): void => {
    for (const beacon of repairBeacons) {
      beacon.rotation.y = time * 1.8;
      beacon.position.y = 3.2 + Math.sin(time * 3.2) * 0.35;
    }
    textures.water.offset.y = (time * 0.045) % 1;
    textures.water.offset.x = Math.sin(time * 0.35) * 0.03;
    waterMat.roughness = 0.16 + Math.sin(time * 1.8) * 0.04;
  };

  const sampleSoftObstacle = (x: number, z: number, vehicleRadius = 1.15): SoftObstacleHit | null => {
    let best: SoftObstacleHit | null = null;
    const baseGx = Math.floor(x / CELL_SIZE);
    const baseGz = Math.floor(z / CELL_SIZE);

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const k = cellKey(baseGx + ox, baseGz + oz);
        const segs = softSegGrid.get(k);
        if (segs) {
          for (let i = 0; i < segs.length; i++) {
            const s = segs[i];
            const dx = s.bx - s.ax;
            const dz = s.bz - s.az;
            const lenSq = dx * dx + dz * dz || 1;
            const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / lenSq));
            const cx = s.ax + dx * t;
            const cz = s.az + dz * t;
            const hitR = s.halfWidth + vehicleRadius;
            const distSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
            if (distSq <= hitR * hitR && (!best || s.dragRate > best.dragRate)) {
              best = { dragRate: s.dragRate, color: s.color, kind: s.kind };
            }
          }
        }
        const circles = softCircleGrid.get(k);
        if (circles) {
          for (let i = 0; i < circles.length; i++) {
            const c = circles[i];
            const hitR = c.radius + vehicleRadius;
            const distSq = (x - c.x) * (x - c.x) + (z - c.z) * (z - c.z);
            if (distSq <= hitR * hitR && (!best || c.dragRate > best.dragRate)) {
              best = { dragRate: c.dragRate, color: c.color, kind: c.kind };
            }
          }
        }
      }
    }

    return best;
  };

  const sampleObstacleAvoidance = (
    x: number,
    z: number,
    fwdX: number,
    fwdZ: number,
    lookDist = 14,
    avoidFoliage = true,
  ): ObstacleAvoidanceSample => {
    let pushX = 0;
    let pushZ = 0;
    let hardWallAhead = false;

    const probeX = x + fwdX * Math.min(7.5, lookDist * 0.5);
    const probeZ = z + fwdZ * Math.min(7.5, lookDist * 0.5);
    const baseGx = Math.floor(probeX / CELL_SIZE);
    const baseGz = Math.floor(probeZ / CELL_SIZE);

    const accumulateSeg = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      halfW: number,
      clearance: number,
      weight: number,
      isHard: boolean,
    ) => {
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((probeX - ax) * dx + (probeZ - az) * dz) / lenSq));
      const cx = ax + dx * t;
      const cz = az + dz * t;
      const rx = probeX - cx;
      const rz = probeZ - cz;
      const dist = Math.hypot(rx, rz);
      const maxD = halfW + clearance;
      if (dist < maxD) {
        const urgency = 1 - dist / maxD;
        const inv = dist > 0.01 ? 1 / dist : 1;
        pushX += rx * inv * urgency * weight;
        pushZ += rz * inv * urgency * weight;
        if (isHard && dist < halfW + 2.3) {
          hardWallAhead = true;
        }
      }
    };

    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const k = cellKey(baseGx + ox, baseGz + oz);
        const solids = solidGrid.get(k);
        if (solids) {
          for (let i = 0; i < solids.length; i++) {
            const s = solids[i];
            accumulateSeg(s.ax, s.az, s.bx, s.bz, s.halfWidth, 4.6, 2.2, true);
          }
        }
        if (avoidFoliage) {
          const softs = softSegGrid.get(k);
          if (softs) {
            for (let i = 0; i < softs.length; i++) {
              const s = softs[i];
              accumulateSeg(s.ax, s.az, s.bx, s.bz, s.halfWidth, 3.6, 1.1, false);
            }
          }
          const circles = softCircleGrid.get(k);
          if (circles) {
            for (let i = 0; i < circles.length; i++) {
              const c = circles[i];
              const rx = probeX - c.x;
              const rz = probeZ - c.z;
              const maxD = c.radius + 3.0;
              const distSq = rx * rx + rz * rz;
              if (distSq < maxD * maxD) {
                const dist = Math.sqrt(distSq);
                const urgency = 1 - dist / maxD;
                const inv = dist > 0.01 ? 1 / dist : 1;
                pushX += rx * inv * urgency * 0.9;
                pushZ += rz * inv * urgency * 0.9;
              }
            }
          }
        }
      }
    }

    return { pushX, pushZ, hardWallAhead };
  };

  return {
    group,
    destructibles,
    emissiveMaterials,
    repairStations: blueprint.repairStations,
    bounds: half,
    updateDestructibles,
    updateOcclusion,
    updateWorldAnimations,
    sampleSoftObstacle,
    sampleObstacleAvoidance,
  };
}
