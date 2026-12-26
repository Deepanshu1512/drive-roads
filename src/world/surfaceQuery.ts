import { closestPointOnSegment, type Point2D } from './spatialQueries';

export type SurfaceKind = 'road' | 'terrain' | 'bridge' | 'elevated_road' | 'tunnel' | 'water';

export interface SurfaceQueryResult {
  height: number;
  normal: { nx: number; ny: number; nz: number };
  surfaceType: 'asphalt' | 'wet' | 'snow' | 'grass' | 'sand';
  kind: SurfaceKind;
  drivable: boolean;
  friction: number;
  id: string;
  elevated: boolean;
  roadName: string;
}

export interface RoadSurfaceSegment {
  id: string;
  roadName: string;
  kind: 'road' | 'bridge' | 'elevated_road' | 'tunnel';
  isDirt: boolean;
  halfW: number;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface BuildRoadSegmentsInput {
  id: number | string;
  name: string;
  highway: string;
  widthM: number;
  isDirt: boolean;
  isBridge: boolean;
  isTunnel: boolean;
  layer: number;
  points: Point2D[];
  sampleTerrainHeight: (x: number, z: number) => number;
  /** Maximum horizontal distance between vertices so roads hug terrain smoothly */
  maxSegmentLenM?: number;
}

export interface BuiltRoadPolyline {
  vertices: Array<{ x: number; y: number; z: number }>;
  segments: RoadSurfaceSegment[];
  kind: 'road' | 'bridge' | 'elevated_road' | 'tunnel';
  yOffset: number;
}

const FRICTION_BY_SURFACE: Record<SurfaceQueryResult['surfaceType'], number> = {
  asphalt: 1.0,
  wet: 0.68,
  snow: 0.42,
  grass: 0.58,
  sand: 0.48,
};

/**
 * Adaptively subdivide a 2D OSM polyline and compute ONE authoritative list of
 * 3D (x, y, z) vertices shared by BOTH road mesh rendering and physics grounding.
 */
export function buildSharedRoadPolyline(input: BuildRoadSegmentsInput): BuiltRoadPolyline {
  const maxLen = input.maxSegmentLenM ?? 14;
  const isMajor = ['motorway', 'trunk', 'primary', 'secondary'].includes(input.highway);
  const yOffset = isMajor ? 0.22 : input.isDirt ? 0.14 : 0.18;
  const kind: BuiltRoadPolyline['kind'] = input.isBridge
    ? 'bridge'
    : input.isTunnel
      ? 'tunnel'
      : input.layer > 0
        ? 'elevated_road'
        : 'road';

  // 1. Subdivide long OSM segments so terrain-following roads never cut through hills
  const subPts: Point2D[] = [];
  for (let i = 0; i < input.points.length; i++) {
    const a = input.points[i];
    if (i === 0) {
      subPts.push({ x: a.x, z: a.z });
      continue;
    }
    const prev = input.points[i - 1];
    const dist = Math.hypot(a.x - prev.x, a.z - prev.z);
    const steps = Math.max(1, Math.ceil(dist / maxLen));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      subPts.push({
        x: prev.x + (a.x - prev.x) * t,
        z: prev.z + (a.z - prev.z) * t,
      });
    }
  }

  // 2. Compute authoritative Y elevation per vertex
  const vertices: Array<{ x: number; y: number; z: number }> = [];
  const n = subPts.length;
  const startTerrainY = n > 0 ? input.sampleTerrainHeight(subPts[0].x, subPts[0].z) : 0;
  const endTerrainY = n > 0 ? input.sampleTerrainHeight(subPts[n - 1].x, subPts[n - 1].z) : 0;
  const isElevated = kind === 'bridge' || kind === 'elevated_road';
  const clearanceM = isElevated ? Math.max(2.8, input.layer * 4.5) : 0;

  for (let i = 0; i < n; i++) {
    const p = subPts[i];
    const terrainY = input.sampleTerrainHeight(p.x, p.z);
    let y = terrainY + yOffset;

    if (isElevated && n >= 2) {
      // Conservative deck interpolation anchored to endpoints with smooth cosine ramp clearance
      const u = i / (n - 1);
      const linearDeck = startTerrainY + (endTerrainY - startTerrainY) * u;
      const rampEnvelope = Math.sin(u * Math.PI); // 0 at ends -> 1 at midspan
      const deckY = Math.max(linearDeck + clearanceM * rampEnvelope, terrainY + yOffset + 0.6 * rampEnvelope);
      y = deckY;
    }

    vertices.push({ x: p.x, y, z: p.z });
  }

  // 3. Emit exact 3D surface segments used by physics & suspension wheel queries
  const segments: RoadSurfaceSegment[] = [];
  const halfW = input.widthM * 0.5;
  for (let i = 0; i < vertices.length - 1; i++) {
    const a = vertices[i];
    const b = vertices[i + 1];
    segments.push({
      id: `road:${input.id}:${i}`,
      roadName: input.name,
      kind,
      isDirt: input.isDirt,
      halfW,
      ax: a.x,
      ay: a.y,
      az: a.z,
      bx: b.x,
      by: b.y,
      bz: b.z,
      minX: Math.min(a.x, b.x) - halfW,
      maxX: Math.max(a.x, b.x) + halfW,
      minZ: Math.min(a.z, b.z) - halfW,
      maxZ: Math.max(a.z, b.z) + halfW,
    });
  }

  return { vertices, segments, kind, yOffset };
}

export function computeTerrainNormal(
  x: number,
  z: number,
  sampleTerrainHeight: (x: number, z: number) => number,
  eps = 1.5
): { nx: number; ny: number; nz: number } {
  const hL = sampleTerrainHeight(x - eps, z);
  const hR = sampleTerrainHeight(x + eps, z);
  const hD = sampleTerrainHeight(x, z - eps);
  const hU = sampleTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  return { nx: nx / len, ny: ny / len, nz: nz / len };
}

/**
 * Authoritative unified surface query.
 * Evaluates actual road/bridge deck geometry FIRST, preferring elevated decks
 * when above terrain, and falls back to exact DEM terrain height and normal.
 */
export function queryAuthoritativeSurface(
  x: number,
  z: number,
  segments: RoadSurfaceSegment[],
  sampleTerrainHeight: (x: number, z: number) => number,
  referenceY?: number
): SurfaceQueryResult {
  const terrainY = sampleTerrainHeight(x, z);
  let bestRoad: SurfaceQueryResult | null = null;
  let bestScore = -Infinity;

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (x < s.minX - 0.5 || x > s.maxX + 0.5 || z < s.minZ - 0.5 || z > s.maxZ + 0.5) continue;

    const c = closestPointOnSegment(x, z, s.ax, s.az, s.bx, s.bz);
    const dist = Math.sqrt(c.distSq);
    if (dist > s.halfW + 0.45) continue;

    const abx = s.bx - s.ax;
    const abz = s.bz - s.az;
    const abLenSq = abx * abx + abz * abz;
    const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - s.ax) * abx + (z - s.az) * abz) / abLenSq)) : 0;
    const roadY = s.ay + (s.by - s.ay) * t;

    // If referenceY is provided and vehicle is well below an elevated deck, don't snap upward through it
    const isElevated = s.kind === 'bridge' || s.kind === 'elevated_road';
    if (referenceY !== undefined && isElevated && roadY - referenceY > 2.2) continue;

    // Compute exact longitudinal slope normal along road segment (blended smoothly)
    const segLen = Math.sqrt(abLenSq) || 1;
    const dy = s.by - s.ay;
    const tx = abx / segLen;
    const ty = dy / segLen;
    const tz = abz / segLen;
    const rx = -tz;
    const rz = tx;
    // normal = right x tangent -> upright normal perpendicular to road plane
    let nx = -(ty * rz);
    let ny = tx * rz - tz * rx;
    let nz = ty * rx;
    if (ny < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const nLen = Math.hypot(nx, ny, nz) || 1;

    // Prefer elevated bridge decks over ground roads when directly overhead, otherwise closest centerline
    const score = (isElevated ? 10 : 0) + (s.halfW + 0.45 - dist);
    if (score > bestScore) {
      bestScore = score;
      const surfaceType = s.isDirt ? 'sand' : 'asphalt';
      bestRoad = {
        height: roadY,
        normal: { nx: nx / nLen, ny: ny / nLen, nz: nz / nLen },
        surfaceType,
        kind: s.kind,
        drivable: true,
        friction: FRICTION_BY_SURFACE[surfaceType],
        id: s.id,
        elevated: isElevated,
        roadName: s.roadName,
      };
    }
  }

  if (bestRoad) return bestRoad;

  return {
    height: terrainY,
    normal: computeTerrainNormal(x, z, sampleTerrainHeight),
    surfaceType: 'grass',
    kind: 'terrain',
    drivable: true,
    friction: FRICTION_BY_SURFACE.grass,
    id: 'terrain:dem',
    elevated: false,
    roadName: 'Off-Road',
  };
}
