import type { LightingPreset } from '../core/EventBus';
import {
  MAX_MULTIPLAYER_PLAYERS,
  createEmptyScoreboard,
  type ChatNetMessage,
  type LobbyRoleChoice,
  type RoomConfig,
  type RoomPlayerInfo,
  type SessionScoreboard,
} from '../net/MultiplayerTypes';

const NAME_STORAGE_KEY = 'police_chaser_mp_name_v1';

const LOBBY_QUICK_CHATS = ['GATA!', 'STAI 10s', 'SCHIMBĂM?', 'GG!'];

const MP_COP_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'patrol_t2', label: 'PATROL · EMP' },
  { id: 'heavy_t2', label: 'HEAVY · JUG' },
  { id: 'muscle_t2', label: 'MUSCLE · SPIKE' },
  { id: 'hyper_t2', label: 'HYPER · EMP' },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeName(raw: string): string {
  return raw.replace(/[^A-Za-z0-9 _.-]/g, '').toUpperCase().slice(0, 12);
}

export interface MultiplayerLobbyCallbacks {
  getSelectedCopVehicleId: () => string;
  onCreateRoom: (profile: {
    name: string;
    roleChoice: LobbyRoleChoice;
    copVehicleId: string;
    robberVehicleId: 'street_racer' | 'muscle_bandit';
  }) => void;
  onJoinRoom: (
    code: string,
    profile: {
      name: string;
      roleChoice: LobbyRoleChoice;
      copVehicleId: string;
      robberVehicleId: 'street_racer' | 'muscle_bandit';
    },
  ) => void;
  onUpdateProfile: (patch: {
    roleChoice?: LobbyRoleChoice;
    copVehicleId?: string;
    robberVehicleId?: 'street_racer' | 'muscle_bandit';
  }) => void;
  onUpdateConfig: (patch: Partial<RoomConfig>) => void;
  onSetReady: (ready: boolean) => void;
  onSendChat: (text: string) => void;
  onStartMatch: () => void;
  onLeaveRoom: () => void;
  onClose: () => void;
}

export class MultiplayerLobby {
  readonly container: HTMLElement;
  private visible = false;
  private playerName = 'OFFICER';
  private joinCode = '';
  private roleChoice: LobbyRoleChoice = 'auto';
  private copVehicleId = 'patrol_t2';
  private robberVehicleId: 'street_racer' | 'muscle_bandit' = 'street_racer';

  private statusMsg = '';
  private statusError = false;
  private copiedHint = false;

  // Connected lobby snapshot
  private roomCode = '';
  private isHost = false;
  private localId = '';
  private config: RoomConfig = { durationSec: 120, lighting: 'day' };
  private players: RoomPlayerInfo[] = [];
  private scoreboard: SessionScoreboard = createEmptyScoreboard();
  private chatMessages: ChatNetMessage[] = [];
  private chatDraft = '';

  private readonly callbacks: MultiplayerLobbyCallbacks;

  constructor(callbacks: MultiplayerLobbyCallbacks) {
    this.callbacks = callbacks;
    try {
      const savedName = localStorage.getItem(NAME_STORAGE_KEY);
      if (savedName) this.playerName = savedName.slice(0, 12);
    } catch {
      // ignore
    }

    this.container = document.createElement('div');
    this.container.className = 'tactical-overlay hidden';
    this.render();
  }

  prefillRoomCode(code: string): void {
    this.joinCode = code.trim().toUpperCase().slice(0, 6);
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

  setStatus(msg: string, isError = false): void {
    this.statusMsg = msg;
    this.statusError = isError;
    if (this.visible) this.render();
  }

  setLobbyState(state: {
    roomCode: string;
    isHost: boolean;
    localId: string;
    config: RoomConfig;
    players: RoomPlayerInfo[];
    scoreboard?: SessionScoreboard;
  }): void {
    this.roomCode = state.roomCode;
    this.isHost = state.isHost;
    this.localId = state.localId;
    this.config = state.config;
    this.players = state.players;
    if (state.scoreboard) this.scoreboard = state.scoreboard;
    if (this.visible) this.render();
  }

  clearRoom(): void {
    this.roomCode = '';
    this.isHost = false;
    this.localId = '';
    this.players = [];
    this.scoreboard = createEmptyScoreboard();
    this.chatMessages = [];
    this.chatDraft = '';
    this.copiedHint = false;
    if (this.visible) this.render();
  }

  appendChatMessage(msg: ChatNetMessage): void {
    this.chatMessages.push(msg);
    if (this.chatMessages.length > 24) {
      this.chatMessages.shift();
    }
    const logEl = this.container.querySelector<HTMLElement>('#mp-chat-log');
    if (logEl) {
      logEl.innerHTML = this.renderChatLinesHtml();
      logEl.scrollTop = logEl.scrollHeight;
    }
  }

  private renderChatLinesHtml(): string {
    if (this.chatMessages.length === 0) {
      return '<div class="mp-chat-empty">Niciun mesaj încă — scrie sau apasă un Quick-Chat.</div>';
    }
    return this.chatMessages
      .map((m) => {
        const cls = m.role === 'robber' ? 'chat-robber' : m.role === 'cop' ? 'chat-cop' : '';
        return `<div class="mp-chat-line"><strong class="${cls}">${escapeHtml(m.senderName)}:</strong> <span>${escapeHtml(m.text)}</span></div>`;
      })
      .join('');
  }

  private saveName(): void {
    try {
      localStorage.setItem(NAME_STORAGE_KEY, this.playerName);
    } catch {
      // ignore
    }
  }

  private buildProfile() {
    return {
      name: sanitizeName(this.playerName).trim() || 'PLAYER',
      roleChoice: this.roleChoice,
      copVehicleId: this.copVehicleId || this.callbacks.getSelectedCopVehicleId(),
      robberVehicleId: this.robberVehicleId,
    };
  }

  private render(): void {
    const inRoom = this.roomCode.length > 0 && this.players.length > 0;
    const me = this.players.find((p) => p.id === this.localId);
    const myReady = Boolean(me?.ready);
    const readyCount = this.players.filter((p) => p.ready).length;
    const allReady = this.players.length > 0 && readyCount === this.players.length;

    const tdList = Object.values(this.scoreboard.takedowns).sort((a, b) => b.count - a.count);
    const topTd = tdList[0];
    const scoreHtml =
      this.scoreboard.roundsPlayed > 0
        ? `
          <div class="mp-scoreboard-strip">
            <span class="mp-sc-cops">COPS ${this.scoreboard.copsWins}</span>
            <span class="mp-sc-sep">—</span>
            <span class="mp-sc-robbers">${this.scoreboard.robbersWins} ROBBERS</span>
            ${
              topTd
                ? `<span class="mp-sc-mvp">MVP: ${escapeHtml(topTd.name)} (${topTd.count} TD)</span>`
                : ''
            }
          </div>
        `
        : '';

    const statusHtml = this.statusMsg
      ? `<div class="mp-status ${this.statusError ? 'mp-status-err' : ''}">${escapeHtml(this.statusMsg)}</div>`
      : '';

    const bodyHtml = !inRoom
      ? `
        <div class="mp-entry-grid">
          <section class="settings-card mp-card">
            <div class="settings-card-head">
              <span class="dock-section-label">YOUR CALLSIGN</span>
            </div>
            <input
              type="text"
              maxlength="12"
              class="mp-input"
              id="mp-name-input"
              value="${this.playerName}"
              placeholder="EX: ROBERT"
            />
            <button type="button" class="tac-cta" id="mp-create-btn">CREATE ROOM</button>
          </section>

          <section class="settings-card mp-card">
            <div class="settings-card-head">
              <span class="dock-section-label">JOIN WITH CODE</span>
            </div>
            <input
              type="text"
              maxlength="6"
              class="mp-input mp-code-input"
              id="mp-code-input"
              value="${this.joinCode}"
              placeholder="EX: K7M2"
            />
            <button type="button" class="tac-cta tac-cta-buy" id="mp-join-btn">JOIN ROOM</button>
          </section>
        </div>
        ${statusHtml}
      `
      : `
        <div class="mp-room-grid">
          <section class="settings-card mp-room-card">
            <div class="mp-code-banner">
              <div>
                <span class="dock-section-label">ROOM CODE</span>
                <div class="mp-code-big">${this.roomCode}</div>
              </div>
              <button type="button" class="studio-toggle ${this.copiedHint ? 'on' : ''}" id="mp-copy-btn">
                ${this.copiedHint ? '✓ LINK COPIED' : 'COPY INVITE LINK'}
              </button>
            </div>
            ${scoreHtml}

            <div class="dock-section-label">PLAYERS (${this.players.length}/${MAX_MULTIPLAYER_PLAYERS}) · READY ${readyCount}/${this.players.length}</div>
            <div class="mp-player-list">
              ${this.players
                .map((p) => {
                  const isMe = p.id === this.localId;
                  const safeName = escapeHtml(p.name);
                  const roleTag =
                    p.roleChoice === 'robber'
                      ? '<span class="mp-role-pill role-robber">ROBBER</span>'
                      : p.roleChoice === 'cop'
                        ? '<span class="mp-role-pill role-cop">COP</span>'
                        : '<span class="mp-role-pill role-auto">AUTO</span>';
                  const readyTag = p.ready
                    ? '<span class="mp-ready-pill ready">✓ READY</span>'
                    : '<span class="mp-ready-pill wait">WAIT</span>';
                  return `
                    <div class="mp-player-row ${isMe ? 'me' : ''}">
                      <span class="mp-player-name">${p.isHost ? '★ ' : ''}${safeName}${isMe ? ' (YOU)' : ''}</span>
                      <div class="mp-player-badges">${roleTag}${readyTag}</div>
                    </div>
                  `;
                })
                .join('')}
            </div>

            <div class="mp-chat-box">
              <div class="mp-chat-log" id="mp-chat-log">${this.renderChatLinesHtml()}</div>
              <div class="mp-quick-row">
                ${LOBBY_QUICK_CHATS.map(
                  (q) => `<button type="button" class="mp-quick-chip" data-qchat="${escapeHtml(q)}">${escapeHtml(q)}</button>`,
                ).join('')}
              </div>
              <div class="mp-chat-input-row">
                <input
                  type="text"
                  maxlength="80"
                  class="mp-chat-input"
                  id="mp-chat-input"
                  value="${escapeHtml(this.chatDraft)}"
                  placeholder="Scrie un mesaj..."
                />
                <button type="button" class="studio-toggle on" id="mp-chat-send">SEND</button>
              </div>
            </div>

            ${statusHtml}
          </section>

          <section class="settings-card mp-room-card">
            <div class="dock-section-label">YOUR ROLE</div>
            <div class="mp-seg-row">
              <button type="button" class="studio-toggle ${this.roleChoice === 'cop' ? 'on' : ''}" data-role="cop">COP</button>
              <button type="button" class="studio-toggle ${this.roleChoice === 'robber' ? 'on' : ''}" data-role="robber">ROBBER</button>
              <button type="button" class="studio-toggle ${this.roleChoice === 'auto' ? 'on' : ''}" data-role="auto">AUTO</button>
            </div>

            <div class="dock-section-label">COP CLASS</div>
            <div class="mp-seg-row">
              ${MP_COP_PRESETS.map(
                (c) =>
                  `<button type="button" class="studio-toggle ${this.copVehicleId === c.id ? 'on' : ''}" data-ccar="${c.id}">${c.label}</button>`,
              ).join('')}
            </div>

            <div class="dock-section-label">ROBBER CAR</div>
            <div class="mp-seg-row">
              <button type="button" class="studio-toggle ${this.robberVehicleId === 'street_racer' ? 'on' : ''}" data-rcar="street_racer">STREET COUPE</button>
              <button type="button" class="studio-toggle ${this.robberVehicleId === 'muscle_bandit' ? 'on' : ''}" data-rcar="muscle_bandit">MUSCLE GT</button>
            </div>

            ${
              this.isHost
                ? `
              <div class="dock-section-label">ROUND TIME</div>
              <div class="mp-seg-row">
                <button type="button" class="studio-toggle ${this.config.durationSec === 90 ? 'on' : ''}" data-dur="90">90s</button>
                <button type="button" class="studio-toggle ${this.config.durationSec === 120 ? 'on' : ''}" data-dur="120">120s</button>
                <button type="button" class="studio-toggle ${this.config.durationSec === 180 ? 'on' : ''}" data-dur="180">180s</button>
              </div>

              <div class="dock-section-label">TIME OF DAY</div>
              <div class="mp-seg-row">
                <button type="button" class="studio-toggle ${this.config.lighting === 'day' ? 'on' : ''}" data-lit="day">DAY</button>
                <button type="button" class="studio-toggle ${this.config.lighting === 'sunset' ? 'on' : ''}" data-lit="sunset">SUNSET</button>
                <button type="button" class="studio-toggle ${this.config.lighting === 'night' ? 'on' : ''}" data-lit="night">NIGHT</button>
              </div>

              <div class="mp-actions-row">
                <button type="button" class="tac-cta ${allReady ? 'tac-cta-buy' : ''}" id="mp-start-btn">
                  ${allReady ? 'START MATCH' : `START (${readyCount}/${this.players.length} READY)`}
                </button>
                <button type="button" class="tac-btn-danger" id="mp-leave-btn">LEAVE</button>
              </div>
            `
                : `
              <div class="mp-actions-row">
                <button type="button" class="tac-cta ${myReady ? 'tac-cta-buy' : ''}" id="mp-ready-btn">
                  ${myReady ? '✓ READY (TAP TO CANCEL)' : 'READY UP'}
                </button>
                <button type="button" class="tac-btn-danger" id="mp-leave-btn">LEAVE</button>
              </div>
            `
            }
          </section>
        </div>
      `;

    this.container.innerHTML = `
      <div class="dispatch-shell">
        <header class="tac-topbar">
          <h2 class="tac-title-simple">MULTIPLAYER · COPS VS ROBBERS</h2>
          <div class="tac-topbar-right">
            <button type="button" class="tac-btn-close" id="mp-close-btn">BACK</button>
          </div>
        </header>
        <div class="settings-body">${bodyHtml}</div>
      </div>
    `;

    this.container.querySelector('#mp-close-btn')?.addEventListener('click', () => {
      if (inRoom) this.callbacks.onLeaveRoom();
      this.setVisible(false);
      this.callbacks.onClose();
    });

    const nameEl = this.container.querySelector<HTMLInputElement>('#mp-name-input');
    nameEl?.addEventListener('input', () => {
      this.playerName = sanitizeName(nameEl.value);
      nameEl.value = this.playerName;
      this.saveName();
    });

    const codeEl = this.container.querySelector<HTMLInputElement>('#mp-code-input');
    codeEl?.addEventListener('input', () => {
      this.joinCode = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
      codeEl.value = this.joinCode;
    });

    this.container.querySelector('#mp-create-btn')?.addEventListener('click', () => {
      this.saveName();
      this.callbacks.onCreateRoom(this.buildProfile());
    });

    this.container.querySelector('#mp-join-btn')?.addEventListener('click', () => {
      this.saveName();
      this.callbacks.onJoinRoom(this.joinCode, this.buildProfile());
    });

    this.container.querySelector('#mp-copy-btn')?.addEventListener('click', () => {
      const url = `${window.location.origin}${window.location.pathname}?room=${this.roomCode}`;
      const isCoarse = window.matchMedia('(pointer: coarse)').matches;
      if (isCoarse && typeof navigator.share === 'function') {
        void navigator
          .share({
            title: 'PoliceChaser — Cops vs. Robbers',
            text: `Intră în camera mea PoliceChaser! Cod: ${this.roomCode}`,
            url,
          })
          .catch(() => {
            if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(url);
          });
      } else if (navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(url).catch(() => {
          window.prompt('Copiază link-ul de invitație:', url);
        });
      } else {
        window.prompt('Copiază link-ul de invitație:', url);
      }
      this.copiedHint = true;
      this.render();
      setTimeout(() => {
        this.copiedHint = false;
        if (this.visible) this.render();
      }, 2200);
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.roleChoice = btn.dataset.role as LobbyRoleChoice;
        this.callbacks.onUpdateProfile({ roleChoice: this.roleChoice });
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-ccar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.copVehicleId = btn.dataset.ccar ?? 'patrol_t2';
        this.callbacks.onUpdateProfile({ copVehicleId: this.copVehicleId });
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-rcar]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.robberVehicleId = btn.dataset.rcar as 'street_racer' | 'muscle_bandit';
        this.callbacks.onUpdateProfile({ robberVehicleId: this.robberVehicleId });
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-dur]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = Number(btn.dataset.dur) as 90 | 120 | 180;
        this.callbacks.onUpdateConfig({ durationSec: d });
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-lit]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lit = btn.dataset.lit as LightingPreset;
        this.callbacks.onUpdateConfig({ lighting: lit });
      });
    });

    this.container.querySelector('#mp-start-btn')?.addEventListener('click', () => {
      this.callbacks.onStartMatch();
    });

    this.container.querySelector('#mp-ready-btn')?.addEventListener('click', () => {
      this.callbacks.onSetReady(!myReady);
    });

    const chatLog = this.container.querySelector<HTMLElement>('#mp-chat-log');
    if (chatLog) chatLog.scrollTop = chatLog.scrollHeight;

    const chatInput = this.container.querySelector<HTMLInputElement>('#mp-chat-input');
    const submitChat = () => {
      const text = (chatInput?.value ?? this.chatDraft).trim();
      if (!text) return;
      this.chatDraft = '';
      if (chatInput) chatInput.value = '';
      this.callbacks.onSendChat(text);
    };
    chatInput?.addEventListener('input', () => {
      this.chatDraft = chatInput.value.slice(0, 80);
    });
    chatInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitChat();
      }
    });
    this.container.querySelector('#mp-chat-send')?.addEventListener('click', submitChat);
    this.container.querySelectorAll<HTMLButtonElement>('[data-qchat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const text = btn.dataset.qchat;
        if (text) this.callbacks.onSendChat(text);
      });
    });

    this.container.querySelector('#mp-leave-btn')?.addEventListener('click', () => {
      this.callbacks.onLeaveRoom();
      this.clearRoom();
    });
  }
}
