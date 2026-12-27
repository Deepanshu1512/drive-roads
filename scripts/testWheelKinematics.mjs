// Automated unit tests for Ackermann steering geometry & wheel angular kinematics
// Run via: node scripts/testWheelKinematics.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

fs.mkdirSync('.tmp-kin', { recursive: true });
execSync(
  'npx esbuild src/physics/wheelKinematics.ts --bundle --platform=node --format=esm --outdir=.tmp-kin',
  { stdio: 'inherit' }
);

const {
  computeAckermannAngles,
  stepWheelAngularVelocity,
  computeVisualWheelOffsetY,
} = await import('../.tmp-kin/wheelKinematics.js');

console.log('\n=== DRIVES ROAD — WHEEL KINEMATICS & ACKERMANN TESTS ===');

// 1. Zero steering input => exact 0 angles & infinite turning radius
const zero = computeAckermannAngles(0, 2.65, 1.67);
assert.equal(zero.leftRad, 0);
assert.equal(zero.rightRad, 0);
assert.equal(zero.turningRadiusM, Infinity);
console.log('✓ 1. Zero steering produces exact zero angles');

// 2. Right turn (+steer): right wheel is inner and must have LARGER magnitude than left (outer)
const right = computeAckermannAngles(0.32, 2.65, 1.67);
assert.ok(right.rightRad > right.leftRad && right.leftRad > 0, 'Inner right wheel angle must exceed outer left wheel');
const expectedR = 2.65 / Math.tan(0.32);
assert.ok(Math.abs(right.turningRadiusM - expectedR) < 1e-6);
assert.ok(Math.abs(right.rightRad - Math.atan(2.65 / (expectedR - 1.67 / 2))) < 1e-6);
assert.ok(Math.abs(right.leftRad - Math.atan(2.65 / (expectedR + 1.67 / 2))) < 1e-6);
console.log(`✓ 2. Right Ackermann exact: inner=${(right.rightRad * 57.3).toFixed(2)}° > outer=${(right.leftRad * 57.3).toFixed(2)}°`);

// 3. Left turn (-steer): exact mirror symmetry
const left = computeAckermannAngles(-0.32, 2.65, 1.67);
assert.ok(Math.abs(left.leftRad + right.rightRad) < 1e-9, 'Left turn inner angle must mirror right turn');
assert.ok(Math.abs(left.rightRad + right.leftRad) < 1e-9, 'Left turn outer angle must mirror right turn');
console.log('✓ 3. Left/right Ackermann mirror symmetry');

// 4. Wheel angular velocity ω = v / R, Δθ = ω * Δt
const dt = 1 / 60;
const fwd = stepWheelAngularVelocity(0, 20.0, 0.34, dt);
assert.ok(Math.abs(fwd.omegaRadS - 20.0 / 0.34) < 1e-6);
assert.ok(Math.abs(fwd.angleRad - (-(20.0 / 0.34) * dt)) < 1e-6, 'Forward rolling angle delta mismatch');

const rev = stepWheelAngularVelocity(0, -10.0, 0.34, dt);
assert.ok(rev.omegaRadS < 0, 'Reverse omega must be negative');
assert.ok(rev.angleRad > 0, 'Reverse rolling angle must rotate opposite direction');

const idle = stepWheelAngularVelocity(1.23, 0, 0.34, dt);
assert.equal(idle.omegaRadS, 0);
assert.equal(idle.angleRad, 1.23, 'Stationary wheel must not rotate');

// Larger wheel radius (Truck 0.48 m) spins slower than sports car (0.34 m) at identical speed
const truckSpin = stepWheelAngularVelocity(0, 20.0, 0.48, dt);
assert.ok(truckSpin.omegaRadS < fwd.omegaRadS, 'Larger wheel must have lower angular velocity at same speed');
console.log('✓ 4. Angular velocity (forward, reverse, stationary, radius scaling)');

// 5. Visual suspension travel clamps safely within physical travel limits
assert.equal(computeVisualWheelOffsetY(0.45, 0.09, 0.14), 0.14);
assert.equal(computeVisualWheelOffsetY(-0.5, 0.09, 0.14), -0.14);
console.log('✓ 5. Visual suspension displacement clamping');

fs.rmSync('.tmp-kin', { recursive: true, force: true });
console.log('All wheel kinematics assertions passed.\n');
