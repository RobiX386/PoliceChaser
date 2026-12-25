export interface PauseMenuCallbacks {
  getContext: () => { mode: 'pursuit' | 'freeroam' | 'multiplayer'; subtitle: string };
  onResume: () => void;
  onUnstuck: () => void;
  onRestart: () => void;
  onOpenGarage: () => void;
  onOpenMissions: () => void;
  onOpenSettings: () => void;
  onMainMenu: () => void;
}

export class PauseMenu {
  readonly container: HTMLElement;
  private visible = false;
  private readonly callbacks: PauseMenuCallbacks;

  constructor(callbacks: PauseMenuCallbacks) {
    this.callbacks = callbacks;
    this.container = document.createElement('div');
    this.container.className = 'pause-overlay hidden';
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
    const ctx = this.callbacks.getContext();
    const isMp = ctx.mode === 'multiplayer';
    const showRestart = ctx.mode === 'pursuit';

    this.container.innerHTML = `
      <div class="pause-card" role="dialog" aria-label="Game paused">
        <div class="pause-head">
          <h2>PAUSED</h2>
          <span class="pause-sub">${ctx.subtitle}</span>
        </div>

        <nav class="pause-nav">
          <button type="button" class="pause-btn pause-btn-primary" id="pause-resume">RESUME</button>
          <button type="button" class="pause-btn" id="pause-unstuck">UNSTUCK (ROAD)</button>
          ${showRestart ? `<button type="button" class="pause-btn" id="pause-restart">RESTART</button>` : ''}
          ${isMp ? `<button type="button" class="pause-btn" id="pause-restart">ROOM LOBBY</button>` : ''}
          ${!isMp ? `<button type="button" class="pause-btn" id="pause-garage">GARAGE</button>` : ''}
          ${!isMp ? `<button type="button" class="pause-btn" id="pause-missions">MISSIONS</button>` : ''}
          <button type="button" class="pause-btn" id="pause-settings">SETTINGS</button>
          <button type="button" class="pause-btn pause-btn-quit" id="pause-mainmenu">MAIN MENU</button>
        </nav>
      </div>
    `;

    this.container.querySelector('#pause-resume')?.addEventListener('click', () => {
      this.setVisible(false);
      this.callbacks.onResume();
    });
    this.container.querySelector('#pause-unstuck')?.addEventListener('click', () => {
      this.setVisible(false);
      this.callbacks.onUnstuck();
    });
    this.container.querySelector('#pause-restart')?.addEventListener('click', () => {
      this.setVisible(false);
      this.callbacks.onRestart();
    });
    this.container.querySelector('#pause-garage')?.addEventListener('click', () => {
      this.setVisible(false);
      this.callbacks.onOpenGarage();
    });
    this.container.querySelector('#pause-missions')?.addEventListener('click', () => {
      this.setVisible(false);
      this.callbacks.onOpenMissions();
    });
    this.container.querySelector('#pause-settings')?.addEventListener('click', () => {
      this.setVisible(false);
      this.callbacks.onOpenSettings();
    });
    this.container.querySelector('#pause-mainmenu')?.addEventListener('click', () => {
      this.setVisible(false);
      this.callbacks.onMainMenu();
    });
  }
}
