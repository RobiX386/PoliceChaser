import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { RoadGraph } from './RoadGraph';
import type { EventBus } from '../core/EventBus';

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

export interface TestBlockWorld {
  group: THREE.Group;
  destructibles: DestructibleProp[];
  emissiveMaterials: THREE.MeshStandardMaterial[];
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
}

const BUILDING_PALETTE = [
  0xd9d2c5, // warm limestone
  0xc5d0d9, // cool steel blue-grey
  0xe3c2a3, // warm terracotta beige
  0xb9c9be, // muted sage
  0xd6b4b4, // dusty brick
  0xc8c3d4, // slate lavender
];

export function buildTestBlockWorld(
  physics: PhysicsWorld,
  roadGraph: RoadGraph,
  events: EventBus,
  gridSize = 4,
  blockSpacing = 72,
): TestBlockWorld {
  const group = new THREE.Group();
  const destructibles: DestructibleProp[] = [];
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const occluders: OccluderBuilding[] = [];

  const totalSpan = (gridSize - 1) * blockSpacing;
  const halfSpan = totalSpan / 2;
  const roadWidth = 16;
  const arenaHalf = halfSpan + roadWidth * 0.5 + 18;

  // Base ground grass/earth plane
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0x5c7c58,
    roughness: 0.95,
    flatShading: true,
  });
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(arenaHalf * 2 + 200, arenaHalf * 2 + 200),
    groundMat,
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.y = -0.02;
  groundMesh.receiveShadow = true;
  group.add(groundMesh);

  // Asphalt roads
  const roadMat = new THREE.MeshStandardMaterial({
    color: 0x2f343d,
    roughness: 0.88,
  });
  const dashMat = new THREE.MeshStandardMaterial({
    color: 0xf4d35e,
    roughness: 0.6,
  });

  // Draw horizontal & vertical road strips
  for (let i = 0; i < gridSize; i++) {
    const coord = i * blockSpacing - halfSpan;
    const stripLen = totalSpan + roadWidth;

    // Horizontal road (along X)
    const hRoad = new THREE.Mesh(new THREE.PlaneGeometry(stripLen, roadWidth), roadMat);
    hRoad.rotation.x = -Math.PI / 2;
    hRoad.position.set(0, 0.01, coord);
    hRoad.receiveShadow = true;
    group.add(hRoad);

    // Vertical road (along Z)
    const vRoad = new THREE.Mesh(new THREE.PlaneGeometry(roadWidth, stripLen), roadMat);
    vRoad.rotation.x = -Math.PI / 2;
    vRoad.position.set(coord, 0.015, 0);
    vRoad.receiveShadow = true;
    group.add(vRoad);
  }

  // Dashed lane lines along road segments
  const dashGeoH = new THREE.PlaneGeometry(3.4, 0.35);
  const dashGeoV = new THREE.PlaneGeometry(0.35, 3.4);
  for (const seg of roadGraph.segments) {
    const a = roadGraph.nodes.get(seg.from)!;
    const b = roadGraph.nodes.get(seg.to)!;
    const horizontal = Math.abs(a.z - b.z) < 0.1;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.floor((len - roadWidth) / 8);
    for (let s = 1; s <= steps; s++) {
      const t = (roadWidth * 0.5 + s * 8 - 4) / len;
      const x = a.x + (b.x - a.x) * t;
      const z = a.z + (b.z - a.z) * t;
      const dash = new THREE.Mesh(horizontal ? dashGeoH : dashGeoV, dashMat);
      dash.rotation.x = -Math.PI / 2;
      dash.position.set(x, 0.03, z);
      group.add(dash);
    }
  }

  // Window emissive material (lights up brightly in Night mode)
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0x263244,
    emissive: 0xffd27d,
    emissiveIntensity: 0.25,
    roughness: 0.3,
  });
  emissiveMaterials.push(windowMat);

  const lampGlowMat = new THREE.MeshStandardMaterial({
    color: 0xfff5d6,
    emissive: 0xffd57a,
    emissiveIntensity: 0.6,
  });
  emissiveMaterials.push(lampGlowMat);

  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0x9aa3ad,
    roughness: 0.9,
    flatShading: true,
  });

  // Deterministic pseudo-random helper
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  // City blocks (3x3 interior blocks between the 4x4 road lines)
  const blockSize = blockSpacing - roadWidth;
  let propCounter = 0;

  for (let bx = 0; bx < gridSize - 1; bx++) {
    for (let bz = 0; bz < gridSize - 1; bz++) {
      const cx = (bx + 0.5) * blockSpacing - halfSpan;
      const cz = (bz + 0.5) * blockSpacing - halfSpan;

      // Raised sidewalk pad
      const pad = new THREE.Mesh(
        new THREE.BoxGeometry(blockSize - 1, 0.24, blockSize - 1),
        sidewalkMat,
      );
      pad.position.set(cx, 0.12, cz);
      pad.receiveShadow = true;
      group.add(pad);

      // Center block is an open plaza/park for fun shortcuts & donuts!
      const isPlaza = bx === 1 && bz === 1;
      if (isPlaza) {
        const parkGrass = new THREE.Mesh(
          new THREE.BoxGeometry(blockSize - 6, 0.28, blockSize - 6),
          new THREE.MeshStandardMaterial({ color: 0x629659, roughness: 0.92, flatShading: true }),
        );
        parkGrass.position.set(cx, 0.14, cz);
        parkGrass.receiveShadow = true;
        group.add(parkGrass);

        // Central monument pillar (solid)
        const monW = 8;
        const monH = 6;
        const mon = new THREE.Mesh(
          new THREE.BoxGeometry(monW, monH, monW),
          new THREE.MeshStandardMaterial({ color: 0xd9d2c5, flatShading: true }),
        );
        mon.position.set(cx, monH * 0.5, cz);
        mon.castShadow = true;
        mon.receiveShadow = true;
        group.add(mon);
        physics.createStaticBox(`plaza_mon`, 'building', cx, monH * 0.5, cz, monW / 2, monH / 2, monW / 2);
      } else {
        // 2x2 stylized low-poly buildings per block
        const subOffset = blockSize * 0.24;
        const subPositions = [
          [-subOffset, -subOffset],
          [subOffset, -subOffset],
          [-subOffset, subOffset],
          [subOffset, subOffset],
        ];

        subPositions.forEach(([ox, oz], idx) => {
          const w = 14 + rand() * 7;
          const d = 14 + rand() * 7;
          const h = 8 + rand() * 11;
          const x = cx + ox;
          const z = cz + oz;
          const color = BUILDING_PALETTE[Math.floor(rand() * BUILDING_PALETTE.length)];

          const bldgMat = new THREE.MeshStandardMaterial({
            color,
            roughness: 0.85,
            flatShading: true,
          });
          const roofMat = new THREE.MeshStandardMaterial({
            color: 0x4b5563,
            roughness: 0.9,
            flatShading: true,
          });
          const localWindowMat = windowMat.clone();
          emissiveMaterials.push(localWindowMat);

          const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bldgMat);
          bldg.position.set(x, h * 0.5 + 0.2, z);
          bldg.castShadow = true;
          bldg.receiveShadow = true;
          group.add(bldg);

          // Roof cap accent
          const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.88, 0.7, d * 0.88), roofMat);
          roof.position.set(x, h + 0.55, z);
          roof.castShadow = true;
          group.add(roof);

          // Stylized window bands
          const floors = Math.max(2, Math.floor(h / 4.2));
          for (let f = 1; f < floors; f++) {
            const wy = f * 3.8 + 1.2;
            const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 1.3, d * 0.72), localWindowMat);
            band.position.set(x, wy, z);
            group.add(band);

            const band2 = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 1.3, d + 0.14), localWindowMat);
            band2.position.set(x, wy, z);
            group.add(band2);
          }

          occluders.push({
            minX: x - w * 0.5 - 1.2,
            maxX: x + w * 0.5 + 1.2,
            minY: 0,
            maxY: h + 1.2,
            minZ: z - d * 0.5 - 1.2,
            maxZ: z + d * 0.5 + 1.2,
            materials: [bldgMat, roofMat, localWindowMat],
            opacity: 1,
          });

          physics.createStaticBox(
            `bldg_${bx}_${bz}_${idx}`,
            'building',
            x,
            h * 0.5 + 0.2,
            z,
            w * 0.5,
            h * 0.5,
            d * 0.5,
          );
        });
      }

      // Corner street lamps & destructible props (hydrants, cones, crates) around each block
      const edge = blockSize * 0.5 - 1.5;
      const cornerCoords = [
        [cx - edge, cz - edge],
        [cx + edge, cz - edge],
        [cx - edge, cz + edge],
        [cx + edge, cz + edge],
      ];

      for (const [px, pz] of cornerCoords) {
        // Destructible street lamp
        const lampGroup = new THREE.Group();
        const pole = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.18, 5.2, 6),
          new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.6, flatShading: true }),
        );
        pole.position.y = 2.6;
        pole.castShadow = true;
        lampGroup.add(pole);

        const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.35, 0.65), lampGlowMat);
        head.position.y = 5.25;
        lampGroup.add(head);

        lampGroup.position.set(px, 0.2, pz);
        group.add(lampGroup);

        destructibles.push({
          id: `lamp_${propCounter++}`,
          mesh: lampGroup,
          x: px,
          z: pz,
          radius: 0.9,
          color: 0xffd57a,
          destroyed: false,
          vel: new THREE.Vector3(),
          rotVel: new THREE.Vector3(),
          life: 3.5,
        });
      }

      // Destructible crates & orange traffic cones along sidewalks
      const midCoords = [
        [cx, cz - edge],
        [cx, cz + edge],
        [cx - edge, cz],
        [cx + edge, cz],
      ];
      for (const [mx, mz] of midCoords) {
        const isCone = rand() > 0.45;
        const propColor = isCone ? 0xff6b00 : 0xc68b59;
        const propMesh = isCone
          ? new THREE.Mesh(
              new THREE.ConeGeometry(0.55, 1.25, 6),
              new THREE.MeshStandardMaterial({ color: propColor, flatShading: true }),
            )
          : new THREE.Mesh(
              new THREE.BoxGeometry(1.15, 1.15, 1.15),
              new THREE.MeshStandardMaterial({ color: propColor, flatShading: true }),
            );
        propMesh.position.set(mx, 0.85, mz);
        propMesh.castShadow = true;
        group.add(propMesh);

        destructibles.push({
          id: `prop_${propCounter++}`,
          mesh: propMesh,
          x: mx,
          z: mz,
          radius: 1.0,
          color: propColor,
          destroyed: false,
          vel: new THREE.Vector3(),
          rotVel: new THREE.Vector3(),
          life: 3.0,
        });
      }
    }
  }

  // Outer perimeter guardrails so neither player nor suspect drives off into the void
  const wallHeight = 2.4;
  const wallThick = 2.0;
  const wallLen = arenaHalf * 2;
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    roughness: 0.7,
    flatShading: true,
  });

  const walls: Array<[number, number, number, number]> = [
    [0, -arenaHalf, wallLen, wallThick],
    [0, arenaHalf, wallLen, wallThick],
    [-arenaHalf, 0, wallThick, wallLen],
    [arenaHalf, 0, wallThick, wallLen],
  ];

  walls.forEach(([wx, wz, ww, wd], i) => {
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(ww, wallHeight, wd), wallMat);
    wallMesh.position.set(wx, wallHeight * 0.5, wz);
    wallMesh.receiveShadow = true;
    wallMesh.castShadow = true;
    group.add(wallMesh);
    physics.createStaticBox(`wall_${i}`, 'building', wx, wallHeight * 0.5, wz, ww * 0.5, wallHeight * 0.5, wd * 0.5);
  });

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
            if (v.isPlayer) {
              onPlayerSmash();
            }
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
          const s = Math.max(0.01, prop.life / 0.6);
          prop.mesh.scale.setScalar(s);
        }
        if (prop.life <= 0) {
          prop.mesh.visible = false;
        }
      }
    }
  };

  // Fast 3D segment-vs-AABB intersection test for building occlusion fade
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
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;

    const axes: Array<[number, number, number, number]> = [
      [ax, dx, box.minX, box.maxX],
      [ay, dy, box.minY, box.maxY],
      [az, dz, box.minZ, box.maxZ],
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

  return {
    group,
    destructibles,
    emissiveMaterials,
    bounds: arenaHalf,
    updateDestructibles,
    updateOcclusion,
  };
}
