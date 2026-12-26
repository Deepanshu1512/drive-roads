export type GraphicsQuality = 'low' | 'medium' | 'high' | 'ultra';

export interface GraphicsProfile {
  id: GraphicsQuality;
  label: string;
  pixelRatioCap: number;
  shadowsEnabled: boolean;
  shadowMapSize: 512 | 1024 | 2048 | 4096;
  anisotropy: number;
  cloudsEnabled: boolean;
  vegetationScale: number;
  envIntensityMultiplier: number;
  fogDensityScale: number;
  cameraFar: number;
}

export const GRAPHICS_PROFILES: Record<GraphicsQuality, GraphicsProfile> = {
  low: {
    id: 'low',
    label: 'LOW',
    pixelRatioCap: 1.0,
    shadowsEnabled: false,
    shadowMapSize: 512,
    anisotropy: 1,
    cloudsEnabled: false,
    vegetationScale: 0.4,
    envIntensityMultiplier: 0.65,
    fogDensityScale: 0.85,
    cameraFar: 1300,
  },
  medium: {
    id: 'medium',
    label: 'MED',
    pixelRatioCap: 1.5,
    shadowsEnabled: true,
    shadowMapSize: 1024,
    anisotropy: 4,
    cloudsEnabled: true,
    vegetationScale: 0.75,
    envIntensityMultiplier: 0.9,
    fogDensityScale: 1.0,
    cameraFar: 1800,
  },
  high: {
    id: 'high',
    label: 'HIGH',
    pixelRatioCap: 2.0,
    shadowsEnabled: true,
    shadowMapSize: 2048,
    anisotropy: 8,
    cloudsEnabled: true,
    vegetationScale: 1.0,
    envIntensityMultiplier: 1.1,
    fogDensityScale: 1.08,
    cameraFar: 2200,
  },
  ultra: {
    id: 'ultra',
    label: 'ULTRA',
    pixelRatioCap: 2.5,
    shadowsEnabled: true,
    shadowMapSize: 4096,
    anisotropy: 16,
    cloudsEnabled: true,
    vegetationScale: 1.45,
    envIntensityMultiplier: 1.3,
    fogDensityScale: 1.18,
    cameraFar: 2600,
  },
};
