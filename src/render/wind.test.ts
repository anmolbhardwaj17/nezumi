import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { instanceSwayer, windEnv, WindGeometry, windGust, windOffset, windRainGain, windRainGainAt, WindSet, windStateAt, windStrength, windSeed, type WindTag } from './wind';
import { addWindPiece } from '../world/prefabs/windCloth';
import { laundryPieces } from '../world/regions/back_alley/props';
import { AC4, CRATE_TOP, laundryAt, CLOTHES, TOWEL_AC4 } from '../world/regions/back_alley/layout';

type V3 = [number, number, number];

describe('wind (P2B-027)', () => {
  it('the gust is bounded 0..1 and deterministic from its seed', () => {
    for (const seed of [1, 77, windSeed('back_alley'), windSeed('shotengai')]) {
      let lo = 1;
      let hi = 0;
      for (let t = 0; t < 600; t += 0.37) {
        const g = windGust(t, seed);
        expect(g).toBeGreaterThanOrEqual(0);
        expect(g).toBeLessThanOrEqual(1);
        expect(windGust(t, seed)).toBe(g);
        lo = Math.min(lo, g);
        hi = Math.max(hi, g);
      }
      // It really gusts: lulls and gusts over ten minutes.
      expect(hi - lo).toBeGreaterThan(0.6);
    }
    // Another seed is another sequence.
    const a = [3, 9, 17, 40].map((t) => windGust(t, 1));
    const b = [3, 9, 17, 40].map((t) => windGust(t, 2));
    expect(a).not.toEqual(b);
  });

  it('strength scales calm < rain < heavy rain, and the sheltered places are calmer than the open alley', () => {
    for (const r of ['back_alley', 'shotengai', 'ramen_kitchen', 'den']) {
      expect(windStrength('clear', r)).toBeLessThan(windStrength('rain', r));
      expect(windStrength('rain', r)).toBeLessThan(windStrength('heavy_rain', r));
    }
    for (const w of ['clear', 'rain', 'heavy_rain']) {
      expect(windStrength(w, 'den')).toBeLessThan(windStrength(w, 'shotengai'));
      expect(windStrength(w, 'ramen_kitchen')).toBeLessThan(windStrength(w, 'shotengai'));
      expect(windStrength(w, 'shotengai')).toBeLessThan(windStrength(w, 'back_alley'));
    }
    // And the swing amplitude follows the strength at the same moment.
    const at = (w: string): number => windStateAt(20, windStrength(w, 'back_alley'), 5, false).amp;
    expect(at('clear')).toBeLessThan(at('rain'));
    expect(at('rain')).toBeLessThan(at('heavy_rain'));
  });

  it('reduced motion halves the amplitude (and the lean), same phase', () => {
    for (const t of [0, 4.2, 31, 77.7]) {
      const full = windStateAt(t, 0.5, 9, false);
      const half = windStateAt(t, 0.5, 9, true);
      expect(half.amp).toBeCloseTo(full.amp / 2, 10);
      expect(half.lean).toBeCloseTo(full.lean / 2, 10);
      expect(half.time).toBe(full.time);
      // A hem moves about half as far.
      const tag: WindTag = { pivot: [0, 1, 0], axis: [1, 0, 0], phase: 0.3 };
      const f = windOffset([0, 0.5, 0], tag, full);
      const h = windOffset([0, 0.5, 0], tag, half);
      expect(Math.abs(h[0])).toBeCloseTo(Math.abs(f[0]) / 2, 2);
    }
  });

  it('a hinge never moves, a hem moves more than the middle, a one sided piece never swings back past rest', () => {
    const tag: WindTag = { pivot: [1, 2, 3], axis: [0, 0, 0.8], phase: 1.1, oneSided: true };
    let maxMid = 0;
    let maxHem = 0;
    for (let t = 0; t < 60; t += 0.5) {
      const s = windStateAt(t, 0.5, 3, false);
      expect(windOffset([1, 2, 3], tag, s)).toEqual([0, 0, 0]);
      const mid = windOffset([1, 1.8, 3], tag, s);
      const hem = windOffset([1, 1.6, 3], tag, s);
      expect(hem[2]).toBeGreaterThanOrEqual(0);
      expect(mid[2]).toBeGreaterThanOrEqual(0);
      maxMid = Math.max(maxMid, mid[2]);
      maxHem = Math.max(maxHem, hem[2]);
      // A rotation: the hem rises a little as it swings out, never drops below rest.
      expect(hem[1]).toBeGreaterThanOrEqual(-1e-12);
    }
    // A ripple runs down the cloth (a middle can lead its hem for a moment), but the hem swings farthest.
    expect(maxHem).toBeGreaterThan(maxMid * 1.5);
  });

  it('the rain loops swell with the gust, bounded, on the same clock and seed', () => {
    expect(windRainGain(0)).toBeCloseTo(0.82, 6);
    expect(windRainGain(1)).toBeCloseTo(1.18, 6);
    expect(windRainGain(0.5)).toBeCloseTo(1, 6);
    for (let t = 0; t < 120; t += 1.3) {
      const g = windGust(t, windSeed('back_alley'));
      expect(windRainGainAt('back_alley', t)).toBeCloseTo(windRainGain(g), 12);
    }
  });

  it('a wind geometry carries each piece hinge; a set steps at 30 Hz on Low and halves with reduced motion', () => {
    const wg = new WindGeometry();
    wg.add('a', 'cloth', new THREE.BoxGeometry(0.2, 0.4, 0.01).translate(0, -0.2, 0), { pivot: [0, 0, 0], axis: [0, 0, 1], phase: 0 });
    wg.add('b', 'cloth', new THREE.BoxGeometry(0.2, 0.4, 0.01).translate(0.3, -0.2, 0), { pivot: [0.3, 0, 0], axis: [0, 0, 0.5], phase: 2 });
    const set = new WindSet('back_alley', 'heavy_rain');
    const mat = new THREE.MeshStandardMaterial();
    const mesh = set.addMesh(wg, mat, 'test') as THREE.Mesh;
    expect(mesh.geometry.getAttribute('aWindPivot').count).toBe(72);
    expect(mat.customProgramCacheKey()).toContain('wind1');
    const before = { ...windEnv };
    try {
      windEnv.weather = null;
      windEnv.reduced = false;
      windEnv.low = true;
      set.update(10.001);
      const u0 = set.uniforms.uWind.value.x;
      set.update(10.02); // same 1/30 s step
      expect(set.uniforms.uWind.value.x).toBe(u0);
      set.update(10.04);
      expect(set.uniforms.uWind.value.x).not.toBe(u0);
      // A held clock on Low still follows a reduced motion change.
      const lowAmp = set.uniforms.uWind.value.y;
      windEnv.forceReduced = true;
      set.update(10.04);
      expect(set.uniforms.uWind.value.y).toBeCloseTo(lowAmp / 2, 10);
      windEnv.forceReduced = null;
      windEnv.low = false;
      set.update(12);
      const amp = set.uniforms.uWind.value.y;
      windEnv.forceReduced = true;
      set.update(12);
      expect(set.uniforms.uWind.value.y).toBeCloseTo(amp / 2, 10);
      // The probe: per region strengths and two pieces moving by different amounts.
      windEnv.forceReduced = null;
      set.update(13);
      const p = set.probe();
      expect(p.regions['ramen_kitchen']).toBeLessThan(p.regions['shotengai'] as number);
      expect(p.items).toHaveLength(2);
      expect(p.items[0]?.move).not.toBe(p.items[1]?.move);
    } finally {
      Object.assign(windEnv, before);
      mat.dispose();
      mesh.geometry.dispose();
    }
  });

  it('a lantern swings from its top: the top stays put, the bottom moves along the wind', () => {
    const geo = new THREE.BoxGeometry(0.1, 0.3, 0.1).translate(0, 0.15, 0);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial(), 1);
    inst.setMatrixAt(0, new THREE.Matrix4().makeTranslation(2, 1, 0));
    const sw = instanceSwayer('l', 'lantern', [{ instances: [[inst, 0]], hinge: [2, 1.3, 0], hem: [2, 1, 0], axis: [0.6, 0, 0], side: [0, 0, 0], phase: 0 }]);
    let maxX = 0;
    for (let t = 0; t < 30; t += 0.25) {
      const s = windStateAt(t, 0.5, 4, false);
      sw.update(s);
      const m = new THREE.Matrix4();
      inst.getMatrixAt(0, m);
      // The top (local y 0.3) stays at the hinge.
      const top = new THREE.Vector3(0, 0.3, 0).applyMatrix4(m);
      expect(top.distanceTo(new THREE.Vector3(2, 1.3, 0))).toBeLessThan(1e-6); // float32 instance matrices
      const bottom = new THREE.Vector3(0, 0, 0).applyMatrix4(m);
      const hem = sw.hems(s)[0]?.move as V3;
      expect(bottom.x - 2).toBeCloseTo(hem[0], 5);
      maxX = Math.max(maxX, Math.abs(bottom.x - 2));
    }
    expect(maxX).toBeGreaterThan(0.01);
    geo.dispose();
  });

  it('the alley laundry: the rope grab points and the climbable towel move under 1 cm, the hems move a lot', () => {
    const wg = new WindGeometry();
    laundryPieces().forEach((p, i) => addWindPiece(wg, p.id, 'laundry', { at: [0, 0, 0] }, { pivot: p.pivot, axis: [p.normal[0], 0, p.normal[2]], phase: i }, p.build));
    const set = new WindSet('back_alley', 'storm');
    const mat = new THREE.MeshStandardMaterial();
    const mesh = set.addMesh(wg, mat, 'laundry') as THREE.Mesh;
    // The rope (the balance line the rat walks and grabs) over every piece and between them.
    for (const u of [...CLOTHES.map((c) => c.u), 0.25, 0.46, 0.56]) {
      const p = laundryAt(u);
      expect(set.maxMoveNear([p[0], p[1], p[2]], 0.02, 0, 30), `rope at u ${u}`).toBeLessThan(0.01);
    }
    // The climbable towel over AC4 is not in the wind mesh at all.
    for (const y of [AC4.y1, (AC4.y1 + CRATE_TOP) / 2, CRATE_TOP + 0.05]) expect(set.maxMoveNear([TOWEL_AC4.x, y, TOWEL_AC4.z], 0.05, 0, 30)).toBe(0);
    // The hems do swing in a storm (several cm).
    set.update(20);
    const moves = set.probe().items.map((i) => i.move);
    expect(Math.max(...moves)).toBeGreaterThan(0.03);
    expect(new Set(moves.map((m) => m.toFixed(4))).size).toBe(moves.length);
    mat.dispose();
    mesh.geometry.dispose();
  });
});
