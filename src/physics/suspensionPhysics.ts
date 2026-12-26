import type { SurfaceQueryResult } from '../world/surfaceQuery';

const GRAVITY = 9.81;

export interface WheelContactState {
  id: 'fl' | 'fr' | 'rl' | 'rr';
  worldX: number;
  worldZ: number;
  surfaceY: number;
  compression: number; // 0 = fully extended, maxTravelM = bottomed out
  grounded: boolean;
  surfaceKind: SurfaceQueryResult['kind'];
  surfaceType: SurfaceQueryResult['surfaceType'];
  roadName: string;
}

export interface SuspensionState {
  bodyY: number;
  vy: number;
  pitchRad: number;
  rollRad: number;
  airborne: boolean;
  groundedWheels: number;
  lastLandingImpulse: number;
  dominantSurface: SurfaceQueryResult;
  wheels: [WheelContactState, WheelContactState, WheelContactState, WheelContactState];
}

export interface SuspensionChassisConfig {
  wheelbaseM: number;
  trackWidthM: number;
  restLengthM: number;
  maxTravelM: number;
  springStiffness: number; // normalized per-wheel spring k/m
  damperStrength: number; // normalized per-wheel damping c/m
}

export function createInitialSuspensionState(startSurfaceY = 0, restLengthM = 0.22): SuspensionState {
  const defaultSurface: SurfaceQueryResult = {
    height: startSurfaceY,
    normal: { nx: 0, ny: 1, nz: 0 },
    surfaceType: 'asphalt',
    kind: 'road',
    drivable: true,
    friction: 1.0,
    id: 'init',
    elevated: false,
    roadName: 'Road',
  };
  const mkWheel = (id: WheelContactState['id']): WheelContactState => ({
    id,
    worldX: 0,
    worldZ: 0,
    surfaceY: startSurfaceY,
    compression: restLengthM * 0.4,
    grounded: true,
    surfaceKind: 'road',
    surfaceType: 'asphalt',
    roadName: 'Road',
  });

  return {
    bodyY: startSurfaceY,
    vy: 0,
    pitchRad: 0,
    rollRad: 0,
    airborne: false,
    groundedWheels: 4,
    lastLandingImpulse: 0,
    dominantSurface: defaultSurface,
    wheels: [mkWheel('fl'), mkWheel('fr'), mkWheel('rl'), mkWheel('rr')],
  };
}

/**
 * Pure four-wheel contact sampling, spring-damper vertical response,
 * airborne gravity integration, landing detection, and anti-penetration clamp.
 */
export function stepFourWheelSuspension(
  state: SuspensionState,
  chassis: { x: number; z: number; headingRad: number },
  cfg: SuspensionChassisConfig,
  sampleSurface: (x: number, z: number, referenceY?: number) => SurfaceQueryResult,
  dt: number
): void {
  const safeDt = Math.min(Math.max(dt, 0.0005), 0.05);
  const fwdX = Math.sin(chassis.headingRad);
  const fwdZ = -Math.cos(chassis.headingRad);
  const rightX = Math.cos(chassis.headingRad);
  const rightZ = Math.sin(chassis.headingRad);

  const halfWB = cfg.wheelbaseM * 0.5;
  const halfTW = cfg.trackWidthM * 0.5;

  const offsets: Array<{ id: WheelContactState['id']; f: number; r: number }> = [
    { id: 'fl', f: halfWB, r: -halfTW },
    { id: 'fr', f: halfWB, r: halfTW },
    { id: 'rl', f: -halfWB, r: -halfTW },
    { id: 'rr', f: -halfWB, r: halfTW },
  ];

  const wasAirborne = state.airborne;
  let groundedCount = 0;
  let maxRequiredY = -Infinity;
  let avgSurfaceY = 0;
  let bestRoadHit: SurfaceQueryResult | null = null;
  let netSpringAccel = -GRAVITY;

  const sinPitch = Math.sin(state.pitchRad);
  const sinRoll = Math.sin(state.rollRad);

  for (let i = 0; i < 4; i++) {
    const o = offsets[i];
    const wx = chassis.x + fwdX * o.f + rightX * o.r;
    const wz = chassis.z + fwdZ * o.f + rightZ * o.r;
    const surf = sampleSurface(wx, wz, state.bodyY);
    const w = state.wheels[i];
    w.worldX = wx;
    w.worldZ = wz;
    w.surfaceY = surf.height;
    w.surfaceKind = surf.kind;
    w.surfaceType = surf.surfaceType;
    w.roadName = surf.roadName;

    avgSurfaceY += surf.height;
    if (surf.kind !== 'terrain' && (!bestRoadHit || surf.elevated)) {
      bestRoadHit = surf;
    }

    // Actual 3D pitched & rolled wheel-mount height relative to chassis center
    const cornerOffsetY = o.f * sinPitch + o.r * sinRoll;
    const wheelMountY = state.bodyY + cornerOffsetY;
    const gap = wheelMountY - surf.height;
    if (gap <= cfg.restLengthM) {
      w.grounded = true;
      groundedCount += 1;
      const compression = Math.min(cfg.maxTravelM, Math.max(0, cfg.restLengthM - gap));
      w.compression = compression;

      // Per-wheel spring + damper acceleration contribution
      const springForce = compression * cfg.springStiffness;
      const damperForce = -state.vy * cfg.damperStrength;
      netSpringAccel += (springForce + damperForce) * 0.25;

      // Hard anti-penetration floor height for chassis center derived from this corner
      const minCenterY = surf.height - cornerOffsetY;
      if (minCenterY > maxRequiredY) maxRequiredY = minCenterY;
    } else {
      w.grounded = false;
      w.compression = 0;
    }
  }

  avgSurfaceY *= 0.25;
  const centerSurf = sampleSurface(chassis.x, chassis.z, state.bodyY);
  state.dominantSurface = bestRoadHit ?? centerSurf;
  state.groundedWheels = groundedCount;
  state.airborne = groundedCount === 0;

  // Integrate vertical velocity & body height
  state.vy += netSpringAccel * safeDt;
  state.bodyY += state.vy * safeDt;

  // Anti-penetration clamp so wheels never sink continuously through roads or terrain
  if (maxRequiredY > -Infinity && state.bodyY < maxRequiredY) {
    if (wasAirborne && state.vy < -1.5) {
      state.lastLandingImpulse = Math.abs(state.vy);
    }
    state.bodyY = maxRequiredY;
    if (state.vy < 0) state.vy = -state.vy * 0.08;
  } else if (wasAirborne && !state.airborne && state.vy < -1.2) {
    state.lastLandingImpulse = Math.abs(state.vy);
  } else {
    state.lastLandingImpulse *= Math.max(0, 1 - safeDt * 6);
  }

  // Derive physical chassis pitch & roll from the 4 actual wheel contact heights
  const frontY = (state.wheels[0].surfaceY + state.wheels[1].surfaceY) * 0.5;
  const rearY = (state.wheels[2].surfaceY + state.wheels[3].surfaceY) * 0.5;
  const rightY = (state.wheels[1].surfaceY + state.wheels[3].surfaceY) * 0.5;
  const leftY = (state.wheels[0].surfaceY + state.wheels[2].surfaceY) * 0.5;

  const targetPitch = state.airborne
    ? state.pitchRad * Math.max(0, 1 - safeDt * 0.8)
    : Math.max(-0.48, Math.min(0.48, Math.atan2(frontY - rearY, cfg.wheelbaseM)));
  const targetRoll = state.airborne
    ? state.rollRad * Math.max(0, 1 - safeDt * 0.8)
    : Math.max(-0.45, Math.min(0.45, Math.atan2(rightY - leftY, cfg.trackWidthM)));

  const blend = Math.min(1, safeDt * (state.airborne ? 2.5 : 11));
  state.pitchRad += (targetPitch - state.pitchRad) * blend;
  state.rollRad += (targetRoll - state.rollRad) * blend;

  // Guard extreme NaN/drift
  if (!Number.isFinite(state.bodyY)) state.bodyY = avgSurfaceY;
}
