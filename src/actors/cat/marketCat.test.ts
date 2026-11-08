import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CatNav } from '../../world/nav/catNav';
import { shiroLabNav, shiroLabSolids } from '../../world/regions/shiro_lab';
import { CatWalker } from './catWalker';
import { boxOccluder } from './catReach';
import { crouchTailLift } from './catGait';
import { catLook } from './catLook';
import { CAT_SURF, CAT_TRIANGLE_BUDGET_STAND, catShape } from './catShape';
import { EAT_POSE } from './marketCat';

const nav = new CatNav(shiroLabNav(), boxOccluder(shiroLabSolids()));

/** Lowest skinned vertex height (m) of the posed walker, split into the front (z > 0.1 of its feet), the tail and the strap. */
function lows(w: CatWalker, z0: number): { front: number; tail: number; strap: number } {
  w.sync(1);
  const mesh = w.model.mesh;
  w.object.updateMatrixWorld(true);
  mesh.skeleton.update();
  const P = mesh.geometry.getAttribute('position');
  const surf = w.model.shape.surf;
  const v = new THREE.Vector3();
  const out = { front: Infinity, tail: Infinity, strap: Infinity };
  for (let i = 0; i < P.count; i++) {
    mesh.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    const z = v.z - z0;
    if (z > 0.1) out.front = Math.min(out.front, v.y);
    if (z < -0.3) out.tail = Math.min(out.tail, v.y);
    if ((surf[i] as number) > 0.5) out.strap = Math.min(out.strap, v.y);
  }
  return out;
}

describe('P5-022 the hired market cat: look and the eating crouch', () => {
  it('wears the indigo apron strap (cloth parts, no bell) within the stand budget', () => {
    expect(catLook('market').collar).toBe('apron_strap');
    const s = catShape('market');
    expect(s.bell).toBeNull();
    expect(s.surf.some((v) => v === CAT_SURF.leather)).toBe(true);
    expect(s.surf.some((v) => v === CAT_SURF.brass)).toBe(false);
    expect(s.triangles).toBeLessThanOrEqual(CAT_TRIANGLE_BUDGET_STAND);
  });

  it('only a tail carried down is raised in the crouch (Shiro and the kitten keep theirs)', () => {
    expect(crouchTailLift(catLook('shiro').rig)).toBe(0);
    expect(crouchTailLift(catLook('kit_shiro').rig)).toBe(0);
    expect(crouchTailLift(catLook('market').rig)).toBeGreaterThan(0.15); // P6-077 round 3: its tail is carried nearer the spine line (-0.28 rad, was -0.6), so the crouch lifts it less
  });

  it('eating: head down over the scrap, chin, paws and tail on the floor, never under it; the strap clear of it', () => {
    const at: [number, number, number] = [0, 0, -2.5];
    const w = new CatWalker({ id: 'm', look: 'market', at, yaw: 0 }, () => nav, null);
    for (const pitch of [EAT_POSE.pitch - EAT_POSE.chew, EAT_POSE.pitch, EAT_POSE.pitch + EAT_POSE.chew]) {
      w.look = { yaw: 0.3, pitch, neck: EAT_POSE.neck };
      w.stageCrouch(at, 0, 0, 0.8);
      const l = lows(w, at[2]);
      expect(l.front, `front at pitch ${pitch}`).toBeGreaterThan(-0.005);
      expect(l.tail, `tail at pitch ${pitch}`).toBeGreaterThan(-0.003);
      expect(l.strap, `strap at pitch ${pitch}`).toBeGreaterThan(0.02);
      // The head is low: under 11.5 cm (P6-065: his head is bigger; the guard's head is near 30 cm).
      expect(w.model.bonePos("head").y, `head at ${pitch}`).toBeLessThan(0.115);
    }
    w.dispose();
  });
});
