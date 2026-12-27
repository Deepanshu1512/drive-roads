export interface AckermannAngles {
  leftRad: number;
  rightRad: number;
  innerRad: number;
  outerRad: number;
  turningRadiusM: number;
}

/**
 * Exact Ackermann steering geometry for a front-steered vehicle.
 *
 * Given wheelbase L, track width T, and bicycle centerline steering angle δ:
 *   R = L / tan(|δ|)
 *   δ_inner = atan(L / (R - T/2))
 *   δ_outer = atan(L / (R + T/2))
 *
 * Sign convention: positive δ = steering right (right wheel is inner).
 */
export function computeAckermannAngles(
  centerSteerRad: number,
  wheelbaseM: number,
  trackWidthM: number,
  maxLockRad = 0.72
): AckermannAngles {
  const absSteer = Math.abs(centerSteerRad);
  if (absSteer < 1e-5 || wheelbaseM <= 0) {
    return {
      leftRad: 0,
      rightRad: 0,
      innerRad: 0,
      outerRad: 0,
      turningRadiusM: Infinity,
    };
  }

  const L = wheelbaseM;
  const halfT = trackWidthM * 0.5;
  const R = L / Math.tan(Math.min(absSteer, Math.PI * 0.45));
  const innerDenom = Math.max(0.15, R - halfT);
  const outerDenom = Math.max(0.15, R + halfT);

  const innerMag = Math.min(maxLockRad, Math.atan(L / innerDenom));
  const outerMag = Math.min(maxLockRad, Math.atan(L / outerDenom));
  const sign = centerSteerRad >= 0 ? 1 : -1;

  // Positive steer = turning right => right wheel is inner, left wheel is outer
  const leftRad = (sign > 0 ? outerMag : innerMag) * sign;
  const rightRad = (sign > 0 ? innerMag : outerMag) * sign;

  return {
    leftRad,
    rightRad,
    innerRad: innerMag * sign,
    outerRad: outerMag * sign,
    turningRadiusM: R,
  };
}

/**
 * Exact longitudinal wheel angular velocity & displacement:
 *   ω = (v / R) * slipMultiplier
 *   Δθ = ω * Δt
 * Negative sign matches Three.js right-handed rotation around +X for forward (-Z) travel.
 */
export function stepWheelAngularVelocity(
  prevAngleRad: number,
  longitudinalSpeedMs: number,
  effectiveRadiusM: number,
  dt: number,
  slipMultiplier = 1.0
): { omegaRadS: number; angleRad: number } {
  if (Math.abs(longitudinalSpeedMs) < 0.01 || effectiveRadiusM <= 0.01) {
    return { omegaRadS: 0, angleRad: prevAngleRad };
  }
  const omegaRadS = (longitudinalSpeedMs / effectiveRadiusM) * slipMultiplier;
  const angleRad = prevAngleRad - omegaRadS * dt;
  return { omegaRadS, angleRad };
}

/**
 * Clamp visual wheel suspension travel to avoid double-applying chassis offset.
 */
export function computeVisualWheelOffsetY(
  compressionM: number,
  restCompressionM: number,
  maxVisualTravelM = 0.14
): number {
  const delta = compressionM - restCompressionM;
  return Math.max(-maxVisualTravelM, Math.min(maxVisualTravelM, delta));
}
