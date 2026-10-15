import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { colliderBounds, decodeProbes, encodeProbes, probeGridFor, probeHash, PROBE_PARAMS, PROBE_STRIDE, PROBE_VERSION, type ProbeHeader } from './probeData';
import { fillFromProbe, gridFromFile, PROBE_FRAG_BODY, PROBE_LOOK, probeSample, ProbeSystem, probeUniforms, registerProbeActor, sampleProbeGrid, smoothProbe, smoothShare, type ProbeGrid } from './probes';
import type { ColliderDesc } from '../physics/colliders';

/** A 4 x 3 x 3 grid with values that differ per probe and per face (so any blend error shows). */
function grid(): ProbeGrid {
  const dims: [number, number, number] = [4, 3, 3];
  const n = dims[0] * dims[1] * dims[2];
  const faces = new Float32Array(n * 24);
  const direct = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 24; j++) faces[i * 24 + j] = j % 4 === 3 ? 0.3 + 0.7 * (((i * 7 + j) % 11) / 10) : ((i * 13 + j * 5) % 17) / 17;
    for (let c = 0; c < 3; c++) direct[i * 3 + c] = ((i * 3 + c * 7) % 9) / 9;
  }
  return { origin: [-1, 0.05, -0.5], step: [0.5, 0.25, 0.5], dims, faces, direct, ref: 0.3, refColor: [1, 1, 1] };
}

const near = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs((a[i] as number) - (b[i] as number)));
  return m;
};

describe('probe grid sampling (P2B-007)', () => {
  it('a sample at a probe (a cell corner) equals the stored value', () => {
    const g = grid();
    const s = probeSample();
    for (const [ix, iy, iz] of [[0, 0, 0], [2, 1, 1], [3, 2, 2], [1, 2, 0]] as const) {
      const x = g.origin[0] + ix * g.step[0];
      const y = g.origin[1] + iy * g.step[1];
      const z = g.origin[2] + iz * g.step[2];
      sampleProbeGrid(g, x, y, z, s);
      const pi = ix + g.dims[0] * (iy + g.dims[1] * iz);
      expect(near(s.faces, g.faces.subarray(pi * 24, pi * 24 + 24))).toBeLessThan(1e-6);
      expect(near(s.direct, g.direct.subarray(pi * 3, pi * 3 + 3))).toBeLessThan(1e-6);
    }
  });

  it('a lit cell from the bake: the value at its probe is the file value, decoded', () => {
    // One lit probe in a dark grid, through the real file container (quantized as the tool writes it).
    const dims: [number, number, number] = [3, 2, 3];
    const n = 18;
    const bytes = new Uint8Array(n * PROBE_STRIDE);
    for (let i = 0; i < n; i++) for (let f = 0; f < 6; f++) bytes[i * PROBE_STRIDE + f * 4 + 3] = 255;
    const lit = 1 + 3 * (0 + 2 * 1);
    for (let f = 0; f < 6; f++) bytes.set([255, 180, 90, 200], lit * PROBE_STRIDE + f * 4);
    bytes.set([255, 128, 64], lit * PROBE_STRIDE + 24);
    const header: ProbeHeader = { v: PROBE_VERSION, region: 'test', time: 'night', hash: 'x', origin: [0, 0.05, 0], step: [1, 0.5, 1], dims, bounceMax: 0.5, directMax: 2, rays: 4, filled: 0, command: 'c' };
    const g = gridFromFile(decodeProbes(encodeProbes(header, bytes)));
    const s = sampleProbeGrid(g, 1, 0.05, 1, probeSample());
    expect(s.direct[0]).toBeCloseTo(2, 6);
    expect(s.direct[1]).toBeCloseTo((128 / 255) ** 2 * 2, 6);
    expect(s.faces[0]).toBeCloseTo(0.5, 6);
    expect(s.faces[3]).toBeCloseTo(200 / 255, 6);
  });

  it('trilinear sampling is continuous across cell edges (no step at any edge, any axis)', () => {
    const g = grid();
    const a = probeSample();
    const b = probeSample();
    const eps = 1e-6;
    for (let ix = 1; ix < g.dims[0] - 1; ix++) {
      const x = g.origin[0] + ix * g.step[0];
      for (const [y, z] of [[0.13, -0.31], [0.4, 0.2], [0.05, 0.5]] as const) {
        sampleProbeGrid(g, x - eps, y, z, a);
        sampleProbeGrid(g, x + eps, y, z, b);
        expect(near(a.faces, b.faces)).toBeLessThan(1e-4);
        expect(near(a.direct, b.direct)).toBeLessThan(1e-4);
      }
    }
    for (const yEdge of [0.3]) {
      sampleProbeGrid(g, -0.37, yEdge - eps, 0.11, a);
      sampleProbeGrid(g, -0.37, yEdge + eps, 0.11, b);
      expect(near(a.faces, b.faces)).toBeLessThan(1e-4);
    }
    for (const zEdge of [0]) {
      sampleProbeGrid(g, 0.21, 0.2, zEdge - eps, a);
      sampleProbeGrid(g, 0.21, 0.2, zEdge + eps, b);
      expect(near(a.faces, b.faces)).toBeLessThan(1e-4);
    }
    // And a fine walk across the whole grid never jumps more than the slope allows.
    let prev: Float32Array | null = null;
    for (let k = 0; k <= 400; k++) {
      sampleProbeGrid(g, -1.2 + (k / 400) * 2.0, 0.21, 0.13, a);
      if (prev) expect(near(a.faces, prev)).toBeLessThan(0.02);
      prev = a.faces.slice();
    }
  });

  it('no NaN at the region bounds, outside them, at NaN or infinite input, or on a one probe axis', () => {
    const g = grid();
    const s = probeSample();
    const pts: Array<[number, number, number]> = [
      [g.origin[0], g.origin[1], g.origin[2]],
      [g.origin[0] + 3 * 0.5, g.origin[1] + 2 * 0.25, g.origin[2] + 2 * 0.5],
      [-50, -3, 99],
      [50, 40, -99],
      [Number.NaN, 0.1, 0.1],
      [0.1, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY],
    ];
    for (const [x, y, z] of pts) {
      sampleProbeGrid(g, x, y, z, s);
      for (const v of s.faces) expect(Number.isFinite(v)).toBe(true);
      for (const v of s.direct) expect(Number.isFinite(v)).toBe(true);
    }
    // Outside the box reads the edge probe.
    sampleProbeGrid(g, 50, 40, 99, s);
    const last = g.faces.length / 24 - 1;
    expect(near(s.faces, g.faces.subarray(last * 24))).toBeLessThan(1e-6);
    const flat: ProbeGrid = { ...g, dims: [1, 1, 1], faces: g.faces.slice(0, 24), direct: g.direct.slice(0, 3) };
    sampleProbeGrid(flat, 0.7, 2, -4, s);
    expect(near(s.faces, flat.faces)).toBeLessThan(1e-6);
  });
});

describe('probe smoothing (P2B-007)', () => {
  it('reaches 90% of a step in 0.15 s (plus or minus 0.03) at 60 Hz and at uneven frames', () => {
    for (const frames of [[1 / 60], [1 / 30, 1 / 144, 1 / 60, 0.02]]) {
      const cur = probeSample();
      const target = probeSample();
      target.faces.fill(1);
      target.direct.fill(1);
      cur.faces.fill(0);
      cur.direct.fill(0);
      let t = 0;
      let k = 0;
      let reached = -1;
      while (t < 1 && reached < 0) {
        const dt = frames[k++ % frames.length] as number;
        smoothProbe(cur, target, dt);
        t += dt;
        if ((cur.faces[0] as number) >= 0.9 && (cur.direct[2] as number) >= 0.9) reached = t;
      }
      expect(reached).toBeGreaterThan(0.15 - 0.03);
      expect(reached).toBeLessThan(0.15 + 0.03);
    }
    expect(smoothShare(PROBE_LOOK.smoothSec)).toBeCloseTo(0.9, 9);
    expect(smoothShare(0)).toBe(0);
  });
});

describe('probe fill and system (P2B-007)', () => {
  it('the fill is brighter in a pool than in shadow, inside the readability clamps, and shifts with the local hue', () => {
    const preset = new THREE.Color(0xffd9b0);
    const rim = new THREE.Color(0xffa24e);
    const pool = probeSample();
    pool.direct.set([0.6, 0.25, 0.08]);
    const shade = probeSample();
    shade.direct.set([0.05, 0.03, 0.02]);
    const cold = probeSample();
    cold.direct.set([0.05, 0.14, 0.16]);
    // A warm region (candles): its typical light is orange.
    const region = { ref: 0.12, refColor: [2.2, 0.8, 0.3] as [number, number, number] };
    const a = fillFromProbe(pool, preset, rim, region);
    const aScale = a.scale;
    const aRim = a.rimColor.clone();
    const b = fillFromProbe(shade, preset, rim, region);
    expect(aScale).toBeGreaterThan(b.scale);
    expect(aScale).toBeLessThanOrEqual(PROBE_LOOK.fillMax);
    expect(b.scale).toBeGreaterThanOrEqual(PROBE_LOOK.fillMin);
    const c = fillFromProbe(cold, preset, rim, region);
    const hsl = { h: 0, s: 0, l: 0 };
    c.rimColor.getHSL(hsl);
    const coldHue = hsl.h * 360;
    aRim.getHSL(hsl);
    expect(Math.abs(coldHue - hsl.h * 360)).toBeGreaterThan(60);
    // A light the colour of the region's typical light leaves the presets' hues alone.
    const typical = probeSample();
    typical.direct.set([0.22 * 1.2, 0.08 * 1.2, 0.03 * 1.2]);
    const t = fillFromProbe(typical, preset, rim, { ref: 0.12, refColor: [0.22 / 0.1048, 0.08 / 0.1048, 0.03 / 0.1048] });
    const ph = { h: 0, s: 0, l: 0 };
    preset.getHSL(ph);
    t.color.getHSL(hsl);
    expect(Math.abs(hsl.h - ph.h) * 360).toBeLessThan(1);
    // An empty probe gives the presets back.
    const dark = fillFromProbe(probeSample(), preset, rim, region);
    expect(dark.color.equals(preset)).toBe(true);
    expect(dark.scale).toBe(PROBE_LOOK.fillMin);
  });

  it("writes each in-scene actor's cube, leaves actors outside the scene alone, and drops back to the flat ambient when off", () => {
    const scene = new THREE.Scene();
    const inside = new THREE.Group();
    inside.position.set(0, 0, 0);
    scene.add(inside);
    const outside = new THREE.Group();
    const uIn = probeUniforms();
    const uOut = probeUniforms();
    const offIn = registerProbeActor(inside, uIn, 0.05);
    const offOut = registerProbeActor(outside, uOut, 0.05);
    try {
      const sys = new ProbeSystem();
      const g = grid();
      const fill = sys.update(scene, g, 1 / 60, inside, true, new THREE.Color(1, 1, 1), new THREE.Color(1, 1, 1));
      expect(fill).not.toBeNull();
      expect(uIn.probeAmt.value).toBe(1);
      expect(uOut.probeAmt.value).toBe(0);
      const s = sampleProbeGrid(g, 0, 0.05, 0, probeSample());
      expect((uIn.probeCube.value[2] as THREE.Vector4).w).toBeCloseTo(s.faces[11] as number, 6);
      expect((uIn.probeCube.value[0] as THREE.Vector4).x).toBeCloseTo((s.faces[0] as number) * PROBE_LOOK.bounceGain, 5);
      expect(sys.update(scene, g, 1 / 60, inside, false, new THREE.Color(), new THREE.Color())).toBeNull();
      expect(uIn.probeAmt.value).toBe(0);
      expect(sys.update(scene, null, 1 / 60, inside, true, new THREE.Color(), new THREE.Color())).toBeNull();
      expect(sys.stats().registered).toBeGreaterThanOrEqual(2);
    } finally {
      offIn();
      offOut();
    }
  });

  it('the shader term is a no-op at probeAmt 0 (Low keeps the old flat ambient)', () => {
    expect(PROBE_FRAG_BODY).toContain('mix( 1.0, nzPr.a, probeAmt )');
    expect(PROBE_FRAG_BODY).toContain('probeAmt * nzPr.rgb');
  });
});

describe('probe data (P2B-007)', () => {
  const box = (pos: [number, number, number], half: [number, number, number], extra: Partial<ColliderDesc> = {}): ColliderDesc => ({ shape: 'box', pos, half, ...extra }) as ColliderDesc;

  it('the grid covers the solid colliders (sensors left out) from rat height to a human chest', () => {
    const cols = [box([0, -0.05, 0], [3, 0.05, 2]), box([0, 1, -2.1], [3, 1, 0.1]), box([50, 0, 50], [1, 1, 1], { sensor: true })];
    expect(colliderBounds(cols).max.x).toBeCloseTo(3, 6);
    const g = probeGridFor('test', cols, 0);
    if (!g) throw new Error('no grid');
    expect(g.origin[0]).toBeCloseTo(-3, 6);
    expect(g.origin[1]).toBeCloseTo(PROBE_PARAMS.lift, 6);
    expect(g.origin[2]).toBeCloseTo(-2.2, 6);
    expect(g.origin[0] + (g.dims[0] - 1) * g.step[0]).toBeGreaterThanOrEqual(3 - 1e-6);
    expect(g.origin[1] + (g.dims[1] - 1) * g.step[1]).toBeLessThanOrEqual(PROBE_PARAMS.top + 1e-6);
    expect(probeGridFor('den', cols, 0)?.step[0]).toBe(0.5);
    // A huge box spreads the probes wider instead of making too many.
    const big = probeGridFor('test', [box([0, 0, 0], [200, 1, 200])], 0);
    if (!big) throw new Error('no grid');
    expect(big.dims[0] * big.dims[1] * big.dims[2]).toBeLessThanOrEqual(PROBE_PARAMS.maxProbes);
  });

  it('the hash follows colliders and light places, not light colour or intensity, and round trips the container', () => {
    const cols = [box([0, -0.05, 0], [3, 0.05, 2])];
    const mk = (): { root: THREE.Group; lamp: THREE.PointLight } => {
      const root = new THREE.Group();
      const lamp = new THREE.PointLight(0xffaa66, 2, 3, 1.7);
      lamp.position.set(0.5, 0.6, 0.2);
      root.add(lamp);
      return { root, lamp };
    };
    const spec = probeGridFor('test', cols, 0);
    if (!spec) throw new Error('no grid');
    const a = probeHash(mk().root, cols, spec);
    const b = mk();
    b.lamp.intensity = 0.2;
    b.lamp.color.setHex(0x00ffff);
    expect(probeHash(b.root, cols, spec)).toBe(a);
    b.lamp.position.x += 0.05;
    expect(probeHash(b.root, cols, spec)).not.toBe(a);
    expect(probeHash(mk().root, [box([0, -0.05, 0], [3, 0.05, 2.1])], spec)).not.toBe(a);
    const n = spec.dims[0] * spec.dims[1] * spec.dims[2];
    const bytes = new Uint8Array(n * PROBE_STRIDE).map((_, i) => (i * 37) % 256);
    const header: ProbeHeader = { v: PROBE_VERSION, region: 'test', time: 'night', hash: a, origin: spec.origin, step: spec.step, dims: spec.dims, bounceMax: 0.2, directMax: 1.5, rays: 32, filled: 0, command: 'c' };
    const back = decodeProbes(encodeProbes(header, bytes));
    expect(back.header).toEqual(header);
    expect(Array.from(back.bytes)).toEqual(Array.from(bytes));
  });
});
