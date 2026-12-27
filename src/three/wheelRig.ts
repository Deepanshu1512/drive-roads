import * as THREE from 'three';

export interface WheelPivotAssembly {
  name: string;
  isFront: boolean;
  side: 'left' | 'right';
  suspensionPivot: THREE.Group;
  steeringPivot: THREE.Group;
  rollPivot: THREE.Group;
  restLocalY: number;
}

export interface VehicleWheelRig {
  assemblies: WheelPivotAssembly[];
  update: (opts: {
    leftSteerRad: number;
    rightSteerRad: number;
    wheelAngleRad: number;
    suspOffsetsY?: [number, number, number, number];
    camberRad?: number;
  }) => void;
}

/**
 * Wraps detected GLB wheel meshes into an explicit hierarchical rig:
 *   Parent -> SuspensionPivot -> SteeringPivot -> WheelRollPivot -> WheelMesh
 *
 * Keeps the mesh's exact rest position & orientation untouched while cleanly
 * separating suspension vertical travel, Ackermann steering yaw, and roll spin.
 */
export function buildHierarchicalWheelRig(
  entries: Array<{ mesh: THREE.Object3D; name: string; isFront: boolean; side: 'left' | 'right' }>
): VehicleWheelRig {
  const assemblies: WheelPivotAssembly[] = [];

  for (const entry of entries) {
    const parent = entry.mesh.parent;
    if (!parent) continue;

    const suspensionPivot = new THREE.Group();
    suspensionPivot.name = `${entry.name}_suspension`;
    suspensionPivot.position.copy(entry.mesh.position);

    const steeringPivot = new THREE.Group();
    steeringPivot.name = `${entry.name}_steering`;

    const rollPivot = new THREE.Group();
    rollPivot.name = `${entry.name}_roll`;

    // Reparent wheel mesh into zeroed local origin inside the roll pivot
    const restLocalY = entry.mesh.position.y;
    entry.mesh.position.set(0, 0, 0);

    rollPivot.add(entry.mesh);
    steeringPivot.add(rollPivot);
    suspensionPivot.add(steeringPivot);
    parent.add(suspensionPivot);

    assemblies.push({
      name: entry.name,
      isFront: entry.isFront,
      side: entry.side,
      suspensionPivot,
      steeringPivot,
      rollPivot,
      restLocalY,
    });
  }

  const update: VehicleWheelRig['update'] = ({
    leftSteerRad,
    rightSteerRad,
    wheelAngleRad,
    suspOffsetsY,
    camberRad = 0,
  }) => {
    for (let i = 0; i < assemblies.length; i++) {
      const a = assemblies[i];
      if (a.isFront) {
        a.steeringPivot.rotation.y = -(a.side === 'left' ? leftSteerRad : rightSteerRad);
        a.steeringPivot.rotation.z = a.side === 'left' ? camberRad : -camberRad;
      }
      a.rollPivot.rotation.x = wheelAngleRad;
      if (suspOffsetsY) {
        const idx = a.isFront ? (a.side === 'left' ? 0 : 1) : a.side === 'left' ? 2 : 3;
        a.suspensionPivot.position.y = a.restLocalY + suspOffsetsY[idx];
      }
    }
  };

  return { assemblies, update };
}
