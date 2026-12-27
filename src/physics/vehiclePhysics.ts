import {
  SURFACE_FRICTION,
  type SurfaceType,
  type TorquePoint,
  type VehiclePhysicsSpec,
} from './vehicleSpecs';
import {
  createInitialBrakingState,
  DEFAULT_ABS_CONFIG,
  stepBrakingSystem,
  type BrakingState,
} from './brakingSystem';
import { computeCombinedSlipScale } from './combinedSlipTire';

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

export interface PhysicsInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1
  handbrake: boolean;
  boost: boolean;
  surface: SurfaceType;
  gripMultiplier: number;
  steerSensitivity: number;
  modeGripFactor: number;
  damagePenalty: number; // 0..1 (1 = undamaged)
  manualTransmission?: boolean;
  shiftRequest?: -1 | 0 | 1; // -1 = down, +1 = up
  absEnabled?: boolean;
}

export interface VehiclePhysicsState {
  x: number;
  z: number;
  vx: number;
  vz: number;
  headingRad: number;
  /** 0 = neutral, -1 = reverse, 1..N = forward gears */
  gear: number;
  rpm: number;
  shiftTimerS: number;
  pitchRad: number;
  rollRad: number;
  frontLoadRatio: number; // 0..1 (dynamic axle load transfer)
  longAccelMs2: number;
  latAccelMs2: number;
  speedMs: number;
  slipDeg: number;
  wheelAngleRad: number;
  frontSteerRad: number;
  absActive: boolean;
  brakeLightIntensity: number;
  lateralGripRatio: number; // 0..1 remaining lateral grip after longitudinal demand
  braking: BrakingState;
}

export interface PhysicsStepEvent {
  shifted: boolean;
  surface: SurfaceType;
  isDrifting: boolean;
  isBraking: boolean;
}

export function createInitialPhysicsState(x = 0, z = 22, headingRad = 0): VehiclePhysicsState {
  return {
    x,
    z,
    vx: 0,
    vz: 0,
    headingRad,
    gear: 1,
    rpm: 1000,
    shiftTimerS: 0,
    pitchRad: 0,
    rollRad: 0,
    frontLoadRatio: 0.5,
    longAccelMs2: 0,
    latAccelMs2: 0,
    speedMs: 0,
    slipDeg: 0,
    wheelAngleRad: 0,
    frontSteerRad: 0,
    absActive: false,
    brakeLightIntensity: 0,
    lateralGripRatio: 1,
    braking: createInitialBrakingState(),
  };
}

function sampleTorqueCurve(curve: TorquePoint[], rpm: number): number {
  if (curve.length === 0) return 0;
  if (rpm <= curve[0].rpm) return curve[0].nm;
  for (let i = 0; i < curve.length - 1; i++) {
    const a = curve[i];
    const b = curve[i + 1];
    if (rpm <= b.rpm) {
      const t = (rpm - a.rpm) / Math.max(b.rpm - a.rpm, 1);
      return a.nm + (b.nm - a.nm) * t;
    }
  }
  return curve[curve.length - 1].nm;
}

/**
 * Pure headless vehicle physics simulation step (zero Three.js or DOM dependencies).
 */
export function stepVehiclePhysics(
  state: VehiclePhysicsState,
  spec: VehiclePhysicsSpec,
  input: PhysicsInput,
  dt: number
): PhysicsStepEvent {
  const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
  const surf = SURFACE_FRICTION[input.surface];

  const fwdX = Math.sin(state.headingRad);
  const fwdZ = -Math.cos(state.headingRad);
  const rightX = Math.cos(state.headingRad);
  const rightZ = Math.sin(state.headingRad);

  let vFwd = state.vx * fwdX + state.vz * fwdZ;
  let vLat = state.vx * rightX + state.vz * rightZ;

  // Transmission gear logic (supports both automatic & manual shifting)
  let shifted = false;
  if (state.shiftTimerS > 0) {
    state.shiftTimerS = Math.max(0, state.shiftTimerS - safeDt);
  }

  if (input.manualTransmission) {
    if (input.shiftRequest === 1 && state.gear < spec.gearRatios.length && state.shiftTimerS === 0) {
      state.gear += 1;
      state.shiftTimerS = spec.shiftDurationS;
      shifted = true;
    } else if (input.shiftRequest === -1 && state.gear > -1 && state.shiftTimerS === 0) {
      state.gear -= 1;
      state.shiftTimerS = spec.shiftDurationS * 0.7;
      shifted = true;
    }
  } else {
    // Handle switching between reverse and forward
    if (input.brake > 0.2 && vFwd < 0.8 && input.throttle < 0.1) {
      state.gear = -1;
    } else if (input.throttle > 0.1 && vFwd > -0.8 && state.gear === -1) {
      state.gear = 1;
    }
  }

  const activeRatio =
    state.gear === 0
      ? 0
      : state.gear === -1
        ? Math.abs(spec.reverseRatio)
        : spec.gearRatios[Math.max(0, Math.min(spec.gearRatios.length - 1, state.gear - 1))];

  const wheelOmega = Math.abs(vFwd) / spec.wheelRadiusM;
  const rawEngineRpm =
    state.gear === 0
      ? spec.idleRpm + input.throttle * (spec.redlineRpm - spec.idleRpm) * 0.78
      : (wheelOmega * activeRatio * spec.finalDrive * 60) / (2 * Math.PI);
  state.rpm = Math.max(spec.idleRpm, Math.min(spec.redlineRpm, rawEngineRpm));

  if (!input.manualTransmission && state.gear >= 1 && state.shiftTimerS === 0) {
    if (state.rpm >= spec.shiftUpRpm && state.gear < spec.gearRatios.length && input.throttle > 0.2) {
      state.gear += 1;
      state.shiftTimerS = spec.shiftDurationS;
      shifted = true;
    } else if (state.rpm <= spec.shiftDownRpm && state.gear > 1) {
      state.gear -= 1;
      state.shiftTimerS = spec.shiftDurationS * 0.7;
      shifted = true;
    }
  }

  // Aero forces (drag + downforce)
  const vSq = vFwd * vFwd;
  const dragForce = 0.5 * AIR_DENSITY * spec.dragCoeff * spec.frontalAreaM2 * vSq * Math.sign(vFwd);
  const downforce = 0.5 * AIR_DENSITY * spec.downforceCoeff * spec.frontalAreaM2 * vSq;
  const normalForce = spec.massKg * GRAVITY + downforce;
  const rollingForce = spec.rollingResistance * surf.rolling * normalForce * Math.sign(vFwd);

  // Dynamic longitudinal axle load transfer
  const staticFront = spec.drivetrain === 'AWD' ? 0.5 : 0.46;
  const transferDelta = (spec.massKg * state.longAccelMs2 * spec.cgHeightM) / (spec.wheelbaseM * Math.max(normalForce, 1));
  state.frontLoadRatio = Math.max(0.28, Math.min(0.76, staticFront - transferDelta));

  const effMu = spec.tirePeakMu * surf.mu * input.gripMultiplier * input.modeGripFactor;
  const maxTireLongForce = effMu * normalForce * (spec.drivetrain === 'RWD' ? 0.78 : 0.96);

  // Drive force from real torque curve
  let driveForce = 0;
  const engineTorqueNm =
    sampleTorqueCurve(spec.torqueCurve, state.rpm) *
    input.damagePenalty *
    (input.boost ? 1.55 : 1.0) *
    (state.shiftTimerS > 0 ? 0.2 : 1.0);

  if (state.gear >= 1 && input.throttle > 0) {
    const rawDrive = (engineTorqueNm * activeRatio * spec.finalDrive * spec.drivetrainEfficiency) / spec.wheelRadiusM;
    driveForce = Math.min(rawDrive * input.throttle, maxTireLongForce);
  } else if (state.gear === -1 && input.brake > 0) {
    const rawRev = (engineTorqueNm * activeRatio * spec.finalDrive * spec.drivetrainEfficiency) / spec.wheelRadiusM;
    driveForce = -Math.min(rawRev * input.brake * 0.55, maxTireLongForce * 0.55);
  }

  // Wheel-level braking, longitudinal slip, ABS pressure modulation, engine braking & rear handbrake
  const isBraking = state.gear >= 0 && input.brake > 0.05 && vFwd > 0.8;
  const activeBrakeU = state.gear >= 0 && vFwd > 0.05 ? input.brake : 0;
  const wheelTireForceN = stepBrakingSystem(
    state.braking,
    spec,
    {
      vLongMs: vFwd,
      brakeInput: activeBrakeU,
      throttleInput: input.throttle,
      handbrake: input.handbrake,
      mu: effMu,
      normalForceTotalN: normalForce,
      frontLoadRatio: state.frontLoadRatio,
      gear: state.gear,
      rpm: state.rpm,
      absConfig: {
        ...DEFAULT_ABS_CONFIG,
        enabled: input.absEnabled !== false,
      },
    },
    safeDt
  );
  state.absActive = state.braking.absActive;
  state.brakeLightIntensity = state.braking.brakeLightIntensity;

  // wheelTireForceN is negative when opposing forward motion; add directly into net longitudinal force
  const netLongForce =
    (activeBrakeU > 0.05 || input.handbrake || input.throttle < 0.05 ? driveForce + wheelTireForceN : driveForce) -
    dragForce -
    rollingForce;
  const prevFwd = vFwd;
  vFwd += (netLongForce / spec.massKg) * safeDt;
  if (Math.abs(vFwd) < 0.05 && input.throttle < 0.05 && input.brake < 0.05) vFwd = 0;
  state.longAccelMs2 = (vFwd - prevFwd) / safeDt;

  // Commit longitudinal velocity change in world space BEFORE rotating heading
  // so momentum naturally creates a real lateral slip angle when steering/drifting.
  state.vx = fwdX * vFwd + rightX * vLat;
  state.vz = fwdZ * vFwd + rightZ * vLat;

  // Speed-sensitive steering attenuation (crisp low-speed agility, calm high-speed stability)
  const speedKmh = Math.abs(vFwd) * 3.6;
  const highSpeedFactor = 1 / (1 + Math.pow(speedKmh / 115, 1.35) * 0.85);
  const steerAngle = input.steer * spec.maxSteerAngleRad * input.steerSensitivity * highSpeedFactor;
  state.frontSteerRad = steerAngle;
  const speedMag = Math.hypot(vFwd, vLat);
  if (speedMag > 0.25) {
    const yawRate = (vFwd / spec.wheelbaseM) * Math.tan(steerAngle);
    const maxYaw = (input.handbrake ? 2.5 : 1.85) * (effMu / 1.0);
    const clampedYaw = Math.max(-maxYaw, Math.min(maxYaw, yawRate));
    state.headingRad += clampedYaw * safeDt;
  }

  // Re-project existing world momentum into the NEW heading basis to expose true slip
  const nFwdX = Math.sin(state.headingRad);
  const nFwdZ = -Math.cos(state.headingRad);
  const nRightX = Math.cos(state.headingRad);
  const nRightZ = Math.sin(state.headingRad);
  vFwd = state.vx * nFwdX + state.vz * nFwdZ;
  const prevLat = state.vx * nRightX + state.vz * nRightZ;

  // Combined-slip friction circle coupling: heavy braking/drive consumes available lateral grip
  const netLongDemandN = Math.abs(activeBrakeU > 0.05 || input.handbrake ? wheelTireForceN : driveForce);
  const combined = computeCombinedSlipScale(netLongDemandN, effMu, normalForce);
  state.lateralGripRatio = combined.lateralGripScale;

  const latGripFactor =
    spec.corneringStiffness *
    surf.mu *
    input.gripMultiplier *
    input.modeGripFactor *
    combined.lateralGripScale *
    (input.handbrake ? 0.16 : 1.0);
  vLat = prevLat * Math.max(0, 1 - latGripFactor * safeDt);
  state.latAccelMs2 = (vLat - prevLat) / safeDt;

  // Commit damped velocity back into world space
  state.vx = nFwdX * vFwd + nRightX * vLat;
  state.vz = nFwdZ * vFwd + nRightZ * vLat;
  state.x += state.vx * safeDt;
  state.z += state.vz * safeDt;

  state.speedMs = Math.hypot(state.vx, state.vz);
  state.wheelAngleRad -= (vFwd / spec.wheelRadiusM) * safeDt;
  state.slipDeg =
    state.speedMs > 2 ? Math.abs((Math.atan2(vLat, Math.abs(vFwd) + 0.1) * 180) / Math.PI) : 0;

  // Physically scaled suspension pitch & body roll (higher CG & softer springs roll more!)
  const stiffFactor = 55000 / spec.suspensionStiffnessN;
  const targetPitch = -(state.longAccelMs2 * spec.cgHeightM * 0.009) * stiffFactor;
  const targetRoll = (vLat * 0.014 + steerAngle * (state.speedMs / 25) * 0.06) * stiffFactor * (spec.cgHeightM / 0.5);
  const damp = Math.min(1, safeDt * 12 * spec.suspensionDamping);
  state.pitchRad += (Math.max(-0.09, Math.min(0.09, targetPitch)) - state.pitchRad) * damp;
  state.rollRad += (Math.max(-0.14, Math.min(0.14, targetRoll)) - state.rollRad) * damp;

  const isDrifting = (input.handbrake || state.slipDeg > 13) && state.speedMs > 4.5;

  return {
    shifted,
    surface: input.surface,
    isDrifting,
    isBraking,
  };
}
