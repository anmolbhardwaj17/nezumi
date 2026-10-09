import type { SourceFrame } from './bindings';
import type { InputDevice } from './device';

/** The slice of the Gamepad API we use (standard mapping), so the mapping is testable without a browser. */
export interface PadLike {
  buttons: ReadonlyArray<{ value: number; pressed: boolean }>;
  axes: ReadonlyArray<number>;
  /** Gamepad API id string ("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e ...)"), for the prompt glyphs. */
  id?: string;
  connected?: boolean;
}

const STICK_SOURCES = ['pad:ls:x', 'pad:ls:y', 'pad:rs:x', 'pad:rs:y'] as const;
/** A stick past this counts as the pad being used (menus are driven by the stick on some pads). */
export const STICK_ACTIVE = 0.6;

/**
 * Standard mapping: axes 0,1 = left stick, 2,3 = right stick; buttons 0..16 as `pad:b<n>`. Several pads merge into one
 * frame (the strongest value of a source wins), so any connected pad plays.
 */
export function padToSources(pad: PadLike, frame: SourceFrame): void {
  pad.buttons.forEach((b, i) => {
    const v = b.pressed && b.value === 0 ? 1 : b.value;
    const s = `pad:b${i}`;
    if (v !== 0 && v > (frame.get(s) ?? 0)) frame.set(s, v);
  });
  STICK_SOURCES.forEach((s, i) => {
    const v = pad.axes[i] ?? 0;
    const cur = frame.get(s);
    if (cur === undefined || Math.abs(v) > Math.abs(cur)) frame.set(s, v);
  });
}

/** True when the pad shows a fresh press or a stick push compared with `prev` (its own previous poll). */
function padHot(pad: PadLike, prev: Set<number>): { hot: boolean; now: Set<number> } {
  const now = new Set<number>();
  let hot = false;
  pad.buttons.forEach((b, i) => {
    const v = b.pressed && b.value === 0 ? 1 : b.value;
    if (v >= 0.5) {
      now.add(i);
      if (!prev.has(i)) hot = true;
    }
  });
  pad.axes.forEach((a, i) => {
    if (i < 4 && Math.abs(a) > STICK_ACTIVE) {
      now.add(100 + i);
      if (!prev.has(100 + i)) hot = true;
    }
  });
  return { hot, now };
}

export type GamepadList = () => ArrayLike<PadLike | null> | undefined;

const browserPads: GamepadList = () => {
  try {
    return typeof navigator !== 'undefined' && navigator.getGamepads ? (navigator.getGamepads() as ArrayLike<Gamepad | null>) : undefined;
  } catch {
    return undefined; // blocked by permissions policy
  }
};

/**
 * Every connected pad (standard mapping). The ACTIVE pad is the one that was pressed or pushed last: its id picks the
 * prompt glyphs (Xbox, PlayStation, other) and rumble goes to it.
 */
export class GamepadDevice implements InputDevice {
  readonly id = 'gamepad';
  private prev = new Map<number, Set<number>>();
  private activeIndex = -1;
  private activePadId: string | null = null;

  constructor(private readonly list: GamepadList = browserPads) {}

  poll(frame: SourceFrame): void {
    const pads = this.list();
    if (!pads) return;
    let first = -1;
    let activeSeen = false;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p || p.connected === false) {
        this.prev.delete(i);
        continue;
      }
      if (first < 0) first = i;
      padToSources(p, frame);
      const { hot, now } = padHot(p, this.prev.get(i) ?? new Set());
      this.prev.set(i, now);
      if (hot) {
        this.activeIndex = i;
        this.activePadId = p.id ?? '';
      }
      if (i === this.activeIndex) activeSeen = true;
    }
    // The active pad was unplugged: fall back to the first one still connected.
    if (!activeSeen) {
      this.activeIndex = first;
      this.activePadId = first >= 0 ? (pads[first]?.id ?? '') : null;
    }
  }

  /** Id string of the pad used last (null with no pad connected). */
  activePadIdString(): string | null {
    return this.activePadId;
  }

  /** The live Gamepad object of the active pad (a fresh snapshot, for rumble). */
  activePad(): PadLike | null {
    if (this.activeIndex < 0) return null;
    const pads = this.list();
    return (pads && pads[this.activeIndex]) ?? null;
  }

  dispose(): void {}
}
