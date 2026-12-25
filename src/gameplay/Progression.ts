import { POLICE_RANKS, getRankForXp, type PoliceRankDef } from '../data/ranks';
import { POLICE_VEHICLES, type VehicleConfig } from '../data/vehicles';

export interface SaveData {
  xp: number;
  credits: number;
  takedowns: number;
  selectedVehicleId: string;
  ownedVehicles: string[];
  missionStars: Record<string, number>;
  claimedChapters: number[];
  ownedSkins: string[];
  equippedSkins: Record<string, string>;
}

const STORAGE_KEY = 'police_chaser_save_v2';

export function getRankProgress(xp: number): {
  current: PoliceRankDef;
  next: PoliceRankDef | null;
  progressRatio: number;
  xpToNext: number;
} {
  const current = getRankForXp(xp);
  const idx = POLICE_RANKS.findIndex((r) => r.rank === current.rank);
  const next = idx >= 0 && idx + 1 < POLICE_RANKS.length ? POLICE_RANKS[idx + 1] : null;
  if (!next) {
    return { current, next: null, progressRatio: 1, xpToNext: 0 };
  }
  const span = Math.max(1, next.minXp - current.minXp);
  const gained = Math.max(0, xp - current.minXp);
  return {
    current,
    next,
    progressRatio: Math.min(1, gained / span),
    xpToNext: Math.max(0, next.minXp - xp),
  };
}

export function isVehicleUnlockedByRank(cfg: VehicleConfig, xp: number): boolean {
  return getRankForXp(xp).rank >= cfg.unlockRank;
}

export function getTotalStars(missionStars: Record<string, number>): number {
  return Object.values(missionStars).reduce((sum, s) => sum + s, 0);
}

export class ProgressionStore {
  private state: SaveData;

  constructor() {
    this.state = this.load();
  }

  private defaultState(): SaveData {
    return {
      xp: 0,
      credits: 200,
      takedowns: 0,
      selectedVehicleId: 'patrol_t1',
      ownedVehicles: ['patrol_t1'],
      missionStars: {},
      claimedChapters: [],
      ownedSkins: [],
      equippedSkins: {},
    };
  }

  private load(): SaveData {
    try {
      if (typeof localStorage === 'undefined') return this.defaultState();
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return this.defaultState();
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      const base = this.defaultState();
      const owned = Array.isArray(parsed.ownedVehicles)
        ? Array.from(new Set(['patrol_t1', ...parsed.ownedVehicles.filter((id) => Boolean(POLICE_VEHICLES[id]))]))
        : base.ownedVehicles;
      const selected =
        parsed.selectedVehicleId && owned.includes(parsed.selectedVehicleId)
          ? parsed.selectedVehicleId
          : 'patrol_t1';

      return {
        xp: typeof parsed.xp === 'number' ? parsed.xp : base.xp,
        credits: typeof parsed.credits === 'number' ? parsed.credits : base.credits,
        takedowns: typeof parsed.takedowns === 'number' ? parsed.takedowns : base.takedowns,
        selectedVehicleId: selected,
        ownedVehicles: owned,
        missionStars: parsed.missionStars ?? {},
        claimedChapters: Array.isArray(parsed.claimedChapters) ? parsed.claimedChapters : [],
        ownedSkins: Array.isArray(parsed.ownedSkins) ? parsed.ownedSkins : [],
        equippedSkins: parsed.equippedSkins ?? {},
      };
    } catch {
      return this.defaultState();
    }
  }

  private save(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      }
    } catch {
      // Ignore storage errors
    }
  }

  getData(): Readonly<SaveData> {
    return this.state;
  }

  getTotalStars(): number {
    return getTotalStars(this.state.missionStars);
  }

  isOwned(vehicleId: string): boolean {
    return this.state.ownedVehicles.includes(vehicleId);
  }

  getSelectedVehicle(): VehicleConfig {
    return POLICE_VEHICLES[this.state.selectedVehicleId] ?? POLICE_VEHICLES.patrol_t1;
  }

  awardRewards(
    xpGain: number,
    creditGain: number,
    takedownDelta = 0,
  ): { rankedUp: boolean; newRank: PoliceRankDef } {
    const prevRank = getRankForXp(this.state.xp).rank;
    this.state.xp += Math.max(0, Math.round(xpGain));
    this.state.credits += Math.max(0, Math.round(creditGain));
    this.state.takedowns += takedownDelta;
    this.save();
    const newRank = getRankForXp(this.state.xp);
    return { rankedUp: newRank.rank > prevRank, newRank };
  }

  recordMissionStars(missionId: string, stars: number): void {
    const prev = this.state.missionStars[missionId] ?? 0;
    if (stars > prev) {
      this.state.missionStars[missionId] = stars;
      this.save();
    }
  }

  claimChapterBonus(chapterId: number, bonusCredits: number): boolean {
    if (this.state.claimedChapters.includes(chapterId)) return false;
    this.state.claimedChapters.push(chapterId);
    this.state.credits += Math.max(0, Math.round(bonusCredits));
    this.save();
    return true;
  }

  buyVehicle(vehicleId: string): boolean {
    const cfg = POLICE_VEHICLES[vehicleId];
    if (!cfg) return false;
    if (this.isOwned(vehicleId)) return true;
    if (!isVehicleUnlockedByRank(cfg, this.state.xp)) return false;
    if (this.state.credits < cfg.price) return false;

    this.state.credits -= cfg.price;
    this.state.ownedVehicles.push(vehicleId);
    this.state.selectedVehicleId = vehicleId;
    this.save();
    return true;
  }

  selectVehicle(vehicleId: string): boolean {
    if (!POLICE_VEHICLES[vehicleId] || !this.isOwned(vehicleId)) return false;
    this.state.selectedVehicleId = vehicleId;
    this.save();
    return true;
  }

  resetProgress(): void {
    this.state = this.defaultState();
    this.save();
  }

  unlockAllVehicles(): void {
    this.state.xp = Math.max(this.state.xp, 8000);
    this.state.credits = Math.max(this.state.credits, 5000);
    this.state.ownedVehicles = Object.keys(POLICE_VEHICLES);
    this.save();
  }

  unlockAllMissions(missionIds: string[]): void {
    for (const id of missionIds) {
      if ((this.state.missionStars[id] ?? 0) < 1) {
        this.state.missionStars[id] = 1;
      }
    }
    this.save();
  }
}
