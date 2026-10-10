/**
 * The cooking minigame's shared shapes (P2-016). Every step model is pure: it advances only by `update(dt, input)`, its
 * randomness comes from its own seed, and `describe()` is plain data for the view, the debug state and the cook bot.
 */
export type StepKind = 'chop' | 'stir' | 'heat' | 'season' | 'plate';
export const STEP_KINDS: readonly StepKind[] = ['chop', 'stir', 'heat', 'season', 'plate'];

/** Plate slots go round the plate: 0 up, 1 right, 2 down, 3 left (a direction press points at its slot). */
export type Dir = 'up' | 'right' | 'down' | 'left';
export const SLOT_DIRS: readonly Dir[] = ['up', 'right', 'down', 'left'];

/** One frame of input as the step sees it (built from the action layer and the mouse by the overlay). */
export interface StepInput {
  /** A press this frame (interact, confirm, a click on the stage). Judged at the step time before this frame's dt. */
  press: boolean;
  /** Held during this frame (heat). */
  hold: boolean;
  /** Steer -1..1 during this frame (stir). */
  axis: number;
  /** Direction presses this frame (plate). */
  dirs: readonly Dir[];
  /** A slot clicked this frame (plate), or null. */
  pick: number | null;
}

export const NO_INPUT: StepInput = { press: false, hold: false, axis: 0, dirs: [], pick: null };

/** How a press or a moment went. `stray`: a press with nothing to hit; `wrong`: a piece aimed at the wrong slot. */
export type Judgement = 'perfect' | 'good' | 'ok' | 'miss' | 'stray' | 'wrong' | 'burn';

/** What happened in one update, for the feedback pops and the sounds. */
export interface StepEvent {
  type: 'judge' | 'enter' | 'leave' | 'burn' | 'place' | 'cursor' | 'hot';
  judgement?: Judgement;
  /** Which marker, shake, piece or slot. */
  index?: number;
  /** Step time of the event (s). */
  t: number;
}

export interface Windows {
  perfect: number;
  good: number;
  ok?: number;
}

export interface ChopMarker {
  /** Step time the marker reaches the line (s). */
  t: number;
  result: Judgement | null;
  /** Press time minus beat time (s), once hit. */
  offset: number | null;
}

export interface ChopState {
  kind: 'chop';
  t: number;
  duration: number;
  /** Seconds a marker takes to slide from the right edge to the line. */
  travel: number;
  windows: Windows;
  markers: ChopMarker[];
  strays: number;
  combo: number;
}

export interface StirState {
  kind: 'stir';
  t: number;
  duration: number;
  /** Time before scoring starts (the needle is brought to the zone). */
  warmup: number;
  needle: number;
  vel: number;
  zone: { center: number; half: number; vel: number };
  inside: boolean;
  insideTime: number;
  scoredTime: number;
}

export interface HeatState {
  kind: 'heat';
  t: number;
  duration: number;
  warmup: number;
  heat: number;
  rate: number;
  band: { lo: number; hi: number };
  burnAt: number;
  holding: boolean;
  inBand: boolean;
  burned: boolean;
  insideTime: number;
  scoredTime: number;
}

export interface SeasonShake {
  result: Judgement | null;
  offset: number | null;
}

export interface SeasonState {
  kind: 'season';
  t: number;
  windows: Windows;
  needle: number;
  mark: number;
  /** Full swing period now (s); each shake swings a little faster. */
  period: number;
  /** Step time the needle next crosses the mark (s). */
  nextPass: number;
  shakes: SeasonShake[];
  /** The shake being aimed (index), or shakes.length when all are done. */
  current: number;
  /** Presses are ignored until this step time (a short settle after each shake). */
  settleUntil: number;
  /** The current shake counts as a miss at this step time. */
  deadline: number;
}

export interface PlatePiece {
  /** Ingredient id. */
  id: string;
  /** Slot index (SLOT_DIRS) the piece belongs in. */
  target: number;
  placedAt: number | null;
  score: number;
}

export interface PlateState {
  kind: 'plate';
  t: number;
  limit: number;
  /** Seconds per piece that still count as quick (full marks). */
  quick: number;
  pieces: PlatePiece[];
  /** The piece to place next (index), or pieces.length when all are placed. */
  next: number;
  cursor: number | null;
  mistakes: number;
}

export type StepState = ChopState | StirState | HeatState | SeasonState | PlateState;

export interface StepModel {
  readonly kind: StepKind;
  /** Step time (s), from 0 when the step's play starts. */
  readonly t: number;
  readonly done: boolean;
  /** 0..1: final once done, the score so far before. */
  score(): number;
  /** Advances by `dt` with this frame's input; returns what happened. */
  update(dt: number, input: StepInput): StepEvent[];
  describe(): StepState;
}
