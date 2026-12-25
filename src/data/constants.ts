export const FIXED_DT = 1 / 60;
export const MAX_FRAME_DT = 0.05;

export const COLLISION_GROUPS = {
  GROUND: 0x0001,
  BUILDING: 0x0002,
  VEHICLE: 0x0004,
  DESTRUCTIBLE: 0x0008,
} as const;

export const RAMMING_CONFIG = {
  MIN_CLOSING_SPEED: 4.5, // m/s required to deal collision damage
  BASE_DAMAGE_SCALE: 1.55,
  BOOST_DAMAGE_MULTIPLIER: 1.8,
  BOOST_SELF_DAMAGE_REDUCTION: 0.35,
  MAX_SINGLE_HIT_DAMAGE: 58,
  BOOST_MAX_HIT_DAMAGE: 76,
  PIT_ANGLE_MIN_DEG: 35,
  PIT_ANGLE_MAX_DEG: 145,
  PIT_SPIN_IMPULSE: 8.5,
  HEAVY_HIT_THRESHOLD: 18,
  HIT_COOLDOWN_SEC: 0.55,
} as const;

export const BOOST_CONFIG = {
  MAX_CHARGE: 100,
  BURST_DURATION_SEC: 0.48, // short, explosive ramming window after the instant kick
  BURST_IMPULSE_SPEED: 34, // massive instantaneous forward kick (m/s)
  BURST_MAX_SPEED_MULT: 1.95, // allows huge temporary overspeed spike
  BURST_DECAY_RATE: 3.6, // smoothly bleeds overspeed back toward normal maxSpeed
  DRIFT_CHARGE_PER_SEC: 26,
  PROP_SMASH_CHARGE: 12,
  HIT_CHARGE: 15,
  PASSIVE_REGEN_PER_SEC: 7.5,
} as const;

export const CHASE_CONFIG = {
  ESCAPE_DISTANCE: 135, // meters before escape timer ticks
  ESCAPE_TIME_SEC: 12,
  TAKEDOWN_SLOWMO_SEC: 0.85,
  TAKEDOWN_TIME_SCALE: 0.25,
} as const;
