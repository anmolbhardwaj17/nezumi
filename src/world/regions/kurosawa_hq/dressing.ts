import * as THREE from 'three';
import type { ColliderDesc } from '../../../physics/colliders';
import type { DecalPlacement } from '../../prefabs/decals';
import type { PartBuilder, V3 } from '../../prefabs/parts';
import type { Placement } from '../../prefabs/placement';
import type { PuddleSpot } from '../../../render/puddle';
import { acUnit } from '../back_alley/props';
import { AC_UNIT, GAP, PARAPET, ROOF } from './layout';

/**
 * P7-287 the Kurosawa roof's edges (docs/environment_audit.md, Kurosawa row 19: "one plain red lit slab, no grit, puddle
 * detail or edge debris"; open by design for the boss). Everything sits along the parapets, out of the fight's floor:
 *   - storm water pooled at the parapets' feet (`decal_roof_puddle_storm`) and the typhoon's debris blown against them,
 *     most of it on the east (downwind) side (`decal_storm_debris_scatter`), a few leaves, scraps and a crushed can with it;
 *   - two cable runs clipped to the parapets' inner faces: the AC's feed along the east parapet from the far corner to the
 *     gap's north stub, where it goes over the top and down the wall to the frame; and an old feed along the south parapet
 *     from the west corner that goes over the parapet top behind the tank;
 *   - an old AC condenser on two blocks in the far (north east) corner (`AC_UNIT`, the shared `acUnit` build; `arena.ts`
 *     blocks it), its insulated refrigerant pair up and over the north parapet, grime under it.
 * The cables and the unit are parts of the roof's PartBuilder (bake targets with the rest); the unit's collider is the
 * only new solid. `dressing.test` keeps everything off the slick, the fall lane, the routes and the arena spots.
 */

/** A small hash in 0..1 (no Math.random in game code). */
const hash = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** The parapets' inner faces. */
export const FACE = { w: ROOF.x0 + PARAPET.t, e: ROOF.x1 - PARAPET.t, s: ROOF.z0 + PARAPET.t, n: ROOF.z1 - PARAPET.t } as const;
/** The cable runs: height on the parapet face, how far off it, the clip spacing. */
export const CABLE = { y: 0.13, off: 0.011, r: 0.007, clip: 0.45, south: { x0: 0.6, x1: 12.95 }, east: { z0: GAP.z1 + 0.18, z1: AC_UNIT.z0 + 0.12 } } as const;

/** A straight piece of round cable (or lagged pipe) from `a` to `c`. */
function rod(b: PartBuilder, mat: 'rubber' | 'cloth', color: number, a: V3, c: V3, r: number, seg = 6): void {
  const d = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
  const len = d.length();
  if (len < 1e-4) return;
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  b.cyl(mat, color, r, r, len, { at: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2], rot: [e.x, e.y, e.z] }, seg);
}

/**
 * Wall cable along a run of points (straight legs, a small ball at each bend), its clips every `CABLE.clip` m on the level
 * legs. `out` is the unit normal off the wall (x, z): the clips sit flat on the wall.
 */
function cableRun(b: PartBuilder, pts: V3[], color: number, clipColor: number, out: [number, number], mat: 'rubber' | 'cloth' = 'rubber', r: number = CABLE.r): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as V3;
    const c = pts[i + 1] as V3;
    rod(b, mat, color, a, c, r);
    if (i > 0) b.sphere(mat, color, r, { at: a }, 6);
    const len = Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    if (Math.abs(c[1] - a[1]) > 0.005 || len < CABLE.clip) continue;
    const [ox, oz] = out;
    for (let d = CABLE.clip / 2; d < len; d += CABLE.clip) {
      const t = d / len;
      const p: V3 = [a[0] + (c[0] - a[0]) * t - ox * (CABLE.off - 0.01), a[1], a[2] + (c[2] - a[2]) * t - oz * (CABLE.off - 0.01)];
      b.box('metal', clipColor, [ox !== 0 ? 0.02 : 0.012, 0.022, oz !== 0 ? 0.02 : 0.012], { at: p });
    }
  }
}

export function dressRoofParts(b: PartBuilder, colliders: ColliderDesc[]): void {
  const y = CABLE.y;
  // ---- The south run: from the west corner along the south parapet, up and over its top behind the tank.
  {
    const z = FACE.s + CABLE.off;
    const { x0, x1 } = CABLE.south;
    const top = PARAPET.h + 0.018 + CABLE.r;
    cableRun(b, [[x0, y, z], [x1, y, z], [x1 + 0.05, top - 0.01, z], [x1 + 0.08, top, ROOF.z0 + PARAPET.t / 2], [x1 + 0.1, top - 0.02, ROOF.z0 - 0.03], [x1 + 0.1, -0.3, ROOF.z0 - 0.035]], 0x1c1e20, 0x6a6e72, [0, 1]);
    // Its west end comes up out of a small junction box at the corner.
    b.box('enamel', 0x6a7074, [0.12, 0.14, 0.06], { at: [x0 - 0.08, 0.12, FACE.s + 0.03] });
    b.box('paint', 0x5a6064, [0.13, 0.012, 0.065], { at: [x0 - 0.08, 0.195, FACE.s + 0.032] });
  }
  // ---- The east run: the AC's feed from the far corner south along the east parapet, over the top at the gap's north stub
  // and down the outside to the frame.
  {
    const x = FACE.e - CABLE.off;
    const { z0, z1 } = CABLE.east;
    const top = PARAPET.h + 0.018 + CABLE.r;
    cableRun(b, [[AC_UNIT.x1 + 0.01, 0.2, AC_UNIT.z0 + 0.16], [x - 0.02, y, z1 + 0.04], [x, y, z1], [x, y, z0], [x, top - 0.01, z0 - 0.04], [ROOF.x1 - PARAPET.t / 2, top, z0 - 0.06], [ROOF.x1 + 0.03, top - 0.02, z0 - 0.06], [ROOF.x1 + 0.035, -1.2, z0 - 0.06]], 0x202224, 0x6a6e72, [-1, 0]);
  }
  // ---- The AC condenser: the alley's unit (old: rust as paint, a lite grille), facing south, coil to the east.
  {
    const A = AC_UNIT;
    const h = A.top - 0.1;
    b.group({ at: [(A.x0 + A.x1) / 2, 0, A.z1], rot: [0, Math.PI, 0] }, () => acUnit(b, h, -1, { blocks: true, seed: 5, rust: 'paint', lite: true, depth: A.z1 - A.z0 }));
    // Its refrigerant pair in grey lagging, out of the west side, up and over the north parapet.
    const px = A.x0 + 0.04;
    for (const [dz, r, c] of [[0.06, 0.017, 0xb8b4a8], [0.11, 0.013, 0xa8a498]] as const) {
      const z = A.z1 - dz;
      const over = PARAPET.h + 0.018 + 0.02;
      cableRun(b, [[px, 0.22, z], [px - 0.1, 0.24, z], [px - 0.14, over, z], [px - 0.14, over, ROOF.z1 + 0.04], [px - 0.14, -0.4, ROOF.z1 + 0.04]], c, 0, [0, -1], 'cloth', r);
    }
    // Rust weeping from the lid's seam, a brown stain on the blocks.
    for (let k = 0; k < 4; k++) b.box('paint', 0x6a4430, [0.012 + hash(k, 2) * 0.01, 0.06 + hash(k, 5) * 0.1, 0.002], { at: [A.x0 + 0.12 + k * 0.18, A.top - 0.06 - hash(k, 9) * 0.05, A.z0 - 0.0015] });
    colliders.push({ shape: 'box', pos: [(A.x0 + A.x1) / 2, A.top / 2, (A.z0 + A.z1) / 2], half: [(A.x1 - A.x0) / 2, A.top / 2, (A.z1 - A.z0) / 2], tag: 'ac_unit', surface: 'metal' });
  }
}

/** The typhoon's litter against the parapets (library smalls, no colliders): mostly downwind, on the east side. */
export const ROOF_EDGE_SMALLS: readonly Placement[] = (() => {
  const out: Placement[] = [];
  const add = (id: string, x: number, z: number, yaw: number): void => void out.push({ id, pos: [x, 0, z], yaw });
  // East parapet, north of the gap (the wind piles it here).
  for (const [k, z] of [5.2, 6.1, 7.4, 8.3, 10.6, 11.8, 13.1, 14.3].entries()) add(k % 3 === 0 ? 'leaf_dry' : k % 3 === 1 ? 'paper_scrap' : 'leaf_dry', FACE.e - 0.08 - hash(k, 1) * 0.18, z, hash(k, 3) * 6);
  add('can_crushed', FACE.e - 0.16, 9.1, 0.7);
  add('leaf_dry', FACE.e - 0.3, 12.4, 2.1);
  // North parapet, either side of the plant.
  for (const [k, x] of [6.4, 7.6, 13.8, 16.6].entries()) add(k % 2 ? 'leaf_dry' : 'paper_scrap', x, FACE.n - 0.1 - hash(k, 7) * 0.12, hash(k, 11) * 6);
  // South parapet (behind the tank too), and the west parapet.
  for (const [k, x] of [2.2, 4.4, 8.8, 10.3, 13.7, 14.5, 15.2, 16.0].entries()) add(k % 2 ? 'paper_scrap' : 'leaf_dry', x, FACE.s + 0.1 + hash(k, 13) * 0.12, hash(k, 17) * 6);
  add('can_crushed', 14.9, FACE.s + 0.14, 2.3);
  for (const [k, z] of [2.4, 11.0, 13.6].entries()) add('leaf_dry', FACE.w + 0.1 + hash(k, 19) * 0.12, z, hash(k, 23) * 6);
  return out;
})();

/** Two real (reflecting) puddles at the parapets' feet the roof's views see: behind the tank and by the north parapet. */
export const ROOF_EDGE_PUDDLES: readonly PuddleSpot[] = [
  { x: 14.5, z: FACE.s + 0.32, rx: 0.75, rz: 0.24, seed: 8.3, yaw: 0.05 },
  { x: 16.3, z: FACE.n - 0.3, rx: 0.65, rz: 0.22, seed: 9.6, yaw: -0.08 },
];

/** Water pooled at the parapets' feet, debris piled against them (east heaviest), grime under the AC. */
export const ROOF_EDGE_DECALS: readonly DecalPlacement[] = (() => {
  const g = (id: string, x: number, z: number, yaw: number, scale: number, o: { opacity?: number; tint?: number } = {}): DecalPlacement => ({ id, pos: [x, 0.003, z], yaw, scale, orient: 'ground', ...o });
  return [
    // Puddles along the foot of each parapet (the roof drains to its edges).
    g('decal_roof_puddle_storm', FACE.w + 0.45, 3.4, 1.6, 1.1, { opacity: 0.7 }),
    g('decal_roof_puddle_storm', FACE.w + 0.4, 13.2, 1.4, 1.0, { opacity: 0.7 }),
    g('decal_roof_puddle_storm', 7.4, FACE.s + 0.45, 0.1, 1.2, { opacity: 0.7 }),
    g('decal_roof_puddle_storm', 11.6, FACE.s + 0.4, 3.0, 1.0, { opacity: 0.65 }),
    g('decal_roof_puddle_storm', 7.2, FACE.n - 0.42, 0.2, 1.1, { opacity: 0.7 }),
    g('decal_roof_puddle_storm', 15.4, FACE.n - 0.45, 2.9, 1.0, { opacity: 0.65 }),
    g('decal_roof_puddle_storm', FACE.e - 0.42, 7.0, 1.5, 1.1, { opacity: 0.7 }),
    g('decal_roof_puddle_storm', FACE.e - 0.4, 12.2, 1.7, 1.0, { opacity: 0.7 }),
    // Debris: the east side, downwind, heaviest; a little in the other corners.
    g('decal_storm_debris_scatter', FACE.e - 0.35, 5.6, 1.5, 1.2, { opacity: 0.85 }),
    g('decal_storm_debris_scatter', FACE.e - 0.3, 8.9, 1.7, 1.3, { opacity: 0.85 }),
    g('decal_storm_debris_scatter', FACE.e - 0.35, 11.0, 1.3, 1.1, { opacity: 0.8 }),
    g('decal_storm_debris_scatter', FACE.e - 0.4, 14.2, 1.6, 1.2, { opacity: 0.85 }),
    g('decal_storm_debris_scatter', 16.6, FACE.n - 0.35, 0.1, 1.1, { opacity: 0.8 }),
    g('decal_storm_debris_scatter', 9.6, FACE.s + 0.35, 3.1, 1.1, { opacity: 0.8 }),
    g('decal_storm_debris_scatter', 14.4, FACE.s + 0.35, 3.0, 1.1, { opacity: 0.85 }),
    g('decal_roof_puddle_storm', 16.4, FACE.s + 0.42, 0.3, 0.9, { opacity: 0.7 }),
    g('decal_storm_debris_scatter', FACE.w + 0.35, 11.4, 1.5, 1.0, { opacity: 0.75 }),
    g('decal_grime_smudge', (AC_UNIT.x0 + AC_UNIT.x1) / 2, AC_UNIT.z0 - 0.1, 0.4, 1.2, { opacity: 0.55 }),
  ];
})();

/** Floor footprints (x, z rects) of the dressing's floor pieces and decals, for the fight and route checks. */
export function dressFootprints(): Array<{ id: string; min: [number, number]; max: [number, number] }> {
  const out: Array<{ id: string; min: [number, number]; max: [number, number] }> = [{ id: 'ac_unit', min: [AC_UNIT.x0, AC_UNIT.z0], max: [AC_UNIT.x1, AC_UNIT.z1] }];
  for (const p of ROOF_EDGE_PUDDLES) out.push({ id: 'puddle', min: [p.x - p.rx, Math.max(FACE.s, p.z - p.rx)], max: [p.x + p.rx, Math.min(FACE.n, p.z + p.rx)] });
  for (const s of ROOF_EDGE_SMALLS) out.push({ id: s.id, min: [s.pos[0] - 0.08, s.pos[2] - 0.08], max: [s.pos[0] + 0.08, s.pos[2] + 0.08] });
  // The decals' art sizes (materials.json); the part under a parapet is hidden in it, so a footprint ends at the faces.
  const art: Record<string, number> = { decal_storm_debris_scatter: 1.2, decal_roof_puddle_storm: 1.0, decal_grime_smudge: 0.6 };
  for (const d of ROOF_EDGE_DECALS) {
    const r = 0.5 * (art[d.id] ?? 1) * (d.scale ?? 1);
    out.push({ id: d.id, min: [Math.max(FACE.w, d.pos[0] - r), Math.max(FACE.s, d.pos[2] - r)], max: [Math.min(FACE.e, d.pos[0] + r), Math.min(FACE.n, d.pos[2] + r)] });
  }
  return out;
}
