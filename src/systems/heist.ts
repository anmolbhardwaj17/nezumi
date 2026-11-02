import type { Vec3Tuple } from '../core/events';

/**
 * P5-015 heist toolkit (GAME.md "Chapter 4 systems": Heist toolkit). Pure rules, no three, no DOM:
 *
 * - The keypad: 12 floor key plates in a 3 by 4 pad (`KEYPAD.plate` m each, the phone order 1 2 3 / 4 5 6 / 7 8 9 / * 0 #).
 *   A plate presses when the rat stands still on it (`plateUnder`, `PlatePresser`: the feet inside the plate's middle, at its
 *   height, slower than `still` m/s for `dwell` s); walking across the pad presses nothing. A pressed plate presses again only
 *   after the feet left it. The code is the save's four digits (M26's page). `pressKey` judges a press: a right digit adds
 *   to the entry (a chirp), the last right digit opens it (`ok`); a wrong one (any plate that is not the next digit, `*` and
 *   `#` too) buzzes, resets the entry and counts toward the alarm: `alarmAfter` wrongs in a row (no right digit between)
 *   ring it, and the row starts again.
 * - The drawer (`DrawerState`): `interact` pulls it open over `DRAWER.open` s (it slides `travel` m), then it is open and its
 *   item shows.
 * - The entry choice (`EntryChoice`): two or more entrances, each with a commit zone just inside it; the first zone the feet
 *   come into is the choice (once).
 */
export const KEYPAD = {
  /** Plate size (m, square), the gap between plates (m), the plate's top over the pad's floor (m). */
  plate: 0.22,
  gap: 0.012,
  top: 0.014,
  cols: 3,
  rows: 4,
  /** Seconds the feet stand still on a plate before it presses, and the speed under which they count as still (m/s). */
  dwell: 0.2,
  still: 0.25,
  /** The feet must be this far inside the plate's edge (m): a rat on a seam presses nothing. */
  inset: 0.03,
  /** The feet within this of the plate's top (m): a jump over the pad presses nothing. */
  heightReach: 0.05,
  /** A wrong press buzzes: heard this far (m). */
  wrongNoise: 3,
  /** A press (the plate's click) is heard this far (m). */
  pressNoise: 0.4,
  /** Wrong presses in a row that ring the alarm. */
  alarmAfter: 3,
  /** How far a pressed plate sinks (m), and how long it stays down after the feet leave it (s). */
  sink: 0.006,
  /** The four digits a code has. */
  length: 4,
} as const;

/** The plate labels in pad order: row 0 (the row nearest the door) first, left to right as the rat faces the door. */
export const KEY_LABELS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'] as const;
export type KeyLabel = (typeof KEY_LABELS)[number];

/** A valid code is `KEYPAD.length` digits. */
export const keypadCodeOk = (code: unknown): code is string => typeof code === 'string' && new RegExp(`^\\d{${KEYPAD.length}}$`).test(code);

/** Plate pitch (m): plate plus gap. */
export const platePitch = (): number => KEYPAD.plate + KEYPAD.gap;

/**
 * A plate's middle in the pad's own frame (m): local +z points at the door (row 0 farthest), local +x is the rat's left as it
 * faces the door (yaw 0 faces +z, so the right hand is -x).
 */
export function plateLocal(index: number): [number, number] {
  const p = platePitch();
  const row = Math.floor(index / KEYPAD.cols);
  const col = index % KEYPAD.cols;
  return [(1 - col) * p, (1.5 - row) * p];
}

/** World point to the pad's frame (`yaw`: the pad's heading, yaw 0 faces +z). */
export function toPadLocal(pad: { pos: Vec3Tuple; yaw: number }, p: Vec3Tuple): [number, number, number] {
  const dx = p[0] - pad.pos[0];
  const dz = p[2] - pad.pos[2];
  const c = Math.cos(pad.yaw);
  const s = Math.sin(pad.yaw);
  // Inverse of the yaw turn (x' = x c + z s, z' = -x s + z c rotates local to world).
  return [dx * c - dz * s, p[1] - pad.pos[1], dx * s + dz * c];
}

/** The pad's frame to world. */
export function fromPadLocal(pad: { pos: Vec3Tuple; yaw: number }, lx: number, ly: number, lz: number): Vec3Tuple {
  const c = Math.cos(pad.yaw);
  const s = Math.sin(pad.yaw);
  return [pad.pos[0] + lx * c + lz * s, pad.pos[1] + ly, pad.pos[2] - lx * s + lz * c];
}

/** A plate's middle on its top, in world meters. */
export function plateWorld(pad: { pos: Vec3Tuple; yaw: number }, index: number): Vec3Tuple {
  const [lx, lz] = plateLocal(index);
  return fromPadLocal(pad, lx, KEYPAD.top, lz);
}

/** The plate index for a label. */
export const plateOf = (label: KeyLabel | string): number => KEY_LABELS.indexOf(label as KeyLabel);

/**
 * The plate the feet stand on (its index), or -1: inside the plate's square by `inset`, within `heightReach` of its top.
 * `edge` (true) uses the whole square with no inset (to tell when the feet have left a plate).
 */
export function plateUnder(pad: { pos: Vec3Tuple; yaw: number }, feet: Vec3Tuple, edge = false): number {
  const [lx, ly, lz] = toPadLocal(pad, feet);
  if (Math.abs(ly - KEYPAD.top) > KEYPAD.heightReach) return -1;
  const half = KEYPAD.plate / 2 - (edge ? 0 : KEYPAD.inset);
  for (let i = 0; i < KEY_LABELS.length; i++) {
    const [cx, cz] = plateLocal(i);
    if (Math.abs(lx - cx) <= half && Math.abs(lz - cz) <= half) return i;
  }
  return -1;
}

/**
 * Per pad: which plate the feet press. `step` gets the feet each fixed step and returns a plate index the step it presses,
 * else -1. `holding` is the plate being stood on (sinking), `down` the last pressed plate while the feet stay on it.
 */
export class PlatePresser {
  /** The plate under the feet now (inset), its still time (s). */
  holding = -1;
  stillFor = 0;
  /** A pressed plate (index) the feet have not left yet: it does not press again. */
  down = -1;
  private last: Vec3Tuple | null = null;

  constructor(private readonly pad: { pos: Vec3Tuple; yaw: number }) {}

  reset(): void {
    this.holding = -1;
    this.stillFor = 0;
    this.down = -1;
    this.last = null;
  }

  step(dt: number, feet: Vec3Tuple | null): number {
    if (!feet || dt <= 0) {
      this.reset();
      return -1;
    }
    const speed = this.last ? Math.hypot(feet[0] - this.last[0], feet[2] - this.last[2]) / dt : Infinity;
    this.last = [feet[0], feet[1], feet[2]];
    // The pressed plate re-arms once the feet are off its whole square.
    if (this.down >= 0 && plateUnder(this.pad, feet, true) !== this.down) this.down = -1;
    const under = plateUnder(this.pad, feet);
    if (under !== this.holding) {
      this.holding = under;
      this.stillFor = 0;
    }
    if (under < 0 || under === this.down) return -1;
    if (speed <= KEYPAD.still) this.stillFor += dt;
    else this.stillFor = 0;
    if (this.stillFor + 1e-9 < KEYPAD.dwell) return -1;
    this.down = under;
    this.stillFor = 0;
    return under;
  }
}

/** The code entry of one keypad. */
export interface KeypadEntry {
  /** The four digits that open it, or null (a dark pad: presses do nothing). */
  code: string | null;
  /** The right digits so far. */
  typed: string;
  /** Wrong presses in a row (a right digit breaks the row). */
  wrongs: number;
  /** Opened: further presses do nothing. */
  open: boolean;
}

export const newKeypadEntry = (code: string | null): KeypadEntry => ({ code: keypadCodeOk(code) ? code : null, typed: '', wrongs: 0, open: false });

export type KeyResult =
  /** A right digit (not the last): `typed` now. */
  | { kind: 'digit'; key: string; typed: string }
  /** The last right digit: the pad opens. */
  | { kind: 'ok'; key: string; typed: string }
  /** A wrong press: the entry reset; `wrongs` in a row now; `alarm` when this one rang it (the row starts again). */
  | { kind: 'wrong'; key: string; wrongs: number; alarm: boolean; had: string }
  /** Nothing happens (open already, or a dark pad). */
  | { kind: 'ignored'; key: string };

/** Judges one press on the pad (changes `e`). */
export function pressKey(e: KeypadEntry, key: string): KeyResult {
  if (e.open || e.code === null) return { kind: 'ignored', key };
  const want = e.code[e.typed.length];
  if (key === want) {
    e.typed += key;
    e.wrongs = 0;
    if (e.typed === e.code) {
      e.open = true;
      return { kind: 'ok', key, typed: e.typed };
    }
    return { kind: 'digit', key, typed: e.typed };
  }
  const had = e.typed;
  e.typed = '';
  e.wrongs += 1;
  const alarm = e.wrongs >= KEYPAD.alarmAfter;
  if (alarm) e.wrongs = 0;
  return { kind: 'wrong', key, wrongs: alarm ? KEYPAD.alarmAfter : e.wrongs, alarm, had };
}

/** Drawer numbers. */
export const DRAWER = {
  /** Seconds from the pull to open. */
  open: 1.0,
  /** The pull's scrape is heard this far (m). */
  noise: 0.5,
  /** How far it slides out (m). */
  travel: 0.32,
} as const;

/** One drawer: `t` s into the pull (0 closed), `open` once it is all the way out. */
export interface DrawerState {
  t: number;
  pulling: boolean;
  open: boolean;
}

export const newDrawer = (): DrawerState => ({ t: 0, pulling: false, open: false });

/** Starts the pull; false when it is already pulling or open. */
export function pullDrawer(d: DrawerState): boolean {
  if (d.pulling || d.open) return false;
  d.pulling = true;
  d.t = 0;
  return true;
}

/** Advances a pull; true on the step it comes fully open. */
export function stepDrawer(d: DrawerState, dt: number): boolean {
  if (!d.pulling) return false;
  d.t = Math.min(DRAWER.open, d.t + dt);
  if (d.t + 1e-9 < DRAWER.open) return false;
  d.t = DRAWER.open;
  d.pulling = false;
  d.open = true;
  return true;
}

/** How far out it is (m): a pull that starts with a tug and eases in at the end. */
export function drawerSlide(d: DrawerState): number {
  if (d.open) return DRAWER.travel;
  const u = Math.max(0, Math.min(1, d.t / DRAWER.open));
  return DRAWER.travel * u * u * (3 - 2 * u);
}

/** An entrance's commit zone (an axis aligned box just inside it). */
export interface EntryZone {
  id: string;
  min: Vec3Tuple;
  max: Vec3Tuple;
}

/** The entry choice: the first zone the feet come into is the one (`step` returns its id on that step, else null). */
export class EntryChoice {
  chosen: string | null = null;

  constructor(readonly zones: readonly EntryZone[]) {}

  step(feet: Vec3Tuple | null): string | null {
    if (this.chosen !== null || !feet) return null;
    for (const z of this.zones) {
      if (feet[0] < z.min[0] || feet[0] > z.max[0] || feet[1] < z.min[1] || feet[1] > z.max[1] || feet[2] < z.min[2] || feet[2] > z.max[2]) continue;
      this.chosen = z.id;
      return z.id;
    }
    return null;
  }

  reset(): void {
    this.chosen = null;
  }
}

/**
 * GAME.md: the alarm sends the nearest officer to the keypad. The id of the guard of `archetypes` nearest `at` (flat distance),
 * or null with none.
 */
export function nearestResponder(guards: ReadonlyArray<{ id: string; archetype: string; pos: Vec3Tuple }>, at: Vec3Tuple, archetypes: readonly string[] = ['officer', 'mori']): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const g of guards) {
    if (!archetypes.includes(g.archetype)) continue;
    const d = Math.hypot(g.pos[0] - at[0], g.pos[2] - at[2]);
    if (d < bestD) {
      bestD = d;
      best = g.id;
    }
  }
  return best;
}

/**
 * P5-083: the keypad camera frames a human who comes for the rat (the alarm's officer). One not calm (any state but `idle` and
 * `patrol`: a calm man walking past is not framed) within `enter` m of the feet (flat, on the same floor: `floor` m up or
 * down) is picked, the nearest; the picked one is kept while he is within `leave` m and not calm. `enter` is over the 3 m the
 * framing is promised from, so the turn (about 0.7 s at `CAMERA.guide.rate`) is done by the time he is that close.
 * `lean`: how far (rad) the look leans from him toward the pad's heading, so the plates stay in the frame too. `arm` (m, at
 * least) and `pitch` (orbit, rad): the camera pulls back and drops to a level look, so a 1.7 m man a step from the rat shows
 * his torso, not only his legs (at the walk arm 0.7 m and pitch 0.15 his chest left the frame's top 0.8 m from the rat).
 */
export const PAD_THREAT = { enter: 3.9, leave: 4.4, floor: 1.2, lean: 0.35, arm: 0.95, pitch: 0.08 } as const;

const CALM_STATES: readonly string[] = ['idle', 'patrol'];

/** The id of the human the pad camera frames (`PAD_THREAT`), or null. `kept`: the one framed on the last step. */
export function pickPadThreat(guards: ReadonlyArray<{ id: string; state: string; pos: Vec3Tuple }>, feet: Vec3Tuple, kept: string | null): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const g of guards) {
    if (CALM_STATES.includes(g.state) || Math.abs(g.pos[1] - feet[1]) > PAD_THREAT.floor) continue;
    const d = Math.hypot(g.pos[0] - feet[0], g.pos[2] - feet[2]);
    if (g.id === kept && d <= PAD_THREAT.leave) return g.id;
    if (d <= PAD_THREAT.enter && d < bestD) {
      bestD = d;
      best = g.id;
    }
  }
  return best;
}

/**
 * The pad camera's yaw with a human at `at` to frame (`PAD_THREAT`): the look from the rat toward him, so the camera stands on
 * the rat's far side from him (as far from him as the arm reaches: his torso, not only his shins, fits the frame), leaned at
 * most `lean` rad toward the pad's heading `padYaw`. Yaw 0 looks along +z.
 */
export function padThreatYaw(padYaw: number, feet: Vec3Tuple, at: Vec3Tuple): number {
  const toward = Math.atan2(at[0] - feet[0], at[2] - feet[2]);
  const d = Math.atan2(Math.sin(padYaw - toward), Math.cos(padYaw - toward));
  const y = toward + Math.max(-PAD_THREAT.lean, Math.min(PAD_THREAT.lean, d));
  return Math.atan2(Math.sin(y), Math.cos(y));
}
