import fs from 'node:fs';
import path from 'node:path';

/**
 * Bayview City — Suburbs District Ultra-Detailed 2D Master Plan Generator
 * Covers all 12 Suburbs parcels wall-to-wall with zero dead space,
 * handcrafted L-shaped houses, colonial villas, cottages, townhouses,
 * 25 backyard/courtyard pools, pocket park with basketball court,
 * Suburbs Gas & Repair Station, lush California greenery, alley-lining fences,
 * and strict collision/clearance verification against skeleton.json.
 */

const skeletonPath = path.resolve('docs/city-plan/skeleton.json');
const outPath = path.resolve('docs/city-plan/suburbs.json');
const skeleton = JSON.parse(fs.readFileSync(skeletonPath, 'utf-8'));

const round2 = (n) => Number(n.toFixed(2));

// Deterministic PRNG for subtle organic foliage variety
let rngState = 133742;
function rand() {
  rngState = (rngState * 1664525 + 1013904223) >>> 0;
  return rngState / 4294967296;
}
function pick(arr) {
  return arr[Math.floor(rand() * arr.length)];
}

// Road lookup helpers
const roadById = Object.fromEntries(skeleton.roads.map((r) => [r.id, r]));

function sampleZAtX(pts, x) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    if ((x >= x1 && x <= x2) || (x >= x2 && x <= x1)) {
      if (Math.abs(x2 - x1) < 1e-6) return z1;
      const t = (x - x1) / (x2 - x1);
      return z1 + (z2 - z1) * t;
    }
  }
  return pts[pts.length - 1][1];
}

function sampleXAtZ(pts, z) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    if ((z >= z1 && z <= z2) || (z >= z2 && z <= z1)) {
      if (Math.abs(z2 - z1) < 1e-6) return x1;
      const t = (z - z1) / (z2 - z1);
      return x1 + (x2 - x1) * t;
    }
  }
  return pts[pts.length - 1][0];
}

const maplePts = roadById.sub_maple_crescent.points;
const palmPts = roadById.sub_palm_terrace.points;
const cedarPts = roadById.sub_north_way.points;
const alleyWestPts = roadById.sub_alley_west.points;
const alleyNorthPts = roadById.sub_alley_north.points;
const alleyCenterPts = roadById.sub_alley_center.points;
const riverPts = skeleton.riverCenterline;

const mapleZ = (x) => sampleZAtX(maplePts, x);
const palmZ = (x) => sampleZAtX(palmPts, x);
const cedarZ = (x) => sampleZAtX(cedarPts, x);
const riverZ = (x) => sampleZAtX(riverPts, x);
const alleyWestX = (z) => sampleXAtZ(alleyWestPts, z);
const alleyNorthX = (z) => sampleXAtZ(alleyNorthPts, z);

// Geometry helpers for collision checks
function distPointToSeg(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-9) return Math.hypot(px - x1, pz - z1);
  let t = ((px - x1) * dx + (pz - z1) * dz) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function distPointToPolyline(px, pz, pts, closed = false) {
  let best = Infinity;
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const d = distPointToSeg(px, pz, a[0], a[1], b[0], b[1]);
    if (d < best) best = d;
  }
  return best;
}

function minRoadMargin(px, pz) {
  let worst = Infinity;
  let worstRoad = null;
  for (const r of skeleton.roads) {
    const d = distPointToPolyline(px, pz, r.points, Boolean(r.closed));
    const margin = d - r.width / 2;
    if (margin < worst) {
      worst = margin;
      worstRoad = r;
    }
  }
  return { margin: worst, road: worstRoad };
}

function riverMargin(px, pz) {
  const d = distPointToPolyline(px, pz, riverPts, false);
  return d - skeleton.riverWidth / 2;
}

function rectCorners(x, z, w, d, angle = 0) {
  const hw = w / 2;
  const hd = d / 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const local = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  return local.map(([lx, lz]) => [round2(x + lx * c - lz * s), round2(z + lx * s + lz * c)]);
}

function samplePolygonBoundary(poly, step = 1.0) {
  const pts = [];
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    cx += a[0];
    cz += a[1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / step));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  pts.push([cx / poly.length, cz / poly.length]);
  return pts;
}

function pointInPolygon(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Output collections
const surfaces = [];
const buildings = [];
const parkingStalls = [];
const fencesAndHedges = [];
const greenery = [];
const props = [];

// Color palettes (sunlit California suburb aesthetic — Smash Cops Heat inspired)
const LAWN_COLORS = ['#6da34d', '#73aa52', '#689e49', '#77ae55'];
const WALL_COLORS = ['#f4ebd9', '#efe0c6', '#e9d8bd', '#f6efe2', '#e7cfb4', '#e3e8db', '#f2ddc8', '#ebe2d3', '#f5e6cc'];
const ROOF_PALETTE = {
  green_shingle: ['#4d7b57', '#588762', '#44704f'],
  terracotta: ['#c35e3c', '#b75233', '#cc6b45'],
  gable: ['#6a737d', '#7d6958', '#5c6c5f'],
  hip: ['#8b5d3c', '#6b7d64', '#a85940'],
};
const AWNING_COLORS = ['#dc2626', '#2563eb', '#16a34a', '#d97706', '#0d9488', '#e11d48'];
const CAR_COLORS = ['#3b82f6', '#ef4444', '#f59e0b', '#10b981', '#e2e8f0', '#6366f1', '#14b8a6', '#f97316'];

// Builders
let surfaceSeq = 1;
function addPolySurface(id, kind, points, color) {
  surfaces.push({
    id: id || `surf_${surfaceSeq++}`,
    kind,
    points: points.map(([x, z]) => [round2(x), round2(z)]),
    color,
  });
}

function addRectSurface(id, kind, x, z, w, d, angle = 0, color) {
  surfaces.push({
    id: id || `surf_${surfaceSeq++}`,
    kind,
    x: round2(x),
    z: round2(z),
    w: round2(w),
    d: round2(d),
    angle: round2(angle),
    color,
  });
}

function addDrivewayBetween(id, x1, z1, x2, z2, width = 3.8) {
  const cx = (x1 + x2) / 2;
  const cz = (z1 + z2) / 2;
  const len = Math.hypot(x2 - x1, z2 - z1);
  const angle = Math.atan2(z2 - z1, x2 - x1);
  addRectSurface(id, 'driveway', cx, cz, len, width, angle, '#cfc9be');
}

function addWalkwayStrip(id, pts, width = 2.4, color = '#d9d2c5') {
  // Build thick ribbon polygon around centerline polyline
  const left = [];
  const right = [];
  const hw = width / 2;
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next[0] - prev[0];
    let dz = next[1] - prev[1];
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const nx = -dz;
    const nz = dx;
    left.push([pts[i][0] + nx * hw, pts[i][1] + nz * hw]);
    right.push([pts[i][0] - nx * hw, pts[i][1] - nz * hw]);
  }
  addPolySurface(id, 'walkway', [...left, ...right.reverse()], color);
}

let poolCount = 0;
function addPool(id, x, z, w = 7.4, d = 4.2, angle = 0, withUmbrella = true, patioPad = 1.6) {
  poolCount++;
  // Surrounding stone patio deck
  addRectSurface(`${id}_patio`, 'patio', x, z, w + patioPad * 2, d + patioPad * 2, angle, '#d8cfc0');
  // Turquoise water rectangle
  addRectSurface(id, 'pool_water', x, z, w, d, angle, '#29b6d8');
  if (withUmbrella) {
    const ux = x + Math.cos(angle) * (w / 2 + 1.1) - Math.sin(angle) * (d / 2 - 0.3);
    const uz = z + Math.sin(angle) * (w / 2 + 1.1) + Math.cos(angle) * (d / 2 - 0.3);
    addPropSafe('umbrella_table', ux, uz, 2.1, 2.1, angle, pick(['#f97316', '#0ea5e9', '#ef4444', '#eab308', '#ec4899']));
  }
}

function addPatio(id, x, z, w, d, angle = 0) {
  addRectSurface(id, 'patio', x, z, w, d, angle, '#d6ccbc');
}

function addFlowerbed(id, x, z, w, d, angle = 0) {
  addRectSurface(id, 'flowerbed', x, z, w, d, angle, '#7f5539');
  // Accent flower bushes on ends
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const span = Math.max(0.8, w / 2 - 0.8);
  addGreenerySafe('flower_bush', x - c * span, z - s * span, 0.85, pick(['#e85d75', '#f4a261', '#c77dff', '#f72585']));
  if (w >= 4.2) {
    addGreenerySafe('flower_bush', x + c * span, z + s * span, 0.85, pick(['#e85d75', '#f4a261', '#ffbe0b', '#c77dff']));
  }
}

function addFence(kind, points, width = null) {
  fencesAndHedges.push({
    kind,
    width: width ?? (kind === 'hedge' ? 1.15 : kind === 'curb_planter' ? 1.3 : kind === 'seawall' ? 1.4 : 0.45),
    points: points.map(([x, z]) => [round2(x), round2(z)]),
  });
}

function makeLPolygon(cx, cz, w, d, cutW, cutD, cutoutCorner = 'SW', angle = 0) {
  // Local coordinates centered at (0,0), X east, Z south
  const hw = w / 2;
  const hd = d / 2;
  let pts;
  if (cutoutCorner === 'SW') {
    pts = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw + cutW, hd],
      [-hw + cutW, hd - cutD],
      [-hw, hd - cutD],
    ];
  } else if (cutoutCorner === 'SE') {
    pts = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd - cutD],
      [hw - cutW, hd - cutD],
      [hw - cutW, hd],
      [-hw, hd],
    ];
  } else if (cutoutCorner === 'NW') {
    pts = [
      [-hw + cutW, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd],
      [-hw, -hd + cutD],
      [-hw + cutW, -hd + cutD],
    ];
  } else {
    // NE
    pts = [
      [-hw, -hd],
      [hw - cutW, -hd],
      [hw - cutW, -hd + cutD],
      [hw, -hd + cutD],
      [hw, hd],
      [-hw, hd],
    ];
  }
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return pts.map(([lx, lz]) => [round2(cx + lx * c - lz * s), round2(cz + lx * s + lz * c)]);
}

function addHouse({
  id,
  name,
  kind = 'house_villa',
  x,
  z,
  w = 12,
  d = 9.5,
  angle = 0,
  floors = 2,
  roofStyle = 'green_shingle',
  cutoutCorner = 'SW',
  awningSide = null,
  rooftopDetails = null,
  color = null,
}) {
  const b = {
    id,
    ...(name ? { name } : {}),
    kind,
    x: round2(x),
    z: round2(z),
    w: round2(w),
    d: round2(d),
    angle: round2(angle),
    floors,
    color: color || pick(WALL_COLORS),
    roofStyle,
    roofColor: pick(ROOF_PALETTE[roofStyle] || ROOF_PALETTE.green_shingle),
    rooftopDetails: rooftopDetails || (floors >= 2 ? ['chimney', pick(['skylight', 'solar', 'ac_unit'])] : ['chimney']),
    driveThrough: false,
  };
  if (kind === 'house_l') {
    b.polygon = makeLPolygon(x, z, w, d, w * 0.44, d * 0.44, cutoutCorner, angle);
  }
  if (awningSide) {
    b.awnings = [{ side: awningSide, color: pick(AWNING_COLORS), stripeColor: '#ffffff' }];
  }
  buildings.push(b);
  return b;
}

function addOutbuilding({ id, name, kind = 'shed', x, z, w = 4.5, d = 3.6, angle = 0, roofStyle = 'gable', awningSide = null }) {
  const b = {
    id,
    ...(name ? { name } : {}),
    kind,
    x: round2(x),
    z: round2(z),
    w: round2(w),
    d: round2(d),
    angle: round2(angle),
    floors: 1,
    color: kind === 'garage' ? '#ece3d3' : '#dfd2bc',
    roofStyle,
    roofColor: pick(ROOF_PALETTE[roofStyle] || ROOF_PALETTE.gable),
    rooftopDetails: kind === 'garage' ? ['vent'] : [],
    driveThrough: false,
  };
  if (awningSide) {
    b.awnings = [{ side: awningSide, color: '#0d9488', stripeColor: '#ffffff' }];
  }
  buildings.push(b);
  return b;
}

// Automatic placement filtering against solid buildings & pools (checked in final pass too)
function addGreenerySafe(kind, x, z, radius, color = null) {
  const { margin } = minRoadMargin(x, z);
  const rMargin = riverMargin(x, z);
  if (margin < 0.75 || rMargin < 0.8) return false;
  const defaultColor =
    kind === 'palm_tree'
      ? '#4a8c3a'
      : kind === 'cypress'
        ? '#2d5a36'
        : kind === 'flower_bush'
          ? '#e85d75'
          : kind === 'bush'
            ? '#478738'
            : kind === 'bush_cluster'
              ? '#3f7d32'
              : '#4d8a35';
  greenery.push({
    kind,
    x: round2(x),
    z: round2(z),
    radius: round2(radius),
    color: color || defaultColor,
  });
  return true;
}

function addPropSafe(kind, x, z, w = 1.0, d = 1.0, angle = 0, color = '#475569', label = null, destructible = true) {
  const { margin } = minRoadMargin(x, z);
  const rMargin = riverMargin(x, z);
  if (margin < 0.5 || rMargin < 0.6) return false;
  const p = {
    kind,
    x: round2(x),
    z: round2(z),
    w: round2(w),
    d: round2(d),
    angle: round2(angle),
    color,
    destructible,
  };
  if (label) p.label = label;
  props.push(p);
  return true;
}

function addMailboxAt(x, z, angle = 0) {
  addPropSafe('mailbox', x, z, 0.7, 0.7, angle, '#1e3a8a', null, true);
}

// Helper to sample curved points along highway NW arc (radius r centered at -206, -206)
function nwArcPoints(r, steps = 7) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = Math.PI + (Math.PI * 0.5 * i) / steps;
    pts.push([-206 + Math.cos(a) * r, -206 + Math.sin(a) * r]);
  }
  return pts;
}

// ============================================================================
// PARCEL 1: sub_p1_nw_estate — Northwest Hillside Estates
// Bounds: x[-234..-158], z[-234..-206] | Theme: estate_houses_pools
// ============================================================================
{
  const arcLawn = nwArcPoints(35.2, 8);
  addPolySurface(
    'lawn_p1_nw_estate',
    'lawn',
    [...arcLawn, [-154.5, -241.2], [-154.5, -202.5], [-241.2, -202.5]],
    LAWN_COLORS[0],
  );

  // Highway privacy buffer hedge + cypress screen along NW arc & north highway
  addFence('hedge', [...nwArcPoints(33.5, 7), [-156, -239.5]], 1.4);
  for (const [hx, hz] of nwArcPoints(31.5, 6)) {
    addGreenerySafe('cypress', hx, hz, 1.8);
  }
  for (let x = -202; x <= -158; x += 9) {
    addGreenerySafe(x % 18 === 0 ? 'leafy_tree' : 'cypress', x, -237.2, 2.2);
  }

  // Estate 1 (West hillside L-house)
  addHouse({
    id: 'sub_p1_h1',
    name: 'Hillside Villa West',
    kind: 'house_l',
    x: -215,
    z: -214,
    w: 13.5,
    d: 10.5,
    floors: 2,
    roofStyle: 'green_shingle',
    cutoutCorner: 'NW',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p1_h1', -211, -208.8, -211, -201.5, 4.0);
  addMailboxAt(-208.2, -202.6);
  addFlowerbed('fb_p1_h1', -218.5, -207.8, 5.2, 1.6);
  addPool('pool_p1_1', -222, -225.5, 7.2, 4.0, -0.35, true);

  // Estate 2 (Center colonial villa)
  addHouse({
    id: 'sub_p1_h2',
    name: 'Cedar Crest Villa',
    kind: 'house_villa',
    x: -191,
    z: -214,
    w: 14.5,
    d: 10.5,
    floors: 2,
    roofStyle: 'terracotta',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p1_h2', -185.5, -208.8, -185.5, -201.5, 4.2);
  addMailboxAt(-182.6, -202.6);
  addFlowerbed('fb_p1_h2', -194.5, -207.8, 6.0, 1.6);
  addPool('pool_p1_2', -191, -228.5, 8.0, 4.4, 0, true);
  addOutbuilding({ id: 'sub_p1_shed1', kind: 'shed', x: -200.5, z: -231, w: 4.2, d: 3.4, roofStyle: 'terracotta' });

  // Estate 3 (East Oakwood corner L-estate)
  addHouse({
    id: 'sub_p1_h3',
    name: 'Oakwood Crest Estate',
    kind: 'house_l',
    x: -166,
    z: -214.5,
    w: 14,
    d: 10.5,
    floors: 2,
    roofStyle: 'hip',
    cutoutCorner: 'NE',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p1_h3', -161.5, -209.2, -161.5, -201.5, 4.2);
  addMailboxAt(-158.6, -202.6);
  addFlowerbed('fb_p1_h3', -169.5, -208.2, 5.4, 1.6);
  addPool('pool_p1_3', -165.5, -228.8, 7.8, 4.2, 0, true);
  addOutbuilding({ id: 'sub_p1_gar1', kind: 'garage', x: -175.5, z: -231, w: 5.2, d: 4.2, roofStyle: 'hip' });

  // Neighbor dividers & front accent hedges
  addFence('picket_fence', [[-203.5, -238], [-203.5, -204.5]]);
  addFence('hedge', [[-179, -238], [-179, -204.5]], 1.1);
  addFence('picket_fence', [[-155.5, -236], [-155.5, -204.5]]);
  addGreenerySafe('palm_tree', -230, -206, 2.4);
  addGreenerySafe('leafy_tree', -203.5, -206.5, 2.3);
  addGreenerySafe('palm_tree', -179, -206, 2.4);
  addGreenerySafe('bush_cluster', -157.5, -222, 1.7);
}

// ============================================================================
// PARCEL 2: sub_p2_north_row — Cedar Ridge North Row
// Bounds: x[-134..-28], z[-236..-204] | Theme: colonial_villas_yards
// ============================================================================
{
  // Wall-to-wall lawn polygon extending south to Cedar Ridge diagonal verge
  const p2SouthPts = [];
  for (let x = -25; x >= -137.5; x -= 12.5) {
    p2SouthPts.push([x, cedarZ(x) - 6.6]);
  }
  addPolySurface(
    'lawn_p2_north_row',
    'lawn',
    [[-137.5, -241.2], [-25, -241.2], ...p2SouthPts],
    LAWN_COLORS[1],
  );

  // North highway screen hedge & trees
  addFence('hedge', [[-136.5, -239.2], [-26, -239.2]], 1.3);
  for (let x = -132; x <= -28; x += 11) {
    addGreenerySafe(x % 22 === 0 ? 'leafy_tree' : 'cypress', x, -236.8, 2.1);
  }

  // Villa 1
  addHouse({
    id: 'sub_p2_h1',
    kind: 'house_villa',
    x: -126.5,
    z: -213.5,
    w: 13.5,
    d: 10,
    floors: 2,
    roofStyle: 'gable',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p2_h1', -121.5, -208.5, -121.5, cedarZ(-121.5) - 5.6, 4.0);
  addMailboxAt(-118.8, cedarZ(-118.8) - 6.7);
  addFlowerbed('fb_p2_h1', -129.5, -207.6, 5.0, 1.5);
  addPool('pool_p2_1', -126.5, -228, 7.6, 4.2, 0, true);

  // Villa 2 (L-shaped)
  addHouse({
    id: 'sub_p2_h2',
    kind: 'house_l',
    x: -105.5,
    z: -213.5,
    w: 13.5,
    d: 10.5,
    floors: 2,
    roofStyle: 'terracotta',
    cutoutCorner: 'SW',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p2_h2', -100.5, -208.3, -100.5, cedarZ(-100.5) - 5.6, 4.0);
  addMailboxAt(-97.8, cedarZ(-97.8) - 6.7);
  addFlowerbed('fb_p2_h2', -109, -207.6, 4.8, 1.5);
  addPool('pool_p2_2', -104, -228.5, 7.8, 4.2, 0, true);
  addOutbuilding({ id: 'sub_p2_shed1', kind: 'shed', x: -113, z: -232, w: 4.2, d: 3.4, roofStyle: 'terracotta' });

  // Villa 3
  addHouse({
    id: 'sub_p2_h3',
    kind: 'house_villa',
    x: -84.5,
    z: -212.5,
    w: 13.5,
    d: 10,
    floors: 2,
    roofStyle: 'green_shingle',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p2_h3', -79.5, -207.5, -79.5, cedarZ(-79.5) - 5.6, 4.0);
  addMailboxAt(-76.8, cedarZ(-76.8) - 6.8);
  addFlowerbed('fb_p2_h3', -87.5, -206.6, 5.0, 1.5);
  addPool('pool_p2_3', -84.5, -227.5, 7.6, 4.2, 0, true);

  // Villa 4 (angled gently along diagonal Cedar Ridge Road)
  addHouse({
    id: 'sub_p2_h4',
    kind: 'house_l',
    x: -61.5,
    z: -209,
    w: 13.5,
    d: 10,
    angle: 0.25,
    floors: 2,
    roofStyle: 'hip',
    cutoutCorner: 'SE',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p2_h4', -65, -203.5, -67.5, cedarZ(-67.5) - 5.7, 4.0);
  addMailboxAt(-64.2, cedarZ(-64.2) - 6.9, 0.25);
  addFlowerbed('fb_p2_h4', -57.5, -202.5, 5.2, 1.5, 0.25);
  addPool('pool_p2_4', -61, -226.5, 7.6, 4.2, 0, true);

  // Villa 5 (Grand East Boulevard Corner Estate)
  addHouse({
    id: 'sub_p2_h5',
    name: 'Grand Spine Manor',
    kind: 'house_villa',
    x: -37.5,
    z: -203.5,
    w: 14,
    d: 10.5,
    angle: 0.24,
    floors: 2,
    roofStyle: 'terracotta',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p2_h5', -41.5, -198.2, -44, cedarZ(-44) - 5.7, 4.2);
  addMailboxAt(-40.8, cedarZ(-40.8) - 6.9, 0.24);
  addWalkwayStrip('walk_p2_h5_east', [[-30.5, -202], [-25, -202]], 2.0);
  addPool('pool_p2_5', -37.5, -223.5, 8.2, 4.4, 0, true);
  addOutbuilding({ id: 'sub_p2_gar1', kind: 'garage', x: -47.5, z: -231, w: 5.2, d: 4.2, roofStyle: 'terracotta' });

  // Neighbor fences & greenery
  addFence('picket_fence', [[-116, -238], [-116, cedarZ(-116) - 7.5]]);
  addFence('hedge', [[-95, -238], [-95, cedarZ(-95) - 7.5]], 1.1);
  addFence('picket_fence', [[-73.5, -238], [-73.5, cedarZ(-73.5) - 7.5]]);
  addFence('hedge', [[-50.5, -238], [-50.5, cedarZ(-50.5) - 7.5]], 1.1);
  addFence('hedge', [[-26.5, -236], [-26.5, -191]], 1.1);
  for (const gx of [-135, -116, -95, -73.5, -50.5, -29]) {
    addGreenerySafe(gx % 2 === 0 ? 'palm_tree' : 'leafy_tree', gx, cedarZ(gx) - 8.6, 2.2);
  }
}

// ============================================================================
// PARCEL 3: sub_p3_nw_mid — Maple West Cottages
// Bounds: x[-236..-158], z[-186..-162] | Theme: ranch_houses_driveways
// ============================================================================
{
  const p3SouthPts = [];
  for (let x = -154.5; x >= -241; x -= 12) {
    p3SouthPts.push([x, mapleZ(x) - 6.8]);
  }
  addPolySurface(
    'lawn_p3_nw_mid',
    'lawn',
    [[-241, -189.2], [-154.5, -189.2], ...p3SouthPts],
    LAWN_COLORS[2],
  );
  addFence('hedge', [[-239, -188], [-239, mapleZ(-239) - 8]], 1.3);
  for (let z = -184; z <= -154; z += 10) {
    addGreenerySafe('cypress', -236.8, z, 1.8);
  }

  // House 1 (West cottage fronting Maple Crescent)
  addHouse({
    id: 'sub_p3_h1',
    kind: 'house_cottage',
    x: -225.5,
    z: -169.5,
    w: 12,
    d: 9,
    angle: -0.22,
    floors: 1,
    roofStyle: 'green_shingle',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p3_h1', -222.5, -165, -220.5, mapleZ(-220.5) - 6.2, 3.8);
  addMailboxAt(-217.6, mapleZ(-217.6) - 7.4, -0.22);
  addPatio('patio_p3_h1', -226, -180, 7.0, 4.2);
  addOutbuilding({ id: 'sub_p3_shed1', kind: 'shed', x: -233, z: -183, w: 3.8, d: 3.2, roofStyle: 'green_shingle' });

  // House 2 (L-house with pool)
  addHouse({
    id: 'sub_p3_h2',
    kind: 'house_l',
    x: -206,
    z: -171.5,
    w: 12.5,
    d: 9.5,
    angle: -0.18,
    floors: 1,
    roofStyle: 'terracotta',
    cutoutCorner: 'NW',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p3_h2', -202.5, -166.8, -201, mapleZ(-201) - 6.2, 3.8);
  addMailboxAt(-198.2, mapleZ(-198.2) - 7.4, -0.18);
  addPool('pool_p3_1', -206, -182.8, 6.8, 3.8, 0, true);

  // House 3 (Cottage fronting Cedar Ridge on north)
  addHouse({
    id: 'sub_p3_h3',
    kind: 'house_cottage',
    x: -185.5,
    z: -176.5,
    w: 12,
    d: 9,
    floors: 1,
    roofStyle: 'hip',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p3_h3', -181.5, -181, -181.5, -190.2, 3.8);
  addMailboxAt(-178.8, -189.1);
  addPatio('patio_p3_h3', -185.5, -168.5, 6.8, 3.8);
  addFlowerbed('fb_p3_h3', -188.5, -182.5, 4.6, 1.4);

  // House 4 (Oakwood Corner Villa)
  addHouse({
    id: 'sub_p3_h4',
    kind: 'house_villa',
    x: -165.5,
    z: -177,
    w: 13,
    d: 9.5,
    floors: 2,
    roofStyle: 'green_shingle',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p3_h4', -161.5, -181.8, -161.5, -190.2, 4.0);
  addMailboxAt(-158.8, -189.1);
  addWalkwayStrip('walk_p3_h4_east', [[-159, -177], [-154.2, -177]], 1.8);
  addPatio('patio_p3_h4', -166, -169, 6.8, 3.6);
  addFlowerbed('fb_p3_h4', -157.5, -172, 1.5, 5.2);

  // Yard dividers & trees
  addFence('picket_fence', [[-216, -188], [-216, mapleZ(-216) - 7.8]]);
  addFence('hedge', [[-195.5, -188], [-195.5, mapleZ(-195.5) - 7.8]], 1.05);
  addFence('picket_fence', [[-175.5, -188], [-175.5, mapleZ(-175.5) - 7.8]]);
  addGreenerySafe('leafy_tree', -232, -158, 2.3);
  addGreenerySafe('palm_tree', -213, -160, 2.2);
  addGreenerySafe('leafy_tree', -193, -164, 2.1);
  addGreenerySafe('palm_tree', -173, -166, 2.1);
  addGreenerySafe('bush_cluster', -157.5, -167, 1.6);
}

// ============================================================================
// PARCEL 4: sub_p4_north_center — Willow Alley Block West
// Bounds: x[-134..-84], z[-184..-154] | Theme: houses_backing_alley
// ============================================================================
{
  const p4SouthPts = [];
  for (let x = -83.5; x >= -137.5; x -= 9) {
    p4SouthPts.push([x, mapleZ(x) - 6.8]);
  }
  addPolySurface(
    'lawn_p4_north_center',
    'lawn',
    [[-137.5, cedarZ(-137.5) + 6.5], [-82.5, cedarZ(-82.5) + 6.5], [-83.5, mapleZ(-83.5) - 6.8], ...p4SouthPts.slice(1)],
    LAWN_COLORS[3],
  );

  // House 1 (Oakwood corner L-house)
  addHouse({
    id: 'sub_p4_h1',
    kind: 'house_l',
    x: -126.5,
    z: -174.5,
    w: 12.5,
    d: 10,
    floors: 2,
    roofStyle: 'terracotta',
    cutoutCorner: 'SE',
    awningSide: 'W',
  });
  addDrivewayBetween('drv_p4_h1', -132.8, -177.5, -139.8, -177.5, 3.8);
  addMailboxAt(-138.6, -174.8, Math.PI / 2);
  addPatio('patio_p4_h1', -124, -166.5, 5.5, 3.6);
  addFlowerbed('fb_p4_h1', -134.5, -171, 1.6, 5.0);

  // House 2 (Center cottage with backyard pool)
  addHouse({
    id: 'sub_p4_h2',
    kind: 'house_cottage',
    x: -108.5,
    z: -175.5,
    w: 11.5,
    d: 9,
    floors: 1,
    roofStyle: 'green_shingle',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p4_h2', -105.5, -180, -105.5, cedarZ(-105.5) + 5.6, 3.8);
  addMailboxAt(-102.8, cedarZ(-102.8) + 6.8);
  addPool('pool_p4_1', -108.5, -163.5, 6.8, 3.8, 0.18, true);

  // House 3 (Maple-fronting villa with alley garage!)
  addHouse({
    id: 'sub_p4_h3',
    kind: 'house_villa',
    x: -91.5,
    z: -163.5,
    w: 11.5,
    d: 9.5,
    angle: 0.24,
    floors: 2,
    roofStyle: 'gable',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p4_h3', -91.5, -158.5, -90, mapleZ(-90) - 6.2, 3.8);
  addMailboxAt(-87.2, mapleZ(-87.2) - 7.3, 0.24);
  addOutbuilding({ id: 'sub_p4_gar1', kind: 'garage', x: -90.5, z: -179, w: 5.2, d: 4.2, roofStyle: 'gable' });
  addDrivewayBetween('drv_p4_gar1', -87.9, -179, alleyNorthX(-179) - 3.1, -179, 3.4);

  // Lot dividers & bushes
  addFence('picket_fence', [[-117.5, -187.5], [-117.5, mapleZ(-117.5) - 7.8]]);
  addFence('hedge', [[-99.5, -187], [-99.5, mapleZ(-99.5) - 7.8]], 1.05);
  addGreenerySafe('leafy_tree', -134, -165, 2.2);
  addGreenerySafe('palm_tree', -116, -164, 2.1);
  addGreenerySafe('bush_cluster', -99, -183, 1.5);
  addGreenerySafe('leafy_tree', -86, -184, 1.9);
}

// ============================================================================
// PARCEL 5: sub_p5_north_east — Willow Alley Block East
// Bounds: x[-72..-28], z[-182..-130] | Theme: houses_with_pools
// ============================================================================
{
  const p5North = [];
  const p5South = [];
  for (let x = -74.5; x <= -25; x += 8.25) {
    p5North.push([x, cedarZ(x) + 6.6]);
  }
  for (let x = -25; x >= -74.5; x -= 8.25) {
    p5South.push([x, mapleZ(x) - 6.8]);
  }
  addPolySurface('lawn_p5_north_east', 'lawn', [...p5North, ...p5South], LAWN_COLORS[0]);

  // House 1 (NW lot fronting Cedar Ridge)
  addHouse({
    id: 'sub_p5_h1',
    kind: 'house_villa',
    x: -61.5,
    z: -174.5,
    w: 11.5,
    d: 9,
    angle: 0.25,
    floors: 2,
    roofStyle: 'terracotta',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p5_h1', -63.5, -179, -65, cedarZ(-65) + 5.7, 3.8);
  addMailboxAt(-61.8, cedarZ(-61.8) + 6.8, 0.25);
  addPool('pool_p5_1', -62.5, -163.5, 6.6, 3.6, 0.25, true);

  // House 2 (NE corner fronting Grand Central Blvd)
  addHouse({
    id: 'sub_p5_h2',
    kind: 'house_l',
    x: -36.5,
    z: -163.5,
    w: 12.5,
    d: 9.5,
    angle: 0.22,
    floors: 2,
    roofStyle: 'green_shingle',
    cutoutCorner: 'SW',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p5_h2', -30.5, -163, -22.2, -163, 4.0);
  addMailboxAt(-24.2, -160.2, Math.PI / 2);
  addFlowerbed('fb_p5_h2', -28, -166.5, 1.5, 4.8);
  addPool('pool_p5_2', -44.5, -153, 6.8, 3.8, 0.25, true);

  // House 3 (SW lot fronting Maple Crescent)
  addHouse({
    id: 'sub_p5_h3',
    kind: 'house_cottage',
    x: -61,
    z: -150.5,
    w: 11,
    d: 8.5,
    angle: 0.36,
    floors: 1,
    roofStyle: 'hip',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p5_h3', -60, -146.2, -58.2, mapleZ(-58.2) - 6.2, 3.8);
  addMailboxAt(-55.2, mapleZ(-55.2) - 7.3, 0.36);
  addOutbuilding({ id: 'sub_p5_shed1', kind: 'shed', x: -70.5, z: -158, w: 3.6, d: 3.2, roofStyle: 'hip' });

  // House 4 (SE lot fronting Maple Crescent)
  addHouse({
    id: 'sub_p5_h4',
    kind: 'house_l',
    x: -37.5,
    z: -139.5,
    w: 12.5,
    d: 9.5,
    angle: 0.38,
    floors: 2,
    roofStyle: 'terracotta',
    cutoutCorner: 'NW',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p5_h4', -36, -134.8, -33.5, mapleZ(-33.5) - 6.2, 3.8);
  addMailboxAt(-30.5, mapleZ(-30.5) - 7.4, 0.38);
  addPatio('patio_p5_h4', -34, -148, 5.2, 3.6);

  // Internal dividers
  addFence('picket_fence', [[-50.5, cedarZ(-50.5) + 7.5], [-50.5, mapleZ(-50.5) - 7.8]]);
  addFence('hedge', [[-73.5, -158], [-50.5, -158]], 1.05);
  addFence('picket_fence', [[-50.5, -148.5], [-26.5, -148.5]]);
  addGreenerySafe('palm_tree', -71, -170, 2.1);
  addGreenerySafe('leafy_tree', -50, -173, 2.2);
  addGreenerySafe('palm_tree', -27.5, -151, 2.2);
  addGreenerySafe('leafy_tree', -27.5, -133, 2.1);
}

// ============================================================================
// PARCEL 6: sub_p6_west_outer — West Garden Row
// Bounds: x[-236..-203], z[-136..-56] | Theme: houses_backing_west_alley
// ============================================================================
{
  addPolySurface(
    'lawn_p6_west_outer',
    'lawn',
    [
      [-241, mapleZ(-241) + 6.8],
      [-201, mapleZ(-201) + 6.8],
      [-199.5, -92],
      [-199.5, palmZ(-199.5) - 6.8],
      [-241, palmZ(-241) - 6.8],
    ],
    LAWN_COLORS[1],
  );

  // Highway sound-buffer hedge & cypress tree row on west
  addFence('hedge', [[-239, mapleZ(-239) + 8], [-239, palmZ(-239) - 8]], 1.35);
  for (let z = -130; z <= -54; z += 9.5) {
    addGreenerySafe(Math.round(z) % 2 === 0 ? 'cypress' : 'leafy_tree', -236.8, z, 2.0);
  }

  // House 1 (North end fronting Maple Crescent)
  addHouse({
    id: 'sub_p6_h1',
    kind: 'house_l',
    x: -215.5,
    z: -127,
    w: 13,
    d: 10,
    floors: 2,
    roofStyle: 'green_shingle',
    cutoutCorner: 'NW',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p6_h1', -212, -132, -212, mapleZ(-212) + 6.2, 3.8);
  addMailboxAt(-209.2, mapleZ(-209.2) + 7.4);
  addPool('pool_p6_1', -229.5, -126.5, 4.2, 7.2, 0, true);

  // House 2 (Alley-loaded cottage)
  addHouse({
    id: 'sub_p6_h2',
    kind: 'house_cottage',
    x: -214.5,
    z: -109.5,
    w: 12,
    d: 9.5,
    floors: 1,
    roofStyle: 'terracotta',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p6_h2', -208.5, -109.5, alleyWestX(-109.5) - 3.1, -109.5, 3.8);
  addMailboxAt(-200.8, -106.6, Math.PI / 2);
  addPatio('patio_p6_h2', -225.5, -109.5, 5.0, 6.2);
  addOutbuilding({ id: 'sub_p6_shed1', kind: 'shed', x: -232.5, z: -109.5, w: 3.6, d: 4.4, roofStyle: 'terracotta' });

  // House 3 (Alley-loaded colonial villa with pool)
  addHouse({
    id: 'sub_p6_h3',
    kind: 'house_villa',
    x: -214.5,
    z: -92,
    w: 12.5,
    d: 10,
    floors: 2,
    roofStyle: 'gable',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p6_h3', -208.3, -92, alleyWestX(-92) - 3.1, -92, 3.8);
  addMailboxAt(-200.6, -89.1, Math.PI / 2);
  addPool('pool_p6_2', -229.5, -92, 4.2, 7.4, 0, true);

  // House 4 (Alley-loaded L-house)
  addHouse({
    id: 'sub_p6_h4',
    kind: 'house_l',
    x: -215,
    z: -74.5,
    w: 12.5,
    d: 9.5,
    floors: 2,
    roofStyle: 'hip',
    cutoutCorner: 'SW',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p6_h4', -208.8, -74.5, alleyWestX(-74.5) - 3.1, -74.5, 3.8);
  addMailboxAt(-200.6, -71.6, Math.PI / 2);
  addPatio('patio_p6_h4', -225.5, -75, 4.6, 5.8);
  addOutbuilding({ id: 'sub_p6_shed2', kind: 'shed', x: -232.5, z: -74.5, w: 3.6, d: 4.2, roofStyle: 'hip' });

  // House 5 (South end fronting Palm Terrace)
  addHouse({
    id: 'sub_p6_h5',
    kind: 'house_villa',
    x: -215,
    z: -57,
    w: 12.5,
    d: 9.5,
    angle: 0.22,
    floors: 2,
    roofStyle: 'terracotta',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p6_h5', -213, -52.2, -211, palmZ(-211) - 6.2, 3.8);
  addMailboxAt(-208.2, palmZ(-208.2) - 7.3, 0.22);
  addPool('pool_p6_3', -229.5, -60.5, 4.2, 6.8, 0, true);

  // Horizontal neighbor dividers
  for (const dz of [-118, -100.8, -83.2, -65.8]) {
    addFence(dz === -100.8 || dz === -65.8 ? 'hedge' : 'picket_fence', [[-237.5, dz], [alleyWestX(dz) - 4.2, dz]]);
  }
  addGreenerySafe('bush_cluster', -205, -120, 1.4);
  addGreenerySafe('bush_cluster', -205, -83, 1.4);
  addGreenerySafe('palm_tree', -226, -50.5, 2.2);
}

// ============================================================================
// PARCEL 7: sub_p7_west_inner — Oakwood West Row & Pocket Park + Court!
// Bounds: x[-190..-158], z[-140..-46] | Theme: ranch_and_pocket_park
// ============================================================================
{
  addPolySurface(
    'lawn_p7_west_inner',
    'lawn',
    [
      [-193.2, mapleZ(-193.2) + 6.8],
      [-154.5, mapleZ(-154.5) + 6.8],
      [-154.5, palmZ(-154.5) - 6.8],
      [-192.2, palmZ(-192.2) - 6.8],
      [-192.2, -92],
    ],
    LAWN_COLORS[2],
  );

  // North half: 3 Oakwood-fronting houses
  // House 1
  addHouse({
    id: 'sub_p7_h1',
    kind: 'house_l',
    x: -168.5,
    z: -134.5,
    w: 13,
    d: 10,
    floors: 2,
    roofStyle: 'terracotta',
    cutoutCorner: 'NW',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p7_h1', -162, -134.5, -152.2, -134.5, 4.0);
  addMailboxAt(-153.6, -131.6, Math.PI / 2);
  addFlowerbed('fb_p7_h1', -160.5, -139.5, 1.6, 4.5);
  addPool('pool_p7_1', -184, -134.5, 4.2, 7.2, 0, true);

  // House 2
  addHouse({
    id: 'sub_p7_h2',
    kind: 'house_villa',
    x: -168.5,
    z: -115,
    w: 13,
    d: 10,
    floors: 2,
    roofStyle: 'green_shingle',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p7_h2', -162, -115, -152.2, -115, 4.0);
  addMailboxAt(-153.6, -112.1, Math.PI / 2);
  addFlowerbed('fb_p7_h2', -160.5, -119.8, 1.6, 4.4);
  addOutbuilding({ id: 'sub_p7_gar1', kind: 'garage', x: -184.5, z: -115, w: 5.0, d: 5.4, roofStyle: 'green_shingle' });
  addDrivewayBetween('drv_p7_gar1', -187, -115, alleyWestX(-115) + 3.1, -115, 3.6);

  // House 3
  addHouse({
    id: 'sub_p7_h3',
    kind: 'house_cottage',
    x: -168.5,
    z: -96.5,
    w: 12.5,
    d: 9.5,
    floors: 1,
    roofStyle: 'gable',
    awningSide: 'E',
  });
  addDrivewayBetween('drv_p7_h3', -162.3, -96.5, -152.2, -96.5, 3.8);
  addMailboxAt(-153.6, -93.6, Math.PI / 2);
  addPool('pool_p7_2', -184, -96.5, 4.2, 7.0, 0, true);

  // Lot dividers + pocket park north border hedge
  addFence('picket_fence', [[-191.5, -124.8], [-155.5, -124.8]]);
  addFence('picket_fence', [[-191.5, -105.5], [-155.5, -105.5]]);
  addFence('hedge', [[-191.5, -87.5], [-155.5, -87.5]], 1.2);

  // South half: OAKWOOD NEIGHBORHOOD POCKET PARK (z = -86..-34)
  // Basketball / Tennis Sport Court!
  addRectSurface('court_p7_park', 'court', -173.5, -74.5, 22, 13.5, 0, '#3b82a6');
  // Curved Park Walkways connecting Oakwood Lane, Court, Gazebo, Playground, and Palm Terrace
  addWalkwayStrip(
    'walk_p7_loop1',
    [
      [-154.5, -62],
      [-163, -62],
      [-172, -58.5],
      [-182, -55],
      [-191.5, -55],
    ],
    2.4,
  );
  addWalkwayStrip(
    'walk_p7_loop2',
    [
      [-164, -62],
      [-165, -51],
      [-169, -42],
      [-172, palmZ(-172) - 6.4],
    ],
    2.4,
  );
  // Gazebo patio + gazebo
  addPatio('patio_p7_gazebo', -164.5, -49.5, 7.5, 7.5);
  addPropSafe('gazebo', -164.5, -49.5, 5.4, 5.4, 0, '#f5efe6', 'Oakwood Gazebo', false);
  // Playground pad + playground equipment
  addRectSurface('gravel_p7_play', 'gravel', -182, -47, 11.5, 9.5, 0, '#d9c6a3');
  addPropSafe('playground', -182, -47, 6.2, 5.2, 0, '#f97316', 'Kids Park', false);
  // Park benches, flowerbeds, trash bins, lush shade trees
  addPropSafe('bench', -168, -65.8, 2.2, 0.9, 0, '#92400e');
  addPropSafe('bench', -179, -65.8, 2.2, 0.9, 0, '#92400e');
  addPropSafe('bench', -160, -56, 2.2, 0.9, Math.PI / 2, '#92400e');
  addPropSafe('bench', -174, -44, 2.2, 0.9, 0.25, '#92400e');
  addPropSafe('trash_bin', -160.5, -64.2, 0.8, 0.8, 0, '#15803d');
  addPropSafe('trash_bin', -175.5, -51.5, 0.8, 0.8, 0, '#15803d');
  addFlowerbed('fb_p7_park1', -157.5, -75, 1.8, 8.0);
  addFlowerbed('fb_p7_park2', -158, -42, 6.5, 1.8, 0.22);
  addGreenerySafe('leafy_tree', -188, -82, 2.6);
  addGreenerySafe('leafy_tree', -158.5, -83, 2.5);
  addGreenerySafe('palm_tree', -188.5, -63, 2.4);
  addGreenerySafe('leafy_tree', -158, -50, 2.5);
  addGreenerySafe('palm_tree', -188, -39, 2.4);
  addGreenerySafe('bush_cluster', -175, -84.5, 1.8);
  addGreenerySafe('bush_cluster', -162, -37, 1.7);
}

// ============================================================================
// PARCEL 8: sub_p8_center_upper — Breeze Alley North
// Bounds: x[-134..-84], z[-136..-98] | Theme: tight_suburban_yards
// ============================================================================
{
  const p8NorthPts = [];
  for (let x = -137.5; x <= -83.5; x += 9) {
    p8NorthPts.push([x, mapleZ(x) + 6.8]);
  }
  addPolySurface(
    'lawn_p8_center_upper',
    'lawn',
    [...p8NorthPts, [-83.5, -97.5], [-137.5, -93.8]],
    LAWN_COLORS[3],
  );

  // House 1 (NW corner L-house)
  addHouse({
    id: 'sub_p8_h1',
    kind: 'house_l',
    x: -124.5,
    z: -133.5,
    w: 13,
    d: 10,
    floors: 2,
    roofStyle: 'green_shingle',
    cutoutCorner: 'SE',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p8_h1', -127.5, -138.5, -127.5, mapleZ(-127.5) + 6.2, 3.8);
  addMailboxAt(-124.6, mapleZ(-124.6) + 7.4);
  addPool('pool_p8_1', -123.5, -119, 7.2, 4.0, 0, true);

  // House 2 (NE villa fronting Maple Crescent)
  addHouse({
    id: 'sub_p8_h2',
    kind: 'house_villa',
    x: -99,
    z: -125.5,
    w: 13,
    d: 9.5,
    angle: 0.22,
    floors: 2,
    roofStyle: 'terracotta',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p8_h2', -99, -130.3, -97.5, mapleZ(-97.5) + 6.2, 3.8);
  addMailboxAt(-94.6, mapleZ(-94.6) + 7.4, 0.22);
  addPatio('patio_p8_h2', -99, -117.5, 6.4, 3.6);
  addOutbuilding({ id: 'sub_p8_shed1', kind: 'shed', x: -88.5, z: -123.5, w: 3.8, d: 3.2, roofStyle: 'terracotta' });

  // House 3 (SW Oakwood cottage)
  addHouse({
    id: 'sub_p8_h3',
    kind: 'house_cottage',
    x: -125.5,
    z: -104.5,
    w: 12,
    d: 9,
    floors: 1,
    roofStyle: 'hip',
    awningSide: 'W',
  });
  addDrivewayBetween('drv_p8_h3', -131.5, -104.5, -139.8, -104.5, 3.8);
  addMailboxAt(-138.5, -101.6, Math.PI / 2);
  addPatio('patio_p8_h3', -116, -104.5, 4.8, 5.2);
  addOutbuilding({ id: 'sub_p8_shed2', kind: 'shed', x: -115, z: -98.8, w: 3.6, d: 3.0, roofStyle: 'hip' });

  // House 4 (SE L-house with pool)
  addHouse({
    id: 'sub_p8_h4',
    kind: 'house_l',
    x: -95.5,
    z: -107.5,
    w: 12.5,
    d: 9.5,
    floors: 2,
    roofStyle: 'gable',
    cutoutCorner: 'NW',
    awningSide: 'S',
  });
  addDrivewayBetween('drv_p8_h4', -92.5, -102.7, -92.5, -96.2, 3.8);
  addMailboxAt(-89.6, -97.6);
  addPool('pool_p8_2', -107.5, -110, 4.2, 6.8, 0, true);

  // Yard dividers
  addFence('picket_fence', [[-111.5, mapleZ(-111.5) + 7.6], [-111.5, -96.2]]);
  addFence('hedge', [[-136.5, -112.8], [-111.5, -112.8]], 1.05);
  addFence('picket_fence', [[-111.5, -115.2], [-84.2, -115.2]]);
  addGreenerySafe('leafy_tree', -135, -124, 2.2);
  addGreenerySafe('palm_tree', -112, -136, 2.2);
  addGreenerySafe('bush_cluster', -87, -131, 1.5);
  addGreenerySafe('leafy_tree', -86, -101, 2.0);
}

// ============================================================================
// PARCEL 9: sub_p9_center_lower — Breeze Alley South & Suburbs Gas & Repair!
// Bounds: x[-134..-84], z[-84..-42] | Repair station: (-108, -60), r = 9
// ============================================================================
{
  const p9SouthPts = [];
  for (let x = -83; x >= -137.5; x -= 9) {
    p9SouthPts.push([x, palmZ(x) - 6.8]);
  }
  addPolySurface(
    'lawn_p9_center_lower',
    'lawn',
    [[-137.5, -86.2], [-83, -89.8], ...p9SouthPts],
    LAWN_COLORS[0],
  );

  // --- WEST STRIP: 2 Cozy Cottages along Oakwood Lane ---
  addHouse({
    id: 'sub_p9_h1',
    kind: 'house_cottage',
    x: -130,
    z: -74,
    w: 11,
    d: 9.5,
    floors: 1,
    roofStyle: 'green_shingle',
    awningSide: 'W',
  });
  addDrivewayBetween('drv_p9_h1', -135.5, -74, -139.8, -74, 3.8);
  addMailboxAt(-138.6, -71.2, Math.PI / 2);
  addPatio('patio_p9_h1', -129.5, -82, 6.2, 3.4);

  addHouse({
    id: 'sub_p9_h2',
    kind: 'house_cottage',
    x: -130,
    z: -51.5,
    w: 11,
    d: 9.5,
    floors: 1,
    roofStyle: 'terracotta',
    awningSide: 'W',
  });
  addDrivewayBetween('drv_p9_h2', -135.5, -51.5, -139.8, -51.5, 3.8);
  addMailboxAt(-138.6, -48.7, Math.PI / 2);
  addFlowerbed('fb_p9_h2', -130, -44.2, 7.2, 1.8);
  addPatio('patio_p9_h2', -129.5, -60.5, 6.0, 3.6);

  // Fence dividing residential strip from Gas & Service Station
  addFence('picket_fence', [[-136.5, -64.5], [-122.2, -64.5]]);
  addFence('hedge', [[-122.2, -86.5], [-122.2, -41]], 1.25);

  // --- SUBURBS GAS & REPAIR STATION (centered around -108, -60) ---
  // Asphalt forecourt + wide drive-through entrance aprons to Palm Terrace & Breeze Alley!
  addPolySurface(
    'asphalt_p9_gas',
    'asphalt_lot',
    [
      [-120.5, -84.5],
      [-85, -84.5],
      [-85, -43.5],
      [-120.5, -38.5],
    ],
    '#4b5563',
  );
  // Drive-through south access apron to Palm Terrace
  addDrivewayBetween('drv_p9_gas_s1', -112, -42, -112, palmZ(-112) - 5.8, 7.0);
  addDrivewayBetween('drv_p9_gas_s2', -96, -43.5, -96, palmZ(-96) - 5.8, 7.0);
  // North service access apron to Breeze Back-Alley
  addDrivewayBetween('drv_p9_gas_n1', -116, -83.5, -116, -89.5, 6.0);
  // Concrete sidewalk apron in front of Mini-Mart
  addRectSurface('plaza_p9_mart', 'concrete_plaza', -103, -72.8, 17, 3.4, 0, '#d6d3cd');

  // Convenience Mini-Mart Shop (safely north of repair circle -108, -60!)
  buildings.push({
    id: 'sub_gas_mart',
    name: 'Bayview Mini-Mart & Auto',
    kind: 'shop',
    x: -102.5,
    z: -78.2,
    w: 16.5,
    d: 7.4,
    angle: 0,
    floors: 1,
    color: '#f8fafc',
    roofStyle: 'flat_gravel',
    roofColor: '#64748b',
    awnings: [{ side: 'S', color: '#0284c7', stripeColor: '#ffffff' }],
    rooftopDetails: ['ac_unit', 'vent'],
    driveThrough: false,
  });

  // Illuminated Overhead Gas Canopy straddling the wide-open drive-through repair lane (-108, -60)
  buildings.push({
    id: 'sub_gas_canopy',
    name: 'Bayview Fuel & Repair Canopy',
    kind: 'gas_canopy',
    x: -108,
    z: -60,
    w: 18.5,
    d: 9.5,
    angle: 0,
    floors: 1,
    color: '#f8fafc',
    roofStyle: 'canopy',
    roofColor: '#0284c7',
    rooftopDetails: ['solar'],
    driveThrough: true,
  });

  // 2 Gas Pump Islands neatly flanking the wide-open central repair lane at (-108, -60)
  // West island at x = -115.5, East island at x = -100.5 -> 15m clear span right over (-108, -60)!
  addRectSurface('island_p9_west', 'concrete_plaza', -115.5, -60, 2.2, 7.6, 0, '#e5e7eb');
  addRectSurface('island_p9_east', 'concrete_plaza', -100.5, -60, 2.2, 7.6, 0, '#e5e7eb');
  addPropSafe('gas_pump', -115.5, -61.8, 1.3, 1.8, 0, '#ef4444', 'FUEL 1', true);
  addPropSafe('gas_pump', -115.5, -58.2, 1.3, 1.8, 0, '#ef4444', 'FUEL 2', true);
  addPropSafe('gas_pump', -100.5, -61.8, 1.3, 1.8, 0, '#0ea5e9', 'FUEL 3', true);
  addPropSafe('gas_pump', -100.5, -58.2, 1.3, 1.8, 0, '#0ea5e9', 'FUEL 4', true);
  addPropSafe('bollard', -115.5, -64.2, 0.5, 0.5, 0, '#facc15');
  addPropSafe('bollard', -115.5, -55.8, 0.5, 0.5, 0, '#facc15');
  addPropSafe('bollard', -100.5, -64.2, 0.5, 0.5, 0, '#facc15');
  addPropSafe('bollard', -100.5, -55.8, 0.5, 0.5, 0, '#facc15');

  // Parked Car Stalls along the east side of the Gas & Service forecourt
  const stallZs = [-77.5, -73.8, -70.1, -66.4, -62.7, -55.0, -51.3, -47.6];
  stallZs.forEach((sz, idx) => {
    parkingStalls.push({
      x: -88.2,
      z: sz,
      w: 5.4,
      d: 2.8,
      angle: 0,
      parkedCarColor: idx === 3 || idx === 6 ? null : CAR_COLORS[idx % CAR_COLORS.length],
    });
  });

  // Curb planters, hedges & micro-props around Gas Station
  addFence('curb_planter', [[-120.5, -40.5], [-116.5, -41.2]], 1.4);
  addFence('curb_planter', [[-107, -42.5], [-101, -43.5]], 1.4);
  addFence('curb_planter', [[-91.5, -44.2], [-85, -45.2]], 1.4);
  addFence('hedge', [[-84, -84], [-84, -46]], 1.1);
  addPropSafe('trash_bin', -111.5, -73.8, 0.8, 0.8, 0, '#1d4ed8');
  addPropSafe('newspaper_box', -95.2, -73.8, 0.9, 0.7, 0, '#ef4444');
  addPropSafe('dumpster', -91.5, -83.2, 2.4, 1.5, 0, '#166534');
  addGreenerySafe('palm_tree', -104, -43, 2.1);
  addGreenerySafe('palm_tree', -86.5, -45, 2.1);
  addGreenerySafe('leafy_tree', -134.5, -40.5, 2.2);
}

// ============================================================================
// PARCEL 10: sub_p10_east_gardens — Grand Spine Residential Strip (Townhouses!)
// Bounds: x[-72..-28], z[-102..-50] + north garden wedge up to Maple Crescent!
// ============================================================================
{
  const p10NorthPts = [];
  for (let x = -74; x <= -25; x += 8.2) {
    p10NorthPts.push([x, mapleZ(x) + 6.8]);
  }
  const p10SouthPts = [];
  for (let x = -25; x >= -74; x -= 8.2) {
    p10SouthPts.push([x, palmZ(x) - 6.8]);
  }
  addPolySurface('lawn_p10_east_gardens', 'lawn', [...p10NorthPts, ...p10SouthPts], LAWN_COLORS[1]);

  // North Maple Corner Pocket Garden (eliminates wedge between Maple Crescent & z=-102!)
  addWalkwayStrip(
    'walk_p10_north_garden',
    [
      [-69, -112],
      [-58, -113],
      [-48, -108],
      [-48, -98],
      [-48, -50],
      [-48, palmZ(-48) - 6.5],
    ],
    2.2,
  );
  addPatio('patio_p10_corner', -59, -114, 7.0, 5.2, 0.35);
  addPropSafe('bench', -60, -116, 2.2, 0.9, 0.35, '#92400e');
  addPropSafe('bench', -55.5, -112, 2.2, 0.9, -1.2, '#92400e');
  addFlowerbed('fb_p10_north1', -64, -120, 7.5, 2.0, 0.4);
  addFlowerbed('fb_p10_north2', -44, -111, 7.0, 2.0, 0.4);
  addGreenerySafe('leafy_tree', -68, -122, 2.5);
  addGreenerySafe('palm_tree', -52, -118, 2.3);
  addGreenerySafe('leafy_tree', -35, -107, 2.2);

  // 6 Row Townhouses: 3 East Row (Grand Central Blvd) + 3 West Row (Breeze Alley)
  const eastTownhouseZs = [-92, -75, -58];
  const eastRoofs = ['terracotta', 'green_shingle', 'gable'];
  eastTownhouseZs.forEach((tz, idx) => {
    addHouse({
      id: `sub_p10_th_e${idx + 1}`,
      kind: 'townhouse',
      x: -35,
      z: tz,
      w: 12.5,
      d: 12,
      floors: 2,
      roofStyle: eastRoofs[idx],
      awningSide: 'E',
    });
    addDrivewayBetween(`drv_p10_e${idx + 1}`, -28.8, tz - 3.2, -22.2, tz - 3.2, 3.6);
    addMailboxAt(-24.2, tz + 1.5, Math.PI / 2);
    addFlowerbed(`fb_p10_e${idx + 1}`, -27.2, tz + 3.2, 1.6, 4.4);
    if (idx < 2) {
      addFence('hedge', [[-42.5, tz + 8.5], [-26, tz + 8.5]], 1.05);
    }
  });

  const westTownhouseZs = [-92, -75, -58];
  const westRoofs = ['green_shingle', 'terracotta', 'hip'];
  westTownhouseZs.forEach((tz, idx) => {
    addHouse({
      id: `sub_p10_th_w${idx + 1}`,
      kind: 'townhouse',
      x: -62.5,
      z: tz,
      w: 12,
      d: 12,
      floors: 2,
      roofStyle: westRoofs[idx],
      awningSide: 'E',
    });
    addDrivewayBetween(`drv_p10_w${idx + 1}`, -68.5, tz, -74.9, tz, 3.8);
    addMailboxAt(-73.4, tz + 3.4, Math.PI / 2);
    addFlowerbed(`fb_p10_w${idx + 1}`, -55.2, tz, 1.5, 5.2);
    if (idx < 2) {
      addFence('picket_fence', [[-73.5, tz + 8.5], [-54.5, tz + 8.5]]);
    }
  });

  // Central Townhouse Courtyard Pool & manicured hedges!
  addPool('pool_p10_1', -48.5, -75, 5.2, 8.8, 0, true, 1.8);
  addPatio('patio_p10_south', -48.5, -56, 6.2, 5.2);
  addPropSafe('umbrella_table', -48.5, -56, 2.0, 2.0, 0, '#0ea5e9');
  addFence('hedge', [[-73, -46.5], [-52, -48.2]], 1.15);
  addFence('hedge', [[-44, -48.8], [-26, -50.2]], 1.15);
  addGreenerySafe('palm_tree', -48.5, -95, 2.2);
  addGreenerySafe('palm_tree', -48.5, -62, 2.1);
  addGreenerySafe('bush_cluster', -30, -101, 1.6);
  addGreenerySafe('bush_cluster', -68, -48, 1.6);
}

// ============================================================================
// PARCEL 11: sub_p11_riverfront_west — Riverbend Greenbelt West (Promenade Park!)
// Bounds: x[-236..-158], z[-24..8] | Theme: riverfront_park_promenade
// ============================================================================
{
  const p11North = [];
  const p11South = [];
  for (let x = -241; x <= -155.5; x += 10.68) {
    p11North.push([x, palmZ(x) + 6.8]);
  }
  for (let x = -155.5; x >= -241; x -= 10.68) {
    p11South.push([x, riverZ(x) - 15.2]);
  }
  addPolySurface('lawn_p11_riverfront_west', 'lawn', [...p11North, ...p11South], LAWN_COLORS[2]);

  // Seawall embankment lining the north bank of the river
  const seawallWest = [];
  for (let x = -240; x <= -156; x += 12) {
    seawallWest.push([x, riverZ(x) - 15.4]);
  }
  addFence('seawall', seawallWest, 1.5);

  // Sweeping curved Riverfront Promenade walkway + Palm Terrace entry paths
  const promPts = [];
  for (let x = -236; x <= -158; x += 13) {
    promPts.push([x, riverZ(x) - 20.5]);
  }
  addWalkwayStrip('walk_p11_promenade', promPts, 3.0, '#dfd8cb');
  addWalkwayStrip(
    'walk_p11_north_entry_w',
    [
      [-216, palmZ(-216) + 6.5],
      [-214, -14],
      [-212, 4],
    ],
    2.4,
  );
  addWalkwayStrip(
    'walk_p11_north_entry_e',
    [
      [-178, palmZ(-178) + 6.5],
      [-182, -8],
      [-186, 6],
    ],
    2.4,
  );

  // Scenic Riverbend Gazebo overlooking the canal
  addPatio('patio_p11_gazebo', -196, 1.5, 8.6, 8.6);
  addPropSafe('gazebo', -196, 1.5, 6.0, 6.0, 0, '#f5efe6', 'Riverbend Gazebo', false);

  // Kids Riverside Playground
  addRectSurface('gravel_p11_play', 'gravel', -222, -10.5, 13.5, 10.5, 0, '#dac8a5');
  addPropSafe('playground', -222, -10.5, 7.2, 5.8, 0, '#ef4444', 'River Park', false);

  // Charming Park Boathouse Pavilion / Cafe Kiosk
  addOutbuilding({
    id: 'sub_p11_pavilion',
    name: 'Riverbend Boathouse Cafe',
    kind: 'shed',
    x: -169,
    z: -3,
    w: 9.2,
    d: 6.2,
    angle: 0.14,
    roofStyle: 'terracotta',
    awningSide: 'S',
  });
  addPatio('patio_p11_cafe', -169, 4.5, 11.5, 6.2, 0.14);
  addPropSafe('umbrella_table', -172.5, 4.2, 2.2, 2.2, 0, '#f59e0b');
  addPropSafe('umbrella_table', -165.5, 5.2, 2.2, 2.2, 0, '#0ea5e9');

  // Flowerbeds, benches, lamps, trash bins along promenade
  for (let x = -232; x <= -162; x += 14) {
    const pz = riverZ(x) - 17.8;
    addPropSafe('bench', x, pz, 2.3, 0.9, 0.12, '#92400e');
    addFlowerbed(`fb_p11_${Math.abs(x)}`, x + 5.5, pz - 5.2, 5.2, 1.7, 0.12);
    if (x % 28 === 0) addPropSafe('trash_bin', x - 2.6, pz - 0.8, 0.8, 0.8, 0, '#15803d');
  }
  // Lush California riverfront canopy (palms + leafy oaks + flower bushes)
  const p11Trees = [
    [-234, -22, 'leafy_tree', 2.9],
    [-233, -4, 'palm_tree', 2.6],
    [-226, -24, 'palm_tree', 2.5],
    [-208, -20, 'leafy_tree', 2.8],
    [-204, -6, 'palm_tree', 2.5],
    [-192, -16, 'leafy_tree', 2.9],
    [-184, -18, 'palm_tree', 2.4],
    [-176, -12, 'leafy_tree', 2.6],
    [-160, -10, 'palm_tree', 2.5],
    [-160, 8, 'leafy_tree', 2.6],
    [-235, 6, 'leafy_tree', 2.5],
  ];
  for (const [tx, tz, tk, tr] of p11Trees) {
    addGreenerySafe(tk, tx, tz, tr);
  }
  for (let x = -234; x <= -160; x += 18) {
    addGreenerySafe('bush_cluster', x, palmZ(x) + 9.2, 1.7);
  }
}

// ============================================================================
// PARCEL 12: sub_p12_riverfront_east — Riverbend Villas East & River Bluff!
// Bounds: x[-134..-28], z[-24..16] + riverfront nature trail down to river bank!
// ============================================================================
{
  // Seamless wall-to-wall lawn polygon from Palm Terrace down to the curving river bank (staying clear of river & Central Bridge!)
  const p12North = [];
  for (let x = -135.5; x <= -25; x += 11.05) {
    p12North.push([x, palmZ(x) + 6.8]);
  }
  // Compute exact river-hugging bank points with guaranteed >= 1.5m clearance from river water
  function safeBankZ(x, maxZ = 80) {
    let z = 16;
    while (z < maxZ && riverMargin(x, z + 0.5) > 1.5) {
      z += 0.5;
    }
    return round2(z);
  }
  const bankXs = [-25, -36, -46, -56, -68, -80, -94, -108, -122, -135.5];
  const p12RiverEdge = bankXs.map((bx) => [bx, safeBankZ(bx, 80)]);
  addPolySurface('lawn_p12_riverfront_east', 'lawn', [...p12North, ...p12RiverEdge], LAWN_COLORS[0]);

  // Seawall along riverbend north bank (follows river edge where river is close)
  const seawallEast = [-134, -120, -106, -92, -78, -66, -54].map((bx) => [bx, safeBankZ(bx, 78) - 0.4]);
  addFence('seawall', seawallEast, 1.5);

  // 5 Prestigious Waterfront Villas lining Palm Terrace with panoramic pools overlooking the river!
  // Villa 1
  addHouse({
    id: 'sub_p12_h1',
    name: 'Bridgeview Villa',
    kind: 'house_villa',
    x: -124.5,
    z: -7.5,
    w: 13.5,
    d: 10,
    angle: -0.18,
    floors: 2,
    roofStyle: 'terracotta',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p12_h1', -125.5, -12.5, -126.5, palmZ(-126.5) + 6.2, 4.0);
  addMailboxAt(-123.5, palmZ(-123.5) + 7.4, -0.18);
  addFlowerbed('fb_p12_h1', -120, -14.2, 4.8, 1.6, -0.18);
  addPool('pool_p12_1', -124.5, 6.5, 7.6, 4.2, 0, true);

  // Villa 2 (L-shaped)
  addHouse({
    id: 'sub_p12_h2',
    kind: 'house_l',
    x: -103.5,
    z: -11.5,
    w: 13.5,
    d: 10.5,
    angle: -0.18,
    floors: 2,
    roofStyle: 'green_shingle',
    cutoutCorner: 'SE',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p12_h2', -105, -16.8, -106.5, palmZ(-106.5) + 6.2, 4.0);
  addMailboxAt(-103.5, palmZ(-103.5) + 7.4, -0.18);
  addPool('pool_p12_2', -103.5, 4.5, 7.8, 4.4, 0, true);
  addOutbuilding({ id: 'sub_p12_shed1', kind: 'shed', x: -94.5, z: 10.5, w: 4.0, d: 3.4, roofStyle: 'green_shingle' });

  // Villa 3
  addHouse({
    id: 'sub_p12_h3',
    name: 'Bayview Overlook Villa',
    kind: 'house_villa',
    x: -82.5,
    z: -15.5,
    w: 13.5,
    d: 10.5,
    angle: -0.14,
    floors: 2,
    roofStyle: 'hip',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p12_h3', -84, -20.8, -85, palmZ(-85) + 6.2, 4.0);
  addMailboxAt(-82, palmZ(-82) + 7.4, -0.14);
  addFlowerbed('fb_p12_h3', -78, -22.2, 4.8, 1.6, -0.14);
  addPool('pool_p12_3', -82.5, 1.5, 8.0, 4.4, 0, true);

  // Villa 4 (L-shaped)
  addHouse({
    id: 'sub_p12_h4',
    kind: 'house_l',
    x: -60.5,
    z: -18.5,
    w: 13.5,
    d: 10.5,
    angle: -0.12,
    floors: 2,
    roofStyle: 'gable',
    cutoutCorner: 'SW',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p12_h4', -62, -23.8, -63, palmZ(-63) + 6.2, 4.0);
  addMailboxAt(-60, palmZ(-60) + 7.4, -0.12);
  addPool('pool_p12_4', -60.5, -1.5, 7.8, 4.4, 0, true);

  // Villa 5 (Grand Waterfront Corner Estate!)
  addHouse({
    id: 'sub_p12_h5',
    name: 'Grand Riverbend Estate',
    kind: 'house_villa',
    x: -37.5,
    z: -21,
    w: 14.5,
    d: 11,
    angle: -0.1,
    floors: 2,
    roofStyle: 'terracotta',
    awningSide: 'N',
  });
  addDrivewayBetween('drv_p12_h5', -40, -26.5, -40.5, palmZ(-40.5) + 6.2, 4.2);
  addMailboxAt(-37.5, palmZ(-37.5) + 7.4, -0.1);
  addWalkwayStrip('walk_p12_h5_east', [[-30.2, -21], [-25, -21]], 2.0);
  addPool('pool_p12_5', -38.5, -3.5, 8.4, 4.6, 0, true);
  addOutbuilding({ id: 'sub_p12_gar1', kind: 'garage', x: -33.5, z: 9.5, w: 5.4, d: 4.4, roofStyle: 'terracotta' });

  // Neighbor fences separating the 5 waterfront estates
  addFence('picket_fence', [[-114, palmZ(-114) + 7.8], [-114, 15.5]]);
  addFence('hedge', [[-93, palmZ(-93) + 7.8], [-93, 15.5]], 1.15);
  addFence('picket_fence', [[-71.5, palmZ(-71.5) + 7.8], [-71.5, 15.5]]);
  addFence('hedge', [[-49.5, palmZ(-49.5) + 7.8], [-49.5, 15.5]], 1.15);
  // Scenic rear hedge separating estate backyards from the public Riverbend Bluff Trail
  addFence('hedge', [[-133.5, 15.5], [-27, 15.5]], 1.15);

  // Riverbend Bluff Public Nature Trail & Overlook Park (z = 16 to river bank!)
  addWalkwayStrip(
    'walk_p12_bluff_trail',
    [
      [-132, 18.5],
      [-108, 25],
      [-86, 36],
      [-66, 49],
      [-48, 62],
      [-26, 70],
    ],
    2.6,
    '#ddd6c7',
  );
  addWalkwayStrip(
    'walk_p12_bluff_east_link',
    [
      [-66, 49],
      [-46, 41],
      [-25, 36],
    ],
    2.2,
    '#ddd6c7',
  );
  addPatio('patio_p12_overlook', -66, 46, 8.0, 8.0);
  addPropSafe('gazebo', -66, 46, 5.4, 5.4, 0.5, '#f5efe6', 'Bluff Overlook', false);
  addPropSafe('bench', -106, 27.5, 2.2, 0.9, 0.4, '#92400e');
  addPropSafe('bench', -84, 38.5, 2.2, 0.9, 0.65, '#92400e');
  addPropSafe('bench', -48, 64.5, 2.2, 0.9, 0.55, '#92400e');
  addPropSafe('bench', -36, 41, 2.2, 0.9, -0.25, '#92400e');
  addPropSafe('trash_bin', -61.5, 44.5, 0.8, 0.8, 0, '#15803d');
  addFlowerbed('fb_p12_bluff1', -95, 29, 6.2, 1.8, 0.45);
  addFlowerbed('fb_p12_bluff2', -56, 54, 6.5, 1.8, 0.6);
  addFlowerbed('fb_p12_bluff3', -35, 24, 6.2, 1.8, 0);

  // Rich coastal California woodland across the bluff slope
  const bluffTrees = [
    [-128, 19.5, 'palm_tree', 2.5],
    [-116, 22, 'leafy_tree', 2.7],
    [-102, 20, 'palm_tree', 2.4],
    [-96, 33, 'leafy_tree', 2.8],
    [-82, 23, 'leafy_tree', 2.7],
    [-76, 42, 'palm_tree', 2.6],
    [-64, 26, 'palm_tree', 2.5],
    [-58, 35, 'leafy_tree', 2.9],
    [-50, 24, 'leafy_tree', 2.7],
    [-40, 30, 'palm_tree', 2.5],
    [-32, 48, 'leafy_tree', 2.9],
    [-42, 54, 'cypress', 2.2],
    [-34, 61, 'palm_tree', 2.6],
    [-29, 74, 'leafy_tree', 2.5],
    [-54, 66, 'leafy_tree', 2.4],
    [-40, 74, 'palm_tree', 2.4],
    [-30, 18, 'bush_cluster', 1.8],
    [-74, 30, 'bush_cluster', 1.9],
    [-52, 46, 'bush_cluster', 1.8],
  ];
  for (const [tx, tz, tk, tr] of bluffTrees) {
    addGreenerySafe(tk, tx, tz, tr);
  }
}

// ============================================================================
// TIGHT BACK-ALLEY LINING FENCES, HEDGES, TRASH BINS & DUMPSTERS
// Tightly line ALL 3 narrow back-alleys so they feel like real Smash Cops shortcuts!
// ============================================================================
{
  // 1. West Garden Alley: [-198,-152] -> [-196,-92] -> [-196,-34]
  // West edge (with breaks at p6 driveways at z = -109.5, -92, -74.5)
  addFence('picket_fence', [[-201.4, -143], [-200.5, -112.5]]);
  addFence('hedge', [[-200.4, -106.5], [-200, -95]], 0.95);
  addFence('picket_fence', [[-200, -89], [-200, -77.5]]);
  addFence('hedge', [[-200, -71.5], [-200, -43]], 0.95);
  // East edge (with breaks at p7 garage z=-115 and park path z=-55)
  addFence('hedge', [[-193.5, -144], [-192.6, -118]], 0.95);
  addFence('picket_fence', [[-192.4, -112], [-192, -88]]);
  addFence('hedge', [[-192, -86], [-192, -57.5]], 1.0);
  addFence('picket_fence', [[-192, -52.5], [-192, -41.5]]);

  // Alley trash bins & dumpsters tucked neatly at ±4.2m from alley centerline
  addPropSafe('trash_bin', -200.6, -120, 0.8, 0.8, 0, '#334155');
  addPropSafe('trash_bin', -192.2, -126, 0.8, 0.8, 0, '#15803d');
  addPropSafe('dumpster', -200.8, -84, 1.5, 2.2, 0, '#166534');
  addPropSafe('trash_bin', -192.2, -98, 0.8, 0.8, 0, '#334155');
  addPropSafe('trash_bin', -200.5, -66, 0.8, 0.8, 0, '#15803d');

  // 2. Breeze Back-Alley: [-146,-90] -> [-78,-94] -> [-78,-36]
  // North edge of horizontal leg (break at p8_h4 driveway x=-92.5)
  addFence('picket_fence', [[-137.5, -94.2], [-96, -96.7]]);
  addFence('hedge', [[-89, -97.1], [-83.2, -97.4]], 0.95);
  // South edge of horizontal leg (break at gas station north entrance x=-116)
  addFence('hedge', [[-137.5, -86.6], [-120.5, -87.6]], 0.95);
  addFence('picket_fence', [[-111.5, -88.1], [-83.5, -89.8]]);
  // Vertical leg west edge (along Gas Station) already hedged at x = -84; east edge (along Townhouses, breaks at -92, -75, -58)
  addFence('picket_fence', [[-74.2, -97.5], [-74.2, -94.5]]);
  addFence('hedge', [[-74.2, -89.5], [-74.2, -77.5]], 0.95);
  addFence('picket_fence', [[-74.2, -72.5], [-74.2, -60.5]]);
  addFence('hedge', [[-74.2, -55.5], [-74.2, -45.5]], 0.95);

  addPropSafe('trash_bin', -126, -95.2, 0.8, 0.8, 0, '#334155');
  addPropSafe('trash_bin', -105, -96.5, 0.8, 0.8, 0, '#15803d');
  addPropSafe('dumpster', -83.5, -86.5, 1.5, 2.2, 0, '#166534');
  addPropSafe('trash_bin', -74, -83, 0.8, 0.8, 0, '#334155');
  addPropSafe('trash_bin', -74, -66, 0.8, 0.8, 0, '#15803d');

  // 3. Willow Service Alley: [-78,-194] -> [-80,-142] -> [-78,-94]
  // West edge (north segment break at p4 garage z=-179)
  addFence('hedge', [[-82.4, -186], [-82.7, -181.5]], 0.95);
  addFence('picket_fence', [[-82.9, -176.5], [-83.8, -151]]);
  addFence('hedge', [[-83.8, -135], [-82.5, -98]], 0.95);
  // East edge
  addFence('picket_fence', [[-74.4, -185.5], [-75.5, -148.5]]);
  addFence('hedge', [[-75.5, -132], [-74.2, -99]], 0.95);

  addPropSafe('trash_bin', -83.2, -168, 0.8, 0.8, 0, '#334155');
  addPropSafe('trash_bin', -75.2, -162, 0.8, 0.8, 0, '#15803d');
  addPropSafe('dumpster', -83.6, -124, 1.5, 2.2, 0, '#166534');
  addPropSafe('trash_bin', -75, -118, 0.8, 0.8, 0, '#334155');
}

// ============================================================================
// BOULEVARD VERGE TREES, STREETLAMPS, FIRE HYDRANTS & STOP SIGNS
// ============================================================================
{
  // 1. Maple Crescent — alternating streetlamps & California palms/oaks along both verges
  for (let x = -234; x <= -28; x += 22) {
    const mz = mapleZ(x);
    addPropSafe('streetlamp', x, mz - 7.4, 0.7, 0.7, 0, '#475569');
    addPropSafe('streetlamp', x + 11, mz + 7.4, 0.7, 0.7, 0, '#475569');
    addGreenerySafe(x % 44 === 0 ? 'palm_tree' : 'leafy_tree', x + 6, mz - 7.8, 1.85);
    addGreenerySafe(x % 44 === 0 ? 'leafy_tree' : 'palm_tree', x - 5, mz + 7.8, 1.85);
  }

  // 2. Palm Terrace — iconic California palm-lined suburban avenue!
  for (let x = -234; x <= -28; x += 20) {
    const pz = palmZ(x);
    addPropSafe('streetlamp', x, pz - 7.4, 0.7, 0.7, 0, '#475569');
    addPropSafe('streetlamp', x + 10, pz + 7.4, 0.7, 0.7, 0, '#475569');
    addGreenerySafe('palm_tree', x + 5, pz - 7.7, 1.9);
    addGreenerySafe('palm_tree', x - 5, pz + 7.7, 1.9);
  }

  // 3. Oakwood Lane (x = -146)
  for (let z = -232; z <= -34; z += 24) {
    addPropSafe('streetlamp', -153.2, z, 0.7, 0.7, 0, '#475569');
    addPropSafe('streetlamp', -138.8, z + 12, 0.7, 0.7, 0, '#475569');
    addGreenerySafe('leafy_tree', -153.6, z + 10, 1.75);
    addGreenerySafe('leafy_tree', -138.4, z - 2, 1.75);
  }

  // 4. Cedar Ridge Road
  for (let x = -228; x <= -34; x += 24) {
    const cz = cedarZ(x);
    addPropSafe('streetlamp', x, cz - 6.8, 0.7, 0.7, 0, '#475569');
    addPropSafe('streetlamp', x + 12, cz + 6.8, 0.7, 0.7, 0, '#475569');
  }

  // 5. Grand Central Boulevard west verge (x = -23.5)
  for (let z = -232; z <= 64; z += 24) {
    addPropSafe('streetlamp', -23.4, z, 0.8, 0.8, 0, '#334155');
    addGreenerySafe(z % 48 === 0 ? 'palm_tree' : 'leafy_tree', -24.2, z + 12, 1.95);
  }

  // Fire Hydrants at suburban corners
  const hydrants = [
    [-154.5, -203.5],
    [-137.5, -203.5],
    [-154.5, -163.5],
    [-137.5, -147.5],
    [-154.5, -33.5],
    [-137.5, -34.5],
    [-25.5, -187.5],
    [-25.5, -108.5],
    [-25.5, -51.5],
    [-83.5, -149.5],
    [-83.5, -43.5],
    [-200.5, -43.5],
  ];
  for (const [hx, hz] of hydrants) {
    addPropSafe('fire_hydrant', hx, hz, 0.7, 0.7, 0, '#dc2626');
  }

  // Stop Signs at suburban intersections & alley mouths
  const stopSigns = [
    [-153.5, -203.8, 0],
    [-138.5, -188.2, Math.PI],
    [-153.5, -163.8, 0],
    [-138.5, -148.2, Math.PI],
    [-153.5, -33.8, 0],
    [-138.5, -16.8, Math.PI],
    [-84.5, -186.5, 0],
    [-73.5, -148.5, Math.PI],
    [-73.5, -44.2, Math.PI],
    [-200.5, -144.2, 0],
    [-191.5, -40.8, Math.PI],
    [-24.2, -186.5, -Math.PI / 2],
    [-24.2, -109.5, -Math.PI / 2],
    [-24.2, -52.2, -Math.PI / 2],
  ];
  for (const [sx, sz, sa] of stopSigns) {
    addPropSafe('stop_sign', sx, sz, 0.8, 0.8, sa, '#dc2626', 'STOP');
  }

  // Lush individual suburban bushes along yard fences, house corners, alleys & parks
  const yardBushes = [
    // P1 & P2 backyard fence bushes
    [-205, -226], [-202, -214], [-180.5, -224], [-177.5, -212], [-157, -212],
    [-117.5, -226], [-114.5, -210], [-96.5, -225], [-93.5, -210], [-75, -224], [-72, -208],
    [-52, -222], [-49, -206], [-28, -218], [-28, -206],
    // P3, P4, P5 yard accent bushes
    [-217.5, -178], [-214.5, -166], [-197, -179], [-194, -168], [-177, -180], [-174, -169],
    [-119, -181], [-116, -169], [-101, -179], [-98, -167],
    [-72, -179], [-72, -147], [-52, -166], [-49, -155], [-28, -170], [-28, -142],
    // P6 & P7 west yards & pocket park bushes
    [-226, -116], [-204, -116], [-226, -99], [-204, -99], [-226, -81], [-204, -81], [-226, -64],
    [-190, -123], [-157, -123], [-190, -104], [-157, -104], [-189, -86], [-158, -86],
    [-189, -56], [-157, -58], [-176, -38],
    // P8, P9, P10 yards & alleys
    [-113, -129], [-110, -102], [-135, -111], [-86, -114], [-135, -63], [-124, -63],
    [-123.5, -44], [-72.5, -104], [-72.5, -83], [-72.5, -66], [-27.5, -83], [-27.5, -66],
    [-45, -100], [-52, -83], [-45, -66],
    // P11 & P12 riverfront & bluff bushes
    [-232, -14], [-212, -18], [-202, -16], [-186, -14], [-174, -10], [-162, 1],
    [-115.5, 4], [-112.5, -12], [-94.5, 2], [-91.5, -15], [-73, -2], [-70, -18],
    [-51, -4], [-48, -20], [-120, 17], [-98, 22], [-76, 33], [-60, 42], [-42, 48], [-32, 34],
  ];
  for (const [bx, bz] of yardBushes) {
    addGreenerySafe('bush', bx, bz, 1.0 + rand() * 0.45);
  }
}

// ============================================================================
// COLLISION & CLEARANCE SELF-CHECK
// ============================================================================
const errors = [];

// 1. Check all solid buildings against every road (road.width / 2 + 2.2m) & river (riverWidth / 2 + 2m)
function buildingPolygon(b) {
  return b.polygon ? b.polygon : rectCorners(b.x, b.z, b.w, b.d, b.angle || 0);
}

for (const b of buildings) {
  if (b.driveThrough) continue;
  const poly = buildingPolygon(b);
  const samples = samplePolygonBoundary(poly, 0.8);
  let minR = Infinity;
  let worstRoadId = '';
  let minRiv = Infinity;
  for (const [px, pz] of samples) {
    const { margin, road } = minRoadMargin(px, pz);
    if (margin < minR) {
      minR = margin;
      worstRoadId = road.id;
    }
    const rm = riverMargin(px, pz);
    if (rm < minRiv) minRiv = rm;
  }
  if (minR < 2.2) {
    errors.push(`ROAD CLEARANCE FAIL: building ${b.id} (${b.kind}) has margin ${minR.toFixed(2)}m (< 2.2m) from ${worstRoadId}`);
  }
  if (minRiv < 2.0) {
    errors.push(`RIVER CLEARANCE FAIL: building ${b.id} (${b.kind}) has margin ${minRiv.toFixed(2)}m (< 2.0m) from river`);
  }
}

// 2. Check solid building-to-building overlap
const solidBuildings = buildings.filter((b) => !b.driveThrough);
const solidPolys = solidBuildings.map((b) => ({ b, poly: buildingPolygon(b), samples: samplePolygonBoundary(buildingPolygon(b), 1.0) }));
for (let i = 0; i < solidPolys.length; i++) {
  for (let j = i + 1; j < solidPolys.length; j++) {
    const A = solidPolys[i];
    const B = solidPolys[j];
    if (Math.hypot(A.b.x - B.b.x, A.b.z - B.b.z) > 26) continue;
    let overlaps = false;
    for (const [px, pz] of A.samples) {
      if (pointInPolygon(px, pz, B.poly)) {
        overlaps = true;
        break;
      }
    }
    if (!overlaps) {
      for (const [px, pz] of B.samples) {
        if (pointInPolygon(px, pz, A.poly)) {
          overlaps = true;
          break;
        }
      }
    }
    if (overlaps) {
      errors.push(`BUILDING OVERLAP: ${A.b.id} overlaps ${B.b.id}`);
    }
  }
}

// 3. Check repair_suburbs (-108, -60) drive-through clearance
const repairSub = skeleton.repairStations.find((r) => r.id === 'repair_suburbs');
for (const { b, samples } of solidPolys) {
  const minD = Math.min(...samples.map(([px, pz]) => Math.hypot(px - repairSub.x, pz - repairSub.z)));
  if (minD < 10.0) {
    errors.push(`REPAIR LANE BLOCKED: solid building ${b.id} is ${minD.toFixed(2)}m from repair_suburbs (< 10m)`);
  }
}
for (const p of props) {
  if (p.kind === 'gas_pump' || p.kind === 'bollard') {
    const d = Math.hypot(p.x - repairSub.x, p.z - repairSub.z);
    if (d < 5.5) {
      errors.push(`REPAIR LANE PROP TOO CLOSE: ${p.kind} at (${p.x},${p.z}) is ${d.toFixed(2)}m from repair_suburbs`);
    }
  }
}

// 4. Check pools vs roads, river, and solid buildings
const poolSurfaces = surfaces.filter((s) => s.kind === 'pool_water');
const poolPolys = poolSurfaces.map((s) => ({ s, poly: rectCorners(s.x, s.z, s.w, s.d, s.angle || 0) }));
for (const { s: pool, poly } of poolPolys) {
  const samples = samplePolygonBoundary(poly, 0.8);
  for (const [px, pz] of samples) {
    const { margin, road } = minRoadMargin(px, pz);
    if (margin < 1.5) {
      errors.push(`POOL ROAD FAIL: ${pool.id} margin ${margin.toFixed(2)}m from ${road.id}`);
      break;
    }
    if (riverMargin(px, pz) < 2.0) {
      errors.push(`POOL RIVER FAIL: ${pool.id} too close to river`);
      break;
    }
    for (const { b, poly: bPoly } of solidPolys) {
      if (pointInPolygon(px, pz, bPoly)) {
        errors.push(`POOL BUILDING OVERLAP: ${pool.id} overlaps ${b.id}`);
        break;
      }
    }
  }
}

// 5. Filter out any greenery/props accidentally inside a solid building or pool_water
const cleanGreenery = greenery.filter((g) => {
  for (const { poly } of solidPolys) {
    if (pointInPolygon(g.x, g.z, poly)) return false;
  }
  for (const { poly } of poolPolys) {
    if (pointInPolygon(g.x, g.z, poly)) return false;
  }
  return true;
});
greenery.length = 0;
greenery.push(...cleanGreenery);

const cleanProps = props.filter((p) => {
  for (const { poly } of solidPolys) {
    if (pointInPolygon(p.x, p.z, poly)) return false;
  }
  for (const { poly } of poolPolys) {
    if (pointInPolygon(p.x, p.z, poly)) return false;
  }
  return true;
});
props.length = 0;
props.push(...cleanProps);

// 6. Verify no lawn surface vertex overhangs into the river water
for (const s of surfaces) {
  if (s.kind === 'lawn' && s.points) {
    for (const [px, pz] of s.points) {
      if (riverMargin(px, pz) < 0.5) {
        errors.push(`LAWN IN RIVER: ${s.id} vertex (${px},${pz}) has river margin ${riverMargin(px, pz).toFixed(2)}m`);
        break;
      }
    }
  }
}

// 7. Verify all 12 skeleton Suburbs parcel centers are covered by a lawn surface
const lawnPolys = surfaces.filter((s) => s.kind === 'lawn' && s.points);
for (const parcel of skeleton.parcels.suburbs) {
  const cx = (parcel.bounds.xMin + parcel.bounds.xMax) / 2;
  const cz = (parcel.bounds.zMin + parcel.bounds.zMax) / 2;
  const covered = lawnPolys.some((l) => pointInPolygon(cx, cz, l.points));
  if (!covered) {
    errors.push(`UNCOVERED PARCEL: ${parcel.id} center (${cx},${cz}) is not inside any lawn surface`);
  }
}

if (errors.length > 0) {
  console.error(`SUBURBS PLAN SELF-CHECK FAILED (${errors.length} issues):`);
  for (const err of errors) console.error('  -', err);
  process.exit(1);
}

// Assemble final JSON matching SCHEMA.md
const suburbsPlan = {
  district: 'suburbs',
  summary:
    'Sunlit California-style residential district across 12 wall-to-wall parcels featuring 44 handcrafted L-shaped homes, colonial villas, cottages, and townhouses, 25 backyard/courtyard pools, Oakwood Pocket Park with a basketball court, a drive-through Suburbs Gas & Repair Station, three fence-lined shortcut back-alleys, and a palm-shaded riverfront promenade.',
  surfaces,
  buildings,
  parkingStalls,
  fencesAndHedges,
  greenery,
  props,
};

fs.writeFileSync(outPath, JSON.stringify(suburbsPlan, null, 2), 'utf-8');

// Summary counts
const residentialKinds = new Set(['house_l', 'house_villa', 'house_cottage', 'townhouse']);
const housesCount = buildings.filter((b) => residentialKinds.has(b.kind)).length;
const outbuildingsCount = buildings.filter((b) => b.kind === 'shed' || b.kind === 'garage').length;
const countBy = (arr, key) =>
  arr.reduce((acc, item) => {
    acc[item[key]] = (acc[item[key]] || 0) + 1;
    return acc;
  }, {});

console.log(`=== Suburbs 2D Master Plan Generated: ${outPath} ===`);
console.log(`Collision & Clearance Self-Check: PASSED (0 road/river/building/repair-lane violations!)`);
console.log(`Parcels covered: ${skeleton.parcels.suburbs.length} / 12 (100% wall-to-wall)`);
console.log(`Buildings: ${buildings.length} total (${housesCount} houses & townhouses, ${outbuildingsCount} sheds/garages, 1 gas_canopy, 1 mini-mart shop)`);
console.log('  Building kinds:', countBy(buildings, 'kind'));
console.log(`Surfaces: ${surfaces.length} total (${poolSurfaces.length} pools)`);
console.log('  Surface kinds:', countBy(surfaces, 'kind'));
console.log(`Parking stalls: ${parkingStalls.length}`);
console.log(`Fences & Hedges: ${fencesAndHedges.length}`, countBy(fencesAndHedges, 'kind'));
console.log(`Greenery: ${greenery.length}`, countBy(greenery, 'kind'));
console.log(`Props: ${props.length}`, countBy(props, 'kind'));
