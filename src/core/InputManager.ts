export interface VehicleInputState {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  drift: boolean;
  boost: boolean;
}

export class InputManager {
  private keys = new Set<string>();
  private justPressed = new Set<string>();
  private touch: VehicleInputState = { throttle: 0, brake: 0, steer: 0, drift: false, boost: false };
  private autoAccelerate = false;

  setTouchControl(partial: Partial<VehicleInputState>): void {
    Object.assign(this.touch, partial);
  }

  setAutoAccelerate(enabled: boolean): void {
    this.autoAccelerate = enabled;
  }

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
      return;
    }
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    if (!this.keys.has(code)) {
      this.justPressed.add(code);
    }
    this.keys.add(code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.justPressed.clear();
    this.touch = { throttle: 0, brake: 0, steer: 0, drift: false, boost: false };
  };

  consumePress(code: string): boolean {
    if (this.justPressed.has(code)) {
      this.justPressed.delete(code);
      return true;
    }
    return false;
  }

  clearFramePresses(): void {
    this.justPressed.clear();
  }

  getVehicleInput(): VehicleInputState {
    let throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    let brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    let steer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;

    let drift = this.keys.has('Space');
    let boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');

    // Gamepad API support (Standard Gamepad mapping)
    const gamepads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = gamepads[0];
    if (gp) {
      const rt = gp.buttons[7]?.value ?? 0;
      const lt = gp.buttons[6]?.value ?? 0;
      if (rt > 0.08) throttle = Math.max(throttle, rt);
      if (lt > 0.08) brake = Math.max(brake, lt);

      const axisX = gp.axes[0] ?? 0;
      if (Math.abs(axisX) > 0.14) {
        steer = Math.max(-1, Math.min(1, -axisX));
      }

      if (gp.buttons[0]?.pressed || gp.buttons[2]?.pressed) drift = true;
      if (gp.buttons[1]?.pressed || gp.buttons[5]?.pressed) boost = true;
    }

    // Merge mobile touch controls (with Auto-Accelerate whenever brake is not held!)
    brake = Math.max(brake, this.touch.brake);
    const autoGas = this.autoAccelerate && brake < 0.05 ? 1 : 0;
    throttle = Math.max(throttle, this.touch.throttle, autoGas);
    if (Math.abs(this.touch.steer) > 0.05) steer = this.touch.steer;
    if (this.touch.drift) drift = true;
    if (this.touch.boost) boost = true;

    return { throttle, brake, steer, drift, boost };
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
