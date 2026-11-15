import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3Tuple } from '../../../core/events';
import { boxFromBounds, type ColliderDesc } from '../../../physics/colliders';
import type { Surface } from '../../../systems/noise';
import type { PropSpec } from '../../../systems/props';
import { MAGNET, type Pullable } from '../../../systems/magnet';
import type { Practical } from '../../../render/materials';
import type { SurfaceKit } from '../../prefabs/geom';
import type { V3 } from '../../prefabs/parts';
import type { PropMatId } from '../../prefabs/propMats';
import { HeistSet } from '../../heist/heistSet';
import { RENDER_CULL } from '../../../render/bakeData';
import { drawMoriPage, PAGE_PX, PAGE_PY } from '../sento/pageArt';
import { makeVentFilm } from './ventFilm';
import {
  CAP_GRILLE,
  CAP_GRILLE_TAG,
  CAP_LOCKER,
  CAP_TOP_GRILLE,
  CAPSULES,
  DESK,
  DOOR_H,
  ENTRY_ZONES,
  EV_CONDUIT,
  EV_CORR,
  EV_DOOR_SLIDE,
  EV_DOOR_Z,
  EV_PIPE,
  EV_RISER,
  FAN_EV,
  HALF_PI,
  KPAD,
  LOCKER,
  LOCKERS_S,
  LOCKERS_W,
  MORI_DESK,
  MORI_DRAWER,
  MORI_DRAWER_X,
  MORI_PED,
  PAD_D,
  PAD_READOUT,
  PAD_W,
  PINBOARD,
  SHELF_N,
  SHELF_NW,
  TOP_BOXES,
  VALVE_BOX,
  W_EV,
  W_OL,
  WING,
  WING_DOOR,
  wingDoorAt,
} from './layout';
import { texAnisotropy } from '../../../render/textureQuality';

/**
 * P5-018 koban part 2: Mori's desk (its pedestal drawer with the keypad cover tag and his notebook, the pinboard with M26's 'S'
 * page), the evidence wing (the corridor with the floor keypad and its sliding door, the evidence room with its lockers, the
 * capsule locker and its twelve capsule tubes, the tall shelves, the small ceiling fan, the camera's cable conduit), route B's
 * lagged heating pipe over the corridor and the exit vent's open grille. Numbers in `layout.ts`. The region's build passes its
 * own helpers (`WingKit`) so every part merges, collides and draws like part 1's.
 */
export interface WingKit {
  root: THREE.Group;
  kit: SurfaceKit;
  colliders: ColliderDesc[];
  geosOwn: THREE.BufferGeometry[];
  textures: THREE.Texture[];
  practicals: Practical[];
  smalls: Array<{ id: string; pos: Vec3Tuple }>;
  box(min: V3, max: V3, mat: THREE.Material, tag: string, surface: Surface | null, o?: { cast?: boolean; nav?: 'floor' | 'obstacle' }): THREE.Mesh;
  col(min: V3, max: V3, tag: string, surface?: Surface): void;
  cylCol(a: V3, b: V3, r: number, tag: string, surface: Surface): void;
  pbox(lv: 'f' | 'h', mat: PropMatId, color: number, min: V3, max: V3, rot?: V3): void;
  pcyl(lv: 'f' | 'h', mat: PropMatId, color: number, a: V3, c: V3, r: number, seg?: number, r2?: number): void;
  psph(lv: 'f' | 'h', mat: PropMatId, color: number, at: V3, r: number, seg?: number, scale?: V3): void;
  wall(axis: 'x' | 'z', a0: number, a1: number, t0: number, t1: number, mat: THREE.Material, tag: string, holes?: ReadonlyArray<readonly [number, number, number, number]>): void;
  frame(axis: 'x' | 'z', a0: number, a1: number, t0: number, t1: number): void;
  point(pos: V3, l: { color: number; cd: number; dist: number }, name: string, o?: { practical?: boolean }): THREE.PointLight;
  panel(x: number, z: number, l: { color: number; cd: number; dist: number }, name: string, rotY?: number): void;
  mats: { wall: THREE.Material; steelPaint: THREE.Material; door: THREE.Material; deskTop: THREE.Material; skirt: THREE.Material };
}

export interface WingBuilt {
  heist: HeistSet;
  props: PropSpec[];
  pullables: Pullable[];
  /** The page on the pinboard (null without a DOM: unit tests). */
  page: { texture: THREE.CanvasTexture; redraw(code: string | null): void } | null;
  /** Per frame: hide the wing's small drawables while the camera cannot see into the wing. */
  cull(from: THREE.Vector3): void;
  /** The drawables `cull` toggles (tests, the debug read); `adopt` adds one the region placed in the wing. */
  culled(): THREE.Object3D[];
  adopt(o: THREE.Object3D): void;
}

const EV_ROOM_Z1 = 11.0;

/**
 * One geometry from small coloured parts (vertex colours, one material, one draw): the drawer's contents and each capsule tube
 * (P5-018: as separate meshes they put the hall view over the draw budget). Each part's geometry is disposed after the copy.
 */
function coloured(parts: ReadonlyArray<{ geo: THREE.BufferGeometry; color: number; at?: V3; rot?: V3 }>): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    p.geo.dispose();
    m.compose(new THREE.Vector3(...(p.at ?? [0, 0, 0])), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))), new THREE.Vector3(1, 1, 1));
    g.applyMatrix4(m);
    c.setHex(p.color).convertSRGBToLinear();
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    list.push(g);
  }
  const out = mergeGeometries(list, false);
  for (const g of list) g.dispose();
  return out;
}
const C = { steel: 0x7f8a86, steelDark: 0x55605c, chrome: 0xc8ccd0, black: 0x1c1e22, paper: 0xe6e0d0, manila: 0xc9a46a, cork: 0x9a7448, red: 0xa82820, locker: 0x8e979c } as const;

export function buildWing(k: WingKit): WingBuilt {
  const { kit, pbox, pcyl, psph, box, col, smalls } = k;
  /** The wing's own small drawables (each its own draw): hidden while the camera cannot see into the wing (`wingDrawnFrom`). */
  const culled: THREE.Object3D[] = [];

  // ---- Mori's desk (P5-018 replaces part 1's plain desk): the top, a modesty panel, the west end panel, the pedestal at the
  // east end with two drawer fronts over the heist drawer's bay (solid while shut: the drawer's own front closes it).
  const D = MORI_DESK;
  const P = MORI_PED;
  // P7-298: plain painted steel (the P7-265 grain fleck read as a mottled slab at rat eye); the drawn panels carry the detail.
  const deskPaint = kit.surface({ color: 0x5d6b62, roughness: 0.55, metalness: 0.45 });
  box([D.x0, DESK.top - 0.03, D.z0], [D.x1, DESK.top, D.z1], k.mats.deskTop, 'mori_desk_top', 'wood', { cast: true, nav: 'obstacle' });
  box([D.x0, 0, D.z0 + 0.02], [D.x0 + 0.03, DESK.top - 0.03, D.z1 - 0.02], deskPaint, 'mori_desk_end', 'metal', { nav: 'obstacle' });
  box([D.x0 + 0.03, 0.25, D.z1 - 0.04], [P.x0, DESK.top - 0.03, D.z1 - 0.02], deskPaint, 'mori_desk_modesty', 'metal');
  const dr = MORI_DRAWER;
  const bayTop = dr.y0 + dr.h + 0.01;
  box([P.x0, 0, D.z0], [P.x0 + 0.02, DESK.top - 0.03, D.z1], deskPaint, 'mori_pedestal', 'metal', { nav: 'obstacle' });
  box([P.x1 - 0.02, 0, D.z0], [P.x1, DESK.top - 0.03, D.z1], deskPaint, 'mori_pedestal', 'metal', { nav: 'obstacle' });
  box([P.x0 + 0.02, 0, D.z1 - 0.02], [P.x1 - 0.02, DESK.top - 0.03, D.z1], deskPaint, 'mori_pedestal_back', 'metal');
  box([P.x0 + 0.02, 0, D.z0 + 0.02], [P.x1 - 0.02, dr.y0, D.z1 - 0.02], k.mats.skirt, 'mori_pedestal_plinth', null);
  box([P.x0 + 0.02, bayTop, D.z0], [P.x1 - 0.02, DESK.top - 0.03, D.z1 - 0.02], deskPaint, 'mori_pedestal_block', 'metal');
  // P7-298: the drawer fronts (south, the chair side) with a stepped bevel, a bar pull on posts, a chrome card holder; a lock
  // in the top one.
  const sb = (mat: PropMatId, color: number, xa: number, xb: number, ya: number, yb: number, d0: number, d1: number): void =>
    pbox('f', mat, color, [xa, ya, D.z0 - d1], [xb, yb, D.z0 - d0]);
  for (const [y0, y1] of [[bayTop + 0.008, 0.49], [0.5, DESK.top - 0.04]] as Array<[number, number]>) {
    const xa = P.x0 + 0.03;
    const xb = P.x1 - 0.03;
    sb('enamel', 0x5d6b62, xa, xb, y0, y1, 0.001, 0.012);
    sb('enamel', 0x6a786f, xa + 0.02, xb - 0.02, y0 + 0.02, y1 - 0.02, 0.012, 0.015);
    sb('enamel', 0x8a9890, xa, xb, y1 - 0.006, y1, 0.012, 0.0135);
    sb('enamel', 0x3e4842, xa, xb, y0, y0 + 0.006, 0.012, 0.0135);
    const py = y1 - 0.06;
    sb('metal', 0x2a2e2d, MORI_DRAWER_X - 0.09, MORI_DRAWER_X + 0.09, py - 0.016, py + 0.016, 0.015, 0.017);
    sb('metal', C.chrome, MORI_DRAWER_X - 0.075, MORI_DRAWER_X - 0.063, py - 0.005, py + 0.005, 0.017, 0.03);
    sb('metal', C.chrome, MORI_DRAWER_X + 0.063, MORI_DRAWER_X + 0.075, py - 0.005, py + 0.005, 0.017, 0.03);
    sb('metal', 0x9ca2a6, MORI_DRAWER_X - 0.08, MORI_DRAWER_X + 0.08, py - 0.007, py + 0.007, 0.024, 0.033);
    // A card holder over the pull (a chrome frame, a cream card, no writing).
    sb('metal', 0x8a9094, MORI_DRAWER_X - 0.045, MORI_DRAWER_X + 0.045, y1 - 0.04, y1 - 0.014, 0.015, 0.017);
    sb('paper', 0xe8e0c8, MORI_DRAWER_X - 0.038, MORI_DRAWER_X + 0.038, y1 - 0.035, y1 - 0.019, 0.017, 0.0175);
  }
  pcyl('f', 'metal', C.chrome, [P.x1 - 0.07, DESK.top - 0.075, D.z0 - 0.012], [P.x1 - 0.07, DESK.top - 0.075, D.z0 - 0.024], 0.011, 10);
  // P7-298: the desk seen from the office (north) and its west end: a pressed panel on the modesty panel (a raised field, a
  // stiffening rib, a folded hem, a cable grommet, an asset tag), the pedestal's back the same with a kick plate, the end
  // panel's outer face pressed with a rubber foot, and a dark vinyl edge band round the top.
  {
    const zf = D.z1 - 0.02;
    const nb = (mat: PropMatId, color: number, xa: number, xb: number, ya: number, yb: number, z0: number, z1: number): void =>
      pbox('f', mat, color, [xa, ya, z0], [xb, yb, z1]);
    const mx0 = D.x0 + 0.03;
    const mx1 = P.x0;
    nb('enamel', 0x6a786f, mx0 + 0.04, mx1 - 0.04, 0.29, DESK.top - 0.07, zf, zf + 0.004);
    nb('enamel', 0x7c8a81, mx0 + 0.04, mx1 - 0.04, DESK.top - 0.076, DESK.top - 0.07, zf + 0.004, zf + 0.0055);
    nb('enamel', 0x46524b, mx0 + 0.04, mx1 - 0.04, 0.29, 0.296, zf + 0.004, zf + 0.0055);
    nb('enamel', 0x7c8a81, mx0 + 0.04, mx1 - 0.04, 0.476, 0.486, zf + 0.004, zf + 0.008);
    nb('enamel', 0x46524b, mx0 + 0.04, mx1 - 0.04, 0.47, 0.476, zf + 0.004, zf + 0.007);
    nb('enamel', 0x4c5851, mx0, mx1, 0.25, 0.27, zf, zf + 0.008);
    pcyl('f', 'rubber', 0x1c1e20, [mx1 - 0.12, DESK.top - 0.11, zf], [mx1 - 0.12, DESK.top - 0.11, zf + 0.007], 0.024, 14);
    pcyl('f', 'rubber', 0x0c0d0e, [mx1 - 0.12, DESK.top - 0.11, zf + 0.007], [mx1 - 0.12, DESK.top - 0.11, zf + 0.0075], 0.015, 14);
    nb('metal', 0xb8bcc0, mx0 + 0.1, mx0 + 0.16, 0.31, 0.33, zf + 0.004, zf + 0.0055);
    // The pedestal's back (z D.z1): a pressed field, its lip and hem, the kick plate.
    const pz = D.z1;
    nb('enamel', 0x6a786f, P.x0 + 0.03, P.x1 - 0.03, 0.08, DESK.top - 0.07, pz, pz + 0.004);
    nb('enamel', 0x7c8a81, P.x0 + 0.03, P.x1 - 0.03, DESK.top - 0.076, DESK.top - 0.07, pz + 0.004, pz + 0.0055);
    nb('enamel', 0x46524b, P.x0 + 0.03, P.x1 - 0.03, 0.08, 0.086, pz + 0.004, pz + 0.0055);
    nb('enamel', 0x2a302c, P.x0, P.x1, 0, 0.05, pz, pz + 0.003);
    // The end panel's outer face (x D.x0, facing west) and its rubber foot.
    const ex = D.x0;
    nb('enamel', 0x6a786f, ex - 0.004, ex, 0.08, DESK.top - 0.07, D.z0 + 0.07, D.z1 - 0.07);
    nb('enamel', 0x7c8a81, ex - 0.0055, ex - 0.004, DESK.top - 0.076, DESK.top - 0.07, D.z0 + 0.07, D.z1 - 0.07);
    nb('enamel', 0x46524b, ex - 0.0055, ex - 0.004, 0.08, 0.086, D.z0 + 0.07, D.z1 - 0.07);
    nb('rubber', 0x1c1e20, ex - 0.003, ex + 0.033, 0, 0.012, D.z0 + 0.02, D.z1 - 0.02);
    // The edge band round the top (dark grey vinyl, 4 mm proud).
    const ty0 = DESK.top - 0.032;
    const ty1 = DESK.top + 0.001;
    nb('plastic', 0x34383a, D.x0 - 0.004, D.x1 + 0.004, ty0, ty1, D.z1, D.z1 + 0.004);
    nb('plastic', 0x34383a, D.x0 - 0.004, D.x1 + 0.004, ty0, ty1, D.z0 - 0.004, D.z0);
    nb('plastic', 0x34383a, D.x0 - 0.004, D.x0, ty0, ty1, D.z0, D.z1);
    nb('plastic', 0x34383a, D.x1, D.x1 + 0.004, ty0, ty1, D.z0, D.z1);
  }
  k.colliders.push(boxFromBounds([P.x0, 0, D.z0], [P.x1, bayTop, D.z1], { tag: 'mori_pedestal_bay', surface: 'metal' }));

  // The drawer's contents: the keypad cover tag standing in a wire card holder (tall enough to show over the front once open:
  // it never hovers) and Mori's black notebook lying beside it (tray frame: x across, y up from the tray floor, z out).
  const drawerItem = new THREE.Group();
  drawerItem.name = 'mori_drawer_items';
  {
    const tilt: V3 = [-0.08, 0, 0];
    const geo = coloured([
      // The holder: a heavy base and two wire uprights with a clip at the top.
      { geo: new THREE.BoxGeometry(0.09, 0.012, 0.05), color: 0x9aa0a6, at: [0.06, 0.006, 0] },
      { geo: new THREE.CylinderGeometry(0.0022, 0.0022, 0.12, 6), color: 0x9aa0a6, at: [0.03, 0.072, 0] },
      { geo: new THREE.CylinderGeometry(0.0022, 0.0022, 0.12, 6), color: 0x9aa0a6, at: [0.09, 0.072, 0] },
      { geo: new THREE.BoxGeometry(0.07, 0.012, 0.008), color: 0x9aa0a6, at: [0.06, 0.13, 0] },
      // The tag: a manila card in the clip (its top over the drawer's front once open), the station's stamp, a code line, a
      // reinforced eyelet and its red string.
      { geo: new THREE.BoxGeometry(0.075, 0.12, 0.0025), color: 0xd8b878, at: [0.06, 0.19, 0.0025], rot: tilt },
      { geo: new THREE.BoxGeometry(0.05, 0.008, 0.001), color: 0x2a2a30, at: [0.06, 0.225, 0.0055], rot: tilt },
      { geo: new THREE.BoxGeometry(0.04, 0.005, 0.001), color: 0x2a2a30, at: [0.055, 0.205, 0.0054], rot: tilt },
      { geo: new THREE.CylinderGeometry(0.008, 0.008, 0.001, 12), color: 0xf0ead8, at: [0.06, 0.238, 0.0046], rot: [Math.PI / 2 - 0.08, 0, 0] },
      { geo: new THREE.TorusGeometry(0.014, 0.0012, 6, 16), color: 0xb02a20, at: [0.06, 0.252, 0.003], rot: [-0.08 + Math.PI / 2, 0, 0.3] },
      // The notebook: black covers, cream page edges, a red elastic band.
      { geo: new THREE.BoxGeometry(0.09, 0.016, 0.14), color: 0x1c1d20, at: [-0.06, 0.008, -0.01], rot: [0, 0.2, 0] },
      { geo: new THREE.BoxGeometry(0.086, 0.01, 0.136), color: 0xe8e2d0, at: [-0.062, 0.008, -0.008], rot: [0, 0.2, 0] },
      { geo: new THREE.BoxGeometry(0.006, 0.017, 0.142), color: 0x7a2018, at: [-0.035, 0.0085, -0.004], rot: [0, 0.2, 0] },
    ]);
    k.geosOwn.push(geo);
    const m = new THREE.Mesh(geo, kit.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 })));
    m.receiveShadow = true;
    m.castShadow = false;
    drawerItem.add(m);
  }

  // ---- The pinboard on the office's east wall beside Mori's desk: cork in a wood frame, notes, a map, and M26's page with
  // the 'S' circled twice (the code is written on it when a mission stages the save's code).
  {
    const x = W_OL.x0;
    const PB = PINBOARD;
    pbox('f', 'wood', 0x6a4a30, [x - 0.025, PB.y0 - 0.025, PB.z0 - 0.025], [x, PB.y1 + 0.025, PB.z1 + 0.025]);
    pbox('f', 'cardboard', C.cork, [x - 0.03, PB.y0, PB.z0], [x - 0.025, PB.y1, PB.z1]);
    const note = (z0: number, z1: number, y0: number, y1: number, color: number, pin: number): void => {
      pbox('f', 'paper', color, [x - 0.033, y0, z0], [x - 0.031, y1, z1]);
      psph('f', 'plastic', pin, [x - 0.036, y1 - 0.02, (z0 + z1) / 2], 0.006, 6);
    };
    note(0.4, 0.62, 1.38, 1.66, 0xe8e2d0, C.red);
    note(0.68, 0.84, 1.08, 1.3, 0xf0e070, 0x2a5aa8);
    note(1.18, 1.5, 1.08, 1.36, 0xd8d4c8, C.red);
    note(1.22, 1.48, 1.42, 1.64, 0xc8d8e8, 0x2a8a3a);
    // A red string between two pins (an old case).
    pcyl('f', 'cloth', C.red, [x - 0.036, 1.62, 0.51], [x - 0.036, 1.34, 1.34], 0.0012, 4);
    smalls.push({ id: 'pinboard', pos: [x - 0.05, 0, (PB.z0 + PB.z1) / 2] });
  }
  let page: WingBuilt['page'] = null;
  {
    const W = 0.15;
    const H = (W * PAGE_PY) / PAGE_PX;
    const at: V3 = [W_OL.x0 - 0.0335, 1.36, 0.98];
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = PAGE_PX;
      c.height = PAGE_PY;
      const g = c.getContext('2d');
      if (g) {
        drawMoriPage(g, null);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = texAnisotropy();
        k.textures.push(tex);
        const geo = new THREE.PlaneGeometry(W, H);
        k.geosOwn.push(geo);
        const m = new THREE.Mesh(geo, kit.track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.12 })));
        m.position.set(...at);
        m.rotation.set(0, -HALF_PI, 0.04);
        m.name = 'koban_mori_page';
        m.receiveShadow = true;
        k.root.add(m);
        page = {
          texture: tex,
          redraw: (code) => {
            drawMoriPage(g, code);
            tex.needsUpdate = true;
          },
        };
      }
    }
    // With no DOM (headless tests) a plain sheet, its own mesh like the page (P5-020: never a part, so the bake targets and the
    // bake's layout hash are the same with or without a DOM).
    if (!page) {
      const geo = new THREE.PlaneGeometry(W, H);
      k.geosOwn.push(geo);
      const m = new THREE.Mesh(geo, kit.surface({ color: 0xe2d8bf, roughness: 0.9 }));
      m.position.set(...at);
      m.rotation.set(0, -HALF_PI, 0.04);
      m.name = 'koban_mori_page';
      k.root.add(m);
    }
    psph('f', 'plastic', C.red, [at[0] - 0.004, at[1] + H / 2 - 0.015, at[2]], 0.007, 6);
  }

  // ---- The evidence wing's walls: the keypad wall between the room and the corridor (its door's opening), frames.
  k.wall('z', WING.z0, WING.z1, W_EV.x0, W_EV.x1, k.mats.wall, 'wall_evidence', [[W_EV.door[0], W_EV.door[1], 0, DOOR_H]]);
  k.frame('z', W_EV.door[0], W_EV.door[1], W_EV.x0, W_EV.x1);
  // The hall's wing door, standing open into the corridor on its west hinge (60 degrees): the slab with its window, push plate
  // and sign plate (static parts turned about their middles: merged with the rest), its colliders a short staircase of boxes
  // along it (axis aligned: the coverage check and the camera's rays both stop on them).
  {
    const L = WING_DOOR.len;
    const yaw = -WING_DOOR.angle;
    const at = (u: number, y: number, h: number, w: number, d: number, mat: PropMatId, color: number, out = 0): void => {
      const [x, z] = wingDoorAt(u);
      // `out` pushes a plate off the slab's face (its normal: the door's local +z turned by the yaw).
      const nx = -Math.sin(WING_DOOR.angle) * out;
      const nz = Math.cos(WING_DOOR.angle) * out;
      pbox('f', mat, color, [x + nx - w / 2, y - h / 2, z + nz - d / 2], [x + nx + w / 2, y + h / 2, z + nz + d / 2], [0, yaw, 0]);
    };
    at(0.5, (DOOR_H - 0.03) / 2 + 0.01, DOOR_H - 0.03, L, WING_DOOR.t, 'enamel', 0x8a949a);
    at(0.5, 1.6, 0.3, 0.24, WING_DOOR.t + 0.006, 'glass', 0x1a2430);
    at(0.5, 1.25, 0.1, 0.3, WING_DOOR.t + 0.008, 'paper', 0xe8e0c8);
    at(1 - 0.12 / L, 0.98, 0.05, 0.12, WING_DOOR.t + 0.03, 'metal', C.chrome);
    const n = 6;
    for (let i = 0; i < n; i++) {
      const [x0, z0] = wingDoorAt(i / n);
      const [x1, z1] = wingDoorAt((i + 1) / n);
      k.col([Math.min(x0, x1) - 0.02, 0, Math.min(z0, z1) - 0.02], [Math.max(x0, x1) + 0.02, DOOR_H - 0.02, Math.max(z0, z1) + 0.02], 'wing_door', 'metal');
    }
  }
  // Skirting along the corridor's east wall and the room's walls.
  box([EV_CORR.x1 - 0.012, 0, EV_CORR.z0], [EV_CORR.x1, 0.08, EV_CORR.z1], k.mats.skirt, 'skirt', null);
  box([W_EV.x1, 0, EV_CORR.z0], [W_EV.x1 + 0.012, 0.08, W_EV.door[0] - EV_DOOR_SLIDE - 0.02], k.mats.skirt, 'skirt', null);

  // ---- The keypad door: a steel slab on the corridor's face of the wall, its window, a track over it; slid south by the code.
  const doorObj = new THREE.Group();
  doorObj.name = 'koban_keypad_door';
  doorObj.position.set(W_EV.x1 + 0.022, 0, EV_DOOR_Z);
  {
    const w = W_EV.door[1] - W_EV.door[0] + 0.06;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, at: V3): THREE.Mesh => {
      k.geosOwn.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(...at);
      // Only the slab casts (its window, plate and handle are on its face).
      m.castShadow = doorObj.children.length === 0;
      m.receiveShadow = true;
      doorObj.add(m);
      return m;
    };
    const slabMat = kit.surface({ color: 0x8e989c, roughness: 0.5, metalness: 0.3 });
    add(new THREE.BoxGeometry(0.036, DOOR_H, w), slabMat, [0, DOOR_H / 2, 0]);
    add(new THREE.BoxGeometry(0.04, 0.42, 0.26), kit.surface({ color: 0x1c2630, roughness: 0.15, metalness: 0.2, emissive: 0x0a1a24, emissiveIntensity: 1 }), [0, 1.48, 0]);
    add(new THREE.BoxGeometry(0.042, 0.08, 0.22), kit.surface({ color: 0xc8b040, roughness: 0.4, metalness: 0.6 }), [0, 1.16, 0]);
    add(new THREE.BoxGeometry(0.05, 0.02, 0.1), kit.surface({ color: 0xc8ccd0, roughness: 0.25, metalness: 0.9 }), [0.02, 1.0, -w / 2 + 0.08]);
  }
  k.root.add(doorObj);
  culled.push(doorObj);
  // The track over the opening and past it to the south (the door rolls along it).
  pbox('f', 'metal', 0x6a7074, [W_EV.x1, DOOR_H + 0.04, W_EV.door[0] - EV_DOOR_SLIDE - 0.04], [W_EV.x1 + 0.05, DOOR_H + 0.09, W_EV.door[1] + 0.04]);
  const doorCollider = boxFromBounds([W_EV.x0, 0, W_EV.door[0]], [W_EV.x1, DOOR_H, W_EV.door[1]], { tag: 'evidence_keypad_door', surface: 'metal' });
  k.colliders.push(doorCollider);
  // The red alarm lamp over the door on the corridor side (dark until three wrongs).
  const alarmMat = kit.track(new THREE.MeshStandardMaterial({ color: 0x5a1010, roughness: 0.4, emissive: 0xff2a1a, emissiveIntensity: 0.2 }));
  const alarmLight = new THREE.PointLight(0xff2a1a, 0, 3.5, 1.5);
  alarmLight.position.set(W_EV.x1 + 0.2, DOOR_H + 0.28, W_EV.door[1] + 0.2);
  alarmLight.name = 'koban_alarm_lamp';
  k.root.add(alarmLight);
  {
    const geo = new THREE.SphereGeometry(0.05, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    k.geosOwn.push(geo);
    const dome = new THREE.Mesh(geo, alarmMat);
    dome.name = 'koban_alarm_dome';
    culled.push(dome);
    dome.rotation.z = -HALF_PI;
    dome.position.set(W_EV.x1 + 0.001, DOOR_H + 0.28, W_EV.door[1] + 0.2);
    k.root.add(dome);
  }
  // A rubber mat round the pad (the pad sits on it), worn in front of the door.
  const P0 = KPAD.pos;
  pbox('f', 'rubber', 0x2c2e2c, [W_EV.x1 + 0.02, 0, P0[2] - PAD_W / 2 - 0.12], [P0[0] + PAD_D / 2 + 0.14, 0.003, P0[2] + PAD_W / 2 + 0.12]);

  // ---- The heist set: the keypad (its door and alarm) and Mori's drawer (the tag and the notebook in it).
  const heist = new HeistSet({
    keypads: [
      {
        id: 'evidence',
        pos: [P0[0], P0[1], P0[2]],
        yaw: KPAD.yaw,
        code: null,
        door: {
          tag: 'evidence_keypad_door',
          object: doorObj,
          slide: [0, 0, -EV_DOOR_SLIDE],
          collider: doorCollider,
          openCollider: boxFromBounds([W_EV.x1, 0, W_EV.door[0] - EV_DOOR_SLIDE], [W_EV.x1 + 0.04, DOOR_H, W_EV.door[1] - EV_DOOR_SLIDE + 0.02], { surface: 'metal' }),
        },
        readout: PAD_READOUT,
        alarm: { light: alarmLight, material: alarmMat },
      },
    ],
    drawers: [{ id: 'mori', pos: [MORI_DRAWER_X, dr.y0, D.z0 - 0.012], yaw: Math.PI, w: dr.w, h: dr.h, d: dr.d, item: { id: 'keypad_cover_tag', object: drawerItem }, color: 0x5d6b62, show: 'stand' }],
    // P5-021: M35's entry choice (vent A on the duct, vent B by the radiator): `heist:entry` with the vent's id.
    entries: ENTRY_ZONES,
  });
  k.root.add(heist.root);
  k.colliders.push(...heist.colliders);
  const padGroup = heist.root.getObjectByName('keypad_evidence');
  if (padGroup) culled.push(padGroup);
  // Mori's drawer sits inside his desk's pedestal: its parts cast no shadow (nine shadow draws the hall view cannot spare).
  heist.root.getObjectByName('drawer_mori')?.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = false;
  });

  // ---- The evidence room's lockers: plain banks (one solid block each row, doors drawn), the capsule locker hollow.
  // Painted steel (grey green enamel; the steel locker texture read black at rat height in this dim room).
  const lockerMat = kit.surface({ color: 0x7a8480, roughness: 0.72, metalness: 0.15 });
  const S = LOCKERS_S;
  const Wr = LOCKERS_W;
  const capX0 = CAP_LOCKER.x0;
  box([S.x0, 0, S.z0], [capX0, LOCKER.top, S.z1], lockerMat, 'lockers_s', 'metal', { cast: true, nav: 'obstacle' });
  box([Wr.x0, 0, Wr.z0], [Wr.x1, LOCKER.top, Wr.z1], lockerMat, 'lockers_w', 'metal', { cast: true, nav: 'obstacle' });
  /**
   * One locker door's details on a face (`face`: +z north or +x east). P7-298: the door proud of the carcass with a pale top
   * lip and a dark hem, five pressed louvres at the top and five at the bottom (a dark slot under a pale hood), a dark handle
   * cup with a chrome lever and a key lock over it, two hinge knuckles, a name card in a chrome holder (pencil strokes on some,
   * no readable text). `door: false` draws only the fittings (the capsule locker's own door: its low grille, no bottom louvres).
   */
  const doorDetail = (u0: number, u1: number, face: 'z' | 'x', at: number, n: number, o: { door?: boolean; lowVents?: boolean; card?: boolean } = {}): void => {
    const P3 = (u: number, y: number, d: number): V3 => (face === 'z' ? [u, y, at + d] : [at + d, y, u]);
    const bx = (ua: number, ub: number, y0: number, y1: number, d0: number, d1: number, mat: PropMatId, color: number): void => {
      const a = P3(ua, y0, d0);
      const b = P3(ub, y1, d1);
      pbox('f', mat, color, [Math.min(a[0], b[0]), y0, Math.min(a[2], b[2])], [Math.max(a[0], b[0]), y1, Math.max(a[2], b[2])]);
    };
    const cyl = (u: number, y0: number, y1: number, d: number, r: number, mat: PropMatId, color: number): void => pcyl('f', mat, color, P3(u, y0, d), P3(u, y1, d), r, 8);
    const mid = (u0 + u1) / 2;
    const ua = u0 + 0.008;
    const ub = u1 - 0.008;
    const D0 = o.door === false ? 0 : 0.005;
    if (o.door !== false) {
      // The seam (dark, between doors), the door, its pale top lip and dark hem.
      bx(u0 - 0.004, u0 + 0.004, 0.055, LOCKER.top - 0.02, 0, 0.002, 'enamel', 0x2e3436);
      bx(ua, ub, 0.06, LOCKER.top - 0.03, 0, D0, 'enamel', 0x8c9692);
      bx(ua, ub, LOCKER.top - 0.04, LOCKER.top - 0.03, D0, D0 + 0.0015, 'enamel', 0xb2bab6);
      bx(ua, ub, 0.06, 0.068, D0, D0 + 0.0015, 'enamel', 0x4e5658);
    }
    // The louvres: a dark slot, a pale hood standing out over it.
    const louvres = (y0: number): void => {
      for (let s = 0; s < 5; s++) {
        const y = y0 + s * 0.026;
        bx(mid - 0.11, mid + 0.11, y, y + 0.009, D0, D0 + 0.002, 'rubber', 0x16191b);
        bx(mid - 0.115, mid + 0.115, y + 0.009, y + 0.016, D0, D0 + 0.008, 'enamel', 0xaab3ae);
      }
    };
    louvres(1.52);
    if (o.lowVents !== false) louvres(0.16);
    // The handle cup (dark), its chrome lever, the key lock above it.
    const hu = u1 - 0.075;
    bx(hu - 0.025, hu + 0.025, 0.86, 1.04, D0, D0 + 0.004, 'metal', 0x262a2c);
    bx(hu - 0.011, hu + 0.011, 0.88, 1.02, D0 + 0.004, D0 + 0.018, 'enamel', 0xa4aaae);
    {
      const a = P3(hu, 1.06, D0);
      const b = P3(hu, 1.06, D0 + 0.01);
      pcyl('f', 'metal', C.chrome, a, b, 0.012, 10);
      bx(hu - 0.0015, hu + 0.0015, 1.054, 1.066, D0 + 0.01, D0 + 0.0105, 'metal', 0x262a2c);
    }
    // Two hinge knuckles on the hinge side.
    for (const y of [0.28, 1.5]) cyl(u0 + 0.006, y, y + 0.06, D0 + 0.004, 0.006, 'metal', 0xa8aeb2);
    // The name card in its chrome holder.
    if (o.card !== false) {
      bx(mid - 0.06, mid + 0.06, 1.34, 1.405, D0, D0 + 0.003, 'metal', 0x8a9094);
      bx(mid - 0.052, mid + 0.052, 1.347, 1.398, D0 + 0.003, D0 + 0.0038, 'paper', 0xece6d4);
      if (n % 2 === 1) {
        bx(mid - 0.038, mid + 0.02, 1.374, 1.379, D0 + 0.0038, D0 + 0.0042, 'paper', 0x40424c);
        bx(mid - 0.038, mid - 0.004, 1.362, 1.366, D0 + 0.0038, D0 + 0.0042, 'paper', 0x40424c);
      }
    }
    if (o.door !== false) smalls.push({ id: `locker_${n}`, pos: face === 'z' ? [mid, 0, at + 0.1] : [at + 0.1, 0, mid] });
  };
  let n = 1;
  for (let u = S.x0 + LOCKER.d; u < capX0 - 0.01; u += 0.5) doorDetail(u, Math.min(capX0, u + 0.5), 'z', S.z1, n++);
  for (let u = Wr.z0; u < Wr.z1 - 0.01; u += 0.5) doorDetail(u, u + 0.5, 'x', Wr.x1, n++);
  // The corner locker's two faces (it belongs to both rows): plain panels.
  pbox('f', 'enamel', 0x4a5054, [S.x0 + LOCKER.d - 0.004, 0.02, S.z1], [S.x0 + LOCKER.d, LOCKER.top - 0.02, S.z1 + 0.003]);
  // P5-020: the tops are years of dust over the paint (a bare pale plane under the evidence room's white bulb), a darker crown
  // lip along the front edges, a few grey smudges where boxes once stood.
  const TY = LOCKER.top;
  pbox('f', 'cloth', 0x6c6a62, [S.x0 + 0.01, TY, S.z0 + 0.01], [capX0 - 0.01, TY + 0.002, S.z1 - 0.01]);
  pbox('f', 'cloth', 0x6c6a62, [Wr.x0 + 0.01, TY, Wr.z0], [Wr.x1 - 0.01, TY + 0.002, Wr.z1 - 0.01]);
  for (const [x0, z0, x1, z1] of [[7.3, 7.45, 7.62, 7.75], [7.95, 7.5, 8.2, 7.7], [6.9, 8.6, 7.2, 8.95]] as const) pbox('f', 'cloth', 0x585750, [x0, TY + 0.002, z0], [x1, TY + 0.0028, z1]);
  pbox('f', 'enamel', 0x56605c, [S.x0 + LOCKER.d, TY - 0.03, S.z1 - 0.004], [capX0, TY + 0.004, S.z1 + 0.006]);
  pbox('f', 'enamel', 0x56605c, [Wr.x1 - 0.004, TY - 0.03, Wr.z0], [Wr.x1 + 0.006, TY + 0.004, Wr.z1]);

  // The capsule locker: plinth (its floor), sides, back, the top with its vent grille, the door with its low grille.
  const CL = CAP_LOCKER;
  const dz1 = CL.z1;
  const dz0 = CL.z1 - LOCKER.door;
  const G = CAP_GRILLE;
  const TG = CAP_TOP_GRILLE;
  const capMat = kit.surface({ color: 0x8a9498, roughness: 0.68, metalness: 0.18 });
  box([CL.x0, 0, CL.z0], [CL.x1, LOCKER.floor, dz0], lockerMat, 'cap_locker_plinth', 'metal');
  box([CL.x0, 0, CL.z0], [CL.x0 + 0.012, LOCKER.top, dz0], lockerMat, 'cap_locker_side', 'metal', { nav: 'obstacle' });
  box([CL.x1 - 0.012, 0, CL.z0], [CL.x1, LOCKER.top, dz0], lockerMat, 'cap_locker_side', 'metal', { nav: 'obstacle' });
  box([CL.x0 + 0.012, 0, CL.z0], [CL.x1 - 0.012, LOCKER.top, CL.z0 + 0.012], lockerMat, 'cap_locker_back', 'metal');
  // The top round its grille's hole (and over the door), the grille: bars along z every 14 mm (drawn), one tagged collider.
  const topY0 = LOCKER.top - 0.012;
  box([CL.x0, topY0, CL.z0], [TG.x0, LOCKER.top, CL.z1], capMat, 'cap_locker_top', 'metal');
  box([TG.x1, topY0, CL.z0], [CL.x1, LOCKER.top, CL.z1], capMat, 'cap_locker_top', 'metal');
  box([TG.x0, topY0, CL.z0], [TG.x1, LOCKER.top, TG.z0], capMat, 'cap_locker_top', 'metal');
  box([TG.x0, topY0, TG.z1], [TG.x1, LOCKER.top, CL.z1], capMat, 'cap_locker_top', 'metal');
  for (let x = TG.x0; x <= TG.x1 - G.bar + 1e-6; x += G.bar + G.gap) pbox('f', 'metal', 0x9aa0a6, [x, topY0 + 0.002, TG.z0], [x + G.bar, LOCKER.top - 0.001, TG.z1]);
  pbox('f', 'metal', 0x9aa0a6, [TG.x0, topY0 + 0.002, (TG.z0 + TG.z1) / 2 - 0.003], [TG.x1, LOCKER.top - 0.001, (TG.z0 + TG.z1) / 2 + 0.003]);
  k.colliders.push(boxFromBounds([TG.x0, topY0, TG.z0], [TG.x1, LOCKER.top, TG.z1], { tag: CAP_GRILLE_TAG, surface: 'metal' }));
  // The door round its grille's hole: below, above, either side; the bars (vertical, every 14 mm), the tagged collider.
  box([CL.x0, 0, dz0], [CL.x1, G.y0, dz1], capMat, 'cap_locker_door', 'metal', { nav: 'obstacle' });
  box([CL.x0, G.y1, dz0], [CL.x1, LOCKER.top - 0.012, dz1], capMat, 'cap_locker_door', 'metal', { nav: 'obstacle' });
  box([CL.x0, G.y0, dz0], [G.x0, G.y1, dz1], capMat, 'cap_locker_door', 'metal');
  box([G.x1, G.y0, dz0], [CL.x1, G.y1, dz1], capMat, 'cap_locker_door', 'metal');
  for (let x = G.x0; x <= G.x1 - G.bar + 1e-6; x += G.bar + G.gap) pbox('f', 'metal', 0x9aa0a6, [x, G.y0, dz0 + 0.004], [x + G.bar, G.y1, dz1 - 0.004]);
  k.colliders.push(boxFromBounds([G.x0, G.y0, dz0 + 0.004], [G.x1, G.y1, dz1 - 0.004], { tag: CAP_GRILLE_TAG, surface: 'metal' }));
  // Its handle, the evidence seal (a red tag on a wire) and its number plate; the inside's darker floor.
  // P7-298: the same louvres (top only: its grille is low), handle cup and lever, lock, hinges and name card as the others.
  doorDetail(CL.x0, CL.x1, 'z', dz1, n, { door: false, lowVents: false });
  pbox('f', 'paper', 0xc83a2a, [CL.x1 - 0.1, 0.76, dz1 + 0.004], [CL.x1 - 0.06, 0.82, dz1 + 0.006]);
  pcyl('f', 'metal', 0x9aa0a6, [CL.x1 - 0.08, 0.82, dz1 + 0.005], [CL.x1 - 0.075, 0.86, dz1 + 0.005], 0.0012, 4);
  // The inside: pale grey paint (the tubes stand out against it), a faint fill inside (render only) so they read through the bars.
  pbox('f', 'paint', 0x6e7270, [CL.x0 + 0.012, LOCKER.floor - 0.002, CL.z0 + 0.012], [CL.x1 - 0.012, LOCKER.floor, dz0]);
  pbox('f', 'paint', 0x4e5254, [CL.x0 + 0.013, LOCKER.floor, CL.z0 + 0.012], [CL.x1 - 0.013, 0.5, CL.z0 + 0.014]);
  {
    // In front of the rack, just inside the door: the tubes lit from the front against the darker back.
    const f = new THREE.PointLight(0xdfe6f0, 0.35, 0.4, 1.0);
    f.position.set((CL.x0 + CL.x1) / 2, 0.16, dz0 - 0.03);
    f.name = 'koban_cap_locker_fill';
    f.userData['noLight'] = true;
    k.root.add(f);
  }

  // Evidence boxes on the tops along the rows' front edges (a rat on the tops is behind them from the camera), plus the corner's.
  const boxRow = (min: V3, max: V3, tag: string, seed: number): void => {
    col(min, max, tag, 'cardboard');
    const along = max[0] - min[0] > max[2] - min[2] ? 'x' : 'z';
    const len = along === 'x' ? max[0] - min[0] : max[2] - min[2];
    const m = Math.max(1, Math.round(len / 0.36));
    for (let i = 0; i < m; i++) {
      const a = (len / m) * i;
      const b = (len / m) * (i + 1) - 0.01;
      const h = TOP_BOXES.h - ((seed + i) % 3) * 0.02;
      const c = (seed + i) % 3 === 0 ? 0xa88a60 : (seed + i) % 3 === 1 ? 0x9a7c54 : 0xb49c78;
      if (along === 'x') pbox('f', 'paper', c, [min[0] + a, min[1], min[2]], [min[0] + b, min[1] + h, max[2]]);
      else pbox('f', 'paper', c, [min[0], min[1], min[2] + a], [max[0], min[1] + h, min[2] + b]);
      // The lid's seam.
      if (along === 'x') pbox('f', 'paper', 0x8a7458, [min[0] + a, min[1] + h - 0.03, max[2]], [min[0] + b, min[1] + h - 0.025, max[2] + 0.002]);
      else pbox('f', 'paper', 0x8a7458, [max[0], min[1] + h - 0.03, min[2] + a], [max[0] + 0.002, min[1] + h - 0.025, min[2] + b]);
      // A white label on the face toward the room.
      if (along === 'x') pbox('f', 'paper', 0xece6d4, [min[0] + a + 0.08, min[1] + 0.06, max[2]], [min[0] + a + 0.2, min[1] + 0.12, max[2] + 0.002]);
      else pbox('f', 'paper', 0xece6d4, [max[0], min[1] + 0.06, min[2] + a + 0.08], [max[0] + 0.002, min[1] + 0.12, min[2] + a + 0.2]);
    }
  };
  boxRow([S.x0 + LOCKER.d, LOCKER.top, S.z1 - TOP_BOXES.depth], [CL.x1, LOCKER.top + TOP_BOXES.h, S.z1], 'top_boxes_s', 1);
  boxRow([Wr.x1 - TOP_BOXES.depth, LOCKER.top, Wr.z0], [Wr.x1, LOCKER.top + TOP_BOXES.h, Wr.z1], 'top_boxes_w', 4);
  boxRow([S.x0 + LOCKER.d - TOP_BOXES.depth, LOCKER.top, S.z1 - TOP_BOXES.depth], [S.x0 + LOCKER.d, LOCKER.top + TOP_BOXES.h, S.z1], 'top_boxes_c', 2);

  // ---- The capsule tubes: twelve 5.4 cm aluminium tubes with red caps standing in a wire rack on the capsule locker's floor,
  // each behind its own gap of the door's grille (8 mm thick: they pass the 1 cm gaps, upright through the door's and the top's).
  const props: PropSpec[] = [];
  const pullables: Pullable[] = [];
  const tubes: THREE.Mesh[] = [];
  {
    // One coloured mesh per tube (aluminium body, red cap), no shadow (8 mm: the small detail rule, not a caster).
    const tubeGeo = coloured([
      { geo: new THREE.CylinderGeometry(0.004, 0.004, 0.044, 12), color: 0xd2d4d6, at: [0, -0.005, 0] },
      { geo: new THREE.CylinderGeometry(0.0043, 0.0043, 0.01, 12), color: 0xc42a1e, at: [0, 0.022, 0] },
    ]);
    k.geosOwn.push(tubeGeo);
    const tubeMat = kit.track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.6, emissive: 0x1c1d20 }));
    const grille = { tag: CAP_GRILLE_TAG, gap: G.gap, depth: LOCKER.door + 0.004 };
    for (const t of CAPSULES) {
      const mesh = new THREE.Mesh(tubeGeo, tubeMat);
      mesh.name = t.id;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      tubes.push(mesh);
      const pos: Vec3Tuple = [t.x, LOCKER.floor + 0.027 + 0.0005, t.z];
      props.push({ id: t.id, shape: 'box', half: [0.004, 0.027, 0.004], pos, mass: 0.006, mesh, carry: { itemId: 'capsule_tube', prompt: 'Pick up the capsule tube' } });
      pullables.push({ id: t.id, point: pos, kind: 'capsule', grille, prompt: 'Pull capsule tube' });
    }
    // The wire rack round their feet (drawn only): two rails along the row, a cross wire between each pair.
    const rz = CAPSULES[0]?.z ?? 7.93;
    for (const dz of [-0.007, 0.007]) pbox('f', 'metal', 0x9aa0a6, [G.x0, LOCKER.floor + 0.012, rz + dz - 0.0012], [G.x1, LOCKER.floor + 0.0144, rz + dz + 0.0012]);
    for (let i = 0; i <= CAPSULES.length; i++) {
      const x = (CAPSULES[0]?.x ?? G.x0) - 0.014 + i * 0.028;
      pbox('f', 'metal', 0x9aa0a6, [x - 0.0012, LOCKER.floor, rz - 0.009], [x + 0.0012, LOCKER.floor + 0.0144, rz + 0.009]);
    }
    smalls.push({ id: 'capsules', pos: [(G.x0 + G.x1) / 2, 0, CL.z1 + 0.1] });
  }
  if (MAGNET.size.capsule + MAGNET.slack > G.gap) throw new Error('koban: the capsule grille gap is too small for a capsule');

  // ---- The tall evidence shelves (north wall and the north west corner): steel posts, five boards, boxes and bags on them;
  // one solid block each (the camera and the rat), the top board walkable.
  const shelf = (s: { x0: number; x1: number; z0: number; z1: number; top: number }, tag: string, seed: number): void => {
    col([s.x0, 0, s.z0], [s.x1, s.top, s.z1], tag, 'metal');
    const posts: Array<[number, number]> = [[s.x0 + 0.02, s.z0 + 0.02], [s.x1 - 0.02, s.z0 + 0.02], [s.x0 + 0.02, s.z1 - 0.02], [s.x1 - 0.02, s.z1 - 0.02]];
    for (const [x, z] of posts) pbox('f', 'metal', 0x6a7074, [x - 0.015, 0, z - 0.015], [x + 0.015, s.top, z + 0.015]);
    // A steel back panel against the wall (the shelves read as shelves, not as a block of boxes).
    if (s.z1 >= EV_ROOM_Z1 - 0.001) pbox('f', 'enamel', 0x4a5054, [s.x0 + 0.03, 0.02, s.z1 - 0.012], [s.x1 - 0.03, s.top - 0.02, s.z1 - 0.004]);
    for (let b = 0; b < 5; b++) {
      const y = 0.08 + b * ((s.top - 0.08) / 4);
      pbox('f', 'metal', 0x7a8084, [s.x0, y - 0.02, s.z0], [s.x1, y, s.z1]);
      if (b === 4) continue;
      // Boxes, file bundles and sealed bags on the board, gaps between them (a row along the length, set back from the front).
      const alongX = s.x1 - s.x0 >= s.z1 - s.z0;
      const len = alongX ? s.x1 - s.x0 : s.z1 - s.z0;
      const room = (s.top - 0.08) / 4 - 0.06;
      let u = 0.05;
      let i = 0;
      while (u < len - 0.14) {
        const kind = (seed + i * 7 + b) % 5;
        const w = kind === 2 ? 0.22 : 0.14 + ((seed + b * 3 + i) % 4) * 0.05;
        const h = Math.min(room, kind === 2 ? 0.1 : 0.16 + ((seed + i + b) % 3) * 0.06);
        const color = kind === 0 ? 0xd8d0b8 : kind === 1 ? 0xc0a070 : kind === 2 ? 0xd8dce0 : kind === 3 ? 0xb89868 : 0x3a5a8a;
        const mat: PropMatId = kind === 2 ? 'plastic' : 'paper';
        const u1 = Math.min(len - 0.05, u + w);
        const back = 0.08 + ((seed + i) % 3) * 0.04;
        if (alongX) pbox('f', mat, color, [s.x0 + u, y, s.z0 + back], [s.x0 + u1, y + h, s.z1 - 0.05], kind === 2 ? [0, 0.08, 0] : undefined);
        else pbox('f', mat, color, [s.x0 + back, y, s.z0 + u], [s.x1 - 0.05, y + h, s.z0 + u1], kind === 2 ? [0, 0.08, 0] : undefined);
        // A white or red evidence label on its front.
        const lc = kind === 2 ? 0xc83a2a : 0xece6d4;
        if (alongX) pbox('f', 'paper', lc, [s.x0 + u + 0.03, y + h * 0.4, s.z0 + back - 0.002], [s.x0 + u + 0.09, y + h * 0.4 + 0.04, s.z0 + back]);
        else pbox('f', 'paper', lc, [s.x1 - 0.052, y + h * 0.4, s.z0 + u + 0.03], [s.x1 - 0.05, y + h * 0.4 + 0.04, s.z0 + u + 0.09]);
        u = u1 + 0.04 + ((seed + i) % 2) * 0.05;
        i++;
      }
    }
  };
  shelf(SHELF_N, 'shelf_n', 2);
  shelf({ ...SHELF_NW, z1: SHELF_N.z0 }, 'shelf_nw', 5);
  shelf({ ...SHELF_NW, z0: SHELF_N.z0 }, 'shelf_nw', 7);
  // Evidence bags heaped on the floor by the north shelf (sealed plastic, a red label each; soft: drawn only, a hide spot).
  for (const [x, z, s] of [[8.3, 10.42, 1], [8.52, 10.38, 0.8], [7.9, 10.44, 0.9]] as Array<[number, number, number]>) {
    pbox('f', 'plastic', 0xd8dce0, [x - 0.1 * s, 0, z - 0.08 * s], [x + 0.1 * s, 0.05 * s, z + 0.08 * s], [0, s, 0]);
    pbox('f', 'paper', 0xc83a2a, [x - 0.03, 0.05 * s, z - 0.02], [x + 0.03, 0.05 * s + 0.002, z + 0.02], [0, s, 0]);
    smalls.push({ id: 'evidence_bag', pos: [x, 0, z] });
  }

  // ---- The small ceiling fan (a hugger: motor flush under the ceiling, four short blades) and its pull chain (a swing cord).
  {
    const f = FAN_EV;
    pcyl('h', 'enamel', 0x8a8478, [f.x, f.pivot + 0.01, f.z], [f.x, 3.0, f.z], 0.08, 16, 0.1);
    for (let b = 0; b < 4; b++) {
      const a = (b / 4) * Math.PI * 2 + 0.3;
      pbox('h', 'wood', 0x6a4a30, [f.x + 0.07, f.pivot + 0.04, f.z - 0.045], [f.x + 0.3, f.pivot + 0.047, f.z + 0.045], [0, a, 0]);
    }
    psph('h', 'glass', 0xe8dcc0, [f.x, f.pivot + 0.005, f.z], 0.05, 12, [1, 0.5, 1]);
  }

  // ---- The camera's cable conduit down the east wall north of the door (a pole to the north shelf's top), its run to the
  // camera over the door.
  {
    const c = EV_CONDUIT;
    pcyl('f', 'metal', 0x8a8e8a, [c.x, 0.04, c.z], [c.x, 2.24, c.z], c.r, 10);
    pcyl('h', 'metal', 0x8a8e8a, [c.x, 2.24, c.z], [c.x, 2.24, EV_DOOR_Z + 0.06], c.r, 10);
    psph('h', 'metal', 0x8a8e8a, [c.x, 2.24, c.z], c.r * 1.05, 10);
    for (const y of [0.5, 1.2, 1.9]) pbox('f', 'metal', C.chrome, [c.x - 0.004, y, c.z - 0.028], [W_EV.x0, y + 0.018, c.z + 0.028]);
    pbox('f', 'metal', 0x6e7470, [c.x - 0.04, 0, c.z - 0.05], [W_EV.x0, 0.1, c.z + 0.05]);
    k.cylCol([c.x, 0, c.z], [c.x, SHELF_N.top, c.z], c.r, 'ev_conduit', 'metal');
  }

  // ---- Route B's lagged heating pipe: up the corridor's south east corner to the valve box, north under the ceiling tiles,
  // its end turned up into the ceiling over the floor east of the pad.
  {
    const r = EV_RISER;
    const lag = 0xbab4a4;
    pcyl('f', 'cloth', lag, [r.x, 0.02, r.z], [r.x, VALVE_BOX.top - 0.1, r.z], r.r, 12);
    k.cylCol([r.x, 0, r.z], [r.x, VALVE_BOX.top - 0.1, r.z], r.r, 'ev_riser', 'cloth');
    pbox('f', 'metal', 0x6a6e70, [r.x - 0.05, 0, r.z - 0.05], [r.x + 0.05, 0.05, r.z + 0.05]);
    for (const y of [0.6, 1.3, 2.0]) pbox('f', 'metal', 0x8a8478, [r.x - r.r - 0.004, y, r.z - r.r - 0.004], [r.x + r.r + 0.004, y + 0.015, r.z + r.r + 0.004]);
    // The valve box (lagged, a hand wheel on its face), the riser into it, the pipe out of its north face.
    const V = VALVE_BOX;
    box([V.x0, V.top - 0.2, V.z0], [V.x1, V.top, V.z1], kit.surface({ color: lag, roughness: 0.9 }), 'valve_box', 'cloth', { cast: true });
    pcyl('f', 'cloth', lag, [r.x, VALVE_BOX.top - 0.12, r.z], [r.x, V.top - 0.1, V.z0 + 0.04], r.r, 10);
    pcyl('f', 'metal', C.red, [V.x0 - 0.02, V.top - 0.1, (V.z0 + V.z1) / 2], [V.x0 - 0.002, V.top - 0.1, (V.z0 + V.z1) / 2], 0.004, 6);
    const wheel = new THREE.TorusGeometry(0.035, 0.005, 6, 16);
    k.geosOwn.push(wheel);
    const wm = new THREE.Mesh(wheel, kit.surface({ color: 0xa82820, roughness: 0.5, metalness: 0.4 }));
    wm.position.set(V.x0 - 0.022, V.top - 0.1, (V.z0 + V.z1) / 2);
    wm.rotation.y = HALF_PI;
    k.root.add(wm);
    const p = EV_PIPE;
    const y = p.top - p.r;
    pcyl('f', 'cloth', lag, [p.x, y, p.z0], [p.x, y, p.z1 - 0.04], p.r, 14);
    pcyl('f', 'cloth', lag, [p.x, y, p.z1 - 0.04], [p.x, 3.0, p.z1 - 0.04], p.r, 14);
    psph('f', 'cloth', lag, [p.x, y, p.z1 - 0.04], p.r * 1.05, 12);
    for (let z = p.z0 + 0.3; z < p.z1 - 0.1; z += 0.45) {
      pbox('f', 'metal', 0x9aa0a4, [p.x - p.r - 0.004, y - 0.005, z - 0.008], [p.x + p.r + 0.004, y + 0.005, z + 0.008], [HALF_PI, 0, 0]);
      pcyl('h', 'metal', 0x6a6e70, [p.x, p.top + 0.002, z], [p.x, 3.0, z], 0.004, 4);
    }
    k.cylCol([p.x, y, p.z0], [p.x, y, p.z1], p.r, 'ev_pipe', 'cloth');
    // The ceiling tiles over it: two lifted out of their grid (dark gaps, one lying askew on the grid), the grid's tees.
    pbox('h', 'metal', 0x1a1c1e, [p.x - 0.2, 2.993, 8.3], [p.x + 0.11, 2.997, 8.9]);
    pbox('h', 'paint', 0xd8d4c8, [p.x - 0.25, 2.95, 8.95], [p.x + 0.08, 2.965, 9.5], [0.12, 0, 0.05]);
    for (const z of [8.3, 8.9, 9.5]) pbox('h', 'metal', 0xe8e8e4, [EV_CORR.x0 + 0.05, 2.985, z - 0.01], [EV_CORR.x1, 2.995, z + 0.01]);
  }

  // ---- Lights: the corridor's panel, a wall light over the keypad door (the pad reads in it), the evidence room's caged bulb.
  k.panel(10.55, 8.5, { color: 0xdcf2e4, cd: 12, dist: 6.0 }, 'panel_ev_corridor', HALF_PI);
  {
    const pos: V3 = [W_EV.x1 + 0.1, DOOR_H + 0.35, EV_DOOR_Z - 0.1];
    pbox('f', 'metal', C.black, [W_EV.x1, pos[1] - 0.03, pos[2] - 0.08], [W_EV.x1 + 0.04, pos[1] + 0.03, pos[2] + 0.08]);
    pbox('f', 'glow', 0xfff0d8, [W_EV.x1 + 0.04, pos[1] - 0.025, pos[2] - 0.06], [W_EV.x1 + 0.05, pos[1] + 0.02, pos[2] + 0.06]);
    k.point([pos[0] + 0.1, pos[1] - 0.1, pos[2]], { color: 0xfff0d8, cd: 3.5, dist: 3.2 }, 'koban_pad_light');
  }

  for (const o of culled) o.userData[RENDER_CULL] = true;
  for (const t of tubes) t.userData[RENDER_CULL] = true;
  let shown = true;
  const tmp = new THREE.Vector3();
  /**
   * Per frame (the region's update): the wing's small drawables shown only while the camera may see into the wing (`from`:
   * the camera's world position). A capsule tube is hidden only while it still stands in the capsule locker (a pulled or
   * carried one always shows).
   */
  let frames = 0;
  const cull = (from: THREE.Vector3): void => {
    // Everything drawn for the load's first frames (the warm up compiles every program they use), culled after.
    const on = ++frames <= WING_CULL_AFTER || wingDrawnFrom(from.x, from.z);
    if (on !== shown) {
      shown = on;
      for (const o of culled) o.visible = on;
    }
    for (const t of tubes) {
      t.getWorldPosition(tmp);
      const inLocker = tmp.x > CAP_LOCKER.x0 && tmp.x < CAP_LOCKER.x1 && tmp.z > CAP_LOCKER.z0 && tmp.z < CAP_LOCKER.z1 && tmp.y < 0.3;
      t.visible = on || !inLocker;
    }
  };
  const adopt = (o: THREE.Object3D): void => {
    o.userData[RENDER_CULL] = true;
    culled.push(o);
  };
  return { heist, props, pullables, page, cull, adopt, culled: () => [...culled, ...tubes] };
}

/**
 * Where the camera may see into the evidence wing from: inside it, the hall's east part, or the lobby's north east (through
 * the lobby door and the hall's wing door the corridor's floor shows). Anywhere else its small drawables are hidden.
 */
export function wingDrawnFrom(x: number, z: number): boolean {
  if (x > WING.x0 - 0.1 && z > W_N_Z0 - 0.05) return true;
  return x > 8.6 && z > 2.95 && z < W_N_Z0 + 0.2;
}
const W_N_Z0 = 7.2;
/** Frames after the load before the wing's small drawables are culled by the camera (as the storm drains' reach). */
const WING_CULL_AFTER = 30;

/**
 * The exit vent's open mouth (P5-018: its link to the back alley): the grille hangs open from its top hinge pins, the duct's
 * throat shows the alley's cool night ahead (a one sided film faded as the camera comes near: `ventFilm.ts`), the duct's back
 * closes the hole for the rat (the link hands over before it).
 */
export function buildExitVentMouth(k: WingKit, v: { x0: number; x1: number; h: number; z: number; t: number }): void {
  const { pbox } = k;
  // The grille swung up off its bottom screws and hanging tilted out over the mouth from its top hinge pins.
  const gz = v.z - 0.02;
  pbox('f', 'metal', 0x55605c, [v.x0 - 0.01, v.h + 0.005, gz - 0.02], [v.x1 + 0.01, v.h + 0.02, gz]);
  for (let i = 0; i < 6; i++) pbox('f', 'metal', 0x7f8a86, [v.x0 + 0.015, v.h - 0.02 - i * 0.012, gz - 0.06 - i * 0.03], [v.x1 - 0.015, v.h - 0.008 - i * 0.012, gz - 0.05 - i * 0.03], [0.9, 0, 0]);
  // The galvanised liner inside the hole (never flush with the wall's cut faces), the duct's floor and its back.
  pbox('f', 'metal', 0xa8aeb4, [v.x0 + 0.004, 0, v.z + 0.004], [v.x0 + 0.014, v.h - 0.004, v.z + v.t - 0.004]);
  pbox('f', 'metal', 0xa8aeb4, [v.x1 - 0.014, 0, v.z + 0.004], [v.x1 - 0.004, v.h - 0.004, v.z + v.t - 0.004]);
  pbox('f', 'metal', 0xa8aeb4, [v.x0 + 0.004, v.h - 0.014, v.z + 0.004], [v.x1 - 0.004, v.h - 0.004, v.z + v.t - 0.004]);
  pbox('f', 'metal', 0x8a9096, [v.x0 + 0.014, 0.001, v.z + 0.004], [v.x1 - 0.014, 0.006, v.z + v.t + 0.25]);
  // The duct beyond the wall turns east (its side wall a hand in, lit by the alley's cool light).
  pbox('f', 'metal', 0x3a4450, [v.x0, 0, v.z + v.t + 0.25], [v.x1, v.h, v.z + v.t + 0.27]);
  k.col([v.x0 - 0.05, 0, v.z + v.t + 0.25], [v.x1 + 0.05, v.h + 0.05, v.z + v.t + 0.3], 'exit_vent_back', 'metal');
  const film = makeVentFilm('koban_exit_vent_haze', 0x34445c, v.x1 - v.x0 - 0.03, v.h - 0.02, [(v.x0 + v.x1) / 2, v.h / 2, v.z + v.t + 0.2], [0, 0, -1]);
  k.geosOwn.push(film.geometry);
  k.kit.track(film.material as THREE.Material);
  k.root.add(film);
}
