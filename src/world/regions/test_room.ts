import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { wallSconce } from '../prefabs/lamp';
import type { Practical } from '../../render/materials';

/**
 * test_room: a small physics test room in real meters. Four lanes run along +x, each with a slab the rat meets head on:
 * a 1.5 cm step (walkable), a 3 cm ledge and a 5 cm wall (both block walking), and a 10 cm block (needs a jump).
 * Colliders and visuals come from the same table, so the debug collider draw matches what you see.
 */

export const TEST_ROOM = {
  halfX: 2,
  halfZ: 1.6,
  wallHeight: 2.4,
  slabX: [0, 1.4] as [number, number],
  lanes: [
    { name: 'step', z: -0.9, height: 0.015, color: 0xc9873a },
    { name: 'ledge', z: -0.3, height: 0.03, color: 0x6aa07a },
    { name: 'wall', z: 0.3, height: 0.05, color: 0xb04a4a },
    { name: 'block', z: 0.9, height: 0.1, color: 0x4a6ab0 },
  ],
  laneHalfWidth: 0.25,
} as const;

/** A piece of furniture or a prop at human scale, a box in world meters. Same table feeds colliders and visuals. */
interface FurnitureBox {
  tag: string;
  min: [number, number, number];
  max: [number, number, number];
  color: number;
  roughness?: number;
}

const legs = (tag: string, x0: number, z0: number, x1: number, z1: number, h: number, w: number, color: number): FurnitureBox[] =>
  [
    [x0, z0],
    [x1 - w, z0],
    [x0, z1 - w],
    [x1 - w, z1 - w],
  ].map(([x, z], i) => ({ tag: `${tag}_leg${i}`, min: [x as number, 0, z as number], max: [(x as number) + w, h, (z as number) + w], color }));

/**
 * Human scale furniture for camera work (P1-003): a dining table the rat walks under (top at 0.72 m), a chair, a fridge
 * (1.8 m, the "tower" for low-angle shots) and stacked crates in a corner. Kept clear of the start and the four lanes.
 */
export const TEST_ROOM_FURNITURE: FurnitureBox[] = [
  { tag: 'table_top', min: [-1.9, 0.68, -1.3], max: [-1.1, 0.72, -0.7], color: 0x8a5a36, roughness: 0.6 },
  ...legs('table', -1.9, -1.3, -1.1, -0.7, 0.68, 0.05, 0x6e4528),
  { tag: 'chair_seat', min: [-1.7, 0.42, 0.85], max: [-1.3, 0.46, 1.25], color: 0x5b6f86, roughness: 0.7 },
  { tag: 'chair_back', min: [-1.7, 0.46, 1.21], max: [-1.3, 0.9, 1.25], color: 0x5b6f86, roughness: 0.7 },
  ...legs('chair', -1.7, 0.85, -1.3, 1.25, 0.42, 0.03, 0x3d4652),
  { tag: 'fridge', min: [1.5, 0, -1.55], max: [1.95, 1.8, -0.95], color: 0xd9dde0, roughness: 0.35 },
  { tag: 'crate_low', min: [1.45, 0, 1.05], max: [1.95, 0.4, 1.55], color: 0xa6804f, roughness: 0.85 },
  { tag: 'crate_top', min: [1.55, 0.4, 1.15], max: [1.9, 0.75, 1.5], color: 0x96703f, roughness: 0.85 },
];

interface Visual {
  size: [number, number, number];
  pos: [number, number, number];
  mat: THREE.Material;
  /** Human navmesh role (P2-009): walkable surface or a solid volume. */
  nav: 'floor' | 'obstacle';
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'test_room';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const visuals: Visual[] = [];
  const R = TEST_ROOM;

  const floorMat = kit.surface({ texture: 'tex_tile_kitchen_grimy', wet: false });
  const wallMat = kit.surface({ color: 0x8d949c, roughness: 0.92 });

  // Floor (top at y = 0) and four walls.
  const addBox = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, nav: Visual['nav'] = 'obstacle'): void => {
    colliders.push(boxFromBounds(min, max, { tag }));
    visuals.push({
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      mat,
      nav,
    });
  };
  addBox([-R.halfX, -0.3, -R.halfZ], [R.halfX, 0, R.halfZ], floorMat, 'floor', 'floor');
  addBox([-R.halfX - 0.1, 0, -R.halfZ - 0.1], [R.halfX + 0.1, R.wallHeight, -R.halfZ], wallMat, 'wall_back');
  addBox([-R.halfX - 0.1, 0, R.halfZ], [R.halfX + 0.1, R.wallHeight, R.halfZ + 0.1], wallMat, 'wall_front');
  addBox([-R.halfX - 0.1, 0, -R.halfZ], [-R.halfX, R.wallHeight, R.halfZ], wallMat, 'wall_left');
  addBox([R.halfX, 0, -R.halfZ], [R.halfX + 0.1, R.wallHeight, R.halfZ], wallMat, 'wall_right');

  for (const f of TEST_ROOM_FURNITURE) addBox(f.min, f.max, kit.surface({ color: f.color, roughness: f.roughness ?? 0.8 }), f.tag);

  const anchors: BuiltRegion['anchors'] = {
    start: { pos: new THREE.Vector3(-1.5, 0, 0), yaw: Math.PI / 2 },
    // Link anchors (region streaming test): stand here and `debug.region('travel', {via})` walks to the other region.
    door_course: { pos: new THREE.Vector3(0.9, 0, -1.4), yaw: 0 },
    door_street: { pos: new THREE.Vector3(-0.6, 0, -1.4), yaw: 0 },
    // Where the TEST mission's talk objective stands (src/missions/defs/TEST.ts).
    talk_spot: { pos: new THREE.Vector3(-0.3, 0, 0.05), yaw: 0 },
  };
  for (const lane of R.lanes) {
    const tinted = kit.surface({ color: lane.color, roughness: 0.7 });
    addBox([R.slabX[0], 0, lane.z - R.laneHalfWidth], [R.slabX[1], lane.height, lane.z + R.laneHalfWidth], tinted, `slab_${lane.name}`, 'floor');
    anchors[`lane_${lane.name}`] = { pos: new THREE.Vector3(-0.8, 0, lane.z), yaw: Math.PI / 2 };
  }

  // A couple of bottle caps (1 cm) in the open floor: small things, and a step the auto-step must climb.
  const capMat = kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 });
  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.01, 12);
  const caps: Array<[number, number]> = [[-0.9, -1.2], [-0.4, 1.25]];
  for (const [x, z] of caps) {
    colliders.push({ shape: 'cylinder', pos: [x, 0.005, z], halfHeight: 0.005, radius: 0.014, tag: 'bottle_cap' });
    const m = new THREE.Mesh(capGeo, capMat);
    m.position.set(x, 0.005, z);
    m.castShadow = true;
    root.add(m);
  }

  const geos: THREE.BufferGeometry[] = [capGeo];

  // Motivated light for night (look readability floor): two warm wall lamps on the back wall, one cool above the lanes.
  const practicals: Practical[] = [];
  const lampSpecs: Array<{ pos: [number, number, number]; yaw: number; color?: number; intensity?: number }> = [
    { pos: [-0.9, 1.7, -R.halfZ], yaw: 0 },
    { pos: [1.1, 1.7, -R.halfZ], yaw: 0 },
    { pos: [-0.2, 1.7, R.halfZ], yaw: Math.PI, color: 0xa8d8ff, intensity: 1.6 },
  ];
  for (const sp of lampSpecs) {
    const l = wallSconce(kit, sp);
    root.add(l.group);
    practicals.push(...l.practicals);
    geos.push(...l.geos);
  }
  const navSources: THREE.Mesh[] = [];
  for (const v of visuals) {
    const g = tiledBox(v.size[0], v.size[1], v.size[2], tileForMaterial(v.mat));
    geos.push(g);
    const m = new THREE.Mesh(g, v.mat);
    m.userData['nav'] = v.nav;
    navSources.push(m);
    m.position.set(...v.pos);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  return {
    id: 'test_room',
    root,
    colliders,
    navSources,
    anchors,
    links: [
      { to: 'test_course', via: 'door_course' },
      { to: 'test_street', via: 'door_street' },
    ],
    cameraPoses: {
      overview: { pos: [-1.85, 1.3, 1.45], target: [0.4, 0, -0.2] },
      lanes: { pos: [-1.0, 0.16, 1.4], target: [0.5, 0.03, -0.2] },
      under_table: { pos: [-1.0, 0.14, -0.2], target: [-1.5, 0.08, -1.0] },
      towering: { pos: [0.6, 0.05, 0.2], target: [1.7, 0.9, -1.2] },
      steps: { pos: [-0.35, 0.12, -0.2], target: [0.35, 0.01, -0.7] },
    },
    practicals,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 5, follow: true },
    groundY: 0,
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
    },
  };
}

export const testRoom: RegionModule = {
  id: 'test_room',
  build: (ctx) => build(ctx),
};
