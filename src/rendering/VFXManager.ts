import * as THREE from 'three';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  floorY: number;
  bounces: boolean;
  scaleStart: THREE.Vector3;
  scaleEnd: THREE.Vector3;
  fadeMat?: THREE.MeshBasicMaterial;
  baseOpacity?: number;
}

interface Shockwave {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  maxRadius: number;
}

export class VFXManager {
  readonly group = new THREE.Group();
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private skidMarks: THREE.Mesh[] = [];
  private skidIndex = 0;
  private readonly maxSkids = 220;
  private skidCooldown = 0;

  private readonly boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly sphereGeo = new THREE.SphereGeometry(0.65, 8, 6);
  private readonly ringGeo = new THREE.RingGeometry(0.74, 1.0, 28);
  private readonly skidGeo = new THREE.PlaneGeometry(0.42, 1.35);
  private readonly skidMat = new THREE.MeshBasicMaterial({
    color: 0x111317,
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
  });

  // Shared pooled materials by color hex so rapid particle bursts never leak GPU materials
  private readonly basicMatCache = new Map<number, THREE.MeshBasicMaterial>();
  private readonly smokeLightMat = new THREE.MeshBasicMaterial({
    color: 0xdbe2ea,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  private readonly smokeDarkMat = new THREE.MeshBasicMaterial({
    color: 0x1e2128,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
  });
  private readonly fireMats = [
    new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.92, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xff8c1a, transparent: true, opacity: 0.88, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.82, depthWrite: false }),
  ];

  constructor() {
    this.skidGeo.rotateX(-Math.PI / 2);
    this.ringGeo.rotateX(-Math.PI / 2);
  }

  private getBasicMat(color: number): THREE.MeshBasicMaterial {
    let mat = this.basicMatCache.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      this.basicMatCache.set(color, mat);
    }
    return mat;
  }

  spawnSparks(x: number, y: number, z: number, count = 14, color = 0xffd166): void {
    const mat = this.getBasicMat(color);
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.boxGeo, mat);
      mesh.position.set(x, y, z);
      this.group.add(mesh);
      const angle = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 14;
      const life = 0.32 + Math.random() * 0.25;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 4 + Math.random() * 8.5, Math.sin(angle) * spd),
        rotVel: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12),
        life,
        maxLife: life,
        gravity: 22,
        floorY: Math.max(0.08, y - 0.8),
        bounces: false,
        scaleStart: new THREE.Vector3(0.24, 0.24, 0.42),
        scaleEnd: new THREE.Vector3(0.04, 0.04, 0.04),
      });
    }
  }

  /**
   * Launches spinning, bouncing automotive metal shards & trim pieces on heavy rams and takedowns!
   */
  spawnDebris(x: number, y: number, z: number, count = 10, bodyColor = 0xdc2626, floorY = 0.12): void {
    const colors = [bodyColor, 0x1e2430, 0x94a3b8, bodyColor];
    for (let i = 0; i < count; i++) {
      const col = colors[i % colors.length];
      const mesh = new THREE.Mesh(this.boxGeo, this.getBasicMat(col));
      mesh.position.set(x + (Math.random() - 0.5) * 0.8, y + Math.random() * 0.5, z + (Math.random() - 0.5) * 0.8);
      mesh.castShadow = true;
      this.group.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const spd = 5 + Math.random() * 13;
      const w = 0.22 + Math.random() * 0.36;
      const h = 0.06 + Math.random() * 0.08;
      const l = 0.28 + Math.random() * 0.46;
      const life = 1.15 + Math.random() * 0.85;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 5.5 + Math.random() * 8.5, Math.sin(angle) * spd),
        rotVel: new THREE.Vector3((Math.random() - 0.5) * 18, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 18),
        life,
        maxLife: life,
        gravity: 25,
        floorY,
        bounces: true,
        scaleStart: new THREE.Vector3(w, h, l),
        scaleEnd: new THREE.Vector3(w * 0.2, h * 0.2, l * 0.2),
      });
    }
  }

  spawnSmoke(x: number, y: number, z: number, count = 4, dark = false): void {
    const mat = dark ? this.smokeDarkMat : this.smokeLightMat;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.sphereGeo, mat);
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.9,
        y + Math.random() * 0.35,
        z + (Math.random() - 0.5) * 0.9,
      );
      this.group.add(mesh);
      const life = 0.55 + Math.random() * 0.42;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 2.5, 2.4 + Math.random() * 2.8, (Math.random() - 0.5) * 2.5),
        rotVel: new THREE.Vector3(0, 0, 0),
        life,
        maxLife: life,
        gravity: -1.8,
        floorY: 0,
        bounces: false,
        scaleStart: new THREE.Vector3(0.45, 0.45, 0.45),
        scaleEnd: new THREE.Vector3(1.85, 1.85, 1.85),
      });
    }
  }

  spawnFire(x: number, y: number, z: number, count = 3): void {
    for (let i = 0; i < count; i++) {
      const mat = this.fireMats[Math.floor(Math.random() * this.fireMats.length)];
      const mesh = new THREE.Mesh(this.sphereGeo, mat);
      mesh.position.set(
        x + (Math.random() - 0.5) * 0.8,
        y + Math.random() * 0.25,
        z + (Math.random() - 0.5) * 0.8,
      );
      this.group.add(mesh);
      const life = 0.25 + Math.random() * 0.22;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3((Math.random() - 0.5) * 2.2, 3.6 + Math.random() * 3.8, (Math.random() - 0.5) * 2.2),
        rotVel: new THREE.Vector3(0, 0, 0),
        life,
        maxLife: life,
        gravity: -3.0,
        floorY: 0,
        bounces: false,
        scaleStart: new THREE.Vector3(0.55, 0.65, 0.55),
        scaleEnd: new THREE.Vector3(0.08, 0.12, 0.08),
      });
    }
  }

  spawnShockwave(x: number, y: number, z: number, color = 0xff9f1c, maxRadius = 11): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.set(x, y + 0.14, z);
    mesh.scale.setScalar(0.8);
    this.group.add(mesh);
    this.shockwaves.push({ mesh, mat, life: 0.45, maxLife: 0.45, maxRadius });
  }

  /**
   * Full stylized Smash Cops Heat Takedown Explosion: fireball + shockwave + flying metal debris + thick black smoke!
   */
  spawnTakedownExplosion(x: number, groundY: number, z: number, bodyColor = 0xef4444): void {
    const y = groundY + 1.0;
    this.spawnShockwave(x, groundY, z, 0xff9f1c, 13.5);
    this.spawnShockwave(x, groundY, z, 0xfff3b0, 7.5);
    this.spawnFire(x, y, z, 18);
    this.spawnSparks(x, y, z, 36, 0xffd166);
    this.spawnSparks(x, y, z, 18, 0xf97316);
    this.spawnDebris(x, y, z, 16, bodyColor, groundY + 0.1);
    this.spawnSmoke(x, y + 0.4, z, 12, true);
  }

  spawnSkidMark(x: number, groundY: number, z: number, yaw: number, halfTrack = 0.82): void {
    if (this.skidCooldown > 0) return;
    this.skidCooldown = 0.028;

    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);

    for (const side of [-1, 1]) {
      const sx = x + rightX * halfTrack * side;
      const sz = z + rightZ * halfTrack * side;

      let mark = this.skidMarks[this.skidIndex];
      if (!mark) {
        mark = new THREE.Mesh(this.skidGeo, this.skidMat);
        this.group.add(mark);
        this.skidMarks[this.skidIndex] = mark;
      }
      mark.position.set(sx, groundY + 0.045, sz);
      mark.rotation.y = yaw;
      this.skidIndex = (this.skidIndex + 1) % this.maxSkids;
    }
  }

  update(dt: number): void {
    if (this.skidCooldown > 0) {
      this.skidCooldown -= dt;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.mesh.position.addScaledVector(p.vel, dt);

      if (p.bounces && p.mesh.position.y < p.floorY) {
        p.mesh.position.y = p.floorY;
        p.vel.y = Math.abs(p.vel.y) * 0.42;
        p.vel.x *= 0.72;
        p.vel.z *= 0.72;
        p.rotVel.multiplyScalar(0.7);
      }

      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      const t = 1 - p.life / p.maxLife;
      p.mesh.scale.set(
        Math.max(0.02, p.scaleStart.x + (p.scaleEnd.x - p.scaleStart.x) * t),
        Math.max(0.02, p.scaleStart.y + (p.scaleEnd.y - p.scaleStart.y) * t),
        Math.max(0.02, p.scaleStart.z + (p.scaleEnd.z - p.scaleStart.z) * t),
      );
      if (p.fadeMat && p.baseOpacity !== undefined) {
        p.fadeMat.opacity = p.baseOpacity * (1 - t);
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      if (sw.life <= 0) {
        this.group.remove(sw.mesh);
        sw.mat.dispose();
        this.shockwaves.splice(i, 1);
        continue;
      }
      const t = 1 - sw.life / sw.maxLife;
      const eased = 1 - (1 - t) * (1 - t);
      sw.mesh.scale.setScalar(0.8 + eased * sw.maxRadius);
      sw.mat.opacity = 0.9 * (1 - t);
    }
  }
}
