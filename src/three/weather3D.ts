import * as THREE from 'three';

export type WeatherMode = 'clear' | 'rain' | 'fog' | 'snow';

export interface WeatherSystem {
  group: THREE.Group;
  update: (dt: number, carPos: THREE.Vector3, mode: WeatherMode) => void;
  gripMultiplier: (mode: WeatherMode) => number;
  fogMultiplier: (mode: WeatherMode) => number;
  dispose: () => void;
}

export function createWeatherSystem(): WeatherSystem {
  const group = new THREE.Group();
  const count = 900;
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 90;
    positions[i * 3 + 1] = Math.random() * 36;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 90;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));

  const mat = new THREE.PointsMaterial({
    color: 0xdbeafe,
    size: 0.38,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.visible = false;
  group.add(points);

  const update: WeatherSystem['update'] = (dt, carPos, mode) => {
    const active = mode === 'rain' || mode === 'snow';
    points.visible = active;
    if (!active) return;

    points.position.set(carPos.x, 0, carPos.z);

    if (mode === 'rain') {
      mat.color.setHex(0xbfdbfe);
      mat.size = 0.28;
      mat.opacity = 0.65;
    } else {
      mat.color.setHex(0xf8fafc);
      mat.size = 0.52;
      mat.opacity = 0.85;
    }

    const posArr = geo.attributes.position.array as Float32Array;
    const fallSpeed = mode === 'rain' ? 38 : 6.5;
    const drift = mode === 'rain' ? 4 : 1.6;

    for (let i = 0; i < count; i++) {
      const idx = i * 3;
      posArr[idx + 1] -= fallSpeed * dt;
      posArr[idx] += drift * dt * (i % 2 === 0 ? 1 : -0.4);

      if (posArr[idx + 1] < 0) {
        posArr[idx] = (Math.random() - 0.5) * 90;
        posArr[idx + 1] = 28 + Math.random() * 12;
        posArr[idx + 2] = (Math.random() - 0.5) * 90;
      }
    }
    geo.attributes.position.needsUpdate = true;
  };

  const gripMultiplier = (mode: WeatherMode) => {
    if (mode === 'rain') return 0.65;
    if (mode === 'snow') return 0.45;
    if (mode === 'fog') return 0.9;
    return 1.0;
  };

  const fogMultiplier = (mode: WeatherMode) => {
    if (mode === 'fog') return 0.42;
    if (mode === 'rain') return 0.68;
    if (mode === 'snow') return 0.56;
    return 1.0;
  };

  const dispose = () => {
    geo.dispose();
    mat.dispose();
  };

  return { group, update, gripMultiplier, fogMultiplier, dispose };
}
