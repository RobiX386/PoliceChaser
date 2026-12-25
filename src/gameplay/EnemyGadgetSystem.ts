import * as THREE from 'three';

interface OilSlick {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
  hitCooldown: number;
}

interface SmokeCloud {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
}

function createOilTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  g.addColorStop(0, 'rgba(8, 10, 16, 0.94)');
  g.addColorStop(0.55, 'rgba(24, 18, 42, 0.88)');
  g.addColorStop(0.78, 'rgba(56, 189, 248, 0.42)'); // iridescent slick sheen
  g.addColorStop(0.92, 'rgba(245, 158, 11, 0.28)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createSmokeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 62);
  g.addColorStop(0, 'rgba(241, 245, 249, 0.98)');
  g.addColorStop(0.55, 'rgba(203, 213, 225, 0.88)');
  g.addColorStop(0.82, 'rgba(148, 163, 184, 0.48)');
  g.addColorStop(1, 'rgba(100, 116, 139, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function createSearchlightTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(248, 252, 255, 0.58)');
  g.addColorStop(0.55, 'rgba(186, 230, 253, 0.28)');
  g.addColorStop(0.85, 'rgba(125, 211, 252, 0.12)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Lightweight 3D manager for Story Mode Enemy Gadgets & Chopper Spotlight:
 * - Oil Slick puddles (iridescent dark slicks that spin out careless pursuers)
 * - Smoke Screen clouds (thick billowing road-level haze dropped by fleeing racers)
 * - Night Chopper Searchlight (zero-cost additive spotlight tracking the primary suspect)
 */
export class EnemyGadgetSystem {
  readonly group = new THREE.Group();
  private readonly oilTex: THREE.CanvasTexture;
  private readonly smokeTex: THREE.CanvasTexture;
  private readonly oilGeo: THREE.PlaneGeometry;
  private readonly smokeGeo: THREE.PlaneGeometry;
  private readonly searchlightMesh: THREE.Mesh;

  private oils: OilSlick[] = [];
  private smokes: SmokeCloud[] = [];
  private currentSmokeHaze = 0;
  private smokeLingerTimer = 0;

  constructor() {
    this.oilTex = createOilTexture();
    this.smokeTex = createSmokeTexture();

    this.oilGeo = new THREE.PlaneGeometry(1, 1);
    this.oilGeo.rotateX(-Math.PI / 2);

    this.smokeGeo = new THREE.PlaneGeometry(1, 1);
    this.smokeGeo.rotateX(-Math.PI / 2);

    const spotGeo = new THREE.PlaneGeometry(18, 18);
    spotGeo.rotateX(-Math.PI / 2);
    this.searchlightMesh = new THREE.Mesh(
      spotGeo,
      new THREE.MeshBasicMaterial({
        map: createSearchlightTexture(),
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.searchlightMesh.visible = false;
    this.group.add(this.searchlightMesh);
  }

  clearAll(): void {
    for (const o of this.oils) {
      this.group.remove(o.mesh);
      o.mat.dispose();
    }
    this.oils = [];
    for (const s of this.smokes) {
      this.group.remove(s.mesh);
      s.mat.dispose();
    }
    this.smokes = [];
    this.currentSmokeHaze = 0;
    this.smokeLingerTimer = 0;
    this.searchlightMesh.visible = false;
  }

  getSmokeHaze(): number {
    return this.currentSmokeHaze;
  }

  spawnOilSlick(x: number, y: number, z: number, radius = 4.6, durationSec = 15): void {
    if (this.oils.length >= 18) {
      const oldest = this.oils.shift()!;
      this.group.remove(oldest.mesh);
      oldest.mat.dispose();
    }
    const mat = new THREE.MeshBasicMaterial({
      map: this.oilTex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.oilGeo, mat);
    mesh.position.set(x, y + 0.09, z);
    mesh.scale.set(radius * 2, 1, radius * 2);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    this.group.add(mesh);

    this.oils.push({
      mesh,
      mat,
      x,
      z,
      radius,
      life: durationSec,
      maxLife: durationSec,
      hitCooldown: 0,
    });
  }

  spawnSmokeCloud(x: number, y: number, z: number, radius = 8.0, durationSec = 9.5): void {
    // Drop 6 dense overlapping billowing puffs forming an opaque road-blocking smoke wall
    for (let i = 0; i < 6; i++) {
      if (this.smokes.length >= 42) {
        const oldest = this.smokes.shift()!;
        this.group.remove(oldest.mesh);
        oldest.mat.dispose();
      }
      const angle = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      const spread = i === 0 ? 0 : 1.6 + Math.random() * 2.6;
      const ox = Math.cos(angle) * spread;
      const oz = Math.sin(angle) * spread;
      const mat = new THREE.MeshBasicMaterial({
        map: this.smokeTex,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      const puffY = y + 1.0 + i * 0.52;
      mesh.position.set(x + ox, puffY, z + oz);
      mesh.scale.set(radius * 1.55, 1, radius * 1.55);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      this.group.add(mesh);

      this.smokes.push({
        mesh,
        mat,
        x: x + ox,
        y: puffY,
        z: z + oz,
        radius,
        life: durationSec - i * 0.28,
        maxLife: durationSec,
      });
    }
  }

  updateSearchlight(
    enabled: boolean,
    targetX: number,
    targetGroundY: number,
    targetZ: number,
    time: number,
  ): void {
    this.searchlightMesh.visible = enabled;
    if (!enabled) return;
    // Slight realistic helicopter tracking wobble
    const wx = Math.sin(time * 2.1) * 1.25;
    const wz = Math.cos(time * 1.7) * 1.25;
    this.searchlightMesh.position.set(targetX + wx, targetGroundY + 0.11, targetZ + wz);
  }

  update(
    dt: number,
    playerPos: { x: number; y: number; z: number },
    playerSpeed: number,
    playerInvulnerable: boolean,
    onPlayerOilHit: () => void,
    smokeImmune = false,
  ): void {
    // 1. Update Oil Slicks & detect player spin-out
    for (let i = this.oils.length - 1; i >= 0; i--) {
      const o = this.oils[i];
      o.life -= dt;
      if (o.hitCooldown > 0) o.hitCooldown -= dt;
      if (o.life <= 0) {
        this.group.remove(o.mesh);
        o.mat.dispose();
        this.oils.splice(i, 1);
        continue;
      }

      if (o.life < 2.2) {
        o.mat.opacity = Math.max(0, (o.life / 2.2) * 0.96);
      }

      if (
        !playerInvulnerable &&
        o.hitCooldown <= 0 &&
        Math.abs(playerSpeed) > 4.5 &&
        Math.abs(playerPos.y - o.mesh.position.y) < 2.4
      ) {
        const dx = playerPos.x - o.x;
        const dz = playerPos.z - o.z;
        if (dx * dx + dz * dz < (o.radius + 1.15) * (o.radius + 1.15)) {
          o.hitCooldown = 2.0;
          onPlayerOilHit();
        }
      }
    }

    // 2. Update Smoke Screen clouds & strong lingering blind-out haze!
    let inSmoke = false;
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const s = this.smokes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.group.remove(s.mesh);
        s.mat.dispose();
        this.smokes.splice(i, 1);
        continue;
      }

      const ageFrac = 1 - s.life / s.maxLife;
      const scale = s.radius * (1.5 + ageFrac * 1.25);
      s.mesh.scale.set(scale, 1, scale);
      s.mesh.position.y = s.y + ageFrac * 2.2;
      s.mesh.rotation.y += dt * 0.32;
      s.mat.opacity = Math.min(0.95, (s.life / Math.min(2.4, s.maxLife)) * 0.95);

      if (!smokeImmune && Math.abs(playerPos.y - s.y) < 4.5) {
        const dx = playerPos.x - s.x;
        const dz = playerPos.z - s.z;
        if (dx * dx + dz * dz < (s.radius + 2.0) * (s.radius + 2.0)) {
          inSmoke = true;
        }
      }
    }

    if (inSmoke) {
      this.smokeLingerTimer = 1.65;
    } else if (this.smokeLingerTimer > 0) {
      this.smokeLingerTimer = Math.max(0, this.smokeLingerTimer - dt);
    }

    const blinded = inSmoke || this.smokeLingerTimer > 0;
    const targetHaze = inSmoke ? 0.92 : this.smokeLingerTimer > 0 ? 0.78 * (this.smokeLingerTimer / 1.65) : 0;
    const rate = blinded ? 9.0 : 1.6;
    this.currentSmokeHaze += (targetHaze - this.currentSmokeHaze) * Math.min(1, rate * dt);
  }
}
