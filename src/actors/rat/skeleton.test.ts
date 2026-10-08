import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { neutralPose, solveGait } from './gait';
import { RAT_VARIANT_IDS, RAT_VARIANTS } from './params';
import { RatModel } from './ratModel';
import { boneKind, buildRatSkeleton, RAT_BODY_LENGTH, TAIL_BL, tailRadius } from './skeleton';
import { chainShares, limitInfluences, polylineLengths, polylineParam, smoothSkin } from './skinning';

// Heavy builds (rat meshes, whole regions): 3 to 4 s alone, slower when the suite runs beside a verify build.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

describe('rat skeleton (P2-051)', () => {
  it('every variant has the anatomy rig: skull, jaw, neck, spine, shoulders, hips, 3 bone front legs, 4 bone hind legs, tail', () => {
    for (const id of RAT_VARIANT_IDS) {
      const sk = buildRatSkeleton(RAT_VARIANTS[id]);
      const names = sk.bones.map((b) => b.name);
      const count = (k: string): number => names.filter((n) => boneKind(n) === k).length;
      expect(names).toContain('skull');
      expect(names).toContain('jaw');
      expect(names).toContain('hips');
      expect(count('neck')).toBeGreaterThanOrEqual(2);
      expect(count('spine')).toBeGreaterThanOrEqual(5);
      expect(count('shoulder')).toBe(2);
      expect(count('ear')).toBe(2);
      for (const s of ['L', 'R'] as const) {
        expect(sk.frontLeg[s].filter((n) => boneKind(n) === 'frontLeg')).toEqual([`upperArm${s}`, `forearm${s}`, `paw${s}`]);
        expect(sk.hindLeg[s]).toEqual([`thigh${s}`, `shin${s}`, `foot${s}`, `toes${s}`]);
      }
      expect(count('tail')).toBeGreaterThanOrEqual(10);
      expect(names.length).toBeLessThanOrEqual(64);
      // One root, every parent exists and comes before its child (no cycles).
      expect(sk.bones.filter((b) => b.parent === null).map((b) => b.name)).toEqual(['hips']);
      for (let i = 0; i < sk.bones.length; i++) {
        const b = sk.bones[i] as (typeof sk.bones)[number];
        if (b.parent) expect(names.indexOf(b.parent)).toBeLessThan(i);
      }
      // The tail continues the spine: tail0 hangs off the hips, each tail bone off the one before.
      expect(sk.bones.find((b) => b.name === 'tail0')?.parent).toBe('hips');
      expect(sk.bones.find((b) => b.name === 'spine0')?.parent).toBe('hips');
    }
    const haru = buildRatSkeleton(RAT_VARIANTS.haru);
    expect(haru.spine.length).toBe(6);
    expect(haru.tail.length).toBe(12);
  });

  it('the hind foot is long: heel to toe tip at least 1.6x the front paw', () => {
    const sk = buildRatSkeleton(RAT_VARIANTS.haru);
    const len = (n: string): number => {
      const b = sk.bones.find((q) => q.name === n);
      return b ? Math.hypot(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]) : 0;
    };
    expect(len('footL') + len('toesL')).toBeGreaterThan(1.6 * len('pawL'));
  });

  it('tail: one body length visible (0.9 to 1.1 BL from the rump edge) and a tip 20% of the base radius or less, for every variant', () => {
    expect(tailRadius(1) / tailRadius(0)).toBeLessThanOrEqual(0.2);
    // Monotone taper, no swellings (beads) anywhere along it.
    for (let u = 0; u < 1; u += 0.01) expect(tailRadius(u + 0.01)).toBeLessThanOrEqual(tailRadius(u) + 1e-12);
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const a = m.anatomy();
      expect(a.tail.lengthBL).toBeGreaterThanOrEqual(0.9);
      expect(a.tail.lengthBL).toBeLessThanOrEqual(1.1);
      expect(a.tail.tipRatio).toBeLessThanOrEqual(0.2);
      expect(a.tail.verletPoints).toBeGreaterThanOrEqual(12);
      expect(a.tail.length).toBeCloseTo(RAT_BODY_LENGTH * TAIL_BL * m.params.scale * m.params.tailLength, 3);
      // lengthBL is the visible tail, from the rump edge to the tip (P2-052): shorter than the whole tube.
      expect(a.tail.visible).toBeLessThan(a.tail.length);
      // The mesh agrees: the tail tube vertices reach one tail length behind the base and the tip is thin.
      const g = m.mesh.geometry;
      const tail = g.getAttribute('ratTail');
      const pos = g.getAttribute('position');
      let maxS = 0;
      let tipR = 0;
      const base = m.skeletonDef.tailBase;
      for (let i = 0; i < tail.count; i++) {
        const s = tail.getX(i);
        if (s < 0) continue;
        maxS = Math.max(maxS, s);
        if (s > m.skeletonDef.tailLength * 0.97) tipR = Math.max(tipR, Math.hypot(pos.getX(i) - base[0], pos.getY(i) - base[1]));
      }
      expect(maxS).toBeCloseTo(m.skeletonDef.tailLength, 4);
      expect(tipR).toBeLessThanOrEqual(0.2 * tailRadius(0));
      m.dispose();
    }
  }, 60_000);
});

describe('rat skinning (P2-051)', () => {
  it('chain shares sum to 1, stay in 0..1 and hand over smoothly', () => {
    const joints = [
      { c: 0.01, w: 0.01 },
      { c: 0.02, w: 0.01 },
      { c: 0.04, w: 0.02 },
    ];
    let prev: number[] | null = null;
    for (let s = -0.02; s <= 0.08; s += 0.0005) {
      const w = chainShares(s, joints);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
      for (const x of w) expect(x).toBeGreaterThanOrEqual(0);
      if (prev) for (let i = 0; i < w.length; i++) expect(Math.abs((w[i] as number) - (prev[i] as number))).toBeLessThan(0.06);
      prev = w;
    }
  });

  it('polylineParam measures along the line and keeps going past its ends', () => {
    const line: Array<[number, number, number]> = [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
    ];
    const cum = polylineLengths(line);
    expect(polylineParam(line, cum, 0.2, 0, 0.5)).toBeCloseTo(0.5, 9);
    expect(polylineParam(line, cum, 0, 0.5, 1.1)).toBeCloseTo(1.5, 9);
    expect(polylineParam(line, cum, 0, 0, -0.3)).toBeCloseTo(-0.3, 9);
    expect(polylineParam(line, cum, 0, 1.4, 1)).toBeCloseTo(2.4, 9);
  });

  it('limitInfluences keeps the four strongest and smoothSkin keeps every vertex normalized', () => {
    const si = new Uint16Array(4);
    const sw = new Float32Array(4);
    limitInfluences([1, 2, 3, 4, 5, 6], [0.1, 0.5, 0.05, 0.2, 0.3, 0.02], si, sw, 0);
    expect([...si]).toEqual([2, 5, 4, 1]);
    expect(sw[0]! + sw[1]! + sw[2]! + sw[3]!).toBeCloseTo(1, 6);
    // A strip of two triangles with a hard step: smoothing softens it and keeps sums at 1.
    const index = [0, 1, 2, 1, 3, 2];
    const ki = new Uint16Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
    const kw = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
    smoothSkin(index, ki, kw, 2, 0.5);
    for (let v = 0; v < 4; v++) expect(kw[v * 4]! + kw[v * 4 + 1]! + kw[v * 4 + 2]! + kw[v * 4 + 3]!).toBeCloseTo(1, 6);
    expect(kw[0]).toBeLessThan(1);
  });

  it('every vertex of every variant has 4 influences or fewer and weights summing to 1 (1e-4)', () => {
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const g = m.mesh.geometry;
      const si = g.getAttribute('skinIndex');
      const sw = g.getAttribute('skinWeight');
      expect(si.itemSize).toBe(4);
      expect(sw.itemSize).toBe(4);
      const nb = m.mesh.skeleton.bones.length;
      for (let i = 0; i < sw.count; i++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          expect(w).toBeGreaterThanOrEqual(0);
          if (w > 0) expect(si.getComponent(i, k)).toBeLessThan(nb);
          sum += w;
        }
        expect(Math.abs(sum - 1)).toBeLessThanOrEqual(1e-4);
      }
      expect(m.anatomy().maxInfluences).toBeLessThanOrEqual(4);
      m.dispose();
    }
  }, 60_000);

  it('bending any spine bone 30 degrees (flex, extend, either side) stretches no triangle edge past 2x its rest length', () => {
    for (const id of RAT_VARIANT_IDS) {
      const m = new RatModel(id);
      const mesh = m.mesh;
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      const index = g.getIndex();
      expect(index).not.toBeNull();
      const n = pos.count;
      const skinned = (): Float32Array => {
        m.object.updateMatrixWorld(true);
        const out = new Float32Array(n * 3);
        const v = new THREE.Vector3();
        for (let i = 0; i < n; i++) {
          v.fromBufferAttribute(pos, i);
          mesh.applyBoneTransform(i, v);
          out[i * 3] = v.x;
          out[i * 3 + 1] = v.y;
          out[i * 3 + 2] = v.z;
        }
        return out;
      };
      const rest = skinned();
      // Unique edges, with their rest length.
      const edges: number[] = [];
      const seen = new Set<number>();
      const idx = index as THREE.BufferAttribute;
      for (let t = 0; t < idx.count; t += 3) {
        for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
          const p = idx.getX(t + a);
          const q = idx.getX(t + b);
          const key = Math.min(p, q) * n + Math.max(p, q);
          if (seen.has(key)) continue;
          seen.add(key);
          edges.push(p, q);
        }
      }
      const len = (P: Float32Array, a: number, b: number): number => Math.hypot(P[a * 3]! - P[b * 3]!, P[a * 3 + 1]! - P[b * 3 + 1]!, P[a * 3 + 2]! - P[b * 3 + 2]!);
      let worst = 0;
      let worstAt = '';
      const deg30 = Math.PI / 6;
      for (const name of m.skeletonDef.spine) {
        for (const [ax, ang] of [['x', deg30], ['x', -deg30], ['y', deg30]] as const) {
          const bone = m.bone(name);
          bone.quaternion.setFromAxisAngle(new THREE.Vector3(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, 0), ang);
          const bent = skinned();
          bone.quaternion.identity();
          for (let e = 0; e < edges.length; e += 2) {
            const a = edges[e]!;
            const b = edges[e + 1]!;
            const r0 = len(rest, a, b);
            if (r0 < 1e-6) continue;
            const ratio = len(bent, a, b) / r0;
            if (ratio > worst) {
              worst = ratio;
              worstAt = `${id} ${name} ${ax} ${ang.toFixed(2)}`;
            }
          }
        }
      }
      expect(worst, worstAt).toBeLessThan(2);
      m.dispose();
    }
  }, 120_000);

  it('the pose adapter keeps the old joints: chest pitch bends the front spine, the head turns on neck and skull', () => {
    const m = new RatModel('haru');
    const pose = neutralPose();
    solveGait('idle', 0, 0, pose);
    pose.chestPitch = 0.4;
    pose.headPitch = 0.3;
    m.applyPose(pose);
    const pitchOf = (n: string): number => new THREE.Euler().setFromQuaternion(m.bone(n).quaternion, 'YXZ').x;
    const spineSum = m.skeletonDef.spine.reduce((a, n) => a + pitchOf(n), 0);
    expect(spineSum).toBeCloseTo(0.4, 5);
    const headSum = [...m.skeletonDef.neck, 'skull'].reduce((a, n) => a + pitchOf(n), 0);
    expect(headSum).toBeCloseTo(0.3, 5);
    m.dispose();
  });
});
