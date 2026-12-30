import { useMemo, useState } from 'react';
import { ArrowUpDown, Database, FileText, Network, Plus, RotateCcw } from 'lucide-react';
import type { DomainConfig, UniverseEdge, UniverseNode } from '../types/universe.ts';
import { formatRelativeDate, resolveNodeDomain } from '../lib/domains.ts';

interface ExplorerViewProps {
  nodes: UniverseNode[];
  edges: UniverseEdge[];
  domains: DomainConfig[];
  selectedDomainIds: string[] | null;
  searchQuery: string;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onFocusInGraph: (nodeId: string) => void;
  onResetFilters?: () => void;
  onCreatePage?: () => void;
}

type SortKey = 'title' | 'lastEditedTime' | 'degree' | 'domain';

export function ExplorerView({
  nodes,
  edges,
  domains,
  selectedDomainIds,
  searchQuery,
  selectedNodeId,
  onSelectNode,
  onFocusInGraph,
  onResetFilters,
  onCreatePage,
}: ExplorerViewProps) {
  const [kindFilter, setKindFilter] = useState<'all' | 'page' | 'database'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('lastEditedTime');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const hasActiveFilters = Boolean(
    kindFilter !== 'all' || (selectedDomainIds && selectedDomainIds.length > 0) || searchQuery.trim()
  );

  const rows = useMemo(() => {
    const degreeMap = new Map<string, number>();
    for (const e of edges) {
      if (e.category !== 'explicit') continue;
      degreeMap.set(e.source, (degreeMap.get(e.source) || 0) + 1);
      degreeMap.set(e.target, (degreeMap.get(e.target) || 0) + 1);
    }

    const activeDomains = selectedDomainIds ? new Set(selectedDomainIds) : null;
    const q = searchQuery.trim().toLowerCase();

    return nodes
      .map((node) => ({
        node,
        domain: resolveNodeDomain(node, domains),
        explicitDegree: degreeMap.get(node.id) || 0,
      }))
      .filter(({ node, domain }) => {
        if (kindFilter !== 'all' && node.kind !== kindFilter) return false;
        if (activeDomains && !activeDomains.has(domain.id)) return false;
        if (q) {
          const hay = `${node.title} ${domain.label} ${node.databaseTitle || ''} ${node.tags.join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const mult = sortDir === 'asc' ? 1 : -1;
        switch (sortKey) {
          case 'title':
            return a.node.title.localeCompare(b.node.title, 'fr') * mult;
          case 'domain':
            return a.domain.label.localeCompare(b.domain.label, 'fr') * mult;
          case 'degree':
            return (a.explicitDegree - b.explicitDegree) * mult;
          case 'lastEditedTime':
          default:
            return (new Date(a.node.lastEditedTime).getTime() - new Date(b.node.lastEditedTime).getTime()) * mult;
        }
      });
  }, [nodes, edges, domains, selectedDomainIds, searchQuery, kindFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'title' || key === 'domain' ? 'asc' : 'desc');
    }
  };

  const resetAll = () => {
    setKindFilter('all');
    onResetFilters?.();
  };

  return (
    <div className="flex h-full min-w-0 flex-col bg-[#080B11]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3.5 sm:px-6 sm:py-4">
        <div className="space-y-0.5">
          <h2 className="text-base font-semibold text-slate-100">Explorateur Notion</h2>
          <p className="text-xs text-slate-400">
            <span className="font-mono-data">{rows.length}</span> élément{rows.length > 1 ? 's' : ''} affiché{rows.length > 1 ? 's' : ''} sur <span className="font-mono-data">{nodes.length}</span> chargé{nodes.length > 1 ? 's' : ''}
            {hasActiveFilters && onResetFilters && (
              <button
                type="button"
                onClick={resetAll}
                className="ml-2 inline-flex items-center gap-1 text-[#7AA2F7] hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                <span>Réinitialiser</span>
              </button>
            )}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-800/80 bg-[#0E131D] p-1">
          {([
            ['all', 'Tout'],
            ['page', 'Pages'],
            ['database', 'Bases'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={kindFilter === key}
              onClick={() => setKindFilter(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                kindFilter === key
                  ? 'bg-slate-800 text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <p className="max-w-sm text-sm text-slate-300">
              {nodes.length === 0
                ? 'Aucune page Notion partagée pour le moment.'
                : 'Aucun élément Notion ne correspond à vos filtres actuels.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetAll}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#0E131D] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Réinitialiser les filtres</span>
                </button>
              )}
              {nodes.length === 0 && onCreatePage && (
                <button
                  type="button"
                  onClick={onCreatePage}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#7AA2F7] px-3.5 py-1.5 text-xs font-medium text-[#080B11] hover:bg-[#90B4FF]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Nouvelle page</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile stacked card view (<640px, zero horizontal table scrolling) */}
            <div className="divide-y divide-slate-800/65 sm:hidden" role="list" aria-label="Liste des éléments Notion">
              {rows.map(({ node, domain, explicitDegree }) => {
                const isSelected = node.id === selectedNodeId;
                return (
                  <div
                    key={node.id}
                    role="listitem"
                    className={`flex items-center justify-between gap-3 px-4 py-3 ${
                      isSelected ? 'bg-[#7AA2F7]/10' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectNode(node.id)}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                    >
                      {node.kind === 'database' ? (
                        <Database className="mt-0.5 h-4 w-4 shrink-0 text-[#7AA2F7]" aria-hidden="true" />
                      ) : (
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="truncate text-xs font-medium text-slate-100">
                          {node.icon ? `${node.icon} ` : ''}
                          {node.title}
                        </p>
                        <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-slate-400">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: domain.color }} />
                            <span>{domain.label}</span>
                          </span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono-data">{formatRelativeDate(node.lastEditedTime)}</span>
                          <span aria-hidden="true" className="text-slate-600">·</span>
                          <span className="font-mono-data">{explicitDegree} lien{explicitDegree > 1 ? 's' : ''}</span>
                        </p>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => onFocusInGraph(node.id)}
                      aria-label={`Voir ${node.title} dans le Brain View`}
                      className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-slate-800 bg-[#0E131D] px-2.5 py-1 text-[11px] font-medium text-[#7AA2F7] hover:bg-slate-800 whitespace-nowrap"
                    >
                      <Network className="h-3 w-3" />
                      <span>Voir</span>
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Desktop / tablet sortable table (>=640px) */}
            <table className="hidden w-full border-collapse text-left text-xs sm:table">
              <thead className="sticky top-0 z-10 border-b border-slate-800/90 bg-[#0E131D] text-slate-400">
                <tr>
                  <th
                    aria-sort={sortKey === 'title' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-4 py-3 font-medium xl:px-6"
                  >
                    <button type="button" onClick={() => toggleSort('title')} className="inline-flex items-center gap-1 hover:text-slate-100">
                      Titre <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th
                    aria-sort={sortKey === 'domain' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-3 py-3 font-medium xl:px-4"
                  >
                    <button type="button" onClick={() => toggleSort('domain')} className="inline-flex items-center gap-1 hover:text-slate-100">
                      Domaine <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="hidden lg:table-cell px-4 py-3 font-medium">Source / Base</th>
                  <th
                    aria-sort={sortKey === 'degree' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-3 py-3 font-medium text-right xl:px-4"
                  >
                    <button type="button" onClick={() => toggleSort('degree')} className="inline-flex items-center gap-1 hover:text-slate-100">
                      Liens <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th
                    aria-sort={sortKey === 'lastEditedTime' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className="px-3 py-3 font-medium text-right xl:px-4"
                  >
                    <button type="button" onClick={() => toggleSort('lastEditedTime')} className="inline-flex items-center gap-1 hover:text-slate-100">
                      Modifié <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 font-medium text-right xl:px-6">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {rows.map(({ node, domain, explicitDegree }) => {
                  const isSelected = node.id === selectedNodeId;
                  return (
                    <tr
                      key={node.id}
                      tabIndex={0}
                      aria-selected={isSelected}
                      onClick={() => onSelectNode(node.id)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectNode(node.id);
                        }
                      }}
                      className={`cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-[#7AA2F7] ${
                        isSelected ? 'bg-[#7AA2F7]/10' : 'hover:bg-slate-900/65'
                      }`}
                    >
                      <td className="px-4 py-3 xl:px-6">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {node.kind === 'database' ? (
                            <Database className="h-3.5 w-3.5 shrink-0 text-[#7AA2F7]" />
                          ) : (
                            <FileText className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                          )}
                          <span className="truncate max-w-[200px] lg:max-w-[280px] xl:max-w-[340px] font-medium text-slate-100">
                            {node.icon ? `${node.icon} ` : ''}{node.title}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-slate-300 whitespace-nowrap xl:px-4">
                        <span className="inline-flex items-center gap-2">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: domain.color }} />
                          <span>{domain.label}</span>
                        </span>
                      </td>
                      <td className="hidden lg:table-cell px-4 py-3 text-slate-400 truncate max-w-[200px]">
                        {node.databaseTitle || (node.kind === 'database' ? 'Schéma racine' : 'Page autonome')}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-data text-slate-300 xl:px-4">
                        {explicitDegree}
                      </td>
                      <td className="px-3 py-3 text-right font-mono-data text-slate-400 whitespace-nowrap xl:px-4">
                        {formatRelativeDate(node.lastEditedTime)}
                      </td>
                      <td className="px-4 py-3 text-right xl:px-6">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onFocusInGraph(node.id);
                          }}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-[#7AA2F7] transition-colors hover:bg-[#7AA2F7]/15 whitespace-nowrap"
                        >
                          <Network className="h-3 w-3" />
                          <span>Voir</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </div>
    </div>
  );
}
