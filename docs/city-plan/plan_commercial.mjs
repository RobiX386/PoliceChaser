import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const skeletonPath = path.join(__dirname, 'skeleton.json');
const outputPath = path.join(__dirname, 'commercial.json');
const skeleton = JSON.parse(fs.readFileSync(skeletonPath, 'utf8'));

// ============================================================================
// Geometry & Road-Alignment Helpers
// ============================================================================

const r2 = (n) => Number(n.toFixed(2));

/** Midtown Promenade (mid_diagonal) X coordinate as a function of Z */
function diagRoadX(z) {
  if (z <= 102) {
    // (88, 22) -> (66, 102)
    return 88 - (22 * (z - 22)) / 80;
  }
  if (z <= 192) {
    // (66, 102) -> (58, 192)
    return 66 - (8 * (z - 102)) / 90;
  }
  return 58;
}

/** Perpendicular X-offset multiplier for mid_diagonal */
function diagSecant(z) {
  if (z <= 102) return Math.hypot(22, 80) / 80; // ~1.0371
  if (z <= 192) return Math.hypot(8, 90) / 90; // ~1.0039
  return 1.0;
}

/** Safe X coordinate west/east of mid_diagonal at given Z and perpendicular offset */
function diagWestX(z, perpOffset = 11.4) {
  return r2(diagRoadX(z) - perpOffset * diagSecant(z));
}
function diagEastX(z, perpOffset = 11.4) {
  return r2(diagRoadX(z) + perpOffset * diagSecant(z));
}

/** Generate points along a circular arc */
function arcPoints(cx, cz, radius, aStart, aEnd, steps = 8) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = aStart + ((aEnd - aStart) * i) / steps;
    pts.push([r2(cx + Math.cos(a) * radius), r2(cz + Math.sin(a) * radius)]);
  }
  return pts;
}

/** Compute centroid & bounding box of a polygon */
function polyBounds(points) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of points) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return {
    x: r2((minX + maxX) / 2),
    z: r2((minZ + maxZ) / 2),
    w: r2(maxX - minX),
    d: r2(maxZ - minZ),
  };
}

/** Build a stroked ribbon polygon along a polyline centerline */
function ribbonPolygon(centerPts, halfWidth) {
  const left = [];
  const right = [];
  for (let i = 0; i < centerPts.length; i++) {
    const pPrev = centerPts[Math.max(0, i - 1)];
    const pNext = centerPts[Math.min(centerPts.length - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dz = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const nx = -dz;
    const nz = dx;
    left.push([r2(centerPts[i][0] + nx * halfWidth), r2(centerPts[i][1] + nz * halfWidth)]);
    right.push([r2(centerPts[i][0] - nx * halfWidth), r2(centerPts[i][1] - nz * halfWidth)]);
  }
  return [...left, ...right.reverse()];
}

/** Circle approximation polygon */
function circlePoly(cx, cz, radius, segs = 16) {
  const pts = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pts.push([r2(cx + Math.cos(a) * radius), r2(cz + Math.sin(a) * radius)]);
  }
  return pts;
}

// ============================================================================
// Plan Data Collections
// ============================================================================

const surfaces = [];
const buildings = [];
const parkingStalls = [];
const fencesAndHedges = [];
const greenery = [];
const props = [];

let _idSeq = 0;
const nextId = (prefix) => `${prefix}_${++_idSeq}`;

function addRectSurface(id, kind, x, z, w, d, color, angle = 0) {
  surfaces.push({ id, kind, x: r2(x), z: r2(z), w: r2(w), d: r2(d), angle: r2(angle), color });
}

function addPolySurface(id, kind, points, color) {
  const rounded = points.map(([x, z]) => [r2(x), r2(z)]);
  const b = polyBounds(rounded);
  surfaces.push({ id, kind, x: b.x, z: b.z, w: b.w, d: b.d, angle: 0, points: rounded, color });
}

function addBuilding(b) {
  const entry = { ...b };
  if (entry.polygon) {
    entry.polygon = entry.polygon.map(([x, z]) => [r2(x), r2(z)]);
    const bounds = polyBounds(entry.polygon);
    entry.x = entry.x ?? bounds.x;
    entry.z = entry.z ?? bounds.z;
    entry.w = entry.w ?? bounds.w;
    entry.d = entry.d ?? bounds.d;
    entry.angle = entry.angle ?? 0;
  } else {
    entry.x = r2(entry.x);
    entry.z = r2(entry.z);
    entry.w = r2(entry.w);
    entry.d = r2(entry.d);
    entry.angle = r2(entry.angle ?? 0);
  }
  entry.driveThrough = Boolean(entry.driveThrough);
  buildings.push(entry);
}

function addStall(x, z, w = 2.8, d = 5.4, angle = 0, parkedCarColor = null) {
  const stall = { x: r2(x), z: r2(z), w: r2(w), d: r2(d), angle: r2(angle) };
  if (parkedCarColor) stall.parkedCarColor = parkedCarColor;
  parkingStalls.push(stall);
}

function addHedge(kind, points, width = 1.0) {
  fencesAndHedges.push({
    kind,
    width: r2(width),
    points: points.map(([x, z]) => [r2(x), r2(z)]),
  });
}

function addGreenery(kind, x, z, radius, color) {
  greenery.push({ kind, x: r2(x), z: r2(z), radius: r2(radius), color });
}

function addProp(kind, x, z, opts = {}) {
  const defaults = {
    streetlamp: { w: 0.9, d: 0.9, color: '#475569', destructible: true },
    traffic_light: { w: 1.2, d: 1.2, color: '#1e293b', destructible: true },
    fire_hydrant: { w: 0.7, d: 0.7, color: '#dc2626', destructible: true },
    bench: { w: 2.2, d: 0.9, color: '#92400e', destructible: true },
    trash_bin: { w: 0.8, d: 0.8, color: '#334155', destructible: true },
    newspaper_box: { w: 0.9, d: 0.7, color: '#2563eb', destructible: true },
    umbrella_table: { w: 2.6, d: 2.6, color: '#ef4444', destructible: true },
    cart_corral: { w: 2.8, d: 5.2, color: '#64748b', destructible: true },
    gas_pump: { w: 2.6, d: 1.2, color: '#dc2626', destructible: true },
    bollard: { w: 0.5, d: 0.5, color: '#facc15', destructible: true },
    fountain: { w: 6.4, d: 6.4, color: '#38bdf8', destructible: false },
    flagpole: { w: 0.8, d: 0.8, color: '#e2e8f0', destructible: true },
    stop_sign: { w: 0.8, d: 0.8, color: '#dc2626', destructible: true },
    gazebo: { w: 7.0, d: 7.0, color: '#f5f0e6', destructible: false },
    dumpster: { w: 2.4, d: 1.5, color: '#15803d', destructible: true },
  };
  const def = defaults[kind] || { w: 1.2, d: 1.2, color: '#64748b', destructible: true };
  const entry = {
    kind,
    x: r2(x),
    z: r2(z),
    w: r2(opts.w ?? def.w),
    d: r2(opts.d ?? def.d),
    angle: r2(opts.angle ?? 0),
    color: opts.color ?? def.color,
    destructible: opts.destructible ?? def.destructible,
  };
  if (opts.label) entry.label = opts.label;
  props.push(entry);
}

const CAR_PALETTE = [
  '#ef4444', '#3b82f6', '#facc15', '#10b981', '#f97316',
  '#8b5cf6', '#ec4899', '#06b6d4', '#e2e8f0', '#334155',
  '#22c55e', '#d946ef', '#0ea5e9', '#eab308', '#fb7185',
];

const UMBRELLA_PALETTE = ['#ef4444', '#0ea5e9', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6'];

// ============================================================================
// PARCEL 1: com_p1_canal_diner — Canalfront Sunset Diner & Drive-Thru
// Bounds: x: 0..66 (east hugs mid_diagonal), z: 34..86
// ============================================================================
{
  const eTop = diagWestX(34, 11.4); // ~72.9
  const eBot = diagWestX(86, 11.4); // ~58.6

  // Full wall-to-wall concrete base polygon
  addPolySurface('com_p1_base', 'concrete_plaza', [
    [-1, 34], [eTop, 34], [eBot, 86], [-1, 86],
  ], '#dbd3c5');

  // Scenic West Canalfront Walkway Promenade & Planter Ribbon
  addRectSurface('com_p1_canal_lawn', 'lawn', 1.5, 60, 5, 52, '#6ca44c');
  addRectSurface('com_p1_canal_walk', 'walkway', 6.5, 60, 5, 52, '#cec2ac');
  addRectSurface('com_p1_planter_n', 'flowerbed', 10.2, 46, 2.2, 18, '#9c6b49');
  addRectSurface('com_p1_planter_s', 'flowerbed', 10.2, 72, 2.2, 18, '#9c6b49');

  // East landscaped triangle hugging Midtown Promenade
  addPolySurface('com_p1_east_lawn', 'lawn', [
    [59, 34], [eTop, 34], [eBot, 86], [53, 86], [57, 60],
  ], '#6ea54f');
  addPolySurface('com_p1_east_flowers', 'flowerbed', [
    [61, 37], [eTop - 2, 37], [65, 55], [60, 55],
  ], '#a46c48');

  // South-west Diner Parking Lot + Aprons
  addRectSurface('com_p1_parking_lot', 'asphalt_lot', 27.5, 73.5, 31, 21, '#48505b');
  addRectSurface('com_p1_south_apron', 'driveway', 28, 84.5, 9, 4, '#545d6a');

  // Curved Drive-Thru Loop around North & East of Sunset Diner
  const driveThruPts = [
    [35, 34], [38, 37], [46, 38], [53, 41], [54.5, 48],
    [54, 56], [52.5, 65], [50.5, 75], [47.5, 86],
  ];
  addPolySurface('com_p1_drivethru_lane', 'driveway', ribbonPolygon(driveThruPts, 2.6), '#58606d');

  // Sunny Outdoor Diner Patio (west of diner)
  addRectSurface('com_p1_patio', 'patio', 18, 52, 13, 18, '#e8cfa9');

  // Iconic 1950s Retro Sunset Diner (chamfered pill-like polygon)
  addBuilding({
    id: 'com_p1_sunset_diner',
    name: 'Sunset Chrome Diner',
    kind: 'diner',
    polygon: [
      [27, 44], [47, 44], [49, 46], [49, 57],
      [47, 59], [27, 59], [25, 57], [25, 46],
    ],
    floors: 1,
    color: '#f5efe4',
    roofStyle: 'flat_gravel',
    roofColor: '#dc2626',
    awnings: [
      { side: 'N', color: '#dc2626', stripeColor: '#ffffff' },
      { side: 'S', color: '#dc2626', stripeColor: '#ffffff' },
      { side: 'W', color: '#0ea5e9', stripeColor: '#ffffff' },
      { side: 'E', color: '#0ea5e9', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['billboard', 'ac_unit', 'vent', 'skylight'],
    driveThrough: false,
  });

  // Drive-Thru Overhead Pickup Canopy straddling east lane
  addBuilding({
    id: 'com_p1_drivethru_canopy',
    name: 'Diner Drive-Thru Canopy',
    kind: 'gas_canopy',
    x: 53.8, z: 53, w: 5.6, d: 9.5, angle: 0.08,
    floors: 1,
    color: '#e0f2fe',
    roofStyle: 'canopy',
    roofColor: '#0284c7',
    rooftopDetails: ['billboard'],
    driveThrough: true,
  });

  // NW Corner Gelato & Bakery Shop
  addBuilding({
    id: 'com_p1_gelato_shop',
    name: 'Canal Gelato & Bakery',
    kind: 'shop',
    x: 19.5, z: 38.5, w: 14, d: 7, angle: 0,
    floors: 1,
    color: '#fae0c8',
    roofStyle: 'terracotta',
    roofColor: '#c85a3a',
    awnings: [
      { side: 'S', color: '#f97316', stripeColor: '#ffffff' },
      { side: 'N', color: '#f97316', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['ac_unit'],
    driveThrough: false,
  });

  // 8 Diner Parking Stalls (4 north row, 4 south row, 5 occupied)
  const dinerStallXs = [15.5, 19.0, 22.5, 36.5, 40.0];
  dinerStallXs.forEach((sx, idx) => {
    addStall(sx, 66.2, 2.8, 5.2, 0, idx % 2 === 0 ? CAR_PALETTE[idx] : null);
  });
  [15.5, 19.0, 36.5, 40.0].forEach((sx, idx) => {
    addStall(sx, 80.5, 2.8, 5.2, 0, idx !== 1 ? CAR_PALETTE[idx + 5] : null);
  });

  // Patio umbrella tables
  [[15, 46], [21, 46], [15, 52], [21, 52], [18, 57.5]].forEach(([ux, uz], i) => {
    addProp('umbrella_table', ux, uz, { color: UMBRELLA_PALETTE[i % UMBRELLA_PALETTE.length] });
  });

  // Canalfront promenade benches, lamps, bins, palms
  [41, 55, 69, 80].forEach((bz) => {
    addProp('bench', 5.2, bz, { angle: Math.PI / 2 });
    addGreenery('palm_tree', 1.8, bz - 3, 2.6, '#3f8a36');
  });
  addGreenery('palm_tree', 1.8, 83, 2.6, '#3f8a36');
  addGreenery('flower_bush', 10.2, 41, 1.3, '#f43f5e');
  addGreenery('flower_bush', 10.2, 51, 1.3, '#f59e0b');
  addGreenery('flower_bush', 10.2, 67, 1.3, '#ec4899');
  addGreenery('flower_bush', 10.2, 77, 1.3, '#a855f7');

  // East lawn palm trees & bushes along Midtown Promenade
  [[64, 40], [62, 51], [60, 63], [57, 75]].forEach(([px, pz], i) => {
    addGreenery('palm_tree', px, pz, 2.7, '#3d8b37');
    addGreenery(i % 2 === 0 ? 'flower_bush' : 'bush_cluster', px + 2.2, pz + 3.5, 1.5, i % 2 === 0 ? '#f43f5e' : '#3a7a34');
  });

  // Micro-props & hedges
  addHedge('curb_planter', [[12, 62], [24, 62]], 0.9);
  addHedge('hedge', [[12, 85], [22, 85]], 1.0);
  addHedge('hedge', [[33, 85], [43, 85]], 1.0);
  addProp('trash_bin', 12.2, 43);
  addProp('trash_bin', 24.5, 60.5);
  addProp('newspaper_box', 12.5, 36.2, { color: '#dc2626' });
  addProp('dumpster', 47, 36.5, { angle: 0 });
  addProp('bollard', 50.8, 46);
  addProp('bollard', 50.5, 58);
  addProp('bollard', 49.5, 67);
  addProp('fire_hydrant', 7.5, 35.2);
  addProp('stop_sign', 43.5, 84.5);
}

// ============================================================================
// PARCEL 2: com_p2_mall — Bayview Plaza Shopping Mall
// Bounds: x: 86..176 (west hugs mid_diagonal), z: 34..90
// ============================================================================
{
  const wTop = diagEastX(34, 11.4); // ~96.5
  const wBot = diagEastX(90, 11.4); // ~81.1

  // Full wall-to-wall warm travertine plaza base
  addPolySurface('com_p2_base', 'concrete_plaza', [
    [wTop, 34], [177, 34], [177, 90], [wBot, 90],
  ], '#e3dacb');

  // West diagonal landscaped palm terrace along Midtown Promenade
  addPolySurface('com_p2_west_lawn', 'lawn', [
    [wTop, 34], [103.5, 34], [91.5, 88.5], [wBot, 88.5],
  ], '#6ba44c');
  addPolySurface('com_p2_west_walk', 'walkway', ribbonPolygon([
    [100, 35], [96, 54], [91, 74], [87, 89],
  ], 1.7), '#d3c7b2');

  // North delivery & service asphalt apron
  addRectSurface('com_p2_service_lot', 'asphalt_lot', 140, 37.8, 72, 7.2, '#4d5460');
  // East side quick-pickup lane & staff parking
  addRectSurface('com_p2_east_lot', 'asphalt_lot', 171.5, 56, 10, 32, '#4d5460');

  // Grand South Food-Court & Main Entrance Esplanade
  addRectSurface('com_p2_foodcourt_patio', 'patio', 132, 80.5, 76, 18.5, '#ecd9bd');
  addRectSurface('com_p2_entry_carpet', 'walkway', 132, 80, 12, 20, '#d6c6ad');
  addPolySurface('com_p2_fountain_ring', 'concrete_plaza', circlePoly(132, 79.5, 5.8, 20), '#f3ece0');

  // Decorative food-court palm planter beds
  [[105, 84], [119, 86.5], [145, 86.5], [159, 84], [125, 74], [139, 74]].forEach(([fx, fz], i) => {
    addRectSurface(`com_p2_planter_${i}`, 'flowerbed', fx, fz, 4.6, 3.2, '#9e6b48');
    addGreenery('palm_tree', fx, fz, 2.5, '#3b8c34');
    addGreenery('flower_bush', fx - 1.4, fz, 1.0, i % 2 === 0 ? '#f43f5e' : '#f59e0b');
  });

  // Grand Non-Blocky U-Shaped / Stepped Shopping Mall Main Concourse
  addBuilding({
    id: 'com_p2_mall_main',
    name: 'Bayview Plaza Shopping Mall',
    kind: 'mall',
    polygon: [
      [104, 42], [164, 42], [164, 65], [157, 65],
      [157, 63], [107, 63], [107, 65], [99, 65],
    ],
    floors: 2,
    color: '#f3e7d5',
    roofStyle: 'flat_gravel',
    roofColor: '#cec5b6',
    awnings: [
      { side: 'N', color: '#0284c7', stripeColor: '#ffffff' },
      { side: 'W', color: '#0ea5e9', stripeColor: '#ffffff' },
      { side: 'E', color: '#0ea5e9', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['skylight', 'ac_unit', 'billboard', 'solar', 'vent'],
    driveThrough: false,
  });

  // Central Glass Atrium Dome Crown
  addBuilding({
    id: 'com_p2_mall_atrium',
    name: 'Bayview Plaza Glass Atrium Dome',
    kind: 'mall',
    x: 132, z: 53, w: 18, d: 18, radius: 9, angle: 0,
    floors: 3,
    color: '#dff2fb',
    roofStyle: 'glass_atrium',
    roofColor: '#38bdf8',
    rooftopDetails: ['skylight'],
    driveThrough: false,
  });

  // 6 Stepped South Storefront Wings forming the U-shaped Mall facade with 6 colorful striped awnings!
  const mallBays = [
    { id: 'com_p2_bay_1', name: 'Bayview Fashion Anchor', x: 103, z: 69.5, w: 11, d: 10, color: '#f5e2cf', awning: '#ef4444' },
    { id: 'com_p2_bay_2', name: 'Surf & Coast Outfitters', x: 113.5, z: 67.5, w: 10, d: 8.5, color: '#e6f4f1', awning: '#06b6d4' },
    { id: 'com_p2_bay_3', name: 'Sunburst Jewelry', x: 123, z: 66.2, w: 9, d: 6.2, color: '#fef3c7', awning: '#f59e0b' },
    { id: 'com_p2_bay_4', name: 'Dolce Gelato & Crepes', x: 141, z: 66.2, w: 9, d: 6.2, color: '#dcfce7', awning: '#10b981' },
    { id: 'com_p2_bay_5', name: 'Metro Tech & Audio', x: 150.5, z: 67.5, w: 10, d: 8.5, color: '#e0e7ff', awning: '#3b82f6' },
    { id: 'com_p2_bay_6', name: 'Marina Department Store', x: 161, z: 69.5, w: 11, d: 10, color: '#fce7f3', awning: '#ec4899' },
  ];
  mallBays.forEach((bay, idx) => {
    addBuilding({
      id: bay.id,
      name: bay.name,
      kind: 'mall',
      x: bay.x, z: bay.z, w: bay.w, d: bay.d, angle: 0,
      floors: idx === 0 || idx === 5 ? 2 : 1,
      color: bay.color,
      roofStyle: idx === 0 || idx === 5 ? 'terracotta' : 'flat_gravel',
      roofColor: idx === 0 || idx === 5 ? '#c46346' : '#b8b0a2',
      awnings: [
        { side: 'S', color: bay.awning, stripeColor: '#ffffff' },
        ...(idx === 0 ? [{ side: 'W', color: bay.awning, stripeColor: '#ffffff' }] : []),
        ...(idx === 5 ? [{ side: 'E', color: bay.awning, stripeColor: '#ffffff' }] : []),
      ],
      rooftopDetails: idx === 0 || idx === 5 ? ['billboard', 'ac_unit'] : ['ac_unit'],
      driveThrough: false,
    });
  });

  // Grand Food-Court Fountain & Outdoor Seating
  addProp('fountain', 132, 79.5, { w: 7.2, d: 7.2, label: 'Bayview Fountain' });
  const fcTables = [
    [113, 76.5], [119, 76.5], [113, 82], [119, 82],
    [145, 76.5], [151, 76.5], [145, 82], [151, 82],
  ];
  fcTables.forEach(([tx, tz], i) => {
    addProp('umbrella_table', tx, tz, { color: UMBRELLA_PALETTE[i % UMBRELLA_PALETTE.length] });
  });

  // Mall Plaza benches, flagpoles, bins, newspaper boxes, delivery dumpsters
  [[108, 78], [124, 83], [140, 83], [156, 78], [126, 88.5], [138, 88.5]].forEach(([bx, bz]) => {
    addProp('bench', bx, bz, { angle: 0 });
  });
  addProp('flagpole', 126.5, 86);
  addProp('flagpole', 137.5, 86);
  addProp('trash_bin', 110, 87.5);
  addProp('trash_bin', 124.5, 78);
  addProp('trash_bin', 139.5, 78);
  addProp('trash_bin', 154, 87.5);
  addProp('newspaper_box', 100, 87.5, { color: '#2563eb' });
  addProp('newspaper_box', 164, 87.5, { color: '#ef4444' });
  addProp('dumpster', 116, 36.5);
  addProp('dumpster', 121, 36.5);
  addProp('fire_hydrant', 94, 88.5);
  addProp('fire_hydrant', 174.5, 88.5);

  // East staff/pickup stalls (5 stalls, 3 occupied)
  [45, 49, 53, 57, 61].forEach((sz, idx) => {
    addStall(172.2, sz, 2.8, 5.2, Math.PI / 2, idx % 2 === 0 ? CAR_PALETTE[idx + 2] : null);
  });

  // West diagonal terrace palm allee & bushes
  [[98, 41], [95, 53], [92, 65], [88, 77], [85, 86]].forEach(([px, pz], i) => {
    addGreenery('palm_tree', px, pz, 2.7, '#3c8c36');
    addGreenery(i % 2 === 0 ? 'bush_cluster' : 'flower_bush', px - 2.4, pz + 3.2, 1.4, i % 2 === 0 ? '#3e7c33' : '#ec4899');
  });
  addHedge('hedge', [[106, 34.8], [132, 34.8]], 1.0);
  addHedge('hedge', [[148, 34.8], [174, 34.8]], 1.0);
}

// ============================================================================
// PARCEL 3: com_p3_east_shops — Palm Strip Boutiques & Cinema
// Bounds: x: 200..236, z: 34..90
// ============================================================================
{
  // Full wall-to-wall concrete base
  addRectSurface('com_p3_base', 'concrete_plaza', 218.5, 62, 39, 56, '#ddd5c7');
  // West boulevard shopping promenade
  addRectSurface('com_p3_walkway', 'walkway', 203.5, 62, 9, 56, '#d2c6b3');
  // Cinema grand entry carpet patio
  addRectSurface('com_p3_cinema_patio', 'patio', 204.5, 46.5, 7, 17, '#e2b9a4');
  // Rear service asphalt alley & expressway green buffer
  addRectSurface('com_p3_rear_lot', 'asphalt_lot', 232.5, 62, 7, 52, '#4b525e');
  addRectSurface('com_p3_hw_buffer', 'lawn', 237.5, 62, 4, 56, '#6ba34b');
  addRectSurface('com_p3_south_planter', 'flowerbed', 204.5, 87.5, 7.5, 3.8, '#9e6b48');

  // Classic Neon-Marquee Cinema Theater (Art-Deco stepped footprint)
  addBuilding({
    id: 'com_p3_cinema',
    name: 'Bayview Grand Cinema',
    kind: 'shop',
    polygon: [
      [209, 36], [228, 36], [228, 56], [209, 56],
      [209, 52], [207.5, 51], [207.5, 41], [209, 40],
    ],
    floors: 2,
    color: '#f5e6c8',
    roofStyle: 'flat_gravel',
    roofColor: '#475569',
    awnings: [
      { side: 'W', color: '#dc2626', stripeColor: '#facc15' },
      { side: 'N', color: '#dc2626', stripeColor: '#facc15' },
    ],
    rooftopDetails: ['billboard', 'ac_unit', 'vent'],
    driveThrough: false,
  });

  // 3 Contiguous Colorful Boutiques facing West
  addBuilding({
    id: 'com_p3_boutique_1',
    name: 'Soleil Surf & Apparel',
    kind: 'shop',
    x: 218.5, z: 62, w: 19, d: 11, angle: 0,
    floors: 2,
    color: '#f7c9ba',
    roofStyle: 'terracotta',
    roofColor: '#c86446',
    awnings: [{ side: 'W', color: '#0284c7', stripeColor: '#ffffff' }],
    rooftopDetails: ['ac_unit', 'skylight'],
    driveThrough: false,
  });

  addBuilding({
    id: 'com_p3_boutique_2',
    name: 'Midtown Vinyl & Books',
    kind: 'shop',
    x: 219, z: 72.5, w: 18, d: 10, angle: 0,
    floors: 2,
    color: '#d4edd9',
    roofStyle: 'flat_gravel',
    roofColor: '#94a3b8',
    awnings: [{ side: 'W', color: '#16a34a', stripeColor: '#ffffff' }],
    rooftopDetails: ['billboard', 'ac_unit'],
    driveThrough: false,
  });

  addBuilding({
    id: 'com_p3_boutique_3',
    name: 'Velvet Espresso & Pastry',
    kind: 'shop',
    x: 218.5, z: 82.5, w: 19, d: 10, angle: 0,
    floors: 1,
    color: '#f6dfa8',
    roofStyle: 'terracotta',
    roofColor: '#b85a3a',
    awnings: [
      { side: 'W', color: '#ea580c', stripeColor: '#ffffff' },
      { side: 'S', color: '#ea580c', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['ac_unit', 'vent'],
    driveThrough: false,
  });

  // Rear delivery parking stalls (5 stalls, 3 occupied)
  [44, 52, 60, 68, 76].forEach((sz, i) => {
    addStall(232.5, sz, 2.8, 5.2, Math.PI / 2, i % 2 === 0 ? CAR_PALETTE[i + 6] : null);
  });

  // Sidewalk micro-details: benches, newspaper boxes, umbrella tables, palms, bollards
  [39, 54, 66, 76].forEach((bz) => addProp('bench', 201.5, bz, { angle: Math.PI / 2 }));
  addProp('newspaper_box', 201.5, 46, { color: '#ef4444' });
  addProp('newspaper_box', 201.5, 60, { color: '#2563eb' });
  addProp('newspaper_box', 201.5, 72, { color: '#16a34a' });
  addProp('trash_bin', 201.8, 42);
  addProp('trash_bin', 201.8, 63);
  addProp('trash_bin', 201.8, 84);
  addProp('umbrella_table', 205.5, 81, { color: '#f97316' });
  addProp('umbrella_table', 205.5, 84.5, { color: '#facc15' });
  addProp('bollard', 201, 43);
  addProp('bollard', 201, 50);
  addProp('dumpster', 232.5, 37.5);
  addProp('dumpster', 232.5, 85);
  addProp('fire_hydrant', 200.5, 35.5);

  // Palm strip trees + highway buffer cypresses
  [37, 57, 70, 87].forEach((pz) => addGreenery('palm_tree', 202.5, pz, 2.4, '#3e8c36'));
  [38, 47, 56, 65, 74, 83].forEach((cz, i) => {
    addGreenery(i % 2 === 0 ? 'cypress' : 'palm_tree', 237.8, cz, 2.2, '#357434');
  });
  addGreenery('flower_bush', 205.5, 87.5, 1.2, '#f43f5e');
  addHedge('hedge', [[236.2, 35], [236.2, 89]], 1.0);
}

// ============================================================================
// PARCEL 4: com_p4_west_strip — Canal Promenade & Auto Showroom
// Bounds: x: 0..50 (east hugs mid_diagonal), z: 112..180
// ============================================================================
{
  const eTop = diagWestX(112, 11.4); // ~53.7
  const eBot = diagWestX(180, 11.4); // ~47.6

  // Full wall-to-wall parcel base polygon
  addPolySurface('com_p4_base', 'concrete_plaza', [
    [-1, 112], [eTop, 112], [eBot, 180], [-1, 180],
  ], '#dad3c7');

  // Lush West Canalfront Promenade (lawn + scenic walkway + flowerbeds)
  addRectSurface('com_p4_canal_lawn', 'lawn', 2.2, 146, 6.4, 68, '#69a34b');
  addRectSurface('com_p4_canal_walk', 'walkway', 8.5, 146, 6.2, 68, '#d1c4ae');
  addRectSurface('com_p4_canal_flowers_n', 'flowerbed', 12.6, 128, 2.0, 22, '#9e6b48');
  addRectSurface('com_p4_canal_flowers_s', 'flowerbed', 12.6, 162, 2.0, 22, '#9e6b48');

  // Auto Dealership Paved Display Lot hugging Midtown Promenade
  addPolySurface('com_p4_showroom_lot', 'asphalt_lot', [
    [14, 113], [eTop - 1, 113], [eBot - 1, 179], [14, 179],
  ], '#434a55');

  // Showcase concrete showroom apron & exotic car display plinth
  addPolySurface('com_p4_display_plinth', 'patio', [
    [37, 115], [eTop - 2.2, 115], [eBot - 2.2, 176], [33, 176],
  ], '#cbd5e1');

  // Sleek Glass Auto Dealership Showroom (L-shaped modern footprint)
  addBuilding({
    id: 'com_p4_auto_showroom',
    name: 'Bayview Exotic Motors',
    kind: 'shop',
    polygon: [
      [15, 123], [33, 123], [33, 146], [29, 146],
      [29, 157], [15, 157],
    ],
    floors: 2,
    color: '#eaf1f8',
    roofStyle: 'stepped_glass',
    roofColor: '#38bdf8',
    awnings: [
      { side: 'E', color: '#0284c7', stripeColor: '#e0f2fe' },
      { side: 'N', color: '#0284c7', stripeColor: '#e0f2fe' },
    ],
    rooftopDetails: ['skylight', 'billboard', 'ac_unit'],
    driveThrough: false,
  });

  // South Motors Detailing & Prep Bay
  addBuilding({
    id: 'com_p4_auto_detail',
    name: 'Exotic Detailing Studio',
    kind: 'shop',
    x: 23, z: 169, w: 15, d: 11, angle: 0,
    floors: 1,
    color: '#dce4ee',
    roofStyle: 'flat_gravel',
    roofColor: '#64748b',
    awnings: [{ side: 'E', color: '#0f172a', stripeColor: '#38bdf8' }],
    rooftopDetails: ['vent', 'ac_unit'],
    driveThrough: false,
  });

  // 12 Angled Exotic Car Display Stalls along Midtown Promenade (ALL filled with exotic bright cars!)
  const exoticColors = [
    '#ef4444', '#facc15', '#06b6d4', '#f97316', '#a855f7', '#10b981',
    '#3b82f6', '#ec4899', '#f8fafc', '#22c55e', '#eab308', '#0ea5e9',
  ];
  for (let i = 0; i < 12; i++) {
    const sz = 119 + i * 4.9;
    const sx = diagWestX(sz, 16.5);
    addStall(sx, sz, 2.7, 5.2, 0.52, exoticColors[i]);
  }

  // 4 Customer Parking Stalls along North side (2 occupied)
  [17.5, 21.0, 24.5, 28.0].forEach((sx, i) => {
    addStall(sx, 116.5, 2.8, 5.2, 0, i % 2 === 0 ? CAR_PALETTE[i + 3] : null);
  });

  // Dealership flags, bollards, promenade benches & lush canal trees
  addProp('flagpole', 35.5, 115.5);
  addProp('flagpole', 35.5, 121.5);
  addProp('flagpole', 31.5, 176.5);
  [124, 136, 148, 160, 172].forEach((bz) => {
    addProp('bollard', diagWestX(bz, 12.6), bz);
  });

  [118, 130, 142, 154, 166, 176].forEach((pz, i) => {
    addGreenery(i % 2 === 0 ? 'palm_tree' : 'leafy_tree', 2.2, pz, 2.7, i % 2 === 0 ? '#3e8c36' : '#4a8d38');
    if (i < 5) {
      addProp('bench', 6.8, pz + 4, { angle: Math.PI / 2 });
    }
  });
  [122, 134, 156, 168].forEach((fz, i) => {
    addGreenery('flower_bush', 12.6, fz, 1.2, i % 2 === 0 ? '#f43f5e' : '#f59e0b');
  });
  addHedge('curb_planter', [[13.5, 114], [13.5, 178]], 0.9);
  addProp('trash_bin', 9.8, 125);
  addProp('trash_bin', 9.8, 155);
  addProp('newspaper_box', 10.2, 114, { color: '#0284c7' });
  addProp('fire_hydrant', 11.2, 178.2);
  addProp('dumpster', 16.5, 176.5);
}

// ============================================================================
// PARCEL 5: com_p5_mall_parking — Midtown Mall Grand Parking Lot & Repair Bay
// Bounds: x: 74..176 (west hugs mid_diagonal), z: 114..180
// CRITICAL: repair_mall is at (125, 147), keep >= 15m clear bay!
// ============================================================================
{
  const wTop = diagEastX(113.5, 11.4); // ~76.4
  const wBot = diagEastX(180.5, 11.4); // ~70.5

  // Full perimeter landscaped green border (wall-to-wall)
  addPolySurface('com_p5_lawn_border', 'lawn', [
    [wTop, 113.5], [177, 113.5], [177, 180.5], [wBot, 180.5],
  ], '#6aa34c');

  // Grand Marked Asphalt Parking Lot
  addPolySurface('com_p5_asphalt', 'asphalt_lot', [
    [wTop + 2.2, 116], [174.8, 116], [174.8, 178], [wBot + 2.2, 178],
  ], '#414852');

  // Wide Drivable Entrance / Exit Aprons connecting all 4 bordering avenues
  addRectSurface('com_p5_entry_n_main', 'driveway', 125, 115, 12, 4, '#4c5460');
  addRectSurface('com_p5_entry_n_west', 'driveway', 96, 115, 9, 4, '#4c5460');
  addRectSurface('com_p5_entry_n_east', 'driveway', 154, 115, 9, 4, '#4c5460');
  addRectSurface('com_p5_entry_s_main', 'driveway', 125, 179, 12, 4, '#4c5460');
  addRectSurface('com_p5_entry_e', 'driveway', 175.8, 147, 4, 10, '#4c5460');
  addRectSurface('com_p5_entry_w', 'driveway', diagEastX(147, 12.2), 147, 5, 10, '#4c5460');

  // Central Auto Repair Concrete Service Pad at repair_mall (125, 147)
  addRectSurface('com_p5_repair_pad', 'concrete_plaza', 125, 147, 16, 12, '#cbd5e1');

  // Open Overhead Auto Repair Canopy (driveThrough: true!) directly over (125, 147)
  addBuilding({
    id: 'com_p5_repair_canopy',
    name: 'Bayview Auto Repair Bay',
    kind: 'gas_canopy',
    x: 125, z: 147, w: 14, d: 8.5, angle: 0,
    floors: 1,
    color: '#e2e8f0',
    roofStyle: 'canopy',
    roofColor: '#0284c7',
    rooftopDetails: ['billboard', 'solar'],
    driveThrough: true,
  });

  // 4 Clean Parking Rows separated by wide drift aisles (10m aisles + 15.6m central repair drift corridor!)
  // Row 1 (z = 120.2): 20 stalls (10 west, 10 east)
  // Row 2 (z = 135.8): 12 stalls + 2 cart corrals (clear of 15m radius around 125, 147!)
  // Row 3 (z = 158.2): 12 stalls + 2 cart corrals (clear of 15m radius around 125, 147!)
  // Row 4 (z = 173.8): 20 stalls (10 west, 10 east)
  // Total = 64 crisp parking stalls, 26 populated with colorful cars!
  const outerWestXs = [85.0, 88.2, 91.4, 94.6, 97.8, 101.0, 104.2, 107.4, 110.6, 113.8];
  const outerEastXs = [136.2, 139.4, 142.6, 145.8, 149.0, 152.2, 155.4, 158.6, 161.8, 165.0];
  const innerWestXs = [85.0, 88.2, 91.4, 97.8, 101.0, 104.2]; // x=94.6 reserved for cart_corral!
  const innerEastXs = [145.8, 149.0, 152.2, 158.6, 161.8, 165.0]; // x=155.4 reserved for cart_corral!

  let stallIdx = 0;
  // Deterministic attractive occupancy pattern (~26 parked cars out of 64 stalls)
  const occupiedIndices = new Set([
    0, 2, 3, 6, 8,        // Row 1 West (5)
    11, 12, 15, 17, 19,   // Row 1 East (5)
    20, 22, 24,           // Row 2 West (3)
    27, 29, 31,           // Row 2 East (3)
    33, 35,               // Row 3 West (2)
    38, 40,               // Row 3 East (2)
    44, 46, 49,           // Row 4 West (3)
    55, 58, 61,           // Row 4 East (3)
  ]);

  function addLotRow(xs, z) {
    for (const sx of xs) {
      const carColor = occupiedIndices.has(stallIdx)
        ? CAR_PALETTE[stallIdx % CAR_PALETTE.length]
        : null;
      addStall(sx, z, 2.8, 5.4, 0, carColor);
      stallIdx++;
    }
  }

  addLotRow(outerWestXs, 120.2);
  addLotRow(outerEastXs, 120.2);
  addLotRow(innerWestXs, 135.8);
  addLotRow(innerEastXs, 135.8);
  addLotRow(innerWestXs, 158.2);
  addLotRow(innerEastXs, 158.2);
  addLotRow(outerWestXs, 173.8);
  addLotRow(outerEastXs, 173.8);

  // 4 Cart Corrals neatly integrated inside Rows 2 & 3
  [[94.6, 135.8], [155.4, 135.8], [94.6, 158.2], [155.4, 158.2]].forEach(([cx, cz]) => {
    addProp('cart_corral', cx, cz, { w: 2.8, d: 5.2, angle: 0 });
  });

  // 16 Landscaped Palm Tree Islands at every row end (all > 19m from repair_mall!)
  const islandCoords = [
    // Row 1 ends
    [80.8, 120.2, true], [117.2, 120.2, true], [132.8, 120.2, true], [169.4, 120.2, true],
    // Row 2 ends
    [80.8, 135.8, false], [107.8, 135.8, false], [142.2, 135.8, false], [169.4, 135.8, false],
    // Row 3 ends
    [80.8, 158.2, false], [107.8, 158.2, false], [142.2, 158.2, false], [169.4, 158.2, false],
    // Row 4 ends
    [80.8, 173.8, true], [117.2, 173.8, true], [132.8, 173.8, true], [169.4, 173.8, true],
  ];

  islandCoords.forEach(([ix, iz, hasFloodlight], idx) => {
    addRectSurface(`com_p5_island_lawn_${idx}`, 'lawn', ix, iz, 3.4, 5.4, '#6aa44c');
    addRectSurface(`com_p5_island_bed_${idx}`, 'flowerbed', ix, iz, 2.4, 3.8, '#9d6b47');
    addGreenery('palm_tree', ix, iz - 0.6, 2.4, '#3d8b37');
    addGreenery('flower_bush', ix, iz + 1.4, 1.0, idx % 2 === 0 ? '#f43f5e' : '#f59e0b');
    // 8 Parking Floodlight Streetlamps on the outer row-end islands!
    if (hasFloodlight) {
      addProp('streetlamp', ix, iz - 2.0, { color: '#334155', label: 'Lot Floodlight' });
    }
  });

  // Perimeter Hedges with clean gaps for all 6 driveway entrances
  addHedge('hedge', [[wTop + 1, 114.5], [91, 114.5]], 1.1);
  addHedge('hedge', [[101, 114.5], [118.5, 114.5]], 1.1);
  addHedge('hedge', [[131.5, 114.5], [149, 114.5]], 1.1);
  addHedge('hedge', [[159, 114.5], [175.8, 114.5]], 1.1);

  addHedge('hedge', [[wBot + 1, 179.5], [118.5, 179.5]], 1.1);
  addHedge('hedge', [[131.5, 179.5], [175.8, 179.5]], 1.1);

  addHedge('hedge', [[176, 115.5], [176, 141.5]], 1.1);
  addHedge('hedge', [[176, 152.5], [176, 178.5]], 1.1);

  addHedge('hedge', [[diagEastX(116, 12.2), 116], [diagEastX(141, 12.2), 141]], 1.1);
  addHedge('hedge', [[diagEastX(153, 12.2), 153], [diagEastX(178, 12.2), 178]], 1.1);

  // Parking lot exit stop signs & perimeter bins
  addProp('stop_sign', 118.5, 115.8);
  addProp('stop_sign', 131.5, 178.2);
  addProp('stop_sign', 174.5, 141.8);
  addProp('trash_bin', 117.2, 116.5);
  addProp('trash_bin', 132.8, 116.5);
  addProp('fire_hydrant', 118.2, 114.2);
}

// ============================================================================
// PARCEL 6: com_p6_east_plaza — Coffee Drive-Thru & Retro Arcade
// Bounds: x: 200..236, z: 114..180
// ============================================================================
{
  // Full wall-to-wall concrete base
  addRectSurface('com_p6_base', 'concrete_plaza', 218.5, 147, 39, 66, '#ddd5c7');
  // East expressway green buffer strip
  addRectSurface('com_p6_hw_lawn', 'lawn', 237.2, 147, 4.4, 66, '#6ba34b');

  // NORTH HALF: Coffee Drive-Thru Loop + Outdoor Seating Patio
  const coffeeLoop = [
    [199.5, 118.5], [214, 118.5], [227, 119.5], [229.5, 125],
    [229.5, 134], [227, 140], [214, 141], [199.5, 141],
  ];
  addPolySurface('com_p6_coffee_drivethru', 'driveway', ribbonPolygon(coffeeLoop, 2.5), '#58606d');

  // Landscaped island & patio inside coffee court
  addRectSurface('com_p6_coffee_patio', 'patio', 206.5, 129.5, 11.5, 14, '#ead0aa');
  addRectSurface('com_p6_coffee_flowers_n', 'flowerbed', 207, 115, 14, 2.2, '#9e6b48');

  // Coffee Drive-Thru Kiosk
  addBuilding({
    id: 'com_p6_coffee_kiosk',
    name: 'Beanwave Drive-Thru Coffee',
    kind: 'shop',
    x: 218.5, z: 129.5, w: 9, d: 11.5, angle: 0,
    floors: 1,
    color: '#f5e7d2',
    roofStyle: 'terracotta',
    roofColor: '#7c3f1d',
    awnings: [
      { side: 'W', color: '#15803d', stripeColor: '#ffffff' },
      { side: 'E', color: '#15803d', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['billboard', 'ac_unit'],
    driveThrough: false,
  });

  // Overhead Coffee Pickup Canopy straddling east drive-thru lane
  addBuilding({
    id: 'com_p6_coffee_canopy',
    name: 'Beanwave Pickup Canopy',
    kind: 'gas_canopy',
    x: 229, z: 129.5, w: 5.8, d: 8.5, angle: 0,
    floors: 1,
    color: '#dcfce7',
    roofStyle: 'canopy',
    roofColor: '#16a34a',
    rooftopDetails: ['solar'],
    driveThrough: true,
  });

  // SOUTH HALF: Arcade Customer Lot, Corner Patio & Retro Arcade Building
  addRectSurface('com_p6_arcade_lot', 'asphalt_lot', 216, 151.5, 32, 13, '#48505b');
  addRectSurface('com_p6_arcade_patio', 'patio', 207, 169.5, 14, 19, '#e0d2be');
  addRectSurface('com_p6_arcade_planter', 'flowerbed', 203, 177.5, 6.5, 3.2, '#9e6b48');

  // Retro Neon Arcade Corner Building (L-shaped)
  addBuilding({
    id: 'com_p6_retro_arcade',
    name: 'Neon Wave Retro Arcade',
    kind: 'shop',
    polygon: [
      [215, 159], [233, 159], [233, 177], [218, 177],
      [218, 170], [215, 170],
    ],
    floors: 2,
    color: '#dbeafe',
    roofStyle: 'flat_gravel',
    roofColor: '#312e81',
    awnings: [
      { side: 'W', color: '#9333ea', stripeColor: '#facc15' },
      { side: 'S', color: '#ec4899', stripeColor: '#facc15' },
      { side: 'N', color: '#06b6d4', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['billboard', 'ac_unit', 'skylight'],
    driveThrough: false,
  });

  // 5 Arcade/Coffee Parking Stalls (3 occupied)
  [208, 211.5, 215, 218.5, 222].forEach((sx, i) => {
    addStall(sx, 151.5, 2.8, 5.2, 0, i % 2 === 0 ? CAR_PALETTE[i + 1] : null);
  });

  // Outdoor Coffee Umbrella Tables & Arcade Plaza Props
  [[204, 126], [209.5, 126], [204, 133], [209.5, 133]].forEach(([ux, uz], i) => {
    addProp('umbrella_table', ux, uz, { color: UMBRELLA_PALETTE[(i + 2) % UMBRELLA_PALETTE.length] });
  });
  addProp('bench', 202.5, 165, { angle: Math.PI / 2 });
  addProp('bench', 202.5, 171, { angle: Math.PI / 2 });
  addProp('bench', 211, 177.5, { angle: 0 });
  addProp('trash_bin', 212.2, 123);
  addProp('trash_bin', 213.5, 163);
  addProp('trash_bin', 208.5, 177.5);
  addProp('newspaper_box', 201, 161, { color: '#9333ea' });
  addProp('newspaper_box', 201, 122, { color: '#16a34a' });
  addProp('bollard', 224.8, 124.5);
  addProp('bollard', 224.8, 134.5);
  addProp('dumpster', 231, 148);
  addProp('fire_hydrant', 200.5, 145);
  addProp('stop_sign', 200.5, 143.2);

  // Greenery & highway screening
  addGreenery('palm_tree', 203, 115.5, 2.3, '#3c8c36');
  addGreenery('palm_tree', 203, 177, 2.4, '#3c8c36');
  addGreenery('flower_bush', 208, 115, 1.1, '#f43f5e');
  addGreenery('flower_bush', 205, 177.5, 1.1, '#a855f7');
  [118, 128, 138, 148, 158, 168, 177].forEach((cz, i) => {
    addGreenery(i % 2 === 0 ? 'palm_tree' : 'cypress', 237.2, cz, 2.2, '#357834');
  });
  addHedge('hedge', [[235.6, 115], [235.6, 179]], 1.0);
}

// ============================================================================
// PARCEL 7: com_p7_south_gas — South Highway Gas & Car Wash
// Bounds: x: 0..46, z: 204..236
// ============================================================================
{
  // West scenic canal promenade strip continuing south
  addRectSurface('com_p7_west_lawn', 'lawn', 1.2, 220, 4.4, 32, '#6aa34b');
  addRectSurface('com_p7_west_walk', 'walkway', 5.2, 220, 3.6, 32, '#d0c4ae');

  // Full Gas Station Asphalt Lot
  addRectSurface('com_p7_asphalt', 'asphalt_lot', 27, 220, 40, 32, '#454c57');
  // Concrete fuel pump apron under canopy
  addRectSurface('com_p7_fuel_pad', 'concrete_plaza', 23.5, 214.5, 19, 12.5, '#cbd5e1');
  // Dedicated Drive-Through Car Wash Lane along south side
  addRectSurface('com_p7_carwash_lane', 'driveway', 26, 231.5, 36, 5.5, '#596370');
  // Corner planter islands
  addRectSurface('com_p7_nw_bed', 'flowerbed', 10.5, 205.8, 6.5, 2.8, '#9e6b48');
  addRectSurface('com_p7_ne_bed', 'flowerbed', 42.5, 205.8, 6.5, 2.8, '#9e6b48');

  // Overhead Modern Gas Canopy (driveThrough: true!)
  addBuilding({
    id: 'com_p7_gas_canopy',
    name: 'Bayview Expressway Fuel Canopy',
    kind: 'gas_canopy',
    x: 23.5, z: 214.5, w: 17.5, d: 10.5, angle: 0,
    floors: 1,
    color: '#f8fafc',
    roofStyle: 'canopy',
    roofColor: '#dc2626',
    rooftopDetails: ['billboard', 'solar'],
    driveThrough: true,
  });

  // QuickMart Convenience Store
  addBuilding({
    id: 'com_p7_convenience_store',
    name: 'QuickMart 24/7',
    kind: 'shop',
    x: 40.5, z: 216.5, w: 9.5, d: 14, angle: 0,
    floors: 1,
    color: '#eff6ff',
    roofStyle: 'flat_gravel',
    roofColor: '#1d4ed8',
    awnings: [
      { side: 'W', color: '#ef4444', stripeColor: '#ffffff' },
      { side: 'N', color: '#ef4444', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['ac_unit', 'vent'],
    driveThrough: false,
  });

  // Drive-Through Car Wash Tunnel Bay (driveThrough: true!)
  addBuilding({
    id: 'com_p7_car_wash',
    name: 'Splash Express Car Wash',
    kind: 'gas_canopy',
    x: 25, z: 231.5, w: 16, d: 5.4, angle: 0,
    floors: 1,
    color: '#e0f2fe',
    roofStyle: 'canopy',
    roofColor: '#0284c7',
    rooftopDetails: ['billboard', 'vent'],
    driveThrough: true,
  });

  // 4 Gas Pump Islands under the canopy
  [[18.5, 212], [28.5, 212], [18.5, 217], [28.5, 217]].forEach(([px, pz]) => {
    addProp('gas_pump', px, pz, { w: 2.6, d: 1.2, angle: 0 });
    addProp('bollard', px - 1.8, pz);
    addProp('bollard', px + 1.8, pz);
  });

  // 4 Customer Parking Stalls along west edge of lot (2 occupied)
  [211, 214.5, 218, 221.5].forEach((sz, i) => {
    addStall(10.2, sz, 2.8, 5.2, Math.PI / 2, i % 2 === 0 ? CAR_PALETTE[i + 7] : null);
  });

  // Trash bins, bollards, newspaper box, dumpster, promenade palms
  addProp('trash_bin', 23.5, 212);
  addProp('trash_bin', 23.5, 217);
  addProp('trash_bin', 35.2, 212.5);
  addProp('newspaper_box', 35.2, 220.5, { color: '#ef4444' });
  addProp('bollard', 35.2, 210);
  addProp('bollard', 35.2, 223);
  addProp('dumpster', 43, 226.5);
  addProp('fire_hydrant', 7.5, 205.5);
  addProp('stop_sign', 34.5, 205.2);

  [208, 218, 228].forEach((pz) => {
    addGreenery('palm_tree', 1.4, pz, 2.5, '#3e8c36');
  });
  addProp('bench', 5.2, 214, { angle: Math.PI / 2 });
  addProp('bench', 5.2, 226, { angle: Math.PI / 2 });
  addGreenery('flower_bush', 10.5, 205.8, 1.2, '#f59e0b');
  addGreenery('bush_cluster', 42.5, 205.8, 1.4, '#3c7c34');
  addHedge('hedge', [[7.5, 235.5], [45.5, 235.5]], 1.0);
}

// ============================================================================
// PARCEL 8: com_p8_south_retail — Bayside Retail Strip & Mini-Park
// Bounds: x: 70..176, z: 204..236
// ============================================================================
{
  // WEST 65% (x: 70..136): Neighborhood Retail Strip + Customer Parking
  addRectSurface('com_p8_retail_base', 'concrete_plaza', 103, 220, 66, 32, '#dcd3c4');
  addRectSurface('com_p8_retail_lot', 'asphalt_lot', 103, 210, 60, 11, '#49505c');
  addRectSurface('com_p8_retail_walk', 'walkway', 103, 217.8, 63, 4.6, '#e8decd');
  addRectSurface('com_p8_entry_w', 'driveway', 83, 204.8, 8, 3, '#545c68');
  addRectSurface('com_p8_entry_e', 'driveway', 123, 204.8, 8, 3, '#545c68');

  // 4 Contiguous Neighborhood Retail Shops with Striped Awnings & Highway Billboards
  const southShops = [
    {
      id: 'com_p8_shop_1', name: 'Bayside Pharmacy', x: 81.5, w: 15, color: '#f3ebd8',
      roofStyle: 'flat_gravel', roofColor: '#94a3b8', awning: '#0284c7', stripe: '#ffffff',
      rooftop: ['billboard', 'ac_unit'], extraSide: 'W',
    },
    {
      id: 'com_p8_shop_2', name: 'Taco Wave Cantina', x: 96, w: 14, color: '#f6cca9',
      roofStyle: 'terracotta', roofColor: '#c05621', awning: '#ea580c', stripe: '#fef08a',
      rooftop: ['ac_unit', 'vent'], extraSide: null,
    },
    {
      id: 'com_p8_shop_3', name: 'Midtown Hardware & Bikes', x: 110.5, w: 15, color: '#d7e8d3',
      roofStyle: 'flat_gravel', roofColor: '#64748b', awning: '#15803d', stripe: '#ffffff',
      rooftop: ['billboard', 'skylight'], extraSide: null,
    },
    {
      id: 'com_p8_shop_4', name: 'Sunset Florist & Gifts', x: 125, w: 14, color: '#f8d8dc',
      roofStyle: 'terracotta', roofColor: '#b85c4f', awning: '#db2777', stripe: '#ffffff',
      rooftop: ['ac_unit'], extraSide: 'E',
    },
  ];
  southShops.forEach((s) => {
    const awnings = [{ side: 'N', color: s.awning, stripeColor: s.stripe }];
    if (s.extraSide) awnings.push({ side: s.extraSide, color: s.awning, stripeColor: s.stripe });
    addBuilding({
      id: s.id, name: s.name, kind: 'shop',
      x: s.x, z: 226.5, w: s.w, d: 13, angle: 0,
      floors: 1, color: s.color, roofStyle: s.roofStyle, roofColor: s.roofColor,
      awnings, rooftopDetails: s.rooftop, driveThrough: false,
    });
  });

  // 12 Front Retail Parking Stalls (7 occupied)
  const retailStallXs = [75.5, 78.8, 88.5, 91.8, 95.1, 98.4, 101.7, 105.0, 108.3, 111.6, 114.9, 129.5];
  retailStallXs.forEach((sx, i) => {
    addStall(sx, 211.8, 2.8, 5.2, 0, i % 3 !== 1 ? CAR_PALETTE[(i + 4) % CAR_PALETTE.length] : null);
  });

  // Sidewalk tables, bins, boxes, hedges along retail front
  addProp('umbrella_table', 94, 217.5, { color: '#f97316' });
  addProp('umbrella_table', 98.5, 217.5, { color: '#facc15' });
  addProp('umbrella_table', 128, 217.5, { color: '#ec4899' });
  addProp('trash_bin', 74, 217.5);
  addProp('trash_bin', 110, 217.5);
  addProp('newspaper_box', 86, 217.5, { color: '#0284c7' });
  addProp('newspaper_box', 120, 217.5, { color: '#15803d' });
  addHedge('hedge', [[71, 204.8], [78, 204.8]], 1.0);
  addHedge('hedge', [[88, 204.8], [118, 204.8]], 1.0);
  addHedge('hedge', [[128, 204.8], [135, 204.8]], 1.0);

  // EAST 35% (x: 136..177): Lush Bayside Mini-Park with Gazebo & Fountain!
  addRectSurface('com_p8_park_lawn', 'lawn', 156.5, 220, 41, 32, '#69a54c');
  // Cross park walkways meeting at central Gazebo patio
  addRectSurface('com_p8_park_walk_ew', 'walkway', 156.5, 220, 41, 3.4, '#d9cdb7');
  addRectSurface('com_p8_park_walk_ns', 'walkway', 156, 220, 3.4, 32, '#d9cdb7');
  addPolySurface('com_p8_gazebo_patio', 'patio', circlePoly(156, 220, 6.4, 20), '#ebd9bd');
  addPolySurface('com_p8_fountain_pad', 'concrete_plaza', circlePoly(170, 211, 4.0, 16), '#e4dccd');

  // 4 Park Flowerbeds
  [[146, 212], [146, 228], [166, 228], [171, 227]].forEach(([fx, fz], i) => {
    addRectSurface(`com_p8_flowerbed_${i}`, 'flowerbed', fx, fz, 5.5, 3.4, '#9e6b48');
    addGreenery('flower_bush', fx - 1.4, fz, 1.2, i % 2 === 0 ? '#f43f5e' : '#f59e0b');
    addGreenery('flower_bush', fx + 1.4, fz, 1.2, i % 2 === 0 ? '#a855f7' : '#ec4899');
  });

  // Mini-Park Landmarks: Gazebo + Fountain + Benches + Lush Trees
  addProp('gazebo', 156, 220, { w: 7.2, d: 7.2, label: 'Bayside Gazebo' });
  addProp('fountain', 170, 211, { w: 5.2, d: 5.2 });
  [[149, 218], [163, 218], [149, 222.5], [163, 222.5], [164, 208]].forEach(([bx, bz]) => {
    addProp('bench', bx, bz, { angle: 0 });
  });
  addProp('trash_bin', 153, 206.5);
  addProp('trash_bin', 174, 217.5);
  addProp('streetlamp', 152, 213);
  addProp('streetlamp', 160, 227);
  addProp('fire_hydrant', 137.5, 205.2);

  // Park Palm Trees, Leafy Trees & Bush Clusters
  [[140, 209], [140, 230], [151, 232], [162, 208], [173, 231], [174, 221]].forEach(([tx, tz], i) => {
    addGreenery(i % 2 === 0 ? 'palm_tree' : 'leafy_tree', tx, tz, 2.7, i % 2 === 0 ? '#3e8c36' : '#4d8f38');
  });
  [[142, 216], [159, 232], [168, 217], [174, 206.5]].forEach(([bx, bz]) => {
    addGreenery('bush_cluster', bx, bz, 1.6, '#3b7b33');
  });
  addHedge('hedge', [[137, 235.2], [175.5, 235.2]], 1.1);
}

// ============================================================================
// PARCEL 9: com_p9_se_corner — Southeast Highway Plaza
// Bounds: x: 200..234, z: 204..234, gracefully curved along SE expressway arc
// ============================================================================
{
  // Curve centered at (206, 206), safe inner radius r = 33.5 (hw_ring is r=46, width=20)
  const seArc = arcPoints(206, 206, 33.5, 0, Math.PI / 2, 10);
  const seParcelPoly = [[199.5, 204], [239.5, 204], ...seArc, [199.5, 239.5]];

  // Full curved park lawn base
  addPolySurface('com_p9_lawn', 'lawn', seParcelPoly, '#6ca44c');

  // Curved terrace concrete plaza & circular fountain patio
  const innerArc = arcPoints(206, 206, 25.5, 0.08, Math.PI / 2 - 0.08, 8);
  addPolySurface('com_p9_plaza', 'concrete_plaza', [
    [201, 205.5], [231.5, 205.5], ...innerArc, [201, 231.5],
  ], '#e3dacb');
  addPolySurface('com_p9_fountain_patio', 'patio', circlePoly(213.5, 217, 6.2, 18), '#ecd9bd');

  // Walkways connecting NW corner to Harborview East & Bayside Commercial Way
  addRectSurface('com_p9_walk_w', 'walkway', 205, 217, 11, 3.6, '#d6cab4');
  addRectSurface('com_p9_walk_n', 'walkway', 213.5, 209.5, 3.6, 11, '#d6cab4');

  // 3 Highway-Facing Flowerbeds along outer curve
  [[232, 213], [225, 224], [214, 232]].forEach(([fx, fz], i) => {
    addRectSurface(`com_p9_flowerbed_${i}`, 'flowerbed', fx, fz, 5.0, 2.8, '#9e6b48', -0.78);
    addGreenery('flower_bush', fx, fz, 1.3, i % 2 === 0 ? '#f43f5e' : '#f59e0b');
  });

  // Angled Visitor Welcome Pavilion with Highway-Facing Billboard
  addBuilding({
    id: 'com_p9_welcome_pavilion',
    name: 'Bayview Welcome Pavilion',
    kind: 'shop',
    x: 223, z: 211.5, w: 9.5, d: 6.5, angle: -0.45,
    floors: 1,
    color: '#f3e7d4',
    roofStyle: 'terracotta',
    roofColor: '#c96244',
    awnings: [{ side: 'W', color: '#0ea5e9', stripeColor: '#ffffff' }],
    rooftopDetails: ['billboard', 'solar'],
    driveThrough: false,
  });

  // Highway-Facing Iconic Billboard Kiosk
  addBuilding({
    id: 'com_p9_billboard_kiosk',
    name: 'Bayview Expressway Sign Tower',
    kind: 'shop',
    x: 208.5, z: 227.5, w: 8.5, d: 4.5, angle: 0.25,
    floors: 1,
    color: '#e2e8f0',
    roofStyle: 'flat_gravel',
    roofColor: '#334155',
    rooftopDetails: ['billboard'],
    driveThrough: false,
  });

  // Central Plaza Fountain, Flagpoles, Seating & Tropical Palms
  addProp('fountain', 213.5, 217, { w: 5.8, d: 5.8, label: 'SE Plaza Fountain' });
  addProp('flagpole', 204.5, 208);
  addProp('flagpole', 208, 206.5);
  addProp('flagpole', 203, 211.5);
  addProp('bench', 208, 213.5, { angle: -0.78 });
  addProp('bench', 218.5, 221, { angle: -0.78 });
  addProp('bench', 206, 221, { angle: 0.78 });
  addProp('umbrella_table', 221, 217.5, { color: '#0ea5e9' });
  addProp('umbrella_table', 215, 224.5, { color: '#f59e0b' });
  addProp('trash_bin', 203.5, 215);
  addProp('trash_bin', 216, 207);
  addProp('newspaper_box', 201.5, 220, { color: '#2563eb' });
  addProp('streetlamp', 209, 211);
  addProp('streetlamp', 220, 223);
  addProp('fire_hydrant', 200.8, 205.5);

  // Tropical Palms & Bush Clusters hugging the SE curve
  const palmArc = arcPoints(206, 206, 30.5, 0.06, Math.PI / 2 - 0.06, 6);
  palmArc.forEach(([px, pz], i) => {
    addGreenery('palm_tree', px, pz, 2.7, '#3d8b37');
    if (i % 2 === 0) {
      addGreenery('bush_cluster', px - 2.2, pz - 2.2, 1.5, '#3b7c34');
    }
  });
  addHedge('hedge', arcPoints(206, 206, 32.8, 0.04, Math.PI / 2 - 0.04, 8), 1.1);
}

// ============================================================================
// MIDTOWN INTERSECTIONS & BOULEVARD MICRO-PROPS
// Traffic lights, streetlamps, boulevard palms, stop signs & hydrants
// ============================================================================
{
  // Major Midtown Traffic Lights positioned safely on sidewalk corners
  const trafficLights = [
    // Sunset Blvd (z=22) south corners
    [-2.5, 33.2],
    [diagWestX(33.2, 11.2), 33.2],
    [diagEastX(33.2, 11.2), 33.2],
    [176.8, 33.2],
    [199.2, 33.2],
    // Mall Plaza Drive (z=96..102) corners
    [-2.5, 86.2],
    [-2.5, 108.5],
    [diagWestX(90.5, 11.2), 90.5],
    [diagEastX(90.5, 11.2), 90.5],
    [diagWestX(113.5, 11.2), 113.5],
    [diagEastX(113.5, 11.2), 113.5],
    [176.8, 90.8],
    [199.2, 90.8],
    [176.8, 113.2],
    [199.2, 113.2],
    // Bayside Commercial Way (z=192) corners
    [-2.5, 180.8],
    [-2.5, 203.2],
    [46.8, 180.8],
    [69.2, 180.8],
    [46.8, 203.2],
    [69.2, 203.2],
    [176.8, 180.8],
    [199.2, 180.8],
    [176.8, 203.2],
    [199.2, 203.2],
  ];
  trafficLights.forEach(([x, z]) => addProp('traffic_light', x, z));

  // Boulevard Streetlamps along Sunset Blvd, Mall Plaza Drive, Bayside Way, Harborview East & Midtown Promenade
  const boulevardLamps = [
    // Sunset Blvd south sidewalk (z = 33.6)
    [16, 33.6], [42, 33.6], [64, 33.6], [114, 33.6], [142, 33.6], [166, 33.6], [216, 33.6], [234, 33.6],
    // Mall Plaza Drive north & south sidewalks
    [16, 86.4], [42, 86.8], [98, 90.5], [122, 90.5], [146, 90.5], [168, 90.5], [214, 90.5], [232, 90.5],
    [16, 111.8], [42, 111.8], [94, 113.2], [118, 113.2], [144, 113.2], [166, 113.2], [214, 113.2], [232, 113.2],
    // Bayside Commercial Way north & south sidewalks
    [18, 180.5], [38, 180.5], [90, 180.5], [116, 180.5], [144, 180.5], [166, 180.5], [214, 180.5], [232, 180.5],
    [18, 203.5], [38, 203.5], [88, 203.5], [114, 203.5], [142, 203.5], [166, 203.5], [214, 203.5], [232, 203.5],
    // Harborview East St west & east sidewalks
    [176.8, 52], [176.8, 72], [176.8, 130], [176.8, 162], [176.8, 218],
    [199.2, 52], [199.2, 72], [199.2, 130], [199.2, 162], [199.2, 218],
    // Grand Central Blvd east sidewalk (Canalfront Promenade)
    [-1.2, 46], [-1.2, 72], [-1.2, 128], [-1.2, 160], [-1.2, 218],
    // Midtown Promenade both flanks
    [diagWestX(56, 11.4), 56], [diagEastX(56, 11.4), 56],
    [diagWestX(146, 11.4), 146], [diagEastX(146, 11.4), 146],
    [46.8, 220], [69.2, 220],
  ];
  boulevardLamps.forEach(([x, z]) => addProp('streetlamp', x, z));
}

// ============================================================================
// COLLISION-FREE & INTEGRITY SELF-CHECKS
// ============================================================================

function distPointToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

function distPointToPolyline(px, pz, pts, closed = false) {
  let best = Infinity;
  const n = pts.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const d = distPointToSeg(px, pz, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function sampleBuildingPerimeter(b) {
  const samples = [];
  if (b.polygon && b.polygon.length >= 3) {
    const poly = b.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const c = poly[(i + 1) % poly.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const steps = Math.max(1, Math.ceil(len / 1.0));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        samples.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]);
      }
    }
    return samples;
  }
  if (b.radius) {
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      samples.push([b.x + Math.cos(a) * b.radius, b.z + Math.sin(a) * b.radius]);
    }
    return samples;
  }
  const hw = b.w / 2;
  const hd = b.d / 2;
  const cos = Math.cos(b.angle || 0);
  const sin = Math.sin(b.angle || 0);
  const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => [
    b.x + lx * cos - lz * sin,
    b.z + lx * sin + lz * cos,
  ]);
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const c = corners[(i + 1) % 4];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / 1.0));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      samples.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]);
    }
  }
  return samples;
}

const errors = [];
let minRoadMargin = Infinity;
let minRiverMargin = Infinity;
let minRepairClearance = Infinity;

// 1. Verify ZERO solid buildings overlap any road (road.width/2 + 2.2m) or river (riverWidth/2 + 2m)
for (const b of buildings) {
  if (b.kind === 'gas_canopy' || b.driveThrough) continue;
  const pts = sampleBuildingPerimeter(b);

  for (const road of skeleton.roads) {
    const req = road.width / 2 + 2.2;
    for (const [px, pz] of pts) {
      const d = distPointToPolyline(px, pz, road.points, Boolean(road.closed));
      const margin = d - req;
      if (margin < minRoadMargin) minRoadMargin = margin;
      if (d < req) {
        errors.push(`ROAD OVERLAP: building "${b.id}" point (${r2(px)}, ${r2(pz)}) is ${r2(d)}m from road "${road.id}" (need >= ${r2(req)}m)`);
        break;
      }
    }
  }

  const riverReq = skeleton.riverWidth / 2 + 2.0;
  for (const [px, pz] of pts) {
    const d = distPointToPolyline(px, pz, skeleton.riverCenterline, false);
    const margin = d - riverReq;
    if (margin < minRiverMargin) minRiverMargin = margin;
    if (d < riverReq) {
      errors.push(`RIVER OVERLAP: building "${b.id}" point (${r2(px)}, ${r2(pz)}) is ${r2(d)}m from river (need >= ${r2(riverReq)}m)`);
      break;
    }
  }
}

// 2. Verify 15m clear bay around repair_mall (125, 147)
const repairMall = skeleton.repairStations.find((r) => r.id === 'repair_mall');
if (!repairMall) {
  errors.push('Missing repair_mall in skeleton.json');
} else {
  const rx = repairMall.x;
  const rz = repairMall.z;
  for (const s of parkingStalls) {
    const d = Math.hypot(s.x - rx, s.z - rz);
    if (d < minRepairClearance) minRepairClearance = d;
    if (d < 15.0) {
      errors.push(`REPAIR CLEARANCE VIOLATION: stall at (${s.x}, ${s.z}) is ${r2(d)}m from repair_mall (need >= 15m)`);
    }
  }
  for (const g of greenery) {
    const d = Math.hypot(g.x - rx, g.z - rz);
    if (d < minRepairClearance) minRepairClearance = d;
    if (d < 15.0) {
      errors.push(`REPAIR CLEARANCE VIOLATION: greenery "${g.kind}" at (${g.x}, ${g.z}) is ${r2(d)}m from repair_mall (need >= 15m)`);
    }
  }
  for (const p of props) {
    const d = Math.hypot(p.x - rx, p.z - rz);
    if (d < minRepairClearance) minRepairClearance = d;
    if (d < 15.0) {
      errors.push(`REPAIR CLEARANCE VIOLATION: prop "${p.kind}" at (${p.x}, ${p.z}) is ${r2(d)}m from repair_mall (need >= 15m)`);
    }
  }
}

// 3. Verify all 9 Commercial parcels have surfaces
const parcelIds = skeleton.parcels.commercial.map((p) => p.id);
for (const pid of parcelIds) {
  const prefix = pid.split('_').slice(0, 2).join('_'); // com_p1 .. com_p9
  const count = surfaces.filter((s) => s.id.startsWith(prefix)).length;
  if (count === 0) {
    errors.push(`PARCEL COVERAGE MISSING: no surfaces found for ${pid} (prefix ${prefix})`);
  }
}

// 4. Verify schema enums
const VALID_SURFACES = new Set(['lawn', 'concrete_plaza', 'asphalt_lot', 'driveway', 'patio', 'walkway', 'pool_water', 'flowerbed', 'gravel', 'court', 'dock_apron']);
const VALID_BUILDINGS = new Set(['house_l', 'house_villa', 'house_cottage', 'townhouse', 'garage', 'shed', 'skyscraper', 'office_stepped', 'police_hq', 'hotel', 'bank', 'mall', 'diner', 'gas_canopy', 'shop', 'warehouse_bay', 'silo', 'crane_cab', 'parking_deck']);
const VALID_ROOFS = new Set(['green_shingle', 'terracotta', 'flat_gravel', 'stepped_glass', 'glass_atrium', 'corrugated', 'helipad', 'canopy', 'gable', 'hip']);
const VALID_ROOFTOP = new Set(['chimney', 'ac_unit', 'skylight', 'helipad', 'antenna', 'billboard', 'solar', 'vent']);
const VALID_HEDGES = new Set(['hedge', 'picket_fence', 'chainlink', 'brick_wall', 'seawall', 'curb_planter']);
const VALID_GREENERY = new Set(['leafy_tree', 'palm_tree', 'bush', 'bush_cluster', 'flower_bush', 'cypress']);
const VALID_PROPS = new Set(['streetlamp', 'traffic_light', 'fire_hydrant', 'mailbox', 'bench', 'trash_bin', 'newspaper_box', 'umbrella_table', 'cart_corral', 'gas_pump', 'gantry_crane', 'shipping_container', 'cargo_crate', 'barrel_cluster', 'bollard', 'moored_boat', 'semi_trailer', 'fountain', 'flagpole', 'highway_gantry', 'stop_sign', 'playground', 'gazebo', 'solar_pole', 'dumpster', 'forklift']);

for (const s of surfaces) if (!VALID_SURFACES.has(s.kind)) errors.push(`Invalid surface kind: ${s.kind}`);
for (const b of buildings) {
  if (!VALID_BUILDINGS.has(b.kind)) errors.push(`Invalid building kind: ${b.kind}`);
  if (!VALID_ROOFS.has(b.roofStyle)) errors.push(`Invalid roofStyle: ${b.roofStyle}`);
  for (const rd of b.rooftopDetails || []) {
    if (!VALID_ROOFTOP.has(rd)) errors.push(`Invalid rooftopDetail: ${rd}`);
  }
}
for (const f of fencesAndHedges) if (!VALID_HEDGES.has(f.kind)) errors.push(`Invalid fence/hedge kind: ${f.kind}`);
for (const g of greenery) if (!VALID_GREENERY.has(g.kind)) errors.push(`Invalid greenery kind: ${g.kind}`);
for (const p of props) if (!VALID_PROPS.has(p.kind)) errors.push(`Invalid prop kind: ${p.kind}`);

if (errors.length > 0) {
  console.error('❌ Commercial Plan Validation FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

// ============================================================================
// Write commercial.json & Print Summary
// ============================================================================

const commercialPlan = {
  district: 'commercial',
  summary:
    'Sunlit coastal California commercial & midtown core anchored by the U-shaped Bayview Plaza Shopping Mall with central glass atrium dome and food-court fountain, a 64-stall landscaped Grand Parking Lot with open Auto Repair canopy, retro Sunset Chrome Diner & Coffee drive-thrus, Exotic Auto Showroom with canalfront promenade, Art-Deco Cinema & boutiques, Expressway Gas & Car Wash, and a neighborhood retail strip with gazebo mini-park.',
  surfaces,
  buildings,
  parkingStalls,
  fencesAndHedges,
  greenery,
  props,
};

fs.writeFileSync(outputPath, JSON.stringify(commercialPlan, null, 2) + '\n', 'utf8');

const occupiedStalls = parkingStalls.filter((s) => Boolean(s.parkedCarColor)).length;
const mallLotStalls = parkingStalls.filter((s) => s.x >= 74 && s.x <= 176 && s.z >= 114 && s.z <= 180);
const mallLotOccupied = mallLotStalls.filter((s) => Boolean(s.parkedCarColor)).length;
const solidBuildings = buildings.filter((b) => b.kind !== 'gas_canopy' && !b.driveThrough).length;
const canopyBuildings = buildings.length - solidBuildings;

const propCounts = {};
for (const p of props) propCounts[p.kind] = (propCounts[p.kind] || 0) + 1;

console.log('✅ Bayview City — Commercial / Midtown Plan generated successfully!');
console.log(`   Output: ${outputPath}`);
console.log(`   Parcels covered: ${parcelIds.length} / ${parcelIds.length}`);
console.log(`   Surfaces: ${surfaces.length}`);
console.log(`   Buildings: ${buildings.length} (${solidBuildings} solid, ${canopyBuildings} drive-through canopies)`);
console.log(`   Parking Stalls: ${parkingStalls.length} total (${occupiedStalls} occupied) | Mall Grand Lot: ${mallLotStalls.length} stalls (${mallLotOccupied} occupied)`);
console.log(`   Fences & Hedges: ${fencesAndHedges.length}`);
console.log(`   Greenery: ${greenery.length}`);
console.log(`   Props: ${props.length}`);
console.log('   Prop breakdown:', JSON.stringify(propCounts));
console.log(`   Collision self-check PASSED:`);
console.log(`     - Min solid-building clearance margin above (road.width/2 + 2.2m): +${r2(minRoadMargin)}m`);
console.log(`     - Min solid-building clearance margin above (riverWidth/2 + 2.0m): +${r2(minRiverMargin)}m`);
console.log(`     - Min clearance around repair_mall (125, 147): ${r2(minRepairClearance)}m (requirement >= 15m)`);
