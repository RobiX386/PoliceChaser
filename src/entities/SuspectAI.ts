import type { VehicleInputState } from '../core/InputManager';
import type { ArcadeVehicle } from '../physics/ArcadeVehicle';
import type { RoadGraph, RoadNode, SuspectPersonality } from '../world/RoadGraph';
import type { ObstacleAvoidanceSample } from '../world/map/OrganicCityBuilder';

export interface ConvoyLeaderInfo {
  x: number;
  z: number;
  speed: number;
  currentNode: RoadNode | null;
  afterNode: RoadNode | null;
}

export interface SuspectPerception {
  playerPos: { x: number; z: number };
  playerVel: { x: number; z: number };
  playerBoosting: boolean;
  obstacles: Array<{ x: number; y?: number; z: number; vx?: number; vz?: number }>;
  /** Optional story extraction destination — suspect uses A* to race directly toward it! */
  extractionPoint?: { x: number; z: number };
  /** Present on escort suspects in multi-suspect groups so the convoy travels together! */
  convoyLeader?: ConvoyLeaderInfo;
  /** True if this suspect is the player's closest/active pursuit target (false enables off-screen pacing). */
  isPrimaryPursuitTarget?: boolean;
  /** False on urban city missions so suspects stay in city streets instead of looping on the Perimeter Highway. */
  allowHighway?: boolean;
  sampleObstacleAvoidance?: (
    x: number,
    z: number,
    fwdX: number,
    fwdZ: number,
    lookDist?: number,
    avoidFoliage?: boolean,
  ) => ObstacleAvoidanceSample;
}

export class SuspectAI {
  private readonly graph: RoadGraph;
  private readonly personality: SuspectPersonality;
  private currentNode: RoadNode | null = null;
  private afterNode: RoadNode | null = null;
  private previousNodeId: string | null = null;

  // Stuck detection (tracks both low speed and lack of net displacement)
  private stuckTimer = 0;
  private reverseTimer = 0;
  private reverseSteer = 1;
  private consecutiveStucks = 0;
  private cleanDriveTimer = 0;
  private emergencyUnstuckRequested = false;
  private lastAnchorX = 0;
  private lastAnchorZ = 0;
  private anchorCheckTimer = 0;

  // Tactical evasive / combat timers
  private jukeTimer = 0;
  private jukeDir = 0;
  private jukeCooldown = 0;
  private brakeCheckTimer = 0;
  private brakeCheckCooldown = 0;
  private extractionPath: RoadNode[] = [];
  private extractionRepathTimer = 0;
  private regroupPath: RoadNode[] = [];
  private regroupRepathTimer = 0;
  private recentNodeIds: string[] = [];
  private overtakeSide = 1;
  private overtakeCommitTimer = 0;

  constructor(graph: RoadGraph, personality: SuspectPersonality = 'street_racer') {
    this.graph = graph;
    this.personality = personality;
  }

  reset(x: number, z: number, groundY = 0): void {
    this.currentNode = this.graph.getNearestNode(x, z, groundY) ?? null;
    this.afterNode = null;
    this.previousNodeId = null;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
    this.consecutiveStucks = 0;
    this.cleanDriveTimer = 0;
    this.emergencyUnstuckRequested = false;
    this.lastAnchorX = x;
    this.lastAnchorZ = z;
    this.anchorCheckTimer = 0;
    this.jukeTimer = 0;
    this.jukeCooldown = 0;
    this.brakeCheckTimer = 0;
    this.brakeCheckCooldown = 0;
    this.extractionPath = [];
    this.extractionRepathTimer = 0;
    this.regroupPath = [];
    this.regroupRepathTimer = 0;
    this.recentNodeIds = this.currentNode ? [this.currentNode.id] : [];
    this.overtakeSide = 1;
    this.overtakeCommitTimer = 0;
  }

  private recordVisitedNode(id: string): void {
    if (this.recentNodeIds[this.recentNodeIds.length - 1] === id) return;
    this.recentNodeIds.push(id);
    if (this.recentNodeIds.length > 6) {
      this.recentNodeIds.shift();
    }
  }

  getTargetNode(): RoadNode | null {
    return this.currentNode;
  }

  getConvoyRoute(): { currentNode: RoadNode | null; afterNode: RoadNode | null } {
    return { currentNode: this.currentNode, afterNode: this.afterNode };
  }

  consumeEmergencyUnstuck(): boolean {
    if (!this.emergencyUnstuckRequested) return false;
    this.emergencyUnstuckRequested = false;
    this.consecutiveStucks = 0;
    this.stuckTimer = 0;
    this.reverseTimer = 0;
    return true;
  }

  computeInput(
    vehicle: ArcadeVehicle,
    perception: SuspectPerception,
    dt: number,
  ): VehicleInputState {
    const pos = vehicle.getPosition();
    const fwd = vehicle.getForward();
    const right = vehicle.getRight();
    const {
      playerPos,
      playerVel,
      playerBoosting,
      obstacles,
      extractionPoint,
      convoyLeader,
      isPrimaryPursuitTarget = true,
      allowHighway = false,
      sampleObstacleAvoidance,
    } = perception;

    if (this.jukeCooldown > 0) this.jukeCooldown -= dt;
    if (this.jukeTimer > 0) this.jukeTimer -= dt;
    if (this.brakeCheckCooldown > 0) this.brakeCheckCooldown -= dt;
    if (this.brakeCheckTimer > 0) this.brakeCheckTimer -= dt;
    if (this.overtakeCommitTimer > 0) this.overtakeCommitTimer -= dt;

    // 1. Smart Stuck Detection & Directional Recovery
    if (this.reverseTimer > 0) {
      this.reverseTimer -= dt;
      return {
        throttle: 0,
        brake: 1,
        steer: this.reverseSteer,
        drift: false,
        boost: false,
      };
    }

    this.anchorCheckTimer += dt;
    if (this.anchorCheckTimer >= 0.8) {
      const moved = Math.hypot(pos.x - this.lastAnchorX, pos.z - this.lastAnchorZ);
      this.lastAnchorX = pos.x;
      this.lastAnchorZ = pos.z;
      this.anchorCheckTimer = 0;
      if (moved < 2.2) {
        this.stuckTimer += 0.85;
      } else {
        this.stuckTimer = Math.max(0, this.stuckTimer - 0.5);
      }
    }

    if (Math.abs(vehicle.speed) < 2.2) {
      this.stuckTimer += dt;
      this.cleanDriveTimer = 0;
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 1.4);
      this.cleanDriveTimer += dt;
      if (this.cleanDriveTimer > 3.5) {
        this.consecutiveStucks = 0;
      }
    }

    if (this.stuckTimer > 1.05) {
      this.stuckTimer = 0;
      this.consecutiveStucks += 1;

      if (this.consecutiveStucks >= 3) {
        // Hard-wedged against a wall/roadblock after 2 reverse attempts -> trigger clean road reposition!
        this.emergencyUnstuckRequested = true;
        return { throttle: 0, brake: 0, steer: 0, drift: false, boost: false };
      }

      const isHeavyVan = this.personality === 'armored_van';
      this.reverseTimer =
        this.consecutiveStucks >= 2
          ? isHeavyVan
            ? 1.55
            : 1.25
          : isHeavyVan
            ? 1.2
            : 0.9;

      if (this.consecutiveStucks >= 2) {
        // Flip steer direction on second try so we don't repeat the exact same wedge angle
        this.reverseSteer = -this.reverseSteer;
        if (this.currentNode) this.recordVisitedNode(this.currentNode.id);
      } else {
        // Prefer steering away from the blocked wall if obstacle sensor sees one; else away from player
        let steerPick = 1;
        if (sampleObstacleAvoidance) {
          const probe = sampleObstacleAvoidance(pos.x + fwd.x * 2.5, pos.z + fwd.z * 2.5, fwd.x, fwd.z, 2.2);
          if (probe.pushX !== 0 || probe.pushZ !== 0) {
            const repelRight = probe.pushX * right.x + probe.pushZ * right.z;
            steerPick = repelRight >= 0 ? -1 : 1;
          } else {
            const rightDot = (playerPos.x - pos.x) * right.x + (playerPos.z - pos.z) * right.z;
            steerPick = rightDot >= 0 ? 1 : -1;
          }
        } else {
          const rightDot = (playerPos.x - pos.x) * right.x + (playerPos.z - pos.z) * right.z;
          steerPick = rightDot >= 0 ? 1 : -1;
        }
        this.reverseSteer = steerPick;
      }

      // Force fresh escape target once unstuck (avoiding previously blocked node!)
      const nearest = this.graph.getNearestNode(pos.x, pos.z, Math.max(0, pos.y - 0.7));
      if (nearest) {
        const fresh = this.graph.pickSmartFleeRoute({
          currentId: nearest.id,
          previousId: this.consecutiveStucks >= 2 ? (this.currentNode?.id ?? null) : null,
          threatX: playerPos.x,
          threatZ: playerPos.z,
          threatVx: playerVel.x,
          threatVz: playerVel.z,
          personality: this.personality,
          allowHighway,
          recentNodeIds: this.recentNodeIds,
        });
        if (fresh) {
          this.previousNodeId = nearest.id;
          this.currentNode = fresh.nextNode;
          this.afterNode = fresh.afterNode;
          this.recordVisitedNode(nearest.id);
        }
      }
      return { throttle: 0, brake: 1, steer: this.reverseSteer, drift: false, boost: false };
    }

    // 2. Routing: Extraction A* Rush OR Coordinated Convoy Escort OR 3-Step Lookahead Escape Routing
    const groundY = Math.max(0, pos.y - 0.7);
    let convoyThrottleScale = 1.0;

    if (extractionPoint) {
      this.extractionRepathTimer -= dt;
      if (this.extractionRepathTimer <= 0 || this.extractionPath.length === 0) {
        this.extractionRepathTimer = 0.85;
        const onElevatedHighway = allowHighway && groundY >= 3.8;
        const startN = this.graph.getNearestNode(pos.x, pos.z, groundY);
        const goalN = this.graph.getNearestNode(
          extractionPoint.x,
          extractionPoint.z,
          onElevatedHighway ? 5.4 : undefined,
        );
        if (startN && goalN) {
          this.extractionPath = this.graph.findPath(startN.id, goalN.id, {
            preferHighwayOnly: onElevatedHighway && (goalN.y ?? 0) >= 4.0,
          });
        }
      }
      while (
        this.extractionPath.length > 1 &&
        Math.hypot(this.extractionPath[0].x - pos.x, this.extractionPath[0].z - pos.z) < 16
      ) {
        this.extractionPath.shift();
      }
      if (this.extractionPath.length > 0) {
        this.currentNode = this.extractionPath[0];
        this.afterNode = this.extractionPath[1] ?? {
          id: 'extraction_goal',
          x: extractionPoint.x,
          z: extractionPoint.z,
          neighbors: [],
        };
      }
    } else if (convoyLeader) {
      // Coordinated Convoy Escort: share the Leader's turns & regroup via A* if separated!
      const distToLeader = Math.hypot(convoyLeader.x - pos.x, convoyLeader.z - pos.z);
      const leaderFwdOffset = (convoyLeader.x - pos.x) * fwd.x + (convoyLeader.z - pos.z) * fwd.z;

      if (distToLeader > 54) {
        // Separated from convoy — plot A* path right back toward the leader's route!
        this.regroupRepathTimer -= dt;
        if (this.regroupRepathTimer <= 0 || this.regroupPath.length === 0) {
          this.regroupRepathTimer = 0.85;
          const startN = this.graph.getNearestNode(pos.x, pos.z, groundY);
          const goalN =
            convoyLeader.currentNode ?? this.graph.getNearestNode(convoyLeader.x, convoyLeader.z, groundY);
          if (startN && goalN) {
            this.regroupPath = this.graph.findPath(startN.id, goalN.id);
          }
        }
        while (
          this.regroupPath.length > 1 &&
          Math.hypot(this.regroupPath[0].x - pos.x, this.regroupPath[0].z - pos.z) < 16
        ) {
          this.regroupPath.shift();
        }
        if (this.regroupPath.length > 0) {
          this.currentNode = this.regroupPath[0];
          this.afterNode = this.regroupPath[1] ?? convoyLeader.afterNode;
        }
      } else if (convoyLeader.currentNode) {
        // In convoy formation: mirror Leader's exact turn decision so the pack never splits!
        this.regroupPath = [];
        const distToLeaderNode = Math.hypot(
          convoyLeader.currentNode.x - pos.x,
          convoyLeader.currentNode.z - pos.z,
        );
        if (distToLeaderNode < 16 && convoyLeader.afterNode) {
          this.currentNode = convoyLeader.afterNode;
          this.afterNode = null;
        } else {
          this.currentNode = convoyLeader.currentNode;
          this.afterNode = convoyLeader.afterNode;
        }
      }

      // Convoy formation pacing: don't bolt way ahead of a slower leader!
      if (leaderFwdOffset < -10 && distToLeader > 20) {
        convoyThrottleScale = 0.72;
      } else if (leaderFwdOffset < -2 && distToLeader > 14 && vehicle.speed > convoyLeader.speed + 4) {
        convoyThrottleScale = 0.84;
      }
    } else {
      if (!this.currentNode) {
        const nearest = this.graph.getNearestNode(pos.x, pos.z, groundY);
        if (nearest) {
          const res = this.graph.pickSmartFleeRoute({
            currentId: nearest.id,
            previousId: null,
            threatX: playerPos.x,
            threatZ: playerPos.z,
            threatVx: playerVel.x,
            threatVz: playerVel.z,
            headingX: fwd.x,
            headingZ: fwd.z,
            personality: this.personality,
            allowHighway,
            recentNodeIds: this.recentNodeIds,
          });
          this.previousNodeId = nearest.id;
          this.currentNode = res ? res.nextNode : nearest;
          this.afterNode = res ? res.afterNode : null;
          this.recordVisitedNode(nearest.id);
        }
      }

      if (this.currentNode) {
        const distToNode = Math.hypot(this.currentNode.x - pos.x, this.currentNode.z - pos.z);
        const advanceRadius = Math.max(12, Math.min(18, Math.abs(vehicle.speed) * 0.48));
        if (distToNode < advanceRadius) {
          const res = this.graph.pickSmartFleeRoute({
            currentId: this.currentNode.id,
            previousId: this.previousNodeId,
            threatX: playerPos.x,
            threatZ: playerPos.z,
            threatVx: playerVel.x,
            threatVz: playerVel.z,
            headingX: fwd.x,
            headingZ: fwd.z,
            personality: this.personality,
            allowHighway,
            recentNodeIds: this.recentNodeIds,
          });
          if (res) {
            this.recordVisitedNode(this.currentNode.id);
            this.previousNodeId = this.currentNode.id;
            this.currentNode = res.nextNode;
            this.afterNode = res.afterNode;
          }
        }
      }
    }

    if (!this.currentNode) {
      return { throttle: 0.75, brake: 0, steer: 0, drift: false, boost: false };
    }

    // 3. Base Navigation Aim (blends slightly toward afterNode near apex for smooth racing line!)
    const distToCurr = Math.hypot(this.currentNode.x - pos.x, this.currentNode.z - pos.z) || 1;
    let aimX = this.currentNode.x;
    let aimZ = this.currentNode.z;

    let upcomingCornerAngle = 0;
    if (this.afterNode) {
      const v1x = (this.currentNode.x - pos.x) / distToCurr;
      const v1z = (this.currentNode.z - pos.z) / distToCurr;
      const v2dx = this.afterNode.x - this.currentNode.x;
      const v2dz = this.afterNode.z - this.currentNode.z;
      const v2Len = Math.hypot(v2dx, v2dz) || 1;
      const v2x = v2dx / v2Len;
      const v2z = v2dz / v2Len;
      const bendDot = Math.max(-1, Math.min(1, v1x * v2x + v1z * v2z));
      upcomingCornerAngle = Math.acos(bendDot);

      // Start smoothly bending into the next road when within 24m of the intersection
      if (distToCurr < 24 && upcomingCornerAngle < 1.9) {
        const blend = (1 - distToCurr / 24) * 0.35;
        aimX = this.currentNode.x + (this.afterNode.x - this.currentNode.x) * blend;
        aimZ = this.currentNode.z + (this.afterNode.z - this.currentNode.z) * blend;
      }
    }

    const toAimX = aimX - pos.x;
    const toAimZ = aimZ - pos.z;
    const aimDist = Math.hypot(toAimX, toAimZ) || 1;
    const dirX = toAimX / aimDist;
    const dirZ = toAimZ / aimDist;

    // Signed steering angle (+ left, - right)
    const cross = fwd.z * dirX - fwd.x * dirZ;
    const dot = fwd.x * dirX + fwd.z * dirZ;
    const navAngle = Math.atan2(cross, dot);

    // 4a. Static Fence / Wall / Hedge / Bush Avoidance (only at ground level; never interfere on 5.4m elevated highway!)
    // Coordinate convention: +steer turns toward +right (cos(yaw), -sin(yaw)), -steer turns toward -right!
    const lookDist = Math.max(18, Math.min(34, Math.abs(vehicle.speed) * 1.05));
    let envSteer = 0;
    let hardWallAhead = false;
    if (sampleObstacleAvoidance && groundY < 2.5) {
      const distPlayerNow = Math.hypot(playerPos.x - pos.x, playerPos.z - pos.z);
      const avoidFoliage = distPlayerNow > 12;
      const env = sampleObstacleAvoidance(pos.x, pos.z, fwd.x, fwd.z, Math.min(24, lookDist), avoidFoliage);
      // env.push points AWAY from walls; project onto +right so +steer turns TOWARD env.push (away from wall!)
      envSteer = env.pushX * right.x + env.pushZ * right.z;
      envSteer = Math.max(-1.15, Math.min(1.15, envSteer));
      hardWallAhead = env.hardWallAhead;
    }

    // 4b. Predictive NPC Traffic & Sibling Vehicle Weaving!
    // Uses relative velocity prediction, elevation filtering & sticky overtake side to cleanly pass NPC cars.
    let avoidSteer = 0;
    let emergencySlow = false;
    let closestThreatFwd = Infinity;
    const ownVx = fwd.x * vehicle.speed;
    const ownVz = fwd.z * vehicle.speed;

    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      if (ob.y !== undefined && Math.abs(ob.y - pos.y) > 2.6) continue;
      const ox = ob.x - pos.x;
      const oz = ob.z - pos.z;
      const dSq = ox * ox + oz * oz;
      if (dSq < 1.2 || dSq > lookDist * lookDist) continue;

      const fwdDist = ox * fwd.x + oz * fwd.z;
      if (fwdDist < 0.8 || fwdDist > lookDist) continue;
      const latDist = ox * right.x + oz * right.z;

      // Predict obstacle position at time-to-closest-approach (handles oncoming & slower same-lane NPCs!)
      const relVx = (ob.vx ?? 0) - ownVx;
      const relVz = (ob.vz ?? 0) - ownVz;
      const closingSpd = Math.max(6, -(relVx * fwd.x + relVz * fwd.z));
      const ttc = Math.min(0.85, fwdDist / closingSpd);
      const predOx = ox + relVx * ttc;
      const predOz = oz + relVz * ttc;
      const predFwd = predOx * fwd.x + predOz * fwd.z;
      const predLat = predOx * right.x + predOz * right.z;

      // Check whichever lateral offset is tighter (current or predicted collision corridor)
      const effLat = Math.abs(predLat) < Math.abs(latDist) && predFwd > -2 ? predLat : latDist;
      const effFwd = Math.min(fwdDist, Math.max(1.0, predFwd));
      const corridorHalf = 4.6;
      if (Math.abs(effLat) > corridorHalf) continue;

      // +steer turns toward +right, so if obstacle is on +right (effLat > 0), steer NEGATIVE (-1) to dodge!
      let awaySign: number;
      if (Math.abs(effLat) < 0.85) {
        // Dead-center ahead: commit to one clean passing side (away from walls if any!)
        if (this.overtakeCommitTimer <= 0) {
          if (Math.abs(envSteer) > 0.15) {
            this.overtakeSide = envSteer >= 0 ? 1 : -1;
          } else {
            this.overtakeSide = effLat >= 0 ? -1 : 1;
          }
          this.overtakeCommitTimer = 0.65;
        }
        awaySign = this.overtakeSide;
      } else {
        awaySign = effLat >= 0 ? -1 : 1;
      }

      const urgency = Math.pow(Math.max(0, 1 - effFwd / lookDist), 1.15);
      const latFactor = Math.max(0.35, 1 - Math.abs(effLat) / (corridorHalf + 0.4));
      avoidSteer += awaySign * urgency * latFactor * 2.2;

      if (effFwd < closestThreatFwd) closestThreatFwd = effFwd;
      if (effFwd < 10.5 && Math.abs(effLat) < 2.45) {
        emergencySlow = true;
      }
    }
    avoidSteer = Math.max(-1.3, Math.min(1.3, avoidSteer));

    // 5. Tactical Player Interactions (Anti-InstaRam Juke, Side-Swipe, Defensive Blocking, Brake-Check!)
    const relPx = playerPos.x - pos.x;
    const relPz = playerPos.z - pos.z;
    const distToPlayer = Math.hypot(relPx, relPz);
    const playerFwd = relPx * fwd.x + relPz * fwd.z; // < 0 means player is behind suspect
    const playerLat = relPx * right.x + relPz * right.z; // > 0 means player is on suspect's +right side

    let combatSteer = 0;

    // Anti-InstaRam Evasive Juke: player closing fast directly behind!
    if (
      this.jukeCooldown <= 0 &&
      playerFwd < -2.5 &&
      playerFwd > -22 &&
      Math.abs(playerLat) < 3.4
    ) {
      const pSpeedToward = ((pos.x - playerPos.x) * playerVel.x + (pos.z - playerPos.z) * playerVel.z) / (distToPlayer || 1);
      if (playerBoosting || pSpeedToward > Math.abs(vehicle.speed) + 6) {
        this.jukeTimer = this.personality === 'street_racer' ? 0.42 : 0.34;
        this.jukeCooldown = this.personality === 'street_racer' ? 2.4 : 3.6;
        // Swerve AWAY from player's lateral offset (+steer turns toward +right, so dodge opposite!)
        this.jukeDir = playerLat >= 0 ? -1 : 1;
      }
    }

    if (this.jukeTimer > 0) {
      combatSteer += this.jukeDir * 0.72;
    }

    if (this.personality === 'muscle_bandit') {
      // Aggressive side-swipe INTO player when player pulls alongside! (+steer turns toward +right)
      if (Math.abs(playerFwd) < 3.6 && Math.abs(playerLat) > 2.2 && Math.abs(playerLat) < 6.4 && vehicle.speed > 12) {
        combatSteer += playerLat > 0 ? 0.42 : -0.42;
      }
      // Occasional brake-check when player tailgates directly behind
      if (
        this.brakeCheckCooldown <= 0 &&
        playerFwd < -3.5 &&
        playerFwd > -10 &&
        Math.abs(playerLat) < 2.2 &&
        vehicle.speed > 20
      ) {
        this.brakeCheckTimer = 0.28;
        this.brakeCheckCooldown = 5.5;
      }
    } else if (this.personality === 'armored_van') {
      // Defensive blocking: shift smoothly INTO player's overtaking lane
      if (playerFwd < -1.5 && playerFwd > -14 && Math.abs(playerLat) > 1.8 && Math.abs(playerLat) < 5.5 && vehicle.speed > 10) {
        combatSteer += playerLat > 0 ? 0.32 : -0.32;
      }
    }

    // Tactical convoy defense: escort cars actively screen the player to protect the leader!
    if (convoyLeader && !hardWallAhead && playerFwd < -1.2 && playerFwd > -12 && Math.abs(playerLat) > 1.6 && Math.abs(playerLat) < 5.2 && vehicle.speed > 11) {
      combatSteer += playerLat > 0 ? 0.26 : -0.26;
    }

    // Prevent combat swerves from driving into walls or oncoming traffic
    if (hardWallAhead || Math.abs(avoidSteer) > 0.35) {
      combatSteer *= 0.15;
    }

    // Yield navigation authority briefly during an active NPC dodge so nav doesn't pull back into the traffic car!
    const navWeight = Math.abs(avoidSteer) > 0.45 ? 0.45 : Math.abs(avoidSteer) > 0.2 ? 0.72 : 1.0;
    const totalSteer = Math.max(-1, Math.min(1, navAngle * 1.95 * navWeight + avoidSteer + envSteer + combatSteer));
    const sharpTurn = Math.abs(navAngle) > 0.62;

    // 6. Predictive Corner Braking + Adaptive Throttle + Convoy & Off-Screen Pacing
    let throttle = (sharpTurn ? 0.68 : 0.98) * convoyThrottleScale;
    let brake = 0;

    if (hardWallAhead && vehicle.speed > 13) {
      brake = Math.max(brake, 0.45);
      throttle *= 0.5;
    }

    // Predictive brake BEFORE arriving at a sharp 70°–110° intersection at high speed!
    if (upcomingCornerAngle > 1.05 && distToCurr < 28 && vehicle.speed > 20) {
      const cornerFactor = Math.min(1, (upcomingCornerAngle - 0.9) * 0.8);
      brake = Math.max(brake, 0.52 * cornerFactor);
      throttle *= 0.45;
    }
    if (Math.abs(navAngle) > 1.45 && vehicle.speed > 13) {
      brake = Math.max(brake, 0.72);
      throttle = 0.2;
    }
    if (emergencySlow && vehicle.speed > 12) {
      brake = Math.max(brake, closestThreatFwd < 6.5 ? 0.72 : 0.48);
      throttle *= 0.35;
    } else if (closestThreatFwd < 15 && Math.abs(avoidSteer) > 0.4 && vehicle.speed > 18) {
      throttle *= 0.76;
    }
    if (this.brakeCheckTimer > 0) {
      brake = Math.max(brake, 0.75);
      throttle = 0;
    }

    // Smart Off-Screen & Extraction Approach Pacing:
    // - Non-primary targets slow down if separated while player fights their partner
    // - Extraction targets ease off slightly if player is far away (e.g., climbing a highway ramp!) so chases stay fair!
    if (!isPrimaryPursuitTarget && distToPlayer > 55) {
      const offscreenCap = distToPlayer > 95 ? 0.56 : 0.72;
      throttle = Math.min(throttle, offscreenCap);
    } else if (extractionPoint && distToPlayer > 75) {
      throttle = Math.min(throttle, distToPlayer > 125 ? 0.54 : 0.68);
    } else if (distToPlayer > 115) {
      throttle *= 0.68;
    } else if (distToPlayer > 78) {
      throttle *= 0.8;
    } else if (distToPlayer < 22 && brake === 0 && convoyThrottleScale >= 0.95) {
      throttle = 1.0;
    }

    const wantDrift =
      (sharpTurn || (upcomingCornerAngle > 1.15 && distToCurr < 16)) &&
      vehicle.speed > (this.personality === 'armored_van' ? 24 : 17);

    return {
      throttle,
      brake,
      steer: totalSteer,
      drift: wantDrift,
      boost: false,
    };
  }
}
