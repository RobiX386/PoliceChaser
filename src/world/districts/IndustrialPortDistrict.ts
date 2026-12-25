import * as THREE from 'three';
import type { DistrictBuildContext } from '../map/OrganicCityBuilder';
import type { Vec2, Vec3 } from '../map/CityBlueprint';

// ============================================================================
// Deterministic RNG & Geometry Helpers
// ============================================================================

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Box2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

class PlacementTracker {
  private readonly boxes: Box2D[] = [];

  reserve(x: number, z: number, halfW: number, halfD: number): void {
    this.boxes.push({
      minX: x - halfW,
      maxX: x + halfW,
      minZ: z - halfD,
      maxZ: z + halfD,
    });
  }

  overlaps(x: number, z: number, halfW: number, halfD: number, pad = 0): boolean {
    const minX = x - halfW - pad;
    const maxX = x + halfW + pad;
    const minZ = z - halfD - pad;
    const maxZ = z + halfD + pad;
    for (const b of this.boxes) {
      if (minX < b.maxX && maxX > b.minX && minZ < b.maxZ && maxZ > b.minZ) {
        return true;
      }
    }
    return false;
  }
}

function addRotatedStaticBox(
  ctx: DistrictBuildContext,
  id: string,
  x: number,
  y: number,
  z: number,
  hx: number,
  hy: number,
  hz: number,
  yaw: number,
): void {
  const rb = ctx.physics.rapier.RigidBodyDesc.fixed()
    .setTranslation(x, y, z)
    .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
  const body = ctx.physics.world.createRigidBody(rb);
  const col = ctx.physics.world.createCollider(
    ctx.physics.rapier.ColliderDesc.cuboid(hx, hy, hz).setRestitution(0.25).setFriction(0.15),
    body,
  );
  ctx.physics.registerTag(col.handle, { kind: 'building', id });
}

function createBeamBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  thicknessX: number,
  thicknessZ: number,
  material: THREE.Material,
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(thicknessX, len, thicknessZ), material);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// ============================================================================
// Procedural Canvas Textures (Highway Signs, Hazard Stripes, Crates, Signage)
// ============================================================================

function createHazardChevronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx2d = c.getContext('2d');
  if (ctx2d) {
    ctx2d.fillStyle = '#f59e0b';
    ctx2d.fillRect(0, 0, 256, 64);
    ctx2d.fillStyle = '#18181b';
    for (let x = -64; x < 320; x += 32) {
      ctx2d.beginPath();
      ctx2d.moveTo(x, 64);
      ctx2d.lineTo(x + 16, 64);
      ctx2d.lineTo(x + 40, 0);
      ctx2d.lineTo(x + 24, 0);
      ctx2d.closePath();
      ctx2d.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 1);
  tex.anisotropy = 8;
  return tex;
}

function createWarehouseSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx2d = c.getContext('2d');
  if (ctx2d) {
    ctx2d.fillStyle = '#1e293b';
    ctx2d.fillRect(0, 0, 512, 128);

    ctx2d.strokeStyle = '#f59e0b';
    ctx2d.lineWidth = 8;
    ctx2d.strokeRect(6, 6, 500, 116);

    ctx2d.fillStyle = '#f8fafc';
    ctx2d.font = '900 44px Segoe UI, Arial, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText(title, 256, 48);

    ctx2d.fillStyle = '#fbbf24';
    ctx2d.font = '700 22px Segoe UI, Arial, sans-serif';
    ctx2d.fillText(subtitle, 256, 94);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createCrateTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx2d = c.getContext('2d');
  if (ctx2d) {
    ctx2d.fillStyle = '#b98249';
    ctx2d.fillRect(0, 0, 128, 128);

    // Horizontal planks
    ctx2d.strokeStyle = '#7c4f24';
    ctx2d.lineWidth = 3;
    for (let y = 24; y < 128; y += 26) {
      ctx2d.beginPath();
      ctx2d.moveTo(0, y);
      ctx2d.lineTo(128, y);
      ctx2d.stroke();
    }

    // Outer wooden frame
    ctx2d.strokeStyle = '#d4a36a';
    ctx2d.lineWidth = 14;
    ctx2d.strokeRect(7, 7, 114, 114);
    ctx2d.strokeStyle = '#6b421c';
    ctx2d.lineWidth = 3;
    ctx2d.strokeRect(14, 14, 100, 100);

    // Diagonal bracing plank
    ctx2d.strokeStyle = '#cda067';
    ctx2d.lineWidth = 12;
    ctx2d.beginPath();
    ctx2d.moveTo(16, 112);
    ctx2d.lineTo(112, 16);
    ctx2d.stroke();
    ctx2d.strokeStyle = '#6b421c';
    ctx2d.lineWidth = 2;
    ctx2d.strokeRect(1, 1, 126, 126);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createHighwaySignTexture(
  primaryLine: string,
  secondaryLine: string,
  exitBadge: string,
  arrowDir: 'down' | 'right' | 'left',
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx2d = c.getContext('2d');
  if (ctx2d) {
    // Classic highway reflective green
    ctx2d.fillStyle = '#0c6b43';
    ctx2d.fillRect(0, 0, 512, 192);

    // Subtle reflective gradient sheen
    const grad = ctx2d.createLinearGradient(0, 0, 0, 192);
    grad.addColorStop(0, 'rgba(255,255,255,0.08)');
    grad.addColorStop(1, 'rgba(0,0,0,0.12)');
    ctx2d.fillStyle = grad;
    ctx2d.fillRect(0, 0, 512, 192);

    // Crisp rounded white highway border
    ctx2d.strokeStyle = '#f8fafc';
    ctx2d.lineWidth = 7;
    ctx2d.strokeRect(10, 10, 492, 172);

    // Top-right EXIT badge
    if (exitBadge) {
      ctx2d.fillStyle = '#facc15';
      ctx2d.fillRect(356, 16, 136, 36);
      ctx2d.fillStyle = '#111827';
      ctx2d.font = '900 22px Segoe UI, Arial, sans-serif';
      ctx2d.textAlign = 'center';
      ctx2d.textBaseline = 'middle';
      ctx2d.fillText(exitBadge, 424, 35);
    }

    // Route shield on top-left
    ctx2d.fillStyle = '#1d4ed8';
    ctx2d.fillRect(24, 22, 66, 42);
    ctx2d.fillStyle = '#dc2626';
    ctx2d.fillRect(24, 22, 66, 12);
    ctx2d.strokeStyle = '#f8fafc';
    ctx2d.lineWidth = 3;
    ctx2d.strokeRect(24, 22, 66, 42);
    ctx2d.fillStyle = '#ffffff';
    ctx2d.font = '900 20px Segoe UI, Arial, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText('I-95', 57, 49);

    // Main destination text
    ctx2d.fillStyle = '#ffffff';
    ctx2d.font = '900 40px Segoe UI, Arial, sans-serif';
    ctx2d.textAlign = 'center';
    ctx2d.textBaseline = 'middle';
    ctx2d.fillText(primaryLine, 265, 84);

    // Secondary line
    ctx2d.fillStyle = '#e2e8f0';
    ctx2d.font = '700 24px Segoe UI, Arial, sans-serif';
    ctx2d.fillText(secondaryLine, 256, 126);

    // Crisp directional arrow along bottom
    ctx2d.fillStyle = '#ffffff';
    ctx2d.save();
    ctx2d.translate(256, 158);
    if (arrowDir === 'down') {
      ctx2d.fillRect(-10, -14, 20, 14);
      ctx2d.beginPath();
      ctx2d.moveTo(-24, 0);
      ctx2d.lineTo(24, 0);
      ctx2d.lineTo(0, 18);
      ctx2d.closePath();
      ctx2d.fill();
    } else if (arrowDir === 'right') {
      ctx2d.fillRect(-26, -7, 30, 14);
      ctx2d.beginPath();
      ctx2d.moveTo(4, -16);
      ctx2d.lineTo(28, 0);
      ctx2d.lineTo(4, 16);
      ctx2d.closePath();
      ctx2d.fill();
    } else {
      ctx2d.fillRect(-4, -7, 30, 14);
      ctx2d.beginPath();
      ctx2d.moveTo(-4, -16);
      ctx2d.lineTo(-28, 0);
      ctx2d.lineTo(-4, 16);
      ctx2d.closePath();
      ctx2d.fill();
    }
    ctx2d.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ============================================================================
// Landmark 1: Iconic Towering Harbor Gantry Crane (lm_port_crane)
// ============================================================================

function buildHarborGantryCrane(
  ctx: DistrictBuildContext,
  hazardTex: THREE.CanvasTexture,
): void {
  const lm = ctx.blueprint.landmarks.find((l) => l.id === 'lm_port_crane') ?? {
    id: 'lm_port_crane',
    kind: 'port_crane' as const,
    district: 'industrial' as const,
    x: -96,
    z: 195,
    width: 22,
    depth: 36,
    rotationY: 0,
  };

  const craneGroup = new THREE.Group();
  craneGroup.position.set(lm.x, 0, lm.z);

  const yellowMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.45,
    metalness: 0.35,
    flatShading: true,
  });
  const orangeMat = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    roughness: 0.48,
    metalness: 0.32,
    flatShading: true,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x2d3748,
    roughness: 0.55,
    metalness: 0.65,
  });
  const cableMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.4,
    metalness: 0.8,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.6,
  });
  const cabinGlassMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0xffd27d,
    emissiveIntensity: 0.25,
    roughness: 0.15,
    metalness: 0.5,
  });
  ctx.emissiveMaterials.push(cabinGlassMat);

  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff4d4d,
    emissive: 0xff1e1e,
    emissiveIntensity: 0.5,
    roughness: 0.2,
  });
  ctx.emissiveMaterials.push(beaconMat);

  const railHalfX = 8.6; // 17.2m rail gauge inside 22m footprint
  const legHalfZ = 11.2; // 22.4m along Z inside 36m footprint
  const bridgeY = 14.0;
  const apexY = 25.8;

  // 1. Dockside Steel Rails & End Stops (purely visual low profile)
  for (const sx of [-1, 1]) {
    const railX = sx * railHalfX;
    const concreteBed = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.16, 38), darkSteelMat);
    concreteBed.position.set(railX, 0.08, 0);
    concreteBed.receiveShadow = true;
    craneGroup.add(concreteBed);

    const steelRail = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 37.5), cableMat);
    steelRail.position.set(railX, 0.22, 0);
    craneGroup.add(steelRail);

    for (const sz of [-1, 1]) {
      const stop = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.65, 0.9), hazardMat);
      stop.position.set(railX, 0.4, sz * 18.6);
      stop.castShadow = true;
      craneGroup.add(stop);
    }
  }

  // 2. 4 Sturdy Steel Legs on Wheeled Bogies (ONLY small leg colliders!)
  const legCoords: Array<[number, number]> = [
    [-railHalfX, -legHalfZ],
    [-railHalfX, legHalfZ],
    [railHalfX, -legHalfZ],
    [railHalfX, legHalfZ],
  ];

  legCoords.forEach(([lx, lz], idx) => {
    // Bogie truck resting on rail
    const bogie = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.3, 4.4), orangeMat);
    bogie.position.set(lx, 0.9, lz);
    bogie.castShadow = true;
    bogie.receiveShadow = true;
    craneGroup.add(bogie);

    const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.45, 4.6), hazardMat);
    bumper.position.set(lx, 0.45, lz);
    craneGroup.add(bumper);

    // 4 bogie wheels per leg
    for (const wz of [-1.45, -0.5, 0.5, 1.45]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.42, 10), darkSteelMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(lx, 0.42, lz + wz);
      craneGroup.add(wheel);
    }

    // Slanted heavy box-girder main leg rising slightly inward to bridgeY
    const bottom = new THREE.Vector3(lx, 1.4, lz);
    const top = new THREE.Vector3(lx * 0.92, bridgeY, lz * 0.86);
    craneGroup.add(createBeamBetween(bottom, top, 1.25, 1.25, yellowMat));

    // Small tight leg collider ONLY (leaves portal drive-through wide open!)
    ctx.physics.createStaticBox(
      `port_crane_leg_${idx}`,
      'building',
      lm.x + lx,
      3.5,
      lm.z + lz,
      1.2,
      3.5,
      2.2,
    );
  });

  // Portal sill & cross-bracing beams between legs at y = 14m
  for (const sx of [-1, 1]) {
    const topX = sx * railHalfX * 0.92;
    const topZ = legHalfZ * 0.86;
    // Longitudinal portal beam at y = 14m
    const sideBeam = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.35, topZ * 2 + 2.4), yellowMat);
    sideBeam.position.set(topX, bridgeY, 0);
    sideBeam.castShadow = true;
    craneGroup.add(sideBeam);

    // Mid-height tie beam (at y = 7.4m so cars/trucks pass comfortably below)
    const midBeam = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.8, legHalfZ * 1.82), orangeMat);
    midBeam.position.set(sx * railHalfX * 0.96, 7.4, 0);
    midBeam.castShadow = true;
    craneGroup.add(midBeam);

    // Diagonal portal knee braces
    for (const sz of [-1, 1]) {
      craneGroup.add(
        createBeamBetween(
          new THREE.Vector3(sx * railHalfX * 0.95, 9.2, sz * legHalfZ * 0.88),
          new THREE.Vector3(topX, bridgeY - 0.3, sz * (topZ - 4.2)),
          0.55,
          0.55,
          orangeMat,
        ),
      );
    }
  }

  // Transverse gantry cross-girders at y = 14m
  for (const sz of [-1, 1]) {
    const topZ = sz * legHalfZ * 0.86;
    const transBeam = new THREE.Mesh(new THREE.BoxGeometry(railHalfX * 2, 1.4, 1.25), orangeMat);
    transBeam.position.set(0, bridgeY, topZ);
    transBeam.castShadow = true;
    craneGroup.add(transBeam);
  }

  // 3. Long Horizontal Cantilever Boom jutting out over the Harbor River (+X)
  const boomBackX = -16.5;
  const boomTipX = 41.0; // Reaches world x = -55, well out over the Harbor River!
  const boomLen = boomTipX - boomBackX;
  const boomMidX = (boomBackX + boomTipX) * 0.5;
  const boomY = bridgeY + 1.15;

  for (const bz of [-2.4, 2.4]) {
    const girder = new THREE.Mesh(new THREE.BoxGeometry(boomLen, 1.35, 0.95), yellowMat);
    girder.position.set(boomMidX, boomY, bz);
    girder.castShadow = true;
    craneGroup.add(girder);

    // Upper handrail / catwalk chord
    const topChord = new THREE.Mesh(new THREE.BoxGeometry(boomLen - 1, 0.25, 0.25), darkSteelMat);
    topChord.position.set(boomMidX, boomY + 1.4, bz);
    craneGroup.add(topChord);
  }

  // Transverse truss ribs along entire cantilever boom
  for (let bx = boomBackX + 1.5; bx <= boomTipX - 1; bx += 4.6) {
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.8, 5.2), orangeMat);
    rib.position.set(bx, boomY + 0.15, 0);
    craneGroup.add(rib);
  }

  // 4. Upper A-Frame Apex Tower & Suspension Tension Cables
  const apexX = 1.5;
  for (const sz of [-1, 1]) {
    const zBase = sz * legHalfZ * 0.86;
    const zTop = sz * 2.5;
    craneGroup.add(
      createBeamBetween(
        new THREE.Vector3(-railHalfX * 0.92, bridgeY + 0.4, zBase),
        new THREE.Vector3(apexX, apexY, zTop),
        0.95,
        0.95,
        yellowMat,
      ),
    );
    craneGroup.add(
      createBeamBetween(
        new THREE.Vector3(railHalfX * 0.92, bridgeY + 0.4, zBase),
        new THREE.Vector3(apexX, apexY, zTop),
        0.95,
        0.95,
        yellowMat,
      ),
    );

    // Forestay & backstay steel cables supporting the cantilever boom
    craneGroup.add(
      createBeamBetween(
        new THREE.Vector3(apexX, apexY - 0.3, zTop),
        new THREE.Vector3(boomTipX - 2.0, boomY + 0.6, sz * 2.4),
        0.2,
        0.2,
        cableMat,
      ),
    );
    craneGroup.add(
      createBeamBetween(
        new THREE.Vector3(apexX, apexY - 0.3, zTop),
        new THREE.Vector3(boomTipX * 0.56, boomY + 0.6, sz * 2.4),
        0.18,
        0.18,
        cableMat,
      ),
    );
    craneGroup.add(
      createBeamBetween(
        new THREE.Vector3(apexX, apexY - 0.3, zTop),
        new THREE.Vector3(boomBackX + 1.2, boomY + 0.6, sz * 2.4),
        0.2,
        0.2,
        cableMat,
      ),
    );
  }

  const apexCrosshead = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.3, 6.2), orangeMat);
  apexCrosshead.position.set(apexX, apexY, 0);
  apexCrosshead.castShadow = true;
  craneGroup.add(apexCrosshead);

  // Red aviation beacons on crane apex
  for (const sz of [-2.4, 2.4]) {
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.45, 10, 8), beaconMat);
    beacon.position.set(apexX, apexY + 1.05, sz);
    craneGroup.add(beacon);
  }

  // 5. Machinery House on Back-Reach
  const machHouse = new THREE.Mesh(new THREE.BoxGeometry(8.5, 3.4, 5.4), orangeMat);
  machHouse.position.set(-8.5, boomY + 2.4, 0);
  machHouse.castShadow = true;
  craneGroup.add(machHouse);

  const machRoof = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.35, 5.9), darkSteelMat);
  machRoof.position.set(-8.5, boomY + 4.2, 0);
  craneGroup.add(machRoof);

  // 6. Trolley, Glass Operator Cabin & Suspended Shipping Container!
  const trolleyX = 24.0; // World x = -72, hovering dramatically at the riverfront dock edge!
  const trolley = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.9, 5.8), darkSteelMat);
  trolley.position.set(trolleyX, boomY - 0.85, 0);
  trolley.castShadow = true;
  craneGroup.add(trolley);

  // Operator cabin slung beneath trolley
  const cabinFrame = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.4, 2.8), yellowMat);
  cabinFrame.position.set(trolleyX - 3.6, boomY - 2.35, 0);
  cabinFrame.castShadow = true;
  craneGroup.add(cabinFrame);

  const cabinGlass = new THREE.Mesh(new THREE.BoxGeometry(3.55, 1.35, 2.95), cabinGlassMat);
  cabinGlass.position.set(trolleyX - 3.45, boomY - 2.45, 0);
  craneGroup.add(cabinGlass);

  // Suspended Container hanging on 4 steel cables over the harbor edge
  const containerY = 7.4;
  const spreaderY = containerY + 1.75;
  const spreader = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.45, 11.2), orangeMat);
  spreader.position.set(trolleyX, spreaderY, 0);
  spreader.castShadow = true;
  craneGroup.add(spreader);

  for (const cx of [-1.1, 1.1]) {
    for (const cz of [-4.4, 4.4]) {
      craneGroup.add(
        createBeamBetween(
          new THREE.Vector3(trolleyX + cx, boomY - 1.1, cz * 0.42),
          new THREE.Vector3(trolleyX + cx, spreaderY + 0.15, cz),
          0.11,
          0.11,
          cableMat,
        ),
      );
    }
  }

  const hangingContMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    map: ctx.textures.containerCorrugated,
    roughness: 0.65,
    metalness: 0.25,
  });
  const hangingContainer = new THREE.Mesh(new THREE.BoxGeometry(2.85, 2.85, 11.2), hangingContMat);
  hangingContainer.position.set(trolleyX, containerY, 0);
  hangingContainer.castShadow = true;
  hangingContainer.receiveShadow = true;
  craneGroup.add(hangingContainer);

  ctx.group.add(craneGroup);
}

// ============================================================================
// Landmark 2: Real Drive-Through Warehouse (lm_drive_through_warehouse)
// ============================================================================

function buildDriveThroughWarehouse(
  ctx: DistrictBuildContext,
  hazardTex: THREE.CanvasTexture,
): void {
  const lm = ctx.blueprint.landmarks.find((l) => l.id === 'lm_drive_through_warehouse') ?? {
    id: 'lm_drive_through_warehouse',
    kind: 'drive_through_warehouse' as const,
    district: 'industrial' as const,
    x: -186,
    z: 190,
    width: 44,
    depth: 26,
    rotationY: 0,
  };

  const whGroup = new THREE.Group();
  const cx = lm.x; // -186
  const cz = lm.z; // 190 (centered directly on port_warehouse_shortcut!)
  const lengthX = lm.width; // 44 (x in [-208, -164])

  // Dedicated unique materials so X-ray occlusion ONLY fades this warehouse!
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x5c6875,
    map: ctx.textures.containerCorrugated,
    roughness: 0.78,
    metalness: 0.28,
  });
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x3b424c,
    roughness: 0.88,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    map: ctx.textures.containerCorrugated,
    roughness: 0.68,
    metalness: 0.35,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    roughness: 0.55,
    flatShading: true,
  });
  const trussMat = new THREE.MeshStandardMaterial({
    color: 0x26303d,
    roughness: 0.52,
    metalness: 0.6,
  });
  const shutterMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    map: ctx.textures.containerCorrugated,
    roughness: 0.72,
    metalness: 0.3,
  });
  const portalHazardMat = new THREE.MeshStandardMaterial({
    map: hazardTex,
    roughness: 0.55,
  });
  const signTex = createWarehouseSignTexture('PORT TERMINAL 04', 'CARGO DRIVE-THROUGH • CLEARANCE 7.2M');
  const signMat = new THREE.MeshStandardMaterial({
    map: signTex,
    roughness: 0.45,
  });

  // Interior glowing warm bay lights (registered in ctx.emissiveMaterials)
  const bayLightEmissive = new THREE.MeshStandardMaterial({
    color: 0xffe4a0,
    emissive: 0xffb347,
    emissiveIntensity: 0.6,
    roughness: 0.25,
  });
  ctx.emissiveMaterials.push(bayLightEmissive);

  // Side bays strictly at z <= 180 and z >= 200 -> 20m clear drive-through tunnel along z = 190!
  const bayDepth = 6.0;
  const bayHeight = 8.5;
  const northBayZ = cz - 13.0; // z in [174, 180] -> maxZ = 180.0
  const southBayZ = cz + 13.0; // z in [200, 206] -> minZ = 200.0

  const bays: Array<{ id: string; z: number; innerSign: number }> = [
    { id: 'warehouse_north_bay', z: northBayZ, innerSign: 1 },
    { id: 'warehouse_south_bay', z: southBayZ, innerSign: -1 },
  ];

  for (const bay of bays) {
    // Concrete base plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(lengthX + 0.4, 1.8, bayDepth + 0.2), plinthMat);
    plinth.position.set(cx, 0.9, bay.z);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    whGroup.add(plinth);

    // Main corrugated upper wall block
    const upperH = bayHeight - 1.8;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(lengthX, upperH, bayDepth), wallMat);
    wall.position.set(cx, 1.8 + upperH * 0.5, bay.z);
    wall.castShadow = true;
    wall.receiveShadow = true;
    whGroup.add(wall);

    // Orange industrial horizontal fascia band
    const band = new THREE.Mesh(new THREE.BoxGeometry(lengthX + 0.4, 0.55, bayDepth + 0.25), trimMat);
    band.position.set(cx, bayHeight - 0.55, bay.z);
    whGroup.add(band);

    // Interior recessed loading bay shutters facing the drive-through tunnel
    const innerZ = bay.z + bay.innerSign * (bayDepth * 0.5 + 0.04);
    for (let dx = -15; dx <= 15; dx += 10) {
      const shutter = new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.4, 0.14), shutterMat);
      shutter.position.set(cx + dx, 2.3, innerZ);
      whGroup.add(shutter);

      const lintel = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.35, 0.25), trimMat);
      lintel.position.set(cx + dx, 4.65, innerZ);
      whGroup.add(lintel);
    }

    // Physics collider strictly inside z <= 180 or z >= 200 (zero collider in tunnel!)
    ctx.physics.createStaticBox(
      bay.id,
      'building',
      cx,
      bayHeight * 0.5,
      bay.z,
      lengthX * 0.5,
      bayHeight * 0.5,
      bayDepth * 0.5,
    );
  }

  // Pitched Corrugated Steel Roof spanning cleanly across both bays & the open tunnel (y = 8.5..11.2m)
  const roofHalfSpanZ = 16.6; // covers z in [173.4, 206.6]
  const eaveY = 8.55;
  const ridgeY = 11.25;
  const rise = ridgeY - eaveY;
  const slopeLen = Math.hypot(roofHalfSpanZ, rise);
  const slopeAngle = Math.atan2(rise, roofHalfSpanZ);

  for (const side of [-1, 1]) {
    const roofSlab = new THREE.Mesh(
      new THREE.BoxGeometry(lengthX + 1.4, 0.36, slopeLen + 0.4),
      roofMat,
    );
    roofSlab.position.set(cx, eaveY + rise * 0.5, cz + side * (roofHalfSpanZ * 0.5));
    roofSlab.rotation.x = side * slopeAngle;
    roofSlab.castShadow = true;
    roofSlab.receiveShadow = true;
    whGroup.add(roofSlab);
  }

  // Central roof ridge vent cap
  const ridgeCap = new THREE.Mesh(new THREE.BoxGeometry(lengthX + 1.6, 0.65, 1.8), trimMat);
  ridgeCap.position.set(cx, ridgeY + 0.2, cz);
  ridgeCap.castShadow = true;
  whGroup.add(ridgeCap);

  // Rooftop industrial exhaust vents
  for (let dx = -16; dx <= 16; dx += 8) {
    const vent = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.9, 0.9, 10), plinthMat);
    vent.position.set(cx + dx, ridgeY + 0.65, cz);
    whGroup.add(vent);
  }

  // Exposed Steel Roof Trusses spanning across the drive-through tunnel (z = 180..200)
  for (let dx = -20; dx <= 20; dx += 8) {
    const tx = cx + dx;
    // Horizontal bottom tie-beam at y = 8.35m (high overhead clearance)
    const tieBeam = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 20.6), trussMat);
    tieBeam.position.set(tx, 8.35, cz);
    whGroup.add(tieBeam);

    // Sloped rafters & vertical king/queen posts
    for (const side of [-1, 1]) {
      whGroup.add(
        createBeamBetween(
          new THREE.Vector3(tx, 8.45, cz + side * 10.2),
          new THREE.Vector3(tx, ridgeY - 0.15, cz),
          0.32,
          0.32,
          trussMat,
        ),
      );
      whGroup.add(
        createBeamBetween(
          new THREE.Vector3(tx, 8.45, cz + side * 5.0),
          new THREE.Vector3(tx, eaveY + rise * 0.65, cz + side * 5.0),
          0.22,
          0.22,
          trussMat,
        ),
      );
    }
    const kingPost = new THREE.Mesh(new THREE.BoxGeometry(0.26, ridgeY - 8.35, 0.26), trussMat);
    kingPost.position.set(tx, (8.35 + ridgeY) * 0.5, cz);
    whGroup.add(kingPost);
  }

  // East & West Drive-Through Portal Headers (open below y = 7.45m!)
  for (const ex of [-1, 1]) {
    const endX = cx + ex * (lengthX * 0.5 - 0.1);
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.35, 20.4), wallMat);
    header.position.set(endX, 8.2, cz);
    header.castShadow = true;
    whGroup.add(header);

    // Yellow/black clearance bar right above tunnel opening
    const clearBar = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.48, 20.2), portalHazardMat);
    clearBar.position.set(endX, 7.55, cz);
    whGroup.add(clearBar);

    // Warehouse portal signage facing outward
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.0, 11.5), signMat);
    signBoard.position.set(endX + ex * 0.35, 9.15, cz);
    whGroup.add(signBoard);
  }

  // Glowing Warm Interior High-Bay Lights hanging from roof trusses
  for (const lz of [cz - 5.2, cz + 5.2]) {
    for (let dx = -16; dx <= 16; dx += 8) {
      const lx = cx + dx;
      const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.95, 0.45, 10), trussMat);
      housing.position.set(lx, 8.05, lz);
      whGroup.add(housing);

      const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 0.16, 10), bayLightEmissive);
      lamp.position.set(lx, 7.8, lz);
      whGroup.add(lamp);
    }
  }

  ctx.group.add(whGroup);

  // Register ALL roof & wall materials for X-Ray camera occlusion fade!
  ctx.addOccluder({
    minX: cx - lengthX * 0.5 - 1.0,
    maxX: cx + lengthX * 0.5 + 1.0,
    minY: 0,
    maxY: ridgeY + 1.0,
    minZ: northBayZ - bayDepth * 0.5 - 0.8,
    maxZ: southBayZ + bayDepth * 0.5 + 0.8,
    materials: [wallMat, plinthMat, roofMat, trimMat, trussMat, shutterMat, portalHazardMat, signMat],
    opacity: 1,
  });
}

// ============================================================================
// Stacked Colorful Shipping Containers (checking ctx.isPlotClear!)
// ============================================================================

function buildContainerYards(
  ctx: DistrictBuildContext,
  tracker: PlacementTracker,
  rng: () => number,
): void {
  const palette = [0xc2410c, 0x1d4ed8, 0x15803d, 0xb91c1c, 0xd97706, 0x0f766e];
  const contMaterials = palette.map(
    (color) =>
      new THREE.MeshStandardMaterial({
        color,
        map: ctx.textures.containerCorrugated,
        roughness: 0.72,
        metalness: 0.22,
      }),
  );
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.5,
  });

  const contLen = 11.2;
  const contWid = 2.85;
  const contH = 2.85;
  const boxGeo = new THREE.BoxGeometry(contLen, contH, contWid);
  const barGeo = new THREE.BoxGeometry(0.14, contH * 0.92, contWid + 0.08);

  interface StackSlot {
    x: number;
    z: number;
    yaw: number;
    rows: number; // side-by-side containers in stack (1 or 2)
    maxHeight: 1 | 2;
  }

  // Curated industrial yard slots across North Yard, South Yard, Dockside, and West Strip
  const slots: StackSlot[] = [
    // North of Drive-Through Warehouse (between port_yard_loop & warehouse)
    { x: -222, z: 162, yaw: 0, rows: 2, maxHeight: 2 },
    { x: -206, z: 162, yaw: 0.03, rows: 2, maxHeight: 2 },
    { x: -190, z: 162, yaw: -0.02, rows: 2, maxHeight: 1 },
    { x: -174, z: 162, yaw: 0.02, rows: 2, maxHeight: 2 },
    { x: -158, z: 162, yaw: -0.03, rows: 2, maxHeight: 2 },
    { x: -196, z: 148, yaw: 0.04, rows: 1, maxHeight: 2 },
    { x: -176, z: 148, yaw: -0.02, rows: 2, maxHeight: 1 },
    { x: -156, z: 148, yaw: 0.01, rows: 1, maxHeight: 2 },

    // South of Drive-Through Warehouse (between warehouse & south yard loop)
    { x: -222, z: 215, yaw: 0.02, rows: 2, maxHeight: 2 },
    { x: -205, z: 216, yaw: -0.03, rows: 2, maxHeight: 1 },
    { x: -187, z: 215, yaw: 0.01, rows: 2, maxHeight: 2 },
    { x: -170, z: 216, yaw: -0.02, rows: 2, maxHeight: 2 },
    { x: -153, z: 215, yaw: 0.03, rows: 1, maxHeight: 1 },

    // Dockside Apron (North & South of lm_port_crane)
    { x: -102, z: 164, yaw: Math.PI * 0.5, rows: 2, maxHeight: 2 },
    { x: -102, z: 226, yaw: Math.PI * 0.5 + 0.04, rows: 2, maxHeight: 2 },
    { x: -102, z: 242, yaw: Math.PI * 0.5 - 0.03, rows: 2, maxHeight: 1 },
    { x: -105, z: 258, yaw: Math.PI * 0.5 + 0.02, rows: 1, maxHeight: 2 },

    // West Industrial Strip (between West Highway & port_yard_loop)
    { x: -278, z: 112, yaw: 0.05, rows: 2, maxHeight: 2 },
    { x: -278, z: 124, yaw: -0.04, rows: 2, maxHeight: 1 },
    { x: -276, z: 222, yaw: Math.PI * 0.5, rows: 2, maxHeight: 2 },
    { x: -276, z: 240, yaw: Math.PI * 0.5 - 0.04, rows: 2, maxHeight: 2 },
    { x: -252, z: 266, yaw: 0.04, rows: 2, maxHeight: 2 },
  ];

  let stackIdx = 0;

  for (const slot of slots) {
    const totalDepth = slot.rows * contWid + (slot.rows - 1) * 0.35;
    const isRotated = Math.abs(Math.sin(slot.yaw)) > 0.5;
    const halfW = (isRotated ? totalDepth : contLen) * 0.5;
    const halfD = (isRotated ? contLen : totalDepth) * 0.5;

    if (!ctx.isPlotClear(slot.x, slot.z, halfW + 0.9, halfD + 0.9)) continue;
    if (tracker.overlaps(slot.x, slot.z, halfW, halfD, 1.2)) continue;

    tracker.reserve(slot.x, slot.z, halfW, halfD);

    const stackGroup = new THREE.Group();
    stackGroup.position.set(slot.x, 0, slot.z);
    stackGroup.rotation.y = slot.yaw;

    let highestTier = 1;
    for (let r = 0; r < slot.rows; r++) {
      const localZ = (r - (slot.rows - 1) * 0.5) * (contWid + 0.35);
      const tiers = slot.maxHeight === 2 && rng() > 0.25 ? 2 : 1;
      if (tiers > highestTier) highestTier = tiers;

      for (let tier = 0; tier < tiers; tier++) {
        const mat = contMaterials[Math.floor(rng() * contMaterials.length)];
        const mesh = new THREE.Mesh(boxGeo, mat);
        mesh.position.set(0, contH * (tier + 0.5), localZ);
        // Slight realistic crane-drop angle variation on upper stacked containers
        if (tier > 0) {
          mesh.rotation.y = (rng() - 0.5) * 0.09;
        }
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        stackGroup.add(mesh);

        // Dark corner end-frames for crisp industrial silhouette
        for (const endX of [-contLen * 0.5 + 0.06, contLen * 0.5 - 0.06]) {
          const frame = new THREE.Mesh(barGeo, trimMat);
          frame.position.set(endX, contH * (tier + 0.5), localZ);
          if (tier > 0) frame.rotation.y = mesh.rotation.y;
          stackGroup.add(frame);
        }
      }
    }

    ctx.group.add(stackGroup);

    // Single rotated static box collider per container stack
    const totalH = highestTier * contH;
    addRotatedStaticBox(
      ctx,
      `port_container_stack_${stackIdx++}`,
      slot.x,
      totalH * 0.5,
      slot.z,
      contLen * 0.5,
      totalH * 0.5,
      totalDepth * 0.5,
      slot.yaw,
    );
  }
}

// ============================================================================
// Industrial Fuel / Grain Silo Clusters
// ============================================================================

function buildIndustrialSilos(
  ctx: DistrictBuildContext,
  tracker: PlacementTracker,
): void {
  const siloSilverMat = new THREE.MeshStandardMaterial({
    color: 0xdbe2ea,
    roughness: 0.38,
    metalness: 0.55,
  });
  const siloWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xeff3f6,
    roughness: 0.45,
    metalness: 0.35,
  });
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    roughness: 0.5,
  });
  const darkPipeMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.48,
    metalness: 0.65,
  });
  const bundMat = new THREE.MeshStandardMaterial({
    color: 0x767f88,
    roughness: 0.9,
    flatShading: true,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff5555,
    emissive: 0xff1f1f,
    emissiveIntensity: 0.5,
  });
  ctx.emissiveMaterials.push(beaconMat);

  interface SiloClusterSpec {
    x: number;
    z: number;
    countX: number;
    countZ: number;
    radius: number;
    height: number;
    isFuel: boolean;
  }

  const clusters: SiloClusterSpec[] = [
    // West Industrial Fuel Depot (south of port_west_ramp)
    { x: -278, z: 184, countX: 2, countZ: 2, radius: 4.1, height: 12.5, isFuel: true },
    // North-West Grain Silo Battery (between river & west ramp)
    { x: -274, z: 96, countX: 2, countZ: 1, radius: 3.8, height: 15.5, isFuel: false },
    // South-West Tank Farm near highway bend
    { x: -252, z: 280, countX: 2, countZ: 1, radius: 3.9, height: 11.5, isFuel: true },
  ];

  let clusterIdx = 0;

  for (const spec of clusters) {
    const spacing = spec.radius * 2 + 2.2;
    const padW = spec.countX * spacing + 2.0;
    const padD = spec.countZ * spacing + 2.0;
    const halfW = padW * 0.5;
    const halfD = padD * 0.5;

    if (!ctx.isPlotClear(spec.x, spec.z, halfW + 1.0, halfD + 1.0)) continue;
    if (tracker.overlaps(spec.x, spec.z, halfW, halfD, 1.5)) continue;

    tracker.reserve(spec.x, spec.z, halfW, halfD);

    const g = new THREE.Group();
    g.position.set(spec.x, 0, spec.z);

    // Concrete containment bund base
    const bund = new THREE.Mesh(new THREE.BoxGeometry(padW, 0.45, padD), bundMat);
    bund.position.y = 0.225;
    bund.receiveShadow = true;
    bund.castShadow = true;
    g.add(bund);

    const bodyMat = spec.isFuel ? siloWhiteMat : siloSilverMat;
    const centers: Array<[number, number]> = [];

    for (let ix = 0; ix < spec.countX; ix++) {
      for (let iz = 0; iz < spec.countZ; iz++) {
        const sx = (ix - (spec.countX - 1) * 0.5) * spacing;
        const sz = (iz - (spec.countZ - 1) * 0.5) * spacing;
        centers.push([sx, sz]);

        // Main cylinder body
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(spec.radius, spec.radius, spec.height, 16),
          bodyMat,
        );
        cyl.position.set(sx, 0.45 + spec.height * 0.5, sz);
        cyl.castShadow = true;
        cyl.receiveShadow = true;
        g.add(cyl);

        // Industrial safety band near top
        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(spec.radius + 0.06, spec.radius + 0.06, 1.1, 16),
          stripeMat,
        );
        band.position.set(sx, 0.45 + spec.height - 1.8, sz);
        g.add(band);

        // Conical cap roof
        const coneH = spec.isFuel ? 1.4 : 2.6;
        const cap = new THREE.Mesh(
          new THREE.ConeGeometry(spec.radius + 0.12, coneH, 16),
          siloSilverMat,
        );
        cap.position.set(sx, 0.45 + spec.height + coneH * 0.5, sz);
        cap.castShadow = true;
        g.add(cap);

        // Vertical external pipe riser
        const riser = new THREE.Mesh(
          new THREE.CylinderGeometry(0.24, 0.24, spec.height + 0.6, 8),
          darkPipeMat,
        );
        riser.position.set(sx + spec.radius + 0.35, 0.45 + spec.height * 0.5, sz);
        g.add(riser);
      }
    }

    // Elevated steel catwalk & overhead transfer pipes linking silos
    const topY = 0.45 + spec.height + 0.4;
    if (centers.length >= 2) {
      for (let i = 0; i < centers.length - 1; i++) {
        const [ax, az] = centers[i];
        const [bx, bz] = centers[i + 1];
        const dist = Math.hypot(bx - ax, bz - az);
        if (dist > spacing * 1.15) continue;

        const walkway = createBeamBetween(
          new THREE.Vector3(ax, topY, az),
          new THREE.Vector3(bx, topY, bz),
          1.15,
          0.22,
          darkPipeMat,
        );
        g.add(walkway);

        const pipe = createBeamBetween(
          new THREE.Vector3(ax, topY - 1.3, az),
          new THREE.Vector3(bx, topY - 1.3, bz),
          0.34,
          0.34,
          siloSilverMat,
        );
        g.add(pipe);
      }
    }

    // Top aviation warning beacon on first silo
    const [bx0, bz0] = centers[0];
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.38, 8, 6), beaconMat);
    beacon.position.set(bx0, 0.45 + spec.height + (spec.isFuel ? 1.65 : 2.85), bz0);
    g.add(beacon);

    ctx.group.add(g);

    ctx.physics.createStaticBox(
      `port_silo_cluster_${clusterIdx++}`,
      'building',
      spec.x,
      spec.height * 0.5,
      spec.z,
      halfW,
      spec.height * 0.5,
      halfD,
    );
  }
}

// ============================================================================
// Moored Harbor Tugboats & Cargo Barges (Visual on Water, Away from Bridges!)
// ============================================================================

function findRiverPose(
  riverPoints: Vec2[],
  targetX: number,
  targetZ: number,
): { x: number; z: number; yaw: number } {
  let bestDist = Infinity;
  let bestX = targetX;
  let bestZ = targetZ;
  let bestDx = 0;
  let bestDz = 1;

  for (let i = 0; i < riverPoints.length - 1; i++) {
    const a = riverPoints[i];
    const b = riverPoints[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((targetX - a.x) * dx + (targetZ - a.z) * dz) / lenSq)) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(targetX - px, targetZ - pz);
    if (d < bestDist) {
      bestDist = d;
      bestX = px;
      bestZ = pz;
      bestDx = dx;
      bestDz = dz;
    }
  }

  const len = Math.hypot(bestDx, bestDz) || 1;
  const tx = bestDx / len;
  const tz = bestDz / len;
  return {
    x: bestX,
    z: bestZ,
    yaw: Math.atan2(tx, tz),
  };
}

function isAwayFromBridges(ctx: DistrictBuildContext, x: number, z: number, minClearance: number): boolean {
  for (const br of ctx.blueprint.bridges) {
    const mx = (br.start.x + br.end.x) * 0.5;
    const mz = (br.start.z + br.end.z) * 0.5;
    if (Math.hypot(x - mx, z - mz) < minClearance) return false;
  }
  return true;
}

function buildHarborVessels(ctx: DistrictBuildContext): void {
  const river = ctx.blueprint.riverPoints;

  const hullDarkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, flatShading: true });
  const hullRedMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.65, flatShading: true });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.8 });
  const cabinWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 });
  const accentOrangeMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.55 });
  const accentNavyMat = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.55 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0xffd27d,
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.4,
  });
  ctx.emissiveMaterials.push(glassMat);

  const navLightMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xfacc15,
    emissiveIntensity: 0.8,
  });
  ctx.emissiveMaterials.push(navLightMat);

  // 1. Cargo Container Barge moored near the Harbor Gantry Crane (z ≈ 196)
  const bargePose = findRiverPose(river, -60, 196);
  // Shift slightly toward west port dock bank (within river width = 34m)
  const bargeX = bargePose.x - 4.2;
  const bargeZ = bargePose.z;
  if (isAwayFromBridges(ctx, bargeX, bargeZ, 44)) {
    const barge = new THREE.Group();
    barge.position.set(bargeX, 0.05, bargeZ);
    barge.rotation.y = bargePose.yaw;

    const lowerHull = new THREE.Mesh(new THREE.BoxGeometry(9.6, 1.5, 25.0), hullRedMat);
    lowerHull.position.y = 0.75;
    lowerHull.castShadow = true;
    lowerHull.receiveShadow = true;
    barge.add(lowerHull);

    const upperDeck = new THREE.Mesh(new THREE.BoxGeometry(9.9, 0.55, 25.6), hullDarkMat);
    upperDeck.position.y = 1.65;
    upperDeck.receiveShadow = true;
    barge.add(upperDeck);

    // Stern deckhouse
    const deckhouse = new THREE.Mesh(new THREE.BoxGeometry(7.2, 2.8, 4.0), cabinWhiteMat);
    deckhouse.position.set(0, 3.25, -9.8);
    deckhouse.castShadow = true;
    barge.add(deckhouse);

    const bridgeWin = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.9, 4.15), glassMat);
    bridgeWin.position.set(0, 3.85, -9.8);
    barge.add(bridgeWin);

    // Loaded colorful shipping containers on barge deck
    const bargeColors = [0xd97706, 0x15803d, 0xb91c1c, 0x1d4ed8];
    const contGeo = new THREE.BoxGeometry(2.7, 2.6, 9.6);
    const placements: Array<[number, number, number]> = [
      [-1.7, 3.2, 4.2],
      [1.7, 3.2, 4.2],
      [-1.7, 3.2, -5.8],
      [1.7, 5.8, 4.2],
    ];
    placements.forEach(([px, py, pz], i) => {
      const mat = new THREE.MeshStandardMaterial({
        color: bargeColors[i % bargeColors.length],
        map: ctx.textures.containerCorrugated,
        roughness: 0.7,
      });
      const cMesh = new THREE.Mesh(contGeo, mat);
      cMesh.position.set(px, py, pz);
      cMesh.castShadow = true;
      barge.add(cMesh);
    });

    ctx.group.add(barge);
  }

  // Helper for classic chunky Harbor Tugboats
  const buildTugboat = (targetX: number, targetZ: number, hullAccent: THREE.Material, flipDir: boolean) => {
    const pose = findRiverPose(river, targetX, targetZ);
    if (!isAwayFromBridges(ctx, pose.x, pose.z, 44)) return;

    const tug = new THREE.Group();
    tug.position.set(pose.x, 0.05, pose.z);
    tug.rotation.y = pose.yaw + (flipDir ? Math.PI : 0) + 0.08;

    // Hull & rounded bow
    const hull = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.65, 11.2), hullDarkMat);
    hull.position.set(0, 0.8, 0);
    hull.castShadow = true;
    tug.add(hull);

    const bow = new THREE.Mesh(new THREE.CylinderGeometry(2.7, 2.5, 1.65, 10), hullDarkMat);
    bow.position.set(0, 0.8, 5.5);
    bow.castShadow = true;
    tug.add(bow);

    const redBand = new THREE.Mesh(new THREE.BoxGeometry(5.55, 0.55, 11.4), hullAccent);
    redBand.position.set(0, 1.5, 0);
    tug.add(redBand);

    const deck = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.25, 10.4), deckMat);
    deck.position.set(0, 1.78, 0);
    tug.add(deck);

    // Tire fenders along sides
    const fenderGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 8);
    for (const sx of [-2.8, 2.8]) {
      for (const fz of [-3.6, -1.2, 1.2, 3.6]) {
        const tire = new THREE.Mesh(fenderGeo, hullDarkMat);
        tire.rotation.z = Math.PI / 2;
        tire.position.set(sx, 1.25, fz);
        tug.add(tire);
      }
    }

    // White superstructure & glazed wheelhouse
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.1, 4.8), cabinWhiteMat);
    cabin.position.set(0, 2.85, 0.8);
    cabin.castShadow = true;
    tug.add(cabin);

    const wheelhouse = new THREE.Mesh(new THREE.BoxGeometry(3.1, 1.7, 3.2), cabinWhiteMat);
    wheelhouse.position.set(0, 4.65, 1.2);
    wheelhouse.castShadow = true;
    tug.add(wheelhouse);

    const windows = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.78, 3.32), glassMat);
    windows.position.set(0, 4.8, 1.2);
    tug.add(windows);

    // Tall smokestack & mast light
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.65, 2.4, 10), hullAccent);
    stack.position.set(0, 4.9, -1.6);
    stack.castShadow = true;
    tug.add(stack);

    const stackTop = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.58, 0.55, 10), hullDarkMat);
    stackTop.position.set(0, 6.0, -1.6);
    tug.add(stackTop);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.4, 6), cabinWhiteMat);
    mast.position.set(0, 6.6, 1.2);
    tug.add(mast);

    const light = new THREE.Mesh(new THREE.SphereGeometry(0.28, 8, 6), navLightMat);
    light.position.set(0, 7.85, 1.2);
    tug.add(light);

    ctx.group.add(tug);
  };

  // 2. Southern Harbor Tugboat (between crane & South Viaduct Bridge)
  buildTugboat(-60, 248, accentOrangeMat, false);

  // 3. Upper-West Harbor Work Tugboat (west of West Harbor Bridge)
  buildTugboat(-232, 46, accentNavyMat, true);
}

// ============================================================================
// Parked Semi-Truck Trailers along North/South Edges of lot_port_trucks
// ============================================================================

function buildTruckStagingLot(ctx: DistrictBuildContext): void {
  const lot = ctx.blueprint.parkingLots.find((l) => l.id === 'lot_port_trucks');
  if (!lot) return;

  const trailerColors = [0xf1f5f9, 0xe2e8f0, 0xfef3c7, 0xdbeafe, 0xfed7aa, 0xf8fafc];
  const stripeColors = [0x1d4ed8, 0xdc2626, 0xea580c, 0x0f766e, 0x1e293b, 0x15803d];
  const chassisMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xdc2626,
    emissiveIntensity: 0.4,
  });
  ctx.emissiveMaterials.push(tailLightMat);

  const cabMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.42, metalness: 0.25 });
  const cabGlassMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.15, metalness: 0.6 });

  const trailerLen = 12.4;
  const trailerW = 2.65;
  const trailerH = 2.95;

  // Keep the middle of the lot (z in [258, 278]) 100% open & drivable!
  // Park trailers neatly along north edge (z = cz - 15.5) and south edge (z = cz + 15.5)
  const northZ = lot.cz - lot.depth * 0.5 + 4.2; // ~252.2
  const southZ = lot.cz + lot.depth * 0.5 - 4.2; // ~283.8

  const spots: Array<{ x: number; z: number; withCab: boolean; cabSide: number }> = [
    { x: lot.cx - 21, z: northZ, withCab: true, cabSide: 1 },
    { x: lot.cx - 3, z: northZ, withCab: false, cabSide: 1 },
    { x: lot.cx + 15, z: northZ, withCab: false, cabSide: -1 },
    { x: lot.cx - 21, z: southZ, withCab: false, cabSide: 1 },
    { x: lot.cx - 3, z: southZ, withCab: true, cabSide: -1 },
    { x: lot.cx + 14, z: southZ, withCab: false, cabSide: -1 },
  ];

  const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.45, 10);

  spots.forEach((spot, idx) => {
    // Safety guard so no parked trailer ever touches port_dock_spine
    if (ctx.blueprint.isPointOnRoad(spot.x, spot.z, trailerLen * 0.5 + 2.5)) return;

    const g = new THREE.Group();
    g.position.set(spot.x, 0, spot.z);

    const bodyMat = new THREE.MeshStandardMaterial({
      color: trailerColors[idx % trailerColors.length],
      roughness: 0.55,
      metalness: 0.2,
    });
    const stripeMat = new THREE.MeshStandardMaterial({
      color: stripeColors[idx % stripeColors.length],
      roughness: 0.5,
    });

    // Trailer box elevated on axles
    const box = new THREE.Mesh(new THREE.BoxGeometry(trailerLen, trailerH, trailerW), bodyMat);
    box.position.y = 1.15 + trailerH * 0.5;
    box.castShadow = true;
    box.receiveShadow = true;
    g.add(box);

    // Logistics side stripe
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(trailerLen - 0.6, 0.48, trailerW + 0.04), stripeMat);
    stripe.position.y = 2.65;
    g.add(stripe);

    // Undercarriage frame & rear dual-axle wheels
    const frame = new THREE.Mesh(new THREE.BoxGeometry(trailerLen - 1.2, 0.35, 1.4), chassisMat);
    frame.position.y = 0.95;
    g.add(frame);

    for (const wx of [-4.6, -3.2]) {
      for (const wz of [-1.15, 1.15]) {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.rotation.x = Math.PI / 2;
        w.position.set(wx, 0.55, wz);
        g.add(w);
      }
    }

    // Front landing gear legs (when detached)
    if (!spot.withCab) {
      for (const lz of [-0.85, 0.85]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.05, 0.22), chassisMat);
        leg.position.set(3.8, 0.52, lz);
        g.add(leg);
      }
    } else {
      // Attached semi-tractor cab
      const cabX = spot.cabSide * (trailerLen * 0.5 + 1.85);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 2.8, 2.5), cabMat);
      cab.position.set(cabX, 1.9, 0);
      cab.castShadow = true;
      g.add(cab);

      const hood = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.55, 2.2), cabMat);
      hood.position.set(cabX + spot.cabSide * 2.1, 1.35, 0);
      hood.castShadow = true;
      g.add(hood);

      const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.95, 2.15), cabGlassMat);
      windshield.position.set(cabX + spot.cabSide * 1.65, 2.6, 0);
      g.add(windshield);

      for (const wz of [-1.15, 1.15]) {
        const fw = new THREE.Mesh(wheelGeo, tireMat);
        fw.rotation.x = Math.PI / 2;
        fw.position.set(cabX + spot.cabSide * 1.8, 0.55, wz);
        g.add(fw);
      }
    }

    // Red rear tail lights
    const rearX = -trailerLen * 0.5 - 0.03;
    for (const tz of [-0.95, 0.95]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.36), tailLightMat);
      tl.position.set(rearX, 1.22, tz);
      g.add(tl);
    }

    ctx.group.add(g);

    const colliderLen = spot.withCab ? trailerLen + 4.4 : trailerLen;
    const colliderCenterX = spot.withCab ? spot.x + spot.cabSide * 2.1 : spot.x;
    ctx.physics.createStaticBox(
      `port_parked_trailer_${idx}`,
      'building',
      colliderCenterX,
      2.0,
      spot.z,
      colliderLen * 0.5,
      2.0,
      trailerW * 0.5,
    );
  });
}

// ============================================================================
// Destructible Port Props (Wooden Crates, Hazard Barrels, Cones, Bollards)
// ============================================================================

function buildPortDestructibles(
  ctx: DistrictBuildContext,
  tracker: PlacementTracker,
  rng: () => number,
): void {
  const crateMat = new THREE.MeshStandardMaterial({
    map: createCrateTexture(),
    roughness: 0.85,
  });
  const barrelOrangeMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 });
  const barrelRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55 });
  const barrelBandMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
  const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 });
  const coneBaseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
  const bollardMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45, metalness: 0.25 });
  const bollardCapMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.5 });

  const crateGeo = new THREE.BoxGeometry(1.25, 1.25, 1.25);
  const barrelGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.25, 10);
  const bandGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.22, 10);
  const coneGeo = new THREE.ConeGeometry(0.32, 0.88, 8);
  const coneCollarGeo = new THREE.CylinderGeometry(0.17, 0.23, 0.18, 8);
  const coneBaseGeo = new THREE.BoxGeometry(0.7, 0.1, 0.7);
  const bollardGeo = new THREE.CylinderGeometry(0.18, 0.2, 1.15, 8);
  const bollardCapGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.16, 8);

  const canPlaceProp = (x: number, z: number): boolean => {
    if (ctx.blueprint.isPointInRiver(x, z, 2.5)) return false;
    if (tracker.overlaps(x, z, 0.65, 0.65, 0.3)) return false;
    return true;
  };

  const spawnCrate = (x: number, z: number) => {
    if (!canPlaceProp(x, z)) return;
    const mesh = new THREE.Mesh(crateGeo, crateMat);
    mesh.position.set(x, 0.625, z);
    mesh.rotation.y = (rng() - 0.5) * 0.45;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ctx.addDestructible(mesh, x, z, 0.78, 0xc28a4b);
  };

  const spawnBarrel = (x: number, z: number, red = false) => {
    if (!canPlaceProp(x, z)) return;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const body = new THREE.Mesh(barrelGeo, red ? barrelRedMat : barrelOrangeMat);
    body.position.y = 0.625;
    body.castShadow = true;
    g.add(body);
    const band = new THREE.Mesh(bandGeo, barrelBandMat);
    band.position.y = 0.68;
    g.add(band);
    ctx.addDestructible(g, x, z, 0.55, red ? 0xdc2626 : 0xf97316);
  };

  const spawnCone = (x: number, z: number) => {
    if (!canPlaceProp(x, z)) return;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const base = new THREE.Mesh(coneBaseGeo, coneBaseMat);
    base.position.y = 0.05;
    g.add(base);
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = 0.49;
    cone.castShadow = true;
    g.add(cone);
    const collar = new THREE.Mesh(coneCollarGeo, barrelBandMat);
    collar.position.y = 0.58;
    g.add(collar);
    ctx.addDestructible(g, x, z, 0.45, 0xf97316);
  };

  const spawnBollard = (x: number, z: number) => {
    if (!canPlaceProp(x, z)) return;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const post = new THREE.Mesh(bollardGeo, bollardMat);
    post.position.y = 0.575;
    post.castShadow = true;
    g.add(post);
    const cap = new THREE.Mesh(bollardCapGeo, bollardCapMat);
    cap.position.y = 1.08;
    g.add(cap);
    ctx.addDestructible(g, x, z, 0.4, 0xfacc15);
  };

  // 1. Yellow safety bollards & traffic cones framing Drive-Through Warehouse portals
  for (const px of [-210.5, -161.5]) {
    for (const pz of [181.2, 183.4, 196.6, 198.8]) {
      spawnBollard(px, pz);
    }
    spawnCone(px + (px < -186 ? -3.5 : 3.5), 183.5);
    spawnCone(px + (px < -186 ? -3.5 : 3.5), 196.5);
  }

  // 2. Dockside bollards lining port_dock_spine east shoulder (near crane)
  for (let z = 152; z <= 232; z += 10) {
    spawnBollard(-117.2, z);
  }

  // 3. Smashable wooden crate & hazard barrel clusters across the port yard!
  const propClusters: Array<{ x: number; z: number; kind: 'crates' | 'barrels' | 'mixed' }> = [
    { x: -140, z: 174, kind: 'mixed' },
    { x: -140, z: 205, kind: 'crates' },
    { x: -232, z: 175, kind: 'barrels' },
    { x: -232, z: 205, kind: 'mixed' },
    { x: -112, z: 181, kind: 'crates' },
    { x: -112, z: 209, kind: 'barrels' },
    { x: -168, z: 136, kind: 'mixed' },
    { x: -222, z: 136, kind: 'barrels' },
    { x: -258, z: 162, kind: 'barrels' },
    { x: -258, z: 206, kind: 'crates' },
    { x: -148, z: 245, kind: 'mixed' },
    { x: -228, z: 256, kind: 'barrels' },
  ];

  for (const c of propClusters) {
    if (ctx.blueprint.isPointOnRoad(c.x, c.z, 1.5)) continue;
    const offsets: Array<[number, number]> = [
      [0, 0],
      [1.7, 0.3],
      [-1.5, 0.8],
      [0.4, -1.6],
      [2.1, -1.2],
    ];
    offsets.forEach(([ox, oz], idx) => {
      const px = c.x + ox;
      const pz = c.z + oz;
      if (ctx.blueprint.isPointOnRoad(px, pz, 0.8)) return;
      if (c.kind === 'crates') {
        spawnCrate(px, pz);
      } else if (c.kind === 'barrels') {
        spawnBarrel(px, pz, idx % 2 === 0);
      } else if (idx % 3 === 0) {
        spawnCrate(px, pz);
      } else if (idx % 3 === 1) {
        spawnBarrel(px, pz, idx === 1);
      } else {
        spawnCone(px, pz);
      }
    });
  }

  // 4. Traffic cone rows guiding entry into Harbor Truck Staging Lot
  for (const cx of [-225, -157]) {
    for (const cz of [259, 263, 273, 277]) {
      if (!ctx.blueprint.isPointOnRoad(cx, cz, 1.0)) {
        spawnCone(cx, cz);
      }
    }
  }
}

// ============================================================================
// 4 Overhead Highway Gantry Sign Arches Spanning the Perimeter Highway Ring
// ============================================================================

function findClosestRoadPose(
  points: Vec3[],
  targetX: number,
  targetZ: number,
): { x: number; z: number; nx: number; nz: number; yaw: number } {
  let bestDist = Infinity;
  let bestX = targetX;
  let bestZ = targetZ;
  let bestDx = 1;
  let bestDz = 0;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((targetX - a.x) * dx + (targetZ - a.z) * dz) / lenSq)) : 0;
    const px = a.x + dx * t;
    const pz = a.z + dz * t;
    const d = Math.hypot(targetX - px, targetZ - pz);
    if (d < bestDist) {
      bestDist = d;
      bestX = px;
      bestZ = pz;
      bestDx = dx;
      bestDz = dz;
    }
  }

  const len = Math.hypot(bestDx, bestDz) || 1;
  const tx = bestDx / len;
  const tz = bestDz / len;
  // Matches Three.js local +X under rotation.y = Math.atan2(tx, tz)
  const nx = tz;
  const nz = -tx;
  return {
    x: bestX,
    z: bestZ,
    nx,
    nz,
    yaw: Math.atan2(tx, tz),
  };
}

interface HighwayGantrySpec {
  id: string;
  targetX: number;
  targetZ: number;
  leftSign: { primary: string; secondary: string; exit: string; arrow: 'down' | 'right' | 'left' };
  rightSign: { primary: string; secondary: string; exit: string; arrow: 'down' | 'right' | 'left' };
}

function buildHighwayGantries(ctx: DistrictBuildContext): void {
  const highway = ctx.blueprint.roads.find((r) => r.id === 'highway_ring');
  if (!highway || highway.points.length < 2) return;

  const steelMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.42,
    metalness: 0.65,
  });
  const darkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.55,
    metalness: 0.6,
  });
  const footingMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.88,
    flatShading: true,
  });
  const signBackMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.65,
    metalness: 0.35,
  });
  const lampEmissiveMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xfff3c4,
    emissiveIntensity: 0.45,
    roughness: 0.2,
  });
  ctx.emissiveMaterials.push(lampEmissiveMat);

  const specs: HighwayGantrySpec[] = [
    {
      id: 'gantry_north',
      targetX: 40,
      targetZ: -314,
      leftSign: { primary: 'DOWNTOWN', secondary: 'PRECINCT • PARK', exit: 'EXIT 12', arrow: 'right' },
      rightSign: { primary: 'SUBURBS', secondary: 'WEST LOOP', exit: '', arrow: 'down' },
    },
    {
      id: 'gantry_east',
      targetX: 314,
      targetZ: -30,
      leftSign: { primary: 'MIDTOWN MALL', secondary: 'COMMERCIAL', exit: 'EXIT 07', arrow: 'right' },
      rightSign: { primary: 'HARBOR PORT', secondary: 'SOUTH VIADUCT', exit: '', arrow: 'down' },
    },
    {
      id: 'gantry_west',
      targetX: -312,
      targetZ: -100,
      leftSign: { primary: 'SUBURBS', secondary: 'NORTH CRESCENT', exit: 'EXIT 04', arrow: 'right' },
      rightSign: { primary: 'INDUSTRIAL PORT', secondary: 'CARGO DOCKS', exit: '', arrow: 'down' },
    },
    {
      id: 'gantry_south',
      targetX: 140,
      targetZ: 310,
      leftSign: { primary: 'HARBOR PORT', secondary: 'SOUTH VIADUCT', exit: '', arrow: 'down' },
      rightSign: { primary: 'MIDTOWN', secondary: 'DOWNTOWN', exit: 'EXIT 09', arrow: 'right' },
    },
  ];

  // Highway width is 22m (±11m), so place vertical supports strictly outside at ±13.2m!
  const supportOffset = 13.2;
  const beamY = 8.5;
  const spanWidth = supportOffset * 2 + 1.4; // 27.8m total overhead truss width

  for (const spec of specs) {
    const pose = findClosestRoadPose(highway.points, spec.targetX, spec.targetZ);

    const g = new THREE.Group();
    g.position.set(pose.x, 0, pose.z);
    // Align local +Z with road tangent, local +X with road right normal
    g.rotation.y = pose.yaw;

    // Twin Vertical Steel Support Towers OUTSIDE the 22m highway
    for (const side of [-1, 1]) {
      const lx = side * supportOffset;

      // Concrete safety footing
      const footing = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.2, 1.8), footingMat);
      footing.position.set(lx, 0.6, 0);
      footing.castShadow = true;
      footing.receiveShadow = true;
      g.add(footing);

      // Twin vertical lattice columns per side
      for (const lz of [-0.45, 0.45]) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(0.42, beamY + 0.8, 0.42), steelMat);
        col.position.set(lx, (beamY + 0.8) * 0.5, lz);
        col.castShadow = true;
        g.add(col);
      }

      // Horizontal rungs along vertical tower
      for (let ry = 2.0; ry <= beamY; ry += 1.6) {
        const rung = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 1.05), darkSteelMat);
        rung.position.set(lx, ry, 0);
        g.add(rung);
      }

      // Small rotated collider strictly outside the highway carriageway!
      const worldColX = pose.x + pose.nx * lx;
      const worldColZ = pose.z + pose.nz * lx;
      addRotatedStaticBox(
        ctx,
        `${spec.id}_support_${side > 0 ? 'r' : 'l'}`,
        worldColX,
        4.4,
        worldColZ,
        0.78,
        4.4,
        0.92,
        pose.yaw,
      );
    }

    // Overhead Box-Truss Beam at y = 8.5m (clear height > 7.8m!)
    for (const cy of [beamY - 0.55, beamY + 0.55]) {
      for (const cz of [-0.45, 0.45]) {
        const chord = new THREE.Mesh(new THREE.BoxGeometry(spanWidth, 0.24, 0.24), steelMat);
        chord.position.set(0, cy, cz);
        chord.castShadow = true;
        g.add(chord);
      }
    }

    // Vertical & diagonal truss struts across the span
    for (let sx = -supportOffset + 1.5; sx <= supportOffset - 1.5; sx += 2.6) {
      const vStrut = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.1, 0.95), darkSteelMat);
      vStrut.position.set(sx, beamY, 0);
      g.add(vStrut);
    }

    // Two Large Double-Sided Green Highway Exit Sign Panels
    const panelSpecs = [
      { localX: -5.4, data: spec.leftSign },
      { localX: 5.4, data: spec.rightSign },
    ];

    for (const ps of panelSpecs) {
      const signTex = createHighwaySignTexture(
        ps.data.primary,
        ps.data.secondary,
        ps.data.exit,
        ps.data.arrow,
      );
      const signFaceMat = new THREE.MeshStandardMaterial({
        map: signTex,
        roughness: 0.42,
        metalness: 0.1,
      });

      // BoxGeometry material order: +X, -X, +Y, -Y, +Z (front), -Z (back)
      const panelMats = [
        signBackMat,
        signBackMat,
        signBackMat,
        signBackMat,
        signFaceMat,
        signFaceMat,
      ];
      const panel = new THREE.Mesh(new THREE.BoxGeometry(8.6, 2.75, 0.24), panelMats);
      panel.position.set(ps.localX, beamY + 0.45, 0);
      panel.castShadow = true;
      g.add(panel);

      // Sign illumination walkway brackets & glowing lamps on both traffic faces
      for (const fz of [-0.75, 0.75]) {
        const lampBar = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.14, 0.22), lampEmissiveMat);
        lampBar.position.set(ps.localX, beamY - 1.05, fz);
        g.add(lampBar);

        for (const bx of [-2.0, 2.0]) {
          const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.75), darkSteelMat);
          bracket.position.set(ps.localX + bx, beamY - 1.05, fz * 0.5);
          g.add(bracket);
        }
      }
    }

    ctx.group.add(g);
  }
}

// ============================================================================
// Main District Entry Point
// ============================================================================

export function buildIndustrialPortDistrict(ctx: DistrictBuildContext): void {
  const rng = createRng(0x706f7274); // Deterministic 'port' seed
  const tracker = new PlacementTracker();

  // Reserve landmark footprints so secondary container stacks / silos never overlap them
  for (const lm of ctx.blueprint.landmarks) {
    if (lm.district === 'industrial') {
      // Reserve extra depth for drive-through warehouse bays (z in [174, 206])
      const extraD = lm.kind === 'drive_through_warehouse' ? 4.5 : 2.0;
      tracker.reserve(lm.x, lm.z, lm.width * 0.5 + 2.0, lm.depth * 0.5 + extraD);
    }
  }

  const hazardTex = createHazardChevronTexture();

  // 1. Signature Port Landmarks
  buildHarborGantryCrane(ctx, hazardTex);
  buildDriveThroughWarehouse(ctx, hazardTex);

  // 2. Remaining Industrial / Port Plots (guarded by ctx.isPlotClear & tracker)
  buildContainerYards(ctx, tracker, rng);
  buildIndustrialSilos(ctx, tracker);

  // 3. Moored Harbor Vessels floating on the Harbor River (away from bridges)
  buildHarborVessels(ctx);

  // 4. Parked Semi-Truck Trailers neatly along north/south edges of lot_port_trucks
  buildTruckStagingLot(ctx);

  // 5. Destructible Port Props (crates, hazard barrels, cones, bollards)
  buildPortDestructibles(ctx, tracker, rng);

  // 6. 4 Overhead Highway Gantry Sign Arches spanning the Perimeter Highway Ring
  buildHighwayGantries(ctx);
}
