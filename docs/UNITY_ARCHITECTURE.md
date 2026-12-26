# DRIVES ROAD — Unity 6 (URP) Master Architecture & Pre-Implementation Blueprint

**Status:** Pre-implementation design & audit (React prototype preserved at repo root)  
**Target Engine:** Unity 6 + Universal Render Pipeline (URP) + C#  
**Target Platforms:** PC (Windows x64) & Android (ARM64, IL2CPP)  
**Reference Quality Bar:** Forza Horizon-grade vehicle presentation, physics feel, garage, and activities — set on the **entire real Earth**.

> **Separation Rule:** The existing React + Vite + Three.js + Leaflet web prototype at the repository root remains untouched and deployed at https://drive-roads-alpha.vercel.app. All future Unity 6 work must live in a dedicated `/unity` directory (or separate repository) using Git LFS for binary assets.

---

## 1. Existing Prototype Audit (`main` @ `100219f`)

| Area | Current State | Reusable for Unity 6? |
| --- | --- | --- |
| **`src/physics/vehicleSpecs.ts`** | 5 per-vehicle specs (mass, wheelbase, track, CG height, aero `Cd`/`Cl`, torque curves, gear ratios, brake bias, tire `μ`, suspension stiffness/damping). | **Yes** — direct template for C# `VehicleSpecSO` (`ScriptableObject`). |
| **`src/physics/vehiclePhysics.ts`** | Headless step loop with torque interpolation, shift torque cut, weight transfer, drag/downforce, surface friction, bicycle steering, validated by `scripts/validatePhysics.mjs`. | **Yes** — math & validation benchmarks port cleanly to C# `FixedUpdate` / Unity Jobs. |
| **`public/models/*.glb`** | `ferrari.glb` (1.68 MB, Draco), `concept.glb` (11.23 MB), `buggy.glb` (7.52 MB), `truck.glb` (0.35 MB), `toycar.glb` (5.17 MB). | **Reference only** — verify commercial licensing before shipping (OEM Ferrari likeness requires license; use original fictional designs or licensed assets for release). |
| **`src/components/DrivingGame.tsx`** | Leaflet + OpenStreetMap + Nominatim search + 6 global city presets. | **Concept reference** — city presets & OSM coordinate flow carry over to Unity World Map UI. |
| **`src/three/buildCity3D.ts`** | Stylized 5×5 block grid, textured skyscrapers, park plazas, AABB collision. | **Prototype reference only** — replaced by real Earth chunk streaming + DEM terrain in Unity. |
| **`src/three/carEffects3D.ts` & `weather3D.ts`** | Pooled smoke, skid marks, nitro flames, rain/snow particles. | **Pattern reference** — implement with Unity VFX Graph / GPU Particle System & URP decals. |
| **`src/audio/engineSound.ts`** | Web Audio RPM synth, shift dip, drift screech, horn. | **Pattern reference** — upgrade to FMOD / Wwise or Unity AudioMixer with layered engine recordings. |
| **`src/types/gameState.ts`** | `localStorage` profile, XP, credits, achievements, settings. | **Schema reference** — port to encrypted JSON/SQLite local save + optional cloud sync. |

---

## 2. Unity 6 Repository Layout (`/unity`)

```text
unity/
  Assets/
    _Project/
      Core/            # Bootstrap, GameStateMachine, SaveService, EventBus, SceneLoader
      World/           # FloatingOrigin, GeoCoord, ChunkManager, TerrainStreamer, RoadBuilder, BuildingSpawner
      Vehicles/        # VehicleSpecSO, PhysicsRig, WheelModel, Drivetrain, Aero, Damage, Assists (ABS/TCS/ESC)
      Garage/          # ShowroomController, PaintSystem, UpgradeSystem, EconomyService
      Activities/      # RaceManager, CheckpointSystem, DriftScorer, TimeTrial, DragStrip
      Traffic/         # TrafficSpawner, LaneGraph, AIDriver, DistantTrafficSim, EmergencyAI
      Environment/     # TimeOfDay, WeatherController, RoadWetness, CloudSystem, LightingManager
      Audio/           # EngineAudioRig, TireAudio, EnvironmentAmbience, MixerSnapshots (Interior/Exterior)
      UI/              # UI Toolkit / UXML + USS (MainMenu, HUD, Garage, WorldMap, Settings, Pause)
      Input/           # Unity Input System actions (PC Keyboard/Wheel/Gamepad + Android Touch/Tilt)
      Data/            # ScriptableObjects, Addressables Groups, Localization
    ThirdParty/        # Isolated third-party packages (tracked with licenses)
```

**Assembly Definitions (`.asmdef`):** One `.asmdef` per module (`DriveRoads.Core`, `DriveRoads.Physics`, `DriveRoads.World`, etc.) so `Physics` has zero dependency on `UI` or `Rendering` — keeping unit tests fast and deterministic.

---

## 3. Entire Real Earth Pipeline & World Streaming

Never load the whole Earth into memory. Use **Double-Precision Geo Coordinates (`lat`, `lon`, `alt`) + Floating Origin**:

1. **Coordinate Authority:** Store player, traffic, and chunk anchors in `double` latitude/longitude (or ECEF) converted to local `Vector3` relative to a **Floating Origin** that re-centers whenever the player moves > `1,000 m` from `(0, 0, 0)` (eliminates float jitter across continents).
2. **Geographic Chunking:** Quadkey / S2 / Web-Mercator tile grid at two active tiers:
   - **High Detail (Radius ~1.5 km):** Full road splines, curb colliders, DEM mesh terrain, instanced buildings, street props, active physics traffic AI.
   - **Mid/Horizon Detail (Radius ~15 km):** Low-LOD terrain tiles, major highways, simplified skyline blocks, distant traffic dots.
3. **Data Ingestion Pipeline (decoupled from runtime rendering):**
   - **Roads & Infrastructure:** OpenStreetMap vector tiles / PBF → offline tile server or self-hosted **PMTiles** → spline network with road class (`motorway`, `primary`, `residential`, `track`), lane count, bridges, tunnels, roundabouts, and speed limits.
   - **Elevation (Terrain):** Copernicus GLO-30 / SRTM / AWS Terrarium DEM height tiles → GPU-tessellated or LOD heightmap meshes with surface biome masks (asphalt, gravel, sand, mud, snow).
   - **Buildings & Vegetation:** OSM building footprints extruded procedurally with regional architectural style rules (Mumbai, London, Tokyo, Paris, New York, Dubai, etc.) + land-use biome masks for GPU-instanced trees/foliage.
   - **Offline Cache:** LRU disk cache (`Application.persistentDataPath`) storing downloaded tiles so free roam works offline after caching a region.

---

## 4. Technical Dependencies & Platform Targets

| System | Recommended Package / Tech | Notes |
| --- | --- | --- |
| **Engine & Render** | Unity 6 LTS + URP | Forward+ on PC, tuned Forward on Android with dynamic resolution scaling. |
| **Input** | Unity Input System | Unified bindings for Keyboard, Gamepad, Steering Wheel (PC) and Touch/Tilt (Android). |
| **Assets & Streaming** | Unity Addressables + Git LFS | Async loading/unloading per vehicle & biome bundle; keeps Android APK/AAB small. |
| **Physics & Jobs** | Unity Physics / custom multi-raycast wheel solver + Burst/Jobs | Deterministic `120 Hz` (`0.00833s`) substepped physics for stable high-speed suspension. |
| **UI** | UI Toolkit (UXML/USS) | Crisp, scalable, vector-sharp automotive HUD for PC 4K & mobile landscape. |
| **Audio** | FMOD Studio (or Wwise) | RPM-blended granular engine loops, cabin low-pass occlusion, 3D Doppler traffic. |
| **Geo Data** | Self-hosted PMTiles / OSM PBF + DEM tiles | Avoids public Overpass/tile server rate limits in production. |

---

## 5. Licensing & Legal Requirements

- **OpenStreetMap Data:** **ODbL** — requires visible attribution (`© OpenStreetMap contributors`) and share-alike compliance for derived database adaptations. Do **not** hammer public `tile.openstreetmap.org` or `nominatim.openstreetmap.org` at scale; deploy self-hosted tile/geocoding infrastructure before launch.
- **Vehicle Names, Logos & Designs:** Real OEM brands (Ferrari, Porsche, Lamborghini, BMW, etc.) and exact commercial silhouettes require licensing agreements. For an independent commercial release, use **original fictional automotive marques** or secure formal licenses.
- **Sample `.glb` Models:** Verify individual asset licenses (`ferrari.glb` from Three.js examples, Khronos `glTF-Sample-Assets`, `CesiumMilkTruck`) before distributing in commercial builds.
- **Elevation & Imagery:** Check terms of Copernicus DEM (free with attribution), SRTM (public domain), or commercial providers (Mapbox/Cesium ion) if used.

---

## 6. Phased Development Roadmap & Acceptance Criteria

| Phase | Milestone | Acceptance Criteria |
| --- | --- | --- |
| **P0** | Unity 6 Project Foundation | Empty URP scene builds cleanly to Windows x64 & Android ARM64; `.asmdef` graph compiles with 0 warnings; Input System + Save/Load unit tests pass. |
| **P1** | Vehicle Physics Sandbox | 3 distinct vehicle classes (Supercar, Off-Road Buggy, Heavy Truck) pass automated 0–100 km/h, 100–0 braking, skidpad grip, and surface tests (`asphalt`/`gravel`/`snow`) at `120 Hz`. |
| **P2** | Real Earth Chunk Streaming (Single Region) | Stream 10×10 km real OSM road + DEM terrain around a test city with zero frame drops >16 ms on PC, floating origin active, LRU cache working offline. |
| **P3** | Showroom, Garage & Customization | 3D turntable garage, paint/metallic/matte materials, wheel swap, performance tuning updating real physics `ScriptableObject` stats, persistent save/load. |
| **P4** | Activities, Traffic AI & Weather | Circuit/Sprint/Drift/Time Trial events with rewards; 50+ nearby pooled AI traffic vehicles obeying lanes/intersections; dynamic day/night + rain/fog/snow affecting grip & visibility. |
| **P5** | Cockpit Audio, Android Optimization & Release | First-person cockpit with working gauges & interior/exterior audio snapshot; 60 FPS on mid-tier PC, stable 30–60 FPS thermal profile on Android; store legal/attribution screens complete. |
