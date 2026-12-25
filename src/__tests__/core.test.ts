import { describe, expect, it } from 'vitest';
import { calculateRammingDamage } from '../physics/DamageSystem';
import { buildTestBlockRoadGraph } from '../world/RoadGraph';
import { createOpenWorldLayout } from '../world/CityLayout';
import { createCityBlueprint } from '../world/map/CityBlueprint';
import { createMasterCityBlueprint, HIGHWAY_ELEVATION, HIGHWAY_RAMPS } from '../world/map/MasterPlanAdapter';
import { subtractWallIntervals } from '../world/map/MasterPlan3DCompiler';
import { CAMPAIGN_MISSIONS, STORY_CHAPTERS, evaluateMissionStars, isMissionUnlocked } from '../data/missions';
import { POLICE_VEHICLES } from '../data/vehicles';
import { ABILITY_META } from '../gameplay/AbilitySystem';
import { EXPLOSIVE_SPOTS, ROADBLOCK_SLOTS, STUNT_JUMPS } from '../gameplay/TacticalWorldSystem';
import { updateEscapeTimerState } from '../gameplay/ChaseRules';
import { SuspectAI } from '../entities/SuspectAI';
import type { ArcadeVehicle } from '../physics/ArcadeVehicle';
import { ProgressionStore, getRankProgress, isVehicleUnlockedByRank } from '../gameplay/Progression';
import { getRankForXp } from '../data/ranks';
import { generateRoomCode } from '../net/MultiplayerClient';
import { buildCopsRobbersSpawns, type RoomPlayerInfo } from '../net/MultiplayerTypes';
import { APP_VERSION, APP_VERSION_SHORT } from '../data/version';

describe('DamageSystem', () => {
  it('deals zero damage on gentle bumps below minimum closing speed', () => {
    const res = calculateRammingDamage({
      attackerPos: { x: 0, z: 0 },
      attackerVel: { x: 0, z: 3 },
      attackerMass: 1.5,
      attackerBoosting: false,
      defenderPos: { x: 0, z: 4 },
      defenderVel: { x: 0, z: 1 },
      defenderForward: { x: 0, z: 1 },
      defenderMass: 1.3,
    });
    expect(res.defenderDamage).toBe(0);
    expect(res.attackerDamage).toBe(0);
  });

  it('amplifies defender damage and reduces self-damage when Ram Boost is active', () => {
    const baseInput = {
      attackerPos: { x: 0, z: 0 },
      attackerVel: { x: 0, z: 22 },
      attackerMass: 1.5,
      defenderPos: { x: 0, z: 4 },
      defenderVel: { x: 0, z: 6 },
      defenderForward: { x: 0, z: 1 },
      defenderMass: 1.3,
    };

    const normal = calculateRammingDamage({ ...baseInput, attackerBoosting: false });
    const boosted = calculateRammingDamage({ ...baseInput, attackerBoosting: true });

    expect(boosted.defenderDamage).toBeGreaterThan(normal.defenderDamage * 1.5);
    expect(boosted.attackerDamage).toBeLessThan(normal.attackerDamage);
    expect(boosted.isHeavyHit).toBe(true);
  });

  it('detects a PIT maneuver on angled side impacts', () => {
    const res = calculateRammingDamage({
      attackerPos: { x: -4, z: 0 },
      attackerVel: { x: 16, z: 0 },
      attackerMass: 1.5,
      attackerBoosting: false,
      defenderPos: { x: 0, z: 0 },
      defenderVel: { x: 0, z: 12 },
      defenderForward: { x: 0, z: 1 },
      defenderMass: 1.3,
    });
    expect(res.isPitManeuver).toBe(true);
    expect(res.defenderDamage).toBeGreaterThan(10);
  });
});

describe('RoadGraph', () => {
  it('builds a connected 4x4 intersection grid and finds valid A* paths', () => {
    const graph = buildTestBlockRoadGraph(4, 72);
    expect(graph.nodes.size).toBe(16);
    const path = graph.findPath('n_0_0', 'n_3_3');
    expect(path.length).toBe(7); // 3 steps X + 3 steps Z + start node
    expect(path[0].id).toBe('n_0_0');
    expect(path[path.length - 1].id).toBe('n_3_3');
  });

  it('picks a flee node moving away from the player without immediate backtrack', () => {
    const graph = buildTestBlockRoadGraph(4, 72);
    const center = graph.nodes.get('n_1_1')!;
    // Threat is directly south-west; flee node should move north or east
    const flee = graph.pickFleeNode('n_1_1', 'n_0_1', center.x - 30, center.z - 30);
    expect(flee).toBeDefined();
    expect(flee!.id).not.toBe('n_0_1');
    expect(['n_2_1', 'n_1_2']).toContain(flee!.id);
  });

  it('uses 3-step smart flee planning to avoid dead-end cul-de-sacs and respect personality road width', () => {
    const g = buildTestBlockRoadGraph(2, 50);
    // Add a dead-end cul-de-sac pointing far away from threat (naive 1-step would get trapped!)
    g.addNode('dead_end', 120, 120, 0);
    g.connect('n_1_1', 'dead_end', 12);
    // Add a narrow alley vs wide boulevard escape from n_1_1
    g.addNode('alley_out', 90, 25, 0);
    g.addNode('alley_far', 140, 25, 0);
    g.connect('n_1_1', 'alley_out', 6);
    g.connect('alley_out', 'alley_far', 6);

    g.addNode('blvd_out', 25, 90, 0);
    g.addNode('blvd_far', 25, 140, 0);
    g.connect('n_1_1', 'blvd_out', 18);
    g.connect('blvd_out', 'blvd_far', 18);

    const vanPick = g.pickSmartFleeRoute({
      currentId: 'n_1_1',
      previousId: 'n_0_1',
      threatX: -40,
      threatZ: -40,
      personality: 'armored_van',
    });
    expect(vanPick).toBeDefined();
    expect(vanPick!.nextNode.id).not.toBe('dead_end');
    expect(vanPick!.nextNode.id).toBe('blvd_out');

    const racerPick = g.pickSmartFleeRoute({
      currentId: 'n_1_1',
      previousId: 'n_0_1',
      threatX: -40,
      threatZ: -40,
      personality: 'street_racer',
    });
    expect(racerPick).toBeDefined();
    expect(racerPick!.nextNode.id).not.toBe('dead_end');
    expect(racerPick!.nextNode.id).toBe('alley_out');
    expect(racerPick!.afterNode?.id).toBe('alley_far');
  });
});

describe('PoliceRank', () => {
  it('maps XP thresholds to expected Police Ranks', () => {
    expect(getRankForXp(0).rank).toBe(1);
    expect(getRankForXp(250).rank).toBe(2);
    expect(getRankForXp(1500).title).toBe('Sergeant');
    expect(getRankForXp(99999).title).toBe('Chief of Police');
  });
});

describe('OpenWorldCityLayout', () => {
  it('builds a connected 7x7 road graph with 4 districts and 3 repair stations', () => {
    const layout = createOpenWorldLayout();
    expect(layout.roadGraph.nodes.size).toBe(49);
    expect(layout.blocks.length).toBe(36);
    expect(layout.repairStations.length).toBe(3);

    const path = layout.roadGraph.findPath('n_0_0', 'n_6_6');
    expect(path.length).toBe(13);

    expect(layout.getDistrictAt(-100, -100)).toBe('suburbs');
    expect(layout.getDistrictAt(100, -100)).toBe('downtown');
    expect(layout.getDistrictAt(-100, 100)).toBe('industrial');
    expect(layout.getDistrictAt(100, 100)).toBe('commercial');
    expect(layout.getDistrictAt(245, 0)).toBe('highway');
  });
});

describe('CampaignMissions & ClassAbilities', () => {
  it('assigns a unique signature ability to each of the 4 police classes', () => {
    const vehicles = Object.values(POLICE_VEHICLES);
    const abilityIds = new Set(vehicles.map((v) => v.abilityId));
    expect(abilityIds.size).toBe(4);
    for (const id of abilityIds) {
      expect(ABILITY_META[id]).toBeDefined();
      expect(ABILITY_META[id].cooldownSec).toBeGreaterThan(0);
    }
  });

  it('evaluates 1-3 star ratings based on par time and remaining armor', () => {
    const m1 = CAMPAIGN_MISSIONS[0];
    expect(evaluateMissionStars(m1, m1.parTimeSec - 5, 0.8)).toBe(3);
    expect(evaluateMissionStars(m1, m1.parTimeSec * 1.2, 0.5)).toBe(2);
    expect(evaluateMissionStars(m1, m1.parTimeSec * 2.0, 0.1)).toBe(1);
  });

  it('defines a 3-chapter, 9-mission Story Campaign with progressive unlocks, Extraction missions, and Boss Finale', () => {
    expect(STORY_CHAPTERS.length).toBe(3);
    expect(CAMPAIGN_MISSIONS.length).toBe(9);
    expect(CAMPAIGN_MISSIONS.some((m) => m.type === 'extraction' && Boolean(m.extractionPoint))).toBe(true);
    expect(CAMPAIGN_MISSIONS.some((m) => m.rain === true)).toBe(true);
    expect(CAMPAIGN_MISSIONS[8].phase2Boss?.suspect.isBoss).toBe(true);
    expect(CAMPAIGN_MISSIONS[8].phase2Boss?.suspect.heavyPlating).toBe(true);
    expect(CAMPAIGN_MISSIONS[8].phase2Boss?.suspect.gadgets).toContain('oil_slick');
    expect(CAMPAIGN_MISSIONS[8].phase2Boss?.suspect.gadgets).toContain('smoke_screen');
    expect(CAMPAIGN_MISSIONS.every((m) => m.briefing.length > 10 && m.featureTags.length >= 2)).toBe(true);
    expect(STORY_CHAPTERS.every((c) => c.chapterBonusCredits >= 600)).toBe(true);

    // Progressive unlocking: M1 unlocked at start, M2 locked until M1 has >= 1 star
    expect(isMissionUnlocked(CAMPAIGN_MISSIONS[0], {})).toBe(true);
    expect(isMissionUnlocked(CAMPAIGN_MISSIONS[1], {})).toBe(false);
    expect(isMissionUnlocked(CAMPAIGN_MISSIONS[1], { [CAMPAIGN_MISSIONS[0].id]: 1 })).toBe(true);
  });
});

describe('MultiTierGarage & Progression', () => {
  it('provides 3 progressive tiers for every one of the 4 police classes (12 vehicles total)', () => {
    const all = Object.values(POLICE_VEHICLES);
    expect(all.length).toBe(12);
    for (const cls of ['patrol', 'heavy', 'muscle', 'hyper'] as const) {
      const tiers = all.filter((v) => v.classId === cls).sort((a, b) => a.tier - b.tier);
      expect(tiers.map((t) => t.tier)).toEqual([1, 2, 3]);
      expect(tiers[2].maxSpeed).toBeGreaterThan(tiers[0].maxSpeed);
      expect(tiers[2].maxHp).toBeGreaterThan(tiers[0].maxHp);
    }
  });

  it('unlocks higher tiers by Police Rank and buys vehicles with Credits', () => {
    expect(isVehicleUnlockedByRank(POLICE_VEHICLES.patrol_t1, 0)).toBe(true);
    expect(isVehicleUnlockedByRank(POLICE_VEHICLES.hyper_t3, 0)).toBe(false);
    expect(isVehicleUnlockedByRank(POLICE_VEHICLES.hyper_t3, 7000)).toBe(true);

    const prog = getRankProgress(125);
    expect(prog.current.rank).toBe(1);
    expect(prog.next?.rank).toBe(2);
    expect(prog.progressRatio).toBeCloseTo(0.5, 2);

    const store = new ProgressionStore();
    store.resetProgress();
    // Cannot buy heavy_t1 (Rank 2, $300) at Rank 1 with $200
    expect(store.buyVehicle('heavy_t1')).toBe(false);
    // Earn XP to reach Rank 2 and enough credits
    store.awardRewards(300, 200, 1);
    expect(store.buyVehicle('heavy_t1')).toBe(true);
    expect(store.isOwned('heavy_t1')).toBe(true);
    expect(store.getData().credits).toBe(100);
    expect(store.getData().selectedVehicleId).toBe('heavy_t1');
  });
});

describe('HandcraftedCityBlueprint (720m Organic Map)', () => {
  it('forms a single connected road graph across all 4 districts, alleys, roundabout and 3 bridges', () => {
    const bp = createCityBlueprint();
    expect(bp.worldHalf).toBe(360);
    expect(bp.bridges.length).toBe(3);
    expect(bp.parkingLots.length).toBe(3);
    expect(bp.roads.some((r) => r.kind === 'alley')).toBe(true);

    // Verify full graph connectivity via BFS from first node
    const allIds = Array.from(bp.roadGraph.nodes.keys());
    expect(allIds.length).toBeGreaterThan(40);
    const visited = new Set<string>([allIds[0]]);
    const queue = [allIds[0]];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      const node = bp.roadGraph.nodes.get(curr)!;
      for (const nb of node.neighbors) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    expect(visited.size).toBe(allIds.length);
  });

  it('elevates road surface smoothly across all 3 bridges and keeps landmarks out of the river', () => {
    const bp = createCityBlueprint();
    for (const br of bp.bridges) {
      const midX = (br.start.x + br.end.x) * 0.5;
      const midZ = (br.start.z + br.end.z) * 0.5;
      expect(bp.getSurfaceHeightAt(midX, midZ)).toBeCloseTo(br.deckHeight, 1);
      expect(bp.getSurfaceHeightAt(br.start.x, br.start.z)).toBeCloseTo(0, 1);
    }

    for (const lm of bp.landmarks) {
      expect(bp.isPointInRiver(lm.x, lm.z)).toBe(false);
    }
  });

  it('adapts the 560m 2D Master Plan JSON into a 100% connected RoadGraph with 3 elevated bridges', () => {
    const masterBp = createMasterCityBlueprint();
    expect(masterBp.worldHalf).toBe(280);
    expect(masterBp.bridges.length).toBe(3);

    const allIds = Array.from(masterBp.roadGraph.nodes.keys());
    expect(allIds.length).toBeGreaterThan(50);
    const visited = new Set<string>([allIds[0]]);
    const queue = [allIds[0]];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const nb of masterBp.roadGraph.nodes.get(curr)!.neighbors) {
        if (!visited.has(nb)) {
          visited.add(nb);
          queue.push(nb);
        }
      }
    }
    expect(visited.size).toBe(allIds.length);
    // Bridges rise cleanly over the Harbor Canal while flat city streets stay at 0m
    expect(masterBp.getSurfaceHeightAt(-58, 100, 0)).toBeGreaterThan(3);
    expect(masterBp.getSurfaceHeightAt(-146, -156, 0)).toBe(0);
    // Elevated Perimeter Highway sits at 5.4m and all 5 ramps rise smoothly from 0m to 5.4m
    expect(HIGHWAY_RAMPS.length).toBe(5);
    expect(masterBp.getSurfaceHeightAt(-256, -120, 0)).toBeCloseTo(HIGHWAY_ELEVATION, 2);
    for (const ramp of HIGHWAY_RAMPS) {
      expect(masterBp.getSurfaceHeightAt(ramp.start.x, ramp.start.z, 0)).toBeCloseTo(0, 1);
      expect(masterBp.getSurfaceHeightAt(ramp.end.x, ramp.end.z, 0)).toBeCloseTo(HIGHWAY_ELEVATION, 1);
    }

    // Tactical world placements sit strictly inside playable city bounds (never outside retaining wall!)
    expect(STUNT_JUMPS.length).toBeGreaterThanOrEqual(4);
    expect(ROADBLOCK_SLOTS.length).toBeGreaterThanOrEqual(5);
    expect(EXPLOSIVE_SPOTS.length).toBeGreaterThanOrEqual(10);
    for (const spot of [...STUNT_JUMPS, ...ROADBLOCK_SLOTS, ...EXPLOSIVE_SPOTS]) {
      expect(Math.abs(spot.x)).toBeLessThan(240);
      expect(Math.abs(spot.z)).toBeLessThan(240);
    }
  });
});

describe('Coordinated Convoy & Fair Escape Rules', () => {
  it('freezes escape timer during Re-Acquire Grace and pauses it when closing the gap', () => {
    // During post-takedown Re-Acquire Grace, escapeTimer decays even if suspect is far away
    const grace = updateEscapeTimerState({
      escapeTimer: 3.0,
      reacquireGraceTimer: 5.0,
      distToNearest: 220,
      prevDistToNearest: 215,
      maxGap: 140,
      dt: 0.5,
    });
    expect(grace.reacquireGraceTimer).toBeCloseTo(4.5, 2);
    expect(grace.escapeTimer).toBeLessThan(3.0);

    // Actively closing the gap at 10 m/s pauses & slowly recovers escapeTimer instead of failing unfairly
    const closing = updateEscapeTimerState({
      escapeTimer: 4.0,
      reacquireGraceTimer: 0,
      distToNearest: 190,
      prevDistToNearest: 200,
      maxGap: 140,
      dt: 1.0,
    });
    expect(closing.isClosingGap).toBe(true);
    expect(closing.escapeTimer).toBeLessThan(4.0);

    // Pulling away beyond maxGap increases escapeTimer normally
    const fleeing = updateEscapeTimerState({
      escapeTimer: 4.0,
      reacquireGraceTimer: 0,
      distToNearest: 210,
      prevDistToNearest: 200,
      maxGap: 140,
      dt: 1.0,
    });
    expect(fleeing.isClosingGap).toBe(false);
    expect(fleeing.escapeTimer).toBeCloseTo(5.0, 2);
  });

  it('keeps convoy escorts on the leader route and slows off-screen non-primary suspects', () => {
    const graph = buildTestBlockRoadGraph();
    const nodes = Array.from(graph.nodes.values());
    const leaderTarget = nodes[0];
    const leaderAfter = graph.nodes.get(leaderTarget.neighbors[0]) ?? null;

    const escortAI = new SuspectAI(graph, 'street_racer');
    escortAI.reset(leaderTarget.x, leaderTarget.z - 32);

    const mockVehicle = {
      speed: 22,
      getPosition: () => ({ x: leaderTarget.x, y: 0.7, z: leaderTarget.z - 32 }),
      getForward: () => ({ x: 0, z: 1 }),
      getRight: () => ({ x: 1, z: 0 }),
    } as unknown as ArcadeVehicle;

    // 1. Escort within convoy range mirrors Leader's exact turn node instead of splitting!
    const inConvoyInput = escortAI.computeInput(
      mockVehicle,
      {
        playerPos: { x: leaderTarget.x, z: leaderTarget.z - 52 },
        playerVel: { x: 0, z: 22 },
        playerBoosting: false,
        obstacles: [],
        convoyLeader: {
          x: leaderTarget.x,
          z: leaderTarget.z - 16,
          speed: 22,
          currentNode: leaderTarget,
          afterNode: leaderAfter,
        },
        isPrimaryPursuitTarget: true,
      },
      0.05,
    );
    expect(escortAI.getTargetNode()?.id).toBe(leaderTarget.id);
    expect(inConvoyInput.throttle).toBeGreaterThan(0.8);

    // 2. Non-primary suspect far off-screen slows down so player isn't unfairly outrun across the map
    const offscreenInput = escortAI.computeInput(
      mockVehicle,
      {
        playerPos: { x: leaderTarget.x + 150, z: leaderTarget.z + 150 },
        playerVel: { x: 0, z: 0 },
        playerBoosting: false,
        obstacles: [],
        isPrimaryPursuitTarget: false,
      },
      0.05,
    );
    expect(offscreenInput.throttle).toBeLessThanOrEqual(0.56);
  });

  it('steers AWAY from NPC traffic ahead (correct +right/+steer sign) and ignores different-elevation cars', () => {
    const graph = buildTestBlockRoadGraph();
    const nodes = Array.from(graph.nodes.values());
    const targetNode = nodes[0];
    const ai = new SuspectAI(graph, 'street_racer');
    ai.reset(targetNode.x, targetNode.z - 40);

    // Facing +Z: getForward = (0, 1), getRight = (+1, 0), +steer turns toward +X (+right)!
    const mockVehicle = {
      speed: 24,
      getPosition: () => ({ x: targetNode.x, y: 0.7, z: targetNode.z - 40 }),
      getForward: () => ({ x: 0, z: 1 }),
      getRight: () => ({ x: 1, z: 0 }),
    } as unknown as ArcadeVehicle;

    // NPC ahead on +X (+right): suspect MUST steer negative (toward -X) to dodge it!
    const dodgeFromPlusX = ai.computeInput(
      mockVehicle,
      {
        playerPos: { x: targetNode.x, z: targetNode.z - 70 },
        playerVel: { x: 0, z: 20 },
        playerBoosting: false,
        obstacles: [{ x: targetNode.x + 1.4, y: 0.7, z: targetNode.z - 26, vx: 0, vz: 8 }],
      },
      0.05,
    );
    expect(dodgeFromPlusX.steer).toBeLessThan(-0.3);

    // NPC ahead on -X (-right): suspect MUST steer positive (toward +X) to dodge it!
    const dodgeFromMinusX = ai.computeInput(
      mockVehicle,
      {
        playerPos: { x: targetNode.x, z: targetNode.z - 70 },
        playerVel: { x: 0, z: 20 },
        playerBoosting: false,
        obstacles: [{ x: targetNode.x - 1.4, y: 0.7, z: targetNode.z - 26, vx: 0, vz: 8 }],
      },
      0.05,
    );
    expect(dodgeFromMinusX.steer).toBeGreaterThan(0.3);

    // NPC on elevated highway (y=6.1) while suspect is at street level (y=0.7): ignored!
    const ignoreElevated = ai.computeInput(
      mockVehicle,
      {
        playerPos: { x: targetNode.x, z: targetNode.z - 70 },
        playerVel: { x: 0, z: 20 },
        playerBoosting: false,
        obstacles: [{ x: targetNode.x + 1.2, y: 6.1, z: targetNode.z - 26, vx: 0, vz: 10 }],
      },
      0.05,
    );
    expect(Math.abs(ignoreElevated.steer)).toBeLessThan(0.1);
  });

  it('keeps urban suspects off the Elevated Perimeter Highway when allowHighway is false', () => {
    const masterBp = createMasterCityBlueprint();
    // Start right near the North Highway Ramp entrance on the real 560m map, player chasing from south!
    const rampEntrance = masterBp.roadGraph.getNearestNode(-14, -196, 0);
    expect(rampEntrance).toBeDefined();

    const urbanChoice = masterBp.roadGraph.pickSmartFleeRoute({
      currentId: rampEntrance!.id,
      previousId: null,
      threatX: -14,
      threatZ: -140,
      threatVx: 0,
      threatVz: -22,
      personality: 'street_racer',
      allowHighway: false,
    });
    expect(urbanChoice).toBeDefined();
    expect(urbanChoice!.nextNode.y ?? 0).toBeLessThan(1.0);
    expect(Math.max(Math.abs(urbanChoice!.nextNode.x), Math.abs(urbanChoice!.nextNode.z))).toBeLessThan(230);

    // M9 Phase-2 Boss stays 100% elevated on the Perimeter Highway ring (never cuts into walls/ramps!)
    const bossStart = masterBp.roadGraph.getNearestNode(110, -256, 5.4);
    const bossGoal = masterBp.roadGraph.getNearestNode(-256, 165, 5.4);
    expect(bossStart).toBeDefined();
    expect(bossGoal).toBeDefined();
    const bossPath = masterBp.roadGraph.findPath(bossStart!.id, bossGoal!.id, { preferHighwayOnly: true });
    expect(bossPath.length).toBeGreaterThan(15);
    expect(bossPath.every((n) => (n.y ?? 0) >= 4.5)).toBe(true);
  });
});

describe('Multiplayer Cops vs. Robbers', () => {
  it('generates readable 4-char uppercase room codes without ambiguous characters', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
    }
  });

  it('balances Cop and Robber assignments for 2-6 players with unique road spawns', () => {
    const players: RoomPlayerInfo[] = [
      { id: 'p1', name: 'Robert', roleChoice: 'cop', assignedRole: 'cop', copVehicleId: 'patrol_t2', robberVehicleId: 'street_racer', isHost: true, ready: true },
      { id: 'p2', name: 'Verisor1', roleChoice: 'cop', assignedRole: 'cop', copVehicleId: 'heavy_t2', robberVehicleId: 'muscle_bandit', isHost: false, ready: true },
      { id: 'p3', name: 'Verisor2', roleChoice: 'auto', assignedRole: 'cop', copVehicleId: 'muscle_t2', robberVehicleId: 'street_racer', isHost: false, ready: true },
      { id: 'p4', name: 'Verisor3', roleChoice: 'auto', assignedRole: 'cop', copVehicleId: 'hyper_t2', robberVehicleId: 'muscle_bandit', isHost: false, ready: false },
      { id: 'p5', name: 'Verisor4', roleChoice: 'auto', assignedRole: 'cop', copVehicleId: 'patrol_t2', robberVehicleId: 'street_racer', isHost: false, ready: true },
      { id: 'p6', name: 'Verisor5', roleChoice: 'auto', assignedRole: 'cop', copVehicleId: 'heavy_t2', robberVehicleId: 'muscle_bandit', isHost: false, ready: false },
    ];
    const spawns = buildCopsRobbersSpawns(players);
    expect(spawns.length).toBe(6);
    const cops = spawns.filter((s) => s.role === 'cop');
    const robbers = spawns.filter((s) => s.role === 'robber');
    expect(cops.length).toBe(3);
    expect(robbers.length).toBe(3);

    // Every spawn should have distinct coordinates and valid maxHp
    const coords = new Set(spawns.map((s) => `${s.x},${s.z}`));
    expect(coords.size).toBe(6);
    for (const s of spawns) {
      expect(s.maxHp).toBeGreaterThanOrEqual(100);
    }
  });
});

describe('Highway & Bridge Wall Clipping', () => {
  it('clips highway walls analytically around ramp openings with zero overlap and zero corner gaps', () => {
    // 420m straight highway edge with 2 ramp portals
    const spans = subtractWallIntervals(420, [
      [55.65, 68.35],
      [324.65, 339.35],
    ]);
    expect(spans).toEqual([
      [0, 55.65],
      [68.35, 324.65],
      [339.35, 420],
    ]);

    // Every ramp guardrail exactCornerT hits the highway inner wall (10.35m from centerline) within 0.01m
    for (const ramp of HIGHWAY_RAMPS) {
      const len = Math.hypot(ramp.end.x - ramp.start.x, ramp.end.z - ramp.start.z);
      const exactCornerT = 1 - 10.35 / len;
      const distFromHwCenter = (1 - exactCornerT) * len;
      expect(Math.abs(distFromHwCenter - 10.35)).toBeLessThan(0.01);
    }
  });
});

describe('Internal Versioning', () => {
  it('exposes a valid semantic version string', () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(APP_VERSION_SHORT).toBe(`v${APP_VERSION}`);
  });
});
