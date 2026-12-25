import {
  CAMPAIGN_MISSIONS,
  STORY_CHAPTERS,
  isMissionUnlocked,
  type MissionDef,
} from '../data/missions';
import type { ProgressionStore } from '../gameplay/Progression';

const CHAPTER_SHORT: Record<1 | 2 | 3, string> = {
  1: 'CH.1 STREET',
  2: 'CH.2 HARBOR',
  3: 'CH.3 REDLINE',
};

export class MissionMenu {
  readonly container: HTMLElement;
  private visible = false;
  private activeChapter: 1 | 2 | 3 = 1;
  private thumbnails: Record<string, string> = {};
  private readonly store: ProgressionStore;
  private readonly onStartMission: (mission: MissionDef) => void;
  private readonly onClose: () => void;

  constructor(
    store: ProgressionStore,
    onStartMission: (mission: MissionDef) => void,
    onClose: () => void,
  ) {
    this.store = store;
    this.onStartMission = onStartMission;
    this.onClose = onClose;

    this.container = document.createElement('div');
    this.container.className = 'tactical-overlay hidden';
    this.render();
  }

  setThumbnails(map: Record<string, string>): void {
    this.thumbnails = { ...map };
    if (this.visible) this.render();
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
    const totalStars = this.store.getTotalStars();
    const maxStars = CAMPAIGN_MISSIONS.length * 3;
    const chapterDef = STORY_CHAPTERS.find((c) => c.id === this.activeChapter) ?? STORY_CHAPTERS[0];
    const chapterClaimed = save.claimedChapters.includes(chapterDef.id);

    const chapterTabs = STORY_CHAPTERS.map((ch) => {
      const chMissions = CAMPAIGN_MISSIONS.filter((m) => m.chapter === ch.id);
      const chStars = chMissions.reduce((acc, m) => acc + (save.missionStars[m.id] ?? 0), 0);
      return `
        <button type="button" class="tac-tab ${ch.id === this.activeChapter ? 'active' : ''}" data-chapter="${ch.id}">
          <span>${CHAPTER_SHORT[ch.id]}</span>
          <span class="ch-star-count">★ ${chStars}/9</span>
        </button>
      `;
    }).join('');

    const visibleMissions = CAMPAIGN_MISSIONS.filter((m) => m.chapter === this.activeChapter);

    const missionCards = visibleMissions
      .map((m) => {
        const unlocked = isMissionUnlocked(m, save.missionStars);
        const stars = save.missionStars[m.id] ?? 0;
        const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
        const thumbSrc = this.thumbnails[m.id];

        const featurePills = m.featureTags
          .map((tag) => {
            const cls =
              tag.includes('BOSS')
                ? 'type-boss_finale'
                : tag.includes('ARMOR') || tag.includes('EXTRACTION')
                  ? 'type-extraction'
                  : tag.includes('OIL') || tag.includes('EXPLOSIVE')
                    ? 'type-ambush'
                    : tag.includes('STORM') || tag.includes('STUNT')
                      ? 'type-lockdown'
                      : '';
            return `<span class="case-type ${cls}">${tag}</span>`;
          })
          .join('');

        return `
          <article class="case-card case-card-illustrated district-${m.district} ${!unlocked ? 'case-locked' : ''} ${m.type === 'boss_finale' ? 'case-boss' : ''}">
            <div class="case-art-frame">
              ${
                thumbSrc
                  ? `<img src="${thumbSrc}" class="case-art-img" alt="${m.title}" />`
                  : `<div class="case-art-fallback"></div>`
              }
              <div class="case-art-vignette" aria-hidden="true"></div>
              <div class="case-art-overlay-top">
                <span class="case-code-pill">#0${m.number} · ${m.district.toUpperCase()}</span>
                <span class="case-stars" aria-label="${stars} of 3 stars">${starStr}</span>
              </div>
              <div class="case-art-overlay-bot">${featurePills}</div>
            </div>

            <div class="case-card-body">
              <h3 class="case-title">${m.title}</h3>
              <p class="case-desc">${m.briefing}</p>

              <div class="case-bonus-bar">
                <span>+$${m.bonusObjective.bonusCredits}</span>
                <strong>${m.bonusObjective.label}</strong>
              </div>

              ${
                unlocked
                  ? `<button type="button" class="case-deploy-btn" data-mission="${m.id}">PLAY</button>`
                  : `<div class="case-lock-btn">LOCKED · FINISH #0${m.number - 1}</div>`
              }
            </div>
          </article>
        `;
      })
      .join('');

    this.container.innerHTML = `
      <div class="dispatch-shell">
        <header class="tac-topbar">
          <h2 class="tac-title-simple">STORY</h2>
          <div class="tac-tabs" role="tablist">${chapterTabs}</div>
          <div class="tac-topbar-right">
            <div class="tac-wallet">
              <span class="tac-stars">★ ${totalStars}/${maxStars}</span>
            </div>
            <button type="button" class="tac-btn-close" id="mission-close-btn">BACK</button>
          </div>
        </header>

        <div class="dispatch-body dispatch-body-clean">
          <div class="chapter-reward-strip ${chapterClaimed ? 'claimed' : ''}">
            <span>${CHAPTER_SHORT[chapterDef.id]} REWARD</span>
            <strong>${chapterClaimed ? `✓ CLAIMED (+$${chapterDef.chapterBonusCredits})` : `COMPLETE ALL 3 CASES FOR +$${chapterDef.chapterBonusCredits}`}</strong>
          </div>
          <div class="case-grid">${missionCards}</div>
        </div>
      </div>
    `;

    this.container.querySelector('#mission-close-btn')?.addEventListener('click', () => {
      this.setVisible(false);
      this.onClose();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-chapter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ch = Number(btn.dataset.chapter) as 1 | 2 | 3;
        if (ch && ch !== this.activeChapter) {
          this.activeChapter = ch;
          this.render();
        }
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-mission]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.mission;
        const found = CAMPAIGN_MISSIONS.find((m) => m.id === id);
        if (found) {
          this.setVisible(false);
          this.onStartMission(found);
        }
      });
    });
  }
}
