// Planet-Scale World Engine — Tile Cache Manager & Landmark Provenance Tests
// Run via: node scripts/testPlanetEngine.mjs
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

fs.mkdirSync('.tmp-planet', { recursive: true });
execSync(
  'npx esbuild src/world/tileCacheManager.ts src/world/landmarkRegistry.ts --bundle --platform=node --format=esm --outdir=.tmp-planet',
  { stdio: 'inherit' }
);

const { TileCacheManager } = await import('../.tmp-planet/tileCacheManager.js');
const { validateLandmarkRecord } = await import('../.tmp-planet/landmarkRegistry.js');

console.log('\n=== DRIVES ROAD — PLANET ENGINE CACHE & PROVENANCE TESTS ===');

// 1. Bounded LRU eviction & ref-count protection
const disposed = [];
const cache = new TileCacheManager({
  maxBytes: 100,
  maxTiles: 2,
  onDispose: e => disposed.push(e.key),
});

cache.put('t1', 'data1', 40, 1); // held by active refCount=1
cache.put('t2', 'data2', 40, 0); // evictable
cache.put('t3', 'data3', 40, 0); // triggers eviction -> must evict t2, NOT t1!

assert.equal(disposed.includes('t2'), true, 'Unreferenced LRU tile t2 should be evicted');
assert.equal(disposed.includes('t1'), false, 'Referenced tile t1 must NEVER be evicted');
assert.equal(cache.getTelemetry().evictions, 1);

cache.release('t1');
cache.put('t4', 'data4', 50, 0); // now t1 is eligible and older than t3
assert.equal(disposed.includes('t1'), true, 'Released LRU tile t1 should now evict');
console.log('✓ 1. LRU eviction & reference-count protection');

// 2. In-flight request deduplication & AbortController cancellation
let calls = 0;
let aborted = false;
const p1 = cache.loadOrJoin('async-tile', signal => {
  calls++;
  return new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => {
      aborted = true;
      reject(new Error('aborted'));
    });
    setTimeout(() => resolve({ data: 'ok', byteSize: 10 }), 50);
  });
});
const p2 = cache.loadOrJoin('async-tile', async () => {
  calls++;
  return { data: 'dup', byteSize: 10 };
});
assert.equal(calls, 1, 'Concurrent duplicate tile request must be deduplicated');
assert.equal(cache.getTelemetry().deduplicatedRequests, 1);
assert.equal(cache.cancel('async-tile'), true, 'In-flight request should cancel cleanly');
await Promise.allSettled([p1, p2]);
assert.equal(aborted, true, 'AbortController signal must fire on cancel');
assert.equal(cache.getTelemetry().cancelledRequests, 1);
console.log('✓ 2. In-flight request deduplication & AbortController cancellation');

// 3. Landmark provenance & Google 3D Tiles compliance guard
const good = validateLandmarkRecord({
  id: 'lm_eiffel_orig',
  osmId: 5013364,
  name: 'Example Tower',
  lat: 48.8584,
  lng: 2.2945,
  yawDeg: 0,
  scale: 1,
  boundingRadiusM: 60,
  source: 'open_licensed',
  license: 'CC-BY-4.0',
  attribution: 'Original Creator',
});
assert.equal(good.valid, true);

const badLicense = validateLandmarkRecord({
  id: 'lm_bad',
  name: 'Missing License',
  lat: 0,
  lng: 0,
  yawDeg: 0,
  scale: 1,
  boundingRadiusM: 20,
  source: 'open_licensed',
  license: '',
  attribution: '',
});
assert.equal(badLicense.valid, false);
assert.ok(badLicense.errors.length >= 2);

const badTiles = validateLandmarkRecord({
  id: 'lm_tiles',
  name: '3D Tiles Misuse',
  lat: 18.92,
  lng: 72.83,
  yawDeg: 0,
  scale: 1,
  boundingRadiusM: 50,
  source: 'photorealistic_3d_tiles_layer',
  license: 'Google Maps Platform ToS',
  attribution: '© Google',
  visualizationOnly: false,
});
assert.equal(badTiles.valid, false, 'Photorealistic 3D Tiles must require visualizationOnly=true');
console.log('✓ 3. Landmark provenance & 3D Tiles compliance validation');

cache.clearAll();
fs.rmSync('.tmp-planet', { recursive: true, force: true });
console.log('All planet engine assertions passed.\n');
