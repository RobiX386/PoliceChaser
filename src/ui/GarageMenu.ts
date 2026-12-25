import type * as THREE from 'three';
import { POLICE_VEHICLES, type VehicleClassId, type VehicleConfig } from '../data/vehicles';
import { ABILITY_META } from '../gameplay/AbilitySystem';
import {
  getRankProgress,
  isVehicleUnlockedByRank,
  type ProgressionStore,
} from '../gameplay/Progression';
import { GarageShowroom3D } from './GarageShowroom3D';

const CLASS_TABS: Array<{ id: VehicleClassId; label: string }> = [
  { id: 'patrol', label: 'PATROL' },
  { id: 'heavy', label: 'HEAVY' },
  { id: 'muscle', label: 'MUSCLE' },
  { id: 'hyper', label: 'HYPER' },
];

/**
 * Converts a normalized 0..1 stat into a clean 1..5 half-star rating HTML strip.
 */
function renderStarRating(value: number, minVal: number, maxVal: number): string {
  const norm = Math.max(0, Math.min(1, (value - minVal) / Math.max(0.001, maxVal - minVal)));
  // Map smoothly to 1.0 .. 5.0 in 0.5 increments so T1 -> T2 -> T3 upgrades clearly step up!
  const stars = Math.round((1 + norm * 4) * 2) / 2;
  let html = '';
  for (let i = 1; i <= 5; i++) {
    if (stars >= i) {
      html += '<span class="star-pip star-full" aria-hidden="true">★</span>';
    } else if (stars >= i - 0.5) {
      html += '<span class="star-pip star-half" aria-hidden="true">★</span>';
    } else {
      html += '<span class="star-pip star-empty" aria-hidden="true">★</span>';
    }
  }
  return `<div class="star-rating" aria-label="${stars} out of 5 stars">${html}</div>`;
}

export class GarageMenu {
  readonly container: HTMLElement;
  private visible = false;
  private activeTab: VehicleClassId = 'patrol';
  private previewVehicleId: string;
  private readonly store: ProgressionStore;
  private readonly onVehicleChanged: (vehicleId: string) => void;
  private readonly onClose: () => void;
  private readonly showroom: GarageShowroom3D;

  constructor(
    store: ProgressionStore,
    onVehicleChanged: (vehicleId: string) => void,
    onClose: () => void,
  ) {
    this.store = store;
    this.onVehicleChanged = onVehicleChanged;
    this.onClose = onClose;
    this.showroom = new GarageShowroom3D();

    const current = POLICE_VEHICLES[store.getData().selectedVehicleId] ?? POLICE_VEHICLES.patrol_t1;
    this.activeTab = current.classId;
    this.previewVehicleId = current.id;

    this.container = document.createElement('div');
    this.container.className = 'tactical-overlay hidden';
    this.render();
  }

  setRoofDecal(tex?: THREE.Texture): void {
    this.showroom.setRoofDecal(tex);
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.container.classList.toggle('hidden', !v);
    if (v) {
      const current = POLICE_VEHICLES[this.store.getData().selectedVehicleId] ?? POLICE_VEHICLES.patrol_t1;
      this.activeTab = current.classId;
      this.previewVehicleId = current.id;
      this.render();
      this.showroom.start();
    } else {
      this.showroom.stop();
    }
  }

  dispose(): void {
    this.showroom.dispose();
  }

  private render(): void {
    const save = this.store.getData();
    const rankInfo = getRankProgress(save.xp);
    const totalStars = this.store.getTotalStars();
    const equippedId = save.selectedVehicleId;

    const classVehicles: VehicleConfig[] = Object.values(POLICE_VEHICLES)
      .filter((v) => v.classId === this.activeTab)
      .sort((a, b) => a.tier - b.tier);

    let previewCar = classVehicles.find((v) => v.id === this.previewVehicleId);
    if (!previewCar) {
      previewCar = classVehicles.find((v) => v.id === equippedId) ?? classVehicles[0];
      this.previewVehicleId = previewCar.id;
    }

    this.showroom.setVehicle(previewCar);

    const abilityMeta = ABILITY_META[previewCar.abilityId];
    const unlocked = isVehicleUnlockedByRank(previewCar, save.xp);
    const owned = this.store.isOwned(previewCar.id);
    const isEquipped = previewCar.id === equippedId;
    const canAfford = save.credits >= previewCar.price;

    const tabsHtml = CLASS_TABS.map(
      (t) =>
        `<button type="button" class="tac-tab ${t.id === this.activeTab ? 'active' : ''}" data-tab="${t.id}" aria-pressed="${t.id === this.activeTab}">
          <span>${t.label}</span>
        </button>`,
    ).join('');

    const tierListHtml = classVehicles
      .map((v) => {
        const vUnlocked = isVehicleUnlockedByRank(v, save.xp);
        const vOwned = this.store.isOwned(v.id);
        const vEq = v.id === equippedId;
        const vSel = v.id === previewCar.id;
        const statusTag = vEq
          ? '<span class="unit-status status-equipped">EQUIPPED</span>'
          : vOwned
            ? '<span class="unit-status status-owned">OWNED</span>'
            : vUnlocked
              ? `<span class="unit-status status-price">$${v.price}</span>`
              : `<span class="unit-status status-locked">LV.${v.unlockRank}</span>`;

        return `
          <button type="button" class="unit-row unit-row-clean ${vSel ? 'selected' : ''} ${!vUnlocked ? 'locked' : ''}" data-preview="${v.id}">
            <span class="unit-tier">T${v.tier}</span>
            <strong class="unit-name">${v.name}</strong>
            ${statusTag}
          </button>
        `;
      })
      .join('');

    let ctaHtml: string;
    if (!unlocked) {
      ctaHtml = `<div class="cta-locked">UNLOCKS AT LEVEL ${previewCar.unlockRank}</div>`;
    } else if (!owned) {
      ctaHtml = `<button type="button" class="tac-cta tac-cta-buy" id="garage-cta-buy" ${canAfford ? '' : 'disabled'}>
        ${canAfford ? `BUY · $${previewCar.price}` : `NEED $${previewCar.price - save.credits} MORE`}
      </button>`;
    } else if (isEquipped) {
      ctaHtml = `<div class="cta-equipped">EQUIPPED</div>`;
    } else {
      ctaHtml = `<button type="button" class="tac-cta" id="garage-cta-equip">EQUIP</button>`;
    }

    this.container.innerHTML = `
      <div class="garage-shell">
        <header class="tac-topbar">
          <h2 class="tac-title-simple">GARAGE</h2>
          <div class="tac-tabs" role="tablist">${tabsHtml}</div>
          <div class="tac-topbar-right">
            <div class="tac-wallet">
              <span class="tac-lv">LV.${rankInfo.current.rank}</span>
              <span class="tac-money">$${save.credits}</span>
              <span class="tac-stars">★ ${totalStars}</span>
            </div>
            <button type="button" class="tac-btn-close" id="garage-close-btn">BACK</button>
          </div>
        </header>

        <div class="garage-workspace">
          <section class="showroom-stage ${this.showroom.isNightStudio() ? 'studio-night' : 'studio-day'}">
            <div class="showroom-canvas-slot" id="garage-canvas-slot"></div>

            <div class="showroom-hud-top">
              <h3 class="showroom-car-name">${previewCar.name}</h3>
              <div class="showroom-ability-pill" title="${abilityMeta.shortDesc}">
                <kbd>E</kbd>
                <span>${abilityMeta.name}</span>
              </div>
            </div>

            <div class="showroom-hud-bottom">
              <span class="showroom-drag-hint">360°</span>
              <div class="showroom-controls">
                <button type="button" class="studio-toggle ${this.showroom.isSirensOn() ? 'on' : ''}" id="studio-siren-btn">
                  SIRENS ${this.showroom.isSirensOn() ? 'ON' : 'OFF'}
                </button>
                <button type="button" class="studio-toggle ${this.showroom.isNightStudio() ? 'on' : ''}" id="studio-light-btn">
                  ${this.showroom.isNightStudio() ? 'NIGHT' : 'STUDIO'}
                </button>
              </div>
            </div>
          </section>

          <aside class="garage-dock">
            <div class="unit-list">${tierListHtml}</div>

            <div class="spec-panel spec-panel-stars">
              <div class="star-spec-row">
                <span>SPEED</span>
                ${renderStarRating(previewCar.maxSpeed, 34, 52)}
              </div>
              <div class="star-spec-row">
                <span>ACCEL</span>
                ${renderStarRating(previewCar.acceleration, 21, 38)}
              </div>
              <div class="star-spec-row">
                <span>ARMOR</span>
                ${renderStarRating(previewCar.maxHp, 100, 275)}
              </div>
              <div class="star-spec-row">
                <span>HANDLING</span>
                ${renderStarRating(previewCar.grip, 7.2, 10.6)}
              </div>
            </div>

            <div class="dock-cta-wrap">${ctaHtml}</div>
          </aside>
        </div>
      </div>
    `;

    const slot = this.container.querySelector('#garage-canvas-slot');
    if (slot) {
      slot.appendChild(this.showroom.canvas);
    }

    this.container.querySelector('#garage-close-btn')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onClose();
    });

    this.container.querySelector('#studio-siren-btn')?.addEventListener('click', () => {
      this.showroom.toggleSirens();
      this.render();
    });

    this.container.querySelector('#studio-light-btn')?.addEventListener('click', () => {
      this.showroom.toggleStudioMode();
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as VehicleClassId;
        if (!tab || tab === this.activeTab) return;
        this.activeTab = tab;
        const firstInTab = Object.values(POLICE_VEHICLES)
          .filter((v) => v.classId === tab)
          .sort((a, b) => a.tier - b.tier);
        const eqInTab = firstInTab.find((v) => v.id === equippedId);
        this.previewVehicleId = (eqInTab ?? firstInTab[0]).id;
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-preview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.preview;
        if (!id || id === this.previewVehicleId) return;
        this.previewVehicleId = id;
        this.render();
      });
    });

    this.container.querySelector('#garage-cta-buy')?.addEventListener('click', () => {
      const bought = this.store.buyVehicle(previewCar.id);
      if (bought) {
        this.onVehicleChanged(previewCar.id);
        this.render();
      }
    });

    this.container.querySelector('#garage-cta-equip')?.addEventListener('click', () => {
      if (this.store.selectVehicle(previewCar.id)) {
        this.onVehicleChanged(previewCar.id);
        this.render();
      }
    });
  }
}
