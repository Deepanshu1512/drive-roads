// Repeatable driving physics validation script for Drives Road
// Run after building or via: node scripts/validatePhysics.mjs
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

  console.log(
    `${spec.id.padEnd(14)} | ${String(spec.massKg).padStart(8)} | ${(t0to100 ? t0to100.toFixed(2) + ' s' : 'N/A').padStart(10)} | ${peakSpeed.toFixed(1).padStart(8)} | ${stopDist.toFixed(1).padStart(13)} | G${s.gear}`
  );
}

fs.rmSync('.tmp-phys', { recursive: true, force: true });
console.log('Validation complete.\n');
