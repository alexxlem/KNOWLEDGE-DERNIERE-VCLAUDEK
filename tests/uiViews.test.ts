import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { HomeOverview } from '../src/components/HomeOverview.tsx';
import { ExplorerView } from '../src/components/ExplorerView.tsx';
import { DatabasesView } from '../src/components/DatabasesView.tsx';
import { ConnectionView } from '../src/components/ConnectionView.tsx';
import { DEFAULT_GRAPH_SETTINGS } from '../src/lib/graphSettings.ts';
import {
  DEFAULT_DOMAINS,
  type UniverseDatabase,
  type UniverseEdge,
  type UniverseNode,
  type WorkspaceSnapshot,
} from '../src/types/universe.ts';

const MOCK_NODES: UniverseNode[] = [
  {
    id: 'mock-page-1',
    kind: 'page',
    title: 'Notes Produit Fictives',
    icon: null,
    url: 'https://notion.so/mock-page-1',
    lastEditedTime: new Date().toISOString(),
    createdTime: new Date().toISOString(),
    parentType: 'workspace',
    parentId: null,
    databaseId: null,
    databaseTitle: null,
    archived: false,
    explicitDomainValue: 'Projets',
    tags: ['produit', 'roadmap'],
    properties: {},
    relationPropertyTargets: [{ propertyName: 'Liens', targetIds: ['mock-page-2'] }],
  },
  {
    id: 'mock-page-2',
    kind: 'page',
    title: 'Architecture Système Démo',
    icon: null,
    url: 'https://notion.so/mock-page-2',
    lastEditedTime: new Date(Date.now() - 3_600_000).toISOString(),
    createdTime: new Date(Date.now() - 86_400_000).toISOString(),
    parentType: 'database_id',
    parentId: 'mock-db-1',
    databaseId: 'mock-db-1',
    databaseTitle: 'Base Technique Fictive',
    archived: false,
    explicitDomainValue: 'Technologie et IA',
    tags: ['architecture'],
    properties: {},
    relationPropertyTargets: [],
  },
  {
    id: 'mock-db-1',
    kind: 'database',
    title: 'Base Technique Fictive',
    icon: null,
    url: 'https://notion.so/mock-db-1',
    lastEditedTime: new Date(Date.now() - 7_200_000).toISOString(),
    createdTime: new Date(Date.now() - 86_400_000).toISOString(),
    parentType: 'workspace',
    parentId: null,
    databaseId: 'mock-db-1',
    databaseTitle: 'Base Technique Fictive',
    archived: false,
    explicitDomainValue: 'Technologie et IA',
    tags: [],
    properties: {},
    relationPropertyTargets: [],
  },
];

const MOCK_EDGES: UniverseEdge[] = [
  {
    id: 'edge-1',
    source: 'mock-page-1',
    target: 'mock-page-2',
    category: 'explicit',
    origin: 'explicit_relation',
    label: 'Relation Notion',
    weight: 1,
  },
  {
    id: 'edge-2',
    source: 'mock-page-2',
    target: 'mock-db-1',
    category: 'explicit',
    origin: 'explicit_parent',
    label: 'Appartient à la base',
    weight: 0.7,
  },
];

const MOCK_DATABASES: UniverseDatabase[] = [
  {
    id: 'mock-db-1',
    title: 'Base Technique Fictive',
    icon: null,
    description: 'Description fictive de test',
    url: 'https://notion.so/mock-db-1',
    lastEditedTime: new Date().toISOString(),
    parentType: 'workspace',
    parentId: null,
    rowCount: 1,
    properties: [
      { id: 'title', name: 'Nom', type: 'title' },
      { id: 'status', name: 'Statut', type: 'status' },
    ],
  },
];

const noop = () => {};

describe('Knowledge Universe UI views (fictive mock data only)', () => {
  it('HomeOverview renders clear onboarding steps when Notion is disconnected', () => {
    const html = renderToStaticMarkup(
      React.createElement(HomeOverview, {
        snapshot: {
          status: {
            configured: false,
            connected: false,
            apiVersion: '2022-06-28',
            domainPropertyHint: null,
            error: {
              code: 'NOT_CONFIGURED',
              message: 'NOTION_TOKEN manquant sur le serveur.',
              hint: 'Ajoutez votre jeton dans Secrets.',
            },
          },
          syncedAt: new Date().toISOString(),
          nodes: [],
          edges: [],
          databases: [],
          limits: {
            pagesTruncated: false,
            totalPagesLoaded: 0,
            totalDatabasesLoaded: 0,
            mentionsScanned: false,
            mentionsScannedCount: 0,
            notices: [],
          },
        },
        domains: DEFAULT_DOMAINS,
        syncing: false,
        autoSyncEnabled: true,
        selectedNodeId: null,
        onSync: noop,
        onOpenGraph: noop,
        onOpenExplorer: noop,
        onOpenDatabases: noop,
        onOpenSettings: noop,
        onSelectNode: noop,
        onCreatePage: noop,
        onFocusSearch: noop,
      })
    );

    assert.match(html, /Où commencer/);
    assert.match(html, /NOTION_TOKEN/);
    assert.match(html, /Vérifier la connexion/);
    assert.match(html, /Réglages/);
  });

  it('HomeOverview renders sharing instructions when connected with zero shared pages', () => {
    const html = renderToStaticMarkup(
      React.createElement(HomeOverview, {
        snapshot: {
          status: {
            configured: true,
            connected: true,
            workspaceName: 'Espace Démo Fictif',
            apiVersion: '2022-06-28',
            domainPropertyHint: null,
          },
          syncedAt: new Date().toISOString(),
          nodes: [],
          edges: [],
          databases: [],
          limits: {
            pagesTruncated: false,
            totalPagesLoaded: 0,
            totalDatabasesLoaded: 0,
            mentionsScanned: false,
            mentionsScannedCount: 0,
            notices: [],
          },
        },
        domains: DEFAULT_DOMAINS,
        syncing: false,
        autoSyncEnabled: true,
        selectedNodeId: null,
        onSync: noop,
        onOpenGraph: noop,
        onOpenExplorer: noop,
        onOpenDatabases: noop,
        onOpenSettings: noop,
        onSelectNode: noop,
        onCreatePage: noop,
        onFocusSearch: noop,
      })
    );

    assert.match(html, /Connexion Notion active/);
    assert.match(html, /Partagez vos premières pages/);
    assert.match(html, /Synchroniser maintenant/);
  });

  it('HomeOverview renders recent pages, domain breakdown, and metrics for populated mock workspace', () => {
    const snapshot: WorkspaceSnapshot = {
      status: {
        configured: true,
        connected: true,
        workspaceName: 'Espace Démo Fictif',
        apiVersion: '2022-06-28',
        domainPropertyHint: null,
      },
      syncedAt: new Date().toISOString(),
      nodes: MOCK_NODES,
      edges: MOCK_EDGES,
      databases: MOCK_DATABASES,
      limits: {
        pagesTruncated: true,
        totalPagesLoaded: 2,
        totalDatabasesLoaded: 1,
        mentionsScanned: false,
        mentionsScannedCount: 0,
        notices: [],
      },
    };

    const html = renderToStaticMarkup(
      React.createElement(HomeOverview, {
        snapshot,
        domains: DEFAULT_DOMAINS,
        syncing: false,
        autoSyncEnabled: true,
        selectedNodeId: 'mock-page-1',
        onSync: noop,
        onOpenGraph: noop,
        onOpenExplorer: noop,
        onOpenDatabases: noop,
        onOpenSettings: noop,
        onSelectNode: noop,
        onCreatePage: noop,
        onFocusSearch: noop,
      })
    );

    assert.match(html, /Espace Démo Fictif/);
    assert.match(html, /Ouvrir le Brain View/);
    assert.match(html, /Modifiés récemment dans Notion/);
    assert.match(html, /Notes Produit Fictives/);
    assert.match(html, /Aperçu par domaines/);
    assert.match(html, /Affichage partiel/);
    assert.doesNotMatch(html, /Gemini/i);
  });

  it('ExplorerView renders responsive mobile cards and desktop table, and handles empty filter reset', () => {
    const populatedHtml = renderToStaticMarkup(
      React.createElement(ExplorerView, {
        nodes: MOCK_NODES,
        edges: MOCK_EDGES,
        domains: DEFAULT_DOMAINS,
        selectedDomainIds: null,
        searchQuery: '',
        selectedNodeId: null,
        onSelectNode: noop,
        onFocusInGraph: noop,
        onResetFilters: noop,
        onCreatePage: noop,
      })
    );

    assert.match(populatedHtml, /role="list"/);
    assert.match(populatedHtml, /sm:table/);
    assert.match(populatedHtml, /Notes Produit Fictives/);
    assert.match(populatedHtml, /Architecture Système Démo/);

    const filteredEmptyHtml = renderToStaticMarkup(
      React.createElement(ExplorerView, {
        nodes: MOCK_NODES,
        edges: MOCK_EDGES,
        domains: DEFAULT_DOMAINS,
        selectedDomainIds: null,
        searchQuery: 'introuvable_xyz',
        selectedNodeId: null,
        onSelectNode: noop,
        onFocusInGraph: noop,
        onResetFilters: noop,
      })
    );

    assert.match(filteredEmptyHtml, /Aucun élément Notion ne correspond à vos filtres actuels/);
    assert.match(filteredEmptyHtml, /Réinitialiser les filtres/);
  });

  it('DatabasesView and ConnectionView render cleanly without claiming Gemini is connected', () => {
    const dbEmptyHtml = renderToStaticMarkup(
      React.createElement(DatabasesView, {
        databases: [],
        onSelectNode: noop,
        onNewPageInDatabase: noop,
      })
    );
    assert.match(dbEmptyHtml, /Aucune base de données partagée/);

    const dbHtml = renderToStaticMarkup(
      React.createElement(DatabasesView, {
        databases: MOCK_DATABASES,
        onSelectNode: noop,
        onNewPageInDatabase: noop,
      })
    );
    assert.match(dbHtml, /Base Technique Fictive/);
    assert.match(dbHtml, /Schéma des propriétés/);

    const settingsHtml = renderToStaticMarkup(
      React.createElement(ConnectionView, {
        status: {
          configured: false,
          connected: false,
          apiVersion: '2022-06-28',
          domainPropertyHint: null,
        },
        snapshot: null,
        domains: DEFAULT_DOMAINS,
        syncing: false,
        scanningMentions: false,
        autoSyncEnabled: true,
        graphSettings: DEFAULT_GRAPH_SETTINGS,
        onUpdateDomains: noop,
        onSync: noop,
        onScanMentions: noop,
        onToggleAutoSync: noop,
        onChangeGraphSettings: noop,
      })
    );
    assert.match(settingsHtml, /Architecture Notion uniquement/);
    assert.match(settingsHtml, /Aucun modèle IA externe \(tel que Gemini\) n’est connecté/);
  });
});
