import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { Vec3Tuple } from '../../core/events';
import type { Gnawable } from '../../systems/gnaw';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { boardBinding, lineBinding, LINE_STYLES, type GnawBindingView } from '../gnawBinding';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';

/**
 * gnaw_lab (P6-051, a debug region, not in the story): a storeroom at night where the chew sets and the rescue beat are built
 * and judged. Real meters, x east, z north, floor at y 0.
 *
 *   rope   a rope tied between two pegs at mouth height (`lab_rope`, the fibre set, mid): Haru at `s_rope` facing north.
 *   wire   a wire along the floor between two wall boxes (`lab_wire`, the hard set, low): `s_wire`, facing north.
 *   card   a cardboard box whose door is held shut by a strip over its seam (`lab_card`, the chip set, mid): `s_card`, facing north.
 *   rat    Kobu tied to a stake by a rope round his middle (`lab_snare`, a rescue gnaw): `s_rat`, facing north, the rat to
 *          her left. The script spawns him (`region('escort', {op: 'spawn', at, yaw, stuck: true})`).
 *
 * Scenario gnaw_lab (`gnaw_lab.js`). Bindings come from `gnawBinding.ts`, the same kit a Chapter 5 cage uses.
 */
export const GNAW_LAB = {
  x0: -2.2,
  x1: 2.2,
  z0: -1.8,
  z1: 2.0,
  wallHeight: 2.2,
  /** The rope's pegs (x), z, height. */
  rope: { x0: -1.65, x1: -0.85, z: 0.6, y: 0.046 },
  wire: { x0: -0.45, x1: 0.45, z: 0.6, y: 0.016 },
  /** The carton: its south face at z, the door's middle x, width, top, height. */
  card: { x: 1.25, z: 0.6, w: 0.17, top: 0.16, h: 0.15, depth: 0.3 },
  /** The rat's spot and the stake. The rope runs from his middle east to the stake. */
  rat: { x: -0.1, z: -0.8, yaw: -Math.PI / 2, y: 0.05, stakeX: 0.42 },
} as const;

/** Where the teeth go on each binding (world). */
export const GNAW_LAB_BITES = {
  rope: [(GNAW_LAB.rope.x0 + GNAW_LAB.rope.x1) / 2, GNAW_LAB.rope.y, GNAW_LAB.rope.z] as Vec3Tuple,
  wire: [0, GNAW_LAB.wire.y, GNAW_LAB.wire.z] as Vec3Tuple,
  // The carton's door faces south (yaw PI): its seam, local +x, is at world -x.
  card: [GNAW_LAB.card.x - GNAW_LAB.card.w / 2, 0.047, GNAW_LAB.card.z - 0.006] as Vec3Tuple,
  rat: [(GNAW_LAB.rat.x + 0.05 + GNAW_LAB.rat.stakeX) / 2, GNAW_LAB.rat.y, GNAW_LAB.rat.z] as Vec3Tuple,
};

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const L = GNAW_LAB;
  const root = new THREE.Group();
  root.name = 'gnaw_lab';
  const kit = new SurfaceKit();
  const pk = new PropKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const navSources: THREE.Mesh[] = [];
  const W = L.wallHeight;
  const T = 0.12;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, o: { surface?: ColliderDesc['surface']; cast?: boolean; collider?: boolean; nav?: 'floor' } = {}): THREE.Mesh => {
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

  const floor = kit.surface({ texture: 'tex_concrete_soot', wet: false, tint: 0xb0a698 });
  const wall = kit.surface({ texture: 'tex_wall_station_beige', wet: false });
  const ceil = kit.surface({ texture: 'tex_ceiling_tile', wet: false });
  const wood = kit.surface({ color: 0x6e5236, roughness: 0.8 });
  const carton = kit.surface({ color: 0x9b7a50, roughness: 0.9 });
  const steel = kit.surface({ color: 0x70757a, roughness: 0.5, metalness: 0.6 });
  box([L.x0, -0.1, L.z0], [L.x1, 0, L.z1], floor, 'floor', { surface: 'concrete', cast: false, nav: 'floor' });
  box([L.x0, W, L.z0], [L.x1, W + 0.1, L.z1], ceil, 'ceiling', { collider: false, cast: false });
  box([L.x0 - T, 0, L.z0], [L.x0, W, L.z1], wall, 'wall_w', { cast: false });
  box([L.x1, 0, L.z0], [L.x1 + T, W, L.z1], wall, 'wall_e', { cast: false });
  box([L.x0, 0, L.z0 - T], [L.x1, W, L.z0], wall, 'wall_s', { cast: false });
  box([L.x0, 0, L.z1], [L.x1, W, L.z1 + T], wall, 'wall_n', { cast: false });

  // ---- Lamps: a warm bulb over each station, so the rat, the floor and the binding read.
  const lamps: Array<{ pos: Vec3Tuple; intensity: number }> = [
    { pos: [-1.2, 1.1, 0.2], intensity: 3.6 },
    { pos: [0, 1.1, 0.2], intensity: 3.6 },
    { pos: [1.25, 1.1, 0.2], intensity: 3.6 },
    { pos: [0.1, 1.1, -1.0], intensity: 3.6 },
  ];
  const bulbMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x40382a, emissive: 0xffd2a0, emissiveIntensity: 2.2, roughness: 0.5 }));
  const bulbG = new THREE.SphereGeometry(0.03, 10, 8);
  geos.push(bulbG);
  for (const l of lamps) {
    const light = new THREE.PointLight(0xffdcb4, l.intensity, 4, 1.3);
    light.position.set(...l.pos);
    root.add(light);
    const bulb = new THREE.Mesh(bulbG, bulbMat);
    bulb.position.set(l.pos[0], l.pos[1] + 0.03, l.pos[2]);
    root.add(bulb);
    practicals.push({ light, lightBase: l.intensity, material: bulbMat, emissiveBase: 2.2, minOn: 0.95 });
  }

  // ---- The rope: two pegs, the rope tied between them.
  const peg = (x: number, z: number, h: number): void => {
    box([x - 0.012, 0, z - 0.012], [x + 0.012, h, z + 0.012], wood, 'peg', { surface: 'wood' });
  };
  peg(L.rope.x0, L.rope.z, 0.08);
  peg(L.rope.x1, L.rope.z, 0.08);
  const rope = lineBinding([L.rope.x0, L.rope.y, L.rope.z], [L.rope.x1, L.rope.y, L.rope.z], LINE_STYLES.rope);
  // ---- The wire: two wall boxes on the floor, the wire between them.
  box([L.wire.x0 - 0.05, 0, L.wire.z - 0.03], [L.wire.x0, 0.05, L.wire.z + 0.03], steel, 'conduit', { surface: 'metal' });
  box([L.wire.x1, 0, L.wire.z - 0.03], [L.wire.x1 + 0.05, 0.05, L.wire.z + 0.03], steel, 'conduit', { surface: 'metal' });
  const wire = lineBinding([L.wire.x0, L.wire.y, L.wire.z], [L.wire.x1, L.wire.y, L.wire.z], LINE_STYLES.wire);
  // ---- The carton and its door (the dark opening behind it is part of the binding).
  const Cd = L.card;
  box([Cd.x - 0.2, 0, Cd.z], [Cd.x + 0.2, 0.3, Cd.z + Cd.depth], carton, 'carton', { surface: 'cardboard' });
  const card = boardBinding([Cd.x, Cd.top, Cd.z - 0.003], Math.PI, Cd.w, Cd.h);
  // ---- The stake and the snare: a loop round his middle, a rope to the stake.
  const Ra = L.rat;
  peg(Ra.stakeX, Ra.z, 0.1);
  const snare = lineBinding([Ra.x + 0.05, Ra.y, Ra.z], [Ra.stakeX, Ra.y, Ra.z], LINE_STYLES.rope);
  const loopGeo = new THREE.TorusGeometry(0.03, 0.0045, 6, 16);
  geos.push(loopGeo);
  const ropeMat = kit.track(new THREE.MeshStandardMaterial({ color: LINE_STYLES.rope.color, roughness: 0.95 }));
  const loop = new THREE.Mesh(loopGeo, ropeMat);
  loop.position.set(Ra.x + 0.03, Ra.y - 0.002, Ra.z);
  loop.rotation.y = Math.PI / 2;
  loop.scale.set(0.95, 1, 1);
  root.add(rope.object, wire.object, card.object, snare.object, loop);
  const views: GnawBindingView[] = [rope, wire, card, snare];

  // Small things at rat scale.
  const place = (id: string, x: number, y: number, z: number, yaw: number): void => {
    const o = pk.object(id);
    o.position.set(x, y, z);
    o.rotation.y = yaw;
    root.add(o);
  };
  place('paper_ball', -1.9, 0, -1.4, 0.3);
  place('rubber_band', 0.9, 0, -0.4, 1.1);
  place('cable_run', 0.2, 0, L.z1 - 0.03, 0);

  const B = GNAW_LAB_BITES;
  const made = (id: string, kind: Gnawable['kind'], pos: Vec3Tuple, v: GnawBindingView, time: number, extra: Partial<Gnawable> = {}): Gnawable => ({
    id,
    kind,
    pos,
    time,
    reach: 0.2,
    onStage: (s) => v.setStage(s),
    onDone: () => v.snap(),
    ...extra,
  });
  const gnawables: Gnawable[] = [
    made('lab_rope', 'rope', B.rope, rope, 2.4),
    made('lab_wire', 'wire', B.wire, wire, 2.4),
    made('lab_card', 'cardboard', B.card, card, 2.4),
    made('lab_snare', 'rope', B.rat, snare, 2.4, {
      prompt: 'Free Kobu',
      rescue: { who: 'kobu' },
      onDone: () => {
        snare.snap();
        loop.visible = false;
      },
    }),
  ];

  const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v3(0, 0, -0.1), yaw: 0 },
    s_rope: { pos: v3(B.rope[0], 0, L.rope.z - 0.13), yaw: 0 },
    s_wire: { pos: v3(B.wire[0], 0, L.wire.z - 0.15), yaw: 0 },
    s_card: { pos: v3(B.card[0], 0, Cd.z - 0.13), yaw: 0 },
    s_rat: { pos: v3(B.rat[0], 0, Ra.z - 0.13), yaw: 0 },
    a_rat: { pos: v3(Ra.x, 0, Ra.z), yaw: Ra.yaw },
  };
  return {
    id: 'gnaw_lab',
    root,
    colliders,
    navSources,
    anchors,
    indoor: true,
    env: 'interior',
    look: { envScale: 1.6, hemiGround: 0x3a342c, fogColor: 0x0e1218, vignette: 0.3, fillReach: 2.0 },
    cameraPoses: { overview: { pos: [0, 1.5, -1.6], target: [0, 0, 0.4] } },
    practicals,
    exposureBoost: 1.4,
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 3.5, follow: true },
    groundY: 0,
    ratNav: { min: [L.x0, L.z0], max: [L.x1, L.z1] },
    gnawables,
    update: (_t, dt) => {
      for (const v of views) v.step(dt);
    },
    dispose: () => {
      for (const v of views) v.dispose();
      for (const g of geos) g.dispose();
      kit.dispose();
      pk.dispose();
    },
  };
}

export const gnawLab: RegionModule = {
  id: 'gnaw_lab',
  build: (ctx) => build(ctx),
};
