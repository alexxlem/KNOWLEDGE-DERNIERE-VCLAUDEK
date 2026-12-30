/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  ClipboardList,
  Database,
  FileText,
  Home,
  Loader2,
  Menu,
  Network,
  Orbit,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {
  UNCLASSIFIED_DOMAIN,
  type DomainConfig,
  type EdgeCategory,
  type UniverseNode,
  type WorkspaceSnapshot,
} from './types/universe.ts';
import {
  ClientApiError,
  fetchWorkspaceSnapshot,
  searchNotion,
} from './lib/notionApi.ts';
import { formatRelativeDate, loadStoredDomains, resolveNodeDomain, saveStoredDomains } from './lib/domains.ts';
import {
  GRAPH_THEMES,
  SHOWCASE_THEME_ORDER,
  loadGraphSettings,
  saveGraphSettings,
  type GraphVisualSettings,
} from './lib/graphSettings.ts';
import {
  classifyNodeBucket,
  createLocalMemoryEntry,
  isLocalMemoryId,
  loadLocalMemories,
  localMemoriesToNodesAndEdges,
  saveLocalMemories,
  type LocalMemoryEntry,
  type LocalMemoryType,
} from './lib/localMemories.ts';
import { HomeOverview } from './components/HomeOverview.tsx';
import { BrainGraph } from './components/BrainGraph.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { ReaderView } from './components/ReaderView.tsx';
import { TeachMemoryForm } from './components/TeachMemoryForm.tsx';
import { ExplorerView } from './components/ExplorerView.tsx';
import { DatabasesView } from './components/DatabasesView.tsx';
import { ConnectionView } from './components/ConnectionView.tsx';
import { PageInspector } from './components/PageInspector.tsx';
import { CreatePageModal } from './components/CreatePageModal.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { ChangesTab, countPendingChangeNotes } from './components/ChangesTab.tsx';

type AppView = 'home' | 'graph' | 'analytics' | 'reader' | 'explorer' | 'databases' | 'changes' | 'settings';
type TimeRangeFilter = '7d' | '30d' | 'all';

const AUTO_SYNC_KEY = 'ku:auto-sync:v1';
const KNOWN_NODE_IDS_KEY = 'ku:known-sync-ids:v1';
const AUTO_SYNC_INTERVAL_MS = 15_000;
const AUTO_SYNC_FOCUS_COOLDOWN_MS = 3_000;

function loadAutoSyncPreference(): boolean {
  try {
    const raw = window.localStorage.getItem(AUTO_SYNC_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

function loadKnownNodeIds(): Set<string> | null {
  try {
    const raw = window.localStorage.getItem(KNOWN_NODE_IDS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return null;
  }
}

function saveKnownNodeIds(ids: Iterable<string>) {
  try {
    window.localStorage.setItem(KNOWN_NODE_IDS_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage quota errors
  }
}

function formatNewSyncMessage(newPages: number, newDbs: number, updatedCount: number): string {
  const parts: string[] = [];
  if (newPages > 0) {
    parts.push(`${newPages} nouvelle${newPages > 1 ? 's' : ''} page${newPages > 1 ? 's' : ''}`);
  }
  if (newDbs > 0) {
    parts.push(`${newDbs} nouvelle${newDbs > 1 ? 's' : ''} base${newDbs > 1 ? 's' : ''}`);
  }
  const totalNew = newPages + newDbs;
  let msg = `${parts.join(' et ')} synchronisée${totalNew > 1 ? 's' : ''} avec le graphe`;
  if (updatedCount > 0) {
    msg += ` (+ ${updatedCount} mise${updatedCount > 1 ? 's' : ''} à jour)`;
  }
  return msg;
}

function SyncTimeLabel({ syncedAt }: { syncedAt: string }) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <span className="font-mono-data text-[10px] text-slate-400">
      Synchro · {formatRelativeDate(syncedAt)}
    </span>
  );
}

export default function App() {
  const [view, setView] = useState<AppView>('graph');
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [scanningMentions, setScanningMentions] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [domains, setDomains] = useState<DomainConfig[]>(() => loadStoredDomains());
  const [selectedDomainIds, setSelectedDomainIds] = useState<string[] | null>(null);
  const [visibleEdgeCategories, setVisibleEdgeCategories] = useState<Record<EdgeCategory, boolean>>({
    explicit: true,
    computed: true,
    ai: false,
  });

  const [graphSettings, setGraphSettings] = useState<GraphVisualSettings>(() => loadGraphSettings());

  const handleChangeGraphSettings = useCallback((patch: Partial<GraphVisualSettings>) => {
    setGraphSettings((prev) => {
      const next = { ...prev, ...patch };
      saveGraphSettings(next);
      return next;
    });
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [focusNodeSeq, setFocusNodeSeq] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [legendOpen, setLegendOpen] = useState(true);
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createParentId, setCreateParentId] = useState<string | null>(null);
  const [autoSyncEnabled, setAutoSyncEnabled] = useState<boolean>(() => loadAutoSyncPreference());
  const [pendingNotesCount, setPendingNotesCount] = useState<number>(() => countPendingChangeNotes());
  const [syncToast, setSyncToast] = useState<{
    message: string;
    kind: 'new' | 'updated' | 'none';
    focusNodeId: string | null;
    visible: boolean;
  } | null>(null);
  const [recentNodeIds, setRecentNodeIds] = useState<Set<string>>(() => new Set());
  const [recentSyncSeq, setRecentSyncSeq] = useState(0);
  const [localMemories, setLocalMemories] = useState<LocalMemoryEntry[]>(() => loadLocalMemories());
  const [timeRange, setTimeRange] = useState<TimeRangeFilter>('all');
  const [showOrphans, setShowOrphans] = useState(true);
  const [growSeq, setGrowSeq] = useState(0);
  const [cinemaSeq, setCinemaSeq] = useState(0);
  const [supernovaSeq, setSupernovaSeq] = useState(0);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);

  const [searchFocused, setSearchFocused] = useState(false);
  const [activeSearchIdx, setActiveSearchIdx] = useState(0);
  const [liveSearchResults, setLiveSearchResults] = useState<UniverseNode[] | null>(null);
  const [liveSearching, setLiveSearching] = useState(false);
  const [liveSearchError, setLiveSearchError] = useState<string | null>(null);
  const [extraNodesById, setExtraNodesById] = useState<Map<string, UniverseNode>>(() => new Map());

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const syncInFlightRef = useRef(false);
  const lastSyncAttemptRef = useRef(0);
  const prevNodesMetaRef = useRef<Map<string, string> | null>(null);
  const syncToastTimerRef = useRef<number | null>(null);
  const recentClearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (syncToastTimerRef.current) window.clearTimeout(syncToastTimerRef.current);
      if (recentClearTimerRef.current) window.clearTimeout(recentClearTimerRef.current);
    };
  }, []);

  const handleToggleAutoSync = useCallback(() => {
    setAutoSyncEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(AUTO_SYNC_KEY, String(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);

  // Track desktop breakpoint (lg: >= 1024px) and close overlay drawer cleanly on resize up
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => {
      setIsDesktop(mq.matches);
      if (mq.matches) setDrawerOpen(false);
    };
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Close quick search dropdown when clicking outside
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const loadWorkspace = useCallback(
    async (opts: { refresh?: boolean; scanMentions?: boolean; silent?: boolean } = {}) => {
      if (syncInFlightRef.current) return;
      syncInFlightRef.current = true;
      lastSyncAttemptRef.current = Date.now();

      if (opts.scanMentions) {
        setScanningMentions(true);
      } else if (opts.refresh && !opts.silent) {
        setSyncing(true);
      }
      if (!opts.silent) {
        setGlobalError(null);
      }

      try {
        const data = await fetchWorkspaceSnapshot({
          refresh: opts.refresh,
          scanMentions: opts.scanMentions,
        });
        setSnapshot(data);
        setGlobalError(null);

        if (data.status.connected) {
          const prevMeta = prevNodesMetaRef.current;
          const storedIds = prevMeta === null ? loadKnownNodeIds() : null;

          const addedNodes =
            prevMeta !== null
              ? data.nodes.filter((n) => !prevMeta.has(n.id))
              : storedIds !== null
                ? data.nodes.filter((n) => !storedIds.has(n.id))
                : [];

          const updatedNodes =
            prevMeta !== null
              ? data.nodes.filter((n) => {
                  const prevTs = prevMeta.get(n.id);
                  return prevTs !== undefined && prevTs !== n.lastEditedTime;
                })
              : [];

          prevNodesMetaRef.current = new Map(data.nodes.map((n) => [n.id, n.lastEditedTime]));
          saveKnownNodeIds(data.nodes.map((n) => n.id));

          if (addedNodes.length > 0 || updatedNodes.length > 0) {
            const highlightedIds = new Set<string>([
              ...addedNodes.map((n) => n.id),
              ...updatedNodes.map((n) => n.id),
            ]);
            setRecentNodeIds(highlightedIds);
            setRecentSyncSeq((s) => s + 1);
            if (recentClearTimerRef.current) window.clearTimeout(recentClearTimerRef.current);
            recentClearTimerRef.current = window.setTimeout(() => {
              setRecentNodeIds(new Set());
            }, 6500);

            if (syncToastTimerRef.current) window.clearTimeout(syncToastTimerRef.current);

            if (addedNodes.length > 0) {
              const newPages = addedNodes.filter((n) => n.kind === 'page').length;
              const newDbs = addedNodes.filter((n) => n.kind === 'database').length;
              const msg = formatNewSyncMessage(newPages, newDbs, updatedNodes.length);
              setSyncToast({
                message: msg,
                kind: 'new',
                focusNodeId: addedNodes.length === 1 ? addedNodes[0].id : null,
                visible: true,
              });
              syncToastTimerRef.current = window.setTimeout(() => {
                setSyncToast((prev) => (prev ? { ...prev, visible: false } : null));
              }, 5200);
            } else {
              const count = updatedNodes.length;
              const msg =
                count === 1
                  ? '1 élément mis à jour sur le graphe'
                  : `${count} éléments mis à jour sur le graphe`;
              setSyncToast({
                message: msg,
                kind: 'updated',
                focusNodeId: count === 1 ? updatedNodes[0].id : null,
                visible: true,
              });
              syncToastTimerRef.current = window.setTimeout(() => {
                setSyncToast((prev) => (prev ? { ...prev, visible: false } : null));
              }, 4500);
            }
          } else if (opts.refresh && !opts.silent) {
            if (syncToastTimerRef.current) window.clearTimeout(syncToastTimerRef.current);
            setSyncToast({
              message: 'Aucune nouveauté depuis la dernière synchro',
              kind: 'none',
              focusNodeId: null,
              visible: true,
            });
            syncToastTimerRef.current = window.setTimeout(() => {
              setSyncToast((prev) => (prev ? { ...prev, visible: false } : null));
            }, 2600);
          }
        }
      } catch (err) {
        if (!opts.silent) {
          const msg =
            err instanceof ClientApiError
              ? `${err.message}${err.hint ? ` ${err.hint}` : ''}`
              : typeof navigator !== 'undefined' && !navigator.onLine
                ? 'Hors connexion : impossible de synchroniser avec Notion pour le moment.'
                : 'Impossible de joindre le serveur local Knowledge Universe.';
          setGlobalError(msg);
        }
      } finally {
        syncInFlightRef.current = false;
        setLoadingInitial(false);
        setSyncing(false);
        setScanningMentions(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const connected = Boolean(snapshot?.status?.connected);

  // Automatic silent Notion synchronization (on return to tab + periodic while visible & online)
  useEffect(() => {
    if (!autoSyncEnabled || !connected) return;

    const triggerIfStale = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      if (Date.now() - lastSyncAttemptRef.current < AUTO_SYNC_FOCUS_COOLDOWN_MS) return;
      void loadWorkspace({ refresh: true, silent: true });
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void loadWorkspace({ refresh: true, silent: true });
    }, AUTO_SYNC_INTERVAL_MS);

    window.addEventListener('focus', triggerIfStale);
    window.addEventListener('online', triggerIfStale);
    document.addEventListener('visibilitychange', triggerIfStale);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', triggerIfStale);
      window.removeEventListener('online', triggerIfStale);
      document.removeEventListener('visibilitychange', triggerIfStale);
    };
  }, [autoSyncEnabled, connected, loadWorkspace]);

  // Keyboard shortcuts: Cmd/Ctrl + K or '/' for search, Escape to close drawers/inspector
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField = Boolean(
        target &&
          (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      );
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !inField) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setSearchFocused(true);
      } else if (e.key === 'Escape') {
        if (document.activeElement === searchInputRef.current) {
          setSearchQuery('');
          setSearchFocused(false);
          searchInputRef.current?.blur();
          return;
        }
        if (inField || createModalOpen) {
          return;
        }
        if (studioOpen) {
          setStudioOpen(false);
        } else if (quickSettingsOpen) {
          setQuickSettingsOpen(false);
        } else if (levelsOpen) {
          setLevelsOpen(false);
        } else if (drawerOpen) {
          setDrawerOpen(false);
        } else if (selectedNodeId) {
          setSelectedNodeId(null);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [createModalOpen, drawerOpen, levelsOpen, quickSettingsOpen, selectedNodeId, studioOpen]);

  const handleUpdateDomains = (next: DomainConfig[]) => {
    setDomains(next);
    saveStoredDomains(next);
  };

  const baseNodes = snapshot?.nodes || [];
  const baseEdges = snapshot?.edges || [];
  const databases = snapshot?.databases || [];
  const status = snapshot?.status || null;

  const { nodes, edges } = useMemo(() => {
    if (localMemories.length === 0) {
      return { nodes: baseNodes, edges: baseEdges };
    }
    const localConverted = localMemoriesToNodesAndEdges(localMemories, baseNodes);
    return {
      nodes: [...localConverted.nodes, ...baseNodes],
      edges: [...localConverted.edges, ...baseEdges],
    };
  }, [baseEdges, baseNodes, localMemories]);

  // Apply time range (7j / 30j / Tout) and orphan visibility filters for Universe & Analytics
  const { visibleNodes, visibleEdges } = useMemo(() => {
    const degMap = new Map<string, number>();
    for (const e of edges) {
      degMap.set(e.source, (degMap.get(e.source) || 0) + 1);
      degMap.set(e.target, (degMap.get(e.target) || 0) + 1);
    }
    const nowMs = Date.now();
    const cutoffMs =
      timeRange === '7d'
        ? nowMs - 7 * 86_400_000
        : timeRange === '30d'
          ? nowMs - 30 * 86_400_000
          : 0;

    const filteredNodes = nodes.filter((n) => {
      if (cutoffMs > 0) {
        const ts = Date.parse(n.lastEditedTime || n.createdTime || '');
        if (Number.isFinite(ts) && ts < cutoffMs) return false;
      }
      if (!showOrphans && (degMap.get(n.id) || 0) === 0) return false;
      return true;
    });
    const allowed = new Set(filteredNodes.map((n) => n.id));
    const filteredEdges = edges.filter((e) => allowed.has(e.source) && allowed.has(e.target));
    return { visibleNodes: filteredNodes, visibleEdges: filteredEdges };
  }, [edges, nodes, showOrphans, timeRange]);

  const handleAddLocalMemory = useCallback(
    (payload: { type: LocalMemoryType; text: string; domainId?: string; domainLabel?: string; linkedNodeId?: string | null }) => {
      const defaultDom = domains[0] || UNCLASSIFIED_DOMAIN;
      const entry = createLocalMemoryEntry({
        type: payload.type,
        text: payload.text,
        domainId: payload.domainId || defaultDom.id,
        domainLabel: payload.domainLabel || defaultDom.label,
        linkedNodeId: payload.linkedNodeId ?? selectedNodeId,
      });
      setLocalMemories((prev) => {
        const next = [entry, ...prev].slice(0, 200);
        saveLocalMemories(next);
        return next;
      });
      setSelectedNodeId(entry.id);
      setFocusNodeSeq((v) => v + 1);
      if (view !== 'graph' && view !== 'reader') {
        setView('graph');
      }
      if (syncToastTimerRef.current) window.clearTimeout(syncToastTimerRef.current);
      setSyncToast({
        message: `Mémoire ajoutée : « ${entry.title} »`,
        kind: 'new',
        focusNodeId: entry.id,
        visible: true,
      });
      syncToastTimerRef.current = window.setTimeout(() => {
        setSyncToast((prev) => (prev ? { ...prev, visible: false } : null));
      }, 3600);
    },
    [domains, selectedNodeId, view]
  );

  const handleDeleteLocalMemory = useCallback(
    (id: string) => {
      setLocalMemories((prev) => {
        const next = prev.filter((item) => item.id !== id);
        saveLocalMemories(next);
        return next;
      });
      if (selectedNodeId === id) {
        setSelectedNodeId(null);
      }
    },
    [selectedNodeId]
  );

  const nodeById = useMemo(() => {
    const map = new Map<string, UniverseNode>();
    for (const [id, extra] of extraNodesById) map.set(id, extra);
    for (const n of nodes) map.set(n.id, n);
    return map;
  }, [extraNodesById, nodes]);
  const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) || null : null;

  // Live domain counts from nodes (including local memories)
  const domainCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of nodes) {
      const d = resolveNodeDomain(n, domains);
      counts.set(d.id, (counts.get(d.id) || 0) + 1);
    }
    return counts;
  }, [nodes, domains]);

  const maxDomainCount = useMemo(() => {
    let m = 1;
    for (const c of domainCounts.values()) {
      if (c > m) m = c;
    }
    return m;
  }, [domainCounts]);

  const edgeCounts = useMemo(() => {
    let explicit = 0;
    let computed = 0;
    for (const e of edges) {
      if (e.category === 'explicit') explicit++;
      else if (e.category === 'computed') computed++;
    }
    return { explicit, computed };
  }, [edges]);

  const toggleDomainFilter = (domainId: string) => {
    setSelectedDomainIds((prev) => {
      if (prev === null) return [domainId];
      if (prev.includes(domainId)) {
        const next = prev.filter((id) => id !== domainId);
        return next.length === 0 ? null : next;
      }
      return [...prev, domainId];
    });
  };

  const handleSearchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return nodes
      .filter((n) => {
        const dom = resolveNodeDomain(n, domains);
        const hay = `${n.title} ${dom.label} ${n.databaseTitle || ''} ${n.tags.join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 7);
  }, [nodes, domains, searchQuery]);

  const quickJumpNodes = useMemo(() => {
    if (nodes.length === 0) return [];
    const recentFirst = nodes.filter((n) => recentNodeIds.has(n.id));
    const rest = nodes.filter((n) => !recentNodeIds.has(n.id));
    return [...recentFirst, ...rest].slice(0, 7);
  }, [nodes, recentNodeIds]);

  const combinedSearchMatches = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return quickJumpNodes;
    if (!liveSearchResults || liveSearchResults.length === 0) return handleSearchMatches;
    const seen = new Set(handleSearchMatches.map((m) => m.id));
    const merged = [...handleSearchMatches];
    for (const item of liveSearchResults) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
      if (merged.length >= 12) break;
    }
    return merged;
  }, [searchQuery, quickJumpNodes, handleSearchMatches, liveSearchResults]);

  useEffect(() => {
    setActiveSearchIdx(0);
    setLiveSearchResults(null);
    setLiveSearchError(null);
  }, [searchQuery]);

  const handleRunLiveSearch = useCallback(async () => {
    const q = searchQuery.trim();
    if (!q || !connected || liveSearching) return;
    setLiveSearching(true);
    setLiveSearchError(null);
    try {
      const res = await searchNotion(q, 15);
      setLiveSearchResults(res.results);
      if (res.results.length > 0) {
        setExtraNodesById((prev) => {
          const next = new Map(prev);
          for (const item of res.results) next.set(item.id, item);
          return next;
        });
      }
    } catch (err) {
      setLiveSearchError(
        err instanceof ClientApiError
          ? err.message
          : 'Impossible d’interroger Notion en direct.'
      );
    } finally {
      setLiveSearching(false);
    }
  }, [connected, liveSearching, searchQuery]);

  const handleSelectSearchResult = (node: UniverseNode) => {
    setExtraNodesById((prev) => {
      const next = new Map(prev);
      next.set(node.id, node);
      return next;
    });
    setSelectedNodeId(node.id);
    setFocusNodeSeq((v) => v + 1);
    setView('graph');
    setSearchQuery('');
    setSearchFocused(false);
    searchInputRef.current?.blur();
  };

  const handleFocusInGraph = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setFocusNodeSeq((v) => v + 1);
    setView('graph');
    setSearchFocused(false);
    searchInputRef.current?.blur();
  };

  const handleOpenReader = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setView('reader');
    setDrawerOpen(false);
  };

  const handleWatchItGrow = () => {
    setView('graph');
    setGrowSeq((v) => v + 1);
  };

  const handleResetFilters = () => {
    setSelectedDomainIds(null);
    setTimeRange('all');
    setShowOrphans(true);
    setSearchQuery('');
  };

  const openCreateModal = (parentId?: string) => {
    setCreateParentId(parentId || null);
    setCreateModalOpen(true);
  };

  const unclassifiedCount = domainCounts.get(UNCLASSIFIED_DOMAIN.id) || 0;

  const viewTitles: Record<AppView, string> = {
    home: 'Accueil',
    graph: 'Vue Cerveau',
    analytics: 'Analyses',
    reader: 'Lecteur',
    explorer: 'Explorateur',
    databases: 'Bases',
    changes: 'Modifications',
    settings: 'Réglages',
  };

  const navItems: Array<{ id: AppView; label: string; icon: typeof Home }> = [
    { id: 'home', label: 'Accueil', icon: Home },
    { id: 'graph', label: 'Cerveau', icon: Orbit },
    { id: 'analytics', label: 'Analyses', icon: BarChart3 },
    { id: 'reader', label: 'Lecteur', icon: BookOpen },
    { id: 'explorer', label: 'Explorateur', icon: FileText },
    { id: 'databases', label: 'Bases', icon: Database },
    { id: 'settings', label: 'Réglages', icon: Settings },
  ];

  const activeRegionCount =
    domains.filter((d) => (domainCounts.get(d.id) || 0) > 0).length + (unclassifiedCount > 0 ? 1 : 0);

  const activePalette = GRAPH_THEMES[graphSettings.theme] || GRAPH_THEMES.nebula_vivid;

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-[#020308] text-[#e5e5e5]">
      {/* Overlay scrim for mobile/tablet drawer (<1024px) */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/75 lg:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Twin-column slim frosted left sidebar */}
      {(sidebarOpen || drawerOpen) && (
        <aside
          className={`${
            drawerOpen
              ? 'fixed inset-y-0 left-0 z-40 lg:static lg:z-auto'
              : 'hidden lg:flex'
          } flex h-full shrink-0`}
        >
          {/* Column 1: Far-left compact frosted rail */}
          <div className="ku-glass-panel flex w-[124px] shrink-0 flex-col border-r border-white/10">
            <button
              type="button"
              onClick={() => {
                setView('graph');
                setDrawerOpen(false);
              }}
              className="flex h-11 shrink-0 items-center gap-2 border-b border-[#161616] px-3 text-left"
            >
              <span className="h-2.5 w-2.5 shrink-0 rounded-none border border-white/80 bg-white/10" />
              <span className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-[#e5e5e5]">
                KU//OS
              </span>
            </button>

            <nav className="flex-1 overflow-y-auto py-3" aria-label="Navigation principale">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setView(item.id);
                      setDrawerOpen(false);
                    }}
                    className={`relative flex w-full items-center gap-2 px-3 py-2 text-left text-[11px] transition-colors ${
                      active
                        ? 'font-semibold text-white'
                        : 'text-[#737373] hover:text-[#d4d4d4]'
                    }`}
                  >
                    {active && (
                      <span
                        className="absolute top-1.5 bottom-1.5 left-0 w-[2px]"
                        style={{ backgroundColor: activePalette.accent }}
                        aria-hidden="true"
                      />
                    )}
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

              {pendingNotesCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setView('changes');
                    setDrawerOpen(false);
                  }}
                  className={`relative flex w-full items-center justify-between px-3 py-2 text-left text-[11px] transition-colors ${
                    view === 'changes' ? 'font-semibold text-white' : 'text-[#737373] hover:text-[#d4d4d4]'
                  }`}
                >
                  {view === 'changes' && (
                    <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] bg-[#4ade80]" aria-hidden="true" />
                  )}
                  <span className="flex items-center gap-2 truncate">
                    <ClipboardList className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Notes</span>
                  </span>
                  <span className="text-[10px] text-[#a3a3a3]">{pendingNotesCount}</span>
                </button>
              )}
            </nav>

            <button
              type="button"
              onClick={() => {
                setView('settings');
                setDrawerOpen(false);
              }}
              className="border-t border-[#1f1f1f] px-3 py-2.5 text-left text-[10px] text-[#737373] hover:text-[#e5e5e5]"
            >
              <div className="flex items-center justify-between">
                <span>Notion</span>
                <span className={connected ? 'text-[#4ade80]' : 'text-[#a3a3a3]'}>
                  {connected ? (autoSyncEnabled ? '● auto' : '● actif') : '○ off'}
                </span>
              </div>
              <div className="mt-0.5 truncate text-[9.5px] text-[#525252]">
                {nodes.length} notes · {edges.length} liens
              </div>
            </button>
          </div>

          {/* Column 2: Collapsible frosted domain legend column with density bars & quick memory */}
          {legendOpen && (
            <div className="ku-glass-panel flex w-[214px] shrink-0 flex-col border-r border-white/10">
              <div className="flex h-11 shrink-0 items-center justify-between border-b border-white/10 px-3">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/65">
                  Domaines
                </span>
                <div className="flex items-center gap-2">
                  {selectedDomainIds && (
                    <button
                      type="button"
                      onClick={() => setSelectedDomainIds(null)}
                      className="text-[10px] text-[#e5e5e5] underline underline-offset-2 hover:text-white"
                    >
                      Tout
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setLegendOpen(false)}
                    title="Replier la légende"
                    aria-label="Replier la légende des domaines"
                    className="text-[11px] text-[#666] hover:text-white"
                  >
                    []
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5">
                {domains.map((dom) => {
                  const count = domainCounts.get(dom.id) || 0;
                  const active = selectedDomainIds?.includes(dom.id) ?? false;
                  const dimmed = Boolean(selectedDomainIds && !active);
                  const densityPct = Math.max(count > 0 ? 8 : 0, Math.round((count / maxDomainCount) * 100));
                  const subtitle =
                    dom.keywords && dom.keywords.length > 0
                      ? dom.keywords.slice(0, 3).join(', ')
                      : 'domaine notion';
                  return (
                    <button
                      key={dom.id}
                      type="button"
                      onClick={() => toggleDomainFilter(dom.id)}
                      className={`flex w-full flex-col gap-1 bg-transparent p-0 text-left transition-colors ${
                        active
                          ? 'text-white'
                          : dimmed
                            ? 'text-white/30 hover:text-white/70'
                            : 'text-[#e5e5e5] hover:text-white'
                      }`}
                    >
                      <div className="flex w-full items-start justify-between gap-2">
                        <span className="flex min-w-0 items-start gap-2">
                          <span
                            className="mt-[3px] h-2 w-2 shrink-0 rounded-none"
                            style={{ backgroundColor: dom.color, opacity: dimmed ? 0.3 : 1 }}
                          />
                          <span className="flex min-w-0 flex-col">
                            <span className={`truncate text-[11px] leading-tight ${active ? 'font-bold underline decoration-white/60 underline-offset-2' : 'font-semibold'}`}>
                              {dom.label}
                            </span>
                            <span className="mt-0.5 truncate text-[9.5px] leading-tight text-white/40">
                              {subtitle}
                            </span>
                          </span>
                        </span>
                        <span className="shrink-0 pt-[1px] text-[10px] font-mono-data text-white/50">{count}</span>
                      </div>
                      <div className="ml-4 h-[2px] w-[calc(100%-1rem)] bg-white/10">
                        <div
                          className="h-full transition-all duration-300"
                          style={{
                            width: `${densityPct}%`,
                            backgroundColor: dom.color,
                            opacity: dimmed ? 0.25 : 0.78,
                          }}
                        />
                      </div>
                    </button>
                  );
                })}

                {unclassifiedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => toggleDomainFilter(UNCLASSIFIED_DOMAIN.id)}
                    className={`flex w-full items-start justify-between gap-2 bg-transparent p-0 text-left transition-colors ${
                      selectedDomainIds?.includes(UNCLASSIFIED_DOMAIN.id)
                        ? 'text-white'
                        : 'text-[#a3a3a3] hover:text-white'
                    }`}
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      <span
                        className="mt-[3px] h-2 w-2 shrink-0 rounded-none"
                        style={{ backgroundColor: UNCLASSIFIED_DOMAIN.color }}
                      />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-[11px] font-semibold leading-tight">
                          {UNCLASSIFIED_DOMAIN.label}
                        </span>
                        <span className="mt-0.5 truncate text-[9.5px] leading-tight text-[#666]">
                          sans domaine
                        </span>
                      </span>
                    </span>
                    <span className="shrink-0 pt-[1px] text-[10px] font-mono-data text-[#666]">{unclassifiedCount}</span>
                  </button>
                )}
              </div>

              <div className="border-t border-white/10 px-3 py-2.5 space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setQuickSettingsOpen(false);
                    setLevelsOpen(true);
                  }}
                  className="flex w-full items-center justify-center gap-1.5 rounded-[2px] border border-white/15 bg-white/5 py-1.5 text-[10px] font-medium text-white/85 transition-colors hover:border-white/45 hover:bg-white/10"
                >
                  <Plus className="h-3 w-3" />
                  <span>Ajouter une mémoire</span>
                </button>
                <p className="text-[9.5px] leading-relaxed text-white/40">
                  Plus gros point = plus utilisé.
                </p>
              </div>
            </div>
          )}
        </aside>
      )}

      {/* Right column: frosted single-line top bar + main viewport */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-[#020308]">
        {/* Translucent dark frosted top bar with live 5-palette switcher & restored cinematic actions */}
        <header className="ku-hud-bar flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/10 px-3 sm:px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (!isDesktop) {
                  setDrawerOpen((v) => !v);
                } else if (!sidebarOpen) {
                  setSidebarOpen(true);
                  setLegendOpen(true);
                } else if (!legendOpen) {
                  setLegendOpen(true);
                } else {
                  setLegendOpen(false);
                }
              }}
              title="Afficher ou masquer la barre latérale"
              aria-label="Afficher ou masquer la barre latérale"
              className="flex h-7 items-center justify-center rounded-[2px] border border-transparent px-1 text-xs text-white/55 hover:border-white/20 hover:text-white"
            >
              []
            </button>
            <h1 className="truncate text-xs font-semibold tracking-tight text-white sm:text-sm">
              {viewTitles[view]}
            </h1>

            {/* Compact live 5-palette swatch switcher */}
            <div
              className="hidden items-center gap-1 border-l border-white/10 pl-2.5 md:flex"
              role="group"
              aria-label="Palettes visuelles en direct"
            >
              {SHOWCASE_THEME_ORDER.map((themeId) => {
                const th = GRAPH_THEMES[themeId];
                const active = graphSettings.theme === themeId;
                return (
                  <button
                    key={themeId}
                    type="button"
                    title={th.label}
                    aria-label={`Palette ${th.label}`}
                    aria-pressed={active}
                    onClick={() => handleChangeGraphSettings({ theme: themeId })}
                    className={`h-3.5 w-3.5 rounded-[2px] border transition-transform ${
                      active ? 'scale-110 border-white' : 'border-white/25 opacity-70 hover:opacity-100'
                    }`}
                    style={{ background: th.swatch }}
                  />
                );
              })}
            </div>
          </div>

          {/* Restored action bar: Voir grandir | Voyage | Supernova | Orbite | Niveaux | Réglages */}
          <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLevelsOpen(false);
                setQuickSettingsOpen(false);
                handleWatchItGrow();
              }}
              className="hidden rounded-[2px] border border-white/15 bg-black/40 px-2.5 py-1 text-[11px] text-white/85 transition-colors hover:border-white/50 hover:text-white whitespace-nowrap xl:inline-flex"
            >
              Voir grandir
            </button>
            <button
              type="button"
              onClick={() => {
                setView('graph');
                setCinemaSeq((v) => v + 1);
              }}
              className="hidden rounded-[2px] border border-white/15 bg-black/40 px-2.5 py-1 text-[11px] text-white/85 transition-colors hover:border-white/50 hover:text-white whitespace-nowrap lg:inline-flex"
            >
              Voyage
            </button>
            <button
              type="button"
              onClick={() => {
                setView('graph');
                setSupernovaSeq((v) => v + 1);
              }}
              className="hidden rounded-[2px] border border-white/15 bg-black/40 px-2.5 py-1 text-[11px] text-white/85 transition-colors hover:border-white/50 hover:text-white whitespace-nowrap sm:inline-flex"
            >
              Supernova
            </button>
            <button
              type="button"
              aria-pressed={graphSettings.autoRotate}
              onClick={() => handleChangeGraphSettings({ autoRotate: !graphSettings.autoRotate })}
              style={graphSettings.autoRotate ? { borderColor: activePalette.accent } : undefined}
              className={`hidden rounded-[2px] border px-2.5 py-1 text-[11px] transition-colors whitespace-nowrap md:inline-flex ${
                graphSettings.autoRotate
                  ? 'bg-white/10 text-white'
                  : 'border-white/15 bg-black/40 text-white/75 hover:border-white/45 hover:text-white'
              }`}
            >
              Orbite
            </button>
            <button
              type="button"
              aria-pressed={levelsOpen}
              onClick={() => {
                setLevelsOpen((v) => !v);
                setQuickSettingsOpen(false);
              }}
              className={`rounded-[2px] border px-2.5 py-1 text-[11px] transition-colors whitespace-nowrap ${
                levelsOpen
                  ? 'border-white/75 bg-white/10 text-white'
                  : 'border-white/15 bg-black/40 text-white/85 hover:border-white/50 hover:text-white'
              }`}
            >
              Niveaux
            </button>
            <button
              type="button"
              aria-pressed={quickSettingsOpen}
              onClick={() => {
                setLevelsOpen(false);
                setStudioOpen(false);
                setQuickSettingsOpen((v) => !v);
                if (view !== 'graph') setView('graph');
              }}
              className={`rounded-[2px] border px-2.5 py-1 text-[11px] transition-colors whitespace-nowrap ${
                quickSettingsOpen
                  ? 'border-white/75 bg-white/10 text-white'
                  : 'border-white/15 bg-black/40 text-white/85 hover:border-white/50 hover:text-white'
              }`}
            >
              Réglages
            </button>
            <button
              type="button"
              aria-pressed={studioOpen}
              onClick={() => {
                setLevelsOpen(false);
                setQuickSettingsOpen(false);
                setStudioOpen((v) => !v);
                if (view !== 'graph') setView('graph');
              }}
              style={studioOpen ? { borderColor: activePalette.accent } : undefined}
              className={`rounded-[2px] border px-2.5 py-1 text-[11px] transition-colors whitespace-nowrap ${
                studioOpen
                  ? 'bg-white/12 font-semibold text-white'
                  : 'border-white/20 bg-white/5 text-white hover:border-white/55'
              }`}
            >
              Studio
            </button>
          </div>
        </header>

        {/* Central Viewport + optional Niveaux drawer + Right Inspector */}
        <div className="relative flex flex-1 overflow-hidden">
          {/* Niveaux popover (vault stats, period filter, orphans, link types, sync, Add memory) */}
          {levelsOpen && (
            <div
              role="dialog"
              aria-label="Niveaux, filtres et ajout de mémoire"
              className="ku-panel-in ku-glass-panel absolute top-3 right-3 z-30 flex max-h-[calc(100%-4.25rem)] w-[302px] max-w-[calc(100%-1.5rem)] flex-col overflow-y-auto rounded-[2px] border border-white/15 p-3.5 space-y-3.5"
            >
              <div className="flex items-center justify-between border-b border-[#1f1f1f] pb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#e5e5e5]">
                  Niveaux & Filtres
                </span>
                <button
                  type="button"
                  onClick={() => setLevelsOpen(false)}
                  aria-label="Fermer Niveaux"
                  className="text-[#737373] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Vault counts */}
              <div className="grid grid-cols-3 border border-[#1f1f1f] bg-black text-center">
                <div className="py-2">
                  <div className="text-sm font-semibold text-white">{nodes.length}</div>
                  <div className="text-[9.5px] text-[#737373]">Notes</div>
                </div>
                <div className="border-x border-[#1f1f1f] py-2">
                  <div className="text-sm font-semibold text-white">{activeRegionCount}</div>
                  <div className="text-[9.5px] text-[#737373]">Domaines</div>
                </div>
                <div className="py-2">
                  <div className="text-sm font-semibold text-white">{edges.length}</div>
                  <div className="text-[9.5px] text-[#737373]">Liens</div>
                </div>
              </div>

              {/* Period filter 7j / 30j / Tout */}
              <div className="space-y-1.5">
                <div className="text-[10px] uppercase tracking-wider text-[#737373]">Période</div>
                <div className="grid grid-cols-3 gap-1" role="group" aria-label="Filtre temporel">
                  {([
                    { id: '7d', label: '7j' },
                    { id: '30d', label: '30j' },
                    { id: 'all', label: 'Tout' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={timeRange === opt.id}
                      onClick={() => setTimeRange(opt.id)}
                      className={`rounded-[2px] border py-1 text-[10px] transition-colors ${
                        timeRange === opt.id
                          ? 'border-white bg-[#141414] text-white'
                          : 'border-[#2a2a2a] bg-black text-[#737373] hover:text-[#e5e5e5]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-pressed={showOrphans}
                  onClick={() => setShowOrphans((v) => !v)}
                  className="flex w-full items-center justify-between rounded-[2px] border border-[#2a2a2a] bg-black px-2.5 py-1.5 text-[10.5px] text-[#d4d4d4] hover:border-[#444]"
                >
                  <span>Orphelins affichés</span>
                  <span className={showOrphans ? 'text-[#4ade80]' : 'text-[#525252]'}>
                    {showOrphans ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>

              {/* Link categories */}
              <div className="space-y-1 border-t border-[#1f1f1f] pt-3 text-[10.5px]">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-[#737373]">Types de liens</div>
                <button
                  type="button"
                  onClick={() =>
                    setVisibleEdgeCategories((prev) => ({ ...prev, explicit: !prev.explicit }))
                  }
                  className="flex w-full items-center justify-between rounded-[2px] border border-[#1f1f1f] bg-black px-2.5 py-1.5 text-[#d4d4d4] hover:border-[#333]"
                >
                  <span className={visibleEdgeCategories.explicit ? 'text-white' : 'text-[#525252]'}>
                    Relations Notion
                  </span>
                  <span className="text-[10px] text-[#737373]">{edgeCounts.explicit}</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setVisibleEdgeCategories((prev) => ({ ...prev, computed: !prev.computed }))
                  }
                  className="flex w-full items-center justify-between rounded-[2px] border border-[#1f1f1f] bg-black px-2.5 py-1.5 text-[#d4d4d4] hover:border-[#333]"
                >
                  <span className={visibleEdgeCategories.computed ? 'text-white' : 'text-[#525252]'}>
                    Groupements calculés
                  </span>
                  <span className="text-[10px] text-[#737373]">{edgeCounts.computed}</span>
                </button>
              </div>

              {/* Ajouter une mémoire (moved cleanly inside Niveaux) */}
              <div className="space-y-2 border-t border-[#1f1f1f] pt-3">
                <TeachMemoryForm compact onAdd={({ type, text }) => handleAddLocalMemory({ type, text })} />
                {localMemories.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="text-[9.5px] uppercase tracking-wider text-[#737373]">
                      Mémoires récentes
                    </div>
                    {localMemories.slice(0, 4).map((mem) => (
                      <button
                        key={mem.id}
                        type="button"
                        onClick={() => {
                          handleFocusInGraph(mem.id);
                          setLevelsOpen(false);
                        }}
                        className="flex w-full items-center justify-between gap-2 rounded-[2px] border border-transparent px-1.5 py-1 text-left text-[10.5px] text-[#d4d4d4] hover:border-[#2a2a2a] hover:text-white"
                      >
                        <span className="truncate">{mem.title}</span>
                        <span className="shrink-0 text-[9px] uppercase text-[#737373]">{mem.type}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Sync & New Notion Page */}
              <div className="flex items-center gap-1.5 border-t border-[#1f1f1f] pt-3 text-[10.5px]">
                <button
                  type="button"
                  onClick={() => loadWorkspace({ refresh: true })}
                  disabled={syncing || loadingInitial}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[2px] border border-[#333] bg-black py-1.5 text-[#e5e5e5] hover:border-white disabled:opacity-40"
                >
                  <RefreshCw className={`h-3 w-3 ${syncing ? 'animate-spin' : ''}`} />
                  <span>Synchroniser</span>
                </button>
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => {
                    setLevelsOpen(false);
                    openCreateModal();
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[2px] border border-[#333] bg-black py-1.5 text-[#e5e5e5] hover:border-white disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" />
                  <span>Nouvelle page</span>
                </button>
              </div>
              <div className="flex items-center justify-between">
                {connected && snapshot?.syncedAt ? (
                  <SyncTimeLabel syncedAt={snapshot.syncedAt} />
                ) : (
                  <span className="text-[10px] text-[#525252]">Notion non connecté</span>
                )}
                <PWAInstallButton variant="compact" />
              </div>
            </div>
          )}

          <main className="relative min-w-0 flex-1 overflow-hidden bg-black">
            {globalError && (
              <div
                role="alert"
                className="absolute top-3 left-1/2 z-30 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-start gap-2 rounded-[2px] border border-red-500/40 bg-[#0d0505] px-3.5 py-2 text-[11px] text-red-200 sm:items-center"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 sm:mt-0" />
                <span className="min-w-0 break-words leading-snug">{globalError}</span>
                <button
                  type="button"
                  onClick={() => setGlobalError(null)}
                  aria-label="Fermer l’alerte"
                  className="ml-1 shrink-0 text-red-300/80 hover:text-red-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {loadingInitial ? (
              <div className="flex h-full items-center justify-center bg-black">
                <div className="flex items-center gap-2.5 text-xs text-[#a3a3a3]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                  <span>Connexion à l’API officielle Notion…</span>
                </div>
              </div>
            ) : view === 'home' ? (
              <HomeOverview
                snapshot={snapshot}
                domains={domains}
                syncing={syncing}
                autoSyncEnabled={autoSyncEnabled}
                selectedNodeId={selectedNodeId}
                onSync={() => loadWorkspace({ refresh: true })}
                onOpenGraph={(domainId) => {
                  setSelectedDomainIds(domainId ? [domainId] : null);
                  setView('graph');
                }}
                onOpenExplorer={(domainId) => {
                  setSelectedDomainIds(domainId ? [domainId] : null);
                  setView('explorer');
                }}
                onOpenDatabases={() => setView('databases')}
                onOpenSettings={() => setView('settings')}
                onSelectNode={setSelectedNodeId}
                onCreatePage={() => openCreateModal()}
                onFocusSearch={() => {
                  setView('graph');
                }}
              />
            ) : view === 'changes' ? (
              <ChangesTab graphSettings={graphSettings} onPendingCountChange={setPendingNotesCount} />
            ) : view === 'settings' ? (
              <ConnectionView
                status={status}
                snapshot={snapshot}
                domains={domains}
                syncing={syncing}
                scanningMentions={scanningMentions}
                autoSyncEnabled={autoSyncEnabled}
                graphSettings={graphSettings}
                onUpdateDomains={handleUpdateDomains}
                onSync={() => loadWorkspace({ refresh: true })}
                onScanMentions={() => loadWorkspace({ refresh: true, scanMentions: true })}
                onToggleAutoSync={handleToggleAutoSync}
                onChangeGraphSettings={handleChangeGraphSettings}
              />
            ) : view === 'analytics' ? (
              <AnalyticsView
                nodes={visibleNodes}
                edges={visibleEdges}
                domains={domains}
                selectedDomainIds={selectedDomainIds}
                onSelectDomainFilter={(domainId) => setSelectedDomainIds(domainId ? [domainId] : null)}
                onFocusNode={handleFocusInGraph}
              />
            ) : view === 'reader' ? (
              <ReaderView
                node={selectedNode}
                allNodes={nodes}
                edges={edges}
                domains={domains}
                onSelectNode={setSelectedNodeId}
                onFocusInGraph={handleFocusInGraph}
                onBackToUniverse={() => setView('graph')}
              />
            ) : view === 'graph' ? (
              <div className="relative h-full w-full bg-black">
                <BrainGraph
                  nodes={visibleNodes}
                  edges={visibleEdges}
                  domains={domains}
                  selectedDomainIds={selectedDomainIds}
                  visibleEdgeCategories={visibleEdgeCategories}
                  selectedNodeId={selectedNodeId}
                  focusNodeSeq={focusNodeSeq}
                  searchQuery={searchQuery}
                  settings={graphSettings}
                  recentNodeIds={recentNodeIds}
                  recentSyncSeq={recentSyncSeq}
                  growSeq={growSeq}
                  cinemaSeq={cinemaSeq}
                  supernovaSeq={supernovaSeq}
                  showOrphans={showOrphans}
                  onToggleOrphans={() => setShowOrphans((v) => !v)}
                  settingsPanelOpen={quickSettingsOpen}
                  studioOpen={studioOpen}
                  onCloseSettingsPanel={() => setQuickSettingsOpen(false)}
                  onOpenStudio={() => {
                    setQuickSettingsOpen(false);
                    setLevelsOpen(false);
                    setStudioOpen(true);
                  }}
                  onCloseStudio={() => setStudioOpen(false)}
                  onChangeSearchQuery={setSearchQuery}
                  onChangeSettings={handleChangeGraphSettings}
                  onSelectNode={setSelectedNodeId}
                  onResetFilters={handleResetFilters}
                />
                {!connected && (
                  <div className="pointer-events-auto absolute top-3 left-3 z-10 flex items-center gap-2 rounded-[2px] border border-[#2a2a2a] bg-black/85 px-2.5 py-1 text-[10px] text-[#a3a3a3]">
                    <span>
                      {localMemories.length > 0 ? 'Notion déconnecté · mémoires locales' : 'Notion déconnecté'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setView('settings')}
                      className="underline underline-offset-2 text-white hover:text-[#4ade80]"
                    >
                      Connecter
                    </button>
                  </div>
                )}
              </div>
            ) : !connected ? (
              <div className="flex h-full items-center justify-center bg-black p-6">
                <div className="w-full max-w-xl space-y-5 rounded-[2px] border border-[#2a2a2a] bg-[#050505] p-6">
                  <div className="space-y-2">
                    <h2 className="text-base font-semibold text-white">
                      Connectez votre espace Notion réel
                    </h2>
                    <p className="text-xs leading-relaxed text-[#737373]">
                      Knowledge Universe n’affiche aucune donnée simulée. Notion reste l’unique source de vérité pour vos pages, bases de données et relations.
                    </p>
                  </div>

                  {status?.error && (
                    <div className="rounded-[2px] border border-amber-500/30 bg-black px-3.5 py-2.5 text-[11px] text-amber-200 space-y-1">
                      <p className="font-medium">{status.error.message}</p>
                      <p className="text-amber-100/70 leading-relaxed">{status.error.hint}</p>
                    </div>
                  )}

                  <ol className="list-decimal space-y-1.5 pl-5 text-[11px] leading-relaxed text-[#a3a3a3]">
                    <li>Créez une intégration interne sur <span className="text-white">notion.so/profile/integrations</span>.</li>
                    <li>Ajoutez votre jeton secret sous le nom <span className="text-white">NOTION_TOKEN</span>.</li>
                    <li>Partagez vos pages racines ou bases avec cette intégration depuis Notion.</li>
                  </ol>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => loadWorkspace({ refresh: true })}
                      disabled={syncing}
                      className="inline-flex items-center gap-2 rounded-[2px] border border-white bg-black px-3.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#141414] disabled:opacity-50"
                    >
                      {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                      <span>Vérifier la connexion</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setView('settings')}
                      className="inline-flex items-center gap-2 rounded-[2px] border border-[#333] bg-black px-3.5 py-1.5 text-[11px] text-[#a3a3a3] hover:border-[#555] hover:text-white"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Réglages</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : nodes.length === 0 ? (
              <div className="flex h-full items-center justify-center bg-black p-6">
                <div className="max-w-md space-y-3 text-center">
                  <Network className="mx-auto h-8 w-8 text-[#525252]" />
                  <h2 className="text-sm font-semibold text-white">Connexion active, aucune page partagée</h2>
                  <p className="text-[11px] leading-relaxed text-[#737373]">
                    Ouvrez vos pages dans Notion → menu ••• → Connexions → ajoutez votre intégration, puis relancez la synchronisation.
                  </p>
                  <button
                    type="button"
                    onClick={() => loadWorkspace({ refresh: true })}
                    className="inline-flex items-center gap-1.5 rounded-[2px] border border-white bg-black px-3.5 py-1.5 text-[11px] text-white hover:bg-[#141414]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Synchroniser</span>
                  </button>
                </div>
              </div>
            ) : view === 'explorer' ? (
              <ExplorerView
                nodes={nodes}
                edges={edges}
                domains={domains}
                selectedDomainIds={selectedDomainIds}
                searchQuery={searchQuery}
                selectedNodeId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
                onFocusInGraph={handleFocusInGraph}
                onResetFilters={handleResetFilters}
                onCreatePage={() => openCreateModal()}
              />
            ) : (
              <DatabasesView
                databases={databases}
                onSelectNode={setSelectedNodeId}
                onNewPageInDatabase={(dbId) => openCreateModal(dbId)}
              />
            )}
          </main>

          {/* Right Inspector Drawer */}
          {selectedNode && (connected || isLocalMemoryId(selectedNode.id)) && (
            <>
              <div
                className="fixed inset-0 z-30 bg-black/60 xl:hidden"
                onClick={() => setSelectedNodeId(null)}
                aria-hidden="true"
              />
              <div className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[380px] sm:max-w-[380px] xl:static xl:z-auto xl:w-auto xl:max-w-none">
                <PageInspector
                  node={selectedNode}
                  allNodes={nodes}
                  edges={edges}
                  domains={domains}
                  onClose={() => setSelectedNodeId(null)}
                  onSelectNode={(id) => setSelectedNodeId(id)}
                  onFocusInGraph={handleFocusInGraph}
                  onOpenReader={handleOpenReader}
                  onAddLocalMemory={handleAddLocalMemory}
                  onDeleteLocalMemory={handleDeleteLocalMemory}
                  onWorkspaceChanged={() => loadWorkspace({ refresh: true })}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create Page Modal */}
      <CreatePageModal
        open={createModalOpen}
        databases={databases}
        pages={nodes.filter((n) => n.kind === 'page')}
        initialParentId={createParentId}
        onClose={() => setCreateModalOpen(false)}
        onCreated={async (createdId) => {
          await loadWorkspace({ refresh: true });
          setSelectedNodeId(createdId);
        }}
      />

      {/* Real-time synchronization toast */}
      {syncToast && syncToast.visible && (
        <div
          role="status"
          aria-live="polite"
          className="ku-panel-in fixed top-14 left-1/2 z-40 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-[2px] border border-[#2a2a2a] bg-[#050505] px-3 py-1.5 text-[11px] text-[#e5e5e5]"
        >
          <Check
            className={`h-3 w-3 shrink-0 ${
              syncToast.kind === 'none' ? 'text-[#737373]' : 'text-[#4ade80]'
            }`}
          />
          <span className="truncate">{syncToast.message}</span>
          {syncToast.focusNodeId && (
            <button
              type="button"
              onClick={() => {
                if (syncToast.focusNodeId) {
                  handleFocusInGraph(syncToast.focusNodeId);
                }
                setSyncToast(null);
              }}
              className="ml-1 shrink-0 text-[10px] underline underline-offset-2 text-white whitespace-nowrap"
            >
              Voir
            </button>
          )}
          <button
            type="button"
            onClick={() => setSyncToast(null)}
            aria-label="Fermer la notification"
            className="ml-1 shrink-0 text-[#737373] hover:text-white"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
