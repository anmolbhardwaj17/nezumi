import type { Vec3Tuple } from '../../core/events';

/** Horizontal distance with a vertical limit: a rat on a shelf is not "at" the floor anchor beneath it. */
export function withinAnchor(feet: Vec3Tuple, anchor: Vec3Tuple, radius: number, height = 0.3): boolean {
  return Math.hypot(feet[0] - anchor[0], feet[2] - anchor[2]) <= radius && Math.abs(feet[1] - anchor[1]) <= height;
}

export interface LinkSpot {
  to: string;
  via: string;
  pos: Vec3Tuple;
}

/**
 * Walk-onto region links (a pipe, a door gap). Fires once when the rat steps within `enter` meters of a link anchor,
 * then stays quiet until the rat has moved `leave` meters away from every link anchor. That is what stops the arrival
 * anchor in the next region (the link back) from sending the rat straight back.
 */
export class LinkTrigger {
  private armed = true;
  private primed = false;

  constructor(
    private links: readonly LinkSpot[],
    private readonly enter = 0.2,
    private readonly leave = 0.6,
  ) {}

  setLinks(links: readonly LinkSpot[]): void {
    this.links = links;
    this.primed = false;
  }

  /** `allowed` lets a mission hold a link shut (the drain stays a drain until the last scrap is in): a closed link neither fires nor disarms. */
  update(feet: Vec3Tuple, allowed?: (l: LinkSpot) => boolean): LinkSpot | null {
    let nearest: LinkSpot | null = null;
    let nd = Infinity;
    for (const l of this.links) {
      const d = Math.hypot(feet[0] - l.pos[0], feet[2] - l.pos[2]);
      if (d < nd) {
        nd = d;
        nearest = l;
      }
    }
    if (!this.primed) {
      // First look after a (re)load: standing on a link means we just arrived there.
      this.primed = true;
      this.armed = nd > this.enter;
      return null;
    }
    if (!nearest) return null;
    if (this.armed && nd <= this.enter && Math.abs(feet[1] - nearest.pos[1]) <= 0.3 && (!allowed || allowed(nearest))) {
      this.armed = false;
      return nearest;
    }
    if (!this.armed && nd >= this.leave) this.armed = true;
    return null;
  }
}

/** A hidden cheese wedge. */
export interface CheeseSpot {
  id: string;
  region: string;
  /** Anchor name, or a position in meters. */
  at: string | Vec3Tuple;
}

export const CHEESE_PICKUP_RADIUS = 0.14;

/** Ids of the not yet collected cheese within reach of the rat. */
export function cheeseInReach(spots: ReadonlyArray<{ id: string; pos: Vec3Tuple }>, collected: ReadonlySet<string>, feet: Vec3Tuple): string[] {
  return spots.filter((s) => !collected.has(s.id) && withinAnchor(feet, s.pos, CHEESE_PICKUP_RADIUS, 0.2)).map((s) => s.id);
}
