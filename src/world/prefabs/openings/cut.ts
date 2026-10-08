import * as THREE from 'three';
import type { Pt } from './outline';

/**
 * Walls and slabs with real holes in them (P2-048): a box wall seen from one side becomes an extruded shape with the
 * opening outlines cut through it, so an opening prefab behind it (tunnel, pit, culvert) is actually visible through the
 * hole instead of being hidden behind a flat face. Colliders are NOT made here: regions keep their box colliders (the
 * rat is stopped at the face of a decorative hole, squeeze gaps keep their own exact boxes).
 *
 * Coordinates: a slab has a face plane and a facing (the side the room or the sky is on). On the face, `s` runs to the
 * right of a viewer looking at it and `t` runs up (for a floor, `+y` facing: s = x and t = -z). `n` is the distance out
 * of the face toward the viewer; the slab body is n in [-depth, 0].
 */
export type Facing = '+x' | '-x' | '+z' | '-z' | '+y';

export interface SlabHole {
  /** Where the outline's origin (sill centre) sits on the face. */
  s: number;
  t: number;
  /** Outline in the opening's own frame (x right, y up from the sill), see outline.ts. */
  outline: readonly Pt[];
}

export interface SlabSpec {
  facing: Facing;
  /** The face plane: world x for +x and -x, z for +z and -z, y for +y. */
  face: number;
  /** Extent on the face. */
  s0: number;
  s1: number;
  t0: number;
  t1: number;
  /** Thickness behind the face. */
  depth: number;
  holes: readonly SlabHole[];
  /** Meters per texture repeat (UVs come out in meters / tile). */
  tile: number;
  /** A custom outer contour in (s, t) instead of the s0..s1 x t0..t1 rectangle (an arched lintel, a notched slab). */
  outer?: readonly Pt[];
}

/** Basis of a facing: world directions of s, t and n. */
export function facingBasis(f: Facing): { s: THREE.Vector3; t: THREE.Vector3; n: THREE.Vector3 } {
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  switch (f) {
    case '+z': return { s: v(1, 0, 0), t: v(0, 1, 0), n: v(0, 0, 1) };
    case '-z': return { s: v(-1, 0, 0), t: v(0, 1, 0), n: v(0, 0, -1) };
    case '+x': return { s: v(0, 0, -1), t: v(0, 1, 0), n: v(1, 0, 0) };
    case '-x': return { s: v(0, 0, 1), t: v(0, 1, 0), n: v(-1, 0, 0) };
    case '+y': return { s: v(1, 0, 0), t: v(0, 0, -1), n: v(0, 1, 0) };
  }
}

/** The matrix from slab space (s, t, n) to the world. */
export function slabMatrix(f: Facing, face: number): THREE.Matrix4 {
  const b = facingBasis(f);
  const m = new THREE.Matrix4().makeBasis(b.s, b.t, b.n);
  const pos = new THREE.Vector3();
  if (f === '+x' || f === '-x') pos.x = face;
  else if (f === '+z' || f === '-z') pos.z = face;
  else pos.y = face;
  m.setPosition(pos);
  return m;
}

/** The face coordinate s of a world point (for placing holes from world positions). */
export function sOf(f: Facing, x: number, z: number): number {
  const b = facingBasis(f);
  return b.s.x * x + b.s.z * z;
}

/** Yaw that turns an opening prefab (built facing +z with its wall at z = 0) onto a wall with this facing. */
export function yawOf(f: Facing): number {
  switch (f) {
    case '+z': return 0;
    case '-z': return Math.PI;
    case '+x': return Math.PI / 2;
    case '-x': return -Math.PI / 2;
    case '+y': return 0;
  }
}

/** The extruded slab with every hole cut through it. Caller owns (and disposes) the geometry. */
export function holedSlab(spec: SlabSpec): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const outer: readonly Pt[] = spec.outer ?? [[spec.s0, spec.t0], [spec.s1, spec.t0], [spec.s1, spec.t1], [spec.s0, spec.t1]];
  outer.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)));
  shape.closePath();
  for (const h of spec.holes) {
    const path = new THREE.Path();
    h.outline.forEach(([x, y], i) => {
      if (i === 0) path.moveTo(h.s + x, h.t + y);
      else path.lineTo(h.s + x, h.t + y);
    });
    path.closePath();
    shape.holes.push(path);
  }
  const geo = new THREE.ExtrudeGeometry(shape, { depth: spec.depth, bevelEnabled: false, curveSegments: 1 });
  geo.translate(0, 0, -spec.depth);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / spec.tile, uv.getY(i) / spec.tile);
  uv.needsUpdate = true;
  // One material for caps and sides: drop the groups so nothing depends on a material array.
  geo.clearGroups();
  geo.applyMatrix4(slabMatrix(spec.facing, spec.face));
  return geo;
}

/** Wall spec helper: an axis aligned box wall (min, max) seen from `facing`, with holes given at world positions. */
export function wallSlab(
  min: readonly [number, number, number],
  max: readonly [number, number, number],
  facing: Exclude<Facing, '+y'>,
  holes: ReadonlyArray<{ x: number; z: number; y: number; outline: readonly Pt[] }>,
  tile: number,
): SlabSpec {
  const axis = facing === '+x' || facing === '-x' ? 0 : 2;
  const face = facing[0] === '+' ? max[axis] : min[axis];
  const depth = max[axis] - min[axis];
  // The basis s has no component along the wall normal, so the corners give the along-wall extent directly.
  const sA = sOf(facing, min[0], min[2]);
  const sB = sOf(facing, max[0], max[2]);
  return {
    facing,
    face,
    s0: Math.min(sA, sB),
    s1: Math.max(sA, sB),
    t0: min[1],
    t1: max[1],
    depth,
    tile,
    holes: holes.map((h) => ({ s: sOf(facing, h.x, h.z), t: h.y, outline: h.outline })),
  };
}

/** Floor spec helper: the top face of a slab (y from yMin to yTop) over [x0, x1] x [z0, z1], holes at world (x, z). */
export function floorSlab(
  x0: number, x1: number, z0: number, z1: number, yMin: number, yTop: number,
  holes: ReadonlyArray<{ x: number; z: number; outline: readonly Pt[] }>,
  tile: number,
): SlabSpec {
  return { facing: '+y', face: yTop, s0: x0, s1: x1, t0: -z1, t1: -z0, depth: yTop - yMin, tile, holes: holes.map((h) => ({ s: h.x, t: -h.z, outline: h.outline })) };
}
