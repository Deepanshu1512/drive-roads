# DRIVE ROADS — Planet-Scale 3D World Engine Specification (Sections 1–16)

> **Honesty & Scope Note:** Drive Roads is currently a **React 18 + TypeScript + Vite 5 + Three.js** client-side web application. It currently loads **one live 400 m radius OpenStreetMap Overpass tile + 650 m half-size AWS Terrarium DEM heightfield per spawn**. The entire planet Earth is **NOT** loaded into memory or fully streamed yet. This document defines the complete production architecture (Sections 1–16), documents what is live today vs. planned, and specifies the offline ETL pipeline and runtime streaming contracts.

---

## 1. Phase 00 — Existing Architecture Audit (Verified in Repo)

| Subsystem | Current File(s) | Status Today | Primary Gap vs. Planet-Scale Target |
| --- | --- | --- | --- |
| **Geodesy & Tiles** | `src/world/geo.ts` | Live & tested | Web-Mercator tile math only; no S2/H3 polar-safe indexing yet |
| **DEM Terrain** | `src/world/demTerrain.ts`, `realWorldBuilder.ts` | Live (`96×96` DEM, `112×112` adaptive mesh) | Single 1.3 km² patch; no multi-tile quadtree stitching or SSE LOD |
| **OSM Ingestion** | `src/world/osmOverpass.ts` | Live (Overpass GET + `localStorage` cache) | Public Overpass API cannot scale to global production traffic |
| **Roads & Bridges** | `src/world/surfaceQuery.ts`, `realWorldBuilder.ts` | Live & tested (≤14 m adaptive subdivision, bridge decks, piers, guardrails) | No roundabout/junction patch triangulation or tunnel portals |
| **Buildings** | `src/world/osmOverpass.ts`, `realWorldBuilder.ts` | Live (extruded footprints, PBR facades, rooftop HVAC) | Roof shapes, `building:part`, `building:colour`, confidence tags being added |
| **Road Graph & GPS** | `src/world/roadGraph.ts` | Live & tested (A\* + oneway) | Single-tile graph only; no multi-tile highway contraction hierarchy |
| **Streaming & Origin** | `src/world/worldStreaming.ts`, `tileCacheManager.ts` | Pure modules, unit-tested; lookahead telemetry wired | Background multi-tile Overpass/DEM mesh loading & live scene-group origin rebase still pending |
| **Landmarks** | `src/world/landmarkRegistry.ts` | Provenance contract & validator being added | Custom glTF/GLB landmark assets & optional licensed 3D Tiles layer pending |
| **Physics & Braking** | `src/physics/` (`vehiclePhysics`, `brakingSystem`, `combinedSlipTire`, `suspensionPhysics`, `wheelKinematics`) | Live & tested across 6 automated suites | Full multi-wheel yaw-differential speeds deferred |

---

## 2. Proposed Global Geographic Data Architecture

```text
Offline ETL Pipeline (Dedicated Backend / CI — Never on Public Overpass)
  ├─ OpenStreetMap Planet PBF (ODbL 1.0) ──► osmium / osm2pgsql
  ├─ Overture Maps Buildings/Roads (CDLA-Permissive-2.0 / ODbL)
  ├─ Copernicus DEM GLO-30 (30 m, © DLR / ESA) + SRTM fallback
  └─ ESA WorldCover 10 m (land-cover biomes, CC BY 4.0)
          │
          ▼
  PostgreSQL + PostGIS Spatial Store
    ├─ Normalized geometry validation & deduplication
    ├─ Road topology graph builder (junction snapping, turn restrictions)
    ├─ Building height/roof parser + confidence metadata (`explicit` | `levels` | `estimated`)
    └─ Incremental osmupdate / replication diffs
          │
          ▼
  Tile Packaging Service (FlatBuffers / PMTiles + Quantized DEM PNG/Terrain-RGB)
          │  CDN (Cloudflare R2 / S3)
          ▼
  Runtime Client (`tileCacheManager.ts` + Web Workers + Three.js Scene)
    ├─ Priority Queue + AbortController cancellation + request deduplication
    ├─ Reference-counted GPU resource disposal
    └─ Bounded LRU Memory Cache
```

---

## 3. Database & Storage Design (PostGIS Schema Summary)

- **`osm_roads`**: `osm_id BIGINT PK`, `geom GEOMETRY(LineStringZ, 4326)`, `highway TEXT`, `name TEXT`, `surface TEXT`, `lanes SMALLINT`, `width_m REAL`, `oneway BOOL`, `bridge BOOL`, `tunnel BOOL`, `layer SMALLINT`, `tile_z14 BIGINT` (GiST + B-tree indexed).
- **`osm_buildings`**: `osm_id BIGINT PK`, `footprint GEOMETRY(Polygon, 4326)`, `height_m REAL`, `height_source TEXT`, `min_height_m REAL`, `levels SMALLINT`, `roof_shape TEXT`, `roof_height_m REAL`, `material TEXT`, `colour TEXT`, `tile_z15 BIGINT`.
- **`osm_landuse`**: `osm_id BIGINT PK`, `kind TEXT`, `geom GEOMETRY(MultiPolygon, 4326)`, `tile_z13 BIGINT`.
- **`dem_tiles`**: `(z, x, y)` composite PK, `min_elev REAL`, `max_elev REAL`, `payload BYTEA` (quantized Int16 heightfield).
- **`asset_provenance`**: `asset_id TEXT PK`, `osm_id BIGINT`, `source TEXT`, `license TEXT`, `attribution TEXT`, `verified_date DATE`.

---

## 4. Tile Indexing Strategy

- **Authoritative Geodesy:** WGS84 `(lat, lon, alt)` in 64-bit `double`.
- **Rendering Space:** Local ENU tangent-plane meters relative to `OriginGeo`, with **Floating Origin rebasing** whenever horizontal drift exceeds `1,000 m`.
- **Tile Addressing:** Web Mercator `(z, x, y)` for `|lat| <= 80°` aligned with AWS Terrarium / Copernicus DEM / PMTiles ecosystems; **polar fallback** (S2 / Lambert Azimuthal Equal-Area) reserved for high-latitude regions (`|lat| > 80°`) where Mercator distortion diverges.
- **LOD Hierarchy:** Global `z=4–6` → Regional `z=9–11` → Local `z=13–14` → Driving Detail `z=15–16`.

---

## 5. Terrain Reconstruction Strategy

- Adaptive quadtree / radial tessellation with **skirt geometry** at tile seams to prevent cracks.
- Screen-Space Error (SSE) LOD selection with hysteresis to prevent popping/flickering.
- Multi-layer PBR slope + height blending (grass → dry grass → soil → rock strata → alpine snow above regional snowline) using `bumpMap` + `roughnessMap`.

---

## 6. Road & Building Reconstruction Strategy

- **Roads:** Single authoritative 3D polyline (`src/world/surfaceQuery.ts`) adaptively subdivided (`<= 14 m`) and shared verbatim by both Three.js ribbon meshes and 4-wheel suspension physics. Elevated bridges/viaducts use cosine-ramped decks with underpass separation (`referenceY`).
- **Buildings:** Polygon triangulation + extrusion honoring `height`, `building:levels`, `min_height`, `roof:shape` (`flat`, `gabled`, `hipped`, `pyramidal`), `building:material`, and `building:colour`. Missing heights are explicitly tagged `heightSource: 'estimated'` — never misrepresented as verified measurements.

---

## 7. Streaming & Unloading Architecture

Implemented in pure testable modules:
- **`src/world/worldStreaming.ts`**: Predictive velocity-vector lookahead, LOD tier classification (`high` / `medium` / `low` / `unloaded`), floating-origin rebase check.
- **`src/world/tileCacheManager.ts`**: Bounded LRU cache, in-flight request deduplication, `AbortController` cancellation, **reference counting** to prevent premature disposal of shared resources, and live telemetry counters.
- **Pending integration step:** Connect `tileCacheManager` to a self-hosted PMTiles/PostGIS tile worker so crossing tile borders fetches and stitches live neighboring meshes without frame stalls.

---

## 8. Landmark Asset & Google Photorealistic 3D Tiles Licensing Strategy

- **Independent Game World Assets:** Preferred format is glTF/GLB (`src/world/landmarkRegistry.ts`), every entry strictly requiring `license`, `attribution`, and `source` provenance.
- **Google Photorealistic 3D Tiles (Compliance Boundary):** Optional **separate live visualization layer only**, using the official API with required Google branding/attribution. **Never** scraped, bulk-cached, extracted into independent collision/physics meshes, or converted into derivative game assets.

---

## 9. Rendering Architecture

- Three.js WebGL2 with `ACESFilmicToneMapping`, `THREE.SRGBColorSpace`, `PMREMGenerator` (`RoomEnvironment`), procedural GLSL sky/FBM clouds/stars (`skyAtmosphere3D.ts`), multi-channel Canvas PBR textures (`proceduralTextures.ts`), `InstancedMesh` vegetation & hard-surface roadside/rooftop infrastructure (`hardSurfaceProps.ts`).
- Scalable `LOW` / `MED` / `HIGH` / `ULTRA` profiles (`graphicsQuality.ts`) controlling pixel ratio, shadow maps (`512–4096`), anisotropy (`1–16`), clouds, vegetation density, fog, and draw distance.

---

## 10. Performance Budget

| Platform | Target FPS | CPU Frame Budget | Active Tiles (High/Med) | Geometry + Texture Budget |
| --- | ---: | ---: | ---: | ---: |
| **Integrated GPU Laptop** | `45–60 FPS` | `<= 10 ms` | `4 / 12` | `<= 320 MB` |
| **Mid-Range Gaming PC** | `60+ FPS` | `<= 6 ms` | `9 / 16` | `<= 1.0 GB` |
| **Android (Mid-Tier)** | `30–60 FPS` | `<= 12 ms` | `4 / 8` | `<= 220 MB` |

---

## 11. Implementation Milestones (Phases 00–08)

| Phase | Scope | Status |
| --- | --- | --- |
| **00** | Existing architecture audit | **Complete** (Section 1 above) |
| **01** | Geographic data foundation & schema | **Spec complete** (`osmOverpass.ts`, `geo.ts`, PostGIS schema); self-hosted backend pending |
| **02** | Terrain reconstruction | **Live single-tile** (`96×96` DEM, `112×112` adaptive mesh); multi-tile quadtree pending |
| **03** | Road reconstruction | **Live & tested** (shared 3D polyline, subdivision, bridges, piers, guardrails) |
| **04** | Building reconstruction | **Upgraded this milestone** (`roof:shape`, `building:colour`, `heightSource` confidence) |
| **05** | Geographic streaming | **Pure modules tested** (`worldStreaming.ts`, `tileCacheManager.ts`); multi-tile live stitching pending |
| **06** | Landmark pipeline | **Contract & validator added** (`landmarkRegistry.ts`); custom GLB fleet pending |
| **07** | Environment reconstruction | **Live** (`InstancedMesh` conifers/broadleafs/bushes, slope/height terrain blending) |
| **08** | Rendering optimization | **Live** (`LOW/MED/HIGH/ULTRA`, instancing, pooling, resource disposal) |

---

## 12. Test & Validation Strategy

Automated headless Node.js suites executed via `npm test`:
- `scripts/validatePhysics.mjs` — vehicle benchmarks, surface braking order, speed-sensitive steering, manual gears, ABS
- `scripts/testWorldSystems.mjs` — WGS84 ↔ ENU, tile bounds, building collision, road lookup, A\* routing, LOD & floating origin
- `scripts/testGrounding.mjs` — 8 scenarios (flat, uphill, downhill, cross-slope, uneven terrain, transitions, bridge & underpass, airborne/landing)
- `scripts/testWheelKinematics.mjs` — Ackermann geometry, angular velocity, suspension clamp
- `scripts/testBrakingSystem.mjs` — Phase 01 Groups A–G
- `scripts/testCombinedSlip.mjs` — Phase 02 friction-circle ellipse
- `scripts/testPlanetEngine.mjs` — ref-counted LRU tile cache, request dedupe, abort cancellation, telemetry, landmark provenance validation
