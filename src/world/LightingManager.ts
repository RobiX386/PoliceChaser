import * as THREE from 'three';
import type { LightingPreset } from '../core/EventBus';

export class LightingManager {
  private readonly scene: THREE.Scene;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly emissiveMaterials: THREE.MeshStandardMaterial[];
  private preset: LightingPreset = 'day';

  constructor(scene: THREE.Scene, emissiveMaterials: THREE.MeshStandardMaterial[]) {
    this.scene = scene;
    this.emissiveMaterials = emissiveMaterials;

    this.hemiLight = new THREE.HemisphereLight(0xfff5e4, 0x4b5e4c, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4d6, 2.25);
    this.sunLight.position.set(85, 110, 65);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 360;
    const d = 120;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.045;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.applyPreset('day');
  }

  getPreset(): LightingPreset {
    return this.preset;
  }

  setShadowsEnabled(enabled: boolean): void {
    this.sunLight.castShadow = enabled;
  }

  setShadowMapSize(size: number): void {
    if (this.sunLight.shadow.mapSize.width === size) return;
    this.sunLight.shadow.mapSize.set(size, size);
    if (this.sunLight.shadow.map) {
      this.sunLight.shadow.map.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  cyclePreset(): LightingPreset {
    const order: LightingPreset[] = ['sunset', 'day', 'night'];
    const next = order[(order.indexOf(this.preset) + 1) % order.length];
    this.applyPreset(next);
    return next;
  }

  applyPreset(preset: LightingPreset): void {
    this.preset = preset;
    if (preset === 'sunset') {
      const sky = new THREE.Color(0xd99b7c);
      this.scene.background = sky;
      this.scene.fog = new THREE.Fog(sky, 115, 290);
      this.hemiLight.color.setHex(0xffd7b5);
      this.hemiLight.groundColor.setHex(0x3a405a);
      this.hemiLight.intensity = 0.85;
      this.sunLight.color.setHex(0xffb56b);
      this.sunLight.intensity = 2.0;
      this.setEmissive(0.45);
    } else if (preset === 'day') {
      const sky = new THREE.Color(0x9bd2f7);
      this.scene.background = sky;
      this.scene.fog = new THREE.Fog(sky, 145, 345);
      this.hemiLight.color.setHex(0xedf6ff);
      this.hemiLight.groundColor.setHex(0x52654c);
      this.hemiLight.intensity = 1.05;
      this.sunLight.color.setHex(0xfff5de);
      this.sunLight.intensity = 2.25;
      this.setEmissive(0.08);
    } else {
      // Crisp moonlit midnight palette: unmistakably night, yet roads, curbs & dark cars stay clearly legible!
      const sky = new THREE.Color(0x182745);
      this.scene.background = sky;
      this.scene.fog = new THREE.Fog(sky, 145, 350);
      this.hemiLight.color.setHex(0x6c92d8);
      this.hemiLight.groundColor.setHex(0x2a3954);
      this.hemiLight.intensity = 1.18;
      this.sunLight.color.setHex(0xb0d0ff);
      this.sunLight.intensity = 1.38;
      this.setEmissive(1.95);
    }
  }

  updateFocus(x: number, z: number): void {
    this.sunLight.position.set(x + 70, 105, z + 50);
    this.sunLight.target.position.set(x, 0, z);
    this.sunLight.target.updateMatrixWorld();
  }

  private setEmissive(intensity: number): void {
    for (const mat of this.emissiveMaterials) {
      mat.emissiveIntensity = intensity;
    }
  }
}
