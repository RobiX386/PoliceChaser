import * as THREE from 'three';

export type WeatherQuality = 'low' | 'medium' | 'high';

const MAX_DROPS = 360;
const QUALITY_DROP_COUNTS: Record<WeatherQuality, number> = {
  low: 130,
  medium: 220,
  high: 360,
};

/**
 * Zero-CPU, 1-draw-call GPU Vertex-Shader Rain system.
 * Static geometry is uploaded ONCE; falling & wind-slant animation runs purely on the GPU
 * with zero per-frame Float32Array loops or WebGL buffer uploads — silky smooth on laptops & mobile!
 */
export class WeatherManager {
  readonly group = new THREE.Group();
  private readonly rainLines: THREE.LineSegments;
  private readonly material: THREE.ShaderMaterial;
  private readonly boxW = 72;
  private readonly boxH = 34;
  private readonly boxD = 72;
  private raining = false;
  private time = 0;

  constructor() {
    const vertCount = MAX_DROPS * 2;
    const basePos = new Float32Array(vertCount * 3);
    const speedAttr = new Float32Array(vertCount);
    const tailAttr = new Float32Array(vertCount);

    for (let i = 0; i < MAX_DROPS; i++) {
      const rx = (Math.random() - 0.5) * this.boxW;
      const ry = Math.random() * this.boxH;
      const rz = (Math.random() - 0.5) * this.boxD;
      const spd = 28 + Math.random() * 14;

      // Head vertex (tail = 0) & tail vertex (tail = 1)
      const v0 = i * 2;
      const v1 = v0 + 1;
      basePos[v0 * 3] = rx;
      basePos[v0 * 3 + 1] = ry;
      basePos[v0 * 3 + 2] = rz;
      speedAttr[v0] = spd;
      tailAttr[v0] = 0;

      basePos[v1 * 3] = rx;
      basePos[v1 * 3 + 1] = ry;
      basePos[v1 * 3 + 2] = rz;
      speedAttr[v1] = spd;
      tailAttr[v1] = 1;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    geo.setAttribute('aSpeed', new THREE.BufferAttribute(speedAttr, 1));
    geo.setAttribute('aTail', new THREE.BufferAttribute(tailAttr, 1));
    geo.setDrawRange(0, QUALITY_DROP_COUNTS.medium * 2);

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBoxH: { value: this.boxH },
        uColor: { value: new THREE.Color(0xc4e5ff) },
        uOpacity: { value: 0.36 },
      },
      vertexShader: `
        attribute float aSpeed;
        attribute float aTail;
        uniform float uTime;
        uniform float uBoxH;
        void main() {
          float y = mod(position.y - uTime * aSpeed, uBoxH);
          vec3 p = vec3(position.x, y, position.z);
          p += vec3(-0.24, -1.65, 0.16) * aTail;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        void main() {
          gl_FragColor = vec4(uColor, uOpacity);
        }
      `,
      transparent: true,
      depthWrite: false,
    });

    this.rainLines = new THREE.LineSegments(geo, this.material);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.group.add(this.rainLines);
  }

  setQuality(quality: WeatherQuality): void {
    this.rainLines.geometry.setDrawRange(0, QUALITY_DROP_COUNTS[quality] * 2);
  }

  setRain(enabled: boolean): void {
    this.raining = enabled;
    this.rainLines.visible = enabled;
  }

  isRaining(): boolean {
    return this.raining;
  }

  update(dt: number, focusX: number, focusZ: number): void {
    if (!this.raining) return;
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    this.rainLines.position.set(focusX, 0, focusZ);
  }
}
