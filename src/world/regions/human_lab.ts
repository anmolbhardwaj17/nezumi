import * as THREE from 'three';
import {
  ALL_HUMAN_IDS, HUMAN_STATES, HumanActor, type HumanActorEvent, type HumanMotion, type HumanState, type HumanVariantId, STOMP, STOMP_RADIUS, STOMP_SHAPE, isHumanVariantId,
} from '../../actors/human';
import { BicycleRig } from '../../actors/human/bikeRig';
import { makeBaitBox, disposeBaitBox } from '../../actors/ai/baitBox';
import { RatAnimator, RatModel } from '../../actors/rat';
import { EventBus, type GameEvents } from '../../core/events';
import { SurfaceKit, tileOf, tiledBox } from '../prefabs/geom';
import { PropKit } from '../prefabs/propKit';
import { seatedProblems, seatedProfile } from '../../actors/human/seatedCheck';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';

/**
 * human_lab: a staging floor for the human actor kit (not a game region). `debug.region(cmd, args)`:
 *  - humanLineup {view, pose, steps, hold}: all six variants in a row (rat view: camera 0.1 m high, 2.6 m away).
 *  - humanPose {variant, pose, view, t, phase, amount, speed, rat, hold}: one human in any state and view. P3-011: `pose: 'sit'`
 *    with `desk: true` seats him at a 0.72 m desk on an office chair (the bagman's desk: a cigarette box, bundles of notes);
 *    `count` (0 eyes on the cash .. 1 a glance up) plays the counting pose (`solveCount`).
 *  - humanBike {view, parked}: the officer riding the white bicycle, plus a parked one.
 *  - humanIdle {variant, act, t, view, look, yaw} (P2B-031): one human t seconds into an idle act (`wipe` puts a 0.92 m counter
 *    0.3 m in front of him); `{bike: true, act: 'cap', t}` the officer adjusting his cap while riding.
 *  - humanView {view} or {pos, look, fov} (P4-044: a free camera in the subject's frame, the `custom` view).
 *  - humanInfo: budget numbers, bounds, sockets and the foot plant log, measured from the scene graph.
 */

export type HumanLabView =
  | 'rat' | 'high'
  | 'rat_front' | 'rat_side' | 'rat_34' | 'rat_back' | 'high_front' | 'high_side' | 'high_34' | 'feet' | 'feet_row' | 'stomp' | 'cutscene' | 'bike' | 'bike_rat' | 'bike_side'
  | 'sheet' | 'sheet_r' | 'bust' | 'face' | 'cutscene_up' | 'front' | 'shoulders' | 'shoulders_34'
  | 'wipe_34' | 'wipe_side' | 'sweep_34' | 'sweep_side'
  | 'side' | 'desk_34' | 'desk_side' | 'desk_rat'
  | 'custom';

interface ViewDef {
  /** World fixed (lineup) or in the subject's frame (z along its heading). */
  frame: 'world' | 'subject';
  pos: [number, number, number];
  look: [number, number, number];
  fov: number;
}

const VIEWS: Record<HumanLabView, ViewDef> = {
  rat: { frame: 'world', pos: [0, 0.1, 2.5], look: [0, 0.62, 0], fov: 52 },
  high: { frame: 'world', pos: [0, 1.5, 4.6], look: [0, 0.85, 0], fov: 46 },
  rat_front: { frame: 'subject', pos: [0, 0.1, 1.9], look: [0, 0.5, 0], fov: 55 },
  rat_side: { frame: 'subject', pos: [1.9, 0.1, 0], look: [0, 0.5, 0], fov: 55 },
  rat_34: { frame: 'subject', pos: [1.35, 0.1, 1.35], look: [0, 0.5, 0], fov: 55 },
  rat_back: { frame: 'subject', pos: [0, 0.1, -1.9], look: [0, 0.5, 0], fov: 55 },
  high_front: { frame: 'subject', pos: [0, 1.4, 3.6], look: [0, 0.9, 0], fov: 42 },
  high_side: { frame: 'subject', pos: [3.6, 1.4, 0], look: [0, 0.9, 0], fov: 42 },
  high_34: { frame: 'subject', pos: [2.6, 1.4, 2.6], look: [0, 0.9, 0], fov: 42 },
  feet: { frame: 'subject', pos: [0.75, 0.1, 1.0], look: [0, 0.12, 0], fov: 40 },
  stomp: { frame: 'subject', pos: [0.3, 0.13, 1.6], look: [-0.06, 0.42, 0.45], fov: 60 },
  feet_row: { frame: 'world', pos: [0, 0.1, 2.1], look: [0, 0.2, 0], fov: 58 },
  cutscene: { frame: 'subject', pos: [0.2, 0.15, 1.9], look: [0, 1.25, 0], fov: 66 },
  // P2-037 character views (heights are for a 1.7 m body and follow the variant's height): a full body three quarter shot like
  // the portrait sheets, the same with the human on the right third (the portrait goes on the left), a bust and a face.
  sheet: { frame: 'subject', pos: [1.25, 1.0, 2.35], look: [0, 0.86, 0], fov: 38 },
  sheet_r: { frame: 'subject', pos: [1.25, 1.0, 2.35], look: [0, 0.86, 0], fov: 38 },
  bust: { frame: 'subject', pos: [0.75, 1.5, 1.15], look: [0, 1.4, 0], fov: 34 },
  face: { frame: 'subject', pos: [0.32, 1.6, 0.7], look: [0, 1.57, 0], fov: 28 },
  cutscene_up: { frame: 'subject', pos: [0.5, 0.5, 1.7], look: [0, 1.35, 0], fov: 55 },
  // P2-041: a straight front view of the whole body and close-ups of the shoulders (front and three quarter).
  front: { frame: 'subject', pos: [0, 1.0, 2.9], look: [0, 0.86, 0], fov: 38 },
  shoulders: { frame: 'subject', pos: [0, 1.5, 1.0], look: [0, 1.38, 0], fov: 36 },
  shoulders_34: { frame: 'subject', pos: [0.7, 1.55, 0.85], look: [0, 1.38, 0], fov: 36 },
  // P2B-031 idle acts: the counter and the towel from his left front and side, the broom from his left front and side.
  wipe_34: { frame: 'subject', pos: [1.25, 1.6, 1.75], look: [-0.02, 1.08, 0.2], fov: 40 },
  wipe_side: { frame: 'subject', pos: [2.0, 1.3, 0.3], look: [0.0, 1.1, 0.2], fov: 40 },
  sweep_34: { frame: 'subject', pos: [1.9, 1.25, 2.4], look: [0.15, 0.75, 0.35], fov: 46 },
  sweep_side: { frame: 'subject', pos: [2.7, 1.05, 0.5], look: [0.15, 0.75, 0.35], fov: 46 },
  // P3-011: a straight side view of the whole body (like `front`), the seated bagman at his desk from his left front and his
  // left side, and a rat's eye view from the desk top by the cigarette box (looking up at his face).
  side: { frame: 'subject', pos: [2.9, 1.0, 0], look: [0, 0.86, 0], fov: 38 },
  desk_34: { frame: 'subject', pos: [1.35, 1.45, 2.0], look: [0, 0.92, 0.3], fov: 40 },
  desk_side: { frame: 'subject', pos: [2.3, 1.05, 0.35], look: [0, 0.9, 0.3], fov: 40 },
  desk_rat: { frame: 'subject', pos: [0.3, 0.8, 0.82], look: [0, 1.2, 0.05], fov: 58 },
  bike: { frame: 'world', pos: [3.6, 0.9, 3.7], look: [-0.7, 0.55, 0.45], fov: 52 },
  bike_rat: { frame: 'world', pos: [2.0, 0.12, 1.6], look: [0, 0.5, 0], fov: 58 },
  bike_side: { frame: 'world', pos: [4.2, 0.7, 0], look: [0, 0.6, 0], fov: 40 },
  // P4-044: any camera in the subject's frame, set by `humanView {pos, look, fov}` (the seated sheets: back, side, rat height).
  custom: { frame: 'subject', pos: [0, 1.0, -2.9], look: [0, 0.86, 0], fov: 38 },
};

const SCALED_VIEWS = new Set<HumanLabView>(['sheet', 'sheet_r', 'bust', 'face', 'cutscene_up', 'front', 'shoulders', 'shoulders_34', 'side']);
const isView = (s: string): s is HumanLabView => s in VIEWS;

interface Slot {
  actor: HumanActor;
  x: number;
  z: number;
  yaw: number;
  motion: HumanMotion;
}

interface LogEntry {
  t: number;
  variant: string;
  type: string;
  foot?: string;
  sfx?: string;
  radius?: number;
}

const LINEUP_ORDER: readonly HumanVariantId[] = ['night_cook', 'officer', 'mori', 'sweeper', 'shopkeeper', 'jogger'];
/** Spacing and the turn of each person toward the middle, so shoes show from the front and the side. */
const LINEUP_SPACING = 0.66;

async function build(ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'human_lab';
  const kit = new SurfaceKit();
  const propKit = new PropKit();
  const geos: THREE.BufferGeometry[] = [];
  const shadowsOn = ctx.quality.shadowMapSize > 0;

  const floorGeo = tiledBox(14, 0.2, 14, tileOf('tex_concrete_wet'));
  geos.push(floorGeo);
  const floor = new THREE.Mesh(floorGeo, kit.surface({ texture: 'tex_concrete_wet', tint: 0xb8bcc2, wet: false }));
  floor.position.y = -0.1;
  floor.receiveShadow = true;
  root.add(floor);

  // Counter (0.92 m) for the seated pose, shown only then.
  const counterGeo = new THREE.BoxGeometry(1.6, 0.05, 0.5);
  geos.push(counterGeo);
  const counter = new THREE.Mesh(counterGeo, kit.surface({ color: 0x5a4632, roughness: 0.7, wet: false }));
  counter.position.set(0, 0.895, 0.78);
  counter.castShadow = true;
  counter.receiveShadow = true;
  counter.visible = false;
  root.add(counter);
  const counterFront = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.87, 0.04), kit.surface({ color: 0x3e3126, roughness: 0.8, wet: false }));
  geos.push(counterFront.geometry);
  counterFront.position.set(0, 0.435, 1.01);
  counterFront.visible = false;
  root.add(counterFront);

  // P3-011: the bagman's desk (top 0.72 m, the knee space open toward him) with an office chair (seat 0.5 m), a cigarette
  // box and bundles of notes on it; shown only for `humanPose {pose: 'sit', desk: true}`. He sits at the origin facing +z.
  const DESK = { top: 0.72, near: 0.2, far: 0.9, half: 0.65, seat: 0.5 } as const;
  const desk = new THREE.Group();
  desk.name = 'lab-desk';
  desk.visible = false;
  root.add(desk);
  {
    const wood = kit.surface({ color: 0x5e4230, roughness: 0.6, wet: false });
    const panel = kit.surface({ color: 0x40444c, roughness: 0.7, wet: false });
    const black = kit.surface({ color: 0x1c1c20, roughness: 0.55, wet: false });
    const steel = kit.surface({ color: 0x8a8c92, roughness: 0.35, metalness: 0.5, wet: false });
    const notes = kit.surface({ color: 0xb8b49a, roughness: 0.85, wet: false });
    const band = kit.surface({ color: 0x8a3a2a, roughness: 0.7, wet: false });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0, rx = 0): THREE.Mesh => {
      geos.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, 0);
      m.castShadow = true;
      m.receiveShadow = true;
      desk.add(m);
      return m;
    };
    const depth = DESK.far - DESK.near;
    const zc = (DESK.near + DESK.far) / 2;
    add(new THREE.BoxGeometry(DESK.half * 2, 0.035, depth), wood, 0, DESK.top - 0.0175, zc);
    // Pedestals at both ends and a modesty panel on the far side: the knee space stays open toward him.
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.04, DESK.top - 0.035, depth - 0.04), panel, sx * (DESK.half - 0.03), (DESK.top - 0.035) / 2, zc);
    add(new THREE.BoxGeometry(DESK.half * 2 - 0.1, 0.4, 0.025), panel, 0, DESK.top - 0.235, DESK.far - 0.03);
    // On the desk: the cigarette box (M11's drop) to his left, bundles of notes to his right, a coin tray.
    const box = propKit.object('cigarette_box');
    box.position.set(0.3, DESK.top, 0.5);
    box.rotation.y = -0.35;
    desk.add(box);
    for (let i = 0; i < 4; i++) {
      add(new THREE.BoxGeometry(0.16, 0.014, 0.075), notes, -0.3 + (i % 2) * 0.012, DESK.top + 0.007 + Math.floor(i / 2) * 0.015, 0.52 - (i % 2) * 0.09, (i % 3) * 0.08);
      add(new THREE.BoxGeometry(0.018, 0.0155, 0.077), band, -0.3 + (i % 2) * 0.012, DESK.top + 0.007 + Math.floor(i / 2) * 0.015, 0.52 - (i % 2) * 0.09, (i % 3) * 0.08);
    }
    add(new THREE.BoxGeometry(0.12, 0.012, 0.09), black, -0.12, DESK.top + 0.006, 0.72, 0.15);
    // The office chair under him: seat, column, five legged base, a backrest behind his back.
    add(new THREE.CylinderGeometry(0.23, 0.22, 0.07, 24), black, 0, DESK.seat - 0.035, -0.02);
    add(new THREE.CylinderGeometry(0.025, 0.025, DESK.seat - 0.1, 10), steel, 0, (DESK.seat - 0.07) / 2 + 0.04, -0.02);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      add(new THREE.BoxGeometry(0.03, 0.025, 0.28), black, Math.sin(a) * 0.14, 0.05, -0.02 + Math.cos(a) * 0.14, a);
    }
    add(new THREE.BoxGeometry(0.44, 0.48, 0.07), black, 0, DESK.seat + 0.36, -0.32, 0, -0.12);
  }

  // P4-015: a sento changing room bench (seat 0.42 m), shown for the dozing pose (`humanPose {pose: 'doze'}`); he sits at the origin
  // facing +z, the bench runs across behind his knees.
  const BENCH = { seat: 0.42, half: 0.75, depth: 0.36, back: -0.12 } as const;
  const bench = new THREE.Group();
  bench.name = 'lab-bench';
  bench.visible = false;
  root.add(bench);
  {
    const wood = kit.surface({ color: 0x8a6440, roughness: 0.7, wet: false });
    const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number): void => {
      geos.push(geo);
      const m = new THREE.Mesh(geo, wood);
      m.position.set(x, y, z);
      m.castShadow = true;
      m.receiveShadow = true;
      bench.add(m);
    };
    for (let i = 0; i < 3; i++) add(new THREE.BoxGeometry(BENCH.half * 2, 0.03, 0.11), 0, BENCH.seat - 0.015, BENCH.back + 0.02 + i * 0.12);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.06, BENCH.seat - 0.03, BENCH.depth - 0.04), sx * (BENCH.half - 0.08), (BENCH.seat - 0.03) / 2, BENCH.back + 0.14);
  }

  const key = new THREE.SpotLight(0xffe2bd, 20, 14, 0.95, 0.9, 1.6);
  key.castShadow = shadowsOn;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.01;
  key.shadow.camera.near = 0.4;
  key.shadow.camera.far = 14;
  const rimCyan = new THREE.PointLight(0x2ee6d6, 1, 9, 1.6);
  const rimMagenta = new THREE.PointLight(0xff3d8b, 1, 9, 1.6);
  const fill = new THREE.PointLight(0xd2e0ff, 1, 9, 1.5);
  const hemi = new THREE.HemisphereLight(0x6a78a8, 0x6e5e50, 0.7);
  root.add(key, key.target, rimCyan, rimMagenta, fill, hemi);

  type Mode = 'lineup' | 'pose' | 'bike';
  let mode: Mode = 'lineup';
  let view: HumanLabView = 'rat';
  let held = false;
  let simTime = 0;
  let slots: Slot[] = [];
  const log: LogEntry[] = [];
  let plants = 0;
  let stomps = 0;
  let windups = 0;
  // Foot plants and stomps also go out on a bus, the way the game wires them (sfx and noise).
  const bus = new EventBus<GameEvents>();
  const busLog = { sfx: 0, noise: 0, lastSfx: '', lastNoise: '' };
  bus.on('sfx:play', (e) => {
    busLog.sfx++;
    busLog.lastSfx = e.id;
  });
  bus.on('noise:emit', (e) => {
    busLog.noise++;
    busLog.lastNoise = `${e.kind}:${e.source ?? ''}:${e.radius}`;
  });

  let rat: { model: RatModel; anim: RatAnimator } | null = null;
  let ratYaw = 0;
  let bike: { rig: BicycleRig; rider: HumanActor; parked: THREE.Group | null; speed: number } | null = null;
  let stool: THREE.Group | null = null;
  // P3-012: a bait box on the floor where the kneeling exterminator lays it (`humanPose {pose: 'kneel', bait: true}`).
  let bait: THREE.Mesh | null = null;

  // Subject placement while circling (walk and run poses).
  let radius = 0;
  let angle = 0;
  let circleSpeed = 0;

  const record = (variant: string, e: HumanActorEvent): void => {
    if (e.type === 'plant') plants++;
    else if (e.type === 'stomp_contact') stomps++;
    else windups++;
    log.push({ t: +simTime.toFixed(3), variant, type: e.type, foot: 'foot' in e ? e.foot : undefined, sfx: 'sfx' in e ? e.sfx : undefined, radius: 'radius' in e ? e.radius : undefined });
    if (log.length > 400) log.shift();
  };

  const clearActors = (): void => {
    for (const s of slots) s.actor.dispose();
    slots = [];
    if (rat) {
      rat.model.dispose();
      rat = null;
    }
    counter.visible = false;
    counterFront.visible = false;
    desk.visible = false;
    bench.visible = false;
    counter.position.set(0, 0.895, 0.78);
    counterFront.position.set(0, 0.435, 1.01);
    if (stool) {
      stool.removeFromParent();
      stool = null;
    }
    if (bait) {
      disposeBaitBox(bait);
      bait = null;
    }
    if (bike) {
      bike.rider.dispose();
      bike.rig.dispose();
      bike.parked?.removeFromParent();
      bike = null;
    }
  };

  // P2-042: `procedural: true` ignores a rigged GLB model; `item: true` puts a test baton in the right hand socket of everyone.
  let labProcedural = false;
  let labItem = false;
  const batonGeo = new THREE.BoxGeometry(0.034, 0.034, 0.3);
  const batonCap = new THREE.BoxGeometry(0.04, 0.04, 0.05);
  const batonMat = new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.5 });
  const capMat = new THREE.MeshStandardMaterial({ color: 0xd8312b, roughness: 0.5, emissive: 0x5a0c08 });
  const makeBaton = (): THREE.Group => {
    const g = new THREE.Group();
    g.name = 'lab-baton';
    const body = new THREE.Mesh(batonGeo, batonMat);
    body.position.z = 0.1;
    const cap = new THREE.Mesh(batonCap, capMat);
    cap.position.z = 0.26;
    body.castShadow = cap.castShadow = true;
    g.add(body, cap);
    return g;
  };

  const spawn = (id: HumanVariantId, x: number, z: number, yaw: number, motion: HumanMotion, offset: number, bareHands = false, carry?: 'basket'): Slot => {
    const actor = new HumanActor(id, bus, offset, { procedural: labProcedural, ...(bareHands ? { bareHands: true } : {}), ...(carry ? { carry } : {}) });
    actor.onEvent = (e) => record(id, e);
    root.add(actor.object);
    if (labItem) actor.model.sockets.handR.add(makeBaton());
    const slot: Slot = { actor, x, z, yaw, motion };
    slots.push(slot);
    return slot;
  };

  const place = (s: Slot): void => {
    s.actor.object.position.set(s.x, 0, s.z);
    s.actor.object.rotation.y = s.yaw;
  };

  const stepOnce = (dt: number): void => {
    simTime += dt;
    if (mode === 'pose' && radius > 0 && circleSpeed > 0) {
      const s = slots[0];
      if (s) {
        angle += (circleSpeed / radius) * dt;
        s.x = Math.sin(angle) * radius;
        s.z = Math.cos(angle) * radius - radius;
        s.yaw = angle + Math.PI / 2;
      }
    }
    for (const s of slots) {
      place(s);
      s.actor.object.updateMatrixWorld(true);
      s.actor.update(dt, s.motion);
    }
    if (rat) {
      rat.model.object.rotation.y = ratYaw;
      rat.anim.update(dt, { speed: 0 });
    }
    if (bike) {
      bike.rider.update(dt, { state: 'ride', speed: bike.speed });
      bike.rig.update(dt, bike.speed, bike.rider.anim.cycle);
    }
  };

  const settle = (steps: number): void => {
    for (let i = 0; i < steps; i++) stepOnce(1 / 60);
  };

  const parseState = (s: unknown, fallback: HumanState): HumanState => ((HUMAN_STATES as readonly string[]).includes(String(s)) ? (s as HumanState) : fallback);

  const defaultSpeed = (state: HumanState): number => (state === 'walk' ? 1.1 : state === 'run' ? 2.3 : 0);

  // ---------------------------------------------------------------------------------------------------------------
  // Commands

  interface LineupOpts {
    view?: string;
    pose?: string;
    steps?: number;
    hold?: boolean;
    variants?: string[];
    /** Mori's flashlight beam (off by default in a lineup so it does not wash over the others). */
    beam?: boolean;
    procedural?: boolean;
    item?: boolean;
    /** P3-012: the gap between them (default `LINEUP_SPACING`; the bulky exterminator needs more). */
    spacing?: number;
  }

  const setLineup = (o: LineupOpts): unknown => {
    labProcedural = o.procedural === true;
    labItem = o.item === true;
    clearActors();
    mode = 'lineup';
    radius = 0;
    view = o.view && isView(o.view) ? o.view : 'rat';
    const state = parseState(o.pose, 'idle');
    const ids = (o.variants?.filter(isHumanVariantId) as HumanVariantId[] | undefined) ?? [...LINEUP_ORDER];
    ids.forEach((id, i) => {
      const x = (i - (ids.length - 1) / 2) * (o.spacing ?? LINEUP_SPACING);
      // Turn toward the camera by a different amount for each, so shoes show from the front and from the side.
      const yaw = [0.55, -0.4, 0.15, -0.6, 0.5, -0.25][i % 6]!;
      const z = [0, 0.12, -0.05, 0.1, 0.0, 0.08][i % 6]!;
      spawn(id, x, z, yaw, { state, speed: defaultSpeed(state) }, i * 1.7);
    });
    for (const sl of slots) sl.actor.model.setBeam(o.beam === true);
    held = false;
    settle(o.steps ?? 90);
    held = o.hold !== false;
    return { view, pose: state, variants: ids };
  };

  interface PoseOpts {
    variant?: string;
    pose?: string;
    view?: string;
    /** Stomp: seconds since the wind-up started. */
    t?: number;
    /** Walk and run: gait cycle to pin (0..1). */
    phase?: number;
    amount?: number;
    speed?: number;
    radius?: number;
    steps?: number;
    hold?: boolean;
    rat?: boolean;
    yaw?: number;
    /** P2-042: ignore a rigged GLB model, and a test baton in the right hand socket. */
    procedural?: boolean;
    item?: boolean;
    /** P3-011: seated at the bagman's desk (`sit` only), and counting money (0 eyes on the cash .. 1 looking up). */
    desk?: boolean;
    count?: number;
    /** P3-012: kneel only: a bait box on the floor under his left hand (the spot he lays it on). */
    bait?: boolean;
    /** P4-014: the dogcatcher with the basket in his left hand; P4-015: nothing in his hands (a dozing bather). */
    carry?: 'basket';
    bareHands?: boolean;
    /** P4-015: doze only: 0..1 the woken sleeper's look round. */
    look?: number;
  }

  const setPose = (o: PoseOpts): unknown => {
    labProcedural = o.procedural === true;
    labItem = o.item === true;
    clearActors();
    mode = 'pose';
    const id: HumanVariantId = o.variant && isHumanVariantId(o.variant) ? o.variant : 'officer';
    const state = parseState(o.pose, 'idle');
    view = o.view && isView(o.view) ? o.view : state === 'stomp' ? 'stomp' : 'rat_34';
    const moving = state === 'walk' || state === 'run';
    circleSpeed = o.speed ?? defaultSpeed(state);
    radius = o.radius ?? (moving ? 1.6 : 0);
    angle = 0;
    const motion: HumanMotion = { state, speed: circleSpeed, amount: o.amount };
    if (state === 'sit' && o.desk) {
      desk.visible = true;
      motion.seat = DESK.seat;
      motion.counter = DESK.top;
      motion.footZ = 0.38;
      motion.handZ = 0.42;
      if (typeof o.count === 'number') motion.count = Math.min(1, Math.max(0, o.count));
    } else if (state === 'sit') {
      // A round stool under the hips and the counter in front of the knees.
      stool = propKit.object('stool_round');
      root.add(stool);
      counter.visible = true;
      counterFront.visible = true;
      motion.seat = 0.47;
      motion.counter = 0.92;
    }
    // P3-012: the kneel lays the box under the left hand (the default floor target, a little to his left).
    if (state === 'kneel') motion.target = { z: 0.44, y: 0.08 };
    // P4-015: dozing on the changing room bench (or sitting up on it and looking round, `amount` 0 and `look`).
    if (state === 'doze') {
      bench.visible = true;
      motion.seat = BENCH.seat;
      motion.footZ = 0.4;
      motion.amount = o.amount ?? 1;
      if (typeof o.look === 'number') motion.look = o.look;
    }
    const s = spawn(id, 0, 0, o.yaw ?? 0, motion, 0.3, o.bareHands === true || state === 'doze', o.carry);
    if (state === 'kneel' && o.bait) {
      bait = makeBaitBox();
      bait.position.set(0.24, 0, 0.37);
      bait.rotation.y = 0.12;
      root.add(bait);
    }
    if (o.rat ?? (state === 'stomp' || state === 'reach' || state === 'peer')) {
      const model = new RatModel('haru');
      const anim = new RatAnimator(model, 0.2);
      root.add(model.object);
      const ahead = state === 'stomp' ? STOMP_SHAPE.landZ : state === 'reach' ? 0.5 : 0.6;
      // The rat stands where the foot comes down or the hand reaches, facing the human (P3-012: beside the bait box he lays).
      model.object.position.set(state === 'stomp' ? -0.09 : state === 'kneel' ? -0.12 : 0, 0, state === 'kneel' ? 0.68 : ahead);
      ratYaw = Math.PI;
      rat = { model, anim };
      model.object.rotation.y = ratYaw;
    }
    held = false;
    if (state === 'stomp') {
      // t seconds into the stomp: enter the state, then run until t.
      settle(Math.max(1, Math.round((o.t ?? 0.5) * 60)));
    } else {
      settle(o.steps ?? 90);
      if (typeof o.phase === 'number' && moving) {
        s.actor.anim.cycle = o.phase;
        const gx = s.x;
        const gz = s.z;
        s.actor.update(0, { ...motion });
        s.x = gx;
        s.z = gz;
      }
    }
    held = o.hold !== false;
    return { variant: id, pose: state, view, ...(motion.count !== undefined ? { count: motion.count } : {}) };
  };

  const setBike = (o: { view?: string; parked?: boolean; speed?: number; steps?: number; hold?: boolean }): unknown => {
    clearActors();
    mode = 'bike';
    radius = 0;
    view = o.view && isView(o.view) ? o.view : 'bike';
    const rig = new BicycleRig(propKit);
    root.add(rig.object);
    const rider = new HumanActor('officer', bus, 0.4);
    rider.onEvent = (e) => record('officer', e);
    rig.object.add(rider.object);
    rig.object.rotation.y = 0.0;
    let parked: THREE.Group | null = null;
    if (o.parked !== false) {
      parked = propKit.object('bicycle');
      parked.position.set(-1.7, 0, 0.9);
      parked.rotation.y = 0.15;
      root.add(parked);
    }
    bike = { rig, rider, parked, speed: o.speed ?? 3 };
    held = false;
    settle(o.steps ?? 90);
    held = o.hold !== false;
    return { view, parked: !!parked };
  };

  // P2B-031: an idle act staged at a time. The human stands (or looks around) with idles allowed; a wipe gets a counter whose
  // front edge is 0.3 m in front of him (top 0.92 m) and the wipe point 0.355 m out, a little to his left.
  interface IdleOpts {
    variant?: string;
    act?: string;
    t?: number;
    view?: string;
    look?: boolean;
    yaw?: number;
    bike?: boolean;
    bareHands?: boolean;
    steps?: number;
    hold?: boolean;
  }
  const IDLE_COUNTER = { x: 0.06, y: 0.92, z: 0.335 };
  const setIdle = (o: IdleOpts): unknown => {
    const act = (['wipe', 'scratch', 'sweep', 'cap'] as const).find((a) => a === o.act) ?? 'cap';
    const t = Math.max(0, o.t ?? 1);
    if (o.bike) {
      setBike({ view: o.view ?? 'bike_side', parked: false, steps: o.steps ?? 60, hold: false });
      const b = bike;
      if (!b) return null;
      b.rider.anim.forceIdle(act);
      held = false;
      const n = Math.round(t * 60);
      for (let i = 0; i < n; i++) {
        simTime += 1 / 60;
        b.rider.update(1 / 60, { state: 'ride', speed: b.speed, idle: { ok: true } });
        b.rig.update(1 / 60, b.speed, b.rider.anim.cycle);
      }
      held = o.hold !== false;
      return { bike: true, act, t, idle: b.rider.anim.idleAct };
    }
    labProcedural = false;
    labItem = false;
    clearActors();
    mode = 'pose';
    radius = 0;
    circleSpeed = 0;
    const defaults: Record<string, HumanVariantId> = { wipe: 'night_cook', scratch: 'night_cook', sweep: 'shopkeeper', cap: 'officer' };
    const id: HumanVariantId = o.variant && isHumanVariantId(o.variant) ? o.variant : (defaults[act] as HumanVariantId);
    view = o.view && isView(o.view) ? o.view : 'rat_34';
    const state: HumanState = o.look === false ? 'idle' : 'look';
    const counterPt = act === 'wipe' ? IDLE_COUNTER : null;
    if (counterPt) {
      counter.visible = true;
      counterFront.visible = true;
      // Front edge 0.3 m ahead of him, top at 0.92 m; it ends 0.3 m to his left.
      counter.position.set(-0.5, counterPt.y - 0.025, 0.3 + 0.25);
      counterFront.position.set(-0.5, 0.435, 0.32);
    }
    // P2B-118: the wipe is staged with the cook's mop in his right hand (it stands at his side now); `bareHands: true` stages
    // the M10 cook without it.
    const s = spawn(id, 0, 0, o.yaw ?? 0, { state, idle: { ok: false } }, 0.3, o.bareHands === true);
    held = false;
    settle(o.steps ?? 60);
    s.motion = { state, idle: { ok: true, counter: counterPt } };
    s.actor.anim.forceIdle(act);
    settle(Math.round(t * 60));
    held = o.hold !== false;
    return { variant: id, act, t, view, idle: s.actor.anim.idleAct };
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Info, measured from the scene graph so it checks what is really drawn.

  interface Measured {
    meshes: number;
    drawCalls: number;
    triangles: number;
  }
  const measure = (obj: THREE.Object3D): Measured => {
    const m: Measured = { meshes: 0, drawCalls: 0, triangles: 0 };
    obj.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const geo = mesh.geometry;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const total = geo.index ? geo.index.count : geo.getAttribute('position').count;
      if (Array.isArray(mesh.material)) {
        for (const g of geo.groups) {
          m.drawCalls++;
          m.triangles += g.count / 3;
        }
      } else {
        m.drawCalls += 1;
        m.triangles += total / 3;
      }
      void mats;
      m.meshes++;
    });
    return m;
  };

  const info = (): unknown => {
    const humans = slots.map((s) => {
      const model = s.actor.model;
      return {
        variant: model.variant.id,
        state: s.actor.anim.state,
        cycle: +s.actor.anim.cycle.toFixed(3),
        stats: model.stats,
        source: model.source,
        item: (() => {
          const b = model.sockets.handR.getObjectByName('lab-baton');
          if (!b) return null;
          const w = b.getWorldPosition(new THREE.Vector3());
          const sw = model.socketWorld('handR');
          return { x: +w.x.toFixed(3), y: +w.y.toFixed(3), z: +w.z.toFixed(3), fromSocket: +w.distanceTo(sw).toFixed(4) };
        })(),
        measured: measure(model.object),
        fx: model.variant.fx,
        // P3-012: the worn lamp's drawn cone (the exterminator's chest torch, the maintenance worker's headlamp).
        lamp: model.lamp && model.lampLocal ? { bone: model.lampLocal.bone, on: model.lamp.on, calls: model.lamp.drawCalls, triangles: model.lamp.triangles } : null,
        sockets: Object.keys(model.sockets),
        held: [model.variant.holdL?.item, model.variant.holdR?.item].filter(Boolean),
        // P4-044: a seated or dozing human's back, hips and feet measured from the skinned body (`seatedCheck.ts`).
        seated: (s.motion.state === 'sit' || s.motion.state === 'doze') && s.motion.seat !== undefined
          ? (() => {
            const p = seatedProfile(model);
            const r = (x: number): number => +x.toFixed(4);
            return { seat: s.motion.seat, napeDrop: r(p.napeDrop), headClear: r(p.headClear), seatY: r(p.seatY), footY: r(p.footY), problems: seatedProblems(p, s.motion.seat) };
          })()
          : null,
      };
    });
    const riding = bike
      ? { drawCalls: measure(bike.rider.object).drawCalls, triangles: measure(bike.rider.object).triangles, bike: measure(bike.rig.object), state: bike.rider.anim.state, cycle: +bike.rider.anim.cycle.toFixed(3) }
      : null;
    return {
      mode,
      view,
      humans,
      riding,
      counts: { plants, stompContacts: stomps, windups },
      bus: { ...busLog },
      stomp: { windup: STOMP.windup, contact: STOMP.contact, radius: STOMP_RADIUS },
      log: log.slice(-24),
      variants: ALL_HUMAN_IDS,
    };
  };

  // ---------------------------------------------------------------------------------------------------------------
  // Camera and lights

  const subjectPos = new THREE.Vector3();
  const subjectQuat = new THREE.Quaternion();
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  const lv = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const lightMul = { key: 1, fill: 1, rim: 1 };

  const placeLights = (cam: THREE.Vector3, look: THREE.Vector3): void => {
    lv.copy(look).sub(cam);
    const dist = lv.length();
    lv.y = 0;
    lv.normalize();
    right.crossVectors(lv, up).normalize();
    const d2 = Math.max(dist, 1.2) ** 2;
    key.intensity = 4.6 * d2 * lightMul.key;
    fill.intensity = 1.5 * d2 * lightMul.fill;
    rimCyan.intensity = 1.1 * d2 * lightMul.rim;
    rimMagenta.intensity = 0.9 * d2 * lightMul.rim;
    key.position.copy(cam).addScaledVector(right, -0.4 * dist).addScaledVector(up, 0.7 + 0.2 * dist);
    key.target.position.copy(look);
    fill.position.copy(cam).addScaledVector(right, 0.5 * dist).addScaledVector(up, 0.4);
    rimCyan.position.copy(look).addScaledVector(lv, 0.5 * dist + 0.8).addScaledVector(right, -0.9).addScaledVector(up, 0.6);
    rimMagenta.position.copy(look).addScaledVector(lv, 0.5 * dist + 0.8).addScaledVector(right, 0.9).addScaledVector(up, 0.6);
  };

  const headShift = new THREE.Vector3();
  const faceVerts = new WeakMap<object, number[]>();
  const tmpV = new THREE.Vector3();
  /** World position of the middle of the skull (the painted face vertices, skinned), so shots follow a bowed head. */
  const skullCenter = (mdl: HumanActor['model'], out: THREE.Vector3): THREE.Vector3 => {
    // A rigged GLB model has no painted face vertices: the top of the head socket, a little lower.
    if (mdl.source === 'glb') {
      mdl.socketWorld('head', out);
      out.y -= 0.115 * (mdl.variant.height / 1.7);
      return out;
    }
    const geo = mdl.mesh.geometry;
    let idx = faceVerts.get(mdl);
    if (!idx) {
      const det = geo.getAttribute('detail');
      idx = [];
      for (let i = 0; i < det.count; i += 7) if (det.getX(i) > 1.75) idx.push(i);
      faceVerts.set(mdl, idx);
    }
    out.set(0, 0, 0);
    for (const i of idx) out.add(mdl.mesh.getVertexPosition(i, tmpV));
    out.multiplyScalar(1 / Math.max(1, idx.length));
    return mdl.mesh.localToWorld(out);
  };
  const subjectQuatInv = new THREE.Quaternion();
  const focusFeet = new THREE.Vector3();
  const focusToCam = new THREE.Vector3(0, 0, 1);
  const lightFocus = (): { feet: THREE.Vector3; toCamera: THREE.Vector3 } => ({ feet: focusFeet, toCamera: focusToCam });

  const cameraRig = (camera: THREE.PerspectiveCamera): boolean => {
    if (slots.length === 0 && !bike) return false;
    const v = VIEWS[view];
    if (camera.fov !== v.fov || camera.near !== 0.02) {
      camera.fov = v.fov;
      camera.near = 0.02;
      camera.updateProjectionMatrix();
    }
    if (v.frame === 'subject' && slots[0]) {
      const o = slots[0].actor.object;
      o.updateMatrixWorld(true);
      subjectPos.setFromMatrixPosition(o.matrixWorld);
      subjectQuat.setFromAxisAngle(up, o.rotation.y);
      const k = SCALED_VIEWS.has(view) ? slots[0].actor.model.variant.height / 1.7 : 1;
      // Face and bust shots follow the head (a hunched or stooped character holds it forward and low).
      headShift.set(0, 0, 0);
      if (view === 'face' || view === 'bust') {
        const mdl = slots[0].actor.model;
        skullCenter(mdl, headShift).sub(subjectPos).applyQuaternion(subjectQuatInv.copy(subjectQuat).invert());
        headShift.y -= 1.585 * k;
        if (view === 'bust') headShift.multiplyScalar(0.6);
      }
      camPos.set(v.pos[0] * k, v.pos[1] * k, v.pos[2] * k).add(headShift).applyQuaternion(subjectQuat).add(subjectPos);
      camLook.set(v.look[0] * k, v.look[1] * k, v.look[2] * k).add(headShift).applyQuaternion(subjectQuat).add(subjectPos);
    } else {
      camPos.set(v.pos[0], v.pos[1], v.pos[2]);
      camLook.set(v.look[0], v.look[1], v.look[2]);
    }
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    placeLights(camPos, camLook);
    focusFeet.set(camLook.x, 0, camLook.z);
    focusToCam.set(camPos.x - camLook.x, 0, camPos.z - camLook.z);
    return true;
  };

  const debugCommand = (cmd: string, args: unknown): unknown => {
    const a = (args ?? {}) as Record<string, unknown>;
    switch (cmd) {
      case 'humanLineup':
        return setLineup(a as LineupOpts);
      case 'humanPose':
        return setPose(a as PoseOpts);
      case 'humanBike':
        return setBike(a as { view?: string; parked?: boolean; speed?: number; steps?: number; hold?: boolean });
      case 'humanIdle':
        return setIdle(a as IdleOpts);
      case 'humanInfo':
        return info();
      case 'humanView': {
        if (typeof a.view === 'string' && isView(a.view)) view = a.view;
        const v3 = (x: unknown): x is [number, number, number] => Array.isArray(x) && x.length === 3 && x.every((n) => typeof n === 'number');
        if (v3(a.pos) && v3(a.look)) {
          VIEWS.custom = { frame: 'subject', pos: [...a.pos], look: [...a.look], fov: typeof a.fov === 'number' ? a.fov : 40 };
          view = 'custom';
        }
        return { view };
      }
      case 'humanBeam': {
        for (const s of slots) s.actor.model.setBeam(a.on !== false);
        return { on: a.on !== false };
      }
      case 'humanLights': {
        if (typeof a.hemi === 'number') hemi.intensity = a.hemi;
        lightMul.key = typeof a.key === 'number' ? a.key : lightMul.key;
        lightMul.fill = typeof a.fill === 'number' ? a.fill : lightMul.fill;
        lightMul.rim = typeof a.rim === 'number' ? a.rim : lightMul.rim;
        return { ...lightMul, hemi: hemi.intensity };
      }
      case 'humanRun': {
        // Run the simulation (not held) for `seconds` and return the plant events it produced.
        const before = log.length;
        const n = Math.round((typeof a.seconds === 'number' ? a.seconds : 2) * 60);
        const was = held;
        held = false;
        settle(n);
        held = was;
        return { plants, log: log.slice(before) };
      }
      default:
        return undefined;
    }
  };

  setLineup({});

  return {
    id: 'human_lab',
    root,
    colliders: [],
    anchors: { start: { pos: new THREE.Vector3(0, 0, 0), yaw: 0 } },
    cameraPoses: {},
    practicals: [],
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 4.5 },
    groundY: 0,
    cameraRig,
    lightFocus,
    debugCommand,
    update: (_t, dt) => {
      if (held) return;
      stepOnce(dt);
    },
    dispose: () => {
      clearActors();
      for (const g of geos) g.dispose();
      batonGeo.dispose();
      batonCap.dispose();
      batonMat.dispose();
      capMat.dispose();
      propKit.dispose();
      kit.dispose();
    },
  };
}

export const humanLab: RegionModule = {
  id: 'human_lab',
  build: (ctx) => build(ctx),
};
