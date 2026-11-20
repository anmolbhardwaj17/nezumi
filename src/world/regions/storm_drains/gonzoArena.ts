import type { Vec3Tuple } from '../../../core/events';
import type { ArenaFloor, ArenaPose, ArenaSnapshot, BossArena } from '../../../actors/boss/bossArena';
import { ARENA, arenaPoint, arenaPolar, ARENA_WATER, LOW_FLOOR, onWalkSpan, PLATFORM, PLATFORMS, platformAt, RAMPS, RING_WALK } from './arenaLayout';
import { inCurrentPath, type ArenaHazards } from './arenaHazards';

/**
 * P5-028: Gonzo's arena as his brain sees it (`BossArena`): where a point stands (the low ring, a ramp, the walkway, a
 * platform), his walks between them (down and up the ramps, round the walkway; the walkway's south gap is only the
 * platforms' and he never jumps), the phase starts (the checkpoints) and the grunts' doors (the ramp tops), the water and the
 * valves from the hazards (`arenaHazards.ts`). Pure: no three, no physics.
 */
const DEG = Math.PI / 180;
/** He walks the walkway along this radius (its middle), the ramps' feet this far inside their foot, their tops this far out. */
const WALK_R = (RING_WALK.r0 + RING_WALK.r1) / 2 - 0.05;
const FOOT_IN = 0.35;
const TOP_OUT = 0.25;
/** Walkway waypoints every this many radians, and how far inside the span's ends he stays. */
const ARC_STEP = 12 * DEG;
const SPAN_IN = 4 * DEG;

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);
const at = (r: number, a: number, y: number): Vec3Tuple => {
  const [x, z] = arenaPoint(r, a);
  return [x, y, z];
};
const clampSpan = (a: number): number => Math.max(RING_WALK.a0 + SPAN_IN, Math.min(RING_WALK.a1 - SPAN_IN, a));

/** The ramp whose footprint holds (x, z), with how far up it the point is (0 the foot, 1 the top), or null. */
export function rampAt(x: number, z: number): { id: string; a: number; u: number } | null {
  const { a, r } = arenaPolar(x, z);
  for (const rp of RAMPS) {
    const lateral = Math.abs(r * Math.sin(a - rp.a));
    const along = r * Math.cos(a - rp.a);
    if (lateral <= rp.w / 2 + 0.03 && along >= rp.rIn - 0.03 && along <= RING_WALK.r0 + 0.03) return { id: rp.id, a: rp.a, u: (along - rp.rIn) / (RING_WALK.r0 - rp.rIn) };
  }
  return null;
}

/** Where a point stands in the arena. */
export function arenaFloor(p: Vec3Tuple): ArenaFloor {
  const { a, r } = arenaPolar(p[0], p[2]);
  if (r > ARENA.r + 0.05) return 'out';
  for (const pl of PLATFORMS) {
    const [x, z] = platformAt(pl);
    if (Math.hypot(p[0] - x, p[2] - z) <= PLATFORM.radius + 0.05 && p[1] > LOW_FLOOR + 0.12) return 'plat';
  }
  const ramp = rampAt(p[0], p[2]);
  if (ramp && p[1] > LOW_FLOOR + 0.03 && p[1] < RING_WALK.top - 0.05) return 'ramp';
  if (r >= RING_WALK.r0 - 0.03 && onWalkSpan(a) && p[1] > RING_WALK.top - 0.15) return 'walk';
  if (p[1] < LOW_FLOOR + 0.3) return 'low';
  return ramp ? 'ramp' : 'out';
}

/** The class a walk treats a point as: a ramp by its height, a platform as the walkway (he never jumps onto one). */
const side = (p: Vec3Tuple): 'low' | 'walk' => {
  const f = arenaFloor(p);
  if (f === 'walk' || f === 'plat' || f === 'out') return 'walk';
  if (f === 'ramp') return p[1] > (LOW_FLOOR + RING_WALK.top) / 2 ? 'walk' : 'low';
  return 'low';
};

/** Walkway waypoints from angle `a` to angle `b` (both kept on the span; the span never wraps through the south gap). */
function arc(a: number, b: number): Vec3Tuple[] {
  const from = clampSpan(a);
  const to = clampSpan(b);
  const n = Math.max(1, Math.ceil(Math.abs(to - from) / ARC_STEP));
  const out: Vec3Tuple[] = [];
  for (let i = 1; i <= n; i++) out.push(at(WALK_R, from + ((to - from) * i) / n, RING_WALK.top));
  return out;
}

const foot = (rp: (typeof RAMPS)[number]): Vec3Tuple => at(rp.rIn - FOOT_IN, rp.a, LOW_FLOOR);
const top = (rp: (typeof RAMPS)[number]): Vec3Tuple => at(RING_WALK.r0 + TOP_OUT, rp.a, RING_WALK.top);

/** P5-101: on the low ring on a ramp's line, from a little before its foot point up to where the ramp starts. */
function inFront(p: Vec3Tuple, rp: (typeof RAMPS)[number]): boolean {
  if (p[1] > LOW_FLOOR + 0.1) return false;
  const { a, r } = arenaPolar(p[0], p[2]);
  const lateral = Math.abs(r * Math.sin(a - rp.a));
  const along = r * Math.cos(a - rp.a);
  return lateral <= rp.w / 2 - 0.1 && along >= rp.rIn - FOOT_IN - 0.1 && along <= rp.rIn + 0.05;
}

/**
 * A straight walk on the low ring that would cross a ramp's raised part goes round its foot (its sides are steps he cannot
 * walk up).
 */
function lowLeg(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple[] {
  const n = Math.max(2, Math.ceil(flat(from, to) / 0.1));
  for (let i = 1; i < n; i++) {
    const k = i / n;
    const x = from[0] + (to[0] - from[0]) * k;
    const z = from[2] + (to[2] - from[2]) * k;
    const r = rampAt(x, z);
    if (r && r.u > 0.12) {
      const rp = RAMPS.find((q) => q.id === r.id);
      if (!rp) break;
      return [foot(rp), [...to]];
    }
  }
  return [[...to]];
}

/** His walk from `from` to `to`: the waypoints, `to` last. */
export function arenaRoute(from: Vec3Tuple, to: Vec3Tuple): Vec3Tuple[] {
  const a = side(from);
  const b = side(to);
  const goal: Vec3Tuple = arenaFloor(to) === 'plat' || arenaFloor(to) === 'out' ? nearestWalkPoint(to) : [...to];
  if (a === 'low' && b === 'low') return lowLeg(from, goal);
  const pa = arenaPolar(from[0], from[2]).a;
  const pb = arenaPolar(goal[0], goal[2]).a;
  if (a === 'walk' && b === 'walk') {
    const pts = arc(pa, pb);
    pts.push(goal);
    return pts;
  }
  // Between the floors: by the ramp that makes the shortest walk.
  let best: Vec3Tuple[] | null = null;
  let bestLen = Infinity;
  for (const rp of RAMPS) {
    // Already at the ramp's top (within a step of the arc): straight down it, no walk out to the walkway's middle first.
    const nearTop = a === 'walk' && flat(from, top(rp)) < 0.8;
    // On this ramp already: on along it (never back to its foot or top first).
    // P5-101: also on its line between its foot point and where it starts (a wade there is too slow to get past the start
    // between two re-plans, and a route back to the foot first turned him round for ever at r 2.9).
    const onIt = (rampAt(from[0], from[2])?.id === rp.id && from[1] > LOW_FLOOR + 0.02) || inFront(from, rp);
    const up: Vec3Tuple[] = onIt ? [top(rp)] : [...lowLeg(from, foot(rp)), top(rp)];
    const down: Vec3Tuple[] = onIt ? [foot(rp)] : [...(nearTop ? [] : arc(pa, rp.a)), top(rp), foot(rp)];
    const pts: Vec3Tuple[] = a === 'low' ? [...up, ...arc(rp.a, pb), goal] : [...down, ...lowLeg(foot(rp), goal)];
    let len = 0;
    let prev = from;
    for (const p of pts) {
      len += flat(prev, p);
      prev = p;
    }
    if (len < bestLen) {
      bestLen = len;
      best = pts;
    }
  }
  return best ?? [goal];
}

/** The walkway point nearest to `p` (its middle radius, inside the span). */
export function nearestWalkPoint(p: Vec3Tuple): Vec3Tuple {
  return at(WALK_R, clampSpan(arenaPolar(p[0], p[2]).a), RING_WALK.top);
}

/** The low ring point nearest to `p`, `room` m inside the walkway's face. */
export function nearestLowPoint(p: Vec3Tuple, room: number): Vec3Tuple {
  const { a, r } = arenaPolar(p[0], p[2]);
  // On (or over) a ramp: its foot, on the floor in front of it.
  const ramp = rampAt(p[0], p[2]);
  const rp = ramp ? RAMPS.find((q) => q.id === ramp.id) : null;
  if (rp) return foot(rp);
  return at(Math.min(r, RING_WALK.r0 - room), a, LOW_FLOOR);
}

/** The phase starts (the checkpoints): phases 1 and 2 on the low ring, east of the grate (Haru) and west of it (Gonzo); phase 3 on the walkway. */
export const GONZO_STARTS: Record<1 | 2 | 3, { gonzo: ArenaPose; haru: ArenaPose }> = {
  1: { gonzo: { pos: [ARENA.cx - 2.0, LOW_FLOOR, ARENA.cz - 0.9], yaw: Math.PI / 2 }, haru: { pos: [ARENA.cx + 1.6, LOW_FLOOR, ARENA.cz + 0.7], yaw: -Math.PI / 2 } },
  2: { gonzo: { pos: [ARENA.cx - 2.0, LOW_FLOOR, ARENA.cz - 0.9], yaw: Math.PI / 2 }, haru: { pos: [ARENA.cx + 1.6, LOW_FLOOR, ARENA.cz + 0.7], yaw: -Math.PI / 2 } },
  3: { gonzo: { pos: at(WALK_R, 165 * DEG, RING_WALK.top), yaw: (165 - 90) * DEG }, haru: { pos: at(WALK_R, 100 * DEG, RING_WALK.top), yaw: (100 + 90) * DEG } },
};

export interface GonzoArenaIo {
  hazards: ArenaHazards;
  /** Puts the hazards back as a snapshot has them (valves, the water held, phase 3 restarted). */
  restore(s: ArenaSnapshot): void;
}

/** The storm drains arena for Gonzo's brain. */
export function makeGonzoArena(io: GonzoArenaIo): BossArena {
  const h = io.hazards;
  return {
    phaseStart: (n) => {
      const s = GONZO_STARTS[n];
      return { gonzo: { pos: [...s.gonzo.pos], yaw: s.gonzo.yaw }, haru: { pos: [...s.haru.pos], yaw: s.haru.yaw } };
    },
    // The three ramp tops on the walkway, each facing down its ramp.
    gruntDoors: () => RAMPS.map((rp) => ({ pos: at(RING_WALK.r0 + 0.3, rp.a, RING_WALK.top), yaw: rp.a + Math.PI })),
    level: () => h.level,
    waterGoal: () => (h.phase3T !== null && !h.drained ? Math.max(h.goal, 0.3) : h.goal),
    valveOpen: (id) => h.valves[id] === 'open',
    current: () => h.current,
    where: arenaFloor,
    // P7-147: the low ring's drawn water sheet (never under 2 cm: the dry sheet, arena.ts `showLevel`) hid his floor marks.
    markY: (p) => (arenaFloor(p) === 'low' ? Math.max(p[1], LOW_FLOOR + Math.max(h.level, ARENA_WATER.dry)) : p[1]),
    route: arenaRoute,
    nearestWalk: nearestWalkPoint,
    nearestLow: nearestLowPoint,
    inLane: (p) => p[1] < LOW_FLOOR + 0.15 && inCurrentPath(p[0], p[2]),
    snapshot: () => h.snapshot(),
    restore: (s) => io.restore(s),
  };
}
