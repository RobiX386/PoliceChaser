import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  BOOST_CONFIG,
  CHASE_CONFIG,
  FIXED_DT,
  MAX_FRAME_DT,
  RAMMING_CONFIG,
} from '../data/constants';
import { POLICE_VEHICLES, SUSPECT_VEHICLES, type VehicleConfig } from '../data/vehicles';
import {
  CAMPAIGN_MISSIONS,
  STORY_CHAPTERS,
  evaluateMissionStars,
  type EnemyGadgetKind,
  type ExtractionPointDef,
  type MissionDef,
  type SuspectSpawnSpec,
} from '../data/missions';
import { getRankForXp } from '../data/ranks';
import { ProgressionStore } from '../gameplay/Progression';
import { EventBus } from './EventBus';
import { InputManager } from './InputManager';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { ArcadeVehicle } from '../physics/ArcadeVehicle';
import { calculateRammingDamage } from '../physics/DamageSystem';
import { createMasterCityBlueprint } from '../world/map/MasterPlanAdapter';
import { buildMasterPlan3DCity } from '../world/map/MasterPlan3DCompiler';
import type { CityBlueprint } from '../world/map/CityBlueprint';
import type { OpenWorldCity } from '../world/map/OrganicCityBuilder';
import { LightingManager } from '../world/LightingManager';
import { createCityTexturePack, type CityTexturePack } from '../rendering/ProceduralTextures';
import { createVehicleVisual, type VehicleVisual } from '../entities/VehicleFactory';
import { SuspectAI, type ConvoyLeaderInfo } from '../entities/SuspectAI';
import { TrafficManager } from '../entities/TrafficManager';
import { BackupManager } from '../entities/BackupAI';
import { AbilitySystem } from '../gameplay/AbilitySystem';
import { TacticalWorldSystem } from '../gameplay/TacticalWorldSystem';
import { EnemyGadgetSystem } from '../gameplay/EnemyGadgetSystem';
import { updateEscapeTimerState } from '../gameplay/ChaseRules';
import { HelicopterCamera, type CutsceneShot } from '../rendering/HelicopterCamera';
import { VFXManager } from '../rendering/VFXManager';
import { WeatherManager } from '../rendering/WeatherManager';
import { AudioEngine } from '../audio/AudioEngine';
import { Minimap } from '../ui/Minimap';
import { FullMap } from '../ui/FullMap';
import { MissionMenu } from '../ui/MissionMenu';
import { GarageMenu } from '../ui/GarageMenu';
import { MainMenu } from '../ui/MainMenu';
import { PauseMenu } from '../ui/PauseMenu';
import { SettingsMenu, type GraphicsQuality, type GraphicsSettings } from '../ui/SettingsMenu';
import { DevMenu } from '../ui/DevMenu';
import { MultiplayerLobby } from '../ui/MultiplayerLobby';
import { HUD, type GameMode } from '../ui/HUD';
import { MultiplayerClient } from '../net/MultiplayerClient';
import { RemotePlayerManager, type RemotePlayerEntity } from '../net/RemotePlayerManager';
import type {
  CombatHitEvent,
  GadgetNetEvent,
  MatchEndPayload,
  MatchRole,
  MatchSpawnAssignment,
  RoomConfig,
} from '../net/MultiplayerTypes';
import type { RoadNode } from '../world/RoadGraph';

interface ActiveSuspect {
  id: string;
  vehicleId: SuspectSpawnSpec['vehicleId'];
  name: string;
  primaryColor: number;
  vehicle: ArcadeVehicle;
  visual: VehicleVisual;
  ai: SuspectAI;
  hp: number;
  maxHp: number;
  xpReward: number;
  alive: boolean;
  hitCooldown: number;
  empTimer: number;
  spikeTimer: number;
  adrenalineTimer: number;
  heavyPlating: boolean;
  gadgets: EnemyGadgetKind[];
  gadgetCooldown: number;
}

export class GameEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly scene: THREE.Scene;
  private readonly events = new EventBus();
  private readonly input = new InputManager();
  private readonly audio = new AudioEngine();
  private readonly vfx = new VFXManager();
  private readonly weather = new WeatherManager();
  private readonly abilitySystem = new AbilitySystem();
  private readonly tactical = new TacticalWorldSystem();
  private readonly enemyGadgets = new EnemyGadgetSystem();
  private readonly backupManager = new BackupManager();
  private readonly progression = new ProgressionStore();
  private readonly camera: HelicopterCamera;
  private readonly projVec = new THREE.Vector3();

  private readonly blueprint: CityBlueprint = createMasterCityBlueprint();
  private textures!: CityTexturePack;
  private physics!: PhysicsWorld;
  private world!: OpenWorldCity;
  private lighting!: LightingManager;
  private traffic!: TrafficManager;

  private currentVehicleConfig: VehicleConfig = POLICE_VEHICLES.patrol_t1;
  private playerVehicle!: ArcadeVehicle;
  private playerVisual!: VehicleVisual;
  private playerHp = POLICE_VEHICLES.patrol_t1.maxHp;

  private activeMission: MissionDef = CAMPAIGN_MISSIONS[0];
  private activeExtraction: ExtractionPointDef | null = null;
  private extractionBeacon!: THREE.Group;
  private phase2Triggered = false;
  private fallbackExtractionTriggered = false;
  private midRadioSent = false;
  private missionStats = {
    stuntJumps: 0,
    explosiveHits: 0,
    roadblockAssists: 0,
    nearMisses: 0,
  };
  private suspects: ActiveSuspect[] = [];

  private minimap!: Minimap;
  private fullMap!: FullMap;
  private missionMenu!: MissionMenu;
  private garageMenu!: GarageMenu;
  private mainMenu!: MainMenu;
  private pauseMenu!: PauseMenu;
  private settingsMenu!: SettingsMenu;
  private mpLobby!: MultiplayerLobby;
  private devMenu!: DevMenu;
  private hud!: HUD;
  private menuReturnTarget: 'main' | 'pause' | 'game' = 'main';

  // Multiplayer (PeerJS WebRTC Cops vs. Robbers)
  private mpClient!: MultiplayerClient;
  private readonly remotePlayers = new RemotePlayerManager();
  private mpLocalRole: MatchRole = 'cop';
  private mpLocalAlive = true;
  private mpLocalName = 'OFFICER';
  private mpDurationSec = 120;
  private mpSyncAccum = 0;
  private mpRobberGadgetCooldown = 0;
  private mpRobberNextGadget: 'oil_slick' | 'smoke_screen' = 'oil_slick';
  private mpEmpStunTimer = 0;
  private mpSpikeStunTimer = 0;
  private mpCountdownTimer = 0;
  private mpCopHoldTimer = 0;
  private mpLastCountdownNum = 0;
  private unstuckCooldown = 0;
  private mpMatchActive = false;

  // Persisted graphics preferences (auto-tuned for Mobile vs Laptop!)
  private graphics: GraphicsSettings = {
    quality: 'medium',
    bloomEnabled: false,
    shadowsEnabled: true,
    rainEffectsEnabled: true,
  };
  private minimapAccum = 0;

  // Game mode & GPS state
  private mode: GameMode = 'pursuit';
  private customWaypoint: { x: number; z: number } | null = null;
  private gpsPath: RoadNode[] = [];
  private gpsRecalcTimer = 0;
  private repairCooldown = 0;

  // Chase & session state
  private sirensOn = true;
  private debugVisible = false;
  private escapeTimer = 0;
  private reacquireGraceTimer = 0;
  private prevNearestSuspectDist = Infinity;
  private chaseElapsed = 0;
  private chaseState: 'active' | 'takedown' | 'wrecked' | 'escaped' = 'active';
  private slowMoTimer = 0;
  private smokeTimer = 0;
  private backupHitCooldown = 0;
  private foliageFxCooldown = 0;
  private oilSlipTimer = 0;
  private oilSlipDir = 1;
  private lightningTimer = 10;
  private lightningFlash = 0;

  // Live 360° Main Menu Hero Car Showcase over Bayview City (completely separate from live gameplay!)
  private menuShowcaseCar: VehicleVisual | null = null;
  private menuShowcaseVehicleId = '';
  private menuShowcaseActive = false;
  private menuShowcaseTime = 0;
  private savedLightingBeforeMenu: 'day' | 'sunset' | 'night' = 'day';
  private savedRainBeforeMenu = false;

  // Timing
  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private simTime = 0;
  private fpsSmooth = 60;

  constructor(canvas: HTMLCanvasElement, hudRoot: HTMLElement) {
    this.loadGraphicsSettings();
    const isLow = this.graphics.quality === 'low';
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isLow,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = this.graphics.shadowsEnabled;
    this.renderer.shadowMap.type =
      this.graphics.quality === 'high' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.add(this.vfx.group);
    this.weather.setQuality(this.graphics.quality);
    this.scene.add(this.weather.group);
    this.scene.add(this.abilitySystem.group);
    this.scene.add(this.tactical.group);
    this.scene.add(this.enemyGadgets.group);
    this.scene.add(this.backupManager.group);
    this.scene.add(this.remotePlayers.group);
    this.extractionBeacon = this.createExtractionBeacon();
    this.extractionBeacon.visible = false;
    this.scene.add(this.extractionBeacon);
    this.camera = new HelicopterCamera(window.innerWidth / window.innerHeight);

    // Half-resolution UnrealBloomPass (only executed when bloomEnabled === true; bypassed completely when OFF!)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(256, window.innerWidth * 0.5), Math.max(256, window.innerHeight * 0.5)),
      0.22,
      0.35,
      1.05,
    );
    this.bloomPass.enabled = this.graphics.bloomEnabled;
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.minimap = new Minimap(this.blueprint, 180);
    this.fullMap = new FullMap(
      this.blueprint,
      (wx, wz) => {
        this.audio.playUiClick();
        this.customWaypoint = { x: wx, z: wz };
        this.recalculateGps();
        this.hud.showBanner('GPS WAYPOINT SET', 'info', 1.1);
      },
      () => {
        this.audio.playUiClick();
        this.customWaypoint = null;
        this.recalculateGps();
      },
      () => {
        this.audio.playUiClick();
        this.fullMap.setVisible(false);
      },
    );

    this.garageMenu = new GarageMenu(
      this.progression,
      (vehicleId) => this.switchPlayerVehicle(vehicleId),
      () => {
        this.audio.playUiClick();
        this.returnFromSubMenu();
      },
    );

    this.missionMenu = new MissionMenu(
      this.progression,
      (mission) => {
        this.audio.playUiClick();
        this.menuReturnTarget = 'game';
        this.startMission(mission);
      },
      () => {
        this.audio.playUiClick();
        this.returnFromSubMenu();
      },
    );

    this.settingsMenu = new SettingsMenu(this.audio, {
      getGraphics: () => ({ ...this.graphics }),
      onSetQuality: (quality) => {
        this.applyQualityPreset(quality);
        this.saveGraphicsSettings();
      },
      onSetBloom: (enabled) => {
        this.graphics.bloomEnabled = enabled;
        this.bloomPass.enabled = enabled;
        this.saveGraphicsSettings();
      },
      onSetShadows: (enabled) => {
        this.graphics.shadowsEnabled = enabled;
        this.renderer.shadowMap.enabled = enabled;
        if (this.lighting) this.lighting.setShadowsEnabled(enabled);
        this.saveGraphicsSettings();
      },
      onSetRainEffects: (enabled) => {
        this.graphics.rainEffectsEnabled = enabled;
        const shouldRain = enabled && Boolean(this.activeMission.rain) && this.mode === 'pursuit';
        this.weather.setRain(shouldRain);
        this.audio.setRainAmbience(shouldRain);
        this.saveGraphicsSettings();
      },
      onResetSave: () => {
        this.progression.resetProgress();
        this.switchPlayerVehicle(this.progression.getData().selectedVehicleId);
        this.hud.showBanner('SAVE PROFILE RESET', 'info', 1.4);
      },
      onClose: () => {
        this.returnFromSubMenu();
      },
    });

    this.devMenu = new DevMenu({
      getState: () => ({
        lighting: this.lighting ? this.lighting.getPreset() : 'day',
        rain: this.weather.isRaining(),
        mode: this.mode,
        debugVisible: this.debugVisible,
      }),
      onSetLighting: (preset) => {
        this.audio.playUiClick();
        this.lighting.applyPreset(preset);
        this.events.emit('lighting_changed', { preset });
        this.hud.showBanner(`TIME OF DAY: ${preset.toUpperCase()}`, 'info', 1.1);
      },
      onToggleRain: () => {
        this.audio.playUiClick();
        const nextRain = !this.weather.isRaining();
        this.weather.setRain(nextRain);
        this.audio.setRainAmbience(nextRain);
        this.hud.showBanner(nextRain ? 'WEATHER: RAINSTORM' : 'WEATHER: CLEAR', 'info', 1.1);
      },
      onSetMode: (targetMode) => {
        this.audio.playUiClick();
        if (this.mode !== targetMode) {
          this.mainMenu.setVisible(false);
          this.pauseMenu.setVisible(false);
          this.toggleGameMode();
        }
      },
      onToggleDebug: () => {
        this.audio.playUiClick();
        this.debugVisible = !this.debugVisible;
      },
      onRepairFull: () => {
        this.audio.playRepair();
        this.playerHp = this.currentVehicleConfig.maxHp;
        this.hud.showBanner('DEV: FULL REPAIR', 'success', 1.0);
      },
      onRefillMeters: () => {
        this.audio.playUiClick();
        this.playerVehicle.boostCharge = 100;
        this.abilitySystem.setAbility(this.currentVehicleConfig.abilityId, 1);
        this.hud.showBanner('DEV: BOOST & ABILITY FULL', 'info', 1.0);
      },
      onGrantCredits: (amt) => {
        this.audio.playUiClick();
        this.progression.awardRewards(0, amt, 0);
        this.hud.showBanner(`DEV: +$${amt}`, 'success', 1.0);
      },
      onGrantXp: (amt) => {
        this.audio.playRankUp();
        this.progression.awardRewards(amt, 0, 0);
        this.hud.showBanner(`DEV: +${amt} XP`, 'success', 1.0);
      },
      onUnlockAllCars: () => {
        this.audio.playRankUp();
        this.progression.unlockAllVehicles();
        this.hud.showBanner('DEV: ALL 12 VEHICLES UNLOCKED', 'success', 1.3);
      },
      onUnlockAllMissions: () => {
        this.audio.playRankUp();
        this.progression.unlockAllMissions(CAMPAIGN_MISSIONS.map((m) => m.id));
        this.hud.showBanner('DEV: ALL 9 STORY MISSIONS UNLOCKED', 'success', 1.3);
      },
      onSpawnRoadblock: () => {
        this.audio.playUiClick();
        const pPos = this.playerVehicle.getPosition();
        const spawned = this.tactical.spawnNearestRoadblock(
          this.physics,
          pPos.x,
          pPos.z,
          this.textures.policeRoofDecal,
        );
        this.hud.showBanner(
          spawned ? `ROADBLOCK DEPLOYED: ${spawned.name.toUpperCase()}` : 'ALL ROADBLOCKS ACTIVE',
          'info',
          1.3,
        );
      },
      onTeleport: (label, x, z, yaw = 0) => {
        this.audio.playUiClick();
        const groundY = this.blueprint.getSurfaceHeightAt(x, z);
        this.playerVehicle.resetTransform(x, z, yaw, groundY);
        this.camera.snapTo(x, z);
        this.mainMenu.setVisible(false);
        this.pauseMenu.setVisible(false);
        this.hud.showBanner(`TP: ${label}`, 'info', 1.0);
      },
    });

    this.mpClient = new MultiplayerClient({
      onStatusChange: (status, isError) => {
        this.mpLobby.setStatus(status, isError);
      },
      onLobbyUpdated: (state) => {
        this.mpLobby.setLobbyState(state);
      },
      onMatchStart: (config, spawns, localId) => {
        this.startMultiplayerMatch(config, spawns, localId);
      },
      onRemoteState: (state) => {
        this.remotePlayers.applyNetState(state);
      },
      onCombatHit: (hit) => {
        this.handleIncomingCombatHit(hit);
      },
      onGadgetEvent: (event) => {
        this.handleIncomingGadgetEvent(event);
      },
      onMatchEnd: (result) => {
        this.handleMultiplayerMatchEnd(result);
      },
      onReturnLobby: () => {
        this.openMultiplayerLobbyFromMatch();
      },
      onChatMessage: (msg) => {
        this.mpLobby.appendChatMessage(msg);
        if (this.mode === 'multiplayer' && !this.mpLobby.isVisible()) {
          this.hud.pushMultiplayerChat(msg.senderName, msg.text, msg.role);
          this.audio.playUiClick();
        }
      },
      onPeerLeft: (peerId) => {
        this.remotePlayers.removePlayer(peerId, this.physics);
        if (this.mode === 'multiplayer' && this.mpMatchActive) {
          this.hud.showBanner('PLAYER LEFT THE MATCH', 'info', 1.5);
        }
      },
    });

    this.mpLobby = new MultiplayerLobby({
      getSelectedCopVehicleId: () => this.progression.getSelectedVehicle().id,
      onCreateRoom: (profile) => {
        this.audio.playUiClick();
        this.mpLocalName = profile.name;
        this.mpClient.createRoom(profile);
      },
      onJoinRoom: (code, profile) => {
        this.audio.playUiClick();
        this.mpLocalName = profile.name;
        this.mpClient.joinRoom(code, profile);
      },
      onUpdateProfile: (patch) => {
        this.audio.playUiClick();
        this.mpClient.updateLocalProfile(patch);
      },
      onUpdateConfig: (patch) => {
        this.audio.playUiClick();
        this.mpClient.updateRoomConfig(patch);
      },
      onSetReady: (ready) => {
        this.audio.playUiClick();
        this.mpClient.setReady(ready);
      },
      onSendChat: (text) => {
        if (this.mpClient.sendChat(text)) {
          this.audio.playUiClick();
        }
      },
      onStartMatch: () => {
        this.audio.playUiClick();
        this.mpClient.startMatch();
      },
      onLeaveRoom: () => {
        this.audio.playUiClick();
        this.mpClient.disconnect();
        this.mpLobby.clearRoom();
        this.mpLobby.setStatus('Ai ieșit din cameră.');
      },
      onClose: () => {
        this.audio.playUiClick();
        this.mpLobby.setVisible(false);
        this.returnFromSubMenu();
      },
    });

    this.pauseMenu = new PauseMenu({
      getContext: () => ({
        mode: this.mode,
        subtitle:
          this.mode === 'multiplayer'
            ? `COPS VS ROBBERS · ROOM ${this.mpClient.getRoomCode() || 'P2P'}`
            : this.mode === 'pursuit'
              ? `#0${this.activeMission.number} · ${this.activeMission.title}`
              : 'FREE ROAM PATROL',
      }),
      onResume: () => {
        this.audio.playUiClick();
      },
      onUnstuck: () => {
        this.audio.playUiClick();
        this.unstuckPlayerToNearestRoad();
      },
      onRestart: () => {
        this.audio.playUiClick();
        if (this.mode === 'multiplayer') {
          if (this.mpClient.isHost()) {
            this.mpClient.returnToLobby(false);
          } else {
            this.openMultiplayerLobbyFromMatch();
          }
        } else {
          this.startMission(this.activeMission);
        }
      },
      onOpenGarage: () => {
        this.audio.playUiClick();
        this.menuReturnTarget = 'pause';
        this.garageMenu.setVisible(true);
      },
      onOpenMissions: () => {
        this.audio.playUiClick();
        this.menuReturnTarget = 'pause';
        this.missionMenu.setVisible(true);
      },
      onOpenSettings: () => {
        this.audio.playUiClick();
        this.menuReturnTarget = 'pause';
        this.settingsMenu.setVisible(true);
      },
      onMainMenu: () => {
        this.audio.playUiClick();
        this.devMenu.setVisible(false);
        if (this.mode === 'multiplayer') {
          this.exitMultiplayerMode();
        }
        this.mainMenu.setVisible(true);
      },
    });

    this.mainMenu = new MainMenu(
      this.progression,
      () => {
        this.audio.playUiClick();
        this.devMenu.setVisible(false);
        this.pauseMenu.setVisible(false);
        this.menuReturnTarget = 'main';
        this.missionMenu.setVisible(true);
      },
      () => {
        this.audio.playUiClick();
        this.devMenu.setVisible(false);
        this.pauseMenu.setVisible(false);
        this.menuReturnTarget = 'main';
        this.mpLobby.setVisible(true);
      },
      () => {
        this.audio.playUiClick();
        this.devMenu.setVisible(false);
        this.pauseMenu.setVisible(false);
        this.menuReturnTarget = 'game';
        if (this.mode !== 'freeroam') this.toggleGameMode();
      },
      () => {
        this.audio.playUiClick();
        this.devMenu.setVisible(false);
        this.menuReturnTarget = 'main';
        this.garageMenu.setVisible(true);
      },
      () => {
        this.audio.playUiClick();
        this.devMenu.setVisible(false);
        this.menuReturnTarget = 'main';
        this.settingsMenu.setVisible(true);
      },
      () => {
        this.audio.playUiClick();
        this.devMenu.toggle();
      },
    );

    this.hud = new HUD(
      hudRoot,
      this.minimap,
      this.fullMap,
      this.missionMenu,
      this.garageMenu,
      this.mainMenu,
      this.pauseMenu,
      this.settingsMenu,
      this.mpLobby,
      this.devMenu,
      this.input,
      () => {
        this.audio.playUiClick();
        if (this.mode === 'multiplayer') {
          this.hud.hideEndModal();
          if (this.mpClient.isHost()) {
            this.mpClient.returnToLobby(true);
          } else {
            this.openMultiplayerLobbyFromMatch();
          }
        } else {
          this.startMission(this.activeMission);
        }
      },
      () => {
        this.audio.playUiClick();
        this.pauseMenu.setVisible(false);
        this.missionMenu.setVisible(false);
        this.garageMenu.setVisible(false);
        this.settingsMenu.setVisible(false);
        this.mpLobby.setVisible(false);
        this.fullMap.toggle();
      },
      () => {
        this.audio.playUiClick();
        this.fullMap.setVisible(false);
        this.pauseMenu.setVisible(false);
        this.garageMenu.setVisible(false);
        this.settingsMenu.setVisible(false);
        if (this.mode === 'multiplayer') {
          this.openMultiplayerLobbyFromMatch();
        } else {
          this.menuReturnTarget = 'game';
          this.missionMenu.setVisible(true);
        }
      },
      () => {
        this.audio.playUiClick();
        this.fullMap.setVisible(false);
        this.missionMenu.setVisible(false);
        this.garageMenu.setVisible(false);
        this.settingsMenu.setVisible(false);
        this.mpLobby.setVisible(false);
        this.pauseMenu.setVisible(!this.pauseMenu.isVisible());
      },
      () => this.triggerClassAbility(),
      () => {
        this.audio.playUiClick();
        const nextMission = CAMPAIGN_MISSIONS.find((m) => m.number === this.activeMission.number + 1);
        if (nextMission) {
          this.startMission(nextMission);
        }
      },
      () => {
        if (this.camera.isInCutscene()) {
          this.audio.playUiClick();
          this.camera.skipCutscene();
        }
      },
      (text) => {
        if (this.mpClient.sendChat(text)) {
          this.audio.playUiClick();
        }
      },
    );

    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointerdown', () => this.audio.unlock(), { once: false });
    window.addEventListener('keydown', () => this.audio.unlock(), { once: false });
  }

  async init(): Promise<void> {
    this.physics = await PhysicsWorld.create();
    this.textures = createCityTexturePack();
    this.garageMenu.setRoofDecal(this.textures.policeRoofDecal);

    const groundTileRes = this.graphics.quality === 'low' ? 1024 : 2048;
    this.world = buildMasterPlan3DCity(
      this.blueprint,
      this.textures,
      this.physics,
      this.events,
      undefined,
      groundTileRes,
    );
    this.scene.add(this.world.group);

    this.lighting = new LightingManager(this.scene, this.world.emissiveMaterials);
    this.lighting.setShadowsEnabled(this.graphics.shadowsEnabled);
    this.lighting.setShadowMapSize(this.graphics.quality === 'high' ? 2048 : 1024);

    const trafficCount = this.graphics.quality === 'low' ? 12 : this.graphics.quality === 'medium' ? 17 : 22;
    this.traffic = new TrafficManager(this.blueprint.roadGraph, this.physics, trafficCount);
    this.scene.add(this.traffic.group);

    // Prewarm the 2 pooled Backup Cruisers once so pressing [E] mid-chase never freezes or compiles shaders!
    this.backupManager.prewarm(this.physics, this.textures.policeRoofDecal);

    const initialCfg = this.progression.getSelectedVehicle();
    this.spawnPlayerVehicle(initialCfg, -146, -192, 0);

    // Capture crisp real in-game 3D screenshots for all 9 Story Mission cards!
    this.missionMenu.setThumbnails(this.captureMissionThumbnails());

    this.events.on('prop_destroyed', ({ point, color }) => {
      this.vfx.spawnSparks(point.x, point.y, point.z, 8, color);
      this.audio.playPropSmash();
    });

    this.startMission(CAMPAIGN_MISSIONS[0]);

    // Auto-open Multiplayer Lobby with prefilled code if opened via WhatsApp/share invite link (?room=XXXX)
    const roomParam = new URLSearchParams(window.location.search).get('room');
    if (roomParam && roomParam.trim().length >= 4) {
      const cleanCode = roomParam.trim().toUpperCase().slice(0, 6);
      this.mpLobby.prefillRoomCode(cleanCode);
      this.mainMenu.setVisible(false);
      this.menuReturnTarget = 'main';
      this.mpLobby.setVisible(true);
      this.mpLobby.setStatus(`Codul ${cleanCode} a fost completat automat! Apasă JOIN ROOM.`);
    }

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private spawnPlayerVehicle(
    cfg: VehicleConfig & { cooldownMultiplier?: number },
    x: number,
    z: number,
    yaw: number,
    opts?: {
      isPolice?: boolean;
      bodyStyle?: 'patrol' | 'heavy' | 'muscle' | 'hyper' | 'sedan' | 'van';
      maxHpOverride?: number;
    },
  ): void {
    if (this.playerVisual) {
      this.scene.remove(this.playerVisual.root);
    }
    if (this.playerVehicle) {
      this.physics.removeVehicleBody(this.playerVehicle.body, this.playerVehicle.collider);
    }

    const effectiveMaxHp = opts?.maxHpOverride ?? cfg.maxHp;
    this.currentVehicleConfig = { ...cfg, maxHp: effectiveMaxHp };
    const pBody = this.physics.createVehicleBody(
      'player',
      'player',
      x,
      z,
      cfg.dimensions.width,
      cfg.dimensions.height,
      cfg.dimensions.length,
      cfg.mass,
    );
    this.playerVehicle = new ArcadeVehicle(pBody.body, pBody.collider, cfg, cfg.dimensions.height * 0.5);
    this.playerVehicle.resetTransform(x, z, yaw, this.blueprint.getSurfaceHeightAt(x, z));
    this.playerVehicle.boostCharge = 100;
    this.playerHp = effectiveMaxHp;

    const isPolice = opts?.isPolice ?? true;
    this.playerVisual = createVehicleVisual({
      ...cfg.dimensions,
      primaryColor: cfg.colors.primary,
      secondaryColor: cfg.colors.secondary,
      accentColor: cfg.colors.accent,
      isPolice,
      bodyStyle: opts?.bodyStyle ?? cfg.classId,
      showHpBar: true,
      roofDecal: isPolice ? this.textures.policeRoofDecal : undefined,
      enableDynamicLights: isPolice && this.graphics.quality !== 'low',
    });
    this.scene.add(this.playerVisual.root);

    this.abilitySystem.setAbility(cfg.abilityId, cfg.cooldownMultiplier ?? 1);
  }

  private isMobileDevice(): boolean {
    return (
      window.matchMedia('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && window.innerWidth < 1024)
    );
  }

  private getTargetPixelRatio(): number {
    const dpr = window.devicePixelRatio || 1;
    const mobile = this.isMobileDevice();
    if (this.graphics.quality === 'low') return Math.min(dpr, mobile ? 1.25 : 1.0);
    if (this.graphics.quality === 'medium') return Math.min(dpr, mobile ? 1.85 : 1.35);
    return Math.min(dpr, mobile ? 2.25 : 1.75);
  }

  private applyQualityPreset(quality: GraphicsQuality): void {
    this.graphics.quality = quality;
    if (quality === 'low') {
      this.graphics.bloomEnabled = false;
      this.graphics.shadowsEnabled = false;
    } else if (quality === 'medium') {
      this.graphics.bloomEnabled = false;
      this.graphics.shadowsEnabled = true;
    } else {
      this.graphics.bloomEnabled = true;
      this.graphics.shadowsEnabled = true;
    }

    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass.setSize(
      Math.max(256, window.innerWidth * 0.5),
      Math.max(256, window.innerHeight * 0.5),
    );
    this.bloomPass.enabled = this.graphics.bloomEnabled;
    this.renderer.shadowMap.enabled = this.graphics.shadowsEnabled;
    this.weather.setQuality(quality);
    if (this.lighting) {
      this.lighting.setShadowsEnabled(this.graphics.shadowsEnabled);
      this.lighting.setShadowMapSize(quality === 'high' ? 2048 : 1024);
    }
  }

  private loadGraphicsSettings(): void {
    // Default to MEDIUM on both Mobile and Desktop (sharp 2048px roads, antialiasing, shadows & siren lights!)
    const defaultQuality: GraphicsQuality = 'medium';
    this.graphics = {
      quality: defaultQuality,
      bloomEnabled: false,
      shadowsEnabled: true,
      rainEffectsEnabled: true,
    };
    try {
      const raw = localStorage.getItem('police_chaser_gfx_v2');
      if (!raw) return;
      const p = JSON.parse(raw) as Partial<GraphicsSettings>;
      if (p.quality === 'low' || p.quality === 'medium' || p.quality === 'high') {
        this.graphics.quality = p.quality;
      }
      if (typeof p.bloomEnabled === 'boolean') this.graphics.bloomEnabled = p.bloomEnabled;
      if (typeof p.shadowsEnabled === 'boolean') this.graphics.shadowsEnabled = p.shadowsEnabled;
      if (typeof p.rainEffectsEnabled === 'boolean') this.graphics.rainEffectsEnabled = p.rainEffectsEnabled;
    } catch {
      // ignore
    }
  }

  private saveGraphicsSettings(): void {
    try {
      localStorage.setItem('police_chaser_gfx_v2', JSON.stringify(this.graphics));
    } catch {
      // ignore
    }
  }

  private switchPlayerVehicle(vehicleId: string): void {
    const cfg = POLICE_VEHICLES[vehicleId];
    if (!cfg) return;
    this.audio.playUiClick();
    const pos = this.playerVehicle.getPosition();
    const yaw = this.playerVehicle.getYaw();
    this.spawnPlayerVehicle(cfg, pos.x, pos.z, yaw);
    this.hud.showBanner(`EQUIPPED: ${cfg.name.toUpperCase()}`, 'info', 1.5);
  }

  private clearSuspects(): void {
    for (const s of this.suspects) {
      this.scene.remove(s.visual.root);
      this.physics.removeVehicleBody(s.vehicle.body, s.vehicle.collider);
    }
    this.suspects = [];
  }

  private createExtractionBeacon(): THREE.Group {
    const g = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 6.2, 26, 20, 1, true), beamMat);
    beam.position.y = 13;
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(6.0, 7.6, 32), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.12;
    g.add(beam, ring);
    return g;
  }

  private setActiveExtraction(ex: ExtractionPointDef | null): void {
    this.activeExtraction = ex;
    if (ex) {
      const gy = this.blueprint.getSurfaceHeightAt(ex.x, ex.z);
      this.extractionBeacon.position.set(ex.x, gy, ex.z);
      this.extractionBeacon.visible = true;
    } else {
      this.extractionBeacon.visible = false;
    }
  }

  private triggerRadio(callsign: string, text: string): void {
    this.audio.playRadioChirp();
    this.hud.showRadioComm(callsign, text, 5.4);
  }

  private isBonusObjectiveMet(hpRatio: number): boolean {
    const b = this.activeMission.bonusObjective;
    switch (b.kind) {
      case 'high_armor':
        return hpRatio >= (b.threshold ?? 0.5);
      case 'stunt_jump':
        return this.missionStats.stuntJumps >= 1;
      case 'explosive_hit':
        return this.missionStats.explosiveHits >= 1;
      case 'roadblock_or_fast':
        return this.missionStats.roadblockAssists >= 1 || this.chaseElapsed <= (b.threshold ?? 50);
      case 'near_miss_pack':
        return this.missionStats.nearMisses >= (b.threshold ?? 3);
      case 'speed_clear':
        return this.chaseElapsed <= (b.threshold ?? this.activeMission.parTimeSec);
      default:
        return false;
    }
  }

  private spawnSuspectSpec(spec: SuspectSpawnSpec, idx: number): ActiveSuspect {
    const sCfg = SUSPECT_VEHICLES[spec.vehicleId];
    const id = `suspect_${idx}_${spec.isBoss ? 'boss' : 'unit'}`;
    const hpMult = spec.hpMultiplier ?? 1;
    const spdMult = spec.speedMultiplier ?? 1;
    const maxHp = Math.round(sCfg.maxHp * hpMult);

    const sBody = this.physics.createVehicleBody(
      id,
      'suspect',
      spec.x,
      spec.z,
      sCfg.dimensions.width,
      sCfg.dimensions.height,
      sCfg.dimensions.length,
      sCfg.mass * (spec.isBoss ? 1.25 : 1),
    );
    const vehicle = new ArcadeVehicle(
      sBody.body,
      sBody.collider,
      {
        ...sCfg,
        maxSpeed: sCfg.maxSpeed * spdMult,
        acceleration: sCfg.acceleration * spdMult,
        brakeForce: 32,
        reverseSpeed: 10,
        driftGrip: 2.6,
        driftTurnBoost: 1.25,
      },
      sCfg.dimensions.height * 0.5,
    );
    const spawnGroundY = this.blueprint.getSurfaceHeightAt(spec.x, spec.z);
    vehicle.resetTransform(spec.x, spec.z, spec.yaw, spawnGroundY);

    const primaryColor = spec.isBoss ? 0x991b1b : sCfg.colors.primary;
    const visual = createVehicleVisual({
      ...sCfg.dimensions,
      primaryColor,
      secondaryColor: spec.isBoss ? 0x090b10 : sCfg.colors.secondary,
      accentColor: spec.isBoss ? 0xfacc15 : sCfg.colors.accent,
      isPolice: false,
      bodyStyle: spec.vehicleId === 'armored_van' ? 'van' : spec.vehicleId === 'muscle_bandit' ? 'muscle' : 'sedan',
      isSuspect: true,
      showHpBar: true,
    });
    this.scene.add(visual.root);

    const ai = new SuspectAI(this.blueprint.roadGraph, spec.vehicleId);
    ai.reset(spec.x, spec.z, spawnGroundY);

    const entry: ActiveSuspect = {
      id,
      vehicleId: spec.vehicleId,
      name: spec.codename ? `${spec.codename} (${sCfg.name})` : sCfg.name,
      primaryColor,
      vehicle,
      visual,
      ai,
      hp: maxHp,
      maxHp,
      xpReward: Math.round(sCfg.xpReward * (spec.isBoss ? 2.5 : 1)),
      alive: true,
      hitCooldown: 0,
      empTimer: 0,
      spikeTimer: 0,
      adrenalineTimer: 0,
      heavyPlating: Boolean(spec.heavyPlating),
      gadgets: spec.gadgets ? [...spec.gadgets] : [],
      gadgetCooldown: 6.5 + idx * 2.5,
    };
    this.suspects.push(entry);
    return entry;
  }

  private playMissionIntroCutscene(mission: MissionDef): void {
    const leadSpec = mission.suspects[0];
    const leadY = this.blueprint.getSurfaceHeightAt(leadSpec.x, leadSpec.z);
    const pY = this.blueprint.getSurfaceHeightAt(mission.playerSpawn.x, mission.playerSpawn.z);

    const shots: CutsceneShot[] = [
      {
        x: leadSpec.x,
        y: leadY,
        z: leadSpec.z,
        distance: 25,
        orbitStart: -0.55,
        orbitEnd: 0.45,
        duration: 1.55,
        kicker: `CASE 0${mission.number} // WANTED: ${mission.codename}`,
        title: mission.title.toUpperCase(),
        subtitle: mission.briefing,
      },
    ];

    if (mission.extractionPoint) {
      const ex = mission.extractionPoint;
      const exY = this.blueprint.getSurfaceHeightAt(ex.x, ex.z);
      shots.push({
        x: ex.x,
        y: exY,
        z: ex.z,
        distance: 32,
        orbitStart: 0.25,
        orbitEnd: -0.25,
        duration: 1.2,
        kicker: 'EXTRACTION ALERT',
        title: ex.label,
        subtitle: 'Interceptează suspectul înainte să ajungă aici!',
      });
    }

    shots.push({
      x: mission.playerSpawn.x,
      y: pY,
      z: mission.playerSpawn.z,
      distance: 38,
      orbitStart: 0.18,
      orbitEnd: 0,
      duration: 0.9,
      kicker: 'UNIT 080 // DEPLOYING',
      title: 'PURSUIT ENGAGED',
      subtitle: mission.featureTags.join(' · '),
    });

    this.camera.playCutscene(shots, () => {
      this.hud.setCutsceneBanner(null);
      this.hud.showBanner(`CASE 0${mission.number}: ${mission.title.toUpperCase()}`, 'info', 2.0);
      this.triggerRadio(mission.radioIntro.callsign, mission.radioIntro.text);
    });
  }

  private startMission(mission: MissionDef): void {
    this.exitMenuShowcase(false);
    if (this.mode === 'multiplayer') {
      this.exitMultiplayerMode();
    }
    this.activeMission = mission;
    this.mode = 'pursuit';
    this.traffic.group.visible = true;
    this.phase2Triggered = false;
    this.fallbackExtractionTriggered = false;
    this.midRadioSent = false;
    this.missionStats = { stuntJumps: 0, explosiveHits: 0, roadblockAssists: 0, nearMisses: 0 };
    this.clearSuspects();
    this.backupManager.clearAll(this.physics);
    this.abilitySystem.clearEffects();
    this.enemyGadgets.clearAll();
    this.oilSlipTimer = 0;
    this.tactical.resetExplosives();
    this.tactical.deployPursuitRoadblocks(
      this.physics,
      mission.playerSpawn.x,
      mission.playerSpawn.z,
      mission.roadblockCount ?? 2,
      this.textures.policeRoofDecal,
    );

    this.lighting.applyPreset(mission.lighting);
    const rainy = Boolean(mission.rain) && this.graphics.rainEffectsEnabled;
    this.weather.setRain(rainy);
    this.audio.setRainAmbience(rainy);
    this.lightningTimer = 9 + Math.random() * 6;
    this.lightningFlash = 0;
    this.setActiveExtraction(mission.extractionPoint ?? null);

    this.playerHp = this.currentVehicleConfig.maxHp;
    this.playerVehicle.boostCharge = 100;
    this.playerVehicle.resetTransform(
      mission.playerSpawn.x,
      mission.playerSpawn.z,
      mission.playerSpawn.yaw,
      this.blueprint.getSurfaceHeightAt(mission.playerSpawn.x, mission.playerSpawn.z),
    );

    mission.suspects.forEach((spec, idx) => {
      this.spawnSuspectSpec(spec, idx);
    });

    this.camera.snapTo(mission.playerSpawn.x, mission.playerSpawn.z + 12);
    this.chaseState = 'active';
    this.escapeTimer = 0;
    this.reacquireGraceTimer = 0;
    this.prevNearestSuspectDist = Infinity;
    this.chaseElapsed = 0;
    this.slowMoTimer = 0;

    this.recalculateGps();
    this.hud.hideEndModal();
    if (!this.mainMenu.isVisible()) {
      this.playMissionIntroCutscene(mission);
    } else {
      this.hud.setCutsceneBanner(null);
    }
  }

  private toggleGameMode(): void {
    this.exitMenuShowcase(false);
    if (this.mode === 'multiplayer') {
      this.exitMultiplayerMode();
    }
    if (this.mode === 'pursuit') {
      this.mode = 'freeroam';
      this.traffic.group.visible = true;
      this.chaseState = 'active';
      this.chaseElapsed = 0;
      this.escapeTimer = 0;
      this.reacquireGraceTimer = 0;
      this.prevNearestSuspectDist = Infinity;
      this.clearSuspects();
      this.backupManager.clearAll(this.physics);
      this.abilitySystem.clearEffects();
      this.enemyGadgets.clearAll();
      this.camera.skipCutscene();
      this.hud.setCutsceneBanner(null);
      this.tactical.clearRoadblocks(this.physics);
      this.tactical.resetExplosives();
      this.setActiveExtraction(null);
      this.weather.setRain(false);
      this.audio.setRainAmbience(false);
      this.hud.hideEndModal();
      this.hud.showBanner('FREE ROAM PATROL — PRESS M FOR MAP OR ESC FOR MENU', 'info', 2.2);
      this.recalculateGps();
    } else {
      this.startMission(this.activeMission);
    }
  }

  private startMultiplayerMatch(
    config: RoomConfig,
    spawns: MatchSpawnAssignment[],
    localId: string,
  ): void {
    this.exitMenuShowcase(false);
    this.mainMenu.setVisible(false);
    this.pauseMenu.setVisible(false);
    this.mpLobby.setVisible(false);
    this.fullMap.setVisible(false);
    this.missionMenu.setVisible(false);
    this.garageMenu.setVisible(false);
    this.settingsMenu.setVisible(false);
    this.camera.skipCutscene();
    this.hud.setCutsceneBanner(null);
    this.hud.hideEndModal();
    this.hud.clearMultiplayerChat();

    this.mode = 'multiplayer';
    this.mpMatchActive = true;
    this.mpDurationSec = config.durationSec;
    this.mpSyncAccum = 0;
    this.mpRobberGadgetCooldown = 0;
    this.mpRobberNextGadget = 'oil_slick';
    this.mpEmpStunTimer = 0;
    this.mpSpikeStunTimer = 0;
    this.mpCountdownTimer = 3.0;
    this.mpCopHoldTimer = 2.8;
    this.mpLastCountdownNum = 4;
    this.oilSlipTimer = 0;

    // Clear single-player entities & hide NPC traffic for zero-desync 60 FPS on phones!
    this.clearSuspects();
    this.backupManager.clearAll(this.physics);
    this.abilitySystem.clearEffects();
    this.enemyGadgets.clearAll();
    this.tactical.clearRoadblocks(this.physics);
    this.tactical.resetExplosives();
    this.setActiveExtraction(null);
    this.traffic.group.visible = false;

    this.lighting.applyPreset(config.lighting);
    this.weather.setRain(false);
    this.audio.setRainAmbience(false);

    const mySpawn = spawns.find((s) => s.id === localId) ?? spawns[0];
    if (!mySpawn) return;

    this.mpLocalRole = mySpawn.role;
    this.mpLocalAlive = true;
    this.mpLocalName = mySpawn.name;
    this.sirensOn = mySpawn.role === 'cop';

    if (mySpawn.role === 'cop') {
      const copCfg = POLICE_VEHICLES[mySpawn.vehicleId] ?? this.progression.getSelectedVehicle();
      // In PvP Multiplayer, Patrol cars use synced EMP Pulse instead of local-only AI backup cruisers
      const pvpCfg: VehicleConfig =
        copCfg.abilityId === 'backup_call' ? { ...copCfg, abilityId: 'emp_pulse' } : copCfg;
      this.spawnPlayerVehicle(pvpCfg, mySpawn.x, mySpawn.z, mySpawn.yaw, {
        isPolice: true,
        bodyStyle: copCfg.classId,
        maxHpOverride: mySpawn.maxHp,
      });
    } else {
      const rCfg = SUSPECT_VEHICLES[mySpawn.vehicleId] ?? SUSPECT_VEHICLES.street_racer;
      const robberAsVehicle: VehicleConfig = {
        id: rCfg.id,
        name: rCfg.name,
        classId: 'muscle',
        tier: 2,
        unlockRank: 1,
        price: 0,
        abilityId: 'emp_pulse',
        maxSpeed: rCfg.maxSpeed * 1.14,
        acceleration: rCfg.acceleration * 1.12,
        brakeForce: 36,
        reverseSpeed: 12,
        turnRate: rCfg.turnRate,
        grip: rCfg.grip,
        driftGrip: 2.3,
        driftTurnBoost: 1.35,
        mass: rCfg.mass,
        maxHp: mySpawn.maxHp,
        dimensions: rCfg.dimensions,
        colors: rCfg.colors,
      };
      this.spawnPlayerVehicle(robberAsVehicle, mySpawn.x, mySpawn.z, mySpawn.yaw, {
        isPolice: false,
        bodyStyle: mySpawn.vehicleId === 'muscle_bandit' ? 'muscle' : 'sedan',
        maxHpOverride: mySpawn.maxHp,
      });
    }

    this.remotePlayers.spawnFromAssignments(
      spawns,
      localId,
      this.physics,
      this.blueprint.getSurfaceHeightAt,
      this.textures.policeRoofDecal,
    );
    this.remotePlayers.group.visible = true;

    this.camera.snapTo(mySpawn.x, mySpawn.z + 10);
    this.chaseState = 'active';
    this.chaseElapsed = 0;
    this.escapeTimer = 0;
    this.slowMoTimer = 0;
    this.gpsPath = [];

    this.hud.showBanner(
      mySpawn.role === 'cop'
        ? 'GET READY! ROBBERS GET 3s HEAD START'
        : 'GET READY! ESCAPE ON GO!',
      mySpawn.role === 'cop' ? 'info' : 'hit',
      1.6,
    );
  }

  private isInRiverWater(x: number, y: number, z: number): boolean {
    // Elevated cars on bridges/highway are safely above water!
    if (y > 1.45) return false;
    // Also exempt cars driving over the two urban bridge decks
    for (const br of this.blueprint.bridges) {
      const bdx = br.end.x - br.start.x;
      const bdz = br.end.z - br.start.z;
      const bLenSq = bdx * bdx + bdz * bdz;
      if (bLenSq < 1) continue;
      const t = ((x - br.start.x) * bdx + (z - br.start.z) * bdz) / bLenSq;
      if (t >= 0.04 && t <= 0.96) {
        const perp = Math.hypot(x - (br.start.x + bdx * t), z - (br.start.z + bdz * t));
        if (perp <= br.width * 0.5 + 1.0) return false;
      }
    }
    const waterHalfW = this.blueprint.riverWidth * 0.5 - 0.8;
    const pts = this.blueprint.riverPoints;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
      if (d < waterHalfW) return true;
    }
    return false;
  }

  private unstuckPlayerToNearestRoad(bypassCooldown = false, bannerText = 'REPOSITIONED TO NEAREST ROAD'): void {
    if (!bypassCooldown && this.mode === 'multiplayer' && this.unstuckCooldown > 0) {
      this.hud.showBanner(`UNSTUCK READY IN ${Math.ceil(this.unstuckCooldown)}s`, 'info', 1.1);
      return;
    }
    const pPos = this.playerVehicle.getPosition();
    const curY = Math.max(0, pPos.y - 0.7);
    const node = this.blueprint.roadGraph.getNearestNode(pPos.x, pPos.z, curY);
    if (!node) return;

    let yaw = this.playerVehicle.getYaw();
    const firstNeighborId = node.neighbors[0];
    if (firstNeighborId) {
      const nb = this.blueprint.roadGraph.nodes.get(firstNeighborId);
      if (nb) yaw = Math.atan2(nb.x - node.x, nb.z - node.z);
    }
    const groundY = this.blueprint.getSurfaceHeightAt(node.x, node.z, node.y ?? 0);
    this.playerVehicle.resetTransform(node.x, node.z, yaw, groundY);
    this.camera.snapTo(node.x, node.z);
    if (!bypassCooldown && this.mode === 'multiplayer') this.unstuckCooldown = 6.0;
    this.hud.showBanner(bannerText, 'success', 1.25);
  }

  private openMultiplayerLobbyFromMatch(): void {
    this.mpMatchActive = false;
    this.hud.hideEndModal();
    this.pauseMenu.setVisible(false);
    this.menuReturnTarget = 'main';
    this.mpLobby.setVisible(true);
  }

  private exitMultiplayerMode(): void {
    this.mpMatchActive = false;
    this.remotePlayers.clearAll(this.physics);
    this.mpClient.disconnect();
    this.mpLobby.clearRoom();
    this.traffic.group.visible = true;
    this.mode = 'pursuit';
    // Restore player's selected police cruiser if they were driving a robber car
    const selected = this.progression.getSelectedVehicle();
    const pos = this.playerVehicle.getPosition();
    this.spawnPlayerVehicle(selected, pos.x, pos.z, this.playerVehicle.getYaw());
  }

  private getNearestRemoteTarget(px: number, pz: number): RemotePlayerEntity | undefined {
    const desiredRole: MatchRole = this.mpLocalRole === 'cop' ? 'robber' : 'cop';
    let best: RemotePlayerEntity | undefined;
    let bestDist = Infinity;
    for (const r of this.remotePlayers.getAll()) {
      if (r.role !== desiredRole) continue;
      if (desiredRole === 'robber' && !r.alive) continue;
      const d = Math.hypot(r.x - px, r.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = r;
      }
    }
    return best;
  }

  private handleMultiplayerRamCollision(
    remote: RemotePlayerEntity,
    preImpactVel?: { x: number; z: number },
  ): void {
    // Only opposing teams deal combat damage (friendly fire OFF!)
    if (remote.role === this.mpLocalRole) return;

    const pPos = this.playerVehicle.getPosition();
    const pVel = preImpactVel ?? this.playerVehicle.getVelocity();
    const juggernaut = this.mpLocalRole === 'cop' && this.abilitySystem.isJuggernautActive();

    const rFwd = { x: Math.sin(remote.yaw), z: Math.cos(remote.yaw) };
    const result = calculateRammingDamage({
      attackerPos: pPos,
      attackerVel: pVel,
      attackerMass: this.playerVehicle.params.mass * (juggernaut ? 1.55 : 1),
      attackerBoosting: this.playerVehicle.isBoosting || juggernaut,
      defenderPos: { x: remote.x, z: remote.z },
      defenderVel: { x: remote.vx, z: remote.vz },
      defenderForward: rFwd,
      defenderMass: 1.35,
    });

    // Guarantee crisp contact damage on solid scrapes/boost slams even with slight P2P jitter
    const relSpeed = Math.hypot(pVel.x - remote.vx, pVel.z - remote.vz);
    const boostMin = this.playerVehicle.isBoosting || juggernaut ? 18 : relSpeed > 6 ? 10 : 0;
    const rawDamage = Math.max(result.defenderDamage, boostMin);
    if (rawDamage <= 0) return;

    remote.hitCooldown = RAMMING_CONFIG.HIT_COOLDOWN_SEC;

    // Cops deal full ramming damage to Robbers; Robbers deal lighter defensive shoves to Cops
    const roleScale = this.mpLocalRole === 'cop' ? 1.0 : 0.45;
    const dmg = Math.max(8, Math.round(rawDamage * roleScale));
    // Optimistic local HP update so attacker sees the enemy HP bar & HUD drop immediately (0ms lag)!
    remote.hp = Math.max(0, remote.hp - dmg);

    const dx = remote.x - pPos.x;
    const dz = remote.z - pPos.z;
    const len = Math.max(0.1, Math.hypot(dx, dz));
    const push = (result.isHeavyHit || this.playerVehicle.isBoosting ? 12.5 : 7.5) * roleScale;

    this.playerVehicle.addBoostCharge(BOOST_CONFIG.HIT_CHARGE);
    const midX = (pPos.x + remote.x) * 0.5;
    const midY = Math.max(0.9, (pPos.y + remote.y) * 0.5);
    const midZ = (pPos.z + remote.z) * 0.5;
    const midGroundY = Math.max(0, midY - 0.65);
    this.vfx.spawnSparks(midX, midY, midZ, result.isHeavyHit ? 24 : 14, juggernaut ? 0xf59e0b : 0xffd166);
    this.vfx.spawnDebris(midX, midY, midZ, result.isHeavyHit ? 8 : 4, remote.primaryColor, midGroundY + 0.1);
    if (result.isHeavyHit || result.isPitManeuver || this.playerVehicle.isBoosting) {
      this.vfx.spawnShockwave(midX, midGroundY, midZ, 0x38bdf8, 5.4);
    }
    this.camera.addShake(0.28 + Math.max(0.25, result.impactIntensity) * 0.55);
    this.audio.playImpact(Math.max(0.4, result.impactIntensity));

    this.hud.showBanner(
      result.isPitManeuver ? `PIT ON ${remote.name.toUpperCase()}! -${dmg}` : `RAM HIT! -${dmg} HP`,
      'hit',
      1.05,
    );

    this.mpClient.sendCombatHit({
      attackerId: this.mpClient.getLocalId(),
      attackerName: this.mpLocalName,
      targetId: remote.id,
      damage: dmg,
      isPit: result.isPitManeuver,
      isHeavy: result.isHeavyHit || this.playerVehicle.isBoosting,
      impulseX: (dx / len) * push,
      impulseZ: (dz / len) * push,
      spin: result.isPitManeuver ? (Math.random() > 0.5 ? 1 : -1) * 5.2 : 0,
    });
  }

  private handleIncomingCombatHit(hit: CombatHitEvent): void {
    if (this.mode !== 'multiplayer' || !this.mpMatchActive) return;

    // Visual + optimistic HP feedback if a remote target was hit by someone else
    const remoteTarget = this.remotePlayers.getById(hit.targetId);
    if (remoteTarget) {
      if (hit.attackerId !== this.mpClient.getLocalId()) {
        remoteTarget.hp = Math.max(0, remoteTarget.hp - hit.damage);
      }
      this.vfx.spawnSparks(remoteTarget.x, remoteTarget.y + 0.4, remoteTarget.z, 16, 0xffd166);
      this.vfx.spawnDebris(remoteTarget.x, remoteTarget.y + 0.3, remoteTarget.z, 5, remoteTarget.primaryColor, Math.max(0.1, remoteTarget.y - 0.5));
      if (remoteTarget.hp <= 0 && remoteTarget.alive) {
        remoteTarget.alive = false;
        this.vfx.spawnTakedownExplosion(remoteTarget.x, Math.max(0, remoteTarget.y - 0.6), remoteTarget.z, remoteTarget.primaryColor);
        this.audio.playTakedownExplosion();
      }
      return;
    }

    // Apply damage + physical knockback if WE are the target!
    if (hit.targetId !== this.mpClient.getLocalId() || !this.mpLocalAlive) return;
    if (this.mpLocalRole === 'cop' && this.abilitySystem.isJuggernautActive()) {
      this.audio.playArmorClang();
      this.hud.showBanner('JUGGERNAUT BLOCKED HIT!', 'info', 0.9);
      return;
    }

    this.playerHp = Math.max(0, this.playerHp - hit.damage);
    const curV = this.playerVehicle.body.linvel();
    this.playerVehicle.body.setLinvel(
      { x: curV.x + hit.impulseX, y: curV.y, z: curV.z + hit.impulseZ },
      true,
    );
    if (hit.spin !== 0) {
      const curAng = this.playerVehicle.body.angvel().y;
      this.playerVehicle.body.setAngvel({ x: 0, y: curAng + hit.spin, z: 0 }, true);
    }

    const pPos = this.playerVehicle.getPosition();
    this.vfx.spawnSparks(pPos.x, pPos.y + 0.4, pPos.z, 18, 0xf97316);
    this.camera.addShake(0.42);
    this.audio.playImpact(hit.isHeavy ? 0.85 : 0.5);
    this.hud.showBanner(`HIT BY ${hit.attackerName.toUpperCase()}! -${hit.damage} HP`, 'hit', 1.1);

    if (this.playerHp <= 0) {
      this.mpLocalAlive = false;
      this.mpClient.sendTakedownEvent(hit.attackerId, hit.attackerName);
      this.vfx.spawnTakedownExplosion(pPos.x, Math.max(0, pPos.y - 0.6), pPos.z, this.currentVehicleConfig.colors.primary);
      this.audio.playTakedownExplosion();
      this.hud.showTakedownFlash(
        this.mpLocalRole === 'robber' ? 'BUSTED!' : 'CRUISER DISABLED!',
        `WRECKED BY ${hit.attackerName.toUpperCase()}`,
        1.6,
      );
    }
  }

  private handleIncomingGadgetEvent(ev: GadgetNetEvent): void {
    if (this.mode !== 'multiplayer' || !this.mpMatchActive) return;

    if (ev.kind === 'oil_slick') {
      this.enemyGadgets.spawnOilSlick(ev.x, ev.y, ev.z);
      this.hud.showBanner('⚠ ROBBER DROPPED OIL SLICK!', 'hit', 1.1);
    } else if (ev.kind === 'smoke_screen') {
      this.enemyGadgets.spawnSmokeCloud(ev.x, ev.y, ev.z);
      this.vfx.spawnSmoke(ev.x, ev.y + 1.0, ev.z, 6, false);
      this.hud.showBanner('⚠ ROBBER DEPLOYED SMOKE!', 'info', 1.1);
    } else if (ev.kind === 'emp') {
      this.vfx.spawnShockwave(ev.x, ev.y + 0.1, ev.z, 0x38bdf8, 26);
      this.audio.playAbility('emp_pulse');
      if (this.mpLocalRole === 'robber' && this.mpLocalAlive) {
        const pPos = this.playerVehicle.getPosition();
        if (Math.hypot(pPos.x - ev.x, pPos.z - ev.z) <= 28) {
          this.mpEmpStunTimer = 3.0;
          this.playerHp = Math.max(1, this.playerHp - 20);
          this.camera.addShake(0.45);
          this.hud.showBanner('⚡ HIT BY POLICE EMP! ENGINE STALLED (3s)', 'hit', 1.6);
        }
      }
    } else if (ev.kind === 'spike_strip') {
      this.vfx.spawnSparks(ev.x, ev.y + 0.4, ev.z, 12, 0xf97316);
      this.audio.playAbility('spike_strip');
      if (this.mpLocalRole === 'robber' && this.mpLocalAlive) {
        const pPos = this.playerVehicle.getPosition();
        if (Math.hypot(pPos.x - ev.x, pPos.z - ev.z) <= 8) {
          this.mpSpikeStunTimer = 4.0;
          this.playerHp = Math.max(1, this.playerHp - 24);
          this.playerVehicle.body.setAngvel({ x: 0, y: 6.2, z: 0 }, true);
          this.hud.showBanner('SPIKE STRIP! TIRES SHREDDED!', 'hit', 1.5);
        }
      }
    }
  }

  private handleMultiplayerMatchEnd(result: MatchEndPayload): void {
    this.mpMatchActive = false;
    this.chaseState = result.winner === 'cops' ? 'takedown' : 'escaped';
    const weWon =
      (result.winner === 'cops' && this.mpLocalRole === 'cop') ||
      (result.winner === 'robbers' && this.mpLocalRole === 'robber');

    if (weWon) {
      this.audio.playRankUp();
    } else {
      this.audio.playTakedown();
    }

    const title = result.winner === 'cops' ? 'COPS WIN!' : 'ROBBERS ESCAPE!';
    const sb = result.scoreboard;
    const topTd = sb
      ? Object.values(sb.takedowns).sort((a, b) => b.count - a.count)[0]
      : undefined;
    const scorePart = sb
      ? ` · SCOR: COPS ${sb.copsWins} — ${sb.robbersWins} ROBBERS${topTd ? ` (MVP: ${topTd.name} ${topTd.count} TD)` : ''}`
      : '';
    const hostHint = this.mpClient.isHost()
      ? 'Apasă Swap Roles & Rematch pentru runda următoare!'
      : 'Așteaptă ca Host-ul să pornească revanșa în Lobby.';
    this.hud.showEndModal(
      title,
      `${result.reason} (${result.durationSec.toFixed(1)}s)${scorePart} · ${hostHint}`,
      weWon ? 3 : 1,
      false,
      {
        secondary: 'Room Lobby',
        replay: this.mpClient.isHost() ? 'Swap Roles & Rematch' : 'Back to Lobby',
      },
    );
  }

  private getNearestAliveSuspect(px: number, pz: number): ActiveSuspect | undefined {
    let best: ActiveSuspect | undefined;
    let bestDist = Infinity;
    for (const s of this.suspects) {
      if (!s.alive) continue;
      const pos = s.vehicle.getPosition();
      const d = Math.hypot(pos.x - px, pos.z - pz);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best;
  }

  private recalculateGps(): void {
    const pPos = this.playerVehicle.getPosition();
    const startNode = this.blueprint.roadGraph.getNearestNode(pPos.x, pPos.z);
    if (!startNode) {
      this.gpsPath = [];
      return;
    }

    let target: { x: number; z: number } | null = null;
    if (this.mode === 'pursuit') {
      const nearest = this.getNearestAliveSuspect(pPos.x, pPos.z);
      if (nearest) target = nearest.vehicle.getPosition();
    } else if (this.customWaypoint) {
      target = this.customWaypoint;
    }

    if (!target) {
      this.gpsPath = [];
      return;
    }
    const goalNode = this.blueprint.roadGraph.getNearestNode(target.x, target.z);
    this.gpsPath = goalNode ? this.blueprint.roadGraph.findPath(startNode.id, goalNode.id) : [];
  }

  private triggerClassAbility(): void {
    if (this.chaseState !== 'active') return;
    const pPos = this.playerVehicle.getPosition();
    const pYaw = this.playerVehicle.getYaw();

    // Multiplayer Robber Gadget on [E]: alternates between Oil Slick & Smoke Screen!
    if (this.mode === 'multiplayer' && this.mpLocalRole === 'robber') {
      if (!this.mpLocalAlive || this.mpRobberGadgetCooldown > 0) return;
      const pFwd = this.playerVehicle.getForward();
      const dropX = pPos.x - pFwd.x * 3.8;
      const dropZ = pPos.z - pFwd.z * 3.8;
      const dropY = Math.max(0, pPos.y - 0.7);
      const kind = this.mpRobberNextGadget;
      this.mpRobberNextGadget = kind === 'oil_slick' ? 'smoke_screen' : 'oil_slick';
      this.mpRobberGadgetCooldown = 9.5;

      if (kind === 'oil_slick') {
        this.enemyGadgets.spawnOilSlick(dropX, dropY, dropZ);
        this.audio.playAbility('spike_strip');
        this.hud.showBanner('OIL SLICK DEPLOYED!', 'hit', 1.2);
      } else {
        this.enemyGadgets.spawnSmokeCloud(dropX, dropY, dropZ);
        this.vfx.spawnSmoke(dropX, dropY + 1.0, dropZ, 8, false);
        this.audio.playAbility('emp_pulse');
        this.hud.showBanner('SMOKE SCREEN DEPLOYED!', 'info', 1.2);
      }

      this.mpClient.sendGadgetEvent({
        senderId: this.mpClient.getLocalId(),
        kind,
        x: dropX,
        y: dropY,
        z: dropZ,
        yaw: pYaw,
      });
      return;
    }

    const meta = this.abilitySystem.getAbilityMeta();

    const fired = this.abilitySystem.trigger({
      playerPos: pPos,
      playerYaw: pYaw,
      onSpawnBackup: () => {
        const groundY = this.blueprint.getSurfaceHeightAt(pPos.x, pPos.z);
        this.backupManager.spawnBackup(
          this.physics,
          pPos,
          pYaw,
          this.textures.policeRoofDecal,
          meta.durationSec,
          groundY,
          this.blueprint.isPointOnRoad,
          this.blueprint.getSurfaceHeightAt,
          this.blueprint.roadGraph,
        );
        this.hud.showBanner('BACKUP CRUISERS DEPLOYED!', 'info', 1.4);
      },
      onEmpHit: (ex, ez, radius) => {
        this.camera.addShake(0.5);
        if (this.mode === 'multiplayer') {
          this.mpClient.sendGadgetEvent({
            senderId: this.mpClient.getLocalId(),
            kind: 'emp',
            x: ex,
            y: Math.max(0, pPos.y - 0.6),
            z: ez,
            yaw: pYaw,
          });
          this.hud.showBanner('EMP PULSE FIRED!', 'info', 1.3);
          return;
        }
        let hits = 0;
        for (const s of this.suspects) {
          if (!s.alive) continue;
          const sp = s.vehicle.getPosition();
          if (Math.hypot(sp.x - ex, sp.z - ez) <= radius) {
            s.empTimer = meta.durationSec;
            s.hp = Math.max(1, s.hp - 24);
            this.vfx.spawnSparks(sp.x, 1.1, sp.z, 20, 0x38bdf8);
            hits++;
          }
        }
        this.hud.showBanner(hits > 0 ? `EMP HIT (${hits})! ENGINE DISABLED` : 'EMP PULSE FIRED!', 'info', 1.3);
      },
    });

    if (fired) {
      this.audio.playAbility(meta.id);
      if (meta.id === 'juggernaut_ram') {
        this.camera.addShake(0.4);
        this.hud.showBanner('JUGGERNAUT ARMOR ACTIVE!', 'hit', 1.4);
      } else if (meta.id === 'spike_strip') {
        if (this.mode === 'multiplayer') {
          const pFwd = this.playerVehicle.getForward();
          this.mpClient.sendGadgetEvent({
            senderId: this.mpClient.getLocalId(),
            kind: 'spike_strip',
            x: pPos.x - pFwd.x * 3.2,
            y: Math.max(0, pPos.y - 0.6),
            z: pPos.z - pFwd.z * 3.2,
            yaw: pYaw,
          });
        }
        this.hud.showBanner('SPIKE STRIP DEPLOYED!', 'info', 1.2);
      }
    }
  }

  private returnFromSubMenu(): void {
    if (this.menuReturnTarget === 'main') {
      this.mainMenu.setVisible(true);
    } else if (this.menuReturnTarget === 'pause') {
      this.pauseMenu.setVisible(true);
    }
  }

  private onResize = (): void => {
    this.renderer.setPixelRatio(this.getTargetPixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer.setSize(window.innerWidth, window.innerHeight);
    this.bloomPass.setSize(
      Math.max(256, window.innerWidth * 0.5),
      Math.max(256, window.innerHeight * 0.5),
    );
    this.camera.resize(window.innerWidth / window.innerHeight);
  };

  private loop = (now: number): void => {
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min(MAX_FRAME_DT, (now - this.lastTime) / 1000);
    this.lastTime = now;
    if (rawDt > 0) {
      this.fpsSmooth = this.fpsSmooth * 0.9 + (1 / rawDt) * 0.1;
    }

    if (this.camera.isInCutscene()) {
      if (this.input.consumePress('Space') || this.input.consumePress('Enter')) {
        this.audio.playUiClick();
        this.camera.skipCutscene();
      }
    }

    if (this.input.consumePress('Escape')) {
      this.audio.playUiClick();
      if (this.camera.isInCutscene()) {
        this.camera.skipCutscene();
      } else if (this.mpLobby.isVisible()) {
        this.mpLobby.setVisible(false);
        this.returnFromSubMenu();
      } else if (this.settingsMenu.isVisible()) {
        this.settingsMenu.setVisible(false);
        this.returnFromSubMenu();
      } else if (this.missionMenu.isVisible()) {
        this.missionMenu.setVisible(false);
        this.returnFromSubMenu();
      } else if (this.garageMenu.isVisible()) {
        this.garageMenu.setVisible(false);
        this.returnFromSubMenu();
      } else if (this.fullMap.isVisible()) {
        this.fullMap.setVisible(false);
      } else if (this.devMenu.isVisible()) {
        this.devMenu.setVisible(false);
      } else if (this.pauseMenu.isVisible()) {
        this.pauseMenu.setVisible(false);
      } else if (!this.mainMenu.isVisible()) {
        this.pauseMenu.setVisible(true);
      }
    }
    if (this.input.consumePress('KeyM') || this.input.consumePress('Tab')) {
      if (
        !this.mainMenu.isVisible() &&
        !this.mpLobby.isVisible() &&
        !this.pauseMenu.isVisible() &&
        !this.settingsMenu.isVisible() &&
        !this.garageMenu.isVisible() &&
        !this.missionMenu.isVisible()
      ) {
        this.audio.playUiClick();
        this.fullMap.toggle();
      }
    }
    if (this.input.consumePress('KeyE') || this.input.consumePress('KeyQ')) {
      if (!this.mpLobby.isVisible() && !this.mainMenu.isVisible() && !this.pauseMenu.isVisible()) {
        this.triggerClassAbility();
      }
    }
    if (this.input.consumePress('KeyF')) {
      if (!this.mpLobby.isVisible() && !this.mainMenu.isVisible()) {
        this.audio.playUiClick();
        this.sirensOn = !this.sirensOn;
      }
    }
    if (this.input.consumePress('KeyR')) {
      if (
        this.mode === 'pursuit' &&
        !this.mainMenu.isVisible() &&
        !this.mpLobby.isVisible() &&
        !this.pauseMenu.isVisible() &&
        !this.settingsMenu.isVisible() &&
        !this.garageMenu.isVisible() &&
        !this.missionMenu.isVisible() &&
        !this.fullMap.isVisible()
      ) {
        this.audio.playUiClick();
        this.startMission(this.activeMission);
      }
    }
    this.input.clearFramePresses();

    const paused =
      this.mainMenu.isVisible() ||
      this.mpLobby.isVisible() ||
      this.missionMenu.isVisible() ||
      this.garageMenu.isVisible() ||
      this.settingsMenu.isVisible() ||
      ((this.pauseMenu.isVisible() || this.fullMap.isVisible()) && !this.mpMatchActive);

    const inCutscene = this.camera.isInCutscene();
    // Always silence continuous engine/siren/screech loops during cutscenes, menus, or post-takedown slow-mo!
    const audioPaused = paused || inCutscene || this.chaseState !== 'active';
    const musicMood = this.mainMenu.isVisible()
      ? 'menu'
      : this.mode === 'freeroam'
        ? 'patrol'
        : 'pursuit';
    this.audio.setContextState(audioPaused, musicMood);

    if (this.mainMenu.isVisible()) {
      this.menuShowcaseTime += rawDt;
    }

    if (!paused && !inCutscene) {
      let timeScale = 1;
      if (this.slowMoTimer > 0) {
        this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
        timeScale = CHASE_CONFIG.TAKEDOWN_TIME_SCALE;
      }

      this.accumulator += rawDt * timeScale;
      while (this.accumulator >= FIXED_DT) {
        this.playerVehicle.capturePreviousTransform();
        for (const s of this.suspects) s.vehicle.capturePreviousTransform();
        this.stepSimulation(FIXED_DT);
        this.accumulator -= FIXED_DT;
      }
    }

    const alpha = Math.max(0, Math.min(1, this.accumulator / FIXED_DT));
    this.renderFrame(rawDt, alpha);
  };

  private stepSimulation(dt: number): void {
    this.simTime += dt;
    if (this.repairCooldown > 0) this.repairCooldown -= dt;
    if (this.backupHitCooldown > 0) this.backupHitCooldown -= dt;
    if (this.foliageFxCooldown > 0) this.foliageFxCooldown -= dt;
    if (this.mpRobberGadgetCooldown > 0) this.mpRobberGadgetCooldown = Math.max(0, this.mpRobberGadgetCooldown - dt);
    if (this.mpEmpStunTimer > 0) this.mpEmpStunTimer = Math.max(0, this.mpEmpStunTimer - dt);
    if (this.mpSpikeStunTimer > 0) this.mpSpikeStunTimer = Math.max(0, this.mpSpikeStunTimer - dt);
    if (this.unstuckCooldown > 0) this.unstuckCooldown = Math.max(0, this.unstuckCooldown - dt);
    if (this.oilSlipTimer > 0) this.oilSlipTimer = Math.max(0, this.oilSlipTimer - dt);

    // Multiplayer 3-2-1-GO! Start Grid Countdown + 3s Robber Head Start!
    if (this.mode === 'multiplayer' && this.mpMatchActive && this.chaseState === 'active') {
      if (this.mpCountdownTimer > 0) {
        this.mpCountdownTimer = Math.max(0, this.mpCountdownTimer - dt);
        const step = Math.ceil(this.mpCountdownTimer);
        if (step > 0 && step < this.mpLastCountdownNum) {
          this.mpLastCountdownNum = step;
          this.audio.playUiClick();
          this.hud.showBanner(`START IN ${step}...`, 'info', 0.95);
        } else if (this.mpCountdownTimer === 0 && this.mpLastCountdownNum !== 0) {
          this.mpLastCountdownNum = 0;
          if (this.mpLocalRole === 'robber') {
            this.audio.playRankUp();
            this.hud.showBanner('GO! ESCAPE NOW!', 'success', 1.4);
          } else {
            this.audio.playRadioChirp();
            this.hud.showBanner('ROBBERS HEAD START: 3s...', 'hit', 1.1);
          }
        }
      } else if (this.mpCopHoldTimer > 0) {
        const prevStep = Math.ceil(this.mpCopHoldTimer);
        this.mpCopHoldTimer = Math.max(0, this.mpCopHoldTimer - dt);
        const curStep = Math.ceil(this.mpCopHoldTimer);
        if (this.mpLocalRole === 'cop') {
          if (curStep > 0 && curStep < prevStep) {
            this.audio.playUiClick();
            this.hud.showBanner(`PURSUIT IN ${curStep}...`, 'hit', 0.95);
          } else if (this.mpCopHoldTimer === 0) {
            this.audio.playBoostBurst();
            this.hud.showBanner('GO! CHASE THE ROBBERS!', 'success', 1.4);
          }
        }
      }
    }

    const mpStartHold =
      this.mode === 'multiplayer' &&
      (this.mpCountdownTimer > 0 || (this.mpLocalRole === 'cop' && this.mpCopHoldTimer > 0));

    const canControl =
      this.chaseState === 'active' &&
      !this.pauseMenu.isVisible() &&
      !this.fullMap.isVisible() &&
      (this.mode !== 'multiplayer' || (this.mpLocalAlive && this.mpEmpStunTimer <= 0 && !mpStartHold));

    const pInput = canControl
      ? this.input.getVehicleInput()
      : { throttle: 0, brake: this.playerVehicle.speed > 1.2 ? 0.85 : 0, steer: 0, drift: false, boost: false };

    if (canControl && this.mpSpikeStunTimer > 0) {
      pInput.throttle *= 0.45;
      pInput.drift = true;
    }

    // Active Oil Slick loss-of-traction slide (~1.75s): forces wild fishtail drift + counter-steer fight!
    if (canControl && this.oilSlipTimer > 0) {
      const intensity = Math.min(1, this.oilSlipTimer / 1.1);
      pInput.drift = true;
      pInput.throttle *= 0.58;
      pInput.boost = false;
      pInput.steer = Math.max(
        -1,
        Math.min(1, pInput.steer * 0.45 + this.oilSlipDir * Math.sin(this.simTime * 11.5) * 0.85 * intensity),
      );
      const curAng = this.playerVehicle.body.angvel().y;
      this.playerVehicle.body.setAngvel(
        { x: 0, y: curAng + this.oilSlipDir * 5.2 * intensity * dt, z: 0 },
        true,
      );
    }

    // Heavy Smoke Screen briefly chokes engine throttle while completely blinded
    const currentSmokeHaze = this.enemyGadgets.getSmokeHaze();
    if (canControl && currentSmokeHaze > 0.55) {
      pInput.throttle *= 0.78;
    }

    this.playerVehicle.update(pInput, dt, canControl, this.blueprint.getSurfaceHeightAt);
    if (!canControl && Math.abs(this.playerVehicle.speed) <= 1.4) {
      this.playerVehicle.applySoftDrag(11.0, dt);
    }

    if (this.playerVehicle.justTriggeredBoost) {
      this.camera.triggerBoostKick();
      this.audio.playBoostBurst();
      const pPosBoost = this.playerVehicle.getPosition();
      const pFwd = this.playerVehicle.getForward();
      const rearX = pPosBoost.x - pFwd.x * 2.4;
      const rearZ = pPosBoost.z - pFwd.z * 2.4;
      this.vfx.spawnSparks(rearX, 0.55, rearZ, 20, 0x38bdf8);
      this.vfx.spawnSmoke(rearX, 0.5, rearZ, 6, false);
      this.hud.showBanner('INSTARAM!', 'info', 0.7);
    }

    if (this.playerVehicle.justLandedJump) {
      const pLand = this.playerVehicle.getPosition();
      this.missionStats.stuntJumps++;
      const boostGain = this.activeMission.stuntFullCharge ? 100 : 40;
      this.playerVehicle.addBoostCharge(boostGain);
      this.camera.addShake(0.26);
      this.audio.playImpact(0.42);
      this.vfx.spawnSparks(pLand.x, Math.max(0.2, pLand.y - 0.5), pLand.z, 16, 0x38bdf8);
      this.hud.showBanner(
        this.activeMission.stuntFullCharge ? 'STUNT SHOWDOWN! FULL INSTARAM!' : 'STUNT LANDING! +40% INSTARAM',
        'success',
        1.25,
      );
    }

    const pPos = this.playerVehicle.getPosition();
    const pVelPre = this.playerVehicle.getVelocity();

    // Automatic Water Rescue safety net: if a car ever lands in the river canal, splash & place it cleanly back on the road!
    if (this.isInRiverWater(pPos.x, pPos.y, pPos.z)) {
      this.vfx.spawnSparks(pPos.x, 0.5, pPos.z, 20, 0x38bdf8);
      this.audio.playImpact(0.45);
      this.unstuckPlayerToNearestRoad(true, 'WATER RESCUE! BACK ON ROAD');
    }
    const trafficObstacles = this.traffic.getPositions();

    // Identify Convoy Leader (armored van or heaviest alive target) & player's active primary target
    const aliveSuspects = this.suspects.filter((s) => s.alive);
    const primaryTarget = this.getNearestAliveSuspect(pPos.x, pPos.z);
    let convoyLeader: ActiveSuspect | null = null;
    if (aliveSuspects.length > 1) {
      convoyLeader =
        aliveSuspects.find((s) => s.vehicleId === 'armored_van') ??
        aliveSuspects.reduce((best, cur) => (cur.maxHp > best.maxHp ? cur : best), aliveSuspects[0]);
    }

    // Update Convoy Leader first so Escorts mirror the leader's latest turn decision in the same tick!
    const orderedSuspects = convoyLeader
      ? [convoyLeader, ...this.suspects.filter((s) => s !== convoyLeader)]
      : this.suspects;

    let convoyLeaderInfo: ConvoyLeaderInfo | undefined;

    // Update all suspects with convoy coordination, off-screen pacing & obstacle avoidance
    for (const s of orderedSuspects) {
      if (s.hitCooldown > 0) s.hitCooldown -= dt;
      if (s.empTimer > 0) s.empTimer -= dt;
      if (s.spikeTimer > 0) s.spikeTimer -= dt;
      if (s.adrenalineTimer > 0) s.adrenalineTimer -= dt;

      if (!s.alive || this.chaseState !== 'active') {
        // Wrecked / chase ended: brake only while moving forward, then hold at dead stop (never reverse!)
        s.vehicle.update(
          { throttle: 0, brake: s.vehicle.speed > 1.2 ? 0.8 : 0, steer: 0, drift: false, boost: false },
          dt,
          false,
          this.blueprint.getSurfaceHeightAt,
        );
        if (Math.abs(s.vehicle.speed) <= 1.2) {
          s.vehicle.applySoftDrag(10.0, dt);
        }
        continue;
      }

      if (s.empTimer > 0) {
        // Paralyzed by EMP: brake smoothly to 0 and hold completely stationary (never shift into reverse!)
        s.vehicle.update(
          { throttle: 0, brake: s.vehicle.speed > 1.2 ? 0.85 : 0, steer: 0, drift: false, boost: false },
          dt,
          false,
          this.blueprint.getSurfaceHeightAt,
        );
        if (Math.abs(s.vehicle.speed) <= 1.5) {
          s.vehicle.applySoftDrag(12.0, dt);
        }
      } else {
        // Include sibling suspects as soft dynamic obstacles so convoy members weave cleanly around each other
        const combinedObstacles =
          aliveSuspects.length > 1
            ? [
                ...trafficObstacles,
                ...aliveSuspects
                  .filter((other) => other.id !== s.id)
                  .map((other) => {
                    const op = other.vehicle.getPosition();
                    const ov = other.vehicle.getVelocity();
                    return { x: op.x, y: op.y, z: op.z, vx: ov.x, vz: ov.z };
                  }),
              ]
            : trafficObstacles;

        const isLeader = convoyLeader !== null && s.id === convoyLeader.id;
        const allowHighway =
          this.activeMission.district === 'highway' &&
          (this.activeMission.id !== 'm9_the_kingpin' || this.phase2Triggered);
        const sInput = s.ai.computeInput(
          s.vehicle,
          {
            playerPos: pPos,
            playerVel: pVelPre,
            playerBoosting: this.playerVehicle.isBoosting,
            obstacles: combinedObstacles,
            extractionPoint: this.activeExtraction ?? undefined,
            convoyLeader: !isLeader ? convoyLeaderInfo : undefined,
            isPrimaryPursuitTarget: !primaryTarget || s.id === primaryTarget.id,
            allowHighway,
            sampleObstacleAvoidance: this.world.sampleObstacleAvoidance,
          },
          dt,
        );
        if (s.ai.consumeEmergencyUnstuck()) {
          const sp = s.vehicle.getPosition();
          const sGround = Math.max(0, sp.y - 0.7);
          const nearNode = this.blueprint.roadGraph.getNearestNode(sp.x, sp.z, sGround);
          if (nearNode) {
            const targetNode = s.ai.getTargetNode();
            const firstNb = nearNode.neighbors[0] ? this.blueprint.roadGraph.nodes.get(nearNode.neighbors[0]) : undefined;
            const aim = targetNode && targetNode.id !== nearNode.id ? targetNode : firstNb;
            const yaw = aim ? Math.atan2(aim.x - nearNode.x, aim.z - nearNode.z) : s.vehicle.getYaw();
            const gy = this.blueprint.getSurfaceHeightAt(nearNode.x, nearNode.z, nearNode.y ?? 0);
            s.vehicle.resetTransform(nearNode.x, nearNode.z, yaw, gy);
          }
          continue;
        }
        if (s.spikeTimer > 0) {
          sInput.throttle *= 0.42;
          sInput.drift = true;
        }
        s.vehicle.update(sInput, dt, false, this.blueprint.getSurfaceHeightAt);

        // Post-hit Escape Surge: briefly pushes the suspect forward after a heavy slam for dynamic chase rhythm!
        if (s.adrenalineTimer > 0 && s.spikeTimer <= 0 && s.empTimer <= 0 && sInput.brake < 0.3) {
          const sfwd = s.vehicle.getForward();
          const curV = s.vehicle.body.linvel();
          const boostPush = 8.5 * dt;
          s.vehicle.body.setLinvel(
            { x: curV.x + sfwd.x * boostPush, y: curV.y, z: curV.z + sfwd.z * boostPush },
            true,
          );
        }
      }

      // Snapshot updated Convoy Leader route & kinematics for Escorts in this tick
      if (convoyLeader && s.id === convoyLeader.id) {
        const lp = s.vehicle.getPosition();
        const route = s.ai.getConvoyRoute();
        convoyLeaderInfo = {
          x: lp.x,
          z: lp.z,
          speed: Math.abs(s.vehicle.speed),
          currentNode: route.currentNode,
          afterNode: route.afterNode,
        };
      }
    }

    // Step Rapier3D physics & process collisions
    this.physics.step(dt, (a, b) => {
      if (this.mode === 'multiplayer' && this.mpMatchActive && this.chaseState === 'active') {
        const remoteTag =
          a.id === 'player' && b.id.startsWith('remote_')
            ? b
            : b.id === 'player' && a.id.startsWith('remote_')
              ? a
              : null;
        if (remoteTag) {
          const remoteId = remoteTag.id.slice('remote_'.length);
          const remote = this.remotePlayers.getById(remoteId);
          if (remote && remote.alive && remote.hitCooldown <= 0 && this.mpLocalAlive) {
            this.handleMultiplayerRamCollision(remote, pVelPre);
          }
        }
      } else if (this.mode === 'pursuit' && this.chaseState === 'active') {
        const suspectTag =
          a.kind === 'player' && b.kind === 'suspect'
            ? b
            : b.kind === 'player' && a.kind === 'suspect'
              ? a
              : null;
        if (suspectTag && (a.id === 'player' || b.id === 'player')) {
          const target = this.suspects.find((s) => s.id === suspectTag.id);
          if (target && target.alive && target.hitCooldown <= 0) {
            this.handleRammingCollision(target);
          }
        }
      }

      if (this.mode !== 'multiplayer') {
        if (a.id.startsWith('traffic_') && (b.kind === 'player' || b.kind === 'suspect')) {
          this.traffic.onTrafficHit(a.id);
          this.audio.playImpact(0.32);
        } else if (b.id.startsWith('traffic_') && (a.kind === 'player' || a.kind === 'suspect')) {
          this.traffic.onTrafficHit(b.id);
          this.audio.playImpact(0.32);
        }
      }
    });

    const pVel = this.playerVehicle.getVelocity();
    const isNight = this.lighting.getPreset() === 'night';

    // Update Remote Players (20 Hz -> 60 FPS smooth interpolation + kinematic bodies) & broadcast local state!
    if (this.mode === 'multiplayer') {
      this.remotePlayers.update(dt, isNight, this.simTime);

      // Proximity ramming safety check: guarantees crisp high-speed slams & side-swipes register even across 50ms P2P jitter!
      if (this.mpMatchActive && this.chaseState === 'active' && this.mpLocalAlive) {
        const curPos = this.playerVehicle.getPosition();
        for (const remote of this.remotePlayers.getAll()) {
          if (!remote.alive || remote.role === this.mpLocalRole || remote.hitCooldown > 0) continue;
          if (Math.abs(curPos.y - remote.y) > 2.2) continue;
          const dist = Math.hypot(remote.x - curPos.x, remote.z - curPos.z);
          if (dist < 3.45) {
            this.handleMultiplayerRamCollision(remote, pVelPre);
          }
        }
      }

      this.mpSyncAccum += dt;
      if (this.mpSyncAccum >= 0.05 && this.mpClient.isConnected()) {
        this.mpSyncAccum = 0;
        this.mpClient.sendPlayerState({
          id: this.mpClient.getLocalId(),
          x: pPos.x,
          y: pPos.y,
          z: pPos.z,
          yaw: this.playerVehicle.getYaw(),
          vx: pVel.x,
          vz: pVel.z,
          steer: this.playerVehicle.steerAngle,
          hp: this.playerHp,
          maxHp: this.currentVehicleConfig.maxHp,
          alive: this.mpLocalAlive,
          boosting: this.playerVehicle.isBoosting,
          braking: pInput.brake > 0.1,
          sirensOn: this.sirensOn && this.mpLocalRole === 'cop',
          role: this.mpLocalRole,
        });
      }
    }

    // Update Class Abilities (Spike Strip hits, EMP rings, Juggernaut aura)
    const remoteRobbers =
      this.mode === 'multiplayer'
        ? this.remotePlayers.getAll().filter((r) => r.role === 'robber')
        : [];
    const suspectStates =
      this.mode === 'multiplayer'
        ? remoteRobbers.map((r) => ({ x: r.x, z: r.z, vx: r.vx, vz: r.vz, alive: r.alive }))
        : this.suspects.map((s) => {
            const sp = s.vehicle.getPosition();
            const sv = s.vehicle.getVelocity();
            return { x: sp.x, z: sp.z, vx: sv.x, vz: sv.z, alive: s.alive };
          });

    this.abilitySystem.update(dt, pPos, suspectStates, (suspectIdx, sx, sz) => {
      if (this.mode === 'multiplayer') {
        const remote = remoteRobbers[suspectIdx];
        if (!remote || !remote.alive) return;
        this.vfx.spawnSparks(sx, 0.5, sz, 20, 0xf97316);
        this.audio.playImpact(0.75);
        this.hud.showBanner(`SPIKE HIT ON ${remote.name.toUpperCase()}!`, 'hit', 1.3);
        this.mpClient.sendCombatHit({
          attackerId: this.mpClient.getLocalId(),
          attackerName: this.mpLocalName,
          targetId: remote.id,
          damage: 28,
          isPit: true,
          isHeavy: true,
          impulseX: 0,
          impulseZ: 0,
          spin: 6.5,
        });
        return;
      }
      const target = this.suspects[suspectIdx];
      if (!target || !target.alive) return;
      target.spikeTimer = 4.5;
      target.hp = Math.max(0, target.hp - 36);
      target.vehicle.body.setAngvel({ x: 0, y: 7.5, z: 0 }, true);
      this.vfx.spawnSparks(sx, 0.5, sz, 22, 0xf97316);
      this.audio.playImpact(0.8);
      this.hud.showBanner('SPIKE STRIP HIT! TIRES BLOWN', 'hit', 1.3);
      if (target.hp <= 0) {
        this.onSuspectTakedown(target);
      }
    });

    // Update AI Backup Cruisers
    this.backupManager.update(
      dt,
      this.physics,
      suspectStates,
      isNight,
      this.simTime,
      (_unitIdx, suspectIdx) => {
        if (this.backupHitCooldown > 0) return;
        const target = this.suspects[suspectIdx];
        if (!target || !target.alive) return;
        this.backupHitCooldown = 0.6;
        target.hp = Math.max(0, target.hp - 15);
        const sp = target.vehicle.getPosition();
        this.vfx.spawnSparks(sp.x, 0.9, sp.z, 10, 0x38bdf8);
        this.audio.playImpact(0.45);
        if (target.hp <= 0) {
          this.onSuspectTakedown(target);
        }
      },
      this.blueprint.getSurfaceHeightAt,
      this.blueprint.roadGraph,
      this.world.sampleObstacleAvoidance,
    );

    // Update Civilian Traffic (disabled in Multiplayer to prevent phantom desyncs and lock 60 FPS on phones!)
    if (this.mode !== 'multiplayer') {
      const trafficHazards = [
        {
          x: pPos.x,
          z: pPos.z,
          vx: pVel.x,
          vz: pVel.z,
          isPoliceWithSiren: this.sirensOn && this.chaseState === 'active',
        },
        ...suspectStates.filter((s) => s.alive),
      ];

      this.traffic.update(
        dt,
        pPos,
        Math.abs(this.playerVehicle.speed),
        isNight,
        this.simTime,
        (tx, tz) => {
          this.missionStats.nearMisses++;
          this.playerVehicle.addBoostCharge(16);
          this.vfx.spawnSparks(tx, 0.9, tz, 6, 0x38bdf8);
          this.audio.playNearMiss();
          this.hud.showBanner('NEAR MISS! +INSTARAM', 'info', 0.85);
        },
        this.blueprint.getSurfaceHeightAt,
        trafficHazards,
        () => this.audio.playCarHorn(),
        this.world.sampleObstacleAvoidance,
      );
    }

    // Repair Stations
    if (this.repairCooldown <= 0 && this.playerHp < this.currentVehicleConfig.maxHp) {
      for (const rs of this.world.repairStations) {
        if (Math.hypot(pPos.x - rs.x, pPos.z - rs.z) < rs.radius) {
          this.playerHp = this.currentVehicleConfig.maxHp;
          this.repairCooldown = 5.0;
          this.vfx.spawnSparks(pPos.x, 1.2, pPos.z, 18, 0x34d399);
          this.audio.playRepair();
          this.hud.showBanner('VEHICLE REPAIRED!', 'success', 1.4);
          break;
        }
      }
    }

    if (this.customWaypoint && Math.hypot(pPos.x - this.customWaypoint.x, pPos.z - this.customWaypoint.z) < 14) {
      this.customWaypoint = null;
      this.gpsPath = [];
      this.hud.showBanner('WAYPOINT REACHED', 'success', 1.2);
    }

    this.gpsRecalcTimer -= dt;
    if (this.gpsRecalcTimer <= 0) {
      this.gpsRecalcTimer = 0.65;
      this.recalculateGps();
    }

    // Destructibles (including breakable suburban picket fences!)
    const vehicleList = [{ x: pPos.x, z: pPos.z, vx: pVel.x, vz: pVel.z, isPlayer: true }];
    for (const s of this.suspects) {
      if (!s.alive) continue;
      const sp = s.vehicle.getPosition();
      const sv = s.vehicle.getVelocity();
      vehicleList.push({ x: sp.x, z: sp.z, vx: sv.x, vz: sv.z, isPlayer: false });
    }
    this.world.updateDestructibles(vehicleList, dt, () => {
      this.playerVehicle.addBoostCharge(BOOST_CONFIG.PROP_SMASH_CHARGE);
      // Slight tactile speed-loss kick when smashing through fences & street props
      const smashDrag = this.playerVehicle.isBoosting || this.abilitySystem.isJuggernautActive() ? 2.0 : 5.2;
      this.playerVehicle.applySoftDrag(smashDrag, dt);
    });

    // Soft foliage & hedge drag zones (slows down vehicles plowing through bushes/hedges + rustles leaves!)
    if (this.world.sampleSoftObstacle) {
      const playerSoft = this.world.sampleSoftObstacle(pPos.x, pPos.z, 1.15);
      if (playerSoft && Math.abs(this.playerVehicle.speed) > 1.2) {
        const dragScale = this.playerVehicle.isBoosting || this.abilitySystem.isJuggernautActive() ? 0.45 : 1.0;
        this.playerVehicle.applySoftDrag(playerSoft.dragRate * dragScale, dt);
        if (this.foliageFxCooldown <= 0 && Math.abs(this.playerVehicle.speed) > 3.5) {
          this.foliageFxCooldown = 0.18;
          this.vfx.spawnSparks(pPos.x, 0.72, pPos.z, 6, playerSoft.color);
          this.audio.playFoliageRustle();
        }
      }
      for (const s of this.suspects) {
        if (!s.alive) continue;
        const sp = s.vehicle.getPosition();
        const sSoft = this.world.sampleSoftObstacle(sp.x, sp.z, 1.15);
        if (sSoft && Math.abs(s.vehicle.speed) > 1.5) {
          s.vehicle.applySoftDrag(sSoft.dragRate * 0.85, dt);
        }
      }
    }

    this.world.updateWorldAnimations(this.simTime);

    // Tactical World Systems: Stunt Jump Ramps, Explosive Fuel Barrels/Tanks & Police Roadblocks!
    const tacticalVehicles = [
      {
        id: 'player',
        isPlayer: true,
        x: pPos.x,
        z: pPos.z,
        vx: pVel.x,
        vz: pVel.z,
        speed: this.playerVehicle.speed,
        isAirborne: this.playerVehicle.isAirborne,
        launchJump: (up: number) => this.playerVehicle.launchJump(up),
      },
      ...this.suspects
        .filter((s) => s.alive)
        .map((s) => {
          const sp = s.vehicle.getPosition();
          const sv = s.vehicle.getVelocity();
          return {
            id: s.id,
            isPlayer: false,
            x: sp.x,
            z: sp.z,
            vx: sv.x,
            vz: sv.z,
            speed: s.vehicle.speed,
            isAirborne: s.vehicle.isAirborne,
            launchJump: (up: number) => s.vehicle.launchJump(up),
          };
        }),
    ];

    this.tactical.update({
      dt,
      time: this.simTime,
      isNight,
      vehicles: tacticalVehicles,
      onJumpLaunch: (_vid, isPlayer, jumpName) => {
        if (isPlayer) {
          this.audio.playBoostBurst();
          this.hud.showBanner(`AIRBORNE! ${jumpName.toUpperCase()}`, 'info', 1.1);
        }
      },
      onExplode: (ex, ez, radius, isChain) => {
        const groundY = this.blueprint.getSurfaceHeightAt(ex, ez);
        this.vfx.spawnTakedownExplosion(ex, groundY, ez, 0xf97316);
        this.audio.playTakedownExplosion();
        this.camera.addShake(isChain ? 0.55 : 0.72);

        // Blast damage + outward shove to all suspects inside radius!
        for (const s of this.suspects) {
          if (!s.alive) continue;
          const sp = s.vehicle.getPosition();
          const dx = sp.x - ex;
          const dz = sp.z - ez;
          const dist = Math.hypot(dx, dz);
          if (dist <= radius) {
            const falloff = Math.max(0.45, 1 - dist / radius);
            const dmg = Math.round(88 * falloff);
            s.hp = Math.max(0, s.hp - dmg);
            this.missionStats.explosiveHits++;
            const inv = dist > 0.1 ? 1 / dist : 1;
            const sv = s.vehicle.body.linvel();
            s.vehicle.body.setLinvel(
              { x: sv.x + dx * inv * 14 * falloff, y: 0, z: sv.z + dz * inv * 14 * falloff },
              true,
            );
            s.vehicle.body.setAngvel({ x: 0, y: (Math.random() > 0.5 ? 1 : -1) * 5.5, z: 0 }, true);
            this.hud.showBanner(`EXPLOSIVE HIT! -${dmg} HP`, 'hit', 1.25);
            if (s.hp <= 0) {
              this.onSuspectTakedown(s);
            }
          }
        }

        // Light self-damage to player only if very close (and not Juggernaut!)
        const pDist = Math.hypot(pPos.x - ex, pPos.z - ez);
        if (pDist < radius * 0.65 && !this.abilitySystem.isJuggernautActive()) {
          this.playerHp = Math.max(1, this.playerHp - 10);
        }
      },
      onRoadblockSuspectHit: (suspectId, rx, rz) => {
        const target = this.suspects.find((s) => s.id === suspectId);
        if (!target || !target.alive) return;
        target.hp = Math.max(0, target.hp - 52);
        this.missionStats.roadblockAssists++;
        this.vfx.spawnSparks(rx, 1.0, rz, 22, 0x38bdf8);
        this.vfx.spawnDebris(rx, 1.0, rz, 8, target.primaryColor, 0.12);
        this.audio.playImpact(0.85);
        this.hud.showBanner('ROADBLOCK ASSIST! -52 HP', 'hit', 1.3);
        if (target.hp <= 0) {
          this.onSuspectTakedown(target);
        }
      },
      onConeSmash: (cx, cz, isPlayer) => {
        this.vfx.spawnSparks(cx, 0.5, cz, 6, 0xf97316);
        this.audio.playPropSmash();
        if (isPlayer) {
          this.playerVehicle.addBoostCharge(BOOST_CONFIG.PROP_SMASH_CHARGE);
        }
      },
    });

    // Skidmarks (bridge & elevated highway aware!) + progressive engine smoke/sparks/flames!
    if (this.playerVehicle.isDrifting) {
      const pGroundY = Math.max(0, pPos.y - this.currentVehicleConfig.dimensions.height * 0.5);
      this.vfx.spawnSkidMark(pPos.x, pGroundY, pPos.z, this.playerVehicle.getYaw());
    }
    this.smokeTimer -= dt;
    if (this.smokeTimer <= 0) {
      this.smokeTimer = 0.13;
      for (const s of this.suspects) {
        const sp = s.vehicle.getPosition();
        const sFwd = s.vehicle.getForward();
        const hoodX = sp.x + sFwd.x * 1.4;
        const hoodZ = sp.z + sFwd.z * 1.4;
        const hoodY = sp.y + 0.45;
        const ratio = s.hp / s.maxHp;

        if (!s.alive) {
          // Wrecked burning hulk
          this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 2, true);
          this.vfx.spawnFire(hoodX, hoodY - 0.1, hoodZ, 2);
        } else if (ratio < 0.24) {
          // Critical: black smoke + engine flames + hood sparks!
          this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 2, true);
          this.vfx.spawnFire(hoodX, hoodY - 0.1, hoodZ, 2);
          if (Math.random() < 0.45) this.vfx.spawnSparks(hoodX, hoodY, hoodZ, 3, 0xffd166);
        } else if (ratio < 0.45) {
          // Heavy damage: dark smoke + occasional electrical sparks
          this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 2, true);
          if (Math.random() < 0.25) this.vfx.spawnSparks(hoodX, hoodY, hoodZ, 2, 0xf59e0b);
        } else if (ratio < 0.65) {
          // Moderate damage: white radiator steam
          this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 1, false);
        }
      }

      // Progressive engine smoke, sparks & fire on remote multiplayer cars too!
      if (this.mode === 'multiplayer') {
        for (const r of this.remotePlayers.getAll()) {
          const rFwdX = Math.sin(r.yaw);
          const rFwdZ = Math.cos(r.yaw);
          const hoodX = r.x + rFwdX * 1.4;
          const hoodZ = r.z + rFwdZ * 1.4;
          const hoodY = r.y + 0.45;
          const ratio = r.maxHp > 0 ? r.hp / r.maxHp : 1;

          if (!r.alive) {
            this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 2, true);
            this.vfx.spawnFire(hoodX, hoodY - 0.1, hoodZ, 2);
          } else if (ratio < 0.28) {
            this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 2, true);
            this.vfx.spawnFire(hoodX, hoodY - 0.1, hoodZ, 2);
            if (Math.random() < 0.45) this.vfx.spawnSparks(hoodX, hoodY, hoodZ, 3, 0xffd166);
          } else if (ratio < 0.5) {
            this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 2, true);
            if (Math.random() < 0.25) this.vfx.spawnSparks(hoodX, hoodY, hoodZ, 2, 0xf59e0b);
          } else if (ratio < 0.72) {
            this.vfx.spawnSmoke(hoodX, hoodY, hoodZ, 1, false);
          }
        }
      }

      const pRatio = this.playerHp / this.currentVehicleConfig.maxHp;
      if (pRatio < 0.6) {
        const pFwd = this.playerVehicle.getForward();
        const pHoodX = pPos.x + pFwd.x * 1.4;
        const pHoodZ = pPos.z + pFwd.z * 1.4;
        const pHoodY = pPos.y + 0.45;
        this.vfx.spawnSmoke(pHoodX, pHoodY, pHoodZ, pRatio < 0.35 ? 2 : 1, pRatio < 0.35);
        if (pRatio < 0.22) {
          this.vfx.spawnFire(pHoodX, pHoodY - 0.1, pHoodZ, 2);
        }
      }
    }

    // Mission timer, extraction checks, mid-chase radio comms & Multiplayer Host Referee
    if (this.chaseState === 'active') {
      if (this.mode !== 'multiplayer' || this.mpCountdownTimer <= 0) {
        this.chaseElapsed += dt;
      }
      if (this.mode === 'multiplayer' && this.mpMatchActive && this.mpClient.isHost()) {
        const remotes = this.remotePlayers.getAll();
        let totalRobbers = this.mpLocalRole === 'robber' ? 1 : 0;
        let aliveRobbers = this.mpLocalRole === 'robber' && this.mpLocalAlive ? 1 : 0;
        for (const r of remotes) {
          if (r.role === 'robber') {
            totalRobbers++;
            if (r.alive) aliveRobbers++;
          }
        }
        if (totalRobbers > 0 && aliveRobbers === 0) {
          this.mpClient.broadcastMatchEnd({
            winner: 'cops',
            reason: 'Toți infractorii au fost prinși!',
            durationSec: this.chaseElapsed,
          });
        } else if (this.chaseElapsed >= this.mpDurationSec) {
          this.mpClient.broadcastMatchEnd({
            winner: 'robbers',
            reason: 'Infractorii au scăpat până la finalul timpului!',
            durationSec: this.chaseElapsed,
          });
        }
      } else if (this.mode === 'pursuit') {
        // Trigger mid-chase radio comm once any suspect drops below 55% HP
        if (!this.midRadioSent && this.activeMission.radioMid) {
          const hurt = this.suspects.some((s) => s.alive && s.hp < s.maxHp * 0.55);
          if (hurt) {
            this.midRadioSent = true;
            this.triggerRadio(this.activeMission.radioMid.callsign, this.activeMission.radioMid.text);
          }
        }

        // Dynamic Extraction Reroute (e.g. M3 & M6): first ramp is sealed by SWAT when target nears it or drops <55% HP!
        if (this.activeExtraction && this.activeMission.fallbackExtraction && !this.fallbackExtractionTriggered) {
          const shouldReroute = this.suspects.some((s) => {
            if (!s.alive) return false;
            const sp = s.vehicle.getPosition();
            const nearFirst =
              Math.hypot(sp.x - this.activeExtraction!.x, sp.z - this.activeExtraction!.z) <= 62;
            const lowHp = s.hp <= s.maxHp * 0.55;
            return nearFirst || lowHp;
          });
          if (shouldReroute) {
            const fb = this.activeMission.fallbackExtraction;
            this.fallbackExtractionTriggered = true;
            this.setActiveExtraction(fb.extractionPoint);
            this.triggerRadio(fb.radio.callsign, fb.radio.text);
            this.hud.showBanner(fb.banner, 'hit', 2.6);
            this.recalculateGps();
          }
        }

        // Check Extraction Point escape!
        if (this.activeExtraction) {
          for (const s of this.suspects) {
            if (!s.alive) continue;
            const sp = s.vehicle.getPosition();
            if (Math.hypot(sp.x - this.activeExtraction.x, sp.z - this.activeExtraction.z) <= this.activeExtraction.radius) {
              this.chaseState = 'escaped';
              this.hud.showEndModal(
                'EXTRACTION BREACHED',
                `${s.name} a ajuns la ${this.activeExtraction.label} după ${this.chaseElapsed.toFixed(1)}s! Interceptează-l mai rapid.`,
              );
              break;
            }
          }
        }

        if (this.chaseState === 'active' && this.chaseElapsed >= this.activeMission.timeLimitSec) {
          this.chaseState = 'escaped';
          this.hud.showEndModal(
            'TIME EXPIRED',
            `Timpul pentru ${this.activeMission.title} a expirat! Încearcă din nou sau schimbă clasa de mașină.`,
          );
        } else if (this.chaseState === 'active') {
          const nearest = this.getNearestAliveSuspect(pPos.x, pPos.z);
          if (nearest) {
            const sp = nearest.vehicle.getPosition();
            const dist = Math.hypot(sp.x - pPos.x, sp.z - pPos.z);
            const aliveCount = this.suspects.reduce((acc, s) => acc + (s.alive ? 1 : 0), 0);
            const maxGap = this.activeExtraction
              ? CHASE_CONFIG.ESCAPE_DISTANCE * 2.4
              : aliveCount > 1
                ? CHASE_CONFIG.ESCAPE_DISTANCE * 1.75
                : CHASE_CONFIG.ESCAPE_DISTANCE * 1.35;

            const esc = updateEscapeTimerState({
              escapeTimer: this.escapeTimer,
              reacquireGraceTimer: this.reacquireGraceTimer,
              distToNearest: dist,
              prevDistToNearest: this.prevNearestSuspectDist,
              maxGap,
              dt,
            });
            this.escapeTimer = esc.escapeTimer;
            this.reacquireGraceTimer = esc.reacquireGraceTimer;
            this.prevNearestSuspectDist = dist;

            if (this.escapeTimer >= CHASE_CONFIG.ESCAPE_TIME_SEC) {
              this.chaseState = 'escaped';
              this.hud.showEndModal(
                'SUSPECT ESCAPED',
                `Suspectul a scăpat după ${this.chaseElapsed.toFixed(1)}s.`,
              );
            }
          }
        }
      }
    }

    // Enemy Gadgets (Oil Slicks & Smoke Screens) + Storm Lightning / Thunder!
    if (this.mode === 'pursuit' && this.chaseState === 'active') {
      for (const s of this.suspects) {
        if (!s.alive || s.gadgets.length === 0 || s.empTimer > 0) continue;
        s.gadgetCooldown -= dt;
        if (s.gadgetCooldown <= 0) {
          const sp = s.vehicle.getPosition();
          const distP = Math.hypot(sp.x - pPos.x, sp.z - pPos.z);
          if (distP < 42 && Math.abs(s.vehicle.speed) > 9) {
            const sFwd = s.vehicle.getForward();
            const dropX = sp.x - sFwd.x * 3.3;
            const dropZ = sp.z - sFwd.z * 3.3;
            const dropY = Math.max(0, sp.y - 0.7);
            const gadget = s.gadgets[Math.floor(Math.random() * s.gadgets.length)];
            if (gadget === 'oil_slick') {
              this.enemyGadgets.spawnOilSlick(dropX, dropY, dropZ);
              s.gadgetCooldown = 11.5;
              this.hud.showBanner('⚠ OIL SLICK DROPPED!', 'hit', 1.0);
            } else {
              this.enemyGadgets.spawnSmokeCloud(dropX, dropY, dropZ);
              this.vfx.spawnSmoke(dropX, dropY + 1.0, dropZ, 6, false);
              s.gadgetCooldown = 10.5;
              this.hud.showBanner('⚠ ENEMY SMOKE SCREEN!', 'info', 1.0);
            }
          } else {
            s.gadgetCooldown = 2.0;
          }
        }
      }
    }

    const oilImmune =
      this.abilitySystem.isJuggernautActive() ||
      (this.mode === 'multiplayer' && this.mpLocalRole === 'robber' && this.mpRobberGadgetCooldown > 7.8);
    const smokeImmune =
      this.mode === 'multiplayer' && this.mpLocalRole === 'robber' && this.mpRobberGadgetCooldown > 7.2;

    this.enemyGadgets.update(
      dt,
      pPos,
      this.playerVehicle.speed,
      oilImmune,
      () => {
        const spinSign = Math.random() > 0.5 ? 1 : -1;
        this.oilSlipDir = spinSign;
        this.oilSlipTimer = 1.75;
        const curAng = this.playerVehicle.body.angvel().y;
        this.playerVehicle.body.setAngvel({ x: 0, y: curAng + spinSign * 8.4, z: 0 }, true);
        // Sideways fishtail shove across the road!
        const pRight = this.playerVehicle.getRight();
        const curV = this.playerVehicle.body.linvel();
        this.playerVehicle.body.setLinvel(
          { x: curV.x + pRight.x * spinSign * 9.0, y: curV.y, z: curV.z + pRight.z * spinSign * 9.0 },
          true,
        );
        this.playerVehicle.applySoftDrag(4.2, 0.32);
        this.camera.addShake(0.58);
        this.audio.playOilSpin();
        this.vfx.spawnSparks(pPos.x, Math.max(0.2, pPos.y - 0.4), pPos.z, 18, 0x38bdf8);
        this.vfx.spawnSmoke(pPos.x, Math.max(0.3, pPos.y - 0.2), pPos.z, 6, true);
        this.hud.showBanner('OIL SLICK! SPINNING OUT!', 'hit', 1.45);
      },
      smokeImmune,
    );

    // Subtle rain animation, storm lightning + thunder & extraction beacon pulse
    this.weather.update(dt, pPos.x, pPos.z);
    if (this.weather.isRaining()) {
      this.lightningTimer -= dt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 11 + Math.random() * 8;
        this.lightningFlash = 0.75;
        this.audio.playThunder();
      }
    }
    if (this.lightningFlash > 0) {
      this.lightningFlash = Math.max(0, this.lightningFlash - dt * 2.6);
      this.renderer.toneMappingExposure = 1.08 + this.lightningFlash * 0.85;
    } else if (this.renderer.toneMappingExposure !== 1.08) {
      this.renderer.toneMappingExposure = 1.08;
    }

    if (this.extractionBeacon.visible) {
      this.extractionBeacon.rotation.y = this.simTime * 1.6;
    }

    this.vfx.update(dt);
  }

  private handleRammingCollision(target: ActiveSuspect): void {
    const pPos = this.playerVehicle.getPosition();
    const pVel = this.playerVehicle.getVelocity();
    const sPos = target.vehicle.getPosition();
    const sVel = target.vehicle.getVelocity();
    const sFwd = target.vehicle.getForward();

    const juggernaut = this.abilitySystem.isJuggernautActive();

    const result = calculateRammingDamage({
      attackerPos: pPos,
      attackerVel: pVel,
      attackerMass: this.playerVehicle.params.mass * (juggernaut ? 1.6 : 1),
      attackerBoosting: this.playerVehicle.isBoosting || juggernaut,
      defenderPos: sPos,
      defenderVel: sVel,
      defenderForward: sFwd,
      defenderMass: target.vehicle.params.mass,
    });

    if (result.defenderDamage <= 0 && result.attackerDamage <= 0) return;

    // Heavy Plating mechanic (M5 Ironclad, M8 Vault Rig, M9 Kingpin):
    // Standard front/rear bumps deal 50% reduced damage; PIT side-slams, InstaRam & Juggernaut shatter the armor!
    let finalDefDamage = result.defenderDamage;
    let armorDeflected = false;
    let armorCracked = false;
    if (target.heavyPlating) {
      const piercing = result.isPitManeuver || juggernaut || this.playerVehicle.isBoosting;
      if (piercing) {
        finalDefDamage = result.isPitManeuver ? result.defenderDamage * 1.18 : result.defenderDamage;
        armorCracked = true;
      } else {
        finalDefDamage = result.defenderDamage * 0.58;
        armorDeflected = true;
      }
    }

    target.hitCooldown = RAMMING_CONFIG.HIT_COOLDOWN_SEC;
    if (result.isHeavyHit && target.hp > finalDefDamage) {
      target.adrenalineTimer = 1.45;
    }
    const finalSelfDamage = juggernaut ? 0 : result.attackerDamage;
    target.hp = Math.max(0, target.hp - finalDefDamage);
    this.playerHp = Math.max(0, this.playerHp - finalSelfDamage);
    this.playerVehicle.addBoostCharge(BOOST_CONFIG.HIT_CHARGE);

    if (result.isPitManeuver) {
      const spinSign = Math.random() > 0.5 ? 1 : -1;
      const curAng = target.vehicle.body.angvel().y;
      target.vehicle.body.setAngvel(
        { x: 0, y: curAng + spinSign * RAMMING_CONFIG.PIT_SPIN_IMPULSE, z: 0 },
        true,
      );
    }

    const midX = (pPos.x + sPos.x) * 0.5;
    const midY = Math.max(0.9, (pPos.y + sPos.y) * 0.5);
    const midZ = (pPos.z + sPos.z) * 0.5;
    const midGroundY = Math.max(0, midY - 0.7);
    const sparkColor = armorDeflected ? 0xcbd5e1 : juggernaut || armorCracked ? 0xf59e0b : 0xffd166;
    this.vfx.spawnSparks(midX, midY, midZ, result.isHeavyHit ? 26 : 14, sparkColor);
    if (!armorDeflected && (result.isHeavyHit || juggernaut || result.isPitManeuver)) {
      this.vfx.spawnDebris(midX, midY, midZ, result.isHeavyHit ? 9 : 5, target.primaryColor, midGroundY + 0.1);
      this.vfx.spawnShockwave(midX, midGroundY, midZ, sparkColor, result.isHeavyHit ? 6.5 : 4.2);
    }
    this.camera.addShake(0.32 + result.impactIntensity * 0.72);
    if (armorDeflected) {
      this.audio.playArmorClang();
    } else {
      this.audio.playImpact(result.impactIntensity);
    }

    if (armorDeflected) {
      this.hud.showBanner(`HEAVY ARMOR! USE PIT, RAM OR EXPLOSIVES (-${Math.round(finalDefDamage)})`, 'info', 1.2);
    } else if (armorCracked) {
      this.hud.showBanner(`ARMOR CRACKED! -${Math.round(finalDefDamage)} HP`, 'hit', 1.15);
    } else if (juggernaut) {
      this.hud.showBanner(`JUGGERNAUT SLAM! -${Math.round(finalDefDamage)} HP`, 'hit', 1.0);
    } else if (result.isPitManeuver) {
      this.hud.showBanner(`PIT MANEUVER! -${Math.round(finalDefDamage)} HP`, 'hit', 1.0);
    } else if (result.isHeavyHit) {
      this.hud.showBanner(`SMASH RAM! -${Math.round(finalDefDamage)} HP`, 'hit', 1.0);
    }

    if (target.hp <= 0) {
      this.onSuspectTakedown(target);
    } else if (this.playerHp <= 0) {
      this.chaseState = 'wrecked';
      this.vfx.spawnSmoke(pPos.x, 1.2, pPos.z, 10, true);
      this.hud.showEndModal(
        'CRUISER WRECKED',
        `Mașina de poliție a fost avariată complet după ${this.chaseElapsed.toFixed(1)}s.`,
      );
    }
  }

  private onSuspectTakedown(target: ActiveSuspect): void {
    if (!target.alive) return;
    target.alive = false;
    target.hp = 0;

    const tdReward = this.progression.awardRewards(target.xpReward, Math.round(target.xpReward * 0.75), 1);

    const sp = target.vehicle.getPosition();
    const spGroundY = Math.max(0, sp.y - 0.7);
    this.vfx.spawnTakedownExplosion(sp.x, spGroundY, sp.z, target.primaryColor);
    this.camera.triggerTakedownCam(sp.x, sp.z);
    this.audio.playTakedownExplosion();
    this.slowMoTimer = CHASE_CONFIG.TAKEDOWN_SLOWMO_SEC * 0.85;

    const remaining = this.suspects.filter((s) => s.alive).length;

    // Phase-2 Boss / Wave-2 Twist with Dramatic Mid-Mission Cutscene! (M8 Vault Rig + SWAT, M9 THE KINGPIN!)
    if (remaining === 0 && this.activeMission.phase2Boss && !this.phase2Triggered) {
      this.phase2Triggered = true;
      this.reacquireGraceTimer = 12.0;
      this.escapeTimer = 0;
      this.prevNearestSuspectDist = Infinity;
      this.playerVehicle.addBoostCharge(100);
      this.playerHp = this.currentVehicleConfig.maxHp;
      const pPosNow = this.playerVehicle.getPosition();
      this.vfx.spawnSparks(pPosNow.x, 1.2, pPosNow.z, 18, 0x34d399);
      const p2 = this.activeMission.phase2Boss;
      const bossEntry = this.spawnSuspectSpec(p2.suspect, 99);
      this.setActiveExtraction(p2.extractionPoint ?? null);

      const pYawNow = this.playerVehicle.getYaw();
      const pGroundNow = this.blueprint.getSurfaceHeightAt(pPosNow.x, pPosNow.z);
      if (p2.spawnAlliedSwat) {
        this.backupManager.spawnBackup(
          this.physics,
          pPosNow,
          pYawNow,
          this.textures.policeRoofDecal,
          24,
          pGroundNow,
          this.blueprint.isPointOnRoad,
          this.blueprint.getSurfaceHeightAt,
          this.blueprint.roadGraph,
        );
      }

      this.audio.playRankUp();
      this.recalculateGps();

      const bossPos = bossEntry.vehicle.getPosition();
      const bossGroundY = Math.max(0, bossPos.y - 0.7);
      this.camera.playCutscene(
        [
          {
            x: bossPos.x,
            y: bossGroundY,
            z: bossPos.z,
            distance: 26,
            orbitStart: -0.6,
            orbitEnd: 0.55,
            duration: 1.75,
            kicker: p2.cutsceneKicker ?? 'PHASE 2 // BOSS ALERT',
            title: p2.cutsceneTitle ?? bossEntry.name.toUpperCase(),
            subtitle: p2.cutsceneSub ?? p2.radio.text,
          },
          {
            x: pPosNow.x,
            y: pGroundNow,
            z: pPosNow.z,
            distance: 38,
            orbitStart: 0.2,
            orbitEnd: 0,
            duration: 0.85,
            kicker: p2.spawnAlliedSwat ? 'SWAT UNITS ON SCENE' : 'UNIT 080 // FULL INSTARAM',
            title: 'INTERCEPT TARGET!',
            subtitle: '',
          },
        ],
        () => {
          this.hud.setCutsceneBanner(null);
          this.triggerRadio(p2.radio.callsign, p2.radio.text);
          this.hud.showBanner(
            p2.spawnAlliedSwat ? 'WAVE 2: VAULT RIG + SWAT BACKUP!' : 'INTERCEPT THE KINGPIN · +50% INSTARAM!',
            'hit',
            2.6,
          );
        },
      );
      return;
    }

    this.hud.showTakedownFlash(
      remaining === 0 ? 'BUSTED!' : 'SUSPECT WRECKED!',
      remaining === 0
        ? `${target.name.toUpperCase()} NEUTRALIZED`
        : `${remaining} TARGET${remaining > 1 ? 'S' : ''} LEFT · FULL HEALTH +40% RAM`,
      1.35,
    );
    if (remaining > 0) {
      // Full health restore + Re-Acquire Grace Window + Boost Recharge on every intermediate takedown!
      this.playerHp = this.currentVehicleConfig.maxHp;
      const pNow = this.playerVehicle.getPosition();
      this.vfx.spawnSparks(pNow.x, 1.2, pNow.z, 18, 0x34d399);
      this.reacquireGraceTimer = 8.5;
      this.escapeTimer = 0;
      this.prevNearestSuspectDist = Infinity;
      this.playerVehicle.addBoostCharge(40);
      this.recalculateGps();
      if (tdReward.rankedUp) {
        this.audio.playRankUp();
      } else {
        this.audio.playTakedown();
      }
      if (!this.midRadioSent && this.activeMission.radioMid) {
        this.midRadioSent = true;
        this.triggerRadio(this.activeMission.radioMid.callsign, this.activeMission.radioMid.text);
      }
      this.hud.showBanner(
        tdReward.rankedUp
          ? `RANK UP! LV.${tdReward.newRank.rank} ${tdReward.newRank.title.toUpperCase()}`
          : `TAKEDOWN! ${remaining} SUSPECT${remaining > 1 ? 'S' : ''} LEFT`,
        'success',
        2.0,
      );
      this.recalculateGps();
    } else {
      this.chaseState = 'takedown';
      this.setActiveExtraction(null);
      const hpRatio = this.playerHp / this.currentVehicleConfig.maxHp;
      const stars = evaluateMissionStars(this.activeMission, this.chaseElapsed, hpRatio);
      const bonusMet = this.isBonusObjectiveMet(hpRatio);
      const bonusXp = this.activeMission.baseXp + stars * 50;
      const extraCash = bonusMet ? this.activeMission.bonusObjective.bonusCredits : 0;
      const totalCredits = Math.round(bonusXp * 0.85) + extraCash;
      const missionReward = this.progression.awardRewards(bonusXp, totalCredits, 0);
      this.progression.recordMissionStars(this.activeMission.id, stars);

      // Check Chapter Cleared Milestone Bonus ($600 / $1,200 / $2,500)!
      const chDef = STORY_CHAPTERS.find((c) => c.id === this.activeMission.chapter);
      let chapterBonusMsg = '';
      if (chDef) {
        const chMissions = CAMPAIGN_MISSIONS.filter((m) => m.chapter === chDef.id);
        const saveNow = this.progression.getData();
        const allChDone = chMissions.every((m) => (saveNow.missionStars[m.id] ?? 0) >= 1);
        if (allChDone && this.progression.claimChapterBonus(chDef.id, chDef.chapterBonusCredits)) {
          chapterBonusMsg = ` · 🏆 ${chDef.code} CLEARED: +$${chDef.chapterBonusCredits}!`;
        }
      }

      if (tdReward.rankedUp || missionReward.rankedUp || chapterBonusMsg) {
        this.audio.playRankUp();
      } else {
        this.audio.playTakedown();
      }

      const bonusMsg = bonusMet ? ` · ✓ BONUS: +$${extraCash}` : '';
      const rankMsg =
        tdReward.rankedUp || missionReward.rankedUp
          ? ` · RANK UP: Lv.${missionReward.newRank.rank} ${missionReward.newRank.title}!`
          : '';
      const hasNext = this.activeMission.number < CAMPAIGN_MISSIONS.length;
      const modalTitle = hasNext ? `CASE 0${this.activeMission.number} CLOSED!` : 'CAMPAIGN COMPLETE!';
      const modalBody = `Suspecți neutralizați în ${this.chaseElapsed.toFixed(1)}s (+${bonusXp} XP, +$${totalCredits}${bonusMsg}${chapterBonusMsg})${rankMsg}`;

      // Brief cinematic Victory Helicopter Orbit around the burning wreck before popping the summary modal!
      this.camera.playCutscene(
        [
          {
            x: sp.x,
            y: spGroundY,
            z: sp.z,
            distance: 22,
            orbitStart: -0.45,
            orbitEnd: 0.95,
            duration: 1.5,
            kicker: hasNext ? 'TAKEDOWN CONFIRMED' : 'SYNDICATE DEFEATED',
            title: modalTitle,
            subtitle: `${target.name.toUpperCase()} NEUTRALIZED`,
          },
        ],
        () => {
          this.hud.setCutsceneBanner(null);
          this.hud.showEndModal(modalTitle, modalBody, stars, hasNext);
        },
      );
    }
  }

  /**
   * Renders 9 distinct, handcrafted 440x156 in-game 3D postcard shots — each posed at that mission's
   * signature landmark (Suburbs palms, Mall Stunt Jump mid-air, Sunset Extraction Beacon, Downtown Roadblock,
   * Rainy Port Fuel Tanks, Night Harbor Bridge, Midnight Expressway, Stormy SWAT Siege, Crimson Kingpin Finale!).
   */
  private captureMissionThumbnails(): Record<string, string> {
    const thumbs: Record<string, string> = {};
    const snapW = 440;
    const snapH = 156;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = snapW;
    outCanvas.height = snapH;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return thumbs;

    const snapCam = new THREE.PerspectiveCamera(42, snapW / snapH, 0.5, 420);
    const photoGroup = new THREE.Group();
    this.scene.add(photoGroup);

    const prevPlayerVis = this.playerVisual.root.visible;
    this.playerVisual.root.visible = false;

    const makeActor = (spec: {
      width: number;
      height: number;
      length: number;
      primaryColor: number;
      secondaryColor: number;
      accentColor: number;
      isPolice: boolean;
      bodyStyle: 'patrol' | 'heavy' | 'muscle' | 'hyper' | 'sedan' | 'van';
    }) => {
      const v = createVehicleVisual({
        ...spec,
        isSuspect: false, // Clean movie-still look without UI target rings!
        showHpBar: false,
        roofDecal: spec.isPolice ? this.textures.policeRoofDecal : undefined,
        enableDynamicLights: false,
      });
      photoGroup.add(v.root);
      return v;
    };

    const p1Cfg = POLICE_VEHICLES.patrol_t1;
    const heavyCfg = POLICE_VEHICLES.heavy_t2;
    const hyperCfg = POLICE_VEHICLES.hyper_t3;

    const policeA = makeActor({
      ...p1Cfg.dimensions,
      primaryColor: p1Cfg.colors.primary,
      secondaryColor: p1Cfg.colors.secondary,
      accentColor: p1Cfg.colors.accent,
      isPolice: true,
      bodyStyle: 'patrol',
    });
    const policeB = makeActor({
      ...p1Cfg.dimensions,
      primaryColor: 0x0f2b5c,
      secondaryColor: 0xe2e8f0,
      accentColor: 0x38bdf8,
      isPolice: true,
      bodyStyle: 'patrol',
    });
    const heavyPolice = makeActor({
      ...heavyCfg.dimensions,
      primaryColor: heavyCfg.colors.primary,
      secondaryColor: heavyCfg.colors.secondary,
      accentColor: heavyCfg.colors.accent,
      isPolice: true,
      bodyStyle: 'heavy',
    });
    const hyperPolice = makeActor({
      ...hyperCfg.dimensions,
      primaryColor: hyperCfg.colors.primary,
      secondaryColor: hyperCfg.colors.secondary,
      accentColor: hyperCfg.colors.accent,
      isPolice: true,
      bodyStyle: 'hyper',
    });

    const racerA = makeActor({
      ...SUSPECT_VEHICLES.street_racer.dimensions,
      primaryColor: SUSPECT_VEHICLES.street_racer.colors.primary,
      secondaryColor: 0x1e293b,
      accentColor: 0xfacc15,
      isPolice: false,
      bodyStyle: 'sedan',
    });
    const racerB = makeActor({
      ...SUSPECT_VEHICLES.street_racer.dimensions,
      primaryColor: 0x06b6d4,
      secondaryColor: 0x0f172a,
      accentColor: 0xf43f5e,
      isPolice: false,
      bodyStyle: 'sedan',
    });
    const muscleActor = makeActor({
      ...SUSPECT_VEHICLES.muscle_bandit.dimensions,
      primaryColor: SUSPECT_VEHICLES.muscle_bandit.colors.primary,
      secondaryColor: 0x1e293b,
      accentColor: 0xf97316,
      isPolice: false,
      bodyStyle: 'muscle',
    });
    const vanActor = makeActor({
      ...SUSPECT_VEHICLES.armored_van.dimensions,
      primaryColor: SUSPECT_VEHICLES.armored_van.colors.primary,
      secondaryColor: 0x1e293b,
      accentColor: 0xfbbf24,
      isPolice: false,
      bodyStyle: 'van',
    });
    const bossActor = makeActor({
      ...SUSPECT_VEHICLES.armored_van.dimensions,
      primaryColor: 0x991b1b,
      secondaryColor: 0x18181b,
      accentColor: 0xfbbf24,
      isPolice: false,
      bodyStyle: 'van',
    });

    const allActors = [
      policeA,
      policeB,
      heavyPolice,
      hyperPolice,
      racerA,
      racerB,
      muscleActor,
      vanActor,
      bossActor,
    ];

    const pose = (
      actor: VehicleVisual,
      x: number,
      z: number,
      yaw: number,
      opts: {
        yOffset?: number;
        pitch?: number;
        roll?: number;
        boosting?: boolean;
        sirens?: boolean;
        isNight?: boolean;
        time?: number;
      } = {},
    ) => {
      const gy = this.blueprint.getSurfaceHeightAt(x, z);
      actor.root.visible = true;
      actor.updateVisuals({
        x,
        y: gy + 0.72 + (opts.yOffset ?? 0),
        z,
        yaw,
        roll: opts.roll ?? 0,
        pitch: opts.pitch ?? 0,
        steerAngle: 0,
        braking: false,
        boosting: Boolean(opts.boosting),
        sirensOn: Boolean(opts.sirens),
        isNight: Boolean(opts.isNight),
        time: opts.time ?? 0.08,
      });
    };

    const prevDpr = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(snapW, snapH, false);

    const renderShot = (
      missionId: string,
      camPos: [number, number, number],
      lookAt: [number, number, number],
      fov = 42,
    ) => {
      snapCam.fov = fov;
      snapCam.updateProjectionMatrix();
      snapCam.position.set(camPos[0], camPos[1], camPos[2]);
      snapCam.lookAt(lookAt[0], lookAt[1], lookAt[2]);
      this.lighting.updateFocus(lookAt[0], lookAt[2]);
      this.renderer.render(this.scene, snapCam);
      outCtx.drawImage(this.renderer.domElement, 0, 0, snapW, snapH);
      try {
        thumbs[missionId] = outCanvas.toDataURL('image/jpeg', 0.86);
      } catch {
        // ignore
      }
    };

    const resetStage = (lighting: 'day' | 'sunset' | 'night', rain = false) => {
      for (const a of allActors) a.root.visible = false;
      this.enemyGadgets.clearAll();
      this.setActiveExtraction(null);
      this.lighting.applyPreset(lighting);
      this.weather.setRain(rain);
    };

    // 1. M1 SUBURBS SHAKEDOWN — Low sunny tree-lined street chase with Viper deploying Smoke Screen!
    resetStage('day', false);
    pose(racerA, -146, -148, 0.06, { roll: 0.08 });
    pose(policeA, -148, -161, 0.02, { sirens: true, boosting: true, time: 0.08 });
    this.enemyGadgets.spawnSmokeCloud(-146, 0, -153, 4.4, 8);
    renderShot('m1_suburbs', [-133, 8.5, -168], [-146, 1.2, -149], 40);

    // 2. M2 MIDTOWN MALL BUST — Dramatic mid-air Stunt Jump off jump_mall (104, 147) with boost flame!
    resetStage('day', false);
    pose(policeA, 111.5, 147, Math.PI / 2, { yOffset: 2.8, pitch: -0.26, boosting: true, sirens: true, time: 0.08 });
    pose(racerA, 125, 145, Math.PI / 2 - 0.2, { roll: -0.1 });
    pose(racerB, 122, 151, Math.PI / 2 + 0.12);
    renderShot('m2_mall_rampage', [118, 9.5, 165], [112, 2.2, 147], 44);

    // 3. M3 SUNSET EXTRACTION — Golden sunset racing straight toward pulsing North Highway Extraction Beacon + Oil Slick!
    resetStage('sunset', false);
    this.setActiveExtraction({ label: 'NORTH HIGHWAY EXTRACTION', x: -14, z: -248, radius: 16 });
    pose(muscleActor, -14, -225, Math.PI, { roll: 0.06 });
    pose(policeA, -12, -209, Math.PI + 0.08, { sirens: true, boosting: true, time: 0.56 });
    this.enemyGadgets.spawnOilSlick(-14, 0.3, -217, 3.6, 10);
    renderShot('m3_sunset_extraction', [-2, 11, -195], [-14, 4.5, -238], 48);

    // 4. M4 DOWNTOWN LOCKDOWN — Sunset skyscraper boulevard with angled strobing Police Roadblock Barricade!
    resetStage('sunset', false);
    pose(policeA, -18.2, -135, Math.PI * 0.42, { sirens: true, time: 0.08 });
    pose(policeB, -13.2, -136.5, Math.PI * 0.58, { sirens: true, time: 0.58 });
    pose(muscleActor, -9.2, -124, Math.PI - 0.25, { roll: -0.14 });
    this.enemyGadgets.spawnSmokeCloud(-11, 0, -118, 4.5, 8);
    renderShot('m4_downtown_lockdown', [-2, 10.5, -112], [-14, 2.2, -137], 46);

    // 5. M5 HARBOR POWDER KEG — Stormy Industrial Port: armored IRONCLAD rammed beside red explosive fuel tank!
    resetStage('sunset', true);
    this.weather.update(0.2, -190, 146);
    pose(vanActor, -185, 146, 0.1, { roll: 0.08 });
    pose(heavyPolice, -181.5, 143, -0.35, { sirens: true, boosting: true, time: 0.08 });
    this.enemyGadgets.spawnOilSlick(-185, 0, 138, 3.4, 10);
    renderShot('m5_harbor_powder_keg', [-170, 12.5, 132], [-187, 1.8, 147], 44);

    // 6. M6 BRIDGE BREAKOUT — Night rainy Central Harbor Bridge (-58, 98) illuminated by Chopper Searchlight!
    resetStage('night', true);
    this.weather.update(0.2, -58, 98);
    const brY = this.blueprint.getSurfaceHeightAt(-58, 98);
    pose(vanActor, -58, 101, 0, { isNight: true });
    pose(racerA, -55.5, 92, -0.1, { isNight: true });
    pose(policeA, -60, 86, 0.08, { isNight: true, sirens: true, boosting: true, time: 0.56 });
    this.enemyGadgets.updateSearchlight(true, -58, brY, 100, 0);
    renderShot('m6_bridge_breakout', [-36, brY + 13, 86], [-58, brY + 1.5, 98], 44);

    // 7. M7 MIDNIGHT EXPRESSWAY — High-speed wide-angle neon duel on the Elevated Perimeter Highway (y=5.4m)!
    resetStage('night', false);
    const hwY = this.blueprint.getSurfaceHeightAt(-256, -42);
    pose(racerA, -259, -36, 0, { isNight: true });
    pose(racerB, -253, -31, 0, { isNight: true });
    pose(hyperPolice, -256, -49, 0.04, { isNight: true, sirens: true, boosting: true, time: 0.08 });
    this.enemyGadgets.updateSearchlight(true, -256, hwY, -34, 0);
    renderShot('m7_midnight_expressway', [-247, hwY + 7.2, -62], [-256, hwY + 1.5, -28], 52);

    // 8. M8 PRECINCT SIEGE — Stormy night Downtown showdown: SWAT cruisers flanking armored VAULT RIG!
    resetStage('night', true);
    this.weather.update(0.2, -14, -56);
    pose(vanActor, -14, -48, 0.12, { isNight: true });
    pose(heavyPolice, -19.5, -55, 0.25, { isNight: true, sirens: true, boosting: true, time: 0.08 });
    pose(policeB, -8.5, -56, -0.22, { isNight: true, sirens: true, time: 0.56 });
    this.enemyGadgets.updateSearchlight(true, -14, 0, -48, 0);
    renderShot('m8_precinct_siege', [-2, 13.5, -70], [-14, 2.2, -48], 46);

    // 9. M9 REDLINE FINALE: THE KINGPIN — Crimson Boss roaring down Elevated Highway toward Port Extraction Beacon!
    resetStage('night', true);
    const kpY = this.blueprint.getSurfaceHeightAt(-256, -110);
    this.weather.update(0.2, -256, -110);
    this.setActiveExtraction({ label: 'PORT HIGHWAY ESCAPE', x: -256, z: -60, radius: 17 });
    pose(bossActor, -256, -102, 0, { isNight: true });
    pose(hyperPolice, -253.5, -116, -0.06, { isNight: true, sirens: true, boosting: true, time: 0.08 });
    this.enemyGadgets.spawnOilSlick(-256, kpY, -109, 3.6, 10);
    this.enemyGadgets.updateSearchlight(true, -256, kpY, -102, 0);
    renderShot('m9_the_kingpin', [-245, kpY + 8.5, -128], [-256, kpY + 2.5, -88], 50);

    // Restore live renderer & clean up temporary photo actors
    this.scene.remove(photoGroup);
    this.enemyGadgets.clearAll();
    this.setActiveExtraction(null);
    this.weather.setRain(false);
    this.playerVisual.root.visible = prevPlayerVis;
    this.renderer.setPixelRatio(prevDpr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    return thumbs;
  }

  private syncMenuShowcaseCar(): void {
    const cfg = this.currentVehicleConfig;
    if (this.menuShowcaseCar && this.menuShowcaseVehicleId === cfg.id) return;
    if (this.menuShowcaseCar) {
      this.scene.remove(this.menuShowcaseCar.root);
    }
    this.menuShowcaseVehicleId = cfg.id;
    this.menuShowcaseCar = createVehicleVisual({
      ...cfg.dimensions,
      primaryColor: cfg.colors.primary,
      secondaryColor: cfg.colors.secondary,
      accentColor: cfg.colors.accent,
      isPolice: true,
      bodyStyle: cfg.classId,
      showHpBar: false,
      roofDecal: this.textures.policeRoofDecal,
      enableDynamicLights: false,
    });
    this.menuShowcaseCar.root.visible = false;
    this.scene.add(this.menuShowcaseCar.root);
  }

  private setGameplayVisibility(visible: boolean): void {
    if (this.playerVisual) this.playerVisual.root.visible = visible;
    for (const s of this.suspects) s.visual.root.visible = visible;
    this.remotePlayers.group.visible = visible;
    this.traffic.group.visible = visible && this.mode !== 'multiplayer';
    this.tactical.group.visible = visible;
    this.enemyGadgets.group.visible = visible;
    this.backupManager.group.visible = visible;
    this.vfx.group.visible = visible;
    this.extractionBeacon.visible = visible && Boolean(this.activeExtraction);
  }

  private exitMenuShowcase(restoreEnvironment: boolean): void {
    if (!this.menuShowcaseActive) return;
    this.menuShowcaseActive = false;
    if (this.menuShowcaseCar) this.menuShowcaseCar.root.visible = false;
    this.setGameplayVisibility(true);
    if (restoreEnvironment) {
      this.lighting.applyPreset(this.savedLightingBeforeMenu);
      this.weather.setRain(this.savedRainBeforeMenu);
    }
  }

  private renderFrame(dt: number, alpha: number): void {
    // Dedicated Live 360° Main Menu Backdrop (Hero Cruiser posed on the Elevated Highway Downtown Overlook!)
    const showMainMenuShowcase = this.mainMenu.isVisible();
    this.hud.setMenuBackdropMode(showMainMenuShowcase);

    if (showMainMenuShowcase) {
      this.syncMenuShowcaseCar();
      if (!this.menuShowcaseActive) {
        this.menuShowcaseActive = true;
        this.savedLightingBeforeMenu = this.lighting.getPreset();
        this.savedRainBeforeMenu = this.weather.isRaining();
        this.setGameplayVisibility(false);
        this.lighting.applyPreset('sunset');
        this.weather.setRain(false);
      }

      const heroX = 40;
      const heroZ = -256;
      const heroY = this.blueprint.getSurfaceHeightAt(heroX, heroZ);
      if (this.menuShowcaseCar) {
        this.menuShowcaseCar.root.visible = true;
        this.menuShowcaseCar.updateVisuals({
          x: heroX,
          y: heroY + this.currentVehicleConfig.dimensions.height * 0.5,
          z: heroZ,
          yaw: Math.PI * 0.58,
          roll: 0,
          pitch: 0,
          steerAngle: 0.22,
          braking: false,
          boosting: false,
          sirensOn: true,
          isNight: false,
          time: this.menuShowcaseTime,
        });
      }

      this.world.updateWorldAnimations(this.menuShowcaseTime);
      this.camera.updateMenuShowcase(heroX, heroY, heroZ, this.menuShowcaseTime);
      this.lighting.updateFocus(heroX, heroZ);
      this.renderer.render(this.scene, this.camera.camera);
      return;
    } else if (this.menuShowcaseActive) {
      this.exitMenuShowcase(true);
    }

    const pPose = this.playerVehicle.getInterpolatedTransform(alpha);
    const pVel = this.playerVehicle.getVelocity();
    const isNight = this.lighting.getPreset() === 'night';
    const pInput = this.input.getVehicleInput();

    this.playerVisual.updateVisuals({
      x: pPose.x,
      y: pPose.y,
      z: pPose.z,
      yaw: pPose.yaw,
      roll: this.playerVehicle.visualRoll,
      pitch: this.playerVehicle.visualPitch,
      steerAngle: this.playerVehicle.steerAngle,
      braking: pInput.brake > 0.1,
      boosting: this.playerVehicle.isBoosting,
      sirensOn: this.sirensOn,
      isNight,
      time: this.simTime,
      hpRatio: this.playerHp / this.currentVehicleConfig.maxHp,
    });

    const occludeTargets: Array<{ x: number; y: number; z: number }> = [pPose];
    const radarSuspects: Array<{ x: number; z: number; alive: boolean }> = [];
    const radarBackups = this.backupManager.getPositions();

    for (const s of this.suspects) {
      const sPose = s.vehicle.getInterpolatedTransform(alpha);
      s.visual.updateVisuals({
        x: sPose.x,
        y: sPose.y,
        z: sPose.z,
        yaw: sPose.yaw,
        roll: s.vehicle.visualRoll,
        pitch: s.vehicle.visualPitch,
        steerAngle: s.vehicle.steerAngle,
        braking: !s.alive || s.empTimer > 0,
        boosting: false,
        sirensOn: false,
        isNight,
        time: this.simTime,
        hpRatio: s.hp / s.maxHp,
      });
      radarSuspects.push({ x: sPose.x, z: sPose.z, alive: s.alive });
      if (s.alive) occludeTargets.push(sPose);
    }

    if (this.mode === 'multiplayer') {
      for (const r of this.remotePlayers.getAll()) {
        occludeTargets.push({ x: r.x, y: r.y, z: r.z });
        if (r.role === 'robber') {
          radarSuspects.push({ x: r.x, z: r.z, alive: r.alive });
        } else {
          radarBackups.push({ x: r.x, z: r.z });
        }
      }
    }

    const nearest = this.mode === 'pursuit' ? this.getNearestAliveSuspect(pPose.x, pPose.z) : undefined;
    const nearestRemote = this.mode === 'multiplayer' ? this.getNearestRemoteTarget(pPose.x, pPose.z) : undefined;
    const nearestPose = nearest
      ? nearest.vehicle.getInterpolatedTransform(alpha)
      : nearestRemote
        ? { x: nearestRemote.x, y: nearestRemote.y, z: nearestRemote.z }
        : undefined;

    // Night Chopper Searchlight tracking active suspect (M6, M7, M8, M9)
    const showSearchlight =
      this.mode === 'pursuit' &&
      Boolean(this.activeMission.searchlight) &&
      Boolean(nearestPose) &&
      isNight;
    if (showSearchlight && nearestPose) {
      this.enemyGadgets.updateSearchlight(
        true,
        nearestPose.x,
        Math.max(0, nearestPose.y - 0.7),
        nearestPose.z,
        this.simTime,
      );
    } else {
      this.enemyGadgets.updateSearchlight(false, 0, 0, 0, this.simTime);
    }

    if (this.camera.isInCutscene()) {
      const stillPlaying = this.camera.updateCutscene(dt);
      this.hud.setCutsceneBanner(stillPlaying ? this.camera.getActiveCutsceneCard() : null);
      this.world.updateOcclusion(this.camera.camera.position, occludeTargets, dt);
      this.lighting.updateFocus(this.camera.camera.position.x, this.camera.camera.position.z);
    } else {
      this.camera.update({
        playerPos: pPose,
        playerVel: pVel,
        suspectPos: nearestPose,
        dt,
      });
      this.world.updateOcclusion(this.camera.camera.position, occludeTargets, dt);
      this.lighting.updateFocus(pPose.x, pPose.z);
    }

    this.audio.updateContinuous({
      speedRatio: this.playerVehicle.speed / this.playerVehicle.params.maxSpeed,
      boosting: this.playerVehicle.isBoosting,
      drifting: this.playerVehicle.isDrifting,
      lateralSpeed: this.playerVehicle.lateralSpeed,
      sirensOn: this.sirensOn && this.chaseState === 'active',
      time: this.simTime,
    });

    const tacticalMarkers = this.tactical.getMapMarkers();

    // Throttle 2D Minimap canvas redraws by quality preset & skip hidden FullMap completely!
    const minimapInterval =
      this.graphics.quality === 'low' ? 1 / 15 : this.graphics.quality === 'medium' ? 1 / 25 : 0;
    this.minimapAccum += dt;
    if (this.minimapAccum >= minimapInterval) {
      this.minimapAccum = 0;
      this.minimap.render({
        playerX: pPose.x,
        playerZ: pPose.z,
        playerYaw: pPose.yaw,
        suspects: radarSuspects,
        backups: radarBackups,
        gpsPath: this.gpsPath,
        waypoint: this.customWaypoint,
        traffic: this.mode === 'multiplayer' ? [] : this.traffic.getPositions(),
        tactical: tacticalMarkers,
        extractionPoint: this.activeExtraction,
        time: this.simTime,
      });
    }

    if (this.fullMap.isVisible()) {
      this.fullMap.render({
        playerX: pPose.x,
        playerZ: pPose.z,
        playerYaw: pPose.yaw,
        suspects: radarSuspects,
        gpsPath: this.gpsPath,
        waypoint: this.customWaypoint,
        tactical: tacticalMarkers,
        extractionPoint: this.activeExtraction,
      });
    }

    const save = this.progression.getData();
    const rank = getRankForXp(save.xp);
    const dist = nearestPose ? Math.hypot(nearestPose.x - pPose.x, nearestPose.z - pPose.z) : 0;
    const district = this.blueprint.getDistrictAt(pPose.x, pPose.z);
    const mpRemotes = this.mode === 'multiplayer' ? this.remotePlayers.getAll() : [];
    const mpTotalRobbers =
      (this.mpLocalRole === 'robber' ? 1 : 0) + mpRemotes.filter((r) => r.role === 'robber').length;
    const mpAliveRobbers =
      (this.mpLocalRole === 'robber' && this.mpLocalAlive ? 1 : 0) +
      mpRemotes.filter((r) => r.role === 'robber' && r.alive).length;
    const remainingCount =
      this.mode === 'multiplayer' ? mpAliveRobbers : this.suspects.filter((s) => s.alive).length;
    const totalCount = this.mode === 'multiplayer' ? mpTotalRobbers : this.suspects.length;
    const hpRatioNow = this.playerHp / this.currentVehicleConfig.maxHp;

    let extractionStatus: string | undefined;
    if (this.mode === 'multiplayer') {
      extractionStatus =
        this.mpLocalRole === 'cop'
          ? `YOU: COP · ROOM ${this.mpClient.getRoomCode()}`
          : `YOU: ROBBER · SURVIVE TIMER!`;
    } else if (this.activeExtraction && nearestPose) {
      const sDistEx = Math.hypot(nearestPose.x - this.activeExtraction.x, nearestPose.z - this.activeExtraction.z);
      extractionStatus = `⚠ ${this.activeExtraction.label} · TARGET ${Math.round(sDistEx)}m AWAY`;
    }

    // Project nearest alive suspect (or remote rival in MP) to screen space for the off-screen edge arrow indicator
    let offscreenTarget = { visible: false, x: 0, y: 0, angleRad: 0, distanceM: 0 };
    if ((this.mode === 'pursuit' || this.mode === 'multiplayer') && nearestPose && this.chaseState === 'active') {
      this.camera.camera.updateMatrixWorld();
      this.projVec.set(nearestPose.x, nearestPose.y + 1.0, nearestPose.z).project(this.camera.camera);
      let nx = this.projVec.x;
      let ny = this.projVec.y;
      const behind = this.projVec.z > 1;
      if (behind) {
        nx = -nx;
        ny = -ny;
      }
      const isOffscreen = behind || Math.abs(nx) > 0.94 || Math.abs(ny) > 0.9;
      if (isOffscreen) {
        const W = window.innerWidth;
        const H = window.innerHeight;
        const cx = W * 0.5;
        const cy = H * 0.5;
        const sx = nx;
        const sy = -ny; // screen Y grows downward
        const angleRad = Math.atan2(sy, sx);
        const halfW = W * 0.5 - 56;
        const topSafe = H <= 520 ? 64 : 96;
        const botSafe = H <= 520 ? 84 : 96;
        const halfH = Math.max(40, H * 0.5 - Math.max(topSafe, botSafe));
        const tx = Math.abs(sx) > 1e-4 ? halfW / Math.abs(sx) : Infinity;
        const ty = Math.abs(sy) > 1e-4 ? halfH / Math.abs(sy) : Infinity;
        const tEdge = Math.min(tx, ty);
        offscreenTarget = {
          visible: true,
          x: Math.max(48, Math.min(W - 48, cx + sx * tEdge)),
          y: Math.max(topSafe, Math.min(H - botSafe, cy + sy * tEdge)),
          angleRad,
          distanceM: dist,
        };
      }
    }

    const isMpRobber = this.mode === 'multiplayer' && this.mpLocalRole === 'robber';
    const robberAbilityRatio = isMpRobber ? Math.max(0, 1 - this.mpRobberGadgetCooldown / 9.5) : 0;
    const robberAbilityLabel =
      this.mpRobberGadgetCooldown > 0
        ? `RELOAD ${Math.ceil(this.mpRobberGadgetCooldown)}s`
        : `READY [E] · ${this.mpRobberNextGadget === 'oil_slick' ? 'OIL SLICK' : 'SMOKE'}`;

    this.hud.update(
      {
        mode: this.mode,
        missionLabel: this.mode === 'multiplayer' ? `ROOM ${this.mpClient.getRoomCode() || 'P2P'}` : `M${this.activeMission.number}`,
        district,
        elapsedSec: this.chaseElapsed,
        timeLimitSec: this.mode === 'multiplayer' ? this.mpDurationSec : this.activeMission.timeLimitSec,
        playerHp: this.playerHp,
        playerMaxHp: this.currentVehicleConfig.maxHp,
        vehicleName:
          this.mode === 'multiplayer'
            ? `${this.currentVehicleConfig.name} · ${this.mpLocalRole.toUpperCase()}`
            : `${this.currentVehicleConfig.name} (T${this.currentVehicleConfig.tier})`,
        suspectName: nearest
          ? nearest.name
          : nearestRemote
            ? `${nearestRemote.role === 'robber' ? 'ROBBER' : 'COP'}: ${nearestRemote.name}`
            : this.mode === 'multiplayer'
              ? 'Waiting for rival...'
              : 'All Clear',
        suspectHp: nearest ? nearest.hp : nearestRemote ? nearestRemote.hp : 0,
        suspectMaxHp: nearest ? nearest.maxHp : nearestRemote ? nearestRemote.maxHp : 100,
        suspectsRemaining: remainingCount,
        suspectsTotal: totalCount,
        boostCharge: this.playerVehicle.boostCharge,
        boostReady: this.playerVehicle.isBoostReady(),
        boostActive: this.playerVehicle.isBoosting,
        abilityRatio: isMpRobber ? robberAbilityRatio : this.abilitySystem.getCooldownRatio(),
        abilityReady: isMpRobber ? this.mpRobberGadgetCooldown <= 0 : this.abilitySystem.isReady(),
        abilityLabel: isMpRobber ? robberAbilityLabel : this.abilitySystem.getStatusLabel(),
        speedKmh: this.playerVehicle.speed * 3.6,
        distanceToSuspect: dist,
        extractionStatus,
        bonusLabel: this.mode === 'pursuit' ? this.activeMission.bonusObjective.label : undefined,
        bonusCompleted: this.mode === 'pursuit' ? this.isBonusObjectiveMet(hpRatioNow) : false,
        suspectArmored: Boolean(nearest?.heavyPlating),
        smokeHaze: this.enemyGadgets.getSmokeHaze(),
        offscreenTarget,
        escapeProgress: this.mode === 'pursuit' ? this.escapeTimer / CHASE_CONFIG.ESCAPE_TIME_SEC : 0,
        sirensOn: this.sirensOn && (this.mode !== 'multiplayer' || this.mpLocalRole === 'cop'),
        isMuted: this.audio.isMuted(),
        musicEnabled: this.audio.isMusicEnabled(),
        lightingPreset: this.lighting.getPreset(),
        xp: save.xp,
        credits: save.credits,
        rankTitle: `Lv.${rank.rank} ${rank.title}`,
        takedownCount: save.takedowns,
        fps: this.fpsSmooth,
        debugVisible: this.debugVisible,
        debugLines: [
          `CLASS: ${this.currentVehicleConfig.classId.toUpperCase()} | ABILITY: ${this.abilitySystem.getAbilityMeta().name}`,
          `MODE: ${this.mode.toUpperCase()} | DISTRICT: ${district.toUpperCase()}`,
          `POS: (${pPose.x.toFixed(1)}, ${pPose.z.toFixed(1)}) | SPEED: ${(this.playerVehicle.speed * 3.6).toFixed(0)} km/h`,
          `TARGETS LEFT: ${remainingCount}/${totalCount} | GPS: ${this.gpsPath.length} nodes`,
        ],
      },
      dt,
    );

    // Skip rendering the 3D city behind opaque fullscreen menus (saves 100% GPU in Garage Showroom / Dispatch / Settings!)
    const opaqueOverlayOpen =
      this.garageMenu.isVisible() ||
      this.missionMenu.isVisible() ||
      this.settingsMenu.isVisible() ||
      this.mpLobby.isVisible() ||
      this.fullMap.isVisible();
    if (opaqueOverlayOpen) return;

    if (this.graphics.bloomEnabled) {
      // Dynamic half-res bloom: crisp & subtle in daytime, vivid siren/headlight glow at night
      this.bloomPass.strength = isNight ? 0.48 : 0.2;
      this.bloomPass.threshold = isNight ? 0.85 : 1.08;
      this.bloomPass.radius = isNight ? 0.48 : 0.3;
      this.composer.render();
    } else {
      // Direct WebGL render path (bypasses EffectComposer offscreen FBOs — huge FPS boost on laptops & mobile!)
      this.renderer.render(this.scene, this.camera.camera);
    }
  }

  dispose(): void {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.onResize);
    this.mpClient.disconnect();
    this.garageMenu.dispose();
    this.audio.dispose();
    this.input.dispose();
    this.renderer.dispose();
  }
}
