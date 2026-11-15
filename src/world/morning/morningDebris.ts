import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MorningDebris } from '../../systems/morning';

const COLOR: Record<MorningDebris['kind'], number> = { tile: 0x3e4246, plank: 0x6e5c45, twig: 0x3a2c1e, cloth: 0x2f6fa0, sign: 0xd8c483 };
/** Every piece is flat (under 4 cm over the floor): the rat steps over it, so none needs a collider. */
const HEIGHT = 0.035;

/**
 * A storm-broken board: square sawn end, a jagged split end, 2.4 cm thick, centred on its middle (P7-291: a plain pale box
 * read as a stray untextured plank; this one is weathered, tapered and splintered like real debris).
 */
function brokenPlank(len: number): THREE.BufferGeometry {
  const w = 0.1;
  const a = len / 2;
  const sh = new THREE.Shape();
  sh.moveTo(-a, -w / 2);
  sh.lineTo(a - 0.03, -w / 2);
  sh.lineTo(a + 0.045, -w * 0.18);
  sh.lineTo(a - 0.035, w * 0.05);
  sh.lineTo(a + 0.02, w * 0.3);
  sh.lineTo(a - 0.05, w / 2);
  sh.lineTo(-a, w / 2);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.024, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  g.translate(0, 0.012, 0);
  return g;
}

function shape(d: MorningDebris): THREE.BufferGeometry {
  const s = d.size ?? 0.25;
  switch (d.kind) {
    case 'tile': return new THREE.BoxGeometry(0.2, 0.012, 0.14);
    case 'plank': return brokenPlank(s);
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
    color.setHex(COLOR[d.kind]);
    const n = g.getAttribute('position').count;
    const c = new Float32Array(n * 3);
    const pos = g.getAttribute('position');
    for (let i = 0; i < n; i++) {
      // Weathering: boards darken toward the split end and the grain varies a little along the length.
      const k = d.kind === 'plank' ? 0.8 + 0.3 * (1 - (pos.getX(i) / ((d.size ?? 0.25) / 2) + 1) / 2) + 0.07 * Math.sin(pos.getX(i) * 31) : 1;
      c.set([color.r * k, color.g * k, color.b * k], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    g.applyMatrix4(m);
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
