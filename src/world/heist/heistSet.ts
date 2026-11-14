import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import type { Interactable } from '../../systems/interact';
import { DRAWER, EntryChoice, KEYPAD, KEY_LABELS, PlatePresser, drawerSlide, fromPadLocal, keypadCodeOk, newDrawer, newKeypadEntry, PAD_THREAT, padThreatYaw, pickPadThreat, plateLocal, plateWorld, pressKey, pullDrawer, stepDrawer, toPadLocal, type DrawerState, type EntryZone, type KeypadEntry } from '../../systems/heist';
import type { RegionPhysicsApi } from '../region';
import { SurfaceKit, tiledBox, tileForMaterial } from '../prefabs/geom';
import { grainMap } from '../../render/mapSoften';
import { drawGlyph } from '../regions/sento/pageArt';
import { texAnisotropyAtLeast } from '../../render/textureQuality';

/**
 * P5-015 heist toolkit in a region (GAME.md "Chapter 4 systems": Heist toolkit). The drawn and live parts of the pure rules in
 * `systems/heist.ts`: keypads (12 floor key plates with stroked digits, a four dot read out at the head of the pad, a door
 * they open), desk drawers (pulled open by `interact`, an item inside) and the entry choice (commit zones). A region builds one
 * `HeistSet` from a `HeistSpec`, adds `root` to its scene, passes `colliders` and `interactables`, and wires `bind`
 * (`onPhysics`), `step` (`stepActors`), `carryRat` (the drawer's front pushes a rat in its way out with it), `stage`
 * (`cutsceneStage`: a mission writes the save's code) and `debug` (`region('heist')`).
 *
 * Events (bus): `keypad:digit`, `keypad:wrong`, `keypad:ok`, `heist:alarm`, `drawer:pull`, `drawer:open`, `heist:entry`; sounds
 * `sfx_keypad_right`, `sfx_keypad_wrong`, `sfx_keypad_beep`, `sfx_alarm_bell`, `sfx_drawer_slide`; noises (`noise:emit`
 * kind `interact`): a wrong press `KEYPAD.wrongNoise` m, a plate's click `KEYPAD.pressNoise` m, a pull `DRAWER.noise` m.
 */
export interface KeypadSpec {
  id: string;
  /** The pad's middle on the floor (world m) and its heading: local +z points at the door (the 1 2 3 row farthest). */
  pos: Vec3Tuple;
  yaw: number;
  /** The code (four digits) when the region knows it; a mission stages the save's (`stage({ heist: { code } })`). */
  code?: string | null;
  /** What the right code opens: a static collider tag removed and a drawn object slid by `slide` (world m) over `time` s. */
  door?: { tag: string; object?: THREE.Object3D; slide: Vec3Tuple; time?: number; collider?: ColliderDesc; openCollider?: ColliderDesc };
  /**
   * Where the read out plaque hangs, in the pad's frame (x left as the rat faces the door, z toward it); default the middle of
   * the pad's head. Put it on a wall beside a door it opens (never on the door).
   */
  readout?: [number, number];
  /** A lamp that flashes red while the alarm rings (`alarm` s). */
  alarm?: { light: THREE.PointLight; material?: THREE.MeshStandardMaterial; seconds?: number };
}

export interface DrawerSpec {
  id: string;
  /** The bottom middle of the drawer's front face when closed (world m) and its heading (the way it slides out). */
  pos: Vec3Tuple;
  yaw: number;
  /** Front panel width and height, the tray's depth (m). */
  w: number;
  h: number;
  d: number;
  /** What lies inside (shown once it slides out): an id for the event and a drawn object (local to the tray: x across, z out). */
  item?: { id: string; object?: THREE.Object3D };
  /** The drawer's colour (painted steel). */
  color?: number;
  /**
   * How the item shows once open (GAME.md "shows what is inside"): `lift` (default) lifts it over the front and turns it while
   * the rat is near; `stand` leaves it where the region built it (an item tall enough to stand in the tray and show over the
   * front, P5-018: nothing hovers over the tray).
   */
  show?: 'lift' | 'stand';
}

export interface HeistSpec {
  keypads?: readonly KeypadSpec[];
  drawers?: readonly DrawerSpec[];
  entries?: readonly EntryZone[];
}

interface LiveKeypad {
  spec: KeypadSpec;
  entry: KeypadEntry;
  presser: PlatePresser;
  group: THREE.Group;
  plates: THREE.Mesh[];
  plateMats: THREE.MeshStandardMaterial[];
  labels: THREE.MeshStandardMaterial[];
  dots: THREE.MeshStandardMaterial[];
  /** Per plate: seconds left of its flash and its colour; the read out's flash. */
  flash: Array<{ t: number; color: number }>;
  readout: { t: number; color: number };
  /** The plate pressed down (until the feet leave it) and its sink (m). */
  sinks: number[];
  door: { t: number; open: boolean; from: THREE.Vector3 | null };
  alarm: { t: number; count: number };
  presses: number;
}

interface LiveDrawer {
  spec: DrawerSpec;
  state: DrawerState;
  group: THREE.Group;
  item: THREE.Object3D | null;
  colliderOut: boolean;
  /** Pulled during this step (before the set stepped): its 1 s starts with the next step. */
  fresh: boolean;
  /** The item's rest place in the tray, and how far it is shown (0 lying in the tray, 1 lifted over the front and turning). */
  rest: { y: number; yaw: number } | null;
  show: number;
  spin: number;
  /** Seconds since it came open. */
  openFor: number;
}

/** Colours of the read out and the digits. */
const LIT = { digit: 0xffc27a, right: 0x7dff9a, wrong: 0xff4a3a, idle: 0x1a1d22, ok: 0x5cff88 } as const;
const FLASH = { right: 0.45, wrong: 0.7 } as const;
const DOOR_TIME = 1.2;
/** The item shown over an open drawer: lift over the front's top (m), rise time (s), turn (rad/s), tilt (rad), near (m), hold (s). */
const ITEM_SHOW = { lift: 0.05, rise: 0.35, spin: 1.1, tilt: 0.55, near: 0.9, hold: 2.5 } as const;
/** The camera guide in front of a pulled drawer: how far to the side and out it reaches (m), and how long after it opened (s). */
const DRAWER_GUIDE = { side: 0.3, out: 0.9, after: 3 } as const;
/** The camera guide's margin round a keypad (m). */
const KEYPAD_GUIDE = 0.12;
/** How hard the guide turns toward the pad's middle line from a side column (m: the lateral offset over this is the tangent). */
const KEYPAD_GUIDE_TURN = 0.8;
/**
 * The read out: a plaque on the wall at the pad's head (local z past the pad's edge, its middle's height over the floor), over a
 * rat's head so it never stands in the way to the door.
 */
export const READOUT = { z: 0.035, y: 0.25 } as const;
/** P7-265: the drawers' painted steel grain (`grainMap`): 25 cm a repeat, 30% of the grain's variation (koban's steel too). */
export const DRAWER_GRAIN = { tile: 0.25, strength: 0.3 } as const;
const ALARM_TIME = 8;
/** A rat's half length (m): the drawer front pushes the feet this far ahead of it. */
const RAT_HALF = 0.11;

/** The plate label atlas: 4 by 3 cells of 128 px, the 12 labels in pad order (a colour sheet and a glow sheet). */
function labelAtlas(): { color: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null {
  if (typeof document === 'undefined') return null;
  const make = (bg: string, ink: string, width: number): THREE.CanvasTexture | null => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 384;
    const g = c.getContext('2d');
    if (!g) return null;
    g.fillStyle = bg;
    g.fillRect(0, 0, c.width, c.height);
    g.strokeStyle = ink;
    g.lineWidth = width;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    KEY_LABELS.forEach((k, i) => {
      const cx = (i % 4) * 128;
      const cy = Math.floor(i / 4) * 128;
      drawGlyph(g, k, cx + 34, cy + 22, 60, 84, 0);
    });
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = texAnisotropyAtLeast(8);
    return t;
  };
  const color = make('#30353b', '#f4e6cc', 13);
  const glow = make('#000000', '#ffffff', 13);
  return color && glow ? { color, glow } : null;
}

export class HeistSet {
  readonly root = new THREE.Group();
  readonly colliders: ColliderDesc[] = [];
  readonly interactables: Interactable[] = [];
  private readonly kit = new SurfaceKit();
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly pads: LiveKeypad[] = [];
  private readonly drawers: LiveDrawer[] = [];
  private readonly entry: EntryChoice;
  private api: RegionPhysicsApi | null = null;
  private feet: Vec3Tuple | null = null;
  private stepT = 0;
  /** P5-083: the human the pad camera frames (`PAD_THREAT`), and the debug switch for the negative control. */
  private threat: string | null = null;
  private threatCam = true;

  constructor(readonly spec: HeistSpec) {
    this.root.name = 'heist_set';
    this.entry = new EntryChoice(spec.entries ?? []);
    const atlas = labelAtlas();
    if (atlas) this.textures.push(atlas.color, atlas.glow);
    for (const k of spec.keypads ?? []) this.buildKeypad(k, atlas);
    for (const d of spec.drawers ?? []) this.buildDrawer(d);
  }

  // ---- Build ---------------------------------------------------------------------------------------

  private buildKeypad(spec: KeypadSpec, atlas: { color: THREE.CanvasTexture; glow: THREE.CanvasTexture } | null): void {
    const g = new THREE.Group();
    g.name = `keypad_${spec.id}`;
    g.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    g.rotation.y = spec.yaw;
    const p = KEYPAD.plate + KEYPAD.gap;
    const W = KEYPAD.cols * p + 0.07;
    const D = KEYPAD.rows * p + 0.07;
    // The frame: a dark steel tray the plates sit in, a bevelled lip round it.
    const frameMat = this.kit.surface({ color: 0x2c3036, roughness: 0.5, metalness: 0.65 });
    const lipMat = this.kit.surface({ color: 0x4a5058, roughness: 0.4, metalness: 0.75 });
    const box = (w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      const geo = new THREE.BoxGeometry(w, h, d);
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    box(W, 0.006, D, frameMat, 0, 0.003, 0);
    for (const s of [-1, 1]) {
      box(0.022, 0.016, D, lipMat, (s * (W - 0.022)) / 2, 0.008, 0);
      box(W, 0.016, 0.022, lipMat, 0, 0.008, (s * (D - 0.022)) / 2);
    }
    // The plates: steel floor plates (decal_keypad_plate_blank, P7-213: the bevelled plate with its screws, the game draws the
    // digits), each with a stroked label inset on its top (`labels`: its own material so it can flash).
    const plateMat = this.kit.track(new THREE.MeshStandardMaterial({ map: this.kit.image('decal_keypad_plate_blank'), color: 0xd8dce0, roughness: 0.42, metalness: 0.55 }));
    const plateGeo = new THREE.BoxGeometry(KEYPAD.plate, 0.008, KEYPAD.plate);
    this.geos.push(plateGeo);
    const plates: THREE.Mesh[] = [];
    const plateMats: THREE.MeshStandardMaterial[] = [];
    const labels: THREE.MeshStandardMaterial[] = [];
    KEY_LABELS.forEach((_, i) => {
      const [lx, lz] = plateLocal(i);
      // Each plate its own copy of the steel (its rim lights with the flash: the label is under the rat's body).
      const pm = this.kit.track(plateMat.clone());
      plateMats.push(pm);
      const plate = new THREE.Mesh(plateGeo, pm);
      plate.position.set(lx, KEYPAD.top - 0.004, lz);
      plate.receiveShadow = true;
      plate.castShadow = false;
      g.add(plate);
      plates.push(plate);
      // The label: a 0.15 m square on the plate's top, its glyph's top toward the door (local +z), read by a rat facing it.
      const lg = new THREE.PlaneGeometry(0.15, 0.15);
      const uv = lg.getAttribute('uv') as THREE.BufferAttribute;
      const c = i % 4;
      const r = Math.floor(i / 4);
      for (let v = 0; v < uv.count; v++) uv.setXY(v, (c + uv.getX(v)) / 4, 1 - (r + 1) / 3 + uv.getY(v) / 3);
      uv.needsUpdate = true;
      lg.rotateX(-Math.PI / 2);
      lg.rotateY(Math.PI);
      this.geos.push(lg);
      const lm = this.kit.track(
        new THREE.MeshStandardMaterial({ color: atlas ? 0xffffff : 0x3a3f46, roughness: 0.55, metalness: 0.3, emissive: LIT.digit, emissiveIntensity: 0.8, ...(atlas ? { map: atlas.color, emissiveMap: atlas.glow } : {}) }),
      );
      labels.push(lm);
      const label = new THREE.Mesh(lg, lm);
      label.position.set(0, 0.0048, 0);
      label.name = `key_${KEY_LABELS[i]}`;
      plate.add(label);
    });
    // The read out at the head of the pad (past the 1 2 3 row): a steel box with four dots that fill with the right digits.
    const ro = spec.readout ?? [0, D / 2 + READOUT.z];
    const head = box(0.3, 0.07, 0.03, frameMat, ro[0], READOUT.y, ro[1]);
    head.castShadow = true;
    const dots: THREE.MeshStandardMaterial[] = [];
    const dotGeo = new THREE.CircleGeometry(0.014, 16);
    this.geos.push(dotGeo);
    for (let i = 0; i < KEYPAD.length; i++) {
      const dm = this.kit.track(new THREE.MeshStandardMaterial({ color: 0x101214, roughness: 0.4, emissive: LIT.idle, emissiveIntensity: 1 }));
      dots.push(dm);
      const dot = new THREE.Mesh(dotGeo, dm);
      // Its face toward the reader (local -z).
      dot.rotation.y = Math.PI;
      dot.position.set(ro[0] + (1.5 - i) * 0.055, READOUT.y, ro[1] - 0.0165);
      g.add(dot);
    }
    this.root.add(g);
    // Colliders: the pad's top (a 1.4 cm step the feet walk up) and the read out.
    const at = (lx: number, lz: number): Vec3Tuple => fromPadLocal(spec, lx, 0, lz);
    const c0 = at(0, 0);
    this.colliders.push({ shape: 'box', pos: [c0[0], spec.pos[1] + KEYPAD.top / 2, c0[2]], half: [W / 2, KEYPAD.top / 2, D / 2], yaw: spec.yaw, tag: `keypad_${spec.id}`, surface: 'metal' });
    const h0 = at(ro[0], ro[1]);
    this.colliders.push({ shape: 'box', pos: [h0[0], spec.pos[1] + READOUT.y, h0[2]], half: [0.15, 0.035, 0.015], yaw: spec.yaw, tag: `keypad_${spec.id}_head`, surface: 'metal' });
    this.pads.push({
      spec,
      entry: newKeypadEntry(spec.code ?? null),
      presser: new PlatePresser(spec),
      group: g,
      plates,
      plateMats,
      labels,
      dots,
      flash: KEY_LABELS.map(() => ({ t: 0, color: LIT.digit })),
      readout: { t: 0, color: LIT.idle },
      sinks: KEY_LABELS.map(() => 0),
      door: { t: 0, open: false, from: spec.door?.object ? spec.door.object.position.clone() : null },
      alarm: { t: 0, count: 0 },
      presses: 0,
    });
  }

  private buildDrawer(spec: DrawerSpec): void {
    const g = new THREE.Group();
    g.name = `drawer_${spec.id}`;
    g.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    g.rotation.y = spec.yaw;
    // P7-265: painted steel with the shared grain as its map (a faint worn paint fleck, no texture memory), tiled boxes.
    const paint = grainMap(this.kit.surface({ color: spec.color ?? 0x5d6b62, roughness: 0.55, metalness: 0.45 }), DRAWER_GRAIN);
    const inner = grainMap(this.kit.surface({ color: 0x3c423f, roughness: 0.7, metalness: 0.3 }), DRAWER_GRAIN);
    const tb = (w: number, h: number, d: number): THREE.BufferGeometry => tiledBox(w, h, d, tileForMaterial(paint));
    const chrome = this.kit.surface({ color: 0xc8ccd0, roughness: 0.25, metalness: 0.9 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
      this.geos.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      return m;
    };
    const t = 0.012;
    // Front panel (its outer face at local z 0), the tray behind it: bottom, two sides and a back, open on top.
    add(tb(spec.w, spec.h, t), paint, 0, spec.h / 2, -t / 2);
    const tw = spec.w - 0.03;
    const th = spec.h * 0.7;
    add(tb(tw, 0.008, spec.d), inner, 0, 0.02, -t - spec.d / 2);
    for (const s of [-1, 1]) add(tb(0.008, th, spec.d), inner, (s * (tw - 0.008)) / 2, 0.02 + th / 2, -t - spec.d / 2);
    add(tb(tw, th, 0.008), inner, 0, 0.02 + th / 2, -t - spec.d + 0.004);
    // A bar handle across the front (two posts), and a card slot frame over it.
    const bar = add(new THREE.CylinderGeometry(0.006, 0.006, spec.w * 0.5, 10), chrome, 0, spec.h * 0.62, 0.022);
    bar.rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.004, 0.004, 0.022, 8), chrome, s * spec.w * 0.22, spec.h * 0.62, 0.011).rotation.x = Math.PI / 2;
    add(new THREE.BoxGeometry(0.07, 0.03, 0.004), chrome, 0, spec.h * 0.84, 0.002);
    const item = spec.item?.object ?? null;
    if (item) {
      item.position.y += 0.024;
      item.position.z += -t - spec.d * 0.42;
      g.add(item);
    }
    this.root.add(g);
    const live: LiveDrawer = { spec, state: newDrawer(), group: g, item, colliderOut: false, fresh: false, rest: item ? { y: item.position.y, yaw: item.rotation.y } : null, show: 0, spin: 0, openFor: 0 };
    this.drawers.push(live);
    // The handle in reach of a rat on the floor in front (the pull pushes him back with the drawer's front).
    const handle = this.drawerPoint(spec, 0, Math.min(0.12, spec.h * 0.62), 0.06);
    this.interactables.push({
      id: `drawer:${spec.id}`,
      kind: 'generic',
      pos: handle,
      radius: 0.26,
      prompt: 'Pull',
      enabled: () => !live.state.pulling && !live.state.open,
      use: () => this.pull(live),
    });
  }

  /** A point in a closed drawer's frame (x across, y up, z out of the front) in world m. */
  private drawerPoint(spec: DrawerSpec, x: number, y: number, z: number): Vec3Tuple {
    const c = Math.cos(spec.yaw);
    const s = Math.sin(spec.yaw);
    return [spec.pos[0] + x * c + z * s, spec.pos[1] + y, spec.pos[2] - x * s + z * c];
  }

  // ---- Runtime -------------------------------------------------------------------------------------

  bind(api: RegionPhysicsApi): void {
    this.api = api;
  }

  /** Per fixed step: the rat's feet (null without a rat). */
  step(dt: number, feet: Vec3Tuple | null): void {
    this.stepT += dt;
    this.feet = feet ? [feet[0], feet[1], feet[2]] : null;
    for (const k of this.pads) this.stepPad(k, dt, feet);
    for (const d of this.drawers) {
      if (d.fresh) d.fresh = false;
      else if (stepDrawer(d.state, dt)) this.opened(d);
      d.group.position.set(d.spec.pos[0] + Math.sin(d.spec.yaw) * drawerSlide(d.state), d.spec.pos[1], d.spec.pos[2] + Math.cos(d.spec.yaw) * drawerSlide(d.state));
      this.showItem(d, dt, feet);
    }
    const chosen = this.entry.step(feet);
    if (chosen && feet) this.api?.bus.emit('heist:entry', { id: chosen, pos: [feet[0], feet[1], feet[2]] });
  }

  /**
   * "Shows what is inside" (GAME.md): the front panel hides a tray's floor from a camera at rat height, so once open the item
   * lifts over the front (`ITEM_SHOW.lift` m over its top) and turns slowly while the rat is near (and for the first
   * `ITEM_SHOW.hold` s), then settles back into the tray when he leaves.
   */
  private showItem(d: LiveDrawer, dt: number, feet: Vec3Tuple | null): void {
    if (d.state.open) d.openFor += dt;
    if (!d.item || !d.rest || d.spec.show === 'stand') return;
    const front = this.drawerPoint(d.spec, 0, 0, DRAWER.travel);
    const near = !!feet && Math.hypot(feet[0] - front[0], feet[2] - front[2]) < ITEM_SHOW.near;
    const want = d.state.open && (near || d.openFor < ITEM_SHOW.hold) ? 1 : 0;
    d.show = want > d.show ? Math.min(1, d.show + dt / ITEM_SHOW.rise) : Math.max(0, d.show - dt / ITEM_SHOW.rise);
    if (d.show > 0) d.spin += dt * ITEM_SHOW.spin;
    const e = d.show * d.show * (3 - 2 * d.show);
    d.item.position.y = d.rest.y + e * (d.spec.h + ITEM_SHOW.lift - d.rest.y);
    d.item.rotation.y = d.rest.yaw + d.spin;
    // Tipped up toward the viewer while shown (a key lying flat reads as a line from rat height).
    d.item.rotation.x = e * ITEM_SHOW.tilt;
  }

  /**
   * The drawer's front pushes a rat standing in its way out with it (`BuiltRegion.carryRat`): the feet stay `RAT_HALF` m ahead
   * of the moving front while they are in front of it, inside its width. Null when no drawer moves him.
   */
  carryRat(feet: Vec3Tuple): Vec3Tuple | null {
    for (const d of this.drawers) {
      if (!d.state.pulling && !(d.state.open && !d.colliderOut)) continue;
      const { spec } = d;
      const c = Math.cos(spec.yaw);
      const s = Math.sin(spec.yaw);
      const dx = feet[0] - spec.pos[0];
      const dz = feet[2] - spec.pos[2];
      const across = dx * c - dz * s;
      const out = dx * s + dz * c;
      if (Math.abs(across) > spec.w / 2 + 0.05 || out < -0.05 || feet[1] > spec.pos[1] + spec.h) continue;
      const want = drawerSlide(d.state) + RAT_HALF;
      if (out >= want) continue;
      return [feet[0] + s * (want - out), feet[1], feet[2] + c * (want - out)];
    }
    return null;
  }

  /**
   * `BuiltRegion.cameraGuide`: on a keypad (and `KEYPAD_GUIDE` m round it) the camera turns to look along the pad toward its
   * door (the pad's heading, turned a little toward its middle line from a side column), so the plates lie ahead in the frame
   * whichever way the rat turns on them. With a human coming for the rat (P5-083, `PAD_THREAT`: the alarm's officer, not calm,
   * within 3.9 m) it looks from the rat toward him instead, leaned toward the pad, so his torso and the rat share the frame.
   * Null elsewhere.
   */
  cameraGuide(feet: Vec3Tuple): number | { yaw: number; arm: number; pitch: number } | null {
    const half = (n: number): number => (n * (KEYPAD.plate + KEYPAD.gap)) / 2 + KEYPAD_GUIDE;
    // In front of a drawer that is being pulled or just came open: look into it (the front, the item shown over it).
    for (const d of this.drawers) {
      if (!d.state.pulling && !(d.state.open && d.openFor < DRAWER_GUIDE.after)) continue;
      const c = Math.cos(d.spec.yaw);
      const s = Math.sin(d.spec.yaw);
      const dx = feet[0] - d.spec.pos[0];
      const dz = feet[2] - d.spec.pos[2];
      const across = dx * c - dz * s;
      const out = dx * s + dz * c;
      if (Math.abs(across) <= d.spec.w / 2 + DRAWER_GUIDE.side && out > 0 && out < DRAWER_GUIDE.out) return d.spec.yaw + Math.PI;
    }
    for (const k of this.pads) {
      if (k.entry.open) continue;
      const l = toPadLocal(k.spec, feet);
      // Turned a little toward the pad's middle line from a side column, so the far column stays in the frame too.
      if (Math.abs(l[0]) <= half(KEYPAD.cols) && Math.abs(l[2]) <= half(KEYPAD.rows) && Math.abs(l[1]) < 0.3) {
        const man = this.padThreat(feet);
        if (man) return { yaw: padThreatYaw(k.spec.yaw, feet, man), arm: PAD_THREAT.arm, pitch: PAD_THREAT.pitch };
        return k.spec.yaw + Math.atan2(-l[0], KEYPAD_GUIDE_TURN);
      }
    }
    this.threat = null;
    return null;
  }

  /** P5-083: where the human the pad camera frames stands (`pickPadThreat`), or null. */
  private padThreat(feet: Vec3Tuple): Vec3Tuple | null {
    const all = this.threatCam ? (this.api?.guards?.info() ?? []) : [];
    this.threat = pickPadThreat(all, feet, this.threat);
    return all.find((g) => g.id === this.threat)?.pos ?? null;
  }

  private pull(d: LiveDrawer): void {
    if (!pullDrawer(d.state)) return;
    d.fresh = true;
    const pos = this.drawerPoint(d.spec, 0, d.spec.h / 2, 0.02);
    const bus = this.api?.bus;
    bus?.emit('drawer:pull', { id: d.spec.id, pos });
    bus?.emit('noise:emit', { kind: 'interact', pos, radius: DRAWER.noise, surface: 'metal', source: `drawer:${d.spec.id}` });
    bus?.emit('sfx:play', { id: 'sfx_drawer_slide', pos });
  }

  private opened(d: LiveDrawer): void {
    const pos = this.drawerPoint(d.spec, 0, d.spec.h / 2, DRAWER.travel);
    this.api?.bus.emit('drawer:open', { id: d.spec.id, item: d.spec.item?.id ?? null, pos });
    // The slid out part is solid from now on (the pull pushed the rat clear of it first).
    if (!d.colliderOut && this.api) {
      d.colliderOut = true;
      const mid = this.drawerPoint(d.spec, 0, d.spec.h / 2, DRAWER.travel / 2);
      this.api.addStatics([{ shape: 'box', pos: mid, half: [d.spec.w / 2, d.spec.h / 2, DRAWER.travel / 2], yaw: d.spec.yaw, tag: `drawer_${d.spec.id}_out`, surface: 'metal' }]);
    }
  }

  private stepPad(k: LiveKeypad, dt: number, feet: Vec3Tuple | null): void {
    const hit = k.entry.open ? -1 : k.presser.step(dt, feet);
    if (hit >= 0) this.press(k, hit);
    // Plates: the one stood on sinks a little while the dwell runs, the pressed one all the way while the feet stay on it.
    for (let i = 0; i < k.plates.length; i++) {
      const want = i === k.presser.down ? KEYPAD.sink : i === k.presser.holding ? KEYPAD.sink * 0.4 * Math.min(1, k.presser.stillFor / KEYPAD.dwell) : 0;
      k.sinks[i] = (k.sinks[i] ?? 0) + (want - (k.sinks[i] ?? 0)) * Math.min(1, dt * 30);
      const plate = k.plates[i];
      if (plate) plate.position.y = KEYPAD.top - 0.004 - (k.sinks[i] ?? 0);
      const f = k.flash[i];
      const lm = k.labels[i];
      if (!f || !lm) continue;
      f.t = Math.max(0, f.t - dt);
      lm.emissive.setHex(f.t > 0 ? f.color : k.entry.open ? LIT.ok : LIT.digit);
      lm.emissiveIntensity = f.t > 0 ? 1.6 : k.entry.code === null ? 0.25 : 0.8;
      // The plate's steel glows with the flash (round the rat standing on its label), dimmer while it stays down.
      const pm = k.plateMats[i];
      if (pm) {
        const glow = f.t > 0 ? 0.55 * Math.min(1, f.t / 0.2) : i === k.presser.down ? 0.12 : 0;
        pm.emissive.setHex(f.color);
        pm.emissiveIntensity = glow;
      }
    }
    // The read out: lit dots for the right digits, all red on a wrong press or while the alarm rings, all green when open.
    k.readout.t = Math.max(0, k.readout.t - dt);
    if (k.alarm.t > 0) k.alarm.t = Math.max(0, k.alarm.t - dt);
    const alarmOn = k.alarm.t > 0 && Math.floor(k.alarm.t * 3) % 2 === 0;
    k.dots.forEach((m, i) => {
      const lit = k.entry.open ? LIT.ok : k.readout.t > 0 || alarmOn ? k.readout.color === LIT.idle ? LIT.wrong : k.readout.color : i < k.entry.typed.length ? LIT.right : LIT.idle;
      m.emissive.setHex(lit);
      m.emissiveIntensity = lit === LIT.idle ? 1 : 2.2;
    });
    // The alarm lamp flashes while it rings.
    const lamp = k.spec.alarm;
    if (lamp) {
      const on = k.alarm.t > 0 && Math.sin(k.alarm.t * Math.PI * 4) > 0;
      lamp.light.intensity = on ? 6 : 0;
      if (lamp.material) lamp.material.emissiveIntensity = on ? 3 : 0.2;
    }
    // The door it opens slides over its time.
    const dr = k.spec.door;
    if (dr && k.door.open && k.door.t < (dr.time ?? DOOR_TIME)) {
      k.door.t = Math.min(dr.time ?? DOOR_TIME, k.door.t + dt);
      const u = k.door.t / (dr.time ?? DOOR_TIME);
      const e = u * u * (3 - 2 * u);
      if (dr.object && k.door.from) dr.object.position.set(k.door.from.x + dr.slide[0] * e, k.door.from.y + dr.slide[1] * e, k.door.from.z + dr.slide[2] * e);
    }
  }

  private press(k: LiveKeypad, index: number): void {
    const key = KEY_LABELS[index] ?? '?';
    const pos = plateWorld(k.spec, index);
    const bus = this.api?.bus;
    k.presses++;
    const r = pressKey(k.entry, key);
    if (r.kind === 'ignored') return;
    bus?.emit('noise:emit', { kind: 'interact', pos, radius: KEYPAD.pressNoise, surface: 'metal', source: `keypad:${k.spec.id}` });
    const f = k.flash[index];
    if (r.kind === 'digit' || r.kind === 'ok') {
      if (f) {
        f.t = FLASH.right;
        f.color = LIT.right;
      }
      bus?.emit('keypad:digit', { id: k.spec.id, key, typed: r.typed.length, pos });
      bus?.emit('sfx:play', { id: 'sfx_keypad_right', pos });
      if (r.kind === 'ok') this.openPad(k);
      return;
    }
    if (f) {
      f.t = FLASH.wrong;
      f.color = LIT.wrong;
    }
    k.readout.t = FLASH.wrong;
    k.readout.color = LIT.wrong;
    bus?.emit('keypad:wrong', { id: k.spec.id, key, wrongs: r.wrongs, alarm: r.alarm, pos });
    bus?.emit('sfx:play', { id: 'sfx_keypad_wrong', pos });
    bus?.emit('noise:emit', { kind: 'interact', pos, radius: KEYPAD.wrongNoise, surface: 'metal', source: `keypad:${k.spec.id}` });
    if (r.alarm) {
      k.alarm.t = k.spec.alarm?.seconds ?? ALARM_TIME;
      k.alarm.count++;
      const at: Vec3Tuple = [k.spec.pos[0], k.spec.pos[1], k.spec.pos[2]];
      bus?.emit('heist:alarm', { id: k.spec.id, pos: at });
      bus?.emit('sfx:play', { id: 'sfx_alarm_bell', pos: k.spec.alarm ? [k.spec.alarm.light.position.x, k.spec.alarm.light.position.y, k.spec.alarm.light.position.z] : at });
    }
  }

  private openPad(k: LiveKeypad): void {
    const pos: Vec3Tuple = [k.spec.pos[0], k.spec.pos[1], k.spec.pos[2]];
    this.api?.bus.emit('keypad:ok', { id: k.spec.id, pos });
    this.api?.bus.emit('sfx:play', { id: 'sfx_keypad_beep', pos });
    const dr = k.spec.door;
    if (dr && !k.door.open) {
      k.door.open = true;
      k.door.t = 0;
      this.api?.removeStatics(dr.tag);
      // The slid door's edge still in the frame stays solid (a tag of its own, taken out again by a reset).
      if (dr.openCollider) this.api?.addStatics([{ ...dr.openCollider, tag: `${dr.tag}_open` }]);
    }
  }

  // ---- Staging and debug ---------------------------------------------------------------------------

  /**
   * Staging (`BuiltRegion.cutsceneStage`, a mission's `stageRegion`): `{ heist: { code, id?, reset?, dark?, open? } }`. `reset`
   * puts every keypad, drawer, door and the entry choice back as built (a mission start or restart); `code` writes keypad `id`'s
   * code (the first pad by default); `dark` (P5-021) leaves it without one; `open` (P5-021) stands it open, its door slid.
   */
  stage(args: Record<string, unknown> | null): void {
    const h = args?.['heist'] as Record<string, unknown> | undefined;
    if (!h) return;
    if (h['reset'] === true) this.reset();
    if ('code' in h) this.setCode(typeof h['id'] === 'string' ? h['id'] : null, h['code']);
    // P5-021: `dark` leaves the pad without a code (presses do nothing) while the region still draws the code on Mori's page.
    if (h['dark'] === true) this.setCode(typeof h['id'] === 'string' ? h['id'] : null, null);
    // P5-021: a checkpoint past the code (M35 after the keypad) loads with the pad's door already open (no events, no sound).
    if (h['open'] === true) this.openNow(typeof h['id'] === 'string' ? h['id'] : null);
  }

  /** P5-021: keypad `id` (the first by default) stands open with its door slid, as after the right code; nothing is emitted. */
  openNow(id: string | null): boolean {
    const k = id ? this.pads.find((p) => p.spec.id === id) : this.pads[0];
    if (!k) return false;
    k.entry = { ...k.entry, open: true };
    const dr = k.spec.door;
    if (dr && !k.door.open) {
      k.door.open = true;
      k.door.t = dr.time ?? DOOR_TIME;
      if (dr.object && k.door.from) dr.object.position.set(k.door.from.x + dr.slide[0], k.door.from.y + dr.slide[1], k.door.from.z + dr.slide[2]);
      this.api?.removeStatics(dr.tag);
      if (dr.openCollider) this.api?.addStatics([{ ...dr.openCollider, tag: `${dr.tag}_open` }]);
    }
    return true;
  }

  setCode(id: string | null, code: unknown): boolean {
    const k = id ? this.pads.find((p) => p.spec.id === id) : this.pads[0];
    if (!k) return false;
    k.entry = newKeypadEntry(keypadCodeOk(code) ? code : null);
    return true;
  }

  reset(): void {
    for (const k of this.pads) {
      k.entry = newKeypadEntry(k.entry.code);
      k.presser.reset();
      k.flash.forEach((f) => (f.t = 0));
      k.readout.t = 0;
      k.alarm.t = 0;
      k.alarm.count = 0;
      k.presses = 0;
      const dr = k.spec.door;
      if (dr && k.door.open) {
        if (dr.object && k.door.from) dr.object.position.copy(k.door.from);
        if (dr.openCollider) this.api?.removeStatics(`${dr.tag}_open`);
        if (dr.collider) this.api?.addStatics([{ ...dr.collider, tag: dr.tag }]);
      }
      k.door.open = false;
      k.door.t = 0;
    }
    for (const d of this.drawers) {
      d.state = newDrawer();
      d.show = 0;
      d.spin = 0;
      d.openFor = 0;
      if (d.item && d.rest) {
        d.item.position.y = d.rest.y;
        d.item.rotation.set(0, d.rest.yaw, 0);
      }
      if (d.colliderOut) this.api?.removeStatics(`drawer_${d.spec.id}_out`);
      d.colliderOut = false;
      d.group.position.set(d.spec.pos[0], d.spec.pos[1], d.spec.pos[2]);
    }
    this.entry.reset();
  }

  /**
   * `region('heist')`: read only snapshot. Ops (staging): `{op: 'code', id?, code}`, `{op: 'reset'}`, `{op: 'open', drawer}` (a
   * drawer straight open, for stills), `{op: 'press', id?, key}` (a press as if stepped on: the unit level path, never in a run), `{op: 'threatCam', on}` (P5-083
   * negative control: off keeps the pad camera on the pad with a human near).
   */
  debug(args: unknown): unknown {
    const a = (args ?? {}) as Record<string, unknown>;
    if (a['op'] === 'code') return this.setCode(typeof a['id'] === 'string' ? a['id'] : null, a['code']);
    if (a['op'] === 'reset') {
      this.reset();
      return true;
    }
    if (a['op'] === 'open' && typeof a['drawer'] === 'string') {
      const d = this.drawers.find((x) => x.spec.id === a['drawer']);
      if (!d) return false;
      d.state = { t: DRAWER.open, pulling: false, open: true };
      d.group.position.set(d.spec.pos[0] + Math.sin(d.spec.yaw) * DRAWER.travel, d.spec.pos[1], d.spec.pos[2] + Math.cos(d.spec.yaw) * DRAWER.travel);
      this.opened(d);
      return true;
    }
    // P5-083 negative control (koban_alarm_cam_neg): `{op: 'threatCam', on: false}` keeps the pad camera on the pad.
    if (a['op'] === 'threatCam') {
      this.threatCam = a['on'] !== false;
      if (!this.threatCam) this.threat = null;
      return this.threatCam;
    }
    if (a['op'] === 'press' && typeof a['key'] === 'string') {
      const k = typeof a['id'] === 'string' ? this.pads.find((p) => p.spec.id === a['id']) : this.pads[0];
      const i = KEY_LABELS.indexOf(a['key'] as (typeof KEY_LABELS)[number]);
      if (!k || i < 0) return false;
      this.press(k, i);
      return true;
    }
    return this.snapshot();
  }

  snapshot(): unknown {
    const r3 = (v: number): number => Math.round(v * 1000) / 1000;
    const v3 = (p: Vec3Tuple): Vec3Tuple => [r3(p[0]), r3(p[1]), r3(p[2])];
    const feet = this.feet;
    return {
      t: r3(this.stepT),
      keypads: this.pads.map((k) => ({
        id: k.spec.id,
        pos: v3(k.spec.pos),
        yaw: r3(k.spec.yaw),
        code: k.entry.code,
        typed: k.entry.typed.length,
        wrongs: k.entry.wrongs,
        open: k.entry.open,
        presses: k.presses,
        alarms: k.alarm.count,
        alarm: r3(k.alarm.t),
        holding: k.presser.holding >= 0 ? KEY_LABELS[k.presser.holding] : null,
        down: k.presser.down >= 0 ? KEY_LABELS[k.presser.down] : null,
        dwell: r3(k.presser.stillFor),
        on: feet ? (() => {
          const l = toPadLocal(k.spec, feet);
          return Math.abs(l[0]) < (KEYPAD.cols * (KEYPAD.plate + KEYPAD.gap)) / 2 && Math.abs(l[2]) < (KEYPAD.rows * (KEYPAD.plate + KEYPAD.gap)) / 2;
        })() : false,
        door: k.spec.door ? { open: k.door.open, t: r3(k.door.t) } : null,
        plates: KEY_LABELS.map((key, i) => ({ key, pos: v3(plateWorld(k.spec, i)), sink: r3(k.sinks[i] ?? 0) })),
        // The pad's four outer corners on its top (framing checks).
        corners: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => v3(fromPadLocal(k.spec, ((sx ?? 1) * KEYPAD.cols * (KEYPAD.plate + KEYPAD.gap)) / 2, KEYPAD.top, ((sz ?? 1) * KEYPAD.rows * (KEYPAD.plate + KEYPAD.gap)) / 2))),
      })),
      drawers: this.drawers.map((d) => ({
        id: d.spec.id,
        pos: v3(d.spec.pos),
        yaw: r3(d.spec.yaw),
        handle: v3(this.drawerPoint(d.spec, 0, Math.min(0.12, d.spec.h * 0.62), 0.06)),
        pulling: d.state.pulling,
        open: d.state.open,
        t: r3(d.state.t),
        slide: r3(drawerSlide(d.state)),
        item: d.spec.item?.id ?? null,
        itemPos: d.item ? (d.item.updateWorldMatrix(true, false), v3(d.item.getWorldPosition(new THREE.Vector3()).toArray() as Vec3Tuple)) : null,
      })),
      /** P5-083: the human the pad camera frames, if any. */
      camThreat: this.threat,
      entry: { chosen: this.entry.chosen, zones: this.entry.zones.map((z) => ({ id: z.id, min: v3(z.min), max: v3(z.max) })) },
    };
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    for (const t of this.textures) t.dispose();
    this.kit.dispose();
  }
}
