import * as THREE from 'three';
import type { TimeOfDay } from '../types/gameState';
import type { WeatherMode } from './weather3D';

export interface SkyAtmosphereSystem {
  mesh: THREE.Mesh;
  update: (opts: {
    dt: number;
    cameraPos: THREE.Vector3;
    timeOfDay: TimeOfDay;
    weather: WeatherMode;
    cloudsEnabled: boolean;
  }) => void;
  getSunDirection: (timeOfDay: TimeOfDay) => THREE.Vector3;
  dispose: () => void;
}

const VERTEX_SHADER = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform vec3 uGroundColor;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uTime;
uniform float uCloudDensity;
uniform float uCloudOpacity;
uniform float uStarIntensity;
uniform float uOvercast;

varying vec3 vWorldDir;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p *= 2.03;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = clamp(dir.y, -1.0, 1.0);

  // Smooth atmospheric gradient from ground haze -> horizon -> zenith
  vec3 sky = mix(uHorizonColor, uZenithColor, pow(max(h, 0.0), 0.55));
  if (h < 0.0) {
    sky = mix(uHorizonColor, uGroundColor, clamp(-h * 4.0, 0.0, 1.0));
  }

  // Sun disk + atmospheric Mie scattering halo
  float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
  float halo = pow(sunAmt, 10.0) * (1.0 - uOvercast * 0.7);
  float disk = smoothstep(0.9985, 0.9996, sunAmt) * (1.0 - uOvercast * 0.85);
  sky += uSunColor * halo * 0.42;
  sky += uSunColor * disk * 2.1;

  // Dynamic FBM clouds projected on an atmospheric dome
  if (uCloudOpacity > 0.01 && h > 0.02) {
    vec2 uv = dir.xz / (h + 0.16) * 1.35 + vec2(uTime * 0.008, uTime * 0.004);
    float c = fbm(uv);
    float mask = smoothstep(1.0 - uCloudDensity, 0.92, c) * smoothstep(0.02, 0.22, h);
    vec3 cloudLit = mix(uHorizonColor * 0.92, vec3(0.98, 0.97, 0.96) + uSunColor * 0.18, 0.55);
    vec3 cloudDark = uHorizonColor * 0.55;
    vec3 cloudCol = mix(cloudLit, cloudDark, uOvercast * 0.65);
    sky = mix(sky, cloudCol, mask * uCloudOpacity);
  }

  // Subtle twinkling starfield at night
  if (uStarIntensity > 0.01 && h > 0.05) {
    vec2 suv = floor(dir.xz / max(h, 0.08) * 160.0);
    float s = hash(suv);
    if (s > 0.9965) {
      float twinkle = 0.6 + 0.4 * sin(uTime * 2.5 + s * 40.0);
      sky += vec3(0.9, 0.94, 1.0) * uStarIntensity * twinkle * smoothstep(0.05, 0.35, h);
    }
  }

  gl_FragColor = vec4(sky, 1.0);
}
`;

const SKY_PRESETS: Record<
  TimeOfDay,
  { zenith: number; horizon: number; ground: number; sun: number; sunDir: THREE.Vector3; stars: number }
> = {
  day: {
    zenith: 0x2b6cb0,
    horizon: 0xbde0f4,
    ground: 0x8ea9b8,
    sun: 0xfff5dc,
    sunDir: new THREE.Vector3(-0.55, 0.68, 0.48).normalize(),
    stars: 0,
  },
  sunset: {
    zenith: 0x2c3b67,
    horizon: 0xe68b5a,
    ground: 0x5c3c36,
    sun: 0xffa45b,
    sunDir: new THREE.Vector3(-0.82, 0.16, 0.55).normalize(),
    stars: 0.18,
  },
  night: {
    zenith: 0x050914,
    horizon: 0x162440,
    ground: 0x0b101d,
    sun: 0x9ab8f5,
    sunDir: new THREE.Vector3(0.45, 0.52, -0.72).normalize(),
    stars: 0.95,
  },
};

export function createSkyAtmosphere(): SkyAtmosphereSystem {
  const geo = new THREE.SphereGeometry(1800, 32, 20);
  const preset = SKY_PRESETS.sunset;
  const uniforms = {
    uZenithColor: { value: new THREE.Color(preset.zenith) },
    uHorizonColor: { value: new THREE.Color(preset.horizon) },
    uGroundColor: { value: new THREE.Color(preset.ground) },
    uSunDir: { value: preset.sunDir.clone() },
    uSunColor: { value: new THREE.Color(preset.sun) },
    uTime: { value: 0 },
    uCloudDensity: { value: 0.48 },
    uCloudOpacity: { value: 0.72 },
    uStarIntensity: { value: preset.stars },
    uOvercast: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;

  const targetZenith = new THREE.Color(preset.zenith);
  const targetHorizon = new THREE.Color(preset.horizon);
  const targetGround = new THREE.Color(preset.ground);
  const targetSun = new THREE.Color(preset.sun);

  const update: SkyAtmosphereSystem['update'] = ({ dt, cameraPos, timeOfDay, weather, cloudsEnabled }) => {
    mesh.position.copy(cameraPos);
    uniforms.uTime.value += dt;

    const p = SKY_PRESETS[timeOfDay];
    targetZenith.setHex(p.zenith);
    targetHorizon.setHex(p.horizon);
    targetGround.setHex(p.ground);
    targetSun.setHex(p.sun);

    const isOvercast = weather === 'rain' || weather === 'fog' || weather === 'snow';
    const overcastTarget = weather === 'fog' ? 0.85 : weather === 'rain' ? 0.72 : weather === 'snow' ? 0.65 : 0.0;
    if (isOvercast) {
      const tint = timeOfDay === 'night' ? 0x1a2436 : weather === 'snow' ? 0xd8e2ec : 0x7c8b99;
      targetHorizon.lerp(new THREE.Color(tint), 0.55);
      targetZenith.lerp(new THREE.Color(tint), 0.45);
    }

    const lerpRate = Math.min(1, dt * 4);
    uniforms.uZenithColor.value.lerp(targetZenith, lerpRate);
    uniforms.uHorizonColor.value.lerp(targetHorizon, lerpRate);
    uniforms.uGroundColor.value.lerp(targetGround, lerpRate);
    uniforms.uSunColor.value.lerp(targetSun, lerpRate);
    uniforms.uSunDir.value.lerp(p.sunDir, lerpRate).normalize();
    uniforms.uOvercast.value += (overcastTarget - uniforms.uOvercast.value) * lerpRate;
    uniforms.uStarIntensity.value += ((isOvercast ? 0 : p.stars) - uniforms.uStarIntensity.value) * lerpRate;
    uniforms.uCloudDensity.value = isOvercast ? 0.76 : 0.46;
    uniforms.uCloudOpacity.value = cloudsEnabled ? (isOvercast ? 0.88 : 0.68) : 0;
  };

  const getSunDirection = (timeOfDay: TimeOfDay) => SKY_PRESETS[timeOfDay].sunDir.clone();

  const dispose = () => {
    geo.dispose();
    mat.dispose();
  };

  return { mesh, update, getSunDirection, dispose };
}
