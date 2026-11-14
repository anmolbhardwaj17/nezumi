import type { SfxId } from '../../assets/ids.generated';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import { IdleDirector, threatNear, WetCoat, type IdleAct, type IdleThreat } from '../rat/idleBehaviour';
import type { ClipName } from '../rat/clips';
import type { FacePreset } from '../rat/face';

/**
 * The player's side of Haru's idle life (P6-003): feeds `IdleDirector` from the live game, turns its cues into clips, sound
 * and the face, and holds the wet coat. Looks only: it never moves the capsule, never emits `noise:emit` (guards cannot hear
 * an idle) and changes no speed, camera or collider.
 *
 * The face has one owner here, best first: a line Haru says (`say`, its emotion), the act (eyes shut washing, screwed up
 * shaking), the tense look, neutral.
 */
export const IDLE_CLIP: Record<IdleAct, ClipName> = { groom: 'groom', shake: 'shake_off' };
export const IDLE_SFX: Record<IdleAct, SfxId> = { groom: 'sfx_rat_groom_brush', shake: 'sfx_rat_shake_off_water' };
const ACT_FACE: Record<IdleAct, FacePreset> = { groom: 'sleepy', shake: 'pain' };
/** Seconds between looks at the threats and at the wet floor (each asks the world). */
const SENSE_EVERY = 0.2;
/** Seconds into `shake_off` the two sprays leave the coat. */
export const SHAKE_SPRAY: readonly number[] = [0.42, 0.74];
/** The seed of the idle's gaps: one fixed stream, so a replay plays the same idles. */
const IDLE_SEED = 0x6e7a;

export interface IdleHost {
  clips: { play(name: ClipName): void; stop(name: ClipName): void };
  face: { setPreset(p: FacePreset): void };
  bus: () => EventBus<GameEvents> | null;
  feet: () => Vec3Tuple;
  facing: () => number;
}

export interface IdleLifeSense {
  free: boolean;
  swimming: boolean;
  /** Under the feet now: a wet floor, a puddle or shallow water (asked every `SENSE_EVERY` s). */
  wetFloor: () => boolean;
  threats: () => readonly IdleThreat[];
  /** Where the head is, and the rat's scale. */
  at: Vec3Tuple;
  scale: number;
}

export class IdleLife {
  readonly coat = new WetCoat();
  readonly director = new IdleDirector(IDLE_SEED);
  /** Starts by act and how many were cut short, for the probe (`state().player.idle`). */
  readonly stats = { groom: 0, shake: 0, tense: 0, cancelled: 0 };
  /** What the tense pose watches (world), or null. */
  threat: Vec3Tuple | null = null;
  private senseT = 0;
  private wetUnder = false;
  private near = false;
  private speech: { preset: FacePreset; left: number } | null = null;
  private faceNow: FacePreset = 'neutral';
  private shakeT = -1;
  private sprays = 0;

  constructor(private readonly host: IdleHost) {}

  /** True while one of the idle's own clips is on the rat (the free check must not count it as another clip). */
  get owning(): boolean {
    return this.director.act !== null || this.director.tense;
  }

  /** A line is said: this face for `seconds` (neutral for someone else's line), and no idle under it. */
  say(preset: FacePreset, seconds: number): void {
    this.speech = { preset, left: Math.max(0.5, seconds) };
  }

  /** P7-254: a line is on screen (said by anyone but a human's bark): the shot owns his head, the idle's head life stays out. */
  get speaking(): boolean {
    return this.speech !== null;
  }

  /** The dialogue ended. */
  hush(): void {
    this.speech = null;
  }

  private stopClips(): void {
    if (this.director.act) this.host.clips.stop(IDLE_CLIP[this.director.act]);
    if (this.director.tense) this.host.clips.stop('tense_idle');
  }

  /** A new place or a restart: dry, calm, from the start. */
  reset(): void {
    this.stopClips();
    this.director.reset();
    this.coat.reset();
    this.threat = null;
    this.near = false;
    this.speech = null;
    this.shakeT = -1;
    this.sprays = 0;
    this.senseT = 0;
    this.wetUnder = false;
    this.setFace('neutral');
  }

  private setFace(p: FacePreset): void {
    if (p === this.faceNow) return;
    this.faceNow = p;
    this.host.face.setPreset(p);
  }

  step(dt: number, s: IdleLifeSense): void {
    if (this.speech) {
      this.speech.left -= dt;
      if (this.speech.left <= 0) this.speech = null;
    }
    this.senseT -= dt;
    if (this.senseT <= 0) {
      this.senseT = SENSE_EVERY;
      this.wetUnder = s.wetFloor();
      if (s.free && !this.speech) {
        const t = threatNear(s.threats(), s.at, s.scale, this.near);
        this.threat = t ? [t[0], t[1], t[2]] : null;
        this.near = t !== null;
      } else {
        this.threat = null;
        this.near = false;
      }
    }
    this.coat.step(dt, { swimming: s.swimming, wetFloor: this.wetUnder });
    const cue = this.director.step(dt, { free: s.free && !this.speech, tense: this.near, wet: this.coat.wet });
    const { clips, bus, feet } = this.host;
    if (cue.cancelled) {
      clips.stop(IDLE_CLIP[cue.cancelled]);
      this.stats.cancelled++;
      this.shakeT = -1;
    }
    if (cue.tense === true) {
      clips.play('tense_idle');
      this.stats.tense++;
      bus()?.emit('player:idle', { act: 'tense', phase: 'start', pos: feet() });
    } else if (cue.tense === false) {
      clips.stop('tense_idle');
      bus()?.emit('player:idle', { act: 'tense', phase: 'end', pos: feet() });
    }
    if (cue.started) {
      clips.play(IDLE_CLIP[cue.started]);
      this.stats[cue.started]++;
      const pos = feet();
      bus()?.emit('sfx:play', { id: IDLE_SFX[cue.started], pos });
      bus()?.emit('player:idle', { act: cue.started, phase: 'start', pos });
      if (cue.started === 'shake') {
        this.coat.shake();
        this.shakeT = 0;
        this.sprays = 0;
      }
    }
    if (this.shakeT >= 0) {
      this.shakeT += dt;
      if (this.sprays < SHAKE_SPRAY.length && this.shakeT >= (SHAKE_SPRAY[this.sprays] as number)) {
        this.sprays++;
        bus()?.emit('player:idle', { act: 'shake', phase: 'spray', pos: feet(), yaw: this.host.facing() });
      }
      if (this.sprays >= SHAKE_SPRAY.length) this.shakeT = -1;
    }
    const act = this.director.act;
    this.setFace(this.speech?.preset ?? (act ? ACT_FACE[act] : this.director.tense ? 'scared' : 'neutral'));
  }

  info(): { act: IdleAct | null; tense: boolean; wet: number; threat: Vec3Tuple | null; groom: number; shake: number; tenseCount: number; cancelled: number; face: FacePreset } {
    return { act: this.director.act, tense: this.director.tense, wet: Math.round(this.coat.level * 1000) / 1000, threat: this.threat, groom: this.stats.groom, shake: this.stats.shake, tenseCount: this.stats.tense, cancelled: this.stats.cancelled, face: this.faceNow };
  }
}
