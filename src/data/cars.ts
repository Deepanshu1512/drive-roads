export type CarModelKey = 'ferrari' | 'concept';

export interface CarBrandSpec {
  id: string;
  brand: string;
  model: string;
  modelKey: CarModelKey;
  year: number;
  country: string;
  horsepower: number;
  zeroToHundred: string;
  topSpeed: string;
  drivetrain: string;
  /** Real driving physics parameters */
  maxSpeedKmh: number;
  accel: number; // km/h per second equivalent
  handling: number; // turn rate multiplier
  defaultColor: string;
  swatches: { name: string; hex: string }[];
  accentColor: string;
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

export const CAR_BRANDS: CarBrandSpec[] = [
  {
    id: 'ferrari',
    brand: 'Ferrari',
    model: '458 Italia',
    modelKey: 'ferrari',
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
  },
  {
    id: 'lamborghini',
    brand: 'Lamborghini',
    model: 'Huracán EVO',
    modelKey: 'concept',
    year: 2024,
    country: 'Italy',
    horsepower: 631,
    zeroToHundred: '2.9 s',
    topSpeed: '325 km/h',
    drivetrain: 'AWD',
    maxSpeedKmh: 325,
    accel: 112,
    handling: 1.22,
    defaultColor: '#4cc423',
    swatches: [
      { name: 'Verde Mantis', hex: '#4cc423' },
      { name: 'Arancio Borealis', hex: '#f97316' },
      { name: 'Blu Cepheus', hex: '#38bdf8' },
      { name: 'Bianco Icarus', hex: '#e5e7eb' },
    ],
    accentColor: '#55c72c',
  },
  {
    id: 'porsche',
    brand: 'Porsche',
    model: '911 GT3 RS',
    modelKey: 'ferrari',
    year: 2024,
    country: 'Germany',
    horsepower: 518,
    zeroToHundred: '3.2 s',
    topSpeed: '296 km/h',
    drivetrain: 'RWD',
    maxSpeedKmh: 296,
    accel: 98,
    handling: 1.28,
    defaultColor: '#f5c518',
    swatches: [
      { name: 'Racing Yellow', hex: '#f5c518' },
      { name: 'Guards Red', hex: '#d72626' },
      { name: 'Shark Blue', hex: '#1e78c8' },
      { name: 'Chalk Grey', hex: '#c8cac6' },
    ],
    accentColor: '#f5c518',
  },
  {
    id: 'bmw',
    brand: 'BMW',
    model: 'M4 Competition',
    modelKey: 'concept',
    year: 2024,
    country: 'Germany',
    horsepower: 523,
    zeroToHundred: '3.5 s',
    topSpeed: '290 km/h',
    drivetrain: 'AWD',
    maxSpeedKmh: 290,
    accel: 92,
    handling: 1.12,
    defaultColor: '#1f8a65',
    swatches: [
      { name: 'Isle of Man', hex: '#1f8a65' },
      { name: 'Sao Paulo', hex: '#d4e157' },
      { name: 'Portimao Blue', hex: '#224ea8' },
      { name: 'Alpine White', hex: '#eef0f2' },
    ],
    accentColor: '#24b383',
  },
  {
    id: 'mercedes',
    brand: 'Mercedes-AMG',
    model: 'GT Concept',
    modelKey: 'concept',
    year: 2024,
    country: 'Germany',
    horsepower: 630,
    zeroToHundred: '3.1 s',
    topSpeed: '315 km/h',
    drivetrain: 'AWD',
    maxSpeedKmh: 315,
    accel: 100,
    handling: 1.06,
    defaultColor: '#64748b',
    swatches: [
      { name: 'Selenite Grey', hex: '#64748b' },
      { name: 'AMG Green', hex: '#2f6d52' },
      { name: 'Obsidian', hex: '#20242a' },
      { name: 'Spectral Blue', hex: '#2b5ea8' },
    ],
    accentColor: '#94a3b8',
  },
  {
    id: 'nissan',
    brand: 'Nissan',
    model: 'GT-R NISMO',
    modelKey: 'ferrari',
    year: 2024,
    country: 'Japan',
    horsepower: 600,
    zeroToHundred: '2.8 s',
    topSpeed: '315 km/h',
    drivetrain: 'AWD',
    maxSpeedKmh: 315,
    accel: 108,
    handling: 1.15,
    defaultColor: '#2472d9',
    swatches: [
      { name: 'Bayside Blue', hex: '#2472d9' },
      { name: 'Millennium Jade', hex: '#73826d' },
      { name: 'Pearl White', hex: '#f0f1f3' },
      { name: 'Solid Red', hex: '#cc2936' },
    ],
    accentColor: '#3b8ef5',
  },
  {
    id: 'ford',
    brand: 'Ford',
    model: 'GT Heritage',
    modelKey: 'ferrari',
    year: 2024,
    country: 'USA',
    horsepower: 660,
    zeroToHundred: '3.0 s',
    topSpeed: '347 km/h',
    drivetrain: 'RWD',
    maxSpeedKmh: 347,
    accel: 104,
    handling: 1.1,
    defaultColor: '#1e88e5',
    swatches: [
      { name: 'Liquid Blue', hex: '#1e88e5' },
      { name: 'Race Red', hex: '#dc2626' },
      { name: 'Amber Gold', hex: '#f59e0b' },
      { name: 'Oxford White', hex: '#f1f5f9' },
    ],
    accentColor: '#38bdf8',
  },
  {
    id: 'toyota',
    brand: 'Toyota',
    model: 'GR Supra RZ',
    modelKey: 'concept',
    year: 2024,
    country: 'Japan',
    horsepower: 382,
    zeroToHundred: '3.9 s',
    topSpeed: '250 km/h',
    drivetrain: 'RWD',
    maxSpeedKmh: 250,
    accel: 82,
    handling: 1.24,
    defaultColor: '#ff7b00',
    swatches: [
      { name: 'Mikan Blast', hex: '#ff7b00' },
      { name: 'Nitro Yellow', hex: '#facc15' },
      { name: 'Renaissance Red', hex: '#c81e1e' },
      { name: 'Stratosphere', hex: '#1d4ed8' },
    ],
    accentColor: '#ff922b',
  },
  {
    id: 'audi',
    brand: 'Audi',
    model: 'R8 V10',
    modelKey: 'ferrari',
    year: 2023,
    country: 'Germany',
    horsepower: 602,
    zeroToHundred: '3.1 s',
    topSpeed: '331 km/h',
    drivetrain: 'AWD',
    maxSpeedKmh: 331,
    accel: 106,
    handling: 1.2,
    defaultColor: '#eab308',
    swatches: [
      { name: 'Vegas Yellow', hex: '#eab308' },
      { name: 'Tango Red', hex: '#dc2626' },
      { name: 'Ascari Blue', hex: '#2563eb' },
      { name: 'Kemora Grey', hex: '#94a3b8' },
    ],
    accentColor: '#facc15',
  },
  {
    id: 'tesla',
    brand: 'Tesla',
    model: 'Roadster',
    modelKey: 'concept',
    year: 2025,
    country: 'USA',
    horsepower: 1020,
    zeroToHundred: '2.1 s',
    topSpeed: '340 km/h',
    drivetrain: 'AWD',
    maxSpeedKmh: 340,
    accel: 132,
    handling: 1.16,
    defaultColor: '#b91c1c',
    swatches: [
      { name: 'Ultra Red', hex: '#b91c1c' },
      { name: 'Pearl White', hex: '#f3f4f6' },
      { name: 'Deep Blue', hex: '#1d4ed8' },
      { name: 'Quicksilver', hex: '#9ca3af' },
    ],
    accentColor: '#ef4444',
  },
];
