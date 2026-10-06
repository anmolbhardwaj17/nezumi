/** Typed event bus. Add new event names to GameEvents; payload types are checked at emit and on. */
export interface GameEvents {
  'scene:change': { scene: string; from: string };
  'pause:change': { paused: boolean };
  'timescale:change': { timeScale: number };
  /** Mission runtime events (objective_complete, detected, checkpoint, fail, complete). Used by the debug API. */
  'mission:event': { type: string; data?: unknown };
}

type Handler<T> = (payload: T) => void;
type AnyHandler = (type: string, payload: unknown) => void;

export class EventBus<E extends object = GameEvents> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();
  private anyHandlers = new Set<AnyHandler>();

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as Handler<never>);
    return () => this.off(type, fn);
  }

  once<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    const off = this.on(type, (p) => {
      off();
      fn(p);
    });
    return off;
  }

  off<K extends keyof E>(type: K, fn: Handler<E[K]>): void {
    this.handlers.get(type)?.delete(fn as Handler<never>);
  }

  /** Listen to every event (debug log, replay). */
  onAny(fn: AnyHandler): () => void {
    this.anyHandlers.add(fn);
    return () => this.anyHandlers.delete(fn);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    // Copy so handlers may unsubscribe while we iterate.
    for (const h of [...(this.handlers.get(type) ?? [])]) (h as Handler<E[K]>)(payload);
    for (const h of [...this.anyHandlers]) h(String(type), payload);
  }

  clear(): void {
    this.handlers.clear();
    this.anyHandlers.clear();
  }
}
