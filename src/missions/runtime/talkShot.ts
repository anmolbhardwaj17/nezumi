import type { Vec3Tuple } from '../../core/events';
import { pairInFrame, screenOf, twoShotParams, twoShotPose, type ShotPose } from '../../hub/denHubLogic';

/**
 * P4-084: the talk two-shot of a mission talk objective (the end talks of M01, M02, M04, M16). The follow camera sits behind
 * Haru, so whoever he faces at the end of a job is hidden by his body or off frame. While a talk objective's line plays and
 * its speaker stands near (a `MissionDef.cast` rat), the camera cuts to a two-shot from the den hub's candidates
 * (`chooseTalkShot` over `twoShotParams`): Haru and the speaker side by side at about the same distance, both whole under
 * the objective card and over the subtitle box. Haru's own lines keep the shot of the last speaker. A line that starts while
 * Haru still walks, or before its speaker stands (a region load), is framed a few steps later. It lets go when the talk
 * objective ends, when Haru walks `walkOff` m (framed again once he stands), and at once when something else owns the
 * camera: a cutscene (left to it, never released under it), the hide peek or the fight framing.
 */
export const TALK_SHOT = {
  /** The speaker within this (m) of Haru's feet, else the follow camera stays. */
  reach: 3,
  /** Haru walks this far (m) from where the shot was cut: back to the follow camera. */
  walkOff: 0.25,
  /**
   * A line that starts while Haru still walks (the talk starts as he reaches the spot) is framed once he has stood still
   * (feet moved under `stillStep` m a step, P4-095: and no move stick held) for `stillSteps` steps, while the talk lasts.
   * P4-095: the guard also runs only while he stands; a walking Haru keeps the shot until the walk-off release.
   */
  stillStep: 0.004,
  stillSteps: 15,
  /**
   * A speaker not standing yet when the line starts (the talk starts on the step Haru arrives from a region load, the cast
   * stands a step later) is looked for again every step for this many steps.
   */
  findSteps: 90,
  /** Both rats inside this screen band (0..1 from the left), and from the top (under the card, over the subtitle box). */
  band: [0.08, 0.92] as const,
  vband: [0.25, 0.76] as const,
  /** The two-shot's side distance grows with the pair's distance past `pair` m (a hub pair stands about 0.5 m apart). */
  side: 0.6,
  pair: 0.8,
  /** `chooseTalkShot`: the balance a candidate gives up per place later in the hub's order. */
  orderCost: 0.002,
  /**
   * Attempt 2: each rat's drawn body (rump and tail included, `TalkShotHost.bodyPoints`) must sit this far (share of the
   * screen) inside the band: the tail sways and the speaker idles after the cut.
   */
  margin: 0.015,
  /**
   * A candidate whose nearer rat stands much closer to the lens than the other (balance: nearer over further distance) is
   * used only when no better balanced one is clear: a foreground rat twice the size of the speaker reads as a shoulder, not
   * a conversation.
   */
  minBalance: 0.6,
  /** With drawn bodies the hub's candidates are tried again this many times further out (side distance factors). */
  wider: [1.6, 2.2] as const,
  /** P6-017: a pair on floors further apart than this (m) is framed from halfway up, from further out (`gapWider`) so both fit the band. */
  floorGap: 0.25,
  gapWider: [2.8, 3.4] as const,
  /**
   * Other speaking rats within this (m) of the pair's middle (Kobu, pups, a second clan rat) are kept out from under the
   * subtitles and from in front of the pair (`othersClear`): M16's Kobu stood between the lens and the pair, under the box.
   */
  others: 2.5,
  /** The score a candidate gives up per other rat cut by the frame's edge (`otherClear` 'cut'). */
  cutCost: 0.3,
  /** The score a candidate gives up for a foreground thing over the whole frame (`TalkShotHost.blocked`'s share). */
  clutterCost: 1.5,
  /** The taller rat of the pair should be at least this share of the screen height; the score gives up `smallCost` per share short. */
  minHeight: 0.14,
  smallCost: 4,
  /** The score a candidate gives up when the pair's screen boxes overlap (per share of the smaller box): one hides the other. */
  overlapCost: 0.6,
  /**
   * Attempt 3: another rat with a drawn point nearer the lens than this (m) spoils the shot (`otherClear` false): a pup
   * walking up past the low camera filled the frame (M16 flake).
   */
  lensClear: 0.5,
  /** The guard's lens distance for a held shot (m): under the choice's, so a rat that idles in place keeps the shot. */
  lensHeld: 0.35,
  /**
   * Attempt 3: another rat with a drawn point within this (m) of the lens's plane (ahead or behind, however far to the side)
   * spoils the shot: a pup sitting beside the camera, just behind it, sways its tail across the plane and is partly behind
   * the lens (M16 flake under load).
   */
  planeClear: 0.15,
  /** Only for a point this near the lens (m): a rat across the plane far to the side is out of sight and keeps still. */
  planeReach: 1.0,
  /**
   * Attempt 3: while a shot is held, the other rats are measured again every `guardSteps` sim steps; one that walked into
   * it (`otherClear` false) moves the camera to a fresh choice, eased over `easeS` s (smoothstep, no hard cut).
   */
  guardSteps: 6,
  easeS: 0.6,
} as const;

/**
 * Debug (negative control, attempt 2): `fixedBox` makes the chooser measure each rat as the old fixed box along the pair
 * (+/-0.11 m) instead of its drawn body, as attempt 1 did. The still check (`screens`) always measures the drawn bodies, so
 * with this on a still of a shot the old measure picked must fail (`debug.mission('talkShot', {fixedBox: true})`).
 */
export const talkShotDebug: { fixedBox: boolean; why: Record<string, number> } = { fixedBox: false, why: {} };

/** Attempt 3: counts why candidates were turned down (the last `chooseTalkShot`; read in the "no clear two-shot" note). */
const reject = (why: string): false => {
  talkShotDebug.why[why] = (talkShotDebug.why[why] ?? 0) + 1;
  return false;
};

/** What the talk shot needs of the game (main.ts). */
export interface TalkShotHost {
  playerFeet(): Vec3Tuple | null;
  /** The nearest drawn actor that speaks as `speaker` (its feet), or null. */
  speakerFeet(speaker: string, from: Vec3Tuple): Vec3Tuple | null;
  aspect(): number;
  /**
   * The camera pose is inside a wall or a wall stands between it and the pair (true); attempt 2: or a number, the share of
   * the frame a foreground thing covers (a pillar at the edge), which costs the shot `TALK_SHOT.clutterCost` per whole frame.
   */
  blocked(pose: ShotPose): boolean | number;
  /** Cuts to `pose`, or back to the follow camera (null). */
  setCamera(pose: ShotPose | null): void;
  /** Who else holds the camera now: a cutscene, the hide peek, the fight framing; null when nobody. */
  busy(): 'cutscene' | 'hide' | 'fight' | null;
  /**
   * Attempt 2: world points bounding a rat's drawn body as posed now, rump and tail included (`skinnedBodyPoints`): the
   * player's (`who` null) or the speaker's nearest `near`. Null when it is not drawn; without the hook (tests) each rat is
   * the fixed box along the pair.
   */
  bodyPoints?(who: string | null, near: Vec3Tuple): Vec3Tuple[] | null;
  /** Attempt 2: the drawn bodies of the other speaking rats near the pair (not Haru, not the speaker at `at`). */
  others?(haru: Vec3Tuple, at: Vec3Tuple): Vec3Tuple[][];
  /**
   * Attempt 3: holds the followers (pups, an escort) where they are while a talk objective is on (true), lets them go (false):
   * nothing walks into the shot while a line plays.
   */
  hold?(on: boolean): void;
  /**
   * P4-095: the move stick is held (the player means to walk): Haru does not count as standing still then, even while his
   * feet barely move (a Weighty rat turns on the spot before it walks off; M02 cut on that turn, then walked out of the shot).
   */
  moving?(): boolean;
}

/** One line of a talk as the shot sees it. */
export interface TalkLine {
  /** A talk objective is current and this line belongs to its dialogue. */
  talk: boolean;
  speaker: string;
  /** The player's own rat ids (Haru, or young Tetsu in a flashback). */
  players: readonly string[];
  /** Off screen by design (handler, radio...): never framed. */
  offscreen?: unknown;
  line?: string | null;
  /** P6-017: the talk's own `frame`: who the two-shot frames while Haru opens it. */
  frame?: string | null;
  /** P6-017 attempt 2: the talk's own `lens`: neither rat nearer the lens than this (m). */
  lens?: number | null;
  /** P6-017 attempt 2: the talk's script saw Haru stand: no wait for his feet to settle (`frame` talks). */
  stood?: boolean;
}

/** Pure: whether a line asks for a new two-shot (a speaker other than the player, said in person in a talk objective). */
export function wantsTwoShot(l: TalkLine): boolean {
  return l.talk && !l.offscreen && !l.players.includes(l.speaker);
}

/** Pure: whether a cut shot should let go (the talk is over, Haru walked off, or someone else holds the camera). */
export function talkShotEnds(o: { talk: boolean; from: Vec3Tuple; feet: Vec3Tuple | null; busy: string | null }): boolean {
  if (!o.talk || o.busy !== null || !o.feet) return true;
  return Math.hypot(o.feet[0] - o.from[0], o.feet[2] - o.from[2]) > TALK_SHOT.walkOff;
}

/** The two-shot options for a pair (the side distance grows with the pair's distance). */
export function talkShotOpts(haru: Vec3Tuple, npc: Vec3Tuple, aspect: number): { aspect: number; side: number; midFloor?: boolean } {
  const d = Math.hypot(npc[0] - haru[0], npc[2] - haru[2]);
  return { aspect, side: TALK_SHOT.side * Math.max(1, d / TALK_SHOT.pair), ...(floorGap(haru, npc) ? { midFloor: true } : {}) };
}

/** P6-017: the pair stands on floors more than `TALK_SHOT.floorGap` m apart (Tetsu's cage on its table over Haru on the floor). */
const floorGap = (haru: Vec3Tuple, npc: Vec3Tuple): boolean => Math.abs(haru[1] - npc[1]) > TALK_SHOT.floorGap;

/** The drawn bodies of the pair as world points (attempt 2), or null to measure the old fixed box along the pair. */
export interface PairBodies {
  haru: readonly Vec3Tuple[];
  npc: readonly Vec3Tuple[];
  /** Other rats near the pair (drawn bodies): never under the subtitles, never in front of the pair. */
  others?: ReadonlyArray<readonly Vec3Tuple[]>;
}

/**
 * Pure: how another rat sits in a candidate shot. `clear` when it is wholly behind the lens or off screen, or on screen whole
 * with its feet over the subtitle line (`vband[1]`); `cut` when it is like that but cut by the frame's edge (allowed, at a
 * cost: `TALK_SHOT.cutCost`); `false` when it reaches under the subtitle line, stands in front of either of the pair where
 * their screen boxes overlap, is partly behind the lens, or has a point within `TALK_SHOT.lensClear` of it (right at the camera).
 */
export function otherClear(pose: ShotPose, aspect: number, pts: readonly Vec3Tuple[], pair: ReadonlyArray<{ box: readonly number[] | null; dist: number }>, held = false): 'clear' | 'cut' | false {
  let front = 0;
  for (const p of pts) if (screenOf(pose, aspect, p)) front++;
  const dist = (p: Vec3Tuple): number => Math.hypot(p[0] - pose.pos[0], p[1] - pose.pos[1], p[2] - pose.pos[2]);
  // Attempt 3: near the lens's plane (a tail sway or an idle turn puts it partly behind the lens).
  // A held shot (the guard) is judged without the margin the choice keeps, so a tail sway or a sitting pup's idle does not
  // move the camera: only what the still check fails (partly behind, under the subtitles, in front) or a rat at the lens.
  if (!held && pts.some((p) => Math.abs(depthOf(pose, p)) < TALK_SHOT.planeClear && dist(p) < TALK_SHOT.planeReach)) return reject('plane');
  if (front === 0) return 'clear';
  if (front < pts.length) return reject('behind');
  // Attempt 3: right at the lens (a pup walking past the low camera) even when it is whole in front of it.
  if (pts.some((p) => dist(p) < (held ? TALK_SHOT.lensHeld : TALK_SHOT.lensClear))) return reject('lens');
  const b = pointsBox(pose, aspect, pts);
  if (!b) return false;
  if (b[2] < 0 || b[0] > 1 || b[3] < 0 || b[1] > 1) return 'clear';
  if (b[3] > TALK_SHOT.vband[1]) return reject('subtitles');
  const near = Math.min(...pts.map((p) => Math.hypot(p[0] - pose.pos[0], p[1] - pose.pos[1], p[2] - pose.pos[2])));
  for (const r of pair) {
    if (!r.box || near >= r.dist) continue;
    if (b[0] < (r.box[2] ?? 0) && b[2] > (r.box[0] ?? 0) && b[1] < (r.box[3] ?? 0) && b[3] > (r.box[1] ?? 0)) return reject('front');
  }
  return b[0] < 0 || b[2] > 1 || b[1] < 0 ? 'cut' : 'clear';
}

/** Pure: the screen box (0..1 from the left and the top: x0, y0, x1, y1) of world points in a pose, null if one is behind the lens. */
export function pointsBox(pose: ShotPose, aspect: number, pts: readonly Vec3Tuple[]): [number, number, number, number] | null {
  if (pts.length === 0) return null;
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    const q = screenOf(pose, aspect, p);
    if (!q) return null;
    if (q.x < b[0]) b[0] = q.x;
    if (q.y < b[1]) b[1] = q.y;
    if (q.x > b[2]) b[2] = q.x;
    if (q.y > b[3]) b[3] = q.y;
  }
  return b;
}

/** Pure (attempt 3): how far (m) a point is in front of the lens's plane (negative: behind it). */
export function depthOf(pose: ShotPose, q: Vec3Tuple): number {
  const f: Vec3Tuple = [pose.target[0] - pose.pos[0], pose.target[1] - pose.pos[1], pose.target[2] - pose.pos[2]];
  const l = Math.hypot(f[0], f[1], f[2]) || 1;
  return ((q[0] - pose.pos[0]) * f[0] + (q[1] - pose.pos[1]) * f[1] + (q[2] - pose.pos[2]) * f[2]) / l;
}

/**
 * Pure (attempt 3): the eased pose between two shots at `k` (0..1, smoothstep). The aim and the field of view blend; the lens
 * swings round the aim (the shorter way, its flat distance and height blended), never straight through the pair.
 */
export function easePose(a: ShotPose, b: ShotPose, k: number): ShotPose {
  const t = Math.min(1, Math.max(0, k));
  const s = t * t * (3 - 2 * t);
  const mix = (x: number, y: number): number => x + (y - x) * s;
  const target: Vec3Tuple = [mix(a.target[0], b.target[0]), mix(a.target[1], b.target[1]), mix(a.target[2], b.target[2])];
  const polar = (p: ShotPose): [number, number, number] => {
    const dx = p.pos[0] - p.target[0];
    const dz = p.pos[2] - p.target[2];
    return [Math.atan2(dx, dz), Math.hypot(dx, dz), p.pos[1] - p.target[1]];
  };
  const [ya, ra, ha] = polar(a);
  const [yb, rb, hb] = polar(b);
  let dy = yb - ya;
  while (dy > Math.PI) dy -= Math.PI * 2;
  while (dy < -Math.PI) dy += Math.PI * 2;
  const yaw = ya + dy * s;
  const r = mix(ra, rb);
  const pos: Vec3Tuple = t >= 1 ? [...b.pos] : [target[0] + Math.sin(yaw) * r, target[1] + mix(ha, hb), target[2] + Math.cos(yaw) * r];
  return { ...b, pos, target: t >= 1 ? [...b.target] : target, fov: mix(a.fov, b.fov) };
}

/**
 * Pure (attempt 3): whether every other rat still keeps clear of a held shot (`otherClear` not false), the pair measured by
 * their drawn bodies now. A pup or a passer-by that walks in after the cut fails it.
 */
export function othersStillClear(pose: ShotPose, aspect: number, bodies: PairBodies): boolean {
  if (!bodies.others?.length) return true;
  const far = (pts: readonly Vec3Tuple[]): number => Math.max(...pts.map((p) => Math.hypot(p[0] - pose.pos[0], p[1] - pose.pos[1], p[2] - pose.pos[2])));
  const pair = [
    { box: pointsBox(pose, aspect, bodies.haru), dist: far(bodies.haru) },
    { box: pointsBox(pose, aspect, bodies.npc), dist: far(bodies.npc) },
  ];
  return bodies.others.every((o) => otherClear(pose, aspect, o, pair, true) !== false);
}

/** Pure: a screen box inside the talk band (`TALK_SHOT.band`, `vband`) with `margin` to spare. */
export function boxInBand(b: readonly number[] | null, margin: number = TALK_SHOT.margin): boolean {
  if (!b) return false;
  const [x0 = 0, y0 = 0, x1 = 1, y1 = 1] = b;
  return x0 >= TALK_SHOT.band[0] + margin && x1 <= TALK_SHOT.band[1] - margin && y0 >= TALK_SHOT.vband[0] + margin && y1 <= TALK_SHOT.vband[1] - margin;
}

/** Pure: the old fixed box of a rat at `r` (+/-0.11 m along the pair, 0.1 m high) as world points (no drawn body known). */
export function fixedBoxPoints(r: Vec3Tuple, toward: Vec3Tuple): Vec3Tuple[] {
  let ux = toward[0] - r[0];
  let uz = toward[2] - r[2];
  const l = Math.hypot(ux, uz) || 1;
  ux /= l;
  uz /= l;
  return ([[-0.11, 0.0], [0.11, 0.0], [-0.11, 0.07], [0.11, 0.07], [0, 0.1]] as const).map(([k, h]) => [r[0] + ux * k, r[1] + h, r[2] + uz * k] as Vec3Tuple);
}

/** Whether both rats of a candidate are whole inside the talk band: by their drawn bodies when known, else the old proxy. */
/** Pure: how much two screen boxes overlap, as a share of the smaller one (0 apart, 1 one inside the other). */
export function boxOverlap(a: readonly number[] | null, b: readonly number[] | null): number {
  if (!a || !b) return 0;
  const w = Math.min(a[2] ?? 0, b[2] ?? 0) - Math.max(a[0] ?? 0, b[0] ?? 0);
  const h = Math.min(a[3] ?? 0, b[3] ?? 0) - Math.max(a[1] ?? 0, b[1] ?? 0);
  if (w <= 0 || h <= 0) return 0;
  const area = (r: readonly number[]): number => ((r[2] ?? 0) - (r[0] ?? 0)) * ((r[3] ?? 0) - (r[1] ?? 0));
  return (w * h) / Math.max(1e-9, Math.min(area(a), area(b)));
}

/**
 * Whether both rats of a candidate are whole inside the talk band and the other rats keep clear: the cost, or null (rejected).
 * The cost counts other rats cut by the frame edge, the pair's boxes overlapping, and a pair drawn small (the taller of the two under `TALK_SHOT.minHeight`
 * of the screen: a shot pulled far back to clear the pups reads as a wide view, not a talk).
 */
function pairClear(pose: ShotPose, aspect: number, haru: Vec3Tuple, npc: Vec3Tuple, bodies: PairBodies | null): number | null {
  if (!bodies) return pairInFrame(pose, aspect, haru, npc, TALK_SHOT.band[0], TALK_SHOT.band[1], 0.11, TALK_SHOT.vband[0], TALK_SHOT.vband[1]) ? 0 : null;
  const hb = pointsBox(pose, aspect, bodies.haru);
  const nb = pointsBox(pose, aspect, bodies.npc);
  if (!boxInBand(hb) || !boxInBand(nb)) {
    reject('band');
    return null;
  }
  const tall = Math.max((hb?.[3] ?? 0) - (hb?.[1] ?? 0), (nb?.[3] ?? 0) - (nb?.[1] ?? 0));
  const small = Math.max(0, TALK_SHOT.minHeight - tall) * TALK_SHOT.smallCost + boxOverlap(hb, nb) * TALK_SHOT.overlapCost;
  if (!bodies.others?.length) return small;
  const far = (pts: readonly Vec3Tuple[]): number => Math.max(...pts.map((p) => Math.hypot(p[0] - pose.pos[0], p[1] - pose.pos[1], p[2] - pose.pos[2])));
  const pair = [{ box: hb, dist: far(bodies.haru) }, { box: nb, dist: far(bodies.npc) }];
  let cost = small;
  for (const o of bodies.others) {
    const c = otherClear(pose, aspect, o, pair);
    if (c === false) return null;
    if (c === 'cut') cost += TALK_SHOT.cutCost;
  }
  return cost;
}

/**
 * The talk two-shot pose: of the den hub's candidates (`twoShotParams`: swung round the pair, nearer, further, higher) the
 * ones with both rats whole in the band and the world open, the one where the two are most nearly the same distance from the
 * lens (neither a small figure behind the other), a little cost for each candidate later in the hub's order of preference.
 * Attempt 2: with `bodies` each rat is its drawn body (facing, length, rump and tail), not a box along the pair; a candidate
 * under `TALK_SHOT.minBalance` is taken only when no balanced one is clear. P6-017 attempt 2: `minLens` (`TalkNode.lens`, m) turns
 * down a candidate with either rat nearer the lens: the nearest candidates pass the band on a small rat and still fill the frame.
 */
export function chooseTalkShot(haru: Vec3Tuple, npc: Vec3Tuple, aspect: number, blocked: (p: ShotPose) => boolean | number, bodies: PairBodies | null = null, minLens = 0): { pose: ShotPose; index: number; balance: number } | null {
  const opts = talkShotOpts(haru, npc, aspect);
  talkShotDebug.why = {};
  // Attempt 2: a drawn body with its tail is longer than the old box, so wider candidates follow the hub's.
  const params = [opts.side, ...(bodies ? TALK_SHOT.wider.map((k) => opts.side * k) : []), ...(bodies && opts.midFloor ? TALK_SHOT.gapWider.map((k) => opts.side * k) : [])].flatMap((side) => twoShotParams({ ...opts, side }));
  const ok: Array<{ pose: ShotPose; index: number; balance: number; score: number }> = [];
  for (let i = 0; i < params.length; i++) {
    const pose = twoShotPose(haru, npc, params[i]!);
    const d = (q: Vec3Tuple): number => Math.hypot(q[0] - pose.pos[0], q[1] - pose.pos[1], q[2] - pose.pos[2]);
    if (Math.min(d(haru), d(npc)) < minLens) {
      reject('lens');
      continue;
    }
    const cost = pairClear(pose, aspect, haru, npc, bodies);
    if (cost === null) continue;
    const balance = Math.min(d(haru), d(npc)) / Math.max(d(haru), d(npc), 1e-6);
    // A weak balance (a big foreground rat) only when nothing balanced is clear; a third rat cut by the frame edge costs a little.
    const score = balance - TALK_SHOT.orderCost * i - (balance < TALK_SHOT.minBalance ? 1 : 0) - cost;
    ok.push({ pose, index: i, balance, score });
  }
  // Best first; the world check (rays) only while a candidate could still beat the best open one (its cost only lowers it).
  ok.sort((a, b) => b.score - a.score);
  let pick: (typeof ok)[number] | null = null;
  for (const c of ok) {
    if (pick && c.score <= pick.score) break;
    const b = blocked(c.pose);
    if (b === true) {
      reject('blocked');
      continue;
    }
    const adj = c.score - (typeof b === 'number' ? b * TALK_SHOT.clutterCost : 0);
    if (!pick || adj > pick.score) pick = { ...c, score: adj };
  }
  return pick ? { pose: pick.pose, index: pick.index, balance: Math.round(pick.balance * 1000) / 1000 } : null;
}

/** The shot's screen boxes (0..1: x0, y0, x1, y1) as `screens()` gives them (the verify still check reads them). */
export interface TalkScreens {
  haru: number[] | null;
  speaker: number[] | null;
  measured: 'body' | 'box';
  others: Array<number[] | null>;
}

export interface TalkShotInfo {
  on: boolean;
  speaker: string | null;
  pose: ShotPose | null;
  /** Lines framed so far: line id, speaker framed, whether both rats were whole in the band when it was cut. */
  lines: Array<{ line: string | null; speaker: string; framed: string | null; inBand: boolean }>;
  /** Why the last line kept the follow camera (debug). */
  skipped: string | null;
  /** The cut: its candidate index in the hub's order, its balance (nearer over further rat distance), the pair's feet. */
  index?: number;
  balance?: number;
  at?: Vec3Tuple;
  from?: Vec3Tuple;
  /** Attempt 3: the shot moved this run because another rat walked into it (the guard), and whether it is easing now. */
  guards: number;
  easing: boolean;
  /** Attempt 3: the followers are held for the talk. */
  held: boolean;
  /**
   * P4-095: every camera change of this run (the last 24): a cut to a shot, a guard's move (eased or cut) or a release,
   * whether Haru was walking then (stood still under `TALK_SHOT.stillSteps` steps) and the feet. A walking Haru gets at most
   * the walk-off release.
   */
  changes: Array<{ kind: 'cut' | 'guard' | 'release'; walking: boolean; feet: Vec3Tuple | null }>;
}

export class TalkShot {
  private cut: { pose: ShotPose; from: Vec3Tuple; speaker: string; at: Vec3Tuple; index: number; balance: number; lens: number } | null = null;
  private readonly log: TalkShotInfo['lines'] = [];
  private skipped: string | null = null;
  /** A line waiting for Haru to stand still, and how long he has. */
  private pending: TalkLine | null = null;
  /** Steps left to look for a pending line's speaker, and the line. */
  private finding = 0;
  private findFor: TalkLine | null = null;
  private last: Vec3Tuple | null = null;
  private still = 0;
  /** Attempt 3: the eased move of a held shot to a fresh choice (another rat walked into it), and its time so far (s). */
  private ease: { from: ShotPose; to: ShotPose; t: number } | null = null;
  private guardIn: number = TALK_SHOT.guardSteps;
  private guards = 0;
  /**
   * Attempt 3: the followers are held (`TalkShotHost.hold`) from the first line of a talk objective to its end (not while
   * Haru still walks to a talk he has to start: an escort comes with him).
   */
  private held = false;
  private talking = false;
  /** P4-095: the camera changes of this run (`info().changes`). */
  private readonly changes: TalkShotInfo['changes'] = [];

  constructor(private readonly host: TalkShotHost) {}

  /** A line starts: cut to the two-shot of its speaker (a new speaker only), or keep the shot for Haru's own line. */
  onLine(l: TalkLine): void {
    if (!l.talk) return;
    // Attempt 3: the followers stop now, before a cut on this line measures them.
    this.talking = true;
    this.setHold(true);
    if (!wantsTwoShot(l) && !this.cut && l.frame) {
      // P6-017: a talk Haru opens (`TalkNode.frame`): his first line is framed with who he speaks to, at once. The step that starts
      // such a talk saw him stand (M43 `STAND_STILL`); a turn to the speaker must not leave the line on the follow camera, tight in a corner.
      return this.onLine({ ...l, speaker: l.frame, players: [], frame: null, lens: l.lens ?? null, stood: true });
    }
    if (!wantsTwoShot(l)) {
      // Haru's own line (or an off screen voice): the shot of the last speaker stays.
      if (this.cut) this.log.push({ line: l.line ?? null, speaker: l.speaker, framed: this.cut.speaker, inBand: this.inBand(this.cut.pose, this.cut.at, this.cut.speaker) });
      return;
    }
    if (this.host.busy() !== null) return void (this.skipped = `busy ${this.host.busy()}`);
    // Haru still walking: framed once he stands (`step`).
    if (this.still < TALK_SHOT.stillSteps && !l.stood) {
      this.pending = l;
      this.skipped = 'waiting for Haru to stand still';
      return;
    }
    this.pending = null;
    const feet = this.host.playerFeet();
    const at = feet ? this.host.speakerFeet(l.speaker, feet) : null;
    if (!feet || !at) {
      // Looked for again on the next steps (the cast stands a step after a region load).
      if (this.findFor !== l) {
        this.findFor = l;
        this.finding = TALK_SHOT.findSteps;
      }
      if (this.finding-- > 0) this.pending = l;
      return void (this.skipped = `no ${feet ? l.speaker : 'player'}`);
    }
    if (Math.hypot(at[0] - feet[0], at[2] - feet[2]) > TALK_SHOT.reach) return void (this.skipped = `${l.speaker} too far`);
    // The same speaker and Haru where the shot was cut: no new cut.
    if (this.cut && this.cut.speaker === l.speaker && Math.hypot(feet[0] - this.cut.from[0], feet[2] - this.cut.from[2]) < 0.05) {
      this.log.push({ line: l.line ?? null, speaker: l.speaker, framed: l.speaker, inBand: this.inBand(this.cut.pose, at, l.speaker) });
      return;
    }
    const aspect = this.host.aspect();
    const choice = chooseTalkShot(feet, at, aspect, (p) => this.host.blocked(p), talkShotDebug.fixedBox ? null : this.bodies(feet, at, l.speaker), l.lens ?? 0);
    if (!choice) return void (this.skipped = `no clear two-shot of ${l.speaker} (${JSON.stringify(talkShotDebug.why)})`);
    this.skipped = null;
    this.ease = null;
    this.guardIn = TALK_SHOT.guardSteps;
    this.cut = { pose: choice.pose, from: [...feet], speaker: l.speaker, at, index: choice.index, balance: choice.balance, lens: l.lens ?? 0 };
    this.host.setCamera(choice.pose);
    this.noteChange('cut');
    if (l.line !== null) this.log.push({ line: l.line ?? null, speaker: l.speaker, framed: l.speaker, inBand: this.inBand(choice.pose, at, l.speaker) });
  }

  /**
   * Every step: holds the followers while a talk is on; lets go when the talk is over, Haru walked off or someone else took
   * the camera; attempt 3: keeps a held shot clear of the other rats (`guard`).
   */
  step(talk: boolean, dt: number = 1 / 60): void {
    if (!talk) this.talking = false;
    this.setHold(talk && this.talking);
    const feet = this.host.playerFeet();
    const moved = feet && this.last ? Math.hypot(feet[0] - this.last[0], feet[1] - this.last[1], feet[2] - this.last[2]) : Infinity;
    this.still = moved < TALK_SHOT.stillStep && !this.host.moving?.() ? this.still + 1 : 0;
    this.last = feet ? [...feet] : null;
    if (!talk) this.pending = null;
    if (this.pending && this.still >= TALK_SHOT.stillSteps) this.onLine(this.pending);
    if (!this.cut) return;
    const busy = this.host.busy();
    if (!talkShotEnds({ talk, from: this.cut.from, feet, busy })) {
      this.guard(dt);
      return;
    }
    this.skipped = !talk ? 'released: the talk ended' : busy ? `released: ${busy}` : `released: Haru walked off (${feet ? Math.hypot(feet[0] - this.cut.from[0], feet[2] - this.cut.from[2]).toFixed(2) : '?'} m)`;
    // Haru walked off during the talk: the speaker is framed again once he stands still (the talk is still on).
    if (talk && busy === null) this.pending = { talk: true, speaker: this.cut.speaker, players: [], line: null, lens: this.cut.lens };
    // A cutscene holds the camera now: it releases it itself (a release here would cut its first shot back to the rat).
    if (busy === 'cutscene') this.cut = null;
    else this.release();
  }

  /** Back to the follow camera (a run ends, restarts or leaves the talk). */
  release(): void {
    this.ease = null;
    if (!this.cut) return;
    this.cut = null;
    this.host.setCamera(null);
    this.noteChange('release');
  }

  /** A new run: forgets the log, lets the followers go. */
  reset(): void {
    this.release();
    this.talking = false;
    this.setHold(false);
    this.log.length = 0;
    this.skipped = null;
    this.pending = null;
    this.guards = 0;
    this.changes.length = 0;
  }

  /** P4-095: logs a camera change (`info().changes`), with whether Haru was walking then. */
  private noteChange(kind: 'cut' | 'guard' | 'release'): void {
    const feet = this.host.playerFeet();
    this.changes.push({ kind, walking: this.still < TALK_SHOT.stillSteps, feet: feet ? [Math.round(feet[0] * 1000) / 1000, Math.round(feet[1] * 1000) / 1000, Math.round(feet[2] * 1000) / 1000] : null });
    if (this.changes.length > 24) this.changes.shift();
  }

  /** Attempt 3: the followers held while a talk objective is on (told on a change only). */
  private setHold(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    this.host.hold?.(on);
  }

  /**
   * Attempt 3: the held shot's ease toward a fresh choice, else every `TALK_SHOT.guardSteps` steps a look at the other rats:
   * one that walked in (right at the lens, under the subtitles, in front of the pair) starts an eased move to a fresh
   * `chooseTalkShot` (no hard cut). Off under the fixed box negative control, which must keep attempt 1's shot.
   */
  private guard(dt: number): void {
    const c = this.cut;
    if (!c) return;
    if (this.ease) {
      this.ease.t += dt;
      const k = this.ease.t / TALK_SHOT.easeS;
      c.pose = k >= 1 ? this.ease.to : easePose(this.ease.from, this.ease.to, k);
      this.host.setCamera(c.pose);
      if (k >= 1) this.ease = null;
      return;
    }
    // P4-095: only while Haru stands still. A walking Haru keeps the shot as cut until the walk-off release (`step`): a
    // re-pick each time he left the band cut the camera 3 to 4 times in a second as he walked up to Miso (M02 flake).
    if (this.still < TALK_SHOT.stillSteps) {
      this.guardIn = TALK_SHOT.guardSteps;
      return;
    }
    if (--this.guardIn > 0 || talkShotDebug.fixedBox) return;
    this.guardIn = TALK_SHOT.guardSteps;
    const feet = this.host.playerFeet();
    const bodies = feet ? this.bodies(feet, c.at, c.speaker) : null;
    const aspect = this.host.aspect();
    // Still good: Haru and the speaker whole in the band (no margin: the choice keeps one) and the other rats clear.
    const good = (p: ShotPose): boolean => !!bodies && boxInBand(pointsBox(p, aspect, bodies.haru), 0) && boxInBand(pointsBox(p, aspect, bodies.npc), 0) && othersStillClear(p, aspect, bodies);
    if (!feet || !bodies || good(c.pose)) return;
    const what = othersStillClear(c.pose, aspect, bodies) ? 'Haru or the speaker moved out of' : 'another rat walked into';
    const choice = chooseTalkShot(feet, c.at, aspect, (p) => this.host.blocked(p), bodies, c.lens);
    if (!choice) {
      // Nothing better now: the shot stays, and the next look waits longer (a full choice is not cheap).
      this.guardIn = TALK_SHOT.guardSteps * 10;
      return void (this.skipped = `guard: ${what} the shot of ${c.speaker}, no clear one to move to (${JSON.stringify(talkShotDebug.why)})`);
    }
    this.guards++;
    // The way there must not take the lens closer to another rat than it is now (or than `lensClear`): else a plain cut.
    const others = bodies.others ?? [];
    const gap = (p: ShotPose): number => Math.min(Infinity, ...others.flatMap((o) => o.map((q) => Math.hypot(q[0] - p.pos[0], q[1] - p.pos[1], q[2] - p.pos[2]))));
    const keep = Math.min(gap(c.pose), TALK_SHOT.lensClear);
    // And from half way on, every other rat keeps clear as the guard judges it (a still may be taken during the ease).
    const way = [0.2, 0.4, 0.6, 0.8].every((k) => gap(easePose(c.pose, choice.pose, k)) >= keep - 1e-6) && [0.5, 0.65, 0.8, 0.9].every((k) => good(easePose(c.pose, choice.pose, k)));
    this.skipped = `guard: ${what} the shot of ${c.speaker}, ${way ? 'easing' : 'cut'} to candidate ${choice.index}`;
    this.ease = { from: way ? c.pose : choice.pose, to: choice.pose, t: way ? 0 : TALK_SHOT.easeS };
    this.noteChange('guard');
    c.index = choice.index;
    c.balance = choice.balance;
  }

  info(): TalkShotInfo {
    const c = this.cut;
    return { on: c !== null, speaker: c?.speaker ?? null, pose: c?.pose ?? null, ...(c ? { index: c.index, balance: c.balance, at: c.at, from: c.from } : {}), lines: [...this.log], skipped: this.skipped, guards: this.guards, easing: this.ease !== null, held: this.held, changes: [...this.changes] };
  }

  /** The pair's drawn bodies now (null without the host hook or with a rat not drawn: the old fixed box is measured). */
  private bodies(feet: Vec3Tuple, at: Vec3Tuple, speaker: string): PairBodies | null {
    const h = this.host.bodyPoints?.(null, feet) ?? null;
    const n = this.host.bodyPoints?.(speaker, at) ?? null;
    return h && n && h.length && n.length ? { haru: h, npc: n, others: this.host.others?.(feet, at) ?? [] } : null;
  }

  /** Haru (now) and the framed speaker whole inside the shot's band, by their drawn bodies (the still check's measure). */
  private inBand(pose: ShotPose, at: Vec3Tuple, speaker: string): boolean {
    const s = this.measure(pose, at, speaker);
    return !!s && boxInBand(s.haru, 0) && boxInBand(s.speaker, 0);
  }

  /** Screen boxes of Haru and the speaker at `at` in `pose`: their drawn bodies (else the old fixed box). */
  private measure(pose: ShotPose, at: Vec3Tuple, speaker?: string): TalkScreens | null {
    const feet = this.host.playerFeet();
    if (!feet) return null;
    const a = this.host.aspect();
    const h = this.host.bodyPoints?.(null, feet) ?? null;
    const who = speaker ?? this.cut?.speaker ?? '';
    const n = this.host.bodyPoints?.(who, at) ?? null;
    const body = !!(h && n && h.length && n.length);
    const r = (b: number[] | null): number[] | null => (b ? b.map((v) => Math.round(v * 1000) / 1000) : null);
    return {
      haru: r(pointsBox(pose, a, body ? (h as Vec3Tuple[]) : fixedBoxPoints(feet, at))),
      speaker: r(pointsBox(pose, a, body ? (n as Vec3Tuple[]) : fixedBoxPoints(at, feet))),
      measured: body ? 'body' : 'box',
      // Every other rat near the pair: its box, or null for one partly behind the lens (wholly behind: left out).
      others: (this.host.others?.(feet, at) ?? []).filter((o) => o.some((p) => screenOf(pose, a, p))).map((o) => r(pointsBox(pose, a, o))),
    };
  }

  /**
   * Screen boxes (0..1 from the left and the top: x0, y0, x1, y1) of Haru and the framed speaker in the current shot, from
   * their drawn bodies as posed now, rump and tail included (attempt 2; attempt 1 measured a fixed +/-0.11 m box along the
   * pair, which missed a near rat's rump and tail under the subtitles), or null for a rat behind the camera (debug and the
   * verify still check). `measured` says which: `body`, or `box` when a rat's body is not known.
   */
  screens(): TalkScreens | null {
    const c = this.cut;
    return c ? this.measure(c.pose, c.at, c.speaker) : null;
  }
}
