/**
 * P5-029 the boss fight camera (Gonzo's arena): Haru, Gonzo and every grunt near Haru share the frame.
 *
 * Pure math, no three and no world: the rig (`cameraRig.ts`) owns the state and the probe; this module only scores views.
 *
 * Two levels:
 *  - The orbit plan (`solveBossOrbit`, a few times a second): the orbit yaw, elevation and arm (up to `BOSS_CAM.maxArm`)
 *    whose view, after the best small turn of the view (below), keeps every subject inside the safe box and off the HUD
 *    panels, with small costs for turning far from the yaw it has, a long arm and a steep or flat view. The pivot is biased
 *    toward the most dangerous foe (`bossShift`: a charging Gonzo, a grunt winding up). Arms the walls cut short count as cut.
 *  - The view turn (`fitBossView`, every step, from where the camera really is): the smallest yaw and pitch turn of the
 *    view that frames the subjects. The rig eases it in, so nothing ever cuts or snaps.
 *
 * A subject is a sphere (centre and radius) with a weight; `must` subjects (Haru, a charging Gonzo, the valve Haru turns)
 * count ten times. `hud` subjects (Haru and Gonzo) are kept off the HUD panels (`BOSS_CAM.hud`, NDC at 1280 x 720).
 */

export interface V3 {
  x: number;
  y: number;
  z: number;
}

export interface BossSubject extends V3 {
  id: string;
  /** Radius of the sphere round the centre (m). */
  r: number;
  /** Weight of being in frame (Haru and the danger are `must`). */
  w: number;
  must?: boolean;
  /** Kept off the HUD panels too (Haru and Gonzo). */
  hud?: boolean;
}

/** What the region hands the rig while a boss fight runs (Haru is added by the rig from its own feet). */
export interface BossFrameIn {
  /** Gonzo, the grunts near Haru, the look ahead point of a charge, the valve Haru turns. */
  subjects: BossSubject[];
  /** The most dangerous foe now (the pivot leans toward it), or null. */
  danger: V3 | null;
  /** The water's surface while Haru swims in it (the camera stays over it), else null. */
  swim?: number | null;
  /** P5-033: HUD panels up this frame besides `BOSS_CAM.hud` (a mission's step tracker, top left), NDC. */
  hud?: readonly NdcBox[];
  /** P6-033: the far pass's arms now, over `BOSS_CAM.farArms` (a fight on an open roof, a thing too big for those). */
  farArms?: readonly number[];
  /** P6-033: Haru's centre is held over this (NDC, down) instead of `BOSS_CAM.haruEdge`. */
  haruLow?: number;
  /** P6-033: a plan's camera stays out of this box on the floor plan (x, z m): the orbit's swing there runs through the sign. */
  avoid?: { x0: number; x1: number; z0: number; z1: number };
  /** P6-033: the most the rig's lift moves (rad/s). */
  liftRate?: number;
  /** P6-033: true cuts to the plan once, on the step it turns true: never for a swing, only on purpose (the letter's creak). */
  cut?: boolean;
}

export interface NdcBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const BOSS_CAM = {
  /** Arms tried (m), the longest the brief allows: 1.6. */
  arms: [1.0, 1.3, 1.6] as readonly number[],
  maxArm: 1.6,
  /**
   * Orbit elevations tried (rad): the camera stays over the ramps' and the walkway's 0.6 m faces (a low arm ran into them
   * and collapsed), looks down on the floor's red line, and still sees Gonzo standing on the walkway.
   */
  elevs: [0.45, 0.62, 0.8, 0.95] as readonly number[],
  /** Orbit yaws tried round the circle (plus the yaw it has and the yaws behind Haru toward the danger). */
  yawSteps: 16,
  /** Sim seconds between orbit solves. */
  every: 0.2,
  /** The orbit yaw turns toward the plan at up to `swingRate` rad/s, eased over `yawTau` s near it. */
  swingRate: 3.4,
  yawTau: 0.22,
  /** The boss framing's weight eases in and out over `tau` s. */
  tau: 0.3,
  /** The pivot leans `shift` of the way toward the danger, at most `maxShift` m. */
  shift: 0.45,
  maxShift: 0.55,
  /** Half size of the safe box (NDC) the plan keeps the subjects' spheres in, and the view turn's (a little wider). */
  box: 0.76,
  viewBox: 0.8,
  /** The view turn's limits (rad) and its ease (s). */
  maxYawOff: 0.6,
  maxPitchOff: 0.55,
  viewTau: 0.16,
  /** The view turn's ease while a subject is out of the frame at the turn it has (s). */
  viewTauOut: 0.07,
  /** P5-098: the most the eased view turn moves (rad/s, yaw and pitch each): no whip on a new plan (Haru's hold is apart). */
  turnRate: 3.0,
  /**
   * P7-392: the eased turn's pitch while a subject is out of the frame at the turn it has (rad/s): a valve that becomes a
   * must subject well under the frame (gonzo_cam phase 3, valve B at -1.7 NDC) is caught in time. Pitch only: the bots
   * steer by the view's yaw, so their paths do not move.
   */
  turnRateOut: 4.8,
  /**
   * P7-392: the most the boss view pitches (rad/s), the orbit under it and the eased turn together: an arm bump over an edge
   * (0.1 rad of elevation in one step) plus the turn's own step pitched it 0.159 rad. 6 rad/s is 0.1 rad a step, under
   * gonzo_cam's 0.12 rad snap limit; the turn takes the rest and eases it out. Haru's edge hold still wins.
   */
  pitchRate: 6.0,
  /** P5-098 attempt 2: the orbit elevation moves toward a new plan's at most this fast (rad/s): a plan's 0.95 to 0.45 swap pitched the view 0.15 rad in one step. */
  elevRate: 2.4,
  /**
   * P5-098 attempt 2: the camera moves at most this fast (m/s) in a boss fight, through free space with a clear line to the
   * pivot (else at once): a lean or arm cut as Haru drops off the walkway into the flood moved it 0.3 to 0.42 m in one step.
   */
  moveRate: 10,
  /**
   * P6-061: in a boss fight anything that comes between the camera and the pivot holds the arm where it is and is dithered (the
   * follow camera's thin hold, `CAMERA.thinOccluder`, for any thickness), while the camera's own spot stays free and its move
   * there passes through nothing (cameraRig). Why: the tank's 13 cm leg under the gallery crossed the arm by the ladder; the arm
   * closed in at its rate cap until it met the leg and then jumped 0.26 m to its near side in one step (shiro_cam snap).
   */
  holdThrough: true,
  /**
   * P6-061: a plan the orbit cannot swing to without running the camera into something solid (the tank, the long way round
   * the sign) costs this, judged at the camera's arm and elevation along the way (`swingStep` rad apart); the swing also stops
   * short of a solid rather than letting the arm cut in.
   */
  swingBlockCost: 1.5,
  swingStep: 0.12,
  /** P6-061: the most a bump, a slide or the stay put moves a boss camera from last step's spot (m; the snap check's limit is 0.25). */
  slideMax: 0.2,
  /** P6-036: the second cap of a boss camera's move (m a step) where the rate cap's spot is not free: just under the snap check's 0.25 m. */
  stepMax: 0.24,
  /** P6-061: the small orbit turns and dips (rad: yaw, elevation) a camera pushed into a post tries, nearest first, before the arm cuts in. */
  slide: [
    [0.03, 0],
    [-0.03, 0],
    [0, -0.03],
    [0.06, 0],
    [-0.06, 0],
    [0, -0.06],
    [0.1, 0],
    [-0.1, 0],
    [0.06, -0.06],
    [-0.06, -0.06],
  ] as ReadonlyArray<readonly [number, number]>,
  /** P5-098: a lean cut short by a wall eases back out over this (s) in a boss fight, never at once. */
  leanOut: 0.25,
  /** P5-098: a lean cut short eases in over this (s) while the eased pivot is still in free space. */
  leanIn: 0.08,
  /** No orbit swing for this long after look input (the player's look wins). */
  afterLook: 1.0,
  /** A new plan replaces the one it has only when it scores this much better. */
  keep: 0.1,
  /** The second pass (see `solveBossOrbit`): when the first plan's loss is over `farFrom`, the far arms (m) at `farCost` per m over `maxArm`, and the group's middle lean (at most `groupLean` m, `groupCost`). */
  farFrom: 0.05,
  farArms: [2.0, 2.4] as readonly number[],
  farCost: 0.3,
  groupLean: 1.6,
  groupCost: 0.05,
  /** Plan costs: per rad of turn from the yaw it has, per m of arm over the shortest, per rad of elevation off `elevBest`. */
  turnCost: 0.08,
  armCost: 0.08,
  elevCost: 0.12,
  elevBest: 0.62,
  /** P6-033: a plan's camera in the frame's `avoid` box. */
  avoidCost: 2,
  /** The view turn's cost per rad (a small turn wins among views that frame everything). */
  offCost: 0.04,
  /** Extra weight of the HUD overlap of a `hud` subject. */
  hudW: 2,
  /** The view turn judges each mover (not Haru) this far ahead (s, its eased velocity): the turn's ease lags no more. */
  viewLead: 0.14,
  /** The plan's arm is swept along its yaw and this far (rad) to each side: it holds while the orbit swings to it past a pillar. */
  clearSide: 0.1,
  /** The plan also frames each mover where it will be in this many seconds (its eased velocity), at half weight. */
  ahead: 0.35,
  /** Haru's centre is held inside this (NDC) whatever the eased view turn does. */
  haruEdge: 0.76,
  /** The most the rig's lift may raise the arm (rad) in a boss fight: a cut arm comes in instead of tipping the view down. */
  maxLift: 0.3,
  /**
   * P5-099 the boss lens: while a subject's centre sits past `wideBox` NDC at the plain lens (after the view turn), the lens
   * widens just enough to bring it to `wideBox`, never past the 68 degree cap (`CAMERA.fov.sprint`), in over `wideIn` s and
   * back over `wideOut` s.
   */
  wideBox: 0.84,
  wideIn: 0.05,
  wideOut: 0.6,
  /** The probe's safe box (NDC half size, `region('bossCam')`): gonzo_cam wants every actor's centre inside it. */
  probeSafe: 0.9,
  /** Swimming: the camera stays this far over the surface. */
  overWater: 0.15,
  /** Haru's sphere: `haruY` over the feet, radius `haruR`. */
  haruY: 0.05,
  haruR: 0.1,
  /**
   * The HUD panels a boss fight shows, NDC at 1280 x 720 (x right, y up): the boss bar (top middle), the gadget chip (top
   * right), the fight control strip (bottom right).
   */
  hud: [
    { x0: -0.42, y0: 0.79, x1: 0.42, y1: 0.97 },
    { x0: 0.5, y0: 0.64, x1: 0.98, y1: 0.81 },
    { x0: 0.57, y0: -0.96, x1: 0.98, y1: -0.16 },
  ] as readonly NdcBox[],
  /**
   * P5-033 (M40): the subtitle box (bottom middle, 780 x 84 px at 1280 x 720, a little margin): while a line is up the rig
   * adds it to `hud`, so Haru and Gonzo stay above it (gonzo_cam plays with subtitles off and never sees it).
   */
  subtitle: { x0: -0.64, y0: -1.0, x1: 0.64, y1: -0.66 } as NdcBox,
  /**
   * P5-033 (M40): a mission's step tracker (top left: the step, its hint, the optional's row; 16 to 450 px across, 16 to 212
   * px down at 1280 x 720), with a margin for his drawn body over his sphere (a roar rears him up). The region adds it
   * while a mission objective is up (gonzo_cam's staged fights have none).
   */
  tracker: { x0: -1.0, y0: 0.22, x1: -0.2, y1: 1.0 } as NdcBox,
} as const;

/**
 * P5-029 debug: `off` turns the boss framing off (the plain fight camera; region('bossCam', {off: true})). P5-098 attempt 2:
 * `raw` drops the boss fight's no ledge drop framing, elevation rate and move rate rules (the negative control of gonzo_cam's
 * staged drop leg: NEZUMI_QUERY=gonzoCamOnly=drop&gonzoCamRaw=1 must fail).
 */
export const bossCamDebug = { off: false, raw: false };

const wrap = (d: number): number => {
  let a = (d + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
};

/**
 * Camera space of a world point for a camera at `cam` with the view euler (YXZ) `yaw` (y) and `pitch` (x, up positive):
 * x right, y up, `depth` along the view. The same math as three's camera with that euler.
 */
export function viewPoint(cam: V3, yaw: number, pitch: number, p: V3): { x: number; y: number; depth: number } {
  const vx = p.x - cam.x;
  const vy = p.y - cam.y;
  const vz = p.z - cam.z;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = vx * cy - vz * sy;
  const z1 = vx * sy + vz * cy;
  const cx = Math.cos(pitch);
  const sx = Math.sin(pitch);
  const y2 = vy * cx + z1 * sx;
  const z2 = -vy * sx + z1 * cx;
  return { x: x1, y: y2, depth: -z2 };
}

/** The NDC box of a subject's sphere (null behind or at the camera). */
export function subjectBox(cam: V3, yaw: number, pitch: number, s: { x: number; y: number; z: number; r: number }, tanH: number, tanV: number): NdcBox | null {
  const v = viewPoint(cam, yaw, pitch, s);
  if (v.depth < 0.05) return null;
  const cx = v.x / (v.depth * tanH);
  const cy = v.y / (v.depth * tanV);
  const rx = s.r / (v.depth * tanH);
  const ry = s.r / (v.depth * tanV);
  return { x0: cx - rx, y0: cy - ry, x1: cx + rx, y1: cy + ry };
}

/** How far a box sticks out of the box of half size `b` (NDC, summed per side); 3 for one behind the camera. */
export function outside(box: NdcBox | null, b: number): number {
  if (!box) return 3;
  return Math.max(0, box.x1 - b) + Math.max(0, -b - box.x0) + Math.max(0, box.y1 - b) + Math.max(0, -b - box.y0);
}

/** The share of a box the HUD panels cover (0..1). */
export function hudCover(box: NdcBox | null, hud: readonly NdcBox[]): number {
  if (!box) return 0;
  const area = Math.max(1e-6, (box.x1 - box.x0) * (box.y1 - box.y0));
  let c = 0;
  for (const h of hud) {
    const ix = Math.min(box.x1, h.x1) - Math.max(box.x0, h.x0);
    const iy = Math.min(box.y1, h.y1) - Math.max(box.y0, h.y0);
    if (ix > 0 && iy > 0) c += (ix * iy) / area;
  }
  return Math.min(1, c);
}

export interface ViewFit {
  /** The view turn (rad): add to the view euler's y and x. */
  dy: number;
  dp: number;
  cost: number;
  /** Per subject, how far it sticks out of the box at the turn (0 inside). */
  out: number[];
  /** Per subject, the HUD share over it at the turn. */
  hud: number[];
}

const weightOf = (s: BossSubject): number => (s.must ? 10 * s.w : s.w);

function viewCost(cam: V3, yaw: number, pitch: number, subs: readonly BossSubject[], tanH: number, tanV: number, b: number, hud: readonly NdcBox[], outs?: number[], huds?: number[]): number {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cx = Math.cos(pitch);
  const sx = Math.sin(pitch);
  let c = 0;
  for (let i = 0; i < subs.length; i++) {
    const s = subs[i] as BossSubject;
    const vx = s.x - cam.x;
    const vy = s.y - cam.y;
    const vz = s.z - cam.z;
    const x1 = vx * cy - vz * sy;
    const z1 = vx * sy + vz * cy;
    const y2 = vy * cx + z1 * sx;
    const depth = vy * sx - z1 * cx;
    let box: NdcBox | null = null;
    if (depth >= 0.05) {
      const px = x1 / (depth * tanH);
      const py = y2 / (depth * tanV);
      const rx = s.r / (depth * tanH);
      const ry = s.r / (depth * tanV);
      box = { x0: px - rx, y0: py - ry, x1: px + rx, y1: py + ry };
    }
    const o = outside(box, b);
    const h = s.hud ? hudCover(box, hud) : 0;
    if (outs) outs[i] = o;
    if (huds) huds[i] = h;
    const w = weightOf(s);
    c += w * o + BOSS_CAM.hudW * w * h;
  }
  return c;
}

/**
 * The smallest turn of the view (yaw `dy`, pitch `dp`, within the limits) that keeps the subjects in the box of half size
 * `b` and the `hud` ones off the HUD: a coarse grid, then a finer one round its best (`fine` false: the coarse grid only).
 */
export function fitBossView(cam: V3, yaw: number, pitch: number, subs: readonly BossSubject[], tanH: number, tanV: number, o: { b?: number; maxYaw?: number; maxPitch?: number; fine?: boolean; hud?: readonly NdcBox[]; prefer?: { dy: number; dp: number } } = {}): ViewFit {
  const b = o.b ?? BOSS_CAM.viewBox;
  const my = o.maxYaw ?? BOSS_CAM.maxYawOff;
  const mp = o.maxPitch ?? BOSS_CAM.maxPitchOff;
  const hud = o.hud ?? BOSS_CAM.hud;
  const pref = o.prefer ?? { dy: 0, dp: 0 };
  const evalAt = (dy: number, dp: number): number => viewCost(cam, yaw + dy, pitch + dp, subs, tanH, tanV, b, hud) + BOSS_CAM.offCost * (Math.abs(dy - pref.dy) + Math.abs(dp - pref.dp) + 0.5 * (Math.abs(dy) + Math.abs(dp)));
  let best = { dy: pref.dy, dp: pref.dp, c: evalAt(pref.dy, pref.dp) };
  // Already framed at the turn it has: keep it (no hunting between equal views).
  if (best.c - BOSS_CAM.offCost * 0.5 * (Math.abs(pref.dy) + Math.abs(pref.dp)) > 1e-9) {
    const ny = o.fine === false ? 5 : 7;
    const np = o.fine === false ? 3 : 5;
    for (let i = -ny; i <= ny; i++) {
      for (let j = -np; j <= np; j++) {
        const dy = (i / ny) * my;
        const dp = (j / np) * mp;
        const c = evalAt(dy, dp);
        if (c < best.c - 1e-9) best = { dy, dp, c };
      }
    }
    if (o.fine !== false) {
      const sy = my / ny / 2;
      const sp = mp / np / 2;
      const c0 = { ...best };
      for (let i = -2; i <= 2; i++) {
        for (let j = -2; j <= 2; j++) {
          const dy = Math.max(-my, Math.min(my, c0.dy + (i / 2) * sy));
          const dp = Math.max(-mp, Math.min(mp, c0.dp + (j / 2) * sp));
          const c = evalAt(dy, dp);
          if (c < best.c - 1e-9) best = { dy, dp, c };
        }
      }
    }
  }
  const out: number[] = [];
  const hudArr: number[] = [];
  viewCost(cam, yaw + best.dy, pitch + best.dp, subs, tanH, tanV, b, hud, out, hudArr);
  return { dy: best.dy, dp: best.dp, cost: best.c, out, hud: hudArr };
}

/** The pivot's lean toward the danger (x, z m). */
export function bossShift(feet: V3, danger: V3 | null): { x: number; z: number } {
  if (!danger) return { x: 0, z: 0 };
  const dx = danger.x - feet.x;
  const dz = danger.z - feet.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-3) return { x: 0, z: 0 };
  const k = Math.min(BOSS_CAM.maxShift, d * BOSS_CAM.shift) / d;
  return { x: dx * k, z: dz * k };
}

export interface BossPlan {
  yaw: number;
  elev: number;
  arm: number;
  /** The pivot's lean from the feet (x, z m) the plan was judged with. */
  sx: number;
  sz: number;
  cost: number;
  /** How far the subjects stick out at the plan (summed, weighted), 0 when all are in the box. */
  loss: number;
}

export interface BossOrbitQuery {
  /** Haru's feet and the pivot's height over them. */
  feet: V3;
  pivotH: number;
  /**
   * The pivot leans tried (x, z m from the feet, each with a small cost): the lean toward the danger first; a group's middle
   * second (only tried when the first frames nothing whole: `BOSS_CAM.farFrom`).
   */
  leans: ReadonlyArray<{ x: number; z: number; cost: number }>;
  subjects: readonly BossSubject[];
  /** The orbit yaw it has now (the turn cost is from it) and the plan it keeps unless a better one turns up. */
  yaw: number;
  plan: BossPlan | null;
  /** Lens (vertical degrees) and aspect. */
  fov: number;
  aspect: number;
  /** View euler pitch over the elevation (`CAMERA.lookUp`): the view is `lookUp - elev`. */
  lookUp: number;
  /** The clear arm length from `pivot` along (yaw, elev) up to `max` (a sphere sweep). */
  clear: (pivot: V3, yaw: number, elev: number, max: number) => number;
  /** Swimming: the water's surface (the camera stays over it). */
  swim?: number | null;
  /** Yaws that must be tried besides the grid (behind Haru toward the danger). */
  extraYaws?: readonly number[];
  /** P5-033: the HUD panels to keep the `hud` subjects off (default `BOSS_CAM.hud`; the rig adds the subtitle box). */
  hud?: readonly NdcBox[];
  /** P6-033: the far pass's arms (default `BOSS_CAM.farArms`). */
  farArms?: readonly number[] | undefined;
  /** P6-033: a camera in this box costs `BOSS_CAM.avoidCost`. */
  avoid?: { x0: number; x1: number; z0: number; z1: number } | undefined;
  /** P6-061: true when the orbit's swing from where it is to this yaw would run the camera into something solid (costs `BOSS_CAM.swingBlockCost`). */
  swingBlocked?: ((yaw: number) => boolean) | undefined;
}

/**
 * The orbit (yaw, elevation, arm, pivot lean) that frames the subjects best (see the module comment). A first pass tries
 * the arms up to `maxArm` from the danger lean; only when nothing there frames every subject (`farFrom`) the group's middle
 * lean and the far arms (`farArms`, `farCost` per m over `maxArm`) are tried too (a summons spread round the arena).
 */
export function solveBossOrbit(q: BossOrbitQuery): BossPlan {
  const tanV = Math.tan((q.fov * Math.PI) / 360);
  const tanH = tanV * q.aspect;
  const minArm = Math.min(...BOSS_CAM.arms);
  const yaws: number[] = [q.yaw];
  if (q.plan) yaws.push(q.plan.yaw);
  for (const y of q.extraYaws ?? []) yaws.push(wrap(y));
  for (let i = 0; i < BOSS_CAM.yawSteps; i++) yaws.push(wrap(q.yaw + (i * Math.PI * 2) / BOSS_CAM.yawSteps));
  const clearCache = new Map<string, number>();
  const swingCache = new Map<string, boolean>();
  const farArms = q.farArms ?? BOSS_CAM.farArms;
  const farMax = Math.max(BOSS_CAM.maxArm, ...farArms);
  const judge = (lean: { x: number; z: number; cost: number }, yaw: number, elev: number, arm: number): BossPlan => {
    const pivot = { x: q.feet.x + lean.x, y: q.feet.y + q.pivotH, z: q.feet.z + lean.z };
    const max = arm > BOSS_CAM.maxArm + 1e-6 ? farMax : BOSS_CAM.maxArm;
    // P5-098: one sweep per (lean, yaw, elevation) out to the far arms' length serves both arm sets (the clear length up to
    // `max` is the same sweep cut at `max`): the far pass of a phase 2 summons cast every sweep twice.
    const key = `${lean.x.toFixed(3)},${lean.z.toFixed(3)}:${yaw.toFixed(4)}:${elev}`;
    let far = clearCache.get(key);
    if (far === undefined) {
      far = q.clear(pivot, yaw, elev, farMax);
      clearCache.set(key, far);
    }
    const clear = Math.min(far, max);
    const len = Math.max(0.05, Math.min(arm, clear - 0.03));
    const ce = Math.cos(elev);
    const cam = { x: pivot.x - Math.sin(yaw) * ce * len, y: pivot.y + Math.sin(elev) * len, z: pivot.z - Math.cos(yaw) * ce * len };
    const fit = fitBossView(cam, yaw + Math.PI, q.lookUp - elev, q.subjects, tanH, tanV, { b: BOSS_CAM.box, fine: false, ...(q.hud ? { hud: q.hud } : {}) });
    let cost = fit.cost;
    // A wall cut the arm: count it (the view is closer than planned, and the arm then hunts along the wall).
    if (len < arm - 0.05) cost += 1 + 2 * (arm - len);
    if (q.swim !== undefined && q.swim !== null && cam.y < q.swim + BOSS_CAM.overWater) cost += 5 * (q.swim + BOSS_CAM.overWater - cam.y);
    if (q.avoid && cam.x > q.avoid.x0 && cam.x < q.avoid.x1 && cam.z > q.avoid.z0 && cam.z < q.avoid.z1) cost += BOSS_CAM.avoidCost;
    if (q.swingBlocked) {
      const k = yaw.toFixed(4);
      let blocked = swingCache.get(k);
      if (blocked === undefined) {
        blocked = q.swingBlocked(yaw);
        swingCache.set(k, blocked);
      }
      if (blocked) cost += BOSS_CAM.swingBlockCost;
    }
    const loss = cost;
    cost += BOSS_CAM.turnCost * Math.abs(wrap(yaw - q.yaw)) + BOSS_CAM.armCost * (Math.min(arm, BOSS_CAM.maxArm) - minArm) + BOSS_CAM.farCost * Math.max(0, arm - BOSS_CAM.maxArm) + BOSS_CAM.elevCost * Math.abs(elev - BOSS_CAM.elevBest) + lean.cost;
    return { yaw, elev, arm, sx: lean.x, sz: lean.z, cost, loss };
  };
  let best: BossPlan | null = null;
  const pass = (leans: ReadonlyArray<{ x: number; z: number; cost: number }>, arms: readonly number[]): void => {
    for (const lean of leans) {
      for (const yaw of yaws) {
        for (const elev of BOSS_CAM.elevs) {
          for (const arm of arms) {
            const p = judge(lean, yaw, elev, arm);
            if (!best || p.cost < best.cost - 1e-9) best = p;
          }
        }
      }
    }
  };
  const first = q.leans.slice(0, 1);
  pass(first, BOSS_CAM.arms);
  if ((best as BossPlan | null) === null || (best as unknown as BossPlan).loss > BOSS_CAM.farFrom) {
    pass(q.leans.slice(1), BOSS_CAM.arms);
    pass(q.leans, farArms);
  }
  const b = best as unknown as BossPlan;
  // Keep the plan it has (judged again now) unless the best is clearly better: no hunting between two equal views.
  if (q.plan) {
    const kept = judge({ x: q.plan.sx, z: q.plan.sz, cost: 0 }, q.plan.yaw, q.plan.elev, q.plan.arm);
    if (kept.cost <= b.cost + BOSS_CAM.keep) return kept;
  }
  return b;
}

/** The group's middle lean: toward the mean of the subjects (Haru counted), at most `groupLean` m. */
export function groupLean(feet: V3, subjects: readonly BossSubject[]): { x: number; z: number } {
  if (subjects.length === 0) return { x: 0, z: 0 };
  let x = 0;
  let z = 0;
  for (const s of subjects) {
    x += s.x - feet.x;
    z += s.z - feet.z;
  }
  x /= subjects.length;
  z /= subjects.length;
  const d = Math.hypot(x, z);
  const k = d > BOSS_CAM.groupLean ? BOSS_CAM.groupLean / d : 1;
  return { x: x * k, z: z * k };
}

/** The yaw toward a point from the feet, as the orbit yaw that puts the camera behind the feet looking at it. */
export function yawToward(feet: V3, p: V3): number {
  return Math.atan2(p.x - feet.x, p.z - feet.z);
}
