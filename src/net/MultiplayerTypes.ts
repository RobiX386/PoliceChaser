import type { LightingPreset } from '../core/EventBus';

export type LobbyRoleChoice = 'cop' | 'robber' | 'auto';
export type MatchRole = 'cop' | 'robber';

export interface RoomConfig {
  durationSec: 90 | 120 | 180;
  lighting: LightingPreset;
}

export interface RoomPlayerInfo {
  id: string;
  name: string;
  roleChoice: LobbyRoleChoice;
  assignedRole: MatchRole;
  copVehicleId: string;
  robberVehicleId: 'street_racer' | 'muscle_bandit';
  isHost: boolean;
  ready: boolean;
}

export interface ChatNetMessage {
  senderId: string;
  senderName: string;
  role: LobbyRoleChoice;
  text: string;
  ts: number;
}

export interface MatchSpawnAssignment {
  id: string;
  name: string;
  role: MatchRole;
  vehicleId: string;
  x: number;
  z: number;
  yaw: number;
  maxHp: number;
}

export interface PlayerNetState {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  steer: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  boosting: boolean;
  braking: boolean;
  sirensOn: boolean;
  role: MatchRole;
}

export interface CombatHitEvent {
  attackerId: string;
  attackerName: string;
  targetId: string;
  damage: number;
  isPit: boolean;
  isHeavy: boolean;
  impulseX: number;
  impulseZ: number;
  spin: number;
}

export interface GadgetNetEvent {
  senderId: string;
  kind: 'oil_slick' | 'smoke_screen' | 'spike_strip' | 'emp';
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface SessionScoreboard {
  copsWins: number;
  robbersWins: number;
  roundsPlayed: number;
  takedowns: Record<string, { name: string; count: number }>;
}

export function createEmptyScoreboard(): SessionScoreboard {
  return { copsWins: 0, robbersWins: 0, roundsPlayed: 0, takedowns: {} };
}

export interface MatchEndPayload {
  winner: 'cops' | 'robbers';
  reason: string;
  durationSec: number;
  scoreboard: SessionScoreboard;
}

export type NetMessage =
  | {
      type: 'hello';
      name: string;
      roleChoice: LobbyRoleChoice;
      copVehicleId: string;
      robberVehicleId: 'street_racer' | 'muscle_bandit';
    }
  | {
      type: 'update_profile';
      roleChoice?: LobbyRoleChoice;
      copVehicleId?: string;
      robberVehicleId?: 'street_racer' | 'muscle_bandit';
    }
  | {
      type: 'lobby_state';
      roomCode: string;
      config: RoomConfig;
      players: RoomPlayerInfo[];
      status: 'lobby' | 'playing';
      scoreboard: SessionScoreboard;
    }
  | {
      type: 'match_start';
      config: RoomConfig;
      spawns: MatchSpawnAssignment[];
    }
  | {
      type: 'player_state';
      state: PlayerNetState;
    }
  | {
      type: 'combat_hit';
      hit: CombatHitEvent;
    }
  | {
      type: 'gadget_event';
      event: GadgetNetEvent;
    }
  | {
      type: 'match_end';
      result: MatchEndPayload;
    }
  | {
      type: 'return_lobby';
      swapRoles?: boolean;
    }
  | {
      type: 'set_ready';
      ready: boolean;
    }
  | {
      type: 'chat';
      msg: ChatNetMessage;
    }
  | {
      type: 'takedown_event';
      killerId: string;
      killerName: string;
    };

export const MAX_MULTIPLAYER_PLAYERS = 6;

/**
 * Clean, deterministic Cops vs Robbers role assignment + road-verified Downtown/Midtown spawns.
 * Supports 2–6 players and ensures at least 1 Robber and 1 Cop when 2+ players are in the room!
 */
export function buildCopsRobbersSpawns(
  players: RoomPlayerInfo[],
): MatchSpawnAssignment[] {
  const robbers: RoomPlayerInfo[] = [];
  const cops: RoomPlayerInfo[] = [];
  const autos: RoomPlayerInfo[] = [];

  for (const p of players) {
    if (p.roleChoice === 'robber') robbers.push(p);
    else if (p.roleChoice === 'cop') cops.push(p);
    else autos.push(p);
  }

  // Fill balanced roles for 'auto' players (1 Robber in 2-3p, 2 Robbers in 4-5p, 2-3 in 6p)
  const targetRobbers = players.length >= 6 ? 3 : players.length >= 4 ? 2 : 1;
  for (const p of autos) {
    if (robbers.length < targetRobbers) robbers.push(p);
    else cops.push(p);
  }

  // If everyone picked the same role in a 2+ player room, convert the last player so a match can happen!
  if (players.length >= 2) {
    if (robbers.length === 0) {
      robbers.push(cops.pop()!);
    } else if (cops.length === 0) {
      cops.push(robbers.pop()!);
    }
  }

  // 6 verified clear main-road spawn slots around Grand Central Blvd / Downtown Plaza
  const robberSpawns = [
    { x: -14, z: -20, yaw: 0 },
    { x: 62, z: -20, yaw: 0 },
    { x: -14, z: 22, yaw: Math.PI / 2 },
    { x: 88, z: 22, yaw: 0 },
    { x: 24, z: -20, yaw: Math.PI / 2 },
    { x: 62, z: 22, yaw: 0 },
  ];
  const copSpawns = [
    { x: -14, z: -78, yaw: 0 },
    { x: -14, z: -102, yaw: 0 },
    { x: 62, z: -78, yaw: 0 },
    { x: 96, z: -78, yaw: 0 },
    { x: 24, z: -78, yaw: 0 },
    { x: 62, z: -104, yaw: 0 },
  ];

  const out: MatchSpawnAssignment[] = [];
  robbers.forEach((p, idx) => {
    const sp = robberSpawns[idx % robberSpawns.length];
    const maxHp = p.robberVehicleId === 'muscle_bandit' ? 280 : 250;
    out.push({
      id: p.id,
      name: p.name,
      role: 'robber',
      vehicleId: p.robberVehicleId,
      x: sp.x,
      z: sp.z,
      yaw: sp.yaw,
      maxHp,
    });
  });

  cops.forEach((p, idx) => {
    const sp = copSpawns[idx % copSpawns.length];
    out.push({
      id: p.id,
      name: p.name,
      role: 'cop',
      vehicleId: p.copVehicleId,
      x: sp.x,
      z: sp.z,
      yaw: sp.yaw,
      maxHp: 180,
    });
  });

  return out;
}
