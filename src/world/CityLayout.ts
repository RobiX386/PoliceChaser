import { RoadGraph } from './RoadGraph';

export type DistrictId = 'suburbs' | 'downtown' | 'industrial' | 'commercial' | 'highway';

export interface CityBlockDef {
  bx: number;
  bz: number;
  cx: number;
  cz: number;
  size: number;
  district: Exclude<DistrictId, 'highway'>;
  isPlaza?: boolean;
}

export interface RepairStationDef {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  district: DistrictId;
}

export interface CityLayoutData {
  gridSize: number;
  blockSpacing: number;
  roadWidth: number;
  highwayWidth: number;
  halfSpan: number;
  arenaHalf: number;
  roadGraph: RoadGraph;
  blocks: CityBlockDef[];
  repairStations: RepairStationDef[];
  getDistrictAt: (x: number, z: number) => DistrictId;
}

/**
 * Generates the deterministic 7x7 intersection (6x6 blocks + Perimeter Highway) open-world city layout.
 * Total playable span: ~560m x 560m across 4 distinct districts.
 */
export function createOpenWorldLayout(): CityLayoutData {
  const gridSize = 7;
  const blockSpacing = 82;
  const roadWidth = 17;
  const highwayWidth = 22;
  const totalSpan = (gridSize - 1) * blockSpacing; // 492m
  const halfSpan = totalSpan / 2; // 246m
  const arenaHalf = halfSpan + highwayWidth * 0.5 + 16; // ~273m

  const roadGraph = new RoadGraph();

  for (let gx = 0; gx < gridSize; gx++) {
    for (let gz = 0; gz < gridSize; gz++) {
      const id = `n_${gx}_${gz}`;
      roadGraph.addNode(id, gx * blockSpacing - halfSpan, gz * blockSpacing - halfSpan);
    }
  }

  for (let gx = 0; gx < gridSize; gx++) {
    for (let gz = 0; gz < gridSize; gz++) {
      const id = `n_${gx}_${gz}`;
      if (gx + 1 < gridSize) {
        const isPerimeter = gz === 0 || gz === gridSize - 1;
        roadGraph.connect(id, `n_${gx + 1}_${gz}`, isPerimeter ? highwayWidth : roadWidth);
      }
      if (gz + 1 < gridSize) {
        const isPerimeter = gx === 0 || gx === gridSize - 1;
        roadGraph.connect(id, `n_${gx}_${gz + 1}`, isPerimeter ? highwayWidth : roadWidth);
      }
    }
  }

  const blocks: CityBlockDef[] = [];
  const blockSize = blockSpacing - roadWidth;

  for (let bx = 0; bx < gridSize - 1; bx++) {
    for (let bz = 0; bz < gridSize - 1; bz++) {
      const cx = (bx + 0.5) * blockSpacing - halfSpan;
      const cz = (bz + 0.5) * blockSpacing - halfSpan;

      let district: Exclude<DistrictId, 'highway'>;
      if (bx < 3 && bz < 3) {
        district = 'suburbs';
      } else if (bx >= 3 && bz < 3) {
        district = 'downtown';
      } else if (bx < 3 && bz >= 3) {
        district = 'industrial';
      } else {
        district = 'commercial';
      }

      const isPlaza = bx === 4 && bz === 1; // Downtown Civic Plaza
      blocks.push({ bx, bz, cx, cz, size: blockSize, district, isPlaza });
    }
  }

  // 3 strategic Repair Stations across the city (placed on road shoulders / plaza bays)
  const repairStations: RepairStationDef[] = [
    {
      id: 'repair_downtown',
      name: 'Downtown Precinct Repair',
      x: 4 * blockSpacing - halfSpan,
      z: 2 * blockSpacing - halfSpan,
      radius: 9.5,
      district: 'downtown',
    },
    {
      id: 'repair_suburbs',
      name: 'Suburbs Service Station',
      x: 1 * blockSpacing - halfSpan,
      z: 2 * blockSpacing - halfSpan,
      radius: 9.5,
      district: 'suburbs',
    },
    {
      id: 'repair_port',
      name: 'Port Dock Repair Bay',
      x: 2 * blockSpacing - halfSpan,
      z: 5 * blockSpacing - halfSpan,
      radius: 9.5,
      district: 'industrial',
    },
  ];

  const getDistrictAt = (x: number, z: number): DistrictId => {
    const edgeThreshold = halfSpan - 14;
    if (Math.abs(x) >= edgeThreshold || Math.abs(z) >= edgeThreshold) {
      return 'highway';
    }
    if (x < 0 && z < 0) return 'suburbs';
    if (x >= 0 && z < 0) return 'downtown';
    if (x < 0 && z >= 0) return 'industrial';
    return 'commercial';
  };

  return {
    gridSize,
    blockSpacing,
    roadWidth,
    highwayWidth,
    halfSpan,
    arenaHalf,
    roadGraph,
    blocks,
    repairStations,
    getDistrictAt,
  };
}
