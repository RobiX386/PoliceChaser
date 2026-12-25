import { RAMMING_CONFIG } from '../data/constants';

export interface Vec2 {
  x: number;
  z: number;
}

export interface RammingInput {
  attackerPos: Vec2;
  attackerVel: Vec2;
  attackerMass: number;
  attackerBoosting: boolean;
  defenderPos: Vec2;
  defenderVel: Vec2;
  defenderForward: Vec2;
  defenderMass: number;
}

export interface RammingResult {
  defenderDamage: number;
  attackerDamage: number;
  isPitManeuver: boolean;
  isHeavyHit: boolean;
  impactIntensity: number; // 0..1 normalized for VFX/SFX/shake
  closingSpeed: number;
}

export function calculateRammingDamage(input: RammingInput): RammingResult {
  const dx = input.defenderPos.x - input.attackerPos.x;
  const dz = input.defenderPos.z - input.attackerPos.z;
  const dist = Math.hypot(dx, dz) || 1;
  const nx = dx / dist;
  const nz = dz / dist;

  // Relative velocity of attacker into defender along collision normal
  const relVx = input.attackerVel.x - input.defenderVel.x;
  const relVz = input.attackerVel.z - input.defenderVel.z;
  const closingSpeed = relVx * nx + relVz * nz;

  if (closingSpeed < RAMMING_CONFIG.MIN_CLOSING_SPEED) {
    return {
      defenderDamage: 0,
      attackerDamage: 0,
      isPitManeuver: false,
      isHeavyHit: false,
      impactIntensity: 0,
      closingSpeed: Math.max(0, closingSpeed),
    };
  }

  // Angle between collision normal and defender's forward direction
  const defFwdLen = Math.hypot(input.defenderForward.x, input.defenderForward.z) || 1;
  const fx = input.defenderForward.x / defFwdLen;
  const fz = input.defenderForward.z / defFwdLen;
  const dot = Math.max(-1, Math.min(1, nx * fx + nz * fz));
  const angleDeg = (Math.acos(dot) * 180) / Math.PI;

  const isPitManeuver =
    angleDeg >= RAMMING_CONFIG.PIT_ANGLE_MIN_DEG &&
    angleDeg <= RAMMING_CONFIG.PIT_ANGLE_MAX_DEG &&
    closingSpeed >= 7.5;

  const massRatio = input.attackerMass / Math.max(0.5, input.defenderMass);
  const effectiveSpeed = closingSpeed - RAMMING_CONFIG.MIN_CLOSING_SPEED * 0.5;
  let defenderDamage = effectiveSpeed * RAMMING_CONFIG.BASE_DAMAGE_SCALE * Math.sqrt(massRatio);

  if (isPitManeuver) {
    defenderDamage *= 1.18;
  }

  let attackerDamage = effectiveSpeed * RAMMING_CONFIG.BASE_DAMAGE_SCALE * 0.34 / Math.sqrt(massRatio);

  if (input.attackerBoosting) {
    defenderDamage *= RAMMING_CONFIG.BOOST_DAMAGE_MULTIPLIER;
    attackerDamage *= RAMMING_CONFIG.BOOST_SELF_DAMAGE_REDUCTION;
  }

  const hitCap = input.attackerBoosting
    ? RAMMING_CONFIG.BOOST_MAX_HIT_DAMAGE
    : RAMMING_CONFIG.MAX_SINGLE_HIT_DAMAGE;
  defenderDamage = Math.min(hitCap, defenderDamage);

  defenderDamage = Math.round(defenderDamage * 10) / 10;
  attackerDamage = Math.round(attackerDamage * 10) / 10;

  const isHeavyHit = defenderDamage >= RAMMING_CONFIG.HEAVY_HIT_THRESHOLD;
  const impactIntensity = Math.min(1, closingSpeed / 26);

  return {
    defenderDamage,
    attackerDamage,
    isPitManeuver,
    isHeavyHit,
    impactIntensity,
    closingSpeed,
  };
}
