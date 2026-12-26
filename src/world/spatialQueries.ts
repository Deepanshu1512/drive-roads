export interface Point2D {
  x: number;
  z: number;
}

export interface RoadCollider {
  name: string;
  halfW: number;
  isDirt: boolean;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  points: Point2D[];
}

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  points: Point2D[];
}

export interface RoadSample {
  onRoad: boolean;
  roadName: string;
  surface: 'asphalt' | 'sand' | 'grass';
}

export interface BuildingCollisionResult {
  hit: boolean;
  pushX: number;
  pushZ: number;
  normalX: number;
  normalZ: number;
}

export function computeBounds(points: Point2D[]): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

export function closestPointOnSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { x: number; z: number; distSq: number } {
  const abx = bx - ax;
  const abz = bz - az;
  const abLenSq = abx * abx + abz * abz;
  const t = abLenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / abLenSq)) : 0;
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return { x: cx, z: cz, distSq: dx * dx + dz * dz };
}

export function pointInPolygon(px: number, pz: number, pts: Point2D[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x;
    const zi = pts[i].z;
    const xj = pts[j].x;
    const zj = pts[j].z;
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function sampleRoadNetwork(x: number, z: number, roads: RoadCollider[]): RoadSample {
  let bestMargin = -Infinity;
  let bestName = 'Off-Road';
  let bestSurface: RoadSample['surface'] = 'grass';

  for (const r of roads) {
    const pad = r.halfW + 1.5;
    if (x < r.minX - pad || x > r.maxX + pad || z < r.minZ - pad || z > r.maxZ + pad) continue;
    for (let i = 0; i < r.points.length - 1; i++) {
      const a = r.points[i];
      const b = r.points[i + 1];
      const closest = closestPointOnSegment(x, z, a.x, a.z, b.x, b.z);
      const margin = r.halfW + 0.6 - Math.sqrt(closest.distSq);
      if (margin > 0 && margin > bestMargin) {
        bestMargin = margin;
        bestName = r.name;
        bestSurface = r.isDirt ? 'sand' : 'asphalt';
      }
    }
  }

  return { onRoad: bestMargin > 0, roadName: bestName, surface: bestSurface };
}

export function resolveBuildingCollisions(
  x: number,
  z: number,
  radius: number,
  buildings: BuildingCollider[]
): BuildingCollisionResult {
  let hit = false;
  let px = x;
  let pz = z;
  let outNx = 0;
  let outNz = 0;

  for (const bc of buildings) {
    if (px < bc.minX - radius || px > bc.maxX + radius || pz < bc.minZ - radius || pz > bc.maxZ + radius) {
      continue;
    }
    const pts = bc.points;
    const n = pts.length;
    if (n < 3) continue;

    let minDistSq = Infinity;
    let closestX = px;
    let closestZ = pz;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const c = closestPointOnSegment(px, pz, a.x, a.z, b.x, b.z);
      if (c.distSq < minDistSq) {
        minDistSq = c.distSq;
        closestX = c.x;
        closestZ = c.z;
      }
    }

    const inside = pointInPolygon(px, pz, pts);
    const dist = Math.sqrt(minDistSq);
    if (inside || dist < radius) {
      hit = true;
      let nx = px - closestX;
      let nz = pz - closestZ;
      const len = Math.hypot(nx, nz);
      if (len > 1e-5) {
        nx /= len;
        nz /= len;
        if (inside) {
          nx = -nx;
          nz = -nz;
        }
      } else {
        const cx = (bc.minX + bc.maxX) * 0.5;
        const cz = (bc.minZ + bc.maxZ) * 0.5;
        const dl = Math.hypot(px - cx, pz - cz) || 1;
        nx = (px - cx) / dl;
        nz = (pz - cz) / dl;
      }
      const penetration = inside ? dist + radius : radius - dist;
      px += nx * penetration;
      pz += nz * penetration;
      outNx = nx;
      outNz = nz;
    }
  }

  return {
    hit,
    pushX: px - x,
    pushZ: pz - z,
    normalX: outNx,
    normalZ: outNz,
  };
}
