import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS, type CosmeticId } from './cosmetics';
import { EYE_PATCH, HARU_EYE, HARU_SOCKET_AT3 } from './cosmeticsCh3';
import { solveGait } from './gait';
import { RatModel, type SocketName } from './ratModel';
import { ratBodyField } from './ratShape';

/**
 * P4-016: the Chapter 3 cosmetics (eye patch, leather vest, mini haori) on Haru at rest (every bone at its bind pose),
 * each piece's vertices put in the fur field's frame through the real socket matrices. None may lie deeper than 0.2 mm
 * inside the body field (the task allows 2 mm; cloth lies over the fur), nothing comes within 1 mm of an ear (ears at
 * rest, pricked and laid back) or of a leg. The patch covers the whole patched eye (`EYE_PATCH.side`), stays clear of
 * that brow tuft as the face rig moves it, and leaves the other eye open. The vest and the haori are skinned cloth.
 */
const NEW: Array<{ id: CosmeticId; slot: SocketName }> = [
  { id: 'eyePatch', slot: 'eyes' },
  { id: 'leatherVest', slot: 'body' },
  { id: 'haoriMini', slot: 'body' },
];
const DEEPEST = 0.0002;

describe('Chapter 3 cosmetics (P4-016)', () => {
  const m = new RatModel('haru');
  const body = ratBodyField(m.params, m.skeletonDef).body;
  const geo = m.mesh.geometry;
  const bindPos = m.mesh.skeleton.bones.map((b) => b.position.clone());
  const rest = (): void => {
    m.mesh.skeleton.bones.forEach((b, i) => {
      b.quaternion.identity();
      b.position.copy(bindPos[i]!);
    });
    m.object.updateMatrixWorld(true);
  };

  /** Cosmetic vertices in the fur field's frame (the mesh's local frame). */
  const piecePoints = (id: CosmeticId, slot: SocketName): THREE.Vector3[] => {
    const c = COSMETIC_MAKERS[id]();
    m.setCosmetic(slot, c);
    m.object.updateMatrixWorld(true);
    const toMesh = m.mesh.matrixWorld.clone().invert();
    const out: THREE.Vector3[] = [];
    c.object.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const pos = mesh.geometry.getAttribute('position');
      const k = toMesh.clone().multiply(mesh.matrixWorld);
      // A skinned piece (P4-016) is read as drawn: skinned by the current pose.
      for (let i = 0; i < pos.count; i++) out.push(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(k));
    });
    m.setCosmetic(slot, null);
    return out;
  };

  /** Posed vertices skinned (weight over `minW`) to any of the bones named, standing out of the body field. */
  const partPoints = (bones: string[], minW = 0.3, out0 = 0.0003): THREE.Vector3[] => {
    const si = geo.getAttribute('skinIndex');
    const sw = geo.getAttribute('skinWeight');
    const all = m.mesh.skeleton.bones;
    const want = new Set(bones.map((n) => all.indexOf(m.bone(n as Parameters<RatModel['bone']>[0]))));
    const out: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    const p0 = geo.getAttribute('position');
    for (let i = 0; i < p0.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (want.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
      if (w < minW) continue;
      v.fromBufferAttribute(p0, i);
      if (body(v.x, v.y, v.z) < out0) continue;
      m.mesh.getVertexPosition(i, v);
      out.push(v.clone());
    }
    return out;
  };

  const nearest = (a: THREE.Vector3[], b: THREE.Vector3[]): number => {
    let best = Infinity;
    for (const p of a) for (const q of b) best = Math.min(best, p.distanceToSquared(q));
    return Math.sqrt(best);
  };

  it("the eye and body socket points and the eye frame the pieces are cut for are Haru's", () => {
    rest();
    const toMesh = m.mesh.matrixWorld.clone().invert();
    for (const [slot, at] of Object.entries(HARU_SOCKET_AT3) as Array<[SocketName, readonly number[]]>) {
      const w = m.sockets[slot].getWorldPosition(new THREE.Vector3()).applyMatrix4(toMesh);
      expect(w.distanceTo(new THREE.Vector3(at[0], at[1], at[2])), slot).toBeLessThan(5e-5);
    }
    const lm = m.landmarks;
    expect(new THREE.Vector3(...lm.eye).distanceTo(new THREE.Vector3(...HARU_EYE.c))).toBeLessThan(2e-5);
    expect(Math.abs(lm.eyeR - HARU_EYE.r)).toBeLessThan(1e-6);
    for (const k of ['f', 'u', 'a'] as const) expect(new THREE.Vector3(...lm.eyeFrame[k]).distanceTo(new THREE.Vector3(...HARU_EYE[k])), k).toBeLessThan(1e-4);
  });

  it('each is one mesh with vertex colours, under 16k vertices', () => {
    for (const { id } of NEW) {
      const c = COSMETIC_MAKERS[id]();
      const meshes: THREE.Mesh[] = [];
      c.object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      });
      expect(meshes.length, id).toBe(1);
      const g = meshes[0]!.geometry;
      expect(g.getAttribute('color'), id).toBeTruthy();
      expect(g.getAttribute('position').count, id).toBeLessThan(16000);
      c.dispose();
    }
  });

  it('no vertex sinks into the fur (0.2 mm at most; the task allows 2 mm)', () => {
    rest();
    const rows: string[] = [];
    const problems: string[] = [];
    for (const { id, slot } of NEW) {
      let worst = Infinity;
      for (const p of piecePoints(id, slot)) worst = Math.min(worst, body(p.x, p.y, p.z));
      rows.push(`${id}: nearest ${(worst * 1000).toFixed(2)} mm`);
      if (worst < -DEEPEST) problems.push(`${id} sinks ${(-worst * 1000).toFixed(2)} mm into the fur`);
    }
    expect(problems, rows.join('\n')).toEqual([]);
  });

  it('nothing comes within 1 mm of an ear, at rest or with the ears pricked or laid back', () => {
    const rows: string[] = [];
    const problems: string[] = [];
    for (const tilt of [0, 0.35, -0.35]) {
      rest();
      m.bone('earL').rotation.set(-tilt, 0, 0);
      m.bone('earR').rotation.set(-tilt, 0, 0);
      m.object.updateMatrixWorld(true);
      const ear = partPoints(['earL', 'earR']);
      expect(ear.length).toBeGreaterThan(500);
      for (const { id, slot } of NEW) {
        const near = nearest(piecePoints(id, slot), ear);
        rows.push(`${id} ears ${tilt}: ${(near * 1000).toFixed(2)} mm`);
        if (near < 0.001) problems.push(`${id}: ${(near * 1000).toFixed(2)} mm from an ear (ears turned ${tilt} rad)`);
      }
    }
    rest();
    expect(problems, rows.join('\n')).toEqual([]);
  });

  it('the vest and the haori stay 1 mm clear of the legs at rest', () => {
    rest();
    const legs = partPoints(['upperArmL', 'upperArmR', 'forearmL', 'forearmR', 'pawL', 'pawR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'], 0.5, 0.0005);
    expect(legs.length).toBeGreaterThan(500);
    const rows: string[] = [];
    for (const id of ['leatherVest', 'haoriMini'] as const) {
      const near = nearest(piecePoints(id, 'body'), legs);
      rows.push(`${id}: ${(near * 1000).toFixed(2)} mm`);
      expect(near, rows.join('\n')).toBeGreaterThan(0.001);
    }
  });

  it('the vest, the haori and the eye patch are skinned: in idle, walk, run and sneak poses they keep their height over the fur', () => {
    const fur: number[] = [];
    const eye = geo.getAttribute('ratEye');
    const tail = geo.getAttribute('ratTail');
    const p0 = geo.getAttribute('position');
    for (let i = 0; i < p0.count; i++) if (eye.getW(i) === 0 && tail.getX(i) < 0) fur.push(i);
    const rows: string[] = [];
    for (const [id, slot] of [['leatherVest', 'body'], ['haoriMini', 'body'], ['eyePatch', 'eyes']] as const) {
      rest();
      const c = COSMETIC_MAKERS[id]();
      m.setCosmetic(slot, c);
      let sk: THREE.SkinnedMesh | null = null;
      c.object.traverse((o) => {
        if ((o as THREE.SkinnedMesh).isSkinnedMesh) sk = o as THREE.SkinnedMesh;
      });
      expect(sk, `${id} is a SkinnedMesh`).not.toBeNull();
      const cloth = sk! as THREE.SkinnedMesh;
      expect(cloth.skeleton).toBe(m.mesh.skeleton);
      // Rest pairs: every 5th cloth vertex lying on the fur (within 2.5 mm) with its nearest fur vertex.
      const cp = cloth.geometry.getAttribute('position');
      const pairs: Array<[number, number, number]> = [];
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      for (let i = 0; i < cp.count; i += 5) {
        a.fromBufferAttribute(cp, i);
        let best = Infinity;
        let bj = -1;
        for (const j of fur) {
          const d = a.distanceToSquared(b.fromBufferAttribute(p0, j));
          if (d < best) {
            best = d;
            bj = j;
          }
        }
        if (Math.sqrt(best) < 0.0025) pairs.push([i, bj, Math.sqrt(best)]);
      }
      expect(pairs.length).toBeGreaterThan(id === 'eyePatch' ? 100 : 500);
      let worst = 0;
      for (const [state, phase] of [['idle', 0], ['walk', 0], ['walk', Math.PI / 2], ['walk', Math.PI], ['run', 0], ['run', Math.PI], ['sneak', Math.PI / 2]] as const) {
        rest();
        m.applyPose(solveGait(state, phase, 0));
        m.object.updateMatrixWorld(true);
        for (const [i, j, d0] of pairs) {
          cloth.getVertexPosition(i, a);
          m.mesh.getVertexPosition(j, b);
          worst = Math.max(worst, Math.abs(a.distanceTo(b) - d0));
        }
      }
      rows.push(`${id}: ${pairs.length} pairs, worst height change ${(worst * 1000).toFixed(2)} mm`);
      m.setCosmetic(slot, null);
      expect(worst, rows.join('\n')).toBeLessThan(0.0015);
    }
    rest();
    console.log(rows.join('\n'));
  });

  /** The right eye ball's vertices that stand out of the fur, and the eye's outward axis. */
  const eyeVerts = (side: 1 | -1): THREE.Vector3[] => {
    const tag = geo.getAttribute('ratEye');
    const out: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < tag.count; i++) {
      if (tag.getW(i) !== side) continue;
      m.mesh.getVertexPosition(i, v);
      if (body(v.x, v.y, v.z) > 0) out.push(v.clone());
    }
    return out;
  };

  it('the patch covers the whole patched eye and leaves the other eye open', () => {
    rest();
    const pts = piecePoints('eyePatch', 'eyes');
    const S = EYE_PATCH.side;
    const a = new THREE.Vector3(S * HARU_EYE.a[0], HARU_EYE.a[1], HARU_EYE.a[2]);
    const patched = eyeVerts(S);
    expect(patched.length).toBeGreaterThan(100);
    let worst = Infinity;
    let bare = 0;
    for (const e of patched) {
      let covered = false;
      for (const p of pts) {
        const d = p.clone().sub(e);
        const along = d.dot(a);
        const lat = d.addScaledVector(a, -along).length();
        if (lat > 0.0009) continue;
        covered = true;
        worst = Math.min(worst, along);
      }
      if (!covered) bare++;
    }
    expect(bare, 'patched eye vertices with no patch over them').toBe(0);
    expect(worst, `nearest patch over the eye ${(worst * 1000).toFixed(2)} mm`).toBeGreaterThan(0.0003);
    const open = eyeVerts(S === 1 ? -1 : 1);
    expect(open.length).toBeGreaterThan(100);
    const near = nearest(pts, open);
    expect(near, `open eye ${(near * 1000).toFixed(2)} mm from the patch or strap`).toBeGreaterThan(0.0015);
  });

  it("the patched eye's brow tuft never pokes through the patch or the strap, raised or lowered as far as the face rig moves it", () => {
    rest();
    const pts = piecePoints('eyePatch', 'eyes');
    const face = geo.getAttribute('ratFace');
    const lm = m.landmarks;
    const S = EYE_PATCH.side;
    const t = new THREE.Vector3(S * lm.brow.t[0], lm.brow.t[1], lm.brow.t[2]);
    const n = new THREE.Vector3(S * lm.brow.n[0], lm.brow.n[1], lm.brow.n[2]);
    const v = new THREE.Vector3();
    let checked = 0;
    const problems: string[] = [];
    for (let i = 0; i < face.count; i++) {
      if (face.getX(i) !== (S === 1 ? 1 : 2)) continue;
      for (const s of [-0.0027, 0, 0.0027]) {
        m.mesh.getVertexPosition(i, v);
        v.addScaledVector(t, s);
        checked++;
        for (const p of pts) {
          const d = p.clone().sub(v);
          const along = d.dot(n);
          const lat = d.addScaledVector(n, -along).length();
          if (lat < 0.0006 && along > -0.0005 && along < 0.0002) {
            problems.push(`brow vertex ${i} shifted ${s * 1000} mm: ${(along * 1000).toFixed(2)} mm under the cloth at ${p.toArray().map((x) => (x * 1000).toFixed(1))}`);
            break;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
    expect(problems.slice(0, 5), `${problems.length} brow vertices under the cloth`).toEqual([]);
  });
});
