export type VehicleClassId = 'patrol' | 'heavy' | 'muscle' | 'hyper';
export type AbilityId = 'backup_call' | 'juggernaut_ram' | 'spike_strip' | 'emp_pulse';

export interface VehicleConfig {
  id: string;
  name: string;
  classId: VehicleClassId;
  tier: 1 | 2 | 3;
  unlockRank: number;
  price: number; // Credits ($) required to buy once unlocked by Police Rank
  abilityId: AbilityId;
  maxHp: number;
  mass: number;
  maxSpeed: number; // m/s
  acceleration: number; // m/s^2
  brakeForce: number; // m/s^2
  reverseSpeed: number; // m/s
  turnRate: number; // rad/s
  grip: number;
  driftGrip: number;
  driftTurnBoost: number;
  dimensions: { width: number; height: number; length: number };
  colors: {
    primary: number;
    secondary: number;
    accent: number;
  };
}

export interface SuspectConfig {
  id: string;
  name: string;
  maxHp: number;
  mass: number;
  maxSpeed: number;
  acceleration: number;
  turnRate: number;
  grip: number;
  dimensions: { width: number; height: number; length: number };
  colors: {
    primary: number;
    secondary: number;
    accent: number;
  };
  xpReward: number;
}

export const POLICE_VEHICLES: Record<string, VehicleConfig> = {
  // === PATROL CLASS (Signature: Backup Call) ===
  patrol_t1: {
    id: 'patrol_t1',
    name: 'Standard Patrol Sedan',
    classId: 'patrol',
    tier: 1,
    unlockRank: 1,
    price: 0,
    abilityId: 'backup_call',
    maxHp: 120,
    mass: 1.5,
    maxSpeed: 36,
    acceleration: 28,
    brakeForce: 38,
    reverseSpeed: 13,
    turnRate: 2.85,
    grip: 8.5,
    driftGrip: 2.4,
    driftTurnBoost: 1.32,
    dimensions: { width: 2.1, height: 1.35, length: 4.5 },
    colors: { primary: 0x162238, secondary: 0xf4f7fb, accent: 0x2a85ff },
  },
  patrol_t2: {
    id: 'patrol_t2',
    name: 'Tactical Patrol V6',
    classId: 'patrol',
    tier: 2,
    unlockRank: 4,
    price: 750,
    abilityId: 'backup_call',
    maxHp: 145,
    mass: 1.65,
    maxSpeed: 39.5,
    acceleration: 31.5,
    brakeForce: 41,
    reverseSpeed: 14,
    turnRate: 2.95,
    grip: 9.0,
    driftGrip: 2.5,
    driftTurnBoost: 1.35,
    dimensions: { width: 2.14, height: 1.36, length: 4.62 },
    colors: { primary: 0x0f172a, secondary: 0xe2e8f0, accent: 0x38bdf8 },
  },
  patrol_t3: {
    id: 'patrol_t3',
    name: 'Command Interceptor',
    classId: 'patrol',
    tier: 3,
    unlockRank: 6,
    price: 1600,
    abilityId: 'backup_call',
    maxHp: 170,
    mass: 1.8,
    maxSpeed: 43,
    acceleration: 35,
    brakeForce: 45,
    reverseSpeed: 15,
    turnRate: 3.1,
    grip: 9.4,
    driftGrip: 2.5,
    driftTurnBoost: 1.38,
    dimensions: { width: 2.18, height: 1.34, length: 4.72 },
    colors: { primary: 0x090d16, secondary: 0xf8fafc, accent: 0xfacc15 },
  },

  // === HEAVY CLASS (Signature: Juggernaut Ram) ===
  heavy_t1: {
    id: 'heavy_t1',
    name: 'Patrol Enforcer SUV',
    classId: 'heavy',
    tier: 1,
    unlockRank: 2,
    price: 300,
    abilityId: 'juggernaut_ram',
    maxHp: 185,
    mass: 2.4,
    maxSpeed: 32,
    acceleration: 23,
    brakeForce: 33,
    reverseSpeed: 11,
    turnRate: 2.4,
    grip: 7.8,
    driftGrip: 2.9,
    driftTurnBoost: 1.18,
    dimensions: { width: 2.35, height: 1.75, length: 4.9 },
    colors: { primary: 0x1d2430, secondary: 0x3b4859, accent: 0xf59e0b },
  },
  heavy_t2: {
    id: 'heavy_t2',
    name: 'SWAT Armored Bearcat',
    classId: 'heavy',
    tier: 2,
    unlockRank: 5,
    price: 1100,
    abilityId: 'juggernaut_ram',
    maxHp: 230,
    mass: 2.85,
    maxSpeed: 34.5,
    acceleration: 25.5,
    brakeForce: 35,
    reverseSpeed: 12,
    turnRate: 2.45,
    grip: 8.2,
    driftGrip: 3.0,
    driftTurnBoost: 1.2,
    dimensions: { width: 2.45, height: 1.95, length: 5.15 },
    colors: { primary: 0x111827, secondary: 0x1f2937, accent: 0xf97316 },
  },
  heavy_t3: {
    id: 'heavy_t3',
    name: 'Titan Juggernaut',
    classId: 'heavy',
    tier: 3,
    unlockRank: 7,
    price: 2200,
    abilityId: 'juggernaut_ram',
    maxHp: 280,
    mass: 3.3,
    maxSpeed: 37,
    acceleration: 28,
    brakeForce: 38,
    reverseSpeed: 13,
    turnRate: 2.55,
    grip: 8.6,
    driftGrip: 3.1,
    driftTurnBoost: 1.22,
    dimensions: { width: 2.55, height: 2.05, length: 5.35 },
    colors: { primary: 0x0f172a, secondary: 0x475569, accent: 0xfacc15 },
  },

  // === MUSCLE CLASS (Signature: Spike Strip) ===
  muscle_t1: {
    id: 'muscle_t1',
    name: 'V8 Muscle Interceptor',
    classId: 'muscle',
    tier: 1,
    unlockRank: 2,
    price: 350,
    abilityId: 'spike_strip',
    maxHp: 135,
    mass: 1.75,
    maxSpeed: 40,
    acceleration: 33,
    brakeForce: 36,
    reverseSpeed: 14,
    turnRate: 2.75,
    grip: 7.4,
    driftGrip: 2.0,
    driftTurnBoost: 1.4,
    dimensions: { width: 2.18, height: 1.28, length: 4.7 },
    colors: { primary: 0x111827, secondary: 0xe5e7eb, accent: 0xef4444 },
  },
  muscle_t2: {
    id: 'muscle_t2',
    name: 'Twin-Turbo Pursuit GT',
    classId: 'muscle',
    tier: 2,
    unlockRank: 5,
    price: 1200,
    abilityId: 'spike_strip',
    maxHp: 155,
    mass: 1.85,
    maxSpeed: 43,
    acceleration: 36.5,
    brakeForce: 40,
    reverseSpeed: 15,
    turnRate: 2.88,
    grip: 7.9,
    driftGrip: 2.05,
    driftTurnBoost: 1.44,
    dimensions: { width: 2.22, height: 1.26, length: 4.78 },
    colors: { primary: 0x1e1b4b, secondary: 0xf8fafc, accent: 0xf43f5e },
  },
  muscle_t3: {
    id: 'muscle_t3',
    name: 'Apex Street Enforcer',
    classId: 'muscle',
    tier: 3,
    unlockRank: 7,
    price: 2400,
    abilityId: 'spike_strip',
    maxHp: 175,
    mass: 1.95,
    maxSpeed: 46,
    acceleration: 40,
    brakeForce: 44,
    reverseSpeed: 16,
    turnRate: 3.0,
    grip: 8.4,
    driftGrip: 2.1,
    driftTurnBoost: 1.46,
    dimensions: { width: 2.25, height: 1.24, length: 4.82 },
    colors: { primary: 0x18181b, secondary: 0xfef08a, accent: 0xef4444 },
  },

  // === HYPER CLASS (Signature: EMP Pulse) ===
  hyper_t1: {
    id: 'hyper_t1',
    name: 'Sport Coupe Interceptor',
    classId: 'hyper',
    tier: 1,
    unlockRank: 3,
    price: 600,
    abilityId: 'emp_pulse',
    maxHp: 100,
    mass: 1.28,
    maxSpeed: 44.5,
    acceleration: 38.5,
    brakeForce: 45,
    reverseSpeed: 15,
    turnRate: 3.15,
    grip: 9.6,
    driftGrip: 2.6,
    driftTurnBoost: 1.28,
    dimensions: { width: 2.15, height: 1.12, length: 4.55 },
    colors: { primary: 0xf8fafc, secondary: 0x0f172a, accent: 0x38bdf8 },
  },
  hyper_t2: {
    id: 'hyper_t2',
    name: 'Track Carbon Interceptor',
    classId: 'hyper',
    tier: 2,
    unlockRank: 6,
    price: 1750,
    abilityId: 'emp_pulse',
    maxHp: 118,
    mass: 1.38,
    maxSpeed: 48,
    acceleration: 42.5,
    brakeForce: 49,
    reverseSpeed: 16,
    turnRate: 3.3,
    grip: 10.2,
    driftGrip: 2.65,
    driftTurnBoost: 1.32,
    dimensions: { width: 2.18, height: 1.08, length: 4.62 },
    colors: { primary: 0x0f172a, secondary: 0x38bdf8, accent: 0x22d3ee },
  },
  hyper_t3: {
    id: 'hyper_t3',
    name: 'Valkyrie Hyper Prototype',
    classId: 'hyper',
    tier: 3,
    unlockRank: 8,
    price: 3200,
    abilityId: 'emp_pulse',
    maxHp: 135,
    mass: 1.48,
    maxSpeed: 52,
    acceleration: 46,
    brakeForce: 54,
    reverseSpeed: 18,
    turnRate: 3.45,
    grip: 10.8,
    driftGrip: 2.7,
    driftTurnBoost: 1.36,
    dimensions: { width: 2.22, height: 1.05, length: 4.68 },
    colors: { primary: 0xe2e8f0, secondary: 0x0284c7, accent: 0xfacc15 },
  },
};

export const SUSPECT_VEHICLES: Record<string, SuspectConfig> = {
  street_racer: {
    id: 'street_racer',
    name: 'Apex Street Coupe',
    maxHp: 210,
    mass: 1.35,
    maxSpeed: 34.0,
    acceleration: 26.5,
    turnRate: 2.95,
    grip: 8.3,
    dimensions: { width: 2.05, height: 1.24, length: 4.35 },
    colors: { primary: 0xe63946, secondary: 0x1d1d24, accent: 0xffb703 },
    xpReward: 150,
  },
  muscle_bandit: {
    id: 'muscle_bandit',
    name: 'Outlaw Muscle GT',
    maxHp: 270,
    mass: 1.72,
    maxSpeed: 33.2,
    acceleration: 25.5,
    turnRate: 2.65,
    grip: 7.6,
    dimensions: { width: 2.15, height: 1.3, length: 4.65 },
    colors: { primary: 0xf77f00, secondary: 0x1a1a1f, accent: 0xfcbf49 },
    xpReward: 220,
  },
  armored_van: {
    id: 'armored_van',
    name: 'Armored Heist Van',
    maxHp: 380,
    mass: 2.65,
    maxSpeed: 29.5,
    acceleration: 21.0,
    turnRate: 2.2,
    grip: 7.4,
    dimensions: { width: 2.4, height: 2.05, length: 5.3 },
    colors: { primary: 0x334155, secondary: 0x0f172a, accent: 0xf59e0b },
    xpReward: 320,
  },
};
