import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { EventBus } from '../core/EventBus';
import type { CityLayoutData, RepairStationDef } from './CityLayout';
import type { CityTexturePack } from '../rendering/ProceduralTextures';

export interface DestructibleProp {
  id: string;
  mesh: THREE.Object3D;
  x: number;
  z: number;
  radius: number;
  color: number;
  destroyed: boolean;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

export interface OccluderBuilding {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  materials: THREE.MeshStandardMaterial[];
  opacity: number;
}

export interface OpenWorldCity {
  group: THREE.Group;
  destructibles: DestructibleProp[];
  emissiveMaterials: THREE.MeshStandardMaterial[];
  repairStations: RepairStationDef[];
  bounds: number;
  updateDestructibles: (
    vehicles: Array<{ x: number; z: number; vx: number; vz: number; isPlayer: boolean }>,
    dt: number,
    onPlayerSmash: () => void,
  ) => void;
  updateOcclusion: (
    camPos: THREE.Vector3,
    targets: Array<{ x: number; y: number; z: number }>,
    dt: number,
  ) => void;
  updateWorldAnimations: (time: number) => void;
}

const CONTAINER_COLORS = [0xd64545, 0x2b6cb0, 0x2f855a, 0xd97706, 0x475569];
const COMMERCIAL_COLORS = [0xe6d5b8, 0xc8d9e6, 0xe8c7c8, 0xc9dec9, 0xd8cee6];

function createPalmTree(x: number, z: number, height: number): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8b6b4a, roughness: 0.9, flatShading: true });
  const frondMat = new THREE.MeshStandardMaterial({ color: 0x4d8b31, roughness: 0.85, flatShading: true });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.34, height, 6), trunkMat);
  trunk.position.y = height * 0.5;
  trunk.rotation.z = 0.08;
  trunk.castShadow = true;
  g.add(trunk);

  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.65, 3.2, 4), frondMat);
    frond.position.set(Math.cos(angle) * 1.1, height - 0.1, Math.sin(angle) * 1.1);
    frond.rotation.z = -Math.PI * 0.42;
    frond.rotation.y = -angle;
    frond.castShadow = true;
    g.add(frond);
  }
  g.position.set(x, 0.25, z);
  return g;
}

function createLeafyTree(x: number, z: number, scale: number): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28 * scale, 0.42 * scale, 2.2 * scale, 6),
    new THREE.MeshStandardMaterial({ color: 0x6b4f35, roughness: 0.92, flatShading: true }),
  );
  trunk.position.y = 1.1 * scale;
  trunk.castShadow = true;
  g.add(trunk);

  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0x4b7829,
    roughness: 0.9,
    flatShading: true,
  });
  const crown1 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.3 * scale, 1), foliageMat);
  crown1.position.y = 3.2 * scale;
  crown1.scale.set(1.2, 0.86, 1.2);
  crown1.castShadow = true;
  g.add(crown1);

  const crown2 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.55 * scale, 1), foliageMat);
  crown2.position.set(0.95 * scale, 3.8 * scale, 0.6 * scale);
  crown2.castShadow = true;
  g.add(crown2);

  const crown3 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35 * scale, 1), foliageMat);
  crown3.position.set(-0.9 * scale, 3.5 * scale, -0.5 * scale);
  crown3.castShadow = true;
  g.add(crown3);

  g.position.set(x, 0.25, z);
  return g;
}

function createMailbox(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const post = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 1.25, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, flatShading: true }),
  );
  post.position.y = 0.62;
  post.castShadow = true;
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.28, 0.58),
    new THREE.MeshStandardMaterial({ color: 0x334155, flatShading: true }),
  );
  box.position.y = 1.3;
  box.castShadow = true;
  g.add(post, box);
  g.position.set(x, 0.22, z);
  return g;
}

function createStopSign(x: number, z: number): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 2.7, 5),
    new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5 }),
  );
  pole.position.y = 1.35;
  pole.castShadow = true;
  const plate = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.45, 0.08, 8),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, flatShading: true }),
  );
  plate.rotation.x = Math.PI / 2;
  plate.position.y = 2.65;
  plate.castShadow = true;
  g.add(pole, plate);
  g.position.set(x, 0.22, z);
  return g;
}

export function buildOpenWorldCity(
  layout: CityLayoutData,
  textures: CityTexturePack,
  physics: PhysicsWorld,
  events: EventBus,
): OpenWorldCity {
  const group = new THREE.Group();
  const destructibles: DestructibleProp[] = [];
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const occluders: OccluderBuilding[] = [];
  const repairBeacons: THREE.Object3D[] = [];

  const { gridSize, blockSpacing, roadWidth, highwayWidth, halfSpan, arenaHalf } = layout;

  // Base grass terrain
  const baseGrassTex = textures.grass.clone();
  baseGrassTex.repeat.set(36, 36);
  baseGrassTex.needsUpdate = true;
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(arenaHalf * 2 + 240, arenaHalf * 2 + 240),
    new THREE.MeshStandardMaterial({ map: baseGrassTex, roughness: 0.95 }),
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.02;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Build textured road segments between intersections
  const intersectionMat = new THREE.MeshStandardMaterial({
    map: textures.intersection,
    roughness: 0.88,
  });

  for (const seg of layout.roadGraph.segments) {
    const a = layout.roadGraph.nodes.get(seg.from)!;
    const b = layout.roadGraph.nodes.get(seg.to)!;
    const isHorizontal = Math.abs(a.z - b.z) < 0.1;
    const isHighway = seg.width >= highwayWidth;

    const segLen = Math.hypot(b.x - a.x, b.z - a.z) - seg.width;
    if (segLen <= 1) continue;

    const tex = (isHighway ? textures.roadHighway : textures.roadStraight).clone();
    tex.repeat.set(1, Math.max(1, Math.round(segLen / 18)));
    tex.needsUpdate = true;

    const segMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88 });
    const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(seg.width, segLen), segMat);
    roadMesh.rotation.x = -Math.PI / 2;
    if (isHorizontal) {
      roadMesh.rotation.z = Math.PI / 2;
    }
    roadMesh.position.set((a.x + b.x) * 0.5, 0.015, (a.z + b.z) * 0.5);
    roadMesh.receiveShadow = true;
    group.add(roadMesh);
  }

  // Build crisp crosswalk intersections at every road node
  for (const node of layout.roadGraph.nodes.values()) {
    const isEdge = Math.abs(node.x) >= halfSpan - 1 || Math.abs(node.z) >= halfSpan - 1;
    const w = isEdge ? highwayWidth : roadWidth;
    const inter = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.2, w + 0.2), intersectionMat);
    inter.rotation.x = -Math.PI / 2;
    inter.position.set(node.x, 0.02, node.z);
    inter.receiveShadow = true;
    group.add(inter);
  }

  // Shared materials
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalk,
    roughness: 0.9,
  });
  const grassBlockMat = new THREE.MeshStandardMaterial({
    map: textures.grass,
    roughness: 0.94,
  });
  const concreteYardMat = new THREE.MeshStandardMaterial({
    color: 0x8b929a,
    roughness: 0.92,
  });
  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d6,
    emissive: 0xffd57a,
    emissiveIntensity: 0.55,
  });
  emissiveMaterials.push(lampGlowMat);

  // Deterministic RNG for consistent open-world layout
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  let propCounter = 0;

  const addDestructible = (mesh: THREE.Object3D, x: number, z: number, radius: number, color: number) => {
    group.add(mesh);
    destructibles.push({
      id: `prop_${propCounter++}`,
      mesh,
      x,
      z,
      radius,
      color,
      destroyed: false,
      vel: new THREE.Vector3(),
      rotVel: new THREE.Vector3(),
      life: 3.0,
    });
  };

  // Populate all 36 city blocks by district!
  for (const block of layout.blocks) {
    const { cx, cz, size, district, isPlaza, bx, bz } = block;
    const padSize = size - 1.5;

    // Raised curb & sidewalk pad
    const pad = new THREE.Mesh(new THREE.BoxGeometry(padSize, 0.24, padSize), sidewalkMat);
    pad.position.set(cx, 0.12, cz);
    pad.receiveShadow = true;
    group.add(pad);

    if (isPlaza) {
      // Downtown Civic Park Plaza
      const park = new THREE.Mesh(new THREE.BoxGeometry(padSize - 7, 0.28, padSize - 7), grassBlockMat);
      park.position.set(cx, 0.14, cz);
      park.receiveShadow = true;
      group.add(park);

      const fountain = new THREE.Mesh(
        new THREE.CylinderGeometry(5.5, 6.2, 1.4, 10),
        new THREE.MeshStandardMaterial({ color: 0xd6d3c9, flatShading: true }),
      );
      fountain.position.set(cx, 0.8, cz);
      fountain.castShadow = true;
      group.add(fountain);
      const water = new THREE.Mesh(
        new THREE.CylinderGeometry(4.6, 4.6, 1.45, 10),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.2 }),
      );
      water.position.set(cx, 0.82, cz);
      group.add(water);
      physics.createStaticBox('plaza_fountain', 'building', cx, 1.0, cz, 5.6, 1.0, 5.6);

      group.add(createPalmTree(cx - 14, cz - 14, 7.5));
      group.add(createPalmTree(cx + 14, cz - 14, 7.2));
      group.add(createPalmTree(cx - 14, cz + 14, 7.8));
      group.add(createPalmTree(cx + 14, cz + 14, 7.4));
    } else if (district === 'suburbs') {
      // Lush green lawn inner yard + 2x2 California suburban houses with shingled pitched roofs
      const lawn = new THREE.Mesh(new THREE.BoxGeometry(padSize - 6, 0.27, padSize - 6), grassBlockMat);
      lawn.position.set(cx, 0.14, cz);
      lawn.receiveShadow = true;
      group.add(lawn);

      const subOffset = padSize * 0.23;
      const lots: Array<[number, number]> = [
        [-subOffset, -subOffset],
        [subOffset, -subOffset],
        [-subOffset, subOffset],
        [subOffset, subOffset],
      ];

      lots.forEach(([ox, oz], idx) => {
        const x = cx + ox;
        const z = cz + oz;
        const w = 10 + rand() * 4;
        const d = 9 + rand() * 4;
        const h = 4.2 + rand() * 2.2;

        const wallMat = new THREE.MeshStandardMaterial({
          color: idx % 2 === 0 ? 0xf2e4c9 : 0xe8d5b7,
          roughness: 0.85,
          flatShading: true,
        });
        const roofMat = new THREE.MeshStandardMaterial({
          map: (bx + bz + idx) % 2 === 0 ? textures.roofGreen : textures.roofTerracotta,
          roughness: 0.8,
        });

        const house = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat);
        house.position.set(x, h * 0.5 + 0.24, z);
        house.castShadow = true;
        house.receiveShadow = true;
        group.add(house);

        // Pitched pyramid roof
        const roofH = 3.2;
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, roofH, 4), roofMat);
        roof.position.set(x, h + roofH * 0.5 + 0.24, z);
        roof.rotation.y = Math.PI / 4;
        roof.castShadow = true;
        group.add(roof);

        physics.createStaticBox(`house_${bx}_${bz}_${idx}`, 'building', x, h * 0.5 + 0.24, z, w * 0.5, h * 0.5, d * 0.5);

        // Lush tree or palm in yard corner
        if (rand() > 0.35) {
          const tx = x + (ox > 0 ? 7.5 : -7.5);
          const tz = z + (oz > 0 ? 7.5 : -7.5);
          group.add(rand() > 0.45 ? createLeafyTree(tx, tz, 1.0 + rand() * 0.4) : createPalmTree(tx, tz, 7 + rand() * 2));
        }
      });

      // Trimmed Smash Cops Heat hedges lining the suburban lawn perimeter!
      const hedgeMat = new THREE.MeshStandardMaterial({
        color: 0x3b6324,
        roughness: 0.95,
        flatShading: true,
      });
      const hedgeSpan = padSize * 0.34;
      const hedgeEdge = padSize * 0.5 - 3.6;
      const hedgePieces: Array<[number, number, number, number]> = [
        [cx - hedgeSpan * 0.65, cz - hedgeEdge, hedgeSpan, 1.2],
        [cx + hedgeSpan * 0.65, cz + hedgeEdge, hedgeSpan, 1.2],
        [cx - hedgeEdge, cz + hedgeSpan * 0.65, 1.2, hedgeSpan],
        [cx + hedgeEdge, cz - hedgeSpan * 0.65, 1.2, hedgeSpan],
      ];
      for (const [hx, hz, hw, hd] of hedgePieces) {
        const hedge = new THREE.Mesh(new THREE.BoxGeometry(hw, 1.25, hd), hedgeMat);
        hedge.position.set(hx, 0.88, hz);
        hedge.castShadow = true;
        hedge.receiveShadow = true;
        group.add(hedge);
      }

      // Red fire hydrant & destructible suburban mailbox on curb!
      const edge = padSize * 0.5 - 1.6;
      const hydrant = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.38, 1.1, 6),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, flatShading: true }),
      );
      hydrant.position.set(cx - edge, 0.75, cz - edge);
      hydrant.castShadow = true;
      addDestructible(hydrant, cx - edge, cz - edge, 0.85, 0x38bdf8);

      const mailbox = createMailbox(cx + edge, cz);
      addDestructible(mailbox, cx + edge, cz, 0.8, 0xf8fafc);
    } else if (district === 'downtown') {
      // Mid-rise architectural towers with lit windows + X-Ray occlusion fade
      const subOffset = padSize * 0.23;
      const lots: Array<[number, number]> = [
        [-subOffset, -subOffset],
        [subOffset, -subOffset],
        [-subOffset, subOffset],
        [subOffset, subOffset],
      ];

      lots.forEach(([ox, oz], idx) => {
        const x = cx + ox;
        const z = cz + oz;
        const w = 16 + rand() * 6;
        const d = 16 + rand() * 6;
        const h = 10 + rand() * 11;

        const facadeMat = new THREE.MeshStandardMaterial({
          map: textures.downtownFacade,
          emissiveMap: textures.downtownEmissive,
          emissive: new THREE.Color(0xffd27d),
          emissiveIntensity: 0.25,
          roughness: 0.65,
        });
        emissiveMaterials.push(facadeMat);

        const roofMat = new THREE.MeshStandardMaterial({
          color: 0x475569,
          roughness: 0.85,
          flatShading: true,
        });

        const tower = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), facadeMat);
        tower.position.set(x, h * 0.5 + 0.24, z);
        tower.castShadow = true;
        tower.receiveShadow = true;
        group.add(tower);

        const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.8, d * 0.88), roofMat);
        roof.position.set(x, h + 0.64, z);
        roof.castShadow = true;
        group.add(roof);

        occluders.push({
          minX: x - w * 0.5 - 1.2,
          maxX: x + w * 0.5 + 1.2,
          minY: 0,
          maxY: h + 1.2,
          minZ: z - d * 0.5 - 1.2,
          maxZ: z + d * 0.5 + 1.2,
          materials: [facadeMat, roofMat],
          opacity: 1,
        });

        physics.createStaticBox(`tower_${bx}_${bz}_${idx}`, 'building', x, h * 0.5 + 0.24, z, w * 0.5, h * 0.5, d * 0.5);
      });
    } else if (district === 'industrial') {
      // Concrete port yard with colorful corrugated shipping containers & warehouses
      const yard = new THREE.Mesh(new THREE.BoxGeometry(padSize - 3, 0.26, padSize - 3), concreteYardMat);
      yard.position.set(cx, 0.13, cz);
      yard.receiveShadow = true;
      group.add(yard);

      // Warehouse on one side
      const whW = 22;
      const whD = 16;
      const whH = 7.5;
      const whX = cx - 10;
      const whZ = cz - 11;
      const whMat = new THREE.MeshStandardMaterial({
        map: textures.containerCorrugated,
        color: 0x64748b,
        roughness: 0.78,
      });
      const wh = new THREE.Mesh(new THREE.BoxGeometry(whW, whH, whD), whMat);
      wh.position.set(whX, whH * 0.5 + 0.24, whZ);
      wh.castShadow = true;
      wh.receiveShadow = true;
      group.add(wh);
      physics.createStaticBox(`wh_${bx}_${bz}`, 'building', whX, whH * 0.5 + 0.24, whZ, whW * 0.5, whH * 0.5, whD * 0.5);

      // 3 Shipping containers
      for (let c = 0; c < 3; c++) {
        const cColor = CONTAINER_COLORS[(bx + bz + c) % CONTAINER_COLORS.length];
        const cMat = new THREE.MeshStandardMaterial({
          map: textures.containerCorrugated,
          color: cColor,
          roughness: 0.72,
        });
        const cw = 12;
        const ch = 4.2;
        const cd = 4.6;
        const x = cx + 8;
        const z = cz - 8 + c * 9.5;
        const container = new THREE.Mesh(new THREE.BoxGeometry(cw, ch, cd), cMat);
        container.position.set(x, ch * 0.5 + 0.24, z);
        container.castShadow = true;
        container.receiveShadow = true;
        group.add(container);
        physics.createStaticBox(`cont_${bx}_${bz}_${c}`, 'building', x, ch * 0.5 + 0.24, z, cw * 0.5, ch * 0.5, cd * 0.5);
      }

      // Destructible wooden crates in port yard
      for (let k = 0; k < 2; k++) {
        const kx = cx - 14 + k * 5;
        const kz = cz + 14;
        const crate = new THREE.Mesh(
          new THREE.BoxGeometry(1.4, 1.4, 1.4),
          new THREE.MeshStandardMaterial({ color: 0xc68b59, flatShading: true }),
        );
        crate.position.set(kx, 0.95, kz);
        crate.castShadow = true;
        addDestructible(crate, kx, kz, 1.1, 0xc68b59);
      }
    } else {
      // Commercial / Midtown: bright clean shops & palm trees
      const subOffset = padSize * 0.23;
      const lots: Array<[number, number]> = [
        [-subOffset, -subOffset],
        [subOffset, -subOffset],
        [-subOffset, subOffset],
        [subOffset, subOffset],
      ];
      lots.forEach(([ox, oz], idx) => {
        const x = cx + ox;
        const z = cz + oz;
        const w = 15 + rand() * 5;
        const d = 15 + rand() * 5;
        const h = 7 + rand() * 7;
        const col = COMMERCIAL_COLORS[Math.floor(rand() * COMMERCIAL_COLORS.length)];
        const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.8, flatShading: true });
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        b.position.set(x, h * 0.5 + 0.24, z);
        b.castShadow = true;
        b.receiveShadow = true;
        group.add(b);

        occluders.push({
          minX: x - w * 0.5 - 1.0,
          maxX: x + w * 0.5 + 1.0,
          minY: 0,
          maxY: h + 1.0,
          minZ: z - d * 0.5 - 1.0,
          maxZ: z + d * 0.5 + 1.0,
          materials: [mat],
          opacity: 1,
        });
        physics.createStaticBox(`comm_${bx}_${bz}_${idx}`, 'building', x, h * 0.5 + 0.24, z, w * 0.5, h * 0.5, d * 0.5);
      });

      group.add(createPalmTree(cx, cz, 7.5));
    }

    // Corner destructible street lamp & STOP sign
    const edge = padSize * 0.5 - 1.5;
    for (const [lx, lz] of [
      [cx + edge, cz - edge],
      [cx - edge, cz + edge],
    ]) {
      const lamp = new THREE.Group();
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.18, 5.0, 6),
        new THREE.MeshStandardMaterial({ color: 0x374151, flatShading: true }),
      );
      pole.position.y = 2.5;
      pole.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.35, 0.65), lampGlowMat);
      head.position.y = 5.05;
      lamp.add(pole, head);
      lamp.position.set(lx, 0.22, lz);
      addDestructible(lamp, lx, lz, 0.9, 0xffd57a);
    }

    const stopSign = createStopSign(cx + edge, cz + edge);
    addDestructible(stopSign, cx + edge, cz + edge, 0.8, 0xdc2626);
  }

  // Repair Stations (glowing green drive-through pads + spinning repair cross!)
  const repairPadMat = new THREE.MeshBasicMaterial({
    color: 0x10b981,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  const repairRingMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });

  for (const rs of layout.repairStations) {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(rs.radius * 0.72, 24), repairPadMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(rs.x, 0.045, rs.z);
    group.add(pad);

    const ring = new THREE.Mesh(new THREE.RingGeometry(rs.radius * 0.68, rs.radius * 0.8, 24), repairRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rs.x, 0.05, rs.z);
    group.add(ring);

    const crossGroup = new THREE.Group();
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.2,
    });
    const bar1 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 0.5), crossMat);
    const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.5), crossMat);
    crossGroup.add(bar1, bar2);
    crossGroup.position.set(rs.x, 3.2, rs.z);
    group.add(crossGroup);
    repairBeacons.push(crossGroup);
  }

  // Perimeter Highway Guardrails
  const wallHeight = 2.4;
  const wallThick = 2.0;
  const wallLen = arenaHalf * 2;
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75, flatShading: true });
  const walls: Array<[number, number, number, number]> = [
    [0, -arenaHalf, wallLen, wallThick],
    [0, arenaHalf, wallLen, wallThick],
    [-arenaHalf, 0, wallThick, wallLen],
    [arenaHalf, 0, wallThick, wallLen],
  ];
  walls.forEach(([wx, wz, ww, wd], i) => {
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(ww, wallHeight, wd), wallMat);
    wallMesh.position.set(wx, wallHeight * 0.5, wz);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    group.add(wallMesh);
    physics.createStaticBox(`hw_wall_${i}`, 'building', wx, wallHeight * 0.5, wz, ww * 0.5, wallHeight * 0.5, wd * 0.5);
  });

  // Destructible props update
  const updateDestructibles = (
    vehicles: Array<{ x: number; z: number; vx: number; vz: number; isPlayer: boolean }>,
    dt: number,
    onPlayerSmash: () => void,
  ): void => {
    for (const prop of destructibles) {
      if (!prop.destroyed) {
        for (const v of vehicles) {
          const dx = prop.x - v.x;
          const dz = prop.z - v.z;
          const hitDist = prop.radius + 1.65;
          if (dx * dx + dz * dz < hitDist * hitDist) {
            prop.destroyed = true;
            const speed = Math.hypot(v.vx, v.vz);
            const launch = Math.max(8, speed * 0.9);
            const len = Math.hypot(dx, dz) || 1;
            prop.vel.set((dx / len) * launch + v.vx * 0.4, 6 + Math.random() * 5, (dz / len) * launch + v.vz * 0.4);
            prop.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 14);
            events.emit('prop_destroyed', {
              point: { x: prop.x, y: 1.0, z: prop.z },
              color: prop.color,
            });
            if (v.isPlayer) onPlayerSmash();
            break;
          }
        }
      } else if (prop.mesh.visible) {
        prop.life -= dt;
        prop.vel.y -= 24 * dt;
        prop.mesh.position.addScaledVector(prop.vel, dt);
        if (prop.mesh.position.y < 0.35) {
          prop.mesh.position.y = 0.35;
          prop.vel.y *= -0.35;
          prop.vel.x *= 0.72;
          prop.vel.z *= 0.72;
        }
        prop.mesh.rotation.x += prop.rotVel.x * dt;
        prop.mesh.rotation.y += prop.rotVel.y * dt;
        prop.mesh.rotation.z += prop.rotVel.z * dt;
        if (prop.life < 0.6) {
          prop.mesh.scale.setScalar(Math.max(0.01, prop.life / 0.6));
        }
        if (prop.life <= 0) prop.mesh.visible = false;
      }
    }
  };

  // X-Ray Building Occlusion Fade
  const segmentIntersectsAABB = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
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
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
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
    const fadeSpeed = 10 * dt;
    for (const b of occluders) {
      let occluded = false;
      for (const t of targets) {
        if (segmentIntersectsAABB(camPos.x, camPos.y, camPos.z, t.x, t.y + 0.8, t.z, b)) {
          occluded = true;
          break;
        }
      }
      const targetOpacity = occluded ? 0.2 : 1.0;
      if (Math.abs(b.opacity - targetOpacity) > 0.005) {
        b.opacity += (targetOpacity - b.opacity) * Math.min(1, fadeSpeed);
        const isTrans = b.opacity < 0.98;
        for (const mat of b.materials) {
          mat.transparent = isTrans;
          mat.opacity = b.opacity;
          mat.depthWrite = !isTrans;
        }
      }
    }
  };

  const updateWorldAnimations = (time: number): void => {
    for (const beacon of repairBeacons) {
      beacon.rotation.y = time * 1.8;
      beacon.position.y = 3.2 + Math.sin(time * 3.2) * 0.35;
    }
  };

  // Unused gridSize/blockSpacing silence check
  void gridSize;
  void blockSpacing;

  return {
    group,
    destructibles,
    emissiveMaterials,
    repairStations: layout.repairStations,
    bounds: arenaHalf,
    updateDestructibles,
    updateOcclusion,
    updateWorldAnimations,
  };
}
