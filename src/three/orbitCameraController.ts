import * as THREE from 'three';

export interface SphericalOrbitConfig {
  minPhi: number;
  maxPhi: number;
  minRadius: number;
  maxRadius: number;
  sensitivity: number;
  dampingLambda: number;
}

export interface SphericalOrbitController {
  theta: number;
  phi: number;
  radius: number;
  isDragging: boolean;
  setTargetAngles: (theta: number, phi: number, radius: number) => void;
  update: (opts: {
    dt: number;
    camera: THREE.PerspectiveCamera;
    target: THREE.Vector3;
    sampleFloorY?: (x: number, z: number) => number;
  }) => void;
  dispose: () => void;
}

const DEFAULT_CFG: SphericalOrbitConfig = {
  minPhi: 0.16,
  maxPhi: Math.PI * 0.48,
  minRadius: 3.8,
  maxRadius: 24.0,
  sensitivity: 0.0055,
  dampingLambda: 10.0,
};

/**
 * Production spherical-coordinate orbit camera using unified Pointer Events
 * (mouse + touch), pointer capture, wheel zoom, delta-time-independent
 * exponential damping, and terrain-floor collision clamping.
 */
export function createSphericalOrbitController(
  domElement: HTMLElement,
  initial: Partial<SphericalOrbitConfig> = {}
): SphericalOrbitController {
  const cfg: SphericalOrbitConfig = { ...DEFAULT_CFG, ...initial };

  let targetTheta = 0;
  let targetPhi = 1.18;
  let targetRadius = 9.5;

  let curTheta = targetTheta;
  let curPhi = targetPhi;
  let curRadius = targetRadius;

  let dragging = false;
  let activePointerId: number | null = null;
  let lastX = 0;
  let lastY = 0;

  const desiredPos = new THREE.Vector3();

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    activePointerId = e.pointerId;
    lastX = e.clientX;
    lastY = e.clientY;
    try {
      domElement.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;

    targetTheta -= dx * cfg.sensitivity;
    targetPhi = Math.max(cfg.minPhi, Math.min(cfg.maxPhi, targetPhi - dy * cfg.sensitivity));
  };

  const releasePointer = (e: PointerEvent) => {
    if (e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = null;
    try {
      if (domElement.hasPointerCapture(e.pointerId)) {
        domElement.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    targetRadius = Math.max(
      cfg.minRadius,
      Math.min(cfg.maxRadius, targetRadius + e.deltaY * 0.008)
    );
  };

  domElement.addEventListener('pointerdown', onPointerDown);
  domElement.addEventListener('pointermove', onPointerMove);
  domElement.addEventListener('pointerup', releasePointer);
  domElement.addEventListener('pointercancel', releasePointer);
  domElement.addEventListener('wheel', onWheel, { passive: false });

  const setTargetAngles = (theta: number, phi: number, radius: number) => {
    targetTheta = theta;
    targetPhi = Math.max(cfg.minPhi, Math.min(cfg.maxPhi, phi));
    targetRadius = Math.max(cfg.minRadius, Math.min(cfg.maxRadius, radius));
  };

  const update: SphericalOrbitController['update'] = ({ dt, camera, target, sampleFloorY }) => {
    // Delta-time-independent exponential smoothing (frame-rate invariant)
    const alpha = 1 - Math.exp(-cfg.dampingLambda * Math.min(Math.max(dt, 0.0005), 0.1));
    curTheta += (targetTheta - curTheta) * alpha;
    curPhi += (targetPhi - curPhi) * alpha;
    curRadius += (targetRadius - curRadius) * alpha;

    const sinPhi = Math.sin(curPhi);
    desiredPos.set(
      target.x + curRadius * sinPhi * Math.sin(curTheta),
      target.y + curRadius * Math.cos(curPhi),
      target.z + curRadius * sinPhi * Math.cos(curTheta)
    );

    // Prevent camera from clipping below terrain or road surface
    if (sampleFloorY) {
      const floorY = sampleFloorY(desiredPos.x, desiredPos.z) + 0.85;
      if (desiredPos.y < floorY) desiredPos.y = floorY;
    }

    camera.position.copy(desiredPos);
    camera.lookAt(target);
  };

  const dispose = () => {
    domElement.removeEventListener('pointerdown', onPointerDown);
    domElement.removeEventListener('pointermove', onPointerMove);
    domElement.removeEventListener('pointerup', releasePointer);
    domElement.removeEventListener('pointercancel', releasePointer);
    domElement.removeEventListener('wheel', onWheel);
  };

  return {
    get theta() {
      return curTheta;
    },
    get phi() {
      return curPhi;
    },
    get radius() {
      return curRadius;
    },
    get isDragging() {
      return dragging;
    },
    setTargetAngles,
    update,
    dispose,
  };
}
