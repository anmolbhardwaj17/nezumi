import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { Vec3Tuple } from '../../core/events';
import type { BeltSpec } from '../../systems/facility';
import type { SqueezeGap } from '../../systems/squeeze';
import { PRISONER_LOOKS } from '../../actors/prisoner/prisonerLine';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { buildConveyor } from '../prefabs/facilityKit';

/**
 * prisoner_lab (P6-019, a debug region, not in the story): the mass escort's course in one long cold hall, the moves a prisoner has
 * and nothing else. Real meters, x east, the floor at y 0, a ceiling at 2.4 m:
 *
 *   cells   x 0 to 3.6: eight prisoners on `prisoner_1..8`, Haru's `start` by the wall
 *   slot    a wall at x 3.6 with a 9 cm by 12 cm slot at z 0 (the squeeze `lab_slot`)
 *   step    a 0.25 m concrete step across the hall, x 5.2 to 6.4 (the hop up and down)
 *   belt    the conveyor x 7.2 to 12.2 along z 0, its top 0.16 m up
 *   hall    x 12.2 to 15, room for the line to come off the belt
 *   door    a wall at x 15 with a doorway at z 0; `goal` behind it, out of sight of the hall
 *
 * Scenarios prisoner_line_lab, prisoner_line_perf.
 */
export const PRISONER_LAB = {
  x0: 0,
  x1: 19,
  z0: -1.7,
  z1: 1.7,
  wallHeight: 2.4,
  wallA: { x: 3.6, t: 0.16, slotHalf: 0.06, slotH: 0.09 },
  step: { x0: 5.2, x1: 6.4, h: 0.25 },
  belt: { id: 'lab_line_belt', a: [7.2, 0], b: [12.2, 0], top: 0.16, halfWidth: 0.26 } as BeltSpec,
  wallB: { x: 15, t: 0.16, door: 0.45, doorH: 2.05 },
  goal: [17.6, 0, 1.0] as Vec3Tuple,
  lamps: [
    { id: 'tube_cells', pos: [1.9, 2.3, 0] as Vec3Tuple, intensity: 6.5 },
    { id: 'tube_step', pos: [5.6, 2.3, 0.3] as Vec3Tuple, intensity: 6.5 },
    { id: 'tube_belt_a', pos: [8.6, 2.3, -0.4] as Vec3Tuple, intensity: 6.5 },
    { id: 'tube_belt_b', pos: [12.0, 2.3, 0.4] as Vec3Tuple, intensity: 6.5 },
    { id: 'tube_goal', pos: [17.0, 2.3, 0] as Vec3Tuple, intensity: 6 },
  ],
} as const;

/** Where each prisoner starts: two rows of four in the cells, heads toward the slot. */
export const PRISONER_SPOTS: Array<{ at: Vec3Tuple; yaw: number }> = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({
  at: [0.8 + (i % 4) * 0.5, 0, i < 4 ? 0.45 : -0.45],
  yaw: Math.PI / 2 + ((i * 7) % 5) * 0.12 - 0.24,
}));

export const LAB_SLOT: SqueezeGap = {
  id: 'lab_slot',
  a: [PRISONER_LAB.wallA.x - 0.04, 0, 0],
  b: [PRISONER_LAB.wallA.x + PRISONER_LAB.wallA.t + 0.04, 0, 0],
  height: PRISONER_LAB.wallA.slotH,
  width: PRISONER_LAB.wallA.slotHalf * 2,
};

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const L = PRISONER_LAB;
  const root = new THREE.Group();
  root.name = 'prisoner_lab';
  const kit = new SurfaceKit();
  const pk = new PropKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const navSources: THREE.Mesh[] = [];
  const W = L.wallHeight;
  const box = (min: Vec3Tuple, max: Vec3Tuple, mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; collider?: boolean; nav?: boolean } = {}): THREE.Mesh => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = o.cast ?? false;
    m.receiveShadow = true;
    if (o.nav) {
      m.userData['nav'] = 'floor';
      navSources.push(m);
    }
    root.add(m);
    return m;
  };

  // ---- The hall: the facility's wet concrete, painted block walls, a dark skirting band.
  const floorMat = kit.surface({ texture: 'tex_concrete_facility_floor', wet: { dryRoughness: 0.7, wetRoughness: 0.34, darken: 0.8, envBoost: 1 }, tint: 0xd8dcde });
  const wallMat = kit.surface({ color: 0xa6b4aa, roughness: 0.88 });
  const ceilMat = kit.surface({ color: 0x8a938f, roughness: 0.9 });
  const skirt = kit.surface({ color: 0x3c4642, roughness: 0.8 });
  const stepMat = kit.surface({ color: 0x7c8580, roughness: 0.82 });
  const hazard = kit.surface({ color: 0xc8a02a, roughness: 0.6 });
  box([L.x0, -0.3, L.z0], [L.x1, 0, L.z1], floorMat, 'floor', 'concrete', { nav: true });
  box([L.x0 - 0.12, W, L.z0 - 0.12], [L.x1 + 0.12, W + 0.12, L.z1 + 0.12], ceilMat, 'ceiling', 'concrete', { collider: false });
  box([L.x0 - 0.12, 0, L.z1], [L.x1 + 0.12, W, L.z1 + 0.12], wallMat, 'wall_n', 'concrete');
  box([L.x0 - 0.12, 0, L.z0 - 0.12], [L.x1 + 0.12, W, L.z0], wallMat, 'wall_s', 'concrete');
  box([L.x0 - 0.12, 0, L.z0], [L.x0, W, L.z1], wallMat, 'wall_w', 'concrete');
  box([L.x1, 0, L.z0], [L.x1 + 0.12, W, L.z1], wallMat, 'wall_e', 'concrete');
  box([L.x0, 0, L.z1 - 0.012], [L.x1, 0.12, L.z1], skirt, 'skirt_n', 'concrete', { collider: false });
  box([L.x0, 0, L.z0], [L.x1, 0.12, L.z0 + 0.012], skirt, 'skirt_s', 'concrete', { collider: false });

  // ---- The slot wall: either side of the slot and a lintel over it.
  const A = L.wallA;
  box([A.x, 0, L.z0], [A.x + A.t, W, -A.slotHalf], wallMat, 'wall_a_s', 'concrete');
  box([A.x, 0, A.slotHalf], [A.x + A.t, W, L.z1], wallMat, 'wall_a_n', 'concrete');
  box([A.x, A.slotH, -A.slotHalf], [A.x + A.t, W, A.slotHalf], wallMat, 'wall_a_top', 'concrete');

  // ---- The step: right across the hall, a yellow nosing on both edges.
  const S = L.step;
  box([S.x0, 0, L.z0], [S.x1, S.h, L.z1], stepMat, 'step', 'concrete');
  box([S.x0 - 0.004, S.h - 0.03, L.z0], [S.x0, S.h, L.z1], hazard, 'step_nose_w', 'metal', { collider: false });
  box([S.x1, S.h - 0.03, L.z0], [S.x1 + 0.004, S.h, L.z1], hazard, 'step_nose_e', 'metal', { collider: false });

  // ---- The door wall.
  const B = L.wallB;
  box([B.x, 0, L.z0], [B.x + B.t, W, -B.door], wallMat, 'wall_b_s', 'concrete');
  box([B.x, 0, B.door], [B.x + B.t, W, L.z1], wallMat, 'wall_b_n', 'concrete');
  box([B.x, B.doorH, -B.door], [B.x + B.t, W, B.door], wallMat, 'wall_b_top', 'concrete');

  // ---- The tubes: a stealth light each, cold and even (the lab is for reading rats).
  const darkSteel = kit.surface({ color: 0x3a4046, roughness: 0.5, metalness: 0.7 });
  const tubeG = new THREE.CylinderGeometry(0.018, 0.018, 1.1, 10);
  const housingG = new THREE.BoxGeometry(1.2, 0.04, 0.12);
  geos.push(tubeG, housingG);
  for (const T of L.lamps) {
    const tubeMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8f0f4, emissive: 0xdfeaf2, emissiveIntensity: 2.2, roughness: 0.4 }));
    const g = new THREE.Group();
    g.position.set(T.pos[0], T.pos[1], T.pos[2]);
    const tube = new THREE.Mesh(tubeG, tubeMat);
    tube.rotation.z = Math.PI / 2;
    const housing = new THREE.Mesh(housingG, darkSteel);
    housing.position.y = 0.05;
    g.add(tube, housing);
    const light = new THREE.PointLight(0xdfeaf2, T.intensity, 6.5, 1.4);
    light.name = T.id;
    light.position.y = -0.08;
    g.add(light);
    root.add(g);
    practicals.push({ light, lightBase: T.intensity, material: tubeMat, emissiveBase: 2.2, minOn: 0.95 });
  }

  // ---- The belt (P6-018's prefab) and the small things on the floor.
  const conveyor = buildConveyor(root, kit, colliders, L.belt, 0);
  const place = (id: string, x: number, z: number, ry = 0): void => {
    const o = pk.object(id);
    o.position.set(x, 0, z);
    o.rotation.y = ry;
    root.add(o);
  };
  place('bucket', 0.45, 1.3, 0.4);
  place('paper_scrap', 2.4, -1.2, 0.6);
  place('cigarette_butt', 4.5, 0.9, 2.0);
  place('bottle_cap', 13.2, -1.0, 1.1);
  place('rubber_band', 16.6, -0.9, 0.2);
  place('paper_scrap', 14.0, 1.2, 2.2);

  const v = (x: number, z: number, y = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(2.9, 0), yaw: Math.PI / 2 },
    slot: { pos: v(A.x - 0.2, 0), yaw: Math.PI / 2 },
    step_foot: { pos: v(S.x0 - 0.4, 0), yaw: Math.PI / 2 },
    belt_foot: { pos: v(6.8, 0), yaw: Math.PI / 2 },
    belt_end: { pos: v(12.7, 0), yaw: Math.PI / 2 },
    door: { pos: v(B.x - 0.3, 0), yaw: Math.PI / 2 },
    goal: { pos: v(L.goal[0], L.goal[2]), yaw: 0 },
    staff_post: { pos: v(13.0, 1.2), yaw: Math.PI / 2 },
    ...Object.fromEntries(PRISONER_SPOTS.map((p, i) => [`prisoner_${i + 1}`, { pos: v(p.at[0], p.at[2]), yaw: p.yaw }])),
  };
  const belt = L.belt;
  let ratFeet: Vec3Tuple | null = null;
  return {
    id: 'prisoner_lab',
    root,
    colliders,
    navSources,
    anchors,
    indoor: true,
    env: 'interior',
    look: { envScale: 1.5, hemiGround: 0x2e3430, fogColor: 0x0c1412, vignette: 0.35, fillReach: 2.2 },
    cameraPoses: {
      overview: { pos: [0.4, 2.1, -1.5], target: [6, 0.2, 0.4] },
      belt: { pos: [13.4, 0.9, 1.3], target: [9.5, 0.16, 0] },
    },
    practicals,
    exposureBoost: 1.5,
    shadow: { center: new THREE.Vector3(8, 0, 0), halfSize: 11, follow: true },
    groundY: 0,
    ratNav: { min: [L.x0, L.z0], max: [L.x1, L.z1] },
    squeezeGaps: [LAB_SLOT],
    belts: [belt],
    // The eight looks now, behind the loading screen (a spawn is then quick).
    prebuildRats: PRISONER_LOOKS,
    stepActors: (_dt, _humans, rat) => {
      ratFeet = rat;
    },
    update: (t, dt) => {
      conveyor.update(t, ratFeet, dt);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      conveyor.dispose();
      kit.dispose();
      pk.dispose();
    },
  };
}

export const prisonerLab: RegionModule = {
  id: 'prisoner_lab',
  build: (ctx) => build(ctx),
};
