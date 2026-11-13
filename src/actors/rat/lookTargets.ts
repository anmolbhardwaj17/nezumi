import { GLANCE_LOOK } from './lookGlance';

/**
 * What the rat looks at (P2-055, GAME.md "Rat anatomy": head and neck turn toward sounds and points of interest within
 * 2.5 m while the body keeps its course). Pure: the player feeds it noises it hears, the guards and the interactables
 * near it, and asks for one world point (or none) each frame; `HeadLook` (clips/lookAt.ts) turns the head.
 *
 * Priority: a fresh sound (heard in the last `soundHold` s), then the nearest guard, then the current objective (the HUD
 * marker's point, P2-057) within `objectiveRange`, then the nearest interactable within `interactRange`. Targets straight behind the rat (more than `behind` rad off its heading) are skipped: the head turns 75
 * degrees at most, and a rat does not crane at what it cannot see.
 * P7-226: the objective and interactables (the glance targets) only within `GLANCE_LOOK.cone` of the heading and
 * `GLANCE_LOOK.pitch` of level, and only when the owner allows glances (not running or jumping); they and the guards
 * only in line of sight (`sees`). A sound is heard through walls and keeps the wide `behind` limit.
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

export interface LookPickOptions {
  /** P7-226: a clear line of sight from the eyes to `p` (a cheap physics ray); without it everything counts as seen. */
  sees?: (p: LookPoint) => boolean;
  /** P7-226: glance targets (the objective, interactables) allowed now; false while running or jumping. Default true. */
  glance?: boolean;
  /** P7-226 negative control (`region('lookGlance', {old: true})`): the rules before P7-226 (130 deg, no sight check). */
  old?: boolean;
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
  pick(t: number, rat: { pos: LookPoint; yaw: number }, guards: readonly LookPoint[], items: readonly LookPoint[], scale = 1, objective: LookPoint | null = null, o: LookPickOptions = {}): LookPick | null {
    const range = LOOK_PICK.range * scale;
    const old = o.old === true;
    const sees = old ? null : (o.sees ?? null);
    const glance = old || o.glance !== false;
    // Distance to `p` when it may be looked at (Infinity when not): within `max`, within `cone` rad of the heading and,
    // for a glance target, within the pitch limit.
    const ok = (p: LookPoint, max: number, cone: number, level: boolean): number => {
      const dx = p.x - rat.pos.x;
      const dy = p.y - rat.pos.y;
      const dz = p.z - rat.pos.z;
      const flat = Math.hypot(dx, dz);
      const d = Math.hypot(flat, dy);
      if (d > max || d < 1e-3) return Infinity;
      let off = Math.atan2(dx, dz) - rat.yaw;
      off -= Math.PI * 2 * Math.round(off / (Math.PI * 2));
      if (Math.abs(off) > cone) return Infinity;
      if (level && Math.abs(Math.atan2(dy, flat)) > GLANCE_LOOK.pitch) return Infinity;
      return d;
    };
    const glanceCone = old ? LOOK_PICK.behind : GLANCE_LOOK.cone;
    let pick: LookPick | null = null;
    if (this.sound && t - this.sound.t <= LOOK_PICK.soundHold && Number.isFinite(ok(this.sound.pos, range, LOOK_PICK.behind, false))) pick = { kind: 'sound', pos: this.sound.pos };
    if (!pick) {
      // Nearest first; the sight ray only for the nearest candidates until one is seen.
      const near = guards
        .map((g) => ({ p: { x: g.x, y: g.y + LOOK_PICK.guardHeight, z: g.z }, d: 0 }))
        .map((c) => ({ ...c, d: ok(c.p, range, LOOK_PICK.behind, false) }))
        .filter((c) => Number.isFinite(c.d))
        .sort((a, b) => a.d - b.d);
      for (const c of near) {
        if (sees && !sees(c.p)) continue;
        pick = { kind: 'guard', pos: c.p };
        break;
      }
    }
    if (!pick && glance && objective && Number.isFinite(ok(objective, LOOK_PICK.objectiveRange * scale, glanceCone, !old)) && (!sees || sees(objective))) pick = { kind: 'objective', pos: { ...objective } };
    if (!pick && glance) {
      const near = items
        .map((p) => ({ p, d: ok(p, LOOK_PICK.interactRange * scale, glanceCone, !old) }))
        .filter((c) => Number.isFinite(c.d))
        .sort((a, b) => a.d - b.d);
      for (const c of near) {
        if (sees && !sees(c.p)) continue;
        pick = { kind: 'interactable', pos: { ...c.p } };
        break;
      }
    }
    this.last = pick;
    return pick;
  }
}
