import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Flame, Moon, RotateCcw, Sun, Sunrise } from 'lucide-react';
import { CITY_PRESETS, type CarBrandSpec } from '../data/cars';
import { buildCity3D, type City3DResult } from '../three/buildCity3D';
import { createCarEffects, type CarEffectsSystem } from '../three/carEffects3D';
import type { ViewMode } from './HeaderOverlay';
import './CityDrive3D.css';

export type TimeOfDay = 'day' | 'sunset' | 'night';

interface CityDrive3DProps {
  selectedBrand: CarBrandSpec;
  selectedColor: string;
  viewMode: ViewMode;
  activeCityId: string;
  onSelectCity: (cityId: string) => void;
}

interface LoadedCarAsset {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  paintMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>;
}

interface HudState {
  speedKmh: number;
  gear: string;
  headingDeg: number;
  distanceKm: number;
  topSpeedKmh: number;
  boosting: boolean;
  drifting: boolean;
  braking: boolean;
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
  const scale = spec.targetLength / maxHoriz;
  root.scale.multiplyScalar(scale);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  root.position.x -= scaledCenter.x;
  root.position.z -= scaledCenter.z;
  root.position.y -= scaledBox.min.y;

  wrapper.add(root);
  return wrapper;
}

const SKY_COLORS: Record<TimeOfDay, { bg: number; fog: number; sun: number; sunI: number; hemiI: number; winI: number; lampI: number; exposure: number }> = {
  day: { bg: 0x8fd0ee, fog: 0xaadbf0, sun: 0xfff5dc, sunI: 1.85, hemiI: 1.05, winI: 0.14, lampI: 0.35, exposure: 1.1 },
  sunset: { bg: 0xe68b5a, fog: 0xea9d73, sun: 0xffa65e, sunI: 1.75, hemiI: 0.72, winI: 0.95, lampI: 1.65, exposure: 1.15 },
  night: { bg: 0x0c1424, fog: 0x111c33, sun: 0x8aa8e8, sunI: 0.45, hemiI: 0.38, winI: 1.75, lampI: 2.6, exposure: 1.12 },
};

export const CityDrive3D: React.FC<CityDrive3DProps> = ({
  selectedBrand,
  selectedColor,
  viewMode,
  activeCityId,
  onSelectCity,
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
  const carPivotRef = useRef<THREE.Group | null>(null);
  const carTiltRef = useRef<THREE.Group | null>(null);
  const activeAssetRef = useRef<LoadedCarAsset | null>(null);
  const assetCacheRef = useRef<Map<string, LoadedCarAsset>>(new Map());
  const gltfLoaderRef = useRef<GLTFLoader | null>(null);

  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>('sunset');
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [hud, setHud] = useState<HudState>({
    speedKmh: 0,
    gear: 'N',
    headingDeg: 0,
    distanceKm: 0,
    topSpeedKmh: 0,
    boosting: false,
    drifting: false,
    braking: false,
  });

  const physRef = useRef({
    x: 0,
    z: 22,
    headingRad: 0, // 0 => facing -Z (North straight down main avenue)
    speedMs: 0,
    steerVisual: 0,
    distanceM: 0,
    topSpeedKmh: 0,
    keys: new Set<string>(),
    touch: { up: false, down: false, left: false, right: false, drift: false, boost: false },
    brand: selectedBrand,
    viewMode,
    timeOfDay,
  });

  physRef.current.brand = selectedBrand;
  physRef.current.viewMode = viewMode;
  physRef.current.timeOfDay = timeOfDay;

  // 1. Setup Three.js World, Lights, VFX & Loop once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const cfg = SKY_COLORS[timeOfDay];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(cfg.bg);
    const fog = new THREE.Fog(cfg.fog, 65, 235);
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

    // Car pivot (world position & heading) + tilt group (suspension pitch/roll)
    const carPivot = new THREE.Group();
    carPivot.position.set(physRef.current.x, 0.06, physRef.current.z);
    const carTilt = new THREE.Group();
    carPivot.add(carTilt);
    scene.add(carPivot);
    carPivotRef.current = carPivot;
    carTiltRef.current = carTilt;

    // Real-time Car Effects (nitro flames, headlight beams, drift smoke, tire skid marks)
    const effects = createCarEffects();
    carTilt.add(effects.carAttach);
    scene.add(effects.worldAttach);
    effectsRef.current = effects;

    // GLTF + local Draco loader
    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/gltf/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);
    gltfLoaderRef.current = loader;

    // OrbitControls for GARAGE close-up mode
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = 4.2;
    controls.maxDistance = 16;
    controls.enabled = false;
    controlsRef.current = controls;

    // Keyboard controls
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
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

    // 60 FPS Driving Simulation & Chase Camera Loop
    let rafId = 0;
    let last = performance.now();
    let hudAcc = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const p = physRef.current;
      const keys = p.keys;
      const throttle = keys.has('KeyW') || keys.has('ArrowUp') || p.touch.up;
      const brake = keys.has('KeyS') || keys.has('ArrowDown') || p.touch.down;
      const left = keys.has('KeyA') || keys.has('ArrowLeft') || p.touch.left;
      const right = keys.has('KeyD') || keys.has('ArrowRight') || p.touch.right;
      const drift = keys.has('Space') || p.touch.drift;
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || p.touch.boost;

      const maxMs = (p.brand.maxSpeedKmh * (boost ? 1.25 : 1.0)) / 3.6;
      const accelMs = (p.brand.accel / 3.6) * (boost ? 1.7 : 1.0);
      const isBraking = brake && p.speedMs > 1.5;

      if (p.viewMode === 'map') {
        if (throttle) {
          p.speedMs += accelMs * dt;
        } else if (brake) {
          p.speedMs -= accelMs * (p.speedMs > 1 ? 2.1 : 0.65) * dt;
        } else {
          const drag = drift ? 2.8 : 0.9;
          if (Math.abs(p.speedMs) < drag * 4 * dt) p.speedMs = 0;
          else p.speedMs -= Math.sign(p.speedMs) * drag * 4.5 * dt;
        }

        if (drift && p.speedMs > 4) p.speedMs *= 1 - 0.7 * dt;
        p.speedMs = Math.max(-maxMs * 0.28, Math.min(maxMs, p.speedMs));

        const steerInput = (left ? -1 : 0) + (right ? 1 : 0);
        p.steerVisual += (steerInput * 0.5 - p.steerVisual) * Math.min(dt * 12, 1);

        if (Math.abs(p.speedMs) > 0.35) {
          const dir = p.speedMs >= 0 ? 1 : -1;
          const speedFactor = Math.min(1, Math.abs(p.speedMs) / 11);
          const turnRate = (drift ? 2.6 : 1.8) * p.brand.handling * speedFactor;
          p.headingRad += steerInput * turnRate * dir * dt;
        }

        // Heading 0° faces -Z (North down main avenue)
        const sinH = Math.sin(p.headingRad);
        const cosH = Math.cos(p.headingRad);
        const step = p.speedMs * dt;
        let nextX = p.x + sinH * step;
        let nextZ = p.z - cosH * step;

        // Soft AABB building block collision so the car slides cleanly on the road
        const city = cityRef.current;
        if (city) {
          const bound = city.worldHalfSize - 2.5;
          nextX = Math.max(-bound, Math.min(bound, nextX));
          nextZ = Math.max(-bound, Math.min(bound, nextZ));

          const carRad = 1.65;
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
              if (minOverlap === overlapL) nextX = box.minX - carRad;
              else if (minOverlap === overlapR) nextX = box.maxX + carRad;
              else if (minOverlap === overlapT) nextZ = box.minZ - carRad;
              else nextZ = box.maxZ + carRad;
              p.speedMs *= 0.86;
            }
          }
        }

        p.distanceM += Math.hypot(nextX - p.x, nextZ - p.z);
        p.x = nextX;
        p.z = nextZ;

        const speedKmh = Math.abs(p.speedMs * 3.6);
        if (speedKmh > p.topSpeedKmh) p.topSpeedKmh = speedKmh;

        carPivot.position.set(p.x, 0.06, p.z);
        carPivot.rotation.y = -p.headingRad;

        // Dynamic suspension pitch (accel lift / brake dive) & cornering roll
        const targetPitch = (throttle ? 0.032 : isBraking ? -0.045 : 0) * (boost ? 1.5 : 1);
        const targetRoll = -p.steerVisual * Math.min(1, Math.abs(p.speedMs) / 20) * 0.085;
        carTilt.rotation.x += (targetPitch - carTilt.rotation.x) * Math.min(dt * 10, 1);
        carTilt.rotation.z += (targetRoll - carTilt.rotation.z) * Math.min(dt * 10, 1);

        // Spin real wheels
        const asset = activeAssetRef.current;
        if (asset) {
          for (const w of asset.wheels) {
            w.rotation.x -= (p.speedMs / 0.34) * dt * 0.9;
          }
        }

        // Dynamic 3rd-person Chase Camera right behind the car on the road!
        const camBack = 9.2 + Math.min(2.6, Math.abs(p.speedMs) * 0.04);
        const desiredCam = new THREE.Vector3(
          p.x - sinH * camBack,
          3.95 + Math.min(0.8, Math.abs(p.speedMs) * 0.015),
          p.z + cosH * camBack
        );
        camera.position.lerp(desiredCam, Math.min(dt * 7.5, 1));
        const lookAhead = new THREE.Vector3(p.x + sinH * 8, 1.35, p.z - cosH * 8);
        camera.lookAt(lookAhead);

        // Dynamic speed FOV kick during acceleration / Nitro Boost!
        const targetFov = 50 + Math.min(16, (Math.abs(p.speedMs * 3.6) / 260) * 12) + (boost && throttle ? 6 : 0);
        camera.fov += (targetFov - camera.fov) * Math.min(dt * 6, 1);
        camera.updateProjectionMatrix();
        controls.enabled = false;
      } else {
        // Garage mode: smooth close-up 360° orbit inspection
        controls.enabled = true;
        carPivot.rotation.y += dt * 0.28;
        carTilt.rotation.set(0, 0, 0);
        controls.target.set(p.x, 1.0, p.z);
        controls.update();
      }

      // Update Car VFX (Nitro flames, headlight beams, drift smoke, tire skid marks)
      effects.update({
        dt,
        carPos: carPivot.position,
        headingRad: p.headingRad,
        speedMs: p.speedMs,
        boosting: boost && throttle,
        braking: isBraking,
        drifting: drift && Math.abs(p.speedMs) > 5,
        isNightOrSunset: p.timeOfDay !== 'day',
      });

      renderer.render(scene, camera);

      // Update HUD & Minimap ~15 times per second
      hudAcc += dt;
      if (hudAcc > 0.065) {
        hudAcc = 0;
        const speedKmh = p.speedMs * 3.6;
        const headingDeg = (((p.headingRad * 180) / Math.PI) % 360 + 360) % 360;
        setHud({
          speedKmh,
          gear: computeGear(speedKmh),
          headingDeg,
          distanceKm: p.distanceM / 1000,
          topSpeedKmh: p.topSpeedKmh,
          boosting: boost && throttle && Math.abs(speedKmh) > 5,
          drifting: drift && Math.abs(speedKmh) > 15,
          braking: isBraking,
        });

        // Draw crisp live minimap
        const mm = minimapRef.current;
        const city = cityRef.current;
        if (mm && city) {
          const ctx = mm.getContext('2d');
          if (ctx) {
            const w = mm.width;
            const h = mm.height;
            ctx.fillStyle = '#0f1620';
            ctx.fillRect(0, 0, w, h);

            const scale = (w * 0.44) / city.worldHalfSize;
            const toX = (wx: number) => w / 2 + wx * scale;
            const toY = (wz: number) => h / 2 + wz * scale;

            // Roads
            ctx.fillStyle = '#334155';
            for (let i = -2; i <= 2; i++) {
              const pRoad = i * city.blockSpacing;
              const rw = city.roadWidth * scale;
              ctx.fillRect(toX(pRoad) - rw / 2, 0, rw, h);
              ctx.fillRect(0, toY(pRoad) - rw / 2, w, rw);
            }

            // Buildings
            ctx.fillStyle = '#1e293b';
            for (const b of city.colliders) {
              ctx.fillRect(
                toX(b.minX),
                toY(b.minZ),
                (b.maxX - b.minX) * scale,
                (b.maxZ - b.minZ) * scale
              );
            }

            // Player car chevron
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
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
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

  // 2. Rebuild colorful 3D City whenever activeCityId changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (cityRef.current) {
      scene.remove(cityRef.current.group);
    }
    const built = buildCity3D(activeCityId);
    scene.add(built.group);
    cityRef.current = built;

    // Reset car cleanly onto main boulevard facing north
    physRef.current.x = 0;
    physRef.current.z = 22;
    physRef.current.headingRad = 0;
    physRef.current.speedMs = 0;

    // Apply current time-of-day window & lamp intensity
    const cfg = SKY_COLORS[timeOfDay];
    built.windowMaterials.forEach(m => (m.emissiveIntensity = cfg.winI));
    built.lampBulbs.forEach(m => (m.emissiveIntensity = cfg.lampI));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCityId]);

  // 3. Apply Day / Sunset / Night atmosphere
  useEffect(() => {
    const scene = sceneRef.current;
    const fog = fogRef.current;
    const sun = sunRef.current;
    const hemi = hemiRef.current;
    const renderer = rendererRef.current;
    const city = cityRef.current;
    if (!scene || !fog || !sun || !hemi || !renderer) return;

    const cfg = SKY_COLORS[timeOfDay];
    scene.background = new THREE.Color(cfg.bg);
    fog.color.setHex(cfg.fog);
    sun.color.setHex(cfg.sun);
    sun.intensity = cfg.sunI;
    hemi.intensity = cfg.hemiI;
    renderer.toneMappingExposure = cfg.exposure;
    if (city) {
      city.windowMaterials.forEach(m => (m.emissiveIntensity = cfg.winI));
      city.lampBulbs.forEach(m => (m.emissiveIntensity = cfg.lampI));
    }
  }, [timeOfDay]);

  // 4. Load & swap actual distinct GLB car models
  useEffect(() => {
    const tilt = carTiltRef.current;
    const loader = gltfLoaderRef.current;
    if (!tilt || !loader) return;

    let cancelled = false;
    setModelError(null);

    const mountAsset = (asset: LoadedCarAsset) => {
      if (cancelled) return;
      if (activeAssetRef.current) tilt.remove(activeAssetRef.current.group);
      if (selectedBrand.paintable) {
        asset.paintMaterials.forEach(m => m.color.set(selectedColor));
      }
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
            if (mats.some(m => m && m.name === 'Fabric')) {
              mesh.visible = false;
            }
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
      cameraRef.current.position.set(
        physRef.current.x + 5.6,
        2.5,
        physRef.current.z + 5.8
      );
    }
  }, [viewMode]);

  const resetPosition = () => {
    physRef.current.x = 0;
    physRef.current.z = 22;
    physRef.current.headingRad = 0;
    physRef.current.speedMs = 0;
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

      {/* Top-Right Time-of-Day & City Reset */}
      <div className="city3d-controls">
        <div className="tod-switch" role="group" aria-label="Lighting mode">
          <button
            type="button"
            className={timeOfDay === 'day' ? 'active' : ''}
            onClick={() => setTimeOfDay('day')}
            title="Daylight"
          >
            <Sun size={13} /> DAY
          </button>
          <button
            type="button"
            className={timeOfDay === 'sunset' ? 'active' : ''}
            onClick={() => setTimeOfDay('sunset')}
            title="Golden Sunset"
          >
            <Sunrise size={13} /> SUNSET
          </button>
          <button
            type="button"
            className={timeOfDay === 'night' ? 'active' : ''}
            onClick={() => setTimeOfDay('night')}
            title="Night City"
          >
            <Moon size={13} /> NIGHT
          </button>
          <button type="button" onClick={resetPosition} title="Reset car to boulevard">
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      {/* Left City Architectural Theme Rail */}
      <aside className="city-rail" aria-label="City environments">
        <span className="city-rail-label">3D CITIES</span>
        {CITY_PRESETS.map(city => (
          <button
            key={city.id}
            type="button"
            className={`city-btn ${activeCityId === city.id ? 'active' : ''}`}
            onClick={() => onSelectCity(city.id)}
          >
            <strong>{city.country}</strong>
            <span>{city.name}</span>
          </button>
        ))}
      </aside>

      {/* Bottom-Left Minimap + Controls */}
      <div className="minimap-wrap">
        <canvas ref={minimapRef} width={128} height={128} className="minimap-canvas" />
        <div className="controls-hint city3d-hints">
          <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span>
          <span><kbd>SPACE</kbd> Drift</span>
          <span><kbd>SHIFT</kbd> Nitro</span>
        </div>
      </div>

      {/* Bottom-Right Speedometer */}
      <div className="speedo-panel">
        <div className="speedo-badges">
          {hud.boosting && (
            <span className="hud-badge boost"><Flame size={11} /> NITRO</span>
          )}
          {hud.drifting && <span className="hud-badge drift">DRIFT</span>}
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
          <div
            className={`rpm-fill ${hud.boosting ? 'boost' : ''}`}
            style={{ width: `${rpmPct}%` }}
          />
        </div>
      </div>

      {/* Mobile Touch Controls */}
      {viewMode === 'map' && (
        <div className="touch-pad" aria-label="Touch driving controls">
          <div className="touch-steer">
            <button
              type="button"
              onPointerDown={() => setTouch('left', true)}
              onPointerUp={() => setTouch('left', false)}
              onPointerLeave={() => setTouch('left', false)}
            >◀</button>
            <button
              type="button"
              onPointerDown={() => setTouch('right', true)}
              onPointerUp={() => setTouch('right', false)}
              onPointerLeave={() => setTouch('right', false)}
            >▶</button>
          </div>
          <div className="touch-pedals">
            <button
              type="button"
              className="pedal-boost"
              onPointerDown={() => setTouch('boost', true)}
              onPointerUp={() => setTouch('boost', false)}
              onPointerLeave={() => setTouch('boost', false)}
            >N</button>
            <button
              type="button"
              className="pedal-brake"
              onPointerDown={() => setTouch('down', true)}
              onPointerUp={() => setTouch('down', false)}
              onPointerLeave={() => setTouch('down', false)}
            >▼</button>
            <button
              type="button"
              className="pedal-gas"
              onPointerDown={() => setTouch('up', true)}
              onPointerUp={() => setTouch('up', false)}
              onPointerLeave={() => setTouch('up', false)}
            >▲</button>
          </div>
        </div>
      )}
    </div>
  );
};
