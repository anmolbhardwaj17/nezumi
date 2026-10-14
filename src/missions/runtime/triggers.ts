import type { Vec3Tuple } from '../../core/events';

/** Horizontal distance with a vertical limit: a rat on a shelf is not "at" the floor anchor beneath it. */
export function withinAnchor(feet: Vec3Tuple, anchor: Vec3Tuple, radius: number, height = 0.3): boolean {
  return Math.hypot(feet[0] - anchor[0], feet[2] - anchor[2]) <= radius && Math.abs(feet[1] - anchor[1]) <= height;
}

export interface LinkSpot {
  to: string;
  via: string;
  pos: Vec3Tuple;
  /** P2-172: walk-onto radius (m) of this link (`BuiltRegion.linkRadius`, a doorway or an alley mouth as wide as it is); default `LINK_ENTER`. */
  radius?: number;
}

/**
 * P2-172: default walk-onto radius (m) of a link anchor. 0.3 (was 0.2): a pipe mouth or a drain grate is about that wide, and a
 * human stops where the opening is, not on its centre point (the P2-171 exit rule). Wide openings set their own radius.
 */
export const LINK_ENTER = 0.3;
/** Past the enter radius a link re-arms only this much farther out (m). */
const LINK_REARM = 0.3;

/**
 * Walk-onto region links (a pipe, a door gap). Fires once when the rat steps within a link's radius (`LinkSpot.radius`, else
 * `enter`), then stays quiet until the rat has moved `leave` meters (or that link's radius plus 0.3) away from the link it
 * arrived on or took. That is what stops the arrival
 * anchor in the next region (the link back) from sending the rat straight back.
 */
export class LinkTrigger {
  private armed = true;
  private primed = false;
  /** The link the trigger is disarmed on (arrived on it, or it just fired): it re-arms once the rat is clear of that one. */
  private holding: LinkSpot | null = null;

  constructor(
    private links: readonly LinkSpot[],
    private readonly enter = LINK_ENTER,
    private readonly leave = 0.6,
  ) {}

  private enterOf(l: LinkSpot): number {
    return l.radius ?? this.enter;
  }

  setLinks(links: readonly LinkSpot[]): void {
    this.links = links;
    this.primed = false;
  }

  /** `allowed` lets a mission hold a link shut (the drain stays a drain until the last scrap is in): a closed link neither fires nor disarms. */
  update(feet: Vec3Tuple, allowed?: (l: LinkSpot) => boolean): LinkSpot | null {
    // Nearest by the distance past each link's own edge (a wide alley mouth next to a small drain).
    let nearest: LinkSpot | null = null;
    let edge = Infinity;
    for (const l of this.links) {
      const d = Math.hypot(feet[0] - l.pos[0], feet[2] - l.pos[2]);
      if (d - this.enterOf(l) < edge) {
        edge = d - this.enterOf(l);
        nearest = l;
      }
    }
    if (!this.primed) {
      // First look after a (re)load: standing on a link means we just arrived there.
      this.primed = true;
      this.armed = edge > 0;
      this.holding = this.armed ? null : nearest;
      return null;
    }
    if (!nearest) return null;
    if (!this.armed) {
      // Re-armed once clear of the link it is held on: `leave` m, or that link's radius plus 0.3 for a wide one.
      const h = this.holding;
      const clear = !h || Math.hypot(feet[0] - h.pos[0], feet[2] - h.pos[2]) >= Math.max(this.leave, this.enterOf(h) + LINK_REARM);
      if (clear) {
        this.armed = true;
        this.holding = null;
      }
    }
    if (this.armed && edge <= 0 && Math.abs(feet[1] - nearest.pos[1]) <= 0.3 && (!allowed || allowed(nearest))) {
      this.armed = false;
      this.holding = nearest;
      return nearest;
    }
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

/**
 * P2-172: a wedge is taken within 0.25 m of the feet (was 0.14): the drawn snout is 0.156 m past the feet, so a human who runs
 * the nose over a wedge, or stops beside it, gets it (no prompt shows for cheese).
 */
export const CHEESE_PICKUP_RADIUS = 0.25;

/** Ids of the not yet collected cheese within reach of the rat. */
export function cheeseInReach(spots: ReadonlyArray<{ id: string; pos: Vec3Tuple }>, collected: ReadonlySet<string>, feet: Vec3Tuple): string[] {
  return spots.filter((s) => !collected.has(s.id) && withinAnchor(feet, s.pos, CHEESE_PICKUP_RADIUS, 0.2)).map((s) => s.id);
}
