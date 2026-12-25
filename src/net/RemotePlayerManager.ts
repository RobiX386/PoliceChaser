import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { POLICE_VEHICLES, SUSPECT_VEHICLES } from '../data/vehicles';
import { createVehicleVisual, type VehicleVisual } from '../entities/VehicleFactory';
import type { MatchRole, MatchSpawnAssignment, PlayerNetState } from './MultiplayerTypes';

export interface RemotePlayerEntity {
  id: string;
  name: string;
  role: MatchRole;
  vehicleId: string;
  primaryColor: number;
  visual: VehicleVisual;
  nameSprite: THREE.Sprite;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  // Smoothed interpolated transform
  x: number;
  y: number;
  z: number;
  yaw: number;
  // Latest network target transform
  targetX: number;
  targetY: number;
  targetZ: number;
  targetYaw: number;
  vx: number;
  vz: number;
  steer: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  boosting: boolean;
  braking: boolean;
  sirensOn: boolean;
  hitCooldown: number;
  lastPacketAt: number;
}

function createNameplateSprite(name: string, role: MatchRole): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const isCop = role === 'cop';

  ctx.fillStyle = isCop ? 'rgba(15, 23, 42, 0.88)' : 'rgba(69, 10, 10, 0.88)';
  ctx.fillRect(10, 12, 236, 40);
  ctx.strokeStyle = isCop ? '#38bdf8' : '#f97316';
  ctx.lineWidth = 3;
  ctx.strokeRect(10, 12, 236, 40);

  ctx.fillStyle = isCop ? '#38bdf8' : '#fb923c';
  ctx.font = '800 15px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = `${isCop ? 'COP' : 'ROBBER'} · ${name.slice(0, 12).toUpperCase()}`;
  ctx.fillText(label, 128, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(4.4, 1.05, 1);
  sprite.position.set(0, 3.85, 0);
  return sprite;
}

/**
 * Manages remote multiplayer vehicles in the 3D scene & Rapier3D physics world:
 * - Smooth exponential interpolation + short velocity extrapolation from 20 Hz updates to 60 FPS
 * - Kinematic Rapier3D collision bodies so players can physically ram, block, and PIT each other
 * - Floating role/name sprites + minimap radar tracking
 */
export class RemotePlayerManager {
  readonly group = new THREE.Group();
  private readonly players = new Map<string, RemotePlayerEntity>();

  clearAll(physics: PhysicsWorld): void {
    for (const p of this.players.values()) {
      this.group.remove(p.visual.root);
      physics.removeVehicleBody(p.body, p.collider);
    }
    this.players.clear();
  }

  getAll(): RemotePlayerEntity[] {
    return Array.from(this.players.values());
  }

  getById(id: string): RemotePlayerEntity | undefined {
    return this.players.get(id);
  }

  removePlayer(id: string, physics: PhysicsWorld): void {
    const p = this.players.get(id);
    if (!p) return;
    this.group.remove(p.visual.root);
    physics.removeVehicleBody(p.body, p.collider);
    this.players.delete(id);
  }

  spawnFromAssignments(
    assignments: MatchSpawnAssignment[],
    localPlayerId: string,
    physics: PhysicsWorld,
    getSurfaceHeight: (x: number, z: number, currentGroundY?: number) => number,
    roofDecal?: THREE.Texture,
  ): void {
    this.clearAll(physics);

    for (const a of assignments) {
      if (a.id === localPlayerId) continue;

      const isCop = a.role === 'cop';
      const pCfg = isCop ? (POLICE_VEHICLES[a.vehicleId] ?? POLICE_VEHICLES.patrol_t1) : null;
      const sCfg = !isCop ? (SUSPECT_VEHICLES[a.vehicleId] ?? SUSPECT_VEHICLES.street_racer) : null;

      const dims = pCfg ? pCfg.dimensions : sCfg!.dimensions;
      const primaryColor = pCfg ? pCfg.colors.primary : sCfg!.colors.primary;
      const secondaryColor = pCfg ? pCfg.colors.secondary : sCfg!.colors.secondary;
      const accentColor = pCfg ? pCfg.colors.accent : sCfg!.colors.accent;
      const bodyStyle = pCfg
        ? pCfg.classId
        : a.vehicleId === 'muscle_bandit'
          ? 'muscle'
          : 'sedan';

      const visual = createVehicleVisual({
        ...dims,
        primaryColor,
        secondaryColor,
        accentColor,
        isPolice: isCop,
        bodyStyle,
        isSuspect: !isCop,
        showHpBar: true,
        roofDecal: isCop ? roofDecal : undefined,
        enableDynamicLights: false,
      });

      const nameSprite = createNameplateSprite(a.name, a.role);
      visual.root.add(nameSprite);
      this.group.add(visual.root);

      const groundY = getSurfaceHeight(a.x, a.z, 0);
      const y = groundY + dims.height * 0.5 + 0.05;

      // Kinematic body moves smoothly to remote player's interpolated pose so local player physically collides with it!
      const rbDesc = physics.rapier.RigidBodyDesc.kinematicPositionBased()
        .setTranslation(a.x, y, a.z)
        .setRotation({ x: 0, y: Math.sin(a.yaw * 0.5), z: 0, w: Math.cos(a.yaw * 0.5) });
      const body = physics.world.createRigidBody(rbDesc);
      const colDesc = physics.rapier.ColliderDesc.cuboid(
        dims.width * 0.46,
        dims.height * 0.45,
        dims.length * 0.46,
      )
        .setRestitution(0.12)
        .setFriction(0.02)
        .setActiveEvents(physics.rapier.ActiveEvents.COLLISION_EVENTS);
      const collider = physics.world.createCollider(colDesc, body);
      physics.registerTag(collider.handle, {
        kind: isCop ? 'traffic' : 'suspect',
        id: `remote_${a.id}`,
      });

      this.players.set(a.id, {
        id: a.id,
        name: a.name,
        role: a.role,
        vehicleId: a.vehicleId,
        primaryColor,
        visual,
        nameSprite,
        body,
        collider,
        x: a.x,
        y,
        z: a.z,
        yaw: a.yaw,
        targetX: a.x,
        targetY: y,
        targetZ: a.z,
        targetYaw: a.yaw,
        vx: 0,
        vz: 0,
        steer: 0,
        hp: a.maxHp,
        maxHp: a.maxHp,
        alive: true,
        boosting: false,
        braking: false,
        sirensOn: isCop,
        hitCooldown: 0,
        lastPacketAt: performance.now(),
      });
    }
  }

  applyNetState(state: PlayerNetState): void {
    const p = this.players.get(state.id);
    if (!p) return;
    p.targetX = state.x;
    p.targetY = state.y;
    p.targetZ = state.z;
    p.targetYaw = state.yaw;
    p.vx = state.vx;
    p.vz = state.vz;
    p.steer = state.steer;
    p.hp = state.hp;
    p.maxHp = state.maxHp;
    p.alive = state.alive;
    p.boosting = state.boosting;
    p.braking = state.braking;
    p.sirensOn = state.sirensOn;
    p.lastPacketAt = performance.now();
  }

  update(dt: number, isNight: boolean, time: number): void {
    const now = performance.now();
    const smooth = 1 - Math.exp(-14 * dt);

    for (const p of this.players.values()) {
      if (p.hitCooldown > 0) p.hitCooldown -= dt;

      // Subtle velocity dead-reckoning (capped at 75ms so stale packets never overshoot!)
      const ageSec = Math.min(0.075, Math.max(0, (now - p.lastPacketAt) / 1000));
      const extX = p.targetX + p.vx * ageSec;
      const extZ = p.targetZ + p.vz * ageSec;

      // Snap if teleported (e.g. respawn/start), otherwise smoothly interpolate
      if (Math.hypot(extX - p.x, extZ - p.z) > 22) {
        p.x = extX;
        p.y = p.targetY;
        p.z = extZ;
        p.yaw = p.targetYaw;
      } else {
        p.x += (extX - p.x) * smooth;
        p.y += (p.targetY - p.y) * smooth;
        p.z += (extZ - p.z) * smooth;
        let dYaw = p.targetYaw - p.yaw;
        while (dYaw > Math.PI) dYaw -= Math.PI * 2;
        while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        p.yaw += dYaw * smooth;
      }

      p.body.setNextKinematicTranslation({ x: p.x, y: p.y, z: p.z });
      p.body.setNextKinematicRotation({
        x: 0,
        y: Math.sin(p.yaw * 0.5),
        z: 0,
        w: Math.cos(p.yaw * 0.5),
      });

      p.visual.updateVisuals({
        x: p.x,
        y: p.y,
        z: p.z,
        yaw: p.yaw,
        roll: 0,
        pitch: 0,
        steerAngle: p.steer,
        braking: p.braking || !p.alive,
        boosting: p.boosting,
        sirensOn: p.sirensOn && p.role === 'cop',
        isNight,
        time,
        hpRatio: p.maxHp > 0 ? p.hp / p.maxHp : 1,
      });
    }
  }
}
