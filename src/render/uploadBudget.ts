import type * as THREE from 'three';

/** P2B-103: bytes of geometry a precompile slice may upload (vertex and index buffers drawn for the first time). */
export const UPLOAD_BYTES_PER_SLICE = 2 * 1024 * 1024;

/** P2B-103: bytes of `o`'s geometry (attributes, index, instance matrices) not counted in `seen` yet; adds it there. */
export function newGeometryBytes(o: THREE.Object3D, seen: Set<unknown>): number {
  const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  let bytes = 0;
  const add = (a: { array?: ArrayLike<number> & { byteLength?: number } } | null | undefined): void => {
    const arr = a?.array;
    if (!a || !arr || seen.has(a)) return;
    seen.add(a);
    bytes += arr.byteLength ?? 0;
  };
  if (g && g.attributes) {
    for (const a of Object.values(g.attributes)) add(a as { array?: ArrayLike<number> & { byteLength?: number } });
    add(g.index as { array?: ArrayLike<number> & { byteLength?: number } } | null);
  }
  const inst = o as THREE.InstancedMesh;
  if (inst.isInstancedMesh) {
    add(inst.instanceMatrix as unknown as { array?: ArrayLike<number> & { byteLength?: number } });
    add(inst.instanceColor as unknown as { array?: ArrayLike<number> & { byteLength?: number } } | null);
  }
  return bytes;
}
