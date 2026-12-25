import * as THREE from 'three';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { EventBus } from '../../core/EventBus';
import type { CityTexturePack } from '../../rendering/ProceduralTextures';
import type { CityBlueprint, RepairStationDef } from './CityBlueprint';
import { buildRoadAndWaterInfrastructure } from './RoadMeshBuilder';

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
  isCanopy?: boolean;
  meshes?: THREE.Mesh[];
}

export interface DistrictBuildContext {
  blueprint: CityBlueprint;
  textures: CityTexturePack;
  physics: PhysicsWorld;
  group: THREE.Group;
  emissiveMaterials: THREE.MeshStandardMaterial[];
  addOccluder: (box: OccluderBuilding) => void;
  addDestructible: (mesh: THREE.Object3D, x: number, z: number, radius: number, color: number) => void;
  isPlotClear: (x: number, z: number, halfW: number, halfD: number) => boolean;
}

export type DistrictBuilderFn = (ctx: DistrictBuildContext) => void;

export interface SoftObstacleHit {
  dragRate: number;
  color: number;
  kind: 'bush' | 'hedge' | 'picket_fence';
}

export interface ObstacleAvoidanceSample {
  pushX: number;
  pushZ: number;
  hardWallAhead: boolean;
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
  sampleSoftObstacle?: (x: number, z: number, vehicleRadius?: number) => SoftObstacleHit | null;
  sampleObstacleAvoidance?: (
    x: number,
    z: number,
    fwdX: number,
    fwdZ: number,
    lookDist?: number,
    avoidFoliage?: boolean,
  ) => ObstacleAvoidanceSample;
}

/**
 * Builds the 720m x 720m handcrafted non-grid city:
 * - Infrastructure (curved highway, river, 3 elevated bridges, roundabout, alleys, parking lots)
 * - Repair station drive-through pads & beacons
 * - Pluggable district builders (filled by the 4 specialized agents in Etapa 2,
 *   plus clean landmark & neighborhood placeholders for Etapa 1 blueprint verification!)
 */
export function buildOrganicCity(
  blueprint: CityBlueprint,
  textures: CityTexturePack,
  physics: PhysicsWorld,
  events: EventBus,
  districtBuilders: DistrictBuilderFn[] = [],
): OpenWorldCity {
  const group = new THREE.Group();
  const destructibles: DestructibleProp[] = [];
  const emissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const occluders: OccluderBuilding[] = [];
  const repairBeacons: THREE.Object3D[] = [];

  // 1. Curved roads, river, 3 elevated bridges, roundabout & parking lots
  const infra = buildRoadAndWaterInfrastructure(blueprint, textures, physics);
  group.add(infra.group);

  let propCounter = 0;
  const addDestructible = (
    mesh: THREE.Object3D,
    x: number,
    z: number,
    radius: number,
    color: number,
  ): void => {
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

  // Safe clearance check: ensures zero buildings ever overlap roads, river, or parking lots
  const isPlotClear = (x: number, z: number, halfW: number, halfD: number): boolean => {
    const samplePts: Array<[number, number]> = [
      [x, z],
      [x - halfW, z - halfD],
      [x + halfW, z - halfD],
      [x - halfW, z + halfD],
      [x + halfW, z + halfD],
      [x, z - halfD],
      [x, z + halfD],
      [x - halfW, z],
      [x + halfW, z],
    ];
    for (const [px, pz] of samplePts) {
      if (Math.abs(px) > blueprint.worldHalf - 28 || Math.abs(pz) > blueprint.worldHalf - 28) {
        return false;
      }
      if (blueprint.isPointOnRoad(px, pz, 4.2)) return false;
      if (blueprint.isPointInRiver(px, pz, 5.5)) return false;
      if (blueprint.isPointInParkingLot(px, pz, 2.5)) return false;
    }
    return true;
  };

  const ctx: DistrictBuildContext = {
    blueprint,
    textures,
    physics,
    group,
    emissiveMaterials,
    addOccluder: (box) => occluders.push(box),
    addDestructible,
    isPlotClear,
  };

  // Run any plugged-in specialized district builders (Etapa 2)
  if (districtBuilders.length > 0) {
    for (const build of districtBuilders) {
      build(ctx);
    }
  } else {
    // Etapa 1 clean landmark footprints + lightweight greenery so blueprint is visually legible immediately
    const lmColors: Record<string, number> = {
      police_hq: 0x1e3a8a,
      civic_park: 0x4d8b31,
      shopping_mall: 0x9333ea,
      port_crane: 0xd97706,
      drive_through_warehouse: 0x475569,
      gas_station: 0x10b981,
    };
    for (const lm of blueprint.landmarks) {
      const h = lm.kind === 'civic_park' ? 0.35 : 8;
      const mat = new THREE.MeshStandardMaterial({
        color: lmColors[lm.kind] ?? 0x64748b,
        roughness: 0.8,
        flatShading: true,
      });
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(lm.width, h, lm.depth), mat);
      mesh.position.set(lm.x, h * 0.5, lm.z);
      mesh.castShadow = h > 1;
      mesh.receiveShadow = true;
      group.add(mesh);

      if (lm.kind !== 'civic_park' && lm.kind !== 'drive_through_warehouse') {
        physics.createStaticBox(lm.id, 'building', lm.x, h * 0.5, lm.z, lm.width * 0.5, h * 0.5, lm.depth * 0.5);
      }
    }
  }

  // 2. Repair Stations (glowing emerald pads + rotating repair cross)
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

  for (const rs of blueprint.repairStations) {
    const pad = new THREE.Mesh(new THREE.CircleGeometry(rs.radius * 0.72, 24), repairPadMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(rs.x, 0.055, rs.z);
    group.add(pad);

    const ring = new THREE.Mesh(new THREE.RingGeometry(rs.radius * 0.68, rs.radius * 0.8, 24), repairRingMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(rs.x, 0.06, rs.z);
    group.add(ring);

    const crossGroup = new THREE.Group();
    const crossMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 1.4,
    });
    crossGroup.add(
      new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.7, 0.5), crossMat),
      new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.4, 0.5), crossMat),
    );
    crossGroup.position.set(rs.x, 3.4, rs.z);
    group.add(crossGroup);
    repairBeacons.push(crossGroup);
  }

  // 3. Outer 720m Perimeter Guardrails
  const half = blueprint.worldHalf - 8;
  const wallHeight = 2.4;
  const wallThick = 2.4;
  const wallLen = half * 2;
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.75, flatShading: true });
  const walls: Array<[number, number, number, number]> = [
    [0, -half, wallLen, wallThick],
    [0, half, wallLen, wallThick],
    [-half, 0, wallThick, wallLen],
    [half, 0, wallThick, wallLen],
  ];
  walls.forEach(([wx, wz, ww, wd], i) => {
    const wallMesh = new THREE.Mesh(new THREE.BoxGeometry(ww, wallHeight, wd), wallMat);
    wallMesh.position.set(wx, wallHeight * 0.5, wz);
    wallMesh.receiveShadow = true;
    group.add(wallMesh);
    physics.createStaticBox(`world_wall_${i}`, 'building', wx, wallHeight * 0.5, wz, ww * 0.5, wallHeight * 0.5, wd * 0.5);
  });

  // 4. Destructibles simulation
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
        if (prop.life < 0.6) prop.mesh.scale.setScalar(Math.max(0.01, prop.life / 0.6));
        if (prop.life <= 0) prop.mesh.visible = false;
      }
    }
  };

  // 5. X-Ray Building Occlusion Fade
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
      beacon.position.y = 3.4 + Math.sin(time * 3.2) * 0.35;
    }
    // Gentle animated water shimmer
    infra.waterMat.roughness = 0.2 + Math.sin(time * 1.8) * 0.04;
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
  };
}
