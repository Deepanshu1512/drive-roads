import * as THREE from 'three';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface CityTheme {
  id: string;
  name: string;
  buildingColors: number[];
  accentColor: number;
  groundColor: number;
}

export const CITY_THEMES: Record<string, CityTheme> = {
  mumbai: {
    id: 'mumbai',
    name: 'Mumbai Marine Drive',
    buildingColors: [0xe8dcc8, 0xd9a77e, 0xc77d63, 0x5c859e, 0x7ea18c, 0xf2e9dc],
    accentColor: 0xf59e0b,
    groundColor: 0x3f8c54,
  },
  london: {
    id: 'london',
    name: 'London The Mall',
    buildingColors: [0x9e5f4b, 0xc8bfb0, 0x6c7a89, 0xb8a38d, 0x526575, 0xd9d2c5],
    accentColor: 0xd64545,
    groundColor: 0x3a7d4c,
  },
  paris: {
    id: 'paris',
    name: 'Paris Champs-Élysées',
    buildingColors: [0xf1eadc, 0xe5d9c3, 0xd8cbb6, 0x8fa6b8, 0xc9b9a3, 0xede6d6],
    accentColor: 0x3b82f6,
    groundColor: 0x458e58,
  },
  tokyo: {
    id: 'tokyo',
    name: 'Tokyo Shibuya',
    buildingColors: [0x3d4b5c, 0x52637a, 0x2f3c4c, 0x687b91, 0x445063, 0x7688a1],
    accentColor: 0xff4d79,
    groundColor: 0x326e45,
  },
  nyc: {
    id: 'nyc',
    name: 'New York Broadway',
    buildingColors: [0x58697c, 0x8090a0, 0xb59c84, 0x3e4c5c, 0x9aa9b8, 0x7a6558],
    accentColor: 0xfacc15,
    groundColor: 0x3d824d,
  },
  dubai: {
    id: 'dubai',
    name: 'Dubai Sheikh Zayed',
    buildingColors: [0xd4e1ea, 0xe8d5b5, 0x8fb4cc, 0xc2d4df, 0xdcc49e, 0x6d99b8],
    accentColor: 0x06b6d4,
    groundColor: 0xc9b27e,
  },
};

export interface City3DResult {
  group: THREE.Group;
  colliders: BoxCollider[];
  windowMaterials: THREE.MeshStandardMaterial[];
  lampBulbs: THREE.MeshStandardMaterial[];
  worldHalfSize: number;
  roadWidth: number;
  blockSpacing: number;
}

function createWindowTexture(baseHex: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const c = new THREE.Color(baseHex);
  ctx.fillStyle = `#${c.getHexString()}`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle floor ledge lines
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  for (let y = 0; y < canvas.height; y += 32) {
    ctx.fillRect(0, y, canvas.width, 3);
  }

  // Crisp window grid (some lit warmly, some cool reflective glass)
  const cols = 6;
  const rows = 15;
  const padX = 8;
  const cellW = canvas.width / cols;
  const cellH = canvas.height / rows;

  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const seed = (r * 31 + col * 17 + baseHex) % 100;
      if (seed < 30) {
        ctx.fillStyle = '#ffe59c'; // warm lit window
      } else if (seed < 44) {
        ctx.fillStyle = '#bfe3ff'; // cool lit office
      } else {
        ctx.fillStyle = 'rgba(18, 28, 42, 0.72)'; // dark reflective glass
      }
      ctx.fillRect(col * cellW + padX, r * cellH + 6, cellW - padX * 2, cellH - 12);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildCity3D(cityId: string): City3DResult {
  const theme = CITY_THEMES[cityId] ?? CITY_THEMES.mumbai;
  const group = new THREE.Group();
  const colliders: BoxCollider[] = [];
  const windowMaterials: THREE.MeshStandardMaterial[] = [];
  const lampBulbs: THREE.MeshStandardMaterial[] = [];

  const gridCount = 2; // blocks from center: -2..+2 => 5x5 grid of avenues
  const blockSpacing = 54; // center-to-center distance between streets
  const roadWidth = 18;
  const sidewalkWidth = 3.2;
  const worldHalfSize = gridCount * blockSpacing + roadWidth * 1.4;

  // 1. Ocean / surrounding horizon base
  const ocean = new THREE.Mesh(
    new THREE.PlaneGeometry(1200, 1200),
    new THREE.MeshStandardMaterial({ color: 0x1b8ca0, roughness: 0.3, metalness: 0.2 })
  );
  ocean.rotation.x = -Math.PI / 2;
  ocean.position.y = -1.2;
  group.add(ocean);

  // 2. City ground slab (parks/grass or sand for Dubai)
  const ground = new THREE.Mesh(
    new THREE.BoxGeometry(worldHalfSize * 2 + 24, 1.2, worldHalfSize * 2 + 24),
    new THREE.MeshStandardMaterial({ color: theme.groundColor, roughness: 0.92 })
  );
  ground.position.y = -0.6;
  ground.receiveShadow = true;
  group.add(ground);

  // Materials for roads & markings
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.86,
    metalness: 0.05,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xbec5cc,
    roughness: 0.88,
  });
  const whiteLineMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9 });
  const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });

  const roadLen = worldHalfSize * 2 + 8;

  // 3. Build crisp N-S and E-W multi-lane asphalt roads + lane markings
  for (let i = -gridCount; i <= gridCount; i++) {
    const pos = i * blockSpacing;

    // North-South Road
    const nsRoad = new THREE.Mesh(new THREE.BoxGeometry(roadWidth, 0.08, roadLen), asphaltMat);
    nsRoad.position.set(pos, 0.02, 0);
    nsRoad.receiveShadow = true;
    group.add(nsRoad);

    // Center dashed yellow line
    for (let z = -worldHalfSize; z <= worldHalfSize; z += 10) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 4.5), yellowLineMat);
      dash.position.set(pos, 0.03, z);
      group.add(dash);
    }
    // Outer white edge lines
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, roadLen), whiteLineMat);
      edge.position.set(pos + side * (roadWidth / 2 - 0.55), 0.03, 0);
      group.add(edge);
    }

    // East-West Road
    const ewRoad = new THREE.Mesh(new THREE.BoxGeometry(roadLen, 0.075, roadWidth), asphaltMat);
    ewRoad.position.set(0, 0.018, pos);
    ewRoad.receiveShadow = true;
    group.add(ewRoad);

    for (let x = -worldHalfSize; x <= worldHalfSize; x += 10) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.1, 0.28), yellowLineMat);
      dash.position.set(x, 0.03, pos);
      group.add(dash);
    }
    for (const side of [-1, 1]) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(roadLen, 0.1, 0.22), whiteLineMat);
      edge.position.set(0, 0.03, pos + side * (roadWidth / 2 - 0.55));
      group.add(edge);
    }
  }

  // 4. Crosswalks at every intersection
  for (let ix = -gridCount; ix <= gridCount; ix++) {
    for (let iz = -gridCount; iz <= gridCount; iz++) {
      const cx = ix * blockSpacing;
      const cz = iz * blockSpacing;
      for (let s = -3; s <= 3; s++) {
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 2.8), whiteLineMat);
        stripe.position.set(cx + s * 2.0, 0.032, cz - roadWidth / 2 - 1.5);
        group.add(stripe);

        const stripe2 = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 2.8), whiteLineMat);
        stripe2.position.set(cx + s * 2.0, 0.032, cz + roadWidth / 2 + 1.5);
        group.add(stripe2);
      }
    }
  }

  // Shared materials for trees & streetlamps
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4423, roughness: 0.95 });
  const foliageMats = [
    new THREE.MeshStandardMaterial({ color: 0x2d6a4f, roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0x40916c, roughness: 0.85 }),
    new THREE.MeshStandardMaterial({ color: 0x52b788, roughness: 0.85 }),
  ];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.7, roughness: 0.35 });
  const roofCapMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.75 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: theme.accentColor,
    emissive: theme.accentColor,
    emissiveIntensity: 0.45,
    roughness: 0.3,
  });

  // Pre-build textured building materials for each theme color
  const themedBuildingMats = theme.buildingColors.map(hex => {
    const tex = createWindowTexture(hex);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0xffd27a,
      emissiveMap: tex,
      emissiveIntensity: 0.12,
      roughness: 0.52,
      metalness: 0.25,
    });
    windowMaterials.push(mat);
    return mat;
  });

  // 5. Build City Blocks (sidewalks, skyscrapers, trees, streetlamps, collision AABBs)
  const blockFootprint = blockSpacing - roadWidth;
  for (let bx = -gridCount; bx < gridCount; bx++) {
    for (let bz = -gridCount; bz < gridCount; bz++) {
      const centerX = (bx + 0.5) * blockSpacing;
      const centerZ = (bz + 0.5) * blockSpacing;

      // Raised concrete sidewalk plaza
      const sidewalk = new THREE.Mesh(
        new THREE.BoxGeometry(blockFootprint, 0.35, blockFootprint),
        sidewalkMat
      );
      sidewalk.position.set(centerX, 0.175, centerZ);
      sidewalk.receiveShadow = true;
      sidewalk.castShadow = true;
      group.add(sidewalk);

      // Register collision box slightly inset so car grazes curb gracefully
      const halfCol = blockFootprint / 2 - 0.15;
      colliders.push({
        minX: centerX - halfCol,
        maxX: centerX + halfCol,
        minZ: centerZ - halfCol,
        maxZ: centerZ + halfCol,
      });

      const innerSize = blockFootprint - sidewalkWidth * 2;
      const seed = Math.abs(bx * 19 + bz * 37 + 7);

      // Make one diagonal corner a vibrant city park plaza!
      if ((bx === 0 && bz === -1) || (bx === -1 && bz === 0)) {
        const lawn = new THREE.Mesh(
          new THREE.BoxGeometry(innerSize, 0.4, innerSize),
          new THREE.MeshStandardMaterial({ color: 0x3b8c52, roughness: 0.9 })
        );
        lawn.position.set(centerX, 0.2, centerZ);
        lawn.receiveShadow = true;
        group.add(lawn);

        // Central fountain / monument
        const fountain = new THREE.Mesh(
          new THREE.CylinderGeometry(4.2, 4.5, 0.9, 24),
          new THREE.MeshStandardMaterial({ color: 0xd9dee3, roughness: 0.6 })
        );
        fountain.position.set(centerX, 0.55, centerZ);
        group.add(fountain);
        const water = new THREE.Mesh(
          new THREE.CylinderGeometry(3.5, 3.5, 0.95, 24),
          new THREE.MeshStandardMaterial({ color: 0x22a6b3, roughness: 0.15, metalness: 0.3 })
        );
        water.position.set(centerX, 0.56, centerZ);
        group.add(water);

        // Cluster trees in park
        for (let t = 0; t < 8; t++) {
          const a = (t / 8) * Math.PI * 2;
          const r = 9.2;
          const tGroup = new THREE.Group();
          tGroup.position.set(centerX + Math.cos(a) * r, 0.35, centerZ + Math.sin(a) * r);
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 2.2, 8), trunkMat);
          trunk.position.y = 1.1;
          trunk.castShadow = true;
          tGroup.add(trunk);
          const crown = new THREE.Mesh(
            new THREE.IcosahedronGeometry(2.1, 1),
            foliageMats[t % foliageMats.length]
          );
          crown.position.y = 3.5;
          crown.castShadow = true;
          tGroup.add(crown);
          group.add(tGroup);
        }
      } else {
        // 2x2 cluster of detailed textured skyscrapers per block
        const subOffsets: [number, number][] = [
          [-innerSize * 0.27, -innerSize * 0.27],
          [innerSize * 0.27, -innerSize * 0.27],
          [-innerSize * 0.27, innerSize * 0.27],
          [innerSize * 0.27, innerSize * 0.27],
        ];
        subOffsets.forEach(([ox, oz], idx) => {
          const localSeed = seed + idx * 13;
          const bw = innerSize * (0.42 + (localSeed % 3) * 0.03);
          const bd = innerSize * (0.42 + ((localSeed + 1) % 3) * 0.03);
          const bh = 16 + ((localSeed * 11) % 42);

          const mat = themedBuildingMats[(localSeed + idx) % themedBuildingMats.length];
          const bMesh = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), mat);
          bMesh.position.set(centerX + ox, bh / 2 + 0.3, centerZ + oz);
          bMesh.castShadow = true;
          bMesh.receiveShadow = true;
          group.add(bMesh);

          // Rooftop parapet trim
          const cap = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.45, 0.7, bd + 0.45), roofCapMat);
          cap.position.set(centerX + ox, bh + 0.6, centerZ + oz);
          group.add(cap);

          // Accent rooftop spire or crown band on taller towers
          if (bh > 36) {
            const band = new THREE.Mesh(new THREE.BoxGeometry(bw + 0.6, 0.9, bd + 0.6), accentMat);
            band.position.set(centerX + ox, bh - 1.2, centerZ + oz);
            group.add(band);

            const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.35, 9, 8), poleMat);
            spire.position.set(centerX + ox, bh + 5.2, centerZ + oz);
            group.add(spire);
          }
        });
      }

      // Corner streetlamps framing every road
      const lampOffsets: [number, number][] = [
        [-blockFootprint / 2 + 1.1, -blockFootprint / 2 + 1.1],
        [blockFootprint / 2 - 1.1, -blockFootprint / 2 + 1.1],
        [-blockFootprint / 2 + 1.1, blockFootprint / 2 - 1.1],
        [blockFootprint / 2 - 1.1, blockFootprint / 2 - 1.1],
      ];
      lampOffsets.forEach(([lx, lz]) => {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 6.2, 8), poleMat);
        pole.position.set(centerX + lx, 3.1, centerZ + lz);
        group.add(pole);

        const bulbMat = new THREE.MeshStandardMaterial({
          color: 0xfff5cc,
          emissive: 0xffd166,
          emissiveIntensity: 0.4,
        });
        lampBulbs.push(bulbMat);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 10), bulbMat);
        bulb.position.set(centerX + lx, 6.3, centerZ + lz);
        group.add(bulb);
      });
    }
  }

  return {
    group,
    colliders,
    windowMaterials,
    lampBulbs,
    worldHalfSize,
    roadWidth,
    blockSpacing,
  };
}
