import type { WeatherMode } from '../three/weather3D';
import type { GraphicsQuality } from '../three/graphicsQuality';

export type PhysicsMode = 'arcade' | 'drift' | 'realistic';
export type TimeOfDay = 'day' | 'sunset' | 'night';
export type CameraView = 'chase' | 'close' | 'hood' | 'roof' | 'cinematic';

export interface GameSettings {
  graphicsQuality: GraphicsQuality;
  physicsMode: PhysicsMode;
  tireGrip: number;
  steerSensitivity: number;
  cameraDistance: number;
  cameraView: CameraView;
  cameraShake: boolean;
  showMinimap: boolean;
  showSpeedometer: boolean;
  timeOfDay: TimeOfDay;
  weather: WeatherMode;
  trafficDensity: number; // 0 .. 1
  damageEnabled: boolean;
  fuelEnabled: boolean;
  audioEnabled: boolean;
  audioVolume: number;
  headlightsOn: boolean;
  manualTransmission: boolean;
  absEnabled: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  graphicsQuality: 'high',
  physicsMode: 'arcade',
  tireGrip: 1.0,
  steerSensitivity: 1.0,
  cameraDistance: 9.8,
  cameraView: 'chase',
  cameraShake: true,
  showMinimap: true,
  showSpeedometer: true,
  timeOfDay: 'sunset',
  weather: 'clear',
  trafficDensity: 0.7,
  damageEnabled: true,
  fuelEnabled: true,
  audioEnabled: false,
  audioVolume: 0.75,
  headlightsOn: true,
  manualTransmission: false,
  absEnabled: true,
};

export interface PlayerProfile {
  name: string;
  xp: number;
  credits: number;
  totalDistanceKm: number;
  bestSpeedKmh: number;
  unlockedAchievements: string[];
}

export const ACHIEVEMENTS = [
  { id: 'first_km', title: 'First Kilometer', desc: 'Drive 1.0 km on city roads', xp: 150, credits: 500 },
  { id: 'speed_200', title: 'Speed Demon', desc: 'Reach 200 km/h', xp: 250, credits: 1000 },
  { id: 'drifter', title: 'Apex Drifter', desc: 'Hit a 30°+ drift angle', xp: 200, credits: 800 },
  { id: 'nitro_burn', title: 'Nitro Boost', desc: 'Fire the Nitro boost', xp: 100, credits: 400 },
  { id: 'night_rider', title: 'Night Rider', desc: 'Drive during Night mode', xp: 120, credits: 500 },
] as const;

const SAVE_KEY = 'drives_road_save_v1';

export const DEFAULT_PROFILE: PlayerProfile = {
  name: 'Driver',
  xp: 0,
  credits: 2500,
  totalDistanceKm: 0,
  bestSpeedKmh: 0,
  unlockedAchievements: [],
};

export function loadSavedState(): { profile: PlayerProfile; settings: GameSettings } {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return { profile: DEFAULT_PROFILE, settings: DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<{ profile: PlayerProfile; settings: GameSettings }>;
    return {
      profile: { ...DEFAULT_PROFILE, ...(parsed.profile ?? {}) },
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
    };
  } catch {
    return { profile: DEFAULT_PROFILE, settings: DEFAULT_SETTINGS };
  }
}

export function saveGameState(profile: PlayerProfile, settings: GameSettings): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ profile, settings }));
  } catch {
    // Ignore storage quota errors
  }
}
