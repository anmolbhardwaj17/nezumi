import { ACTION_DEFS, isActionId, type ActionId } from './actions';
import { injectedSources } from './bindings';
import { SourceLatch, type InputDevice } from './device';
import type { SourceFrame } from './bindings';

export type InjectValue = number | boolean | null | undefined | readonly [number, number] | { x: number; y: number };

/**
 * Virtual device behind `__nezumi.debug.input(action, value)` and the autopilot. It publishes
 * `act:*` sources like any physical device; the InputManager resolves them through the same
 * bindings path (an injected binding is appended to every action). Values stay until changed.
 */
export class InjectedDevice implements InputDevice {
  readonly id = 'injected';
  private latch = new SourceLatch();

  set(action: string, value: InjectValue): void {
    if (!isActionId(action)) throw new Error(`unknown action: ${action}`);
    this.setAction(action, value);
  }

  private setAction(action: ActionId, value: InjectValue): void {
    const s = injectedSources(action);
    if (ACTION_DEFS[action].kind === 'button') {
      if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`bad value for ${action}`);
      if (typeof value === 'object' && value !== null) throw new Error(`${action} is a button: pass a boolean or number`);
      this.latch.set(s.button, value === true ? 1 : typeof value === 'number' ? value : 0);
      return;
    }
    let x = 0;
    let y = 0;
    if (Array.isArray(value)) [x, y] = [Number(value[0]), Number(value[1])];
    else if (typeof value === 'object' && value !== null) [x, y] = [Number((value as { x: number }).x), Number((value as { y: number }).y)];
    else if (value !== null && value !== undefined && value !== false && value !== 0) {
      throw new Error(`${action} is an axis: pass [x, y] or {x, y}, or 0/null to release`);
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`bad value for ${action}`);
    this.latch.set(s.x, x);
    this.latch.set(s.y, y);
  }

  releaseAll(): void {
    this.latch.clearHeld();
  }

  poll(frame: SourceFrame): void {
    this.latch.flush(frame);
  }

  dispose(): void {
    this.latch.clearHeld();
  }
}
