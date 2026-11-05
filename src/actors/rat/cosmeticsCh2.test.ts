import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS, type CosmeticId } from './cosmetics';
import { HARU_SOCKET_AT } from './cosmeticsCh2';
import { RatModel, type SocketName } from './ratModel';
import { ratBodyField } from './ratShape';

/**
 * P3-019: the Chapter 2 cosmetics clear Haru's fur and ears. On Haru at rest (every bone at its bind pose), each piece's
 * vertices are put in the fur field's frame through the real socket matrices: none may lie deeper than 2 mm inside the
 * body field (the cigarette's filter is the only part meant to tuck in, between the lips), cloth and hats lie on or over
 * the fur, and no vertex comes within 1 mm of an ear (the ears at rest, pricked forward and laid back as the face rig
 * moves them). One mesh each (one draw call).
 */
const NEW: Array<{ id: CosmeticId; slot: SocketName; deepest: number }> = [
  // deepest: how far (m) any vertex may sink into the field. 2 mm is the task's limit; cloth and hats must stay outside.
  { id: 'cigarette', slot: 'mouth', deepest: 0.002 },
  { id: 'scarfKnit', slot: 'neck', deepest: 0.0002 },
  { id: 'bandanaRed', slot: 'head', deepest: 0.0002 },
  { id: 'hachimaki', slot: 'head', deepest: 0.0002 },
  { id: 'fedora', slot: 'head', deepest: 0.0002 },
  // P6-006: the hidden cheese prize (the other three chapters only change its rind colour).
  { id: 'rindHat', slot: 'head', deepest: 0.0002 },
];

describe('Chapter 2 cosmetics (P3-019)', () => {
  const m = new RatModel('haru');
  const body = ratBodyField(m.params, m.skeletonDef).body;

  const rest = (): void => {
    for (const b of m.mesh.skeleton.bones) b.quaternion.identity();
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
      for (let i = 0; i < pos.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(k));
    });
    m.setCosmetic(slot, null);
    return out;
  };

  /** The standing part of both ears (vertices skinned to an ear bone, outside the head), posed, in the mesh frame. */
  const earPoints = (): THREE.Vector3[] => {
    const si = m.mesh.geometry.getAttribute('skinIndex');
    const sw = m.mesh.geometry.getAttribute('skinWeight');
    const bones = m.mesh.skeleton.bones;
    const ears = new Set([bones.indexOf(m.bone('earL')), bones.indexOf(m.bone('earR'))]);
    const out: THREE.Vector3[] = [];
    const rest0 = m.mesh.geometry.getAttribute('position');
    const v = new THREE.Vector3();
    for (let i = 0; i < rest0.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (ears.has(si.getComponent(i, k))) w += sw.getComponent(i, k);
      if (w < 0.3) continue;
      v.fromBufferAttribute(rest0, i);
      if (body(v.x, v.y, v.z) < 0.0003) continue;
      m.mesh.getVertexPosition(i, v);
      out.push(v.clone());
    }
    return out;
  };

  it('the socket points the pieces are cut for are Haru\'s', () => {
    rest();
    m.object.updateMatrixWorld(true);
    const toMesh = m.mesh.matrixWorld.clone().invert();
    for (const [slot, at] of Object.entries(HARU_SOCKET_AT) as Array<[SocketName, readonly number[]]>) {
      const w = m.sockets[slot].getWorldPosition(new THREE.Vector3()).applyMatrix4(toMesh);
      expect(w.distanceTo(new THREE.Vector3(at[0], at[1], at[2])), slot).toBeLessThan(5e-5);
    }
  });

  it('each is one mesh with vertex colours, under 8k vertices', () => {
    for (const { id } of NEW) {
      const c = COSMETIC_MAKERS[id]();
      const meshes: THREE.Mesh[] = [];
      c.object.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
      });
      expect(meshes.length, id).toBe(1);
      const g = meshes[0]!.geometry;
      expect(g.getAttribute('color'), id).toBeTruthy();
      expect(g.getAttribute('position').count, id).toBeLessThan(8000);
      c.dispose();
    }
  });

  it('no vertex sinks into the fur deeper than allowed (2 mm at most)', () => {
    rest();
    const rows: string[] = [];
    const problems: string[] = [];
    for (const { id, slot, deepest } of NEW) {
      let worst = Infinity;
      for (const p of piecePoints(id, slot)) worst = Math.min(worst, body(p.x, p.y, p.z));
      rows.push(`${id}: nearest ${(worst * 1000).toFixed(2)} mm`);
      if (worst < -deepest) problems.push(`${id} sinks ${(-worst * 1000).toFixed(2)} mm into the fur (allowed ${(deepest * 1000).toFixed(1)})`);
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
      const ear = earPoints();
      expect(ear.length).toBeGreaterThan(500);
      for (const { id, slot } of NEW) {
        const pts = piecePoints(id, slot);
        let near = Infinity;
        for (const p of pts) for (const e of ear) near = Math.min(near, p.distanceToSquared(e));
        near = Math.sqrt(near);
        rows.push(`${id} ears ${tilt}: ${(near * 1000).toFixed(2)} mm`);
        if (near < 0.001) problems.push(`${id}: ${(near * 1000).toFixed(2)} mm from an ear (ears turned ${tilt} rad)`);
      }
    }
    rest();
    expect(problems, rows.join('\n')).toEqual([]);
  });
});
