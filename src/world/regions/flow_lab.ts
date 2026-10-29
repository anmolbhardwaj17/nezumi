import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { FlowSpec } from '../../systems/currents';
import type { RaftPlacement } from '../../systems/rafts';
import { MOVE } from '../../actors/player/moveTuning';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { PREFABS } from '../prefabs/library';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';

/**
 * flow_lab (P5-005, a debug region, not in the story): currents and floating platforms. An overflow chamber under the
 * street, 9 x 5 m, real meters, x east, z north, the banks' tops at y 0 (wet concrete):
 *
 *   channel   1.8 m wide down the middle (z -0.9 to 0.9), its bed at y -0.35, the water's surface at -0.06 (0.29 m deep,
 *             the banks 6 cm over it: a swimmer climbs out anywhere). Water pours in from a culvert in the west wall and out
 *             through a grate in the east wall.
 *   currents  `slow` 0.4 m/s over the west half (x -4.5 to 0) and `fast` 0.8 m/s over the east half, both flowing east.
 *   rafts     `ferry` (a crate lid) crosses the slow current from the south bank to the north bank and back; `lid_b` (a
 *             crate lid) drifts along the south bank of the slow current; `sinker` (a foam block) along the south bank of
 *             the fast current sinks under the rat; `bundle` (a bottle bundle) along the north bank of the fast current.
 *   anchors   `start`, `cross_start` (the south bank edge, facing north over the slow current), `s_flow04` and `s_flow08`
 *             (floating in the slow and the fast current, facing upstream: the swim against probes), `ferry_board` and
 *             `sink_board` (the south bank by each raft's first end, facing north), `north_bank`.
 *
 * Scenario flow_lab (`harness/verify/scripts/flow_lab.js`).
 */
export const FLOW_LAB = {
  halfX: 4.5,
  halfZ: 2.5,
  wallHeight: 1.7,
  bank: 0,
  channel: { z0: -0.9, z1: 0.9, bed: -0.35, surface: -0.06 },
  flows: [
    { id: 'slow', min: [-4.5, -0.9], max: [0, 0.9], floorY: -0.35, surface: -0.06, dir: [1, 0], speed: 0.4 },
    { id: 'fast', min: [0, -0.9], max: [4.5, 0.9], floorY: -0.35, surface: -0.06, dir: [1, 0], speed: 0.8 },
  ] as FlowSpec[],
  rafts: [
    { id: 'ferry', kind: 'crate_lid', a: [-3.7, -0.62], b: [-3.1, 0.62], surface: -0.06, yaw: 0 },
    { id: 'lid_b', kind: 'crate_lid', a: [-2.9, -0.62], b: [-2.3, -0.62], surface: -0.06, yaw: 0 },
    { id: 'sinker', kind: 'foam_block', a: [0.9, -0.58], b: [2.4, -0.58], surface: -0.06, yaw: 0, sinks: true },
    { id: 'bundle', kind: 'bottle_bundle', a: [1.0, 0.58], b: [3.4, 0.58], surface: -0.06, yaw: 0 },
  ] as RaftPlacement[],
  lamps: [
    { id: 'lamp_sw', pos: [-2.6, -1.9] as [number, number], height: 1.15, intensity: 7, distance: 5, color: 0xffc27a },
    { id: 'lamp_s', pos: [0.6, -1.95] as [number, number], height: 1.15, intensity: 7, distance: 5, color: 0xffd09a },
    { id: 'lamp_se', pos: [3.4, -1.9] as [number, number], height: 1.15, intensity: 6.5, distance: 5, color: 0xffc27a },
    { id: 'lamp_nw', pos: [-3.2, 1.95] as [number, number], height: 1.15, intensity: 6, distance: 4.8, color: 0xbfd8ff },
    { id: 'lamp_n', pos: [0.2, 1.95] as [number, number], height: 1.15, intensity: 6, distance: 4.8, color: 0xffd09a },
    { id: 'lamp_ne', pos: [3.0, 1.95] as [number, number], height: 1.15, intensity: 6, distance: 4.8, color: 0xbfd8ff },
  ],
} as const;

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'flow_lab';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const HX = FLOW_LAB.halfX;
  const HZ = FLOW_LAB.halfZ;
  const W = FLOW_LAB.wallHeight;
  const C = FLOW_LAB.channel;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; collider?: boolean } = {}): void => {
    if (o.collider !== false) colliders.push(boxFromBounds(min, max, { tag, surface }));
    const g = tiledBox(max[0] - min[0], max[1] - min[1], max[2] - min[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
    m.castShadow = o.cast ?? true;
    m.receiveShadow = true;
    root.add(m);
  };

  const bankMat = kit.surface({ texture: 'tex_concrete_wet', wet: false });
  const channelMat = kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0x8a948c });
  const bedMat = kit.surface({ texture: 'tex_drain_slime', wet: false });
  const wallMat = kit.surface({ texture: 'tex_sewer_brick_wet', wet: false });
  const steel = kit.surface({ color: 0x6a7076, roughness: 0.45, metalness: 0.7 });
  // Banks (their channel faces are the channel's walls), the bed, the room's walls and a low concrete ceiling.
  box([-HX, -0.6, -HZ], [HX, FLOW_LAB.bank, C.z0], bankMat, 'bank_s', 'concrete', { cast: false });
  box([-HX, -0.6, C.z1], [HX, FLOW_LAB.bank, HZ], bankMat, 'bank_n', 'concrete', { cast: false });
  box([-HX, -0.6, C.z0], [HX, C.bed, C.z1], bedMat, 'channel_bed', 'concrete', { cast: false });
  box([-HX - 0.15, -0.6, -HZ - 0.15], [HX + 0.15, W, -HZ], wallMat, 'wall_s', 'concrete', { cast: false });
  box([-HX - 0.15, -0.6, HZ], [HX + 0.15, W, HZ + 0.15], wallMat, 'wall_n', 'concrete', { cast: false });
  box([-HX - 0.15, -0.6, -HZ], [-HX, W, HZ], wallMat, 'wall_w', 'concrete', { cast: false });
  box([HX, -0.6, -HZ], [HX + 0.15, W, HZ], wallMat, 'wall_e', 'concrete', { cast: false });
  box([-HX - 0.15, W, -HZ - 0.15], [HX + 0.15, W + 0.15, HZ + 0.15], kit.surface({ texture: 'tex_concrete_soot', wet: false }), 'ceiling', 'concrete', { cast: false });
  // The channel's walls a shade darker and slimy at the waterline (a thin face over each bank's channel side).
  for (const [z, s] of [[C.z0, 1], [C.z1, -1]] as Array<[number, number]>) {
    box([-HX, C.bed, z + s * 0.002 - 0.001], [HX, C.surface + 0.02, z + s * 0.002 + 0.001], channelMat, 'channel_face', 'concrete', { cast: false, collider: false });
  }
  // Steel angle along both bank edges (the edge a swimmer pulls up onto) with yellow paint on its top.
  const yellow = kit.surface({ color: 0x9a7e2c, roughness: 0.7 });
  for (const [z0, z1] of [[C.z0 - 0.03, C.z0], [C.z1, C.z1 + 0.03]] as Array<[number, number]>) {
    box([-HX, -0.03, z0], [HX, 0.001, z1], steel, 'bank_angle', 'metal', { cast: false, collider: false });
    box([-HX, 0.001, z0 + 0.008], [HX, 0.002, z1 - 0.008], yellow, 'bank_paint', 'metal', { cast: false, collider: false });
  }

  // ---- The water: one sheet at the surface (dark green, half clear, seen from both sides).
  const waterMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x1c3e3c, roughness: 0.08, metalness: 0.15, emissive: 0x0c2a2a, emissiveIntensity: 0.25, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide }));
  {
    const g = new THREE.PlaneGeometry(2 * HX, C.z1 - C.z0);
    g.rotateX(-Math.PI / 2);
    g.translate(0, C.surface, (C.z0 + C.z1) / 2);
    geos.push(g);
    const water = new THREE.Mesh(g, waterMat);
    water.name = 'flow_lab_water';
    water.renderOrder = 2;
    root.add(water);
  }
  // The inflow culvert (a dark round mouth with a lip over the water, west) and the outflow grate (east).
  const dark = kit.surface({ color: 0x07090a, roughness: 0.9 });
  {
    const mouth = new THREE.CylinderGeometry(0.42, 0.42, 0.02, 24, 1, false, 0, Math.PI);
    mouth.rotateZ(Math.PI / 2);
    mouth.rotateY(Math.PI / 2);
    geos.push(mouth);
    const m = new THREE.Mesh(mouth, dark);
    m.position.set(-HX + 0.006, C.surface, 0);
    root.add(m);
    const lip = new THREE.TorusGeometry(0.44, 0.03, 8, 24, Math.PI);
    lip.rotateY(Math.PI / 2);
    geos.push(lip);
    const l = new THREE.Mesh(lip, kit.surface({ texture: 'tex_concrete_wet', wet: false, tint: 0x9a9a92 }));
    l.position.set(-HX + 0.02, C.surface, 0);
    l.castShadow = true;
    root.add(l);
  }
  box([HX - 0.006, C.bed, C.z0], [HX - 0.004, 0.32, C.z1], dark, 'grate_back', 'concrete', { cast: false, collider: false });
  const rust = kit.surface({ texture: 'tex_metal_rust', wet: false });
  for (let z = C.z0 + 0.1; z < C.z1 - 0.05; z += 0.12) box([HX - 0.05, C.bed, z - 0.012], [HX - 0.02, 0.34, z + 0.012], rust, 'grate_bar', 'metal', { cast: true, collider: false });
  box([HX - 0.06, 0.32, C.z0 - 0.05], [HX - 0.01, 0.37, C.z1 + 0.05], rust, 'grate_top', 'metal', { cast: true, collider: false });
  // A pipe along the north wall and a rust streak down from a bracket (life on the walls).
  {
    const pg = new THREE.CylinderGeometry(0.05, 0.05, 2 * HX, 14);
    pg.rotateZ(Math.PI / 2);
    geos.push(pg);
    const p = new THREE.Mesh(pg, rust);
    p.position.set(0, 1.25, HZ - 0.08);
    p.castShadow = true;
    root.add(p);
  }

  // ---- Lamps: a stand lamp with a hood, one point light each (the readability floor over the water and both banks).
  const ironMat = kit.surface({ color: 0x20252c, roughness: 0.5, metalness: 0.6 });
  const hoodMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a2f37, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide }));
  const baseGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.02, 14);
  const hoodGeo = new THREE.ConeGeometry(0.1, 0.08, 14, 1, true);
  const bulbGeo = new THREE.SphereGeometry(0.03, 10, 8);
  geos.push(baseGeo, hoodGeo, bulbGeo);
  for (const L of FLOW_LAB.lamps) {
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

  // ---- Small things within 2 m of the rat: bottle caps, a crushed can, cigarette butts, wet grime by the edges.
  const props = new PropKit().register(PREFABS);
  const put = (id: string, x: number, z: number, yaw: number): void => {
    const o = props.object(id);
    o.position.set(x, FLOW_LAB.bank, z);
    o.rotation.y = yaw;
    root.add(o);
  };
  for (const [x, z, y] of [[-1.9, -1.25, 0.3], [0.4, -1.5, 1.9], [2.2, -1.2, 0.8], [-0.7, 1.35, 2.4], [1.6, 1.6, 0.2], [-2.8, 1.25, 1.1]] as Array<[number, number, number]>) put('bottle_cap', x, z, y);
  put('can_crushed', -1.1, -1.65, 0.6);
  put('can_crushed', 2.7, 1.45, 2.2);
  put('cigarette_butt', -0.3, -1.12, 1.2);
  put('cigarette_butt', 1.15, 1.18, 0.4);
  const decals = new DecalBatch(12, [-HX, -HZ]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_water_ring', -1.4, -1.2, 0.4, 0.5),
    d('decal_grime_smudge', 0.9, -1.35, 1.2, 0.45),
    d('decal_cigarette_butts', -3.3, -1.6, 0.2, 0.45),
    d('decal_grime_smudge', -2.2, 1.3, 2.1, 0.7),
    d('decal_water_ring', 2.4, 1.25, 0.9, 0.45),
    d('decal_grime_smudge', 3.6, -1.3, 0.3, 0.6),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  const floatY = C.surface - MOVE.swim.float;
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(-1.5, 0, -1.6), yaw: 0 },
    cross_start: { pos: v(-1.5, 0, C.z0 - 0.12), yaw: 0 },
    s_flow04: { pos: v(-0.4, floatY, -0.1), yaw: -Math.PI / 2 },
    s_flow08: { pos: v(1.8, floatY, -0.02), yaw: -Math.PI / 2 },
    ferry_board: { pos: v(-3.7, 0, C.z0 - 0.13), yaw: 0 },
    sink_board: { pos: v(0.95, 0, C.z0 - 0.13), yaw: 0 },
    north_bank: { pos: v(-1.0, 0, 1.4), yaw: Math.PI },
  };

  return {
    id: 'flow_lab',
    root,
    colliders,
    navSources: [],
    anchors,
    indoor: true,
    env: 'interior',
    reverb: 'pipe',
    cameraPoses: {
      overview: { pos: [0, 1.75, -2.35], target: [0, -0.1, 0.1] },
      // Rat height on the south bank looking east down the channel (both currents and their cues).
      along: { pos: [-2.4, 0.13, -1.12], target: [0.6, -0.06, -0.1] },
      cross: { pos: [-0.6, 0.18, -1.3], target: [-1.0, -0.05, 0.2] },
      ferry: { pos: [-2.3, 0.2, -1.25], target: [-3.4, 0.0, -0.1] },
      sink: { pos: [2.1, 0.16, -1.3], target: [1.3, -0.08, -0.55] },
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    flows: FLOW_LAB.flows.map((f) => ({ ...f, min: [...f.min] as [number, number], max: [...f.max] as [number, number], dir: [...f.dir] as [number, number] })),
    rafts: FLOW_LAB.rafts.map((r) => ({ ...r, a: [...r.a] as [number, number], b: [...r.b] as [number, number] })),
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      props.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const flowLab: RegionModule = {
  id: 'flow_lab',
  build: (ctx) => build(ctx),
};
