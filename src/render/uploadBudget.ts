import type * as THREE from 'three';

/** P2B-103: bytes of geometry a precompile slice may upload (vertex and index buffers drawn for the first time). */
export const UPLOAD_BYTES_PER_SLICE = 2 * 1024 * 1024;

/**
 * P2B-103: bytes of `o`'s geometry (attributes, index, instance matrices) not counted in `seen` yet; adds it there.
 * P2B-111: `biggest`, when given, keeps the largest single new buffer seen (bytes and the object's name).
 */
export function newGeometryBytes(o: THREE.Object3D, seen: Set<unknown>, biggest?: { bytes: number; name: string }): number {
  const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
  let bytes = 0;
  const add = (a: { array?: ArrayLike<number> & { byteLength?: number } } | null | undefined): void => {
    const arr = a?.array;
    if (!a || !arr || seen.has(a)) return;
    seen.add(a);
    const n = arr.byteLength ?? 0;
    bytes += n;
    if (biggest && n > biggest.bytes) Object.assign(biggest, { bytes: n, name: o.name || (o.parent?.name ?? o.type) });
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
