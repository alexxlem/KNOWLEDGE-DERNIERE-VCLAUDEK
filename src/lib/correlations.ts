import {
  UNCLASSIFIED_DOMAIN,
  type DomainConfig,
  type UniverseEdge,
  type UniverseNode,
} from '../types/universe.ts';

export interface DomainBridge {
  id: string;
  fromId: string;
  fromLabel: string;
  fromColor: string;
  toId: string;
  toLabel: string;
  toColor: string;
  weight: number;
  /** Normalized bridge intensity in [0, 1] relative to the strongest bridge. */
  strength: number;
}

export interface GlobalCorrelationSummary {
  /** Overall correlation density percentage (0..100). */
  densityPct: number;
  /** Number of edges crossing between two distinct domains. */
  crossEdgeCount: number;
  /** Total valid edges considered. */
  totalEdgeCount: number;
  /** Number of active domains containing at least one node. */
  activeDomainCount: number;
  /** Highest bridge weight across domain pairs. */
  maxBridgeWeight: number;
  /** Sorted inter-domain bridges (strongest first). */
  bridges: DomainBridge[];
  /** Per-domain cross-link participation count. */
  domainScores: Map<string, number>;
}

/**
 * Computes real inter-domain correlation bridges and overall density percentage
 * directly from existing Notion nodes and edges (zero mock data).
 */
export function computeGlobalCorrelations(
  nodes: UniverseNode[],
  edges: UniverseEdge[],
  domainMap: Map<string, DomainConfig>
): GlobalCorrelationSummary {
  const domainMeta = new Map<string, { id: string; label: string; color: string }>();
  for (const n of nodes) {
    const dom = domainMap.get(n.id) || UNCLASSIFIED_DOMAIN;
    if (!domainMeta.has(dom.id)) {
      domainMeta.set(dom.id, { id: dom.id, label: dom.label, color: dom.color });
    }
  }

  const pairWeights = new Map<string, { a: string; b: string; weight: number }>();
  const domainScores = new Map<string, number>();
  let totalEdgeCount = 0;
  let crossEdgeCount = 0;

  for (const e of edges) {
    const domA = domainMap.get(e.source);
    const domB = domainMap.get(e.target);
    if (!domA || !domB) continue;
    totalEdgeCount++;
    if (domA.id !== domB.id) {
      crossEdgeCount++;
      domainScores.set(domA.id, (domainScores.get(domA.id) || 0) + 1);
      domainScores.set(domB.id, (domainScores.get(domB.id) || 0) + 1);
      const a = domA.id < domB.id ? domA.id : domB.id;
      const b = domA.id < domB.id ? domB.id : domA.id;
      const key = `${a}::${b}`;
      const prev = pairWeights.get(key);
      if (prev) prev.weight += 1;
      else pairWeights.set(key, { a, b, weight: 1 });
    }
  }

  const sortedPairs = Array.from(pairWeights.values()).sort((x, y) => y.weight - x.weight);
  const maxBridgeWeight = sortedPairs.length > 0 ? sortedPairs[0].weight : 0;

  const bridges: DomainBridge[] = sortedPairs.map((pair) => {
    const metaA = domainMeta.get(pair.a) || UNCLASSIFIED_DOMAIN;
    const metaB = domainMeta.get(pair.b) || UNCLASSIFIED_DOMAIN;
    return {
      id: `${pair.a}::${pair.b}`,
      fromId: pair.a,
      fromLabel: metaA.label,
      fromColor: metaA.color,
      toId: pair.b,
      toLabel: metaB.label,
      toColor: metaB.color,
      weight: pair.weight,
      strength: maxBridgeWeight > 0 ? pair.weight / maxBridgeWeight : 0,
    };
  });

  const activeDomainCount = domainMeta.size;
  const maxDomainPairs = activeDomainCount > 1 ? (activeDomainCount * (activeDomainCount - 1)) / 2 : 1;
  const pairCoverage = activeDomainCount > 1 ? Math.min(1, bridges.length / maxDomainPairs) : 0;
  const crossRatio = totalEdgeCount > 0 ? crossEdgeCount / totalEdgeCount : 0;
  const densityRaw =
    totalEdgeCount === 0
      ? 0
      : activeDomainCount <= 1
        ? Math.min(1, totalEdgeCount / Math.max(1, nodes.length))
        : pairCoverage * 0.55 + crossRatio * 0.45;

  return {
    densityPct: Math.round(Math.max(0, Math.min(100, densityRaw * 100))),
    crossEdgeCount,
    totalEdgeCount,
    activeDomainCount,
    maxBridgeWeight,
    bridges,
    domainScores,
  };
}
