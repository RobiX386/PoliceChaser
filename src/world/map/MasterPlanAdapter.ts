import masterJson from '../../../docs/city-plan/master-city-2d.json';
import { RoadGraph } from '../RoadGraph';
import type {
  BridgeDef,
  CityBlueprint,
  DistrictId,
  DistrictZoneBounds,
  ParkingLotDef,
  RepairStationDef,
  RoadKind,
  RoadPathDef,
  Vec2,
  Vec3,
} from './CityBlueprint';

export interface MasterSurface2D {
  id: string;
  kind: string;
  x?: number;
  z?: number;
  w?: number;
  d?: number;
  angle?: number;
  points?: [number, number][];
  color?: string;
}

export interface MasterBuilding2D {
  id: string;
  name?: string;
  kind: string;
  x: number;
  z: number;
  w?: number;
  d?: number;
  angle?: number;
  polygon?: [number, number][];
  radius?: number;
  floors?: number;
  color?: string;
  roofStyle?: string;
  roofColor?: string;
  awnings?: Array<{ side: string; color?: string; stripeColor?: string }>;
  rooftopDetails?: string[];
  driveThrough?: boolean;
}

export interface MasterParkingStall2D {
  x: number;
  z: number;
  w: number;
  d: number;
  angle?: number;
  parkedCarColor?: string;
}

export interface MasterFence2D {
  kind: string;
  width?: number;
  points: [number, number][];
}

export interface MasterGreenery2D {
  kind: string;
  x: number;
  z: number;
  radius?: number;
  color?: string;
}

export interface MasterProp2D {
  kind: string;
  x: number;
  z: number;
  w?: number;
  d?: number;
  angle?: number;
  color?: string;
  label?: string;
  destructible?: boolean;
}

export interface MasterDistrict2D {
  district: string;
  summary: string;
  surfaces: MasterSurface2D[];
  buildings: MasterBuilding2D[];
  parkingStalls: MasterParkingStall2D[];
  fencesAndHedges: MasterFence2D[];
  greenery: MasterGreenery2D[];
  props: MasterProp2D[];
}

export interface MasterHighwayRamp2D {
  id: string;
  name: string;
  district: Exclude<DistrictId, 'highway'>;
  width: number;
  start: [number, number];
  end: [number, number];
}

export interface MasterCity2DData {
  name: string;
  sizeMeters: number;
  worldHalf: number;
  roundabout: { x: number; z: number; radius: number; roadWidth: number; islandRadius: number };
  riverWidth: number;
  riverCenterline: [number, number][];
  bridges: Array<{
    id: string;
    name: string;
    kind: string;
    start: [number, number];
    end: [number, number];
    width: number;
    sidewalkWidth: number;
    deckHeight: number;
    style: string;
  }>;
  highwayRamps?: MasterHighwayRamp2D[];
  roads: Array<{
    id: string;
    name: string;
    kind: RoadKind;
    lanes: number;
    width: number;
    sidewalkWidth: number;
    vergeWidth: number;
    closed?: boolean;
    points: [number, number][];
  }>;
  crosswalks: Array<{ x: number; z: number; width: number; angle: number }>;
  repairStations: RepairStationDef[];
  districts: Record<string, MasterDistrict2D>;
}

export interface HighwayRampDef {
  id: string;
  name: string;
  district: Exclude<DistrictId, 'highway'>;
  width: number;
  start: Vec2;
  end: Vec2;
  /** Points from ground (y=0) up to elevated highway deck (y=HIGHWAY_ELEVATION) */
  points: Vec3[];
}

export const HIGHWAY_ELEVATION = 5.4;
export const HIGHWAY_RING_HALF = 256;
export const HIGHWAY_CORNER_R = 46;
export const MASTER_CITY_2D = masterJson as unknown as MasterCity2DData;

function distToSeg2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { dist: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return { dist: Math.hypot(px - (ax + dx * t), pz - (az + dz * t)), t };
}

/**
 * Smooth cosine S-curve for an elevated highway ramp:
 * rises smoothly from y=0 at t=0 to y=HIGHWAY_ELEVATION by t=0.82 (inner edge of highway deck),
 * then stays completely flush at HIGHWAY_ELEVATION through t=1.0 (highway centerline).
 */
export function evaluateRampHeight(t: number): number {
  const flatTopT = 0.82;
  if (t <= 0) return 0;
  if (t >= flatTopT) return HIGHWAY_ELEVATION;
  const u = t / flatTopT;
  return HIGHWAY_ELEVATION * (0.5 - 0.5 * Math.cos(u * Math.PI));
}

function buildRampPoints3D(start: Vec2, end: Vec2, steps = 16): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({
      x: start.x + (end.x - start.x) * t,
      y: evaluateRampHeight(t),
      z: start.z + (end.z - start.z) * t,
    });
  }
  return pts;
}

function buildBridgePoints3D(
  start: Vec2,
  end: Vec2,
  baseHeight: number,
  deckHeight: number,
  steps = 20,
): Vec3[] {
  const pts: Vec3[] = [];
  const lift = deckHeight - baseHeight;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = start.x + (end.x - start.x) * t;
    const z = start.z + (end.z - start.z) * t;
    let y = baseHeight;
    if (t < 0.3) {
      const u = t / 0.3;
      y = baseHeight + lift * (0.5 - 0.5 * Math.cos(u * Math.PI));
    } else if (t > 0.7) {
      const u = (1 - t) / 0.3;
      y = baseHeight + lift * (0.5 - 0.5 * Math.cos(u * Math.PI));
    } else {
      y = deckHeight;
    }
    pts.push({ x, y, z });
  }
  return pts;
}

export const HIGHWAY_RAMPS: HighwayRampDef[] = (MASTER_CITY_2D.highwayRamps ?? []).map((r) => ({
  id: r.id,
  name: r.name,
  district: r.district,
  width: r.width,
  start: { x: r.start[0], z: r.start[1] },
  end: { x: r.end[0], z: r.end[1] },
  points: buildRampPoints3D({ x: r.start[0], z: r.start[1] }, { x: r.end[0], z: r.end[1] }, 16),
}));

export function createMasterCityBlueprint(): CityBlueprint {
  const data = MASTER_CITY_2D;
  const worldHalf = data.worldHalf; // 280m

  const riverPoints: Vec2[] = data.riverCenterline.map(([x, z]) => ({ x, z }));
  const riverWidth = data.riverWidth;

  // 2 Urban Harbor Bridges (0m -> deckHeight -> 0m) + 1 Elevated South Harbor Viaduct (5.4m -> 6.4m -> 5.4m)
  const bridges: BridgeDef[] = data.bridges.map((b) => ({
    id: b.id,
    name: b.name,
    roadId:
      b.id === 'bridge_west'
        ? 'road_bridge_west'
        : b.id === 'bridge_central'
          ? 'road_bridge_central'
          : 'road_bridge_south',
    start: { x: b.start[0], z: b.start[1] },
    end: { x: b.end[0], z: b.end[1] },
    width: b.width,
    deckHeight: b.deckHeight,
  }));

  const roads: RoadPathDef[] = [];

  for (const r of data.roads) {
    const matchingBridge = bridges.find((b) => b.roadId === r.id);
    if (matchingBridge) {
      const baseY = matchingBridge.id === 'bridge_south_highway' ? HIGHWAY_ELEVATION : 0;
      roads.push({
        id: r.id,
        kind: 'bridge',
        width: matchingBridge.width,
        points: buildBridgePoints3D(
          matchingBridge.start,
          matchingBridge.end,
          baseY,
          matchingBridge.deckHeight,
          20,
        ),
      });
      continue;
    }

    const elevY = r.kind === 'highway' ? HIGHWAY_ELEVATION : 0;
    roads.push({
      id: r.id,
      kind: r.kind,
      width: r.width,
      closed: r.closed,
      points: r.points.map(([x, z]) => ({ x, y: elevY, z })),
    });
  }

  // Add all 5 dedicated elevated highway on/off-ramps cleanly into the road network!
  for (const ramp of HIGHWAY_RAMPS) {
    roads.push({
      id: ramp.id,
      kind: 'highway',
      width: ramp.width,
      points: ramp.points,
    });
  }

  // Build 100% connected RoadGraph (ground streets + 2 urban bridges + 5 ramps + elevated highway + viaduct!)
  // Keep elevated highway nodes separate from ground nodes EXCEPT at the 5 ramp endpoints!
  const roadGraph = new RoadGraph();
  const WELD_RADIUS = 11.5;
  let nodeCounter = 0;
  const nodeElevations = new Map<string, number>();

  const findOrAddNode = (x: number, z: number, y: number, weldRadius = WELD_RADIUS): string => {
    let bestId: string | null = null;
    let bestD = weldRadius;
    for (const existing of roadGraph.nodes.values()) {
      const ey = nodeElevations.get(existing.id) ?? 0;
      if (Math.abs(ey - y) > 2.2) continue;
      const d = Math.hypot(existing.x - x, existing.z - z);
      if (d <= bestD) {
        bestD = d;
        bestId = existing.id;
      }
    }
    if (bestId) return bestId;
    const id = `rn_${nodeCounter++}`;
    roadGraph.addNode(id, x, z, y);
    nodeElevations.set(id, y);
    return id;
  };

  for (const road of roads) {
    const rawPts = road.points;
    if (rawPts.length < 2) continue;

    // For the elevated highway ring, inject exact ramp-top coordinates onto the polyline so every
    // ramp meets hw_ring at a clean 90° T-junction centered in the retaining-wall portal (zero wall clips!).
    const basePts: Vec3[] = [rawPts[0]];
    for (let i = 1; i < rawPts.length; i++) {
      const a = rawPts[i - 1];
      const b = rawPts[i];
      if (road.id === 'hw_ring') {
        const hits: Array<{ t: number; pt: Vec3 }> = [];
        for (const ramp of HIGHWAY_RAMPS) {
          const { dist, t } = distToSeg2D(ramp.end.x, ramp.end.z, a.x, a.z, b.x, b.z);
          if (dist < 4.0 && t > 0.01 && t < 0.99) {
            hits.push({ t, pt: { x: ramp.end.x, y: HIGHWAY_ELEVATION, z: ramp.end.z } });
          }
        }
        hits.sort((u, v) => u.t - v.t);
        for (const h of hits) basePts.push(h.pt);
      }
      basePts.push(b);
    }

    // Subdivide long segments (> 26m) while preserving exact ramp-top T-junction vertices
    const pts: Vec3[] = [basePts[0]];
    for (let i = 1; i < basePts.length; i++) {
      const a = basePts[i - 1];
      const b = basePts[i];
      const segLen = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.max(1, Math.ceil(segLen / 26));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        pts.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          z: a.z + (b.z - a.z) * t,
        });
      }
    }

    const graphNodeIds: string[] = [];
    let lastAdded = pts[0];
    graphNodeIds.push(findOrAddNode(pts[0].x, pts[0].z, pts[0].y, 16));

    const isExactRampTop = (p: Vec3): boolean =>
      road.id === 'hw_ring' &&
      HIGHWAY_RAMPS.some((r) => Math.hypot(p.x - r.end.x, p.z - r.end.z) < 2.5);

    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const isLast = i === pts.length - 1;
      const isRampTop = (isLast && road.id.startsWith('ramp_')) || isExactRampTop(p);
      if (isLast || isRampTop || Math.hypot(p.x - lastAdded.x, p.z - lastAdded.z) >= 20) {
        const nid = findOrAddNode(
          p.x,
          p.z,
          p.y,
          isRampTop ? 6.0 : isLast ? 16 : WELD_RADIUS,
        );
        if (nid !== graphNodeIds[graphNodeIds.length - 1]) {
          graphNodeIds.push(nid);
        }
        lastAdded = p;
      }
    }

    for (let i = 0; i < graphNodeIds.length - 1; i++) {
      roadGraph.connect(graphNodeIds[i], graphNodeIds[i + 1], road.width);
    }
    if (road.closed && graphNodeIds.length > 2) {
      roadGraph.connect(graphNodeIds[graphNodeIds.length - 1], graphNodeIds[0], road.width);
    }
  }

  const parkingLots: ParkingLotDef[] = [
    { id: 'lot_mall', name: 'Midtown Mall Grand Parking', district: 'commercial', cx: 125, cz: 147, width: 102, depth: 66, rotationY: 0, stallRows: 4 },
    { id: 'lot_police_hq', name: 'Police HQ Motor Pool', district: 'downtown', cx: 144, cz: -135, width: 64, depth: 58, rotationY: 0, stallRows: 2 },
    { id: 'lot_port_trucks', name: 'Harbor Truck Staging', district: 'industrial', cx: -155, cz: 224, width: 78, depth: 28, rotationY: 0, stallRows: 2 },
  ];

  const districts: DistrictZoneBounds[] = [
    { id: 'suburbs', label: 'SUBURBS', labelPos: { x: -135, z: -120 }, colorTint: 'rgba(74, 222, 128, 0.14)' },
    { id: 'downtown', label: 'DOWNTOWN', labelPos: { x: 118, z: -125 }, colorTint: 'rgba(56, 189, 248, 0.14)' },
    { id: 'industrial', label: 'INDUSTRIAL / PORT', labelPos: { x: -155, z: 165 }, colorTint: 'rgba(251, 146, 60, 0.16)' },
    { id: 'commercial', label: 'MIDTOWN / MALL', labelPos: { x: 125, z: 135 }, colorTint: 'rgba(192, 132, 252, 0.14)' },
  ];

  const hwRoad = roads.find((r) => r.id === 'hw_ring')!;

  /**
   * 100% single-valued, glitch-free surface elevation across the entire 560m city:
   * Because the solid concrete retaining wall seals off the inner highway edge everywhere except
   * the 5 ramp openings, vehicles can NEVER pass beneath the elevated highway or teleport onto it!
   */
  const getSurfaceHeightAt = (x: number, z: number, _currentGroundY?: number): number => {
    // 1. Check all 3 Harbor Bridges (South Viaduct starts at 5.4m and arches to 6.4m; urban bridges 0 -> deckHeight -> 0)
    for (const br of bridges) {
      const { dist, t } = distToSeg2D(x, z, br.start.x, br.start.z, br.end.x, br.end.z);
      if (dist <= br.width * 0.5 + 1.8) {
        const baseY = br.id === 'bridge_south_highway' ? HIGHWAY_ELEVATION : 0;
        const lift = br.deckHeight - baseY;
        if (t < 0.3) {
          const u = t / 0.3;
          return baseY + lift * (0.5 - 0.5 * Math.cos(u * Math.PI));
        }
        if (t > 0.7) {
          const u = (1 - t) / 0.3;
          return baseY + lift * (0.5 - 0.5 * Math.cos(u * Math.PI));
        }
        return br.deckHeight;
      }
    }

    // 2. Check the 5 Dedicated Highway Ramps (smooth cosine S-curve 0m -> 5.4m)
    for (const ramp of HIGHWAY_RAMPS) {
      const { dist, t } = distToSeg2D(x, z, ramp.start.x, ramp.start.z, ramp.end.x, ramp.end.z);
      if (dist <= ramp.width * 0.5 + 1.8) {
        return evaluateRampHeight(t);
      }
    }

    // 3. Check Elevated Perimeter Highway Ring (constant 5.4m deck!)
    for (let i = 0; i < hwRoad.points.length - 1; i++) {
      const a = hwRoad.points[i];
      const b = hwRoad.points[i + 1];
      if (distToSeg2D(x, z, a.x, a.z, b.x, b.z).dist <= hwRoad.width * 0.5 + 2.2) {
        return HIGHWAY_ELEVATION;
      }
    }

    return 0;
  };

  const isPointOnRoad = (x: number, z: number, extraMargin = 0): boolean => {
    for (const road of roads) {
      const halfW = road.width * 0.5 + extraMargin;
      const pts = road.points;
      const count = road.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < count; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (distToSeg2D(x, z, a.x, a.z, b.x, b.z).dist <= halfW) return true;
      }
    }
    return false;
  };

  const isPointInRiver = (x: number, z: number, extraMargin = 0): boolean => {
    const halfW = riverWidth * 0.5 + extraMargin;
    for (let i = 0; i < riverPoints.length - 1; i++) {
      if (distToSeg2D(x, z, riverPoints[i].x, riverPoints[i].z, riverPoints[i + 1].x, riverPoints[i + 1].z).dist <= halfW) {
        return true;
      }
    }
    return false;
  };

  const isPointInParkingLot = (x: number, z: number, extraMargin = 0): boolean => {
    for (const lot of parkingLots) {
      if (Math.abs(x - lot.cx) <= lot.width * 0.5 + extraMargin && Math.abs(z - lot.cz) <= lot.depth * 0.5 + extraMargin) {
        return true;
      }
    }
    return false;
  };

  const getDistrictAt = (x: number, z: number): DistrictId => {
    for (let i = 0; i < hwRoad.points.length - 1; i++) {
      const a = hwRoad.points[i];
      const b = hwRoad.points[i + 1];
      if (distToSeg2D(x, z, a.x, a.z, b.x, b.z).dist <= 13) return 'highway';
    }
    if (z > 240 && x > -125 && x < -10) return 'highway';
    if (x < -14 && z < 35) return 'suburbs';
    if (x >= -14 && z < 22) return 'downtown';
    if (x < -46 && z >= 35) return 'industrial';
    return 'commercial';
  };

  return {
    worldHalf,
    roads,
    bridges,
    riverPoints,
    riverWidth,
    roundabout: data.roundabout,
    parkingLots,
    landmarks: [],
    repairStations: data.repairStations,
    districts,
    roadGraph,
    getDistrictAt,
    getSurfaceHeightAt,
    isPointOnRoad,
    isPointInRiver,
    isPointInParkingLot,
  };
}
