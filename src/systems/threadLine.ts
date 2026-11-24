import type { Vec3Tuple } from '../core/events';
import type { Surface } from './noise';

/**
 * Thread-Line world data (P3-017, GAME.md "Chapter 2 systems", Thread-Line): the hook points and zip lines a region
 * offers the `gadget` button once Haru owns the Thread-Line (M18). Plain data, no colliders: the runtime draws them
 * (`world/threadLineView.ts`); the rules (which hook is aimed at, the slide down a zip line) are
 * `actors/player/threadLine.ts`.
 */

/** A marked hook point (a screw eye, a pipe bracket): fired at within reach and in front, then swung from as on a cord. */
export interface HookPoint {
  id: string;
  /** Where the line catches (world m). */
  point: Vec3Tuple;
  /**
   * The way the hook faces (x, z): the rat fires from this side of it (a hook on a wall bracket faces out from the
   * wall). [0, 0] takes it from any side (a hook under a beam).
   */
  facing: [number, number];
  /** Reach (m), default `MOVE.thread.range` (3 m). */
  reach?: number;
  /** What the creak sounds on (default metal). */
  surface?: Surface;
  /**
   * P4-056: the side of the swing a jump off it should land on: `far` (across, past the hook from where the line was
   * thrown) or `back` (where it was thrown from). Set, the swing assist holds a jump until the swing can throw there
   * (`swingAssist.ts`). Unset: a jump lets go at once.
   */
  land?: 'far' | 'back';
  /**
   * P7-203: with `land`, the smallest arc (rad) at which a held jump lets go and the Let go cue shows, instead of
   * `MOVE.thread.assist.minArc` (52 degrees). M18's roof hooks (a 1.7 m line, the walkway 25 to 40 degrees back) take less:
   * pumped, their swing only just touched 52 degrees, so the cue flickered.
   */
  releaseArc?: number;
}

/**
 * A zip line (a sloped laundry line or cable, at least 5 degrees): a polyline the rat hangs under from its paws on a
 * short loop of thread and slides down. The high end is wherever the polyline is higher; a sag in the middle is allowed.
 */
export interface ZipLine {
  id: string;
  /** The line, end to end (world m), at least two points. */
  points: Vec3Tuple[];
  /** Drawn radius (m). */
  radius: number;
  surface: Surface;
  /** False when the region draws the line itself (default: the runtime draws it). */
  drawn?: boolean;
  /** Drawn colour (hex). */
  color?: number;
}

/** The drawn Thread-Line (fishing line): thin and pale so it reads against dark walls. */
export const THREAD_DRAW = { radius: 0.0018, color: 0xd9d5ca, glow: 0x5c5850, zipColor: 0x8a8f94 } as const;
