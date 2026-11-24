import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BAKE_ATLAS, atlasLayoutOk, buildBakeAtlas, sampleAtlas, type AtlasTarget } from './bakeAtlas';
import { applyBake, BAKE_FRAG_EARLY_ATLAS, BAKE_PROGRAM_KEY, patchBakeFragment, patchBakeVertex } from './bake';
import { BAKE_PARAMS, BAKE_VERSION, encodeBake, decodeBake, layoutHash, type BakeHeader } from './bakeData';
import { Refiner } from './tessellate';

/** A smooth made up bake value over a point (4 channels, 0..1). */
const field = (p: THREE.Vector3): [number, number, number, number] => [0.5 + 0.4 * Math.sin(p.x * 2.1), 0.5 + 0.4 * Math.cos(p.z * 1.7), 0.3 + 0.2 * Math.sin(p.x + p.z), 0.6 + 0.3 * Math.cos(p.x * 1.3 - p.z)];

/** A split geometry (base splits to 0.25 m, then a marked round) with the field at its vertices, and its origins. */
function splitTarget(g: THREE.BufferGeometry): AtlasTarget {
  const r = new Refiner(g).trackOrigin();
  while (r.passWide(0.25)) {
    /* base */
  }
  r.passMarked([0, 1, 2]);
  const split = r.build();
  const P = split.getAttribute('position');
  const values = new Float32Array(P.count * 4);
  const p = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) values.set(field(p.fromBufferAttribute(P, i)), i * 4);
  return { orig: g, split, origin: r.origin ?? [], values };
}

/** The split geometry's own value at a point inside split triangle `s` (the piecewise linear light the vertex path draws). */
function exactAt(t: AtlasTarget, s: number, b: [number, number, number]): [number, number, number, number] {
  const ix = t.split.index?.array as ArrayLike<number>;
  const out: [number, number, number, number] = [0, 0, 0, 0];
  for (let k = 0; k < 3; k++) for (let ch = 0; ch < 4; ch++) out[ch] = (out[ch] ?? 0) + (b[k] ?? 0) * (t.values[(ix[s * 3 + k] ?? 0) * 4 + ch] ?? 0);
  return out;
}

describe('bake atlas (P7-145)', () => {
  it('groups a box into its six faces and reads back the split light within a few percent everywhere', async () => {
    const box = new THREE.BoxGeometry(3, 0.3, 2);
    const t = splitTarget(box);
    const atlas = await buildBakeAtlas([t]);
    expect(atlas).not.toBeNull();
    if (!atlas) return;
    expect(atlas.charts).toBe(6);
    // Every texel is in the budget; the target's own triangles are drawn (12), not the splits.
    expect(atlas.width * atlas.height).toBeLessThanOrEqual(BAKE_ATLAS.maxTexels * 1.6);
    const g = atlas.geos[0] as THREE.BufferGeometry;
    expect((g.index?.count ?? 0) / 3).toBe(12);
    expect(g.getAttribute('bakeUv').itemSize).toBe(2);
    // Sample the atlas where each split triangle is (through the drawn triangle's interpolated atlas coordinate) and
    // compare with the vertex path's value there.
    const ix = t.split.index?.array as ArrayLike<number>;
    const P = t.split.getAttribute('position');
    const gi = g.index?.array as ArrayLike<number>;
    const GP = g.getAttribute('position');
    const UV = g.getAttribute('bakeUv');
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const p = new THREE.Vector3();
    const tri = new THREE.Triangle();
    const bary = new THREE.Vector3();
    let worst = 0;
    let n = 0;
    for (let s = 0; s < (t.split.index?.count ?? 0) / 3; s += 3) {
      const w: [number, number, number] = [0.2 + ((s * 7) % 5) * 0.1, 0.3, 0];
      w[2] = 1 - w[0] - w[1];
      a.fromBufferAttribute(P, ix[s * 3] ?? 0);
      b.fromBufferAttribute(P, ix[s * 3 + 1] ?? 0);
      c.fromBufferAttribute(P, ix[s * 3 + 2] ?? 0);
      p.set(0, 0, 0).addScaledVector(a, w[0]).addScaledVector(b, w[1]).addScaledVector(c, w[2]);
      const want = exactAt(t, s, w);
      // The drawn triangle that holds p (its input triangle) and the atlas coordinate there.
      const o = t.origin[s] ?? 0;
      tri.set(new THREE.Vector3().fromBufferAttribute(GP, gi[o * 3] ?? 0), new THREE.Vector3().fromBufferAttribute(GP, gi[o * 3 + 1] ?? 0), new THREE.Vector3().fromBufferAttribute(GP, gi[o * 3 + 2] ?? 0));
      tri.getBarycoord(p, bary);
      const u = bary.x * UV.getX(gi[o * 3] ?? 0) + bary.y * UV.getX(gi[o * 3 + 1] ?? 0) + bary.z * UV.getX(gi[o * 3 + 2] ?? 0);
      const v = bary.x * UV.getY(gi[o * 3] ?? 0) + bary.y * UV.getY(gi[o * 3 + 1] ?? 0) + bary.z * UV.getY(gi[o * 3 + 2] ?? 0);
      const got = sampleAtlas(atlas, u, v);
      for (let ch = 0; ch < 4; ch++) { const e = Math.abs((got[ch] ?? 0) - (want[ch] ?? 0)); if (e > 0.02 && process.env['ATLAS_DEBUG']) console.log('err', e.toFixed(3), 'ch', ch, 'p', p.toArray().map((x) => x.toFixed(3)).join(','), 'got', got[ch]?.toFixed(3), 'want', want[ch]?.toFixed(3), 'w', w.map((x) => x.toFixed(2)).join(',')); worst = Math.max(worst, e); }
      n++;
    }
    expect(n).toBeGreaterThan(50);
    expect(worst).toBeLessThan(0.03);
  });

  it('an unsplit chart of many triangles keeps its inner vertices (a wall face round an opening)', async () => {
    const g = new THREE.PlaneGeometry(4, 2, 8, 4);
    const P = g.getAttribute('position');
    const values = new Float32Array(P.count * 4);
    // A dark vertex in the middle (AO at an opening's corner), light elsewhere.
    for (let i = 0; i < P.count; i++) values.set([0.2, 0.2, 0.2, Math.abs(P.getX(i)) < 0.01 && Math.abs(P.getY(i)) < 0.01 ? 0.1 : 0.9], i * 4);
    const tris = (g.index?.count ?? 0) / 3;
    const atlas = await buildBakeAtlas([{ orig: g, split: g, origin: Array.from({ length: tris }, (_, k) => k), values }]);
    expect(atlas?.charts).toBe(1);
    if (!atlas) return;
    const out = atlas.geos[0] as THREE.BufferGeometry;
    const UV = out.getAttribute('bakeUv');
    const OP = out.getAttribute('position');
    let mid = -1;
    for (let i = 0; i < OP.count; i++) if (Math.abs(OP.getX(i)) < 0.01 && Math.abs(OP.getY(i)) < 0.01) mid = i;
    // A sharp dip at one vertex: within a texel's blur of it (sized to the chart's own triangles, not the whole face).
    expect(sampleAtlas(atlas, UV.getX(mid), UV.getY(mid))[3]).toBeLessThan(0.25);
    expect(sampleAtlas(atlas, UV.getX(0), UV.getY(0))[3]).toBeCloseTo(0.9, 1);
  });

  it('keeps the neutral block at the origin (a missing or neutral coordinate reads no bounce, full light)', async () => {
    const atlas = await buildBakeAtlas([splitTarget(new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2))]);
    expect(atlas && sampleAtlas(atlas, 0, 0)).toEqual([0, 0, 0, 1]);
  });

  it('coarsens the charts to fit a small budget, and gives up only when nothing fits', async () => {
    const t = splitTarget(new THREE.PlaneGeometry(6, 6).rotateX(-Math.PI / 2));
    const big = await buildBakeAtlas([t]);
    const small = await buildBakeAtlas([t], { maxTexels: 4096 });
    expect(big && small).toBeTruthy();
    expect(small?.coarsen).toBeGreaterThan(1);
    expect((small?.width ?? 0) * (small?.height ?? 0)).toBeLessThan((big?.width ?? 0) * (big?.height ?? 0));
    expect(await buildBakeAtlas([t], { maxTexels: 8 })).toBeNull();
  });

  it('takes only plain layouts (no morphs, interleaved data or partial draw range)', () => {
    expect(atlasLayoutOk(new THREE.PlaneGeometry(1, 1))).toBe(true);
    expect(atlasLayoutOk(new THREE.BoxGeometry(1, 1, 1))).toBe(true);
    const part = new THREE.BoxGeometry(1, 1, 1);
    part.setDrawRange(0, 6);
    expect(atlasLayoutOk(part)).toBe(false);
    const morph = new THREE.PlaneGeometry(1, 1);
    morph.morphAttributes['position'] = [morph.getAttribute('position').clone()];
    expect(atlasLayoutOk(morph)).toBe(false);
  });

  it('the atlas shader reads the texture early and squares rgb; the vertex shader passes the coordinate', () => {
    const fs = patchBakeFragment(THREE.ShaderLib.physical.fragmentShader, '#define BAKE_KA 2\n#define BAKE_KB 1\n', true);
    expect(fs).toContain('uniform sampler2D bakeTex');
    expect(fs).not.toContain('vBakeLight');
    expect(fs.indexOf(BAKE_FRAG_EARLY_ATLAS)).toBeLessThan(fs.indexOf('#include <normal_fragment_begin>'));
    const vs = patchBakeVertex(THREE.ShaderLib.physical.vertexShader, true);
    expect(vs).toContain('attribute vec2 bakeUv');
    expect(vs).not.toContain('bakeLight');
  });
});

/** A region of a floor (box, split) and a wall that shares a material with a dense knob (too many triangles for the atlas). */
function room(): { root: THREE.Group; floor: THREE.Mesh; wall: THREE.Mesh; ledge: THREE.Mesh; decal: THREE.Mesh; floorMat: THREE.MeshStandardMaterial; wallMat: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x777777 });
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x884422 });
  const fg = new THREE.BoxGeometry(4, 0.2, 3).translate(0, -0.1, 0);
  fg.clearGroups();
  const floor = new THREE.Mesh(fg, floorMat);
  const wg = new THREE.BoxGeometry(4, 1, 0.1).translate(0, 0.5, -1.5);
  wg.clearGroups();
  const wall = new THREE.Mesh(wg, wallMat);
  const ledge = new THREE.Mesh(new THREE.SphereGeometry(0.05, 72, 36).translate(1, 0.3, -1.4), wallMat);
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2).rotateX(-Math.PI / 2).translate(0.5, 0.002, 0.5), floorMat);
  for (const m of [floor, wall, ledge]) m.userData['bake'] = 'target';
  root.add(floor, wall, ledge, decal, new THREE.PointLight(0xffaa66, 2, 3, 1.7));
  return { root, floor, wall, ledge, decal, floorMat, wallMat };
}

function roomBake(root: THREE.Object3D): Uint8Array {
  const layout = layoutHash(root);
  const splits: number[][][] = [];
  const meshes: BakeHeader['meshes'] = [];
  let verts = 0;
  for (const t of layout.targets) {
    const r = new Refiner(t.geometry).record();
    // The ledge is never split (small); floor and wall get the base passes.
    if (t.geometry.boundingBox === null) t.geometry.computeBoundingBox();
    const size = t.geometry.boundingBox?.getSize(new THREE.Vector3()) ?? new THREE.Vector3();
    if (size.x > 1)
      while (r.passWide(BAKE_PARAMS.tess)) {
        /* base */
      }
    splits.push(r.passes ?? []);
    meshes.push({ name: t.name, verts: r.vertexCount, passes: (r.passes ?? []).length });
    verts += r.vertexCount;
  }
  const rgba = new Uint8Array(verts * 4).map((_, i) => (i % 4 === 3 ? 200 : 40 + (i % 9)));
  const header: BakeHeader = { v: BAKE_VERSION, region: 'test', time: 'night', hash: layout.hash, rays: 4, aoRadius: 0.3, far: 2.5, tess: BAKE_PARAMS.tess, bounceMax: 2, meshes, verts, command: 'node harness/bin/bakelight.mjs test --time night' };
  return encodeBake(header, splits, rgba);
}

describe('bake apply with the atlas (P7-145)', () => {
  it('a split floor reads the atlas; a material shared with a target the atlas cannot take stays on the vertex path', async () => {
    const s = room();
    const st = await applyBake(s.root, decodeBake(roomBake(s.root)), 'night', 'test', { keepOriginals: true });
    expect(st.state).toBe('applied');
    expect(st.atlas?.targets).toBe(1);
    // The floor draws its own 12 triangles with atlas coordinates and no vertex bake.
    expect((s.floor.geometry.index?.count ?? 0) / 3).toBe(12);
    expect(s.floor.geometry.getAttribute('bakeUv')).toBeDefined();
    expect(s.floor.geometry.getAttribute('bakeLight')).toBeUndefined();
    expect(s.floorMat.customProgramCacheKey()).toMatch(new RegExp(`${BAKE_PROGRAM_KEY}k\\d\\da$`));
    expect(st.uniforms?.bakeTex.value).toBeInstanceOf(THREE.DataTexture);
    // The decal shares the floor material: a neutral atlas coordinate (the block at the origin).
    expect(Array.from((s.decal.geometry.getAttribute('bakeUv') as THREE.BufferAttribute).array.slice(0, 2))).toEqual([0, 0]);
    // The wall is split, but its material also draws the dense knob: both stay on the vertex path.
    expect(s.wall.geometry.getAttribute('bakeLight')).toBeDefined();
    expect(s.wall.geometry.getAttribute('bakeUv')).toBeUndefined();
    expect(s.wallMat.customProgramCacheKey()).not.toMatch(/a$/);
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader } as unknown as THREE.WebGLProgramParametersWithUniforms;
    s.floorMat.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
    expect(shader.fragmentShader).toContain('texture2D( bakeTex, vBakeUv )');
    expect(Object.keys(shader.uniforms)).toContain('bakeTex');
  });

  it('a region can keep targets off the atlas by name, or all of them (`bakeAtlasSkip`)', async () => {
    const a = room();
    const none = await applyBake(a.root, decodeBake(roomBake(a.root)), 'night', 'test', { atlasSkip: false });
    expect(none.atlas).toBeUndefined();
    expect(a.floor.geometry.getAttribute('bakeLight')).toBeDefined();
    const b = room();
    b.floor.name = 'floor_west';
    const st = await applyBake(b.root, decodeBake(roomBake(b.root)), 'night', 'test', { atlasSkip: ['floor'] });
    expect(st.atlas).toBeUndefined();
    expect(b.floor.geometry.getAttribute('bakeUv')).toBeUndefined();
  });

  it('with the atlas off every split target keeps its split geometry', async () => {
    const s = room();
    const st = await applyBake(s.root, decodeBake(roomBake(s.root)), 'night', 'test', { atlas: false });
    expect(st.atlas).toBeUndefined();
    expect(s.floor.geometry.getAttribute('bakeLight')).toBeDefined();
    expect((s.floor.geometry.index?.count ?? 0) / 3).toBeGreaterThan(12);
    expect(s.floorMat.customProgramCacheKey()).not.toMatch(/a$/);
  });
});
