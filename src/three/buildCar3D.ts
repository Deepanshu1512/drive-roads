import * as THREE from 'three';
import type { CarBrandSpec } from '../data/cars';

export interface Car3DInstance {
  group: THREE.Group;
  wheels: THREE.Group[];
  bodyMaterials: THREE.MeshStandardMaterial[];
  setPaintColor: (hex: string) => void;
  setLightsIntensity: (intensity: number) => void;
}

interface BodyDims {
  width: number;
  length: number;
  chassisH: number;
  chassisY: number;
  cabinW: number;
  cabinL: number;
  cabinH: number;
  cabinZ: number;
  hoodH: number;
  hoodL: number;
  noseDrop: number;
}

const STYLE_DIMS: Record<CarBrandSpec['style'], BodyDims> = {
  supercar: {
    width: 1.98,
    length: 4.5,
    chassisH: 0.46,
    chassisY: 0.48,
    cabinW: 1.56,
    cabinL: 1.95,
    cabinH: 0.48,
    cabinZ: -0.1,
    hoodH: 0.32,
    hoodL: 1.4,
    noseDrop: 0.08,
  },
  hypercar: {
    width: 2.04,
    length: 4.58,
    chassisH: 0.44,
    chassisY: 0.46,
    cabinW: 1.52,
    cabinL: 1.85,
    cabinH: 0.44,
    cabinZ: -0.05,
    hoodH: 0.28,
    hoodL: 1.5,
    noseDrop: 0.1,
  },
  coupe: {
    width: 1.88,
    length: 4.38,
    chassisH: 0.56,
    chassisY: 0.54,
    cabinW: 1.5,
    cabinL: 2.0,
    cabinH: 0.52,
    cabinZ: -0.15,
    hoodH: 0.42,
    hoodL: 1.28,
    noseDrop: 0.06,
  },
  jdm: {
    width: 1.9,
    length: 4.46,
    chassisH: 0.56,
    chassisY: 0.54,
    cabinW: 1.5,
    cabinL: 1.92,
    cabinH: 0.5,
    cabinZ: -0.18,
    hoodH: 0.44,
    hoodL: 1.38,
    noseDrop: 0.04,
  },
  muscle: {
    width: 1.92,
    length: 4.66,
    chassisH: 0.62,
    chassisY: 0.58,
    cabinW: 1.52,
    cabinL: 1.95,
    cabinH: 0.52,
    cabinZ: -0.35,
    hoodH: 0.5,
    hoodL: 1.62,
    noseDrop: 0.02,
  },
  sedan: {
    width: 1.94,
    length: 4.78,
    chassisH: 0.58,
    chassisY: 0.56,
    cabinW: 1.58,
    cabinL: 2.6,
    cabinH: 0.52,
    cabinZ: -0.1,
    hoodH: 0.44,
    hoodL: 1.26,
    noseDrop: 0.05,
  },
  suv: {
    width: 1.98,
    length: 4.56,
    chassisH: 0.92,
    chassisY: 0.88,
    cabinW: 1.78,
    cabinL: 2.9,
    cabinH: 0.88,
    cabinZ: -0.45,
    hoodH: 0.82,
    hoodL: 1.25,
    noseDrop: 0.0,
  },
};

export function buildCar3D(spec: CarBrandSpec, paintHex?: string): Car3DInstance {
  const group = new THREE.Group();
  group.name = `car-${spec.id}`;
  const d = STYLE_DIMS[spec.style];
  const color = paintHex ?? spec.defaultColor;

  const paintMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    metalness: 0.58,
    roughness: 0.22,
  });
  const bodyMaterials = [paintMat];

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1a1d21,
    metalness: 0.35,
    roughness: 0.65,
  });

  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x182534,
    metalness: 0.9,
    roughness: 0.08,
  });

  const alloyMat = new THREE.MeshStandardMaterial({
    color: 0xd9dee3,
    metalness: 0.88,
    roughness: 0.2,
  });

  const caliperMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(spec.accentColor),
    metalness: 0.3,
    roughness: 0.4,
  });

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x141619,
    roughness: 0.92,
    metalness: 0.05,
  });

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfff8dc,
    emissive: 0xfff1c1,
    emissiveIntensity: 1.4,
    roughness: 0.1,
  });

  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xff2a2a,
    emissive: 0xe61c1c,
    emissiveIntensity: 1.3,
    roughness: 0.15,
  });

  // Soft contact shadow plate
  const shadowGeo = new THREE.PlaneGeometry(d.width + 0.5, d.length + 0.55);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x05080b,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  group.add(shadow);

  // Lower splitter / skirt
  const skirt = new THREE.Mesh(
    new THREE.BoxGeometry(d.width + 0.06, 0.12, d.length + 0.08),
    trimMat
  );
  skirt.position.set(0, d.chassisY - d.chassisH / 2 + 0.02, 0);
  skirt.castShadow = true;
  group.add(skirt);

  // Main chassis body
  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(d.width, d.chassisH, d.length),
    paintMat
  );
  chassis.position.set(0, d.chassisY, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  // Sculpted front hood
  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(d.width - 0.14, d.hoodH * 0.45, d.hoodL),
    paintMat
  );
  hood.position.set(
    0,
    d.chassisY + d.chassisH / 2 + d.hoodH * 0.06 - d.noseDrop,
    d.length / 2 - d.hoodL / 2 - 0.04
  );
  hood.rotation.x = spec.style === 'suv' ? 0 : 0.08;
  hood.castShadow = true;
  group.add(hood);

  // Cabin shell (tinted glass base)
  const cabinBaseY = d.chassisY + d.chassisH / 2 + d.cabinH / 2 - 0.03;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(d.cabinW, d.cabinH, d.cabinL),
    glassMat
  );
  cabin.position.set(0, cabinBaseY, d.cabinZ);
  cabin.castShadow = true;
  group.add(cabin);

  // Roof cap matching paint (except Tesla glass roof)
  const roofMat = spec.style === 'sedan' ? glassMat : paintMat;
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(d.cabinW - 0.08, 0.08, d.cabinL - (spec.style === 'suv' ? 0.1 : 0.48)),
    roofMat
  );
  roof.position.set(0, cabinBaseY + d.cabinH / 2 + 0.02, d.cabinZ);
  roof.castShadow = true;
  group.add(roof);

  // Sloped windshield + rear window accent wedges
  if (spec.style !== 'suv') {
    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(d.cabinW - 0.04, d.cabinH * 0.9, 0.52),
      glassMat
    );
    windshield.position.set(0, cabinBaseY - 0.02, d.cabinZ + d.cabinL / 2 + 0.1);
    windshield.rotation.x = -0.68;
    group.add(windshield);

    const rearGlass = new THREE.Mesh(
      new THREE.BoxGeometry(d.cabinW - 0.06, d.cabinH * 0.85, 0.62),
      glassMat
    );
    rearGlass.position.set(0, cabinBaseY - 0.03, d.cabinZ - d.cabinL / 2 - 0.14);
    rearGlass.rotation.x = 0.62;
    group.add(rearGlass);
  }

  // Front grille
  const grilleW = spec.style === 'suv' ? d.width * 0.62 : d.width * 0.56;
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(grilleW, d.chassisH * 0.45, 0.06),
    trimMat
  );
  grille.position.set(0, d.chassisY - 0.04, d.length / 2 + 0.02);
  group.add(grille);

  // Headlights (left & right)
  for (const side of [-1, 1]) {
    const hl = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, spec.style === 'suv' ? 0.2 : 0.12, 0.08),
      headlightMat
    );
    hl.position.set(
      side * (d.width / 2 - 0.32),
      d.chassisY + (spec.style === 'suv' ? 0.14 : 0.06),
      d.length / 2 + 0.02
    );
    group.add(hl);

    // Side mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.16), paintMat);
    mirror.position.set(
      side * (d.cabinW / 2 + 0.12),
      d.chassisY + d.chassisH / 2 + 0.12,
      d.cabinZ + d.cabinL / 2 - 0.22
    );
    group.add(mirror);
  }

  // Taillights (full bar for sedan, dual pods for others)
  if (spec.style === 'sedan') {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(d.width - 0.28, 0.09, 0.06), taillightMat);
    bar.position.set(0, d.chassisY + 0.08, -d.length / 2 - 0.02);
    group.add(bar);
  } else {
    for (const side of [-1, 1]) {
      const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.11, 0.07), taillightMat);
      tl.position.set(
        side * (d.width / 2 - 0.34),
        d.chassisY + (spec.style === 'suv' ? 0.08 : 0.09),
        -d.length / 2 - 0.02
      );
      group.add(tl);
    }
  }

  // Rear diffuser + dual exhaust pipes
  const diffuser = new THREE.Mesh(
    new THREE.BoxGeometry(d.width * 0.72, 0.16, 0.08),
    trimMat
  );
  diffuser.position.set(0, d.chassisY - d.chassisH / 2 + 0.08, -d.length / 2 - 0.02);
  group.add(diffuser);

  if (spec.style !== 'sedan') {
    for (const side of [-1, 1]) {
      const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12), alloyMat);
      pipe.rotation.x = Math.PI / 2;
      pipe.position.set(side * 0.48, d.chassisY - d.chassisH / 2 + 0.09, -d.length / 2 - 0.06);
      group.add(pipe);
    }
  }

  // Brand-specific aero / styling details
  if (spec.hasWing) {
    const wingY = d.chassisY + d.chassisH / 2 + 0.36;
    const wingZ = -d.length / 2 + 0.24;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(d.width - 0.08, 0.06, 0.34), trimMat);
    blade.position.set(0, wingY, wingZ);
    blade.castShadow = true;
    group.add(blade);

    for (const side of [-1, 1]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.18), trimMat);
      strut.position.set(side * 0.46, wingY - 0.18, wingZ);
      group.add(strut);

      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.38), paintMat);
      endplate.position.set(side * (d.width / 2 - 0.05), wingY, wingZ);
      group.add(endplate);
    }
  }

  if (spec.hasStripes) {
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      metalness: 0.2,
      roughness: 0.35,
    });
    for (const offset of [-0.2, 0.2]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.02, d.length - 0.12), stripeMat);
      stripe.position.set(offset, d.chassisY + d.chassisH / 2 + 0.11, 0.02);
      group.add(stripe);
    }
  }

  if (spec.hasHoodScoop) {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.1, 0.72), trimMat);
    scoop.position.set(0, d.chassisY + d.chassisH / 2 + 0.22, d.length / 2 - 0.9);
    group.add(scoop);
  }

  if (spec.hasRoofRack) {
    const rackY = cabinBaseY + d.cabinH / 2 + 0.12;
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, d.cabinL - 0.3), trimMat);
      rail.position.set(side * (d.cabinW / 2 - 0.18), rackY, d.cabinZ);
      group.add(rail);
    }
    for (const zOff of [-0.8, 0, 0.8]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(d.cabinW - 0.3, 0.04, 0.06), trimMat);
      bar.position.set(0, rackY + 0.02, d.cabinZ + zOff);
      group.add(bar);
    }
    // Tailgate spare tire on SUV
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.24, 20), tireMat);
    spare.rotation.x = Math.PI / 2;
    spare.position.set(0, d.chassisY + 0.2, -d.length / 2 - 0.12);
    spare.castShadow = true;
    group.add(spare);
    const spareCover = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.26, 20), paintMat);
    spareCover.rotation.x = Math.PI / 2;
    spareCover.position.set(0, d.chassisY + 0.2, -d.length / 2 - 0.13);
    group.add(spareCover);
  }

  // Wheels (with rims + calipers)
  const wheelScale = spec.wheelScale ?? 1.0;
  const wheelR = 0.36 * wheelScale;
  const wheelW = 0.26 * wheelScale;
  const axleZ = d.length / 2 - 0.78;
  const trackX = d.width / 2 - 0.02;

  const wheels: THREE.Group[] = [];
  const positions: [number, number][] = [
    [-trackX, axleZ],
    [trackX, axleZ],
    [-trackX, -axleZ],
    [trackX, -axleZ],
  ];

  for (const [wx, wz] of positions) {
    const wheel = new THREE.Group();
    wheel.position.set(wx, wheelR, wz);

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, wheelW, 22), tireMat);
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    wheel.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wheelR * 0.64, wheelR * 0.64, wheelW + 0.02, 16),
      alloyMat
    );
    rim.rotation.z = Math.PI / 2;
    wheel.add(rim);

    // 5 spokes so wheel rotation is visibly clear
    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(
        new THREE.BoxGeometry(wheelW + 0.04, wheelR * 1.18, 0.055),
        trimMat
      );
      spoke.rotation.x = (s * Math.PI) / 5;
      wheel.add(spoke);
    }

    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(wheelW * 0.5, wheelR * 0.38, wheelR * 0.32),
      caliperMat
    );
    caliper.position.set(0, wheelR * 0.1, wheelR * 0.22);
    wheel.add(caliper);

    group.add(wheel);
    wheels.push(wheel);
  }

  return {
    group,
    wheels,
    bodyMaterials,
    setPaintColor: (hex: string) => {
      paintMat.color.set(hex);
    },
    setLightsIntensity: (intensity: number) => {
      headlightMat.emissiveIntensity = intensity;
      taillightMat.emissiveIntensity = intensity;
    },
  };
}
