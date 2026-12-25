import fs from 'node:fs';
import path from 'node:path';
import { buildHighwayPerimeterInfill } from './plan_highway_infill.mjs';

const planDir = path.resolve('docs/city-plan');
const skeleton = JSON.parse(fs.readFileSync(path.join(planDir, 'skeleton.json'), 'utf-8'));

const districtNames = ['suburbs', 'downtown', 'industrial', 'commercial'];
const districts = {};
const infill = buildHighwayPerimeterInfill();

const totals = {
  surfaces: 0,
  buildings: 0,
  parkingStalls: 0,
  fencesAndHedges: 0,
  greenery: 0,
  props: 0,
};

const perDistrict = {};

for (const name of districtNames) {
  const data = JSON.parse(fs.readFileSync(path.join(planDir, `${name}.json`), 'utf-8'));

  // Snap overhead highway gantries cleanly onto the elevated +-256 highway centerline
  if (Array.isArray(data.props)) {
    for (const p of data.props) {
      if (p.kind === 'highway_gantry') {
        if (Math.abs(p.x) > 240) p.x = Math.sign(p.x) * 256;
        if (Math.abs(p.z) > 240) p.z = Math.sign(p.z) * 256;
      }
    }
  }

  // Merge new architectural infill occupying the 11 eliminated highway dead-end stubs
  const add = infill[name];
  if (add) {
    data.surfaces = [...(data.surfaces ?? []), ...(add.surfaces ?? [])];
    data.buildings = [...(data.buildings ?? []), ...(add.buildings ?? [])];
    data.fencesAndHedges = [...(data.fencesAndHedges ?? []), ...(add.fencesAndHedges ?? [])];
    data.greenery = [...(data.greenery ?? []), ...(add.greenery ?? [])];
    data.props = [...(data.props ?? []), ...(add.props ?? [])];
  }

  districts[name] = data;
  const counts = {
    surfaces: data.surfaces?.length ?? 0,
    buildings: data.buildings?.length ?? 0,
    parkingStalls: data.parkingStalls?.length ?? 0,
    fencesAndHedges: data.fencesAndHedges?.length ?? 0,
    greenery: data.greenery?.length ?? 0,
    props: data.props?.length ?? 0,
  };
  perDistrict[name] = counts;
  for (const k of Object.keys(totals)) {
    totals[k] += counts[k];
  }
}

// Cross-district solid building collision sanity audit
const allSolidBuildings = [];
for (const name of districtNames) {
  for (const b of districts[name].buildings ?? []) {
    if (b.driveThrough) continue;
    let xMin, xMax, zMin, zMax;
    if (Array.isArray(b.polygon) && b.polygon.length >= 3) {
      xMin = Math.min(...b.polygon.map((p) => p[0]));
      xMax = Math.max(...b.polygon.map((p) => p[0]));
      zMin = Math.min(...b.polygon.map((p) => p[1]));
      zMax = Math.max(...b.polygon.map((p) => p[1]));
    } else if (typeof b.radius === 'number') {
      xMin = b.x - b.radius;
      xMax = b.x + b.radius;
      zMin = b.z - b.radius;
      zMax = b.z + b.radius;
    } else {
      xMin = b.x - (b.w ?? 0) * 0.5;
      xMax = b.x + (b.w ?? 0) * 0.5;
      zMin = b.z - (b.d ?? 0) * 0.5;
      zMax = b.z + (b.d ?? 0) * 0.5;
    }
    allSolidBuildings.push({ district: name, id: b.id, xMin, xMax, zMin, zMax });
  }
}

let crossOverlaps = 0;
for (let i = 0; i < allSolidBuildings.length; i++) {
  for (let j = i + 1; j < allSolidBuildings.length; j++) {
    const a = allSolidBuildings[i];
    const b = allSolidBuildings[j];
    if (a.district === b.district) continue;
    const overlapX = a.xMin < b.xMax - 0.5 && a.xMax > b.xMin + 0.5;
    const overlapZ = a.zMin < b.zMax - 0.5 && a.zMax > b.zMin + 0.5;
    if (overlapX && overlapZ) {
      crossOverlaps++;
      console.warn(`Cross-district overlap: ${a.district}/${a.id} vs ${b.district}/${b.id}`);
    }
  }
}

const master = {
  ...skeleton,
  audit: {
    totals,
    perDistrict,
    grandTotalElements:
      Object.values(totals).reduce((a, b) => a + b, 0) +
      skeleton.roads.length +
      skeleton.bridges.length +
      skeleton.crosswalks.length,
    crossDistrictOverlaps: crossOverlaps,
  },
  districts,
};

const docsOut = path.join(planDir, 'master-city-2d.json');
fs.writeFileSync(docsOut, JSON.stringify(master), 'utf-8');

const publicDir = path.resolve('public/city-plan');
fs.mkdirSync(publicDir, { recursive: true });
fs.writeFileSync(path.join(publicDir, 'master-city-2d.json'), JSON.stringify(master), 'utf-8');

console.log('=== BAYVIEW CITY MASTER 2D PLAN ASSEMBLED ===');
console.log('Per-district counts:', JSON.stringify(perDistrict, null, 2));
console.log('Totals:', JSON.stringify(totals, null, 2));
console.log('Grand Total Elements:', master.audit.grandTotalElements);
console.log('Cross-district solid overlaps:', crossOverlaps);
