export type PhysicsMode = 'arcade' | 'drift' | 'realistic';
export type TimeOfDay = 'day' | 'sunset' | 'night';

export interface GameSettings {
  physicsMode: PhysicsMode;
  tireGrip: number; // 0.4 .. 1.6 multiplier
  steerSensitivity: number; // 0.6 .. 1.5 multiplier
  cameraDistance: number; // 6.5 .. 16
  cameraShake: boolean;
  showMinimap: boolean;
  showSpeedometer: boolean;
  timeOfDay: TimeOfDay;
}

export const DEFAULT_SETTINGS: GameSettings = {
  physicsMode: 'arcade',
  tireGrip: 1.0,
  steerSensitivity: 1.0,
  cameraDistance: 9.8,
  cameraShake: true,
  showMinimap: true,
  showSpeedometer: true,
  timeOfDay: 'sunset',
};
