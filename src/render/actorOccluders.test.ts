import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ACTOR_OCCLUDERS, actorOnLines, pointSegmentDistance, segmentHitsBox, SkinnedOccluder } from './actorOccluders';
import { CatModel } from '../actors/cat/catModel';
import { catPose } from '../actors/cat/catPoses';
import { HumanModel, neutralPose, solveGait } from '../actors/human/index';

/** Share of the posed (skinned) vertices whose own tiny segment the bone boxes catch. */
function coverage(mesh: THREE.SkinnedMesh, fit: SkinnedOccluder, step = 7): number {
  const n = mesh.geometry.getAttribute('position').count;
  const v = new THREE.Vector3();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  let hit = 0;
  let all = 0;
  for (let i = 0; i < n; i += step) {
    mesh.getVertexPosition(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    a.copy(v).add(new THREE.Vector3(-1e-4, 0, 0));
    b.copy(v).add(new THREE.Vector3(1e-4, 0, 0));
    if (fit.hit(a, [b])) hit++;
    all++;
  }
  return hit / all;
}

describe('segmentHitsBox', () => {
  it('slab test: through, beside, short of, along a face and a point segment', () => {
    expect(segmentHitsBox(-1, 0.5, 0.5, 2, 0.5, 0.5, 0, 0, 0, 1, 1, 1)).toBe(true);
    expect(segmentHitsBox(-1, 1.5, 0.5, 2, 1.5, 0.5, 0, 0, 0, 1, 1, 1)).toBe(false);
    expect(segmentHitsBox(-1, 0.5, 0.5, -0.1, 0.5, 0.5, 0, 0, 0, 1, 1, 1)).toBe(false);
    expect(segmentHitsBox(-1, -1, 0.5, 2, 2, 0.5, 0, 0, 0, 1, 1, 1)).toBe(true);
    expect(segmentHitsBox(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0, 0, 0, 1, 1, 1)).toBe(true);
    expect(segmentHitsBox(-1, 1, 0.5, 2, 1, 0.5, 0, 0, 0, 1, 1, 1)).toBe(true);
  });

  it('point to segment distance', () => {
    expect(pointSegmentDistance({ x: 0, y: 1, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBeCloseTo(1, 9);
    expect(pointSegmentDistance({ x: 3, y: 0, z: 0 }, { x: -1, y: 0, z: 0 }, { x: 1, y: 0, z: 0 })).toBeCloseTo(2, 9);
  });
});

describe('SkinnedOccluder (P2-159)', () => {
  it('the cat: bone boxes cover the posed body (crouch and pounce) and a line past its head misses', () => {
    const cat = new CatModel({ shadow: false });
    const fit = new SkinnedOccluder(cat.mesh);
    expect(fit.boxCount).toBeGreaterThan(10);
    cat.object.position.set(1, 0, 2);
    cat.object.rotation.y = 0.7;
    for (const pose of ['crouch', 'pounce', 'caught'] as const) {
      cat.apply(catPose(pose, { t: 1.3, seed: 0, look: null, ears: null, windup: pose === 'crouch' ? 0.3 : null }));
      cat.object.updateMatrixWorld(true);
      expect(coverage(cat.mesh, fit), pose).toBeGreaterThan(0.995);
    }
    // A camera line at rat height straight through the middle of the cat, and one 0.2 m over its back.
    const mid = cat.bonePos('spine1');
    const from = new THREE.Vector3(mid.x - 0.6, mid.y, mid.z + 0.1);
    expect(fit.hit(from, [new THREE.Vector3(mid.x + 0.6, mid.y, mid.z - 0.1)])).toBe(true);
    expect(fit.hit(from.clone().setY(0.55), [new THREE.Vector3(mid.x + 0.6, 0.55, mid.z - 0.1)])).toBe(false);
    // Far off: the early out.
    expect(fit.hit(new THREE.Vector3(10, 0.1, 10), [new THREE.Vector3(11, 0.1, 10)])).toBe(false);
    cat.dispose();
  });

  it('the night cook: walking legs are covered and a line between his ankles at rat height is not his', () => {
    const m = new HumanModel('night_cook');
    const fit = new SkinnedOccluder(m.mesh);
    m.object.position.set(-2, 0, 1);
    m.object.rotation.y = 2.1;
    const p = neutralPose();
    solveGait(p, 0.3, 1.1);
    m.applyPose(p);
    m.object.updateMatrixWorld(true);
    expect(coverage(m.mesh, fit, 11)).toBeGreaterThan(0.995);
    // A rat height line through his standing shin hits; the same line 1.2 m to the side misses.
    const foot = m.socketWorld('footL');
    const across = new THREE.Vector3(Math.cos(2.1), 0, -Math.sin(2.1));
    const a = foot.clone().setY(0.15).addScaledVector(across, -0.5);
    const b = foot.clone().setY(0.15).addScaledVector(across, 0.5);
    expect(fit.hit(a, [b])).toBe(true);
    const off = new THREE.Vector3(Math.sin(2.1), 0, Math.cos(2.1)).multiplyScalar(1.2);
    expect(fit.hit(a.clone().add(off), [b.clone().add(off)])).toBe(false);
    m.dispose();
  });

  it('actorOnLines names the first actor on any line and updates matrices itself', () => {
    const cat = new CatModel({ shadow: false });
    const fit = new SkinnedOccluder(cat.mesh);
    const root = cat.object;
    // Moved after the last matrix update: the query must see the new place.
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    root.position.set(5, 0, 0);
    const y = 0.11;
    const lines = [new THREE.Vector3(5.6, y, 0)];
    expect(actorOnLines([{ id: 'cat:a', root, fit }], new THREE.Vector3(4.4, y, 0), lines)).toBe('cat:a');
    expect(actorOnLines([{ id: 'cat:a', root, fit }], new THREE.Vector3(-0.6, y, 0), [new THREE.Vector3(0.6, y, 0)])).toBe(null);
    root.visible = false;
    expect(actorOnLines([{ id: 'cat:a', root, fit }], new THREE.Vector3(4.4, y, 0), lines)).toBe(null);
    expect(ACTOR_OCCLUDERS.pad).toBeGreaterThan(0);
    cat.dispose();
  });
});
