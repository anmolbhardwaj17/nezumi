import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';

/**
 * ally_lab (P5-023, a debug region, not in the story): a bathhouse's back room at night where Ginko's commands are built and
 * tested (GAME.md "Chapter 4 systems", Ally escort commands; debug mission ALLYLAB). Real meters, x east, z north, the tile
 * floor at y 0. Haru starts in the south half facing north.
 *
 *   crates    a 0.32 m crate (`crate_low`) in front of a taller one against the west wall: Haru hops onto it, Ginko cannot
 *             (her hop is 0.25 m): the route she cannot follow. She waits at its foot and calls once.
 *   rack      a basin rack (0.75 m, solid) across the middle (x -1.0 to 2.1): Haru waits behind its west end (`ally_wait`),
 *             out of the attendant's sight, the nook in view past its end.
 *   aisle     north of the rack, lit by a bulb over its west half: the attendant paces it (west end facing south west, east
 *             end facing south), so the east lane to the goal (`ally_goal`, a drain hole low in the east wall) is watched.
 *   nook      the dark west end of the aisle with a pile of empty cans by a bucket (the rattle prop, `rattle_spot`): Ginko sent
 *             there rattles them; the attendant goes to look (within 6 m) and the east lane is free.
 *   seen      `seen_spot`, a lit patch in front of the attendant's west end: Ginko sent there is seen (a pip).
 *
 * Scenario ally_lab (`ally_lab.js`).
 */
export const ALLY_LAB = {
  x0: -3.0,
  x1: 3.0,
  z0: -3.6,
  z1: 4.4,
  wallHeight: 2.6,
  wall: 0.12,
  /** The crate Haru hops onto (Ginko cannot: 0.32 m over her 0.25 m hop), and the taller one behind it. */
  crate: { x0: -2.4, x1: -1.75, z0: -2.0, z1: -1.4, h: 0.32 },
  crateHigh: { x0: -2.95, x1: -2.4, z0: -2.1, z1: -1.3, h: 0.7 },
  /** The basin rack across the middle (solid to the floor). */
  rack: { x0: -1.0, x1: 2.1, z0: 0.6, z1: 1.0, h: 0.75 },
  /**
   * The attendant's two ends: west, facing south west at the gap round the rack's west end (lit by the work lamp); east,
   * facing south down the east lane. The work lamp over the gap (a spot), and a dim bulb over the aisle's east half.
   */
  guardA: [-0.2, 2.6] as [number, number],
  guardAYaw: -2.45,
  guardB: [2.0, 2.9] as [number, number],
  lamp: [-1.25, 2.05, 1.25] as [number, number, number],
  bulb: [1.2, 2.1, 2.4] as [number, number, number],
  /** The rattle spot in the dark nook and the can pile by it. */
  rattle: [-2.2, 2.4] as [number, number],
  cans: [-2.6, 2.7] as [number, number],
  /** The lit gap round the rack's west end, in front of the attendant's west end (run B: Ginko sent through it is seen). */
  seen: [-1.35, 1.25] as [number, number],
  /** The drain hole low in the east wall (the goal) at this z. */
  goalZ: 3.1,
} as const;

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const L = ALLY_LAB;
  const root = new THREE.Group();
  root.name = 'ally_lab';
  const kit = new SurfaceKit();
  const pk = new PropKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const navSources: THREE.Mesh[] = [];
  const W = L.wallHeight;
  const T = L.wall;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, o: { surface?: ColliderDesc['surface']; cast?: boolean; collider?: boolean; nav?: 'floor' | 'obstacle' } = {}): THREE.Mesh => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface: o.surface ?? 'concrete' }));
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    m.name = tag;
    if (o.nav) {
      m.userData['nav'] = o.nav;
      navSources.push(m);
    }
    root.add(m);
    return m;
  };

  // ---- Floor, walls, ceiling.
  const floor = kit.surface({ texture: 'tex_tile_bathhouse', wet: false });
  const wallMat = kit.surface({ texture: 'tex_wall_plaster_nicotine', wet: false });
  const ceil = kit.surface({ texture: 'tex_ceiling_tile', wet: false });
  const wood = kit.surface({ texture: 'tex_wood_old', wet: false });
  const rackMat = kit.surface({ texture: 'tex_plastic_crate', wet: false, tint: 0x7a8a96 });
  box([L.x0, -0.1, L.z0], [L.x1, 0, L.z1], floor, 'floor', { surface: 'tile', cast: false, nav: 'floor' });
  box([L.x0 - T, 0, L.z0 - T], [L.x1 + T, W, L.z0], wallMat, 'wall_s', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, 0, L.z1], [L.x1 + T, W, L.z1 + T], wallMat, 'wall_n', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, 0, L.z0], [L.x0, W, L.z1], wallMat, 'wall_w', { cast: false, nav: 'obstacle' });
  box([L.x1, 0, L.z0], [L.x1 + T, W, L.z1], wallMat, 'wall_e', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, W, L.z0 - T], [L.x1 + T, W + 0.12, L.z1 + T], ceil, 'ceiling', { cast: false });
  // A dark skirting strip along the walls (the tile's grout line up the wall).
  const skirt = kit.surface({ color: 0x2b2a28, roughness: 0.8 });
  box([L.x0, 0, L.z1 - 0.012], [L.x1, 0.08, L.z1], skirt, 'skirt_n', { collider: false, cast: false });
  box([L.x0, 0, L.z0], [L.x1, 0.08, L.z0 + 0.012], skirt, 'skirt_s', { collider: false, cast: false });

  // ---- The crates: the low one Haru hops onto, the tall one behind it against the west wall.
  const C = L.crate;
  const CH = L.crateHigh;
  box([C.x0, 0, C.z0], [C.x1, C.h, C.z1], wood, 'crate_low', { surface: 'wood', nav: 'obstacle' });
  box([CH.x0, 0, CH.z0], [CH.x1, CH.h, CH.z1], wood, 'crate_high', { surface: 'wood', nav: 'obstacle' });
  // Slats on the crates' faces (dark gaps), so they read as crates and not blocks.
  const slat = kit.surface({ color: 0x2a2018, roughness: 0.9 });
  for (const y of [0.1, 0.21]) box([C.x0 - 0.002, y, C.z0 - 0.002], [C.x1 + 0.002, y + 0.01, C.z0], slat, 'crate_slat', { collider: false, cast: false });
  for (const y of [0.17, 0.36, 0.53]) box([CH.x1, y, CH.z0 + 0.02], [CH.x1 + 0.002, y + 0.012, CH.z1 - 0.02], slat, 'crate_slat', { collider: false, cast: false });

  // ---- The basin rack across the middle: a solid lower shelf of stacked basins (blue grey plastic), a wooden top.
  const R = L.rack;
  box([R.x0, 0, R.z0], [R.x1, R.h, R.z1], rackMat, 'rack', { surface: 'cardboard', nav: 'obstacle' });
  box([R.x0 - 0.02, R.h, R.z0 - 0.02], [R.x1 + 0.02, R.h + 0.03, R.z1 + 0.02], wood, 'rack_top', { surface: 'wood' });

  // ---- The rattle prop in the nook: empty cans by a bucket; a stool by the wall.
  const place = (id: string, x: number, y: number, z: number, ry = 0, s = 1): THREE.Object3D => {
    const o = pk.object(id);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.setScalar(s);
    root.add(o);
    return o;
  };
  place('bucket', L.cans[0], 0, L.cans[1], 0.4);
  // The cans she rattles stand 0.3 m+ from the spot (her snout reaches 0.16 m past her feet): never into her head.
  place('can_drink', L.rattle[0] - 0.2, 0, L.rattle[1] + 0.24, 0.7);
  place('can_crushed', L.rattle[0] - 0.04, 0, L.rattle[1] + 0.3, 1.9);
  place('can_drink', L.cans[0] + 0.2, 0, L.cans[1] - 0.22, 2.4);
  place('stool_bath', -2.55, 0, 3.7, 0.3);
  // The small detail rule: a paper scrap, a cigarette butt, a rubber band, a bottle cap, a cable run, a pipe on the wall.
  place('paper_scrap', 0.3, 0, -1.2, 0.6);
  place('cigarette_butt', 2.4, 0, -0.9, 2.0);
  place('rubber_band', -0.9, 0, 3.4, 0.2);
  place('bottle_cap', 1.4, 0, -2.4, 1.1);
  place('cable_run', 0.0, 0, L.z1 - 0.03, 0);
  place('crate_beer', 2.55, 0, -3.1, 0.1);
  const decals = new DecalBatch(10, [L.x0, L.z0]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_wet_shoe_prints', 1.5, 2.2, 1.6, 0.9),
    d('decal_grime_smudge', -1.6, 2.6, 0.9, 0.8),
    d('decal_grime_smudge', 0.6, -0.4, 2.2, 0.6),
    d('decal_dust_footprints_rat', -1.2, -0.6, 0.0, 0.5),
    d('decal_cigarette_butts', 2.5, 1.4, 0.2, 0.45),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  // ---- The goal: a drain hole low in the east wall (a dark opening with a steel frame).
  const hole = kit.surface({ color: 0x07080a, roughness: 1 });
  const steel = kit.surface({ color: 0x8c9196, roughness: 0.45, metalness: 0.7 });
  const gz = L.goalZ;
  box([L.x1 - 0.001, 0, gz - 0.16], [L.x1 + 0.005, 0.18, gz + 0.16], hole, 'drain_hole', { collider: false, cast: false });
  box([L.x1 - 0.012, 0.18, gz - 0.19], [L.x1, 0.21, gz + 0.19], steel, 'drain_frame', { collider: false, cast: false });
  box([L.x1 - 0.012, 0, gz - 0.19], [L.x1, 0.18, gz - 0.16], steel, 'drain_frame', { collider: false, cast: false });
  box([L.x1 - 0.012, 0, gz + 0.16], [L.x1, 0.18, gz + 0.19], steel, 'drain_frame', { collider: false, cast: false });

  // ---- Lights: the aisle's bulb (the attendant's light), a dim lamp over the south half, a faint one by the drain; render
  // only fills so the rat and the floor read everywhere (the nook stays dark to the guards).
  const lamps: Array<{ id: string; pos: [number, number, number]; color: number; intensity: number; distance: number }> = [
    { id: 'aisle_bulb', pos: [L.bulb[0], L.bulb[1], L.bulb[2]], color: 0xffd2a0, intensity: 3.2, distance: 2.8 },
    { id: 'south_bulb', pos: [0.2, 2.2, -1.6], color: 0xffd8b0, intensity: 2.2, distance: 3.2 },
    { id: 'drain_bulb', pos: [2.6, 1.8, 3.6], color: 0xd8e4ff, intensity: 0.9, distance: 1.8 },
  ];
  for (const l of lamps) {
    const light = new THREE.PointLight(l.color, l.intensity, l.distance, 1.4);
    light.position.set(...l.pos);
    light.name = l.id;
    root.add(light);
    const bulbG = new THREE.SphereGeometry(0.035, 10, 8);
    geos.push(bulbG);
    const bm = kit.track(new THREE.MeshStandardMaterial({ color: 0x40382a, emissive: l.color, emissiveIntensity: 2.2, roughness: 0.5 }));
    const bulb = new THREE.Mesh(bulbG, bm);
    bulb.position.set(l.pos[0], l.pos[1] + 0.03, l.pos[2]);
    root.add(bulb);
    // A cord up to the ceiling.
    const cordG = new THREE.CylinderGeometry(0.004, 0.004, W - l.pos[1] - 0.05, 6);
    geos.push(cordG);
    const cord = new THREE.Mesh(cordG, skirt);
    cord.position.set(l.pos[0], (W + l.pos[1] + 0.05) / 2, l.pos[2]);
    root.add(cord);
    practicals.push({ light, lightBase: l.intensity, material: bm, emissiveBase: 2.2, minOn: 0.95 });
  }
  // The work lamp over the gap: a caged spot hung from the ceiling, a hard pool on the floor round the rack's west end (the
  // nook north west of it stays dark).
  {
    const [lx, ly, lz] = L.lamp;
    const shadeG = new THREE.ConeGeometry(0.09, 0.1, 16, 1, true);
    geos.push(shadeG);
    const shade = new THREE.Mesh(shadeG, steel);
    shade.position.set(lx, ly + 0.08, lz);
    root.add(shade);
    const bulbG = new THREE.SphereGeometry(0.03, 10, 8);
    geos.push(bulbG);
    const bm = kit.track(new THREE.MeshStandardMaterial({ color: 0x40382a, emissive: 0xfff0d0, emissiveIntensity: 2.4, roughness: 0.5 }));
    const bulb = new THREE.Mesh(bulbG, bm);
    bulb.position.set(lx, ly + 0.04, lz);
    root.add(bulb);
    const cordG = new THREE.CylinderGeometry(0.004, 0.004, W - ly - 0.13, 6);
    geos.push(cordG);
    const cord = new THREE.Mesh(cordG, skirt);
    cord.position.set(lx, (W + ly + 0.13) / 2, lz);
    root.add(cord);
    const spot = new THREE.SpotLight(0xfff0d0, 14, 3.2, 0.55, 0.5, 1.4);
    spot.name = 'work_lamp';
    spot.position.set(lx, ly, lz);
    spot.target.position.set(lx, 0, lz);
    root.add(spot, spot.target);
    practicals.push({ light: spot, lightBase: 14, material: bm, emissiveBase: 2.4, minOn: 0.95 });
  }
  for (const [x, y, z] of [[0, 1.7, -2.4], [-1.8, 1.6, -0.6], [1.6, 1.6, -0.8], [-1.8, 1.7, 2.6], [2.4, 1.6, 2.2], [0.6, 1.8, 3.6]] as Array<[number, number, number]>) {
    const f = new THREE.PointLight(0xc8d4e8, 1.6, 4.6, 1.0);
    f.position.set(x, y, z);
    f.name = 'ally_fill';
    f.userData['noLight'] = true;
    root.add(f);
  }

  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const anchors: BuiltRegion['anchors'] = {
    ally_start: { pos: v(0.2, 0, -2.2), yaw: 0 },
    ally_ginko: { pos: v(0.2, 0, -3.2), yaw: 0 },
    // In front of the low crate (Haru hops north west onto it) and on its top.
    crate_front: { pos: v((C.x0 + C.x1) / 2 + 0.05, 0, C.z0 - 0.45), yaw: 0 },
    crate_top: { pos: v((C.x0 + C.x1) / 2, C.h, (C.z0 + C.z1) / 2), yaw: 0 },
    // Behind the rack's west end facing north west (out of the attendant's sight, the nook in view past the rack's end),
    // and the east lane past its east end.
    ally_wait: { pos: v(-1.1, 0, 0.3), yaw: -0.5 },
    lane_south: { pos: v(2.55, 0, 0.3), yaw: 0 },
    rattle_spot: { pos: v(L.rattle[0], 0, L.rattle[1]), yaw: -Math.PI / 2 },
    seen_spot: { pos: v(L.seen[0], 0, L.seen[1]), yaw: 0 },
    guard_a: { pos: v(L.guardA[0], 0, L.guardA[1]), yaw: L.guardAYaw },
    guard_b: { pos: v(L.guardB[0], 0, L.guardB[1]), yaw: Math.PI },
    ally_goal: { pos: v(L.x1 - 0.22, 0, L.goalZ), yaw: Math.PI / 2 },
  };
  const actors: ActorSpawn[] = [
    {
      id: 'attendant',
      archetype: 'attendant',
      at: 'guard_a',
      route: [
        { anchor: 'guard_a', wait: 3, look: false, yaw: L.guardAYaw },
        { anchor: 'guard_b', wait: 3, look: true, yaw: Math.PI },
      ],
    },
  ];

  return {
    id: 'ally_lab',
    root,
    colliders,
    navSources,
    anchors,
    actors,
    indoor: true,
    env: 'interior',
    look: { envScale: 1.5, hemiGround: 0x3a342c, fogColor: 0x0e1218, vignette: 0.4, fillReach: 2.0 },
    cameraPoses: {
      overview: { pos: [0.0, 3.4, -3.2], target: [0, 0, 1.2] },
      nook: { pos: [-0.6, 0.6, 1.2], target: [L.rattle[0], 0.05, L.rattle[1]] },
      crate: { pos: [-0.6, 0.55, -2.8], target: [(C.x0 + C.x1) / 2, 0.15, (C.z0 + C.z1) / 2] },
    },
    practicals,
    exposureBoost: 1.5,
    shadow: { center: new THREE.Vector3(0, 0, 0.4), halfSize: 5.0, follow: true },
    groundY: 0,
    ratNav: { min: [L.x0, L.z0], max: [L.x1, L.z1] },
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      pk.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const allyLab: RegionModule = {
  id: 'ally_lab',
  build: (ctx) => build(ctx),
};
