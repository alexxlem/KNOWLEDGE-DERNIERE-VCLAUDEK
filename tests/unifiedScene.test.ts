import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import {
  DEFAULT_GRAPH_SETTINGS,
  GRAPH_THEMES,
  SPACE_ENVIRONMENT_ORDER,
  loadGraphSettings,
  type GraphThemeId,
} from '../src/lib/graphSettings.ts';
import { buildHeroModel } from '../src/lib/three/models.ts';
import {
  BLACK_HOLE_HORIZON_EXCLUSION_WORLD,
  NODE_WORLD_SCALE,
  SCENE_PARTICLE_STYLE,
  SCENE_PHYSICS,
  computeCameraFocusGoal,
  computeCameraKeyStep,
  computeChronoMap,
  computeDomainClusterCenters,
  computeUnifiedNodeColor,
  computeUnifiedNodeScale,
  resolveAdaptiveParticleBudget,
  resolveEnvironmentBackdrop,
  resolveScenePalette,
  toWorldPosition,
} from '../src/lib/three/unifiedScene.ts';
import {
  createHeroMorphBridge,
  easeMorphProgress,
  evaluateMorphSnapshot,
  sampleParticlesFromGroup,
} from '../src/lib/three/heroMorph.ts';
import { GraphCustomizer } from '../src/components/GraphCustomizer.tsx';
import { DEFAULT_DOMAINS, type DomainConfig, type UniverseNode } from '../src/types/universe.ts';

const MOCK_NODES: UniverseNode[] = [
  {
    id: 'mock-1',
    kind: 'page',
    title: 'Note Fictive Alpha',
    icon: null,
    url: 'https://notion.so/mock-1',
    lastEditedTime: '2026-01-01T10:00:00.000Z',
    createdTime: '2026-01-01T10:00:00.000Z',
    parentType: 'workspace',
    parentId: null,
    databaseId: null,
    databaseTitle: null,
    archived: false,
    explicitDomainValue: 'Projets',
    tags: [],
    properties: {},
    relationPropertyTargets: [],
  },
  {
    id: 'mock-2',
    kind: 'database',
    title: 'Base Fictive Centrale',
    icon: null,
    url: 'https://notion.so/mock-2',
    lastEditedTime: '2026-01-15T10:00:00.000Z',
    createdTime: '2026-01-01T10:00:00.000Z',
    parentType: 'workspace',
    parentId: null,
    databaseId: 'mock-2',
    databaseTitle: 'Base Fictive Centrale',
    archived: false,
    explicitDomainValue: 'Technologie et IA',
    tags: [],
    properties: {},
    relationPropertyTargets: [],
  },
  {
    id: 'mock-3',
    kind: 'page',
    title: 'Note Fictive Récente',
    icon: null,
    url: 'https://notion.so/mock-3',
    lastEditedTime: '2026-01-31T10:00:00.000Z',
    createdTime: '2026-01-01T10:00:00.000Z',
    parentType: 'workspace',
    parentId: null,
    databaseId: null,
    databaseTitle: null,
    archived: false,
    explicitDomainValue: null,
    tags: [],
    properties: {},
    relationPropertyTargets: [],
  },
];

const MOCK_DOMAIN_MAP = new Map<string, DomainConfig>([
  ['mock-1', DEFAULT_DOMAINS[0]],
  ['mock-2', DEFAULT_DOMAINS[1]],
]);

describe('Unified 3D & Particle Scene Configuration (fictive fixtures only)', () => {
  it('converts shape-space coordinates into canonical Y-up world space', () => {
    const world = toWorldPosition({ x: 200, y: -100, z: 50 });
    assert.equal(world.x, 200 * NODE_WORLD_SCALE);
    assert.equal(world.y, 100 * NODE_WORLD_SCALE);
    assert.equal(world.z, 50 * NODE_WORLD_SCALE);
  });

  it('computes shared Fibonacci cluster centers scaled accurately by spacing', () => {
    const c1 = computeDomainClusterCenters(DEFAULT_DOMAINS, MOCK_NODES, MOCK_DOMAIN_MAP, 1.0);
    const c2 = computeDomainClusterCenters(DEFAULT_DOMAINS, MOCK_NODES, MOCK_DOMAIN_MAP, 1.6);

    assert.equal(c1.activeDomains.length, 3); // 2 matched domains + unclassified for mock-3
    const p1 = c1.centers.get(DEFAULT_DOMAINS[0].id);
    const p2 = c2.centers.get(DEFAULT_DOMAINS[0].id);
    assert.ok(p1 && p2);
    assert.ok(Math.abs(p2.x - p1.x * 1.6) < 1e-6);
    assert.ok(Math.abs(p2.y - p1.y * 1.6) < 1e-6);
    assert.ok(Math.abs(p2.z - p1.z * 1.6) < 1e-6);
  });

  it('computes chronological span [0..1] deterministically', () => {
    const chrono = computeChronoMap(MOCK_NODES);
    assert.equal(chrono.get('mock-1'), 0);
    assert.equal(chrono.get('mock-3'), 1);
    const mid = chrono.get('mock-2') ?? -1;
    assert.ok(mid > 0.4 && mid < 0.55);
  });

  it('unifies node sizing across WebGL world scale and fallback canvas size', () => {
    const lowDeg = computeUnifiedNodeScale('degree', 0, 0.5, 'page');
    const highDeg = computeUnifiedNodeScale('degree', 12, 0.5, 'page');
    const dbDeg = computeUnifiedNodeScale('degree', 0, 0.5, 'database');

    assert.ok(highDeg.worldScale > lowDeg.worldScale);
    assert.ok(highDeg.canvasSize > lowDeg.canvasSize);
    assert.ok(dbDeg.worldScale > lowDeg.worldScale);
    assert.ok(dbDeg.canvasSize > lowDeg.canvasSize);

    const now = Date.parse('2026-02-01T10:00:00.000Z');
    const oldRec = computeUnifiedNodeScale('recency', 1, 0, 'page', MOCK_NODES[0].lastEditedTime, now);
    const newRec = computeUnifiedNodeScale('recency', 1, 1, 'page', MOCK_NODES[2].lastEditedTime, now);
    assert.ok(newRec.worldScale > oldRec.worldScale);
    assert.ok(newRec.canvasSize > oldRec.canvasSize);
  });

  it('harmonizes node, edge, star, comet, and environment palettes coherently', () => {
    const classicPage = computeUnifiedNodeColor('#38BDF8', 'page', 'classic', 0, 4);
    assert.equal(classicPage, '#38BDF8');

    const auroraPage = computeUnifiedNodeColor('#38BDF8', 'page', 'aurora', 1, 4);
    assert.match(auroraPage, /^#[0-9a-f]{6}$/i);
    assert.notEqual(auroraPage, '#38BDF8');

    for (const themeId of Object.keys(GRAPH_THEMES) as GraphThemeId[]) {
      for (const envId of SPACE_ENVIRONMENT_ORDER) {
        const pal = resolveScenePalette(themeId, envId);
        const bg = resolveEnvironmentBackdrop(envId, themeId);
        assert.equal(pal.backdrop.bg, bg.bg);
        assert.match(pal.explicitEdgeColor, /^#[0-9a-f]{6}$/i);
        assert.match(pal.computedEdgeColor, /^#[0-9a-f]{6}$/i);
        assert.match(pal.starTintA, /^#[0-9a-f]{6}$/i);
        assert.match(pal.dustTintA, /^#[0-9a-f]{6}$/i);
        assert.match(pal.dustTintB, /^#[0-9a-f]{6}$/i);
        assert.match(pal.dustTintC, /^#[0-9a-f]{6}$/i);
        assert.match(pal.constellationTint, /^#[0-9a-f]{6}$/i);
        assert.match(pal.cometHeadA, /^#[0-9a-f]{6}$/i);
      }
    }
    assert.equal(SCENE_PHYSICS.springK, 135);
    assert.equal(SCENE_PHYSICS.neighborTugFactor, 0.18);
    assert.ok(SCENE_PARTICLE_STYLE.twinkleFreqSlow <= 1.0);
    assert.ok(SCENE_PARTICLE_STYLE.lateralDriftSpeed > 0);
    assert.ok(SCENE_PARTICLE_STYLE.ribbonFlowSpeed > 0);
    assert.equal(SPACE_ENVIRONMENT_ORDER.includes('warp' as never), false);
  });

  it('computes adaptive particle budgets for mobile/desktop tiers, progressive perfScale, reduced motion, and black-hole horizon constraints', () => {
    const ultraDesktop = resolveAdaptiveParticleBudget('ultra', 0.85, 'brain', false, 1.0, false);
    const scaledDesktop = resolveAdaptiveParticleBudget('ultra', 0.85, 'brain', false, 0.5, false);
    const reducedDesktop = resolveAdaptiveParticleBudget('ultra', 0.85, 'brain', false, 1.0, true);
    const mobilePerf = resolveAdaptiveParticleBudget('performance', 0.85, 'brain', true, 1.0, false);
    const bhDesktop = resolveAdaptiveParticleBudget('ultra', 0.85, 'blackhole', false, 1.0, false);

    assert.ok(ultraDesktop.starCount > mobilePerf.starCount);
    assert.ok(ultraDesktop.orbitalCloudCount > scaledDesktop.orbitalCloudCount);
    assert.ok(ultraDesktop.orbitalCloudCount > reducedDesktop.orbitalCloudCount);
    assert.ok(ultraDesktop.orbitalCloudCount > mobilePerf.orbitalCloudCount);
    assert.ok(ultraDesktop.constellationArcCount > mobilePerf.constellationArcCount);
    assert.ok(ultraDesktop.fallbackStarCount > mobilePerf.fallbackStarCount);
    assert.ok(ultraDesktop.fallbackOrbitalDustCount > mobilePerf.fallbackOrbitalDustCount);
    assert.equal(ultraDesktop.isBlackHole, false);
    assert.equal(bhDesktop.isBlackHole, true);
    assert.ok(bhDesktop.horizonClearRadiusWorld >= BLACK_HOLE_HORIZON_EXCLUSION_WORLD);
  });

  it('keeps legacy v2/v3 persisted graph settings compatible and migrates legacy warp environment to void', () => {
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const store = new Map<string, string>([
      [
        'ku:graph-settings:v2',
        JSON.stringify({
          renderEngine: 'particles',
          planetStyle: 'saturn',
          blackHoleStyle: 'gargantua',
          environment: 'warp',
          shape: 'brain',
          ambientDensity: 0.72,
        }),
      ],
    ]);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    try {
      const migrated = loadGraphSettings();
      assert.equal(migrated.viewMode, '3d');
      assert.equal(migrated.renderEngine, 'webgl');
      assert.equal(migrated.planetStyle, 'ringed');
      assert.equal(migrated.blackHoleStyle, 'gargantua');
      assert.equal(migrated.environment, 'nebula');
      assert.equal(migrated.shape, 'brain');
      assert.equal(migrated.ambientDensity, 0.72);
      assert.equal(migrated.ambientIntensity, DEFAULT_GRAPH_SETTINGS.ambientIntensity);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });

  it('computes keyboard navigation deltas for orbit, pan, and zoom', () => {
    const idle = computeCameraKeyStep(new Set(), 0.016);
    assert.equal(idle.hasMovement, false);

    const active = computeCameraKeyStep(new Set(['ArrowRight', 'KeyW', 'KeyD', 'KeyE']), 0.05);
    assert.equal(active.hasMovement, true);
    assert.ok(active.yawDelta > 0);
    assert.ok(active.zoomFactor < 1);
    assert.ok(active.panRight > 0);
    assert.ok(active.panUp > 0);
  });

  it('keeps Three.js hero model + GPU particle cloud scale synchronized with spacing', () => {
    const model = buildHeroModel({
      shape: 'brain',
      blackHoleStyle: 'supermassive',
      atomStyle: 'bohr',
      dnaStyle: 'double',
      planetStyle: 'ringed',
      galaxyStyle: 'spiral',
      portalStyle: 'stargate',
      stops: GRAPH_THEMES.aurora.stops,
      accent: GRAPH_THEMES.aurora.accent,
      texSize: 128,
      anisotropy: 1,
      particleMultiplier: 0.4,
      detailSegments: 24,
      showStructure: true,
    });

    try {
      model.update({
        time: 0.5,
        dt: 0.016,
        brightness: 1.0,
        glowIntensity: 0.65,
        spacing: 1.45,
        showStructure: true,
        dpr: 1,
        mouseWorld: new THREE.Vector3(),
        mouseActive: 0,
        pointerNdc: new THREE.Vector2(),
        pointerVel: new THREE.Vector2(),
        aspect: 1.6,
        selectWorld: new THREE.Vector3(1.2, 0.4, -0.8),
        selectActive: 0.85,
        motionEnergy: 0.42,
      });
      assert.ok(Math.abs(model.group.scale.x - 1.45) < 1e-5);
      assert.ok(Math.abs(model.group.scale.y - 1.45) < 1e-5);
      assert.ok(Math.abs(model.group.scale.z - 1.45) < 1e-5);

      let pointsLayers = 0;
      let arcLayers = 0;
      model.group.traverse((obj) => {
        if (obj instanceof THREE.Points) pointsLayers++;
        if (obj instanceof THREE.LineSegments) arcLayers++;
      });
      assert.ok(pointsLayers >= 2);
      assert.ok(arcLayers >= 2);
    } finally {
      model.dispose();
    }
  });

  it('keeps black-hole event horizon central shadow clear of interior accretion particles', () => {
    const bhModel = buildHeroModel({
      shape: 'blackhole',
      blackHoleStyle: 'supermassive',
      atomStyle: 'bohr',
      dnaStyle: 'double',
      planetStyle: 'ringed',
      galaxyStyle: 'spiral',
      portalStyle: 'stargate',
      stops: GRAPH_THEMES.aurora.stops,
      accent: GRAPH_THEMES.aurora.accent,
      texSize: 128,
      anisotropy: 1,
      particleMultiplier: 0.5,
      particleKeepDensity: 0.85,
      detailSegments: 24,
      showStructure: true,
    });

    try {
      let totalBhPoints = 0;
      let innerViolationCount = 0;
      bhModel.group.traverse((obj) => {
        if (obj instanceof THREE.Points) {
          const posAttr = obj.geometry.getAttribute('position');
          if (!posAttr) return;
          for (let i = 0; i < posAttr.count; i++) {
            totalBhPoints++;
            const x = posAttr.getX(i);
            const y = posAttr.getY(i);
            const z = posAttr.getZ(i);
            if (Math.hypot(x, y, z) < BLACK_HOLE_HORIZON_EXCLUSION_WORLD * 0.99) {
              innerViolationCount++;
            }
          }
        }
      });
      assert.ok(totalBhPoints > 1000);
      assert.equal(innerViolationCount, 0);
    } finally {
      bhModel.dispose();
    }
  });

  it('renders unified GraphCustomizer without redundant WebGL vs Particles mode toggle', () => {
    const html = renderToStaticMarkup(
      React.createElement(GraphCustomizer, {
        open: true,
        settings: DEFAULT_GRAPH_SETTINGS,
        sceneMeta: {
          isScientific: true,
          caption: 'Cerveau neuronal unifié.',
          activeTier: 'high',
        },
        onChange: () => {},
        onClose: () => {},
      })
    );

    assert.match(html, /Orbite 3D/);
    assert.match(html, /Graphe 2D/);
    assert.match(html, /Cerveau neuronal unifié/);
    assert.doesNotMatch(html, /WebGL 3D \(PBR\)/);
  });

  it('morphs smoothly between presets, retargets mid-flight without jumps, honors reduced motion, and keeps black-hole horizon empty', () => {
    assert.equal(easeMorphProgress(0), 0);
    assert.equal(easeMorphProgress(1), 1);
    assert.ok(easeMorphProgress(0.5) > 0.45 && easeMorphProgress(0.5) < 0.55);

    const n = 24;
    const fromPos = new Float32Array(n * 3);
    const toPos = new Float32Array(n * 3);
    const bhPos = new Float32Array(n * 3);
    const fromCol = new Float32Array(n * 3);
    const toCol = new Float32Array(n * 3);
    const seeds = new Float32Array(n);
    const outPos = new Float32Array(n * 3);
    const outCol = new Float32Array(n * 3);

    for (let i = 0; i < n; i++) {
      fromPos[i * 3] = 2.0;
      fromPos[i * 3 + 1] = 0.0;
      fromPos[i * 3 + 2] = 0.0;
      toPos[i * 3] = -2.0;
      toPos[i * 3 + 1] = 1.5;
      toPos[i * 3 + 2] = 0.5;
      bhPos[i * 3] = 0.1;
      bhPos[i * 3 + 1] = 0.1;
      bhPos[i * 3 + 2] = 0.0;
      fromCol[i * 3] = 0.2;
      fromCol[i * 3 + 1] = 0.8;
      fromCol[i * 3 + 2] = 1.0;
      toCol[i * 3] = 1.0;
      toCol[i * 3 + 1] = 0.5;
      toCol[i * 3 + 2] = 0.2;
      seeds[i] = (i + 0.5) / n;
    }

    evaluateMorphSnapshot(fromPos, toPos, fromCol, toCol, seeds, 0.5, false, outPos, outCol, n);
    assert.ok(outPos.every((v) => Number.isFinite(v)));

    // Retargeting mid-flight toward a black hole must exclude the event horizon once complete
    evaluateMorphSnapshot(outPos, bhPos, outCol, toCol, seeds, 1.0, true, outPos, outCol, n);
    for (let i = 0; i < n; i++) {
      const r = Math.hypot(outPos[i * 3], outPos[i * 3 + 1], outPos[i * 3 + 2]);
      assert.ok(r >= BLACK_HOLE_HORIZON_EXCLUSION_WORLD * 1.05);
    }

    // Bridge sampling + reduced-motion instant completion
    const torusGroup = new THREE.Group();
    const gPos = new Float32Array([3, 0, 0, -3, 0, 0, 0, 0, 3, 0, 0, -3]);
    const gGeo = new THREE.BufferGeometry();
    gGeo.setAttribute('position', new THREE.BufferAttribute(gPos, 3));
    torusGroup.add(new THREE.Points(gGeo, new THREE.PointsMaterial()));

    const sPos = new Float32Array(12);
    const sCol = new Float32Array(12);
    const sampled = sampleParticlesFromGroup(torusGroup, 4, true, sPos, sCol);
    assert.equal(sampled, 4);

    const bridge = createHeroMorphBridge(64);
    try {
      bridge.retarget(torusGroup, torusGroup, false, false);
      assert.equal(bridge.state.active, true);
      const mid = bridge.update(0.25, {
        spacing: 1,
        brightness: 1,
        glowIntensity: 0.7,
        dpr: 1,
        reducedMotion: false,
      });
      assert.equal(mid.active, true);
      assert.ok(mid.progress > 0 && mid.progress < 1);

      bridge.retarget(torusGroup, torusGroup, false, true);
      assert.equal(bridge.state.active, false);
      assert.equal(bridge.state.progress, 1);
    } finally {
      bridge.dispose();
      gGeo.dispose();
    }
  });

  it('computes retargetable camera focus goals honoring distance bounds and reduced motion', () => {
    const smooth = computeCameraFocusGoal({ x: 1.5, y: -0.4, z: 0.8 }, 38, 10.6, false);
    assert.equal(smooth.instant, false);
    assert.deepEqual(smooth.target, { x: 1.5, y: -0.4, z: 0.8 });
    assert.ok(smooth.dist <= 10.6 * 0.88 + 1e-6);

    const close = computeCameraFocusGoal({ x: 0, y: 1, z: -2 }, 1.2, 10.6, true);
    assert.equal(close.instant, true);
    assert.ok(close.dist >= 10.6 * 0.42 - 1e-6);
  });

  it('persists and validates new shape subtype settings and renders them in GraphCustomizer', () => {
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const store = new Map<string, string>([
      [
        'ku:graph-settings:v3',
        JSON.stringify({
          shape: 'torus',
          torusStyle: 'mobius',
          crystalStyle: 'geodesic',
          waveStyle: 'interference',
          constellationStyle: 'zodiac',
        }),
      ],
    ]);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    try {
      const loaded = loadGraphSettings();
      assert.equal(loaded.torusStyle, 'mobius');
      assert.equal(loaded.crystalStyle, 'geodesic');
      assert.equal(loaded.waveStyle, 'interference');
      assert.equal(loaded.constellationStyle, 'zodiac');

      const torusHtml = renderToStaticMarkup(
        React.createElement(GraphCustomizer, {
          open: true,
          settings: { ...DEFAULT_GRAPH_SETTINGS, shape: 'torus', torusStyle: 'mobius' },
          onChange: () => {},
          onClose: () => {},
        })
      );
      assert.match(torusHtml, /Ruban de Möbius/);
      assert.match(torusHtml, /Triple anneau/);

      const crystalHtml = renderToStaticMarkup(
        React.createElement(GraphCustomizer, {
          open: true,
          settings: { ...DEFAULT_GRAPH_SETTINGS, shape: 'sphere', crystalStyle: 'geodesic' },
          onChange: () => {},
          onClose: () => {},
        })
      );
      assert.match(crystalHtml, /Dôme géodésique/);
      assert.match(crystalHtml, /Octaèdre prismatique/);

      const waveHtml = renderToStaticMarkup(
        React.createElement(GraphCustomizer, {
          open: true,
          settings: { ...DEFAULT_GRAPH_SETTINGS, shape: 'layers', waveStyle: 'ocean' },
          onChange: () => {},
          onClose: () => {},
        })
      );
      assert.match(waveHtml, /Onde sinusoïdale/);
      assert.match(waveHtml, /Interférence radiale/);

      const clusterHtml = renderToStaticMarkup(
        React.createElement(GraphCustomizer, {
          open: true,
          settings: { ...DEFAULT_GRAPH_SETTINGS, shape: 'clusters', constellationStyle: 'zodiac' },
          onChange: () => {},
          onClose: () => {},
        })
      );
      assert.match(clusterHtml, /Nébuleuse filamentaire/);
      assert.match(clusterHtml, /Arcs stellaires/);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });

  it('persists new galaxy appearance presets and keeps pure black backdrop for aurora', () => {
    assert.equal(GRAPH_THEMES.aurora.bg, '#000000');
    const nebulaBg = resolveEnvironmentBackdrop('nebula', 'aurora');
    assert.equal(nebulaBg.bg, '#04060d');

    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const store = new Map<string, string>([
      [
        'ku:graph-settings:v3',
        JSON.stringify({
          shape: 'galaxy',
          galaxyStyle: 'webmap',
        }),
      ],
    ]);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });
    try {
      const loaded = loadGraphSettings();
      assert.equal(loaded.shape, 'galaxy');
      assert.equal(loaded.galaxyStyle, 'webmap');

      const galaxyHtml = renderToStaticMarkup(
        React.createElement(GraphCustomizer, {
          open: true,
          settings: { ...DEFAULT_GRAPH_SETTINGS, shape: 'galaxy', galaxyStyle: 'nebula' },
          onChange: () => {},
          onClose: () => {},
        })
      );
      assert.match(galaxyHtml, /Spiral/);
      assert.match(galaxyHtml, /Deep Field/);
      assert.match(galaxyHtml, /Nebula/);
      assert.match(galaxyHtml, /Webmap/);
      assert.match(galaxyHtml, /Fireworks/);
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});
