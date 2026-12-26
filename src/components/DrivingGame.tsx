import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Flame, Navigation, Search, RotateCcw } from 'lucide-react';
import { CITY_PRESETS, type CarBrandSpec, type CityPreset } from '../data/cars';
import type { ViewMode } from './HeaderOverlay';
import './DrivingGame.css';

export type MapStyle = 'osm' | 'voyager' | 'night';

const TILE_LAYERS: Record<MapStyle, { url: string; attr: string }> = {
  voyager: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attr: '© OpenStreetMap contributors © CARTO',
  },
  osm: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '© OpenStreetMap contributors',
  },
  night: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attr: '© OpenStreetMap contributors © CARTO',
  },
};

interface DrivingGameProps {
  selectedBrand: CarBrandSpec;
  selectedColor: string;
  viewMode: ViewMode;
  mapStyle: MapStyle;
  onChangeMapStyle: (style: MapStyle) => void;
}

interface TelemetryState {
  speedKmh: number;
  gear: string;
  headingDeg: number;
  lat: number;
  lng: number;
  distanceKm: number;
  topSpeedKmh: number;
  boosting: boolean;
  drifting: boolean;
  locationLabel: string;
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

export const DrivingGame: React.FC<DrivingGameProps> = ({
  selectedBrand,
  selectedColor,
  viewMode,
  mapStyle,
  onChangeMapStyle,
}) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const glElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);

  const carGroupRef = useRef<THREE.Group | null>(null);
  const bodyMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const rimMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const wheelsRef = useRef<THREE.Object3D[]>([]);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const [modelLoaded, setModelLoaded] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [activeCityId, setActiveCityId] = useState<string>(CITY_PRESETS[0].id);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);

  const [telemetry, setTelemetry] = useState<TelemetryState>({
    speedKmh: 0,
    gear: 'N',
    headingDeg: CITY_PRESETS[0].headingDeg,
    lat: CITY_PRESETS[0].lat,
    lng: CITY_PRESETS[0].lng,
    distanceKm: 0,
    topSpeedKmh: 0,
    boosting: false,
    drifting: false,
    locationLabel: `${CITY_PRESETS[0].name}, ${CITY_PRESETS[0].country}`,
  });

  // Live mutable driving state (updated at 60 FPS without re-rendering React every frame)
  const physRef = useRef({
    lat: CITY_PRESETS[0].lat,
    lng: CITY_PRESETS[0].lng,
    headingRad: (CITY_PRESETS[0].headingDeg * Math.PI) / 180,
    speedMs: 0, // meters/second
    steerVisual: 0,
    distanceM: 0,
    topSpeedKmh: 0,
    locationLabel: `${CITY_PRESETS[0].name}, ${CITY_PRESETS[0].country}`,
    keys: new Set<string>(),
    touch: { up: false, down: false, left: false, right: false, drift: false, boost: false },
    brand: selectedBrand,
    viewMode,
  });

  physRef.current.brand = selectedBrand;
  physRef.current.viewMode = viewMode;

  // 1. Initialize Leaflet OpenStreetMap
  useEffect(() => {
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const city = CITY_PRESETS[0];
    const map = L.map(el, {
      center: [city.lat, city.lng],
      zoom: city.zoom,
      zoomControl: false,
      attributionControl: true,
      dragging: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      keyboard: false,
    });

    const layer = TILE_LAYERS[mapStyle];
    tileRef.current = L.tileLayer(layer.url, {
      attribution: layer.attr,
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap OpenStreetMap tile style live
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
    }
    const layer = TILE_LAYERS[mapStyle];
    tileRef.current = L.tileLayer(layer.url, {
      attribution: layer.attr,
      maxZoom: 19,
    }).addTo(map);
  }, [mapStyle]);

  // 2. Initialize Transparent Three.js Overlay & Load Real Ferrari 458 GLB Model
  useEffect(() => {
    const container = glElRef.current;
    if (!container) return;

    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(
      36,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      200
    );
    camera.position.set(0, 7.6, 10.6);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);

    // Rich automotive studio lighting (crisp reflections on real curved GLB paint!)
    const hemi = new THREE.HemisphereLight(0xf8fbff, 0x3a4a58, 1.35);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.3);
    keyLight.position.set(10, 18, 12);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x9bd3ff, 1.1);
    fillLight.position.set(-12, 8, -10);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffe0b5, 0.9);
    rimLight.position.set(0, 6, -14);
    scene.add(rimLight);

    // Ground shadow catcher directly over the OpenStreetMap road
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      new THREE.ShadowMaterial({ opacity: 0.42 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    // Real GLB car pivot group
    const carPivot = new THREE.Group();
    scene.add(carPivot);
    carGroupRef.current = carPivot;

    // Materials applied onto the real Ferrari GLB parts
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(selectedColor),
      metalness: 0.72,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    });
    bodyMatRef.current = bodyMat;

    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.9,
      roughness: 0.18,
    });
    rimMatRef.current = rimMat;

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      metalness: 0.2,
      roughness: 0.08,
      transmission: 0.55,
      transparent: true,
      opacity: 0.86,
    });

    const detailsMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.5,
      roughness: 0.45,
    });

    // Load real Ferrari 458 Italia GLB with local Draco decoder
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/gltf/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);

    loader.load(
      '/models/ferrari.glb',
      gltf => {
        const model = gltf.scene;
        const body = model.getObjectByName('body') as THREE.Mesh | undefined;
        if (body) body.material = bodyMat;

        const glass = model.getObjectByName('glass') as THREE.Mesh | undefined;
        if (glass) glass.material = glassMat;

        const rimNames = ['rim_fl', 'rim_fr', 'rim_rr', 'rim_rl', 'trim'];
        rimNames.forEach(name => {
          const obj = model.getObjectByName(name) as THREE.Mesh | undefined;
          if (obj) obj.material = name === 'trim' ? detailsMat : rimMat;
        });

        const wheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rr', 'wheel_rl'];
        const foundWheels: THREE.Object3D[] = [];
        wheelNames.forEach(name => {
          const w = model.getObjectByName(name);
          if (w) foundWheels.push(w);
        });
        wheelsRef.current = foundWheels;

        model.traverse(node => {
          if ((node as THREE.Mesh).isMesh) {
            node.castShadow = true;
            node.receiveShadow = true;
          }
        });

        // Align Ferrari nose facing -Z (north / up on screen at heading 0°)
        model.scale.setScalar(1.0);
        carPivot.add(model);
        setModelLoaded(true);
      },
      undefined,
      err => {
        console.error('Failed to load car GLB:', err);
        setModelError('Could not load 3D car model (/models/ferrari.glb).');
      }
    );

    // OrbitControls enabled only in GARAGE view
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 4.2;
    controls.maxDistance = 16;
    controls.target.set(0, 0.75, 0);
    controls.enabled = false;
    controlsRef.current = controls;

    // Keyboard listeners
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const code = e.code;
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)
      ) {
        e.preventDefault();
      }
      physRef.current.keys.add(code);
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

    // 60 FPS Driving Simulation & Render Loop
    let rafId = 0;
    let last = performance.now();
    let telemetryAcc = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const p = physRef.current;
      const keys = p.keys;
      const throttle =
        keys.has('KeyW') || keys.has('ArrowUp') || p.touch.up;
      const brake =
        keys.has('KeyS') || keys.has('ArrowDown') || p.touch.down;
      const left =
        keys.has('KeyA') || keys.has('ArrowLeft') || p.touch.left;
      const right =
        keys.has('KeyD') || keys.has('ArrowRight') || p.touch.right;
      const drift = keys.has('Space') || p.touch.drift;
      const boost =
        keys.has('ShiftLeft') || keys.has('ShiftRight') || p.touch.boost;

      const maxMs = ((p.brand.maxSpeedKmh * (boost ? 1.24 : 1.0)) / 3.6);
      const accelMs = (p.brand.accel / 3.6) * (boost ? 1.65 : 1.0);
      const drag = drift ? 2.4 : 0.9;

      if (p.viewMode === 'map') {
        if (throttle) {
          p.speedMs += accelMs * dt;
        } else if (brake) {
          if (p.speedMs > 1) {
            p.speedMs -= accelMs * 1.9 * dt;
          } else {
            p.speedMs -= accelMs * 0.65 * dt;
          }
        } else {
          // Natural rolling friction
          if (Math.abs(p.speedMs) < drag * dt) {
            p.speedMs = 0;
          } else {
            p.speedMs -= Math.sign(p.speedMs) * drag * 4.5 * dt;
          }
        }

        if (drift && p.speedMs > 4) {
          p.speedMs *= 1 - 0.65 * dt;
        }

        p.speedMs = Math.max(-maxMs * 0.3, Math.min(maxMs, p.speedMs));

        // Steering scales naturally with speed
        const steerInput = (left ? -1 : 0) + (right ? 1 : 0);
        p.steerVisual += (steerInput * 0.45 - p.steerVisual) * Math.min(dt * 12, 1);

        if (Math.abs(p.speedMs) > 0.4) {
          const dir = p.speedMs >= 0 ? 1 : -1;
          const speedFactor = Math.min(1, Math.abs(p.speedMs) / 14);
          const turnRate = (drift ? 2.55 : 1.75) * p.brand.handling * speedFactor;
          p.headingRad += steerInput * turnRate * dir * dt;
        }

        // Move real lat/lng on OpenStreetMap!
        const distStep = p.speedMs * dt;
        const dx = Math.sin(p.headingRad) * distStep; // East meters
        const dy = Math.cos(p.headingRad) * distStep; // North meters
        p.lat += dy / 111320;
        p.lng += dx / (111320 * Math.max(0.2, Math.cos((p.lat * Math.PI) / 180)));
        p.distanceM += Math.abs(distStep);

        const speedKmh = Math.abs(p.speedMs * 3.6);
        if (speedKmh > p.topSpeedKmh) p.topSpeedKmh = speedKmh;

        // Pan real OpenStreetMap underneath the car
        if (mapRef.current && Math.abs(distStep) > 0.001) {
          mapRef.current.setView([p.lat, p.lng], mapRef.current.getZoom(), { animate: false });
        }

        // Orient real 3D car to match compass heading (0° = North = facing top of screen)
        if (carGroupRef.current) {
          carGroupRef.current.rotation.y = -p.headingRad;
          // Subtle suspension pitch/roll feel
          carGroupRef.current.rotation.x = (throttle ? -0.02 : brake ? 0.028 : 0) * (boost ? 1.4 : 1);
          carGroupRef.current.rotation.z = p.steerVisual * Math.min(1, Math.abs(p.speedMs) / 25) * 0.06;
        }

        // Spin real wheels & turn front wheels
        for (const w of wheelsRef.current) {
          w.rotation.x -= (p.speedMs / 0.34) * dt * 0.85;
        }

        // Smooth top-angled chase camera
        camera.position.lerp(new THREE.Vector3(0, 7.6, 10.6), Math.min(dt * 5, 1));
        controls.target.lerp(new THREE.Vector3(0, 0.45, 0), Math.min(dt * 5, 1));
        controls.enabled = false;
      } else {
        // Garage turntable mode: drag to inspect the real 3D car close up
        controls.enabled = true;
        if (carGroupRef.current) {
          carGroupRef.current.rotation.y += dt * 0.35;
          carGroupRef.current.rotation.x = 0;
          carGroupRef.current.rotation.z = 0;
        }
        controls.target.lerp(new THREE.Vector3(0, 0.65, 0), Math.min(dt * 5, 1));
      }

      controls.update();
      renderer.render(scene, camera);

      // Update React HUD ~15 times per second for crisp numbers + great perf
      telemetryAcc += dt;
      if (telemetryAcc > 0.065) {
        telemetryAcc = 0;
        const speedKmh = p.speedMs * 3.6;
        const headingDeg = ((p.headingRad * 180) / Math.PI % 360 + 360) % 360;
        setTelemetry({
          speedKmh,
          gear: computeGear(speedKmh),
          headingDeg,
          lat: p.lat,
          lng: p.lng,
          distanceKm: p.distanceM / 1000,
          topSpeedKmh: p.topSpeedKmh,
          boosting: boost && Math.abs(speedKmh) > 5,
          drifting: drift && Math.abs(speedKmh) > 15,
          locationLabel: p.locationLabel,
        });
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      dracoLoader.dispose();
      renderer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update car paint color live on the real GLB mesh
  useEffect(() => {
    if (bodyMatRef.current) {
      bodyMatRef.current.color.set(selectedColor);
    }
  }, [selectedColor]);

  // Move camera to close-up when switching to GARAGE mode
  useEffect(() => {
    if (viewMode === 'garage' && cameraRef.current) {
      cameraRef.current.position.set(4.8, 2.2, 5.2);
    }
  }, [viewMode]);

  const jumpToCity = (city: CityPreset) => {
    setActiveCityId(city.id);
    const p = physRef.current;
    p.lat = city.lat;
    p.lng = city.lng;
    p.headingRad = (city.headingDeg * Math.PI) / 180;
    p.speedMs = 0;
    p.locationLabel = `${city.name}, ${city.country}`;
    mapRef.current?.setView([city.lat, city.lng], city.zoom, { animate: false });
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    if (!q || searching) return;
    setSearching(true);
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`,
        { headers: { Accept: 'application/json' } }
      );
      const data: Array<{ lat: string; lon: string; display_name: string }> = await resp.json();
      if (data.length > 0) {
        const hit = data[0];
        const lat = parseFloat(hit.lat);
        const lng = parseFloat(hit.lon);
        const p = physRef.current;
        p.lat = lat;
        p.lng = lng;
        p.speedMs = 0;
        p.locationLabel = hit.display_name.split(',').slice(0, 2).join(', ');
        setActiveCityId('');
        mapRef.current?.setView([lat, lng], 17, { animate: false });
      }
    } catch (err) {
      console.error('Nominatim search failed:', err);
    } finally {
      setSearching(false);
    }
  };

  const resetCar = () => {
    const city = CITY_PRESETS.find(c => c.id === activeCityId) ?? CITY_PRESETS[0];
    jumpToCity(city);
  };

  const setTouch = (key: keyof typeof physRef.current.touch, val: boolean) => {
    physRef.current.touch[key] = val;
  };

  const absSpeed = Math.round(Math.abs(telemetry.speedKmh));
  const rpmPct = Math.min(100, (absSpeed / selectedBrand.maxSpeedKmh) * 100);

  return (
    <div className={`driving-root ${viewMode === 'garage' ? 'garage-blur' : ''}`}>
      {/* Real OpenStreetMap Canvas */}
      <div ref={mapElRef} className="osm-layer" />

      {/* Transparent Three.js Canvas with Real GLB Car Model */}
      <div
        ref={glElRef}
        className={`car-gl-layer ${viewMode === 'garage' ? 'interactive' : ''}`}
      />

      {!modelLoaded && !modelError && (
        <div className="car-loading-pill">Loading real 3D car model…</div>
      )}
      {modelError && <div className="car-loading-pill error">{modelError}</div>}

      {/* Top-Right City Selector + Nominatim Search + Map Style */}
      <div className="map-topbar">
        <form className="osm-search" onSubmit={handleSearch}>
          <Search size={13} />
          <input
            type="text"
            placeholder="Search any city or road…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            aria-label="Search OpenStreetMap location"
          />
          <button type="submit" disabled={searching}>
            {searching ? '…' : 'GO'}
          </button>
        </form>

        <div className="style-toggle" role="group" aria-label="Map tile style">
          {(['voyager', 'osm', 'night'] as MapStyle[]).map(s => (
            <button
              key={s}
              type="button"
              className={mapStyle === s ? 'active' : ''}
              onClick={() => onChangeMapStyle(s)}
            >
              {s.toUpperCase()}
            </button>
          ))}
          <button type="button" onClick={resetCar} title="Reset car to road">
            <RotateCcw size={13} />
          </button>
        </div>
      </div>

      {/* Left Quick City Jumps */}
      <aside className="city-rail" aria-label="Real-world cities">
        <span className="city-rail-label">LOCATIONS</span>
        {CITY_PRESETS.map(city => (
          <button
            key={city.id}
            type="button"
            className={`city-btn ${activeCityId === city.id ? 'active' : ''}`}
            onClick={() => jumpToCity(city)}
          >
            <strong>{city.country}</strong>
            <span>{city.name}</span>
          </button>
        ))}
      </aside>

      {/* Bottom-Left GPS Telemetry */}
      <div className="gps-panel">
        <div className="gps-loc">
          <Navigation
            size={13}
            style={{ transform: `rotate(${telemetry.headingDeg}deg)` }}
            className="compass-arrow"
          />
          <span>{telemetry.locationLabel}</span>
        </div>
        <div className="gps-coords">
          {telemetry.lat.toFixed(5)}°, {telemetry.lng.toFixed(5)}° ·{' '}
          {Math.round(telemetry.headingDeg)}° · {telemetry.distanceKm.toFixed(2)} km
        </div>
        <div className="controls-hint">
          <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span>
          <span><kbd>SPACE</kbd> Drift</span>
          <span><kbd>SHIFT</kbd> Nitro</span>
        </div>
      </div>

      {/* Bottom-Right Motorsport Speedometer */}
      <div className="speedo-panel">
        <div className="speedo-badges">
          {telemetry.boosting && (
            <span className="hud-badge boost"><Flame size={11} /> NITRO</span>
          )}
          {telemetry.drifting && <span className="hud-badge drift">DRIFT</span>}
          <span className="hud-top">MAX {Math.round(telemetry.topSpeedKmh)}</span>
        </div>
        <div className="speedo-main">
          <span className="speed-num">{absSpeed}</span>
          <div className="speed-unit-col">
            <span className="gear-box">{telemetry.gear}</span>
            <span className="speed-unit">KM/H</span>
          </div>
        </div>
        <div className="rpm-bar">
          <div
            className={`rpm-fill ${telemetry.boosting ? 'boost' : ''}`}
            style={{ width: `${rpmPct}%` }}
          />
        </div>
      </div>

      {/* Compact Touch Controls for mobile / mouse */}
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
    </div>
  );
};
