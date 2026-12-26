import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Flame, Fuel, Pause, Play, RotateCcw, SlidersHorizontal, Trophy, Wrench } from 'lucide-react';
import type { CarBrandSpec } from '../data/cars';
import {
  ACHIEVEMENTS,
  type CameraView,
  type GameSettings,
  type PlayerProfile,
  type TimeOfDay,
} from '../types/gameState';
import { buildCity3D, type City3DResult } from '../three/buildCity3D';
import { createCarEffects, type CarEffectsSystem } from '../three/carEffects3D';
import { createWeatherSystem, type WeatherSystem } from '../three/weather3D';
import { createTrafficSystem, type TrafficSystem } from '../three/traffic3D';
import { EngineSound } from '../audio/engineSound';
import type { ViewMode } from './HeaderOverlay';
import './CityDrive3D.css';

interface CityDrive3DProps {
  selectedBrand: CarBrandSpec;
  selectedColor: string;
  viewMode: ViewMode;
  activeCityId: string;
  settings: GameSettings;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  profile: PlayerProfile;
  onUpdateProfile: React.Dispatch<React.SetStateAction<PlayerProfile>>;
  onOpenSettings: () => void;
}

interface LoadedCarAsset {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  paintMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>;
}

interface HudState {
  speedKmh: number;
  gear: string;
  slipDeg: number;
  nitroPct: number;
  fuelPct: number;
  damagePct: number;
  distanceKm: number;
  topSpeedKmh: number;
  boosting: boolean;
  drifting: boolean;
}

function computeGear(speedKmh: number): string {
  if (speedKmh < -2) return 'R';
  if (Math.abs(speedKmh) < 2) return 'N';
  if (speedKmh < 45) return '1';
  if (speedKmh < 90) return '2';
  if (speedKmh < 145) return '3';
  if (speedKmh < 205) return '4';
  if (speedKmh < 265) return '5';
  return '6';
}

function normalizeModel(root: THREE.Object3D, spec: CarBrandSpec): THREE.Group {
  const wrapper = new THREE.Group();
  root.rotation.y = spec.yawOffset;

  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxHoriz = Math.max(size.x, size.z, 0.001);
  root.scale.multiplyScalar(spec.targetLength / maxHoriz);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  root.position.x -= scaledCenter.x;
  root.position.z -= scaledCenter.z;
  root.position.y -= scaledBox.min.y;

  wrapper.add(root);
  return wrapper;
}

const SKY_COLORS: Record<
  TimeOfDay,
  { bg: number; fog: number; fogNear: number; fogFar: number; sun: number; sunI: number; hemiI: number; winI: number; lampI: number; exposure: number }
> = {
  day: { bg: 0x8fd0ee, fog: 0xaadbf0, fogNear: 70, fogFar: 245, sun: 0xfff5dc, sunI: 1.85, hemiI: 1.05, winI: 0.14, lampI: 0.35, exposure: 1.1 },
  sunset: { bg: 0xe68b5a, fog: 0xea9d73, fogNear: 60, fogFar: 225, sun: 0xffa65e, sunI: 1.75, hemiI: 0.72, winI: 0.95, lampI: 1.65, exposure: 1.15 },
  night: { bg: 0x0c1424, fog: 0x111c33, fogNear: 48, fogFar: 185, sun: 0x8aa8e8, sunI: 0.45, hemiI: 0.38, winI: 1.75, lampI: 2.6, exposure: 1.12 },
};

const MODE_MULT: Record<GameSettings['physicsMode'], { grip: number; accel: number; turn: number }> = {
  arcade: { grip: 1.15, accel: 1.1, turn: 1.08 },
  drift: { grip: 0.42, accel: 1.12, turn: 1.24 },
  realistic: { grip: 0.92, accel: 0.95, turn: 0.96 },
};

const CAM_ORDER: CameraView[] = ['chase', 'hood', 'roof'];

export const CityDrive3D: React.FC<CityDrive3DProps> = ({
  selectedBrand,
  selectedColor,
  viewMode,
  activeCityId,
  settings,
  onUpdateSettings,
  profile,
  onUpdateProfile,
  onOpenSettings,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const minimapRef = useRef<HTMLCanvasElement | null>(null);

  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const fogRef = useRef<THREE.Fog | null>(null);
  const sunRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiRef = useRef<THREE.HemisphereLight | null>(null);

  const cityRef = useRef<City3DResult | null>(null);
  const effectsRef = useRef<CarEffectsSystem | null>(null);
  const weatherRef = useRef<WeatherSystem | null>(null);
  const trafficRef = useRef<TrafficSystem | null>(null);
  const soundRef = useRef<EngineSound | null>(null);

  const carPivotRef = useRef<THREE.Group | null>(null);
  const carTiltRef = useRef<THREE.Group | null>(null);
  const activeAssetRef = useRef<LoadedCarAsset | null>(null);
  const assetCacheRef = useRef<Map<string, LoadedCarAsset>>(new Map());
  const gltfLoaderRef = useRef<GLTFLoader | null>(null);

  const [paused, setPaused] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [hud, setHud] = useState<HudState>({
    speedKmh: 0,
    gear: 'N',
    slipDeg: 0,
    nitroPct: 100,
    fuelPct: 100,
    damagePct: 0,
    distanceKm: 0,
    topSpeedKmh: profile.bestSpeedKmh,
    boosting: false,
    drifting: false,
  });

  const physRef = useRef({
    x: 0,
    z: 22,
    vx: 0,
    vz: 0,
    headingRad: 0,
    steerVisual: 0,
    nitro: 100,
    fuel: 100,
    damage: 0,
    shake: 0,
    distanceM: 0,
    sessionSavedDistM: 0,
    topSpeedKmh: profile.bestSpeedKmh,
    keys: new Set<string>(),
    touch: { up: false, down: false, left: false, right: false, drift: false, boost: false },
    brand: selectedBrand,
    viewMode,
    settings,
    paused: false,
    unlocked: new Set<string>(profile.unlockedAchievements),
  });

  physRef.current.brand = selectedBrand;
  physRef.current.viewMode = viewMode;
  physRef.current.settings = settings;
  physRef.current.paused = paused;

  const unlockAchievement = (id: string) => {
    const p = physRef.current;
    if (p.unlocked.has(id)) return;
    const def = ACHIEVEMENTS.find(a => a.id === id);
    if (!def) return;
    p.unlocked.add(id);
    setToast(`Achievement: ${def.title} (+${def.xp} XP)`);
    window.setTimeout(() => setToast(null), 3500);
    onUpdateProfile(prev => ({
      ...prev,
      xp: prev.xp + def.xp,
      credits: prev.credits + def.credits,
      unlockedAchievements: Array.from(p.unlocked),
    }));
  };

  // Sync audio enabled toggle
  useEffect(() => {
    soundRef.current?.start(settings.audioEnabled);
  }, [settings.audioEnabled]);

  // 1. Setup Three.js World, Weather, Traffic AI, Audio & Loop
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const cfg = SKY_COLORS[settings.timeOfDay];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(cfg.bg);
    const fog = new THREE.Fog(cfg.fog, cfg.fogNear, cfg.fogFar);
    scene.fog = fog;
    sceneRef.current = scene;
    fogRef.current = fog;

    const camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.3,
      450
    );
    camera.position.set(0, 4.5, 34);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = cfg.exposure;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x2d3b4e, cfg.hemiI);
    scene.add(hemi);
    hemiRef.current = hemi;

    const sun = new THREE.DirectionalLight(cfg.sun, cfg.sunI);
    sun.position.set(-70, 62, 48);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 260;
    sun.shadow.camera.left = -120;
    sun.shadow.camera.right = 120;
    sun.shadow.camera.top = 120;
    sun.shadow.camera.bottom = -120;
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    sunRef.current = sun;

    const carPivot = new THREE.Group();
    carPivot.position.set(physRef.current.x, 0.06, physRef.current.z);
    const carTilt = new THREE.Group();
    carPivot.add(carTilt);
    scene.add(carPivot);
    carPivotRef.current = carPivot;
    carTiltRef.current = carTilt;

    const effects = createCarEffects();
    carTilt.add(effects.carAttach);
    scene.add(effects.worldAttach);
    effectsRef.current = effects;

    const weather = createWeatherSystem();
    scene.add(weather.group);
    weatherRef.current = weather;

    const sound = new EngineSound();
    sound.start(settings.audioEnabled);
    soundRef.current = sound;

    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/gltf/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    gltfLoaderRef.current = loader;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = 4.2;
    controls.maxDistance = 18;
    controls.enabled = false;
    controlsRef.current = controls;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        setPaused(prev => !prev);
        return;
      }
      if (e.code === 'KeyH') {
        soundRef.current?.horn();
        return;
      }
      if (e.code === 'KeyC') {
        const cur = physRef.current.settings.cameraView;
        const next = CAM_ORDER[(CAM_ORDER.indexOf(cur) + 1) % CAM_ORDER.length];
        onUpdateSettings({ cameraView: next });
        return;
      }
      if (e.code === 'KeyL') {
        onUpdateSettings({ headlightsOn: !physRef.current.settings.headlightsOn });
        return;
      }
      physRef.current.keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      physRef.current.keys.delete(e.code);
    };
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let last = performance.now();
    let hudAcc = 0;
    let saveAcc = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const p = physRef.current;
      const s = p.settings;
      if (p.paused) {
        sound.update(0, false, false, false, s.audioVolume);
        renderer.render(scene, camera);
        return;
      }

      const m = MODE_MULT[s.physicsMode];
      const keys = p.keys;

      const hasFuel = !s.fuelEnabled || p.fuel > 0.2;
      const throttle = (keys.has('KeyW') || keys.has('ArrowUp') || p.touch.up) && hasFuel;
      const brake = keys.has('KeyS') || keys.has('ArrowDown') || p.touch.down;
      const left = keys.has('KeyA') || keys.has('ArrowLeft') || p.touch.left;
      const right = keys.has('KeyD') || keys.has('ArrowRight') || p.touch.right;
      const handbrake = keys.has('Space') || p.touch.drift;
      const wantsBoost = (keys.has('ShiftLeft') || keys.has('ShiftRight') || p.touch.boost) && throttle;
      const boosting = wantsBoost && p.nitro > 1.5;

      if (boosting) {
        p.nitro = Math.max(0, p.nitro - dt * 28);
        unlockAchievement('nitro_burn');
      } else {
        p.nitro = Math.min(100, p.nitro + dt * 11);
      }

      if (s.fuelEnabled && throttle && p.viewMode === 'map') {
        p.fuel = Math.max(0, p.fuel - dt * (boosting ? 1.8 : 0.65));
      }

      const fwdX = Math.sin(p.headingRad);
      const fwdZ = -Math.cos(p.headingRad);
      const rightX = Math.cos(p.headingRad);
      const rightZ = Math.sin(p.headingRad);

      let vForward = p.vx * fwdX + p.vz * fwdZ;
      let vLateral = p.vx * rightX + p.vz * rightZ;
      const isBraking = brake && vForward > 1.5;

      if (p.viewMode === 'map') {
        const damageSpeedPenalty = s.damageEnabled ? 1 - (p.damage / 100) * 0.28 : 1;
        const maxMs = (p.brand.maxSpeedKmh * damageSpeedPenalty * (boosting ? 1.28 : 1.0)) / 3.6;
        const speedRatio = Math.min(1, Math.abs(vForward) / Math.max(maxMs, 1));
        const torqueMult = 1.18 - speedRatio * 0.45;
        const accelForce = (p.brand.accel / 3.6) * m.accel * torqueMult * (boosting ? 1.75 : 1.0);

        if (throttle) {
          vForward += accelForce * dt;
        } else if (brake) {
          if (vForward > 1) vForward -= (p.brand.accel / 3.6) * p.brand.brakePower * dt;
          else vForward -= (p.brand.accel / 3.6) * 0.6 * dt;
        } else {
          const dragCoeff = 0.65 + (1400 / p.brand.massKg) * 0.25;
          vForward *= Math.max(0, 1 - dragCoeff * dt);
          if (Math.abs(vForward) < 0.08) vForward = 0;
        }

        if (handbrake) vForward *= Math.max(0, 1 - 1.35 * dt);
        vForward = Math.max(-maxMs * 0.28, Math.min(maxMs, vForward));

        const steerInput = (left ? -1 : 0) + (right ? 1 : 0);
        p.steerVisual += (steerInput * 0.5 - p.steerVisual) * Math.min(dt * 12, 1);

        if (Math.abs(vForward) > 0.35 || Math.abs(vLateral) > 0.8) {
          const dir = vForward >= -0.1 ? 1 : -1;
          const speedFactor = Math.min(1, Math.hypot(vForward, vLateral) / 10);
          const turnRate = (handbrake ? 2.5 : 1.75) * p.brand.handling * m.turn * s.steerSensitivity * speedFactor;
          p.headingRad += steerInput * turnRate * dir * dt;
        }

        const weatherGrip = weather.gripMultiplier(s.weather);
        const effectiveGrip = p.brand.grip * s.tireGrip * m.grip * weatherGrip * (handbrake ? 0.18 : 1.0);
        vLateral *= Math.max(0, 1 - effectiveGrip * dt);

        const nFwdX = Math.sin(p.headingRad);
        const nFwdZ = -Math.cos(p.headingRad);
        const nRightX = Math.cos(p.headingRad);
        const nRightZ = Math.sin(p.headingRad);
        p.vx = nFwdX * vForward + nRightX * vLateral;
        p.vz = nFwdZ * vForward + nRightZ * vLateral;

        let nextX = p.x + p.vx * dt;
        let nextZ = p.z + p.vz * dt;

        const city = cityRef.current;
        if (city) {
          const bound = city.worldHalfSize - 2.5;
          if (nextX < -bound || nextX > bound) {
            const impact = Math.abs(p.vx);
            nextX = Math.max(-bound, Math.min(bound, nextX));
            p.vx *= -0.35;
            if (impact > 4 && s.cameraShake) p.shake = Math.min(1, impact / 22);
            if (impact > 6 && s.damageEnabled) p.damage = Math.min(100, p.damage + impact * 0.25);
          }
          if (nextZ < -bound || nextZ > bound) {
            const impact = Math.abs(p.vz);
            nextZ = Math.max(-bound, Math.min(bound, nextZ));
            p.vz *= -0.35;
            if (impact > 4 && s.cameraShake) p.shake = Math.min(1, impact / 22);
            if (impact > 6 && s.damageEnabled) p.damage = Math.min(100, p.damage + impact * 0.25);
          }

          const carRad = p.brand.id === 'truck' ? 2.1 : 1.65;
          for (const box of city.colliders) {
            if (
              nextX + carRad > box.minX &&
              nextX - carRad < box.maxX &&
              nextZ + carRad > box.minZ &&
              nextZ - carRad < box.maxZ
            ) {
              const overlapL = nextX + carRad - box.minX;
              const overlapR = box.maxX - (nextX - carRad);
              const overlapT = nextZ + carRad - box.minZ;
              const overlapB = box.maxZ - (nextZ - carRad);
              const minOverlap = Math.min(overlapL, overlapR, overlapT, overlapB);
              let impact = 0;
              if (minOverlap === overlapL) {
                nextX = box.minX - carRad;
                impact = Math.abs(p.vx);
                p.vx *= -0.38;
                p.vz *= 0.85;
              } else if (minOverlap === overlapR) {
                nextX = box.maxX + carRad;
                impact = Math.abs(p.vx);
                p.vx *= -0.38;
                p.vz *= 0.85;
              } else if (minOverlap === overlapT) {
                nextZ = box.minZ - carRad;
                impact = Math.abs(p.vz);
                p.vz *= -0.38;
                p.vx *= 0.85;
              } else {
                nextZ = box.maxZ + carRad;
                impact = Math.abs(p.vz);
                p.vz *= -0.38;
                p.vx *= 0.85;
              }
              if (impact > 4 && s.cameraShake) p.shake = Math.min(1, p.shake + impact / 20);
              if (impact > 6 && s.damageEnabled) p.damage = Math.min(100, p.damage + impact * 0.3);
            }
          }

          // Update AI Traffic Cars & collision check
          const hitCar = trafficRef.current?.update(dt, nextX, nextZ, city.worldHalfSize, s.trafficDensity);
          if (hitCar) {
            const impact = Math.hypot(p.vx, p.vz);
            p.vx *= -0.45;
            p.vz *= -0.45;
            if (s.cameraShake) p.shake = Math.min(1, 0.55 + impact / 25);
            if (s.damageEnabled) p.damage = Math.min(100, p.damage + 4);
          }
        }

        const stepDist = Math.hypot(nextX - p.x, nextZ - p.z);
        p.distanceM += stepDist;
        p.x = nextX;
        p.z = nextZ;

        const totalSpeedMs = Math.hypot(p.vx, p.vz);
        const speedKmh = totalSpeedMs * 3.6;
        if (speedKmh > p.topSpeedKmh) p.topSpeedKmh = speedKmh;
        if (speedKmh >= 200) unlockAchievement('speed_200');
        if (p.distanceM >= 1000) unlockAchievement('first_km');
        if (s.timeOfDay === 'night' && speedKmh > 10) unlockAchievement('night_rider');

        carPivot.position.set(p.x, 0.06, p.z);
        carPivot.rotation.y = -p.headingRad;

        const bounce = p.brand.suspensionBounce;
        const targetPitch = (throttle ? 0.032 : isBraking ? -0.048 : 0) * bounce * (boosting ? 1.45 : 1);
        const targetRoll = (-vLateral * 0.008 - p.steerVisual * 0.05) * bounce;
        carTilt.rotation.x += (targetPitch - carTilt.rotation.x) * Math.min(dt * 10, 1);
        carTilt.rotation.z += (targetRoll - carTilt.rotation.z) * Math.min(dt * 10, 1);

        const asset = activeAssetRef.current;
        if (asset) {
          for (const w of asset.wheels) {
            w.rotation.x -= (vForward / 0.34) * dt * 0.85;
          }
        }

        p.shake = Math.max(0, p.shake - dt * 2.8);
        const shakeAmt = s.cameraShake ? p.shake * 0.45 : 0;
        const shakeX = (Math.random() - 0.5) * shakeAmt;
        const shakeY = (Math.random() - 0.5) * shakeAmt;

        if (s.cameraView === 'hood') {
          camera.position.set(p.x + nFwdX * 0.65 + shakeX * 0.3, 1.55 + shakeY * 0.3, p.z + nFwdZ * 0.65);
          camera.lookAt(p.x + nFwdX * 22, 1.3, p.z + nFwdZ * 22);
        } else if (s.cameraView === 'roof') {
          const desiredRoof = new THREE.Vector3(p.x - nFwdX * 14, 15.5, p.z - nFwdZ * 14);
          camera.position.lerp(desiredRoof, Math.min(dt * 6, 1));
          camera.lookAt(p.x + nFwdX * 4, 0.8, p.z + nFwdZ * 4);
        } else {
          const camBack = s.cameraDistance + Math.min(2.5, totalSpeedMs * 0.038);
          const desiredCam = new THREE.Vector3(
            p.x - nFwdX * camBack + shakeX,
            3.9 + s.cameraDistance * 0.08 + shakeY,
            p.z - nFwdZ * camBack
          );
          camera.position.lerp(desiredCam, Math.min(dt * 7.5, 1));
          camera.lookAt(p.x + nFwdX * 8, 1.35, p.z + nFwdZ * 8);
        }

        const targetFov = 50 + Math.min(15, (speedKmh / 260) * 12) + (boosting ? 6 : 0);
        camera.fov += (targetFov - camera.fov) * Math.min(dt * 6, 1);
        camera.updateProjectionMatrix();
        controls.enabled = false;
      } else {
        controls.enabled = true;
        carPivot.rotation.y += dt * 0.28;
        carTilt.rotation.set(0, 0, 0);
        controls.target.set(p.x, 1.0, p.z);
        controls.update();
      }

      const slipDeg =
        Math.hypot(vForward, vLateral) > 2
          ? Math.abs((Math.atan2(vLateral, Math.abs(vForward) + 0.1) * 180) / Math.PI)
          : 0;
      const isDrifting = (handbrake || slipDeg > 14) && Math.hypot(p.vx, p.vz) > 5;
      if (isDrifting && slipDeg >= 30) unlockAchievement('drifter');

      effects.update({
        dt,
        carPos: carPivot.position,
        headingRad: p.headingRad,
        speedMs: Math.hypot(p.vx, p.vz),
        boosting,
        braking: isBraking,
        drifting: isDrifting,
        isNightOrSunset: s.headlightsOn && s.timeOfDay !== 'day',
      });

      weather.update(dt, carPivot.position, s.weather);

      const speedRatio = Math.hypot(p.vx, p.vz) / Math.max(p.brand.maxSpeedKmh / 3.6, 1);
      sound.update(speedRatio, throttle, isDrifting, boosting, s.audioVolume);

      renderer.render(scene, camera);

      hudAcc += dt;
      if (hudAcc > 0.065) {
        hudAcc = 0;
        const signedSpeedKmh = vForward * 3.6;
        setHud({
          speedKmh: signedSpeedKmh,
          gear: computeGear(signedSpeedKmh),
          slipDeg: Math.round(slipDeg),
          nitroPct: p.nitro,
          fuelPct: p.fuel,
          damagePct: p.damage,
          distanceKm: p.distanceM / 1000,
          topSpeedKmh: p.topSpeedKmh,
          boosting: boosting && Math.abs(signedSpeedKmh) > 5,
          drifting: isDrifting,
        });

        const mm = minimapRef.current;
        const city = cityRef.current;
        if (mm && city && s.showMinimap) {
          const ctx = mm.getContext('2d');
          if (ctx) {
            const w = mm.width;
            const h = mm.height;
            ctx.fillStyle = '#0f1620';
            ctx.fillRect(0, 0, w, h);

            const scale = (w * 0.44) / city.worldHalfSize;
            const toX = (wx: number) => w / 2 + wx * scale;
            const toY = (wz: number) => h / 2 + wz * scale;

            ctx.fillStyle = '#334155';
            for (let i = -2; i <= 2; i++) {
              const pRoad = i * city.blockSpacing;
              const rw = city.roadWidth * scale;
              ctx.fillRect(toX(pRoad) - rw / 2, 0, rw, h);
              ctx.fillRect(0, toY(pRoad) - rw / 2, w, rw);
            }

            ctx.fillStyle = '#1e293b';
            for (const b of city.colliders) {
              ctx.fillRect(toX(b.minX), toY(b.minZ), (b.maxX - b.minX) * scale, (b.maxZ - b.minZ) * scale);
            }

            // Traffic dots
            ctx.fillStyle = '#fb923c';
            for (const tc of trafficRef.current?.cars ?? []) {
              if (!tc.group.visible) continue;
              ctx.fillRect(toX(tc.group.position.x) - 1.5, toY(tc.group.position.z) - 1.5, 3, 3);
            }

            // Player chevron
            ctx.save();
            ctx.translate(toX(p.x), toY(p.z));
            ctx.rotate(p.headingRad);
            ctx.fillStyle = '#d1fa61';
            ctx.beginPath();
            ctx.moveTo(0, -6);
            ctx.lineTo(4.5, 5);
            ctx.lineTo(0, 2.5);
            ctx.lineTo(-4.5, 5);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }
      }

      // Periodically persist distance & best speed to localStorage profile
      saveAcc += dt;
      if (saveAcc > 4.0 && p.distanceM - p.sessionSavedDistM > 5) {
        saveAcc = 0;
        const deltaKm = (p.distanceM - p.sessionSavedDistM) / 1000;
        p.sessionSavedDistM = p.distanceM;
        onUpdateProfile(prev => ({
          ...prev,
          totalDistanceKm: prev.totalDistanceKm + deltaKm,
          bestSpeedKmh: Math.max(prev.bestSpeedKmh, p.topSpeedKmh),
          xp: prev.xp + Math.round(deltaKm * 25),
          credits: prev.credits + Math.round(deltaKm * 40),
        }));
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      sound.dispose();
      weather.dispose();
      effects.dispose();
      controls.dispose();
      draco.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Rebuild City & Traffic on city change
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (cityRef.current) scene.remove(cityRef.current.group);
    if (trafficRef.current) scene.remove(trafficRef.current.group);

    const built = buildCity3D(activeCityId);
    scene.add(built.group);
    cityRef.current = built;

    const traffic = createTrafficSystem(built.blockSpacing, built.worldHalfSize);
    scene.add(traffic.group);
    trafficRef.current = traffic;

    physRef.current.x = 0;
    physRef.current.z = 22;
    physRef.current.vx = 0;
    physRef.current.vz = 0;
    physRef.current.headingRad = 0;

    const cfg = SKY_COLORS[settings.timeOfDay];
    built.windowMaterials.forEach(m => (m.emissiveIntensity = cfg.winI));
    built.lampBulbs.forEach(m => (m.emissiveIntensity = cfg.lampI));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCityId]);

  // 3. Apply Time of Day & Weather Fog
  useEffect(() => {
    const scene = sceneRef.current;
    const fog = fogRef.current;
    const sun = sunRef.current;
    const hemi = hemiRef.current;
    const renderer = rendererRef.current;
    const city = cityRef.current;
    const weather = weatherRef.current;
    if (!scene || !fog || !sun || !hemi || !renderer || !weather) return;

    const cfg = SKY_COLORS[settings.timeOfDay];
    const fm = weather.fogMultiplier(settings.weather);
    scene.background = new THREE.Color(cfg.bg);
    fog.color.setHex(cfg.fog);
    fog.near = cfg.fogNear * fm;
    fog.far = cfg.fogFar * fm;
    sun.color.setHex(cfg.sun);
    sun.intensity = cfg.sunI * (settings.weather === 'rain' ? 0.65 : 1);
    hemi.intensity = cfg.hemiI;
    renderer.toneMappingExposure = cfg.exposure;
    if (city) {
      city.windowMaterials.forEach(m => (m.emissiveIntensity = cfg.winI));
      city.lampBulbs.forEach(m => (m.emissiveIntensity = cfg.lampI));
    }
  }, [settings.timeOfDay, settings.weather]);

  // 4. Load & swap actual distinct GLB vehicle models
  useEffect(() => {
    const tilt = carTiltRef.current;
    const loader = gltfLoaderRef.current;
    if (!tilt || !loader) return;

    let cancelled = false;
    setModelError(null);

    const mountAsset = (asset: LoadedCarAsset) => {
      if (cancelled) return;
      if (activeAssetRef.current) tilt.remove(activeAssetRef.current.group);
      if (selectedBrand.paintable) asset.paintMaterials.forEach(m => m.color.set(selectedColor));
      tilt.add(asset.group);
      activeAssetRef.current = asset;
      setModelLoading(false);
    };

    const cached = assetCacheRef.current.get(selectedBrand.id);
    if (cached) {
      mountAsset(cached);
      return;
    }

    setModelLoading(true);
    loader.load(
      selectedBrand.modelUrl,
      gltf => {
        const root = gltf.scene;
        const wheels: THREE.Object3D[] = [];
        const paintMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial> = [];

        if (selectedBrand.id === 'ferrari') {
          const bodyMat = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(selectedColor),
            metalness: 0.72,
            roughness: 0.18,
            clearcoat: 1.0,
            clearcoatRoughness: 0.06,
          });
          paintMaterials.push(bodyMat);
          const body = root.getObjectByName('body') as THREE.Mesh | undefined;
          if (body) body.material = bodyMat;
          const glass = root.getObjectByName('glass') as THREE.Mesh | undefined;
          if (glass) {
            glass.material = new THREE.MeshPhysicalMaterial({
              color: 0x0f172a,
              metalness: 0.2,
              roughness: 0.08,
              transmission: 0.55,
              transparent: true,
              opacity: 0.86,
            });
          }
          ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach(n => {
            const w = root.getObjectByName(n);
            if (w) wheels.push(w);
          });
        } else if (selectedBrand.id === 'concept') {
          root.traverse(obj => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            mats.forEach(m => {
              if (m && (m.name === 'Paint 1 Carmine' || m.name === 'Paint 2 Carmine')) {
                const std = m as THREE.MeshStandardMaterial;
                if (!paintMaterials.includes(std)) paintMaterials.push(std);
              }
            });
          });
        } else if (selectedBrand.id === 'toycar') {
          root.traverse(obj => {
            const mesh = obj as THREE.Mesh;
            if (!mesh.isMesh) return;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            if (mats.some(m => m && m.name === 'Fabric')) mesh.visible = false;
          });
        } else if (selectedBrand.id === 'truck') {
          ['Wheels', 'Wheels.001'].forEach(n => {
            const w = root.getObjectByName(n);
            if (w) wheels.push(w);
          });
        }

        root.traverse(obj => {
          if ((obj as THREE.Mesh).isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        const asset: LoadedCarAsset = {
          group: normalizeModel(root, selectedBrand),
          wheels,
          paintMaterials,
        };
        assetCacheRef.current.set(selectedBrand.id, asset);
        mountAsset(asset);
      },
      undefined,
      err => {
        if (cancelled) return;
        console.error(`Failed to load ${selectedBrand.modelUrl}:`, err);
        setModelLoading(false);
        setModelError(`Failed to load ${selectedBrand.model}`);
      }
    );

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBrand]);

  useEffect(() => {
    if (!selectedBrand.paintable || !activeAssetRef.current) return;
    activeAssetRef.current.paintMaterials.forEach(m => m.color.set(selectedColor));
  }, [selectedColor, selectedBrand.paintable]);

  useEffect(() => {
    if (viewMode === 'garage' && cameraRef.current) {
      cameraRef.current.position.set(physRef.current.x + 6.2, 2.8, physRef.current.z + 6.4);
    }
  }, [viewMode]);

  const refuelAndRepair = () => {
    physRef.current.fuel = 100;
    physRef.current.damage = 0;
    physRef.current.nitro = 100;
    setToast('Vehicle refueled & repaired');
    window.setTimeout(() => setToast(null), 2000);
  };

  const resetPosition = () => {
    physRef.current.x = 0;
    physRef.current.z = 22;
    physRef.current.vx = 0;
    physRef.current.vz = 0;
    physRef.current.headingRad = 0;
    refuelAndRepair();
  };

  const setTouch = (key: keyof typeof physRef.current.touch, val: boolean) => {
    physRef.current.touch[key] = val;
  };

  const absSpeed = Math.round(Math.abs(hud.speedKmh));
  const rpmPct = Math.min(100, (absSpeed / selectedBrand.maxSpeedKmh) * 100);

  return (
    <div className="city3d-root">
      <div
        ref={containerRef}
        className={`city3d-canvas ${viewMode === 'garage' ? 'garage-cursor' : ''}`}
      />

      {modelLoading && (
        <div className="car-loading-pill">Loading {selectedBrand.brand} {selectedBrand.model}…</div>
      )}
      {modelError && <div className="car-loading-pill error">{modelError}</div>}
      {toast && (
        <div className="game-toast">
          <Trophy size={13} /> {toast}
        </div>
      )}

      {/* Minimal Top-Right Controls */}
      <div className="city3d-controls">
        <button type="button" className="vehicle-pill-btn" onClick={onOpenSettings}>
          <SlidersHorizontal size={13} />
          <span>{selectedBrand.brand} {selectedBrand.model}</span>
          <small>{settings.weather.toUpperCase()} · {settings.cameraView.toUpperCase()}</small>
        </button>
        {(hud.fuelPct < 40 || hud.damagePct > 25) && (
          <button type="button" className="icon-square-btn warn" onClick={refuelAndRepair} title="Refuel & Repair">
            <Wrench size={14} />
          </button>
        )}
        <button type="button" className="icon-square-btn" onClick={() => setPaused(p => !p)} title="Pause (Esc)">
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button type="button" className="icon-square-btn" onClick={resetPosition} title="Reset car">
          <RotateCcw size={14} />
        </button>
      </div>

      {/* Pause Overlay */}
      {paused && (
        <div className="pause-overlay">
          <div className="pause-card">
            <h2>PAUSED</h2>
            <p>{selectedBrand.brand} {selectedBrand.model} · {settings.physicsMode.toUpperCase()}</p>
            <div className="pause-actions">
              <button type="button" className="done-btn" onClick={() => setPaused(false)}>
                <Play size={14} /> RESUME
              </button>
              <button type="button" className="reset-btn" onClick={() => { setPaused(false); onOpenSettings(); }}>
                <SlidersHorizontal size={14} /> SETTINGS
              </button>
              <button type="button" className="reset-btn" onClick={() => { resetPosition(); setPaused(false); }}>
                <RotateCcw size={14} /> REPAIR & RESET
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bottom-Left Minimap + Hints */}
      {settings.showMinimap && (
        <div className="minimap-wrap">
          <canvas ref={minimapRef} width={128} height={128} className="minimap-canvas" />
          <div className="controls-hint city3d-hints">
            <span><kbd>WASD</kbd> Drive</span>
            <span><kbd>C</kbd> Cam</span>
            <span><kbd>H</kbd> Horn</span>
            <span><kbd>L</kbd> Lights</span>
            <span><kbd>P</kbd> Pause</span>
          </div>
        </div>
      )}

      {/* Bottom-Right Speedometer + Nitro + Fuel + Damage */}
      {settings.showSpeedometer && (
        <div className="speedo-panel">
          <div className="speedo-badges">
            {hud.boosting && (
              <span className="hud-badge boost"><Flame size={11} /> NITRO</span>
            )}
            {hud.drifting && <span className="hud-badge drift">DRIFT {hud.slipDeg}°</span>}
            <span className="hud-top">MAX {Math.round(hud.topSpeedKmh)} · {hud.distanceKm.toFixed(2)} km</span>
          </div>
          <div className="speedo-main">
            <span className="speed-num">{absSpeed}</span>
            <div className="speed-unit-col">
              <span className="gear-box">{hud.gear}</span>
              <span className="speed-unit">KM/H</span>
            </div>
          </div>
          <div className="rpm-bar">
            <div className={`rpm-fill ${hud.boosting ? 'boost' : ''}`} style={{ width: `${rpmPct}%` }} />
          </div>
          <div className="nitro-row">
            <span>NITRO</span>
            <div className="nitro-bar"><div className="nitro-fill" style={{ width: `${hud.nitroPct}%` }} /></div>
            <span>{Math.round(hud.nitroPct)}%</span>
          </div>
          <div className="nitro-row">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}><Fuel size={9} /> FUEL</span>
            <div className="nitro-bar">
              <div className="nitro-fill" style={{ width: `${hud.fuelPct}%`, background: hud.fuelPct < 25 ? '#ef4444' : '#d1fa61' }} />
            </div>
            <span>{Math.round(hud.fuelPct)}%</span>
          </div>
          {settings.damageEnabled && (
            <div className="nitro-row">
              <span>DMG</span>
              <div className="nitro-bar">
                <div className="nitro-fill" style={{ width: `${hud.damagePct}%`, background: '#f97316' }} />
              </div>
              <span>{Math.round(hud.damagePct)}%</span>
            </div>
          )}
        </div>
      )}

      {/* Mobile Touch Controls */}
      {viewMode === 'map' && (
        <div className="touch-pad" aria-label="Touch driving controls">
          <div className="touch-steer">
            <button type="button" onPointerDown={() => setTouch('left', true)} onPointerUp={() => setTouch('left', false)} onPointerLeave={() => setTouch('left', false)}>◀</button>
            <button type="button" onPointerDown={() => setTouch('right', true)} onPointerUp={() => setTouch('right', false)} onPointerLeave={() => setTouch('right', false)}>▶</button>
          </div>
          <div className="touch-pedals">
            <button type="button" className="pedal-boost" onPointerDown={() => setTouch('boost', true)} onPointerUp={() => setTouch('boost', false)} onPointerLeave={() => setTouch('boost', false)}>N</button>
            <button type="button" className="pedal-brake" onPointerDown={() => setTouch('down', true)} onPointerUp={() => setTouch('down', false)} onPointerLeave={() => setTouch('down', false)}>▼</button>
            <button type="button" className="pedal-gas" onPointerDown={() => setTouch('up', true)} onPointerUp={() => setTouch('up', false)} onPointerLeave={() => setTouch('up', false)}>▲</button>
          </div>
        </div>
      )}
    </div>
  );
};
