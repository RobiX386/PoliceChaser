import * as THREE from 'three';
import { createVehicleVisual, type VehicleVisual } from '../entities/VehicleFactory';
import type { VehicleConfig } from '../data/vehicles';

const CLASS_ACCENT_HEX: Record<string, number> = {
  patrol: 0x2563eb,
  heavy: 0xf59e0b,
  muscle: 0xe11d48,
  hyper: 0x06b6d4,
};

/**
 * Dedicated lightweight 3D automotive photography turntable for the Police Garage.
 * Only renders while the Garage is visible (0% GPU overhead during gameplay!).
 */
export class GarageShowroom3D {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly turntable = new THREE.Group();
  private readonly ringMat: THREE.MeshBasicMaterial;
  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly podiumMat: THREE.MeshStandardMaterial;
  private readonly podiumInnerMat: THREE.MeshStandardMaterial;
  private readonly keyLight: THREE.SpotLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.Fog;

  private activeVisual: VehicleVisual | null = null;
  private currentVehicleId = '';
  private roofDecal?: THREE.Texture;

  private rafId = 0;
  private running = false;
  private elapsed = 0;
  private lastNow = 0;
  private orbitYaw = -0.62;
  private dragging = false;
  private lastPointerX = 0;
  private sirensPreview = true;
  private nightPreview = false;

  constructor(roofDecal?: THREE.Texture) {
    this.roofDecal = roofDecal;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'showroom-canvas';

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.fog = new THREE.Fog(0xd8e0ea, 12, 30);
    this.scene.fog = this.fog;

    this.camera = new THREE.PerspectiveCamera(34, 16 / 10, 0.2, 60);
    this.camera.position.set(0, 2.35, 7.2);
    this.camera.lookAt(0, 0.65, 0);

    // High-key automotive studio 3-point lighting (makes black & dark navy police cars POP!)
    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0x94a3b8, 1.45);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.SpotLight(0xfffdf8, 68, 28, Math.PI / 3.4, 0.5, 1.2);
    this.keyLight.position.set(4.5, 8.6, 5.4);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1024, 1024);
    this.keyLight.shadow.bias = -0.0005;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0xe0f2fe, 1.65);
    this.rimLight.position.set(-5.5, 5.2, -5.5);
    this.scene.add(this.rimLight);

    const warmFill = new THREE.DirectionalLight(0xfff1e0, 0.75);
    warmFill.position.set(5.5, 2.8, -3.5);
    this.scene.add(warmFill);

    // Bright polished concrete studio floor
    this.floorMat = new THREE.MeshStandardMaterial({
      color: 0xcad3de,
      roughness: 0.45,
      metalness: 0.14,
    });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(20, 48), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.18;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Architectural concrete & brushed-steel turntable podium (high contrast against dark tires/paint!)
    this.podiumMat = new THREE.MeshStandardMaterial({
      color: 0x3b4656,
      roughness: 0.35,
      metalness: 0.42,
    });
    const podium = new THREE.Mesh(new THREE.CylinderGeometry(3.48, 3.72, 0.18, 48), this.podiumMat);
    podium.position.y = -0.09;
    podium.receiveShadow = true;
    this.turntable.add(podium);

    this.podiumInnerMat = new THREE.MeshStandardMaterial({
      color: 0xdfe6ee,
      roughness: 0.32,
      metalness: 0.2,
    });
    const podiumInner = new THREE.Mesh(
      new THREE.CylinderGeometry(3.08, 3.08, 0.19, 48),
      this.podiumInnerMat,
    );
    podiumInner.position.y = -0.088;
    podiumInner.receiveShadow = true;
    this.turntable.add(podiumInner);

    this.ringMat = new THREE.MeshBasicMaterial({ color: 0x2563eb });
    const ring = new THREE.Mesh(new THREE.RingGeometry(3.18, 3.3, 64), this.ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.014;
    this.turntable.add(ring);

    this.scene.add(this.turntable);

    // Interactive drag-to-orbit on turntable
    this.canvas.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.lastPointerX = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.orbitYaw += dx * 0.009;
    });
    const endDrag = () => {
      this.dragging = false;
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);
  }

  setRoofDecal(tex?: THREE.Texture): void {
    this.roofDecal = tex;
  }

  setVehicle(cfg: VehicleConfig): void {
    if (this.currentVehicleId === cfg.id && this.activeVisual) return;
    this.currentVehicleId = cfg.id;

    if (this.activeVisual) {
      this.turntable.remove(this.activeVisual.root);
      this.activeVisual = null;
    }

    this.ringMat.color.setHex(CLASS_ACCENT_HEX[cfg.classId] ?? 0x2563eb);

    this.activeVisual = createVehicleVisual({
      ...cfg.dimensions,
      primaryColor: cfg.colors.primary,
      secondaryColor: cfg.colors.secondary,
      accentColor: cfg.colors.accent,
      isPolice: true,
      bodyStyle: cfg.classId,
      showHpBar: false,
      roofDecal: this.roofDecal,
    });
    this.turntable.add(this.activeVisual.root);
    this.orbitYaw = -0.62;
  }

  toggleSirens(): boolean {
    this.sirensPreview = !this.sirensPreview;
    return this.sirensPreview;
  }

  toggleStudioMode(): boolean {
    this.nightPreview = !this.nightPreview;
    if (this.nightPreview) {
      // Steel-blue Precinct Night Bay (still bright enough to read black silhouettes clearly!)
      this.fog.color.setHex(0x1d2a3d);
      this.floorMat.color.setHex(0x28364a);
      this.podiumMat.color.setHex(0x1b2432);
      this.podiumInnerMat.color.setHex(0x364861);
      this.hemiLight.intensity = 0.85;
      this.keyLight.intensity = 34;
      this.rimLight.intensity = 2.1;
    } else {
      // High-key bright concrete/silver automotive studio
      this.fog.color.setHex(0xd8e0ea);
      this.floorMat.color.setHex(0xcad3de);
      this.podiumMat.color.setHex(0x3b4656);
      this.podiumInnerMat.color.setHex(0xdfe6ee);
      this.hemiLight.intensity = 1.45;
      this.keyLight.intensity = 68;
      this.rimLight.intensity = 1.65;
    }
    return this.nightPreview;
  }

  isSirensOn(): boolean {
    return this.sirensPreview;
  }

  isNightStudio(): boolean {
    return this.nightPreview;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastNow = performance.now();
    this.resizeToContainer();
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
  }

  resizeToContainer(): void {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(240, parent.clientWidth);
    const h = Math.max(200, parent.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick = (now: number): void => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this.tick);

    const dt = Math.min(0.05, (now - this.lastNow) / 1000);
    this.lastNow = now;
    this.elapsed += dt;

    if (!this.dragging) {
      this.orbitYaw += dt * 0.36;
    }

    // Keep canvas sharp when window resizes
    const parent = this.canvas.parentElement;
    if (parent) {
      const targetW = Math.max(240, parent.clientWidth);
      const targetH = Math.max(200, parent.clientHeight);
      if (Math.abs(this.canvas.clientWidth - targetW) > 2 || Math.abs(this.canvas.clientHeight - targetH) > 2) {
        this.resizeToContainer();
      }
    }

    this.turntable.rotation.y = this.orbitYaw;

    if (this.activeVisual) {
      this.activeVisual.updateVisuals({
        x: 0,
        y: 0.72,
        z: 0,
        yaw: 0,
        roll: 0,
        pitch: 0,
        steerAngle: Math.sin(this.elapsed * 0.7) * 0.16,
        braking: false,
        boosting: false,
        sirensOn: this.sirensPreview,
        isNight: this.nightPreview,
        time: this.elapsed,
        hpRatio: 1,
      });
    }

    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.stop();
    this.renderer.dispose();
  }
}
