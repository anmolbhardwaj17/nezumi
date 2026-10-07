/**
 * Impact detection for loose props (pure). A prop hitting something loses speed in a step or two. Reading only the length
 * of the velocity misses the commonest knock: a can shoved off a ledge lands with a big sideways speed on top of the fall,
 * the floor only kills the vertical part, and the total speed drops by less than the threshold (P2-038: the can fell
 * from a book and made no noise in about one run in four). So the vertical and the horizontal parts are tracked on their
 * own, and the reference is the fastest of the last few steps, because the contact solver can spread a landing over two
 * steps. A push never counts (it only speeds the prop up) and a slide that friction slows down loses far less than a hit.
 */
export const IMPACT = {
  /** Speed lost (m/s) in the window that counts as a knock. */
  delta: 0.7,
  /** Steps of history the loss is measured against. */
  window: 3,
} as const;

export interface Vel {
  x: number;
  y: number;
  z: number;
}

export class ImpactTracker {
  private readonly down: number[] = [];
  private readonly flat: number[] = [];

  /** Forget the history (a prop dropped back into the world). */
  reset(): void {
    this.down.length = 0;
    this.flat.length = 0;
  }

  /** Feeds this step's velocity. Returns the speed lost since the fastest recent step (0 when nothing hit), vertical or horizontal, whichever is larger. */
  push(v: Vel): number {
    const down = Math.max(0, -v.y);
    const flat = Math.hypot(v.x, v.z);
    const lost = Math.max(Math.max(0, ...this.down) - down, Math.max(0, ...this.flat) - flat, 0);
    this.down.push(down);
    this.flat.push(flat);
    if (this.down.length > IMPACT.window) {
      this.down.shift();
      this.flat.shift();
    }
    return lost;
  }
}
