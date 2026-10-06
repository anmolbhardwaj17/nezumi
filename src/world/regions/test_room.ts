import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tiledBox } from '../prefabs/geom';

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

interface Visual {
  size: [number, number, number];
  pos: [number, number, number];
  mat: THREE.Material;
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'test_room';
  const kit = new SurfaceKit();
  const colliders: ColliderDesc[] = [];
  const visuals: Visual[] = [];
  const R = TEST_ROOM;

  const floorMat = kit.surface({ texture: 'tex_tile_kitchen_grimy', roughness: 0.85 });
  const wallMat = kit.surface({ color: 0x8d949c, roughness: 0.92 });

  // Floor (top at y = 0) and four walls.
  const addBox = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string): void => {
    colliders.push(boxFromBounds(min, max, { tag }));
    visuals.push({
      size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
      pos: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
      mat,
    });
  };
  addBox([-R.halfX, -0.3, -R.halfZ], [R.halfX, 0, R.halfZ], floorMat, 'floor');
  addBox([-R.halfX - 0.1, 0, -R.halfZ - 0.1], [R.halfX + 0.1, R.wallHeight, -R.halfZ], wallMat, 'wall_back');
  addBox([-R.halfX - 0.1, 0, R.halfZ], [R.halfX + 0.1, R.wallHeight, R.halfZ + 0.1], wallMat, 'wall_front');
  addBox([-R.halfX - 0.1, 0, -R.halfZ], [-R.halfX, R.wallHeight, R.halfZ], wallMat, 'wall_left');
  addBox([R.halfX, 0, -R.halfZ], [R.halfX + 0.1, R.wallHeight, R.halfZ], wallMat, 'wall_right');

  const anchors: BuiltRegion['anchors'] = { start: { pos: new THREE.Vector3(-1.5, 0, 0), yaw: Math.PI / 2 } };
  for (const lane of R.lanes) {
    const tinted = kit.surface({ color: lane.color, roughness: 0.7 });
    addBox([R.slabX[0], 0, lane.z - R.laneHalfWidth], [R.slabX[1], lane.height, lane.z + R.laneHalfWidth], tinted, `slab_${lane.name}`);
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
  for (const v of visuals) {
    const g = tiledBox(v.size[0], v.size[1], v.size[2], 0.5);
    geos.push(g);
    const m = new THREE.Mesh(g, v.mat);
    m.position.set(...v.pos);
    m.castShadow = true;
    m.receiveShadow = true;
    root.add(m);
  }

  return {
    id: 'test_room',
    root,
    colliders,
    anchors,
    cameraPoses: {
      overview: { pos: [-1.85, 1.3, 1.45], target: [0.4, 0, -0.2] },
      lanes: { pos: [-1.0, 0.16, 1.4], target: [0.5, 0.03, -0.2] },
      steps: { pos: [-0.35, 0.12, -0.2], target: [0.35, 0.01, -0.7] },
    },
    practicals: [],
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 3 },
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
