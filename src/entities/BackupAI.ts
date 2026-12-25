import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { ArcadeVehicle } from '../physics/ArcadeVehicle';
import { createVehicleVisual, type VehicleVisual } from './VehicleFactory';
import { POLICE_VEHICLES } from '../data/vehicles';
import type { RoadGraph, RoadNode } from '../world/RoadGraph';
import type { ObstacleAvoidanceSample } from '../world/map/OrganicCityBuilder';

export interface BackupUnit {
  id: string;
  vehicle: ArcadeVehicle;
  visual: VehicleVisual;
  active: boolean;
  life: number;
  wingSign: -1 | 1;
  path: RoadNode[];
  repathTimer: number;
  stuckTimer: number;
  reverseTimer: number;
}

export class BackupManager {
  readonly group = new THREE.Group();
  private pool: BackupUnit[] = [];

  /**
   * Pre-builds & parks the 2 pooled backup cruisers once during init() so pressing [E]
   * mid-chase has ZERO geometry/material compilation hitch and ZERO Rapier body churn!
   */
  prewarm(physics: PhysicsWorld, roofDecal?: THREE.Texture): void {
    if (this.pool.length > 0) return;
    const cfg = POLICE_VEHICLES.patrol_t1;

    for (const [idx, side] of ([-1, 1] as const).entries()) {
      const id = `backup_pool_${idx}`;
      const parkX = 900 + idx * 18;
      const parkZ = 900;

      const { body, collider } = physics.createVehicleBody(
        id,
        'player',
        parkX,
        parkZ,
        cfg.dimensions.width,
        cfg.dimensions.height,
        cfg.dimensions.length,
        cfg.mass * 0.9,
      );
      body.setEnabled(false);

      const vehicle = new ArcadeVehicle(body, collider, {
        ...cfg,
        maxSpeed: cfg.maxSpeed * 1.06,
      });
      vehicle.resetTransform(parkX, parkZ, 0, 0);

      const visual = createVehicleVisual({
        ...cfg.dimensions,
        primaryColor: 0x0f2b5c,
        secondaryColor: 0xe2e8f0,
        accentColor: 0x38bdf8,
        isPolice: true,
        bodyStyle: 'patrol',
        roofDecal,
        enableDynamicLights: false,
      });
      visual.root.visible = false;
      this.group.add(visual.root);

      this.pool.push({
        id,
        vehicle,
        visual,
        active: false,
        life: 0,
        wingSign: side,
        path: [],
        repathTimer: 0,
        stuckTimer: 0,
        reverseTimer: 0,
      });
    }
  }

  private parkUnit(u: BackupUnit, idx: number): void {
    u.active = false;
    u.life = 0;
    u.path = [];
    u.visual.root.visible = false;
    u.vehicle.resetTransform(900 + idx * 18, 900, 0, 0);
    u.vehicle.body.setEnabled(false);
  }

  spawnBackup(
    physics: PhysicsWorld,
    playerPos: { x: number; z: number },
    playerYaw: number,
    roofDecal?: THREE.Texture,
    durationSec = 18,
    groundY = 0,
    isPointOnRoad?: (x: number, z: number, extraMargin?: number) => boolean,
    getSurfaceHeight?: (x: number, z: number, currentGroundY?: number) => number,
    roadGraph?: RoadGraph,
  ): void {
    if (this.pool.length === 0) {
      this.prewarm(physics, roofDecal);
    }

    const rightX = Math.cos(playerYaw);
    const rightZ = -Math.sin(playerYaw);
    const fwdX = Math.sin(playerYaw);
    const fwdZ = Math.cos(playerYaw);

    this.pool.forEach((u, idx) => {
      const side = u.wingSign;
      // Candidate spawn positions ordered from ideal flanking formation -> single-file behind -> nearest road node
      const candidates: Array<[number, number]> = [
        [playerPos.x - fwdX * 10.5 + rightX * side * 3.6, playerPos.z - fwdZ * 10.5 + rightZ * side * 3.6],
        [playerPos.x - fwdX * (8.5 + idx * 6.0), playerPos.z - fwdZ * (8.5 + idx * 6.0)],
        [playerPos.x + fwdX * (7.5 + idx * 5.5), playerPos.z + fwdZ * (7.5 + idx * 5.5)],
      ];

      let sx = candidates[1][0];
      let sz = candidates[1][1];
      let picked = false;

      if (isPointOnRoad) {
        for (const [cx, cz] of candidates) {
          if (isPointOnRoad(cx, cz, -0.5)) {
            sx = cx;
            sz = cz;
            picked = true;
            break;
          }
        }
        if (!picked && roadGraph) {
          const nearNode = roadGraph.getNearestNode(playerPos.x - fwdX * 10, playerPos.z - fwdZ * 10, groundY);
          if (nearNode) {
            sx = nearNode.x + side * 1.6;
            sz = nearNode.z + (idx === 0 ? -1.6 : 1.6);
          }
        }
      } else {
        sx = candidates[0][0];
        sz = candidates[0][1];
      }

      const spawnY = getSurfaceHeight ? getSurfaceHeight(sx, sz, groundY) : groundY;
      u.vehicle.body.setEnabled(true);
      u.vehicle.resetTransform(sx, sz, playerYaw, spawnY);
      u.visual.root.position.set(sx, spawnY, sz);
      u.visual.root.rotation.y = playerYaw;
      u.visual.root.visible = true;
      u.active = true;
      u.life = durationSec;
      u.path = [];
      u.repathTimer = idx * 0.25; // Stagger A* repaths so both cruisers never pathfind on the same frame
      u.stuckTimer = 0;
      u.reverseTimer = 0;
    });
  }

  getPositions(): Array<{ x: number; z: number }> {
    const out: Array<{ x: number; z: number }> = [];
    for (const u of this.pool) {
      if (!u.active) continue;
      const p = u.vehicle.getPosition();
      out.push({ x: p.x, z: p.z });
    }
    return out;
  }

  clearAll(_physics?: PhysicsWorld): void {
    this.pool.forEach((u, idx) => {
      if (u.active) this.parkUnit(u, idx);
    });
  }

  update(
    dt: number,
    _physics: PhysicsWorld,
    targets: Array<{ x: number; z: number; vx: number; vz: number; alive: boolean }>,
    isNight: boolean,
    time: number,
    onBackupRamSuspect: (unitIdx: number, suspectIdx: number) => void,
    getSurfaceHeight?: (x: number, z: number, currentGroundY?: number) => number,
    roadGraph?: RoadGraph,
    sampleObstacleAvoidance?: (
      x: number,
      z: number,
      fwdX: number,
      fwdZ: number,
      lookDist?: number,
      avoidFoliage?: boolean,
    ) => ObstacleAvoidanceSample,
  ): void {
    for (let i = 0; i < this.pool.length; i++) {
      const u = this.pool[i];
      if (!u.active) continue;
      u.life -= dt;
      if (u.life <= 0) {
        this.parkUnit(u, i);
        continue;
      }

      const pos = u.vehicle.getPosition();
      const fwd = u.vehicle.getForward();

      // Find nearest alive suspect
      let nearestIdx = -1;
      let nearestDist = Infinity;
      targets.forEach((t, idx) => {
        if (!t.alive) return;
        const d = Math.hypot(t.x - pos.x, t.z - pos.z);
        if (d < nearestDist) {
          nearestDist = d;
          nearestIdx = idx;
        }
      });

      if (u.reverseTimer > 0) {
        u.reverseTimer -= dt;
        u.vehicle.update(
          { throttle: 0, brake: 1, steer: u.wingSign, drift: false, boost: false },
          dt,
          false,
          getSurfaceHeight,
        );
      } else if (nearestIdx >= 0) {
        const tgt = targets[nearestIdx];

        // Stuck detection so backup cruisers never get wedged on corners
        if (Math.abs(u.vehicle.speed) < 1.8) {
          u.stuckTimer += dt;
          if (u.stuckTimer > 1.15) {
            u.stuckTimer = 0;
            u.reverseTimer = 0.65;
          }
        } else {
          u.stuckTimer = Math.max(0, u.stuckTimer - dt * 2);
        }

        let aimX = tgt.x + tgt.vx * 0.38;
        let aimZ = tgt.z + tgt.vz * 0.38;

        // Street-smart A* navigation when far from suspect (avoids slamming into buildings!)
        if (roadGraph && nearestDist > 26) {
          u.repathTimer -= dt;
          if (u.repathTimer <= 0) {
            u.repathTimer = 0.55;
            const startN = roadGraph.getNearestNode(pos.x, pos.z, Math.max(0, pos.y - 0.7));
            const goalN = roadGraph.getNearestNode(tgt.x, tgt.z);
            u.path = startN && goalN ? roadGraph.findPath(startN.id, goalN.id) : [];
          }
          // Advance along path nodes
          while (u.path.length > 1 && Math.hypot(u.path[0].x - pos.x, u.path[0].z - pos.z) < 15) {
            u.path.shift();
          }
          if (u.path.length > 0) {
            aimX = u.path[0].x;
            aimZ = u.path[0].z;
          }
        } else if (nearestDist <= 26 && nearestDist > 5.5) {
          // Close-quarters wingman flanking: left & right backup cruisers box the suspect in for PIT slams!
          const tSpd = Math.hypot(tgt.vx, tgt.vz);
          if (tSpd > 3) {
            const tFwdX = tgt.vx / tSpd;
            const tFwdZ = tgt.vz / tSpd;
            const tRightX = -tFwdZ;
            const tRightZ = tFwdX;
            const flankDist = Math.min(3.8, (nearestDist - 4) * 0.25);
            aimX = tgt.x + tgt.vx * 0.28 + tRightX * u.wingSign * flankDist;
            aimZ = tgt.z + tgt.vz * 0.28 + tRightZ * u.wingSign * flankDist;
          }
        }

        const dx = aimX - pos.x;
        const dz = aimZ - pos.z;
        const dist = Math.hypot(dx, dz) || 1;
        const dirX = dx / dist;
        const dirZ = dz / dist;

        const cross = fwd.z * dirX - fwd.x * dirZ;
        const dot = fwd.x * dirX + fwd.z * dirZ;
        const angle = Math.atan2(cross, dot);

        let envSteer = 0;
        let hardWall = false;
        if (sampleObstacleAvoidance) {
          const right = u.vehicle.getRight();
          const env = sampleObstacleAvoidance(pos.x, pos.z, fwd.x, fwd.z, 13, nearestDist > 16);
          envSteer = Math.max(-1.0, Math.min(1.0, env.pushX * right.x + env.pushZ * right.z));
          hardWall = env.hardWallAhead;
        }

        u.vehicle.update(
          {
            throttle: hardWall ? 0.45 : Math.abs(angle) > 1.25 ? 0.55 : 1.0,
            brake: (hardWall || Math.abs(angle) > 1.75) && u.vehicle.speed > 14 ? 0.55 : 0,
            steer: Math.max(-1, Math.min(1, angle * 2.1 + envSteer)),
            drift: Math.abs(angle) > 0.72 && u.vehicle.speed > 18,
            boost: false,
          },
          dt,
          false,
          getSurfaceHeight,
        );

        // If backup cruiser rams close to suspect, deal chip harassment damage
        if (nearestDist < 4.4 && u.vehicle.speed > 10) {
          onBackupRamSuspect(i, nearestIdx);
        }
      } else {
        u.vehicle.update({ throttle: 0, brake: 1, steer: 0, drift: false, boost: false }, dt, false, getSurfaceHeight);
      }

      const nextPos = u.vehicle.getPosition();
      u.visual.updateVisuals({
        x: nextPos.x,
        y: nextPos.y,
        z: nextPos.z,
        yaw: u.vehicle.getYaw(),
        roll: u.vehicle.visualRoll,
        pitch: u.vehicle.visualPitch,
        steerAngle: u.vehicle.steerAngle,
        braking: u.reverseTimer > 0,
        boosting: false,
        sirensOn: true,
        isNight,
        time,
      });
    }
  }
}
