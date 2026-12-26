# DRIVES ROAD — Master 27-Section Roadmap

> **Transparency Note:** Drives Road is currently a **React + Vite + TypeScript + Three.js + Leaflet** web prototype. Items checked **`[x]`** are genuinely implemented and working in the live build at https://drive-roads-alpha.vercel.app. Items left **`[ ]`** are planned for future milestones (e.g., native Unity/Unreal PC & Android builds, full-Earth streaming, multiplayer backend, licensed vehicle fleets).

## 1. Core Game Foundation
- [x] Modular web game architecture (`src/three`, `src/audio`, `src/components`, `src/data`, `src/types`)
- [x] Main 60 FPS animation/simulation loop (`requestAnimationFrame` with delta clamping)
- [x] Game state management (React state + physics ref separation)
- [x] Loading indicator & model load error handling
- [x] Local save/load system (`localStorage`: profile, XP, credits, stats, achievements, settings)
- [x] Player profile, XP, level progression, credits & statistics tracking
- [x] Live achievement system with unlock toast notifications
- [ ] Native PC executable (Windows)
- [ ] Native Android build (APK / AAB)
- [ ] Cloud saves & crash recovery telemetry

## 2. World & Geography System
- [x] Real-world OpenStreetMap explorer (`OSM MAP` tab with Leaflet + Nominatim search)
- [x] Real-world coordinates (lat/lng) & 6 global city presets (Mumbai, London, Paris, Tokyo, New York, Dubai)
- [x] Live single-tile real-world OSM 3D driving (`src/world/osmOverpass.ts`, `realWorldBuilder.ts`): draped roads, extruded building footprints, parks, water polygons
- [x] Real AWS Terrarium DEM elevation heightfield (`src/world/demTerrain.ts`) with bilinear height sampling & slope alignment
- [x] Live road name & surface type detection (`src/world/spatialQueries.ts`: asphalt / dirt / off-road grass)
- [ ] Continuous multi-chunk planet-scale streaming with Floating Origin & offline LRU disk cache
- [ ] Self-hosted PMTiles / Overture Maps pipeline for production scale (avoiding public Overpass rate limits)
- [ ] Cliffs, deserts, mud, terrain deformation, toll plazas, tunnels, flyovers

## 3. World Streaming System
- [x] Object pooling for smoke particles, tire skid marks, and weather particles
- [x] In-memory GLB model caching across vehicle switches
- [x] Draco mesh decompression (`/draco/gltf/`)
- [ ] Geographic chunk streaming / dynamic unloading
- [ ] LOD, occlusion culling, offline tile cache

## 4. Vehicle Collection
- [x] 5 distinct real 3D `.glb` vehicle models:
  - Ferrari 458 Italia (`Supercar`, paintable)
  - Khronos Concept GT (`Concept`, paintable)
  - Khronos Desert Buggy (`Off-Road`)
  - Cesium Delivery Truck (`Truck`, spinning axles)
  - Khronos Classic Roadster (`Classic`)
- [x] Paint color customization (metallic clearcoat swatches on paintable models)
- [x] Interactive `GARAGE` 360° orbit inspection
- [ ] Full 25 vehicle categories with interiors, body kits, engine upgrades & dealership economy
- [ ] Commercial manufacturer licensing or original fictional fleet

## 5. Vehicle Physics & Driving
- [x] Pure headless vehicle physics (`src/physics/vehiclePhysics.ts`, `vehicleSpecs.ts`): torque curve, 5–7 speed auto transmission, aero drag/downforce, axle load transfer
- [x] Vector velocity (`vx`, `vz`) with lateral tire grip & real drift slip angle
- [x] Terrain slope pitch/roll alignment & terrain-anchored tire skid marks / drift smoke
- [x] Surface-dependent grip & rolling resistance (dry asphalt, wet asphalt, snow, sand/dirt, grass/off-road)
- [x] Real OSM building polygon collision resolution with rebound impulse, camera shake & damage penalty
- [x] Keyboard (`WASD`/Arrows, `Space` drift, `Shift` nitro, `C` camera, `H` horn, `L` lights, `P`/`Esc` pause) + mobile touch controls
- [x] Adjustable physics modes (`ARCADE` / `DRIFT` / `REALISTIC`), tire grip & steering sensitivity sliders
- [ ] Manual clutch / full multi-raycast suspension / steering wheel force feedback

## 6. Vehicle Interior & Immersion
- [x] 3 driving cameras (`CHASE`, `HOOD`, `ROOF`) + `GARAGE` free orbit
- [x] Dynamic speed FOV kick, suspension pitch/roll, camera shake on impact
- [x] Working speedometer, RPM bar, gear box, nitro bar, fuel bar, damage bar
- [ ] Full modeled cockpit interiors with animated steering wheel, pedals & mirrors

## 7. Traffic AI
- [x] Standalone lane-based AI traffic module (`src/three/traffic3D.ts`) for the legacy grid city
- [ ] Real-world OSM road-graph AI traffic spawning, lane following & proximity braking
- [ ] Intersection traffic signals, overtaking, lane changing, jams & emergency vehicles

## 8. Pedestrians & NPCs
- [ ] Pedestrian spawning, walking animations, sidewalk navigation & crossings

## 9. Weather System
- [x] 4 real-time weather modes (`CLEAR`, `RAIN`, `FOG`, `SNOW`)
- [x] Pooled 3D falling rain streaks / snowflakes around the car
- [x] Weather-dependent fog density & road tire grip (`RAIN`: `0.65x`, `SNOW`: `0.45x`)
- [ ] Thunderstorms, wet road puddles, water spray, windshield wipers & live weather API

## 10. Time & Environment
- [x] 3 lighting modes (`DAY`, `SUNSET`, `NIGHT`)
- [x] Dynamic sunlight, hemisphere fill, sky/fog tones, glowing building windows & streetlamps
- [x] Toggleable car headlight beams & road spotlight (`L`)
- [ ] Continuous solar cycle, stars, moon, dynamic clouds & seasonal vegetation

## 11. Sound Design
- [x] Procedural Web Audio engine (`src/audio/engineSound.ts`)
- [x] Dynamic RPM engine synth, nitro boost whoosh, drift tire screech & dual-tone horn (`H`)
- [x] On/off toggle in Settings
- [ ] Recorded engine samples, 3D positional traffic audio, rain/wind ambience & Doppler effect

## 12. Map & Navigation
- [x] Real-world OpenStreetMap explorer (`OSM MAP` tab with Leaflet + Nominatim search)
- [x] Live A\* road-graph GPS route planner (`src/world/roadGraph.ts`) with 3D cyan route line, destination beacon, minimap overlay & arrival reward
- [x] Pure hierarchical tile & floating-origin streaming foundation (`src/world/worldStreaming.ts`, unit-tested)
- [x] Live 2D Canvas minimap inside 3D driving mode showing real OSM roads, buildings, GPS route & player chevron
- [ ] Turn-by-turn voice guidance & multi-tile cross-country routing (e.g., Mumbai → Delhi)

## 13. Game Modes
- [x] Free roam 3D city driving + OpenStreetMap exploration + Garage inspection
- [ ] Career mode, driving school, delivery missions, time trials & multiplayer convoys

## 14. Economy & Progression
- [x] Persistent XP, player levels, credits, distance stats & 5 unlockable achievements
- [ ] Vehicle purchasing, mission payouts & daily challenges

## 15. Vehicle Maintenance & 16. Damage System
- [x] Optional fuel consumption meter & warning icon
- [x] Optional collision damage meter with top-speed penalty
- [x] Instant refuel & repair action (`Wrench` button / Pause menu reset)
- [ ] Visual dents/scratches, tyre wear, overheating & physical service stations

## 17. User Interface & UX
- [x] Dark automotive cartography UI (`DRIVES ROAD`)
- [x] `DRIVE` / `GARAGE` / `OSM MAP` / `SETTINGS` header navigation
- [x] Dedicated slide-out `SettingsDrawer` (vehicles, paint, physics, weather, lighting, camera, audio, HUD toggles, achievements)
- [x] Pause menu (`Esc` / `P`) & achievement toast notifications
- [x] Responsive mobile layout with touch driving pad

## 18–27. Controls, Rendering, Optimization, Online, Accessibility, Security, QA, Release, Advanced, PM
- [x] Clean Git repository with `.gitignore` & automated Vercel CI/CD deployments
- [x] TypeScript strict mode (`tsc --noEmit`) & Vite production build verification
- [x] Automated headless physics assertions (`scripts/validatePhysics.mjs`) & world spatial/collision unit tests (`scripts/testWorldSystems.mjs`) via `npm test`
- [x] `ARCHITECTURE.md` and `ROADMAP.md` documentation
- [ ] Steering wheel / gamepad / tilt steering / custom key bindings
- [ ] Browser E2E test suite (Playwright/WebGL smoke tests)
- [ ] Account auth, cloud backend, multiplayer, store release assets & Unity migration (if pursued)
