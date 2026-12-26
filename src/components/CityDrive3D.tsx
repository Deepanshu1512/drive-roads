import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Flame, Fuel, Pause, Play, RotateCcw, SlidersHorizontal, Trophy, Wrench } from 'lucide-react';
import type { CarBrandSpec } from '../data/cars';
import {
  ACHIEVEMENTS,
  type CameraView,
  type GameSettings,
  type PlayerProfile,
  type TimeOfDay,
} from '../types/gameState';
import {
  createInitialPhysicsState,
  stepVehiclePhysics,
  type VehiclePhysicsState,
} from '../physics/vehiclePhysics';
import {
  SURFACE_FRICTION,
  VEHICLE_PHYSICS_SPECS,
  type SurfaceType,
} from '../physics/vehicleSpecs';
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
  rpm: number;
  redlineRpm: number;
  surfaceLabel: string;
  frontLoadPct: number;
  slipDeg: number;
  nitroPct: number;
  fuelPct: number;
  damagePct: number;
  distanceKm: number;
  topSpeedKmh: number;
  boosting: boolean;
  drifting: boolean;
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

function detectSurface(
  x: number,
  z: number,
  weather: GameSettings['weather'],
  cityId: string,
  city: City3DResult | null
): SurfaceType {
  if (weather === 'snow') return 'snow';
  if (weather === 'rain') return 'wet';
  if (city) {
    // Check if near any N-S or E-W road corridor
    const halfRoad = city.roadWidth / 2 + 1.2;
    for (let i = -2; i <= 2; i++) {
      const roadCoord = i * city.blockSpacing;
      if (Math.abs(x - roadCoord) <= halfRoad || Math.abs(z - roadCoord) <= halfRoad) {
        return 'asphalt';
      }
    }
    return cityId === 'dubai' ? 'sand' : 'grass';
  }
  return 'asphalt';
}

const SKY_COLORS: Record<
  TimeOfDay,
  { bg: number; fog: number; fogNear: number; fogFar: number; sun: number; sunI: number; hemiI: number; winI: number; lampI: number; exposure: number }
> = {
  day: { bg: 0x8fd0ee, fog: 0xaadbf0, fogNear: 70, fogFar: 245, sun: 0xfff5dc, sunI: 1.85, hemiI: 1.05, winI: 0.14, lampI: 0.35, exposure: 1.1 },
  sunset: { bg: 0xe68b5a, fog: 0xea9d73, fogNear: 60, fogFar: 225, sun: 0xffa65e, sunI: 1.75, hemiI: 0.72, winI: 0.95, lampI: 1.65, exposure: 1.15 },
  night: { bg: 0x0c1424, fog: 0x111c33, fogNear: 48, fogFar: 185, sun: 0x8aa8e8, sunI: 0.45, hemiI: 0.38, winI: 1.75, lampI: 2.6, exposure: 1.12 },
};

const MODE_GRIP: Record<GameSettings['physicsMode'], number> = {
  arcade: 1.15,
  drift: 0.42,
  realistic: 1.0,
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
    gear: '1',
    rpm: 1000,
    redlineRpm: 9000,
    surfaceLabel: 'DRY ASPHALT',
    frontLoadPct: 50,
    slipDeg: 0,
    nitroPct: 100,
    fuelPct: 100,
    damagePct: 0,
    distanceKm: 0,
    topSpeedKmh: profile.bestSpeedKmh,
    boosting: false,
    drifting: false,
  });

  const simRef = useRef<{
    state: VehiclePhysicsState;
    nitro: number;
    fuel: number;
    damage: number;
    shake: number;
    distanceM: number;
    sessionSavedDistM: number;
    topSpeedKmh: number;
    keys: Set<string>;
    touch: { up: boolean; down: boolean; left: boolean; right: boolean; drift: boolean; boost: boolean };
    brand: CarBrandSpec;
    cityId: string;
    viewMode: ViewMode;
    settings: GameSettings;
    paused: boolean;
    unlocked: Set<string>;
  }>({
    state: createInitialPhysicsState(4.2, 22, 0),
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
    cityId: activeCityId,
    viewMode,
    settings,
    paused: false,
    unlocked: new Set<string>(profile.unlockedAchievements),
  });

  simRef.current.brand = selectedBrand;
  simRef.current.cityId = activeCityId;
  simRef.current.viewMode = viewMode;
  simRef.current.settings = settings;
  simRef.current.paused = paused;

  const unlockAchievement = (id: string) => {
    const p = simRef.current;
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

  useEffect(() => {
    soundRef.current?.start(settings.audioEnabled);
  }, [settings.audioEnabled]);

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

    // Photorealistic PBR reflections via RoomEnvironment + PMREMGenerator
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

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
    carPivot.position.set(simRef.current.state.x, 0.06, simRef.current.state.z);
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
        const cur = simRef.current.settings.cameraView;
        const next = CAM_ORDER[(CAM_ORDER.indexOf(cur) + 1) % CAM_ORDER.length];
        onUpdateSettings({ cameraView: next });
        return;
      }
      if (e.code === 'KeyL') {
        onUpdateSettings({ headlightsOn: !simRef.current.settings.headlightsOn });
        return;
      }
      simRef.current.keys.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => simRef.current.keys.delete(e.code);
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

      const sim = simRef.current;
      const st = sim.state;
      const s = sim.settings;
      if (sim.paused) {
        sound.update(0, false, false, false, s.audioVolume);
        renderer.render(scene, camera);
        return;
      }

      const spec = VEHICLE_PHYSICS_SPECS[sim.brand.id] ?? VEHICLE_PHYSICS_SPECS.ferrari;
      const keys = sim.keys;
      const hasFuel = !s.fuelEnabled || sim.fuel > 0.2;
      const throttle = ((keys.has('KeyW') || keys.has('ArrowUp') || sim.touch.up) && hasFuel) ? 1 : 0;
      const brake = (keys.has('KeyS') || keys.has('ArrowDown') || sim.touch.down) ? 1 : 0;
      const left = (keys.has('KeyA') || keys.has('ArrowLeft') || sim.touch.left) ? -1 : 0;
      const right = (keys.has('KeyD') || keys.has('ArrowRight') || sim.touch.right) ? 1 : 0;
      const handbrake = keys.has('Space') || sim.touch.drift;
      const wantsBoost = (keys.has('ShiftLeft') || keys.has('ShiftRight') || sim.touch.boost) && throttle > 0;
      const boosting = wantsBoost && sim.nitro > 1.5;

      if (boosting) {
        sim.nitro = Math.max(0, sim.nitro - dt * 28);
        unlockAchievement('nitro_burn');
      } else {
        sim.nitro = Math.min(100, sim.nitro + dt * 11);
      }

      if (s.fuelEnabled && throttle > 0 && sim.viewMode === 'map') {
        sim.fuel = Math.max(0, sim.fuel - dt * (boosting ? 1.8 : 0.6));
      }

      const city = cityRef.current;
      const surface = detectSurface(st.x, st.z, s.weather, sim.cityId, city);

      let event = { shifted: false, surface, isDrifting: false, isBraking: false };

      if (sim.viewMode === 'map') {
        const prevX = st.x;
        const prevZ = st.z;

        event = stepVehiclePhysics(
          st,
          spec,
          {
            throttle,
            brake,
            steer: left + right,
            handbrake,
            boost: boosting,
            surface,
            gripMultiplier: s.tireGrip,
            steerSensitivity: s.steerSensitivity,
            modeGripFactor: MODE_GRIP[s.physicsMode],
            damagePenalty: s.damageEnabled ? 1 - (sim.damage / 100) * 0.28 : 1,
          },
          dt
        );

        if (event.shifted) sound.triggerShift();

        // Building & world-bound collision resolution
        if (city) {
          const bound = city.worldHalfSize - 2.5;
          if (st.x < -bound || st.x > bound) {
            const impact = Math.abs(st.vx);
            st.x = Math.max(-bound, Math.min(bound, st.x));
            st.vx *= -0.35;
            if (impact > 4 && s.cameraShake) sim.shake = Math.min(1, impact / 22);
            if (impact > 6 && s.damageEnabled) sim.damage = Math.min(100, sim.damage + impact * 0.25);
          }
          if (st.z < -bound || st.z > bound) {
            const impact = Math.abs(st.vz);
            st.z = Math.max(-bound, Math.min(bound, st.z));
            st.vz *= -0.35;
            if (impact > 4 && s.cameraShake) sim.shake = Math.min(1, impact / 22);
            if (impact > 6 && s.damageEnabled) sim.damage = Math.min(100, sim.damage + impact * 0.25);
          }

          const carRad = sim.brand.id === 'truck' ? 2.1 : 1.65;
          for (const box of city.colliders) {
            if (
              st.x + carRad > box.minX &&
              st.x - carRad < box.maxX &&
              st.z + carRad > box.minZ &&
              st.z - carRad < box.maxZ
            ) {
              const overlapL = st.x + carRad - box.minX;
              const overlapR = box.maxX - (st.x - carRad);
              const overlapT = st.z + carRad - box.minZ;
              const overlapB = box.maxZ - (st.z - carRad);
              const minOverlap = Math.min(overlapL, overlapR, overlapT, overlapB);
              let impact = 0;
              if (minOverlap === overlapL) {
                st.x = box.minX - carRad;
                impact = Math.abs(st.vx);
                st.vx *= -0.38;
                st.vz *= 0.85;
              } else if (minOverlap === overlapR) {
                st.x = box.maxX + carRad;
                impact = Math.abs(st.vx);
                st.vx *= -0.38;
                st.vz *= 0.85;
              } else if (minOverlap === overlapT) {
                st.z = box.minZ - carRad;
                impact = Math.abs(st.vz);
                st.vz *= -0.38;
                st.vx *= 0.85;
              } else {
                st.z = box.maxZ + carRad;
                impact = Math.abs(st.vz);
                st.vz *= -0.38;
                st.vx *= 0.85;
              }
              if (impact > 4 && s.cameraShake) sim.shake = Math.min(1, sim.shake + impact / 20);
              if (impact > 6 && s.damageEnabled) sim.damage = Math.min(100, sim.damage + impact * 0.3);
            }
          }

          const hitCar = trafficRef.current?.update(dt, st.x, st.z, city.worldHalfSize, s.trafficDensity);
          if (hitCar) {
            const impact = st.speedMs;
            st.vx *= -0.45;
            st.vz *= -0.45;
            if (s.cameraShake) sim.shake = Math.min(1, 0.55 + impact / 25);
            if (s.damageEnabled) sim.damage = Math.min(100, sim.damage + 4);
          }
        }

        sim.distanceM += Math.hypot(st.x - prevX, st.z - prevZ);
        const speedKmh = st.speedMs * 3.6;
        if (speedKmh > sim.topSpeedKmh) sim.topSpeedKmh = speedKmh;
        if (speedKmh >= 200) unlockAchievement('speed_200');
        if (sim.distanceM >= 1000) unlockAchievement('first_km');
        if (s.timeOfDay === 'night' && speedKmh > 10) unlockAchievement('night_rider');
        if (event.isDrifting && st.slipDeg >= 30) unlockAchievement('drifter');

        // Apply separated physical state to visual 3D rig
        carPivot.position.set(st.x, 0.06, st.z);
        carPivot.rotation.y = -st.headingRad;
        carTilt.rotation.x = st.pitchRad;
        carTilt.rotation.z = st.rollRad;

        const asset = activeAssetRef.current;
        if (asset) {
          for (const w of asset.wheels) {
            w.rotation.x = st.wheelAngleRad;
          }
        }

        // Camera rig driven by speed & physics
        const nFwdX = Math.sin(st.headingRad);
        const nFwdZ = -Math.cos(st.headingRad);
        sim.shake = Math.max(0, sim.shake - dt * 2.8);
        const shakeAmt = s.cameraShake ? sim.shake * 0.45 : 0;
        const shakeX = (Math.random() - 0.5) * shakeAmt;
        const shakeY = (Math.random() - 0.5) * shakeAmt;

        if (s.cameraView === 'hood') {
          camera.position.set(st.x + nFwdX * 0.65 + shakeX * 0.3, 1.55 + shakeY * 0.3, st.z + nFwdZ * 0.65);
          camera.lookAt(st.x + nFwdX * 22, 1.3, st.z + nFwdZ * 22);
        } else if (s.cameraView === 'roof') {
          camera.position.lerp(new THREE.Vector3(st.x - nFwdX * 14, 15.5, st.z - nFwdZ * 14), Math.min(dt * 6, 1));
          camera.lookAt(st.x + nFwdX * 4, 0.8, st.z + nFwdZ * 4);
        } else {
          const camBack = s.cameraDistance + Math.min(2.5, st.speedMs * 0.038);
          camera.position.lerp(
            new THREE.Vector3(
              st.x - nFwdX * camBack + shakeX,
              3.9 + s.cameraDistance * 0.08 + shakeY,
              st.z - nFwdZ * camBack
            ),
            Math.min(dt * 7.5, 1)
          );
          camera.lookAt(st.x + nFwdX * 8, 1.35, st.z + nFwdZ * 8);
        }

        const targetFov = 50 + Math.min(15, (speedKmh / 260) * 12) + (boosting ? 6 : 0);
        camera.fov += (targetFov - camera.fov) * Math.min(dt * 6, 1);
        camera.updateProjectionMatrix();
        controls.enabled = false;
      } else {
        controls.enabled = true;
        carPivot.rotation.y += dt * 0.28;
        carTilt.rotation.set(0, 0, 0);
        controls.target.set(st.x, 1.0, st.z);
        controls.update();
      }

      effects.update({
        dt,
        carPos: carPivot.position,
        headingRad: st.headingRad,
        speedMs: st.speedMs,
        boosting,
        braking: event.isBraking,
        drifting: event.isDrifting,
        isNightOrSunset: s.headlightsOn && s.timeOfDay !== 'day',
      });

      weather.update(dt, carPivot.position, s.weather);
      sound.update(
        (st.rpm - spec.idleRpm) / Math.max(spec.redlineRpm - spec.idleRpm, 1),
        throttle > 0,
        event.isDrifting,
        boosting,
        s.audioVolume
      );

      renderer.render(scene, camera);

      hudAcc += dt;
      if (hudAcc > 0.065) {
        hudAcc = 0;
        setHud({
          speedKmh: st.speedMs * 3.6,
          gear: st.gear === -1 ? 'R' : st.gear === 0 ? 'N' : String(st.gear),
          rpm: Math.round(st.rpm),
          redlineRpm: spec.redlineRpm,
          surfaceLabel: SURFACE_FRICTION[surface].label,
          frontLoadPct: Math.round(st.frontLoadRatio * 100),
          slipDeg: Math.round(st.slipDeg),
          nitroPct: sim.nitro,
          fuelPct: sim.fuel,
          damagePct: sim.damage,
          distanceKm: sim.distanceM / 1000,
          topSpeedKmh: sim.topSpeedKmh,
          boosting: boosting && st.speedMs > 1.5,
          drifting: event.isDrifting,
        });

        const mm = minimapRef.current;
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
            ctx.fillStyle = '#fb923c';
            for (const tc of trafficRef.current?.cars ?? []) {
              if (!tc.group.visible) continue;
              ctx.fillRect(toX(tc.group.position.x) - 1.5, toY(tc.group.position.z) - 1.5, 3, 3);
            }
            ctx.save();
            ctx.translate(toX(st.x), toY(st.z));
            ctx.rotate(st.headingRad);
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

      saveAcc += dt;
      if (saveAcc > 4.0 && sim.distanceM - sim.sessionSavedDistM > 5) {
        saveAcc = 0;
        const deltaKm = (sim.distanceM - sim.sessionSavedDistM) / 1000;
        sim.sessionSavedDistM = sim.distanceM;
        onUpdateProfile(prev => ({
          ...prev,
          totalDistanceKm: prev.totalDistanceKm + deltaKm,
          bestSpeedKmh: Math.max(prev.bestSpeedKmh, sim.topSpeedKmh),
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
      pmrem.dispose();
      envTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

    simRef.current.state = createInitialPhysicsState(4.2, 22, 0);
    const cfg = SKY_COLORS[settings.timeOfDay];
    built.windowMaterials.forEach(m => (m.emissiveIntensity = cfg.winI));
    built.lampBulbs.forEach(m => (m.emissiveIntensity = cfg.lampI));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCityId]);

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
            roughness: 0.16,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
            envMapIntensity: 1.35,
          });
          paintMaterials.push(bodyMat);
          const body = root.getObjectByName('body') as THREE.Mesh | undefined;
          if (body) body.material = bodyMat;
          const glass = root.getObjectByName('glass') as THREE.Mesh | undefined;
          if (glass) {
            glass.material = new THREE.MeshPhysicalMaterial({
              color: 0x0f172a,
              metalness: 0.2,
              roughness: 0.06,
              transmission: 0.55,
              transparent: true,
              opacity: 0.86,
              envMapIntensity: 1.6,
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
      cameraRef.current.position.set(simRef.current.state.x + 6.2, 2.8, simRef.current.state.z + 6.4);
    }
  }, [viewMode]);

  const refuelAndRepair = () => {
    simRef.current.fuel = 100;
    simRef.current.damage = 0;
    simRef.current.nitro = 100;
    setToast('Vehicle refueled & repaired');
    window.setTimeout(() => setToast(null), 2000);
  };

  const resetPosition = () => {
    simRef.current.state = createInitialPhysicsState(4.2, 22, 0);
    refuelAndRepair();
  };

  const setTouch = (key: keyof typeof simRef.current.touch, val: boolean) => {
    simRef.current.touch[key] = val;
  };

  const absSpeed = Math.round(Math.abs(hud.speedKmh));
  const rpmPct = Math.min(100, (hud.rpm / Math.max(hud.redlineRpm, 1)) * 100);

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

      <div className="city3d-controls">
        <button type="button" className="vehicle-pill-btn" onClick={onOpenSettings}>
          <SlidersHorizontal size={13} />
          <span>{selectedBrand.brand} {selectedBrand.model}</span>
          <small>{hud.surfaceLabel}</small>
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

      {settings.showMinimap && (
        <div className="minimap-wrap">
          <canvas ref={minimapRef} width={128} height={128} className="minimap-canvas" />
          <div className="controls-hint city3d-hints">
            <span><kbd>WASD</kbd> Drive</span>
            <span><kbd>C</kbd> Cam</span>
            <span><kbd>H</kbd> Horn</span>
            <span><kbd>L</kbd> Lights</span>
          </div>
        </div>
      )}

      {settings.showSpeedometer && (
        <div className="speedo-panel">
          <div className="speedo-badges">
            {hud.boosting && (
              <span className="hud-badge boost"><Flame size={11} /> NITRO</span>
            )}
            {hud.drifting && <span className="hud-badge drift">DRIFT {hud.slipDeg}°</span>}
            <span className="hud-top">{hud.rpm} RPM · F{hud.frontLoadPct}/R{100 - hud.frontLoadPct}</span>
          </div>
          <div className="speedo-main">
            <span className="speed-num">{absSpeed}</span>
            <div className="speed-unit-col">
              <span className="gear-box">{hud.gear}</span>
              <span className="speed-unit">KM/H</span>
            </div>
          </div>
          <div className="rpm-bar">
            <div className={`rpm-fill ${rpmPct > 86 || hud.boosting ? 'boost' : ''}`} style={{ width: `${rpmPct}%` }} />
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
