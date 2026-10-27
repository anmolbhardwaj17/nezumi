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
  /** A person as a sight blocker: an upright cylinder this wide (radius, m) and tall over his feet. */
  personR: 0.25,
  /** A seated man (a bather on the bench): his knees and feet reach forward, so a wider cylinder. */
  sitR: 0.45,
  sitReach: 0.45,
  personH: 1.75,
  /** Seconds between solves; the plan only changes when a new spot scores `keep` more (no dithering between two). */
  resolve: 0.25,
  resolveStill: 1.0,
  /** P4-055 attempt 3: the rat's feet moved this far (m) since the last solve: solve again (after `resolve` s). */
  feetMoved: 0.05,
  keep: 0.6,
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
  /**
   * P4-055 attempt 2: where the rat's box may sit in the peek's frame (NDC, x right, y up; the frame is -1 to 1). Never in the
   * outer 12% left and right, never over the bottom left HUD stack (the Leave prompt held at the edge, the HIDING badge, the eye,
   * to about 14% of the width) and never up under the top left objective card. The box is the body centre plus `ratR` m each
   * way (the drawn body and tail are some 0.4 m long). The view turns toward the target only as far as the rat's box stays
   * inside (`peekView`).
   */
  safe: { xL: -0.66, xR: 0.72, yTop: 0.45, yBot: -0.8 },
  ratR: 0.2,
  /** The view turns this share of the way from the rat toward the target (0 rat centred, 1 target centred) when both fit. */
  share: 0.5,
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
    rat: 0.8,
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
  },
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

/** The rat's box (its centre `n` plus `PEEK.ratR` m each way at its depth) is inside the safe box. */
function inSafe(n: { x: number; y: number; front: boolean; depth: number }, halfH: number, halfV: number): boolean {
  if (!n.front) return false;
  const hw = PEEK.ratR / n.depth / Math.tan(halfH);
  const hh = (0.6 * PEEK.ratR) / n.depth / Math.tan(halfV);
  const S = PEEK.safe;
  return n.x - hw >= S.xL && n.x + hw <= S.xR && n.y + hh <= S.yTop && n.y - hh >= S.yBot;
}

/**
 * The view direction from `cam` (yaw, pitch as `lookAngles`) that shows the rat and, as far as the rat allows, the target:
 * `PEEK.share` of the way from the rat toward the target, further only when the target would be out of frame, and never so
 * far that the rat leaves the safe box (`PEEK.safe`: clear of the frame's sides and of the HUD). Also returns where the rat and
 * the target land (NDC).
 */
export function peekFrame(
  cam: V3,
  rat: V3,
  target: V3 | null,
  halfH: number,
  halfV: number,
  bias = 0,
): { yaw: number; pitch: number; rat: { x: number; y: number }; target: { x: number; y: number; front: boolean } | null; slid: number } {
  const r = lookAngles(cam, rat);
  if (!target) return { yaw: r.yaw, pitch: r.pitch, rat: { x: 0, y: 0 }, target: null, slid: 0 };
  const t = lookAngles(cam, target);
  const dYaw = wrap(t.yaw - r.yaw);
  const dPitch = t.pitch - r.pitch;
  const at = (k: number): { yaw: number; pitch: number } => ({ yaw: wrap(r.yaw + dYaw * k), pitch: r.pitch + dPitch * k });
  const ratAt = (k: number): { x: number; y: number; front: boolean; depth: number } => {
    const v = at(k);
    return viewNdc(cam, v.yaw, v.pitch, rat, halfH, halfV);
  };
  // The furthest share toward the target with the rat still in the safe box (it is at the centre at 0).
  let lo = 0;
  let hi = 1;
  if (inSafe(ratAt(1), halfH, halfV)) lo = 1;
  else
    for (let i = 0; i < 14; i++) {
      const m = (lo + hi) / 2;
      if (inSafe(ratAt(m), halfH, halfV)) lo = m;
      else hi = m;
    }
  const tgtAt = (k: number): { x: number; y: number; front: boolean } => {
    const v = at(k);
    return viewNdc(cam, v.yaw, v.pitch, target, halfH, halfV);
  };
  const fits = (n: { x: number; y: number; front: boolean }): boolean => n.front && Math.abs(n.x) <= PEEK.fitH && Math.abs(n.y) <= PEEK.fitV;
  let k = Math.min(lo, PEEK.share);
  if (!fits(tgtAt(k))) {
    // Out of frame at the usual share: the least turn that brings it in (as far as the rat allows).
    let a = k;
    let b = lo;
    if (fits(tgtAt(b))) {
      for (let i = 0; i < 12; i++) {
        const m = (a + b) / 2;
        if (fits(tgtAt(m))) b = m;
        else a = m;
      }
    }
    k = b;
  }
  let v = at(k);
  // The sideways slide off a wall face (`PEEK.biases`): the asked share of the half field, else the most of it (attempt 3: a
  // bisection, was halving) that keeps the rat in the safe box and (when it was) the target in frame.
  let slid = 0;
  if (bias !== 0) {
    const inFrame = fits(tgtAt(k));
    const ok = (b: number): boolean => {
      const yaw = wrap(v.yaw + b * halfH);
      return inSafe(viewNdc(cam, yaw, v.pitch, rat, halfH, halfV), halfH, halfV) && (!inFrame || fits(viewNdc(cam, yaw, v.pitch, target, halfH, halfV)));
    };
    if (ok(bias)) slid = bias;
    else {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 10; i++) {
        const m = (lo + hi) / 2;
        if (ok(bias * m)) lo = m;
        else hi = m;
      }
      // Under a tenth of the asked slide is no slide.
      slid = lo >= 0.1 ? bias * lo : 0;
    }
    if (slid !== 0) v = { yaw: wrap(v.yaw + slid * halfH), pitch: v.pitch };
  }
  const rn = viewNdc(cam, v.yaw, v.pitch, rat, halfH, halfV);
  return { yaw: v.yaw, pitch: v.pitch, rat: { x: rn.x, y: rn.y }, target: viewNdc(cam, v.yaw, v.pitch, target, halfH, halfV), slid };
}

/** The view direction of `peekFrame` (yaw, pitch). */
export function peekView(cam: V3, rat: V3, target: V3 | null, halfH: number, halfV: number, bias = 0): { yaw: number; pitch: number } {
  const f = peekFrame(cam, rat, target, halfH, halfV, bias);
  return { yaw: f.yaw, pitch: f.pitch };
}

/**
 * How well `target` fits in the peek's frame from `cam` (0 none to 1 well inside): the view of `peekFrame` (the rat kept in the
 * safe box), the target's aim point within `fitH`/`fitV` of it, falling off over `fitSoft` past that.
 */
export function frameFit(cam: V3, rat: V3, target: V3, halfH: number, halfV: number): number {
  return fitOf(peekFrame(cam, rat, target, halfH, halfV).target);
}

/**
 * Share of the frame from `cam` (view yaw, pitch) that is a wall face close by: a 5 x 3 grid of rays out to the rat's distance
 * plus `PEEK.wallNear`, hits on the floor (under `floorY` + 3 cm) not counted. Drawn meshes count along the whole ray.
 */
export function wallShare(w: PeekWorld, cam: V3, yaw: number, pitch: number, rat: V3, floorY: number, halfH: number, halfV: number): number {
  const near = Math.max(0.6, Math.hypot(rat.x - cam.x, rat.y - cam.y, rat.z - cam.z) + PEEK.wallNear);
  const sy = Math.sin(yaw);
  const cy = Math.cos(yaw);
  const sp = Math.sin(pitch);
  const cp = Math.cos(pitch);
  const tH = Math.tan(halfH);
  const tV = Math.tan(halfV);
  let hits = 0;
  let n = 0;
  for (const ny of [-0.6, 0, 0.6]) {
    for (const nx of [-0.8, -0.4, 0, 0.4, 0.8]) {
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
 * kept in `PEEK.safe`) count most, then the rat near the middle and seen, the arm, and small costs for turning, for height,
 * for long or cut short arms. The best spots then lose score for a close wall filling the view (`wallShare`).
 */
export function solvePeek(w: PeekWorld, q: PeekQuery): PeekPlan | null {
  const best = solveWith(w, q, q.arm !== undefined ? [q.arm] : PEEK.arms, q.tight ? PEEK.tightElev : PEEK.elev);
  // P4-055 attempt 3: a near face still in the best view: out of the corridor (`PEEK.outArms`, `outElev`).
  if (best && !q.tight && q.arm === undefined && (best.face ?? 0) > PEEK.outFrom) {
    const out = solveWith(w, q, [...PEEK.arms, ...PEEK.outArms], [...PEEK.elev, ...PEEK.outElev]);
    if (out && out.score > best.score + PEEK.outGain) return { ...out, out: true };
  }
  return best;
}

function solveWith(w: PeekWorld, q: PeekQuery, arms: readonly number[], elevs: readonly number[]): PeekPlan | null {
  const yaws = [q.yaw];
  if (q.prefer !== undefined && q.prefer !== null) yaws.push(q.prefer);
  // Along the wall the spot is in (square to the way out, and a touch out from it): the spots that frame a man straight out.
  if (q.wallOut) {
    const o = Math.atan2(-q.wallOut.x, -q.wallOut.z);
    for (const side of [1, -1]) for (const d of [0, 0.06, 0.12]) yaws.push(wrap(o + side * (Math.PI / 2 - d)));
  }
  for (let k = 0; k < PEEK.yawSteps; k++) yaws.push(wrap(q.yaw + (k * Math.PI * 2) / PEEK.yawSteps + Math.PI / PEEK.yawSteps));
  const aim = targetAim(q.target);
  const aim2 = q.second ? targetAim(q.second) : null;
  let best: PeekPlan | null = null;
  const all: PeekPlan[] = [];
  const W = PEEK.w;
  const radius = q.tight ? PEEK.tightRadius : PEEK.radius;
  const judge = (yaw: number): void => {
    for (let i = 0; i < elevs.length; i++) {
      const elev = elevs[i] as number;
      const d = arm(yaw, elev);
      // A margin on the rig's sphere: the rig's yaw and pivot come within a few mm of the plan's, never exactly.
      const hit = w.castSphere(q.pivot, d, Math.max(...arms), radius + PEEK.margin);
      const room = hit === null ? Infinity : Math.max(0, hit - 0.01);
      for (const a of arms) {
        const len = Math.min(a, room);
        if (len < PEEK.minArm || (a > arms[0]! && room < a)) continue;
        const cam = {
          x: q.pivot.x + d.x * len,
          y: q.pivot.y + d.y * len,
          z: q.pivot.z + d.z * len,
        };
        if (w.sphereTouchesWorld?.(cam, radius)) {
          q.trace?.push({ yaw, elev, arm: len, score: -9, seen: 0, rat: false, fit: 0, cam });
          continue;
        }
        if (q.target.kind !== 'exit' && Math.hypot(cam.x - q.target.x, cam.z - q.target.z) < PEEK.personClear && cam.y < q.target.y + 1.8) continue;
        if (q.people?.some((h) => Math.hypot(cam.x - h.x, cam.z - h.z) < PEEK.personClear + Math.max(0, (h.r ?? PEEK.personR) - PEEK.personR) && cam.y < h.y + 1.8)) continue;
        // A spot under a ceiling (in the pocket with the rat, under a shutter or a counter) sees little round it.
        const roofed = w.castSphere(cam, { x: 0, y: 1, z: 0 }, PEEK.roof, PEEK.tightRadius) !== null;
        const rat = lineClear(w, cam, q.rat) && !peopleBlock(q.people, cam, q.rat);
        // A spot pressed into clutter (a bin, a box, a stand within `crowd` m) fills the frame edge with it.
        const crowded = !!w.sphereTouchesWorld?.(cam, PEEK.crowd);
        const seen = seenShare(w, cam, q.target, q.people);
        const fr = peekFrame(cam, q.rat, aim, q.halfH, q.halfV);
        const fit = fitOf(fr.target);
        // P4-055 attempt 2: the rat near the middle (the view turns less far off it toward the target).
        const centre = clamp01(1 - fr.rat.x / (fr.rat.x < 0 ? PEEK.safe.xL : PEEK.safe.xR) / 0.75);
        let score = W.target * seen * fit * fit + W.centre * centre + (rat ? W.rat : 0) + W.arm * Math.min(1, len / PEEK.arm) - W.long * Math.max(0, len - PEEK.arm) - (q.tight ? 0 : W.short * clamp01((PEEK.shortArm - len) / 0.15)) - (W.turn * Math.abs(wrap(yaw - q.yaw))) / Math.PI - W.elev * elev - (crowded ? W.crowd : 0) - (roofed ? W.roof * (1 - behindRat(cam, q.rat, aim) * (seen > 0 ? 1 : 0)) : 0);
        if (q.second && aim2) score += W.exit * seenShare(w, cam, q.second) * fitOf(viewNdc(cam, fr.yaw, fr.pitch, aim2, q.halfH, q.halfV));
        if (q.prefer !== undefined && q.prefer !== null && Math.abs(wrap(yaw - q.prefer)) < 1e-3) score += PEEK.keep * Math.min(1, (seen * fit) / 0.6);
        const plan: PeekPlan = { yaw, elev, arm: len, score, seen, rat, fit, cam, view: { yaw: fr.yaw, pitch: fr.pitch }, ratX: fr.rat.x };
        all.push(plan);
        if (!best || score > best.score + 1e-6) best = plan;
        q.trace?.push(plan);
      }
    }
  };
  for (const yaw of yaws) judge(yaw);
  // Refined round the best yaw (a quarter and an eighth of a step either way): along a wall a few degrees decide whether the
  // rat and a man straight out of the spot both fit one frame.
  const coarse = best as PeekPlan | null;
  if (coarse) for (const f of PEEK.refine) judge(wrap(coarse.yaw + (f * Math.PI * 2) / PEEK.yawSteps));
  // Wall faces (P4-055 attempt 2): the best few spots lose score for a close wall filling the frame (a shutter, a bin side,
  // the rump in a duct): the plan turns or rises to a spot that sees the room.
  all.sort((a, b) => b.score - a.score);
  const floorY = q.rat.y - 0.05;
  // Lazily, best first: a wall only ever takes score off, so once the best judged spot beats the next spot's raw score the
  // rest cannot win (at most `wallTop` spots judged, 15 casts each).
  best = null;
  for (let i = 0; i < Math.min(PEEK.wallTop, all.length); i++) {
    const p = all[i] as PeekPlan;
    if (best && best.score >= p.score) break;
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
          const f = peekFrame(p.cam, q.rat, aim, q.halfH, q.halfV, b);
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
    if (!best || p.score > best.score + 1e-6) best = p;
  }
  return best;
}
