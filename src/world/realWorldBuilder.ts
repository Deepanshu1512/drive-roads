import * as THREE from 'three';
import { latLngToLocal, type LatLng } from './geo';
import type { ElevationGrid } from './demTerrain';
import type { OsmRoad, OsmWorldData } from './osmOverpass';
import {
  computeBounds,
  resolveBuildingCollisions,
  sampleRoadNetwork,
  type BuildingCollider,
  type BuildingCollisionResult,
  type RoadCollider,
  type RoadSample,
} from './spatialQueries';

import {
  buildRoadGraph,
  findRouteAStar,
  pickDestinationNode,
  type RoadGraph,
  type RouteResult,
} from './roadGraph';

export type { BuildingCollisionResult, RoadSample, RouteResult };

export interface RoadSpawnPoint {
  x: number;
  z: number;
  y: number;
  headingRad: number;
  roadName: string;
}

export interface BuiltRealWorld {
  group: THREE.Group;
  origin: LatLng;
  worldHalfSize: number;
  sampleHeight: (x: number, z: number) => number;
  sampleTerrainNormal: (x: number, z: number) => { nx: number; ny: number; nz: number };
  sampleRoadAt: (x: number, z: number) => RoadSample;
  resolveBuildingCollision: (x: number, z: number, radius: number) => BuildingCollisionResult;
  roadGraph: RoadGraph;
  findRoute: (startX: number, startZ: number, goalX: number, goalZ: number) => RouteResult;
  pickDestination: (fromX: number, fromZ: number) => { x: number; z: number } | null;
  windowMaterials: THREE.MeshStandardMaterial[];
  spawn: RoadSpawnPoint;
  roadCount: number;
  buildingCount: number;
  areaCount: number;
  roadsLocal: Array<{ name: string; widthM: number; points: Array<{ x: number; z: number }> }>;
  buildingsLocal: Array<{ points: Array<{ x: number; z: number }> }>;
  dispose: () => void;
}

function buildRoadRibbonGeometry(
  pts: Array<{ x: number; z: number }>,
  width: number,
  sampleHeight: (x: number, z: number) => number,
  yOffset: number
): THREE.BufferGeometry | null {
  if (pts.length < 2) return null;
  const halfW = width / 2;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let accDist = 0;

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;

    // Perpendicular right vector in XZ
    const rx = -dz;
    const rz = dx;

    if (i > 0) accDist += Math.hypot(p.x - prev.x, p.z - prev.z);

    const lx = p.x - rx * halfW;
    const lz = p.z - rz * halfW;
    const rxp = p.x + rx * halfW;
    const rzp = p.z + rz * halfW;

    const ly = sampleHeight(lx, lz) + yOffset;
    const ry = sampleHeight(rxp, rzp) + yOffset;

    positions.push(lx, ly, lz, rxp, ry, rzp);
    uvs.push(0, accDist * 0.12, 1, accDist * 0.12);

    if (i < pts.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createRoadTexture(isMajor: boolean, surface: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;

  if (surface === 'dirt' || surface === 'gravel' || surface === 'unpaved') {
    ctx.fillStyle = surface === 'gravel' ? '#7b7871' : '#8a6d4b';
    ctx.fillRect(0, 0, 128, 128);
  } else {
    ctx.fillStyle = isMajor ? '#2c323b' : '#3a414b';
    ctx.fillRect(0, 0, 128, 128);
    // Subtle outer white edge lines
    ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
    ctx.fillRect(4, 0, 4, 128);
    ctx.fillRect(120, 0, 4, 128);
    // Dashed center line on major roads
    if (isMajor) {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
      ctx.fillRect(61, 16, 6, 56);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function findBestRoadSpawn(
  roads: OsmRoad[],
  origin: LatLng,
  sampleHeight: (x: number, z: number) => number
): RoadSpawnPoint {
  let bestDist = Infinity;
  let best: RoadSpawnPoint = { x: 0, z: 0, y: sampleHeight(0, 0), headingRad: 0, roadName: 'Open Ground' };

  for (const road of roads) {
    const isDrivable = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(road.highway);
    const weight = isDrivable ? 1 : 2.5;
    for (let i = 0; i < road.coords.length - 1; i++) {
      const a = latLngToLocal(origin, road.coords[i]);
      const b = latLngToLocal(origin, road.coords[i + 1]);
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      const d = Math.hypot(mx, mz) * weight;
      if (d < bestDist) {
        bestDist = d;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        // Three.js headingRad=0 faces -Z => sin(h)=dx, -cos(h)=dz => h = atan2(dx, -dz)
        const headingRad = Math.atan2(dx, -dz);
        best = {
          x: mx,
          z: mz,
          y: sampleHeight(mx, mz),
          headingRad,
          roadName: road.name,
        };
      }
    }
  }

  return best;
}

export function buildRealWorldScene(
  osm: OsmWorldData,
  elevation: ElevationGrid
): BuiltRealWorld {
  const group = new THREE.Group();
  const windowMaterials: THREE.MeshStandardMaterial[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];

  const half = elevation.halfSizeM;
  const res = elevation.resolution;

  // 1. Real 3D Terrain Heightfield Mesh from AWS Terrarium DEM
  const terrainGeo = new THREE.PlaneGeometry(half * 2, half * 2, res - 1, res - 1);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cLow = new THREE.Color(0x528056);
  const cMid = new THREE.Color(0x6c8c5e);
  const cHigh = new THREE.Color(0x888475);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const h = elevation.sample(x, z);
    posAttr.setY(i, h);

    if (h < 18) {
      tmpColor.copy(cLow).lerp(cMid, Math.max(0, h / 18));
    } else {
      tmpColor.copy(cMid).lerp(cHigh, Math.min(1, (h - 18) / 80));
    }
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  geometries.push(terrainGeo);

  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Subtle surrounding horizon water plane for coastal locations
  const seaPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3600, 3600),
    new THREE.MeshStandardMaterial({ color: 0x1e8ca3, roughness: 0.25, metalness: 0.3 })
  );
  seaPlane.rotation.x = -Math.PI / 2;
  seaPlane.position.y = Math.min(-0.8, -elevation.baseElevationM - 0.5);
  group.add(seaPlane);

  // 2. Real Water & Park Polygons from OpenStreetMap
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x229db5,
    roughness: 0.18,
    metalness: 0.32,
  });
  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x3b8c52,
    roughness: 0.92,
  });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.95 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7546, roughness: 0.85 });
  const trunkGeo = new THREE.CylinderGeometry(0.18, 0.26, 2.0, 6);
  const leafGeo = new THREE.ConeGeometry(1.5, 4.2, 7);
  geometries.push(trunkGeo, leafGeo);

  for (const area of osm.areas) {
    const localPts = area.coords.map(c => latLngToLocal(osm.origin, c));
    if (localPts.length < 3) continue;

    const shape = new THREE.Shape();
    shape.moveTo(localPts[0].x, -localPts[0].z);
    for (let i = 1; i < localPts.length; i++) {
      shape.lineTo(localPts[i].x, -localPts[i].z);
    }
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    geometries.push(geo);

    let minH = Infinity;
    for (const p of localPts) {
      const h = elevation.sample(p.x, p.z);
      if (h < minH) minH = h;
    }

    const mesh = new THREE.Mesh(geo, area.kind === 'water' ? waterMat : parkMat);
    mesh.position.y = minH + (area.kind === 'water' ? 0.08 : 0.06);
    mesh.receiveShadow = true;
    group.add(mesh);

    // Scatter modest trees inside real OSM park/forest polygons
    if (area.kind === 'park') {
      const cx = localPts.reduce((s, p) => s + p.x, 0) / localPts.length;
      const cz = localPts.reduce((s, p) => s + p.z, 0) / localPts.length;
      const treeCount = Math.min(8, Math.max(2, Math.floor(localPts.length / 2)));
      for (let t = 0; t < treeCount; t++) {
        const ref = localPts[(t * 2) % localPts.length];
        const tx = cx + (ref.x - cx) * 0.55;
        const tz = cz + (ref.z - cz) * 0.55;
        const ty = elevation.sample(tx, tz);
        const trunk = new THREE.Mesh(trunkGeo, trunkMat);
        trunk.position.set(tx, ty + 1.0, tz);
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        leaf.position.set(tx, ty + 3.4, tz);
        leaf.castShadow = true;
        group.add(trunk, leaf);
      }
    }
  }

  // 3. Real OpenStreetMap 3D Roads draped over the actual DEM heightfield
  const majorTex = createRoadTexture(true, 'asphalt');
  const minorTex = createRoadTexture(false, 'asphalt');
  const dirtTex = createRoadTexture(false, 'dirt');
  textures.push(majorTex, minorTex, dirtTex);

  const majorRoadMat = new THREE.MeshStandardMaterial({
    map: majorTex,
    roughness: 0.85,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  const minorRoadMat = new THREE.MeshStandardMaterial({
    map: minorTex,
    roughness: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });
  const dirtRoadMat = new THREE.MeshStandardMaterial({
    map: dirtTex,
    roughness: 0.95,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });

  const roadsLocal: BuiltRealWorld['roadsLocal'] = [];
  const roadSpatial: RoadCollider[] = [];
  const roadGraphInputs: Array<{
    id: number;
    name: string;
    highway: string;
    widthM: number;
    oneway: boolean;
    points: Array<{ x: number; z: number }>;
  }> = [];

  for (const road of osm.roads) {
    const pts = road.coords.map(c => latLngToLocal(osm.origin, c));
    roadsLocal.push({ name: road.name, widthM: road.widthM, points: pts });
    roadGraphInputs.push({
      id: road.id,
      name: road.name,
      highway: road.highway,
      widthM: road.widthM,
      oneway: road.oneway,
      points: pts,
    });

    const isMajor = ['motorway', 'trunk', 'primary', 'secondary'].includes(road.highway);
    const isDirt = road.surface === 'dirt' || road.surface === 'gravel' || road.highway === 'track';
    const yOff = isMajor ? 0.22 : isDirt ? 0.14 : 0.18;

    roadSpatial.push({
      name: road.name,
      halfW: road.widthM * 0.5,
      isDirt,
      ...computeBounds(pts),
      points: pts,
    });

    const geo = buildRoadRibbonGeometry(pts, road.widthM, elevation.sample, yOff);
    if (!geo) continue;
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, isDirt ? dirtRoadMat : isMajor ? majorRoadMat : minorRoadMat);
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  // 4. Real Extruded OpenStreetMap Building Footprints
  const facadePalette = [0xdcd5c9, 0xcabca6, 0xb8a38d, 0x99a9b8, 0xc98b73, 0xa8b5a2];
  const buildingMats = facadePalette.map(hex => {
    const mat = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: 0xffd27a,
      emissiveIntensity: 0.08,
      roughness: 0.72,
      metalness: 0.12,
    });
    windowMaterials.push(mat);
    return mat;
  });

  const buildingsLocal: BuiltRealWorld['buildingsLocal'] = [];
  const buildingColliders: BuildingCollider[] = [];

  for (const b of osm.buildings) {
    const pts = b.coords.map(c => latLngToLocal(osm.origin, c));
    if (pts.length < 3) continue;
    buildingsLocal.push({ points: pts });
    buildingColliders.push({ ...computeBounds(pts), points: pts });

    const shape = new THREE.Shape();
    shape.moveTo(pts[0].x, -pts[0].z);
    for (let i = 1; i < pts.length; i++) {
      shape.lineTo(pts[i].x, -pts[i].z);
    }
    shape.closePath();

    // Anchor into lowest terrain vertex so zero buildings float on slopes
    let minH = Infinity;
    for (const p of pts) {
      const h = elevation.sample(p.x, p.z);
      if (h < minH) minH = h;
    }

    const extrudeGeo = new THREE.ExtrudeGeometry(shape, {
      depth: b.heightM,
      bevelEnabled: false,
    });
    extrudeGeo.rotateX(-Math.PI / 2);
    geometries.push(extrudeGeo);

    const mesh = new THREE.Mesh(extrudeGeo, buildingMats[b.id % buildingMats.length]);
    mesh.position.y = minH - 0.5;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  const spawn = findBestRoadSpawn(osm.roads, osm.origin, elevation.sample);

  const sampleTerrainNormal = (x: number, z: number) => {
    const eps = 2.0;
    const hL = elevation.sample(x - eps, z);
    const hR = elevation.sample(x + eps, z);
    const hD = elevation.sample(x, z - eps);
    const hU = elevation.sample(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const len = Math.hypot(nx, ny, nz) || 1;
    return { nx: nx / len, ny: ny / len, nz: nz / len };
  };

  const sampleRoadAt = (x: number, z: number): RoadSample => sampleRoadNetwork(x, z, roadSpatial);

  const resolveBuildingCollision = (x: number, z: number, radius: number): BuildingCollisionResult =>
    resolveBuildingCollisions(x, z, radius, buildingColliders);

  const roadGraph = buildRoadGraph(roadGraphInputs);

  const findRoute = (startX: number, startZ: number, goalX: number, goalZ: number): RouteResult =>
    findRouteAStar(roadGraph, startX, startZ, goalX, goalZ);

  const pickDestination = (fromX: number, fromZ: number) =>
    pickDestinationNode(roadGraph, fromX, fromZ, 120, Math.min(360, osm.radiusM - 30));

  const dispose = () => {
    geometries.forEach(g => g.dispose());
    textures.forEach(t => t.dispose());
    buildingMats.forEach(m => m.dispose());
    waterMat.dispose();
    parkMat.dispose();
    majorRoadMat.dispose();
    minorRoadMat.dispose();
    dirtRoadMat.dispose();
  };

  return {
    group,
    origin: osm.origin,
    worldHalfSize: osm.radiusM,
    sampleHeight: elevation.sample,
    sampleTerrainNormal,
    sampleRoadAt,
    resolveBuildingCollision,
    roadGraph,
    findRoute,
    pickDestination,
    windowMaterials,
    spawn,
    roadCount: osm.roads.length,
    buildingCount: osm.buildings.length,
    areaCount: osm.areas.length,
    roadsLocal,
    buildingsLocal,
    dispose,
  };
}
