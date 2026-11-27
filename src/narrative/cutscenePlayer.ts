import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import type { SfxId } from '../assets/ids.generated';
import type { GradeLift } from '../render/grade';
import type { DialogueLine } from './dialogue';
import { frameTraceEvent, frameTraceOn } from '../debug/frameProbe';
import {
  buildTimeline,
  castOf,
  castLooksOf,
  castDressOf,
  castHumansOf,
  type CastDress,
  CUT,
  defaultMove,
  evalPose,
  fadeAt,
  isPlayerName,
  captionAt,
  CAPTION,
  panAt,
  panTransform,
  swayAt,
  pushBack,
  railAt,
  railU,
  safePose,
  shotAt,
  SkipHold,
  type ActorAction,
  type CameraPose,
  type HumanActDef,
  type HoldDef,
  type AnchorPose,
  type CamFallback,
  type CamPose,
  type CaptionFrame,
  type CutsceneDef,
  type LensFx,
  type StillFx,
  type ProbeResult,
  type ShotDef,
  type Timeline,
  type Vec3,
} from './cutscene';

/**
 * How a shot's region is loaded: `variant` the look the cutscene asks for; `free` (the cutscene's `freeRegions`) lets it
 * load while a mission runs; `carried` (P7-258) a human of the cutscene there carries a flashlight (the region's carrier
 * lights are shown before its programs are compiled, so his light recompiles nothing at the cut).
 */
export interface RegionLoadOpts {
  variant?: Record<string, string>;
  free?: boolean;
  carried?: boolean;
}

/** What the sequencer drives. main.ts builds it from the region runtime, the input manager, the dialogue system and the UI. */
export interface CutsceneHost {
  bus: EventBus<GameEvents>;
  regionId(): string | undefined;
  /**
   * Loads another region for a shot (absent or rejecting: the shot shows a painted placeholder instead). `variant` is the
   * look the cutscene asks for; `free` (the cutscene's `freeRegions`) lets it load while a mission runs.
   */
  loadRegion?(id: string, o?: RegionLoadOpts): Promise<boolean>;
  /**
   * P7-258: builds the region of a coming shot in the background and makes it ready (same arguments as `loadRegion`), so
   * the cut to it is a short swap. Resolves true once it is ready, false when it was not built (memory, a mission).
   */
  preloadRegion?(id: string, o?: RegionLoadOpts): Promise<boolean>;
  /** P7-258: what `preloadRegion` built and the cutscene did not use goes (its end, a skip). */
  dropPreloaded?(): void;
  /** P7-258: the picture is under a screen (the loading screen): a look ahead's delay counts only the time a shot is seen. */
  covered?(): boolean;
  /** Resolves once the frame on screen shows what the view was just set to (the black dip before a region load). */
  painted?(): Promise<void>;
  /** P2-121: the follow camera's framing of the player rat where it stands now (null without a player). */
  followPose?(o?: { subtitle?: boolean }): CamPose | null;
  anchor(name: string): AnchorPose | null;
  probe(pos: Vec3, target: Vec3): ProbeResult;
  /**
   * The cutscene camera (null hands the camera back to the follow rig). `opts.lines`: the shot plays lines, so the host
   * keeps the rat above the subtitle box (P2-174, `liftOverSubtitle`).
   */
  setCamera(pose: CamPose | null, opts?: { lines: boolean; tilt?: number }): void;
  /** P2-181: a shot's render only exposure lift (`ShotDef.exposure`), 1 when the shot has none and at the end. */
  setExposure?(k: number): void;
  /** P7-097: a shot's render only grade lift (`ShotDef.grade`), null when the shot has none and at the end. */
  setGrade?(lift: GradeLift | null): void;
  /** P2B-023: a shot's rain streaks (`ShotDef.rain`), null when the shot has none and at the end. */
  setRain?(amount: number | null): void;
  /**
   * P7-305: a full warm up of the scene on screen (every program in it, culling off), run under the screen that covers a
   * cutscene's first region load once its first shot is staged (the cast, a carried prop, the shot's rain), so the first
   * seen second compiles nothing.
   */
  warmCut?(): void;
  /** P7-305: renders the chatter of lines said soon (the opening shot's and the next one's) under the same cover. */
  prepareLines?(lines: readonly DialogueLine[]): void;
  /**
   * P7-357: loads voice clips ahead (a cutscene's shots under its cover, then the next shots as it plays). Resolves with how many
   * are ready when all are or after `waitMs`; never rejects.
   */
  preloadVoices?(ids: readonly string[], o?: { urgent?: boolean; waitMs?: number }): Promise<number>;
  /**
   * P7-305 attempt 3: draws one frame from the next shot's first camera pose (then the frame on screen as usual), so a plain
   * cut in the same region makes and uploads nothing the new view needs. Returns its ms.
   */
  prewarmView?(pose: CamPose): number;
  /** P2B-023: a shot's key light (`ShotDef.key`), null when the shot has none and at the end. */
  setKey?(key: { at: [number, number, number]; scale?: number; side?: number } | null): void;
  /**
   * P3-036: the region's own staging (`ActorAction.stage`, `BuiltRegion.cutsceneStage`); null resets it (the end). `instant`:
   * the end state at once (a start mid cutscene applies earlier shots' actions).
   */
  stage?(args: Record<string, unknown> | null, o?: { instant?: boolean }): void;
  player: {
    feet(): Vec3Tuple | null;
    place(anchor: string): boolean;
    pose(state: string | null): boolean;
    lookAt(p: Vec3Tuple | null): void;
    /** `keep`: equipped in the save too, so it stays on after the cutscene. */
    equip(slot: string, id: string | null, keep?: boolean): boolean;
    moveYaw(): number | null;
    /** A face preset (`sleepy` shuts the eyes), null for neutral. */
    face?(preset: string | null): boolean;
    /** P7-222: a prop in the mouth (`capsule`), null empties it (no drop). */
    carry?(prop: string | null): boolean;
  };
  /** P2-121: clan rats, props and staged humans (`CutsceneCast`); absent: only the player rat acts. */
  cast?: CastHost;
  input: {
    mute(on: boolean): void;
    script(action: 'move' | 'sneak' | 'sprint', value: number | { x: number; y: number } | null): void;
    confirmDown(): boolean;
  };
  dialogue: {
    play(id: string, filter?: (line: DialogueLine) => boolean): Promise<boolean>;
    playLines(shotId: string, lines: DialogueLine[]): Promise<boolean>;
    stop(): void;
    readonly active: boolean;
    readonly currentId: string | null;
    /** P7-357: the line on screen waits for its voice file (a slow network): the shot holds its clock meanwhile. */
    readonly holding?: boolean;
    /** P7-435: the id of the line on screen now, or null (an inset card follows it). */
    readonly lineId?: string | null;
  };
  /** The lines a shot will play (its dialogue, filtered by `lines`, or the `lines` looked up by id). */
  linesFor(shot: ShotDef): Promise<DialogueLine[]>;
  /** The chapter card; `last`: nothing of the cutscene comes after it (the story flow may cover the screen as it leaves). */
  chapterCard(chapter: number, kind: 'start' | 'complete', o?: { last: boolean }): Promise<void>;
  view: {
    show(letterbox: boolean): void;
    hide(): void;
    setBars(k: number): void;
    setFade(a: number): void;
    setStill(still: { id: string; url: string | null; transform: string; fx?: StillFx; time?: number; pan?: [number, number, number] } | null): void;
    setSkip(progress: number): void;
    /** P7-222: the shot's captions on screen now (empty: none). */
    setCaptions?(caps: CaptionFrame[]): void;
    /** P7-305: a 3D shot's lens layer (`ShotDef.lens`) at the shot's clock, or null. */
    setLens?(lens: { fx: LensFx; time: number } | null): void;
    /**
     * P7-305 attempt 3: lays the captions soon to show out once under the screen that covers the start (their fonts loaded,
     * text shaped and drawn), so a caption's first frame lays out nothing new.
     */
    prepareCaptions?(caps: CaptionFrame[]): void;
    /** P7-435: the inset card of a speaker not in the shot (`CutsceneDef.insets`), or null for none. */
    setInset?(inset: { id: string; url: string | null; side: 'left' | 'right' } | null): void;
  };
  hud(on: boolean): void;
  imageUrl(id: string): string | null;
  /** Regions that exist as modules (a shot in an unbuilt region shows a painted placeholder). */
  regionExists(id: string): boolean;
}

/** The cast as the sequencer sees it (src/narrative/cutsceneCast.ts implements it over the region). */
export interface CastHost {
  /**
   * Meshes the cast's looks under the screen that covers the start. P7-216 `dress`: the cosmetics put on cast rats later by
   * `equip` (and `pass` with a `cosmetic`), built and skinned on each when it is placed, so the swap is free mid cutscene.
   */
  warm(names: readonly string[], dress?: ReadonlyArray<CastDress>, humans?: readonly string[]): void;
  /** P7-225: after a cut stages a human: draws the scene once under the black dip so his programs are ready. */
  warmHumans?(): void;
  /** P7-399: the placed cast's programs only (no full warm up); false when it cannot. */
  warmPlaced?(): boolean;
  /** P7-399: a coming cutscene's cast made ahead (shapes in a worker, outfit pieces one per `next()`). */
  ahead?(names: readonly string[], next: () => Promise<void>): Promise<unknown>;
  /** `look` (P7-169): the rat variant drawn instead of the name's own. */
  place(who: string, pos: Vec3Tuple, yaw: number, look?: string): boolean;
  pose(who: string, state: string | null, rear?: boolean): boolean;
  lookAt(who: string, p: Vec3Tuple | null): boolean;
  face(who: string, preset: string | null): boolean;
  /** P6-026: a cast rat walks to a point (`at` or an anchor); `instant` when a jump past the shot runs it. */
  walkTo?(who: string, pos: Vec3Tuple, mode: 'walk' | 'sneak' | 'sprint', instant?: boolean): boolean;
  remove(who: string): boolean;
  prop(id: string, kind: string | undefined, pos: Vec3Tuple, yaw: number, rot?: Vec3Tuple, scale?: number): boolean;
  hideProp(id: string): boolean;
  human(who: string, archetype: string, anchor: string, flashlight: boolean, seat?: ActorAction['seat'], bare?: boolean): boolean;
  act(who: string, a: HumanActDef | null): boolean;
  /** P2-181: a prop in a cast rat's front paws (`item` null lets go), optionally pouring into a point. */
  hold?(who: string, h: HoldDef): boolean;
  /** P6-040: a cosmetic on a cast rat (`id` null takes the slot off). */
  equip?(who: string, slot: string, id: string | null): boolean;
  /** P7-169: the cosmetic in `slot` travels from one cast rat to another over `dur` s, put on as `id` (`instant`: at once). */
  pass?(from: string, to: string, slot: string, id: string | null, dur: number, instant?: boolean, rot?: Vec3Tuple): boolean;
  /** P6-040: a cast rat's feet, for a sound played on it. */
  feetOf?(who: string): Vec3Tuple | null;
  /** P3-032: hides the region's objects of these names until `clear()` (`CutsceneDef.hide`). */
  hideRegion?(names: readonly string[]): void;
  step(dt: number): void;
  clear(): void;
}

export interface CutsceneResult {
  id: string;
  skipped: boolean;
  /** True when no cutscene with this id exists (nothing played). */
  missing?: boolean;
}

interface ShotState {
  index: number;
  def: ShotDef;
  from: CamPose | null;
  to: CamPose | null;
  fallback: CamFallback | 'anchor';
  still: boolean;
  clear: boolean;
  done: Set<number>;
  dialogue: string | null;
}

/** Bars slide in and out over this long (s). */
const BAR_SEC = 0.4;

/** P7-191: the bars are gone this long (s) before a trailing chapter card, so the last frames before it are bare. */
const BAR_CARD_LEAD = 0.2;

/** P7-191 (pure): when the letterbox bars are gone: just before the trailing chapter cards, else the timeline's end. */
export function barsEnd(tl: Timeline): number {
  let end = tl.total;
  for (let i = tl.shots.length - 1; i >= 0; i--) {
    const s = tl.shots[i];
    if (!s || !s.card) break;
    end = s.start - BAR_CARD_LEAD;
  }
  return end;
}
/** P2-121: after a region load inside a cutscene the picture comes up from black over this long (real seconds). */
const DIP_IN = 0.45;
/**
 * P7-258: sim seconds into a shot before the next shot's region starts building in the background (the shot's first
 * second seen stays free of that work, with a margin for the dip's ease in), at most this share of a short shot.
 */
const AHEAD_AFTER = 1.5;
const AHEAD_SHARE = 0.3;
/**
 * P7-305: at most this many sim seconds the clock waits at the start for the screen that covers it (New Game's loading
 * screen holds for its tip and fades out on the wall clock), so the first shot plays from its start in view. A cap, so a
 * cover that stays never stalls the cutscene.
 */
export const START_HOLD = 8;
/** P7-305 attempt 3: sim seconds before a shot's end that the next shot's view is drawn once ahead (a plain cut only). */
export const PREWARM_LEAD = 0.5;
/** P7-357: the first shots whose voice clips are waited for before a cutscene starts (and kept loaded ahead while it plays), the longest wait (wall ms) under a cover and without one, and how many later clips load in the background. */
export const VOICE_FIRST_SHOTS = 3;
export const VOICE_WAIT_COVERED_MS = 3500;
export const VOICE_WAIT_MS = 1200;
const VOICE_BACKGROUND = 12;
/** P2-121: a hand over shot's subtitle tilt eases out over this long (sim seconds) after its last line. */
const HANDOVER_EASE = 1.2;


/**
 * Plays data driven cutscenes (P2-032) on the sim clock: shot camera poses on anchors (checked against the world with a
 * safe fallback), painted stills with a pan, dialogue lines through the DialogueSystem (voice and subtitles), actor
 * actions on the player rat and the cast (P2-121: clan rats, props, staged humans), letterbox bars, fades, the chapter
 * card. The HUD hides and gameplay input is muted while it runs; holding confirm for one second (or Skip in the pause
 * menu) skips to the cutscene's chapter cards (or the end when none are left), with the player's end state applied.
 * A shot in another region loads it behind a black dip. `step(dt)` runs in a fixed step; `frame(alpha, realDt)` per render frame.
 */
export class CutscenePlayer {
  private def: CutsceneDef | null = null;
  private tl: Timeline | null = null;
  private t = 0;
  private prevT = 0;
  private shot: ShotState | null = null;
  private hold = new SkipHold();
  private resolve: ((r: CutsceneResult) => void) | null = null;
  /** The clock waits (a chapter card, a region load). */
  private waiting = false;
  private walk: { anchor: string; mode: 'walk' | 'sneak' | 'sprint' } | null = null;
  private readonly log: Array<{ id: string; fallback: string; clear: boolean; still: boolean; cam: CamPose | null; t: number }> = [];
  private readonly history: Array<{ id: string; skipped: boolean; at: number }> = [];
  private ending = false;
  private lineCache = new Map<string, DialogueLine[]>();
  /** P2-121: a skip jumped to the cutscene's chapter cards (the result still says skipped). */
  private skippedToCards = false;
  /** The black dip of a region load: 1 while it loads, then (dipT counting real seconds) it eases out over `DIP_IN`. */
  private dip = 0;
  private dipT: number | null = null;
  /** P7-222: what the player rat carries for this cutscene (emptied at its end and before another region loads). */
  private carrying: string | null = null;
  /** P7-222: captions of the shot on screen that have started (their sounds played), by shot index and caption index. */
  private captionsStarted = new Set<string>();
  /** P7-222: the camera's last pose (caption sounds play there). */
  private lastCam: CamPose | null = null;
  /** P7-258: the regions built ahead for coming shots (by id), and the shot index that asked last. */
  private ahead = new Map<string, Promise<boolean>>();
  private aheadShot = -1;
  /** P7-305 attempt 3: the shot whose next view was drawn ahead, and what each such draw cost (debug). */
  private prewarmShot = -1;
  /** P7-305 attempt 3: the anchor the rat was last placed on in this cutscene (null after a region change or a walk). */
  private placedAt: string | null = null;
  private readonly prewarmLog: Array<{ shot: string; next: string; ms: number }> = [];
  /** P7-258: sim seconds the shot on screen has been seen (not under the loading screen). */
  private seenT = 0;
  /** P7-305: the clock's wait at the start for the cover to leave (sim s), and whether a frame has been seen yet. */
  private startHeld = 0;
  private seenAny = false;
  /** P7-399: the start's work is spread over frames while a cover hides it (`play`'s `spread`), and whether it still runs. */
  private spread = false;
  private starting = false;

  constructor(private readonly host: CutsceneHost) {}

  get playing(): boolean {
    return this.def !== null;
  }

  /** P7-399: the first shot is still being set up (its cast, camera and warm up); what covers the start waits for it. */
  get settingUp(): boolean {
    return this.def !== null && this.starting;
  }

  get id(): string | null {
    return this.def?.id ?? null;
  }

  /** P4-074: a painted still is on screen (its lines have no actors in the world to check). */
  get still(): boolean {
    return this.def !== null && this.shot?.still === true;
  }

  /** P2B-016: the playing cutscene's own music (undefined: none named, the music before it carries on; null: silence). */
  get music(): string | null | undefined {
    const def = this.def;
    if (!def) return undefined;
    // P6-040: a shot's own `music` holds from that shot on (the latest one at or before the shot on screen).
    for (let i = this.shot?.index ?? -1; i >= 0; i--) {
      const m = def.shots[i]?.music;
      if (m !== undefined) return m;
    }
    return def.music;
  }

  /**
   * Plays a cutscene; resolves when it ends or is skipped. A second play while one runs skips the first. `from` (debug and
   * shots) starts at that shot, with the earlier shots' actions in the same region applied first.
   */
  async play(def: CutsceneDef, o: { from?: string; spread?: boolean } = {}): Promise<CutsceneResult> {
    if (this.def) this.finish(true);
    // Lines first (async file loads), so the timeline knows every line's time before the first frame.
    this.lineCache = new Map();
    await Promise.all(def.shots.map(async (s) => this.lineCache.set(s.id, await this.host.linesFor(s))));
    // P7-357: the voice clips of the first shots load before the first frame (under the cover that hides the start, a short wait
    // otherwise); the rest follow in the background and, shot by shot, as the cutscene plays. A late clip then only holds a shot.
    if (this.host.preloadVoices) {
      const first = def.shots.slice(0, VOICE_FIRST_SHOTS).flatMap((s) => this.voiceIds(s));
      void this.host.preloadVoices(def.shots.slice(VOICE_FIRST_SHOTS).flatMap((s) => this.voiceIds(s)).slice(0, VOICE_BACKGROUND));
      await this.host.preloadVoices(first, { urgent: true, waitMs: this.host.covered?.() ? VOICE_WAIT_COVERED_MS : VOICE_WAIT_MS });
    }
    this.def = def;
    this.tl = buildTimeline(def, (s) => this.lineCache.get(s.id) ?? []);
    this.t = 0;
    this.prevT = 0;
    this.shot = null;
    this.walk = null;
    this.ending = false;
    this.waiting = false;
    this.skippedToCards = false;
    this.dip = 0;
    this.dipT = null;
    this.carrying = null;
    this.captionsStarted = new Set();
    this.lastCam = null;
    this.ahead = new Map();
    this.aheadShot = -1;
    this.prewarmShot = -1;
    this.placedAt = null;
    this.prewarmLog.length = 0;
    this.startHeld = 0;
    this.seenAny = false;
    this.spread = o.spread === true;
    this.starting = true;
    this.pending = [];
    this.hold = new SkipHold();
    this.log.length = 0;
    // The cast's looks are meshed now (under the screen that covers the start), never mid shot.
    const tc = frameTraceOn() ? performance.now() : 0;
    this.host.cast?.warm([...castOf(def), ...castLooksOf(def)], castDressOf(def), castHumansOf(def));
    if (tc) frameTraceEvent('cut:castWarm', performance.now() - tc);
    // P3-032: region objects that stand in for the cast (the den's own sleepers under M16's four) step out for it.
    if (def.hide?.length) this.host.cast?.hideRegion?.(def.hide);
    this.host.input.mute(true);
    this.host.hud(false);
    this.host.view.show(def.letterbox !== false);
    this.host.bus.emit('cutscene:start', { id: def.id, shots: def.shots.length, seconds: Number(this.tl.total.toFixed(2)) });
    const done = new Promise<CutsceneResult>((r) => (this.resolve = r));
    let first = 0;
    const from = o.from ? def.shots.findIndex((s) => s.id === o.from) : -1;
    if (from > 0) {
      first = from;
      const region = this.regionOf(def.shots[from] as ShotDef);
      this.applyShots(0, from, (s) => this.regionOf(s) === region);
      this.t = this.prevT = this.tl.shots[from]?.start ?? 0;
    }
    if (this.spread && this.host.covered?.() && this.host.painted) {
      // P7-399: a spread start places its cast a frame after the task that started it (the card's leave ended the cutscene
      // before it in that same task). The clock waits meanwhile (no shot is entered yet).
      this.waiting = true;
      await this.host.painted();
      if (this.def !== def) return done;
      this.waiting = false;
    }
    await this.enter(first);
    return done;
  }

  /**
   * A player's skip (holding confirm, the pause menu's Skip cutscene): to the cutscene's chapter cards when some are still
   * to come (the intro's Chapter 1 card, the finale's two cards), else to the end. The player's actions of every shot left
   * out are applied (places, cosmetics: the finale's gold chain stays on).
   */
  skip(): void {
    const def = this.def;
    const tl = this.tl;
    if (!def || !tl || this.ending) return;
    const cur = this.shot?.index ?? 0;
    const next = this.shot?.def.card || this.waiting ? -1 : def.shots.findIndex((s, i) => i > cur && !!s.card);
    if (next < 0) {
      this.finish(true);
      return;
    }
    this.skippedToCards = true;
    this.applyShots(cur, next, () => true, true);
    this.stopOurLines();
    this.walk = null;
    this.releaseInput();
    this.shot = null;
    this.t = this.prevT = tl.shots[next]?.start ?? this.t;
    void this.enter(next);
  }

  /**
   * P7-399: the cast of a cutscene that plays later made ahead (call it under a cover, well before): its rats' shapes build in
   * a worker and their outfit pieces are made one per painted frame, so its start meshes nothing.
   */
  castAhead(def: CutsceneDef): Promise<unknown> {
    const next = (): Promise<void> => this.host.painted?.() ?? Promise.resolve();
    return this.host.cast?.ahead?.([...castOf(def), ...castLooksOf(def)], next) ?? Promise.resolve();
  }

  /** Ends at once with nothing more shown (the run that started it is going: a restart, an abandon, a quit). */
  stop(): void {
    if (this.def) this.finish(true);
  }

  /** Fixed step: the clock, the shot changes, actor actions, the walking rat, the cast's idle life. */
  step(dt: number): void {
    const def = this.def;
    const tl = this.tl;
    if (!def || !tl) return;
    this.host.cast?.step(dt);
    if (this.waiting) return;
    // P7-357: the line of this shot waits for its voice file (a slow network, up to about a second): the shot's clock waits too.
    if (this.host.dialogue.holding) {
      this.prevT = this.t;
      return;
    }
    // P7-305: before anything was seen, the clock waits for the screen that covers the start (at most START_HOLD s).
    if (!this.seenAny && this.shot) {
      if (this.host.covered?.() && this.startHeld < START_HOLD) {
        this.startHeld += dt;
        this.prevT = this.t;
        return;
      }
      this.seenAny = true;
    }
    this.prevT = this.t;
    let next = this.t + dt;
    const cur = this.shot;
    const ts = cur ? tl.shots[cur.index] : undefined;
    // A shot whose dialogue is still talking (a voice file longer than planned) holds until the dialogue ends.
    if (cur && ts && next >= ts.end && cur.dialogue && this.host.dialogue.active && this.host.dialogue.currentId === cur.dialogue) next = Math.max(this.t, ts.end - 1e-4);
    this.t = next;
    if (this.t >= tl.total) {
      this.finish(false);
      return;
    }
    const at = shotAt(tl, this.t);
    if (!cur || at.index !== cur.index) {
      void this.enter(at.index);
      return;
    }
    this.runActions(this.t - (ts?.start ?? 0));
    this.startCaptions(this.t - (ts?.start ?? 0));
    this.stepWalk();
    if (!this.host.covered?.()) this.seenT += dt;
    if (ts) this.stepAhead(this.seenT, ts.end - ts.start);
    if (ts) this.stepPrewarm(this.t - ts.start, ts.end - ts.start);
  }

  /**
   * P7-305 attempt 3: in a shot's last `PREWARM_LEAD` s, the next shot's first view is drawn once ahead when the cut to it is
   * a plain cut (same region, a 3D shot with a camera of its own): its programs, uploads and first draws are paid then, not on
   * the frame of the cut. Not under a cover (that frame is not seen anyway) and never twice for one shot.
   */
  private stepPrewarm(local: number, len: number): void {
    const def = this.def;
    const cur = this.shot;
    if (!def || !cur || !this.host.prewarmView || this.prewarmShot === cur.index || cur.still) return;
    if (local < len - PREWARM_LEAD || this.host.covered?.()) return;
    this.prewarmShot = cur.index;
    const next = def.shots[cur.index + 1];
    if (!next || next.card || next.place?.image) return;
    const region = this.regionOf(next);
    if (!region || region !== this.host.regionId()) return;
    const move = next.camera ?? (next.place?.anchor ? defaultMove(next.place.anchor) : null);
    if (!move || move.from.follow) return;
    const pose = evalPose(move.from, (n) => this.host.anchor(n), next.place?.anchor);
    if (!pose) return;
    const ms = this.host.prewarmView(pose);
    this.prewarmLog.push({ shot: cur.def.id, next: next.id, ms: Math.round(ms * 10) / 10 });
  }

  /**
   * P7-258: once a shot has been seen 1.5 s (under a third of a short one; `seen` leaves out the time under the loading
   * screen), the region of the next shot that plays in a region starts to build and warm in the background when it is not
   * the one on screen, so the cut to it only swaps under the black dip.
   */
  private stepAhead(seen: number, len: number): void {
    const def = this.def;
    const cur = this.shot;
    if (!def || !cur || !this.host.preloadRegion || this.aheadShot === cur.index) return;
    if (seen < Math.min(AHEAD_AFTER, AHEAD_SHARE * len)) return;
    this.aheadShot = cur.index;
    for (let i = cur.index + 1; i < def.shots.length; i++) {
      const s = def.shots[i] as ShotDef;
      const region = this.regionOf(s);
      if (!region) continue;
      if (region === this.host.regionId() || this.ahead.has(region) || !this.host.regionExists(region)) return;
      const p = this.host.preloadRegion(region, this.loadOpts(s)).catch(() => false);
      this.ahead.set(region, p);
      this.host.bus.emit('cutscene:ahead', { id: def.id, shot: cur.def.id, region });
      return;
    }
  }

  /** P7-222: a caption's sounds as it starts (on the sim clock; never on a jump past it). */
  private startCaptions(local: number): void {
    const cur = this.shot;
    if (!cur) return;
    (cur.def.captions ?? []).forEach((c, i) => {
      const key = `${cur.index}:${i}`;
      if (this.captionsStarted.has(key) || (c.t ?? 0) > local) return;
      this.captionsStarted.add(key);
      if (local - (c.t ?? 0) > 0.5) return; // started long ago (a start mid shot): silent
      const pos: Vec3Tuple = this.lastCam ? [this.lastCam.pos[0], this.lastCam.pos[1], this.lastCam.pos[2]] : (this.host.player.feet() ?? [0, 0, 0]);
      const type = c.sound === undefined ? CAPTION.typeSound : c.sound;
      if (type) this.host.bus.emit('sfx:play', { id: type as SfxId, pos, gain: 0.7 });
      if ((c.kind ?? 'rule') === 'rule') this.host.bus.emit('sfx:play', { id: CAPTION.ruleSound as SfxId, pos, gain: 0.8 });
      this.host.bus.emit('cutscene:caption', { id: this.def?.id ?? '', shot: cur.def.id, text: c.text, kind: c.kind ?? 'rule' });
    });
  }

  /** Render frame: camera on the rail, still pan, bars, fade, the skip hold. */
  frame(alpha: number, realDt: number): void {
    const tl = this.tl;
    const cur = this.shot;
    if (!this.def || !tl) return;
    if (this.hold.update(this.host.input.confirmDown(), Math.min(0.1, realDt))) {
      this.skip();
      if (!this.def) return;
    }
    this.host.view.setSkip(this.hold.progress);
    const t = this.waiting ? this.t : this.prevT + (this.t - this.prevT) * Math.min(1, Math.max(0, alpha));
    // P7-191: the bars leave before the trailing chapter cards (the intro's last frame then matches the game's first, which has none).
    const lb = Math.min(1, t / BAR_SEC, Math.max(0, (barsEnd(tl) - t) / BAR_SEC));
    this.host.view.setBars(this.def.letterbox === false ? 0 : Math.max(0, lb));
    if (this.dipT !== null) {
      this.dipT += Math.min(0.1, Math.max(0, realDt));
      this.dip = Math.max(0, 1 - this.dipT / DIP_IN);
      if (this.dip <= 0) this.dipT = null;
    }
    this.host.view.setFade(Math.max(this.dip, fadeAt(tl, t, this.def.fadeIn ?? CUT.fadeIn, this.def.fadeOut ?? CUT.fadeOut)));
    if (!cur) {
      this.host.view.setCaptions?.([]);
      this.host.view.setLens?.(null);
      this.host.view.setInset?.(null);
      return;
    }
    // P7-435: an inset card of an off screen speaker while its line is on screen (not over a card or a dip to black).
    {
      const ln = this.host.dialogue.lineId ?? null;
      const ins = ln && !cur.def.card && !this.waiting ? (this.def.insets ?? []).find((i) => i.line === ln) : undefined;
      const url = ins ? (this.host.imageUrl(ins.image) ?? (ins.fallback ? this.host.imageUrl(ins.fallback) : null)) : null;
      this.host.view.setInset?.(ins && url ? { id: ins.line, url, side: ins.side ?? 'left' } : null);
    }
    const ts = tl.shots[cur.index];
    const u = ts && ts.end > ts.start ? Math.min(1, Math.max(0, (t - ts.start) / (ts.end - ts.start))) : 1;
    const local = ts ? t - ts.start : 0;
    // P7-222: the shot's captions (typed on by its clock); none while the picture is dipped to black or a card shows.
    const caps: CaptionFrame[] = [];
    if (ts && !cur.def.card && !this.waiting) for (const c of cur.def.captions ?? []) {
      const f = captionAt(c, local, ts.end - ts.start);
      if (f) caps.push(f);
    }
    this.host.view.setCaptions?.(caps);
    // P7-305: a 3D shot's lens layer (rain on the lens, out of focus drops), by the shot's clock.
    this.host.view.setLens?.(!cur.still && cur.def.lens && !cur.def.card ? { fx: cur.def.lens, time: local } : null);
    if (cur.still) {
      const id = cur.def.place?.image ?? 'still';
      const [cx, cy, z] = panAt(cur.def.pan, u);
      this.host.view.setStill({ id, url: cur.def.place?.image ? this.host.imageUrl(cur.def.place.image) : null, transform: panTransform(cx, cy, z), ...(cur.def.stillFx ? { fx: cur.def.stillFx } : {}), time: local, pan: [cx, cy, z] });
    } else if (cur.from) {
      const lines = ts?.lines ?? [];
      // P2-121: a hand over shot eases its subtitle tilt out after its last line, so it ends on the camera play starts with.
      const last = lines[lines.length - 1];
      const k = cur.def.handover && last ? 1 - Math.min(1, Math.max(0, (t - last.end) / HANDOVER_EASE)) : 1;
      const ur = cur.def.camera?.hold && ts ? railU(local, ts.end - ts.start, cur.def.camera.hold) : u;
      let pose = railAt(cur.from, cur.to, ur, cur.def.camera?.ease);
      // P7-222: a hand held drift (never on a hand over: its last frame is the game camera's).
      const amp = cur.def.handover ? 0 : (cur.def.camera?.sway ?? 0);
      if (amp > 0) {
        const s = swayAt(t, amp);
        pose = { ...pose, pos: [pose.pos[0] + s.lens[0], pose.pos[1] + s.lens[1], pose.pos[2] + s.lens[2]], target: [pose.target[0] + s.aim[0], pose.target[1] + s.aim[1], pose.target[2] + s.aim[2]] };
      }
      this.lastCam = pose;
      this.host.setCamera(pose, { lines: lines.length > 0 && cur.def.lift !== false, tilt: k * k * (3 - 2 * k) });
    }
  }

  describe(): Record<string, unknown> {
    const tl = this.tl;
    return {
      playing: this.playing,
      id: this.id,
      t: Number(this.t.toFixed(3)),
      total: tl ? Number(tl.total.toFixed(3)) : null,
      shot: this.shot ? this.shot.def.id : null,
      shotIndex: this.shot?.index ?? null,
      /** Seconds into the current shot (a bot's still at a shot). */
      shotT: this.shot && tl ? Number(Math.max(0, this.t - (tl.shots[this.shot.index]?.start ?? 0)).toFixed(3)) : 0,
      waiting: this.waiting,
      dip: Number(this.dip.toFixed(3)),
      skippedToCards: this.skippedToCards,
      skipProgress: Number(this.hold.progress.toFixed(3)),
      timeline: tl ? tl.shots.map((s) => ({ id: s.id, start: Number(s.start.toFixed(3)), end: Number(s.end.toFixed(3)), lines: s.lines.map((l) => ({ id: l.id, start: Number(l.start.toFixed(3)), end: Number(l.end.toFixed(3)) })), card: s.card, still: s.still })) : null,
      shots: this.log.map((l) => ({ ...l })),
      history: this.history.map((h) => ({ ...h })),
      prewarmed: this.prewarmLog.map((p) => ({ ...p })),
    };
  }

  // ---- shots ------------------------------------------------------------------------------------------------------

  /** How shot `s`'s region loads (its look, free in a mission, a carried light in any shot of the cutscene there). */
  private loadOpts(s: ShotDef): RegionLoadOpts {
    const def = this.def;
    const region = this.regionOf(s);
    const variant = s.place?.variant ?? def?.variant;
    const carried = !!def?.shots.some((x) => this.regionOf(x) === region && (x.actors ?? []).some((a) => a.do === 'human' && a.flashlight === true));
    return { ...(variant ? { variant } : {}), ...(def?.freeRegions ? { free: true } : {}), ...(carried ? { carried: true } : {}) };
  }

  /** The region a shot plays in (undefined: a painted still or a card). */
  private regionOf(s: ShotDef): string | undefined {
    if (s.card || s.place?.image) return undefined;
    return s.place?.region ?? this.def?.region;
  }

  /** The voice ids of a shot's lines. */
  private voiceIds(s: ShotDef): string[] {
    return (this.lineCache.get(s.id) ?? []).map((l) => l.voice).filter((v): v is string => !!v);
  }

  private async enter(index: number): Promise<void> {
    const def = this.def;
    const tl = this.tl;
    // P7-305: the cutscene's first shot (its region loads under the screen that covers the start).
    const opening = this.log.length === 0;
    const s = def?.shots[index];
    const ts = tl?.shots[index];
    if (!def || !tl || !s || !ts) return;
    // Actions of the shot we leave that never ran (a short shot): run them now, so the end state is right.
    if (this.shot) this.runActions(Infinity);
    this.walk = null;
    this.releaseInput();
    // P7-357: the next shots' voice clips load while this one plays.
    if (this.host.preloadVoices) void this.host.preloadVoices(def.shots.slice(index + 1, index + 1 + VOICE_FIRST_SHOTS).flatMap((x) => this.voiceIds(x)));
    const region = this.regionOf(s);
    let still = !!s.place?.image;
    let switched = false;
    let fallback: ShotState['fallback'] = 'none';
    // Another region: load it behind a black dip (the clock waits); an unbuilt one shows the painted placeholder instead.
    if (!still && region && region !== this.host.regionId()) {
      let ok = false;
      if (this.host.regionExists(region) && this.host.loadRegion) {
        this.waiting = true;
        this.dip = 1;
        this.dipT = null;
        this.host.view.setFade(1);
        await this.host.painted?.();
        if (this.def !== def) return; // skipped meanwhile
        // P7-258: a look ahead still building finishes first (under the black); it is the same work the load would do.
        const ahead = this.ahead.get(region);
        if (ahead) {
          await ahead;
          this.ahead.delete(region); // used: a later shot back in another region asks again
          if (this.def !== def) return;
        }
        // The cast lives in the region it was placed in: it goes before that region does.
        this.host.cast?.clear();
        this.placedAt = null;
        // P7-222: a carry does not survive a region change: the mouth is emptied first.
        if (this.carrying) {
          this.carrying = null;
          this.host.player.carry?.(null);
        }
        try {
          ok = await this.host.loadRegion(region, this.loadOpts(s));
        } catch {
          ok = false;
        }
        this.waiting = false;
        this.dipT = 0;
        switched = ok;
        if (this.def !== def) return; // skipped while loading
      }
      if (!ok) {
        still = true;
        fallback = 'anchor';
      }
    }
    // P7-305 debug: the shot start's parts in the frame trace (free unless a probe turned the trace on).
    let mt = frameTraceOn() ? performance.now() : 0;
    const mark = (name: string): void => {
      if (!mt) return;
      const now = performance.now();
      frameTraceEvent(`cut:${name}`, now - mt);
      mt = now;
    };
    this.shot = { index, def: s, from: null, to: null, fallback, still, clear: true, done: new Set(), dialogue: null };
    this.seenT = 0;
    this.host.setExposure?.(still ? 1 : (s.exposure ?? 1));
    this.host.setGrade?.(still ? null : (s.grade ?? null));
    this.host.setRain?.(still ? null : (s.rain ?? null));
    this.host.setKey?.(still ? null : (s.key ?? null));
    mark('looks');
    // The shot's first actions before its camera: a follow framing (P2-121) is the follow camera on the rat where it is put.
    this.runActions(0);
    mark('actions');
    let from: CamPose | null = null;
    let to: CamPose | null = null;
    let clear = true;
    if (!still && !s.card) {
      const move = s.camera ?? (s.place?.anchor ? defaultMove(s.place.anchor) : null);
      const look = (n: string): AnchorPose | null => this.host.anchor(n);
      const sub = !!(move?.from.subtitle || move?.to?.subtitle);
      const follow = move && (move.from.follow || move.to?.follow) ? (this.host.followPose?.(sub ? { subtitle: true } : {}) ?? null) : null;
      const resolve = (p: CameraPose): CamPose | null => (p.follow ? (follow ? pushBack(follow, p.back ?? 0, p.up ?? 0) : null) : evalPose(p, look, s.place?.anchor));
      // The follow framing itself is the game camera's (already clear of the world): it is kept as it is, so play takes over with no pop.
      const exact = (p: CameraPose | undefined): boolean => !!p?.follow && !p.back && !p.up;
      const rawFrom = move ? resolve(move.from) : null;
      const rawTo = move?.to ? resolve(move.to) : null;
      if (!rawFrom) {
        // Unknown anchor: over the rat, looking down at it.
        const f = this.host.player.feet() ?? [0, 0, 0];
        from = { pos: [f[0], f[1] + 0.8, f[2] + 0.5], target: [f[0], f[1] + 0.05, f[2]], fov: CUT.pose.fov };
        fallback = 'anchor';
      } else {
        const a = exact(move?.from) ? { pose: rawFrom, fallback: 'none' as CamFallback } : safePose(rawFrom, (p, q) => this.host.probe(p, q));
        from = a.pose;
        fallback = a.fallback;
        if (rawTo) {
          const b = exact(move?.to) ? { pose: rawTo, fallback: 'none' as CamFallback } : safePose(rawTo, (p, q) => this.host.probe(p, q));
          to = b.pose;
          if (b.fallback !== 'none' && fallback === 'none') fallback = b.fallback;
          // The middle of the rail must be clear too, else the shot holds on its first pose.
          const mid = railAt(from, to, 0.5, 'linear');
          const pm = this.host.probe(mid.pos, mid.target);
          if (pm.inside || pm.lineBlocked) to = null;
        }
      }
      const pf = this.host.probe(from.pos, from.target);
      clear = !pf.inside && !pf.lineBlocked;
    }
    mark('poses');
    const shot = this.shot;
    shot.from = from;
    shot.to = to;
    shot.fallback = fallback;
    shot.clear = clear;
    this.log.push({ id: s.id, fallback, clear, still, cam: from, t: Number(ts.start.toFixed(3)) });
    this.host.view.setStill(null);
    if (!still && from) this.host.setCamera(from, { lines: ts.lines.length > 0 && s.lift !== false });
    mark('camera');
    // P7-225: a human staged on the cut to a new region has his programs made now, while the black dip still covers it.
    // P7-305: the opening shot's whole scene (cast, carried prop, rain) is warmed under the cover of its load. Attempt 2: also
    // when the region was loaded before the cutscene started (New Game loads the intro's first region under its loading
    // screen, then plays: no switch here), as long as that screen still covers the start.
    const coveredStart = opening && !switched && this.host.covered?.() === true;
    if (coveredStart && this.spread && this.host.painted) {
      // P7-399: the cast's placing and the warm up go in two frames under the cover (M01_intro's start under the held Chapter 1
      // card was one 64 ms task: places 27 ms, warm 37 ms). The frame between is drawn under the cover.
      await this.host.painted();
      if (this.def !== def) return;
    }
    if ((switched || coveredStart) && !still && opening && this.host.warmCut) {
      // P7-399: a spread start in a region drawn just before with the same look warms only its cast (the full warm up was 37
      // to 44 ms of M01_intro's start under the held card); `warmObjects` still runs the full one when a light changed.
      if (!(coveredStart && this.spread && this.host.cast?.warmPlaced?.())) this.host.warmCut();
      this.host.prepareLines?.([...(this.lineCache.get(s.id) ?? []), ...(this.lineCache.get(def.shots[index + 1]?.id ?? '') ?? [])]);
      // Attempt 3: and the captions of this shot and the next (the place card's large Japanese, the first rule).
      const caps = [s, def.shots[index + 1]].flatMap((x) => x?.captions ?? []);
      if (caps.length) this.host.view.prepareCaptions?.(caps.map((c) => ({ kind: c.kind ?? 'rule', kicker: c.kicker ?? '', ja: c.ja ?? '', text: c.text, sub: c.sub ?? '', typing: true, alpha: 1 })));
    }
    else if (switched && !still && s.actors?.some((a) => a.do === 'human')) this.host.cast?.warmHumans?.();
    mark('warm');
    this.starting = false;
    this.host.bus.emit('cutscene:shot', { id: def.id, shot: s.id, index, still, fallback, clear });
    this.startLines(s);
    mark('lines');
    if (s.card) {
      this.waiting = true;
      try {
        await this.host.chapterCard(s.card.chapter, s.card.kind ?? 'start', { last: index === def.shots.length - 1 });
      } finally {
        this.waiting = false;
      }
      if (this.def !== def) return;
      // The card is the whole shot: go on with the next one.
      this.t = ts.end;
      this.prevT = ts.end;
      if (this.t >= tl.total - 1e-6) this.finish(false);
    }
  }

  private startLines(s: ShotDef): void {
    const lines = this.lineCache.get(s.id) ?? [];
    if (lines.length === 0) return;
    const delay = s.lineDelay ?? CUT.lineDelay;
    const def = this.def;
    const shot = this.shot;
    // The first line waits for the shot's line delay on the sim clock.
    const start = (): void => {
      if (this.def !== def || this.shot !== shot || !shot) return;
      if (s.dialogue && !s.lines) {
        shot.dialogue = s.dialogue;
        this.started.add(s.dialogue);
        void this.host.dialogue.play(s.dialogue);
      } else {
        const id = `cut_${def?.id ?? ''}_${s.id}`;
        shot.dialogue = id;
        this.started.add(id);
        void this.host.dialogue.playLines(id, lines);
      }
    };
    if (delay <= 0) start();
    else this.pending.push({ at: this.t + delay, fn: start });
  }

  private pending: Array<{ at: number; fn: () => void }> = [];
  /** Dialogue ids this cutscene started (stopped on the end or a skip). */
  private readonly started = new Set<string>();

  private runActions(local: number): void {
    // Timed callbacks (a shot's first line).
    if (this.pending.length) {
      const due = this.pending.filter((p) => p.at <= this.t + 1e-6 || local === Infinity);
      this.pending = this.pending.filter((p) => !due.includes(p));
      for (const p of due) p.fn();
    }
    const cur = this.shot;
    if (!cur) return;
    (cur.def.actors ?? []).forEach((a, i) => {
      if (!a.do || cur.done.has(i) || (a.t ?? 0) > local) return;
      cur.done.add(i);
      const t0 = frameTraceOn() ? performance.now() : 0;
      this.act(a, local === Infinity);
      if (t0) frameTraceEvent(`act:${a.who}.${a.do}`, performance.now() - t0);
    });
  }

  /**
   * Applies the actions not run yet of shots `from` (the current one: only what it has not done) up to `to` (excluded), of
   * the shots `pick` keeps; `playerOnly` leaves the cast out (it is cleared at the end anyway).
   */
  private applyShots(from: number, to: number, pick: (s: ShotDef) => boolean, playerOnly = false): void {
    const def = this.def;
    if (!def) return;
    for (let i = from; i < to; i++) {
      const s = def.shots[i];
      if (!s || !pick(s)) continue;
      const doneHere = this.shot && this.shot.def === s ? this.shot.done : new Set<number>();
      (s.actors ?? []).forEach((a, k) => {
        if (!a.do || doneHere.has(k) || (playerOnly && !isPlayerName(a.who))) return;
        doneHere.add(k);
        this.act(a, true);
      });
    }
  }

  private where(a: ActorAction): { pos: Vec3Tuple; yaw: number } | null {
    if (a.at) return { pos: [a.at[0], a.at[1], a.at[2]], yaw: a.yaw ?? 0 };
    const an = a.anchor ? this.host.anchor(a.anchor) : null;
    return an ? { pos: [an.pos[0], an.pos[1], an.pos[2]], yaw: a.yaw ?? an.yaw } : null;
  }

  private targetOf(a: ActorAction): Vec3Tuple | null {
    const tg = a.target;
    if (!tg) return null;
    const at = tg.at ?? (tg.anchor ? this.host.anchor(tg.anchor)?.pos : undefined);
    return at ? [at[0], at[1] + (tg.height ?? 0), at[2]] : null;
  }

  private act(a: ActorAction, instant: boolean): void {
    if (a.do === 'stage') {
      if (a.stage) this.host.stage?.(a.stage, instant ? { instant: true } : {});
      return;
    }
    if (a.do === 'sfx') {
      // P6-040: a sound at its time (never on a jump past the shot: a skip or a start mid cutscene plays nothing).
      if (!instant && a.sound) this.playSfx(a);
      return;
    }
    if (!isPlayerName(a.who)) return this.actCast(a, instant);
    const p = this.host.player;
    switch (a.do) {
      case 'place': {
        // P7-305 attempt 3: the rat still standing on the anchor the last shot put him on (a plain cut in the same region) is
        // not placed again: the respawn was the frame of the cut's biggest part (14 ms at load 18).
        const an = a.anchor ? this.host.anchor(a.anchor) : null;
        const f = p.feet();
        const stays = !!an && !!f && !this.walk && this.placedAt === a.anchor && Math.hypot(f[0] - an.pos[0], f[1] - an.pos[1], f[2] - an.pos[2]) < 0.02;
        if (a.anchor && !stays) p.place(a.anchor);
        this.placedAt = a.anchor ?? null;
        this.walk = null;
        return;
      }
      case 'walk':
        if (!a.anchor) return;
        this.placedAt = null;
        if (instant) {
          p.place(a.anchor);
          return;
        }
        this.walk = { anchor: a.anchor, mode: a.mode ?? 'walk' };
        return;
      case 'pose':
        p.pose(a.state ?? null);
        return;
      case 'lookAt':
        return p.lookAt(this.targetOf(a));
      case 'face':
        p.face?.(a.face ?? null);
        return;
      case 'equip':
        if (a.slot) p.equip(a.slot, a.cosmetic ?? null, a.keep === true);
        return;
      case 'carry':
        this.carrying = a.prop ?? null;
        p.carry?.(this.carrying);
        return;
      default:
    }
  }

  /** P2-121: a clan rat, a prop or a staged human of the cast. */
  private actCast(a: ActorAction, instant: boolean): void {
    const c = this.host.cast;
    if (!c) return;
    const who = a.who;
    switch (a.do) {
      case 'place': {
        const w = this.where(a);
        if (w) c.place(who, w.pos, w.yaw, a.look);
        return;
      }
      case 'walk': {
        const w = this.where(a);
        if (w) c.walkTo?.(who, w.pos, a.mode ?? 'walk', instant);
        return;
      }
      case 'pose':
        c.pose(who, a.state ?? null, a.rear === true);
        return;
      case 'lookAt':
        c.lookAt(who, this.targetOf(a));
        return;
      case 'face':
        c.face(who, a.face ?? null);
        return;
      case 'remove':
        c.remove(who);
        return;
      case 'prop': {
        if (a.hide) {
          c.hideProp(who);
          return;
        }
        const w = this.where(a);
        if (w) c.prop(who, a.prop, w.pos, w.yaw, a.rot ? [a.rot[0], a.rot[1], a.rot[2]] : undefined, a.scale);
        return;
      }
      case 'human':
        if (a.archetype && a.anchor) c.human(who, a.archetype, a.anchor, a.flashlight === true, a.seat, a.bare === true);
        return;
      case 'act':
        c.act(who, a.act ?? null);
        return;
      case 'hold':
        if (a.hold) c.hold?.(who, a.hold);
        return;
      case 'equip':
        if (a.slot) c.equip?.(who, a.slot, a.cosmetic ?? null);
        return;
      case 'pass':
        if (a.slot && a.to) c.pass?.(who, a.to, a.slot, a.cosmetic ?? null, a.dur ?? 1.5, instant, a.rot ? [a.rot[0], a.rot[1], a.rot[2]] : undefined);
        return;
      default:
    }
  }

  /** P6-040: a shot's sound (`do: 'sfx'`) at its point, an anchor, the cast rat it names, else the player's feet. */
  private playSfx(a: ActorAction): void {
    const sound = a.sound;
    if (!sound) return;
    const an = a.anchor ? this.host.anchor(a.anchor) : null;
    const pos: Vec3Tuple | null = a.at ? [a.at[0], a.at[1], a.at[2]] : an ? [an.pos[0], an.pos[1], an.pos[2]] : (this.host.cast?.feetOf?.(a.who) ?? this.host.player.feet());
    this.host.bus.emit('sfx:play', { id: sound as SfxId, pos: pos ?? [0, 0, 0], gain: a.gain ?? 1 });
  }

  /** The walking rat: a scripted move toward its anchor (camera relative, like a stick), stopping within 6 cm. */
  private stepWalk(): void {
    const w = this.walk;
    if (!w) return;
    const feet = this.host.player.feet();
    const to = this.host.anchor(w.anchor);
    const yaw = this.host.player.moveYaw();
    if (!feet || !to || yaw === null) {
      this.walk = null;
      return;
    }
    const dx = to.pos[0] - feet[0];
    const dz = to.pos[2] - feet[2];
    const d = Math.hypot(dx, dz);
    if (d < 0.06) {
      this.walk = null;
      this.releaseInput();
      return;
    }
    const wx = dx / d;
    const wz = dz / d;
    const fwd = [Math.sin(yaw), Math.cos(yaw)] as const;
    const right = [-Math.cos(yaw), Math.sin(yaw)] as const;
    // Slow down over the last 15 cm so the rat stops on the spot.
    const k = Math.min(1, 0.35 + d / 0.15);
    this.host.input.script('move', { x: (wx * right[0] + wz * right[1]) * k, y: (wx * fwd[0] + wz * fwd[1]) * k });
    this.host.input.script('sneak', w.mode === 'sneak' ? 1 : null);
    this.host.input.script('sprint', w.mode === 'sprint' ? 1 : null);
  }

  private releaseInput(): void {
    this.host.input.script('move', null);
    this.host.input.script('sneak', null);
    this.host.input.script('sprint', null);
  }

  /** Our lines stop with the cutscene (a bark or a mission line that is not ours is left alone). */
  private stopOurLines(): void {
    this.pending = [];
    if (this.host.dialogue.active && this.host.dialogue.currentId !== null && this.started.has(this.host.dialogue.currentId)) this.host.dialogue.stop();
  }

  /** Ends the cutscene: on a skip the player's actions not run yet are applied (places, poses, cosmetics), so the end state matches. */
  private finish(skipped: boolean): void {
    const def = this.def;
    if (!def || this.ending) return;
    this.ending = true;
    this.starting = false;
    if (skipped) this.applyShots(this.shot ? this.shot.index : 0, def.shots.length, () => true, true);
    else this.runActions(Infinity);
    this.stopOurLines();
    this.started.clear();
    this.releaseInput();
    this.host.cast?.clear();
    // P7-258: a region built ahead for a shot that never played (a skip) goes.
    if (this.ahead.size > 0) this.host.dropPreloaded?.();
    this.ahead = new Map();
    this.host.stage?.(null);
    this.host.player.lookAt(null);
    this.host.player.face?.(null);
    this.host.player.pose(null);
    if (this.carrying) {
      this.carrying = null;
      this.host.player.carry?.(null);
    }
    this.host.view.setCaptions?.([]);
    this.host.setCamera(null);
    this.host.setExposure?.(1);
    this.host.setGrade?.(null);
    this.host.setRain?.(null);
    this.host.setKey?.(null);
    this.host.view.hide();
    this.host.input.mute(false);
    this.host.hud(true);
    const result = { id: def.id, skipped: skipped || this.skippedToCards };
    this.def = null;
    this.tl = null;
    this.shot = null;
    this.walk = null;
    this.waiting = false;
    this.dip = 0;
    this.dipT = null;
    this.history.push({ id: def.id, skipped: result.skipped, at: Number(this.t.toFixed(3)) });
    this.host.bus.emit('cutscene:end', result);
    const r = this.resolve;
    this.resolve = null;
    this.ending = false;
    r?.(result);
  }
}
