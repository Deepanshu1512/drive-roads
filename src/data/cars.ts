export type CarModelKey = 'ferrari' | 'concept' | 'toycar' | 'truck' | 'buggy';

export interface CarBrandSpec {
  id: CarModelKey;
  brand: string;
  model: string;
  vehicleType: 'Supercar' | 'Concept' | 'Classic' | 'Truck' | 'Off-Road';
  modelUrl: string;
  year: number;
  country: string;
  horsepower: number;
  zeroToHundred: string;
  topSpeed: string;
  drivetrain: string;
  massKg: number;
  maxSpeedKmh: number;
  accel: number;
  brakePower: number;
  handling: number;
  /** Base lateral tire grip coefficient */
  grip: number;
  /** Suspension bounce multiplier for physics feel */
  suspensionBounce: number;
  defaultColor: string;
  swatches: { name: string; hex: string }[];
  accentColor: string;
  targetLength: number;
  yawOffset: number;
  draco?: boolean;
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
 * 5 genuinely distinct real 3D GLB vehicle types (zero reused clones).
 */
export const CAR_BRANDS: CarBrandSpec[] = [
  {
    id: 'ferrari',
    brand: 'Ferrari',
    model: '458 Italia',
    vehicleType: 'Supercar',
    modelUrl: '/models/ferrari.glb',
    year: 2024,
    country: 'Italy',
    horsepower: 562,
    zeroToHundred: '3.0 s',
    topSpeed: '325 km/h',
    drivetrain: 'RWD',
    massKg: 1485,
    maxSpeedKmh: 325,
    accel: 108,
    brakePower: 1.9,
    handling: 1.2,
    grip: 7.4,
    suspensionBounce: 0.9,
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
    vehicleType: 'Concept',
    modelUrl: '/models/concept.glb',
    year: 2025,
    country: 'Concept',
    horsepower: 680,
    zeroToHundred: '2.7 s',
    topSpeed: '338 km/h',
    drivetrain: 'AWD',
    massKg: 1420,
    maxSpeedKmh: 338,
    accel: 120,
    brakePower: 2.05,
    handling: 1.26,
    grip: 8.2,
    suspensionBounce: 0.75,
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
    id: 'buggy',
    brand: 'Khronos',
    model: 'Desert Buggy',
    vehicleType: 'Off-Road',
    modelUrl: '/models/buggy.glb',
    year: 2023,
    country: 'Baja',
    horsepower: 340,
    zeroToHundred: '4.1 s',
    topSpeed: '220 km/h',
    drivetrain: '4WD',
    massKg: 1180,
    maxSpeedKmh: 220,
    accel: 96,
    brakePower: 1.55,
    handling: 1.38,
    grip: 5.4,
    suspensionBounce: 1.75,
    defaultColor: '#f59e0b',
    swatches: [
      { name: 'Factory Spec', hex: '#f59e0b' },
    ],
    accentColor: '#f59e0b',
    targetLength: 4.2,
    yawOffset: -Math.PI / 2,
    draco: false,
    paintable: false,
  },
  {
    id: 'truck',
    brand: 'Cesium',
    model: 'Delivery Truck',
    vehicleType: 'Truck',
    modelUrl: '/models/truck.glb',
    year: 1995,
    country: 'USA',
    horsepower: 280,
    zeroToHundred: '9.4 s',
    topSpeed: '148 km/h',
    drivetrain: 'RWD',
    massKg: 4200,
    maxSpeedKmh: 148,
    accel: 46,
    brakePower: 1.15,
    handling: 0.78,
    grip: 4.8,
    suspensionBounce: 1.45,
    defaultColor: '#e2e8f0',
    swatches: [
      { name: 'Factory Livery', hex: '#e2e8f0' },
    ],
    accentColor: '#60a5fa',
    targetLength: 6.2,
    yawOffset: Math.PI / 2,
    draco: false,
    paintable: false,
  },
  {
    id: 'toycar',
    brand: 'Khronos',
    model: 'Classic Roadster',
    vehicleType: 'Classic',
    modelUrl: '/models/toycar.glb',
    year: 1968,
    country: 'Classic',
    horsepower: 185,
    zeroToHundred: '6.2 s',
    topSpeed: '210 km/h',
    drivetrain: 'RWD',
    massKg: 980,
    maxSpeedKmh: 210,
    accel: 76,
    brakePower: 1.4,
    handling: 1.34,
    grip: 5.9,
    suspensionBounce: 1.2,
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
