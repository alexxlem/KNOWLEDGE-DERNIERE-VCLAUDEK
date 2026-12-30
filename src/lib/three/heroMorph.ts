import * as THREE from 'three';
import { BLACK_HOLE_HORIZON_EXCLUSION_WORLD } from './unifiedScene.ts';

export const MORPH_DURATION_SEC = 1.05;
export const DEFAULT_MORPH_POOL_SIZE = 5400;

/** Smooth quartic ease-in-out for organic, jump-free particle morph transitions. */
export function easeMorphProgress(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 8 * c * c * c * c : 1 - Math.pow(-2 * c + 2, 4) / 2;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Evaluates a single particle's morphed world position & RGB color at raw progress `t` in [0, 1].
 * Matches the GPU vertex shader exactly so rapid preset retargeting captures the exact mid-flight
 * positions without jumps or stale timers. Zero heap allocations.
 */
export function evaluateMorphSnapshot(
  fromPos: Float32Array,
  toPos: Float32Array,
  fromCol: Float32Array,
  toCol: Float32Array,
  seeds: Float32Array,
  rawProgress: number,
  toIsBlackHole: boolean,
  outPos: Float32Array,
  outCol: Float32Array,
  count: number
): void {
  const e = easeMorphProgress(rawProgress);
  const swirlAmp = Math.sin(e * Math.PI);
  const safeBhR = BLACK_HOLE_HORIZON_EXCLUSION_WORLD * 1.06;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const fx = fromPos[i3];
    const fy = fromPos[i3 + 1];
    const fz = fromPos[i3 + 2];
    const tx = toPos[i3];
    const ty = toPos[i3 + 1];
    const tz = toPos[i3 + 2];

    let x = fx + (tx - fx) * e;
    let y = fy + (ty - fy) * e;
    let z = fz + (tz - fz) * e;

    // Gentle lateral/azimuthal curl arc (zero forward Z-warp toward camera)
    if (swirlAmp > 0.001) {
      const seed = seeds[i];
      const ang = swirlAmp * (seed > 0.5 ? 0.58 : -0.58) * (0.35 + seed * 0.65);
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const rx = x * ca - z * sa;
      const rz = x * sa + z * ca;
      x = rx;
      z = rz;
      y += swirlAmp * Math.sin(seed * 12.566) * 0.28;
    }

    if (toIsBlackHole && e > 0.25) {
      const r = Math.hypot(x, y, z);
      if (r < safeBhR) {
        const push = r > 1e-4 ? safeBhR / r : 1;
        const mixR = r > 1e-4 ? (e - 0.25) / 0.75 : 1;
        const factor = 1 + (push - 1) * mixR;
        x *= factor;
        y *= factor;
        z *= factor;
      }
    }

    outPos[i3] = x;
    outPos[i3 + 1] = y;
    outPos[i3 + 2] = z;

    outCol[i3] = fromCol[i3] + (toCol[i3] - fromCol[i3]) * e;
    outCol[i3 + 1] = fromCol[i3 + 1] + (toCol[i3 + 1] - fromCol[i3 + 1]) * e;
    outCol[i3 + 2] = fromCol[i3 + 2] + (toCol[i3 + 2] - fromCol[i3 + 2]) * e;
  }
}

interface RawPointSource {
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute;
  col: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null;
  count: number;
}

/**
 * Samples a fixed-size, semantically sorted array of positions and RGB colors from all
 * THREE.Points clouds inside a hero model group, filling pre-allocated typed arrays (zero GC).
 */
export function sampleParticlesFromGroup(
  group: THREE.Group | null,
  targetCount: number,
  isBlackHole: boolean,
  outPos: Float32Array,
  outCol: Float32Array
): number {
  const sources: RawPointSource[] = [];
  let totalAvailable = 0;

  if (group) {
    group.traverse((obj) => {
      if (!(obj instanceof THREE.Points)) return;
      const pos = obj.geometry.getAttribute('position');
      if (!pos || pos.count === 0) return;
      // Ignore dummy zeroed procedural point clouds (e.g., pure-vertex-shader rings/tornado)
      let nonZeroFound = false;
      const probeStep = Math.max(1, Math.floor(pos.count / 12));
      for (let k = 0; k < pos.count; k += probeStep) {
        const px = pos.getX(k);
        const py = pos.getY(k);
        const pz = pos.getZ(k);
        if (Math.abs(px) + Math.abs(py) + Math.abs(pz) > 0.01) {
          nonZeroFound = true;
          break;
        }
      }
      if (!nonZeroFound) return;
      const col = obj.geometry.getAttribute('color') || null;
      sources.push({ pos, col, count: pos.count });
      totalAvailable += pos.count;
    });
  }

  const safeBhR = BLACK_HOLE_HORIZON_EXCLUSION_WORLD * 1.08;
  const rand = seededRand(isBlackHole ? 9127 : 3181);

  if (totalAvailable === 0) {
    // Graceful spherical/ring fallback if a shader-only shape has zero static positions
    for (let i = 0; i < targetCount; i++) {
      const i3 = i * 3;
      const a = (i / Math.max(1, targetCount)) * Math.PI * 2 * 13;
      const u = (i / Math.max(1, targetCount)) * 2 - 1;
      if (isBlackHole) {
        const r = safeBhR + 0.15 + Math.pow(rand(), 0.72) * 2.4;
        outPos[i3] = Math.cos(a) * r;
        outPos[i3 + 1] = (rand() - 0.5) * 0.24;
        outPos[i3 + 2] = Math.sin(a) * r;
      } else {
        const r = 1.6 + rand() * 1.3;
        const s = Math.sqrt(Math.max(0, 1 - u * u));
        outPos[i3] = Math.cos(a) * s * r;
        outPos[i3 + 1] = u * r;
        outPos[i3 + 2] = Math.sin(a) * s * r;
      }
      outCol[i3] = 0.45;
      outCol[i3 + 1] = 0.78;
      outCol[i3 + 2] = 0.98;
    }
    return targetCount;
  }

  for (let i = 0; i < targetCount; i++) {
    const i3 = i * 3;
    const globalIdx = Math.min(
      totalAvailable - 1,
      Math.floor((i / Math.max(1, targetCount)) * totalAvailable)
    );
    let cursor = globalIdx;
    let src = sources[0];
    for (let s = 0; s < sources.length; s++) {
      if (cursor < sources[s].count) {
        src = sources[s];
        break;
      }
      cursor -= sources[s].count;
    }

    let x = src.pos.getX(cursor);
    let y = src.pos.getY(cursor);
    let z = src.pos.getZ(cursor);

    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      x = 0;
      y = 0;
      z = 0;
    }

    if (isBlackHole) {
      const r = Math.hypot(x, y, z);
      if (r < safeBhR) {
        const push = r > 1e-4 ? safeBhR / r : 1;
        if (r > 1e-4) {
          x *= push;
          y *= push;
          z *= push;
        } else {
          const a = (i / Math.max(1, targetCount)) * Math.PI * 2;
          x = Math.cos(a) * safeBhR;
          y = 0;
          z = Math.sin(a) * safeBhR;
        }
      }
    }

    outPos[i3] = x;
    outPos[i3 + 1] = y;
    outPos[i3 + 2] = z;

    if (src.col && cursor < src.col.count) {
      const cr = src.col.getX(cursor);
      const cg = src.col.getY(cursor);
      const cb = src.col.getZ(cursor);
      outCol[i3] = Number.isFinite(cr) ? cr : 0.6;
      outCol[i3 + 1] = Number.isFinite(cg) ? cg : 0.8;
      outCol[i3 + 2] = Number.isFinite(cb) ? cb : 1.0;
    } else {
      outCol[i3] = 0.52;
      outCol[i3 + 1] = 0.82;
      outCol[i3 + 2] = 0.98;
    }
  }

  return targetCount;
}

export interface HeroMorphState {
  active: boolean;
  progress: number;
  toIsBlackHole: boolean;
  heroOpacityFactor: number;
}

export interface HeroMorphBridge {
  points: THREE.Points;
  material: THREE.ShaderMaterial;
  state: HeroMorphState;
  retarget: (
    fromGroup: THREE.Group | null,
    toGroup: THREE.Group | null,
    toIsBlackHole: boolean,
    reducedMotion: boolean
  ) => void;
  update: (
    dt: number,
    params: {
      spacing: number;
      brightness: number;
      glowIntensity: number;
      dpr: number;
      reducedMotion: boolean;
    }
  ) => HeroMorphState;
  dispose: () => void;
}

/**
 * Single pre-allocated GPU morph bridge enabling silky, jump-free transitions between any two
 * particle-first shape presets or subtypes, with safe mid-flight retargeting and zero GC.
 */
export function createHeroMorphBridge(poolSize = DEFAULT_MORPH_POOL_SIZE): HeroMorphBridge {
  const fromPos = new Float32Array(poolSize * 3);
  const toPos = new Float32Array(poolSize * 3);
  const fromCol = new Float32Array(poolSize * 3);
  const toCol = new Float32Array(poolSize * 3);
  const seeds = new Float32Array(poolSize);
  const sizes = new Float32Array(poolSize);
  const rand = seededRand(202604);

  for (let i = 0; i < poolSize; i++) {
    seeds[i] = rand();
    sizes[i] = rand() < 0.14 ? 2.1 + rand() * 1.15 : 0.92 + rand() * 0.9;
  }

  const posAttr = new THREE.BufferAttribute(fromPos, 3);
  const targetAttr = new THREE.BufferAttribute(toPos, 3);
  const colAttr = new THREE.BufferAttribute(fromCol, 3);
  const targetColAttr = new THREE.BufferAttribute(toCol, 3);
  const seedAttr = new THREE.BufferAttribute(seeds, 1);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aTarget', targetAttr);
  geo.setAttribute('color', colAttr);
  geo.setAttribute('aTargetColor', targetColAttr);
  geo.setAttribute('aSeed', seedAttr);
  geo.setAttribute('aSize', sizeAttr);

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uProgress: { value: 1.0 },
      uOpacity: { value: 0.0 },
      uDpr: { value: 1.5 },
      uToIsBlackHole: { value: 0.0 },
      uBhClear: { value: BLACK_HOLE_HORIZON_EXCLUSION_WORLD * 1.06 },
      uReducedMotion: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aTarget;
      attribute vec3 color;
      attribute vec3 aTargetColor;
      attribute float aSeed;
      attribute float aSize;
      uniform float uProgress;
      uniform float uDpr;
      uniform float uToIsBlackHole;
      uniform float uBhClear;
      uniform float uReducedMotion;
      varying vec3 vColor;
      varying float vAlpha;

      float easeQuart(float t) {
        float c = clamp(t, 0.0, 1.0);
        return c < 0.5 ? 8.0 * c * c * c * c : 1.0 - pow(-2.0 * c + 2.0, 4.0) * 0.5;
      }

      void main() {
        float e = easeQuart(uProgress);
        float swirlAmp = sin(e * 3.14159265) * (1.0 - clamp(uReducedMotion, 0.0, 1.0));
        vec3 p = mix(position, aTarget, e);

        if (swirlAmp > 0.001) {
          float ang = swirlAmp * (aSeed > 0.5 ? 0.58 : -0.58) * (0.35 + aSeed * 0.65);
          float ca = cos(ang);
          float sa = sin(ang);
          p.xz = vec2(p.x * ca - p.z * sa, p.x * sa + p.z * ca);
          p.y += swirlAmp * sin(aSeed * 12.566) * 0.28;
        }

        if (uToIsBlackHole > 0.5 && e > 0.25) {
          float r = length(p);
          if (r < uBhClear) {
            float push = r > 0.0001 ? (uBhClear / r) : 1.0;
            float mixR = clamp((e - 0.25) / 0.75, 0.0, 1.0);
            p *= 1.0 + (push - 1.0) * mixR;
          }
        }

        vColor = mix(color, aTargetColor, e);
        vAlpha = 0.78 + 0.22 * swirlAmp;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float distComp = 14.5 / pow(max(3.8, -mv.z), 0.66);
        gl_PointSize = clamp(aSize * (1.0 + swirlAmp * 0.24) * uDpr * distComp, 1.35 * uDpr, 11.0 * uDpr);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r2 = dot(uv, uv);
        if (r2 > 0.25) discard;
        float core = exp(-r2 * 44.0);
        float inv = max(0.0, 1.0 - r2 * 4.0);
        float halo = inv * inv * 0.45;
        float a = clamp((core * 1.15 + halo) * vAlpha * uOpacity, 0.0, 1.0);
        vec3 col = mix(vColor, vec3(1.0), core * 0.52) * (1.1 + core * 1.15);
        gl_FragColor = vec4(col, a);
      }
    `,
  });

  const points = new THREE.Points(geo, material);
  points.frustumCulled = false;
  points.visible = false;

  const state: HeroMorphState = {
    active: false,
    progress: 1.0,
    toIsBlackHole: false,
    heroOpacityFactor: 1.0,
  };

  // Scratch buffers used only during retarget (never per frame)
  const scratchFromPos = new Float32Array(poolSize * 3);
  const scratchFromCol = new Float32Array(poolSize * 3);

  const retarget = (
    fromGroup: THREE.Group | null,
    toGroup: THREE.Group | null,
    toIsBlackHole: boolean,
    reducedMotion: boolean
  ) => {
    if (reducedMotion || !toGroup) {
      state.active = false;
      state.progress = 1.0;
      state.toIsBlackHole = toIsBlackHole;
      state.heroOpacityFactor = 1.0;
      points.visible = false;
      material.uniforms.uProgress.value = 1.0;
      material.uniforms.uOpacity.value = 0.0;
      return;
    }

    // If a morph is already mid-flight, capture exact interpolated positions/colors so rapid
    // preset clicks smoothly retarget without jumping or losing continuity.
    if (state.active && state.progress < 0.995) {
      evaluateMorphSnapshot(
        fromPos,
        toPos,
        fromCol,
        toCol,
        seeds,
        state.progress,
        state.toIsBlackHole,
        scratchFromPos,
        scratchFromCol,
        poolSize
      );
      fromPos.set(scratchFromPos);
      fromCol.set(scratchFromCol);
    } else {
      sampleParticlesFromGroup(fromGroup, poolSize, state.toIsBlackHole, fromPos, fromCol);
    }

    sampleParticlesFromGroup(toGroup, poolSize, toIsBlackHole, toPos, toCol);

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    targetAttr.needsUpdate = true;
    targetColAttr.needsUpdate = true;

    state.active = true;
    state.progress = 0.0;
    state.toIsBlackHole = toIsBlackHole;
    state.heroOpacityFactor = 0.08;
    points.visible = true;
    material.uniforms.uProgress.value = 0.0;
    material.uniforms.uToIsBlackHole.value = toIsBlackHole ? 1.0 : 0.0;
    material.uniforms.uReducedMotion.value = 0.0;
  };

  const update = (
    dt: number,
    params: {
      spacing: number;
      brightness: number;
      glowIntensity: number;
      dpr: number;
      reducedMotion: boolean;
    }
  ): HeroMorphState => {
    if (!state.active) {
      points.visible = false;
      state.heroOpacityFactor = 1.0;
      return state;
    }

    if (params.reducedMotion) {
      state.active = false;
      state.progress = 1.0;
      state.heroOpacityFactor = 1.0;
      points.visible = false;
      return state;
    }

    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    state.progress = Math.min(1.0, state.progress + safeDt / MORPH_DURATION_SEC);

    const p = state.progress;
    const bridgeAlpha =
      p < 0.72 ? Math.min(1.0, p / 0.12 + 0.55) : Math.max(0.0, 1.0 - (p - 0.72) / 0.28);
    // Incoming native hero model cross-fades cleanly in over the second half of the morph
    state.heroOpacityFactor = p < 0.45 ? 0.0 : Math.min(1.0, (p - 0.45) / 0.55);

    const safeSpacing = Number.isFinite(params.spacing) ? Math.max(0.4, Math.min(2.2, params.spacing)) : 1;
    if (Math.abs(points.scale.x - safeSpacing) > 1e-4) {
      points.scale.setScalar(safeSpacing);
    }

    material.uniforms.uProgress.value = p;
    material.uniforms.uOpacity.value = Math.min(
      1.0,
      bridgeAlpha * (0.68 + params.glowIntensity * 0.58) * params.brightness
    );
    material.uniforms.uDpr.value = params.dpr;

    if (p >= 1.0) {
      state.active = false;
      state.heroOpacityFactor = 1.0;
      points.visible = false;
      material.uniforms.uOpacity.value = 0.0;
    } else {
      points.visible = true;
    }

    return state;
  };

  const dispose = () => {
    geo.dispose();
    material.dispose();
  };

  return { points, material, state, retarget, update, dispose };
}
