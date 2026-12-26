import * as THREE from 'three';

export interface TrafficCar {
  group: THREE.Group;
  axis: 'x' | 'z';
  lanePos: number;
  coord: number;
  dir: 1 | -1;
  speed: number;
}

export interface TrafficSystem {
  group: THREE.Group;
  cars: TrafficCar[];
  update: (dt: number, playerX: number, playerZ: number, worldHalfSize: number, density: number) => TrafficCar | null;
}

const TRAFFIC_COLORS = [0xe2e8f0, 0x3b82f6, 0xef4444, 0x10b981, 0xf59e0b, 0x64748b, 0xf43f5e, 0x8b5cf6];

function makeTrafficMesh(colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: colorHex, metalness: 0.45, roughness: 0.35 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.15, metalness: 0.8 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.9 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff8dc });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.72, 4.1), bodyMat);
  body.position.y = 0.62;
  body.castShadow = true;
  g.add(body);

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.62, 2.15), glassMat);
  cabin.position.set(0, 1.22, -0.1);
  cabin.castShadow = true;
  g.add(cabin);

  for (const sx of [-0.9, 0.9]) {
    for (const sz of [-1.25, 1.25]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.24, 12), tireMat);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(sx, 0.32, sz);
      g.add(wheel);
    }
  }

  // Headlights (+Z front) & Taillights (-Z rear)
  for (const sx of [-0.62, 0.62]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.08), headMat);
    hl.position.set(sx, 0.68, 2.06);
    g.add(hl);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.08), tailMat);
    tl.position.set(sx, 0.7, -2.06);
    g.add(tl);
  }

  return g;
}

export function createTrafficSystem(blockSpacing: number, worldHalfSize: number): TrafficSystem {
  const group = new THREE.Group();
  const cars: TrafficCar[] = [];

  const lanes = [-1, 0, 1].map(i => i * blockSpacing);
  const count = 12;

  for (let i = 0; i < count; i++) {
    const axis: 'x' | 'z' = i % 2 === 0 ? 'z' : 'x';
    const dir: 1 | -1 = i % 4 < 2 ? 1 : -1;
    const roadCenter = lanes[i % lanes.length];
    const laneOffset = dir === 1 ? 4.4 : -4.4;
    const lanePos = roadCenter + laneOffset;
    const coord = -worldHalfSize + ((i * 41) % (worldHalfSize * 1.8));
    const speed = 10 + (i % 5) * 2.4;

    const mesh = makeTrafficMesh(TRAFFIC_COLORS[i % TRAFFIC_COLORS.length]);
    group.add(mesh);

    cars.push({ group: mesh, axis, lanePos, coord, dir, speed });
  }

  const update: TrafficSystem['update'] = (dt, playerX, playerZ, halfSize, density) => {
    const activeCount = Math.round(cars.length * Math.max(0, Math.min(1, density)));
    let hitCar: TrafficCar | null = null;

    cars.forEach((car, idx) => {
      const active = idx < activeCount;
      car.group.visible = active;
      if (!active) return;

      // Measure distance to player for basic awareness braking
      const cx = car.axis === 'x' ? car.coord : car.lanePos;
      const cz = car.axis === 'z' ? car.coord : car.lanePos;
      const distPlayer = Math.hypot(cx - playerX, cz - playerZ);

      const moveFactor = distPlayer < 9.5 && distPlayer > 3.8 ? 0.25 : 1.0;
      car.coord += car.dir * car.speed * moveFactor * dt;

      if (car.coord > halfSize) car.coord = -halfSize;
      if (car.coord < -halfSize) car.coord = halfSize;

      if (car.axis === 'z') {
        car.group.position.set(car.lanePos, 0.05, car.coord);
        car.group.rotation.y = car.dir === 1 ? 0 : Math.PI;
      } else {
        car.group.position.set(car.coord, 0.05, car.lanePos);
        car.group.rotation.y = car.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      }

      if (distPlayer < 3.4) {
        hitCar = car;
      }
    });

    return hitCar;
  };

  return { group, cars, update };
}
