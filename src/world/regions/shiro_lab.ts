import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { SqueezeGap } from '../../systems/squeeze';
import type { BalanceLine } from '../../systems/balance';
import type { HideSpot } from '../../systems/hide';
import type { Practical } from '../../render/materials';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { PropBatch } from '../prefabs/batch';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';
import { scatter, splitScatter } from '../prefabs/scatter';
import { holedSlab, openingShape, OPENING_PREFABS } from '../prefabs/openings';
import { floorRects, type CatBarrier, type CatNavSpec, type CatSurface } from '../nav/catNav';

/**
 * shiro_lab (P4-008, a debug region, not in the story): Shiro's move test yard. An open back yard 11 x 8 m inside 2.4 m
 * brick walls (outdoors: night with three wall lamps, or day under the sky), real metres, x east, z north, the floor at
 * y 0 (old concrete). Every number is in `SHIRO_LAB`; the cat nav is built from the same numbers (`shiroLabNav`).
 *
 *   lane      the south strip (z -3.6 to -2.6) is clear from wall to wall: Shiro's run (9.8 m) for the speed check
 *   box_half  a 0.5 m wooden crate (west)          box_one   a 1.0 m plastic crate stack
 *   beam      a 6 cm plank on edge from box_one to the tower (1.0 m tops 2.2 m apart, too far to leap): the 0.06 m
 *             ledge, walked end to end
 *   tower     a 1.0 m wooden crate stack; a wire (balance line, 4 mm) runs from its top up to a perch on a post (1.7 m):
 *             the rat walks it, the cat never does (and the post is a pole: never climbed)
 *   gaps      three 1.0 m cinder block pillars in a row (north): 1.6 m apart (leapt) then 2.2 m (refused: he drops and
 *             jumps up again)
 *   cabinet   an old wooden cabinet against the east wall (0.55 m) with a gnawed 9 cm slot: the pocket inside is the
 *             rat's (a squeeze); the cat can only sit on top
 *   hides     a tarp over a low crate (cloth), a pallet on bricks (under), a paper bag on its side (bag)
 */
type R2 = { readonly min: readonly [number, number]; readonly max: readonly [number, number] };
type Box = R2 & { id: string; h: number };

export const SHIRO_LAB = {
  half: [5.5, 4.0] as [number, number],
  wallHeight: 2.4,
  lane: { z: -3.1, x0: -4.9, x1: 4.9 },
  boxHalf: { id: 'box_half', min: [-4.6, -1.3], max: [-4.1, -0.8], h: 0.5 } as Box,
  boxOne: { id: 'box_one', min: [-2.6, -0.9], max: [-2.0, -0.3], h: 1.0 } as Box,
  tower: { id: 'tower', min: [0.2, -0.9], max: [0.8, -0.3], h: 1.0 } as Box,
  /**
   * The 0.06 m ledge: a plank on edge, its top at the boxes' height, resting 3 cm on each. The boxes stand 2.2 m apart
   * (too far to leap), so the plank is the cat's way across.
   */
  beam: { id: 'beam', min: [-2.03, -0.63], max: [0.23, -0.57], h: 1.0, depth: 0.12 },
  perch: { id: 'perch', min: [2.25, -0.85], max: [2.75, -0.35], h: 1.7, post: [2.5, -0.6] as [number, number] },
  wire: { id: 'lab_wire', radius: 0.004, from: [0.77, 1.0, -0.6] as Vec3Tuple, to: [2.27, 1.7, -0.6] as Vec3Tuple },
  gaps: [
    { id: 'gap_1', min: [-1.6, 1.4], max: [-1.0, 2.0], h: 1.0 },
    { id: 'gap_2', min: [0.6, 1.4], max: [1.2, 2.0], h: 1.0 },
    { id: 'gap_3', min: [3.4, 1.4], max: [4.0, 2.0], h: 1.0 },
  ] as Box[],
  cabinet: { id: 'cabinet', min: [4.6, -1.0], max: [5.3, -0.2], h: 0.55, wall: 0.035, slotZ: -0.6, slotHalf: 0.06, slotH: 0.09 },
  tent: { id: 'tent_crate', min: [2.3, -1.85], max: [2.7, -1.45], h: 0.3 },
  pallet: { id: 'pallet', min: [-4.1, 2.6], max: [-3.3, 3.4], h: 0.16, under: 0.13 },
  bag: { at: [2.9, 3.2] as [number, number], yaw: 0.6 },
  /**
   * P4-009 the hunt (mission SHIROLAB): Haru starts on the lane at `ratStart` and the objective is `goal` in the north;
   * the obvious way runs north through the 2.2 m gap between the pillars gap_2 and gap_3 (`exitEast`). Shiro starts at
   * `den` (west) and may wait at `ambEast` (crouched against gap_3's west face, watching `exitEast`) or `ambMid` (north
   * of the 1.6 m gap between gap_1 and gap_2, watching `exitMid`).
   */
  hunt: {
    ratStart: [1.8, 0, -3.1] as Vec3Tuple,
    goal: [1.8, 0, 3.4] as Vec3Tuple,
    den: [-4.6, 0, 0.6] as Vec3Tuple,
    exitEast: [2.3, 0, 1.7] as Vec3Tuple,
    exitMid: [-0.2, 0, 1.7] as Vec3Tuple,
    ambEast: [3.15, 0, 1.7] as Vec3Tuple,
    ambMid: [-0.2, 0, 2.45] as Vec3Tuple,
  },
  /**
   * P5-022 the food lure (mission CATLURELAB): the hired market cat lurks at `lurk` (north of the middle gap) until Haru sets
   * off from `start` (east, out of its view); then it guards `post`, in the 1.6 m gap between the pillars gap_1 and gap_2,
   * facing south. `goal` is behind it. From `throwAt` (south east of the gap, outside its 110 degree cone) a scrap thrown to
   * `scrap` (south west of the post) takes it off the gap facing away from Haru's way through.
   */
  lure: {
    start: [4.3, 0, 0.6] as Vec3Tuple,
    throwAt: [1.6, 0, 1.0] as Vec3Tuple,
    post: [-0.2, 0, 1.7] as Vec3Tuple,
    lurk: [-0.2, 0, 3.3] as Vec3Tuple,
    goal: [-0.2, 0, 2.95] as Vec3Tuple,
    scrap: [-1.3, 0, 0.6] as Vec3Tuple,
  },
  lamps: [
    { id: 'lamp_n', pos: [-1.5, 3.92] as [number, number], y: 2.05, dir: -1, intensity: 14, distance: 9, color: 0xffc98e },
    { id: 'lamp_ne', pos: [3.0, 3.92] as [number, number], y: 2.05, dir: -1, intensity: 13, distance: 9, color: 0xffd3a0 },
    { id: 'lamp_s', pos: [0.5, -3.92] as [number, number], y: 2.05, dir: 1, intensity: 14, distance: 9, color: 0xffc98e },
    { id: 'lamp_w', pos: [-5.42, -0.6] as [number, number], y: 2.0, dir: 0, intensity: 11, distance: 8, color: 0xffd8b0 },
    { id: 'lamp_e', pos: [5.42, 1.0] as [number, number], y: 2.0, dir: 2, intensity: 11, distance: 8, color: 0xffd8b0 },
  ],
} as const;

/** The cat's body clearance from walls and boxes on the floor (m): a floor surface keeps its feet this far off. */
export const CAT_CLEAR = 0.14;
/** Box tops are walked to within this of their edges (m). */
const TOP_IN = 0.03;

const inset = (b: R2, k: number): { min: [number, number]; max: [number, number] } => ({ min: [b.min[0] + k, b.min[1] + k], max: [b.max[0] - k, b.max[1] - k] });

/** The pocket's squeeze slot: mouths 4 cm outside each face (P2-048 rule). */
export function cabinetGap(): SqueezeGap {
  const C = SHIRO_LAB.cabinet;
  return { id: 'pocket_gap', a: [C.min[0] - 0.04, 0, C.slotZ], b: [C.min[0] + C.wall + 0.04, 0, C.slotZ], height: C.slotH, width: C.slotHalf * 2 };
}

/** Footprints on the floor (holes in the cat's floor, avoid rects for the scatter). */
function footprints(): R2[] {
  const L = SHIRO_LAB;
  const post: R2 = { min: [L.perch.post[0] - 0.04, L.perch.post[1] - 0.04], max: [L.perch.post[0] + 0.04, L.perch.post[1] + 0.04] };
  const tarp: R2 = { min: [L.tent.min[0] - 0.05, L.tent.min[1] - 0.42], max: [L.tent.max[0] + 0.05, L.tent.max[1]] };
  const bag: R2 = { min: [L.bag.at[0] - 0.2, L.bag.at[1] - 0.2], max: [L.bag.at[0] + 0.2, L.bag.at[1] + 0.2] };
  return [L.boxHalf, L.boxOne, L.tower, ...L.gaps, L.cabinet, L.tent, tarp, L.pallet, post, bag];
}

/** P4-008: the cat nav of the yard (surfaces, the barriers a cat never uses). */
export function shiroLabNav(): CatNavSpec {
  const L = SHIRO_LAB;
  const [hx, hz] = L.half;
  const floor = floorRects('floor', { min: [-hx, -hz], max: [hx, hz] }, footprints(), CAT_CLEAR, 0);
  const top = (b: Box | (R2 & { id: string; h: number })): CatSurface => ({ id: b.id, ...inset(b, TOP_IN), y: b.h });
  const C = L.cabinet;
  const surfaces: CatSurface[] = [
    ...floor,
    top(L.boxHalf),
    top(L.boxOne),
    top(L.tower),
    ...L.gaps.map(top),
    { id: 'perch', ...inset(L.perch, TOP_IN), y: L.perch.h },
    { id: 'cabinet', ...inset(C, TOP_IN), y: C.h },
    { id: 'tent_crate', ...inset(L.tent, TOP_IN), y: L.tent.h },
    { id: 'pallet', ...inset(L.pallet, TOP_IN), y: L.pallet.h },
    // The 0.06 m plank top: a ledge, walked along its middle.
    { id: 'beam', min: [L.beam.min[0], L.beam.min[1]], max: [L.beam.max[0], L.beam.max[1]], y: L.beam.h, ledge: true },
    // Inside the cabinet (only the rat gets in, through the slot).
    { id: 'pocket', min: [C.min[0] + C.wall + 0.02, C.min[1] + C.wall + 0.02], max: [C.max[0] - C.wall - 0.02, C.max[1] - C.wall - 0.02], y: 0 },
  ];
  const g = cabinetGap();
  const barriers: CatBarrier[] = [
    { id: 'pocket_gap', kind: 'squeeze', a: g.a, b: g.b, size: g.height },
    { id: L.wire.id, kind: 'wire', a: L.wire.from, b: L.wire.to, size: L.wire.radius },
    { id: 'perch_post', kind: 'pole', a: [L.perch.post[0] - 0.2, 0, L.perch.post[1]], b: [L.perch.post[0], L.perch.h, L.perch.post[1]] },
  ];
  return { surfaces, barriers };
}

/** The yard's solid boxes (world min, max) for pure tests of the cat nav's clear test (the colliders, simplified). */
export function shiroLabSolids(): Array<{ min: Vec3Tuple; max: Vec3Tuple }> {
  const L = SHIRO_LAB;
  const C = L.cabinet;
  const [hx, hz] = L.half;
  const W = L.wallHeight;
  const b = (r: R2, y0: number, y1: number): { min: Vec3Tuple; max: Vec3Tuple } => ({ min: [r.min[0], y0, r.min[1]], max: [r.max[0], y1, r.max[1]] });
  return [
    { min: [-hx - 0.15, 0, -hz - 0.15], max: [hx + 0.15, W, -hz] },
    { min: [-hx - 0.15, 0, hz], max: [hx + 0.15, W, hz + 0.15] },
    { min: [-hx - 0.15, 0, -hz], max: [-hx, W, hz] },
    { min: [hx, 0, -hz], max: [hx + 0.15, W, hz] },
    b(L.boxHalf, 0, L.boxHalf.h),
    b(L.boxOne, 0, L.boxOne.h),
    b(L.tower, 0, L.tower.h),
    b(L.beam, L.beam.h - L.beam.depth, L.beam.h),
    ...L.gaps.map((g) => b(g, 0, g.h)),
    b(L.perch, L.perch.h - 0.04, L.perch.h),
    { min: [L.perch.post[0] - 0.025, 0, L.perch.post[1] - 0.025], max: [L.perch.post[0] + 0.025, L.perch.h - 0.04, L.perch.post[1] + 0.025] },
    { min: [C.min[0], 0, C.min[1]], max: [C.max[0], C.h, C.min[1] + C.wall] },
    { min: [C.min[0], 0, C.max[1] - C.wall], max: [C.max[0], C.h, C.max[1]] },
    { min: [C.max[0] - C.wall, 0, C.min[1]], max: [C.max[0], C.h, C.max[1]] },
    { min: [C.min[0], C.h - C.wall, C.min[1]], max: [C.max[0], C.h, C.max[1]] },
    { min: [C.min[0], 0, C.min[1]], max: [C.min[0] + C.wall, C.h, C.slotZ - C.slotHalf] },
    { min: [C.min[0], 0, C.slotZ + C.slotHalf], max: [C.min[0] + C.wall, C.h, C.max[1]] },
    { min: [C.min[0], C.slotH, C.slotZ - C.slotHalf], max: [C.min[0] + C.wall, C.h, C.slotZ + C.slotHalf] },
    b(L.tent, 0, L.tent.h),
    b(L.pallet, L.pallet.under, L.pallet.h),
  ];
}

async function build(_ctx: BuildContext, variant: { time: string; weather: string }): Promise<BuiltRegion> {
  const L = SHIRO_LAB;
  const day = variant.time === 'day';
  const root = new THREE.Group();
  root.name = 'shiro_lab';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const [hx, hz] = L.half;
  const W = L.wallHeight;
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; hidden?: boolean; collider?: boolean } = {}): THREE.Mesh | null => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    if (o.hidden) return null;
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = (o.cast ?? true) && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  const b2 = (b: R2, y0: number, y1: number): [[number, number, number], [number, number, number]] => [
    [b.min[0], y0, b.min[1]],
    [b.max[0], y1, b.max[1]],
  ];

  // ---- The yard: old concrete, brick walls, a coping along their tops.
  const floorMat = kit.surface({ texture: 'tex_concrete_soot', wet: variant.weather !== 'clear' });
  const wallMat = kit.surface({ texture: 'tex_brick_railway', wet: false, tint: 0xe2d6c8 });
  const coping = kit.surface({ texture: 'tex_concrete_oily', wet: false, tint: 0xb8b2aa });
  box([-hx - 0.3, -0.3, -hz - 0.3], [hx + 0.3, 0, hz + 0.3], floorMat, 'floor', 'concrete', { cast: false });
  box([-hx - 0.15, 0, -hz - 0.15], [hx + 0.15, W, -hz], wallMat, 'wall_s', 'concrete');
  box([-hx - 0.15, 0, hz], [hx + 0.15, W, hz + 0.15], wallMat, 'wall_n', 'concrete');
  box([-hx - 0.15, 0, -hz], [-hx, W, hz], wallMat, 'wall_w', 'concrete');
  box([hx, 0, -hz], [hx + 0.15, W, hz], wallMat, 'wall_e', 'concrete');
  for (const [a, b] of [
    [[-hx - 0.18, W, -hz - 0.18], [hx + 0.18, W + 0.05, -hz + 0.02]],
    [[-hx - 0.18, W, hz - 0.02], [hx + 0.18, W + 0.05, hz + 0.18]],
    [[-hx - 0.18, W, -hz], [-hx + 0.02, W + 0.05, hz]],
    [[hx - 0.02, W, -hz], [hx + 0.18, W + 0.05, hz]],
  ] as Array<[[number, number, number], [number, number, number]]>)
    box(a, b, coping, 'coping', 'concrete', { collider: false, cast: false });

  // ---- The boxes and the plank.
  const crateWood = kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xd8b48a });
  const crateBlue = kit.surface({ texture: 'tex_plastic_crate', wet: false, tint: 0x9fb4c8 });
  const block = kit.surface({ texture: 'tex_concrete_oily', wet: false, tint: 0xc9c4bc });
  box(...b2(L.boxHalf, 0, L.boxHalf.h), crateWood, L.boxHalf.id, 'wood');
  // The plastic crate stack: two crates, a seam between them.
  box(...b2(L.boxOne, 0, 0.49), crateBlue, L.boxOne.id, 'wood', { collider: false });
  box(...b2(L.boxOne, 0.51, L.boxOne.h), crateBlue, L.boxOne.id, 'wood', { collider: false });
  box(...b2(inset(L.boxOne, 0.02), 0.49, 0.51), kit.surface({ color: 0x2a3036, roughness: 0.8 }), 'seam', 'wood', { collider: false });
  colliders.push(boxFromBounds(...b2(L.boxOne, 0, L.boxOne.h), { tag: L.boxOne.id, surface: 'wood' }));
  box(...b2(L.tower, 0, 0.5), crateWood, L.tower.id, 'wood', { collider: false });
  box(...b2(inset(L.tower, 0.01), 0.5, L.tower.h), crateWood, L.tower.id, 'wood', { collider: false });
  colliders.push(boxFromBounds(...b2(L.tower, 0, L.tower.h), { tag: L.tower.id, surface: 'wood' }));
  const plank = kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xc09a70 });
  box([L.beam.min[0], L.beam.h - L.beam.depth, L.beam.min[1]], [L.beam.max[0], L.beam.h, L.beam.max[1]], plank, L.beam.id, 'wood');
  for (const g of L.gaps) {
    // Cinder block pillars: five courses, a dark joint between them.
    for (let k = 0; k < 5; k++) box(...b2(k % 2 ? inset(g, 0.004) : g, k * 0.2 + (k ? 0.006 : 0), (k + 1) * 0.2), block, g.id, 'concrete', { collider: false });
    colliders.push(boxFromBounds(...b2(g, 0, g.h), { tag: g.id, surface: 'concrete' }));
  }

  // ---- The perch on its post, and the wire up to it from the tower.
  const steel = kit.surface({ color: 0x5a6068, roughness: 0.45, metalness: 0.7 });
  const P = L.perch;
  box([P.post[0] - 0.025, 0, P.post[1] - 0.025], [P.post[0] + 0.025, P.h - 0.04, P.post[1] + 0.025], steel, 'perch_post', 'metal');
  box([P.min[0], P.h - 0.04, P.min[1]], [P.max[0], P.h, P.max[1]], kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xa88a66 }), 'perch', 'wood');
  const wireMat = kit.surface({ color: 0x7c8088, roughness: 0.35, metalness: 0.8 });
  const wa = new THREE.Vector3(...L.wire.from);
  const wb = new THREE.Vector3(...L.wire.to);
  const wireGeo = new THREE.CylinderGeometry(L.wire.radius, L.wire.radius, wa.distanceTo(wb), 8);
  geos.push(wireGeo);
  const wire = new THREE.Mesh(wireGeo, wireMat);
  wire.position.copy(wa.clone().add(wb).multiplyScalar(0.5));
  wire.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), wb.clone().sub(wa).normalize());
  wire.castShadow = shadowsOn;
  root.add(wire);
  // Eye bolts at each end.
  const eyeGeo = new THREE.TorusGeometry(0.009, 0.0025, 6, 12);
  geos.push(eyeGeo);
  for (const p of [wa, wb]) {
    const e = new THREE.Mesh(eyeGeo, steel);
    e.position.set(p.x - (p === wa ? 0.0 : 0.0), p.y + 0.004, p.z);
    e.rotation.y = Math.PI / 2;
    root.add(e);
  }
  // The wire's centre line sits its radius over the tops it starts and ends on (a walk steps onto it).
  const balanceLines: BalanceLine[] = [
    {
      id: L.wire.id,
      points: [
        [L.wire.from[0], L.wire.from[1] + L.wire.radius + 0.002, L.wire.from[2]],
        [L.wire.to[0], L.wire.to[1] + L.wire.radius + 0.002, L.wire.to[2]],
      ],
      radius: L.wire.radius,
      surface: 'metal',
    },
  ];

  // ---- The cabinet with its gnawed slot (the pocket).
  const C = L.cabinet;
  const cab = kit.surface({ texture: 'tex_wood_locker', wet: false, tint: 0xc8b8a4 });
  const t = C.wall;
  box([C.min[0], 0, C.min[1]], [C.max[0], C.h, C.min[1] + t], cab, 'cab_s', 'wood');
  box([C.min[0], 0, C.max[1] - t], [C.max[0], C.h, C.max[1]], cab, 'cab_n', 'wood');
  box([C.max[0] - t, 0, C.min[1]], [C.max[0], C.h, C.max[1]], cab, 'cab_e', 'wood');
  box([C.min[0], C.h - t, C.min[1]], [C.max[0], C.h, C.max[1]], cab, 'cab_top', 'wood');
  // The west face (toward the yard): colliders round the slot, drawn as one slab with the gnawed outline cut through.
  box([C.min[0], 0, C.min[1]], [C.min[0] + t, C.h, C.slotZ - C.slotHalf], cab, 'cab_w1', 'wood', { hidden: true });
  box([C.min[0], 0, C.slotZ + C.slotHalf], [C.min[0] + t, C.h, C.max[1]], cab, 'cab_w2', 'wood', { hidden: true });
  box([C.min[0], C.slotH, C.slotZ - C.slotHalf], [C.min[0] + t, C.h, C.slotZ + C.slotHalf], cab, 'cab_lintel', 'wood', { hidden: true });
  const slab = holedSlab({ facing: '-x', face: C.min[0], s0: C.min[1], s1: C.max[1], t0: 0, t1: C.h - t, depth: t, tile: tileForMaterial(cab), holes: [{ s: C.slotZ, t: 0, outline: openingShape('open_hole_partition').cut }] });
  geos.push(slab);
  const face = new THREE.Mesh(slab, cab);
  face.castShadow = shadowsOn;
  face.receiveShadow = true;
  root.add(face);
  const openKit = new PropKit().register(OPENING_PREFABS);
  const hole = openKit.object('open_hole_partition');
  hole.position.set(C.min[0], 0, C.slotZ);
  hole.rotation.y = -Math.PI / 2;
  root.add(hole);
  const squeezeGaps: SqueezeGap[] = [cabinetGap()];

  // ---- Hiding places: a tarp over a low crate, a pallet on bricks, a paper bag on its side.
  const T = L.tent;
  box(...b2(T, 0, T.h), crateWood, T.id, 'wood');
  const tarpMat = kit.track(new THREE.MeshStandardMaterial({ map: kit.surface({ texture: 'tex_tarp_blue', wet: false }).map, color: 0xffffff, roughness: 0.75, side: THREE.DoubleSide }));
  const tarpGeo = new THREE.BufferGeometry();
  {
    // Over the crate top and down its south side to the floor 0.42 m out: a tent the rat tucks under.
    const x0 = T.min[0] - 0.05;
    const x1 = T.max[0] + 0.05;
    const zt = T.max[1] + 0.02;
    const zb = T.min[1];
    const zf = T.min[1] - 0.42;
    const pos = [x0, T.h + 0.01, zt, x1, T.h + 0.01, zt, x1, T.h + 0.012, zb, x0, T.h + 0.012, zb, x1, 0.004, zf, x0, 0.004, zf];
    tarpGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tarpGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 0.45, 0, 0.45, 1, 1, 0, 1], 2));
    tarpGeo.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 4, 3, 4, 5]);
    tarpGeo.computeVertexNormals();
  }
  geos.push(tarpGeo);
  const tarp = new THREE.Mesh(tarpGeo, tarpMat);
  tarp.castShadow = shadowsOn;
  tarp.receiveShadow = true;
  root.add(tarp);
  const PL = L.pallet;
  const palletMat = kit.surface({ texture: 'tex_wood_old', wet: false, tint: 0xe0c098 });
  const brick = kit.surface({ texture: 'tex_brick_railway', wet: false });
  for (const [bx, bz] of [
    [PL.min[0] + 0.06, PL.min[1] + 0.06],
    [PL.max[0] - 0.06, PL.min[1] + 0.06],
    [PL.min[0] + 0.06, PL.max[1] - 0.06],
    [PL.max[0] - 0.06, PL.max[1] - 0.06],
  ] as Array<[number, number]>)
    box([bx - 0.05, 0, bz - 0.1], [bx + 0.05, PL.under, bz + 0.1], brick, 'pallet_brick', 'concrete');
  for (let k = 0; k < 4; k++) {
    const z0 = PL.min[1] + 0.02 + k * 0.2;
    box([PL.min[0], PL.under, z0], [PL.max[0], PL.h, z0 + 0.16], palletMat, 'pallet_slat', 'wood');
  }
  const bagMat = kit.track(new THREE.MeshStandardMaterial({ map: kit.surface({ texture: 'tex_cardboard', wet: false }).map, color: 0xd9c29a, roughness: 0.9, side: THREE.DoubleSide }));
  const bagGeo = new THREE.BoxGeometry(0.32, 0.2, 0.26);
  // Open at one end: drop the +x face's two triangles.
  {
    const idx = bagGeo.getIndex();
    if (idx) bagGeo.setIndex(Array.from(idx.array).slice(6));
  }
  geos.push(bagGeo);
  const bag = new THREE.Mesh(bagGeo, bagMat);
  bag.position.set(L.bag.at[0], 0.1, L.bag.at[1]);
  bag.rotation.y = L.bag.yaw;
  bag.castShadow = shadowsOn;
  bag.receiveShadow = true;
  root.add(bag);
  const hideSpots: HideSpot[] = [
    { id: 'tarp_tent', kind: 'cloth', pos: [(T.min[0] + T.max[0]) / 2, 0, T.min[1] - 0.17], radius: 0.18 },
    { id: 'under_pallet', kind: 'under', pos: [(PL.min[0] + PL.max[0]) / 2, 0, (PL.min[1] + PL.max[1]) / 2], radius: 0.3 },
    { id: 'paper_bag', kind: 'bag', pos: [L.bag.at[0], 0, L.bag.at[1]], radius: 0.14 },
  ];

  // ---- Wall lamps: a bracket, a cone shade and one point light each (off by day).
  const ironMat = kit.surface({ color: 0x20252c, roughness: 0.5, metalness: 0.6 });
  const hoodMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a2f37, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide }));
  const hoodGeo = new THREE.ConeGeometry(0.11, 0.09, 14, 1, true);
  const bulbGeo = new THREE.SphereGeometry(0.03, 10, 8);
  const armGeo = new THREE.BoxGeometry(0.02, 0.02, 0.22);
  geos.push(hoodGeo, bulbGeo, armGeo);
  for (const Lm of L.lamps) {
    const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: Lm.color, emissiveIntensity: 3 }));
    const g = new THREE.Group();
    g.position.set(Lm.pos[0], Lm.y, Lm.pos[1]);
    // Arms point out of the wall the lamp hangs on.
    g.rotation.y = Lm.dir === 1 ? 0 : Lm.dir === -1 ? Math.PI : Lm.dir === 2 ? -Math.PI / 2 : Math.PI / 2;
    const arm = new THREE.Mesh(armGeo, ironMat);
    arm.position.set(0, 0.06, 0.11);
    const hood = new THREE.Mesh(hoodGeo, hoodMat);
    hood.position.set(0, 0.0, 0.22);
    const bulb = new THREE.Mesh(bulbGeo, bulbMat);
    bulb.position.set(0, -0.03, 0.22);
    const light = new THREE.PointLight(Lm.color, Lm.intensity, Lm.distance, 1.6);
    light.position.set(0, -0.06, 0.22);
    light.name = Lm.id;
    arm.castShadow = shadowsOn;
    hood.castShadow = shadowsOn;
    g.add(arm, hood, bulb, light);
    root.add(g);
    practicals.push({ light, lightBase: Lm.intensity, material: bulbMat, emissiveBase: 3, minOn: 0 });
  }

  // ---- Small things (the small detail rule): Shiro's food bowl, a cracked flower pot, a broom, bottle caps, butts,
  // ginkgo leaves, claw marks on the cabinet, a cat sticker, the seeded street scatter between the boxes.
  const bowlGeo = new THREE.CylinderGeometry(0.075, 0.055, 0.045, 18, 1, true);
  const bowlBase = new THREE.CircleGeometry(0.055, 18);
  const potGeo = new THREE.CylinderGeometry(0.11, 0.08, 0.2, 14, 1, false);
  const broomGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.2, 8);
  const bristleGeo = new THREE.BoxGeometry(0.26, 0.12, 0.05);
  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12);
  geos.push(bowlGeo, bowlBase, potGeo, broomGeo, bristleGeo, capGeo);
  const bowlMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x9e3a32, roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide }));
  const potMat = kit.surface({ color: 0xa8603c, roughness: 0.85 });
  const woodPole = kit.surface({ color: 0x9a7a52, roughness: 0.7 });
  const bristle = kit.surface({ color: 0x8a7444, roughness: 0.95 });
  const metal = kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 });
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  put(bowlGeo, bowlMat, -3.2, 0.0225, -1.9);
  put(bowlBase, bowlMat, -3.2, 0.002, -1.9, -Math.PI / 2);
  put(potGeo, potMat, -5.15, 0.1, 3.6);
  colliders.push({ shape: 'cylinder', pos: [-5.15, 0.1, 3.6], halfHeight: 0.1, radius: 0.11, tag: 'pot', surface: 'concrete' });
  put(broomGeo, woodPole, 5.33, 0.6, 2.5, 0, 0, 0.12);
  put(bristleGeo, bristle, 5.26, 0.06, 2.5, 0, Math.PI / 2, 0);
  for (const [x, z] of [
    [-3.6, -2.1],
    [-1.2, -1.6],
    [0.9, -2.0],
    [3.1, 0.6],
    [-0.5, 2.6],
    [1.8, 3.1],
  ] as Array<[number, number]>)
    put(capGeo, metal, x, 0.005, z);
  const decals = new DecalBatch(12, [-hx, -hz]);
  const d = (id: string, x: number, y: number, z: number, yaw: number, scale: number, orient: DecalPlacement['orient'] = 'ground'): DecalPlacement => ({ id, pos: [x, y, z], yaw, scale, orient });
  decals.addAll([
    d('decal_ginkgo_leaves', -2.2, 0.002, -1.7, 0.4, 0.7),
    d('decal_ginkgo_leaves', 2.0, 0.002, 2.6, 2.1, 0.6),
    d('decal_cigarette_butts', 4.2, 0.002, -2.0, 0.8, 0.45),
    d('decal_grime_smudge', -4.8, 0.002, 1.2, 1.0, 0.9),
    d('decal_grime_smudge', 3.8, 0.002, 3.4, 2.4, 0.8),
    d('decal_bird_dropping_roof', 1.85, 0.002, -0.95, 0.3, 0.35),
    d('decal_scratch_claw_cat', -0.2, 0.002, 0.9, 1.2, 0.5),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);
  const propKit = new PropKit();
  const avoid = footprints().map((r) => ({ min: [r.min[0], r.min[1]] as [number, number], max: [r.max[0], r.max[1]] as [number, number] }));
  // The run lane stays clear (its speed check runs over it).
  avoid.push({ min: [-hx, -3.8], max: [hx, -2.4] });
  const scattered = splitScatter(scatter({ seed: 'shiro_lab', area: { min: [-hx + 0.2, -2.3], max: [hx - 0.2, hz - 0.2] }, theme: 'street', y: 0.0035, density: 0.9, avoid }));
  const propBuilt = new PropBatch(propKit, { cell: 12, origin: [-hx, -hz] }).placeAll(scattered.props.filter((p) => !p.id.startsWith('can_'))).build();
  root.add(propBuilt.group);

  const v = (p: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
  const mid = (b: R2, y: number): THREE.Vector3 => new THREE.Vector3((b.min[0] + b.max[0]) / 2, y, (b.min[1] + b.max[1]) / 2);
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v([-4.6, 0, 3.4]), yaw: Math.PI },
    shiro_start: { pos: v([L.lane.x0, 0, L.lane.z]), yaw: Math.PI / 2 },
    lane_end: { pos: v([L.lane.x1, 0, L.lane.z]), yaw: Math.PI / 2 },
    yard: { pos: v([0, 0, -1.6]), yaw: 0 },
    box_half: mid(L.boxHalf, L.boxHalf.h),
    box_one: mid(L.boxOne, L.boxOne.h),
    tower: mid(L.tower, L.tower.h),
    beam_mid: mid(L.beam, L.beam.h),
    perch: mid(L.perch, L.perch.h),
    gap_1: mid(L.gaps[0] as Box, 1.0),
    gap_2: mid(L.gaps[1] as Box, 1.0),
    gap_3: mid(L.gaps[2] as Box, 1.0),
    gap_floor: v([2.3, 0, 1.0]),
    cabinet_top: mid(C, C.h),
    pocket_mouth: v(cabinetGap().a),
    pocket_in: mid(inset(C, 0.15), 0),
    hide_tent: v(hideSpots[0]?.pos ?? [0, 0, 0]),
    hide_pallet: v(hideSpots[1]?.pos ?? [0, 0, 0]),
    hide_bag: v(hideSpots[2]?.pos ?? [0, 0, 0]),
    // P4-009: the hunt (mission SHIROLAB).
    rat_s: { pos: v(L.hunt.ratStart), yaw: 0 },
    goal_n: v(L.hunt.goal),
    shiro_den: { pos: v(L.hunt.den), yaw: Math.PI / 2 },
    exit_east: v(L.hunt.exitEast),
    exit_mid: v(L.hunt.exitMid),
    amb_east: { pos: v(L.hunt.ambEast), yaw: -Math.PI / 2 },
    amb_mid: { pos: v(L.hunt.ambMid), yaw: Math.PI },
    // P5-022: the food lure (mission CATLURELAB).
    lure_start: { pos: v(L.lure.start), yaw: -Math.PI / 2 },
    lure_throw: v(L.lure.throwAt),
    lure_post: { pos: v(L.lure.post), yaw: Math.PI },
    lure_lurk: { pos: v(L.lure.lurk), yaw: Math.PI },
    lure_goal: v(L.lure.goal),
    lure_scrap: v(L.lure.scrap),
  };

  return {
    id: 'shiro_lab',
    root,
    colliders,
    navSources: [],
    anchors,
    cameraPoses: {
      overview: { pos: [0.2, 3.4, -5.0], target: [0, 0.3, 0.2] },
      gaps: { pos: [1.2, 0.9, -1.2], target: [1.2, 0.8, 1.7] },
      beam: { pos: [-1.2, 0.6, -2.4], target: [-1.2, 0.9, -0.6] },
      lane: { pos: [0, 0.14, -2.0], target: [0, 0.2, -3.1] },
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 6, follow: true },
    groundY: 0,
    squeezeGaps,
    balanceLines,
    hideSpots,
    catNav: shiroLabNav(),
    catWalkers: [{ id: 'shiro', look: 'shiro', at: [L.lane.x0, 0, L.lane.z], yaw: Math.PI / 2 }],
    // A neutral reflection light and a cool grey rim: the street's neon environment tinted the white fur pink.
    env: 'interior',
    rim: { color: 0xaab4c4, scale: 0.8 },
    ...(day ? {} : { exposureBoost: 1.2 }),
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      openKit.dispose();
      propKit.dispose();
      propBuilt.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const shiroLab: RegionModule = {
  id: 'shiro_lab',
  build: (ctx, variant) => build(ctx, variant),
};
