import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { CrowdLane } from '../../systems/crowd';
import type { BuildContext, BuiltRegion, RegionModule, RegionVariant } from '../region';
import { SurfaceKit, tileOf, tiledBox } from '../prefabs/geom';
import { wallSconce } from '../prefabs/lamp';
import { PropBatch } from '../prefabs/batch';
import { DecalBatch } from '../prefabs/decals';
import { placementColliders } from '../prefabs/placement';
import { PropKit } from '../prefabs/propKit';
import { scatter, splitScatter } from '../prefabs/scatter';
import { testStreet } from './test_street';

/**
 * test_street_long (P4-013, a debug region, not in the story): test_street with its open end carried on as a long street, for
 * the tail and crowd labs (staged at dusk). Real meters, x east, z away from the shop wall:
 *
 *   street      the road (top y 0) from z 7.6 to the end wall at z 44, 12.4 m wide between two shop fronts (x +-6.2)
 *   sidewalks   1.55 m wide and 14 cm up along both fronts (x 4.5 to 6.05 and -6.05 to -4.5), a lighter curb lip
 *   doorways    two dark shop doorways in each front, near (z 9.5) and far (z 42.5): the pedestrian lanes start and end in them
 *   fronts      painted shutters and a door between plaster piers, a wall lamp every 18 m on each side (staggered)
 *   Mori        the tail route `tail_0` (z 8.5, the near end) to `tail_4` (z 42), down the road; Haru starts behind at `tail_rat`
 *   crowd lab   `crowd_walk` (in the east northbound lane), `crowd_lamp` (the lamp pool by the east lamp), `guard_post` (the officer)
 *
 * The four lanes (`tslLanes`): each sidewalk both ways, out of the near doorway to the far one and back. At dusk the labs put the
 * crowd on them (`region('crowd', {op: 'spawn'})`); by night six walkers are there from the load. Scenarios tail_lab, crowd_lab,
 * region_leak_test_street_long.
 */

export const TSL = {
  z0: 7.6,
  z1: 44,
  halfWidth: 6.2,
  walk: { x0: 4.5, x1: 6.05, top: 0.14 },
  doors: { near: 9.5, far: 42.5, half: 0.65, depth: 1.1 },
} as const;

/** Lane x offsets on a sidewalk (east side; the west side mirrors): outer (by the shops) and inner (by the curb). */
const LANE_X = { outer: 5.55, inner: 4.95 } as const;

/**
 * The pedestrian lanes: each sidewalk carries one lane each way, out of one doorway and into the other. Northbound walkers keep
 * to the shop side and leave the near doorway by its north half; southbound walkers keep to the curb side and leave the far
 * doorway by its north half, so the two lanes of a doorway never cross.
 */
export function tslLanes(): CrowdLane[] {
  const y = TSL.walk.top;
  const d = TSL.doors;
  const lane = (side: 1 | -1, north: boolean): CrowdLane => {
    const xi = side * (TSL.halfWidth + 0.55);
    if (north) {
      const x = side * LANE_X.outer;
      return { id: `${side > 0 ? 'east' : 'west'}_n`, points: [[xi, y, d.near + 0.2], [x, y, d.near + 0.8], [x, y, d.far - 0.8], [xi, y, d.far - 0.2]] };
    }
    const x = side * LANE_X.inner;
    return { id: `${side > 0 ? 'east' : 'west'}_s`, points: [[xi, y, d.far + 0.2], [x, y, d.far - 0.4], [x, y, d.near + 0.4], [xi, y, d.near - 0.2]] };
  };
  return [lane(1, true), lane(1, false), lane(-1, true), lane(-1, false)];
}

/** Colliders of the extension (the base street's open end barrier is taken out). */
export function tslColliders(): ColliderDesc[] {
  const c: ColliderDesc[] = [];
  const box = (tag: string, min: [number, number, number], max: [number, number, number], surface: ColliderDesc['surface'] = 'concrete'): void => {
    c.push(boxFromBounds(min, max, { tag, surface }));
  };
  const { z0, z1, halfWidth: hw, walk, doors } = TSL;
  box('tsl_road', [-hw, -0.3, z0], [hw, 0, z1]);
  for (const s of [1, -1] as const) {
    const xa = s > 0 ? walk.x0 : -walk.x1;
    const xb = s > 0 ? walk.x1 : -walk.x0;
    box('tsl_sidewalk', [xa, 0, z0], [xb, walk.top, z1]);
    // The front wall in three pieces round the two doorways, and each doorway's closed dark room behind.
    const wx0 = s > 0 ? hw - 0.15 : -hw - 0.15;
    const wx1 = wx0 + 0.3;
    let z = z0;
    for (const dz of [doors.near, doors.far]) {
      box('tsl_front', [wx0, 0, z], [wx1, 5, dz - doors.half]);
      box('tsl_front', [wx0, 2.3, dz - doors.half], [wx1, 5, dz + doors.half]);
      const rx0 = s > 0 ? wx1 : wx0 - doors.depth;
      const rx1 = s > 0 ? wx1 + doors.depth : wx0;
      box('tsl_doorway', [rx0, 0, dz - doors.half - 0.1], [rx1, 2.4, dz - doors.half]);
      box('tsl_doorway', [rx0, 0, dz + doors.half], [rx1, 2.4, dz + doors.half + 0.1]);
      box('tsl_doorway', s > 0 ? [rx1, 0, dz - doors.half] : [rx0 - 0.1, 0, dz - doors.half], s > 0 ? [rx1 + 0.1, 2.4, dz + doors.half] : [rx0, 2.4, dz + doors.half]);
      box('tsl_doorway_floor', [rx0, 0, dz - doors.half], [rx1, walk.top, dz + doors.half]);
      // The rat does not go in (the walkers have no collider: they step out of the dark).
      box('tsl_door_block', s > 0 ? [wx1, 0, dz - doors.half] : [wx0 - 0.05, 0, dz - doors.half], s > 0 ? [wx1 + 0.05, 2.3, dz + doors.half] : [wx0, 2.3, dz + doors.half]);
      z = dz + doors.half;
    }
    box('tsl_front', [wx0, 0, z], [wx1, 5, z1]);
  }
  box('tsl_end', [-hw - 0.15, 0, z1], [hw + 0.15, 5, z1 + 0.3]);
  return c;
}

async function build(ctx: BuildContext, look: RegionVariant): Promise<BuiltRegion> {
  const base = await testStreet.build(ctx, look);
  const kit = new SurfaceKit();
  const extra = new THREE.Group();
  extra.name = 'street_long';
  const { z0, z1, halfWidth: hw, walk, doors } = TSL;
  const len = z1 - z0;
  const zc = (z0 + z1) / 2;
  const add = (m: THREE.Mesh, cast = true, receive = true): THREE.Mesh => {
    m.castShadow = cast;
    m.receiveShadow = receive;
    extra.add(m);
    return m;
  };
  const slab = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, tile: number, cast = true): THREE.Mesh => {
    const m = new THREE.Mesh(tiledBox(w, h, d, tile), mat);
    m.position.set(x, y, z);
    return add(m, cast);
  };

  // Ground: the wet asphalt road carries on, the sidewalks and their lighter curb lips along both fronts.
  const asphalt = kit.surface({ texture: 'tex_asphalt_wet', tint: 0xb4bac4 });
  slab(hw * 2, 0.02, len, asphalt, 0, -0.01, zc, tileOf('tex_asphalt_wet'), false);
  const concrete = kit.surface({ texture: 'tex_concrete_wet' });
  const lip = kit.surface({ texture: 'tex_concrete_wet', tint: 0xb4b8bf, wet: { wetRoughness: 0.35, darken: 0.65, envBoost: 1.8 } });
  for (const s of [1, -1] as const) {
    const w = walk.x1 - walk.x0;
    slab(w, walk.top, len, concrete, s * (walk.x0 + w / 2), walk.top / 2, zc, tileOf('tex_concrete_wet'));
    slab(0.07, 0.04, len, lip, s * (walk.x0 + 0.035), walk.top - 0.02, zc, tileOf('tex_concrete_wet'));
  }

  // The shop fronts: plaster piers and a lintel band over a run of painted shutters, two dark doorways each side.
  const plaster = kit.surface({ texture: 'tex_concrete_soot', tint: 0xb8b0a4 });
  const shutterMat = kit.surface({ texture: 'tex_shutter_painted' });
  const metal = kit.surface({ texture: 'tex_corrugated_metal', tint: 0x9aa0a8 });
  const dark = kit.surface({ color: 0x07080b, roughness: 0.95 });
  const frame = kit.surface({ color: 0x2a2620, roughness: 0.6, metalness: 0.2 });
  const doorZ = [doors.near, doors.far];
  for (const s of [1, -1] as const) {
    const wx = s * hw;
    // The wall in pieces round the doorways (a lintel over each).
    let z = z0;
    for (const dz of doorZ) {
      const a = z;
      const b = dz - doors.half;
      slab(0.3, 5, b - a, plaster, wx, 2.5, (a + b) / 2, tileOf('tex_concrete_soot'));
      slab(0.3, 2.7, doors.half * 2, plaster, wx, 3.65, dz, tileOf('tex_concrete_soot'));
      // The doorway: a dark room (no light reaches in), a frame round the opening, a step at the sidewalk's height.
      const rx = wx + s * (0.15 + doors.depth / 2);
      slab(doors.depth, 2.4, doors.half * 2 + 0.2, dark, rx, 1.2, dz, 1, false);
      for (const e of [-1, 1] as const) slab(0.34, 2.32, 0.07, frame, wx, 1.16 + walk.top, dz + e * (doors.half + 0.02), 1);
      slab(0.34, 0.08, doors.half * 2 + 0.18, frame, wx, 2.32, dz, 1);
      z = dz + doors.half;
    }
    slab(0.3, 5, z1 - z, plaster, wx, 2.5, (z + z1) / 2, tileOf('tex_concrete_soot'));
    // Shutters between the doorways (proud of the wall face), each with a darker housing box over it.
    for (let zz = 12.4; zz < 40; zz += 4.2) {
      const face = wx - s * 0.17;
      slab(0.04, 2.3, 3.2, shutterMat, face, walk.top + 1.15, zz, tileOf('tex_shutter_painted'));
      slab(0.22, 0.3, 3.3, metal, wx - s * 0.24, walk.top + 2.45, zz, tileOf('tex_corrugated_metal'));
    }
  }
  // The end wall (brick) closes the street.
  const brick = kit.surface({ texture: 'tex_sewer_brick_wet' });
  slab(hw * 2 + 0.3, 5, 0.3, brick, 0, 2.5, z1 + 0.15, tileOf('tex_sewer_brick_wet'));

  // Wall lamps (the readability floor at dusk and night): in the gaps between the shutters, every 17 m each side, staggered.
  const practicals = [...(base.practicals ?? [])];
  const lampGeos: THREE.BufferGeometry[] = [];
  for (const [side, z] of [[1, 14.5], [-1, 22.9], [1, 31.3], [-1, 39.6]] as const) {
    const l = wallSconce(kit, { pos: [side * (hw - 0.17), 2.4, z], yaw: side > 0 ? -Math.PI / 2 : Math.PI / 2, intensity: 8, distance: 10, color: 0xffb061 });
    extra.add(l.group);
    practicals.push(...l.practicals);
    lampGeos.push(...l.geos);
  }

  // Small things at rat height along the tail route and the sidewalks (caps, butts, receipts, grime): one seeded scatter.
  const propKit = new PropKit();
  const patches = [
    { seed: 'tsl_road', min: [-0.6, 7.8] as [number, number], max: [3.6, 43.5] as [number, number] },
    { seed: 'tsl_walk_e', min: [walk.x0 + 0.1, 7.8] as [number, number], max: [walk.x1 - 0.1, 43.5] as [number, number], y: walk.top },
    { seed: 'tsl_walk_w', min: [-walk.x1 + 0.1, 7.8] as [number, number], max: [-walk.x0 - 0.1, 43.5] as [number, number], y: walk.top },
  ];
  const props = [];
  const decals = [];
  for (const p of patches) {
    const sc = splitScatter(scatter({ seed: p.seed, area: { min: p.min, max: p.max }, theme: 'street', y: (p.y ?? 0) + 0.0035, density: 0.9 }));
    props.push(...sc.props.filter((q) => placementColliders(q).length === 0));
    decals.push(...sc.decals);
  }
  // P7-104: the street straddles x 0: 12 m cells from its west edge keep each surface one mesh across and 3 along.
  const cells = { cell: 12, origin: [-6, 7.8] as [number, number] };
  const propBuilt = new PropBatch(propKit, cells).placeAll(props).build();
  extra.add(propBuilt.group);
  const decalBuilt = new DecalBatch(cells.cell, cells.origin).addAll(decals.map((d) => ({ id: d.id, pos: d.pos, yaw: d.yaw, scale: d.scale }))).build();
  extra.add(decalBuilt.group);

  base.root.add(extra);
  const anchors: BuiltRegion['anchors'] = { ...base.anchors };
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  // The tail route down the road (a gentle weave), Haru's start behind it, the crowd lab's spots.
  const route: Array<[number, number]> = [[1.6, 8.5], [2.3, 18], [1.3, 28], [2.1, 37], [1.7, 42]];
  route.forEach(([x, z], i) => {
    anchors[`tail_${i}`] = { pos: v(x, 0, z), yaw: 0 };
  });
  anchors['tail_rat'] = { pos: v(1.6, 0, 1.6), yaw: 0 };
  anchors['tail_front'] = { pos: v(1.6, 0, 13.2), yaw: Math.PI };
  // The crowd lab: Haru on the road by the east sidewalk, in the northbound lane (the kick), in the lamp pool by the east lamp at
  // z 14.5 (the shriek), the officer's post on the road 3.3 m off with his back to the sidewalk.
  anchors['crowd_rat'] = { pos: v(2.6, 0, 16), yaw: Math.PI / 2 };
  anchors['crowd_walk'] = { pos: v(5.5, walk.top, 20.5), yaw: Math.PI };
  anchors['crowd_lamp'] = { pos: v(5.15, walk.top, 12.4), yaw: 0 };
  anchors['guard_post'] = { pos: v(1.9, 0, 14.6), yaw: -Math.PI / 2 };
  const baseDispose = base.dispose;
  return {
    ...base,
    id: 'test_street_long',
    colliders: [...base.colliders.filter((c) => c.tag !== 'barrier_front'), ...tslColliders()],
    practicals,
    anchors,
    // At dusk the labs stage their own crowd; by night the street has six walkers from the load (the leak check covers them).
    crowd: { lanes: tslLanes(), seed: 'test_street_long', ...(look.time === 'night' ? { count: 6 } : {}) },
    // At dusk the long canyon's floor sees little sky: the frame a third brighter (render only, like the back alley's dusk; the
    // light gem and the AI never read it).
    look: { ...(base.look ?? {}), times: { ...(base.look?.times ?? {}), dusk: { ...(base.look?.times?.dusk ?? {}), exposureScale: 1.35 } } },
    shadow: { center: new THREE.Vector3(0, 0, 4), halfSize: 6, follow: true },
    dispose: () => {
      baseDispose();
      propBuilt.dispose();
      decalBuilt.dispose();
      propKit.dispose();
      lampGeos.forEach((g) => g.dispose());
      kit.dispose();
    },
  };
}

export const testStreetLong: RegionModule = {
  id: 'test_street_long',
  build: (ctx, look) => build(ctx, look),
};
