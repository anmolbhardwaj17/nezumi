import type { SourceFrame, SourceId } from './bindings';

/**
 * A device publishes raw source values into the frame once per poll. Keyboard/mouse, gamepad and
 * the injected (debug) device exist today; touch will be another implementation publishing
 * `touch:*` sources, with default bindings added for them. Gameplay never sees devices.
 */
export interface InputDevice {
  readonly id: string;
  poll(frame: SourceFrame, dtSec: number): void;
  dispose(): void;
  /** Gamepads only: id string of the pad used last (picks the prompt glyph family, P2-075). */
  activePadIdString?(): string | null;
}

/**
 * Holds source values and latches anything set non-zero since the last poll, so a press and
 * release between two polls (a quick tap, or a debug press-then-release) is still seen once.
 * Deltas (mouse movement) accumulate and reset on poll.
 */
export class SourceLatch {
  private held = new Map<SourceId, number>();
  private latched = new Map<SourceId, number>();
  private deltas = new Map<SourceId, number>();

  set(source: SourceId, value: number): void {
    if (value === 0) this.held.delete(source);
    else this.held.set(source, value);
    if (value !== 0) this.latched.set(source, value);
  }

  addDelta(source: SourceId, amount: number): void {
    this.deltas.set(source, (this.deltas.get(source) ?? 0) + amount);
  }

  clearHeld(): void {
    this.held.clear();
  }

  flush(frame: SourceFrame): void {
    for (const [s, v] of this.latched) frame.set(s, v);
    for (const [s, v] of this.held) frame.set(s, v);
    for (const [s, v] of this.deltas) frame.set(s, (frame.get(s) ?? 0) + v);
    this.latched.clear();
    this.deltas.clear();
  }
}
