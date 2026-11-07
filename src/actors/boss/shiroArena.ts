import type { Vec3Tuple } from '../../core/events';

/**
 * P6-031 the fight's world as Shiro's brain sees it (`shiroBrain.ts`). The region that hosts his fight builds one (`BuiltRegion.shiroArena`, the
 * Kurosawa roof's `roofArena`); the vitest lab uses the same object on a stub of the hazards. Pure data and queries, no three.
 */

export interface ShiroPose {
  pos: Vec3Tuple;
  yaw: number;
}

/** A steel a pounce can end in. */
export interface SlamPost {
  id: string;
  x: number;
  z: number;
  r: number;
}

/** A strike's line: open or not, and the steel it ends in past the target. */
export interface StrikeLine {
  open: boolean;
  post: SlamPost | null;
}

/** Cover he ambushes from. */
export interface CoverSpot {
  id: string;
  at: Vec3Tuple;
}

export interface ShiroArena {
  /** His and Haru's places at a phase's start. */
  phaseStart(n: 1 | 2 | 3): { shiro: ShiroPose; haru: ShiroPose };
  /** Tetsu's corner. */
  readonly tetsu: Vec3Tuple;
  /** Open floor round Tetsu he stalks from (phase 1). */
  readonly tetsuStands: readonly Vec3Tuple[];
  /** Behind the tank and the sign frame (phase 2). */
  readonly cover: readonly CoverSpot[];
  /** Where he runs as the letter creaks: on the slide. */
  readonly pocket: Vec3Tuple;
  /** The feet can stand here, on the roof or the catwalk's deck: a stand for a strike. */
  standable(p: Vec3Tuple): boolean;
  /** The strike from `a` at `b`, whatever the floors under them. */
  strikeLine(a: Vec3Tuple, b: Vec3Tuple): StrikeLine;
  /** A walk from `from` to `to`, `to` last, round what stands on the roof. */
  route(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple[];
  /** The point moved inside the parapet, `room` m clear of it. */
  clamp(p: Vec3Tuple, room: number): Vec3Tuple;
  /** Up on the catwalk's deck. */
  onDeck(p: Vec3Tuple): boolean;
  /** Where he drops to from the deck, on the way to `to`. */
  offDeck(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple;
  /** On the slide: the letter's shake takes him to the lip from here. */
  onSlide(p: Vec3Tuple): boolean;
  /** Bolts cut so far. */
  cut(): number;
  /** The letter is down. */
  letterDown(): boolean;
  /** Teeth on the bolts allowed: not in phase 1, the letter is phase 2's. */
  boltsOpen(on: boolean): void;
  /** P6-033: where the camera's plan does not go (the far side of the sign, from any spot on the roof). */
  readonly camAvoid: { x0: number; x1: number; z0: number; z1: number };
  /** P6-033: the drawn solid this point stands in, or null (the framing check: a camera inside the tank, the sign or the parapet). */
  solidAt(p: Vec3Tuple): string | null;
  /** P6-033: the points the camera keeps in frame while the letter creaks and falls (its top, the lane's corners), else null. */
  letterFrame(): readonly Vec3Tuple[] | null;
  /** Puts the letter on the roof with no crash: a start at phase 3. */
  stageDown(): void;
}
