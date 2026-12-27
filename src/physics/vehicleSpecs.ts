export type Drivetrain = 'FWD' | 'RWD' | 'AWD' | '4WD';
export type SurfaceType = 'asphalt' | 'wet' | 'gravel' | 'sand' | 'grass' | 'mud' | 'snow';

export interface TorquePoint {
  rpm: number;
  nm: number;
}

export interface VehiclePhysicsSpec {
  id: string;
  massKg: number;
  wheelbaseM: number;
  trackWidthM: number;
  cgHeightM: number;
  wheelRadiusM: number;
  dragCoeff: number;
  frontalAreaM2: number;
  downforceCoeff: number;
  rollingResistance: number;
  drivetrain: Drivetrain;
  drivetrainEfficiency: number;
  idleRpm: number;
  redlineRpm: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  gearRatios: number[]; // forward gears 1..N
  reverseRatio: number;
  finalDrive: number;
  shiftDurationS: number;
  torqueCurve: TorquePoint[];
  brakeMaxForceN: number;
  frontBrakeBias: number;
  wheelInertiaKgM2?: number;
  parkingBrakeTorqueNm?: number;
  engineBrakeNm?: number;
  tirePeakMu: number;
  corneringStiffness: number;
  suspensionStiffnessN: number;
  suspensionDamping: number;
  maxSteerAngleRad: number;
}

export const SURFACE_FRICTION: Record<SurfaceType, { mu: number; rolling: number; label: string }> = {
  asphalt: { mu: 1.0, rolling: 1.0, label: 'DRY ASPHALT' },
  wet: { mu: 0.68, rolling: 1.15, label: 'WET ASPHALT' },
  gravel: { mu: 0.62, rolling: 1.75, label: 'GRAVEL' },
  grass: { mu: 0.58, rolling: 2.3, label: 'PARK / GRASS' },
  sand: { mu: 0.48, rolling: 3.1, label: 'LOOSE SAND' },
  mud: { mu: 0.45, rolling: 3.4, label: 'MUD' },
  snow: { mu: 0.42, rolling: 1.85, label: 'PACKED SNOW' },
};

export const VEHICLE_PHYSICS_SPECS: Record<string, VehiclePhysicsSpec> = {
  ferrari: {
    id: 'ferrari',
    massKg: 1485,
    wheelbaseM: 2.65,
    trackWidthM: 1.67,
    cgHeightM: 0.44,
    wheelRadiusM: 0.34,
    dragCoeff: 0.33,
    frontalAreaM2: 1.92,
    downforceCoeff: 0.36,
    rollingResistance: 0.015,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.88,
    idleRpm: 1000,
    redlineRpm: 9000,
    shiftUpRpm: 8400,
    shiftDownRpm: 3800,
    gearRatios: [3.08, 2.19, 1.63, 1.29, 1.03, 0.84, 0.69],
    reverseRatio: -3.2,
    finalDrive: 5.14,
    shiftDurationS: 0.08,
    torqueCurve: [
      { rpm: 1000, nm: 320 },
      { rpm: 3000, nm: 430 },
      { rpm: 6000, nm: 540 },
      { rpm: 8000, nm: 505 },
      { rpm: 9000, nm: 450 },
    ],
    brakeMaxForceN: 19500,
    frontBrakeBias: 0.64,
    tirePeakMu: 1.18,
    corneringStiffness: 11.5,
    suspensionStiffnessN: 82000,
    suspensionDamping: 0.84,
    maxSteerAngleRad: 0.52,
  },
  concept: {
    id: 'concept',
    massKg: 1420,
    wheelbaseM: 2.7,
    trackWidthM: 1.72,
    cgHeightM: 0.41,
    wheelRadiusM: 0.35,
    dragCoeff: 0.28,
    frontalAreaM2: 1.88,
    downforceCoeff: 0.48,
    rollingResistance: 0.014,
    drivetrain: 'AWD',
    drivetrainEfficiency: 0.86,
    idleRpm: 950,
    redlineRpm: 8500,
    shiftUpRpm: 8000,
    shiftDownRpm: 3600,
    gearRatios: [3.2, 2.25, 1.68, 1.32, 1.06, 0.86, 0.72],
    reverseRatio: -3.1,
    finalDrive: 4.55,
    shiftDurationS: 0.06,
    torqueCurve: [
      { rpm: 950, nm: 460 },
      { rpm: 2800, nm: 620 },
      { rpm: 5500, nm: 685 },
      { rpm: 7600, nm: 640 },
      { rpm: 8500, nm: 580 },
    ],
    brakeMaxForceN: 21000,
    frontBrakeBias: 0.6,
    tirePeakMu: 1.24,
    corneringStiffness: 12.6,
    suspensionStiffnessN: 90000,
    suspensionDamping: 0.88,
    maxSteerAngleRad: 0.5,
  },
  buggy: {
    id: 'buggy',
    massKg: 1180,
    wheelbaseM: 2.55,
    trackWidthM: 1.82,
    cgHeightM: 0.62,
    wheelRadiusM: 0.43,
    dragCoeff: 0.52,
    frontalAreaM2: 2.25,
    downforceCoeff: 0.08,
    rollingResistance: 0.024,
    drivetrain: '4WD',
    drivetrainEfficiency: 0.82,
    idleRpm: 900,
    redlineRpm: 6800,
    shiftUpRpm: 6300,
    shiftDownRpm: 2600,
    gearRatios: [3.6, 2.35, 1.62, 1.18, 0.88],
    reverseRatio: -3.5,
    finalDrive: 4.1,
    shiftDurationS: 0.14,
    torqueCurve: [
      { rpm: 900, nm: 280 },
      { rpm: 2500, nm: 410 },
      { rpm: 4400, nm: 445 },
      { rpm: 6000, nm: 390 },
      { rpm: 6800, nm: 330 },
    ],
    brakeMaxForceN: 13200,
    frontBrakeBias: 0.56,
    tirePeakMu: 0.94,
    corneringStiffness: 7.4,
    suspensionStiffnessN: 38000,
    suspensionDamping: 0.65,
    maxSteerAngleRad: 0.62,
  },
  truck: {
    id: 'truck',
    massKg: 4200,
    wheelbaseM: 3.9,
    trackWidthM: 1.98,
    cgHeightM: 1.28,
    wheelRadiusM: 0.48,
    dragCoeff: 0.72,
    frontalAreaM2: 5.2,
    downforceCoeff: 0.0,
    rollingResistance: 0.022,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.8,
    idleRpm: 680,
    redlineRpm: 3600,
    shiftUpRpm: 3150,
    shiftDownRpm: 1450,
    gearRatios: [4.65, 2.85, 1.88, 1.32, 0.96, 0.74],
    reverseRatio: -4.4,
    finalDrive: 4.3,
    shiftDurationS: 0.28,
    torqueCurve: [
      { rpm: 680, nm: 580 },
      { rpm: 1400, nm: 860 },
      { rpm: 2200, nm: 890 },
      { rpm: 3000, nm: 740 },
      { rpm: 3600, nm: 560 },
    ],
    brakeMaxForceN: 32000,
    frontBrakeBias: 0.68,
    tirePeakMu: 0.82,
    corneringStiffness: 5.8,
    suspensionStiffnessN: 68000,
    suspensionDamping: 0.7,
    maxSteerAngleRad: 0.44,
  },
  toycar: {
    id: 'toycar',
    massKg: 980,
    wheelbaseM: 2.38,
    trackWidthM: 1.48,
    cgHeightM: 0.46,
    wheelRadiusM: 0.31,
    dragCoeff: 0.42,
    frontalAreaM2: 1.78,
    downforceCoeff: 0.05,
    rollingResistance: 0.017,
    drivetrain: 'RWD',
    drivetrainEfficiency: 0.84,
    idleRpm: 850,
    redlineRpm: 6400,
    shiftUpRpm: 5900,
    shiftDownRpm: 2500,
    gearRatios: [3.4, 2.15, 1.48, 1.12, 0.89],
    reverseRatio: -3.3,
    finalDrive: 3.9,
    shiftDurationS: 0.18,
    torqueCurve: [
      { rpm: 850, nm: 145 },
      { rpm: 2400, nm: 198 },
      { rpm: 4200, nm: 225 },
      { rpm: 5600, nm: 204 },
      { rpm: 6400, nm: 172 },
    ],
    brakeMaxForceN: 10800,
    frontBrakeBias: 0.62,
    tirePeakMu: 0.96,
    corneringStiffness: 8.2,
    suspensionStiffnessN: 42000,
    suspensionDamping: 0.72,
    maxSteerAngleRad: 0.56,
  },
};
