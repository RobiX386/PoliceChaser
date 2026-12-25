import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates the ultra-detailed, wall-to-wall 2D Master Plan for Bayview City's DOWNTOWN district.
 * Covers all 9 Downtown parcels (skeleton.parcels.downtown) + Civic Plaza Roundabout central island (96, -78)
 * + seamless sidewalk-to-parcel promenade aprons + complete streetscape props & greenery.
 *
 * Coordinate convention: North = -Z, South = +Z, West = -X, East = +X.
 */

const __dirname = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1');
const skeletonPath = path.join(__dirname, 'skeleton.json');
const outputPath = path.join(__dirname, 'downtown.json');
const skeleton = JSON.parse(fs.readFileSync(skeletonPath, 'utf8'));

const r2 = (n) => Number(n.toFixed(2));
const pt = (x, z) => [r2(x), r2(z)];

// ---------- Geometry Helpers ----------

function rectPoly(x1, z1, x2, z2) {
  return [pt(x1, z1), pt(x2, z1), pt(x2, z2), pt(x1, z2)];
}

function chamferPoly(x1, z1, x2, z2, c = {}) {
  const nw = c.nw || 0;
  const ne = c.ne || 0;
  const se = c.se || 0;
  const sw = c.sw || 0;
  const pts = [];
  if (nw > 0) {
    pts.push(pt(x1, z1 + nw), pt(x1 + nw, z1));
  } else {
    pts.push(pt(x1, z1));
  }
  if (ne > 0) {
    pts.push(pt(x2 - ne, z1), pt(x2, z1 + ne));
  } else {
    pts.push(pt(x2, z1));
  }
  if (se > 0) {
    pts.push(pt(x2, z2 - se), pt(x2 - se, z2));
  } else {
    pts.push(pt(x2, z2));
  }
  if (sw > 0) {
    pts.push(pt(x1 + sw, z2), pt(x1, z2 - sw));
  } else {
    pts.push(pt(x1, z2));
  }
  return pts;
}

function circlePoly(cx, cz, radius, steps = 32) {
  const pts = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push(pt(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius));
  }
  return pts;
}

function arcPts(cx, cz, radius, aStart, aEnd, steps = 12) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const a = aStart + ((aEnd - aStart) * i) / steps;
    pts.push(pt(cx + Math.cos(a) * radius, cz + Math.sin(a) * radius));
  }
  return pts;
}

function ribbonPoly(centerline, halfWidth) {
  const left = [];
  const right = [];
  const n = centerline.length;
  for (let i = 0; i < n; i++) {
    const pPrev = centerline[Math.max(0, i - 1)];
    const pNext = centerline[Math.min(n - 1, i + 1)];
    const dx = pNext[0] - pPrev[0];
    const dz = pNext[1] - pPrev[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    left.push(pt(centerline[i][0] + nx * halfWidth, centerline[i][1] + nz * halfWidth));
    right.push(pt(centerline[i][0] - nx * halfWidth, centerline[i][1] - nz * halfWidth));
  }
  return [...left, ...right.reverse()];
}

function polyBounds(poly) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const [x, z] of poly) {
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

// Helper for Midtown Promenade x at any z in [-56, 22]
function midDiagX(z) {
  const t = (z - -56) / (22 - -56);
  return 96 + (88 - 96) * t;
}

// ---------- Data Collectors ----------

const surfaces = [];
const buildings = [];
const parkingStalls = [];
const fencesAndHedges = [];
const greenery = [];
const props = [];

let surfSeq = 1;
function addSurface(s) {
  const item = {
    id: s.id || `dt_surf_${surfSeq++}`,
    kind: s.kind,
    color: s.color,
  };
  if (s.points) {
    item.points = s.points.map(([x, z]) => pt(x, z));
    const b = polyBounds(item.points);
    item.x = b.x;
    item.z = b.z;
    item.w = b.w;
    item.d = b.d;
    item.angle = 0;
  } else {
    item.x = r2(s.x);
    item.z = r2(s.z);
    item.w = r2(s.w);
    item.d = r2(s.d);
    item.angle = r2(s.angle || 0);
  }
  surfaces.push(item);
}

function addBuilding(b) {
  const item = {
    id: b.id,
    ...(b.name ? { name: b.name } : {}),
    kind: b.kind,
    floors: b.floors,
    color: b.color,
    roofStyle: b.roofStyle,
    roofColor: b.roofColor,
    ...(b.awnings && b.awnings.length ? { awnings: b.awnings } : {}),
    ...(b.rooftopDetails && b.rooftopDetails.length ? { rooftopDetails: b.rooftopDetails } : {}),
    driveThrough: Boolean(b.driveThrough),
  };
  if (b.polygon) {
    item.polygon = b.polygon.map(([x, z]) => pt(x, z));
    const bb = polyBounds(item.polygon);
    item.x = bb.x;
    item.z = bb.z;
    item.w = bb.w;
    item.d = bb.d;
    item.angle = 0;
  } else if (b.radius) {
    item.x = r2(b.x);
    item.z = r2(b.z);
    item.radius = r2(b.radius);
    item.w = r2(b.radius * 2);
    item.d = r2(b.radius * 2);
    item.angle = 0;
  } else {
    item.x = r2(b.x);
    item.z = r2(b.z);
    item.w = r2(b.w);
    item.d = r2(b.d);
    item.angle = r2(b.angle || 0);
  }
  buildings.push(item);
}

function addStall(x, z, angle = 0, parkedCarColor = null, w = 2.8, d = 5.4) {
  const stall = { x: r2(x), z: r2(z), w: r2(w), d: r2(d), angle: r2(angle) };
  if (parkedCarColor) stall.parkedCarColor = parkedCarColor;
  parkingStalls.push(stall);
}

function addFence(kind, points, width = 1.0) {
  fencesAndHedges.push({
    kind,
    width: r2(width),
    points: points.map(([x, z]) => pt(x, z)),
  });
}

function addTree(kind, x, z, radius, color) {
  greenery.push({ kind, x: r2(x), z: r2(z), radius: r2(radius), color });
}

function addProp(kind, x, z, opts = {}) {
  const p = {
    kind,
    x: r2(x),
    z: r2(z),
    w: r2(opts.w ?? 1.2),
    d: r2(opts.d ?? 1.2),
    angle: r2(opts.angle ?? 0),
    ...(opts.color ? { color: opts.color } : {}),
    ...(opts.label ? { label: opts.label } : {}),
    destructible: opts.destructible ?? true,
  };
  props.push(p);
}

const LEAFY_COLORS = ['#438230', '#4f8f37', '#3b762a', '#599b3d', '#346d25'];
const PALM_COLORS = ['#4c9134', '#569c3c', '#45852e'];
const BUSH_COLORS = ['#3d7a2b', '#4b8b34', '#336b24'];
const FLOWER_COLORS = ['#ec4899', '#f59e0b', '#ef4444', '#a855f7', '#fb7185', '#facc15'];
const CAR_COLORS = ['#dc2626', '#2563eb', '#f8fafc', '#334155', '#eab308', '#10b981', '#64748b', '#f97316', '#94a3b8', '#1e293b'];
const CRUISER_COLORS = ['#1e3a8a', '#f8fafc', '#0f172a', '#1d4ed8'];

// ============================================================================
// 1. PARCEL dt_p1_nw_towers — North Financial Quarter (x: 0..82, z: -236..-188)
// ============================================================================
{
  // Wall-to-wall concrete plaza base extending seamlessly to surrounding sidewalks
  addSurface({
    id: 'dt_p1_base_plaza',
    kind: 'concrete_plaza',
    points: rectPoly(-1.2, -239.5, 84.0, -187.2),
    color: '#cfd8e3',
  });
  // Dark slate granite pedestrian arcade cross-paths & central atrium court
  addSurface({
    id: 'dt_p1_arcade_ns',
    kind: 'walkway',
    x: 41, z: -213.5, w: 12, d: 52,
    color: '#e2e8f0',
  });
  addSurface({
    id: 'dt_p1_arcade_ew',
    kind: 'walkway',
    x: 41.4, z: -213, w: 85, d: 9,
    color: '#e2e8f0',
  });
  addSurface({
    id: 'dt_p1_atrium_patio',
    kind: 'patio',
    points: circlePoly(41, -213, 9.5, 24),
    color: '#dbe4ef',
  });
  addSurface({
    id: 'dt_p1_atrium_lawn',
    kind: 'lawn',
    points: circlePoly(41, -213, 4.6, 20),
    color: '#5ca342',
  });
  addSurface({
    id: 'dt_p1_atrium_flower',
    kind: 'flowerbed',
    points: circlePoly(41, -213, 2.6, 16),
    color: '#db7c9c',
  });
  // North green buffer strip along Perimeter Expressway
  addSurface({
    id: 'dt_p1_north_green',
    kind: 'lawn',
    x: 41.4, z: -238.0, w: 83, d: 3.0,
    color: '#57963d',
  });
  // Sidewalk café patio on SW corner
  addSurface({
    id: 'dt_p1_sw_cafe_patio',
    kind: 'patio',
    x: 17, z: -190.2, w: 24, d: 5.5,
    color: '#dfd6c7',
  });

  // --- NW Landmark: Bayview Commerce Tower (Stepped L-Tower + Podium Wing) ---
  addBuilding({
    id: 'dt_p1_commerce_tower',
    name: 'Bayview Commerce Tower',
    kind: 'skyscraper',
    polygon: [
      [2, -235], [22, -235], [22, -225], [34, -225],
      [34, -218], [16, -218], [16, -215], [2, -215],
    ],
    floors: 14,
    color: '#52657a',
    roofStyle: 'stepped_glass',
    roofColor: '#334155',
    awnings: [{ side: 'W', color: '#1d4ed8', stripeColor: '#f8fafc' }],
    rooftopDetails: ['helipad', 'ac_unit', 'antenna', 'skylight'],
  });
  addBuilding({
    id: 'dt_p1_commerce_annex',
    name: 'Commerce North Terrace',
    kind: 'office_stepped',
    polygon: chamferPoly(22.5, -235, 34, -225.5, { ne: 3 }),
    floors: 6,
    color: '#76899e',
    roofStyle: 'flat_gravel',
    roofColor: '#64748b',
    rooftopDetails: ['solar', 'ac_unit'],
  });

  // --- NE Landmark: Apex Financial Center (Chamfered Stepped Skyscraper + Retail Podium) ---
  addBuilding({
    id: 'dt_p1_apex_tower',
    name: 'Apex Financial Center',
    kind: 'skyscraper',
    polygon: [
      [48, -235], [77, -235], [81, -231], [81, -216],
      [62, -216], [62, -223], [48, -223],
    ],
    floors: 12,
    color: '#6b7d91',
    roofStyle: 'stepped_glass',
    roofColor: '#3e5266',
    awnings: [{ side: 'E', color: '#0f766e', stripeColor: '#f8fafc' }],
    rooftopDetails: ['ac_unit', 'skylight', 'antenna', 'solar'],
  });
  addBuilding({
    id: 'dt_p1_apex_retail',
    name: 'Apex Exchange Wing',
    kind: 'office_stepped',
    polygon: chamferPoly(48, -222.5, 61.5, -216, { sw: 2.5 }),
    floors: 4,
    color: '#cbd5e1',
    roofStyle: 'glass_atrium',
    roofColor: '#60a5fa',
    awnings: [{ side: 'S', color: '#dc2626', stripeColor: '#ffffff' }],
    rooftopDetails: ['skylight', 'vent'],
  });

  // --- SW Block: Grand Central Exchange (Chamfered L-Shaped Office & Bistro Row) ---
  addBuilding({
    id: 'dt_p1_central_exchange',
    name: 'Grand Central Exchange',
    kind: 'office_stepped',
    polygon: [
      [2, -208], [34, -208], [34, -194], [25, -194],
      [25, -198], [13, -198], [13, -193], [5, -193], [2, -196],
    ],
    floors: 8,
    color: '#d8cbb8',
    roofStyle: 'flat_gravel',
    roofColor: '#78716c',
    awnings: [
      { side: 'W', color: '#b91c1c', stripeColor: '#fef3c7' },
      { side: 'S', color: '#b91c1c', stripeColor: '#fef3c7' },
    ],
    rooftopDetails: ['ac_unit', 'solar', 'vent'],
  });

  // --- SE Block: Precinct Corner Towers (Chamfered Mid-Rise + Corner Shop) ---
  addBuilding({
    id: 'dt_p1_precinct_plaza_office',
    name: 'Mercantile Trust Building',
    kind: 'office_stepped',
    polygon: chamferPoly(49, -208, 81, -191, { se: 5, nw: 3 }),
    floors: 9,
    color: '#8c9bae',
    roofStyle: 'stepped_glass',
    roofColor: '#475569',
    awnings: [
      { side: 'S', color: '#1e40af', stripeColor: '#ffffff' },
      { side: 'E', color: '#1e40af', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['ac_unit', 'skylight', 'antenna'],
  });

  // Fences/planters & highway hedge screen
  addFence('hedge', [[1, -238.5], [82, -238.5]], 1.4);
  addFence('curb_planter', [[36, -225], [36, -219]], 0.8);
  addFence('curb_planter', [[46, -225], [46, -219]], 0.8);
  addFence('curb_planter', [[36, -206], [36, -195]], 0.8);
  addFence('curb_planter', [[46, -206], [46, -195]], 0.8);

  // Atrium & courtyard greenery + micro-props
  addProp('fountain', 41, -213, { w: 3.4, d: 3.4, color: '#38bdf8', destructible: false });
  addTree('leafy_tree', 36.5, -231, 2.3, LEAFY_COLORS[0]);
  addTree('leafy_tree', 45.5, -231, 2.3, LEAFY_COLORS[1]);
  addTree('leafy_tree', 18, -212, 2.1, LEAFY_COLORS[2]);
  addTree('leafy_tree', 66, -212, 2.1, LEAFY_COLORS[3]);
  addTree('palm_tree', 36.5, -192, 2.2, PALM_COLORS[0]);
  addTree('palm_tree', 45.5, -192, 2.2, PALM_COLORS[1]);
  for (const [bx, bz, c] of [
    [37.2, -217.2, FLOWER_COLORS[0]],
    [44.8, -217.2, FLOWER_COLORS[1]],
    [37.2, -208.8, FLOWER_COLORS[2]],
    [44.8, -208.8, FLOWER_COLORS[3]],
    [6, -212.5, BUSH_COLORS[0]],
    [77, -212.5, BUSH_COLORS[1]],
  ]) {
    addTree(c.startsWith('#3') || c.startsWith('#4') ? 'bush_cluster' : 'flower_bush', bx, bz, 1.3, c);
  }
  // Benches, café umbrella tables, trash bins, newspaper boxes, bollards
  for (const [bx, bz, ang] of [
    [34.2, -213, Math.PI / 2],
    [47.8, -213, Math.PI / 2],
    [41, -206.2, 0],
    [41, -219.8, 0],
    [41, -191.5, 0],
  ]) {
    addProp('bench', bx, bz, { w: 2.0, d: 0.7, angle: ang, color: '#8b5a2b' });
  }
  for (const [ux, uz, col] of [
    [16, -191, '#ef4444'],
    [20, -191, '#f59e0b'],
    [24, -191, '#ef4444'],
    [54, -212.5, '#0ea5e9'],
    [58.5, -212.5, '#0ea5e9'],
  ]) {
    addProp('umbrella_table', ux, uz, { w: 2.2, d: 2.2, color: col });
  }
  addProp('newspaper_box', 2, -191, { w: 0.9, d: 0.7, color: '#2563eb' });
  addProp('newspaper_box', 78, -189.2, { w: 0.9, d: 0.7, color: '#dc2626' });
  addProp('trash_bin', 35.5, -190.5, { w: 0.8, d: 0.8, color: '#334155' });
  addProp('trash_bin', 46.5, -190.5, { w: 0.8, d: 0.8, color: '#334155' });
  addProp('streetlamp', 36, -217.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 46, -208.5, { w: 0.7, d: 0.7, color: '#fef08a' });
}

// ============================================================================
// 2. PARCEL dt_p2_police_hq — Bayview Police HQ & Heliport (x: 108..176, z: -236..-188)
// ============================================================================
{
  // Full civic plaza base covering the entire HQ compound seamlessly to sidewalks
  addSurface({
    id: 'dt_p2_base_plaza',
    kind: 'concrete_plaza',
    points: rectPoly(108.0, -239.5, 176.8, -187.2),
    color: '#cbd5e1',
  });
  // Ceremonial entry plaza & grand granite walkway facing South toward Motor Pool
  addSurface({
    id: 'dt_p2_entry_walkway',
    kind: 'walkway',
    x: 142.4, z: -199.5, w: 20, d: 24.5,
    color: '#e2e8f0',
  });
  addSurface({
    id: 'dt_p2_entry_steps',
    kind: 'patio',
    x: 142.4, z: -206.5, w: 26, d: 10,
    color: '#f1f5f9',
  });
  // Flanking manicured civic lawns on SW & SE front corners
  addSurface({
    id: 'dt_p2_lawn_sw',
    kind: 'lawn',
    x: 120.5, z: -193.5, w: 21, d: 10.5,
    color: '#559c3e',
  });
  addSurface({
    id: 'dt_p2_lawn_se',
    kind: 'lawn',
    x: 164.3, z: -193.5, w: 21, d: 10.5,
    color: '#559c3e',
  });
  // North expressway landscaped buffer
  addSurface({
    id: 'dt_p2_lawn_north',
    kind: 'lawn',
    x: 142.4, z: -237.8, w: 66, d: 3.2,
    color: '#52943b',
  });
  // Semicircular ceremonial flowerbed in front of the flagpoles
  addSurface({
    id: 'dt_p2_flag_flowerbed',
    kind: 'flowerbed',
    points: circlePoly(142.4, -197.5, 3.6, 20),
    color: '#3b82f6',
  });
  // West & East executive interceptor driveway aprons
  addSurface({
    id: 'dt_p2_west_drive',
    kind: 'driveway',
    x: 112.0, z: -219.5, w: 8.0, d: 32,
    color: '#64748b',
  });
  addSurface({
    id: 'dt_p2_east_drive',
    kind: 'driveway',
    x: 172.8, z: -219.5, w: 8.0, d: 32,
    color: '#64748b',
  });

  // --- ICONIC LANDMARK: Bayview Police HQ (Grand Stepped U-Shaped Civic Polygon) ---
  addBuilding({
    id: 'dt_p2_police_hq_main',
    name: 'Bayview Police HQ',
    kind: 'police_hq',
    polygon: [
      [117, -234.5], [167.8, -234.5], [167.8, -201], [165.3, -198.5],
      [155.5, -198.5], [155.5, -212.5], [129.3, -212.5], [129.3, -198.5],
      [119.5, -198.5], [117, -201],
    ],
    floors: 6,
    color: '#dce4ef',
    roofStyle: 'helipad',
    roofColor: '#334155',
    awnings: [
      { side: 'S', color: '#1e3a8a', stripeColor: '#f8fafc' },
    ],
    rooftopDetails: ['helipad', 'radar', 'antenna', 'ac_unit', 'vent'],
  });

  // Executive / Quick-Response Police Interceptor Stalls on West & East Aprons
  for (let i = 0; i < 4; i++) {
    const z = -230 + i * 6.5;
    addStall(112.2, z, Math.PI / 2, i < 3 ? CRUISER_COLORS[i % CRUISER_COLORS.length] : null);
    addStall(172.6, z, Math.PI / 2, i < 3 ? CRUISER_COLORS[(i + 1) % CRUISER_COLORS.length] : null);
  }

  // Ceremonial Entry Plaza: 3 Flagpoles, Bollards, Planters, Lamps, Greenery
  addProp('flagpole', 139.2, -197.5, { w: 0.7, d: 0.7, color: '#f8fafc', label: 'US', destructible: false });
  addProp('flagpole', 142.4, -197.5, { w: 0.8, d: 0.8, color: '#2563eb', label: 'BVPD', destructible: false });
  addProp('flagpole', 145.6, -197.5, { w: 0.7, d: 0.7, color: '#facc15', label: 'CITY', destructible: false });

  // Security bollards protecting the entire HQ front ceremonial plaza
  for (let x = 132.4; x <= 152.4; x += 2.5) {
    if (Math.abs(x - 142.4) < 1.5) continue; // central pedestrian opening
    addProp('bollard', x, -189.2, { w: 0.5, d: 0.5, color: '#1e3a8a', destructible: true });
  }
  // Low stone planters & hedges framing the SW & SE lawns
  addFence('curb_planter', [[110, -189.2], [130, -189.2]], 0.9);
  addFence('curb_planter', [[154.8, -189.2], [174.8, -189.2]], 0.9);
  addFence('hedge', [[110, -238.4], [174.8, -238.4]], 1.4);

  // Sculpted trees & flower bushes flanking Police HQ
  for (const [tx, tz] of [
    [114, -193.5], [125.5, -193.5], [159.3, -193.5], [170.8, -193.5],
  ]) {
    addTree('leafy_tree', tx, tz, 2.3, LEAFY_COLORS[0]);
  }
  for (const [tx, tz] of [
    [131.5, -203], [153.3, -203], [131.5, -209], [153.3, -209],
  ]) {
    addTree('cypress', tx, tz, 1.15, '#2d6a36');
  }
  for (const [bx, bz, c] of [
    [119.5, -193.5, FLOWER_COLORS[0]],
    [165.3, -193.5, FLOWER_COLORS[1]],
    [136, -197.5, BUSH_COLORS[0]],
    [148.8, -197.5, BUSH_COLORS[1]],
    [120, -196.8, BUSH_COLORS[2]],
    [165, -196.8, BUSH_COLORS[0]],
  ]) {
    addTree(c.startsWith('#3') || c.startsWith('#4') ? 'bush_cluster' : 'flower_bush', bx, bz, 1.35, c);
  }
  // Entry benches, trash bins, decorative plaza lamps
  addProp('bench', 133.5, -193.5, { w: 2.0, d: 0.7, angle: Math.PI / 2, color: '#475569' });
  addProp('bench', 151.3, -193.5, { w: 2.0, d: 0.7, angle: Math.PI / 2, color: '#475569' });
  addProp('trash_bin', 132.5, -190.5, { w: 0.8, d: 0.8, color: '#1e3a8a' });
  addProp('trash_bin', 152.3, -190.5, { w: 0.8, d: 0.8, color: '#1e3a8a' });
  addProp('streetlamp', 133.2, -205.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 151.6, -205.5, { w: 0.7, d: 0.7, color: '#fef08a' });
}

// ============================================================================
// 3. PARCEL dt_p3_ne_hotel — Bayview Grand Hotel & Drop-Off Plaza (x: 200..236, z: -234..-188)
// ============================================================================
{
  // Curved NE corner matching Perimeter Expressway arc centered at (206, -206), inner curb r = 35.0
  const neCurveStart = Math.atan2(-239.5 - -206, 216.2 - 206); // ~ -1.275 rad
  const neCurveEnd = Math.atan2(-216.2 - -206, 239.5 - 206);   // ~ -0.295 rad
  const hotelBasePoly = [
    pt(199.2, -239.5),
    ...arcPts(206, -206, 35.0, neCurveStart, neCurveEnd, 10),
    pt(239.5, -187.2),
    pt(199.2, -187.2),
  ];
  addSurface({
    id: 'dt_p3_base_plaza',
    kind: 'concrete_plaza',
    points: hotelBasePoly,
    color: '#e8e0d2',
  });

  // Lush resort terrace + shimmering pool tucked in the NW elbow of the L-shaped hotel
  addSurface({
    id: 'dt_p3_pool_patio',
    kind: 'patio',
    x: 209.5, z: -215.5, w: 15.5, d: 10.5,
    color: '#f3ece0',
  });
  addSurface({
    id: 'dt_p3_pool_water',
    kind: 'pool_water',
    points: chamferPoly(204.2, -219.2, 215.2, -212.0, { nw: 1.5, ne: 1.5, se: 1.5, sw: 1.5 }),
    color: '#38bdf8',
  });

  // Sweeping Curved VIP Drop-Off Driveway entering from South (HQ Blvd) & exiting West (Harborview East St)
  const vipDriveCenter = [
    [209.5, -187.2],
    [211.0, -191.5],
    [215.5, -195.5],
    [219.5, -199.5],
    [220.2, -203.5],
    [216.5, -206.5],
    [210.5, -207.2],
    [204.5, -205.5],
    [199.2, -204.5],
  ];
  addSurface({
    id: 'dt_p3_vip_driveway',
    kind: 'driveway',
    points: ribbonPoly(vipDriveCenter, 3.0),
    color: '#7c8490',
  });
  // Circular landscaped drop-off court island framed by the VIP driveway
  addSurface({
    id: 'dt_p3_court_lawn',
    kind: 'lawn',
    points: circlePoly(209.5, -198.5, 5.2, 24),
    color: '#5ca342',
  });
  addSurface({
    id: 'dt_p3_court_flower',
    kind: 'flowerbed',
    points: circlePoly(209.5, -198.5, 2.8, 16),
    color: '#f472b6',
  });
  // Valet parking bay on South-East front apron
  addSurface({
    id: 'dt_p3_valet_bay',
    kind: 'asphalt_lot',
    x: 229.0, z: -189.6, w: 18, d: 4.8,
    color: '#525c6b',
  });

  // --- ICONIC LANDMARK: Bayview Grand Hotel (Curved-Corner L-Shaped Luxury Tower) ---
  // All vertices verified at r <= 31.6m from (206, -206) -> >= 14.4m from highway centerline!
  addBuilding({
    id: 'dt_p3_grand_hotel',
    name: 'Bayview Grand Hotel',
    kind: 'hotel',
    polygon: [
      [202.5, -236.0],
      [215.5, -236.0],
      [223.0, -232.0],
      [229.5, -225.8],
      [234.0, -218.5],
      [236.5, -210.5],
      [236.5, -192.5],
      [224.0, -192.5],
      [224.0, -221.5],
      [202.5, -221.5],
    ],
    floors: 11,
    color: '#f2e6d0',
    roofStyle: 'stepped_glass',
    roofColor: '#9a7b4f',
    awnings: [
      { side: 'W', color: '#991b1b', stripeColor: '#fde68a' },
      { side: 'S', color: '#991b1b', stripeColor: '#fde68a' },
    ],
    rooftopDetails: ['skylight', 'ac_unit', 'solar'],
  });

  // Circular Porte-Cochère VIP Canopy straddling the hotel lobby drop-off lane
  addBuilding({
    id: 'dt_p3_porte_cochere',
    name: 'Grand Hotel Porte-Cochère',
    kind: 'hotel',
    x: 221.2,
    z: -202.2,
    radius: 3.6,
    floors: 1,
    color: '#e5d5b7',
    roofStyle: 'canopy',
    roofColor: '#b45309',
    driveThrough: true,
  });

  // Valet stalls (4 luxury parked cars)
  for (let i = 0; i < 4; i++) {
    addStall(222.5 + i * 3.8, -189.6, 0, i < 3 ? CAR_COLORS[i] : null, 2.7, 4.6);
  }

  // Drop-off court fountain, palms, resort pool lounge tables, hedges & micro-props
  addProp('fountain', 209.5, -198.5, { w: 3.0, d: 3.0, color: '#38bdf8', destructible: false });
  for (const [px, pz] of [
    [206.0, -195.2], [213.0, -195.2], [206.0, -201.8], [213.0, -201.8],
    [202.0, -190.0], [217.0, -214.0], [218.5, -218.5],
  ]) {
    addTree('palm_tree', px, pz, 2.1, PALM_COLORS[0]);
  }
  for (const [bx, bz, c] of [
    [202.5, -195.5, FLOWER_COLORS[0]],
    [202.5, -210.5, FLOWER_COLORS[4]],
    [219.5, -214.5, BUSH_COLORS[0]],
    [204.0, -220.2, BUSH_COLORS[1]],
    [237.8, -196.0, BUSH_COLORS[2]],
  ]) {
    addTree(c.startsWith('#3') || c.startsWith('#4') ? 'bush_cluster' : 'flower_bush', bx, bz, 1.25, c);
  }
  // Privacy hedge along West pool terrace & highway curve
  addFence('hedge', [[201.5, -220.5], [201.5, -211.0]], 1.1);
  addFence('curb_planter', [[200.5, -188.5], [205.5, -188.5]], 0.8);
  addProp('umbrella_table', 218.2, -216.2, { w: 2.0, d: 2.0, color: '#f59e0b' });
  addProp('umbrella_table', 218.2, -212.5, { w: 2.0, d: 2.0, color: '#0ea5e9' });
  addProp('flagpole', 216.0, -190.5, { w: 0.7, d: 0.7, color: '#eab308', label: 'HOTEL', destructible: false });
  addProp('flagpole', 218.5, -190.5, { w: 0.7, d: 0.7, color: '#f8fafc', destructible: false });
  addProp('bench', 202.2, -198.5, { w: 1.9, d: 0.7, angle: Math.PI / 2, color: '#92400e' });
  addProp('bollard', 223.2, -198.5, { w: 0.45, d: 0.45, color: '#d97706' });
  addProp('bollard', 223.2, -205.8, { w: 0.45, d: 0.45, color: '#d97706' });
  addProp('streetlamp', 204.2, -191.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 216.5, -209.5, { w: 0.7, d: 0.7, color: '#fef08a' });
}

// ============================================================================
// 4. PARCEL dt_p4_civic_park — Bayview Civic Park (x: 0..82, z: -164..-92)
// ============================================================================
{
  const cx = 40;
  const cz = -128;

  // Curved SE corner matching Roundabout (96, -78) outer curb r = 32.0
  // Intersections: x = 84.0 -> dz = -sqrt(32^2 - 12^2) = -29.66 -> z = -107.66
  //                z = -90.0 -> dx = -sqrt(32^2 - 12^2) = -29.66 -> x = 66.34
  const aStart = Math.atan2(-107.66 - -78, 84.0 - 96);
  const aEnd = Math.atan2(-90.0 - -78, 66.34 - 96);
  const parkOuterPoly = [
    pt(-1.2, -164.8),
    pt(84.0, -164.8),
    ...arcPts(96, -78, 32.0, aStart, aEnd, 12),
    pt(-1.2, -90.0),
  ];

  // Crisp perimeter stone border under the lush emerald lawn
  addSurface({
    id: 'dt_p4_perimeter_border',
    kind: 'concrete_plaza',
    points: parkOuterPoly,
    color: '#d8dee6',
  });
  // Lush emerald park lawn inset 2.4m for perimeter promenade
  const parkLawnPoly = [
    pt(1.2, -162.4),
    pt(81.6, -162.4),
    ...arcPts(96, -78, 34.4, aStart, aEnd, 12),
    pt(1.2, -92.4),
  ];
  addSurface({
    id: 'dt_p4_main_lawn',
    kind: 'lawn',
    points: parkLawnPoly,
    color: '#5ba342',
  });

  // SE Roundabout Gateway Terrace Plaza (welcoming grand entrance from Roundabout!)
  addSurface({
    id: 'dt_p4_se_gateway_plaza',
    kind: 'patio',
    points: [
      pt(60, -108),
      pt(75, -108),
      ...arcPts(96, -78, 32.2, aStart + 0.08, aEnd - 0.08, 8),
      pt(60, -92),
    ],
    color: '#e2d9c8',
  });

  // Diagonal criss-cross stone walkways + 4 cardinal walkways
  addSurface({
    id: 'dt_p4_walk_nw_se',
    kind: 'walkway',
    points: ribbonPoly([[0, -163.5], [cx, cz], [71, -101]], 2.4),
    color: '#e5dfd3',
  });
  addSurface({
    id: 'dt_p4_walk_ne_sw',
    kind: 'walkway',
    points: ribbonPoly([[82.5, -163.5], [cx, cz], [0, -91.5]], 2.4),
    color: '#e5dfd3',
  });
  addSurface({
    id: 'dt_p4_walk_ns',
    kind: 'walkway',
    x: cx, z: -127.4, w: 4.4, d: 74.8,
    color: '#e5dfd3',
  });
  addSurface({
    id: 'dt_p4_walk_ew',
    kind: 'walkway',
    x: 41.4, z: cz, w: 85.2, d: 4.4,
    color: '#e5dfd3',
  });

  // Central Circular Promenade Ring + Inner Fountain Plaza
  addSurface({
    id: 'dt_p4_center_ring_walk',
    kind: 'walkway',
    points: circlePoly(cx, cz, 15.5, 32),
    color: '#e8e2d5',
  });
  addSurface({
    id: 'dt_p4_center_ring_lawn',
    kind: 'lawn',
    points: circlePoly(cx, cz, 12.2, 28),
    color: '#63ad49',
  });
  addSurface({
    id: 'dt_p4_center_inner_plaza',
    kind: 'concrete_plaza',
    points: circlePoly(cx, cz, 9.2, 28),
    color: '#ede7dc',
  });

  // 4 Sculpted Flowerbed Rings around the central fountain ring + NW Gazebo patio + SW Café patio
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * (Math.PI / 2);
    addSurface({
      id: `dt_p4_flower_ring_${i + 1}`,
      kind: 'flowerbed',
      points: circlePoly(cx + Math.cos(a) * 10.7, cz + Math.sin(a) * 10.7, 2.2, 14),
      color: FLOWER_COLORS[i],
    });
  }
  addSurface({
    id: 'dt_p4_gazebo_patio',
    kind: 'patio',
    points: circlePoly(16.5, -144.5, 6.2, 20),
    color: '#e5dfd3',
  });
  addSurface({
    id: 'dt_p4_sw_cafe_patio',
    kind: 'patio',
    points: circlePoly(16.5, -108.5, 5.8, 20),
    color: '#e5dfd3',
  });
  addSurface({
    id: 'dt_p4_ne_flower_garden',
    kind: 'flowerbed',
    points: circlePoly(64.5, -145.5, 4.4, 18),
    color: '#f472b6',
  });

  // Grand Central Fountain + Gazebo Pavilion
  addProp('fountain', cx, cz, { w: 8.6, d: 8.6, color: '#38bdf8', label: 'CIVIC FOUNTAIN', destructible: false });
  addProp('gazebo', 16.5, -144.5, { w: 7.2, d: 7.2, color: '#f8fafc', label: 'GAZEBO', destructible: false });

  // SW Park Café Umbrella Tables
  for (const [ux, uz, col] of [
    [14.2, -106.5, '#ef4444'],
    [18.8, -106.5, '#f59e0b'],
    [14.2, -110.5, '#0ea5e9'],
    [18.8, -110.5, '#10b981'],
  ]) {
    addProp('umbrella_table', ux, uz, { w: 2.1, d: 2.1, color: col });
  }

  // 14 Park Benches (facing fountain, along walkways, around gazebo & gateway)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addProp('bench', cx + Math.cos(a) * 13.8, cz + Math.sin(a) * 13.8, {
      w: 2.1, d: 0.75, angle: a + Math.PI / 2, color: '#8b5a2b',
    });
  }
  for (const [bx, bz, ang] of [
    [22.5, -144.5, Math.PI / 2],
    [10.5, -144.5, Math.PI / 2],
    [59.5, -145.5, Math.PI / 2],
    [69.5, -145.5, Math.PI / 2],
    [45.5, -155.5, Math.PI / 2],
    [34.5, -100.5, Math.PI / 2],
  ]) {
    addProp('bench', bx, bz, { w: 2.1, d: 0.75, angle: ang, color: '#8b5a2b' });
  }

  // Low decorative hedges along park edges (with generous openings for every walkway!)
  addFence('hedge', [[3, -162.4], [35, -162.4]], 1.0);
  addFence('hedge', [[45, -162.4], [78, -162.4]], 1.0);
  addFence('hedge', [[3, -92.4], [35, -92.4]], 1.0);
  addFence('hedge', [[45, -92.4], [58, -92.4]], 1.0);
  addFence('hedge', [[1.2, -159], [1.2, -133]], 1.0);
  addFence('hedge', [[1.2, -123], [1.2, -96]], 1.0);
  addFence('hedge', [[81.6, -159], [81.6, -133]], 1.0);
  addFence('hedge', [[81.6, -123], [81.6, -110]], 1.0);

  // 24 Lush Trees (18 leafy_tree + 6 palm_tree framing the SE Roundabout Gateway & entries)
  const parkLeafy = [
    [8.5, -155.5, 3.1], [27.5, -155.5, 2.9], [52.5, -156.0, 3.0], [74.5, -155.5, 3.1],
    [7.5, -136.5, 2.8], [26.0, -136.0, 2.5], [56.0, -136.0, 2.7], [75.0, -136.5, 3.0],
    [7.5, -119.0, 2.9], [25.5, -119.5, 2.6], [56.0, -119.5, 2.6], [74.5, -118.5, 2.9],
    [8.5, -99.5, 3.0], [27.5, -99.5, 2.8], [49.0, -99.5, 2.7], [65.0, -156.5, 2.6],
    [16.5, -155.5, 2.6], [29.0, -147.0, 2.5],
  ];
  parkLeafy.forEach(([x, z, r], idx) => {
    addTree('leafy_tree', x, z, r, LEAFY_COLORS[idx % LEAFY_COLORS.length]);
  });
  const parkPalms = [
    [61.5, -104.5, 2.4], [67.0, -96.5, 2.4], [73.5, -108.5, 2.4],
    [35.5, -159.5, 2.2], [44.5, -159.5, 2.2], [35.5, -95.0, 2.2],
  ];
  parkPalms.forEach(([x, z, r], idx) => {
    addTree('palm_tree', x, z, r, PALM_COLORS[idx % PALM_COLORS.length]);
  });

  // Dense bush_clusters & colorful flower_bushes throughout all quadrants
  const parkBushes = [
    [12.5, -150.5, 'bush_cluster'], [21.5, -151.0, 'flower_bush'],
    [11.0, -139.0, 'flower_bush'], [22.5, -139.0, 'bush_cluster'],
    [59.0, -150.5, 'bush_cluster'], [70.0, -150.5, 'flower_bush'],
    [59.0, -140.5, 'flower_bush'], [70.0, -140.5, 'bush_cluster'],
    [11.0, -113.5, 'bush_cluster'], [22.0, -113.5, 'flower_bush'],
    [11.0, -103.0, 'flower_bush'], [22.5, -103.5, 'bush_cluster'],
    [51.5, -110.5, 'bush_cluster'], [56.5, -103.5, 'flower_bush'],
    [32.5, -148.5, 'flower_bush'], [47.5, -148.5, 'flower_bush'],
    [32.5, -108.0, 'bush_cluster'], [47.5, -108.0, 'flower_bush'],
    [64.5, -132.5, 'bush_cluster'], [16.5, -123.5, 'bush_cluster'],
  ];
  parkBushes.forEach(([x, z, kind], idx) => {
    addTree(kind, x, z, 1.45, kind === 'flower_bush' ? FLOWER_COLORS[idx % FLOWER_COLORS.length] : BUSH_COLORS[idx % BUSH_COLORS.length]);
  });

  // 12 Decorative Park Streetlamps + Trash Bins
  const parkLamps = [
    [cx - 11.5, cz - 11.5], [cx + 11.5, cz - 11.5],
    [cx - 11.5, cz + 11.5], [cx + 11.5, cz + 11.5],
    [36.5, -152.5], [43.5, -152.5],
    [36.5, -103.5], [43.5, -103.5],
    [15.0, -131.5], [65.0, -124.5],
    [62.5, -100.5], [69.5, -106.0],
  ];
  for (const [lx, lz] of parkLamps) {
    addProp('streetlamp', lx, lz, { w: 0.7, d: 0.7, color: '#fef08a' });
  }
  for (const [tx, tz] of [
    [37.2, -161.0], [42.8, -94.0], [3.0, -125.0], [79.5, -131.0], [63.5, -94.0],
  ]) {
    addProp('trash_bin', tx, tz, { w: 0.8, d: 0.8, color: '#15803d' });
  }
}

// ============================================================================
// 5. PARCEL dt_p5_precinct_lot — Police HQ Motor Pool & Repair Bay (x: 112..176, z: -164..-106)
//    + Seamless South Apron down to Liberty Ave East (z = -90) & Roundabout arc!
// ============================================================================
{
  // Full compound + south buffer base polygon curving cleanly around NE Roundabout shoulder
  const rStart = Math.atan2(-90.0 - -78, 125.66 - 96);
  const rEnd = Math.atan2(-107.66 - -78, 108.0 - 96);
  const lotOuterPoly = [
    pt(108.0, -164.8),
    pt(176.8, -164.8),
    pt(176.8, -90.0),
    ...arcPts(96, -78, 32.0, rStart, rEnd, 12),
  ];
  addSurface({
    id: 'dt_p5_base_plaza',
    kind: 'concrete_plaza',
    points: lotOuterPoly,
    color: '#cbd5e1',
  });

  // Main Paved Asphalt Motor Pool Compound (x: 112..175, z: -162.5..-106)
  addSurface({
    id: 'dt_p5_motor_pool_asphalt',
    kind: 'asphalt_lot',
    points: chamferPoly(111.5, -162.5, 174.8, -106.0, { sw: 6 }),
    color: '#475569',
  });
  // Driveway connections to HQ Blvd (North), Harborview East St (East), and Liberty Ave East (South)
  addSurface({
    id: 'dt_p5_north_gate_drive',
    kind: 'driveway',
    x: 144.0, z: -163.6, w: 12.0, d: 3.2,
    color: '#526072',
  });
  addSurface({
    id: 'dt_p5_east_gate_drive',
    kind: 'driveway',
    x: 175.8, z: -135.0, w: 3.2, d: 12.0,
    color: '#526072',
  });
  addSurface({
    id: 'dt_p5_south_gate_drive',
    kind: 'driveway',
    x: 152.0, z: -98.0, w: 11.0, d: 16.4,
    color: '#526072',
  });
  // Repair bay concrete pad centered cleanly on repair_police_hq (144, -135)
  addSurface({
    id: 'dt_p5_repair_pad',
    kind: 'concrete_plaza',
    x: 144.0, z: -135.0, w: 18.0, d: 12.0,
    color: '#94a3b8',
  });
  // Landscaped South Frontage Parkways flanking the South Gate (eliminating any gap to Liberty Ave East!)
  addSurface({
    id: 'dt_p5_south_lawn_west',
    kind: 'lawn',
    points: [
      pt(113.0, -105.0),
      pt(145.5, -105.0),
      pt(145.5, -91.5),
      pt(126.5, -91.5),
      ...arcPts(96, -78, 33.4, rStart + 0.05, rEnd - 0.12, 8),
    ],
    color: '#5ca342',
  });
  addSurface({
    id: 'dt_p5_south_lawn_east',
    kind: 'lawn',
    x: 167.2, z: -98.2, w: 17.0, d: 13.0,
    color: '#5ca342',
  });
  addSurface({
    id: 'dt_p5_south_flower_w',
    kind: 'flowerbed',
    points: circlePoly(134.5, -97.5, 3.0, 16),
    color: '#3b82f6',
  });
  addSurface({
    id: 'dt_p5_south_flower_e',
    kind: 'flowerbed',
    points: circlePoly(167.0, -97.5, 2.8, 16),
    color: '#f59e0b',
  });

  // --- Covered Service Bay Canopy around repair_police_hq (144, -135), drive-through 100% CLEAR! ---
  addBuilding({
    id: 'dt_p5_repair_canopy',
    name: 'Police Motor Pool Repair Bay',
    kind: 'gas_canopy',
    x: 144.0,
    z: -135.0,
    w: 16.0,
    d: 10.5,
    floors: 1,
    color: '#1e3a5f',
    roofStyle: 'canopy',
    roofColor: '#2c4c74',
    rooftopDetails: ['solar', 'ac_unit'],
    driveThrough: true,
  });

  // Compact Motor Pool Dispatch & Equipment Garage tucked cleanly in NE corner (well outside 9m repair radius!)
  addBuilding({
    id: 'dt_p5_dispatch_garage',
    name: 'Motor Pool Dispatch Booth',
    kind: 'garage',
    polygon: chamferPoly(161.0, -161.0, 173.0, -150.5, { sw: 2.0 }),
    floors: 1,
    color: '#cbd5e1',
    roofStyle: 'flat_gravel',
    roofColor: '#475569',
    awnings: [{ side: 'W', color: '#1e3a8a', stripeColor: '#f8fafc' }],
    rooftopDetails: ['ac_unit', 'antenna'],
  });

  // --- 24 Marked Parking Stalls + 14 Parked Police Cruisers (ALL outside 9m repair zone!) ---
  // North-West Row (6 stalls, z = -157.5, angle = 0)
  for (let i = 0; i < 6; i++) {
    const x = 117.0 + i * 3.6;
    const car = i !== 4 ? CRUISER_COLORS[i % CRUISER_COLORS.length] : null;
    addStall(x, -157.5, 0, car);
  }
  // West Flank Row (6 stalls, x = 116.5, angle = Math.PI/2)
  for (let i = 0; i < 6; i++) {
    const z = -148.0 + i * 3.8;
    const car = i % 2 === 0 ? CRUISER_COLORS[(i + 1) % CRUISER_COLORS.length] : null;
    addStall(116.5, z, Math.PI / 2, car);
  }
  // South-West Row (8 stalls, z = -111.0, angle = 0)
  for (let i = 0; i < 8; i++) {
    const x = 121.0 + i * 3.5;
    const car = (i === 0 || i === 1 || i === 3 || i === 5 || i === 6) ? CRUISER_COLORS[i % CRUISER_COLORS.length] : null;
    addStall(x, -111.0, 0, car);
  }
  // South-East Row (4 stalls, z = -111.0, angle = 0)
  for (let i = 0; i < 4; i++) {
    const x = 160.5 + i * 3.5;
    const car = i < 2 ? CRUISER_COLORS[(i + 2) % CRUISER_COLORS.length] : null;
    addStall(x, -111.0, 0, car);
  }

  // Perimeter Security Fencing (brick_wall along North/West civic edges + chainlink around lot, open at all 3 gates!)
  addFence('brick_wall', [[111.2, -162.8], [137.5, -162.8]], 0.9);
  addFence('brick_wall', [[150.5, -162.8], [175.0, -162.8]], 0.9);
  addFence('brick_wall', [[111.2, -162.8], [111.2, -112.0]], 0.9);
  addFence('chainlink', [[175.0, -162.8], [175.0, -141.5]], 0.6);
  addFence('chainlink', [[175.0, -128.5], [175.0, -106.0]], 0.6);
  addFence('chainlink', [[117.5, -106.0], [146.0, -106.0]], 0.6);
  addFence('chainlink', [[158.0, -106.0], [175.0, -106.0]], 0.6);

  // Yard Floodlights (compound corners + canopy corners, keeping N-S and E-W repair drive-through clear!)
  for (const [fx, fz] of [
    [113.0, -161.2], [173.5, -161.2], [113.0, -107.8], [173.5, -107.8],
    [135.4, -140.8], [152.6, -140.8], [135.4, -129.2], [152.6, -129.2],
  ]) {
    addProp('streetlamp', fx, fz, { w: 0.9, d: 0.9, color: '#e0f2fe', label: 'FLOOD' });
  }
  // Safety bollards protecting gates & canopy corners
  for (const [bx, bz] of [
    [137.6, -162.2], [150.4, -162.2],
    [174.4, -141.4], [174.4, -128.6],
    [146.2, -106.6], [157.8, -106.6],
    [136.2, -140.0], [151.8, -140.0],
    [136.2, -130.0], [151.8, -130.0],
  ]) {
    addProp('bollard', bx, bz, { w: 0.5, d: 0.5, color: '#facc15' });
  }
  addProp('barrel_cluster', 171.2, -147.2, { w: 1.8, d: 1.8, color: '#1d4ed8' });
  addProp('cargo_crate', 166.5, -148.0, { w: 2.0, d: 1.5, color: '#92400e' });
  addProp('dumpster', 171.8, -121.5, { w: 2.2, d: 1.4, angle: Math.PI / 2, color: '#166534' });

  // South Apron Greenery (palms, leafy trees, bushes framing the Roundabout NE corner!)
  for (const [tx, tz, kind] of [
    [125.0, -101.0, 'palm_tree'], [130.5, -94.5, 'palm_tree'],
    [141.5, -97.5, 'leafy_tree'], [161.5, -97.5, 'leafy_tree'],
    [172.5, -96.5, 'palm_tree'], [115.0, -102.5, 'palm_tree'],
  ]) {
    addTree(kind, tx, tz, 2.3, kind === 'palm_tree' ? PALM_COLORS[0] : LEAFY_COLORS[1]);
  }
  for (const [bx, bz, c] of [
    [134.5, -97.5, FLOWER_COLORS[2]],
    [167.0, -97.5, FLOWER_COLORS[1]],
    [121.0, -102.5, BUSH_COLORS[0]],
    [143.5, -102.5, BUSH_COLORS[1]],
    [160.5, -102.5, BUSH_COLORS[2]],
    [173.5, -102.5, BUSH_COLORS[0]],
  ]) {
    addTree(c.startsWith('#3') || c.startsWith('#4') ? 'bush_cluster' : 'flower_bush', bx, bz, 1.35, c);
  }
  addProp('bench', 138.0, -92.5, { w: 2.0, d: 0.7, angle: 0, color: '#64748b' });
  addProp('bench', 165.0, -92.5, { w: 2.0, d: 0.7, angle: 0, color: '#64748b' });
}

// ============================================================================
// 6. PARCEL dt_p6_east_offices — East Skyline Terraces (x: 200..236, z: -164..-92)
// ============================================================================
{
  addSurface({
    id: 'dt_p6_base_plaza',
    kind: 'concrete_plaza',
    points: rectPoly(199.2, -164.8, 239.2, -90.0),
    color: '#d6d3ce',
  });
  // Central Terraced Pocket Café Courtyard splitting North & South towers
  addSurface({
    id: 'dt_p6_mid_walk',
    kind: 'walkway',
    x: 219.2, z: -127.5, w: 39.5, d: 13.0,
    color: '#e7e2d9',
  });
  addSurface({
    id: 'dt_p6_mid_patio',
    kind: 'patio',
    x: 216.0, z: -127.5, w: 24.0, d: 10.0,
    color: '#dfd5c3',
  });
  addSurface({
    id: 'dt_p6_mid_flower',
    kind: 'flowerbed',
    points: circlePoly(222.0, -127.5, 2.8, 16),
    color: '#f59e0b',
  });
  // East highway green noise-buffer strip
  addSurface({
    id: 'dt_p6_east_green',
    kind: 'lawn',
    x: 237.6, z: -127.4, w: 3.0, d: 73.5,
    color: '#55963c',
  });

  // --- North Ensemble: Eastgate Terrace Tower (Stepped L-Tower + Street Café Podium) ---
  addBuilding({
    id: 'dt_p6_eastgate_tower',
    name: 'Eastgate Terrace Tower',
    kind: 'office_stepped',
    polygon: [
      [204, -162.5], [235, -162.5], [235, -136], [216, -136],
      [216, -148], [204, -148],
    ],
    floors: 9,
    color: '#6e8196',
    roofStyle: 'stepped_glass',
    roofColor: '#3f5266',
    awnings: [
      { side: 'N', color: '#0f766e', stripeColor: '#ffffff' },
      { side: 'W', color: '#0f766e', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['ac_unit', 'solar', 'skylight'],
  });
  addBuilding({
    id: 'dt_p6_eastgate_podium',
    name: 'Eastgate Bistro Arcade',
    kind: 'shop',
    polygon: chamferPoly(202.5, -147.5, 215.5, -136, { sw: 2.5 }),
    floors: 3,
    color: '#e7ddd0',
    roofStyle: 'flat_gravel',
    roofColor: '#78716c',
    awnings: [
      { side: 'W', color: '#ea580c', stripeColor: '#fff7ed' },
      { side: 'S', color: '#ea580c', stripeColor: '#fff7ed' },
    ],
    rooftopDetails: ['ac_unit', 'vent'],
  });

  // --- South Ensemble: Liberty East Spire (Chamfered 11-Floor Skyscraper + Corner Retail) ---
  addBuilding({
    id: 'dt_p6_liberty_spire',
    name: 'Liberty East Spire',
    kind: 'skyscraper',
    polygon: [
      [203, -119], [235, -119], [235, -94], [219, -94],
      [219, -104], [203, -104],
    ],
    floors: 11,
    color: '#4c5f75',
    roofStyle: 'stepped_glass',
    roofColor: '#2d3c4d',
    awnings: [
      { side: 'W', color: '#2563eb', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['antenna', 'ac_unit', 'skylight', 'vent'],
  });
  addBuilding({
    id: 'dt_p6_corner_bistro',
    name: 'Liberty Corner Café',
    kind: 'shop',
    polygon: chamferPoly(202.5, -103.5, 218.5, -92.5, { sw: 3.5 }),
    floors: 3,
    color: '#f0e4d4',
    roofStyle: 'terracotta',
    roofColor: '#b45309',
    awnings: [
      { side: 'W', color: '#dc2626', stripeColor: '#fef2f2' },
      { side: 'S', color: '#dc2626', stripeColor: '#fef2f2' },
    ],
    rooftopDetails: ['ac_unit'],
  });

  // East highway buffer hedge + cypress row
  addFence('hedge', [[238.0, -163.5], [238.0, -91.5]], 1.3);
  for (let z = -159; z <= -95; z += 9) {
    addTree('cypress', 237.2, z, 1.1, '#2f6d34');
  }
  // Courtyard café tables, trees, benches, bushes, lamps
  for (const [ux, uz, col] of [
    [206.5, -130.0, '#ef4444'],
    [211.0, -130.0, '#f59e0b'],
    [206.5, -125.0, '#0ea5e9'],
    [211.0, -125.0, '#10b981'],
    [201.5, -139.0, '#ea580c'],
  ]) {
    addProp('umbrella_table', ux, uz, { w: 2.1, d: 2.1, color: col });
  }
  addTree('leafy_tree', 216.5, -131.5, 2.2, LEAFY_COLORS[0]);
  addTree('leafy_tree', 216.5, -123.5, 2.2, LEAFY_COLORS[2]);
  addTree('palm_tree', 229.5, -127.5, 2.3, PALM_COLORS[0]);
  addTree('flower_bush', 222.0, -127.5, 1.4, FLOWER_COLORS[1]);
  addTree('bush_cluster', 227.0, -131.5, 1.3, BUSH_COLORS[0]);
  addTree('bush_cluster', 227.0, -123.5, 1.3, BUSH_COLORS[1]);
  addProp('bench', 219.5, -122.2, { w: 2.0, d: 0.7, angle: 0, color: '#8b5a2b' });
  addProp('bench', 219.5, -132.8, { w: 2.0, d: 0.7, angle: 0, color: '#8b5a2b' });
  addProp('newspaper_box', 201.2, -94.0, { w: 0.9, d: 0.7, color: '#2563eb' });
  addProp('trash_bin', 201.2, -121.5, { w: 0.8, d: 0.8, color: '#334155' });
  addProp('streetlamp', 215.5, -127.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 226.5, -127.5, { w: 0.7, d: 0.7, color: '#fef08a' });
}

// ============================================================================
// 7. PARCEL dt_p7_bank_plaza — Central Bank & Clocktower (x: 0..68, z: -64..8)
//    + Seamless Forecourt Plaza reaching Midtown Promenade & Roundabout SW arc!
// ============================================================================
{
  // Exact curved NE corner around Roundabout (96, -78, r = 32.0) joining Midtown Promenade west curb!
  // At z = -66.0: dx = -sqrt(32^2 - 12^2) = -29.66 -> x = 66.34
  // Where r = 32.0 meets mid_diagonal west sidewalk (x = midDiagX(z) - 12.4): z = -49.0, x = 82.9
  const swStart = Math.atan2(-66.0 - -78, 66.34 - 96);
  const swEnd = Math.atan2(-49.0 - -78, 82.9 - 96);
  const bankBasePoly = [
    pt(-1.2, -66.0),
    ...arcPts(96, -78, 32.0, swStart, swEnd, 12),
    pt(midDiagX(10.0) - 12.4, 10.0),
    pt(-1.2, 10.0),
  ];
  addSurface({
    id: 'dt_p7_base_plaza',
    kind: 'concrete_plaza',
    points: bankBasePoly,
    color: '#e5dfd2',
  });

  // Wide Granite Ceremonial Entrance Steps (East toward Promenade & North toward Liberty Ave)
  addSurface({
    id: 'dt_p7_east_steps_outer',
    kind: 'walkway',
    x: 59.0, z: -31.0, w: 12.0, d: 28.0,
    color: '#f1ede4',
  });
  addSurface({
    id: 'dt_p7_east_steps_inner',
    kind: 'patio',
    x: 55.5, z: -31.0, w: 5.5, d: 22.0,
    color: '#d6cfc1',
  });
  addSurface({
    id: 'dt_p7_north_steps',
    kind: 'walkway',
    x: 30.0, z: -59.5, w: 22.0, d: 12.5,
    color: '#f1ede4',
  });
  // Clocktower Monument Forecourt Patio (NE corner facing Roundabout!)
  addSurface({
    id: 'dt_p7_clocktower_patio',
    kind: 'patio',
    points: circlePoly(61.0, -48.5, 11.5, 24),
    color: '#ddd5c5',
  });
  // South-East Promenade Café Terrace & Reflecting Pool Plaza
  addSurface({
    id: 'dt_p7_se_cafe_patio',
    kind: 'patio',
    points: chamferPoly(35.0, -10.5, 72.5, 7.5, { ne: 4, se: 4 }),
    color: '#ede6d8',
  });
  // Landscaped Courtyard Planter Beds
  addSurface({
    id: 'dt_p7_nw_lawn',
    kind: 'lawn',
    x: 10.5, z: -59.5, w: 15.0, d: 9.5,
    color: '#5ba141',
  });
  addSurface({
    id: 'dt_p7_se_flowerbed',
    kind: 'flowerbed',
    points: circlePoly(62.0, -14.5, 4.2, 18),
    color: '#eab308',
  });
  addSurface({
    id: 'dt_p7_south_lawn',
    kind: 'lawn',
    x: 52.0, z: 5.2, w: 32.0, d: 5.5,
    color: '#579c3f',
  });

  // --- ICONIC LANDMARK 1: Bayview Central Bank (Ornate Stepped Neoclassical Polygon) ---
  addBuilding({
    id: 'dt_p7_central_bank',
    name: 'Bayview Central Bank',
    kind: 'bank',
    polygon: [
      [8, -53], [16, -53], [16, -55], [44, -55], [44, -53], [52, -53],
      [52, -42], [54, -42], [54, -20], [52, -20], [52, -13], [8, -13],
    ],
    floors: 5,
    color: '#ece4d3',
    roofStyle: 'glass_atrium',
    roofColor: '#94a3b8',
    awnings: [
      { side: 'W', color: '#14532d', stripeColor: '#fef3c7' },
      { side: 'E', color: '#14532d', stripeColor: '#fef3c7' },
    ],
    rooftopDetails: ['skylight', 'ac_unit', 'solar'],
  });

  // --- ICONIC LANDMARK 2: Bayview Clocktower (Octagonal Copper-Roofed Spire) ---
  addBuilding({
    id: 'dt_p7_clocktower',
    name: 'Bayview Clocktower',
    kind: 'bank',
    polygon: chamferPoly(56.5, -53.0, 65.5, -44.0, { nw: 2.5, ne: 2.5, se: 2.5, sw: 2.5 }),
    floors: 12,
    color: '#dfd2bc',
    roofStyle: 'hip',
    roofColor: '#2d6a5c',
    rooftopDetails: ['antenna'],
  });

  // --- South-West Corner Arcade: Exchange Boutique Block (Anchoring SW Intersection!) ---
  addBuilding({
    id: 'dt_p7_sw_boutique',
    name: 'Sunset Exchange Arcade',
    kind: 'shop',
    polygon: chamferPoly(3.5, -8.5, 31.5, 6.5, { sw: 4.0, ne: 2.5 }),
    floors: 3,
    color: '#e6d7c3',
    roofStyle: 'terracotta',
    roofColor: '#a16207',
    awnings: [
      { side: 'W', color: '#1e3a8a', stripeColor: '#ffffff' },
      { side: 'S', color: '#1e3a8a', stripeColor: '#ffffff' },
      { side: 'E', color: '#047857', stripeColor: '#fef3c7' },
    ],
    rooftopDetails: ['ac_unit', 'skylight'],
  });

  // Forecourt Fountain, Flagpoles, Café Tables, Bollards, Planters & Greenery
  addProp('fountain', 62.0, -14.5, { w: 4.8, d: 4.8, color: '#38bdf8', destructible: false });
  addProp('flagpole', 56.5, -36.5, { w: 0.7, d: 0.7, color: '#f8fafc', destructible: false });
  addProp('flagpole', 56.5, -25.5, { w: 0.7, d: 0.7, color: '#15803d', destructible: false });

  // 8 Sidewalk Café Umbrella Tables in the SE Bank Plaza
  for (const [ux, uz, col] of [
    [39.5, -6.5, '#15803d'], [44.5, -6.5, '#eab308'], [49.5, -6.5, '#15803d'], [54.5, -6.5, '#eab308'],
    [39.5, -1.5, '#0ea5e9'], [44.5, -1.5, '#ef4444'], [49.5, -1.5, '#0ea5e9'], [54.5, -1.5, '#ef4444'],
  ]) {
    addProp('umbrella_table', ux, uz, { w: 2.1, d: 2.1, color: col });
  }
  // Security bollards protecting the Bank North & East plazas
  for (let z = -40; z <= -22; z += 3.6) {
    addProp('bollard', 68.5, z, { w: 0.45, d: 0.45, color: '#475569' });
  }
  for (let x = 21; x <= 39; x += 3.6) {
    addProp('bollard', x, -64.2, { w: 0.45, d: 0.45, color: '#475569' });
  }
  // Courtyard Planters
  addFence('curb_planter', [[4.0, -54.8], [16.5, -54.8]], 0.9);
  addFence('curb_planter', [[36.0, 7.6], [69.0, 7.6]], 0.9);
  addFence('curb_planter', [[72.0, -40.0], [72.0, -22.0]], 0.9);

  // Trees & Flowers
  for (const [tx, tz, kind] of [
    [6.5, -59.5, 'leafy_tree'], [14.5, -59.5, 'leafy_tree'],
    [49.0, -59.5, 'palm_tree'], [71.5, -44.0, 'palm_tree'],
    [71.5, -53.0, 'palm_tree'], [71.5, -16.0, 'palm_tree'],
    [68.0, -2.5, 'leafy_tree'], [60.5, 4.8, 'leafy_tree'],
    [43.5, 4.8, 'leafy_tree'], [3.5, -32.0, 'leafy_tree'],
  ]) {
    addTree(kind, tx, tz, 2.3, kind === 'palm_tree' ? PALM_COLORS[0] : LEAFY_COLORS[0]);
  }
  for (const [bx, bz, c] of [
    [10.5, -59.5, FLOWER_COLORS[0]],
    [54.5, -57.5, FLOWER_COLORS[1]],
    [69.0, -34.0, BUSH_COLORS[0]],
    [69.0, -28.0, BUSH_COLORS[1]],
    [52.0, 4.8, FLOWER_COLORS[3]],
    [35.5, 4.8, BUSH_COLORS[2]],
  ]) {
    addTree(c.startsWith('#3') || c.startsWith('#4') ? 'bush_cluster' : 'flower_bush', bx, bz, 1.35, c);
  }
  // Benches, trash bins, newspaper boxes, heritage lamps
  for (const [bx, bz, ang] of [
    [67.5, -38.0, Math.PI / 2],
    [67.5, -24.0, Math.PI / 2],
    [62.0, -7.5, 0],
    [46.0, -11.5, 0],
    [24.0, -61.5, 0],
    [36.0, -61.5, 0],
  ]) {
    addProp('bench', bx, bz, { w: 2.0, d: 0.75, angle: ang, color: '#78350f' });
  }
  addProp('newspaper_box', 3.0, -11.5, { w: 0.9, d: 0.7, color: '#1d4ed8' });
  addProp('newspaper_box', 73.5, -21.0, { w: 0.9, d: 0.7, color: '#dc2626' });
  addProp('trash_bin', 66.5, -18.5, { w: 0.8, d: 0.8, color: '#14532d' });
  addProp('trash_bin', 34.5, -9.0, { w: 0.8, d: 0.8, color: '#14532d' });
  addProp('streetlamp', 54.0, -45.0, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 68.5, -45.0, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 56.5, -18.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 67.5, -10.5, { w: 0.7, d: 0.7, color: '#fef08a' });
}

// ============================================================================
// 8. PARCEL dt_p8_metro_deck — Metro Transit Station & Multi-Level Parking Deck
//    (x: 114..176, z: -54..8) + Seamless Transit Plaza to Liberty Ave East & Promenade!
// ============================================================================
{
  // Curved NW corner around Roundabout (96, -78, r = 32.0) joining Midtown Promenade east curb!
  // At z = -66.0: dx = +sqrt(32^2 - 12^2) = 29.66 -> x = 125.66
  // Where r = 32.0 meets mid_diagonal east sidewalk (x = midDiagX(z) + 12.4): z = -48.2, x = 107.6
  const seStart = Math.atan2(-48.2 - -78, 107.6 - 96);
  const seEnd = Math.atan2(-66.0 - -78, 125.66 - 96);
  const metroBasePoly = [
    ...arcPts(96, -78, 32.0, seStart, seEnd, 12),
    pt(176.8, -66.0),
    pt(176.8, 10.0),
    pt(midDiagX(10.0) + 12.4, 10.0),
  ];
  addSurface({
    id: 'dt_p8_base_plaza',
    kind: 'concrete_plaza',
    points: metroBasePoly,
    color: '#d3dbe4',
  });

  // North Kiss-and-Ride Shuttle Driveway along Liberty Ave East
  addSurface({
    id: 'dt_p8_shuttle_drive',
    kind: 'driveway',
    x: 149.0, z: -61.8, w: 38.0, d: 6.2,
    color: '#64748b',
  });
  // Diagonal Commuter Walkways into Metro Station from Roundabout, Promenade & East Street
  addSurface({
    id: 'dt_p8_commuter_walk_ew',
    kind: 'walkway',
    x: 142.0, z: -43.0, w: 68.0, d: 9.0,
    color: '#e8eef5',
  });
  addSurface({
    id: 'dt_p8_commuter_walk_mid',
    kind: 'walkway',
    x: 141.0, z: -27.5, w: 69.0, d: 7.0,
    color: '#e2e8f0',
  });
  // Landscaped Transit Plazas on West Promenade edge & NE corner
  addSurface({
    id: 'dt_p8_west_green_strip',
    kind: 'lawn',
    points: [
      pt(107.0, -34.0),
      pt(113.5, -34.0),
      pt(111.5, 8.0),
      pt(103.5, 8.0),
    ],
    color: '#5ba342',
  });
  addSurface({
    id: 'dt_p8_nw_flowerbed',
    kind: 'flowerbed',
    points: circlePoly(114.5, -49.5, 3.2, 16),
    color: '#0ea5e9',
  });
  addSurface({
    id: 'dt_p8_ne_lawn',
    kind: 'lawn',
    x: 172.0, z: -56.0, w: 7.5, d: 14.0,
    color: '#579c3f',
  });

  // --- LANDMARK 1: Bayview Metro Transit Station (Curved Glass Skylight Capsule Canopy) ---
  const metroStationPoly = [
    ...arcPts(128.0, -43.0, 9.5, Math.PI * 0.5, Math.PI * 1.5, 10),
    ...arcPts(159.0, -43.0, 9.5, -Math.PI * 0.5, Math.PI * 0.5, 10),
  ];
  addBuilding({
    id: 'dt_p8_metro_station',
    name: 'Bayview Metro Station',
    kind: 'office_stepped',
    polygon: metroStationPoly,
    floors: 2,
    color: '#dbe6f0',
    roofStyle: 'glass_atrium',
    roofColor: '#38bdf8',
    awnings: [
      { side: 'N', color: '#0284c7', stripeColor: '#f0f9ff' },
      { side: 'S', color: '#0284c7', stripeColor: '#f0f9ff' },
    ],
    rooftopDetails: ['skylight', 'solar'],
  });

  // Kiss-and-Ride Drop-Off Stalls (4 stalls along North shuttle bay)
  for (let i = 0; i < 4; i++) {
    addStall(137.0 + i * 7.2, -62.2, Math.PI / 2, i < 2 ? CAR_COLORS[i + 2] : null, 2.6, 5.2);
  }

  // --- LANDMARK 2: Downtown Multi-Level Parking Deck (Exposed Top-Deck Parking!) ---
  addBuilding({
    id: 'dt_p8_parking_deck',
    name: 'Downtown Parking Deck',
    kind: 'parking_deck',
    polygon: chamferPoly(115.0, -22.5, 171.5, 5.0, { nw: 3.0, ne: 3.0, se: 3.0, sw: 3.0 }),
    floors: 4,
    color: '#94a3b8',
    roofStyle: 'flat_gravel',
    roofColor: '#64748b',
    rooftopDetails: ['solar', 'ac_unit'],
  });
  // Exposed Top-Deck Asphalt Driving Deck + Entry/Exit Ramp Driveways
  addSurface({
    id: 'dt_p8_top_deck_asphalt',
    kind: 'asphalt_lot',
    points: chamferPoly(117.2, -20.5, 169.3, 3.0, { nw: 2.0, ne: 2.0, se: 2.0, sw: 2.0 }),
    color: '#475569',
  });
  addSurface({
    id: 'dt_p8_deck_ramp_east',
    kind: 'driveway',
    x: 174.2, z: -8.8, w: 5.5, d: 9.0,
    color: '#526072',
  });
  addSurface({
    id: 'dt_p8_deck_ramp_south',
    kind: 'driveway',
    x: 143.0, z: 7.5, w: 10.0, d: 5.2,
    color: '#526072',
  });
  // South Lawn flanking Deck Exit Ramp
  addSurface({
    id: 'dt_p8_south_lawn_w',
    kind: 'lawn',
    x: 125.0, z: 7.6, w: 22.0, d: 4.0,
    color: '#5ba141',
  });
  addSurface({
    id: 'dt_p8_south_lawn_e',
    kind: 'lawn',
    x: 161.5, z: 7.6, w: 22.0, d: 4.0,
    color: '#5ba141',
  });

  // 26 Marked Top-Deck Parking Stalls (2 rows of 13) + 16 Parked Cars!
  for (let i = 0; i < 13; i++) {
    const x = 121.0 + i * 3.7;
    const carN = (i % 3 !== 1) ? CAR_COLORS[(i * 3) % CAR_COLORS.length] : null;
    const carS = (i % 2 === 0 || i === 5 || i === 11) ? CAR_COLORS[(i * 5 + 2) % CAR_COLORS.length] : null;
    addStall(x, -16.8, 0, carN, 2.7, 5.2);
    addStall(x, -0.8, 0, carS, 2.7, 5.2);
  }

  // Transit Plaza Micro-Props, Bollards, Trees, Benches, Lamps
  for (let x = 124; x <= 162; x += 6.3) {
    addProp('bollard', x, -57.2, { w: 0.45, d: 0.45, color: '#0284c7' });
  }
  for (const [bx, bz, ang] of [
    [122.0, -29.0, 0], [134.0, -29.0, 0], [152.0, -29.0, 0], [164.0, -29.0, 0],
    [114.5, -42.5, Math.PI / 2], [172.0, -42.5, Math.PI / 2],
  ]) {
    addProp('bench', bx, bz, { w: 2.0, d: 0.7, angle: ang, color: '#0369a1' });
  }
  addProp('newspaper_box', 117.0, -34.0, { w: 0.9, d: 0.7, color: '#0284c7' });
  addProp('newspaper_box', 169.5, -34.0, { w: 0.9, d: 0.7, color: '#dc2626' });
  addProp('trash_bin', 118.5, -31.0, { w: 0.8, d: 0.8, color: '#334155' });
  addProp('trash_bin', 168.5, -31.0, { w: 0.8, d: 0.8, color: '#334155' });
  addProp('umbrella_table', 127.5, -28.0, { w: 2.0, d: 2.0, color: '#0ea5e9' });
  addProp('umbrella_table', 158.0, -28.0, { w: 2.0, d: 2.0, color: '#f59e0b' });

  // Trees & bushes framing the Metro Plaza & Parking Deck
  for (const [tx, tz, kind] of [
    [114.5, -55.0, 'palm_tree'], [122.5, -59.5, 'palm_tree'],
    [172.0, -56.5, 'leafy_tree'], [172.0, -32.5, 'leafy_tree'],
    [109.5, -28.0, 'palm_tree'], [108.5, -16.0, 'leafy_tree'],
    [107.5, -4.0, 'leafy_tree'], [106.5, 5.5, 'palm_tree'],
    [121.0, 7.6, 'leafy_tree'], [131.0, 7.6, 'leafy_tree'],
    [156.0, 7.6, 'leafy_tree'], [167.0, 7.6, 'leafy_tree'],
  ]) {
    addTree(kind, tx, tz, 2.2, kind === 'palm_tree' ? PALM_COLORS[1] : LEAFY_COLORS[2]);
  }
  for (const [bx, bz, c] of [
    [114.5, -49.5, FLOWER_COLORS[4]],
    [109.0, -22.0, BUSH_COLORS[0]],
    [107.8, -10.0, BUSH_COLORS[1]],
    [107.0, 1.0, BUSH_COLORS[2]],
    [172.0, -50.5, FLOWER_COLORS[1]],
    [126.0, 7.6, BUSH_COLORS[0]],
    [161.5, 7.6, BUSH_COLORS[1]],
  ]) {
    addTree(c.startsWith('#3') || c.startsWith('#4') ? 'bush_cluster' : 'flower_bush', bx, bz, 1.3, c);
  }
  addFence('curb_planter', [[114.5, -24.5], [171.5, -24.5]], 0.8);
  addProp('streetlamp', 117.5, -48.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 170.0, -48.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 143.0, -28.5, { w: 0.7, d: 0.7, color: '#fef08a' });
}

// ============================================================================
// 9. PARCEL dt_p9_se_towers — Liberty East Towers (x: 200..236, z: -64..8)
// ============================================================================
{
  addSurface({
    id: 'dt_p9_base_plaza',
    kind: 'concrete_plaza',
    points: rectPoly(199.2, -66.0, 239.2, 10.0),
    color: '#cbd5e1',
  });
  // Sunlit Mid-Block Sculpture & Café Courtyard
  addSurface({
    id: 'dt_p9_mid_walk',
    kind: 'walkway',
    x: 219.2, z: -27.5, w: 39.5, d: 13.0,
    color: '#e2e8f0',
  });
  addSurface({
    id: 'dt_p9_mid_patio',
    kind: 'patio',
    x: 216.5, z: -27.5, w: 26.0, d: 9.8,
    color: '#e5ddd0',
  });
  addSurface({
    id: 'dt_p9_mid_flower',
    kind: 'flowerbed',
    points: circlePoly(222.5, -27.5, 3.0, 16),
    color: '#ec4899',
  });
  // East highway green noise-buffer strip
  addSurface({
    id: 'dt_p9_east_green',
    kind: 'lawn',
    x: 237.6, z: -28.0, w: 3.0, d: 74.5,
    color: '#55963c',
  });

  // --- North Landmark: Liberty Glass Tower (Chamfered 13-Floor Glass Skyscraper + Podium) ---
  addBuilding({
    id: 'dt_p9_liberty_glass_tower',
    name: 'Liberty Glass Tower',
    kind: 'skyscraper',
    polygon: [
      [207, -63.5], [235, -63.5], [235, -36], [214, -36],
      [214, -48], [203, -48], [203, -59.5],
    ],
    floors: 13,
    color: '#3b6ea5',
    roofStyle: 'stepped_glass',
    roofColor: '#1e3a5f',
    awnings: [
      { side: 'N', color: '#0d9488', stripeColor: '#ffffff' },
      { side: 'W', color: '#0d9488', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['antenna', 'skylight', 'ac_unit', 'solar'],
  });
  addBuilding({
    id: 'dt_p9_liberty_podium',
    name: 'Liberty Promenade Retail',
    kind: 'shop',
    polygon: chamferPoly(202.5, -47.5, 213.5, -36, { sw: 2.5 }),
    floors: 4,
    color: '#e2e8f0',
    roofStyle: 'glass_atrium',
    roofColor: '#38bdf8',
    awnings: [
      { side: 'W', color: '#0284c7', stripeColor: '#ffffff' },
      { side: 'S', color: '#0284c7', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['skylight', 'vent'],
  });

  // --- South Landmark: Sunset Twin Terraces (L-Shaped Stepped Tower + Corner Retail) ---
  addBuilding({
    id: 'dt_p9_sunset_tower',
    name: 'Sunset Horizon Tower',
    kind: 'office_stepped',
    polygon: [
      [203, -19.5], [235, -19.5], [235, 7.0], [220, 7.0],
      [220, -4.5], [203, -4.5],
    ],
    floors: 10,
    color: '#64748b',
    roofStyle: 'stepped_glass',
    roofColor: '#334155',
    awnings: [
      { side: 'W', color: '#d97706', stripeColor: '#fef3c7' },
    ],
    rooftopDetails: ['ac_unit', 'solar', 'vent'],
  });
  addBuilding({
    id: 'dt_p9_sunset_corner',
    name: 'Sunset Corner Galleria',
    kind: 'shop',
    polygon: chamferPoly(202.5, -4.0, 219.5, 7.5, { sw: 4.0 }),
    floors: 4,
    color: '#f2e8dc',
    roofStyle: 'flat_gravel',
    roofColor: '#78716c',
    awnings: [
      { side: 'W', color: '#e11d48', stripeColor: '#ffffff' },
      { side: 'S', color: '#e11d48', stripeColor: '#ffffff' },
    ],
    rooftopDetails: ['ac_unit', 'skylight'],
  });

  // Highway hedge buffer + cypress row
  addFence('hedge', [[238.0, -64.5], [238.0, 8.5]], 1.3);
  for (let z = -60; z <= 4; z += 9) {
    addTree('cypress', 237.2, z, 1.1, '#2f6d34');
  }
  // Courtyard café tables, palms, bushes, benches, lamps
  for (const [ux, uz, col] of [
    [206.5, -30.0, '#0284c7'], [211.0, -30.0, '#e11d48'],
    [206.5, -25.0, '#f59e0b'], [211.0, -25.0, '#10b981'],
    [201.4, -39.5, '#0d9488'],
  ]) {
    addProp('umbrella_table', ux, uz, { w: 2.1, d: 2.1, color: col });
  }
  addTree('palm_tree', 216.5, -31.5, 2.2, PALM_COLORS[0]);
  addTree('palm_tree', 216.5, -23.5, 2.2, PALM_COLORS[1]);
  addTree('leafy_tree', 229.5, -27.5, 2.4, LEAFY_COLORS[0]);
  addTree('flower_bush', 222.5, -27.5, 1.45, FLOWER_COLORS[0]);
  addTree('bush_cluster', 227.5, -31.5, 1.3, BUSH_COLORS[0]);
  addTree('bush_cluster', 227.5, -23.5, 1.3, BUSH_COLORS[1]);
  addProp('bench', 219.5, -22.2, { w: 2.0, d: 0.7, angle: 0, color: '#475569' });
  addProp('bench', 219.5, -32.8, { w: 2.0, d: 0.7, angle: 0, color: '#475569' });
  addProp('newspaper_box', 201.2, 6.0, { w: 0.9, d: 0.7, color: '#0284c7' });
  addProp('trash_bin', 201.2, -21.5, { w: 0.8, d: 0.8, color: '#334155' });
  addProp('streetlamp', 215.5, -27.5, { w: 0.7, d: 0.7, color: '#fef08a' });
  addProp('streetlamp', 226.5, -27.5, { w: 0.7, d: 0.7, color: '#fef08a' });
}

// ============================================================================
// 10. CIVIC PLAZA ROUNDABOUT CENTRAL ISLAND (96, -78, radius 15m)
// ============================================================================
{
  const rx = 96;
  const rz = -78;
  // Crisp outer stone curb ring (r = 15.0m)
  addSurface({
    id: 'dt_roundabout_curb_ring',
    kind: 'concrete_plaza',
    points: circlePoly(rx, rz, 14.8, 36),
    color: '#e2e8f0',
  });
  // Manicured circular emerald lawn (r = 13.4m)
  addSurface({
    id: 'dt_roundabout_lawn',
    kind: 'lawn',
    points: circlePoly(rx, rz, 13.4, 36),
    color: '#5ba843',
  });
  // 4 Miniature Radial Stone Paths
  addSurface({
    id: 'dt_roundabout_path_ns',
    kind: 'walkway',
    x: rx, z: rz, w: 2.2, d: 26.8,
    color: '#e8e2d5',
  });
  addSurface({
    id: 'dt_roundabout_path_ew',
    kind: 'walkway',
    x: rx, z: rz, w: 26.8, d: 2.2,
    color: '#e8e2d5',
  });
  // Inner circular flowerbed ring & stone fountain apron
  addSurface({
    id: 'dt_roundabout_flower_ring',
    kind: 'flowerbed',
    points: circlePoly(rx, rz, 6.2, 24),
    color: '#f472b6',
  });
  addSurface({
    id: 'dt_roundabout_fountain_apron',
    kind: 'concrete_plaza',
    points: circlePoly(rx, rz, 4.6, 24),
    color: '#f1ede4',
  });
  // Circular decorative curb planter rim
  const rimPts = circlePoly(rx, rz, 14.1, 32);
  addFence('curb_planter', [...rimPts, rimPts[0]], 0.7);

  // Central Monumental Fountain
  addProp('fountain', rx, rz, { w: 6.4, d: 6.4, color: '#38bdf8', label: 'BAYVIEW PLAZA', destructible: false });

  // 8 Palm Trees evenly spaced at r = 10.6m
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addTree('palm_tree', rx + Math.cos(a) * 10.6, rz + Math.sin(a) * 10.6, 2.2, PALM_COLORS[i % PALM_COLORS.length]);
  }
  // 8 Flower Bushes staggered at r = 7.6m
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    addTree('flower_bush', rx + Math.cos(a) * 7.6, rz + Math.sin(a) * 7.6, 1.25, FLOWER_COLORS[i % FLOWER_COLORS.length]);
  }
  // 4 Decorative Streetlamps at r = 12.2m (NW, NE, SE, SW)
  for (let i = 0; i < 4; i++) {
    const a = (i + 0.5) * (Math.PI / 2);
    addProp('streetlamp', rx + Math.cos(a) * 12.2, rz + Math.sin(a) * 12.2, { w: 0.75, d: 0.75, color: '#fef08a' });
  }
}

// ============================================================================
// 11. DOWNTOWN STREETSCAPE: TRAFFIC LIGHTS, AVENUE LAMPS, HYDRANTS & STREET TREES
// ============================================================================
{
  // Traffic lights at EVERY major Downtown intersection (placed safely on sidewalk corners!)
  const trafficLightPlacements = [
    // central_spine (-14) x dt_precinct_st (-176)
    [-2.5, -186.5], [-2.5, -165.5],
    // central_spine (-14) x dt_west_ave (-78)
    [-2.5, -89.5], [-2.5, -66.5],
    // central_spine (-14) x mid_cross_north (22)
    [-2.5, 10.5],
    // dt_north_ave (96) x dt_precinct_st (-176)
    [84.5, -186.5], [107.5, -186.5], [84.5, -165.5], [107.5, -165.5],
    // dt_east_spine (188) x dt_precinct_st (-176)
    [177.5, -186.5], [198.5, -186.5], [177.5, -165.5], [198.5, -165.5],
    // dt_east_spine (188) x dt_east_ave (-78)
    [177.5, -89.5], [198.5, -89.5], [177.5, -66.5], [198.5, -66.5],
    // dt_east_spine (188) x mid_cross_north (22)
    [177.5, 10.5], [198.5, 10.5],
    // mid_diagonal (88) x mid_cross_north (22)
    [76.5, 10.5], [100.5, 10.5],
  ];
  for (const [tx, tz] of trafficLightPlacements) {
    addProp('traffic_light', tx, tz, { w: 1.0, d: 1.0, color: '#1e293b', destructible: true });
  }

  // Avenue Streetlamps lining every Downtown street curb (kept safely outside road.width/2 + 1.5m!)
  const avenueLamps = [
    // Grand Central Blvd East Curb (x = -2.2)
    [-2.2, -230], [-2.2, -206], [-2.2, -152], [-2.2, -128], [-2.2, -104], [-2.2, -52], [-2.2, -28], [-2.2, -4],
    // Precinct North Ave West & East Curbs (x = 84.8, 107.2)
    [84.8, -230], [84.8, -206], [107.2, -230], [107.2, -206],
    [84.8, -152], [84.8, -128], [107.2, -152], [107.2, -128],
    // Harborview East St West & East Curbs (x = 177.2, 198.8)
    [177.2, -230], [177.2, -206], [198.8, -230], [198.8, -206],
    [177.2, -152], [177.2, -128], [177.2, -104], [198.8, -152], [198.8, -128], [198.8, -104],
    [177.2, -52], [177.2, -28], [177.2, -4], [198.8, -52], [198.8, -28], [198.8, -4],
    // HQ Blvd North & South Curbs (z = -186.8, -165.2)
    [22, -186.8], [56, -186.8], [126, -186.8], [158, -186.8], [218, -186.8],
    [22, -165.2], [56, -165.2], [126, -165.2], [158, -165.2], [218, -165.2],
    // Liberty Ave West & East Curbs (z = -89.5, -66.5)
    [22, -89.5], [52, -89.5], [142, -89.5], [164, -89.5], [218, -89.5],
    [22, -66.5], [52, -66.5], [142, -66.5], [164, -66.5], [218, -66.5],
    // Midtown Promenade West & East Curbs (following diagonal!)
    [midDiagX(-34) - 11.2, -34], [midDiagX(-10) - 11.2, -10],
    [midDiagX(-34) + 11.2, -34], [midDiagX(-10) + 11.2, -10],
    // Sunset Blvd North Curb (z = 10.2)
    [22, 10.2], [52, 10.2], [126, 10.2], [158, 10.2], [218, 10.2],
    // Outer Roundabout Promenade Lamps (r = 31.0m at 4 diagonal shoulders)
    [96 - 22.0, -78 - 22.0], [96 + 22.0, -78 - 22.0],
    [96 - 22.0, -78 + 22.0], [96 + 22.0, -78 + 22.0],
  ];
  for (const [lx, lz] of avenueLamps) {
    addProp('streetlamp', lx, lz, { w: 0.7, d: 0.7, color: '#fef08a' });
  }

  // Fire Hydrants at Downtown street corners & mid-block hydrants
  const hydrants = [
    [-1.2, -193], [83.2, -193], [108.8, -193], [176.0, -193], [200.0, -193],
    [-1.2, -158], [83.2, -158], [108.8, -158], [176.0, -158], [200.0, -158],
    [-1.2, -96], [176.0, -96], [200.0, -96],
    [-1.2, -60], [176.0, -60], [200.0, -60],
    [-1.2, 4], [74.0, 4], [104.0, 4], [176.0, 4], [200.0, 4],
  ];
  for (const [hx, hz] of hydrants) {
    addProp('fire_hydrant', hx, hz, { w: 0.65, d: 0.65, color: '#dc2626', destructible: true });
  }

  // Street-Side Boulevard Trees (crisp urban tree grates along avenues)
  const streetTrees = [
    [-1.0, -218, 'leafy_tree'], [-1.0, -140, 'leafy_tree'], [-1.0, -114, 'leafy_tree'], [-1.0, -40, 'leafy_tree'], [-1.0, -16, 'leafy_tree'],
    [83.2, -218, 'leafy_tree'], [108.8, -218, 'palm_tree'], [108.8, -140, 'leafy_tree'],
    [176.2, -218, 'palm_tree'], [199.8, -218, 'palm_tree'],
    [176.2, -146, 'leafy_tree'], [199.8, -146, 'leafy_tree'], [199.8, -114, 'leafy_tree'],
    [176.2, -40, 'palm_tree'], [199.8, -40, 'palm_tree'], [199.8, -14, 'leafy_tree'],
    [34, -187.4, 'leafy_tree'], [68, -187.4, 'leafy_tree'],
    [34, -65.2, 'palm_tree'], [148, -65.2, 'palm_tree'], [216, -65.2, 'palm_tree'],
    [22, 9.2, 'leafy_tree'], [216, 9.2, 'palm_tree'],
  ];
  streetTrees.forEach(([x, z, kind], idx) => {
    addTree(kind, x, z, 1.9, kind === 'palm_tree' ? PALM_COLORS[idx % PALM_COLORS.length] : LEAFY_COLORS[idx % LEAFY_COLORS.length]);
  });
}

// ============================================================================
// SELF-CHECK VALIDATION SUITE (Roads, River, Repair Zone, Building Overlaps)
// ============================================================================

function distPointToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  let t = lenSq > 0 ? ((px - ax) * dx + (pz - az) * dz) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cz = az + t * dz;
  return Math.hypot(px - cx, pz - cz);
}

function distPointToPolyline(px, pz, pts, closed = false) {
  let minD = Infinity;
  const segCount = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < segCount; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = distPointToSeg(px, pz, a[0], a[1], b[0], b[1]);
    if (d < minD) minD = d;
  }
  return minD;
}

function pointInPoly(px, pz, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], zi = poly[i][1];
    const xj = poly[j][0], zj = poly[j][1];
    const intersect = ((zi > pz) !== (zj > pz)) &&
      (px < ((xj - xi) * (pz - zi)) / ((zj - zi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function buildingSamplePoints(b) {
  const samples = [];
  if (b.polygon) {
    const poly = b.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const c = poly[(i + 1) % poly.length];
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const steps = Math.max(2, Math.ceil(len / 1.5));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        samples.push([a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]);
      }
    }
    const bb = polyBounds(poly);
    for (let x = bb.x - bb.w / 2 + 1; x < bb.x + bb.w / 2; x += 2.5) {
      for (let z = bb.z - bb.d / 2 + 1; z < bb.z + bb.d / 2; z += 2.5) {
        if (pointInPoly(x, z, poly)) samples.push([x, z]);
      }
    }
  } else if (b.radius) {
    samples.push([b.x, b.z]);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      samples.push([b.x + Math.cos(a) * b.radius, b.z + Math.sin(a) * b.radius]);
    }
  } else {
    const poly = rectPoly(b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2);
    return buildingSamplePoints({ polygon: poly });
  }
  return samples;
}

function runSelfChecks() {
  const errors = [];
  const warnings = [];

  // 1. Check ALL solid buildings against every road (road.width/2 + 2.2m, and warn if < +2.5m) & river (riverWidth/2 + 2m)
  const riverHalf = skeleton.riverWidth / 2;
  for (const b of buildings) {
    const pts = buildingSamplePoints(b);
    for (const road of skeleton.roads) {
      const reqHard = road.width / 2 + 2.2;
      const reqStrict = road.width / 2 + 2.5;
      let minRoadDist = Infinity;
      for (const [px, pz] of pts) {
        const d = distPointToPolyline(px, pz, road.points, Boolean(road.closed));
        if (d < minRoadDist) minRoadDist = d;
      }
      if (!b.driveThrough && minRoadDist < reqHard) {
        errors.push(`SOLID BUILDING "${b.id}" violates road "${road.id}" clearance: dist=${minRoadDist.toFixed(2)}m < ${reqHard.toFixed(2)}m`);
      } else if (!b.driveThrough && minRoadDist < reqStrict) {
        warnings.push(`Building "${b.id}" is within 2.5m of road "${road.id}": dist=${minRoadDist.toFixed(2)}m`);
      }
    }
    let minRiverDist = Infinity;
    for (const [px, pz] of pts) {
      const d = distPointToPolyline(px, pz, skeleton.riverCenterline, false);
      if (d < minRiverDist) minRiverDist = d;
    }
    if (!b.driveThrough && minRiverDist < riverHalf + 2.0) {
      errors.push(`SOLID BUILDING "${b.id}" violates river clearance: dist=${minRiverDist.toFixed(2)}m < ${riverHalf + 2.0}m`);
    }
  }

  // 2. Check solid non-driveThrough buildings don't block repair_police_hq (144, -135, r=9m)
  const repair = skeleton.repairStations.find((r) => r.id === 'repair_police_hq');
  for (const b of buildings) {
    if (b.driveThrough) continue;
    const pts = buildingSamplePoints(b);
    for (const [px, pz] of pts) {
      const d = Math.hypot(px - repair.x, pz - repair.z);
      if (d < repair.radius) {
        errors.push(`SOLID BUILDING "${b.id}" intrudes on repair_police_hq radius: dist=${d.toFixed(2)}m < ${repair.radius}m`);
        break;
      }
    }
  }

  // 3. Check solid buildings don't overlap each other
  const solidBuildings = buildings.filter((b) => !b.driveThrough && b.polygon);
  for (let i = 0; i < solidBuildings.length; i++) {
    for (let j = i + 1; j < solidBuildings.length; j++) {
      const a = solidBuildings[i];
      const b = solidBuildings[j];
      const ptsA = buildingSamplePoints(a);
      for (const [px, pz] of ptsA) {
        if (pointInPoly(px, pz, b.polygon)) {
          errors.push(`BUILDING OVERLAP between "${a.id}" and "${b.id}" at (${px.toFixed(1)}, ${pz.toFixed(1)})`);
          break;
        }
      }
    }
  }

  // 4. Check NO props or trees sit on road asphalt (road.width/2 + 0.5m)
  for (const p of props) {
    for (const road of skeleton.roads) {
      const d = distPointToPolyline(p.x, p.z, road.points, Boolean(road.closed));
      if (d < road.width / 2 + 0.4) {
        errors.push(`PROP "${p.kind}" at (${p.x}, ${p.z}) overlaps road "${road.id}" asphalt: dist=${d.toFixed(2)}m < ${(road.width / 2 + 0.4).toFixed(2)}m`);
      }
    }
  }
  for (const g of greenery) {
    for (const road of skeleton.roads) {
      const d = distPointToPolyline(g.x, g.z, road.points, Boolean(road.closed));
      if (d < road.width / 2 + 0.4) {
        errors.push(`GREENERY "${g.kind}" at (${g.x}, ${g.z}) overlaps road "${road.id}" asphalt: dist=${d.toFixed(2)}m < ${(road.width / 2 + 0.4).toFixed(2)}m`);
      }
    }
  }

  // 5. Check every Downtown parcel center is covered by at least one surface
  for (const parcel of skeleton.parcels.downtown) {
    const cx = (parcel.bounds.xMin + parcel.bounds.xMax) / 2;
    const cz = (parcel.bounds.zMin + parcel.bounds.zMax) / 2;
    const covered = surfaces.some((s) => {
      if (s.points) return pointInPoly(cx, cz, s.points);
      return Math.abs(cx - s.x) <= s.w / 2 && Math.abs(cz - s.z) <= s.d / 2;
    });
    if (!covered) {
      errors.push(`PARCEL "${parcel.id}" center (${cx}, ${cz}) is not covered by any base surface!`);
    }
  }

  return { errors, warnings };
}

// ============================================================================
// OUTPUT & SUMMARY
// ============================================================================

const downtownPlan = {
  district: 'downtown',
  summary:
    'Dense, sunlit coastal civic and financial core anchored by the U-shaped Bayview Police HQ & Motor Pool, lush Civic Park with diagonal walkways and central fountain, Grand Hotel with curved VIP porte-cochère, neoclassical Central Bank & Clocktower, glass-canopied Metro Station & Multi-Level Parking Deck, stepped skyline skyscrapers, and the manicured Civic Plaza Roundabout island.',
  surfaces,
  buildings,
  parkingStalls,
  fencesAndHedges,
  greenery,
  props,
};

const { errors, warnings } = runSelfChecks();

fs.writeFileSync(outputPath, JSON.stringify(downtownPlan, null, 2), 'utf8');

const parkedCars = parkingStalls.filter((s) => s.parkedCarColor).length;
const propCounts = {};
for (const p of props) propCounts[p.kind] = (propCounts[p.kind] || 0) + 1;
const greenCounts = {};
for (const g of greenery) greenCounts[g.kind] = (greenCounts[g.kind] || 0) + 1;

console.log('=== Bayview City — Downtown 2D Plan Generated ===');
console.log(`Output: ${outputPath}`);
console.log(`Parcels covered: ${skeleton.parcels.downtown.length} + Roundabout Central Island`);
console.log(`Surfaces:         ${surfaces.length}`);
console.log(`Buildings:        ${buildings.length} (${buildings.filter((b) => !b.driveThrough).length} solid, ${buildings.filter((b) => b.driveThrough).length} drive-through canopies)`);
console.log(`Parking stalls:   ${parkingStalls.length} (${parkedCars} parked cars/cruisers)`);
console.log(`Fences & Hedges:  ${fencesAndHedges.length}`);
console.log(`Greenery:         ${greenery.length}`, greenCounts);
console.log(`Props:            ${props.length}`, propCounts);
console.log(`Warnings:         ${warnings.length}`);
for (const w of warnings) console.warn('  [WARN]', w);
console.log(`Collision Errors: ${errors.length}`);
for (const e of errors) console.error('  [ERROR]', e);

if (errors.length > 0) {
  process.exitCode = 1;
}
