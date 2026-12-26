# DRIVES ROAD — Global Real-World Environment Engine

**Target:** Unity 6 LTS (URP, C#) — Windows PC & Android ARM64  
**Reference Concept:** Real-world exploration workflow (inspired conceptually by Trailhead Real World mode — original architecture, data pipeline, and assets).  
**Related Doc:** [`docs/UNITY_ARCHITECTURE.md`](./UNITY_ARCHITECTURE.md)

> **Incremental Delivery Rule:** The entire Earth is never generated in a single pass. **Milestone 1** validates one geographically accurate **5 km × 5 km** real-world test region on both PC and Android before expanding global coverage.

---

## 1. Module Layout (`unity/Assets/_Project/World/`)

```text
World/
  GeographicCoordinates/   # GeoCoord (double), WGS84 math, FloatingOrigin
  Earth/                   # RegionRegistry, TimeZoneResolver, BiomeClassifier
  Terrain/                 # DemTileLoader, HeightmapMeshBuilder, SurfaceSplatMapper
  Roads/                   # OsmRoadParser, RoadSplineBuilder, BridgeTunnelBuilder, RegionalRoadProfiles
  Buildings/               # FootprintExtruder, RegionalArchitectureRules (IN/EU/US/EA/AF/Alpine)
  Vegetation/              # LandCoverMaskReader, InstancedFoliageSpawner, ExclusionGrid (roads/water/buildings)
  Water/                   # WaterPolygonBuilder, OceanHorizon, RiverRibbonBuilder
  Weather/                 # WeatherService, PrecipitationVFX, RoadWetnessController
  Time/                    # LocalSolarCalculator (lat/lon + UTC offset)
  Streaming/               # ChunkId, ChunkLodTier, ChunkStreamScheduler, MemoryBudget
  WorldCache/              # LruDiskCache (PMTiles + DEM + JSON), OfflineModeGuard
  LocationSearch/          # GeocodingProvider interface, SelfHostedNominatim/Photon client
  WorldMap/                # Interactive 3D Globe UI, Pin Drop, Road/Terrain Preview, TransitionLoader
```

Starter C# foundation contracts live in **`unity-foundation/World/`** (kept strictly isolated from the live React web prototype at repo root).

---

## 2. Legal Data Sources & Licensing Matrix

| Dataset | Use | License / Attribution | Notes |
| --- | --- | --- | --- |
| **OpenStreetMap (PBF / PMTiles)** | Roads, junctions, bridges, tunnels, land-use, water, POIs | **ODbL 1.0** — `© OpenStreetMap contributors` | Self-host PMTiles/tiles before production; never scrape public tile/Overpass servers at scale. |
| **Overture Maps** | Global building footprints + heights + road enrichment | **CDLA-Permissive-2.0 / ODbL** (per theme) | Attribute source themes clearly; ideal for global building height coverage. |
| **Copernicus DEM (GLO-30)** | Primary 30 m global elevation terrain | Free with attribution (`© DLR / ESA`) | Accurate mountains, valleys, plateaus, coastlines. |
| **SRTM (30 m / 90 m)** | Fallback / cross-check elevation | Public domain (NASA/USGS) | Good baseline coverage between 60°N and 56°S. |
| **ESA WorldCover (10 m)** | Land-cover mask (forest, grass, desert, snow, water, urban) | **CC BY 4.0** — `© ESA WorldCover` | Prevents placing trees on roads, lakes, or urban blocks. |
| **Weather API** | Optional live conditions | Provider ToS | Cache per region (15–30 min TTL); fall back to procedural climate normals offline. |

---

## 3. World Streaming Tiers & Budgets

| Tier | Radius | Content | Collision | Target PC Mem | Target Android Mem |
| --- | ---: | --- | --- | ---: | ---: |
| **High** | `0 – 1.5 km` | Full DEM terrain, road splines/shoulders/curbs/signs, footprints + architectural details, instanced trees, active AI traffic | Full road + curb + building + terrain colliders | `<= 1.4 GB` | `<= 450 MB` |
| **Medium** | `1.5 – 5.0 km` | Simplified terrain mesh, major roads, batched low-poly buildings, billboard/low-LOD trees, distant traffic dots | Terrain only | `<= 600 MB` | `<= 220 MB` |
| **Low** | `5.0 – 20 km` | Coarse DEM horizon tiles, expressways, silhouette skyline blocks | None | `<= 250 MB` | `<= 90 MB` |
| **Unloaded** | `> 20 km` | Evicted from RAM (retained in LRU disk cache up to cap) | None | `0 MB` | `0 MB` |

**Floating Origin Rule:** Whenever the player drifts `> 1,000 m` horizontally from Unity world `(0, 0, 0)`, shift all active chunk roots, player, and dynamic actors by `-offset` while updating the double-precision `OriginGeo` anchor. Prevents floating-point jitter across continents.

---

## 4. Regional Road & Architecture Rules

| Region | Road Profile | Building Style | Vegetation |
| --- | --- | --- | --- |
| **India (Urban / Highway)** | Narrow mixed urban streets, speed breakers, concrete medians, painted NH markers, dusty shoulders | Flat-roof concrete apartments, colorful plaster, verandas, shopfront ground floors | Neem, banyan, palm, tropical broadleaf |
| **Europe (City / Village)** | Crisp asphalt, roundabouts, stone village alleys, reflective chevron signs | Haussmann limestone, pitched terracotta/slate roofs, masonry facades | Oak, pine, cypress, manicured avenue trees |
| **North America** | Wide multi-lane arterials, concrete shoulders, highway exit ramps | Suburban timber, brick mid-rises, glass-steel downtown cores | Maple, fir, pine, desert cactus (SW) |
| **East Asia** | Compact urban lanes, elevated expressways, dense signage | High-density steel/glass towers, tiled low-rises, narrow storefronts | Cedar, bamboo, cherry, coastal pine |
| **Africa / Desert** | Unpaved rural tracks, long desert highways | Low earth/plaster compounds, courtyard layouts | Acacia, sparse scrub, palm oases |
| **Alpine / Mountain** | Hairpin switchbacks, retaining walls, guardrails, tunnel portals | Sloped timber chalets, stone foundations | Conifer spruce/pine, alpine tundra, rock |

---

## 5. Milestone 1 — Playable 5 km × 5 km Test Region

### Recommended Test Region
**Example:** A coastal-plus-hillside 5 km × 5 km corridor (e.g., **Mumbai Marine Drive → Malabar Hill** or **Amalfi Coast SS163**) because it tests **road curvature, real elevation, coastline water, urban footprints, and hillside vegetation** in a single chunk set.

### Acceptance Criteria (Pass/Fail Gate)
- [ ] **Geographic accuracy:** Player spawn `lat/lon/alt` matches real-world coordinates within `±15 m` horizontally and `±5 m` vertically.
- [ ] **Roads:** Real OSM road network rendered as continuous 3D splines conforming to DEM elevation with zero gaps, floating strips, or flipped normals.
- [ ] **Collision:** Vehicle drives smoothly across straightaways, curves, intersections, and slopes with zero fall-through or phantom snags.
- [ ] **Buildings & Vegetation:** Extruded footprints grounded cleanly on terrain (`minY <= terrainY`); zero trees spawning on roads, buildings, or water.
- [ ] **Streaming & Origin:** Driving across a chunk boundary loads the next chunk asynchronously with **no visible pop-in stall > 16 ms (PC)** and **no jitter** after a Floating Origin shift.
- [ ] **Offline Cache:** Reloading the cached 5 km × 5 km region with networking disabled succeeds from the local LRU disk cache.
- [ ] **Platform Targets:** `60 FPS` @ 1080p on mid-tier PC; stable `30–60 FPS` thermal profile within `< 1.2 GB` RAM on mid-tier Android.
