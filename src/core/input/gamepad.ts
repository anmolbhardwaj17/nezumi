import type { SourceFrame } from './bindings';
import type { InputDevice } from './device';

/** The slice of the Gamepad API we use (standard mapping), so the mapping is testable without a browser. */
export interface PadLike {
  buttons: ReadonlyArray<{ value: number; pressed: boolean }>;
  axes: ReadonlyArray<number>;
}

/** Standard mapping: axes 0,1 = left stick, 2,3 = right stick; buttons 0..16 as `pad:b<n>`. */
export function padToSources(pad: PadLike, frame: SourceFrame): void {
  pad.buttons.forEach((b, i) => {
    const v = b.pressed && b.value === 0 ? 1 : b.value;
    if (v !== 0) frame.set(`pad:b${i}`, v);
  });
  const ax = (i: number): number => pad.axes[i] ?? 0;
  frame.set('pad:ls:x', ax(0));
  frame.set('pad:ls:y', ax(1));
  frame.set('pad:rs:x', ax(2));
  frame.set('pad:rs:y', ax(3));
}

export class GamepadDevice implements InputDevice {
  readonly id = 'gamepad';

  poll(frame: SourceFrame): void {
    let pads: ArrayLike<Gamepad | null> | undefined;
    try {
      pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : undefined;
    } catch {
      return; // blocked by permissions policy
    }
    if (!pads) return;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p?.connected) {
        padToSources(p, frame);
        return; // first connected pad only
      }
    }
  }

  dispose(): void {}
}
