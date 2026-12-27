// Phase 01 — Comprehensive Wheel-Level Braking System Automated Tests (Groups A–G)
// Run via: node scripts/testBrakingSystem.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

fs.mkdirSync('.tmp-brake', { recursive: true });
execSync(
  'npx esbuild src/physics/brakingSystem.ts src/physics/vehicleSpecs.ts --bundle --platform=node --format=esm --outdir=.tmp-brake',
  { stdio: 'inherit' }
);

const {
  createInitialBrakingState,
  computeLongitudinalSlip,
  evaluateLongitudinalTireForce,
  stepBrakingSystem,
  DEFAULT_ABS_CONFIG,
} = await import('../.tmp-brake/brakingSystem.js');
const { VEHICLE_PHYSICS_SPECS } = await import('../.tmp-brake/vehicleSpecs.js');

const ferrari = VEHICLE_PHYSICS_SPECS.ferrari;
const truck = VEHICLE_PHYSICS_SPECS.truck;
const toycar = VEHICLE_PHYSICS_SPECS.toycar;

const seedWheels = (state, vLongMs, radius) => {
  const omega = vLongMs / radius;
  for (const w of state.wheels) w.omegaRadS = omega;
};

console.log('\n=== DRIVES ROAD — PHASE 01 BRAKING SYSTEM TESTS (GROUPS A–G) ===');

// GROUP A: Brake Input (zero, partial, max, progressive, release)
{
  const sZero = createInitialBrakingState();
  seedWheels(sZero, 25, ferrari.wheelRadiusM);
  const fZero = stepBrakingSystem(sZero, ferrari, {
    vLongMs: 25, brakeInput: 0, throttleInput: 0.5, handbrake: false,
    mu: 1.0, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.5, gear: 3, rpm: 4500,
  }, 1 / 60);
  assert.equal(fZero, 0, 'Zero brake input + throttle should produce 0 braking force');
  assert.equal(sZero.brakeLightIntensity, 0);

  const sPart = createInitialBrakingState();
  seedWheels(sPart, 25, ferrari.wheelRadiusM);
  const fPart = stepBrakingSystem(sPart, ferrari, {
    vLongMs: 25, brakeInput: 0.35, throttleInput: 0, handbrake: false,
    mu: 1.0, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.62, gear: 3, rpm: 4500,
  }, 1 / 60);

  const sMax = createInitialBrakingState();
  seedWheels(sMax, 25, ferrari.wheelRadiusM);
  const fMax = stepBrakingSystem(sMax, ferrari, {
    vLongMs: 25, brakeInput: 1.0, throttleInput: 0, handbrake: false,
    mu: 1.0, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.62, gear: 3, rpm: 4500,
  }, 1 / 60);

  assert.ok(fPart < 0 && fMax < fPart, `Progressive brake force expected: fMax=${fMax.toFixed(1)} < fPart=${fPart.toFixed(1)} < 0`);
  assert.ok(sMax.brakeLightIntensity > sPart.brakeLightIntensity, 'Brake light intensity should scale with brake input');

  // Release brake -> brakeLightIntensity returns to 0
  stepBrakingSystem(sMax, ferrari, {
    vLongMs: 20, brakeInput: 0, throttleInput: 0.4, handbrake: false,
    mu: 1.0, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.5, gear: 3, rpm: 4000,
  }, 1 / 60);
  assert.equal(sMax.brakeLightIntensity, 0, 'Brake light must turn off on release');
  console.log('✓ Group A — Brake input (zero, partial, max, progressive, release)');
}

// GROUP B: Vehicle Characteristics (mass, radius, bias, inertia)
{
  const runStop = (spec, mu = 1.0) => {
    const s = createInitialBrakingState();
    let v = 100 / 3.6;
    seedWheels(s, v, spec.wheelRadiusM);
    let dist = 0;
    for (let i = 0; i < 60 * 15; i++) {
      const f = stepBrakingSystem(s, spec, {
        vLongMs: v, brakeInput: 1.0, throttleInput: 0, handbrake: false,
        mu, normalForceTotalN: spec.massKg * 9.81, frontLoadRatio: spec.frontBrakeBias, gear: 3, rpm: 3200,
      }, 1 / 60);
      v += (f / spec.massKg) * (1 / 60);
      if (v <= 0.1) break;
      dist += v * (1 / 60);
    }
    return dist;
  };
  const dFerrari = runStop(ferrari);
  const dToycar = runStop(toycar);
  const dTruck = runStop(truck);
  assert.ok(dFerrari < dTruck, `Sports car (${dFerrari.toFixed(1)}m) must stop shorter than heavy truck (${dTruck.toFixed(1)}m)`);
  assert.ok(dToycar < dTruck, `Lightweight roadster (${dToycar.toFixed(1)}m) must stop shorter than heavy truck (${dTruck.toFixed(1)}m)`);
  console.log(`✓ Group B — Vehicle characteristics (ferrari=${dFerrari.toFixed(1)}m, toycar=${dToycar.toFixed(1)}m, truck=${dTruck.toFixed(1)}m)`);
}

// GROUP C: Surface Conditions & Friction Constraint |F_long| <= μ * F_n
{
  const dryN = ferrari.massKg * 9.81;
  const fDry = Math.abs(evaluateLongitudinalTireForce(-0.14, 1.0, dryN));
  const fWet = Math.abs(evaluateLongitudinalTireForce(-0.14, 0.68, dryN));
  const fGravel = Math.abs(evaluateLongitudinalTireForce(-0.14, 0.62, dryN));
  const fSnow = Math.abs(evaluateLongitudinalTireForce(-0.14, 0.42, dryN));
  assert.ok(fDry <= dryN + 1e-6);
  assert.ok(fDry > fWet && fWet > fGravel && fGravel > fSnow);
  console.log('✓ Group C — Surface conditions & friction ceiling |F| <= μFn');
}

// GROUP D: ABS Pressure Modulation vs Disabled Lock-Up
{
  const sAbs = createInitialBrakingState();
  seedWheels(sAbs, 28, ferrari.wheelRadiusM);
  const sNoAbs = createInitialBrakingState();
  seedWheels(sNoAbs, 28, ferrari.wheelRadiusM);

  for (let i = 0; i < 40; i++) {
    stepBrakingSystem(sAbs, ferrari, {
      vLongMs: 25, brakeInput: 1.0, throttleInput: 0, handbrake: false,
      mu: 0.42, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.6, gear: 3, rpm: 4000,
      absConfig: { ...DEFAULT_ABS_CONFIG, enabled: true },
    }, 1 / 60);
    stepBrakingSystem(sNoAbs, ferrari, {
      vLongMs: 25, brakeInput: 1.0, throttleInput: 0, handbrake: false,
      mu: 0.42, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.6, gear: 3, rpm: 4000,
      absConfig: { ...DEFAULT_ABS_CONFIG, enabled: false },
    }, 1 / 60);
  }
  assert.equal(sAbs.absActive, true, 'ABS must activate under hard snow braking');
  assert.ok(sAbs.wheels.some(w => w.absPressure < 0.95), 'ABS must modulate brake pressure down');
  assert.equal(sNoAbs.absActive, false, 'Disabled ABS must not activate');
  assert.ok(sNoAbs.wheels.every(w => w.absPressure === 1.0), 'Disabled ABS keeps full pressure');
  assert.ok(sNoAbs.wheels.some(w => w.locked), 'Disabled ABS should allow wheel lock-up on snow');
  console.log('✓ Group D — ABS pressure modulation vs lock-up');
}

// GROUP E: Drivetrain Engine Braking (FWD, RWD, AWD, neutral, clutch open)
{
  const testDrive = (drivetrain, gear, clutchEngaged = true) => {
    const s = createInitialBrakingState();
    seedWheels(s, 25, ferrari.wheelRadiusM);
    stepBrakingSystem(s, ferrari, {
      vLongMs: 25, brakeInput: 0, throttleInput: 0, handbrake: false,
      mu: 1.0, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.5,
      gear, rpm: 6000, clutchEngaged, drivetrainOverride: drivetrain,
    }, 1 / 60);
    return s;
  };
  const fwd = testDrive('FWD', 3);
  assert.ok(fwd.wheels[0].brakeTorqueNm < 0 && fwd.wheels[2].brakeTorqueNm === 0, 'FWD engine braking applies only to front axle');
  const rwd = testDrive('RWD', 3);
  assert.ok(rwd.wheels[0].brakeTorqueNm === 0 && rwd.wheels[2].brakeTorqueNm < 0, 'RWD engine braking applies only to rear axle');
  const awd = testDrive('AWD', 3);
  assert.ok(awd.wheels.every(w => w.brakeTorqueNm < 0), 'AWD engine braking applies to all 4 wheels');
  const neutral = testDrive('RWD', 0);
  assert.equal(neutral.totalEngineBrakeForceN, 0, 'Neutral gear must produce zero engine braking');
  const clutchOpen = testDrive('RWD', 3, false);
  assert.equal(clutchOpen.totalEngineBrakeForceN, 0, 'Disengaged clutch must produce zero engine braking');
  console.log('✓ Group E — Drivetrain engine braking (FWD, RWD, AWD, neutral, clutch open)');
}

// GROUP F: Handbrake (rear-only torque, moving lock, stationary stability)
{
  const s = createInitialBrakingState();
  seedWheels(s, 20, ferrari.wheelRadiusM);
  stepBrakingSystem(s, ferrari, {
    vLongMs: 20, brakeInput: 0, throttleInput: 0, handbrake: true,
    mu: 0.45, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.5, gear: 0, rpm: 1000,
    absConfig: { ...DEFAULT_ABS_CONFIG, enabled: false },
  }, 1 / 60);
  assert.equal(s.wheels[0].brakeTorqueNm, 0, 'Handbrake must not apply to front wheels');
  assert.ok(s.wheels[2].brakeTorqueNm < 0 && s.wheels[3].brakeTorqueNm < 0, 'Handbrake must apply torque to rear wheels');

  const sStat = createInitialBrakingState();
  stepBrakingSystem(sStat, ferrari, {
    vLongMs: 0, brakeInput: 0, throttleInput: 0, handbrake: true,
    mu: 1.0, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.5, gear: 0, rpm: 1000,
  }, 1 / 60);
  assert.ok(sStat.wheels.every(w => w.omegaRadS === 0), 'Stationary handbrake keeps wheels at 0 omega');
  console.log('✓ Group F — Handbrake rear-only torque & stationary hold');
}

// GROUP G: Numerical Stability (near-zero speed, variable dt, no NaN/Infinity, no reversal)
{
  const slipZero = computeLongitudinalSlip(0, 0.34, 0);
  assert.equal(slipZero, 0);
  assert.ok(Number.isFinite(slipZero));

  const s = createInitialBrakingState();
  seedWheels(s, 0.2, ferrari.wheelRadiusM);
  for (const dt of [0.001, 0.008, 0.016, 0.033, 0.05]) {
    const f = stepBrakingSystem(s, ferrari, {
      vLongMs: 0.2, brakeInput: 1.0, throttleInput: 0, handbrake: true,
      mu: 1.0, normalForceTotalN: ferrari.massKg * 9.81, frontLoadRatio: 0.6, gear: 1, rpm: 1000,
    }, dt);
    assert.ok(Number.isFinite(f), 'Tire force must stay finite');
    for (const w of s.wheels) {
      assert.ok(Number.isFinite(w.omegaRadS) && w.omegaRadS >= 0, `Wheel ${w.id} must not reverse past zero: ${w.omegaRadS}`);
      assert.ok(Number.isFinite(w.slipRatio), 'Slip ratio must stay finite');
      assert.ok(Number.isFinite(w.tempC), 'Temperature must stay finite');
    }
  }
  console.log('✓ Group G — Numerical stability (near-zero speed, variable dt, no NaN/reversals)');
}

fs.rmSync('.tmp-brake', { recursive: true, force: true });
console.log('All Phase 01 braking assertions passed.\n');
