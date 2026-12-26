export interface LatLng {
  lat: number;
  lng: number;
}

export const METERS_PER_DEG_LAT = 111319.49079327357;

export function metersPerDegLon(latDeg: number): number {
  return METERS_PER_DEG_LAT * Math.max(0.01, Math.cos((latDeg * Math.PI) / 180));
}

/**
 * Convert WGS84 (lat, lng) to local Three.js horizontal meters relative to origin.
 * Three.js: +X = East, -Z = North, +Z = South.
 */
export function latLngToLocal(origin: LatLng, point: LatLng): { x: number; z: number } {
  const x = (point.lng - origin.lng) * metersPerDegLon(origin.lat);
  const z = -(point.lat - origin.lat) * METERS_PER_DEG_LAT;
  return { x, z };
}

export function localToLatLng(origin: LatLng, x: number, z: number): LatLng {
  const lat = origin.lat - z / METERS_PER_DEG_LAT;
  const lng = origin.lng + x / metersPerDegLon(origin.lat);
  return { lat, lng };
}

/** Web-Mercator tile coordinates for AWS Terrarium / OSM tiles */
export function latLngToTile(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const n = Math.pow(2, zoom);
  const x = Math.floor(((lng + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x, y };
}

export function tileToBounds(x: number, y: number, zoom: number): {
  north: number;
  south: number;
  east: number;
  west: number;
} {
  const n = Math.pow(2, zoom);
  const west = (x / n) * 360 - 180;
  const east = ((x + 1) / n) * 360 - 180;
  const north = (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
  const south = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  return { north, south, east, west };
}

export function boundingBoxForRadius(origin: LatLng, radiusMeters: number): {
  south: number;
  west: number;
  north: number;
  east: number;
} {
  const dLat = radiusMeters / METERS_PER_DEG_LAT;
  const dLng = radiusMeters / metersPerDegLon(origin.lat);
  return {
    south: origin.lat - dLat,
    west: origin.lng - dLng,
    north: origin.lat + dLat,
    east: origin.lng + dLng,
  };
}
