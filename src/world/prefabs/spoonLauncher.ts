import type { BoxColliderDesc } from '../../physics/colliders';
import type { Vec3Tuple } from '../../core/events';
import type { Launcher } from '../../systems/launcher';
import type { PartBuilder } from './parts';

/**
 * Spoon launcher (P2-064, TECH.md "Traversal", Spring launcher): a big steel serving spoon on the edge of a wooden block,
 * its handle held down on the block by an old iron scale weight, the bowl sticking out over the edge. A rat that lands in the bowl
 * (or jumps standing in it) bends it down and the spoon flicks it up and on. Real size: the block 12 x 6 x 20 cm, the
 * spoon 34 cm long with a 9 x 13 cm bowl.
 *
 * Prefab space: the origin on the floor under the block's front top edge (the hinge), +z along the spoon toward the bowl
 * (the throw), +x the spoon's left. `buildSpoonBase` is what stays put (block, weight, the handle on the block),
 * `buildSpoonLever` the part past the edge in lever space (origin at the hinge), which the runtime flips about the hinge
 * when it fires (`world/launcherView.ts`). The prefab `spoon_launcher` is both at rest.
 */
export const SPOON_LAUNCHER = {
  block: { half: 0.06, h: 0.06, depth: 0.2 },
  /** An iron scale weight on the handle near its end: radius, height, a knob on top, centre z on the block. */
  weight: { r: 0.038, h: 0.048, knob: 0.012, z: -0.135 },
  /** The handle's end (z), its half widths at the end and at the neck, the neck's end (z), the bowl's half sizes, the steel's thickness. */
  spoon: { end: -0.19, halfEnd: 0.0095, halfNeck: 0.006, neck: 0.03, bowl: [0.045, 0.065] as [number, number], depth: 0.008, t: 0.003 },
  /** The pad: the bowl's flat bottom (half sizes across and along, its centre z and its top over the floor). */
  pad: { half: [0.04, 0.058] as [number, number], z: 0.095, top: 0.0555 },
  /** The throw (m) the course spoon gives. */
  throw: 0.8,
} as const;

const STEEL = 0xdfe3e8;
const WOOD = 0xe2bf8c;
const WOOD_END = 0xb08a5e;
const IRON = 0x5f6266;

/** The block, the weight and the spoon's handle on the block (prefab space). */
export function buildSpoonBase(b: PartBuilder): void {
  const S = SPOON_LAUNCHER;
  const B = S.block;
  const P = S.spoon;
  b.box('wood', WOOD, [B.half * 2, B.h, B.depth], { at: [0, B.h / 2, -B.depth / 2] });
  // End grain on the block's front face, a chipped corner and two nail heads on top (small detail at rat height).
  b.box('wood', WOOD_END, [B.half * 2 - 0.004, B.h - 0.004, 0.002], { at: [0, B.h / 2, 0.0005] });
  b.box('wood', 0x9a7650, [0.018, 0.012, 0.016], { at: [B.half - 0.006, B.h - 0.004, -0.012], rot: [0.5, 0.3, 0.4] });
  for (const x of [-0.035, 0.038]) b.cyl('metal', 0x7a7468, 0.0035, 0.0035, 0.0012, { at: [x, B.h + 0.0006, -0.06 + x * 0.3] }, 8);
  // An old iron scale weight on the handle's end, holding it down: a squat drum with a bevelled top and a lifting knob.
  const R = S.weight;
  const y0 = B.h + P.t;
  b.cyl('metal', IRON, R.r, R.r, R.h * 0.85, { at: [0.003, y0 + (R.h * 0.85) / 2, R.z] }, 18);
  b.cyl('metal', 0x6c7074, R.r * 0.82, R.r, R.h * 0.15, { at: [0.003, y0 + R.h * 0.925, R.z] }, 18);
  b.cyl('metal', 0x4c4f52, R.knob * 0.55, R.knob * 0.7, R.knob, { at: [0.003, y0 + R.h + R.knob / 2, R.z] }, 10);
  b.sphere('metal', 0x5a5d61, R.knob * 0.62, { at: [0.003, y0 + R.h + R.knob, R.z] }, 8);
  // The handle lies flat on the block from its rounded end to the edge, tapering to the neck.
  const len = -P.end;
  const mid = P.end / 2;
  const half = (P.halfEnd + P.halfNeck) / 2;
  b.box('metal', STEEL, [half * 2, P.t, len], { at: [0, B.h + P.t / 2, mid] });
  b.cyl('metal', STEEL, P.halfEnd, P.halfEnd, P.t, { at: [0, B.h + P.t / 2, P.end] }, 14);
  // A pressed ridge down the handle.
  b.box('metal', 0xc4c9cf, [0.003, 0.0008, len * 0.8], { at: [0, B.h + P.t + 0.0004, mid] });
}

// The bowl: a flat bottomed dish (lathe radius 1 is the rim, scaled to the bowl's half sizes). Outside from the bottom up,
// inside from the rim down (three's lathe faces).
const BOWL_OUT: Array<[number, number]> = [[0, -0.011], [0.55, -0.0108], [0.78, -0.009], [0.93, -0.005], [1.0, 0.0005]];
const BOWL_IN: Array<[number, number]> = [[1.0, 0.0005], [0.92, -0.003], [0.74, -0.0065], [0.55, -0.0079], [0, -0.008]];

/** The spoon past the block's edge, in lever space (origin at the hinge, the handle's top face at y = t). */
export function buildSpoonLever(b: PartBuilder): void {
  const P = SPOON_LAUNCHER.spoon;
  // The neck from the edge to the bowl, the steel's thickness under the hinge line.
  b.box('metal', STEEL, [P.halfNeck * 2, P.t, P.neck + 0.004], { at: [0, P.t / 2, (P.neck - 0.004) / 2] });
  const [hx, hz] = P.bowl;
  const at: Vec3Tuple = [0, P.t, P.neck + hz - 0.004];
  b.lathe('metal', STEEL, BOWL_OUT, { at, scale: [hx, 1, hz] }, 22);
  b.lathe('metal', 0xeef1f4, BOWL_IN, { at, scale: [hx * 0.985, 1, hz * 0.985] }, 22);
}

/**
 * A spoon launcher standing on the floor at `floor` (world m, the point under the hinge), the spoon along `yaw` (rad,
 * handle to bowl): its `Launcher` (pad, throw along the spoon) and the colliders the region adds (the block, the weight and
 * the bowl's pad, metal on top).
 */
export function spoonLauncherAt(id: string, floor: Vec3Tuple, yaw: number, o: { throw?: number } = {}): { launcher: Launcher; colliders: BoxColliderDesc[] } {
  const S = SPOON_LAUNCHER;
  const B = S.block;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const at = (along: number, y: number): [number, number, number] => [floor[0] + fx * along, floor[1] + y, floor[2] + fz * along];
  const P = S.pad;
  const launcher: Launcher = {
    id,
    kind: 'spoon',
    pad: at(P.z, P.top),
    half: [P.half[0], P.half[1]],
    dir: [fx, fz],
    throw: o.throw ?? S.throw,
    surface: 'metal',
    hinge: at(0, B.h),
    yaw,
  };
  const colliders: BoxColliderDesc[] = [
    { shape: 'box', pos: at(-B.depth / 2, B.h / 2), half: [B.half, B.h / 2, B.depth / 2], yaw, tag: `${id}_block`, surface: 'wood' },
    { shape: 'box', pos: at(S.weight.z, B.h + S.spoon.t + S.weight.h / 2), half: [S.weight.r, S.weight.h / 2, S.weight.r], yaw, tag: `${id}_weight`, surface: 'metal' },
    // The pad: the bowl's flat bottom, a thin slab under its top (the bowl hangs past the block's edge).
    { shape: 'box', pos: at(P.z, P.top - 0.004), half: [P.half[0], 0.004, P.half[1]], yaw, tag: `${id}_pad`, surface: 'metal' },
  ];
  return { launcher, colliders };
}
