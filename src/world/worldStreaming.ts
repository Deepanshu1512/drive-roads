import { latLngToLocal, latLngToTile, localToLatLng, type LatLng } from './geo';

export type ChunkLodTier = 'high' | 'medium' | 'low' | 'unloaded';

export interface TileId {
  z: number;
  x: number;
  y: number;
}

export interface StreamingConfig {
  /** Web-Mercator zoom level for active driving chunks */
  drivingZoom: number;
  /** High-detail radius (meters) */
  highRadiusM: number;
  /** Medium-detail radius (meters) */
  mediumRadiusM: number;
  /** Low-detail radius (meters) */
  lowRadiusM: number;
  /** Horizontal drift threshold before floating origin rebasing (meters) */
  rebaseThresholdM: number;
  /** Maximum cached tiles retained before LRU eviction */
  maxCachedTiles: number;
}

export const DEFAULT_STREAMING_CONFIG: StreamingConfig = {
  drivingZoom: 15,
  highRadiusM: 600,
  mediumRadiusM: 1800,
  lowRadiusM: 5000,
  rebaseThresholdM: 1000,
  maxCachedTiles: 48,
};

export interface FloatingOriginState {
  originGeo: LatLng;
  rebaseCount: number;
}

export interface RebaseResult {
  rebased: boolean;
  shiftX: number;
  shiftZ: number;
  newOriginGeo: LatLng;
}

export interface StreamingDecision {
  desired: Array<{ id: TileId; key: string; tier: ChunkLodTier; distanceM: number }>;
  toLoad: string[];
  toEvict: string[];
}

export function tileKey(id: TileId): string {
  return `${id.z}/${id.x}/${id.y}`;
}

export function classifyLod(distanceM: number, cfg: StreamingConfig = DEFAULT_STREAMING_CONFIG): ChunkLodTier {
  if (distanceM <= cfg.highRadiusM) return 'high';
  if (distanceM <= cfg.mediumRadiusM) return 'medium';
  if (distanceM <= cfg.lowRadiusM) return 'low';
  return 'unloaded';
}

/**
 * Check if local player position has drifted beyond `rebaseThresholdM` from origin.
 * When true, shift all world objects by `(shiftX, shiftZ)` and update `originGeo`.
 */
export function evaluateFloatingOriginRebase(
  state: FloatingOriginState,
  localX: number,
  localZ: number,
  cfg: StreamingConfig = DEFAULT_STREAMING_CONFIG
): RebaseResult {
  const horizDist = Math.hypot(localX, localZ);
  if (horizDist <= cfg.rebaseThresholdM) {
    return {
      rebased: false,
      shiftX: 0,
      shiftZ: 0,
      newOriginGeo: state.originGeo,
    };
  }

  const newOriginGeo = localToLatLng(state.originGeo, localX, localZ);
  state.originGeo = newOriginGeo;
  state.rebaseCount += 1;

  return {
    rebased: true,
    shiftX: -localX,
    shiftZ: -localZ,
    newOriginGeo,
  };
}

/**
 * Compute desired tile ring around the player + velocity lookahead point,
 * returning which tiles to load and which least-recently-used tiles to evict.
 */
export function updateStreamingPlan(
  originGeo: LatLng,
  localX: number,
  localZ: number,
  vxMs: number,
  vzMs: number,
  loadedKeys: Set<string>,
  lruOrder: string[],
  cfg: StreamingConfig = DEFAULT_STREAMING_CONFIG
): StreamingDecision {
  const speed = Math.hypot(vxMs, vzMs);
  const lookaheadS = Math.min(8, speed > 5 ? 6 : 0);
  const predX = localX + vxMs * lookaheadS;
  const predZ = localZ + vzMs * lookaheadS;

  const focusGeo = localToLatLng(originGeo, predX, predZ);
  const centerTile = latLngToTile(focusGeo.lat, focusGeo.lng, cfg.drivingZoom);
  const maxTiles = Math.pow(2, cfg.drivingZoom);

  // Tile radius covering high+medium driving area around center
  const desired: StreamingDecision['desired'] = [];
  const desiredSet = new Set<string>();
  const ring = 2;

  for (let dx = -ring; dx <= ring; dx++) {
    for (let dy = -ring; dy <= ring; dy++) {
      const tx = (centerTile.x + dx + maxTiles) % maxTiles;
      const ty = centerTile.y + dy;
      if (ty < 0 || ty >= maxTiles) continue;

      const id: TileId = { z: cfg.drivingZoom, x: tx, y: ty };
      const key = tileKey(id);
      const tileCenterDist = Math.hypot(dx * 500, dy * 500);
      const tier = classifyLod(tileCenterDist, cfg);
      if (tier === 'unloaded') continue;

      desired.push({ id, key, tier, distanceM: tileCenterDist });
      desiredSet.add(key);
    }
  }

  // Sort closest tiles first for responsive streaming priority
  desired.sort((a, b) => a.distanceM - b.distanceM);

  const toLoad = desired.map(d => d.key).filter(k => !loadedKeys.has(k));

  // Evict least-recently-used tiles beyond cap that are not currently desired
  const toEvict: string[] = [];
  const totalAfterLoad = loadedKeys.size + toLoad.length;
  if (totalAfterLoad > cfg.maxCachedTiles) {
    let overage = totalAfterLoad - cfg.maxCachedTiles;
    for (const key of lruOrder) {
      if (overage <= 0) break;
      if (!desiredSet.has(key) && loadedKeys.has(key)) {
        toEvict.push(key);
        overage -= 1;
      }
    }
  }

  // Ensure helper remains wired for coordinate conversions
  void latLngToLocal;

  return { desired, toLoad, toEvict };
}
