import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Flame, Fuel, MapPin, Navigation, Pause, Play, RotateCcw, SlidersHorizontal, Trophy, Wrench } from 'lucide-react';
import type { CarBrandSpec } from '../data/cars';
import type { SpawnTarget } from '../App';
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
  createInitialSuspensionState,
  stepFourWheelSuspension,
} from '../physics/suspensionPhysics';
import { VEHICLE_PHYSICS_SPECS, SURFACE_FRICTION, type SurfaceType } from '../physics/vehicleSpecs';
import { loadElevationGrid } from '../world/demTerrain';
import { fetchOsmWorldData } from '../world/osmOverpass';
import { buildRealWorldScene, type BuiltRealWorld, type RouteResult } from '../world/realWorldBuilder';
import { localToLatLng } from '../world/geo';
import {
  DEFAULT_STREAMING_CONFIG,
  updateStreamingPlan,
} from '../world/worldStreaming';
import {
  computeAckermannAngles,
  computeVisualWheelOffsetY,
  stepWheelAngularVelocity,
} from '../physics/wheelKinematics';
import { buildHierarchicalWheelRig, type VehicleWheelRig } from '../three/wheelRig';
import { createSphericalOrbitController } from '../three/orbitCameraController';
import { createCarEffects, type CarEffectsSystem } from '../three/carEffects3D';
import { createWeatherSystem, type WeatherSystem } from '../three/weather3D';
import { createSkyAtmosphere, type SkyAtmosphereSystem } from '../three/skyAtmosphere3D';
import { createContactShadowTexture } from '../three/proceduralTextures';
import { GRAPHICS_PROFILES } from '../three/graphicsQuality';
import { EngineSound } from '../audio/engineSound';
import type { ViewMode } from './HeaderOverlay';
import './CityDrive3D.css';

interface CityDrive3DProps {
  selectedBrand: CarBrandSpec;
  selectedColor: string;
  viewMode: ViewMode;
  spawnTarget: SpawnTarget;
  settings: GameSettings;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  profile: PlayerProfile;
  onUpdateProfile: React.Dispatch<React.SetStateAction<PlayerProfile>>;
  onOpenSettings: () => void;
  onOpenOsmMap: () => void;
}

interface LoadedCarAsset {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  frontWheels: THREE.Object3D[];
  wheelRig: VehicleWheelRig | null;
  paintMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>;
}

interface HudState {
  speedKmh: number;
  gear: string;
  rpm: number;
  redlineRpm: number;
  roadName: string;
  surfaceLabel: string;
  groundedWheels: number;
  airborne: boolean;
  absActive: boolean;
  lat: number;
  lng: number;
  elevationM: number;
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

const SKY_COLORS: Record<
  TimeOfDay,
  { bg: number; fog: number; fogNear: number; fogFar: number; sun: number; sunI: number; hemiI: number; winI: number; exposure: number }
> = {
  day: { bg: 0x8fd0ee, fog: 0xaadbf0, fogNear: 120, fogFar: 520, sun: 0xfff5dc, sunI: 1.9, hemiI: 1.1, winI: 0.04, exposure: 1.1 },
  sunset: { bg: 0xe68b5a, fog: 0xea9d73, fogNear: 100, fogFar: 460, sun: 0xffa65e, sunI: 1.75, hemiI: 0.78, winI: 0.4, exposure: 1.14 },
  night: { bg: 0x0c1424, fog: 0x111c33, fogNear: 75, fogFar: 320, sun: 0x8aa8e8, sunI: 0.5, hemiI: 0.42, winI: 0.85, exposure: 1.12 },
};

const MODE_GRIP: Record<GameSettings['physicsMode'], number> = {
  arcade: 1.15,
  drift: 0.42,
  realistic: 1.0,
};

const CAM_ORDER: CameraView[] = ['chase', 'close', 'hood', 'roof', 'cinematic'];

export const CityDrive3D: React.FC<CityDrive3DProps> = ({
  selectedBrand,
  selectedColor,
  viewMode,
  spawnTarget,
  settings,
  onUpdateSettings,
  profile,
  onUpdateProfile,
  onOpenSettings,
  onOpenOsmMap,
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

  const worldRef = useRef<BuiltRealWorld | null>(null);
  const routeGroupRef = useRef<THREE.Group | null>(null);
  const activeRouteRef = useRef<RouteResult | null>(null);
  const effectsRef = useRef<CarEffectsSystem | null>(null);
  const weatherRef = useRef<WeatherSystem | null>(null);
  const skyRef = useRef<SkyAtmosphereSystem | null>(null);
  const soundRef = useRef<EngineSound | null>(null);

  const carPivotRef = useRef<THREE.Group | null>(null);
  const carTiltRef = useRef<THREE.Group | null>(null);
  const activeAssetRef = useRef<LoadedCarAsset | null>(null);
  const assetCacheRef = useRef<Map<string, LoadedCarAsset>>(new Map());
  const gltfLoaderRef = useRef<GLTFLoader | null>(null);

  const [paused, setPaused] = useState(false);
  const [worldStatus, setWorldStatus] = useState<string | null>('Loading real OpenStreetMap world…');
  const [worldError, setWorldError] = useState<string | null>(null);
  const [worldStats, setWorldStats] = useState<{ roads: number; buildings: number; baseElev: number } | null>(null);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [routeDistanceM, setRouteDistanceM] = useState<number | null>(null);

  const [hud, setHud] = useState<HudState>({
    speedKmh: 0,
    gear: '1',
    rpm: 1000,
    redlineRpm: 9000,
    roadName: spawnTarget.label,
    surfaceLabel: SURFACE_FRICTION.asphalt.label,
    groundedWheels: 4,
    airborne: false,
    absActive: false,
    lat: spawnTarget.lat,
    lng: spawnTarget.lng,
    elevationM: 0,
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

  const simRef = useRef({
    state: createInitialPhysicsState(0, 0, 0),
    suspension: createInitialSuspensionState(0, 0.24),
    streamingQueued: 0,
    shiftRequest: 0 as -1 | 0 | 1,
    cinematicAngle: 0,
    baseElevationM: 0,
    roadName: spawnTarget.label,
    surface: 'asphalt' as SurfaceType,
    slopePitch: 0,
    slopeRoll: 0,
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

  simRef.current.brand = selectedBrand;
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

  // 1. Initialize Three.js Scene & Loop
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const cfg = SKY_COLORS[settings.timeOfDay];
    const gfx = GRAPHICS_PROFILES[settings.graphicsQuality] ?? GRAPHICS_PROFILES.high;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(cfg.bg);
    const fog = new THREE.Fog(cfg.fog, cfg.fogNear * gfx.fogDensityScale, cfg.fogFar * gfx.fogDensityScale);
    scene.fog = fog;
    sceneRef.current = scene;
    fogRef.current = fog;

    const sky = createSkyAtmosphere();
    scene.add(sky.mesh);
    skyRef.current = sky;

    const camera = new THREE.PerspectiveCamera(
      50,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.3,
      gfx.cameraFar
    );
    camera.position.set(0, 6, 16);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, gfx.pixelRatioCap));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = gfx.shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMappingExposure = cfg.exposure;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x3b4d3f, cfg.hemiI);
    scene.add(hemi);
    hemiRef.current = hemi;

    const sun = new THREE.DirectionalLight(cfg.sun, cfg.sunI);
    sun.position.set(-140, 180, 110);
    sun.castShadow = gfx.shadowsEnabled;
    sun.shadow.mapSize.width = gfx.shadowMapSize;
    sun.shadow.mapSize.height = gfx.shadowMapSize;
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 600;
    sun.shadow.camera.left = -160;
    sun.shadow.camera.right = 160;
    sun.shadow.camera.top = 160;
    sun.shadow.camera.bottom = -160;
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    scene.add(sun.target);
    sunRef.current = sun;

    const carPivot = new THREE.Group();
    const carTilt = new THREE.Group();
    carPivot.add(carTilt);

    // Grounded soft ambient-occlusion contact shadow disc beneath vehicle
    const contactShadowTex = createContactShadowTexture();
    const contactShadowGeo = new THREE.PlaneGeometry(3.2, 5.6);
    contactShadowGeo.rotateX(-Math.PI / 2);
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
    contactShadow.position.y = 0.06;
    carPivot.add(contactShadow);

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

    const routeGroup = new THREE.Group();
    scene.add(routeGroup);
    routeGroupRef.current = routeGroup;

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
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 4.2;
    controls.maxDistance = 24;
    controls.enabled = false;
    controlsRef.current = controls;

    const sphericalOrbit = createSphericalOrbitController(renderer.domElement);
    const orbitTarget = new THREE.Vector3();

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
        onUpdateSettings({ cameraView: CAM_ORDER[(CAM_ORDER.indexOf(cur) + 1) % CAM_ORDER.length] });
        return;
      }
      if (e.code === 'KeyL') {
        onUpdateSettings({ headlightsOn: !simRef.current.settings.headlightsOn });
        return;
      }
      if (e.code === 'KeyE' || e.code === 'BracketRight') {
        simRef.current.shiftRequest = 1;
        return;
      }
      if (e.code === 'KeyQ' || e.code === 'BracketLeft') {
        simRef.current.shiftRequest = -1;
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

      const world = worldRef.current;
      const centerSurf = world ? world.sampleSurface(st.x, st.z, sim.suspension.bodyY) : null;
      const baseSurface = centerSurf ? centerSurf.surfaceType : 'asphalt';
      const surface: SurfaceType =
        s.weather === 'snow'
          ? 'snow'
          : baseSurface === 'sand'
            ? 'sand'
            : baseSurface === 'grass'
              ? 'grass'
              : s.weather === 'rain'
                ? 'wet'
                : 'asphalt';
      sim.surface = surface;
      if (world && sim.viewMode === 'map') {
        const prefix = centerSurf?.elevated ? 'Bridge · ' : '';
        sim.roadName = centerSurf ? `${prefix}${centerSurf.roadName}` : 'Off-Road';
      }

      let groundY = sim.suspension.bodyY;
      let event: { shifted: boolean; surface: SurfaceType; isDrifting: boolean; isBraking: boolean } = {
        shifted: false,
        surface,
        isDrifting: false,
        isBraking: false,
      };

      if (sim.viewMode === 'map') {
        const prevX = st.x;
        const prevZ = st.z;

        const shiftReq = sim.shiftRequest;
        sim.shiftRequest = 0;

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
            manualTransmission: s.manualTransmission,
            shiftRequest: shiftReq,
            absEnabled: s.absEnabled,
          },
          dt
        );

        if (event.shifted) sound.triggerShift();

        if (world) {
          const bound = world.worldHalfSize - 12;
          st.x = Math.max(-bound, Math.min(bound, st.x));
          st.z = Math.max(-bound, Math.min(bound, st.z));

          // Real OpenStreetMap building collision resolution with rebound & damage
          const hit = world.resolveBuildingCollision(st.x, st.z, 1.85);
          if (hit.hit) {
            st.x += hit.pushX;
            st.z += hit.pushZ;
            const vn = st.vx * hit.normalX + st.vz * hit.normalZ;
            if (vn < 0) {
              const impactSpeed = -vn;
              const restitution = 0.35;
              st.vx -= (1 + restitution) * vn * hit.normalX;
              st.vz -= (1 + restitution) * vn * hit.normalZ;
              st.vx *= 0.72;
              st.vz *= 0.72;
              if (impactSpeed > 4.0) {
                sim.shake = Math.min(0.65, sim.shake + (impactSpeed / 30) * 0.45);
                if (s.damageEnabled) {
                  sim.damage = Math.min(100, sim.damage + impactSpeed * 0.85);
                }
              }
            }
          }

          // Four-wheel authoritative surface contact + suspension + airborne/landing physics
          stepFourWheelSuspension(
            sim.suspension,
            { x: st.x, z: st.z, headingRad: st.headingRad },
            {
              wheelbaseM: spec.wheelbaseM,
              trackWidthM: spec.trackWidthM,
              restLengthM: 0.24,
              maxTravelM: 0.34,
              springStiffness: 68 * (spec.suspensionStiffnessN / 65000),
              damperStrength: 13 * spec.suspensionDamping,
            },
            world.sampleSurface,
            dt
          );

          groundY = sim.suspension.bodyY;
          sim.slopePitch = sim.suspension.pitchRad;
          sim.slopeRoll = sim.suspension.rollRad;

          if (sim.suspension.lastLandingImpulse > 3.0) {
            sim.shake = Math.min(0.42, sim.shake + sim.suspension.lastLandingImpulse * 0.04);
          }

          // Streaming lookahead telemetry (active single-tile prototype; multi-tile fetch pending)
          const plan = updateStreamingPlan(
            world.origin,
            st.x,
            st.z,
            st.vx,
            st.vz,
            new Set<string>(),
            [],
            DEFAULT_STREAMING_CONFIG
          );
          sim.streamingQueued = plan.toLoad.length;
        }

        sim.distanceM += Math.hypot(st.x - prevX, st.z - prevZ);
        const speedKmh = st.speedMs * 3.6;
        if (speedKmh > sim.topSpeedKmh) sim.topSpeedKmh = speedKmh;
        if (speedKmh >= 200) unlockAchievement('speed_200');
        if (sim.distanceM >= 1000) unlockAchievement('first_km');
        if (s.timeOfDay === 'night' && speedKmh > 10) unlockAchievement('night_rider');
        if (event.isDrifting && st.slipDeg >= 30) unlockAchievement('drifter');

        // Live GPS route arrival check
        const activeRoute = activeRouteRef.current;
        if (activeRoute && activeRoute.found && activeRoute.points.length > 0) {
          const dest = activeRoute.points[activeRoute.points.length - 1];
          const distToDest = Math.hypot(dest.x - st.x, dest.z - st.z);
          if (distToDest < 18) {
            activeRouteRef.current = null;
            if (routeGroupRef.current) {
              while (routeGroupRef.current.children.length > 0) {
                routeGroupRef.current.remove(routeGroupRef.current.children[0]);
              }
            }
            setRouteDistanceM(null);
            setToast('Destination reached! (+150 XP, +300 CR)');
            window.setTimeout(() => setToast(null), 3500);
            onUpdateProfile(prev => ({ ...prev, xp: prev.xp + 150, credits: prev.credits + 300 }));
          }
        }

        // Seat vehicle directly on real DEM terrain height with slope + suspension tilt
        carPivot.position.set(st.x, groundY, st.z);
        carPivot.rotation.y = -st.headingRad;
        carTilt.rotation.x = sim.slopePitch + st.pitchRad;
        carTilt.rotation.z = sim.slopeRoll + st.rollRad;

        // Keep directional sunlight shadow frustum aligned to active time-of-day sun direction
        const sunDir = sky.getSunDirection(s.timeOfDay);
        sun.target.position.set(st.x, groundY, st.z);
        sun.position.set(st.x + sunDir.x * 220, groundY + sunDir.y * 220, st.z + sunDir.z * 220);

        const asset = activeAssetRef.current;
        if (asset) {
          const ack = computeAckermannAngles(st.frontSteerRad, spec.wheelbaseM, spec.trackWidthM);
          const { angleRad } = stepWheelAngularVelocity(
            st.wheelAngleRad,
            st.speedMs * Math.sign(st.vx * Math.sin(st.headingRad) + st.vz * -Math.cos(st.headingRad) || 1),
            spec.wheelRadiusM,
            0 // physics already stepped angle; keep angular helper pure for rig sync
          );
          void angleRad;
          if (asset.wheelRig) {
            const restComp = 0.09;
            const suspOffsetsY: [number, number, number, number] = [
              computeVisualWheelOffsetY(sim.suspension.wheels[0].compression, restComp),
              computeVisualWheelOffsetY(sim.suspension.wheels[1].compression, restComp),
              computeVisualWheelOffsetY(sim.suspension.wheels[2].compression, restComp),
              computeVisualWheelOffsetY(sim.suspension.wheels[3].compression, restComp),
            ];
            asset.wheelRig.update({
              leftSteerRad: ack.leftRad,
              rightSteerRad: ack.rightRad,
              wheelAngleRad: st.wheelAngleRad,
              suspOffsetsY,
              camberRad: Math.max(-0.06, Math.min(0.06, st.latAccelMs2 * 0.004)),
            });
          } else {
            for (const w of asset.wheels) {
              w.rotation.x = st.wheelAngleRad;
            }
            for (const fw of asset.frontWheels) {
              fw.rotation.order = 'YXZ';
              fw.rotation.y = -ack.leftRad;
            }
          }
        }

        // Camera follow (5 perspectives with smooth speed/acceleration feel)
        const nFwdX = Math.sin(st.headingRad);
        const nFwdZ = -Math.cos(st.headingRad);
        const accelOffset = Math.max(-0.55, Math.min(0.85, st.longAccelMs2 * 0.045));

        if (s.cameraView === 'hood') {
          camera.position.set(st.x + nFwdX * 0.65, groundY + 1.55, st.z + nFwdZ * 0.65);
          camera.lookAt(st.x + nFwdX * 22, groundY + 1.25, st.z + nFwdZ * 22);
        } else if (s.cameraView === 'roof') {
          camera.position.lerp(new THREE.Vector3(st.x - nFwdX * 16, groundY + 18, st.z - nFwdZ * 16), Math.min(dt * 6, 1));
          camera.lookAt(st.x + nFwdX * 4, groundY + 0.8, st.z + nFwdZ * 4);
        } else if (s.cameraView === 'close') {
          const camBack = 5.6 + accelOffset + Math.min(1.4, st.speedMs * 0.022);
          camera.position.lerp(
            new THREE.Vector3(st.x - nFwdX * camBack, groundY + 2.35, st.z - nFwdZ * camBack),
            Math.min(dt * 9.5, 1)
          );
          camera.lookAt(st.x + nFwdX * 7, groundY + 1.15, st.z + nFwdZ * 7);
        } else if (s.cameraView === 'cinematic') {
          sim.cinematicAngle += dt * 0.35;
          const r = 8.5 + Math.min(2.5, st.speedMs * 0.03);
          const ang = -st.headingRad + Math.sin(sim.cinematicAngle) * 1.15 + Math.PI;
          camera.position.lerp(
            new THREE.Vector3(st.x + Math.sin(ang) * r, groundY + 3.0 + Math.sin(sim.cinematicAngle * 0.6) * 0.6, st.z + Math.cos(ang) * r),
            Math.min(dt * 4.5, 1)
          );
          camera.lookAt(st.x + nFwdX * 2, groundY + 1.0, st.z + nFwdZ * 2);
        } else if (sphericalOrbit.isDragging && (s.cameraView === 'chase' || s.cameraView === 'close')) {
          // User drag-orbits freely around moving car with terrain floor clamp
          orbitTarget.set(st.x, groundY + 1.25, st.z);
          sphericalOrbit.update({
            dt,
            camera,
            target: orbitTarget,
            sampleFloorY: world ? (x, z) => world.sampleHeight(x, z) : undefined,
          });
        } else {
          const camBack = s.cameraDistance + accelOffset + Math.min(2.5, st.speedMs * 0.038);
          camera.position.lerp(
            new THREE.Vector3(
              st.x - nFwdX * camBack,
              groundY + 3.9 + s.cameraDistance * 0.08,
              st.z - nFwdZ * camBack
            ),
            Math.min(dt * 7.5, 1)
          );
          camera.lookAt(st.x + nFwdX * 8, groundY + 1.35, st.z + nFwdZ * 8);
        }

        if (s.cameraShake && sim.shake > 0.005) {
          camera.position.x += (Math.random() - 0.5) * sim.shake;
          camera.position.y += (Math.random() - 0.5) * sim.shake * 0.7;
          sim.shake = Math.max(0, sim.shake - dt * 2.2);
        } else {
          sim.shake = 0;
        }

        const targetFov = 50 + Math.min(15, (speedKmh / 260) * 12) + (boosting ? 6 : 0);
        camera.fov += (targetFov - camera.fov) * Math.min(dt * 6, 1);
        camera.updateProjectionMatrix();
        controls.enabled = false;
      } else {
        groundY = world ? world.sampleHeight(st.x, st.z) + 0.22 : 0.2;
        carPivot.position.set(st.x, groundY, st.z);
        controls.enabled = true;
        carPivot.rotation.y += dt * 0.28;
        carTilt.rotation.set(0, 0, 0);
        controls.target.set(st.x, groundY + 1.0, st.z);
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
      const activeGfx = GRAPHICS_PROFILES[s.graphicsQuality] ?? GRAPHICS_PROFILES.high;
      sky.update({
        dt,
        cameraPos: camera.position,
        timeOfDay: s.timeOfDay,
        weather: s.weather,
        cloudsEnabled: activeGfx.cloudsEnabled,
      });
      sound.update(
        (st.rpm - spec.idleRpm) / Math.max(spec.redlineRpm - spec.idleRpm, 1),
        throttle > 0,
        event.isDrifting,
        boosting,
        s.audioVolume,
        { speedMs: st.speedMs, interiorMuffle: s.cameraView === 'hood' }
      );

      renderer.render(scene, camera);

      hudAcc += dt;
      if (hudAcc > 0.065) {
        hudAcc = 0;
        const geo = world ? localToLatLng(world.origin, st.x, st.z) : { lat: spawnTarget.lat, lng: spawnTarget.lng };
        setHud({
          speedKmh: st.speedMs * 3.6,
          gear: st.gear === -1 ? 'R' : st.gear === 0 ? 'N' : String(st.gear),
          rpm: Math.round(st.rpm),
          redlineRpm: spec.redlineRpm,
          roadName: sim.roadName,
          surfaceLabel: SURFACE_FRICTION[sim.surface].label,
          groundedWheels: sim.suspension.groundedWheels,
          airborne: sim.suspension.airborne,
          absActive: st.absActive,
          lat: geo.lat,
          lng: geo.lng,
          elevationM: Math.round(sim.baseElevationM + groundY),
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

        // Draw real OpenStreetMap roads & buildings on the minimap!
        const mm = minimapRef.current;
        if (mm && world && s.showMinimap) {
          const ctx = mm.getContext('2d');
          if (ctx) {
            const w = mm.width;
            const h = mm.height;
            ctx.fillStyle = '#0f1620';
            ctx.fillRect(0, 0, w, h);

            const zoomScale = 0.34;
            const toX = (wx: number) => w / 2 + (wx - st.x) * zoomScale;
            const toY = (wz: number) => h / 2 + (wz - st.z) * zoomScale;

            // Real OSM building footprints
            ctx.fillStyle = '#253244';
            for (const b of world.buildingsLocal) {
              if (b.points.length < 3) continue;
              ctx.beginPath();
              ctx.moveTo(toX(b.points[0].x), toY(b.points[0].z));
              for (let i = 1; i < b.points.length; i++) {
                ctx.lineTo(toX(b.points[i].x), toY(b.points[i].z));
              }
              ctx.closePath();
              ctx.fill();
            }

            // Real OSM roads
            ctx.strokeStyle = '#94a3b8';
            ctx.lineCap = 'round';
            for (const r of world.roadsLocal) {
              if (r.points.length < 2) continue;
              ctx.lineWidth = Math.max(1.2, r.widthM * zoomScale * 0.8);
              ctx.beginPath();
              ctx.moveTo(toX(r.points[0].x), toY(r.points[0].z));
              for (let i = 1; i < r.points.length; i++) {
                ctx.lineTo(toX(r.points[i].x), toY(r.points[i].z));
              }
              ctx.stroke();
            }

            // Active A* GPS route line & destination pin
            const activeRoute = activeRouteRef.current;
            if (activeRoute && activeRoute.found && activeRoute.points.length >= 2) {
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 2.6;
              ctx.beginPath();
              ctx.moveTo(toX(activeRoute.points[0].x), toY(activeRoute.points[0].z));
              for (let i = 1; i < activeRoute.points.length; i++) {
                ctx.lineTo(toX(activeRoute.points[i].x), toY(activeRoute.points[i].z));
              }
              ctx.stroke();
              const dest = activeRoute.points[activeRoute.points.length - 1];
              ctx.fillStyle = '#38bdf8';
              ctx.beginPath();
              ctx.arc(toX(dest.x), toY(dest.z), 4.2, 0, Math.PI * 2);
              ctx.fill();
              setRouteDistanceM(Math.round(Math.hypot(dest.x - st.x, dest.z - st.z)));
            }

            // Player car chevron at center
            ctx.save();
            ctx.translate(w / 2, h / 2);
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
      window.removeEventListener('resize', onResize);
      sound.dispose();
      weather.dispose();
      sky.dispose();
      effects.dispose();
      contactShadowGeo.dispose();
      contactShadowMat.dispose();
      contactShadowTex.dispose();
      sphericalOrbit.dispose();
      controls.dispose();
      draco.dispose();
      pmrem.dispose();
      envTex.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2. Fetch Real OpenStreetMap Data + AWS Terrarium DEM Elevation whenever spawnTarget changes!
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let cancelled = false;

    const loadRealWorld = async () => {
      setWorldError(null);
      setWorldStatus(`Loading OpenStreetMap & elevation for ${spawnTarget.label}…`);

      try {
        const origin = { lat: spawnTarget.lat, lng: spawnTarget.lng };
        const [elevation, osm] = await Promise.all([
          loadElevationGrid(origin, 650, 96),
          fetchOsmWorldData(origin, 400),
        ]);
        if (cancelled) return;

        setWorldStatus(`Building ${osm.roads.length} real roads & ${osm.buildings.length} buildings…`);

        if (worldRef.current) {
          scene.remove(worldRef.current.group);
          worldRef.current.dispose();
        }
        activeRouteRef.current = null;
        setRouteDistanceM(null);
        if (routeGroupRef.current) {
          while (routeGroupRef.current.children.length > 0) {
            routeGroupRef.current.remove(routeGroupRef.current.children[0]);
          }
        }

        const gfx = GRAPHICS_PROFILES[settings.graphicsQuality] ?? GRAPHICS_PROFILES.high;
        const built = buildRealWorldScene(osm, elevation, {
          anisotropy: gfx.anisotropy,
          vegetationScale: gfx.vegetationScale,
        });
        scene.add(built.group);
        worldRef.current = built;

        // Apply lighting emissive & road wetness settings
        const cfg = SKY_COLORS[settings.timeOfDay];
        built.windowMaterials.forEach(m => (m.emissiveIntensity = cfg.winI));
        built.setRoadWetness(settings.weather === 'rain' ? 0.92 : settings.weather === 'fog' ? 0.25 : 0);

        // Snap car directly onto nearest REAL OSM road aligned to its tangent & authoritative deck height!
        simRef.current.state = createInitialPhysicsState(
          built.spawn.x,
          built.spawn.z,
          built.spawn.headingRad
        );
        const spawnSurf = built.sampleSurface(built.spawn.x, built.spawn.z);
        simRef.current.suspension = createInitialSuspensionState(spawnSurf.height, 0.24);
        simRef.current.baseElevationM = elevation.baseElevationM;
        simRef.current.roadName = built.spawn.roadName;

        setWorldStats({
          roads: built.roadCount,
          buildings: built.buildingCount,
          baseElev: Math.round(elevation.baseElevationM),
        });
        setWorldStatus(null);
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'Failed to fetch OpenStreetMap data';
        setWorldStatus(null);
        setWorldError(msg);
      }
    };

    void loadRealWorld();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spawnTarget.lat, spawnTarget.lng, spawnTarget.seq, reloadNonce]);

  // 3. Apply Time of Day, Weather Fog, Wet Roads & Scalable Graphics Quality Profile
  useEffect(() => {
    const scene = sceneRef.current;
    const fog = fogRef.current;
    const sun = sunRef.current;
    const hemi = hemiRef.current;
    const renderer = rendererRef.current;
    const camera = cameraRef.current;
    const world = worldRef.current;
    const weather = weatherRef.current;
    if (!scene || !fog || !sun || !hemi || !renderer || !weather || !camera) return;

    const cfg = SKY_COLORS[settings.timeOfDay];
    const gfx = GRAPHICS_PROFILES[settings.graphicsQuality] ?? GRAPHICS_PROFILES.high;
    const fm = weather.fogMultiplier(settings.weather);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, gfx.pixelRatioCap));
    renderer.shadowMap.enabled = gfx.shadowsEnabled;
    sun.castShadow = gfx.shadowsEnabled;
    if (sun.shadow.mapSize.width !== gfx.shadowMapSize) {
      sun.shadow.mapSize.set(gfx.shadowMapSize, gfx.shadowMapSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    camera.far = gfx.cameraFar;
    camera.updateProjectionMatrix();

    scene.background = new THREE.Color(cfg.bg);
    fog.color.setHex(cfg.fog);
    fog.near = cfg.fogNear * fm * gfx.fogDensityScale;
    fog.far = cfg.fogFar * fm * gfx.fogDensityScale;
    sun.color.setHex(cfg.sun);
    sun.intensity = cfg.sunI * (settings.weather === 'rain' ? 0.62 : settings.weather === 'fog' ? 0.72 : 1);
    hemi.intensity = cfg.hemiI;
    renderer.toneMappingExposure = cfg.exposure;
    if (world) {
      world.windowMaterials.forEach(m => (m.emissiveIntensity = cfg.winI));
      world.setRoadWetness(settings.weather === 'rain' ? 0.92 : settings.weather === 'fog' ? 0.25 : 0);
    }
  }, [settings.timeOfDay, settings.weather, settings.graphicsQuality]);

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
        const frontWheels: THREE.Object3D[] = [];
        let wheelRig: VehicleWheelRig | null = null;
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
          const rigEntries: Array<{ mesh: THREE.Object3D; name: string; isFront: boolean; side: 'left' | 'right' }> = [];
          ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'].forEach(n => {
            const w = root.getObjectByName(n);
            if (w) {
              wheels.push(w);
              const isFront = n === 'wheel_fl' || n === 'wheel_fr';
              const side = n.endsWith('l') ? 'left' : 'right';
              if (isFront) frontWheels.push(w);
              rigEntries.push({ mesh: w, name: n, isFront, side });
            }
          });
          if (rigEntries.length === 4) {
            wheelRig = buildHierarchicalWheelRig(rigEntries);
          }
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
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const m of mats) {
            const std = m as THREE.MeshStandardMaterial;
            if (!std || !std.isMeshStandardMaterial) continue;
            const label = `${mesh.name} ${std.name}`.toLowerCase();
            if (label.includes('tire') || label.includes('tyre') || label.includes('rubber')) {
              std.roughness = Math.max(std.roughness, 0.86);
              std.metalness = Math.min(std.metalness, 0.08);
            } else if (label.includes('rim') || label.includes('chrome') || label.includes('metal') || label.includes('wheel_hub')) {
              std.metalness = Math.max(std.metalness, 0.82);
              std.roughness = Math.min(std.roughness, 0.28);
              std.envMapIntensity = 1.45;
            }
          }
        });

        const asset: LoadedCarAsset = {
          group: normalizeModel(root, selectedBrand),
          wheels,
          frontWheels,
          wheelRig,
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

  const refuelAndRepair = () => {
    simRef.current.fuel = 100;
    simRef.current.damage = 0;
    simRef.current.nitro = 100;
    setToast('Vehicle refueled & repaired');
    window.setTimeout(() => setToast(null), 2000);
  };

  const resetPosition = () => {
    const world = worldRef.current;
    const sp = world?.spawn;
    const sx = sp?.x ?? 0;
    const sz = sp?.z ?? 0;
    simRef.current.state = createInitialPhysicsState(
      sx,
      sz,
      sp?.headingRad ?? 0
    );
    const surf = world ? world.sampleSurface(sx, sz) : null;
    simRef.current.suspension = createInitialSuspensionState(surf?.height ?? 0, 0.24);
    refuelAndRepair();
  };

  const clearRoute = () => {
    activeRouteRef.current = null;
    setRouteDistanceM(null);
    const rg = routeGroupRef.current;
    if (rg) {
      while (rg.children.length > 0) rg.remove(rg.children[0]);
    }
  };

  const toggleGpsRoute = () => {
    if (activeRouteRef.current) {
      clearRoute();
      return;
    }
    const world = worldRef.current;
    const rg = routeGroupRef.current;
    if (!world || !rg) return;

    const st = simRef.current.state;
    const dest = world.pickDestination(st.x, st.z);
    if (!dest) {
      setToast('No connected destination found in this tile');
      window.setTimeout(() => setToast(null), 2500);
      return;
    }
    const route = world.findRoute(st.x, st.z, dest.x, dest.z);
    if (!route.found || route.points.length < 2) {
      setToast('Could not calculate connected OSM route');
      window.setTimeout(() => setToast(null), 2500);
      return;
    }

    activeRouteRef.current = route;
    while (rg.children.length > 0) rg.remove(rg.children[0]);

    // 3D elevated cyan GPS line conforming to real DEM heightfield
    const linePts = route.points.map(
      p => new THREE.Vector3(p.x, world.sampleHeight(p.x, p.z) + 1.15, p.z)
    );
    const lineGeo = new THREE.BufferGeometry().setFromPoints(linePts);
    const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95 });
    rg.add(new THREE.Line(lineGeo, lineMat));

    // Glowing destination beacon pillar
    const end = route.points[route.points.length - 1];
    const endY = world.sampleHeight(end.x, end.z);
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(1.1, 1.1, 42, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beacon.position.set(end.x, endY + 21, end.z);
    rg.add(beacon);

    const lastName = route.roadNames[route.roadNames.length - 1] || 'Waypoint';
    setRouteDistanceM(Math.round(route.totalDistanceM));
    setToast(`GPS: ${Math.round(route.totalDistanceM)}m to ${lastName}`);
    window.setTimeout(() => setToast(null), 3200);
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

      {worldStatus && <div className="car-loading-pill">{worldStatus}</div>}
      {worldError && (
        <div className="pause-overlay">
          <div className="pause-card">
            <h2>MAP LOAD ERROR</h2>
            <p>{worldError}</p>
            <div className="pause-actions">
              <button type="button" className="done-btn" onClick={() => setReloadNonce(n => n + 1)}>
                <RotateCcw size={14} /> RETRY
              </button>
              <button type="button" className="reset-btn" onClick={onOpenOsmMap}>
                <MapPin size={14} /> PICK ANOTHER SPOT
              </button>
            </div>
          </div>
        </div>
      )}
      {modelLoading && !worldStatus && (
        <div className="car-loading-pill">Loading {selectedBrand.brand} {selectedBrand.model}…</div>
      )}
      {modelError && <div className="car-loading-pill error">{modelError}</div>}
      {toast && (
        <div className="game-toast">
          <Trophy size={13} /> {toast}
        </div>
      )}

      {/* Top-Right Controls */}
      <div className="city3d-controls">
        <button type="button" className="vehicle-pill-btn" onClick={onOpenOsmMap} title="Pick any road on OpenStreetMap">
          <MapPin size={13} />
          <span>{hud.roadName}</span>
          {worldStats && <small>{worldStats.roads} RDS · {worldStats.buildings} BLDG</small>}
        </button>
        <button
          type="button"
          className="vehicle-pill-btn"
          onClick={toggleGpsRoute}
          title={routeDistanceM !== null ? 'Clear GPS route' : 'Plan real A* route along OSM roads'}
        >
          <Navigation size={13} />
          <span>{routeDistanceM !== null ? `${routeDistanceM} m` : 'ROUTE'}</span>
        </button>
        <button type="button" className="vehicle-pill-btn" onClick={onOpenSettings}>
          <SlidersHorizontal size={13} />
          <span>{selectedBrand.brand}</span>
        </button>
        {(hud.fuelPct < 40 || hud.damagePct > 25) && (
          <button type="button" className="icon-square-btn warn" onClick={refuelAndRepair} title="Refuel & Repair">
            <Wrench size={14} />
          </button>
        )}
        <button type="button" className="icon-square-btn" onClick={() => setPaused(p => !p)} title="Pause (Esc)">
          {paused ? <Play size={14} /> : <Pause size={14} />}
        </button>
        <button type="button" className="icon-square-btn" onClick={resetPosition} title="Respawn on road">
          <RotateCcw size={14} />
        </button>
      </div>

      {paused && (
        <div className="pause-overlay">
          <div className="pause-card">
            <h2>PAUSED</h2>
            <p>{spawnTarget.label} · {hud.elevationM} m elev</p>
            <div className="pause-actions">
              <button type="button" className="done-btn" onClick={() => setPaused(false)}>
                <Play size={14} /> RESUME
              </button>
              <button type="button" className="reset-btn" onClick={() => { setPaused(false); onOpenOsmMap(); }}>
                <MapPin size={14} /> CHANGE LOCATION (OSM)
              </button>
              <button type="button" className="reset-btn" onClick={() => { setPaused(false); onOpenSettings(); }}>
                <SlidersHorizontal size={14} /> SETTINGS
              </button>
            </div>
          </div>
        </div>
      )}

      {settings.showMinimap && (
        <div className="minimap-wrap">
          <canvas ref={minimapRef} width={136} height={136} className="minimap-canvas" />
          <div className="controls-hint city3d-hints">
            <span>{hud.lat.toFixed(4)}°, {hud.lng.toFixed(4)}° · {hud.elevationM}m</span>
          </div>
        </div>
      )}

      {settings.showSpeedometer && (
        <div className="speedo-panel">
          <div className="speedo-badges">
            {hud.boosting && (
              <span className="hud-badge boost"><Flame size={11} /> NITRO</span>
            )}
            {hud.airborne && <span className="hud-badge drift">AIRBORNE</span>}
            {hud.absActive && <span className="hud-badge boost">ABS</span>}
            {hud.drifting && <span className="hud-badge drift">DRIFT {hud.slipDeg}°</span>}
            <span className="hud-top">{hud.surfaceLabel} · {hud.groundedWheels}/4</span>
            <span className="hud-top">{hud.rpm} RPM</span>
          </div>
          <div className="speedo-main">
            <span className="speed-num">{absSpeed}</span>
            <div className="speed-unit-col">
              <span className="gear-box">{hud.gear}</span>
              <span className="speed-unit">{settings.manualTransmission ? 'MAN' : 'AUTO'} · KM/H</span>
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
                <div className="nitro-fill" style={{ width: `${hud.damagePct}%`, background: hud.damagePct > 60 ? '#ef4444' : '#f59e0b' }} />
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
