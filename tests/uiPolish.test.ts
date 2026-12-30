import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  classifyNodeBucket,
  createLocalMemoryEntry,
  isLocalMemoryId,
  loadLocalMemories,
  localMemoriesToNodesAndEdges,
  saveLocalMemories,
} from '../src/lib/localMemories.ts';
import {
  DEFAULT_GRAPH_SETTINGS,
  loadGraphSettings,
  saveGraphSettings,
} from '../src/lib/graphSettings.ts';
import { AnalyticsView } from '../src/components/AnalyticsView.tsx';
import { ReaderView } from '../src/components/ReaderView.tsx';
import { computeGlobalCorrelations } from '../src/lib/correlations.ts';
import type { DomainConfig, UniverseEdge, UniverseNode } from '../src/types/universe.ts';

function withMockLocalStorage(fn: () => void) {
  const store = new Map<string, string>();
  const prev = (globalThis as { localStorage?: unknown }).localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
      clear: () => void store.clear(),
    },
  });
  try {
    fn();
  } finally {
    if (prev === undefined) {
      delete (globalThis as { localStorage?: unknown }).localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: prev });
    }
  }
}

const sampleDomains: DomainConfig[] = [
  { id: 'eng', label: 'Ingénierie', color: '#22D3EE', keywords: ['api', 'code'] },
  { id: 'design', label: 'Design', color: '#A78BFA', keywords: ['ui', 'ux'] },
];

const sampleNodes: UniverseNode[] = [
  {
    id: 'n-proj',
    kind: 'database',
    title: 'Projet Atlas',
    icon: '◆',
    url: '',
    parentType: 'workspace',
    parentId: null,
    databaseId: null,
    databaseTitle: 'Projets',
    createdTime: new Date().toISOString(),
    lastEditedTime: new Date().toISOString(),
    archived: false,
    tags: ['project'],
    explicitDomainValue: 'Ingénierie',
    properties: {},
    relationPropertyTargets: [],
  },
  {
    id: 'n-note',
    kind: 'page',
    title: 'Système de design UI',
    icon: '•',
    url: '',
    parentType: 'workspace',
    parentId: null,
    databaseId: null,
    databaseTitle: 'Notes',
    createdTime: new Date().toISOString(),
    lastEditedTime: new Date().toISOString(),
    archived: false,
    tags: ['ui'],
    explicitDomainValue: 'Design',
    properties: {},
    relationPropertyTargets: [],
  },
];

const sampleEdges: UniverseEdge[] = [
  {
    id: 'e-1',
    source: 'n-proj',
    target: 'n-note',
    origin: 'explicit_relation',
    category: 'explicit',
    label: 'Lien',
    weight: 1,
  },
];

test('localMemories persistence, conversion, and bucket classification', () => {
  withMockLocalStorage(() => {
    const entry = createLocalMemoryEntry({
      type: 'fact',
      text: 'Le trou noir garde son horizon des événements vide.',
      domainId: 'eng',
      domainLabel: 'Ingénierie',
      linkedNodeId: 'n-proj',
    });
    assert.equal(isLocalMemoryId(entry.id), true);
    assert.equal(isLocalMemoryId('n-proj'), false);

    saveLocalMemories([entry]);
    const loaded = loadLocalMemories();
    assert.equal(loaded.length, 1);
    assert.equal(loaded[0].id, entry.id);

    const { nodes, edges } = localMemoriesToNodesAndEdges(loaded, sampleNodes);
    assert.equal(nodes.length, 1);
    assert.equal(edges.length, 1);
    assert.equal(classifyNodeBucket(nodes[0]), 'memory');
    assert.equal(classifyNodeBucket(sampleNodes[0]), 'project');
    assert.equal(classifyNodeBucket(sampleNodes[1]), 'note');
  });
});

test('graphSettings persists pulseSpeed (clamped) and showConnections', () => {
  withMockLocalStorage(() => {
    saveGraphSettings({
      ...DEFAULT_GRAPH_SETTINGS,
      pulseSpeed: 1.8,
      showConnections: false,
    });
    const loaded = loadGraphSettings();
    assert.equal(loaded.pulseSpeed, 1.8);
    assert.equal(loaded.showConnections, false);

    saveGraphSettings({
      ...DEFAULT_GRAPH_SETTINGS,
      pulseSpeed: 99,
    });
    assert.equal(loadGraphSettings().pulseSpeed, 2.5);
  });
});

test('AnalyticsView and ReaderView render cleanly via SSR', () => {
  const analyticsHtml = renderToStaticMarkup(
    React.createElement(AnalyticsView, {
      nodes: sampleNodes,
      edges: sampleEdges,
      domains: sampleDomains,
      selectedDomainIds: null,
      onSelectDomainFilter: () => {},
      onFocusNode: () => {},
    })
  );
  assert.match(analyticsHtml, /Roue/);
  assert.match(analyticsHtml, /Cordes/);
  assert.match(analyticsHtml, /Ondes/);
  assert.match(analyticsHtml, /Corrélation globale/);
  assert.match(analyticsHtml, /Ingénierie/);

  const localEntry = createLocalMemoryEntry({
    type: 'note',
    text: 'Note locale vérifiée en lecture seule.',
    domainId: 'design',
    domainLabel: 'Design',
    linkedNodeId: 'n-note',
  });
  const { nodes: localNodes, edges: localEdges } = localMemoriesToNodesAndEdges([localEntry], sampleNodes);
  const readerHtml = renderToStaticMarkup(
    React.createElement(ReaderView, {
      node: localNodes[0],
      allNodes: [...localNodes, ...sampleNodes],
      edges: [...localEdges, ...sampleEdges],
      domains: sampleDomains,
      onSelectNode: () => {},
      onFocusInGraph: () => {},
      onBackToUniverse: () => {},
    })
  );
  assert.match(readerHtml, /Retour au Cerveau/);
  assert.match(readerHtml, /Note locale vérifiée en lecture seule\./);
});

test('computeGlobalCorrelations computes real inter-domain bridges and bounded densityPct', () => {
  const empty = computeGlobalCorrelations([], [], new Map());
  assert.equal(empty.densityPct, 0);
  assert.equal(empty.bridges.length, 0);
  assert.equal(empty.crossEdgeCount, 0);

  const dMap = new Map<string, DomainConfig>([
    ['n-proj', sampleDomains[0]],
    ['n-note', sampleDomains[1]],
    ['n-extra', { id: 'ops', label: 'Ops', color: '#10B981', keywords: [] }],
  ]);
  const extraNode: UniverseNode = {
    ...sampleNodes[1],
    id: 'n-extra',
    title: 'Pipeline',
    explicitDomainValue: 'Ops',
  };
  const testEdges: UniverseEdge[] = [
    { ...sampleEdges[0], id: 'e-1', source: 'n-proj', target: 'n-note' },
    { ...sampleEdges[0], id: 'e-2', source: 'n-proj', target: 'n-note' },
    { ...sampleEdges[0], id: 'e-3', source: 'n-note', target: 'n-extra' },
  ];

  const summary = computeGlobalCorrelations([...sampleNodes, extraNode], testEdges, dMap);
  assert.equal(summary.activeDomainCount, 3);
  assert.equal(summary.totalEdgeCount, 3);
  assert.equal(summary.crossEdgeCount, 3);
  assert.equal(summary.maxBridgeWeight, 2);
  assert.equal(summary.bridges.length, 2);
  assert.equal(summary.bridges[0].weight, 2);
  assert.equal(summary.bridges[0].strength, 1);
  assert.equal(summary.bridges[1].weight, 1);
  assert.ok(summary.densityPct > 0 && summary.densityPct <= 100);
});
