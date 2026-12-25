export type LightingPreset = 'sunset' | 'day' | 'night';

export interface GameEvents {
  vehicle_collision: {
    point: { x: number; y: number; z: number };
    intensity: number;
    playerDamage: number;
    suspectDamage: number;
    isPitManeuver: boolean;
    isHeavyHit: boolean;
  };
  prop_destroyed: {
    point: { x: number; y: number; z: number };
    color: number;
  };
  takedown: {
    suspectName: string;
    xpReward: number;
    elapsedSec: number;
  };
  player_wrecked: {
    elapsedSec: number;
  };
  suspect_escaped: {
    elapsedSec: number;
  };
  lighting_changed: {
    preset: LightingPreset;
  };
}

type Listener<T> = (payload: T) => void;

export class EventBus {
  private listeners = new Map<keyof GameEvents, Set<Listener<unknown>>>();

  on<K extends keyof GameEvents>(event: K, listener: Listener<GameEvents[K]>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as Listener<unknown>);
    return () => set?.delete(listener as Listener<unknown>);
  }

  emit<K extends keyof GameEvents>(event: K, payload: GameEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      listener(payload);
    }
  }
}
