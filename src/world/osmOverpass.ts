import { boundingBoxForRadius, type LatLng } from './geo';

export interface OsmRoad {
  id: number;
  name: string;
  highway: string;
  surface: string;
  lanes: number;
  widthM: number;
  oneway: boolean;
  isBridge: boolean;
  isTunnel: boolean;
  layer: number;
  coords: LatLng[];
}

export interface OsmBuilding {
  id: number;
  heightM: number;
  heightSource: 'explicit' | 'levels' | 'estimated';
  minHeightM: number;
  roofShape: string;
  roofHeightM: number;
  material?: string;
  colour?: string;
  coords: LatLng[];
}

export interface OsmArea {
  id: number;
  kind: 'water' | 'park';
  coords: LatLng[];
}

export interface OsmWorldData {
  origin: LatLng;
  radiusM: number;
  roads: OsmRoad[];
  buildings: OsmBuilding[];
  areas: OsmArea[];
}

const OVERPASS_ENDPOINTS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

const memoryCache = new Map<string, OsmWorldData>();

function cacheKey(origin: LatLng, radiusM: number): string {
  return `osm_v1_${origin.lat.toFixed(3)}_${origin.lng.toFixed(3)}_${radiusM}`;
}

export function roadWidthForHighway(highway: string, tags: Record<string, string>): number {
  const explicitWidth = parseFloat(tags.width || '');
  if (Number.isFinite(explicitWidth) && explicitWidth >= 2.5 && explicitWidth <= 35) {
    return explicitWidth;
  }
  const lanes = parseInt(tags.lanes || '', 10);
  if (Number.isFinite(lanes) && lanes >= 1 && lanes <= 8) {
    return lanes * 3.3 + 1.0;
  }
  switch (highway) {
    case 'motorway':
    case 'trunk':
      return 13.0;
    case 'primary':
      return 10.5;
    case 'secondary':
      return 8.8;
    case 'tertiary':
      return 7.4;
    case 'residential':
    case 'unclassified':
      return 6.0;
    case 'service':
    case 'living_street':
      return 4.6;
    case 'track':
    case 'path':
      return 3.4;
    default:
      return 5.8;
  }
}

interface OverpassElement {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

/**
 * Fetch real OpenStreetMap roads, building footprints, parks, and water bodies
 * around the user's chosen geographic coordinates.
 */
export async function fetchOsmWorldData(origin: LatLng, radiusM = 400): Promise<OsmWorldData> {
  const key = cacheKey(origin, radiusM);
  const mem = memoryCache.get(key);
  if (mem) return mem;

  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as OsmWorldData;
      memoryCache.set(key, parsed);
      return parsed;
    }
  } catch {
    // ignore storage errors
  }

  const bb = boundingBoxForRadius(origin, radiusM);
  const bbox = `${bb.south.toFixed(5)},${bb.west.toFixed(5)},${bb.north.toFixed(5)},${bb.east.toFixed(5)}`;

  const query = `[out:json][timeout:18];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|residential|unclassified|service|living_street|track)$"](${bbox});way["building"](${bbox});way["natural"="water"](${bbox});way["leisure"="park"](${bbox});way["natural"="wood"](${bbox});way["landuse"="forest"](${bbox}););out geom;`;

  let lastErr: Error | null = null;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 16000);
    try {
      const url = `${endpoint}?data=${encodeURIComponent(query)}`;
      const resp = await fetch(url, {
        method: 'GET',
        signal: ctrl.signal,
      });
      window.clearTimeout(timer);
      if (!resp.ok) {
        throw new Error(`Overpass HTTP ${resp.status}`);
      }
      const json = (await resp.json()) as { elements?: OverpassElement[] };
      const elements = json.elements ?? [];

      const roads: OsmRoad[] = [];
      const buildings: OsmBuilding[] = [];
      const areas: OsmArea[] = [];

      for (const el of elements) {
        if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
        const tags = el.tags ?? {};
        const coords: LatLng[] = el.geometry.map(g => ({ lat: g.lat, lng: g.lon }));

        if (tags.highway) {
          roads.push({
            id: el.id,
            name: tags.name || tags.ref || tags.highway,
            highway: tags.highway,
            surface: tags.surface || 'asphalt',
            lanes: parseInt(tags.lanes || '2', 10) || 2,
            widthM: roadWidthForHighway(tags.highway, tags),
            oneway: tags.oneway === 'yes',
            isBridge: tags.bridge === 'yes' || tags.bridge === 'viaduct',
            isTunnel: tags.tunnel === 'yes',
            layer: parseInt(tags.layer || '0', 10) || 0,
            coords,
          });
        } else if (tags.building && coords.length >= 3) {
          const explicitH = parseFloat(tags.height || '');
          const levels = parseInt(tags['building:levels'] || '', 10);
          let heightM = 9 + (el.id % 4) * 3.5;
          let heightSource: OsmBuilding['heightSource'] = 'estimated';
          if (Number.isFinite(explicitH) && explicitH > 2 && explicitH < 320) {
            heightM = explicitH;
            heightSource = 'explicit';
          } else if (Number.isFinite(levels) && levels >= 1 && levels <= 120) {
            heightM = levels * 3.4;
            heightSource = 'levels';
          }
          const minHeightRaw = parseFloat(tags.min_height || '');
          const roofHeightRaw = parseFloat(tags['roof:height'] || '');
          buildings.push({
            id: el.id,
            heightM,
            heightSource,
            minHeightM: Number.isFinite(minHeightRaw) && minHeightRaw >= 0 ? minHeightRaw : 0,
            roofShape: tags['roof:shape'] || 'flat',
            roofHeightM: Number.isFinite(roofHeightRaw) && roofHeightRaw > 0 ? Math.min(18, roofHeightRaw) : 0,
            material: tags['building:material'],
            colour: tags['building:colour'],
            coords,
          });
        } else if (coords.length >= 3) {
          if (tags.natural === 'water') {
            areas.push({ id: el.id, kind: 'water', coords });
          } else if (tags.leisure === 'park' || tags.natural === 'wood' || tags.landuse === 'forest') {
            areas.push({ id: el.id, kind: 'park', coords });
          }
        }
      }

      const result: OsmWorldData = { origin, radiusM, roads, buildings, areas };
      memoryCache.set(key, result);
      try {
        localStorage.setItem(key, JSON.stringify(result));
      } catch {
        // ignore quota limits
      }
      return result;
    } catch (err) {
      window.clearTimeout(timer);
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastErr ?? new Error('Failed to load OpenStreetMap data from Overpass API.');
}
