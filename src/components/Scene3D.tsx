import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CarBrandSpec } from '../data/cars';
import { buildCar3D, type Car3DInstance } from '../three/buildCar3D';
import { buildWorld3D, type World3DInstance } from '../three/buildWorld3D';
import type { ViewMode } from './HeaderOverlay';

interface Scene3DProps {
  brands: CarBrandSpec[];
  selectedBrand: CarBrandSpec;
  selectedColor: string;
  viewMode: ViewMode;
  isSunset: boolean;
  isPaused: boolean;
  cameraCommand: { type: 'zoomIn' | 'zoomOut' | 'recenter'; seq: number } | null;
  onZoomLevelChange: (zoomLevel: number) => void;
}

const DAY_SKY = new THREE.Color(0x9bd3e8);
const SUNSET_SKY = new THREE.Color(0xe69f70);

export const Scene3D: React.FC<Scene3DProps> = ({
  brands,
  selectedBrand,
  selectedColor,
  viewMode,
  isSunset,
  isPaused,
  cameraCommand,
  onZoomLevelChange,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<World3DInstance | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sunLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const fogRef = useRef<THREE.Fog | null>(null);

  const heroCarRef = useRef<Car3DInstance | null>(null);
  const trafficRef = useRef<
    { spec: CarBrandSpec; car: Car3DInstance; progress: number; laneOffset: number }[]
  >([]);

  const isPausedRef = useRef(isPaused);
  const isSunsetRef = useRef(isSunset);
  const desiredCamPosRef = useRef<THREE.Vector3 | null>(null);
  const desiredTargetRef = useRef<THREE.Vector3 | null>(null);

  isPausedRef.current = isPaused;
  isSunsetRef.current = isSunset;

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = DAY_SKY.clone();
    const fog = new THREE.Fog(DAY_SKY.clone(), 95, 220);
    scene.fog = fog;
    sceneRef.current = scene;
    fogRef.current = fog;

    const camera = new THREE.PerspectiveCamera(
      46,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.5,
      500
    );
    camera.position.set(42, 34, 52);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Lights
    const hemi = new THREE.HemisphereLight(0xdff4ff, 0x456e4d, 0.95);
    scene.add(hemi);
    hemiLightRef.current = hemi;

    const sun = new THREE.DirectionalLight(0xfff5dc, 1.55);
    sun.position.set(55, 70, 42);
    sun.castShadow = true;
    sun.shadow.mapSize.width = 2048;
    sun.shadow.mapSize.height = 2048;
    sun.shadow.camera.near = 10;
    sun.shadow.camera.far = 200;
    sun.shadow.camera.left = -70;
    sun.shadow.camera.right = 70;
    sun.shadow.camera.top = 70;
    sun.shadow.camera.bottom = -70;
    sun.shadow.bias = -0.0005;
    scene.add(sun);
    sunLightRef.current = sun;

    // Subtle cool rim fill light for metallic car reflections
    const rim = new THREE.DirectionalLight(0x93c5fd, 0.45);
    rim.position.set(-45, 28, -38);
    scene.add(rim);

    // Colorful 3D World Map
    const world = buildWorld3D();
    scene.add(world.group);
    worldRef.current = world;

    // Spawn all 10 brand cars cruising the expressway loop
    const traffic = brands.map((spec, idx) => {
      const car = buildCar3D(spec);
      car.group.scale.setScalar(0.86);
      scene.add(car.group);
      return {
        spec,
        car,
        progress: (idx / brands.length) % 1,
        laneOffset: idx % 2 === 0 ? -2.0 : 2.0,
      };
    });
    trafficRef.current = traffic;

    // OrbitControls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = 8;
    controls.maxDistance = 125;
    controls.target.set(0, 1.5, 0);
    controls.addEventListener('start', () => {
      desiredCamPosRef.current = null;
      desiredTargetRef.current = null;
    });
    controlsRef.current = controls;

    // Resize observer
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Animation loop
    let animId = 0;
    let lastTime = performance.now();
    let zoomReportAcc = 0;
    const up = new THREE.Vector3(0, 1, 0);

    const animate = (now: number) => {
      animId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      // Gently rotate central hero turntable
      if (worldRef.current) {
        worldRef.current.turntableGroup.rotation.y += dt * (isPausedRef.current ? 0.12 : 0.42);
      }

      // Move all 10 brand cars smoothly along the highway loop
      for (const item of trafficRef.current) {
        if (!isPausedRef.current) {
          item.progress = (item.progress + dt * item.spec.cruiseSpeed * 0.09) % 1;
          for (const w of item.car.wheels) {
            w.rotation.x += dt * item.spec.cruiseSpeed * 22;
          }
        }
        const pt = world.loopCurve.getPointAt(item.progress);
        const tangent = world.loopCurve.getTangentAt(item.progress).normalize();
        const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
        item.car.group.position.copy(pt).addScaledVector(right, item.laneOffset);
        item.car.group.position.y = 0.12;
        item.car.group.lookAt(
          item.car.group.position.x + tangent.x,
          0.12,
          item.car.group.position.z + tangent.z
        );
      }

      // Smooth camera transition if requested
      if (desiredCamPosRef.current && desiredTargetRef.current) {
        camera.position.lerp(desiredCamPosRef.current, Math.min(dt * 4.2, 1));
        controls.target.lerp(desiredTargetRef.current, Math.min(dt * 4.2, 1));
        if (
          camera.position.distanceTo(desiredCamPosRef.current) < 0.2 &&
          controls.target.distanceTo(desiredTargetRef.current) < 0.2
        ) {
          desiredCamPosRef.current = null;
          desiredTargetRef.current = null;
        }
      }

      controls.update();

      // Report approximate map zoom level occasionally
      zoomReportAcc += dt;
      if (zoomReportAcc > 0.2) {
        zoomReportAcc = 0;
        const dist = camera.position.distanceTo(controls.target);
        const approxZoom = Math.max(8, Math.min(18, 18.5 - (dist / 120) * 9.5));
        onZoomLevelChange(approxZoom);
      }

      renderer.render(scene, camera);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', handleResize);
      controls.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap hero 3D car on the central turntable when selected brand changes
  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;

    if (heroCarRef.current) {
      world.turntableGroup.remove(heroCarRef.current.group);
    }
    const hero = buildCar3D(selectedBrand, selectedColor);
    hero.group.scale.setScalar(1.48);
    hero.group.position.set(0, 0.22, 0);
    hero.setLightsIntensity(isSunset ? 2.4 : 1.1);
    world.turntableGroup.add(hero.group);
    heroCarRef.current = hero;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBrand]);

  // Update paint color live on both the hero car & its matching cruising car
  useEffect(() => {
    if (heroCarRef.current) {
      heroCarRef.current.setPaintColor(selectedColor);
    }
    const matching = trafficRef.current.find(t => t.spec.id === selectedBrand.id);
    if (matching) {
      matching.car.setPaintColor(selectedColor);
    }
  }, [selectedColor, selectedBrand.id]);

  // Switch between Map Overview & Car Focus camera presets
  useEffect(() => {
    if (viewMode === 'garage') {
      desiredCamPosRef.current = new THREE.Vector3(10.5, 5.4, 11.5);
      desiredTargetRef.current = new THREE.Vector3(0, 1.35, 0);
    } else {
      desiredCamPosRef.current = new THREE.Vector3(42, 34, 52);
      desiredTargetRef.current = new THREE.Vector3(0, 1.5, 0);
    }
  }, [viewMode]);

  // Toggle lighting between Daylight and Golden Sunset
  useEffect(() => {
    const scene = sceneRef.current;
    const sun = sunLightRef.current;
    const hemi = hemiLightRef.current;
    const fog = fogRef.current;
    const world = worldRef.current;
    if (!scene || !sun || !hemi || !fog || !world) return;

    if (isSunset) {
      scene.background = SUNSET_SKY.clone();
      fog.color.copy(SUNSET_SKY);
      sun.color.setHex(0xffb470);
      sun.intensity = 1.6;
      sun.position.set(-60, 28, 38);
      hemi.color.setHex(0xffd2b3);
      hemi.groundColor.setHex(0x283448);
      hemi.intensity = 0.72;
      world.windowMaterials.forEach(m => (m.emissiveIntensity = 1.25));
      world.lampBulbs.forEach(m => (m.emissiveIntensity = 2.0));
      trafficRef.current.forEach(t => t.car.setLightsIntensity(2.4));
      heroCarRef.current?.setLightsIntensity(2.4);
    } else {
      scene.background = DAY_SKY.clone();
      fog.color.copy(DAY_SKY);
      sun.color.setHex(0xfff5dc);
      sun.intensity = 1.55;
      sun.position.set(55, 70, 42);
      hemi.color.setHex(0xdff4ff);
      hemi.groundColor.setHex(0x456e4d);
      hemi.intensity = 0.95;
      world.windowMaterials.forEach(m => (m.emissiveIntensity = 0.15));
      world.lampBulbs.forEach(m => (m.emissiveIntensity = 0.35));
      trafficRef.current.forEach(t => t.car.setLightsIntensity(1.1));
      heroCarRef.current?.setLightsIntensity(1.1);
    }
  }, [isSunset]);

  // Handle imperative zoom / recenter buttons
  useEffect(() => {
    if (!cameraCommand || !cameraRef.current || !controlsRef.current) return;
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;

    if (cameraCommand.type === 'recenter') {
      if (viewMode === 'garage') {
        desiredCamPosRef.current = new THREE.Vector3(10.5, 5.4, 11.5);
      } else {
        desiredCamPosRef.current = new THREE.Vector3(42, 34, 52);
      }
      desiredTargetRef.current = new THREE.Vector3(0, 1.35, 0);
    } else {
      const offset = cam.position.clone().sub(ctrl.target);
      const scale = cameraCommand.type === 'zoomIn' ? 0.78 : 1.28;
      const newLen = Math.max(8, Math.min(125, offset.length() * scale));
      offset.setLength(newLen);
      desiredCamPosRef.current = ctrl.target.clone().add(offset);
      desiredTargetRef.current = ctrl.target.clone();
    }
  }, [cameraCommand, viewMode]);

  return (
    <div
      ref={containerRef}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', cursor: 'grab' }}
      aria-label="Interactive 3D map with brand cars"
    />
  );
};
