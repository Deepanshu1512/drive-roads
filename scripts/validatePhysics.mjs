// Repeatable driving physics validation script for Drives Road
// Run after building or via: node scripts/validatePhysics.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

// Transpile our pure TS physics module quickly with esbuild (bundled with Vite)
fs.mkdirSync('.tmp-phys', { recursive: true });
execSync(
  'npx esbuild src/physics/vehiclePhysics.ts src/physics/vehicleSpecs.ts --bundle --platform=node --format=esm --outdir=.tmp-phys',
  { stdio: 'inherit' }
);

const { VEHICLE_PHYSICS_SPECS } = await import('../.tmp-phys/vehicleSpecs.js');
const { createInitialPhysicsState, stepVehiclePhysics } = await import('../.tmp-phys/vehiclePhysics.js');

console.log('\n=== DRIVES ROAD — REPEATABLE VEHICLE PHYSICS VALIDATION ===');
console.log('Vehicle        | Mass(kg) | 0-100 km/h | Top km/h | 100-0 Stop(m) | Peak Gear');
console.log('---------------+----------+------------+----------+---------------+----------');

for (const spec of Object.values(VEHICLE_PHYSICS_SPECS)) {
  const s = createInitialPhysicsState();
  const dt = 1 / 60;
  let t0to100 = null;
  let peakSpeed = 0;

  for (let i = 0; i < 60 * 35; i++) {
    stepVehiclePhysics(
      s,
      spec,
      {
        throttle: 1,
        brake: 0,
        steer: 0,
        handbrake: false,
        boost: false,
        surface: 'asphalt',
        gripMultiplier: 1,
        steerSensitivity: 1,
        modeGripFactor: 1,
        damagePenalty: 1,
      },
      dt
    );
    const kmh = s.speedMs * 3.6;
    if (t0to100 === null && kmh >= 100) t0to100 = (i + 1) * dt;
    if (kmh > peakSpeed) peakSpeed = kmh;
  }

  // Braking test from 100 km/h to 0
  const b = createInitialPhysicsState();
  b.vx = 0;
  b.vz = -(100 / 3.6);
  const startZ = b.z;
  for (let i = 0; i < 60 * 15; i++) {
    stepVehiclePhysics(
      b,
      spec,
      {
        throttle: 0,
        brake: 1,
        steer: 0,
        handbrake: false,
        boost: false,
        surface: 'asphalt',
        gripMultiplier: 1,
        steerSensitivity: 1,
        modeGripFactor: 1,
        damagePenalty: 1,
      },
      dt
    );
    if (b.speedMs < 0.2) break;
  }
  const stopDist = Math.abs(b.z - startZ);

  // Assert sane physics invariants per vehicle
  assert.ok(Number.isFinite(peakSpeed) && peakSpeed > 100 && peakSpeed < 450, `${spec.id} peakSpeed out of bounds: ${peakSpeed}`);
  assert.ok(t0to100 !== null && t0to100 > 1.5 && t0to100 < 20, `${spec.id} 0-100 out of bounds: ${t0to100}`);
  assert.ok(stopDist > 15 && stopDist < 90, `${spec.id} 100-0 stopDist out of bounds: ${stopDist}`);
  assert.ok(s.gear >= 4, `${spec.id} did not shift into high gear: G${s.gear}`);

  console.log(
    `${spec.id.padEnd(14)} | ${String(spec.massKg).padStart(8)} | ${(t0to100 ? t0to100.toFixed(2) + ' s' : 'N/A').padStart(10)} | ${peakSpeed.toFixed(1).padStart(8)} | ${stopDist.toFixed(1).padStart(13)} | G${s.gear}`
  );
}

// Assert wet/snow surface slows braking compared to dry asphalt
const ferrari = VEHICLE_PHYSICS_SPECS.ferrari;
const stopForSurface = (surface) => {
  const b = createInitialPhysicsState();
  b.vz = -(100 / 3.6);
  for (let i = 0; i < 60 * 20; i++) {
    stepVehiclePhysics(b, ferrari, {
      throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false,
      surface, gripMultiplier: 1, steerSensitivity: 1, modeGripFactor: 1, damagePenalty: 1,
    }, 1 / 60);
    if (b.speedMs < 0.2) break;
  }
  return Math.abs(b.z);
};
const dryStop = stopForSurface('asphalt');
const wetStop = stopForSurface('wet');
const gravelStop = stopForSurface('gravel');
const snowStop = stopForSurface('snow');
assert.ok(wetStop > dryStop, `Expected wet braking (${wetStop.toFixed(1)}m) > dry (${dryStop.toFixed(1)}m)`);
assert.ok(gravelStop > wetStop, `Expected gravel braking (${gravelStop.toFixed(1)}m) > wet (${wetStop.toFixed(1)}m)`);
assert.ok(snowStop > gravelStop, `Expected snow braking (${snowStop.toFixed(1)}m) > gravel (${gravelStop.toFixed(1)}m)`);

// Assert speed-sensitive steering reduces lock angle at high speed
const slowSteer = createInitialPhysicsState();
slowSteer.vz = -(40 / 3.6);
stepVehiclePhysics(slowSteer, ferrari, {
  throttle: 0, brake: 0, steer: 1, handbrake: false, boost: false,
  surface: 'asphalt', gripMultiplier: 1, steerSensitivity: 1, modeGripFactor: 1, damagePenalty: 1,
}, 1 / 60);
const fastSteer = createInitialPhysicsState();
fastSteer.vz = -(200 / 3.6);
stepVehiclePhysics(fastSteer, ferrari, {
  throttle: 0, brake: 0, steer: 1, handbrake: false, boost: false,
  surface: 'asphalt', gripMultiplier: 1, steerSensitivity: 1, modeGripFactor: 1, damagePenalty: 1,
}, 1 / 60);
assert.ok(fastSteer.frontSteerRad < slowSteer.frontSteerRad * 0.6,
  `Expected speed-sensitive steering attenuation: fast=${fastSteer.frontSteerRad.toFixed(3)} vs slow=${slowSteer.frontSteerRad.toFixed(3)}`);

// Assert manual transmission shifting & neutral behavior
const man = createInitialPhysicsState();
man.gear = 0; // Neutral
stepVehiclePhysics(man, ferrari, {
  throttle: 1, brake: 0, steer: 0, handbrake: false, boost: false,
  surface: 'asphalt', gripMultiplier: 1, steerSensitivity: 1, modeGripFactor: 1, damagePenalty: 1,
  manualTransmission: true, shiftRequest: 0,
}, 1 / 60);
assert.ok(man.speedMs < 0.01, 'Neutral gear must not accelerate vehicle');
assert.ok(man.rpm > ferrari.idleRpm, 'Neutral throttle must rev engine RPM');
stepVehiclePhysics(man, ferrari, {
  throttle: 0.5, brake: 0, steer: 0, handbrake: false, boost: false,
  surface: 'asphalt', gripMultiplier: 1, steerSensitivity: 1, modeGripFactor: 1, damagePenalty: 1,
  manualTransmission: true, shiftRequest: 1,
}, 1 / 60);
assert.equal(man.gear, 1, 'Manual shift up from neutral should enter gear 1');

// Assert ABS activates under heavy braking on wet asphalt
const absState = createInitialPhysicsState();
absState.vz = -(100 / 3.6);
stepVehiclePhysics(absState, ferrari, {
  throttle: 0, brake: 1, steer: 0, handbrake: false, boost: false,
  surface: 'wet', gripMultiplier: 1, steerSensitivity: 1, modeGripFactor: 1, damagePenalty: 1,
  absEnabled: true,
}, 1 / 60);
assert.equal(absState.absActive, true, 'ABS should activate under full braking on wet asphalt');

// Assert steering changes heading & creates lateral drift with handbrake
const driftState = createInitialPhysicsState();
driftState.vz = -25;
for (let i = 0; i < 30; i++) {
  stepVehiclePhysics(driftState, ferrari, {
    throttle: 0.6, brake: 0, steer: 1, handbrake: true, boost: false,
    surface: 'asphalt', gripMultiplier: 1, steerSensitivity: 1, modeGripFactor: 1, damagePenalty: 1,
  }, 1 / 60);
}
assert.ok(driftState.headingRad > 0.1, `Expected positive yaw on right steer, got ${driftState.headingRad}`);
assert.ok(driftState.slipDeg > 10, `Expected significant slip angle under handbrake drift, got ${driftState.slipDeg}`);

fs.rmSync('.tmp-phys', { recursive: true, force: true });
console.log(`Surface braking check: dry=${dryStop.toFixed(1)}m < wet=${wetStop.toFixed(1)}m < gravel=${gravelStop.toFixed(1)}m < snow=${snowStop.toFixed(1)}m`);
console.log(`Speed-sensitive steering: 40km/h=${(slowSteer.frontSteerRad * 57.3).toFixed(1)}° > 200km/h=${(fastSteer.frontSteerRad * 57.3).toFixed(1)}°`);
console.log('All physics assertions passed.\n');
