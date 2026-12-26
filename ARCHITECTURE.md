# DRIVES ROAD — Architecture Overview

## Stack
- **Frontend:** React 18, TypeScript (strict), Vite 5
- **3D Engine:** Three.js (`GLTFLoader`, `DRACOLoader`, `OrbitControls`)
- **Real-World Map:** Leaflet + OpenStreetMap tiles + Nominatim search
- **Audio:** Procedural Web Audio API (`src/audio/engineSound.ts`)
- **Persistence:** Browser `localStorage` (`src/types/gameState.ts`)
- **Hosting / CI:** GitHub (`Deepanshu1512/drive-roads`) → Vercel auto-deploy

## Directory Structure
```text
public/
  draco/gltf/            # Local Draco WASM decoder for compressed GLB models
  models/                # 5 distinct real 3D .glb vehicles
    ferrari.glb          # Ferrari 458 Italia (Draco)
    concept.glb          # Khronos Concept GT (PBR)
    buggy.glb            # Khronos Desert Buggy
    truck.glb            # Cesium Delivery Truck
    toycar.glb           # Khronos Classic Roadster
src/
  audio/
    engineSound.ts       # Web Audio RPM synth, shift dip, screech, nitro whoosh, horn
  components/
    CityDrive3D.tsx/.css # 3D real-world driving engine, physics, cameras, HUD, minimap
    DrivingGame.tsx/.css # Interactive OpenStreetMap (Leaflet) explorer
    HeaderOverlay.tsx/.css
    SettingsDrawer.tsx/.css
  data/
    cars.ts              # 5 distinct GLB specs + 6 city presets
  physics/
    vehiclePhysics.ts    # Pure headless bicycle-model + torque-curve + 5-7 speed transmission
    vehicleSpecs.ts      # Per-vehicle specs & surface friction table
  world/
    geo.ts               # WGS84 <-> local ENU meters & Web-Mercator tile math
    demTerrain.ts        # AWS Terrarium DEM elevation heightfield loader & bilinear sampler
    osmOverpass.ts       # OpenStreetMap Overpass fetcher (roads, buildings, parks, water)
    spatialQueries.ts    # Pure AABB/polygon collision & road surface lookup helpers
    roadGraph.ts         # Connected OSM road graph + A* GPS route planner
    worldStreaming.ts    # Pure hierarchical tile LOD, predictive prefetch & floating-origin manager
    realWorldBuilder.ts  # Draped 3D road ribbons, DEM terrain mesh, extruded footprints
  three/
    buildCity3D.ts       # Legacy procedural 3D city grid (kept isolated from real-world mode)
    carEffects3D.ts      # Nitro flames, terrain-anchored drift smoke & skid pools, headlights
    weather3D.ts         # Rain/snow particle pool + fog/grip multipliers
    traffic3D.ts         # Lane-based AI traffic module (not yet wired into OSM real-world mode)
  types/
    gameState.ts         # Save/load, profile, achievements, GameSettings
    settings.ts          # Re-exports for settings types
scripts/
  validatePhysics.mjs    # Automated headless physics benchmark & assertions
  testWorldSystems.mjs   # Unit tests for geo math, collisions & road surface detection
docs/
  GLOBAL_WORLD_ENGINE.md # Target Unity 6 LTS planet-scale world design & Milestone 1 spec
  UNITY_ARCHITECTURE.md  # Target native PC/Android architecture plan
  App.tsx / App.css
  main.tsx / index.css
```

## Key Design Decisions
1. **Physics outside React render loop:** High-frequency state (`x`, `z`, `vx`, `vz`, `headingRad`, `nitro`, `fuel`, `damage`, particle pools) lives in `useRef` and updates at 60 FPS; React HUD updates are throttled (~15 Hz) to keep rendering smooth.
2. **Real distinct `.glb` models only:** Each selectable vehicle loads its own unique `.glb` geometry, normalized via `THREE.Box3` to sit at `y = 0` facing `-Z`.
3. **Pure testable simulation modules:** Both `src/physics/` and `src/world/geo.ts` + `src/world/spatialQueries.ts` have zero Three.js or DOM dependencies so Node.js tests (`npm test`) validate the exact production code.
4. **Graceful degradation:** Fuel and damage systems are toggleable in Settings, audio initializes only after user interaction, and all features work client-side with zero backend requirement.
5. **Following shadow frustum & slope alignment:** Vehicle pitch/roll smoothly tracks the actual DEM heightfield slope, drift smoke and skid marks anchor to `carPos.y`, and the directional sunlight shadow camera tracks the player across the loaded tile.
