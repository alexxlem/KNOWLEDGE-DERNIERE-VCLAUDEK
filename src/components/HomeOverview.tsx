import { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Database,
  FileText,
  Loader2,
  Network,
  Plus,
  RefreshCw,
  Search,
  Settings,
} from 'lucide-react';
import {
  UNCLASSIFIED_DOMAIN,
  type DomainConfig,
  type WorkspaceSnapshot,
} from '../types/universe.ts';
import { formatRelativeDate, resolveNodeDomain } from '../lib/domains.ts';

interface HomeOverviewProps {
  snapshot: WorkspaceSnapshot | null;
  domains: DomainConfig[];
  syncing: boolean;
  autoSyncEnabled: boolean;
  selectedNodeId: string | null;
  onSync: () => void;
  onOpenGraph: (domainId?: string | null) => void;
  onOpenExplorer: (domainId?: string | null) => void;
  onOpenDatabases: () => void;
  onOpenSettings: () => void;
  onSelectNode: (nodeId: string) => void;
  onCreatePage: () => void;
  onFocusSearch: () => void;
}

export function HomeOverview({
  snapshot,
  domains,
  syncing,
  autoSyncEnabled,
  selectedNodeId,
  onSync,
  onOpenGraph,
  onOpenExplorer,
  onOpenDatabases,
  onOpenSettings,
  onSelectNode,
  onCreatePage,
  onFocusSearch,
}: HomeOverviewProps) {
  const status = snapshot?.status || null;
  const connected = Boolean(status?.connected);
  const nodes = snapshot?.nodes || [];
  const edges = snapshot?.edges || [];
  const databases = snapshot?.databases || [];

  const { recentNodes, domainSummary, explicitLinkCount, degreeMap } = useMemo(() => {
    const degrees = new Map<string, number>();
    let explicit = 0;
    for (const e of edges) {
      if (e.category !== 'explicit') continue;
      explicit++;
      degrees.set(e.source, (degrees.get(e.source) || 0) + 1);
      degrees.set(e.target, (degrees.get(e.target) || 0) + 1);
    }

    const counts = new Map<string, number>();
    for (const n of nodes) {
      const dom = resolveNodeDomain(n, domains);
      counts.set(dom.id, (counts.get(dom.id) || 0) + 1);
    }

    const sortedNodes = [...nodes]
      .sort((a, b) => {
        const ta = new Date(a.lastEditedTime).getTime() || 0;
        const tb = new Date(b.lastEditedTime).getTime() || 0;
        return tb - ta;
      })
      .slice(0, 7);

    const allDomains = [...domains, UNCLASSIFIED_DOMAIN]
      .map((dom) => ({
        domain: dom,
        count: counts.get(dom.id) || 0,
      }))
      .filter((entry) => entry.count > 0 || entry.domain.id !== UNCLASSIFIED_DOMAIN.id)
      .sort((a, b) => b.count - a.count);

    return {
      recentNodes: sortedNodes,
      domainSummary: allDomains,
      explicitLinkCount: explicit,
      degreeMap: degrees,
    };
  }, [domains, edges, nodes]);

  if (!connected) {
    return (
      <div className="h-full overflow-y-auto bg-[#080B11] px-4 py-8 sm:px-6 sm:py-12 ku-canvas-grid">
        <div className="mx-auto max-w-2xl space-y-6 rounded-xl border border-slate-800/90 bg-[#0E131D]/94 p-6 sm:p-8">
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#7AA2F7]">Où commencer</p>
            <h1 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl" style={{ textWrap: 'balance' }}>
              Connectez votre espace Notion pour démarrer
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Knowledge Universe organise vos pages, bases de données et relations Notion dans un espace de travail visuel unique, sans données simulées ni base parallèle.
            </p>
          </div>

          {status?.error && (
            <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-medium">{status.error.message}</p>
                <p className="leading-relaxed text-amber-100/85">{status.error.hint}</p>
              </div>
            </div>
          )}

          <ol className="space-y-3 border-t border-slate-800/80 pt-5 text-xs leading-relaxed text-slate-300">
            <li className="flex gap-3">
              <span className="font-mono-data text-slate-400">01.</span>
              <span>
                Créez une intégration interne sur <span className="font-mono-data text-slate-100">notion.so/profile/integrations</span>.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono-data text-slate-400">02.</span>
              <span>
                Ajoutez son jeton côté serveur dans <strong>Secrets</strong> sous le nom <span className="font-mono-data text-slate-100">NOTION_TOKEN</span>.
              </span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono-data text-slate-400">03.</span>
              <span>
                Dans Notion, ouvrez vos pages ou bases → menu <strong>••• → Connexions</strong> → sélectionnez votre intégration, puis synchronisez.
              </span>
            </li>
          </ol>

          <div className="flex flex-wrap items-center gap-3 border-t border-slate-800/80 pt-5">
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              className="ku-btn-hover inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#7AA2F7] px-4 py-2 text-xs font-semibold text-[#080B11] hover:bg-[#90B4FF] disabled:opacity-60 whitespace-nowrap"
            >
              {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>{syncing ? 'Synchronisation…' : 'Vérifier la connexion'}</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="ku-btn-hover inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Réglages &amp; domaines</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (nodes.length === 0) {
    return (
      <div className="h-full overflow-y-auto bg-[#080B11] px-4 py-8 sm:px-6 sm:py-12 ku-canvas-grid">
        <div className="mx-auto max-w-xl space-y-5 rounded-xl border border-slate-800/90 bg-[#0E131D]/94 p-6 sm:p-8">
          <div className="space-y-2">
            <p className="text-xs font-medium text-emerald-300">Connexion Notion active</p>
            <h1 className="text-xl font-semibold tracking-tight text-slate-100" style={{ textWrap: 'balance' }}>
              Partagez vos premières pages avec l’intégration
            </h1>
            <p className="text-sm leading-relaxed text-slate-300">
              Votre jeton serveur fonctionne, mais aucune page ni base Notion n’est encore autorisée pour cette intégration.
            </p>
          </div>
          <ol className="space-y-2.5 border-t border-slate-800/80 pt-4 text-xs leading-relaxed text-slate-300">
            <li>1. Ouvrez une page ou base racine dans Notion.</li>
            <li>2. Cliquez sur <strong>••• → Connexions</strong> puis ajoutez votre intégration Knowledge Universe.</li>
            <li>3. Revenez ici et cliquez sur <strong>Synchroniser</strong> pour peupler votre cerveau visuel.</li>
          </ol>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onSync}
              disabled={syncing}
              className="ku-btn-hover inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#7AA2F7] px-4 py-2 text-xs font-semibold text-[#080B11] hover:bg-[#90B4FF] disabled:opacity-60"
            >
              {syncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>Synchroniser maintenant</span>
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-md border border-slate-700 px-4 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Voir le guide complet</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const pageCount = nodes.filter((n) => n.kind === 'page').length;
  const maxDomainCount = Math.max(1, ...domainSummary.map((d) => d.count));

  return (
    <div className="h-full overflow-y-auto bg-[#080B11] px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Hero / Workspace summary header */}
        <section className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-6">
          <div className="space-y-1.5 min-w-0">
            <p className="text-xs text-slate-400">
              <span>{status?.workspaceName || status?.botName || 'Espace Notion'}</span>
              <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
              <span>
                {syncing
                  ? 'Synchronisation en cours…'
                  : `Synchronisé ${formatRelativeDate(snapshot?.syncedAt || '')}`}
              </span>
              <span aria-hidden="true" className="mx-2 text-slate-600">·</span>
              <span>{autoSyncEnabled ? 'Auto (15 s)' : 'Synchro manuelle'}</span>
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-slate-100 sm:text-2xl" style={{ textWrap: 'balance' }}>
              Votre cerveau Notion au quotidien
            </h1>
            <p className="max-w-2xl text-xs leading-relaxed text-slate-300 sm:text-sm">
              Reprenez vos pages récentes, filtrez par domaine ou basculez dans le Brain View pour explorer vos relations.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenGraph(null)}
              className="ku-btn-hover inline-flex min-h-[40px] items-center gap-2 rounded-md bg-[#7AA2F7] px-4 py-2 text-xs font-semibold text-[#080B11] hover:bg-[#90B4FF] whitespace-nowrap"
            >
              <Network className="h-4 w-4" />
              <span>Ouvrir le Brain View</span>
            </button>
            <button
              type="button"
              onClick={onCreatePage}
              className="ku-btn-hover inline-flex min-h-[40px] items-center gap-1.5 rounded-md border border-slate-700 bg-[#0E131D] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Nouvelle page</span>
            </button>
          </div>
        </section>

        {/* Metrics strip */}
        <section aria-label="Synthèse de l’espace Notion" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => onOpenExplorer(null)}
            className="rounded-xl border border-slate-800/85 bg-[#0E131D]/75 p-4 text-left transition-colors hover:border-slate-700 hover:bg-[#0E131D]"
          >
            <span className="block text-xs text-slate-400">Pages Notion</span>
            <span className="mt-1 block font-mono-data text-xl font-semibold text-slate-100">{pageCount}</span>
          </button>
          <button
            type="button"
            onClick={onOpenDatabases}
            className="rounded-xl border border-slate-800/85 bg-[#0E131D]/75 p-4 text-left transition-colors hover:border-slate-700 hover:bg-[#0E131D]"
          >
            <span className="block text-xs text-slate-400">Bases accessibles</span>
            <span className="mt-1 block font-mono-data text-xl font-semibold text-slate-100">{databases.length}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenGraph(null)}
            className="rounded-xl border border-slate-800/85 bg-[#0E131D]/75 p-4 text-left transition-colors hover:border-slate-700 hover:bg-[#0E131D]"
          >
            <span className="block text-xs text-slate-400">Liens explicites</span>
            <span className="mt-1 block font-mono-data text-xl font-semibold text-[#7AA2F7]">{explicitLinkCount}</span>
          </button>
          <button
            type="button"
            onClick={onFocusSearch}
            className="rounded-xl border border-slate-800/85 bg-[#0E131D]/75 p-4 text-left transition-colors hover:border-slate-700 hover:bg-[#0E131D]"
          >
            <span className="block text-xs text-slate-400">Recherche rapide</span>
            <span className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-slate-100">
              <Search className="h-4 w-4 text-[#7AA2F7]" />
              <span>Raccourci ⌘K</span>
            </span>
          </button>
        </section>

        {snapshot?.limits.pagesTruncated && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/8 px-4 py-2.5 text-xs text-amber-200">
            <span>
              Affichage partiel : votre espace dépasse la limite de chargement initial ({snapshot.limits.totalPagesLoaded} pages chargées). Utilisez la recherche globale pour interroger Notion en direct.
            </span>
            <button
              type="button"
              onClick={onFocusSearch}
              className="shrink-0 font-medium text-amber-100 underline underline-offset-2 hover:text-white"
            >
              Rechercher
            </button>
          </div>
        )}

        {/* Two-column daily cockpit: Recent Notion activity + Domain breakdown & quick start */}
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Recent Activity */}
          <section className="space-y-3 lg:col-span-7">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-100">Modifiés récemment dans Notion</h2>
                <p className="text-xs text-slate-400">Cliquez pour lire ou modifier une page, ou ouvrez-la dans le graphe.</p>
              </div>
              <button
                type="button"
                onClick={() => onOpenExplorer(null)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#7AA2F7] hover:underline whitespace-nowrap shrink-0"
              >
                <span>Tout voir</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800/85 bg-[#0E131D]/70">
              {recentNodes.map((node) => {
                const dom = resolveNodeDomain(node, domains);
                const degree = degreeMap.get(node.id) || 0;
                const isSelected = selectedNodeId === node.id;
                return (
                  <div
                    key={node.id}
                    className={`flex items-center justify-between gap-3 px-4 py-3 transition-colors ${
                      isSelected ? 'bg-[#7AA2F7]/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNode(node.id)}
                      className="flex min-w-0 flex-1 items-start gap-3 text-left"
                    >
                      {node.kind === 'database' ? (
                        <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#7AA2F7]" aria-hidden="true" />
                      ) : (
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="truncate text-xs font-medium text-slate-100 sm:text-sm">
                          {node.icon ? `${node.icon} ` : ''}
                          {node.title}
                        </p>
                        <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dom.color }} />
                            <span>{dom.label}</span>
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono-data">{formatRelativeDate(node.lastEditedTime)}</span>
                          {degree > 0 && (
                            <>
                              <span aria-hidden="true" className="text-slate-600">·</span>
                              <span className="font-mono-data">{degree} lien{degree > 1 ? 's' : ''}</span>
                            </>
                          )}
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onSelectNode(node.id);
                        onOpenGraph(null);
                      }}
                      title="Localiser dans le Brain View"
                      aria-label={`Localiser ${node.title} dans le Brain View`}
                      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-800 bg-[#080B11] px-2.5 text-[11px] font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap"
                    >
                      <Compass className="h-3.5 w-3.5 text-[#7AA2F7]" />
                      <span className="hidden sm:inline">Graphe</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Domains overview + Daily start guide */}
          <aside className="space-y-6 lg:col-span-5">
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-100">Aperçu par domaines</h2>
                  <p className="text-xs text-slate-400">Ouvrez un domaine directement dans le graphe ou l’explorateur.</p>
                </div>
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="text-xs text-slate-400 hover:text-slate-200 underline underline-offset-2 whitespace-nowrap"
                >
                  Configurer
                </button>
              </div>

              <div className="divide-y divide-slate-800/60 rounded-xl border border-slate-800/85 bg-[#0E131D]/70">
                {domainSummary.map(({ domain, count }) => {
                  const ratio = Math.round((count / maxDomainCount) * 100);
                  return (
                    <div key={domain.id} className="px-4 py-3 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="flex min-w-0 items-center gap-2 font-medium text-slate-200">
                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: domain.color }} />
                          <span className="truncate">{domain.label}</span>
                        </span>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono-data text-slate-300">{count}</span>
                          <button
                            type="button"
                            onClick={() => onOpenGraph(domain.id)}
                            className="text-[11px] font-medium text-[#7AA2F7] hover:underline whitespace-nowrap"
                          >
                            Graphe
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenExplorer(domain.id)}
                            className="text-[11px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
                          >
                            Liste
                          </button>
                        </div>
                      </div>
                      <div className="h-1 w-full overflow-hidden rounded-full bg-slate-800/90">
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${count === 0 ? 0 : Math.max(6, ratio)}%`,
                            backgroundColor: domain.color,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="space-y-2.5 border-t border-slate-800/80 pt-5">
              <h2 className="text-xs font-semibold text-slate-200">Où commencer chaque jour</h2>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-400">
                <li>
                  <strong className="font-medium text-slate-200">1. Retrouver vite :</strong> appuyez sur <span className="font-mono-data text-slate-300">⌘K</span> (ou Ctrl+K) pour filtrer instantanément ou interroger Notion en direct.
                </li>
                <li>
                  <strong className="font-medium text-slate-200">2. Éditer sans friction :</strong> cliquez n’importe quelle page pour modifier son titre, ses propriétés et ses blocs directement dans Notion.
                </li>
                <li>
                  <strong className="font-medium text-slate-200">3. Explorer les liens :</strong> ouvrez le <strong className="font-medium text-slate-200">Brain View</strong> (3D ou 2D) pour repérer les passerelles entre domaines.
                </li>
              </ul>
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
