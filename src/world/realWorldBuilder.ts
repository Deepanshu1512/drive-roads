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
import {
  createBuildingFacadeTextures,
  createRoadPbrTextures,
  createTerrainPbrTextures,
} from '../three/proceduralTextures';
import {
  buildHardSurfaceWorldProps,
  type HardSurfaceBridgeRailSegment,
  type HardSurfaceLampPlacement,
  type HardSurfaceRooftopPlacement,
} from '../three/hardSurfaceProps';

import {
  buildSharedRoadPolyline,
  queryAuthoritativeSurface,
  type RoadSurfaceSegment,
  type SurfaceQueryResult,
} from './surfaceQuery';

export type { BuildingCollisionResult, RoadSample, RouteResult, SurfaceQueryResult };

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
  sampleSurface: (x: number, z: number, referenceY?: number) => SurfaceQueryResult;
  sampleRoadAt: (x: number, z: number) => RoadSample;
  resolveBuildingCollision: (x: number, z: number, radius: number) => BuildingCollisionResult;
  roadGraph: RoadGraph;
  findRoute: (startX: number, startZ: number, goalX: number, goalZ: number) => RouteResult;
  pickDestination: (fromX: number, fromZ: number) => { x: number; z: number } | null;
  setRoadWetness: (wetness: number) => void;
  surfaceStats: { subdividedSegments: number; bridgeSegments: number };
  windowMaterials: THREE.MeshStandardMaterial[];
  spawn: RoadSpawnPoint;
  roadCount: number;
  buildingCount: number;
  areaCount: number;
  roadsLocal: Array<{ name: string; widthM: number; points: Array<{ x: number; z: number }> }>;
  buildingsLocal: Array<{ points: Array<{ x: number; z: number }> }>;
  dispose: () => void;
}

function buildRoadRibbonGeometryFrom3D(
  pts: Array<{ x: number; y: number; z: number }>,
  width: number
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

    // Exact shared deck elevation from buildSharedRoadPolyline
    positions.push(
      p.x - rx * halfW, p.y, p.z - rz * halfW,
      p.x + rx * halfW, p.y, p.z + rz * halfW
    );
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

export interface BuildWorldOptions {
  anisotropy?: number;
  vegetationScale?: number;
}

export function buildRealWorldScene(
  osm: OsmWorldData,
  elevation: ElevationGrid,
  options: BuildWorldOptions = {}
): BuiltRealWorld {
  const anisotropy = options.anisotropy ?? 8;
  const vegetationScale = options.vegetationScale ?? 1.0;

  const group = new THREE.Group();
  const windowMaterials: THREE.MeshStandardMaterial[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];
  const extraMaterials: THREE.Material[] = [];

  const half = elevation.halfSizeM;
  // Adaptive non-linear radial terrain mesh (112x112): finer near the player/origin, coarser at horizon
  const meshSegs = 111;

  // 1. Real 3D Terrain Heightfield Mesh with adaptive density + slope/elevation PBR blending
  const terrainGeo = new THREE.PlaneGeometry(half * 2, half * 2, meshSegs, meshSegs);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const cGrass = new THREE.Color(0x4a7046);
  const cDryGrass = new THREE.Color(0x6e7b52);
  const cSoil = new THREE.Color(0x7c6a52);
  const cRock = new THREE.Color(0x696762);
  const tmpColor = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    // Radial non-linear warp concentrates vertex resolution near driving center without cracks
    const nx = posAttr.getX(i) / half;
    const nz = posAttr.getZ(i) / half;
    const wx = Math.sign(nx) * (0.38 * Math.abs(nx) + 0.62 * nx * nx) * half;
    const wz = Math.sign(nz) * (0.38 * Math.abs(nz) + 0.62 * nz * nz) * half;
    posAttr.setX(i, wx);
    posAttr.setZ(i, wz);

    const h = elevation.sample(wx, wz);
    posAttr.setY(i, h);

    // Estimate local slope magnitude to blend rock strata on steep hillsides
    const eps = 3.0;
    const dhx = elevation.sample(wx + eps, wz) - elevation.sample(wx - eps, wz);
    const dhz = elevation.sample(wx, wz + eps) - elevation.sample(wx, wz - eps);
    const slope = Math.hypot(dhx, dhz) / (2 * eps);

    // Deterministic organic patch noise so flat terrain never looks uniform
    const n = 0.5 + 0.5 * Math.sin(wx * 0.043 + wz * 0.031) * Math.cos(wx * 0.019 - wz * 0.052);
    tmpColor.copy(cGrass).lerp(cDryGrass, n * 0.65);

    if (h > 22) {
      tmpColor.lerp(cSoil, Math.min(1, (h - 22) / 55) * 0.7);
    }
    if (slope > 0.22) {
      tmpColor.lerp(cRock, Math.min(1, (slope - 0.22) / 0.48));
    }

    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();
  geometries.push(terrainGeo);

  const terrainPbr = createTerrainPbrTextures(anisotropy);
  textures.push(terrainPbr.bumpMap, terrainPbr.roughnessMap);

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    roughnessMap: terrainPbr.roughnessMap,
    bumpMap: terrainPbr.bumpMap,
    bumpScale: 0.28,
    metalness: 0.02,
  });
  extraMaterials.push(terrainMat);

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // Subtle surrounding horizon water plane for coastal locations
  const seaMat = new THREE.MeshStandardMaterial({
    color: 0x165e73,
    roughness: 0.16,
    metalness: 0.55,
    envMapIntensity: 1.35,
  });
  extraMaterials.push(seaMat);
  const seaGeo = new THREE.PlaneGeometry(4200, 4200);
  geometries.push(seaGeo);
  const seaPlane = new THREE.Mesh(seaGeo, seaMat);
  seaPlane.rotation.x = -Math.PI / 2;
  seaPlane.position.y = Math.min(-0.8, -elevation.baseElevationM - 0.5);
  group.add(seaPlane);

  // 2. Real Water & Park Polygons + Instanced Multi-Species Vegetation
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1b6f86,
    roughness: 0.14,
    metalness: 0.45,
    envMapIntensity: 1.4,
  });
  const parkMat = new THREE.MeshStandardMaterial({
    color: 0x3b6d41,
    roughness: 0.96,
    bumpMap: terrainPbr.bumpMap,
    bumpScale: 0.18,
  });
  extraMaterials.push(waterMat, parkMat);

  const treeTransforms: Array<{ x: number; y: number; z: number; scale: number; rot: number; kind: number }> = [];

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

    // Collect instanced multi-species tree & bush placements inside OSM park/forest polygons
    if (area.kind === 'park' && vegetationScale > 0) {
      const cx = localPts.reduce((s, p) => s + p.x, 0) / localPts.length;
      const cz = localPts.reduce((s, p) => s + p.z, 0) / localPts.length;
      const baseCount = Math.min(18, Math.max(3, Math.floor(localPts.length * 0.9)));
      const treeCount = Math.max(1, Math.round(baseCount * vegetationScale));
      for (let t = 0; t < treeCount; t++) {
        const ref = localPts[(t * 3 + area.id) % localPts.length];
        const frac = 0.25 + ((t * 37 + area.id) % 55) / 100;
        const tx = cx + (ref.x - cx) * frac;
        const tz = cz + (ref.z - cz) * frac;
        const ty = elevation.sample(tx, tz);
        const scale = 0.78 + ((t * 19 + area.id) % 45) / 100;
        const rot = ((t * 73 + area.id) % 360) * (Math.PI / 180);
        const kind = (t + area.id) % 3; // 0: conifer, 1: broadleaf, 2: bush
        treeTransforms.push({ x: tx, y: ty, z: tz, scale, rot, kind });
      }
    }
  }

  if (treeTransforms.length > 0) {
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.26, 2.2, 6);
    const coniferGeo = new THREE.ConeGeometry(1.55, 4.6, 8);
    const broadleafGeo = new THREE.IcosahedronGeometry(1.85, 1);
    const bushGeo = new THREE.IcosahedronGeometry(1.05, 1);
    geometries.push(trunkGeo, coniferGeo, broadleafGeo, bushGeo);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4028, roughness: 0.96 });
    const coniferMat = new THREE.MeshStandardMaterial({ color: 0x264e32, roughness: 0.88 });
    const broadleafMat = new THREE.MeshStandardMaterial({ color: 0x3b6e3c, roughness: 0.86 });
    const bushMat = new THREE.MeshStandardMaterial({ color: 0x456e35, roughness: 0.9 });
    extraMaterials.push(trunkMat, coniferMat, broadleafMat, bushMat);

    const conifers = treeTransforms.filter(t => t.kind === 0);
    const broadleafs = treeTransforms.filter(t => t.kind === 1);
    const bushes = treeTransforms.filter(t => t.kind === 2);
    const trunks = treeTransforms.filter(t => t.kind !== 2);

    const dummy = new THREE.Object3D();

    if (trunks.length > 0) {
      const im = new THREE.InstancedMesh(trunkGeo, trunkMat, trunks.length);
      trunks.forEach((t, i) => {
        dummy.position.set(t.x, t.y + 1.05 * t.scale, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      group.add(im);
    }

    if (conifers.length > 0) {
      const im = new THREE.InstancedMesh(coniferGeo, coniferMat, conifers.length);
      conifers.forEach((t, i) => {
        dummy.position.set(t.x, t.y + 3.65 * t.scale, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      group.add(im);
    }

    if (broadleafs.length > 0) {
      const im = new THREE.InstancedMesh(broadleafGeo, broadleafMat, broadleafs.length);
      broadleafs.forEach((t, i) => {
        dummy.position.set(t.x, t.y + 3.25 * t.scale, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.scale * 1.12, t.scale * 0.92, t.scale * 1.08);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      group.add(im);
    }

    if (bushes.length > 0) {
      const im = new THREE.InstancedMesh(bushGeo, bushMat, bushes.length);
      bushes.forEach((t, i) => {
        dummy.position.set(t.x, t.y + 0.52 * t.scale, t.z);
        dummy.rotation.set(0, t.rot, 0);
        dummy.scale.set(t.scale * 1.25, t.scale * 0.65, t.scale * 1.15);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
      im.receiveShadow = true;
      group.add(im);
    }
  }

  // 3. Real OpenStreetMap 3D Roads with PBR Asphalt/Dirt Maps & Dynamic Wetness
  const majorPbr = createRoadPbrTextures('major', anisotropy);
  const minorPbr = createRoadPbrTextures('minor', anisotropy);
  const dirtPbr = createRoadPbrTextures('dirt', anisotropy);
  textures.push(
    majorPbr.map, majorPbr.roughnessMap, majorPbr.bumpMap,
    minorPbr.map, minorPbr.roughnessMap, minorPbr.bumpMap,
    dirtPbr.map, dirtPbr.roughnessMap, dirtPbr.bumpMap
  );

  const majorRoadMat = new THREE.MeshStandardMaterial({
    map: majorPbr.map,
    roughnessMap: majorPbr.roughnessMap,
    bumpMap: majorPbr.bumpMap,
    bumpScale: 0.08,
    roughness: 0.84,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  const minorRoadMat = new THREE.MeshStandardMaterial({
    map: minorPbr.map,
    roughnessMap: minorPbr.roughnessMap,
    bumpMap: minorPbr.bumpMap,
    bumpScale: 0.06,
    roughness: 0.86,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });
  const dirtRoadMat = new THREE.MeshStandardMaterial({
    map: dirtPbr.map,
    roughnessMap: dirtPbr.roughnessMap,
    bumpMap: dirtPbr.bumpMap,
    bumpScale: 0.14,
    roughness: 0.96,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });

  const roadsLocal: BuiltRealWorld['roadsLocal'] = [];
  const roadSpatial: RoadCollider[] = [];
  const surfaceSegments: RoadSurfaceSegment[] = [];
  let bridgeSegments = 0;
  const roadGraphInputs: Array<{
    id: number;
    name: string;
    highway: string;
    widthM: number;
    oneway: boolean;
    points: Array<{ x: number; z: number }>;
  }> = [];

  const bridgePierMat = new THREE.MeshStandardMaterial({ color: 0x6f747b, roughness: 0.9, metalness: 0.08 });
  const pierGeo = new THREE.BoxGeometry(1.1, 1, 0.72);
  geometries.push(pierGeo);
  extraMaterials.push(bridgePierMat);

  const lampPlacements: HardSurfaceLampPlacement[] = [];
  const bridgeRailSegments: HardSurfaceBridgeRailSegment[] = [];
  const rooftopPlacements: HardSurfaceRooftopPlacement[] = [];
  let lampDistAcc = 0;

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

    roadSpatial.push({
      name: road.name,
      halfW: road.widthM * 0.5,
      isDirt,
      ...computeBounds(pts),
      points: pts,
    });

    // Build ONE authoritative 3D subdivided road polyline shared by mesh AND physics!
    const shared = buildSharedRoadPolyline({
      id: road.id,
      name: road.name,
      highway: road.highway,
      widthM: road.widthM,
      isDirt,
      isBridge: road.isBridge,
      isTunnel: road.isTunnel,
      layer: road.layer,
      points: pts,
      sampleTerrainHeight: elevation.sample,
      maxSegmentLenM: 14,
    });
    for (const seg of shared.segments) {
      surfaceSegments.push(seg);
      if (seg.kind === 'bridge' || seg.kind === 'elevated_road') {
        bridgeSegments++;
        bridgeRailSegments.push({
          ax: seg.ax, ay: seg.ay, az: seg.az,
          bx: seg.bx, by: seg.by, bz: seg.bz,
          halfW: seg.halfW,
        });
      }
      if (isMajor && seg.kind === 'road') {
        const dx = seg.bx - seg.ax;
        const dz = seg.bz - seg.az;
        const len = Math.hypot(dx, dz);
        lampDistAcc += len;
        if (lampDistAcc >= 48 && len > 2 && lampPlacements.length < 180) {
          lampDistAcc = 0;
          const side = lampPlacements.length % 2 === 0 ? 1 : -1;
          const rx = -dz / len;
          const rz = dx / len;
          const lx = (seg.ax + seg.bx) * 0.5 + rx * (seg.halfW + 1.05) * side;
          const lz = (seg.az + seg.bz) * 0.5 + rz * (seg.halfW + 1.05) * side;
          const ly = elevation.sample(lx, lz);
          // Point luminaire outreach arm inward toward road centerline
          const yawRad = Math.atan2(-rx * side, -rz * side);
          lampPlacements.push({ x: lx, y: ly, z: lz, yawRad });
        }
      }
    }

    const geo = buildRoadRibbonGeometryFrom3D(shared.vertices, road.widthM);
    if (!geo) continue;
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, isDirt ? dirtRoadMat : isMajor ? majorRoadMat : minorRoadMat);
    mesh.receiveShadow = true;
    group.add(mesh);

    // Conservative support piers beneath identified bridge / elevated decks
    if (shared.kind === 'bridge' || shared.kind === 'elevated_road') {
      for (let i = 1; i < shared.vertices.length - 1; i += 2) {
        const v = shared.vertices[i];
        const groundY = elevation.sample(v.x, v.z);
        const h = v.y - groundY;
        if (h > 1.4) {
          const pier = new THREE.Mesh(pierGeo, bridgePierMat);
          pier.scale.set(1, h, 1);
          pier.position.set(v.x, groundY + h * 0.5, v.z);
          pier.castShadow = true;
          pier.receiveShadow = true;
          group.add(pier);
        }
      }
    }
  }

  // 4. Region-Aware Extruded OpenStreetMap Buildings with Window Facades + Roof Caps
  const isWarmRegion = Math.abs(osm.origin.lat) < 35;
  const facadePalette = isWarmRegion
    ? [
        { base: '#d9cfc0', trim: '#c1b29d' },
        { base: '#cfb9a2', trim: '#b4997f' },
        { base: '#c48f78', trim: '#a6725c' },
        { base: '#b9bec2', trim: '#989fa6' },
      ]
    : [
        { base: '#c5cbd1', trim: '#a2aab3' },
        { base: '#b8b0a4', trim: '#968e82' },
        { base: '#8d9fb0', trim: '#6e8091' },
        { base: '#9e978e', trim: '#7f7870' },
      ];

  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x3b4047,
    roughness: 0.92,
    metalness: 0.06,
  });
  extraMaterials.push(roofMat);

  const buildingMats = facadePalette.map((p, idx) => {
    const texSet = createBuildingFacadeTextures(p.base, p.trim, 11 + idx * 7, anisotropy);
    textures.push(texSet.map, texSet.emissiveMap, texSet.bumpMap);
    const mat = new THREE.MeshStandardMaterial({
      map: texSet.map,
      emissive: 0xffd285,
      emissiveMap: texSet.emissiveMap,
      emissiveIntensity: 0.08,
      bumpMap: texSet.bumpMap,
      bumpScale: 0.08,
      roughness: 0.7,
      metalness: 0.16,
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

    // Two-material assignment: [0] = roof/cap, [1] = textured window facade walls
    const mesh = new THREE.Mesh(extrudeGeo, [roofMat, buildingMats[b.id % buildingMats.length]]);
    mesh.position.y = minH - 0.5 + (b.minHeightM || 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p.z, 0) / pts.length;
    const roofY = minH - 0.5 + (b.minHeightM || 0) + b.heightM;

    // Reconstruct pitched/pyramidal roof silhouettes when OSM roof:shape metadata supports it
    if (b.roofShape === 'pyramidal' || b.roofShape === 'hipped' || b.roofShape === 'gabled') {
      const spanX = Math.max(...pts.map(p => p.x)) - Math.min(...pts.map(p => p.x));
      const spanZ = Math.max(...pts.map(p => p.z)) - Math.min(...pts.map(p => p.z));
      const rHeight = b.roofHeightM > 0 ? b.roofHeightM : Math.min(4.8, Math.max(1.8, Math.min(spanX, spanZ) * 0.25));
      const rGeo = new THREE.ConeGeometry(Math.max(2, Math.max(spanX, spanZ) * 0.52), rHeight, 4);
      geometries.push(rGeo);
      const rMesh = new THREE.Mesh(rGeo, roofMat);
      rMesh.position.set(cx, roofY + rHeight * 0.5, cz);
      rMesh.rotation.y = Math.PI * 0.25;
      rMesh.castShadow = true;
      rMesh.receiveShadow = true;
      group.add(rMesh);
    }

    // Queue hard-surface rooftop mechanical HVAC unit & mast for larger flat-roof footprints
    if (b.roofShape === 'flat' && b.heightM >= 9 && rooftopPlacements.length < 220) {
      const d0 = pts[1] && pts[0] ? Math.atan2(pts[1].x - pts[0].x, pts[1].z - pts[0].z) : 0;
      rooftopPlacements.push({
        x: cx,
        y: roofY,
        z: cz,
        yawRad: d0,
        heightM: b.heightM,
      });
    }
  }

  // Assemble all instanced hard-surface PBR infrastructure & rooftop props
  const hardSurface = buildHardSurfaceWorldProps({
    lamps: lampPlacements,
    bridgeRails: bridgeRailSegments,
    rooftops: rooftopPlacements,
    anisotropy,
  });
  group.add(hardSurface.group);
  windowMaterials.push(hardSurface.lampEmissiveMaterial);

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

  const sampleSurface = (x: number, z: number, referenceY?: number): SurfaceQueryResult =>
    queryAuthoritativeSurface(x, z, surfaceSegments, elevation.sample, referenceY);

  const sampleRoadAt = (x: number, z: number): RoadSample => sampleRoadNetwork(x, z, roadSpatial);

  const resolveBuildingCollision = (x: number, z: number, radius: number): BuildingCollisionResult =>
    resolveBuildingCollisions(x, z, radius, buildingColliders);

  const roadGraph = buildRoadGraph(roadGraphInputs);

  const findRoute = (startX: number, startZ: number, goalX: number, goalZ: number): RouteResult =>
    findRouteAStar(roadGraph, startX, startZ, goalX, goalZ);

  const pickDestination = (fromX: number, fromZ: number) =>
    pickDestinationNode(roadGraph, fromX, fromZ, 120, Math.min(360, osm.radiusM - 30));

  const setRoadWetness = (wetness: number) => {
    const w = Math.max(0, Math.min(1, wetness));
    majorRoadMat.roughness = 0.84 - w * 0.6;
    majorRoadMat.metalness = 0.08 + w * 0.45;
    minorRoadMat.roughness = 0.86 - w * 0.58;
    minorRoadMat.metalness = 0.05 + w * 0.4;
    dirtRoadMat.roughness = 0.96 - w * 0.35;
  };

  const dispose = () => {
    hardSurface.dispose();
    geometries.forEach(g => g.dispose());
    textures.forEach(t => t.dispose());
    extraMaterials.forEach(m => m.dispose());
    buildingMats.forEach(m => m.dispose());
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
    sampleSurface,
    sampleRoadAt,
    resolveBuildingCollision,
    roadGraph,
    findRoute,
    pickDestination,
    setRoadWetness,
    surfaceStats: { subdividedSegments: surfaceSegments.length, bridgeSegments },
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
