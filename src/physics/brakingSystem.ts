import type { Drivetrain, VehiclePhysicsSpec } from './vehicleSpecs';

const SLIP_EPS = 0.5;
const PEAK_SLIP = 0.14;
const SLIDE_FACTOR = 0.86;
const WHEEL_SUBSTEPS = 4;

export type WheelId = 'fl' | 'fr' | 'rl' | 'rr';

export interface AbsConfig {
  enabled: boolean;
  /** Target longitudinal braking slip magnitude (e.g. 0.14) */
  targetSlip: number;
  /** Slip magnitude above which ABS reduces brake pressure (e.g. 0.18) */
  activationThreshold: number;
  /** Pressure release rate (1/s) when over-slipping */
  modulateRate: number;
  /** Pressure recovery rate (1/s) when wheel recovers */
  recoverRate: number;
}

export const DEFAULT_ABS_CONFIG: AbsConfig = {
  enabled: true,
  targetSlip: 0.13,
  activationThreshold: 0.17,
  modulateRate: 6.5,
  recoverRate: 4.5,
};

export interface WheelBrakeState {
  id: WheelId;
  isFront: boolean;
  omegaRadS: number;
  slipRatio: number;
  normalLoadN: number;
  brakeTorqueNm: number;
  tireForceN: number;
  absPressure: number; // 0..1
  absActive: boolean;
  locked: boolean;
  tempC: number;
}

export interface BrakingState {
  wheels: [WheelBrakeState, WheelBrakeState, WheelBrakeState, WheelBrakeState];
  totalBrakeForceN: number;
  totalEngineBrakeForceN: number;
  absActive: boolean;
  brakeLightIntensity: number; // 0..1
}

export interface BrakingStepInput {
  vLongMs: number;
  brakeInput: number; // 0..1
  throttleInput: number; // 0..1
  handbrake: boolean;
  mu: number;
  normalForceTotalN: number;
  frontLoadRatio: number; // 0..1
  gear: number; // -1, 0, 1..N
  rpm: number;
  clutchEngaged?: boolean;
  frontBrakeBiasOverride?: number;
  absConfig?: AbsConfig;
  drivetrainOverride?: Drivetrain;
}

function createWheel(id: WheelId, isFront: boolean): WheelBrakeState {
  return {
    id,
    isFront,
    omegaRadS: 0,
    slipRatio: 0,
    normalLoadN: 0,
    brakeTorqueNm: 0,
    tireForceN: 0,
    absPressure: 1,
    absActive: false,
    locked: false,
    tempC: 45,
  };
}

export function createInitialBrakingState(): BrakingState {
  return {
    wheels: [
      createWheel('fl', true),
      createWheel('fr', true),
      createWheel('rl', false),
      createWheel('rr', false),
    ],
    totalBrakeForceN: 0,
    totalEngineBrakeForceN: 0,
    absActive: false,
    brakeLightIntensity: 0,
  };
}

/**
 * Simplified Pacejka-like longitudinal tire force curve.
 * Rises smoothly to peak μ*Fn at |κ| = PEAK_SLIP, then tapers to SLIDE_FACTOR*μ*Fn at lock-up.
 * Always obeys |F_long| <= μ * F_normal.
 */
export function evaluateLongitudinalTireForce(
  slipRatio: number,
  mu: number,
  normalLoadN: number
): number {
  const absK = Math.min(1.0, Math.abs(slipRatio));
  const peakForce = Math.max(0, mu * normalLoadN);
  if (peakForce === 0 || absK < 1e-6) return 0;

  let shape: number;
  if (absK <= PEAK_SLIP) {
    // Smooth sine-like rise to peak grip
    shape = Math.sin((absK / PEAK_SLIP) * (Math.PI * 0.5));
  } else {
    // Gradual drop-off past peak toward kinetic lock-up friction
    const t = (absK - PEAK_SLIP) / (1.0 - PEAK_SLIP);
    shape = 1.0 - (1.0 - SLIDE_FACTOR) * Math.min(1, t);
  }
  const forceMag = Math.min(peakForce, peakForce * shape);
  return Math.sign(slipRatio) * forceMag;
}

/**
 * Compute per-wheel longitudinal slip ratio:
 *   κ = (R*ω - V_long) / max(|V_long|, |R*ω|, ε)
 */
export function computeLongitudinalSlip(
  omegaRadS: number,
  wheelRadiusM: number,
  vLongMs: number
): number {
  const vWheel = omegaRadS * wheelRadiusM;
  const denom = Math.max(Math.abs(vLongMs), Math.abs(vWheel), SLIP_EPS);
  const k = (vWheel - vLongMs) / denom;
  return Math.max(-1, Math.min(1, k));
}

function isWheelDriven(isFront: boolean, drivetrain: Drivetrain): boolean {
  if (drivetrain === 'FWD') return isFront;
  if (drivetrain === 'RWD') return !isFront;
  return true; // AWD / 4WD
}

/**
 * Mutating zero-allocation wheel-level braking subsystem step.
 * Simulates per-wheel brake torque, brake bias, rear parking brake,
 * drivetrain-aware engine braking, longitudinal tire slip, ABS pressure
 * modulation, wheel rotational inertia (I*dω/dt = ΣT), and brake temperature.
 */
export function stepBrakingSystem(
  state: BrakingState,
  spec: VehiclePhysicsSpec,
  input: BrakingStepInput,
  dt: number
): number {
  const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
  const subDt = safeDt / WHEEL_SUBSTEPS;
  const R = spec.wheelRadiusM;
  const inertia = spec.wheelInertiaKgM2 ?? Math.max(0.65, spec.massKg * R * R * 0.009);
  const maxTotalTorqueNm = spec.brakeMaxForceN * R;
  const frontBias = Math.max(0.35, Math.min(0.85, input.frontBrakeBiasOverride ?? spec.frontBrakeBias));
  const parkTorquePerRearNm = spec.parkingBrakeTorqueNm ?? (maxTotalTorqueNm * 0.28);
  const abs = input.absConfig ?? DEFAULT_ABS_CONFIG;
  const drivetrain = input.drivetrainOverride ?? spec.drivetrain;

  const frontTotalLoad = input.normalForceTotalN * input.frontLoadRatio;
  const rearTotalLoad = input.normalForceTotalN * (1 - input.frontLoadRatio);
  const frontLoadPerWheel = frontTotalLoad * 0.5;
  const rearLoadPerWheel = rearTotalLoad * 0.5;

  const brakeU = Math.max(0, Math.min(1, input.brakeInput));
  const clutchClosed = input.clutchEngaged !== false;
  const inNeutral = input.gear === 0;
  const activeRatio =
    input.gear === -1
      ? Math.abs(spec.reverseRatio)
      : input.gear >= 1
        ? spec.gearRatios[Math.max(0, Math.min(spec.gearRatios.length - 1, input.gear - 1))]
        : 0;

  // Engine braking torque distributed strictly across driven wheels
  const drivenCount = drivetrain === 'AWD' || drivetrain === '4WD' ? 4 : 2;
  const rpmNorm = Math.max(0, Math.min(1, (input.rpm - spec.idleRpm) / Math.max(1, spec.redlineRpm - spec.idleRpm)));
  const engineDragBaseNm = spec.engineBrakeNm ?? Math.max(45, spec.massKg * 0.055);
  const rawEngineWheelTorqueNm =
    !inNeutral && clutchClosed && input.throttleInput < 0.08 && Math.abs(input.vLongMs) > 0.35
      ? (engineDragBaseNm * (0.25 + rpmNorm * 0.75) * activeRatio * spec.finalDrive * 0.14) / drivenCount
      : 0;

  const expectedOmega = input.vLongMs / R;
  let totalTireForceN = 0;
  let totalEngineForceN = 0;
  let anyAbs = false;

  for (let i = 0; i < 4; i++) {
    const w = state.wheels[i];
    w.normalLoadN = w.isFront ? frontLoadPerWheel : rearLoadPerWheel;

    // Seed wheel spin toward ground velocity if braking wasn't active prior tick
    if (brakeU < 0.02 && !input.handbrake && Math.abs(w.omegaRadS - expectedOmega) > 0.25) {
      w.omegaRadS = expectedOmega;
    }

    const wheelMaxBrakeTorque = maxTotalTorqueNm * (w.isFront ? frontBias * 0.5 : (1 - frontBias) * 0.5);
    const baseParkTorque = !w.isFront && input.handbrake ? parkTorquePerRearNm : 0;
    const isDriven = isWheelDriven(w.isFront, drivetrain);
    const wheelEngineTorque = isDriven ? rawEngineWheelTorqueNm : 0;

    // Thermal fade approximation (mild; cools toward ambient 45°C)
    const heatFactor = w.tempC > 480 ? Math.max(0.75, 1 - (w.tempC - 480) * 0.0008) : 1.0;

    let avgTireForce = 0;
    let wheelAbsFired = false;

    for (let s = 0; s < WHEEL_SUBSTEPS; s++) {
      // 1. Longitudinal tire slip ratio & reaction force from road
      const slip = computeLongitudinalSlip(w.omegaRadS, R, input.vLongMs);
      const tireForceN = evaluateLongitudinalTireForce(slip, input.mu, w.normalLoadN);
      // Tire reaction torque opposes slip (if wheel locks slower than road, road tries to spin wheel forward)
      const tireTorqueNm = -tireForceN * R;

      // 2. Per-wheel ABS pressure modulation based on actual longitudinal slip
      if (abs.enabled && brakeU > 0.15 && Math.abs(input.vLongMs) > 2.2) {
        const absSlip = Math.abs(slip);
        if (absSlip > abs.activationThreshold) {
          w.absPressure = Math.max(0.18, w.absPressure - abs.modulateRate * subDt);
          wheelAbsFired = true;
        } else if (absSlip < abs.targetSlip) {
          w.absPressure = Math.min(1.0, w.absPressure + abs.recoverRate * subDt);
        }
      } else {
        w.absPressure = 1.0;
      }

      // 3. Applied braking torques oppose current wheel angular direction
      const appliedServiceTorque = wheelMaxBrakeTorque * brakeU * w.absPressure * heatFactor;
      const totalRetardingTorque = appliedServiceTorque + baseParkTorque + wheelEngineTorque;

      const spinSign = Math.abs(w.omegaRadS) > 0.05 ? Math.sign(w.omegaRadS) : Math.sign(input.vLongMs);
      const brakeTorqueNm = totalRetardingTorque === 0 ? 0 : -spinSign * totalRetardingTorque;

      // 4. Integrate wheel rotational inertia: I * dω/dt = T_tire + T_brake
      const prevOmega = w.omegaRadS;
      const netTorqueNm = tireTorqueNm + brakeTorqueNm;
      w.omegaRadS += (netTorqueNm / inertia) * subDt;

      // Prevent brake torque from reversing wheel spin past zero (zero-crossing clamp)
      if (
        (brakeU > 0.05 || input.handbrake || wheelEngineTorque > 0) &&
        Math.abs(prevOmega) > 0.001 &&
        Math.sign(w.omegaRadS) !== Math.sign(prevOmega) &&
        Math.abs(input.vLongMs) < 1.5
      ) {
        w.omegaRadS = 0;
      }
      if (totalRetardingTorque > 0 && Math.abs(input.vLongMs) < 0.08 && Math.abs(w.omegaRadS) < 0.25) {
        w.omegaRadS = 0;
      }

      // Clamp wheel speed when locked so it cannot spin backwards relative to forward motion
      if (input.vLongMs > 0 && w.omegaRadS < 0) w.omegaRadS = 0;
      if (input.vLongMs < 0 && w.omegaRadS > 0) w.omegaRadS = 0;

      w.slipRatio = slip;
      w.brakeTorqueNm = brakeTorqueNm;
      w.tireForceN = tireForceN;
      avgTireForce += tireForceN;
    }

    avgTireForce /= WHEEL_SUBSTEPS;
    w.absActive = wheelAbsFired;
    w.locked = Math.abs(w.slipRatio) > 0.72 && Math.abs(input.vLongMs) > 2.0;
    if (wheelAbsFired) anyAbs = true;

    // Optional lightweight thermal accumulation & cooling
    const powerW = Math.abs(w.brakeTorqueNm * w.omegaRadS);
    const heatDelta = (powerW * 0.00018 - (w.tempC - 45) * 0.08) * safeDt;
    w.tempC = Math.max(45, Math.min(820, w.tempC + heatDelta));

    totalTireForceN += avgTireForce;
    totalEngineForceN += wheelEngineTorque / R;
  }

  state.totalBrakeForceN = totalTireForceN;
  state.totalEngineBrakeForceN = totalEngineForceN;
  state.absActive = anyAbs;
  state.brakeLightIntensity = brakeU > 0.05 ? Math.min(1, brakeU) : 0;

  return totalTireForceN;
}
