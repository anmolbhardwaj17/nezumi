import * as THREE from 'three';
import type { Climbable } from '../../../systems/climb';
import type { GroundFn } from '../feet';
import { profileFields } from './field';
import type { LevelPath } from './path';
import { SURFACE, type SurfaceDrive, type SurfaceFollow, type SurfaceSpec } from './surfaceFollow';

/**
 * Surface follow for the player's climbs (P2-081): a climbable (a towel, a ladder, a cable up a counter) is a floor in
 * front of a wall that rises `height` m to a top behind it. `ClimbSurfaceDriver` picks the climbable the rat is at
 * (walking up to it, climbing it, going over its top, walking off on top), builds its profile once, and each frame turns
 * the physical feet into where the lead should be on the spine path, so the visual spine curves through the floor to
 * wall corner and arches over the top edge while the capsule stays an upright capsule.
 *
 * The plane is vertical through the feet along the rat's heading (smoothed, so the snap of the heading onto the wall at
 * a climb start never shows): a vertical wall and level floors cut at an angle are the same profile, x along the heading
 * from the wall plane (0, the wall; negative in front of it) and y up from the climbable's base.
 */

export interface ClimbFeetState {
  mode: string;
  feet: readonly [number, number, number];
  /** Heading (yaw, rad; forward is (sin, cos)). */
  facing: number;
  /** The climbable being climbed (climb mode) or gone over (mantle), else null. */
  climbing: Climbable | null;
  /**
   * P2-109: the profile's wall is taken this much (m) nearer than the climbable's plane, so the body keeps to the feet
   * while they are still out from the face (a rat reaching for a ledge in the air, or the paws' catch easing it in).
   */
  shift?: number;
}

/** Feet path offset from the wall while climbing (m, the player's CLIMB.offset). */
const OFFSET = 0.033;
/** How far in front of the wall (m) and how square on (cos) the rat starts curving its front up it. */
const APPROACH = { reach: 0.55, cos: 0.7, low: -0.04, high: 0.08 } as const;
/**
 * On top the follow ends this far (m) past the wall plane, or when the rat turns away. P2-109: the lead eases onto the
 * body's own place over `settle` s on the top; `release` s later, with the feet at least `flatX` m past the edge (the
 * hips and hind feet on the top) and the lead caught up, the follow lets go (fades out) even when the rat stands still.
 */
const TOP = { out: 0.26, cos: 0.6, hold: 0.8, settle: 0.3, release: 0.15, flatX: 0.065 } as const;
/** Heading of the plane turns at most this much per second (rad/s, 3.5 degrees per 60 Hz frame). */
const YAW_RATE = 3.67;

interface Built {
  spec: SurfaceSpec;
  /** Lead arc length = c0 + the feet's distance along the feet path. */
  c0: number;
  height: number;
  /** Arc length of the edge point (crest progress). */
  sEdge: number;
}

export class ClimbSurfaceDriver {
  private cur: Climbable | null = null;
  private yaw: number | null = null;
  /**
   * P2-109: seconds on the top in ground mode (after a mantle or walking on). The lead eases onto the body's own place
   * over `TOP.settle` s even when the rat stops right at the edge, so a pull up never leaves the back bent over it.
   */
  private topT = 0;
  private readonly cache = new Map<string, Built>();
  private readonly drive: SurfaceDrive;
  /** Crest progress this frame (0..1 over the edge) or null; read after `update`. */
  crest: number | null = null;

  constructor(
    private readonly follow: SurfaceFollow,
    private readonly scale: number,
  ) {
    this.drive = { spec: null as unknown as SurfaceSpec, frame: { origin: new THREE.Vector3(), forward: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0) }, s: 0, weight: 1 };
  }

  reset(): void {
    this.cur = null;
    this.yaw = null;
    this.topT = 0;
    this.crest = null;
  }

  /** The climbable the follow is on (probes). */
  get climbable(): Climbable | null {
    return this.cur;
  }

  /** Builds (and caches) the follow profile of a climbable now, so the first walk up to it does not (P2-076). */
  warm(c: Climbable, ground: GroundFn | null): void {
    for (const _ of this.warmSteps(c, ground));
  }

  /** P7-098: `warm` a slice per `next()`, so a caller can spread it over frames (a tall pole is about 40 ms in one go). */
  *warmSteps(c: Climbable, ground: GroundFn | null): Generator<void, void> {
    const b = this.build(c, ground);
    yield;
    yield* this.follow.warmSteps(b.spec);
  }

  private build(c: Climbable, ground: GroundFn | null): Built {
    const key = `${c.id}|${c.base.join(',')}|${c.height}|${c.standoff ?? 0}|${this.scale}`;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const sc = this.scale;
    const hs = SURFACE.spineHeight * sc;
    // Is there a floor in front of the base (a towel hanging off a shelf may have none)?
    const fx = c.base[0] + c.normal[0] * 0.12;
    const fz = c.base[2] + c.normal[1] * 0.12;
    const g = ground ? ground(fx, fz, c.base[1] + 0.06) : null;
    const floor = g && Math.abs(g.y - c.base[1]) < 0.05 ? g.y - c.base[1] : undefined;
    const f = profileFields({ ...(floor !== undefined ? { floor } : {}), blocks: [{ x0: 0, x1: 0.6, y0: -1, y1: c.height }], edges: [{ x: 0, y: c.height }] }, sc);
    const spec: SurfaceSpec = { key: `climb_${key}`, ...f, start: { x: -hs, y: Math.min(0.1, c.height * 0.5) }, dir: { x: 0, y: 1 }, back: 0.75, ahead: c.height + 0.7 };
    const path = this.follow.path(spec);
    // On the floor (or, without one, low on the wall) the lead is the snout station ahead of the feet.
    const lead = SURFACE.leadZ * sc;
    let c0: number;
    if (floor !== undefined) {
      const xr = -0.35;
      c0 = path.nearest(xr, floor + hs) - xr + lead - OFFSET;
    } else c0 = path.nearest(-hs, Math.min(c.height, 0.09));
    const built = { spec, c0, height: c.height, sEdge: path.nearest(0, c.height + hs) };
    this.cache.set(key, built);
    return built;
  }

  /**
   * Plane distance along the heading to the wall plane (m) and the cos of the heading against the wall. On a thin
   * climbable (P2-117) the profile's wall is its climb line, `standoff` out from the base plane (the middle of a cable).
   */
  private along(c: Climbable, feet: readonly number[], yaw: number): { d: number; u: number; h: number; cos: number } {
    const rx = (feet[0] as number) - c.base[0];
    const rz = (feet[2] as number) - c.base[2];
    const d = rx * c.normal[0] + rz * c.normal[1] - (c.standoff ?? 0);
    const u = rx * c.normal[1] - rz * c.normal[0];
    const cos = -(Math.sin(yaw) * c.normal[0] + Math.cos(yaw) * c.normal[1]);
    return { d, u, h: (feet[1] as number) - c.base[1], cos };
  }

  /** Is the rat walking up to `c` (in front of it, at its foot, heading into it)? */
  private approaching(c: Climbable, feet: readonly number[], yaw: number): boolean {
    const a = this.along(c, feet, yaw);
    return a.d > -0.01 && a.d < APPROACH.reach && Math.abs(a.u) < c.halfWidth + 0.02 && a.h > APPROACH.low && a.h < APPROACH.high && a.cos > APPROACH.cos;
  }

  /** Still on `c`'s top near its edge, heading on over it? */
  private onTop(c: Climbable, feet: readonly number[], yaw: number): boolean {
    const a = this.along(c, feet, yaw);
    return a.h > c.height - 0.03 && a.h < c.height + 0.08 && -a.d < TOP.out && Math.abs(a.u) < c.halfWidth + 0.05 && a.cos > TOP.cos;
  }

  /**
   * Per animation frame: the drive for the rat's surface follow (or null to let it fade out). `climbables` are the
   * region's; `ground` finds the floor in front of a climbable once.
   */
  update(dt: number, st: ClimbFeetState, climbables: readonly Climbable[], ground: GroundFn | null): SurfaceDrive | null {
    const h = Math.max(0, dt);
    // The plane's heading follows the rat's, no faster than 3.5 degrees a frame.
    const want = st.climbing && (st.mode === 'climb' || st.mode === 'mantle') ? Math.atan2(-st.climbing.normal[0], -st.climbing.normal[1]) : st.facing;
    if (this.yaw === null) this.yaw = want;
    else {
      const dy = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
      this.yaw += Math.sign(dy) * Math.min(Math.abs(dy), YAW_RATE * Math.max(h, 1 / 240));
    }
    const yaw = this.yaw;
    let c: Climbable | null = null;
    if (st.climbing && (st.mode === 'climb' || st.mode === 'mantle')) c = st.climbing;
    else if (st.mode === 'ground') {
      // On top the follow holds until the body behind the lead has come over the edge and caught up with the feet (over
      // the edge it moves no faster than its root may turn, so a quick walk off leaves it behind for a moment).
      const settling = this.cur !== null && this.follow.active && (this.follow.bent > 0.02 || Math.abs(this.follow.sTarget - this.follow.s) > 0.015 * this.scale) && this.along(this.cur, st.feet, yaw).h > this.cur.height - 0.03 && -this.along(this.cur, st.feet, yaw).d < TOP.hold;
      if (this.cur && (this.approaching(this.cur, st.feet, yaw) || this.onTop(this.cur, st.feet, yaw) || settling)) c = this.cur;
      else c = climbables.find((k) => this.approaching(k, st.feet, yaw)) ?? null;
    }
    this.cur = c;
    this.crest = null;
    if (!c) return null;
    const b = this.build(c, ground);
    const a = this.along(c, st.feet, yaw);
    a.d -= Math.max(0, st.shift ?? 0);
    const cos = Math.max(0.5, a.cos);
    // Feet in the plane: x along the heading (the wall at 0), y over the base.
    const x = -a.d / cos;
    const y = a.h;
    // Distance along the feet path (in front on the floor, up the wall at the climb offset, then over the top).
    let sigma: number;
    if (st.mode === 'climb') sigma = Math.max(0, y);
    else if (y > b.height - 0.02) sigma = b.height + Math.max(0, x + OFFSET);
    else sigma = Math.min(0, x + OFFSET);
    let s = b.c0 + sigma;
    // On the top the lead goes back over the body's own place (the snout ahead of the feet), so when the follow ends the
    // rat is where its feet are. P2-109: also by time on the top (`TOP.settle`), so a rat that stops at the edge settles
    // flat on it (a ledge without a floor in front maps the climb's lead about 7 cm further back than its own place).
    const top = st.mode === 'ground' && y > b.height - 0.02;
    this.topT = top ? this.topT + h : 0;
    if (top) {
      const path: LevelPath = this.follow.path(b.spec);
      const hs = SURFACE.spineHeight * this.scale;
      const own = path.nearest(x + SURFACE.leadZ * this.scale, b.height + hs, s, 0.3);
      const kt = Math.min(1, this.topT / TOP.settle);
      const k = Math.max(Math.min(1, Math.max(0, (x - 0.07) / 0.12)), kt * kt * (3 - 2 * kt));
      s += (own - s) * k;
      if (this.topT >= TOP.settle + TOP.release && x >= TOP.flatX && Math.abs(this.follow.sTarget - this.follow.s) < 0.004 * this.scale) {
        this.cur = null;
        this.topT = 0;
        return null;
      }
    }
    // Over the edge the pull up's limbs come in (the crest clip), by how far the lead has gone past the edge.
    const sv = this.follow.active ? this.follow.s : s;
    const u = (sv - b.sEdge + 0.03 * this.scale) / (0.23 * this.scale);
    this.crest = u > 0 && u < 1 ? u : null;
    const d = this.drive;
    d.spec = b.spec;
    d.frame.forward.set(Math.sin(yaw), 0, Math.cos(yaw));
    d.frame.up.set(0, 1, 0);
    // The plane's origin: on the wall plane, at the base's height, on the heading's line through the feet.
    d.frame.origin.set((st.feet[0] as number) - d.frame.forward.x * x, c.base[1], (st.feet[2] as number) - d.frame.forward.z * x);
    d.s = s;
    d.weight = 1;
    return d;
  }
}
