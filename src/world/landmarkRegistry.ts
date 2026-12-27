export type LandmarkSourceType =
  | 'original'
  | 'open_licensed'
  | 'public_domain'
  | 'photorealistic_3d_tiles_layer';

export interface LandmarkAssetRecord {
  id: string;
  osmId?: number;
  name: string;
  lat: number;
  lng: number;
  yawDeg: number;
  scale: number;
  boundingRadiusM: number;
  source: LandmarkSourceType;
  license: string;
  attribution: string;
  /** Preferred glTF/GLB asset URLs by LOD (only for independently licensed assets) */
  lodUrls?: {
    lod0?: string;
    lod1?: string;
    lod2?: string;
  };
  /** True only for separately licensed visualization layers (never converted to physics/game assets) */
  visualizationOnly?: boolean;
}

export interface LandmarkValidationResult {
  valid: boolean;
  errors: string[];
}

export function validateLandmarkRecord(record: LandmarkAssetRecord): LandmarkValidationResult {
  const errors: string[] = [];
  if (!record.id || record.id.trim().length === 0) errors.push('Missing landmark id');
  if (!record.name || record.name.trim().length === 0) errors.push('Missing landmark name');
  if (!Number.isFinite(record.lat) || record.lat < -90 || record.lat > 90) errors.push('Invalid latitude');
  if (!Number.isFinite(record.lng) || record.lng < -180 || record.lng > 180) errors.push('Invalid longitude');
  if (!record.license || record.license.trim().length === 0) errors.push('Missing license metadata');
  if (!record.attribution || record.attribution.trim().length === 0) errors.push('Missing attribution metadata');
  if (record.source === 'photorealistic_3d_tiles_layer' && !record.visualizationOnly) {
    errors.push('Photorealistic 3D Tiles layers must be flagged visualizationOnly=true');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Curated landmark metadata registry (geometry assets are only registered once
 * independently licensed glTF/GLB files are added to public/models/landmarks/).
 */
export const LANDMARK_REGISTRY: LandmarkAssetRecord[] = [];
