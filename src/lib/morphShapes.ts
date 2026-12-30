import type {
  AtomStyle,
  BlackHoleStyle,
  ConstellationStyle,
  CrystalStyle,
  DnaStyle,
  GalaxyStyle,
  GraphShapeMode,
  PlanetStyle,
  PortalStyle,
  TorusStyle,
  WaveStyle,
} from './graphSettings.ts';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface StructureParticle extends Vec3 {
  /** Normalized 0..1 gradient color index along palette stops */
  t: number;
  /** Visual radius multiplier */
  size: number;
  /** Base brightness 0..1 */
  alpha: number;
  /** Optional grouping for filament lines */
  group?: number;
}

export interface StructureFilament {
  from: number;
  to: number;
  alpha: number;
}

export interface ShapeGeometry {
  particles: StructureParticle[];
  filaments: StructureFilament[];
  /** Suggested default camera target Y offset and pitch for this form */
  centerY: number;
  defaultPitch: number;
  defaultDistance: number;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Generates a big, clean, iconic 3D double-hemisphere Brain (~8,200 crisp stardust coordinates)
 * with a clear central fissure, smooth readable folds, arched inner bridge, and compact rear cerebellum.
 */
function generateBrainGeometry(spread: number): ShapeGeometry {
  const rand = seededRand(42071);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  // 1. Big sculpted double-hemisphere cerebral cortex (clean, unmistakable brain silhouette)
  const cortexCount = 6700;
  for (let i = 0; i < cortexCount; i++) {
    const hemi = i % 2 === 0 ? -1 : 1;
    // Uniform-ish surface shell bias for sharp clean outline
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const isSurface = i < cortexCount * 0.78;
    const shell = isSurface ? 0.94 + rand() * 0.06 : 0.62 + Math.pow(rand(), 0.55) * 0.32;

    const nx = Math.sin(phi) * Math.cos(theta);
    const ny = Math.cos(phi);
    const nz = Math.sin(phi) * Math.sin(theta);

    // Flatten inner faces sharply so the central longitudinal fissure reads instantly from every angle
    const medial = nx * hemi < 0;
    const fold = isSurface
      ? Math.sin(theta * 5.8 + phi * 3.8) * 0.036 + Math.cos(ny * 9.5 + nz * 7.2) * 0.028
      : 0;

    // Gentle classic brain rounding: wider laterally & front-to-back, slightly domed top, slightly tucked base
    const bottomTuck = ny > 0.35 ? 1 - (ny - 0.35) * 0.28 : 1;
    const frontRound = nz > 0 ? 1 - nz * 0.08 : 1;
    const rScale = (shell + fold) * bottomTuck * frontRound;

    const rx = 104 * rScale;
    const ry = 114 * rScale;
    const rz = 160 * rScale;

    let x: number;
    if (medial) {
      x = hemi * (11 + Math.abs(nx) * 20 * shell);
    } else {
      x = hemi * (14 + Math.abs(nx) * rx);
    }
    const y = -8 + ny * ry + Math.sin(nz * Math.PI) * 12;
    const z = nz * rz;

    const t = Math.min(1, Math.max(0, 0.08 + (hemi > 0 ? 0.32 : 0) + (ny + 1) * 0.24 + (nz + 1) * 0.08));
    particles.push({
      x: x * spread,
      y: y * spread,
      z: z * spread,
      t,
      size: isSurface ? 1.38 : 0.78 + rand() * 0.48,
      alpha: isSurface ? 0.9 : 0.44 + rand() * 0.28,
    });
  }

  // 2. Clean arched Corpus Callosum glowing core bridge connecting left & right hemispheres
  for (let i = 0; i < 420; i++) {
    const frac = i / 420;
    const a = -0.35 + frac * (Math.PI + 0.7);
    particles.push({
      x: (rand() - 0.5) * 32 * spread,
      y: (6 - Math.sin(a) * 44 + (rand() - 0.5) * 8) * spread,
      z: (Math.cos(a) * 68 + (rand() - 0.5) * 10) * spread,
      t: 0.06 + frac * 0.14,
      size: 1.05 + rand() * 0.4,
      alpha: 0.82,
    });
  }

  // 3. Compact rounded twin-lobed cerebellum tucked cleanly under the rear lobes
  const cerebellumStart = particles.length;
  for (let i = 0; i < 1040; i++) {
    const hemi = i % 2 === 0 ? -1 : 1;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    const r = 0.76 + rand() * 0.24;
    const ridge = Math.sin(phi * 18) * 2.4;
    particles.push({
      x: hemi * (19 + Math.abs(Math.sin(phi) * Math.cos(theta)) * 44 * r) * spread,
      y: (86 + Math.cos(phi) * 31 * r + ridge * 0.38) * spread,
      z: (-84 + Math.sin(phi) * Math.sin(theta) * 45 * r) * spread,
      t: 0.72 + (hemi > 0 ? 0.14 : 0) + rand() * 0.12,
      size: 1.08 + rand() * 0.44,
      alpha: 0.76 + rand() * 0.22,
    });
  }

  // 4. Sculpted tapering brainstem (pons + medulla oblongata) beneath corpus callosum & cerebellum
  const stemStart = particles.length;
  const stemCount = 520;
  for (let i = 0; i < stemCount; i++) {
    const frac = i / stemCount; // 0 = pons junction, 1 = spinal base
    const a = rand() * Math.PI * 2;
    const ponsBulge = Math.exp(-Math.pow((frac - 0.28) * 5.2, 2)) * 9;
    const baseRadius = (24 - frac * 11.5 + ponsBulge) * (0.72 + rand() * 0.28);
    const sx = Math.cos(a) * baseRadius * 0.92;
    const sy = 56 + frac * 118 + (rand() - 0.5) * 4;
    const sz = -26 - frac * 22 + Math.sin(a) * baseRadius * 0.85 + ponsBulge * 0.45;
    particles.push({
      x: sx * spread,
      y: sy * spread,
      z: sz * spread,
      t: 0.52 + frac * 0.36,
      size: 1.0 + rand() * 0.42,
      alpha: (0.78 - frac * 0.22) * (0.78 + rand() * 0.22),
    });
  }

  // Holographic neural mesh filaments linking nearby neurons across cortex, lobes, and brainstem
  for (let i = 0; i < 860; i++) {
    const a = Math.floor(rand() * cortexCount);
    const b = (a + 2 + Math.floor(rand() * 210)) % cortexCount;
    const pa = particles[a];
    const pb = particles[b];
    if (pa.x * pb.x < 0) continue; // Keep left & right hemispheres cleanly separated across the fissure
    const d = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
    if (d < 56 * spread) {
      filaments.push({ from: a, to: b, alpha: 0.24 });
    }
  }
  // Inter-region filaments connecting cerebellum and brainstem spine
  for (let i = 0; i < 140; i++) {
    const a = stemStart + Math.floor(rand() * stemCount);
    const b = i % 2 === 0
      ? stemStart + Math.floor(rand() * stemCount)
      : cerebellumStart + Math.floor(rand() * 1040);
    const pa = particles[a];
    const pb = particles[b];
    const d = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
    if (d < 64 * spread) {
      filaments.push({ from: a, to: b, alpha: 0.22 });
    }
  }

  return {
    particles,
    filaments,
    centerY: 8 * spread,
    defaultPitch: 0.16,
    defaultDistance: 650,
  };
}

/**
 * Generates 6 unmistakably distinct, ultra-dense (~8,500-9,000 pixel) 3D Black Hole architectures.
 */
function generateBlackHoleGeometry(style: BlackHoleStyle, spread: number): ShapeGeometry {
  const rawStyle = style === 'gargantua' ? 'supermassive' : style === 'void' ? 'abyssal' : style;
  const rand = seededRand(
    rawStyle === 'supermassive'
      ? 99103
      : rawStyle === 'kerr'
        ? 99217
        : rawStyle === 'schwarzschild'
          ? 99331
          : rawStyle === 'quasar'
            ? 99449
            : rawStyle === 'lens'
              ? 99563
              : 99689
  );
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (rawStyle === 'quasar') {
    // 1. Thick clumpy relativistic accretion torus (~3,900)
    for (let i = 0; i < 3900; i++) {
      const frac = Math.pow(rand(), 0.72);
      const r = (66 + frac * 228) * spread;
      const a = rand() * Math.PI * 2;
      const swirl = frac * 3.1;
      const thickness = (1 - frac * 0.38) * 30 * spread;
      const y = (rand() - 0.5) * thickness;
      particles.push({
        x: Math.cos(a + swirl) * r,
        y,
        z: Math.sin(a + swirl) * r,
        t: Math.min(1, 0.24 + frac * 0.74),
        size: frac < 0.14 ? 1.7 : 0.72 + rand() * 0.85,
        alpha: (1 - frac * 0.48) * (0.55 + rand() * 0.42),
      });
    }

    // 2. Twin colossal collimated helical plasma jets (~4,600)
    for (const dir of [-1, 1]) {
      for (let i = 0; i < 2300; i++) {
        const frac = Math.pow(rand(), 0.86);
        const y = dir * (64 + frac * 305) * spread;
        const coneR = (5 + frac * 46) * spread * Math.pow(rand(), 0.62);
        const helixA = frac * 16 + rand() * Math.PI * 2;
        const isKnot = Math.sin(frac * Math.PI * 10) > 0.72;
        particles.push({
          x: Math.cos(helixA) * coneR,
          y,
          z: Math.sin(helixA) * coneR,
          t: Math.max(0, 0.22 - frac * 0.2 + (isKnot ? 0.05 : 0)),
          size: isKnot ? 1.7 : 0.7 + rand() * 0.8,
          alpha: (1 - frac * 0.42) * (isKnot ? 0.96 : 0.58 + rand() * 0.38),
        });
      }
      for (let ring = 0; ring < 7; ring++) {
        const rFrac = 0.14 + ring * 0.135;
        const ry = dir * (64 + rFrac * 270) * spread;
        const rr = (9 + rFrac * 36) * spread;
        const baseIdx = particles.length;
        const segs = 28;
        for (let s = 0; s < segs; s++) {
          const a = (s / segs) * Math.PI * 2;
          particles.push({
            x: Math.cos(a) * rr,
            y: ry,
            z: Math.sin(a) * rr,
            t: 0.12,
            size: 1.0,
            alpha: 0.62,
          });
          if (s > 0) filaments.push({ from: baseIdx + s - 1, to: baseIdx + s, alpha: 0.25 });
        }
        filaments.push({ from: baseIdx + segs - 1, to: baseIdx, alpha: 0.25 });
      }
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.24, defaultDistance: 720 };
  }

  if (rawStyle === 'kerr') {
    // 1. Tight frame-dragging ergosphere vortex (~2,500)
    for (let i = 0; i < 2500; i++) {
      const stream = i % 8;
      const frac = rand();
      const r = (56 + frac * 118) * spread;
      const phi = (rand() - 0.5) * Math.PI * 0.78;
      const twist = (stream / 8) * Math.PI * 2 + frac * 7.2 + Math.cos(phi) * 1.5;
      particles.push({
        x: Math.cos(phi) * Math.cos(twist) * r,
        y: Math.sin(phi) * r * 0.64,
        z: Math.cos(phi) * Math.sin(twist) * r,
        t: frac * 0.44,
        size: 0.75 + rand() * 0.95,
        alpha: (1 - frac * 0.34) * (0.58 + rand() * 0.38),
      });
    }

    // 2. Dual precessing tilted relativistic disks (~5,800)
    for (const tilt of [0.39, -0.32]) {
      const cosT = Math.cos(tilt);
      const sinT = Math.sin(tilt);
      for (let i = 0; i < 2900; i++) {
        const frac = Math.pow(rand(), 0.72);
        const r = (72 + frac * 248) * spread;
        const a = rand() * Math.PI * 2 + frac * 4.6;
        const lx = Math.cos(a) * r;
        const lz = Math.sin(a) * r;
        const ly = (rand() - 0.5) * 4.5 * spread;
        particles.push({
          x: lx,
          y: ly * cosT - lz * sinT,
          z: ly * sinT + lz * cosT,
          t: Math.min(1, (tilt > 0 ? 0.14 : 0.45) + frac * 0.55),
          size: frac < 0.18 ? 1.6 : 0.68 + rand() * 0.85,
          alpha: (1 - frac * 0.52) * (0.5 + rand() * 0.44),
        });
      }
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.28, defaultDistance: 680 };
  }

  if (rawStyle === 'schwarzschild') {
    // 1. Geodesic photon sphere cage (~1,400)
    const latCount = 11;
    const latSegs = 64;
    const sphereR = 84 * spread;
    for (let l = 0; l < latCount; l++) {
      const phi = ((l + 1) / (latCount + 1) - 0.5) * Math.PI * 0.9;
      const y = Math.sin(phi) * sphereR;
      const rr = Math.cos(phi) * sphereR;
      const baseIdx = particles.length;
      for (let s = 0; s < latSegs; s++) {
        const a = (s / latSegs) * Math.PI * 2;
        particles.push({
          x: Math.cos(a) * rr,
          y,
          z: Math.sin(a) * rr,
          t: 0.14,
          size: 0.88,
          alpha: 0.66,
        });
        if (s > 0 && s % 2 === 0) filaments.push({ from: baseIdx + s - 2, to: baseIdx + s, alpha: 0.22 });
      }
      filaments.push({ from: baseIdx + latSegs - 2, to: baseIdx, alpha: 0.22 });
    }

    // 2. Radial isotropic infalling starlight streams (~3,600)
    for (let i = 0; i < 3600; i++) {
      const u = rand();
      const v = rand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const frac = Math.pow(rand(), 0.78);
      const r = (88 + frac * 228) * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r,
        z: Math.sin(phi) * Math.sin(theta) * r,
        t: Math.min(1, 0.2 + frac * 0.78),
        size: 0.7 + (1 - frac) * 0.8,
        alpha: (1 - frac * 0.52) * (0.46 + rand() * 0.44),
      });
    }

    // 3. Razor-thin luminous equatorial photon ring (~3,600)
    for (let i = 0; i < 3600; i++) {
      const frac = Math.pow(rand(), 0.8);
      const r = (96 + frac * 208) * spread;
      const a = rand() * Math.PI * 2;
      particles.push({
        x: Math.cos(a) * r,
        y: (rand() - 0.5) * 1.4 * spread,
        z: Math.sin(a) * r,
        t: Math.min(1, frac * 0.82),
        size: frac < 0.14 ? 1.65 : 0.68 + rand() * 0.78,
        alpha: (1 - frac * 0.48) * (0.56 + rand() * 0.4),
      });
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.22, defaultDistance: 670 };
  }

  if (rawStyle === 'lens') {
    // 1. Four giant tilted concentric Einstein lensing rings (~5,400)
    const ringConfigs = [
      { r: 92 * spread, tiltX: 0.08, tiltZ: 0.05, count: 1100, t: 0.06 },
      { r: 136 * spread, tiltX: -0.18, tiltZ: 0.14, count: 1300, t: 0.28 },
      { r: 188 * spread, tiltX: 0.24, tiltZ: -0.16, count: 1500, t: 0.54 },
      { r: 248 * spread, tiltX: -0.3, tiltZ: 0.22, count: 1500, t: 0.8 },
    ];
    for (const rc of ringConfigs) {
      const cosX = Math.cos(rc.tiltX);
      const sinX = Math.sin(rc.tiltX);
      const cosZ = Math.cos(rc.tiltZ);
      const sinZ = Math.sin(rc.tiltZ);
      for (let i = 0; i < rc.count; i++) {
        const a = (i / rc.count) * Math.PI * 2 + (rand() - 0.5) * 0.04;
        const rad = rc.r + (rand() - 0.5) * 13 * spread;
        const lx = Math.cos(a) * rad;
        const ly = Math.sin(a) * rad;
        const lz = (rand() - 0.5) * 6 * spread;
        const y1 = ly * cosX - lz * sinX;
        const z1 = ly * sinX + lz * cosX;
        const x2 = lx * cosZ - y1 * sinZ;
        const y2 = lx * sinZ + y1 * cosZ;
        particles.push({
          x: x2,
          y: y2,
          z: z1,
          t: Math.min(1, rc.t + rand() * 0.14),
          size: i % 14 === 0 ? 1.75 : 0.72 + rand() * 0.8,
          alpha: 0.58 + rand() * 0.4,
        });
      }
    }

    // 2. Blazing 4-point Einstein Cross quadrupled mirage arcs (~3,000)
    for (let lobe = 0; lobe < 4; lobe++) {
      const baseA = (lobe / 4) * Math.PI * 2;
      for (let i = 0; i < 750; i++) {
        const arcOff = (rand() - 0.5) * 0.44;
        const rad = (134 + (rand() - 0.5) * 34) * spread;
        const a = baseA + arcOff;
        particles.push({
          x: Math.cos(a) * rad,
          y: Math.sin(a) * rad,
          z: (rand() - 0.5) * 34 * spread,
          t: 0.06 + Math.abs(arcOff) * 0.6,
          size: 0.95 + rand() * 1.05,
          alpha: (1 - Math.abs(arcOff) * 1.7) * (0.72 + rand() * 0.28),
        });
      }
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.08, defaultDistance: 670 };
  }

  if (rawStyle === 'abyssal') {
    // 1. Deep 4-arm hyperbolic spacetime gravity-well funnel (~6,400)
    for (let i = 0; i < 6400; i++) {
      const arm = i % 4;
      const frac = Math.pow(rand(), 0.72);
      const r = (92 + frac * 250) * spread;
      const spin = (arm / 4) * Math.PI * 2 + (1 - frac) * 5.6 + (rand() - 0.5) * (0.32 + frac * 0.48);
      const funnelDepth = -Math.pow(1 - frac, 2.2) * 190 * spread;
      const scatterY = (rand() - 0.5) * (7 + frac * 22) * spread;

      particles.push({
        x: Math.cos(spin) * r,
        y: funnelDepth + scatterY,
        z: Math.sin(spin) * r,
        t: Math.min(1, 0.36 + frac * 0.64),
        size: frac < 0.14 ? 1.55 : 0.68 + rand() * 0.82,
        alpha: (0.42 + frac * 0.26) * (0.48 + rand() * 0.48),
      });
    }

    // 2. Curved funnel ring contours + eerie dark mist halo (~2,100)
    for (let ring = 0; ring < 7; ring++) {
      const frac = ring / 6;
      const r = (98 + frac * 215) * spread;
      const funnelDepth = -Math.pow(1 - frac, 2.2) * 190 * spread;
      const segs = 120;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        particles.push({
          x: Math.cos(a) * r,
          y: funnelDepth,
          z: Math.sin(a) * r,
          t: 0.42 + frac * 0.5,
          size: 0.78,
          alpha: 0.42,
        });
      }
    }
    for (let i = 0; i < 1260; i++) {
      const a = rand() * Math.PI * 2;
      const r = (105 + rand() * 215) * spread;
      particles.push({
        x: Math.cos(a) * r,
        y: (rand() - 0.5) * 95 * spread + 25 * spread,
        z: Math.sin(a) * r,
        t: 0.75 + rand() * 0.25,
        size: 0.65 + rand() * 0.6,
        alpha: 0.28 + rand() * 0.3,
      });
    }

    return { particles, filaments, centerY: -35, defaultPitch: 0.34, defaultDistance: 700 };
  }

  // Default: 'supermassive' (Gargantua — ultra-dense sheared disk + monumental vertical lensing arches, ~8,800)
  const diskCount = 4800;
  for (let i = 0; i < diskCount; i++) {
    const frac = Math.pow(rand(), 0.68);
    const radius = (62 + frac * 280) * spread;
    const angle = rand() * Math.PI * 2;
    const swirl = frac * 3.4;
    const bandWave = Math.sin(frac * 34) * 0.5 + 0.5;
    particles.push({
      x: Math.cos(angle + swirl) * radius,
      y: (rand() - 0.5) * (2.4 + frac * 4.5) * spread,
      z: Math.sin(angle + swirl) * radius,
      t: Math.min(1, frac * 0.94),
      size: frac < 0.14 ? 1.8 : 0.68 + rand() * 0.9 + bandWave * 0.35,
      alpha: (1 - frac * 0.5) * (0.5 + rand() * 0.46),
    });
  }

  const archCount = 3200;
  for (let i = 0; i < archCount; i++) {
    const frac = Math.pow(rand(), 0.74);
    const archR = (65 + frac * 102) * spread;
    const signY = i % 2 === 0 ? 1 : -1;
    const theta = rand() * Math.PI * 2;
    const phi = rand() * Math.PI * 0.47;
    const rx = Math.cos(phi) * Math.cos(theta) * archR;
    const ry = signY * (Math.sin(phi) * archR * 0.86 + 27 * spread);
    const rz = Math.cos(phi) * Math.sin(theta) * archR * 0.72;
    particles.push({
      x: rx,
      y: ry,
      z: rz,
      t: Math.min(1, 0.04 + frac * 0.38),
      size: frac < 0.2 ? 1.5 : 0.68 + rand() * 0.78,
      alpha: (1 - frac * 0.42) * (0.48 + rand() * 0.44),
    });
  }

  for (let i = 0; i < 760; i++) {
    const a = (i / 760) * Math.PI * 2;
    const r = (63 + (rand() - 0.5) * 3.8) * spread;
    particles.push({
      x: Math.cos(a) * r,
      y: (rand() - 0.5) * 2 * spread,
      z: Math.sin(a) * r,
      t: 0.03,
      size: 1.45,
      alpha: 0.92,
    });
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.22,
    defaultDistance: 670,
  };
}

/**
 * Generates a Galaxy with 7 cosmic styles (~8,600 stardust pixels):
 * spiral, deepfield, nebula, webmap, fireworks, plus legacy ring (Hoag) & barred.
 */
function generateGalaxyGeometry(spread: number, style: GalaxyStyle = 'spiral'): ShapeGeometry {
  const seedMap: Record<string, number> = {
    spiral: 55123,
    deepfield: 55291,
    nebula: 55417,
    webmap: 55579,
    fireworks: 55697,
    ring: 55801,
    barred: 55923,
  };
  const rand = seededRand(seedMap[style] || 55123);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (style === 'deepfield') {
    // Multi-layer deep field: dozens of miniature distant spiral & elliptical galaxies suspended in 3D space
    const clusterCount = 14;
    const centers: Array<{ x: number; y: number; z: number; tiltX: number; tiltZ: number; rad: number; hue: number }> = [];
    for (let c = 0; c < clusterCount; c++) {
      const phi = Math.acos(1 - (2 * (c + 0.5)) / clusterCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * c;
      const dist = (c === 0 ? 0 : 120 + rand() * 190) * spread;
      centers.push({
        x: Math.sin(phi) * Math.cos(theta) * dist,
        y: Math.cos(phi) * dist * 0.72,
        z: Math.sin(phi) * Math.sin(theta) * dist,
        tiltX: (rand() - 0.5) * 1.4,
        tiltZ: (rand() - 0.5) * 1.4,
        rad: (c === 0 ? 115 : 42 + rand() * 58) * spread,
        hue: c / clusterCount,
      });
    }
    const perCluster = Math.floor(6800 / clusterCount);
    for (const ct of centers) {
      const csX = Math.cos(ct.tiltX);
      const snX = Math.sin(ct.tiltX);
      const csZ = Math.cos(ct.tiltZ);
      const snZ = Math.sin(ct.tiltZ);
      for (let i = 0; i < perCluster; i++) {
        const frac = Math.pow(rand(), 1.15);
        const arm = i % 2;
        const a = arm * Math.PI + frac * 3.4 + (rand() - 0.5) * (0.28 + frac * 0.65);
        const r = frac * ct.rad;
        let lx = Math.cos(a) * r;
        let ly = (rand() - 0.5) * (1 - frac * 0.6) * ct.rad * 0.22;
        let lz = Math.sin(a) * r;
        // Tilt mini galaxy
        const y1 = ly * csX - lz * snX;
        const z1 = ly * snX + lz * csX;
        const x2 = lx * csZ - y1 * snZ;
        const y2 = lx * snZ + y1 * csZ;
        particles.push({
          x: ct.x + x2,
          y: ct.y + y2,
          z: ct.z + z1,
          t: (ct.hue + frac * 0.22) % 1,
          size: frac < 0.16 ? 1.75 : 0.65 + rand() * 0.85,
          alpha: (1 - frac * 0.42) * (0.52 + rand() * 0.44),
        });
      }
    }
    // Foreground depth stars
    for (let i = 0; i < 1600; i++) {
      const r = (140 + rand() * 210) * spread;
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r * 0.78,
        z: Math.sin(phi) * Math.sin(theta) * r,
        t: rand(),
        size: 0.6 + rand() * 0.9,
        alpha: 0.28 + rand() * 0.52,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.3, defaultDistance: 720 };
  }

  if (style === 'nebula') {
    // Billowing volumetric ionized gas ribbons & bright star-forming pillars
    const ribbons = 6;
    for (let i = 0; i < 7200; i++) {
      const rib = i % ribbons;
      const s = rand();
      const baseAng = (rib / ribbons) * Math.PI * 2 + s * 2.4;
      const rad = (24 + Math.pow(s, 0.78) * 280) * spread;
      const billow = Math.sin(s * 9.0 + rib * 1.7) * 38 * spread;
      const cloudR = (22 + Math.pow(rand(), 0.7) * 72) * spread;
      const ca = rand() * Math.PI * 2;
      const cb = Math.acos(2 * rand() - 1);
      const x = Math.cos(baseAng) * rad + Math.sin(cb) * Math.cos(ca) * cloudR;
      const y = billow + Math.cos(cb) * cloudR * 0.68;
      const z = Math.sin(baseAng) * rad + Math.sin(cb) * Math.sin(ca) * cloudR;
      const isCoreStar = i % 24 === 0;
      particles.push({
        x,
        y,
        z,
        t: Math.min(1, (rib / ribbons) * 0.65 + s * 0.35),
        size: isCoreStar ? 1.9 : 0.9 + rand() * 1.15,
        alpha: isCoreStar ? 0.95 : 0.32 + rand() * 0.44,
      });
    }
    for (let i = 0; i < 1200; i++) {
      const frac = Math.pow(rand(), 1.5);
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      const r = frac * 90 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r * 0.72,
        z: Math.sin(phi) * Math.sin(theta) * r,
        t: 0.08 + frac * 0.25,
        size: 1.0 + rand() * 0.9,
        alpha: (1 - frac * 0.45) * 0.85,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.28, defaultDistance: 690 };
  }

  if (style === 'webmap') {
    // Interconnected cosmic web map: glowing hub nodes linked by luminous curved filaments
    const hubCount = 26;
    const hubs: number[] = [];
    for (let h = 0; h < hubCount; h++) {
      const phi = Math.acos(1 - (2 * (h + 0.5)) / hubCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * h;
      const r = (h < 3 ? 45 + h * 35 : 155 + rand() * 145) * spread;
      hubs.push(particles.length);
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r * 0.68,
        z: Math.sin(phi) * Math.sin(theta) * r,
        t: (h / hubCount) % 1,
        size: 2.35,
        alpha: 0.98,
      });
    }
    // Build filament strands & halos around hubs
    const edges: Array<[number, number]> = [];
    for (let i = 0; i < hubCount; i++) {
      const pa = particles[hubs[i]];
      for (let j = i + 1; j < hubCount; j++) {
        const pb = particles[hubs[j]];
        const d = Math.hypot(pa.x - pb.x, pa.y - pb.y, pa.z - pb.z);
        if (d < 210 * spread && edges.length < 72) {
          edges.push([hubs[i], hubs[j]]);
          filaments.push({ from: hubs[i], to: hubs[j], alpha: 0.34 });
        }
      }
    }
    for (const [ia, ib] of edges) {
      const pa = particles[ia];
      const pb = particles[ib];
      const samples = 68;
      for (let s = 1; s < samples; s++) {
        const u = s / samples;
        const jitter = Math.sin(u * Math.PI) * 14 * spread;
        particles.push({
          x: pa.x + (pb.x - pa.x) * u + (rand() - 0.5) * jitter,
          y: pa.y + (pb.y - pa.y) * u + (rand() - 0.5) * jitter,
          z: pa.z + (pb.z - pa.z) * u + (rand() - 0.5) * jitter,
          t: (pa.t * (1 - u) + pb.t * u) % 1,
          size: 0.72 + rand() * 0.65,
          alpha: 0.42 + rand() * 0.42,
        });
      }
    }
    // Fill hub halos to reach rich particle density
    while (particles.length < 8200) {
      const hIdx = hubs[Math.floor(rand() * hubs.length)];
      const ph = particles[hIdx];
      const r = Math.pow(rand(), 1.2) * 58 * spread;
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      particles.push({
        x: ph.x + Math.sin(phi) * Math.cos(theta) * r,
        y: ph.y + Math.cos(phi) * r,
        z: ph.z + Math.sin(phi) * Math.sin(theta) * r,
        t: (ph.t + rand() * 0.14) % 1,
        size: 0.65 + rand() * 0.78,
        alpha: 0.36 + rand() * 0.46,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.32, defaultDistance: 710 };
  }

  if (style === 'fireworks') {
    // Radial starburst shells with arcing sparkling trails
    const burstCenters = [
      { x: 0, y: 0, z: 0, rad: 210 * spread, hue: 0.05, rays: 64 },
      { x: -128 * spread, y: -58 * spread, z: 45 * spread, rad: 122 * spread, hue: 0.52, rays: 42 },
      { x: 132 * spread, y: -42 * spread, z: -38 * spread, rad: 118 * spread, hue: 0.82, rays: 40 },
    ];
    for (const bc of burstCenters) {
      for (let rIdx = 0; rIdx < bc.rays; rIdx++) {
        const phi = Math.acos(1 - (2 * (rIdx + 0.5)) / bc.rays);
        const theta = Math.PI * (1 + Math.sqrt(5)) * rIdx;
        const dx = Math.sin(phi) * Math.cos(theta);
        const dy = Math.cos(phi);
        const dz = Math.sin(phi) * Math.sin(theta);
        const rayLen = bc.rad * (0.72 + rand() * 0.34);
        const ptsInRay = 48;
        let prevIdx = -1;
        for (let k = 0; k < ptsInRay; k++) {
          const u = (k + 1) / ptsInRay;
          const droop = u * u * 36 * spread;
          const px = bc.x + dx * rayLen * u + (rand() - 0.5) * 2.5 * spread;
          const py = bc.y + dy * rayLen * u + droop + (rand() - 0.5) * 2.5 * spread;
          const pz = bc.z + dz * rayLen * u + (rand() - 0.5) * 2.5 * spread;
          const isTip = k >= ptsInRay - 2;
          const curIdx = particles.length;
          particles.push({
            x: px,
            y: py,
            z: pz,
            t: (bc.hue + u * 0.32) % 1,
            size: isTip ? 1.95 : 0.65 + u * 0.65,
            alpha: isTip ? 1.0 : (0.28 + u * 0.62) * (0.85 + rand() * 0.15),
          });
          if (k === ptsInRay - 1 && prevIdx >= 0 && rIdx % 2 === 0) {
            filaments.push({ from: prevIdx, to: curIdx, alpha: 0.24 });
          }
          if (k === Math.floor(ptsInRay * 0.65)) prevIdx = curIdx;
        }
      }
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.16, defaultDistance: 710 };
  }

  if (style === 'ring') {
    // Hoag's Object: blazing dense golden core detached inside a wide luminous blue star-forming ring
    for (let i = 0; i < 2400; i++) {
      const frac = Math.pow(rand(), 1.65);
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      const r = frac * 76 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r * 0.72,
        z: Math.sin(phi) * Math.sin(theta) * r,
        t: frac * 0.24,
        size: frac < 0.2 ? 1.8 : 0.8 + rand() * 0.72,
        alpha: (1 - frac * 0.35) * 0.9,
      });
    }
    // Wide crisp detached outer ring (205..288) with luminous H-II star knots
    for (let i = 0; i < 5200; i++) {
      const a = rand() * Math.PI * 2;
      const isKnot = i % 16 === 0;
      const rad = (205 + Math.pow(rand(), 0.92) * 84) * spread;
      const y = (rand() - 0.5) * (isKnot ? 18 : 26) * spread;
      particles.push({
        x: Math.cos(a) * rad,
        y,
        z: Math.sin(a) * rad,
        t: isKnot ? 0.08 : Math.min(1, 0.52 + (rad / (290 * spread)) * 0.44),
        size: isKnot ? 1.8 : 0.72 + rand() * 0.78,
        alpha: isKnot ? 0.95 : 0.48 + rand() * 0.42,
      });
    }
    // Faint bridge halo wisps
    for (let i = 0; i < 1000; i++) {
      const a = rand() * Math.PI * 2;
      const rad = (88 + rand() * 120) * spread;
      particles.push({
        x: Math.cos(a) * rad,
        y: (rand() - 0.5) * 38 * spread,
        z: Math.sin(a) * rad,
        t: 0.38 + rand() * 0.24,
        size: 0.65,
        alpha: 0.14 + rand() * 0.18,
      });
    }
    return {
      particles,
      filaments,
      centerY: 0,
      defaultPitch: 0.52,
      defaultDistance: 690,
    };
  }

  if (style === 'barred') {
    // Iconic Barred Spiral Galaxy: strong elongated central stellar bar launching 2 grand sweeping arms
    for (let i = 0; i < 2600; i++) {
      const along = (rand() - 0.5) * 2;
      const width = (rand() - 0.5) * 2 * (1 - Math.abs(along) * 0.42);
      const bx = along * 118 * spread;
      const bz = width * 26 * spread;
      const by = (rand() - 0.5) * (34 * (1 - Math.abs(along) * 0.65) + 8) * spread;
      particles.push({
        x: bx,
        y: by,
        z: bz,
        t: Math.min(0.32, Math.abs(along) * 0.3),
        size: Math.abs(along) < 0.28 ? 1.65 : 0.8 + rand() * 0.75,
        alpha: (1 - Math.abs(along) * 0.28) * 0.9,
      });
    }
    for (let i = 0; i < 5200; i++) {
      const arm = i & 1;
      const frac = Math.pow(rand(), 0.74);
      const startAng = arm * Math.PI;
      const radius = (106 + frac * 198) * spread;
      const spin = frac * 3.1;
      const a = startAng + spin + (rand() - 0.5) * (0.18 + frac * 0.52);
      const isKnot = i % 15 === 0;
      particles.push({
        x: Math.cos(a) * radius,
        y: (rand() - 0.5) * (18 * (1 - frac * 0.55) + 5) * spread,
        z: Math.sin(a) * radius,
        t: isKnot ? 0.08 : Math.min(1, 0.25 + frac * 0.72),
        size: isKnot ? 1.75 : 0.72 + rand() * 0.82,
        alpha: (1 - frac * 0.42) * (isKnot ? 0.96 : 0.5 + rand() * 0.44),
      });
    }
    for (let i = 0; i < 800; i++) {
      const a = rand() * Math.PI * 2;
      const r = (140 + rand() * 190) * spread;
      particles.push({
        x: Math.cos(a) * r,
        y: (rand() - 0.5) * 130 * spread,
        z: Math.sin(a) * r,
        t: 0.7 + rand() * 0.3,
        size: 0.7,
        alpha: 0.28 + rand() * 0.28,
      });
    }
    return {
      particles,
      filaments,
      centerY: 0,
      defaultPitch: 0.5,
      defaultDistance: 690,
    };
  }

  // 1. Blazing elliptical central bulge & galactic bar (~1,800)
  for (let i = 0; i < 1800; i++) {
    const frac = Math.pow(rand(), 1.35);
    const r = frac * 78 * spread;
    const a = rand() * Math.PI * 2;
    const barStretch = 1.45;
    particles.push({
      x: Math.cos(a) * r * barStretch,
      y: (rand() - 0.5) * 44 * (1 - frac * 0.65) * spread,
      z: Math.sin(a) * r * 0.72,
      t: frac * 0.22,
      size: frac < 0.25 ? 1.75 : 0.8 + rand() * 0.8,
      alpha: (1 - frac * 0.35) * (0.62 + rand() * 0.36),
    });
  }

  // 2. 4 sweeping spiral arms + glowing H-II star-forming knots (~5,600)
  const arms = 4;
  for (let i = 0; i < 5600; i++) {
    const arm = i % arms;
    const frac = Math.pow(rand(), 0.72);
    const radius = (26 + frac * 285) * spread;
    const spin = frac * 4.3;
    const armAngle = (arm / arms) * Math.PI * 2 + spin;
    const isKnot = i % 19 === 0;
    const scatter = (rand() - 0.5) * (isKnot ? 0.14 : 0.34 + frac * 0.68);
    const a = armAngle + scatter;
    const y = (rand() - 0.5) * (frac < 0.2 ? 42 * (1 - frac * 2) : 22 * (1 - frac * 0.55)) * spread;

    particles.push({
      x: Math.cos(a) * radius,
      y,
      z: Math.sin(a) * radius,
      t: Math.min(1, 0.12 + frac * 0.86),
      size: isKnot ? 1.75 : 0.68 + rand() * 0.88,
      alpha: (1 - frac * 0.45) * (isKnot ? 0.94 : 0.48 + rand() * 0.48),
    });
  }

  // 3. Outer globular star clusters & faint galactic halo (~1,200)
  for (let i = 0; i < 1200; i++) {
    const a = rand() * Math.PI * 2;
    const r = (140 + rand() * 190) * spread;
    const y = (rand() - 0.5) * 145 * spread;
    particles.push({
      x: Math.cos(a) * r,
      y,
      z: Math.sin(a) * r,
      t: 0.65 + rand() * 0.35,
      size: 0.65 + rand() * 0.65,
      alpha: 0.25 + rand() * 0.35,
    });
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.5,
    defaultDistance: 690,
  };
}

/**
 * Generates a Planet with 8 distinct cosmic styles (~8,600 pixels): ringed (saturn), gas (jupiter), rocky, ice, volcanic, ocean, dyson, binary.
 */
function generatePlanetGeometry(spread: number, style: PlanetStyle = 'saturn'): ShapeGeometry {
  const normStyle = style === 'saturn' ? 'ringed' : style === 'jupiter' ? 'gas' : style;
  const seedMap: Record<string, number> = {
    gas: 12491,
    binary: 12613,
    dyson: 12799,
    rocky: 12821,
    ice: 12917,
    volcanic: 13007,
    ocean: 13121,
    ringed: 12377,
  };
  const rand = seededRand(seedMap[normStyle] || 12377);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (normStyle === 'rocky') {
    // Cratered terrestrial world with rugged highland reliefs, impact crater rims & rocky asteroid moonlet ring
    const sphereCount = 6600;
    const r = 148 * spread;
    const craters = [
      { phi: 1.1, theta: 0.9, rad: 0.34 },
      { phi: 1.9, theta: 2.8, rad: 0.28 },
      { phi: 0.85, theta: 4.5, rad: 0.24 },
      { phi: 2.15, theta: 5.2, rad: 0.3 },
    ];
    for (let i = 0; i < sphereCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / sphereCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const lon = theta % (Math.PI * 2);
      let elev = Math.sin(phi * 7 + Math.cos(lon * 5)) * 3.8 + Math.cos(phi * 13 - lon * 9) * 2.2;
      let isRim = false;
      for (const c of craters) {
        const dAng = Math.hypot(phi - c.phi, Math.atan2(Math.sin(lon - c.theta), Math.cos(lon - c.theta)));
        if (dAng < c.rad) {
          const cf = dAng / c.rad;
          if (cf > 0.78) {
            elev += 6.5;
            isRim = true;
          } else {
            elev -= (1 - cf * cf) * 7.5;
          }
        }
      }
      const pr = r + elev * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * pr,
        y: Math.cos(phi) * pr,
        z: Math.sin(phi) * Math.sin(theta) * pr,
        t: isRim ? 0.14 : Math.min(1, Math.max(0.2, 0.45 + elev * 0.032)),
        size: isRim ? 1.55 : 0.8 + rand() * 0.65,
        alpha: isRim ? 0.95 : 0.52 + rand() * 0.4,
      });
    }
    // Sparse rocky debris / moonlet orbit
    for (let i = 0; i < 1800; i++) {
      const rad = (196 + rand() * 58) * spread;
      const a = rand() * Math.PI * 2;
      const inc = Math.sin(a) * rad * 0.14;
      particles.push({
        x: Math.cos(a) * rad,
        y: inc + (rand() - 0.5) * 14 * spread,
        z: Math.sin(a) * rad,
        t: 0.35 + rand() * 0.45,
        size: i % 22 === 0 ? 1.75 : 0.72 + rand() * 0.6,
        alpha: i % 22 === 0 ? 0.92 : 0.34 + rand() * 0.32,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.22, defaultDistance: 650 };
  }

  if (normStyle === 'ice') {
    // Frozen Europa-style world with crystalline glacier crust, glowing cyan cryovolcanic rift fractures & frost halo
    const sphereCount = 6400;
    const r = 148 * spread;
    for (let i = 0; i < sphereCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / sphereCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const lat = Math.cos(phi);
      const lon = theta % (Math.PI * 2);
      const line1 = Math.abs(Math.sin(phi * 5.2 + lon * 3.1));
      const line2 = Math.abs(Math.cos(phi * 7.8 - lon * 4.4));
      const isRift = line1 < 0.08 || line2 < 0.07;
      const pr = r + (isRift ? -2.2 : 1.5 + Math.sin(phi * 14) * 1.4) * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * pr,
        y: lat * pr,
        z: Math.sin(phi) * Math.sin(theta) * pr,
        t: isRift ? 0.04 : 0.32 + Math.abs(lat) * 0.35,
        size: isRift ? 1.65 : 0.8 + rand() * 0.6,
        alpha: isRift ? 0.98 : 0.5 + rand() * 0.38,
      });
    }
    // Glistening diamond ice-crystal ring & cryovolcanic plumes
    for (let i = 0; i < 2000; i++) {
      const isPlume = i < 400;
      if (isPlume) {
        const ang = (i % 3) * 2.1 + 0.4;
        const pFrac = rand();
        const pr = (150 + pFrac * 56) * spread;
        const j = (rand() - 0.5) * 0.16 * (0.4 + pFrac);
        particles.push({
          x: Math.cos(ang + j) * pr,
          y: (rand() - 0.5) * 26 * pFrac * spread,
          z: Math.sin(ang + j) * pr,
          t: 0.08,
          size: 1.2 + rand() * 0.6,
          alpha: (1 - pFrac * 0.5) * 0.88,
        });
      } else {
        const rad = (182 + rand() * 64) * spread;
        const a = rand() * Math.PI * 2;
        particles.push({
          x: Math.cos(a) * rad,
          y: (rand() - 0.5) * 12 * spread + Math.cos(a) * rad * 0.18,
          z: Math.sin(a) * rad,
          t: 0.2 + rand() * 0.3,
          size: rand() < 0.15 ? 1.55 : 0.72 + rand() * 0.55,
          alpha: 0.38 + rand() * 0.42,
        });
      }
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.24, defaultDistance: 650 };
  }

  if (normStyle === 'volcanic') {
    // Io-inspired volcanic crust sliced by incandescent molten lava fissures & eruptive ember halo
    const sphereCount = 6200;
    const r = 148 * spread;
    for (let i = 0; i < sphereCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / sphereCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const lon = theta % (Math.PI * 2);
      const crackA = Math.abs(Math.sin(phi * 4.5 + Math.sin(lon * 3.0) * 1.4));
      const crackB = Math.abs(Math.cos(lon * 5.2 - Math.cos(phi * 6.0) * 1.2));
      const isLava = crackA < 0.14 || crackB < 0.11;
      const pr = r + (isLava ? 2.5 : -1.2 + (rand() - 0.5) * 2.4) * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * pr,
        y: Math.cos(phi) * pr,
        z: Math.sin(phi) * Math.sin(theta) * pr,
        t: isLava ? 0.94 - rand() * 0.14 : 0.55 + rand() * 0.25,
        size: isLava ? 1.72 : 0.75 + rand() * 0.55,
        alpha: isLava ? 0.98 : 0.38 + rand() * 0.28,
      });
    }
    // Erupting magma plumes & glowing ember aura
    for (let i = 0; i < 2200; i++) {
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      const dist = (154 + Math.pow(rand(), 1.6) * 86) * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * dist,
        y: Math.cos(phi) * dist,
        z: Math.sin(phi) * Math.sin(theta) * dist,
        t: 0.78 + rand() * 0.22,
        size: 0.9 + rand() * 0.85,
        alpha: 0.45 + rand() * 0.45,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.2, defaultDistance: 650 };
  }

  if (normStyle === 'ocean') {
    // Deep oceanic exoplanet with archipelagos, polar ice caps & swirling atmospheric cyclone cloud bands
    const sphereCount = 5600;
    const r = 148 * spread;
    for (let i = 0; i < sphereCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / sphereCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const lat = Math.cos(phi);
      const lon = theta % (Math.PI * 2);
      const islandNoise = Math.sin(phi * 5 + lon * 4) * Math.cos(phi * 7 - lon * 3);
      const isIceCap = Math.abs(lat) > 0.84;
      const isIsland = !isIceCap && islandNoise > 0.48;
      const pr = r + (isIsland ? 3.2 : 0) * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * pr,
        y: lat * pr,
        z: Math.sin(phi) * Math.sin(theta) * pr,
        t: isIceCap ? 0.04 : isIsland ? 0.18 : 0.36 + (lat + 1) * 0.14,
        size: isIceCap || isIsland ? 1.4 : 0.82 + rand() * 0.55,
        alpha: isIceCap ? 0.94 : 0.56 + rand() * 0.36,
      });
    }
    // Outer translucent swirling cloud shell + ocean moon
    for (let i = 0; i < 2400; i++) {
      const phi = Math.acos(2 * rand() - 1);
      const lon = rand() * Math.PI * 2;
      const swirl = Math.sin(phi * 6 + lon * 2.5);
      if (swirl < -0.15) continue;
      const cr = 158 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(lon) * cr,
        y: Math.cos(phi) * cr,
        z: Math.sin(phi) * Math.sin(lon) * cr,
        t: 0.08 + swirl * 0.12,
        size: 0.88 + rand() * 0.5,
        alpha: 0.44 + swirl * 0.35,
      });
    }
    for (let i = 0; i < 260; i++) {
      const phi = Math.acos(2 * rand() - 1);
      const th = rand() * Math.PI * 2;
      const mr = Math.cbrt(rand()) * 16 * spread;
      particles.push({
        x: 226 * spread + Math.sin(phi) * Math.cos(th) * mr,
        y: 26 * spread + Math.cos(phi) * mr,
        z: 42 * spread + Math.sin(phi) * Math.sin(th) * mr,
        t: 0.14,
        size: 1.05,
        alpha: 0.86,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.22, defaultDistance: 650 };
  }

  if (normStyle === 'gas') {
    // Massive turbulent Jovian giant with dramatic swirling Great Red Spot, glowing polar auroras & faint gossamer ring
    const sphereCount = 6400;
    const r = 152 * spread;
    for (let i = 0; i < sphereCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / sphereCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const lat = Math.cos(phi);
      const lon = theta % (Math.PI * 2);
      const dLat = lat + 0.28;
      const dLon = lon - 1.4;
      const spotDist = Math.sqrt((dLat * dLat) / (0.14 * 0.14) + (dLon * dLon) / (0.42 * 0.42));
      const inSpot = spotDist < 1;
      const swirl = inSpot ? Math.sin(spotDist * 11) * 4.5 : Math.sin(lat * 22 + Math.sin(lon * 3) * 0.45) * 2.8;
      const isAurora = Math.abs(lat) > 0.87 && Math.abs(Math.sin(lon * 4)) > 0.22;
      const pr = r + swirl * spread + (rand() - 0.5) * 1.8 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * pr,
        y: lat * pr * 0.93, // Authentic oblate gas giant flattening
        z: Math.sin(phi) * Math.sin(theta) * pr,
        t: isAurora ? 0.06 : inSpot ? 0.84 + spotDist * 0.12 : Math.min(1, Math.max(0.12, (lat + 1) * 0.42 + (swirl > 0 ? 0.1 : -0.06))),
        size: isAurora ? 1.55 : inSpot ? 1.42 : 0.82 + rand() * 0.68,
        alpha: isAurora ? 0.96 : inSpot ? 0.94 : 0.52 + rand() * 0.42,
      });
    }
    // Ultra-delicate gossamer ring
    for (let s = 0; s < 1400; s++) {
      const rad = (192 + rand() * 52) * spread;
      const a = rand() * Math.PI * 2;
      particles.push({
        x: Math.cos(a) * rad,
        y: (rand() - 0.5) * 2 * spread + Math.sin(a) * rad * 0.08,
        z: Math.sin(a) * rad,
        t: 0.4 + rand() * 0.2,
        size: 0.68,
        alpha: 0.22 + rand() * 0.2,
      });
    }
    // 4 Galilean moons on outer ring
    for (let m = 0; m < 4; m++) {
      const ang = m * 1.6 + 0.4;
      const mRad = (232 + m * 24) * spread;
      const mx = Math.cos(ang) * mRad;
      const mz = Math.sin(ang) * mRad;
      for (let i = 0; i < 180; i++) {
        const phi = Math.acos(2 * rand() - 1);
        const theta = rand() * Math.PI * 2;
        const rr = Math.cbrt(rand()) * 11 * spread;
        particles.push({
          x: mx + Math.sin(phi) * Math.cos(theta) * rr,
          y: Math.cos(phi) * rr,
          z: mz + Math.sin(phi) * Math.sin(theta) * rr,
          t: m % 2 === 0 ? 0.12 : 0.72,
          size: 1.05,
          alpha: 0.9,
        });
      }
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.18, defaultDistance: 650 };
  }

  if (normStyle === 'binary') {
    // Dramatic twin exoplanets orbiting a shared barycenter connected by a glowing tidal plasma stream
    const worlds = [
      { cx: -112 * spread, cy: 14 * spread, cz: -18 * spread, rad: 82 * spread, tBase: 0.14, count: 2900 },
      { cx: 118 * spread, cy: -16 * spread, cz: 18 * spread, rad: 64 * spread, tBase: 0.68, count: 2300 },
    ];
    for (const w of worlds) {
      for (let i = 0; i < w.count; i++) {
        const phi = Math.acos(1 - (2 * (i + 0.5)) / w.count);
        const theta = Math.PI * (1 + Math.sqrt(5)) * i;
        const lat = Math.cos(phi);
        const band = Math.sin(phi * 14) * 1.8 * spread;
        const pr = w.rad + band + (rand() - 0.5) * 1.6 * spread;
        particles.push({
          x: w.cx + Math.sin(phi) * Math.cos(theta) * pr,
          y: w.cy + lat * pr,
          z: w.cz + Math.sin(phi) * Math.sin(theta) * pr,
          t: Math.min(1, Math.max(0.05, w.tBase + lat * 0.18)),
          size: 0.8 + rand() * 0.65,
          alpha: 0.58 + rand() * 0.36,
        });
      }
    }
    // Glowing tidal plasma arc bridging the twin worlds
    for (let i = 0; i < 1200; i++) {
      const f = rand();
      const arcY = Math.sin(f * Math.PI) * 32 * spread;
      const spreadR = (4 + Math.sin(f * Math.PI) * 18) * spread;
      const a = rand() * Math.PI * 2;
      particles.push({
        x: (-112 + f * 230) * spread,
        y: (14 - f * 30) * spread + arcY + Math.cos(a) * spreadR,
        z: (-18 + f * 36) * spread + Math.sin(a) * spreadR,
        t: 0.08 + f * 0.8,
        size: 0.95 + rand() * 0.6,
        alpha: 0.72,
      });
    }
    // Shared circumbinary dust ring framing both worlds
    for (let i = 0; i < 2000; i++) {
      const rad = (228 + rand() * 68) * spread;
      const a = rand() * Math.PI * 2;
      particles.push({
        x: Math.cos(a) * rad,
        y: (rand() - 0.5) * 6 * spread + Math.sin(a) * rad * 0.22,
        z: Math.sin(a) * rad,
        t: 0.32 + rand() * 0.45,
        size: 0.72 + rand() * 0.5,
        alpha: 0.38 + rand() * 0.35,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.26, defaultDistance: 680 };
  }

  if (normStyle === 'dyson') {
    // Sci-fi Dyson megastructure: glowing star/planet core encased by 3 angled interlocking metallic orbital arcs + energy grid
    const coreR = 96 * spread;
    for (let i = 0; i < 2600; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / 2600);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      const pr = coreR + (rand() - 0.5) * 3 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * pr,
        y: Math.cos(phi) * pr,
        z: Math.sin(phi) * Math.sin(theta) * pr,
        t: Math.min(0.28, (Math.cos(phi) + 1) * 0.14),
        size: 1.0 + rand() * 0.55,
        alpha: 0.72 + rand() * 0.24,
      });
    }
    // 3 huge angled Dyson orbital ring bands with structural rib filaments
    const ringTilts = [
      { rx: 0.28, rz: 0.0, r: 168 * spread, t: 0.36 },
      { rx: -0.68, rz: 0.85, r: 196 * spread, t: 0.62 },
      { rx: 0.92, rz: -0.55, r: 222 * spread, t: 0.86 },
    ];
    for (const ring of ringTilts) {
      const cx = Math.cos(ring.rx), sx = Math.sin(ring.rx);
      const cz = Math.cos(ring.rz), sz = Math.sin(ring.rz);
      const steps = 320;
      const bands = 5;
      for (let b = 0; b < bands; b++) {
        const yOff = ((b - 2) * 7) * spread;
        const ringStart = particles.length;
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * Math.PI * 2;
          // Crisp segmented panel gaps for authentic megastructure silhouette
          if (k % 40 > 33) continue;
          const lx = Math.cos(a) * ring.r;
          const lz = Math.sin(a) * ring.r;
          const y1 = yOff * cx - lz * sx;
          const z1 = yOff * sx + lz * cx;
          const x2 = lx * cz - y1 * sz;
          const y2 = lx * sz + y1 * cz;
          const idx = particles.length;
          particles.push({
            x: x2,
            y: y2,
            z: z1,
            t: ring.t,
            size: k % 8 === 0 ? 1.45 : 0.92,
            alpha: 0.88,
          });
          if (idx > ringStart && k % 4 === 0 && (k - 4) % 40 <= 33) {
            filaments.push({ from: idx - 1, to: idx, alpha: 0.28 });
          }
        }
      }
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.24, defaultDistance: 670 };
  }

  // 1. High-resolution banded sphere + Great Storm oval (~4,400)
  const sphereCount = 4400;
  const r = 134 * spread;
  for (let i = 0; i < sphereCount; i++) {
    const phi = Math.acos(1 - (2 * (i + 0.5)) / sphereCount);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    const latNorm = Math.cos(phi); // -1..1
    const band = Math.sin(phi * 18) * 2.4;
    const isAurora = Math.abs(latNorm) > 0.88;
    const isStorm = Math.abs(latNorm + 0.25) < 0.14 && Math.abs(((theta % (Math.PI * 2)) - 1.2)) < 0.38;
    const jitter = (rand() - 0.5) * 2.6 * spread;
    const pr = r + jitter + band;
    particles.push({
      x: Math.sin(phi) * Math.cos(theta) * pr,
      y: latNorm * pr,
      z: Math.sin(phi) * Math.sin(theta) * pr,
      t: isAurora ? 0.08 : isStorm ? 0.18 : Math.min(1, Math.max(0, (latNorm + 1) * 0.5 + band * 0.015)),
      size: isAurora || isStorm ? 1.45 : 0.78 + rand() * 0.75,
      alpha: isAurora ? 0.92 : isStorm ? 0.88 : 0.48 + rand() * 0.46,
    });
  }

  // 2. Crisp tilted planetary ring system with dark Cassini Division gap (~3,800)
  const tilt = 0.36;
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);
  // Inner C/B rings (168..210) and Outer A/F rings (224..266) leaving sharp dark Cassini gap (210..224)
  const ringZones = [
    { minR: 168, maxR: 209, count: 2200, tStart: 0.2, tSpan: 0.35 },
    { minR: 224, maxR: 266, count: 1600, tStart: 0.62, tSpan: 0.35 },
  ];
  for (const rz of ringZones) {
    for (let s = 0; s < rz.count; s++) {
      const f = rand();
      const rad = (rz.minR + f * (rz.maxR - rz.minR)) * spread;
      const a = rand() * Math.PI * 2;
      const lx = Math.cos(a) * rad;
      const lz = Math.sin(a) * rad;
      const ly = (rand() - 0.5) * 1.8 * spread;
      particles.push({
        x: lx,
        y: ly * cosT + lz * sinT,
        z: lz * cosT - ly * sinT,
        t: rz.tStart + f * rz.tSpan,
        size: 0.68 + rand() * 0.65,
        alpha: 0.45 + rand() * 0.45,
      });
    }
  }

  // 3. Two orbiting shepherd moons (~400)
  for (const moon of [
    { angle: 0.8, rad: 217 * spread, mR: 9 * spread, t: 0.1 },
    { angle: 3.9, rad: 284 * spread, mR: 12 * spread, t: 0.85 },
  ]) {
    const mx = Math.cos(moon.angle) * moon.rad;
    const mz0 = Math.sin(moon.angle) * moon.rad;
    const my = mz0 * sinT;
    const mz = mz0 * cosT;
    for (let i = 0; i < 200; i++) {
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      const rr = Math.cbrt(rand()) * moon.mR;
      particles.push({
        x: mx + Math.sin(phi) * Math.cos(theta) * rr,
        y: my + Math.cos(phi) * rr,
        z: mz + Math.sin(phi) * Math.sin(theta) * rr,
        t: moon.t,
        size: 1.05,
        alpha: 0.88,
      });
    }
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.22,
    defaultDistance: 660,
  };
}

/**
 * Generates ultra-dense orbital & timeline structures (~7,600 pixels).
 */
function generateAmbientGeometry(
  mode: 'clusters' | 'timeline',
  spread: number,
  constellationStyle: ConstellationStyle = 'clusters'
): ShapeGeometry {
  const rand = seededRand(
    mode === 'timeline'
      ? 70041
      : constellationStyle === 'nebula'
        ? 30113
        : constellationStyle === 'zodiac'
          ? 30227
          : 30011
  );
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (mode === 'timeline') {
    const spineLen = 500 * spread;
    // Dual braided temporal ribbons + milestone ring bursts
    for (let i = 0; i < 5200; i++) {
      const frac = i / 5200;
      const x = (frac - 0.5) * spineLen;
      const strand = i % 2 === 0 ? 0 : Math.PI;
      const angle = frac * Math.PI * 8 + strand + (rand() - 0.5) * 0.45;
      const r = (20 + Math.sin(frac * Math.PI) * 82) * spread * (0.72 + rand() * 0.35);
      particles.push({
        x,
        y: Math.sin(angle) * r,
        z: Math.cos(angle) * r,
        t: frac,
        size: i % 10 === 0 ? 1.45 : 0.7 + rand() * 0.5,
        alpha: 0.4 + rand() * 0.46,
      });
      if (i > 0 && i % 12 === 0) {
        filaments.push({ from: i - 2, to: i, alpha: 0.16 });
      }
    }
    for (let m = 0; m < 7; m++) {
      const mf = m / 6;
      const mx = (mf - 0.5) * spineLen * 0.88;
      const mr = (34 + Math.sin(mf * Math.PI) * 58) * spread;
      for (let s = 0; s < 320; s++) {
        const a = (s / 320) * Math.PI * 2;
        particles.push({
          x: mx + (rand() - 0.5) * 4 * spread,
          y: Math.sin(a) * mr,
          z: Math.cos(a) * mr,
          t: mf,
          size: 0.9,
          alpha: 0.65,
        });
      }
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.2, defaultDistance: 680 };
  }

  if (constellationStyle === 'nebula') {
    // Sweeping filamentary nebula ribbons with bright star-forming knots
    const ribbons = 5;
    for (let rb = 0; rb < ribbons; rb++) {
      const baseAngle = (rb / ribbons) * Math.PI * 2;
      const tilt = (rb % 2 === 0 ? 1 : -1) * (0.28 + rb * 0.08);
      const count = 980;
      let prev = -1;
      for (let i = 0; i < count; i++) {
        const f = i / (count - 1);
        const s = (f - 0.5) * 2;
        const arc = baseAngle + s * 1.35 + Math.sin(f * Math.PI * 2.5 + rb) * 0.25;
        const rad = (70 + Math.pow(f, 0.85) * 235 + Math.sin(f * 9 + rb) * 18) * spread;
        const y = (Math.sin(f * Math.PI * 2 + rb * 1.3) * 86 + (rand() - 0.5) * 34) * spread * Math.cos(tilt);
        const idx = particles.length;
        particles.push({
          x: Math.cos(arc) * rad + (rand() - 0.5) * 22 * spread,
          y,
          z: Math.sin(arc) * rad + (rand() - 0.5) * 22 * spread,
          t: (rb / ribbons + f * 0.45) % 1,
          size: i % 14 === 0 ? 1.65 : 0.72 + rand() * 0.68,
          alpha: 0.34 + Math.sin(f * Math.PI) * 0.5,
        });
        if (prev >= 0 && i % 8 === 0) {
          filaments.push({ from: prev, to: idx, alpha: 0.16 });
        }
        if (i % 8 === 0) prev = idx;
      }
    }
    // Star-forming knots scattered along the nebula veil
    for (let k = 0; k < 12; k++) {
      const ka = (k / 12) * Math.PI * 2;
      const kr = (105 + (k % 3) * 62) * spread;
      const kx = Math.cos(ka) * kr;
      const ky = Math.sin(k * 1.7) * 78 * spread;
      const kz = Math.sin(ka) * kr;
      for (let p = 0; p < 180; p++) {
        const phi = Math.acos(2 * rand() - 1);
        const th = rand() * Math.PI * 2;
        const rr = Math.pow(rand(), 1.45) * 38 * spread;
        particles.push({
          x: kx + Math.sin(phi) * Math.cos(th) * rr,
          y: ky + Math.cos(phi) * rr,
          z: kz + Math.sin(phi) * Math.sin(th) * rr,
          t: (k / 12 + rr / (90 * spread)) % 1,
          size: p < 6 ? 1.9 : 0.72 + rand() * 0.6,
          alpha: p < 6 ? 0.92 : 0.42 + rand() * 0.42,
        });
      }
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.24, defaultDistance: 680 };
  }

  if (constellationStyle === 'zodiac') {
    // 8 distinct connected constellation star-cluster polygons floating on an orbital shell
    const groupCount = 8;
    const anchorIndices: number[][] = [];
    for (let g = 0; g < groupCount; g++) {
      const ga = (g / groupCount) * Math.PI * 2;
      const gr = (188 + (g % 2) * 36) * spread;
      const gy = Math.sin(g * 1.45) * 92 * spread;
      const gx = Math.cos(ga) * gr;
      const gz = Math.sin(ga) * gr;
      const starsInConstellation = 7;
      const localAnchors: number[] = [];
      for (let s = 0; s < starsInConstellation; s++) {
        const sa = ga + (s / starsInConstellation) * Math.PI * 1.85;
        const sr = (36 + rand() * 48) * spread;
        const sx = gx + Math.cos(sa) * sr;
        const sy = gy + (rand() - 0.5) * 76 * spread;
        const sz = gz + Math.sin(sa) * sr;
        const idx = particles.length;
        localAnchors.push(idx);
        particles.push({
          x: sx,
          y: sy,
          z: sz,
          t: g / groupCount,
          size: 2.15,
          alpha: 0.96,
        });
        // Crisp luminous halo stardust around each star anchor
        for (let h = 0; h < 24; h++) {
          const hp = Math.acos(2 * rand() - 1);
          const ht = rand() * Math.PI * 2;
          const hr = (3 + Math.pow(rand(), 1.3) * 20) * spread;
          particles.push({
            x: sx + Math.sin(hp) * Math.cos(ht) * hr,
            y: sy + Math.cos(hp) * hr,
            z: sz + Math.sin(hp) * Math.sin(ht) * hr,
            t: (g / groupCount + 0.08) % 1,
            size: 0.65 + rand() * 0.5,
            alpha: 0.48 + rand() * 0.34,
          });
        }
      }
      // Connect polygon edges + inner starlight dotted bridge
      for (let s = 0; s < localAnchors.length - 1; s++) {
        const aIdx = localAnchors[s];
        const bIdx = localAnchors[s + 1];
        filaments.push({ from: aIdx, to: bIdx, alpha: 0.48 });
        const pa = particles[aIdx];
        const pb = particles[bIdx];
        for (let d = 1; d < 16; d++) {
          const df = d / 16;
          particles.push({
            x: pa.x + (pb.x - pa.x) * df,
            y: pa.y + (pb.y - pa.y) * df,
            z: pa.z + (pb.z - pa.z) * df,
            t: g / groupCount,
            size: 0.65,
            alpha: 0.52,
          });
        }
      }
      if (localAnchors.length > 2) {
        filaments.push({ from: localAnchors[localAnchors.length - 1], to: localAnchors[1], alpha: 0.34 });
      }
      anchorIndices.push(localAnchors);
    }
    // Bridge adjacent constellations faintly around the zodiac belt
    for (let g = 0; g < anchorIndices.length; g++) {
      const cur = anchorIndices[g];
      const next = anchorIndices[(g + 1) % anchorIndices.length];
      filaments.push({ from: cur[cur.length - 1], to: next[0], alpha: 0.18 });
    }
    // Outer ecliptic zodiac ring & soft background depth dust
    for (let i = 0; i < 3200; i++) {
      const a = rand() * Math.PI * 2;
      const onBelt = i < 1600;
      const rad = (onBelt ? 204 + (rand() - 0.5) * 34 : 78 + rand() * 230) * spread;
      const y = (onBelt ? (rand() - 0.5) * 18 : (rand() - 0.5) * 195) * spread;
      particles.push({
        x: Math.cos(a) * rad,
        y,
        z: Math.sin(a) * rad,
        t: rand(),
        size: 0.62 + rand() * 0.68,
        alpha: onBelt ? 0.42 + rand() * 0.34 : 0.28 + rand() * 0.34,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.24, defaultDistance: 690 };
  }

  // Dense multi-ring clusters constellation cosmos (~7,600)
  for (let i = 0; i < 7600; i++) {
    const a = rand() * Math.PI * 2;
    const rad = (85 + rand() * 245) * spread;
    const band = i % 3 === 0 ? (rand() - 0.5) * 28 : (rand() - 0.5) * 220;
    particles.push({
      x: Math.cos(a) * rad,
      y: band * spread,
      z: Math.sin(a) * rad,
      t: rand(),
      size: 0.68 + rand() * 0.78,
      alpha: 0.32 + rand() * 0.42,
    });
  }
  return { particles, filaments, centerY: 0, defaultPitch: 0.26, defaultDistance: 680 };
}

/**
 * Generates an ultra-crisp 3D celestial Armillary Sphere with tilted ecliptic zodiac band,
 * dense latitude/meridian wireframe arcs, and luminous astronomical core (~8,400 pixels).
 */
function generateSphereGeometry(spread: number, style: CrystalStyle = 'armillary'): ShapeGeometry {
  const rand = seededRand(style === 'octa' ? 88317 : style === 'geodesic' ? 88423 : 88211);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];
  const R = 218 * spread;

  if (style === 'octa') {
    // Prismatic dual-octahedron crystal shell with glowing facet edges & core stardust
    const drawOcta = (scale: number, rotY: number, rotX: number, tBias: number, steps: number, emitFil: boolean) => {
      const r = R * scale;
      const raw: Array<[number, number, number]> = [
        [r, 0, 0], [-r, 0, 0], [0, r * 1.18, 0], [0, -r * 1.18, 0], [0, 0, r], [0, 0, -r],
      ];
      const cy = Math.cos(rotY), sy = Math.sin(rotY);
      const cx = Math.cos(rotX), sx = Math.sin(rotX);
      const verts = raw.map(([vx, vy, vz]) => {
        const x1 = vx * cy - vz * sy;
        const z1 = vx * sy + vz * cy;
        return { x: x1, y: vy * cx - z1 * sx, z: vy * sx + z1 * cx };
      });
      const edges: Array<[number, number]> = [
        [0, 2], [0, 3], [0, 4], [0, 5],
        [1, 2], [1, 3], [1, 4], [1, 5],
        [2, 4], [4, 3], [3, 5], [5, 2],
      ];
      const vIdx = verts.map((v) => {
        const idx = particles.length;
        particles.push({ x: v.x, y: v.y, z: v.z, t: tBias, size: 2.2, alpha: 0.96 });
        return idx;
      });
      for (const [ia, ib] of edges) {
        const a = verts[ia];
        const b = verts[ib];
        if (emitFil) filaments.push({ from: vIdx[ia], to: vIdx[ib], alpha: 0.44 });
        for (let s = 1; s < steps; s++) {
          const f = s / steps;
          particles.push({
            x: a.x + (b.x - a.x) * f,
            y: a.y + (b.y - a.y) * f,
            z: a.z + (b.z - a.z) * f,
            t: (tBias + f * 0.25) % 1,
            size: s % 8 === 0 ? 1.45 : 0.88,
            alpha: 0.78,
          });
        }
      }
      // Facet interior crystalline stardust
      const faces: Array<[number, number, number]> = [
        [0, 2, 4], [0, 4, 3], [0, 3, 5], [0, 5, 2],
        [1, 4, 2], [1, 3, 4], [1, 5, 3], [1, 2, 5],
      ];
      for (const [fa, fb, fc] of faces) {
        const pa = verts[fa], pb = verts[fb], pc = verts[fc];
        for (let d = 0; d < 260; d++) {
          let u = rand(), v = rand();
          if (u + v > 1) { u = 1 - u; v = 1 - v; }
          const w = 1 - u - v;
          particles.push({
            x: pa.x * w + pb.x * u + pc.x * v,
            y: pa.y * w + pb.y * u + pc.y * v,
            z: pa.z * w + pb.z * u + pc.z * v,
            t: (tBias + (u + v) * 0.35) % 1,
            size: 0.65 + rand() * 0.6,
            alpha: 0.36 + rand() * 0.42,
          });
        }
      }
    };
    drawOcta(0.95, 0.25, 0.12, 0.12, 48, true);
    drawOcta(0.62, Math.PI * 0.25 + 0.25, -0.35, 0.62, 32, true);
    for (let i = 0; i < 1200; i++) {
      const a = rand() * Math.PI * 2;
      const rr = (165 + (rand() - 0.5) * 44) * spread;
      particles.push({
        x: Math.cos(a) * rr,
        y: (rand() - 0.5) * 26 * spread,
        z: Math.sin(a) * rr,
        t: rand(),
        size: 0.72 + rand() * 0.62,
        alpha: 0.45 + rand() * 0.35,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.24, defaultDistance: 650 };
  }

  if (style === 'geodesic') {
    // Geodesic icosahedral wireframe dome built purely from particles & filaments
    const phiG = (1 + Math.sqrt(5)) / 2;
    const baseV: Array<[number, number, number]> = [
      [-1, phiG, 0], [1, phiG, 0], [-1, -phiG, 0], [1, -phiG, 0],
      [0, -1, phiG], [0, 1, phiG], [0, -1, -phiG], [0, 1, -phiG],
      [phiG, 0, -1], [phiG, 0, 1], [-phiG, 0, -1], [-phiG, 0, 1],
    ];
    const normR = (v: [number, number, number], rad: number) => {
      const m = Math.hypot(v[0], v[1], v[2]) || 1;
      return { x: (v[0] / m) * rad, y: (v[1] / m) * rad, z: (v[2] / m) * rad };
    };
    const nodes = baseV.map((v) => normR(v, R * 0.96));
    const nodeIdx = nodes.map((p, i) => {
      const idx = particles.length;
      particles.push({ x: p.x, y: p.y, z: p.z, t: i / nodes.length, size: 2.0, alpha: 0.94 });
      return idx;
    });
    const edgeSet = new Set<string>();
    const faces: Array<[number, number, number]> = [];
    for (let i = 0; i < baseV.length; i++) {
      for (let j = i + 1; j < baseV.length; j++) {
        const d = Math.hypot(baseV[i][0] - baseV[j][0], baseV[i][1] - baseV[j][1], baseV[i][2] - baseV[j][2]);
        if (d < 2.15) {
          edgeSet.add(`${i}:${j}`);
          filaments.push({ from: nodeIdx[i], to: nodeIdx[j], alpha: 0.34 });
        }
      }
    }
    for (let i = 0; i < baseV.length; i++) {
      for (let j = i + 1; j < baseV.length; j++) {
        if (!edgeSet.has(`${i}:${j}`)) continue;
        for (let k = j + 1; k < baseV.length; k++) {
          if (edgeSet.has(`${i}:${k}`) && edgeSet.has(`${j}:${k}`)) {
            faces.push([i, j, k]);
          }
        }
      }
    }
    // Subdivide every triangular face onto the geodesic sphere surface
    const div = 4;
    for (const [ia, ib, ic] of faces) {
      const pa = baseV[ia], pb = baseV[ib], pc = baseV[ic];
      const grid: number[][] = [];
      for (let r = 0; r <= div; r++) {
        grid[r] = [];
        for (let c = 0; c <= div - r; c++) {
          const u = r / div;
          const v = c / div;
          const w = 1 - u - v;
          const p = normR(
            [pa[0] * w + pb[0] * u + pc[0] * v, pa[1] * w + pb[1] * u + pc[1] * v, pa[2] * w + pb[2] * u + pc[2] * v],
            R * 0.96
          );
          const idx = particles.length;
          particles.push({ x: p.x, y: p.y, z: p.z, t: (u + v) * 0.95, size: 1.15, alpha: 0.85 });
          grid[r][c] = idx;
          if (c > 0) filaments.push({ from: grid[r][c - 1], to: idx, alpha: 0.24 });
          if (r > 0 && c < grid[r - 1].length) filaments.push({ from: grid[r - 1][c], to: idx, alpha: 0.24 });
          if (r > 0 && c + 1 < grid[r - 1].length) filaments.push({ from: grid[r - 1][c + 1], to: idx, alpha: 0.18 });
        }
      }
    }
    // Fibonacci stardust shimmer hugging the geodesic dome
    const nFib = 4200;
    const goldAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < nFib; i++) {
      const y = 1 - (i / (nFib - 1)) * 2;
      const radAtY = Math.sqrt(Math.max(0, 1 - y * y));
      const th = goldAngle * i;
      const shellR = R * (i % 4 === 0 ? 0.62 : 0.94 + (rand() - 0.5) * 0.06);
      particles.push({
        x: Math.cos(th) * radAtY * shellR,
        y: y * shellR,
        z: Math.sin(th) * radAtY * shellR,
        t: (i / nFib + 0.1) % 1,
        size: i % 10 === 0 ? 1.35 : 0.72 + rand() * 0.48,
        alpha: 0.42 + rand() * 0.42,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.22, defaultDistance: 660 };
  }

  // 1. Latitude parallels
  const latitudes = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75];
  const latSegs = 128;
  for (let l = 0; l < latitudes.length; l++) {
    const phi = (latitudes[l] * Math.PI) / 180;
    const y = Math.sin(phi) * R;
    const rr = Math.cos(phi) * R;
    const baseIdx = particles.length;
    const isEq = latitudes[l] === 0;
    for (let s = 0; s < latSegs; s++) {
      const a = (s / latSegs) * Math.PI * 2;
      particles.push({
        x: Math.cos(a) * rr,
        y,
        z: Math.sin(a) * rr,
        t: isEq ? 0.1 : 0.42 + Math.abs(latitudes[l]) / 180,
        size: isEq ? 1.5 : 0.85,
        alpha: isEq ? 0.9 : 0.52,
      });
      if (s > 0 && s % 2 === 0) {
        filaments.push({ from: baseIdx + s - 2, to: baseIdx + s, alpha: isEq ? 0.36 : 0.16 });
      }
    }
    filaments.push({ from: baseIdx + latSegs - 2, to: baseIdx, alpha: isEq ? 0.36 : 0.16 });
  }

  // 2. Longitude meridians
  const meridians = 18;
  const merSegs = 96;
  for (let m = 0; m < meridians; m++) {
    const theta = (m / meridians) * Math.PI;
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);
    const baseIdx = particles.length;
    for (let s = 0; s < merSegs; s++) {
      const a = (s / merSegs) * Math.PI * 2;
      const rr = Math.cos(a) * R;
      particles.push({
        x: rr * cosT,
        y: Math.sin(a) * R,
        z: rr * sinT,
        t: 0.25 + (m / meridians) * 0.55,
        size: 0.8,
        alpha: 0.42,
      });
      if (s > 0 && s % 2 === 0) {
        filaments.push({ from: baseIdx + s - 2, to: baseIdx + s, alpha: 0.13 });
      }
    }
    filaments.push({ from: baseIdx + merSegs - 2, to: baseIdx, alpha: 0.13 });
  }

  // 3. Tilted Ecliptic Zodiac Band (23.4° obliquity)
  const eclObl = 0.41;
  const cosE = Math.cos(eclObl);
  const sinE = Math.sin(eclObl);
  for (let i = 0; i < 1400; i++) {
    const a = (i / 1400) * Math.PI * 2;
    const bandW = (rand() - 0.5) * 20 * spread;
    const er = R * 1.04;
    const lx = Math.cos(a) * er;
    const lz = Math.sin(a) * er;
    const ly = bandW;
    particles.push({
      x: lx,
      y: ly * cosE - lz * sinE,
      z: ly * sinE + lz * cosE,
      t: 0.08 + (i % 12) * 0.07,
      size: i % 15 === 0 ? 1.55 : 0.78,
      alpha: 0.68,
    });
  }

  // 4. Inner celestial constellation stardust
  for (let i = 0; i < 3600; i++) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const rad = (42 + Math.cbrt(rand()) * 168) * spread;
    particles.push({
      x: Math.sin(phi) * Math.cos(theta) * rad,
      y: Math.cos(phi) * rad,
      z: Math.sin(phi) * Math.sin(theta) * rad,
      t: rand(),
      size: 0.72 + rand() * 0.85,
      alpha: 0.36 + rand() * 0.44,
    });
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.22,
    defaultDistance: 660,
  };
}

/**
 * Generates an ultra-crisp 3D stacked architectural hologram with multi-tier circuit matrices (~8,400 pixels).
 */
function generateLayersGeometry(spread: number, style: WaveStyle = 'strata'): ShapeGeometry {
  const rand = seededRand(style === 'ocean' ? 44519 : style === 'interference' ? 44641 : 44329);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];
  const half = 180 * spread;

  if (style === 'ocean') {
    // Undulating 3D harmonic wave surface sheet with flowing ripple filaments
    const rows = 58;
    const cols = 108;
    const width = 460 * spread;
    const depth = 360 * spread;
    for (let r = 0; r < rows; r++) {
      const rf = r / (rows - 1);
      const z = (rf - 0.5) * depth;
      let prev = -1;
      for (let c = 0; c < cols; c++) {
        const cf = c / (cols - 1);
        const x = (cf - 0.5) * width;
        const y =
          (Math.sin(cf * Math.PI * 3.4 + rf * 1.8) * 34 +
            Math.cos(rf * Math.PI * 2.6 - cf * 2.1) * 26 +
            Math.sin((cf + rf) * Math.PI * 5.0) * 10) *
          spread;
        const idx = particles.length;
        particles.push({
          x,
          y,
          z,
          t: Math.max(0, Math.min(1, 0.5 + y / (135 * spread))),
          size: c % 6 === 0 ? 1.25 : 0.78 + rand() * 0.35,
          alpha: 0.48 + (1 - Math.abs(rf - 0.5) * 1.1) * 0.42,
        });
        if (prev >= 0 && c % 3 === 0) {
          filaments.push({ from: prev, to: idx, alpha: 0.18 });
        }
        if (c % 3 === 0) prev = idx;
      }
    }
    // Delicate sea-spray crest shimmer floating above the highest peaks
    for (let i = 0; i < 1600; i++) {
      const cf = rand(), rf = rand();
      const x = (cf - 0.5) * width;
      const z = (rf - 0.5) * depth;
      const yBase =
        (Math.sin(cf * Math.PI * 3.4 + rf * 1.8) * 34 +
          Math.cos(rf * Math.PI * 2.6 - cf * 2.1) * 26) *
        spread;
      particles.push({
        x,
        y: yBase + 14 * spread + rand() * 42 * spread,
        z,
        t: 0.08 + rand() * 0.25,
        size: 0.65 + rand() * 0.55,
        alpha: 0.34 + rand() * 0.38,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.34, defaultDistance: 680 };
  }

  if (style === 'interference') {
    // Dual-source radial constructive wave interference rings across a luminous field
    const srcA = { x: -96 * spread, z: -26 * spread };
    const srcB = { x: 96 * spread, z: 26 * spread };
    const rings = 96;
    const steps = 76;
    for (let r = 0; r < rings; r++) {
      const rf = r / (rings - 1);
      const z = (rf - 0.5) * 380 * spread;
      for (let s = 0; s < steps; s++) {
        const sf = s / (steps - 1);
        const x = (sf - 0.5) * 440 * spread;
        const dA = Math.hypot(x - srcA.x, z - srcA.z) / (26 * spread);
        const dB = Math.hypot(x - srcB.x, z - srcB.z) / (26 * spread);
        const dampA = 1 / (1 + dA * 0.14);
        const dampB = 1 / (1 + dB * 0.14);
        const h = (Math.cos(dA * 2.1) * dampA + Math.cos(dB * 2.1) * dampB) * 58 * spread;
        const amp = Math.min(1, Math.abs(h) / (70 * spread));
        particles.push({
          x,
          y: h,
          z,
          t: Math.max(0, Math.min(1, 0.5 + h / (120 * spread))),
          size: 0.68 + amp * 0.9,
          alpha: 0.32 + amp * 0.58,
        });
      }
    }
    // Bright harmonic focal pillars around the two wave emitters
    for (const src of [srcA, srcB]) {
      for (let k = 0; k < 220; k++) {
        const a = (k / 220) * Math.PI * 2;
        const rad = (10 + (k % 4) * 12) * spread;
        particles.push({
          x: src.x + Math.cos(a) * rad,
          y: (rand() - 0.5) * 78 * spread,
          z: src.z + Math.sin(a) * rad,
          t: 0.06,
          size: 1.25,
          alpha: 0.82,
        });
      }
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.44, defaultDistance: 690 };
  }

  const layerCount = 4;
  const heightSpan = 240 * spread;
  const gridSteps = 10;

  const cornerIdxs: number[][] = [];
  for (let l = 0; l < layerCount; l++) {
    const frac = l / (layerCount - 1);
    const y = (frac - 0.5) * heightSpan;
    const rowCorners: number[] = [];
    const corners: Array<[number, number]> = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ];
    for (const [cx, cz] of corners) {
      rowCorners.push(particles.length);
      particles.push({ x: cx, y, z: cz, t: frac, size: 1.75, alpha: 0.9 });
    }
    for (let c = 0; c < 4; c++) {
      filaments.push({ from: rowCorners[c], to: rowCorners[(c + 1) % 4], alpha: 0.36 });
    }
    cornerIdxs.push(rowCorners);

    // Dense holographic grid lines & glowing perimeter pixels
    for (let g = 0; g <= gridSteps; g++) {
      const gf = -1 + (g / gridSteps) * 2;
      const offset = gf * half;
      if (g > 0 && g < gridSteps) {
        const a1 = particles.length;
        particles.push({ x: offset, y, z: -half, t: frac, size: 0.85, alpha: 0.45 });
        const b1 = particles.length;
        particles.push({ x: offset, y, z: half, t: frac, size: 0.85, alpha: 0.45 });
        filaments.push({ from: a1, to: b1, alpha: 0.16 });

        const a2 = particles.length;
        particles.push({ x: -half, y, z: offset, t: frac, size: 0.85, alpha: 0.45 });
        const b2 = particles.length;
        particles.push({ x: half, y, z: offset, t: frac, size: 0.85, alpha: 0.45 });
        filaments.push({ from: a2, to: b2, alpha: 0.16 });
      }

      for (let sub = 0; sub <= 20; sub++) {
        const sf = (-1 + (sub / 20) * 2) * half;
        particles.push({ x: offset, y, z: sf, t: frac, size: 0.78 + rand() * 0.4, alpha: 0.48 + rand() * 0.35 });
        particles.push({ x: sf, y, z: offset, t: frac, size: 0.78 + rand() * 0.4, alpha: 0.48 + rand() * 0.35 });
      }
    }

    // Concentric radial target hub ring on each plane
    for (let r = 0; r < 140; r++) {
      const a = (r / 140) * Math.PI * 2;
      const rad = half * 0.42;
      particles.push({ x: Math.cos(a) * rad, y, z: Math.sin(a) * rad, t: frac, size: 1.0, alpha: 0.75 });
    }

    for (let d = 0; d < 950; d++) {
      particles.push({
        x: (rand() - 0.5) * 2 * half,
        y: y + (rand() - 0.5) * 7 * spread,
        z: (rand() - 0.5) * 2 * half,
        t: Math.min(1, Math.max(0, frac + (rand() - 0.5) * 0.15)),
        size: 0.7 + rand() * 0.65,
        alpha: 0.36 + rand() * 0.4,
      });
    }
  }

  for (let l = 0; l < layerCount - 1; l++) {
    for (let c = 0; c < 4; c++) {
      const pA = particles[cornerIdxs[l][c]];
      const pB = particles[cornerIdxs[l + 1][c]];
      filaments.push({ from: cornerIdxs[l][c], to: cornerIdxs[l + 1][c], alpha: 0.28 });
      for (let k = 1; k < 24; k++) {
        const kf = k / 24;
        particles.push({
          x: pA.x + (pB.x - pA.x) * kf,
          y: pA.y + (pB.y - pA.y) * kf,
          z: pA.z + (pB.z - pA.z) * kf,
          t: l / (layerCount - 1),
          size: 0.9,
          alpha: 0.6,
        });
      }
    }
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.38,
    defaultDistance: 680,
  };
}

/**
 * Generates an Atom with 4 high-density physics & quantum models (~8,200-8,600 pixels each).
 */
function generateAtomGeometry(style: AtomStyle, spread: number): ShapeGeometry {
  const rand = seededRand(style === 'bohr' ? 10427 : style === 'quantum' ? 20431 : style === 'rutherford' ? 30449 : 40471);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (style === 'quantum') {
    // 1. 1s core probability cloud (~1,300)
    for (let i = 0; i < 1300; i++) {
      const u = rand();
      const v = rand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = Math.pow(rand(), 1.35) * 58 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r,
        z: Math.sin(phi) * Math.sin(theta) * r,
        t: 0.08 + (r / (58 * spread)) * 0.25,
        size: 0.78 + rand() * 0.85,
        alpha: (1 - r / (60 * spread)) * (0.58 + rand() * 0.4),
      });
    }

    // 2. 2px, 2py, 2pz sculpted dumbbell lobes (~5,400)
    const lobeCount = 1800;
    const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];
    for (const axis of axes) {
      const tBase = axis === 'x' ? 0.35 : axis === 'y' ? 0.65 : 0.9;
      for (let i = 0; i < lobeCount; i++) {
        const sign = i % 2 === 0 ? 1 : -1;
        const frac = Math.pow(rand(), 0.75);
        const dist = (22 + frac * 155) * spread;
        const envelope = Math.sin(frac * Math.PI) * 50 * spread;
        const radialAngle = rand() * Math.PI * 2;
        const radR = Math.sqrt(rand()) * envelope;
        const off1 = Math.cos(radialAngle) * radR;
        const off2 = Math.sin(radialAngle) * radR;

        let px = 0;
        let py = 0;
        let pz = 0;
        if (axis === 'x') {
          px = sign * dist;
          py = off1;
          pz = off2;
        } else if (axis === 'y') {
          py = sign * dist;
          px = off1;
          pz = off2;
        } else {
          pz = sign * dist;
          px = off1;
          py = off2;
        }

        particles.push({
          x: px,
          y: py,
          z: pz,
          t: tBase + (rand() - 0.5) * 0.14,
          size: 0.7 + rand() * 0.9,
          alpha: (1 - frac * 0.4) * (0.48 + rand() * 0.44),
        });
      }
    }

    // 3. Nodal 3dz² equatorial orbital torus + boundary reference rings (~1,600)
    for (let i = 0; i < 1200; i++) {
      const a = rand() * Math.PI * 2;
      const rad = (115 + (rand() - 0.5) * 28) * spread;
      particles.push({
        x: Math.cos(a) * rad,
        y: (rand() - 0.5) * 14 * spread,
        z: Math.sin(a) * rad,
        t: 0.5 + (rand() - 0.5) * 0.15,
        size: 0.72 + rand() * 0.65,
        alpha: 0.45 + rand() * 0.35,
      });
    }
    for (const axis of axes) {
      const ringIdx = particles.length;
      const segs = 96;
      const r = 175 * spread;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const c = Math.cos(a) * r;
        const sn = Math.sin(a) * r;
        particles.push({
          x: axis === 'x' ? 0 : c,
          y: axis === 'y' ? 0 : axis === 'x' ? c : sn,
          z: axis === 'z' ? 0 : sn,
          t: axis === 'x' ? 0.35 : axis === 'y' ? 0.65 : 0.9,
          size: 0.75,
          alpha: 0.35,
        });
        if (s > 0 && s % 2 === 0) {
          filaments.push({ from: ringIdx + s - 2, to: ringIdx + s, alpha: 0.14 });
        }
      }
      filaments.push({ from: ringIdx + segs - 2, to: ringIdx, alpha: 0.14 });
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.24, defaultDistance: 660 };
  }

  if (style === 'rutherford') {
    // Dense atomic nucleus (~1,100)
    for (let i = 0; i < 1100; i++) {
      const u = rand();
      const v = rand();
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const r = Math.pow(rand(), 0.6) * 28 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r,
        z: Math.sin(phi) * Math.sin(theta) * r,
        t: i % 2 === 0 ? 0.08 : 0.92,
        size: 1.25 + rand() * 0.75,
        alpha: 0.75 + rand() * 0.25,
      });
    }

    // 4 gyroscopic elliptical orbits (~7,200)
    const orbits = [
      { rx: 0.58, ry: 0, rz: 0.22, t: 0.2 },
      { rx: -0.58, ry: 0, rz: -0.22, t: 0.45 },
      { rx: 0, ry: 0.58, rz: -0.58, t: 0.7 },
      { rx: 0, ry: -0.58, rz: 0.58, t: 0.95 },
    ];
    const majorR = 218 * spread;
    const minorR = 98 * spread;
    const segs = 900;

    for (const orb of orbits) {
      const cosX = Math.cos(orb.rx);
      const sinX = Math.sin(orb.rx);
      const cosY = Math.cos(orb.ry);
      const sinY = Math.sin(orb.ry);
      const cosZ = Math.cos(orb.rz);
      const sinZ = Math.sin(orb.rz);
      const baseIdx = particles.length;
      for (let s = 0; s < segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        for (let band = 0; band < 2; band++) {
          const jitterR = (rand() - 0.5) * 7 * spread;
          const lx = Math.cos(a) * (majorR + jitterR);
          const lz = Math.sin(a) * (minorR + jitterR);
          const ly = (Math.sin(a) * 0.3) * minorR + (rand() - 0.5) * 5 * spread;

          const x1 = lx * cosY - lz * sinY;
          const z1 = lx * sinY + lz * cosY;
          const y2 = ly * cosX - z1 * sinX;
          const z2 = ly * sinX + z1 * cosX;
          const x3 = x1 * cosZ - y2 * sinZ;
          const y3 = x1 * sinZ + y2 * cosZ;

          particles.push({
            x: x3,
            y: y3,
            z: z2,
            t: orb.t,
            size: band === 0 && s % 225 === 0 ? 1.85 : 0.72 + rand() * 0.45,
            alpha: band === 0 && s % 225 === 0 ? 0.96 : 0.48 + rand() * 0.38,
          });
        }
        if (s > 0 && s % 10 === 0) {
          filaments.push({ from: baseIdx + (s - 10) * 2, to: baseIdx + s * 2, alpha: 0.2 });
        }
      }
      filaments.push({ from: baseIdx + (segs - 10) * 2, to: baseIdx, alpha: 0.2 });
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.3, defaultDistance: 670 };
  }

  if (style === 'fusion') {
    // Tokamak magnetic confinement torus (24 helical plasma strands × 270 pts = 6,480 + coils + pinch)
    const R = 182 * spread;
    const r = 65 * spread;
    const strands = 24;
    const ptsPerStrand = 270;

    for (let st = 0; st < strands; st++) {
      const strandOffset = (st / strands) * Math.PI * 2;
      const baseIdx = particles.length;
      for (let s = 0; s < ptsPerStrand; s++) {
        const theta = (s / ptsPerStrand) * Math.PI * 2;
        const phi = theta * 3.0 + strandOffset;
        const rad = R + r * Math.cos(phi);
        const px = Math.cos(theta) * rad + (rand() - 0.5) * 3.5 * spread;
        const pz = Math.sin(theta) * rad + (rand() - 0.5) * 3.5 * spread;
        const py = r * Math.sin(phi) + (rand() - 0.5) * 3.5 * spread;

        particles.push({
          x: px,
          y: py,
          z: pz,
          t: (st / strands + s / (ptsPerStrand * 2)) % 1,
          size: s % 30 === 0 ? 1.5 : 0.76 + rand() * 0.44,
          alpha: 0.52 + (Math.sin(phi) > 0 ? 0.34 : 0.1),
        });

        if (s > 0 && s % 6 === 0) {
          filaments.push({ from: baseIdx + s - 6, to: baseIdx + s, alpha: 0.2 });
        }
      }
      filaments.push({ from: baseIdx + ptsPerStrand - 6, to: baseIdx, alpha: 0.2 });
    }

    // D-shaped toroidal magnet confinement coil rings (~960)
    const coils = 12;
    const coilSegs = 80;
    for (let c = 0; c < coils; c++) {
      const theta = (c / coils) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      for (let s = 0; s < coilSegs; s++) {
        const phi = (s / coilSegs) * Math.PI * 2;
        const rad = R + (r + 12 * spread) * Math.cos(phi);
        particles.push({
          x: cosT * rad,
          y: (r + 12 * spread) * Math.sin(phi),
          z: sinT * rad,
          t: 0.1,
          size: 0.85,
          alpha: 0.48,
        });
      }
    }

    // Super-hot central magnetic plasma pinch column (~900)
    const pinchCount = 900;
    for (let i = 0; i < pinchCount; i++) {
      const frac = i / (pinchCount - 1);
      const py = (frac - 0.5) * 195 * spread;
      const pr = (1 - Math.pow(Math.abs(frac - 0.5) * 2, 2)) * 24 * spread * rand();
      const a = rand() * Math.PI * 2;
      particles.push({
        x: Math.cos(a) * pr,
        y: py,
        z: Math.sin(a) * pr,
        t: 0.04 + rand() * 0.16,
        size: 1.25 + rand() * 0.8,
        alpha: 0.86,
      });
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.38, defaultDistance: 680 };
  }

  // Default: 'bohr' (~8,200 crisp pixels)
  const nucCount = 1100;
  for (let i = 0; i < nucCount; i++) {
    const u = rand();
    const v = rand();
    const theta = u * Math.PI * 2;
    const phi = Math.acos(2 * v - 1);
    const r = Math.pow(rand(), 0.65) * 27 * spread;
    particles.push({
      x: Math.sin(phi) * Math.cos(theta) * r,
      y: Math.cos(phi) * r,
      z: Math.sin(phi) * Math.sin(theta) * r,
      t: i % 2 === 0 ? 0.1 : 0.88,
      size: 1.35 + rand() * 0.75,
      alpha: 0.8 + rand() * 0.2,
    });
  }

  const shells = [
    { r: 72 * spread, count: 960, electrons: 2, t: 0.24 },
    { r: 136 * spread, count: 1600, electrons: 8, t: 0.48 },
    { r: 202 * spread, count: 2160, electrons: 18, t: 0.72 },
    { r: 268 * spread, count: 2400, electrons: 8, t: 0.94 },
  ];

  for (const shell of shells) {
    const baseIdx = particles.length;
    const step = Math.max(1, Math.floor(shell.count / shell.electrons));
    for (let s = 0; s < shell.count; s++) {
      const a = (s / shell.count) * Math.PI * 2;
      const isElectron = s % step === 0;
      const radJ = shell.r + (rand() - 0.5) * 4.5 * spread;
      particles.push({
        x: Math.cos(a) * radJ,
        y: (rand() - 0.5) * 4.5 * spread,
        z: Math.sin(a) * radJ,
        t: shell.t,
        size: isElectron ? 1.9 : 0.72 + rand() * 0.42,
        alpha: isElectron ? 0.96 : 0.44 + rand() * 0.34,
      });
      if (s > 0 && s % 16 === 0) {
        filaments.push({ from: baseIdx + s - 16, to: baseIdx + s, alpha: 0.2 });
      }
    }
    filaments.push({ from: baseIdx + shell.count - 16, to: baseIdx, alpha: 0.2 });
  }

  return { particles, filaments, centerY: 0, defaultPitch: 0.25, defaultDistance: 680 };
}

/**
 * Generates DNA molecular structures (~8,200-8,600 crisp structural pixels per variant).
 */
function generateHelixGeometry(style: DnaStyle, spread: number): ShapeGeometry {
  const rand = seededRand(style === 'double' ? 90123 : style === 'chromatin' ? 80145 : style === 'quadruplex' ? 70167 : 60189);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (style === 'chromatin') {
    const spools = 9;
    const heightSpan = 370 * spread;
    let prevDnaEnd = -1;

    for (let sp = 0; sp < spools; sp++) {
      const spFrac = sp / (spools - 1);
      const cy = (spFrac - 0.5) * heightSpan;
      const cx = Math.sin(spFrac * Math.PI * 2.5) * 70 * spread;
      const cz = Math.cos(spFrac * Math.PI * 2.5) * 50 * spread;

      const coreCount = 380;
      for (let c = 0; c < coreCount; c++) {
        const u = rand();
        const v = rand();
        const th = u * Math.PI * 2;
        const ph = Math.acos(2 * v - 1);
        const cr = Math.pow(rand(), 0.6) * 26 * spread;
        particles.push({
          x: cx + Math.sin(ph) * Math.cos(th) * cr,
          y: cy + Math.cos(ph) * cr,
          z: cz + Math.sin(ph) * Math.sin(th) * cr,
          t: 0.8 + rand() * 0.18,
          size: 1.0 + rand() * 0.5,
          alpha: 0.62 + rand() * 0.34,
        });
      }

      const loopPts = 460;
      const loopR = 37 * spread;
      const spoolStartIdx = particles.length;
      for (let p = 0; p < loopPts; p++) {
        const pf = p / (loopPts - 1);
        const ang = pf * Math.PI * 2 * 1.85;
        const px = cx + Math.cos(ang) * loopR;
        const pz = cz + Math.sin(ang) * loopR;
        const py = cy + (pf - 0.5) * 24 * spread;

        const idx = particles.length;
        particles.push({
          x: px,
          y: py,
          z: pz,
          t: spFrac * 0.8,
          size: 1.05,
          alpha: 0.86,
        });

        if (p > 0 && p % 12 === 0) {
          filaments.push({ from: idx - 12, to: idx, alpha: 0.3 });
        }
      }

      if (prevDnaEnd >= 0) {
        const pA = particles[prevDnaEnd];
        const pB = particles[spoolStartIdx];
        filaments.push({ from: prevDnaEnd, to: spoolStartIdx, alpha: 0.3 });
        for (let k = 1; k < 80; k++) {
          const kf = k / 80;
          particles.push({
            x: pA.x + (pB.x - pA.x) * kf + (rand() - 0.5) * 4 * spread,
            y: pA.y + (pB.y - pA.y) * kf,
            z: pA.z + (pB.z - pA.z) * kf + (rand() - 0.5) * 4 * spread,
            t: spFrac * 0.75,
            size: 0.88,
            alpha: 0.68,
          });
        }
      }
      prevDnaEnd = spoolStartIdx + loopPts - 1;
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.16, defaultDistance: 660 };
  }

  if (style === 'quadruplex') {
    const plates = 36;
    const heightSpan = 360 * spread;
    const w = 52 * spread;
    const strandIdxs: number[][] = [[], [], [], []];
    const corners = [
      [-w, -w],
      [w, -w],
      [w, w],
      [-w, w],
    ];

    for (let pl = 0; pl < plates; pl++) {
      const frac = pl / (plates - 1);
      const y = (frac - 0.5) * heightSpan;
      const twist = frac * Math.PI * 1.5;
      const plateCorners: number[] = [];
      const cornerCoords: Array<[number, number]> = [];

      for (let c = 0; c < 4; c++) {
        const [bx, bz] = corners[c];
        const rx = bx * Math.cos(twist) - bz * Math.sin(twist);
        const rz = bx * Math.sin(twist) + bz * Math.cos(twist);
        const idx = particles.length;
        plateCorners.push(idx);
        cornerCoords.push([rx, rz]);
        strandIdxs[c].push(idx);
        particles.push({
          x: rx,
          y,
          z: rz,
          t: frac * 0.6 + (c / 4) * 0.35,
          size: 1.5,
          alpha: 0.92,
        });
      }

      for (let c = 0; c < 4; c++) {
        const nextC = (c + 1) % 4;
        filaments.push({ from: plateCorners[c], to: plateCorners[nextC], alpha: 0.3 });
        const [x1, z1] = cornerCoords[c];
        const [x2, z2] = cornerCoords[nextC];
        for (let k = 1; k < 20; k++) {
          const kf = k / 20;
          particles.push({
            x: x1 + (x2 - x1) * kf,
            y,
            z: z1 + (z2 - z1) * kf,
            t: frac * 0.6 + (c / 4) * 0.3,
            size: 0.85,
            alpha: 0.68,
          });
        }
      }

      // Coordinated central potassium ion axis
      for (let k = 0; k < 6; k++) {
        particles.push({
          x: (rand() - 0.5) * 4 * spread,
          y: y + (rand() - 0.5) * 4 * spread,
          z: (rand() - 0.5) * 4 * spread,
          t: 0.08,
          size: 1.4,
          alpha: 0.88,
        });
      }
    }

    for (let c = 0; c < 4; c++) {
      const list = strandIdxs[c];
      for (let i = 0; i < list.length - 1; i++) {
        const pA = particles[list[i]];
        const pB = particles[list[i + 1]];
        filaments.push({ from: list[i], to: list[i + 1], alpha: 0.35 });
        for (let k = 1; k < 36; k++) {
          const kf = k / 36;
          particles.push({
            x: pA.x + (pB.x - pA.x) * kf,
            y: pA.y + (pB.y - pA.y) * kf,
            z: pA.z + (pB.z - pA.z) * kf,
            t: (i / list.length) * 0.6 + (c / 4) * 0.35,
            size: 0.92,
            alpha: 0.74,
          });
        }
      }
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.22, defaultDistance: 660 };
  }

  if (style === 'origami') {
    const helices = 6;
    const ptsPerHelix = 1100;
    const bundleR = 82 * spread;
    const heightSpan = 365 * spread;
    const allHelixPts: number[][] = [];

    for (let h = 0; h < helices; h++) {
      const hAngle = (h / helices) * Math.PI * 2;
      const hx = Math.cos(hAngle) * bundleR;
      const hz = Math.sin(hAngle) * bundleR;
      const hList: number[] = [];

      for (let p = 0; p < ptsPerHelix; p++) {
        const frac = p / (ptsPerHelix - 1);
        const y = (frac - 0.5) * heightSpan;
        const localSpin = frac * Math.PI * 2 * 4.5;
        const subR = 16 * spread;
        const px = hx + Math.cos(localSpin) * subR;
        const pz = hz + Math.sin(localSpin) * subR;

        const idx = particles.length;
        hList.push(idx);
        particles.push({
          x: px,
          y,
          z: pz,
          t: (h / helices + frac * 0.4) % 1,
          size: p % 12 === 0 ? 1.35 : 0.82,
          alpha: 0.78,
        });

        if (p > 0 && p % 20 === 0) {
          filaments.push({ from: idx - 20, to: idx, alpha: 0.28 });
        }
      }
      allHelixPts.push(hList);
    }

    for (let p = 40; p < ptsPerHelix - 40; p += 95) {
      for (let h = 0; h < helices; h++) {
        const nextH = (h + 1) % helices;
        const idxA = allHelixPts[h][p];
        const idxB = allHelixPts[nextH][p];
        const pA = particles[idxA];
        const pB = particles[idxB];
        filaments.push({ from: idxA, to: idxB, alpha: 0.28 });
        for (let k = 1; k < 28; k++) {
          const kf = k / 28;
          particles.push({
            x: pA.x + (pB.x - pA.x) * kf,
            y: pA.y + (pB.y - pA.y) * kf,
            z: pA.z + (pB.z - pA.z) * kf,
            t: (h / helices + 0.2) % 1,
            size: 0.88,
            alpha: 0.68,
          });
        }
      }
    }

    return { particles, filaments, centerY: 0, defaultPitch: 0.28, defaultDistance: 670 };
  }

  // Default: 'double' — Authentic major/minor groove (138° offset) B-DNA molecular crystal (~8,400 pixels)
  const pairs = 280;
  const heightSpan = 395 * spread;
  const radius = 94 * spread;
  const turns = 3.4;
  const grooveOffset = 2.41; // 138° authentic B-DNA minor/major groove asymmetry

  let prevA = -1;
  let prevB = -1;
  for (let i = 0; i < pairs; i++) {
    const frac = i / (pairs - 1);
    const y = (frac - 0.5) * heightSpan;
    const angle = frac * Math.PI * 2 * turns;
    const ax = Math.cos(angle) * radius;
    const az = Math.sin(angle) * radius;
    const bx = Math.cos(angle + grooveOffset) * radius;
    const bz = Math.sin(angle + grooveOffset) * radius;

    const idxA = particles.length;
    particles.push({ x: ax, y, z: az, t: frac * 0.5, size: 1.45, alpha: 0.94 });
    const idxB = particles.length;
    particles.push({ x: bx, y, z: bz, t: 0.5 + frac * 0.5, size: 1.45, alpha: 0.94 });

    // Rich sugar-phosphate molecular backbone ribbons
    for (let s = 0; s < 6; s++) {
      particles.push({
        x: ax + (rand() - 0.5) * 9 * spread,
        y: y + (rand() - 0.5) * 5 * spread,
        z: az + (rand() - 0.5) * 9 * spread,
        t: frac * 0.5,
        size: 0.78 + rand() * 0.35,
        alpha: 0.58 + rand() * 0.28,
      });
      particles.push({
        x: bx + (rand() - 0.5) * 9 * spread,
        y: y + (rand() - 0.5) * 5 * spread,
        z: bz + (rand() - 0.5) * 9 * spread,
        t: 0.5 + frac * 0.5,
        size: 0.78 + rand() * 0.35,
        alpha: 0.58 + rand() * 0.28,
      });
    }

    if (prevA >= 0) {
      filaments.push({ from: prevA, to: idxA, alpha: 0.34 });
      filaments.push({ from: prevB, to: idxB, alpha: 0.34 });
    }
    prevA = idxA;
    prevB = idxB;

    if (i % 3 === 0) {
      filaments.push({ from: idxA, to: idxB, alpha: 0.26 });
      for (let k = 1; k <= 36; k++) {
        const kf = k / 37;
        const isHBond = Math.abs(kf - 0.5) < 0.06;
        particles.push({
          x: ax + (bx - ax) * kf,
          y,
          z: az + (bz - az) * kf,
          t: isHBond ? 0.08 : (frac + kf * 0.35) % 1,
          size: isHBond ? 1.25 : 0.85,
          alpha: isHBond ? 0.9 : 0.68,
        });
      }
    }
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.14,
    defaultDistance: 660,
  };
}

/**
 * Generates an ultra-crisp 4D Tesseract with dense crystalline hypercube edges & inner lattice (~8,400 pixels).
 */
function generateTesseractGeometry(spread: number): ShapeGeometry {
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];
  const outer = 162 * spread;
  const inner = 82 * spread;
  const rand = seededRand(61619);

  const cubeCorners = (s: number, tBase: number, size: number) => {
    const start = particles.length;
    for (let x = -1; x <= 1; x += 2) {
      for (let y = -1; y <= 1; y += 2) {
        for (let z = -1; z <= 1; z += 2) {
          particles.push({
            x: x * s,
            y: y * s,
            z: z * s,
            t: tBase + (y > 0 ? 0.12 : 0),
            size,
            alpha: 0.95,
          });
        }
      }
    }
    const edges: Array<[number, number]> = [
      [0, 1], [0, 2], [0, 4],
      [1, 3], [1, 5],
      [2, 3], [2, 6],
      [3, 7],
      [4, 5], [4, 6],
      [5, 7],
      [6, 7],
    ];
    for (const [a, b] of edges) {
      const pA = particles[start + a];
      const pB = particles[start + b];
      filaments.push({ from: start + a, to: start + b, alpha: 0.36 });
      for (let k = 1; k < 140; k++) {
        const kf = k / 140;
        particles.push({
          x: pA.x + (pB.x - pA.x) * kf,
          y: pA.y + (pB.y - pA.y) * kf,
          z: pA.z + (pB.z - pA.z) * kf,
          t: tBase + kf * 0.15,
          size: 0.88,
          alpha: 0.72,
        });
      }
    }
    return start;
  };

  const outStart = cubeCorners(outer, 0.18, 2.0);
  const inStart = cubeCorners(inner, 0.72, 1.8);

  for (let i = 0; i < 8; i++) {
    const pA = particles[outStart + i];
    const pB = particles[inStart + i];
    filaments.push({ from: outStart + i, to: inStart + i, alpha: 0.28 });
    for (let k = 1; k < 90; k++) {
      const kf = k / 90;
      particles.push({
        x: pA.x + (pB.x - pA.x) * kf,
        y: pA.y + (pB.y - pA.y) * kf,
        z: pA.z + (pB.z - pA.z) * kf,
        t: 0.2 + kf * 0.55,
        size: 0.88,
        alpha: 0.68,
      });
    }
  }

  for (let i = 0; i < 4200; i++) {
    const axis = i % 3;
    const u = (rand() - 0.5) * 2 * outer;
    const v = (rand() - 0.5) * 2 * outer;
    const sign = rand() < 0.5 ? -1 : 1;
    const x = axis === 0 ? sign * outer : u;
    const y = axis === 1 ? sign * outer : axis === 0 ? u : v;
    const z = axis === 2 ? sign * outer : v;
    particles.push({ x, y, z, t: rand(), size: 0.7 + rand() * 0.5, alpha: 0.34 + rand() * 0.32 });
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.32,
    defaultDistance: 670,
  };
}

/**
 * Generates an iconic sculpted 3D Heart (~8,300 crisp stardust coordinates) with glowing meridian ribs.
 */
function generateHeartGeometry(spread: number): ShapeGeometry {
  const rand = seededRand(77411);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  const ribs = 48;
  const steps = 110;
  const ribStart: number[][] = [];
  for (let r = 0; r < ribs; r++) {
    const depthFrac = r / (ribs - 1);
    const depthAng = depthFrac * Math.PI; // 0..PI front-to-back fullness
    const scaleXY = 0.22 + 0.78 * Math.sin(depthAng);
    const zPos = Math.cos(depthAng) * 86 * spread;
    const list: number[] = [];

    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const sinA = Math.sin(a);
      const hx = 16 * sinA * sinA * sinA;
      const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
      const x = hx * 10.6 * scaleXY * spread;
      const y = (hy * 10.6 - 12) * scaleXY * spread;
      const idx = particles.length;
      list.push(idx);
      particles.push({
        x,
        y,
        z: zPos * (0.45 + 0.55 * Math.max(0.2, 1 - Math.abs(hy) / 22)),
        t: Math.min(1, Math.max(0, 0.12 + ((hy + 17) / 34) * 0.65 + (Math.cos(depthAng) + 1) * 0.1)),
        size: k % 4 === 0 ? 1.4 : 0.92,
        alpha: 0.55 + Math.sin(depthAng) * 0.4,
      });
      if (k > 0 && k % 3 === 0) {
        filaments.push({ from: idx - 3, to: idx, alpha: 0.2 });
      }
    }
    ribStart.push(list);
  }

  // Luminous pulsing heart core cluster + sparkling outer halo
  for (let i = 0; i < 1600; i++) {
    const a = rand() * Math.PI * 2;
    const fill = Math.pow(rand(), 0.45);
    const sinA = Math.sin(a);
    const hx = 16 * sinA * sinA * sinA;
    const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
    const zThickness = (rand() - 0.5) * 120 * Math.sqrt(Math.max(0.04, 1 - fill * 0.72));
    particles.push({
      x: hx * 10.8 * fill * spread,
      y: (hy * 10.8 - 12) * fill * spread,
      z: zThickness * spread,
      t: fill < 0.45 ? 0.08 : 0.35 + fill * 0.55,
      size: fill < 0.4 ? 1.5 : 0.8 + rand() * 0.5,
      alpha: fill < 0.4 ? 0.88 : 0.48 + rand() * 0.32,
    });
  }

  // Cross-ribs along contour for sleek wireframe depth
  for (let r = 2; r < ribs - 2; r += 4) {
    for (let k = 0; k < steps; k += 8) {
      filaments.push({ from: ribStart[r][k], to: ribStart[r + 2][k], alpha: 0.16 });
    }
  }

  return {
    particles,
    filaments,
    centerY: -6,
    defaultPitch: 0.1,
    defaultDistance: 610,
  };
}

/**
 * Generates an architectural 3D human body silhouette (~7,800 crisp stardust coordinates)
 * with subtle neural/meridian spine and rib filaments for the Brain View 'corps' mode.
 */
function generateBodyGeometry(spread: number): ShapeGeometry {
  const rand = seededRand(64219);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  const addRing = (
    y: number,
    rx: number,
    rz: number,
    cx: number,
    cz: number,
    count: number,
    tVal: number,
    alphaBase: number,
    connectLoop = false
  ): number[] => {
    const idxs: number[] = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const idx = particles.length;
      idxs.push(idx);
      particles.push({
        x: (cx + Math.cos(a) * rx + (rand() - 0.5) * 1.8) * spread,
        y: (y + (rand() - 0.5) * 1.6) * spread,
        z: (cz + Math.sin(a) * rz + (rand() - 0.5) * 1.8) * spread,
        t: Math.min(1, Math.max(0, tVal)),
        size: i % 5 === 0 ? 1.32 : 0.86 + rand() * 0.34,
        alpha: Math.min(0.96, alphaBase + rand() * 0.18),
      });
      if (connectLoop && i > 0 && i % 2 === 0) {
        filaments.push({ from: idx - 2, to: idx, alpha: 0.17 });
      }
    }
    if (connectLoop && idxs.length > 2) {
      filaments.push({ from: idxs[idxs.length - 1], to: idxs[0], alpha: 0.17 });
    }
    return idxs;
  };

  // 1. Head (cranium + jaw)
  const headRings = 16;
  const headCenterY = -152;
  let prevRing: number[] | null = null;
  for (let r = 0; r <= headRings; r++) {
    const phi = (r / headRings) * Math.PI;
    const ny = Math.cos(phi);
    const sinP = Math.sin(phi);
    const jawTaper = ny > 0.25 ? 1 - (ny - 0.25) * 0.36 : 1;
    const rx = Math.max(3, 21 * sinP * jawTaper);
    const rz = Math.max(3, 25 * sinP * (ny > 0 ? 0.92 : 1));
    const count = Math.max(10, Math.round(sinP * 32));
    const ring = addRing(headCenterY - ny * 26, rx, rz, 0, ny > 0.1 ? 2 : 0, count, 0.14 + r / headRings * 0.1, 0.62, r % 3 === 0);
    if (prevRing && r % 3 === 0 && prevRing.length >= 6 && ring.length >= 6) {
      for (let k = 0; k < 6; k++) {
        filaments.push({
          from: prevRing[Math.floor((k / 6) * prevRing.length)],
          to: ring[Math.floor((k / 6) * ring.length)],
          alpha: 0.13,
        });
      }
    }
    prevRing = ring;
  }

  // 2. Neck
  for (let r = 0; r < 6; r++) {
    const f = r / 5;
    addRing(-124 + f * 18, 10 + f * 2.5, 10 + f * 2, 0, 0, 18, 0.25, 0.56, r === 2);
  }

  // 3. Torso (shoulders -> chest -> waist -> pelvis)
  const torsoSlices = 34;
  prevRing = null;
  for (let s = 0; s <= torsoSlices; s++) {
    const f = s / torsoSlices; // 0 = shoulders (-104), 1 = pelvis (+18)
    const y = -104 + f * 122;
    let rx: number;
    let rz: number;
    if (f < 0.14) {
      const k = f / 0.14;
      rx = 18 + Math.sin(k * Math.PI * 0.5) * 34; // broad shoulders
      rz = 15 + k * 9;
    } else if (f < 0.45) {
      const k = (f - 0.14) / 0.31;
      rx = 52 - k * 14; // chest tapering toward ribs
      rz = 24 - k * 3;
    } else if (f < 0.72) {
      const k = (f - 0.45) / 0.27;
      rx = 38 - Math.sin(k * Math.PI) * 5.5; // waist
      rz = 21 - Math.sin(k * Math.PI) * 2.5;
    } else {
      const k = (f - 0.72) / 0.28;
      rx = 38 + Math.sin(k * Math.PI * 0.75) * 8; // hips/pelvis
      rz = 22 + Math.sin(k * Math.PI * 0.8) * 5;
    }
    const ring = addRing(y, rx, rz, 0, Math.sin(f * Math.PI) * 3, 44, 0.28 + f * 0.34, 0.54, s % 4 === 0);
    if (prevRing && s % 4 === 0) {
      for (let k = 0; k < 8; k++) {
        filaments.push({
          from: prevRing[Math.floor((k / 8) * prevRing.length)],
          to: ring[Math.floor((k / 8) * ring.length)],
          alpha: 0.14,
        });
      }
    }
    prevRing = ring;
  }

  // Luminous spinal/central nervous axis inside torso + head
  const spineIds: number[] = [];
  for (let i = 0; i < 42; i++) {
    const f = i / 41;
    const y = -152 + f * 172;
    const z = Math.sin(f * Math.PI * 2) * 3.2 - 3;
    const idx = particles.length;
    spineIds.push(idx);
    particles.push({
      x: (rand() - 0.5) * 3.4 * spread,
      y: y * spread,
      z: z * spread,
      t: 0.08 + f * 0.42,
      size: i % 3 === 0 ? 1.85 : 1.15,
      alpha: 0.9,
    });
    if (i > 0) {
      filaments.push({ from: spineIds[i - 1], to: idx, alpha: 0.38 });
    }
  }

  // 4. Arms (subtle A-pose)
  const addLimb = (
    steps: number,
    evalPt: (f: number) => { x: number; y: number; z: number; rx: number; rz: number; t: number }
  ) => {
    let lastRing: number[] | null = null;
    for (let s = 0; s <= steps; s++) {
      const f = s / steps;
      const p = evalPt(f);
      const ring = addRing(p.y, p.rx, p.rz, p.x, p.z, 18, p.t, 0.52, s % 5 === 0);
      if (lastRing && s % 5 === 0) {
        filaments.push({ from: lastRing[0], to: ring[0], alpha: 0.15 });
        filaments.push({ from: lastRing[9], to: ring[9], alpha: 0.15 });
      }
      lastRing = ring;
    }
  };

  for (const side of [-1, 1]) {
    // Upper arm + forearm + hand
    addLimb(28, (f) => {
      const x = side * (50 + f * 30 + (f > 0.5 ? (f - 0.5) * 14 : 0));
      const y = -94 + f * 124;
      const z = f * 8;
      const r = f < 0.45 ? 12.5 - f * 4 : f < 0.85 ? 10.5 - (f - 0.45) * 7 : 7.5 - (f - 0.85) * 16;
      return { x, y, z, rx: Math.max(4, r), rz: Math.max(3.5, r * 0.92), t: 0.45 + f * 0.3 };
    });

    // Thigh + calf + foot
    addLimb(34, (f) => {
      const x = side * (22 + f * 6);
      const y = 18 + f * 164;
      const z = f > 0.92 ? (f - 0.92) * 160 : Math.sin(f * Math.PI) * -4;
      const r = f < 0.45 ? 17 - f * 8 : f < 0.9 ? 13.5 - (f - 0.45) * 11 : 8.5;
      return { x, y, z, rx: Math.max(5.5, r), rz: f > 0.92 ? 12 : Math.max(5.5, r * 0.95), t: 0.62 + f * 0.3 };
    });
  }

  // 5. Crisp internal bio-luminescent stardust along torso & limbs for holographic depth
  for (let i = 0; i < 1100; i++) {
    const pick = rand();
    let x = 0;
    let y = 0;
    let z = 0;
    let t = 0.5;
    if (pick < 0.14) {
      const a = rand() * Math.PI * 2;
      const u = rand() * 2 - 1;
      const s = Math.sqrt(Math.max(0, 1 - u * u));
      x = Math.cos(a) * s * 17 * rand();
      y = -152 + u * 22;
      z = Math.sin(a) * s * 20 * rand();
      t = 0.15;
    } else if (pick < 0.65) {
      const f = rand();
      y = -102 + f * 120;
      const w = 34 + (1 - Math.abs(f - 0.15)) * 12;
      x = (rand() - 0.5) * w * 1.4;
      z = (rand() - 0.5) * 26;
      t = 0.3 + f * 0.3;
    } else {
      const side = rand() < 0.5 ? -1 : 1;
      const f = rand();
      y = 20 + f * 158;
      x = side * (22 + f * 5) + (rand() - 0.5) * 16;
      z = (rand() - 0.5) * 16;
      t = 0.68 + f * 0.25;
    }
    particles.push({
      x: x * spread,
      y: y * spread,
      z: z * spread,
      t,
      size: 0.72 + rand() * 0.55,
      alpha: 0.32 + rand() * 0.36,
    });
  }

  return {
    particles,
    filaments,
    centerY: 8,
    defaultPitch: 0.08,
    defaultDistance: 680,
  };
}

/**
 * Generates a towering 3D Cosmic Tornado Vortex (~8,400 crisp pixels) rising from a tight blazing eye into a storm anvil.
 */
function generateTornadoGeometry(spread: number): ShapeGeometry {
  const rand = seededRand(88317);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  // 1. Main spiraling funnel wall (~5,800 pixels)
  const rings = 96;
  const perRing = 60;
  let prevRingIdx = -1;
  for (let r = 0; r < rings; r++) {
    const frac = r / (rings - 1); // 0 = ground tip, 1 = upper storm anvil
    const y = (195 - frac * 390) * spread;
    const rad = (14 + Math.pow(frac, 1.85) * 195) * spread;
    const swayX = Math.sin(frac * Math.PI * 2.2) * 28 * spread * (1 - frac * 0.4);
    const swayZ = Math.cos(frac * Math.PI * 1.9) * 22 * spread * (1 - frac * 0.4);
    const ringStart = particles.length;

    for (let k = 0; k < perRing; k++) {
      const a = (k / perRing) * Math.PI * 2 + frac * 11.5;
      const jitterR = (rand() - 0.5) * (6 + frac * 22) * spread;
      const idx = particles.length;
      particles.push({
        x: swayX + Math.cos(a) * (rad + jitterR),
        y: y + (rand() - 0.5) * 6 * spread,
        z: swayZ + Math.sin(a) * (rad + jitterR),
        t: Math.min(1, 0.08 + frac * 0.85),
        size: k % 6 === 0 ? 1.45 : 0.86 + rand() * 0.4,
        alpha: 0.48 + (1 - Math.abs(frac - 0.5)) * 0.42,
      });
      if (k > 0 && k % 3 === 0) {
        filaments.push({ from: idx - 3, to: idx, alpha: 0.2 });
      }
      if (prevRingIdx >= 0 && k % 10 === 0) {
        filaments.push({ from: prevRingIdx + k, to: idx, alpha: 0.24 });
      }
    }
    prevRingIdx = ringStart;
  }

  // 2. Swirling debris cloud & ascending electric eye column (~2,400 pixels)
  for (let i = 0; i < 1600; i++) {
    const frac = Math.pow(rand(), 0.72);
    const y = (195 - frac * 390) * spread;
    const rad = (24 + Math.pow(frac, 1.55) * 245) * (0.85 + rand() * 0.35) * spread;
    const a = rand() * Math.PI * 2;
    particles.push({
      x: Math.cos(a) * rad,
      y,
      z: Math.sin(a) * rad,
      t: Math.min(1, frac * 0.92 + 0.05),
      size: 0.75 + rand() * 0.75,
      alpha: 0.36 + rand() * 0.42,
    });
  }
  for (let i = 0; i < 800; i++) {
    const frac = rand();
    const y = (195 - frac * 375) * spread;
    const r = (rand() * 14 + frac * 18) * spread;
    const a = rand() * Math.PI * 2;
    particles.push({
      x: Math.sin(frac * Math.PI * 2.2) * 28 * spread * (1 - frac * 0.4) + Math.cos(a) * r,
      y,
      z: Math.cos(frac * Math.PI * 1.9) * 22 * spread * (1 - frac * 0.4) + Math.sin(a) * r,
      t: 0.04 + frac * 0.22,
      size: 1.2 + rand() * 0.5,
      alpha: 0.85,
    });
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.14,
    defaultDistance: 680,
  };
}

/**
 * Generates a hypnotic 3D Magnetic Flux Torus (~8,400 pixels) with braided helical plasma coils.
 */
function generateTorusGeometry(spread: number, style: TorusStyle = 'tokamak'): ShapeGeometry {
  const rand = seededRand(style === 'mobius' ? 55331 : style === 'triple' ? 55417 : 55213);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (style === 'mobius') {
    // Twisted single-sided Möbius ribbon with luminous edge rails
    const uSteps = 260;
    const vSteps = 24;
    const R = 166 * spread;
    const halfW = 54 * spread;
    for (let iu = 0; iu < uSteps; iu++) {
      const u = (iu / uSteps) * Math.PI * 2;
      const cosU = Math.cos(u), sinU = Math.sin(u);
      const halfU = u * 0.5;
      const cosH = Math.cos(halfU), sinH = Math.sin(halfU);
      for (let iv = 0; iv < vSteps; iv++) {
        const vf = iv / (vSteps - 1);
        const w = (vf - 0.5) * 2 * halfW;
        const rad = R + w * cosH;
        const isEdge = iv === 0 || iv === vSteps - 1;
        const idx = particles.length;
        particles.push({
          x: cosU * rad,
          y: w * sinH,
          z: sinU * rad,
          t: (u / (Math.PI * 2) + vf * 0.25) % 1,
          size: isEdge ? 1.45 : 0.78 + rand() * 0.35,
          alpha: isEdge ? 0.92 : 0.45 + Math.abs(vf - 0.5) * 0.42,
        });
        if (isEdge && iu > 0 && iu % 2 === 0) {
          filaments.push({ from: idx - vSteps * 2, to: idx, alpha: 0.32 });
        }
      }
    }
    // Fine ambient dust skimming the twisted ribbon
    for (let i = 0; i < 1600; i++) {
      const u = rand() * Math.PI * 2;
      const w = (rand() - 0.5) * 2.25 * halfW;
      const rad = R + w * Math.cos(u * 0.5);
      particles.push({
        x: Math.cos(u) * rad,
        y: w * Math.sin(u * 0.5) + (rand() - 0.5) * 14 * spread,
        z: Math.sin(u) * rad,
        t: rand(),
        size: 0.65 + rand() * 0.55,
        alpha: 0.34 + rand() * 0.38,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.38, defaultDistance: 610 };
  }

  if (style === 'triple') {
    // 3 interlocked Borromean-style orthogonal particle rings + plasma core sparks
    const rings: Array<{ rx: number; rz: number; rad: number; tube: number; t: number }> = [
      { rx: 0, rz: 0, rad: 162 * spread, tube: 20 * spread, t: 0.12 },
      { rx: Math.PI / 2, rz: 0.18, rad: 162 * spread, tube: 20 * spread, t: 0.48 },
      { rx: Math.PI / 2, rz: Math.PI / 2 - 0.18, rad: 162 * spread, tube: 20 * spread, t: 0.82 },
    ];
    for (const rg of rings) {
      const cx = Math.cos(rg.rx), sx = Math.sin(rg.rx);
      const cz = Math.cos(rg.rz), sz = Math.sin(rg.rz);
      const strands = 7;
      const steps = 320;
      for (let st = 0; st < strands; st++) {
        const phi0 = (st / strands) * Math.PI * 2;
        let prev = -1;
        for (let k = 0; k < steps; k++) {
          const u = (k / steps) * Math.PI * 2;
          const v = phi0 + u * 2.0;
          const rad = rg.rad + Math.cos(v) * rg.tube;
          const lx = Math.cos(u) * rad;
          const ly = Math.sin(v) * rg.tube;
          const lz = Math.sin(u) * rad;
          const y1 = ly * cx - lz * sx;
          const z1 = ly * sx + lz * cx;
          const x2 = lx * cz - y1 * sz;
          const y2 = lx * sz + y1 * cz;
          const idx = particles.length;
          particles.push({
            x: x2,
            y: y2,
            z: z1,
            t: (rg.t + (k / steps) * 0.16) % 1,
            size: k % 8 === 0 ? 1.45 : 0.88,
            alpha: 0.65 + (Math.cos(v) + 1) * 0.16,
          });
          if (prev >= 0 && k % 4 === 0) {
            filaments.push({ from: prev, to: idx, alpha: 0.22 });
          }
          if (k % 4 === 0) prev = idx;
        }
      }
    }
    for (let i = 0; i < 1200; i++) {
      const phi = Math.acos(2 * rand() - 1);
      const th = rand() * Math.PI * 2;
      const r = Math.pow(rand(), 0.85) * 48 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(th) * r,
        y: Math.cos(phi) * r,
        z: Math.sin(phi) * Math.sin(th) * r,
        t: 0.08 + rand() * 0.25,
        size: 0.85 + rand() * 0.6,
        alpha: 0.62 + rand() * 0.3,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.32, defaultDistance: 630 };
  }

  const majorR = 148 * spread;
  const minorR = 66 * spread;
  const coils = 28;
  const steps = 220;

  for (let c = 0; c < coils; c++) {
    const basePhi = (c / coils) * Math.PI * 2;
    const twist = c % 2 === 0 ? 1 : -1;
    let prev = -1;
    for (let k = 0; k < steps; k++) {
      const u = (k / steps) * Math.PI * 2;
      const v = basePhi + u * 3.0 * twist;
      const rad = majorR + Math.cos(v) * minorR;
      const idx = particles.length;
      particles.push({
        x: Math.cos(u) * rad,
        y: Math.sin(v) * minorR,
        z: Math.sin(u) * rad,
        t: (c / coils + k / steps) % 1,
        size: k % 4 === 0 ? 1.38 : 0.88,
        alpha: 0.56 + (Math.cos(v) + 1) * 0.22,
      });
      if (prev >= 0 && k % 3 === 0) {
        filaments.push({ from: prev, to: idx, alpha: 0.24 });
      }
      if (k % 3 === 0) prev = idx;
    }
  }

  // Blazing central plasma core ring inside the torus tube
  for (let i = 0; i < 1800; i++) {
    const u = rand() * Math.PI * 2;
    const innerR = (rand() * 26) * spread;
    const v = rand() * Math.PI * 2;
    const rad = majorR + Math.cos(v) * innerR;
    particles.push({
      x: Math.cos(u) * rad,
      y: Math.sin(v) * innerR,
      z: Math.sin(u) * rad,
      t: 0.04 + rand() * 0.16,
      size: 1.05 + rand() * 0.55,
      alpha: 0.72 + rand() * 0.24,
    });
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.42,
    defaultDistance: 610,
  };
}

/**
 * Generates a Portal with 3 distinct sci-fi styles (~8,400 pixels): stargate, hyperring (nested gyroscopic astrolabe), or rift (vertical dimensional tear).
 */
function generatePortalGeometry(spread: number, style: PortalStyle = 'stargate'): ShapeGeometry {
  const rand = seededRand(style === 'hyperring' ? 67103 : style === 'rift' ? 67411 : 66923);
  const particles: StructureParticle[] = [];
  const filaments: StructureFilament[] = [];

  if (style === 'hyperring') {
    // Celestial Astrolabe: 3 nested gyroscopic energy rings surrounding a glowing singularity core
    const rings = [
      { rad: 214 * spread, rx: 0.12, rz: 0.0, t: 0.82, bands: 5, count: 440 },
      { rad: 162 * spread, rx: 1.02, rz: 0.45, t: 0.48, bands: 5, count: 380 },
      { rad: 112 * spread, rx: -0.78, rz: 1.12, t: 0.18, bands: 4, count: 320 },
    ];
    for (const rg of rings) {
      const cx = Math.cos(rg.rx), sx = Math.sin(rg.rx);
      const cz = Math.cos(rg.rz), sz = Math.sin(rg.rz);
      for (let b = 0; b < rg.bands; b++) {
        const off = ((b - (rg.bands - 1) * 0.5) * 6.5) * spread;
        let prev = -1;
        for (let k = 0; k < rg.count; k++) {
          const a = (k / rg.count) * Math.PI * 2;
          const tick = k % 36 === 0 ? 1.07 : 1.0;
          const lx = Math.cos(a) * rg.rad * tick;
          const lz = Math.sin(a) * rg.rad * tick;
          const y1 = off * cx - lz * sx;
          const z1 = off * sx + lz * cx;
          const x2 = lx * cz - y1 * sz;
          const y2 = lx * sz + y1 * cz;
          const idx = particles.length;
          particles.push({
            x: x2,
            y: y2,
            z: z1,
            t: tick > 1 ? 0.06 : rg.t,
            size: tick > 1 ? 1.7 : 0.92,
            alpha: 0.86,
          });
          if (prev >= 0 && k % 4 === 0) {
            filaments.push({ from: prev, to: idx, alpha: 0.25 });
          }
          if (k % 4 === 0) prev = idx;
        }
      }
    }
    // Pulsing central singularity vortex orb
    for (let i = 0; i < 1800; i++) {
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      const rr = Math.pow(rand(), 0.72) * 58 * spread;
      particles.push({
        x: Math.sin(phi) * Math.cos(theta) * rr,
        y: Math.cos(phi) * rr,
        z: Math.sin(phi) * Math.sin(theta) * rr,
        t: 0.04 + (rr / (58 * spread)) * 0.22,
        size: 1.05 + rand() * 0.55,
        alpha: 0.85,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.22, defaultDistance: 640 };
  }

  if (style === 'rift') {
    // Dramatic vertical Dimensional Spacetime Rift tearing open a shimmering curtain
    const height = 225 * spread;
    for (let side of [-1, 1]) {
      let prev = -1;
      for (let i = 0; i < 900; i++) {
        const f = i / 899; // 0 bottom .. 1 top
        const y = (f * 2 - 1) * height;
        const openProfile = Math.sin(f * Math.PI);
        const jag = Math.sin(f * 27) * 9 + Math.cos(f * 43) * 5;
        const x = (side * (openProfile * 76 + 4) + jag * (0.4 + openProfile * 0.6)) * spread;
        const z = (rand() - 0.5) * 18 * spread;
        const idx = particles.length;
        particles.push({
          x,
          y,
          z,
          t: 0.06 + Math.abs(f - 0.5) * 0.38,
          size: i % 8 === 0 ? 1.65 : 1.05,
          alpha: 0.92,
        });
        if (prev >= 0 && i % 4 === 0) {
          filaments.push({ from: prev, to: idx, alpha: 0.32 });
        }
        if (i % 4 === 0) prev = idx;
      }
    }
    // Glowing inner dimensional vortex curtain & fleeing energy arcs
    for (let i = 0; i < 4800; i++) {
      const f = rand();
      const y = (f * 2 - 1) * height;
      const openProfile = Math.sin(f * Math.PI);
      const u = (rand() - 0.5) * 2;
      const x = u * openProfile * 76 * spread;
      const z = (rand() - 0.5) * (16 + openProfile * 44) * spread;
      particles.push({
        x,
        y,
        z,
        t: Math.min(1, 0.25 + Math.abs(u) * 0.68),
        size: 0.78 + rand() * 0.75,
        alpha: 0.48 + (1 - Math.abs(u)) * 0.42,
      });
    }
    // Escaping dimensional sparks fanning out from the tear
    for (let i = 0; i < 1800; i++) {
      const f = rand();
      const side = rand() < 0.5 ? -1 : 1;
      const y = (f * 2 - 1) * height * 0.92;
      const dist = (Math.sin(f * Math.PI) * 84 + Math.pow(rand(), 1.3) * 135) * spread;
      particles.push({
        x: side * dist,
        y: y + (rand() - 0.5) * 24 * spread,
        z: (rand() - 0.5) * 110 * spread,
        t: 0.55 + rand() * 0.42,
        size: 0.75 + rand() * 0.65,
        alpha: 0.32 + rand() * 0.38,
      });
    }
    return { particles, filaments, centerY: 0, defaultPitch: 0.12, defaultDistance: 640 };
  }

  // 1. Heavy layered outer Stargate ring (~3,600 pixels)
  const rings = 5;
  for (let r = 0; r < rings; r++) {
    const rad = (172 + r * 14) * spread;
    const zOff = ((r - 2) * 11) * spread;
    const count = 720;
    const ringStart = particles.length;
    for (let k = 0; k < count; k++) {
      const a = (k / count) * Math.PI * 2;
      const chevron = k % 80 < 8 ? 1.08 : 1.0;
      const idx = particles.length;
      particles.push({
        x: Math.cos(a) * rad * chevron,
        y: Math.sin(a) * rad * chevron,
        z: zOff + (rand() - 0.5) * 6 * spread,
        t: r === 0 ? 0.08 : Math.min(1, 0.2 + r * 0.16 + (chevron > 1 ? 0.18 : 0)),
        size: chevron > 1 ? 1.65 : r % 2 === 0 ? 1.32 : 0.9,
        alpha: chevron > 1 ? 0.96 : 0.72,
      });
      if (k > 0 && k % 6 === 0) {
        filaments.push({ from: idx - 6, to: idx, alpha: 0.28 });
      }
    }
    filaments.push({ from: particles.length - 1, to: ringStart, alpha: 0.28 });
  }

  // 2. 9 Luminous radial chevron pylons anchored around the portal ring
  for (let ch = 0; ch < 9; ch++) {
    const a = (ch / 9) * Math.PI * 2 - Math.PI * 0.5;
    for (let s = 0; s < 32; s++) {
      const sf = s / 31;
      const rr = (158 + sf * 84) * spread;
      const w = (1 - sf * 0.55) * 14 * spread;
      for (const side of [-1, 1]) {
        particles.push({
          x: Math.cos(a) * rr - Math.sin(a) * side * w,
          y: Math.sin(a) * rr + Math.cos(a) * side * w,
          z: (rand() - 0.5) * 28 * spread,
          t: 0.05 + sf * 0.15,
          size: 1.35,
          alpha: 0.9,
        });
      }
    }
  }

  // 3. Rippling liquid Wormhole Event Horizon aperture + streaming depth tunnel (~4,200 pixels)
  for (let i = 0; i < 2400; i++) {
    const frac = Math.sqrt(rand());
    const rad = frac * 166 * spread;
    const a = rand() * Math.PI * 2;
    const ripple = Math.sin(frac * 18) * 10 * spread;
    particles.push({
      x: Math.cos(a) * rad,
      y: Math.sin(a) * rad,
      z: ripple,
      t: Math.min(1, 0.14 + frac * 0.72),
      size: 0.8 + rand() * 0.65,
      alpha: 0.45 + (1 - frac * 0.4) * 0.45,
    });
  }
  for (let i = 0; i < 1800; i++) {
    const depth = rand();
    const z = -depth * 320 * spread;
    const rad = (24 + Math.pow(depth, 0.62) * 148) * (0.9 + rand() * 0.18) * spread;
    const a = rand() * Math.PI * 2 + depth * 6.5;
    particles.push({
      x: Math.cos(a) * rad,
      y: Math.sin(a) * rad,
      z,
      t: Math.min(1, 0.08 + depth * 0.85),
      size: 0.9 + rand() * 0.55,
      alpha: (1 - depth * 0.68) * 0.78,
    });
  }

  return {
    particles,
    filaments,
    centerY: 0,
    defaultPitch: 0.16,
    defaultDistance: 650,
  };
}

const SHAPE_GEO_CACHE = new Map<string, ShapeGeometry>();
const SHAPE_GEO_CACHE_MAX = 18;

function buildUncachedShapeGeometry(
  shape: GraphShapeMode,
  spread: number,
  atomStyle: AtomStyle,
  dnaStyle: DnaStyle,
  blackHoleStyle: BlackHoleStyle,
  planetStyle: PlanetStyle,
  galaxyStyle: GalaxyStyle,
  portalStyle: PortalStyle,
  torusStyle: TorusStyle,
  crystalStyle: CrystalStyle,
  waveStyle: WaveStyle,
  constellationStyle: ConstellationStyle
): ShapeGeometry {
  switch (shape) {
    case 'brain':
      return generateBrainGeometry(spread);
    case 'heart':
      return generateHeartGeometry(spread);
    case 'body':
      return generateBodyGeometry(spread);
    case 'tornado':
      return generateTornadoGeometry(spread);
    case 'torus':
      return generateTorusGeometry(spread, torusStyle);
    case 'portal':
      return generatePortalGeometry(spread, portalStyle);
    case 'atom':
      return generateAtomGeometry(atomStyle, spread);
    case 'helix':
      return generateHelixGeometry(dnaStyle, spread);
    case 'sphere':
      return generateSphereGeometry(spread, crystalStyle);
    case 'layers':
      return generateLayersGeometry(spread, waveStyle);
    case 'blackhole':
      return generateBlackHoleGeometry(blackHoleStyle, spread);
    case 'galaxy':
      return generateGalaxyGeometry(spread, galaxyStyle);
    case 'planet':
      return generatePlanetGeometry(spread, planetStyle);
    case 'tesseract':
      return generateTesseractGeometry(spread);
    case 'timeline':
      return generateAmbientGeometry('timeline', spread);
    case 'clusters':
    default:
      return generateAmbientGeometry('clusters', spread, constellationStyle);
  }
}

export function generateShapeGeometry(
  shape: GraphShapeMode,
  spread: number,
  atomStyle: AtomStyle = 'bohr',
  dnaStyle: DnaStyle = 'double',
  blackHoleStyle: BlackHoleStyle = 'supermassive',
  planetStyle: PlanetStyle = 'saturn',
  galaxyStyle: GalaxyStyle = 'spiral',
  portalStyle: PortalStyle = 'stargate',
  torusStyle: TorusStyle = 'tokamak',
  crystalStyle: CrystalStyle = 'armillary',
  waveStyle: WaveStyle = 'strata',
  constellationStyle: ConstellationStyle = 'clusters'
): ShapeGeometry {
  const subtype =
    shape === 'atom'
      ? atomStyle
      : shape === 'helix'
        ? dnaStyle
        : shape === 'blackhole'
          ? blackHoleStyle
          : shape === 'planet'
            ? planetStyle
            : shape === 'galaxy'
              ? galaxyStyle
              : shape === 'portal'
                ? portalStyle
                : shape === 'torus'
                  ? torusStyle
                  : shape === 'sphere'
                    ? crystalStyle
                    : shape === 'layers'
                      ? waveStyle
                      : shape === 'clusters'
                        ? constellationStyle
                        : '';
  const key = `${shape}|${spread.toFixed(2)}|${subtype}`;
  const cached = SHAPE_GEO_CACHE.get(key);
  if (cached) {
    SHAPE_GEO_CACHE.delete(key);
    SHAPE_GEO_CACHE.set(key, cached);
    return cached;
  }
  const built = buildUncachedShapeGeometry(
    shape,
    spread,
    atomStyle,
    dnaStyle,
    blackHoleStyle,
    planetStyle,
    galaxyStyle,
    portalStyle,
    torusStyle,
    crystalStyle,
    waveStyle,
    constellationStyle
  );
  if (SHAPE_GEO_CACHE.size >= SHAPE_GEO_CACHE_MAX) {
    const oldest = SHAPE_GEO_CACHE.keys().next().value;
    if (oldest !== undefined) SHAPE_GEO_CACHE.delete(oldest);
  }
  SHAPE_GEO_CACHE.set(key, built);
  return built;
}

/** Maps a real Notion node into a target 3D position matching the selected macro form. */
export function computeNodeTarget3D(
  shape: GraphShapeMode,
  index: number,
  total: number,
  seed: number,
  clusterCenter: Vec3,
  spread: number,
  chronologyFrac: number,
  layerIndex = 0,
  layerCount = 1,
  atomStyle: AtomStyle = 'bohr',
  dnaStyle: DnaStyle = 'double',
  blackHoleStyle: BlackHoleStyle = 'supermassive',
  planetStyle: PlanetStyle = 'saturn',
  galaxyStyle: GalaxyStyle = 'spiral',
  portalStyle: PortalStyle = 'stargate',
  torusStyle: TorusStyle = 'tokamak',
  crystalStyle: CrystalStyle = 'armillary',
  waveStyle: WaveStyle = 'strata',
  constellationStyle: ConstellationStyle = 'clusters'
): Vec3 {
  const safeTotal = Math.max(total, 1);
  const r1 = (Math.sin(seed * 12.9898) * 43758.5453) % 1;
  const r2 = (Math.sin(seed * 78.233) * 43758.5453) % 1;
  const u = Math.abs(r1);
  const v = Math.abs(r2);

  switch (shape) {
    case 'brain': {
      const hemi = index % 2 === 0 ? -1 : 1;
      const phi = Math.acos(2 * u - 1);
      const theta = v * Math.PI * 2;
      const ny = Math.cos(phi);
      const nz = Math.sin(phi) * Math.sin(theta);
      const bottomTuck = ny > 0.35 ? 1 - (ny - 0.35) * 0.28 : 1;
      const frontRound = nz > 0 ? 1 - nz * 0.08 : 1;
      const shell = (0.34 + (index % 5) * 0.09) * bottomTuck * frontRound;
      const x = hemi * (16 + Math.abs(Math.sin(phi) * Math.cos(theta)) * 76 * shell);
      const y = -8 + ny * 92 * shell;
      const z = nz * 122 * shell;
      return { x: x * spread, y: y * spread, z: z * spread };
    }
    case 'heart': {
      const a = (index / safeTotal) * Math.PI * 2;
      const fill = 0.28 + (index % 5) * 0.085;
      const sinA = Math.sin(a);
      const hx = 16 * sinA * sinA * sinA;
      const hy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
      const zTaper = Math.max(0.22, 1 - Math.abs(hy) / 24) * (1 - fill * 0.42);
      return {
        x: hx * 9.2 * fill * spread,
        y: (hy * 9.2 - 12) * fill * spread,
        z: (u - 0.5) * 68 * zTaper * spread,
      };
    }
    case 'body': {
      const region = index % 10;
      const side = index % 2 === 0 ? -1 : 1;
      if (region === 0) {
        // Head
        const phi = Math.acos(2 * u - 1);
        const theta = v * Math.PI * 2;
        return {
          x: Math.sin(phi) * Math.cos(theta) * 20 * spread,
          y: (-152 + Math.cos(phi) * 24) * spread,
          z: Math.sin(phi) * Math.sin(theta) * 22 * spread,
        };
      }
      if (region <= 5) {
        // Torso
        const f = ((index / safeTotal) * 3.7) % 1;
        const y = -102 + f * 120;
        const rx = f < 0.2 ? 48 : f < 0.65 ? 36 : 42;
        const a = u * Math.PI * 2;
        const shell = 0.45 + v * 0.55;
        return {
          x: Math.cos(a) * rx * shell * spread,
          y: y * spread,
          z: Math.sin(a) * 22 * shell * spread,
        };
      }
      if (region <= 7) {
        // Arms
        const f = u;
        return {
          x: side * (52 + f * 36) * spread,
          y: (-90 + f * 116) * spread,
          z: ((v - 0.5) * 16 + f * 8) * spread,
        };
      }
      // Legs
      const f = u;
      return {
        x: side * (22 + f * 6 + (v - 0.5) * 14) * spread,
        y: (22 + f * 154) * spread,
        z: ((v - 0.5) * 16) * spread,
      };
    }
    case 'tornado': {
      const frac = 0.08 + 0.84 * (index / Math.max(1, safeTotal - 1));
      const y = (165 - frac * 330) * spread;
      const hNorm = 1 - frac; // 0 = bottom tip, 1 = upper funnel
      const bendX = Math.sin(hNorm * 3.8) * 25.7 * spread;
      const bendZ = Math.cos(hNorm * 3.1) * 16.0 * spread;
      const funnelR = (14 + Math.pow(hNorm, 2.2) * 125) * (0.28 + (index % 4) * 0.16) * spread;
      const a = frac * Math.PI * 8 + u * 0.6;
      return { x: bendX + Math.cos(a) * funnelR, y, z: bendZ + Math.sin(a) * funnelR };
    }
    case 'torus': {
      if (torusStyle === 'mobius') {
        const angU = (index / safeTotal) * Math.PI * 2;
        const w = (u - 0.5) * 86 * spread;
        const rad = 166 * spread + w * Math.cos(angU * 0.5);
        return { x: Math.cos(angU) * rad, y: w * Math.sin(angU * 0.5), z: Math.sin(angU) * rad };
      }
      if (torusStyle === 'triple') {
        const ring = index % 3;
        const ang = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.4;
        const r = 162 * spread;
        const lx = Math.cos(ang) * r;
        const ly = (v - 0.5) * 18 * spread;
        const lz = Math.sin(ang) * r;
        if (ring === 0) return { x: lx, y: ly, z: lz };
        if (ring === 1) return { x: lx, y: -lz, z: ly };
        return { x: ly, y: lx, z: lz };
      }
      const majorR = 148 * spread;
      const minorR = 34 * spread;
      const angU = (index / safeTotal) * Math.PI * 2 * 2;
      const angV = index * 2.39996;
      const rad = majorR + Math.cos(angV) * minorR;
      return { x: Math.cos(angU) * rad, y: Math.sin(angV) * minorR, z: Math.sin(angU) * rad };
    }
    case 'portal': {
      if (portalStyle === 'rift') {
        const f = 0.14 + 0.72 * ((index + 0.5) / safeTotal);
        const y = (f * 2 - 1) * 185 * spread;
        const x = (u - 0.5) * 2 * Math.sin(f * Math.PI) * 52 * spread;
        const z = (v - 0.5) * 22 * spread;
        return { x, y, z };
      }
      if (portalStyle === 'hyperring') {
        if (index < safeTotal * 0.25) {
          const phi = Math.acos(2 * u - 1);
          const theta = v * Math.PI * 2;
          const rr = (14 + (index % 4) * 8) * spread;
          return {
            x: Math.sin(phi) * Math.cos(theta) * rr,
            y: Math.cos(phi) * rr,
            z: Math.sin(phi) * Math.sin(theta) * rr,
          };
        }
        const configs = [
          { rad: 214 * spread, rx: 0.12, rz: 0.0 },
          { rad: 162 * spread, rx: 1.02, rz: 0.45 },
          { rad: 112 * spread, rx: -0.78, rz: 1.12 },
        ];
        const rg = configs[index % 3];
        const a = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.4;
        const lx = Math.cos(a) * rg.rad;
        const lz = Math.sin(a) * rg.rad;
        const y1 = -lz * Math.sin(rg.rx);
        const z1 = lz * Math.cos(rg.rx);
        return {
          x: lx * Math.cos(rg.rz) - y1 * Math.sin(rg.rz),
          y: lx * Math.sin(rg.rz) + y1 * Math.cos(rg.rz),
          z: z1,
        };
      }
      // Stargate: nodes embedded inside the glowing Event Horizon face & ring chevrons
      const isRing = index % 4 === 0;
      const a = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.35;
      const rad = isRing ? 182 * spread : (24 + Math.sqrt((index + 1) / safeTotal) * 124) * spread;
      const z = isRing ? (v - 0.5) * 10 * spread : Math.sin(rad * 0.05) * 8 * spread;
      return { x: Math.cos(a) * rad, y: Math.sin(a) * rad, z };
    }
    case 'atom': {
      // Core nucleus receives important/root nodes (first 20%)
      const isCore = index < Math.max(2, safeTotal * 0.2);
      if (isCore) {
        const phi = Math.acos(2 * u - 1);
        const theta = v * Math.PI * 2;
        const nr = (6 + (index % 4) * 3.8) * spread;
        return {
          x: Math.sin(phi) * Math.cos(theta) * nr,
          y: Math.cos(phi) * nr,
          z: Math.sin(phi) * Math.sin(theta) * nr,
        };
      }

      if (atomStyle === 'quantum') {
        const axis = index % 3;
        const sign = index % 2 === 0 ? 1 : -1;
        const frac = 0.22 + ((index % safeTotal) / safeTotal) * 0.7;
        const dist = (32 + frac * 116) * spread * sign;
        const rad = Math.sin(frac * Math.PI) * 24 * spread * u;
        const a = v * Math.PI * 2;
        const off1 = Math.cos(a) * rad;
        const off2 = Math.sin(a) * rad;
        return {
          x: axis === 0 ? dist : off1,
          y: axis === 1 ? dist : axis === 0 ? off1 : off2,
          z: axis === 2 ? dist : off2,
        };
      }

      if (atomStyle === 'rutherford') {
        const orb = index % 4;
        const a = (index / safeTotal) * Math.PI * 2 * 2 + u * 0.5;
        const majorR = 205 * spread;
        const minorR = 92 * spread;
        const lx = Math.cos(a) * majorR;
        const lz = Math.sin(a) * minorR;
        const ly = Math.sin(a) * 0.3 * minorR;

        const rx = orb === 0 ? 0.58 : orb === 1 ? -0.58 : 0;
        const ry = orb === 2 ? 0.58 : orb === 3 ? -0.58 : 0;
        const rz = orb === 0 ? 0.22 : orb === 1 ? -0.22 : orb === 2 ? -0.58 : 0.58;

        const cosX = Math.cos(rx);
        const sinX = Math.sin(rx);
        const cosY = Math.cos(ry);
        const sinY = Math.sin(ry);
        const cosZ = Math.cos(rz);
        const sinZ = Math.sin(rz);

        const x1 = lx * cosY - lz * sinY;
        const z1 = lx * sinY + lz * cosY;
        const y2 = ly * cosX - z1 * sinX;
        const z2 = ly * sinX + z1 * cosX;
        const x3 = x1 * cosZ - y2 * sinZ;
        const y3 = x1 * sinZ + y2 * cosZ;
        return { x: x3, y: y3, z: z2 };
      }

      if (atomStyle === 'fusion') {
        const R = 182 * spread;
        const r = (24 + (index % 3) * 10) * spread;
        const theta = (index / safeTotal) * Math.PI * 2;
        const phi = theta * 3.0 + (index % 4) * (Math.PI / 2);
        const rad = R + r * Math.cos(phi);
        return {
          x: Math.cos(theta) * rad,
          y: r * Math.sin(phi),
          z: Math.sin(theta) * rad,
        };
      }

      // Default Bohr: nodes sit directly along K, L, M, N electron shells
      const shellIdx = index % 4;
      const shellRadii = [72, 136, 202, 268];
      const rad = shellRadii[shellIdx] * spread;
      const angle = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.3;
      return {
        x: Math.cos(angle) * rad,
        y: (v - 0.5) * 4 * spread,
        z: Math.sin(angle) * rad,
      };
    }
    case 'sphere': {
      // Enclosed cleanly inside the sphere/crystal subtype
      if (crystalStyle === 'octa') {
        const s = (index % 2 === 0 ? 136 : 92) * spread;
        const phi = Math.acos(2 * u - 1);
        const theta = v * Math.PI * 2;
        const dx = Math.sin(phi) * Math.cos(theta);
        const dy = Math.cos(phi);
        const dz = Math.sin(phi) * Math.sin(theta);
        const l1 = Math.abs(dx) + Math.abs(dy) + Math.abs(dz) || 1;
        return { x: (dx / l1) * s, y: (dy / l1) * s * 1.15, z: (dz / l1) * s };
      }
      if (crystalStyle === 'geodesic') {
        const phi = Math.acos(1 - (2 * (index + 0.5)) / safeTotal);
        const theta = Math.PI * (1 + Math.sqrt(5)) * index;
        const r = 178 * spread;
        return {
          x: Math.sin(phi) * Math.cos(theta) * r,
          y: Math.cos(phi) * r,
          z: Math.sin(phi) * Math.sin(theta) * r,
        };
      }
      const phi = Math.acos(2 * u - 1);
      const theta = v * Math.PI * 2;
      const burstR = (24 + (index % 5) * 9) * spread;
      const cx = clusterCenter.x * 0.56;
      const cy = clusterCenter.y * 0.56;
      const cz = clusterCenter.z * 0.56;
      const tx = cx + Math.sin(phi) * Math.cos(theta) * burstR;
      const ty = cy + Math.cos(phi) * burstR;
      const tz = cz + Math.sin(phi) * Math.sin(theta) * burstR;
      const mag = Math.hypot(tx, ty, tz) || 1;
      const maxR = 165 * spread;
      if (mag > maxR) {
        const s = maxR / mag;
        return { x: tx * s, y: ty * s, z: tz * s };
      }
      return { x: tx, y: ty, z: tz };
    }
    case 'layers': {
      if (waveStyle === 'ocean') {
        const cf = 0.08 + 0.84 * ((index % 12) / 11);
        const rf = 0.08 + 0.84 * Math.floor(index / 12) / Math.max(1, Math.floor(safeTotal / 12));
        const x = (cf - 0.5) * 400 * spread;
        const z = (rf - 0.5) * 300 * spread;
        const y = (Math.sin(cf * Math.PI * 3.4 + rf * 1.8) * 34 + Math.cos(rf * Math.PI * 2.6 - cf * 2.1) * 26) * spread;
        return { x, y, z };
      }
      if (waveStyle === 'interference') {
        const cf = (index + 0.5) / safeTotal;
        const a = index * 2.39996;
        const rad = Math.sqrt(cf) * 195 * spread;
        const x = Math.cos(a) * rad;
        const z = Math.sin(a) * rad;
        const dA = Math.hypot(x + 96 * spread, z + 26 * spread) / (26 * spread);
        const dB = Math.hypot(x - 96 * spread, z - 26 * spread) / (26 * spread);
        const y = (Math.cos(dA * 2.1) / (1 + dA * 0.14) + Math.cos(dB * 2.1) / (1 + dB * 0.14)) * 52 * spread;
        return { x, y, z };
      }
      // Directly locked onto the 4 stacked holographic strata circuit planes
      const strataCount = 4;
      const strataIdx = (layerIndex + (layerCount > 4 ? 0 : 0)) % strataCount;
      const frac = strataIdx / (strataCount - 1);
      const y = (frac - 0.5) * 240 * spread;
      const angle = index * 2.39996 + u * 0.5;
      const rad = (20 + Math.sqrt((index + 1) / safeTotal) * 126) * spread;
      return {
        x: Math.cos(angle) * rad,
        y,
        z: Math.sin(angle) * rad,
      };
    }
    case 'blackhole': {
      const bh = blackHoleStyle === 'gargantua' ? 'supermassive' : blackHoleStyle === 'void' ? 'abyssal' : blackHoleStyle;
      const frac = 0.1 + (index / safeTotal) * 0.84;
      if (bh === 'quasar') {
        if (index % 4 === 0) {
          const dir = index % 8 === 0 ? 1 : -1;
          const jFrac = index / safeTotal;
          const y = dir * (78 + jFrac * 225) * spread;
          const r = (10 + jFrac * 28) * spread;
          const a = index * 1.9 + u * Math.PI;
          return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
        }
        const r = (74 + frac * 185) * spread;
        const a = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.4;
        return { x: Math.cos(a) * r, y: (v - 0.5) * 18 * spread, z: Math.sin(a) * r };
      }
      if (bh === 'kerr') {
        const tilt = index % 2 === 0 ? 0.38 : -0.31;
        const cosT = Math.cos(tilt);
        const sinT = Math.sin(tilt);
        const r = (82 + frac * 185) * spread;
        const a = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.5;
        const lx = Math.cos(a) * r;
        const lz = Math.sin(a) * r;
        return { x: lx, y: -lz * sinT, z: lz * cosT };
      }
      if (bh === 'lens') {
        const ringRadii = [110, 175, 245];
        const tilts = [0.12, -0.22, 0.3];
        const pick = index % 3;
        const r = ringRadii[pick] * spread;
        const a = (index / safeTotal) * Math.PI * 2 * 3;
        const lx = Math.cos(a) * r;
        const ly = Math.sin(a) * r;
        return { x: lx, y: ly * Math.cos(tilts[pick]), z: ly * Math.sin(tilts[pick]) };
      }
      if (bh === 'abyssal') {
        const r = (98 + frac * 195) * spread;
        const a = (index / safeTotal) * Math.PI * 2 * 4 + (1 - frac) * 3.8;
        const funnelY = -Math.pow(1 - frac, 2.1) * 165 * spread;
        return { x: Math.cos(a) * r, y: funnelY + (v - 0.5) * 10 * spread, z: Math.sin(a) * r };
      }
      if (bh === 'schwarzschild') {
        if (index % 3 === 0) {
          const phi = Math.acos(2 * u - 1);
          const theta = v * Math.PI * 2;
          const sr = (92 + frac * 115) * spread;
          return {
            x: Math.sin(phi) * Math.cos(theta) * sr,
            y: Math.cos(phi) * sr,
            z: Math.sin(phi) * Math.sin(theta) * sr,
          };
        }
        const r = (100 + frac * 175) * spread;
        const a = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.4;
        return { x: Math.cos(a) * r, y: (v - 0.5) * 4 * spread, z: Math.sin(a) * r };
      }
      // Supermassive (Gargantua) — embedded strictly inside the luminous accretion disk & photon arch
      if (index % 5 === 0) {
        const archR = (76 + frac * 62) * spread;
        const signY = index % 10 === 0 ? 1 : -1;
        const a = (index / safeTotal) * Math.PI * 2 * 2;
        return { x: Math.cos(a) * archR, y: signY * (32 + Math.abs(Math.sin(a)) * 56) * spread, z: Math.sin(a) * archR * 0.68 };
      }
      const r = (76 + frac * 190) * spread;
      const a = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.4;
      const y = (v - 0.5) * 6 * spread;
      return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
    }
    case 'galaxy': {
      if (galaxyStyle === 'ring') {
        const inCore = index < safeTotal * 0.32;
        const a = (index / safeTotal) * Math.PI * 2 * (inCore ? 2 : 1.5);
        const r = (inCore ? 16 + u * 48 : 216 + u * 62) * spread;
        const y = (v - 0.5) * (inCore ? 28 : 18) * spread;
        return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
      }
      if (galaxyStyle === 'barred') {
        const inBar = index < safeTotal * 0.28;
        if (inBar) {
          const along = ((index + 0.5) / Math.max(1, safeTotal * 0.28)) * 2 - 1;
          return { x: along * 108 * spread, y: (v - 0.5) * 16 * spread, z: (u - 0.5) * 24 * spread };
        }
        const arm = index & 1;
        const frac = Math.pow(u, 0.78);
        const r = (108 + frac * 180) * spread;
        const a = arm * Math.PI + frac * 3.0 + (v - 0.5) * 0.22;
        return { x: Math.cos(a) * r, y: (v - 0.5) * 18 * spread, z: Math.sin(a) * r };
      }
      const arm = index % 4;
      const frac = Math.pow((index + 1) / (safeTotal + 1), 0.78);
      const r = (34 + frac * 230) * spread;
      const a = (arm / 4) * Math.PI * 2 + frac * 3.7 + (u - 0.5) * 0.35;
      const y = (v - 0.5) * 24 * spread;
      return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
    }
    case 'planet': {
      const pStyle = planetStyle === 'saturn' ? 'ringed' : planetStyle === 'jupiter' ? 'gas' : planetStyle;
      if (pStyle === 'binary') {
        const worldIdx = index % 2;
        const cx = (worldIdx === 0 ? -112 : 118) * spread;
        const cy = (worldIdx === 0 ? 14 : -16) * spread;
        const cz = (worldIdx === 0 ? -18 : 18) * spread;
        const rad = (worldIdx === 0 ? 64 : 50) * spread * (0.36 + (index % 4) * 0.13);
        const phi = Math.acos(2 * u - 1);
        const theta = v * Math.PI * 2;
        return {
          x: cx + Math.sin(phi) * Math.cos(theta) * rad,
          y: cy + Math.cos(phi) * rad,
          z: cz + Math.sin(phi) * Math.sin(theta) * rad,
        };
      }
      if (pStyle === 'dyson') {
        if (index % 3 === 0) {
          const phi = Math.acos(2 * u - 1);
          const theta = v * Math.PI * 2;
          const r = (34 + (index % 4) * 12) * spread;
          return {
            x: Math.sin(phi) * Math.cos(theta) * r,
            y: Math.cos(phi) * r,
            z: Math.sin(phi) * Math.sin(theta) * r,
          };
        }
        const ringTilts = [
          { rx: 0.28, rz: 0.0, r: 168 * spread },
          { rx: -0.68, rz: 0.85, r: 196 * spread },
          { rx: 0.92, rz: -0.55, r: 222 * spread },
        ];
        const ring = ringTilts[index % 3];
        const a = (index / safeTotal) * Math.PI * 2 * 3 + u * 0.3;
        const lx = Math.cos(a) * ring.r;
        const lz = Math.sin(a) * ring.r;
        const y1 = -lz * Math.sin(ring.rx);
        const z1 = lz * Math.cos(ring.rx);
        return {
          x: lx * Math.cos(ring.rz) - y1 * Math.sin(ring.rz),
          y: lx * Math.sin(ring.rz) + y1 * Math.cos(ring.rz),
          z: z1,
        };
      }
      if (pStyle === 'ringed' && index % 3 === 0) {
        const tilt = 0.36;
        const rad = (176 + u * 78) * spread;
        const a = (index / safeTotal) * Math.PI * 2 * 3 + v * 0.4;
        const lx = Math.cos(a) * rad;
        const lz = Math.sin(a) * rad;
        return { x: lx, y: lz * Math.sin(tilt), z: lz * Math.cos(tilt) };
      }
      // Interior planetary core/mantle embedding (never pokes awkwardly out of crust)
      const phi = Math.acos(1 - (2 * (index + 0.5)) / safeTotal);
      const theta = Math.PI * (1 + Math.sqrt(5)) * index;
      const baseR = pStyle === 'gas' ? 136 : pStyle === 'ringed' ? 120 : 132;
      const r = baseR * (0.36 + (index % 5) * 0.11) * spread;
      return {
        x: Math.sin(phi) * Math.cos(theta) * r,
        y: Math.cos(phi) * r * (pStyle === 'gas' ? 0.93 : 1),
        z: Math.sin(phi) * Math.sin(theta) * r,
      };
    }
    case 'helix': {
      if (dnaStyle === 'chromatin') {
        const spool = index % 9;
        const spFrac = spool / 8;
        const cy = (spFrac - 0.5) * 350 * spread;
        const cx = Math.sin(spFrac * Math.PI * 2.5) * 70 * spread;
        const cz = Math.cos(spFrac * Math.PI * 2.5) * 50 * spread;
        const a = (index / safeTotal) * Math.PI * 2 * 2;
        const r = (18 + (index % 3) * 7) * spread;
        return {
          x: cx + Math.cos(a) * r,
          y: cy + ((index % 5) - 2) * 4 * spread,
          z: cz + Math.sin(a) * r,
        };
      }
      if (dnaStyle === 'quadruplex') {
        const corner = index % 4;
        const frac = 0.06 + 0.88 * (index / safeTotal);
        const y = (frac - 0.5) * 340 * spread;
        const twist = frac * Math.PI * 1.5;
        const w = 48 * spread;
        const bx = corner === 0 || corner === 3 ? -w : w;
        const bz = corner === 0 || corner === 1 ? -w : w;
        return {
          x: bx * Math.cos(twist) - bz * Math.sin(twist),
          y,
          z: bx * Math.sin(twist) + bz * Math.cos(twist),
        };
      }
      if (dnaStyle === 'origami') {
        const h = index % 6;
        const hAngle = (h / 6) * Math.PI * 2;
        const bundleR = 82 * spread;
        const frac = 0.06 + 0.88 * (index / safeTotal);
        const y = (frac - 0.5) * 340 * spread;
        return {
          x: Math.cos(hAngle) * bundleR + (u - 0.5) * 10 * spread,
          y,
          z: Math.sin(hAngle) * bundleR + (v - 0.5) * 10 * spread,
        };
      }
      // Default B-DNA double helix (matches 138° groove asymmetry & 3.4 turns)
      const strand = index % 2 === 0 ? 0 : 2.41;
      const frac = 0.06 + 0.88 * (index / Math.max(1, safeTotal - 1));
      const y = (frac - 0.5) * 370 * spread;
      const a = frac * Math.PI * 2 * 3.4 + strand;
      const r = 88 * spread;
      return { x: Math.cos(a) * r, y, z: Math.sin(a) * r };
    }
    case 'tesseract': {
      const useInner = index % 3 === 0;
      const s = (useInner ? 68 : 132) * spread;
      const phi = Math.acos(2 * u - 1);
      const theta = v * Math.PI * 2;
      const cx = Math.sin(phi) * Math.cos(theta);
      const cy = Math.cos(phi);
      const cz = Math.sin(phi) * Math.sin(theta);
      const maxAxis = Math.max(Math.abs(cx), Math.abs(cy), Math.abs(cz)) || 1;
      return {
        x: (cx / maxAxis) * s,
        y: (cy / maxAxis) * s,
        z: (cz / maxAxis) * s,
      };
    }
    case 'timeline': {
      const x = (chronologyFrac - 0.5) * 440 * spread;
      const a = chronologyFrac * Math.PI * 8 + (index % 2 === 0 ? 0 : Math.PI);
      const r = (10 + Math.sin(chronologyFrac * Math.PI) * 56) * (0.38 + u * 0.48) * spread;
      return { x, y: Math.sin(a) * r, z: Math.cos(a) * r };
    }
    case 'clusters':
    default: {
      if (constellationStyle === 'nebula') {
        const rb = index % 5;
        const f = ((index / safeTotal) + u * 0.14) % 1;
        const arc = (rb / 5) * Math.PI * 2 + (f - 0.5) * 2.5;
        const rad = (76 + Math.pow(f, 0.85) * 215) * spread;
        return {
          x: Math.cos(arc) * rad,
          y: Math.sin(f * Math.PI * 2 + rb * 1.3) * 72 * spread,
          z: Math.sin(arc) * rad,
        };
      }
      if (constellationStyle === 'zodiac') {
        const g = index % 8;
        const ga = (g / 8) * Math.PI * 2;
        const gr = (188 + (g % 2) * 36) * spread;
        const gy = Math.sin(g * 1.45) * 92 * spread;
        const sa = ga + (u - 0.5) * 0.7;
        const sr = (26 + v * 46) * spread;
        return {
          x: Math.cos(ga) * gr + Math.cos(sa) * sr,
          y: gy + (u - 0.5) * 64 * spread,
          z: Math.sin(ga) * gr + Math.sin(sa) * sr,
        };
      }
      const phi = Math.acos(2 * u - 1);
      const theta = v * Math.PI * 2;
      const r = 54 * spread * (0.42 + (index % 4) * 0.14);
      return {
        x: clusterCenter.x + Math.sin(phi) * Math.cos(theta) * r,
        y: clusterCenter.y + Math.cos(phi) * r,
        z: clusterCenter.z + Math.sin(phi) * Math.sin(theta) * r,
      };
    }
  }
}

export function samplePalette(stops: string[], t: number): string {
  if (stops.length === 0) return '#7AA2F7';
  const clamped = Math.min(1, Math.max(0, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.min(stops.length - 2, Math.floor(scaled));
  return stops[Math.max(0, Math.min(stops.length - 1, Math.round(idx + (scaled - idx))))] || stops[0];
}
