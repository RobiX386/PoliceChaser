import * as THREE from 'three';

export interface CutsceneShot {
  x: number;
  y?: number;
  z: number;
  distance: number;
  orbitStart: number;
  orbitEnd: number;
  duration: number;
  kicker?: string;
  title?: string;
  subtitle?: string;
}

export interface ActiveCutsceneCard {
  kicker: string;
  title: string;
  subtitle: string;
}

export class HelicopterCamera {
  readonly camera: THREE.PerspectiveCamera;
  private currentFocus = new THREE.Vector3();
  private currentDistance = 42;
  private shakeIntensity = 0;
  private fovPunch = 0;
  private fovPunchTarget = 0;
  private readonly baseFov = 46;
  private takedownCamTimer = 0;
  private takedownCamDuration = 1.35;
  private takedownFocus = new THREE.Vector3();

  // Multi-shot Helicopter Cutscene Director
  private cutsceneShots: CutsceneShot[] = [];
  private cutsceneShotIdx = 0;
  private cutsceneShotElapsed = 0;
  private cutsceneFrom = new THREE.Vector3();
  private cutsceneFromDist = 38;
  private cutsceneOnFinish: (() => void) | null = null;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(46, aspect, 0.5, 480);
    this.camera.position.set(0, 38, -28);
    this.camera.lookAt(0, 0, 0);
  }

  addShake(intensity: number): void {
    this.shakeIntensity = Math.min(1.1, this.shakeIntensity + intensity);
  }

  triggerBoostKick(): void {
    this.fovPunchTarget = 5.5;
    this.addShake(0.18);
  }

  /**
   * Brief dramatic TV-helicopter zoom & orbit swirl focused on an exploding suspect Takedown!
   */
  triggerTakedownCam(targetX: number, targetZ: number): void {
    this.takedownFocus.set(targetX, 0, targetZ);
    this.takedownCamTimer = this.takedownCamDuration;
    this.fovPunchTarget = -5.0;
    this.addShake(0.68);
  }

  /**
   * Starts a smooth multi-shot helicopter cutscene (intro pan, Boss arrival, Wave 2, or Victory orbit).
   */
  playCutscene(shots: CutsceneShot[], onFinish?: () => void): void {
    if (shots.length === 0) {
      onFinish?.();
      return;
    }
    this.cutsceneShots = shots;
    this.cutsceneShotIdx = 0;
    this.cutsceneShotElapsed = 0;
    const first = shots[0];
    this.cutsceneFrom.set(first.x, first.y ?? 0.5, first.z);
    this.cutsceneFromDist = first.distance + 4;
    this.currentFocus.set(first.x, first.y ?? 0.5, first.z);
    this.currentDistance = first.distance;
    this.cutsceneOnFinish = onFinish ?? null;
  }

  isInCutscene(): boolean {
    return this.cutsceneShots.length > 0;
  }

  getActiveCutsceneCard(): ActiveCutsceneCard | null {
    if (this.cutsceneShots.length === 0) return null;
    const shot = this.cutsceneShots[this.cutsceneShotIdx];
    if (!shot) return null;
    return {
      kicker: shot.kicker ?? 'CHOPPER-04 // LIVE FEED',
      title: shot.title ?? '',
      subtitle: shot.subtitle ?? '',
    };
  }

  skipCutscene(): void {
    if (this.cutsceneShots.length === 0) return;
    const last = this.cutsceneShots[this.cutsceneShots.length - 1];
    this.currentFocus.set(last.x, last.y ?? 0.5, last.z);
    this.currentDistance = last.distance;
    this.cutsceneShots = [];
    this.cutsceneShotIdx = 0;
    this.cutsceneShotElapsed = 0;
    const cb = this.cutsceneOnFinish;
    this.cutsceneOnFinish = null;
    this.applyPosition();
    cb?.();
  }

  /**
   * Advances the active cutscene; returns true while cutscene is still running.
   */
  updateCutscene(dt: number): boolean {
    if (this.cutsceneShots.length === 0) return false;
    const shot = this.cutsceneShots[this.cutsceneShotIdx];
    this.cutsceneShotElapsed += dt;
    const rawT = Math.min(1, this.cutsceneShotElapsed / Math.max(0.1, shot.duration));
    // Smooth cubic ease-in-out
    const ease = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;

    const targetY = shot.y ?? 0.5;
    const fx = this.cutsceneFrom.x + (shot.x - this.cutsceneFrom.x) * ease;
    const fy = this.cutsceneFrom.y + (targetY - this.cutsceneFrom.y) * ease;
    const fz = this.cutsceneFrom.z + (shot.z - this.cutsceneFrom.z) * ease;
    const dist = this.cutsceneFromDist + (shot.distance - this.cutsceneFromDist) * ease;
    const orbit = shot.orbitStart + (shot.orbitEnd - shot.orbitStart) * ease;

    this.currentFocus.set(fx, fy, fz);
    this.currentDistance = dist;

    // Dramatic lower cinematic helicopter angle during cutscenes
    const height = fy + dist * 0.68;
    const radius = dist * 0.72;
    this.camera.position.set(
      fx + Math.sin(orbit) * radius,
      height,
      fz - Math.cos(orbit) * radius,
    );
    this.camera.lookAt(fx, fy + 0.6, fz);

    if (this.cutsceneShotElapsed >= shot.duration) {
      this.cutsceneFrom.set(shot.x, targetY, shot.z);
      this.cutsceneFromDist = shot.distance;
      this.cutsceneShotIdx++;
      this.cutsceneShotElapsed = 0;
      if (this.cutsceneShotIdx >= this.cutsceneShots.length) {
        this.cutsceneShots = [];
        const cb = this.cutsceneOnFinish;
        this.cutsceneOnFinish = null;
        cb?.();
        return false;
      }
    }
    return true;
  }

  /**
   * Smooth cinematic 360° automotive showroom orbit around the hero cruiser on the Main Menu.
   * Offsets framing slightly so the cruiser sits cleanly in the open right 62% beside the left menu rail.
   */
  updateMenuShowcase(targetX: number, targetY: number, targetZ: number, time: number): void {
    const orbitAngle = time * 0.24 - 0.55;
    const radius = 8.8;
    const camX = targetX + Math.sin(orbitAngle) * radius;
    const camY = targetY + 2.75 + Math.sin(time * 0.45) * 0.35;
    const camZ = targetZ + Math.cos(orbitAngle) * radius;

    if (Math.abs(this.camera.fov - 40) > 0.05) {
      this.camera.fov = 40;
      this.camera.updateProjectionMatrix();
    }

    // Compute camera-left vector in XZ so shifting lookAt left places the car heroically on the right half!
    const toCarX = targetX - camX;
    const toCarZ = targetZ - camZ;
    const len = Math.hypot(toCarX, toCarZ) || 1;
    const fwdX = toCarX / len;
    const fwdZ = toCarZ / len;
    const camLeftX = fwdZ;
    const camLeftZ = -fwdX;
    const offset = 1.65;

    this.camera.position.set(camX, camY, camZ);
    this.camera.lookAt(targetX + camLeftX * offset, targetY + 0.85, targetZ + camLeftZ * offset);
  }

  snapTo(x: number, z: number): void {
    this.currentFocus.set(x, 0, z);
    this.currentDistance = 42;
    this.applyPosition();
  }

  resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(opts: {
    playerPos: { x: number; z: number };
    playerVel: { x: number; z: number };
    suspectPos?: { x: number; z: number };
    dt: number;
  }): void {
    const { playerPos, playerVel, suspectPos, dt } = opts;
    const speed = Math.hypot(playerVel.x, playerVel.z);

    // Lead smoothly ahead of player velocity (capped so InstaRam burst never yanks camera!)
    const leadDist = Math.min(10, speed * 0.32);
    const invSpeed = speed > 0.01 ? 1 / speed : 0;
    let targetX = playerPos.x + playerVel.x * invSpeed * leadDist;
    let targetZ = playerPos.z + playerVel.z * invSpeed * leadDist;

    // Subtle framing pull toward suspect when within pursuit range
    let suspectZoom = 0;
    if (suspectPos) {
      const dx = suspectPos.x - playerPos.x;
      const dz = suspectPos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 65) {
        const pull = 0.24 * (1 - dist / 85);
        targetX += dx * pull;
        targetZ += dz * pull;
        suspectZoom = Math.min(16, dist * 0.22);
      }
    }

    // Dramatic Takedown Cinematic Cam override (smooth zoom + subtle orbit toward wreck!)
    // Slightly closer framing on ultrawide 20:9 phone screens so the cruiser matches PC hero scale!
    const ultrawideScale = this.camera.aspect > 1.9 ? 0.86 : 1.0;
    let targetDist = (38 + Math.min(18, speed * 0.45) + suspectZoom) * ultrawideScale;
    if (this.takedownCamTimer > 0) {
      this.takedownCamTimer = Math.max(0, this.takedownCamTimer - dt);
      const tdFrac = this.takedownCamTimer / this.takedownCamDuration;
      const weight = Math.sin(tdFrac * Math.PI);
      targetX = targetX + (this.takedownFocus.x - targetX) * (0.72 * weight);
      targetZ = targetZ + (this.takedownFocus.z - targetZ) * (0.72 * weight);
      targetDist -= 13.5 * weight;
    }

    const smooth = 1 - Math.exp(-6.5 * dt);
    this.currentFocus.x += (targetX - this.currentFocus.x) * smooth;
    this.currentFocus.z += (targetZ - this.currentFocus.z) * smooth;

    this.currentDistance += (targetDist - this.currentDistance) * (1 - Math.exp(-4.2 * dt));

    this.shakeIntensity = Math.max(0, this.shakeIntensity - 4.5 * dt);
    this.fovPunchTarget *= Math.exp(-5.5 * dt);
    if (Math.abs(this.fovPunchTarget) < 0.05) this.fovPunchTarget = 0;
    this.fovPunch += (this.fovPunchTarget - this.fovPunch) * Math.min(1, 14 * dt);

    if (Math.abs(this.fovPunch) > 0.03) {
      this.camera.fov = this.baseFov + this.fovPunch;
      this.camera.updateProjectionMatrix();
    } else if (this.camera.fov !== this.baseFov) {
      this.fovPunch = 0;
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    this.applyPosition();
  }

  private applyPosition(): void {
    // Steeper overhead helicopter angle (~64° pitch) so buildings rarely block sightlines
    const height = this.currentDistance * 0.94;
    const backOffset = this.currentDistance * 0.44;
    const orbitSwing =
      this.takedownCamTimer > 0
        ? Math.sin((1 - this.takedownCamTimer / this.takedownCamDuration) * Math.PI) * 7.5
        : 0;

    const s = this.shakeIntensity * this.shakeIntensity;
    const shakeX = (Math.random() - 0.5) * 2 * s * 0.72;
    const shakeY = (Math.random() - 0.5) * 2 * s * 0.42;
    const shakeZ = (Math.random() - 0.5) * 2 * s * 0.72;

    this.camera.position.set(
      this.currentFocus.x + orbitSwing + shakeX,
      height + shakeY,
      this.currentFocus.z - backOffset + shakeZ,
    );
    this.camera.lookAt(this.currentFocus.x, 0.5, this.currentFocus.z);
  }
}
