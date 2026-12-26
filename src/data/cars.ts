export type CarModelKey = 'ferrari' | 'concept' | 'toycar';

export interface CarBrandSpec {
  id: CarModelKey;
  brand: string;
  model: string;
  modelUrl: string;
  year: number;
  country: string;
  horsepower: number;
  zeroToHundred: string;
  topSpeed: string;
  drivetrain: string;
  maxSpeedKmh: number;
  accel: number;
  handling: number;
  defaultColor: string;
  swatches: { name: string; hex: string }[];
  accentColor: string;
  /** Target real-world visual length in Three.js scene units */
  targetLength: number;
  /** Y-axis rotation offset (radians) so the car nose faces -Z (North / up on screen) */
  yawOffset: number;
  /** Whether the GLB uses Draco compression */
  draco?: boolean;
  /** Whether exterior paint color swatches can tint this model cleanly */
  paintable: boolean;
}

export interface CityPreset {
  id: string;
  name: string;
  country: string;
  lat: number;
  lng: number;
  headingDeg: number;
  zoom: number;
}

export const CITY_PRESETS: CityPreset[] = [
  { id: 'mumbai', name: 'Marine Drive', country: 'Mumbai', lat: 18.9438, lng: 72.8231, headingDeg: 350, zoom: 17 },
  { id: 'london', name: 'The Mall', country: 'London', lat: 51.5048, lng: -0.1329, headingDeg: 58, zoom: 17 },
  { id: 'paris', name: 'Champs-Élysées', country: 'Paris', lat: 48.8698, lng: 2.3076, headingDeg: 295, zoom: 17 },
  { id: 'tokyo', name: 'Shibuya Crossing', country: 'Tokyo', lat: 35.6595, lng: 139.7005, headingDeg: 18, zoom: 17 },
  { id: 'nyc', name: 'Broadway', country: 'New York', lat: 40.758, lng: -73.9855, headingDeg: 28, zoom: 17 },
  { id: 'dubai', name: 'Sheikh Zayed Rd', country: 'Dubai', lat: 25.1972, lng: 55.2744, headingDeg: 40, zoom: 17 },
];

/**
 * Only genuinely distinct real 3D GLB models are listed here — no reused clones.
 */
export const CAR_BRANDS: CarBrandSpec[] = [
  {
    id: 'ferrari',
    brand: 'Ferrari',
    model: '458 Italia',
    modelUrl: '/models/ferrari.glb',
    year: 2024,
    country: 'Italy',
    horsepower: 562,
    zeroToHundred: '3.0 s',
    topSpeed: '325 km/h',
    drivetrain: 'RWD',
    maxSpeedKmh: 325,
    accel: 105,
    handling: 1.18,
    defaultColor: '#d91f18',
    swatches: [
      { name: 'Rosso Corsa', hex: '#d91f18' },
      { name: 'Giallo Modena', hex: '#f4c430' },
      { name: 'Blu Corsa', hex: '#1c5ea8' },
      { name: 'Grigio Titanio', hex: '#8b929a' },
    ],
    accentColor: '#e1251b',
    targetLength: 4.5,
    yawOffset: 0,
    draco: true,
    paintable: true,
  },
  {
    id: 'concept',
    brand: 'Khronos',
    model: 'Concept GT',
    modelUrl: '/models/concept.glb',
    year: 2025,
    country: 'Concept',
    horsepower: 680,
    zeroToHundred: '2.7 s',
    topSpeed: '338 km/h',
    drivetrain: 'AWD',
    maxSpeedKmh: 338,
    accel: 118,
    handling: 1.24,
    defaultColor: '#b91c34',
    swatches: [
      { name: 'Carmine Red', hex: '#b91c34' },
      { name: 'Arctic Silver', hex: '#cbd5e1' },
      { name: 'Electric Blue', hex: '#1d4ed8' },
      { name: 'Emerald', hex: '#15803d' },
    ],
    accentColor: '#ef4444',
    targetLength: 4.65,
    yawOffset: Math.PI,
    draco: false,
    paintable: true,
  },
  {
    id: 'toycar',
    brand: 'Khronos',
    model: 'Classic Roadster',
    modelUrl: '/models/toycar.glb',
    year: 1968,
    country: 'Classic',
    horsepower: 185,
    zeroToHundred: '6.2 s',
    topSpeed: '210 km/h',
    drivetrain: 'RWD',
    maxSpeedKmh: 210,
    accel: 72,
    handling: 1.32,
    defaultColor: '#2563eb',
    swatches: [
      { name: 'Factory Finish', hex: '#2563eb' },
    ],
    accentColor: '#38bdf8',
    targetLength: 3.9,
    yawOffset: Math.PI,
    draco: false,
    paintable: false,
  },
];
