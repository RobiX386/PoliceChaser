import Peer, { type DataConnection } from 'peerjs';
import {
  MAX_MULTIPLAYER_PLAYERS,
  buildCopsRobbersSpawns,
  createEmptyScoreboard,
  type ChatNetMessage,
  type CombatHitEvent,
  type GadgetNetEvent,
  type LobbyRoleChoice,
  type MatchEndPayload,
  type MatchSpawnAssignment,
  type NetMessage,
  type PlayerNetState,
  type RoomConfig,
  type RoomPlayerInfo,
  type SessionScoreboard,
} from './MultiplayerTypes';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'bayview-pd-';

export function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export interface MultiplayerCallbacks {
  onStatusChange: (status: string, isError?: boolean) => void;
  onLobbyUpdated: (state: {
    roomCode: string;
    isHost: boolean;
    localId: string;
    config: RoomConfig;
    players: RoomPlayerInfo[];
    status: 'lobby' | 'playing';
    scoreboard: SessionScoreboard;
  }) => void;
  onMatchStart: (config: RoomConfig, spawns: MatchSpawnAssignment[], localId: string) => void;
  onRemoteState: (state: PlayerNetState) => void;
  onCombatHit: (hit: CombatHitEvent) => void;
  onGadgetEvent: (event: GadgetNetEvent) => void;
  onMatchEnd: (result: MatchEndPayload) => void;
  onReturnLobby: () => void;
  onChatMessage: (msg: ChatNetMessage) => void;
  onPeerLeft: (peerId: string) => void;
}

export class MultiplayerClient {
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null;
  private guestConns = new Map<string, DataConnection>();

  private roomCode = '';
  private localId = '';
  private isHostFlag = false;
  private roomStatus: 'lobby' | 'playing' = 'lobby';
  private config: RoomConfig = { durationSec: 120, lighting: 'day' };
  private players: RoomPlayerInfo[] = [];
  private scoreboard: SessionScoreboard = createEmptyScoreboard();
  private lastChatSentAt = 0;

  private readonly callbacks: MultiplayerCallbacks;

  constructor(callbacks: MultiplayerCallbacks) {
    this.callbacks = callbacks;
  }

  isConnected(): boolean {
    return this.peer !== null && !this.peer.destroyed && this.roomCode.length > 0;
  }

  isHost(): boolean {
    return this.isHostFlag;
  }

  getLocalId(): string {
    return this.localId;
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  getPlayers(): RoomPlayerInfo[] {
    return this.players;
  }

  getConfig(): RoomConfig {
    return this.config;
  }

  getScoreboard(): SessionScoreboard {
    return this.scoreboard;
  }

  createRoom(profile: {
    name: string;
    roleChoice: LobbyRoleChoice;
    copVehicleId: string;
    robberVehicleId: 'street_racer' | 'muscle_bandit';
  }): void {
    this.disconnect();
    const code = generateRoomCode();
    this.roomCode = code;
    this.isHostFlag = true;
    this.roomStatus = 'lobby';
    this.callbacks.onStatusChange(`Creating room ${code}...`);

    const peer = new Peer(`${PEER_PREFIX}${code}`, {
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      },
    });
    this.peer = peer;

    peer.on('open', (id) => {
      this.localId = id;
      this.players = [
        {
          id,
          name: profile.name.trim() || 'HOST',
          roleChoice: profile.roleChoice,
          assignedRole: profile.roleChoice === 'robber' ? 'robber' : 'cop',
          copVehicleId: profile.copVehicleId,
          robberVehicleId: profile.robberVehicleId,
          isHost: true,
          ready: true,
        },
      ];
      this.callbacks.onStatusChange(`Room ${code} live! Share code or link.`);
      this.emitLobbyUpdate();
    });

    peer.on('connection', (conn) => {
      if (this.guestConns.size >= MAX_MULTIPLAYER_PLAYERS - 1) {
        conn.on('open', () => conn.close());
        return;
      }
      this.guestConns.set(conn.peer, conn);
      conn.on('data', (raw) => {
        this.handleHostIncoming(conn, raw as NetMessage);
      });
      conn.on('close', () => {
        this.guestConns.delete(conn.peer);
        this.players = this.players.filter((p) => p.id !== conn.peer);
        this.callbacks.onPeerLeft(conn.peer);
        this.broadcastLobbyState();
      });
    });

    peer.on('error', (err) => {
      this.callbacks.onStatusChange(`Connection error: ${err.type || err.message}`, true);
    });
  }

  joinRoom(
    rawCode: string,
    profile: {
      name: string;
      roleChoice: LobbyRoleChoice;
      copVehicleId: string;
      robberVehicleId: 'street_racer' | 'muscle_bandit';
    },
  ): void {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length < 4) {
      this.callbacks.onStatusChange('Introdu un cod valid de 4 caractere.', true);
      return;
    }

    this.disconnect();
    this.roomCode = code;
    this.isHostFlag = false;
    this.roomStatus = 'lobby';
    this.callbacks.onStatusChange(`Connecting to room ${code}...`);

    const peer = new Peer({
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      },
    });
    this.peer = peer;

    peer.on('open', (id) => {
      this.localId = id;
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        this.callbacks.onStatusChange(`Connected to room ${code}!`);
        this.sendToHost({
          type: 'hello',
          name: profile.name.trim() || 'PLAYER',
          roleChoice: profile.roleChoice,
          copVehicleId: profile.copVehicleId,
          robberVehicleId: profile.robberVehicleId,
        });
      });

      conn.on('data', (raw) => {
        this.handleGuestIncoming(raw as NetMessage);
      });

      conn.on('close', () => {
        this.callbacks.onStatusChange('Host disconnected.', true);
        this.disconnect();
      });
    });

    peer.on('error', (err) => {
      this.callbacks.onStatusChange(
        err.type === 'peer-unavailable'
          ? `Camera ${code} nu a fost găsită.`
          : `Connection error: ${err.type || err.message}`,
        true,
      );
    });
  }

  updateLocalProfile(patch: {
    roleChoice?: LobbyRoleChoice;
    copVehicleId?: string;
    robberVehicleId?: 'street_racer' | 'muscle_bandit';
  }): void {
    if (this.isHostFlag) {
      const me = this.players.find((p) => p.id === this.localId);
      if (me) {
        if (patch.roleChoice) me.roleChoice = patch.roleChoice;
        if (patch.copVehicleId) me.copVehicleId = patch.copVehicleId;
        if (patch.robberVehicleId) me.robberVehicleId = patch.robberVehicleId;
        this.broadcastLobbyState();
      }
    } else {
      this.sendToHost({ type: 'update_profile', ...patch });
    }
  }

  updateRoomConfig(patch: Partial<RoomConfig>): void {
    if (!this.isHostFlag) return;
    this.config = { ...this.config, ...patch };
    this.broadcastLobbyState();
  }

  setReady(ready: boolean): void {
    if (!this.isConnected()) return;
    if (this.isHostFlag) {
      const me = this.players.find((p) => p.id === this.localId);
      if (me) {
        me.ready = ready;
        this.broadcastLobbyState();
      }
    } else {
      this.sendToHost({ type: 'set_ready', ready });
    }
  }

  sendChat(rawText: string): boolean {
    if (!this.isConnected()) return false;
    const now = performance.now();
    if (now - this.lastChatSentAt < 650) return false;
    const clean = rawText.replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!clean) return false;
    this.lastChatSentAt = now;

    const me = this.players.find((p) => p.id === this.localId);
    const msg: ChatNetMessage = {
      senderId: this.localId,
      senderName: me?.name ?? 'PLAYER',
      role: me?.roleChoice ?? 'auto',
      text: clean,
      ts: Date.now(),
    };
    const packet: NetMessage = { type: 'chat', msg };
    if (this.isHostFlag) {
      this.broadcastFromHost(packet);
      this.callbacks.onChatMessage(msg);
    } else {
      this.sendToHost(packet);
    }
    return true;
  }

  startMatch(): void {
    if (!this.isHostFlag || this.players.length === 0) return;
    this.roomStatus = 'playing';
    const spawns = buildCopsRobbersSpawns(this.players);
    for (const sp of spawns) {
      const p = this.players.find((pl) => pl.id === sp.id);
      if (p) p.assignedRole = sp.role;
    }
    const msg: NetMessage = {
      type: 'match_start',
      config: this.config,
      spawns,
    };
    this.broadcastFromHost(msg);
    this.callbacks.onMatchStart(this.config, spawns, this.localId);
  }

  sendPlayerState(state: PlayerNetState): void {
    const msg: NetMessage = { type: 'player_state', state };
    if (this.isHostFlag) {
      this.broadcastFromHost(msg);
    } else {
      this.sendToHost(msg);
    }
  }

  sendCombatHit(hit: CombatHitEvent): void {
    const msg: NetMessage = { type: 'combat_hit', hit };
    if (this.isHostFlag) {
      this.broadcastFromHost(msg);
      this.callbacks.onCombatHit(hit);
    } else {
      this.sendToHost(msg);
    }
  }

  sendGadgetEvent(event: GadgetNetEvent): void {
    const msg: NetMessage = { type: 'gadget_event', event };
    if (this.isHostFlag) {
      this.broadcastFromHost(msg);
    } else {
      this.sendToHost(msg);
    }
  }

  broadcastMatchEnd(result: Omit<MatchEndPayload, 'scoreboard'>): void {
    if (!this.isHostFlag) return;
    this.roomStatus = 'lobby';
    this.scoreboard.roundsPlayed += 1;
    if (result.winner === 'cops') this.scoreboard.copsWins += 1;
    else this.scoreboard.robbersWins += 1;

    const payload: MatchEndPayload = {
      ...result,
      scoreboard: {
        ...this.scoreboard,
        takedowns: { ...this.scoreboard.takedowns },
      },
    };
    this.broadcastFromHost({ type: 'match_end', result: payload });
    this.broadcastLobbyState();
    this.callbacks.onMatchEnd(payload);
  }

  sendTakedownEvent(killerId: string, killerName: string): void {
    if (!this.isConnected()) return;
    if (this.isHostFlag) {
      this.recordHostTakedown(killerId, killerName);
    } else {
      this.sendToHost({ type: 'takedown_event', killerId, killerName });
    }
  }

  private recordHostTakedown(killerId: string, killerName: string): void {
    if (!killerId) return;
    const prev = this.scoreboard.takedowns[killerId];
    this.scoreboard.takedowns[killerId] = {
      name: killerName.slice(0, 12) || prev?.name || 'PLAYER',
      count: (prev?.count ?? 0) + 1,
    };
  }

  returnToLobby(swapRoles = false): void {
    if (!this.isHostFlag) return;
    this.roomStatus = 'lobby';
    for (const p of this.players) {
      if (swapRoles) {
        p.roleChoice = p.assignedRole === 'robber' ? 'cop' : 'robber';
        p.assignedRole = p.roleChoice;
      }
      p.ready = p.isHost;
    }
    this.broadcastFromHost({ type: 'return_lobby', swapRoles });
    this.broadcastLobbyState();
    this.callbacks.onReturnLobby();
  }

  disconnect(): void {
    for (const conn of this.guestConns.values()) {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    this.guestConns.clear();
    if (this.hostConn) {
      try {
        this.hostConn.close();
      } catch {
        // ignore
      }
      this.hostConn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.roomCode = '';
    this.localId = '';
    this.isHostFlag = false;
    this.roomStatus = 'lobby';
    this.players = [];
    this.scoreboard = createEmptyScoreboard();
  }

  private sendToHost(msg: NetMessage): void {
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(msg);
    }
  }

  private broadcastFromHost(msg: NetMessage, excludePeerId?: string): void {
    for (const [peerId, conn] of this.guestConns.entries()) {
      if (peerId === excludePeerId) continue;
      if (conn.open) {
        conn.send(msg);
      }
    }
  }

  private broadcastLobbyState(): void {
    this.emitLobbyUpdate();
    this.broadcastFromHost({
      type: 'lobby_state',
      roomCode: this.roomCode,
      config: this.config,
      players: this.players,
      status: this.roomStatus,
      scoreboard: this.scoreboard,
    });
  }

  private emitLobbyUpdate(): void {
    this.callbacks.onLobbyUpdated({
      roomCode: this.roomCode,
      isHost: this.isHostFlag,
      localId: this.localId,
      config: this.config,
      players: this.players,
      status: this.roomStatus,
      scoreboard: this.scoreboard,
    });
  }

  private handleHostIncoming(conn: DataConnection, msg: NetMessage): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'hello') {
      const existing = this.players.find((p) => p.id === conn.peer);
      if (!existing) {
        const safeName = String(msg.name ?? '')
          .replace(/[^A-Za-z0-9 _.-]/g, '')
          .trim()
          .slice(0, 12);
        this.players.push({
          id: conn.peer,
          name: safeName || 'PLAYER',
          roleChoice: msg.roleChoice,
          assignedRole: msg.roleChoice === 'robber' ? 'robber' : 'cop',
          copVehicleId: msg.copVehicleId,
          robberVehicleId: msg.robberVehicleId,
          isHost: false,
          ready: false,
        });
      }
      this.broadcastLobbyState();
    } else if (msg.type === 'update_profile') {
      const p = this.players.find((pl) => pl.id === conn.peer);
      if (p) {
        if (msg.roleChoice) p.roleChoice = msg.roleChoice;
        if (msg.copVehicleId) p.copVehicleId = msg.copVehicleId;
        if (msg.robberVehicleId) p.robberVehicleId = msg.robberVehicleId;
        p.ready = false;
        this.broadcastLobbyState();
      }
    } else if (msg.type === 'set_ready') {
      const p = this.players.find((pl) => pl.id === conn.peer);
      if (p) {
        p.ready = Boolean(msg.ready);
        this.broadcastLobbyState();
      }
    } else if (msg.type === 'chat') {
      const sender = this.players.find((pl) => pl.id === conn.peer);
      const cleanText = String(msg.msg?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!cleanText) return;
      const safeChat: ChatNetMessage = {
        senderId: conn.peer,
        senderName: sender?.name ?? 'PLAYER',
        role: sender?.roleChoice ?? 'auto',
        text: cleanText,
        ts: Date.now(),
      };
      this.callbacks.onChatMessage(safeChat);
      this.broadcastFromHost({ type: 'chat', msg: safeChat });
    } else if (msg.type === 'takedown_event') {
      const killer = this.players.find((pl) => pl.id === msg.killerId);
      this.recordHostTakedown(msg.killerId, killer?.name ?? msg.killerName ?? 'PLAYER');
    } else if (msg.type === 'player_state') {
      this.callbacks.onRemoteState(msg.state);
      this.broadcastFromHost(msg, conn.peer);
    } else if (msg.type === 'combat_hit') {
      this.callbacks.onCombatHit(msg.hit);
      this.broadcastFromHost(msg, conn.peer);
    } else if (msg.type === 'gadget_event') {
      this.callbacks.onGadgetEvent(msg.event);
      this.broadcastFromHost(msg, conn.peer);
    }
  }

  private handleGuestIncoming(msg: NetMessage): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'lobby_state') {
      this.roomCode = msg.roomCode;
      this.config = msg.config;
      this.players = msg.players;
      this.roomStatus = msg.status;
      if (msg.scoreboard) this.scoreboard = msg.scoreboard;
      this.emitLobbyUpdate();
    } else if (msg.type === 'match_start') {
      this.roomStatus = 'playing';
      this.callbacks.onMatchStart(msg.config, msg.spawns, this.localId);
    } else if (msg.type === 'player_state') {
      if (msg.state.id !== this.localId) {
        this.callbacks.onRemoteState(msg.state);
      }
    } else if (msg.type === 'combat_hit') {
      this.callbacks.onCombatHit(msg.hit);
    } else if (msg.type === 'gadget_event') {
      if (msg.event.senderId !== this.localId) {
        this.callbacks.onGadgetEvent(msg.event);
      }
    } else if (msg.type === 'match_end') {
      this.roomStatus = 'lobby';
      if (msg.result.scoreboard) this.scoreboard = msg.result.scoreboard;
      this.callbacks.onMatchEnd(msg.result);
    } else if (msg.type === 'return_lobby') {
      this.roomStatus = 'lobby';
      this.callbacks.onReturnLobby();
    } else if (msg.type === 'chat') {
      this.callbacks.onChatMessage(msg.msg);
    }
  }
}
