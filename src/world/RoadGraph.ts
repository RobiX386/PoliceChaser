export interface RoadNode {
  id: string;
  x: number;
  z: number;
  y?: number;
  neighbors: string[];
}

export interface RoadSegment {
  from: string;
  to: string;
  width: number;
}

export type SuspectPersonality = 'street_racer' | 'muscle_bandit' | 'armored_van';

export interface SmartFleeOptions {
  currentId: string;
  previousId: string | null;
  threatX: number;
  threatZ: number;
  threatVx?: number;
  threatVz?: number;
  headingX?: number;
  headingZ?: number;
  personality?: SuspectPersonality;
  /** When false (urban city missions), suspects avoid climbing onto the Elevated Perimeter Highway! */
  allowHighway?: boolean;
  /** Recently visited node IDs to discourage boring repetitive loops. */
  recentNodeIds?: readonly string[];
}

export interface SmartFleeResult {
  nextNode: RoadNode;
  afterNode: RoadNode | null;
}

export class RoadGraph {
  readonly nodes = new Map<string, RoadNode>();
  readonly segments: RoadSegment[] = [];
  private readonly edgeWidths = new Map<string, number>();

  private edgeKey(aId: string, bId: string): string {
    return aId < bId ? `${aId}|${bId}` : `${bId}|${aId}`;
  }

  addNode(id: string, x: number, z: number, y = 0): RoadNode {
    const node: RoadNode = { id, x, z, y, neighbors: [] };
    this.nodes.set(id, node);
    return node;
  }

  connect(aId: string, bId: string, width = 16): void {
    const a = this.nodes.get(aId);
    const b = this.nodes.get(bId);
    if (!a || !b) return;
    if (!a.neighbors.includes(bId)) a.neighbors.push(bId);
    if (!b.neighbors.includes(aId)) b.neighbors.push(aId);
    const key = this.edgeKey(aId, bId);
    const prev = this.edgeWidths.get(key) ?? 0;
    if (width > prev) {
      this.edgeWidths.set(key, width);
    }
    this.segments.push({ from: aId, to: bId, width });
  }

  getEdgeWidth(aId: string, bId: string): number {
    return this.edgeWidths.get(this.edgeKey(aId, bId)) ?? 14;
  }

  getNearestNode(x: number, z: number, preferredY?: number): RoadNode | undefined {
    let best: RoadNode | undefined;
    let bestScore = Infinity;
    for (const node of this.nodes.values()) {
      const dx = node.x - x;
      const dz = node.z - z;
      const d2 = dx * dx + dz * dz;
      const elevPenalty =
        preferredY !== undefined ? Math.pow(((node.y ?? 0) - preferredY) * 12, 2) : 0;
      const score = d2 + elevPenalty;
      if (score < bestScore) {
        bestScore = score;
        best = node;
      }
    }
    return best;
  }

  /**
   * Standard A* pathfinding between two road nodes.
   * When `preferHighwayOnly` is true (e.g. Elevated Highway Boss chases), ground-level
   * shortcuts are heavily penalized so vehicles stay cleanly on the elevated viaduct ring!
   */
  findPath(startId: string, goalId: string, opts?: { preferHighwayOnly?: boolean }): RoadNode[] {
    if (startId === goalId) {
      const n = this.nodes.get(startId);
      return n ? [n] : [];
    }
    if (!this.nodes.has(startId) || !this.nodes.has(goalId)) return [];

    const preferHw = Boolean(opts?.preferHighwayOnly);
    const goal = this.nodes.get(goalId)!;
    const openSet = new Set<string>([startId]);
    const cameFrom = new Map<string, string>();
    const gScore = new Map<string, number>([[startId, 0]]);
    const fScore = new Map<string, number>([
      [startId, this.dist(this.nodes.get(startId)!, goal)],
    ]);

    while (openSet.size > 0) {
      let currentId = '';
      let lowestF = Infinity;
      for (const id of openSet) {
        const f = fScore.get(id) ?? Infinity;
        if (f < lowestF) {
          lowestF = f;
          currentId = id;
        }
      }

      if (currentId === goalId) {
        const path: RoadNode[] = [];
        let curr: string | undefined = currentId;
        while (curr) {
          path.push(this.nodes.get(curr)!);
          curr = cameFrom.get(curr);
        }
        return path.reverse();
      }

      openSet.delete(currentId);
      const current = this.nodes.get(currentId)!;
      const currentG = gScore.get(currentId) ?? Infinity;

      for (const neighborId of current.neighbors) {
        const neighbor = this.nodes.get(neighborId);
        if (!neighbor) continue;
        let stepCost = this.dist(current, neighbor);
        if (preferHw && (neighbor.y ?? 0) < 4.0) {
          stepCost *= 6.0; // Stay strictly on the 5.4m Elevated Highway ring!
        }
        const tentativeG = currentG + stepCost;
        if (tentativeG < (gScore.get(neighborId) ?? Infinity)) {
          cameFrom.set(neighborId, currentId);
          gScore.set(neighborId, tentativeG);
          fScore.set(neighborId, tentativeG + this.dist(neighbor, goal));
          openSet.add(neighborId);
        }
      }
    }

    return [];
  }

  /**
   * Legacy 1-step flee selector (kept for compatibility and unit tests).
   */
  pickFleeNode(currentId: string, previousId: string | null, threatX: number, threatZ: number): RoadNode | undefined {
    const current = this.nodes.get(currentId);
    if (!current || current.neighbors.length === 0) return undefined;

    let bestNode: RoadNode | undefined;
    let bestScore = -Infinity;

    for (const neighborId of current.neighbors) {
      const n = this.nodes.get(neighborId);
      if (!n) continue;

      const distToThreat = Math.hypot(n.x - threatX, n.z - threatZ);
      const isBacktrack = neighborId === previousId && current.neighbors.length > 1;
      const backtrackPenalty = isBacktrack ? -45 : 0;
      const score = distToThreat + backtrackPenalty;

      if (score > bestScore) {
        bestScore = score;
        bestNode = n;
      }
    }

    return bestNode;
  }

  /**
   * Multi-step (3-ply) tactical escape planner for SuspectAI:
   * - Looks 3 intersections ahead to completely avoid cul-de-sacs & dead-end traps
   * - Anticipates the player's intercept vector (threatX/Z + threatVx/Vz * 1.5s)
   * - Applies distinct personality preferences (alleys/highway for street_racer, wide avenues for armored_van)
   * - Returns both `nextNode` and `afterNode` so SuspectAI can brake predictively before sharp corners!
   */
  pickSmartFleeRoute(opts: SmartFleeOptions): SmartFleeResult | undefined {
    const current = this.nodes.get(opts.currentId);
    if (!current || current.neighbors.length === 0) return undefined;

    const personality = opts.personality ?? 'street_racer';
    const allowHighway = opts.allowHighway ?? false;
    const recentSet = opts.recentNodeIds && opts.recentNodeIds.length > 0 ? new Set(opts.recentNodeIds) : null;
    const predThreatX = opts.threatX + (opts.threatVx ?? 0) * 1.45;
    const predThreatZ = opts.threatZ + (opts.threatVz ?? 0) * 1.45;

    const isHighwayOrRamp = (n: RoadNode): boolean => {
      const chebyshev = Math.max(Math.abs(n.x), Math.abs(n.z));
      const y = n.y ?? 0;
      return chebyshev >= 230 || y >= 4.2 || (y >= 0.8 && chebyshev >= 205);
    };

    const scoreEdgeForPersonality = (from: RoadNode, to: RoadNode): number => {
      const w = this.getEdgeWidth(from.id, to.id);
      const isAlley = w <= 8.5;
      const fromHw = isHighwayOrRamp(from);
      const toHw = isHighwayOrRamp(to);
      const isDeadEnd = to.neighbors.length <= 1;

      let bonus = 0;
      if (isDeadEnd) bonus -= 140; // Never trap yourself in a cul-de-sac!
      if (to.neighbors.length >= 3) bonus += 20; // Prefer rich urban junctions with multiple escape routes!
      if (recentSet && recentSet.has(to.id)) bonus -= 52; // Avoid looping the same block endlessly

      if (!allowHighway) {
        if (toHw) {
          // Strongly reject climbing ramps or staying on the Perimeter Highway during city chases!
          bonus -= fromHw ? 90 : 185;
        } else if (fromHw && !toHw) {
          // If somehow pushed onto the highway, immediately take the next exit back into the city!
          bonus += 120;
        }
        // Gentle urban-interior pull so chases stay in rich city streets instead of hugging outer borders
        const radial = Math.max(Math.abs(to.x), Math.abs(to.z));
        if (radial > 180) {
          bonus -= (radial - 180) * 0.7;
        }
      } else if (toHw || w >= 19) {
        bonus += 28; // Expressly favor the Elevated Highway on Highway / Boss missions
      }

      if (personality === 'street_racer') {
        if (isAlley) bonus += 24; // Loves tight suburban shortcut alleys
      } else if (personality === 'armored_van') {
        if (isAlley) bonus -= 55; // Too bulky for narrow 6m alleys
        if (w >= 14 && !toHw) bonus += 18;
      } else {
        // muscle_bandit: favors wide avenues & urban corners for aggressive jukes
        if (isAlley) bonus -= 10;
        if (w >= 13 && !toHw) bonus += 14;
      }
      return bonus;
    };

    const saturateFleeDist = (d: number): number => (d <= 140 ? d : 140 + (d - 140) * 0.16);

    const evaluateDepth = (
      node: RoadNode,
      prevId: string,
      depth: number,
    ): { score: number; bestNext: RoadNode | null } => {
      const distNow = Math.hypot(node.x - opts.threatX, node.z - opts.threatZ);
      const distPred = Math.hypot(node.x - predThreatX, node.z - predThreatZ);
      const baseScore = allowHighway
        ? distNow * 0.55 + distPred * 0.75
        : saturateFleeDist(distNow) * 0.55 + saturateFleeDist(distPred) * 0.75;

      if (depth <= 0 || node.neighbors.length === 0) {
        return { score: baseScore, bestNext: null };
      }

      let bestSub = -Infinity;
      let bestChild: RoadNode | null = null;
      for (const nid of node.neighbors) {
        if (nid === prevId && node.neighbors.length > 1) continue;
        const child = this.nodes.get(nid);
        if (!child) continue;
        const edgeBonus = scoreEdgeForPersonality(node, child) * (depth === 2 ? 0.6 : 0.35);
        const childEval = evaluateDepth(child, node.id, depth - 1);
        const total = childEval.score + edgeBonus;
        if (total > bestSub) {
          bestSub = total;
          bestChild = child;
        }
      }

      return {
        score: baseScore * 0.4 + (bestSub === -Infinity ? -90 : bestSub * 0.65),
        bestNext: bestChild,
      };
    };

    let bestFirst: RoadNode | undefined;
    let bestSecond: RoadNode | null = null;
    let bestScore = -Infinity;

    for (const neighborId of current.neighbors) {
      const n = this.nodes.get(neighborId);
      if (!n) continue;

      const isBacktrack = neighborId === opts.previousId && current.neighbors.length > 1;
      const backtrackPenalty = isBacktrack ? -85 : 0;

      // Penalize driving straight TOWARD the player when already close
      const toNx = n.x - current.x;
      const toNz = n.z - current.z;
      const segLen = Math.hypot(toNx, toNz) || 1;
      const toThreatX = opts.threatX - current.x;
      const toThreatZ = opts.threatZ - current.z;
      const threatDist = Math.hypot(toThreatX, toThreatZ) || 1;
      const towardThreatDot = (toNx * toThreatX + toNz * toThreatZ) / (segLen * threatDist);
      const headOnPenalty = threatDist < 65 && towardThreatDot > 0.45 ? -55 * towardThreatDot : 0;

      // Slight flow momentum bonus so the car prefers smooth lines over jerky 180s
      let flowBonus = 0;
      if (opts.headingX !== undefined && opts.headingZ !== undefined) {
        const align = (toNx * opts.headingX + toNz * opts.headingZ) / segLen;
        flowBonus = align * 12;
      }

      const edgeBonus = scoreEdgeForPersonality(current, n);
      const lookahead = evaluateDepth(n, current.id, 2);
      const total = lookahead.score + edgeBonus + backtrackPenalty + headOnPenalty + flowBonus;

      if (total > bestScore) {
        bestScore = total;
        bestFirst = n;
        bestSecond = lookahead.bestNext;
      }
    }

    return bestFirst ? { nextNode: bestFirst, afterNode: bestSecond } : undefined;
  }

  private dist(a: RoadNode, b: RoadNode): number {
    return Math.hypot(a.x - b.x, a.z - b.z);
  }
}

/**
 * Builds a clean 4x4 intersection grid (3x3 city blocks) for the Vertical Slice test arena.
 */
export function buildTestBlockRoadGraph(gridSize = 4, blockSpacing = 72): RoadGraph {
  const graph = new RoadGraph();
  const half = ((gridSize - 1) * blockSpacing) / 2;

  for (let gx = 0; gx < gridSize; gx++) {
    for (let gz = 0; gz < gridSize; gz++) {
      const id = `n_${gx}_${gz}`;
      graph.addNode(id, gx * blockSpacing - half, gz * blockSpacing - half);
    }
  }

  for (let gx = 0; gx < gridSize; gx++) {
    for (let gz = 0; gz < gridSize; gz++) {
      const id = `n_${gx}_${gz}`;
      if (gx + 1 < gridSize) graph.connect(id, `n_${gx + 1}_${gz}`, 16);
      if (gz + 1 < gridSize) graph.connect(id, `n_${gx}_${gz + 1}`, 16);
    }
  }

  return graph;
}
