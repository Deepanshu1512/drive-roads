import * as THREE from 'three';

interface SmokeParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  vel: THREE.Vector3;
}

interface SkidMark {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
}

export interface CarEffectsSystem {
  carAttach: THREE.Group;
  worldAttach: THREE.Group;
  update: (opts: {
    dt: number;
    carPos: THREE.Vector3;
    headingRad: number;
    speedMs: number;
    boosting: boolean;
    braking: boolean;
    drifting: boolean;
    isNightOrSunset: boolean;
  }) => void;
  dispose: () => void;
}

function createSoftRadialTexture(innerRgba: string, midRgba: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, innerRgba);
  grad.addColorStop(0.45, midRgba);
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createBeamFadeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, 'rgba(255, 248, 220, 0.0)');
  grad.addColorStop(0.7, 'rgba(255, 248, 220, 0.25)');
  grad.addColorStop(1, 'rgba(255, 248, 220, 0.85)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function createCarEffects(): CarEffectsSystem {
  const carAttach = new THREE.Group();
  const worldAttach = new THREE.Group();

  // 1. Twin Nitro Exhaust Flame Cones
  const flameOuterGeo = new THREE.ConeGeometry(0.16, 1.35, 12);
  flameOuterGeo.rotateX(Math.PI / 2);
  const flameOuterMat = new THREE.MeshBasicMaterial({
    color: 0xff6b00,
    transparent: true,
    opacity: 0.9,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const flameInnerGeo = new THREE.ConeGeometry(0.09, 0.8, 10);
  flameInnerGeo.rotateX(Math.PI / 2);
  const flameInnerMat = new THREE.MeshBasicMaterial({
    color: 0x60a5fa,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const flames: THREE.Group[] = [];
  for (const xOff of [-0.42, 0.42]) {
    const fg = new THREE.Group();
    fg.position.set(xOff, 0.42, 2.55);
    const outer = new THREE.Mesh(flameOuterGeo, flameOuterMat);
    outer.position.z = 0.5;
    const inner = new THREE.Mesh(flameInnerGeo, flameInnerMat);
    inner.position.z = 0.28;
    fg.add(outer, inner);
    fg.visible = false;
    carAttach.add(fg);
    flames.push(fg);
  }

  // 2. Soft Feathered Headlight Beams + Real SpotLight (visible at night/sunset only)
  const beamTex = createBeamFadeTexture();
  const beamGeo = new THREE.ConeGeometry(1.75, 12, 18, 1, true);
  beamGeo.rotateX(-Math.PI / 2);
  const beamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xfff8dc,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const beams: THREE.Mesh[] = [];
  for (const xOff of [-0.66, 0.66]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(xOff, 0.62, -8.2);
    beam.visible = false;
    carAttach.add(beam);
    beams.push(beam);
  }

  const headSpot = new THREE.SpotLight(0xfff4d6, 0, 40, Math.PI / 5, 0.65, 1.3);
  headSpot.position.set(0, 1.0, -1.8);
  headSpot.target.position.set(0, 0, -20);
  carAttach.add(headSpot, headSpot.target);

  // 3. Soft Radial Brake Light Ground Glow (replaces the old hard-edged red rectangle!)
  const brakeTex = createSoftRadialTexture('rgba(255, 36, 36, 0.9)', 'rgba(220, 20, 20, 0.35)');
  const brakeGlowMat = new THREE.MeshBasicMaterial({
    map: brakeTex,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const brakeGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 2.8), brakeGlowMat);
  brakeGlow.rotation.x = -Math.PI / 2;
  brakeGlow.position.set(0, 0.09, 2.4);
  brakeGlow.visible = false;
  carAttach.add(brakeGlow);

  // 4. Pooled Drift Smoke Particles
  const smokePool: SmokeParticle[] = [];
  const smokeGeo = new THREE.IcosahedronGeometry(0.42, 1);
  for (let i = 0; i < 48; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xdbe2e8,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(smokeGeo, mat);
    mesh.visible = false;
    worldAttach.add(mesh);
    smokePool.push({ mesh, mat, life: 0, maxLife: 0.7, vel: new THREE.Vector3() });
  }
  let smokeIdx = 0;
  let smokeCooldown = 0;

  // 5. Pooled Tire Skid Marks on Asphalt
  const skidPool: SkidMark[] = [];
  const skidGeo = new THREE.PlaneGeometry(0.32, 0.95);
  skidGeo.rotateX(-Math.PI / 2);
  for (let i = 0; i < 120; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x0c0f14,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(skidGeo, mat);
    mesh.visible = false;
    worldAttach.add(mesh);
    skidPool.push({ mesh, mat, life: 0 });
  }
  let skidIdx = 0;
  let skidCooldown = 0;

  const spawnSmoke = (x: number, y: number, z: number, colorHex: number, speedScale: number) => {
    const p = smokePool[smokeIdx];
    smokeIdx = (smokeIdx + 1) % smokePool.length;
    p.life = p.maxLife;
    p.mesh.visible = true;
    p.mesh.position.set(x, y, z);
    p.mesh.scale.setScalar(0.55);
    p.mat.color.setHex(colorHex);
    p.mat.opacity = 0.5;
    p.vel.set(
      (Math.random() - 0.5) * 1.4,
      1.2 + Math.random() * 0.9,
      (Math.random() - 0.5) * 1.4 * speedScale
    );
  };

  const spawnSkid = (x: number, y: number, z: number, headingRad: number) => {
    const s = skidPool[skidIdx];
    skidIdx = (skidIdx + 1) % skidPool.length;
    s.life = 8.0;
    s.mesh.visible = true;
    s.mesh.position.set(x, y + 0.04, z);
    s.mesh.rotation.y = -headingRad;
    s.mat.opacity = 0.52;
  };

  const update: CarEffectsSystem['update'] = ({
    dt,
    carPos,
    headingRad,
    speedMs,
    boosting,
    braking,
    drifting,
    isNightOrSunset,
  }) => {
    const absSpeed = Math.abs(speedMs);

    // Nitro exhaust flames
    const showFlames = boosting && absSpeed > 2;
    for (const fg of flames) {
      fg.visible = showFlames;
      if (showFlames) {
        const flicker = 0.8 + Math.random() * 0.7;
        fg.scale.set(0.95 + Math.random() * 0.25, 0.95, flicker);
      }
    }

    // Headlight beams only when dark/sunset (zero harsh grey triangles in daylight)
    const targetBeamOpacity = isNightOrSunset ? 0.14 : 0;
    beamMat.opacity += (targetBeamOpacity - beamMat.opacity) * Math.min(dt * 8, 1);
    for (const b of beams) b.visible = beamMat.opacity > 0.01;
    headSpot.intensity = isNightOrSunset ? 22 : 0;

    // Soft radial brake light glow (only visible when actually braking!)
    const targetBrake = braking ? 0.75 : 0;
    brakeGlowMat.opacity += (targetBrake - brakeGlowMat.opacity) * Math.min(dt * 12, 1);
    brakeGlow.visible = brakeGlowMat.opacity > 0.01;

    // Rear tire world positions aligned with car heading (0 => -Z forward, +Z rear)
    const sinH = Math.sin(headingRad);
    const cosH = Math.cos(headingRad);
    const backX = carPos.x - sinH * 1.45;
    const backZ = carPos.z + cosH * 1.45;
    const rightX = cosH;
    const rightZ = sinH;

    smokeCooldown -= dt;
    skidCooldown -= dt;
    if ((drifting && absSpeed > 5) || (boosting && absSpeed > 12)) {
      if (smokeCooldown <= 0) {
        smokeCooldown = drifting ? 0.035 : 0.06;
        const smokeColor = drifting ? 0xe5e7eb : 0xfed7aa;
        for (const side of [-0.78, 0.78]) {
          spawnSmoke(backX + rightX * side, carPos.y + 0.25, backZ + rightZ * side, smokeColor, 1);
        }
      }
    }

    if (drifting && absSpeed > 5 && skidCooldown <= 0) {
      skidCooldown = 0.03;
      for (const side of [-0.78, 0.78]) {
        spawnSkid(backX + rightX * side, carPos.y, backZ + rightZ * side, headingRad);
      }
    }

    for (const p of smokePool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.visible = false;
        continue;
      }
      const ratio = p.life / p.maxLife;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.scale.addScalar(dt * 2.1);
      p.mat.opacity = ratio * 0.42;
    }

    for (const s of skidPool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        continue;
      }
      s.mat.opacity = Math.min(0.52, (s.life / 8.0) * 0.6);
    }
  };

  const dispose = () => {
    flameOuterGeo.dispose();
    flameInnerGeo.dispose();
    beamGeo.dispose();
    beamTex.dispose();
    brakeTex.dispose();
    smokeGeo.dispose();
    skidGeo.dispose();
  };

  return { carAttach, worldAttach, update, dispose };
}
