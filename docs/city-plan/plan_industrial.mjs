import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const skeletonPath = path.join(__dirname, 'skeleton.json');
const outputPath = path.join(__dirname, 'industrial.json');
const skeleton = JSON.parse(fs.readFileSync(skeletonPath, 'utf8'));

// Deterministic PRNG (Mulberry32) for reproducible micro-details
function createRng(seed = 42069) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = createRng(20261224);

const round2 = (n) => Number(n.toFixed(2));
const round3 = (n) => Number(n.toFixed(3));

// ============================================================================
// Geometry helpers
// ============================================================================
function distPointToSegment(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq === 0) return Math.hypot(px - ax, pz - az);
  let t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return Math.hypot(px - cx, pz - cz);
}

function distPointToPolyline(px, pz, pts, closed = false) {
  let minD = Infinity;
  const n = pts.length;
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const d = distPointToSegment(px, pz, a[0], a[1], b[0], b[1]);
    if (d < minD) minD = d;
  }
  return minD;
}

function closestRoadDistance(px, pz, excludeIds = new Set()) {
  let best = { dist: Infinity, margin: Infinity, roadId: null, roadWidth: 0 };
  for (const r of skeleton.roads) {
    if (excludeIds.has(r.id)) continue;
    const d = distPointToPolyline(px, pz, r.points, Boolean(r.closed));
    const margin = d - r.width / 2;
    if (margin < best.margin) {
      best = { dist: d, margin, roadId: r.id, roadWidth: r.width };
    }
  }
  return best;
}

function distToRiver(px, pz) {
  return distPointToPolyline(px, pz, skeleton.riverCenterline, false);
}

function offsetPolyline(pts, offset) {
  // Positive offset pushes to the right-hand normal (+dz, -dx) in (x, z)
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    const dx = next[0] - prev[0];
    const dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    // Right-hand normal (for river going W->E then N->S, right-hand side is South/West = Industrial Port bank!)
    const nx = -dz / len;
    const nz = dx / len;
    out.push([round2(pts[i][0] + nx * offset), round2(pts[i][1] + nz * offset)]);
  }
  return out;
}

// Interpolate x along a segment for a given z
function lerpXAtZ(a, b, z) {
  const t = (z - a[1]) / (b[1] - a[1]);
  return a[0] + t * (b[0] - a[0]);
}

// ============================================================================
// Master output collections
// ============================================================================
const surfaces = [];
const buildings = [];
const parkingStalls = [];
const fencesAndHedges = [];
const greenery = [];
const props = [];

let surfSeq = 1;
let bldSeq = 1;

function addRectSurface(idPrefix, kind, x, z, w, d, color, angle = 0) {
  surfaces.push({
    id: `${idPrefix}_${surfSeq++}`,
    kind,
    x: round2(x),
    z: round2(z),
    w: round2(w),
    d: round2(d),
    angle: round3(angle),
    color,
  });
}

function addPolySurface(idPrefix, kind, points, color) {
  const cleanPts = points.map(([px, pz]) => [round2(px), round2(pz)]);
  let cx = 0;
  let cz = 0;
  for (const [px, pz] of cleanPts) {
    cx += px;
    cz += pz;
  }
  cx /= cleanPts.length;
  cz /= cleanPts.length;
  surfaces.push({
    id: `${idPrefix}_${surfSeq++}`,
    kind,
    x: round2(cx),
    z: round2(cz),
    points: cleanPts,
    color,
  });
}

function addHazardZone(idPrefix, x, z, w, d, angle = 0) {
  // Base safety yellow pad + dark charcoal hazard core strip
  addRectSurface(`${idPrefix}_yellow`, 'concrete_plaza', x, z, w, d, '#eab308', angle);
  addRectSurface(`${idPrefix}_stripe`, 'asphalt_lot', x, z, Math.max(1.2, w - 1.4), Math.max(1.2, d - 1.4), '#27272a', angle);
  addRectSurface(`${idPrefix}_inner`, 'concrete_plaza', x, z, Math.max(0.8, w - 2.6), Math.max(0.8, d - 2.6), '#eab308', angle);
}

function addBuilding(spec) {
  const b = {
    id: spec.id || `ind_bld_${bldSeq++}`,
    ...(spec.name ? { name: spec.name } : {}),
    kind: spec.kind,
    x: round2(spec.x),
    z: round2(spec.z),
    ...(spec.w != null ? { w: round2(spec.w) } : {}),
    ...(spec.d != null ? { d: round2(spec.d) } : {}),
    ...(spec.radius != null ? { radius: round2(spec.radius) } : {}),
    ...(spec.polygon ? { polygon: spec.polygon.map(([px, pz]) => [round2(px), round2(pz)]) } : {}),
    angle: round3(spec.angle || 0),
    floors: spec.floors || 1,
    color: spec.color,
    roofStyle: spec.roofStyle || 'flat_gravel',
    roofColor: spec.roofColor || '#64748b',
    ...(spec.awnings ? { awnings: spec.awnings } : {}),
    ...(spec.rooftopDetails ? { rooftopDetails: spec.rooftopDetails } : {}),
    driveThrough: Boolean(spec.driveThrough),
  };
  buildings.push(b);
}

function addFence(kind, width, points) {
  fencesAndHedges.push({
    kind,
    width: round2(width),
    points: points.map(([px, pz]) => [round2(px), round2(pz)]),
  });
}

function addProp(kind, x, z, w, d, angle = 0, color = '#475569', opts = {}) {
  props.push({
    kind,
    x: round2(x),
    z: round2(z),
    w: round2(w),
    d: round2(d),
    angle: round3(angle),
    color,
    ...(opts.label ? { label: opts.label } : {}),
    destructible: opts.destructible !== undefined ? opts.destructible : true,
  });
}

function addGreenery(kind, x, z, radius, color) {
  greenery.push({
    kind,
    x: round2(x),
    z: round2(z),
    radius: round2(radius),
    color,
  });
}

function addParkingStall(x, z, w, d, angle = 0, parkedCarColor = undefined) {
  const stall = {
    x: round2(x),
    z: round2(z),
    w: round2(w),
    d: round2(d),
    angle: round3(angle),
  };
  if (parkedCarColor) stall.parkedCarColor = parkedCarColor;
  parkingStalls.push(stall);
}

// Container color palette (vibrant maritime cargo lines)
const CONTAINER_COLORS = ['#dc2626', '#1d4ed8', '#0f766e', '#ea580c', '#ca8a04', '#15803d', '#4338ca', '#b91c1c', '#0369a1'];
let containerColorIdx = 0;
function nextContainerColor() {
  return CONTAINER_COLORS[containerColorIdx++ % CONTAINER_COLORS.length];
}

// ============================================================================
// 1. HARBOR CANAL SEAWALLS & WATERFRONT PROMENADES
// ============================================================================
const riverPts = skeleton.riverCenterline;
// Note: Right-hand normal of riverPts (W->E then N->S) points South/West (Industrial side).
// Left-hand normal points North/East (Suburbs / Commercial side).
const westBankInner = offsetPolyline(riverPts, 14.2);
const westBankOuter = offsetPolyline(riverPts, 19.0);
const eastBankInner = offsetPolyline(riverPts, -14.2);
const eastBankOuter = offsetPolyline(riverPts, -17.8);

function buildPromenadeStrip(innerPts, outerPts, startIdx, endIdx, idPrefix, color = '#94a3b8') {
  const poly = [];
  for (let i = startIdx; i <= endIdx; i++) poly.push(innerPts[i]);
  for (let i = endIdx; i >= startIdx; i--) poly.push(outerPts[i]);
  addPolySurface(idPrefix, 'dock_apron', poly, color);
  const wallPts = [];
  for (let i = startIdx; i <= endIdx; i++) wallPts.push(innerPts[i]);
  addFence('seawall', 1.6, wallPts);
}

// West/South Industrial Bank seawalls & promenades (clipped cleanly around bridges & highway):
// Segment A: West Highway (idx 5, x=-239) to West Harbor Bridge (idx 13, x=-150)
buildPromenadeStrip(westBankInner, westBankOuter, 5, 13, 'seawall_west_north', '#8d969e');
// Segment B: West Harbor Bridge (idx 16, x=-120) to Central Arch Bridge (idx 22, x=-69)
buildPromenadeStrip(westBankInner, westBankOuter, 16, 22, 'seawall_mid_bend', '#94a3b8');
// Segment C: Central Arch Bridge (idx 26, z=114) to South Viaduct (idx 36, z=237)
buildPromenadeStrip(westBankInner, westBankOuter, 26, 36, 'seawall_quay_west', '#9ca3af');

// East/North Canal Bank seawall promenades (clean concrete embankments along opposite bank)
// Segment D: Central Arch Bridge (idx 26, z=114) to South Viaduct (idx 36, z=237)
buildPromenadeStrip(eastBankInner, eastBankOuter, 26, 36, 'seawall_canal_east', '#9ca3af');
// Segment E: West Bridge (idx 16) to Central Bridge (idx 22)
buildPromenadeStrip(eastBankInner, eastBankOuter, 16, 22, 'seawall_bend_east', '#94a3b8');

// Waterfront mooring bollards & coastal streetlamps along West/North seawall (Segment A & B)
for (const idx of [6, 8, 10, 12, 17, 19, 21]) {
  const pt = offsetPolyline(riverPts, 15.8)[idx];
  if (closestRoadDistance(pt[0], pt[1]).margin > 2.5) {
    addProp('bollard', pt[0], pt[1], 0.9, 0.9, 0, '#f59e0b', { destructible: true });
  }
}
for (const idx of [7, 11, 18, 20]) {
  const pt = offsetPolyline(riverPts, 17.5)[idx];
  if (closestRoadDistance(pt[0], pt[1]).margin > 3.0) {
    addProp('streetlamp', pt[0], pt[1], 1.0, 1.0, 0, '#cbd5e1', { destructible: true });
  }
}

// ============================================================================
// 2. PARCEL 1: port_p1_nw_refinery (West Fuel Refinery & Silos)
//    Bounds: x[-236, -206], z[56, 112] + waterfront buffer up to z=42 + east pipe yard to x=-188
// ============================================================================
// Wall-to-wall refinery base surfaces (covering west shoulder to east service lane & riverfront)
addPolySurface(
  'p1_refinery_base',
  'concrete_plaza',
  [
    [-241, 43],
    [-187, 47],
    [-187, 103],
    [-196, 113],
    [-241, 113],
  ],
  '#8b9196',
);
// Gravel industrial containment ground under the northern & middle tank farms
addRectSurface('p1_gravel_north', 'gravel', -221, 67, 29, 19, '#7c786e');
addRectSurface('p1_gravel_mid', 'gravel', -221, 86.5, 29, 17, '#757168');
// Asphalt tanker service corridor between Refinery and North Pier Container Yard
addRectSurface('p1_east_service_lane', 'asphalt_lot', -196.5, 81, 15, 62, '#474c54');
// Tanker loading bay & painted hazard transfer pad at south gate
addRectSurface('p1_south_apron', 'asphalt_lot', -218, 105, 36, 14, '#3f444d');
addHazardZone('p1_fuel_hazard', -212, 104, 10, 5.5, 0);
// Elevated concrete pipe-rack walkways connecting silos to control house & waterfront pump dock
addRectSurface('p1_pipe_rack_ns', 'walkway', -204.5, 76, 2.6, 56, '#cbd5e1');
addRectSurface('p1_pipe_rack_ew1', 'walkway', -220, 76.5, 28, 2.0, '#cbd5e1');
addRectSurface('p1_pipe_rack_ew2', 'walkway', -220, 96.5, 28, 2.0, '#cbd5e1');

// Circular Fuel Storage Silos (using radius!)
addBuilding({
  id: 'refinery_silo_nw',
  name: 'Crude Tank A1',
  kind: 'silo',
  x: -228,
  z: 67,
  radius: 6.2,
  floors: 3,
  color: '#dce2e8',
  roofStyle: 'flat_gravel',
  roofColor: '#94a3b8',
  rooftopDetails: ['vent', 'antenna'],
});
addBuilding({
  id: 'refinery_silo_ne',
  name: 'Crude Tank A2',
  kind: 'silo',
  x: -214,
  z: 67,
  radius: 6.2,
  floors: 3,
  color: '#d1d8df',
  roofStyle: 'flat_gravel',
  roofColor: '#94a3b8',
  rooftopDetails: ['vent'],
});
addBuilding({
  id: 'refinery_silo_m1',
  name: 'Diesel Silo B1',
  kind: 'silo',
  x: -229.5,
  z: 86,
  radius: 4.5,
  floors: 3,
  color: '#b8c4ce',
  roofStyle: 'flat_gravel',
  roofColor: '#64748b',
  rooftopDetails: ['vent'],
});
addBuilding({
  id: 'refinery_silo_m2',
  name: 'Jet Fuel Silo B2',
  kind: 'silo',
  x: -219.5,
  z: 86,
  radius: 4.5,
  floors: 3,
  color: '#e2ddd2',
  roofStyle: 'flat_gravel',
  roofColor: '#94a3b8',
  rooftopDetails: ['vent'],
});
addBuilding({
  id: 'refinery_silo_m3',
  name: 'Reserve Tank B3',
  kind: 'silo',
  x: -210.5,
  z: 88,
  radius: 3.6,
  floors: 2,
  color: '#ea580c',
  roofStyle: 'flat_gravel',
  roofColor: '#9a3412',
  rooftopDetails: ['vent'],
});
// Waterfront Intake Pump Silo (north-east corner of refinery)
addBuilding({
  id: 'refinery_silo_pump',
  name: 'Marine Pump Silo',
  kind: 'silo',
  x: -197,
  z: 58,
  radius: 4.2,
  floors: 2,
  color: '#cbd5e1',
  roofStyle: 'flat_gravel',
  roofColor: '#64748b',
  rooftopDetails: ['vent', 'antenna'],
});

// Refinery Transfer Control Building
addBuilding({
  id: 'refinery_control_hq',
  name: 'Refinery Transfer Control',
  kind: 'warehouse_bay',
  x: -227,
  z: 104,
  w: 13.5,
  d: 8.5,
  floors: 2,
  color: '#64748b',
  roofStyle: 'flat_gravel',
  roofColor: '#475569',
  awnings: [{ side: 'S', color: '#ea580c', stripeColor: '#f8fafc' }],
  rooftopDetails: ['ac_unit', 'vent', 'antenna'],
});

// Concrete Containment Bund Walls (brick_wall) around both silo basins
addFence('brick_wall', 1.1, [
  [-236, 57],
  [-206, 57],
  [-206, 75.5],
  [-217, 75.5],
]);
addFence('brick_wall', 1.1, [
  [-223, 75.5],
  [-236, 75.5],
  [-236, 57],
]);
addFence('brick_wall', 1.1, [
  [-236, 78],
  [-206, 78],
  [-206, 95],
  [-216, 95],
]);
addFence('brick_wall', 1.1, [
  [-224, 95],
  [-236, 95],
  [-236, 78],
]);

// Perimeter chainlink fence around Refinery with open south drivable gate
addFence('chainlink', 0.6, [
  [-239, 46],
  [-239, 112],
  [-220, 112],
]);
addFence('chainlink', 0.6, [
  [-204, 112],
  [-198, 112],
  [-189, 100],
  [-189, 50],
]);

// Refinery parking stalls, barrels, bollards, lamps, hydrant, dumpster
addParkingStall(-194, 74, 3.0, 5.8, Math.PI / 2, '#f59e0b');
addParkingStall(-194, 80, 3.0, 5.8, Math.PI / 2, '#ffffff');
addParkingStall(-194, 86, 3.0, 5.8, Math.PI / 2);
addProp('barrel_cluster', -234, 99, 2.8, 2.4, 0.2, '#dc2626');
addProp('barrel_cluster', -208, 99, 2.8, 2.4, 0, '#eab308');
addProp('barrel_cluster', -201, 69, 2.6, 2.6, 0.4, '#2563eb');
addProp('dumpster', -236, 108, 3.2, 1.8, 0, '#15803d');
addProp('fire_hydrant', -219, 111, 0.9, 0.9, 0, '#dc2626');
addProp('bollard', -219, 109.5, 0.8, 0.8, 0, '#eab308');
addProp('bollard', -205, 109.5, 0.8, 0.8, 0, '#eab308');
addProp('bollard', -217, 100.5, 0.8, 0.8, 0, '#eab308');
addProp('bollard', -207, 100.5, 0.8, 0.8, 0, '#eab308');
addProp('streetlamp', -237, 54, 1.0, 1.0, 0, '#cbd5e1');
addProp('streetlamp', -237, 94, 1.0, 1.0, 0, '#cbd5e1');
addProp('streetlamp', -202, 54, 1.0, 1.0, 0, '#cbd5e1');
addProp('streetlamp', -202, 109, 1.0, 1.0, 0, '#cbd5e1');
addProp('cargo_crate', -201, 98, 2.4, 2.4, 0.1, '#b45309');
addProp('cargo_crate', -198, 98, 2.4, 2.4, -0.05, '#92400e');

// ============================================================================
// 3. PARCEL 2: port_p2_north_containers (North Pier Container Yard)
//    + Central Port Staging Triangle (between port_north_dock, port_quay_road & warehouse)
// ============================================================================
// North Pier polygon (strictly north-west of port_north_dock, west of bridge_west, south of river)
addPolySurface(
  'p2_north_pier_apron',
  'dock_apron',
  [
    [-189, 48],
    [-152, 52],
    [-151, 76],
    [-189, 105],
  ],
  '#8c959f',
);
// Drivable shortcut alley pavement weaving through North Pier containers
addRectSurface('p2_shortcut_alley_ew', 'asphalt_lot', -171, 74, 34, 6.2, '#474c54');
addRectSurface('p2_shortcut_alley_ns', 'asphalt_lot', -168, 72, 6.2, 34, '#474c54');

// Security Guard Shack at North Pier Entrance (well clear of port_north_dock)
addBuilding({
  id: 'p2_guard_shack',
  name: 'North Pier Gatehouse',
  kind: 'shed',
  x: -183,
  z: 94,
  w: 5.8,
  d: 4.8,
  floors: 1,
  color: '#cbd5e1',
  roofStyle: 'flat_gravel',
  roofColor: '#475569',
  rooftopDetails: ['ac_unit', 'antenna'],
});

// Tightly organized container rows in North Pier (leaving 6m drivable shortcut alley at z=74 and x=-168!)
const p2Containers = [
  // North-West block (z = 56..68, x = -184..-173)
  [-179, 57.5, 11.5, 2.6, 0],
  [-179, 60.8, 11.5, 2.6, 0],
  [-179, 64.1, 11.5, 2.6, 0],
  [-179, 67.4, 11.5, 2.6, 0],
  // North-East block (z = 57..68, x = -163..-153)
  [-158.5, 58.5, 11.0, 2.6, 0],
  [-158.5, 61.8, 11.0, 2.6, 0],
  [-158.5, 65.1, 11.0, 2.6, 0],
  [-158.5, 68.4, 11.0, 2.6, 0],
  // South-West block (z = 80..88, x = -183..-173)
  [-178.5, 81.0, 11.0, 2.6, 0],
  [-178.5, 84.3, 11.0, 2.6, 0],
  [-178.5, 87.6, 11.0, 2.6, 0],
  // Diagonal flank container parallel to port_north_dock (angle ≈ -0.666)
  [-161.5, 81.0, 10.5, 2.6, -0.666],
];
for (const [cx, cz, cw, cd, ang] of p2Containers) {
  addProp('shipping_container', cx, cz, cw, cd, ang, nextContainerColor(), { destructible: false });
}

// Micro-details in North Pier Container Yard
addProp('forklift', -168, 69, 3.0, 1.6, 0.4, '#f59e0b');
addProp('cargo_crate', -185, 79, 2.2, 2.2, 0.1, '#b45309');
addProp('cargo_crate', -185, 82, 2.2, 2.2, -0.1, '#92400e');
addProp('cargo_crate', -155, 76, 2.2, 2.2, 0.2, '#d97706');
addProp('barrel_cluster', -185, 89, 2.4, 2.4, 0, '#dc2626');
addProp('dumpster', -186, 53, 3.0, 1.8, 0, '#15803d');
addProp('bollard', -179.5, 95.5, 0.8, 0.8, 0, '#eab308');
addProp('bollard', -174.5, 91.5, 0.8, 0.8, 0, '#eab308');
addProp('streetlamp', -186, 65, 1.0, 1.0, 0, '#cbd5e1');
addProp('streetlamp', -153, 64, 1.0, 1.0, 0, '#cbd5e1');
addProp('streetlamp', -179, 91, 1.0, 1.0, 0, '#cbd5e1');
addFence('chainlink', 0.6, [
  [-188, 51],
  [-152, 54],
  [-152, 76.5],
]);

// --- Central Port Staging Triangle (fills space between port_north_dock, port_quay_road & warehouse north!) ---
addPolySurface(
  'p2_central_triangle_apron',
  'asphalt_lot',
  [
    [-184, 122],
    [-140, 88],
    [-106, 111],
    [-106, 122],
  ],
  '#4b525c',
);
addHazardZone('p2_triangle_hazard', -140, 112, 16, 4.5, 0);
// Neatly arranged staging containers in the triangle (leaving wide open shortcut through the middle!)
addProp('shipping_container', -154, 113, 11.0, 2.6, 0, nextContainerColor(), { destructible: false });
addProp('shipping_container', -154, 116.2, 11.0, 2.6, 0, nextContainerColor(), { destructible: false });
addProp('shipping_container', -126, 114, 11.0, 2.6, 0, nextContainerColor(), { destructible: false });
addProp('shipping_container', -126, 117.2, 11.0, 2.6, 0, nextContainerColor(), { destructible: false });
addProp('shipping_container', -140, 102, 10.5, 2.6, 0, nextContainerColor(), { destructible: false });
addProp('forklift', -140, 108, 3.0, 1.6, 1.57, '#eab308');
addProp('cargo_crate', -165, 116, 2.2, 2.2, 0.05, '#b45309');
addProp('cargo_crate', -162.5, 116, 2.2, 2.2, -0.05, '#92400e');
addProp('barrel_cluster', -115, 116, 2.4, 2.4, 0, '#ea580c');
addProp('streetlamp', -140, 94, 1.0, 1.0, 0, '#cbd5e1');
addProp('streetlamp', -113, 110, 1.0, 1.0, 0, '#cbd5e1');

// North Harbor Quay Strip (between port_quay_road [-140,78]->[-102,104] and canal bend!)
addPolySurface(
  'north_quay_promenade',
  'dock_apron',
  [
    [-133, 62],
    [-106, 68],
    [-82, 85],
    [-102, 95],
    [-135, 72],
  ],
  '#94a3b8',
);
addProp('cargo_crate', -116, 73, 2.2, 2.2, 0.5, '#b45309');
addProp('cargo_crate', -113, 75, 2.2, 2.2, 0.5, '#92400e');
addProp('barrel_cluster', -99, 82, 2.2, 2.2, 0.3, '#2563eb');

// ============================================================================
// 4. PARCELS 3 & 4: port_p3_warehouse_north & port_p4_warehouse_south
//    Drive-Through Cargo Warehouse straddling port_warehouse_tunnel (z = 158, w = 10)
// ============================================================================
// Full wall-to-wall concrete/asphalt plaza across BOTH warehouse parcels & aprons
addRectSurface('p34_warehouse_plaza', 'concrete_plaza', -147, 156.5, 82, 72, '#8b929a');
// Loading dock aprons on North (z=124.5) and South (z=189.5)
addRectSurface('p3_north_loading_apron', 'asphalt_lot', -147, 124.5, 76, 8, '#444a53');
addRectSurface('p4_south_loading_apron', 'asphalt_lot', -147, 189.5, 76, 6.5, '#444a53');
// Painted yellow/black hazard transfer zones at West & East tunnel portals + loading bays
addHazardZone('p34_portal_west_hazard', -182, 158, 7.5, 11.5, 0);
addHazardZone('p34_portal_east_hazard', -113, 158, 7.5, 11.5, 0);
addHazardZone('p3_dock_hazard_1', -160, 126.5, 11, 3.6, 0);
addHazardZone('p3_dock_hazard_2', -136, 126.5, 11, 3.6, 0);
addHazardZone('p4_dock_hazard_1', -148, 188.5, 14, 3.2, 0);

// North Corrugated Warehouse Bay (z ∈ [129, 150] -> 8.0m from tunnel z=158!)
addBuilding({
  id: 'warehouse_north_bay',
  name: 'Bayview Cargo Terminal North',
  kind: 'warehouse_bay',
  x: -148,
  z: 139.5,
  w: 56,
  d: 21,
  floors: 2,
  color: '#475569',
  roofStyle: 'corrugated',
  roofColor: '#64748b',
  awnings: [{ side: 'N', color: '#ea580c', stripeColor: '#f8fafc' }],
  rooftopDetails: ['skylight', 'skylight', 'skylight', 'vent', 'vent', 'ac_unit'],
});

// North-West Side Office Annex (facing port_west_ave, x ∈ [-185.5, -177] -> 10.5m from x=-196!)
addBuilding({
  id: 'warehouse_office_annex',
  name: 'Port Logistics Office',
  kind: 'office_stepped',
  x: -181.2,
  z: 137,
  w: 8.6,
  d: 14,
  floors: 2,
  color: '#94a3b8',
  roofStyle: 'flat_gravel',
  roofColor: '#475569',
  awnings: [{ side: 'W', color: '#0284c7', stripeColor: '#f8fafc' }],
  rooftopDetails: ['ac_unit', 'antenna', 'skylight'],
});

// South Corrugated Warehouse Bay (z ∈ [166, 186.5] -> 8.0m from tunnel z=158 & 13.5m from z=200!)
addBuilding({
  id: 'warehouse_south_bay',
  name: 'Bayview Cargo Terminal South',
  kind: 'warehouse_bay',
  x: -148,
  z: 176.25,
  w: 56,
  d: 20.5,
  floors: 2,
  color: '#475569',
  roofStyle: 'corrugated',
  roofColor: '#64748b',
  awnings: [{ side: 'S', color: '#ca8a04', stripeColor: '#1e293b' }],
  rooftopDetails: ['skylight', 'skylight', 'skylight', 'vent', 'vent', 'solar'],
});

// South-East Dispatch Annex (facing port_quay_road, x ∈ [-119, -110.5] -> 12.5m from x=-98!)
addBuilding({
  id: 'warehouse_dispatch_annex',
  name: 'Quay Dispatch Annex',
  kind: 'warehouse_bay',
  x: -114.8,
  z: 176.25,
  w: 8.4,
  d: 15,
  floors: 2,
  color: '#64748b',
  roofStyle: 'flat_gravel',
  roofColor: '#334155',
  awnings: [{ side: 'E', color: '#eab308', stripeColor: '#1e293b' }],
  rooftopDetails: ['vent', 'ac_unit'],
});

// Overhead Drive-Through Roof Bridge / Canopy spanning cleanly across port_warehouse_tunnel!
addBuilding({
  id: 'warehouse_drive_through_canopy',
  name: 'Drive-Through Freight Tunnel',
  kind: 'warehouse_bay',
  x: -148,
  z: 158,
  w: 54,
  d: 16.5,
  floors: 2,
  color: '#334155',
  roofStyle: 'canopy',
  roofColor: '#475569',
  rooftopDetails: ['skylight', 'skylight', 'vent', 'billboard'],
  driveThrough: true,
});

// Loading dock truck bays & office parking along warehouse aprons
for (const px of [-166, -158, -142, -134, -126]) {
  addParkingStall(px, 124.2, 3.6, 6.2, 0);
}
addParkingStall(-182, 124.5, 2.8, 5.4, 0, '#3b82f6');
addParkingStall(-178.5, 124.5, 2.8, 5.4, 0, '#e2e8f0');
addParkingStall(-175, 124.5, 2.8, 5.4, 0, '#ef4444');

// Warehouse apron micro-details: forklifts, stacked cargo crates, bollards, barrels, dumpsters, lamps
addProp('forklift', -114, 134, 3.0, 1.6, 1.4, '#f59e0b');
addProp('forklift', -182, 174, 3.0, 1.6, -0.3, '#eab308');
addProp('forklift', -124, 189, 3.0, 1.6, 3.1, '#f59e0b');

const warehouseCrates = [
  [-115, 143],
  [-112.5, 143],
  [-115, 145.6],
  [-112.5, 145.6],
  [-183, 168],
  [-180.4, 168],
  [-183, 170.6],
  [-170, 189],
  [-167.4, 189],
  [-136, 189],
  [-115, 126],
  [-112.5, 126],
];
for (let i = 0; i < warehouseCrates.length; i++) {
  const [cx, cz] = warehouseCrates[i];
  addProp('cargo_crate', cx, cz, 2.2, 2.2, (i % 3 - 1) * 0.08, i % 2 === 0 ? '#b45309' : '#92400e');
}

// Tunnel portal safety bollards (cleanly outside the 10m roadway: z=151.8 and z=164.2)
for (const bx of [-185, -177, -119, -110]) {
  addProp('bollard', bx, 151.8, 0.85, 0.85, 0, '#eab308');
  addProp('bollard', bx, 164.2, 0.85, 0.85, 0, '#eab308');
}
addProp('barrel_cluster', -114, 148.5, 2.5, 2.4, 0.2, '#dc2626');
addProp('barrel_cluster', -183, 183, 2.5, 2.4, 0, '#2563eb');
addProp('dumpster', -184, 147, 3.2, 1.8, Math.PI / 2, '#15803d');
addProp('dumpster', -112, 187.5, 3.2, 1.8, 0, '#0f766e');
addProp('fire_hydrant', -186, 150, 0.9, 0.9, 0, '#dc2626');
addProp('fire_hydrant', -109, 166, 0.9, 0.9, 0, '#dc2626');
for (const [lx, lz] of [
  [-185, 128.5],
  [-148, 122],
  [-109, 124],
  [-186, 189],
  [-148, 191],
  [-109, 189],
]) {
  addProp('streetlamp', lx, lz, 1.0, 1.0, 0, '#cbd5e1');
}
// Small landscaped office entry planter beside Port Logistics Office
addFence('curb_planter', 0.6, [
  [-186.2, 131],
  [-186.2, 143],
]);
addGreenery('bush', -186.4, 132.5, 1.0, '#4f8630');
addGreenery('bush', -186.4, 141.5, 1.0, '#4f8630');

// ============================================================================
// 5. PARCEL 5: port_p5_west_depot (West Freight & Crates Yard)
//    Bounds: x[-236, -206], z[132, 230] — chamfered cleanly along SW hw_ring curve!
// ============================================================================
// Compute SW curve points at radius 34.5 around (-206, 206) (hw_ring inner edge is radius 36!)
const swArcPts = [];
for (let i = 0; i <= 6; i++) {
  const a = Math.PI - (Math.PI / 2) * (i / 6); // PI (west) -> PI/2 (south)
  swArcPts.push([round2(-206 + Math.cos(a) * 34.5), round2(206 + Math.sin(a) * 34.5)]);
}
addPolySurface(
  'p5_depot_base',
  'asphalt_lot',
  [[-240, 130], [-204, 130], [-204, 240], ...swArcPts.slice().reverse()],
  '#434952',
);
// Concrete central drivable shortcut alley running N-S down x = -222.5 + E-W cross-lane at z = 158 (aligned with Warehouse Tunnel!)
addRectSurface('p5_shortcut_ns', 'concrete_plaza', -222.5, 174, 7.2, 74, '#7d8590');
addRectSurface('p5_shortcut_ew', 'concrete_plaza', -222, 158, 34, 7.5, '#7d8590');
addHazardZone('p5_gate_hazard', -207.5, 158, 5.5, 8.0, 0);
// Gravel silo pad in the curved SW pocket
addPolySurface(
  'p5_sw_gravel_pad',
  'gravel',
  [
    [-233, 206],
    [-206, 206],
    [-206, 235],
    [-218, 233],
    [-228, 224],
  ],
  '#7c786e',
);

// West Depot Office & Freight Shed (north-west corner)
addBuilding({
  id: 'p5_freight_office',
  name: 'West Yard Freight Office',
  kind: 'shed',
  x: -230.5,
  z: 136.5,
  w: 9.5,
  d: 6.2,
  floors: 1,
  color: '#64748b',
  roofStyle: 'corrugated',
  roofColor: '#475569',
  awnings: [{ side: 'E', color: '#dc2626', stripeColor: '#f8fafc' }],
  rooftopDetails: ['ac_unit', 'vent'],
});

// Compact Cement / Bulk Freight Silos in SW pocket (well inside SW highway curve r<=33.8!)
addBuilding({
  id: 'p5_bulk_silo_1',
  name: 'Bulk Freight Silo 1',
  kind: 'silo',
  x: -222,
  z: 217,
  radius: 4.2,
  floors: 2,
  color: '#cbd5e1',
  roofStyle: 'flat_gravel',
  roofColor: '#64748b',
  rooftopDetails: ['vent'],
});
addBuilding({
  id: 'p5_bulk_silo_2',
  name: 'Bulk Freight Silo 2',
  kind: 'silo',
  x: -212,
  z: 223,
  radius: 4.0,
  floors: 2,
  color: '#d6dce2',
  roofStyle: 'flat_gravel',
  roofColor: '#64748b',
  rooftopDetails: ['vent'],
});

// Container Maze (West column x=-231.5 and East column x=-213, leaving 6.5m shortcut alley at x=-222.5 and E-W tunnel crossing at z=158!)
const p5Containers = [
  // North-West stack (between office z=140 and cross-alley z=154)
  [-231.5, 146.5, 11.0, 2.6, Math.PI / 2],
  [-234.8, 146.5, 11.0, 2.6, Math.PI / 2],
  // North-East stack (z = 138..150)
  [-213.5, 141.0, 11.5, 2.6, Math.PI / 2],
  [-210.2, 141.0, 11.5, 2.6, Math.PI / 2],
  // Mid-West stack (south of cross-alley, z = 165..180)
  [-231.5, 172.0, 12.0, 2.6, Math.PI / 2],
  [-234.8, 172.0, 12.0, 2.6, Math.PI / 2],
  // Mid-East stack (z = 165..180)
  [-213.5, 172.0, 12.0, 2.6, Math.PI / 2],
  [-210.2, 172.0, 12.0, 2.6, Math.PI / 2],
  // South-West stack (z = 190..203)
  [-231.5, 196.0, 11.5, 2.6, Math.PI / 2],
  [-234.8, 196.0, 11.5, 2.6, Math.PI / 2],
  // South-East stack (z = 190..202)
  [-213.5, 195.5, 11.0, 2.6, Math.PI / 2],
  [-210.2, 195.5, 11.0, 2.6, Math.PI / 2],
];
for (const [cx, cz, cw, cd, ang] of p5Containers) {
  addProp('shipping_container', cx, cz, cw, cd, ang, nextContainerColor(), { destructible: false });
}

// Micro-details in West Freight Yard
addProp('forklift', -222.5, 146, 3.0, 1.6, 1.57, '#f59e0b');
addProp('forklift', -222.5, 184, 3.0, 1.6, -1.57, '#eab308');
for (const [cx, cz] of [
  [-216, 134],
  [-213.4, 134],
  [-234, 184],
  [-231.4, 184],
  [-233, 208],
  [-230.4, 208],
  [-211, 208],
  [-208.4, 208],
]) {
  addProp('cargo_crate', cx, cz, 2.2, 2.2, 0.06, '#b45309');
}
addProp('barrel_cluster', -223, 135, 2.4, 2.4, 0, '#dc2626');
addProp('barrel_cluster', -232, 214, 2.4, 2.4, 0.3, '#eab308');
addProp('barrel_cluster', -208, 214, 2.4, 2.4, 0, '#2563eb');
addProp('dumpster', -237, 152, 3.2, 1.8, Math.PI / 2, '#15803d');
addProp('dumpster', -207, 184, 3.2, 1.8, Math.PI / 2, '#0f766e');

// Chainlink yard fencing around West Freight Yard with wide OPEN drivable gates at z=158, z=185, and z=212!
addFence('chainlink', 0.6, [
  [-238.5, 131.5],
  [-205.5, 131.5],
  [-205.5, 152.5],
]);
addFence('chainlink', 0.6, [
  [-205.5, 163.5],
  [-205.5, 180.5],
]);
addFence('chainlink', 0.6, [
  [-205.5, 190.5],
  [-205.5, 205.5],
]);
addFence('chainlink', 0.6, [[-238.5, 131.5], [-238.5, 206], ...swArcPts.slice(1, 6)]);

for (const [bx, bz] of [
  [-205.5, 153],
  [-205.5, 163],
  [-205.5, 181],
  [-205.5, 190],
]) {
  addProp('bollard', bx, bz, 0.85, 0.85, 0, '#eab308');
}
for (const [lx, lz] of [
  [-237, 141],
  [-237, 174],
  [-235, 205],
  [-206, 148],
  [-206, 178],
  [-206, 203],
]) {
  addProp('streetlamp', lx, lz, 1.0, 1.0, 0, '#cbd5e1');
}

// ============================================================================
// 6. PARCEL 6: port_p6_gantry_quay (Harbor Gantry Crane Quay) + Moored Vessels
//    Wall-to-wall from port_quay_road east edge (-90..-104) to Harbor Canal west seawall (-60..-70)
// ============================================================================
const quayPoly = [
  [-92, 113],
  ...westBankInner.slice(26, 37), // smoothly hugs the west seawall from z=114 to z=237!
  [-104, 238],
  [-91, 200],
  [-91, 158],
];
addPolySurface('p6_gantry_quay_apron', 'dock_apron', quayPoly, '#9aa2ac');

// Dual steel dockside crane rails running N-S from z=120 to z=204
addRectSurface('p6_crane_rail_west', 'asphalt_lot', -80, 162, 1.2, 84, '#334155');
addRectSurface('p6_crane_rail_east', 'asphalt_lot', -66, 162, 1.2, 84, '#334155');

// Yellow/black hazard transfer zones directly under both Gantry Cranes!
addHazardZone('p6_crane1_hazard', -73, 144, 15, 11, 0);
addHazardZone('p6_crane2_hazard', -73, 176, 15, 11, 0);
// Clear E-W transfer lane aligned with Drive-Through Warehouse Tunnel (z=158)
addRectSurface('p6_tunnel_transfer_lane', 'asphalt_lot', -78, 158, 22, 9, '#4b5563');

// 2 Massive Yellow/Orange Gantry Cranes (legs on dockside rails x=-80..-66, booms extending EAST over the canal to x=-54!)
addProp('gantry_crane', -71, 144, 34, 11.5, 0, '#f59e0b', { label: 'CRANE 01', destructible: false });
addProp('gantry_crane', -71, 176, 34, 11.5, 0, '#ea580c', { label: 'CRANE 02', destructible: false });

// Harbor Master Crane Control Cab (north end of quay, clear of bridge_central & road)
addBuilding({
  id: 'p6_harbor_master_cab',
  name: 'Harbor Master Control',
  kind: 'crane_cab',
  x: -76,
  z: 122,
  w: 7.5,
  d: 6.0,
  floors: 2,
  color: '#f59e0b',
  roofStyle: 'flat_gravel',
  roofColor: '#334155',
  rooftopDetails: ['antenna', 'ac_unit'],
});

// South Pier Customs Shed (south of crane rails, clear of port_quay_road & river)
addBuilding({
  id: 'p6_south_customs_shed',
  name: 'South Quay Customs',
  kind: 'shed',
  x: -85,
  z: 221,
  w: 7.5,
  d: 6.0,
  floors: 1,
  color: '#64748b',
  roofStyle: 'corrugated',
  roofColor: '#475569',
  rooftopDetails: ['vent', 'ac_unit'],
});

// Transfer Shipping Container lanes along the quay (west of crane rails & south staging apron)
const p6Containers = [
  [-86.5, 130, 11.0, 2.6, Math.PI / 2],
  [-86.5, 144, 11.0, 2.6, Math.PI / 2],
  [-86.5, 174, 11.0, 2.6, Math.PI / 2],
  [-86.5, 188, 11.0, 2.6, Math.PI / 2],
  [-82, 203, 11.0, 2.6, 0],
  [-82, 206.4, 11.0, 2.6, 0],
  [-74, 195, 10.5, 2.6, Math.PI / 2],
];
for (const [cx, cz, cw, cd, ang] of p6Containers) {
  addProp('shipping_container', cx, cz, cw, cd, ang, nextContainerColor(), { destructible: false });
}

// Quay micro-details: cast-iron mooring bollards every ~10m along the seawall, forklifts, crates, floodlights, flagpole
for (let i = 26; i <= 36; i++) {
  const bPt = offsetPolyline(riverPts, 15.6)[i];
  addProp('bollard', bPt[0], bPt[1], 0.95, 0.95, 0, '#1e293b', { destructible: false });
}
addProp('flagpole', -68, 121, 1.2, 1.2, 0, '#e2e8f0', { destructible: false });
addProp('forklift', -76, 158, 3.0, 1.6, 0.1, '#f59e0b');
addProp('cargo_crate', -68, 128, 2.2, 2.2, 0, '#b45309');
addProp('cargo_crate', -68, 130.6, 2.2, 2.2, 0.1, '#92400e');
addProp('cargo_crate', -74, 214, 2.2, 2.2, 0, '#d97706');
addProp('cargo_crate', -71.5, 214, 2.2, 2.2, -0.05, '#b45309');
addProp('barrel_cluster', -84, 213, 2.4, 2.4, 0, '#dc2626');
addProp('barrel_cluster', -78, 229, 2.4, 2.4, 0.3, '#eab308');
addProp('dumpster', -88, 230, 3.0, 1.8, 0.3, '#15803d');
for (const [lx, lz] of [
  [-86, 118],
  [-64, 132],
  [-63, 160],
  [-64, 188],
  [-68, 216],
  [-92, 232],
]) {
  addProp('streetlamp', lx, lz, 1.0, 1.0, 0, '#cbd5e1');
}

// 3 MOORED VESSELS IN THE HARBOR CANAL (cleanly inside river, well clear of all 3 bridges!)
// 1) Massive Container Freighter moored directly under Gantry Cranes 01 & 02!
addProp('moored_boat', -51.2, 160, 40, 10.5, -1.56, '#b91c1c', {
  label: 'MV BAYVIEW TRADER',
  destructible: false,
});
// 2) Harbor Tugboat South (escorting south of the freighter, well north of Bayview South Viaduct)
addProp('moored_boat', -52.5, 204, 13.5, 5.8, -1.36, '#1d4ed8', {
  label: 'TUG TITAN',
  destructible: false,
});
// 3) Harbor Tugboat North (in the NW canal bend between West Harbor Bridge & Central Arch Bridge)
addProp('moored_boat', -93, 60, 13.5, 5.8, 0.61, '#eab308', {
  label: 'TUG HARBOR STAR',
  destructible: false,
});

// ============================================================================
// 7. PARCEL 7: port_p7_truck_lot (Harbor Truck Staging Lot)
//    Bounds: x[-194, -116], z[210, 238] — chamfered cleanly parallel to port_quay_road!
// ============================================================================
// East curb of lot follows port_quay_road ([-98, 200] -> [-116, 252]) offset 9m west
const quayWestAt208 = lerpXAtZ([-98, 200], [-116, 252], 208) - 9.0; // -109.77
const quayWestAt240 = lerpXAtZ([-98, 200], [-116, 252], 240) - 9.0; // -120.85

addPolySurface(
  'p7_truck_lot_base',
  'asphalt_lot',
  [
    [-204, 208],
    [quayWestAt208, 208],
    [quayWestAt240, 240],
    [-204, 240],
  ],
  '#3e444d',
);
// Crisp central drift / pass-through aisle stripe along z = 224 (11m wide, 100% obstacle-free!)
addRectSurface('p7_drift_aisle', 'concrete_plaza', -159, 224, 86, 10.5, '#525965');
// Weighbridge concrete scale deck + hazard edges near north entrance
addRectSurface('p7_weighbridge_deck', 'concrete_plaza', -147, 215.5, 15, 4.4, '#94a3b8');
addHazardZone('p7_weighbridge_hazard', -147, 215.5, 13.5, 3.6, 0);

// Weighbridge Booth (z=211.4 -> 9.7m from port_west_ave z=200!)
addBuilding({
  id: 'p7_weighbridge_booth',
  name: 'Port Weighbridge',
  kind: 'shed',
  x: -147,
  z: 211.6,
  w: 6.4,
  d: 3.6,
  floors: 1,
  color: '#cbd5e1',
  roofStyle: 'flat_gravel',
  roofColor: '#475569',
  rooftopDetails: ['ac_unit', 'antenna'],
});

// Compact Fleet Tire & Maintenance Garage (NE corner, clear of port_quay_road & port_west_ave)
addBuilding({
  id: 'p7_fleet_garage',
  name: 'Harbor Fleet Service Bay',
  kind: 'garage',
  x: -125,
  z: 214.5,
  w: 11.0,
  d: 7.2,
  floors: 1,
  color: '#64748b',
  roofStyle: 'corrugated',
  roofColor: '#475569',
  awnings: [{ side: 'S', color: '#eab308', stripeColor: '#1e293b' }],
  rooftopDetails: ['vent', 'ac_unit'],
});

// Wide Truck Parking Stalls & 6 Parked Semi-Trailers along the North & South edges (keeping central aisle wide open!)
const southTruckXs = [-192, -174, -156, -138];
const semiColors = ['#dc2626', '#2563eb', '#f8fafc', '#ea580c', '#0f766e', '#eab308'];
let semiIdx = 0;

for (const tx of southTruckXs) {
  addParkingStall(tx, 235.2, 14.5, 4.4, 0);
  addProp('semi_trailer', tx, 235.2, 13.2, 2.9, 0, semiColors[semiIdx++], { destructible: false });
}
// 2 more parked semi-trailers along the North-West edge
for (const tx of [-190, -172]) {
  addParkingStall(tx, 212.4, 14.5, 4.4, 0);
  addProp('semi_trailer', tx, 212.4, 13.2, 2.9, 0, semiColors[semiIdx++], { destructible: false });
}
// 2 empty truck staging stalls on the South-East & North-Mid for players to drift/park into!
addParkingStall(-127, 229, 4.4, 13.5, 0.33);
addParkingStall(-158, 212.4, 11.5, 4.2, 0);

// Service crew car parking stalls next to Weighbridge & Fleet Garage
addParkingStall(-137.5, 212.5, 2.8, 5.4, 0, '#3b82f6');
addParkingStall(-134.0, 212.5, 2.8, 5.4, 0, '#f59e0b');

// Yard floodlights, bollards, dumpsters, hydrant, barrel clusters & perimeter chainlink fence
for (const [lx, lz] of [
  [-201, 210],
  [-163, 209.5],
  [-115, 210],
  [-201, 238.5],
  [-164, 238.5],
  [-126, 238.5],
]) {
  addProp('streetlamp', lx, lz, 1.0, 1.0, 0, '#cbd5e1');
}
addProp('fire_hydrant', -132, 210, 0.9, 0.9, 0, '#dc2626');
addProp('dumpster', -117.5, 214, 3.2, 1.8, Math.PI / 2, '#15803d');
addProp('barrel_cluster', -118, 219, 2.4, 2.4, 0, '#ea580c');
addProp('bollard', -154.5, 215.5, 0.85, 0.85, 0, '#eab308');
addProp('bollard', -139.5, 215.5, 0.85, 0.85, 0, '#eab308');

// Chainlink fence along South highway boundary + partial North boundary with wide open entrances!
addFence('chainlink', 0.6, [
  [-203, 239.5],
  [quayWestAt240 - 1.5, 239.5],
]);
addFence('chainlink', 0.6, [
  [-203, 209],
  [-164, 209],
]);
addFence('chainlink', 0.6, [
  [-131, 209],
  [quayWestAt208 - 1.5, 209],
]);

// ============================================================================
// 8. PERIMETER HIGHWAY GANTRY SIGN ARCHES (4 Straight Stretches!)
// ============================================================================
// 1. North Highway (z = -252, between Grand Central Blvd x=-14 and Precinct North Ave x=96)
addProp('highway_gantry', 42, -252, 24.0, 3.6, Math.PI / 2, '#15803d', {
  label: 'DOWNTOWN / PORT',
  destructible: false,
});
// 2. West Highway (x = -252, between Maple Crescent z=-138 and Palm Terrace z=-48)
addProp('highway_gantry', -252, -92, 24.0, 3.6, 0, '#15803d', {
  label: 'SUBURBS / EXIT',
  destructible: false,
});
// 3. East Highway (x = 252, between Sunset Blvd z=22 and Mall Plaza Drive z=102)
addProp('highway_gantry', 252, 62, 24.0, 3.6, 0, '#15803d', {
  label: 'MIDTOWN MALL',
  destructible: false,
});
// 4. South Highway (z = 252, port approach west of Bayview South Viaduct)
addProp('highway_gantry', -162, 252, 24.0, 3.6, Math.PI / 2, '#15803d', {
  label: 'HARBOR VIADUCT',
  destructible: false,
});

// ============================================================================
// 9. OUTER PERIMETER HIGHWAY EMBANKMENT SURFACES, STREETLAMPS & LUSH LANDSCAPING
//    Covers the outer [-280, 280] rim cleanly outside hw_ring (excluding river crossings!)
// ============================================================================
// Green embankment strips along all 4 outer rims (outside hw_ring edge at ±262.5)
addRectSurface('rim_lawn_north', 'lawn', 0, -271.5, 560, 17, '#588c3e');
addRectSurface('rim_lawn_east', 'lawn', 271.5, 0, 17, 526, '#588c3e');
// West rim split cleanly north & south of the Harbor Canal river mouth (z ∈ [8, 42])
addRectSurface('rim_lawn_west_north', 'lawn', -271.5, -135, 17, 256, '#588c3e');
addRectSurface('rim_lawn_west_south', 'lawn', -271.5, 153, 17, 220, '#588c3e');
// South rim split cleanly west & east of the Harbor Canal river mouth (x ∈ [-82, -46])
addRectSurface('rim_lawn_south_west', 'lawn', -181, 271.5, 198, 17, '#588c3e');
addRectSurface('rim_lawn_south_east', 'lawn', 117, 271.5, 326, 17, '#588c3e');

// 4 Outer corner triangular lawn pockets (outside the 46m-radius rounded highway corners!)
function addCornerLawn(id, cx, cz, signX, signZ) {
  const pts = [[signX * 263, signZ * 263]];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const aStart = signX > 0 ? (signZ > 0 ? 0 : -Math.PI / 2) : signZ > 0 ? Math.PI / 2 : Math.PI;
    const aEnd = aStart + Math.PI / 2;
    const a = aStart + (aEnd - aStart) * t;
    pts.push([round2(cx + Math.cos(a) * 57), round2(cz + Math.sin(a) * 57)]);
  }
  addPolySurface(id, 'lawn', pts, '#52853a');
}
addCornerLawn('rim_corner_nw', -206, -206, -1, -1);
addCornerLawn('rim_corner_ne', 206, -206, 1, -1);
addCornerLawn('rim_corner_se', 206, 206, 1, 1);
addCornerLawn('rim_corner_sw', -206, 206, -1, 1);

// Highway Streetlamps along the outer shoulder (11.6m outside centerline) on all 4 stretches
function tryAddHighwayLamp(x, z) {
  const rd = closestRoadDistance(x, z);
  const rv = distToRiver(x, z);
  if (rd.margin >= 1.2 && rv >= skeleton.riverWidth / 2 + 2.5) {
    addProp('streetlamp', x, z, 1.1, 1.1, 0, '#cbd5e1', { destructible: true });
  }
}
for (let x = -196; x <= 196; x += 44) {
  tryAddHighwayLamp(x, -263.8);
  tryAddHighwayLamp(x, 263.8);
}
for (let z = -196; z <= 196; z += 44) {
  tryAddHighwayLamp(-263.8, z);
  tryAddHighwayLamp(263.8, z);
}

// Outer Coastal / Highway Rim Landscaping (leafy_tree, palm_tree, bush_cluster, cypress)
const TREE_COLORS = ['#3f7a2d', '#4f8630', '#3a6e28', '#568d38', '#44792f'];
const BUSH_COLORS = ['#4c8534', '#5c963d', '#3e732a', '#649e44'];

function tryAddRimGreenery(x, z, coastal = false) {
  if (Math.abs(x) > 277 || Math.abs(z) > 277) return;
  const rd = closestRoadDistance(x, z);
  if (rd.margin < 3.6) return; // Safely outside highway shoulder
  if (distToRiver(x, z) < skeleton.riverWidth / 2 + 4.0) return;

  const r = rng();
  if (r < 0.42) {
    const kind = coastal && rng() < 0.45 ? 'palm_tree' : 'leafy_tree';
    const radius = kind === 'palm_tree' ? 2.6 + rng() * 0.8 : 2.5 + rng() * 1.3;
    const color = TREE_COLORS[Math.floor(rng() * TREE_COLORS.length)];
    addGreenery(kind, x, z, radius, color);
  } else if (r < 0.78) {
    const radius = 1.6 + rng() * 1.1;
    const color = BUSH_COLORS[Math.floor(rng() * BUSH_COLORS.length)];
    addGreenery('bush_cluster', x, z, radius, color);
  } else {
    const kind = rng() < 0.5 ? 'cypress' : 'bush';
    addGreenery(kind, x, z, 1.4 + rng() * 0.6, BUSH_COLORS[Math.floor(rng() * BUSH_COLORS.length)]);
  }
}

// North outer embankment (z ∈ [-276, -267])
for (let x = -270; x <= 270; x += 13) {
  tryAddRimGreenery(x + (rng() - 0.5) * 4, -271.5 + (rng() - 0.5) * 4.5, false);
  if (rng() < 0.55) {
    tryAddRimGreenery(x + 5 + (rng() - 0.5) * 3, -275 + (rng() - 0.5) * 2.5, false);
  }
}
// South outer coastal embankment (z ∈ [267, 276])
for (let x = -270; x <= 270; x += 13) {
  tryAddRimGreenery(x + (rng() - 0.5) * 4, 271.5 + (rng() - 0.5) * 4.5, true);
  if (rng() < 0.55) {
    tryAddRimGreenery(x + 5 + (rng() - 0.5) * 3, 275 + (rng() - 0.5) * 2.5, true);
  }
}
// West outer embankment (x ∈ [-276, -267])
for (let z = -256; z <= 256; z += 13) {
  tryAddRimGreenery(-271.5 + (rng() - 0.5) * 4.5, z + (rng() - 0.5) * 4, z > 40);
  if (rng() < 0.5) {
    tryAddRimGreenery(-275 + (rng() - 0.5) * 2.5, z + 5 + (rng() - 0.5) * 3, z > 40);
  }
}
// East outer coastal embankment (x ∈ [267, 276])
for (let z = -256; z <= 256; z += 13) {
  tryAddRimGreenery(271.5 + (rng() - 0.5) * 4.5, z + (rng() - 0.5) * 4, z > 0);
  if (rng() < 0.5) {
    tryAddRimGreenery(275 + (rng() - 0.5) * 2.5, z + 5 + (rng() - 0.5) * 3, z > 0);
  }
}

// Lush groves in the 4 outer highway corner pockets
const cornerCenters = [
  [-261, -261, false],
  [261, -261, false],
  [261, 261, true],
  [-261, 261, true],
];
for (const [cx, cz, coastal] of cornerCenters) {
  for (let dx = -12; dx <= 12; dx += 8) {
    for (let dz = -12; dz <= 12; dz += 8) {
      tryAddRimGreenery(cx + dx + (rng() - 0.5) * 3, cz + dz + (rng() - 0.5) * 3, coastal);
    }
  }
}

// ============================================================================
// 10. COLLISION-FREE SELF-CHECK VERIFIER
// ============================================================================
function sampleBuildingPoints(b) {
  const pts = [];
  if (b.radius != null) {
    const steps = 24;
    for (let i = 0; i < steps; i++) {
      const a = (Math.PI * 2 * i) / steps;
      pts.push([b.x + Math.cos(a) * b.radius, b.z + Math.sin(a) * b.radius]);
    }
    pts.push([b.x, b.z]);
    return pts;
  }
  if (b.polygon && b.polygon.length >= 3) {
    const n = b.polygon.length;
    for (let i = 0; i < n; i++) {
      const a = b.polygon[i];
      const c = b.polygon[(i + 1) % n];
      const segLen = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const steps = Math.max(2, Math.ceil(segLen / 2));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        pts.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]);
      }
    }
    pts.push([b.x, b.z]);
    return pts;
  }
  const hw = (b.w || 4) / 2;
  const hd = (b.d || 4) / 2;
  const cos = Math.cos(b.angle || 0);
  const sin = Math.sin(b.angle || 0);
  const toWorld = (lx, lz) => [b.x + lx * cos - lz * sin, b.z + lx * sin + lz * cos];
  const corners = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  for (let i = 0; i < 4; i++) {
    const a = corners[i];
    const c = corners[(i + 1) % 4];
    const segLen = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const steps = Math.max(2, Math.ceil(segLen / 2));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      pts.push(toWorld(a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t));
    }
  }
  pts.push([b.x, b.z]);
  return pts;
}

const errors = [];

// A) Solid buildings vs EVERY road (width/2 + 2.2m) and river (riverWidth/2 + 2.0m)
for (const b of buildings) {
  if (b.driveThrough) continue;
  const samplePts = sampleBuildingPoints(b);
  let worstRoadMargin = Infinity;
  let worstRoadId = null;
  let worstRiverDist = Infinity;

  for (const [px, pz] of samplePts) {
    const rd = closestRoadDistance(px, pz);
    if (rd.margin < worstRoadMargin) {
      worstRoadMargin = rd.margin;
      worstRoadId = rd.roadId;
    }
    const rv = distToRiver(px, pz);
    if (rv < worstRiverDist) worstRiverDist = rv;
  }

  if (worstRoadMargin < 2.2) {
    errors.push(
      `BUILDING ROAD COLLISION: "${b.id}" is only ${worstRoadMargin.toFixed(2)}m from edge of road "${worstRoadId}" (need >= 2.20m)`,
    );
  }
  const reqRiver = skeleton.riverWidth / 2 + 2.0;
  if (worstRiverDist < reqRiver) {
    errors.push(
      `BUILDING RIVER COLLISION: "${b.id}" is only ${worstRiverDist.toFixed(2)}m from river centerline (need >= ${reqRiver.toFixed(2)}m)`,
    );
  }
}

// B) Moored boats must be IN the canal and cleanly away from all 3 bridges
const boats = props.filter((p) => p.kind === 'moored_boat');
for (const boat of boats) {
  const rv = distToRiver(boat.x, boat.z);
  if (rv > skeleton.riverWidth / 2 - 4) {
    errors.push(`BOAT OUT OF WATER: "${boat.label}" dist to river center = ${rv.toFixed(2)}m`);
  }
  for (const br of skeleton.bridges) {
    const dBr = distPointToSegment(boat.x, boat.z, br.start[0], br.start[1], br.end[0], br.end[1]);
    const minBr = br.width / 2 + 16;
    if (dBr < minBr) {
      errors.push(`BOAT TOO CLOSE TO BRIDGE: "${boat.label}" is ${dBr.toFixed(2)}m from "${br.id}" (need >= ${minBr}m)`);
    }
  }
}

// C) Highway gantries must sit squarely on hw_ring
const gantries = props.filter((p) => p.kind === 'highway_gantry');
const hwRing = skeleton.roads.find((r) => r.id === 'hw_ring');
for (const g of gantries) {
  const dHw = distPointToPolyline(g.x, g.z, hwRing.points, false);
  if (dHw > 0.5) {
    errors.push(`GANTRY OFF HIGHWAY: "${g.label}" is ${dHw.toFixed(2)}m from hw_ring centerline`);
  }
}

// D) Verify normal ground props (including all 4 corners of large containers & trailers!) stay off road asphalt
for (const p of props) {
  if (p.kind === 'highway_gantry' || p.kind === 'moored_boat' || p.kind === 'gantry_crane') continue;
  const checkPts = [[p.x, p.z]];
  if (p.kind === 'shipping_container' || p.kind === 'semi_trailer') {
    const hw = (p.w || 2) / 2;
    const hd = (p.d || 2) / 2;
    const cos = Math.cos(p.angle || 0);
    const sin = Math.sin(p.angle || 0);
    for (const [lx, lz] of [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
    ]) {
      checkPts.push([p.x + lx * cos - lz * sin, p.z + lx * sin + lz * cos]);
    }
  }
  for (const [px, pz] of checkPts) {
    const rd = closestRoadDistance(px, pz);
    if (rd.margin < 0.8) {
      errors.push(
        `PROP ON ROAD: "${p.kind}" at (${p.x}, ${p.z}) corner (${px.toFixed(1)}, ${pz.toFixed(1)}) is only ${rd.margin.toFixed(2)}m from road "${rd.roadId}" edge`,
      );
      break;
    }
    const rv = distToRiver(px, pz);
    if (rv < skeleton.riverWidth / 2 + 0.5) {
      errors.push(
        `PROP IN RIVER: "${p.kind}" at (${p.x}, ${p.z}) is only ${rv.toFixed(2)}m from river centerline`,
      );
      break;
    }
  }
}

// E) Verify non-seawall fences stay off road asphalt
for (const f of fencesAndHedges) {
  if (f.kind === 'seawall') continue;
  for (const [px, pz] of f.points) {
    const rd = closestRoadDistance(px, pz);
    if (rd.margin < 0.5) {
      errors.push(
        `FENCE ON ROAD: "${f.kind}" vertex (${px}, ${pz}) is only ${rd.margin.toFixed(2)}m from road "${rd.roadId}" edge`,
      );
    }
  }
}

// F) Verify greenery stays off road asphalt and river
for (const g of greenery) {
  const rd = closestRoadDistance(g.x, g.z);
  if (rd.margin < 1.2) {
    errors.push(`GREENERY ON ROAD: "${g.kind}" at (${g.x}, ${g.z}) is ${rd.margin.toFixed(2)}m from "${rd.roadId}"`);
  }
  const rv = distToRiver(g.x, g.z);
  if (rv < skeleton.riverWidth / 2 + 2.0) {
    errors.push(`GREENERY IN RIVER: "${g.kind}" at (${g.x}, ${g.z}) is ${rv.toFixed(2)}m from river`);
  }
}

// G) Verify every industrial parcel in skeleton.json is covered
for (const parcel of skeleton.parcels.industrial) {
  const b = parcel.bounds;
  const cx = (b.xMin + b.xMax) / 2;
  const cz = (b.zMin + b.zMax) / 2;
  const hasContent =
    buildings.some((x) => x.x >= b.xMin - 8 && x.x <= b.xMax + 8 && x.z >= b.zMin - 8 && x.z <= b.zMax + 8) ||
    props.some((x) => x.x >= b.xMin && x.x <= b.xMax && x.z >= b.zMin && x.z <= b.zMax);
  if (!hasContent) {
    errors.push(`UNCOVERED PARCEL: "${parcel.id}" centered around (${cx}, ${cz}) has no buildings or props!`);
  }
}

if (errors.length > 0) {
  console.error('❌ COLLISION SELF-CHECK FAILED:');
  for (const e of errors) console.error('  -', e);
  process.exit(1);
}

// ============================================================================
// 11. WRITE OUTPUT JSON & PRINT SUMMARY
// ============================================================================
const plan = {
  district: 'industrial',
  summary:
    'Wall-to-wall Industrial Harbor & Perimeter Expressway district featuring a Drive-Through Cargo Warehouse spanning the freight tunnel, 2 rail-mounted Gantry Cranes over a moored container freighter and 2 harbor tugboats, fuel refinery tank farm with containment bund walls, navigable container mazes, a drift-friendly truck staging lot, 4 overhead highway sign gantries, and lush outer expressway embankment landscaping.',
  surfaces,
  buildings,
  parkingStalls,
  fencesAndHedges,
  greenery,
  props,
};

fs.writeFileSync(outputPath, JSON.stringify(plan, null, 2), 'utf8');

const propCounts = {};
for (const p of props) propCounts[p.kind] = (propCounts[p.kind] || 0) + 1;

const bldCounts = {};
for (const b of buildings) bldCounts[b.kind] = (bldCounts[b.kind] || 0) + 1;

console.log('✅ Generated docs/city-plan/industrial.json — ALL COLLISION CHECKS PASSED (0 violations)');
console.log(`   Surfaces:         ${surfaces.length}`);
console.log(`   Buildings:        ${buildings.length} (${JSON.stringify(bldCounts)})`);
console.log(`   Parking Stalls:   ${parkingStalls.length}`);
console.log(`   Fences & Hedges:  ${fencesAndHedges.length}`);
console.log(`   Greenery:         ${greenery.length}`);
console.log(`   Props:            ${props.length} (${JSON.stringify(propCounts)})`);
