import { RoadGraph } from '../RoadGraph';

export type DistrictId = 'suburbs' | 'downtown' | 'industrial' | 'commercial' | 'highway';
export type RoadKind = 'highway' | 'avenue' | 'suburban' | 'alley' | 'bridge' | 'port';

export interface Vec2 {
  x: number;
  z: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RoadPathDef {
  id: string;
  kind: RoadKind;
  width: number;
  points: Vec3[];
  closed?: boolean;
  /** Optional node IDs to connect endpoints cleanly to existing junctions */
  connectStartTo?: string;
  connectEndTo?: string;
}

export interface BridgeDef {
  id: string;
  name: string;
  roadId: string;
  start: Vec2;
  end: Vec2;
  width: number;
  deckHeight: number;
}

export interface ParkingLotDef {
  id: string;
  name: string;
  district: Exclude<DistrictId, 'highway'>;
  cx: number;
  cz: number;
  width: number;
  depth: number;
  rotationY: number;
  stallRows: number;
}

export interface LandmarkPlotDef {
  id: string;
  kind:
    | 'police_hq'
    | 'civic_park'
    | 'port_crane'
    | 'drive_through_warehouse'
    | 'shopping_mall'
    | 'gas_station';
  district: Exclude<DistrictId, 'highway'>;
  x: number;
  z: number;
  width: number;
  depth: number;
  rotationY: number;
}

export interface RepairStationDef {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  district: DistrictId;
}

export interface DistrictZoneBounds {
  id: Exclude<DistrictId, 'highway'>;
  label: string;
  labelPos: Vec2;
  /** Non-overlapping polygon / box hints for Etapa 2 district builders */
  colorTint: string;
}

export interface CityBlueprint {
  worldHalf: number; // 360m -> 720m x 720m total playable city
  roads: RoadPathDef[];
  bridges: BridgeDef[];
  riverPoints: Vec2[];
  riverWidth: number;
  roundabout: { x: number; z: number; radius: number; roadWidth: number };
  parkingLots: ParkingLotDef[];
  landmarks: LandmarkPlotDef[];
  repairStations: RepairStationDef[];
  districts: DistrictZoneBounds[];
  roadGraph: RoadGraph;
  getDistrictAt: (x: number, z: number) => DistrictId;
  getSurfaceHeightAt: (x: number, z: number, currentGroundY?: number) => number;
  isPointOnRoad: (x: number, z: number, extraMargin?: number) => boolean;
  isPointInRiver: (x: number, z: number, extraMargin?: number) => boolean;
  isPointInParkingLot: (x: number, z: number, extraMargin?: number) => boolean;
}

function distToSegment2D(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { dist: number; t: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const cx = ax + dx * t;
  const cz = az + dz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

function sampleCatmullRom(controlPts: Vec2[], samplesPerSeg: number, closed = false): Vec2[] {
  const n = controlPts.length;
  if (n < 2) return controlPts;
  const out: Vec2[] = [];
  const segCount = closed ? n : n - 1;

  const getPt = (i: number) => {
    if (closed) return controlPts[((i % n) + n) % n];
    return controlPts[Math.max(0, Math.min(n - 1, i))];
  };

  for (let i = 0; i < segCount; i++) {
    const p0 = getPt(i - 1);
    const p1 = getPt(i);
    const p2 = getPt(i + 1);
    const p3 = getPt(i + 2);

    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const z =
        0.5 *
        (2 * p1.z +
          (-p0.z + p2.z) * t +
          (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 +
          (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3);
      out.push({ x, z });
    }
  }
  if (!closed) {
    out.push(controlPts[n - 1]);
  }
  return out;
}

function buildBridgePoints(start: Vec2, end: Vec2, deckHeight: number, steps = 12): Vec3[] {
  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = start.x + (end.x - start.x) * t;
    const z = start.z + (end.z - start.z) * t;
    // Smooth sine-arch ramp profile: 0 at ends, smooth crest in middle 45%
    let y = 0;
    if (t < 0.28) {
      const u = t / 0.28;
      y = deckHeight * (0.5 - 0.5 * Math.cos(u * Math.PI));
    } else if (t > 0.72) {
      const u = (1 - t) / 0.28;
      y = deckHeight * (0.5 - 0.5 * Math.cos(u * Math.PI));
    } else {
      y = deckHeight;
    }
    pts.push({ x, y, z });
  }
  return pts;
}

/**
 * Handcrafted 720m x 720m non-grid Open-World City Blueprint.
 * Single source of truth for 3D roads, river, 3 elevated bridges, parking lots,
 * RoadGraph (AI/traffic/GPS), Minimap, FullMap, and Etapa 2 District Builders.
 */
export function createCityBlueprint(): CityBlueprint {
  const worldHalf = 360;

  // 1. Scenic Harbor River curving from West edge to South-West harbor mouth
  const riverControl: Vec2[] = [
    { x: -375, z: 32 },
    { x: -245, z: 42 },
    { x: -145, z: 68 },
    { x: -72, z: 128 },
    { x: -58, z: 225 },
    { x: -92, z: 375 },
  ];
  const riverPoints = sampleCatmullRom(riverControl, 8, false);
  const riverWidth = 34;

  // 2. Central Downtown Roundabout
  const roundabout = { x: 118, z: -82, radius: 28, roadWidth: 16 };

  // 3. Three Elevated Bridges over the Harbor River
  const bridges: BridgeDef[] = [
    {
      id: 'bridge_west',
      name: 'West Harbor Bridge',
      roadId: 'road_bridge_west',
      start: { x: -176, z: -2 },
      end: { x: -158, z: 118 },
      width: 16,
      deckHeight: 3.4,
    },
    {
      id: 'bridge_central',
      name: 'Central Arch Bridge',
      roadId: 'road_bridge_central',
      start: { x: -12, z: 122 },
      end: { x: -128, z: 146 },
      width: 17,
      deckHeight: 3.6,
    },
    {
      id: 'bridge_highway',
      name: 'South Viaduct Bridge',
      roadId: 'road_bridge_highway',
      start: { x: -162, z: 308 },
      end: { x: -12, z: 308 },
      width: 22,
      deckHeight: 4.2,
    },
  ];

  // 4. Curved Perimeter Highway Ring (sweeping rounded loop around entire 720m city)
  // Broken cleanly where South Viaduct Bridge spans the harbor river!
  const hwControlWestNorthEast: Vec2[] = [
    { x: -162, z: 308 },
    { x: -268, z: 302 },
    { x: -312, z: 235 },
    { x: -312, z: 60 },
    { x: -310, z: -175 },
    { x: -285, z: -278 },
    { x: -185, z: -312 },
    { x: 0, z: -314 },
    { x: 195, z: -312 },
    { x: 288, z: -275 },
    { x: 314, z: -175 },
    { x: 314, z: 25 },
    { x: 310, z: 205 },
    { x: 268, z: 292 },
    { x: 155, z: 310 },
    { x: -12, z: 308 },
  ];
  const hwSampled = sampleCatmullRom(hwControlWestNorthEast, 4, false).map((p) => ({
    x: p.x,
    y: 0,
    z: p.z,
  }));

  // 5. All handcrafted non-grid roads across the 4 districts
  const roads: RoadPathDef[] = [
    // Perimeter Highway Ring + Elevated South Bridge
    {
      id: 'highway_ring',
      kind: 'highway',
      width: 22,
      points: hwSampled,
    },
    {
      id: bridges[2].roadId,
      kind: 'bridge',
      width: bridges[2].width,
      points: buildBridgePoints(bridges[2].start, bridges[2].end, bridges[2].deckHeight, 14),
    },

    // === SUBURBS (NW: curved leafy avenues + tight back-alleys!) ===
    {
      id: 'suburbs_crescent',
      kind: 'suburban',
      width: 14,
      points: sampleCatmullRom(
        [
          { x: -310, z: -155 },
          { x: -230, z: -188 },
          { x: -135, z: -215 },
          { x: -45, z: -180 },
          { x: -12, z: -105 },
        ],
        4,
      ).map((p) => ({ x: p.x, y: 0, z: p.z })),
    },
    {
      id: 'suburbs_south_loop',
      kind: 'suburban',
      width: 14,
      points: sampleCatmullRom(
        [
          { x: -310, z: -55 },
          { x: -242, z: -32 },
          { x: -176, z: -2 },
          { x: -95, z: -18 },
          { x: -12, z: -105 },
        ],
        4,
      ).map((p) => ({ x: p.x, y: 0, z: p.z })),
    },
    {
      id: 'suburbs_north_connector',
      kind: 'suburban',
      width: 14,
      points: [
        { x: -135, y: 0, z: -312 },
        { x: -135, y: 0, z: -215 },
        { x: -165, y: 0, z: -110 },
        { x: -176, y: 0, z: -2 },
      ],
    },
    // Narrow Back-Alleys behind suburban houses (shortcuts!)
    {
      id: 'suburbs_alley_1',
      kind: 'alley',
      width: 7.5,
      points: [
        { x: -242, y: 0, z: -182 },
        { x: -222, y: 0, z: -115 },
        { x: -242, y: 0, z: -32 },
      ],
    },
    {
      id: 'suburbs_alley_2',
      kind: 'alley',
      width: 7.5,
      points: [
        { x: -165, y: 0, z: -110 },
        { x: -100, y: 0, z: -118 },
        { x: -45, y: 0, z: -180 },
      ],
    },
    {
      id: 'suburbs_alley_3',
      kind: 'alley',
      width: 7.5,
      points: [
        { x: -100, y: 0, z: -118 },
        { x: -95, y: 0, z: -18 },
      ],
    },

    // === DOWNTOWN (NE: central boulevard, roundabout, diagonal avenue, Police HQ access) ===
    {
      id: 'central_spine_north',
      kind: 'avenue',
      width: 18,
      points: [
        { x: 0, y: 0, z: -314 },
        { x: -12, y: 0, z: -195 },
        { x: -12, y: 0, z: -105 },
        { x: -12, y: 0, z: 10 },
        { x: -12, y: 0, z: 122 },
      ],
    },
    // Roundabout ring (16-segment circle)
    {
      id: 'downtown_roundabout',
      kind: 'avenue',
      width: roundabout.roadWidth,
      closed: true,
      points: Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        return {
          x: roundabout.x + Math.cos(a) * roundabout.radius,
          y: 0,
          z: roundabout.z + Math.sin(a) * roundabout.radius,
        };
      }),
    },
    // Radiating spokes from Downtown Roundabout
    {
      id: 'dt_spoke_west',
      kind: 'avenue',
      width: 17,
      points: [
        { x: -12, y: 0, z: -105 },
        { x: roundabout.x - roundabout.radius, y: 0, z: roundabout.z },
      ],
    },
    {
      id: 'dt_spoke_north',
      kind: 'avenue',
      width: 17,
      points: [
        { x: roundabout.x, y: 0, z: roundabout.z - roundabout.radius },
        { x: 118, y: 0, z: -210 },
        { x: 118, y: 0, z: -312 },
      ],
    },
    {
      id: 'dt_spoke_east',
      kind: 'avenue',
      width: 17,
      points: [
        { x: roundabout.x + roundabout.radius, y: 0, z: roundabout.z },
        { x: 225, y: 0, z: -82 },
        { x: 314, y: 0, z: -82 },
      ],
    },
    {
      id: 'dt_precinct_ave',
      kind: 'avenue',
      width: 15,
      points: [
        { x: 118, y: 0, z: -210 },
        { x: 225, y: 0, z: -210 },
        { x: 225, y: 0, z: -82 },
      ],
    },

    // === COMMERCIAL / MIDTOWN (SE: diagonal avenue, shopping mall parking access, highway links) ===
    {
      id: 'midtown_diagonal',
      kind: 'avenue',
      width: 17,
      points: [
        { x: roundabout.x, y: 0, z: roundabout.z + roundabout.radius },
        { x: 112, y: 0, z: 32 },
        { x: 75, y: 0, z: 122 },
        { x: 65, y: 0, z: 225 },
        { x: 65, y: 0, z: 309 },
      ],
    },
    {
      id: 'midtown_cross_east',
      kind: 'avenue',
      width: 16,
      points: [
        { x: -12, y: 0, z: 10 },
        { x: 112, y: 0, z: 32 },
        { x: 228, y: 0, z: 32 },
        { x: 314, y: 0, z: 25 },
      ],
    },
    {
      id: 'midtown_mall_ring',
      kind: 'avenue',
      width: 15,
      points: [
        { x: -12, y: 0, z: 122 },
        { x: 75, y: 0, z: 122 },
        { x: 228, y: 0, z: 122 },
        { x: 228, y: 0, z: 32 },
      ],
    },
    {
      id: 'midtown_south_ave',
      kind: 'avenue',
      width: 15,
      points: [
        { x: 65, y: 0, z: 225 },
        { x: 228, y: 0, z: 225 },
        { x: 228, y: 0, z: 122 },
      ],
    },
    {
      id: 'midtown_east_ramp',
      kind: 'avenue',
      width: 15,
      points: [
        { x: 228, y: 0, z: 225 },
        { x: 304, y: 0, z: 208 },
      ],
    },

    // === INDUSTRIAL / PORT (SW: bridges across river + wide dockside aprons + warehouse drive-through) ===
    {
      id: bridges[0].roadId,
      kind: 'bridge',
      width: bridges[0].width,
      points: buildBridgePoints(bridges[0].start, bridges[0].end, bridges[0].deckHeight, 12),
    },
    {
      id: bridges[1].roadId,
      kind: 'bridge',
      width: bridges[1].width,
      points: buildBridgePoints(bridges[1].start, bridges[1].end, bridges[1].deckHeight, 12),
    },
    {
      id: 'port_dock_spine',
      kind: 'port',
      width: 19,
      points: [
        { x: -158, y: 0, z: 118 },
        { x: -128, y: 0, z: 146 },
        { x: -128, y: 0, z: 190 },
        { x: -128, y: 0, z: 235 },
        { x: -162, y: 0, z: 308 },
      ],
    },
    {
      id: 'port_yard_loop',
      kind: 'port',
      width: 17,
      points: [
        { x: -158, y: 0, z: 118 },
        { x: -245, y: 0, z: 145 },
        { x: -245, y: 0, z: 190 },
        { x: -245, y: 0, z: 235 },
        { x: -128, y: 0, z: 235 },
      ],
    },
    {
      id: 'port_west_ramp',
      kind: 'port',
      width: 16,
      points: [
        { x: -245, y: 0, z: 145 },
        { x: -312, y: 0, z: 145 },
      ],
    },
    {
      id: 'port_warehouse_shortcut',
      kind: 'alley',
      width: 11,
      points: [
        { x: -245, y: 0, z: 190 },
        { x: -128, y: 0, z: 190 },
      ],
    },
  ];

  // 6. Dedicated Open Parking Lots (drivable & driftable!)
  const parkingLots: ParkingLotDef[] = [
    {
      id: 'lot_mall',
      name: 'Midtown Mall Parking',
      district: 'commercial',
      cx: 152,
      cz: 174,
      width: 84,
      depth: 62,
      rotationY: 0,
      stallRows: 3,
    },
    {
      id: 'lot_police_hq',
      name: 'Police HQ Motor Pool',
      district: 'downtown',
      cx: 172,
      cz: -146,
      width: 58,
      depth: 44,
      rotationY: 0,
      stallRows: 2,
    },
    {
      id: 'lot_port_trucks',
      name: 'Harbor Truck Staging Lot',
      district: 'industrial',
      cx: -190,
      cz: 268,
      width: 68,
      depth: 40,
      rotationY: 0,
      stallRows: 2,
    },
  ];

  // 7. Landmark Plots reserved for Etapa 2 District Builders
  const landmarks: LandmarkPlotDef[] = [
    {
      id: 'lm_police_hq',
      kind: 'police_hq',
      district: 'downtown',
      x: 172,
      z: -258,
      width: 54,
      depth: 38,
      rotationY: 0,
    },
    {
      id: 'lm_civic_park',
      kind: 'civic_park',
      district: 'downtown',
      x: 48,
      z: -168,
      width: 54,
      depth: 54,
      rotationY: 0,
    },
    {
      id: 'lm_shopping_mall',
      kind: 'shopping_mall',
      district: 'commercial',
      x: 162,
      z: 78,
      width: 68,
      depth: 44,
      rotationY: 0,
    },
    {
      id: 'lm_port_crane',
      kind: 'port_crane',
      district: 'industrial',
      x: -96,
      z: 195,
      width: 22,
      depth: 36,
      rotationY: 0,
    },
    {
      id: 'lm_drive_through_warehouse',
      kind: 'drive_through_warehouse',
      district: 'industrial',
      x: -186,
      z: 190,
      width: 44,
      depth: 26,
      rotationY: 0,
    },
  ];

  // 8. Repair Stations (Illuminated Gas Stations / Precinct Service Bays)
  const repairStations: RepairStationDef[] = [
    {
      id: 'repair_downtown',
      name: 'Police HQ Service Bay',
      x: 172,
      z: -146,
      radius: 10,
      district: 'downtown',
    },
    {
      id: 'repair_suburbs',
      name: 'Suburbs Gas & Repair',
      x: -176,
      z: -48,
      radius: 10,
      district: 'suburbs',
    },
    {
      id: 'repair_commercial',
      name: 'Midtown Mall Auto Bay',
      x: 152,
      z: 174,
      radius: 10,
      district: 'commercial',
    },
  ];

  // 9. District metadata for maps & HUD
  const districts: DistrictZoneBounds[] = [
    { id: 'suburbs', label: 'SUBURBS', labelPos: { x: -165, z: -145 }, colorTint: 'rgba(74, 222, 128, 0.16)' },
    { id: 'downtown', label: 'DOWNTOWN', labelPos: { x: 145, z: -155 }, colorTint: 'rgba(56, 189, 248, 0.16)' },
    { id: 'industrial', label: 'INDUSTRIAL / PORT', labelPos: { x: -195, z: 185 }, colorTint: 'rgba(251, 146, 60, 0.18)' },
    { id: 'commercial', label: 'MIDTOWN / MALL', labelPos: { x: 150, z: 155 }, colorTint: 'rgba(192, 132, 252, 0.16)' },
  ];

  // 10. Auto-build connected RoadGraph from all roads with spatial node welding!
  const roadGraph = new RoadGraph();
  const WELD_RADIUS = 13.5;
  let nodeCounter = 0;

  const findOrAddNode = (x: number, z: number, weldRadius = WELD_RADIUS): string => {
    let bestId: string | null = null;
    let bestD = weldRadius;
    for (const existing of roadGraph.nodes.values()) {
      const d = Math.hypot(existing.x - x, existing.z - z);
      if (d <= bestD) {
        bestD = d;
        bestId = existing.id;
      }
    }
    if (bestId) return bestId;
    const id = `rn_${nodeCounter++}`;
    roadGraph.addNode(id, x, z);
    return id;
  };

  for (const road of roads) {
    const pts = road.points;
    if (pts.length < 2) continue;
    // Sample roughly every ~26m along curved paths so AI & GPS track curves tightly
    const graphNodeIds: string[] = [];
    let lastAdded = pts[0];
    graphNodeIds.push(findOrAddNode(pts[0].x, pts[0].z, 18));

    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      const isLast = i === pts.length - 1;
      if (isLast || Math.hypot(p.x - lastAdded.x, p.z - lastAdded.z) >= 24) {
        const nid = findOrAddNode(p.x, p.z, isLast ? 18 : WELD_RADIUS);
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

  // 11. Spatial query helpers (single source of truth for physics, elevation & placement!)
  const getSurfaceHeightAt = (x: number, z: number): number => {
    let bestY = 0;
    for (const br of bridges) {
      const { dist, t } = distToSegment2D(x, z, br.start.x, br.start.z, br.end.x, br.end.z);
      if (dist <= br.width * 0.5 + 1.5) {
        let y = 0;
        if (t < 0.28) {
          const u = t / 0.28;
          y = br.deckHeight * (0.5 - 0.5 * Math.cos(u * Math.PI));
        } else if (t > 0.72) {
          const u = (1 - t) / 0.28;
          y = br.deckHeight * (0.5 - 0.5 * Math.cos(u * Math.PI));
        } else {
          y = br.deckHeight;
        }
        if (y > bestY) bestY = y;
      }
    }
    return bestY;
  };

  const isPointOnRoad = (x: number, z: number, extraMargin = 0): boolean => {
    for (const road of roads) {
      const halfW = road.width * 0.5 + extraMargin;
      const pts = road.points;
      const count = road.closed ? pts.length : pts.length - 1;
      for (let i = 0; i < count; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (distToSegment2D(x, z, a.x, a.z, b.x, b.z).dist <= halfW) {
          return true;
        }
      }
    }
    return false;
  };

  const isPointInRiver = (x: number, z: number, extraMargin = 0): boolean => {
    const halfW = riverWidth * 0.5 + extraMargin;
    for (let i = 0; i < riverPoints.length - 1; i++) {
      const a = riverPoints[i];
      const b = riverPoints[i + 1];
      if (distToSegment2D(x, z, a.x, a.z, b.x, b.z).dist <= halfW) {
        return true;
      }
    }
    return false;
  };

  const isPointInParkingLot = (x: number, z: number, extraMargin = 0): boolean => {
    for (const lot of parkingLots) {
      if (
        Math.abs(x - lot.cx) <= lot.width * 0.5 + extraMargin &&
        Math.abs(z - lot.cz) <= lot.depth * 0.5 + extraMargin
      ) {
        return true;
      }
    }
    return false;
  };

  const getDistrictAt = (x: number, z: number): DistrictId => {
    // Check highway ring proximity first
    for (let i = 0; i < hwSampled.length - 1; i++) {
      const a = hwSampled[i];
      const b = hwSampled[i + 1];
      if (distToSegment2D(x, z, a.x, a.z, b.x, b.z).dist <= 16) {
        return 'highway';
      }
    }
    if (z > 290 && x > -170 && x < 0) return 'highway';
    if (x < -12 && z < 45) return 'suburbs';
    if (x >= -12 && z < 35) return 'downtown';
    if (x < -55 && z >= 45) return 'industrial';
    return 'commercial';
  };

  return {
    worldHalf,
    roads,
    bridges,
    riverPoints,
    riverWidth,
    roundabout,
    parkingLots,
    landmarks,
    repairStations,
    districts,
    roadGraph,
    getDistrictAt,
    getSurfaceHeightAt,
    isPointOnRoad,
    isPointInRiver,
    isPointInParkingLot,
  };
}
