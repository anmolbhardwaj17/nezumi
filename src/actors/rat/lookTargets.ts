/**
 * What the rat looks at (P2-055, GAME.md "Rat anatomy": head and neck turn toward sounds and points of interest within
 * 2.5 m while the body keeps its course). Pure: the player feeds it noises it hears, the guards and the interactables
 * near it, and asks for one world point (or none) each frame; `HeadLook` (clips/lookAt.ts) turns the head.
 *
 * Priority: a fresh sound (heard in the last `soundHold` s), then the nearest guard, then the current objective (the HUD
 * marker's point, P2-057) within `objectiveRange`, then the nearest interactable within `interactRange`. Targets straight behind the rat (more than `behind` rad off its heading) are skipped: the head turns 75
 * degrees at most, and a rat does not crane at what it cannot see.
 */

export interface LookPoint {
  x: number;
  y: number;
  z: number;
}

export const LOOK_PICK = {
  /** Farthest target (m, at scale 1). */
  range: 2.5,
  /** A sound holds the look this long (s). */
  soundHold: 1.6,
  /** Interactables only pull the look when this close (m): a rat walking past a lever glances at it, not at every one in the room. */
  interactRange: 1.0,
  /** The objective pulls the look from this close (m): the rat glances at where it is going. */
  objectiveRange: 2.5,
  /** Height a guard is looked at, over his feet (m): his shins, where a rat on the floor watches. */
  guardHeight: 0.35,
  /** Targets more than this far off the heading (rad) are ignored. */
  behind: 2.3,
} as const;

export type LookKind = 'sound' | 'guard' | 'objective' | 'interactable';

export interface LookPick {
  kind: LookKind;
  pos: LookPoint;
}

export class LookChooser {
  private sound: { pos: LookPoint; t: number } | null = null;
  /** Last pick, for debug. */
  last: LookPick | null = null;

  /** A noise was heard at `pos` (world) at time `t` (s). */
  hear(pos: LookPoint, t: number): void {
    this.sound = { pos: { ...pos }, t };
  }

  clear(): void {
    this.sound = null;
    this.last = null;
  }

  /**
   * The point to look at now: `rat` is the head's world position and the body's yaw; `guards` their feet; `items` the
   * interactables' positions; `scale` the rat's size (ranges grow with it); `objective` the current objective's point.
   */
  pick(t: number, rat: { pos: LookPoint; yaw: number }, guards: readonly LookPoint[], items: readonly LookPoint[], scale = 1, objective: LookPoint | null = null): LookPick | null {
    const range = LOOK_PICK.range * scale;
    const ok = (p: LookPoint, max: number): number => {
      const dx = p.x - rat.pos.x;
      const dz = p.z - rat.pos.z;
      const d = Math.hypot(dx, p.y - rat.pos.y, dz);
      if (d > max || d < 1e-3) return Infinity;
      let off = Math.atan2(dx, dz) - rat.yaw;
      off -= Math.PI * 2 * Math.round(off / (Math.PI * 2));
      return Math.abs(off) > LOOK_PICK.behind ? Infinity : d;
    };
    let pick: LookPick | null = null;
    if (this.sound && t - this.sound.t <= LOOK_PICK.soundHold && Number.isFinite(ok(this.sound.pos, range))) pick = { kind: 'sound', pos: this.sound.pos };
    if (!pick) {
      let best = Infinity;
      for (const g of guards) {
        const p = { x: g.x, y: g.y + LOOK_PICK.guardHeight, z: g.z };
        const d = ok(p, range);
        if (d < best) {
          best = d;
          pick = { kind: 'guard', pos: p };
        }
      }
    }
    if (!pick && objective && Number.isFinite(ok(objective, LOOK_PICK.objectiveRange * scale))) pick = { kind: 'objective', pos: { ...objective } };
    if (!pick) {
      let best = Infinity;
      for (const it of items) {
        const d = ok(it, LOOK_PICK.interactRange * scale);
        if (d < best) {
          best = d;
          pick = { kind: 'interactable', pos: { ...it } };
        }
      }
    }
    this.last = pick;
    return pick;
  }
}
