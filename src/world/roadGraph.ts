import type { Point2D } from './spatialQueries';

export interface RoadGraphInput {
  id?: number;
  name: string;
  highway?: string;
  widthM: number;
  oneway?: boolean;
  points: Point2D[];
}

export interface GraphNode {
  id: number;
  x: number;
  z: number;
  connected: boolean;
  edges: GraphEdge[];
}

export interface GraphEdge {
  to: number;
  lengthM: number;
  cost: number;
  roadName: string;
  highway: string;
}

export interface RoadGraph {
  nodes: GraphNode[];
  edgeCount: number;
}

export interface RouteResult {
  found: boolean;
  points: Point2D[];
  totalDistanceM: number;
  roadNames: string[];
}

function highwaySpeedFactor(highway: string): number {
  switch (highway) {
    case 'motorway':
    case 'trunk':
      return 0.65;
    case 'primary':
      return 0.78;
    case 'secondary':
      return 0.9;
    case 'tertiary':
      return 1.0;
    case 'residential':
    case 'unclassified':
      return 1.15;
    case 'service':
    case 'living_street':
      return 1.35;
    case 'track':
    case 'path':
      return 1.8;
    default:
      return 1.1;
  }
}

/**
 * Build a connected topological road graph from local OSM road polylines.
 * Nodes within `snapMeters` (default 1.5 m) are merged to preserve real intersections.
 */
export function buildRoadGraph(roads: RoadGraphInput[], snapMeters = 1.5): RoadGraph {
  const nodes: GraphNode[] = [];
  const nodeIndex = new Map<string, number>();
  let edgeCount = 0;

  const getOrCreateNode = (x: number, z: number): number => {
    const qx = Math.round(x / snapMeters);
    const qz = Math.round(z / snapMeters);
    const key = `${qx}:${qz}`;
    const existing = nodeIndex.get(key);
    if (existing !== undefined) return existing;

    const id = nodes.length;
    nodes.push({ id, x, z, connected: false, edges: [] });
    nodeIndex.set(key, id);
    return id;
  };

  for (const road of roads) {
    if (road.points.length < 2) continue;
    const hw = road.highway ?? 'residential';
    const costFactor = highwaySpeedFactor(hw);

    for (let i = 0; i < road.points.length - 1; i++) {
      const a = road.points[i];
      const b = road.points[i + 1];
      const na = getOrCreateNode(a.x, a.z);
      const nb = getOrCreateNode(b.x, b.z);
      if (na === nb) continue;

      const lengthM = Math.hypot(b.x - a.x, b.z - a.z);
      const cost = lengthM * costFactor;

      nodes[na].edges.push({ to: nb, lengthM, cost, roadName: road.name, highway: hw });
      nodes[na].connected = true;
      nodes[nb].connected = true;
      edgeCount++;

      if (!road.oneway) {
        nodes[nb].edges.push({ to: na, lengthM, cost, roadName: road.name, highway: hw });
        edgeCount++;
      }
    }
  }

  return { nodes, edgeCount };
}

export function findNearestGraphNode(graph: RoadGraph, x: number, z: number): number {
  let bestId = -1;
  let bestDistSq = Infinity;
  for (let i = 0; i < graph.nodes.length; i++) {
    const n = graph.nodes[i];
    if (!n.connected) continue;
    const dx = n.x - x;
    const dz = n.z - z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = i;
    }
  }
  return bestId;
}

/**
 * Find the fastest drivable route between two graph nodes using A*.
 * Returns ordered world-space polyline points, total distance, and unique road names.
 */
export function findRouteAStar(
  graph: RoadGraph,
  startX: number,
  startZ: number,
  goalX: number,
  goalZ: number
): RouteResult {
  const startId = findNearestGraphNode(graph, startX, startZ);
  const goalId = findNearestGraphNode(graph, goalX, goalZ);
  if (startId === -1 || goalId === -1) {
    return { found: false, points: [], totalDistanceM: 0, roadNames: [] };
  }
  if (startId === goalId) {
    const n = graph.nodes[startId];
    return { found: true, points: [{ x: n.x, z: n.z }], totalDistanceM: 0, roadNames: [] };
  }

  const goal = graph.nodes[goalId];
  const nCount = graph.nodes.length;
  const gScore = new Float64Array(nCount);
  const fScore = new Float64Array(nCount);
  const cameFrom = new Int32Array(nCount);
  const cameEdgeRoad: string[] = new Array(nCount).fill('');
  const cameEdgeLen = new Float64Array(nCount);
  const closed = new Uint8Array(nCount);
  gScore.fill(Infinity);
  fScore.fill(Infinity);
  cameFrom.fill(-1);

  const heuristic = (id: number) => {
    const n = graph.nodes[id];
    return Math.hypot(goal.x - n.x, goal.z - n.z) * 0.65;
  };

  gScore[startId] = 0;
  fScore[startId] = heuristic(startId);
  const openSet: number[] = [startId];

  while (openSet.length > 0) {
    // Pick lowest fScore node from open set
    let bestIdx = 0;
    for (let i = 1; i < openSet.length; i++) {
      if (fScore[openSet[i]] < fScore[openSet[bestIdx]]) bestIdx = i;
    }
    const current = openSet[bestIdx];
    openSet.splice(bestIdx, 1);

    if (current === goalId) {
      const points: Point2D[] = [];
      const roadNamesRev: string[] = [];
      let totalDistanceM = 0;
      let cur = goalId;
      while (cur !== -1) {
        const node = graph.nodes[cur];
        points.push({ x: node.x, z: node.z });
        if (cur !== startId) {
          totalDistanceM += cameEdgeLen[cur];
          const rn = cameEdgeRoad[cur];
          if (rn && roadNamesRev[roadNamesRev.length - 1] !== rn) {
            roadNamesRev.push(rn);
          }
        }
        cur = cameFrom[cur];
      }
      points.reverse();
      roadNamesRev.reverse();
      return { found: true, points, totalDistanceM, roadNames: roadNamesRev };
    }

    closed[current] = 1;
    const curNode = graph.nodes[current];
    for (const edge of curNode.edges) {
      if (closed[edge.to]) continue;
      const tentativeG = gScore[current] + edge.cost;
      if (tentativeG < gScore[edge.to]) {
        cameFrom[edge.to] = current;
        cameEdgeRoad[edge.to] = edge.roadName;
        cameEdgeLen[edge.to] = edge.lengthM;
        gScore[edge.to] = tentativeG;
        fScore[edge.to] = tentativeG + heuristic(edge.to);
        if (!openSet.includes(edge.to)) openSet.push(edge.to);
      }
    }
  }

  return { found: false, points: [], totalDistanceM: 0, roadNames: [] };
}

/**
 * Pick an interesting reachable destination node roughly `minDistM`–`maxDistM` away
 * from `(x, z)` for instant GPS road-trip testing inside the active tile.
 */
export function pickDestinationNode(
  graph: RoadGraph,
  fromX: number,
  fromZ: number,
  minDistM = 140,
  maxDistM = 360
): { x: number; z: number } | null {
  let best: GraphNode | null = null;
  let bestScore = -Infinity;
  const targetDist = (minDistM + maxDistM) * 0.5;

  for (const n of graph.nodes) {
    if (n.edges.length === 0) continue;
    const d = Math.hypot(n.x - fromX, n.z - fromZ);
    if (d < minDistM || d > maxDistM) continue;
    const score = -Math.abs(d - targetDist) + n.edges.length * 8;
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }

  return best ? { x: best.x, z: best.z } : null;
}
