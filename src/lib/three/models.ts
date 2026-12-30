import * as THREE from 'three';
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
} from '../graphSettings.ts';
import { generateShapeGeometry, type ShapeGeometry } from '../morphShapes.ts';
import { createSoftDiscTexture } from './textures.ts';
import { BLACK_HOLE_HORIZON_EXCLUSION_WORLD, NODE_WORLD_SCALE } from './unifiedScene.ts';

export { NODE_WORLD_SCALE };

export interface HeroBuildOptions {
  shape: GraphShapeMode;
  blackHoleStyle: BlackHoleStyle;
  atomStyle: AtomStyle;
  dnaStyle: DnaStyle;
  planetStyle: PlanetStyle;
  galaxyStyle: GalaxyStyle;
  portalStyle: PortalStyle;
  torusStyle?: TorusStyle;
  crystalStyle?: CrystalStyle;
  waveStyle?: WaveStyle;
  constellationStyle?: ConstellationStyle;
  stops: string[];
  accent: string;
  texSize: number;
  anisotropy: number;
  particleMultiplier: number;
  particleKeepDensity?: number;
  detailSegments: number;
  showStructure: boolean;
}

export interface HeroUpdateParams {
  time: number;
  dt: number;
  brightness: number;
  glowIntensity: number;
  spacing: number;
  showStructure: boolean;
  dpr?: number;
  mouseWorld?: THREE.Vector3;
  mouseActive?: number;
  pointerNdc?: THREE.Vector2;
  pointerVel?: THREE.Vector2;
  aspect?: number;
  selectWorld?: THREE.Vector3;
  selectActive?: number;
  motionEnergy?: number;
  reducedMotion?: boolean;
}

export interface HeroModelHandle {
  group: THREE.Group;
  defaultDistance: number;
  defaultPitch: number;
  centerY: number;
  isScientific: boolean;
  caption: string;
  update: (params: HeroUpdateParams) => void;
  dispose: () => void;
}

// Module-scope scratch math (zero GC inside render loop or particle builds)
const _color = new THREE.Color();
const _c0 = new THREE.Color();
const _c1 = new THREE.Color();
const _cWhite = new THREE.Color('#ffffff');
const _cMid = new THREE.Color();
const _cOuter = new THREE.Color();

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeDisposer() {
  const fns: Array<() => void> = [];
  return {
    trackGeo<T extends THREE.BufferGeometry>(g: T): T {
      fns.push(() => g.dispose());
      return g;
    },
    trackMat<T extends THREE.Material>(m: T): T {
      fns.push(() => m.dispose());
      return m;
    },
    trackTex<T extends THREE.Texture>(t: T): T {
      fns.push(() => t.dispose());
      return t;
    },
    add(fn: () => void) {
      fns.push(fn);
    },
    disposeAll() {
      for (let i = fns.length - 1; i >= 0; i--) {
        try {
          fns[i]();
        } catch {
          // ignore double-dispose
        }
      }
      fns.length = 0;
    },
  };
}

function stopColor(stops: string[], t: number, out = _color): THREE.Color {
  if (!stops.length) return out.set('#22D3EE');
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  _c0.set(stops[idx]);
  _c1.set(stops[Math.min(stops.length - 1, idx + 1)]);
  return out.copy(_c0).lerp(_c1, frac);
}

/** Shared additive Fresnel rim shell material for atmospheres, horizons & subtle inner volumes. */
function createFresnelMaterial(
  colorHex: string | THREE.Color,
  power = 2.6,
  intensity = 0.85,
  side: THREE.Side = THREE.FrontSide
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uPower: { value: power },
      uIntensity: { value: intensity },
      uTime: { value: 0 },
      uPulse: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uPower;
      uniform float uIntensity;
      uniform float uTime;
      uniform float uPulse;
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      void main() {
        float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
        float fresnel = pow(max(0.0, 1.0 - ndv), uPower);
        float shimmer = 1.0 + uPulse * sin(uTime * 0.68);
        gl_FragColor = vec4(uColor * fresnel * uIntensity * shimmer, fresnel * uIntensity);
      }
    `,
  });
}

const _defaultSelectVec = new THREE.Vector3();

/** Shared uniform updater so every pixel cloud reacts identically to cursor, selection & motion at 120+ FPS. */
function syncCursorUniforms(
  uniforms: Record<string, THREE.IUniform>,
  params: HeroUpdateParams
): void {
  if (uniforms.uMouse && params.mouseWorld) uniforms.uMouse.value.copy(params.mouseWorld);
  if (uniforms.uMouseActive) uniforms.uMouseActive.value = params.mouseActive ?? 0;
  if (uniforms.uPointerNdc && params.pointerNdc) uniforms.uPointerNdc.value.copy(params.pointerNdc);
  if (uniforms.uPointerVel && params.pointerVel) uniforms.uPointerVel.value.copy(params.pointerVel);
  if (uniforms.uAspect && params.aspect) uniforms.uAspect.value = params.aspect;
  if (uniforms.uSelectWorld) uniforms.uSelectWorld.value.copy(params.selectWorld ?? _defaultSelectVec);
  if (uniforms.uSelectActive) uniforms.uSelectActive.value = params.selectActive ?? 0;
  if (uniforms.uMotion) uniforms.uMotion.value = params.motionEnergy ?? 0;
  if (uniforms.uReducedMotion) uniforms.uReducedMotion.value = params.reducedMotion ? 1.0 : 0.0;
}

function syncFilamentUniforms(
  mat: THREE.ShaderMaterial | null,
  time: number,
  opacity: number,
  params: HeroUpdateParams
): void {
  if (!mat) return;
  mat.uniforms.uTime.value = time;
  mat.uniforms.uOpacity.value = opacity;
  syncCursorUniforms(mat.uniforms, params);
}

/** Shared view-space silky magnetic cursor breeze, selection halo draw, and motion wake GLSL snippet. */
const CURSOR_INTERACTION_GLSL = /* glsl */ `
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float sparkBoost = clamp((aSize - 1.55) * 0.36, 0.0, 0.65);
  float velMag = dot(uPointerVel, uPointerVel);
  float rmAmp = mix(1.0, 0.12, uReducedMotion);
  if (uMotion > 0.002) {
    float wakeAng = uTime * 0.45 * rmAmp + phaseVal;
    mv.xy += vec2(cos(wakeAng), sin(wakeAng)) * (uMotion * 0.022 * rmAmp);
    tw += uMotion * 0.12 * rmAmp;
    sizeMul += uMotion * 0.07 * rmAmp;
  }
  if (uSelectActive > 0.002) {
    float dSel = length(p - uSelectWorld);
    float selNear = uSelectActive * exp(-dSel * dSel * 0.48);
    vec3 selDir = dSel > 0.01 ? normalize(p - uSelectWorld) : vec3(0.0, 1.0, 0.0);
    mv.xyz += selDir * (selNear * 0.042 * sin(uTime * 0.72 * rmAmp + phaseVal) * rmAmp);
    outCol = mix(outCol, vec3(1.0, 0.97, 0.88), selNear * 0.28);
    tw += selNear * 0.22;
    sizeMul += selNear * 0.22;
    sparkBoost = clamp(sparkBoost + selNear * 0.32, 0.0, 1.0);
  }
  if (uMouseActive > 0.002 || velMag > 0.0001) {
    vec4 clip0 = projectionMatrix * mv;
    vec2 ndc = clip0.xy / max(0.25, clip0.w);
    vec2 dScreen = (ndc - uPointerNdc) * vec2(uAspect, 1.0);
    float sDist = length(dScreen);
    float nearF = uMouseActive * exp(-sDist * sDist * 4.8);
    float wideF = uMouseActive * exp(-sDist * sDist * 0.72);
    vec2 safeDir = sDist > 0.002 ? (dScreen / sDist) : vec2(0.0, 1.0);
    float depthScale = clamp(-mv.z * 0.07, 0.25, 0.95);
    vec2 pushXY = (safeDir * nearF * 0.026 + uPointerVel * (0.018 + wideF * 0.032)) * depthScale * rmAmp;
    mv.xy += pushXY;
    mv.z += nearF * 0.02 * depthScale * rmAmp;
    float energy = clamp(nearF * 0.52 + wideF * 0.16 + sqrt(velMag) * 0.09, 0.0, 0.72);
    vec3 prism = mix(vec3(0.8, 0.95, 1.0), vec3(1.0, 0.96, 0.86), 0.5 + 0.5 * sin(phaseVal + uTime * 0.55 * rmAmp));
    outCol = mix(outCol, prism, clamp(energy * 0.3, 0.0, 0.4));
    sizeMul += nearF * 0.2 + wideF * 0.06;
    tw += energy * 0.22;
    sparkBoost = clamp(sparkBoost + nearF * 0.42 + wideF * 0.12, 0.0, 1.0);
  }
`;

/** Crisp 4K-ready HDR star-pixel fragment shader: squared-distance discard + fast polynomial halo + branched diffraction glint. */
const KINETIC_PIXEL_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSpark;
  uniform float uGlow;
  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float r2 = dot(uv, uv);
    if (r2 > 0.25) discard;
    float core = exp(-r2 * 48.0);
    float inv = max(0.0, 1.0 - r2 * 4.0);
    float halo = inv * inv * 0.44;
    float crossRay = 0.0;
    if (vSpark > 0.02) {
      vec2 auv = abs(uv);
      crossRay = (exp(-auv.y * 26.0) * exp(-auv.x * 5.2) + exp(-auv.x * 26.0) * exp(-auv.y * 5.2)) * 0.46 * vSpark;
    }
    float a = clamp((core * 1.24 + halo + crossRay) * vAlpha * uGlow, 0.0, 1.0);
    vec3 col = mix(vColor, vec3(1.0), core * 0.58 + crossRay * 0.42) * (1.16 + core * 1.35 + vSpark * 0.35);
    gl_FragColor = vec4(col, a);
  }
`;

export type PixelMotionMode =
  | 'breathe_synapse'
  | 'planet_spin'
  | 'portal_wave'
  | 'layers_scan'
  | 'timeline_flow'
  | 'heart_beat'
  | 'swirl'
  | 'galaxy_spin'
  | 'orbital_pulse'
  | 'static_shimmer';

/**
 * Uploads any high-density ShapeGeometry (particles + filaments) from morphShapes.ts
 * directly into WebGL buffers in exact `NODE_WORLD_SCALE` space (with `-p.y` flip),
 * driven 100% on GPU with distance-compensated `uDpr` pixel crispness.
 */
function createShapePixelCloud(
  shapeGeo: ShapeGeometry,
  opts: HeroBuildOptions,
  d: ReturnType<typeof makeDisposer>,
  motion: PixelMotionMode,
  options?: {
    filamentOpacity?: number;
    brightSparkRatio?: number;
    sizeBoost?: number;
  }
): {
  points: THREE.Points;
  filaments: THREE.LineSegments | null;
  pointMat: THREE.ShaderMaterial;
  filamentMat: THREE.ShaderMaterial | null;
} {
  const { particles, filaments } = shapeGeo;
  const total = particles.length;
  const keepRand = seededRand(7741 + total);
  const density = Math.max(0.42, Math.min(0.98, opts.particleKeepDensity ?? opts.particleMultiplier * 0.92));

  const sampledIndices: number[] = [];
  for (let i = 0; i < total; i++) {
    const r = keepRand();
    if (r < density || (particles[i].size > 1.4 && r < Math.min(0.99, density + 0.22))) {
      sampledIndices.push(i);
    }
  }

  const count = sampledIndices.length;
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const alphas = new Float32Array(count);
  const phases = new Float32Array(count);

  const rand = seededRand(13579 + total);
  const sparkRatio = Math.min(0.15, (options?.brightSparkRatio ?? 0.15) * 0.9);
  const sizeBoost = options?.sizeBoost ?? 1.0;
  const spread = 1.0;

  for (let k = 0; k < count; k++) {
    const p = particles[sampledIndices[k]];
    pos[k * 3] = p.x * NODE_WORLD_SCALE * spread;
    pos[k * 3 + 1] = -p.y * NODE_WORLD_SCALE * spread;
    pos[k * 3 + 2] = p.z * NODE_WORLD_SCALE * spread;

    const hueShift = (rand() - 0.5) * 0.14;
    stopColor(opts.stops, Math.max(0, Math.min(1, p.t + hueShift)), _color);
    if (rand() < sparkRatio) {
      _color.lerp(_cWhite, 0.45);
    }
    col[k * 3] = _color.r;
    col[k * 3 + 1] = _color.g;
    col[k * 3 + 2] = _color.b;

    sizes[k] = Math.max(0.72, p.size * 1.18 * sizeBoost);
    alphas[k] = Math.min(0.95, p.alpha * 0.92);
    phases[k] = p.t * 12.56 + rand() * 6.283;
  }

  const geo = d.trackGeo(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const modeId =
    motion === 'breathe_synapse'
      ? 1
      : motion === 'planet_spin'
        ? 2
        : motion === 'portal_wave'
          ? 3
          : motion === 'layers_scan'
            ? 4
            : motion === 'timeline_flow'
              ? 5
              : motion === 'heart_beat'
                ? 6
                : motion === 'galaxy_spin'
                  ? 7
                  : motion === 'orbital_pulse'
                    ? 8
                    : 0;

  const pointMat = d.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 1.0 },
        uDpr: { value: 1.5 },
        uMode: { value: modeId },
        uMouse: { value: new THREE.Vector3() },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.77 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aAlpha;
        attribute float aPhase;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSpark;
        uniform float uTime;
        uniform float uDpr;
        uniform float uMode;
        uniform vec3 uMouse;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;

        vec3 rotY(vec3 v, float a) {
          float c = cos(a); float s = sin(a);
          return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
        }

        void main() {
          vec3 p = position;
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          float orgAmp = mix(1.0, 0.1, uReducedMotion);
          float tw = 0.86 + 0.14 * sin(tEff * 0.58 + aPhase);
          vec3 outCol = color;
          float sizeMul = 1.0;
          float phaseVal = aPhase;

          // Subtle organic lateral drift across particle shells (never forwards at viewer)
          p.x += sin(tEff * 0.32 + phaseVal) * 0.022 * orgAmp;
          p.y += cos(tEff * 0.27 + phaseVal * 1.13) * 0.016 * orgAmp;

          if (uMode > 0.5 && uMode < 1.5) {
            // Brain: slow organic breathing + smooth gliding synaptic glow
            p *= 1.0 + sin(tEff * 0.68) * 0.015 * orgAmp;
            float sWave = 0.5 + 0.5 * sin(tEff * 0.85 - p.z * 1.15 + aPhase * 0.35);
            float wave = sWave * sWave;
            outCol = mix(outCol, vec3(1.0), wave * 0.26);
            tw = 0.82 + 0.14 * sin(tEff * 0.62 + aPhase) + wave * 0.22;
            sizeMul = 1.0 + wave * 0.2;
          } else if (uMode > 1.5 && uMode < 2.5) {
            // Planet: Keplerian differential rotation
            float rXZ = length(p.xz);
            float spinRate = rXZ > 2.75 ? (0.34 / pow(max(1.0, rXZ), 0.7)) : 0.15;
            p = rotY(p, tEff * spinRate);
          } else if (uMode > 2.5 && uMode < 3.5) {
            // Portal: lateral orbital swirl & radial event-aperture ripple (zero forward Z-tunnel streaming)
            float r = length(p.xy);
            float swirlA = tEff * (0.28 / (0.65 + r * 0.45));
            float ca = cos(swirlA);
            float sa = sin(swirlA);
            p.xy = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
            p.z = clamp(p.z, -0.85, 0.85) + sin(r * 2.8 - tEff * 1.15 + aPhase * 0.25) * 0.08 * orgAmp;
            float sPulse = 0.5 + 0.5 * sin(tEff * 0.95 - r * 1.45 + aPhase * 0.3);
            float pulse = sPulse * sPulse;
            outCol = mix(outCol, vec3(1.0), pulse * 0.26);
            sizeMul = 1.0 + pulse * 0.18;
          } else if (uMode > 3.5 && uMode < 4.5) {
            // Layers (Strates): smooth slow holographic scan wave
            float sScan = 0.5 + 0.5 * sin(p.y * 1.5 - tEff * 0.88);
            float scan = sScan * sScan;
            outCol = mix(outCol, vec3(1.0), scan * 0.26);
            tw = 0.82 + scan * 0.26;
            sizeMul = 1.0 + scan * 0.2;
          } else if (uMode > 4.5 && uMode < 5.5) {
            // Timeline: smooth chronological luminescence drift
            float sFlow = 0.5 + 0.5 * sin(p.x * 1.2 - tEff * 1.05 + aPhase * 0.2);
            float flow = sFlow * sFlow;
            outCol = mix(outCol, vec3(1.0), flow * 0.28);
            tw = 0.82 + flow * 0.28;
            sizeMul = 1.0 + flow * 0.22;
          } else if (uMode > 5.5 && uMode < 6.5) {
            // Heart: calm slow cardiac pulse (no harsh blink)
            float cyc = fract(tEff * 0.72);
            float lub = exp(-pow((cyc - 0.16) * 8.0, 2.0));
            float dub = 0.55 * exp(-pow((cyc - 0.38) * 9.0, 2.0));
            float beat = (lub + dub) * orgAmp;
            p *= 1.0 + beat * 0.065;
            outCol = mix(outCol, vec3(1.0, 0.88, 0.92), beat * 0.28);
            tw = 0.84 + beat * 0.26;
            sizeMul = 1.0 + beat * 0.2;
          } else if (uMode > 6.5 && uMode < 7.5) {
            // Galaxy: differential Keplerian galactic arm swirl
            float rXZ = length(p.xz);
            float omega = 0.13 / (0.45 + pow(rXZ, 0.55));
            p = rotY(p, tEff * omega);
          } else if (uMode > 7.5 && uMode < 8.5) {
            // Orbital / Atom slow harmonic quantum wave
            float sWave = 0.5 + 0.5 * sin(tEff * 0.84 + length(p) * 1.4 - aPhase);
            float wave = sWave * sWave;
            outCol = mix(outCol, vec3(1.0), wave * 0.24);
            sizeMul = 1.0 + wave * 0.18;
          }

          ${CURSOR_INTERACTION_GLSL}

          vColor = outCol;
          vAlpha = aAlpha * tw;
          vSpark = sparkBoost;

          float distComp = 14.5 / pow(max(3.8, -mv.z), 0.66);
          gl_PointSize = clamp(aSize * sizeMul * uDpr * distComp, 1.35 * uDpr, 11.5 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: KINETIC_PIXEL_FRAG,
    })
  );

  const points = new THREE.Points(geo, pointMat);
  points.frustumCulled = false;

  let filamentLines: THREE.LineSegments | null = null;
  let filamentMat: THREE.ShaderMaterial | null = null;
  if (filaments.length > 0 && (options?.filamentOpacity ?? 0.25) > 0) {
    const fPos = new Float32Array(filaments.length * 6);
    const fCol = new Float32Array(filaments.length * 6);
    for (let i = 0; i < filaments.length; i++) {
      const f = filaments[i];
      const pa = particles[f.from];
      const pb = particles[f.to];
      if (!pa || !pb) continue;
      fPos[i * 6] = pa.x * NODE_WORLD_SCALE;
      fPos[i * 6 + 1] = -pa.y * NODE_WORLD_SCALE;
      fPos[i * 6 + 2] = pa.z * NODE_WORLD_SCALE;
      fPos[i * 6 + 3] = pb.x * NODE_WORLD_SCALE;
      fPos[i * 6 + 4] = -pb.y * NODE_WORLD_SCALE;
      fPos[i * 6 + 5] = pb.z * NODE_WORLD_SCALE;
      stopColor(opts.stops, pa.t, _color);
      fCol[i * 6] = _color.r;
      fCol[i * 6 + 1] = _color.g;
      fCol[i * 6 + 2] = _color.b;
      stopColor(opts.stops, pb.t, _color);
      fCol[i * 6 + 3] = _color.r;
      fCol[i * 6 + 4] = _color.g;
      fCol[i * 6 + 5] = _color.b;
    }
    const fGeo = d.trackGeo(new THREE.BufferGeometry());
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fGeo.setAttribute('color', new THREE.BufferAttribute(fCol, 3));
    filamentMat = d.trackMat(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: options?.filamentOpacity ?? 0.24 },
          uMode: { value: modeId },
          uMouseActive: { value: 0 },
          uPointerNdc: { value: new THREE.Vector2() },
          uPointerVel: { value: new THREE.Vector2() },
          uAspect: { value: 1.77 },
          uSelectWorld: { value: new THREE.Vector3() },
          uSelectActive: { value: 0 },
          uMotion: { value: 0 },
          uReducedMotion: { value: 0 },
        },
        vertexShader: /* glsl */ `
          attribute vec3 color;
          varying vec3 vColor;
          varying float vBoost;
          uniform float uTime;
          uniform float uMode;
          uniform float uMouseActive;
          uniform vec2 uPointerNdc;
          uniform vec2 uPointerVel;
          uniform float uAspect;
          uniform vec3 uSelectWorld;
          uniform float uSelectActive;
          uniform float uMotion;
          uniform float uReducedMotion;
          vec3 rotY(vec3 v, float a) {
            float c = cos(a); float s = sin(a);
            return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
          }
          void main() {
            vec3 p = position;
            float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
            float orgAmp = mix(1.0, 0.1, uReducedMotion);
            vec3 outCol = color;
            float phaseVal = (p.x + p.y + p.z) * 1.9;
            float tw = 1.0;
            float sizeMul = 1.0;
            float aSize = 1.5;
            if (uMode > 0.5 && uMode < 1.5) {
              p *= 1.0 + sin(tEff * 0.68) * 0.015 * orgAmp;
            } else if (uMode > 1.5 && uMode < 2.5) {
              float rXZ = length(p.xz);
              p = rotY(p, tEff * (rXZ > 2.75 ? (0.34 / pow(max(1.0, rXZ), 0.7)) : 0.15));
            } else if (uMode > 2.5 && uMode < 3.5) {
              float r = length(p.xy);
              float swirlA = tEff * (0.28 / (0.65 + r * 0.45));
              float ca = cos(swirlA);
              float sa = sin(swirlA);
              p.xy = vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
              p.z = clamp(p.z, -0.85, 0.85);
            } else if (uMode > 5.5 && uMode < 6.5) {
              float cyc = fract(tEff * 0.72);
              float beat = (exp(-pow((cyc - 0.16) * 8.0, 2.0)) + 0.55 * exp(-pow((cyc - 0.38) * 9.0, 2.0))) * orgAmp;
              p *= 1.0 + beat * 0.065;
            } else if (uMode > 6.5 && uMode < 7.5) {
              float rXZ = length(p.xz);
              p = rotY(p, tEff * (0.13 / (0.45 + pow(rXZ, 0.55))));
            }
            ${CURSOR_INTERACTION_GLSL}
            vColor = outCol;
            vBoost = tw;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          varying float vBoost;
          uniform float uOpacity;
          void main() {
            gl_FragColor = vec4(vColor * (0.95 + vBoost * 0.35), clamp(uOpacity * vBoost, 0.0, 0.9));
          }
        `,
      })
    );
    filamentLines = new THREE.LineSegments(fGeo, filamentMat);
    filamentLines.frustumCulled = false;
  }

  return { points, filaments: filamentLines, pointMat, filamentMat };
}

// ============================================================================
// 1. BRAIN — Dense Glowing 3D Pixel Cortex + Corpus Callosum + Synaptic Filaments
// ============================================================================
function buildBrain(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const shapeGeo = generateShapeGeometry('brain', 1);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'breathe_synapse', {
    filamentOpacity: 0.44,
    brightSparkRatio: 0.22,
    sizeBoost: 1.15,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  return {
    group,
    defaultDistance: 10.6,
    defaultPitch: 0.16,
    centerY: 0.12,
    isScientific: false,
    caption: 'Cerveau holographique — 2 hémisphères, cervelet, tronc cérébral et maillage neuronal.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      const g = (0.84 + glowIntensity * 0.88) * brightness;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = g;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.3 + glowIntensity * 0.34) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 2. HEART — Sculpted Particle Heart + Meridian Filaments + Calm Cardiac Pulse
// ============================================================================
function buildHeart(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const shapeGeo = generateShapeGeometry('heart', 1);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'heart_beat', {
    filamentOpacity: 0.3,
    brightSparkRatio: 0.2,
    sizeBoost: 1.12,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  return {
    group,
    defaultDistance: 9.6,
    defaultPitch: 0.12,
    centerY: 0.1,
    isScientific: false,
    caption: 'Cœur lumineux en particules 3D — méridiens organiques et battement synchronisé.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      const effT = time * (reducedMotion ? 0.1 : 1.0);
      const cyc = (effT * 0.72) % 1;
      const lub = Math.exp(-Math.pow((cyc - 0.16) * 8, 2));
      const dub = 0.55 * Math.exp(-Math.pow((cyc - 0.38) * 9, 2));
      const beat = reducedMotion ? 0 : lub + dub;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.78 + glowIntensity * 0.84) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.2 + beat * 0.24 + glowIntensity * 0.2) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 2b. BODY — Sculpted Particle Human Silhouette + Meridian Spine Filaments
// ============================================================================
function buildBody(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const shapeGeo = generateShapeGeometry('body', 1);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'breathe_synapse', {
    filamentOpacity: 0.28,
    brightSparkRatio: 0.2,
    sizeBoost: 1.08,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  return {
    group,
    defaultDistance: 10.6,
    defaultPitch: 0.08,
    centerY: 0.0,
    isScientific: true,
    caption: 'Silhouette humaine en particules — axe nerveux et méridiens.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      const effT = time * (reducedMotion ? 0.1 : 1.0);
      const breathe = reducedMotion ? 0 : Math.sin(effT * 0.9) * 0.08;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.76 + glowIntensity * 0.8 + breathe) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.18 + glowIntensity * 0.18) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 3. TORNADO — Pure GPU Rankine Vortex Particle Volume + Helical Flow Ribbons
// ============================================================================
function buildTornado(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const cLow = stopColor(opts.stops, 0.12);
  const cHigh = stopColor(opts.stops, 0.78);
  const rand = seededRand(5150);

  // GPU helical flow ribbons replacing heavy funnel & cap geometry (1 draw call)
  const ribbonCount = 16;
  const segsPerRibbon = 28;
  const ribPos = new Float32Array(ribbonCount * segsPerRibbon * 2 * 3);
  const ribCol = new Float32Array(ribbonCount * segsPerRibbon * 2 * 3);
  const ribMeta = new Float32Array(ribbonCount * segsPerRibbon * 2 * 2); // (h, spinPhase)
  let rv = 0;

  for (let rIdx = 0; rIdx < ribbonCount; rIdx++) {
    const ba = (rIdx / ribbonCount) * Math.PI * 2 + rand() * 0.35;
    const radScale = 0.65 + (rIdx % 3) * 0.22;
    const turns = 2.6 + (rIdx % 2) * 0.75;
    for (let s = 0; s < segsPerRibbon; s++) {
      const h0 = s / segsPerRibbon;
      const h1 = (s + 1) / segsPerRibbon;
      const makePt = (h: number) => {
        const flare = (0.24 + Math.pow(h, 2.2) * 2.55) * radScale;
        const a = ba + h * turns * Math.PI * 2;
        const bx = Math.sin(h * 3.8) * 0.45;
        const bz = Math.cos(h * 3.1) * 0.28;
        return [Math.cos(a) * flare + bx, -3.15 + h * 6.3, Math.sin(a) * flare + bz];
      };
      const p0 = makePt(h0);
      const p1 = makePt(h1);
      for (let k = 0; k < 2; k++) {
        const pt = k === 0 ? p0 : p1;
        const h = k === 0 ? h0 : h1;
        _color.copy(cLow).lerp(cHigh, h);
        ribPos[rv * 3] = pt[0];
        ribPos[rv * 3 + 1] = pt[1];
        ribPos[rv * 3 + 2] = pt[2];
        ribCol[rv * 3] = _color.r;
        ribCol[rv * 3 + 1] = _color.g;
        ribCol[rv * 3 + 2] = _color.b;
        ribMeta[rv * 2] = h;
        ribMeta[rv * 2 + 1] = ba;
        rv++;
      }
    }
  }

  const ribGeo = d.trackGeo(new THREE.BufferGeometry());
  ribGeo.setAttribute('position', new THREE.BufferAttribute(ribPos, 3));
  ribGeo.setAttribute('color', new THREE.BufferAttribute(ribCol, 3));
  ribGeo.setAttribute('aMeta', new THREE.BufferAttribute(ribMeta, 2));
  const ribMat = d.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.34 },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.77 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec2 aMeta;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uTime;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          float orgAmp = mix(1.0, 0.1, uReducedMotion);
          float h = aMeta.x;
          float ang = tEff * (1.2 - h * 0.45);
          float ca = cos(ang); float sa = sin(ang);
          vec3 p = vec3(position.x * ca - position.z * sa, position.y, position.x * sa + position.z * ca);
          p.x += sin(tEff * 1.4 + h * 6.0) * 0.12 * (1.0 - h * 0.4) * orgAmp;
          p.z += cos(tEff * 1.2 + h * 5.5) * 0.12 * (1.0 - h * 0.4) * orgAmp;
          vec3 outCol = color;
          float phaseVal = aMeta.y + h * 4.0;
          float tw = smoothstep(0.0, 0.12, h) * smoothstep(1.0, 0.85, h) * (0.78 + 0.22 * sin(tEff * 1.1 - h * 8.0 + aMeta.y));
          float sizeMul = 1.0;
          float aSize = 1.4;
          ${CURSOR_INTERACTION_GLSL}
          vColor = outCol;
          vAlpha = tw;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uOpacity;
        void main() {
          gl_FragColor = vec4(vColor, clamp(vAlpha * uOpacity, 0.0, 0.88));
        }
      `,
    })
  );
  const ribbons = new THREE.LineSegments(ribGeo, ribMat);
  ribbons.frustumCulled = false;
  group.add(ribbons);

  // Dense multi-layer GPU-driven Kinetic Particles (vortex core + mesocyclone anvil + ground suction ring)
  const vCount = Math.round(9200 * opts.particleMultiplier);
  const vData = new Float32Array(vCount * 4);
  const vCol = new Float32Array(vCount * 3);
  const vSiz = new Float32Array(vCount);
  const vDummy = new Float32Array(vCount * 3);
  for (let i = 0; i < vCount; i++) {
    const isGroundBurst = i >= vCount * 0.78;
    const isAnvil = !isGroundBurst && i >= vCount * 0.6;
    const h0 = isGroundBurst ? rand() * 0.1 : isAnvil ? 0.86 + rand() * 0.14 : rand() * 0.92;
    vData[i * 4] = h0;
    vData[i * 4 + 1] = rand() * Math.PI * 2;
    vData[i * 4 + 2] = isGroundBurst ? 1.6 + rand() * 3.1 : isAnvil ? 1.1 + rand() * 1.35 : 0.74 + rand() * 0.96;
    vData[i * 4 + 3] = isGroundBurst ? -(1.1 + rand() * 0.95) : 0.72 + rand() * 1.35;
    _color.copy(cLow).lerp(cHigh, isGroundBurst ? 0.18 : h0);
    if (rand() < 0.18) _color.lerp(_cWhite, 0.56);
    vCol[i * 3] = _color.r;
    vCol[i * 3 + 1] = _color.g;
    vCol[i * 3 + 2] = _color.b;
    vSiz[i] = rand() < 0.12 ? 2.6 + rand() * 1.55 : 0.88 + rand() * 1.25;
  }
  const vGeo = d.trackGeo(new THREE.BufferGeometry());
  vGeo.setAttribute('position', new THREE.BufferAttribute(vDummy, 3));
  vGeo.setAttribute('aData', new THREE.BufferAttribute(vData, 4));
  vGeo.setAttribute('color', new THREE.BufferAttribute(vCol, 3));
  vGeo.setAttribute('aSize', new THREE.BufferAttribute(vSiz, 1));

  const vMat = d.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 1.0 },
        uDpr: { value: 1.5 },
        uMouse: { value: new THREE.Vector3() },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.77 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSpark;
        uniform float uTime;
        uniform float uDpr;
        uniform vec3 uMouse;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          float orgAmp = mix(1.0, 0.1, uReducedMotion);
          vec3 outCol = color;
          float h0 = aData.x;
          float ang0 = aData.y;
          float rScale = aData.z;
          float spd = aData.w;
          float sizeMul = 1.0;
          float phaseVal = ang0 + h0 * 6.283;
          float tw = 0.0;

          vec3 p;
          if (spd < 0.0) {
            float gSpd = abs(spd);
            float prog = fract(h0 * 4.0 + tEff * 0.28 * gSpd);
            float r = mix(3.4 * rScale * 0.42, 0.24, prog);
            float a = ang0 + tEff * (3.2 / (0.35 + r));
            p = vec3(cos(a) * r, -3.14 + pow(prog, 2.2) * 0.72, sin(a) * r);
            tw = sin(prog * 3.14159) * 0.94;
          } else {
            float h = fract(h0 + tEff * 0.16 * spd);
            float flare = (0.24 + pow(h, 2.22) * 2.55) * rScale;
            float a = ang0 + tEff * spd * (3.4 - h * 1.4) - h * 9.5;
            float whipX = sin(h * 3.8) * 0.45 + sin(tEff * 1.6 + h * 7.5) * (1.0 - h * 0.55) * 0.16 * orgAmp;
            float whipZ = cos(h * 3.1) * 0.28 + cos(tEff * 1.4 + h * 7.0) * (1.0 - h * 0.55) * 0.16 * orgAmp;
            p = vec3(cos(a) * flare + whipX, -3.18 + h * 6.38, sin(a) * flare + whipZ);
            tw = smoothstep(0.0, 0.08, h) * smoothstep(1.0, 0.82, h) * 0.96;
          }

          ${CURSOR_INTERACTION_GLSL}

          vColor = outCol;
          vAlpha = tw;
          vSpark = sparkBoost;

          float distComp = 14.5 / pow(max(3.8, -mv.z), 0.66);
          gl_PointSize = clamp(aSize * sizeMul * uDpr * distComp, 1.35 * uDpr, 11.5 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: KINETIC_PIXEL_FRAG,
    })
  );
  const vortexPixels = new THREE.Points(vGeo, vMat);
  vortexPixels.frustumCulled = false;
  group.add(vortexPixels);

  return {
    group,
    defaultDistance: 12.6,
    defaultPitch: 0.18,
    centerY: 0,
    isScientific: false,
    caption: 'Supercellule particulaire — vortex Rankine, rubans hélicoïdaux et poussières orbitales.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      vMat.uniforms.uTime.value = time;
      vMat.uniforms.uGlow.value = (0.8 + glowIntensity * 0.86) * brightness;
      vMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(vMat.uniforms, params);
      syncFilamentUniforms(ribMat, time, (0.22 + glowIntensity * 0.28) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 4. TORUS — Particle-First Helical Tokamak Ribbons + Poloidal Kinetic Plasma
// ============================================================================
function buildTorus(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const torusStyle: TorusStyle = opts.torusStyle || 'tokamak';
  const c1 = stopColor(opts.stops, 0.2);
  const c2 = stopColor(opts.stops, 0.75);
  const majorR = 148 * NODE_WORLD_SCALE; // 2.59 — exact match with computeNodeTarget3D('torus')
  const minorR = 54 * NODE_WORLD_SCALE; // 0.945

  // Base filament pixel coils from morphShapes
  const shapeGeo = generateShapeGeometry(
    'torus',
    1,
    opts.atomStyle,
    opts.dnaStyle,
    opts.blackHoleStyle,
    opts.planetStyle,
    opts.galaxyStyle,
    opts.portalStyle,
    torusStyle,
    opts.crystalStyle,
    opts.waveStyle,
    opts.constellationStyle
  );
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'orbital_pulse', {
    filamentOpacity: torusStyle === 'tokamak' ? 0.32 : 0.42,
    brightSparkRatio: 0.18,
    sizeBoost: torusStyle === 'mobius' ? 1.12 : 1.06,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  if (torusStyle !== 'tokamak') {
    const caption =
      torusStyle === 'mobius'
        ? 'Ruban de Möbius particulaire — surface torsadée à un seul bord et rails lumineux.'
        : 'Anneaux borroméens en particules — trois tores orthogonaux entrelacés.';
    return {
      group,
      defaultDistance: torusStyle === 'triple' ? 11.0 : 10.6,
      defaultPitch: torusStyle === 'triple' ? 0.32 : 0.38,
      centerY: 0,
      isScientific: false,
      caption,
      update(params) {
        const { time, brightness, glowIntensity, dpr = 1.5 } = params;
        const g = (0.78 + glowIntensity * 0.88) * brightness;
        cloud.pointMat.uniforms.uTime.value = time;
        cloud.pointMat.uniforms.uGlow.value = g;
        cloud.pointMat.uniforms.uDpr.value = dpr;
        syncCursorUniforms(cloud.pointMat.uniforms, params);
        syncFilamentUniforms(cloud.filamentMat, time, (0.24 + glowIntensity * 0.28) * brightness, params);
      },
      dispose: d.disposeAll,
    };
  }

  // Poloidal helical field ribbons (pure LineSegments — zero heavy metal cylinder/torus meshes)
  const ribCoils = 18;
  const ribSegs = 28;
  const rPos = new Float32Array(ribCoils * ribSegs * 2 * 3);
  const rCol = new Float32Array(ribCoils * ribSegs * 2 * 3);
  let idx = 0;
  for (let c = 0; c < ribCoils; c++) {
    const phi = (c / ribCoils) * Math.PI * 2;
    _color.copy(c1).lerp(c2, c / ribCoils);
    for (let s = 0; s < ribSegs; s++) {
      const th0 = (s / ribSegs) * Math.PI * 2;
      const th1 = ((s + 1) / ribSegs) * Math.PI * 2;
      const rr = minorR * 1.08;
      const R0 = majorR + rr * Math.cos(th0);
      const R1 = majorR + rr * Math.cos(th1);
      const p0x = Math.cos(phi + th0 * 0.08) * R0;
      const p0y = rr * Math.sin(th0);
      const p0z = Math.sin(phi + th0 * 0.08) * R0;
      const p1x = Math.cos(phi + th1 * 0.08) * R1;
      const p1y = rr * Math.sin(th1);
      const p1z = Math.sin(phi + th1 * 0.08) * R1;
      rPos[idx * 3] = p0x;
      rPos[idx * 3 + 1] = p0y;
      rPos[idx * 3 + 2] = p0z;
      rCol[idx * 3] = _color.r;
      rCol[idx * 3 + 1] = _color.g;
      rCol[idx * 3 + 2] = _color.b;
      idx++;
      rPos[idx * 3] = p1x;
      rPos[idx * 3 + 1] = p1y;
      rPos[idx * 3 + 2] = p1z;
      rCol[idx * 3] = _color.r;
      rCol[idx * 3 + 1] = _color.g;
      rCol[idx * 3 + 2] = _color.b;
      idx++;
    }
  }
  const ribGeo = d.trackGeo(new THREE.BufferGeometry());
  ribGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  ribGeo.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
  const ribMat = d.trackMat(
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const ribGroup = new THREE.LineSegments(ribGeo, ribMat);
  group.add(ribGroup);

  // Dense GPU poloidal plasma particles inside the tokamak
  const trRand = seededRand(9001);
  const trN = Math.round(5400 * opts.particleMultiplier);
  const trData = new Float32Array(trN * 4);
  const trCol = new Float32Array(trN * 3);
  const trSiz = new Float32Array(trN);
  const trDummy = new Float32Array(trN * 3);
  for (let i = 0; i < trN; i++) {
    trData[i * 4] = trRand() * Math.PI * 2;
    trData[i * 4 + 1] = trRand() * Math.PI * 2;
    trData[i * 4 + 2] = minorR * (0.48 + trRand() * 0.62);
    trData[i * 4 + 3] = 0.45 + trRand() * 0.85;
    _color.copy(c1).lerp(c2, trRand());
    if (trRand() < 0.24) _color.lerp(_cWhite, 0.7);
    trCol[i * 3] = _color.r;
    trCol[i * 3 + 1] = _color.g;
    trCol[i * 3 + 2] = _color.b;
    trSiz[i] = trRand() < 0.14 ? 3.0 + trRand() * 1.6 : 0.95 + trRand() * 1.3;
  }
  const trGeo = d.trackGeo(new THREE.BufferGeometry());
  trGeo.setAttribute('position', new THREE.BufferAttribute(trDummy, 3));
  trGeo.setAttribute('aData', new THREE.BufferAttribute(trData, 4));
  trGeo.setAttribute('color', new THREE.BufferAttribute(trCol, 3));
  trGeo.setAttribute('aSize', new THREE.BufferAttribute(trSiz, 1));
  const trMat = d.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 1.0 },
        uDpr: { value: 1.5 },
        uMajor: { value: majorR },
        uMouse: { value: new THREE.Vector3() },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.77 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSpark;
        uniform float uTime;
        uniform float uDpr;
        uniform float uMajor;
        uniform vec3 uMouse;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          vec3 outCol = color;
          float phi = aData.x + tEff * aData.w * 0.48;
          float theta = aData.y + tEff * aData.w * 1.15;
          float rr = aData.z;
          float R = uMajor + rr * cos(theta);
          vec3 p = vec3(cos(phi) * R, rr * sin(theta), sin(phi) * R);
          float sizeMul = 1.0;
          float phaseVal = aData.x + aData.y;
          float tw = 0.85 + 0.15 * sin(tEff * 0.65 + aData.y);

          ${CURSOR_INTERACTION_GLSL}

          vColor = outCol;
          vAlpha = tw;
          vSpark = sparkBoost;

          float distComp = 14.5 / pow(max(3.8, -mv.z), 0.66);
          gl_PointSize = clamp(aSize * sizeMul * uDpr * distComp, 1.35 * uDpr, 11.5 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: KINETIC_PIXEL_FRAG,
    })
  );
  const torusPixels = new THREE.Points(trGeo, trMat);
  torusPixels.frustumCulled = false;
  group.add(torusPixels);

  return {
    group,
    defaultDistance: 10.6,
    defaultPitch: 0.42,
    centerY: 0,
    isScientific: false,
    caption: 'Tore magnétique en particules 3D — rubans poloïdaux et flux de plasma orbital.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      const g = (0.78 + glowIntensity * 0.88) * brightness;
      ribGroup.rotation.y = time * (reducedMotion ? 0.01 : 0.12);
      ribMat.opacity = Math.min(0.65, (0.2 + glowIntensity * 0.28) * brightness);
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = g;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.22 + glowIntensity * 0.26) * brightness, params);
      trMat.uniforms.uTime.value = time;
      trMat.uniforms.uGlow.value = g;
      trMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(trMat.uniforms, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 5. PORTAL — Dimensional Particle Aperture / Chrono-Astrolabe / Spacetime Rift
// (Zero forward Z-streaming toward camera; calm lateral vortex & orbital runes)
// ============================================================================
function buildPortal(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const c1 = stopColor(opts.stops, 0.15);
  const c2 = stopColor(opts.stops, 0.65);
  const style = opts.portalStyle;

  const shapeGeo = generateShapeGeometry('portal', 1, opts.atomStyle, opts.dnaStyle, opts.blackHoleStyle, opts.planetStyle, opts.galaxyStyle, style);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'portal_wave', {
    filamentOpacity: 0.34,
    brightSparkRatio: 0.18,
    sizeBoost: 1.1,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  // Sacred-geometry mandala runes rotating smoothly around the aperture
  const runeRings: THREE.LineSegments[] = [];
  if (style === 'stargate' || style === 'hyperring') {
    const runeConfigs = [
      { r: 2.55, sides: 8, color: c1 },
      { r: 2.08, sides: 12, color: c2 },
      { r: 1.38, sides: 6, color: new THREE.Color('#fde68a') },
    ];
    for (const rc of runeConfigs) {
      const verts: number[] = [];
      for (let i = 0; i < rc.sides; i++) {
        const a0 = (i / rc.sides) * Math.PI * 2;
        const a1 = ((i + 1) / rc.sides) * Math.PI * 2;
        const a2 = ((i + 3) / rc.sides) * Math.PI * 2;
        verts.push(
          Math.cos(a0) * rc.r, Math.sin(a0) * rc.r, 0.08,
          Math.cos(a1) * rc.r, Math.sin(a1) * rc.r, 0.08,
          Math.cos(a0) * rc.r, Math.sin(a0) * rc.r, 0.08,
          Math.cos(a2) * rc.r, Math.sin(a2) * rc.r, 0.08
        );
      }
      const rGeo = d.trackGeo(new THREE.BufferGeometry());
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      const rMat = d.trackMat(
        new THREE.LineBasicMaterial({
          color: rc.color,
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      const rLines = new THREE.LineSegments(rGeo, rMat);
      group.add(rLines);
      runeRings.push(rLines);
    }
  }

  // Orbital aperture shimmer particles (pure circular/lateral harmonic flow, zero Z-tunnel toward viewer)
  const pRand = seededRand(4044 + style.length * 101);
  const pN = Math.round(3600 * opts.particleMultiplier);
  const pData = new Float32Array(pN * 4);
  const pCol = new Float32Array(pN * 3);
  const pSiz = new Float32Array(pN);
  const pDummy = new Float32Array(pN * 3);
  for (let i = 0; i < pN; i++) {
    pData[i * 4] = pRand();
    pData[i * 4 + 1] = pRand() * Math.PI * 2;
    pData[i * 4 + 2] = style === 'rift' ? (pRand() - 0.5) * 2.0 : 0.42 + pRand() * 0.78;
    pData[i * 4 + 3] = 0.45 + pRand() * 0.9;
    _color.copy(c1).lerp(c2, pRand());
    if (pRand() < 0.25) _color.lerp(_cWhite, 0.72);
    pCol[i * 3] = _color.r;
    pCol[i * 3 + 1] = _color.g;
    pCol[i * 3 + 2] = _color.b;
    pSiz[i] = pRand() < 0.14 ? 3.1 + pRand() * 1.7 : 0.95 + pRand() * 1.35;
  }
  const pGeo = d.trackGeo(new THREE.BufferGeometry());
  pGeo.setAttribute('position', new THREE.BufferAttribute(pDummy, 3));
  pGeo.setAttribute('aData', new THREE.BufferAttribute(pData, 4));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
  pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSiz, 1));
  const pMode = style === 'rift' ? 2 : style === 'hyperring' ? 1 : 0;
  const pMat = d.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 1.0 },
        uDpr: { value: 1.5 },
        uMode: { value: pMode },
        uMouse: { value: new THREE.Vector3() },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.77 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSpark;
        uniform float uTime;
        uniform float uDpr;
        uniform float uMode;
        uniform vec3 uMouse;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          float orgAmp = mix(1.0, 0.1, uReducedMotion);
          vec3 outCol = color;
          float prog = fract(aData.x + tEff * 0.16 * aData.w);
          vec3 p;
          if (uMode > 1.5) {
            float ny = prog * 2.0 - 1.0;
            float w = pow(max(0.0, 1.0 - ny * ny), 0.72) * 1.35;
            p = vec3(aData.y * 0.16 * sin(ny * 5.0 + tEff * 1.1) + aData.z * w, ny * 3.55, sin(tEff * 0.95 + aData.y) * 0.55 * (1.0 - abs(ny)) * orgAmp);
          } else if (uMode > 0.5) {
            float r = 1.65 + aData.z * 1.85;
            float a = aData.y + tEff * aData.w * 0.75;
            float tilt = (aData.x - 0.5) * 2.4;
            p = vec3(cos(a) * r, sin(a) * r * cos(tilt), sin(a) * r * sin(tilt));
          } else {
            // Lateral orbital portal vortex + gentle harmonic standing wave in Z (zero forward streaming)
            float r = 0.55 + aData.z * 2.15;
            float a = aData.y + tEff * aData.w * 0.85 / (0.45 + r * 0.35);
            float zRipple = sin(r * 2.6 - tEff * 1.1 + aData.x * 6.283) * 0.24 * orgAmp;
            p = vec3(cos(a) * r, sin(a) * r, zRipple);
          }
          float sizeMul = 1.0;
          float phaseVal = aData.y + aData.x * 6.283;
          float tw = 0.76 + 0.24 * sin(tEff * 0.85 + aData.y + aData.x * 6.283);

          ${CURSOR_INTERACTION_GLSL}

          vColor = outCol;
          vAlpha = tw;
          vSpark = sparkBoost;

          float distComp = 14.5 / pow(max(3.8, -mv.z), 0.66);
          gl_PointSize = clamp(aSize * sizeMul * uDpr * distComp, 1.35 * uDpr, 11.5 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: KINETIC_PIXEL_FRAG,
    })
  );
  const portalPixels = new THREE.Points(pGeo, pMat);
  portalPixels.frustumCulled = false;
  group.add(portalPixels);

  return {
    group,
    defaultDistance: 11.2,
    defaultPitch: 0.16,
    centerY: 0,
    isScientific: false,
    caption:
      style === 'hyperring'
        ? 'Chrono-Astrolabe dimensionnel — anneaux sacrés gyroscopiques et particules orbitales.'
        : style === 'rift'
          ? 'Faille spatio-temporelle verticale — rideau dimensionnel et ondulation particulaire.'
          : 'Portail dimensionnel Stargate — runes géométriques et vortex orbital en particules 3D.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      const g = (0.78 + glowIntensity * 0.88) * brightness;
      const rotRate = reducedMotion ? 0.08 : 1.0;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = g;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.24 + glowIntensity * 0.28) * brightness, params);
      pMat.uniforms.uTime.value = time;
      pMat.uniforms.uGlow.value = g;
      pMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(pMat.uniforms, params);
      runeRings.forEach((rg, idx) => {
        const dir = idx % 2 === 0 ? 1 : -1;
        if (style === 'hyperring') {
          rg.rotation.set(time * 0.2 * dir * rotRate, time * 0.26 * (idx + 1) * 0.4 * rotRate, time * 0.14 * rotRate);
        } else {
          rg.rotation.z = time * (0.18 + idx * 0.12) * dir * rotRate;
        }
        rg.scale.setScalar(1 + (reducedMotion ? 0 : Math.sin(time * 1.4 + idx * 1.1) * 0.02));
        (rg.material as THREE.LineBasicMaterial).opacity = (0.3 + glowIntensity * 0.38) * brightness;
      });
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 6. PLANET — 8 Distinct High-Density Pixel Worlds + Atmospheric Halo
// ============================================================================
function buildPlanet(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const style = opts.planetStyle === 'saturn' ? 'ringed' : opts.planetStyle === 'jupiter' ? 'gas' : opts.planetStyle;

  const shapeGeo = generateShapeGeometry('planet', 1, opts.atomStyle, opts.dnaStyle, opts.blackHoleStyle, style, opts.galaxyStyle, opts.portalStyle);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, style === 'binary' ? 'swirl' : 'planet_spin', {
    filamentOpacity: 0.26,
    brightSparkRatio: 0.15,
    sizeBoost: 1.05,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  // Particle-first atmospheric halo shell (zero sphere geometry overlay)
  let atmoPoints: THREE.Points | null = null;
  let atmoMat: THREE.ShaderMaterial | null = null;
  if (style !== 'binary') {
    const atmoColorMap: Record<string, string> = {
      rocky: '#93c5fd',
      gas: '#fdba74',
      ice: '#7dd3fc',
      volcanic: '#fb923c',
      ocean: '#38bdf8',
      ringed: '#fde68a',
      dyson: '#fef08a',
    };
    const rWorld = (style === 'dyson' ? 96 : style === 'gas' ? 152 : style === 'ringed' ? 134 : 148) * NODE_WORLD_SCALE;
    const atmoCount = Math.max(260, Math.round(780 * opts.particleMultiplier));
    const aPos = new Float32Array(atmoCount * 3);
    const aCol = new Float32Array(atmoCount * 3);
    const aSize = new Float32Array(atmoCount);
    const aAlpha = new Float32Array(atmoCount);
    const aPhase = new Float32Array(atmoCount);
    const pRand = seededRand(8123 + style.length * 41);
    const baseAtmo = new THREE.Color(atmoColorMap[style] || '#38bdf8');
    for (let i = 0; i < atmoCount; i++) {
      const th = pRand() * Math.PI * 2;
      const u = pRand() * 2 - 1;
      const sphi = Math.sqrt(Math.max(0, 1 - u * u));
      const rr = rWorld * (1.03 + pRand() * 0.11);
      aPos[i * 3] = Math.cos(th) * sphi * rr;
      aPos[i * 3 + 1] = u * rr * (style === 'gas' ? 0.93 : 1.0);
      aPos[i * 3 + 2] = Math.sin(th) * sphi * rr;
      _color.copy(baseAtmo).lerp(_cWhite, pRand() * 0.25);
      aCol[i * 3] = _color.r;
      aCol[i * 3 + 1] = _color.g;
      aCol[i * 3 + 2] = _color.b;
      aSize[i] = 0.8 + pRand() * 1.15;
      aAlpha[i] = 0.28 + pRand() * 0.26;
      aPhase[i] = pRand() * Math.PI * 2;
    }
    const atmoGeo = d.trackGeo(new THREE.BufferGeometry());
    atmoGeo.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
    atmoGeo.setAttribute('color', new THREE.BufferAttribute(aCol, 3));
    atmoGeo.setAttribute('aSize', new THREE.BufferAttribute(aSize, 1));
    atmoGeo.setAttribute('aAlpha', new THREE.BufferAttribute(aAlpha, 1));
    atmoGeo.setAttribute('aPhase', new THREE.BufferAttribute(aPhase, 1));
    atmoMat = d.trackMat(cloud.pointMat.clone());
    atmoMat.uniforms = {
      uTime: { value: 0 },
      uGlow: { value: 0.72 },
      uDpr: { value: 1.5 },
      uMode: { value: 2 },
      uMouse: { value: new THREE.Vector3() },
      uMouseActive: { value: 0 },
      uPointerNdc: { value: new THREE.Vector2() },
      uPointerVel: { value: new THREE.Vector2() },
      uAspect: { value: 1.77 },
      uSelectWorld: { value: new THREE.Vector3() },
      uSelectActive: { value: 0 },
      uMotion: { value: 0 },
      uReducedMotion: { value: 0 },
    };
    atmoPoints = new THREE.Points(atmoGeo, atmoMat);
    atmoPoints.frustumCulled = false;
    group.add(atmoPoints);
  }

  // Luminous geodesic inter-domain arcs connecting orbital hubs across the globe (LineSegments, zero Mesh)
  let domainArcsMat: THREE.ShaderMaterial | null = null;
  {
    const rGlobe = (style === 'dyson' ? 96 : style === 'gas' ? 152 : style === 'ringed' ? 134 : 148) * NODE_WORLD_SCALE;
    const hubCount = 9;
    const hubs: THREE.Vector3[] = [];
    for (let i = 0; i < hubCount; i++) {
      const phi = Math.acos(1 - (2 * (i + 0.5)) / hubCount);
      const theta = Math.PI * (1 + Math.sqrt(5)) * i;
      hubs.push(new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * rGlobe * 1.02,
        Math.cos(phi) * rGlobe * (style === 'gas' ? 0.94 : 1.02),
        Math.sin(phi) * Math.sin(theta) * rGlobe * 1.02
      ));
    }
    const arcPairs: Array<[number, number]> = [
      [0, 1], [0, 3], [1, 2], [1, 4], [2, 5], [2, 6], [3, 4], [3, 7],
      [4, 5], [4, 8], [5, 7], [6, 7], [6, 8], [7, 8], [0, 4], [1, 6],
    ];
    const segs = 28;
    const totalVerts = arcPairs.length * segs * 2;
    const posArr = new Float32Array(totalVerts * 3);
    const colArr = new Float32Array(totalVerts * 3);
    const tArr = new Float32Array(totalVerts);
    const seedArr = new Float32Array(totalVerts);
    const _vA = new THREE.Vector3();
    const _vB = new THREE.Vector3();
    const _cStart = new THREE.Color();
    const _cEnd = new THREE.Color();

    arcPairs.forEach(([ia, ib], pairIdx) => {
      const ha = hubs[ia];
      const hb = hubs[ib];
      const dist = ha.distanceTo(hb);
      const peakLift = 1.18 + Math.min(0.45, dist / (rGlobe * 5.2));
      _cStart.copy(stopColor(opts.stops, ia / Math.max(1, hubCount - 1)));
      _cEnd.copy(stopColor(opts.stops, ib / Math.max(1, hubCount - 1)));

      const sampleArc = (u: number, out: THREE.Vector3) => {
        out.copy(ha).lerp(hb, u).normalize();
        const lift = rGlobe * (1.02 + Math.sin(u * Math.PI) * (peakLift - 1.0));
        out.multiplyScalar(lift);
      };

      for (let s = 0; s < segs; s++) {
        const u0 = s / segs;
        const u1 = (s + 1) / segs;
        sampleArc(u0, _vA);
        sampleArc(u1, _vB);
        const base = (pairIdx * segs + s) * 2;
        posArr[base * 3] = _vA.x;
        posArr[base * 3 + 1] = _vA.y;
        posArr[base * 3 + 2] = _vA.z;
        posArr[(base + 1) * 3] = _vB.x;
        posArr[(base + 1) * 3 + 1] = _vB.y;
        posArr[(base + 1) * 3 + 2] = _vB.z;

        _color.copy(_cStart).lerp(_cEnd, u0);
        colArr[base * 3] = _color.r;
        colArr[base * 3 + 1] = _color.g;
        colArr[base * 3 + 2] = _color.b;
        _color.copy(_cStart).lerp(_cEnd, u1);
        colArr[(base + 1) * 3] = _color.r;
        colArr[(base + 1) * 3 + 1] = _color.g;
        colArr[(base + 1) * 3 + 2] = _color.b;

        tArr[base] = u0;
        tArr[base + 1] = u1;
        seedArr[base] = pairIdx * 0.73;
        seedArr[base + 1] = pairIdx * 0.73;
      }
    });

    const arcGeo = d.trackGeo(new THREE.BufferGeometry());
    arcGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    arcGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    arcGeo.setAttribute('aT', new THREE.BufferAttribute(tArr, 1));
    arcGeo.setAttribute('aSeed', new THREE.BufferAttribute(seedArr, 1));
    domainArcsMat = d.trackMat(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.65 },
          uReducedMotion: { value: 0 },
        },
        vertexShader: /* glsl */ `
          attribute float aT;
          attribute float aSeed;
          attribute vec3 color;
          varying vec3 vColor;
          varying float vT;
          varying float vSeed;
          void main() {
            vColor = color;
            vT = aT;
            vSeed = aSeed;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          varying float vT;
          varying float vSeed;
          uniform float uTime;
          uniform float uOpacity;
          uniform float uReducedMotion;
          void main() {
            float tEff = uTime * mix(1.0, 0.08, uReducedMotion);
            float pulse = pow(max(0.0, sin((vT - tEff * 0.42 + vSeed) * 6.28318)), 6.0);
            float endFade = smoothstep(0.0, 0.08, vT) * smoothstep(1.0, 0.92, vT);
            vec3 col = mix(vColor, vec3(1.0, 0.98, 0.92), pulse * 0.72);
            float a = (0.28 + pulse * 0.92) * endFade * uOpacity;
            gl_FragColor = vec4(col * (1.1 + pulse * 0.85), clamp(a, 0.0, 1.0));
          }
        `,
      })
    );
    const arcLines = new THREE.LineSegments(arcGeo, domainArcsMat);
    arcLines.frustumCulled = false;
    group.add(arcLines);
  }

  const captions: Record<string, string> = {
    ringed: 'Globe de particules — arcs inter-domaines lumineux et anneaux poussiéreux.',
    gas: 'Géante gazeuse en particules — bandes convectives, aurores et arcs inter-domaines.',
    rocky: 'Planète rocheuse en particules — reliefs, arcs orbitaux et ceinture.',
    ice: 'Monde glacé en particules — banquise fracturée et arcs inter-domaines.',
    volcanic: 'Planète volcanique en particules — croûte incandescente et liaisons orbitales.',
    ocean: 'Monde océanique en particules — océans et arcs inter-domaines.',
    dyson: 'Sphère de Dyson en particules — étoile centrale et arcs énergétiques.',
    binary: 'Système binaire en particules — deux mondes reliés par arcs de plasma.',
  };

  return {
    group,
    defaultDistance: 11.4,
    defaultPitch: style === 'ringed' ? 0.28 : 0.22,
    centerY: 0,
    isScientific: style !== 'dyson',
    caption: captions[style] || captions.ringed,
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      const g = (0.78 + glowIntensity * 0.84) * brightness;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = g;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.2 + glowIntensity * 0.24) * brightness, params);
      if (atmoMat) {
        atmoMat.uniforms.uTime.value = time;
        atmoMat.uniforms.uGlow.value = (0.58 + glowIntensity * 0.56) * brightness;
        atmoMat.uniforms.uDpr.value = dpr;
        syncCursorUniforms(atmoMat.uniforms, params);
      }
      if (domainArcsMat) {
        domainArcsMat.uniforms.uTime.value = time;
        domainArcsMat.uniforms.uOpacity.value = Math.min(0.95, (0.42 + glowIntensity * 0.48) * brightness);
        domainArcsMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
      }
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 7. GALAXY — Volumetric Stardust Pixels (Spiral / Barred / Hoag Ring)
// ============================================================================
function buildGalaxy(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const style = opts.galaxyStyle;
  const shapeGeo = generateShapeGeometry('galaxy', 1, opts.atomStyle, opts.dnaStyle, opts.blackHoleStyle, opts.planetStyle, style, opts.portalStyle);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'galaxy_spin', {
    filamentOpacity: style === 'webmap' ? 0.42 : style === 'fireworks' ? 0.26 : 0.16,
    brightSparkRatio: style === 'fireworks' ? 0.28 : 0.2,
    sizeBoost: style === 'nebula' ? 1.24 : 1.08,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  const softTex = d.trackTex(createSoftDiscTexture());
  const bulgeBaseOpacity =
    style === 'deepfield' ? 0.22 : style === 'fireworks' ? 0.18 : style === 'webmap' ? 0.28 : 0.52;
  const bulgeMat = d.trackMat(
    new THREE.SpriteMaterial({
      map: softTex,
      color: style === 'nebula' ? '#c4b5fd' : style === 'webmap' ? '#bae6fd' : '#fff1cc',
      transparent: true,
      opacity: bulgeBaseOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const bulge = new THREE.Sprite(bulgeMat);
  bulge.scale.set(style === 'ring' ? 2.8 : style === 'nebula' ? 5.2 : 4.1, style === 'ring' ? 2.4 : style === 'nebula' ? 3.8 : 2.8, 1);
  group.add(bulge);

  const captions: Record<string, string> = {
    spiral: 'Galaxie spirale multicolore — 4 bras différentiels et amas lumineux.',
    deepfield: 'Deep Field — champ profond de galaxies spirales et elliptiques.',
    nebula: 'Nebula — rubans de gaz ionisé et piliers stellaires.',
    webmap: 'Webmap — toile cosmique reliant les nœuds galactiques.',
    fireworks: 'Fireworks — explosions radiales d’étoiles et gerbes lumineuses.',
    ring: 'Objet de Hoag — noyau dense doré entouré d’un anneau d’étoiles bleues.',
    barred: 'Galaxie spirale barrée — barre stellaire centrale et deux grands bras.',
  };

  return {
    group,
    defaultDistance: style === 'deepfield' ? 12.6 : 12.0,
    defaultPitch: style === 'fireworks' ? 0.18 : style === 'deepfield' ? 0.28 : 0.5,
    centerY: 0,
    isScientific: style !== 'fireworks',
    caption: captions[style] || captions.spiral,
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.82 + glowIntensity * 0.86) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(
        cloud.filamentMat,
        time,
        (style === 'webmap' ? 0.34 : 0.2) * (0.65 + glowIntensity * 0.55) * brightness,
        params
      );
      bulgeMat.opacity = bulgeBaseOpacity * (0.65 + glowIntensity * 0.6) * brightness;
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 8. BLACK HOLE — Hybrid 3D Event Horizon + Doppler Disk + 6 Style Pixel Fields
// ============================================================================
function buildBlackHole(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const st = opts.blackHoleStyle === 'gargantua' ? 'supermassive' : opts.blackHoleStyle === 'void' ? 'abyssal' : opts.blackHoleStyle;

  const isAbyss = st === 'abyssal';
  const isKerr = st === 'kerr';
  const isQuasar = st === 'quasar';
  const isLens = st === 'lens';
  const isSchwarz = st === 'schwarzschild';

  const hotColor = isKerr ? '#e0f2fe' : isAbyss ? '#94a3b8' : isLens ? '#fef08a' : '#fffdf4';
  const midColor = isKerr ? '#38bdf8' : isAbyss ? '#6366f1' : isQuasar ? '#a78bfa' : isLens ? '#22d3ee' : '#fbbf24';
  const outerColor = isKerr ? '#1d4ed8' : isAbyss ? '#1e1b4b' : isQuasar ? '#ec4899' : '#b45309';

  const bhRadius = isQuasar ? 1.12 : isAbyss ? 1.32 : isSchwarz ? 1.38 : 1.24;

  // Pitch-black 3D Event Horizon sphere + razor-thin double golden-white photon ring
  const horizonMesh = new THREE.Mesh(
    d.trackGeo(new THREE.SphereGeometry(bhRadius, 64, 64)),
    d.trackMat(new THREE.MeshBasicMaterial({ color: '#000000', depthWrite: true }))
  );
  horizonMesh.renderOrder = 2;
  group.add(horizonMesh);

  // Inner sharp relativistic photon ring (crisp white-gold silhouette)
  const photonMat = d.trackMat(createFresnelMaterial(hotColor, 9.5, 1.15));
  const photonSphere = new THREE.Mesh(d.trackGeo(new THREE.SphereGeometry(bhRadius * 1.032, 64, 64)), photonMat);
  photonSphere.renderOrder = 3;
  group.add(photonSphere);

  // Soft golden gravitational lensing halo around the horizon shadow (zero heavy bloom pass)
  const haloMat = d.trackMat(createFresnelMaterial(midColor, 3.6, isAbyss ? 0.25 : 0.48));
  const haloSphere = new THREE.Mesh(d.trackGeo(new THREE.SphereGeometry(bhRadius * 1.18, 48, 48)), haloMat);
  haloSphere.renderOrder = 1;
  group.add(haloSphere);

  // GLSL Relativistic Accretion Shader Disk(s) tailored to each of the 6 variants
  const makeAccretionShader = (
    tiltX: number,
    tiltZ: number,
    innerR: number,
    outerR: number,
    alphaScale: number,
    dopplerStrength = 0.85
  ) => {
    const geo = d.trackGeo(new THREE.RingGeometry(innerR, outerR, 144, 8));
    const mat = d.trackMat(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uHot: { value: new THREE.Color(hotColor) },
          uMid: { value: new THREE.Color(midColor) },
          uOuter: { value: new THREE.Color(outerColor) },
          uInner: { value: innerR },
          uOuterR: { value: outerR },
          uAlpha: { value: alphaScale },
          uDoppler: { value: dopplerStrength },
        },
        vertexShader: /* glsl */ `varying vec3 vLocal; void main() { vLocal = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec3 vLocal;
          uniform float uTime;
          uniform vec3 uHot;
          uniform vec3 uMid;
          uniform vec3 uOuter;
          uniform float uInner;
          uniform float uOuterR;
          uniform float uAlpha;
          uniform float uDoppler;

          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
          }
          void main() {
            float r = length(vLocal.xy);
            float t = clamp((r - uInner) / max(0.001, uOuterR - uInner), 0.0, 1.0);
            float a = atan(vLocal.y, vLocal.x);
            // Keplerian differential swirl with fine concentric plasma filaments
            float omega = uTime * (1.45 / (0.35 + t * 1.55));
            float spiralA = a + log(r + 0.16) * 6.4 - omega;
            float spiralB = a + log(r + 0.16) * 3.1 - omega * 0.65;
            float n1 = noise(vec2(spiralA * 3.0, t * 18.0));
            float n2 = noise(vec2(spiralB * 5.2, t * 34.0));
            float bands = 0.52 + 0.48 * sin(t * 36.0 + n1 * 5.5);
            float isco = exp(-t * 14.0) * 1.25;
            float density = (0.34 + 0.66 * (n1 * 0.65 + n2 * 0.35)) * bands + isco * 0.65;
            // Relativistic Doppler beaming: approaching side burns bright white-gold
            float doppler = clamp(0.84 + uDoppler * clamp(-vLocal.x / max(0.5, uOuterR * 0.52), -0.68, 1.0), 0.32, 1.78);
            float fade = smoothstep(0.0, 0.045, t) * smoothstep(1.0, 0.12, t);
            vec3 col = mix(uHot, uMid, smoothstep(0.0, 0.32, t));
            col = mix(col, uOuter, smoothstep(0.28, 0.90, t));
            col = mix(col, vec3(1.0, 0.99, 0.95), clamp(isco * 0.65 + max(0.0, doppler - 1.15) * 0.55, 0.0, 0.85));
            float outA = clamp(fade * density * uAlpha * (0.72 + 0.28 * doppler), 0.0, 1.0);
            gl_FragColor = vec4(col * (1.08 * doppler + isco * 0.72), outA);
          }
        `,
      })
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.set(tiltX, 0, tiltZ);
    mesh.renderOrder = 1;
    group.add(mesh);
    return mat;
  };

  const diskMats: THREE.ShaderMaterial[] = [];
  if (isKerr) {
    diskMats.push(makeAccretionShader(Math.PI / 2 - 0.38, 0.15, bhRadius * 1.22, 5.4, 0.52, 0.9));
    diskMats.push(makeAccretionShader(Math.PI / 2 + 0.31, -0.15, bhRadius * 1.32, 5.0, 0.4, 0.7));
  } else if (isLens) {
    diskMats.push(makeAccretionShader(0.08, 0.05, bhRadius * 1.18, 3.3, 0.5, 0.55));
    diskMats.push(makeAccretionShader(-0.22, 0.14, bhRadius * 1.85, 4.9, 0.36, 0.45));
  } else if (!isAbyss) {
    // Gargantua primary equatorial relativistic disk + upper & lower Einstein lensing arcs
    diskMats.push(makeAccretionShader(Math.PI / 2 - 0.14, 0.03, bhRadius * 1.14, 5.9, 0.62, 0.98));
    diskMats.push(makeAccretionShader(0.04, 0.02, bhRadius * 1.09, bhRadius * 2.28, 0.46, 0.48));
    diskMats.push(makeAccretionShader(Math.PI - 0.12, -0.02, bhRadius * 1.12, bhRadius * 1.92, 0.28, 0.35));
  }

  // Quasar twin polar jets rendered purely as dense GPU plasma particles (zero CylinderGeometry cones)

  // Dense relativistic accretion dust & Einstein lensing filaments with a strict shadow gap around the Event Horizon
  const shapeGeo = generateShapeGeometry('blackhole', 1, opts.atomStyle, opts.dnaStyle, st, opts.planetStyle, opts.galaxyStyle, opts.portalStyle);
  const { particles, filaments } = shapeGeo;
  const keepRand = seededRand(4217);
  const keepProb = Math.max(0.45, Math.min(0.96, 0.9 * (opts.particleKeepDensity ?? opts.particleMultiplier)));
  const clearRadius = Math.max(bhRadius * 1.48, BLACK_HOLE_HORIZON_EXCLUSION_WORLD);
  const bhSpreadXZ = 1.18;
  const bhSpreadY = 1.08;

  const keptIndices: number[] = [];
  const keptPosX: number[] = [];
  const keptPosY: number[] = [];
  const keptPosZ: number[] = [];
  const keptSet = new Map<number, boolean>();

  for (let i = 0; i < particles.length; i++) {
    const p = particles[i];
    const x = p.x * NODE_WORLD_SCALE * bhSpreadXZ;
    const y = -p.y * NODE_WORLD_SCALE * bhSpreadY;
    const z = p.z * NODE_WORLD_SCALE * bhSpreadXZ;
    const isJet = isQuasar && Math.abs(y) > bhRadius * 1.25 && Math.hypot(x, z) < bhRadius * 0.78;
    if (!isJet && Math.hypot(x, y, z) < clearRadius) continue;
    if (keepRand() > keepProb) continue;
    keptIndices.push(i);
    keptPosX.push(x);
    keptPosY.push(y);
    keptPosZ.push(z);
    keptSet.set(i, true);
  }

  // Extra fine accretion-belt luminous dust & lensing halo particles strictly outside clearRadius
  const extraDiskCount = Math.round(2200 * opts.particleMultiplier);
  const rand = seededRand(919);
  const bhN = keptIndices.length + extraDiskCount;
  const bhPos = new Float32Array(bhN * 3);
  const bhCol = new Float32Array(bhN * 3);
  const bhSiz = new Float32Array(bhN);
  const bhMeta = new Float32Array(bhN * 3); // (alpha, phase, spinWeight)

  _cMid.set(midColor);
  _cOuter.set(outerColor);
  for (let k = 0; k < keptIndices.length; k++) {
    const p = particles[keptIndices[k]];
    const x = keptPosX[k];
    const y = keptPosY[k];
    const z = keptPosZ[k];
    bhPos[k * 3] = x;
    bhPos[k * 3 + 1] = y;
    bhPos[k * 3 + 2] = z;

    _color.set(hotColor).lerp(_cMid, Math.min(1, p.t * 1.15));
    if (p.t > 0.6) _color.lerp(_cOuter, (p.t - 0.6) * 1.4);
    if (rand() < 0.11) _color.lerp(_cWhite, 0.45);
    bhCol[k * 3] = _color.r;
    bhCol[k * 3 + 1] = _color.g;
    bhCol[k * 3 + 2] = _color.b;

    bhSiz[k] = Math.max(0.68, p.size * 1.05);
    bhMeta[k * 3] = Math.min(0.84, p.alpha * 0.66);
    bhMeta[k * 3 + 1] = rand() * 6.283;
    const rXZ = Math.hypot(x, z);
    bhMeta[k * 3 + 2] = isQuasar && Math.abs(y) > 1.0 ? -1.0 : isLens ? 0.22 : 0.62 / (0.35 + Math.pow(Math.max(0.5, rXZ), 0.75));
  }
  for (let k = keptIndices.length; k < bhN; k++) {
    const isLensArc = rand() < 0.28;
    const ang = rand() * Math.PI * 2;
    const diskR = clearRadius * (1.06 + Math.pow(rand(), 1.35) * 2.25);
    let x: number;
    let y: number;
    let z: number;
    if (isLensArc) {
      const arcAng = rand() * Math.PI * 2;
      const lensR = clearRadius * (1.12 + rand() * 0.75);
      x = Math.cos(ang) * lensR;
      y = Math.sin(arcAng) * lensR * 0.85;
      z = Math.sin(ang) * lensR * 0.45;
    } else {
      x = Math.cos(ang) * diskR;
      y = (rand() - 0.5) * (0.14 + (diskR - clearRadius) * 0.12);
      z = Math.sin(ang) * diskR;
    }
    if (Math.hypot(x, y, z) < clearRadius) {
      const scaleFix = (clearRadius * 1.06) / Math.max(0.01, Math.hypot(x, y, z));
      x *= scaleFix;
      y *= scaleFix;
      z *= scaleFix;
    }
    bhPos[k * 3] = x;
    bhPos[k * 3 + 1] = y;
    bhPos[k * 3 + 2] = z;

    const radialT = Math.min(1, (diskR - clearRadius) / (clearRadius * 2.2));
    _color.set(hotColor).lerp(_cMid, Math.min(1, radialT * 1.1));
    if (radialT > 0.45) _color.lerp(_cOuter, (radialT - 0.45) * 1.3);
    if (rand() < 0.14) _color.lerp(_cWhite, 0.5);
    bhCol[k * 3] = _color.r;
    bhCol[k * 3 + 1] = _color.g;
    bhCol[k * 3 + 2] = _color.b;

    bhSiz[k] = 0.65 + rand() * 1.45;
    bhMeta[k * 3] = 0.42 + rand() * 0.36;
    bhMeta[k * 3 + 1] = rand() * 6.283;
    bhMeta[k * 3 + 2] = isLensArc ? 0.2 : 0.65 / (0.35 + Math.pow(Math.max(0.5, Math.hypot(x, z)), 0.75));
  }

  const bhGeo = d.trackGeo(new THREE.BufferGeometry());
  bhGeo.setAttribute('position', new THREE.BufferAttribute(bhPos, 3));
  bhGeo.setAttribute('color', new THREE.BufferAttribute(bhCol, 3));
  bhGeo.setAttribute('aSize', new THREE.BufferAttribute(bhSiz, 1));
  bhGeo.setAttribute('aMeta', new THREE.BufferAttribute(bhMeta, 3));

  const bhPixelMat = d.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 1.0 },
        uDpr: { value: 1.5 },
        uHot: { value: new THREE.Color(hotColor) },
        uMouse: { value: new THREE.Vector3() },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.77 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute vec3 aMeta;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSpark;
        uniform float uTime;
        uniform float uDpr;
        uniform vec3 uHot;
        uniform vec3 uMouse;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;

        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          vec3 p = position;
          float spin = aMeta.z;
          if (spin > 0.0) {
            float a = tEff * spin;
            float c = cos(a); float s = sin(a);
            p = vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
          } else {
            float dir = sign(p.y);
            float f = fract((abs(p.y) - 1.1) / 5.4 + tEff * 0.28);
            p.y = dir * (1.1 + f * 5.4);
            float c = cos(tEff * 1.1); float s = sin(tEff * 1.1);
            p.xz = vec2(p.x * c - p.z * s, p.x * s + p.z * c);
          }

          float doppler = clamp(-p.x / 3.2, -0.45, 0.72);
          vec3 outCol = mix(color, uHot + vec3(0.22), max(0.0, doppler * 0.52));
          float tw = aMeta.x * (0.85 + 0.15 * sin(tEff * 0.72 + aMeta.y)) * clamp(0.82 + doppler * 0.42, 0.38, 1.16);
          float sizeMul = 0.94 + max(0.0, doppler) * 0.36;
          float phaseVal = aMeta.y;

          ${CURSOR_INTERACTION_GLSL}

          vColor = outCol;
          vAlpha = tw;
          vSpark = sparkBoost;

          float distComp = 14.5 / pow(max(3.8, -mv.z), 0.66);
          gl_PointSize = clamp(aSize * sizeMul * uDpr * distComp, 1.35 * uDpr, 11.5 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: KINETIC_PIXEL_FRAG,
    })
  );
  const bhPixels = new THREE.Points(bhGeo, bhPixelMat);
  bhPixels.frustumCulled = false;
  group.add(bhPixels);

  let bhFilamentsMat: THREE.ShaderMaterial | null = null;
  if (filaments.length > 0 && !isQuasar) {
    const fPosArr: number[] = [];
    const fSpinArr: number[] = [];
    for (let i = 0; i < filaments.length; i++) {
      const f = filaments[i];
      if (!keptSet.has(f.from) && !keptSet.has(f.to)) continue;
      const pa = particles[f.from];
      const pb = particles[f.to];
      if (!pa || !pb) continue;
      const ax = pa.x * NODE_WORLD_SCALE * bhSpreadXZ;
      const ay = -pa.y * NODE_WORLD_SCALE * bhSpreadY;
      const az = pa.z * NODE_WORLD_SCALE * bhSpreadXZ;
      const bx = pb.x * NODE_WORLD_SCALE * bhSpreadXZ;
      const by = -pb.y * NODE_WORLD_SCALE * bhSpreadY;
      const bz = pb.z * NODE_WORLD_SCALE * bhSpreadXZ;
      if (Math.hypot(ax, ay, az) < clearRadius || Math.hypot(bx, by, bz) < clearRadius) continue;
      fPosArr.push(ax, ay, az, bx, by, bz);
      fSpinArr.push(
        isLens ? 0.22 : 0.62 / (0.35 + Math.pow(Math.max(0.5, Math.hypot(ax, az)), 0.75)),
        isLens ? 0.22 : 0.62 / (0.35 + Math.pow(Math.max(0.5, Math.hypot(bx, bz)), 0.75))
      );
    }
    const fPos = new Float32Array(fPosArr);
    const fSpin = new Float32Array(fSpinArr);
    const fGeo = d.trackGeo(new THREE.BufferGeometry());
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    fGeo.setAttribute('aSpin', new THREE.BufferAttribute(fSpin, 1));
    bhFilamentsMat = d.trackMat(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(midColor) },
          uOpacity: { value: 0.22 },
          uMouseActive: { value: 0 },
          uPointerNdc: { value: new THREE.Vector2() },
          uPointerVel: { value: new THREE.Vector2() },
          uAspect: { value: 1.77 },
          uSelectWorld: { value: new THREE.Vector3() },
          uSelectActive: { value: 0 },
          uMotion: { value: 0 },
          uReducedMotion: { value: 0 },
        },
        vertexShader: /* glsl */ `
          attribute float aSpin;
          varying float vBoost;
          uniform float uTime;
          uniform float uMouseActive;
          uniform vec2 uPointerNdc;
          uniform vec2 uPointerVel;
          uniform float uAspect;
          uniform vec3 uSelectWorld;
          uniform float uSelectActive;
          uniform float uMotion;
          uniform float uReducedMotion;
          void main() {
            float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
            float a = tEff * aSpin;
            float c = cos(a); float s = sin(a);
            vec3 p = vec3(position.x * c + position.z * s, position.y, -position.x * s + position.z * c);
            vec3 outCol = vec3(1.0);
            float phaseVal = (p.x + p.y + p.z) * 1.5;
            float tw = 1.0;
            float sizeMul = 1.0;
            float aSize = 1.4;
            ${CURSOR_INTERACTION_GLSL}
            vBoost = tw;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          varying float vBoost;
          uniform vec3 uColor;
          uniform float uOpacity;
          void main() {
            gl_FragColor = vec4(uColor * (0.95 + vBoost * 0.25), clamp(uOpacity * vBoost, 0.0, 0.75));
          }
        `,
      })
    );
    const bhFilaments = new THREE.LineSegments(fGeo, bhFilamentsMat);
    bhFilaments.frustumCulled = false;
    group.add(bhFilaments);
  }

  return {
    group,
    defaultDistance: 12.2,
    defaultPitch: isAbyss ? 0.34 : isLens ? 0.1 : 0.24,
    centerY: isAbyss ? -0.55 : 0,
    isScientific: true,
    caption: isQuasar
      ? 'Quasar relativiste — disque d’accrétion, jets polaires particulaires et pixels képlériens.'
      : isAbyss
        ? 'Puits gravitationnel hyperbolique et pixels entraînés dans la singularité.'
        : isLens
          ? 'Lentille gravitationnelle — anneaux d’Einstein multiples et pixels.'
          : 'Trou noir hybride — horizon des événements sombre, effet Doppler et anneau d’Einstein.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      const g = (0.78 + glowIntensity * 0.88) * brightness;
      const effT = time * (reducedMotion ? 0.1 : 1.0);
      diskMats.forEach((dm, i) => {
        dm.uniforms.uTime.value = effT * (i % 2 === 0 ? 1 : -0.75);
        dm.uniforms.uAlpha.value = (isAbyss ? 0.28 : 0.38) * g;
      });
      photonMat.uniforms.uIntensity.value = (0.72 + glowIntensity * 0.58) * brightness;
      bhPixelMat.uniforms.uTime.value = time;
      bhPixelMat.uniforms.uGlow.value = g * 0.88;
      bhPixelMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(bhPixelMat.uniforms, params);
      syncFilamentUniforms(bhFilamentsMat, time, (0.06 + glowIntensity * 0.08) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 9. ATOM — Particle-First Nucleon Cloud + GPU Orbital Electron Wave-Packets
// ============================================================================
function buildAtom(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const c1 = stopColor(opts.stops, 0.2);
  const c2 = stopColor(opts.stops, 0.72);
  const rand = seededRand(11);

  // Full 8,400+ pixel cloud & filaments for the selected AtomStyle (bohr / quantum / rutherford / fusion)
  const shapeGeo = generateShapeGeometry('atom', 1, opts.atomStyle, opts.dnaStyle, opts.blackHoleStyle, opts.planetStyle, opts.galaxyStyle, opts.portalStyle);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'orbital_pulse', {
    filamentOpacity: 0.3,
    brightSparkRatio: 0.18,
    sizeBoost: 1.08,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  // Single GPU Points pass combining dense nucleon cluster + orbiting electron wave-packets (zero SphereGeometry)
  const nucCount = 260;
  const elecCount = opts.atomStyle !== 'quantum' ? 96 : 0;
  const totalExtra = nucCount + elecCount;
  const ePos = new Float32Array(totalExtra * 3);
  const eCol = new Float32Array(totalExtra * 3);
  const eSiz = new Float32Array(totalExtra);
  const eData = new Float32Array(totalExtra * 4); // (r, speed, tiltX, tiltZOrPhase)

  for (let i = 0; i < nucCount; i++) {
    const u = rand() * 2 - 1;
    const th = rand() * Math.PI * 2;
    const sphi = Math.sqrt(Math.max(0, 1 - u * u));
    const rr = 0.05 + Math.pow(rand(), 0.7) * 0.38;
    ePos[i * 3] = Math.cos(th) * sphi * rr;
    ePos[i * 3 + 1] = u * rr;
    ePos[i * 3 + 2] = Math.sin(th) * sphi * rr;
    _color.copy(i % 2 === 0 ? c1 : _cWhite).lerp(c2, rand() * 0.35);
    eCol[i * 3] = _color.r;
    eCol[i * 3 + 1] = _color.g;
    eCol[i * 3 + 2] = _color.b;
    eSiz[i] = 1.6 + rand() * 1.4;
    eData[i * 4] = 0; // r == 0 signals nucleon particle
    eData[i * 4 + 1] = rand() * Math.PI * 2;
    eData[i * 4 + 2] = 0;
    eData[i * 4 + 3] = 0;
  }

  const shellRadii = [72, 136, 202, 268];
  for (let j = 0; j < elecCount; j++) {
    const idx = nucCount + j;
    const packetIdx = Math.floor(j / 12);
    const trailOffset = (j % 12) * 0.045;
    const r = (opts.atomStyle === 'fusion' ? 182 : shellRadii[packetIdx % 4]) * NODE_WORLD_SCALE;
    const tiltX = opts.atomStyle === 'rutherford' ? (packetIdx % 2 === 0 ? 0.58 : -0.58) : 0;
    const tiltZ = opts.atomStyle === 'rutherford' ? (packetIdx % 2 === 0 ? 0.22 : -0.58) : 0;
    const speed = (1.1 + (packetIdx % 4) * 0.35) * (packetIdx % 2 === 0 ? 1 : -1);
    const phase = packetIdx * 1.1 - trailOffset * Math.sign(speed);

    ePos[idx * 3] = phase;
    ePos[idx * 3 + 1] = tiltX;
    ePos[idx * 3 + 2] = tiltZ;
    _color.set('#ffffff').lerp(c1, Math.min(1, trailOffset * 1.6));
    eCol[idx * 3] = _color.r;
    eCol[idx * 3 + 1] = _color.g;
    eCol[idx * 3 + 2] = _color.b;
    eSiz[idx] = Math.max(0.8, 3.2 - (j % 12) * 0.2);
    eData[idx * 4] = r;
    eData[idx * 4 + 1] = speed;
    eData[idx * 4 + 2] = tiltX;
    eData[idx * 4 + 3] = tiltZ;
  }

  const extraGeo = d.trackGeo(new THREE.BufferGeometry());
  extraGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  extraGeo.setAttribute('color', new THREE.BufferAttribute(eCol, 3));
  extraGeo.setAttribute('aSize', new THREE.BufferAttribute(eSiz, 1));
  extraGeo.setAttribute('aData', new THREE.BufferAttribute(eData, 4));

  const extraMat = d.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 1.0 },
        uDpr: { value: 1.5 },
        uMouse: { value: new THREE.Vector3() },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.77 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        attribute float aSize;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vAlpha;
        varying float vSpark;
        uniform float uTime;
        uniform float uDpr;
        uniform vec3 uMouse;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          vec3 p = position;
          float phaseVal = aData.y;
          float tw = 0.92;
          if (aData.x > 0.01) {
            float a = position.x + tEff * aData.y;
            float lx = cos(a) * aData.x;
            float lz = sin(a) * aData.x;
            float ly = lz * sin(aData.z);
            float z1 = lz * cos(aData.z);
            p = vec3(lx * cos(aData.w) - ly * sin(aData.w), lx * sin(aData.w) + ly * cos(aData.w), z1);
            phaseVal = a;
            tw = 0.95;
          } else {
            float ang = tEff * 0.45;
            float c = cos(ang); float s = sin(ang);
            p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
            tw = 0.86 + 0.14 * sin(tEff * 0.85 + aData.y);
          }
          vec3 outCol = color;
          float sizeMul = 1.0;
          ${CURSOR_INTERACTION_GLSL}
          vColor = outCol;
          vAlpha = tw;
          vSpark = sparkBoost;
          float distComp = 14.5 / pow(max(3.8, -mv.z), 0.66);
          gl_PointSize = clamp(aSize * sizeMul * uDpr * distComp, 1.35 * uDpr, 12.0 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: KINETIC_PIXEL_FRAG,
    })
  );
  const extraPts = new THREE.Points(extraGeo, extraMat);
  extraPts.frustumCulled = false;
  group.add(extraPts);

  return {
    group,
    defaultDistance: 11.4,
    defaultPitch: 0.28,
    centerY: 0,
    isScientific: opts.atomStyle === 'quantum',
    caption:
      opts.atomStyle === 'quantum'
        ? 'Orbitales quantiques en particules 3D — nuages de probabilité et cœur lumineux.'
        : opts.atomStyle === 'fusion'
          ? 'Réacteur tokamak en particules 3D — confinement magnétique et paquets d’ondes.'
          : opts.atomStyle === 'rutherford'
            ? 'Modèle de Rutherford — orbites gyroscopiques et noyau particulaire dense.'
            : 'Modèle de Bohr — couches électroniques et paquets d’ondes en particules 3D.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      const g = (0.78 + glowIntensity * 0.84) * brightness;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = g;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.2 + glowIntensity * 0.25) * brightness, params);
      extraMat.uniforms.uTime.value = time;
      extraMat.uniforms.uGlow.value = g * 1.05;
      extraMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(extraMat.uniforms, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 10. HELIX (DNA) — All 4 Variants Rendered in Dense 8.4k Molecular Pixels
// ============================================================================
function buildHelix(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const shapeGeo = generateShapeGeometry('helix', 1, opts.atomStyle, opts.dnaStyle, opts.blackHoleStyle, opts.planetStyle, opts.galaxyStyle, opts.portalStyle);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'timeline_flow', {
    filamentOpacity: 0.32,
    brightSparkRatio: 0.16,
    sizeBoost: 1.05,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  return {
    group,
    defaultDistance: 10.8,
    defaultPitch: 0.16,
    centerY: 0,
    isScientific: true,
    caption:
      opts.dnaStyle === 'quadruplex'
        ? 'G-Quadruplex à 4 brins en pixels moléculaires 3D.'
        : opts.dnaStyle === 'chromatin'
          ? 'Chromatine & nucléosomes enroulés en pixels 3D.'
          : opts.dnaStyle === 'origami'
            ? 'Nanostructure origami ADN en faisceaux hexagonaux.'
            : 'Double hélice B-DNA en pixels 3D et ponts hydrogène.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.76 + glowIntensity * 0.82) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.22 + glowIntensity * 0.26) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 11. SPHERE — Celestial Armillary Sphere in Crisp Particles + Inner Constellation Lattice
// ============================================================================
function buildSphere(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const crystalStyle: CrystalStyle = opts.crystalStyle || 'armillary';
  const c1 = stopColor(opts.stops, 0.2);
  const c2 = stopColor(opts.stops, 0.72);
  const shapeGeo = generateShapeGeometry(
    'sphere',
    1,
    opts.atomStyle,
    opts.dnaStyle,
    opts.blackHoleStyle,
    opts.planetStyle,
    opts.galaxyStyle,
    opts.portalStyle,
    opts.torusStyle,
    crystalStyle,
    opts.waveStyle,
    opts.constellationStyle
  );
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'orbital_pulse', {
    filamentOpacity: crystalStyle === 'armillary' ? 0.3 : 0.44,
    brightSparkRatio: 0.16,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  let lattice: THREE.LineSegments | null = null;
  let latMat: THREE.LineBasicMaterial | null = null;
  if (crystalStyle === 'armillary') {
    // Inner crystalline particle & lattice core (zero IcosahedronGeometry mesh)
    const coreVerts: number[] = [];
    const coreCols: number[] = [];
    const goldenPhi = (1 + Math.sqrt(5)) / 2;
    const rawV: Array<[number, number, number]> = [
      [-1, goldenPhi, 0], [1, goldenPhi, 0], [-1, -goldenPhi, 0], [1, -goldenPhi, 0],
      [0, -1, goldenPhi], [0, 1, goldenPhi], [0, -1, -goldenPhi], [0, 1, -goldenPhi],
      [goldenPhi, 0, -1], [goldenPhi, 0, 1], [-goldenPhi, 0, -1], [-goldenPhi, 0, 1],
    ];
    const scaleC = 0.48;
    for (let i = 0; i < rawV.length; i++) {
      for (let j = i + 1; j < rawV.length; j++) {
        const dist = Math.hypot(rawV[i][0] - rawV[j][0], rawV[i][1] - rawV[j][1], rawV[i][2] - rawV[j][2]);
        if (dist < 2.1) {
          coreVerts.push(
            rawV[i][0] * scaleC, rawV[i][1] * scaleC, rawV[i][2] * scaleC,
            rawV[j][0] * scaleC, rawV[j][1] * scaleC, rawV[j][2] * scaleC
          );
          coreCols.push(c1.r, c1.g, c1.b, c2.r, c2.g, c2.b);
        }
      }
    }
    const latGeo = d.trackGeo(new THREE.BufferGeometry());
    latGeo.setAttribute('position', new THREE.Float32BufferAttribute(coreVerts, 3));
    latGeo.setAttribute('color', new THREE.Float32BufferAttribute(coreCols, 3));
    latMat = d.trackMat(
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    lattice = new THREE.LineSegments(latGeo, latMat);
    group.add(lattice);
  }

  const caption =
    crystalStyle === 'octa'
      ? 'Double octaèdre cristallin — arêtes prismatiques et poussières de facettes.'
      : crystalStyle === 'geodesic'
        ? 'Dôme géodésique particulaire — treillis icosaédrique et coque de Fibonacci.'
        : 'Sphère armillaire particulaire — méridiens et treillis cristallin orbital.';

  return {
    group,
    defaultDistance: 10.6,
    defaultPitch: 0.24,
    centerY: 0,
    isScientific: false,
    caption,
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      if (lattice && latMat) {
        const rr = reducedMotion ? 0.08 : 1.0;
        lattice.rotation.y = -time * 0.26 * rr;
        lattice.rotation.x = time * 0.18 * rr;
        latMat.opacity = Math.min(0.85, (0.36 + glowIntensity * 0.38) * brightness);
      }
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.78 + glowIntensity * 0.84) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.22 + glowIntensity * 0.28) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 12. LAYERS (STRATES) — Holographic 4-Tier Circuit Matrix in Crisp Particles
// ============================================================================
function buildLayers(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const waveStyle: WaveStyle = opts.waveStyle || 'strata';
  const shapeGeo = generateShapeGeometry(
    'layers',
    1,
    opts.atomStyle,
    opts.dnaStyle,
    opts.blackHoleStyle,
    opts.planetStyle,
    opts.galaxyStyle,
    opts.portalStyle,
    opts.torusStyle,
    opts.crystalStyle,
    waveStyle,
    opts.constellationStyle
  );
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'layers_scan', {
    filamentOpacity: waveStyle === 'strata' ? 0.32 : 0.26,
    brightSparkRatio: 0.16,
    sizeBoost: 1.06,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  const caption =
    waveStyle === 'ocean'
      ? 'Surface harmonique en particules — crêtes ondulantes et écume lumineuse.'
      : waveStyle === 'interference'
        ? 'Ondes d’interférence — anneaux constructifs issus de deux sources focales.'
        : 'Strates holographiques en particules 3D — 4 matrices de données et balayage lent.';

  return {
    group,
    defaultDistance: 11.4,
    defaultPitch: waveStyle === 'interference' ? 0.44 : waveStyle === 'ocean' ? 0.34 : 0.38,
    centerY: 0,
    isScientific: false,
    caption,
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.78 + glowIntensity * 0.84) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.22 + glowIntensity * 0.26) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 13. TESSERACT — 4D Hypercube Particle Lattice + Inner Singularity Frame
// ============================================================================
function buildTesseract(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const c1 = stopColor(opts.stops, 0.25);
  const c2 = stopColor(opts.stops, 0.78);

  const shapeGeo = generateShapeGeometry('tesseract', 1);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'orbital_pulse', {
    filamentOpacity: 0.36,
    brightSparkRatio: 0.18,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  // Inner octahedral wireframe constellation (zero solid OctahedronGeometry mesh)
  const r = 0.65;
  const octPts: Array<[number, number, number]> = [
    [r, 0, 0], [-r, 0, 0], [0, r, 0], [0, -r, 0], [0, 0, r], [0, 0, -r],
  ];
  const edgesIdx: Array<[number, number]> = [
    [0, 2], [0, 3], [0, 4], [0, 5],
    [1, 2], [1, 3], [1, 4], [1, 5],
    [2, 4], [4, 3], [3, 5], [5, 2],
  ];
  const oPos: number[] = [];
  const oCol: number[] = [];
  for (const [ia, ib] of edgesIdx) {
    oPos.push(...octPts[ia], ...octPts[ib]);
    oCol.push(c1.r, c1.g, c1.b, c2.r, c2.g, c2.b);
  }
  const innerGeo = d.trackGeo(new THREE.BufferGeometry());
  innerGeo.setAttribute('position', new THREE.Float32BufferAttribute(oPos, 3));
  innerGeo.setAttribute('color', new THREE.Float32BufferAttribute(oCol, 3));
  const innerMat = d.trackMat(
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.64,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const innerCore = new THREE.LineSegments(innerGeo, innerMat);
  group.add(innerCore);

  return {
    group,
    defaultDistance: 10.6,
    defaultPitch: 0.3,
    centerY: 0,
    isScientific: false,
    caption: 'Hypercube 4D (tesseract) en particules lumineuses et treillis interne.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5, reducedMotion } = params;
      const rr = reducedMotion ? 0.08 : 1.0;
      innerCore.rotation.set(-time * 0.42 * rr, time * 0.32 * rr, 0);
      innerMat.opacity = Math.min(0.9, (0.42 + glowIntensity * 0.4) * brightness);
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.78 + glowIntensity * 0.84) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.24 + glowIntensity * 0.28) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 14. TIMELINE — Dual Braided Temporal Pixel Ribbons & Milestone Vortex Rings
// ============================================================================
function buildTimeline(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const shapeGeo = generateShapeGeometry('timeline', 1);
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'timeline_flow', {
    filamentOpacity: 0.28,
    brightSparkRatio: 0.18,
    sizeBoost: 1.08,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  return {
    group,
    defaultDistance: 11.4,
    defaultPitch: 0.2,
    centerY: 0,
    isScientific: false,
    caption: 'Chronologie tressée en pixels 3D — double ruban temporel et anneaux jalons.',
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.76 + glowIntensity * 0.84) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.2 + glowIntensity * 0.25) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

// ============================================================================
// 15. CLUSTERS — Multi-Ring Cosmic Constellation Pixel Field
// ============================================================================
function buildClusters(opts: HeroBuildOptions): HeroModelHandle {
  const d = makeDisposer();
  const group = new THREE.Group();
  const constellationStyle: ConstellationStyle = opts.constellationStyle || 'clusters';
  const shapeGeo = generateShapeGeometry(
    'clusters',
    1,
    opts.atomStyle,
    opts.dnaStyle,
    opts.blackHoleStyle,
    opts.planetStyle,
    opts.galaxyStyle,
    opts.portalStyle,
    opts.torusStyle,
    opts.crystalStyle,
    opts.waveStyle,
    constellationStyle
  );
  const cloud = createShapePixelCloud(shapeGeo, opts, d, 'orbital_pulse', {
    filamentOpacity: constellationStyle === 'zodiac' ? 0.38 : 0.22,
    brightSparkRatio: 0.18,
    sizeBoost: 1.05,
  });
  group.add(cloud.points);
  if (cloud.filaments) group.add(cloud.filaments);

  const caption =
    constellationStyle === 'nebula'
      ? 'Nébuleuse filamentaire — rubans stellaires et amas d’étoiles lumineux.'
      : constellationStyle === 'zodiac'
        ? 'Constellations reliées — polygones célestes sur ceinture écliptique.'
        : 'Constellation orbitale en pixels 3D — grappes thématiques et anneaux d’étoiles.';

  return {
    group,
    defaultDistance: 11.2,
    defaultPitch: 0.26,
    centerY: 0,
    isScientific: false,
    caption,
    update(params) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      cloud.pointMat.uniforms.uTime.value = time;
      cloud.pointMat.uniforms.uGlow.value = (0.74 + glowIntensity * 0.82) * brightness;
      cloud.pointMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(cloud.pointMat.uniforms, params);
      syncFilamentUniforms(cloud.filamentMat, time, (0.24 + glowIntensity * 0.26) * brightness, params);
    },
    dispose: d.disposeAll,
  };
}

function addShapeEnrichmentHalo(
  opts: HeroBuildOptions,
  radiusBias: number
): {
  group: THREE.Group;
  update: (params: HeroUpdateParams) => void;
  dispose: () => void;
} {
  const hd = makeDisposer();
  const group = new THREE.Group();
  const rand = seededRand(opts.shape.length * 4099 + opts.stops.join('').length * 131 + 17);
  const mult = Math.max(0.35, Math.min(1.5, opts.particleMultiplier));
  const isStructured = opts.shape !== 'clusters' && opts.shape !== 'galaxy';
  const dustCount = isStructured
    ? Math.max(80, Math.round(160 * mult))
    : Math.max(320, Math.round(760 * mult));

  const dPos = new Float32Array(dustCount * 3);
  const dCol = new Float32Array(dustCount * 3);
  const dSize = new Float32Array(dustCount);
  const dPhase = new Float32Array(dustCount);
  const dOrbit = new Float32Array(dustCount);
  const accent = new THREE.Color(opts.accent);

  for (let i = 0; i < dustCount; i++) {
    const shell = i < dustCount * 0.55 ? 0 : 1;
    const baseR = isStructured
      ? (shell === 0 ? 3.4 + rand() * 1.5 : 4.8 + rand() * 2.2) * radiusBias
      : (shell === 0 ? 1.55 + rand() * 1.95 : 2.95 + rand() * 2.45) * radiusBias;
    const theta = rand() * Math.PI * 2;
    const u = rand() * 2 - 1;
    const flatBias = shell === 0 ? 0.86 : 0.62;
    const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
    dPos[i * 3] = Math.cos(theta) * sinPhi * baseR;
    dPos[i * 3 + 1] = u * baseR * flatBias;
    dPos[i * 3 + 2] = Math.sin(theta) * sinPhi * baseR;

    const cT = (theta / (Math.PI * 2) + rand() * 0.25) % 1;
    stopColor(opts.stops, cT, _color);
    if (rand() > 0.72) _color.lerp(accent, 0.48);
    else _color.lerp(_cWhite, 0.14 + rand() * 0.16);
    dCol[i * 3] = _color.r;
    dCol[i * 3 + 1] = _color.g;
    dCol[i * 3 + 2] = _color.b;

    dSize[i] = (0.72 + rand() * 1.48) * (shell === 0 ? 1.05 : 0.88);
    dPhase[i] = rand() * Math.PI * 2;
    dOrbit[i] = (shell === 0 ? 0.08 : 0.04) * (0.6 + rand() * 0.8);
  }

  const dustGeo = hd.trackGeo(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aColor', new THREE.BufferAttribute(dCol, 3));
  dustGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
  dustGeo.setAttribute('aPhase', new THREE.BufferAttribute(dPhase, 1));
  dustGeo.setAttribute('aOrbit', new THREE.BufferAttribute(dOrbit, 1));

  const dustMat = hd.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uGlow: { value: 1 },
        uDpr: { value: 1.5 },
        uIsStructured: { value: isStructured ? 1.0 : 0.0 },
        uMouse: { value: new THREE.Vector3() },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: 1.6 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aOrbit;
        uniform float uTime;
        uniform float uGlow;
        uniform float uDpr;
        uniform float uIsStructured;
        uniform vec3 uMouse;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          float orgAmp = mix(1.0, 0.1, uReducedMotion);
          float ang = tEff * aOrbit;
          float ca = cos(ang);
          float sa = sin(ang);
          vec3 p = vec3(
            position.x * ca - position.z * sa + sin(tEff * 0.34 + aPhase) * 0.06 * orgAmp,
            position.y + sin(tEff * 0.42 + aPhase) * 0.085 * orgAmp,
            position.x * sa + position.z * ca + cos(tEff * 0.28 + aPhase * 1.17) * 0.05 * orgAmp
          );
          float phaseVal = aPhase;
          float sizeMul = 1.0;
          float tw = 0.8 + 0.2 * sin(tEff * 0.56 + aPhase);
          vec3 outCol = aColor;
          ${CURSOR_INTERACTION_GLSL}
          vColor = outCol * uGlow * tw;
          vAlpha = (uIsStructured > 0.5 ? 0.28 : 0.62) * clamp(uGlow, 0.45, 1.35);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * sizeMul * 12.0 * uDpr / max(1.0, -mv.z), 1.0, 14.0 * uDpr);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = dot(uv, uv);
          if (d > 0.25) discard;
          float soft = pow(max(0.0, 1.0 - d * 4.0), 1.6);
          gl_FragColor = vec4(vColor * (0.45 + 0.75 * soft), soft * vAlpha);
        }
      `,
    })
  );
  group.add(new THREE.Points(dustGeo, dustMat));

  // Fine orbital trail wisps & flowing constellation ribbons
  const arcCount = isStructured ? Math.max(6, Math.round(10 * mult)) : Math.max(14, Math.round(28 * mult));
  const segPerArc = 6;
  const totalSegments = arcCount * segPerArc;
  const lPos = new Float32Array(totalSegments * 2 * 3);
  const lCol = new Float32Array(totalSegments * 2 * 3);
  const lFade = new Float32Array(totalSegments * 2);
  let lv = 0;

  for (let a = 0; a < arcCount; a++) {
    const r = (2.2 + rand() * 2.6) * radiusBias;
    const baseTheta = rand() * Math.PI * 2;
    const tiltX = (rand() - 0.5) * 1.4;
    const tiltZ = (rand() - 0.5) * 1.4;
    const span = 0.24 + rand() * 0.38;
    stopColor(opts.stops, (a / arcCount + rand() * 0.15) % 1, _color);
    _color.lerp(accent, 0.32);

    const cosX = Math.cos(tiltX);
    const sinX = Math.sin(tiltX);
    const cosZ = Math.cos(tiltZ);
    const sinZ = Math.sin(tiltZ);

    const pointAt = (t: number) => {
      const th = baseTheta + t * span;
      const x0 = Math.cos(th) * r;
      const z0 = Math.sin(th) * r;
      const y1 = -z0 * sinX;
      const z1 = z0 * cosX;
      const x2 = x0 * cosZ - y1 * sinZ;
      const y2 = x0 * sinZ + y1 * cosZ;
      return [x2, y2, z1];
    };

    for (let s = 0; s < segPerArc; s++) {
      const t0 = s / segPerArc;
      const t1 = (s + 1) / segPerArc;
      const p0 = pointAt(t0);
      const p1 = pointAt(t1);
      const fade0 = Math.sin(t0 * Math.PI);
      const fade1 = Math.sin(t1 * Math.PI);

      lPos[lv * 3] = p0[0];
      lPos[lv * 3 + 1] = p0[1];
      lPos[lv * 3 + 2] = p0[2];
      lCol[lv * 3] = _color.r;
      lCol[lv * 3 + 1] = _color.g;
      lCol[lv * 3 + 2] = _color.b;
      lFade[lv] = fade0;
      lv++;

      lPos[lv * 3] = p1[0];
      lPos[lv * 3 + 1] = p1[1];
      lPos[lv * 3 + 2] = p1[2];
      lCol[lv * 3] = _color.r;
      lCol[lv * 3 + 1] = _color.g;
      lCol[lv * 3 + 2] = _color.b;
      lFade[lv] = fade1;
      lv++;
    }
  }

  const arcGeo = hd.trackGeo(new THREE.BufferGeometry());
  arcGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
  arcGeo.setAttribute('aColor', new THREE.BufferAttribute(lCol, 3));
  arcGeo.setAttribute('aFade', new THREE.BufferAttribute(lFade, 1));

  const arcMat = hd.trackMat(
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.24 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aFade;
        uniform float uTime;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        varying vec3 vColor;
        varying float vFade;
        void main() {
          float tEff = uTime * mix(1.0, 0.1, uReducedMotion);
          float orgAmp = mix(1.0, 0.1, uReducedMotion);
          float spin = tEff * 0.055;
          float cs = cos(spin);
          float sn = sin(spin);
          vec3 p = vec3(
            position.x * cs - position.z * sn,
            position.y + sin(tEff * 0.55 + position.x * 0.8) * 0.045 * orgAmp,
            position.x * sn + position.z * cs
          );
          float sel = 0.0;
          if (uSelectActive > 0.002) {
            float d = length(p - uSelectWorld);
            sel = uSelectActive * exp(-d * d * 0.35);
          }
          float ripple = 0.85 + 0.15 * sin(tEff * 0.48 + p.x * 0.9 - aFade * 3.14);
          vColor = mix(aColor, vec3(1.0, 0.96, 0.88), sel * 0.35);
          vFade = aFade * (ripple + uMotion * 0.2 + sel * 0.35);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying vec3 vColor;
        varying float vFade;
        void main() {
          gl_FragColor = vec4(vColor, vFade * uOpacity);
        }
      `,
    })
  );
  group.add(new THREE.LineSegments(arcGeo, arcMat));

  return {
    group,
    update(params: HeroUpdateParams) {
      const { time, brightness, glowIntensity, dpr = 1.5 } = params;
      dustMat.uniforms.uTime.value = time;
      dustMat.uniforms.uGlow.value = (0.62 + glowIntensity * 0.72) * brightness;
      dustMat.uniforms.uDpr.value = dpr;
      syncCursorUniforms(dustMat.uniforms, params);

      arcMat.uniforms.uTime.value = time;
      arcMat.uniforms.uOpacity.value = Math.min(0.42, ((isStructured ? 0.08 : 0.14) + glowIntensity * 0.18) * brightness);
      syncCursorUniforms(arcMat.uniforms, params);
    },
    dispose: hd.disposeAll,
  };
}

export function buildHeroModel(opts: HeroBuildOptions): HeroModelHandle {
  let handle: HeroModelHandle;
  switch (opts.shape) {
    case 'brain':
      handle = buildBrain(opts);
      break;
    case 'heart':
      handle = buildHeart(opts);
      break;
    case 'body':
      handle = buildBody(opts);
      break;
    case 'tornado':
      handle = buildTornado(opts);
      break;
    case 'torus':
      handle = buildTorus(opts);
      break;
    case 'portal':
      handle = buildPortal(opts);
      break;
    case 'planet':
      handle = buildPlanet(opts);
      break;
    case 'galaxy':
      handle = buildGalaxy(opts);
      break;
    case 'blackhole':
      handle = buildBlackHole(opts);
      break;
    case 'atom':
      handle = buildAtom(opts);
      break;
    case 'helix':
      handle = buildHelix(opts);
      break;
    case 'sphere':
      handle = buildSphere(opts);
      break;
    case 'layers':
      handle = buildLayers(opts);
      break;
    case 'tesseract':
      handle = buildTesseract(opts);
      break;
    case 'timeline':
      handle = buildTimeline(opts);
      break;
    case 'clusters':
    default:
      handle = buildClusters(opts);
      break;
  }

  const halo =
    opts.shape !== 'blackhole'
      ? addShapeEnrichmentHalo(opts, opts.shape === 'galaxy' || opts.shape === 'clusters' ? 1.18 : 1.0)
      : null;
  if (halo) {
    handle.group.add(halo.group);
  }

  const baseUpdate = handle.update;
  const baseDispose = handle.dispose;
  handle.update = (params: HeroUpdateParams) => {
    const spacing = Number.isFinite(params.spacing) ? Math.max(0.4, Math.min(2.2, params.spacing)) : 1;
    if (Math.abs(handle.group.scale.x - spacing) > 1e-4) {
      handle.group.scale.setScalar(spacing);
    }
    baseUpdate(params);
    if (halo) halo.update(params);
  };
  handle.dispose = () => {
    if (halo) halo.dispose();
    baseDispose();
  };
  return handle;
}
