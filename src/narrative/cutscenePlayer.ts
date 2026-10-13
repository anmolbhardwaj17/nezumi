import type { EventBus, GameEvents, Vec3Tuple } from '../core/events';
import type { DialogueLine } from './dialogue';
import {
  buildTimeline,
  CUT,
  defaultMove,
  evalPose,
  fadeAt,
  panAt,
  panTransform,
  railAt,
  safePose,
  shotAt,
  SkipHold,
  type ActorAction,
  type AnchorPose,
  type CamFallback,
  type CamPose,
  type CutsceneDef,
  type ProbeResult,
  type ShotDef,
  type Timeline,
  type Vec3,
} from './cutscene';

/** What the sequencer drives. main.ts builds it from the region runtime, the input manager, the dialogue system and the UI. */
export interface CutsceneHost {
  bus: EventBus<GameEvents>;
  regionId(): string | undefined;
  /** Loads another region for a shot (absent or rejecting: the shot shows a painted placeholder instead). */
  loadRegion?(id: string): Promise<boolean>;
  anchor(name: string): AnchorPose | null;
  probe(pos: Vec3, target: Vec3): ProbeResult;
  /**
   * The cutscene camera (null hands the camera back to the follow rig). `opts.lines`: the shot plays lines, so the host
   * keeps the rat above the subtitle box (P2-174, `liftOverSubtitle`).
   */
  setCamera(pose: CamPose | null, opts?: { lines: boolean }): void;
  player: {
    feet(): Vec3Tuple | null;
    place(anchor: string): boolean;
    pose(state: string | null): boolean;
    lookAt(p: Vec3Tuple | null): void;
    equip(slot: string, id: string | null): boolean;
    moveYaw(): number | null;
  };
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
  };
  /** The lines a shot will play (its dialogue, filtered by `lines`, or the `lines` looked up by id). */
  linesFor(shot: ShotDef): Promise<DialogueLine[]>;
  chapterCard(chapter: number, kind: 'start' | 'complete'): Promise<void>;
  view: {
    show(letterbox: boolean): void;
    hide(): void;
    setBars(k: number): void;
    setFade(a: number): void;
    setStill(still: { id: string; url: string | null; transform: string } | null): void;
    setSkip(progress: number): void;
  };
  hud(on: boolean): void;
  imageUrl(id: string): string | null;
  /** Regions that exist as modules (a shot in an unbuilt region shows a painted placeholder). */
  regionExists(id: string): boolean;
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

const PLAYER_NAMES = new Set(['haru', 'player']);
/** Bars slide in and out over this long (s). */
const BAR_SEC = 0.4;

/**
 * Plays data driven cutscenes (P2-032) on the sim clock: shot camera poses on anchors (checked against the world with a
 * safe fallback), painted stills with a pan, dialogue lines through the DialogueSystem (voice and subtitles), actor
 * actions on the player rat, letterbox bars, fades, the chapter card. The HUD hides and gameplay input is muted while it
 * runs; holding confirm for one second (or Skip in the pause menu) skips to the end, with the end state applied.
 * `step(dt)` runs in a fixed step; `frame(alpha, realDt)` per render frame.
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

  constructor(private readonly host: CutsceneHost) {}

  get playing(): boolean {
    return this.def !== null;
  }

  get id(): string | null {
    return this.def?.id ?? null;
  }

  /** Plays a cutscene; resolves when it ends or is skipped. A second play while one runs skips the first. */
  async play(def: CutsceneDef): Promise<CutsceneResult> {
    if (this.def) this.finish(true);
    // Lines first (async file loads), so the timeline knows every line's time before the first frame.
    this.lineCache = new Map();
    await Promise.all(def.shots.map(async (s) => this.lineCache.set(s.id, await this.host.linesFor(s))));
    this.def = def;
    this.tl = buildTimeline(def, (s) => this.lineCache.get(s.id) ?? []);
    this.t = 0;
    this.prevT = 0;
    this.shot = null;
    this.walk = null;
    this.ending = false;
    this.waiting = false;
    this.hold = new SkipHold();
    this.log.length = 0;
    this.host.input.mute(true);
    this.host.hud(false);
    this.host.view.show(def.letterbox !== false);
    this.host.bus.emit('cutscene:start', { id: def.id, shots: def.shots.length, seconds: Number(this.tl.total.toFixed(2)) });
    const done = new Promise<CutsceneResult>((r) => (this.resolve = r));
    await this.enter(0);
    return done;
  }

  /** Skips to the end (the pause menu's Skip, the debug command). */
  skip(): void {
    if (this.def) this.finish(true);
  }

  /** Fixed step: the clock, the shot changes, actor actions, the walking rat. */
  step(dt: number): void {
    const def = this.def;
    const tl = this.tl;
    if (!def || !tl || this.waiting) return;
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
    this.stepWalk();
  }

  /** Render frame: camera on the rail, still pan, bars, fade, the skip hold. */
  frame(alpha: number, realDt: number): void {
    const tl = this.tl;
    const cur = this.shot;
    if (!this.def || !tl) return;
    if (this.hold.update(this.host.input.confirmDown(), Math.min(0.1, realDt))) {
      this.finish(true);
      return;
    }
    this.host.view.setSkip(this.hold.progress);
    const t = this.waiting ? this.t : this.prevT + (this.t - this.prevT) * Math.min(1, Math.max(0, alpha));
    const lb = Math.min(1, t / BAR_SEC, Math.max(0, (tl.total - t) / BAR_SEC));
    this.host.view.setBars(this.def.letterbox === false ? 0 : Math.max(0, lb));
    this.host.view.setFade(fadeAt(tl, t, this.def.fadeIn ?? CUT.fadeIn, this.def.fadeOut ?? CUT.fadeOut));
    if (!cur) return;
    const ts = tl.shots[cur.index];
    const u = ts && ts.end > ts.start ? Math.min(1, Math.max(0, (t - ts.start) / (ts.end - ts.start))) : 1;
    if (cur.still) {
      const id = cur.def.place?.image ?? 'still';
      const [cx, cy, z] = panAt(cur.def.pan, u);
      this.host.view.setStill({ id, url: cur.def.place?.image ? this.host.imageUrl(cur.def.place.image) : null, transform: panTransform(cx, cy, z) });
    } else if (cur.from) {
      this.host.setCamera(railAt(cur.from, cur.to, u, cur.def.camera?.ease), { lines: (ts?.lines.length ?? 0) > 0 });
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
      waiting: this.waiting,
      skipProgress: Number(this.hold.progress.toFixed(3)),
      timeline: tl ? tl.shots.map((s) => ({ id: s.id, start: Number(s.start.toFixed(3)), end: Number(s.end.toFixed(3)), lines: s.lines.map((l) => ({ id: l.id, start: Number(l.start.toFixed(3)), end: Number(l.end.toFixed(3)) })), card: s.card, still: s.still })) : null,
      shots: this.log.map((l) => ({ ...l })),
      history: this.history.map((h) => ({ ...h })),
    };
  }

  // ---- shots ------------------------------------------------------------------------------------------------------

  private async enter(index: number): Promise<void> {
    const def = this.def;
    const tl = this.tl;
    const s = def?.shots[index];
    const ts = tl?.shots[index];
    if (!def || !tl || !s || !ts) return;
    // Actions of the shot we leave that never ran (a short shot): run them now, so the end state is right.
    if (this.shot) this.runActions(Infinity);
    this.walk = null;
    this.host.input.script('move', null);
    this.host.input.script('sneak', null);
    this.host.input.script('sprint', null);
    const region = s.place?.region ?? (s.place?.image ? undefined : def.region);
    let still = !!s.place?.image;
    let fallback: ShotState['fallback'] = 'none';
    // Another region: load it (the clock waits); an unbuilt one shows the painted placeholder instead.
    if (!still && region && region !== this.host.regionId()) {
      let ok = false;
      if (this.host.regionExists(region) && this.host.loadRegion) {
        this.waiting = true;
        try {
          ok = await this.host.loadRegion(region);
        } catch {
          ok = false;
        }
        this.waiting = false;
        if (this.def !== def) return; // skipped while loading
      }
      if (!ok) {
        still = true;
        fallback = 'anchor';
      }
    }
    let from: CamPose | null = null;
    let to: CamPose | null = null;
    let clear = true;
    if (!still && !s.card) {
      const move = s.camera ?? (s.place?.anchor ? defaultMove(s.place.anchor) : null);
      const look = (n: string): AnchorPose | null => this.host.anchor(n);
      const rawFrom = move ? evalPose(move.from, look, s.place?.anchor) : null;
      const rawTo = move?.to ? evalPose(move.to, look, s.place?.anchor) : null;
      if (!rawFrom) {
        // Unknown anchor: over the rat, looking down at it.
        const f = this.host.player.feet() ?? [0, 0, 0];
        from = { pos: [f[0], f[1] + 0.8, f[2] + 0.5], target: [f[0], f[1] + 0.05, f[2]], fov: CUT.pose.fov };
        fallback = 'anchor';
      } else {
        const a = safePose(rawFrom, (p, q) => this.host.probe(p, q));
        from = a.pose;
        fallback = a.fallback;
        if (rawTo) {
          const b = safePose(rawTo, (p, q) => this.host.probe(p, q));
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
    this.shot = { index, def: s, from, to, fallback, still, clear, done: new Set(), dialogue: null };
    this.log.push({ id: s.id, fallback, clear, still, cam: from, t: Number(ts.start.toFixed(3)) });
    this.host.view.setStill(null);
    if (!still && from) this.host.setCamera(from, { lines: ts.lines.length > 0 });
    this.host.bus.emit('cutscene:shot', { id: def.id, shot: s.id, index, still, fallback, clear });
    this.runActions(0);
    this.startLines(s);
    if (s.card) {
      this.waiting = true;
      try {
        await this.host.chapterCard(s.card.chapter, s.card.kind ?? 'start');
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
      this.act(a, local === Infinity);
    });
  }

  private act(a: ActorAction, instant: boolean): void {
    if (!PLAYER_NAMES.has(a.who.toLowerCase())) return; // only the player rat is an actor today
    const p = this.host.player;
    switch (a.do) {
      case 'place':
        if (a.anchor) p.place(a.anchor);
        this.walk = null;
        return;
      case 'walk':
        if (!a.anchor) return;
        if (instant) {
          p.place(a.anchor);
          return;
        }
        this.walk = { anchor: a.anchor, mode: a.mode ?? 'walk' };
        return;
      case 'pose':
        p.pose(a.state ?? null);
        return;
      case 'lookAt': {
        const tg = a.target;
        if (!tg) return p.lookAt(null);
        const at = tg.at ?? (tg.anchor ? this.host.anchor(tg.anchor)?.pos : undefined);
        p.lookAt(at ? [at[0], at[1] + (tg.height ?? 0), at[2]] : null);
        return;
      }
      case 'equip':
        if (a.slot) p.equip(a.slot, a.cosmetic ?? null);
        return;
      default:
    }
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
      this.host.input.script('move', null);
      this.host.input.script('sneak', null);
      this.host.input.script('sprint', null);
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

  /** Ends the cutscene: on a skip every action not run yet is applied (places, poses, cosmetics), so the end state matches. */
  private finish(skipped: boolean): void {
    const def = this.def;
    if (!def || this.ending) return;
    this.ending = true;
    if (skipped) {
      for (const s of def.shots.slice(this.shot ? this.shot.index : 0)) {
        const doneHere = this.shot && this.shot.def === s ? this.shot.done : new Set<number>();
        (s.actors ?? []).forEach((a, i) => {
          if (a.do && !doneHere.has(i)) this.act(a, true);
        });
      }
    } else this.runActions(Infinity);
    this.pending = [];
    // Our lines stop with the cutscene (a bark or a mission line that is not ours is left alone).
    if (this.host.dialogue.active && this.host.dialogue.currentId !== null && this.started.has(this.host.dialogue.currentId)) this.host.dialogue.stop();
    this.started.clear();
    this.host.input.script('move', null);
    this.host.input.script('sneak', null);
    this.host.input.script('sprint', null);
    this.host.player.lookAt(null);
    this.host.player.pose(null);
    this.host.setCamera(null);
    this.host.view.hide();
    this.host.input.mute(false);
    this.host.hud(true);
    this.def = null;
    this.tl = null;
    this.shot = null;
    this.walk = null;
    this.waiting = false;
    this.history.push({ id: def.id, skipped, at: Number(this.t.toFixed(3)) });
    this.host.bus.emit('cutscene:end', { id: def.id, skipped });
    const r = this.resolve;
    this.resolve = null;
    this.ending = false;
    r?.({ id: def.id, skipped });
  }
}
