import { SourceLatch, type InputDevice } from './device';
import type { SourceFrame } from './bindings';

/**
 * P3-037: the click that grabs the pointer lock (`attachPointerLock`: a click on the game while it may lock). That press
 * is the player getting the mouse back, never an action: its button (left mouse is attack) and its release are not seen.
 */
export interface LockClick {
  /** The element the lock click lands on (the game root). */
  target: { contains(node: Node | null): boolean };
  /** The game may take the lock now (in play, not on a menu). */
  canRequest(): boolean;
}

/** Keyboard and mouse. Mouse movement only counts while the pointer is locked. */
export class KeyboardMouseDevice implements InputDevice {
  readonly id = 'keyboard_mouse';
  private latch = new SourceLatch();
  /** Buttons pressed by the lock click, swallowed until they come up. */
  private readonly swallowed = new Set<number>();
  /** P3-037: set once the game root and its lock rule exist (main.ts). */
  lockClick: LockClick | null = null;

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
  private onBlur = (): void => {
    this.latch.clearHeld();
    this.swallowed.clear();
  };
  private onMouseDown = (e: MouseEvent): void => {
    if (this.isLockClick(e)) {
      this.swallowed.add(e.button);
      return;
    }
    this.latch.set(`mouse:${e.button}`, 1);
    this.keepSideButton(e);
  };
  private onMouseUp = (e: MouseEvent): void => {
    if (this.swallowed.delete(e.button)) return;
    this.latch.set(`mouse:${e.button}`, 0);
    this.keepSideButton(e);
  };
  /** P3-037: a press on the game while the pointer is free and the game may lock it is the lock click. */
  private isLockClick(e: MouseEvent): boolean {
    const lc = this.lockClick;
    if (!lc || this.doc.pointerLockElement) return false;
    return lc.target.contains(e.target as Node | null) && lc.canRequest();
  }
  /** P3-013: the back and forward side buttons (dodge on Mouse 4, the gadget on Mouse 5 since P5-072) must not page the browser back or forward in play. */
  private keepSideButton(e: MouseEvent): void {
    if ((e.button === 3 || e.button === 4) && this.doc.pointerLockElement) e.preventDefault();
  }
  private onMouseMove = (e: MouseEvent): void => {
    if (!this.doc.pointerLockElement) return;
    this.latch.addDelta('mouse:dx', e.movementX);
    this.latch.addDelta('mouse:dy', e.movementY);
  };
  /** Right mouse is block while playing (P5-012); do not open the browser menu over the game. */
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
