import type { LightingPreset } from '../core/EventBus';
import type { DistrictId } from '../world/map/CityBlueprint';
import type { Minimap } from './Minimap';
import type { FullMap } from './FullMap';
import type { MissionMenu } from './MissionMenu';
import type { GarageMenu } from './GarageMenu';
import type { MainMenu } from './MainMenu';
import type { PauseMenu } from './PauseMenu';
import type { SettingsMenu } from './SettingsMenu';
import type { DevMenu } from './DevMenu';
import type { MultiplayerLobby } from './MultiplayerLobby';
import type { InputManager } from '../core/InputManager';

export type GameMode = 'pursuit' | 'freeroam' | 'multiplayer';

export interface OffscreenTargetIndicator {
  visible: boolean;
  /** Screen X in pixels */
  x: number;
  /** Screen Y in pixels */
  y: number;
  /** Angle in radians (0 = pointing right, +PI/2 = pointing down) */
  angleRad: number;
  distanceM: number;
}

export interface HudSnapshot {
  mode: GameMode;
  missionLabel: string;
  district: DistrictId;
  elapsedSec: number;
  timeLimitSec: number;
  playerHp: number;
  playerMaxHp: number;
  vehicleName: string;
  suspectName: string;
  suspectHp: number;
  suspectMaxHp: number;
  suspectsRemaining: number;
  suspectsTotal: number;
  boostCharge: number;
  boostReady: boolean;
  boostActive: boolean;
  abilityRatio: number;
  abilityReady: boolean;
  abilityLabel: string;
  speedKmh: number;
  distanceToSuspect: number;
  extractionStatus?: string;
  bonusLabel?: string;
  bonusCompleted?: boolean;
  suspectArmored?: boolean;
  smokeHaze?: number;
  offscreenTarget?: OffscreenTargetIndicator;
  escapeProgress: number;
  sirensOn: boolean;
  isMuted: boolean;
  musicEnabled: boolean;
  lightingPreset: LightingPreset;
  xp: number;
  credits: number;
  rankTitle: string;
  takedownCount: number;
  fps: number;
  debugVisible: boolean;
  debugLines: string[];
}

const DISTRICT_LABELS: Record<DistrictId, string> = {
  suburbs: 'SUBURBS',
  downtown: 'DOWNTOWN',
  industrial: 'INDUSTRIAL / PORT',
  commercial: 'COMMERCIAL',
  highway: 'PERIMETER HIGHWAY',
};

function formatBroadcastTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const mins = Math.floor(clamped / 60);
  const wholeSec = Math.floor(clamped % 60);
  const hundredths = Math.floor((clamped % 1) * 100);
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export class HUD {
  private readonly root: HTMLElement;
  private readonly suspectPanelEl: HTMLElement;
  private readonly suspectLabelEl: HTMLElement;
  private readonly suspectNameEl: HTMLElement;
  private readonly suspectArmorTagEl: HTMLElement;
  private readonly suspectHpFill: HTMLElement;
  private readonly suspectDistEl: HTMLElement;
  private readonly escapeWarningEl: HTMLElement;
  private readonly extractionPillEl: HTMLElement;
  private readonly radioCommEl: HTMLElement;
  private readonly radioCallsignEl: HTMLElement;
  private readonly radioTextEl: HTMLElement;
  private readonly cutsceneOverlayEl: HTMLElement;
  private readonly cutsceneKickerEl: HTMLElement;
  private readonly cutsceneTitleEl: HTMLElement;
  private readonly cutsceneSubEl: HTMLElement;
  private readonly smokeHazeEl: HTMLElement;
  private readonly playerHpFill: HTMLElement;
  private readonly boostFill: HTMLElement;
  private readonly boostLabelEl: HTMLElement;
  private readonly abilityFill: HTMLElement;
  private readonly abilityLabelEl: HTMLElement;
  private readonly vehicleTagEl: HTMLElement;
  private readonly speedValEl: HTMLElement;
  private readonly rankBadgeEl: HTMLElement;
  private readonly statusPillsEl: HTMLElement;
  private readonly districtBadgeEl: HTMLElement;
  private readonly liveBadgeEl: HTMLElement;
  private readonly liveTimerEl: HTMLElement;
  private readonly bannerEl: HTMLElement;
  private readonly offscreenEl: HTMLElement;
  private readonly offscreenArrowEl: HTMLElement;
  private readonly offscreenDistEl: HTMLElement;
  private readonly takedownFlashEl: HTMLElement;
  private readonly takedownTitleEl: HTMLElement;
  private readonly takedownSubEl: HTMLElement;
  private readonly debugEl: HTMLElement;
  private readonly modalEl: HTMLElement;
  private readonly modalTitleEl: HTMLElement;
  private readonly modalStarsEl: HTMLElement;
  private readonly modalBodyEl: HTMLElement;
  private readonly modalMissionsBtnEl: HTMLButtonElement;
  private readonly modalRestartBtnEl: HTMLButtonElement;
  private readonly modalNextBtnEl: HTMLButtonElement;
  private readonly touchBoostBtnEl: HTMLButtonElement;
  private readonly touchAbilityBtnEl: HTMLButtonElement;
  private readonly touchAbilityLblEl: HTMLElement;
  private readonly mpChatFeedEl: HTMLElement;
  private readonly mpQuickToggleBtnEl: HTMLButtonElement;
  private readonly mpQuickBarEl: HTMLElement;

  private bannerTimer = 0;
  private takedownFlashTimer = 0;
  private radioCommTimer = 0;
  private mpChatEntries: Array<{ el: HTMLElement; life: number }> = [];

  constructor(
    root: HTMLElement,
    minimap: Minimap,
    fullMap: FullMap,
    missionMenu: MissionMenu,
    garageMenu: GarageMenu,
    mainMenu: MainMenu,
    pauseMenu: PauseMenu,
    settingsMenu: SettingsMenu,
    multiplayerLobby: MultiplayerLobby,
    devMenu: DevMenu,
    input: InputManager,
    onRestart: () => void,
    onToggleMap: () => void,
    onToggleMissions: () => void,
    onOpenMenu: () => void,
    onTriggerAbility: () => void,
    onNextMission?: () => void,
    onSkipCutscene?: () => void,
    onSendQuickChat?: (text: string) => void,
  ) {
    this.root = root;
    this.root.innerHTML = `
      <div class="hud-top-left">
        <div class="rank-badge" id="hud-rank">Lv.1 Rookie · 0 XP</div>
        <div class="top-left-row">
          <span class="district-pill" id="hud-district">SUBURBS</span>
          <span class="status-pills" id="hud-status">SIREN: ON · DAY</span>
        </div>
        <div class="radio-comm hidden" id="hud-radio-comm">
          <div class="radio-comm-head">
            <span class="radio-eq" aria-hidden="true"><i></i><i></i><i></i></span>
            <span id="hud-radio-callsign">DISPATCH</span>
          </div>
          <div class="radio-comm-text" id="hud-radio-text"></div>
        </div>
        <div class="mp-chat-feed hidden" id="hud-mp-chat-feed"></div>
      </div>

      <div class="hud-top-center">
        <div class="suspect-panel" id="hud-suspect-panel">
          <div class="suspect-header">
            <span class="suspect-label" id="hud-suspect-label">SUSPECT</span>
            <span class="suspect-name" id="hud-suspect-name">Apex Street Coupe</span>
            <span class="suspect-armor-tag hidden" id="hud-suspect-armor">ARMORED</span>
            <span class="suspect-dist" id="hud-suspect-dist">0 m</span>
          </div>
          <div class="bar-track suspect-track">
            <div class="bar-fill suspect-fill" id="hud-suspect-hp"></div>
          </div>
          <div class="extraction-pill hidden" id="hud-extraction-pill"></div>
          <div class="escape-warning hidden" id="hud-escape-warn">SUSPECT ESCAPING!</div>
        </div>
      </div>

      <div class="hud-top-right">
        <div class="broadcast-box">
          <div class="live-tag" id="hud-live-tag">LIVE</div>
          <div class="live-timer" id="hud-live-timer">00:00.00</div>
        </div>
        <div class="top-right-actions">
          <button type="button" class="pill-btn hidden" id="hud-mp-chat-btn" title="Quick Chat">CHAT</button>
          <button type="button" class="pill-btn pill-mobile-only" id="hud-fs-btn" title="Fullscreen">⛶</button>
          <button type="button" class="pill-btn" id="hud-map-btn">MAP <kbd>M</kbd></button>
          <button type="button" class="pill-btn pill-highlight" id="hud-menu-btn">PAUSE <kbd>ESC</kbd></button>
        </div>
        <div class="mp-quick-bar hidden" id="hud-mp-quick-bar">
          <button type="button" class="mp-quick-chip" data-igchat="HELP!">HELP!</button>
          <button type="button" class="mp-quick-chip" data-igchat="PRINDEL!">PRINDEL!</button>
          <button type="button" class="mp-quick-chip" data-igchat="SCAP!">SCAP!</button>
          <button type="button" class="mp-quick-chip" data-igchat="GG!">GG!</button>
        </div>
      </div>

      <div class="hud-banner hidden" id="hud-banner"></div>

      <div class="offscreen-indicator hidden" id="hud-offscreen">
        <div class="offscreen-arrow" id="hud-offscreen-arrow">➤</div>
        <span class="offscreen-dist" id="hud-offscreen-dist">0m</span>
      </div>

      <div class="takedown-flash hidden" id="hud-takedown-flash">
        <div class="takedown-flash-card">
          <div class="takedown-live-pill">LIVE · CHOPPER CAM</div>
          <div class="takedown-flash-title" id="hud-takedown-title">SUSPECT WRECKED!</div>
          <div class="takedown-flash-sub" id="hud-takedown-sub">TAKEDOWN CONFIRMED</div>
        </div>
      </div>

      <div class="hud-bottom-left" id="hud-minimap-slot"></div>

      <div class="hud-bottom-center">
        <div class="controls-hint">
          <span><b>WASD</b> Drive</span>
          <span><b>SPACE</b> Drift</span>
          <span><b>SHIFT</b> InstaRam</span>
          <span><b>E</b> Ability</span>
          <span><b>F</b> Siren</span>
          <span><b>M</b> Map</span>
          <span><b>ESC</b> Menu</span>
        </div>
      </div>

      <div class="hud-bottom-right">
        <div class="speedo-header">
          <span class="vehicle-tag" id="hud-vehicle-tag">Standard Patrol Sedan</span>
          <div class="speedo">
            <span class="speed-val" id="hud-speed">0</span>
            <span class="speed-unit">KM/H</span>
          </div>
        </div>
        <div class="gauge-group">
          <div class="gauge-row">
            <span class="gauge-label">ARMOR</span>
            <div class="bar-track"><div class="bar-fill armor-fill" id="hud-player-hp"></div></div>
          </div>
          <div class="gauge-row">
            <span class="gauge-label" id="hud-boost-label">INSTARAM</span>
            <div class="bar-track"><div class="bar-fill boost-fill" id="hud-boost"></div></div>
          </div>
          <div class="gauge-row">
            <span class="gauge-label" id="hud-ability-label">ABILITY [E]</span>
            <div class="bar-track"><div class="bar-fill ability-fill" id="hud-ability"></div></div>
          </div>
        </div>
      </div>

      <div class="touch-controls" id="hud-touch">
        <div class="touch-left">
          <button type="button" class="touch-btn touch-steer-btn" id="touch-left" aria-label="Steer Left">◀</button>
          <button type="button" class="touch-btn touch-steer-btn" id="touch-right" aria-label="Steer Right">▶</button>
        </div>
        <div class="touch-right-stack">
          <div class="touch-row-top">
            <button type="button" class="touch-btn touch-ability" id="touch-ability" aria-label="Ability">
              <span id="touch-ability-lbl">ABILITY</span>
            </button>
            <button type="button" class="touch-btn touch-drift" id="touch-drift" aria-label="Drift">DRIFT</button>
          </div>
          <div class="touch-row-bot">
            <button type="button" class="touch-btn touch-brake" id="touch-brake" aria-label="Brake">BRK</button>
            <button type="button" class="touch-btn touch-boost" id="touch-boost" aria-label="InstaRam">RAM</button>
          </div>
        </div>
      </div>

      <div class="rotate-hint" id="hud-rotate-hint">
        <span>📱 Întoarce telefonul pe orizontală (Landscape) pentru control optim</span>
        <button type="button" class="rotate-hint-close" id="hud-rotate-close" aria-label="Close">✕</button>
      </div>

      <div class="smoke-haze-overlay" id="hud-smoke-haze"></div>

      <div class="cinematic-overlay hidden" id="hud-cutscene">
        <div class="cinematic-bar-top"></div>
        <div class="cinematic-bar-bottom">
          <div class="cinematic-card">
            <span class="cinematic-kicker" id="hud-cutscene-kicker">CHOPPER-04 // LIVE</span>
            <h2 class="cinematic-title" id="hud-cutscene-title">SUBURBS SHAKEDOWN</h2>
            <p class="cinematic-sub" id="hud-cutscene-sub"></p>
          </div>
          <button type="button" class="cinematic-skip-btn" id="hud-cutscene-skip">SKIP [SPACE]</button>
        </div>
      </div>

      <pre class="debug-overlay hidden" id="hud-debug"></pre>

      <div class="end-modal hidden" id="hud-modal">
        <div class="end-card">
          <h2 id="hud-modal-title">TAKEDOWN!</h2>
          <div class="modal-stars hidden" id="hud-modal-stars">★★★</div>
          <p id="hud-modal-body"></p>
          <div class="modal-btn-row">
            <button type="button" class="btn-secondary" id="hud-modal-missions-btn">Missions</button>
            <button type="button" class="btn-secondary" id="hud-restart-btn">Replay (R)</button>
            <button type="button" class="btn-primary hidden" id="hud-next-mission-btn">Next ▸</button>
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#hud-minimap-slot')!.appendChild(minimap.canvas);
    this.root.appendChild(fullMap.container);
    this.root.appendChild(missionMenu.container);
    this.root.appendChild(garageMenu.container);
    this.root.appendChild(settingsMenu.container);
    this.root.appendChild(multiplayerLobby.container);
    this.root.appendChild(pauseMenu.container);
    this.root.appendChild(mainMenu.container);
    this.root.appendChild(devMenu.container);

    this.suspectPanelEl = this.root.querySelector('#hud-suspect-panel')!;
    this.suspectLabelEl = this.root.querySelector('#hud-suspect-label')!;
    this.suspectNameEl = this.root.querySelector('#hud-suspect-name')!;
    this.suspectArmorTagEl = this.root.querySelector('#hud-suspect-armor')!;
    this.suspectHpFill = this.root.querySelector('#hud-suspect-hp')!;
    this.suspectDistEl = this.root.querySelector('#hud-suspect-dist')!;
    this.escapeWarningEl = this.root.querySelector('#hud-escape-warn')!;
    this.extractionPillEl = this.root.querySelector('#hud-extraction-pill')!;
    this.radioCommEl = this.root.querySelector('#hud-radio-comm')!;
    this.radioCallsignEl = this.root.querySelector('#hud-radio-callsign')!;
    this.radioTextEl = this.root.querySelector('#hud-radio-text')!;
    this.cutsceneOverlayEl = this.root.querySelector('#hud-cutscene')!;
    this.cutsceneKickerEl = this.root.querySelector('#hud-cutscene-kicker')!;
    this.cutsceneTitleEl = this.root.querySelector('#hud-cutscene-title')!;
    this.cutsceneSubEl = this.root.querySelector('#hud-cutscene-sub')!;
    this.smokeHazeEl = this.root.querySelector('#hud-smoke-haze')!;
    this.playerHpFill = this.root.querySelector('#hud-player-hp')!;
    this.boostFill = this.root.querySelector('#hud-boost')!;
    this.boostLabelEl = this.root.querySelector('#hud-boost-label')!;
    this.abilityFill = this.root.querySelector('#hud-ability')!;
    this.abilityLabelEl = this.root.querySelector('#hud-ability-label')!;
    this.vehicleTagEl = this.root.querySelector('#hud-vehicle-tag')!;
    this.speedValEl = this.root.querySelector('#hud-speed')!;
    this.rankBadgeEl = this.root.querySelector('#hud-rank')!;
    this.statusPillsEl = this.root.querySelector('#hud-status')!;
    this.districtBadgeEl = this.root.querySelector('#hud-district')!;
    this.liveBadgeEl = this.root.querySelector('#hud-live-tag')!;
    this.liveTimerEl = this.root.querySelector('#hud-live-timer')!;
    this.bannerEl = this.root.querySelector('#hud-banner')!;
    this.offscreenEl = this.root.querySelector('#hud-offscreen')!;
    this.offscreenArrowEl = this.root.querySelector('#hud-offscreen-arrow')!;
    this.offscreenDistEl = this.root.querySelector('#hud-offscreen-dist')!;
    this.takedownFlashEl = this.root.querySelector('#hud-takedown-flash')!;
    this.takedownTitleEl = this.root.querySelector('#hud-takedown-title')!;
    this.takedownSubEl = this.root.querySelector('#hud-takedown-sub')!;
    this.debugEl = this.root.querySelector('#hud-debug')!;
    this.modalEl = this.root.querySelector('#hud-modal')!;
    this.modalTitleEl = this.root.querySelector('#hud-modal-title')!;
    this.modalStarsEl = this.root.querySelector('#hud-modal-stars')!;
    this.modalBodyEl = this.root.querySelector('#hud-modal-body')!;
    this.modalMissionsBtnEl = this.root.querySelector('#hud-modal-missions-btn')!;
    this.modalRestartBtnEl = this.root.querySelector('#hud-restart-btn')!;
    this.modalNextBtnEl = this.root.querySelector('#hud-next-mission-btn')!;
    this.touchBoostBtnEl = this.root.querySelector('#touch-boost')!;
    this.touchAbilityBtnEl = this.root.querySelector('#touch-ability')!;
    this.touchAbilityLblEl = this.root.querySelector('#touch-ability-lbl')!;
    this.mpChatFeedEl = this.root.querySelector('#hud-mp-chat-feed')!;
    this.mpQuickToggleBtnEl = this.root.querySelector('#hud-mp-chat-btn')!;
    this.mpQuickBarEl = this.root.querySelector('#hud-mp-quick-bar')!;

    this.mpQuickToggleBtnEl.addEventListener('click', () => {
      this.mpQuickBarEl.classList.toggle('hidden');
    });
    this.radioCommEl.addEventListener('click', () => {
      this.radioCommEl.classList.add('hidden');
      this.radioCommTimer = 0;
    });
    this.mpQuickBarEl.querySelectorAll<HTMLButtonElement>('[data-igchat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.dataset.igchat;
        this.mpQuickBarEl.classList.add('hidden');
        if (text) onSendQuickChat?.(text);
      });
    });

    this.modalRestartBtnEl.addEventListener('click', onRestart);
    this.root.querySelector('#hud-cutscene-skip')!.addEventListener('click', () => onSkipCutscene?.());
    this.cutsceneOverlayEl.addEventListener('pointerdown', () => onSkipCutscene?.());
    this.modalNextBtnEl.addEventListener('click', () => {
      this.hideEndModal();
      onNextMission?.();
    });
    this.modalMissionsBtnEl.addEventListener('click', () => {
      this.hideEndModal();
      onToggleMissions();
    });
    this.root.querySelector('#hud-map-btn')!.addEventListener('click', onToggleMap);
    this.root.querySelector('#hud-menu-btn')!.addEventListener('click', onOpenMenu);
    this.root.querySelector('#hud-rotate-close')?.addEventListener('click', () => {
      this.root.querySelector('#hud-rotate-hint')?.classList.add('dismissed');
    });
    this.root.querySelector('#hud-fs-btn')?.addEventListener('click', () => {
      const doc = document as Document & { webkitExitFullscreen?: () => void };
      const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
      try {
        if (!document.fullscreenElement) {
          const req = el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.();
          void Promise.resolve(req).then(() => {
            const orient = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
            void orient?.lock?.('landscape')?.catch(() => {});
          });
        } else {
          void document.exitFullscreen?.();
          doc.webkitExitFullscreen?.();
        }
      } catch {
        // ignore on browsers without Fullscreen API
      }
    });

    // Enable Auto-Accelerate automatically on touch devices (phones & tablets)
    if (window.matchMedia('(pointer: coarse)').matches) {
      input.setAutoAccelerate(true);
    }

    const bindHold = (selector: string, onStart: () => void, onEnd: () => void) => {
      const el = this.root.querySelector<HTMLElement>(selector);
      if (!el) return;
      const activeIds = new Set<number>();
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        activeIds.add(e.pointerId);
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        el.classList.add('pressed');
        onStart();
      });
      const finish = (e: PointerEvent) => {
        activeIds.delete(e.pointerId);
        if (activeIds.size === 0) {
          el.classList.remove('pressed');
          onEnd();
        }
      };
      el.addEventListener('pointerup', finish);
      el.addEventListener('pointercancel', finish);
    };

    // Two clean independent Left / Right steer buttons (no slider!)
    let steerLeftHeld = false;
    let steerRightHeld = false;
    const syncSteer = () => {
      const steer = (steerLeftHeld ? 1 : 0) + (steerRightHeld ? -1 : 0);
      input.setTouchControl({ steer });
    };
    bindHold(
      '#touch-left',
      () => {
        steerLeftHeld = true;
        syncSteer();
      },
      () => {
        steerLeftHeld = false;
        syncSteer();
      },
    );
    bindHold(
      '#touch-right',
      () => {
        steerRightHeld = true;
        syncSteer();
      },
      () => {
        steerRightHeld = false;
        syncSteer();
      },
    );

    bindHold('#touch-brake', () => input.setTouchControl({ brake: 1 }), () => input.setTouchControl({ brake: 0 }));
    bindHold('#touch-drift', () => input.setTouchControl({ drift: true }), () => input.setTouchControl({ drift: false }));
    bindHold('#touch-boost', () => input.setTouchControl({ boost: true }), () => input.setTouchControl({ boost: false }));
    this.touchAbilityBtnEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.touchAbilityBtnEl.classList.add('pressed');
      onTriggerAbility();
      setTimeout(() => this.touchAbilityBtnEl.classList.remove('pressed'), 160);
    });
  }

  showBanner(text: string, variant: 'info' | 'hit' | 'success' = 'hit', duration = 1.3): void {
    this.bannerEl.textContent = text;
    this.bannerEl.className = `hud-banner banner-${variant}`;
    this.bannerTimer = duration;
  }

  showTakedownFlash(title = 'SUSPECT WRECKED!', subtitle = 'TAKEDOWN CONFIRMED', duration = 1.35): void {
    this.takedownTitleEl.textContent = title;
    this.takedownSubEl.textContent = subtitle;
    this.takedownFlashEl.classList.remove('hidden');
    this.takedownFlashTimer = duration;
  }

  showRadioComm(callsign: string, text: string, duration = 5.2): void {
    this.radioCallsignEl.textContent = callsign;
    this.radioTextEl.textContent = text;
    this.radioCommEl.classList.remove('hidden');
    const isCoarse = window.matchMedia('(pointer: coarse)').matches;
    this.radioCommTimer = isCoarse ? Math.min(duration, 3.6) : duration;
  }

  setCutsceneBanner(card: { kicker: string; title: string; subtitle: string } | null): void {
    if (!card) {
      this.cutsceneOverlayEl.classList.add('hidden');
      return;
    }
    this.cutsceneKickerEl.textContent = card.kicker;
    this.cutsceneTitleEl.textContent = card.title;
    this.cutsceneSubEl.textContent = card.subtitle;
    this.cutsceneOverlayEl.classList.remove('hidden');
  }

  showEndModal(
    title: string,
    body: string,
    stars?: number,
    hasNextMission = false,
    labels?: { secondary?: string; replay?: string },
  ): void {
    this.modalTitleEl.textContent = title;
    this.modalBodyEl.textContent = body;
    this.modalMissionsBtnEl.textContent = labels?.secondary ?? 'Missions';
    this.modalRestartBtnEl.textContent = labels?.replay ?? 'Replay (R)';
    if (stars && stars > 0) {
      this.modalStarsEl.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
      this.modalStarsEl.classList.remove('hidden');
    } else {
      this.modalStarsEl.classList.add('hidden');
    }
    this.modalNextBtnEl.classList.toggle('hidden', !hasNextMission);
    this.modalEl.classList.remove('hidden');
  }

  hideEndModal(): void {
    this.modalEl.classList.add('hidden');
  }

  setMenuBackdropMode(active: boolean): void {
    this.root.classList.toggle('hud-menu-mode', active);
  }

  pushMultiplayerChat(senderName: string, text: string, role: string): void {
    const row = document.createElement('div');
    row.className = 'mp-feed-row';
    const nameSpan = document.createElement('strong');
    nameSpan.className = role === 'robber' ? 'chat-robber' : role === 'cop' ? 'chat-cop' : '';
    nameSpan.textContent = `${senderName}: `;
    const textSpan = document.createElement('span');
    textSpan.textContent = text;
    row.append(nameSpan, textSpan);

    this.mpChatFeedEl.appendChild(row);
    this.mpChatFeedEl.classList.remove('hidden');
    this.mpChatEntries.push({ el: row, life: 5.0 });
    while (this.mpChatEntries.length > 4) {
      const oldest = this.mpChatEntries.shift();
      oldest?.el.remove();
    }
  }

  clearMultiplayerChat(): void {
    for (const item of this.mpChatEntries) item.el.remove();
    this.mpChatEntries = [];
    this.mpChatFeedEl.classList.add('hidden');
    this.mpQuickBarEl.classList.add('hidden');
  }

  update(snap: HudSnapshot, dt: number): void {
    const isPursuit = snap.mode === 'pursuit';
    const isMp = snap.mode === 'multiplayer';
    this.mpQuickToggleBtnEl.classList.toggle('hidden', !isMp);
    if (!isMp) this.mpQuickBarEl.classList.add('hidden');
    const showTargetPanel = isPursuit || isMp;
    this.suspectPanelEl.classList.toggle('hidden', !showTargetPanel);
    this.liveBadgeEl.textContent = isMp
      ? `LIVE · ${snap.missionLabel}`
      : isPursuit
        ? `LIVE · ${snap.missionLabel}`
        : 'PATROL';
    this.liveBadgeEl.classList.toggle('patrol-tag', snap.mode === 'freeroam');

    const timerValue = showTargetPanel ? Math.max(0, snap.timeLimitSec - snap.elapsedSec) : snap.elapsedSec;
    this.liveTimerEl.textContent = formatBroadcastTime(timerValue);

    this.districtBadgeEl.textContent = DISTRICT_LABELS[snap.district];
    this.vehicleTagEl.textContent = snap.vehicleName;

    if (showTargetPanel) {
      this.suspectLabelEl.textContent = isMp
        ? snap.suspectsTotal > 0
          ? `ROBBERS ${snap.suspectsRemaining}/${snap.suspectsTotal}`
          : 'COPS VS ROBBERS'
        : snap.suspectsTotal > 1
          ? `TARGETS ${snap.suspectsRemaining}/${snap.suspectsTotal}`
          : 'SUSPECT';
      this.suspectNameEl.textContent = snap.suspectName;
      this.suspectArmorTagEl.classList.toggle('hidden', !snap.suspectArmored);
      const suspectPct = Math.max(0, Math.min(100, (snap.suspectHp / snap.suspectMaxHp) * 100));
      this.suspectHpFill.style.width = `${suspectPct}%`;
      this.suspectDistEl.textContent = `${Math.round(snap.distanceToSuspect)} m`;

      if (snap.escapeProgress > 0.01) {
        this.escapeWarningEl.classList.remove('hidden');
        this.escapeWarningEl.textContent = `SUSPECT ESCAPING! ${Math.round((1 - snap.escapeProgress) * 12)}s`;
      } else {
        this.escapeWarningEl.classList.add('hidden');
      }

      if (snap.extractionStatus) {
        this.extractionPillEl.classList.remove('hidden', 'is-bonus', 'bonus-done');
        this.extractionPillEl.textContent = snap.extractionStatus;
      } else if (snap.bonusLabel) {
        this.extractionPillEl.classList.remove('hidden');
        this.extractionPillEl.classList.add('is-bonus');
        this.extractionPillEl.textContent = snap.bonusCompleted
          ? `✓ BONUS: ${snap.bonusLabel}`
          : `BONUS: ${snap.bonusLabel}`;
        this.extractionPillEl.classList.toggle('bonus-done', Boolean(snap.bonusCompleted));
      } else {
        this.extractionPillEl.classList.add('hidden');
      }
    }

    const playerPct = Math.max(0, Math.min(100, (snap.playerHp / snap.playerMaxHp) * 100));
    this.playerHpFill.style.width = `${playerPct}%`;
    this.boostFill.style.width = `${snap.boostActive ? 100 : Math.max(0, Math.min(100, snap.boostCharge))}%`;
    this.boostFill.classList.toggle('boost-ready', snap.boostReady);
    this.boostFill.classList.toggle('boost-active', snap.boostActive);
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    this.boostLabelEl.textContent = snap.boostActive
      ? 'SURGE!'
      : snap.boostReady
        ? isTouch
          ? 'RAM READY'
          : 'READY [SHIFT]'
        : 'INSTARAM';
    this.boostLabelEl.classList.toggle('label-ready', snap.boostReady);

    this.abilityFill.style.width = `${Math.round(snap.abilityRatio * 100)}%`;
    this.abilityFill.classList.toggle('ability-ready', snap.abilityReady);
    this.abilityLabelEl.textContent = isTouch
      ? snap.abilityReady
        ? 'ABILITY'
        : snap.abilityLabel.replace(/^ACTIVE\s+/i, '')
      : snap.abilityLabel;
    this.abilityLabelEl.classList.toggle('label-ready', snap.abilityReady);

    // Live mobile touch button glow + clear Ability label / countdown
    this.touchBoostBtnEl.classList.toggle('touch-ready', snap.boostReady);
    this.touchBoostBtnEl.classList.toggle('touch-active', snap.boostActive);
    this.touchAbilityBtnEl.classList.toggle('touch-ready', snap.abilityReady);
    if (snap.abilityReady) {
      this.touchAbilityLblEl.textContent = 'ABILITY';
    } else {
      const match = snap.abilityLabel.match(/\d+(?:\.\d+)?s/);
      this.touchAbilityLblEl.textContent = match ? match[0] : 'WAIT';
    }

    this.speedValEl.textContent = String(Math.round(Math.abs(snap.speedKmh)));
    this.rankBadgeEl.textContent = `${snap.rankTitle} · ${snap.xp} XP · $${snap.credits}`;
    this.statusPillsEl.textContent = `SIREN: ${snap.sirensOn ? 'ON' : 'OFF'} · ${snap.lightingPreset.toUpperCase()}`;

    const smokeHaze = Math.max(0, Math.min(0.92, snap.smokeHaze ?? 0));
    this.smokeHazeEl.style.opacity = String(smokeHaze);

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerEl.classList.add('hidden');
      }
    }

    if (this.takedownFlashTimer > 0) {
      this.takedownFlashTimer -= dt;
      if (this.takedownFlashTimer <= 0) {
        this.takedownFlashEl.classList.add('hidden');
      }
    }

    if (this.radioCommTimer > 0) {
      this.radioCommTimer -= dt;
      if (this.radioCommTimer <= 0) {
        this.radioCommEl.classList.add('hidden');
      }
    }

    if (this.mpChatEntries.length > 0) {
      for (let i = this.mpChatEntries.length - 1; i >= 0; i--) {
        this.mpChatEntries[i].life -= dt;
        if (this.mpChatEntries[i].life <= 0) {
          this.mpChatEntries[i].el.remove();
          this.mpChatEntries.splice(i, 1);
        }
      }
      if (this.mpChatEntries.length === 0) {
        this.mpChatFeedEl.classList.add('hidden');
      }
    }

    if (snap.offscreenTarget && snap.offscreenTarget.visible && (isPursuit || isMp) && smokeHaze < 0.48) {
      this.offscreenEl.classList.remove('hidden');
      this.offscreenEl.style.left = `${Math.round(snap.offscreenTarget.x)}px`;
      this.offscreenEl.style.top = `${Math.round(snap.offscreenTarget.y)}px`;
      this.offscreenArrowEl.style.transform = `rotate(${snap.offscreenTarget.angleRad}rad)`;
      this.offscreenDistEl.textContent = `${Math.round(snap.offscreenTarget.distanceM)}m`;
    } else {
      this.offscreenEl.classList.add('hidden');
    }

    if (snap.debugVisible) {
      this.debugEl.classList.remove('hidden');
      this.debugEl.textContent = [`FPS: ${Math.round(snap.fps)}`, ...snap.debugLines].join('\n');
    } else {
      this.debugEl.classList.add('hidden');
    }
  }
}
