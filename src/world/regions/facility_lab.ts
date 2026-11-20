import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { Vec3Tuple } from '../../core/events';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { PropSpec } from '../../systems/props';
import type { BeltSpec, FacilityRoom } from '../../systems/facility';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { buildConveyor } from '../prefabs/facilityKit';
import { FacilitySet } from '../facility/facilitySet';

/**
 * facility_lab (P6-018, a debug region, not in the story): the Kujo facility's systems in a test room, the way heist_lab holds the
 * heist kit (GAME.md "Chapter 5 systems": Sprinklers and the master switch, Conveyor). Real meters, x east, z north, the floor at
 * y 0, a ceiling at 2.4 m. Three rooms in a row and a lobby off the first:
 *
 *   office   x -4.5 to -0.6: the cable bundle along the west wall (the master switch over it), `cam_office`. Rain room.
 *   hall     x -0.4 to 4.4: the sprinkler valve on the south wall, the conveyor's first 4.9 m, `cam_hall`. Rain room.
 *   dock     x 4.6 to 8.5: the conveyor comes through a strip curtain in the wall and ends here, `cam_dock`, the two posts. Dry.
 *   lobby    south of the office through the front door gap, where staff leave. Dry.
 *
 * Four hazmat staff walk it (blind and deaf: `overrides`, the lab tests systems, not stealth). Scenario facility_systems_lab
 * (`facility_systems_lab.js`). The set and the prefabs are the region's own in part 2; nothing here is shared but them.
 */
export const FACILITY_LAB = {
  x0: -4.5,
  x1: 8.5,
  z0: -2.6,
  z1: 2.6,
  wallHeight: 2.4,
  walls: { office: -0.6, dock: 4.4, t: 0.2 },
  /** The partitions' doorways (z). */
  gaps: { office: [-1.0, 1.0] as [number, number], dock: [-1.6, 2.0] as [number, number] },
  lobby: { x0: -3.9, x1: -2.1, z0: -4.4, door: [-3.5, -2.5] as [number, number] },
  rooms: [
    { id: 'office', min: [-4.5, 0, -2.6], max: [-0.6, 2.4, 2.6] },
    { id: 'hall', min: [-0.4, 0, -2.6], max: [4.4, 2.4, 2.6] },
  ] as FacilityRoom[],
  belt: { id: 'lab_belt', a: [0.5, 1.2], b: [6.9, 1.2], top: 0.16, halfWidth: 0.26 } as BeltSpec,
  /** The curtain, m along the belt (in the dock's wall line). */
  curtain: 4.0,
  bundle: { at: [-4.5, 0, 0.4] as Vec3Tuple, along: [0, 1] as [number, number], out: [1, 0] as [number, number] },
  valve: { at: [2.0, 0, -2.6] as Vec3Tuple, out: [0, 1] as [number, number] },
  door: [-3.0, 0, -3.7] as Vec3Tuple,
  posts: [
    { pos: [7.4, 0, -1.4] as Vec3Tuple, yaw: -Math.PI / 2 },
    { pos: [7.4, 0, -0.2] as Vec3Tuple, yaw: -Math.PI / 2 },
  ],
  lamps: [
    { id: 'tube_office', pos: [-2.6, 2.3, 0.0] as Vec3Tuple, intensity: 6.5, distance: 6 },
    { id: 'tube_hall_a', pos: [1.0, 2.3, -0.6] as Vec3Tuple, intensity: 6.5, distance: 6 },
    { id: 'tube_hall_b', pos: [3.4, 2.3, 0.6] as Vec3Tuple, intensity: 6, distance: 6 },
    { id: 'tube_dock', pos: [6.6, 2.3, 0.0] as Vec3Tuple, intensity: 6.5, distance: 6 },
    { id: 'tube_lobby', pos: [-3.0, 2.3, -3.5] as Vec3Tuple, intensity: 3.5, distance: 4 },
  ],
} as const;

async function build(ctx: BuildContext): Promise<BuiltRegion> {
  const L = FACILITY_LAB;
  const root = new THREE.Group();
  root.name = 'facility_lab';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const navSources: THREE.Mesh[] = [];
  const W = L.wallHeight;
  const T = L.walls.t;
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

  // ---- The rooms. The floor is the cage room's wet concrete; a wet pool is what the rain adds to it.
  const floorMat = kit.surface({ texture: 'tex_concrete_facility_floor', wet: { dryRoughness: 0.7, wetRoughness: 0.34, darken: 0.8, envBoost: 1 }, tint: 0xd8dcde });
  const wallMat = kit.surface({ color: 0xa6b4aa, roughness: 0.88 });
  const ceilMat = kit.surface({ color: 0x8a938f, roughness: 0.9 });
  const skirt = kit.surface({ color: 0x3c4642, roughness: 0.8 });
  box([L.x0, -0.3, L.z0], [L.x1, 0, L.z1], floorMat, 'floor', 'concrete', { nav: true });
  box([L.lobby.x0, -0.3, L.lobby.z0], [L.lobby.x1, 0, L.z0], floorMat, 'floor_lobby', 'concrete', { nav: true });
  box([L.x0 - 0.12, W, L.z0 - 0.12], [L.x1 + 0.12, W + 0.12, L.z1 + 0.12], ceilMat, 'ceiling', 'concrete', { collider: false });
  box([L.lobby.x0 - 0.12, W, L.lobby.z0 - 0.12], [L.lobby.x1 + 0.12, W + 0.12, L.z0], ceilMat, 'ceiling_lobby', 'concrete', { collider: false });
  box([L.x0 - 0.12, 0, L.z1], [L.x1 + 0.12, W, L.z1 + 0.12], wallMat, 'wall_n', 'concrete');
  box([L.x0 - 0.12, 0, L.z0], [L.x0, W, L.z1], wallMat, 'wall_w', 'concrete');
  box([L.x1, 0, L.z0], [L.x1 + 0.12, W, L.z1], wallMat, 'wall_e', 'concrete');
  box([L.lobby.door[1], 0, L.z0 - 0.12], [L.x1 + 0.12, W, L.z0], wallMat, 'wall_s_e', 'concrete');
  box([L.x0 - 0.12, 0, L.z0 - 0.12], [L.lobby.door[0], W, L.z0], wallMat, 'wall_s_w', 'concrete');
  box([L.lobby.door[0], 2.05, L.z0 - 0.12], [L.lobby.door[1], W, L.z0], wallMat, 'lintel_front', 'concrete');
  box([L.lobby.x0 - 0.12, 0, L.lobby.z0 - 0.12], [L.lobby.x0, W, L.z0 - 0.12], wallMat, 'lobby_w', 'concrete');
  box([L.lobby.x1, 0, L.lobby.z0 - 0.12], [L.lobby.x1 + 0.12, W, L.z0 - 0.12], wallMat, 'lobby_e', 'concrete');
  box([L.lobby.x0 - 0.12, 0, L.lobby.z0 - 0.12], [L.lobby.x1 + 0.12, W, L.lobby.z0], wallMat, 'lobby_s', 'concrete');
  const part = (x: number, gap: readonly [number, number], tag: string): void => {
    box([x, 0, L.z0], [x + T, W, gap[0]], wallMat, `${tag}_s`, 'concrete');
    box([x, 0, gap[1]], [x + T, W, L.z1], wallMat, `${tag}_n`, 'concrete');
    box([x, 2.05, gap[0]], [x + T, W, gap[1]], wallMat, `${tag}_top`, 'concrete');
  };
  part(L.walls.office, L.gaps.office, 'part_office');
  part(L.walls.dock, L.gaps.dock, 'part_dock');
  // A dark skirting band along the long walls.
  box([L.x0, 0, L.z1 - 0.012], [L.x1, 0.12, L.z1], skirt, 'skirt_n', 'concrete', { collider: false });
  box([L.lobby.door[1], 0, L.z0], [L.x1, 0.12, L.z0 + 0.012], skirt, 'skirt_s', 'concrete', { collider: false });

  // ---- Lamps: cool tubes under the ceiling, a stealth light each; the fills are render only.
  const darkSteel = kit.surface({ color: 0x3a4046, roughness: 0.5, metalness: 0.7 });
  const tubeG = new THREE.CylinderGeometry(0.018, 0.018, 1.1, 10);
  const housingG = new THREE.BoxGeometry(1.2, 0.04, 0.12);
  geos.push(tubeG, housingG);
  for (const T2 of L.lamps) {
    const tubeMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8f0f4, emissive: 0xdfeaf2, emissiveIntensity: 2.2, roughness: 0.4 }));
    const g = new THREE.Group();
    g.position.set(T2.pos[0], T2.pos[1], T2.pos[2]);
    const tube = new THREE.Mesh(tubeG, tubeMat);
    tube.rotation.z = Math.PI / 2;
    const housing = new THREE.Mesh(housingG, darkSteel);
    housing.position.y = 0.05;
    g.add(tube, housing);
    const light = new THREE.PointLight(0xdfeaf2, T2.intensity, T2.distance, 1.4);
    light.name = T2.id;
    light.position.y = -0.08;
    g.add(light);
    root.add(g);
    practicals.push({ light, lightBase: T2.intensity, material: tubeMat, emissiveBase: 2.2, minOn: 0.95 });
  }

  // ---- The conveyor (P6-018 prefab) and the master switch, the valve and the rain (the set).
  const conveyor = buildConveyor(root, kit, colliders, L.belt, 0, { curtain: L.curtain });
  const set = new FacilitySet(root, kit, colliders, {
    bundle: L.bundle,
    valve: L.valve,
    rooms: L.rooms,
    evac: { route: [[-1.6, 0, -1.5], [-3.0, 0, -2.0], L.door], posts: L.posts },
    staff: (g) => g.archetype === 'kujo_staff',
    streaks: Math.round(ctx.quality.rainStreaks * 0.8),
    streaksFor: (q) => Math.round(q.rainStreaks * 0.8),
  });
  // Sprinkler heads under the ceiling: a stub and a deflector at each head (real heads; the rain falls from them).
  const headMat = kit.surface({ color: 0xa8aeb2, roughness: 0.35, metalness: 0.8 });
  const stubG = new THREE.CylinderGeometry(0.012, 0.016, 0.05, 8);
  const plateG = new THREE.CylinderGeometry(0.03, 0.028, 0.006, 12);
  geos.push(stubG, plateG);
  for (const h of set.heads) {
    const a = new THREE.Mesh(stubG, headMat);
    a.position.set(h.pos[0], W - 0.025, h.pos[2]);
    const b = new THREE.Mesh(plateG, headMat);
    b.position.set(h.pos[0], W - 0.055, h.pos[2]);
    root.add(a, b);
  }

  // A thing to ride: a loose can that starts at the belt's far end (a script drops it on the belt's start).
  const canMat = kit.surface({ color: 0xc8c2b0, roughness: 0.35, metalness: 0.6 });
  const canG = new THREE.CylinderGeometry(0.03, 0.03, 0.08, 14);
  geos.push(canG);
  const canMesh = new THREE.Mesh(canG, canMat);
  canMesh.castShadow = true;
  const props: PropSpec[] = [{ id: 'belt_can', shape: 'cylinder', half: [0.03, 0.04, 0.03], pos: [7.6, 0.05, 1.2], mass: 0.05, mesh: canMesh }];

  // ---- The actors: cameras (real, slow to fill: a look, not an alarm) and the four staff (blind and deaf).
  const staff = (id: string, at: string, to: string): ActorSpawn => ({ id, archetype: 'kujo_staff', at, route: [{ anchor: at, wait: 2, look: false }, { anchor: to, wait: 2, look: false }], overrides: { fillRate: 0, hearing: 0 } });
  const cam = (id: string, phase: number): ActorSpawn => ({ kind: 'camera', id, at: id, cable: { side: 1, run: 0.5 }, phase, shadows: false, overrides: { fillRate: 0.05 } });
  const actors: ActorSpawn[] = [cam('cam_office', 0), cam('cam_hall', 2), cam('cam_dock', 4), staff('staff_office', 'walk_office_a', 'walk_office_b'), staff('staff_hall', 'walk_hall_a', 'walk_hall_b'), staff('staff_east', 'walk_east_a', 'walk_east_b'), staff('staff_dock', 'walk_dock_a', 'walk_dock_b')];

  const v = (x: number, z: number, y = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const S = set.cables.stand;
  const V = set.wheel.stand;
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(-3.2, 0.4), yaw: -Math.PI / 2 },
    s_wires: { pos: v(S[0], S[2]), yaw: -Math.PI / 2 },
    s_valve: { pos: v(V[0], V[2]), yaw: Math.PI },
    s_belt: { pos: v(0.1, 1.2), yaw: Math.PI / 2 },
    belt_end: { pos: v(7.3, 1.2), yaw: Math.PI / 2 },
    front_door: { pos: v(L.door[0], L.door[2]), yaw: Math.PI },
    far_dock: { pos: v(7.9, -2.2), yaw: 0 },
    hall_mid: { pos: v(2.0, 0.0), yaw: 0.6 },
    cam_office: { pos: v(-2.4, 2.4, 2.1), yaw: Math.PI },
    cam_hall: { pos: v(2.6, 2.4, 2.1), yaw: Math.PI },
    cam_dock: { pos: v(6.4, 2.4, 2.1), yaw: Math.PI },
    walk_office_a: { pos: v(-3.2, -1.4), yaw: 0 },
    walk_office_b: { pos: v(-1.6, 1.6), yaw: 0 },
    walk_hall_a: { pos: v(0.6, -1.4), yaw: 0 },
    walk_hall_b: { pos: v(2.8, -0.6), yaw: 0 },
    walk_east_a: { pos: v(3.6, -1.2), yaw: 0 },
    walk_east_b: { pos: v(3.6, 0.2), yaw: 0 },
    walk_dock_a: { pos: v(5.6, -1.8), yaw: 0 },
    walk_dock_b: { pos: v(7.8, -1.8), yaw: 0 },
  };
  const belt = L.belt;
  // The rat's feet for the curtain's strips: the step has them, the frame hook reads the last one.
  let ratFeet: Vec3Tuple | null = null;
  return {
    id: 'facility_lab',
    root,
    colliders,
    navSources,
    anchors,
    actors,
    props,
    indoor: true,
    env: 'interior',
    look: { envScale: 1.5, hemiGround: 0x2e3430, fogColor: 0x0c1412, vignette: 0.35, fillReach: 2.2 },
    cameraPoses: {
      overview: { pos: [-4.1, 2.1, -2.2], target: [1.2, 0.3, 0.6] },
      hall: { pos: [-0.2, 1.1, -2.3], target: [2.6, 0.4, 0.8] },
      rat_hall: { pos: [0.3, 0.22, -2.0], target: [2.6, 0.5, 0.4] },
      cam_hall: { pos: [2.1, 1.75, 1.3], target: [2.6, 2.03, 2.0] },
      bundle: { pos: [-3.7, 0.45, -0.2], target: [-4.4, 0.25, 0.4] },
      curtain: { pos: [3.2, 0.45, 0.2], target: [4.6, 0.3, 1.2] },
    },
    practicals,
    exposureBoost: 1.5,
    shadow: { center: new THREE.Vector3(2, 0, 0), halfSize: 7.5, follow: true },
    groundY: 0,
    ratNav: { min: [L.x0, L.z0], max: [L.x1, L.z1] },
    reflectFloor: 0.8,
    gnawables: set.gnawables,
    interactables: set.interactables,
    masking: set.masking,
    belts: [belt],
    onPhysics: (api) => set.onPhysics(api),
    onLeave: () => set.leave(),
    onQuality: (q) => set.setPreset(q),
    stepActors: (dt, _humans, rat) => {
      ratFeet = rat;
      set.step(dt);
    },
    cutsceneStage: (args) => set.stage(args),
    debugCommand: (cmd, args) => {
      if (cmd !== 'facility') return undefined;
      // P7-381: `{stage: {...}}` stages the set as a mission's restart does (the kujo region's command).
      const st = (args as { stage?: unknown } | null)?.stage;
      if (st) set.stage({ facility: st });
      return set.debug(args, () => ({ conveyor: { id: belt.id, a: belt.a, b: belt.b, top: belt.top, halfWidth: belt.halfWidth, speed: 0.4, rubber: Number(conveyor.offset().toFixed(3)) } }));
    },
    update: (t, dt) => {
      set.update(t, dt);
      conveyor.update(t, ratFeet, dt);
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      conveyor.dispose();
      set.dispose();
      kit.dispose();
    },
  };
}

export const facilityLab: RegionModule = {
  id: 'facility_lab',
  build: (ctx) => build(ctx),
};
