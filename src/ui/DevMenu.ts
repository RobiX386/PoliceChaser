import type { LightingPreset } from '../core/EventBus';
import type { GameMode } from './HUD';

export interface DevMenuState {
  lighting: LightingPreset;
  rain: boolean;
  mode: GameMode;
  debugVisible: boolean;
}

export interface DevMenuActions {
  getState: () => DevMenuState;
  onSetLighting: (preset: LightingPreset) => void;
  onToggleRain: () => void;
  onSetMode: (mode: GameMode) => void;
  onToggleDebug: () => void;
  onRepairFull: () => void;
  onRefillMeters: () => void;
  onGrantCredits: (amount: number) => void;
  onGrantXp: (amount: number) => void;
  onUnlockAllCars: () => void;
  onUnlockAllMissions: () => void;
  onSpawnRoadblock: () => void;
  onTeleport: (label: string, x: number, z: number, yaw?: number) => void;
}

/**
 * Compact, unobtrusive developer toolbox replacing scattered dev hotkeys (N, P, F3, etc.)
 * while keeping fast testing tools 1 click away during development.
 */
export class DevMenu {
  readonly container: HTMLElement;
  private visible = false;
  private readonly actions: DevMenuActions;

  constructor(actions: DevMenuActions) {
    this.actions = actions;
    this.container = document.createElement('div');
    this.container.className = 'dev-drawer hidden';
    this.render();
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.container.classList.toggle('hidden', !v);
    if (v) this.render();
  }

  toggle(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  refresh(): void {
    if (this.visible) this.render();
  }

  private render(): void {
    const st = this.actions.getState();

    this.container.innerHTML = `
      <div class="dev-head">
        <span class="dev-badge">DEV TOOLS</span>
        <button type="button" class="dev-close" id="dev-close-btn">✕</button>
      </div>

      <div class="dev-section">
        <div class="dev-label">TIME OF DAY</div>
        <div class="dev-btn-group">
          <button type="button" class="dev-btn ${st.lighting === 'day' ? 'active' : ''}" data-light="day">DAY</button>
          <button type="button" class="dev-btn ${st.lighting === 'sunset' ? 'active' : ''}" data-light="sunset">SUNSET</button>
          <button type="button" class="dev-btn ${st.lighting === 'night' ? 'active' : ''}" data-light="night">NIGHT</button>
        </div>
        <button type="button" class="dev-btn dev-btn-full ${st.rain ? 'active' : ''}" id="dev-rain-btn">
          WEATHER RAIN: ${st.rain ? 'ON' : 'OFF'}
        </button>
      </div>

      <div class="dev-section">
        <div class="dev-label">SESSION MODE &amp; DEBUG</div>
        <div class="dev-btn-group">
          <button type="button" class="dev-btn ${st.mode === 'pursuit' ? 'active' : ''}" data-mode="pursuit">PURSUIT</button>
          <button type="button" class="dev-btn ${st.mode === 'freeroam' ? 'active' : ''}" data-mode="freeroam">FREE ROAM</button>
        </div>
        <button type="button" class="dev-btn dev-btn-full ${st.debugVisible ? 'active' : ''}" id="dev-debug-btn">
          TELEMETRY OVERLAY: ${st.debugVisible ? 'ON' : 'OFF'}
        </button>
      </div>

      <div class="dev-section">
        <div class="dev-label">SANDBOX &amp; CHEATS</div>
        <div class="dev-btn-grid">
          <button type="button" class="dev-btn" id="dev-repair">FULL REPAIR</button>
          <button type="button" class="dev-btn" id="dev-refill">MAX BOOST / [E]</button>
          <button type="button" class="dev-btn" id="dev-cash">+$1,000</button>
          <button type="button" class="dev-btn" id="dev-xp">+1,000 XP</button>
        </div>
        <button type="button" class="dev-btn dev-btn-full" id="dev-unlock-all">UNLOCK ALL 12 VEHICLES</button>
        <button type="button" class="dev-btn dev-btn-full" id="dev-unlock-missions">UNLOCK ALL 9 MISSIONS</button>
        <button type="button" class="dev-btn dev-btn-full" id="dev-roadblock">SPAWN ROADBLOCK AHEAD</button>
      </div>

      <div class="dev-section">
        <div class="dev-label">TELEPORT TO DISTRICT</div>
        <div class="dev-btn-grid">
          <button type="button" class="dev-btn" data-tp="suburbs">SUBURBS</button>
          <button type="button" class="dev-btn" data-tp="downtown">DOWNTOWN</button>
          <button type="button" class="dev-btn" data-tp="commercial">MIDTOWN MALL</button>
          <button type="button" class="dev-btn" data-tp="port">HARBOR PORT</button>
        </div>
        <button type="button" class="dev-btn dev-btn-full" data-tp="highway">ELEVATED HIGHWAY (5.4M)</button>
      </div>
    `;

    this.container.querySelector('#dev-close-btn')?.addEventListener('click', () => this.setVisible(false));

    this.container.querySelectorAll<HTMLButtonElement>('[data-light]').forEach((b) => {
      b.addEventListener('click', () => {
        this.actions.onSetLighting(b.dataset.light as LightingPreset);
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => {
      b.addEventListener('click', () => {
        this.actions.onSetMode(b.dataset.mode as GameMode);
        this.render();
      });
    });

    this.container.querySelector('#dev-rain-btn')?.addEventListener('click', () => {
      this.actions.onToggleRain();
      this.render();
    });

    this.container.querySelector('#dev-debug-btn')?.addEventListener('click', () => {
      this.actions.onToggleDebug();
      this.render();
    });

    this.container.querySelector('#dev-repair')?.addEventListener('click', () => this.actions.onRepairFull());
    this.container.querySelector('#dev-refill')?.addEventListener('click', () => this.actions.onRefillMeters());
    this.container.querySelector('#dev-cash')?.addEventListener('click', () => this.actions.onGrantCredits(1000));
    this.container.querySelector('#dev-xp')?.addEventListener('click', () => this.actions.onGrantXp(1000));
    this.container.querySelector('#dev-unlock-all')?.addEventListener('click', () => this.actions.onUnlockAllCars());
    this.container.querySelector('#dev-unlock-missions')?.addEventListener('click', () => this.actions.onUnlockAllMissions());
    this.container.querySelector('#dev-roadblock')?.addEventListener('click', () => this.actions.onSpawnRoadblock());

    const spots: Record<string, [string, number, number, number]> = {
      suburbs: ['SUBURBS', -146, -156, 0],
      downtown: ['DOWNTOWN', 96, -120, 0],
      commercial: ['MIDTOWN MALL', 66, 102, 0],
      port: ['HARBOR PORT', -140, 122, 0],
      highway: ['ELEVATED HIGHWAY', -256, -100, 0],
    };
    this.container.querySelectorAll<HTMLButtonElement>('[data-tp]').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.tp;
        if (key && spots[key]) {
          const [label, x, z, yaw] = spots[key];
          this.actions.onTeleport(label, x, z, yaw);
        }
      });
    });
  }
}
