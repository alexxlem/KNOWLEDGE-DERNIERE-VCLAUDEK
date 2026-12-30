import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildHeroModel } from '../src/lib/three/models.ts';
import type { GraphShapeMode } from '../src/lib/graphSettings.ts';

const ALL_SHAPES: GraphShapeMode[] = [
  'brain',
  'body',
  'sphere',
  'layers',
  'blackhole',
  'galaxy',
  'planet',
  'helix',
  'tesseract',
  'clusters',
  'timeline',
  'atom',
  'heart',
  'tornado',
  'torus',
  'portal',
];

const PARTICLE_ONLY_SHAPES: GraphShapeMode[] = [
  'brain',
  'body',
  'sphere',
  'layers',
  'galaxy',
  'helix',
  'tesseract',
  'clusters',
  'timeline',
  'atom',
  'heart',
  'tornado',
  'torus',
];

describe('Three.js Hero Models geometry integrity & particle-first architecture', () => {
  it('builds every shape cleanly with finite coordinates, finite bounding spheres, and reduced-motion updates', () => {
    for (const shape of ALL_SHAPES) {
      const model = buildHeroModel({
        shape,
        blackHoleStyle: 'quasar',
        atomStyle: 'bohr',
        dnaStyle: 'double',
        planetStyle: 'ringed',
        galaxyStyle: 'spiral',
        portalStyle: 'stargate',
        stops: ['#38bdf8', '#7aa2f7', '#c084fc'],
        accent: '#7aa2f7',
        texSize: 128,
        anisotropy: 1,
        particleMultiplier: 0.5,
        particleKeepDensity: 0.85,
        detailSegments: 32,
        showStructure: true,
      });

      try {
        let renderableCount = 0;
        let meshCount = 0;
        let pointsCount = 0;

        model.group.traverse((obj) => {
          if (
            obj instanceof THREE.Mesh ||
            obj instanceof THREE.Points ||
            obj instanceof THREE.Line ||
            obj instanceof THREE.LineSegments
          ) {
            renderableCount++;
            if (obj instanceof THREE.Mesh) meshCount++;
            if (obj instanceof THREE.Points) pointsCount++;
            const geo = obj.geometry;
            const pos = geo.attributes.position;
            assert.ok(pos, `${shape}: geometry must have position attribute`);
            for (let i = 0; i < pos.count; i++) {
              assert.equal(Number.isFinite(pos.getX(i)), true, `${shape}: vertex ${i} X must be finite`);
              assert.equal(Number.isFinite(pos.getY(i)), true, `${shape}: vertex ${i} Y must be finite`);
              assert.equal(Number.isFinite(pos.getZ(i)), true, `${shape}: vertex ${i} Z must be finite`);
            }
            geo.computeBoundingSphere();
            assert.ok(geo.boundingSphere, `${shape}: boundingSphere must exist`);
            assert.equal(
              Number.isFinite(geo.boundingSphere.radius),
              true,
              `${shape}: boundingSphere.radius must not be NaN (got ${geo.boundingSphere.radius})`
            );
          }
        });

        assert.ok(pointsCount >= 1, `${shape} should render particle layers`);
        assert.ok(renderableCount >= 2, `${shape} should contain multi-layer renderable objects`);

        if (PARTICLE_ONLY_SHAPES.includes(shape)) {
          assert.equal(meshCount, 0, `${shape} should be purely particle/ribbon-based without heavy Mesh clutter`);
        }
        if (shape === 'blackhole') {
          assert.ok(meshCount >= 1, 'blackhole must retain iconic central horizon sphere & accretion shaders');
        }

        // Exercise both animated & prefers-reduced-motion shader uniform updates
        const commonUpdate = {
          time: 1.25,
          dt: 0.016,
          brightness: 1.0,
          glowIntensity: 0.72,
          spacing: 1.15,
          showStructure: true,
          dpr: 1,
          mouseWorld: new THREE.Vector3(0.4, 0.2, 0.1),
          mouseActive: 0.5,
          pointerNdc: new THREE.Vector2(0.1, -0.1),
          pointerVel: new THREE.Vector2(0.02, 0.01),
          aspect: 1.6,
          selectWorld: new THREE.Vector3(0.5, 0.1, -0.2),
          selectActive: 0.8,
          motionEnergy: 0.3,
        };
        model.update({ ...commonUpdate, reducedMotion: false });
        model.update({ ...commonUpdate, reducedMotion: true });
      } finally {
        model.dispose();
      }
    }
  });

  it('builds particle-first tornado without heavy funnel cylinders and keeps portal free of forward Z-tunnel streaming', () => {
    const portal = buildHeroModel({
      shape: 'portal',
      blackHoleStyle: 'gargantua',
      atomStyle: 'bohr',
      dnaStyle: 'double',
      planetStyle: 'ringed',
      galaxyStyle: 'spiral',
      portalStyle: 'stargate',
      stops: ['#38bdf8', '#7aa2f7', '#c084fc'],
      accent: '#7aa2f7',
      texSize: 128,
      anisotropy: 1,
      particleMultiplier: 0.5,
      detailSegments: 24,
      showStructure: true,
    });

    try {
      portal.group.traverse((obj) => {
        if (obj instanceof THREE.Points && obj.material instanceof THREE.ShaderMaterial) {
          assert.equal(
            obj.material.vertexShader.includes('-zProg * 5.6'),
            false,
            'portal shader must not stream stars toward viewer along -Z'
          );
          assert.ok(
            'uReducedMotion' in obj.material.uniforms,
            'portal shader uniforms must expose uReducedMotion'
          );
        }
      });
    } finally {
      portal.dispose();
    }
  });

  it('builds distinct particle-first subtypes for torus, sphere, layers, and clusters with zero heavy meshes', () => {
    const families: Array<{
      shape: GraphShapeMode;
      key: 'torusStyle' | 'crystalStyle' | 'waveStyle' | 'constellationStyle';
      values: string[];
    }> = [
      { shape: 'torus', key: 'torusStyle', values: ['tokamak', 'mobius', 'triple'] },
      { shape: 'sphere', key: 'crystalStyle', values: ['armillary', 'octa', 'geodesic'] },
      { shape: 'layers', key: 'waveStyle', values: ['strata', 'ocean', 'interference'] },
      { shape: 'clusters', key: 'constellationStyle', values: ['clusters', 'nebula', 'zodiac'] },
    ];

    for (const fam of families) {
      const signatures = new Set<string>();
      for (const val of fam.values) {
        const model = buildHeroModel({
          shape: fam.shape,
          blackHoleStyle: 'supermassive',
          atomStyle: 'bohr',
          dnaStyle: 'double',
          planetStyle: 'ringed',
          galaxyStyle: 'spiral',
          portalStyle: 'stargate',
          [fam.key]: val,
          stops: ['#38bdf8', '#7aa2f7', '#c084fc'],
          accent: '#7aa2f7',
          texSize: 128,
          anisotropy: 1,
          particleMultiplier: 0.45,
          particleKeepDensity: 0.85,
          detailSegments: 24,
          showStructure: true,
        });
        try {
          let meshCount = 0;
          let totalPts = 0;
          let sumAbsX = 0;
          let sumAbsY = 0;
          model.group.traverse((obj) => {
            if (obj instanceof THREE.Mesh) meshCount++;
            if (obj instanceof THREE.Points) {
              const pos = obj.geometry.getAttribute('position');
              if (!pos) return;
              totalPts += pos.count;
              for (let i = 0; i < pos.count; i++) {
                const x = pos.getX(i);
                const y = pos.getY(i);
                const z = pos.getZ(i);
                assert.equal(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z), true);
                sumAbsX += Math.abs(x);
                sumAbsY += Math.abs(y);
              }
            }
          });
          assert.equal(meshCount, 0, `${fam.shape}:${val} must stay particle-first with meshCount === 0`);
          assert.ok(totalPts > 500, `${fam.shape}:${val} must contain rich particle silhouette`);
          signatures.add(`${Math.round(sumAbsX)}:${Math.round(sumAbsY)}:${model.caption}`);
        } finally {
          model.dispose();
        }
      }
      assert.equal(signatures.size, fam.values.length, `${fam.shape} subtypes must produce distinct silhouettes`);
    }
  });

  it('builds distinct particle-first Galaxy presets (Spiral, Deep Field, Nebula, Webmap, Fireworks) and Planet inter-domain arcs', () => {
    const galaxyPresets = ['spiral', 'deepfield', 'nebula', 'webmap', 'fireworks'] as const;
    const galaxySigs = new Set<string>();
    for (const preset of galaxyPresets) {
      const model = buildHeroModel({
        shape: 'galaxy',
        blackHoleStyle: 'supermassive',
        atomStyle: 'bohr',
        dnaStyle: 'double',
        planetStyle: 'ringed',
        galaxyStyle: preset,
        portalStyle: 'stargate',
        stops: ['#22e58b', '#22d3ee', '#a78bfa', '#f43f8e'],
        accent: '#22d3ee',
        texSize: 128,
        anisotropy: 1,
        particleMultiplier: 0.45,
        particleKeepDensity: 0.85,
        detailSegments: 24,
        showStructure: true,
      });
      try {
        let meshCount = 0;
        let totalPts = 0;
        let sumAbsY = 0;
        model.group.traverse((obj) => {
          if (obj instanceof THREE.Mesh) meshCount++;
          if (obj instanceof THREE.Points) {
            const pos = obj.geometry.getAttribute('position');
            if (!pos) return;
            totalPts += pos.count;
            for (let i = 0; i < pos.count; i++) {
              assert.equal(Number.isFinite(pos.getX(i)), true);
              assert.equal(Number.isFinite(pos.getY(i)), true);
              assert.equal(Number.isFinite(pos.getZ(i)), true);
              sumAbsY += Math.abs(pos.getY(i));
            }
          }
        });
        assert.equal(meshCount, 0, `galaxy:${preset} must stay particle-first with meshCount === 0`);
        assert.ok(totalPts > 1200, `galaxy:${preset} must be richly populated`);
        galaxySigs.add(`${Math.round(sumAbsY)}:${model.caption}`);
      } finally {
        model.dispose();
      }
    }
    assert.equal(galaxySigs.size, galaxyPresets.length, 'all 5 Galaxy presets must be distinct');

    // Verify Brain includes sculpted brainstem particles below cortex (negative Y in Three.js Y-up)
    const brain = buildHeroModel({
      shape: 'brain',
      blackHoleStyle: 'supermassive',
      atomStyle: 'bohr',
      dnaStyle: 'double',
      planetStyle: 'ringed',
      galaxyStyle: 'spiral',
      portalStyle: 'stargate',
      stops: ['#22e58b', '#22d3ee', '#a78bfa'],
      accent: '#22d3ee',
      texSize: 128,
      anisotropy: 1,
      particleMultiplier: 0.5,
      particleKeepDensity: 0.9,
      detailSegments: 24,
      showStructure: true,
    });
    try {
      let minY = Infinity;
      let lineLayers = 0;
      brain.group.traverse((obj) => {
        if (obj instanceof THREE.LineSegments) lineLayers++;
        if (obj instanceof THREE.Points) {
          const pos = obj.geometry.getAttribute('position');
          if (!pos) return;
          for (let i = 0; i < pos.count; i++) {
            const y = pos.getY(i);
            if (y < minY) minY = y;
          }
        }
      });
      assert.ok(minY < -2.4, `brain must extend downward with sculpted brainstem (minY=${minY})`);
      assert.ok(lineLayers >= 1, 'brain must include glowing neural mesh filaments');
    } finally {
      brain.dispose();
    }

    // Verify Planet includes luminous inter-domain arc LineSegments with zero heavy Mesh clutter
    const planet = buildHeroModel({
      shape: 'planet',
      blackHoleStyle: 'supermassive',
      atomStyle: 'bohr',
      dnaStyle: 'double',
      planetStyle: 'ringed',
      galaxyStyle: 'spiral',
      portalStyle: 'stargate',
      stops: ['#22e58b', '#22d3ee', '#a78bfa'],
      accent: '#22d3ee',
      texSize: 128,
      anisotropy: 1,
      particleMultiplier: 0.5,
      particleKeepDensity: 0.85,
      detailSegments: 24,
      showStructure: true,
    });
    try {
      let meshCount = 0;
      let lineLayers = 0;
      planet.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) meshCount++;
        if (obj instanceof THREE.LineSegments) lineLayers++;
      });
      assert.equal(meshCount, 0, 'planet must stay particle-first with meshCount === 0');
      assert.ok(lineLayers >= 1, 'planet must include luminous inter-domain arc filaments');
    } finally {
      planet.dispose();
    }
  });
});
