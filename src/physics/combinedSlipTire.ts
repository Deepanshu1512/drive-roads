/**
 * Pure combined-slip tire friction circle (ellipse) coupling.
 * Couples longitudinal braking/drive utilization with available lateral cornering grip:
 *
 *   (F_long / F_max)^2 + (F_lat / F_max)^2 <= 1
 *   => lateralScale = sqrt(max(minResidual, 1 - (coupling * uLong)^2))
 */
export interface CombinedSlipResult {
  longUtilization: number; // 0..1
  lateralGripScale: number; // minResidual..1
  overLimit: boolean;
}

export function computeCombinedSlipScale(
  longForceN: number,
  mu: number,
  normalLoadN: number,
  coupling = 0.85,
  minResidual = 0.16
): CombinedSlipResult {
  const maxForce = Math.max(1e-3, Math.max(0, mu) * Math.max(0, normalLoadN));
  const uLong = Math.min(1, Math.abs(longForceN) / maxForce);
  const scaled = Math.min(1, uLong * coupling);
  const lateralGripScale = Math.max(minResidual, Math.sqrt(Math.max(0, 1 - scaled * scaled)));
  return {
    longUtilization: uLong,
    lateralGripScale,
    overLimit: uLong >= 0.96,
  };
}

/**
 * Clamp a 2D combined horizontal tire force vector strictly inside the friction circle.
 */
export function clampToFrictionCircle(
  fxN: number,
  fyN: number,
  mu: number,
  normalLoadN: number
): { fxN: number; fyN: number; clamped: boolean } {
  const maxForce = Math.max(0, mu * normalLoadN);
  const mag = Math.hypot(fxN, fyN);
  if (mag <= maxForce || mag < 1e-6) {
    return { fxN, fyN, clamped: false };
  }
  const s = maxForce / mag;
  return { fxN: fxN * s, fyN: fyN * s, clamped: true };
}
