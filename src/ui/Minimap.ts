import type { CityBlueprint } from '../world/map/CityBlueprint';
import type { RoadNode } from '../world/RoadGraph';
import type { TacticalMapMarkers } from '../gameplay/TacticalWorldSystem';

export class Minimap {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly blueprint: CityBlueprint;
  private readonly size: number;

  constructor(blueprint: CityBlueprint, size = 180) {
    this.blueprint = blueprint;
    this.size = size;
    this.canvas = document.createElement('canvas');
    this.canvas.width = size;
    this.canvas.height = size;
    this.canvas.className = 'minimap-canvas';
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D context for Minimap');
    this.ctx = ctx;
  }

  render(opts: {
    playerX: number;
    playerZ: number;
    playerYaw: number;
    suspects: Array<{ x: number; z: number; alive: boolean }>;
    backups: Array<{ x: number; z: number }>;
    gpsPath: RoadNode[];
    waypoint: { x: number; z: number } | null;
    traffic: Array<{ x: number; z: number }>;
    tactical?: TacticalMapMarkers;
    extractionPoint?: { x: number; z: number } | null;
    time: number;
  }): void {
    const { ctx, size, blueprint } = this;
    const half = size / 2;
    const scale = 0.48;

    ctx.clearRect(0, 0, size, size);

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(13, 19, 32, 0.88)';
    ctx.fill();
    ctx.clip();

    const toMini = (wx: number, wz: number): [number, number] => [
      half - (wx - opts.playerX) * scale,
      half - (wz - opts.playerZ) * scale,
    ];

    // 1. River channel
    ctx.strokeStyle = 'rgba(14, 116, 144, 0.78)';
    ctx.lineWidth = blueprint.riverWidth * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    blueprint.riverPoints.forEach((p, idx) => {
      const [rx, ry] = toMini(p.x, p.z);
      if (idx === 0) ctx.moveTo(rx, ry);
      else ctx.lineTo(rx, ry);
    });
    ctx.stroke();

    // 2. Parking lots
    ctx.fillStyle = 'rgba(100, 116, 139, 0.35)';
    for (const lot of blueprint.parkingLots) {
      const [x1, y1] = toMini(lot.cx + lot.width * 0.5, lot.cz + lot.depth * 0.5);
      const [x2, y2] = toMini(lot.cx - lot.width * 0.5, lot.cz - lot.depth * 0.5);
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    }

    // 3. Curved roads, bridges & back-alleys
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const road of blueprint.roads) {
      if (road.points.length < 2) continue;
      if (road.kind === 'highway') {
        ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
      } else if (road.kind === 'bridge') {
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      } else if (road.kind === 'alley') {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.34)';
      } else {
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.52)';
      }
      ctx.lineWidth = Math.max(2.5, road.width * scale * 0.62);
      ctx.beginPath();
      road.points.forEach((p, idx) => {
        const [px, py] = toMini(p.x, p.z);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      if (road.closed) ctx.closePath();
      ctx.stroke();
    }

    // 4. GPS A* route line
    if (opts.gpsPath.length >= 2) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      opts.gpsPath.forEach((n, idx) => {
        const [px, py] = toMini(n.x, n.z);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
    }

    // 5. Repair stations
    for (const rs of blueprint.repairStations) {
      const [rx, ry] = toMini(rs.x, rs.z);
      ctx.fillStyle = '#10b981';
      ctx.fillRect(rx - 4, ry - 1.5, 8, 3);
      ctx.fillRect(rx - 1.5, ry - 4, 3, 8);
    }

    // 5b. Tactical World Markers (Roadblocks, Stunt Jumps, Explosive Barrels)
    if (opts.tactical) {
      for (const j of opts.tactical.jumps) {
        const [jx, jy] = toMini(j.x, j.z);
        ctx.fillStyle = '#facc15';
        ctx.beginPath();
        ctx.moveTo(jx, jy - 4);
        ctx.lineTo(jx + 4, jy + 3);
        ctx.lineTo(jx - 4, jy + 3);
        ctx.closePath();
        ctx.fill();
      }
      for (const ex of opts.tactical.explosives) {
        if (!ex.intact) continue;
        const [exX, exY] = toMini(ex.x, ex.z);
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(exX, exY, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      for (const rb of opts.tactical.roadblocks) {
        const [bx, by] = toMini(rb.x, rb.z);
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(-rb.roadYaw);
        ctx.fillStyle = '#2563eb';
        ctx.fillRect(-5.5, -2.2, 5.5, 4.4);
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(0, -2.2, 5.5, 4.4);
        ctx.restore();
      }
    }

    // 6. Traffic dots
    ctx.fillStyle = 'rgba(226, 232, 240, 0.55)';
    for (const t of opts.traffic) {
      const [tx, ty] = toMini(t.x, t.z);
      ctx.fillRect(tx - 1.5, ty - 1.5, 3, 3);
    }

    // 7. Backup cruisers
    for (const b of opts.backups) {
      const [bx, by] = toMini(b.x, b.z);
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(bx, by, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8. Custom Waypoint
    if (opts.waypoint) {
      let wx = -(opts.waypoint.x - opts.playerX) * scale;
      let wy = -(opts.waypoint.z - opts.playerZ) * scale;
      const d = Math.hypot(wx, wy);
      const maxR = half - 12;
      if (d > maxR) {
        wx = (wx / d) * maxR;
        wy = (wy / d) * maxR;
      }
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(half + wx, half + wy, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // 8b. Story Extraction Point (pulsing amber target beacon!)
    if (opts.extractionPoint) {
      let ex = -(opts.extractionPoint.x - opts.playerX) * scale;
      let ey = -(opts.extractionPoint.z - opts.playerZ) * scale;
      const ed = Math.hypot(ex, ey);
      const maxR = half - 13;
      if (ed > maxR) {
        ex = (ex / ed) * maxR;
        ey = (ey / ed) * maxR;
      }
      const pulse = 6 + Math.sin(opts.time * 8) * 2;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(half + ex, half + ey, pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(half + ex, half + ey, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    // 9. Active suspects
    for (const s of opts.suspects) {
      if (!s.alive) continue;
      let sx = -(s.x - opts.playerX) * scale;
      let sy = -(s.z - opts.playerZ) * scale;
      const dist = Math.hypot(sx, sy);
      const maxR = half - 14;
      if (dist > maxR) {
        sx = (sx / dist) * maxR;
        sy = (sy / dist) * maxR;
      }

      const pulse = 5 + Math.sin(opts.time * 9) * 2;
      ctx.beginPath();
      ctx.arc(half + sx, half + sy, pulse + 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(half + sx, half + sy, 5, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // 10. Player chevron (canvas +X is -worldX and +Y is -worldZ, so rotate by -playerYaw!)
    ctx.save();
    ctx.translate(half, half);
    ctx.rotate(-opts.playerYaw);
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(6, 7);
    ctx.lineTo(0, 4);
    ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fillStyle = '#38bdf8';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();

    ctx.restore();

    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.6)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
}
