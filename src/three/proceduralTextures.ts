import * as THREE from 'three';

function hash2D(x: number, y: number, seed: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

export interface RoadPbrTextures {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export interface TerrainPbrTextures {
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface BuildingPbrTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export function createRoadPbrTextures(
  kind: 'major' | 'minor' | 'dirt',
  anisotropy = 8
): RoadPbrTextures {
  const size = 256;
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const actx = albedo.getContext('2d')!;

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rctx = rough.getContext('2d')!;

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bctx = bump.getContext('2d')!;

  if (kind === 'dirt') {
    actx.fillStyle = '#7e6344';
    actx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#e5e5e5';
    rctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    // Subtle wheel ruts + gravel pebbles
    for (const rutX of [74, 182]) {
      const grad = actx.createLinearGradient(rutX - 24, 0, rutX + 24, 0);
      grad.addColorStop(0, 'rgba(65, 48, 30, 0)');
      grad.addColorStop(0.5, 'rgba(58, 42, 26, 0.35)');
      grad.addColorStop(1, 'rgba(65, 48, 30, 0)');
      actx.fillStyle = grad;
      actx.fillRect(rutX - 24, 0, 48, size);
    }

    for (let i = 0; i < 4200; i++) {
      const x = Math.floor(hash2D(i, 1, 13) * size);
      const y = Math.floor(hash2D(i, 2, 13) * size);
      const v = hash2D(i, 3, 13);
      const lum = Math.floor(90 + v * 70);
      actx.fillStyle = `rgba(${lum + 22}, ${lum}, ${Math.max(0, lum - 26)}, 0.42)`;
      actx.fillRect(x, y, 2, 2);
      const bv = Math.floor(80 + v * 105);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }
  } else {
    // Rich dark asphalt base with fine aggregate grain
    actx.fillStyle = kind === 'major' ? '#252a32' : '#2f353e';
    actx.fillRect(0, 0, size, size);
    rctx.fillStyle = '#d4d4d4';
    rctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#7f7f7f';
    bctx.fillRect(0, 0, size, size);

    // Subtle shoulder band along outer edges
    actx.fillStyle = 'rgba(130, 126, 114, 0.22)';
    actx.fillRect(0, 0, 12, size);
    actx.fillRect(size - 12, 0, 12, size);

    // Subtle longitudinal tire-wear polish strips (smoother roughness = darker)
    const trackXs = kind === 'major' ? [56, 92, 164, 200] : [76, 180];
    for (const tx of trackXs) {
      const wg = actx.createLinearGradient(tx - 16, 0, tx + 16, 0);
      wg.addColorStop(0, 'rgba(0,0,0,0)');
      wg.addColorStop(0.5, 'rgba(12,15,20,0.34)');
      wg.addColorStop(1, 'rgba(0,0,0,0)');
      actx.fillStyle = wg;
      actx.fillRect(tx - 16, 0, 32, size);

      const rg = rctx.createLinearGradient(tx - 16, 0, tx + 16, 0);
      rg.addColorStop(0, 'rgba(140,140,140,0)');
      rg.addColorStop(0.5, 'rgba(85,85,85,0.65)');
      rg.addColorStop(1, 'rgba(140,140,140,0)');
      rctx.fillStyle = rg;
      rctx.fillRect(tx - 16, 0, 32, size);
    }

    // Aggregate micro-noise
    for (let i = 0; i < 6500; i++) {
      const x = Math.floor(hash2D(i, 1, 7) * size);
      const y = Math.floor(hash2D(i, 2, 7) * size);
      const v = hash2D(i, 3, 7);
      const bright = Math.floor(24 + v * 52);
      actx.fillStyle = `rgba(${bright}, ${bright + 2}, ${bright + 5}, 0.28)`;
      actx.fillRect(x, y, 2, 2);
      const bv = Math.floor(90 + v * 90);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 2, 2);
    }

    // Crisp outer edge lines
    actx.fillStyle = 'rgba(235, 240, 245, 0.78)';
    actx.fillRect(14, 0, 5, size);
    actx.fillRect(size - 19, 0, 5, size);
    rctx.fillStyle = '#909090';
    rctx.fillRect(14, 0, 5, size);
    rctx.fillRect(size - 19, 0, 5, size);

    if (kind === 'major') {
      // Double-amber dashed center line
      actx.fillStyle = 'rgba(245, 194, 42, 0.9)';
      actx.fillRect(size / 2 - 6, 22, 4, 92);
      actx.fillRect(size / 2 + 2, 22, 4, 92);
      actx.fillRect(size / 2 - 6, 150, 4, 92);
      actx.fillRect(size / 2 + 2, 150, 4, 92);
    } else {
      // Subtle dashed lane divider
      actx.fillStyle = 'rgba(226, 232, 240, 0.42)';
      actx.fillRect(size / 2 - 2, 36, 4, 68);
      actx.fillRect(size / 2 - 2, 164, 4, 68);
    }
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = anisotropy;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configure(albedo, true),
    roughnessMap: configure(rough, false),
    bumpMap: configure(bump, false),
  };
}

export function createTerrainPbrTextures(anisotropy = 8): TerrainPbrTextures {
  const size = 256;
  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rctx = rough.getContext('2d')!;
  rctx.fillStyle = '#dcdcdc';
  rctx.fillRect(0, 0, size, size);

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bctx = bump.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6000; i++) {
    const x = Math.floor(hash2D(i, 1, 29) * size);
    const y = Math.floor(hash2D(i, 2, 29) * size);
    const v = hash2D(i, 3, 29);
    const r = 1 + (i % 3);
    const bv = Math.floor(70 + v * 120);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, r, r);
    const rv = Math.floor(190 + v * 60);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, r, r);
  }

  const configure = (canvas: HTMLCanvasElement) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(32, 32);
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    bumpMap: configure(bump),
    roughnessMap: configure(rough),
  };
}

export function createBuildingFacadeTextures(
  baseHex: string,
  trimHex: string,
  seed: number,
  anisotropy = 8
): BuildingPbrTextures {
  const w = 128;
  const h = 256;

  const albedo = document.createElement('canvas');
  albedo.width = w;
  albedo.height = h;
  const actx = albedo.getContext('2d')!;
  actx.fillStyle = baseHex;
  actx.fillRect(0, 0, w, h);

  const emissive = document.createElement('canvas');
  emissive.width = w;
  emissive.height = h;
  const ectx = emissive.getContext('2d')!;
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  const bump = document.createElement('canvas');
  bump.width = w;
  bump.height = h;
  const bctx = bump.getContext('2d')!;
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, w, h);

  // Subtle vertical plaster / panel weathering
  for (let i = 0; i < 600; i++) {
    const px = Math.floor(hash2D(i, 1, seed) * w);
    const py = Math.floor(hash2D(i, 2, seed) * h);
    actx.fillStyle = hash2D(i, 3, seed) > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    actx.fillRect(px, py, 3, 12);
  }

  // Horizontal cornice bands
  const cols = 4;
  const rows = 8;
  const cellW = w / cols;
  const cellH = h / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * cellH;
    actx.fillStyle = trimHex;
    actx.fillRect(0, y0, w, 3);
    bctx.fillStyle = '#e5e5e5';
    bctx.fillRect(0, y0, w, 3);

    for (let c = 0; c < cols; c++) {
      const x0 = c * cellW;
      const litRoll = hash2D(c, r, seed + 17);
      const winW = cellW - 10;
      const winH = cellH - 12;
      const wx = x0 + 5;
      const wy = y0 + 7;

      // Window frame recess
      actx.fillStyle = '#1f2937';
      actx.fillRect(wx - 1, wy - 1, winW + 2, winH + 2);
      bctx.fillStyle = '#404040';
      bctx.fillRect(wx, wy, winW, winH);

      // Glass gradient reflection
      const g = actx.createLinearGradient(wx, wy, wx + winW, wy + winH);
      g.addColorStop(0, '#4f6d8c');
      g.addColorStop(0.45, '#2b3f57');
      g.addColorStop(1, '#182436');
      actx.fillStyle = g;
      actx.fillRect(wx, wy, winW, winH);

      // Select realistic interior lit windows at sunset/night
      if (litRoll > 0.56) {
        const warm = litRoll > 0.8 ? '#ffe2a3' : '#ffd285';
        ectx.fillStyle = warm;
        ectx.fillRect(wx + 1, wy + 1, winW - 2, winH - 2);
      }
    }
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(0.08, 0.08);
    tex.anisotropy = anisotropy;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  return {
    map: configure(albedo, true),
    emissiveMap: configure(emissive, true),
    bumpMap: configure(bump, false),
  };
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export interface HardSurfacePbrSet {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

export function createBrushedMetalPbrTextures(anisotropy = 8): HardSurfacePbrSet {
  const size = 256;
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const actx = albedo.getContext('2d')!;
  actx.fillStyle = '#9ea6b0';
  actx.fillRect(0, 0, size, size);

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rctx = rough.getContext('2d')!;
  rctx.fillStyle = '#5e5e5e';
  rctx.fillRect(0, 0, size, size);

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bctx = bump.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  // Anisotropic brushed metal grain streaks + subtle panel seam
  for (let y = 0; y < size; y++) {
    const v = hash2D(y, 3, 53);
    const bright = Math.floor(142 + v * 36);
    actx.fillStyle = `rgba(${bright}, ${bright + 4}, ${bright + 8}, 0.36)`;
    actx.fillRect(0, y, size, 1);

    const rv = Math.floor(70 + v * 60);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(0, y, size, 1);

    const bv = Math.floor(110 + v * 36);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(0, y, size, 1);
  }

  // Subtle riveted panel seam
  actx.fillStyle = 'rgba(40, 46, 54, 0.45)';
  actx.fillRect(0, 127, size, 2);
  bctx.fillStyle = '#383838';
  bctx.fillRect(0, 127, size, 2);

  const make = (c: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: make(albedo, true), roughnessMap: make(rough, false), bumpMap: make(bump, false) };
}

export function createConcretePbrTextures(anisotropy = 8): HardSurfacePbrSet {
  const size = 256;
  const albedo = document.createElement('canvas');
  albedo.width = size;
  albedo.height = size;
  const actx = albedo.getContext('2d')!;
  actx.fillStyle = '#8b8f94';
  actx.fillRect(0, 0, size, size);

  const rough = document.createElement('canvas');
  rough.width = size;
  rough.height = size;
  const rctx = rough.getContext('2d')!;
  rctx.fillStyle = '#dadada';
  rctx.fillRect(0, 0, size, size);

  const bump = document.createElement('canvas');
  bump.width = size;
  bump.height = size;
  const bctx = bump.getContext('2d')!;
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 4800; i++) {
    const x = Math.floor(hash2D(i, 1, 89) * size);
    const y = Math.floor(hash2D(i, 2, 89) * size);
    const v = hash2D(i, 3, 89);
    const lum = Math.floor(110 + v * 58);
    actx.fillStyle = `rgba(${lum}, ${lum + 2}, ${lum + 3}, 0.28)`;
    actx.fillRect(x, y, 3, 3);
    const bv = Math.floor(82 + v * 92);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 3, 3);
    const rv = Math.floor(195 + v * 55);
    rctx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rctx.fillRect(x, y, 3, 3);
  }

  // Formwork expansion joints
  actx.fillStyle = 'rgba(55, 58, 62, 0.35)';
  actx.fillRect(0, 63, size, 2);
  actx.fillRect(0, 191, size, 2);
  bctx.fillStyle = '#404040';
  bctx.fillRect(0, 63, size, 2);
  bctx.fillRect(0, 191, size, 2);

  const make = (c: HTMLCanvasElement, isColor: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: make(albedo, true), roughnessMap: make(rough, false), bumpMap: make(bump, false) };
}
