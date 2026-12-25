import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { createVehicleVisual, type VehicleVisual } from '../entities/VehicleFactory';
import { POLICE_VEHICLES } from '../data/vehicles';

export interface StuntJumpDef {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Direction vehicles travel UP the ramp (radians, 0 = +Z, +PI/2 = +X) */
  yaw: number;
  width: number;
  length: number;
  peakHeight: number;
}

export interface ExplosiveSpotDef {
  id: string;
  x: number;
  z: number;
  kind: 'barrels' | 'fuel_tank';
}

export interface RoadblockSlotDef {
  id: string;
  name: string;
  x: number;
  z: number;
  /** Direction of the road passing through the roadblock */
  roadYaw: number;
  roadWidth: number;
}

interface ActiveExplosive {
  def: ExplosiveSpotDef;
  mesh: THREE.Group;
  intact: boolean;
  chainDelay: number; // > 0 means armed for chain detonation
  respawnTimer: number;
}

interface RoadblockCone {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  smashed: boolean;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
}

interface ActiveRoadblock {
  slot: RoadblockSlotDef;
  root: THREE.Group;
  cruisers: Array<{
    visual: VehicleVisual;
    body: RAPIER.RigidBody;
    x: number;
    z: number;
    yaw: number;
  }>;
  cones: RoadblockCone[];
  hitCooldown: number;
}

export interface TacticalMapMarkers {
  jumps: Array<{ x: number; z: number; yaw: number }>;
  roadblocks: Array<{ x: number; z: number; roadYaw: number }>;
  explosives: Array<{ x: number; z: number; intact: boolean }>;
}

export const STUNT_JUMPS: StuntJumpDef[] = [
  { id: 'jump_mall', name: 'Midtown Mall Launch', x: 104, z: 147, yaw: Math.PI / 2, width: 5.2, length: 12.0, peakHeight: 1.9 },
  { id: 'jump_port', name: 'Warehouse Express Jump', x: -148, z: 158, yaw: Math.PI / 2, width: 5.2, length: 12.0, peakHeight: 2.0 },
  { id: 'jump_spine', name: 'Grand Central Ramp', x: -14, z: -10, yaw: 0, width: 5.4, length: 12.4, peakHeight: 2.0 },
  { id: 'jump_east', name: 'Harborview Ramp', x: 188, z: 62, yaw: 0, width: 5.2, length: 12.0, peakHeight: 1.9 },
];

export const EXPLOSIVE_SPOTS: ExplosiveSpotDef[] = [
  // Industrial Port chain-explosion clusters
  { id: 'exp_port1a', x: -190, z: 143, kind: 'barrels' },
  { id: 'exp_port1b', x: -190, z: 149, kind: 'fuel_tank' },
  { id: 'exp_port2a', x: -104, z: 143, kind: 'barrels' },
  { id: 'exp_port2b', x: -104, z: 149, kind: 'barrels' },
  { id: 'exp_port3', x: -172, z: 194, kind: 'fuel_tank' },
  { id: 'exp_port4', x: -122, z: 194, kind: 'barrels' },
  { id: 'exp_port5', x: -158, z: 92, kind: 'fuel_tank' },
  // Suburbs Gas & Repair Bay
  { id: 'exp_sub1', x: -102, z: -66, kind: 'fuel_tank' },
  // Midtown Mall Parking & Downtown
  { id: 'exp_mid1', x: 94, z: 154, kind: 'barrels' },
  { id: 'exp_mid2', x: 156, z: 154, kind: 'barrels' },
  { id: 'exp_dt1', x: 152, z: -120, kind: 'barrels' },
];

export const ROADBLOCK_SLOTS: RoadblockSlotDef[] = [
  { id: 'rb_spine_n', name: 'Grand Central North Blockade', x: -14, z: -136, roadYaw: 0, roadWidth: 16 },
  { id: 'rb_sunset', name: 'Sunset Blvd Blockade', x: 138, z: 22, roadYaw: Math.PI / 2, roadWidth: 15 },
  { id: 'rb_east', name: 'Harborview East Blockade', x: 188, z: -28, roadYaw: 0, roadWidth: 14 },
  { id: 'rb_mall', name: 'Mall Plaza Blockade', x: 125, z: 102, roadYaw: Math.PI / 2, roadWidth: 14 },
  { id: 'rb_port', name: 'Harbor Quay Blockade', x: -98, z: 132, roadYaw: 0, roadWidth: 15 },
];

function createChevronRampTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#334155';
  ctx.fillRect(0, 0, 256, 256);

  // Bold yellow-black racing launch chevrons pointing UP the ramp
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 20;
  for (let y = 40; y < 280; y += 64) {
    ctx.beginPath();
    ctx.moveTo(32, y + 36);
    ctx.lineTo(128, y);
    ctx.lineTo(224, y + 36);
    ctx.stroke();
  }

  // Cyan luminous side edge stripes
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(0, 0, 14, 256);
  ctx.fillRect(242, 0, 14, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildBidirectionalRampGeometry(width: number, length: number, peakHeight: number): THREE.BufferGeometry {
  // Symmetrical double-sided stunt ramp profile: climbs smoothly from BOTH -L/2 and +L/2 to peak at 0!
  const shape = new THREE.Shape();
  shape.moveTo(-length * 0.5, 0);
  shape.lineTo(length * 0.5, 0);
  shape.lineTo(0, peakHeight);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
  // Center extrusion width around Z=0, then rotate so slopes align along +-Z!
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

export class TacticalWorldSystem {
  readonly group = new THREE.Group();
  private readonly explosives: ActiveExplosive[] = [];
  private readonly roadblocks: ActiveRoadblock[] = [];
  private readonly jumpCooldowns = new Map<string, number>();

  private readonly barrelMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.42,
    metalness: 0.35,
  });
  private readonly bandMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xca8a04,
    emissiveIntensity: 0.35,
    roughness: 0.4,
  });
  private readonly capMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xf97316,
    emissiveIntensity: 1.1,
  });
  private readonly coneMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.45,
    roughness: 0.5,
  });
  private readonly coneGeo = new THREE.ConeGeometry(0.32, 0.85, 8);

  constructor() {
    this.buildStuntJumps();
    this.buildExplosiveClusters();
  }

  private buildStuntJumps(): void {
    const rampTex = createChevronRampTexture();
    const deckMat = new THREE.MeshStandardMaterial({ map: rampTex, roughness: 0.55, metalness: 0.25 });
    const sideMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.4 });
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.25,
    });

    for (const j of STUNT_JUMPS) {
      const rg = new THREE.Group();
      const wedge = new THREE.Mesh(buildBidirectionalRampGeometry(j.width, j.length, j.peakHeight), sideMat);
      wedge.castShadow = true;
      wedge.receiveShadow = true;
      rg.add(wedge);

      // Two symmetrical sloped chevron top decks climbing toward the center crest from BOTH directions!
      const halfL = j.length * 0.5;
      const slopeLen = Math.hypot(halfL, j.peakHeight);
      const slopeAngle = Math.atan2(j.peakHeight, halfL);

      // Slope A (-Z -> 0, chevrons pointing toward +Z peak)
      const deckA = new THREE.Mesh(new THREE.PlaneGeometry(j.width, slopeLen), deckMat);
      deckA.rotation.x = -Math.PI / 2 - slopeAngle;
      deckA.position.set(0, j.peakHeight * 0.5 + 0.03, -halfL * 0.5);
      deckA.receiveShadow = true;
      rg.add(deckA);

      // Slope B (+Z -> 0, rotated 180 deg so chevrons point toward -Z peak!)
      const deckB = new THREE.Mesh(new THREE.PlaneGeometry(j.width, slopeLen), deckMat);
      deckB.rotation.order = 'YXZ';
      deckB.rotation.y = Math.PI;
      deckB.rotation.x = -Math.PI / 2 - slopeAngle;
      deckB.position.set(0, j.peakHeight * 0.5 + 0.03, halfL * 0.5);
      deckB.receiveShadow = true;
      rg.add(deckB);

      // Glowing cyan guide bars along both left/right edges on both slopes
      for (const side of [-1, 1]) {
        const railA = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, slopeLen), railMat);
        railA.position.set(side * (j.width * 0.5 + 0.05), j.peakHeight * 0.5 + 0.12, -halfL * 0.5);
        railA.rotation.x = -slopeAngle;
        rg.add(railA);

        const railB = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, slopeLen), railMat);
        railB.position.set(side * (j.width * 0.5 + 0.05), j.peakHeight * 0.5 + 0.12, halfL * 0.5);
        railB.rotation.x = slopeAngle;
        rg.add(railB);
      }

      rg.position.set(j.x, 0.01, j.z);
      rg.rotation.y = j.yaw;
      this.group.add(rg);
    }
  }

  private buildExplosiveClusters(): void {
    const barrelGeo = new THREE.CylinderGeometry(0.46, 0.46, 1.22, 12);
    const bandGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.24, 12);
    const capGeo = new THREE.SphereGeometry(0.16, 8, 6);
    const tankGeo = new THREE.CylinderGeometry(0.85, 0.85, 2.4, 14);
    tankGeo.rotateZ(Math.PI / 2);

    for (const def of EXPLOSIVE_SPOTS) {
      const g = new THREE.Group();
      if (def.kind === 'fuel_tank') {
        const tank = new THREE.Mesh(tankGeo, this.barrelMat);
        tank.position.y = 0.95;
        tank.castShadow = true;
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.45, 1.75, 1.75), this.bandMat);
        stripe.position.y = 0.95;
        const beacon = new THREE.Mesh(capGeo, this.capMat);
        beacon.position.y = 1.92;
        g.add(tank, stripe, beacon);
      } else {
        const offsets: Array<[number, number]> = [
          [-0.5, -0.32],
          [0.5, -0.32],
          [0, 0.52],
        ];
        for (const [ox, oz] of offsets) {
          const b = new THREE.Mesh(barrelGeo, this.barrelMat);
          b.position.set(ox, 0.61, oz);
          b.castShadow = true;
          const band = new THREE.Mesh(bandGeo, this.bandMat);
          band.position.set(ox, 0.65, oz);
          g.add(b, band);
        }
        const beacon = new THREE.Mesh(capGeo, this.capMat);
        beacon.position.set(0, 1.32, 0.1);
        g.add(beacon);
      }
      g.position.set(def.x, 0, def.z);
      this.group.add(g);
      this.explosives.push({ def, mesh: g, intact: true, chainDelay: 0, respawnTimer: 0 });
    }
  }

  /**
   * Resets all explosive clusters to intact (called on mission start / restart).
   */
  resetExplosives(): void {
    for (const e of this.explosives) {
      e.intact = true;
      e.chainDelay = 0;
      e.respawnTimer = 0;
      e.mesh.visible = true;
    }
  }

  /**
   * Clears all active police roadblocks (removes meshes & Rapier3D colliders cleanly).
   */
  clearRoadblocks(physics: PhysicsWorld): void {
    for (const rb of this.roadblocks) {
      this.group.remove(rb.root);
      for (const c of rb.cruisers) {
        physics.world.removeRigidBody(c.body);
      }
    }
    this.roadblocks.length = 0;
  }

  /**
   * Spawns a police roadblock across a given avenue slot (2 angled cruisers + 4 cones + 6.2m escape gap).
   */
  spawnRoadblockAtSlot(
    slot: RoadblockSlotDef,
    physics: PhysicsWorld,
    roofDecal?: THREE.Texture,
  ): void {
    if (this.roadblocks.some((r) => r.slot.id === slot.id)) return;

    const root = new THREE.Group();
    const cfg = POLICE_VEHICLES.patrol_t1;
    const roadFwdX = Math.sin(slot.roadYaw);
    const roadFwdZ = Math.cos(slot.roadYaw);
    const roadRightX = Math.cos(slot.roadYaw);
    const roadRightZ = -Math.sin(slot.roadYaw);

    // Leave a crisp 6.2m gap on the +right side of the road; park 2 cruisers diagonally across left & center!
    const cruiserSpecs = [
      { lat: -slot.roadWidth * 0.28, fwd: 0.4, yawOff: Math.PI * 0.42 },
      { lat: 0.45, fwd: -0.5, yawOff: Math.PI * 0.56 },
    ];

    const cruisers: ActiveRoadblock['cruisers'] = [];

    cruiserSpecs.forEach((spec, idx) => {
      const cx = slot.x + roadRightX * spec.lat + roadFwdX * spec.fwd;
      const cz = slot.z + roadRightZ * spec.lat + roadFwdZ * spec.fwd;
      const cyaw = slot.roadYaw + spec.yawOff;

      const visual = createVehicleVisual({
        ...cfg.dimensions,
        primaryColor: cfg.colors.primary,
        secondaryColor: cfg.colors.secondary,
        accentColor: cfg.colors.accent,
        isPolice: true,
        bodyStyle: 'patrol',
        showHpBar: false,
        roofDecal,
        enableDynamicLights: false,
      });
      root.add(visual.root);

      const rbDesc = physics.rapier.RigidBodyDesc.fixed()
        .setTranslation(cx, cfg.dimensions.height * 0.5, cz)
        .setRotation({ x: 0, y: Math.sin(cyaw * 0.5), z: 0, w: Math.cos(cyaw * 0.5) });
      const body = physics.world.createRigidBody(rbDesc);
      const col = physics.world.createCollider(
        physics.rapier.ColliderDesc.cuboid(
          cfg.dimensions.width * 0.5,
          cfg.dimensions.height * 0.65,
          cfg.dimensions.length * 0.48,
        ),
        body,
      );
      physics.registerTag(col.handle, { kind: 'building', id: `roadblock_${slot.id}_${idx}` });
      cruisers.push({ visual, body, x: cx, z: cz, yaw: cyaw });
    });

    // Place 4 destructible bright orange traffic cones lining the 6.2m gap & roadblock approach
    const cones: RoadblockCone[] = [];
    const coneLatOffsets = [
      slot.roadWidth * 0.16,
      slot.roadWidth * 0.32,
      slot.roadWidth * 0.44,
      -slot.roadWidth * 0.44,
    ];
    for (const lat of coneLatOffsets) {
      const kx = slot.x + roadRightX * lat + roadFwdX * 1.4;
      const kz = slot.z + roadRightZ * lat + roadFwdZ * 1.4;
      const mesh = new THREE.Mesh(this.coneGeo, this.coneMat);
      mesh.position.set(kx, 0.42, kz);
      mesh.castShadow = true;
      root.add(mesh);
      cones.push({
        mesh,
        x: kx,
        z: kz,
        smashed: false,
        vel: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
        life: 2.5,
      });
    }

    this.group.add(root);
    this.roadblocks.push({ slot, root, cruisers, cones, hitCooldown: 0 });
  }

  /**
   * Deploys `count` strategic police roadblocks well away from the player's immediate spawn point.
   */
  deployPursuitRoadblocks(
    physics: PhysicsWorld,
    avoidX: number,
    avoidZ: number,
    count = 2,
    roofDecal?: THREE.Texture,
  ): void {
    this.clearRoadblocks(physics);
    const candidates = ROADBLOCK_SLOTS.filter((s) => Math.hypot(s.x - avoidX, s.z - avoidZ) > 55);
    const chosen = candidates.slice(0, count);
    for (const slot of chosen) {
      this.spawnRoadblockAtSlot(slot, physics, roofDecal);
    }
  }

  /**
   * Spawns a roadblock at the nearest unoccupied slot ahead of a position (great for Dev Tools & Story events!).
   */
  spawnNearestRoadblock(
    physics: PhysicsWorld,
    x: number,
    z: number,
    roofDecal?: THREE.Texture,
  ): RoadblockSlotDef | null {
    let best: RoadblockSlotDef | null = null;
    let bestD = Infinity;
    for (const s of ROADBLOCK_SLOTS) {
      if (this.roadblocks.some((r) => r.slot.id === s.id)) continue;
      const d = Math.hypot(s.x - x, s.z - z);
      if (d > 24 && d < bestD) {
        bestD = d;
        best = s;
      }
    }
    if (best) {
      this.spawnRoadblockAtSlot(best, physics, roofDecal);
    }
    return best;
  }

  getMapMarkers(): TacticalMapMarkers {
    return {
      jumps: STUNT_JUMPS.map((j) => ({ x: j.x, z: j.z, yaw: j.yaw })),
      roadblocks: this.roadblocks.map((r) => ({ x: r.slot.x, z: r.slot.z, roadYaw: r.slot.roadYaw })),
      explosives: this.explosives.map((e) => ({ x: e.def.x, z: e.def.z, intact: e.intact })),
    };
  }

  /**
   * Steps Stunt Jump launches, Explosive chain detonations, and Roadblock lights/cones/impacts!
   */
  update(opts: {
    dt: number;
    time: number;
    isNight: boolean;
    vehicles: Array<{
      id: string;
      isPlayer: boolean;
      x: number;
      z: number;
      vx: number;
      vz: number;
      speed: number;
      isAirborne: boolean;
      launchJump: (upwardSpeed: number) => void;
    }>;
    onJumpLaunch: (vehicleId: string, isPlayer: boolean, jumpName: string) => void;
    onExplode: (x: number, z: number, radius: number, chainReaction: boolean) => void;
    onRoadblockSuspectHit: (suspectId: string, x: number, z: number) => void;
    onConeSmash: (x: number, z: number, isPlayer: boolean) => void;
  }): void {
    const { dt, time, isNight, vehicles, onJumpLaunch, onExplode, onRoadblockSuspectHit, onConeSmash } = opts;

    // Decrement per-vehicle jump trigger cooldowns
    for (const [vid, cd] of this.jumpCooldowns.entries()) {
      if (cd - dt <= 0) this.jumpCooldowns.delete(vid);
      else this.jumpCooldowns.set(vid, cd - dt);
    }

    // 1. Stunt Jump Ramps — detect fast vehicles hitting ramp launch lip!
    for (const v of vehicles) {
      if (v.isAirborne || Math.abs(v.speed) < 13 || this.jumpCooldowns.has(v.id)) continue;
      for (const j of STUNT_JUMPS) {
        const dx = v.x - j.x;
        const dz = v.z - j.z;
        if (dx * dx + dz * dz > (j.length * 0.7) ** 2) continue;

        const rFwdX = Math.sin(j.yaw);
        const rFwdZ = Math.cos(j.yaw);
        const rRightX = Math.cos(j.yaw);
        const rRightZ = -Math.sin(j.yaw);

        const localFwd = dx * rFwdX + dz * rFwdZ;
        const localLat = dx * rRightX + dz * rRightZ;
        const alongSpeed = v.vx * rFwdX + v.vz * rFwdZ;
        const absAlong = Math.abs(alongSpeed);

        // Bidirectional crest trigger: launches cleanly from EITHER direction at the center peak!
        const hittingFromNeg = alongSpeed > 12 && localFwd >= -0.8 && localFwd <= 2.4;
        const hittingFromPos = alongSpeed < -12 && localFwd <= 0.8 && localFwd >= -2.4;

        if (Math.abs(localLat) <= j.width * 0.56 && (hittingFromNeg || hittingFromPos)) {
          const upward = Math.min(13.8, 7.2 + absAlong * 0.19);
          v.launchJump(upward);
          this.jumpCooldowns.set(v.id, 1.15);
          onJumpLaunch(v.id, v.isPlayer, j.name);
          break;
        }
      }
    }

    // 2. Explosive Fuel Barrels & Chain Detonations!
    for (const exp of this.explosives) {
      if (!exp.intact) {
        exp.respawnTimer -= dt;
        if (exp.respawnTimer <= 0) {
          exp.intact = true;
          exp.mesh.visible = true;
        }
        continue;
      }

      if (exp.chainDelay > 0) {
        exp.chainDelay -= dt;
        if (exp.chainDelay <= 0) {
          this.detonateExplosive(exp, true, onExplode);
        }
        continue;
      }

      for (const v of vehicles) {
        if (v.isAirborne) continue;
        const dist = Math.hypot(v.x - exp.def.x, v.z - exp.def.z);
        if (dist < 2.65 && Math.abs(v.speed) > 6.5) {
          this.detonateExplosive(exp, false, onExplode);
          break;
        }
      }
    }

    // 3. Police Roadblocks (strobing cruisers, smashable cones & suspect blockade slam detection!)
    for (const rb of this.roadblocks) {
      if (rb.hitCooldown > 0) rb.hitCooldown -= dt;

      for (const c of rb.cruisers) {
        c.visual.updateVisuals({
          x: c.x,
          y: 0.72,
          z: c.z,
          yaw: c.yaw,
          roll: 0,
          pitch: 0,
          steerAngle: 0,
          braking: true,
          boosting: false,
          sirensOn: true,
          isNight,
          time,
        });

        // Detect suspects slamming hard into a police roadblock cruiser!
        if (rb.hitCooldown <= 0) {
          for (const v of vehicles) {
            if (v.isPlayer || v.isAirborne) continue;
            if (Math.hypot(v.x - c.x, v.z - c.z) < 3.85 && Math.abs(v.speed) > 9.5) {
              rb.hitCooldown = 1.4;
              onRoadblockSuspectHit(v.id, c.x, c.z);
              break;
            }
          }
        }
      }

      for (const cone of rb.cones) {
        if (!cone.smashed) {
          for (const v of vehicles) {
            if (v.isAirborne) continue;
            const dx = cone.x - v.x;
            const dz = cone.z - v.z;
            if (dx * dx + dz * dz < 2.2 * 2.2) {
              cone.smashed = true;
              cone.vel.set(v.vx * 0.65 + (Math.random() - 0.5) * 6, 6 + Math.random() * 4, v.vz * 0.65 + (Math.random() - 0.5) * 6);
              cone.rotVel.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 16);
              onConeSmash(cone.x, cone.z, v.isPlayer);
              break;
            }
          }
        } else if (cone.mesh.visible) {
          cone.life -= dt;
          cone.vel.y -= 24 * dt;
          cone.mesh.position.addScaledVector(cone.vel, dt);
          if (cone.mesh.position.y < 0.25) {
            cone.mesh.position.y = 0.25;
            cone.vel.y *= -0.35;
            cone.vel.x *= 0.72;
            cone.vel.z *= 0.72;
          }
          cone.mesh.rotation.x += cone.rotVel.x * dt;
          cone.mesh.rotation.y += cone.rotVel.y * dt;
          cone.mesh.rotation.z += cone.rotVel.z * dt;
          if (cone.life <= 0) cone.mesh.visible = false;
        }
      }
    }
  }

  private detonateExplosive(
    exp: ActiveExplosive,
    isChain: boolean,
    onExplode: (x: number, z: number, radius: number, chainReaction: boolean) => void,
  ): void {
    exp.intact = false;
    exp.chainDelay = 0;
    exp.respawnTimer = 25;
    exp.mesh.visible = false;

    const blastRadius = exp.def.kind === 'fuel_tank' ? 11.5 : 9.5;
    onExplode(exp.def.x, exp.def.z, blastRadius, isChain);

    // Arm any nearby intact explosive barrels for a dramatic chain explosion!
    for (const other of this.explosives) {
      if (!other.intact || other.chainDelay > 0) continue;
      const d = Math.hypot(other.def.x - exp.def.x, other.def.z - exp.def.z);
      if (d <= blastRadius + 1.0) {
        other.chainDelay = 0.14;
      }
    }
  }
}
