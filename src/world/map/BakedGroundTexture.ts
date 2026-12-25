import * as THREE from 'three';
import type { MasterCity2DData } from './MasterPlanAdapter';
import type { CityBlueprint } from './CityBlueprint';

const SURFACE_COLORS: Record<string, string> = {
  lawn: '#62903c',
  concrete_plaza: '#cfc9b6',
  asphalt_lot: '#4e5451',
  driveway: '#bfb9a7',
  patio: '#dad1ba',
  walkway: '#ded7c5',
  pool_water: '#2fb8eb',
  flowerbed: '#507d30',
  gravel: '#a49b87',
  court: '#2d7a64',
  dock_apron: '#848b91',
};

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeOffscreen(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D Canvas unavailable');
  return [c, ctx];
}

function addTileableMottle(
  ctx: CanvasRenderingContext2D,
  size: number,
  count: number,
  minR: number,
  maxR: number,
  light: string,
  dark: string,
  rng: () => number,
): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const r = minR + rng() * (maxR - minR);
    const col = rng() > 0.48 ? light : dark;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx + r < 0 || cx - r > size || cy + r < 0 || cy - r > size) continue;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

function addMicroGrain(
  ctx: CanvasRenderingContext2D,
  size: number,
  strength: number,
  rng: () => number,
): void {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const delta = (rng() - 0.5) * strength;
    d[i] = Math.max(0, Math.min(255, d[i] + delta));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + delta));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + delta));
  }
  ctx.putImageData(img, 0, 0);
}

interface GroundPatterns {
  grass: HTMLCanvasElement;
  asphalt: HTMLCanvasElement;
  highway: HTMLCanvasElement;
  alley: HTMLCanvasElement;
  sidewalk: HTMLCanvasElement;
  plaza: HTMLCanvasElement;
  pool: HTMLCanvasElement;
}

/**
 * Builds crisp seamless procedural surface tiles once and applies them as world-scaled
 * CanvasPatterns across all 4 quadrants — zero giant pixel squares, lush Smash Cops Heat detail!
 */
function buildGroundPatternCanvases(): GroundPatterns {
  // 1. Sun-dappled California Grass (256x256 -> 18m world repeat)
  const [grass, gCtx] = makeOffscreen(256);
  const gRng = createRng(4101);
  gCtx.fillStyle = '#5e8d3b';
  gCtx.fillRect(0, 0, 256, 256);
  gCtx.fillStyle = 'rgba(148, 192, 82, 0.14)';
  gCtx.fillRect(0, 0, 128, 256);
  addTileableMottle(gCtx, 256, 75, 10, 38, 'rgba(166,208,86,0.18)', 'rgba(38,68,22,0.18)', gRng);
  addTileableMottle(gCtx, 256, 90, 4, 12, 'rgba(186,222,102,0.12)', 'rgba(32,58,18,0.13)', gRng);
  addMicroGrain(gCtx, 256, 15, gRng);

  // 2. Warm Sun-Washed Urban Asphalt (256x256 -> 12m world repeat)
  const [asphalt, aCtx] = makeOffscreen(256);
  const aRng = createRng(4102);
  aCtx.fillStyle = '#5a605a';
  aCtx.fillRect(0, 0, 256, 256);
  addTileableMottle(aCtx, 256, 65, 10, 36, 'rgba(235,232,218,0.07)', 'rgba(18,22,20,0.09)', aRng);
  addMicroGrain(aCtx, 256, 17, aRng);

  // 3. Expressway Charcoal Tarmac (256x256 -> 14m world repeat)
  const [highway, hCtx] = makeOffscreen(256);
  const hRng = createRng(4103);
  hCtx.fillStyle = '#4a5056';
  hCtx.fillRect(0, 0, 256, 256);
  addTileableMottle(hCtx, 256, 55, 12, 38, 'rgba(220,228,238,0.06)', 'rgba(14,18,22,0.1)', hRng);
  addMicroGrain(hCtx, 256, 16, hRng);

  // 4. Alley Warm Concrete-Asphalt (256x256 -> 10m world repeat)
  const [alley, alCtx] = makeOffscreen(256);
  const alRng = createRng(4104);
  alCtx.fillStyle = '#757065';
  alCtx.fillRect(0, 0, 256, 256);
  addTileableMottle(alCtx, 256, 55, 8, 28, 'rgba(240,235,220,0.09)', 'rgba(36,33,28,0.1)', alRng);
  addMicroGrain(alCtx, 256, 16, alRng);

  // 5. Crisp Sidewalk Paving Slabs (256x256 -> 4.8m world repeat)
  const [sidewalk, sCtx] = makeOffscreen(256);
  const sRng = createRng(4105);
  sCtx.fillStyle = '#d5ceb9';
  sCtx.fillRect(0, 0, 256, 256);
  addTileableMottle(sCtx, 256, 45, 12, 36, 'rgba(255,252,240,0.1)', 'rgba(92,84,68,0.09)', sRng);
  addMicroGrain(sCtx, 256, 10, sRng);
  for (let i = 0; i < 256; i += 64) {
    sCtx.fillStyle = 'rgba(84, 78, 66, 0.32)';
    sCtx.fillRect(i, 0, 2, 256);
    sCtx.fillRect(0, i, 256, 2);
    sCtx.fillStyle = 'rgba(255, 252, 244, 0.34)';
    sCtx.fillRect(i + 2, 0, 1.5, 256);
    sCtx.fillRect(0, i + 2, 256, 1.5);
  }

  // 6. Brushed Concrete Plaza / Driveway Pavers (256x256 -> 7m world repeat)
  const [plaza, pCtx] = makeOffscreen(256);
  const pRng = createRng(4106);
  pCtx.fillStyle = '#cbc4b1';
  pCtx.fillRect(0, 0, 256, 256);
  addTileableMottle(pCtx, 256, 50, 12, 34, 'rgba(255,252,244,0.09)', 'rgba(85,80,70,0.09)', pRng);
  addMicroGrain(pCtx, 256, 12, pRng);
  for (let i = 0; i < 256; i += 128) {
    pCtx.fillStyle = 'rgba(72, 68, 60, 0.24)';
    pCtx.fillRect(i, 0, 2, 256);
    pCtx.fillRect(0, i, 256, 2);
  }

  // 7. Sparkling Turquoise Swimming Pool Caustics (256x256 -> 7m world repeat)
  const [pool, poCtx] = makeOffscreen(256);
  const poRng = createRng(4107);
  poCtx.fillStyle = '#22b2e3';
  poCtx.fillRect(0, 0, 256, 256);
  addTileableMottle(poCtx, 256, 48, 8, 28, 'rgba(175,245,255,0.34)', 'rgba(12,115,158,0.28)', poRng);
  poCtx.strokeStyle = 'rgba(215, 250, 255, 0.3)';
  poCtx.lineWidth = 2;
  for (let i = 0; i < 24; i++) {
    const x = poRng() * 256;
    const y = poRng() * 256;
    const r = 8 + poRng() * 14;
    poCtx.beginPath();
    poCtx.arc(x, y, r, 0, Math.PI * 2);
    poCtx.stroke();
  }

  return { grass, asphalt, highway, alley, sidewalk, plaza, pool };
}

function makeScaledPattern(
  ctx: CanvasRenderingContext2D,
  tile: HTMLCanvasElement,
  worldMetersPerTile: number,
): CanvasPattern | string {
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return '#5c8a3a';
  const scale = worldMetersPerTile / tile.width;
  pat.setTransform(new DOMMatrix().scale(scale, scale));
  return pat;
}

/**
 * Bakes a crisp 4096x4096 quadrant tile covering [xMin..xMax] x [zMin..zMax].
 * Using 2x2 tiles of 4096x4096 gives an effective 8192x8192 (14.6 px/m) ground & road atlas
 * with ZERO Z-fighting, ZERO pinched corners, painterly ground textures, and only 4 draw calls total!
 */
function bakeGroundRegion(
  master: MasterCity2DData,
  blueprint: CityBlueprint,
  patterns: GroundPatterns,
  xMin: number,
  xMax: number,
  zMin: number,
  zMax: number,
  resolution = 4096,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = resolution;
  canvas.height = resolution;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D Canvas unavailable for baked city ground');

  const spanX = xMax - xMin;
  const spanZ = zMax - zMin;
  const pxPerMX = resolution / spanX;
  const pxPerMZ = resolution / spanZ;

  const patGrass = makeScaledPattern(ctx, patterns.grass, 20);
  const patAsphalt = makeScaledPattern(ctx, patterns.asphalt, 12);
  const patAlley = makeScaledPattern(ctx, patterns.alley, 10);
  const patSidewalk = makeScaledPattern(ctx, patterns.sidewalk, 5.2);
  const patPlaza = makeScaledPattern(ctx, patterns.plaza, 8.0);
  const patPool = makeScaledPattern(ctx, patterns.pool, 7.5);

  ctx.save();
  ctx.scale(pxPerMX, pxPerMZ);
  ctx.translate(-xMin, -zMin);

  const strokePoly = (
    pts: [number, number][],
    width: number,
    style: string | CanvasPattern,
    dash: number[] = [],
    closed = false,
  ) => {
    if (!pts || pts.length < 2) return;
    ctx.save();
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (dash.length) ctx.setLineDash(dash);
    ctx.beginPath();
    pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    if (closed) ctx.closePath();
    ctx.stroke();
    ctx.restore();
  };

  const offsetPolyline = (pts: [number, number][], offset: number): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      const tx = next[0] - prev[0];
      const tz = next[1] - prev[1];
      const len = Math.hypot(tx, tz) || 1;
      const nx = -tz / len;
      const nz = tx / len;
      out.push([pts[i][0] + nx * offset, pts[i][1] + nz * offset]);
    }
    return out;
  };

  // 1. Base sunlit California mottled grass backdrop
  ctx.fillStyle = patGrass;
  ctx.fillRect(xMin, zMin, spanX, spanZ);

  // 2. All 460 wall-to-wall parcel surfaces (lawns, plazas, asphalt lots, driveways, pools, courts)
  const allDistricts = Object.values(master.districts);
  const surfaceOrder = [
    'lawn',
    'dock_apron',
    'concrete_plaza',
    'asphalt_lot',
    'gravel',
    'patio',
    'driveway',
    'walkway',
    'court',
    'flowerbed',
    'pool_water',
  ];

  for (const kind of surfaceOrder) {
    for (const d of allDistricts) {
      for (const sf of d.surfaces) {
        if (sf.kind !== kind) continue;
        const baseFill: string | CanvasPattern =
          sf.kind === 'lawn'
            ? patGrass
            : sf.kind === 'asphalt_lot'
              ? patAsphalt
              : sf.kind === 'concrete_plaza' || sf.kind === 'patio' || sf.kind === 'driveway'
                ? patPlaza
                : sf.kind === 'walkway'
                  ? patSidewalk
                  : sf.kind === 'pool_water'
                    ? patPool
                    : sf.color || SURFACE_COLORS[sf.kind] || '#8a9198';

        // Optional subtle color tint overlay when the 2D plan specified a custom surface shade
        const tintColor =
          sf.color && (sf.kind === 'concrete_plaza' || sf.kind === 'patio' || sf.kind === 'dock_apron')
            ? sf.color
            : null;

        const stroke =
          sf.kind === 'pool_water'
            ? '#f8fafc'
            : sf.kind === 'court'
              ? '#f8fafc'
              : sf.kind === 'flowerbed'
                ? '#36581f'
                : sf.kind === 'driveway' || sf.kind === 'patio'
                  ? 'rgba(72, 68, 58, 0.22)'
                  : null;

        if (Array.isArray(sf.points) && sf.points.length >= 3) {
          ctx.beginPath();
          sf.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
          ctx.closePath();
          ctx.fillStyle = baseFill;
          ctx.fill();
          if (tintColor) {
            ctx.save();
            ctx.globalAlpha = 0.28;
            ctx.fillStyle = tintColor;
            ctx.fill();
            ctx.restore();
          }
          if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = sf.kind === 'pool_water' ? 0.72 : 0.26;
            ctx.stroke();
          }
        } else if (sf.w && sf.d && sf.x !== undefined && sf.z !== undefined) {
          ctx.save();
          ctx.translate(sf.x, sf.z);
          if (sf.angle) ctx.rotate(sf.angle);
          ctx.fillStyle = baseFill;
          ctx.fillRect(-sf.w * 0.5, -sf.d * 0.5, sf.w, sf.d);
          if (tintColor) {
            ctx.globalAlpha = 0.28;
            ctx.fillStyle = tintColor;
            ctx.fillRect(-sf.w * 0.5, -sf.d * 0.5, sf.w, sf.d);
            ctx.globalAlpha = 1;
          }
          if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = sf.kind === 'pool_water' ? 0.72 : 0.26;
            ctx.strokeRect(-sf.w * 0.5, -sf.d * 0.5, sf.w, sf.d);
          }
          ctx.restore();
        }
      }
    }
  }

  // 3. Concrete Sidewalk & Grass Verge shoulders (skip elevated highway & bridges!)
  const groundRoads = master.roads.filter((r) => r.kind !== 'bridge' && r.kind !== 'highway');
  for (const r of groundRoads) {
    const totalSide = r.width + (r.vergeWidth || 0) * 2 + (r.sidewalkWidth || 0) * 2;
    if (totalSide > r.width) {
      // Soft sidewalk outer edge shadow + tiled sandstone concrete sidewalk
      strokePoly(r.points, totalSide + 0.5, 'rgba(30, 38, 24, 0.22)', [], r.closed);
      strokePoly(r.points, totalSide, patSidewalk, [], r.closed);
    }
  }
  for (const r of groundRoads) {
    if (r.vergeWidth > 0) {
      // Subtle concrete lip + lush mottled grass verge between sidewalk and road curb
      strokePoly(r.points, r.width + r.vergeWidth * 2 + 0.35, 'rgba(55, 62, 46, 0.26)', [], r.closed);
      strokePoly(r.points, r.width + r.vergeWidth * 2, patGrass, [], r.closed);
    }
  }

  // Paint landscaped concrete embankment skirt cleanly beneath the elevated perimeter highway
  const hwRing = master.roads.find((r) => r.kind === 'highway');
  if (hwRing) {
    strokePoly(hwRing.points, hwRing.width + 8.5, 'rgba(22, 32, 22, 0.26)', [], false);
    strokePoly(hwRing.points, hwRing.width + 4.5, patPlaza, [], false);
  }

  // 4. Unified Road Curb Edge Pass (clean concrete gutters along EVERY ground road & curve!)
  const kindOrder: Record<string, number> = { alley: 0, suburban: 1, port: 2, avenue: 3 };
  const sortedRoads = [...groundRoads].sort(
    (a, b) => (kindOrder[a.kind] ?? 1) - (kindOrder[b.kind] ?? 1),
  );

  for (const r of sortedRoads) {
    const curbOuter = r.kind === 'alley' ? '#a7a193' : '#cbc5b2';
    strokePoly(r.points, r.width + 1.25, 'rgba(20, 24, 20, 0.24)', [], r.closed);
    strokePoly(r.points, r.width + 0.95, curbOuter, [], r.closed);
  }

  // Neat American suburban cul-de-sac turnaround at the west end of Cedar Ridge Road (-226, -196)
  ctx.beginPath();
  ctx.arc(-226, -196, 10.6, 0, Math.PI * 2);
  ctx.fillStyle = patSidewalk;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-226, -196, 8.6, 0, Math.PI * 2);
  ctx.fillStyle = '#cbc5b2';
  ctx.fill();

  // 5. Unified Seamless Asphalt Pass (ALL ground roads merge with smooth rounded corners & mineral grain!)
  for (const r of sortedRoads) {
    const asphaltPat = r.kind === 'alley' ? patAlley : patAsphalt;
    strokePoly(r.points, r.width, asphaltPat, [], r.closed);
  }

  // Fill Cedar Ridge cul-de-sac asphalt + central grassy planter island
  ctx.beginPath();
  ctx.arc(-226, -196, 8.1, 0, Math.PI * 2);
  ctx.fillStyle = patAsphalt;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-226, -196, 2.8, 0, Math.PI * 2);
  ctx.fillStyle = '#cbc5b2';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-226, -196, 2.4, 0, Math.PI * 2);
  ctx.fillStyle = patGrass;
  ctx.fill();

  // 5b. Subtle Tire-Wear Tracks & Curb Gutter Ambient Occlusion (signature Smash Cops Heat road realism!)
  for (const r of sortedRoads) {
    if (r.kind === 'alley') continue;
    // Soft dark gutter shadow hugging the curb inside the road
    strokePoly(r.points, r.width - 0.15, 'rgba(18, 22, 20, 0.18)', [], r.closed);
    strokePoly(r.points, r.width - 1.15, patAsphalt, [], r.closed);

    // Subtle darkened tire tracks down each travel lane
    const laneTrackOffset = r.width >= 15 ? r.width * 0.25 : r.width * 0.26;
    const trackWidth = r.width >= 15 ? 2.4 : 1.7;
    for (const side of [-1, 1]) {
      const trackPts = offsetPolyline(r.points, side * laneTrackOffset);
      strokePoly(trackPts, trackWidth, 'rgba(20, 24, 22, 0.14)', [], r.closed);
    }
  }

  // 6. Road Markings (Double Yellow Centerlines + White Dashed Lanes)
  for (const r of sortedRoads) {
    if (r.kind === 'alley') {
      strokePoly(r.points, 0.22, 'rgba(255,255,255,0.16)', [2.4, 2.4], r.closed);
      continue;
    }
    // Dashed white lane dividers on 4-lane roads
    if (r.width >= 15) {
      const laneOff = r.width * 0.25;
      for (const side of [-1, 1]) {
        const offsetPts = offsetPolyline(r.points, side * laneOff);
        strokePoly(offsetPts, 0.26, 'rgba(246,246,240,0.82)', [2.8, 3.2], r.closed);
      }
    }
    // Crisp double yellow centerline
    strokePoly(r.points, 0.92, '#e8bf36', [], r.closed);
    strokePoly(r.points, 0.28, patAsphalt, [], r.closed);
  }

  // 7. Clean Intersection Centers (erase yellow centerlines ONLY inside the exact intersection core!)
  for (const node of blueprint.roadGraph.nodes.values()) {
    if (node.neighbors.length < 3) continue;
    if (Math.abs(node.x) > 235 || Math.abs(node.z) > 235) continue;
    let maxW = 10;
    for (const r of sortedRoads) {
      for (let i = 0; i < r.points.length - 1; i++) {
        const [ax, az] = r.points[i];
        const [bx, bz] = r.points[i + 1];
        const dx = bx - ax;
        const dz = bz - az;
        const lenSq = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((node.x - ax) * dx + (node.z - az) * dz) / lenSq));
        const d = Math.hypot(node.x - (ax + dx * t), node.z - (az + dz * t));
        if (d < 4) maxW = Math.max(maxW, r.width);
      }
    }
    ctx.beginPath();
    ctx.arc(node.x, node.z, maxW * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = patAsphalt;
    ctx.fill();
  }

  // 8. All 51 Crisp White Zebra Crosswalks (with subtle weathered edge framing)
  for (const cw of master.crosswalks) {
    ctx.save();
    ctx.translate(cw.x, cw.z);
    ctx.rotate(cw.angle);
    const stripes = Math.max(4, Math.floor(cw.width / 2.0));
    const step = cw.width / stripes;
    for (let i = 0; i < stripes; i++) {
      const xOff = -cw.width * 0.5 + i * step + step * 0.22;
      ctx.fillStyle = 'rgba(20, 24, 22, 0.16)';
      ctx.fillRect(xOff - 0.08, -1.58, step * 0.52 + 0.16, 3.16);
      ctx.fillStyle = 'rgba(246, 245, 238, 0.88)';
      ctx.fillRect(xOff, -1.5, step * 0.52, 3.0);
    }
    ctx.restore();
  }

  // 9. All 215 Crisp White Parking Stall Markings
  for (const d of allDistricts) {
    for (const st of d.parkingStalls) {
      ctx.save();
      ctx.translate(st.x, st.z);
      if (st.angle) ctx.rotate(st.angle);
      ctx.strokeStyle = 'rgba(246, 246, 240, 0.68)';
      ctx.lineWidth = 0.2;
      ctx.strokeRect(-st.w * 0.5, -st.d * 0.5, st.w, st.d);
      ctx.restore();
    }
  }

  // 10. Ground Contact Ambient Occlusion beneath every building & hedge (grounds 3D architecture into terrain!)
  ctx.save();
  for (const d of allDistricts) {
    for (const b of d.buildings) {
      if (b.driveThrough) continue;
      ctx.fillStyle = 'rgba(16, 24, 18, 0.22)';
      if (typeof b.radius === 'number') {
        ctx.beginPath();
        ctx.arc(b.x, b.z, b.radius + 1.0, 0, Math.PI * 2);
        ctx.fill();
      } else if (Array.isArray(b.polygon) && b.polygon.length >= 3) {
        ctx.beginPath();
        b.polygon.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
        ctx.closePath();
        ctx.lineWidth = 2.0;
        ctx.strokeStyle = 'rgba(16, 24, 18, 0.24)';
        ctx.stroke();
        ctx.fill();
      } else {
        const w = (b.w ?? 10) + 1.4;
        const dep = (b.d ?? 10) + 1.4;
        ctx.save();
        ctx.translate(b.x, b.z);
        if (b.angle) ctx.rotate(b.angle);
        ctx.fillRect(-w * 0.5, -dep * 0.5, w, dep);
        ctx.restore();
      }
    }
    for (const f of d.fencesAndHedges) {
      if (f.kind === 'seawall') continue;
      strokePoly(f.points, (f.width ?? 0.75) + 0.85, 'rgba(16, 24, 16, 0.2)');
    }
  }
  ctx.restore();

  // 11. Harbor Canal concrete bank bed painted cleanly underneath the 3D water ribbon
  strokePoly(master.riverCenterline, master.riverWidth + 7.8, 'rgba(20, 26, 28, 0.28)');
  strokePoly(master.riverCenterline, master.riverWidth + 7.0, patPlaza);
  strokePoly(master.riverCenterline, master.riverWidth, '#146a8a');

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export interface BakedGroundTile {
  cx: number;
  cz: number;
  size: number;
  texture: THREE.CanvasTexture;
}

/**
 * Generates a seamless 2x2 grid of 4096x4096 tiles (effective 8192x8192 = 14.6 px/m, razor-sharp!).
 */
export function createBakedCityGroundTiles(
  master: MasterCity2DData,
  blueprint: CityBlueprint,
  tileResolution = 4096,
): BakedGroundTile[] {
  const half = master.worldHalf; // 280m -> 4 tiles of 280m x 280m
  const patterns = buildGroundPatternCanvases();
  const specs: Array<[number, number, number, number]> = [
    [-half, 0, -half, 0],
    [0, half, -half, 0],
    [-half, 0, 0, half],
    [0, half, 0, half],
  ];
  return specs.map(([xMin, xMax, zMin, zMax]) => ({
    cx: (xMin + xMax) * 0.5,
    cz: (zMin + zMax) * 0.5,
    size: xMax - xMin,
    texture: bakeGroundRegion(master, blueprint, patterns, xMin, xMax, zMin, zMax, tileResolution),
  }));
}
