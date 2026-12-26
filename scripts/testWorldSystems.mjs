// Unit tests for Drives Road pure world coordinate & spatial query systems
// Run via: node scripts/testWorldSystems.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

fs.mkdirSync('.tmp-world', { recursive: true });
execSync(
  'npx esbuild src/world/geo.ts src/world/spatialQueries.ts src/world/roadGraph.ts src/world/worldStreaming.ts --bundle --platform=node --format=esm --outdir=.tmp-world',
  { stdio: 'inherit' }
);

const {
  latLngToLocal,
  localToLatLng,
  latLngToTile,
  tileToBounds,
  boundingBoxForRadius,
} = await import('../.tmp-world/geo.js');
const {
  computeBounds,
  pointInPolygon,
  resolveBuildingCollisions,
  sampleRoadNetwork,
} = await import('../.tmp-world/spatialQueries.js');
const {
  buildRoadGraph,
  findRouteAStar,
  pickDestinationNode,
} = await import('../.tmp-world/roadGraph.js');
const {
  classifyLod,
  evaluateFloatingOriginRebase,
  updateStreamingPlan,
} = await import('../.tmp-world/worldStreaming.js');

console.log('\n=== DRIVES ROAD — WORLD SYSTEMS UNIT TESTS ===');

// 1. WGS84 <-> Local ENU round-trip accuracy
const origin = { lat: 18.922, lng: 72.8347 }; // Mumbai
const point = { lat: 18.9265, lng: 72.8392 };
const local = latLngToLocal(origin, point);
assert.ok(local.x > 0, 'East point should have +X');
assert.ok(local.z < 0, 'North point should have -Z');
const back = localToLatLng(origin, local.x, local.z);
assert.ok(Math.abs(back.lat - point.lat) < 1e-7, 'Latitude round-trip drift too large');
assert.ok(Math.abs(back.lng - point.lng) < 1e-7, 'Longitude round-trip drift too large');

// 2. Web-Mercator tile round-trip contains the original coordinate
const tile = latLngToTile(origin.lat, origin.lng, 14);
const bounds = tileToBounds(tile.x, tile.y, 14);
assert.ok(origin.lat <= bounds.north && origin.lat >= bounds.south, 'Tile latitude bounds miss origin');
assert.ok(origin.lng >= bounds.west && origin.lng <= bounds.east, 'Tile longitude bounds miss origin');

// 3. Bounding box symmetry
const bb = boundingBoxForRadius(origin, 400);
assert.ok(bb.north > origin.lat && bb.south < origin.lat, 'Bounding box lat range invalid');
assert.ok(bb.east > origin.lng && bb.west < origin.lng, 'Bounding box lng range invalid');

// 4. Point-in-polygon check
const square = [
  { x: 10, z: 10 },
  { x: 20, z: 10 },
  { x: 20, z: 20 },
  { x: 10, z: 20 },
];
assert.equal(pointInPolygon(15, 15, square), true, 'Center should be inside square');
assert.equal(pointInPolygon(5, 15, square), false, 'Outside point should not be inside square');

// 5. Building collision resolution (edge graze + deep penetration)
const buildings = [{ ...computeBounds(square), points: square }];
const noHit = resolveBuildingCollisions(0, 0, 1.85, buildings);
assert.equal(noHit.hit, false, 'Distant car should not collide');

const edgeHit = resolveBuildingCollisions(9.0, 15, 1.85, buildings);
assert.equal(edgeHit.hit, true, 'Car grazing west wall should collide');
assert.ok(edgeHit.pushX < -0.8, `Expected push west (-X), got ${edgeHit.pushX}`);
assert.ok(edgeHit.normalX < -0.9, `Expected normal west (-X), got ${edgeHit.normalX}`);

const insideHit = resolveBuildingCollisions(12, 15, 1.85, buildings);
assert.equal(insideHit.hit, true, 'Car inside building should collide');
assert.ok(insideHit.pushX < -3.0, `Expected eject west (-X) out of building, got ${insideHit.pushX}`);

// 6. Road network detection & surface lookup
const roads = [
  {
    name: 'Marine Drive',
    halfW: 5.25,
    isDirt: false,
    ...computeBounds([{ x: -50, z: 0 }, { x: 50, z: 0 }]),
    points: [{ x: -50, z: 0 }, { x: 50, z: 0 }],
  },
  {
    name: 'Hill Track',
    halfW: 2.0,
    isDirt: true,
    ...computeBounds([{ x: 0, z: 20 }, { x: 0, z: 60 }]),
    points: [{ x: 0, z: 20 }, { x: 0, z: 60 }],
  },
];
const onAsphalt = sampleRoadNetwork(0, 2, roads);
assert.equal(onAsphalt.onRoad, true);
assert.equal(onAsphalt.roadName, 'Marine Drive');
assert.equal(onAsphalt.surface, 'asphalt');

const onDirt = sampleRoadNetwork(0.5, 40, roads);
assert.equal(onDirt.onRoad, true);
assert.equal(onDirt.roadName, 'Hill Track');
assert.equal(onDirt.surface, 'sand');

const offRoad = sampleRoadNetwork(40, 40, roads);
assert.equal(offRoad.onRoad, false);
assert.equal(offRoad.roadName, 'Off-Road');
assert.equal(offRoad.surface, 'grass');

// 7. OSM Road Graph & A* Route Planning
const graph = buildRoadGraph([
  { name: 'Ave A', highway: 'primary', widthM: 10, oneway: false, points: [{ x: 0, z: 0 }, { x: 100, z: 0 }, { x: 200, z: 0 }] },
  { name: 'Cross St', highway: 'secondary', widthM: 8, oneway: false, points: [{ x: 100, z: 0 }, { x: 100, z: 120 }] },
  { name: 'OneWay Ln', highway: 'residential', widthM: 6, oneway: true, points: [{ x: 100, z: 120 }, { x: 200, z: 120 }] },
  { name: 'Island Rd', highway: 'residential', widthM: 6, oneway: false, points: [{ x: 400, z: 400 }, { x: 450, z: 400 }] },
]);
const route = findRouteAStar(graph, 0, 0, 200, 120);
assert.equal(route.found, true, 'Connected route should be found');
assert.ok(route.totalDistanceM >= 319 && route.totalDistanceM <= 321, `Unexpected route dist: ${route.totalDistanceM}`);
assert.deepEqual(route.roadNames, ['Ave A', 'Cross St', 'OneWay Ln']);

// Respect one-way restriction when trying to leave the dead-end island via OneWay Ln backwards
const reverseOneWay = findRouteAStar(graph, 200, 120, 0, 0);
assert.equal(reverseOneWay.found, false, 'One-way road should not be traversable backwards');

const dest = pickDestinationNode(graph, 0, 0, 150, 260);
assert.ok(dest !== null, 'Should pick a reachable destination node');

// 8. World Streaming & Floating Origin Rebase
assert.equal(classifyLod(300), 'high');
assert.equal(classifyLod(1200), 'medium');
assert.equal(classifyLod(3000), 'low');
assert.equal(classifyLod(9000), 'unloaded');

const originState = { originGeo: { lat: 18.922, lng: 72.8347 }, rebaseCount: 0 };
const noRebase = evaluateFloatingOriginRebase(originState, 400, 300);
assert.equal(noRebase.rebased, false);
assert.equal(originState.rebaseCount, 0);

const didRebase = evaluateFloatingOriginRebase(originState, 1200, -500);
assert.equal(didRebase.rebased, true);
assert.equal(originState.rebaseCount, 1);
assert.equal(didRebase.shiftX, -1200);
assert.equal(didRebase.shiftZ, 500);
assert.ok(originState.originGeo.lat > 18.922, 'Rebasing north (-Z) should increase latitude');
assert.ok(originState.originGeo.lng > 72.8347, 'Rebasing east (+X) should increase longitude');

const loaded = new Set(['15/23000/14000', '15/23001/14000', 'old/1/1']);
const plan = updateStreamingPlan(
  originState.originGeo,
  0,
  0,
  20,
  0,
  loaded,
  ['old/1/1'],
  { drivingZoom: 15, highRadiusM: 600, mediumRadiusM: 1800, lowRadiusM: 5000, rebaseThresholdM: 1000, maxCachedTiles: 10 }
);
assert.ok(plan.desired.length > 0, 'Streaming plan should produce desired tiles');
assert.ok(plan.toLoad.length > 0, 'Streaming plan should queue missing tiles');
assert.ok(plan.toEvict.includes('old/1/1'), 'LRU eviction should drop old non-desired tile');

fs.rmSync('.tmp-world', { recursive: true, force: true });
console.log('All world system assertions passed.\n');
