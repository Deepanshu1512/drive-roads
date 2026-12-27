// Phase 02 — Combined-Slip Tire Friction Circle Unit Tests
// Run via: node scripts/testCombinedSlip.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

fs.mkdirSync('.tmp-slip', { recursive: true });
execSync(
  'npx esbuild src/physics/combinedSlipTire.ts --bundle --platform=node --format=esm --outdir=.tmp-slip',
  { stdio: 'inherit' }
);

const {
  computeCombinedSlipScale,
  clampToFrictionCircle,
} = await import('../.tmp-slip/combinedSlipTire.js');

console.log('\n=== DRIVES ROAD — PHASE 02 COMBINED-SLIP FRICTION CIRCLE TESTS ===');

// 1. Pure cornering (0 longitudinal force) preserves 100% lateral grip
const pure = computeCombinedSlipScale(0, 1.0, 14500);
assert.equal(pure.longUtilization, 0);
assert.equal(pure.lateralGripScale, 1.0);
assert.equal(pure.overLimit, false);
console.log('✓ 1. Pure cornering yields 100% lateral grip');

// 2. Partial braking reduces lateral grip monotonically along friction ellipse
const half = computeCombinedSlipScale(7250, 1.0, 14500);
const full = computeCombinedSlipScale(14500, 1.0, 14500);
assert.ok(half.lateralGripScale < 1.0 && half.lateralGripScale > full.lateralGripScale);
assert.equal(full.overLimit, true);
assert.ok(full.lateralGripScale >= 0.16 && full.lateralGripScale < 0.6);
console.log(`✓ 2. Monotonic ellipse drop: 0%=${pure.lateralGripScale.toFixed(2)}, 50%=${half.lateralGripScale.toFixed(2)}, 100%=${full.lateralGripScale.toFixed(2)}`);

// 3. Combined 2D force vector clamps strictly inside friction circle
const clamped = clampToFrictionCircle(12000, 12000, 1.0, 14500);
assert.equal(clamped.clamped, true);
assert.ok(Math.hypot(clamped.fxN, clamped.fyN) <= 14500 + 1e-4);

const inside = clampToFrictionCircle(3000, 4000, 1.0, 14500);
assert.equal(inside.clamped, false);
assert.equal(inside.fxN, 3000);
assert.equal(inside.fyN, 4000);
console.log('✓ 3. 2D friction circle vector clamp');

// 4. Numerical stability at zero normal load / zero friction
const edge = computeCombinedSlipScale(500, 0, 0);
assert.ok(Number.isFinite(edge.lateralGripScale));
assert.ok(edge.lateralGripScale >= 0.16);
console.log('✓ 4. Edge-case stability at zero load/friction');

fs.rmSync('.tmp-slip', { recursive: true, force: true });
console.log('All Phase 02 combined-slip assertions passed.\n');
