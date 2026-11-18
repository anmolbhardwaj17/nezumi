import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { skinnedVertex } from './skinnedVertex';

/** A three bone strip of 12 vertices, each weighted to two bones, posed off its rest pose. */
function rig(): THREE.SkinnedMesh {
  const n = 12;
  const pos = new Float32Array(n * 3);
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    pos.set([Math.sin(i) * 0.1, i * 0.05, Math.cos(i * 1.3) * 0.08], i * 3);
    const b = Math.min(2, Math.floor(i / 4));
    const w = 0.35 + (i % 4) * 0.15;
    si.set([b, Math.min(2, b + 1), 0, 0], i * 4);
    sw.set([w, 1 - w, 0, 0], i * 4);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  const bones = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()];
  bones[1]!.position.y = 0.2;
  bones[2]!.position.y = 0.2;
  bones[0]!.add(bones[1]!);
  bones[1]!.add(bones[2]!);
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshBasicMaterial());
  mesh.add(bones[0]!);
  mesh.position.set(1, 2, 3);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  bones[0]!.rotation.set(0.3, 0.2, -0.1);
  bones[1]!.rotation.set(-0.4, 0.5, 0.2);
  bones[2]!.position.x = 0.05;
  mesh.updateMatrixWorld(true);
  mesh.skeleton.update();
  return mesh;
}

describe('skinnedVertex (P7-346)', () => {
  it('matches three getVertexPosition on a posed rig', () => {
    const mesh = rig();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      mesh.getVertexPosition(i, a);
      skinnedVertex(mesh, i, b);
      expect(b.distanceTo(a)).toBeLessThan(1e-9);
    }
  });
});
