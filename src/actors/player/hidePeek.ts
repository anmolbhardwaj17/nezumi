/**
 * P4-055: the hide peek view. Tucked into a hide spot (behind an umbrella stand, under a bent shutter, in a box) the follow
 * camera used to sit behind the rat looking at the cover: the player saw fur and a wall and nothing of the man searching for
 * him. The peek view picks a camera spot round the rat from which the rat and the threat (the searching human, else the way
 * out of the spot) are both seen, and aims the view between them with the rat kept inside the frame.
 *
 * Pure (three math only): the world is reached through `PeekWorld` (the camera probe plus the drawn occluder index), so
 * vitest drives it against a fake. `CameraRig` runs `solvePeek` every `PEEK.resolve` s while hidden and steers its orbit
 * there; `peekView` gives the view direction for the actual camera spot every step.
 *
 * Hook for P4-067 (combat framing): `PeekTarget` is a generic framing target (a point and the heights to see on it). The
 * same solver frames any second subject next to the rat; the rig only turns it on in a hide for now.
 */
import type { CameraProbe } from './cameraRig';

type V3 = { x: number; y: number; z: number };

export const PEEK = {
  /** A threat (an AI human, a hunting cat) within this horizontal range (m) of the rat is framed. */
  /** The peek's lens (vertical degrees): the widest VERIFY.md rubric 14 allows outside a sprint. */
  fov: 65,
  range: 10,
  /** One on to something (searching, investigating, chasing) is framed from further off. */
  rangeAlert: 15,
  /** Orbit yaws tried: `yawSteps` round the circle, plus the current yaw. */
  yawSteps: 24,
  /** Then refined round the best one by these shares of a step. */
  refine: [-0.5, -0.25, 0.25, 0.5],
  /** Orbit elevations tried (rad). In a tight pocket (tunnel framing) only `tightElev`. */
  elev: [0.16, 0.34, 0.55, 0.8],
  tightElev: [0.14, 0.0],
  /** Wanted arm (m) and the shortest arm a spot may have (VERIFY.md rubric 13: about 1.5 body lengths). */
  arm: 0.66,
  /** P4-055: a longer arm is tried too: against a wall the threat and the rat only fit one frame from further along it. */
  arms: [0.66, 1.0, 1.2, 1.5],
  /**
   * P4-055 attempt 3: when the best spot still has a near face past `faceFrom` (a slot along a wall: the kitchen trash bin),
   * the solve runs again with these longer arms and higher elevations too: back and up, out of the corridor, where the wall
   * runs off to the side and the rat and the man share the frame. Only then, so every other hide keeps its view.
   */
  outArms: [1.75, 2.0],
  /** P4-075: and with no spot at all that frames the threat whole, these (further back along the wall). */
  farArms: [1.75, 2.5, 3.0, 3.5],
  farElev: [0.16, 0.34, 0.55, 0.8, 1.05],
  /** The far pass judges (casts) at most this many spots, best bound first. */
  farJudge: 40,
  /** The far pass judges wall faces on at most this many of its best spots (each costs up to 300 casts with its slides). */
  farWallTop: 10,
  /** The far pass runs when the best spot frames less than this of the threat (seen times fit). */
  farFrom: 0.98,
  outElev: [1.05],
  /** The near face share of the best spot that starts the pull out pass, and how much better (score) its spot must be. */
  outFrom: 0.2,
  outGain: 0.5,
  minArm: 0.3,
  shortArm: 0.6,
  /** Sphere radius the arm is swept with (the rig's: `CAMERA.probeRadius` in the open, `CAMERA.tight.radius` in a pocket) and the line test radius. */
  radius: 0.04,
  tightRadius: 0.022,
  /** Extra sphere radius (m) a plan's arm must have free. */
  margin: 0.015,
  lineRadius: 0.004,
  /** A camera spot within this horizontal distance (m) of the threat's feet is inside his legs: never used. */
  personClear: 0.6,
  /** P4-075: and a spot within this (m) of someone's feet costs `w.near` at most (his legs fill the frame's side). */
  personNear: 1.3,
  /** A person as a sight blocker: an upright cylinder this wide (radius, m) and tall over his feet. */
  personR: 0.25,
  /** A seated man (a bather on the bench): his knees and feet reach forward, so a wider cylinder. */
  sitR: 0.45,
  sitReach: 0.45,
  personH: 1.75,
  /** P4-075: a hunting cat as a box on screen: this wide (half, m) and tall. */
  catR: 0.3,
  catH: 0.35,
  /** Seconds between solves; the plan only changes when a new spot scores `keep` more (no dithering between two). */
  resolve: 0.25,
  resolveStill: 1.0,
  /** P4-055 attempt 3: the rat's feet moved this far (m) since the last solve: solve again (after `resolve` s). */
  feetMoved: 0.05,
  keep: 0.6,
  /**
   * P4-075: and this much more while the kept spot frames the threat whole: a new spot must be clearly better to be worth the
   * camera's way round (the umbrella stand: a swing from a 2.5 m spot to a 1.2 m one lost Mori for a second).
   */
  keepWhole: 1.0,
  /** The orbit yaw turns to the plan at most `rate` rad/s (eased with `tau`), never a snap. */
  rate: 2.4,
  tau: 0.2,
  /** The turn waits at most this long (s) for the arm to have room along the way round (the elevation catching up). */
  wait: 1.2,
  /** Transit heights (rad) and arms (m) tried for the way round to a new spot (lowest height, longest arm first). */
  transitElev: [0.34, 0.55, 0.8, 1.05],
  transitArm: [0.5, 0.36],
  /** The camera moves at most this fast (m/s) through free space while the peek is on (no pop as the rat slides in). */
  speed: 2.5,
  /** With no free way to its new spot the camera stays put (dithered) at most this long (s), then cuts there. */
  stay: 0.35,
  /** Stuck behind something on its way, the camera climbs over it, at most this high (m) over the pivot. */
  climb: 0.9,
  /** A turn this big (rad) with no clear way round either side is a cut instead (once per hide). */
  cutFrom: 0.6,
  /** A way round longer than this (rad) is a cut too; at most `maxCuts` cuts a hide, `cutGap` s apart. */
  swingMax: 2.2,
  maxCuts: 3,
  cutGap: 1.5,
  /** Seconds after look input before the peek steers the orbit again (the player looking round wins). */
  afterLook: 3.0,
  /** The view blend's time constant (s). */
  viewTau: 0.3,
  /** P4-075: the time constant (s) of the view's turn off the centred pair that the HUD asks for (`peekFrame` shift). */
  shiftTau: 0.25,
  /** P4-075 attempt 2: and this while the eased turn leaves the threat under the HUD and the wanted turn clears him. */
  shiftTauLate: 0.08,
  /**
   * P4-075 attempt 2: the live view has lost a threat (not whole, more than `badHud` of his box under the HUD, or the camera
   * within `nearCam` m of him): solve again at once and, when the camera is over `badCut.dist` m from the plan's spot, cut there
   * (at most `badCut.max` cuts a hide in all, `badCut.gap` s apart).
   */
  badHud: 0.002,
  nearCam: 1.2,
  badCut: { gap: 0.5, max: 4, dist: 1.0 },
  /**
   * P4-075: the first plan of a hide is cut to when the camera is further off it than this (orbit yaw rad, elevation rad, arm
   * m): framed from the first second.
   */
  firstCut: { yaw: 0.35, elev: 0.25, arm: 0.35 },
  /** P4-075: out of a hide with the camera further out than this (m), a cut back to the follow camera. */
  exitCutArm: 1.6,
  /**
   * P4-075: the HUD as the peek sees it, NDC boxes [x0, y0, x1, y1] (x right, y up) measured on the 1280 x 720 verify shots
   * with a little room: the objective card top left (with its hint line), the item chip and the cheese count top right, the
   * HIDING and HIDDEN badges bottom left, the subtitle box bottom middle (only while a line is up). Neither the rat's box nor
   * the threat's whole box may sit under any of them; the threat also not under the Leave prompt over the rat (`prompt`: half
   * width and height over the top of the rat's box). (Attempt 2's `safe` box only kept the rat clear.)
   */
  hud: {
    card: [-1, 0.54, -0.26, 1],
    chip: [0.68, 0.58, 1, 1],
    badges: [-1, -1, -0.67, -0.55],
    // (P4-075 attempt 2: 15 to 25 px of room round the measured box, x -0.61 to 0.61, top -0.72: a walking man's eased
    // frame came 1 px under it.)
    subtitle: [-0.66, -1, 0.66, -0.65],
  },
  prompt: { w: 0.17, h: 0.16 },
  /** The rat's box stays this far in from the frame's sides and top and bottom (NDC; camera_tight: 10% of the width of its drawn box). */
  ratEdge: { x: 0.75, y: 0.86 },
  /** The threat's whole box stays inside this (NDC). */
  threatEdge: 0.95,
  /** The solver searches the view of at most this many spots per solve (best first, lazily). */
  searchTop: 60,
  /** How much more the rat's box lost to the edges or the HUD weighs than the threat's in the view's search. */
  ratFirst: 50,
  /**
   * And the threat's share under the HUD on top of its loss: a man too tall for the frame goes out past its edge rather than
   * under the mission card (rk_dish_rack: the cook's head under the card).
   */
  hudFirst: 2,
  /** A threat within this (m) of the rat stands at it: the Leave prompt over the rat is not kept off him. */
  promptNear: 1.0,
  /** The middle of the rat and the threat goes this far under the frame's middle (NDC y): the top corners are HUD. */
  aimY: -0.06,
  /** The rat's box is the body centre plus `ratR` m each way (the drawn body and tail are some 0.4 m long). */
  ratR: 0.2,
  /**
   * P4-075: the rat's box as the frame judges it: the corners of a footprint this far (m) each way round the body centre, from
   * the feet to 0.15 m up (its facing is not known here; the drawn body and tail fit inside it from most sides).
   */
  ratFoot: 0.15,
  /** A target with its aim point inside this (NDC) of the view counts as in frame; past it the fit falls off over `fitSoft`. */
  fitH: 0.9,
  fitV: 0.8,
  fitSoft: 0.15,
  /**
   * Wall faces (P4-055 attempt 2): the share of a 5 x 3 grid of view rays that hit something (not the floor) closer than the
   * rat plus `wallNear` m. Past `wallFrom` the spot loses `w.wall` for every (`wallFull` - `wallFrom`) of share (a shutter or a
   * bin filling half the frame); judged lazily on the best spots of a solve, at most `wallTop` (15 casts each).
   */
  wallNear: 0.35,
  wallFrom: 0.25,
  wallFull: 0.75,
  wallTop: 40,
  /**
   * P4-055 attempt 2: with a wall face past `wallFrom`, the view may also slide sideways off its usual turn by these shares of
   * the horizontal half field (`peekFrame` `bias`), away from the wall, as far as the rat stays in the safe box and the target
   * stays in frame; each unit of slide costs `w.bias`. The rig eases to the plan's slide (`viewTau`).
   */
  biases: [0, -0.3, 0.3, -0.6, 0.6, -0.9, 0.9],
  /**
   * P4-055 attempt 3: a near face (`faceShare`): the share of a 9 x 3 grid of view rays that hit something (not the floor)
   * closer than `faceK` of the rat's distance (at least `faceMin` m): a wall or a bin side between the lens and the rat, not the
   * room round and behind it. Past `faceFrom` the spot loses `w.face` for every 0.1 of share (the kitchen trash bin: the south
   * wall filled half the frame from along it). Judged with the wall share, on the same spots.
   */
  faceK: 0.6,
  faceMin: 0.3,
  faceFrom: 0.3,
  /** Heights (m over his feet) seen on a human: shoes (all a pocket under a fridge shows), shins, belt, shoulders. On the way out: the floor and a rat's height. */
  humanHeights: [0.06, 0.35, 0.95, 1.45],
  exitHeights: [0.04, 0.2],
  /** The way out: the longest clear level direction from the spot (m), framed at most `exitDist` m away. */
  exitLook: 2.0,
  exitDist: 1.4,
  /** The mouth of a pocket (`mouthOf`): searched this far (m) out along the way out. */
  mouthMax: 0.45,
  /** When nothing of the target shows from round the spot, the arm may swing round a point this far (m) out along the way out. */
  stepOut: 0.35,
  /** P4-055 attempt 2: and still nothing in frame, round a point this far (m) to either side of the spot (square to the way out). */
  sideOut: 0.3,
  /** Score weights. */
  w: {
    target: 2.5,
    /** The rat seen (times `ratSeenShare`: 1 with the line to its body clear, a part when only some of it shows). */
    rat: 0.8,
    /**
     * P4-076: none of the rat seen (`ratSeenShare` 0: it is a dithered blob through whatever hides it). At the kitchen trash
     * bin a spot behind the dish rack's towel framed the cook a little better and won with the rat a blob under the towel.
     */
    ratHidden: 1.2,
    arm: 0.4,
    turn: 0.35,
    elev: 0.25,
    exit: 0.4,
    roof: 1.5,
    crowd: 0.6,
    /** The rat near the middle of the frame (1 at the centre, 0 at the safe box's side). */
    centre: 0.8,
    wall: 2.0,
    /** Per metre of arm past `arm`: the longer arms are for fitting a man along a wall, not for the open floor (the rat small). */
    long: 0.5,
    /** Out of a pocket (not `tight`), an arm cut short of `shortArm` m by clutter: the rig's own collision lifts and shortens it further there (a top down close up under the den bench). */
    short: 1.0,
    bias: 0.3,
    face: 1.5,
    /** P4-075: the threat's whole box on screen and off the HUD (fit past `wholeFit`), times the share of him seen. */
    whole: 1.5,
    /** P4-075: per metre of arm past 1.5 m (the far pass's arms: only tried when nothing nearer frames the threat whole). */
    longFar: 0.2,
    /** P4-075: per share of the threat's box under the HUD. */
    hud: 2.0,
    /** P4-075: a spot at `personClear` from someone's feet (less further off, none past `personNear`). */
    near: 1.0,
  },
  wholeFit: 0.98,
  /** P4-076: points round the rat's body (m off its centre) judged when the line to the centre is blocked (`ratSeenShare`). */
  ratPts: [[0.07, 0.02, 0], [-0.07, 0.02, 0], [0, 0.02, 0.07], [0, 0.02, -0.07], [0, 0.07, 0]] as ReadonlyArray<readonly [number, number, number]>,
  /** P4-076: the most a partly seen rat counts (its centre hidden). */
  ratPart: 0.6,
  /** P4-075: the share of the target's value a spot gets for him in frame with none of his heights seen (the rest: seen). */
  inFrame: 0.4,
  /** A camera spot with world within this (m) is crowded (`w.crowd` off its score). */
  crowd: 0.12,
  /** A ceiling within this (m) over a camera spot marks it as inside a pocket (`w.roof` off its score). */
  roof: 0.3,
} as const;

/** Something the view must show next to the rat: its feet (world m) and the heights over them to see. */
export interface PeekTarget {
  x: number;
  y: number;
  z: number;
  heights: readonly number[];
  /** `threat`: a human or a hunting cat; `exit`: the way out of the spot; `focus` (P4-067 hook): a fight rival or anything else. */
  kind: 'threat' | 'exit' | 'focus';
  /** For the way out: the level direction out of the spot (unit x, z) and how far it is open (m). */
  dir?: { x: number; z: number };
  open?: number;
}

export interface PeekWorld extends CameraProbe {
  /** True when a drawn mesh (no collider: umbrellas, signs, cloth) crosses the segment. Optional. */
  drawnBlocked?(a: V3, b: V3): boolean;
}

export interface PeekQuery {
  /** The orbit pivot (where the arm starts). */
  pivot: V3;
  /** The rat's body centre (what must be seen). */
  rat: V3;
  target: PeekTarget;
  /** Optional second target worth a little (the way out while a threat is framed). */
  second?: PeekTarget | null;
  /** The orbit yaw now (continuity) and the half fields of view (rad). */
  yaw: number;
  /** The last plan's yaw: its spots score `PEEK.keep` more, so the plan only moves for a clearly better spot. */
  prefer?: number | null;
  halfH: number;
  halfV: number;
  /** The way out of the spot (unit x, z): the yaws along the wall square to it are tried too. */
  wallOut?: { x: number; z: number } | null;
  /** Feet of other humans near the rat: no camera spot in their legs. */
  people?: ReadonlyArray<V3 & { r?: number }> | null;
  /** Debug (`region('peekTrace')`): every spot judged is pushed here (score -9: the camera sphere there touches the world). */
  trace?: PeekPlan[];
  /** In a tight pocket: only the low elevations, a short arm. */
  tight?: boolean;
  /** The arm to try (m); default PEEK.arm. */
  arm?: number;
  /** P4-075: a subtitle line is up (its box is HUD the frame keeps clear). */
  subtitle?: boolean;
  /** P4-075: no far pass here (the rig runs `solvePeekFar` on the next step: a solve's cost split over two frames). */
  noFar?: boolean;
  /** P4-075: the plan kept now came from the far pass (it is run again, so that plan is judged with its keep bonus). */
  keepFar?: boolean;
}

export interface PeekPlan {
  yaw: number;
  elev: number;
  arm: number;
  score: number;
  /** Share of the target's heights seen, the rat seen, and whether the target fits in the frame beside the rat. */
  seen: number;
  rat: boolean;
  fit: number;
  /** The camera spot this plan was judged at. */
  cam: V3;
  /** P4-055 attempt 2: the peek's view from there (`peekFrame`), the rat's place across the frame (NDC x), the wall face share (`wallShare`, top spots only). */
  view?: { yaw: number; pitch: number };
  ratX?: number;
  wall?: number;
  /** The sideways slide of the view (shares of the horizontal half field) picked against a wall face (`PEEK.biases`). */
  bias?: number;
  /** P4-055 attempt 3: the near face share of the view (`faceShare`, top spots with a wall face only). */
  face?: number;
  /** P4-055 attempt 3: picked by the pull out pass (`PEEK.outArms`). */
  out?: boolean;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Unit vector pivot to camera for an orbit (same as cameraRig `armDirection`). */
function arm(yaw: number, pitch: number): V3 {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

/** The segment a to b is free of colliders (thin line sweep) and drawn meshes, leaving `endGap` m at b out. */
export function lineClear(w: PeekWorld, a: V3, b: V3, endGap = 0.03): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  if (len <= endGap + 1e-3) return true;
  const L = len - endGap;
  const hit = w.castSphere(a, { x: dx / len, y: dy / len, z: dz / len }, L, PEEK.lineRadius);
  if (hit !== null) return false;
  if (w.drawnBlocked) {
    const k = L / len;
    if (w.drawnBlocked(a, { x: a.x + dx * k, y: a.y + dy * k, z: a.z + dz * k })) return false;
  }
  return true;
}

/** Yaw and pitch (three camera convention: a camera with Euler YXZ (pitch, yaw, 0) looks along this) from `a` toward `b`. */
export function lookAngles(a: V3, b: V3): { yaw: number; pitch: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  return {
    yaw: Math.atan2(-dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}

/**
 * Where `p` lands in the frame of a camera at `cam` looking along (yaw, pitch) (`lookAngles` convention, Euler YXZ), in NDC
 * for half fields `halfH`, `halfV` (|x|, |y| <= 1 is in frame); `front` false when it is behind the camera.
 */
export function viewNdc(cam: V3, yaw: number, pitch: number, p: V3, halfH: number, halfV: number): { x: number; y: number; front: boolean; depth: number } {
  const dx = p.x - cam.x;
  const dy = p.y - cam.y;
  const dz = p.z - cam.z;
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const f = -sy * cp * dx + sp * dy - cy * cp * dz;
  const r = cy * dx - sy * dz;
  const u = sy * sp * dx + cp * dy + cy * sp * dz;
  if (f < 1e-3) return { x: Math.sign(r) * 9, y: Math.sign(u) * 9, front: false, depth: f };
  return { x: r / f / Math.tan(halfH), y: u / f / Math.tan(halfV), front: true, depth: f };
}

const fitOf = (n: { x: number; y: number; front: boolean } | null): number =>
  !n || !n.front ? 0 : clamp01(1 - Math.max(0, Math.abs(n.x) - PEEK.fitH) / PEEK.fitSoft) * clamp01(1 - Math.max(0, Math.abs(n.y) - PEEK.fitV) / PEEK.fitSoft);

/** P4-075: a box on screen in NDC (x right, y up; the frame is -1 to 1). */
export interface NdcBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const boxOf = (b: readonly [number, number, number, number]): NdcBox => ({ x0: b[0], y0: b[1], x1: b[2], y1: b[3] });
const HUD_BOXES = [boxOf(PEEK.hud.card), boxOf(PEEK.hud.chip), boxOf(PEEK.hud.badges)];
const HUD_SUB = [...HUD_BOXES, boxOf(PEEK.hud.subtitle)];

/** P4-075 debug (`region('peekHudOff')`, camera_tight's negative control): the peek ignores the HUD. */
export const peekDebug = { hudOff: false, threatOff: false };

/** The HUD boxes the peek keeps the rat and the threat off (`PEEK.hud`; the subtitle box only while a line is up). */
export function peekHud(subtitle = false): readonly NdcBox[] {
  if (peekDebug.hudOff) return [];
  return subtitle ? HUD_SUB : HUD_BOXES;
}

const overlapArea = (a: NdcBox, b: NdcBox): number => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/**
 * P4-075: how much of box `b` is lost (0 none, 1 all, a little more the further out it is): the share outside `edge` (x, y
 * half sizes round the middle) plus the share under each of `rects`. A point (a zero box) counts as a tiny box.
 */
export function boxLoss(b: NdcBox, ex: number, ey: number, rects: readonly NdcBox[]): number {
  const w = Math.max(b.x1 - b.x0, 1e-4);
  const h = Math.max(b.y1 - b.y0, 1e-4);
  const box = { x0: b.x0, y0: b.y0, x1: b.x0 + w, y1: b.y0 + h };
  const area = w * h;
  let lost = 1 - overlapArea(box, { x0: -ex, y0: -ey, x1: ex, y1: ey }) / area;
  for (const r of rects) lost += overlapArea(box, r) / area;
  // Past the edge: how far its middle is out, so a search still moves a box that is all out of frame toward it.
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;
  const out = Math.max(0, Math.abs(cx) - ex) + Math.max(0, Math.abs(cy) - ey);
  return Math.min(1, lost) + 0.5 * out;
}

/** P4-075: the share of box `b` under `rects` (a HUD element over the threat counts more than the frame's edge cutting him). */
export function hudShare(b: NdcBox, rects: readonly NdcBox[]): number {
  const w = Math.max(b.x1 - b.x0, 1e-4);
  const h = Math.max(b.y1 - b.y0, 1e-4);
  const box = { x0: b.x0, y0: b.y0, x1: b.x0 + w, y1: b.y0 + h };
  let n = 0;
  for (const r of rects) n += overlapArea(box, r) / (w * h);
  return Math.min(1, n);
}

/** A target's upright box (half width, height, m): a human `personR` by `personH`, a cat `catR` by `catH`, the way out 0.1 by 0.2. */
function targetSize(t: PeekTarget): { r: number; h: number } {
  if (t.kind === 'exit') return { r: 0.1, h: 0.2 };
  return Math.max(...t.heights) < 0.5 ? { r: PEEK.catR, h: PEEK.catH } : { r: PEEK.personR, h: PEEK.personH };
}

const isTarget = (t: V3 | PeekTarget): t is PeekTarget => 'heights' in t;

/** An angular box seen from `cam` round the view `base`: t0..t1 rad right of it, p0..p1 rad up from it. */
interface AngBox {
  t0: number;
  t1: number;
  p0: number;
  p1: number;
}

function angOf(cam: V3, base: { yaw: number; pitch: number }, pts: readonly V3[]): AngBox | null {
  const b = { t0: Infinity, t1: -Infinity, p0: Infinity, p1: -Infinity };
  for (const q of pts) {
    const a = lookAngles(cam, q);
    const t = wrap(base.yaw - a.yaw);
    // Behind the camera (or nearly): no box on screen.
    if (Math.abs(t) > 1.4) return null;
    const p = a.pitch - base.pitch;
    b.t0 = Math.min(b.t0, t);
    b.t1 = Math.max(b.t1, t);
    b.p0 = Math.min(b.p0, p);
    b.p1 = Math.max(b.p1, p);
  }
  return b;
}

/** The NDC box of an angular box with the view turned `dt` right and `dp` up of its base. */
function ndcOf(a: AngBox, dt: number, dp: number, tH: number, tV: number): NdcBox {
  const c = (v: number): number => Math.max(-1.45, Math.min(1.45, v));
  return { x0: Math.tan(c(a.t0 - dt)) / tH, x1: Math.tan(c(a.t1 - dt)) / tH, y0: Math.tan(c(a.p0 - dp)) / tV, y1: Math.tan(c(a.p1 - dp)) / tV };
}

export interface PeekFrameResult {
  yaw: number;
  pitch: number;
  /** The rat's body centre and the target's aim point on screen (NDC, exact). */
  rat: { x: number; y: number };
  target: { x: number; y: number; front: boolean } | null;
  /** P4-075: the rat's box and the target's whole box on screen (NDC). */
  ratBox: NdcBox;
  targetBox: NdcBox | null;
  /** How much of the rat's box is lost to the frame's edges or the HUD (0 none), and how well the target's box fits (1 all). */
  ratLoss: number;
  fit: number;
  /** P4-075: the share of the target's box under the HUD (the Leave prompt included unless he stands at the rat). */
  hud?: number;
  /** The turn off the centred view the HUD asked for (rad: right, up) and the sideways slide (shares of the half field). */
  shift: { x: number; y: number };
  slid: number;
}

export interface PeekFrameOptions {
  /** The view slides sideways off a wall face by this share of the horizontal half field (yaw + bias * halfH). */
  bias?: number;
  /** A subtitle line is up: its box is HUD too. */
  subtitle?: boolean;
  /** Use this turn off the centred view (the rig's eased one) instead of searching for one. */
  shift?: { x: number; y: number } | null;
  /** A coarse search (the solver judges hundreds of spots). */
  coarse?: boolean;
  /** False: only the centred view, no search (the solver's first look at a spot; default true). */
  search?: boolean;
}

/**
 * The peek's view from `cam` (yaw, pitch as `lookAngles`): P4-075, the rat's box and the target's whole box (a man standing,
 * a cat, the way out) both on screen and off the HUD. The view first centres the pair (their middle a little under the
 * frame's middle, `PEEK.aimY`, slid sideways by `bias`); when that leaves a box under the HUD or past the edges
 * (`PEEK.ratEdge`, `threatEdge`, `PEEK.hud`, the Leave prompt over the rat) it turns to the nearest view that clears them,
 * the rat first. Without a target the rat is centred.
 */
export function peekFrame(cam: V3, rat: V3, target: V3 | PeekTarget | null, halfH: number, halfV: number, biasOrOpts: number | PeekFrameOptions = 0): PeekFrameResult {
  const o: PeekFrameOptions = typeof biasOrOpts === 'number' ? { bias: biasOrOpts } : biasOrOpts;
  // (Never more than 0.9 of the half field: the slides `PEEK.biases` offers.)
  const bias = Math.max(-0.9, Math.min(0.9, o.bias ?? 0));
  const tH = Math.tan(halfH);
  const tV = Math.tan(halfV);
  const rd = Math.max(0.05, Math.hypot(rat.x - cam.x, rat.y - cam.y, rat.z - cam.z));
  const aw = Math.atan(PEEK.ratR / rd);
  const ah = Math.atan((0.6 * PEEK.ratR) / rd);
  const exact = (yaw: number, pitch: number, ang: AngBox | null, ratAng: AngBox, dt: number, dp: number, loss: number, fit: number, shift: { x: number; y: number }, slid: number): PeekFrameResult => {
    const rn = viewNdc(cam, yaw, pitch, rat, halfH, halfV);
    const aim = target ? (isTarget(target) ? targetAim(target) : target) : null;
    return {
      yaw,
      pitch,
      rat: { x: rn.x, y: rn.y },
      target: aim ? viewNdc(cam, yaw, pitch, aim, halfH, halfV) : null,
      ratBox: ndcOf(ratAng, dt, dp, tH, tV),
      targetBox: ang ? ndcOf(ang, dt, dp, tH, tV) : null,
      ratLoss: loss,
      fit,
      shift,
      slid,
    };
  };
  const r = lookAngles(cam, rat);
  if (!target) {
    const ra = { t0: -aw, t1: aw, p0: -ah, p1: ah };
    return exact(r.yaw, r.pitch, null, ra, 0, 0, boxLoss(ndcOf(ra, 0, 0, tH, tV), PEEK.ratEdge.x, PEEK.ratEdge.y, peekHud(o.subtitle)), 0, { x: 0, y: 0 }, 0);
  }
  const aim = isTarget(target) ? targetAim(target) : target;
  const base = lookAngles(cam, { x: (rat.x + aim.x) / 2, y: (rat.y + aim.y) / 2, z: (rat.z + aim.z) / 2 });
  const ratC = angOf(cam, base, [rat]);
  const pts: V3[] = [];
  if (isTarget(target)) {
    const { r: tr, h } = targetSize(target);
    for (const dx of [-tr, tr]) for (const dz of [-tr, tr]) for (const dy of [0, h]) pts.push({ x: target.x + dx, y: target.y + dy, z: target.z + dz });
  } else pts.push(target);
  const ang = angOf(cam, base, pts);
  if (!ratC) {
    const ra = { t0: -aw, t1: aw, p0: -ah, p1: ah };
    return exact(r.yaw, r.pitch, null, ra, 0, 0, 1, 0, { x: 0, y: 0 }, 0);
  }
  // The rat's box: the corners of its footprint (`ratFoot` each way, from the feet to 0.15 m up), as seen from the camera (from
  // above, the near and far ends of the body and tail reach further down and up the frame than its height alone).
  const corners: V3[] = [];
  const F = PEEK.ratFoot;
  for (const dx of [-F, F]) for (const dz of [-F, F]) for (const dy of [-0.05, 0.1]) corners.push({ x: rat.x + dx, y: rat.y + dy, z: rat.z + dz });
  const ratAng: AngBox = angOf(cam, base, corners) ?? { t0: ratC.t0 - aw, t1: ratC.t1 + aw, p0: ratC.p0 - ah, p1: ratC.p1 + ah };
  // The centred view (the pair's middle at `aimY`, slid by `bias`); with the target behind the camera, the rat alone.
  const u = ang ? { t0: Math.min(ratAng.t0, ang.t0), t1: Math.max(ratAng.t1, ang.t1), p0: Math.min(ratAng.p0, ang.p0), p1: Math.max(ratAng.p1, ang.p1) } : ratAng;
  const dt0 = (u.t0 + u.t1) / 2 - bias * halfH;
  const dp0 = (u.p0 + u.p1) / 2 - Math.atan(PEEK.aimY * tV);
  const hud = peekHud(o.subtitle);
  const P = PEEK.prompt;
  // The Leave prompt over the rat is no HUD to keep a man off when he stands at the rat (a bather on the bench over it), nor
  // to keep the way out off (the floor out of a pocket lies right past the rat).
  const promptToo = !(isTarget(target) && target.kind === 'exit') && Math.hypot(aim.x - rat.x, aim.z - rat.z) > PEEK.promptNear;
  // The boxes are judged with an exact projection of their corners (the angular boxes above only centre the view: near the
  // frame's sides they are 0.1 to 0.2 off, enough to put a man's shoes under the HIDING badge).
  const rel = (q: readonly V3[]): Float64Array => {
    const a = new Float64Array(q.length * 3);
    q.forEach((v, i) => {
      a[i * 3] = v.x - cam.x;
      a[i * 3 + 1] = v.y - cam.y;
      a[i * 3 + 2] = v.z - cam.z;
    });
    return a;
  };
  const ratRel = rel(corners);
  const tgtRel = ang ? rel(pts) : null;
  const proj = (a: Float64Array, sy: number, cy: number, sp: number, cp: number): NdcBox | null => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < a.length; i += 3) {
      const dx = a[i] as number;
      const dy = a[i + 1] as number;
      const dz = a[i + 2] as number;
      const f = -sy * cp * dx + sp * dy - cy * cp * dz;
      if (f < 1e-3) return null;
      const x = (cy * dx - sy * dz) / f / tH;
      const y = (sy * sp * dx + cp * dy + cy * sp * dz) / f / tV;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    return { x0, y0, x1, y1 };
  };
  const OUT = { x0: 5, y0: 5, x1: 6, y1: 6 };
  const boxesAt = (dt: number, dp: number): { rb: NdcBox; tb: NdcBox | null } => {
    const yaw = base.yaw - dt;
    const pitch = base.pitch + dp;
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    return { rb: proj(ratRel, sy, cy, sp, cp) ?? OUT, tb: tgtRel ? (proj(tgtRel, sy, cy, sp, cp) ?? OUT) : null };
  };
  const cost = (dt: number, dp: number): { rat: number; tgt: number; hud: number } => {
    const { rb, tb } = boxesAt(dt, dp);
    const ratL = boxLoss(rb, PEEK.ratEdge.x, PEEK.ratEdge.y, hud);
    if (!tb) return { rat: ratL, tgt: 1, hud: 0 };
    const cx = (rb.x0 + rb.x1) / 2;
    const rects = promptToo ? [...hud, { x0: cx - P.w, x1: cx + P.w, y0: rb.y1, y1: rb.y1 + P.h }] : hud;
    return { rat: ratL, tgt: boxLoss(tb, PEEK.threatEdge, PEEK.threatEdge, rects), hud: hudShare(tb, rects) };
  };
  let sx = 0;
  let sy = 0;
  if (o.shift) {
    sx = o.shift.x;
    sy = o.shift.y;
  } else if (o.search !== false) {
    const c0 = cost(dt0, dp0);
    if (c0.rat > 1e-6 || c0.tgt > 1e-6 || c0.hud > 1e-6) {
      // The nearest turn that clears them. The rat's box comes first by far (`PEEK.ratFirst` times the target's loss): the
      // target is given up before the rat; each step off the centred view costs a little.
      const n = o.coarse ? 5 : 12;
      const m = o.coarse ? 4 : 9;
      const stepX = (0.8 * halfH) / n;
      const stepY = (0.6 * halfV) / m;
      let best = PEEK.ratFirst * c0.rat + c0.tgt + PEEK.hudFirst * c0.hud;
      for (let i = -n; i <= n; i++)
        for (let j = -m; j <= m; j++) {
          if (i === 0 && j === 0) continue;
          const c = cost(dt0 + i * stepX, dp0 + j * stepY);
          const v = PEEK.ratFirst * c.rat + c.tgt + PEEK.hudFirst * c.hud + 0.02 * (Math.abs(i) / n + Math.abs(j) / m);
          if (v < best - 1e-9) {
            best = v;
            sx = i * stepX;
            sy = j * stepY;
          }
        }
    }
  }
  const dt = dt0 + sx;
  const dp = dp0 + sy;
  const c = cost(dt, dp);
  const yaw = wrap(base.yaw - dt);
  const pitch = base.pitch + dp;
  // The slide actually made off the unslid centred view, in shares of the half field (under a tenth of the asked: none).
  let slid = bias !== 0 ? -(dt - (u.t0 + u.t1) / 2) / halfH : 0;
  if (bias !== 0 && Math.abs(slid) < 0.1 * Math.abs(bias)) slid = 0;
  const fin = boxesAt(dt, dp);
  return { ...exact(yaw, pitch, ang, ratAng, dt, dp, c.rat, ang ? clamp01(1 - c.tgt) : 0, { x: sx, y: sy }, slid), ratBox: fin.rb, targetBox: fin.tb, hud: ang ? c.hud : 0 };
}

/** The view direction of `peekFrame` (yaw, pitch). */
export function peekView(cam: V3, rat: V3, target: V3 | PeekTarget | null, halfH: number, halfV: number, bias: number | PeekFrameOptions = 0): { yaw: number; pitch: number } {
  const f = peekFrame(cam, rat, target, halfH, halfV, bias);
  return { yaw: f.yaw, pitch: f.pitch };
}

/** How well `target` (its whole box) fits in the peek's frame from `cam` beside the rat, off the HUD (0 none to 1 all). */
export function frameFit(cam: V3, rat: V3, target: V3 | PeekTarget, halfH: number, halfV: number, subtitle = false): number {
  return peekFrame(cam, rat, target, halfH, halfV, { subtitle }).fit;
}

/**
 * Share of the frame from `cam` (view yaw, pitch) that is a wall face close by: a 5 x 3 grid of rays out to the rat's distance
 * plus `PEEK.wallNear`, hits on the floor (under `floorY` + 3 cm) not counted. Drawn meshes count along the whole ray.
 */
export function wallShare(w: PeekWorld, cam: V3, yaw: number, pitch: number, rat: V3, floorY: number, halfH: number, halfV: number): number {
  return nearShare(w, cam, yaw, pitch, Math.max(0.6, Math.hypot(rat.x - cam.x, rat.y - cam.y, rat.z - cam.z) + PEEK.wallNear), floorY, halfH, halfV, [-0.8, -0.4, 0, 0.4, 0.8], [-0.6, 0, 0.6]);
}

/**
 * P4-076: `wallShare` on an even grid over the whole frame (cell centres, 16 x 9 by default): the share of the picture's area
 * that is a near wall (faces within the rat's distance plus `beyond` m), what a verifier reads off a still ("85% wall").
 * `wallShare`'s 5 x 3 grid weighs the middle (the rat's backdrop) more; the peek solver keeps it. The idle swing uses 8 x 5.
 */
export function wallArea(w: PeekWorld, cam: V3, yaw: number, pitch: number, rat: V3, floorY: number, halfH: number, halfV: number, beyond: number = PEEK.wallNear, nx = 16, ny = 9): number {
  const xs = Array.from({ length: nx }, (_, i) => -1 + (2 * (i + 0.5)) / nx);
  const ys = Array.from({ length: ny }, (_, i) => -1 + (2 * (i + 0.5)) / ny);
  return nearShare(w, cam, yaw, pitch, Math.max(0.3, Math.hypot(rat.x - cam.x, rat.y - cam.y, rat.z - cam.z) + beyond), floorY, halfH, halfV, xs, ys);
}

/** The share of view rays (NDC `xs` by `ys`) that hit something not on the floor within `near` m (drawn meshes too). */
function nearShare(w: PeekWorld, cam: V3, yaw: number, pitch: number, near: number, floorY: number, halfH: number, halfV: number, xs: readonly number[], ys: readonly number[]): number {
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const tH = Math.tan(halfH);
  const tV = Math.tan(halfV);
  let hits = 0;
  let n = 0;
  for (const ny of ys) {
    for (const nx of xs) {
      n++;
      // forward + right * x + up * y (camera axes as `viewNdc`).
      let dx = -sy * cp + cy * nx * tH + sy * sp * ny * tV;
      let dy = sp + cp * ny * tV;
      let dz = -cy * cp - sy * nx * tH + cy * sp * ny * tV;
      const L = Math.hypot(dx, dy, dz);
      dx /= L;
      dy /= L;
      dz /= L;
      const d = w.castSphere(cam, { x: dx, y: dy, z: dz }, near, PEEK.lineRadius);
      if (d !== null && cam.y + dy * d > floorY + 0.03) {
        hits++;
        continue;
      }
      const end = d ?? near;
      if (w.drawnBlocked?.(cam, { x: cam.x + dx * end, y: cam.y + dy * end, z: cam.z + dz * end })) hits++;
    }
  }
  return hits / n;
}

/**
 * P4-055 attempt 3: share of the frame from `cam` (view yaw, pitch) that is a near face: a 9 x 3 grid of rays, a hit (not on the
 * floor, under `floorY` + 3 cm) closer than `k` (default `PEEK.faceK`) of the rat's distance (at least `faceMin` m) counts. A wall the lens
 * runs along, a bin side in front of it; not the room round and behind the rat (that is `wallShare`'s wider net).
 */
export function faceShare(w: PeekWorld, cam: V3, yaw: number, pitch: number, rat: V3, floorY: number, halfH: number, halfV: number, k: number = PEEK.faceK): number {
  const near = Math.max(PEEK.faceMin, Math.hypot(rat.x - cam.x, rat.y - cam.y, rat.z - cam.z) * k);
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const tH = Math.tan(halfH);
  const tV = Math.tan(halfV);
  let hits = 0;
  let n = 0;
  for (const ny of [-0.6, 0, 0.6]) {
    for (let i = 0; i < 9; i++) {
      const nx = -0.88 + i * 0.22;
      n++;
      let dx = -sy * cp + cy * nx * tH + sy * sp * ny * tV;
      let dy = sp + cp * ny * tV;
      let dz = -cy * cp - sy * nx * tH + cy * sp * ny * tV;
      const L = Math.hypot(dx, dy, dz);
      dx /= L;
      dy /= L;
      dz /= L;
      const d = w.castSphere(cam, { x: dx, y: dy, z: dz }, near, PEEK.lineRadius);
      if (d !== null && cam.y + dy * d > floorY + 0.03) {
        hits++;
        continue;
      }
      const end = d ?? near;
      if (w.drawnBlocked?.(cam, { x: cam.x + dx * end, y: cam.y + dy * end, z: cam.z + dz * end })) hits++;
    }
  }
  return hits / n;
}

/** The point the view aims at on a target (the middle of its heights). */
export function targetAim(t: PeekTarget): V3 {
  const hs = t.heights;
  const h = hs.length ? (Math.min(...hs) + Math.max(...hs)) / 2 : 0;
  return { x: t.x, y: t.y + h, z: t.z };
}

/**
 * The way out of a spot: the longest clear level direction at rat height from `feet` (searched in 16 steps out to
 * `PEEK.exitLook`), framed `exitDist` m out (or less where it is shorter). Null when nothing is open at all.
 */
export function exitTarget(w: PeekWorld, feet: V3): PeekTarget | null {
  // At the crawling rat's height with a thin sphere: a 9 cm squeeze slot (the fridge's kickplate) must read as open.
  const o = { x: feet.x, y: feet.y + 0.045, z: feet.z };
  const lens: number[] = [];
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const hit = w.castSphere(o, { x: Math.sin(a), y: 0, z: Math.cos(a) }, PEEK.exitLook, 0.02);
    lens.push(hit === null ? PEEK.exitLook : hit);
  }
  // The middle of the widest opening: each direction counts its neighbours too.
  let best = -1;
  let bestK = 0;
  for (let k = 0; k < 16; k++) {
    const v = (lens[k] as number) + 0.5 * ((lens[(k + 15) % 16] as number) + (lens[(k + 1) % 16] as number));
    if (v > best + 1e-3) {
      best = v;
      bestK = k;
    }
  }
  const open = lens[bestK] as number;
  if (open < 0.25) return null;
  const a = (bestK / 16) * Math.PI * 2;
  const L = Math.min(PEEK.exitDist, open);
  return { x: feet.x + Math.sin(a) * L, y: feet.y, z: feet.z + Math.cos(a) * L, heights: PEEK.exitHeights, kind: 'exit', dir: { x: Math.sin(a), z: Math.cos(a) }, open };
}

/**
 * The peek's arm origin for a rat in a pocket (under a shutter, a machine, a bench): from the feet out along the way out
 * (`exit.dir`) to the first point with no ceiling within `PEEK.roof` (the mouth), at most `mouthMax` m and never past the open
 * length. The camera then swings round the mouth, out in the room, instead of round a pivot under the ceiling (a 9 cm slot
 * leaves an arm only along the slot). Returns the offset from the feet (x, z) and whether a ceiling is still over it.
 */
export function mouthOf(w: PeekWorld, feet: V3, exit: PeekTarget | null): { x: number; z: number; roofed: boolean } {
  const roofAt = (x: number, z: number): boolean => w.castSphere({ x, y: feet.y + 0.06, z }, { x: 0, y: 1, z: 0 }, PEEK.roof, PEEK.tightRadius) !== null;
  if (!roofAt(feet.x, feet.z) || !exit?.dir) return { x: 0, z: 0, roofed: roofAt(feet.x, feet.z) };
  const max = Math.min(PEEK.mouthMax, (exit.open ?? PEEK.mouthMax) - 0.05);
  for (let d = 0.05; d <= max + 1e-6; d += 0.05) {
    const x = exit.dir.x * d;
    const z = exit.dir.z * d;
    if (!roofAt(feet.x + x, feet.z + z)) return { x, z, roofed: false };
  }
  return { x: exit.dir.x * Math.max(0, max), z: exit.dir.z * Math.max(0, max), roofed: true };
}

/**
 * 1 when `cam` is right behind the rat as seen toward `aim` (both nearly on one line from the camera), 0 when they are more
 * than about 37 degrees apart. A roofed spot like that is the classic peek out of a pocket over the rat's back (under a fridge,
 * a vending machine): it keeps its score. A roofed spot looking along a slot at the rat's side does not.
 */
function behindRat(cam: V3, rat: V3, aim: V3): number {
  const ax = rat.x - cam.x;
  const ay = rat.y - cam.y;
  const az = rat.z - cam.z;
  const bx = aim.x - cam.x;
  const by = aim.y - cam.y;
  const bz = aim.z - cam.z;
  const c = (ax * bx + ay * by + az * bz) / Math.max(1e-6, Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz));
  return clamp01((c - 0.8) / 0.15);
}

/** Share of the target's heights seen from `cam` (lines clear of colliders and drawn meshes). */
function seenShare(w: PeekWorld, cam: V3, t: PeekTarget, people?: ReadonlyArray<V3 & { r?: number }> | null): number {
  if (!t.heights.length) return 0;
  let n = 0;
  for (const h of t.heights) {
    const p = { x: t.x, y: t.y + h, z: t.z };
    if (lineClear(w, cam, p, 0.05) && !peopleBlock(people, cam, p, t)) n++;
  }
  return n / t.heights.length;
}

/**
 * True when a person (a standing or seated human, as an upright cylinder `PEEK.personR` wide and `personH` tall over his
 * feet) other than `skip` crosses the segment a to b: humans have no collider the camera probe sees, and a bather on the
 * bench filled the hide view.
 */
export function peopleBlock(people: ReadonlyArray<V3 & { r?: number }> | null | undefined, a: V3, b: V3, skip?: V3): boolean {
  if (!people) return false;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L2 = dx * dx + dz * dz;
  for (const p of people) {
    if (skip && Math.hypot(p.x - skip.x, p.z - skip.z) < 0.05) continue;
    const t = L2 > 1e-9 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.z - a.z) * dz) / L2)) : 0;
    if (Math.hypot(a.x + dx * t - p.x, a.z + dz * t - p.z) > (p.r ?? PEEK.personR)) continue;
    const y = a.y + (b.y - a.y) * t;
    if (y > p.y && y < p.y + PEEK.personH) return true;
  }
  return false;
}

/**
 * The best camera spot round the rat for the peek view (or null when no spot has the minimum arm). Every orbit yaw
 * (`yawSteps` plus the current one and the last plan's) and elevation is swept from the pivot with the small sphere (so a
 * spot is never behind a wall from the pivot) and scored: the target's heights seen and in frame beside the rat (the rat
 * and both boxes off the HUD, `PEEK.hud`) count most, then the rat near the middle and seen, the arm, and small costs for turning, for height,
 * for long or cut short arms. The best spots then lose score for a close wall filling the view (`wallShare`).
 */
export function solvePeek(w: PeekWorld, q: PeekQuery): PeekPlan | null {
  const best = solveWith(w, q, q.arm !== undefined ? [q.arm] : PEEK.arms, q.tight ? PEEK.tightElev : PEEK.elev);
  if (peekNeedsFar(q, best)) return q.noFar ? best : solvePeekFar(w, q, best);
  // P4-055 attempt 3: a near face still in the best view: out of the corridor (`PEEK.outArms`, `outElev`).
  if (best && !q.tight && q.arm === undefined && (best.face ?? 0) > PEEK.outFrom) {
    const out = solveWith(w, q, [...PEEK.arms, ...PEEK.outArms], [...PEEK.elev, ...PEEK.outElev]);
    if (out && out.score > best.score + PEEK.outGain) return { ...out, out: true };
  }
  return best;
}

/**
 * P4-076: how much of the rat a spot sees: 1 with the line to its body clear; else the share of `PEEK.ratPts` (offsets round
 * the body, m) with a clear line, at most `PEEK.ratPart` (a rat seen past the edge of a clog or a towel is partly readable,
 * one behind it not at all).
 */
export function ratSeenShare(w: PeekWorld, cam: V3, rat: V3, people?: PeekQuery['people']): number {
  const clear = (p: V3): boolean => lineClear(w, cam, p) && !peopleBlock(people, cam, p);
  if (clear(rat)) return 1;
  let n = 0;
  for (const [dx, dy, dz] of PEEK.ratPts) if (clear({ x: rat.x + dx, y: rat.y + dy, z: rat.z + dz })) n++;
  return (PEEK.ratPart * n) / PEEK.ratPts.length;
}

/**
 * P4-075: no spot frames the threat whole (M09: Mori straight out of the shutter gap, 6 m off; the rat and he are 85 to 90
 * degrees apart from anywhere within 1.5 m): the far pass tries further back along the wall (`PEEK.farArms`), where they share
 * the frame. The M02 cook searching 1.7 m from the fridge: from 1.5 m he is too tall for the frame beside the rat. The far
 * pass also goes back and up out of a corridor (it replaces attempt 3's pull out pass then).
 */
export function peekNeedsFar(q: PeekQuery, best: PeekPlan | null): boolean {
  // (Also while the plan kept now came from it: its spot is judged again with its keep bonus, not dropped for a nearer one.)
  return !q.tight && q.arm === undefined && q.target.kind === 'threat' && (!best || best.seen * best.fit < PEEK.farFrom || !!q.keepFar);
}

/** The far pass (`peekNeedsFar`): its plan when it beats `best`, else `best`. The rig runs it a step after the main solve. */
export function solvePeekFar(w: PeekWorld, q: PeekQuery, best: PeekPlan | null): PeekPlan | null {
  // Only spots whose view frames him whole are judged further (the frame is pure math; the line casts are what cost).
  const far = solveWith(w, q, PEEK.farArms, PEEK.farElev, PEEK.wholeFit);
  return far && (!best || far.score > best.score + 0.1) ? { ...far, out: true } : best;
}

/** `needFit` (P4-075, the far pass): only spots with the full arm free whose searched view fits the target this well. */
function solveWith(w: PeekWorld, q: PeekQuery, arms: readonly number[], elevs: readonly number[], needFit?: number): PeekPlan | null {
  const yaws = [q.yaw];
  if (q.prefer !== undefined && q.prefer !== null) yaws.push(q.prefer);
  // Along the wall the spot is in (square to the way out, and a touch out from it): the spots that frame a man straight out.
  if (q.wallOut) {
    const o = Math.atan2(-q.wallOut.x, -q.wallOut.z);
    for (const side of [1, -1]) for (const d of [0, 0.06, 0.12]) yaws.push(wrap(o + side * (Math.PI / 2 - d)));
  }
  // P4-075: a fixed grid (not turned with the camera's yaw now): two solves of the same hide judge the same spots, so the
  // plan does not change only because the first solve's grid missed the spot the second one found (the umbrella stand).
  for (let k = 0; k < PEEK.yawSteps; k++) yaws.push(wrap((k * Math.PI * 2) / PEEK.yawSteps));
  const aim = targetAim(q.target);
  const aim2 = q.second ? targetAim(q.second) : null;
  let best: PeekPlan | null = null;
  const all: PeekPlan[] = [];
  const W = PEEK.w;
  const radius = q.tight ? PEEK.tightRadius : PEEK.radius;
  // The frame's part of a spot's score: the target seen and its whole box fitting off the HUD, the rat's box clear and not out
  // at the side, the keep bonus of the last plan.
  const frameTerms = (fr: { fit: number; hud?: number; ratLoss: number; rat: { x: number } }, seen: number, preferred: boolean): number => {
    const fit = fr.fit;
    const centre = clamp01(1 - 4 * fr.ratLoss) * clamp01((0.85 - Math.abs(fr.rat.x)) / 0.5);
    // P4-075: him in frame counts even where a counter hides his legs (the player sees his head and his torch), more so seen.
    const sv = PEEK.inFrame + (1 - PEEK.inFrame) * seen;
    let t = -W.hud * (fr.hud ?? 0) + W.target * sv * fit * fit + (q.target.kind === 'threat' && fit > PEEK.wholeFit ? W.whole * sv : 0) + W.centre * centre;
    if (preferred) t += PEEK.keep * Math.min(1, (seen * fit) / 0.6) + (q.target.kind === 'threat' && fit > PEEK.wholeFit ? PEEK.keepWhole : 0);
    return t;
  };
  const lazy = new Map<PeekPlan, { rest: number; preferred: boolean; searched: boolean }>();
  const judge = (yaw: number): void => {
    for (let i = 0; i < elevs.length; i++) {
      const elev = elevs[i] as number;
      const d = arm(yaw, elev);
      // A margin on the rig's sphere: the rig's yaw and pivot come within a few mm of the plan's, never exactly.
      const hit = w.castSphere(q.pivot, d, Math.max(...arms), radius + PEEK.margin);
      const room = hit === null ? Infinity : Math.max(0, hit - 0.01);
      for (const a of arms) {
        const len = Math.min(a, room);
        if (len < PEEK.minArm || (a > arms[0]! && room < a) || (needFit !== undefined && room < a)) continue;
        const cam = {
          x: q.pivot.x + d.x * len,
          y: q.pivot.y + d.y * len,
          z: q.pivot.z + d.z * len,
        };
        // (The far pass: a centred view that loses most of him is not searched at all.)
        const pre0 = needFit !== undefined ? peekFrame(cam, q.rat, q.target, q.halfH, q.halfV, { subtitle: q.subtitle, search: false }) : null;
        if (pre0 && pre0.fit < 0.5) continue;
        const pre = pre0 && (pre0.fit < needFit! || (pre0.hud ?? 0) > 0 || pre0.ratLoss > 0) ? peekFrame(cam, q.rat, q.target, q.halfH, q.halfV, { subtitle: q.subtitle, coarse: true }) : pre0;
        if (pre && pre.fit < needFit!) continue;
        if (q.target.kind !== 'exit' && Math.hypot(cam.x - q.target.x, cam.z - q.target.z) < PEEK.personClear && cam.y < q.target.y + 1.8) continue;
        if (q.people?.some((h) => Math.hypot(cam.x - h.x, cam.z - h.z) < PEEK.personClear + Math.max(0, (h.r ?? PEEK.personR) - PEEK.personR) && cam.y < h.y + 1.8)) continue;
        if (pre) cands.push({ yaw, elev, len, cam, pre });
        else judgeSpot(yaw, elev, len, cam, null);
      }
    }
  };
  /** The casts and the score of one spot (`pre`: its searched frame, the far pass). */
  const judgeSpot = (yaw: number, elev: number, len: number, cam: V3, pre: PeekFrameResult | null): void => {
    if (w.sphereTouchesWorld?.(cam, radius)) {
      q.trace?.push({ yaw, elev, arm: len, score: -9, seen: 0, rat: false, fit: 0, cam });
      return;
    }
    // A spot under a ceiling (in the pocket with the rat, under a shutter or a counter) sees little round it.
    const roofed = w.castSphere(cam, { x: 0, y: 1, z: 0 }, PEEK.roof, PEEK.tightRadius) !== null;
    const ratShare = ratSeenShare(w, cam, q.rat, q.people);
    const rat = ratShare >= 1;
    // A spot pressed into clutter (a bin, a box, a stand within `crowd` m) fills the frame edge with it.
    const crowded = !!w.sphereTouchesWorld?.(cam, PEEK.crowd);
    const seen = seenShare(w, cam, q.target, q.people);
    // P4-075: the target's whole box (a man standing) on screen off the HUD, beside the rat's box (`peekFrame`): first the
    // centred view only; the best spots then search for the view that clears the HUD (below, lazily).
    const fr = pre ?? peekFrame(cam, q.rat, q.target, q.halfH, q.halfV, { subtitle: q.subtitle, coarse: true, search: false });
    const fit = fr.fit;
    let score = W.rat * ratShare - (ratShare <= 0 ? W.ratHidden : 0) + W.arm * Math.min(1, len / PEEK.arm) - W.long * Math.min(Math.max(0, len - PEEK.arm), 1.5 - PEEK.arm) - W.longFar * Math.max(0, len - 1.5) - (q.tight ? 0 : W.short * clamp01((PEEK.shortArm - len) / 0.15)) - (W.turn * Math.abs(wrap(yaw - q.yaw))) / Math.PI - W.elev * elev - (crowded ? W.crowd : 0) - (roofed ? W.roof * (1 - behindRat(cam, q.rat, aim) * (seen > 0 ? 1 : 0)) : 0);
    if (q.second && aim2) score += W.exit * seenShare(w, cam, q.second) * fitOf(viewNdc(cam, fr.yaw, fr.pitch, aim2, q.halfH, q.halfV));
    // P4-075: a camera close by someone's legs (inside `PEEK.personNear`) fills a side of the frame with them (M26's attendant).
    for (const h of q.people ?? []) {
      const d = Math.hypot(cam.x - h.x, cam.z - h.z);
      if (d < PEEK.personNear && cam.y < h.y + 1.8) score -= (W.near * (PEEK.personNear - d)) / (PEEK.personNear - PEEK.personClear);
    }
    const preferred = q.prefer !== undefined && q.prefer !== null && Math.abs(wrap(yaw - q.prefer)) < 1e-3;
    const rest = score;
    score = rest + frameTerms(fr, seen, preferred);
    const plan: PeekPlan = { yaw, elev, arm: len, score, seen, rat, fit, cam, view: { yaw: fr.yaw, pitch: fr.pitch }, ratX: fr.rat.x };
    lazy.set(plan, { rest, preferred, searched: pre !== null });
    all.push(plan);
    if (!best || score > best.score + 1e-6) best = plan;
    q.trace?.push(plan);
  };
  // The far pass (P4-075): the spots are judged best first by a score with every cast at its best (the rat seen, the target
  // seen, no roof, no clutter, the way out seen), and only while that can still beat the best judged (the casts cost).
  const cands: Array<{ yaw: number; elev: number; len: number; cam: V3; pre: PeekFrameResult }> = [];
  for (const yaw of yaws) judge(yaw);
  if (cands.length) {
    const up = (c: (typeof cands)[number]): number =>
      W.rat + W.arm * Math.min(1, c.len / PEEK.arm) - W.long * Math.min(Math.max(0, c.len - PEEK.arm), 1.5 - PEEK.arm) - W.longFar * Math.max(0, c.len - 1.5) - (W.turn * Math.abs(wrap(c.yaw - q.yaw))) / Math.PI - W.elev * c.elev + (q.second ? W.exit : 0) + frameTerms(c.pre, 1, q.prefer !== undefined && q.prefer !== null && Math.abs(wrap(c.yaw - q.prefer)) < 1e-3);
    const order = cands.map((c) => ({ c, u: up(c) })).sort((a, b) => b.u - a.u);
    let n = 0;
    for (const { c, u } of order) {
      const b0 = best as PeekPlan | null;
      if ((b0 && u <= b0.score + 1e-6) || n++ >= PEEK.farJudge) break;
      judgeSpot(c.yaw, c.elev, c.len, c.cam, c.pre);
    }
  }
  // Refined round the best yaw (a quarter and an eighth of a step either way): along a wall a few degrees decide whether the
  // rat and a man straight out of the spot both fit one frame.
  const coarse = best as PeekPlan | null;
  if (coarse && needFit === undefined) for (const f of PEEK.refine) judge(wrap(coarse.yaw + (f * Math.PI * 2) / PEEK.yawSteps));
  // P4-075: the view search (off the HUD, the whole threat in) and the wall faces (P4-055 attempt 2: the best few spots lose
  // score for a close wall filling the frame, a shutter, a bin side, the rump in a duct; the plan turns or rises to a spot that
  // sees the room) are judged lazily, best bound first: a spot's score with a perfect frame and no wall bounds it, so once the
  // best judged spot beats the next bound the rest cannot win (searching every spot cost about 30 ms a solve). A searched
  // view can only lose score (the centred view's fit is no bound: it can show the man and lose the rat), a wall only takes
  // score off. At most `searchTop` views searched and `wallTop` (far pass `farWallTop`) spots judged for walls.
  // Judged in the order of the centred view's score (the search mostly only clears the HUD, so that is the likely order);
  // the bound still decides when to stop (the most any spot left could score).
  const perfect = { fit: 1, hud: 0, ratLoss: 0, rat: { x: 0 } };
  const order = all.map((p) => ({ p, up: (lazy.get(p)?.rest ?? p.score) + frameTerms(perfect, p.seen, lazy.get(p)?.preferred ?? false) })).sort((a, b) => b.p.score - a.p.score);
  const upLeft = new Float64Array(order.length + 1).fill(-Infinity);
  for (let i = order.length - 1; i >= 0; i--) upLeft[i] = Math.max(upLeft[i + 1] as number, (order[i] as { up: number }).up);
  const floorY = q.rat.y - 0.05;
  const fallback = best;
  best = null;
  let searched = 0;
  let walled = 0;
  const wallTop = needFit !== undefined ? PEEK.farWallTop : PEEK.wallTop;
  for (let i = 0; i < order.length; i++) {
    const { p } = order[i] as { p: PeekPlan; up: number };
    const b0 = best as PeekPlan | null;
    if (b0 && (upLeft[i] as number) <= b0.score + 1e-6) break;
    const L = lazy.get(p);
    if (L && !L.searched) {
      if (searched++ >= PEEK.searchTop) break;
      L.searched = true;
      const fr = peekFrame(p.cam, q.rat, q.target, q.halfH, q.halfV, { subtitle: q.subtitle, coarse: true });
      p.fit = fr.fit;
      p.view = { yaw: fr.yaw, pitch: fr.pitch };
      p.ratX = fr.rat.x;
      p.score = L.rest + frameTerms(fr, p.seen, L.preferred);
    }
    if (b0 && p.score <= b0.score + 1e-6) continue;
    if (walled++ >= wallTop) break;
    if (p.view) {
      // Linear past `wallFrom` with no cap: in a corridor every spot is walled, and the less walled (higher, further) wins.
      const cost = (share: number): number => W.wall * Math.max(0, (share - PEEK.wallFrom) / (PEEK.wallFull - PEEK.wallFrom));
      // P4-055 attempt 3: a near face past `faceFrom` (a wall the lens runs along) costs heavily: `w.face` per 0.1 of share.
      const faceCost = (share: number): number => (W.face * Math.max(0, share - PEEK.faceFrom)) / 0.1;
      const faceOf = (yaw: number, pitch: number, wall: number): number => (wall > PEEK.faceFrom - 0.05 ? faceShare(w, p.cam, yaw, pitch, q.rat, floorY, q.halfH, q.halfV) : 0);
      p.wall = wallShare(w, p.cam, p.view.yaw, p.view.pitch, q.rat, floorY, q.halfH, q.halfV);
      p.face = faceOf(p.view.yaw, p.view.pitch, p.wall);
      let lose = cost(p.wall) + faceCost(p.face);
      // Against a wall face, the view may slide sideways off it (`PEEK.biases`): the slide with the least wall and slide cost.
      if (p.wall > PEEK.wallFrom) {
        const tried: number[] = [];
        for (const b of PEEK.biases) {
          if (b === 0) continue;
          // P4-075: the slid view (centred with the slide, no search: cheap); a slide that loses any of the target or the rat,
          // or puts either under the HUD, is no slide.
          const f = peekFrame(p.cam, q.rat, q.target, q.halfH, q.halfV, { bias: b, subtitle: q.subtitle, search: false });
          if (f.fit < p.fit - 0.02 || f.ratLoss > 0.01 || (f.hud ?? 0) > 0.005) continue;
          // (Attempt 3: a slide cut short by the safe box counts too, once.)
          if (f.slid === 0 || tried.some((t) => Math.abs(t - f.slid) < 0.02)) continue;
          tried.push(f.slid);
          const share = wallShare(w, p.cam, f.yaw, f.pitch, q.rat, floorY, q.halfH, q.halfV);
          const face = faceOf(f.yaw, f.pitch, share);
          const l = cost(share) + faceCost(face) + W.bias * Math.abs(f.slid);
          if (l < lose - 1e-6) {
            lose = l;
            p.wall = share;
            p.face = face;
            p.bias = f.slid;
            p.view = { yaw: f.yaw, pitch: f.pitch };
            p.ratX = f.rat.x;
          }
        }
      }
      p.score -= lose;
    }
    if (!best || p.score > (best as PeekPlan).score + 1e-6) best = p;
  }
  return best ?? fallback;
}
