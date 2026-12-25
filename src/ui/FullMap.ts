import type { CityBlueprint } from '../world/map/CityBlueprint';
import type { RoadNode } from '../world/RoadGraph';
import type { TacticalMapMarkers } from '../gameplay/TacticalWorldSystem';

export class FullMap {
  readonly container: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly blueprint: CityBlueprint;
  private visible = false;
  private readonly size = 560;

  constructor(
    blueprint: CityBlueprint,
    onSetWaypoint: (x: number, z: number) => void,
    onClearWaypoint: () => void,
    onClose: () => void,
  ) {
    this.blueprint = blueprint;
    this.container = document.createElement('div');
    this.container.className = 'fullmap-overlay hidden';
    this.container.innerHTML = `
      <div class="fullmap-card">
        <div class="fullmap-header">
          <div>
            <span class="tac-kicker">BAYVIEW PD // GPS TELEMETRY</span>
            <h2>BAYVIEW CITY — 560M TACTICAL MAP</h2>
            <p>Click pe hartă pentru waypoint GPS · Click dreapta pentru ștergere</p>
          </div>
          <div class="fullmap-actions">
            <button type="button" class="tac-btn-ghost" id="fullmap-clear">CLEAR GPS</button>
            <button type="button" class="tac-btn-close" id="fullmap-close">CLOSE <kbd>M</kbd></button>
          </div>
        </div>
        <div class="fullmap-canvas-wrap"></div>
        <div class="fullmap-legend">
          <span><i class="dot dot-player"></i> Police Unit</span>
          <span><i class="dot dot-suspect"></i> Suspect</span>
          <span><i class="dot dot-repair"></i> Repair Bay</span>
          <span><i class="dot dot-gps"></i> Expressway / GPS</span>
        </div>
      </div>
    `;

    this.canvas = document.createElement('canvas');
    this.canvas.width = this.size;
    this.canvas.height = this.size;
    this.canvas.className = 'fullmap-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for FullMap');
    this.ctx = ctx;

    this.container.querySelector('.fullmap-canvas-wrap')!.appendChild(this.canvas);
    this.container.querySelector('#fullmap-clear')!.addEventListener('click', onClearWaypoint);
    this.container.querySelector('#fullmap-close')!.addEventListener('click', onClose);

    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const cx = ((e.clientX - rect.left) / rect.width) * this.size;
      const cy = ((e.clientY - rect.top) / rect.height) * this.size;
      const { wx, wz } = this.canvasToWorld(cx, cy);
      onSetWaypoint(wx, wz);
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      onClearWaypoint();
    });
  }

  isVisible(): boolean {
    return this.visible;
  }

  setVisible(v: boolean): void {
    this.visible = v;
    this.container.classList.toggle('hidden', !v);
  }

  toggle(): boolean {
    this.setVisible(!this.visible);
    return this.visible;
  }

  private worldToCanvas(wx: number, wz: number): [number, number] {
    const pad = 28;
    const span = this.blueprint.worldHalf * 2;
    const usable = this.size - pad * 2;
    const cx = pad + ((this.blueprint.worldHalf - wx) / span) * usable;
    const cy = pad + ((this.blueprint.worldHalf - wz) / span) * usable;
    return [cx, cy];
  }

  private canvasToWorld(cx: number, cy: number): { wx: number; wz: number } {
    const pad = 28;
    const span = this.blueprint.worldHalf * 2;
    const usable = this.size - pad * 2;
    const wx = this.blueprint.worldHalf - ((cx - pad) / usable) * span;
    const wz = this.blueprint.worldHalf - ((cy - pad) / usable) * span;
    return { wx, wz };
  }

  render(opts: {
    playerX: number;
    playerZ: number;
    playerYaw: number;
    suspects: Array<{ x: number; z: number; alive: boolean }>;
    gpsPath: RoadNode[];
    waypoint: { x: number; z: number } | null;
    tactical?: TacticalMapMarkers;
    extractionPoint?: { x: number; z: number; label: string } | null;
  }): void {
    if (!this.visible) return;
    const { ctx, size, blueprint } = this;
    const scale = (size - 56) / (blueprint.worldHalf * 2);

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, size, size);

    // Subtle quadrant district washes
    const drawTint = (xMin: number, zMin: number, xMax: number, zMax: number, color: string) => {
      const [a, b] = this.worldToCanvas(xMax, zMax);
      const [c, d] = this.worldToCanvas(xMin, zMin);
      ctx.fillStyle = color;
      ctx.fillRect(a, b, c - a, d - b);
    };
    drawTint(-315, -315, -12, 35, 'rgba(74, 222, 128, 0.11)'); // Suburbs
    drawTint(-12, -315, 315, 35, 'rgba(56, 189, 248, 0.11)'); // Downtown
    drawTint(-315, 35, -55, 315, 'rgba(251, 146, 60, 0.12)'); // Port
    drawTint(-55, 35, 315, 315, 'rgba(192, 132, 252, 0.11)'); // Midtown

    // 1. Harbor River
    ctx.strokeStyle = '#0e7490';
    ctx.lineWidth = blueprint.riverWidth * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    blueprint.riverPoints.forEach((p, idx) => {
      const [rx, ry] = this.worldToCanvas(p.x, p.z);
      if (idx === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    });
    ctx.stroke();

    // 2. Parking Lots & Landmarks
    for (const lot of blueprint.parkingLots) {
      const [x1, y1] = this.worldToCanvas(lot.cx + lot.width * 0.5, lot.cz + lot.depth * 0.5);
      const [x2, y2] = this.worldToCanvas(lot.cx - lot.width * 0.5, lot.cz - lot.depth * 0.5);
      ctx.fillStyle = 'rgba(148, 163, 184, 0.34)';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
    }

    for (const lm of blueprint.landmarks) {
      const [x1, y1] = this.worldToCanvas(lm.x + lm.width * 0.5, lm.z + lm.depth * 0.5);
      const [x2, y2] = this.worldToCanvas(lm.x - lm.width * 0.5, lm.z - lm.depth * 0.5);
      ctx.fillStyle = lm.kind === 'civic_park' ? 'rgba(34, 197, 94, 0.32)' : 'rgba(51, 65, 85, 0.72)';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    }

    // 3. Curved Roads, Bridges & Back-Alleys
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const road of blueprint.roads) {
      if (road.points.length < 2) continue;
      if (road.kind === 'highway') {
        ctx.strokeStyle = '#ca8a04';
        ctx.lineWidth = 9.5;
      } else if (road.kind === 'bridge') {
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 8.5;
      } else if (road.kind === 'alley') {
        ctx.strokeStyle = '#64748b';
        ctx.lineWidth = 3.5;
        ctx.setLineDash([4, 3]);
      } else {
        ctx.strokeStyle = '#475569';
        ctx.lineWidth = 6.5;
      }
      ctx.beginPath();
      road.points.forEach((p, idx) => {
        const [px, py] = this.worldToCanvas(p.x, p.z);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (road.closed) ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 4. District labels
    ctx.font = '800 12px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(248, 250, 252, 0.78)';
    for (const d of blueprint.districts) {
      const [cx, cy] = this.worldToCanvas(d.labelPos.x, d.labelPos.z);
      ctx.fillText(d.label, cx, cy);
    }

    // 5. GPS Path
    if (opts.gpsPath.length >= 2) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      opts.gpsPath.forEach((n, idx) => {
        const [px, py] = this.worldToCanvas(n.x, n.z);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // 6. Repair Stations
    for (const rs of blueprint.repairStations) {
      const [rx, ry] = this.worldToCanvas(rs.x, rs.z);
      ctx.fillStyle = '#064e3b';
      ctx.beginPath();
      ctx.arc(rx, ry, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#34d399';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#34d399';
      ctx.fillRect(rx - 4.5, ry - 1.5, 9, 3);
      ctx.fillRect(rx - 1.5, ry - 4.5, 3, 9);
    }

    // 6b. Tactical Icons (Stunt Jumps, Roadblocks, Explosives)
    if (opts.tactical) {
      for (const j of opts.tactical.jumps) {
        const [jx, jy] = this.worldToCanvas(j.x, j.z);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(jx, jy - 6);
        ctx.lineTo(jx + 6, jy + 5);
        ctx.lineTo(jx - 6, jy + 5);
        ctx.closePath();
        ctx.fill();
      }
      for (const ex of opts.tactical.explosives) {
        if (!ex.intact) continue;
        const [exX, exY] = this.worldToCanvas(ex.x, ex.z);
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(exX, exY, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const rb of opts.tactical.roadblocks) {
        const [bx, by] = this.worldToCanvas(rb.x, rb.z);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(-rb.roadYaw);
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(-8, -3, 8, 6);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(0, -3, 8, 6);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(-8, -3, 16, 6);
        ctx.restore();
      }
    }

    // 7. Waypoint
    if (opts.waypoint) {
      const [wx, wy] = this.worldToCanvas(opts.waypoint.x, opts.waypoint.z);
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(wx, wy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 7b. Story Extraction Target
    if (opts.extractionPoint) {
      const [ex, ey] = this.worldToCanvas(opts.extractionPoint.x, opts.extractionPoint.z);
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ex, ey, 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(ex, ey, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '800 10px Segoe UI, sans-serif';
      ctx.fillStyle = '#fde68a';
      ctx.textAlign = 'center';
      ctx.fillText('EXTRACTION', ex, ey - 16);
    }

    // 8. Active suspects
    for (const s of opts.suspects) {
      if (!s.alive) continue;
      const [sx, sy] = this.worldToCanvas(s.x, s.z);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.beginPath();
      ctx.arc(sx, sy, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.arc(sx, sy, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 9. Player chevron (canvas +X is -worldX and +Y is -worldZ, so rotate by -playerYaw!)
    const [px, py] = this.worldToCanvas(opts.playerX, opts.playerZ);
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(-opts.playerYaw);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 5);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }
}
