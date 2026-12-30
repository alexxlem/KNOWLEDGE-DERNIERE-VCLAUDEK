import { useMemo, useState } from 'react';
import { Activity, CircleDot, Network, Sparkles } from 'lucide-react';
import {
  UNCLASSIFIED_DOMAIN,
  type DomainConfig,
  type UniverseEdge,
  type UniverseNode,
} from '../types/universe.ts';
import { resolveNodeDomain } from '../lib/domains.ts';
import { computeGlobalCorrelations } from '../lib/correlations.ts';

export type AnalyticsSubView = 'wheel' | 'chord' | 'waves';

interface AnalyticsViewProps {
  nodes: UniverseNode[];
  edges: UniverseEdge[];
  domains: DomainConfig[];
  selectedDomainIds: string[] | null;
  onSelectDomainFilter: (domainId: string | null) => void;
  onFocusNode: (nodeId: string) => void;
}

interface DomainStat {
  id: string;
  label: string;
  color: string;
  count: number;
  connections: number;
  share: number;
  nodes: UniverseNode[];
}

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return { x: cx + Math.cos(angleRad) * r, y: cy + Math.sin(angleRad) * r };
}

function describeArcPath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const span = Math.min(Math.PI * 1.999, Math.max(0.001, endAngle - startAngle));
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, startAngle + span);
  const largeArc = span > Math.PI ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function buildSmoothAreaPath(xs: number[], topYs: number[], baseYs: number[]): string {
  if (xs.length === 0) return '';
  let d = `M ${xs[0].toFixed(2)} ${topYs[0].toFixed(2)}`;
  for (let i = 1; i < xs.length; i++) {
    const cx = (xs[i - 1] + xs[i]) / 2;
    d += ` C ${cx.toFixed(2)} ${topYs[i - 1].toFixed(2)}, ${cx.toFixed(2)} ${topYs[i].toFixed(2)}, ${xs[i].toFixed(2)} ${topYs[i].toFixed(2)}`;
  }
  d += ` L ${xs[xs.length - 1].toFixed(2)} ${baseYs[xs.length - 1].toFixed(2)}`;
  for (let i = xs.length - 2; i >= 0; i--) {
    const cx = (xs[i + 1] + xs[i]) / 2;
    d += ` C ${cx.toFixed(2)} ${baseYs[i + 1].toFixed(2)}, ${cx.toFixed(2)} ${baseYs[i].toFixed(2)}, ${xs[i].toFixed(2)} ${baseYs[i].toFixed(2)}`;
  }
  return `${d} Z`;
}

export function AnalyticsView({
  nodes,
  edges,
  domains,
  selectedDomainIds,
  onSelectDomainFilter,
  onFocusNode,
}: AnalyticsViewProps) {
  const [subView, setSubView] = useState<AnalyticsSubView>('wheel');
  const [hoveredDomainId, setHoveredDomainId] = useState<string | null>(null);

  const { domainStats, chordLinks, waveSeries, waveBuckets, totalConnections, orphanCount, correlation } = useMemo(() => {
    const nodeDomainMap = new Map<string, DomainConfig>();
    const degreeMap = new Map<string, number>();
    for (const n of nodes) {
      nodeDomainMap.set(n.id, resolveNodeDomain(n, domains));
      degreeMap.set(n.id, 0);
    }

    const pairMap = new Map<string, { from: string; to: string; weight: number }>();
    let edgeTotal = 0;
    for (const e of edges) {
      const dA = nodeDomainMap.get(e.source);
      const dB = nodeDomainMap.get(e.target);
      if (!dA || !dB) continue;
      edgeTotal++;
      degreeMap.set(e.source, (degreeMap.get(e.source) || 0) + 1);
      degreeMap.set(e.target, (degreeMap.get(e.target) || 0) + 1);
      if (dA.id !== dB.id) {
        const key = dA.id < dB.id ? `${dA.id}::${dB.id}` : `${dB.id}::${dA.id}`;
        const prev = pairMap.get(key);
        if (prev) prev.weight += 1;
        else pairMap.set(key, { from: dA.id, to: dB.id, weight: 1 });
      }
    }

    const grouped = new Map<string, DomainStat>();
    for (const d of [...domains, UNCLASSIFIED_DOMAIN]) {
      grouped.set(d.id, {
        id: d.id,
        label: d.label,
        color: d.color,
        count: 0,
        connections: 0,
        share: 0,
        nodes: [],
      });
    }

    let orphans = 0;
    for (const n of nodes) {
      const dom = nodeDomainMap.get(n.id) || UNCLASSIFIED_DOMAIN;
      const stat = grouped.get(dom.id);
      if (!stat) continue;
      const deg = degreeMap.get(n.id) || 0;
      if (deg === 0) orphans++;
      stat.count += 1;
      stat.connections += deg;
      stat.nodes.push(n);
    }

    const stats = Array.from(grouped.values())
      .filter((s) => s.count > 0)
      .sort((a, b) => b.count - a.count)
      .map((s) => ({ ...s, share: nodes.length > 0 ? s.count / nodes.length : 0 }));

    // Build 8 chronological activity buckets for the Waves view
    const BUCKET_COUNT = 8;
    const timestamps = nodes.map((n) => {
      const t = Date.parse(n.lastEditedTime || n.createdTime || '');
      return Number.isFinite(t) ? t : Date.now();
    });
    const minT = timestamps.length > 0 ? Math.min(...timestamps) : Date.now() - 86_400_000 * 7;
    const maxT = timestamps.length > 0 ? Math.max(...timestamps) : Date.now();
    const spanT = Math.max(86_400_000, maxT - minT);

    const buckets = Array.from({ length: BUCKET_COUNT }, (_, idx) => {
      const ts = minT + (spanT * (idx + 0.5)) / BUCKET_COUNT;
      const dt = new Date(ts);
      return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
    });

    const series = stats.map((st) => {
      const counts = new Array<number>(BUCKET_COUNT).fill(0);
      for (const n of st.nodes) {
        const t = Date.parse(n.lastEditedTime || n.createdTime || '');
        const norm = Number.isFinite(t) ? Math.max(0, Math.min(0.999, (t - minT) / spanT)) : 0.9;
        counts[Math.floor(norm * BUCKET_COUNT)] += 1;
      }
      return { id: st.id, label: st.label, color: st.color, counts };
    });

    const correlationSummary = computeGlobalCorrelations(nodes, edges, nodeDomainMap);

    return {
      domainStats: stats,
      chordLinks: Array.from(pairMap.values()).sort((a, b) => b.weight - a.weight),
      waveSeries: series,
      waveBuckets: buckets,
      totalConnections: edgeTotal,
      orphanCount: orphans,
      correlation: correlationSummary,
    };
  }, [domains, edges, nodes]);

  const activeDomainId = hoveredDomainId || (selectedDomainIds?.length === 1 ? selectedDomainIds[0] : null);
  const activeDomain = domainStats.find((d) => d.id === activeDomainId) || null;

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto bg-[#020308] px-4 py-5 text-[#e5e5e5] sm:px-6 lg:px-8">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
        {/* Header & Sub-view switcher */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/50">
              Analyses du coffre
            </p>
            <h2 className="mt-1 text-base font-semibold tracking-tight text-white">
              Topologie, corrélations & activité
            </h2>
          </div>

          <div
            role="tablist"
            aria-label="Vues d’analyse"
            className="inline-flex items-center gap-1"
          >
            {([
              { id: 'wheel', label: 'Roue', Icon: CircleDot },
              { id: 'chord', label: 'Cordes', Icon: Network },
              { id: 'waves', label: 'Ondes', Icon: Activity },
            ] as const).map(({ id, label, Icon }) => {
              const active = subView === id;
              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setSubView(id)}
                  className={`inline-flex items-center gap-1.5 rounded-[2px] border px-3 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-white/70 bg-white/10 text-white'
                      : 'border-white/10 bg-black/40 text-white/60 hover:border-white/30 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Summary metrics including real global correlation density */}
        <div className="grid grid-cols-2 gap-px border border-white/10 bg-white/10 sm:grid-cols-5">
          {[
            { label: 'Notes & mémoires', value: nodes.length },
            { label: 'Domaines actifs', value: domainStats.length },
            { label: 'Connexions', value: totalConnections },
            { label: 'Corrélation globale', value: `${correlation.densityPct}%`, accent: true },
            { label: 'Orphelins', value: orphanCount },
          ].map((m) => (
            <div key={m.label} className="ku-glass-panel px-4 py-3">
              <div className="text-[10px] uppercase tracking-wider text-white/50">{m.label}</div>
              <div
                className={`font-mono-data mt-1 text-xl font-semibold tracking-tight ${
                  m.accent ? 'text-cyan-300' : 'text-white'
                }`}
              >
                {m.value}
              </div>
            </div>
          ))}
        </div>

        {nodes.length === 0 ? (
          <div className="ku-glass-panel flex min-h-[340px] flex-col items-center justify-center rounded-[2px] border border-white/10 p-8 text-center">
            <Sparkles className="h-7 w-7 text-white/35" />
            <p className="mt-3 text-xs font-semibold text-white">
              Aucune donnée à analyser pour le moment
            </p>
            <p className="mt-1.5 max-w-md text-[11px] text-white/55">
              Connectez votre espace Notion ou ajoutez une mémoire via le panneau Niveaux pour afficher la roue, les cordes et les ondes d’activité.
            </p>
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_292px]">
            {/* Visualization Stage */}
            <div className="ku-glass-panel relative flex min-h-[420px] items-center justify-center overflow-hidden rounded-[2px] border border-white/10 p-4 sm:p-6">
              {subView === 'wheel' && (() => {
                const cx = 240;
                const cy = 240;
                let cursor = -Math.PI / 2;
                const gap = domainStats.length > 1 ? 0.045 : 0;
                const totalShareAngle = Math.PI * 2 - gap * domainStats.length;

                return (
                  <svg
                    viewBox="0 0 480 480"
                    className="h-full max-h-[440px] w-full max-w-[440px]"
                    role="img"
                    aria-label="Roue radiale de répartition des domaines"
                  >
                    <defs>
                      <filter id="kuWheelGlow" x="-40%" y="-40%" width="180%" height="180%">
                        <feGaussianBlur stdDeviation="4" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    </defs>
                    {/* Subtle concentric guide rings */}
                    {[72, 114, 156, 198].map((r) => (
                      <circle
                        key={r}
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill="none"
                        stroke="rgba(148,163,184,0.12)"
                        strokeWidth="1"
                        strokeDasharray={r === 198 ? '2 5' : undefined}
                      />
                    ))}

                    {domainStats.map((d) => {
                      const arcSpan = Math.max(0.06, d.share * totalShareAngle);
                      const start = cursor;
                      const end = cursor + arcSpan;
                      cursor = end + gap;
                      const isActive = !activeDomainId || activeDomainId === d.id;
                      const midAngle = (start + end) / 2;
                      const labelPos = polarToCartesian(cx, cy, 206, midAngle);
                      const radialDepth = 22 + Math.min(48, d.share * 95);
                      const strokeR = 148;

                      return (
                        <g
                          key={d.id}
                          style={{ opacity: isActive ? 1 : 0.24, transition: 'opacity 180ms ease' }}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredDomainId(d.id)}
                          onMouseLeave={() => setHoveredDomainId(null)}
                          onClick={() => onSelectDomainFilter(activeDomainId === d.id ? null : d.id)}
                        >
                          <path
                            d={describeArcPath(cx, cy, strokeR, start, end)}
                            fill="none"
                            stroke={d.color}
                            strokeWidth={radialDepth}
                            strokeLinecap="round"
                            filter="url(#kuWheelGlow)"
                            opacity={0.86}
                          />
                          <path
                            d={describeArcPath(cx, cy, 102, start, end)}
                            fill="none"
                            stroke={d.color}
                            strokeWidth={3}
                            opacity={0.48}
                          />
                          {/* Node ticks inside ring */}
                          {d.nodes.slice(0, 12).map((n, ni) => {
                            const frac = d.nodes.length > 1 ? ni / Math.max(1, Math.min(12, d.nodes.length) - 1) : 0.5;
                            const a = start + 0.02 + frac * Math.max(0.02, end - start - 0.04);
                            const p = polarToCartesian(cx, cy, 114, a);
                            return (
                              <circle
                                key={n.id}
                                cx={p.x}
                                cy={p.y}
                                r={2.5}
                                fill="#ffffff"
                                opacity={0.8}
                              />
                            );
                          })}
                          {arcSpan > 0.34 && (
                            <text
                              x={labelPos.x}
                              y={labelPos.y}
                              textAnchor="middle"
                              dominantBaseline="middle"
                              fill="#E2E8F0"
                              fontSize="10.5"
                              fontWeight="500"
                            >
                              {d.label.length > 14 ? `${d.label.slice(0, 13)}…` : d.label}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    <text
                      x={cx}
                      y={cy - 10}
                      textAnchor="middle"
                      fill="#F8FAFC"
                      fontSize="30"
                      fontWeight="600"
                      className="font-mono-data"
                    >
                      {activeDomain ? activeDomain.count : nodes.length}
                    </text>
                    <text
                      x={cx}
                      y={cy + 14}
                      textAnchor="middle"
                      fill="#94A3B8"
                      fontSize="11"
                    >
                      {activeDomain ? activeDomain.label : 'notes & mémoires'}
                    </text>
                  </svg>
                );
              })()}

              {subView === 'chord' && (() => {
                const cx = 240;
                const cy = 240;
                const r = 172;
                const total = Math.max(1, domainStats.length);
                const arcGap = 0.08;
                const segSpan = (Math.PI * 2 - arcGap * total) / total;
                const angles = new Map<string, { start: number; end: number; mid: number; color: string }>();
                domainStats.forEach((d, idx) => {
                  const start = -Math.PI / 2 + idx * (segSpan + arcGap);
                  const end = start + segSpan;
                  angles.set(d.id, { start, end, mid: (start + end) / 2, color: d.color });
                });

                const maxWeight = Math.max(1, ...chordLinks.map((c) => c.weight));

                return (
                  <svg
                    viewBox="0 0 480 480"
                    className="h-full max-h-[440px] w-full max-w-[440px]"
                    role="img"
                    aria-label="Diagramme en cordes des liens inter-domaines"
                  >
                    <defs>
                      <filter id="kuChordGlow" x="-30%" y="-30%" width="160%" height="160%">
                        <feGaussianBlur stdDeviation="2.6" result="blur" />
                        <feMerge>
                          <feMergeNode in="blur" />
                          <feMergeNode in="SourceGraphic" />
                        </feMerge>
                      </filter>
                    </defs>

                    <circle cx={cx} cy={cy} r={r} fill="none" stroke="rgba(148,163,184,0.12)" strokeWidth="1" />

                    {/* Luminous curved chord arcs with animated synaptic flow */}
                    {chordLinks.map((link) => {
                      const a = angles.get(link.from);
                      const b = angles.get(link.to);
                      if (!a || !b) return null;
                      const p1 = polarToCartesian(cx, cy, r - 6, a.mid);
                      const p2 = polarToCartesian(cx, cy, r - 6, b.mid);
                      const active =
                        !activeDomainId || activeDomainId === link.from || activeDomainId === link.to;
                      const ratio = link.weight / maxWeight;
                      const strokeW = 1.4 + ratio * 6.5;
                      const strokeColor = activeDomainId === link.to ? b.color : a.color;
                      const arcPath = `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${cx} ${cy} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
                      return (
                        <g key={`${link.from}-${link.to}`}>
                          <path
                            d={arcPath}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={strokeW}
                            strokeOpacity={active ? 0.36 : 0.06}
                            strokeLinecap="round"
                            filter={active ? 'url(#kuChordGlow)' : undefined}
                            style={{ transition: 'stroke-opacity 180ms ease' }}
                          />
                          {active && (
                            <path
                              d={arcPath}
                              fill="none"
                              stroke="#f8fafc"
                              strokeWidth={Math.max(1, strokeW * 0.3)}
                              strokeOpacity={0.68}
                              strokeLinecap="round"
                              className="ku-flow-dash"
                              style={{ animationDuration: `${(3.2 - ratio * 1.4).toFixed(2)}s` }}
                            />
                          )}
                        </g>
                      );
                    })}

                    {/* Domain ring arcs */}
                    {domainStats.map((d) => {
                      const pos = angles.get(d.id);
                      if (!pos) return null;
                      const active = !activeDomainId || activeDomainId === d.id;
                      const lbl = polarToCartesian(cx, cy, r + 28, pos.mid);
                      return (
                        <g
                          key={d.id}
                          style={{ opacity: active ? 1 : 0.28, transition: 'opacity 180ms ease' }}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredDomainId(d.id)}
                          onMouseLeave={() => setHoveredDomainId(null)}
                          onClick={() => onSelectDomainFilter(activeDomainId === d.id ? null : d.id)}
                        >
                          <path
                            d={describeArcPath(cx, cy, r, pos.start, pos.end)}
                            fill="none"
                            stroke={d.color}
                            strokeWidth="12"
                            strokeLinecap="round"
                          />
                          <text
                            x={lbl.x}
                            y={lbl.y}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fill="#E2E8F0"
                            fontSize="10.5"
                            fontWeight="500"
                          >
                            {d.label.length > 13 ? `${d.label.slice(0, 12)}…` : d.label}
                          </text>
                        </g>
                      );
                    })}

                    {chordLinks.length === 0 && (
                      <text x={cx} y={cy} textAnchor="middle" fill="#94A3B8" fontSize="12">
                        Aucun lien inter-domaine détecté
                      </text>
                    )}
                  </svg>
                );
              })()}

              {subView === 'waves' && (() => {
                const W = 680;
                const H = 320;
                const padX = 40;
                const padTop = 28;
                const padBottom = 38;
                const plotW = W - padX * 2;
                const plotH = H - padTop - padBottom;
                const count = waveBuckets.length;
                const xs = waveBuckets.map((_, i) => padX + (plotW * i) / Math.max(1, count - 1));
                const totals = waveBuckets.map((_, i) =>
                  waveSeries.reduce((acc, s) => acc + (s.counts[i] || 0), 0)
                );
                const maxTotal = Math.max(1, ...totals);

                let running = new Array<number>(count).fill(0);
                const layers = waveSeries.map((s) => {
                  const base = running.map((v) => padTop + plotH - (v / maxTotal) * plotH);
                  running = running.map((v, i) => v + (s.counts[i] || 0));
                  const top = running.map((v) => padTop + plotH - (v / maxTotal) * plotH);
                  return {
                    ...s,
                    path: buildSmoothAreaPath(xs, top, base),
                  };
                });

                return (
                  <svg
                    viewBox={`0 0 ${W} ${H}`}
                    className="h-full max-h-[380px] w-full"
                    role="img"
                    aria-label="Ondes d’activité empilées par domaine"
                  >
                    {[0.25, 0.5, 0.75, 1].map((frac) => {
                      const y = padTop + plotH * (1 - frac);
                      return (
                        <line
                          key={frac}
                          x1={padX}
                          x2={W - padX}
                          y1={y}
                          y2={y}
                          stroke="rgba(148,163,184,0.12)"
                          strokeDasharray="3 5"
                        />
                      );
                    })}

                    {layers.map((layer) => {
                      const active = !activeDomainId || activeDomainId === layer.id;
                      return (
                        <path
                          key={layer.id}
                          d={layer.path}
                          fill={layer.color}
                          fillOpacity={active ? 0.42 : 0.08}
                          stroke={layer.color}
                          strokeOpacity={active ? 0.85 : 0.2}
                          strokeWidth={active ? 1.5 : 0.8}
                          className="cursor-pointer transition-opacity duration-200"
                          onMouseEnter={() => setHoveredDomainId(layer.id)}
                          onMouseLeave={() => setHoveredDomainId(null)}
                          onClick={() => onSelectDomainFilter(activeDomainId === layer.id ? null : layer.id)}
                        />
                      );
                    })}

                    {waveBuckets.map((lbl, idx) => (
                      <text
                        key={`${lbl}-${idx}`}
                        x={xs[idx]}
                        y={H - 12}
                        textAnchor="middle"
                        fill="#94A3B8"
                        fontSize="10.5"
                        className="font-mono-data"
                      >
                        {lbl}
                      </text>
                    ))}
                  </svg>
                );
              })()}
            </div>

            {/* Interactive domain breakdown & Top inter-domain bridges */}
            <div className="ku-glass-panel flex flex-col gap-3 rounded-[2px] border border-white/10 p-3.5">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-white/70">
                  Domaines
                </h3>
                {selectedDomainIds && (
                  <button
                    type="button"
                    onClick={() => onSelectDomainFilter(null)}
                    className="text-[10px] text-white underline underline-offset-2"
                  >
                    Réinitialiser
                  </button>
                )}
              </div>

              <div className="space-y-1.5 overflow-y-auto max-h-[250px] pr-1">
                {domainStats.map((d) => {
                  const pct = Math.round(d.share * 100);
                  const active = activeDomainId === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onMouseEnter={() => setHoveredDomainId(d.id)}
                      onMouseLeave={() => setHoveredDomainId(null)}
                      onClick={() => onSelectDomainFilter(selectedDomainIds?.includes(d.id) ? null : d.id)}
                      className={`w-full rounded-[2px] border px-2.5 py-2 text-left transition-colors ${
                        active
                          ? 'border-white/70 bg-white/10'
                          : 'border-white/10 bg-black/35 hover:border-white/30'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-[1px]"
                            style={{ backgroundColor: d.color }}
                          />
                          <span className="truncate font-semibold text-[#e5e5e5]">{d.label}</span>
                        </span>
                        <span className="font-mono-data text-[10px] text-white/65 shrink-0">{d.count}</span>
                      </div>
                      <div className="mt-1.5 h-[2px] w-full bg-white/10">
                        <div
                          className="h-full transition-all duration-300"
                          style={{ width: `${Math.max(4, pct)}%`, backgroundColor: d.color }}
                        />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[9.5px] text-white/50">
                        <span>{pct}%</span>
                        <span>{d.connections} lien{d.connections > 1 ? 's' : ''}</span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {correlation.bridges.length > 0 && (
                <div className="border-t border-white/10 pt-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[9.5px] font-semibold uppercase tracking-wider text-white/60">
                      Top ponts inter-domaines
                    </span>
                    <span className="font-mono-data text-[9.5px] text-cyan-300">
                      {correlation.crossEdgeCount} lien{correlation.crossEdgeCount > 1 ? 's' : ''}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {correlation.bridges.slice(0, 4).map((b) => (
                      <div key={b.id} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-white/80">
                          <span className="truncate">
                            <span className="inline-block h-1.5 w-1.5 mr-1 align-middle" style={{ backgroundColor: b.fromColor }} />
                            {b.fromLabel}
                            <span className="mx-1 text-white/35">⇄</span>
                            {b.toLabel}
                          </span>
                          <span className="font-mono-data shrink-0 text-white/60">{b.weight}</span>
                        </div>
                        <div className="h-[2px] w-full bg-white/10">
                          <div
                            className="h-full"
                            style={{
                              width: `${Math.max(10, Math.round(b.strength * 100))}%`,
                              background: `linear-gradient(90deg, ${b.fromColor}, ${b.toColor})`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeDomain && activeDomain.nodes.length > 0 && (
                <div className="border-t border-white/10 pt-3">
                  <div className="mb-1.5 text-[9.5px] uppercase tracking-wider text-white/50">
                    Centrer · {activeDomain.label}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {activeDomain.nodes.slice(0, 4).map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => onFocusNode(n.id)}
                        className="max-w-full truncate rounded-[2px] border border-white/15 bg-black/40 px-2 py-1 text-[10px] text-[#e5e5e5] hover:border-white/55 hover:text-white"
                      >
                        {n.title}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
