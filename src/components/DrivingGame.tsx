import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Flame, MapPin, Navigation, RotateCcw, Search, ZoomIn, ZoomOut } from 'lucide-react';
import { CITY_PRESETS, type CarBrandSpec, type CityPreset } from '../data/cars';
import type { ViewMode } from './HeaderOverlay';
import './DrivingGame.css';

export type MapStyle = 'osm' | 'voyager' | 'night';

const TILE_LAYERS: Record<MapStyle, { url: string; attr: string }> = {
  osm: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '© OpenStreetMap contributors',
  },
  voyager: {
    url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png',
    attr: '© OpenStreetMap contributors © CARTO',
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
  onDriveAtLocation?: (lat: number, lng: number, label: string) => void;
}

interface TelemetryState {
  speedKmh: number;
  gear: string;
  headingDeg: number;
  lat: number;
  lng: number;
  zoom: number;
  distanceKm: number;
  topSpeedKmh: number;
  boosting: boolean;
  drifting: boolean;
  locationLabel: string;
}

interface LoadedCarAsset {
  group: THREE.Group;
  wheels: THREE.Object3D[];
  paintMaterials: Array<THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial>;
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

  // Compute unscaled bounds
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxHoriz = Math.max(size.x, size.z, 0.001);
  const scale = spec.targetLength / maxHoriz;
  root.scale.multiplyScalar(scale);

  // Re-compute after scale to ground cleanly at y = 0 and center x/z = 0
  const scaledBox = new THREE.Box3().setFromObject(root);
  const scaledCenter = new THREE.Vector3();
  scaledBox.getCenter(scaledCenter);
  root.position.x -= scaledCenter.x;
  root.position.z -= scaledCenter.z;
  root.position.y -= scaledBox.min.y;

  wrapper.add(root);
  return wrapper;
}

export const DrivingGame: React.FC<DrivingGameProps> = ({
  selectedBrand,
  selectedColor,
  viewMode,
  mapStyle,
  onChangeMapStyle,
  onDriveAtLocation,
}) => {
  const mapElRef = useRef<HTMLDivElement | null>(null);
  const glElRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const pinRef = useRef<L.CircleMarker | null>(null);

  const carPivotRef = useRef<THREE.Group | null>(null);
  const activeAssetRef = useRef<LoadedCarAsset | null>(null);
  const assetCacheRef = useRef<Map<string, LoadedCarAsset>>(new Map());
  const gltfLoaderRef = useRef<GLTFLoader | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);

  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState<string | null>(null);
  const [activeCityId, setActiveCityId] = useState<string>(CITY_PRESETS[0].id);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [inspectedPoint, setInspectedPoint] = useState<{ lat: number; lng: number } | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetryState>({
    speedKmh: 0,
    gear: 'N',
    headingDeg: CITY_PRESETS[0].headingDeg,
    lat: CITY_PRESETS[0].lat,
    lng: CITY_PRESETS[0].lng,
    zoom: 14,
    distanceKm: 0,
    topSpeedKmh: 0,
    boosting: false,
    drifting: false,
    locationLabel: `${CITY_PRESETS[0].name}, ${CITY_PRESETS[0].country}`,
  });

  const physRef = useRef({
    lat: CITY_PRESETS[0].lat,
    lng: CITY_PRESETS[0].lng,
    headingRad: (CITY_PRESETS[0].headingDeg * Math.PI) / 180,
    speedMs: 0,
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

  // 1. Initialize real OpenStreetMap Leaflet map
  useEffect(() => {
    const el = mapElRef.current;
    if (!el || mapRef.current) return;

    const city = CITY_PRESETS[0];
    const map = L.map(el, {
      center: [city.lat, city.lng],
      zoom: 14,
      zoomControl: false,
      attributionControl: true,
    });

    const layer = TILE_LAYERS[mapStyle];
    tileRef.current = L.tileLayer(layer.url, {
      attribution: layer.attr,
      maxZoom: 19,
    }).addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (physRef.current.viewMode !== 'explore') return;
      const { lat, lng } = e.latlng;
      physRef.current.lat = lat;
      physRef.current.lng = lng;
      setInspectedPoint({ lat, lng });

      if (pinRef.current) {
        pinRef.current.setLatLng([lat, lng]);
      } else {
        pinRef.current = L.circleMarker([lat, lng], {
          radius: 7,
          color: '#10140d',
          weight: 2,
          fillColor: '#d1fa61',
          fillOpacity: 1,
        }).addTo(map);
      }

      setTelemetry(prev => ({
        ...prev,
        lat,
        lng,
        zoom: map.getZoom(),
      }));
    });

    map.on('moveend zoomend', () => {
      if (physRef.current.viewMode === 'explore') {
        const c = map.getCenter();
        physRef.current.lat = c.lat;
        physRef.current.lng = c.lng;
        setTelemetry(prev => ({
          ...prev,
          lat: c.lat,
          lng: c.lng,
          zoom: map.getZoom(),
        }));
      }
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      pinRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle Leaflet interactivity when switching between OSM MAP & DRIVE / GARAGE
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (viewMode === 'explore') {
      map.dragging.enable();
      map.scrollWheelZoom.enable();
      map.doubleClickZoom.enable();
      map.boxZoom.enable();
      if (pinRef.current) pinRef.current.setStyle({ opacity: 1, fillOpacity: 1 });
    } else {
      map.dragging.disable();
      map.scrollWheelZoom.disable();
      map.doubleClickZoom.disable();
      map.boxZoom.disable();
      if (pinRef.current) pinRef.current.setStyle({ opacity: 0, fillOpacity: 0 });
      if (viewMode === 'map') {
        map.setView([physRef.current.lat, physRef.current.lng], 17, { animate: false });
      }
    }
  }, [viewMode]);

  // Swap OpenStreetMap tile style live
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    const layer = TILE_LAYERS[mapStyle];
    tileRef.current = L.tileLayer(layer.url, {
      attribution: layer.attr,
      maxZoom: 19,
    }).addTo(map);
  }, [mapStyle]);

  // 2. Initialize Transparent Three.js Overlay (only shown in DRIVE / GARAGE modes)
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

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(16, 16),
      new THREE.ShadowMaterial({ opacity: 0.42 })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    const carPivot = new THREE.Group();
    scene.add(carPivot);
    carPivotRef.current = carPivot;

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/gltf/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    gltfLoaderRef.current = loader;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minDistance = 4.2;
    controls.maxDistance = 16;
    controls.target.set(0, 0.75, 0);
    controls.enabled = false;
    controlsRef.current = controls;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (physRef.current.viewMode !== 'map') return;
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

    let rafId = 0;
    let last = performance.now();
    let telemetryAcc = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;

      const p = physRef.current;

      if (p.viewMode === 'explore') {
        renderer.clear();
        return;
      }

      const keys = p.keys;
      const throttle = keys.has('KeyW') || keys.has('ArrowUp') || p.touch.up;
      const brake = keys.has('KeyS') || keys.has('ArrowDown') || p.touch.down;
      const left = keys.has('KeyA') || keys.has('ArrowLeft') || p.touch.left;
      const right = keys.has('KeyD') || keys.has('ArrowRight') || p.touch.right;
      const drift = keys.has('Space') || p.touch.drift;
      const boost = keys.has('ShiftLeft') || keys.has('ShiftRight') || p.touch.boost;

      const maxMs = (p.brand.maxSpeedKmh * (boost ? 1.24 : 1.0)) / 3.6;
      const accelMs = (p.brand.accel / 3.6) * (boost ? 1.65 : 1.0);
      const drag = drift ? 2.4 : 0.9;

      if (p.viewMode === 'map') {
        if (throttle) {
          p.speedMs += accelMs * dt;
        } else if (brake) {
          p.speedMs -= accelMs * (p.speedMs > 1 ? 1.9 : 0.65) * dt;
        } else {
          if (Math.abs(p.speedMs) < drag * dt) p.speedMs = 0;
          else p.speedMs -= Math.sign(p.speedMs) * drag * 4.5 * dt;
        }

        if (drift && p.speedMs > 4) p.speedMs *= 1 - 0.65 * dt;
        p.speedMs = Math.max(-maxMs * 0.3, Math.min(maxMs, p.speedMs));

        const steerInput = (left ? -1 : 0) + (right ? 1 : 0);
        p.steerVisual += (steerInput * 0.45 - p.steerVisual) * Math.min(dt * 12, 1);

        if (Math.abs(p.speedMs) > 0.4) {
          const dir = p.speedMs >= 0 ? 1 : -1;
          const speedFactor = Math.min(1, Math.abs(p.speedMs) / 14);
          const turnRate = (drift ? 2.55 : 1.75) * p.brand.handling * speedFactor;
          p.headingRad += steerInput * turnRate * dir * dt;
        }

        const distStep = p.speedMs * dt;
        const dx = Math.sin(p.headingRad) * distStep;
        const dy = Math.cos(p.headingRad) * distStep;
        p.lat += dy / 111320;
        p.lng += dx / (111320 * Math.max(0.2, Math.cos((p.lat * Math.PI) / 180)));
        p.distanceM += Math.abs(distStep);

        const speedKmh = Math.abs(p.speedMs * 3.6);
        if (speedKmh > p.topSpeedKmh) p.topSpeedKmh = speedKmh;

        if (mapRef.current && Math.abs(distStep) > 0.001) {
          mapRef.current.setView([p.lat, p.lng], mapRef.current.getZoom(), { animate: false });
        }

        carPivot.rotation.y = -p.headingRad;
        carPivot.rotation.x = (throttle ? -0.02 : brake ? 0.028 : 0) * (boost ? 1.4 : 1);
        carPivot.rotation.z = p.steerVisual * Math.min(1, Math.abs(p.speedMs) / 25) * 0.06;

        const asset = activeAssetRef.current;
        if (asset) {
          for (const w of asset.wheels) {
            w.rotation.x -= (p.speedMs / 0.34) * dt * 0.85;
          }
        }

        camera.position.lerp(new THREE.Vector3(0, 7.6, 10.6), Math.min(dt * 5, 1));
        controls.target.lerp(new THREE.Vector3(0, 0.45, 0), Math.min(dt * 5, 1));
        controls.enabled = false;
      } else {
        controls.enabled = true;
        carPivot.rotation.y += dt * 0.35;
        carPivot.rotation.x = 0;
        carPivot.rotation.z = 0;
        controls.target.lerp(new THREE.Vector3(0, 0.7, 0), Math.min(dt * 5, 1));
      }

      controls.update();
      renderer.render(scene, camera);

      telemetryAcc += dt;
      if (telemetryAcc > 0.065) {
        telemetryAcc = 0;
        const speedKmh = p.speedMs * 3.6;
        const headingDeg = (((p.headingRad * 180) / Math.PI) % 360 + 360) % 360;
        setTelemetry({
          speedKmh,
          gear: computeGear(speedKmh),
          headingDeg,
          lat: p.lat,
          lng: p.lng,
          zoom: mapRef.current?.getZoom() ?? 17,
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

  // 3. Load & swap the ACTUAL distinct GLB 3D model when selectedBrand changes
  useEffect(() => {
    const pivot = carPivotRef.current;
    const loader = gltfLoaderRef.current;
    if (!pivot || !loader) return;

    let cancelled = false;
    setModelError(null);

    const mountAsset = (asset: LoadedCarAsset) => {
      if (cancelled) return;
      if (activeAssetRef.current) {
        pivot.remove(activeAssetRef.current.group);
      }
      if (selectedBrand.paintable) {
        asset.paintMaterials.forEach(m => m.color.set(selectedColor));
      }
      pivot.add(asset.group);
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
          // Hide the cloth display mat underneath Khronos ToyCar.glb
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

        const normalizedGroup = normalizeModel(root, selectedBrand);
        const asset: LoadedCarAsset = { group: normalizedGroup, wheels, paintMaterials };
        assetCacheRef.current.set(selectedBrand.id, asset);
        mountAsset(asset);
      },
      undefined,
      err => {
        if (cancelled) return;
        console.error(`Failed to load ${selectedBrand.modelUrl}:`, err);
        setModelLoading(false);
        setModelError(`Failed to load ${selectedBrand.model} (${selectedBrand.modelUrl})`);
      }
    );

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBrand]);

  // Apply live paint color swatch only to paintable exterior materials
  useEffect(() => {
    if (!selectedBrand.paintable || !activeAssetRef.current) return;
    activeAssetRef.current.paintMaterials.forEach(m => m.color.set(selectedColor));
  }, [selectedColor, selectedBrand.paintable]);

  useEffect(() => {
    if (viewMode === 'garage' && cameraRef.current) {
      cameraRef.current.position.set(5.2, 2.3, 5.6);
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
    const targetZoom = viewMode === 'explore' ? 14 : city.zoom;
    mapRef.current?.setView([city.lat, city.lng], targetZoom, { animate: viewMode === 'explore' });
    setTelemetry(prev => ({ ...prev, lat: city.lat, lng: city.lng, zoom: targetZoom, locationLabel: p.locationLabel }));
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
        const label = hit.display_name.split(',').slice(0, 2).join(', ');
        const p = physRef.current;
        p.lat = lat;
        p.lng = lng;
        p.speedMs = 0;
        p.locationLabel = label;
        setActiveCityId('');
        setInspectedPoint({ lat, lng });
        const targetZoom = viewMode === 'explore' ? 14 : 17;
        mapRef.current?.setView([lat, lng], targetZoom, { animate: false });
        setTelemetry(prev => ({ ...prev, lat, lng, zoom: targetZoom, locationLabel: label }));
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

      {/* Transparent Three.js Canvas with Real Distinct GLB Car Models */}
      <div
        ref={glElRef}
        className={`car-gl-layer ${viewMode === 'garage' ? 'interactive' : ''} ${viewMode === 'explore' ? 'hidden' : ''}`}
      />

      {viewMode !== 'explore' && modelLoading && (
        <div className="car-loading-pill">Loading {selectedBrand.brand} {selectedBrand.model} 3D model…</div>
      )}
      {viewMode !== 'explore' && modelError && (
        <div className="car-loading-pill error">{modelError}</div>
      )}

      {/* Top-Right Search + Tile Style Switcher */}
      <div className="map-topbar">
        <form className="osm-search" onSubmit={handleSearch}>
          <Search size={13} />
          <input
            type="text"
            placeholder="Search OpenStreetMap…"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            aria-label="Search OpenStreetMap location"
          />
          <button type="submit" disabled={searching}>
            {searching ? '…' : 'GO'}
          </button>
        </form>

        <div className="style-toggle" role="group" aria-label="Map tile style">
          {(['osm', 'voyager', 'night'] as MapStyle[]).map(s => (
            <button
              key={s}
              type="button"
              className={mapStyle === s ? 'active' : ''}
              onClick={() => onChangeMapStyle(s)}
            >
              {s.toUpperCase()}
            </button>
          ))}
          {viewMode === 'explore' && (
            <>
              <button type="button" onClick={() => mapRef.current?.zoomIn()} title="Zoom in">
                <ZoomIn size={13} />
              </button>
              <button type="button" onClick={() => mapRef.current?.zoomOut()} title="Zoom out">
                <ZoomOut size={13} />
              </button>
            </>
          )}
          <button type="button" onClick={resetCar} title="Reset location">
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

      {/* Bottom-Left GPS Telemetry / Inspected Point */}
      <div className="gps-panel">
        <div className="gps-loc">
          {viewMode === 'explore' ? (
            <MapPin size={13} className="compass-arrow" />
          ) : (
            <Navigation
              size={13}
              style={{ transform: `rotate(${telemetry.headingDeg}deg)` }}
              className="compass-arrow"
            />
          )}
          <span>{telemetry.locationLabel}</span>
        </div>
        <div className="gps-coords">
          {telemetry.lat.toFixed(5)}°, {telemetry.lng.toFixed(5)}° · Z{telemetry.zoom}
          {viewMode !== 'explore' && ` · ${Math.round(telemetry.headingDeg)}° · ${telemetry.distanceKm.toFixed(2)} km`}
        </div>
        {viewMode === 'explore' ? (
          <div className="controls-hint" style={{ gap: 10, alignItems: 'center' }}>
            <span>
              {inspectedPoint
                ? `Pinned: ${inspectedPoint.lat.toFixed(5)}, ${inspectedPoint.lng.toFixed(5)}`
                : 'Click anywhere on OpenStreetMap to pick a spawn road'}
            </span>
            {onDriveAtLocation && (
              <button
                type="button"
                onClick={() =>
                  onDriveAtLocation(
                    inspectedPoint?.lat ?? telemetry.lat,
                    inspectedPoint?.lng ?? telemetry.lng,
                    telemetry.locationLabel
                  )
                }
                style={{
                  padding: '4px 10px',
                  border: 'none',
                  background: '#d1fa61',
                  color: '#10140d',
                  fontFamily: "'DM Mono', monospace",
                  fontSize: '0.62rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                DRIVE HERE →
              </button>
            )}
          </div>
        ) : (
          <div className="controls-hint">
            <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span>
            <span><kbd>SPACE</kbd> Drift</span>
            <span><kbd>SHIFT</kbd> Nitro</span>
          </div>
        )}
      </div>

      {/* Bottom-Right Speedometer (only in DRIVE / GARAGE modes) */}
      {viewMode !== 'explore' && (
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
      )}

      {/* Touch Driving Controls (mobile / narrow viewports) */}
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
