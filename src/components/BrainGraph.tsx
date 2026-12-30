import { useEffect, useMemo, useRef, useState } from 'react';
import Graph from 'graphology';
import forceAtlas2 from 'graphology-layout-forceatlas2';
import Sigma, { DEFAULT_STYLES } from 'sigma';
import {
  Brain,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Compass,
  Eye,
  EyeOff,
  Globe,
  Maximize2,
  Minus,
  Orbit,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  UNCLASSIFIED_DOMAIN,
  type DomainConfig,
  type EdgeCategory,
  type UniverseEdge,
  type UniverseNode,
} from '../types/universe.ts';
import { resolveNodeDomain } from '../lib/domains.ts';
import { computeGlobalCorrelations } from '../lib/correlations.ts';
import { classifyNodeBucket } from '../lib/localMemories.ts';
import {
  ALL_THEME_ORDER,
  ATOM_STYLE_LABELS,
  ATOM_STYLE_ORDER,
  BLACK_HOLE_LABELS,
  BLACK_HOLE_ORDER,
  CONSTELLATION_STYLE_LABELS,
  CONSTELLATION_STYLE_ORDER,
  CRYSTAL_STYLE_LABELS,
  CRYSTAL_STYLE_ORDER,
  DNA_STYLE_LABELS,
  DNA_STYLE_ORDER,
  GALAXY_STYLE_LABELS,
  GALAXY_STYLE_ORDER,
  GRAPH_THEMES,
  PLANET_STYLE_LABELS,
  PLANET_STYLE_ORDER,
  PORTAL_STYLE_LABELS,
  PORTAL_STYLE_ORDER,
  SHAPE_CATEGORIES,
  SHAPE_LABELS,
  SHOWCASE_THEME_ORDER,
  SPACE_ENVIRONMENTS,
  SPACE_ENVIRONMENT_ORDER,
  TORUS_STYLE_LABELS,
  TORUS_STYLE_ORDER,
  WAVE_STYLE_LABELS,
  WAVE_STYLE_ORDER,
  getCategoryForShape,
  type GraphLabelMode,
  type GraphShapeMode,
  type GraphVisualSettings,
  type QualityTier,
  type ShapeCategoryId,
} from '../lib/graphSettings.ts';
import { UniverseEngine3D } from './UniverseEngine3D.tsx';
import { GraphCustomizer } from './GraphCustomizer.tsx';

interface BrainGraphProps {
  nodes: UniverseNode[];
  edges: UniverseEdge[];
  domains: DomainConfig[];
  selectedDomainIds: string[] | null;
  visibleEdgeCategories: Record<EdgeCategory, boolean>;
  selectedNodeId: string | null;
  focusNodeSeq?: number;
  searchQuery: string;
  settings: GraphVisualSettings;
  recentNodeIds?: Set<string>;
  recentSyncSeq?: number;
  growSeq?: number;
  cinemaSeq?: number;
  supernovaSeq?: number;
  showOrphans?: boolean;
  onToggleOrphans?: () => void;
  settingsPanelOpen?: boolean;
  studioOpen?: boolean;
  onCloseSettingsPanel?: () => void;
  onOpenStudio?: () => void;
  onCloseStudio?: () => void;
  onChangeSearchQuery?: (q: string) => void;
  onChangeSettings: (patch: Partial<GraphVisualSettings>) => void;
  onSelectNode: (nodeId: string | null) => void;
  onResetFilters?: () => void;
}

interface NodeAttr {
  x: number;
  y: number;
  size: number;
  color: string;
  label: string;
  domainId: string;
  domainLabel: string;
  kind: 'page' | 'database';
  degree: number;
}

interface EdgeAttr {
  size: number;
  color: string;
  category: EdgeCategory;
  origin: string;
  label: string;
}

interface HoverInfo {
  id: string;
  label: string;
  domainLabel: string;
  domainColor: string;
  kind: 'page' | 'database';
  degree: number;
}

export function BrainGraph({
  nodes,
  edges,
  domains,
  selectedDomainIds,
  visibleEdgeCategories,
  selectedNodeId,
  focusNodeSeq = 0,
  searchQuery,
  settings,
  recentNodeIds,
  recentSyncSeq = 0,
  growSeq = 0,
  cinemaSeq = 0,
  supernovaSeq = 0,
  showOrphans = true,
  onToggleOrphans,
  settingsPanelOpen = false,
  studioOpen,
  onCloseSettingsPanel,
  onOpenStudio,
  onCloseStudio,
  onChangeSearchQuery,
  onChangeSettings,
  onSelectNode,
  onResetFilters,
}: BrainGraphProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlaySizeRef = useRef({ width: 1, height: 1, dpr: 1, cw: 1, ch: 1 });
  const shapeMenuRef = useRef<HTMLDivElement | null>(null);
  const envMenuRef = useRef<HTMLDivElement | null>(null);
  const sigmaRef = useRef<Sigma<NodeAttr, EdgeAttr> | null>(null);
  const graphRef = useRef<Graph<NodeAttr, EdgeAttr> | null>(null);
  const positionsRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const hoveredNodeRef = useRef<string | null>(null);
  const selectedNodeRef = useRef<string | null>(selectedNodeId);
  const searchQueryRef = useRef<string>(searchQuery);
  const settingsRef = useRef(settings);
  const visibleEdgeCategoriesRef = useRef(visibleEdgeCategories);
  const recentNodeIdsRef = useRef<Set<string> | undefined>(recentNodeIds);
  const onSelectNodeRef = useRef(onSelectNode);

  const [hoveredInfo, setHoveredInfo] = useState<HoverInfo | null>(null);
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const isStudioOpen = studioOpen !== undefined ? studioOpen : customizerOpen;
  const openStudio = () => {
    if (onOpenStudio) onOpenStudio();
    else setCustomizerOpen(true);
  };
  const closeStudio = () => {
    if (onCloseStudio) onCloseStudio();
    else setCustomizerOpen(false);
  };
  const [envMenuOpen, setEnvMenuOpen] = useState(false);
  const [openShapeCategory, setOpenShapeCategory] = useState<ShapeCategoryId | null>(null);
  const [orbitResetSeq, setOrbitResetSeq] = useState(0);
  const [orbitZoomSeq, setOrbitZoomSeq] = useState<{ dir: 'in' | 'out'; seq: number }>({ dir: 'in', seq: 0 });
  const [orbitSupernovaSeq, setOrbitSupernovaSeq] = useState(0);
  const [orbitCinemaSeq, setOrbitCinemaSeq] = useState(0);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [askFocused, setAskFocused] = useState(false);
  const [askLocalQuery, setAskLocalQuery] = useState(searchQuery);
  const [sceneMeta, setSceneMeta] = useState<{
    isScientific: boolean;
    caption: string;
    activeTier: Exclude<QualityTier, 'auto'>;
  } | null>(null);
  const prevLabelModeRef = useRef<GraphLabelMode>(
    settings.labelMode !== 'hidden' ? settings.labelMode : 'hover'
  );

  useEffect(() => {
    onSelectNodeRef.current = onSelectNode;
  }, [onSelectNode]);

  useEffect(() => {
    if (cinemaSeq > 0) setOrbitCinemaSeq((v) => v + 1);
  }, [cinemaSeq]);

  useEffect(() => {
    if (supernovaSeq > 0) setOrbitSupernovaSeq((v) => v + 1);
  }, [supernovaSeq]);

  useEffect(() => {
    if (!openShapeCategory && !envMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (shapeMenuRef.current && !shapeMenuRef.current.contains(e.target as Node)) {
        setOpenShapeCategory(null);
      }
      if (envMenuRef.current && !envMenuRef.current.contains(e.target as Node)) {
        setEnvMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenShapeCategory(null);
        setEnvMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openShapeCategory, envMenuOpen]);

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyL') {
        const cur = settingsRef.current;
        if (cur.labelMode === 'hidden') {
          onChangeSettings({ labelMode: prevLabelModeRef.current || 'hover' });
        } else {
          prevLabelModeRef.current = cur.labelMode;
          onChangeSettings({ labelMode: 'hidden' });
        }
      } else if ((e.code === 'KeyP' || e.code === 'Space') && settingsRef.current.viewMode === '3d') {
        e.preventDefault();
        onChangeSettings({ autoRotate: !settingsRef.current.autoRotate });
      } else if (e.code === 'KeyH' && settingsRef.current.viewMode === '3d') {
        setDockCollapsed((v) => !v);
        setOpenShapeCategory(null);
      } else if (e.code === 'KeyN' && settingsRef.current.viewMode === '3d') {
        setOrbitSupernovaSeq((v) => v + 1);
      } else if (e.code === 'KeyV' && settingsRef.current.viewMode === '3d') {
        setOrbitCinemaSeq((v) => v + 1);
      } else if (e.code === 'KeyR' && settingsRef.current.viewMode === '3d') {
        setOrbitResetSeq((v) => v + 1);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [onChangeSettings]);

  useEffect(() => {
    if (settings.viewMode !== '3d') setOpenShapeCategory(null);
  }, [settings.viewMode]);

  useEffect(() => {
    selectedNodeRef.current = selectedNodeId;
    sigmaRef.current?.scheduleRefresh();
  }, [selectedNodeId]);

  useEffect(() => {
    searchQueryRef.current = searchQuery;
    setAskLocalQuery(searchQuery);
    sigmaRef.current?.scheduleRefresh();
  }, [searchQuery]);

  useEffect(() => {
    settingsRef.current = settings;
    if (settings.labelMode !== 'hidden') {
      prevLabelModeRef.current = settings.labelMode;
    }
    sigmaRef.current?.scheduleRefresh();
  }, [settings]);

  useEffect(() => {
    visibleEdgeCategoriesRef.current = visibleEdgeCategories;
    sigmaRef.current?.scheduleRefresh();
  }, [visibleEdgeCategories]);

  useEffect(() => {
    recentNodeIdsRef.current = recentNodeIds;
    sigmaRef.current?.scheduleRefresh();
  }, [recentNodeIds, recentSyncSeq]);

  useEffect(() => {
    positionsRef.current.clear();
  }, [settings.shape, settings.spacing]);

  const { graphData, domainMap } = useMemo(() => {
    const resolvedDomainMap = new Map<string, DomainConfig>();
    for (const n of nodes) {
      resolvedDomainMap.set(n.id, resolveNodeDomain(n, domains));
    }

    const activeDomainSet = selectedDomainIds ? new Set(selectedDomainIds) : null;
    const filteredNodes = activeDomainSet
      ? nodes.filter((n) => activeDomainSet.has(resolvedDomainMap.get(n.id)?.id || UNCLASSIFIED_DOMAIN.id))
      : nodes;
    const visibleNodeIds = new Set(filteredNodes.map((n) => n.id));

    const filteredEdges = edges.filter(
      (e) =>
        visibleNodeIds.has(e.source) &&
        visibleNodeIds.has(e.target) &&
        visibleEdgeCategories[e.category]
    );

    return {
      graphData: { filteredNodes, filteredEdges },
      domainMap: resolvedDomainMap,
    };
  }, [nodes, edges, domains, selectedDomainIds, visibleEdgeCategories]);

  const realStats = useMemo(() => {
    let pages = 0;
    let dbs = 0;
    for (const n of graphData.filteredNodes) {
      if (n.kind === 'database') dbs++;
      else pages++;
    }
    const explicit = graphData.filteredEdges.filter((e) => e.category === 'explicit').length;
    return { pages, dbs, explicit };
  }, [graphData]);

  const correlationSummary = useMemo(
    () => computeGlobalCorrelations(graphData.filteredNodes, graphData.filteredEdges, domainMap),
    [graphData.filteredEdges, graphData.filteredNodes, domainMap]
  );

  // 2D Sigma.js v4 renderer
  useEffect(() => {
    if (settings.viewMode !== '2d') {
      if (sigmaRef.current) {
        sigmaRef.current.kill();
        sigmaRef.current = null;
      }
      graphRef.current = null;
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    if (graphData.filteredNodes.length === 0) {
      if (sigmaRef.current) {
        sigmaRef.current.kill();
        sigmaRef.current = null;
      }
      graphRef.current = null;
      const canvas = overlayCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const graph = new Graph<NodeAttr, EdgeAttr>({ multi: false, allowSelfLoops: false, type: 'undirected' });
    const allDomains = [...domains, UNCLASSIFIED_DOMAIN];
    const clusterAngle = new Map<string, number>();
    const activeClusters = allDomains.filter((d) =>
      graphData.filteredNodes.some((n) => (domainMap.get(n.id)?.id || UNCLASSIFIED_DOMAIN.id) === d.id)
    );
    activeClusters.forEach((d, idx) => {
      clusterAngle.set(d.id, (idx / Math.max(activeClusters.length, 1)) * Math.PI * 2);
    });

    const spread = 46 * settings.spacing;
    const total = Math.max(graphData.filteredNodes.length, 1);
    const nowMs = Date.now();

    graphData.filteredNodes.forEach((node, idx) => {
      const dom = domainMap.get(node.id) || UNCLASSIFIED_DOMAIN;
      const saved = layoutVersion === 0 ? positionsRef.current.get(node.id) : undefined;
      let x = 0;
      let y = 0;

      if (saved) {
        x = saved.x;
        y = saved.y;
      } else if (settings.shape === 'planet' || settings.shape === 'blackhole' || settings.shape === 'galaxy' || settings.shape === 'atom') {
        const a = (idx / total) * Math.PI * 2;
        const r = settings.shape === 'galaxy' || settings.shape === 'atom' ? (12 + (idx / total) * 48) * settings.spacing : spread * 1.4;
        x = Math.cos(a) * r;
        y = Math.sin(a) * r;
      } else {
        const baseAngle = clusterAngle.get(dom.id) ?? 0;
        const jitterAngle = (idx * 2.39996) % (Math.PI * 2);
        const radius = (settings.shape === 'clusters' ? 10 : 15 + (idx % 7) * 5.2) * settings.spacing;
        x = Math.cos(baseAngle) * spread + Math.cos(jitterAngle) * radius;
        y = Math.sin(baseAngle) * spread + Math.sin(jitterAngle) * radius;
      }

      graph.addNode(node.id, {
        x,
        y,
        size: node.kind === 'database' ? 11 : 6,
        color: dom.color,
        label: node.title || 'Sans titre',
        domainId: dom.id,
        domainLabel: dom.label,
        kind: node.kind,
        degree: 0,
      });
    });

    for (const edge of graphData.filteredEdges) {
      if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) continue;
      if (graph.hasEdge(edge.source, edge.target)) continue;
      const isExplicit = edge.category === 'explicit';
      graph.addEdge(edge.source, edge.target, {
        size: isExplicit
          ? edge.origin === 'explicit_relation'
            ? settings.explicitEdgeWidth
            : settings.explicitEdgeWidth * 0.65
          : 0.85,
        color: isExplicit
          ? edge.origin === 'explicit_relation'
            ? `rgba(130, 170, 255, ${settings.explicitEdgeOpacity})`
            : `rgba(164, 180, 202, ${Math.min(1, settings.explicitEdgeOpacity * 0.6)})`
          : 'rgba(148, 163, 184, 0.0)',
        category: edge.category,
        origin: edge.origin,
        label: edge.label,
      });
    }

    const nodeLookup = new Map(graphData.filteredNodes.map((n) => [n.id, n]));
    graph.forEachNode((id, attrs) => {
      const deg = graph.degree(id);
      const rawNode = nodeLookup.get(id);
      let baseSize = 6;
      if (settings.nodeSizeMode === 'uniform') {
        baseSize = attrs.kind === 'database' ? 10 : 6;
      } else if (settings.nodeSizeMode === 'recency') {
        const ms = rawNode?.lastEditedTime ? new Date(rawNode.lastEditedTime).getTime() || 0 : 0;
        const days = ms ? Math.max(0, (nowMs - ms) / 86_400_000) : 180;
        baseSize = (attrs.kind === 'database' ? 9 : 5) + Math.max(0, 1 - days / 90) * 7;
      } else {
        baseSize = Math.min(20, (attrs.kind === 'database' ? 9 : 5.2) + Math.sqrt(deg) * 2.1);
      }
      graph.setNodeAttribute(id, 'degree', deg);
      graph.setNodeAttribute(id, 'size', baseSize * settings.nodeScale);
    });

    if (
      settings.shape === 'brain' &&
      graph.order > 1 &&
      (layoutVersion > 0 || positionsRef.current.size < graph.order)
    ) {
      forceAtlas2.assign(graph, {
        iterations: graph.order > 200 ? 70 : 120,
        settings: {
          gravity: 0.72 / Math.max(0.6, settings.spacing * 0.8),
          scalingRatio: 6.5 * settings.spacing,
          strongGravityMode: false,
          outboundAttractionDistribution: true,
          barnesHutOptimize: graph.order > 80,
          slowDown: 2.2,
          edgeWeightInfluence: 0.9,
        },
      });
    }

    graph.forEachNode((id, attrs) => {
      positionsRef.current.set(id, { x: attrs.x, y: attrs.y });
    });

    graphRef.current = graph;

    if (sigmaRef.current) {
      sigmaRef.current.kill();
      sigmaRef.current = null;
    }

    const curSettings = settingsRef.current;
    const theme = GRAPH_THEMES[curSettings.theme];
    const keyNodeIds = new Set<string>();
    const rankedNodes = graph
      .mapNodes((id, attrs) => ({
        id,
        score: (attrs.kind === 'database' ? 10 : 0) + attrs.degree,
      }))
      .sort((a, b) => b.score - a.score);
    const maxKey = Math.max(3, Math.min(6, Math.ceil(rankedNodes.length * 0.12)));
    for (let i = 0; i < rankedNodes.length && keyNodeIds.size < maxKey; i++) {
      keyNodeIds.add(rankedNodes[i].id);
    }

    const isMatch = (label: string) => {
      const q = searchQueryRef.current.trim().toLowerCase();
      if (!q) return true;
      return label.toLowerCase().includes(q);
    };

    const instance = new Sigma<NodeAttr, EdgeAttr>(graph, container, {
      settings: {
        allowInvalidContainer: true,
        renderLabels: curSettings.labelMode !== 'hidden',
        renderEdgeLabels: false,
        antialiasNodes: true,
        antialiasEdges: true,
        enableNodeDrag: true,
        enableCameraZooming: true,
        enableCameraPanning: true,
        enableCameraRotation: true,
        enableCameraMouseRotation: true,
        minCameraRatio: 0.08,
        maxCameraRatio: 6,
        stagePadding: 64,
        labelDensity: curSettings.labelMode === 'always' ? 0.55 : 0.24,
        labelGridCellSize: curSettings.labelMode === 'always' ? 140 : 165,
        labelRenderedSizeThreshold: curSettings.labelMode === 'always' ? 3 : 4,
        minNodeSize: 3.2,
        minEdgeThickness: 0.8,
        zoomDuration: 220,
        inertiaDuration: 220,
      },
      styles: {
        nodes: {
          ...DEFAULT_STYLES.nodes,
          x: { attribute: 'x' },
          y: { attribute: 'y' },
          labelColor: theme.labelColor,
          labelFont: 'IBM Plex Mono',
          labelSize: curSettings.labelSize,
          backdropColor: '#05080F',
          backdropShadowColor: 'rgba(0, 0, 0, 0.85)',
          backdropShadowBlur: 14,
          backdropPadding: 5,
          backdropBorderColor: 'rgba(148, 163, 184, 0.28)',
          backdropBorderWidth: 1,
          backdropCornerRadius: 4,
          labelBackgroundColor: 'rgba(3, 5, 10, 0.9)',
          labelBackgroundPadding: 3,
        },
        edges: {
          ...DEFAULT_STYLES.edges,
        },
      },
      nodeReducer: (nodeId, data, attrs) => {
        const cur = settingsRef.current;
        const focus = hoveredNodeRef.current || selectedNodeRef.current;
        const query = searchQueryRef.current.trim();
        const matchesQuery = isMatch(attrs.label);
        let opacity = 1;
        let zIndex = attrs.kind === 'database' ? 3 : 1;
        let size = data.size;
        let labelVisibility: 'auto' | 'visible' | 'hidden' =
          cur.labelMode === 'always'
            ? 'visible'
            : cur.labelMode === 'auto'
              ? !focus && keyNodeIds.has(nodeId)
                ? 'visible'
                : 'hidden'
              : 'hidden';

        const isSel = nodeId === selectedNodeRef.current;
        const isHov = nodeId === hoveredNodeRef.current;

        if (isSel) {
          zIndex = 10;
          size = data.size * 1.28;
          labelVisibility = cur.labelMode === 'hidden' ? 'hidden' : 'visible';
        } else if (recentNodeIdsRef.current?.has(nodeId)) {
          zIndex = 9;
          size = data.size * 1.24;
          labelVisibility = cur.labelMode === 'hidden' ? 'hidden' : 'visible';
        } else if (focus && graph.hasNode(focus)) {
          if (nodeId === focus || graph.areNeighbors(focus, nodeId)) {
            opacity = 1;
            zIndex = 6;
            labelVisibility = cur.labelMode === 'hidden' ? 'hidden' : 'visible';
          } else {
            opacity = 0.14;
            labelVisibility = 'hidden';
          }
        } else if (query) {
          if (matchesQuery) {
            opacity = 1;
            zIndex = 8;
            size = data.size * 1.2;
            labelVisibility = cur.labelMode === 'hidden' ? 'hidden' : 'visible';
          } else {
            opacity = 0.12;
            labelVisibility = 'hidden';
          }
        }

        const maxL = cur.maxLabelLength || 24;
        const label =
          !isSel && !isHov && attrs.label.length > maxL
            ? `${attrs.label.slice(0, maxL - 2)}…`
            : attrs.label;

        return { ...data, label, size, opacity, zIndex, labelVisibility };
      },
      edgeReducer: (edgeId, data, attrs) => {
        const cur = settingsRef.current;
        if (attrs.category === 'computed') {
          return { ...data, visibility: 'hidden' };
        }
        const focus = hoveredNodeRef.current || selectedNodeRef.current;
        const [source, target] = graph.extremities(edgeId);
        let opacity = attrs.origin === 'explicit_relation' ? cur.explicitEdgeOpacity : cur.explicitEdgeOpacity * 0.58;
        let color = data.color;
        let size = attrs.origin === 'explicit_relation' ? cur.explicitEdgeWidth : cur.explicitEdgeWidth * 0.65;

        if (focus && graph.hasNode(focus)) {
          if (source === focus || target === focus) {
            opacity = 1;
            size = attrs.origin === 'explicit_relation' ? cur.explicitEdgeWidth * 1.35 : cur.explicitEdgeWidth;
            color = attrs.origin === 'explicit_relation' ? '#93C5FD' : 'rgba(203, 213, 225, 0.78)';
          } else {
            opacity = 0.06;
          }
        }

        return { ...data, color, size, opacity };
      },
    });

    sigmaRef.current = instance;

    const syncOverlaySize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, width < 640 ? 1.25 : 1.5);
      const cw = Math.max(1, Math.floor(width * dpr));
      const ch = Math.max(1, Math.floor(height * dpr));
      overlaySizeRef.current = { width, height, dpr, cw, ch };
      const canvas = overlayCanvasRef.current;
      if (canvas && (canvas.width !== cw || canvas.height !== ch)) {
        canvas.width = cw;
        canvas.height = ch;
      }
    };
    syncOverlaySize();

    const clusterGroups = new Map<string, { label: string; color: string; xs: number[]; ys: number[]; count: number }>();

    const drawOverlay = () => {
      const canvas = overlayCanvasRef.current;
      const g = graphRef.current;
      const s = sigmaRef.current;
      const cur = settingsRef.current;
      if (!canvas || !g || !s) return;

      const { width, height, dpr, cw, ch } = overlaySizeRef.current;
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (cur.showClusters) {
        clusterGroups.forEach((grp) => {
          grp.count = 0;
        });
        g.forEachNode((_id, attrs) => {
          const vp = s.graphToViewport({ x: attrs.x, y: attrs.y });
          let grp = clusterGroups.get(attrs.domainId);
          if (!grp) {
            grp = { label: attrs.domainLabel, color: attrs.color, xs: [], ys: [], count: 0 };
            clusterGroups.set(attrs.domainId, grp);
          }
          grp.xs[grp.count] = vp.x;
          grp.ys[grp.count] = vp.y;
          grp.count++;
        });

        const alphaHex = Math.round(0.14 * (0.4 + cur.glowIntensity * 0.6) * 255)
          .toString(16)
          .padStart(2, '0');
        ctx.font = '600 10px "IBM Plex Mono", ui-monospace, monospace';
        ctx.textAlign = 'center';

        clusterGroups.forEach((grp) => {
          const n = grp.count;
          if (n < 2) return;
          let cx = 0;
          let cy = 0;
          for (let i = 0; i < n; i++) {
            cx += grp.xs[i];
            cy += grp.ys[i];
          }
          cx /= n;
          cy /= n;
          let maxDistSq = 48 * 48;
          for (let i = 0; i < n; i++) {
            const dx = grp.xs[i] - cx;
            const dy = grp.ys[i] - cy;
            const d2 = dx * dx + dy * dy;
            if (d2 > maxDistSq) maxDistSq = d2;
          }
          const maxDist = Math.sqrt(maxDistSq);
          const radius = Math.min(maxDist + 38, Math.max(width, height) * 0.65);

          const grad = ctx.createRadialGradient(cx, cy, 8, cx, cy, radius);
          grad.addColorStop(0, `${grp.color}${alphaHex}`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.fill();

          const labelY = cy - Math.min(maxDist + 16, radius - 14);
          ctx.lineWidth = 4;
          ctx.lineJoin = 'round';
          ctx.strokeStyle = 'rgba(5, 8, 15, 0.92)';
          ctx.strokeText(grp.label, cx, labelY);
          ctx.fillStyle = `${grp.color}E6`;
          ctx.fillText(grp.label, cx, labelY);
        });
      }

      if (visibleEdgeCategoriesRef.current.computed) {
        const focus = hoveredNodeRef.current || selectedNodeRef.current;
        ctx.save();
        ctx.setLineDash([4, 5]);
        ctx.lineWidth = 1;
        // Batch into dim vs focused path calls instead of 1 stroke() per computed edge
        const dimColor = `rgba(148, 163, 184, ${cur.computedEdgeOpacity * (focus ? 0.16 : 1)})`;
        ctx.strokeStyle = dimColor;
        ctx.beginPath();
        const focusedLines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
        g.forEachEdge((_id, attrs, source, target) => {
          if (attrs.category !== 'computed') return;
          const sAttr = g.getNodeAttributes(source);
          const tAttr = g.getNodeAttributes(target);
          const p1 = s.graphToViewport({ x: sAttr.x, y: sAttr.y });
          const p2 = s.graphToViewport({ x: tAttr.x, y: tAttr.y });
          if (focus && (source === focus || target === focus)) {
            focusedLines.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
          } else {
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
          }
        });
        ctx.stroke();

        if (focusedLines.length > 0) {
          ctx.strokeStyle = `rgba(196, 181, 253, ${Math.min(0.9, cur.computedEdgeOpacity * 1.8)})`;
          ctx.beginPath();
          for (let i = 0; i < focusedLines.length; i++) {
            const l = focusedLines[i];
            ctx.moveTo(l.x1, l.y1);
            ctx.lineTo(l.x2, l.y2);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    instance.on('afterRender', drawOverlay);
    instance.on('resize', drawOverlay);
    instance.on('clickNode', ({ node }) => onSelectNodeRef.current(node));
    instance.on('clickStage', () => onSelectNodeRef.current(null));
    instance.on('enterNode', ({ node }) => {
      hoveredNodeRef.current = node;
      const attrs = graph.getNodeAttributes(node);
      setHoveredInfo({
        id: node,
        label: attrs.label,
        domainLabel: attrs.domainLabel,
        domainColor: attrs.color,
        kind: attrs.kind,
        degree: attrs.degree,
      });
      instance.scheduleRefresh();
    });
    instance.on('leaveNode', () => {
      hoveredNodeRef.current = null;
      setHoveredInfo(null);
      instance.scheduleRefresh();
    });
    instance.on('nodeDragEnd', ({ node }) => {
      const attrs = graph.getNodeAttributes(node);
      positionsRef.current.set(node, { x: attrs.x, y: attrs.y });
    });

    drawOverlay();

    // Keep 2D Sigma viewport & cached overlay dimensions synced via ResizeObserver
    let roRaf = 0;
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (roRaf) return;
            roRaf = requestAnimationFrame(() => {
              roRaf = 0;
              syncOverlaySize();
              if (sigmaRef.current) {
                sigmaRef.current.resize();
                sigmaRef.current.scheduleRefresh();
              }
            });
          })
        : null;
    ro?.observe(container);

    return () => {
      if (roRaf) cancelAnimationFrame(roRaf);
      ro?.disconnect();
      instance.kill();
      sigmaRef.current = null;
      graphRef.current = null;
    };
  }, [
    settings.viewMode,
    settings.shape,
    settings.spacing,
    graphData,
    domainMap,
    domains,
    layoutVersion,
  ]);

  // Update 2D node sizes in-place without destroying Sigma or re-running ForceAtlas2
  useEffect(() => {
    const g = graphRef.current;
    const s = sigmaRef.current;
    if (settings.viewMode !== '2d' || !g || !s) return;
    const nowMs = Date.now();
    const nodeLookup = new Map(graphData.filteredNodes.map((n) => [n.id, n]));
    g.forEachNode((id, attrs) => {
      const deg = attrs.degree;
      const rawNode = nodeLookup.get(id);
      let baseSize = 6;
      if (settings.nodeSizeMode === 'uniform') {
        baseSize = attrs.kind === 'database' ? 10 : 6;
      } else if (settings.nodeSizeMode === 'recency') {
        const ms = rawNode?.lastEditedTime ? new Date(rawNode.lastEditedTime).getTime() || 0 : 0;
        const days = ms ? Math.max(0, (nowMs - ms) / 86_400_000) : 180;
        baseSize = (attrs.kind === 'database' ? 9 : 5) + Math.max(0, 1 - days / 90) * 7;
      } else {
        baseSize = Math.min(20, (attrs.kind === 'database' ? 9 : 5.2) + Math.sqrt(deg) * 2.1);
      }
      g.setNodeAttribute(id, 'size', baseSize * settings.nodeScale);
    });
    s.scheduleRefresh();
  }, [settings.viewMode, settings.nodeSizeMode, settings.nodeScale, graphData.filteredNodes]);

  // Update 2D Sigma label & theme settings in-place for instant slider response
  useEffect(() => {
    const s = sigmaRef.current;
    if (settings.viewMode !== '2d' || !s) return;
    const theme = GRAPH_THEMES[settings.theme];
    s.setSettings({
      renderLabels: settings.labelMode !== 'hidden',
      labelDensity: settings.labelMode === 'always' ? 0.55 : 0.24,
      labelGridCellSize: settings.labelMode === 'always' ? 140 : 165,
      labelRenderedSizeThreshold: settings.labelMode === 'always' ? 3 : 4,
    });
    s.setStyles({
      nodes: {
        ...DEFAULT_STYLES.nodes,
        x: { attribute: 'x' },
        y: { attribute: 'y' },
        labelColor: theme.labelColor,
        labelFont: 'IBM Plex Mono',
        labelSize: settings.labelSize,
        backdropColor: '#05080F',
        backdropShadowColor: 'rgba(0, 0, 0, 0.85)',
        backdropShadowBlur: 14,
        backdropPadding: 5,
        backdropBorderColor: 'rgba(148, 163, 184, 0.28)',
        backdropBorderWidth: 1,
        backdropCornerRadius: 4,
        labelBackgroundColor: 'rgba(3, 5, 10, 0.9)',
        labelBackgroundPadding: 3,
      },
      edges: {
        ...DEFAULT_STYLES.edges,
      },
    });
    s.scheduleRefresh();
  }, [settings.viewMode, settings.labelMode, settings.labelSize, settings.theme]);

  useEffect(() => {
    if (settings.viewMode !== '2d' || !selectedNodeId || !sigmaRef.current || !graphRef.current) return;
    if (!graphRef.current.hasNode(selectedNodeId)) return;
    const attrs = graphRef.current.getNodeAttributes(selectedNodeId);
    const cam = sigmaRef.current.getCamera();
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    cam.animate(
      { x: attrs.x, y: attrs.y, ratio: Math.min(cam.getState().ratio, 0.72) },
      { duration: prefersReduced ? 0 : 380 }
    );
  }, [selectedNodeId, focusNodeSeq, settings.viewMode]);

  const handleZoomIn = () => {
    if (settings.viewMode === '3d') setOrbitZoomSeq((s) => ({ dir: 'in', seq: s.seq + 1 }));
    else sigmaRef.current?.getCamera().zoomIn({ duration: 200 });
  };

  const handleZoomOut = () => {
    if (settings.viewMode === '3d') setOrbitZoomSeq((s) => ({ dir: 'out', seq: s.seq + 1 }));
    else sigmaRef.current?.getCamera().zoomOut({ duration: 200 });
  };

  const handleRotate2D = (deltaRad: number) => {
    const cam = sigmaRef.current?.getCamera();
    if (!cam) return;
    cam.animate({ angle: cam.getState().angle + deltaRad }, { duration: 240 });
  };

  const handleResetView = () => {
    if (settings.viewMode === '3d') setOrbitResetSeq((v) => v + 1);
    else sigmaRef.current?.getCamera().reset({ duration: 280 });
  };

  const handleRelayout = () => {
    positionsRef.current.clear();
    setLayoutVersion((v) => v + 1);
  };

  const palette = GRAPH_THEMES[settings.theme];
  const envBgGradient =
    settings.environment === 'cybergrid'
      ? `radial-gradient(ellipse at 50% 25%, rgba(14, 165, 233, 0.14), transparent 62%), linear-gradient(180deg, #030714 0%, #061329 100%)`
      : settings.environment === 'solar'
        ? `radial-gradient(circle at 65% 32%, rgba(251, 146, 60, 0.18), rgba(185, 28, 28, 0.08) 48%, #070308 82%)`
        : settings.environment === 'nebula'
          ? `radial-gradient(circle at 28% 28%, ${palette.stops[0]}1E, transparent 52%), radial-gradient(circle at 75% 68%, ${palette.stops[2] || palette.accent}20, transparent 55%), radial-gradient(circle at 50% 45%, ${palette.ambientGlow}, #03050C 82%)`
          : `radial-gradient(circle at 50% 44%, ${palette.ambientGlow}, transparent 62%)`;
  const bgStyle =
    settings.viewMode === '3d'
      ? { backgroundColor: palette.bg }
      : settings.showGrid
        ? {
            backgroundColor: palette.bg,
            backgroundImage: `${envBgGradient}, radial-gradient(${palette.gridDot} 1px, transparent 1px)`,
            backgroundSize: '100% 100%, 34px 34px',
          }
        : {
            backgroundColor: palette.bg,
            backgroundImage: envBgGradient,
          };

  return (
    <div className="relative h-full w-full overflow-hidden select-none" style={bgStyle}>
      {/* Subtle breathing nebula atmospheric wash behind the 3D scene */}
      {settings.viewMode === '3d' && settings.environment === 'nebula' && (
        <div
          aria-hidden="true"
          className="ku-nebula-breath pointer-events-none absolute inset-0"
          style={{
            background: `radial-gradient(ellipse at 22% 28%, ${palette.stops[0]}1c, transparent 52%), radial-gradient(ellipse at 78% 72%, ${palette.stops[2] || palette.accent}1f, transparent 54%), radial-gradient(circle at 50% 48%, ${palette.stops[3] || palette.accent}10, transparent 62%)`,
          }}
        />
      )}

      {settings.viewMode === '3d' ? (
        <UniverseEngine3D
          nodes={graphData.filteredNodes}
          edges={graphData.filteredEdges}
          domains={domains}
          domainMap={domainMap}
          visibleEdgeCategories={visibleEdgeCategories}
          selectedNodeId={selectedNodeId}
          focusNodeSeq={focusNodeSeq}
          searchQuery={searchQuery}
          settings={settings}
          layoutVersion={layoutVersion}
          resetSignal={orbitResetSeq}
          zoomSignal={orbitZoomSeq}
          supernovaSignal={orbitSupernovaSeq}
          cinemaSignal={orbitCinemaSeq}
          recentNodeIds={recentNodeIds}
          recentSyncSeq={recentSyncSeq}
          growSeq={growSeq}
          onSelectNode={onSelectNode}
          onHoverNode={setHoveredInfo}
          onMetaChange={setSceneMeta}
        />
      ) : (
        <>
          <canvas
            ref={overlayCanvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
            aria-hidden="true"
          />
          <div ref={containerRef} className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing" />
        </>
      )}

      {/* Compact edge-pinned Global Correlation density indicator (never blocks the 3D core) */}
      {graphData.filteredNodes.length > 0 && (
        <button
          type="button"
          onClick={() => onChangeSettings({ showCorrelations: !settings.showCorrelations })}
          title="Afficher ou masquer les arcs de corrélation inter-domaines"
          aria-pressed={settings.showCorrelations}
          className="ku-glass-panel absolute top-3 left-3 z-10 hidden max-w-[240px] flex-col gap-1.5 rounded-[2px] border border-white/10 px-3 py-2 text-left transition-colors hover:border-white/25 sm:flex"
        >
          <div className="flex w-full items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-[9.5px] font-semibold uppercase tracking-[0.14em] text-white/75">
              <span
                className="h-1.5 w-1.5 shrink-0"
                style={{
                  backgroundColor: settings.showCorrelations ? palette.accent : 'rgba(255,255,255,0.28)',
                }}
              />
              Corrélation
            </span>
            <span
              className="font-mono-data text-xs font-semibold"
              style={{ color: settings.showCorrelations ? palette.accent : 'rgba(255,255,255,0.5)' }}
            >
              {correlationSummary.densityPct}%
            </span>
          </div>
          <div className="h-[2px] w-full bg-white/10">
            <div
              className="h-full transition-all duration-300"
              style={{
                width: `${Math.max(2, correlationSummary.densityPct)}%`,
                backgroundColor: palette.accent,
                opacity: settings.showCorrelations ? 0.95 : 0.35,
              }}
            />
          </div>
          {correlationSummary.bridges.slice(0, 2).map((b) => (
            <div key={b.id} className="flex w-full items-center justify-between gap-2 text-[9.5px] text-white/60">
              <span className="truncate">
                <span className="inline-block h-1.5 w-1.5 align-middle mr-1" style={{ backgroundColor: b.fromColor }} />
                {b.fromLabel}
                <span className="mx-1 text-white/30">⇄</span>
                {b.toLabel}
              </span>
              <span className="font-mono-data shrink-0 text-white/80">{b.weight}</span>
            </div>
          ))}
        </button>
      )}

      {/* Sleek frosted Réglages popover (all live sliders, 5 palettes, quality & toggles) */}
      {settingsPanelOpen && !isStudioOpen && (
        <div
          role="dialog"
          aria-label="Réglages visuels"
          className="ku-panel-in ku-glass-panel absolute top-3 right-3 z-30 max-h-[calc(100%-4.25rem)] w-[296px] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-[2px] border border-white/15 p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between border-b border-[#1f1f1f] pb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#e5e5e5]">Réglages</span>
            <button
              type="button"
              onClick={() => onCloseSettingsPanel?.()}
              aria-label="Fermer les réglages"
              className="flex h-6 w-6 items-center justify-center rounded-[2px] text-[#737373] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 3D / 2D view mode switch */}
          <div className="grid grid-cols-2 gap-1">
            {([
              ['3d', 'Orbite 3D'],
              ['2d', 'Graphe 2D'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => onChangeSettings({ viewMode: mode })}
                className={`rounded-[2px] border px-2 py-1 text-[10px] font-medium transition-colors ${
                  settings.viewMode === mode
                    ? 'border-white/70 bg-white/10 text-white'
                    : 'border-white/10 bg-black/40 text-white/55 hover:border-white/30 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* All 12 interchangeable palettes (5 featured + 7 classic) */}
          <div className="space-y-1.5 border-t border-white/10 pt-2.5">
            <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-white/50">
              <span>Palettes ({ALL_THEME_ORDER.length})</span>
              <span className="normal-case text-[9.5px] text-white/40">{palette.label}</span>
            </div>
            <div className="grid grid-cols-1 gap-1">
              {SHOWCASE_THEME_ORDER.map((themeId) => {
                const th = GRAPH_THEMES[themeId];
                const active = settings.theme === themeId;
                return (
                  <button
                    key={themeId}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeSettings({ theme: themeId })}
                    className={`flex items-center justify-between gap-2 rounded-[2px] border px-2 py-1 text-left text-[10px] transition-colors ${
                      active
                        ? 'border-white/70 bg-white/10 text-white'
                        : 'border-white/10 bg-black/35 text-white/65 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <span className="truncate font-medium">{th.label}</span>
                    <span
                      className="h-2.5 w-10 shrink-0 rounded-[1px] border border-white/20"
                      style={{ background: th.swatch }}
                    />
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-1 pt-1">
              {ALL_THEME_ORDER.filter((id) => !SHOWCASE_THEME_ORDER.includes(id)).map((themeId) => {
                const th = GRAPH_THEMES[themeId];
                const active = settings.theme === themeId;
                return (
                  <button
                    key={themeId}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeSettings({ theme: themeId })}
                    className={`flex items-center gap-1.5 rounded-[2px] border px-2 py-1 text-left text-[10px] transition-colors ${
                      active
                        ? 'border-white/70 bg-white/10 text-white'
                        : 'border-white/10 bg-black/35 text-white/65 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-[1px] border border-white/20"
                      style={{ background: th.swatch }}
                    />
                    <span className="truncate">{th.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live visual sliders */}
          <div className="space-y-2.5 border-t border-white/10 pt-2.5 text-[10px]">
            <label className="block space-y-1">
              <div className="flex justify-between text-white/75">
                <span>Densité des particules</span>
                <span className="font-mono-data text-white/55">{Math.round(settings.ambientDensity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={settings.ambientDensity}
                onChange={(e) => onChangeSettings({ ambientDensity: Number(e.target.value) })}
                className="ku-range w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-white/75">
                <span>Intensité du glow</span>
                <span className="font-mono-data text-white/55">{Math.round(settings.glowIntensity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.glowIntensity}
                onChange={(e) => onChangeSettings({ glowIntensity: Number(e.target.value) })}
                className="ku-range w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-white/75">
                <span>Vitesse des impulsions</span>
                <span className="font-mono-data text-white/55">{settings.pulseSpeed.toFixed(1)}×</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.5}
                step={0.1}
                value={settings.pulseSpeed}
                onChange={(e) => onChangeSettings({ pulseSpeed: Number(e.target.value) })}
                className="ku-range w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-white/75">
                <span>Opacité des liens</span>
                <span className="font-mono-data text-white/55">{Math.round(settings.explicitEdgeOpacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={settings.explicitEdgeOpacity}
                onChange={(e) => onChangeSettings({ explicitEdgeOpacity: Number(e.target.value) })}
                className="ku-range w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-white/75">
                <span>Écartement des clusters</span>
                <span className="font-mono-data text-white/55">{settings.spacing.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.8}
                step={0.05}
                value={settings.spacing}
                onChange={(e) => onChangeSettings({ spacing: Number(e.target.value) })}
                className="ku-range w-full"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-white/75">
                <span>Comètes & nébuleuse</span>
                <span className="font-mono-data text-white/55">{Math.round(settings.ambientIntensity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.ambientIntensity}
                onChange={(e) => onChangeSettings({ ambientIntensity: Number(e.target.value) })}
                className="ku-range w-full"
              />
            </label>
          </div>

          {/* Environment selector */}
          <div className="space-y-1 border-t border-white/10 pt-2.5">
            <div className="text-[10px] uppercase tracking-wider text-white/50">Fond</div>
            <div className="grid grid-cols-2 gap-1">
              {SPACE_ENVIRONMENT_ORDER.map((envId) => {
                const env = SPACE_ENVIRONMENTS[envId];
                const active = settings.environment === envId;
                return (
                  <button
                    key={envId}
                    type="button"
                    onClick={() => onChangeSettings({ environment: envId })}
                    className={`flex items-center gap-1.5 rounded-[2px] border px-2 py-1 text-left text-[10px] ${
                      active
                        ? 'border-white/70 bg-white/10 text-white'
                        : 'border-white/10 bg-black/35 text-white/60 hover:border-white/30 hover:text-white'
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-[1px] border border-white/20"
                      style={{ background: env.swatch }}
                    />
                    <span className="truncate">{env.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quality selector */}
          <div className="space-y-1 border-t border-white/10 pt-2.5">
            <div className="text-[10px] uppercase tracking-wider text-white/50">Qualité</div>
            <div className="grid grid-cols-3 gap-1">
              {([
                ['ultra', 'Ultra 4K'],
                ['balanced', 'Équilibré'],
                ['performance', 'Max FPS'],
              ] as const).map(([tier, label]) => (
                <button
                  key={tier}
                  type="button"
                  aria-pressed={settings.qualityTier === tier}
                  onClick={() => onChangeSettings({ qualityTier: tier })}
                  className={`rounded-[2px] border px-1.5 py-1 text-[9.5px] font-medium transition-colors ${
                    settings.qualityTier === tier
                      ? 'border-white/70 bg-white/10 text-white'
                      : 'border-white/10 bg-black/35 text-white/60 hover:border-white/30 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Toggles */}
          <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 pt-2.5 text-[10px]">
            <button
              type="button"
              aria-pressed={settings.labelMode !== 'hidden'}
              onClick={() =>
                onChangeSettings({
                  labelMode: settings.labelMode === 'hidden' ? prevLabelModeRef.current || 'hover' : 'hidden',
                })
              }
              className={`rounded-[2px] border px-2 py-1 transition-colors ${
                settings.labelMode !== 'hidden'
                  ? 'border-white/65 bg-white/10 text-white'
                  : 'border-white/10 bg-black/35 text-white/55 hover:text-white'
              }`}
            >
              Étiquettes {settings.labelMode !== 'hidden' ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              aria-pressed={settings.showConnections}
              onClick={() => onChangeSettings({ showConnections: !settings.showConnections })}
              className={`rounded-[2px] border px-2 py-1 transition-colors ${
                settings.showConnections
                  ? 'border-white/65 bg-white/10 text-white'
                  : 'border-white/10 bg-black/35 text-white/55 hover:text-white'
              }`}
            >
              Connexions {settings.showConnections ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              aria-pressed={settings.showCorrelations}
              onClick={() => onChangeSettings({ showCorrelations: !settings.showCorrelations })}
              className={`rounded-[2px] border px-2 py-1 transition-colors ${
                settings.showCorrelations
                  ? 'border-white/65 bg-white/10 text-white'
                  : 'border-white/10 bg-black/35 text-white/55 hover:text-white'
              }`}
            >
              Corrélations {settings.showCorrelations ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              aria-pressed={settings.autoRotate}
              onClick={() => onChangeSettings({ autoRotate: !settings.autoRotate })}
              className={`rounded-[2px] border px-2 py-1 transition-colors ${
                settings.autoRotate
                  ? 'border-white/65 bg-white/10 text-white'
                  : 'border-white/10 bg-black/35 text-white/55 hover:text-white'
              }`}
            >
              Orbite auto {settings.autoRotate ? 'ON' : 'OFF'}
            </button>
            {onToggleOrphans && (
              <button
                type="button"
                aria-pressed={showOrphans}
                onClick={onToggleOrphans}
                className={`rounded-[2px] border px-2 py-1 transition-colors ${
                  showOrphans
                    ? 'border-white/65 bg-white/10 text-white'
                    : 'border-white/10 bg-black/35 text-white/55 hover:text-white'
                }`}
              >
                Orphelins {showOrphans ? 'ON' : 'OFF'}
              </button>
            )}
            <button
              type="button"
              onClick={handleResetView}
              className="rounded-[2px] border border-white/10 bg-black/35 px-2 py-1 text-white/70 transition-colors hover:border-white/35 hover:text-white"
            >
              Recentrer
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1 border-t border-white/10 pt-2.5 text-[10px]">
            <button
              type="button"
              onClick={() => setOrbitCinemaSeq((v) => v + 1)}
              className="rounded-[2px] border border-white/15 bg-black/40 py-1 text-white/80 hover:border-white/50 hover:text-white"
            >
              Voyage
            </button>
            <button
              type="button"
              onClick={() => setOrbitSupernovaSeq((v) => v + 1)}
              className="rounded-[2px] border border-white/15 bg-black/40 py-1 text-white/80 hover:border-white/50 hover:text-white"
            >
              Supernova
            </button>
            <button
              type="button"
              onClick={handleRelayout}
              className="rounded-[2px] border border-white/15 bg-black/40 py-1 text-white/80 hover:border-white/50 hover:text-white"
            >
              Réorganiser
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onCloseSettingsPanel?.();
              openStudio();
            }}
            className="w-full rounded-[2px] border border-white/25 bg-white/5 py-1.5 text-[10px] font-medium text-white transition-colors hover:border-white/60 hover:bg-white/10"
          >
            Ouvrir le studio complet…
          </button>
        </div>
      )}

      {/* Studio customization drawer */}
      <GraphCustomizer
        open={isStudioOpen}
        settings={settings}
        sceneMeta={sceneMeta}
        onChange={onChangeSettings}
        onClose={closeStudio}
      />

      {/* Empty-filter feedback when Notion nodes exist but active domain filters hide them */}
      {nodes.length > 0 && graphData.filteredNodes.length === 0 && (
        <div className="absolute inset-0 z-20 flex items-center justify-center p-4 pointer-events-none">
          <div className="pointer-events-auto max-w-sm space-y-3 rounded-[2px] border border-[#2a2a2a] bg-[#050505] p-5 text-center">
            <p className="text-xs font-semibold text-[#e5e5e5]">Aucun élément visible avec ces filtres</p>
            <p className="text-[11px] leading-relaxed text-[#737373]">
              Les domaines sélectionnés ne contiennent aucune page ou base dans cette vue.
            </p>
            {onResetFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#e5e5e5] bg-black px-3.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#141414]"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Réinitialiser les filtres</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Rich frosted bottom bar: live contextual sub-styles strip + all shapes (no 'corps') + quick Studio & search */}
      {(() => {
        const primaryModes: Array<{ id: GraphShapeMode; label: string; patch: Partial<GraphVisualSettings> }> = [
          { id: 'brain', label: 'Cerveau', patch: { shape: 'brain' } },
          { id: 'blackhole', label: 'Trou noir', patch: { shape: 'blackhole' } },
          { id: 'galaxy', label: 'Galaxie', patch: { shape: 'galaxy' } },
          { id: 'planet', label: 'Planète', patch: { shape: 'planet' } },
          { id: 'torus', label: 'Tore', patch: { shape: 'torus' } },
          { id: 'sphere', label: 'Sphère', patch: { shape: 'sphere' } },
          { id: 'atom', label: 'Atome', patch: { shape: 'atom' } },
          { id: 'helix', label: 'ADN', patch: { shape: 'helix' } },
          { id: 'layers', label: 'Strates', patch: { shape: 'layers' } },
          { id: 'portal', label: 'Portail', patch: { shape: 'portal' } },
          { id: 'clusters', label: 'Groupes', patch: { shape: 'clusters' } },
          { id: 'heart', label: 'Cœur', patch: { shape: 'heart' } },
          { id: 'tornado', label: 'Tornade', patch: { shape: 'tornado' } },
          { id: 'tesseract', label: 'Tesseract', patch: { shape: 'tesseract' } },
          { id: 'timeline', label: 'Chrono', patch: { shape: 'timeline' } },
        ];
        const isMoreOpen = openShapeCategory !== null;

        // Live contextual sub-style strip directly above bottom bar so EVERY style is 1 click away
        const activeSubStyles: Array<{ id: string; label: string; active: boolean; onPick: () => void }> =
          settings.viewMode !== '3d'
            ? []
            : settings.shape === 'blackhole'
              ? BLACK_HOLE_ORDER.map((id) => ({
                  id,
                  label: BLACK_HOLE_LABELS[id],
                  active: settings.blackHoleStyle === id,
                  onPick: () => onChangeSettings({ blackHoleStyle: id }),
                }))
              : settings.shape === 'galaxy'
                ? GALAXY_STYLE_ORDER.map((id) => ({
                    id,
                    label: GALAXY_STYLE_LABELS[id],
                    active: settings.galaxyStyle === id,
                    onPick: () => onChangeSettings({ galaxyStyle: id }),
                  }))
                : settings.shape === 'planet'
                  ? PLANET_STYLE_ORDER.map((id) => ({
                      id,
                      label: PLANET_STYLE_LABELS[id] || id,
                      active: settings.planetStyle === id,
                      onPick: () => onChangeSettings({ planetStyle: id }),
                    }))
                  : settings.shape === 'atom'
                    ? ATOM_STYLE_ORDER.map((id) => ({
                        id,
                        label: ATOM_STYLE_LABELS[id],
                        active: settings.atomStyle === id,
                        onPick: () => onChangeSettings({ atomStyle: id }),
                      }))
                    : settings.shape === 'helix'
                      ? DNA_STYLE_ORDER.map((id) => ({
                          id,
                          label: DNA_STYLE_LABELS[id],
                          active: settings.dnaStyle === id,
                          onPick: () => onChangeSettings({ dnaStyle: id }),
                        }))
                      : settings.shape === 'portal'
                        ? PORTAL_STYLE_ORDER.map((id) => ({
                            id,
                            label: PORTAL_STYLE_LABELS[id],
                            active: settings.portalStyle === id,
                            onPick: () => onChangeSettings({ portalStyle: id }),
                          }))
                        : settings.shape === 'torus'
                          ? TORUS_STYLE_ORDER.map((id) => ({
                              id,
                              label: TORUS_STYLE_LABELS[id],
                              active: settings.torusStyle === id,
                              onPick: () => onChangeSettings({ torusStyle: id }),
                            }))
                          : settings.shape === 'sphere'
                            ? CRYSTAL_STYLE_ORDER.map((id) => ({
                                id,
                                label: CRYSTAL_STYLE_LABELS[id],
                                active: settings.crystalStyle === id,
                                onPick: () => onChangeSettings({ crystalStyle: id }),
                              }))
                            : settings.shape === 'layers'
                              ? WAVE_STYLE_ORDER.map((id) => ({
                                  id,
                                  label: WAVE_STYLE_LABELS[id],
                                  active: settings.waveStyle === id,
                                  onPick: () => onChangeSettings({ waveStyle: id }),
                                }))
                              : settings.shape === 'clusters'
                                ? CONSTELLATION_STYLE_ORDER.map((id) => ({
                                    id,
                                    label: CONSTELLATION_STYLE_LABELS[id],
                                    active: settings.constellationStyle === id,
                                    onPick: () => onChangeSettings({ constellationStyle: id }),
                                  }))
                                : [];

        const qAsk = askLocalQuery.trim().toLowerCase();
        const askMatches = qAsk
          ? nodes
              .filter((n) => {
                const dom = resolveNodeDomain(n, domains);
                return `${n.title} ${dom.label} ${n.tags.join(' ')}`.toLowerCase().includes(qAsk);
              })
              .slice(0, 6)
          : [];
        const grouped = (['project', 'memory', 'note'] as const)
          .map((bucket) => ({
            bucket,
            label: bucket === 'project' ? 'Projet' : bucket === 'memory' ? 'Mémoire' : 'Note',
            items: askMatches.filter((m) => classifyNodeBucket(m) === bucket),
          }))
          .filter((g) => g.items.length > 0);

        return (
          <div
            ref={shapeMenuRef}
            className="absolute right-0 bottom-0 left-0 z-20 flex flex-col"
          >
            {/* Floating contextual sub-style strip directly above bottom bar */}
            {activeSubStyles.length > 0 && !isMoreOpen && (
              <div className="flex items-center justify-center px-3 pb-1.5 pointer-events-none">
                <div
                  role="toolbar"
                  aria-label={`Styles de ${SHAPE_LABELS[settings.shape]}`}
                  className="ku-glass-panel ku-scrollbar-none pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-[2px] border border-white/10 px-2 py-1"
                >
                  <span className="mr-1 shrink-0 text-[9.5px] uppercase tracking-wider text-white/40">
                    {SHAPE_LABELS[settings.shape]} :
                  </span>
                  {activeSubStyles.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      aria-pressed={st.active}
                      onClick={st.onPick}
                      style={st.active ? { borderColor: palette.accent, color: '#ffffff' } : undefined}
                      className={`shrink-0 rounded-[2px] border px-2 py-0.5 text-[10px] whitespace-nowrap transition-colors ${
                        st.active
                          ? 'bg-white/12 font-semibold text-white'
                          : 'border-transparent bg-transparent text-white/60 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="ku-hud-bar flex h-auto min-h-[44px] flex-col gap-2 border-t border-white/10 px-3 py-2 sm:h-11 sm:flex-row sm:items-center sm:justify-between sm:py-0 sm:px-4">
              {/* Left: Scrollable direct shape selector with all shapes (no 'corps') + '+ styles' */}
              <div className="relative flex min-w-0 flex-1 items-center">
                {/* Popover for full category/sub-style picker */}
                {isMoreOpen && (
                  <div
                    role="dialog"
                    aria-label="Formes supplémentaires et styles"
                    className="ku-panel-in ku-glass-panel absolute bottom-full left-0 mb-2 w-[348px] max-w-[calc(100vw-1.5rem)] max-h-[60vh] overflow-y-auto rounded-[2px] border border-white/15 p-3"
                  >
                    <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-1.5">
                      <div className="flex flex-wrap items-center gap-3">
                        {SHAPE_CATEGORIES.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setOpenShapeCategory(cat.id)}
                            className={`pb-0.5 text-[10px] transition-colors ${
                              openShapeCategory === cat.id
                                ? 'border-b border-white text-white font-semibold'
                                : 'text-white/55 hover:text-white'
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setOpenShapeCategory(null)}
                        aria-label="Fermer"
                        className="text-white/55 hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {(() => {
                      const activeCat = SHAPE_CATEGORIES.find((c) => c.id === openShapeCategory) || SHAPE_CATEGORIES[0];
                      return (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-2 gap-1">
                            {activeCat.shapes.map((shapeId) => {
                              const active = settings.shape === shapeId;
                              return (
                                <button
                                  key={shapeId}
                                  type="button"
                                  onClick={() => onChangeSettings({ shape: shapeId, viewMode: '3d' })}
                                  className={`rounded-[2px] border px-2 py-1 text-left text-[10px] whitespace-nowrap ${
                                    active
                                      ? 'border-white/75 bg-white/12 text-white font-semibold'
                                      : 'border-white/10 bg-black/40 text-white/65 hover:border-white/30 hover:text-white'
                                  }`}
                                >
                                  {SHAPE_LABELS[shapeId]}
                                </button>
                              );
                            })}
                          </div>

                          {activeSubStyles.length > 0 && (
                            <div className="border-t border-white/10 pt-2">
                              <span className="mb-1 block text-[9.5px] uppercase tracking-wider text-white/50">
                                Style {SHAPE_LABELS[settings.shape]}
                              </span>
                              <div className="flex flex-wrap gap-1">
                                {activeSubStyles.map((st) => (
                                  <button
                                    key={st.id}
                                    type="button"
                                    onClick={st.onPick}
                                    style={st.active ? { borderColor: palette.accent } : undefined}
                                    className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] ${
                                      st.active
                                        ? 'bg-white/12 text-white font-semibold'
                                        : 'border-white/10 bg-black/40 text-white/60 hover:border-white/30 hover:text-white'
                                    }`}
                                  >
                                    {st.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setOpenShapeCategory(null);
                              openStudio();
                            }}
                            className="w-full rounded-[2px] border border-white/25 bg-white/5 py-1 text-[10px] font-medium text-white hover:border-white/60 hover:bg-white/10"
                          >
                            Ouvrir le studio complet (12 thèmes, couleurs…)
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                )}

                <div
                  className="ku-scrollbar-none flex items-center gap-3 overflow-x-auto text-[11px] pr-2"
                  role="toolbar"
                  aria-label="Formes de la vue Cerveau"
                >
                  {primaryModes.map(({ id, label, patch }) => {
                    const active = settings.shape === id && settings.viewMode === '3d';
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setOpenShapeCategory(null);
                          onChangeSettings({ ...patch, viewMode: '3d' });
                        }}
                        style={active ? { borderBottomColor: palette.accent } : undefined}
                        className={`shrink-0 border-b pb-1 tracking-wide transition-colors whitespace-nowrap ${
                          active
                            ? 'font-semibold text-white'
                            : 'border-transparent text-white/55 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    aria-expanded={isMoreOpen}
                    onClick={() =>
                      setOpenShapeCategory((prev) => (prev ? null : getCategoryForShape(settings.shape)))
                    }
                    className={`shrink-0 border-b pb-1 tracking-wide transition-colors whitespace-nowrap ${
                      isMoreOpen
                        ? 'border-white font-semibold text-white'
                        : 'border-transparent text-white/70 hover:text-white'
                    }`}
                  >
                    + styles
                  </button>
                </div>
              </div>

              {/* Right: Quick search input */}
              <div className="relative w-full shrink-0 sm:w-[228px] lg:w-[260px]">
              {askFocused && qAsk && grouped.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Résultats rapides"
                  className="absolute right-0 bottom-full left-0 z-30 mb-1.5 max-h-60 overflow-y-auto rounded-none border border-[#262626] bg-[#050505] p-1"
                >
                  {grouped.map((g) => (
                    <div key={g.bucket} className="mb-1 last:mb-0">
                      <div className="px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-[#737373]">
                        {g.label}
                      </div>
                      {g.items.map((item) => {
                        const dom = resolveNodeDomain(item, domains);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              onSelectNode(item.id);
                              onChangeSearchQuery?.('');
                              setAskLocalQuery('');
                              setAskFocused(false);
                            }}
                            className="flex w-full items-center justify-between gap-2 rounded-[2px] px-2 py-1.5 text-left text-[11px] text-[#e5e5e5] hover:bg-[#141414]"
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <span
                                className="h-1.5 w-1.5 shrink-0 rounded-[1px]"
                                style={{ backgroundColor: dom.color }}
                              />
                              <span className="truncate">{item.title}</span>
                            </span>
                            <span className="shrink-0 text-[9.5px] text-[#737373]">{dom.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
              <div className="flex h-7 items-center rounded-[2px] border border-white/15 bg-black/45 px-2.5 focus-within:border-white/45">
                <input
                  type="text"
                  value={askLocalQuery}
                  onFocus={() => setAskFocused(true)}
                  onBlur={() => setTimeout(() => setAskFocused(false), 120)}
                  onChange={(e) => {
                    setAskLocalQuery(e.target.value);
                    onChangeSearchQuery?.(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && askMatches.length > 0) {
                      e.preventDefault();
                      onSelectNode(askMatches[0].id);
                      setAskFocused(false);
                    } else if (e.key === 'Escape') {
                      setAskFocused(false);
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  placeholder="> Une question ? (/)"
                  aria-label="Rechercher ou poser une question"
                  className="min-w-0 flex-1 bg-transparent text-[11px] text-[#e5e5e5] placeholder:text-white/45 outline-none"
                />
                {askLocalQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setAskLocalQuery('');
                      onChangeSearchQuery?.('');
                    }}
                    aria-label="Effacer la recherche"
                    className="ml-1.5 text-[#737373] hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
