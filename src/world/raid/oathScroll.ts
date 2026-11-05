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
 * The mesh (one draw, vertex colours): the indigo brocade cover rolled round the paper, the paper's cream ends, a gold edge
 * band at each end of the cover, the dark lacquered roller with its two end knobs, and the red cord tied round the middle
 * with its two short tails. Long axis along x (it lies across the rat's mouth when carried). Unit test numbers in `SCROLL`.
 */
export const SCROLL = {
  /** The roll (cover) length and radius, the knobs' reach past it and their radius. */
  length: 0.17,
  radius: 0.021,
  knob: 0.026,
  knobR: 0.011,
  mass: 0.08,
} as const;

/** The collider's half extents (the knobs included). */
export const SCROLL_HALF: [number, number, number] = [SCROLL.length / 2 + SCROLL.knob, SCROLL.radius, SCROLL.radius];

const COLORS = {
  cover: 0x2b355a,
  paper: 0xe6dcc4,
  gold: 0xb8913e,
  roller: 0x2a1a12,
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
function rod(r: number, len: number, x: number, seg = 16, r2 = r): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r2, r, len, seg);
  g.rotateZ(-Math.PI / 2);
  g.translate(x, 0, 0);
  return g;
}

/** The scroll's mesh (its own geometry and material: dispose the mesh's both). */
export function buildOathScrollMesh(): THREE.Mesh {
  const L = SCROLL.length;
  const R = SCROLL.radius;
  const parts: THREE.BufferGeometry[] = [];
  parts.push(painted(rod(R, L, 0, 20), COLORS.cover));
  // The paper's ends, a hair inside the cover's rims, and the gold band at each end of the cover.
  for (const s of [1, -1]) {
    parts.push(painted(rod(R * 0.93, 0.004, s * (L / 2 + 0.001), 20), COLORS.paper));
    parts.push(painted(rod(R + 0.0012, 0.006, s * (L / 2 - 0.006), 20), COLORS.gold));
    // The roller's end and knob (slightly flared) past the paper.
    parts.push(painted(rod(0.005, SCROLL.knob, s * (L / 2 + SCROLL.knob / 2), 10), COLORS.roller));
    parts.push(painted(rod(SCROLL.knobR, 0.012, s * (L / 2 + SCROLL.knob - 0.006), 14, SCROLL.knobR * 0.85), COLORS.roller));
  }
  // The red cord: two turns round the middle and two short tails hanging off the top.
  for (const dx of [-0.006, 0.006]) {
    const t = new THREE.TorusGeometry(R + 0.0014, 0.0017, 6, 24);
    t.rotateY(Math.PI / 2);
    t.translate(dx, 0, 0);
    parts.push(painted(t, COLORS.cord));
  }
  for (const s of [1, -1]) {
    const tail = new THREE.CylinderGeometry(0.0016, 0.0016, 0.03, 6);
    tail.rotateX(0.5 * s);
    tail.rotateZ(0.25 * s);
    tail.translate(s * 0.007, R - 0.004, 0.013 * s);
    parts.push(painted(tail, COLORS.cord));
  }
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('oath scroll: merge failed');
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 });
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
