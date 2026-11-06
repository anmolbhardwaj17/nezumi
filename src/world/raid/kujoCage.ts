import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * P6-012 (M41): the Kujo field cage Tetsu is caught in (the cutscene M41_caught, a cast prop `kujo_cage`). A grey steel box
 * frame round a welded wire mesh (`tex_wire_cage_mesh` and `tex_cage_frame_steel_grey` are the art requests; until then the
 * bars are geometry with vertex colours), a carry handle on the roof, the drop door at the front end and a red Kujo tag on
 * the handle. Rat scale: a grown rat (Tetsu, 0.2 m body) stands inside with room round him. The floor point is the middle of
 * its base, long axis along local z (the door at +z). One draw.
 */
export const KUJO_CAGE = {
  /** Inside length (z), width (x) and height (y), m: a grown rat with its tail laid out behind fits (Tetsu 0.2 m and his tail). */
  length: 0.6,
  width: 0.2,
  height: 0.19,
  /** Frame bar radius, wire radius, the gap between wires. */
  frame: 0.0045,
  wire: 0.0013,
  pitch: 0.022,
} as const;

const COLORS = { frame: 0x7c8186, wire: 0x9aa0a6, handle: 0x2a2c2e, tag: 0xb3261e, door: 0x6c7176 } as const;

function painted(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

/** A bar from a to b (radius r). */
function bar(a: THREE.Vector3, b: THREE.Vector3, r: number, hex: number, seg = 6): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
  g.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return painted(g, hex);
}

/** The cage mesh (its own geometry and material: dispose both). P6-021: `open` drops the door flat in front of the cage (Tetsu's empty cage). */
export function buildKujoCageMesh(o: { open?: boolean } = {}): THREE.Mesh {
  const C = KUJO_CAGE;
  const hx = C.width / 2;
  const hz = C.length / 2;
  const h = C.height;
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const parts: THREE.BufferGeometry[] = [];
  // The frame: the twelve edges of the box.
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => [sx * hx, sz * hz] as const));
  for (const [x, z] of corners) parts.push(bar(v(x, 0, z), v(x, h, z), C.frame, COLORS.frame));
  for (const y of [0.002, h]) {
    for (const sx of [-1, 1]) parts.push(bar(v(sx * hx, y, -hz), v(sx * hx, y, hz), C.frame, COLORS.frame));
    for (const sz of [-1, 1]) parts.push(bar(v(-hx, y, sz * hz), v(hx, y, sz * hz), C.frame, COLORS.frame));
  }
  // The wire mesh: uprights along both long sides and the back, rungs across the roof and the floor, two rails along each side.
  const nz = Math.floor(C.length / C.pitch);
  for (let i = 1; i < nz; i++) {
    const z = -hz + (i * C.length) / nz;
    for (const sx of [-1, 1]) parts.push(bar(v(sx * hx, 0, z), v(sx * hx, h, z), C.wire, COLORS.wire, 4));
    parts.push(bar(v(-hx, h, z), v(hx, h, z), C.wire, COLORS.wire, 4));
    parts.push(bar(v(-hx, 0.003, z), v(hx, 0.003, z), C.wire, COLORS.wire, 4));
  }
  for (const y of [h * 0.36, h * 0.7]) for (const sx of [-1, 1]) parts.push(bar(v(sx * hx, y, -hz), v(sx * hx, y, hz), C.wire, COLORS.wire, 4));
  const nx = Math.floor(C.width / C.pitch);
  for (let i = 1; i < nx; i++) {
    const x = -hx + (i * C.width) / nx;
    parts.push(bar(v(x, 0, -hz), v(x, h, -hz), C.wire, COLORS.wire, 4));
    // The drop door at the front: its own darker bars, shut (or dropped flat on the cart).
    parts.push(o.open ? bar(v(x, 0.004, hz), v(x, 0.004, hz + h - 0.004), C.wire * 1.2, COLORS.door, 4) : bar(v(x, 0.004, hz), v(x, h - 0.004, hz), C.wire * 1.2, COLORS.door, 4));
  }
  for (const y of [h * 0.5]) parts.push(o.open ? bar(v(-hx, 0.004, hz + y), v(hx, 0.004, hz + y), C.wire * 1.2, COLORS.door, 4) : bar(v(-hx, y, hz), v(hx, y, hz), C.wire * 1.2, COLORS.door, 4));
  // The carry handle: two posts and a grip along the roof's middle, and the red tag hanging off it.
  const gripY = h + 0.045;
  for (const sz of [-1, 1]) parts.push(bar(v(0, h, sz * 0.07), v(0, gripY, sz * 0.07), 0.0028, COLORS.handle));
  parts.push(bar(v(0, gripY, -0.075), v(0, gripY, 0.075), 0.006, COLORS.handle, 8));
  const tag = new THREE.BoxGeometry(0.002, 0.032, 0.022);
  tag.translate(0.004, gripY - 0.02, 0.03);
  parts.push(painted(tag, COLORS.tag));
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('kujo cage: merge failed');
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.55, emissive: 0x1a1c1e });
  mat.name = 'kujo_cage';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'kujo_cage';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
