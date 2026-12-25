import * as THREE from 'three';

export interface CityTexturePack {
  roadStraight: THREE.CanvasTexture;
  roadHighway: THREE.CanvasTexture;
  asphaltPlain: THREE.CanvasTexture;
  intersection: THREE.CanvasTexture;
  sidewalk: THREE.CanvasTexture;
  grass: THREE.CanvasTexture;
  foliage: THREE.CanvasTexture;
  foliageBump: THREE.CanvasTexture;
  hedge: THREE.CanvasTexture;
  bark: THREE.CanvasTexture;
  roofGreen: THREE.CanvasTexture;
  roofTerracotta: THREE.CanvasTexture;
  roofSlate: THREE.CanvasTexture;
  roofBump: THREE.CanvasTexture;
  houseFacade: THREE.CanvasTexture;
  commercialFacade: THREE.CanvasTexture;
  downtownFacade: THREE.CanvasTexture;
  downtownEmissive: THREE.CanvasTexture;
  downtownRoughness: THREE.CanvasTexture;
  rooftopConcrete: THREE.CanvasTexture;
  brickWall: THREE.CanvasTexture;
  containerCorrugated: THREE.CanvasTexture;
  corrugatedBump: THREE.CanvasTexture;
  water: THREE.CanvasTexture;
  policeRoofDecal: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeatX = 1,
  repeatY = 1,
  isColor = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 16;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Tileable soft organic radial blotches — eliminates any Minecraft/pixelated noise look!
 */
function addSoftMottle(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  count: number,
  minR: number,
  maxR: number,
  lightColor: string,
  darkColor: string,
  rng: () => number,
): void {
  for (let i = 0; i < count; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const r = minR + rng() * (maxR - minR);
    const col = rng() > 0.48 ? lightColor : darkColor;
    // Wrap edges so pattern tiles seamlessly
    for (const ox of [-w, 0, w]) {
      for (const oy of [-h, 0, h]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx + r < 0 || cx - r > w || cy + r < 0 || cy - r > h) continue;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, col);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

/**
 * Ultra-fine mineral grain using ImageData (sub-pixel micro-speckle, never chunky squares).
 */
function addFinePixelGrain(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number,
  rng: () => number,
): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const delta = (rng() - 0.5) * strength;
    d[i] = Math.max(0, Math.min(255, d[i] + delta));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + delta));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + delta));
  }
  ctx.putImageData(img, 0, 0);
}

function createRoadStraightTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(101);
  // Warm sun-washed California asphalt (Smash Cops Heat aesthetic)
  ctx.fillStyle = '#5e645d';
  ctx.fillRect(0, 0, 512, 512);

  addSoftMottle(ctx, 512, 512, 65, 22, 68, 'rgba(235,232,215,0.06)', 'rgba(20,24,22,0.08)', rng);

  // Smooth darkened tire-wear tracks in each lane
  for (const laneCenter of [128, 384]) {
    for (const wheelOff of [-36, 36]) {
      const x = laneCenter + wheelOff;
      const g = ctx.createLinearGradient(x - 24, 0, x + 24, 0);
      g.addColorStop(0, 'rgba(25,28,26,0)');
      g.addColorStop(0.5, 'rgba(25,28,26,0.22)');
      g.addColorStop(1, 'rgba(25,28,26,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - 24, 0, 48, 512);
    }
  }

  addFinePixelGrain(ctx, 512, 512, 16, rng);

  // Warm concrete gutter curbs with soft inner shadow
  ctx.fillStyle = '#a8a596';
  ctx.fillRect(0, 0, 20, 512);
  ctx.fillRect(492, 0, 20, 512);
  const leftAO = ctx.createLinearGradient(20, 0, 44, 0);
  leftAO.addColorStop(0, 'rgba(15,18,16,0.28)');
  leftAO.addColorStop(1, 'rgba(15,18,16,0)');
  ctx.fillStyle = leftAO;
  ctx.fillRect(20, 0, 24, 512);
  const rightAO = ctx.createLinearGradient(492, 0, 468, 0);
  rightAO.addColorStop(0, 'rgba(15,18,16,0.28)');
  rightAO.addColorStop(1, 'rgba(15,18,16,0)');
  ctx.fillStyle = rightAO;
  ctx.fillRect(468, 0, 24, 512);

  // Crisp double yellow center line
  ctx.fillStyle = '#e5be35';
  ctx.fillRect(245, 0, 8, 512);
  ctx.fillRect(259, 0, 8, 512);

  // White dashed lane dividers
  ctx.fillStyle = 'rgba(246, 246, 240, 0.86)';
  for (let y = 24; y < 512; y += 128) {
    ctx.fillRect(126, y, 7, 56);
    ctx.fillRect(379, y, 7, 56);
  }

  return toTexture(c, 1, 1);
}

function createHighwayTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(202);
  ctx.fillStyle = '#484e54';
  ctx.fillRect(0, 0, 512, 512);
  addSoftMottle(ctx, 512, 512, 60, 24, 72, 'rgba(220,230,240,0.05)', 'rgba(15,18,22,0.09)', rng);

  for (const laneCenter of [128, 384]) {
    const g = ctx.createLinearGradient(laneCenter - 58, 0, laneCenter + 58, 0);
    g.addColorStop(0, 'rgba(15,18,22,0)');
    g.addColorStop(0.5, 'rgba(15,18,22,0.24)');
    g.addColorStop(1, 'rgba(15,18,22,0)');
    ctx.fillStyle = g;
    ctx.fillRect(laneCenter - 58, 0, 116, 512);
  }
  addFinePixelGrain(ctx, 512, 512, 14, rng);

  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(22, 0, 9, 512);
  ctx.fillRect(481, 0, 9, 512);

  ctx.fillStyle = '#f2c733';
  ctx.fillRect(244, 0, 9, 512);
  ctx.fillRect(259, 0, 9, 512);

  ctx.fillStyle = 'rgba(248, 250, 252, 0.9)';
  for (let y = 20; y < 512; y += 112) {
    ctx.fillRect(130, y, 7, 48);
    ctx.fillRect(375, y, 7, 48);
  }

  return toTexture(c, 1, 1);
}

function createAsphaltPlainTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(303);
  ctx.fillStyle = '#5a605a';
  ctx.fillRect(0, 0, 512, 512);
  addSoftMottle(ctx, 512, 512, 80, 18, 65, 'rgba(240,238,225,0.06)', 'rgba(18,22,20,0.08)', rng);
  addFinePixelGrain(ctx, 512, 512, 15, rng);
  return toTexture(c, 1, 1);
}

function createIntersectionTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(404);
  ctx.fillStyle = '#5b615b';
  ctx.fillRect(0, 0, 512, 512);
  addSoftMottle(ctx, 512, 512, 70, 20, 65, 'rgba(235,232,220,0.05)', 'rgba(18,22,20,0.08)', rng);
  addFinePixelGrain(ctx, 512, 512, 15, rng);

  ctx.fillStyle = 'rgba(246, 246, 238, 0.88)';
  const stripeW = 28;
  const stripeLen = 56;
  for (let i = 52; i <= 432; i += 48) {
    ctx.fillRect(i, 16, stripeW, stripeLen);
    ctx.fillRect(i, 512 - 16 - stripeLen, stripeW, stripeLen);
    ctx.fillRect(16, i, stripeLen, stripeW);
    ctx.fillRect(512 - 16 - stripeLen, i, stripeLen, stripeW);
  }
  return toTexture(c, 1, 1);
}

function createSidewalkTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(505);
  ctx.fillStyle = '#d3ccb7';
  ctx.fillRect(0, 0, 512, 512);
  addSoftMottle(ctx, 512, 512, 80, 18, 64, 'rgba(255,252,240,0.1)', 'rgba(95,88,72,0.09)', rng);
  addFinePixelGrain(ctx, 512, 512, 11, rng);

  // Clean architectural paving joints with subtle bevel highlight
  for (let i = 0; i < 512; i += 128) {
    ctx.fillStyle = 'rgba(85, 80, 68, 0.34)';
    ctx.fillRect(i, 0, 3, 512);
    ctx.fillRect(0, i, 512, 3);
    ctx.fillStyle = 'rgba(255, 253, 245, 0.36)';
    ctx.fillRect(i + 3, 0, 2, 512);
    ctx.fillRect(0, i + 3, 512, 2);
  }
  return toTexture(c, 4, 4);
}

function createGrassTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(606);
  ctx.fillStyle = '#5f8e3b';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle sunlit lawn stripes
  ctx.fillStyle = 'rgba(138, 185, 76, 0.16)';
  for (let x = 0; x < 512; x += 128) {
    ctx.fillRect(x, 0, 64, 512);
  }

  // Lush California mottled olive & lime patches
  addSoftMottle(ctx, 512, 512, 110, 16, 56, 'rgba(162,204,84,0.16)', 'rgba(42,74,24,0.16)', rng);
  addSoftMottle(ctx, 512, 512, 160, 6, 18, 'rgba(184,218,98,0.12)', 'rgba(36,64,20,0.12)', rng);
  addFinePixelGrain(ctx, 512, 512, 14, rng);

  return toTexture(c, 3, 3);
}

/**
 * Lush painterly leaf-cluster texture + bump map matching the soft mottled trees in Smash Cops Heat!
 */
function createFoliageTextures(seed: number, dense = false): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [cA, ctxA] = makeCanvas(512, 512);
  const [cB, ctxB] = makeCanvas(512, 512);
  const rng = createRng(seed);

  // Rich shaded leaf interior base
  ctxA.fillStyle = dense ? '#3e6325' : '#4a7029';
  ctxA.fillRect(0, 0, 512, 512);
  ctxB.fillStyle = '#404040';
  ctxB.fillRect(0, 0, 512, 512);

  // Layered organic leaf tufts from deep shadow -> mid green -> warm sunlit lime highlights
  const layers: Array<{ count: number; minR: number; maxR: number; colors: string[]; bumpVal: number }> = [
    {
      count: dense ? 360 : 260,
      minR: 16,
      maxR: 34,
      colors: ['#33551e', '#3d6324', '#466e27'],
      bumpVal: 110,
    },
    {
      count: dense ? 440 : 320,
      minR: 10,
      maxR: 24,
      colors: ['#568230', '#649238', '#739f3d'],
      bumpVal: 175,
    },
    {
      count: dense ? 340 : 260,
      minR: 6,
      maxR: 16,
      colors: ['#88b444', '#9bc250', '#b1d160'],
      bumpVal: 235,
    },
  ];

  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const x = rng() * 512;
      const y = rng() * 512;
      const r = layer.minR + rng() * (layer.maxR - layer.minR);
      const col = layer.colors[Math.floor(rng() * layer.colors.length)];
      const angle = rng() * Math.PI * 2;
      const sx = 0.72 + rng() * 0.56;
      const sy = 0.72 + rng() * 0.56;

      for (const ox of [-512, 0, 512]) {
        for (const oy of [-512, 0, 512]) {
          const cx = x + ox;
          const cy = y + oy;
          if (cx + r * 2 < 0 || cx - r * 2 > 512 || cy + r * 2 < 0 || cy - r * 2 > 512) continue;

          // Albedo leaf cluster
          ctxA.save();
          ctxA.translate(cx, cy);
          ctxA.rotate(angle);
          ctxA.scale(sx, sy);
          const gA = ctxA.createRadialGradient(-r * 0.2, -r * 0.2, r * 0.1, 0, 0, r);
          gA.addColorStop(0, col);
          gA.addColorStop(0.75, col);
          gA.addColorStop(1, 'rgba(38,62,20,0)');
          ctxA.fillStyle = gA;
          ctxA.beginPath();
          ctxA.arc(0, 0, r, 0, Math.PI * 2);
          ctxA.fill();
          ctxA.restore();

          // Bump leaf mound
          const gB = ctxB.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
          gB.addColorStop(0, `rgb(${layer.bumpVal},${layer.bumpVal},${layer.bumpVal})`);
          gB.addColorStop(1, 'rgba(0,0,0,0)');
          ctxB.fillStyle = gB;
          ctxB.beginPath();
          ctxB.arc(cx, cy, r, 0, Math.PI * 2);
          ctxB.fill();
        }
      }
    }
  }

  return {
    albedo: toTexture(cA, dense ? 2 : 1, dense ? 1 : 1, true),
    bump: toTexture(cB, dense ? 2 : 1, dense ? 1 : 1, false),
  };
}

function createBarkTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  const rng = createRng(707);
  ctx.fillStyle = '#6c523b';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const x = rng() * 256;
    const w = 2 + rng() * 6;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(42,29,18,0.34)' : 'rgba(135,108,82,0.22)';
    ctx.fillRect(x, 0, w, 256);
  }
  addFinePixelGrain(ctx, 256, 256, 18, rng);
  return toTexture(c, 1, 2);
}

/**
 * Crisp 512x512 coastal/Spanish shingle roof tiles with ridge lighting + matching bump map!
 */
function createRoofTileSet(): {
  green: THREE.CanvasTexture;
  terracotta: THREE.CanvasTexture;
  slate: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const makeShingles = (
    baseColors: string[],
    grout: string,
    seed: number,
  ): THREE.CanvasTexture => {
    const [c, ctx] = makeCanvas(512, 512);
    const rng = createRng(seed);
    ctx.fillStyle = baseColors[0];
    ctx.fillRect(0, 0, 512, 512);

    const rows = 16;
    const cols = 12;
    const rh = 512 / rows;
    const cw = 512 / cols;

    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const xOff = r % 2 === 0 ? 0 : cw * 0.5;
      for (let col = -1; col <= cols; col++) {
        const x = col * cw + xOff;
        const fill = baseColors[Math.floor(rng() * baseColors.length)];
        const grad = ctx.createLinearGradient(x, y, x, y + rh);
        grad.addColorStop(0, fill);
        grad.addColorStop(0.78, fill);
        grad.addColorStop(1, grout);
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, cw - 1.5, rh - 1);

        // Sunlit top bevel lip on each tile
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x + 1, y + 1, cw - 3, 2.5);

        // Vertical tile seam shadow
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x + cw - 2, y, 2, rh);
      }
      // Subtle horizontal overlap shadow beneath each course
      ctx.fillStyle = 'rgba(0,0,0,0.26)';
      ctx.fillRect(0, y + rh - 2.5, 512, 2.5);
    }

    addSoftMottle(ctx, 512, 512, 40, 24, 65, 'rgba(255,255,240,0.06)', 'rgba(20,25,20,0.09)', rng);
    addFinePixelGrain(ctx, 512, 512, 10, rng);
    return toTexture(c, 2.5, 2.5);
  };

  // Shared matching bump map for all tiled roofs
  const [cB, ctxB] = makeCanvas(512, 512);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, 512, 512);
  const rows = 16;
  const cols = 12;
  const rh = 512 / rows;
  const cw = 512 / cols;
  for (let r = 0; r < rows; r++) {
    const y = r * rh;
    const xOff = r % 2 === 0 ? 0 : cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      const x = col * cw + xOff;
      const g = ctxB.createLinearGradient(x, y, x, y + rh);
      g.addColorStop(0, '#c8c8c8');
      g.addColorStop(0.85, '#f2f2f2');
      g.addColorStop(1, '#262626');
      ctxB.fillStyle = g;
      ctxB.fillRect(x, y, cw - 2, rh);
      ctxB.fillStyle = '#303030';
      ctxB.fillRect(x + cw - 2, y, 2, rh);
    }
  }

  return {
    green: makeShingles(['#5f8f66', '#679a6f', '#54825b', '#70a072'], '#2f4d36', 801),
    terracotta: makeShingles(['#c06b4f', '#cb7657', '#b15f44', '#cf7f5d'], '#6b3322', 802),
    slate: makeShingles(['#556270', '#5f6d7d', '#4c5866', '#677687'], '#2c343d', 803),
    bump: toTexture(cB, 2.5, 2.5, false),
  };
}

/**
 * Warm California stucco residential wall with framed glass windows, shutters, cornice & stone base.
 */
function createHouseFacadeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(909);

  // Neutral sunlit stucco base (tinted per house by material.color!)
  ctx.fillStyle = '#ebe5d8';
  ctx.fillRect(0, 0, 512, 512);
  addSoftMottle(ctx, 512, 512, 70, 22, 75, 'rgba(255,255,255,0.09)', 'rgba(80,70,55,0.07)', rng);
  addFinePixelGrain(ctx, 512, 512, 10, rng);

  // Stone foundation plinth at bottom & eaves shadow at top
  ctx.fillStyle = '#b4aea1';
  ctx.fillRect(0, 464, 512, 48);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 460, 512, 5);

  const eaveShadow = ctx.createLinearGradient(0, 0, 0, 48);
  eaveShadow.addColorStop(0, 'rgba(20,24,20,0.34)');
  eaveShadow.addColorStop(1, 'rgba(20,24,20,0)');
  ctx.fillStyle = eaveShadow;
  ctx.fillRect(0, 0, 512, 48);

  // Horizontal decorative molding trim
  ctx.fillStyle = '#f8f6f0';
  ctx.fillRect(0, 248, 512, 10);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, 258, 512, 4);

  // Framed residential windows (2 stories x 3 bays)
  for (const rowY of [74, 306]) {
    for (const colX of [48, 206, 364]) {
      const ww = 96;
      const wh = 114;
      // Soft exterior drop shadow
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(colX + 4, rowY + 6, ww, wh);
      // White wooden frame
      ctx.fillStyle = '#f7f5ef';
      ctx.fillRect(colX - 6, rowY - 6, ww + 12, wh + 14);
      // Sky-reflective tinted window glass
      const glassGrad = ctx.createLinearGradient(colX, rowY, colX + ww, rowY + wh);
      glassGrad.addColorStop(0, '#5a82a6');
      glassGrad.addColorStop(0.45, '#3b5773');
      glassGrad.addColorStop(1, '#223347');
      ctx.fillStyle = glassGrad;
      ctx.fillRect(colX, rowY, ww, wh);
      // Diagonal glass glare streak
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(colX + 10, rowY);
      ctx.lineTo(colX + 38, rowY);
      ctx.lineTo(colX, rowY + 52);
      ctx.lineTo(colX, rowY + 24);
      ctx.closePath();
      ctx.fill();
      // Window mullions (cross panes)
      ctx.fillStyle = '#f5f3ec';
      ctx.fillRect(colX + ww * 0.5 - 3, rowY, 6, wh);
      ctx.fillRect(colX, rowY + wh * 0.5 - 3, ww, 6);
      // Window sill
      ctx.fillStyle = '#e2ddd0';
      ctx.fillRect(colX - 10, rowY + wh + 6, ww + 20, 8);
    }
  }

  return toTexture(c, 1, 1);
}

/**
 * Warm commercial shopfront & mid-rise plaza facade.
 */
function createCommercialFacadeTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(955);

  ctx.fillStyle = '#dfd8c8';
  ctx.fillRect(0, 0, 512, 512);
  addSoftMottle(ctx, 512, 512, 65, 20, 60, 'rgba(255,255,255,0.08)', 'rgba(70,65,58,0.08)', rng);
  addFinePixelGrain(ctx, 512, 512, 11, rng);

  // Architectural cornice & pilasters
  ctx.fillStyle = '#f1ede3';
  ctx.fillRect(0, 0, 512, 26);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 26, 512, 6);

  // Upper floor office windows
  for (let col = 0; col < 4; col++) {
    const x = 24 + col * 122;
    const y = 66;
    ctx.fillStyle = '#334155';
    ctx.fillRect(x - 4, y - 4, 102, 134);
    const g = ctx.createLinearGradient(x, y, x + 94, y + 126);
    g.addColorStop(0, '#6a94b8');
    g.addColorStop(0.5, '#3b5875');
    g.addColorStop(1, '#1e2f42');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 94, 126);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(x + 8, y + 8, 22, 110);
    ctx.fillStyle = '#cbd5e1';
    ctx.fillRect(x + 45, y, 4, 126);
  }

  // Band separating storefront
  ctx.fillStyle = '#c8c0ae';
  ctx.fillRect(0, 240, 512, 24);
  ctx.fillStyle = 'rgba(0,0,0,0.14)';
  ctx.fillRect(0, 264, 512, 6);

  // Large ground-floor retail display windows
  for (let col = 0; col < 2; col++) {
    const x = 24 + col * 246;
    const y = 296;
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x - 5, y - 5, 226, 186);
    const g = ctx.createLinearGradient(x, y, x, y + 176);
    g.addColorStop(0, '#4f7a9e');
    g.addColorStop(0.45, '#2b435c');
    g.addColorStop(1, '#1b2838');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 216, 176);
    // Warm interior display glow
    const glow = ctx.createRadialGradient(x + 108, y + 120, 10, x + 108, y + 120, 95);
    glow.addColorStop(0, 'rgba(255, 224, 150, 0.28)');
    glow.addColorStop(1, 'rgba(255, 224, 150, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, 216, 176);
  }

  return toTexture(c, 1, 1);
}

/**
 * Sleek architectural glass-and-stone Downtown skyscraper curtain wall (Albedo + Night Emissive + Roughness).
 */
function createDowntownFacadeTextures(): {
  albedo: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
} {
  const [cA, ctxA] = makeCanvas(512, 512);
  const [cE, ctxE] = makeCanvas(512, 512);
  const [cR, ctxR] = makeCanvas(512, 512);
  const rng = createRng(1111);

  // Matte architectural stone/aluminum cladding frame
  ctxA.fillStyle = '#cfd5dc';
  ctxA.fillRect(0, 0, 512, 512);
  addFinePixelGrain(ctxA, 512, 512, 10, rng);

  ctxE.fillStyle = '#000000';
  ctxE.fillRect(0, 0, 512, 512);

  // Roughness: frame = 0.78 (#c8c8c8), glass = 0.14 (#242424)
  ctxR.fillStyle = '#c8c8c8';
  ctxR.fillRect(0, 0, 512, 512);

  const rows = 8;
  const cols = 6;
  const rowH = 512 / rows;
  const colW = 512 / cols;

  for (let row = 0; row < rows; row++) {
    // Subtle spandrel ledge shadow
    ctxA.fillStyle = 'rgba(30, 41, 59, 0.22)';
    ctxA.fillRect(0, row * rowH, 512, 5);

    for (let col = 0; col < cols; col++) {
      const x = col * colW + 8;
      const y = row * rowH + 10;
      const w = colW - 16;
      const h = rowH - 18;

      const litSeed = (row * 17 + col * 31 + 7) % 11;
      const isLit = litSeed < 7;

      // Glass sky-reflection gradient
      const g = ctxA.createLinearGradient(x, y, x + w, y + h);
      if (isLit) {
        g.addColorStop(0, '#6a96bd');
        g.addColorStop(0.55, '#3b5c7d');
        g.addColorStop(1, '#263e57');
      } else {
        g.addColorStop(0, '#44627e');
        g.addColorStop(0.6, '#26384d');
        g.addColorStop(1, '#192636');
      }
      ctxA.fillStyle = g;
      ctxA.fillRect(x, y, w, h);

      // Subtle blinds / interior depth line
      ctxA.fillStyle = 'rgba(255,255,255,0.12)';
      ctxA.fillRect(x + 3, y + 3, w - 6, h * 0.28);

      // Shiny low-roughness glass region
      ctxR.fillStyle = '#222222';
      ctxR.fillRect(x, y, w, h);

      // Varied warm/cool office lights for night & sunset
      if (isLit) {
        ctxE.fillStyle = litSeed % 3 === 0 ? '#ffe59e' : litSeed % 3 === 1 ? '#ffd074' : '#c7e6ff';
        ctxE.fillRect(x + 3, y + 4, w - 6, h - 8);
      }
    }
  }

  return {
    albedo: toTexture(cA, 1, 1, true),
    emissive: toTexture(cE, 1, 1, true),
    roughness: toTexture(cR, 1, 1, false),
  };
}

/**
 * Weathered tar-and-gravel commercial flat rooftop texture.
 */
function createRooftopConcreteTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(1212);
  ctx.fillStyle = '#9aa0a6';
  ctx.fillRect(0, 0, 512, 512);
  addSoftMottle(ctx, 512, 512, 85, 22, 74, 'rgba(235,238,242,0.1)', 'rgba(42,48,54,0.12)', rng);
  addFinePixelGrain(ctx, 512, 512, 16, rng);

  // Tar membrane seams
  ctx.strokeStyle = 'rgba(48, 52, 58, 0.35)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 512; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(512, i);
    ctx.stroke();
  }
  return toTexture(c, 2, 2);
}

function createBrickWallTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(1313);
  ctx.fillStyle = '#c8c0b4'; // Mortar
  ctx.fillRect(0, 0, 512, 512);

  const brickColors = ['#a65a44', '#9a4f3b', '#b3664e', '#8e4836', '#ad6048'];
  const rows = 16;
  const cols = 8;
  const rh = 512 / rows;
  const cw = 512 / cols;

  for (let r = 0; r < rows; r++) {
    const off = r % 2 === 0 ? 0 : cw * 0.5;
    for (let col = -1; col <= cols; col++) {
      ctx.fillStyle = brickColors[Math.floor(rng() * brickColors.length)];
      ctx.fillRect(col * cw + off + 2, r * rh + 2, cw - 4, rh - 4);
    }
  }
  addFinePixelGrain(ctx, 512, 512, 14, rng);
  return toTexture(c, 2, 1);
}

function createCorrugatedTextures(): {
  albedo: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const [cA, ctxA] = makeCanvas(512, 512);
  const [cB, ctxB] = makeCanvas(512, 512);
  const rng = createRng(1414);

  ctxA.fillStyle = '#d4d8dd';
  ctxA.fillRect(0, 0, 512, 512);
  ctxB.fillStyle = '#808080';
  ctxB.fillRect(0, 0, 512, 512);

  for (let x = 0; x < 512; x += 24) {
    const gA = ctxA.createLinearGradient(x, 0, x + 24, 0);
    gA.addColorStop(0, 'rgba(0,0,0,0.2)');
    gA.addColorStop(0.3, 'rgba(255,255,255,0.18)');
    gA.addColorStop(0.7, 'rgba(255,255,255,0.06)');
    gA.addColorStop(1, 'rgba(0,0,0,0.2)');
    ctxA.fillStyle = gA;
    ctxA.fillRect(x, 0, 24, 512);

    const gB = ctxB.createLinearGradient(x, 0, x + 24, 0);
    gB.addColorStop(0, '#282828');
    gB.addColorStop(0.5, '#f0f0f0');
    gB.addColorStop(1, '#282828');
    ctxB.fillStyle = gB;
    ctxB.fillRect(x, 0, 24, 512);
  }

  // Horizontal panel weld seams
  ctxA.fillStyle = 'rgba(0,0,0,0.16)';
  ctxA.fillRect(0, 254, 512, 4);
  addFinePixelGrain(ctxA, 512, 512, 10, rng);

  return {
    albedo: toTexture(cA, 2, 1, true),
    bump: toTexture(cB, 2, 1, false),
  };
}

/**
 * Sunlit turquoise harbor water texture with layered soft wave ripples & caustic highlights.
 */
function createWaterTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  const rng = createRng(1515);
  ctx.fillStyle = '#187ea1';
  ctx.fillRect(0, 0, 512, 512);

  addSoftMottle(ctx, 512, 512, 95, 18, 65, 'rgba(84,212,240,0.18)', 'rgba(10,64,92,0.22)', rng);

  // Soft sunlit wave crests
  ctx.strokeStyle = 'rgba(186, 240, 255, 0.22)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 42; i++) {
    const x = rng() * 512;
    const y = rng() * 512;
    const len = 28 + rng() * 64;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y - 6 + rng() * 12, x + len, y);
    ctx.stroke();
  }

  return toTexture(c, 1, 6, true);
}

function createPoliceRoofDecal(unitNumber = '080'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, 256, 256);
  // Subtle roof panel border
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 10, 236, 236);
  ctx.fillStyle = '#0f172a';
  ctx.font = '900 108px Segoe UI, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(unitNumber, 128, 134);
  const tex = toTexture(c, 1, 1);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

export function createCityTexturePack(): CityTexturePack {
  const downtown = createDowntownFacadeTextures();
  const foliage = createFoliageTextures(701, false);
  const hedge = createFoliageTextures(702, true);
  const roofs = createRoofTileSet();
  const corrugated = createCorrugatedTextures();

  return {
    roadStraight: createRoadStraightTexture(),
    roadHighway: createHighwayTexture(),
    asphaltPlain: createAsphaltPlainTexture(),
    intersection: createIntersectionTexture(),
    sidewalk: createSidewalkTexture(),
    grass: createGrassTexture(),
    foliage: foliage.albedo,
    foliageBump: foliage.bump,
    hedge: hedge.albedo,
    bark: createBarkTexture(),
    roofGreen: roofs.green,
    roofTerracotta: roofs.terracotta,
    roofSlate: roofs.slate,
    roofBump: roofs.bump,
    houseFacade: createHouseFacadeTexture(),
    commercialFacade: createCommercialFacadeTexture(),
    downtownFacade: downtown.albedo,
    downtownEmissive: downtown.emissive,
    downtownRoughness: downtown.roughness,
    rooftopConcrete: createRooftopConcreteTexture(),
    brickWall: createBrickWallTexture(),
    containerCorrugated: corrugated.albedo,
    corrugatedBump: corrugated.bump,
    water: createWaterTexture(),
    policeRoofDecal: createPoliceRoofDecal('080'),
  };
}
