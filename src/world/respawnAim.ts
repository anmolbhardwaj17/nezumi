/**
 * Respawn aim (P2-133): a checkpoint names an anchor to face (`CheckpointDef.face`). The rat turns to it and the camera looks
 * the same way from behind. When a wall or a prop right behind the rat leaves the arm no room, the rig would lift the camera
 * to a top down view of the floor and the goal leaves the top of the screen; instead the camera tries a shorter opening arm
 * and a yaw a little to the side, still looking toward the goal. Pure: the caller settles the real rig for each candidate.
 */

/** The yaw (rad, 0 faces +z, pi/2 faces +x) from `from` to `to` on the floor plane ([x, z]); null when they are under 2 cm apart. */
export function yawToward(from: readonly [number, number], to: readonly [number, number]): number | null {
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  return Math.hypot(dx, dz) < 0.02 ? null : Math.atan2(dx, dz);
}

/** One camera candidate: a yaw offset from the facing (rad) and an arm (m, the walk arm or a shorter opening arm). */
export interface AimCandidate {
  off: number;
  arm: number;
}

/** What the rig did with a candidate once settled: the extra pitch it lifted by and the arm length it kept. */
export interface AimResult {
  lift: number;
  length: number;
}

export interface RespawnAim {
  camYaw: number;
  arm: number;
  lift: number;
  length: number;
}

/** Lift (rad) still counted as level: the rig's first lift step is 0.15. */
export const LEVEL_LIFT = 0.05;

/**
 * Candidates in order of preference: straight behind at the walk arm, then small side offsets, then a 0.5 m arm, then wider
 * offsets, and a 0.4 m arm last (a close camera makes the rat big and hides what is ahead). Arms under `minArm` are never
 * tried (VERIFY rubric 13).
 */
export function aimCandidates(walk: number, minArm: number): AimCandidate[] {
  const ok = (a: number): boolean => a <= walk + 1e-9 && a >= minArm - 1e-9;
  const near = [0, 0.3, -0.3];
  const wide = [0.6, -0.6];
  const plan: Array<[number, number[]]> = [
    [walk, near],
    [0.5, near],
    [walk, wide],
    [0.5, wide],
    [0.4, [...near, ...wide]],
  ];
  const out: AimCandidate[] = [];
  for (const [arm, offs] of plan) if (ok(arm)) for (const off of offs) if (!out.some((c) => c.arm === arm && c.off === off)) out.push({ off, arm });
  return out;
}

/**
 * Picks the first candidate the rig keeps level (lift at most `LEVEL_LIFT`) with an arm of at least `minArm` (2 cm grace). With none, the candidate with the least lift (longest arm on a tie). `settle(camYaw, arm)` places the
 * rig there and returns what it did.
 */
export function pickRespawnAim(yaw: number, settle: (camYaw: number, arm: number) => AimResult, o: { walk: number; minArm: number }): RespawnAim {
  let best: RespawnAim | null = null;
  for (const c of aimCandidates(o.walk, o.minArm)) {
    const camYaw = yaw + c.off;
    const r = settle(camYaw, c.arm);
    const got: RespawnAim = { camYaw, arm: c.arm, lift: r.lift, length: r.length };
    if (r.lift <= LEVEL_LIFT && r.length >= o.minArm - 0.02) return got;
    if (!best || r.lift < best.lift - 1e-6 || (Math.abs(r.lift - best.lift) <= 1e-6 && r.length > best.length)) best = got;
  }
  return best ?? { camYaw: yaw, arm: o.walk, lift: 0, length: o.walk };
}
