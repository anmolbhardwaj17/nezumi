import type { Vec3Tuple } from '../../core/events';

/**
 * P5-028: the boss arena as Gonzo's brain sees it (`gonzoBrain.ts`). The region that hosts his fight implements it
 * (`BuiltRegion.bossArena`, the storm drains arena in `world/regions/storm_drains/gonzoArena.ts`); tests use a flat ring.
 * Pure data and queries, no three.
 */

/** Where a point stands: the low ring (the fight floor), a ramp, the raised walkway, a platform, or outside the arena. */
export type ArenaFloor = 'low' | 'ramp' | 'walk' | 'plat' | 'out';

export interface ArenaPose {
  pos: Vec3Tuple;
  yaw: number;
}

/** The arena's hazards at a phase's start (the retry puts them back). */
export interface ArenaSnapshot {
  valves: Record<string, boolean>;
  level: number;
  phase3: boolean;
}

export interface BossArena {
  /** Gonzo's and Haru's places at a phase's start (the phase checkpoint the retry goes back to). */
  phaseStart(n: 1 | 2 | 3): { gonzo: ArenaPose; haru: ArenaPose };
  /** Where the summoned grunts come in (phase 2), one per grunt. */
  gruntDoors(): readonly ArenaPose[];
  /** The water over the low ring's floor now (m). */
  level(): number;
  /** The level the water is going to (a rise or a drain under way), else the level now (m). */
  waterGoal(): number;
  valveOpen(id: string): boolean;
  /** The flood current runs (valve B). */
  current(): boolean;
  /** The floor class at a point. */
  where(p: Vec3Tuple): ArenaFloor;
  /**
   * P7-147: the height a floor mark (the slam ring, the charge line, the junk's shadow) lies at over the point `p`: on the drawn
   * water where a sheet covers the floor there, else `p`'s own height. Optional: a dry arena leaves marks on the floor.
   */
  markY?(p: Vec3Tuple): number;
  /** Gonzo's walk from `from` to `to`: the points to walk through, `to` last (straight lines between them stay on floor). */
  route(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple[];
  /** The point on the walkway nearest to `p` (Gonzo stalks Haru from it in phase 3). */
  nearestWalk(p: Vec3Tuple): Vec3Tuple;
  /** The point on the low ring nearest to `p`, `room` m inside its wall (he stalks Haru on the walkway from under him). */
  nearestLow(p: Vec3Tuple, room: number): Vec3Tuple;
  /** Inside the flood current's path (the slam lane). */
  inLane(p: Vec3Tuple): boolean;
  snapshot(): ArenaSnapshot;
  /** Puts the hazards back as they were at a phase's start (valves, the water held at its level, phase 3's sunk platforms). */
  restore(s: ArenaSnapshot): void;
}

/**
 * A flat test arena (vitest, combat_lab): a disc of radius `r` round (cx, cz) at floor `y`, walled; no walkway, no water. The
 * brain's phase 3 then fights on the floor.
 */
export function flatArena(o: { cx: number; cz: number; r: number; y?: number }): BossArena & { levelNow: number; valves: Record<string, boolean>; currentOn: boolean; lane: ((p: Vec3Tuple) => boolean) | null } {
  const y = o.y ?? 0;
  const pt = (a: number, r: number): Vec3Tuple => [o.cx + Math.sin(a) * r, y, o.cz + Math.cos(a) * r];
  const arena = {
    levelNow: 0,
    valves: { valve_a: false, valve_b: false } as Record<string, boolean>,
    currentOn: false,
    lane: null as ((p: Vec3Tuple) => boolean) | null,
    phaseStart: (n: 1 | 2 | 3) => ({ gonzo: { pos: pt(Math.PI, o.r * 0.4 + n * 0.01), yaw: 0 }, haru: { pos: pt(0, o.r * 0.4), yaw: Math.PI } }),
    gruntDoors: () => [0.5, 2.6, 4.2].map((a) => ({ pos: pt(a, o.r - 0.4), yaw: a + Math.PI })),
    level: () => arena.levelNow,
    waterGoal: () => arena.levelNow,
    valveOpen: (id: string) => arena.valves[id] === true,
    current: () => arena.currentOn,
    where: (p: Vec3Tuple): ArenaFloor => (Math.hypot(p[0] - o.cx, p[2] - o.cz) <= o.r ? 'low' : 'out'),
    route: (_from: Vec3Tuple, to: Vec3Tuple) => [[...to] as Vec3Tuple],
    nearestWalk: (p: Vec3Tuple): Vec3Tuple => [...p],
    nearestLow: (p: Vec3Tuple, room: number): Vec3Tuple => {
      const d = Math.hypot(p[0] - o.cx, p[2] - o.cz);
      const lim = o.r - room;
      if (d <= lim) return [p[0], y, p[2]];
      return [o.cx + ((p[0] - o.cx) / d) * lim, y, o.cz + ((p[2] - o.cz) / d) * lim];
    },
    inLane: (p: Vec3Tuple) => arena.lane?.(p) ?? false,
    snapshot: (): ArenaSnapshot => ({ valves: { ...arena.valves }, level: arena.levelNow, phase3: false }),
    restore: (s: ArenaSnapshot) => {
      arena.valves = { ...s.valves };
      arena.levelNow = s.level;
    },
  };
  return arena;
}
