import { memo, type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { DomainConfig, EdgeCategory, UniverseEdge, UniverseNode } from '../types/universe.ts';
import { UNCLASSIFIED_DOMAIN } from '../types/universe.ts';
import {
  GRAPH_THEMES,
  type GraphVisualSettings,
  type QualityTier,
} from '../lib/graphSettings.ts';
import { computeNodeTarget3D } from '../lib/morphShapes.ts';
import { buildHeroModel, type HeroModelHandle } from '../lib/three/models.ts';
import { createNebulaBackdropTexture, createSoftDiscTexture } from '../lib/three/textures.ts';
import { createHeroMorphBridge, type HeroMorphBridge } from '../lib/three/heroMorph.ts';
import { computeGlobalCorrelations } from '../lib/correlations.ts';
import {
  BLACK_HOLE_HORIZON_EXCLUSION_WORLD,
  SCENE_PHYSICS,
  computeCameraFocusGoal,
  computeCameraKeyStep,
  computeChronoMap,
  computeDomainClusterCenters,
  computeUnifiedNodeColor,
  computeUnifiedNodeScale,
  hashDeterministic,
  resolveAdaptiveParticleBudget,
  resolveScenePalette,
  toWorldPosition,
} from '../lib/three/unifiedScene.ts';
import { OrbitGraph3D } from './OrbitGraph3D.tsx';

export interface UniverseEngine3DProps {
  nodes: UniverseNode[];
  edges: UniverseEdge[];
  domains: DomainConfig[];
  domainMap: Map<string, DomainConfig>;
  visibleEdgeCategories: Record<EdgeCategory, boolean>;
  selectedNodeId: string | null;
  focusNodeSeq?: number;
  searchQuery: string;
  settings: GraphVisualSettings;
  layoutVersion: number;
  resetSignal: number;
  zoomSignal: { dir: 'in' | 'out'; seq: number };
  supernovaSignal?: number;
  cinemaSignal?: number;
  recentNodeIds?: Set<string>;
  recentSyncSeq?: number;
  growSeq?: number;
  onSelectNode: (nodeId: string | null) => void;
  onHoverNode: (
    info: {
      id: string;
      label: string;
      domainLabel: string;
      domainColor: string;
      kind: 'page' | 'database';
      degree: number;
    } | null
  ) => void;
  onMetaChange?: (meta: {
    isScientific: boolean;
    caption: string;
    activeTier: Exclude<QualityTier, 'auto'>;
  }) => void;
}

interface TierConfig {
  id: Exclude<QualityTier, 'auto'>;
  maxDpr: number;
  antialias: boolean;
  texSize: number;
  anisotropy: number;
  particleMultiplier: number;
  detailSegments: number;
  starCount: number;
  maxComets: number;
}

const TIER_CONFIGS: Record<Exclude<QualityTier, 'auto'>, TierConfig> = {
  ultra: {
    id: 'ultra',
    maxDpr: 2.0,
    antialias: true,
    texSize: 1024,
    anisotropy: 8,
    particleMultiplier: 1.0,
    detailSegments: 64,
    starCount: 4200,
    maxComets: 6,
  },
  high: {
    id: 'high',
    maxDpr: 2.0,
    antialias: true,
    texSize: 512,
    anisotropy: 4,
    particleMultiplier: 0.85,
    detailSegments: 48,
    starCount: 3000,
    maxComets: 5,
  },
  balanced: {
    id: 'balanced',
    maxDpr: 1.15,
    antialias: true,
    texSize: 512,
    anisotropy: 2,
    particleMultiplier: 0.65,
    detailSegments: 36,
    starCount: 1900,
    maxComets: 4,
  },
  performance: {
    id: 'performance',
    maxDpr: 1.0,
    antialias: false,
    texSize: 256,
    anisotropy: 1,
    particleMultiplier: 0.45,
    detailSegments: 24,
    starCount: 1100,
    maxComets: 3,
  },
};

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /swiftshader|llvmpipe|software|mesa offscreen|subzero/i.test(renderer);
  } catch {
    return false;
  }
}

function resolveQualityTier(tier: QualityTier, isSoftwareGl: boolean): TierConfig {
  if (isSoftwareGl) return TIER_CONFIGS.performance;
  if (tier !== 'auto') return TIER_CONFIGS[tier];
  if (typeof window === 'undefined') return TIER_CONFIGS.high;
  const w = window.innerWidth;
  const cores = navigator.hardwareConcurrency || 4;
  if (w < 768) return TIER_CONFIGS.balanced;
  if (w >= 1440 && cores >= 8) return TIER_CONFIGS.ultra;
  return TIER_CONFIGS.high;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface NodeAnimState {
  id: string;
  label: string;
  shortLabel: string;
  domainLabel: string;
  domainColor: string;
  kind: 'page' | 'database';
  degree: number;
  baseScale: number;
  cur: THREE.Vector3;
  target: THREE.Vector3;
  phase: number;
  color: THREE.Color;
  matchesSearch: boolean;
  chronoFrac: number;
}

interface CometState {
  group: THREE.Group;
  orbitR: number;
  speed: number;
  tiltX: number;
  tiltZ: number;
  phase: number;
}

const _tmpObj = new THREE.Object3D();
const _tmpRingObj = new THREE.Object3D();
const _tmpColor = new THREE.Color();
const _projVec = new THREE.Vector3();
const _midVec = new THREE.Vector3();
const _ctrlVec = new THREE.Vector3();
const _arcVec = new THREE.Vector3();
const _dirVec = new THREE.Vector3();
const _camOffset = new THREE.Vector3();
const _camSpherical = new THREE.Spherical();
const _panRightVec = new THREE.Vector3();
const _panUpVec = new THREE.Vector3();
const ARC_SEGMENTS = 6;

interface PreparedLabelNode {
  id: string;
  shortLabel: string;
  domainLabel: string;
  domainColor: string;
  subtitle: string;
  kind: 'page' | 'database';
}

interface PreparedClusterLabel {
  id: string;
  label: string;
  subtitle: string;
  color: string;
  count: number;
  centroid: THREE.Vector3;
}

const NodeLabelsOverlay = memo(function NodeLabelsOverlay({
  nodes,
  labelSize,
  containerRef,
  labelRefs,
}: {
  nodes: PreparedLabelNode[];
  labelSize: number;
  containerRef: RefObject<HTMLDivElement | null>;
  labelRefs: RefObject<Map<string, HTMLDivElement>>;
}) {
  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {nodes.map((n) => (
        <div
          key={n.id}
          ref={(el) => {
            if (el) labelRefs.current.set(n.id, el);
            else labelRefs.current.delete(n.id);
          }}
          style={{
            fontSize: `${Math.max(10, Math.min(12, labelSize))}px`,
            opacity: 0,
            willChange: 'transform, opacity',
          }}
          className="absolute top-0 left-0 flex max-w-[230px] flex-col items-start whitespace-nowrap transition-opacity duration-150 select-none pointer-events-none"
        >
          <div className="flex flex-col rounded-none border border-[#262626] bg-black/90 px-2 py-1">
            <div className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-none"
                style={{ backgroundColor: n.kind === 'database' ? '#fbbf24' : n.domainColor }}
              />
              <span className="truncate font-semibold leading-tight text-[#e5e5e5]">
                {n.shortLabel}
              </span>
            </div>
            <span className="mt-0.5 truncate pl-3.5 text-[9px] leading-tight text-[#666]">
              {n.kind === 'database' ? `Base · ${n.domainLabel}` : n.subtitle}
            </span>
          </div>
          <div className="ml-3 h-2 w-px bg-[#262626]" />
        </div>
      ))}
    </div>
  );
});

const ClusterLabelsOverlay = memo(function ClusterLabelsOverlay({
  clusters,
  clusterRefs,
}: {
  clusters: PreparedClusterLabel[];
  clusterRefs: RefObject<Map<string, HTMLDivElement>>;
}) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {clusters.map((c) => (
        <div
          key={c.id}
          ref={(el) => {
            if (el) clusterRefs.current.set(c.id, el);
            else clusterRefs.current.delete(c.id);
          }}
          style={{
            opacity: 0,
            willChange: 'transform, opacity',
          }}
          className="absolute top-0 left-0 flex flex-col items-start whitespace-nowrap transition-opacity duration-200 select-none pointer-events-none"
        >
          <div className="flex flex-col rounded-none border border-[#262626] bg-black/85 px-2 py-1">
            <div className="flex items-center gap-1.5">
              <span
                className="h-2 w-2 shrink-0 rounded-none"
                style={{ backgroundColor: c.color }}
              />
              <span className="text-[10px] font-semibold leading-tight tracking-wide text-[#e5e5e5]">
                {c.label}
              </span>
              <span className="ml-1 text-[9px] text-[#666]">{c.count}</span>
            </div>
            <span className="mt-0.5 pl-3.5 text-[9px] leading-tight text-[#666]">
              {c.subtitle}
            </span>
          </div>
          <div className="ml-2.5 h-3 w-px bg-[#262626]" />
        </div>
      ))}
    </div>
  );
});

export const UniverseEngine3D = memo(function UniverseEngine3D(props: UniverseEngine3DProps) {
  const {
    nodes,
    edges,
    domains,
    domainMap,
    visibleEdgeCategories,
    selectedNodeId,
    focusNodeSeq = 0,
    searchQuery,
    settings,
    layoutVersion,
    resetSignal,
    zoomSignal,
    supernovaSignal = 0,
    cinemaSignal = 0,
    recentNodeIds,
    growSeq = 0,
    onSelectNode,
    onHoverNode,
    onMetaChange,
  } = props;

  const [webglFailed, setWebglFailed] = useState(false);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelContainerRef = useRef<HTMLDivElement | null>(null);
  const labelRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const clusterRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Latest reactive props stored in refs so the rAF loop never triggers re-renders or stalls
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const selectedIdRef = useRef(selectedNodeId);
  selectedIdRef.current = selectedNodeId;
  const hoveredIdRef = useRef<string | null>(null);
  const recentIdsRef = useRef(recentNodeIds);
  recentIdsRef.current = recentNodeIds;
  const onSelectRef = useRef(onSelectNode);
  onSelectRef.current = onSelectNode;
  const onHoverRef = useRef(onHoverNode);
  onHoverRef.current = onHoverNode;
  const onMetaRef = useRef(onMetaChange);
  onMetaRef.current = onMetaChange;

  // Imperative handles shared across React effects
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const heroRef = useRef<HeroModelHandle | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const tierRef = useRef<TierConfig>(TIER_CONFIGS.high);
  const isSoftwareGlRef = useRef(false);
  const viewportSizeRef = useRef({ w: 1, h: 1 });
  const nodeStatesRef = useRef<NodeAnimState[]>([]);
  const nodeMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const dbMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const pageIndicesRef = useRef<number[]>([]);
  const dbIndicesRef = useRef<number[]>([]);
  const pageSlotByNodeRef = useRef<Int32Array>(new Int32Array(0));
  const dbSlotByNodeRef = useRef<Int32Array>(new Int32Array(0));
  const edgesDirtyRef = useRef(true);
  const nodeLayerDirtyRef = useRef(true);
  const labelStateCacheRef = useRef<Map<string, { op: string; sx: number; sy: number }>>(new Map());
  const clusterStateCacheRef = useRef<Map<string, { op: string; sx: number; sy: number }>>(new Map());
  const preparedClustersRef = useRef<PreparedClusterLabel[]>([]);
  const homeLabelRef = useRef<HTMLDivElement | null>(null);
  const homeLabelCacheRef = useRef<{ op: string; sx: number; sy: number }>({ op: '0', sx: -9999, sy: -9999 });
  const nodeRingRef = useRef<THREE.InstancedMesh | null>(null);
  const nodeHaloRef = useRef<THREE.Points | null>(null);
  const neighborMapRef = useRef<Map<string, Set<string>>>(new Map());
  const neighborsRank2CacheRef = useRef<{ focusId: string | null; set: Set<string> }>({ focusId: null, set: new Set() });
  const corrArcsRef = useRef<THREE.LineSegments | null>(null);
  const nodeIdxByIdRef = useRef<Map<string, number>>(new Map());
  const edgeLinesRef = useRef<{
    unified: THREE.LineSegments | null;
    pairs: Array<[number, number]>;
    kinds: Uint8Array; // 0 = explicit, 1 = computed
    reveals: Float32Array;
    dirs: Int8Array;
    posStale: boolean;
  }>({
    unified: null,
    pairs: [],
    kinds: new Uint8Array(0),
    reveals: new Float32Array(0),
    dirs: new Int8Array(0),
    posStale: true,
  });
  const lightsRef = useRef<{ hemi: THREE.HemisphereLight; key: THREE.DirectionalLight; rim: THREE.DirectionalLight } | null>(null);
  const nebulaMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const prefersReducedRef = useRef(
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  );
  const envVisualsRef = useRef<{
    starGeo: THREE.BufferGeometry;
    starTints: Uint8Array;
    orbitalDustGeo: THREE.BufferGeometry;
    orbitalDustTints: Uint8Array;
    arcLineGeo: THREE.BufferGeometry;
    arcLineTints: Uint8Array;
    comets: CometState[];
    ambNovaMat: THREE.MeshBasicMaterial;
    novaRingMat: THREE.MeshBasicMaterial;
    novaSphereMat: THREE.MeshBasicMaterial;
    cyberGridGroup: THREE.Group;
    cyberGridHelper: THREE.GridHelper;
    cyberRingMat: THREE.LineBasicMaterial;
  } | null>(null);
  const supernovaStateRef = useRef({ active: false, progress: 0 });
  const cinemaStateRef = useRef({ active: false, t: 0 });
  const growthStateRef = useRef({ active: false, progress: 1.0 });
  const camTargetGoalRef = useRef<{ dist: number; pitch: number; y: number; x?: number; z?: number } | null>(null);
  const focusPanTargetRef = useRef<{ target: THREE.Vector3; dist: number } | null>(null);
  const keysRef = useRef<Set<string>>(new Set());
  const prevShapeRef = useRef(settings.shape);
  const prevHeroKeyRef = useRef<string>('');
  const morphBridgeRef = useRef<HeroMorphBridge | null>(null);
  const draggedNodeIdRef = useRef<string | null>(null);
  const dragGoalRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const dragActivePullRef = useRef<THREE.Vector3>(new THREE.Vector3());
  const activeSpringNodeIdRef = useRef<string | null>(null);
  const nodesSettledRef = useRef(false);
  const nodeVelocitiesRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const syncDataLayerRef = useRef<(() => void) | null>(null);

  // Build deterministic node layout metadata whenever Notion data, theme, or visual layout changes
  const preparedNodes = useMemo(() => {
    const degreeMap = new Map<string, number>();
    for (const e of edges) {
      degreeMap.set(e.source, (degreeMap.get(e.source) || 0) + 1);
      degreeMap.set(e.target, (degreeMap.get(e.target) || 0) + 1);
    }

    const q = searchQuery.trim().toLowerCase();
    const maxLen = settings.maxLabelLength || 24;
    const { activeDomains, centers, domainIndexMap } = computeDomainClusterCenters(
      domains,
      nodes,
      domainMap,
      settings.spacing
    );
    const chronoMap = computeChronoMap(nodes);
    const nowMs = Date.now();

    return nodes.map((n, index) => {
      const dom = domainMap.get(n.id) || UNCLASSIFIED_DOMAIN;
      const degree = degreeMap.get(n.id) || 0;
      const seed = hashDeterministic(n.id) + layoutVersion * 997;
      const center = centers.get(dom.id) || { x: 0, y: 0, z: 0 };
      const layerIdx = domainIndexMap.get(dom.id) ?? 0;
      const chrono = chronoMap.get(n.id) ?? 0.5;
      const rawTarget = computeNodeTarget3D(
        settings.shape,
        index,
        nodes.length,
        seed,
        center,
        settings.spacing,
        chrono,
        layerIdx,
        activeDomains.length,
        settings.atomStyle,
        settings.dnaStyle,
        settings.blackHoleStyle,
        settings.planetStyle,
        settings.galaxyStyle,
        settings.portalStyle,
        settings.torusStyle,
        settings.crystalStyle,
        settings.waveStyle,
        settings.constellationStyle
      );
      const worldPos = toWorldPosition(rawTarget);
      const { worldScale } = computeUnifiedNodeScale(
        settings.nodeSizeMode,
        degree,
        chrono,
        n.kind,
        n.lastEditedTime,
        nowMs
      );
      const unifiedColor = computeUnifiedNodeColor(
        dom.color || '#7AA2F7',
        n.kind,
        settings.theme,
        layerIdx,
        activeDomains.length,
        settings.customNodeColor,
        settings.customAccentColor
      );
      const title = n.title || 'Sans titre';
      const shortLabel = title.length > maxLen ? `${title.slice(0, maxLen - 1)}…` : title;
      const matchesSearch = !q || title.toLowerCase().includes(q) || dom.label.toLowerCase().includes(q);
      const tagSnippet = n.tags && n.tags.length > 0 ? n.tags.slice(0, 2).join(' · ') : '';
      const rawSub = tagSnippet || n.databaseTitle || dom.label;
      const subtitle = rawSub.length > 34 ? `${rawSub.slice(0, 33)}…` : rawSub;
      return {
        id: n.id,
        label: title,
        shortLabel,
        domainLabel: dom.label,
        domainColor: unifiedColor,
        subtitle,
        kind: n.kind,
        degree,
        baseScale: worldScale,
        target: new THREE.Vector3(worldPos.x, worldPos.y, worldPos.z),
        phase: (seed % 628) / 100,
        matchesSearch,
        chronoFrac: chrono,
      };
    });
  }, [
    nodes,
    edges,
    domains,
    domainMap,
    searchQuery,
    layoutVersion,
    settings.shape,
    settings.spacing,
    settings.nodeSizeMode,
    settings.theme,
    settings.customAccentColor,
    settings.customNodeColor,
    settings.maxLabelLength,
    settings.atomStyle,
    settings.dnaStyle,
    settings.blackHoleStyle,
    settings.planetStyle,
    settings.galaxyStyle,
    settings.portalStyle,
    settings.torusStyle,
    settings.crystalStyle,
    settings.waveStyle,
    settings.constellationStyle,
  ]);

  const preparedClusters = useMemo<PreparedClusterLabel[]>(() => {
    const groups = new Map<
      string,
      { label: string; color: string; subtitle: string; sum: THREE.Vector3; count: number }
    >();
    const domainById = new Map(domains.map((d) => [d.id, d]));
    for (let i = 0; i < preparedNodes.length; i++) {
      const pn = preparedNodes[i];
      const dom = domainMap.get(pn.id) || UNCLASSIFIED_DOMAIN;
      const g = groups.get(dom.id);
      if (g) {
        g.sum.add(pn.target);
        g.count += 1;
      } else {
        const meta = domainById.get(dom.id);
        const sub =
          meta?.keywords && meta.keywords.length > 0
            ? meta.keywords.slice(0, 3).join(', ')
            : 'domaine notion';
        groups.set(dom.id, {
          label: dom.label,
          color: pn.domainColor,
          subtitle: sub,
          sum: pn.target.clone(),
          count: 1,
        });
      }
    }
    const list: PreparedClusterLabel[] = [];
    for (const [id, g] of groups.entries()) {
      list.push({
        id,
        label: g.label,
        subtitle: g.subtitle,
        color: g.color,
        count: g.count,
        centroid: g.sum.multiplyScalar(1 / Math.max(1, g.count)),
      });
    }
    list.sort((a, b) => b.count - a.count);
    return list.slice(0, 8);
  }, [preparedNodes, domains, domainMap]);

  preparedClustersRef.current = preparedClusters;

  // Synchronize node animation states without recreating meshes unnecessarily
  useEffect(() => {
    const syncDataLayer = () => {
      nodesSettledRef.current = false;
      const prevMap = new Map<string, THREE.Vector3>();
      for (const s of nodeStatesRef.current) prevMap.set(s.id, s.cur.clone());

      const nextStates: NodeAnimState[] = preparedNodes.map((pn) => {
        const prevCur = prevMap.get(pn.id);
        return {
          id: pn.id,
          label: pn.label,
          shortLabel: pn.shortLabel,
          domainLabel: pn.domainLabel,
          domainColor: pn.domainColor,
          kind: pn.kind,
          degree: pn.degree,
          baseScale: pn.baseScale,
          cur: prevCur || pn.target.clone(),
          target: pn.target.clone(),
          phase: pn.phase,
          color: new THREE.Color(pn.domainColor),
          matchesSearch: pn.matchesSearch,
          chronoFrac: pn.chronoFrac,
        };
      });
      nodeStatesRef.current = nextStates;

      const scene = sceneRef.current;
      if (!scene) return;
      labelStateCacheRef.current.clear();

    // Rebuild layered page crystal + database diamond crystal + orbital ring + starflare halo meshes if counts changed
    const disposeNodeLayer = () => {
      if (nodeMeshRef.current) {
        scene.remove(nodeMeshRef.current);
        nodeMeshRef.current.geometry.dispose();
        (nodeMeshRef.current.material as THREE.Material).dispose();
        nodeMeshRef.current = null;
      }
      if (dbMeshRef.current) {
        scene.remove(dbMeshRef.current);
        dbMeshRef.current.geometry.dispose();
        (dbMeshRef.current.material as THREE.Material).dispose();
        dbMeshRef.current = null;
      }
      if (nodeRingRef.current) {
        scene.remove(nodeRingRef.current);
        nodeRingRef.current.geometry.dispose();
        (nodeRingRef.current.material as THREE.Material).dispose();
        nodeRingRef.current = null;
      }
      if (nodeHaloRef.current) {
        scene.remove(nodeHaloRef.current);
        nodeHaloRef.current.geometry.dispose();
        (nodeHaloRef.current.material as THREE.Material).dispose();
        nodeHaloRef.current = null;
      }
    };

    const pageIndices: number[] = [];
    const dbIndices: number[] = [];
    const pageSlotArr = new Int32Array(nextStates.length).fill(-1);
    const dbSlotArr = new Int32Array(nextStates.length).fill(-1);
    for (let i = 0; i < nextStates.length; i++) {
      if (nextStates[i].kind === 'database') {
        dbSlotArr[i] = dbIndices.length;
        dbIndices.push(i);
      } else {
        pageSlotArr[i] = pageIndices.length;
        pageIndices.push(i);
      }
    }
    pageIndicesRef.current = pageIndices;
    dbIndicesRef.current = dbIndices;
    pageSlotByNodeRef.current = pageSlotArr;
    dbSlotByNodeRef.current = dbSlotArr;
    edgesDirtyRef.current = true;
    nodeLayerDirtyRef.current = true;

    const needsRebuild =
      (nodeMeshRef.current ? nodeMeshRef.current.count : 0) !== pageIndices.length ||
      (dbMeshRef.current ? dbMeshRef.current.count : 0) !== dbIndices.length ||
      (nodeRingRef.current ? nodeRingRef.current.count : 0) !== nextStates.length;

    if (needsRebuild) {
      disposeNodeLayer();
    }

    if (nextStates.length > 0 && needsRebuild) {
      // 1A. Smooth glowing cosmic star-orb core for Notion Pages (80-tri icosahedron, 4.8x lighter than sphere)
      if (pageIndices.length > 0) {
        const coreGeo = new THREE.IcosahedronGeometry(0.68, 1);
        const coreMat = new THREE.MeshBasicMaterial({
          color: '#ffffff',
          toneMapped: false,
        });
        const coreMesh = new THREE.InstancedMesh(coreGeo, coreMat, pageIndices.length);
        coreMesh.frustumCulled = false;
        scene.add(coreMesh);
        nodeMeshRef.current = coreMesh;
      }

      // 1B. Brighter Nexus Star-Orb Core for Notion Databases
      if (dbIndices.length > 0) {
        const dbGeo = new THREE.IcosahedronGeometry(0.96, 1);
        const dbMat = new THREE.MeshBasicMaterial({
          color: '#ffffff',
          toneMapped: false,
        });
        const dbMesh = new THREE.InstancedMesh(dbGeo, dbMat, dbIndices.length);
        dbMesh.frustumCulled = false;
        scene.add(dbMesh);
        dbMeshRef.current = dbMesh;
      }

      // 2. Hairline Holographic Reticle Ring around Databases, Focused & Neighbor nodes
      const ringGeo = new THREE.TorusGeometry(1.88, 0.028, 6, 48);
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, nextStates.length);
      ringMesh.frustumCulled = false;
      scene.add(ringMesh);
      nodeRingRef.current = ringMesh;

      // 3. Cosmic Star-Orb Corona + 4-Point Diffraction Glint + Database Target Ring (GPU Shader)
      const haloGeo = new THREE.BufferGeometry();
      haloGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nextStates.length * 3), 3));
      haloGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nextStates.length * 3), 3));
      haloGeo.setAttribute('aScale', new THREE.BufferAttribute(new Float32Array(nextStates.length), 1));
      haloGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(nextStates.length), 1));
      haloGeo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(nextStates.length), 1));
      haloGeo.setAttribute('aDim', new THREE.BufferAttribute(new Float32Array(nextStates.length).fill(1), 1));
      const haloMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uGlow: { value: 1.0 },
          uDpr: { value: rendererRef.current?.getPixelRatio() ?? 1.5 },
        },
        vertexShader: /* glsl */ `
          attribute float aScale;
          attribute float aPhase;
          attribute float aKind;
          attribute float aDim;
          attribute vec3 color;
          varying vec3 vColor;
          varying float vPulse;
          varying float vKind;
          varying float vDim;
          uniform float uTime;
          uniform float uDpr;
          void main() {
            vColor = color;
            vKind = aKind;
            vDim = aDim;
            vPulse = 0.85 + 0.15 * sin(uTime * 2.0 + aPhase);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp(aScale * uDpr * 340.0 / max(2.0, -mv.z), 12.0 * uDpr, 118.0 * uDpr);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          varying float vPulse;
          varying float vKind;
          varying float vDim;
          uniform float uGlow;
          void main() {
            vec2 uv = gl_PointCoord - 0.5;
            float r2 = dot(uv, uv);
            if (r2 > 0.25) discard;
            float r = sqrt(r2);
            float inv = max(0.0, 1.0 - r * 2.0);
            float soft = inv * inv * sqrt(inv) * 0.58;
            float core = exp(-r2 * 44.0) * 0.96;
            vec2 auv = abs(uv);
            float rayH = exp(-auv.y * 30.0) * exp(-auv.x * 5.0) * (0.35 + vKind * 0.35);
            float rayV = exp(-auv.x * 30.0) * exp(-auv.y * 5.0) * (0.35 + vKind * 0.35);
            // Distinct crisp glowing nexus halo ring for Databases & focused nodes
            float dbRing = vKind > 0.5 ? exp(-pow((r - 0.31) * 28.0, 2.0)) * 0.55 : 0.0;
            float alpha = clamp((soft + core + rayH + rayV + dbRing) * vPulse * uGlow * vDim, 0.0, 1.0);
            vec3 col = mix(vColor, vec3(1.0), clamp(core * 0.78 + dbRing * 0.35, 0.0, 1.0)) * (1.16 + core * 0.65);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });
      const haloPts = new THREE.Points(haloGeo, haloMat);
      haloPts.frustumCulled = false;
      scene.add(haloPts);
      nodeHaloRef.current = haloPts;
    }

    if (nodeRingRef.current && nodeHaloRef.current && nextStates.length > 0) {
      const hCol = nodeHaloRef.current.geometry.attributes.color as THREE.BufferAttribute;
      const hPh = nodeHaloRef.current.geometry.attributes.aPhase as THREE.BufferAttribute;
      const hKind = nodeHaloRef.current.geometry.attributes.aKind as THREE.BufferAttribute;
      const goldAccent = new THREE.Color('#fbbf24');
      const whiteTint = new THREE.Color('#ffffff');

      for (let i = 0; i < pageIndices.length; i++) {
        const st = nextStates[pageIndices[i]];
        _tmpColor.copy(st.color);
        if (!st.matchesSearch) _tmpColor.multiplyScalar(0.18);
        else _tmpColor.lerp(whiteTint, 0.42);
        nodeMeshRef.current?.setColorAt(i, _tmpColor);
      }
      if (nodeMeshRef.current?.instanceColor) nodeMeshRef.current.instanceColor.needsUpdate = true;

      for (let i = 0; i < dbIndices.length; i++) {
        const st = nextStates[dbIndices[i]];
        _tmpColor.copy(st.color).lerp(goldAccent, 0.58);
        if (!st.matchesSearch) _tmpColor.multiplyScalar(0.22);
        else _tmpColor.lerp(whiteTint, 0.34);
        dbMeshRef.current?.setColorAt(i, _tmpColor);
      }
      if (dbMeshRef.current?.instanceColor) dbMeshRef.current.instanceColor.needsUpdate = true;

      for (let i = 0; i < nextStates.length; i++) {
        const st = nextStates[i];
        _tmpColor.copy(st.color);
        if (st.kind === 'database') _tmpColor.lerp(goldAccent, 0.65);
        if (!st.matchesSearch) _tmpColor.multiplyScalar(0.18);
        else _tmpColor.lerp(whiteTint, st.kind === 'database' ? 0.28 : 0.2);
        nodeRingRef.current.setColorAt(i, st.matchesSearch ? (st.kind === 'database' ? goldAccent : st.color) : _tmpColor);
        hCol.setXYZ(i, _tmpColor.r, _tmpColor.g, _tmpColor.b);
        hPh.setX(i, st.phase);
        hKind.setX(i, st.kind === 'database' ? 1 : 0);
      }
      if (nodeRingRef.current.instanceColor) nodeRingRef.current.instanceColor.needsUpdate = true;
      hCol.needsUpdate = true;
      hPh.needsUpdate = true;
      hKind.needsUpdate = true;
    }

    // Build neighbor lookup map & curved Bezier edge LineSegments (hidden by default; reveal-animated on node hover!)
    const idxMap = new Map<string, number>();
    nextStates.forEach((s, i) => idxMap.set(s.id, i));
    nodeIdxByIdRef.current = idxMap;
    const nMap = new Map<string, Set<string>>();
    const explicitPairs: Array<[number, number]> = [];
    const computedPairs: Array<[number, number]> = [];
    for (const e of edges) {
      if (!visibleEdgeCategories[e.category]) continue;
      const a = idxMap.get(e.source);
      const b = idxMap.get(e.target);
      if (a === undefined || b === undefined) continue;
      if (!nMap.has(e.source)) nMap.set(e.source, new Set());
      if (!nMap.has(e.target)) nMap.set(e.target, new Set());
      nMap.get(e.source)!.add(e.target);
      nMap.get(e.target)!.add(e.source);
      if (e.category === 'explicit') explicitPairs.push([a, b]);
      else computedPairs.push([a, b]);
    }
    neighborMapRef.current = nMap;

    const rebuildUnifiedEdges = (
      old: THREE.LineSegments | null,
      explicitList: Array<[number, number]>,
      computedList: Array<[number, number]>,
      explicitHex: string,
      computedHex: string
    ) => {
      if (old) {
        scene.remove(old);
        old.geometry.dispose();
        (old.material as THREE.Material).dispose();
      }
      const totalPairs = explicitList.length + computedList.length;
      if (totalPairs === 0) {
        edgeLinesRef.current.pairs = [];
        edgeLinesRef.current.kinds = new Uint8Array(0);
        edgeLinesRef.current.reveals = new Float32Array(0);
        edgeLinesRef.current.dirs = new Int8Array(0);
        edgeLinesRef.current.posStale = true;
        return null;
      }

      const allPairs: Array<[number, number]> = new Array(totalPairs);
      const kinds = new Uint8Array(totalPairs);
      for (let i = 0; i < explicitList.length; i++) {
        allPairs[i] = explicitList[i];
        kinds[i] = 0;
      }
      for (let i = 0; i < computedList.length; i++) {
        allPairs[explicitList.length + i] = computedList[i];
        kinds[explicitList.length + i] = 1;
      }

      const segs = ARC_SEGMENTS;
      const vertCount = totalPairs * segs * 2;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertCount * 3), 3));
      const cArr = new Float32Array(vertCount * 3);
      const tArr = new Float32Array(vertCount);
      const sArr = new Float32Array(vertCount);
      const spArr = new Float32Array(vertCount);
      const kArr = new Float32Array(vertCount);
      const rArr = new Float32Array(vertCount * 2); // (revealProgress 0..1, dir +1/-1)
      const cExp = new THREE.Color(explicitHex);
      const cCmp = new THREE.Color(computedHex);

      for (let i = 0; i < totalPairs; i++) {
        const isComp = kinds[i] === 1;
        const col = isComp ? cCmp : cExp;
        const spd = isComp ? 0.52 : 0.72;
        const kf = isComp ? 1.0 : 0.0;
        const seed = (i % 13) * 0.65;
        for (let k = 0; k < segs; k++) {
          const base = (i * segs + k) * 2;
          tArr[base] = k / segs;
          tArr[base + 1] = (k + 1) / segs;
          sArr[base] = seed;
          sArr[base + 1] = seed;
          spArr[base] = spd;
          spArr[base + 1] = spd;
          kArr[base] = kf;
          kArr[base + 1] = kf;
          cArr[base * 3] = col.r;
          cArr[base * 3 + 1] = col.g;
          cArr[base * 3 + 2] = col.b;
          cArr[(base + 1) * 3] = col.r;
          cArr[(base + 1) * 3 + 1] = col.g;
          cArr[(base + 1) * 3 + 2] = col.b;
        }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
      geo.setAttribute('aT', new THREE.BufferAttribute(tArr, 1));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(sArr, 1));
      geo.setAttribute('aSpeed', new THREE.BufferAttribute(spArr, 1));
      geo.setAttribute('aKind', new THREE.BufferAttribute(kArr, 1));
      geo.setAttribute('aReveal', new THREE.BufferAttribute(rArr, 2));

      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacityExp: { value: Math.max(0.35, settings.explicitEdgeOpacity) * 0.98 * settings.brightness },
          uOpacityCmp: { value: Math.max(0.28, settings.computedEdgeOpacity) * 0.74 * settings.brightness },
          uRestExp: { value: 0.36 },
          uRestCmp: { value: 0.24 },
          uSupernovaProg: { value: -1.0 },
        },
        vertexShader: /* glsl */ `
          attribute vec3 color;
          attribute float aT;
          attribute float aSeed;
          attribute float aSpeed;
          attribute float aKind;
          attribute vec2 aReveal;
          varying vec3 vColor;
          varying float vT;
          varying float vSeed;
          varying float vSpeed;
          varying float vKind;
          varying vec2 vReveal;
          varying float vWorldDist;
          void main() {
            vColor = color;
            vT = aT;
            vSeed = aSeed;
            vSpeed = aSpeed;
            vKind = aKind;
            vReveal = aReveal;
            vWorldDist = length(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          varying float vT;
          varying float vSeed;
          varying float vSpeed;
          varying float vKind;
          varying vec2 vReveal;
          varying float vWorldDist;
          uniform float uTime;
          uniform float uOpacityExp;
          uniform float uOpacityCmp;
          uniform float uRestExp;
          uniform float uRestCmp;
          uniform float uSupernovaProg;
          void main() {
            float prog = vReveal.x;
            float uPos = vReveal.y >= 0.0 ? vT : (1.0 - vT);
            float endFade = smoothstep(0.0, 0.06, vT) * smoothstep(1.0, 0.94, vT);
            float uOpacity = mix(uOpacityExp, uOpacityCmp, vKind);
            float uRestOpacity = mix(uRestExp, uRestCmp, vKind);

            // Radial Supernova cascade flash sweeping outward along every filament
            float snWave = 0.0;
            if (uSupernovaProg >= 0.0 && uSupernovaProg <= 1.0) {
              float waveR = uSupernovaProg * 14.0;
              snWave = exp(-pow((vWorldDist - waveR) * 0.9, 2.0)) * (1.0 - uSupernovaProg * 0.65);
            }

            // Always-on delicate thin filament with continuously traveling luminous pulse
            float restPulse = pow(max(0.0, sin((uPos - uTime * (vSpeed * 0.58) + vSeed) * 6.28318)), 7.0);
            float restAlpha = (0.26 + restPulse * 0.92 + snWave * 1.45) * endFade * max(uRestOpacity, snWave * 0.9);
            vec3 restCol = mix(vColor, vec3(1.0, 0.98, 0.94), clamp(restPulse * 0.72 + snWave * 0.85, 0.0, 1.0)) * (0.98 + restPulse * 1.2 + snWave * 1.5);

            if (prog <= 0.002) {
              if (restAlpha <= 0.003) discard;
              gl_FragColor = vec4(restCol, clamp(restAlpha, 0.0, 1.0));
              return;
            }

            float headMask = smoothstep(prog + 0.035, prog - 0.14, uPos);
            float tipSpark = exp(-pow((uPos - prog) * 15.0, 2.0)) * smoothstep(0.99, 0.72, prog) * 1.45;
            float pulse = pow(max(0.0, sin((uPos - uTime * vSpeed + vSeed) * 6.28318)), 5.0);
            vec3 activeCol = mix(vColor, vec3(1.0), clamp(pulse * 0.65 + tipSpark * 0.85 + snWave * 0.85, 0.0, 1.0));
            float activeAlpha = (0.5 + pulse * 0.82 + tipSpark + snWave * 1.35) * headMask * endFade * uOpacity * smoothstep(0.0, 0.25, prog);

            float outAlpha = max(restAlpha, activeAlpha);
            vec3 outCol = activeAlpha >= restAlpha ? activeCol * (1.24 + pulse * 0.88 + tipSpark * 0.95 + snWave * 1.3) : restCol;
            gl_FragColor = vec4(outCol, clamp(outAlpha, 0.0, 1.0));
          }
        `,
      });
      const lines = new THREE.LineSegments(geo, mat);
      lines.frustumCulled = false;
      lines.visible = true;
      scene.add(lines);
      edgeLinesRef.current.pairs = allPairs;
      edgeLinesRef.current.kinds = kinds;
      edgeLinesRef.current.reveals = new Float32Array(totalPairs);
      edgeLinesRef.current.dirs = new Int8Array(totalPairs).fill(1);
      edgeLinesRef.current.posStale = true;
      return lines;
    };

    const scenePalette = resolveScenePalette(settings.theme, settings.environment, {
      customAccentColor: settings.customAccentColor,
      customEdgeColor: settings.customEdgeColor,
    });
    edgeLinesRef.current.unified = rebuildUnifiedEdges(
      edgeLinesRef.current.unified,
      explicitPairs,
      computedPairs,
      scenePalette.explicitEdgeColor,
      scenePalette.computedEdgeColor
    );

    // Single-draw-call Global Correlation Bézier arcs linking real Notion domain cluster centroids
    if (corrArcsRef.current) {
      scene.remove(corrArcsRef.current);
      corrArcsRef.current.geometry.dispose();
      (corrArcsRef.current.material as THREE.Material).dispose();
      corrArcsRef.current = null;
    }
    const corrSummary = computeGlobalCorrelations(nodes, edges, domainMap);
    const centroidByDomain = new Map(preparedClusters.map((c) => [c.id, c.centroid]));
    const activeBridges = corrSummary.bridges.filter(
      (b) => centroidByDomain.has(b.fromId) && centroidByDomain.has(b.toId)
    );
    if (activeBridges.length > 0) {
      const CORR_SEGS = 24;
      const vertCount = activeBridges.length * CORR_SEGS * 2;
      const cPos = new Float32Array(vertCount * 3);
      const cCol = new Float32Array(vertCount * 3);
      const cT = new Float32Array(vertCount);
      const cStr = new Float32Array(vertCount);
      const cSeed = new Float32Array(vertCount);
      const colA = new THREE.Color();
      const colB = new THREE.Color();
      const pA = new THREE.Vector3();
      const pB = new THREE.Vector3();
      const mid = new THREE.Vector3();
      const ctrl = new THREE.Vector3();

      for (let i = 0; i < activeBridges.length; i++) {
        const b = activeBridges[i];
        pA.copy(centroidByDomain.get(b.fromId)!);
        pB.copy(centroidByDomain.get(b.toId)!);
        mid.addVectors(pA, pB).multiplyScalar(0.5);
        const dist = pA.distanceTo(pB);
        ctrl.copy(mid);
        const lift = Math.max(0.85, Math.min(2.6, dist * 0.42));
        if (ctrl.lengthSq() > 0.01) ctrl.addScaledVector(ctrl.clone().normalize(), lift);
        else ctrl.y += lift;
        colA.set(b.fromColor);
        colB.set(b.toColor);
        const seed = i * 1.17;

        for (let k = 0; k < CORR_SEGS; k++) {
          const t0 = k / CORR_SEGS;
          const t1 = (k + 1) / CORR_SEGS;
          const omt0 = 1 - t0;
          const omt1 = 1 - t1;
          const base = (i * CORR_SEGS + k) * 2;

          cPos[base * 3] = omt0 * omt0 * pA.x + 2 * omt0 * t0 * ctrl.x + t0 * t0 * pB.x;
          cPos[base * 3 + 1] = omt0 * omt0 * pA.y + 2 * omt0 * t0 * ctrl.y + t0 * t0 * pB.y;
          cPos[base * 3 + 2] = omt0 * omt0 * pA.z + 2 * omt0 * t0 * ctrl.z + t0 * t0 * pB.z;

          cPos[(base + 1) * 3] = omt1 * omt1 * pA.x + 2 * omt1 * t1 * ctrl.x + t1 * t1 * pB.x;
          cPos[(base + 1) * 3 + 1] = omt1 * omt1 * pA.y + 2 * omt1 * t1 * ctrl.y + t1 * t1 * pB.y;
          cPos[(base + 1) * 3 + 2] = omt1 * omt1 * pA.z + 2 * omt1 * t1 * ctrl.z + t1 * t1 * pB.z;

          _tmpColor.copy(colA).lerp(colB, t0);
          cCol[base * 3] = _tmpColor.r;
          cCol[base * 3 + 1] = _tmpColor.g;
          cCol[base * 3 + 2] = _tmpColor.b;
          _tmpColor.copy(colA).lerp(colB, t1);
          cCol[(base + 1) * 3] = _tmpColor.r;
          cCol[(base + 1) * 3 + 1] = _tmpColor.g;
          cCol[(base + 1) * 3 + 2] = _tmpColor.b;

          cT[base] = t0;
          cT[base + 1] = t1;
          cStr[base] = b.strength;
          cStr[base + 1] = b.strength;
          cSeed[base] = seed;
          cSeed[base + 1] = seed;
        }
      }

      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3));
      cGeo.setAttribute('color', new THREE.BufferAttribute(cCol, 3));
      cGeo.setAttribute('aT', new THREE.BufferAttribute(cT, 1));
      cGeo.setAttribute('aStrength', new THREE.BufferAttribute(cStr, 1));
      cGeo.setAttribute('aSeed', new THREE.BufferAttribute(cSeed, 1));
      const cMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uOpacity: { value: 0.72 },
        },
        vertexShader: /* glsl */ `
          attribute vec3 color;
          attribute float aT;
          attribute float aStrength;
          attribute float aSeed;
          varying vec3 vColor;
          varying float vT;
          varying float vStrength;
          varying float vSeed;
          void main() {
            vColor = color;
            vT = aT;
            vStrength = aStrength;
            vSeed = aSeed;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          varying vec3 vColor;
          varying float vT;
          varying float vStrength;
          varying float vSeed;
          uniform float uTime;
          uniform float uOpacity;
          void main() {
            float endFade = smoothstep(0.0, 0.08, vT) * smoothstep(1.0, 0.92, vT);
            float flowA = pow(max(0.0, sin((vT - uTime * 0.42 + vSeed) * 6.28318)), 8.0);
            float flowB = pow(max(0.0, sin((1.0 - vT - uTime * 0.28 + vSeed * 0.7) * 6.28318)), 10.0);
            float pulse = max(flowA, flowB * 0.7);
            float base = 0.2 + vStrength * 0.36;
            float a = (base + pulse * (0.68 + vStrength * 0.35)) * endFade * uOpacity;
            vec3 col = mix(vColor, vec3(1.0, 0.99, 0.96), pulse * 0.72) * (1.1 + vStrength * 0.4 + pulse * 1.15);
            gl_FragColor = vec4(col, clamp(a, 0.0, 1.0));
          }
        `,
      });
      const corrMesh = new THREE.LineSegments(cGeo, cMat);
      corrMesh.frustumCulled = false;
      corrMesh.visible = settings.showCorrelations;
      scene.add(corrMesh);
      corrArcsRef.current = corrMesh;
    }
    };

    syncDataLayerRef.current = syncDataLayer;
    syncDataLayer();
  }, [
    preparedNodes,
    preparedClusters,
    nodes,
    edges,
    domainMap,
    visibleEdgeCategories,
    settings.theme,
    settings.environment,
    settings.customAccentColor,
    settings.customNodeColor,
    settings.customEdgeColor,
    settings.brightness,
    settings.explicitEdgeOpacity,
    settings.computedEdgeOpacity,
    settings.showCorrelations,
    settings.qualityTier,
  ]);

  // Main WebGL engine lifecycle
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    try {
      const probe = document.createElement('canvas');
      const glProbe = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!glProbe) {
        setWebglFailed(true);
        return;
      }
      const isSw = detectSoftwareGl(glProbe);
      isSoftwareGlRef.current = isSw;
      const tier = resolveQualityTier(settingsRef.current.qualityTier, isSw);
      tierRef.current = tier;

      renderer = new THREE.WebGLRenderer({
        antialias: isSw ? false : tier.antialias,
        alpha: false,
        stencil: false,
        powerPreference: isSw ? 'default' : 'high-performance',
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.18;
      const dpr = isSw ? 1 : Math.min(window.devicePixelRatio || 1, tier.maxDpr);
      renderer.setPixelRatio(dpr);
      renderer.setSize(mount.clientWidth || 1, mount.clientHeight || 1);
      mount.innerHTML = '';
      mount.appendChild(renderer.domElement);
      rendererRef.current = renderer;
    } catch {
      setWebglFailed(true);
      return;
    }

    const canvas = renderer.domElement;
    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost, false);

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const paletteInit = resolveScenePalette(settingsRef.current.theme, settingsRef.current.environment);
    const envInit = paletteInit.backdrop;
    scene.background = new THREE.Color(envInit.bg);
    scene.fog = new THREE.FogExp2(envInit.fogColor, envInit.fogDensity);

    // PMREM RoomEnvironment only on high/ultra tiers so mobile/balanced starts fast & lean
    let pmrem: THREE.PMREMGenerator | null = null;
    let envRT: THREE.WebGLRenderTarget | null = null;
    if (tierRef.current.id === 'ultra' || tierRef.current.id === 'high') {
      pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      roomEnv.dispose();
    }

    const width = Math.max(1, mount.clientWidth);
    const height = Math.max(1, mount.clientHeight);
    viewportSizeRef.current = { w: width, h: height };
    const camera = new THREE.PerspectiveCamera(42 * settingsRef.current.fov, width / height, 0.1, 360);
    camera.position.set(0, 2.4, 10.6);
    cameraRef.current = camera;

    // Free, ultra-fluid OrbitControls (zoomToCursor + deep dive + zero camera fight)
    const controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.055;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.zoomToCursor = true;
    controls.minDistance = SCENE_PHYSICS.minZoomWorld;
    controls.maxDistance = SCENE_PHYSICS.maxZoomWorld;
    controls.rotateSpeed = 1.0;
    controls.zoomSpeed = 1.25;
    controls.panSpeed = 0.95;
    const onControlsStart = () => {
      camTargetGoalRef.current = null;
      focusPanTargetRef.current = null;
      cinemaStateRef.current.active = false;
    };
    controls.addEventListener('start', onControlsStart);
    controlsRef.current = controls;

    // 3-point balanced warm/cool studio lighting
    const hemi = new THREE.HemisphereLight('#c8dff8', '#14192b', 0.68);
    const keyLight = new THREE.DirectionalLight(envInit.keyColor, 2.35);
    keyLight.position.set(10, 12, 11);
    const rimLight = new THREE.DirectionalLight(envInit.rimColor, 1.25);
    rimLight.position.set(-11, 5, -9);
    scene.add(hemi, keyLight, rimLight);
    lightsRef.current = { hemi, key: keyLight, rim: rimLight };

    // Pre-rendered nebula dome texture (zero per-pixel 3D fBm overhead — pure GPU texture fetch!)
    const nebulaGeo = new THREE.SphereGeometry(140, 20, 14);
    const nebulaTex = createNebulaBackdropTexture(
      paletteInit.stops[0] || '#22d3ee',
      paletteInit.stops[2] || paletteInit.accent
    );
    const nebulaMat = new THREE.MeshBasicMaterial({
      map: nebulaTex,
      transparent: true,
      opacity: envInit.nebulaOpacity,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    const nebulaDome = new THREE.Mesh(nebulaGeo, nebulaMat);
    nebulaMatRef.current = nebulaMat;
    scene.add(nebulaDome);

    // Subtle 3D Cybergrid floor + holographic rings (visible when environment === 'cybergrid')
    const cyberGridGroup = new THREE.Group();
    const cyberGridHelper = new THREE.GridHelper(32, 32, envInit.gridColor, envInit.gridColor);
    const gridHelperMats = Array.isArray(cyberGridHelper.material)
      ? cyberGridHelper.material
      : [cyberGridHelper.material];
    gridHelperMats.forEach((m) => {
      m.transparent = true;
      m.opacity = 0.18;
      m.depthWrite = false;
    });
    cyberGridHelper.position.y = -4.25;
    cyberGridGroup.add(cyberGridHelper);

    const cyberRingMat = new THREE.LineBasicMaterial({
      color: envInit.gridColor,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });
    const cyberRingsGeo: THREE.BufferGeometry[] = [];
    for (let rIdx = 1; rIdx <= 3; rIdx++) {
      const rRad = rIdx * 4.2;
      const pts = new Float32Array(65 * 3);
      for (let s = 0; s <= 64; s++) {
        const a = (s / 64) * Math.PI * 2;
        pts[s * 3] = Math.cos(a) * rRad;
        pts[s * 3 + 1] = -4.24;
        pts[s * 3 + 2] = Math.sin(a) * rRad;
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      cyberRingsGeo.push(rGeo);
      cyberGridGroup.add(new THREE.Line(rGeo, cyberRingMat));
    }
    cyberGridGroup.visible = settingsRef.current.environment === 'cybergrid' && settingsRef.current.showGrid;
    scene.add(cyberGridGroup);

    // Distant multi-layer depth starfield tinted by the active unified palette (zero fast flicker)
    const maxBudget = resolveAdaptiveParticleBudget(
      tierRef.current.id,
      1.0,
      'brain',
      width < 768
    );
    const starCount = Math.max(tierRef.current.starCount, maxBudget.starCount);
    const sPos = new Float32Array(starCount * 3);
    const sCol = new Float32Array(starCount * 3);
    const sSize = new Float32Array(starCount);
    const sPhase = new Float32Array(starCount);
    const sOrder = new Float32Array(starCount);
    const sTints = new Uint8Array(starCount);
    const rand = seededRand(2026);
    for (let i = 0; i < starCount; i++) {
      const r = 18 + Math.pow(rand(), 0.72) * 96;
      const phi = Math.acos(2 * rand() - 1);
      const theta = rand() * Math.PI * 2;
      sPos[i * 3] = Math.sin(phi) * Math.cos(theta) * r;
      sPos[i * 3 + 1] = Math.cos(phi) * r;
      sPos[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * r;
      const tint = rand();
      const tintIdx = tint < 0.25 ? 0 : tint < 0.48 ? 1 : tint < 0.68 ? 2 : 3;
      sTints[i] = tintIdx;
      _tmpColor.set(
        tintIdx === 0
          ? paletteInit.starTintA
          : tintIdx === 1
            ? paletteInit.starTintB
            : tintIdx === 2
              ? paletteInit.starTintC
              : '#f8fafc'
      );
      sCol[i * 3] = _tmpColor.r;
      sCol[i * 3 + 1] = _tmpColor.g;
      sCol[i * 3 + 2] = _tmpColor.b;
      sSize[i] = rand() < 0.1 ? 2.5 : 0.75 + rand() * 1.25;
      sPhase[i] = rand() * Math.PI * 2;
      sOrder[i] = i / Math.max(1, starCount);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sPhase, 1));
    starGeo.setAttribute('aOrder', new THREE.BufferAttribute(sOrder, 1));
    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.74 },
        uDpr: { value: renderer.getPixelRatio() },
        uDensityScale: { value: 1.0 },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: width / height },
        uMotion: { value: 0 },
        uReducedMotion: { value: prefersReducedRef.current ? 1 : 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute float aOrder;
        attribute vec3 color;
        varying vec3 vColor;
        varying float vTw;
        uniform float uTime;
        uniform float uDpr;
        uniform float uDensityScale;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform float uMotion;
        uniform float uReducedMotion;
        void main() {
          if (aOrder > uDensityScale) {
            vColor = vec3(0.0);
            vTw = 0.0;
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float anim = 1.0 - clamp(uReducedMotion, 0.0, 1.0);
          vec3 p = position;
          p.xy += vec2(sin(uTime * 0.11 + aPhase), cos(uTime * 0.09 + aPhase * 1.3)) * (0.22 * anim);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float tw = 0.84 + 0.16 * sin(uTime * 0.55 + aPhase) * anim;
          vec3 col = color;
          float sizeMul = 1.0 + uMotion * 0.08 * anim;
          if (anim > 0.01 && (uMouseActive > 0.002 || dot(uPointerVel, uPointerVel) > 0.0001)) {
            vec4 clip0 = projectionMatrix * mv;
            vec2 ndc = clip0.xy / max(0.25, clip0.w);
            vec2 dScreen = (ndc - uPointerNdc) * vec2(uAspect, 1.0);
            float sDist = length(dScreen);
            float nearF = uMouseActive * exp(-sDist * sDist * 3.5);
            float wideF = uMouseActive * exp(-sDist * sDist * 0.55);
            vec2 safeDir = sDist > 0.002 ? (dScreen / sDist) : vec2(0.0, 1.0);
            mv.xy += (safeDir * nearF * 0.036 + uPointerVel * (0.02 + wideF * 0.04)) * anim;
            col = mix(col, vec3(0.88, 0.96, 1.0), (nearF * 0.24 + wideF * 0.08) * anim);
            tw += (nearF * 0.18 + wideF * 0.08) * anim;
            sizeMul += nearF * 0.14 * anim;
          }
          vColor = col;
          vTw = tw;
          gl_PointSize = clamp(aSize * sizeMul * uDpr * (145.0 / max(15.0, -mv.z)), 1.35 * uDpr, 7.5 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vTw;
        uniform float uOpacity;
        void main() {
          if (vTw <= 0.001) discard;
          float r = length(gl_PointCoord - 0.5);
          if (r > 0.5) discard;
          float a = smoothstep(0.5, 0.0, r) * vTw * uOpacity;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // Multi-depth orbital luminous dust clouds (adapts to pointer, selection, motion & preserves pitch-black blackhole horizon)
    const orbitalDustCount = maxBudget.orbitalCloudCount;
    const oPos = new Float32Array(orbitalDustCount * 3);
    const oCol = new Float32Array(orbitalDustCount * 3);
    const oSize = new Float32Array(orbitalDustCount);
    const oPhase = new Float32Array(orbitalDustCount);
    const oOrbit = new Float32Array(orbitalDustCount);
    const oOrder = new Float32Array(orbitalDustCount);
    const orbitalDustTints = new Uint8Array(orbitalDustCount);

    for (let i = 0; i < orbitalDustCount; i++) {
      const layer = i < orbitalDustCount * 0.45 ? 0 : i < orbitalDustCount * 0.8 ? 1 : 2;
      const r =
        layer === 0
          ? 2.8 + rand() * 3.2
          : layer === 1
            ? 5.2 + rand() * 5.2
            : 9.4 + rand() * 6.8;
      const theta = rand() * Math.PI * 2;
      const u = (rand() * 2 - 1) * (layer === 0 ? 0.78 : layer === 1 ? 0.65 : 0.82);
      const sinPhi = Math.sqrt(Math.max(0, 1 - u * u));
      oPos[i * 3] = Math.cos(theta) * sinPhi * r;
      oPos[i * 3 + 1] = u * r;
      oPos[i * 3 + 2] = Math.sin(theta) * sinPhi * r;

      const tPick = rand();
      const tintIdx = tPick < 0.36 ? 0 : tPick < 0.72 ? 1 : 2;
      orbitalDustTints[i] = tintIdx;
      _tmpColor.set(
        tintIdx === 0
          ? paletteInit.dustTintA
          : tintIdx === 1
            ? paletteInit.dustTintB
            : paletteInit.dustTintC
      );
      oCol[i * 3] = _tmpColor.r;
      oCol[i * 3 + 1] = _tmpColor.g;
      oCol[i * 3 + 2] = _tmpColor.b;
      oSize[i] = (0.7 + rand() * 1.65) * (layer === 0 ? 1.1 : 0.92);
      oPhase[i] = rand() * Math.PI * 2;
      oOrbit[i] = (layer === 0 ? 0.068 : layer === 1 ? 0.036 : 0.018) * (0.7 + rand() * 0.6);
      oOrder[i] = i / Math.max(1, orbitalDustCount);
    }

    const orbitalDustGeo = new THREE.BufferGeometry();
    orbitalDustGeo.setAttribute('position', new THREE.BufferAttribute(oPos, 3));
    orbitalDustGeo.setAttribute('color', new THREE.BufferAttribute(oCol, 3));
    orbitalDustGeo.setAttribute('aSize', new THREE.BufferAttribute(oSize, 1));
    orbitalDustGeo.setAttribute('aPhase', new THREE.BufferAttribute(oPhase, 1));
    orbitalDustGeo.setAttribute('aOrbit', new THREE.BufferAttribute(oOrbit, 1));
    orbitalDustGeo.setAttribute('aOrder', new THREE.BufferAttribute(oOrder, 1));

    const orbitalDustMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.68 },
        uDpr: { value: renderer.getPixelRatio() },
        uDensityScale: { value: 1.0 },
        uMouseActive: { value: 0 },
        uPointerNdc: { value: new THREE.Vector2() },
        uPointerVel: { value: new THREE.Vector2() },
        uAspect: { value: width / height },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: prefersReducedRef.current ? 1 : 0 },
        uIsBlackHole: { value: 0 },
        uBlackHoleClear: { value: BLACK_HOLE_HORIZON_EXCLUSION_WORLD },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute float aOrbit;
        attribute float aOrder;
        attribute vec3 color;
        uniform float uTime;
        uniform float uDpr;
        uniform float uDensityScale;
        uniform float uMouseActive;
        uniform vec2 uPointerNdc;
        uniform vec2 uPointerVel;
        uniform float uAspect;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        uniform float uIsBlackHole;
        uniform float uBlackHoleClear;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (aOrder > uDensityScale) {
            vColor = vec3(0.0);
            vAlpha = 0.0;
            gl_PointSize = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float anim = 1.0 - clamp(uReducedMotion, 0.0, 1.0);
          float ang = uTime * aOrbit * anim;
          float ca = cos(ang);
          float sa = sin(ang);
          vec3 p = vec3(
            position.x * ca - position.z * sa + sin(uTime * 0.16 + aPhase * 1.4) * 0.22 * anim,
            position.y + sin(uTime * 0.36 + aPhase) * 0.16 * anim,
            position.x * sa + position.z * ca + cos(uTime * 0.14 + aPhase * 1.1) * 0.22 * anim
          );
          if (uIsBlackHole > 0.5) {
            p.y *= 0.24;
            float r2 = length(p.xz);
            float safeMin = max(uBlackHoleClear * 1.18, 2.0);
            if (r2 < safeMin) {
              vec2 dir2 = r2 > 0.001 ? (p.xz / r2) : vec2(cos(aPhase), sin(aPhase));
              p.xz = dir2 * (safeMin + mod(aPhase * 1.7, 1.8));
            }
          }
          vec3 col = color;
          float tw = 0.8 + 0.2 * sin(uTime * 0.52 + aPhase) * anim;
          float sizeMul = 1.0 + uMotion * 0.12 * anim;
          if (uSelectActive > 0.002) {
            float dSel = length(p - uSelectWorld);
            float selNear = uSelectActive * exp(-dSel * dSel * 0.24);
            vec3 selDir = dSel > 0.01 ? normalize(p - uSelectWorld) : vec3(0.0, 1.0, 0.0);
            p += selDir * (selNear * 0.12 * sin(uTime * 0.7 + aPhase) * anim);
            col = mix(col, vec3(1.0, 0.96, 0.86), selNear * 0.36);
            tw += selNear * 0.25;
            sizeMul += selNear * 0.26;
          }
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          if (anim > 0.01 && uMotion > 0.002) {
            mv.xy += vec2(cos(uTime * 0.5 + aPhase), sin(uTime * 0.5 + aPhase)) * (uMotion * 0.045 * anim);
          }
          if (anim > 0.01 && (uMouseActive > 0.002 || dot(uPointerVel, uPointerVel) > 0.0001)) {
            vec4 clip0 = projectionMatrix * mv;
            vec2 ndc = clip0.xy / max(0.25, clip0.w);
            vec2 dScreen = (ndc - uPointerNdc) * vec2(uAspect, 1.0);
            float sDist = length(dScreen);
            float nearF = uMouseActive * exp(-sDist * sDist * 3.8);
            float wideF = uMouseActive * exp(-sDist * sDist * 0.6);
            vec2 safeDir = sDist > 0.002 ? (dScreen / sDist) : vec2(0.0, 1.0);
            mv.xy += (safeDir * nearF * 0.048 + uPointerVel * (0.025 + wideF * 0.055)) * anim;
            col = mix(col, vec3(0.92, 0.97, 1.0), (nearF * 0.28 + wideF * 0.1) * anim);
            tw += nearF * 0.22 * anim;
            sizeMul += nearF * 0.18 * anim;
          }
          vColor = col;
          vAlpha = tw;
          gl_PointSize = clamp(aSize * sizeMul * uDpr * (22.0 / max(2.2, -mv.z)), 1.2, 13.5 * uDpr);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uOpacity;
        void main() {
          if (vAlpha <= 0.001) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float d = dot(uv, uv);
          if (d > 0.25) discard;
          float soft = pow(max(0.0, 1.0 - d * 4.0), 1.5);
          gl_FragColor = vec4(vColor * (0.55 + 0.65 * soft), soft * vAlpha * uOpacity);
        }
      `,
    });
    const orbitalDustPoints = new THREE.Points(orbitalDustGeo, orbitalDustMat);
    scene.add(orbitalDustPoints);

    // Fine glowing orbital trail wisps + outer small constellation arcs (GPU LineSegments)
    const arcItemCount = maxBudget.trailStreakCount + maxBudget.constellationArcCount;
    const segsPerItem = 5;
    const totalArcSegments = arcItemCount * segsPerItem;
    const aPos = new Float32Array(totalArcSegments * 2 * 3);
    const aCol = new Float32Array(totalArcSegments * 2 * 3);
    const aFade = new Float32Array(totalArcSegments * 2);
    const aOrder = new Float32Array(totalArcSegments * 2);
    const arcLineTints = new Uint8Array(arcItemCount);
    let av = 0;

    for (let i = 0; i < arcItemCount; i++) {
      const isTrail = i < maxBudget.trailStreakCount;
      const r = isTrail ? 3.2 + rand() * 8.4 : 4.6 + rand() * 9.6;
      const baseTheta = rand() * Math.PI * 2;
      const tiltX = (rand() - 0.5) * 1.45;
      const tiltZ = (rand() - 0.5) * 1.45;
      const span = isTrail ? 0.16 + rand() * 0.24 : 0.34 + rand() * 0.42;
      const ord = i / Math.max(1, arcItemCount);

      const tIdx = i % 3;
      arcLineTints[i] = tIdx;
      _tmpColor.set(
        tIdx === 0
          ? paletteInit.constellationTint
          : tIdx === 1
            ? paletteInit.dustTintB
            : paletteInit.dustTintA
      );
      const cosX = Math.cos(tiltX);
      const sinX = Math.sin(tiltX);
      const cosZ = Math.cos(tiltZ);
      const sinZ = Math.sin(tiltZ);

      const arcPt = (t: number) => {
        const th = baseTheta + t * span;
        const x0 = Math.cos(th) * r;
        const z0 = Math.sin(th) * r;
        const y1 = -z0 * sinX;
        const z1 = z0 * cosX;
        return [x0 * cosZ - y1 * sinZ, x0 * sinZ + y1 * cosZ, z1];
      };

      for (let s = 0; s < segsPerItem; s++) {
        const t0 = s / segsPerItem;
        const t1 = (s + 1) / segsPerItem;
        const p0 = arcPt(t0);
        const p1 = arcPt(t1);
        const f0 = isTrail ? t0 * 0.95 : Math.sin(t0 * Math.PI);
        const f1 = isTrail ? t1 * 0.95 : Math.sin(t1 * Math.PI);

        aPos[av * 3] = p0[0];
        aPos[av * 3 + 1] = p0[1];
        aPos[av * 3 + 2] = p0[2];
        aCol[av * 3] = _tmpColor.r;
        aCol[av * 3 + 1] = _tmpColor.g;
        aCol[av * 3 + 2] = _tmpColor.b;
        aFade[av] = f0;
        aOrder[av] = ord;
        av++;

        aPos[av * 3] = p1[0];
        aPos[av * 3 + 1] = p1[1];
        aPos[av * 3 + 2] = p1[2];
        aCol[av * 3] = _tmpColor.r;
        aCol[av * 3 + 1] = _tmpColor.g;
        aCol[av * 3 + 2] = _tmpColor.b;
        aFade[av] = f1;
        aOrder[av] = ord;
        av++;
      }
    }

    const arcLineGeo = new THREE.BufferGeometry();
    arcLineGeo.setAttribute('position', new THREE.BufferAttribute(aPos, 3));
    arcLineGeo.setAttribute('color', new THREE.BufferAttribute(aCol, 3));
    arcLineGeo.setAttribute('aFade', new THREE.BufferAttribute(aFade, 1));
    arcLineGeo.setAttribute('aOrder', new THREE.BufferAttribute(aOrder, 1));
    const arcLineMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: 0.24 },
        uDensityScale: { value: 1.0 },
        uSelectWorld: { value: new THREE.Vector3() },
        uSelectActive: { value: 0 },
        uMotion: { value: 0 },
        uReducedMotion: { value: prefersReducedRef.current ? 1 : 0 },
        uIsBlackHole: { value: 0 },
        uBlackHoleClear: { value: BLACK_HOLE_HORIZON_EXCLUSION_WORLD },
      },
      vertexShader: /* glsl */ `
        attribute float aFade;
        attribute float aOrder;
        attribute vec3 color;
        uniform float uTime;
        uniform float uDensityScale;
        uniform vec3 uSelectWorld;
        uniform float uSelectActive;
        uniform float uMotion;
        uniform float uReducedMotion;
        uniform float uIsBlackHole;
        uniform float uBlackHoleClear;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          if (aOrder > uDensityScale) {
            vColor = vec3(0.0);
            vAlpha = 0.0;
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            return;
          }
          float anim = 1.0 - clamp(uReducedMotion, 0.0, 1.0);
          float spin = uTime * 0.032 * anim;
          float cs = cos(spin);
          float sn = sin(spin);
          vec3 p = vec3(
            position.x * cs - position.z * sn + sin(uTime * 0.14 + position.y) * 0.14 * anim,
            position.y + sin(uTime * 0.72 + position.x * 0.75 + position.z * 0.55) * 0.16 * aFade * anim,
            position.x * sn + position.z * cs + cos(uTime * 0.12 + position.x) * 0.14 * anim
          );
          if (uIsBlackHole > 0.5) {
            p.y *= 0.22;
            float r2 = length(p.xz);
            float safeMin = max(uBlackHoleClear * 1.25, 2.2);
            if (r2 < safeMin) {
              vec2 d2 = r2 > 0.001 ? (p.xz / r2) : vec2(1.0, 0.0);
              p.xz = d2 * safeMin;
            }
          }
          float sel = 0.0;
          if (uSelectActive > 0.002) {
            float dSel = length(p - uSelectWorld);
            sel = uSelectActive * exp(-dSel * dSel * 0.22);
          }
          vColor = mix(color, vec3(1.0, 0.96, 0.88), sel * 0.35);
          vAlpha = aFade * (0.82 + 0.18 * sin(uTime * 0.42 + p.x * 0.6) * anim + uMotion * 0.25 * anim + sel * 0.38);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uOpacity;
        void main() {
          if (vAlpha <= 0.001) discard;
          gl_FragColor = vec4(vColor, vAlpha * uOpacity);
        }
      `,
    });
    const arcLineSegments = new THREE.LineSegments(arcLineGeo, arcLineMat);
    scene.add(arcLineSegments);

    // Graceful curved orbital comet trails with smooth per-vertex gradient fade
    const COMET_SEGMENTS = 36;
    const softDiscTex = createSoftDiscTexture();
    const comets: CometState[] = [];
    const cometCount = tierRef.current.maxComets;
    for (let i = 0; i < cometCount; i++) {
      const cg = new THREE.Group();
      const headHex = i % 2 === 0 ? paletteInit.cometHeadA : paletteInit.cometHeadB;
      const tailHex = i % 2 === 0 ? paletteInit.cometTailA : paletteInit.cometTailB;
      const head = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: softDiscTex,
          color: headHex,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      head.scale.setScalar(0.54);
      cg.add(head);

      const tailGeo = new THREE.BufferGeometry();
      const tailPos = new Float32Array(COMET_SEGMENTS * 3);
      const tailCol = new Float32Array(COMET_SEGMENTS * 3);
      const _tCol = new THREE.Color(tailHex);
      const _hCol = new THREE.Color(headHex);
      for (let k = 0; k < COMET_SEGMENTS; k++) {
        const fade = Math.pow(1 - k / (COMET_SEGMENTS - 1), 1.85);
        _tmpColor.copy(_tCol).lerp(_hCol, Math.pow(1 - k / (COMET_SEGMENTS - 1), 3.0));
        tailCol[k * 3] = _tmpColor.r * fade;
        tailCol[k * 3 + 1] = _tmpColor.g * fade;
        tailCol[k * 3 + 2] = _tmpColor.b * fade;
      }
      tailGeo.setAttribute('position', new THREE.BufferAttribute(tailPos, 3));
      tailGeo.setAttribute('color', new THREE.BufferAttribute(tailCol, 3));
      const tail = new THREE.Line(
        tailGeo,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.65,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      tail.frustumCulled = false;
      scene.add(cg, tail);
      comets.push({
        group: cg,
        orbitR: 8.6 + i * 2.15,
        speed: 0.14 + (i % 3) * 0.048,
        tiltX: 0.28 + i * 0.22,
        tiltZ: -0.22 + i * 0.28,
        phase: i * 1.45,
      });
      cg.userData.tail = tail;
    }

    // Rare discreet outer-halo ambient supernova shimmer
    const ambNovaMat = new THREE.MeshBasicMaterial({
      color: paletteInit.novaPrimary,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const ambNova = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.72, 48), ambNovaMat);
    scene.add(ambNova);
    let ambNovaTimer = 9.0;
    let ambNovaActive = false;
    let ambNovaProg = 0;

    // Centered manual Supernova Shockwave (triggered by N / Sparkles button)
    const novaSphereMat = new THREE.MeshBasicMaterial({
      color: paletteInit.novaPrimary,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const novaSphere = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 28), novaSphereMat);
    const novaRingMat = new THREE.MeshBasicMaterial({
      color: paletteInit.novaRing,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const novaRing = new THREE.Mesh(new THREE.RingGeometry(0.82, 1.0, 64), novaRingMat);
    novaRing.rotation.x = Math.PI / 2 - 0.15;
    const novaLight = new THREE.PointLight('#fff0c8', 0, 26, 2);
    scene.add(novaSphere, novaRing, novaLight);

    envVisualsRef.current = {
      starGeo,
      starTints: sTints,
      orbitalDustGeo,
      orbitalDustTints,
      arcLineGeo,
      arcLineTints,
      comets,
      ambNovaMat,
      novaRingMat,
      novaSphereMat,
      cyberGridGroup,
      cyberGridHelper,
      cyberRingMat,
    };

    // Pre-allocated GPU morph bridge for silky, retargetable shape/subtype transitions
    const morphBridge = createHeroMorphBridge();
    scene.add(morphBridge.points);
    morphBridgeRef.current = morphBridge;

    // Build initial hero model & ensure Notion nodes/edges exist on this scene
    const buildCurrentHero = () => {
      const s = settingsRef.current;
      const palette = resolveScenePalette(s.theme, s.environment, {
        customAccentColor: s.customAccentColor,
        customEdgeColor: s.customEdgeColor,
      });
      const initBudget = resolveAdaptiveParticleBudget(
        tierRef.current.id,
        s.ambientDensity,
        s.shape,
        viewportSizeRef.current.w < 768,
        1.0,
        prefersReducedRef.current
      );
      const next = buildHeroModel({
        shape: s.shape,
        blackHoleStyle: s.blackHoleStyle,
        atomStyle: s.atomStyle,
        dnaStyle: s.dnaStyle,
        planetStyle: s.planetStyle,
        galaxyStyle: s.galaxyStyle,
        portalStyle: s.portalStyle,
        torusStyle: s.torusStyle,
        crystalStyle: s.crystalStyle,
        waveStyle: s.waveStyle,
        constellationStyle: s.constellationStyle,
        stops: palette.stops,
        accent: palette.accent,
        texSize: tierRef.current.texSize,
        anisotropy: tierRef.current.anisotropy,
        particleMultiplier: tierRef.current.particleMultiplier,
        particleKeepDensity: initBudget.shapeKeepDensity,
        detailSegments: tierRef.current.detailSegments,
        showStructure: s.showStructure,
      });
      next.group.visible = s.showStructure;
      scene.add(next.group);
      heroRef.current = next;
      prevShapeRef.current = s.shape;
      prevHeroKeyRef.current = `${s.shape}|${s.blackHoleStyle}|${s.atomStyle}|${s.dnaStyle}|${s.planetStyle}|${s.galaxyStyle}|${s.portalStyle}|${s.torusStyle}|${s.crystalStyle}|${s.waveStyle}|${s.constellationStyle}`;
      // If a node is already selected when mounting the 3D scene, let node focus frame it instead of overriding
      if (!selectedIdRef.current) {
        camTargetGoalRef.current = { dist: next.defaultDistance, pitch: next.defaultPitch, y: next.centerY };
      } else {
        camera.position.set(
          0,
          Math.sin(next.defaultPitch) * next.defaultDistance + next.centerY,
          Math.cos(next.defaultPitch) * next.defaultDistance
        );
        controls.target.set(0, next.centerY, 0);
      }
      onMetaRef.current?.({
        isScientific: next.isScientific,
        caption: next.caption,
        activeTier: tierRef.current.id,
      });
    };
    buildCurrentHero();
    syncDataLayerRef.current?.();

    // Pointer raycasting for node picking + smooth 3D & view-space cursor interaction
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-10, -10);
    const smoothPtrNdc = new THREE.Vector2(0, 0);
    const pointerVel = new THREE.Vector2(0, 0);
    const mousePlane = new THREE.Plane();
    const planeNormal = new THREE.Vector3();
    const mouseHit = new THREE.Vector3();
    const smoothMouseWorld = new THREE.Vector3();
    let pointerMoved = false;
    let pointerInside = false;
    let pointerJustEntered = true;
    let prevRawPtrX = 0;
    let prevRawPtrY = 0;
    let smoothMouseActive = 0;
    let smoothPtrX = 0;
    let smoothPtrY = 0;
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (ev: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      pointerMoved = true;
      if (!pointerInside) {
        pointerInside = true;
        pointerJustEntered = true;
        prevRawPtrX = pointer.x;
        prevRawPtrY = pointer.y;
      }
    };

    // Elastic drag tether line + anchor ring (visible only while pulling / springing back)
    const MAX_PULL_DIST = SCENE_PHYSICS.maxPullDistWorld;
    const PULL_RESIST_SCALE = SCENE_PHYSICS.pullResistScaleWorld;
    const tetherPositions = new Float32Array(2 * 3);
    const tetherGeo = new THREE.BufferGeometry();
    tetherGeo.setAttribute('position', new THREE.BufferAttribute(tetherPositions, 3));
    const tetherMat = new THREE.LineBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dragTetherLine = new THREE.Line(tetherGeo, tetherMat);
    dragTetherLine.visible = false;
    dragTetherLine.frustumCulled = false;
    scene.add(dragTetherLine);

    const anchorRingGeo = new THREE.RingGeometry(0.11, 0.165, 28);
    const anchorRingMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const dragAnchorRing = new THREE.Mesh(anchorRingGeo, anchorRingMat);
    dragAnchorRing.visible = false;
    scene.add(dragAnchorRing);

    const _dragRaw = new THREE.Vector3();
    const _dragDir = new THREE.Vector3();
    const _tetherColor = new THREE.Color();
    const _tetherWhite = new THREE.Color('#ffffff');

    const releaseDraggedNode = () => {
      const releasedId = draggedNodeIdRef.current;
      if (!releasedId) return null;
      draggedNodeIdRef.current = null;
      dragActivePullRef.current.set(0, 0, 0);
      controls.enabled = true;
      activeSpringNodeIdRef.current = releasedId;
      const velMap = nodeVelocitiesRef.current;
      if (!velMap.has(releasedId)) {
        velMap.set(releasedId, new THREE.Vector3());
      }
      const nSet = neighborMapRef.current.get(releasedId);
      if (nSet) {
        for (const nbId of nSet) {
          if (!velMap.has(nbId)) {
            velMap.set(nbId, new THREE.Vector3());
          }
        }
      }
      nodesSettledRef.current = false;
      nodeLayerDirtyRef.current = true;
      edgesDirtyRef.current = true;
      return releasedId;
    };

    const onPointerMove = (ev: PointerEvent) => {
      updatePointer(ev);
      if (draggedNodeIdRef.current) {
        planeNormal.copy(camera.position).sub(controls.target);
        if (planeNormal.lengthSq() > 1e-6) {
          planeNormal.normalize();
          const nodeState = nodeStatesRef.current.find((n) => n.id === draggedNodeIdRef.current);
          if (nodeState) {
            mousePlane.setFromNormalAndCoplanarPoint(planeNormal, nodeState.target);
            raycaster.setFromCamera(pointer, camera);
            if (raycaster.ray.intersectPlane(mousePlane, mouseHit)) {
              _dragRaw.copy(mouseHit).sub(nodeState.target);
              const rawDist = _dragRaw.length();
              if (rawDist > 1e-5) {
                const resistedDist = MAX_PULL_DIST * Math.tanh(rawDist / PULL_RESIST_SCALE);
                _dragDir.copy(_dragRaw).divideScalar(rawDist);
                dragActivePullRef.current.copy(_dragDir).multiplyScalar(resistedDist);
              } else {
                dragActivePullRef.current.set(0, 0, 0);
              }
              dragGoalRef.current.copy(nodeState.target).add(dragActivePullRef.current);
              nodesSettledRef.current = false;
              edgesDirtyRef.current = true;
              nodeLayerDirtyRef.current = true;
              canvas.style.cursor = 'grabbing';
            }
          }
        }
      }
    };
    const onPointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
      updatePointer(ev);
      const hit = pickNodeAtPointer();
      if (hit) {
        draggedNodeIdRef.current = hit.id;
        activeSpringNodeIdRef.current = hit.id;
        dragGoalRef.current.copy(hit.cur);
        dragActivePullRef.current.set(0, 0, 0);
        nodeVelocitiesRef.current.delete(hit.id);
        controls.enabled = false;
        canvas.style.cursor = 'grabbing';
      }
    };
    const onPointerLeave = () => {
      pointer.set(-10, -10);
      pointerInside = false;
      pointerJustEntered = true;
      releaseDraggedNode();
      controls.enabled = true;
      if (hoveredIdRef.current !== null) {
        hoveredIdRef.current = null;
        onHoverRef.current(null);
      }
      canvas.style.cursor = 'grab';
    };
    const pickNodeAtPointer = (): NodeAnimState | undefined => {
      const states = nodeStatesRef.current;
      if (states.length === 0) return undefined;
      // Direct O(N) screen-space projected picking (<0.01ms vs expensive 40k-triangle raycaster)
      const vw = viewportSizeRef.current.w;
      const vh = viewportSizeRef.current.h;
      const px = (pointer.x * 0.5 + 0.5) * vw;
      const py = (-pointer.y * 0.5 + 0.5) * vh;
      let best: NodeAnimState | undefined;
      let bestScore = Infinity;
      for (let i = 0; i < states.length; i++) {
        const st = states[i];
        _projVec.copy(st.cur).project(camera);
        if (_projVec.z < -1 || _projVec.z > 1) continue;
        const sx = (_projVec.x * 0.5 + 0.5) * vw;
        const sy = (-_projVec.y * 0.5 + 0.5) * vh;
        const dx = sx - px;
        const dy = sy - py;
        const dSq = dx * dx + dy * dy;
        const hitR = st.kind === 'database' ? 22 : 16;
        if (dSq <= hitR * hitR) {
          const score = Math.sqrt(dSq) + _projVec.z * 2.0;
          if (score < bestScore) {
            bestScore = score;
            best = st;
          }
        }
      }
      return best;
    };

    const onPointerUp = (ev: PointerEvent) => {
      const moved = Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y);
      const releasedId = releaseDraggedNode();
      if (releasedId) {
        canvas.style.cursor = hoveredIdRef.current ? 'pointer' : 'grab';
        if (moved <= 6) {
          onSelectRef.current(releasedId);
        }
        return;
      }
      if (moved > 6) return; // dragged to orbit
      const node = pickNodeAtPointer();
      if (node) onSelectRef.current(node.id);
    };

    const onDoubleClick = (ev: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.x = ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointer.y = -((ev.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      const node = pickNodeAtPointer();
      cinemaStateRef.current.active = false;
      if (node) {
        onSelectRef.current(node.id);
        camTargetGoalRef.current = {
          x: node.cur.x,
          y: node.cur.y,
          z: node.cur.z,
          dist: Math.min(camera.position.distanceTo(controls.target), 4.6),
          pitch: 0.22,
        };
      } else if (heroRef.current) {
        camTargetGoalRef.current = {
          x: 0,
          y: heroRef.current.centerY,
          z: 0,
          dist: heroRef.current.defaultDistance,
          pitch: heroRef.current.defaultPitch,
        };
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'Escape' && selectedIdRef.current) {
        onSelectRef.current(null);
        return;
      }
      keysRef.current.add(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };
    const onWindowBlur = () => {
      keysRef.current.clear();
    };

    canvas.addEventListener('pointermove', onPointerMove, { passive: true });
    canvas.addEventListener('pointerdown', onPointerDown, { passive: true });
    canvas.addEventListener('pointerup', onPointerUp, { passive: true });
    canvas.addEventListener('pointerleave', onPointerLeave, { passive: true });
    canvas.addEventListener('dblclick', onDoubleClick);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    // ResizeObserver keeps viewport razor sharp across 4K, PC, tablet & phone rotations
    const resize = () => {
      const w = Math.max(1, mount.clientWidth);
      const h = Math.max(1, mount.clientHeight);
      viewportSizeRef.current = { w, h };
      const nextDpr = isSoftwareGlRef.current ? 1 : Math.min(window.devicePixelRatio || 1, tierRef.current.maxDpr);
      renderer.setPixelRatio(nextDpr);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    const reducedMedia = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    prefersReducedRef.current = Boolean(reducedMedia?.matches);
    const onReducedMotionChange = (ev: MediaQueryListEvent) => {
      prefersReducedRef.current = ev.matches;
      nodeLayerDirtyRef.current = true;
    };
    reducedMedia?.addEventListener?.('change', onReducedMotionChange);

    // Pause-respecting simulation clock & EMA adaptive quality monitor (zero allocation in loop)
    let rafId = 0;
    let disposed = false;
    let lastNow = performance.now();
    let simTime = 0;
    let hoverPulseTime = 0;
    let playScale = settingsRef.current.autoRotate ? 1 : 0;
    let lastPickAt = 0;
    let prevNodeFocusKey = '';
    let prevNodeScaleVal = -1;
    let prevIsOrbital = false;
    let prevRecentSet: Set<string> | undefined;
    let emaFrameMs = 16.6;
    let perfCheckFrames = 0;
    let dprStepCooldown = 0;
    let runtimePerfScale = 1.0;
    const smoothSelectWorld = new THREE.Vector3();
    let smoothSelectActive = 0;
    let smoothMotionEnergy = 0;
    const prevCamPos = camera.position.clone();

    const afterDraw = (cb: FrameRequestCallback) => {
      if (disposed) return;
      if (isSoftwareGlRef.current && typeof WebGL2RenderingContext !== 'undefined') {
        const gl = renderer.getContext();
        if (gl instanceof WebGL2RenderingContext && typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            if (!sync || gl.getSyncParameter(sync, gl.SYNC_STATUS) === gl.SIGNALED) {
              if (sync) gl.deleteSync(sync);
              rafId = requestAnimationFrame(cb);
            } else {
              rafId = requestAnimationFrame(poll);
            }
          };
          rafId = requestAnimationFrame(poll);
          return;
        }
      }
      rafId = requestAnimationFrame(cb);
    };

    const tick = (now: number) => {
      if (disposed) return;
      const rawDt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const s = settingsRef.current;
      const reducedMotion = prefersReducedRef.current;

      // Progressive EMA quality step-down BEFORE visible stuttering
      if (!isSoftwareGlRef.current) {
        emaFrameMs += (rawDt * 1000 - emaFrameMs) * 0.12;
        perfCheckFrames++;
        if (perfCheckFrames >= 20) {
          perfCheckFrames = 0;
          if (dprStepCooldown > 0) dprStepCooldown--;
          if (emaFrameMs > 20.5) {
            runtimePerfScale = Math.max(0.42, runtimePerfScale - 0.14);
            const curDpr = renderer.getPixelRatio();
            if (dprStepCooldown === 0 && curDpr > 0.95) {
              renderer.setPixelRatio(Math.max(0.85, Math.round((curDpr - 0.2) * 20) / 20));
              dprStepCooldown = 2;
            }
          } else if (emaFrameMs < 15.2) {
            runtimePerfScale = Math.min(1.0, runtimePerfScale + 0.05);
            if (s.qualityTier === 'auto' && dprStepCooldown === 0 && runtimePerfScale > 0.92 && emaFrameMs < 14.2) {
              const targetMaxDpr = Math.min(window.devicePixelRatio || 1, tierRef.current.maxDpr);
              const curDpr = renderer.getPixelRatio();
              if (curDpr < targetMaxDpr - 0.08) {
                renderer.setPixelRatio(Math.min(targetMaxDpr, Math.round((curDpr + 0.1) * 20) / 20));
                dprStepCooldown = 4;
              }
            }
          }
        }
      }

      // Smoothly transition playScale -> 0 when paused or reduced motion enabled
      const targetPlay = s.autoRotate && !reducedMotion ? 1 : 0;
      playScale += (targetPlay - playScale) * Math.min(1, rawDt * 8.5);
      if ((!s.autoRotate || reducedMotion) && playScale < 0.015) playScale = 0;

      const simDt = reducedMotion ? 0 : rawDt * playScale;
      simTime += simDt;
      const pulseMul = Math.max(0.2, Math.min(2.5, s.pulseSpeed || 1));
      hoverPulseTime += reducedMotion ? 0 : rawDt * pulseMul;
      if (growthStateRef.current.active) {
        if (reducedMotion) {
          growthStateRef.current.progress = 1.0;
          growthStateRef.current.active = false;
        } else {
          growthStateRef.current.progress = Math.min(1.0, growthStateRef.current.progress + rawDt * 0.24);
          if (growthStateRef.current.progress >= 1.0) {
            growthStateRef.current.active = false;
          }
        }
        nodeLayerDirtyRef.current = true;
      }
      const dpr = renderer.getPixelRatio();

      // Apply camera FOV smoothly
      const targetFov = 42 * s.fov;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * 0.14;
        camera.updateProjectionMatrix();
      }

      // Smooth keyboard camera navigation (Arrows, WASD/ZQSD, E/C, +/-) using shared physics rates
      if (keysRef.current.size > 0) {
        const keyStep = computeCameraKeyStep(keysRef.current, rawDt);
        if (keyStep.hasMovement) {
          camTargetGoalRef.current = null;
          focusPanTargetRef.current = null;
          cinemaStateRef.current.active = false;
          _camOffset.copy(camera.position).sub(controls.target);
          _camSpherical.setFromVector3(_camOffset);
          if (keyStep.yawDelta !== 0 || keyStep.pitchDelta !== 0) {
            _camSpherical.theta -= keyStep.yawDelta;
            _camSpherical.phi = Math.max(0.12, Math.min(Math.PI - 0.12, _camSpherical.phi + keyStep.pitchDelta));
          }
          if (keyStep.zoomFactor !== 1) {
            _camSpherical.radius = Math.max(
              SCENE_PHYSICS.minZoomWorld,
              Math.min(SCENE_PHYSICS.maxZoomWorld, _camSpherical.radius * keyStep.zoomFactor)
            );
          }
          _camOffset.setFromSpherical(_camSpherical);
          if (keyStep.panRight !== 0 || keyStep.panUp !== 0) {
            const panScale = Math.max(1.2, _camSpherical.radius * 0.45);
            _panRightVec.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(keyStep.panRight * panScale);
            _panUpVec.setFromMatrixColumn(camera.matrixWorld, 1).multiplyScalar(keyStep.panUp * panScale);
            controls.target.add(_panRightVec).add(_panUpVec);
          }
          camera.position.copy(controls.target).add(_camOffset);
        }
      }

      // Smooth initial framing / reset / double-click transition (automatically cancelled when user touches camera)
      const goal = camTargetGoalRef.current;
      if (goal) {
        const gx = goal.x ?? 0;
        const gy = goal.y;
        const gz = goal.z ?? 0;
        const framingPitch = s.framing === 'focus_top' ? 0.95 : s.framing === 'side' ? 0.05 : goal.pitch;
        const desiredY = Math.sin(framingPitch) * goal.dist + gy;
        const horiz = Math.cos(framingPitch) * goal.dist;
        const curAzimuth = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
        const destX = gx + Math.sin(curAzimuth) * horiz;
        const destZ = gz + Math.cos(curAzimuth) * horiz;
        camera.position.x += (destX - camera.position.x) * 0.12;
        camera.position.y += (desiredY - camera.position.y) * 0.12;
        camera.position.z += (destZ - camera.position.z) * 0.12;
        controls.target.x += (gx - controls.target.x) * 0.12;
        controls.target.y += (gy - controls.target.y) * 0.12;
        controls.target.z += (gz - controls.target.z) * 0.12;
        if (Math.hypot(destX - camera.position.x, desiredY - camera.position.y, destZ - camera.position.z) < 0.08) {
          camTargetGoalRef.current = null;
        }
      } else if (focusPanTargetRef.current) {
        const ft = focusPanTargetRef.current;
        const dx = ft.target.x - controls.target.x;
        const dy = ft.target.y - controls.target.y;
        const dz = ft.target.z - controls.target.z;
        const panAlpha = reducedMotion ? 1 : Math.min(1, rawDt * 6.5);
        _camOffset.copy(camera.position).sub(controls.target);
        const curDist = _camOffset.length();
        const nextDist = curDist > 1e-4 ? curDist + (ft.dist - curDist) * panAlpha : ft.dist;
        if (curDist > 1e-4) {
          _camOffset.multiplyScalar(nextDist / curDist);
        } else {
          _camOffset.set(0, 2.2, nextDist);
        }
        controls.target.x += dx * panAlpha;
        controls.target.y += dy * panAlpha;
        controls.target.z += dz * panAlpha;
        camera.position.copy(controls.target).add(_camOffset);
        if (dx * dx + dy * dy + dz * dz < 1e-4 && Math.abs(ft.dist - nextDist) < 0.04) {
          focusPanTargetRef.current = null;
        }
      }

      // Smooth cluster-to-cluster cinematic tour with exponential damping
      if (cinemaStateRef.current.active) {
        cinemaStateRef.current.t += rawDt * 0.34;
        const ct = cinemaStateRef.current.t;
        const tourClusters = preparedClustersRef.current;
        if (tourClusters.length >= 2) {
          const cycle = ct * 0.65;
          const idxA = Math.floor(cycle) % tourClusters.length;
          const idxB = (idxA + 1) % tourClusters.length;
          const frac = cycle - Math.floor(cycle);
          const smooth = frac * frac * (3 - 2 * frac);
          _midVec.lerpVectors(tourClusters[idxA].centroid, tourClusters[idxB].centroid, smooth);
          const damp = 1 - Math.exp(-rawDt * 2.2);
          controls.target.lerp(_midVec, damp);
          const orbitAng = ct * 0.62;
          const r = 8.4 + Math.sin(ct * 1.15) * 1.8;
          _camOffset.set(
            _midVec.x + Math.sin(orbitAng) * r,
            _midVec.y + 1.8 + Math.sin(ct * 1.7) * 1.9,
            _midVec.z + Math.cos(orbitAng) * r
          );
          camera.position.lerp(_camOffset, damp);
        } else {
          const r = 10.2 - Math.sin(ct) * 2.6;
          camera.position.set(Math.sin(ct) * r, 1.4 + Math.sin(ct * 2) * 2.4, Math.cos(ct) * r);
        }
      }

      // Global auto-orbit (strictly tied to Pause/Play + reduced motion, zero hover slowdown!)
      controls.autoRotate = playScale > 0.02 && !cinemaStateRef.current.active && !reducedMotion;
      controls.autoRotateSpeed = s.autoRotateSpeed * 2.2 * playScale;
      controls.update();

      // Smooth 3D & view-space cursor projection + momentum wake (zero heap allocation)
      const ptrFollow = Math.min(1, rawDt * 18);
      if (pointerInside) {
        smoothPtrNdc.x += (pointer.x - smoothPtrNdc.x) * ptrFollow;
        smoothPtrNdc.y += (pointer.y - smoothPtrNdc.y) * ptrFollow;
        const dx = pointerJustEntered ? 0 : Math.max(-0.25, Math.min(0.25, pointer.x - prevRawPtrX));
        const dy = pointerJustEntered ? 0 : Math.max(-0.25, Math.min(0.25, pointer.y - prevRawPtrY));
        prevRawPtrX = pointer.x;
        prevRawPtrY = pointer.y;
        pointerJustEntered = false;
        const velDecay = Math.exp(-rawDt * 8.5);
        pointerVel.x = pointerVel.x * velDecay + dx * 2.4;
        pointerVel.y = pointerVel.y * velDecay + dy * 2.4;
        planeNormal.copy(camera.position).sub(controls.target);
        if (planeNormal.lengthSq() > 1e-6) {
          planeNormal.normalize();
          mousePlane.setFromNormalAndCoplanarPoint(planeNormal, controls.target);
          raycaster.setFromCamera(pointer, camera);
          raycaster.ray.intersectPlane(mousePlane, mouseHit);
        }
      } else {
        const velDecay = Math.exp(-rawDt * 8.5);
        pointerVel.multiplyScalar(velDecay);
      }
      smoothPtrX += ((pointerInside && !reducedMotion ? pointer.x : 0) - smoothPtrX) * Math.min(1, rawDt * 7);
      smoothPtrY += ((pointerInside && !reducedMotion ? pointer.y : 0) - smoothPtrY) * Math.min(1, rawDt * 7);
      smoothMouseWorld.lerp(mouseHit, Math.min(1, rawDt * 14));
      smoothMouseActive += ((pointerInside && !reducedMotion ? 1 : 0) - smoothMouseActive) * Math.min(1, rawDt * 10);

      // Track gentle selection attractor and camera/node motion energy (zero GC)
      const camSpeed = prevCamPos.distanceTo(camera.position) / rawDt;
      prevCamPos.copy(camera.position);
      const dragSpeed = draggedNodeIdRef.current ? 1.4 : 0;
      const targetMotion = reducedMotion ? 0 : Math.min(1.0, camSpeed * 0.045 + dragSpeed * 0.35);
      smoothMotionEnergy += (targetMotion - smoothMotionEnergy) * Math.min(1, rawDt * 6.5);

      const selIdForParticles = hoveredIdRef.current || selectedIdRef.current;
      let targetSelActive = 0;
      if (selIdForParticles) {
        const selIdx = nodeIdxByIdRef.current.get(selIdForParticles);
        const selState = selIdx !== undefined ? nodeStatesRef.current[selIdx] : undefined;
        if (selState) {
          smoothSelectWorld.lerp(selState.cur, Math.min(1, rawDt * 10));
          targetSelActive = hoveredIdRef.current ? 0.72 : 1.0;
        }
      }
      smoothSelectActive += (targetSelActive - smoothSelectActive) * Math.min(1, rawDt * 7.5);

      const curBudget = resolveAdaptiveParticleBudget(
        tierRef.current.id,
        s.ambientDensity,
        s.shape,
        viewportSizeRef.current.w < 768,
        runtimePerfScale,
        reducedMotion
      );
      const densityScale = Math.max(0.18, Math.min(1.0, curBudget.starCount / Math.max(1, maxBudget.starCount)));
      const orbitalScale = Math.max(
        0.16,
        Math.min(1.0, curBudget.orbitalCloudCount / Math.max(1, maxBudget.orbitalCloudCount))
      );
      const isBH = s.shape === 'blackhole' ? 1.0 : 0.0;
      const bhClear = BLACK_HOLE_HORIZON_EXCLUSION_WORLD * Math.max(0.5, s.spacing);

      // Advance GPU particle morph bridge (zero GC, jump-free retargeting)
      const morph = morphBridge.update(rawDt, {
        spacing: s.spacing,
        brightness: s.brightness,
        glowIntensity: s.glowIntensity,
        dpr,
        reducedMotion,
      });

      // Update Hero GPU pixel & 3D hybrid model (cross-fade softly while morph bridge settles)
      if (heroRef.current) {
        const showHero = s.showStructure && (!morph.active || morph.heroOpacityFactor > 0.04);
        heroRef.current.group.visible = showHero;
        if (showHero) {
          const morphFade = morph.active ? Math.max(0.08, morph.heroOpacityFactor) : 1.0;
          heroRef.current.update({
            time: simTime,
            dt: simDt,
            brightness: s.brightness * morphFade,
            glowIntensity: s.glowIntensity * (0.45 + 0.55 * morphFade),
            spacing: s.spacing * (morph.active ? 0.94 + 0.06 * morphFade : 1.0),
            showStructure: s.showStructure,
            dpr,
            mouseWorld: smoothMouseWorld,
            mouseActive: smoothMouseActive,
            pointerNdc: smoothPtrNdc,
            pointerVel,
            aspect: camera.aspect,
            selectWorld: smoothSelectWorld,
            selectActive: smoothSelectActive,
            motionEnergy: smoothMotionEnergy,
            reducedMotion,
          });
        }
      }

      // Update perimeter starfield, orbital dust, constellation arcs, environment visuals & backdrop
      nebulaDome.visible = s.showGrid && nebulaMat.opacity > 0.001;
      if (nebulaDome.visible && !reducedMotion) nebulaDome.rotation.y = simTime * 0.006;
      cyberGridGroup.visible = s.showGrid && s.environment === 'cybergrid';
      if (cyberGridGroup.visible && !reducedMotion) {
        cyberGridGroup.rotation.y = simTime * 0.035;
      }

      starField.visible = s.showGrid;
      starField.rotation.y += (smoothPtrX * 0.09 - starField.rotation.y) * Math.min(1, rawDt * 4.0);
      starField.rotation.x += (-smoothPtrY * 0.06 - starField.rotation.x) * Math.min(1, rawDt * 4.0);
      starMat.uniforms.uTime.value = simTime;
      starMat.uniforms.uOpacity.value = Math.min(1, (0.36 + s.ambientIntensity * 0.64) * s.brightness);
      starMat.uniforms.uDpr.value = dpr;
      starMat.uniforms.uDensityScale.value = densityScale;
      starMat.uniforms.uMouseActive.value = smoothMouseActive;
      starMat.uniforms.uPointerNdc.value.copy(smoothPtrNdc);
      starMat.uniforms.uPointerVel.value.copy(pointerVel);
      starMat.uniforms.uAspect.value = camera.aspect;
      starMat.uniforms.uMotion.value = smoothMotionEnergy;
      starMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;

      orbitalDustPoints.visible = s.showGrid && s.ambientDensity > 0.03;
      if (orbitalDustPoints.visible) {
        orbitalDustMat.uniforms.uTime.value = simTime;
        orbitalDustMat.uniforms.uOpacity.value = Math.min(0.88, (0.28 + s.ambientIntensity * 0.58) * s.brightness);
        orbitalDustMat.uniforms.uDpr.value = dpr;
        orbitalDustMat.uniforms.uDensityScale.value = orbitalScale;
        orbitalDustMat.uniforms.uMouseActive.value = smoothMouseActive;
        orbitalDustMat.uniforms.uPointerNdc.value.copy(smoothPtrNdc);
        orbitalDustMat.uniforms.uPointerVel.value.copy(pointerVel);
        orbitalDustMat.uniforms.uAspect.value = camera.aspect;
        orbitalDustMat.uniforms.uSelectWorld.value.copy(smoothSelectWorld);
        orbitalDustMat.uniforms.uSelectActive.value = smoothSelectActive;
        orbitalDustMat.uniforms.uMotion.value = smoothMotionEnergy;
        orbitalDustMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
        orbitalDustMat.uniforms.uIsBlackHole.value = isBH;
        orbitalDustMat.uniforms.uBlackHoleClear.value = bhClear;
      }

      arcLineSegments.visible = s.showGrid && s.ambientDensity > 0.05;
      if (arcLineSegments.visible) {
        arcLineMat.uniforms.uTime.value = simTime;
        arcLineMat.uniforms.uOpacity.value = Math.min(0.38, (0.11 + s.ambientIntensity * 0.25) * s.brightness);
        arcLineMat.uniforms.uDensityScale.value = orbitalScale;
        arcLineMat.uniforms.uSelectWorld.value.copy(smoothSelectWorld);
        arcLineMat.uniforms.uSelectActive.value = smoothSelectActive;
        arcLineMat.uniforms.uMotion.value = smoothMotionEnergy;
        arcLineMat.uniforms.uReducedMotion.value = reducedMotion ? 1.0 : 0.0;
        arcLineMat.uniforms.uIsBlackHole.value = isBH;
        arcLineMat.uniforms.uBlackHoleClear.value = bhClear;
      }

      // Update graceful curved orbital comets (visible in pure-black void & blackhole modes; zero per-frame allocations)
      const allowComets = runtimePerfScale >= 0.55 && !reducedMotion;
      const isBlackHoleMode = s.shape === 'blackhole';
      const cometBoost = isBlackHoleMode ? 1.25 : 0.78;
      const visibleComets = allowComets
        ? Math.max(isBlackHoleMode ? 3 : 2, Math.round(comets.length * s.ambientDensity))
        : 0;
      comets.forEach((c, idx) => {
        const tail = c.group.userData.tail as THREE.Line;
        const show = idx < visibleComets && s.ambientIntensity > 0.04;
        c.group.visible = show;
        tail.visible = show;
        if (!show) return;
        const headMat = (c.group.children[0] as THREE.Sprite).material;
        headMat.opacity = Math.min(1, (0.28 + s.ambientIntensity * 0.58) * s.brightness * cometBoost);
        const tailMat = tail.material as THREE.LineBasicMaterial;
        tailMat.opacity = Math.min(1, (0.22 + s.ambientIntensity * 0.52) * s.brightness * cometBoost);
        if (simDt <= 0 && c.group.position.lengthSq() > 1) return;
        const a = c.phase + simTime * c.speed;
        const cosTZ = Math.cos(c.tiltZ);
        const sinTZ = Math.sin(c.tiltZ);
        const cosTX = Math.cos(c.tiltX);
        const sinTX = Math.sin(c.tiltX);
        const rOrbit = isBlackHoleMode ? c.orbitR * 0.92 : c.orbitR * 1.15;
        const setOrbitPos = (angle: number, out: THREE.Vector3) => {
          const x0 = Math.cos(angle) * rOrbit;
          const z0 = Math.sin(angle) * rOrbit;
          const y1 = z0 * sinTX;
          const z1 = z0 * cosTX;
          out.set(x0 * cosTZ - y1 * sinTZ, x0 * sinTZ + y1 * cosTZ, z1);
        };
        setOrbitPos(a, c.group.position);
        const tp = tail.geometry.attributes.position as THREE.BufferAttribute;
        const segCount = tp.count;
        for (let k = 0; k < segCount; k++) {
          setOrbitPos(a - k * 0.026, _projVec);
          tp.setXYZ(k, _projVec.x, _projVec.y, _projVec.z);
        }
        tp.needsUpdate = true;
      });

      // Rare discreet outer-halo ambient supernova (paused when simDt == 0 or reduced perf/motion)
      if (simDt > 0 && allowComets && s.showGrid && s.ambientIntensity > 0.1 && s.ambientDensity > 0.15) {
        if (!ambNovaActive) {
          ambNovaTimer -= simDt;
          if (ambNovaTimer <= 0) {
            ambNovaActive = true;
            ambNovaProg = 0;
            const a = Math.random() * Math.PI * 2;
            const rr = 16 + Math.random() * 6;
            ambNova.position.set(Math.cos(a) * rr, (Math.random() - 0.5) * 9, Math.sin(a) * rr);
            ambNova.lookAt(camera.position);
            ambNovaTimer = 11 + Math.random() * 14 * (1.2 - s.ambientDensity * 0.5);
          }
        } else {
          ambNovaProg += simDt * 0.42;
          if (ambNovaProg >= 1) {
            ambNovaActive = false;
            ambNovaMat.opacity = 0;
          } else {
            ambNova.scale.setScalar(0.5 + ambNovaProg * 4.2);
            ambNova.lookAt(camera.position);
            ambNovaMat.opacity = Math.sin(ambNovaProg * Math.PI) * 0.32 * s.ambientIntensity;
          }
        }
      } else if (ambNovaActive && (!allowComets || reducedMotion)) {
        ambNovaActive = false;
        ambNovaMat.opacity = 0;
      }

      // Centered manual Supernova Shockwave (always plays out on user button trigger)
      const sn = supernovaStateRef.current;
      if (sn.active) {
        sn.progress += rawDt * 0.65;
        if (sn.progress >= 1) {
          sn.active = false;
          novaSphereMat.opacity = 0;
          novaRingMat.opacity = 0;
          novaLight.intensity = 0;
        } else {
          const p = sn.progress;
          const ease = 1 - Math.pow(1 - p, 3);
          novaSphere.scale.setScalar(0.4 + ease * 8.5);
          novaSphereMat.opacity = (1 - p) * (1 - p) * 0.55;
          novaRing.scale.setScalar(0.6 + ease * 13.5);
          novaRingMat.opacity = Math.sin(p * Math.PI) * 0.85;
          novaLight.intensity = (1 - p) * 18;
        }
      }

      // Smoothly morph crystal beacons (pages + distinct databases), orbital rings, starflare halos & Bezier arcs
      const pm = nodeMeshRef.current;
      const dm = dbMeshRef.current;
      const nr = nodeRingRef.current;
      const nh = nodeHaloRef.current;
      const states = nodeStatesRef.current;
      if ((pm || dm) && states.length > 0) {
        const selId = selectedIdRef.current;
        const hovId = hoveredIdRef.current;
        const focusId = hovId || selId;
        const focusKey = `${selId ?? ''}|${hovId ?? ''}`;
        const recent = recentIdsRef.current;
        const isOrbitalShape = s.shape === 'clusters' || s.shape === 'galaxy';
        const activeDragId = draggedNodeIdRef.current;
        const velMap = nodeVelocitiesRef.current;
        const springActive = activeDragId !== null || activeSpringNodeIdRef.current !== null || velMap.size > 0;
        const needsNodeUpload =
          nodeLayerDirtyRef.current ||
          simDt > 0 ||
          springActive ||
          !nodesSettledRef.current ||
          focusKey !== prevNodeFocusKey ||
          s.nodeScale !== prevNodeScaleVal ||
          isOrbitalShape !== prevIsOrbital ||
          recent !== prevRecentSet;

        let maxMovedSq = 0;
        if (needsNodeUpload) {
          nodeLayerDirtyRef.current = false;
          prevNodeFocusKey = focusKey;
          prevNodeScaleVal = s.nodeScale;
          prevIsOrbital = isOrbitalShape;
          prevRecentSet = recent;

          const neighbors = focusId ? neighborMapRef.current.get(focusId) : undefined;
          let neighborsR2: Set<string> | undefined;
          if (focusId && neighbors) {
            const cache = neighborsRank2CacheRef.current;
            if (cache.focusId !== focusId) {
              cache.focusId = focusId;
              cache.set.clear();
              for (const n1 of neighbors) {
                const sub = neighborMapRef.current.get(n1);
                if (!sub) continue;
                for (const n2 of sub) {
                  if (n2 !== focusId && !neighbors.has(n2)) cache.set.add(n2);
                }
              }
            }
            neighborsR2 = cache.set;
          }
          const dragNeighbors = activeDragId ? neighborMapRef.current.get(activeDragId) : undefined;
          const dragPull = dragActivePullRef.current;
          const hPos = nh ? (nh.geometry.attributes.position as THREE.BufferAttribute) : null;
          const hScale = nh ? (nh.geometry.attributes.aScale as THREE.BufferAttribute) : null;
          const hDim = nh ? (nh.geometry.attributes.aDim as THREE.BufferAttribute) : null;
          const pageSlotArr = pageSlotByNodeRef.current;
          const dbSlotArr = dbSlotByNodeRef.current;
          const lerpAlpha = Math.min(1, rawDt * 4.5);
          const dragFollowAlpha = Math.min(1, rawDt * 18);
          const springDt = Math.min(rawDt, 0.033);
          const SPRING_K = SCENE_PHYSICS.springK;
          const SPRING_DAMP = SCENE_PHYSICS.springDamping;

          let tetherNode: NodeAnimState | null = null;
          const tetherId = activeDragId || activeSpringNodeIdRef.current;

          for (let i = 0; i < states.length; i++) {
            const st = states[i];
            const prevX = st.cur.x;
            const prevY = st.cur.y;
            const prevZ = st.cur.z;

            if (activeDragId && st.id === activeDragId) {
              st.cur.lerp(dragGoalRef.current, dragFollowAlpha);
            } else {
              const tugFactor = dragNeighbors && dragNeighbors.has(st.id) ? SCENE_PHYSICS.neighborTugFactor : 0;
              const restX = st.target.x + dragPull.x * tugFactor;
              const restY = st.target.y + dragPull.y * tugFactor;
              const restZ = st.target.z + dragPull.z * tugFactor;
              const vel = velMap.get(st.id);
              if (vel) {
                const dx = restX - st.cur.x;
                const dy = restY - st.cur.y;
                const dz = restZ - st.cur.z;
                vel.x += (dx * SPRING_K - vel.x * SPRING_DAMP) * springDt;
                vel.y += (dy * SPRING_K - vel.y * SPRING_DAMP) * springDt;
                vel.z += (dz * SPRING_K - vel.z * SPRING_DAMP) * springDt;
                st.cur.x += vel.x * springDt;
                st.cur.y += vel.y * springDt;
                st.cur.z += vel.z * springDt;
                const distSq = dx * dx + dy * dy + dz * dz;
                if (distSq < 1e-5 && vel.lengthSq() < 1e-4) {
                  st.cur.set(restX, restY, restZ);
                  velMap.delete(st.id);
                }
              } else if (tugFactor > 0) {
                st.cur.x += (restX - st.cur.x) * Math.min(1, rawDt * 8);
                st.cur.y += (restY - st.cur.y) * Math.min(1, rawDt * 8);
                st.cur.z += (restZ - st.cur.z) * Math.min(1, rawDt * 8);
              } else {
                st.cur.lerp(st.target, lerpAlpha);
              }
            }

            if (tetherId && st.id === tetherId) {
              tetherNode = st;
            }

            const dSq =
              (st.cur.x - prevX) * (st.cur.x - prevX) +
              (st.cur.y - prevY) * (st.cur.y - prevY) +
              (st.cur.z - prevZ) * (st.cur.z - prevZ);
            if (dSq > maxMovedSq) maxMovedSq = dSq;

            const bob = Math.sin(simTime * 1.45 + st.phase) * (isOrbitalShape ? 0.042 : 0.022);
            const isFocus = st.id === selId || st.id === hovId;
            const isNeighbor = Boolean(neighbors && neighbors.has(st.id));
            const isNeighborR2 = Boolean(!isNeighbor && neighborsR2 && neighborsR2.has(st.id));
            const isRec = Boolean(recent && recent.has(st.id));
            const isDb = st.kind === 'database';
            const dimFactor =
              focusId && !isFocus && !isNeighbor && !isNeighborR2
                ? (isDb ? 0.52 : 0.34)
                : isNeighborR2
                  ? 0.86
                  : 1.0;
            const dbBoost = isDb ? 1.46 : (isOrbitalShape || isFocus ? 1.0 : 0.72);
            const gProg = growthStateRef.current.progress;
            const growthFactor =
              gProg >= 0.999 ? 1.0 : Math.max(0, Math.min(1, (gProg - st.chronoFrac * 0.85) / 0.15));
            const growthEase = growthFactor * growthFactor * (3 - 2 * growthFactor);
            const scale =
              st.baseScale *
              s.nodeScale *
              dbBoost *
              (isFocus ? 1.78 : isNeighbor ? 1.42 : isNeighborR2 ? 1.18 : isRec ? 1.28 : 1.0) *
              dimFactor *
              growthEase;

            _tmpObj.position.set(st.cur.x, st.cur.y + bob, st.cur.z);
            _tmpObj.rotation.set(0, 0, 0);
            _tmpObj.scale.setScalar(scale * 0.72);
            _tmpObj.updateMatrix();
            if (isDb && dm) {
              const slot = dbSlotArr[i];
              if (slot !== undefined && slot >= 0) dm.setMatrixAt(slot, _tmpObj.matrix);
            } else if (pm) {
              const slot = pageSlotArr[i];
              if (slot !== undefined && slot >= 0) pm.setMatrixAt(slot, _tmpObj.matrix);
            }

            if (nr) {
              const showRing = isOrbitalShape || isDb || isFocus || isNeighbor || st.id === activeDragId;
              if (showRing) {
                _tmpRingObj.position.set(st.cur.x, st.cur.y + bob, st.cur.z);
                const ringSpin = isFocus ? 1.8 : isDb ? 0.95 : 0.6;
                _tmpRingObj.rotation.set(
                  st.phase * 0.8 + Math.sin(simTime * 0.5 + st.phase) * 0.35,
                  simTime * ringSpin + st.phase,
                  st.phase * 0.5
                );
                _tmpRingObj.scale.setScalar(scale * (isDb ? 1.34 : isFocus ? 1.42 : isNeighbor ? 1.22 : 1.05));
              } else {
                _tmpRingObj.position.set(st.cur.x, st.cur.y + bob, st.cur.z);
                _tmpRingObj.scale.setScalar(0);
              }
              _tmpRingObj.updateMatrix();
              nr.setMatrixAt(i, _tmpRingObj.matrix);
            }

            if (hPos && hScale && hDim) {
              hPos.setXYZ(i, st.cur.x, st.cur.y + bob, st.cur.z);
              const degGlowBoost = 1.0 + Math.min(0.65, Math.log1p(Math.max(0, st.degree)) * 0.22);
              const haloMult = isFocus ? 2.75 : isNeighbor ? 1.98 : isRec ? 1.72 : (isOrbitalShape || isDb ? 1.48 : 1.08);
              hScale.setX(i, scale * (isDb ? 1.78 : 1.12) * haloMult * degGlowBoost);
              hDim.setX(i, focusId && !isFocus && !isNeighbor ? 0.34 : 1.0);
            }
          }

          // Update elastic tension tether line + anchor ring feedback
          if (tetherNode) {
            const stretch = tetherNode.cur.distanceTo(tetherNode.target);
            const tension = Math.min(1, stretch / MAX_PULL_DIST);
            if (stretch > 0.035) {
              const tAttr = tetherGeo.attributes.position as THREE.BufferAttribute;
              tAttr.setXYZ(0, tetherNode.target.x, tetherNode.target.y, tetherNode.target.z);
              tAttr.setXYZ(1, tetherNode.cur.x, tetherNode.cur.y, tetherNode.cur.z);
              tAttr.needsUpdate = true;
              _tetherColor.copy(tetherNode.color).lerp(_tetherWhite, 0.25 + tension * 0.55);
              tetherMat.color.copy(_tetherColor);
              tetherMat.opacity = 0.28 + tension * 0.58;
              dragTetherLine.visible = true;

              dragAnchorRing.position.copy(tetherNode.target);
              dragAnchorRing.lookAt(camera.position);
              dragAnchorRing.scale.setScalar(0.8 + tension * 0.75);
              anchorRingMat.color.copy(_tetherColor);
              anchorRingMat.opacity = 0.25 + tension * 0.5;
              dragAnchorRing.visible = true;
            } else {
              dragTetherLine.visible = false;
              dragAnchorRing.visible = false;
              if (!activeDragId && !velMap.has(tetherNode.id)) {
                activeSpringNodeIdRef.current = null;
              }
            }
          } else {
            dragTetherLine.visible = false;
            dragAnchorRing.visible = false;
            if (!activeDragId) activeSpringNodeIdRef.current = null;
          }

          nodesSettledRef.current = maxMovedSq <= 1e-7 && !activeDragId && velMap.size === 0;
          if (pm) pm.instanceMatrix.needsUpdate = true;
          if (dm) dm.instanceMatrix.needsUpdate = true;
          if (nr) nr.instanceMatrix.needsUpdate = true;
          if (nh && hPos && hScale && hDim) {
            hPos.needsUpdate = true;
            hScale.needsUpdate = true;
            hDim.needsUpdate = true;
          }
        }

        if (nh) {
          const hMat = nh.material as THREE.ShaderMaterial;
          hMat.uniforms.uTime.value = simTime;
          hMat.uniforms.uGlow.value = (0.64 + s.glowIntensity * 0.78) * s.brightness;
          hMat.uniforms.uDpr.value = dpr;
        }

        const positionsMoved = edgesDirtyRef.current || maxMovedSq > 1e-7;
        edgesDirtyRef.current = false;
        if (positionsMoved) {
          edgeLinesRef.current.posStale = true;
        }

        const focusIdx = focusId ? (nodeIdxByIdRef.current.get(focusId) ?? -1) : -1;
        const stepIn = Math.min(1, rawDt * 7.5);
        const stepOut = Math.min(1, rawDt * 11.0);

        const unifiedObj = edgeLinesRef.current.unified;
        const allPairs = edgeLinesRef.current.pairs;
        if (unifiedObj && allPairs.length > 0) {
          const reveals = edgeLinesRef.current.reveals;
          const dirs = edgeLinesRef.current.dirs;
          const kinds = edgeLinesRef.current.kinds;
          let revealDirty = false;
          for (let i = 0; i < allPairs.length; i++) {
            const [ia, ib] = allPairs[i];
            const hitA = focusIdx >= 0 && ia === focusIdx;
            const hitB = focusIdx >= 0 && ib === focusIdx;
            const isConn = hitA || hitB;
            if (hitA) dirs[i] = 1;
            else if (hitB) dirs[i] = -1;
            const target = isConn ? 1 : 0;
            const prev = reveals[i];
            let next = prev + (target - prev) * (isConn ? stepIn : stepOut);
            if (!isConn && next < 0.004) next = 0;
            else if (isConn && next > 0.997) next = 1;
            if (next !== prev) {
              reveals[i] = next;
              revealDirty = true;
            }
          }
          unifiedObj.visible = s.showConnections && allPairs.length > 0;

          if (revealDirty) {
            const rAttr = unifiedObj.geometry.attributes.aReveal as THREE.BufferAttribute;
            const arr = rAttr.array as Float32Array;
            for (let i = 0; i < allPairs.length; i++) {
              const p = reveals[i];
              const d = dirs[i] || 1;
              const start = i * ARC_SEGMENTS * 4;
              const end = start + ARC_SEGMENTS * 4;
              for (let j = start; j < end; j += 2) {
                arr[j] = p;
                arr[j + 1] = d;
              }
            }
            rAttr.needsUpdate = true;
          }

          if (edgeLinesRef.current.posStale) {
            edgeLinesRef.current.posStale = false;
            const attr = unifiedObj.geometry.attributes.position as THREE.BufferAttribute;
            for (let i = 0; i < allPairs.length; i++) {
              const [ia, ib] = allPairs[i];
              const na = states[ia];
              const nb = states[ib];
              if (!na || !nb) continue;
              const arcLiftRatio = kinds[i] === 1 ? 0.18 : 0.28;
              _midVec.addVectors(na.cur, nb.cur).multiplyScalar(0.5);
              const dist = na.cur.distanceTo(nb.cur);
              _ctrlVec.copy(_midVec);
              const lift = Math.min(1.4, dist * arcLiftRatio);
              if (_ctrlVec.lengthSq() > 0.01) {
                _dirVec.copy(_ctrlVec).normalize();
                _ctrlVec.addScaledVector(_dirVec, lift);
              } else {
                _ctrlVec.y += lift;
              }
              for (let k = 0; k < ARC_SEGMENTS; k++) {
                const t0 = k / ARC_SEGMENTS;
                const t1 = (k + 1) / ARC_SEGMENTS;
                const base = (i * ARC_SEGMENTS + k) * 2;
                const omt0 = 1 - t0;
                _arcVec.set(
                  omt0 * omt0 * na.cur.x + 2 * omt0 * t0 * _ctrlVec.x + t0 * t0 * nb.cur.x,
                  omt0 * omt0 * na.cur.y + 2 * omt0 * t0 * _ctrlVec.y + t0 * t0 * nb.cur.y,
                  omt0 * omt0 * na.cur.z + 2 * omt0 * t0 * _ctrlVec.z + t0 * t0 * nb.cur.z
                );
                attr.setXYZ(base, _arcVec.x, _arcVec.y, _arcVec.z);
                const omt1 = 1 - t1;
                _arcVec.set(
                  omt1 * omt1 * na.cur.x + 2 * omt1 * t1 * _ctrlVec.x + t1 * t1 * nb.cur.x,
                  omt1 * omt1 * na.cur.y + 2 * omt1 * t1 * _ctrlVec.y + t1 * t1 * nb.cur.y,
                  omt1 * omt1 * na.cur.z + 2 * omt1 * t1 * _ctrlVec.z + t1 * t1 * nb.cur.z
                );
                attr.setXYZ(base + 1, _arcVec.x, _arcVec.y, _arcVec.z);
              }
            }
            attr.needsUpdate = true;
          }

          const growthEdgeAlpha =
            growthStateRef.current.progress >= 0.999
              ? 1.0
              : Math.max(0.08, Math.min(1.0, (growthStateRef.current.progress - 0.12) / 0.88));
          const restDim = (focusIdx >= 0 ? 0.22 : 1.0) * growthEdgeAlpha;
          const mat = unifiedObj.material as THREE.ShaderMaterial;
          mat.uniforms.uTime.value = reducedMotion ? 0 : hoverPulseTime;
          mat.uniforms.uOpacityExp.value = Math.max(0.35, s.explicitEdgeOpacity) * 0.98 * s.brightness * growthEdgeAlpha;
          mat.uniforms.uOpacityCmp.value = Math.max(0.28, s.computedEdgeOpacity) * 0.74 * s.brightness * growthEdgeAlpha;
          mat.uniforms.uRestExp.value = Math.min(0.75, s.explicitEdgeOpacity * 0.56 * s.brightness) * restDim;
          mat.uniforms.uRestCmp.value = Math.min(0.45, s.computedEdgeOpacity * 0.52 * s.brightness) * restDim;
          if (mat.uniforms.uSupernovaProg) {
            mat.uniforms.uSupernovaProg.value = supernovaStateRef.current.active ? supernovaStateRef.current.progress : -1.0;
          }
        }

        // Drive GPU flow animation on Global Correlation inter-domain arcs (1 single draw call!)
        const corrObj = corrArcsRef.current;
        if (corrObj) {
          corrObj.visible = Boolean(s.showCorrelations && s.showConnections);
          if (corrObj.visible) {
            const cMat = corrObj.material as THREE.ShaderMaterial;
            cMat.uniforms.uTime.value = reducedMotion ? 0 : hoverPulseTime;
            cMat.uniforms.uOpacity.value = Math.min(1, (0.42 + s.glowIntensity * 0.52) * s.brightness);
          }
        }
      }

      // Throttled pointer picking for hover feedback (direct raycast + crisp screen-space star-orb assist)
      if ((pm || dm) && pointerInside && ((pointerMoved && now - lastPickAt > 28) || now - lastPickAt > 110)) {
        lastPickAt = now;
        pointerMoved = false;
        const hitNode = pickNodeAtPointer();
        if (hitNode && hoveredIdRef.current !== hitNode.id) {
          hoveredIdRef.current = hitNode.id;
          canvas.style.cursor = 'pointer';
          onHoverRef.current({
            id: hitNode.id,
            label: hitNode.label,
            domainLabel: hitNode.domainLabel,
            domainColor: hitNode.domainColor,
            kind: hitNode.kind,
            degree: hitNode.degree,
          });
        } else if (!hitNode && hoveredIdRef.current !== null) {
          hoveredIdRef.current = null;
          canvas.style.cursor = 'grab';
          onHoverRef.current(null);
        }
      }

      // Direct hardware-MSAA native WebGL render (100-120 FPS + 4K sharp pixels!)
      renderer.render(scene, camera);

      // Update clean borderless cosmic DOM labels (including connected neighbors when hovering a star-orb!)
      const lCont = labelContainerRef.current;
      if (lCont && states.length > 0) {
        const vw = viewportSizeRef.current.w;
        const vh = viewportSizeRef.current.h;
        const lMode = s.labelMode;
        const selId = selectedIdRef.current;
        const hovId = hoveredIdRef.current;
        const focusId = hovId || selId;
        const activeNeighbors = focusId ? neighborMapRef.current.get(focusId) : undefined;
        const labelCache = labelStateCacheRef.current;

        for (let i = 0; i < states.length; i++) {
          const st = states[i];
          const el = labelRefs.current.get(st.id);
          if (!el) continue;

          const isFocusNode = st.id === hovId || st.id === selId;
          const isLinkedNeighbor = Boolean(activeNeighbors && activeNeighbors.has(st.id));
          const shouldShow =
            lMode === 'always' ||
            (lMode === 'auto' && (st.kind === 'database' || st.degree >= 2)) ||
            (lMode !== 'hidden' && (isFocusNode || isLinkedNeighbor));

          let cached = labelCache.get(st.id);
          if (!cached) {
            cached = { op: '0', sx: -9999, sy: -9999 };
            labelCache.set(st.id, cached);
          }

          if (!shouldShow) {
            if (cached.op !== '0') {
              el.style.opacity = '0';
              cached.op = '0';
            }
            continue;
          }

          _projVec.copy(st.cur);
          _projVec.project(camera);
          if (_projVec.z > 1 || _projVec.z < -1) {
            if (cached.op !== '0') {
              el.style.opacity = '0';
              cached.op = '0';
            }
            continue;
          }
          const sx = (_projVec.x * 0.5 + 0.5) * vw;
          const sy = (-_projVec.y * 0.5 + 0.5) * vh;
          if (Math.abs(sx - cached.sx) > 0.35 || Math.abs(sy - cached.sy) > 0.35) {
            el.style.transform = `translate3d(${sx.toFixed(1)}px, ${(sy - 13).toFixed(1)}px, 0) translate(-50%, -100%)`;
            cached.sx = sx;
            cached.sy = sy;
          }
          const nextOp = isFocusNode
            ? '1'
            : isLinkedNeighbor
              ? '0.94'
              : focusId
                ? '0.32'
                : st.kind === 'database'
                  ? st.matchesSearch
                    ? '0.96'
                    : '0.32'
                  : st.matchesSearch
                    ? '0.86'
                    : '0.25';
          if (cached.op !== nextOp) {
            el.style.opacity = nextOp;
            cached.op = nextOp;
          }
        }

        // Update discrete domain cluster centroid tags (zero per-frame allocations)
        const clusters = preparedClustersRef.current;
        const clusterCache = clusterStateCacheRef.current;
        const hideClusters = lMode === 'hidden' || Boolean(hovId || selId);
        for (let i = 0; i < clusters.length; i++) {
          const cl = clusters[i];
          const el = clusterRefs.current.get(cl.id);
          if (!el) continue;
          let cached = clusterCache.get(cl.id);
          if (!cached) {
            cached = { op: '0', sx: -9999, sy: -9999 };
            clusterCache.set(cl.id, cached);
          }
          if (hideClusters) {
            if (cached.op !== '0') {
              el.style.opacity = '0';
              cached.op = '0';
            }
            continue;
          }
          _projVec.copy(cl.centroid);
          _projVec.project(camera);
          if (_projVec.z > 1 || _projVec.z < -1) {
            if (cached.op !== '0') {
              el.style.opacity = '0';
              cached.op = '0';
            }
            continue;
          }
          const sx = (_projVec.x * 0.5 + 0.5) * vw;
          const sy = (-_projVec.y * 0.5 + 0.5) * vh;
          if (Math.abs(sx - cached.sx) > 0.5 || Math.abs(sy - cached.sy) > 0.5) {
            el.style.transform = `translate3d(${sx.toFixed(1)}px, ${(sy - 18).toFixed(1)}px, 0) translate(-12%, -100%)`;
            cached.sx = sx;
            cached.sy = sy;
          }
          if (cached.op !== '0.9') {
            el.style.opacity = '0.9';
            cached.op = '0.9';
          }
        }
      }

      // Discreet « Accueil » label positioned cleanly just beneath the Black Hole event horizon (zero allocations)
      const hEl = homeLabelRef.current;
      if (hEl) {
        const hCache = homeLabelCacheRef.current;
        if (s.shape !== 'blackhole') {
          if (hCache.op !== '0') {
            hEl.style.opacity = '0';
            hCache.op = '0';
          }
        } else {
          _projVec.set(0, -1.78, 0).project(camera);
          if (_projVec.z > 1 || _projVec.z < -1) {
            if (hCache.op !== '0') {
              hEl.style.opacity = '0';
              hCache.op = '0';
            }
          } else {
            const sx = (_projVec.x * 0.5 + 0.5) * viewportSizeRef.current.w;
            const sy = (-_projVec.y * 0.5 + 0.5) * viewportSizeRef.current.h;
            if (Math.abs(sx - hCache.sx) > 0.35 || Math.abs(sy - hCache.sy) > 0.35) {
              hEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, 0)`;
              hCache.sx = sx;
              hCache.sy = sy;
            }
            if (hCache.op !== '1') {
              hEl.style.opacity = '1';
              hCache.op = '1';
            }
          }
        }
      }

      afterDraw(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      reducedMedia?.removeEventListener?.('change', onReducedMotionChange);
      controls.removeEventListener('start', onControlsStart);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      canvas.removeEventListener('dblclick', onDoubleClick);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      controls.dispose();
      heroRef.current?.dispose();
      heroRef.current = null;
      if (nodeMeshRef.current) {
        nodeMeshRef.current.geometry.dispose();
        (nodeMeshRef.current.material as THREE.Material).dispose();
        nodeMeshRef.current = null;
      }
      if (dbMeshRef.current) {
        dbMeshRef.current.geometry.dispose();
        (dbMeshRef.current.material as THREE.Material).dispose();
        dbMeshRef.current = null;
      }
      if (nodeRingRef.current) {
        nodeRingRef.current.geometry.dispose();
        (nodeRingRef.current.material as THREE.Material).dispose();
        nodeRingRef.current = null;
      }
      if (nodeHaloRef.current) {
        nodeHaloRef.current.geometry.dispose();
        (nodeHaloRef.current.material as THREE.Material).dispose();
        nodeHaloRef.current = null;
      }
      if (edgeLinesRef.current.unified) {
        edgeLinesRef.current.unified.geometry.dispose();
        (edgeLinesRef.current.unified.material as THREE.Material).dispose();
      }
      if (corrArcsRef.current) {
        corrArcsRef.current.geometry.dispose();
        (corrArcsRef.current.material as THREE.Material).dispose();
        corrArcsRef.current = null;
      }
      edgeLinesRef.current = {
        unified: null,
        pairs: [],
        kinds: new Uint8Array(0),
        reveals: new Float32Array(0),
        dirs: new Int8Array(0),
        posStale: true,
      };
      nebulaGeo.dispose();
      nebulaMat.map?.dispose();
      nebulaMat.dispose();
      nebulaMatRef.current = null;
      cyberGridHelper.geometry.dispose();
      gridHelperMats.forEach((m) => m.dispose());
      cyberRingsGeo.forEach((g) => g.dispose());
      cyberRingMat.dispose();
      envVisualsRef.current = null;
      starGeo.dispose();
      starMat.dispose();
      orbitalDustGeo.dispose();
      orbitalDustMat.dispose();
      arcLineGeo.dispose();
      arcLineMat.dispose();
      softDiscTex.dispose();
      comets.forEach((c) => {
        const t = c.group.userData.tail as THREE.Line;
        t.geometry.dispose();
        (t.material as THREE.Material).dispose();
        ((c.group.children[0] as THREE.Sprite).material as THREE.Material).dispose();
      });
      ambNova.geometry.dispose();
      ambNovaMat.dispose();
      tetherGeo.dispose();
      tetherMat.dispose();
      anchorRingGeo.dispose();
      anchorRingMat.dispose();
      novaSphere.geometry.dispose();
      novaSphereMat.dispose();
      novaRing.geometry.dispose();
      novaRingMat.dispose();
      envRT?.dispose();
      pmrem?.dispose();
      morphBridge.dispose();
      morphBridgeRef.current = null;
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
    };
    // Rebuild renderer only when quality tier changes (shape/theme/style hot-swap cleanly below!)
  }, [settings.qualityTier]);

  // Hot-swap hero 3D model with smooth, retargetable GPU particle morph when shape/subtype changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const prevHero = heroRef.current;
    const nextHeroKey = `${settings.shape}|${settings.blackHoleStyle}|${settings.atomStyle}|${settings.dnaStyle}|${settings.planetStyle}|${settings.galaxyStyle}|${settings.portalStyle}|${settings.torusStyle}|${settings.crystalStyle}|${settings.waveStyle}|${settings.constellationStyle}`;
    const shouldMorph = Boolean(prevHero && prevHeroKeyRef.current && prevHeroKeyRef.current !== nextHeroKey);

    const palette = resolveScenePalette(settings.theme, settings.environment, {
      customAccentColor: settings.customAccentColor,
      customEdgeColor: settings.customEdgeColor,
    });
    const hotBudget = resolveAdaptiveParticleBudget(
      tierRef.current.id,
      settings.ambientDensity,
      settings.shape,
      viewportSizeRef.current.w < 768,
      1.0,
      prefersReducedRef.current
    );
    const next = buildHeroModel({
      shape: settings.shape,
      blackHoleStyle: settings.blackHoleStyle,
      atomStyle: settings.atomStyle,
      dnaStyle: settings.dnaStyle,
      planetStyle: settings.planetStyle,
      galaxyStyle: settings.galaxyStyle,
      portalStyle: settings.portalStyle,
      torusStyle: settings.torusStyle,
      crystalStyle: settings.crystalStyle,
      waveStyle: settings.waveStyle,
      constellationStyle: settings.constellationStyle,
      stops: palette.stops,
      accent: palette.accent,
      texSize: tierRef.current.texSize,
      anisotropy: tierRef.current.anisotropy,
      particleMultiplier: tierRef.current.particleMultiplier,
      particleKeepDensity: hotBudget.shapeKeepDensity,
      detailSegments: tierRef.current.detailSegments,
      showStructure: settings.showStructure,
    });

    if (shouldMorph && morphBridgeRef.current && prevHero) {
      morphBridgeRef.current.retarget(
        prevHero.group,
        next.group,
        settings.shape === 'blackhole',
        prefersReducedRef.current
      );
    }

    if (prevHero) {
      scene.remove(prevHero.group);
      prevHero.dispose();
      heroRef.current = null;
    }

    next.group.visible = settings.showStructure;
    scene.add(next.group);
    heroRef.current = next;
    prevHeroKeyRef.current = nextHeroKey;

    if (prevShapeRef.current !== settings.shape) {
      focusPanTargetRef.current = null;
      camTargetGoalRef.current = { dist: next.defaultDistance, pitch: next.defaultPitch, y: next.centerY };
      prevShapeRef.current = settings.shape;
    }
    onMetaRef.current?.({
      isScientific: next.isScientific,
      caption: next.caption,
      activeTier: tierRef.current.id,
    });
  }, [
    settings.shape,
    settings.blackHoleStyle,
    settings.atomStyle,
    settings.dnaStyle,
    settings.planetStyle,
    settings.galaxyStyle,
    settings.portalStyle,
    settings.torusStyle,
    settings.crystalStyle,
    settings.waveStyle,
    settings.constellationStyle,
    settings.theme,
    settings.customAccentColor,
    settings.customEdgeColor,
    settings.qualityTier,
  ]);

  // Update environment lighting, stars, comets, cybergrid/warp accents & horizon-matched fog dynamically
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const palette = resolveScenePalette(settings.theme, settings.environment, {
      customAccentColor: settings.customAccentColor,
      customEdgeColor: settings.customEdgeColor,
    });
    const cfg = palette.backdrop;
    scene.background = new THREE.Color(cfg.bg);
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.set(cfg.fogColor);
      scene.fog.density = cfg.fogDensity;
    }
    if (lightsRef.current) {
      lightsRef.current.key.color.set(cfg.keyColor);
      lightsRef.current.rim.color.set(cfg.rimColor);
    }
    if (nebulaMatRef.current) {
      nebulaMatRef.current.map?.dispose();
      nebulaMatRef.current.map = createNebulaBackdropTexture(
        palette.stops[0] || palette.accent,
        palette.stops[2] || palette.accent
      );
      nebulaMatRef.current.opacity = cfg.nebulaOpacity;
      nebulaMatRef.current.needsUpdate = true;
    }
    const ev = envVisualsRef.current;
    if (ev) {
      const colAttr = ev.starGeo.attributes.color as THREE.BufferAttribute;
      const tints = ev.starTints;
      for (let i = 0; i < tints.length; i++) {
        const ti = tints[i];
        _tmpColor.set(
          ti === 0
            ? palette.starTintA
            : ti === 1
              ? palette.starTintB
              : ti === 2
                ? palette.starTintC
                : '#f8fafc'
        );
        colAttr.setXYZ(i, _tmpColor.r, _tmpColor.g, _tmpColor.b);
      }
      colAttr.needsUpdate = true;

      const dustColAttr = ev.orbitalDustGeo.attributes.color as THREE.BufferAttribute;
      const dTints = ev.orbitalDustTints;
      for (let i = 0; i < dTints.length; i++) {
        const ti = dTints[i];
        _tmpColor.set(
          ti === 0 ? palette.dustTintA : ti === 1 ? palette.dustTintB : palette.dustTintC
        );
        dustColAttr.setXYZ(i, _tmpColor.r, _tmpColor.g, _tmpColor.b);
      }
      dustColAttr.needsUpdate = true;

      const arcColAttr = ev.arcLineGeo.attributes.color as THREE.BufferAttribute;
      const arcTints = ev.arcLineTints;
      const segsPerItem = 5;
      for (let i = 0; i < arcTints.length; i++) {
        const ti = arcTints[i];
        _tmpColor.set(
          ti === 0 ? palette.constellationTint : ti === 1 ? palette.dustTintB : palette.dustTintA
        );
        const baseV = i * segsPerItem * 2;
        for (let k = 0; k < segsPerItem * 2; k++) {
          arcColAttr.setXYZ(baseV + k, _tmpColor.r, _tmpColor.g, _tmpColor.b);
        }
      }
      arcColAttr.needsUpdate = true;

      ev.comets.forEach((c, idx) => {
        const headHex = idx % 2 === 0 ? palette.cometHeadA : palette.cometHeadB;
        const tailHex = idx % 2 === 0 ? palette.cometTailA : palette.cometTailB;
        const headMat = (c.group.children[0] as THREE.Sprite).material;
        headMat.color.set(headHex);
        const tail = c.group.userData.tail as THREE.Line;
        const cAttr = tail.geometry.attributes.color as THREE.BufferAttribute | undefined;
        if (cAttr) {
          const hCol = _tmpColor.set(headHex);
          const tCol = new THREE.Color(tailHex);
          const mixCol = new THREE.Color();
          const n = cAttr.count;
          for (let k = 0; k < n; k++) {
            const fade = Math.pow(1 - k / Math.max(1, n - 1), 1.85);
            mixCol.copy(tCol).lerp(hCol, Math.pow(1 - k / Math.max(1, n - 1), 3.0));
            cAttr.setXYZ(k, mixCol.r * fade, mixCol.g * fade, mixCol.b * fade);
          }
          cAttr.needsUpdate = true;
        }
      });
      ev.ambNovaMat.color.set(palette.novaPrimary);
      ev.novaSphereMat.color.set(palette.novaPrimary);
      ev.novaRingMat.color.set(palette.novaRing);
      const gridMats = Array.isArray(ev.cyberGridHelper.material)
        ? ev.cyberGridHelper.material
        : [ev.cyberGridHelper.material];
      gridMats.forEach((m) => {
        if ('color' in m && m.color instanceof THREE.Color) {
          m.color.set(cfg.gridColor);
        }
      });
      ev.cyberRingMat.color.set(cfg.gridColor);
      ev.cyberGridGroup.visible = settings.showGrid && settings.environment === 'cybergrid';
    }
  }, [settings.environment, settings.theme, settings.customAccentColor, settings.customEdgeColor, settings.showGrid]);

  // Smoothly frame camera focus onto selected/searched node (retargetable + honors reduced-motion)
  useEffect(() => {
    if (!selectedNodeId) {
      focusPanTargetRef.current = null;
      return;
    }
    if (draggedNodeIdRef.current === selectedNodeId) return;
    const found = nodeStatesRef.current.find((n) => n.id === selectedNodeId);
    if (!found) return;
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    const curDist = cam && ctrl ? cam.position.distanceTo(ctrl.target) : heroRef.current?.defaultDistance || 10.6;
    const goal = computeCameraFocusGoal(
      { x: found.target.x, y: found.target.y, z: found.target.z },
      curDist,
      heroRef.current?.defaultDistance || 10.6,
      prefersReducedRef.current
    );
    // Cancel any competing reset/shape-frame goal so search focus always wins cleanly
    camTargetGoalRef.current = null;
    cinemaStateRef.current.active = false;
    if (goal.instant && cam && ctrl) {
      const dir = cam.position.clone().sub(ctrl.target);
      if (dir.lengthSq() < 1e-4) dir.set(0, 0.25, 1);
      dir.normalize().multiplyScalar(goal.dist);
      ctrl.target.set(goal.target.x, goal.target.y, goal.target.z);
      cam.position.copy(ctrl.target).add(dir);
      focusPanTargetRef.current = null;
    } else {
      focusPanTargetRef.current = {
        target: new THREE.Vector3(goal.target.x, goal.target.y, goal.target.z),
        dist: goal.dist,
      };
    }
  }, [selectedNodeId, focusNodeSeq]);

  // Imperative signals: Reset, Zoom, Supernova, Cinema Tour
  useEffect(() => {
    if (resetSignal > 0 && heroRef.current) {
      cinemaStateRef.current.active = false;
      focusPanTargetRef.current = null;
      camTargetGoalRef.current = {
        x: 0,
        z: 0,
        dist: heroRef.current.defaultDistance,
        pitch: heroRef.current.defaultPitch,
        y: heroRef.current.centerY,
      };
    }
  }, [resetSignal]);

  useEffect(() => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl || zoomSignal.seq === 0) return;
    const factor = zoomSignal.dir === 'in' ? 0.8 : 1.24;
    const dir = cam.position.clone().sub(ctrl.target);
    const nextLen = Math.min(SCENE_PHYSICS.maxZoomWorld, Math.max(SCENE_PHYSICS.minZoomWorld, dir.length() * factor));
    cam.position.copy(ctrl.target).add(dir.normalize().multiplyScalar(nextLen));
  }, [zoomSignal]);

  useEffect(() => {
    if (supernovaSignal > 0) {
      supernovaStateRef.current = { active: true, progress: 0 };
    }
  }, [supernovaSignal]);

  useEffect(() => {
    if (cinemaSignal > 0) {
      cinemaStateRef.current = { active: !cinemaStateRef.current.active, t: 0 };
    }
  }, [cinemaSignal]);

  useEffect(() => {
    if (growSeq > 0) {
      if (prefersReducedRef.current) {
        growthStateRef.current = { active: false, progress: 1.0 };
      } else {
        growthStateRef.current = { active: true, progress: 0.0 };
      }
      nodeLayerDirtyRef.current = true;
    }
  }, [growSeq]);

  // Graceful fallback to the existing 2D Canvas Particle Engine if WebGL fails
  if (webglFailed) {
    return <OrbitGraph3D {...props} />;
  }

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* Isolated WebGL mount (zero React overlays or backdrop-filter inside) */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" aria-label="Scène 3D interactive Knowledge Universe" />

      {/* Discrete domain cluster labels (zero React re-renders per frame) */}
      <ClusterLabelsOverlay clusters={preparedClusters} clusterRefs={clusterRefs} />

      {/* Clean terminal monospace node labels (memoized for zero React lag) */}
      <NodeLabelsOverlay
        nodes={preparedNodes}
        labelSize={settings.labelSize}
        containerRef={labelContainerRef}
        labelRefs={labelRefs}
      />

      {/* Discreet « Accueil » core label displayed just beneath Gargantua / Black Hole event horizon */}
      <div
        ref={homeLabelRef}
        aria-hidden={settings.shape !== 'blackhole'}
        style={{ opacity: 0, willChange: 'transform, opacity' }}
        className="pointer-events-none absolute top-0 left-0 z-10 select-none rounded-none border border-[#262626] bg-black/85 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.22em] text-[#e5e5e5]"
      >
        Accueil
      </div>
    </div>
  );
});
