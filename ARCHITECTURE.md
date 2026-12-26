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
    engineSound.ts       # Web Audio RPM synth, screech, nitro whoosh, horn
  components/
    CityDrive3D.tsx/.css # 3D street driving engine, physics, cameras, HUD, minimap
    DrivingGame.tsx/.css # Interactive OpenStreetMap (Leaflet) explorer
    HeaderOverlay.tsx/.css
    SettingsDrawer.tsx/.css
  data/
    cars.ts              # 5 distinct GLB specs + 6 city presets
  three/
    buildCity3D.ts       # Procedural 3D city grid, textured skyscrapers, parks, colliders
    carEffects3D.ts      # Nitro flames, drift smoke pool, tire skid pool, headlights
    weather3D.ts         # Rain/snow particle pool + fog/grip multipliers
    traffic3D.ts         # Lane-based AI traffic system with proximity braking
  types/
    gameState.ts         # Save/load, profile, achievements, GameSettings
    settings.ts          # Re-exports for settings types
  App.tsx / App.css
  main.tsx / index.css
```

## Key Design Decisions
1. **Physics outside React render loop:** High-frequency state (`x`, `z`, `vx`, `vz`, `headingRad`, `nitro`, `fuel`, `damage`, particle pools) lives in `useRef` and updates at 60 FPS; React HUD updates are throttled (~15 Hz) to keep rendering smooth.
2. **Real distinct `.glb` models only:** Each selectable vehicle loads its own unique `.glb` geometry, normalized via `THREE.Box3` to sit at `y = 0` facing `-Z`.
3. **Graceful degradation:** Fuel and damage systems are toggleable in Settings, audio initializes only after user interaction, and all features work client-side with zero backend requirement.
