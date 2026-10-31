import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { Vec3Tuple } from '../../core/events';
import type { PropSpec } from '../../systems/props';
import type { Pullable } from '../../systems/magnet';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';

/**
 * magnet_lab (P5-016, a debug region, not in the story): a police station store room at night where the magnet charm is
 * built and tested (GAME.md "Chapter 4 systems", Magnet charm). Real meters, x east, z north, the vinyl floor at y 0.
 *
 *   trench   a cable trench across the west half of the floor (z 0.4 to 1.4, 0.4 m deep, its cover plates lifted and stacked
 *            by the wall): Haru stands at its south lip (`s_magnet`, `pull_keys`, facing north) and pulls across it.
 *   shelf    a low steel shelf north of the trench, its bottom board 3 cm up: a ring of keys (`keys`), coins (`coins`, which fly
 *            to the yellow taped tray on the near side: a marked drop) and a safety pin (`pin`).
 *   far      `pull_far`: on the same line 3.4 m from the keys (out of reach at 3 m, in reach with Stronger pull at 4.5 m).
 *   locker   a steel locker against the east wall, its door facing west with a vent grille low on it (vertical bars, 1 cm
 *            gaps): two capsule tubes lie inside behind it (8 mm: they pass) and a big ring of keys (2.5 cm: it does not).
 *            Haru stands in front of it at `pull_locker` (facing east).
 *
 * Scenarios magnet_lab (`magnet_lab.js`) and move_seq_magnet.
 */
export const MAGNET_LAB = {
  x0: -2.6,
  x1: 2.6,
  z0: -2.6,
  z1: 3.0,
  wallHeight: 2.4,
  wall: 0.12,
  /** The trench across the west half: x span, z span, depth. */
  trench: { x0: -2.6, x1: -0.4, z0: 0.4, z1: 1.4, depth: 0.4 },
  /** The shelf: x span, z span, its bottom board's top and the upper board's top. */
  shelf: { x0: -2.0, x1: -0.8, z0: 1.5, z1: 1.85, low: 0.03, high: 0.42 },
  /** Where the keys, coins and pin lie (x, z on the low board) and the coins' tray (x, z on the floor). */
  keys: [-1.5, 1.6] as [number, number],
  coins: [-1.15, 1.62] as [number, number],
  pin: [-1.82, 1.6] as [number, number],
  tray: [-0.95, 0.12] as [number, number],
  /** The locker: x (its door's face) to the wall, z span, height; its inner floor; the grille's z span and heights. */
  locker: { x0: 2.0, x1: 2.48, z0: 0.45, z1: 0.95, h: 1.8, floor: 0.055, door: 0.018 },
  grille: { z0: 0.53, z1: 0.87, y0: 0.05, y1: 0.17, bar: 0.004, gap: 0.01 },
  tubes: [
    // In the middle of a gap between two bars (bars every 14 mm from the grille's south edge).
    { id: 'tube_a', z: 0.623 },
    { id: 'tube_b', z: 0.791 },
  ],
  ring: [2.32, 0.705] as [number, number],
  /** The line's start is `MAGNET.mouth.fwd` (0.12 m) ahead of the feet: where Haru stands for a 3.4 m pull. */
  farDist: 3.4,
} as const;

/** The middle of a lying pullable (its spec's `pos`): on the shelf's low board, or the locker's floor. */
const onLow = (x: number, z: number, half: number): Vec3Tuple => [x, MAGNET_LAB.shelf.low + half + 0.0005, z];

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const L = MAGNET_LAB;
  const root = new THREE.Group();
  root.name = 'magnet_lab';
  const kit = new SurfaceKit();
  const pk = new PropKit();
  const colliders: ColliderDesc[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const practicals: Practical[] = [];
  const navSources: THREE.Mesh[] = [];
  const W = L.wallHeight;
  const T = L.wall;

  const box = (min: [number, number, number], max: [number, number, number], mat: THREE.Material, tag: string, o: { surface?: ColliderDesc['surface']; cast?: boolean; collider?: boolean; nav?: 'floor' | 'obstacle'; parent?: THREE.Object3D } = {}): THREE.Mesh => {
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
    (o.parent ?? root).add(m);
    return m;
  };

  // ---- Floor (around the trench), walls, ceiling.
  const floor = kit.surface({ texture: 'tex_vinyl_koban_floor', wet: false });
  const wallMat = kit.surface({ texture: 'tex_wall_station_beige', wet: false });
  const ceil = kit.surface({ texture: 'tex_ceiling_tile', wet: false });
  const lockerMat = kit.surface({ texture: 'tex_steel_locker_grey', wet: false });
  const concrete = kit.surface({ texture: 'tex_concrete_soot', wet: false, tint: 0x8a8680 });
  const dark = kit.surface({ color: 0x2a2826, roughness: 0.85 });
  const Tr = L.trench;
  const slab = -Tr.depth - 0.05;
  box([L.x0, slab, L.z0], [L.x1, 0, Tr.z0], floor, 'floor_s', { surface: 'tile', cast: false, nav: 'floor' });
  box([L.x0, slab, Tr.z1], [L.x1, 0, L.z1], floor, 'floor_n', { surface: 'tile', cast: false, nav: 'floor' });
  box([Tr.x1, slab, Tr.z0], [L.x1, 0, Tr.z1], floor, 'floor_e', { surface: 'tile', cast: false, nav: 'floor' });
  box([Tr.x0, slab, Tr.z0], [Tr.x1, -Tr.depth, Tr.z1], dark, 'trench_bed', { surface: 'concrete', cast: false });
  // The trench's raw concrete sides (a hair inside the floor slabs) and its steel lip angles.
  box([Tr.x0, -Tr.depth, Tr.z0], [Tr.x1, -0.012, Tr.z0 + 0.004], concrete, 'trench_side', { collider: false, cast: false });
  box([Tr.x0, -Tr.depth, Tr.z1 - 0.004], [Tr.x1, -0.012, Tr.z1], concrete, 'trench_side', { collider: false, cast: false });
  box([Tr.x1 - 0.004, -Tr.depth, Tr.z0 + 0.004], [Tr.x1, -0.012, Tr.z1 - 0.004], concrete, 'trench_side', { collider: false, cast: false });
  const steel = kit.surface({ color: 0x8c9196, roughness: 0.45, metalness: 0.7 });
  box([Tr.x0, -0.012, Tr.z0], [Tr.x1, 0.0015, Tr.z0 + 0.02], steel, 'trench_lip', { collider: false, cast: false });
  box([Tr.x0, -0.012, Tr.z1 - 0.02], [Tr.x1, 0.0015, Tr.z1], steel, 'trench_lip', { collider: false, cast: false });
  // Cables along the trench bed.
  const cableG = new THREE.CylinderGeometry(0.012, 0.012, Tr.x1 - Tr.x0, 10);
  geos.push(cableG);
  const cableMats = [kit.surface({ color: 0x1d1d1f, roughness: 0.7 }), kit.surface({ color: 0x232b3a, roughness: 0.7 }), kit.surface({ color: 0x3a2220, roughness: 0.7 })];
  cableMats.forEach((m, i) => {
    const c = new THREE.Mesh(cableG, m);
    c.rotation.z = Math.PI / 2;
    c.position.set((Tr.x0 + Tr.x1) / 2, -Tr.depth + 0.012, Tr.z0 + 0.3 + i * 0.16);
    c.receiveShadow = true;
    root.add(c);
  });
  // The lifted cover plates, stacked against the west wall south of the trench.
  const plateMat = kit.surface({ color: 0x7d8186, roughness: 0.5, metalness: 0.6 });
  for (let i = 0; i < 3; i++) box([L.x0 + 0.02 + i * 0.012, 0, -0.9 + i * 0.03], [L.x0 + 0.032 + i * 0.012, 0.6, 0.1 + i * 0.03], plateMat, 'cover_plate', { surface: 'metal' });
  // Outer walls.
  box([L.x0 - T, 0, L.z0 - T], [L.x1 + T, W, L.z0], wallMat, 'wall_s', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, 0, L.z1], [L.x1 + T, W, L.z1 + T], wallMat, 'wall_n', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, slab, L.z0], [L.x0, W, L.z1], wallMat, 'wall_w', { cast: false, nav: 'obstacle' });
  box([L.x1, 0, L.z0], [L.x1 + T, W, L.z1], wallMat, 'wall_e', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, W, L.z0 - T], [L.x1 + T, W + 0.12, L.z1 + T], ceil, 'ceiling', { cast: false });
  const skirt = kit.surface({ color: 0x2b2a28, roughness: 0.8 });
  box([L.x0, 0, L.z1 - 0.012], [L.x1, 0.07, L.z1], skirt, 'skirt_n', { collider: false, cast: false });
  box([L.x1 - 0.012, 0, L.z0], [L.x1, 0.07, L.locker.z0], skirt, 'skirt_e', { collider: false, cast: false });
  box([L.x1 - 0.012, 0, L.locker.z1], [L.x1, 0.07, L.z1], skirt, 'skirt_e', { collider: false, cast: false });

  // ---- The shelf: four angle posts, a low board (the pullables) and an upper board with boxes on it.
  const S = L.shelf;
  const shelfPaint = kit.surface({ color: 0x5d6b62, roughness: 0.55, metalness: 0.45 });
  for (const x of [S.x0, S.x1 - 0.03]) for (const z of [S.z0, S.z1 - 0.03]) box([x, 0, z], [x + 0.03, 0.9, z + 0.03], shelfPaint, 'shelf_post', { surface: 'metal' });
  box([S.x0, S.low - 0.012, S.z0], [S.x1, S.low, S.z1], shelfPaint, 'shelf_low', { surface: 'metal' });
  box([S.x0, S.high - 0.012, S.z0], [S.x1, S.high, S.z1], shelfPaint, 'shelf_high', { surface: 'metal' });
  box([S.x0, 0.88, S.z0], [S.x1, 0.9, S.z1], shelfPaint, 'shelf_top', { surface: 'metal' });
  const card = kit.surface({ color: 0xa88a5c, roughness: 0.9 });
  box([S.x0 + 0.06, S.high, S.z0 + 0.04], [S.x0 + 0.42, S.high + 0.24, S.z1 - 0.04], card, 'shelf_box', { surface: 'cardboard' });
  box([S.x0 + 0.5, S.high, S.z0 + 0.06], [S.x0 + 0.8, S.high + 0.16, S.z1 - 0.06], kit.surface({ color: 0x9a7d52, roughness: 0.9 }), 'shelf_box', { surface: 'cardboard' });
  // A white label strip along the low board's front edge (the evidence numbers).
  const labelMat = kit.surface({ color: 0xe4e0d4, roughness: 0.8 });
  box([S.x0 + 0.1, S.low - 0.011, S.z0 - 0.002], [S.x1 - 0.1, S.low - 0.002, S.z0], labelMat, 'shelf_label', { collider: false, cast: false });

  // ---- The coins' tray on the near side of the trench: a steel dish ringed with yellow tape (the marked drop).
  const trayG = new THREE.CylinderGeometry(0.07, 0.06, 0.012, 24);
  const tapeG = new THREE.RingGeometry(0.075, 0.1, 32);
  geos.push(trayG, tapeG);
  const tray = new THREE.Mesh(trayG, steel);
  tray.position.set(L.tray[0], 0.006, L.tray[1]);
  tray.castShadow = true;
  tray.receiveShadow = true;
  root.add(tray);
  colliders.push({ shape: 'cylinder', pos: [L.tray[0], 0.005, L.tray[1]], halfHeight: 0.005, radius: 0.07, tag: 'tray', surface: 'metal' });
  const tape = new THREE.Mesh(tapeG, kit.surface({ color: 0xb8961e, roughness: 0.9 }));
  tape.rotation.x = -Math.PI / 2;
  tape.position.set(L.tray[0], 0.0015, L.tray[1]);
  root.add(tape);

  // ---- The locker against the east wall: body, its door with the vent grille low on it, the inner floor.
  const K = L.locker;
  const G = L.grille;
  const dx0 = K.x0;
  const dx1 = K.x0 + K.door;
  box([dx1, 0, K.z0], [K.x1, K.floor, K.z1], lockerMat, 'locker_plinth', { surface: 'metal' });
  box([dx1, 0, K.z0], [K.x1, K.h, K.z0 + 0.012], lockerMat, 'locker_side', { surface: 'metal', nav: 'obstacle' });
  box([dx1, 0, K.z1 - 0.012], [K.x1, K.h, K.z1], lockerMat, 'locker_side', { surface: 'metal', nav: 'obstacle' });
  box([K.x1 - 0.012, 0, K.z0], [K.x1, K.h, K.z1], lockerMat, 'locker_back', { surface: 'metal' });
  box([dx1, K.h - 0.012, K.z0], [K.x1, K.h, K.z1], lockerMat, 'locker_top', { surface: 'metal' });
  const doorMat = kit.surface({ texture: 'tex_steel_locker_grey', wet: false, tint: 0xa8b0b4 });
  // The door around the grille's hole: below, above, and either side.
  box([dx0, 0, K.z0], [dx1, G.y0, K.z1], doorMat, 'locker_door', { surface: 'metal', nav: 'obstacle' });
  box([dx0, G.y1, K.z0], [dx1, K.h, K.z1], doorMat, 'locker_door', { surface: 'metal', nav: 'obstacle' });
  box([dx0, G.y0, K.z0], [dx1, G.y1, G.z0], doorMat, 'locker_door', { surface: 'metal' });
  box([dx0, G.y0, G.z1], [dx1, G.y1, K.z1], doorMat, 'locker_door', { surface: 'metal' });
  // The grille: vertical bars 4 mm wide with 1 cm gaps (drawn), one thin collider over the hole (tagged: the magnet's line
  // passes it when the item fits; the rat does not).
  const barMat = kit.surface({ color: 0x9aa0a6, roughness: 0.4, metalness: 0.75 });
  const barG = new THREE.BoxGeometry(K.door * 0.6, G.y1 - G.y0, G.bar);
  geos.push(barG);
  for (let z = G.z0; z <= G.z1 - G.bar + 1e-6; z += G.bar + G.gap) {
    const b = new THREE.Mesh(barG, barMat);
    b.position.set((dx0 + dx1) / 2, (G.y0 + G.y1) / 2, z + G.bar / 2);
    b.castShadow = true;
    root.add(b);
  }
  colliders.push(boxFromBounds([dx0 + 0.006, G.y0, G.z0], [dx1 - 0.006, G.y1, G.z1], { tag: 'locker_grille', surface: 'metal' }));
  // A handle, a number plate, the lock.
  const chrome = kit.surface({ color: 0xc8ccd0, roughness: 0.25, metalness: 0.9 });
  box([dx0 - 0.02, 0.95, K.z1 - 0.08], [dx0, 1.12, K.z1 - 0.06], chrome, 'locker_handle', { collider: false });
  box([dx0 - 0.002, 1.5, K.z0 + 0.15], [dx0, 1.56, K.z1 - 0.15], labelMat, 'locker_plate', { collider: false, cast: false });
  // The neighbour lockers, shut (the room's look).
  for (const [z0, z1] of [[K.z1 + 0.01, K.z1 + 0.51], [K.z1 + 0.52, K.z1 + 1.02]] as Array<[number, number]>) box([dx0, 0, z0], [K.x1, K.h, z1], lockerMat, 'locker_next', { surface: 'metal', nav: 'obstacle' });
  // Inside, a dim back: the inner floor's darker paint.
  box([dx1 + 0.001, K.floor - 0.002, K.z0 + 0.012], [K.x1 - 0.012, K.floor, K.z1 - 0.012], dark, 'locker_floor', { collider: false, cast: false });

  // ---- The pullables (small metal props) and their looks.
  const brass = kit.surface({ color: 0xc8a050, roughness: 0.3, metalness: 0.9 });
  const nickel = kit.surface({ color: 0xc4c6c8, roughness: 0.3, metalness: 0.9 });
  const keyRing = (r: number, n: number, mat: THREE.Material): THREE.Group => {
    const g = new THREE.Group();
    const ring = new THREE.TorusGeometry(r, 0.0016, 8, 24);
    const shank = new THREE.BoxGeometry(0.036, 0.0024, 0.008);
    const bow = new THREE.CylinderGeometry(0.0095, 0.0095, 0.0024, 16);
    geos.push(ring, shank, bow);
    const rm = new THREE.Mesh(ring, nickel);
    rm.rotation.x = Math.PI / 2;
    rm.castShadow = true;
    g.add(rm);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 1.2 - 0.6;
      const k = new THREE.Group();
      const s = new THREE.Mesh(shank, mat);
      s.position.x = 0.03;
      const b = new THREE.Mesh(bow, mat);
      b.position.x = 0.009;
      s.castShadow = true;
      k.add(s, b);
      k.position.set(Math.cos(a) * r, (i % 2) * 0.0025, Math.sin(a) * r);
      k.rotation.y = -a;
      g.add(k);
    }
    return g;
  };
  const props: PropSpec[] = [];
  const pullables: Pullable[] = [];
  {
    const mesh = keyRing(0.01, 2, brass);
    const pos = onLow(L.keys[0], L.keys[1], 0.003);
    props.push({ id: 'keys', shape: 'box', half: [0.03, 0.003, 0.016], pos, yaw: 0.3, mass: 0.012, mesh, carry: { itemId: 'loose_key', prompt: 'Pick up the keys' } });
    pullables.push({ id: 'keys', point: pos, kind: 'key', prompt: 'Pull keys' });
  }
  {
    const coinG = new THREE.CylinderGeometry(0.0105, 0.0105, 0.0017, 20);
    geos.push(coinG);
    const mesh = new THREE.Group();
    const c1 = new THREE.Mesh(coinG, kit.surface({ color: 0xb8bcc0, roughness: 0.35, metalness: 0.85 }));
    const c2 = new THREE.Mesh(coinG, kit.surface({ color: 0xb87a40, roughness: 0.4, metalness: 0.85 }));
    c2.position.set(0.006, 0.0017, 0.003);
    c1.castShadow = true;
    c2.castShadow = true;
    mesh.add(c1, c2);
    const pos = onLow(L.coins[0], L.coins[1], 0.0017);
    props.push({ id: 'coins', shape: 'cylinder', half: [0.0105, 0.0017, 0.0105], pos, mass: 0.008, mesh, carry: { itemId: 'loose_coin', prompt: 'Pick up the coins' } });
    pullables.push({ id: 'coins', point: pos, kind: 'coin', prompt: 'Pull coins', drop: [L.tray[0], 0.014, L.tray[1]] });
  }
  {
    const mesh = new THREE.Group();
    const wire = new THREE.CylinderGeometry(0.0007, 0.0007, 0.026, 6);
    const head = new THREE.BoxGeometry(0.005, 0.0022, 0.004);
    geos.push(wire, head);
    for (const z of [-0.0016, 0.0016]) {
      const w = new THREE.Mesh(wire, nickel);
      w.rotation.z = Math.PI / 2;
      w.position.z = z;
      mesh.add(w);
    }
    const h = new THREE.Mesh(head, nickel);
    h.position.x = 0.012;
    mesh.add(h);
    const pos = onLow(L.pin[0], L.pin[1], 0.0015);
    props.push({ id: 'pin', shape: 'box', half: [0.014, 0.0015, 0.003], pos, yaw: -0.4, mass: 0.002, mesh, carry: { itemId: 'loose_pin', prompt: 'Pick up the pin' } });
    pullables.push({ id: 'pin', point: pos, kind: 'pin', prompt: 'Pull pin' });
  }
  // Capsule tubes inside the locker, lying along x (pointing out through the grille), and the big ring of keys behind them.
  const tubeG = new THREE.CylinderGeometry(0.004, 0.004, 0.044, 12);
  const capG = new THREE.CylinderGeometry(0.0043, 0.0043, 0.01, 12);
  geos.push(tubeG, capG);
  const alu = kit.surface({ color: 0xd2d4d6, roughness: 0.3, metalness: 0.85 });
  const red = kit.surface({ color: 0xc42a1e, roughness: 0.45, metalness: 0.2 });
  const grilleSpec = { tag: 'locker_grille', gap: G.gap, depth: K.door + 0.004 };
  for (const t of L.tubes) {
    const mesh = new THREE.Group();
    const body = new THREE.Mesh(tubeG, alu);
    body.rotation.z = Math.PI / 2;
    const cap = new THREE.Mesh(capG, red);
    cap.rotation.z = Math.PI / 2;
    cap.position.x = 0.025;
    body.castShadow = true;
    mesh.add(body, cap);
    const pos: Vec3Tuple = [dx1 + 0.11, K.floor + 0.004 + 0.0005, t.z];
    props.push({ id: t.id, shape: 'box', half: [0.027, 0.004, 0.004], pos, mass: 0.006, mesh, carry: { itemId: 'capsule_tube', prompt: 'Pick up the capsule tube' } });
    pullables.push({ id: t.id, point: pos, kind: 'capsule', grille: grilleSpec, prompt: 'Pull capsule tube' });
  }
  {
    const mesh = keyRing(0.014, 4, kit.surface({ color: 0x9a9ea2, roughness: 0.35, metalness: 0.85 }));
    const pos: Vec3Tuple = [L.ring[0], K.floor + 0.004 + 0.0005, L.ring[1]];
    props.push({ id: 'key_bunch', shape: 'box', half: [0.045, 0.004, 0.035], pos, yaw: 0.2, mass: 0.04, mesh, carry: { itemId: 'loose_key', prompt: 'Pick up the keys' } });
    pullables.push({ id: 'key_bunch', point: pos, kind: 'key', size: 0.025, grille: grilleSpec, prompt: 'Pull keys' });
  }

  // ---- Lights: two ceiling panels, a bulb over the locker, a bulb over the shelf; render only fills.
  const panelMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8eef8, roughness: 0.6, emissive: 0xdfe8ff, emissiveIntensity: 1.4 }));
  const panelG = new THREE.BoxGeometry(1.2, 0.03, 0.3);
  geos.push(panelG);
  const lamps: Array<{ id: string; pos: Vec3Tuple; color: number; intensity: number; distance: number; panel?: boolean }> = [
    { id: 'panel_w', pos: [-1.4, W - 0.05, 0.6], color: 0xdfe8ff, intensity: 7.0, distance: 6.5, panel: true },
    { id: 'panel_e', pos: [1.4, W - 0.05, 0.6], color: 0xdfe8ff, intensity: 7.0, distance: 6.5, panel: true },
    { id: 'shelf_bulb', pos: [-1.4, 1.6, 1.0], color: 0xffd2a0, intensity: 3.2, distance: 3.6 },
    { id: 'locker_bulb', pos: [1.5, 1.4, 0.7], color: 0xf4f0ff, intensity: 3.0, distance: 3.4 },
    { id: 'south_bulb', pos: [-1.2, 2.0, -1.8], color: 0xffd2a0, intensity: 3.6, distance: 4.5 },
  ];
  for (const l of lamps) {
    const light = new THREE.PointLight(l.color, l.intensity, l.distance, 1.4);
    light.position.set(l.pos[0], l.pos[1], l.pos[2]);
    light.name = l.id;
    root.add(light);
    if (l.panel) {
      const pm = new THREE.Mesh(panelG, panelMat);
      pm.position.set(l.pos[0], W - 0.015, l.pos[2]);
      root.add(pm);
      practicals.push({ light, lightBase: l.intensity, material: panelMat, emissiveBase: 1.4, minOn: 0.97 });
    } else {
      const bulbG = new THREE.SphereGeometry(0.035, 10, 8);
      geos.push(bulbG);
      const bm = kit.track(new THREE.MeshStandardMaterial({ color: 0x40382a, emissive: l.color, emissiveIntensity: 2.2, roughness: 0.5 }));
      const bulb = new THREE.Mesh(bulbG, bm);
      bulb.position.set(l.pos[0], l.pos[1] + 0.03, l.pos[2]);
      root.add(bulb);
      practicals.push({ light, lightBase: l.intensity, material: bm, emissiveBase: 2.2, minOn: 0.95 });
    }
  }
  for (const [x, y, z] of [[0, 1.2, 0.4], [-1.4, 0.5, 0.2], [1.3, 0.5, 0.7], [-1.4, 0.6, -1.6], [-1.3, 0.4, 2.4]] as Array<[number, number, number]>) {
    const f = new THREE.PointLight(0xc8d4e8, 2.0, 4.5, 1.0);
    f.position.set(x, y, z);
    f.name = 'magnet_fill';
    f.userData['noLight'] = true;
    root.add(f);
  }

  // ---- Small things (the small detail rule): a paper scrap, a cigarette butt, a rubber band, a stray coin by the wall,
  // a cable run along the north wall, shoe prints, grime by the trench.
  const place = (id: string, x: number, y: number, z: number, ry = 0, s = 1): void => {
    const o = pk.object(id);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.setScalar(s);
    root.add(o);
  };
  place('paper_scrap', 0.6, 0, -0.6, 0.6);
  place('cigarette_butt', 1.9, 0, -1.4, 2.0);
  place('rubber_band', -0.2, 0, 2.2, 0.2);
  place('paper_ball', 2.2, 0, 2.5, 1.1);
  place('cable_run', 0.2, 0, L.z1 - 0.03, 0);
  const decals = new DecalBatch(10, [L.x0, L.z0]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_wet_shoe_prints', 0.4, -0.4, 0.3, 0.9),
    d('decal_wet_shoe_prints', 1.2, 1.9, 1.6, 0.8),
    d('decal_grime_smudge', -0.2, 0.25, 0.9, 0.7),
    d('decal_receipt_crumpled', 0.9, -2.0, 1.2, 0.4),
    d('decal_dust_footprints_rat', -1.0, -1.2, 0.0, 0.5),
    d('decal_cigarette_butts', 2.1, -0.5, 0.2, 0.45),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  const v = (p: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
  const keysStand: Vec3Tuple = [L.keys[0], 0, Tr.z0 - 0.1];
  const farZ = L.keys[1] - L.farDist - 0.12;
  const lockerStand: Vec3Tuple = [dx0 - 0.6, 0, L.tubes[0].z];
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v([0.4, 0, -1.6]), yaw: 0 },
    // At the trench's south lip facing the keys (the frame sequence's station too), 3.4 m from them, before the locker.
    pull_keys: { pos: v(keysStand), yaw: 0 },
    s_magnet: { pos: v(keysStand), yaw: 0 },
    pull_coins: { pos: v([L.coins[0], 0, Tr.z0 - 0.1]), yaw: 0 },
    pull_far: { pos: v([L.keys[0], 0, farZ]), yaw: 0 },
    pull_locker: { pos: v(lockerStand), yaw: Math.PI / 2 },
    keys: { pos: v([L.keys[0], S.low, L.keys[1]]), yaw: 0 },
    tray: { pos: v([L.tray[0], 0, L.tray[1]]), yaw: 0 },
    locker: { pos: v([dx0, 0, (K.z0 + K.z1) / 2]), yaw: -Math.PI / 2 },
  };
  const kx = keysStand[0];
  const kz = keysStand[2];
  const midZ = (kz + L.keys[1]) / 2;

  return {
    id: 'magnet_lab',
    root,
    colliders,
    navSources,
    anchors,
    indoor: true,
    env: 'interior',
    look: { envScale: 1.6, hemiGround: 0x3a342c, fogColor: 0x0e1218, vignette: 0.4, fillReach: 2.0 },
    cameraPoses: {
      overview: { pos: [0.4, 2.0, -2.2], target: [0, 0, 0.8] },
      // The keys' flight across the trench: from Haru's right (west: facing north his right is -x, the charm's side), and
      // three quarters from behind his right.
      magnet_side: { pos: [kx - 0.9, 0.13, midZ - 0.16], target: [kx, 0.07, midZ - 0.16] },
      magnet_three_quarter: { pos: [kx - 0.26, 0.15, kz - 0.26], target: [kx + 0.08, 0.07, kz + 0.75] },
      // The locker's grille from the west at rat height, and the shelf at rat height across the trench.
      grille: { pos: [lockerStand[0] - 0.25, 0.22, lockerStand[2] - 0.5], target: [dx0, 0.1, (G.z0 + G.z1) / 2] },
      shelf: { pos: [kx + 0.2, 0.25, kz - 0.3], target: [kx + 0.2, 0.05, L.keys[1]] },
    },
    practicals,
    exposureBoost: 1.6,
    shadow: { center: new THREE.Vector3(0, 0, 0.5), halfSize: 4.5, follow: true },
    groundY: 0,
    ratNav: { min: [L.x0, L.z0], max: [L.x1, L.z1] },
    props,
    pullables,
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      pk.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const magnetLab: RegionModule = {
  id: 'magnet_lab',
  build: (ctx) => build(ctx),
};
