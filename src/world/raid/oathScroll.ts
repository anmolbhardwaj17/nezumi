import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import { RAID } from '../../systems/raid';

/**
 * P6-011 Bulky scroll carry (GAME.md "Chapter 5 systems"): Tetsu's oath scroll, a rolled hanging scroll at rat scale. A bulky
 * carry (no squeeze, a roomy hide only), tap jumps only (`PropCarry.tapJump`), the carry speed (x0.8); `drop` lays it down and
 * `interact` takes it again; lying on the floor it is a curious sight (`PropCarry.curio`): a guard who sees it goes to look.
 *
 * The mesh (one draw, vertex colours), matched to the delivered art (icon_oath_scroll, keyart_m41_raid; P6-049): aged cream
 * paper rolled up (a little darker toward the ends, the outer wrap's edge a fine line along it), a brass end cap with a rim
 * at each end, and the red cord tied twice round the middle with its two tasselled tails. Long axis along x (it lies across
 * the rat's mouth when carried). Unit test numbers in `SCROLL`.
 */
export const SCROLL = {
  /** The paper roll's length and radius; the brass caps' reach past the paper and their radius (the collider covers them). */
  length: 0.17,
  radius: 0.021,
  knob: 0.026,
  knobR: 0.011,
  mass: 0.08,
} as const;

/** The collider's half extents (the caps included). */
export const SCROLL_HALF: [number, number, number] = [SCROLL.length / 2 + SCROLL.knob, SCROLL.radius, SCROLL.radius];

export const SCROLL_COLORS = {
  paper: 0xe6dcc4,
  /** The paper toward the roll's ends (handled, older). */
  paperEnd: 0xc9b996,
  /** The outer wrap's edge line. */
  edge: 0xb3a27f,
  brass: 0xc29a45,
  brassRim: 0x9c7a32,
  cord: 0xa3241e,
} as const;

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

/** A cylinder along x. */
function rod(r: number, len: number, x: number, seg = 16, r2 = r, rings = 1): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r2, r, len, seg, rings);
  g.rotateZ(-Math.PI / 2);
  g.translate(x, 0, 0);
  return g;
}

/** A thin rod from a to b (the cord's runs). */
function segment(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 6);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

/** The paper roll: cream, shading to the darker end colour over the last `fade` m at each end. */
function paperRoll(len: number, r: number): THREE.BufferGeometry {
  const g = painted(rod(r, len, 0, 22, r, 12), SCROLL_COLORS.paper);
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  const a = new THREE.Color(SCROLL_COLORS.paper);
  const b = new THREE.Color(SCROLL_COLORS.paperEnd);
  const c = new THREE.Color();
  const fade = 0.035;
  for (let i = 0; i < pos.count; i++) {
    const k = Math.min(1, Math.max(0, (Math.abs(pos.getX(i)) - (len / 2 - fade)) / fade));
    c.copy(a).lerp(b, k * k);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  return g;
}

/** The scroll's mesh (its own geometry and material: dispose the mesh's both). */
export function buildOathScrollMesh(): THREE.Mesh {
  const R = SCROLL.radius;
  const cap = 0.012;
  // The paper runs out to the caps; the caps end where the collider does.
  const paperLen = SCROLL.length + 2 * (SCROLL.knob - cap);
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paperRoll(paperLen, R));
  // The outer wrap's edge: a fine darker line along the roll, a hair proud of it.
  const edge = new THREE.BoxGeometry(paperLen - 0.01, 0.0012, 0.0016);
  edge.translate(0, R + 0.0002, 0);
  edge.rotateX(0.75);
  parts.push(painted(edge, SCROLL_COLORS.edge));
  for (const s of [1, -1]) {
    const x0 = s * (paperLen / 2);
    // The brass cap: a short cylinder a little narrower than the roll seated 3 mm into its end, a rim at its outer edge
    // and a flat end face (the cylinder's own cap).
    parts.push(painted(rod(R * 0.9, cap + 0.003, x0 + s * (cap / 2 - 0.0015), 20), SCROLL_COLORS.brass));
    parts.push(painted(rod(R * 0.97, 0.0025, x0 + s * (cap - 0.00125), 20), SCROLL_COLORS.brassRim));
    parts.push(painted(rod(R * 0.55, 0.0012, x0 + s * (cap + 0.0006), 14), SCROLL_COLORS.brassRim));
  }
  // The red cord: two turns round the middle and two short tails hanging off the front, each with a small tassel.
  for (const dx of [-0.006, 0.006]) {
    const t = new THREE.TorusGeometry(R + 0.0014, 0.0017, 6, 24);
    t.rotateY(Math.PI / 2);
    t.translate(dx, 0, 0);
    parts.push(painted(t, SCROLL_COLORS.cord));
  }
  // The knot on top where the turns meet.
  const knot = new THREE.SphereGeometry(0.0032, 8, 6);
  knot.translate(0, R + 0.002, 0.002);
  parts.push(painted(knot, SCROLL_COLORS.cord));
  // The two tails hang from the knot over the front of the roll (two short runs each, clear of the paper), a tassel at each
  // end, like the icon.
  for (const s of [1, -1]) {
    const a = new THREE.Vector3(s * 0.002, R + 0.002, 0.002);
    const b = new THREE.Vector3(s * 0.005, R - 0.0005, 0.016);
    const c = new THREE.Vector3(s * 0.009, 0.0, R + 0.0065);
    parts.push(painted(segment(a, b, 0.0015), SCROLL_COLORS.cord));
    parts.push(painted(segment(b, c, 0.0015), SCROLL_COLORS.cord));
    const tassel = new THREE.CylinderGeometry(0.0017, 0.0034, 0.009, 8);
    tassel.translate(c.x, c.y - 0.0045, c.z + 0.0005);
    parts.push(painted(tassel, SCROLL_COLORS.cord));
  }
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('oath scroll: merge failed');
  // Every part keeps its own smooth normals (recomputing them on the unindexed merge would facet the roll).
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
  mat.name = 'oath_scroll';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'oath_scroll';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/** The oath scroll as a carry prop lying at `at` (its floor point) turned `yaw`. */
export function oathScrollProp(at: Vec3Tuple, yaw = 0, id = 'oath_scroll'): PropSpec {
  return {
    id,
    shape: 'box',
    half: [...SCROLL_HALF],
    pos: [at[0], at[1] + SCROLL.radius + 0.001, at[2]],
    yaw,
    mass: SCROLL.mass,
    mesh: buildOathScrollMesh(),
    // Rolled paper on a floor: a soft knock.
    ring: 0.6,
    carry: { itemId: RAID.scroll.itemId, bulky: true, tapJump: true, curio: true, prompt: 'Take the scroll', mouthPos: [0, -0.004, 0.012], mouthRot: [0, 0, 0] },
  };
}
