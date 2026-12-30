import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Compass, ExternalLink, Link2, Loader2 } from 'lucide-react';
import type {
  DomainConfig,
  PageDetailResponse,
  UniverseEdge,
  UniverseNode,
} from '../types/universe.ts';
import { formatRelativeDate, resolveNodeDomain } from '../lib/domains.ts';
import { fetchPageDetail } from '../lib/notionApi.ts';
import { isLocalMemoryId } from '../lib/localMemories.ts';

interface ReaderViewProps {
  node: UniverseNode | null;
  allNodes: UniverseNode[];
  edges: UniverseEdge[];
  domains: DomainConfig[];
  onSelectNode: (nodeId: string) => void;
  onFocusInGraph: (nodeId: string) => void;
  onBackToUniverse: () => void;
}

export function ReaderView({
  node,
  allNodes,
  edges,
  domains,
  onSelectNode,
  onFocusInGraph,
  onBackToUniverse,
}: ReaderViewProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<PageDetailResponse | null>(null);

  const isLocal = Boolean(node && isLocalMemoryId(node.id));
  const nodeById = useMemo(() => new Map(allNodes.map((n) => [n.id, n])), [allNodes]);

  useEffect(() => {
    setDetail(null);
    setError(null);
    if (!node || isLocal || node.kind !== 'page') {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchPageDetail(node.id)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Impossible de charger cette note.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isLocal, node]);

  const activeNode = detail?.node || node;
  const domain = activeNode ? resolveNodeDomain(activeNode, domains) : null;

  const neighbors = useMemo(() => {
    if (!activeNode) return [];
    const seen = new Set<string>();
    const out: Array<{ node: UniverseNode; label: string }> = [];
    for (const e of edges) {
      if (e.source !== activeNode.id && e.target !== activeNode.id) continue;
      const otherId = e.source === activeNode.id ? e.target : e.source;
      if (seen.has(otherId)) continue;
      const target = nodeById.get(otherId);
      if (target) {
        seen.add(otherId);
        out.push({ node: target, label: e.label });
      }
    }
    return out;
  }, [activeNode, edges, nodeById]);

  const localText =
    activeNode?.properties?.Contenu?.value ||
    Object.values(activeNode?.properties || {})
      .map((p) => p.value)
      .filter(Boolean)
      .join('\n\n');

  return (
    <div className="flex h-full w-full overflow-hidden bg-black text-[#e5e5e5]">
      {/* Compact note switcher sidebar */}
      <div className="hidden w-60 shrink-0 flex-col border-r border-[#1f1f1f] bg-black p-3 md:flex">
        <div className="mb-2.5 flex items-center justify-between px-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-[#737373]">
            Notes ({allNodes.length})
          </span>
        </div>
        <div className="flex-1 space-y-0.5 overflow-y-auto pr-1">
          {allNodes.slice(0, 80).map((item) => {
            const d = resolveNodeDomain(item, domains);
            const active = activeNode?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectNode(item.id)}
                className={`flex w-full items-center gap-2 rounded-[2px] border px-2 py-1.5 text-left text-[11px] transition-colors ${
                  active
                    ? 'border-[#333] bg-[#0d0d0d] text-white'
                    : 'border-transparent text-[#a3a3a3] hover:border-[#1f1f1f] hover:text-white'
                }`}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-[1px]"
                  style={{ backgroundColor: d.color }}
                />
                <span className="truncate">{item.title}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main distraction-free reader canvas */}
      <div className="flex-1 overflow-y-auto px-5 py-6 sm:px-10 lg:px-14">
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBackToUniverse}
              className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#333] bg-black px-3 py-1.5 text-[11px] text-[#e5e5e5] hover:border-white hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Retour au Cerveau</span>
            </button>

            {activeNode && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onFocusInGraph(activeNode.id)}
                  className="inline-flex items-center gap-1.5 rounded-[2px] border border-white bg-black px-3 py-1.5 text-[11px] text-white hover:bg-[#141414]"
                >
                  <Compass className="h-3.5 w-3.5" />
                  <span>Centrer</span>
                </button>
                {activeNode.url && (
                  <a
                    href={activeNode.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#333] bg-black px-3 py-1.5 text-[11px] text-[#e5e5e5] hover:border-white"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Notion</span>
                  </a>
                )}
              </div>
            )}
          </div>

          {!activeNode ? (
            <div className="rounded-[2px] border border-[#2a2a2a] bg-[#050505] p-10 text-center">
              <h2 className="text-sm font-semibold text-white">Lecteur prêt</h2>
              <p className="mt-2 text-xs text-[#737373]">
                Sélectionnez un nœud dans la vue Cerveau ou dans la liste à gauche pour lire son contenu.
              </p>
            </div>
          ) : (
            <article className="space-y-6 rounded-[2px] border border-[#2a2a2a] bg-[#050505] p-6 sm:p-8">
              <header className="space-y-3 border-b border-[#1f1f1f] pb-5">
                <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-[#737373]">
                  {domain && (
                    <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#2a2a2a] bg-black px-2 py-0.5 text-[#e5e5e5]">
                      <span
                        className="h-2 w-2 rounded-[1px]"
                        style={{ backgroundColor: domain.color }}
                      />
                      <span>{domain.label}</span>
                    </span>
                  )}
                  <span className="rounded-[2px] border border-[#1f1f1f] bg-black px-2 py-0.5">
                    {isLocal ? 'Mémoire locale' : activeNode.kind === 'database' ? 'Base Notion' : 'Note Notion'}
                  </span>
                  <span className="text-[10px]">
                    Modifié {formatRelativeDate(activeNode.lastEditedTime)}
                  </span>
                </div>
                <h1 className="text-xl font-semibold tracking-tight text-white">
                  {activeNode.icon ? `${activeNode.icon} ` : ''}
                  {activeNode.title}
                </h1>
                {activeNode.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {activeNode.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-[2px] border border-[#2a2a2a] bg-black px-2 py-0.5 text-[10px] text-[#a3a3a3]"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </header>

              {loading ? (
                <div className="flex items-center gap-2 py-6 text-xs text-[#737373]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                  <span>Chargement de la note…</span>
                </div>
              ) : error ? (
                <div className="rounded-[2px] border border-red-500/40 bg-[#0d0505] p-4 text-xs text-red-200">
                  {error}
                </div>
              ) : isLocal ? (
                <div className="space-y-3 text-xs leading-relaxed text-[#e5e5e5] whitespace-pre-wrap">
                  {activeNode.properties?.Contenu?.value || localText || 'Aucun contenu renseigné.'}
                </div>
              ) : detail && detail.blocks.length > 0 ? (
                <div className="space-y-3 text-xs leading-relaxed text-[#d4d4d4]">
                  {detail.blocks.map((blk) => {
                    if (blk.type === 'heading_1') {
                      return (
                        <h2 key={blk.id} className="pt-3 text-base font-semibold text-white">
                          {blk.text}
                        </h2>
                      );
                    }
                    if (blk.type === 'heading_2') {
                      return (
                        <h3 key={blk.id} className="pt-2 text-sm font-semibold text-[#e5e5e5]">
                          {blk.text}
                        </h3>
                      );
                    }
                    if (blk.type === 'quote') {
                      return (
                        <blockquote
                          key={blk.id}
                          className="border-l border-[#525252] pl-4 italic text-[#a3a3a3]"
                        >
                          {blk.text}
                        </blockquote>
                      );
                    }
                    if (blk.type === 'code') {
                      return (
                        <pre
                          key={blk.id}
                          className="overflow-x-auto rounded-[2px] border border-[#2a2a2a] bg-black p-3 text-[11px] text-[#e5e5e5]"
                        >
                          {blk.text}
                        </pre>
                      );
                    }
                    if (blk.type === 'divider') {
                      return <hr key={blk.id} className="border-[#1f1f1f]" />;
                    }
                    return (
                      <p key={blk.id} className="text-[#d4d4d4]">
                        {blk.type === 'bulleted_list_item' ? `• ${blk.text}` : blk.text}
                      </p>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-[#737373]">
                  {localText || 'Cette page ne contient pas encore de blocs de texte.'}
                </p>
              )}

              {neighbors.length > 0 && (
                <footer className="border-t border-[#1f1f1f] pt-5">
                  <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-medium text-[#a3a3a3]">
                    <Link2 className="h-3.5 w-3.5 text-[#737373]" />
                    <span>Connexions ({neighbors.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {neighbors.map(({ node: nb }) => {
                      const d = resolveNodeDomain(nb, domains);
                      return (
                        <button
                          key={nb.id}
                          type="button"
                          onClick={() => onSelectNode(nb.id)}
                          className="inline-flex items-center gap-1.5 rounded-[2px] border border-[#2a2a2a] bg-black px-2.5 py-1 text-[11px] text-[#e5e5e5] hover:border-white hover:text-white"
                        >
                          <span
                            className="h-2 w-2 rounded-[1px]"
                            style={{ backgroundColor: d.color }}
                          />
                          <span className="max-w-[200px] truncate">{nb.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </footer>
              )}
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
