import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { SqueezeGap } from '../../systems/squeeze';
import type { BuildContext, BuiltRegion, RegionModule, RegionVariant } from '../region';
import { SurfaceKit, tileOf, tiledBox } from '../prefabs/geom';
import { wallSconce } from '../prefabs/lamp';
import { PropBatch } from '../prefabs/batch';
import { PropKit } from '../prefabs/propKit';
import { DEN_PREFABS } from './den/props';
import { testStreet } from './test_street';

/**
 * test_street_pups (P3-016, a debug region, not in the story): test_street with a group escort course in its east half,
 * where the street is open road (x 1.5 to 6, no clutter). Real meters, x east, z toward the open end of the street:
 *
 *   nests        four receipt nests in a row at the front east (`PUP_NESTS`, z 7.15), Haru's start `pup_start` in front
 *   leg 1        south along x 5.0 from z 6.6 to the board (3.6 m)
 *   board        a sodden plank on edge across the east road at z 2.9 (x 3.4 to the east wall), 32 cm tall, with a 9 cm by
 *                12 cm notch at x 5.0 at the bottom: the squeeze gap `board_notch`. Pups cannot hop it (over 0.15 m).
 *   leg 2        on south to z 2.2, then west along z 2.2 to x -2.3 (7.3 m, north of the cans)
 *   leg 3        south along x -2.3 to z -1.9 (4.1 m, west of the gutter pit), toward the lit back wall and its signs
 *
 * Two wall lamps on the east wall light the front half (the street's own lamps light the back); a brick wall closes the
 * street's open end at z 7.6 (its collider is the street's barrier). Scenario pup_group.
 */

export const PUP_COURSE = {
  start: [5.0, 0, 6.6] as [number, number, number],
  board: { x0: 3.4, x1: 6.05, z0: 2.82, z1: 2.98, h: 0.32, slotX: 5.0, slotHalf: 0.06, slotH: 0.09 },
  corner1: [5.0, 0, 2.2] as [number, number, number],
  corner2: [-2.3, 0, 2.2] as [number, number, number],
  end: [-2.3, 0, -1.9] as [number, number, number],
} as const;

/** The four nests (feet of each pup), in a row 0.55 m in front of Haru's start. */
export const PUP_NESTS: Array<{ id: string; at: [number, number, number]; yaw: number }> = [0, 1, 2, 3].map((i) => ({
  id: `pup${i + 1}`,
  at: [4.4 + i * 0.4, 0.012, 7.15],
  yaw: Math.PI + (i - 1.5) * 0.25,
}));

export const BOARD_NOTCH: SqueezeGap = {
  id: 'board_notch',
  a: [PUP_COURSE.board.slotX, 0, PUP_COURSE.board.z1 + 0.04],
  b: [PUP_COURSE.board.slotX, 0, PUP_COURSE.board.z0 - 0.04],
  height: PUP_COURSE.board.slotH,
  width: PUP_COURSE.board.slotHalf * 2,
};

/** The board's colliders: either side of the notch, and the board over it. */
export function boardColliders(): ColliderDesc[] {
  const b = PUP_COURSE.board;
  const l = b.slotX - b.slotHalf;
  const r = b.slotX + b.slotHalf;
  return [
    boxFromBounds([b.x0, 0, b.z0], [l, b.h, b.z1], { tag: 'pup_board', surface: 'wood' }),
    boxFromBounds([r, 0, b.z0], [b.x1, b.h, b.z1], { tag: 'pup_board', surface: 'wood' }),
    boxFromBounds([l, b.slotH, b.z0], [r, b.h, b.z1], { tag: 'pup_board', surface: 'wood' }),
  ];
}

async function build(ctx: BuildContext, look: RegionVariant): Promise<BuiltRegion> {
  const base = await testStreet.build(ctx, look);
  const kit = new SurfaceKit();
  const extra = new THREE.Group();
  extra.name = 'pup_course';
  const b = PUP_COURSE.board;
  // The board: three boxes of one sodden plank (the notch is the gap under the middle one).
  const plank = kit.surface({ texture: 'tex_plank_sodden', tint: 0xd8cbb8 });
  const tile = tileOf('tex_plank_sodden');
  const part = (x0: number, x1: number, y0: number, y1: number): void => {
    const g = tiledBox(x1 - x0, y1 - y0, b.z1 - b.z0, tile);
    const m = new THREE.Mesh(g, plank);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (b.z0 + b.z1) / 2);
    m.castShadow = true;
    m.receiveShadow = true;
    extra.add(m);
  };
  part(b.x0, b.slotX - b.slotHalf, 0, b.h);
  part(b.slotX + b.slotHalf, b.x1, 0, b.h);
  part(b.slotX - b.slotHalf, b.slotX + b.slotHalf, b.slotH, b.h);
  // Two bricks propping the board (small detail at rat height).
  const brick = kit.surface({ texture: 'tex_sewer_brick_wet', tint: 0xb06a50 });
  for (const [x, z, yaw] of [[3.9, 3.08, 0.2], [5.65, 2.72, -0.15]] as const) {
    const g = tiledBox(0.21, 0.06, 0.1, 0.25);
    const m = new THREE.Mesh(g, brick);
    m.position.set(x, 0.03, z);
    m.rotation.y = yaw;
    m.castShadow = true;
    m.receiveShadow = true;
    extra.add(m);
  }
  // A brick wall closes the street's open end behind the nests (the course is looked at from every side).
  const endBrick = kit.surface({ texture: 'tex_sewer_brick_wet' });
  const endWall = new THREE.Mesh(tiledBox(12.7, 5, 0.3, tileOf('tex_sewer_brick_wet')), endBrick);
  endWall.position.set(0, 2.5, 7.75);
  endWall.castShadow = true;
  endWall.receiveShadow = true;
  extra.add(endWall);
  // The pups' receipt nests (the den's prefab).
  const propKit = new PropKit().register(DEN_PREFABS.filter((d) => d.id === 'den_nest'));
  const nests = new PropBatch(propKit)
    .placeAll(PUP_NESTS.map((n, i) => ({ id: 'den_nest', pos: [n.at[0], 0, n.at[2]] as [number, number, number], yaw: i * 1.7, scale: 0.55, tint: i % 2 === 1 ? 0xe8dccc : 0xffffff })))
    .build();
  extra.add(nests.group);
  // Wall lamps on the east wall over the course's front half (the readability floor at night).
  const practicals = [...(base.practicals ?? [])];
  for (const z of [6.2, 3.4]) {
    const l = wallSconce(kit, { pos: [6.04, 1.5, z], yaw: -Math.PI / 2, intensity: 4.5, distance: 7, color: 0xffb061 });
    extra.add(l.group);
    practicals.push(...l.practicals);
  }
  base.root.add(extra);
  const baseDispose = base.dispose;
  return {
    ...base,
    id: 'test_street_pups',
    colliders: [...base.colliders, ...boardColliders()],
    squeezeGaps: [...(base.squeezeGaps ?? []), BOARD_NOTCH],
    practicals,
    anchors: {
      ...base.anchors,
      pup_start: { pos: new THREE.Vector3(...PUP_COURSE.start), yaw: Math.PI },
      // The nests (debug `region('pupLine', {op: 'spawn'})` puts the pups on `pup_nest_<n>` when a region has them).
      ...Object.fromEntries(PUP_NESTS.map((n, i) => [`pup_nest_${i + 1}`, { pos: new THREE.Vector3(...n.at), yaw: n.yaw }])),
    },
    shadow: { center: new THREE.Vector3(1.5, 0, 2.0), halfSize: 6, follow: true },
    // The base disposes every mesh geometry under its root (the board, bricks and lamps are under it too).
    dispose: () => {
      baseDispose();
      nests.dispose();
      propKit.dispose();
      kit.dispose();
    },
  };
}

export const testStreetPups: RegionModule = {
  id: 'test_street_pups',
  build: (ctx, look) => build(ctx, look),
};
