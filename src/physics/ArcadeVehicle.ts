import type RAPIER from '@dimforge/rapier3d-compat';
import { BOOST_CONFIG } from '../data/constants';
import type { VehicleInputState } from '../core/InputManager';

export interface ArcadeVehicleParams {
  maxSpeed: number;
  acceleration: number;
  brakeForce: number;
  reverseSpeed: number;
  turnRate: number;
  grip: number;
  driftGrip: number;
  driftTurnBoost: number;
  mass: number;
}

export class ArcadeVehicle {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly params: ArcadeVehicleParams;

  // Dynamic state
  speed = 0; // signed forward speed (m/s)
  lateralSpeed = 0; // signed sideways slip (m/s)
  isDrifting = false;
  isBoosting = false;
  boostCharge = 100; // start full so player can test instant Ram Boost right away
  boostBurstTimer = 0;
  justTriggeredBoost = false;

  // Parabolic Stunt Jump airborne state
  airHeight = 0;
  verticalVel = 0;
  peakAirHeight = 0;
  isAirborne = false;
  justLandedJump = false;

  // Previous physics step transform for smooth render interpolation (eliminates fixed-timestep jitter)
  private prevX = 0;
  private prevY = 0.7;
  private prevZ = 0;
  private prevYaw = 0;

  // Smooth visual tilt (radians) for stylized body roll & pitch
  visualRoll = 0;
  visualPitch = 0;
  steerAngle = 0;

  private readonly halfHeight: number;

  constructor(body: RAPIER.RigidBody, collider: RAPIER.Collider, params: ArcadeVehicleParams, halfHeight = 0.7) {
    this.body = body;
    this.collider = collider;
    this.params = params;
    this.halfHeight = halfHeight;
    this.capturePreviousTransform();
  }

  capturePreviousTransform(): void {
    const t = this.body.translation();
    this.prevX = t.x;
    this.prevY = t.y;
    this.prevZ = t.z;
    this.prevYaw = this.getYaw();
  }

  getInterpolatedTransform(alpha: number): { x: number; y: number; z: number; yaw: number } {
    const t = this.body.translation();
    const curYaw = this.getYaw();
    let dYaw = curYaw - this.prevYaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    return {
      x: this.prevX + (t.x - this.prevX) * alpha,
      y: this.prevY + (t.y - this.prevY) * alpha,
      z: this.prevZ + (t.z - this.prevZ) * alpha,
      yaw: this.prevYaw + dYaw * alpha,
    };
  }

  getPosition(): { x: number; y: number; z: number } {
    const t = this.body.translation();
    return { x: t.x, y: t.y, z: t.z };
  }

  getYaw(): number {
    const r = this.body.rotation();
    // Extract Y rotation from quaternion (x=0, z=0 since pitch/roll are locked)
    return 2 * Math.atan2(r.y, r.w);
  }

  getForward(): { x: number; z: number } {
    const yaw = this.getYaw();
    return { x: Math.sin(yaw), z: Math.cos(yaw) };
  }

  getRight(): { x: number; z: number } {
    const yaw = this.getYaw();
    return { x: Math.cos(yaw), z: -Math.sin(yaw) };
  }

  getVelocity(): { x: number; z: number } {
    const v = this.body.linvel();
    return { x: v.x, z: v.z };
  }

  addBoostCharge(amount: number): void {
    this.boostCharge = Math.min(BOOST_CONFIG.MAX_CHARGE, Math.max(0, this.boostCharge + amount));
  }

  /**
   * Smoothly damps vehicle speed when plowing through soft foliage, hedges, or breaking light fences.
   */
  applySoftDrag(dragRate: number, dt: number): void {
    const factor = Math.exp(-dragRate * dt);
    const vel = this.body.linvel();
    this.body.setLinvel({ x: vel.x * factor, y: vel.y, z: vel.z * factor }, true);
    this.speed *= factor;
    this.lateralSpeed *= factor;
  }

  /**
   * Launches the vehicle into a smooth parabolic stunt jump!
   */
  launchJump(upwardSpeed: number): void {
    if (this.isAirborne && this.airHeight > 0.6) return;
    this.verticalVel = Math.max(this.verticalVel, upwardSpeed);
    this.isAirborne = true;
    this.peakAirHeight = this.airHeight;
    this.visualPitch = -0.26;
  }

  resetTransform(x: number, z: number, yaw: number, groundY = 0): void {
    this.body.setTranslation({ x, y: groundY + this.halfHeight + 0.05, z }, true);
    const half = yaw * 0.5;
    this.body.setRotation({ x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speed = 0;
    this.lateralSpeed = 0;
    this.isDrifting = false;
    this.isBoosting = false;
    this.boostBurstTimer = 0;
    this.justTriggeredBoost = false;
    this.airHeight = 0;
    this.verticalVel = 0;
    this.peakAirHeight = 0;
    this.isAirborne = false;
    this.justLandedJump = false;
    this.visualRoll = 0;
    this.visualPitch = 0;
    this.capturePreviousTransform();
  }

  isBoostReady(): boolean {
    return this.boostCharge >= BOOST_CONFIG.MAX_CHARGE && this.boostBurstTimer <= 0;
  }

  update(
    input: VehicleInputState,
    dt: number,
    canBoost = true,
    getSurfaceHeight?: (x: number, z: number, currentGroundY?: number) => number,
  ): void {
    const fwd = this.getForward();
    const right = this.getRight();
    const vel = this.body.linvel();

    let forwardSpeed = vel.x * fwd.x + vel.z * fwd.z;
    let rightSpeed = vel.x * right.x + vel.z * right.z;

    this.justTriggeredBoost = false;
    this.justLandedJump = false;

    // Instant-burst Ram Boost (Smash Cops Heat InstaRam feel):
    // 100% of the propulsion happens as an immediate rear-kick impulse on frame 0,
    // then overspeed bleeds back down naturally over a short ramming window.
    if (canBoost) {
      if (this.boostBurstTimer > 0) {
        this.boostBurstTimer = Math.max(0, this.boostBurstTimer - dt);
        this.isBoosting = this.boostBurstTimer > 0;
      } else if (input.boost && this.boostCharge >= BOOST_CONFIG.MAX_CHARGE) {
        this.boostCharge = 0;
        this.boostBurstTimer = BOOST_CONFIG.BURST_DURATION_SEC;
        this.isBoosting = true;
        this.justTriggeredBoost = true;
        // Violent instantaneous forward kick + straighten sideways slide
        forwardSpeed = Math.max(forwardSpeed, 10) + BOOST_CONFIG.BURST_IMPULSE_SPEED;
        rightSpeed *= 0.25;
        this.visualPitch = -0.14;
      } else {
        this.isBoosting = false;
        this.boostCharge = Math.min(
          BOOST_CONFIG.MAX_CHARGE,
          this.boostCharge + BOOST_CONFIG.PASSIVE_REGEN_PER_SEC * dt,
        );
      }
    } else {
      this.isBoosting = false;
      this.boostBurstTimer = 0;
    }

    const burstCap = this.params.maxSpeed * BOOST_CONFIG.BURST_MAX_SPEED_MULT;
    const normalMax = this.params.maxSpeed;
    const accel = this.params.acceleration;

    // Throttle / Brake / Reverse
    let targetPitch = 0;
    if (forwardSpeed > normalMax) {
      // Bleed temporary overspeed from the instant kick smoothly back toward normal top speed
      forwardSpeed += (normalMax - forwardSpeed) * Math.min(1, BOOST_CONFIG.BURST_DECAY_RATE * dt);
      targetPitch = -0.08;
    } else if (input.throttle > 0.01) {
      if (forwardSpeed < -1) {
        forwardSpeed += this.params.brakeForce * input.throttle * dt;
      } else {
        // Taper acceleration slightly near top speed for punchy low-end arcade feel
        const speedRatio = Math.max(0, forwardSpeed / normalMax);
        const curve = 1 - 0.55 * speedRatio * speedRatio;
        forwardSpeed += accel * curve * input.throttle * dt;
        targetPitch = -0.03 * input.throttle;
      }
    } else if (input.brake > 0.01) {
      if (forwardSpeed > 0.8) {
        forwardSpeed -= this.params.brakeForce * input.brake * dt;
        targetPitch = 0.05 * input.brake;
      } else {
        forwardSpeed -= accel * 0.65 * input.brake * dt;
      }
    } else {
      // Gentle natural rolling resistance
      const drag = 5.5 * dt;
      if (Math.abs(forwardSpeed) <= drag) {
        forwardSpeed = 0;
      } else {
        forwardSpeed -= Math.sign(forwardSpeed) * drag;
      }
    }

    // Clamp forward & reverse speed (allow overspeed during/after instant kick)
    const activeCap = this.isBoosting || forwardSpeed > normalMax ? burstCap : normalMax;
    forwardSpeed = Math.max(-this.params.reverseSpeed, Math.min(activeCap, forwardSpeed));

    // Drift detection
    const absSpeed = Math.abs(forwardSpeed);
    this.isDrifting = input.drift && absSpeed > 8 && Math.abs(input.steer) > 0.1;

    if (this.isDrifting && canBoost && !this.isBoosting) {
      this.boostCharge = Math.min(
        BOOST_CONFIG.MAX_CHARGE,
        this.boostCharge + BOOST_CONFIG.DRIFT_CHARGE_PER_SEC * dt,
      );
      // Slight drift drag so drifting feels weighty
      forwardSpeed *= 1 - 0.35 * dt;
    }

    // Steering (speed-sensitive curve, damped in mid-air during stunt jumps)
    const steerFactor = Math.min(1, absSpeed / 5.5);
    const highSpeedDamp = 1 - 0.25 * Math.min(1, absSpeed / this.params.maxSpeed);
    const reverseSign = forwardSpeed >= -0.2 ? 1 : -1;
    const driftTurn = this.isDrifting ? this.params.driftTurnBoost : 1;
    const airSteerScale = this.isAirborne ? 0.18 : 1.0;
    const targetAngVel =
      input.steer * this.params.turnRate * steerFactor * highSpeedDamp * driftTurn * reverseSign * airSteerScale;

    const currentAngVel = this.body.angvel().y;
    const nextAngVel = currentAngVel + (targetAngVel - currentAngVel) * Math.min(1, 14 * dt);
    this.body.setAngvel({ x: 0, y: nextAngVel, z: 0 }, true);

    // Lateral friction (kill sideways slide quickly when gripping, slowly when drifting)
    const activeGrip = this.isAirborne ? 0.4 : this.isDrifting ? this.params.driftGrip : this.params.grip;
    rightSpeed *= Math.exp(-activeGrip * dt);

    // Reconstruct world XZ velocity while smoothly tracking bridge/ramp elevation + parabolic jump airtime!
    const newVx = fwd.x * forwardSpeed + right.x * rightSpeed;
    const newVz = fwd.z * forwardSpeed + right.z * rightSpeed;
    this.body.setLinvel({ x: newVx, y: 0, z: newVz }, true);

    let slopePitch = 0;
    if (this.isAirborne || this.airHeight > 0.005) {
      this.verticalVel -= 26 * dt;
      this.airHeight += this.verticalVel * dt;
      if (this.airHeight > this.peakAirHeight) this.peakAirHeight = this.airHeight;
      slopePitch = Math.max(-0.34, Math.min(0.28, -Math.atan2(this.verticalVel, Math.max(14, absSpeed))));
      if (this.airHeight <= 0) {
        if (this.peakAirHeight >= 1.4) {
          this.justLandedJump = true;
          this.visualPitch = 0.13;
        }
        this.airHeight = 0;
        this.verticalVel = 0;
        this.peakAirHeight = 0;
        this.isAirborne = false;
      }
    }

    if (getSurfaceHeight) {
      const pos = this.body.translation();
      const curGroundY = Math.max(0, pos.y - this.halfHeight - 0.05 - this.airHeight);
      const groundY = getSurfaceHeight(pos.x, pos.z, curGroundY);
      const targetY = groundY + this.halfHeight + 0.05 + this.airHeight;
      const smoothY = this.isAirborne
        ? targetY
        : pos.y + (targetY - pos.y) * Math.min(1, 22 * dt);
      if (Math.abs(smoothY - pos.y) > 0.001) {
        this.body.setTranslation({ x: pos.x, y: smoothY, z: pos.z }, true);
      }
      if (!this.isAirborne) {
        const aheadY = getSurfaceHeight(pos.x + fwd.x * 2.2, pos.z + fwd.z * 2.2, groundY);
        const behindY = getSurfaceHeight(pos.x - fwd.x * 2.2, pos.z - fwd.z * 2.2, groundY);
        slopePitch = -Math.atan2(aheadY - behindY, 4.4);
      }
    }

    this.speed = forwardSpeed;
    this.lateralSpeed = rightSpeed;
    this.steerAngle += (input.steer * 0.45 - this.steerAngle) * Math.min(1, 12 * dt);

    // Visual body roll & pitch (including bridge slope)
    const targetRoll = -input.steer * Math.min(1, absSpeed / 22) * (this.isDrifting ? 0.12 : 0.065);
    this.visualRoll += (targetRoll - this.visualRoll) * Math.min(1, 10 * dt);
    this.visualPitch += (targetPitch + slopePitch - this.visualPitch) * Math.min(1, 10 * dt);
  }
}
