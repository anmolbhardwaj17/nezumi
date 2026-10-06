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
  type BindingMap,
  type SourceFrame,
} from './bindings';
import type { InputDevice } from './device';
import { InjectedDevice, type InjectValue } from './injected';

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
  }

  /** The single entry point for injected input (debug API, autopilot). Goes through poll like any device. */
  inject(action: string, value: InjectValue): void {
    this.injected.set(action, value);
  }

  poll(dtSec: number): void {
    const frame: SourceFrame = new Map();
    for (const d of this.devices) d.poll(frame, dtSec);

    for (const a of BUTTON_ACTIONS) {
      const r = resolveButton([...this.bindings[a], injectedBinding(a)], frame);
      const was = this.downNow.get(a) ?? false;
      this.downNow.set(a, r.down);
      this.value.set(a, r.value);
      if (r.down && !was) {
        this.pressedLatch.add(a);
        for (const fn of [...(this.listeners.get(a) ?? [])]) fn();
      } else if (!r.down && was) {
        this.releasedLatch.add(a);
      }
    }

    for (const a of AXIS_ACTIONS) {
      const mode = ACTION_DEFS[a].mode;
      const v = resolveAxis2([...this.bindings[a], injectedBinding(a)], frame, dtSec, mode === 'level');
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
