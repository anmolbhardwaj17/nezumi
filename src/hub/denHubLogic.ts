import missionsJson from '../../harness/data/missions.json';
import { CHAPTERS, chapterProgress } from '../data/chapters';
import { nextMission, STORY_ORDER } from '../meta/progress';
import type { Grade, SaveData } from '../meta/save';

/**
 * The den hub between missions (P2-026), pure rules: the clan rank, what Continue opens, the briefing card's words, the
 * mission select list and Tetsu's line by rank. No DOM, no three: unit tested in denHubLogic.test.ts.
 */

/** The look of the den between missions: night, clear (GAME.md core loop). */
export const HUB_VARIANT = { time: 'night', weather: 'clear', era: 'present' } as const;

/** Story rank titles (GAME.md "Progression and economy"), lowest first. */
export const RANKS = [
  { id: 'pup', title: 'Pup' },
  { id: 'runner', title: 'Runner' },
  { id: 'courier', title: 'Courier' },
  { id: 'made_rat', title: 'Made Rat' },
  { id: 'wakagashira', title: 'Wakagashira' },
] as const;
export type RankId = (typeof RANKS)[number]['id'];

interface RawMission {
  id: string;
  chapter?: number;
  title: string;
  summary?: string;
  reward?: { rank?: string };
}
const RAW = missionsJson.missions as RawMission[];
const rawOf = (id: string): RawMission | undefined => RAW.find((m) => m.id === id);

const rankIndex = (id: string): number => RANKS.findIndex((r) => r.id === id);

/**
 * The highest rank any completed mission gave (missions.json `reward.rank`) or the save's own rank (P2-017, raised once by
 * `progress.applyRun`); Pup on a fresh save.
 */
export function rankOf(save: Pick<SaveData, 'missions'> & { rank?: string }): { id: RankId; title: string } {
  let best = Math.max(0, save.rank ? rankIndex(save.rank) : 0);
  for (const m of RAW) {
    const r = m.reward?.rank;
    if (!r || save.missions[m.id]?.completed !== true) continue;
    best = Math.max(best, rankIndex(r));
  }
  const rank = RANKS[best] ?? RANKS[0];
  return { id: rank.id, title: rank.title };
}

/**
 * Tetsu's line in the den by rank (CH1_den_tetsu_<rank>), then the ranks below it: Chapter 1 writes lines for Pup,
 * Runner and Courier only, so a Made Rat hears the Courier line until a later chapter adds its own.
 */
export function tetsuLineCandidates(rank: RankId): string[] {
  const i = Math.max(0, rankIndex(rank));
  return RANKS.slice(0, i + 1)
    .reverse()
    .map((r) => `CH1_den_tetsu_${r.id}`);
}

/**
 * Den story events (P2-160): a line the den hub plays once per save, on the first hub visit after a core mission is done.
 * The hub emits `den:event` with the event name, then plays the dialogue CH1.json maps to `event:<event>`.
 * - den_miso_runner (P2-162, CH1_260): after M04 Obaa Miso invites the new runner to her stall (the sunglasses and the
 *   toothpick moved from M06 to M04, Core 30).
 */
export const DEN_STORY_EVENTS = [{ event: 'den_miso_runner', after: 'M04', dialogue: 'CH1_den_miso_runner', who: 'miso' }] as const;
export type DenStoryEvent = (typeof DEN_STORY_EVENTS)[number];

/** The den story events due on this save, in order: their mission is completed and they have not played yet. */
export function denStoryEvents(save: Pick<SaveData, 'missions' | 'eventsSeen'>): DenStoryEvent[] {
  return DEN_STORY_EVENTS.filter((e) => save.missions[e.after]?.completed === true && !save.eventsSeen.includes(e.event));
}

/** Seconds of free roam in the hub before a due story event plays (the loading screen is gone, Haru is on his feet). */
export const DEN_EVENT_DELAY = 1.2;

/** Obaa Miso's line at her stove until cooking (P2-017) and her shop (P2-027) give her more to say. */
export const MISO_STOVE_LINE = 'CH1_den_miso_stove';
/** P2-017: Obaa Miso's line once she has taught a dish (Talk, and over the stove's dish picker). */
export const MISO_COOK_LINE = 'CH1_den_miso_cook';

/**
 * What the title's Continue opens: the mission the player left unfinished (it was started and not completed, and it is
 * built), else the den hub. A save between missions always goes to the den.
 */
export function continueTarget(save: Pick<SaveData, 'missions' | 'lastMission'>, isBuilt: (id: string) => boolean): { kind: 'mission'; id: string } | { kind: 'den' } {
  const last = save.lastMission;
  if (last && isBuilt(last) && save.missions[last]?.completed !== true) return { kind: 'mission', id: last };
  return { kind: 'den' };
}

/** One row of the mission select: a finished story mission (story order), with its best grade. */
export interface FinishedMission {
  id: string;
  title: string;
  chapter: number | null;
  bestGrade: Grade | null;
  /** Its def exists, so it can be replayed. */
  built: boolean;
}

/**
 * Core story missions the save has completed, in story order (never TEST or other debug missions, never a held back side
 * job: those get Ginko's board in P7, Core 30).
 */
export function finishedMissions(save: Pick<SaveData, 'missions'>, isBuilt: (id: string) => boolean): FinishedMission[] {
  return STORY_ORDER.filter((id) => save.missions[id]?.completed === true).map((id) => {
    const raw = rawOf(id);
    return { id, title: raw?.title ?? id, chapter: raw?.chapter ?? null, bestGrade: save.missions[id]?.bestGrade ?? null, built: isBuilt(id) };
  });
}

/** One chapter of the mission select (P2-160): its finished core missions and its progress over its core missions. */
export interface SelectChapter {
  n: number;
  title: string;
  /** Core missions completed and the chapter's core count (Chapter 1: 7). */
  done: number;
  total: number;
  missions: FinishedMission[];
}

/** The mission select grouped by chapter: only chapters with at least one finished core mission, in order. */
export function missionSelectChapters(save: Pick<SaveData, 'missions'>, isBuilt: (id: string) => boolean): SelectChapter[] {
  const finished = finishedMissions(save, isBuilt);
  const out: SelectChapter[] = [];
  for (const c of CHAPTERS) {
    const missions = finished.filter((m) => c.core.includes(m.id));
    if (missions.length === 0) continue;
    out.push({ n: c.n, title: c.en, ...chapterProgress(c.n, save), missions });
  }
  return out;
}

/** The briefing card Ginko gives for the next job. */
export interface Briefing {
  /** The next unfinished story mission, or null when the story is done. */
  id: string | null;
  title: string;
  chapter: number | null;
  /** missions.json `summary`. */
  summary: string;
  /** The mission's first objective, word for word (the HUD shows the same text when it starts). */
  firstObjective: string | null;
  /** Ginko's first line of the mission's opening dialogue, word for word (P2-116 rule: card, objective and Ginko agree). */
  ginko: string | null;
  /** The mission has a def: Start works. False shows "Coming soon". */
  built: boolean;
}

/** Ginko's first line in a dialogue file's opening (the dialogues its `triggers` map plays on `start`), or null. */
export function firstGinkoLine(file: unknown): string | null {
  const f = file as { triggers?: Record<string, string>; dialogues?: Record<string, { lines?: Array<{ speaker?: string; text?: string }> }> } | null;
  if (!f?.dialogues) return null;
  const opening = Object.entries(f.triggers ?? {})
    .filter(([, trig]) => trig === 'start')
    .map(([id]) => id);
  for (const id of opening) {
    for (const line of f.dialogues[id]?.lines ?? []) if (line.speaker === 'ginko' && typeof line.text === 'string') return line.text;
  }
  return null;
}

/**
 * The briefing for the next unfinished mission (`nextMission`). `firstObjective` comes from the mission's def (null when
 * it is not built), `ginkoLine` from its dialogue file (`firstGinkoLine`).
 */
export function briefingFor(save: Pick<SaveData, 'missions'>, info: (id: string) => { firstObjective: string | null; built: boolean; ginkoLine: string | null }): Briefing {
  const id = nextMission(save);
  if (!id) {
    return { id: null, title: 'No new job', chapter: null, summary: 'Ginko has nothing new tonight. Replay a finished job from Mission select.', firstObjective: null, ginko: null, built: false };
  }
  const raw = rawOf(id);
  const i = info(id);
  return { id, title: raw?.title ?? id, chapter: raw?.chapter ?? null, summary: raw?.summary ?? '', firstObjective: i.firstObjective, ginko: i.ginkoLine, built: i.built };
}

/** A camera pose for the talk two-shot (world meters, vertical fov in degrees). */
export interface ShotPose {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export const TWO_SHOT = {
  fov: 50,
  /** Camera to the side of the line from Haru to the speaker (m), a little behind Haru, this high over the higher floor. */
  side: 0.6,
  back: 0.2,
  height: 0.2,
  /** The look point over the pair's middle (m). */
  lookUp: 0.05,
} as const;

export interface TwoShotOpts {
  aspect: number;
  /** Where the pair's middle sits across the screen (0.5 centre). */
  screenX?: number;
  /** Camera distance to the side of the pair (m). */
  side?: number;
  /** Camera behind Haru along the line (0: level with the middle). */
  back?: number;
  /** Swing round the pair's middle (radians, positive toward Haru's back). */
  turn?: number;
  /** Camera height over the higher floor (m). */
  height?: number;
}

/**
 * The talk two-shot (P2-026): the follow camera sits right behind Haru, so a clan member he talks to is hidden by his body.
 * While a hub line plays (or Ginko's card is open) the camera stands to one side of the pair, a little behind Haru, and
 * looks at their middle; `screenX` puts the pair left of centre (0.5 centre) so the briefing card on the right leaves them
 * in view. Both sides are returned (left first); the caller keeps the first one the world does not block.
 */
export function twoShotPoses(haru: readonly number[], npc: readonly number[], o: TwoShotOpts): ShotPose[] {
  const [hx = 0, hy = 0, hz = 0] = haru;
  const [nx = 0, ny = 0, nz = 0] = npc;
  let ux = nx - hx;
  let uz = nz - hz;
  const len = Math.hypot(ux, uz) || 1;
  ux /= len;
  uz /= len;
  const mx = (hx + nx) / 2;
  const mz = (hz + nz) / 2;
  const floor = Math.max(hy, ny);
  const tanHalf = Math.tan(((TWO_SHOT.fov / 2) * Math.PI) / 180);
  const sideM = o.side ?? TWO_SHOT.side;
  // How far back along the line toward Haru the camera stands (0: level with the pair's middle).
  const back = o.back === 0 ? 0 : (len / 2 + (o.back ?? TWO_SHOT.back)) * 0.5;
  const out: ShotPose[] = [];
  // `turn` swings the camera round the pair's middle toward Haru's back (negative: toward the speaker's back).
  const c = Math.cos(o.turn ?? 0);
  const t = Math.sin(o.turn ?? 0);
  for (const side of [1, -1]) {
    // Left of the line Haru -> speaker is (-uz, ux).
    const px = mx + sideM * (c * -uz * side - t * ux) - ux * back;
    const pz = mz + sideM * (c * ux * side - t * uz) - uz * back;
    const py = floor + (o.height ?? TWO_SHOT.height);
    let tx = mx;
    const ty = floor + TWO_SHOT.lookUp;
    let tz = mz;
    const sx = o.screenX ?? 0.5;
    if (sx !== 0.5) {
      // Look to the right of the pair by the angle that puts them at `screenX` (camera right = forward x up).
      const fx = tx - px;
      const fz = tz - pz;
      const d = Math.hypot(fx, ty - py, fz);
      const rl = Math.hypot(fx, fz) || 1;
      const rx = -fz / rl;
      const rz = fx / rl;
      const shift = (0.5 - sx) * 2 * tanHalf * o.aspect * d;
      tx += rx * shift;
      tz += rz * shift;
    }
    out.push({ pos: [px, py, pz], target: [tx, ty, tz], fov: TWO_SHOT.fov });
  }
  return out;
}

/** Low clutter a talk shot must not have between the camera and the speakers: a disc on the floor (nests, a pup on top). */
export interface ShotClutter {
  x: number;
  z: number;
  /** Radius (m) and top height over the floor (m). */
  r: number;
  h: number;
}

/**
 * How many sample points of the clutter (each disc's centre top and a ring of 12 on its rim, at its top height and on the
 * floor) are in the camera's view and nearer than the nearer speaker, less `margin` m: the foreground a shot must keep
 * clear so the speakers are the subjects (P2-026 attempt 2: a pup's nest filled the briefing two-shot). 0 is clear.
 */
export function foregroundHits(pose: ShotPose, aspect: number, subjects: ReadonlyArray<readonly number[]>, clutter: readonly ShotClutter[], margin = 0.04): number {
  const [px, py, pz] = pose.pos;
  let fx = pose.target[0] - px;
  let fy = pose.target[1] - py;
  let fz = pose.target[2] - pz;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  // Right = forward x up(0,1,0), normalised; up = right x forward.
  let rx = -fz;
  let rz = fx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const ux = -rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy;
  const tanV = Math.tan(((pose.fov / 2) * Math.PI) / 180);
  const tanH = tanV * aspect;
  const depth = (q: readonly number[]): number => ((q[0] ?? 0) - px) * fx + ((q[1] ?? 0) - py) * fy + ((q[2] ?? 0) - pz) * fz;
  const near = Math.min(...subjects.map(depth)) - margin;
  let hits = 0;
  const test = (x: number, y: number, z: number): void => {
    const dx = x - px;
    const dy = y - py;
    const dz = z - pz;
    const d = dx * fx + dy * fy + dz * fz;
    if (d <= 0.02 || d >= near) return;
    const sx = (dx * rx + dz * rz) / d;
    const sy = (dx * ux + dy * uy + dz * uz) / d;
    if (Math.abs(sx) <= tanH && Math.abs(sy) <= tanV) hits++;
  };
  for (const k of clutter) {
    test(k.x, k.h, k.z);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x = k.x + Math.cos(a) * k.r;
      const z = k.z + Math.sin(a) * k.r;
      test(x, k.h * 0.6, z);
      test(x, 0, z);
    }
  }
  return hits;
}

/** Screen position of a world point in a pose (0..1 from the left and from the top), or null behind the camera. */
export function screenOf(pose: ShotPose, aspect: number, q: readonly number[]): { x: number; y: number } | null {
  const [px, py, pz] = pose.pos;
  let fx = pose.target[0] - px;
  let fy = pose.target[1] - py;
  let fz = pose.target[2] - pz;
  const fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl;
  fy /= fl;
  fz /= fl;
  let rx = -fz;
  let rz = fx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  const dx = (q[0] ?? 0) - px;
  const dy = (q[1] ?? 0) - py;
  const dz = (q[2] ?? 0) - pz;
  const d = dx * fx + dy * fy + dz * fz;
  if (d <= 0.01) return null;
  const tanV = Math.tan(((pose.fov / 2) * Math.PI) / 180);
  const sx = (dx * rx + dz * rz) / d / (tanV * aspect);
  const sy = (dx * -rz * fy + dy * (rz * fx - rx * fz) + dz * rx * fy) / d / tanV;
  return { x: 0.5 + sx / 2, y: 0.5 - sy / 2 };
}

/**
 * Whether both rats of a two-shot are whole inside the screen band [xMin, xMax] (and between 8% and 92% down): each rat is
 * sampled at its nose and rump along the line between them (`halfLen` m either side) and at its back.
 */
export function pairInFrame(pose: ShotPose, aspect: number, haru: readonly number[], npc: readonly number[], xMin: number, xMax: number, halfLen = 0.11): boolean {
  let ux = (npc[0] ?? 0) - (haru[0] ?? 0);
  let uz = (npc[2] ?? 0) - (haru[2] ?? 0);
  const l = Math.hypot(ux, uz) || 1;
  ux /= l;
  uz /= l;
  for (const r of [haru, npc]) {
    const [x = 0, y = 0, z = 0] = r;
    for (const [k, h] of [[-halfLen, 0.03], [halfLen, 0.03], [0, 0.07]] as const) {
      const s = screenOf(pose, aspect, [x + ux * k, y + h, z + uz * k]);
      if (!s || s.x < xMin || s.x > xMax || s.y < 0.08 || s.y > 0.92) return false;
    }
  }
  return true;
}

/** One two-shot candidate: the framing options and which side of the pair (0: left of the line Haru to speaker, 1: right). */
export interface TwoShotParam {
  opts: TwoShotOpts;
  side: 0 | 1;
}

/** Candidate swings round the pair (radians). Past 0.8 the camera looks over Haru's shoulder, which keeps nests flanking the speaker behind the pair (P2-148). */
const TURNS = [0, 0.3, -0.3, 0.55, -0.55, 0.8, -0.8, 1.05, -1.05, 1.3, -1.3] as const;

/**
 * The two-shot candidates in order of preference: the asked framing first, then swung round the pair, nearer, further and
 * higher (both sides each). The caller keeps the first one the world does not block and whose foreground is clear.
 */
export function twoShotParams(o: TwoShotOpts): TwoShotParam[] {
  const side = o.side ?? TWO_SHOT.side;
  const out: TwoShotParam[] = [];
  for (const height of [o.height ?? TWO_SHOT.height, 0.32]) {
    for (const k of [1, 0.75, 1.25, 0.6]) {
      for (const turn of TURNS) {
        const opts: TwoShotOpts = { ...o, side: side * k, turn: (o.turn ?? 0) + turn, height };
        out.push({ opts, side: 0 }, { opts, side: 1 });
      }
    }
  }
  return out;
}

/** The pose of one candidate for a given Haru stop point. */
export function twoShotPose(haru: readonly number[], npc: readonly number[], p: TwoShotParam): ShotPose {
  return twoShotPoses(haru, npc, p.opts)[p.side]!;
}

/** The candidate poses for one stop point, in `twoShotParams` order. */
export function twoShotCandidates(haru: readonly number[], npc: readonly number[], o: TwoShotOpts): ShotPose[] {
  return twoShotParams(o).map((p) => twoShotPose(haru, npc, p));
}

/** How far (m) Haru's stop point may be off for a chosen two-shot to stay clear (P2-148). */
export const TWO_SHOT_SLACK = 0.1;

/**
 * Stop points round Haru's feet a robust shot is checked from: the feet, then rings of 12 at half, full and 1.25 times the
 * slack (the outer ring covers the gaps between samples, so every point within the slack itself stays clear).
 */
export function slackPoints(haru: readonly number[], slack = TWO_SHOT_SLACK): number[][] {
  const out: number[][] = [[...haru]];
  for (const r of [slack / 2, slack, slack * 1.25]) {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      out.push([(haru[0] ?? 0) + Math.cos(a) * r, haru[1] ?? 0, (haru[2] ?? 0) + Math.sin(a) * r]);
    }
  }
  return out;
}

export interface TwoShotChoice {
  pose: ShotPose;
  /** Clutter points in the chosen pose's foreground (0: clear). */
  clutter: number;
  /** The same camera stays clear and keeps both rats framed with Haru anywhere within `TWO_SHOT_SLACK` of his feet. */
  robust: boolean;
  /** Robust, and the same framing chosen from any of those stop points is clear too (the choice does not hang on the stop). */
  stable: boolean;
  /** Index into `twoShotParams` (debug). */
  index: number;
}

export interface TwoShotPick {
  aspect: number;
  /** Screen band both rats must stay inside (0..1 from the left). */
  band: readonly [number, number];
  clutter: readonly ShotClutter[];
  /** Subject points are this high over the feet (m). */
  subjectLift?: number;
  /** True when the world blocks a pose (camera inside a wall or a wall on the line to the pair). */
  blocked?: (pose: ShotPose) => boolean;
}

/**
 * Picks the talk two-shot (P2-148). A candidate is clear when both rats are framed and no clutter is in its foreground. It
 * is robust when the same camera stays clear with Haru anywhere within `TWO_SHOT_SLACK` of his feet (he shuffles after the
 * cut), and stable when the framing re-aimed from each of those stop points is clear as well (a stop a few cm off picks
 * the same framing). The first stable candidate the world leaves open wins; else the first robust one; else the first
 * clear one; else the one with the least clutter.
 * Why: the choice used to take the first pose clear at the exact stop point, and on the walk from the hub spawn to Ginko
 * (nests either side of her) only one candidate was clear there, so a wall probe or a stop 2 cm off left a nest in the
 * shot: den_hub_flow failed about 1 run in 3. The over the shoulder swings (`TURNS` past 0.8) give that walk stable shots.
 */
export function chooseTwoShot(haru: readonly number[], npc: readonly number[], o: TwoShotOpts, pick: TwoShotPick): TwoShotChoice | null {
  const lift = pick.subjectLift ?? 0.04;
  const up = (q: readonly number[]): number[] => [q[0] ?? 0, (q[1] ?? 0) + lift, q[2] ?? 0];
  const [xMin, xMax] = pick.band;
  const clearFor = (pose: ShotPose, h: readonly number[]): boolean =>
    pairInFrame(pose, pick.aspect, h, npc, xMin, xMax) && foregroundHits(pose, pick.aspect, [up(h), up(npc)], pick.clutter) === 0;
  const slack = slackPoints(haru).slice(1);
  let robust: TwoShotChoice | null = null;
  let clear: TwoShotChoice | null = null;
  let least: TwoShotChoice | null = null;
  const params = twoShotParams(o);
  for (let i = 0; i < params.length; i++) {
    const param = params[i]!;
    const pose = twoShotPose(haru, npc, param);
    if (!pairInFrame(pose, pick.aspect, haru, npc, xMin, xMax)) continue;
    if (pick.blocked?.(pose)) continue;
    const hits = foregroundHits(pose, pick.aspect, [up(haru), up(npc)], pick.clutter);
    if (hits > 0) {
      if (!least || hits < least.clutter) least = { pose, clutter: hits, robust: false, stable: false, index: i };
      continue;
    }
    if (!slack.every((q) => clearFor(pose, q))) {
      clear ??= { pose, clutter: 0, robust: false, stable: false, index: i };
      continue;
    }
    if (slack.every((q) => clearFor(twoShotPose(q, npc, param), q))) return { pose, clutter: 0, robust: true, stable: true, index: i };
    robust ??= { pose, clutter: 0, robust: true, stable: false, index: i };
  }
  return robust ?? clear ?? least;
}

/** A framing around Haru for a hub menu (P2-027): the swings and distances tried in order, and the camera and look heights. */
export interface MenuShotSpec {
  fov: number;
  /** Camera distances from Haru's feet (m), tried in order. */
  dists: readonly number[];
  /** Swings off straight ahead of his nose (radians), tried in order at each distance. */
  swings: readonly number[];
  /** Camera height and look point over his feet (m). */
  height: number;
  lookUp: number;
}

/** The wardrobe preview: a close camera in front of Haru, low, a little to one side (both lenses of a pair of sunglasses show); negative swings first (his nose points right on screen). */
export const WARDROBE_SHOT: MenuShotSpec = { fov: 40, dists: [0.45, 0.38], swings: [-0.22, 0.22, -0.5, 0.5, -0.9, 0.9], height: 0.12, lookUp: 0.05 };

/** The shop: over Haru's shoulder at the stall he faces, so the stall and Haru both show beside the card. */
export const SHOP_SHOT: MenuShotSpec = { fov: 50, dists: [0.62, 0.48], swings: [Math.PI - 0.6, -(Math.PI - 0.6), Math.PI - 1, -(Math.PI - 1), Math.PI], height: 0.3, lookUp: 0.13 };

export interface PreviewOpts {
  aspect: number;
  /** Where Haru sits on screen (0.5 centre; screenY from the top). */
  screenX?: number;
  screenY?: number;
}

/**
 * Camera poses round Haru (facing `yaw`) for a hub menu (P2-027), best first: each swing of `spec` at the first distance,
 * then at the next. `screenX` and `screenY` shift the look point so Haru sits left of the menu card (wide screens) or above
 * it (phones). The caller keeps the first one the walls leave open.
 */
export function menuShots(feet: readonly number[], yaw: number, o: PreviewOpts, spec: MenuShotSpec = WARDROBE_SHOT): ShotPose[] {
  const [fx = 0, fy = 0, fz = 0] = feet;
  const tanHalf = Math.tan(((spec.fov / 2) * Math.PI) / 180);
  const out: ShotPose[] = [];
  for (const dist of spec.dists) {
    for (const swing of spec.swings) {
      const a = yaw + swing;
      const px = fx + Math.sin(a) * dist;
      const pz = fz + Math.cos(a) * dist;
      const py = fy + spec.height;
      let tx = fx;
      let ty = fy + spec.lookUp;
      let tz = fz;
      const d = Math.hypot(tx - px, ty - py, tz - pz);
      const rl = Math.hypot(tx - px, tz - pz) || 1;
      // Camera right = forward x up: (-forward z, forward x) on the floor.
      const rx = -(tz - pz) / rl;
      const rz = (tx - px) / rl;
      const shift = (0.5 - (o.screenX ?? 0.5)) * 2 * tanHalf * o.aspect * d;
      tx += rx * shift;
      tz += rz * shift;
      ty -= (0.5 - (o.screenY ?? 0.5)) * 2 * tanHalf * d;
      out.push({ pos: [px, py, pz], target: [tx, ty, tz], fov: spec.fov });
    }
  }
  return out;
}

/** The yaw that turns Haru's back to a point (the wardrobe), so he faces into the room for the preview. */
export const faceAwayFrom = (feet: readonly number[], from: readonly [number, number]): number => Math.atan2((feet[0] ?? 0) - from[0], (feet[2] ?? 0) - from[1]);
