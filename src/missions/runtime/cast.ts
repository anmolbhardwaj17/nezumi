import type { Object3D } from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { ColliderDesc } from '../../physics/colliders';
import { findSkinnedBody, skinnedBodyPoints } from '../../ui/hud/ratBox';

/**
 * P4-074: a speaking rat standing in a region for part of a mission (`MissionDef.cast`): Ginko at a den brief, Miso and Ginko
 * waiting at Haru's nest, Denki at his vent. The runtime places them (no script needed), so every in-world speaker of the
 * mission's lines is drawn where the line is said (src/narrative/speakers.ts checks it on every played line).
 */
export interface MissionCastDef {
  /** The rat (a rat variant: `ginko`, `miso`, `tetsu`, `kobu`, `denki`); also the dialogue speaker it draws. */
  who: string;
  region: string;
  /** Feet: an anchor of the region or a point. */
  at: string | Vec3Tuple;
  /** Facing: a yaw (0 faces +z), or an anchor or point to turn to; neither: toward Haru when placed. */
  yaw?: number;
  face?: string | Vec3Tuple;
  /** The objectives during which they stand there; omitted: whenever the mission is in that region. */
  during?: readonly string[];
  /** A solid box round the body, so Haru walks round it (default false: kept off the walking lines instead). */
  solid?: boolean;
  /**
   * P6-036: mission events (`mission:event` types) that take the rat off the stage and bring it back (M49's Tetsu leaves while the
   * tail hold's own Tetsu is on the line, `tetsu_on_line`, and stands again on `tetsu_off_line`). The state is forgotten when the run
   * ends or restarts.
   */
  hideOn?: string;
  showOn?: string;
}

/** A drawn cast rat (main.ts makes them from the den hub's `ClanMember`). */
export interface CastBody {
  readonly object: Object3D;
  /** Puts the body at feet `pos` facing `yaw` and settles its idle pose. */
  place(pos: Vec3Tuple, yaw: number): void;
  /** Idle life; the head turns to Haru while he is close. `shot` (P7-293): a line on screen owns the head. */
  step(dt: number, haru: Vec3Tuple | null, shot?: boolean): void;
  collider(): ColliderDesc;
  dispose(): void;
}

/** What the stage needs of the mission host. */
export interface CastHost {
  regionId(): string | undefined;
  anchor(name: string): Vec3Tuple | null;
  playerFeet(): Vec3Tuple | null;
  addObject(o: Object3D): () => void;
  addColliders?(descs: readonly ColliderDesc[], tag: string): () => void;
}

/** P4-089: where the stage last stood a cast rat in the running mission. */
export interface CastSpot {
  region: string;
  at: Vec3Tuple;
}

/**
 * P4-089 (pure): has the rat left the spot where its speaker stood (another region, or more than `range` m from it)? False when
 * the stage never stood the speaker this run (`spot` null) or the rat's feet are unknown: an in-person line whose speaker was
 * never placed is an absent speaker, not a brief Haru walked out of.
 */
export function leftSpot(spot: CastSpot | null, region: string | undefined, feet: Vec3Tuple | null, range: number): boolean {
  if (!spot) return false;
  if (region !== undefined && region !== spot.region) return true;
  if (!feet || region === undefined) return false;
  return Math.hypot(feet[0] - spot.at[0], feet[1] - spot.at[1], feet[2] - spot.at[2]) > range;
}

/** Pure: should cast entry `c` stand now (its region is loaded, its objective is current, no cutscene has the stage)? */
export function castWanted(c: MissionCastDef, region: string | undefined, current: string | null, hidden: boolean, held = false): boolean {
  if (hidden || held || region === undefined || c.region !== region) return false;
  return !c.during || (current !== null && c.during.includes(current));
}

/** Pure: the yaw (0 faces +z) from `from` toward `to`. */
export const yawToward = (from: Vec3Tuple, to: Vec3Tuple): number => Math.atan2(to[0] - from[0], to[2] - from[2]);

/**
 * The mission's cast on stage: bodies built once per mission (under its loading screen, so a spawn never meshes mid run),
 * placed and taken away every step by `castWanted`, never carried over a region change.
 */
export class MissionCastStage {
  private mission: string | null = null;
  private defs: readonly MissionCastDef[] = [];
  private src: readonly MissionCastDef[] | undefined = undefined;
  private bodies: Array<CastBody | null> = [];
  private placed: Array<{ region: string; remove: () => void } | null> = [];
  /** P4-089: where each cast rat last stood in this run (kept after it is taken off; forgotten when the run ends). */
  private spots = new Map<string, CastSpot>();
  /** P6-036: cast entries an event (`MissionCastDef.hideOn`) holds off the stage. */
  private held = new Set<number>();

  constructor(
    private readonly host: CastHost,
    private readonly make?: (who: string) => CastBody | null,
  ) {}

  /**
   * P7-406: the bodies of a mission about to start, made ahead under its cover (`makeAhead`: shapes in a worker, a frame per
   * piece). Kept apart from the running cast (an abandon does not drop them); `prepare` for the same mission takes them.
   */
  private ready: { id: string; src: readonly MissionCastDef[] | undefined; bodies: Array<CastBody | null> } | null = null;

  async prepareAhead(id: string, cast: readonly MissionCastDef[] | undefined, makeAhead: (who: string) => Promise<CastBody | null>): Promise<number> {
    if (this.ready?.id === id && this.ready.src === cast) return 0;
    this.dropReady();
    const bodies: Array<CastBody | null> = [];
    for (const c of cast ?? []) bodies.push(await makeAhead(c.who).catch(() => null));
    this.ready = { id, src: cast, bodies };
    return bodies.length;
  }

  private dropReady(): void {
    for (const b of this.ready?.bodies ?? []) b?.dispose();
    this.ready = null;
  }

  /** Builds the bodies of a mission's cast (kept while the same run goes on: a restart or respawn reuses them; abandon disposes them). */
  prepare(id: string, cast: readonly MissionCastDef[] | undefined): void {
    if (this.mission === id && this.src === cast) return;
    this.dispose();
    this.mission = id;
    this.src = cast;
    this.defs = cast ?? [];
    const ready = this.ready?.id === id && this.ready.src === cast ? this.ready.bodies : null;
    if (ready) this.ready = null;
    else this.dropReady();
    this.bodies = ready ?? this.defs.map((c) => this.make?.(c.who) ?? null);
    this.placed = this.defs.map(() => null);
    this.held.clear();
  }

  /** P6-036: a mission event: the entries it hides leave the stage, the ones it shows may stand again. */
  event(type: string): void {
    this.defs.forEach((c, i) => {
      if (c.hideOn === type) this.held.add(i);
      else if (c.showOn === type) this.held.delete(i);
    });
  }

  /** One step: places who should stand now, removes who should not. */
  step(dt: number, o: { current: string | null; hidden: boolean; loading: boolean; shot?: boolean }): void {
    if (o.loading) return this.clear();
    const region = this.host.regionId();
    const feet = this.host.playerFeet();
    this.defs.forEach((c, i) => {
      const body = this.bodies[i];
      if (!body) return;
      const p = this.placed[i];
      if (p && p.region !== region) this.take(i);
      const want = castWanted(c, region, o.current, o.hidden, this.held.has(i));
      if (want && !this.placed[i] && region !== undefined) this.put(i, c, body, region, feet);
      else if (!want && this.placed[i]) this.take(i);
      if (this.placed[i]) body.step(dt, feet, o.shot === true);
    });
  }

  /** Who stands now (debug and tests). */
  onStage(): string[] {
    return this.defs.filter((_, i) => this.placed[i] !== null).map((c) => c.who);
  }

  /** P4-084: the feet of cast rat `who` standing now (the talk two-shot frames it), or null. */
  feetOf(who: string): Vec3Tuple | null {
    for (let i = 0; i < this.defs.length; i++) {
      if (this.defs[i]?.who !== who || !this.placed[i]) continue;
      const o = this.bodies[i]?.object;
      if (o) return [o.position.x, o.position.y, o.position.z];
    }
    return null;
  }

  /** P4-084: world points bounding cast rat `who` standing now (rump and tail included), or null. */
  pointsOf(who: string): Vec3Tuple[] | null {
    for (let i = 0; i < this.defs.length; i++) {
      if (this.defs[i]?.who !== who || !this.placed[i]) continue;
      const o = this.bodies[i]?.object;
      const body = o ? findSkinnedBody(o) : null;
      if (o && body) return skinnedBodyPoints(body, o);
    }
    return null;
  }

  /** P4-089: where cast rat `who` last stood in this run (it may be off stage now), or null if it never stood. */
  lastSpot(who: string): CastSpot | null {
    return this.spots.get(who) ?? null;
  }

  /** P4-089: forgets every spot (the run ended, restarted or was abandoned). */
  forgetSpots(): void {
    this.spots.clear();
    this.held.clear();
  }

  /** Takes everyone off (a run ends, restarts or a region loads). */
  clear(): void {
    for (let i = 0; i < this.placed.length; i++) this.take(i);
  }

  dispose(): void {
    this.clear();
    for (const b of this.bodies) b?.dispose();
    this.bodies = [];
    this.placed = [];
    this.defs = [];
    this.spots.clear();
    this.src = undefined;
    this.mission = null;
  }

  private point(at: string | Vec3Tuple): Vec3Tuple | null {
    return typeof at === 'string' ? this.host.anchor(at) : at;
  }

  private put(i: number, c: MissionCastDef, body: CastBody, region: string, feet: Vec3Tuple | null): void {
    const pos = this.point(c.at);
    if (!pos) return;
    const face = c.face !== undefined ? this.point(c.face) : feet;
    const yaw = c.yaw ?? (face ? yawToward(pos, face) : 0);
    body.place(pos, yaw);
    this.spots.set(c.who, { region, at: [pos[0], pos[1], pos[2]] });
    const offObject = this.host.addObject(body.object);
    const offSolid = c.solid ? (this.host.addColliders?.([body.collider()], `cast_${c.who}_${i}`) ?? null) : null;
    this.placed[i] = {
      region,
      remove: () => {
        offObject();
        offSolid?.();
      },
    };
  }

  private take(i: number): void {
    const p = this.placed[i];
    if (!p) return;
    this.placed[i] = null;
    p.remove();
  }
}
