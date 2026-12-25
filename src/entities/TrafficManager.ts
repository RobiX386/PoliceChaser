import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { RoadGraph, RoadNode } from '../world/RoadGraph';
import { createVehicleVisual, type VehicleVisual } from './VehicleFactory';
import type { ObstacleAvoidanceSample } from '../world/map/OrganicCityBuilder';

interface TrafficCar {
  id: string;
  body: RAPIER.RigidBody;
  visual: VehicleVisual;
  fromNode: RoadNode;
  toNode: RoadNode;
  speed: number;
  baseCruiseSpeed: number;
  nearMissCooldown: number;
  stunTimer: number;
  stuckTimer: number;
  hornCooldown: number;
  braking: boolean;
  steerAngle: number;
  pullOverOffset: number;
}

export interface TrafficHazard {
  x: number;
  z: number;
  vx: number;
  vz: number;
  isPoliceWithSiren?: boolean;
}

const TRAFFIC_PRESETS = [
  { name: 'Taxi', primary: 0xfacc15, secondary: 0x1e293b, accent: 0x111827, length: 4.3, width: 2.0, height: 1.32 },
  { name: 'Sedan', primary: 0x60a5fa, secondary: 0xe2e8f0, accent: 0x1e3a8a, length: 4.2, width: 1.95, height: 1.28 },
  { name: 'Hatchback', primary: 0xf8fafc, secondary: 0x334155, accent: 0x94a3b8, length: 3.9, width: 1.9, height: 1.3 },
  { name: 'SUV', primary: 0x475569, secondary: 0x1e293b, accent: 0x94a3b8, length: 4.6, width: 2.1, height: 1.58 },
  { name: 'MintCoupe', primary: 0x34d399, secondary: 0x064e3b, accent: 0xa7f3d0, length: 4.1, width: 1.95, height: 1.24 },
];

export class TrafficManager {
  readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  private readonly graph: RoadGraph;
  private readonly drivableNodes: RoadNode[];
  private globalHornCooldown = 0;

  constructor(graph: RoadGraph, physics: PhysicsWorld, count = 20) {
    this.graph = graph;
    // Only spawn civilians on real streets/avenues/highways (exclude narrow < 9m back-alleys!)
    this.drivableNodes = Array.from(graph.nodes.values()).filter((n) =>
      n.neighbors.some((nb) => graph.getEdgeWidth(n.id, nb) >= 9.5),
    );

    const pool = this.drivableNodes.length > 0 ? this.drivableNodes : Array.from(graph.nodes.values());

    for (let i = 0; i < count; i++) {
      const startNode = pool[(i * 3 + 2) % pool.length];
      if (!startNode) continue;
      const validNeighbors = this.getValidNeighbors(startNode, null);
      if (validNeighbors.length === 0) continue;
      const nextNode = validNeighbors[i % validNeighbors.length];

      const preset = TRAFFIC_PRESETS[i % TRAFFIC_PRESETS.length];
      const segW = graph.getEdgeWidth(startNode.id, nextNode.id);
      const laneOffset = this.computeLaneOffset(segW);
      const t = 0.25 + (i % 3) * 0.25;
      const dx = nextNode.x - startNode.x;
      const dz = nextNode.z - startNode.z;
      const len = Math.hypot(dx, dz) || 1;
      const rightX = -dz / len;
      const rightZ = dx / len;

      const sx = startNode.x + dx * t + rightX * laneOffset;
      const sz = startNode.z + dz * t + rightZ * laneOffset;
      const sy = (startNode.y ?? 0) + ((nextNode.y ?? 0) - (startNode.y ?? 0)) * t;

      const { body } = physics.createVehicleBody(
        `traffic_${i}`,
        'traffic',
        sx,
        sz,
        preset.width,
        preset.height,
        preset.length,
        1.1,
      );
      body.setTranslation({ x: sx, y: sy + 0.72, z: sz }, true);

      const visual = createVehicleVisual({
        width: preset.width,
        height: preset.height,
        length: preset.length,
        primaryColor: preset.primary,
        secondaryColor: preset.secondary,
        accentColor: preset.accent,
        isPolice: false,
        bodyStyle: preset.name === 'SUV' ? 'heavy' : 'sedan',
        isTaxi: preset.name === 'Taxi',
      });
      this.group.add(visual.root);

      const yaw = Math.atan2(dx, dz);
      const half = yaw * 0.5;
      body.setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }, true);

      this.cars.push({
        id: `traffic_${i}`,
        body,
        visual,
        fromNode: startNode,
        toNode: nextNode,
        speed: 10,
        baseCruiseSpeed: 10.5 + (i % 4) * 1.4,
        nearMissCooldown: 0,
        stunTimer: 0,
        stuckTimer: 0,
        hornCooldown: 0,
        braking: false,
        steerAngle: 0,
        pullOverOffset: 0,
      });
    }
  }

  private computeLaneOffset(roadWidth: number): number {
    // Center traffic cleanly inside the right-hand lane regardless of road width (11m..20m)
    return Math.min(4.4, Math.max(2.3, roadWidth * 0.25));
  }

  private getValidNeighbors(node: RoadNode, excludeId: string | null): RoadNode[] {
    const out: RoadNode[] = [];
    for (const nid of node.neighbors) {
      if (nid === excludeId) continue;
      if (this.graph.getEdgeWidth(node.id, nid) < 9.5) continue;
      const nb = this.graph.nodes.get(nid);
      if (nb) out.push(nb);
    }
    if (out.length === 0 && excludeId) {
      const back = this.graph.nodes.get(excludeId);
      if (back) out.push(back);
    }
    return out;
  }

  getPositions(): Array<{ x: number; y: number; z: number; vx: number; vz: number }> {
    return this.cars.map((c) => {
      const p = c.body.translation();
      const v = c.body.linvel();
      return { x: p.x, y: p.y, z: p.z, vx: v.x, vz: v.z };
    });
  }

  onTrafficHit(trafficId: string): void {
    const car = this.cars.find((c) => c.id === trafficId);
    if (car) {
      car.stunTimer = 1.8;
      car.braking = true;
    }
  }

  private recycleCarDistantly(
    car: TrafficCar,
    playerPos: { x: number; z: number },
    getSurfaceHeight?: (x: number, z: number, currentGroundY?: number) => number,
  ): void {
    if (this.drivableNodes.length === 0) return;
    for (let tries = 0; tries < 10; tries++) {
      const node = this.drivableNodes[Math.floor(Math.random() * this.drivableNodes.length)];
      const distP = Math.hypot(node.x - playerPos.x, node.z - playerPos.z);
      if (distP < 75 || distP > 210) continue;
      const nbs = this.getValidNeighbors(node, null);
      if (nbs.length === 0) continue;
      const next = nbs[Math.floor(Math.random() * nbs.length)];
      const dx = next.x - node.x;
      const dz = next.z - node.z;
      const len = Math.hypot(dx, dz) || 1;
      const rightX = -dz / len;
      const rightZ = dx / len;
      const laneOff = this.computeLaneOffset(this.graph.getEdgeWidth(node.id, next.id));
      const sx = node.x + dx * 0.35 + rightX * laneOff;
      const sz = node.z + dz * 0.35 + rightZ * laneOff;
      const groundY = getSurfaceHeight ? getSurfaceHeight(sx, sz, node.y ?? 0) : (node.y ?? 0);
      const yaw = Math.atan2(dx, dz);
      car.fromNode = node;
      car.toNode = next;
      car.speed = 9;
      car.stunTimer = 0;
      car.stuckTimer = 0;
      car.pullOverOffset = 0;
      car.body.setTranslation({ x: sx, y: groundY + 0.72, z: sz }, true);
      car.body.setRotation({ x: 0, y: Math.sin(yaw * 0.5), z: 0, w: Math.cos(yaw * 0.5) }, true);
      car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      car.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      return;
    }
  }

  update(
    dt: number,
    playerPos: { x: number; z: number },
    playerSpeed: number,
    isNight: boolean,
    time: number,
    onNearMiss: (x: number, z: number) => void,
    getSurfaceHeight?: (x: number, z: number, currentGroundY?: number) => number,
    hazards: TrafficHazard[] = [],
    onTrafficHorn?: () => void,
    sampleObstacleAvoidance?: (
      x: number,
      z: number,
      fwdX: number,
      fwdZ: number,
      lookDist?: number,
      avoidFoliage?: boolean,
    ) => ObstacleAvoidanceSample,
  ): void {
    if (this.globalHornCooldown > 0) this.globalHornCooldown -= dt;

    // Pre-snapshot all traffic transforms for fast O(N^2) car-following & intersection checks
    const snapshots = this.cars.map((c) => {
      const p = c.body.translation();
      const v = c.body.linvel();
      return { id: c.id, x: p.x, y: p.y, z: p.z, vx: v.x, vz: v.z };
    });

    for (let idx = 0; idx < this.cars.length; idx++) {
      const car = this.cars[idx];
      const snap = snapshots[idx];
      if (car.nearMissCooldown > 0) car.nearMissCooldown -= dt;
      if (car.hornCooldown > 0) car.hornCooldown -= dt;

      const rot = car.body.rotation();
      const yaw = 2 * Math.atan2(rot.y, rot.w);
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const rightXCar = Math.cos(yaw);
      const rightZCar = -Math.sin(yaw);

      // Near-miss check when player zips past civilian car at high speed!
      const pDist = Math.hypot(playerPos.x - snap.x, playerPos.z - snap.z);
      if (car.nearMissCooldown <= 0 && playerSpeed > 22 && pDist > 2.6 && pDist < 5.8) {
        car.nearMissCooldown = 3.5;
        onNearMiss(snap.x, snap.z);
      }

      if (car.stunTimer > 0) {
        car.stunTimer -= dt;
        car.braking = true;
        car.body.setLinvel(
          { x: snap.vx * Math.exp(-3.0 * dt), y: 0, z: snap.vz * Math.exp(-3.0 * dt) },
          true,
        );
        car.speed = Math.hypot(snap.vx, snap.vz);
      } else {
        // Compute road-width-aware lane & speed limit
        const segW = this.graph.getEdgeWidth(car.fromNode.id, car.toNode.id);
        const isHighway = segW >= 19 || (car.toNode.y ?? 0) >= 3.0;
        let targetSpeed = isHighway
          ? car.baseCruiseSpeed * 1.55
          : segW >= 14
            ? car.baseCruiseSpeed * 1.12
            : car.baseCruiseSpeed * 0.92;

        // 1. Police Siren Pull-Over & Oncoming Panic Detection
        let wantPullOver = 0;
        let blockedAhead = false;
        let yieldFactor = 1.0;

        for (let h = 0; h < hazards.length; h++) {
          const hz = hazards[h];
          const hx = hz.x - snap.x;
          const hzDz = hz.z - snap.z;
          const hDist = Math.hypot(hx, hzDz);
          if (hDist > 42 || hDist < 0.5) continue;

          const hFwd = hx * fwdX + hzDz * fwdZ;
          const hLat = hx * rightXCar + hzDz * rightZCar;
          const hzSpeed = Math.hypot(hz.vx, hz.vz);

          // Police with siren approaching from behind or nearby -> pull right & slow down!
          if (hz.isPoliceWithSiren && hDist < 38) {
            wantPullOver = Math.max(wantPullOver, 1.75);
            yieldFactor = Math.min(yieldFactor, 0.42);
          }

          // Fast oncoming car heading directly at us -> panic brake + swerve right + honk!
          const closing = -(hx * hz.vx + hzDz * hz.vz) / hDist;
          if (hFwd > 1.5 && hFwd < 28 && Math.abs(hLat) < 4.5 && closing > 14 && hzSpeed > 15) {
            yieldFactor = Math.min(yieldFactor, 0.12);
            wantPullOver = Math.max(wantPullOver, 1.9);
            blockedAhead = true;
            if (car.hornCooldown <= 0 && this.globalHornCooldown <= 0 && pDist < 55 && onTrafficHorn) {
              car.hornCooldown = 5.0;
              this.globalHornCooldown = 1.6;
              onTrafficHorn();
            }
          } else if (hFwd > 0.5 && hFwd < 15 && Math.abs(hLat) < 3.4) {
            // Crossing / stopped player or suspect directly in front -> brake cleanly!
            yieldFactor = Math.min(yieldFactor, Math.max(0, (hFwd - 4.5) / 10.5));
            blockedAhead = true;
          }
        }

        // 2. Car-Following & Intersection Yielding against other NPC Traffic Cars!
        for (let j = 0; j < snapshots.length; j++) {
          if (j === idx) continue;
          const other = snapshots[j];
          if (Math.abs(other.y - snap.y) > 2.2) continue;
          const ox = other.x - snap.x;
          const oz = other.z - snap.z;
          const oDistSq = ox * ox + oz * oz;
          if (oDistSq > 18 * 18) continue;

          const oFwd = ox * fwdX + oz * fwdZ;
          if (oFwd < 0.8 || oFwd > 17) continue;
          const oLat = ox * rightXCar + oz * rightZCar;
          if (Math.abs(oLat) > 2.8) continue;

          // Keep clean following gap (6.2m) and yield at intersections
          const safeFactor = Math.max(0, (oFwd - 6.2) / 10.8);
          yieldFactor = Math.min(yieldFactor, safeFactor);
          blockedAhead = true;
        }

        // Clamp shoulder pull-over strictly inside the road curb so civilians never climb into hedges/bushes/planters!
        const baseLane = this.computeLaneOffset(segW);
        const maxShoulder = Math.max(0.35, segW * 0.5 - 1.35 - baseLane);
        const clampedPullOver = Math.min(wantPullOver, maxShoulder);
        car.pullOverOffset += (clampedPullOver - car.pullOverOffset) * Math.min(1, 3.8 * dt);

        // Follow lane toward toNode (with smooth shoulder pull-over when yielding to sirens)
        const segDx = car.toNode.x - car.fromNode.x;
        const segDz = car.toNode.z - car.fromNode.z;
        const segLen = Math.hypot(segDx, segDz) || 1;
        const segRightX = -segDz / segLen;
        const segRightZ = segDx / segLen;
        const laneOff = baseLane + car.pullOverOffset;

        const targetX = car.toNode.x + segRightX * laneOff;
        const targetZ = car.toNode.z + segRightZ * laneOff;
        const dx = targetX - snap.x;
        const dz = targetZ - snap.z;
        const dist = Math.hypot(dx, dz);

        if (dist < 10.5) {
          const candidates = this.getValidNeighbors(car.toNode, car.fromNode.id);
          if (candidates.length > 0) {
            // Prefer smoother forward continuation (~65% chance) over sharp 90° turns for realistic city flow
            let chosen = candidates[Math.floor(Math.random() * candidates.length)];
            if (candidates.length > 1 && Math.random() < 0.65) {
              let bestAlign = -2;
              for (const cand of candidates) {
                const cdx = cand.x - car.toNode.x;
                const cdz = cand.z - car.toNode.z;
                const clen = Math.hypot(cdx, cdz) || 1;
                const align = (cdx * segDx + cdz * segDz) / (clen * segLen);
                if (align > bestAlign) {
                  bestAlign = align;
                  chosen = cand;
                }
              }
            }
            car.fromNode = car.toNode;
            car.toNode = chosen;
          }
        }

        // Smooth steering + fence/bush recovery nudge + corner slowdown
        const desiredYaw = Math.atan2(dx, dz);
        let diff = desiredYaw - yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        if (sampleObstacleAvoidance && car.speed > 1.0) {
          const env = sampleObstacleAvoidance(snap.x, snap.z, fwdX, fwdZ, 9.5, true);
          const envNudge = env.pushX * rightXCar + env.pushZ * rightZCar;
          diff += Math.max(-0.55, Math.min(0.55, envNudge * 0.45));
          if (env.hardWallAhead) targetSpeed *= 0.35;
        }

        if (Math.abs(diff) > 0.45) {
          targetSpeed *= Math.max(0.45, 1 - Math.abs(diff) * 0.45);
        }
        targetSpeed *= yieldFactor;

        car.braking = targetSpeed < car.speed - 1.4 || (blockedAhead && car.speed < 2.5);
        const accelRate = targetSpeed < car.speed ? 6.5 : 3.2;
        car.speed += (targetSpeed - car.speed) * Math.min(1, accelRate * dt);
        if (car.speed < 0.15 && targetSpeed < 0.2) car.speed = 0;

        const angVel = car.speed > 0.5 ? Math.max(-2.7, Math.min(2.7, diff * 4.6)) : 0;
        car.body.setAngvel({ x: 0, y: angVel, z: 0 }, true);
        car.body.setLinvel({ x: fwdX * car.speed, y: 0, z: fwdZ * car.speed }, true);
        car.steerAngle += (Math.max(-0.4, Math.min(0.4, diff)) - car.steerAngle) * Math.min(1, 10 * dt);

        // Auto-recycle only if genuinely wedged off-road while out of immediate player view
        const actualSpeed = Math.hypot(snap.vx, snap.vz);
        if (!blockedAhead && actualSpeed < 0.7 && targetSpeed > 3) {
          car.stuckTimer += dt;
          if (car.stuckTimer > 4.2 && pDist > 55) {
            this.recycleCarDistantly(car, playerPos, getSurfaceHeight);
            continue;
          }
        } else {
          car.stuckTimer = Math.max(0, car.stuckTimer - dt);
        }
      }

      const posNow = car.body.translation();
      const curGroundY = Math.max(0, posNow.y - 0.72);
      const groundY = getSurfaceHeight ? getSurfaceHeight(posNow.x, posNow.z, curGroundY) : 0;
      const targetY = groundY + 0.72;
      if (Math.abs(targetY - posNow.y) > 0.005) {
        car.body.setTranslation(
          { x: posNow.x, y: posNow.y + (targetY - posNow.y) * Math.min(1, 20 * dt), z: posNow.z },
          true,
        );
      }

      car.visual.updateVisuals({
        x: posNow.x,
        y: targetY,
        z: posNow.z,
        yaw,
        roll: -car.steerAngle * Math.min(1, car.speed / 18) * 0.08,
        pitch: car.braking ? 0.035 : 0,
        steerAngle: car.steerAngle,
        braking: car.braking,
        boosting: false,
        sirensOn: false,
        isNight,
        time,
      });
    }
  }
}
