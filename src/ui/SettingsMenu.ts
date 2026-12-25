import type { AudioEngine } from '../audio/AudioEngine';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsSettings {
  quality: GraphicsQuality;
  bloomEnabled: boolean;
  shadowsEnabled: boolean;
  rainEffectsEnabled: boolean;
}

export interface SettingsMenuCallbacks {
  getGraphics: () => GraphicsSettings;
  onSetQuality: (quality: GraphicsQuality) => void;
  onSetBloom: (enabled: boolean) => void;
  onSetShadows: (enabled: boolean) => void;
  onSetRainEffects: (enabled: boolean) => void;
  onResetSave: () => void;
  onClose: () => void;
}

export class SettingsMenu {
  readonly container: HTMLElement;
  private visible = false;
  private activeTab: 'general' | 'controls' = 'general';
  private confirmReset = false;
  private readonly audio: AudioEngine;
  private readonly callbacks: SettingsMenuCallbacks;

  constructor(audio: AudioEngine, callbacks: SettingsMenuCallbacks) {
    this.audio = audio;
    this.callbacks = callbacks;

    this.container = document.createElement('div');
    this.container.className = 'tactical-overlay hidden';
    this.render();
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.confirmReset = false;
    this.container.classList.toggle('hidden', !v);
    if (v) this.render();
  }

  private render(): void {
    const vols = this.audio.getVolumes();
    const muted = this.audio.isMuted();
    const musicOn = this.audio.isMusicEnabled();
    const gfx = this.callbacks.getGraphics();

    const masterPct = Math.round(vols.master * 100);
    const sfxPct = Math.round(vols.sfx * 100);
    const musicPct = Math.round(vols.music * 100);

    const contentHtml =
      this.activeTab === 'general'
        ? `
          <div class="settings-grid">
            <section class="settings-card">
              <div class="settings-card-head">
                <span class="dock-section-label">AUDIO</span>
                <div class="settings-inline-toggles">
                  <button type="button" class="studio-toggle ${!muted ? 'on' : ''}" id="set-mute-btn">
                    ${muted ? 'MUTED' : 'SOUND ON'}
                  </button>
                  <button type="button" class="studio-toggle ${musicOn ? 'on' : ''}" id="set-music-btn">
                    MUSIC ${musicOn ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              <label class="slider-row">
                <div class="slider-head">
                  <span>MASTER</span>
                  <strong id="val-master">${muted ? '0%' : `${masterPct}%`}</strong>
                </div>
                <input type="range" min="0" max="100" value="${masterPct}" id="rng-master" class="tac-slider" />
              </label>

              <label class="slider-row">
                <div class="slider-head">
                  <span>SFX</span>
                  <strong id="val-sfx">${sfxPct}%</strong>
                </div>
                <input type="range" min="0" max="100" value="${sfxPct}" id="rng-sfx" class="tac-slider" />
              </label>

              <label class="slider-row">
                <div class="slider-head">
                  <span>MUSIC</span>
                  <strong id="val-music">${musicOn ? `${musicPct}%` : 'OFF'}</strong>
                </div>
                <input type="range" min="0" max="100" value="${musicPct}" id="rng-music" class="tac-slider" />
              </label>
            </section>

            <section class="settings-card">
              <div class="settings-card-head">
                <span class="dock-section-label">VIDEO</span>
              </div>

              <div class="toggle-row">
                <strong>QUALITY</strong>
                <div class="settings-inline-toggles">
                  <button type="button" class="studio-toggle ${gfx.quality === 'low' ? 'on' : ''}" data-quality="low">LOW</button>
                  <button type="button" class="studio-toggle ${gfx.quality === 'medium' ? 'on' : ''}" data-quality="medium">MED</button>
                  <button type="button" class="studio-toggle ${gfx.quality === 'high' ? 'on' : ''}" data-quality="high">HIGH</button>
                </div>
              </div>

              <div class="toggle-row">
                <strong>BLOOM</strong>
                <button type="button" class="studio-toggle ${gfx.bloomEnabled ? 'on' : ''}" id="set-bloom-btn">
                  ${gfx.bloomEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              <div class="toggle-row">
                <strong>SHADOWS</strong>
                <button type="button" class="studio-toggle ${gfx.shadowsEnabled ? 'on' : ''}" id="set-shadows-btn">
                  ${gfx.shadowsEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              <div class="toggle-row">
                <strong>RAIN</strong>
                <button type="button" class="studio-toggle ${gfx.rainEffectsEnabled ? 'on' : ''}" id="set-rain-btn">
                  ${gfx.rainEffectsEnabled ? 'ON' : 'OFF'}
                </button>
              </div>

              <div class="settings-danger-zone">
                <strong>SAVE DATA</strong>
                <button type="button" class="tac-btn-danger ${this.confirmReset ? 'armed' : ''}" id="set-reset-btn">
                  ${this.confirmReset ? 'CONFIRM RESET?' : 'RESET SAVE'}
                </button>
              </div>
            </section>
          </div>
        `
        : `
          <div class="settings-controls-wrap">
            <section class="settings-card">
              <div class="controls-table">
                <div class="ctrl-item"><span>Drive</span><span><kbd>WASD</kbd> / Arrows</span></div>
                <div class="ctrl-item"><span>Drift</span><kbd>SPACE</kbd></div>
                <div class="ctrl-item"><span>InstaRam</span><kbd>SHIFT</kbd></div>
                <div class="ctrl-item"><span>Ability</span><kbd>E</kbd></div>
                <div class="ctrl-item"><span>Sirens</span><kbd>F</kbd></div>
                <div class="ctrl-item"><span>City Map</span><kbd>M</kbd></div>
                <div class="ctrl-item"><span>Restart</span><kbd>R</kbd></div>
                <div class="ctrl-item"><span>Pause</span><kbd>ESC</kbd></div>
              </div>
            </section>
          </div>
        `;

    this.container.innerHTML = `
      <div class="dispatch-shell">
        <header class="tac-topbar">
          <h2 class="tac-title-simple">SETTINGS</h2>
          <div class="tac-tabs" role="tablist">
            <button type="button" class="tac-tab ${this.activeTab === 'general' ? 'active' : ''}" data-stab="general">
              <span>AUDIO &amp; VIDEO</span>
            </button>
            <button type="button" class="tac-tab ${this.activeTab === 'controls' ? 'active' : ''}" data-stab="controls">
              <span>CONTROLS</span>
            </button>
          </div>
          <div class="tac-topbar-right">
            <button type="button" class="tac-btn-close" id="settings-close-btn">BACK</button>
          </div>
        </header>

        <div class="settings-body">${contentHtml}</div>
      </div>
    `;

    this.container.querySelector('#settings-close-btn')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.setVisible(false);
      this.callbacks.onClose();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-stab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const next = btn.dataset.stab as 'general' | 'controls';
        if (next && next !== this.activeTab) {
          this.audio.playUiClick();
          this.activeTab = next;
          this.render();
        }
      });
    });

    this.container.querySelector('#set-mute-btn')?.addEventListener('click', () => {
      this.audio.unlock();
      const nowMuted = this.audio.toggleMute();
      if (!nowMuted) this.audio.playUiClick();
      this.render();
    });

    this.container.querySelector('#set-music-btn')?.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.toggleMusic();
      this.audio.playUiClick();
      this.render();
    });

    const bindSlider = (id: string, valId: string, onChange: (ratio: number) => void) => {
      const input = this.container.querySelector<HTMLInputElement>(id);
      const valEl = this.container.querySelector(valId);
      if (!input) return;
      input.addEventListener('input', () => {
        const n = Number(input.value);
        if (valEl) valEl.textContent = `${n}%`;
        this.audio.unlock();
        onChange(n / 100);
      });
    };
    bindSlider('#rng-master', '#val-master', (v) => this.audio.setMasterVolume(v));
    bindSlider('#rng-sfx', '#val-sfx', (v) => this.audio.setSfxVolume(v));
    bindSlider('#rng-music', '#val-music', (v) => this.audio.setMusicVolume(v));

    this.container.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const q = btn.dataset.quality as GraphicsQuality;
        if (!q) return;
        this.audio.playUiClick();
        this.callbacks.onSetQuality(q);
        this.render();
      });
    });

    this.container.querySelector('#set-bloom-btn')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.callbacks.onSetBloom(!gfx.bloomEnabled);
      this.render();
    });

    this.container.querySelector('#set-shadows-btn')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.callbacks.onSetShadows(!gfx.shadowsEnabled);
      this.render();
    });

    this.container.querySelector('#set-rain-btn')?.addEventListener('click', () => {
      this.audio.playUiClick();
      this.callbacks.onSetRainEffects(!gfx.rainEffectsEnabled);
      this.render();
    });

    this.container.querySelector('#set-reset-btn')?.addEventListener('click', () => {
      this.audio.playUiClick();
      if (!this.confirmReset) {
        this.confirmReset = true;
        this.render();
      } else {
        this.confirmReset = false;
        this.callbacks.onResetSave();
        this.render();
      }
    });
  }
}
