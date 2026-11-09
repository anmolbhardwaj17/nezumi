import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MorningDebris } from '../../systems/morning';

const COLOR: Record<MorningDebris['kind'], number> = { tile: 0x3e4246, plank: 0xb89e70, twig: 0x3a2c1e, cloth: 0x2f6fa0, sign: 0xd8c483 };
/** Every piece is flat (under 4 cm over the floor): the rat steps over it, so none needs a collider. */
const HEIGHT = 0.035;

function shape(d: MorningDebris): THREE.BufferGeometry {
  const s = d.size ?? 0.25;
  switch (d.kind) {
    case 'tile': return new THREE.BoxGeometry(0.2, 0.012, 0.14);
    case 'plank': return new THREE.BoxGeometry(s, 0.02, 0.11);
    case 'twig': { const g = new THREE.CylinderGeometry(0.006, 0.012, 0.36, 5); g.rotateZ(Math.PI / 2); return g; }
    case 'cloth': return new THREE.BoxGeometry(s, 0.006, s * 0.7);
    case 'sign': return new THREE.BoxGeometry(0.46, 0.015, 0.3);
  }
}

/** The storm's flat debris as one merged, vertex coloured mesh (one draw), laid on the floor heights `groundAt` gives. */
export function buildMorningDebris(list: readonly MorningDebris[], groundAt: (x: number, z: number, from: number) => number | null): THREE.Mesh | null {
  if (list.length === 0) return null;
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const color = new THREE.Color();
  for (const d of list) {
    const g = shape(d).toNonIndexed();
    g.deleteAttribute('uv');
    const y = groundAt(d.x, d.z, (d.y ?? 0) + 0.5) ?? d.y ?? 0;
    const h = Math.min(HEIGHT, (g.boundingBox?.max.y ?? 0.012) || 0.012);
    q.setFromAxisAngle(up, d.yaw);
    m.compose(new THREE.Vector3(d.x, y + 0.004 + h, d.z), q, new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    color.setHex(COLOR[d.kind]);
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(g);
  }
  const geo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!geo) return null;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'morning_debris';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
