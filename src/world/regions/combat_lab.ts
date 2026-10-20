import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { SqueezeGap } from '../../systems/squeeze';
import type { Practical } from '../../render/materials';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { holedSlab, openingShape, OPENING_PREFABS } from '../prefabs/openings';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';

/**
 * combat_lab (P3-014, a debug region, not in the story): where the Dobu-kai rival rats are fought and tested. A storeroom
 * under the railway, 7 x 7 m, real meters, x east, z north, the floor at y 0 (oily concrete, loud):
 *
 *   arena        the open middle, 3.2 m across with nothing in it (`arena`, the fight spot; Haru starts at `start`, 1.6 m
 *                south of it facing north); four stand lamps light it bright for a fight (the readability floor)
 *   crates       a plastic crate stack west (0.42 m), a cardboard box east (0.4 m), a wooden crate south west (0.45 m):
 *                all above the Dobu-kai's 0.25 m hop, so they are walls to a rival and cover to Haru
 *   pocket       a closed pocket in the north east behind a 0.5 m brick partition (z 2.2) with one gnawed squeeze slot
 *                (`pocket_gap`, 9 cm by 12 cm, at x 2.3): Haru crawls in, a Dobu-kai rat is too big and loses him there.
 *                `gap_run` is a chase start 1.4 m south of the slot, `pocket_in` is inside.
 *
 * Scenarios combat_lab_1v1, combat_lab_1v3, combat_lab_still, combat_lab_gap and the telegraph sequences
 * (`harness/verify/scripts/combat_lab.js`); grunts are spawned by `region('rivals', {op: 'spawn'})`, never by the region.
 */
export const COMBAT_LAB = {
  half: 3.5,
  wallHeight: 2.2,
  arena: [0, 0, 0.2] as [number, number, number],
  start: [0, 0, -1.4] as [number, number, number],
  crates: [
    { id: 'crate_stack', min: [-3.1, 0.6] as [number, number], max: [-2.5, 1.05] as [number, number], h: 0.42, tex: 'tex_plastic_crate' as const, tint: 0x9fb4c8, surface: 'wood' as const },
    { id: 'crate_box', min: [2.4, -1.1] as [number, number], max: [2.95, -0.55] as [number, number], h: 0.4, tex: 'tex_cardboard' as const, tint: 0xffffff, surface: 'cardboard' as const },
    { id: 'crate_wood', min: [-2.6, -2.75] as [number, number], max: [-2.0, -2.2] as [number, number], h: 0.45, tex: 'tex_wood_old' as const, tint: 0xd9b48a, surface: 'wood' as const },
  ],
  /** The pocket partition (z of its south face), the slot. */
  pocket: { x0: 1.4, z: 2.2, wall: 0.18, h: 0.5, gapX: 2.3, gapHalf: 0.06, gapH: 0.09 },
  lamps: [
    { id: 'lamp_sw', pos: [-1.9, -1.7] as [number, number], height: 1.1, intensity: 7, distance: 4.6, color: 0xffc27a },
    { id: 'lamp_se', pos: [1.9, -1.7] as [number, number], height: 1.1, intensity: 7, distance: 4.6, color: 0xffc27a },
    { id: 'lamp_nw', pos: [-1.9, 1.9] as [number, number], height: 1.1, intensity: 6, distance: 4.4, color: 0xffd09a },
    { id: 'lamp_ne', pos: [1.85, 1.3] as [number, number], height: 1.1, intensity: 6, distance: 4.4, color: 0xffd09a },
  ],
} as const;

/** The pocket's squeeze slot: mouths 4 cm outside each face (P2-048 rule). */
export function pocketGap(): SqueezeGap {
  const P = COMBAT_LAB.pocket;
  return { id: 'pocket_gap', a: [P.gapX, 0, P.z - 0.04], b: [P.gapX, 0, P.z + P.wall + 0.04], height: P.gapH, width: P.gapHalf * 2 };
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'combat_lab';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const H = COMBAT_LAB.half;
  const W = COMBAT_LAB.wallHeight;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; hidden?: boolean; collider?: boolean } = {}): void => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    if (o.hidden) return;
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    root.add(m);
  };

  const floorMat = kit.surface({ texture: 'tex_concrete_oily', wet: false });
  const wallMat = kit.surface({ texture: 'tex_brick_railway', wet: false });
  box([-H, -0.3, -H], [H, 0, H], floorMat, 'floor', 'concrete', { cast: false });
  box([-H - 0.12, 0, -H - 0.12], [H + 0.12, W, -H], wallMat, 'wall_s', 'concrete', { cast: false });
  box([-H - 0.12, 0, H], [H + 0.12, W, H + 0.12], wallMat, 'wall_n', 'concrete', { cast: false });
  box([-H - 0.12, 0, -H], [-H, W, H], wallMat, 'wall_w', 'concrete', { cast: false });
  box([H, 0, -H], [H + 0.12, W, H], wallMat, 'wall_e', 'concrete', { cast: false });
  // A sooty concrete ceiling (a storeroom under the railway) and two steel beams under it.
  box([-H - 0.12, W, -H - 0.12], [H + 0.12, W + 0.15, H + 0.12], kit.surface({ texture: 'tex_concrete_soot', wet: false }), 'ceiling', 'concrete', { cast: false });
  const beam = kit.surface({ texture: 'tex_steel_girder', wet: false });
  for (const x of [-1.2, 1.2]) box([x - 0.08, W - 0.18, -H], [x + 0.08, W, H], beam, 'beam', 'metal', { cast: false, collider: false });

  for (const c of COMBAT_LAB.crates) {
    const mat = kit.surface({ texture: c.tex, wet: false, tint: c.tint });
    box([c.min[0], 0, c.min[1]], [c.max[0], c.h, c.max[1]], mat, c.id, c.surface);
  }

  // The pocket: a brick partition along z 2.2 from x0 to the east wall with the gnawed slot, and a side wall down x0. The
  // visible partition is one slab seen from the arena (facing -z: s runs along -x) with the gnawed outline cut through it.
  const P = COMBAT_LAB.pocket;
  const brick = kit.surface({ texture: 'tex_brick_railway', wet: false, tint: 0xd8c8b8 });
  const z1 = P.z + P.wall;
  box([P.x0, 0, P.z], [P.gapX - P.gapHalf, P.h, z1], brick, 'pocket_w1', 'concrete', { hidden: true });
  box([P.gapX + P.gapHalf, 0, P.z], [H, P.h, z1], brick, 'pocket_w2', 'concrete', { hidden: true });
  box([P.gapX - P.gapHalf, P.gapH, P.z], [P.gapX + P.gapHalf, P.h, z1], brick, 'pocket_lintel', 'concrete', { hidden: true });
  const slab = holedSlab({ facing: '-z', face: P.z, s0: -H, s1: -P.x0, t0: -0.03, t1: P.h, depth: P.wall, tile: tileForMaterial(brick), holes: [{ s: -P.gapX, t: 0, outline: openingShape('open_hole_partition').cut }] });
  geos.push(slab);
  const partition = new THREE.Mesh(slab, brick);
  partition.castShadow = true;
  partition.receiveShadow = true;
  root.add(partition);
  const openKit = new PropKit().register(OPENING_PREFABS);
  const hole = openKit.object('open_hole_partition');
  hole.position.set(P.gapX, 0, P.z);
  hole.rotation.y = Math.PI;
  root.add(hole);
  box([P.x0 - P.wall, 0, P.z], [P.x0, P.h, H], brick, 'pocket_w3', 'concrete');
  const squeezeGaps: SqueezeGap[] = [pocketGap()];

  // ---- Lamps: a stand lamp with a hood, one point light each.
  const ironMat = kit.surface({ color: 0x20252c, roughness: 0.5, metalness: 0.6 });
  const hoodMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a2f37, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide }));
  const baseGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.02, 14);
  const hoodGeo = new THREE.ConeGeometry(0.1, 0.08, 14, 1, true);
  const bulbGeo = new THREE.SphereGeometry(0.03, 10, 8);
  geos.push(baseGeo, hoodGeo, bulbGeo);
  for (const L of COMBAT_LAB.lamps) {
    const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x3a2410, emissive: L.color, emissiveIntensity: 3 }));
    const pole = new THREE.CylinderGeometry(0.008, 0.008, L.height, 8);
    geos.push(pole);
    const g = new THREE.Group();
    g.position.set(L.pos[0], 0, L.pos[1]);
    const b = new THREE.Mesh(baseGeo, ironMat);
    b.position.y = 0.01;
    const p = new THREE.Mesh(pole, ironMat);
    p.position.y = L.height / 2;
    const h = new THREE.Mesh(hoodGeo, hoodMat);
    h.position.y = L.height + 0.02;
    const bu = new THREE.Mesh(bulbGeo, bulbMat);
    bu.position.y = L.height - 0.01;
    const light = new THREE.PointLight(L.color, L.intensity, L.distance, 1.7);
    light.position.set(0, L.height - 0.04, 0);
    light.name = L.id;
    for (const m of [b, p, h]) m.castShadow = true;
    g.add(b, p, h, bu, light);
    root.add(g);
    practicals.push({ light, lightBase: L.intensity, material: bulbMat, emissiveBase: 3, minOn: 0.9 });
    colliders.push({ shape: 'cylinder', pos: [L.pos[0], 0.01, L.pos[1]], halfHeight: 0.01, radius: 0.08, tag: L.id });
  }

  // ---- Small things within 2 m of the rat (the small detail rule): bottle caps, a chopstick wrapper, a bent nail, a
  // chewed cardboard scrap by the box, and fight scuffs on the floor.
  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12);
  const wrapGeo = new THREE.BoxGeometry(0.08, 0.002, 0.02);
  const nailGeo = new THREE.CylinderGeometry(0.0018, 0.0018, 0.05, 6);
  const scrapGeo = new THREE.BoxGeometry(0.06, 0.003, 0.045);
  geos.push(capGeo, wrapGeo, nailGeo, scrapGeo);
  const metal = kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 });
  const redCap = kit.surface({ color: 0xa8322a, roughness: 0.45, metalness: 0.4 });
  const paper = kit.surface({ color: 0xe6dcc6, roughness: 0.95 });
  const card = kit.surface({ texture: 'tex_cardboard', wet: false });
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): void => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  };
  for (const [x, z, red] of [[-1.25, -1.55, 0], [1.35, 0.95, 1], [0.55, -2.4, 0], [-0.9, 1.6, 1], [2.05, -1.9, 0]] as Array<[number, number, number]>) put(capGeo, red ? redCap : metal, x, 0.005, z);
  for (const [x, z, r] of [[-1.6, 0.35, 0.4], [1.1, -1.85, 1.9], [-0.35, 2.45, 2.6]] as Array<[number, number, number]>) put(wrapGeo, paper, x, 0.001, z, 0, r);
  put(nailGeo, metal, 0.95, 0.002, -0.95, Math.PI / 2, 0.7);
  put(nailGeo, metal, -2.2, 0.002, 1.35, Math.PI / 2, 2.3);
  put(scrapGeo, card, 2.3, 0.0015, -0.35, 0, 0.5);
  put(scrapGeo, card, 2.15, 0.0015, -0.25, 0, 1.6);
  const decals = new DecalBatch(10, [-H, -H]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_scratch_marks', 0.4, 0.5, 0.6, 0.6),
    d('decal_scratch_marks', -0.7, -0.4, 2.3, 0.45),
    d('decal_cigarette_butts', -2.75, -1.9, 0.3, 0.45),
    d('decal_grime_smudge', 2.6, 2.7, 1.0, 0.7),
    d('decal_chewed_wrapper', 2.0, 1.95, 0.8, 0.4),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  const v = (p: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(COMBAT_LAB.start), yaw: 0 },
    arena: { pos: v(COMBAT_LAB.arena), yaw: 0 },
    // Grunt spawns round the arena (1v1 north, 1v3 north, north west, north east).
    grunt_n: { pos: v([0, 0, 1.3]), yaw: Math.PI },
    grunt_nw: { pos: v([-1.2, 0, 0.9]), yaw: Math.PI * 0.75 },
    grunt_ne: { pos: v([1.2, 0, 0.9]), yaw: -Math.PI * 0.75 },
    // The chase to the pocket: Haru starts 1.4 m south of the slot facing it, the grunt 1.0 m behind him.
    gap_run: { pos: v([pocketGap().a[0], 0, P.z - 1.4]), yaw: 0 },
    gap_grunt: { pos: v([pocketGap().a[0], 0, P.z - 2.4]), yaw: 0 },
    gap_mouth: { pos: v(pocketGap().a), yaw: 0 },
    pocket_in: { pos: v([P.gapX + 0.25, 0, z1 + 0.45]), yaw: 0 },
  };

  return {
    id: 'combat_lab',
    root,
    colliders,
    navSources: [],
    anchors,
    indoor: true,
    env: 'interior',
    cameraPoses: {
      overview: { pos: [0.2, 1.9, -3.3], target: [0, 0, 0.4] },
      top: { pos: [0, 2.0, -0.6], target: [0, 0, 0.3] },
      pocket: { pos: [1.6, 0.42, 1.25], target: [2.3, 0.05, 2.1] },
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 4.5, follow: true },
    groundY: 0,
    squeezeGaps,
    ratNav: { min: [-H, -H], max: [H, H] },
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      openKit.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const combatLab: RegionModule = {
  id: 'combat_lab',
  build: (ctx) => build(ctx),
};
