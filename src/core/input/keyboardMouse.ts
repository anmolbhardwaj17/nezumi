import { SourceLatch, type InputDevice } from './device';
import type { SourceFrame } from './bindings';

/** Keyboard and mouse. Mouse movement only counts while the pointer is locked. */
export class KeyboardMouseDevice implements InputDevice {
  readonly id = 'keyboard_mouse';
  private latch = new SourceLatch();

  constructor(private readonly doc: Document = document, private readonly win: Window = window) {
    win.addEventListener('keydown', this.onKeyDown);
    win.addEventListener('keyup', this.onKeyUp);
    win.addEventListener('blur', this.onBlur);
    doc.addEventListener('mousedown', this.onMouseDown);
    doc.addEventListener('mouseup', this.onMouseUp);
    doc.addEventListener('mousemove', this.onMouseMove);
    doc.addEventListener('contextmenu', this.onContext);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    this.latch.set(`key:${e.code}`, 1);
  };
  private onKeyUp = (e: KeyboardEvent): void => {
    this.latch.set(`key:${e.code}`, 0);
  };
  private onBlur = (): void => this.latch.clearHeld();
  private onMouseDown = (e: MouseEvent): void => {
    this.latch.set(`mouse:${e.button}`, 1);
    this.keepSideButton(e);
  };
  private onMouseUp = (e: MouseEvent): void => {
    this.latch.set(`mouse:${e.button}`, 0);
    this.keepSideButton(e);
  };
  /** P3-013: the back and forward side buttons (dodge on Mouse 4) must not page the browser back or forward in play. */
  private keepSideButton(e: MouseEvent): void {
    if ((e.button === 3 || e.button === 4) && this.doc.pointerLockElement) e.preventDefault();
  }
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.doc.pointerLockElement) return;
    this.latch.addDelta('mouse:dx', e.movementX);
    this.latch.addDelta('mouse:dy', e.movementY);
  };
  /** Right mouse is the gadget button while playing; do not open the browser menu over the game. */
  private onContext = (e: Event): void => {
    if (this.doc.pointerLockElement) e.preventDefault();
  };

  poll(frame: SourceFrame): void {
    this.latch.flush(frame);
  }

  dispose(): void {
    this.win.removeEventListener('keydown', this.onKeyDown);
    this.win.removeEventListener('keyup', this.onKeyUp);
    this.win.removeEventListener('blur', this.onBlur);
    this.doc.removeEventListener('mousedown', this.onMouseDown);
    this.doc.removeEventListener('mouseup', this.onMouseUp);
    this.doc.removeEventListener('mousemove', this.onMouseMove);
    this.doc.removeEventListener('contextmenu', this.onContext);
    this.latch.clearHeld();
  }
}
