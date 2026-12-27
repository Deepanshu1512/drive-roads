import * as THREE from 'three';
import {
  createBrushedMetalPbrTextures,
  createConcretePbrTextures,
} from './proceduralTextures';

export interface HardSurfaceLampPlacement {
  x: number;
  y: number;
  z: number;
  yawRad: number;
}

export interface HardSurfaceBridgeRailSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  halfW: number;
}

export interface HardSurfaceRooftopPlacement {
  x: number;
  y: number;
  z: number;
  yawRad: number;
  heightM: number;
}

export interface HardSurfaceWorldProps {
  group: THREE.Group;
  lampEmissiveMaterial: THREE.MeshStandardMaterial;
  concreteMaterial: THREE.MeshStandardMaterial;
  steelMaterial: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Instanced hard-surface architectural & roadside infrastructure built with
 * beveled geometries and multi-channel PBR materials (albedo, roughness, bump).
 */
export function buildHardSurfaceWorldProps(opts: {
  lamps: HardSurfaceLampPlacement[];
  bridgeRails: HardSurfaceBridgeRailSegment[];
  rooftops: HardSurfaceRooftopPlacement[];
  anisotropy: number;
}): HardSurfaceWorldProps {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const textures: THREE.Texture[] = [];

  const metalPbr = createBrushedMetalPbrTextures(opts.anisotropy);
  const concretePbr = createConcretePbrTextures(opts.anisotropy);
  textures.push(
    metalPbr.map, metalPbr.roughnessMap, metalPbr.bumpMap,
    concretePbr.map, concretePbr.roughnessMap, concretePbr.bumpMap
  );

  // PBR Brushed Galvanized Steel (streetlamps, HVAC housings, antenna masts)
  const steelMaterial = new THREE.MeshStandardMaterial({
    color: 0xbac4cf,
    map: metalPbr.map,
    roughnessMap: metalPbr.roughnessMap,
    bumpMap: metalPbr.bumpMap,
    bumpScale: 0.04,
    metalness: 0.86,
    roughness: 0.34,
    envMapIntensity: 1.35,
  });

  // PBR Architectural Concrete (bridge parapets, piers, lamp plinths)
  const concreteMaterial = new THREE.MeshStandardMaterial({
    color: 0xa4a9b0,
    map: concretePbr.map,
    roughnessMap: concretePbr.roughnessMap,
    bumpMap: concretePbr.bumpMap,
    bumpScale: 0.09,
    metalness: 0.05,
    roughness: 0.88,
  });

  // Dark Anodized Aluminum Housing
  const darkMetalMaterial = new THREE.MeshStandardMaterial({
    color: 0x262c34,
    roughnessMap: metalPbr.roughnessMap,
    bumpMap: metalPbr.bumpMap,
    bumpScale: 0.03,
    metalness: 0.78,
    roughness: 0.42,
    envMapIntensity: 1.2,
  });

  // Emissive LED Luminaire Lenses (modulated by time of day)
  const lampEmissiveMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff7dc,
    emissive: 0xffd580,
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.1,
  });

  const dummy = new THREE.Object3D();

  // 1. Hard-Surface Streetlamps (concrete plinth + tapered octagonal pole + outreach arm + beveled luminaire + LED lens)
  if (opts.lamps.length > 0) {
    const n = opts.lamps.length;
    const plinthGeo = new THREE.CylinderGeometry(0.24, 0.3, 0.55, 8);
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.14, 7.2, 8);
    const armGeo = new THREE.BoxGeometry(0.11, 0.11, 2.0);
    const headGeo = new THREE.BoxGeometry(0.36, 0.16, 0.76);
    const lensGeo = new THREE.BoxGeometry(0.28, 0.04, 0.62);
    geometries.push(plinthGeo, poleGeo, armGeo, headGeo, lensGeo);

    const plinthIM = new THREE.InstancedMesh(plinthGeo, concreteMaterial, n);
    const poleIM = new THREE.InstancedMesh(poleGeo, steelMaterial, n);
    const armIM = new THREE.InstancedMesh(armGeo, darkMetalMaterial, n);
    const headIM = new THREE.InstancedMesh(headGeo, darkMetalMaterial, n);
    const lensIM = new THREE.InstancedMesh(lensGeo, lampEmissiveMaterial, n);

    opts.lamps.forEach((l, i) => {
      const fx = Math.sin(l.yawRad);
      const fz = Math.cos(l.yawRad);

      dummy.position.set(l.x, l.y + 0.27, l.z);
      dummy.rotation.set(0, l.yawRad, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      plinthIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(l.x, l.y + 3.9, l.z);
      dummy.updateMatrix();
      poleIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(l.x + fx * 0.95, l.y + 7.45, l.z + fz * 0.95);
      dummy.rotation.set(0.12, l.yawRad, 0);
      dummy.updateMatrix();
      armIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(l.x + fx * 1.92, l.y + 7.36, l.z + fz * 1.92);
      dummy.rotation.set(0, l.yawRad, 0);
      dummy.updateMatrix();
      headIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(l.x + fx * 1.92, l.y + 7.26, l.z + fz * 1.92);
      dummy.updateMatrix();
      lensIM.setMatrixAt(i, dummy.matrix);
    });

    [plinthIM, poleIM, armIM, headIM, lensIM].forEach(im => {
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = im === poleIM;
      im.receiveShadow = true;
      group.add(im);
    });
  }

  // 2. Hard-Surface Bridge Concrete Parapets & Steel Guardrail Top Bars
  if (opts.bridgeRails.length > 0) {
    const railCount = opts.bridgeRails.length * 2;
    const parapetGeo = new THREE.BoxGeometry(0.42, 0.92, 1.0);
    const steelRailGeo = new THREE.BoxGeometry(0.16, 0.14, 1.0);
    geometries.push(parapetGeo, steelRailGeo);

    const parapetIM = new THREE.InstancedMesh(parapetGeo, concreteMaterial, railCount);
    const railIM = new THREE.InstancedMesh(steelRailGeo, steelMaterial, railCount);
    let idx = 0;

    for (const seg of opts.bridgeRails) {
      const dx = seg.bx - seg.ax;
      const dy = seg.by - seg.ay;
      const dz = seg.bz - seg.az;
      const horizLen = Math.hypot(dx, dz) || 1;
      const fullLen = Math.hypot(dx, dy, dz) || 1;
      const rx = -dz / horizLen;
      const rz = dx / horizLen;
      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(dy, horizLen);
      const mx = (seg.ax + seg.bx) * 0.5;
      const my = (seg.ay + seg.by) * 0.5;
      const mz = (seg.az + seg.bz) * 0.5;

      for (const side of [-1, 1]) {
        const ox = rx * (seg.halfW + 0.18) * side;
        const oz = rz * (seg.halfW + 0.18) * side;

        dummy.position.set(mx + ox, my + 0.42, mz + oz);
        dummy.rotation.order = 'YXZ';
        dummy.rotation.set(pitch, yaw, 0);
        dummy.scale.set(1, 1, fullLen + 0.15);
        dummy.updateMatrix();
        parapetIM.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(mx + ox, my + 1.02, mz + oz);
        dummy.updateMatrix();
        railIM.setMatrixAt(idx, dummy.matrix);
        idx++;
      }
    }

    parapetIM.instanceMatrix.needsUpdate = true;
    railIM.instanceMatrix.needsUpdate = true;
    parapetIM.castShadow = true;
    parapetIM.receiveShadow = true;
    railIM.castShadow = true;
    group.add(parapetIM, railIM);
  }

  // 3. Hard-Surface Rooftop Mechanical Units (beveled HVAC boxes, cooling fan collars, antennas)
  if (opts.rooftops.length > 0) {
    const n = opts.rooftops.length;
    const hvacGeo = new THREE.BoxGeometry(2.2, 1.15, 1.7);
    const fanGeo = new THREE.CylinderGeometry(0.55, 0.58, 0.28, 12);
    const mastGeo = new THREE.CylinderGeometry(0.04, 0.08, 4.6, 6);
    geometries.push(hvacGeo, fanGeo, mastGeo);

    const hvacIM = new THREE.InstancedMesh(hvacGeo, steelMaterial, n);
    const fanIM = new THREE.InstancedMesh(fanGeo, darkMetalMaterial, n);
    const tall = opts.rooftops.filter(r => r.heightM >= 18);
    const mastIM = tall.length > 0 ? new THREE.InstancedMesh(mastGeo, steelMaterial, tall.length) : null;

    opts.rooftops.forEach((r, i) => {
      dummy.position.set(r.x, r.y + 0.57, r.z);
      dummy.rotation.set(0, r.yawRad, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hvacIM.setMatrixAt(i, dummy.matrix);

      dummy.position.set(r.x, r.y + 1.24, r.z);
      dummy.updateMatrix();
      fanIM.setMatrixAt(i, dummy.matrix);
    });

    if (mastIM) {
      tall.forEach((r, i) => {
        dummy.position.set(r.x + 1.3, r.y + 2.3, r.z + 0.8);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        mastIM.setMatrixAt(i, dummy.matrix);
      });
      mastIM.instanceMatrix.needsUpdate = true;
      group.add(mastIM);
    }

    hvacIM.instanceMatrix.needsUpdate = true;
    fanIM.instanceMatrix.needsUpdate = true;
    hvacIM.castShadow = true;
    hvacIM.receiveShadow = true;
    group.add(hvacIM, fanIM);
  }

  const dispose = () => {
    geometries.forEach(g => g.dispose());
    textures.forEach(t => t.dispose());
    steelMaterial.dispose();
    concreteMaterial.dispose();
    darkMetalMaterial.dispose();
    lampEmissiveMaterial.dispose();
  };

  return { group, lampEmissiveMaterial, concreteMaterial, steelMaterial, dispose };
}
