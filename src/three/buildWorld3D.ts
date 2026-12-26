import * as THREE from 'three';

export interface World3DInstance {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  turntableGroup: THREE.Group;
  windowMaterials: THREE.MeshStandardMaterial[];
  lampBulbs: THREE.MeshStandardMaterial[];
  loopCurve: THREE.CatmullRomCurve3;
}

export function buildWorld3D(): World3DInstance {
  const group = new THREE.Group();
  const windowMaterials: THREE.MeshStandardMaterial[] = [];
  const lampBulbs: THREE.MeshStandardMaterial[] = [];

  // 1. Turquoise Coastal Water Base
  const waterGeo = new THREE.PlaneGeometry(360, 360, 48, 48);
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x1e9fb0,
    roughness: 0.22,
    metalness: 0.3,
  });
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = -0.85;
  waterMesh.receiveShadow = true;
  group.add(waterMesh);

  // 2. Main Emerald Island Platform
  const islandGeo = new THREE.CylinderGeometry(64, 68, 1.4, 64);
  const islandMat = new THREE.MeshStandardMaterial({
    color: 0x4b995e,
    roughness: 0.92,
    metalness: 0.02,
  });
  const island = new THREE.Mesh(islandGeo, islandMat);
  island.position.y = -0.7;
  island.receiveShadow = true;
  group.add(island);

  // Sandy coastal rim
  const beachGeo = new THREE.RingGeometry(62, 66.5, 64);
  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xe6cfa1,
    roughness: 0.95,
  });
  const beach = new THREE.Mesh(beachGeo, beachMat);
  beach.rotation.x = -Math.PI / 2;
  beach.position.y = -0.02;
  beach.receiveShadow = true;
  group.add(beach);

  // Scenic rolling green hills around the outer edge
  const hillColors = [0x3b844e, 0x56a766, 0x67b06f, 0x2f7044];
  const hillSpecs: [number, number, number, number][] = [
    [-46, -34, 15, 6.5],
    [-38, -44, 12, 5.2],
    [44, -36, 16, 7.2],
    [50, -24, 11, 4.4],
    [-48, 28, 13, 5.8],
    [46, 34, 14, 6.2],
    [12, -50, 14, 5.5],
  ];
  hillSpecs.forEach(([x, z, r, h], idx) => {
    const hill = new THREE.Mesh(
      new THREE.ConeGeometry(r, h, 24),
      new THREE.MeshStandardMaterial({
        color: hillColors[idx % hillColors.length],
        roughness: 0.92,
      })
    );
    hill.position.set(x, h / 2 - 0.5, z);
    hill.receiveShadow = true;
    hill.castShadow = true;
    group.add(hill);
  });

  // 3. Expressway Loop Curve (used for road mesh AND cruising cars!)
  const loopPoints: THREE.Vector3[] = [];
  const loopSamples = 32;
  const rx = 31;
  const rz = 24;
  for (let i = 0; i < loopSamples; i++) {
    const a = (i / loopSamples) * Math.PI * 2;
    // Slight organic S-curve variation so it feels like a real scenic ring road
    const wobble = Math.sin(a * 3) * 2.2;
    loopPoints.push(new THREE.Vector3(Math.cos(a) * (rx + wobble), 0.06, Math.sin(a) * (rz + wobble * 0.6)));
  }
  const loopCurve = new THREE.CatmullRomCurve3(loopPoints, true, 'catmullrom', 0.5);

  // Build raised asphalt road ribbon along loopCurve
  const segs = 180;
  const roadHalfW = 4.6;
  const curbHalfW = 5.1;

  const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x2d343d, roughness: 0.88 });
  const curbMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.65 });
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const p0 = loopCurve.getPointAt(t0);
    const p1 = loopCurve.getPointAt(t1);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const len = p0.distanceTo(p1) + 0.35;
    const angle = Math.atan2(p1.x - p0.x, p1.z - p0.z);

    // Amber curb shoulder
    const curb = new THREE.Mesh(new THREE.BoxGeometry(curbHalfW * 2, 0.1, len), curbMat);
    curb.position.set(mid.x, 0.04, mid.z);
    curb.rotation.y = angle;
    curb.receiveShadow = true;
    group.add(curb);

    // Charcoal road surface
    const seg = new THREE.Mesh(new THREE.BoxGeometry(roadHalfW * 2, 0.12, len), asphaltMat);
    seg.position.set(mid.x, 0.06, mid.z);
    seg.rotation.y = angle;
    seg.receiveShadow = true;
    group.add(seg);

    // White dashed center lane marker
    if (i % 2 === 0) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, len * 0.52), dashMat);
      dash.position.set(mid.x, 0.07, mid.z);
      dash.rotation.y = angle;
      group.add(dash);
    }
  }

  // 4. Cross-city Boulevards & Terracotta Scenic Avenue
  const boulevardMat = new THREE.MeshStandardMaterial({ color: 0x454f5b, roughness: 0.85 });
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.6 });
  const aveMat = new THREE.MeshStandardMaterial({ color: 0xc26e52, roughness: 0.85 });

  // N-S Boulevard
  const nsEdge = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.07, 118), edgeMat);
  nsEdge.position.set(0, 0.02, 0);
  group.add(nsEdge);
  const nsRoad = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.09, 118), boulevardMat);
  nsRoad.position.set(0, 0.03, 0);
  nsRoad.receiveShadow = true;
  group.add(nsRoad);

  // E-W Scenic Terracotta Avenue
  const ewRoad = new THREE.Mesh(new THREE.BoxGeometry(116, 0.08, 4.6), aveMat);
  ewRoad.position.set(0, 0.025, 0);
  ewRoad.receiveShadow = true;
  group.add(ewRoad);

  // 5. Central Roundabout Showcase Plaza
  const plazaRing = new THREE.Mesh(
    new THREE.CylinderGeometry(12.2, 12.6, 0.18, 48),
    new THREE.MeshStandardMaterial({ color: 0xdad7cf, roughness: 0.8 })
  );
  plazaRing.position.y = 0.05;
  plazaRing.receiveShadow = true;
  group.add(plazaRing);

  const plazaInner = new THREE.Mesh(
    new THREE.CylinderGeometry(9.6, 9.6, 0.22, 48),
    new THREE.MeshStandardMaterial({ color: 0x263138, roughness: 0.72, metalness: 0.2 })
  );
  plazaInner.position.y = 0.08;
  plazaInner.receiveShadow = true;
  group.add(plazaInner);

  const limeRing = new THREE.Mesh(
    new THREE.RingGeometry(8.9, 9.3, 64),
    new THREE.MeshBasicMaterial({ color: 0xd1fa61 })
  );
  limeRing.rotation.x = -Math.PI / 2;
  limeRing.position.y = 0.21;
  group.add(limeRing);

  // Turntable group for the showcased 3D brand car
  const turntableGroup = new THREE.Group();
  turntableGroup.position.set(0, 0.22, 0);
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(5.6, 6.0, 0.22, 40),
    new THREE.MeshStandardMaterial({ color: 0x1b2228, roughness: 0.35, metalness: 0.55 })
  );
  plinth.position.y = 0.11;
  plinth.receiveShadow = true;
  turntableGroup.add(plinth);
  group.add(turntableGroup);

  // 6. Colorful District Buildings (sandstone, terracotta, slate-blue, coral, sage, cream)
  const buildingPalette = [
    0xe07a5f, // terracotta coral
    0xf2cc8f, // warm ochre
    0x5d8aa8, // coastal slate blue
    0xe8e2d5, // limestone cream
    0x81b29a, // sage green
    0xd4a373, // warm sandstone
    0x457b9d, // ocean blue
    0xbc6c25, // burnt amber
  ];

  const buildingSpots: [number, number, number, number, number][] = [
    // Inner quadrant districts (between plaza and highway)
    [-14, -12, 4.5, 4.5, 8],
    [-19, -7, 4.0, 5.0, 12],
    [-11, -17, 5.2, 4.0, 6.5],
    [13, -12, 4.6, 4.4, 14],
    [19, -8, 4.2, 4.8, 9.5],
    [12, -17, 5.0, 3.8, 7.2],
    [-14, 12, 4.8, 4.4, 10.5],
    [-19, 8, 4.0, 4.6, 6.8],
    [14, 12, 5.0, 4.6, 11.5],
    [19, 8, 4.0, 4.2, 8.2],
    // Outer colorful skyline clusters
    [-42, -10, 5.5, 5.5, 16],
    [-46, -2, 5.0, 6.0, 22],
    [-43, 8, 5.8, 5.2, 13],
    [42, -10, 5.5, 5.5, 18],
    [46, -2, 5.2, 5.8, 25],
    [43, 8, 5.6, 5.0, 14],
    [-16, -38, 6.0, 5.0, 15],
    [-8, -42, 5.2, 5.2, 20],
    [8, -40, 5.8, 4.8, 12],
    [18, -37, 5.0, 5.6, 17],
    [-14, 38, 5.6, 4.8, 14],
    [15, 39, 5.2, 5.4, 19],
    [-25, 36, 5.0, 4.5, 11],
    [25, 35, 4.8, 4.8, 10],
  ];

  buildingSpots.forEach(([x, z, w, d, h], idx) => {
    const color = buildingPalette[idx % buildingPalette.length];
    const bMat = new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.08 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bMat);
    mesh.position.set(x, h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    // Rooftop cap
    const cap = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.3, 0.35, d + 0.3),
      new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.85 })
    );
    cap.position.set(x, h + 0.17, z);
    group.add(cap);

    // Subtle glowing window strips
    const winMat = new THREE.MeshStandardMaterial({
      color: 0xffe8a3,
      emissive: 0xffc857,
      emissiveIntensity: 0.15,
      roughness: 0.25,
    });
    windowMaterials.push(winMat);
    const floors = Math.max(1, Math.floor(h / 3.4));
    for (let f = 1; f <= floors; f++) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.45, d + 0.06), winMat);
      strip.position.set(x, f * 2.8 - 0.6, z);
      group.add(strip);
    }
  });

  // 7. Colorful Trees (emerald pines + warm olive/autumn broadleaf trees)
  const treeCoords: [number, number][] = [
    [-25, -26], [-21, -30], [-30, -20], [26, -26], [30, -20], [22, -31],
    [-26, 25], [-21, 29], [-32, 18], [26, 26], [32, 18], [20, 30],
    [-38, -22], [38, -22], [-38, 22], [38, 22], [-8, -28], [8, -28],
    [-9, 28], [9, 28], [-10, 18], [10, 18], [-10, -21], [10, -21],
    [-52, -16], [52, -16], [-52, 16], [52, 16], [0, -48], [0, 48],
  ];
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.95 });
  const foliagePalette = [0x2d6a4f, 0x40916c, 0x52b788, 0x74a846, 0xd4a373];

  treeCoords.forEach(([tx, tz], idx) => {
    const tGroup = new THREE.Group();
    tGroup.position.set(tx, 0, tz);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.5, 8), trunkMat);
    trunk.position.y = 0.75;
    trunk.castShadow = true;
    tGroup.add(trunk);

    const fMat = new THREE.MeshStandardMaterial({
      color: foliagePalette[idx % foliagePalette.length],
      roughness: 0.85,
    });
    if (idx % 2 === 0) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 3.4, 8), fMat);
      cone.position.y = 2.8;
      cone.castShadow = true;
      tGroup.add(cone);
    } else {
      const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.35, 1), fMat);
      crown.position.y = 2.4;
      crown.castShadow = true;
      tGroup.add(crown);
    }
    group.add(tGroup);
  });

  // 8. Painted Coral-Red Landmark Bridge Arch over the south boulevard
  const bridgeColor = new THREE.MeshStandardMaterial({ color: 0xd64545, metalness: 0.4, roughness: 0.45 });
  for (const side of [-1, 1]) {
    const tower = new THREE.Mesh(new THREE.BoxGeometry(0.9, 13, 0.9), bridgeColor);
    tower.position.set(side * 4.2, 6.5, 50);
    tower.castShadow = true;
    group.add(tower);
  }
  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.8, 0.8), bridgeColor);
  crossBeam.position.set(0, 12.2, 50);
  group.add(crossBeam);

  // 9. Streetlamps around the central plaza
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.4 });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const lx = Math.cos(a) * 11.2;
    const lz = Math.sin(a) * 11.2;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.8, 8), poleMat);
    pole.position.set(lx, 1.9, lz);
    group.add(pole);

    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffd166,
      emissiveIntensity: 0.4,
    });
    lampBulbs.push(bulbMat);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 12), bulbMat);
    bulb.position.set(lx, 3.85, lz);
    group.add(bulb);
  }

  return {
    group,
    waterMesh,
    turntableGroup,
    windowMaterials,
    lampBulbs,
    loopCurve,
  };
}
