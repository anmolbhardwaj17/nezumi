import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BAKE_PARAMS, BAKE_VERSION, bakeCommand, bakeKeyOf, bakeSlot, bakeTargets, decodeBake, decodeSplits, encodeBake, encodeSplits, layoutHash, slotVariant, type BakeHeader } from './bakeData';
import { probeCommand, probeKeyOf } from './probeData';
import { applyBake, BAKE_FRAG_BODY, BAKE_PROGRAM_KEY, BAKE_VERT_BODY, bakeCurve, bakeOnFor, readBakeOff } from './bake';
import { QUALITY_PRESETS } from './quality';
import { Refiner } from './tessellate';

/** A tiny region: a 2 m floor and a wall as targets, a box prop (instanced: occluder only), a lamp, a decal sharing the floor material. */
function scene(): { root: THREE.Group; floor: THREE.Mesh; wall: THREE.Mesh; prop: THREE.InstancedMesh; decal: THREE.Mesh; lamp: THREE.PointLight; mat: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x808080 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), mat);
  floor.userData['bake'] = 'target';
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(2, 1).translate(0, 0.5, -1), new THREE.MeshLambertMaterial({ color: 0x884422 }));
  wall.userData['bake'] = 'target';
  const prop = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 0.3, 0.3).translate(0, 0.15, 0), new THREE.MeshStandardMaterial(), 1);
  prop.userData['bake'] = 'occluder';
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2).rotateX(-Math.PI / 2).translate(0.5, 0.002, 0.5), mat);
  const lamp = new THREE.PointLight(0xffaa66, 2, 3, 1.7);
  lamp.position.set(0.5, 0.6, 0.2);
  root.add(floor, wall, prop, decal, lamp);
  return { root, floor, wall, prop, decal, lamp, mat };
}

/** A fake bake of `root` (what the tool writes, without tracing): base passes, one marked round, made up values. */
function fakeBake(root: THREE.Object3D): Uint8Array {
  const layout = layoutHash(root);
  const splits: number[][][] = [];
  const meshes: BakeHeader['meshes'] = [];
  let verts = 0;
  for (const t of layout.targets) {
    const r = new Refiner(t.geometry).record();
    while (r.passWide(BAKE_PARAMS.tess)) {
      /* base */
    }
    r.passMarked([0, 1]);
    splits.push(r.passes ?? []);
    meshes.push({ name: t.name, verts: r.vertexCount, passes: (r.passes ?? []).length });
    verts += r.vertexCount;
  }
  const rgba = new Uint8Array(verts * 4).map((_, i) => (i % 4 === 3 ? 200 : i % 7));
  const header: BakeHeader = { v: BAKE_VERSION, region: 'test', time: 'night', hash: layout.hash, rays: 4, aoRadius: 0.3, far: 2.5, tess: BAKE_PARAMS.tess, bounceMax: 2, meshes, verts, command: 'node harness/bin/bakelight.mjs test --time night' };
  return encodeBake(header, splits, rgba);
}

describe('bake data (P2B-006)', () => {
  it('targets are the marked lit meshes, in scene order; instanced meshes and unmarked meshes are not', () => {
    const s = scene();
    expect(bakeTargets(s.root)).toEqual([s.floor, s.wall]);
    s.wall.visible = false;
    expect(bakeTargets(s.root)).toEqual([s.floor]);
  });

  it('the layout hash follows geometry and light places, not light colour or intensity', () => {
    const a = layoutHash(scene().root).hash;
    expect(layoutHash(scene().root).hash).toBe(a);
    const s1 = scene();
    s1.lamp.intensity = 0.3;
    s1.lamp.color.setHex(0x00ffff);
    expect(layoutHash(s1.root).hash).toBe(a);
    const s2 = scene();
    s2.lamp.position.x += 0.05;
    expect(layoutHash(s2.root).hash).not.toBe(a);
    const s3 = scene();
    const pos = s3.floor.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setY(0, pos.getY(0) + 0.004);
    expect(layoutHash(s3.root).hash).not.toBe(a);
    const s4 = scene();
    s4.wall.position.z += 0.01;
    expect(layoutHash(s4.root).hash).not.toBe(a);
  });

  it('split streams and the container round trip', () => {
    const splits = [[[0, 1, 5, 3, 2, 7, 900, 4]], [], [[3, 1], [1, 2, 0, 4]]];
    const back = decodeSplits(encodeSplits(splits), 3);
    expect(back.map((m) => m.map((p) => Array.from(p)))).toEqual(splits);
    const s = scene();
    const file = decodeBake(fakeBake(s.root));
    expect(file.header.hash).toBe(layoutHash(s.root).hash);
    expect(file.rgba.length).toBe(file.header.verts * 4);
    expect(file.rgba[3]).toBe(200);
    expect(file.rgba[5]).toBe(5 % 7);
  });

  it('a replayed pass list rebuilds exactly the geometry the tool split', () => {
    const g = new THREE.PlaneGeometry(2, 1.3, 2, 1);
    const r = new Refiner(g).record();
    while (r.passWide(0.3)) {
      /* base */
    }
    r.passMarked([0, 3, 7]);
    r.passMarked([1, 2]);
    const a = r.build();
    const q = new Refiner(g);
    for (const p of decodeSplits(encodeSplits([r.passes ?? []]), 1)[0] ?? []) q.replay(p);
    const b = q.build();
    expect(Array.from(b.index?.array ?? [])).toEqual(Array.from(a.index?.array ?? []));
    expect(Array.from(b.getAttribute('position').array)).toEqual(Array.from(a.getAttribute('position').array));
    expect(Array.from(b.getAttribute('uv').array)).toEqual(Array.from(a.getAttribute('uv').array));
  });

  it('names bake files by region and time', () => {
    expect(bakeKeyOf('/x/src/data/bake/den.night.bin')).toEqual({ region: 'den', time: 'night' });
    expect(bakeKeyOf('ramen_kitchen.dawn.bin')).toEqual({ region: 'ramen_kitchen', time: 'dawn' });
    expect(bakeKeyOf('den.night.json')).toBeNull();
  });
});

describe('bake slots (P4-026)', () => {
  it('the past era has its own slot per time; file names, commands and the inverse agree', () => {
    expect(bakeSlot({ time: 'night', era: 'present' })).toBe('night');
    expect(bakeSlot({ time: 'night', era: 'past' })).toBe('past_night');
    expect(bakeSlot({ time: 'day', era: 'past' })).toBe('past_day');
    expect(slotVariant('past_day')).toEqual({ time: 'day', era: 'past' });
    expect(slotVariant('dusk')).toEqual({ time: 'dusk', era: 'present' });
    expect(bakeKeyOf('src/data/bake/back_alley.past_night.bin')).toEqual({ region: 'back_alley', time: 'past_night' });
    expect(probeKeyOf('../data/probes/den.past_night.bin')).toEqual({ region: 'den', time: 'past_night' });
    expect(bakeKeyOf('src/data/bake/den.night.bin')).toEqual({ region: 'den', time: 'night' });
    expect(bakeCommand('den', 'past_night')).toBe('node harness/bin/bakelight.mjs den --time night --era past');
    expect(bakeCommand('den', 'night')).toBe('node harness/bin/bakelight.mjs den --time night');
    expect(probeCommand('ramen_kitchen', 'past_day')).toBe('node harness/bin/bakelight.mjs ramen_kitchen --time day --era past --probes-only');
  });
});

describe('bake apply (P2B-006)', () => {
  it('a fresh file splits the targets, adds the attribute and patches every lit material once (neutral elsewhere)', async () => {
    const s = scene();
    const file = decodeBake(fakeBake(s.root));
    const floorGeo = s.floor.geometry;
    const st = await applyBake(s.root, file, 'night', 'test');
    expect(st.state).toBe('applied');
    expect(st.verts).toBe(file.header.verts);
    expect(s.floor.geometry).not.toBe(floorGeo);
    expect(s.floor.geometry.getAttribute('position').count).toBe(file.header.meshes[0]?.verts);
    const bl = s.floor.geometry.getAttribute('bakeLight') as THREE.BufferAttribute;
    expect(bl.itemSize).toBe(4);
    expect(bl.normalized).toBe(true);
    // The decal shares the floor material: it gets the neutral attribute (no AO, no bounce).
    const nb = s.decal.geometry.getAttribute('bakeLight') as THREE.BufferAttribute;
    expect([nb.getX(0), nb.getW(0)]).toEqual([0, 1]);
    // The instanced prop's material is lit too: patched, neutral attribute on its geometry.
    expect(s.prop.geometry.getAttribute('bakeLight')).toBeTruthy();
    expect(s.mat.customProgramCacheKey()).toContain(BAKE_PROGRAM_KEY);
    expect(st.materials).toBe(3);
    // The patch puts the attribute and the light terms into the shader.
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <lights_fragment_end>' } as unknown as THREE.WebGLProgramParametersWithUniforms;
    s.mat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain('attribute vec4 bakeLight');
    expect(shader.fragmentShader).toContain('reflectedLight.indirectDiffuse *= bakeAo');
    expect(Object.keys(shader.uniforms)).toEqual(['bakeAmt', 'bakeBounce', 'bakeDirect', 'bakePowV', 'bakeK']);
  });

  it('a stale file (the layout moved) is ignored: nothing changes, and the status names the bake command', async () => {
    const s = scene();
    const file = decodeBake(fakeBake(s.root));
    s.wall.position.z += 0.05;
    const geo = s.floor.geometry;
    const key = s.mat.customProgramCacheKey();
    const st = await applyBake(s.root, file, 'night', 'test');
    expect(st.state).toBe('stale');
    expect(st.command).toBe('node harness/bin/bakelight.mjs test --time night');
    expect(s.floor.geometry).toBe(geo);
    expect(s.floor.geometry.getAttribute('bakeLight')).toBeUndefined();
    expect(s.mat.customProgramCacheKey()).toBe(key);
  });

  it('is off on Low and with ?bake=0', () => {
    expect(bakeOnFor(QUALITY_PRESETS.low)).toBe(false);
    expect(bakeOnFor(QUALITY_PRESETS.medium)).toBe(true);
    expect(bakeOnFor(QUALITY_PRESETS.high)).toBe(true);
    expect(readBakeOff('?debug=1&bake=0')).toBe(true);
    expect(readBakeOff('?debug=1')).toBe(false);
  });
});

describe('bake shader patch (P4-023, P5-081)', () => {
  it('takes no pow per pixel and clamps the varying before it multiplies (a tiny negative from interpolation)', () => {
    expect(BAKE_FRAG_BODY).not.toMatch(/\bpow\(/);
    expect(BAKE_FRAG_BODY).toMatch(/clamp\(\s*vBakeLight,/);
    // The vertex pows read the normalized bytes (0..1, never negative).
    const pows = [...BAKE_VERT_BODY.matchAll(/pow\(\s*([^,]+?),/g)].map((m) => m[1] ?? '');
    expect(pows).toEqual(['bakeLight.rgb', 'bakeLight.a']);
  });

  it('splits each curve into a vertex pow and a whole power 1..3 that give x^p at every vertex', () => {
    for (const p of [1.4, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.2, 4]) {
      const c = bakeCurve(p);
      expect(Number.isInteger(c.k) && c.k >= 1 && c.k <= 3).toBe(true);
      expect(c.v * c.k).toBeCloseTo(p, 10);
      for (const x of [0, 0.3, 1]) expect(Math.pow(Math.pow(x, c.v), c.k)).toBeCloseTo(Math.pow(x, p), 10);
    }
    expect(bakeCurve(2)).toEqual({ v: 1, k: 2 });
    expect(bakeCurve(3.2).k).toBe(3);
  });
});
