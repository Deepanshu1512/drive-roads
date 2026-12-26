# PROJECT EARTH DRIVE — Master Technical Architecture (UE5 + Web Vertical Slice)

> **Honesty & Scope Note:** Unreal Engine 5 is not installed in this development workspace. This document serves as the **production UE5 architecture blueprint** for **Project Earth Drive** (all 10 required foundation sections + 12-phase roadmap). The live, playable, tested vertical slice currently running in this repository is built with **React + TypeScript + Vite + Three.js + Leaflet** using real OpenStreetMap (Overpass) and AWS Terrarium DEM data, with pure headless simulation modules (`src/physics/`, `src/world/`) designed to mirror the C++ architecture directly.

---

## 1. Recommended Unreal Engine 5 Configuration

| Setting | Recommended Value | Rationale |
| --- | --- | --- |
| **Engine Version** | Unreal Engine 5.5+ (C++ primary, Blueprints for UI/tunables) | Mature LWC, World Partition, PCG Framework, Chaos Vehicles |
| **Large World Coordinates (LWC)** | Enabled (64-bit `double` transforms) + custom `GeoAnchor` floating origin | Prevents jitter when driving cross-country / intercontinental |
| **World Partition** | Enabled per active regional cell + custom `UEarthStreamingSubsystem` | UE5 World Partition handles local actors; custom subsystem streams global tiles |
| **Rendering** | Nanite (foliage/buildings/props where static), Lumen (GI + reflections), Virtual Shadow Maps | High visual fidelity with scalable Scalability Groups (`Low`–`Cinematic`) |
| **Procedural Content** | UE5 PCG Framework (seeded deterministically from OSM/tile IDs) | Region-aware facades, streetlights, signs, vegetation without inflating disk size |
| **Physics** | Chaos Vehicles (`UChaosWheeledVehicleMovementComponent`) or custom Pacejka tire model | Arcade-accessible sim physics with surface-specific friction curves |
| **Audio** | MetaSounds + Quartz | Dynamic RPM synthesis, turbo/blowoff, surface audio, weather ambience |
| **Networking** | Dedicated Regional Game Servers (Iris replication + spatial interest graph) | Never sync the whole planet in one session; shard by geographic cell |

---

## 2. OpenStreetMap & Geospatial Data Pipeline

```text
Raw Licensed Sources
  ├─ OpenStreetMap Planet PBF (ODbL 1.0)
  ├─ Overture Maps Buildings/Roads (CDLA-Permissive-2.0 / ODbL)
  ├─ Copernicus DEM GLO-30 (30 m elevation, © DLR / ESA)
  ├─ SRTM 30 m / 90 m (fallback, public domain)
  └─ ESA WorldCover 10 m (land-cover biomes, CC BY 4.0)
          │
          ▼
Offline ETL Pipeline (GDAL + PROJ + PostGIS + osmium / tippecanoe)
  1. Clip & index into hierarchical quadtree tiles (z = 6 / 10 / 13 / 15)
  2. Parse highway ways → connected directed road graph (nodes, edges, lanes, surface, oneway)
  3. Resolve bridges/tunnels via `layer` / `bridge` / `tunnel` tags
  4. Simplify & validate building footprints; attach height/levels + regional style tag
  5. Generate quantized DEM heightfield tiles + surface biome masks
  6. Package as compact binary chunks (FlatBuffers / PMTiles) hosted on CDN + local LRU cache
          │
          ▼
Runtime Client (`UEarthStreamingSubsystem` / Web Vertical Slice `src/world/`)
  • Never hits public Overpass API at production scale
  • Displays required `© OpenStreetMap contributors` attribution in-game
```

---

## 3. Global Coordinate & Tile System

- **Authoritative Coordinate Space:** WGS84 `(lat°, lon°, alt_m)` stored in 64-bit `double`.
- **Web Mercator (`EPSG:3857`)**: Used only for tile addressing `(z, x, y)` and source raster DEM/landcover lookups.
- **Local ENU Render Space:** Tangent plane meters relative to `OriginGeo`:
  - `+X` = East, `-Z` (Three.js) / `+Y` (UE5) = North, `+Y` (Three.js) / `+Z` (UE5) = Up.
- **Floating Origin Anchor:** Whenever player horizontal distance from local `(0, 0)` exceeds `1,000 m` (configurable), rebase `OriginGeo` to the player's current WGS84 position and shift all active tile roots, player, traffic, and effects by `-offset`.
- **Hierarchical Quadtree LODs:**
  - **LOD 1 — Global (`z=4–6`):** Continents, coastlines, country borders, coarse terrain.
  - **LOD 2 — Regional (`z=9–11`):** Motorways, major cities, rivers, mountain ridges.
  - **LOD 3 — Local (`z=13–14`):** Connected road network, intersections, footprints, vegetation.
  - **LOD 4 — Driving Detail (`z=15–16`):** Smooth road ribbons, curbs, signage, streetlights, AI traffic, full collision.

---

## 4. Road Network Generation Architecture

1. **Graph Construction (`src/world/roadGraph.ts` prototype):**
   - Split OSM ways at shared intersection node coordinates (quantized grid snapping) to guarantee true topological connectivity.
   - Store directed edges with `lengthM`, `highway`, `widthM`, `lanes`, `surface`, `speedLimitKmh`, `oneway`, and `cost` (weighted by road class for realistic routing).
2. **Geometry Synthesis:**
   - Catmull-Rom / cubic spline smoothing at curves while preserving junction node positions.
   - Conforming road ribbons draped over DEM heightfield with shoulder skirts to eliminate floating edges.
   - Intersection polygon patches computed from incoming edge widths and bearings.
   - `bridge=yes` / `tunnel=yes` override elevation profile with deck piers / portal cutouts.
3. **A\* Route Planning:**
   - Real-world GPS routing runs A\* directly over the connected road graph (never straight-line distance).
   - Supports live rerouting and waypoint chains (e.g., city landmarks or cross-country segments).

---

## 5. Terrain & Region-Aware Procedural Buildings

- **Terrain:** Bilinear / bicubic DEM heightfield chunks stitched at boundaries with skirt geometry to avoid cracks between LOD tiers. Surface splatmaps driven by elevation, slope angle, and ESA WorldCover biome mask.
- **Region-Aware Buildings (not plain boxes):**
  - Classify each tile by bounding region (`IN`, `EU`, `US`, `EA`, `AF_DESERT`, `ALPINE`, `OCEANIA`).
  - Select modular facade kits, roof types (flat concrete / pitched terracotta / slate / chalet), setback heights, balconies, and storefront ground floors based on `building` tag and footprint area.
  - Anchor base of every footprint to `minTerrainHeight - 0.5 m` so zero buildings float on slopes.
- **Vegetation & Props:** Exclusion mask generated from road ribbons, building footprints, and water polygons so zero trees or poles spawn on drivable roads or inside lakes.

---

## 6. Vehicle Physics Architecture

- **Pure Headless Core (mirrors `src/physics/vehiclePhysics.ts`):**
  - Torque curve sampled by engine RPM, 5–7 speed transmission + reverse + shift torque cut.
  - Aero drag + downforce, rolling resistance, dynamic longitudinal axle load transfer.
  - World-space momentum preservation across yaw updates for authentic drift slip angles.
  - Surface-dependent friction & rolling resistance (`asphalt`, `wet`, `snow`, `sand`, `grass`, plus planned `gravel`, `mud`).
  - Optional ABS, traction control, and differential locking per vehicle class (`RWD`, `AWD`, `4WD`).
- **Accessibility Modes:** `ARCADE` (high stability), `DRIFT` (reduced lateral stiffness), `REALISTIC` (true tire grip & load transfer).

---

## 7. World Streaming & Predictive Prefetching

- **Pure Manager (mirrors `src/world/worldStreaming.ts`):**
  - Maintains `activeTiles`, `loadingTiles`, and `evictedTiles` with an LRU disk/memory cap.
  - Predicts upcoming tiles along the vehicle's velocity vector (`lookaheadM = clamp(speedMs * 8, 250, 2000)`).
  - Enforces a per-frame tile build budget (e.g., max 1 chunk commit/frame) so crossing boundaries never causes frame hitches.
  - Seamless LOD cross-fade / skirt overlap eliminates visible popping.

---

## 8. Performance Strategy & Target Budgets

| Metric | Mid-Tier PC (1080p) | High-End PC (1440p/4K) | Web Prototype (Browser) |
| --- | ---: | ---: | ---: |
| **Target FPS** | `60 FPS` | `60–120 FPS` | `60 FPS` |
| **Frame Budget** | `16.6 ms` | `8.3–16.6 ms` | `16.6 ms` |
| **Active Terrain/Road RAM** | `<= 2.0 GB` | `<= 4.0 GB` | `<= 250 MB` |
| **Draw Calls** | `< 2,500` | `< 4,000` | `< 400` |
| **Pooling & Instancing** | HISMs / Nanite | HISMs / Nanite | Pooled smoke/skids/weather |

---

## 9. Multiplayer Architecture (Planned)

- **No single global session.** Shard Earth into regional dedicated server clusters (e.g., `ap-south`, `eu-central`, `us-east`, `ap-northeast`) keyed by quadtree region cell.
- Spatial interest management replicates only vehicles within `~500–800 m` (nearby free roam) or the active race lobby.
- Persistent player garage, profile, XP, and leaderboards live in a separate stateless API + database (PostgreSQL / PostGIS).

---

## 10. 12-Phase Development Roadmap & Live Vertical Slice Status

| Phase | Scope | Status in This Repo |
| --- | --- | --- |
| **1. Technical Foundation** | Architecture, pure sim modules, build & test harness | **Done** (`ARCHITECTURE.md`, `docs/EARTH_DRIVE_UE5_ARCHITECTURE.md`, `npm test`) |
| **2. Geographic Foundation** | WGS84 ↔ ENU, Web Mercator tiles, OSM parser | **Done** (`src/world/geo.ts`, `osmOverpass.ts`, `spatialQueries.ts`) |
| **3. First Real-World Region** | Live OSM roads, buildings, parks, water + DEM elevation | **Done (Web Vertical Slice)** — single 400 m tile per spawn, switchable globally |
| **4. Vehicle Physics** | Torque curve, gears, drift slip, surfaces, slope alignment | **Done & Tested** (`src/physics/`, `scripts/validatePhysics.mjs`) |
| **5. Road Navigation & Streaming** | OSM road-graph A\* GPS router + predictive tile/floating-origin manager | **In Progress (this milestone)** (`src/world/roadGraph.ts`, `src/world/worldStreaming.ts`) |
| **6. Procedural Environment** | Region-aware facades, curbs, streetlights, signage, exclusion masks | Planned |
| **7. Global Streaming** | Multi-chunk async streaming + self-hosted PMTiles/DEM backend | Planned |
| **8. Traffic & AI** | Real OSM road-graph AI traffic, intersections, signals, opponents | Planned (`traffic3D.ts` exists only for legacy grid city) |
| **9. Weather & Time** | Solar cycle by lat/lng, thunderstorms, puddles, dust storms, seasons | Partial (4 weather modes & 3 lighting presets in web build) |
| **10. Gameplay** | Races, checkpoints, exploration discovery, cross-country trips, garage upgrades | Partial (free roam, garage inspection, XP/credits/achievements) |
| **11. Multiplayer** | Regional servers, interest management, convoys, races | Planned |
| **12. UE5 Migration & Expansion** | Native C++ UE5.5 build + global CDN rollout | Blueprint ready (`docs/`) |
