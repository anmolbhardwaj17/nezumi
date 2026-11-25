import {
  ACTION_DEFS,
  AXIS_ACTIONS,
  BUTTON_ACTIONS,
  type ActionId,
  type AxisActionId,
  type ButtonActionId,
  type Vec2,
} from './actions';
import {
  defaultBindings,
  injectedBinding,
  resolveAxis2,
  resolveButton,
  touchBinding,
  type AxisBinding,
  type Binding,
  type BindingMap,
  type ButtonBinding,
  type SourceFrame,
} from './bindings';
import type { InputDevice } from './device';
import { isCapturable, isKeyboardSource, isPadSource, isTouchSource, type DeviceKind } from './labels';
import { TOUCH_ACTIVE, TOUCH_TAP } from './touch';
import { InjectedDevice, type InjectValue } from './injected';
import { padFamily, type PadFamily, type PromptDevice } from './padFamily';

export interface ActionSnapshot {
  /** Names of buttons currently down plus axes currently non-zero, for the debug overlay. */
  active: string[];
  move: Vec2;
  look: Vec2;
}

type PressListener = () => void;

/**
 * Turns device source frames into action state.
 * - `poll(dt)` runs once per render frame: devices -> source frame -> bindings -> actions.
 * - Edges (`pressed`, `released`) and accumulated `look` persist until `endStep()`, which Game runs
 *   after the last fixed step of each tick (`game.addLateSystem`), so fixed-step gameplay never misses
 *   an edge and never sees it twice.
 * - `onPress` callbacks fire immediately in `poll`, so UI and pause work even when the sim is paused.
 */
export class InputManager {
  private devices: InputDevice[] = [];
  private bindings: BindingMap;
  readonly injected = new InjectedDevice();

  private downNow = new Map<ButtonActionId, boolean>();
  private value = new Map<ButtonActionId, number>();
  private pressedLatch = new Set<ButtonActionId>();
  private releasedLatch = new Set<ButtonActionId>();
  private axes = new Map<AxisActionId, Vec2>();
  private listeners = new Map<ButtonActionId, Set<PressListener>>();
  /** Device the player touched last (prompts show its glyphs). Injected input never changes it. */
  private lastKind: DeviceKind = 'keyboard';
  private captureCb: ((source: string) => void) | null = null;
  private heldRaw = new Set<string>();
  /** P7-007: touch sources non-zero on the last poll (only a newly touched control switches the prompts to touch). */
  private heldTouch = new Set<string>();
  /** Family of the pad used last (default Xbox style until a pad says otherwise), and the id it came from. */
  private padFam: PadFamily = 'xbox';
  private padIdSeen: string | null = null;
  private famCache = new Map<string, PadFamily>();
  /** Poll serial at which `promptDevice` last changed, and a counter that moves on every change of device or bindings. */
  private deviceChangedAt = 0;
  private promptVersion = 0;
  /**
   * P2-032 cutscenes: while muted, gameplay actions (everything but `pause` and the `ui_*` actions) read only the scripted
   * values (`script`), never a device. A button still held when the mute ends stays up until it is released, so the
   * confirm press that skipped a cutscene never turns into a jump.
   */
  private muted = false;
  private scripted = new Map<ActionId, number | Vec2>();
  private heldAtUnmute = new Set<ActionId>();

  /** P7-442: one source frame map, cleared each poll (a new Map a frame was garbage). */
  private readonly frameMap: SourceFrame = new Map();
  /** P7-442: each action's bindings with its injected and touch ones appended, rebuilt only when its bindings change. */
  private readonly allBindings = new Map<ActionId, Binding[]>();

  /** The action's bindings, then its injected and touch bindings (fixed sources); reused while the bindings are the same. */
  private bindingsWithFixed(a: ActionId): Binding[] {
    const own = this.bindings[a] as readonly Binding[];
    const all = this.allBindings.get(a);
    if (all && all.length === own.length + 2) {
      let same = true;
      for (let i = 0; i < own.length; i++) {
        if (all[i] !== own[i]) {
          same = false;
          break;
        }
      }
      if (same) return all;
    }
    const made: Binding[] =
      ACTION_DEFS[a].kind === 'button' ? [...own, injectedBinding(a as ButtonActionId), touchBinding(a as ButtonActionId)] : [...own, injectedBinding(a as AxisActionId), touchBinding(a as AxisActionId)];
    this.allBindings.set(a, made);
    return made;
  }

  constructor(bindings: BindingMap = defaultBindings()) {
    this.bindings = bindings;
    this.devices.push(this.injected);
    for (const a of AXIS_ACTIONS) this.axes.set(a, { x: 0, y: 0 });
  }

  addDevice(d: InputDevice): void {
    this.devices.push(d);
  }

  getBindings(): BindingMap {
    return this.bindings;
  }

  setBindings(b: BindingMap): void {
    this.bindings = b;
    this.promptVersion++;
  }

  /** The single entry point for injected input (debug API, autopilot). Goes through poll like any device. */
  inject(action: string, value: InjectValue): void {
    this.injected.set(action, value);
  }

  private serial = 0;

  /** Counts polls. A menu opened by a press remembers it so the same press does not also act inside the new menu. */
  get pollSerial(): number {
    return this.serial;
  }

  /**
   * P7-295: a phone or tablet (coarse primary pointer) starts with touch prompts, so the title and the first hints never name
   * keys it does not have. Only before the first poll; any key or pad press later takes the prompts as usual.
   */
  startOnTouch(): void {
    if (this.serial > 0 || this.lastKind === 'touch') return;
    this.lastKind = 'touch';
    this.promptVersion++;
  }

  /** Keyboard, gamepad or (P7-007) touch, whichever produced input last. */
  get lastDevice(): DeviceKind {
    return this.lastKind;
  }

  /**
   * What the prompts draw (P2-075): `keyboard`, the family of the pad used last (`xbox`, `playstation`, `generic`), or
   * (P7-007) `touch`, the on screen buttons.
   */
  get promptDevice(): PromptDevice {
    return this.lastKind === 'gamepad' ? this.padFam : this.lastKind;
  }

  /** Family of the pad used last, also while the keyboard is in use (the rebinding page shows that pad's glyphs). */
  get padFamily(): PadFamily {
    return this.padFam;
  }

  /** Id string of the pad used last, or null. */
  get padId(): string | null {
    return this.padIdSeen;
  }

  /** Changes whenever what a prompt should draw changes (device, pad family or bindings): live prompts redraw on a new value. */
  get promptKey(): string {
    return `${this.promptDevice}|${this.padFam}|${this.promptVersion}`;
  }

  /** Poll serial of the last prompt device change (the one frame switch check compares the HUD's draw serial with it). */
  get promptChangedAt(): number {
    return this.deviceChangedAt;
  }

  /**
   * Rebinding: calls `cb` with the next key, mouse button or pad button that goes down (never sticks, mouse movement or
   * injected input). While waiting, no action edge or press listener fires, so the key cannot also pause or confirm.
   * Returns a cancel function.
   */
  captureNext(cb: (source: string) => void): () => void {
    this.captureCb = cb;
    return () => {
      if (this.captureCb === cb) this.captureCb = null;
    };
  }

  private trackDevice(frame: SourceFrame): void {
    const down = new Set<string>();
    // P7-007: while a finger is on the glass (or just lifted), mouse buttons are the browser's compatibility events for
    // that tap, never a real mouse: they do not take the prompts away from touch.
    const touching = (frame.get(TOUCH_ACTIVE) ?? 0) > 0;
    const touchNow = new Set<string>();
    if ((frame.get(TOUCH_TAP) ?? 0) > 0) this.lastKind = 'touch';
    for (const [s, v] of frame) {
      if (isTouchSource(s)) {
        // A control newly touched (or a drag moving) switches to touch; a thumb resting on the stick does not keep
        // taking the prompts back from a pad pressed meanwhile.
        if (s === TOUCH_ACTIVE || s === TOUCH_TAP || Math.abs(v) <= 0.05) continue;
        touchNow.add(s);
        if (s.startsWith('touch:look:') || !this.heldTouch.has(s)) this.lastKind = 'touch';
        continue;
      }
      if (Math.abs(v) < 0.5 || !isCapturable(s)) continue;
      down.add(s);
      if (!this.heldRaw.has(s)) {
        if (isPadSource(s)) this.lastKind = 'gamepad';
        else if (s.startsWith('key:')) this.lastKind = 'keyboard';
        else if (isKeyboardSource(s) && !touching) this.lastKind = 'keyboard';
      }
    }
    // Sticks count as the gamepad too (menus are driven by the stick on some pads).
    for (const s of ['pad:ls:x', 'pad:ls:y', 'pad:rs:x', 'pad:rs:y']) if (Math.abs(frame.get(s) ?? 0) > 0.6) this.lastKind = 'gamepad';
    if (this.captureCb) {
      for (const s of down) {
        if (this.heldRaw.has(s)) continue;
        const cb = this.captureCb;
        this.captureCb = null;
        cb(s);
        break;
      }
    }
    this.heldRaw = down;
    this.heldTouch = touchNow;
  }

  private trackPadFamily(): void {
    for (const d of this.devices) {
      const id = d.activePadIdString?.();
      if (id === undefined || id === null) continue;
      if (id !== this.padIdSeen) {
        this.padIdSeen = id;
        let fam = this.famCache.get(id);
        if (!fam) this.famCache.set(id, (fam = padFamily(id)));
        this.padFam = fam;
      }
      return;
    }
  }

  poll(dtSec: number): void {
    this.serial++;
    const frame = this.frameMap;
    frame.clear();
    for (const d of this.devices) d.poll(frame, dtSec);
    const capturing = this.captureCb !== null;
    const before = this.promptDevice;
    const famBefore = this.padFam;
    this.trackPadFamily();
    this.trackDevice(frame);
    if (this.promptDevice !== before || this.padFam !== famBefore) {
      this.deviceChangedAt = this.serial;
      this.promptVersion++;
    }

    for (const a of BUTTON_ACTIONS) {
      let r = resolveButton(this.bindingsWithFixed(a) as ButtonBinding[], frame);
      if (isGameplayAction(a)) {
        if (this.muted) {
          const v = this.scripted.get(a);
          const n = typeof v === 'number' ? v : 0;
          r = { down: n > 0.5, value: n };
        } else if (this.heldAtUnmute.has(a)) {
          if (r.down) r = { down: false, value: 0 };
          else this.heldAtUnmute.delete(a);
        }
      }
      const was = this.downNow.get(a) ?? false;
      this.downNow.set(a, r.down);
      this.value.set(a, r.value);
      if (r.down && !was) {
        if (capturing) continue;
        this.pressedLatch.add(a);
        for (const fn of [...(this.listeners.get(a) ?? [])]) fn();
      } else if (!r.down && was) {
        this.releasedLatch.add(a);
      }
    }

    for (const a of AXIS_ACTIONS) {
      const mode = ACTION_DEFS[a].mode;
      let v = resolveAxis2(this.bindingsWithFixed(a) as AxisBinding[], frame, dtSec, mode === 'level');
      if (this.muted) {
        const sv = this.scripted.get(a);
        v = sv !== undefined && typeof sv !== 'number' ? { x: sv.x, y: sv.y } : { x: 0, y: 0 };
      }
      const cur = this.axes.get(a) ?? { x: 0, y: 0 };
      if (mode === 'level') this.axes.set(a, v);
      else this.axes.set(a, { x: cur.x + v.x, y: cur.y + v.y });
    }
  }

  /** Clears edges and accumulated deltas. Call after the last fixed step of a tick. */
  endStep(): void {
    this.pressedLatch.clear();
    this.releasedLatch.clear();
    for (const a of AXIS_ACTIONS) {
      if (ACTION_DEFS[a].mode === 'accumulate') this.axes.set(a, { x: 0, y: 0 });
    }
  }

  /** P2-032: mutes the player's gameplay input (devices and debug injection) while a cutscene runs; see `muted`. */
  setGameplayMuted(on: boolean): void {
    if (on === this.muted) return;
    this.muted = on;
    if (!on) {
      this.scripted.clear();
      // Whatever a device still holds stays up until released.
      this.heldAtUnmute.clear();
      for (const a of BUTTON_ACTIONS) if (isGameplayAction(a)) this.heldAtUnmute.add(a);
    }
  }

  get gameplayMuted(): boolean {
    return this.muted;
  }

  /** P2-032: a scripted value for a gameplay action while muted (a cutscene walks the rat); null clears it. */
  script(a: ActionId, value: number | Vec2 | null): void {
    if (value === null) this.scripted.delete(a);
    else this.scripted.set(a, value);
  }

  down(a: ButtonActionId): boolean {
    return this.downNow.get(a) ?? false;
  }
  /** Analog strength 0..1 (triggers); 0 or 1 for keys. */
  strength(a: ButtonActionId): number {
    return this.value.get(a) ?? 0;
  }
  pressed(a: ButtonActionId): boolean {
    return this.pressedLatch.has(a);
  }
  released(a: ButtonActionId): boolean {
    return this.releasedLatch.has(a);
  }
  axis(a: AxisActionId): Vec2 {
    return this.axes.get(a) ?? { x: 0, y: 0 };
  }

  /** Fires inside poll() on the frame the action goes down. Returns unsubscribe. */
  onPress(a: ButtonActionId, fn: PressListener): () => void {
    let set = this.listeners.get(a);
    if (!set) this.listeners.set(a, (set = new Set()));
    set.add(fn);
    return () => set.delete(fn);
  }

  snapshot(): ActionSnapshot {
    const active: string[] = [];
    for (const a of BUTTON_ACTIONS) if (this.down(a)) active.push(a);
    for (const a of AXIS_ACTIONS) {
      const v = this.axis(a);
      if (Math.abs(v.x) > 1e-4 || Math.abs(v.y) > 1e-4) active.push(a);
    }
    return { active, move: this.axis('move'), look: this.axis('look') };
  }

  has(a: ActionId): boolean {
    return a in ACTION_DEFS;
  }

  dispose(): void {
    for (const d of this.devices) d.dispose();
    this.devices = [];
    this.listeners.clear();
  }
}

/** Gameplay actions are muted during a cutscene; `pause` and the `ui_*` actions never are. */
export function isGameplayAction(a: ActionId): boolean {
  return a !== 'pause' && !a.startsWith('ui_');
}
