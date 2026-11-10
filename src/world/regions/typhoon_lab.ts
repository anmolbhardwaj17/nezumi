import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { Vec3Tuple } from '../../core/events';
import { shelterDownwind, type GustZone } from '../../systems/gusts';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';

/**
 * typhoon_lab (P6-023, a debug region, not in the story): an open yard in a typhoon to measure the gusts and the debris in,
 * and nothing else. Real meters, the floor at y 0, the wind blowing east (+x):
 *
 *   the yard    x -8 to 8, z -6 to 6, a low wall round it; one typhoon zone over most of it
 *   container   a steel box at x -1.2 to 0, z -3 to -1.6, 1 m high, its shelter box downwind (east) of it
 *   deck        a 0.5 m loading deck at x 2 to 4, z 1.5 to 4: the ledge test stands at its east rim
 *   open lane   z about -0.4, clear from one end of the zone to the other
 *
 * Scenarios typhoon_lab, typhoon_gust_seq, region_leak_typhoon_lab.
 */
export const TYPHOON_LAB = {
  half: [8, 6] as [number, number],
  wall: 0.55,
  wind: [1, 0] as [number, number],
  zone: { min: [-6.5, -0.1, -5] as Vec3Tuple, max: [6.5, 2.6, 5] as Vec3Tuple },
  container: { min: [-1.2, 0, -3] as Vec3Tuple, max: [0, 1, -1.6] as Vec3Tuple },
  shelterDepth: 1.4,
  deck: { min: [2, 0, 1.5] as Vec3Tuple, max: [4, 0.5, 4] as Vec3Tuple },
  lamps: [
    { id: 'flood_w', pos: [-4.2, 3.8, -0.8] as Vec3Tuple, intensity: 30 },
    { id: 'flood_c', pos: [0.6, 3.8, -3.6] as Vec3Tuple, intensity: 26 },
    { id: 'flood_e', pos: [4.4, 3.8, 0.4] as Vec3Tuple, intensity: 30 },
  ],
} as const;

export const TYPHOON_ZONE: GustZone = {
  id: 'typhoon_yard',
  min: TYPHOON_LAB.zone.min,
  max: TYPHOON_LAB.zone.max,
  dir: TYPHOON_LAB.wind,
  dust: 0,
  seed: 'typhoon_lab',
  typhoon: {
    shelters: [shelterDownwind('container', TYPHOON_LAB.container, TYPHOON_LAB.wind, TYPHOON_LAB.shelterDepth)],
    debris: { count: 4 },
  },
};

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const L = TYPHOON_LAB;
  const root = new THREE.Group();
  root.name = 'typhoon_lab';
  const kit = new SurfaceKit();
  const pk = new PropKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  // P7-182: the world casts the key light's shadows on every preset (Low draws them into a 512 px map): a floor
  // lit where Medium shades it changed a whole view's colour.
  const shadowsOn = true;
  const [hx, hz] = L.half;
  const box = (min: readonly number[], max: readonly number[], mat: THREE.Material, tag: string, surface: ColliderDesc['surface'], o: { cast?: boolean; collider?: boolean } = {}): THREE.Mesh => {
    const a = min as Vec3Tuple;
    const b = max as Vec3Tuple;
    if (o.collider !== false) colliders.push(boxFromBounds(a, b, { tag, surface }));
    const g = tiledBox(b[0] - a[0], b[1] - a[1], b[2] - a[2], tileForMaterial(mat));
    geos.push(g);
    const m = new THREE.Mesh(g, mat);
    m.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
    m.castShadow = (o.cast ?? true) && shadowsOn;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };

  // ---- The yard: wet concrete with a low block wall round it.
  const floorMat = kit.surface({ texture: 'tex_concrete_oily', tint: 0xd8d8d2 });
  const wallMat = kit.surface({ color: 0x6e746e, roughness: 0.88 });
  const steel = kit.surface({ color: 0x8c3f2a, roughness: 0.62, metalness: 0.35 });
  const steelDark = kit.surface({ color: 0x5c2c20, roughness: 0.7, metalness: 0.3 });
  const deckMat = kit.surface({ color: 0x7c8078, roughness: 0.82 });
  const hazard = kit.surface({ color: 0xc8a02a, roughness: 0.6 });
  box([-hx, -0.3, -hz], [hx, 0, hz], floorMat, 'floor', 'concrete', { cast: false });
  box([-hx - 0.2, 0, hz], [hx + 0.2, L.wall, hz + 0.2], wallMat, 'wall_n', 'concrete');
  box([-hx - 0.2, 0, -hz - 0.2], [hx + 0.2, L.wall, -hz], wallMat, 'wall_s', 'concrete');
  box([-hx - 0.2, 0, -hz], [-hx, L.wall, hz], wallMat, 'wall_w', 'concrete');
  box([hx, 0, -hz], [hx + 0.2, L.wall, hz], wallMat, 'wall_e', 'concrete');

  // ---- The container: a ribbed steel box, the shelter's solid side.
  const C = L.container;
  box(C.min, C.max, steel, 'container', 'metal');
  for (let i = 0; i < 6; i++) {
    const z = C.min[2] + 0.1 + (i * (C.max[2] - C.min[2] - 0.2)) / 5;
    box([C.min[0] - 0.012, 0.04, z - 0.03], [C.min[0], C.max[1] - 0.04, z + 0.03], steelDark, `rib_w_${i}`, 'metal', { collider: false, cast: false });
    box([C.max[0], 0.04, z - 0.03], [C.max[0] + 0.012, C.max[1] - 0.04, z + 0.03], steelDark, `rib_e_${i}`, 'metal', { collider: false, cast: false });
  }

  // ---- The loading deck with a yellow nosing on the east rim.
  const D = L.deck;
  box(D.min, D.max, deckMat, 'deck', 'concrete');
  box([D.max[0], D.max[1] - 0.04, D.min[2]], [D.max[0] + 0.006, D.max[1], D.max[2]], hazard, 'deck_nose', 'metal', { collider: false, cast: false });

  // ---- Flood lamps on poles: warm sodium, even enough to read a rat anywhere in the yard.
  const pole = kit.surface({ color: 0x3a4046, roughness: 0.5, metalness: 0.6 });
  const poleG = new THREE.CylinderGeometry(0.03, 0.04, 1, 8);
  const headG = new THREE.BoxGeometry(0.34, 0.08, 0.2);
  geos.push(poleG, headG);
  for (const T of L.lamps) {
    const lensMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xffdcae, emissive: 0xffc98a, emissiveIntensity: 3, roughness: 0.4 }));
    const g = new THREE.Group();
    g.position.set(T.pos[0], T.pos[1], T.pos[2]);
    const p = new THREE.Mesh(poleG, pole);
    p.scale.y = T.pos[1];
    p.position.set(0.3, -T.pos[1] / 2, 0);
    const head = new THREE.Mesh(headG, lensMat);
    g.add(p, head);
    const light = new THREE.PointLight(0xffd2a0, T.intensity, 13, 1.5);
    light.name = T.id;
    light.position.y = -0.1;
    g.add(light);
    root.add(g);
    practicals.push({ light, lightBase: T.intensity, material: lensMat, emissiveBase: 3, minOn: 0.95 });
    colliders.push(boxFromBounds([T.pos[0] + 0.26, 0, T.pos[2] - 0.04], [T.pos[0] + 0.34, T.pos[1], T.pos[2] + 0.04], { tag: 'pole', surface: 'metal' }));
  }

  // ---- The small things that did not blow away yet.
  const place = (id: string, x: number, z: number, ry = 0): void => {
    const o = pk.object(id);
    o.position.set(x, 0, z);
    o.rotation.y = ry;
    root.add(o);
  };
  place('cigarette_butt', -3.4, 0.6, 2.0);
  place('bottle_cap', -2.2, -0.9, 1.1);
  place('paper_scrap', 1.6, -0.3, 0.6);
  place('rubber_band', 3.1, -1.1, 0.2);

  const v = (x: number, z: number, y = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const E = Math.PI / 2;
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(-4.6, -0.4), yaw: 0 },
    open: { pos: v(-4.6, -0.4), yaw: 0 },
    open_walk: { pos: v(-4.8, -1.4), yaw: 0 },
    shelter: { pos: v(0.6, -2.3), yaw: E },
    ledge: { pos: v(D.max[0] - 0.09, 2.75, D.max[1]), yaw: 0 },
    deck_back: { pos: v(D.min[0] + 0.5, 2.75, D.max[1]), yaw: E },
  };
  return {
    id: 'typhoon_lab',
    root,
    colliders,
    navSources: [],
    anchors,
    gusts: [TYPHOON_ZONE],
    cameraPoses: {
      overview: { pos: [-7.4, 2.6, -5.4], target: [1, 0.2, 0.6] },
      lane: { pos: [-1.8, 0.7, 2.4], target: [0.6, 0.15, -0.6] },
    },
    practicals,
    exposureBoost: 1.6,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 9, follow: true },
    groundY: 0,
    rim: { color: 0xb4bccb, scale: 0.8 },
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      pk.dispose();
    },
  };
}

export const typhoonLab: RegionModule = {
  id: 'typhoon_lab',
  build: (ctx) => build(ctx),
};
