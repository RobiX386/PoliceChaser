import * as THREE from 'three';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { CityTexturePack } from '../../rendering/ProceduralTextures';
import type { CityBlueprint, ParkingLotDef, RoadPathDef, Vec3 } from './CityBlueprint';

/**
 * Generates a continuous 3D ribbon mesh following an arbitrary curved/elevated polyline.
 */
function buildRibbonGeometry(points: Vec3[], width: number, closed = false, uvScale = 18): THREE.BufferGeometry {
  const pts = closed ? [...points, points[0]] : points;
  const n = pts.length;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let accumDist = 0;
  const halfW = width * 0.5;

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    if (i > 0) {
      accumDist += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    }

    // Compute smooth tangent in XZ
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(n - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;

    // Perpendicular right vector in XZ
    const rx = -tz;
    const rz = tx;

    // Left and right ribbon edge vertices
    positions.push(p.x - rx * halfW, p.y, p.z - rz * halfW);
    positions.push(p.x + rx * halfW, p.y, p.z + rz * halfW);

    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, accumDist / uvScale, 1, accumDist / uvScale);

    if (i < n - 1) {
      const base = i * 2;
      // Counter-clockwise when viewed from +Y so ribbon faces upward cleanly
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

function createAlleyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#737067';
  ctx.fillRect(0, 0, 128, 128);
  // Subtle weathered concrete seams & gravel edges
  ctx.fillStyle = '#928e82';
  ctx.fillRect(0, 0, 10, 128);
  ctx.fillRect(118, 0, 10, 128);
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createParkingLotTexture(stallRows: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#4e5451';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.05)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }

  // Outer perimeter yellow curb line
  ctx.strokeStyle = 'rgba(245, 208, 66, 0.7)';
  ctx.lineWidth = 6;
  ctx.strokeRect(12, 12, 488, 488);

  // White parking stall rows with driving aisles between them
  ctx.strokeStyle = 'rgba(245, 245, 240, 0.85)';
  ctx.lineWidth = 4;
  const rows = Math.max(2, stallRows);
  for (let r = 0; r < rows; r++) {
    const y = 78 + (r * (512 - 156)) / Math.max(1, rows - 1);
    ctx.beginPath();
    ctx.moveTo(54, y);
    ctx.lineTo(458, y);
    ctx.stroke();

    for (let x = 54; x <= 458; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, y - 34);
      ctx.lineTo(x, y + 34);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function buildRoadAndWaterInfrastructure(
  blueprint: CityBlueprint,
  textures: CityTexturePack,
  physics: PhysicsWorld,
): { group: THREE.Group; waterMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();

  // 1. Base lush terrain plane (extended cleanly beyond 720m city)
  const grassTex = textures.grass.clone();
  grassTex.repeat.set(48, 48);
  grassTex.needsUpdate = true;
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(blueprint.worldHalf * 2 + 280, blueprint.worldHalf * 2 + 280),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 0.95 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.04;
  ground.receiveShadow = true;
  group.add(ground);

  // Subtle concrete ground aprons under Downtown & Industrial/Port districts
  const portGround = new THREE.Mesh(
    new THREE.PlaneGeometry(265, 245),
    new THREE.MeshStandardMaterial({ color: 0x8a9198, roughness: 0.92 }),
  );
  portGround.rotation.x = -Math.PI / 2;
  portGround.position.set(-190, -0.02, 200);
  portGround.receiveShadow = true;
  group.add(portGround);

  const downtownPad = new THREE.Mesh(
    new THREE.PlaneGeometry(310, 320),
    new THREE.MeshStandardMaterial({ map: textures.sidewalk, roughness: 0.92 }),
  );
  downtownPad.rotation.x = -Math.PI / 2;
  downtownPad.position.set(145, -0.025, -145);
  downtownPad.receiveShadow = true;
  group.add(downtownPad);

  // 2. Harbor River (curved water ribbon + concrete embankments + water-edge colliders!)
  const riverPts3D: Vec3[] = blueprint.riverPoints.map((p) => ({ x: p.x, y: 0.004, z: p.z }));
  const bankRibbon = buildRibbonGeometry(riverPts3D, blueprint.riverWidth + 8, false, 20);
  const bankMesh = new THREE.Mesh(
    bankRibbon,
    new THREE.MeshStandardMaterial({ color: 0x949a96, roughness: 0.9, flatShading: true }),
  );
  bankMesh.receiveShadow = true;
  group.add(bankMesh);

  const waterPts3D: Vec3[] = blueprint.riverPoints.map((p) => ({ x: p.x, y: 0.016, z: p.z }));
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1b84a8,
    emissive: 0x0a3952,
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.3,
  });
  const waterMesh = new THREE.Mesh(
    buildRibbonGeometry(waterPts3D, blueprint.riverWidth, false, 24),
    waterMat,
  );
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // Place low waterfront concrete barrier curbs along riverbanks (skipping bridge crossings!)
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xb8b5a8, roughness: 0.85, flatShading: true });
  for (let i = 0; i < blueprint.riverPoints.length - 1; i++) {
    const a = blueprint.riverPoints[i];
    const b = blueprint.riverPoints[i + 1];
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1) continue;
    const nx = -dz / segLen;
    const nz = dx / segLen;
    const yaw = Math.atan2(dx, dz);

    for (const side of [-1, 1]) {
      const bx = mx + nx * side * (blueprint.riverWidth * 0.5 + 1.4);
      const bz = mz + nz * side * (blueprint.riverWidth * 0.5 + 1.4);

      // Leave clear gap wherever a bridge approaches the bank!
      let nearBridge = false;
      for (const br of blueprint.bridges) {
        const bmx = (br.start.x + br.end.x) * 0.5;
        const bmz = (br.start.z + br.end.z) * 0.5;
        if (Math.hypot(bx - bmx, bz - bmz) < 38) {
          nearBridge = true;
          break;
        }
      }
      if (nearBridge) continue;

      const curb = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.85, segLen * 0.92), curbMat);
      curb.position.set(bx, 0.42, bz);
      curb.rotation.y = yaw;
      curb.castShadow = true;
      curb.receiveShadow = true;
      group.add(curb);

      // Physics barrier preventing cars from driving straight into water off-bridge
      const rb = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(bx, 0.9, bz)
        .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
      const body = physics.world.createRigidBody(rb);
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(0.85, 0.9, segLen * 0.46),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: `river_wall_${i}_${side}` });
    }
  }

  // 3. Textured Ribbon Roads (with distinct materials per RoadKind!)
  const alleyTex = createAlleyTexture();
  const roadMaterials: Record<RoadPathDef['kind'], THREE.MeshStandardMaterial> = {
    highway: new THREE.MeshStandardMaterial({ map: textures.roadHighway, roughness: 0.86 }),
    avenue: new THREE.MeshStandardMaterial({ map: textures.roadStraight, roughness: 0.88 }),
    suburban: new THREE.MeshStandardMaterial({ map: textures.roadStraight, roughness: 0.9 }),
    port: new THREE.MeshStandardMaterial({ map: textures.roadHighway, roughness: 0.9 }),
    bridge: new THREE.MeshStandardMaterial({ map: textures.roadHighway, roughness: 0.84 }),
    alley: new THREE.MeshStandardMaterial({ map: alleyTex, roughness: 0.95 }),
  };

  // Layer heights slightly so highways & bridges always render crisply above junctions & riverbanks
  const kindLayerY: Record<RoadPathDef['kind'], number> = {
    alley: 0.028,
    suburban: 0.036,
    port: 0.04,
    avenue: 0.046,
    highway: 0.056,
    bridge: 0.075,
  };

  for (const road of blueprint.roads) {
    const yOffset = kindLayerY[road.kind];
    const lifted = road.points.map((p) => ({ x: p.x, y: p.y + yOffset, z: p.z }));
    const geo = buildRibbonGeometry(lifted, road.width, road.closed ?? false, road.kind === 'alley' ? 12 : 18);
    const mesh = new THREE.Mesh(geo, roadMaterials[road.kind]);
    mesh.receiveShadow = true;
    group.add(mesh);

    // Subtle sidewalk curb shoulders on suburban & avenue roads
    if (road.kind === 'suburban' || road.kind === 'avenue') {
      const shoulder = buildRibbonGeometry(
        road.points.map((p) => ({ x: p.x, y: 0.008, z: p.z })),
        road.width + 5.2,
        road.closed ?? false,
        14,
      );
      const sMesh = new THREE.Mesh(
        shoulder,
        new THREE.MeshStandardMaterial({ map: textures.sidewalk, roughness: 0.92 }),
      );
      sMesh.receiveShadow = true;
      group.add(sMesh);
    }
  }

  // Smooth circular asphalt junction caps at road intersections (>= 3 connections)
  const capMat = new THREE.MeshStandardMaterial({ color: 0x5c625c, roughness: 0.88 });
  for (const node of blueprint.roadGraph.nodes.values()) {
    if (node.neighbors.length < 3) continue;
    const h = blueprint.getSurfaceHeightAt(node.x, node.z);
    if (h > 0.2) continue;
    const cap = new THREE.Mesh(new THREE.CircleGeometry(10.5, 16), capMat);
    cap.rotation.x = -Math.PI / 2;
    cap.position.set(node.x, 0.036, node.z);
    cap.receiveShadow = true;
    group.add(cap);
  }

  // 4. Bridge Structural Details: Deck thickness, concrete piers, steel side rails + colliders!
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.55 });
  const pierMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.85, flatShading: true });
  const railAccentMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.4, metalness: 0.4 });

  for (const br of blueprint.bridges) {
    const road = blueprint.roads.find((r) => r.id === br.roadId);
    if (!road) continue;

    const dx = br.end.x - br.start.x;
    const dz = br.end.z - br.start.z;
    const totalLen = Math.hypot(dx, dz);
    const yaw = Math.atan2(dx, dz);
    const nx = -dz / totalLen;
    const nz = dx / totalLen;

    // Support piers along the middle span
    for (const frac of [0.32, 0.5, 0.68]) {
      const px = br.start.x + dx * frac;
      const pz = br.start.z + dz * frac;
      for (const side of [-0.36, 0.36]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(1.6, br.deckHeight + 1.5, 1.8), pierMat);
        pier.position.set(px + nx * br.width * side, (br.deckHeight - 1.5) * 0.5, pz + nz * br.width * side);
        pier.castShadow = true;
        group.add(pier);
      }
    }

    // Side guardrails + arch trusses following bridge elevation
    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const slopePitch = -Math.atan2(b.y - a.y, segLen);
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;
      const mz = (a.z + b.z) * 0.5;

      // Solid deck underside slab
      const slab = new THREE.Mesh(new THREE.BoxGeometry(br.width + 0.8, 0.65, segLen + 0.4), pierMat);
      slab.position.set(mx, my - 0.3, mz);
      slab.rotation.set(0, yaw, 0);
      slab.rotateX(slopePitch);
      slab.castShadow = true;
      group.add(slab);

      for (const side of [-1, 1]) {
        const rx = mx + nx * side * (br.width * 0.5 + 0.35);
        const rz = mz + nz * side * (br.width * 0.5 + 0.35);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.15, segLen + 0.2), steelMat);
        rail.position.set(rx, my + 0.55, rz);
        rail.rotation.set(0, yaw, 0);
        rail.rotateX(slopePitch);
        rail.castShadow = true;
        group.add(rail);
      }
    }

    // Overhead bridge arch portals on the two urban bridges & highway viaduct towers
    const midX = (br.start.x + br.end.x) * 0.5;
    const midZ = (br.start.z + br.end.z) * 0.5;
    for (const side of [-1, 1]) {
      const tower = new THREE.Mesh(new THREE.BoxGeometry(1.1, 7.5, 1.4), railAccentMat);
      tower.position.set(
        midX + nx * side * (br.width * 0.5 + 0.45),
        br.deckHeight + 3.7,
        midZ + nz * side * (br.width * 0.5 + 0.45),
      );
      tower.rotation.y = yaw;
      tower.castShadow = true;
      group.add(tower);
    }
    const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(br.width + 1.8, 0.9, 1.1), railAccentMat);
    crossBeam.position.set(midX, br.deckHeight + 7.2, midZ);
    crossBeam.rotation.y = yaw;
    crossBeam.castShadow = true;
    group.add(crossBeam);

    // Bridge side guardrail physics colliders (keeps cars safely on bridge!)
    for (const side of [-1, 1]) {
      const rx = midX + nx * side * (br.width * 0.5 + 0.55);
      const rz = midZ + nz * side * (br.width * 0.5 + 0.55);
      const rb = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(rx, 2.2, rz)
        .setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) });
      const body = physics.world.createRigidBody(rb);
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(0.45, 3.0, totalLen * 0.48),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: `${br.id}_rail_${side}` });
    }
  }

  // 5. Downtown Roundabout Central Green Island
  const rb = blueprint.roundabout;
  const islandR = rb.radius - rb.roadWidth * 0.5 - 0.8;
  const islandCurb = new THREE.Mesh(
    new THREE.CylinderGeometry(islandR + 0.8, islandR + 1.0, 0.35, 28),
    new THREE.MeshStandardMaterial({ color: 0xc9c4b0, roughness: 0.9 }),
  );
  islandCurb.position.set(rb.x, 0.17, rb.z);
  islandCurb.receiveShadow = true;
  group.add(islandCurb);

  const islandLawn = new THREE.Mesh(
    new THREE.CylinderGeometry(islandR, islandR, 0.42, 28),
    new THREE.MeshStandardMaterial({ map: textures.grass, roughness: 0.92 }),
  );
  islandLawn.position.set(rb.x, 0.2, rb.z);
  islandLawn.receiveShadow = true;
  group.add(islandLawn);

  // Central roundabout fountain monument (solid collider)
  const monBase = new THREE.Mesh(
    new THREE.CylinderGeometry(4.2, 4.8, 1.3, 12),
    new THREE.MeshStandardMaterial({ color: 0xd6d3c9, flatShading: true }),
  );
  monBase.position.set(rb.x, 0.95, rb.z);
  monBase.castShadow = true;
  group.add(monBase);
  const monWater = new THREE.Mesh(
    new THREE.CylinderGeometry(3.4, 3.4, 1.36, 12),
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.2 }),
  );
  monWater.position.set(rb.x, 0.98, rb.z);
  group.add(monWater);
  physics.createStaticBox('roundabout_monument', 'building', rb.x, 1.0, rb.z, 4.3, 1.0, 4.3);

  // 6. Drivable Open Parking Lots (with crisp stall lines!)
  const addParkingLot = (lot: ParkingLotDef) => {
    const tex = createParkingLotTexture(lot.stallRows);
    const pad = new THREE.Mesh(
      new THREE.PlaneGeometry(lot.width, lot.depth),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88 }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.rotation.z = lot.rotationY;
    pad.position.set(lot.cx, 0.022, lot.cz);
    pad.receiveShadow = true;
    group.add(pad);
  };
  for (const lot of blueprint.parkingLots) {
    addParkingLot(lot);
  }

  return { group, waterMat };
}
