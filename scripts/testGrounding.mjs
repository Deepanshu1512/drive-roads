// Automated vehicle grounding, road elevation, bridge deck, and 4-wheel suspension tests
// Run via: node scripts/testGrounding.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

fs.mkdirSync('.tmp-ground', { recursive: true });
execSync(
  'npx esbuild src/world/surfaceQuery.ts src/physics/suspensionPhysics.ts --bundle --platform=node --format=esm --outdir=.tmp-ground',
  { stdio: 'inherit' }
);

const { buildSharedRoadPolyline, queryAuthoritativeSurface } = await import('../.tmp-ground/world/surfaceQuery.js');
const { createInitialSuspensionState, stepFourWheelSuspension } = await import('../.tmp-ground/physics/suspensionPhysics.js');

const CHASSIS = {
  wheelbaseM: 2.65,
  trackWidthM: 1.67,
  restLengthM: 0.24,
  maxTravelM: 0.34,
  springStiffness: 68,
  damperStrength: 13,
};

const settle = (state, x, z, headingRad, sampleSurface, steps = 120) => {
  for (let i = 0; i < steps; i++) {
    stepFourWheelSuspension(state, { x, z, headingRad }, CHASSIS, sampleSurface, 1 / 60);
  }
};

console.log('\n=== DRIVES ROAD — GROUNDING & 4-WHEEL SUSPENSION TESTS ===');

// 1. Flat road: mesh vertex height === physics query height, zero wheel penetration
{
  const flat = buildSharedRoadPolyline({
    id: 1, name: 'Flat Hwy', highway: 'primary', widthM: 10, isDirt: false,
    isBridge: false, isTunnel: false, layer: 0,
    points: [{ x: 0, z: 0 }, { x: 0, z: -80 }],
    sampleTerrainHeight: () => 5.0,
    maxSegmentLenM: 14,
  });
  assert.ok(flat.segments.length >= 6, 'Long road should be adaptively subdivided');
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, flat.segments, () => 5.0, refY);
  const s = query(0, -40);
  assert.equal(s.kind, 'road');
  assert.ok(Math.abs(s.height - 5.22) < 1e-4, `Expected road height 5.22, got ${s.height}`);

  const susp = createInitialSuspensionState(s.height, 0.24);
  settle(susp, 0, -40, 0, query);
  assert.equal(susp.groundedWheels, 4);
  assert.ok(susp.bodyY >= s.height - 1e-4, 'Body must not penetrate flat road');
  assert.ok(Math.abs(susp.pitchRad) < 0.01, 'Flat road should yield ~0 pitch');
  console.log('✓ 1. Flat road & adaptive subdivision');
}

// 2. Uphill road: heading north (-Z) up positive slope produces positive pitch
{
  const slopeFn = (_x, z) => Math.max(0, -z * 0.15);
  const hill = buildSharedRoadPolyline({
    id: 2, name: 'Hill Climb', highway: 'secondary', widthM: 8, isDirt: false,
    isBridge: false, isTunnel: false, layer: 0,
    points: [{ x: 0, z: 0 }, { x: 0, z: -100 }],
    sampleTerrainHeight: slopeFn,
  });
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, hill.segments, slopeFn, refY);
  const startY = query(0, -50).height;
  const susp = createInitialSuspensionState(startY, 0.24);
  settle(susp, 0, -50, 0, query);
  assert.equal(susp.groundedWheels, 4);
  assert.ok(susp.pitchRad > 0.12, `Expected positive uphill pitch, got ${susp.pitchRad}`);
  assert.ok(susp.bodyY >= startY - 1e-4, 'Body must not penetrate uphill road');
  console.log('✓ 2. Uphill road slope alignment');
}

// 3. Downhill road: heading south (+Z) down slope produces negative pitch
{
  const slopeFn = (_x, z) => Math.max(0, -z * 0.15);
  const hill = buildSharedRoadPolyline({
    id: 3, name: 'Hill Descent', highway: 'secondary', widthM: 8, isDirt: false,
    isBridge: false, isTunnel: false, layer: 0,
    points: [{ x: 0, z: 0 }, { x: 0, z: -100 }],
    sampleTerrainHeight: slopeFn,
  });
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, hill.segments, slopeFn, refY);
  const startY = query(0, -50).height;
  const susp = createInitialSuspensionState(startY, 0.24);
  settle(susp, 0, -50, Math.PI, query);
  assert.ok(susp.pitchRad < -0.12, `Expected negative downhill pitch, got ${susp.pitchRad}`);
  console.log('✓ 3. Downhill road slope alignment');
}

// 4. Cross-sloped uneven terrain: right side higher produces positive roll
{
  const crossFn = (x, _z) => x * 0.18;
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, [], crossFn, refY);
  const susp = createInitialSuspensionState(0, 0.24);
  settle(susp, 0, 0, 0, query);
  assert.ok(susp.rollRad > 0.12, `Expected positive cross-slope roll, got ${susp.rollRad}`);
  assert.ok(susp.wheels[1].surfaceY > susp.wheels[0].surfaceY, 'Right wheel contact must be higher than left');
  console.log('✓ 4. Cross-sloped terrain roll & per-wheel heights');
}

// 5. Uneven terrain bump: wheel heights differ independently without sinking
{
  const bumpFn = (x, z) => Math.sin(x * 0.5) * 0.35 + Math.cos(z * 0.4) * 0.35;
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, [], bumpFn, refY);
  const susp = createInitialSuspensionState(bumpFn(0, 0) + 0.3, 0.24);
  settle(susp, 0, 0, 0.3, query, 90);
  const ys = susp.wheels.map(w => w.surfaceY);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.15, 'Four wheels should sample distinct uneven terrain heights');
  for (const w of susp.wheels) {
    assert.ok(susp.bodyY >= w.surfaceY - 0.36, `Wheel ${w.id} penetrated terrain`);
  }
  console.log('✓ 5. Uneven terrain independent 4-wheel contact');
}

// 6. Road-to-terrain transition: height drops cleanly from road offset to raw terrain
{
  const flat = buildSharedRoadPolyline({
    id: 6, name: 'Country Rd', highway: 'residential', widthM: 6, isDirt: false,
    isBridge: false, isTunnel: false, layer: 0,
    points: [{ x: 0, z: 0 }, { x: 0, z: -40 }],
    sampleTerrainHeight: () => 2.0,
  });
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, flat.segments, () => 2.0, refY);
  const onRoad = query(0, -20);
  const offRoad = query(8, -20);
  assert.equal(onRoad.kind, 'road');
  assert.equal(onRoad.surfaceType, 'asphalt');
  assert.equal(offRoad.kind, 'terrain');
  assert.equal(offRoad.surfaceType, 'grass');
  assert.ok(onRoad.height > offRoad.height, 'Road should sit cleanly above terrain');
  assert.ok(onRoad.friction > offRoad.friction, 'Asphalt friction must exceed grass');
  console.log('✓ 6. Road-to-terrain transition & surface friction');
}

// 7. Bridge over lower valley terrain: deck remains elevated & vehicle stays on deck
{
  const valleyFn = (_x, z) => (z < -20 && z > -80 ? -6.0 : 0.0);
  const bridge = buildSharedRoadPolyline({
    id: 7, name: 'River Bridge', highway: 'primary', widthM: 10, isDirt: false,
    isBridge: true, isTunnel: false, layer: 1,
    points: [{ x: 0, z: 0 }, { x: 0, z: -100 }],
    sampleTerrainHeight: valleyFn,
    maxSegmentLenM: 10,
  });
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, bridge.segments, valleyFn, refY);
  const midDeck = query(0, -50, 5.0);
  assert.equal(midDeck.kind, 'bridge');
  assert.equal(midDeck.elevated, true);
  assert.ok(midDeck.height > valleyFn(0, -50) + 6.0, `Bridge deck (${midDeck.height}) must clear valley terrain (-6.0)`);

  // Vehicle already on deck stays on elevated bridge
  const onBridgeSusp = createInitialSuspensionState(midDeck.height, 0.24);
  settle(onBridgeSusp, 0, -50, 0, query, 60);
  assert.ok(onBridgeSusp.bodyY > 2.0, `Vehicle on bridge must stay on deck, got y=${onBridgeSusp.bodyY}`);

  // Vehicle down in valley below deck must NOT snap up through the bridge
  const below = query(0, -50, -5.8);
  assert.equal(below.kind, 'terrain', 'Vehicle far below bridge should sample valley terrain, not snap to deck');
  console.log('✓ 7. Bridge elevation deck & underpass separation');
}

// 8. Airborne drop & landing: falls under gravity (no instant snap), detects landing impulse
{
  const query = (x, z, refY) => queryAuthoritativeSurface(x, z, [], () => 0, refY);
  const susp = createInitialSuspensionState(6.0, 0.24);
  stepFourWheelSuspension(susp, { x: 0, z: 0, headingRad: 0 }, CHASSIS, query, 1 / 60);
  assert.equal(susp.airborne, true, 'High vehicle must start airborne');
  assert.equal(susp.groundedWheels, 0);
  assert.ok(susp.bodyY > 5.9, 'Vehicle must fall gradually under gravity, not snap to y=0');

  let landed = false;
  for (let i = 0; i < 180; i++) {
    stepFourWheelSuspension(susp, { x: 0, z: 0, headingRad: 0 }, CHASSIS, query, 1 / 60);
    if (!susp.airborne) {
      landed = true;
      break;
    }
  }
  assert.equal(landed, true, 'Airborne vehicle should land under gravity');
  assert.ok(susp.lastLandingImpulse > 2.0, `Expected landing impulse > 2, got ${susp.lastLandingImpulse}`);
  assert.ok(susp.bodyY >= -1e-4, 'Vehicle must not penetrate ground on landing');
  console.log('✓ 8. Airborne gravity fall, landing detection & anti-penetration');
}

fs.rmSync('.tmp-ground', { recursive: true, force: true });
console.log('All grounding & suspension assertions passed.\n');
