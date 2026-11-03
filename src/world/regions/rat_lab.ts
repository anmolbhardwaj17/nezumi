import * as THREE from 'three';
import { CLIMB_POSE, CLIP_NAMES, CLIPS, COSMETIC_MAKERS, VARIANT_OUTFITS, FACE_PRESETS, isFacePreset, LAB_LEDGE, LAB_LEDGE_FACE, RatAnimator, RatModel, RAT_VARIANT_IDS, isRatVariantId, RAT_STATES, type ClipName, type CosmeticId, type RatState, type RatVariantId, type SocketName } from '../../actors/rat';
import { CORD_RADIUS, cordThroughPaws, earGap, pawsOnRim, probePose, propClearance, type PropShape, type WheelShape } from '../../actors/rat/clips/probe';
import { WHEEL_TURN } from '../../actors/rat/clips/library';
import { heroProbe, runAnatomyMeasure } from '../../actors/rat/lab/anatomyProbe';
import { buildGaitCourse, LAB_SURFACES, LAB_WIRE, labGround, lanePose, laneLead, type LabSurface } from '../../actors/rat/lab/gaitCourse';
import { balanceHalf } from '../../systems/balance';
import { ShieldGear } from '../../actors/player/shieldView';
import { makeMagnetCharm } from '../../actors/rat/magnetCharm';
import { CORNER_NAMES, cornerDef, cornerFrame, cornerMeshes, isCornerName, type CornerDef, type CornerName } from '../../actors/rat/lab/cornerCourse';
import { CornerRun, type CornerFrameStats } from '../../actors/rat/lab/cornerProbe';
import type { BuildContext, BuiltRegion, RegionModule } from '../region';
import { SurfaceKit, tileOf, tiledBox } from '../prefabs/geom';

/**
 * rat_lab: a staging floor for the procedural rat. Not a game region. A hero rat (any variant, any state) can circle
 * a track so gait and tail lag are real, with a camera that keeps a chosen view (front, side, three quarter ...) on it.
 * A lineup mode shows the clan and the Dobu-kai side by side. Driven by `debug.region(cmd, args)`.
 */

export type LabView = 'front' | 'side' | 'three_quarter' | 'three_quarter_right' | 'head_right' | 'rear_three_quarter' | 'rear' | 'top' | 'top_wide' | 'head' | 'face' | 'face_close' | 'face_three_quarter' | 'face_front' | 'mouth_front' | 'mouth_low' | 'tail' | 'ear_side' | 'ear_front' | 'ear_rear' | 'ear_top';

const VIEWS: Record<LabView, { offset: [number, number, number]; look: [number, number, number]; fov?: number }> = {
  front: { offset: [0, 0.075, 0.5], look: [0, 0.05, 0] },
  side: { offset: [0.52, 0.07, 0], look: [0, 0.05, 0] },
  three_quarter: { offset: [0.34, 0.14, 0.36], look: [0, 0.045, 0] },
  /** P4-016: the same from the rat's right (a cosmetic worn on that side, the eye patch). */
  three_quarter_right: { offset: [-0.34, 0.14, 0.36], look: [0, 0.045, 0] },
  /** From behind and to the side: clips with a prop in front of the rat (a ledge) use it for their three quarter view. */
  rear_three_quarter: { offset: [0.36, 0.12, -0.34], look: [0, 0.045, 0] },
  rear: { offset: [0.0, 0.1, -0.5], look: [0, 0.05, 0] },
  top: { offset: [0.0, 0.62, -0.05], look: [0, 0.03, -0.02] },
  top_wide: { offset: [0.0, 0.85, -0.12], look: [0, 0.03, -0.12] },
  head: { offset: [0.14, 0.085, 0.22], look: [0, 0.058, 0.07] },
  head_right: { offset: [-0.14, 0.085, 0.22], look: [0, 0.058, 0.07] },
  face: { offset: [0.0, 0.075, 0.3], look: [0, 0.052, 0.08] },
  /** Face rig close-ups (P2-073): the face from a little to the rat's left (both eyes, the near one big), and three quarter. */
  face_close: { offset: [0.066, 0.085, 0.255], look: [0, 0.055, 0.112], fov: 22 },
  face_three_quarter: { offset: [0.135, 0.083, 0.205], look: [0, 0.054, 0.104], fov: 22 },
  /** Straight on, a little above: both eyes, for glances (the head turn shows too). */
  face_front: { offset: [0, 0.1, 0.27], look: [0, 0.058, 0.09], fov: 26 },
  /** P5-032: low in front of the snout, a little to the rat's right, on the teeth (a mouth piece under the nose). */
  mouth_front: { offset: [-0.03, 0.062, 0.3], look: [0, 0.056, 0.13], fov: 16 },
  /** The same lower and wider, for a head dropped to the floor (the snap of the bite). */
  mouth_low: { offset: [-0.09, 0.035, 0.27], look: [0, 0.035, 0.14], fov: 24 },
  /** Ear seat close-ups (P2-082): where each ear grows out of the head, from the side, front, rear and above. */
  ear_side: { offset: [0.17, 0.075, 0.075], look: [0, 0.06, 0.07] },
  ear_front: { offset: [0.02, 0.085, 0.24], look: [0, 0.062, 0.07] },
  ear_rear: { offset: [0.02, 0.11, -0.13], look: [0, 0.062, 0.07] },
  ear_top: { offset: [0.0, 0.24, 0.02], look: [0, 0.058, 0.07] },
  /** Tail close-up from the side and above: the whole tube from the rump to the tip (P2-051). */
  tail: { offset: [0.27, 0.13, -0.1], look: [0, 0.012, -0.175] },
};

const LINEUP: Array<{ variant: RatVariantId; cosmetics: Array<[SocketName, CosmeticId]> }> = [
  { variant: 'ginko', cosmetics: [['earL', 'earring']] },
  { variant: 'tetsu', cosmetics: [['body', 'haori']] },
  { variant: 'gonzo', cosmetics: [['neck', 'silverChain']] },
  { variant: 'miso', cosmetics: [['neck', 'apron'], ['eyes', 'misoSpectacles']] },
  { variant: 'kobu', cosmetics: [['tail', 'bandage']] },
  { variant: 'dobu', cosmetics: [['neck', 'silverChain'], ['head', 'bandana']] },
  { variant: 'denki', cosmetics: [['head', 'ledBead']] },
];

/** Lineup stands (x, z, yaw). Every rat turns about 30 degrees toward the middle so the near ear and the snout both show. */
const LINEUP_SLOTS: Partial<Record<Exclude<RatVariantId, 'haru'>, { x: number; z: number; yaw: number }>> = {
  ginko: { x: -0.5, z: 0.0, yaw: 0.35 },
  tetsu: { x: -0.29, z: 0.2, yaw: 0.3 },
  miso: { x: -0.06, z: 0.28, yaw: 0.55 },
  gonzo: { x: 0.17, z: -0.16, yaw: 0.4 },
  kobu: { x: 0.36, z: 0.16, yaw: -0.3 },
  dobu: { x: 0.53, z: 0.0, yaw: -0.5 },
  // P2-025: the mouse, small, in front between Miso and Kobu.
  denki: { x: 0.18, z: 0.34, yaw: 0.15 },
};

interface HeroOpts {
  variant?: string;
  state?: string;
  view?: string;
  /** Ground speed along the track for walk, run, sneak (m/s). Defaults per state. */
  speed?: number;
  /** Rat yaw when it is not circling. */
  yaw?: number;
  /** 'all' for every socket, 'none', or a list of cosmetic ids by slot. */
  cosmetics?: 'all' | 'none' | Partial<Record<SocketName, CosmeticId>>;
  /** Circling radius (m). 0 keeps the rat in place (idle, climb, gnaw). */
  radius?: number;
  /** Fixed steps simulated before the first frame (default 90). Makes stills repeatable. */
  steps?: number;
  /** Freeze the lab after those steps (a still of one exact frame). */
  hold?: boolean;
  /** Pins the gait phase (radians) so a still shows one exact moment: 0 gathered, PI fully extended (run). */
  phase?: number;
  /** P2-054: walk straight along the ramp, step field or flat lane of the gait course (feet on the analytic ground). */
  surface?: LabSurface;
  /** Lane meters walked before the first frame (default: just before the counted part of the lane). */
  at?: number;
  /** Extra seconds simulated after `steps`, in sub steps (frame sequences spaced finer than a 60 Hz step). */
  extra?: number;
  /** Sideways lean (deg, + left), P2-055 tail counterbalance. */
  lean?: number;
  /** P2-056: climb up a wall board or a pole in front of the rat (state climb), rising at `speed` m/s from the floor. */
  climb?: 'wall' | 'pole';
  /**
   * P4-010: a second rat (a variant id) standing idle beside a still hero, side by side across the view (front, three
   * quarter) or one behind the other along the heading (side), with the camera pulled back to frame both: young Tetsu
   * beside Haru. Ignored for a moving or climbing hero.
   */
  beside?: string;
  /**
   * P5-012: the bottle-cap shield on the left foreleg (default: with `cosmetics: 'all'`), and the guard weight 0..1 (the
   * raised foreleg, the cap facing forward, the floor arc).
   */
  shield?: boolean;
  guard?: number;
  /** P5-016: the magnet charm on the right foreleg (default: with `cosmetics: 'all'`). */
  magnet?: boolean;
}

/** P4-010 `beside`: how far the second rat stands from the hero (m) and how far the camera pulls back, per view. */
const BESIDE: Partial<Record<LabView, { gap: number; zoom: number }>> = {
  front: { gap: 0.17, zoom: 1.2 },
  three_quarter: { gap: 0.38, zoom: 1.75 },
  side: { gap: 0.5, zoom: 1.85 },
  rear_three_quarter: { gap: 0.38, zoom: 1.75 },
  rear: { gap: 0.17, zoom: 1.2 },
};

/** P2-056 lab pole: a broom handle (radius 15 mm). */
const LAB_POLE = { radius: 0.015 } as const;

const DEFAULT_SPEED: Partial<Record<RatState, number>> = { walk: 0.9, run: 1.8, sneak: 0.4, carry: 0.8, climb: 0.25 };
const ALL_COSMETICS: Record<SocketName, CosmeticId> = {
  eyes: 'sunglasses',
  neck: 'chain',
  mouth: 'toothpick',
  head: 'bandana',
  body: 'haori',
  tail: 'bandage',
  earL: 'earring',
  earR: 'earring',
};

async function build(ctx: BuildContext): Promise<BuiltRegion> {
  const root = new THREE.Group();
  root.name = 'rat_lab';
  const kit = new SurfaceKit();
  const geos: THREE.BufferGeometry[] = [];
  const shadowsOn = ctx.quality.shadowMapSize > 0;

  const floorGeo = tiledBox(8, 0.2, 8, tileOf('tex_concrete_wet'));
  geos.push(floorGeo);
  const floor = new THREE.Mesh(floorGeo, kit.surface({ texture: 'tex_concrete_wet', tint: 0xb8bcc2, wet: false }));
  floor.position.y = -0.1;
  floor.receiveShadow = true;
  root.add(floor);

  // Scale references: a matchbox and a bottle cap.
  const boxGeo = new THREE.BoxGeometry(0.05, 0.015, 0.036);
  const capGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.006, 12);
  geos.push(boxGeo, capGeo);
  const matchbox = new THREE.Mesh(boxGeo, kit.surface({ color: 0xa83a30, roughness: 0.7 }));
  matchbox.position.set(-0.62, 0.0075, -0.4);
  matchbox.rotation.y = 0.5;
  const cap = new THREE.Mesh(capGeo, kit.surface({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.6 }));
  cap.position.set(0.55, 0.003, -0.35);
  matchbox.castShadow = cap.castShadow = true;
  matchbox.receiveShadow = true;
  root.add(matchbox, cap);

  // Clip props (P2-053): a ledge to hang from, a cord to swing on, a wall to kick off. Shown only for the clip that needs one.
  const propMat = kit.surface({ color: 0x8a7a66, roughness: 0.8 });
  const ledgeGeo = new THREE.BoxGeometry(0.5, 1, 0.36);
  const wallGeo = new THREE.BoxGeometry(0.5, 0.6, 0.04);
  const cordGeo = new THREE.CylinderGeometry(CORD_RADIUS, CORD_RADIUS, 1, 8);
  geos.push(ledgeGeo, wallGeo, cordGeo);
  const ledge = new THREE.Mesh(ledgeGeo, propMat);
  const wall = new THREE.Mesh(wallGeo, propMat);
  const cord = new THREE.Mesh(cordGeo, kit.surface({ color: 0xb59a72, roughness: 0.9 }));
  // Climb props (P2-056): a rough board to climb up and a broom handle pole, in front of a climbing hero.
  const climbBoardGeo = new THREE.BoxGeometry(0.5, 1.4, 0.04);
  const poleGeo = new THREE.CylinderGeometry(LAB_POLE.radius, LAB_POLE.radius, 1.4, 20);
  geos.push(climbBoardGeo, poleGeo);
  const climbBoard = new THREE.Mesh(climbBoardGeo, kit.surface({ color: 0x5a4636, roughness: 0.95 }));
  const pole = new THREE.Mesh(poleGeo, kit.surface({ color: 0xa48a62, roughness: 0.7 }));
  for (const m of [ledge, wall, cord, climbBoard, pole]) {
    m.castShadow = true;
    m.receiveShadow = true;
    m.visible = false;
    root.add(m);
  }
  // P5-096: the valve wheel the wheel turn grips (the arena's: a red enamel rim, four spokes, a steel hub), on a stub pipe
  // (no wall behind it, so the three quarter view sees the rat through the wheel). Its plane is `WHEEL_TURN.z` ahead of the feet; it spins as the clip runs (half a turn a second).
  const wheel = new THREE.Group();
  const wheelSpin = new THREE.Group();
  {
    const W = WHEEL_TURN;
    const enamel = kit.surface({ color: 0xa0382a, roughness: 0.6 });
    const steel = kit.surface({ color: 0x5a5e62, roughness: 0.45, metalness: 0.6 });
    const rimGeo = new THREE.TorusGeometry(W.radius, W.tube, 8, 40);
    const spokeGeo = new THREE.BoxGeometry(0.008, 2 * W.radius, 2 * W.spoke);
    const hubGeo = new THREE.CylinderGeometry(W.hub.r, W.hub.r, 2 * W.hub.half, 16).rotateX(Math.PI / 2);
    const stubGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.04, 14).rotateX(Math.PI / 2);
    geos.push(rimGeo, spokeGeo, hubGeo, stubGeo);
    wheelSpin.add(new THREE.Mesh(rimGeo, enamel));
    for (let j = 0; j < 4; j++) {
      const sp = new THREE.Mesh(spokeGeo, enamel);
      sp.rotation.z = (j * Math.PI) / 4;
      wheelSpin.add(sp);
    }
    wheelSpin.add(new THREE.Mesh(hubGeo, steel));
    const stub = new THREE.Mesh(stubGeo, steel);
    stub.position.z = 0.03;
    wheel.add(wheelSpin, stub);
    wheel.traverse((o) => {
      o.castShadow = true;
      o.receiveShadow = true;
    });
    wheel.visible = false;
    root.add(wheel);
  }
  /** The lab wheel as a probe shape (world), while it shows. */
  const wheelShape = (): WheelShape => {
    const W = WHEEL_TURN;
    const sc = wheel.scale.x;
    return { kind: 'wheel', centre: wheel.getWorldPosition(new THREE.Vector3()), axis: new THREE.Vector3(0, 0, 1), radius: W.radius * sc, tube: W.tube * sc, spoke: W.spoke * sc, hub: { r: W.hub.r * sc, half: W.hub.half * sc } };
  };

  // Gait course (P2-054): a 20 degree ramp and a field of 2 cm steps beside the floor, on the analytic lab ground.
  const ground = labGround();
  const course = buildGaitCourse(kit.surface({ texture: 'tex_concrete_wet', tint: 0x9ea3aa, wet: false }), kit.surface({ texture: 'tex_concrete_wet', tint: 0xe6d3b0, wet: false }));
  geos.push(...course.geos);
  root.add(course.group);

  // Lighting: warm key from the front-left with shadows, cyan and magenta rims from behind, soft fill from the right.
  const key = new THREE.SpotLight(0xffe2bd, 5, 6, 0.75, 0.9, 1.4);
  key.position.set(-0.55, 1.15, 1.05);
  key.target.position.set(0, 0.04, 0);
  key.castShadow = shadowsOn;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.004;
  key.shadow.camera.near = 0.3;
  key.shadow.camera.far = 4;
  const rimCyan = new THREE.PointLight(0x2ee6d6, 0.8, 4, 1.6);
  rimCyan.position.set(-0.7, 0.45, -0.75);
  const rimMagenta = new THREE.PointLight(0xff3d8b, 0.7, 4, 1.6);
  rimMagenta.position.set(0.75, 0.4, -0.7);
  // The rims cast shadows (P2-054 attempt 2): without them they lit the undersides between the legs and the creases where
  // the legs meet the body from behind, bright teal and magenta patches that read as tears in the skin.
  for (const rim of [rimCyan, rimMagenta]) {
    rim.castShadow = shadowsOn;
    rim.shadow.mapSize.set(512, 512);
    rim.shadow.bias = -0.0006;
    rim.shadow.normalBias = 0.002;
    rim.shadow.camera.near = 0.05;
    rim.shadow.camera.far = 3;
  }
  const fill = new THREE.PointLight(0xd2e0ff, 0.7, 4, 1.5);
  fill.position.set(0.8, 0.5, 0.9);
  // Soft sky and floor bounce, as every game region has, so undersides (chin, belly) are not pure black.
  const hemi = new THREE.HemisphereLight(0x6a78a8, 0x6e5e50, 0.6);
  root.add(key, key.target, rimCyan, rimMagenta, fill, hemi);

  type Mode = 'hero' | 'lineup' | 'clip' | 'corner';
  let mode: Mode = 'hero';
  let view: LabView = 'three_quarter';
  let radius = 0.45;
  let speed = 0;
  let angle = 0;
  let heroYaw = 0;
  let forced: RatState | null = null;
  let held = false;
  let phaseLock: number | null = null;
  let lane: LabSurface | null = null;
  let laneD = 0;
  let lean = 0;
  /** P2-056: the hero climbs a board or a pole; its feet point rises from the floor. */
  let climbKind: 'wall' | 'pole' | null = null;
  let climbY = 0;
  /** P4-010: the second rat of a `beside` still (rats[1]), where it stands and the camera pull back. */
  let beside: { at: THREE.Vector3; mid: THREE.Vector3; zoom: number } | null = null;
  /** Clip stills (P2-053): the clip pinned at time t at full weight, the feet on the clip's lab path, a fixed camera. */
  let clip: { name: ClipName; t: number; base: THREE.Vector3; anchor: THREE.Vector3 } | null = null;
  const rats: Array<{ model: RatModel; anim: RatAnimator; baseX: number; baseZ: number; yaw: number }> = [];
  /** P2-081 corner course: the transition on screen, its run and its prop meshes (built once per transition). */
  let corner: { def: CornerDef; run: CornerRun } | null = null;
  const cornerMat = kit.surface({ color: 0x8a7a66, roughness: 0.85 });
  const cornerProps = new Map<CornerName, THREE.Mesh[]>();
  const showCorner = (name: CornerName | null): void => {
    for (const [n, ms] of cornerProps) for (const mm of ms) mm.visible = n === name;
    if (name && !cornerProps.has(name)) {
      const ms = cornerMeshes(cornerDef(name), cornerMat);
      for (const mm of ms) {
        geos.push(mm.geometry);
        root.add(mm);
      }
      cornerProps.set(name, ms);
    }
  };

  /** P5-012: the hero's bottle-cap shield and its guard weight. */
  let shieldGear: ShieldGear | null = null;
  let heroGuard = 0;
  const clearRats = (): void => {
    shieldGear?.dispose();
    shieldGear = null;
    heroGuard = 0;
    for (const r of rats) r.model.dispose();
    rats.length = 0;
    beside = null;
  };

  const spawn = (variant: RatVariantId, offset: number): { model: RatModel; anim: RatAnimator; baseX: number; baseZ: number; yaw: number } => {
    const model = new RatModel(variant);
    const anim = new RatAnimator(model, offset);
    anim.setGround(ground);
    root.add(model.object);
    const r = { model, anim, baseX: 0, baseZ: 0, yaw: 0 };
    rats.push(r);
    return r;
  };

  const applyCosmetics = (model: RatModel, spec: HeroOpts['cosmetics']): void => {
    if (!spec || spec === 'none') return;
    const map = spec === 'all' ? ALL_COSMETICS : spec;
    for (const [slot, id] of Object.entries(map) as Array<[SocketName, CosmeticId]>) {
      const make = COSMETIC_MAKERS[id];
      if (make) model.setCosmetic(slot, make());
    }
  };

  /** The cord the clip on screen holds (P2-084), set each step while the cord prop shows. */
  let cordProp: (PropShape & { kind: 'cord' }) | null = null;
  const hideProps = (): void => {
    ledge.visible = false;
    wall.visible = false;
    cord.visible = false;
    climbBoard.visible = false;
    pole.visible = false;
    climbKind = null;
    cordProp = null;
    corner = null;
    showCorner(null);
  };

  const setHero = (o: HeroOpts): unknown => {
    clearRats();
    hideProps();
    clip = null;
    mode = 'hero';
    matchbox.visible = true;
    cap.visible = true;
    const variant: RatVariantId = o.variant && isRatVariantId(o.variant) ? o.variant : 'haru';
    const state = (RAT_STATES as readonly string[]).includes(o.state ?? '') ? (o.state as RatState) : 'idle';
    forced = state;
    view = (o.view && o.view in VIEWS ? o.view : 'three_quarter') as LabView;
    speed = o.speed ?? DEFAULT_SPEED[state] ?? 0;
    const moving = state === 'walk' || state === 'run' || state === 'sneak' || state === 'carry';
    radius = o.radius ?? (moving ? 0.45 : 0);
    heroYaw = o.yaw ?? 0;
    angle = 0;
    phaseLock = typeof o.phase === 'number' ? o.phase : null;
    lane = o.surface && (LAB_SURFACES as readonly string[]).includes(o.surface) ? o.surface : null;
    lean = ((o.lean ?? 0) * Math.PI) / 180;
    if (lane) {
      radius = 0;
      laneD = o.at ?? laneLead(lane) - 1.4;
    }
    const r = spawn(variant, 0.3);
    // P2-141: a variant's own outfit (Miso's apron and spectacles) unless the still asks for other cosmetics or none.
    const outfit = VARIANT_OUTFITS[variant];
    applyCosmetics(r.model, o.cosmetics ?? (outfit ? Object.fromEntries(outfit) : undefined));
    if (o.magnet ?? o.cosmetics === 'all') r.model.setArmGear(makeMagnetCharm(), 'R');
    if (o.shield ?? o.cosmetics === 'all') {
      shieldGear = new ShieldGear(r.model.object, r.model);
      shieldGear.wear(true);
      heroGuard = Math.min(1, Math.max(0, o.guard ?? 0));
    }
    if (o.climb === 'wall' || o.climb === 'pole') {
      // The rat faces the board or the pole (+z) with its feet point CLIMB_POSE.surface in front of the surface.
      climbKind = o.climb;
      climbY = 0;
      forced = 'climb';
      radius = 0;
      heroYaw = 0;
      speed = o.speed ?? DEFAULT_SPEED.climb ?? 0.25;
      if (view === 'three_quarter') view = 'rear_three_quarter';
      const sc = r.model.params.scale;
      const face = CLIMB_POSE.surface * sc;
      if (climbKind === 'wall') {
        climbBoard.visible = true;
        climbBoard.position.set(0, 0.7, face + 0.02);
        r.model.tailCollide = (_from, to, rad) => (to.z > face - rad ? { x: to.x, y: to.y, z: face - rad } : null);
      } else {
        pole.visible = true;
        const cz = face + LAB_POLE.radius;
        pole.position.set(0, 0.7, cz);
        r.model.tailCollide = (_from, to, rad) => {
          const dx = to.x;
          const dz = to.z - cz;
          const d = Math.hypot(dx, dz);
          const min = LAB_POLE.radius + rad;
          if (d >= min) return null;
          const k = d > 1e-6 ? min / d : 1;
          return { x: d > 1e-6 ? dx * k : 0, y: to.y, z: d > 1e-6 ? cz + dz * k : cz - min };
        };
      }
      matchbox.visible = false;
      cap.visible = false;
    }
    if (state === 'carry' && !(o.cosmetics && o.cosmetics !== 'none')) r.model.setCosmetic('mouth', COSMETIC_MAKERS.capsule());
    const pair = BESIDE[view];
    if (o.beside && isRatVariantId(o.beside) && pair && radius === 0 && !lane && !climbKind) {
      // Across the view: the view offset turned a quarter turn about up (in the hero's frame), so both stand side by side
      // on screen; for the side view that is along the heading (one behind the other, both in profile).
      const off = VIEWS[view].offset;
      const lat = new THREE.Vector3(off[2], 0, -off[0]).normalize();
      if (view === 'side') lat.negate();
      lat.applyAxisAngle(new THREE.Vector3(0, 1, 0), heroYaw);
      const second = spawn(o.beside, 1.1);
      const outfit2 = VARIANT_OUTFITS[o.beside];
      if (outfit2) applyCosmetics(second.model, Object.fromEntries(outfit2));
      const at = lat.multiplyScalar(pair.gap);
      beside = { at, mid: at.clone().multiplyScalar(0.5), zoom: pair.zoom };
    }
    stepAll(0, true);
    // Let blend, tail and phase settle so the first screenshot is a real mid-gait frame.
    held = false;
    for (let i = 0; i < (o.steps ?? 90); i++) stepAll(1 / 60, false);
    let extra = Math.max(0, o.extra ?? 0);
    while (extra > 1e-6) {
      const h = Math.min(1 / 120, extra);
      stepAll(h, false);
      extra -= h;
    }
    held = o.hold === true;
    return { variant, state, view, speed, radius, surface: lane, at: +laneD.toFixed(3), climb: climbKind, climbY: +climbY.toFixed(3), beside: beside ? (rats[1]?.model.params.id ?? null) : null };
  };

  const setLineup = (o: { cosmetics?: boolean; state?: string; steps?: number; hold?: boolean }): unknown => {
    clearRats();
    lane = null;
    lean = 0;
    hideProps();
    clip = null;
    mode = 'lineup';
    matchbox.visible = false;
    cap.visible = false;
    phaseLock = null;
    forced = (RAT_STATES as readonly string[]).includes(o.state ?? '') ? (o.state as RatState) : 'idle';
    const withCos = o.cosmetics !== false;
    // A shallow arc facing the camera: the big ones stand back so nobody hides a face, the pup stands in front.
    LINEUP.forEach((entry, i) => {
      const r = spawn(entry.variant, i * 1.7);
      const slot = LINEUP_SLOTS[entry.variant as keyof typeof LINEUP_SLOTS] ?? { x: 0, z: 0, yaw: 0 };
      r.baseX = slot.x;
      r.baseZ = slot.z;
      r.yaw = slot.yaw;
      if (withCos) for (const [s2, id] of entry.cosmetics) r.model.setCosmetic(s2, COSMETIC_MAKERS[id]());
    });
    stepAll(0, true);
    held = false;
    for (let i = 0; i < (o.steps ?? 90); i++) stepAll(1 / 60, false);
    held = o.hold === true;
    return { variants: LINEUP.map((e) => e.variant) };
  };

  const clipFeet = (name: ClipName, t: number, out: THREE.Vector3): THREE.Vector3 => {
    const f = CLIPS[name].lab?.feet?.(t) ?? [0, 0, 0];
    return out.set(f[0], f[1], f[2]);
  };

  /**
   * `region('clip', {variant, name, t, view, steps, hold, look})`: the clip pinned at time t at full weight over its lab
   * gait state, the feet on the clip's lab path (a ledge, cord or wall prop where it needs one), the camera fixed on the
   * middle of the path so a sequence shows the travel. `look` [x, y, z] (world) is a test sound for the head look at.
   * `cosmetics` (P5-032) puts cosmetics on as in `hero` (a mouth piece through the bite).
   */
  const setClip = (o: { variant?: string; name?: string; t?: number; view?: string; steps?: number; hold?: boolean; look?: [number, number, number] | null; cosmetics?: HeroOpts['cosmetics'] }): unknown => {
    const name = (CLIP_NAMES as readonly string[]).includes(o.name ?? '') ? (o.name as ClipName) : null;
    if (!name) return { error: `unknown clip ${o.name}`, clips: CLIP_NAMES };
    clearRats();
    lane = null;
    lean = 0;
    hideProps();
    mode = 'clip';
    const variant: RatVariantId = o.variant && isRatVariantId(o.variant) ? o.variant : 'haru';
    const def = CLIPS[name];
    view = (o.view && o.view in VIEWS ? o.view : 'side') as LabView;
    // A ledge stands in front of the rat: the three quarter view looks from behind it instead.
    if (view === 'three_quarter' && def.lab?.prop === 'ledge') view = 'rear_three_quarter';
    const dur = def.keys[def.keys.length - 1]?.t ?? 0;
    const t = Math.max(0, Math.min(dur, o.t ?? 0));
    forced = name === 'crawl' ? 'sneak' : (def.lab?.state ?? 'idle');
    phaseLock = name === 'crawl' ? t * Math.PI * 2 : null;
    const base = new THREE.Vector3(0, 0, 0);
    const anchor = clipFeet(name, dur / 2, new THREE.Vector3());
    anchor.y = def.lab?.lift ?? 0;
    clip = { name, t, base, anchor };
    matchbox.visible = true;
    cap.visible = true;
    const r = spawn(variant, 0.3);
    applyCosmetics(r.model, o.cosmetics);
    r.anim.look.reset();
    if (Array.isArray(o.look)) r.anim.look.target = new THREE.Vector3(o.look[0], o.look[1], o.look[2]);
    const sc = r.model.params.scale;
    // Props sit where the clip expects them in its feet frame (ledge top 8.5 cm over the hang feet, wall behind a kick).
    r.model.tailCollide = null;
    if (def.lab?.prop === 'ledge') {
      ledge.visible = true;
      ledge.scale.set(1, LAB_LEDGE, 1);
      const face = LAB_LEDGE_FACE * sc;
      ledge.position.set(0, LAB_LEDGE / 2, face + 0.18);
      // The tail stays out of the ledge (in game the world collision does this).
      r.model.tailCollide = (_from, to, rad) => (to.z > face - rad && to.y < LAB_LEDGE ? { x: to.x, y: to.y, z: face - rad } : null);
    } else if (def.lab?.prop === 'wheel') {
      // The wheel scales with the rat (the clip's grip is in rig space); it turns half a turn a second with the clip.
      wheel.visible = true;
      wheel.scale.setScalar(sc);
      wheel.position.set(0, WHEEL_TURN.hubY * sc, WHEEL_TURN.z * sc);
      wheelSpin.rotation.z = -Math.PI * t;
    } else if (def.lab?.prop === 'wall') {
      wall.visible = true;
      const face = -0.1 * sc;
      wall.position.set(0, 0.3, face - 0.02);
      r.model.tailCollide = (_from, to, rad) => (to.z < face + rad ? { x: to.x, y: to.y, z: face + rad } : null);
    }
    stepAll(0, true);
    held = false;
    for (let i = 0; i < (o.steps ?? 60); i++) stepAll(1 / 60, false);
    held = o.hold === true;
    return { variant, name, t, duration: dur, view, mode: def.mode, grounded: def.grounded, mask: def.mask ?? {} };
  };

  /**
   * `region('corner', {transition, variant, t, hold})` (P2-081): the hero runs a corner course transition (floor_wall,
   * wall_top, top_wall, outside, pipe) from its start for `t` s in 60 Hz steps (repeatable stills), the camera fixed
   * side on to the plane of the transition.
   */
  const setCorner = (o: { transition?: string; variant?: string; t?: number; hold?: boolean }): unknown => {
    if (!isCornerName(o.transition)) return { error: `unknown transition ${o.transition}`, transitions: CORNER_NAMES };
    clearRats();
    lane = null;
    lean = 0;
    hideProps();
    mode = 'corner';
    matchbox.visible = false;
    cap.visible = false;
    phaseLock = null;
    forced = 'sneak';
    view = 'side';
    const variant: RatVariantId = o.variant && isRatVariantId(o.variant) ? o.variant : 'haru';
    const def = cornerDef(o.transition);
    showCorner(def.name);
    const r = spawn(variant, 0.3);
    r.anim.look.reset();
    corner = { def, run: new CornerRun(def, r.model, r.anim) };
    held = false;
    // Never a zero length first step: the verlet tail scales its velocity by the step ratio.
    const steps = Math.round(Math.max(0, Math.min(def.duration, o.t ?? 0)) * 60);
    for (let i = 0; i <= steps; i++) corner.run.step(1 / 60);
    held = o.hold === true;
    return { transition: def.name, variant, t: +corner.run.t.toFixed(4), duration: def.duration, speed: def.speed, s: +r.anim.surface.s.toFixed(4), weight: +r.anim.surface.weight.toFixed(3) };
  };

  /**
   * `region('cornerProbe', {transition, variant, every})` (P2-081): the whole transition in 60 Hz steps, measured on every
   * step (joint bends, the hips' turn per step, the mesh's clearance from the prop). Returns the worst of each and the
   * number of steps bent across the corner. The hero is left at the end of the run.
   */
  const cornerProbe = (o: { transition?: string; variant?: string; every?: number }): unknown => {
    const start = setCorner({ transition: o.transition, ...(o.variant ? { variant: o.variant } : {}), t: 0, hold: true });
    if (!corner) return start;
    const run = corner.run;
    const n = Math.round(corner.def.duration * 60);
    const r4 = (x: number): number => +x.toFixed(4);
    const r2 = (x: number): number => +x.toFixed(2);
    const worst = { spine: 0, spineBone: '', neck: 0, tail: 0, tailRoot: 0, rootStep: 0, body: Infinity, paws: Infinity, tailClear: Infinity, lag: 0, limited: 0, bentFrames: 0, bodyAt: 0, pawsAt: 0, tailAt: 0, rootAt: 0 };
    const samples: CornerFrameStats[] = [];
    run.measure(o.every ?? 3);
    for (let i = 0; i < n; i++) {
      run.step(1 / 60);
      const f = run.measure(o.every ?? 3);
      samples.push(f);
      if (f.spine > worst.spine) {
        worst.spine = f.spine;
        worst.spineBone = f.spineBone;
      }
      worst.neck = Math.max(worst.neck, f.neck);
      worst.tail = Math.max(worst.tail, f.tail);
      worst.tailRoot = Math.max(worst.tailRoot, f.tailRoot);
      if (f.rootStep > worst.rootStep) {
        worst.rootStep = f.rootStep;
        worst.rootAt = f.t;
      }
      if (f.body < worst.body) {
        worst.body = f.body;
        worst.bodyAt = f.t;
      }
      if (f.paws < worst.paws) {
        worst.paws = f.paws;
        worst.pawsAt = f.t;
      }
      if (f.tailClear < worst.tailClear) {
        worst.tailClear = f.tailClear;
        worst.tailAt = f.t;
      }
      worst.lag = Math.max(worst.lag, f.lag);
      worst.limited += f.limited;
      if (f.bent > 30) worst.bentFrames++;
    }
    held = true;
    return {
      transition: corner.def.name,
      steps: n,
      maxSpineDeg: r2(worst.spine),
      spineBone: worst.spineBone,
      maxNeckDeg: r2(worst.neck),
      maxTailDeg: r2(worst.tail),
      tailRootDeg: r2(worst.tailRoot),
      maxRootStepDeg: r2(worst.rootStep),
      rootAt: r4(worst.rootAt),
      minBody: r4(worst.body),
      bodyAt: r4(worst.bodyAt),
      minPaws: r4(worst.paws),
      pawsAt: r4(worst.pawsAt),
      minTail: r4(worst.tailClear),
      tailAt: r4(worst.tailAt),
      maxLag: r4(worst.lag),
      limitedJoints: worst.limited,
      bentSteps: worst.bentFrames,
      // Shot frames (12, evenly over the run) bent across the corner.
      bentShots: Array.from({ length: 12 }, (_, k) => samples[Math.min(samples.length - 1, Math.max(0, Math.round((k / 11) * n) - 1))]).filter((f) => f && f.bent > 30).length,
    };
  };

  /** Head yaw toward the look target and the pose checks, for the clip still on screen. */
  const clipInfo = (): unknown => {
    const r = rats[0];
    if (!r || !clip) return { mode };
    const m = r.model;
    m.object.updateMatrixWorld(true);
    const skull = m.bone('skull');
    const q = skull.getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const bodyYaw = m.object.rotation.y;
    const headYaw = Math.atan2(fwd.x, fwd.z);
    const rel = (a: number): number => Math.atan2(Math.sin(a - bodyYaw), Math.cos(a - bodyYaw));
    const tgt = r.anim.look.target;
    const skullPos = skull.getWorldPosition(new THREE.Vector3());
    const targetYaw = tgt ? Math.atan2(tgt.x - skullPos.x, tgt.z - skullPos.z) : null;
    const deg = (x: number): number => +((x * 180) / Math.PI).toFixed(1);
    const probe = probePose(m);
    return {
      name: clip.name,
      t: clip.t,
      scale: m.params.scale,
      bodyPitch: +m.object.rotation.x.toFixed(3),
      layers: r.anim.clips.info(),
      headYawDeg: deg(rel(headYaw)),
      targetYawDeg: targetYaw === null ? null : deg(rel(targetYaw)),
      lookStrength: +r.anim.look.strength.toFixed(3),
      eyeY: +probe.eyeY.toFixed(4),
      // P2-056: the rear up nose twitch on the skull this frame (rad) and the rear weight.
      twitch: +r.anim.twitch.toFixed(4),
      rearWeight: +r.anim.rearWeight.toFixed(3),
      groundMin: +probe.groundMin.toFixed(4),
      torsoDepth: +probe.torsoDepth.toFixed(4),
      // P2-084: how close the head and the trunk come to the clip's cord or ledge (m, negative inside it), or null.
      props: (() => {
        const shapes: Array<{ name: string; shape: PropShape }> = [];
        if (cord.visible && cordProp) shapes.push({ name: 'cord', shape: cordProp });
        if (ledge.visible) shapes.push({ name: 'ledge', shape: { kind: 'ledge', box: new THREE.Box3().setFromObject(ledge) } });
        if (wheel.visible) shapes.push({ name: 'wheel', shape: wheelShape() });
        if (!shapes.length) return null;
        return shapes.map(({ name, shape }) => {
          const c = propClearance(m, shape);
          // P5-096: how the paws sit on the wheel's rim (m: the closest hand vertex per paw, negative inside the enamel).
          const rim = shape.kind === 'wheel' ? pawsOnRim(m, shape) : null;
          return { prop: name, head: +c.head.toFixed(4), body: +c.body.toFixed(4), headRest: c.headRest.map((x) => +x.toFixed(4)), bodyRest: c.bodyRest.map((x) => +x.toFixed(4)), ...(rim ? { pawL: +rim.L.toFixed(4), pawR: +rim.R.toFixed(4), through: +rim.through.toFixed(4) } : {}) };
        });
      })(),
      // P2-082: how far each ear base has pulled off the head since the bind pose (m).
      earGap: (() => {
        const g = earGap(m);
        return +Math.max(g.L, g.R).toFixed(4);
      })(),
    };
  };

  /**
   * `region('face', {variant, preset, view, look, glanceHead, blink, t, nervous, life, steps, hold})` (P2-073): the hero
   * standing still with a face preset (snapped, or blended from `from` over `t` s), the life layer frozen unless `life`.
   * `look` is a glance {yaw, pitch} in degrees from the head's forward direction (0.4 m away; `dist`), or a world point;
   * `glanceHead` false keeps the head still. `blink` 'single' or 'double' starts a blink and `t` s later is the still.
   */
  const setFace = (o: {
    variant?: string;
    preset?: string;
    from?: string;
    view?: string;
    look?: { yaw?: number; pitch?: number; dist?: number } | [number, number, number] | null;
    glanceHead?: boolean;
    blink?: 'single' | 'double' | null;
    t?: number;
    nervous?: number;
    life?: boolean;
    steps?: number;
    hold?: boolean;
    yaw?: number;
  }): unknown => {
    const preset = o.preset && isFacePreset(o.preset) ? o.preset : 'neutral';
    setHero({ variant: o.variant ?? 'haru', state: 'idle', view: o.view ?? 'face_close', steps: 1, yaw: o.yaw ?? 0, phase: 0 });
    const r = rats[0];
    if (!r) return null;
    const f = r.anim.face;
    f.frozen = o.life !== true;
    f.nervous = Math.max(0, Math.min(1, o.nervous ?? 0));
    f.setPreset(o.from && isFacePreset(o.from) ? o.from : preset, true);
    r.anim.glance = null;
    r.anim.glanceHead = o.glanceHead !== false;
    // Settle the pose with the start face, then the change (blend, blink, glance) runs for t seconds in 1/120 s steps.
    for (let i = 0; i < (o.steps ?? 40); i++) stepAll(1 / 60, false);
    if (o.from) f.setPreset(preset);
    if (o.look) {
      const m = r.model;
      m.object.updateMatrixWorld(true);
      if (Array.isArray(o.look)) r.anim.glance = new THREE.Vector3(o.look[0], o.look[1], o.look[2]);
      else {
        // Relative to the body's heading at the skull (yaw + to the rat's left, pitch + up).
        const sk = m.bone('skull').getWorldPosition(new THREE.Vector3());
        const yaw = ((o.look.yaw ?? 0) * Math.PI) / 180 + m.object.rotation.y;
        const pitch = ((o.look.pitch ?? 0) * Math.PI) / 180;
        const d = (o.look.dist ?? 0.4) * m.params.scale;
        r.anim.glance = new THREE.Vector3(sk.x + Math.sin(yaw) * Math.cos(pitch) * d, sk.y + Math.sin(pitch) * d, sk.z + Math.cos(yaw) * Math.cos(pitch) * d);
      }
    }
    if (o.blink === 'single' || o.blink === 'double') f.blink.trigger(o.blink === 'double');
    let t = Math.max(0, o.t ?? (o.from || o.look ? 0.6 : 0));
    // The idle pose keeps its own clock still, so a sequence shows only the face change (and the glance's head turn).
    const idleT = r.anim.time;
    while (t > 1e-6) {
      const h = Math.min(1 / 120, t);
      stepAll(h, false);
      if (o.life !== true) r.anim.time = idleT;
      t -= h;
    }
    held = o.hold !== false;
    return faceInfo();
  };

  /** The face of the hero on screen: preset weights, channels, lids, gaze, blink, head turn, ear gap (P2-073). */
  const faceInfo = (): unknown => {
    const r = rats[0];
    if (!r) return null;
    const f = r.anim.face;
    const fr = f.frame;
    const m = r.model;
    m.object.updateMatrixWorld(true);
    const q = m.bone('skull').getWorldQuaternion(new THREE.Quaternion());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const rel = (a: number): number => Math.atan2(Math.sin(a - m.object.rotation.y), Math.cos(a - m.object.rotation.y));
    const deg = (x: number): number => +((x * 180) / Math.PI).toFixed(1);
    const r3 = (x: number): number => +x.toFixed(4);
    const g = earGap(m);
    return {
      variant: m.params.id,
      preset: f.preset,
      presets: FACE_PRESETS,
      weights: Object.fromEntries(Object.entries(f.blend.weights).filter(([, w]) => w > 1e-3).map(([k, w]) => [k, +w.toFixed(3)])),
      channels: Object.fromEntries(Object.entries(f.channels).map(([k, v]) => [k, +v.toFixed(3)])),
      blink: r3(fr.blink),
      lidU: fr.lidU.map(r3),
      lidL: fr.lidL.map(r3),
      // Shut: the upper lid edge is below the lower one at every point of the eye (tilts fade out as a lid shuts).
      shut: fr.lidU.map((u, k) => u + Math.abs(fr.tiltU[k] as number) < (fr.lidL[k] as number) - Math.abs(fr.tiltL[k] as number)),
      gaze: fr.gaze.map((v) => v.map(r3)),
      gazeDeg: fr.gaze.map((v) => ({ fwd: deg(Math.atan2(v[0], v[2])), up: deg(Math.atan2(v[1], v[2])) })),
      pupil: fr.pupil.map(r3),
      brow: { raise: fr.browRaise.map((x) => r3(x)), tilt: fr.browTilt.map(r3) },
      headYawDeg: deg(rel(Math.atan2(fwd.x, fwd.z))),
      headPitchDeg: deg(Math.atan2(fwd.y, Math.hypot(fwd.x, fwd.z))),
      lookStrength: +r.anim.look.strength.toFixed(3),
      glance: r.anim.glance ? r.anim.glance.toArray().map(r3) : null,
      earGap: r3(Math.max(g.L, g.R)),
      blinks: f.blink.count,
    };
  };

  const heroPos = new THREE.Vector3();
  const heroQuat = new THREE.Quaternion();
  const clipTmp = new THREE.Vector3();
  const pivotTmp = new THREE.Vector3();

  function stepAll(dt: number, snap: boolean): void {
    void snap;
    if (mode === 'corner' && corner) {
      corner.run.step(dt);
      return;
    }
    if (mode === 'clip' && clip) {
      const r = rats[0];
      if (!r) return;
      clipFeet(clip.name, clip.t, clipTmp);
      r.model.object.position.copy(clip.base).add(clipTmp);
      r.model.object.rotation.set(0, 0, 0);
      const pend = CLIPS[clip.name].lab?.pendulum;
      if (pend) {
        // The whole rat swings about the cord's top: rotate the feet about the pivot and tilt the body with it.
        const a = pend.amp * Math.sin((2 * Math.PI * clip.t) / pend.period);
        const py = clipTmp.y + pend.pivot[0];
        const pz = clipTmp.z + pend.pivot[1];
        const dy = clipTmp.y - py;
        const dz = clipTmp.z - pz;
        // Positive a swings the rat forward (+z) and up.
        r.model.object.position.set(clip.base.x + clipTmp.x, clip.base.y + py + dy * Math.cos(a) - dz * Math.sin(-a), clip.base.z + pz + dy * Math.sin(-a) + dz * Math.cos(a));
        r.model.object.rotation.x = -a;
        pivotTmp.set(clip.base.x + clipTmp.x, clip.base.y + py, clip.base.z + pz);
      }
      if (phaseLock !== null) r.anim.phase = phaseLock;
      if (clip.name !== 'crawl') r.anim.clips.drive(clip.name, 1, clip.t);
      r.anim.update(dt, { speed: 0, forced, crawl: clip.name === 'crawl' ? 1 : 0 });
      r.model.object.updateMatrixWorld(true);
      heroPos.copy(clip.base).add(clip.anchor);
      // The clip camera never tilts with the rat (a swing must show against the floor).
      heroQuat.identity();
      if (CLIPS[clip.name].lab?.prop === 'cord') {
        // The cord runs from its top (the pendulum pivot, or straight up) down through the front paws.
        const a = r.model.bone('pawL').getWorldPosition(new THREE.Vector3());
        a.add(r.model.bone('pawR').getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
        const top = pend ? pivotTmp.clone() : new THREE.Vector3(a.x, a.y + 0.6, a.z);
        const line = cordThroughPaws(r.model, top);
        cordProp = line;
        const end = line.a;
        const dir = top.clone().sub(end);
        cord.visible = true;
        cord.scale.set(1, dir.length(), 1);
        cord.position.copy(end).addScaledVector(dir, 0.5);
        cord.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      }
      return;
    }
    if (mode === 'hero') {
      const r = rats[0];
      if (!r) return;
      const moving = (radius > 0 || lane !== null) && speed > 0;
      if (lane && moving) {
        // A straight lane of the gait course, wrapping back to its start.
        laneD += speed * dt;
        lanePose(lane, laneD, ground, r.model.object.position);
        r.model.object.rotation.y = 0;
      } else if (moving) {
        angle += (speed / radius) * dt;
        r.model.object.position.set(Math.sin(angle) * radius, 0, Math.cos(angle) * radius - radius);
        // Heading is the tangent of the circle (forward = (sin yaw, cos yaw)).
        r.model.object.rotation.y = angle + Math.PI / 2;
      } else {
        if (climbKind) climbY += speed * dt;
        r.model.object.position.set(0, climbKind ? climbY : 0, 0);
        r.model.object.rotation.y = heroYaw;
      }
      if (phaseLock !== null) r.anim.phase = phaseLock;
      const climb = climbKind ? { kind: climbKind, surface: CLIMB_POSE.surface * r.model.params.scale, lift: CLIMB_POSE.lift * r.model.params.scale, ...(climbKind === 'pole' ? { radius: LAB_POLE.radius } : {}) } : null;
      // P2-061: on the wire lane the hero balances (feet closed in on the wire, tail held out against the lean).
      const balance = lane === 'wire' ? { on: 1, half: balanceHalf(LAB_WIRE.radius, r.model.params.scale) } : null;
      r.anim.update(dt, { speed: moving ? speed : forced === 'climb' ? speed : 0, forced, turn: moving && !lane ? speed / radius : 0, lean, climb, balance, guard: heroGuard });
      shieldGear?.update(heroGuard, dt);
      r.model.object.updateMatrixWorld(true);
      r.model.object.getWorldPosition(heroPos);
      r.model.object.getWorldQuaternion(heroQuat);
      const two = beside ? rats[1] : undefined;
      if (two && beside) {
        two.model.object.position.copy(beside.at);
        two.model.object.rotation.set(0, heroYaw, 0);
        two.anim.update(dt, { speed: 0, forced: 'idle' });
        two.model.object.updateMatrixWorld(true);
        // The camera frames the middle of the pair.
        heroPos.add(beside.mid);
      }
    } else {
      for (const r of rats) {
        r.model.object.position.set(r.baseX, 0, r.baseZ);
        r.model.object.rotation.y = r.yaw;
        r.anim.update(dt, { speed: 0, forced });
      }
    }
  }

  const camPos = new THREE.Vector3();
  const lv = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  /** Lights ride with the camera so every view is lit the same way: key high and to the camera's left, rims behind the subject. */
  const lightMul = { key: 1, fill: 1, rim: 1 };
  const placeLights = (cam: THREE.Vector3, look: THREE.Vector3): void => {
    lv.copy(look).sub(cam);
    const dist = lv.length();
    lv.y = 0;
    lv.normalize();
    right.crossVectors(lv, up).normalize();
    // Intensity follows the square of the distance so a lineup is lit like a close-up.
    const d2 = Math.max(dist, 0.62) ** 2;
    key.intensity = (mode === 'lineup' ? 4.6 : 10) * d2 * lightMul.key;
    fill.intensity = 1.6 * d2 * lightMul.fill;
    rimCyan.intensity = 1.3 * d2 * lightMul.rim;
    rimMagenta.intensity = 1.1 * d2 * lightMul.rim;
    key.position.copy(cam).addScaledVector(right, -0.35 * dist).addScaledVector(up, 0.55 + 0.3 * dist);
    key.target.position.copy(look);
    fill.position.copy(cam).addScaledVector(right, 0.5 * dist).addScaledVector(up, 0.25);
    rimCyan.position.copy(look).addScaledVector(lv, 0.5 * dist + 0.2).addScaledVector(right, -0.45).addScaledVector(up, 0.3);
    rimMagenta.position.copy(look).addScaledVector(lv, 0.5 * dist + 0.2).addScaledVector(right, 0.45).addScaledVector(up, 0.28);
  };
  const camLook = new THREE.Vector3();
  // The shared lighting rig keeps a fill and a rim light that follow the subject; without a focus they sit at the origin,
  // right under the rat, and blow out its belly and the floor. Point them at the subject like the game does.
  const focusFeet = new THREE.Vector3();
  const focusToCam = new THREE.Vector3(0, 0, 1);
  const lightFocus = (): { feet: THREE.Vector3; toCamera: THREE.Vector3 } => ({ feet: focusFeet, toCamera: focusToCam });
  const FOV = 36;
  const LINEUP_FOV = 40;

  const cameraRig = (camera: THREE.PerspectiveCamera): boolean => {
    if (rats.length === 0) return false;
    const fov = mode === 'lineup' ? LINEUP_FOV : (VIEWS[view].fov ?? FOV);
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.near = 0.01;
      camera.updateProjectionMatrix();
    }
    if (mode === 'lineup') {
      camera.position.set(0, 0.2, 0.98);
      camera.lookAt(0, 0.075, 0);
      placeLights(camera.position, new THREE.Vector3(0, 0.075, 0));
      focusFeet.set(0, 0, 0);
      focusToCam.set(camera.position.x, 0, camera.position.z);
      return true;
    }
    if (mode === 'corner' && corner) {
      // Side on to the transition's plane, from the rat's left, fixed on the corner (P2-081).
      const f = cornerFrame(corner.def);
      const c = corner.def.camera;
      camLook.copy(f.origin).addScaledVector(f.forward, c.center.x).addScaledVector(f.up, c.center.y);
      camPos.copy(camLook).addScaledVector(f.lateral, c.dist).addScaledVector(f.forward, c.off?.x ?? 0).addScaledVector(f.up, c.off?.y ?? 0);
      camera.position.copy(camPos);
      camera.up.copy(f.up.y > 0.99 ? up : f.up);
      camera.lookAt(camLook);
      camera.up.set(0, 1, 0);
      placeLights(camPos, camLook);
      focusFeet.copy(camLook);
      focusToCam.copy(camPos).sub(camLook);
      return true;
    }
    const v = VIEWS[view];
    const scale = rats[0]?.model.params.scale ?? 1;
    // Clip sequences pull back so a flip, a kick or a pull up stays in frame (P2-053).
    const k = Math.pow(scale, 0.85) * (mode === 'clip' && clip ? (CLIPS[clip.name].lab?.zoom ?? 1.25) : climbKind ? 1.7 : 1) * (beside?.zoom ?? 1);
    // Offsets are in the rat's heading frame; scale with rat size so Gonzo and Kobu fill the same frame.
    // Climbing and gnawing rats stand tall: raise the frame.
    const tall = mode === 'clip' ? 0 : climbKind ? 0.06 : forced === 'climb' ? 0.075 : forced === 'gnaw' ? 0.04 : 0;
    camPos.set(v.offset[0] * k, v.offset[1] * k + tall, v.offset[2] * k).applyQuaternion(heroQuat).add(heroPos);
    camLook.set(v.look[0] * k, v.look[1] * k + tall, v.look[2] * k).applyQuaternion(heroQuat).add(heroPos);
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
      case 'hero':
        return setHero(a as HeroOpts);
      case 'lineup':
        return setLineup(a as { cosmetics?: boolean; state?: string; steps?: number; hold?: boolean });
      case 'clip':
        return setClip(a as Parameters<typeof setClip>[0]);
      case 'clipInfo':
        return clipInfo();
      case 'corner':
        return setCorner(a as Parameters<typeof setCorner>[0]);
      case 'cornerProbe':
        return cornerProbe(a as Parameters<typeof cornerProbe>[0]);
      case 'cornerInfo': {
        const r = rats[0];
        if (!r || !corner) return null;
        const f = corner.run.measure();
        return { ...f, s: r.anim.surface.s, sTarget: r.anim.surface.sTarget, bentLayer: r.anim.surface.bent, climbWeight: r.anim.climbWeight, crest: r.anim.crestWeight, ik: r.anim.loco.weight, layers: r.anim.clips.info() };
      }
      case 'face':
        return setFace(a as Parameters<typeof setFace>[0]);
      case 'faceInfo':
        return faceInfo();
      case 'climbProbe': {
        // P2-056: how the climbing hero sits on its board or pole: the gap from the surface to the nearest torso fur (m,
        // negative inside), the deepest fur inside it, and each paw's and foot's gap to the surface.
        const r = rats[0];
        if (!r || !climbKind) return null;
        const m = r.model;
        m.object.updateMatrixWorld(true);
        const face = CLIMB_POSE.surface * m.params.scale;
        const cz = face + LAB_POLE.radius;
        const gapOf = (v: THREE.Vector3): number => (climbKind === 'wall' ? face - v.z : Math.hypot(v.x, v.z - cz) - LAB_POLE.radius);
        const v = new THREE.Vector3();
        const part = (tag: string): number => {
          const [a, b] = m.ranges[tag] ?? [0, 0];
          let g = Infinity;
          for (let i = a; i < b; i += 2) {
            m.mesh.getVertexPosition(i, v);
            v.applyMatrix4(m.mesh.matrixWorld);
            g = Math.min(g, gapOf(v));
          }
          return +g.toFixed(4);
        };
        return { kind: climbKind, body: part('body'), tail: part('tail'), pawFL: part('pawFL'), pawFR: part('pawFR'), footHL: part('footHL'), footHR: part('footHR'), climbWeight: +r.anim.climbWeight.toFixed(3) };
      }
      case 'heroProbe': {
        // P2-054: the hero still on screen: state, gait cycle, planted feet, limbs in the torso, lowest paw over the lab ground.
        const r = rats[0];
        return r ? heroProbe(r.model, r.anim, ground) : null;
      }
      case 'lights': {
        // Debug: multiply the light levels (the placeLights scale still applies on top for key, fill and rims).
        if (typeof a.hemi === 'number') hemi.intensity = a.hemi;
        lightMul.key = typeof a.key === 'number' ? a.key : lightMul.key;
        lightMul.fill = typeof a.fill === 'number' ? a.fill : lightMul.fill;
        lightMul.rim = typeof a.rim === 'number' ? a.rim : lightMul.rim;
        return { ...lightMul, hemi: hemi.intensity };
      }
      case 'anatomy': {
        // P2-054 / P2-055 probes: {measure: 'footSlide' | 'turn' | 'gallop' | 'look' | 'tail', ...} on a headless rat.
        if (typeof a.measure === 'string') return runAnatomyMeasure(a);
        // The rig of a variant (default: the hero's): bones, parents, lengths, triangle and draw call budget, the tail tube.
        const want = typeof a.variant === 'string' && isRatVariantId(a.variant) ? a.variant : null;
        const hero = rats[0]?.model;
        if (hero && (!want || hero.params.id === want)) return hero.anatomy();
        const m = new RatModel(want ?? 'haru');
        const out = m.anatomy();
        m.dispose();
        return out;
      }
      case 'info': {
        const r = rats[0];
        return {
          mode,
          view,
          rats: rats.length,
          variants: RAT_VARIANT_IDS,
          state: r?.anim.state,
          phase: r?.anim.phase,
          pose: r?.anim.pose,
          tailLag: r?.model.tailLag(),
          tailPoints: r ? Array.from({ length: r.model.tail.n }, (_, i) => r.model.tail.point(i)) : [],
          sockets: r ? Object.fromEntries((Object.keys(r.model.sockets) as SocketName[]).map((s) => [s, r.model.cosmeticIn(s) ? true : false])) : {},
        };
      }
      default:
        return undefined;
    }
  };

  // Start with Haru in three quarter view so `loadRegion('rat_lab')` shows something.
  setHero({ variant: 'haru', state: 'idle', view: 'three_quarter' });

  return {
    id: 'rat_lab',
    root,
    colliders: [],
    anchors: { start: { pos: new THREE.Vector3(0, 0, 0), yaw: 0 } },
    cameraPoses: {},
    practicals: [],
    shadow: { center: new THREE.Vector3(0, 0, 0), halfSize: 1.6 },
    groundY: 0,
    cameraRig,
    lightFocus,
    debugCommand,
    update: (_t, dt) => {
      if (held) return;
      stepAll(dt, false);
    },
    dispose: () => {
      clearRats();
      for (const g of geos) g.dispose();
      kit.dispose();
    },
  };
}

export const ratLab: RegionModule = {
  id: 'rat_lab',
  build: (ctx) => build(ctx),
};
