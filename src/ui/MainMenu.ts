import { CAMPAIGN_MISSIONS } from '../data/missions';
import { APP_VERSION_LABEL, APP_VERSION_SHORT } from '../data/version';
import { getRankProgress, type ProgressionStore } from '../gameplay/Progression';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export class MainMenu {
  readonly container: HTMLElement;
  private visible = true;
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  private readonly store: ProgressionStore;
  private readonly onOpenStory: () => void;
  private readonly onOpenMultiplayer: () => void;
  private readonly onPlayFreeRoam: () => void;
  private readonly onOpenGarage: () => void;
  private readonly onOpenSettings: () => void;
  private readonly onToggleDev: () => void;

  constructor(
    store: ProgressionStore,
    onOpenStory: () => void,
    onOpenMultiplayer: () => void,
    onPlayFreeRoam: () => void,
    onOpenGarage: () => void,
    onOpenSettings: () => void,
    onToggleDev: () => void,
  ) {
    this.store = store;
    this.onOpenStory = onOpenStory;
    this.onOpenMultiplayer = onOpenMultiplayer;
    this.onPlayFreeRoam = onPlayFreeRoam;
    this.onOpenGarage = onOpenGarage;
    this.onOpenSettings = onOpenSettings;
    this.onToggleDev = onToggleDev;

    this.container = document.createElement('div');
    this.container.className = 'mainmenu-overlay';

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e as BeforeInstallPromptEvent;
      if (this.visible) this.render();
    });
    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      if (this.visible) this.render();
    });
    document.addEventListener('fullscreenchange', () => {
      if (this.visible) this.render();
    });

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

  private render(): void {
    const save = this.store.getData();
    const rank = getRankProgress(save.xp);
    const stars = this.store.getTotalStars();
    const maxStars = CAMPAIGN_MISSIONS.length * 3;

    this.container.innerHTML = `
      <div class="mm-scrim"></div>
      <div class="mm-shell">
        <aside class="mm-rail mm-rail-clean">
          <div class="mm-header">
            <h1 class="mm-logo">
              <span class="mm-logo-top">POLICE</span>
              <span class="mm-logo-bot">CHASER</span>
            </h1>
            <div class="mm-siren-rule" aria-hidden="true">
              <span class="siren-r"></span>
              <span class="siren-w"></span>
              <span class="siren-b"></span>
            </div>
          </div>

          <nav class="mm-nav" aria-label="Main menu">
            <button type="button" class="mm-btn mm-btn-primary" id="mm-story">
              <span>STORY</span>
              <span class="mm-tag mm-tag-live">★ ${stars}/${maxStars}</span>
            </button>
            <button type="button" class="mm-btn mm-btn-mp" id="mm-multiplayer">
              <span>MULTIPLAYER</span>
              <span class="mm-tag">2–6P</span>
            </button>
            <button type="button" class="mm-btn" id="mm-freeroam">
              <span>FREE ROAM</span>
            </button>
            <button type="button" class="mm-btn" id="mm-garage">
              <span>GARAGE</span>
              <span class="mm-tag">${save.ownedVehicles.length}/12</span>
            </button>
            <button type="button" class="mm-btn" id="mm-settings">
              <span>SETTINGS</span>
            </button>
          </nav>

          <div class="mm-strip">
            <span class="mm-strip-rank">LV.${rank.current.rank} ${rank.current.title.toUpperCase()}</span>
            <span class="mm-strip-money">$${save.credits}</span>
            <span class="mm-strip-stars">★ ${stars}</span>
          </div>
        </aside>

        <div class="mm-top-right">
          ${
            this.deferredInstallPrompt
              ? `<button type="button" class="mm-util-pill mm-install-pill" id="mm-install-btn">INSTALL APP</button>`
              : ''
          }
          <button type="button" class="mm-util-pill pill-mobile-only" id="mm-fs-btn" title="Fullscreen">
            ${document.fullscreenElement ? 'EXIT FULL' : '⛶ FULLSCREEN'}
          </button>
        </div>

        <div class="mm-bottom-right">
          <span class="mm-version" title="${APP_VERSION_LABEL}">${APP_VERSION_SHORT}</span>
          <button type="button" class="mm-dev-pill" id="mm-dev-btn" title="Developer Tools">DEV</button>
        </div>
      </div>
    `;

    this.container.querySelector('#mm-install-btn')?.addEventListener('click', () => {
      const ev = this.deferredInstallPrompt;
      if (!ev) return;
      void ev.prompt().then(() => ev.userChoice).then(() => {
        this.deferredInstallPrompt = null;
        if (this.visible) this.render();
      });
    });

    this.container.querySelector('#mm-fs-btn')?.addEventListener('click', () => {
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

    this.container.querySelector('#mm-story')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onOpenStory();
    });
    this.container.querySelector('#mm-multiplayer')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onOpenMultiplayer();
    });
    this.container.querySelector('#mm-freeroam')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onPlayFreeRoam();
    });
    this.container.querySelector('#mm-garage')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onOpenGarage();
    });
    this.container.querySelector('#mm-settings')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onOpenSettings();
    });
    this.container.querySelector('#mm-dev-btn')?.addEventListener('click', () => {
      this.onToggleDev();
    });
  }
}
