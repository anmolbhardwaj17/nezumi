import { LINE_GAP_SEC, lineSeconds, type DialogueLine } from './dialogue';

/**
 * Cutscene data and its pure timeline (P2-032). A cutscene is JSON in `src/data/cutscenes/<id>.json`: a list of shots,
 * each a camera framing in a region (anchor based poses, an optional rail between two poses) or a painted still (an image
 * asset id with a slow pan), with dialogue lines by id, actor actions on the player rat and an optional chapter card.
 * Everything here is pure (no three, no DOM) so the timing, the poses, the pan and the skip hold are unit tested;
 * `cutscenePlayer.ts` plays it in the game.
 */

export type Vec3 = [number, number, number];
export type EaseName = 'linear' | 'in' | 'out' | 'inOut';

/** Eases 0..1 (clamped). `inOut` is a smoothstep, `in` and `out` are quadratic. */
export function ease(name: EaseName | undefined, u: number): number {
  const x = Math.min(1, Math.max(0, u));
  switch (name ?? 'inOut') {
    case 'linear':
      return x;
    case 'in':
      return x * x;
    case 'out':
      return 1 - (1 - x) * (1 - x);
    default:
      return x * x * (3 - 2 * x);
  }
}

/**
 * A camera pose relative to an anchor (yaw 0 faces +z): the camera sits `dist` m from the anchor at `height` m over it,
 * `angle` degrees round from the anchor's facing (0: in front of it looking back at it, 180: behind it), and looks at the
 * anchor (or `look`) `look.height` m up. `at` / `look.at` are world points instead. `fov` in degrees.
 */
export interface CameraPose {
  anchor?: string;
  at?: Vec3;
  dist?: number;
  height?: number;
  angle?: number;
  look?: { anchor?: string; at?: Vec3; height?: number };
  fov?: number;
}

/** A shot's camera: one pose, or a rail from `from` to `to` over the shot with an ease. */
export interface CameraMove {
  from: CameraPose;
  to?: CameraPose;
  ease?: EaseName;
}

/** Painted still pan: the view centre (0..1 of the image) and zoom at the start and the end of the shot. */
export interface PanSpec {
  from?: [number, number, number];
  to?: [number, number, number];
  ease?: EaseName;
}

export type ActorDo = 'place' | 'walk' | 'pose' | 'lookAt' | 'equip';

/**
 * Something an actor does in a shot. Entries with a `do` are played; entries with only an `action` text are direction
 * notes for the writers (CH1_intro, CH1_end) and are skipped. Only the player rat (`haru`, `player`) is driven today.
 * `t` is seconds into the shot (default 0).
 */
export interface ActorAction {
  who: string;
  action?: string;
  do?: ActorDo;
  t?: number;
  anchor?: string;
  /** `walk`: how it moves (default walk). */
  mode?: 'walk' | 'sneak' | 'sprint';
  /** `pose`: a rat state (`idle`, `sneak`, `sit` ...) or null to hand the pose back. */
  state?: string | null;
  /** `lookAt`: where the head turns (an anchor or a world point, plus a height), null to stop. */
  target?: { anchor?: string; at?: Vec3; height?: number } | null;
  /** `equip`: a cosmetic slot and id (null takes it off). */
  slot?: string;
  cosmetic?: string | null;
}

export interface ShotDef {
  id: string;
  /** Where the shot is: a region and an anchor (3D), or an image asset id (a painted still). */
  place?: { region?: string; anchor?: string; image?: string };
  /** Minimum length in seconds; lines can make the shot longer. */
  duration?: number;
  camera?: CameraMove;
  pan?: PanSpec;
  /** A dialogue id, played from the shot start (`lines` filters it to those line ids). */
  dialogue?: string;
  /** Line ids to play (with `dialogue`: a filter; alone: looked up in their dialogue files). */
  lines?: string[];
  /** Seconds from the shot start to the first line. */
  lineDelay?: number;
  actors?: ActorAction[];
  /** The in-game chapter card, shown when this shot starts (the cutscene waits for it). */
  card?: { chapter: number; kind?: 'start' | 'complete' };
  /** Director's note (not played). */
  framing?: string;
}

/** A chapter card after a shot (the CH1_intro form). */
export interface CardDef {
  id?: string;
  after: string;
  chapter?: number;
  kind?: 'start' | 'complete';
  duration?: number;
}

export interface CutsceneDef {
  id: string;
  mission?: string;
  note?: string;
  /** Letterbox bars (default on). */
  letterbox?: boolean;
  /** Region for shots that name none. */
  region?: string;
  shots: ShotDef[];
  cards?: CardDef[];
  /** Fade from black at the start and to black at the end (seconds). */
  fadeIn?: number;
  fadeOut?: number;
}

export const CUT = {
  /** A shot with no duration and no lines. */
  defaultShot: 3,
  /** Seconds before a shot's first line, and after its last. */
  lineDelay: 0.5,
  tail: 0.4,
  fadeIn: 0.5,
  fadeOut: 0.45,
  /** Hold confirm this long to skip. */
  skipHold: 1,
  /** Chapter card length used for planning (the card runs on its own clock, `CARD.total`). */
  card: 3.6,
  /** Default framing round an anchor (a slow push in from a low three quarter view). */
  pose: { dist: 0.85, height: 0.3, angle: 35, lookHeight: 0.06, fov: 50 },
} as const;

/** Reads a cutscene file, filling defaults; null when it is not a cutscene at all. */
export function parseCutscene(raw: unknown): CutsceneDef | null {
  const r = raw as Partial<CutsceneDef> | null;
  if (!r || typeof r.id !== 'string' || !Array.isArray(r.shots)) return null;
  const shots = r.shots.filter((s): s is ShotDef => !!s && typeof (s as ShotDef).id === 'string');
  // A card listed `after` a shot (the CH1_intro form) becomes a card shot right after it.
  const out: ShotDef[] = [];
  for (const s of shots) {
    out.push(s);
    for (const c of Array.isArray(r.cards) ? r.cards : []) {
      if (c && c.after === s.id) out.push({ id: c.id ?? `${s.id}_card`, duration: 0, card: { chapter: c.chapter ?? 1, kind: c.kind ?? 'start' } });
    }
  }
  return { ...r, id: r.id, shots: out } as CutsceneDef;
}

/** Problems with a cutscene (unknown actions, empty shots); an empty list means it can play. */
export function validateCutscene(def: CutsceneDef): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  if (def.shots.length === 0) out.push(`${def.id}: no shots`);
  for (const s of def.shots) {
    if (ids.has(s.id)) out.push(`${def.id}: duplicate shot ${s.id}`);
    ids.add(s.id);
    if (!s.card && !s.place?.image && !s.place?.anchor && !s.camera) out.push(`${s.id}: no place, image or camera`);
    for (const a of s.actors ?? []) {
      if (a.do && !['place', 'walk', 'pose', 'lookAt', 'equip'].includes(a.do)) out.push(`${s.id}: unknown actor action ${a.do}`);
      if ((a.do === 'place' || a.do === 'walk') && !a.anchor) out.push(`${s.id}: ${a.do} needs an anchor`);
    }
  }
  return out;
}

export interface TimedLine {
  id: string | null;
  start: number;
  end: number;
  /** Seconds the subtitle is up (voice length plus 0.25, else the line's duration, else the estimate). */
  seconds: number;
}

export interface TimedShot {
  id: string;
  index: number;
  start: number;
  end: number;
  lines: TimedLine[];
  card: { chapter: number; kind: 'start' | 'complete' } | null;
  still: boolean;
}

export interface Timeline {
  shots: TimedShot[];
  total: number;
}

/**
 * Seconds a line is up: the voice file's length plus a short tail when it is known (`voiceSeconds`), else the line's own
 * `duration`, else the estimate from the text. The same rule as `DialogueRunner`.
 */
export function cutLineSeconds(line: DialogueLine, voiceSeconds?: (voice: string) => number | null): number {
  const v = line.voice && voiceSeconds ? voiceSeconds(line.voice) : null;
  return v !== null && v !== undefined ? v + 0.25 : lineSeconds(line);
}

/**
 * The cutscene's timeline: every shot's start and end and every line's start and end, in seconds from the start. A shot
 * lasts its `duration`, or longer when its lines need it (first line after `lineDelay`, a gap after each line, a tail);
 * a card shot plans `CUT.card`. `linesOf(shot)` gives the lines the shot plays (empty when none or not loaded).
 */
export function buildTimeline(def: CutsceneDef, linesOf: (shot: ShotDef) => readonly DialogueLine[], voiceSeconds?: (voice: string) => number | null): Timeline {
  let t = 0;
  const shots: TimedShot[] = def.shots.map((s, index) => {
    const start = t;
    const lines: TimedLine[] = [];
    let lt = start + (s.lineDelay ?? CUT.lineDelay);
    for (const line of linesOf(s)) {
      const seconds = cutLineSeconds(line, voiceSeconds);
      lines.push({ id: line.id ?? null, start: lt, end: lt + seconds, seconds });
      lt += seconds + LINE_GAP_SEC;
    }
    const need = lines.length ? lt - LINE_GAP_SEC + CUT.tail - start : 0;
    const base = s.card ? CUT.card : (s.duration ?? (lines.length ? 0 : CUT.defaultShot));
    const len = Math.max(base, need);
    t = start + len;
    return { id: s.id, index, start, end: t, lines, card: s.card ? { chapter: s.card.chapter, kind: s.card.kind ?? 'start' } : null, still: !!s.place?.image };
  });
  return { shots, total: t };
}

/** The shot at time `t` and how far through it (0..1); past the end: the last shot at 1. */
export function shotAt(tl: Timeline, t: number): { index: number; u: number } {
  for (let i = 0; i < tl.shots.length; i++) {
    const s = tl.shots[i] as TimedShot;
    if (t < s.end || i === tl.shots.length - 1) return { index: i, u: s.end > s.start ? Math.min(1, Math.max(0, (t - s.start) / (s.end - s.start))) : 1 };
  }
  return { index: -1, u: 1 };
}

/** Opacity of the black fade at time `t` (fade in from black at the start, out to black at the end). */
export function fadeAt(tl: Timeline, t: number, fadeIn: number = CUT.fadeIn, fadeOut: number = CUT.fadeOut): number {
  const a = fadeIn > 0 ? 1 - Math.min(1, Math.max(0, t / fadeIn)) : 0;
  const b = fadeOut > 0 ? Math.min(1, Math.max(0, (t - (tl.total - fadeOut)) / fadeOut)) : 0;
  return Math.max(a, b);
}

// ---- Camera poses ------------------------------------------------------------------------------------------------

export interface AnchorPose {
  pos: Vec3;
  yaw: number;
}

export interface CamPose {
  pos: Vec3;
  target: Vec3;
  fov: number;
}

/** A pose in world space, or null when its anchor is unknown in this region. */
export function evalPose(p: CameraPose, anchor: (name: string) => AnchorPose | null, fallbackAnchor?: string): CamPose | null {
  const name = p.anchor ?? fallbackAnchor;
  const base = p.at ? null : name ? anchor(name) : null;
  if (!p.at && !base) return null;
  const d = CUT.pose;
  let pos: Vec3;
  if (p.at) pos = [...p.at];
  else {
    const b = base as AnchorPose;
    const a = b.yaw + ((p.angle ?? d.angle) * Math.PI) / 180;
    const dist = p.dist ?? d.dist;
    pos = [b.pos[0] + Math.sin(a) * dist, b.pos[1] + (p.height ?? d.height), b.pos[2] + Math.cos(a) * dist];
  }
  let target: Vec3;
  const lh = p.look?.height ?? d.lookHeight;
  if (p.look?.at) target = [p.look.at[0], p.look.at[1] + (p.look.height ?? 0), p.look.at[2]];
  else {
    const la = p.look?.anchor ? anchor(p.look.anchor) : base;
    if (!la) return null;
    target = [la.pos[0], la.pos[1] + lh, la.pos[2]];
  }
  return { pos, target, fov: p.fov ?? d.fov };
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** A point on the rail between two resolved poses (eased). */
export function railAt(from: CamPose, to: CamPose | null, u: number, e?: EaseName): CamPose {
  if (!to) return from;
  const k = ease(e, u);
  return { pos: lerp3(from.pos, to.pos, k), target: lerp3(from.target, to.target, k), fov: lerp(from.fov, to.fov, k) };
}

/** The camera of a shot without one: round its anchor, a slow push in. */
export function defaultMove(anchorName: string): CameraMove {
  const d = CUT.pose;
  return { from: { anchor: anchorName, dist: d.dist, height: d.height, angle: d.angle }, to: { anchor: anchorName, dist: d.dist * 0.82, height: d.height * 0.9, angle: d.angle - 8 }, ease: 'inOut' };
}

export interface ProbeResult {
  inside: boolean;
  lineBlocked: boolean;
  /** Distance from the target to the first hit along the line, when blocked. */
  hit: number | null;
}

export type CamFallback = 'none' | 'pulled' | 'above' | 'failed';

/**
 * Checks a pose against the world and finds a safe one when it is blocked: first the camera is pulled in along its line
 * to just short of the hit (not closer than 0.22 m), then it goes up over the target (0.75 m, a little back toward where it
 * was). `probe(pos, target)` asks the physics world. `failed` keeps the last try (nothing was clear).
 */
export function safePose(p: CamPose, probe: (pos: Vec3, target: Vec3) => ProbeResult): { pose: CamPose; fallback: CamFallback } {
  const ok = (q: CamPose): ProbeResult => probe(q.pos, q.target);
  const first = ok(p);
  if (!first.inside && !first.lineBlocked) return { pose: p, fallback: 'none' };
  const dx = p.pos[0] - p.target[0];
  const dy = p.pos[1] - p.target[1];
  const dz = p.pos[2] - p.target[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  if (first.hit !== null) {
    const d = Math.max(0.22, first.hit - 0.06);
    if (d < len) {
      const pulled: CamPose = { ...p, pos: [p.target[0] + (dx / len) * d, p.target[1] + (dy / len) * d, p.target[2] + (dz / len) * d] };
      const r = ok(pulled);
      if (!r.inside && !r.lineBlocked) return { pose: pulled, fallback: 'pulled' };
    }
  }
  const h = Math.hypot(dx, dz) || 1;
  const above: CamPose = { ...p, pos: [p.target[0] + (dx / h) * 0.2, p.target[1] + 0.75, p.target[2] + (dz / h) * 0.2] };
  const r = ok(above);
  return { pose: above, fallback: !r.inside && !r.lineBlocked ? 'above' : 'failed' };
}

// ---- Painted still pan ----------------------------------------------------------------------------------------------

export const DEFAULT_PAN: Required<Pick<PanSpec, 'from' | 'to'>> = { from: [0.3, 0.5, 1.14], to: [0.7, 0.45, 1.2] };

/** View centre (0..1 of the image) and zoom at `u` through the shot. */
export function panAt(pan: PanSpec | undefined, u: number): [number, number, number] {
  const a = pan?.from ?? DEFAULT_PAN.from;
  const b = pan?.to ?? DEFAULT_PAN.to;
  const k = ease(pan?.ease ?? 'linear', u);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), Math.max(1, lerp(a[2], b[2], k))];
}

/**
 * CSS transform that shows a cover-fitted image zoomed by `z` about its middle and moved so the view is centred on
 * (cx, cy) of the zoomed image: at cx 0 the left edge of the image meets the left edge of the screen, never a gap.
 */
export function panTransform(cx: number, cy: number, z: number): string {
  const zz = Math.max(1, z);
  const k = (1 - 1 / zz) * 100;
  const tx = (0.5 - Math.min(1, Math.max(0, cx))) * k;
  const ty = (0.5 - Math.min(1, Math.max(0, cy))) * k;
  return `scale(${zz.toFixed(4)}) translate(${tx.toFixed(3)}%, ${ty.toFixed(3)}%)`;
}

// ---- Skip by holding confirm -----------------------------------------------------------------------------------------

/**
 * Hold confirm for `CUT.skipHold` seconds to skip. A press that was already down when the cutscene started does not count
 * until it is let go once (the press that started the game or closed a menu); letting go before the time resets it.
 */
export class SkipHold {
  private armed = false;
  private held = 0;
  done = false;

  constructor(private readonly need: number = CUT.skipHold) {}

  /** Per frame with the confirm button state and the real seconds since the last frame. True on the frame it skips. */
  update(down: boolean, dt: number): boolean {
    if (this.done) return false;
    if (!down) {
      this.armed = true;
      this.held = 0;
      return false;
    }
    if (!this.armed) return false;
    this.held += Math.max(0, dt);
    if (this.held >= this.need) {
      this.done = true;
      return true;
    }
    return false;
  }

  /** 0..1 of the hold (the prompt's ring). */
  get progress(): number {
    return this.done ? 1 : Math.min(1, this.held / this.need);
  }
}
