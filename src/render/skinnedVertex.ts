import * as THREE from 'three';

/**
 * P7-346: a skinned mesh's vertex `index` as drawn now, in the mesh's local space: the same numbers as three's
 * `SkinnedMesh.getVertexPosition`, without its garbage. three r186's `applyBoneTransform` starts with
 * `_baseVector.set(...target, 1)`: the spread runs Vector3's generator, so every call makes an iterator, its results and an
 * arguments array. The HUD's rat box reads a few hundred points every frame (and a carried load's corners every step), which
 * was a steady stream of short lived garbage (P7-346 allocation profile). Morph targets are applied the same way three does.
 */
const _si = new THREE.Vector4();
const _sw = new THREE.Vector4();
const _base = new THREE.Vector4();
const _v4 = new THREE.Vector4();
const _m = new THREE.Matrix4();
const meshVertex = THREE.Mesh.prototype.getVertexPosition;

export function skinnedVertex(mesh: THREE.SkinnedMesh, index: number, target: THREE.Vector3): THREE.Vector3 {
  meshVertex.call(mesh, index, target);
  const geo = mesh.geometry;
  const si = geo.attributes['skinIndex'];
  const sw = geo.attributes['skinWeight'];
  if (!si || !sw) return target;
  _si.fromBufferAttribute(si as THREE.BufferAttribute, index);
  _sw.fromBufferAttribute(sw as THREE.BufferAttribute, index);
  _base.set(target.x, target.y, target.z, 1).applyMatrix4(mesh.bindMatrix);
  target.set(0, 0, 0);
  const bones = mesh.skeleton.bones;
  const inverses = mesh.skeleton.boneInverses;
  for (let i = 0; i < 4; i++) {
    const w = _sw.getComponent(i);
    if (w === 0) continue;
    const b = _si.getComponent(i);
    _m.multiplyMatrices((bones[b] as THREE.Bone).matrixWorld, inverses[b] as THREE.Matrix4);
    _v4.copy(_base).applyMatrix4(_m);
    target.x += _v4.x * w;
    target.y += _v4.y * w;
    target.z += _v4.z * w;
  }
  return target.applyMatrix4(mesh.bindMatrixInverse);
}
