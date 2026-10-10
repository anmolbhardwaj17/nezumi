import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GroundFn, GroundHit } from '../feet';
import { lineGround, type BalanceLine } from '../../../systems/balance';

/**
 * The gait course of `rat_lab` (P2-054): a 20 degree ramp (up, a short top, down) and a field of 2 cm steps, beside the
 * lab's flat floor, plus the analytic ground the feet, the tail and the probes use there (the lab has no physics). Each
 * surface has a straight lane the hero walks along +z.
 */

export type LabSurface = 'flat' | 'ramp' | 'steps' | 'wire';
export const LAB_SURFACES: readonly LabSurface[] = ['flat', 'ramp', 'steps', 'wire'];

const RAMP_ANGLE = (20 * Math.PI) / 180;
export const GAIT_COURSE = {
  /** Ramp lane: x centre and half width; profile corners along z: foot of the climb, top start, top end, foot of the descent. */
  ramp: { x: 1.0, half: 0.2, z: [-1.6, -0.2, 0.3, 1.7] as const, angle: RAMP_ANGLE },
  /**
   * Step field: x and z extent, tile size and step height; levels 0, 1, 2 steps, neighbours one step apart. The lane runs
   * down the middle of the outer column of tiles (nothing between it and the side cameras), so the rat climbs and drops
   * a 2 cm step every 14 cm (longer than the spread of its feet, so it never straddles a whole tile).
   */
  steps: { x0: -1.24, x1: -0.96, z0: -1.6, z1: 1.6, tile: 0.14, step: 0.02 },
  /** P2-061: a balance wire (2 mm) at 0.25 m on two posts, west of the step field; the hero walks along its top. */
  wire: { x: -1.6, y: 0.25, radius: 0.002, z0: -1.7, z1: 1.7 },
  /** Lanes the hero walks (x, start z, end z) and the part of each that counts for the probes (z from, to). */
  lanes: {
    wire: { x: -1.6, z0: -1.6, z1: 1.6, count: [-1.4, 1.4] as const },
    flat: { x: 0, z0: -1.6, z1: 1.6, count: [-1.4, 1.4] as const },
    ramp: { x: 1.0, z0: -2.1, z1: 2.1, count: [-1.6, 1.7] as const },
    steps: { x: -1.03, z0: -1.8, z1: 1.8, count: [-1.5, 1.5] as const },
  },
} as const;

/** Ramp top height (m). */
export const RAMP_TOP = (GAIT_COURSE.ramp.z[1] - GAIT_COURSE.ramp.z[0]) * Math.tan(RAMP_ANGLE);

/** Step level (0, 1, 2) of the tile at (ix, iz): 0 1 2 1 along each axis, so any two side by side tiles are one step apart. */
export function stepLevel(ix: number, iz: number): number {
  return [0, 1, 2, 1][(((ix + iz) % 4) + 4) % 4] as number;
}

/** Is (x, z) on the sloped part of the ramp (not the top or the floor)? */
export function onSlope(x: number, z: number): boolean {
  const r = GAIT_COURSE.ramp;
  if (Math.abs(x - r.x) > r.half) return false;
  return (z > r.z[0] && z < r.z[1]) || (z > r.z[2] && z < r.z[3]);
}

/** The lab's balance wire as a balance line (P2-061). */
export const LAB_WIRE: BalanceLine = {
  id: 'lab_wire',
  points: [
    [GAIT_COURSE.wire.x, GAIT_COURSE.wire.y + GAIT_COURSE.wire.radius, GAIT_COURSE.wire.z0],
    [GAIT_COURSE.wire.x, GAIT_COURSE.wire.y + GAIT_COURSE.wire.radius, GAIT_COURSE.wire.z1],
  ],
  radius: GAIT_COURSE.wire.radius,
  surface: 'metal',
};

/** Ground of the whole lab: the balance wire (for feet over it), the ramp lane, the step field, else the floor at 0. */
export function labGround(): GroundFn {
  const r = GAIT_COURSE.ramp;
  const s = GAIT_COURSE.steps;
  const t = Math.tan(r.angle);
  const nUp = { ny: Math.cos(r.angle), nz: -Math.sin(r.angle) };
  return (x, z, yRef) => {
    const w = lineGround(LAB_WIRE, x, z, yRef);
    if (w) return w;
    const hit: GroundHit = { y: 0, nx: 0, ny: 1, nz: 0 };
    if (Math.abs(x - r.x) <= r.half && z > r.z[0] && z < r.z[3]) {
      if (z < r.z[1]) {
        hit.y = (z - r.z[0]) * t;
        hit.ny = nUp.ny;
        hit.nz = nUp.nz;
      } else if (z <= r.z[2]) hit.y = RAMP_TOP;
      else {
        hit.y = (r.z[3] - z) * t;
        hit.ny = nUp.ny;
        hit.nz = -nUp.nz;
      }
    } else if (x >= s.x0 && x < s.x1 && z >= s.z0 && z < s.z1) {
      const ix = Math.floor((x - s.x0) / s.tile);
      const iz = Math.floor((z - s.z0) / s.tile);
      hit.y = stepLevel(ix, iz) * s.step;
    }
    // A ray from yRef down only finds ground under it.
    return hit.y <= yRef + 1e-6 ? hit : null;
  };
}

/** Where the hero stands `d` meters along a lane (wrapping back to its start), facing +z, on the ground. */
export function lanePose(surface: LabSurface, d: number, ground: GroundFn, out = new THREE.Vector3()): THREE.Vector3 {
  const l = GAIT_COURSE.lanes[surface];
  const len = l.z1 - l.z0;
  const z = l.z0 + (((d % len) + len) % len);
  const g = ground(l.x, z, 10);
  return out.set(l.x, g ? g.y : 0, z);
}

/** Lane meters the hero has to walk before the counted part starts. */
export function laneLead(surface: LabSurface): number {
  const l = GAIT_COURSE.lanes[surface];
  return l.count[0] - l.z0;
}

/** Meshes of the ramp and the step field (two materials: ramp and step tops). The caller owns and disposes the geometry. */
export function buildGaitCourse(rampMat: THREE.Material, stepMat: THREE.Material): { group: THREE.Group; geos: THREE.BufferGeometry[] } {
  const group = new THREE.Group();
  group.name = 'gait_course';
  const geos: THREE.BufferGeometry[] = [];
  // Ramp: a prism from its side profile (z, y), x across the lane.
  const r = GAIT_COURSE.ramp;
  const prof: Array<[number, number]> = [
    [r.z[0], 0],
    [r.z[1], RAMP_TOP],
    [r.z[2], RAMP_TOP],
    [r.z[3], 0],
  ];
  const shape = new THREE.Shape(prof.map(([z, y]) => new THREE.Vector2(z, y)));
  const ramp = new THREE.ExtrudeGeometry(shape, { depth: r.half * 2, bevelEnabled: false });
  // Shape x is model z, shape y is y, extrusion z is model x: turn it so the prism runs along +z.
  ramp.rotateY(-Math.PI / 2);
  ramp.translate(r.x + r.half, 0, 0);
  // Box-like UVs at 0.5 m a tile (world xz on the tops, the profile on the sides).
  const pos = ramp.getAttribute('position') as THREE.BufferAttribute;
  const nor = ramp.getAttribute('normal') as THREE.BufferAttribute;
  const uv = ramp.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const ny = Math.abs(nor.getY(i));
    uv.setXY(i, ny > 0.5 ? pos.getX(i) / 0.5 : pos.getZ(i) / 0.5, ny > 0.5 ? pos.getZ(i) / 0.5 : pos.getY(i) / 0.5);
  }
  uv.needsUpdate = true;
  geos.push(ramp);
  const rampMesh = new THREE.Mesh(ramp, rampMat);
  rampMesh.castShadow = true;
  rampMesh.receiveShadow = true;
  group.add(rampMesh);

  // Step field: one box per raised tile, merged.
  const s = GAIT_COURSE.steps;
  const nx = Math.round((s.x1 - s.x0) / s.tile);
  const nz = Math.round((s.z1 - s.z0) / s.tile);
  const parts: THREE.BufferGeometry[] = [];
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const lv = stepLevel(ix, iz);
      if (lv <= 0) continue;
      const h = lv * s.step;
      const b = new THREE.BoxGeometry(s.tile, h, s.tile);
      b.translate(s.x0 + (ix + 0.5) * s.tile, h / 2, s.z0 + (iz + 0.5) * s.tile);
      const bu = b.getAttribute('uv') as THREE.BufferAttribute;
      const bp = b.getAttribute('position') as THREE.BufferAttribute;
      const bn = b.getAttribute('normal') as THREE.BufferAttribute;
      for (let i = 0; i < bp.count; i++) {
        const top = Math.abs(bn.getY(i)) > 0.5;
        const side = Math.abs(bn.getX(i)) > 0.5;
        bu.setXY(i, (top || !side ? bp.getX(i) : bp.getZ(i)) / 0.5, (top ? bp.getZ(i) : bp.getY(i)) / 0.5);
      }
      parts.push(b);
    }
  }
  const field = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (field) {
    geos.push(field);
    const m = new THREE.Mesh(field, stepMat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  // P2-061 balance wire on two posts (steel, dark iron posts).
  {
    const w = GAIT_COURSE.wire;
    const len = w.z1 - w.z0;
    const wire = new THREE.CylinderGeometry(w.radius, w.radius, len, 6, 1);
    wire.rotateX(Math.PI / 2);
    wire.translate(w.x, w.y + w.radius, (w.z0 + w.z1) / 2);
    const posts = mergeGeometries(
      [w.z0 - 0.02, w.z1 + 0.02].map((z) => {
        const b = new THREE.BoxGeometry(0.03, w.y + 0.01, 0.03);
        b.translate(w.x, (w.y + 0.01) / 2, z);
        return b;
      }),
      false,
    );
    geos.push(wire);
    const wm = new THREE.Mesh(wire, stepMat);
    wm.castShadow = true;
    group.add(wm);
    if (posts) {
      geos.push(posts);
      const pm = new THREE.Mesh(posts, rampMat);
      pm.castShadow = true;
      pm.receiveShadow = true;
      group.add(pm);
    }
  }
  return { group, geos };
}
