import * as THREE from 'three';
import type { AbilityId } from '../data/vehicles';

export interface AbilityMeta {
  id: AbilityId;
  name: string;
  shortDesc: string;
  cooldownSec: number;
  durationSec: number;
}

export const ABILITY_META: Record<AbilityId, AbilityMeta> = {
  backup_call: {
    id: 'backup_call',
    name: 'BACKUP CALL',
    shortDesc: 'Cheamă 2 mașini de poliție AI care hărțuiesc suspectul',
    cooldownSec: 20,
    durationSec: 18,
  },
  juggernaut_ram: {
    id: 'juggernaut_ram',
    name: 'JUGGERNAUT RAM',
    shortDesc: 'Armură invulnerabilă + 1.8× damage la ramming (5s)',
    cooldownSec: 14,
    durationSec: 5,
  },
  spike_strip: {
    id: 'spike_strip',
    name: 'SPIKE STRIP',
    shortDesc: 'Plasează bandă cu țepi care taie viteza suspectului',
    cooldownSec: 12,
    durationSec: 12,
  },
  emp_pulse: {
    id: 'emp_pulse',
    name: 'EMP PULSE',
    shortDesc: 'Undă electrică (28m) care paralizează motorul suspectului',
    cooldownSec: 13,
    durationSec: 3.5,
  },
};

export interface ActiveSpikeStrip {
  x: number;
  z: number;
  yaw: number;
  life: number;
  mesh: THREE.Group;
  triggered: boolean;
}

interface EmpRing {
  mesh: THREE.Mesh;
  radius: number;
  maxRadius: number;
  life: number;
}

export class AbilitySystem {
  readonly group = new THREE.Group();
  private activeAbility: AbilityId = 'backup_call';
  private cooldownMultiplier = 1;
  private cooldownTimer = 0;
  private activeTimer = 0;
  private spikes: ActiveSpikeStrip[] = [];
  private empRings: EmpRing[] = [];
  private juggernautAura: THREE.Mesh;

  constructor() {
    const auraGeo = new THREE.RingGeometry(2.3, 2.85, 28);
    auraGeo.rotateX(-Math.PI / 2);
    this.juggernautAura = new THREE.Mesh(
      auraGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      }),
    );
    this.juggernautAura.visible = false;
    this.group.add(this.juggernautAura);
  }

  setAbility(abilityId: AbilityId, cooldownMultiplier = 1): void {
    this.activeAbility = abilityId;
    this.cooldownMultiplier = cooldownMultiplier;
    this.cooldownTimer = 0;
    this.activeTimer = 0;
    this.juggernautAura.visible = false;
  }

  getAbilityMeta(): AbilityMeta {
    return ABILITY_META[this.activeAbility];
  }

  isReady(): boolean {
    return this.cooldownTimer <= 0 && this.activeTimer <= 0;
  }

  isJuggernautActive(): boolean {
    return this.activeAbility === 'juggernaut_ram' && this.activeTimer > 0;
  }

  getCooldownRatio(): number {
    const meta = ABILITY_META[this.activeAbility];
    const effectiveCd = meta.cooldownSec * this.cooldownMultiplier;
    if (this.activeTimer > 0) return 1;
    if (this.cooldownTimer <= 0) return 1;
    return Math.max(0, 1 - this.cooldownTimer / effectiveCd);
  }

  getStatusLabel(): string {
    const meta = ABILITY_META[this.activeAbility];
    if (this.activeTimer > 0) return `ACTIVE ${this.activeTimer.toFixed(1)}s`;
    if (this.cooldownTimer > 0) return `${Math.ceil(this.cooldownTimer)}s`;
    return `READY [E] · ${meta.name}`;
  }

  getSpikes(): ActiveSpikeStrip[] {
    return this.spikes;
  }

  clearEffects(): void {
    for (const s of this.spikes) this.group.remove(s.mesh);
    this.spikes = [];
    for (const r of this.empRings) this.group.remove(r.mesh);
    this.empRings = [];
    this.cooldownTimer = 0;
    this.activeTimer = 0;
    this.juggernautAura.visible = false;
  }

  trigger(opts: {
    playerPos: { x: number; z: number };
    playerYaw: number;
    onSpawnBackup: () => void;
    onEmpHit: (x: number, z: number, radius: number) => void;
  }): boolean {
    if (!this.isReady()) return false;
    const meta = ABILITY_META[this.activeAbility];
    this.cooldownTimer = meta.cooldownSec * this.cooldownMultiplier;

    if (this.activeAbility === 'backup_call') {
      this.activeTimer = meta.durationSec;
      opts.onSpawnBackup();
    } else if (this.activeAbility === 'juggernaut_ram') {
      this.activeTimer = meta.durationSec;
      this.juggernautAura.visible = true;
    } else if (this.activeAbility === 'spike_strip') {
      this.dropSpikeStrip(opts.playerPos.x, opts.playerPos.z, opts.playerYaw, meta.durationSec);
    } else if (this.activeAbility === 'emp_pulse') {
      this.spawnEmpWave(opts.playerPos.x, opts.playerPos.z, 28);
      opts.onEmpHit(opts.playerPos.x, opts.playerPos.z, 28);
    }

    return true;
  }

  private dropSpikeStrip(px: number, pz: number, yaw: number, durationSec: number): void {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const sx = px - fwdX * 3.6;
    const sz = pz - fwdZ * 3.6;

    const strip = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 0.14, 0.7),
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 }),
    );
    base.position.y = 0.08;
    strip.add(base);

    const spikeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.8, roughness: 0.2 });
    for (let x = -3.0; x <= 3.0; x += 0.75) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.35, 4), spikeMat);
      cone.position.set(x, 0.25, 0);
      strip.add(cone);
    }

    strip.position.set(sx, 0, sz);
    strip.rotation.y = yaw;
    this.group.add(strip);

    this.spikes.push({
      x: sx,
      z: sz,
      yaw,
      life: durationSec,
      mesh: strip,
      triggered: false,
    });
  }

  private spawnEmpWave(x: number, z: number, maxRadius: number): void {
    const geo = new THREE.RingGeometry(0.8, 1.0, 36);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.25, z);
    this.group.add(mesh);
    this.empRings.push({ mesh, radius: 1.5, maxRadius, life: 0.55 });
  }

  update(
    dt: number,
    playerPos: { x: number; z: number },
    suspects: Array<{ x: number; z: number; alive: boolean }>,
    onSpikeHit: (suspectIdx: number, x: number, z: number) => void,
  ): void {
    if (this.activeTimer > 0) {
      this.activeTimer = Math.max(0, this.activeTimer - dt);
      if (this.activeTimer <= 0) {
        this.juggernautAura.visible = false;
      }
    } else if (this.cooldownTimer > 0) {
      this.cooldownTimer = Math.max(0, this.cooldownTimer - dt);
    }

    if (this.juggernautAura.visible) {
      this.juggernautAura.position.set(playerPos.x, 0.12, playerPos.z);
      this.juggernautAura.rotation.z += dt * 4.5;
    }

    // Update Spike Strips
    for (let i = this.spikes.length - 1; i >= 0; i--) {
      const s = this.spikes[i];
      s.life -= dt;
      if (!s.triggered) {
        for (let si = 0; si < suspects.length; si++) {
          const sus = suspects[si];
          if (!sus.alive) continue;
          const d = Math.hypot(sus.x - s.x, sus.z - s.z);
          if (d < 4.2) {
            s.triggered = true;
            s.life = Math.min(s.life, 0.35);
            onSpikeHit(si, sus.x, sus.z);
            break;
          }
        }
      }
      if (s.life <= 0) {
        this.group.remove(s.mesh);
        this.spikes.splice(i, 1);
      }
    }

    // Update EMP expanding shockwave rings
    for (let i = this.empRings.length - 1; i >= 0; i--) {
      const r = this.empRings[i];
      r.life -= dt;
      r.radius += (r.maxRadius / 0.55) * dt;
      r.mesh.scale.setScalar(r.radius);
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, r.life / 0.55);
      if (r.life <= 0) {
        this.group.remove(r.mesh);
        this.empRings.splice(i, 1);
      }
    }
  }
}
