import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Surface } from '../../systems/noise';
import type { Climbable } from '../../systems/climb';
import type { Gnawable } from '../../systems/gnaw';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import type { SqueezeGap } from '../../systems/squeeze';
import type { BuildContext, BuiltRegion, CheckpointZone, RegionModule, RegionPhysicsApi } from '../region';
import { SurfaceKit, tileForMaterial, tileOf, tiledBox, tiledPlane } from '../prefabs/geom';
import { wallSconce } from '../prefabs/lamp';
import type { Practical } from '../../render/materials';

/**
 * test_course: a 12 m obstacle course in real meters that uses every player verb once, in order, along +z:
 *
 *   0.0  start; sprint on tile to 2.4 (stamina, loud steps)
 *   2.8  a 6 cm book across the lane: jump over it
 *   3.5  a 22 cm cardboard crate across the lane: jump, grab the ledge, mantle; a can sits at the far edge: push it off (knock)
 *   5.0  a 60 cm shelf: climb the burlap strip, mantle over the top, walk off the far end (fall noise)
 *   6.3  a plank gate held by a rope: gnaw the rope (noise pulses) and the gate drops
 *   6.6  a matchbox (bulky): carry it to the squeeze wall and be refused, drop it
 *   7.0  a door with a 4.5 cm gap: squeeze through
 *   7.7  a message capsule: pick it up (carry, interact), take it to the delivery spot at 8.8
 *   9.6  a lever: interact, the finish gate opens
 *  10.6  the finish zone
 *
 * The squeak (lure) works anywhere. Every checkpoint emits `mission:event` type `checkpoint`; the scripted run in
 * harness/verify/scripts/test_course.js drives it through `debug.input` only.
 */

export const COURSE = {
  halfX: 1.2,
  zMin: -1,
  zMax: 11.5,
  wallHeight: 1.5,
  book: { z: [2.8, 3.0] as [number, number], h: 0.06 },
  crate: { z: [3.5, 4.2] as [number, number], h: 0.22 },
  shelf: { z: [5.0, 5.6] as [number, number], h: 0.6 },
  gate: { z: [6.3, 6.35] as [number, number], h: 0.3 },
  door: { z: [7.0, 7.2] as [number, number], h: 1.0, gapHalf: 0.06, gapH: 0.065 },
  finish: { z: [10.4, 10.46] as [number, number], h: 0.5 },
} as const;

export const COURSE_CHECKPOINTS: CheckpointZone[] = [
  { id: 'cp_sprint', min: [-1.2, -0.1, 2.2], max: [1.2, 0.5, 2.7] },
  { id: 'cp_hop', min: [-1.2, -0.1, 3.05], max: [1.2, 0.1, 3.4] },
  { id: 'cp_ledge', min: [-1.2, 0.2, 3.5], max: [1.2, 0.5, 4.2] },
  { id: 'cp_climb', min: [-1.2, 0.55, 5.0], max: [1.2, 0.9, 5.6] },
  { id: 'cp_gnaw', min: [-1.2, -0.1, 6.4], max: [1.2, 0.2, 6.9] },
  { id: 'cp_squeeze', min: [-1.2, -0.1, 7.3], max: [1.2, 0.2, 7.9] },
  { id: 'cp_finish', min: [-1.2, -0.1, 10.55], max: [1.2, 0.5, 11.4] },
];

interface Visual {
  size: [number, number, number];
  pos: [number, number, number];
  mat: THREE.Material;
  tag?: string;
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'test_course';
  const kit = new SurfaceKit();
  const C = COURSE;
  const colliders: ColliderDesc[] = [];
  const visuals: Visual[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const meshesByTag = new Map<string, THREE.Object3D>();

  const floorMat = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false });
  const wallMat = kit.surface({ color: 0x8d949c, roughness: 0.92 });
  // Plain tinted materials for the big obstacles so each reads clearly from rat height (the textured ones are dark).
  const shelfMat = kit.surface({ color: 0xa27a4e, roughness: 0.8 });
  const gateMat = kit.surface({ color: 0xc2a06a, roughness: 0.85 });
  const doorMat = kit.surface({ color: 0x6f8397, roughness: 0.85 });
  const cardboardMat = kit.surface({ texture: 'tex_cardboard', wet: false });
  const lacquerMat = kit.surface({ texture: 'tex_red_lacquer', wet: false });
  // Lit by its own weave (emissive map = the colour map) so the fibres stay visible and the strip is lighter than the dark shelf.
  const burlapMat = kit.surface({ texture: 'tex_burlap_climb', wet: false, emissive: 0xffffff, emissiveIntensity: 0.55 });
  burlapMat.emissiveMap = burlapMat.map;
  const metalMat = kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 });
  const cyanMat = kit.surface({ color: 0x0b2f2c, emissive: 0x2ee6d6, emissiveIntensity: 1.6, roughness: 0.5 });

  const addBox = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, surface: Surface): void => {
    colliders.push(boxFromBounds(min, max, { tag, surface }));
    visuals.push({
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      mat,
      tag,
    });
  };
  const X = C.halfX;

  // Floor and walls.
  addBox([-X, -0.3, C.zMin], [X, 0, C.zMax], floorMat, 'floor', 'tile');
  addBox([-X - 0.1, 0, C.zMin - 0.1], [X + 0.1, C.wallHeight, C.zMin], wallMat, 'wall_start', 'concrete');
  addBox([-X - 0.1, 0, C.zMax], [X + 0.1, C.wallHeight, C.zMax + 0.1], wallMat, 'wall_end', 'concrete');
  addBox([-X - 0.1, 0, C.zMin], [-X, C.wallHeight, C.zMax], wallMat, 'wall_left', 'concrete');
  addBox([X, 0, C.zMin], [X + 0.1, C.wallHeight, C.zMax], wallMat, 'wall_right', 'concrete');

  // Obstacles, in course order.
  addBox([-X, 0, C.book.z[0]], [X, C.book.h, C.book.z[1]], lacquerMat, 'book', 'wood');
  addBox([-X, 0, C.crate.z[0]], [X, C.crate.h, C.crate.z[1]], cardboardMat, 'crate', 'cardboard');
  addBox([-X, 0, C.shelf.z[0]], [X, C.shelf.h, C.shelf.z[1]], shelfMat, 'shelf', 'wood');
  addBox([-X, 0, C.gate.z[0]], [X, C.gate.h, C.gate.z[1]], gateMat, 'gnaw_gate', 'wood');
  // The door: left of the gap, right of the gap, and the lintel over it.
  const g = C.door.gapHalf;
  addBox([-X, 0, C.door.z[0]], [-g, C.door.h, C.door.z[1]], doorMat, 'door_left', 'wood');
  addBox([g, 0, C.door.z[0]], [X, C.door.h, C.door.z[1]], doorMat, 'door_right', 'wood');
  addBox([-g, C.door.gapH, C.door.z[0]], [g, C.door.h, C.door.z[1]], doorMat, 'door_lintel', 'wood');
  addBox([-X, 0, C.finish.z[0]], [X, C.finish.h, C.finish.z[1]], metalMat, 'finish_gate', 'metal');

  for (const v of visuals) {
    const geo = tiledBox(v.size[0], v.size[1], v.size[2], tileForMaterial(v.mat));
    geos.push(geo);
    const m = new THREE.Mesh(geo, v.mat);
    m.position.set(...v.pos);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
    if (v.tag) meshesByTag.set(v.tag, m);
  }

  // ---- Climbable: a burlap strip hung down the shelf face (face at z = 5.0, normal -z).
  const climbables: Climbable[] = [{ id: 'burlap', kind: 'cloth', base: [0, 0, C.shelf.z[0]], normal: [0, -1], halfWidth: 0.07, height: C.shelf.h }];
  {
    const geo = tiledPlane(0.14, C.shelf.h, tileOf('tex_burlap_climb'));
    geos.push(geo);
    const strip = new THREE.Mesh(geo, burlapMat);
    strip.rotation.y = Math.PI; // faces -z
    strip.position.set(0, C.shelf.h / 2, C.shelf.z[0] - 0.004);
    strip.receiveShadow = true;
    root.add(strip);
    // A nail at the top holding it and a small weight at the bottom: the "tagged" surface reads as hung cloth.
    const nailGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.02, 8);
    const nail = new THREE.Mesh(nailGeo, metalMat);
    nail.rotation.x = Math.PI / 2;
    nail.position.set(0, C.shelf.h - 0.012, C.shelf.z[0] - 0.012);
    root.add(nail);
    const weightGeo = new THREE.BoxGeometry(0.15, 0.012, 0.012);
    const weight = new THREE.Mesh(weightGeo, metalMat);
    weight.position.set(0, 0.006, C.shelf.z[0] - 0.008);
    root.add(weight);
    geos.push(nailGeo, weightGeo);
  }

  // ---- Gnawable: a rope tied round the gate plank.
  const ropeMat = kit.surface({ color: 0xc9a46a, roughness: 1 });
  const ropeGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.3, 8);
  const rope = new THREE.Mesh(ropeGeo, ropeMat);
  rope.rotation.z = Math.PI / 2;
  rope.position.set(0, 0.07, C.gate.z[0] - 0.01);
  rope.castShadow = true;
  root.add(rope);
  const knotGeo = new THREE.SphereGeometry(0.014, 8, 6);
  const knot = new THREE.Mesh(knotGeo, ropeMat);
  knot.position.set(0.05, 0.07, C.gate.z[0] - 0.018);
  root.add(knot);
  geos.push(ropeGeo, knotGeo);
  let gateFallStart = -1;

  // ---- Squeeze gap through the door.
  const squeezeGaps: SqueezeGap[] = [{ id: 'door_gap', a: [0, 0, C.door.z[0] - 0.04], b: [0, 0, C.door.z[1] + 0.04], height: C.door.gapH, width: g * 2 }];

  // ---- Props: a can to knock, a bulky matchbox, the message capsule.
  const props: PropSpec[] = [];
  const tinMat = kit.surface({ color: 0xc8c2b0, roughness: 0.35, metalness: 0.6 });
  const canGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.08, 14);
  geos.push(canGeo);
  const canMesh = new THREE.Mesh(canGeo, tinMat);
  canMesh.castShadow = true;
  props.push({ id: 'can', shape: 'cylinder', half: [0.03, 0.04, 0.03], pos: [0, C.crate.h + 0.04 + 0.002, C.crate.z[1] - 0.2], mass: 0.05, mesh: canMesh });

  const matchGeo = new THREE.BoxGeometry(0.05, 0.015, 0.035);
  geos.push(matchGeo);
  const matchMat = kit.surface({ color: 0xc94a2a, roughness: 0.7 });
  const matchMesh = new THREE.Mesh(matchGeo, matchMat);
  matchMesh.castShadow = true;
  props.push({
    id: 'matchbox',
    shape: 'box',
    half: [0.025, 0.0075, 0.0175],
    pos: [0.3, 0.0075, 6.62],
    mass: 0.02,
    mesh: matchMesh,
    carry: { itemId: 'matchbox', bulky: true, prompt: 'Pick up' },
  });

  const capsuleGroup = new THREE.Group();
  const capMat = kit.surface({ color: 0xe2382b, roughness: 0.35, metalness: 0.1 });
  const capGeo = new THREE.CapsuleGeometry(0.0075, 0.03, 3, 8);
  geos.push(capGeo);
  const capMesh = new THREE.Mesh(capGeo, capMat);
  capMesh.rotation.z = Math.PI / 2;
  capMesh.castShadow = true;
  capsuleGroup.add(capMesh);
  props.push({
    id: 'capsule',
    shape: 'box',
    half: [0.0225, 0.0075, 0.0075],
    pos: [-0.2, 0.0075, 7.75],
    mass: 0.015,
    mesh: capsuleGroup,
    carry: { itemId: 'message_capsule', bulky: false, prompt: 'Pick up' },
  });

  // ---- Delivery spot and lever.
  const state = { gateOpen: false, finishOpen: false, delivered: false, leverPulled: false };
  let api: RegionPhysicsApi | null = null;
  const spotGeo = new THREE.CylinderGeometry(0.1, 0.1, 0.004, 24);
  geos.push(spotGeo);
  const spot = new THREE.Mesh(spotGeo, cyanMat);
  spot.position.set(0, 0.002, 8.8);
  root.add(spot);

  const leverBaseGeo = new THREE.BoxGeometry(0.06, 0.02, 0.04);
  const leverArmGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.07, 6);
  const leverKnobGeo = new THREE.SphereGeometry(0.009, 8, 6);
  geos.push(leverBaseGeo, leverArmGeo, leverKnobGeo);
  const leverRoot = new THREE.Group();
  leverRoot.position.set(0.4, 0, 9.65);
  const base = new THREE.Mesh(leverBaseGeo, metalMat);
  base.position.y = 0.01;
  const arm = new THREE.Group();
  arm.position.set(0, 0.02, 0);
  const armMesh = new THREE.Mesh(leverArmGeo, metalMat);
  armMesh.position.y = 0.035;
  const knob = new THREE.Mesh(leverKnobGeo, cyanMat);
  knob.position.y = 0.072;
  arm.add(armMesh, knob);
  arm.rotation.z = 0.7;
  leverRoot.add(base, arm);
  root.add(leverRoot);
  let leverStart = -1;

  const interactables: Interactable[] = [
    {
      id: 'deliver_spot',
      kind: 'deliver',
      pos: [0, 0, 8.8],
      radius: 0.2,
      prompt: 'Deliver',
      acceptsCarry: true,
      enabled: () => !state.delivered,
      use: () => {
        state.delivered = true;
        api?.bus.emit('mission:event', { type: 'checkpoint', data: { id: 'cp_deliver' } });
      },
    },
    {
      id: 'lever',
      kind: 'lever',
      pos: [0.4, 0, 9.55],
      radius: 0.15,
      prompt: 'Pull',
      enabled: () => !state.leverPulled,
      use: () => {
        state.leverPulled = true;
        state.finishOpen = true;
        leverStart = lastSim;
        api?.removeStatics('finish_gate');
        api?.bus.emit('sfx:play', { id: 'sfx_lever_clunk', pos: [0.4, 0.05, 9.65] });
        api?.bus.emit('mission:event', { type: 'checkpoint', data: { id: 'cp_lever' } });
      },
    },
  ];

  const gnawables: Gnawable[] = [
    {
      id: 'gate_rope',
      kind: 'rope',
      pos: [0, 0.05, C.gate.z[0] - 0.02],
      time: 2.2,
      onDone: () => {
        state.gateOpen = true;
        gateFallStart = lastSim;
        api?.removeStatics('gnaw_gate');
        api?.bus.emit('sfx:play', { id: 'sfx_gate_drop', pos: [0, 0.1, C.gate.z[0]] });
        api?.bus.emit('mission:event', { type: 'checkpoint', data: { id: 'cp_gate' } });
        rope.visible = false;
        knot.visible = false;
      },
    },
  ];

  // ---- Small details at rat scale: bottle caps, a coin, a chopstick sleeve, a cigarette butt.
  const detailGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12);
  const coinGeo = new THREE.CylinderGeometry(0.012, 0.012, 0.002, 16);
  const buttGeo = new THREE.CylinderGeometry(0.003, 0.003, 0.03, 6);
  const chopGeo = new THREE.BoxGeometry(0.004, 0.004, 0.22);
  geos.push(detailGeo, coinGeo, buttGeo, chopGeo);
  const coinMat = kit.surface({ color: 0xd0b04a, roughness: 0.35, metalness: 0.8 });
  const buttMat = kit.surface({ color: 0xe8e0d0, roughness: 0.9 });
  const chopMat = kit.surface({ color: 0xb78a52, roughness: 0.8 });
  const caps: Array<[number, number]> = [[-0.55, 0.9], [0.7, 1.6], [-0.8, 2.3], [0.5, 5.9], [-0.6, 8.2], [0.85, 10.9]];
  for (const [x, z] of caps) {
    colliders.push({ shape: 'cylinder', pos: [x, 0.005, z], halfHeight: 0.005, radius: 0.014, tag: 'bottle_cap', surface: 'metal' });
    const m = new THREE.Mesh(detailGeo, metalMat);
    m.position.set(x, 0.005, z);
    m.castShadow = true;
    root.add(m);
  }
  const loose: Array<[THREE.BufferGeometry, THREE.Material, number, number, number, number]> = [
    [coinGeo, coinMat, 0.4, 0.4, 0.001, 0],
    [coinGeo, coinMat, -0.9, 5.8, 0.001, 0],
    [buttGeo, buttMat, -0.3, 1.9, 0.003, 1.1],
    [buttGeo, buttMat, 0.9, 8.9, 0.003, 0.4],
    [chopGeo, chopMat, 0.7, 4.7, 0.002, 0.3],
    [chopGeo, chopMat, -0.7, 9.2, 0.002, -0.5],
  ];
  for (const [geo, mat, x, z, y, rot] of loose) {
    const m = new THREE.Mesh(geo, mat);
    if (geo === buttGeo) m.rotation.x = Math.PI / 2;
    m.position.set(x, y, z);
    m.rotation.y = rot;
    root.add(m);
  }

  // ---- Anchors for screenshots and `respawn` (never used by the scripted run).
  const at = (x: number, z: number, yaw = 0): { pos: THREE.Vector3; yaw: number } => ({ pos: new THREE.Vector3(x, 0, z), yaw });
  const anchors: BuiltRegion['anchors'] = {
    start: at(0, 0),
    door_room: at(-0.5, 0.5),
    a_hop: at(0, 2.5),
    a_ledge: at(0, 3.3),
    a_climb: at(0, 4.7),
    a_gnaw: at(0, 6.2),
    a_matchbox: at(0.3, 6.45),
    a_squeeze: at(0, 6.8),
    a_carry: at(-0.2, 7.68),
    a_lever: at(0.4, 9.4),
    a_finish: at(0, 10.2),
  };

  const cameraPoses: BuiltRegion['cameraPoses'] = {
    overview: { pos: [-1.1, 1.7, -0.9], target: [0, 0, 4.5] },
    side: { pos: [-1.15, 0.35, 4.6], target: [0, 0.15, 4.6] },
    climb: { pos: [0.6, 0.3, 4.5], target: [0, 0.3, 5.0] },
    gate: { pos: [0.5, 0.1, 5.9], target: [0, 0.08, 6.3] },
    squeeze: { pos: [0.45, 0.08, 6.6], target: [0, 0.03, 7.0] },
    delivery: { pos: [0.5, 0.12, 7.9], target: [0, 0.03, 8.8] },
    finish: { pos: [0.7, 0.2, 9.2], target: [0.3, 0.1, 10.4] },
  };

  // Motivated night light (look readability floor): warm wall lamps down the course, alternating sides, and a teal lamp
  // over the finish so the goal reads from far away.
  const X0 = COURSE.halfX;
  const lamps: Array<{ pos: [number, number, number]; yaw: number; color?: number; intensity?: number; distance?: number }> = [
    { pos: [-X0 + 0.01, 1.15, 1.2], yaw: Math.PI / 2 },
    { pos: [X0 - 0.01, 1.15, 3.6], yaw: -Math.PI / 2 },
    { pos: [-X0 + 0.01, 1.15, 5.8], yaw: Math.PI / 2 },
    { pos: [X0 - 0.01, 1.15, 8.0], yaw: -Math.PI / 2 },
    { pos: [-X0 + 0.01, 1.15, 9.2], yaw: Math.PI / 2, color: 0xffb061, intensity: 1.6 },
    { pos: [0, 1.15, COURSE.zMax - 0.01], yaw: Math.PI, color: 0x5ff2c8, intensity: 3 },
  ];
  for (const sp of lamps) {
    const l = wallSconce(kit, sp);
    root.add(l.group);
    practicals.push(...l.practicals);
    geos.push(...l.geos);
  }

  let lastSim = 0;
  const update = (t: number): void => {
    lastSim = t;
    // The gate plank drops flat once the rope is gone; the finish gate sinks into the floor after the lever.
    const gate = meshesByTag.get('gnaw_gate');
    if (gate && gateFallStart >= 0) {
      const k = Math.min(1, (t - gateFallStart) / 0.45);
      const e = k * k;
      gate.rotation.x = -e * (Math.PI / 2 - 0.05);
      gate.position.y = C.gate.h / 2 - e * (C.gate.h / 2 - 0.02);
      gate.position.z = (C.gate.z[0] + C.gate.z[1]) / 2 - e * 0.1;
    }
    const fin = meshesByTag.get('finish_gate');
    if (fin && leverStart >= 0) {
      const k = Math.min(1, (t - leverStart) / 0.8);
      fin.position.y = C.finish.h / 2 - k * (C.finish.h + 0.02);
      arm.rotation.z = 0.7 - k * 1.4;
    }
  };

  const debugCommand = (cmd: string): unknown => {
    if (cmd === 'courseState') return { ...state, checkpoints: COURSE_CHECKPOINTS.map((c) => c.id) };
    return undefined;
  };

  return {
    id: 'test_course',
    root,
    colliders,
    anchors,
    cameraPoses,
    climbables,
    squeezeGaps,
    gnawables,
    interactables,
    props,
    checkpoints: COURSE_CHECKPOINTS,
    links: [{ to: 'test_room', via: 'door_room' }],
    onPhysics: (a) => {
      api = a;
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 5), halfSize: 5, follow: true },
    groundY: 0,
    update,
    debugCommand,
    dispose: () => {
      for (const gm of geos) gm.dispose();
      kit.dispose();
    },
  };
}

export const testCourse: RegionModule = {
  id: 'test_course',
  build: (ctx) => build(ctx),
};
