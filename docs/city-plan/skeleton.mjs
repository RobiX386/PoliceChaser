import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates the Master 2D Urban Skeleton for "Bayview City" (560m x 560m).
 * Coordinate space: x in [-280, 280], z in [-280, 280].
 * Convention in 2D map viewer: North = -Z (up), South = +Z (down), West = -X (left), East = +X (right).
 */

function sampleCatmullRom(pts, samplesPerSeg = 6, closed = false) {
  const n = pts.length;
  const out = [];
  const segCount = closed ? n : n - 1;
  const get = (i) => (closed ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  for (let i = 0; i < segCount; i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    for (let s = 0; s < samplesPerSeg; s++) {
      const t = s / samplesPerSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const z =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      out.push([Number(x.toFixed(2)), Number(z.toFixed(2))]);
    }
  }
  if (!closed) out.push([pts[n - 1][0], pts[n - 1][1]]);
  return out;
}

function buildRoundedHighwayRing(half = 252, cornerR = 46) {
  // Starts at South-West bridge abutment (-116, 252), goes clockwise West -> North -> East -> South-East (-18, 252)
  const pts = [];
  const addArc = (cx, cz, r, aStart, aEnd, steps = 8) => {
    for (let i = 0; i <= steps; i++) {
      const a = aStart + ((aEnd - aStart) * i) / steps;
      pts.push([Number((cx + Math.cos(a) * r).toFixed(2)), Number((cz + Math.sin(a) * r).toFixed(2))]);
    }
  };
  pts.push([-116, half]);
  // SW rounded corner: bottom to left
  addArc(-half + cornerR, half - cornerR, cornerR, Math.PI / 2, Math.PI, 7);
  // NW rounded corner: left to top
  addArc(-half + cornerR, -half + cornerR, cornerR, Math.PI, Math.PI * 1.5, 7);
  // NE rounded corner: top to right
  addArc(half - cornerR, -half + cornerR, cornerR, Math.PI * 1.5, Math.PI * 2, 7);
  // SE rounded corner: right to bottom
  addArc(half - cornerR, half - cornerR, cornerR, 0, Math.PI / 2, 7);
  pts.push([-18, half]);
  return pts;
}

const roundabout = { x: 96, z: -78, radius: 22, roadWidth: 14, islandRadius: 15 };

// Harbor Canal / River gently curving between Suburbs/Midtown and Industrial Port
const riverCenterline = sampleCatmullRom(
  [
    [-285, 24],
    [-205, 28],
    [-120, 44],
    [-58, 96],
    [-46, 178],
    [-68, 285],
  ],
  8,
);

const bridges = [
  {
    id: 'bridge_west',
    name: 'West Harbor Bridge',
    kind: 'bridge_urban',
    start: [-146, -4],
    end: [-140, 78],
    width: 14,
    sidewalkWidth: 2.2,
    deckHeight: 3.2,
    style: 'truss',
  },
  {
    id: 'bridge_central',
    name: 'Central Arch Bridge',
    kind: 'bridge_arch',
    start: [-14, 96],
    end: [-102, 104],
    width: 16,
    sidewalkWidth: 2.5,
    deckHeight: 3.6,
    style: 'steel_arch',
  },
  {
    id: 'bridge_south_highway',
    name: 'Bayview South Viaduct',
    kind: 'bridge_highway',
    start: [-116, 256],
    end: [-18, 256],
    width: 20,
    sidewalkWidth: 0,
    deckHeight: 6.4,
    style: 'cable_stayed',
  },
];

// 5 Dedicated Elevated Highway On/Off-Ramps (aligned straight with major boulevards, 0 dead ends!)
const highwayRamps = [
  {
    id: 'ramp_north_spine',
    name: 'Grand Central North Ramp',
    district: 'downtown',
    width: 16,
    start: [-14, -184],
    end: [-14, -256],
  },
  {
    id: 'ramp_east_liberty',
    name: 'Liberty Avenue East Ramp',
    district: 'downtown',
    width: 15,
    start: [196, -78],
    end: [256, -78],
  },
  {
    id: 'ramp_south_midtown',
    name: 'Midtown Promenade South Ramp',
    district: 'commercial',
    width: 15,
    start: [58, 198],
    end: [58, 256],
  },
  {
    id: 'ramp_west_port',
    name: 'Harbor Port West Ramp',
    district: 'industrial',
    width: 14,
    start: [-202, 122],
    end: [-256, 122],
  },
  {
    id: 'ramp_west_suburbs',
    name: 'Maple Crescent Suburbs Ramp',
    district: 'suburbs',
    width: 12,
    start: [-202, -148],
    end: [-256, -148],
  },
];

// Complete Road Network (elevated perimeter ring + 5 clean ramps + trimmed city streets with ZERO dead-end highway stubs!)
const roads = [
  // 1. Elevated Perimeter Highway Ring (y = 5.4m, sealed inner retaining wall at +-244m) + South Viaduct
  {
    id: 'hw_ring',
    name: 'Bayview Perimeter Expressway',
    kind: 'highway',
    lanes: 4,
    width: 20,
    sidewalkWidth: 0,
    vergeWidth: 0,
    points: buildRoundedHighwayRing(256, 46),
  },
  {
    id: 'road_bridge_south',
    name: 'Bayview South Viaduct',
    kind: 'bridge',
    lanes: 4,
    width: 20,
    sidewalkWidth: 0,
    vergeWidth: 0,
    points: [
      [-116, 256],
      [-68, 256],
      [-18, 256],
    ],
  },

  // 2. Central North-South Spine (Main Boulevard -> climbs North Ramp at z=-184, turns cleanly at z=192)
  {
    id: 'central_spine',
    name: 'Grand Central Boulevard',
    kind: 'avenue',
    lanes: 4,
    width: 16,
    sidewalkWidth: 3.0,
    vergeWidth: 1.5,
    points: [
      [-14, -184],
      [-14, -176],
      [-14, -110],
      [-14, -78],
      [-14, -44],
      [-14, 22],
      [-14, 96],
      [-14, 192],
    ],
  },

  // 3. SUBURBS (NW: gently curved leafy boulevards + 3 narrow back-alleys!)
  {
    id: 'sub_maple_crescent',
    name: 'Maple Crescent',
    kind: 'suburban',
    lanes: 2,
    width: 12,
    sidewalkWidth: 2.6,
    vergeWidth: 2.4, // iconic Smash Cops Heat grass verge between road and sidewalk!
    points: sampleCatmullRom(
      [
        [-202, -148],
        [-198, -152],
        [-146, -156],
        [-80, -142],
        [-14, -110],
      ],
      4,
    ),
  },
  {
    id: 'sub_palm_terrace',
    name: 'Palm Terrace',
    kind: 'suburban',
    lanes: 2,
    width: 12,
    sidewalkWidth: 2.6,
    vergeWidth: 2.4,
    points: sampleCatmullRom(
      [
        [-196, -34],
        [-146, -24],
        [-78, -36],
        [-14, -44],
      ],
      4,
    ),
  },
  {
    id: 'sub_oak_lane',
    name: 'Oakwood Lane',
    kind: 'suburban',
    lanes: 2,
    width: 12,
    sidewalkWidth: 2.6,
    vergeWidth: 2.2,
    points: [
      [-146, -196],
      [-146, -156],
      [-146, -90],
      [-146, -24],
      [-146, -4],
    ],
  },
  {
    id: 'sub_north_way',
    name: 'Cedar Ridge Road',
    kind: 'suburban',
    lanes: 2,
    width: 11,
    sidewalkWidth: 2.4,
    vergeWidth: 2.0,
    points: [
      [-226, -196],
      [-146, -196],
      [-78, -194],
      [-14, -176],
    ],
  },
  // Narrow Back-Alleys behind suburban yards (shortcuts!)
  {
    id: 'sub_alley_west',
    name: 'West Garden Alley',
    kind: 'alley',
    lanes: 1,
    width: 6.0,
    sidewalkWidth: 0,
    vergeWidth: 0.8,
    points: [
      [-198, -152],
      [-196, -92],
      [-196, -34],
    ],
  },
  {
    id: 'sub_alley_center',
    name: 'Breeze Back-Alley',
    kind: 'alley',
    lanes: 1,
    width: 6.0,
    sidewalkWidth: 0,
    vergeWidth: 0.8,
    points: [
      [-146, -90],
      [-78, -94],
      [-78, -36],
    ],
  },
  {
    id: 'sub_alley_north',
    name: 'Willow Service Alley',
    kind: 'alley',
    lanes: 1,
    width: 6.0,
    sidewalkWidth: 0,
    vergeWidth: 0.8,
    points: [
      [-78, -194],
      [-80, -142],
      [-78, -94],
    ],
  },

  // 4. DOWNTOWN (NE: Grand Roundabout, wide avenues, Police HQ precinct)
  {
    id: 'dt_roundabout',
    name: 'Civic Plaza Roundabout',
    kind: 'avenue',
    lanes: 2,
    width: roundabout.roadWidth,
    sidewalkWidth: 3.2,
    vergeWidth: 1.0,
    closed: true,
    points: Array.from({ length: 16 }, (_, i) => {
      const a = (i / 16) * Math.PI * 2;
      return [
        Number((roundabout.x + Math.cos(a) * roundabout.radius).toFixed(2)),
        Number((roundabout.z + Math.sin(a) * roundabout.radius).toFixed(2)),
      ];
    }),
  },
  {
    id: 'dt_west_ave',
    name: 'Liberty Avenue West',
    kind: 'avenue',
    lanes: 4,
    width: 15,
    sidewalkWidth: 3.2,
    vergeWidth: 1.2,
    points: [
      [-14, -78],
      [roundabout.x - roundabout.radius, -78],
    ],
  },
  {
    id: 'dt_east_ave',
    name: 'Liberty Avenue East',
    kind: 'avenue',
    lanes: 4,
    width: 15,
    sidewalkWidth: 3.2,
    vergeWidth: 1.2,
    points: [
      [roundabout.x + roundabout.radius, -78],
      [188, -78],
      [196, -78],
    ],
  },
  {
    id: 'dt_north_ave',
    name: 'Precinct North Avenue',
    kind: 'avenue',
    lanes: 4,
    width: 15,
    sidewalkWidth: 3.0,
    vergeWidth: 1.2,
    points: [
      [96, -176],
      [96, roundabout.z - roundabout.radius],
    ],
  },
  {
    id: 'dt_precinct_st',
    name: 'HQ Boulevard',
    kind: 'avenue',
    lanes: 2,
    width: 14,
    sidewalkWidth: 3.0,
    vergeWidth: 1.0,
    points: [
      [-14, -176],
      [96, -176],
      [188, -176],
    ],
  },
  {
    id: 'dt_east_spine',
    name: 'Harborview East Street',
    kind: 'avenue',
    lanes: 2,
    width: 14,
    sidewalkWidth: 3.0,
    vergeWidth: 1.0,
    points: [
      [188, -176],
      [188, -78],
      [188, 22],
      [188, 102],
      [188, 192],
    ],
  },

  // 5. COMMERCIAL / MIDTOWN (SE: gentle diagonal avenue, Mall & huge parking lot!)
  {
    id: 'mid_diagonal',
    name: 'Midtown Promenade',
    kind: 'avenue',
    lanes: 4,
    width: 16,
    sidewalkWidth: 3.2,
    vergeWidth: 1.4,
    points: [
      [96, roundabout.z + roundabout.radius],
      [88, 22],
      [66, 102],
      [58, 192],
      [58, 198],
    ],
  },
  {
    id: 'mid_cross_north',
    name: 'Sunset Boulevard',
    kind: 'avenue',
    lanes: 4,
    width: 15,
    sidewalkWidth: 3.0,
    vergeWidth: 1.2,
    points: [
      [-14, 22],
      [88, 22],
      [188, 22],
    ],
  },
  {
    id: 'mid_mall_blvd',
    name: 'Mall Plaza Drive',
    kind: 'avenue',
    lanes: 2,
    width: 14,
    sidewalkWidth: 3.0,
    vergeWidth: 1.0,
    points: [
      [-14, 96],
      [66, 102],
      [188, 102],
    ],
  },
  {
    id: 'mid_south_st',
    name: 'Bayside Commercial Way',
    kind: 'avenue',
    lanes: 2,
    width: 14,
    sidewalkWidth: 2.8,
    vergeWidth: 1.0,
    points: [
      [-14, 192],
      [58, 192],
      [188, 192],
    ],
  },

  // 6. INDUSTRIAL / PORT (SW: bridges + waterfront quay + drive-through warehouse lane)
  {
    id: 'road_bridge_west',
    name: 'West Harbor Bridge',
    kind: 'bridge',
    lanes: 2,
    width: 14,
    sidewalkWidth: 2.2,
    vergeWidth: 0,
    points: [
      [-146, -4],
      [-143, 38],
      [-140, 78],
    ],
  },
  {
    id: 'road_bridge_central',
    name: 'Central Arch Bridge',
    kind: 'bridge',
    lanes: 2,
    width: 16,
    sidewalkWidth: 2.5,
    vergeWidth: 0,
    points: [
      [-14, 96],
      [-58, 100],
      [-102, 104],
    ],
  },
  {
    id: 'port_quay_road',
    name: 'Harbor Quay Road',
    kind: 'port',
    lanes: 2,
    width: 15,
    sidewalkWidth: 2.5,
    vergeWidth: 0,
    points: [
      [-140, 78],
      [-102, 104],
      [-98, 158],
      [-98, 200],
    ],
  },
  {
    id: 'port_west_ave',
    name: 'Container Yard Way',
    kind: 'port',
    lanes: 2,
    width: 14,
    sidewalkWidth: 2.0,
    vergeWidth: 0,
    points: [
      [-202, 122],
      [-196, 122],
      [-196, 158],
      [-196, 200],
      [-98, 200],
    ],
  },
  {
    id: 'port_north_dock',
    name: 'North Pier Access',
    kind: 'port',
    lanes: 2,
    width: 14,
    sidewalkWidth: 2.0,
    vergeWidth: 0,
    points: [
      [-196, 122],
      [-140, 78],
    ],
  },
  {
    id: 'port_warehouse_tunnel',
    name: 'Warehouse Drive-Through',
    kind: 'alley',
    lanes: 2,
    width: 10,
    sidewalkWidth: 0,
    vergeWidth: 0,
    points: [
      [-196, 158],
      [-98, 158],
    ],
  },
];

// Explicit Crosswalks at major intersections (exact position, angle, roadWidth)
const crosswalks = [
  // Central Spine intersections
  { x: -14, z: -186, width: 15, angle: 0 },
  { x: -14, z: -166, width: 15, angle: 0 },
  { x: -3, z: -176, width: 13, angle: Math.PI / 2 },
  { x: -14, z: -88, width: 15, angle: 0 },
  { x: -14, z: -68, width: 15, angle: 0 },
  { x: -3, z: -78, width: 14, angle: Math.PI / 2 },
  { x: -14, z: 12, width: 15, angle: 0 },
  { x: -14, z: 32, width: 15, angle: 0 },
  { x: -3, z: 22, width: 14, angle: Math.PI / 2 },
  { x: -14, z: 86, width: 15, angle: 0 },
  { x: -14, z: 106, width: 15, angle: 0 },
  { x: -14, z: 182, width: 15, angle: 0 },
  { x: -14, z: 202, width: 15, angle: 0 },
  // Roundabout 4 approaches
  { x: 96, z: -104, width: 14, angle: 0 },
  { x: 96, z: -52, width: 15, angle: 0 },
  { x: 70, z: -78, width: 14, angle: Math.PI / 2 },
  { x: 122, z: -78, width: 14, angle: Math.PI / 2 },
  // Downtown East & HQ intersections
  { x: 96, z: -186, width: 14, angle: 0 },
  { x: 96, z: -166, width: 14, angle: 0 },
  { x: 86, z: -176, width: 13, angle: Math.PI / 2 },
  { x: 106, z: -176, width: 13, angle: Math.PI / 2 },
  { x: 188, z: -186, width: 13, angle: 0 },
  { x: 188, z: -166, width: 13, angle: 0 },
  { x: 188, z: -88, width: 13, angle: 0 },
  { x: 188, z: -68, width: 13, angle: 0 },
  { x: 178, z: -78, width: 14, angle: Math.PI / 2 },
  // Midtown Mall & Commercial intersections
  { x: 88, z: 12, width: 15, angle: 0 },
  { x: 88, z: 32, width: 15, angle: 0 },
  { x: 76, z: 22, width: 14, angle: Math.PI / 2 },
  { x: 100, z: 22, width: 14, angle: Math.PI / 2 },
  { x: 188, z: 12, width: 13, angle: 0 },
  { x: 188, z: 32, width: 13, angle: 0 },
  { x: 66, z: 92, width: 15, angle: 0 },
  { x: 66, z: 112, width: 15, angle: 0 },
  { x: 188, z: 92, width: 13, angle: 0 },
  { x: 188, z: 112, width: 13, angle: 0 },
  { x: 58, z: 182, width: 15, angle: 0 },
  { x: 58, z: 202, width: 15, angle: 0 },
  { x: 188, z: 182, width: 13, angle: 0 },
  { x: 188, z: 202, width: 13, angle: 0 },
  // Suburbs crosswalks
  { x: -146, z: -166, width: 11, angle: 0 },
  { x: -146, z: -146, width: 11, angle: 0 },
  { x: -156, z: -156, width: 11, angle: Math.PI / 2 },
  { x: -136, z: -156, width: 11, angle: Math.PI / 2 },
  { x: -146, z: -34, width: 11, angle: 0 },
  { x: -146, z: -14, width: 11, angle: 0 },
  { x: -146, z: -206, width: 11, angle: 0 },
  { x: -146, z: -186, width: 11, angle: 0 },
  // Port crosswalks
  { x: -102, z: 114, width: 14, angle: 0 },
  { x: -196, z: 132, width: 13, angle: 0 },
  { x: -196, z: 190, width: 13, angle: 0 },
];

// Wall-to-wall Named Parcels (ZERO dead voids — every single block inside the 560m city belongs to a named parcel!)
const parcels = {
  suburbs: [
    { id: 'sub_p1_nw_estate', name: 'Northwest Hillside Estates', bounds: { xMin: -234, xMax: -158, zMin: -234, zMax: -206 }, theme: 'estate_houses_pools' },
    { id: 'sub_p2_north_row', name: 'Cedar Ridge North Row', bounds: { xMin: -134, xMax: -28, zMin: -236, zMax: -204 }, theme: 'colonial_villas_yards' },
    { id: 'sub_p3_nw_mid', name: 'Maple West Cottages', bounds: { xMin: -236, xMax: -158, zMin: -186, zMax: -162 }, theme: 'ranch_houses_driveways' },
    { id: 'sub_p4_north_center', name: 'Willow Alley Block West', bounds: { xMin: -134, xMax: -84, zMin: -184, zMax: -154 }, theme: 'houses_backing_alley' },
    { id: 'sub_p5_north_east', name: 'Willow Alley Block East', bounds: { xMin: -72, xMax: -28, zMin: -182, zMax: -130 }, theme: 'houses_with_pools' },
    { id: 'sub_p6_west_outer', name: 'West Garden Row', bounds: { xMin: -236, xMax: -203, zMin: -136, zMax: -56 }, theme: 'houses_backing_west_alley' },
    { id: 'sub_p7_west_inner', name: 'Oakwood West Row', bounds: { xMin: -190, xMax: -158, zMin: -140, zMax: -46 }, theme: 'ranch_and_pocket_park' },
    { id: 'sub_p8_center_upper', name: 'Breeze Alley North', bounds: { xMin: -134, xMax: -84, zMin: -136, zMax: -98 }, theme: 'tight_suburban_yards' },
    { id: 'sub_p9_center_lower', name: 'Breeze Alley South & Gas Bay', bounds: { xMin: -134, xMax: -84, zMin: -84, zMax: -42 }, theme: 'houses_and_repair_gas' },
    { id: 'sub_p10_east_gardens', name: 'Grand Spine Residential Strip', bounds: { xMin: -72, xMax: -28, zMin: -102, zMax: -50 }, theme: 'townhouses_and_hedges' },
    { id: 'sub_p11_riverfront_west', name: 'Riverbend Greenbelt West', bounds: { xMin: -236, xMax: -158, zMin: -24, zMax: 8 }, theme: 'riverfront_park_promenade' },
    { id: 'sub_p12_riverfront_east', name: 'Riverbend Villas East', bounds: { xMin: -134, xMax: -28, zMin: -24, zMax: 16 }, theme: 'waterfront_villas_and_trees' },
  ],
  downtown: [
    { id: 'dt_p1_nw_towers', name: 'North Financial Quarter', bounds: { xMin: 0, xMax: 82, zMin: -236, zMax: -188 }, theme: 'stepped_office_towers' },
    { id: 'dt_p2_police_hq', name: 'Bayview Police HQ & Heliport', bounds: { xMin: 108, xMax: 176, zMin: -236, zMax: -188 }, theme: 'police_hq_landmark' },
    { id: 'dt_p3_ne_hotel', name: 'Grand Hotel & Drop-Off Plaza', bounds: { xMin: 200, xMax: 236, zMin: -234, zMax: -188 }, theme: 'hotel_and_plaza' },
    { id: 'dt_p4_civic_park', name: 'Bayview Civic Park', bounds: { xMin: 0, xMax: 82, zMin: -164, zMax: -92 }, theme: 'civic_park_fountain' },
    { id: 'dt_p5_precinct_lot', name: 'Police HQ Motor Pool & Repair', bounds: { xMin: 112, xMax: 176, zMin: -164, zMax: -106 }, theme: 'police_parking_repair' },
    { id: 'dt_p6_east_offices', name: 'East Skyline Terraces', bounds: { xMin: 200, xMax: 236, zMin: -164, zMax: -92 }, theme: 'stepped_midrise_cafes' },
    { id: 'dt_p7_bank_plaza', name: 'Central Bank & Clocktower', bounds: { xMin: 0, xMax: 68, zMin: -64, zMax: 8 }, theme: 'bank_landmark_plaza' },
    { id: 'dt_p8_metro_deck', name: 'Metro Station & Parking Deck', bounds: { xMin: 114, xMax: 176, zMin: -54, zMax: 8 }, theme: 'transit_and_parking_deck' },
    { id: 'dt_p9_se_towers', name: 'Liberty East Towers', bounds: { xMin: 200, xMax: 236, zMin: -64, zMax: 8 }, theme: 'glass_towers_awnings' },
  ],
  industrial: [
    { id: 'port_p1_nw_refinery', name: 'West Fuel Refinery & Silos', bounds: { xMin: -236, xMax: -206, zMin: 56, zMax: 112 }, theme: 'fuel_silos_pipes' },
    { id: 'port_p2_north_containers', name: 'North Pier Container Yard', bounds: { xMin: -186, xMax: -152, zMin: 64, zMax: 112 }, theme: 'container_maze' },
    { id: 'port_p3_warehouse_north', name: 'Drive-Through Warehouse (North Bay)', bounds: { xMin: -186, xMax: -110, zMin: 122, zMax: 150 }, theme: 'warehouse_drive_through' },
    { id: 'port_p4_warehouse_south', name: 'Drive-Through Warehouse (South Bay)', bounds: { xMin: -186, xMax: -110, zMin: 166, zMax: 190 }, theme: 'warehouse_drive_through' },
    { id: 'port_p5_west_depot', name: 'West Freight & Crates Yard', bounds: { xMin: -236, xMax: -206, zMin: 132, zMax: 230 }, theme: 'containers_crates_silos' },
    { id: 'port_p6_gantry_quay', name: 'Harbor Gantry Crane Quay', bounds: { xMin: -90, xMax: -66, zMin: 116, zMax: 210 }, theme: 'gantry_cranes_dock' },
    { id: 'port_p7_truck_lot', name: 'Harbor Truck Staging & Repair', bounds: { xMin: -194, xMax: -116, zMin: 210, zMax: 238 }, theme: 'truck_parking_repair' },
  ],
  commercial: [
    { id: 'com_p1_canal_diner', name: 'Canalfront Sunset Diner & Strip', bounds: { xMin: 0, xMax: 66, zMin: 34, zMax: 86 }, theme: 'retro_diner_drive_thru' },
    { id: 'com_p2_mall', name: 'Bayview Plaza Shopping Mall', bounds: { xMin: 86, xMax: 176, zMin: 34, zMax: 90 }, theme: 'shopping_mall_landmark' },
    { id: 'com_p3_east_shops', name: 'Palm Strip Boutiques & Cinema', bounds: { xMin: 200, xMax: 236, zMin: 34, zMax: 90 }, theme: 'boutique_cinema_awnings' },
    { id: 'com_p4_west_strip', name: 'Canal Promenade & Auto Showroom', bounds: { xMin: 0, xMax: 50, zMin: 112, zMax: 180 }, theme: 'auto_dealership_promenade' },
    { id: 'com_p5_mall_parking', name: 'Midtown Mall Grand Parking Lot', bounds: { xMin: 74, xMax: 176, zMin: 114, zMax: 180 }, theme: 'grand_parking_lot_repair' },
    { id: 'com_p6_east_plaza', name: 'Coffee Drive-Thru & Arcade', bounds: { xMin: 200, xMax: 236, zMin: 114, zMax: 180 }, theme: 'drive_thru_shops' },
    { id: 'com_p7_south_gas', name: 'South Highway Gas & Car Wash', bounds: { xMin: 0, xMax: 46, zMin: 204, zMax: 236 }, theme: 'gas_station_car_wash' },
    { id: 'com_p8_south_retail', name: 'Bayside Retail & Mini-Park', bounds: { xMin: 70, xMax: 176, zMin: 204, zMax: 236 }, theme: 'retail_strip_plaza' },
    { id: 'com_p9_se_corner', name: 'Southeast Highway Plaza', bounds: { xMin: 200, xMax: 234, zMin: 204, zMax: 234 }, theme: 'palm_plaza_billboards' },
  ],
};

const repairStations = [
  { id: 'repair_police_hq', name: 'Police HQ Motor Pool Repair', x: 144, z: -135, radius: 9, district: 'downtown' },
  { id: 'repair_suburbs', name: 'Suburbs Gas & Service', x: -108, z: -60, radius: 9, district: 'suburbs' },
  { id: 'repair_mall', name: 'Mall Parking Auto Bay', x: 125, z: 147, radius: 9, district: 'commercial' },
];

const skeleton = {
  name: 'Bayview City — Master 2D Plan',
  version: '2.1-elevated-highway',
  sizeMeters: 560,
  worldHalf: 280,
  roundabout,
  riverWidth: 28,
  riverCenterline,
  bridges,
  highwayRamps,
  roads,
  crosswalks,
  repairStations,
  parcels,
};

const outPath = path.resolve('docs/city-plan/skeleton.json');
fs.writeFileSync(outPath, JSON.stringify(skeleton, null, 2), 'utf-8');
console.log(
  `Wrote ${outPath}: ${roads.length} roads, ${bridges.length} bridges, ${crosswalks.length} crosswalks, ` +
    `${Object.values(parcels).flat().length} wall-to-wall parcels.`,
);
