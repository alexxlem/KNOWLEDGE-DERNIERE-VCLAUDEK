import {
  GRAPH_THEMES,
  SPACE_ENVIRONMENTS,
  type GraphNodeSizeMode,
  type GraphShapeMode,
  type GraphThemeId,
  type QualityTier,
  type SpaceEnvironmentId,
} from '../graphSettings.ts';
import type { Vec3 } from '../morphShapes.ts';
import {
  UNCLASSIFIED_DOMAIN,
  type DomainConfig,
  type UniverseNode,
} from '../../types/universe.ts';

/** Canonical scale converting shape coordinates (~[-200, 200]) into Three.js world space (~[-3.5, 3.5]). */
export const NODE_WORLD_SCALE = 0.0175;

/** Strict clear radius around the black hole event horizon where no ambient or shape particles may fill the core. */
export const BLACK_HOLE_HORIZON_EXCLUSION_WORLD = 1.68;

/** Shared elastic spring-tether & camera interaction constants for 3D scene physics. */
export const SCENE_PHYSICS = {
  springK: 135,
  springDamping: 9.2,
  neighborTugFactor: 0.18,
  maxPullDistWorld: 2.6,
  pullResistScaleWorld: 2.4,
  minZoomWorld: 0.65,
  maxZoomWorld: 72.0,
  keyOrbitSpeedRad: 1.35,
  keyPanSpeedFactor: 0.72,
  keyZoomRate: 1.1,
} as const;

/** Shared slow-shimmer, zero-flash organic animation & reactivity parameters across WebGL and Canvas fallback. */
export const SCENE_PARTICLE_STYLE = {
  twinkleFreqSlow: 0.62,
  haloMinLuminance: 0.76,
  pointerReactRadiusWorld: 2.8,
  selectionReactRadiusWorld: 3.4,
  motionDriftBoost: 0.35,
  lateralDriftSpeed: 0.32,
  ribbonFlowSpeed: 0.24,
  rippleFreq: 0.78,
  reducedMotionDamping: 0.12,
} as const;

export interface AdaptiveParticleBudget {
  tierId: Exclude<QualityTier, 'auto'>;
  starCount: number;
  orbitalCloudCount: number;
  trailStreakCount: number;
  constellationArcCount: number;
  shapeKeepDensity: number;
  fallbackStarCount: number;
  fallbackOrbitalDustCount: number;
  fallbackConstellationArcCount: number;
  isBlackHole: boolean;
  horizonClearRadiusWorld: number;
}

const BASE_TIER_PARTICLES: Record<
  Exclude<QualityTier, 'auto'>,
  {
    starCount: number;
    orbitalCloudCount: number;
    trailStreakCount: number;
    constellationArcCount: number;
    shapeKeepDensity: number;
    fallbackStarCount: number;
    fallbackOrbitalDustCount: number;
    fallbackConstellationArcCount: number;
  }
> = {
  ultra: {
    starCount: 4200,
    orbitalCloudCount: 3800,
    trailStreakCount: 440,
    constellationArcCount: 240,
    shapeKeepDensity: 0.96,
    fallbackStarCount: 680,
    fallbackOrbitalDustCount: 540,
    fallbackConstellationArcCount: 68,
  },
  high: {
    starCount: 3000,
    orbitalCloudCount: 2700,
    trailStreakCount: 320,
    constellationArcCount: 170,
    shapeKeepDensity: 0.86,
    fallbackStarCount: 540,
    fallbackOrbitalDustCount: 420,
    fallbackConstellationArcCount: 50,
  },
  balanced: {
    starCount: 1900,
    orbitalCloudCount: 1650,
    trailStreakCount: 195,
    constellationArcCount: 105,
    shapeKeepDensity: 0.68,
    fallbackStarCount: 380,
    fallbackOrbitalDustCount: 270,
    fallbackConstellationArcCount: 34,
  },
  performance: {
    starCount: 1100,
    orbitalCloudCount: 920,
    trailStreakCount: 105,
    constellationArcCount: 58,
    shapeKeepDensity: 0.48,
    fallbackStarCount: 240,
    fallbackOrbitalDustCount: 160,
    fallbackConstellationArcCount: 20,
  },
};

/**
 * Computes progressive adaptive particle density budgets for both primary WebGL shaders and Canvas fallback.
 * Respects mobile constraints, frame-pacing perfScale (progressive step-down before stutter), reduced motion,
 * and ensures black holes concentrate particles on outer accretion belts without filling the central event horizon.
 */
export function resolveAdaptiveParticleBudget(
  tierId: Exclude<QualityTier, 'auto'>,
  ambientDensity: number,
  shape: GraphShapeMode,
  isMobile = false,
  perfScale = 1.0,
  reducedMotion = false
): AdaptiveParticleBudget {
  const base = BASE_TIER_PARTICLES[tierId] || BASE_TIER_PARTICLES.high;
  const clampedDensity = Math.max(0.1, Math.min(1.0, Number.isFinite(ambientDensity) ? ambientDensity : 0.68));
  const safePerf = Math.max(0.35, Math.min(1.0, Number.isFinite(perfScale) ? perfScale : 1.0));
  const densityScale = 0.45 + clampedDensity * 0.75;
  const mobileScale = isMobile ? 0.65 : 1.0;
  const motionScale = reducedMotion ? 0.82 : 1.0;
  const combined = densityScale * mobileScale * safePerf * motionScale;
  const isBlackHole = shape === 'blackhole';

  return {
    tierId,
    starCount: Math.max(360, Math.round(base.starCount * (0.7 + clampedDensity * 0.4) * (isMobile ? 0.75 : 1) * (0.55 + safePerf * 0.45))),
    orbitalCloudCount: Math.max(280, Math.round(base.orbitalCloudCount * combined)),
    trailStreakCount: Math.max(36, Math.round(base.trailStreakCount * combined)),
    constellationArcCount: Math.max(20, Math.round(base.constellationArcCount * combined)),
    shapeKeepDensity: Math.max(0.36, Math.min(0.98, base.shapeKeepDensity * (isMobile ? 0.85 : 1.0) * (0.65 + safePerf * 0.35))),
    fallbackStarCount: Math.max(140, Math.round(base.fallbackStarCount * (isMobile ? 0.7 : 1) * (0.6 + safePerf * 0.4))),
    fallbackOrbitalDustCount: Math.max(80, Math.round(base.fallbackOrbitalDustCount * combined)),
    fallbackConstellationArcCount: Math.max(10, Math.round(base.fallbackConstellationArcCount * combined)),
    isBlackHole,
    horizonClearRadiusWorld: isBlackHole ? BLACK_HOLE_HORIZON_EXCLUSION_WORLD : 0,
  };
}

export interface EnvironmentBackdropConfig {
  bg: string;
  fogColor: string;
  fogDensity: number;
  keyColor: string;
  rimColor: string;
  nebulaOpacity: number;
  gridColor: string;
}

export interface UnifiedScenePalette {
  themeId: GraphThemeId;
  environmentId: SpaceEnvironmentId;
  stops: string[];
  accent: string;
  explicitEdgeColor: string;
  computedEdgeColor: string;
  starTintA: string;
  starTintB: string;
  starTintC: string;
  dustTintA: string;
  dustTintB: string;
  dustTintC: string;
  constellationTint: string;
  cometHeadA: string;
  cometHeadB: string;
  cometTailA: string;
  cometTailB: string;
  novaPrimary: string;
  novaRing: string;
  backdrop: EnvironmentBackdropConfig;
}

export function hashDeterministic(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Converts shape-space coordinates into unified Three.js world coordinates (Y-up). */
export function toWorldPosition(raw: Vec3, scale = NODE_WORLD_SCALE): Vec3 {
  return {
    x: raw.x * scale,
    y: -raw.y * scale,
    z: raw.z * scale,
  };
}

/** Samples an interpolated #rrggbb color along hex palette stops at normalized t in [0, 1]. */
export function sampleHexPalette(stops: string[], t: number): string {
  if (!stops.length) return '#7AA2F7';
  if (stops.length === 1) return stops[0];
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (stops.length - 1);
  const idx = Math.floor(scaled);
  const frac = scaled - idx;
  const c0 = parseHexRgb(stops[idx]);
  const c1 = parseHexRgb(stops[Math.min(stops.length - 1, idx + 1)]);
  if (!c0 || !c1) return stops[idx] || '#7AA2F7';
  const r = Math.round(c0.r + (c1.r - c0.r) * frac);
  const g = Math.round(c0.g + (c1.g - c0.g) * frac);
  const b = Math.round(c0.b + (c1.b - c0.b) * frac);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : { r, g, b };
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b) ? null : { r, g, b };
  }
  return null;
}

export function mixHexColors(hexA: string, hexB: string, t: number): string {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a) return hexB;
  if (!b) return hexA;
  const f = Math.max(0, Math.min(1, t));
  const r = Math.round(a.r + (b.r - a.r) * f);
  const g = Math.round(a.g + (b.g - a.g) * f);
  const bl = Math.round(a.b + (b.b - a.b) * f);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

/**
 * Shared Fibonacci sphere domain cluster centers in shape coordinates, scaled cleanly by `spacing`.
 */
export function computeDomainClusterCenters(
  domains: DomainConfig[],
  nodes: UniverseNode[],
  domainMap: Map<string, DomainConfig>,
  spacing: number
): {
  activeDomains: DomainConfig[];
  centers: Map<string, Vec3>;
  domainIndexMap: Map<string, number>;
} {
  const candidateDomains = [...domains];
  if (!candidateDomains.some((d) => d.id === UNCLASSIFIED_DOMAIN.id)) {
    candidateDomains.push(UNCLASSIFIED_DOMAIN);
  }
  const activeSet = new Set<string>();
  for (const n of nodes) {
    activeSet.add(domainMap.get(n.id)?.id || UNCLASSIFIED_DOMAIN.id);
  }
  const activeDomains = candidateDomains.filter((d) => activeSet.has(d.id));
  const finalDomains = activeDomains.length > 0 ? activeDomains : candidateDomains.slice(0, 1);

  const centers = new Map<string, Vec3>();
  const domainIndexMap = new Map<string, number>();
  const count = Math.max(finalDomains.length, 1);
  finalDomains.forEach((d, i) => {
    domainIndexMap.set(d.id, i);
    const phi = Math.acos(1 - (2 * (i + 0.5)) / count);
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    centers.set(d.id, {
      x: Math.sin(phi) * Math.cos(theta) * 165 * spacing,
      y: Math.cos(phi) * 125 * spacing,
      z: Math.sin(phi) * Math.sin(theta) * 165 * spacing,
    });
  });

  return { activeDomains: finalDomains, centers, domainIndexMap };
}

/**
 * Shared chronological normalization in [0, 1] using actual timestamp span (fallback to index order).
 */
export function computeChronoMap(nodes: UniverseNode[]): Map<string, number> {
  const result = new Map<string, number>();
  if (nodes.length === 0) return result;
  if (nodes.length === 1) {
    result.set(nodes[0].id, 0.5);
    return result;
  }

  let minT = Infinity;
  let maxT = -Infinity;
  const parsed = new Array<number>(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    const ms = nodes[i].lastEditedTime ? Date.parse(nodes[i].lastEditedTime) : NaN;
    const valid = Number.isFinite(ms) && ms > 0 ? ms : 0;
    parsed[i] = valid;
    if (valid > 0) {
      if (valid < minT) minT = valid;
      if (valid > maxT) maxT = valid;
    }
  }

  const hasSpan = Number.isFinite(minT) && Number.isFinite(maxT) && maxT > minT;
  const span = hasSpan ? maxT - minT : 1;
  for (let i = 0; i < nodes.length; i++) {
    const ms = parsed[i];
    const frac = hasSpan && ms > 0 ? (ms - minT) / span : i / Math.max(1, nodes.length - 1);
    result.set(nodes[i].id, Math.max(0, Math.min(1, frac)));
  }
  return result;
}

/**
 * Shared node visual sizing returning both Three.js world beacon scale and Canvas fallback pixel size.
 */
export function computeUnifiedNodeScale(
  mode: GraphNodeSizeMode,
  degree: number,
  chronoFrac: number,
  kind: 'page' | 'database',
  lastEditedTime?: string | null,
  nowMs = Date.now()
): { worldScale: number; canvasSize: number } {
  const isDb = kind === 'database';
  if (mode === 'uniform') {
    return {
      worldScale: isDb ? 0.105 : 0.082,
      canvasSize: isDb ? 8.2 : 5.2,
    };
  }
  if (mode === 'recency') {
    const ms = lastEditedTime ? Date.parse(lastEditedTime) : NaN;
    const days = Number.isFinite(ms) && ms > 0 ? Math.max(0, (nowMs - ms) / 86_400_000) : 180;
    const recencyBoost = Number.isFinite(ms) && ms > 0 ? Math.max(0, 1 - days / 90) : chronoFrac;
    return {
      worldScale: (isDb ? 0.092 : 0.068) + recencyBoost * 0.064,
      canvasSize: (isDb ? 7.8 : 4.6) + recencyBoost * 5.8,
    };
  }
  // 'degree'
  const degBoost = Math.log1p(Math.max(0, degree));
  return {
    worldScale: Math.min(0.165, (isDb ? 0.094 : 0.068) + degBoost * 0.032),
    canvasSize: Math.min(16, (isDb ? 8.0 : 4.5) + Math.sqrt(Math.max(0, degree)) * 2.1),
  };
}

/**
 * Harmonizes Notion domain colors with the active cosmic theme palette.
 * Keeps native domain colors in 'classic', and blends domain identity with theme stops in cosmic themes
 * so Notion nodes, GPU particles, and edges belong to one unified scene.
 */
export function computeUnifiedNodeColor(
  domainColor: string,
  kind: 'page' | 'database',
  themeId: GraphThemeId,
  domainIndex: number,
  domainCount: number,
  customNodeColor?: string | null,
  customAccentColor?: string | null
): string {
  const baseDomain = domainColor || '#7AA2F7';
  const theme = GRAPH_THEMES[themeId] || GRAPH_THEMES.aurora;
  const effectiveAccent = customAccentColor || theme.accent;
  let resolved = baseDomain;

  if (themeId !== 'classic') {
    const t = (Math.max(0, domainIndex) + 0.5) / Math.max(1, domainCount);
    const stops = customAccentColor
      ? theme.stops.map((s, idx) => (idx === 0 || idx === theme.stops.length - 1 ? mixHexColors(s, effectiveAccent, 0.65) : s))
      : theme.stops;
    const paletteTint = sampleHexPalette(stops, t);
    // Keep 32% of the domain's signature hue so domain grouping remains recognizable inside the unified theme
    resolved = mixHexColors(paletteTint, baseDomain, 0.32);
  }

  if (customNodeColor) {
    resolved = mixHexColors(resolved, customNodeColor, 0.55);
  }

  if (kind === 'database') {
    resolved = mixHexColors(resolved, '#FBBF24', 0.42);
  }
  return resolved;
}

export function resolveEnvironmentBackdrop(
  env: SpaceEnvironmentId,
  themeId: GraphThemeId
): EnvironmentBackdropConfig {
  const theme = GRAPH_THEMES[themeId] || GRAPH_THEMES.aurora;
  const primaryStop = theme.stops[0] || theme.accent;
  const secondaryStop = theme.stops[2] || theme.stops[1] || theme.accent;

  switch (env) {
    case 'cybergrid':
      return {
        bg: '#030815',
        fogColor: '#051026',
        fogDensity: 0.011,
        keyColor: '#e0f2fe',
        rimColor: mixHexColors('#0ea5e9', theme.accent, 0.35),
        nebulaOpacity: 0.16,
        gridColor: mixHexColors('#0ea5e9', primaryStop, 0.4),
      };
    case 'solar':
      return {
        bg: '#070306',
        fogColor: '#110607',
        fogDensity: 0.012,
        keyColor: '#ffedd5',
        rimColor: mixHexColors('#f97316', theme.accent, 0.25),
        nebulaOpacity: 0.34,
        gridColor: '#fb923c',
      };
    case 'nebula':
      return {
        bg: '#04060d',
        fogColor: '#050812',
        fogDensity: 0.0105,
        keyColor: '#fff5e6',
        rimColor: mixHexColors('#818cf8', secondaryStop, 0.45),
        nebulaOpacity: 0.36,
        gridColor: primaryStop,
      };
    case 'void':
    default:
      return {
        bg: '#000000',
        fogColor: '#000000',
        fogDensity: 0.004,
        keyColor: '#f5f5f5',
        rimColor: mixHexColors('#8a8a8a', theme.accent, 0.15),
        nebulaOpacity: 0.0,
        gridColor: theme.accent,
      };
  }
}

/**
 * Resolves a single cohesive palette used across stars, comets, hero models, supernovas, and Notion links.
 * Respects custom accent, link, and node color overrides when provided.
 */
export function resolveScenePalette(
  themeId: GraphThemeId,
  environmentId: SpaceEnvironmentId,
  customColors?: {
    customAccentColor?: string | null;
    customEdgeColor?: string | null;
  }
): UnifiedScenePalette {
  const safeThemeId = themeId in GRAPH_THEMES ? themeId : 'nebula_vivid';
  const safeEnvId = environmentId in SPACE_ENVIRONMENTS ? environmentId : 'nebula';
  const theme = GRAPH_THEMES[safeThemeId];
  const accent = customColors?.customAccentColor || theme.accent;
  const stops = customColors?.customAccentColor
    ? theme.stops.map((s, idx) => (idx === 0 || idx === theme.stops.length - 1 ? mixHexColors(s, accent, 0.72) : s))
    : theme.stops;
  const s0 = stops[0] || accent;
  const s1 = stops[Math.floor(stops.length / 2)] || accent;
  const s2 = stops[stops.length - 1] || accent;
  const backdrop = resolveEnvironmentBackdrop(safeEnvId, safeThemeId);
  const explicitEdgeColor = customColors?.customEdgeColor || accent;
  const computedEdgeColor = customColors?.customEdgeColor
    ? mixHexColors(customColors.customEdgeColor, '#cbd5e1', 0.45)
    : mixHexColors(s1, '#cbd5e1', 0.42);

  return {
    themeId: safeThemeId,
    environmentId: safeEnvId,
    stops,
    accent,
    explicitEdgeColor,
    computedEdgeColor,
    starTintA: mixHexColors(s0, '#f8fafc', 0.48),
    starTintB: mixHexColors(s1, '#fef3c7', 0.42),
    starTintC: mixHexColors(s2, '#e2e8f0', 0.45),
    dustTintA: mixHexColors(s0, '#e0f2fe', 0.28),
    dustTintB: mixHexColors(s1, '#fde68a', 0.26),
    dustTintC: mixHexColors(s2, '#ddd6fe', 0.28),
    constellationTint: mixHexColors(s1, '#f8fafc', 0.56),
    cometHeadA: mixHexColors(s0, '#ffffff', 0.45),
    cometHeadB: mixHexColors(s2, '#fef08a', 0.45),
    cometTailA: s0,
    cometTailB: s1,
    novaPrimary: mixHexColors(s0, '#fff7ed', 0.52),
    novaRing: accent,
    backdrop,
  };
}

export interface CameraFlightInput {
  yawDelta: number;
  pitchDelta: number;
  zoomFactor: number;
  panRight: number;
  panUp: number;
  hasMovement: boolean;
}

/**
 * Computes frame-rate-independent camera navigation deltas from held keyboard codes.
 * Shared between WebGL OrbitControls camera and CPU fallback camera.
 */
export function computeCameraKeyStep(keys: ReadonlySet<string>, dt: number): CameraFlightInput {
  const orbitStep = SCENE_PHYSICS.keyOrbitSpeedRad * dt;
  const panStep = SCENE_PHYSICS.keyPanSpeedFactor * dt;
  let yawDelta = 0;
  let pitchDelta = 0;
  let zoomFactor = 1;
  let panRight = 0;
  let panUp = 0;

  if (keys.has('ArrowLeft')) yawDelta -= orbitStep;
  if (keys.has('ArrowRight')) yawDelta += orbitStep;
  if (keys.has('ArrowUp')) pitchDelta -= orbitStep * 0.85;
  if (keys.has('ArrowDown')) pitchDelta += orbitStep * 0.85;

  if (keys.has('KeyA') || keys.has('KeyQ')) panRight -= panStep;
  if (keys.has('KeyD')) panRight += panStep;
  if (keys.has('KeyE')) panUp += panStep;
  if (keys.has('KeyC')) panUp -= panStep;

  if (keys.has('KeyW') || keys.has('KeyZ') || keys.has('Equal') || keys.has('NumpadAdd')) {
    zoomFactor = Math.exp(-SCENE_PHYSICS.keyZoomRate * dt);
  }
  if (keys.has('KeyS') || keys.has('Minus') || keys.has('NumpadSubtract')) {
    zoomFactor = Math.exp(SCENE_PHYSICS.keyZoomRate * dt);
  }

  const hasMovement =
    yawDelta !== 0 || pitchDelta !== 0 || zoomFactor !== 1 || panRight !== 0 || panUp !== 0;

  return { yawDelta, pitchDelta, zoomFactor, panRight, panUp, hasMovement };
}

export interface CameraFocusGoal {
  target: Vec3;
  dist: number;
  instant: boolean;
}

/**
 * Computes a smooth, safely retargetable 3D camera framing goal for a selected/searched node.
 * Keeps camera distance comfortable relative to the hero default, clamping within scene zoom bounds.
 */
export function computeCameraFocusGoal(
  nodeTarget: Vec3,
  currentDist: number,
  heroDefaultDist: number,
  reducedMotion: boolean
): CameraFocusGoal {
  const safeDefault = Number.isFinite(heroDefaultDist) && heroDefaultDist > 0 ? heroDefaultDist : 10.6;
  const minComfort = Math.max(SCENE_PHYSICS.minZoomWorld + 2.2, safeDefault * 0.42);
  const maxComfort = Math.min(SCENE_PHYSICS.maxZoomWorld, safeDefault * 0.88);
  const safeCur = Number.isFinite(currentDist) && currentDist > 0 ? currentDist : safeDefault;
  const dist = Math.max(minComfort, Math.min(maxComfort, safeCur));

  return {
    target: {
      x: Number.isFinite(nodeTarget.x) ? nodeTarget.x : 0,
      y: Number.isFinite(nodeTarget.y) ? nodeTarget.y : 0,
      z: Number.isFinite(nodeTarget.z) ? nodeTarget.z : 0,
    },
    dist,
    instant: Boolean(reducedMotion),
  };
}
