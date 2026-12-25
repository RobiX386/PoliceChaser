import type { LightingPreset } from '../core/EventBus';
import type { DistrictId } from '../world/map/CityBlueprint';

export type MissionType = 'intercept' | 'extraction' | 'lockdown' | 'ambush' | 'boss_finale';

export type BonusObjectiveKind =
  | 'high_armor'
  | 'stunt_jump'
  | 'explosive_hit'
  | 'roadblock_or_fast'
  | 'near_miss_pack'
  | 'speed_clear';

export interface BonusObjectiveDef {
  kind: BonusObjectiveKind;
  label: string;
  bonusCredits: number;
  threshold?: number;
}

export type EnemyGadgetKind = 'oil_slick' | 'smoke_screen';

export interface SuspectSpawnSpec {
  vehicleId: 'street_racer' | 'muscle_bandit' | 'armored_van';
  codename?: string;
  x: number;
  z: number;
  yaw: number;
  hpMultiplier?: number;
  speedMultiplier?: number;
  isBoss?: boolean;
  /** Takes 50% reduced damage from standard bumps; vulnerable to PIT/T-Bone, Explosives, Roadblocks & InstaRam! */
  heavyPlating?: boolean;
  /** Enemy countermeasures deployed during the chase! */
  gadgets?: EnemyGadgetKind[];
}

export interface ExtractionPointDef {
  label: string;
  x: number;
  z: number;
  radius: number;
}

export interface RadioLineDef {
  callsign: string;
  text: string;
}

export interface StoryChapterDef {
  id: 1 | 2 | 3;
  code: string;
  title: string;
  subtitle: string;
  chapterBonusCredits: number;
}

export interface MissionDef {
  id: string;
  number: number;
  chapter: 1 | 2 | 3;
  type: MissionType;
  codename: string;
  title: string;
  subtitle: string;
  /** Crisp 1-sentence tactical summary shown on Mission cards & Intro Cutscene! */
  briefing: string;
  /** Short mechanic highlight pills for Mission cards (e.g. 'OIL SLICK', 'HEAVY ARMOR'). */
  featureTags: string[];
  recommendedUnit: string;
  district: DistrictId;
  lighting: LightingPreset;
  rain?: boolean;
  /** Enables Chopper Searchlight tracking active target at night! */
  searchlight?: boolean;
  /** Stunt Jumps grant 100% instant InstaRam charge on this mission. */
  stuntFullCharge?: boolean;
  roadblockCount?: number;
  extractionPoint?: ExtractionPointDef;
  /** Optional dynamic reroute: when suspect nears first extraction or drops <55% HP, police block it & suspect diverts! */
  fallbackExtraction?: {
    extractionPoint: ExtractionPointDef;
    radio: RadioLineDef;
    banner: string;
  };
  playerSpawn: { x: number; z: number; yaw: number };
  suspects: SuspectSpawnSpec[];
  /** Optional Phase-2 Boss or Wave-2 reinforcement triggered once initial units are neutralized! */
  phase2Boss?: {
    suspect: SuspectSpawnSpec;
    extractionPoint?: ExtractionPointDef;
    radio: RadioLineDef;
    cutsceneKicker?: string;
    cutsceneTitle?: string;
    cutsceneSub?: string;
    spawnAlliedSwat?: boolean;
  };
  radioIntro: RadioLineDef;
  radioMid?: RadioLineDef;
  bonusObjective: BonusObjectiveDef;
  timeLimitSec: number;
  parTimeSec: number;
  baseXp: number;
}

export const STORY_CHAPTERS: StoryChapterDef[] = [
  {
    id: 1,
    code: 'CHAPTER 01',
    title: 'STREET HEAT',
    subtitle: 'Illegal street racers & highway runners testing Bayview PD response across Suburbs and Midtown.',
    chapterBonusCredits: 600,
  },
  {
    id: 2,
    code: 'CHAPTER 02',
    title: 'HARBOR SYNDICATE',
    subtitle: 'Heavy smugglers & armored convoys moving contraband through Downtown and the rainy Industrial Port.',
    chapterBonusCredits: 1200,
  },
  {
    id: 3,
    code: 'CHAPTER 03',
    title: 'REDLINE LOCKDOWN',
    subtitle: 'High-speed midnight expressway wars culminating in a citywide takedown of the Syndicate Kingpin.',
    chapterBonusCredits: 2500,
  },
];

export const CAMPAIGN_MISSIONS: MissionDef[] = [
  // ======================== CHAPTER 1 — STREET HEAT ========================
  {
    id: 'm1_suburbs',
    number: 1,
    chapter: 1,
    type: 'intercept',
    codename: 'VIPER',
    title: 'Suburbs Shakedown',
    subtitle: 'Interceptează-l pe „Viper” pe Maple Crescent și aleile înguste din Suburbs înainte să dispară.',
    briefing: 'Duel 1v1 pe aleile din Suburbs — Viper lasă perdele de fum când îl lovești.',
    featureTags: ['1v1 CHASE', 'SMOKE'],
    recommendedUnit: 'Patrol T1',
    district: 'suburbs',
    lighting: 'day',
    roadblockCount: 1,
    playerSpawn: { x: -146, z: -192, yaw: 0 },
    suspects: [
      {
        vehicleId: 'street_racer',
        codename: 'VIPER',
        x: -146,
        z: -152,
        yaw: 0,
        speedMultiplier: 0.94,
        gadgets: ['smoke_screen'],
      },
    ],
    radioIntro: {
      callsign: 'DISPATCH',
      text: 'Unit 080, target „Viper” spotted speeding on Maple Crescent. Use InstaRam [SHIFT] to shut him down!',
    },
    radioMid: {
      callsign: 'CHOPPER-04',
      text: 'Viper is smoking — stay on his bumper and finish the takedown!',
    },
    bonusObjective: {
      kind: 'high_armor',
      label: 'Finish with ≥ 65% Armor',
      bonusCredits: 100,
      threshold: 0.65,
    },
    timeLimitSec: 135,
    parTimeSec: 58,
    baseXp: 150,
  },
  {
    id: 'm2_mall_rampage',
    number: 2,
    chapter: 1,
    type: 'intercept',
    codename: 'TWIN SPARKS',
    title: 'Midtown Mall Bust',
    subtitle: '2 piloți ilegali fac haos în jurul Bayview Plaza Mall. Folosește rampa de sărituri din parcare pentru boost!',
    briefing: 'Săriturile de pe rampe încarcă InstaRam 100% — prinde cuplul de piloți în Midtown.',
    featureTags: ['STUNT 100% RAM', 'SMOKE'],
    recommendedUnit: 'Patrol / Muscle T1',
    district: 'commercial',
    lighting: 'day',
    stuntFullCharge: true,
    roadblockCount: 2,
    playerSpawn: { x: 88, z: 22, yaw: 0 },
    suspects: [
      { vehicleId: 'street_racer', codename: 'SPARK-1', x: 66, z: 102, yaw: 0, speedMultiplier: 0.96, gadgets: ['smoke_screen'] },
      { vehicleId: 'street_racer', codename: 'SPARK-2', x: 188, z: 102, yaw: 0, speedMultiplier: 0.96 },
    ],
    radioIntro: {
      callsign: 'DISPATCH',
      text: 'Two street racers tearing up Bayview Plaza Mall! Hit the parking lot Stunt Jump for instant Ram charge.',
    },
    radioMid: {
      callsign: 'CHOPPER-04',
      text: 'One racer down! Tracking the second unit on your radar now.',
    },
    bonusObjective: {
      kind: 'stunt_jump',
      label: 'Land a Stunt Jump during the chase',
      bonusCredits: 150,
    },
    timeLimitSec: 175,
    parTimeSec: 88,
    baseXp: 240,
  },
  {
    id: 'm3_sunset_extraction',
    number: 3,
    chapter: 1,
    type: 'extraction',
    codename: 'MIRAGE',
    title: 'Sunset Extraction',
    subtitle: '„Mirage” fuge din Downtown direct spre rampa de Nord a Autostrăzii. Oprește-l înainte să ajungă la punctul de evadare!',
    briefing: 'Oprește-l pe Mirage înainte de rampa de Nord — ferește-te de petele lui de ulei!',
    featureTags: ['EXTRACTION', 'OIL SLICK'],
    recommendedUnit: 'Muscle / Patrol T1–T2',
    district: 'downtown',
    lighting: 'sunset',
    roadblockCount: 2,
    extractionPoint: {
      label: 'NORTH HIGHWAY EXTRACTION',
      x: -14,
      z: -248,
      radius: 16,
    },
    fallbackExtraction: {
      extractionPoint: {
        label: 'SOUTH MIDTOWN EXTRACTION',
        x: 58,
        z: 248,
        radius: 16,
      },
      radio: {
        callsign: 'CHOPPER-04',
        text: 'North Ramp sealed by SWAT! Mirage is doubling back south toward Midtown South Ramp — stay on him!',
      },
      banner: 'NORTH RAMP BLOCKED! MIRAGE REROUTING SOUTH!',
    },
    playerSpawn: { x: 188, z: 148, yaw: Math.PI },
    suspects: [
      {
        vehicleId: 'muscle_bandit',
        codename: 'MIRAGE',
        x: 188,
        z: 122,
        yaw: Math.PI,
        hpMultiplier: 1.0,
        speedMultiplier: 0.94,
        gadgets: ['oil_slick'],
      },
    ],
    radioIntro: {
      callsign: 'CHOPPER-04',
      text: 'Alert! „Mirage” is bolting for the North Highway Ramp! Intercept before he hits the extraction beacon!',
    },
    radioMid: {
      callsign: 'DISPATCH',
      text: 'Roadblock active on Grand Central Blvd — force Mirage into the barricade!',
    },
    bonusObjective: {
      kind: 'roadblock_or_fast',
      label: 'Takedown under 65s or Roadblock Assist',
      bonusCredits: 180,
      threshold: 65,
    },
    timeLimitSec: 145,
    parTimeSec: 68,
    baseXp: 280,
  },

  // ======================== CHAPTER 2 — HARBOR SYNDICATE ========================
  {
    id: 'm4_downtown_lockdown',
    number: 4,
    chapter: 2,
    type: 'lockdown',
    codename: 'BULLDOG',
    title: 'Downtown Lockdown',
    subtitle: 'Enforcer-ul sindicatului, „Bulldog”, sparge bulevardele din jurul Police HQ. 3 baraje de poliție au blocat ieșirile!',
    briefing: '3 baraje active în Downtown — prinde-i pe Bulldog și Bruiser printre perdelele de fum.',
    featureTags: ['3 ROADBLOCKS', '2 TARGETS', 'SMOKE'],
    recommendedUnit: 'Heavy SUV / Muscle T2',
    district: 'downtown',
    lighting: 'sunset',
    roadblockCount: 3,
    playerSpawn: { x: 96, z: -176, yaw: 0 },
    suspects: [
      {
        vehicleId: 'muscle_bandit',
        codename: 'BULLDOG',
        x: 96,
        z: -126,
        yaw: 0,
        hpMultiplier: 1.05,
        gadgets: ['smoke_screen'],
      },
      {
        vehicleId: 'street_racer',
        codename: 'BRUISER',
        x: 96,
        z: -98,
        yaw: 0,
        hpMultiplier: 0.95,
      },
    ],
    radioIntro: {
      callsign: 'SWAT-LEAD',
      text: 'Downtown is in lockdown with 3 active roadblocks. „Bulldog” and „Bruiser” are tearing up HQ Blvd!',
    },
    radioMid: {
      callsign: 'CHOPPER-04',
      text: 'Heavy damage on the Enforcers! Pin them into a barricade or finish with a PIT maneuver!',
    },
    bonusObjective: {
      kind: 'speed_clear',
      label: 'Clear Downtown Lockdown under 75s',
      bonusCredits: 220,
      threshold: 75,
    },
    timeLimitSec: 165,
    parTimeSec: 78,
    baseXp: 340,
  },
  {
    id: 'm5_harbor_powder_keg',
    number: 5,
    chapter: 2,
    type: 'ambush',
    codename: 'IRONCLAD',
    title: 'Harbor Powder Keg',
    subtitle: 'Convoi blindat în Port pe ploaie torențială! Folosește cisternele și butoaiele explozive de pe chei ca să rupi armura lui „Ironclad”.',
    briefing: 'Blindat Heavy Armor în Port pe furtună — folosește cisternele explozive și lovituri laterale PIT!',
    featureTags: ['HEAVY ARMOR', 'STORM', 'EXPLOSIVES'],
    recommendedUnit: 'Heavy SUV T2',
    district: 'industrial',
    lighting: 'sunset',
    rain: true,
    roadblockCount: 2,
    playerSpawn: { x: -14, z: 96, yaw: -Math.PI / 2 },
    suspects: [
      {
        vehicleId: 'armored_van',
        codename: 'IRONCLAD',
        x: -102,
        z: 120,
        yaw: 0,
        hpMultiplier: 1.2,
        heavyPlating: true,
      },
      { vehicleId: 'muscle_bandit', codename: 'ESCORT-1', x: -196, z: 130, yaw: 0, gadgets: ['oil_slick'] },
    ],
    radioIntro: {
      callsign: 'DISPATCH',
      text: 'Rainstorm rolling over Harbor Port! „Ironclad” is heavily armored — slam him into the red fuel tanks on the dock!',
    },
    radioMid: {
      callsign: 'CHOPPER-04',
      text: 'Convoy formation broken! Watch the wet asphalt and finish the remaining target!',
    },
    bonusObjective: {
      kind: 'explosive_hit',
      label: 'Hit a suspect with a Port Explosive',
      bonusCredits: 260,
    },
    timeLimitSec: 195,
    parTimeSec: 102,
    baseXp: 420,
  },
  {
    id: 'm6_bridge_breakout',
    number: 6,
    chapter: 2,
    type: 'extraction',
    codename: 'SMUGGLER ALPHA',
    title: 'Bridge Breakout',
    subtitle: 'O dubă de contrabandă și cercetașul ei fug din Port spre rampa de Sud din Midtown pe timp de noapte ploioasă!',
    briefing: 'Convoi nocturn sub reflectorul elicopterului — oprește-i înainte de rampa de Sud!',
    featureTags: ['EXTRACTION', 'NIGHT', 'OIL SLICK'],
    recommendedUnit: 'Muscle / Hyper T2',
    district: 'industrial',
    lighting: 'night',
    rain: true,
    searchlight: true,
    roadblockCount: 2,
    extractionPoint: {
      label: 'MIDTOWN SOUTH EXTRACTION',
      x: 58,
      z: 248,
      radius: 17,
    },
    fallbackExtraction: {
      extractionPoint: {
        label: 'EAST LIBERTY EXTRACTION',
        x: 248,
        z: -78,
        radius: 17,
      },
      radio: {
        callsign: 'CHOPPER-04',
        text: 'South Ramp locked down! Smugglers are cutting east toward Liberty Ramp — intercept them!',
      },
      banner: 'SOUTH RAMP BLOCKED! CONVOY REROUTING EAST!',
    },
    playerSpawn: { x: -168, z: 102, yaw: Math.PI / 2 },
    suspects: [
      { vehicleId: 'armored_van', codename: 'SMUGGLER ALPHA', x: -140, z: 100, yaw: Math.PI / 2, speedMultiplier: 0.97 },
      { vehicleId: 'street_racer', codename: 'SCOUT', x: -102, z: 126, yaw: 0, speedMultiplier: 0.97, gadgets: ['oil_slick', 'smoke_screen'] },
    ],
    radioIntro: {
      callsign: 'CHOPPER-04',
      text: 'Smugglers breaking across Central Bridge toward Midtown South Ramp! Stop BOTH units before extraction!',
    },
    radioMid: {
      callsign: 'DISPATCH',
      text: 'One target neutralized — don’t let the survivor reach the South Ramp!',
    },
    bonusObjective: {
      kind: 'high_armor',
      label: 'Finish with ≥ 50% Armor',
      bonusCredits: 280,
      threshold: 0.5,
    },
    timeLimitSec: 190,
    parTimeSec: 98,
    baseXp: 460,
  },

  // ======================== CHAPTER 3 — REDLINE LOCKDOWN ========================
  {
    id: 'm7_midnight_expressway',
    number: 7,
    chapter: 3,
    type: 'intercept',
    codename: 'PHANTOM PACK',
    title: 'Midnight Expressway',
    subtitle: 'Duel nocturn la peste 200 km/h pe Autostrada Perimetrală Suspendată contra celor mai rapide coupe-uri ale sindicatului.',
    briefing: 'Duel la peste 200 km/h pe Autostrada Suspendată printre perdele de fum și ulei.',
    featureTags: ['EXPRESSWAY', 'NIGHT', 'SMOKE'],
    recommendedUnit: 'Hyper T2–T3',
    district: 'highway',
    lighting: 'night',
    searchlight: true,
    roadblockCount: 2,
    playerSpawn: { x: -256, z: -120, yaw: 0 },
    suspects: [
      { vehicleId: 'street_racer', codename: 'PHANTOM', x: -256, z: -55, yaw: 0, speedMultiplier: 1.05, gadgets: ['smoke_screen'] },
      { vehicleId: 'street_racer', codename: 'DRIFT KING', x: -256, z: -20, yaw: 0, speedMultiplier: 1.03, gadgets: ['oil_slick'] },
    ],
    radioIntro: {
      callsign: 'INTERCEPT-2',
      text: 'High-speed expressway pursuit! „Phantom” and „Drift King” are redlining on the elevated ring — engage EMP or InstaRam!',
    },
    radioMid: {
      callsign: 'CHOPPER-04',
      text: 'One expressway runner wrecked! Push the last racer against the concrete barrier!',
    },
    bonusObjective: {
      kind: 'near_miss_pack',
      label: 'Score 3+ Near Misses in the chase',
      bonusCredits: 320,
      threshold: 3,
    },
    timeLimitSec: 170,
    parTimeSec: 82,
    baseXp: 520,
  },
  {
    id: 'm8_precinct_siege',
    number: 8,
    chapter: 3,
    type: 'lockdown',
    codename: 'SYNDICATE CREW',
    title: 'Precinct Siege',
    subtitle: 'Trei unități coordonate ale sindicatului atacă centrul orașului pe furtună. 3 baraje active — curăță tot orașul!',
    briefing: 'Asediu în 2 valuri pe furtună: 2 Enforcers, apoi blindatul Vault Rig + întăriri SWAT!',
    featureTags: ['2 WAVES', 'HEAVY ARMOR', 'STORM'],
    recommendedUnit: 'Heavy / Hyper T3',
    district: 'downtown',
    lighting: 'night',
    rain: true,
    searchlight: true,
    roadblockCount: 3,
    playerSpawn: { x: -14, z: -78, yaw: 0 },
    suspects: [
      { vehicleId: 'muscle_bandit', codename: 'ENFORCER-A', x: -14, z: 22, yaw: 0, hpMultiplier: 1.15, gadgets: ['smoke_screen'] },
      { vehicleId: 'muscle_bandit', codename: 'ENFORCER-B', x: 88, z: 22, yaw: 0, hpMultiplier: 1.15, gadgets: ['oil_slick'] },
    ],
    phase2Boss: {
      suspect: {
        vehicleId: 'armored_van',
        codename: 'VAULT RIG',
        x: -102,
        z: 104,
        yaw: 0,
        hpMultiplier: 1.25,
        heavyPlating: true,
        gadgets: ['oil_slick'],
      },
      radio: {
        callsign: 'SWAT-LEAD',
        text: 'Wave 2! Heavy armored VAULT RIG breaching Harbor Avenue — SWAT backup deployed to assist you!',
      },
      cutsceneKicker: 'WAVE 2 // ARMORED BREACH',
      cutsceneTitle: 'VAULT RIG + SWAT BACKUP',
      cutsceneSub: 'Armură grea — folosește PIT lateral, InstaRam și echipajele SWAT!',
      spawnAlliedSwat: true,
    },
    radioIntro: {
      callsign: 'DISPATCH',
      text: 'All units! Syndicate crew hit Downtown in the storm — 3 hostile vehicles fleeing across city sectors!',
    },
    radioMid: {
      callsign: 'SWAT-LEAD',
      text: 'Targets dropping fast! Stay sharp on the wet streets and sweep the final unit!',
    },
    bonusObjective: {
      kind: 'high_armor',
      label: 'Finish with ≥ 45% Armor',
      bonusCredits: 380,
      threshold: 0.45,
    },
    timeLimitSec: 230,
    parTimeSec: 128,
    baseXp: 620,
  },
  {
    id: 'm9_the_kingpin',
    number: 9,
    chapter: 3,
    type: 'boss_finale',
    codename: 'THE KINGPIN',
    title: 'Redline Finale: The Kingpin',
    subtitle: 'FINALA CAMPANIEI: Doborâți escorta de elită din Downtown, apoi interceptați blindatul șefului sindicatului pe Autostrada Suspendată!',
    briefing: 'FINALA în 2 faze: escorta din Downtown, apoi duel pe autostradă cu Boss-ul blindat The Kingpin!',
    featureTags: ['BOSS FINALE', 'HEAVY ARMOR', 'OIL & SMOKE'],
    recommendedUnit: 'Tier 3 Interceptor',
    district: 'highway',
    lighting: 'night',
    rain: true,
    searchlight: true,
    roadblockCount: 3,
    playerSpawn: { x: -14, z: -110, yaw: 0 },
    suspects: [
      { vehicleId: 'street_racer', codename: 'ACE', x: -14, z: -44, yaw: 0, hpMultiplier: 1.05, gadgets: ['smoke_screen'] },
      { vehicleId: 'muscle_bandit', codename: 'HAMMER', x: 62, z: -78, yaw: Math.PI / 2, hpMultiplier: 1.1, gadgets: ['oil_slick'] },
    ],
    phase2Boss: {
      suspect: {
        vehicleId: 'armored_van',
        codename: 'BOSS // THE KINGPIN',
        x: 110,
        z: -256,
        yaw: Math.PI / 2,
        hpMultiplier: 1.25,
        speedMultiplier: 1.0,
        isBoss: true,
        heavyPlating: true,
        gadgets: ['oil_slick', 'smoke_screen'],
      },
      extractionPoint: {
        label: 'PORT HIGHWAY ESCAPE',
        x: -256,
        z: 165,
        radius: 17,
      },
      radio: {
        callsign: 'CHOPPER-04',
        text: 'PRIORITY ALPHA! THE KINGPIN hit the North-East Highway racing clockwise toward Port Exit! Climb the nearest ramp!',
      },
      cutsceneKicker: 'PHASE 2 // SYNDICATE BOSS',
      cutsceneTitle: 'THE KINGPIN',
      cutsceneSub: 'Blindat cu Oil Slick & Smoke pe Autostrada Suspendată — urcă pe cea mai apropiată rampă!',
    },
    radioIntro: {
      callsign: 'CHIEF',
      text: 'This is it, Unit 080. Take down the Kingpin’s elite escort in Downtown to flush the boss out of hiding!',
    },
    radioMid: {
      callsign: 'DISPATCH',
      text: 'Escort nearly broken — prepare to climb the highway ramp!',
    },
    bonusObjective: {
      kind: 'speed_clear',
      label: 'Capture The Kingpin under 155s',
      bonusCredits: 500,
      threshold: 155,
    },
    timeLimitSec: 270,
    parTimeSec: 155,
    baseXp: 850,
  },
];

export function isMissionUnlocked(
  mission: MissionDef,
  missionStars: Record<string, number>,
): boolean {
  if (mission.number <= 1) return true;
  const prev = CAMPAIGN_MISSIONS.find((m) => m.number === mission.number - 1);
  if (!prev) return true;
  return (missionStars[prev.id] ?? 0) >= 1;
}

export function evaluateMissionStars(
  mission: MissionDef,
  elapsedSec: number,
  playerHpRatio: number,
): 1 | 2 | 3 {
  if (elapsedSec <= mission.parTimeSec && playerHpRatio >= 0.45) {
    return 3;
  }
  if (elapsedSec <= mission.parTimeSec * 1.45 && playerHpRatio >= 0.2) {
    return 2;
  }
  return 1;
}
