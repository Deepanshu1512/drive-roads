import { latLngToLocal, latLngToTile, tileToBounds, type LatLng } from './geo';

export interface ElevationGrid {
  origin: LatLng;
  baseElevationM: number;
  halfSizeM: number;
  resolution: number;
  /** Row-major elevation relative to baseElevationM, length = resolution * resolution */
  heights: Float32Array;
  sample: (x: number, z: number) => number;
}

const tileCache = new Map<string, ImageData>();

async function fetchTerrariumTile(z: number, x: number, y: number): Promise<ImageData | null> {
  const key = `${z}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) return cached;

  const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
  return new Promise(resolve => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, img.width, img.height);
      tileCache.set(key, data);
      resolve(data);
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function decodeTerrariumPixel(data: ImageData, px: number, py: number): number {
  const cx = Math.max(0, Math.min(data.width - 1, Math.floor(px)));
  const cy = Math.max(0, Math.min(data.height - 1, Math.floor(py)));
  const i = (cy * data.width + cx) * 4;
  const r = data.data[i];
  const g = data.data[i + 1];
  const b = data.data[i + 2];
  return r * 256 + g + b / 256 - 32768;
}

/**
 * Fetch real-world elevation heightfield around origin using AWS Terrarium DEM tiles.
 * Free public dataset, no API key required.
 */
export async function loadElevationGrid(
  origin: LatLng,
  halfSizeM = 650,
  resolution = 64
): Promise<ElevationGrid> {
  const zoom = 14;
  const centerTile = latLngToTile(origin.lat, origin.lng, zoom);
  const tiles = new Map<string, ImageData>();

  // Load 3x3 tile neighborhood so edges around origin are seamless
  const loads: Promise<void>[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const tx = centerTile.x + dx;
      const ty = centerTile.y + dy;
      loads.push(
        fetchTerrariumTile(zoom, tx, ty).then(img => {
          if (img) tiles.set(`${tx}/${ty}`, img);
        })
      );
    }
  }
  await Promise.all(loads);

  const sampleAbsolute = (x: number, z: number): number => {
    const lat = origin.lat - z / 111319.49079327357;
    const lng = origin.lng + x / (111319.49079327357 * Math.max(0.01, Math.cos((origin.lat * Math.PI) / 180)));
    const t = latLngToTile(lat, lng, zoom);
    const img = tiles.get(`${t.x}/${t.y}`);
    if (!img) return 0;
    const bounds = tileToBounds(t.x, t.y, zoom);
    const u = (lng - bounds.west) / Math.max(bounds.east - bounds.west, 1e-9);
    const v = (bounds.north - lat) / Math.max(bounds.north - bounds.south, 1e-9);
    return decodeTerrariumPixel(img, u * (img.width - 1), v * (img.height - 1));
  };

  const baseElevationM = sampleAbsolute(0, 0);
  const heights = new Float32Array(resolution * resolution);

  for (let r = 0; r < resolution; r++) {
    const tz = -halfSizeM + (r / (resolution - 1)) * (halfSizeM * 2);
    for (let c = 0; c < resolution; c++) {
      const tx = -halfSizeM + (c / (resolution - 1)) * (halfSizeM * 2);
      const raw = sampleAbsolute(tx, tz) - baseElevationM;
      // Clamp extreme coastal artifacts while preserving real hills/slopes
      heights[r * resolution + c] = Math.max(-45, Math.min(220, raw));
    }
  }

  // Bilinear height sampler in local Three.js (x, z) meters
  const sample = (x: number, z: number): number => {
    const u = ((x + halfSizeM) / (halfSizeM * 2)) * (resolution - 1);
    const v = ((z + halfSizeM) / (halfSizeM * 2)) * (resolution - 1);
    const c0 = Math.max(0, Math.min(resolution - 2, Math.floor(u)));
    const r0 = Math.max(0, Math.min(resolution - 2, Math.floor(v)));
    const fx = Math.max(0, Math.min(1, u - c0));
    const fz = Math.max(0, Math.min(1, v - r0));

    const h00 = heights[r0 * resolution + c0];
    const h10 = heights[r0 * resolution + c0 + 1];
    const h01 = heights[(r0 + 1) * resolution + c0];
    const h11 = heights[(r0 + 1) * resolution + c0 + 1];

    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    return h0 + (h1 - h0) * fz;
  };

  // Sanity check reference helper
  void latLngToLocal;

  return {
    origin,
    baseElevationM,
    halfSizeM,
    resolution,
    heights,
    sample,
  };
}
