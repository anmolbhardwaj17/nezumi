import { touchSources, type SourceFrame } from './bindings';
import type { ButtonActionId } from './actions';
import { SourceLatch, type InputDevice } from './device';

/**
 * P7-007: touch as one more input device. The on screen controls (src/ui/touch/touchControls.ts) feed it: the floating
 * stick's deflection, the drag deltas of the look half and the context buttons. It publishes `touch:*` sources
 * (`touchSources`) that resolve through fixed bindings (`touchBinding`), so gameplay reads the same actions as for keys
 * and pads and never knows a finger was used.
 *
 * `touch:active` is published while a finger is down and for TOUCH_MOUSE_GRACE_MS after the last one lifts: a browser
 * sends compatibility mouse events after a tap, and the InputManager must not take those for a real mouse.
 */
export const TOUCH_MOUSE_GRACE_MS = 900;
/** Published every poll while a touch is down or inside the grace window. */
export const TOUCH_ACTIVE = 'touch:active';
/** A pulse for a touch that did not land on a control (a menu tap): it still says the player uses touch. */
export const TOUCH_TAP = 'touch:tap';
/**
 * P7-336: a drag's look is let out over a short ease (time constant, s) instead of all on the poll it came, so a jerky
 * thumb (touch events come in bursts) turns the camera smoothly. Every pixel of the drag still arrives.
 */
export const TOUCH_LOOK_SMOOTH_S = 0.05;

export class TouchDevice implements InputDevice {
  readonly id = 'touch';
  private latch = new SourceLatch();
  private stick = { x: 0, y: 0 };
  private fingers = 0;
  private lastTouchMs = -Infinity;
  private tapPending = false;
  /** Drag pixels not yet let out (P7-336 smoothing). */
  private lookPending = { x: 0, y: 0 };

  constructor(private readonly now: () => number = () => performance.now()) {}

  /** The floating stick's deflection, each axis -1..1 (y +1 is forward); 0, 0 when the finger is up. */
  setStick(x: number, y: number): void {
    this.stick = { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
  }

  /** A drag on the look half, in CSS px since the last call. Summed until the next poll. */
  addLook(dx: number, dy: number): void {
    if (Number.isFinite(dx)) this.lookPending.x += dx;
    if (Number.isFinite(dy)) this.lookPending.y += dy;
  }

  /** An on screen button down or up. A press and release between two polls still counts once (the latch). */
  setButton(action: ButtonActionId, down: boolean): void {
    this.latch.set(touchSources(action).button, down ? 1 : 0);
  }

  /** How many fingers are on the glass now (the overlay counts them); the grace window runs from the last lift. */
  setFingers(n: number): void {
    this.fingers = Math.max(0, n);
    this.lastTouchMs = this.now();
  }

  /** A touch anywhere (a menu tap included): marks touch as the device in use. */
  noteTouch(): void {
    this.lastTouchMs = this.now();
    this.tapPending = true;
  }

  /** True while a finger is down or inside the grace window after the last one lifted. */
  get active(): boolean {
    return this.fingers > 0 || this.now() - this.lastTouchMs < TOUCH_MOUSE_GRACE_MS;
  }

  /** Lets go of everything (the overlay hides, the page loses focus). */
  releaseAll(): void {
    this.stick = { x: 0, y: 0 };
    this.lookPending = { x: 0, y: 0 };
    this.latch.clearHeld();
  }

  poll(frame: SourceFrame, dtSec = 1 / 60): void {
    // P7-336: the pending drag eases out (TOUCH_LOOK_SMOOTH_S); a last scrap under a tenth of a pixel goes at once.
    const p = this.lookPending;
    if (p.x !== 0 || p.y !== 0) {
      const k = 1 - Math.exp(-Math.max(0, dtSec) / TOUCH_LOOK_SMOOTH_S);
      const done = Math.abs(p.x) < 0.1 && Math.abs(p.y) < 0.1;
      const ox = done ? p.x : p.x * k;
      const oy = done ? p.y : p.y * k;
      const s = touchSources('look');
      this.latch.addDelta(s.x, ox);
      this.latch.addDelta(s.y, oy);
      this.lookPending = { x: p.x - ox, y: p.y - oy };
    }
    const m = touchSources('move');
    if (this.stick.x !== 0) frame.set(m.x, this.stick.x);
    if (this.stick.y !== 0) frame.set(m.y, this.stick.y);
    this.latch.flush(frame);
    if (this.active) frame.set(TOUCH_ACTIVE, 1);
    if (this.tapPending) {
      frame.set(TOUCH_TAP, 1);
      this.tapPending = false;
    }
  }

  dispose(): void {
    this.releaseAll();
  }
}
