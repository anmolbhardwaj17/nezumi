import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CatModel } from './catModel';
import { CAT_LOOKS } from './catLook';
import { catShape } from './catShape';
import { CAT_BONE_NAMES, CAT_BONES, CAT_TAIL_BONES, type CatV3, CAT_CHAIN, CAT_CHAIN_SHARE, CAT_NECK, CAT_SPINE, KITTEN_RIG, LOAF_RIG, MARKET_RIG, rigBone, SHIRO_RIG, STAND_BODY, standDrop, standRig } from './catRig';

/**
 * P6-063 (GAME.md "Cat anatomy", Bones): the shared cat rig grew to four spine bones and two neck bones on the loaf rig and
 * the standing rig alike, as a pure refactor (the P2-023 joints stay where they were). The skin holds a 30 degree bend
 * of any spine or neck bone with no triangle edge past twice its rest length, on every look.
 */
describe('the cat spine and neck chain (P6-063)', () => {
  const rigs = { loaf: LOAF_RIG, shiro: standRig(SHIRO_RIG), kit_shiro: standRig(KITTEN_RIG), market: standRig(MARKET_RIG) };

  it('both rigs have 4 spine bones and 2 neck bones, the same names in the same order, hips to skull in one chain', () => {
    expect(CAT_SPINE.length).toBeGreaterThanOrEqual(4);
    expect(CAT_NECK.length).toBe(2);
    for (const [id, rig] of Object.entries(rigs)) {
      expect(rig.bones.map((b) => b.name), id).toEqual([...CAT_BONE_NAMES]);
      // Each chain bone hangs from the one before it; the fore legs from the withers.
      for (let i = 1; i < CAT_CHAIN.length; i++) expect(rigBone(rig, CAT_CHAIN[i] as string).parent, `${id} ${CAT_CHAIN[i]}`).toBe(CAT_CHAIN[i - 1]);
      expect(rigBone(rig, 'shoulderL').parent).toBe('spine4');
      expect(rigBone(rig, 'shoulderR').parent).toBe('spine4');
      // The chain runs forward from the hips to the skull.
      for (let i = 1; i < CAT_CHAIN.length; i++) expect(rigBone(rig, CAT_CHAIN[i] as string).head[2], `${id} ${CAT_CHAIN[i]} ahead`).toBeGreaterThan(rigBone(rig, CAT_CHAIN[i - 1] as string).head[2]);
    }
    expect(CAT_BONES.map((b) => b.name)).toEqual([...CAT_BONE_NAMES]);
  });

  it('the P2-023 loaf joints stay put; the standing chain is STAND_BODY (P6-064); the shares sum to 1', () => {
    expect(rigBone(LOAF_RIG, 'spine1').head).toEqual([0, 0.108, -0.03]);
    expect(rigBone(LOAF_RIG, 'spine3').head).toEqual([0, 0.11, 0.055]);
    expect(rigBone(LOAF_RIG, 'neck1').head).toEqual([0, 0.13, 0.115]);
    expect(rigBone(LOAF_RIG, 'head').head).toEqual([0, 0.165, 0.17]);
    // P6-064: the standing rig's chain is `STAND_BODY` (the raised neck), carried down by the legs.
    const s = rigs.shiro;
    const dy = standDrop(SHIRO_RIG);
    expect(rigBone(s, 'spine1').head[1]).toBeCloseTo(STAND_BODY.loin[0] + dy, 9);
    expect(rigBone(s, 'spine3').head[2]).toBeCloseTo(STAND_BODY.chest[1] * SHIRO_RIG.body, 9);
    expect(rigBone(s, 'neck1').head[1]).toBeCloseTo(STAND_BODY.neck[0] + dy, 9);
    expect(rigBone(s, 'head').head[1]).toBeCloseTo(STAND_BODY.skull[0] + (SHIRO_RIG.neck?.skull[0] ?? 0) + dy, 9);
    for (const part of Object.values(CAT_CHAIN_SHARE)) expect(part.reduce((t, [, k]) => t + k, 0)).toBeCloseTo(1, 9);
  });

  it('a 30 degree bend of each spine and neck bone stretches no triangle edge past 2x its rest length on every look', () => {
    for (const look of ['shiro', 'kit_shiro', 'market', 'tabby'] as const) {
      const m = new CatModel({ look, shadow: false });
      const mesh = m.mesh;
      const pos = mesh.geometry.getAttribute('position');
      const n = pos.count;
      const skinned = (): Float32Array => {
        m.object.updateMatrixWorld(true);
        mesh.skeleton.update();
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
      const I = m.shape.indices;
      const edges: number[] = [];
      const seen = new Set<number>();
      for (let t = 0; t + 2 < I.length; t += 3) {
        for (const [a, b] of [
          [0, 1],
          [1, 2],
          [2, 0],
        ] as const) {
          const p = I[t + a] as number;
          const q = I[t + b] as number;
          const key = Math.min(p, q) * n + Math.max(p, q);
          if (seen.has(key)) continue;
          seen.add(key);
          edges.push(p, q);
        }
      }
      const len = (P: Float32Array, a: number, b: number): number => Math.hypot(P[a * 3]! - P[b * 3]!, P[a * 3 + 1]! - P[b * 3 + 1]!, P[a * 3 + 2]! - P[b * 3 + 2]!);
      let worst = 0;
      let worstAt = '';
      for (const name of [...CAT_SPINE, ...CAT_NECK]) {
        const bone = m.bone(name);
        for (const [ax, ang] of [
          ['x', Math.PI / 6],
          ['x', -Math.PI / 6],
          ['y', Math.PI / 6],
          ['y', -Math.PI / 6],
        ] as const) {
          bone.quaternion.setFromAxisAngle(new THREE.Vector3(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, 0), ang);
          const bent = skinned();
          bone.quaternion.identity();
          for (let e = 0; e < edges.length; e += 2) {
            const r0 = len(rest, edges[e]!, edges[e + 1]!);
            if (r0 < 1e-6) continue;
            const ratio = len(bent, edges[e]!, edges[e + 1]!) / r0;
            if (ratio > worst) {
              worst = ratio;
              worstAt = `${look} ${name} ${ax} ${ang.toFixed(2)}`;
            }
          }
        }
      }
      expect(worst, worstAt).toBeLessThan(2);
      m.dispose();
    }
  }, 120000);

  it('P6-073: Shiro and the kitten have a real bobtail: kinked joints from the croup, skinned to the tail bones', () => {
    for (const look of ['shiro', 'kit_shiro'] as const) {
      const L = CAT_LOOKS[look];
      const J = L.rig.tail.joints;
      expect(J?.length).toBe(CAT_TAIL_BONES + 1);
      const joints = J as NonNullable<typeof J>;
      // The tail's joints are the bones' joints.
      for (let i = 0; i < CAT_TAIL_BONES; i++) expect(rigBone(L.rig, `tail${i}`).head).toEqual(joints[i]);
      // Not a straight line: at least two bends of 15 degrees or more along it.
      let kinks = 0;
      for (let i = 1; i < CAT_TAIL_BONES; i++) {
        const a = joints[i - 1] as CatV3;
        const b = joints[i] as CatV3;
        const c = joints[i + 1] as CatV3;
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]];
        const cos = (u[0]! * v[0]! + u[1]! * v[1]! + u[2]! * v[2]!) / (Math.hypot(u[0]!, u[1]!, u[2]!) * Math.hypot(v[0]!, v[1]!, v[2]!));
        if (Math.acos(Math.min(1, cos)) > (15 * Math.PI) / 180) kinks++;
      }
      expect(kinks).toBeGreaterThanOrEqual(2);
      // Skinned: every tail bone carries real weight, and the last bones move the tip of the mesh.
      const s = catShape(look);
      const weight = new Array<number>(CAT_TAIL_BONES).fill(0);
      for (let v = 0; v < s.positions.length / 3; v++) {
        for (let k = 0; k < 4; k++) {
          const name = CAT_BONE_NAMES[s.skinIndex[v * 4 + k] as number] ?? '';
          if (name.startsWith('tail')) weight[Number(name.slice(4))]! += s.skinWeight[v * 4 + k] as number;
        }
      }
      for (const w of weight) expect(w).toBeGreaterThan(5);
    }
  });
});
