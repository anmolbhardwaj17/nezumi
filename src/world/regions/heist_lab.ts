import * as THREE from 'three';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import type { Practical } from '../../render/materials';
import type { Vec3Tuple } from '../../core/events';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileForMaterial, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { DecalBatch, type DecalPlacement } from '../prefabs/decals';
import { HeistSet } from '../heist/heistSet';
import { KEYPAD } from '../../systems/heist';

/**
 * heist_lab (P5-015, a debug region, not in the story): a corner of a police station at night where the heist toolkit is built
 * and tested (GAME.md "Chapter 4 systems", Heist toolkit). Real meters, x east, z north, the vinyl floor at y 0, ceiling 2.6 m.
 *
 *   back hall    the south strip (z -2.4 to -1.12) behind the office wall, where Haru starts (`start`, facing north).
 *   vents        two open wall vents in that wall (`vent_a` west at x -1.0, `vent_b` east at x 1.0), 0.26 by 0.24 m; walking
 *                into either commits to it (`heist:entry`, the commit zone just inside each).
 *   desk         a steel desk on the west side, its pedestal's bottom drawer facing south (`desk`): `interact` pulls it open
 *                (an evidence locker key on a tag inside).
 *   keypad       the 3 by 4 floor pad in front of the evidence room's sliding door in the north wall (`keypad`, the 1 2 3 row
 *                by the door); the right code slides the door open; three wrongs in a row flash the red alarm lamp over it.
 *   guard room   past the east doorway (x 3.0): the officer's post (`guard_post`) when a mission puts one there, and where he
 *                stands to look at the pad after an alarm (`guard_watch`).
 *   evidence     the small room behind the door (`evidence_in`).
 *
 * Mission HEISTLAB runs it (the entry choice, then the drawer and the keypad in either order, then the evidence room).
 * Scenario heist_lab (`heist_lab.js`).
 */
export const HEIST_LAB = {
  x0: -3.0,
  x1: 3.0,
  z0: -2.4,
  z1: 2.6,
  wallHeight: 2.6,
  wall: 0.12,
  /** The office wall with the vents (its south face), the vents' middles (x), their size. */
  partition: -1.12,
  vents: [
    { id: 'vent_a', x: -1.0 },
    { id: 'vent_b', x: 1.0 },
  ],
  vent: { w: 0.26, h: 0.24 },
  start: [0, 0, -1.8] as Vec3Tuple,
  /** The desk (x, z bounds, top), its pedestal (east end) and the bottom drawer. */
  desk: { min: [-2.45, 1.45] as [number, number], max: [-1.2, 2.1] as [number, number], top: 0.74 },
  pedestal: { x0: -1.62, x1: -1.2 },
  drawer: { w: 0.38, h: 0.22, d: 0.5, y0: 0.035 },
  /** The keypad's middle (yaw 0: the 1 2 3 row by the north wall), the door's opening (x) and its height. */
  pad: [1.5, 0, 0] as Vec3Tuple,
  /** Floor between the pad's head and the north wall (m): room for the camera over a rat on the 1 2 3 row. */
  padGap: 0.3,
  door: { x0: 1.05, x1: 1.95, h: 2.0, slide: 0.55 },
  evidence: { x0: 0.6, x1: 2.4, z1: 4.2 },
  east: { x: 3.0, z0: 0.4, z1: 1.3, x1: 5.0 },
} as const;

/** The pad's middle: its head (with the read out) against the north wall. */
export function heistPad(): Vec3Tuple {
  const D = KEYPAD.rows * (KEYPAD.plate + KEYPAD.gap) + 0.07;
  return [HEIST_LAB.pad[0], 0, HEIST_LAB.z1 - D / 2 - HEIST_LAB.padGap];
}

async function build(_ctx: BuildContext): Promise<BuiltRegion> {
  const L = HEIST_LAB;
  const root = new THREE.Group();
  root.name = 'heist_lab';
  const kit = new SurfaceKit();
  const props = new PropKit();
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

  // ---- Floors, walls, ceiling. The office (x0..x1, partition..z1), the back hall south of it, the guard room east, the
  // evidence room north.
  const floor = kit.surface({ texture: 'tex_vinyl_koban_floor', wet: false });
  const hallFloor = kit.surface({ texture: 'tex_vinyl_koban_floor', wet: false, tint: 0xb8b2a6 });
  const wallMat = kit.surface({ texture: 'tex_wall_station_beige', wet: false });
  const hallWall = kit.surface({ texture: 'tex_wall_station_beige', wet: false, tint: 0xc4bcae });
  const ceil = kit.surface({ texture: 'tex_ceiling_tile', wet: false });
  const locker = kit.surface({ texture: 'tex_steel_locker_grey', wet: false });
  box([L.x0, -0.2, L.partition + T], [L.x1, 0, L.z1], floor, 'floor_office', { surface: 'tile', cast: false, nav: 'floor' });
  box([L.x0, -0.2, L.z0], [L.x1, 0, L.partition + T], hallFloor, 'floor_hall', { surface: 'tile', cast: false, nav: 'floor' });
  box([L.east.x, -0.2, L.partition + T], [L.east.x1, 0, L.z1], hallFloor, 'floor_guard', { surface: 'tile', cast: false, nav: 'floor' });
  box([L.evidence.x0, -0.2, L.z1], [L.evidence.x1, 0, L.evidence.z1], floor, 'floor_evidence', { surface: 'tile', cast: false, nav: 'floor' });
  // Outer walls.
  box([L.x0 - T, 0, L.z0 - T], [L.east.x1 + T, W, L.z0], hallWall, 'wall_s', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, 0, L.z0], [L.x0, W, L.z1 + T], wallMat, 'wall_w', { cast: false, nav: 'obstacle' });
  box([L.east.x1, 0, L.z0], [L.east.x1 + T, W, L.z1 + T], hallWall, 'wall_far_e', { cast: false, nav: 'obstacle' });
  // The hall's east end is closed off at x1 (the guard room is reached from the office only).
  box([L.x1, 0, L.z0], [L.x1 + T, W, L.partition + T], hallWall, 'wall_hall_e', { cast: false, nav: 'obstacle' });
  box([L.x1, 0, L.partition + T], [L.east.x1, W, L.partition + T + T], hallWall, 'wall_guard_s', { cast: false, nav: 'obstacle' });
  // The office wall with the two vents (gaps at the floor, lintels over them).
  {
    const z0 = L.partition;
    const z1 = L.partition + T;
    const xs = L.vents.map((v) => v.x).sort((a, b) => a - b);
    let x = L.x0;
    for (const vx of xs) {
      box([x, 0, z0], [vx - L.vent.w / 2, W, z1], wallMat, 'partition', { cast: false, nav: 'obstacle' });
      box([vx - L.vent.w / 2, L.vent.h, z0], [vx + L.vent.w / 2, W, z1], wallMat, 'partition_lintel', { cast: false });
      x = vx + L.vent.w / 2;
    }
    box([x, 0, z0], [L.x1, W, z1], wallMat, 'partition', { cast: false, nav: 'obstacle' });
  }
  // The east wall with the guard room doorway.
  box([L.x1, 0, L.partition + T], [L.x1 + T, W, L.east.z0], wallMat, 'wall_e', { cast: false, nav: 'obstacle' });
  box([L.x1, 0, L.east.z1], [L.x1 + T, W, L.z1], wallMat, 'wall_e', { cast: false, nav: 'obstacle' });
  box([L.x1, 2.1, L.east.z0], [L.x1 + T, W, L.east.z1], wallMat, 'wall_e_lintel', { cast: false });
  // The north wall with the evidence door's opening; the evidence room's walls.
  box([L.x0, 0, L.z1], [L.door.x0, W, L.z1 + T], wallMat, 'wall_n', { cast: false, nav: 'obstacle' });
  box([L.door.x1, 0, L.z1], [L.east.x1, W, L.z1 + T], wallMat, 'wall_n', { cast: false, nav: 'obstacle' });
  box([L.door.x0, L.door.h, L.z1], [L.door.x1, W, L.z1 + T], wallMat, 'wall_n_lintel', { cast: false });
  box([L.evidence.x0 - T, 0, L.z1 + T], [L.evidence.x0, W, L.evidence.z1], locker, 'ev_wall_w', { cast: false, nav: 'obstacle' });
  box([L.evidence.x1, 0, L.z1 + T], [L.evidence.x1 + T, W, L.evidence.z1], locker, 'ev_wall_e', { cast: false, nav: 'obstacle' });
  box([L.evidence.x0 - T, 0, L.evidence.z1], [L.evidence.x1 + T, W, L.evidence.z1 + T], locker, 'ev_wall_n', { cast: false, nav: 'obstacle' });
  box([L.x0 - T, W, L.z0 - T], [L.east.x1 + T, W + 0.12, L.evidence.z1 + T], ceil, 'ceiling', { cast: false });
  // Skirting: a dark rubber band at the foot of the office walls.
  const skirt = kit.surface({ color: 0x2b2a28, roughness: 0.8 });
  box([L.x0, 0, L.z1 - 0.012], [L.door.x0, 0.07, L.z1], skirt, 'skirt_n', { collider: false, cast: false });
  box([L.door.x1, 0, L.z1 - 0.012], [L.x1, 0.07, L.z1], skirt, 'skirt_n', { collider: false, cast: false });
  box([L.x0, 0, L.partition + T], [L.x0 + 0.012, 0.07, L.z1], skirt, 'skirt_w', { collider: false, cast: false });

  // ---- The vents: a galvanised liner round each opening (the duct mouth) and its grille lying beside it on the hall floor.
  const galv = kit.surface({ color: 0x9aa1a8, roughness: 0.45, metalness: 0.7 });
  const grilleMat = kit.surface({ color: 0xc9c6bc, roughness: 0.55, metalness: 0.35 });
  for (const v of L.vents) {
    const x0 = v.x - L.vent.w / 2;
    const x1 = v.x + L.vent.w / 2;
    const z0 = L.partition - 0.01;
    const z1 = L.partition + T + 0.01;
    box([x0 - 0.012, 0, z0], [x0, L.vent.h + 0.012, z1], galv, `${v.id}_liner`, { collider: false });
    box([x1, 0, z0], [x1 + 0.012, L.vent.h + 0.012, z1], galv, `${v.id}_liner`, { collider: false });
    box([x0, L.vent.h, z0], [x1, L.vent.h + 0.012, z1], galv, `${v.id}_liner`, { collider: false });
    // The grille, unscrewed and leaning on the wall beside the mouth (louvres as thin bars).
    const g = new THREE.Group();
    g.position.set(v.x + (v.x < 0 ? -0.34 : 0.34), 0, L.partition - 0.05);
    g.rotation.x = -0.18;
    const frame = new THREE.BoxGeometry(L.vent.w + 0.04, L.vent.h + 0.04, 0.012);
    geos.push(frame);
    const fm = new THREE.Mesh(frame, grilleMat);
    fm.position.y = (L.vent.h + 0.04) / 2;
    fm.castShadow = true;
    g.add(fm);
    const bar = new THREE.BoxGeometry(L.vent.w, 0.012, 0.018);
    geos.push(bar);
    for (let k = 0; k < 5; k++) {
      const b = new THREE.Mesh(bar, skirt);
      b.position.set(0, 0.05 + k * 0.042, -0.012);
      b.rotation.x = 0.5;
      g.add(b);
    }
    root.add(g);
  }

  // ---- The desk: a steel police desk, its top on two ends; the west end open (a kneehole), the east end a pedestal of
  // drawers whose bottom drawer is the heist's.
  const deskPaint = kit.surface({ color: 0x5d6b62, roughness: 0.55, metalness: 0.45 });
  const deskTop = kit.surface({ texture: 'tex_desk_veneer', wet: false });
  const D = L.desk;
  const P = L.pedestal;
  box([D.min[0], D.top - 0.03, D.min[1]], [D.max[0], D.top, D.max[1]], deskTop, 'desk_top', { surface: 'wood', nav: 'obstacle' });
  box([D.min[0], 0, D.min[1] + 0.02], [D.min[0] + 0.03, D.top - 0.03, D.max[1] - 0.02], deskPaint, 'desk_end_w', { surface: 'metal', nav: 'obstacle' });
  box([D.min[0] + 0.03, 0.25, D.max[1] - 0.04], [P.x0, D.top - 0.03, D.max[1] - 0.02], deskPaint, 'desk_modesty', { surface: 'metal' });
  // The pedestal: sides, back, a plinth, the upper drawers' block; the bottom drawer's bay is open in front.
  const dr = L.drawer;
  const bayTop = dr.y0 + dr.h + 0.01;
  box([P.x0, 0, D.min[1]], [P.x0 + 0.02, D.top - 0.03, D.max[1]], deskPaint, 'pedestal', { surface: 'metal', nav: 'obstacle' });
  box([P.x1 - 0.02, 0, D.min[1]], [P.x1, D.top - 0.03, D.max[1]], deskPaint, 'pedestal', { surface: 'metal', nav: 'obstacle' });
  box([P.x0 + 0.02, 0, D.max[1] - 0.02], [P.x1 - 0.02, D.top - 0.03, D.max[1]], deskPaint, 'pedestal_back', { surface: 'metal' });
  box([P.x0 + 0.02, 0, D.min[1] + 0.02], [P.x1 - 0.02, dr.y0, D.max[1] - 0.02], skirt, 'pedestal_plinth', { surface: 'metal', collider: false });
  box([P.x0 + 0.02, bayTop, D.min[1]], [P.x1 - 0.02, D.top - 0.03, D.max[1] - 0.02], deskPaint, 'pedestal_block', { surface: 'metal' });
  // The block's two drawer fronts (shut, a pull each) and the seams between them.
  const chrome = kit.surface({ color: 0xc8ccd0, roughness: 0.25, metalness: 0.9 });
  for (const [y0, y1] of [[bayTop + 0.008, 0.49], [0.5, D.top - 0.04]] as Array<[number, number]>) {
    box([P.x0 + 0.03, y0, D.min[1] - 0.012], [P.x1 - 0.03, y1, D.min[1]], deskPaint, 'pedestal_front', { collider: false });
    box([(P.x0 + P.x1) / 2 - 0.08, y1 - 0.06, D.min[1] - 0.026], [(P.x0 + P.x1) / 2 + 0.08, y1 - 0.048, D.min[1] - 0.012], chrome, 'pedestal_pull', { collider: false });
  }
  // The bottom drawer's bay is solid to the rat while the drawer is shut (its front is the drawer's own).
  colliders.push(boxFromBounds([P.x0, 0, D.min[1]], [P.x1, bayTop, D.max[1]], { tag: 'pedestal_bay', surface: 'metal' }));
  // On the desk: a lamp (a practical), a tray of papers, a mug.
  const lampShade = kit.track(new THREE.MeshStandardMaterial({ color: 0x2a3a30, roughness: 0.5, metalness: 0.5, emissive: 0xffd9a0, emissiveIntensity: 0.25 }));
  const deskLamp = new THREE.Group();
  deskLamp.position.set(-2.1, D.top, 1.95);
  {
    const baseG = new THREE.CylinderGeometry(0.07, 0.08, 0.02, 16);
    const armG = new THREE.CylinderGeometry(0.008, 0.008, 0.36, 8);
    const shadeG = new THREE.ConeGeometry(0.09, 0.12, 16, 1, true);
    geos.push(baseG, armG, shadeG);
    const b = new THREE.Mesh(baseG, lampShade);
    b.position.y = 0.01;
    const a = new THREE.Mesh(armG, chrome);
    a.position.set(0.04, 0.19, -0.02);
    a.rotation.z = -0.25;
    const sh = new THREE.Mesh(shadeG, lampShade);
    sh.position.set(0.1, 0.36, -0.02);
    sh.rotation.z = 0.6;
    deskLamp.add(b, a, sh);
    const l = new THREE.PointLight(0xffc98a, 2.2, 3.2, 1.6);
    l.position.set(0.14, 0.3, -0.02);
    l.name = 'desk_lamp';
    deskLamp.add(l);
    practicals.push({ light: l, lightBase: 2.2, material: lampShade, emissiveBase: 0.25, minOn: 0.95 });
  }
  root.add(deskLamp);
  const paper = kit.surface({ color: 0xe8e2d2, roughness: 0.9 });
  box([-2.0, D.top, 1.55], [-1.7, D.top + 0.03, 1.78], paper, 'desk_papers', { collider: false });
  const mugG = new THREE.CylinderGeometry(0.04, 0.036, 0.09, 14);
  geos.push(mugG);
  const mug = new THREE.Mesh(mugG, kit.surface({ color: 0xf0ece0, roughness: 0.4 }));
  mug.position.set(-1.45, D.top + 0.045, 1.7);
  mug.castShadow = true;
  root.add(mug);
  // A chair pushed back from the kneehole (seat, a stem, a five star base).
  {
    const seat = kit.surface({ color: 0x23262b, roughness: 0.8 });
    box([-2.15, 0.44, 0.95], [-1.7, 0.5, 1.38], seat, 'chair_seat', { surface: 'cloth', nav: 'obstacle' });
    box([-2.15, 0.5, 0.92], [-1.7, 0.95, 0.98], seat, 'chair_back', { surface: 'cloth' });
    box([-1.94, 0.06, 1.15], [-1.9, 0.44, 1.19], chrome, 'chair_stem', { surface: 'metal' });
    box([-2.12, 0.02, 1.15], [-1.72, 0.06, 1.19], seat, 'chair_foot', { surface: 'metal', collider: false });
    box([-1.94, 0.02, 0.98], [-1.9, 0.06, 1.36], seat, 'chair_foot', { surface: 'metal', collider: false });
  }

  // ---- The evidence room: lockers along its walls, the sliding door in its frame.
  for (let i = 0; i < 4; i++) box([L.evidence.x0 + 0.1 + i * 0.42, 0, L.evidence.z1 - 0.45], [L.evidence.x0 + 0.48 + i * 0.42, 1.8, L.evidence.z1 - 0.02], locker, 'ev_locker', { surface: 'metal', nav: 'obstacle' });
  const doorMat = kit.surface({ texture: 'tex_steel_locker_grey', wet: false, tint: 0x9aa4a8 });
  const doorObj = new THREE.Group();
  doorObj.position.set((L.door.x0 + L.door.x1) / 2, 0, L.z1 + T / 2);
  {
    const slab = new THREE.BoxGeometry(L.door.x1 - L.door.x0 + 0.02, L.door.h, 0.04);
    const win = new THREE.BoxGeometry(0.3, 0.4, 0.045);
    const plate = new THREE.BoxGeometry(0.2, 0.08, 0.046);
    geos.push(slab, win, plate);
    const s = new THREE.Mesh(slab, doorMat);
    s.position.y = L.door.h / 2;
    s.castShadow = true;
    s.receiveShadow = true;
    const w = new THREE.Mesh(win, kit.surface({ color: 0x1c2630, roughness: 0.15, metalness: 0.2, emissive: 0x0a1a24, emissiveIntensity: 1 }));
    w.position.y = 1.45;
    const pl = new THREE.Mesh(plate, chrome);
    pl.position.y = 1.15;
    doorObj.add(s, w, pl);
  }
  root.add(doorObj);
  const doorCollider = boxFromBounds([L.door.x0, 0, L.z1], [L.door.x1, L.door.h, L.z1 + T], { tag: 'evidence_door', surface: 'metal' });
  colliders.push(doorCollider);
  // The red alarm lamp over the door (dark until an alarm rings).
  const alarmMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x5a1010, roughness: 0.4, emissive: 0xff2a1a, emissiveIntensity: 0.2 }));
  const alarmLight = new THREE.PointLight(0xff2a1a, 0, 4.0, 1.5);
  alarmLight.position.set(L.door.x0 - 0.2, L.door.h + 0.2, L.z1 - 0.12);
  alarmLight.name = 'alarm_lamp';
  {
    const domeG = new THREE.SphereGeometry(0.06, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    geos.push(domeG);
    const dome = new THREE.Mesh(domeG, alarmMat);
    dome.rotation.x = Math.PI / 2;
    dome.position.copy(alarmLight.position).add(new THREE.Vector3(0, 0, 0.06));
    root.add(dome);
  }
  root.add(alarmLight);

  // ---- The heist set: the keypad (its door), the drawer (its key), the two vents' commit zones.
  const keyItem = new THREE.Group();
  {
    const brass = kit.surface({ color: 0xc8a050, roughness: 0.3, metalness: 0.9 });
    const tag = kit.surface({ color: 0xe8dcb8, roughness: 0.9 });
    const ring = new THREE.TorusGeometry(0.018, 0.0035, 8, 20);
    const shank = new THREE.BoxGeometry(0.05, 0.005, 0.01);
    const bit = new THREE.BoxGeometry(0.012, 0.005, 0.016);
    const card = new THREE.BoxGeometry(0.06, 0.003, 0.035);
    const env = new THREE.BoxGeometry(0.15, 0.004, 0.11);
    geos.push(ring, shank, bit, card, env);
    // A manila evidence envelope with the key lying on it, its paper tag beside.
    const e = new THREE.Mesh(env, kit.surface({ color: 0xc9a46a, roughness: 0.85 }));
    e.position.set(0, 0.002, 0);
    e.rotation.y = -0.15;
    const r = new THREE.Mesh(ring, brass);
    r.rotation.x = Math.PI / 2;
    r.position.set(-0.04, 0.008, 0);
    const sh = new THREE.Mesh(shank, brass);
    sh.position.set(0.005, 0.008, 0);
    const b = new THREE.Mesh(bit, brass);
    b.position.set(0.026, 0.008, 0.009);
    const c = new THREE.Mesh(card, tag);
    c.position.set(-0.075, 0.0055, 0.03);
    c.rotation.y = 0.5;
    keyItem.add(e, r, sh, b, c);
    keyItem.rotation.y = 0.3;
    // Toward the back of the part that slides out (5 cm in front of the desk's face once open): the front panel does not hide it.
    keyItem.position.z = -0.05;
  }
  const pad = heistPad();
  const heist = new HeistSet({
    keypads: [
      {
        id: 'evidence',
        pos: pad,
        yaw: 0,
        code: null,
        door: { tag: 'evidence_door', object: doorObj, slide: [L.door.slide, 0, 0], collider: doorCollider, openCollider: boxFromBounds([L.door.x0 + L.door.slide, 0, L.z1], [L.door.x1, L.door.h, L.z1 + T], { surface: 'metal' }) },
        // The read out on the wall east of the door's frame (the door slides into that wall: never on the door).
        readout: [L.door.x1 + 0.2 - L.pad[0], (KEYPAD.rows * (KEYPAD.plate + KEYPAD.gap)) / 2 + 0.035 + L.padGap - 0.015],
        alarm: { light: alarmLight, material: alarmMat },
      },
    ],
    drawers: [{ id: 'desk', pos: [(P.x0 + P.x1) / 2, dr.y0, D.min[1] - 0.012], yaw: Math.PI, w: dr.w, h: dr.h, d: dr.d, item: { id: 'locker_key', object: keyItem } }],
    entries: L.vents.map((v) => ({ id: v.id, min: [v.x - L.vent.w / 2, -0.1, L.partition - 0.02] as Vec3Tuple, max: [v.x + L.vent.w / 2, 0.3, L.partition + T + 0.06] as Vec3Tuple })),
  });
  root.add(heist.root);
  colliders.push(...heist.colliders);
  // A rubber mat round the pad (the pad sits on it) and a sign plate on the wall over the read out.
  const mat = kit.surface({ texture: 'tex_rubber_mat_ribbed', wet: false, tint: 0x8a8a86 });
  const padW = KEYPAD.cols * (KEYPAD.plate + KEYPAD.gap) + 0.07;
  const padD = KEYPAD.rows * (KEYPAD.plate + KEYPAD.gap) + 0.07;
  box([pad[0] - padW / 2 - 0.12, 0, pad[2] - padD / 2 - 0.14], [pad[0] + padW / 2 + 0.12, 0.003, L.z1 - 0.012], mat, 'pad_mat', { collider: false, cast: false });

  // ---- Lights: two ceiling panels over the office, a wall light over the evidence door (the pad reads in it), the hall's
  // dim bulb, the guard room's lamp, the evidence room's strip.
  const panelMat = kit.track(new THREE.MeshStandardMaterial({ color: 0xe8eef8, roughness: 0.6, emissive: 0xdfe8ff, emissiveIntensity: 1.4 }));
  const panelG = new THREE.BoxGeometry(1.2, 0.03, 0.3);
  geos.push(panelG);
  const lamps: Array<{ id: string; pos: Vec3Tuple; color: number; intensity: number; distance: number; panel?: boolean }> = [
    { id: 'panel_w', pos: [-1.5, W - 0.05, 0.9], color: 0xdfe8ff, intensity: 7.5, distance: 6.5, panel: true },
    { id: 'panel_e', pos: [1.5, W - 0.05, 0.9], color: 0xdfe8ff, intensity: 7.5, distance: 6.5, panel: true },
    { id: 'door_light', pos: [1.5, 2.2, L.z1 - 0.15], color: 0xf4f0ff, intensity: 3.6, distance: 3.6 },
    { id: 'hall_bulb', pos: [0, 2.2, -1.8], color: 0xffd2a0, intensity: 4.0, distance: 5.0 },
    { id: 'guard_lamp', pos: [4.2, 2.1, 1.2], color: 0xffcc90, intensity: 4.5, distance: 5.0 },
    { id: 'evidence_strip', pos: [1.5, 2.2, 3.4], color: 0xd8e4ff, intensity: 3.0, distance: 3.6 },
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
  // Render only fills (the stealth light never reads them): faces turned from every lamp read as paint, not holes.
  for (const [x, y, z] of [[0, 1.4, 0.4], [-2.2, 0.9, 0.6], [2.2, 0.9, 1.6], [0, 0.9, -1.8]] as Array<[number, number, number]>) {
    const f = new THREE.PointLight(0xc8d4e8, 2.2, 5.0, 1.0);
    f.position.set(x, y, z);
    f.name = 'heist_fill';
    f.userData['noLight'] = true;
    root.add(f);
  }

  // ---- Small things (the small detail rule): a bin by the desk, a paper ball, a dropped pen, a cigarette butt, a coin
  // under the desk, a cable along the north wall, shoe prints, a coffee ringed paper, evidence tags in the evidence room.
  const place = (id: string, x: number, y: number, z: number, ry = 0, s = 1): void => {
    const o = props.object(id);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    o.scale.setScalar(s);
    root.add(o);
  };
  place('trash_bin', -2.7, 0, 1.15, 0.4);
  colliders.push({ shape: 'cylinder', pos: [-2.7, 0.17, 1.15], halfHeight: 0.17, radius: 0.14, tag: 'bin', surface: 'metal' });
  place('paper_ball', -2.45, 0, 0.75, 1.1);
  place('paper_scrap', 0.4, 0, 0.3, 0.6);
  place('cigarette_butt', 2.6, 0, -0.6, 2.0);
  place('coin', -1.9, 0, 1.8, 0.3);
  place('rubber_band', 0.9, 0, 1.7, 0.2);
  place('cable_run', -0.6, 0, L.z1 - 0.03, 0);
  const pen = new THREE.CylinderGeometry(0.004, 0.004, 0.14, 8);
  geos.push(pen);
  const penM = new THREE.Mesh(pen, kit.surface({ color: 0x1b2f6a, roughness: 0.4 }));
  penM.rotation.set(Math.PI / 2, 0, 0.7);
  penM.position.set(-0.5, 0.004, 1.1);
  penM.castShadow = true;
  root.add(penM);
  const decals = new DecalBatch(14, [L.x0, L.z0]);
  const d = (id: string, x: number, z: number, yaw: number, scale: number): DecalPlacement => ({ id, pos: [x, 0.002, z], yaw, scale, orient: 'ground' });
  decals.addAll([
    d('decal_wet_shoe_prints', 0.6, 0.6, 0.3, 0.9),
    d('decal_wet_shoe_prints', 2.3, 1.1, 1.6, 0.8),
    d('decal_coffee_ring_papers', -0.9, 1.9, 0.5, 0.6),
    d('decal_receipt_crumpled', 0.3, -1.7, 1.2, 0.4),
    d('decal_dust_footprints_rat', -1.5, -1.6, 0.0, 0.5),
    d('decal_grime_smudge', 1.4, -1.6, 0.9, 0.7),
    d('decal_evidence_tags', 1.2, 3.6, 0.4, 0.6),
    d('decal_cigarette_butts', 4.4, 0.4, 0.2, 0.45),
  ]);
  const decalsBuilt = decals.build();
  root.add(decalsBuilt.group);

  const v = (p: readonly [number, number, number]): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);
  const drawerFront = (P.x0 + P.x1) / 2;
  const anchors: BuiltRegion['anchors'] = {
    start: { pos: v(L.start), yaw: 0 },
    // The vents (their mouths on the hall side) and just inside each in the office.
    vent_a: { pos: v([L.vents[0].x, 0, L.partition - 0.04]), yaw: 0 },
    vent_b: { pos: v([L.vents[1].x, 0, L.partition - 0.04]), yaw: 0 },
    vent_a_in: { pos: v([L.vents[0].x, 0, L.partition + T + 0.25]), yaw: 0 },
    vent_b_in: { pos: v([L.vents[1].x, 0, L.partition + T + 0.25]), yaw: 0 },
    // In front of the drawer's handle (facing it), and its marker.
    desk: { pos: v([drawerFront, 0, D.min[1] - 0.14]), yaw: 0 },
    drawer: { pos: v([drawerFront, 0.12, D.min[1] - 0.06]), yaw: Math.PI },
    // The pad's middle (the marker), its south edge (where Haru steps on), the door's gap and the evidence room.
    keypad: { pos: v(pad), yaw: 0 },
    pad_edge: { pos: v([pad[0], 0, pad[2] - padD / 2 - 0.12]), yaw: 0 },
    door_gap: { pos: v([L.door.x0 + L.door.slide / 2, 0, L.z1 + T / 2]), yaw: 0 },
    evidence_in: { pos: v([L.door.x0 + L.door.slide / 2, 0, L.z1 + 0.7]), yaw: 0 },
    guard_post: { pos: v([4.25, 0, (L.east.z0 + L.east.z1) / 2]), yaw: -Math.PI / 2 },
    guard_watch: { pos: v([2.35, 0, 2.2]), yaw: -Math.PI / 2 },
    office: { pos: v([0, 0, 0.6]), yaw: 0 },
  };

  return {
    id: 'heist_lab',
    root,
    colliders,
    navSources,
    anchors,
    indoor: true,
    env: 'interior',
    look: { envScale: 1.6, hemiGround: 0x3a342c, fogColor: 0x0e1218, vignette: 0.4, fillReach: 2.0 },
    cameraPoses: {
      overview: { pos: [-0.2, 2.2, -1.0], target: [0.4, 0, 1.2] },
      // The pad from rat height at its south edge (the digits upright), and from above.
      pad_rat: { pos: [pad[0] - 0.05, 0.16, pad[2] - padD / 2 - 0.42], target: [pad[0], 0.0, pad[2] + 0.05] },
      pad_top: { pos: [pad[0] - 0.15, 1.05, pad[2] - 0.95], target: [pad[0], 0, pad[2] + 0.05] },
      drawer_open: { pos: [drawerFront + 0.42, 0.42, D.min[1] - 0.62], target: [drawerFront, 0.1, D.min[1] - 0.12] },
      vents: { pos: [0, 0.55, -2.25], target: [0, 0.1, -1.1] },
    },
    practicals,
    exposureBoost: 1.6,
    shadow: { center: new THREE.Vector3(0.5, 0, 0.5), halfSize: 5.5, follow: true },
    groundY: 0,
    ratNav: { min: [L.x0, L.z0], max: [L.east.x1, L.evidence.z1] },
    interactables: heist.interactables,
    onPhysics: (api) => heist.bind(api),
    stepActors: (dt, _humans, rat) => heist.step(dt, rat),
    carryRat: (feet) => heist.carryRat(feet),
    // On the pad the camera looks along it toward the door (the plates ahead in the frame).
    cameraGuide: (feet) => heist.cameraGuide(feet),
    cutsceneStage: (args) => heist.stage(args),
    debugCommand: (cmd, args) => (cmd === 'heist' ? heist.debug(args) : undefined),
    dispose: () => {
      for (const g of geos) g.dispose();
      kit.dispose();
      props.dispose();
      heist.dispose();
      decalsBuilt.dispose();
    },
  };
}

export const heistLab: RegionModule = {
  id: 'heist_lab',
  build: (ctx) => build(ctx),
};
