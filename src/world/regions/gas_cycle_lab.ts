import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';
import type { Vec3Tuple } from '../../core/events';
import type { GasChamberSpec } from '../../systems/gasCycle';
import { buildGasChambers, gasChamberSpecs, GAS_APRON, GAS_FRAME } from '../prefabs/gasChamber';

/**
 * gas_cycle_lab (P6-014, a debug region, not in the story): two Kujo fumigation chambers where the gas cycle is built and
 * tested (GAME.md "Chapter 5 systems": Gas cycle). A facility room 10.8 x 4.8 m, real meters, x east, z north, the concrete
 * floor at y 0, pale green painted walls, a ceiling at 2.4 m, two cool tube lamps.
 *
 *   chamber_a   a 4 m tunnel along x (x -2 to 2, z -0.95 to -0.05, 0.9 m high): steel posts and rails, frosted wire glass
 *               sides, a steel roof with two gas nozzles, open mouths with hazard stripes on the floor in front of each. Its red
 *               lamp is on the west lintel facing west. `start` is 0.75 m west of its west mouth, `a_west` and `a_east` stand
 *               just outside the mouths. `far` in the east end is more than 3 m from both (no HUD ring).
 *   chamber_b   a 2.4 m tunnel north of it (x -1.2 to 1.2, z 1.0 to 1.9) on its own seeded offset (out of step with A).
 *
 * The chambers' gas, lamps and residue are the runtime's (`BuiltRegion.gasChambers`, `HazardView`); this file draws the
 * tunnels. Scenario gas_cycle_lab (`harness/verify/scripts/gas_cycle_lab.js`).
 */
export const GAS_LAB = {
  x0: -4.2,
  x1: 6.6,
  z0: -2.2,
  z1: 2.6,
  wallHeight: 2.4,
  /** The chambers: the gas box (inside the frame) and the frame's sizes. */
  chambers: [
    { id: 'chamber_a', min: [-2, 0, -0.95] as Vec3Tuple, max: [2, 0.9, -0.05] as Vec3Tuple },
    { id: 'chamber_b', min: [-1.2, 0, 1.0] as Vec3Tuple, max: [1.2, 0.9, 1.9] as Vec3Tuple },
  ],
  frame: GAS_FRAME,
  /** Hazard stripe aprons in front of each mouth (m along the chamber's axis). */
  apron: GAS_APRON,
  /** The ceiling tube lamps (stealth lights) and the render only fills. */
  lamps: [
    { id: 'tube_a', pos: [-1.4, 2.25, -0.6] as Vec3Tuple, intensity: 5.5, distance: 4.4, color: 0xdfeaf2 },
    { id: 'tube_b', pos: [1.6, 2.25, 1.2] as Vec3Tuple, intensity: 5.0, distance: 4.2, color: 0xdfeaf2 },
    { id: 'tube_c', pos: [5.0, 2.25, -0.8] as Vec3Tuple, intensity: 4.5, distance: 4.0, color: 0xdfeaf2 },
  ],
  fills: [
    [-3.0, -1.2],
    [2.6, -1.4],
    [0.0, 2.0],
    [5.2, 1.2],
  ] as Array<[number, number]>,
  exposureBoost: 1.6,
} as const;

/** The chambers as gas cycle specs (seeded offsets; nozzles over the middle of each half). */
export function gasLabChambers(): GasChamberSpec[] {
  return gasChamberSpecs(GAS_LAB.chambers);
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'gas_cycle_lab';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const L = GAS_LAB;
  const W = L.wallHeight;

  const box = (min: Vec3Tuple, max: Vec3Tuple, mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; collider?: boolean; order?: number } = {}): THREE.Mesh => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    if (o.order !== undefined) m.renderOrder = o.order;
    root.add(m);
    return m;
  };

  // ---- The room.
  const floorMat = kit.surface({ texture: 'tex_concrete_facility_floor', wet: false, tint: 0xa4a8aa, roughness: 0.92 });
  const wallMat = kit.surface({ color: 0x9fb0a4, roughness: 0.88 });
  const ceilMat = kit.surface({ color: 0x7f8a86, roughness: 0.9 });
  box([L.x0, -0.3, L.z0], [L.x1, 0, L.z1], floorMat, 'floor', 'concrete', { cast: false });
  box([L.x0 - 0.12, 0, L.z0 - 0.12], [L.x1 + 0.12, W, L.z0], wallMat, 'wall_s', 'concrete', { cast: false });
  box([L.x0 - 0.12, 0, L.z1], [L.x1 + 0.12, W, L.z1 + 0.12], wallMat, 'wall_n', 'concrete', { cast: false });
  box([L.x0 - 0.12, 0, L.z0], [L.x0, W, L.z1], wallMat, 'wall_w', 'concrete', { cast: false });
  box([L.x1, 0, L.z0], [L.x1 + 0.12, W, L.z1], wallMat, 'wall_e', 'concrete', { cast: false });
  box([L.x0 - 0.12, W, L.z0 - 0.12], [L.x1 + 0.12, W + 0.12, L.z1 + 0.12], ceilMat, 'ceiling', 'concrete', { cast: false });
  // A dark skirting band along the foot of the walls (scuffed paint).
  const skirt = kit.surface({ color: 0x3c4642, roughness: 0.8 });
  box([L.x0, 0, L.z1 - 0.012], [L.x1, 0.12, L.z1], skirt, 'skirt_n', 'concrete', { cast: false, collider: false });
  box([L.x0, 0, L.z0], [L.x1, 0.12, L.z0 + 0.012], skirt, 'skirt_s', 'concrete', { cast: false, collider: false });
  box([L.x0, 0, L.z0], [L.x0 + 0.012, 0.12, L.z1], skirt, 'skirt_w', 'concrete', { cast: false, collider: false });
  box([L.x1 - 0.012, 0, L.z0], [L.x1, 0.12, L.z1], skirt, 'skirt_e', 'concrete', { cast: false, collider: false });

  // ---- The chambers: a steel frame, frosted wire glass sides, a steel roof with nozzles, stripes at the mouths (P6-015: the
  // shared prefab `buildGasChambers`).
  geos.push(...buildGasChambers(root, kit, colliders, L.chambers));
  const darkSteel = kit.surface({ color: 0x3a4046, roughness: 0.5, metalness: 0.7 });
  const nozzleMat = kit.surface({ color: 0x8c9296, roughness: 0.35, metalness: 0.8 });

  // ---- Lights: two cool tube lamps (stealth lights), render only fills.
  const tubeG = new THREE.CylinderGeometry(0.018, 0.018, 1.1, 10);
  const housingG = new THREE.BoxGeometry(1.2, 0.04, 0.12);
  geos.push(tubeG, housingG);
  for (const T of L.lamps) {
    const tubeMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8f0f4, emissive: T.color, emissiveIntensity: 2.2, roughness: 0.4 }));
    const g = new THREE.Group();
    g.position.set(T.pos[0], T.pos[1], T.pos[2]);
    const tube = new THREE.Mesh(tubeG, tubeMat);
    tube.rotation.z = Math.PI / 2;
    const housing = new THREE.Mesh(housingG, darkSteel);
    housing.position.y = 0.05;
    g.add(tube, housing);
    const light = new THREE.PointLight(T.color, T.intensity, T.distance, 1.4);
    light.name = T.id;
    light.position.y = -0.08;
    g.add(light);
    root.add(g);
    practicals.push({ light, lightBase: T.intensity, material: tubeMat, emissiveBase: 2.2, minOn: 0.95 });
  }
  for (const [x, z] of L.fills) {
    const f = new THREE.PointLight(0xb8c8d8, 2.4, 6.0, 1.0);
    f.position.set(x, W - 0.4, z);
    f.name = 'gas_lab_fill';
    f.userData['noLight'] = true;
    f.userData['bakeSkip'] = true;
    root.add(f);
  }

  // ---- Small things (the small detail rule): a gas canister by the west wall, a clipboard, a dropped glove, a cable run
  // along the south wall, boot prints, grime and a crumpled receipt.
  const can = kit.surface({ color: 0x3e6a4e, roughness: 0.5, metalness: 0.3 });
  const band = kit.surface({ color: 0xc8a020, roughness: 0.6 });
  const cylG = new THREE.CylinderGeometry(0.085, 0.085, 0.86, 18);
  const ringG = new THREE.CylinderGeometry(0.087, 0.087, 0.06, 18);
  const valveG = new THREE.CylinderGeometry(0.022, 0.026, 0.08, 10);
  const domeG = new THREE.SphereGeometry(0.085, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  geos.push(cylG, ringG, valveG, domeG);
  for (const [x, z] of [[-3.95, 1.9], [-3.95, 2.25]] as Array<[number, number]>) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const body = new THREE.Mesh(cylG, can);
    body.position.y = 0.43;
    const top = new THREE.Mesh(domeG, can);
    top.position.y = 0.86;
    const r = new THREE.Mesh(ringG, band);
    r.position.y = 0.68;
    const v = new THREE.Mesh(valveG, nozzleMat);
    v.position.y = 0.97;
    for (const m of [body, top, r, v]) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
    g.add(body, top, r, v);
    root.add(g);
    colliders.push({ shape: 'cylinder', pos: [x, 0.47, z], halfHeight: 0.47, radius: 0.085, tag: 'canister', surface: 'metal' });
  }
  // A clipboard on the floor by chamber A's east mouth.
  const board = kit.surface({ color: 0x6b4a2c, roughness: 0.7 });
  const paper = kit.surface({ color: 0xe8e4d8, roughness: 0.9 });
  box([2.75, 0, -1.55], [2.98, 0.006, -1.24], board, 'clipboard', 'wood', { collider: false });
  box([2.765, 0.006, -1.53], [2.965, 0.008, -1.27], paper, 'clip_paper', 'wood', { collider: false, cast: false });
  box([2.83, 0.006, -1.265], [2.9, 0.014, -1.245], nozzleMat, 'clip_clamp', 'metal', { collider: false });
  // A dropped blue nitrile glove lying flat: a flattened palm, four fingers fanned out and a thumb to the side.
  const glove = kit.surface({ color: 0x3f6fae, roughness: 0.5 });
  const palmG = new THREE.SphereGeometry(0.045, 14, 8);
  const fingerG = new THREE.CapsuleGeometry(0.0085, 0.04, 4, 8);
  const cuffG = new THREE.CylinderGeometry(0.04, 0.042, 0.05, 14, 1, true);
  geos.push(palmG, fingerG, cuffG);
  const gl = new THREE.Group();
  gl.position.set(-2.95, 0.007, 0.45);
  gl.rotation.y = 0.7;
  const palm = new THREE.Mesh(palmG, glove);
  palm.scale.set(1.1, 0.15, 0.95);
  gl.add(palm);
  for (let k = 0; k < 4; k++) {
    const f = new THREE.Mesh(fingerG, glove);
    const a = -0.32 + k * 0.2;
    f.rotation.set(0, -a, Math.PI / 2);
    f.scale.set(1, 1, 0.8);
    f.position.set(0.048 + Math.cos(a) * 0.028, 0, Math.sin(a) * 0.06);
    gl.add(f);
  }
  const thumb = new THREE.Mesh(fingerG, glove);
  thumb.rotation.set(0, -1.15, Math.PI / 2);
  thumb.position.set(0.012, 0, 0.055);
  const cuff = new THREE.Mesh(cuffG, glove);
  cuff.rotation.set(0, 0, Math.PI / 2);
  cuff.scale.set(1, 1, 0.3);
  cuff.position.set(-0.065, 0.004, 0);
  gl.add(thumb, cuff);
  for (const m of gl.children) (m as THREE.Mesh).castShadow = true;
  root.add(gl);
  // A cable run along the foot of the south wall.
  const cableG = new THREE.CylinderGeometry(0.007, 0.007, L.x1 - L.x0 - 0.4, 8);
  geos.push(cableG);
  const cable = new THREE.Mesh(cableG, kit.surface({ color: 0x1c1e20, roughness: 0.6 }));
  cable.rotation.z = Math.PI / 2;
  cable.position.set((L.x0 + L.x1) / 2, 0.007, L.z0 + 0.03);
  root.add(cable);
  const decals = new DecalBatch(10, [L.x0, L.z0]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number, tint?: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground', ...(tint !== undefined ? { tint } : {}) });
  decals.addAll([
    d('decal_muddy_footprint', -3.2, -1.6, 1.4, 0.8, 0x8a8a80),
    d('decal_muddy_footprint', 2.9, 0.4, -1.6, 0.8, 0x8a8a80),
    d('decal_grime_smudge', 3.3, -0.4, 0.6, 0.9),
    d('decal_grime_smudge', -3.4, 0.6, 2.2, 0.8),
    d('decal_receipt_crumpled', 3.1, 1.9, 0.9, 1),
    d('decal_mop_streaks', 0.2, 0.45, 0.0, 1.2),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  const v = (x: number, z: number): THREE.Vector3 => new THREE.Vector3(x, 0, z);
  const A = L.chambers[0];
  const B = L.chambers[1];
  const az = (A.min[2] + A.max[2]) / 2;
  const bz = (B.min[2] + B.max[2]) / 2;
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(A.min[0] - 0.75, az), yaw: Math.PI / 2 },
    a_west: { pos: v(A.min[0] - 0.12, az), yaw: Math.PI / 2 },
    a_east: { pos: v(A.max[0] + 0.12, az), yaw: Math.PI / 2 },
    a_mid: { pos: v((A.min[0] + A.max[0]) / 2, az), yaw: Math.PI / 2 },
    b_west: { pos: v(B.min[0] - 0.12, bz), yaw: Math.PI / 2 },
    b_east: { pos: v(B.max[0] + 0.12, bz), yaw: Math.PI / 2 },
    // More than 3 m from both chambers (the HUD ring is off here).
    far: { pos: v(5.9, -1.6), yaw: -Math.PI / 2 },
  };

  return {
    id: 'gas_cycle_lab',
    root,
    colliders,
    navSources: [],
    anchors,
    indoor: true,
    env: 'interior',
    look: { envScale: 1.5, hemiGround: 0x2e3430, fogColor: 0x0c1412, vignette: 0.4, fillReach: 2.0 },
    cameraPoses: {
      overview: { pos: [-3.9, 1.9, -2.0], target: [0.2, 0.2, 0.2] },
      // Rat height: down chamber A from in front of its west mouth (the lamp over it, the stripes, the cloud inside).
      a_mouth: { pos: [-3.95, 0.24, -0.95], target: [-1.2, 0.42, -0.5] },
      // Rat height, beside chamber A through its south glass.
      a_side: { pos: [-0.6, 0.18, -1.95], target: [0.2, 0.28, -0.45] },
    },
    practicals,
    exposureBoost: L.exposureBoost,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    ratNav: { min: [L.x0, L.z0], max: [L.x1, L.z1] },
    gasChambers: gasLabChambers(),
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const gasCycleLab: RegionModule = {
  id: 'gas_cycle_lab',
  build: (ctx) => build(ctx),
};
