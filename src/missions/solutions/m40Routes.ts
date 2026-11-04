import { goto } from '../../debug/autopilot/steps';
import type { Step } from '../../debug/autopilot/types';
import type { BotArena } from '../../debug/autopilot/gonzoBot';
import { ARENA, ARENA_ANCHORS, ARENA_FLOW, arenaPoint, JUNK_PILES, LOW_FLOOR, RAMPS, RING_WALK } from '../../world/regions/storm_drains/arenaLayout';

/**
 * M40's routes in Gonzo's arena (storm_drains part 3, `arenaLayout.ts`: route A "the walkway", B "the platforms", C "the
 * overhead pipe" from the arena start to the valves). Points are [x, z] round the arena's centre (`arenaPoint`, degrees).
 */
type P = [number, number];
const DEG = Math.PI / 180;
const pt = (r: number, deg: number): P => arenaPoint(r, deg * DEG);
const r3 = (n: number): number => Math.round(n * 1000) / 1000;

/** The arena as the boss bot reads it (the room a player sees: the walkway, the lane, the ramps, the junk, both valves). */
export function botArena(): BotArena {
  const v = (id: string): [number, number, number] => {
    const a = ARENA_ANCHORS[id];
    if (!a) throw new Error(`no arena anchor ${id}`);
    return [a.pos[0], a.pos[1], a.pos[2]];
  };
  return {
    center: [ARENA.cx, ARENA.cz],
    walk: { r0: RING_WALK.r0, r1: RING_WALK.r1, top: RING_WALK.top, a0: RING_WALK.a0, a1: RING_WALK.a1 },
    lane: { min: [ARENA_FLOW.min[0], ARENA_FLOW.min[1]], max: [ARENA_FLOW.max[0], ARENA_FLOW.max[1]] },
    ramps: RAMPS.map((rp) => {
      const [fx, fz] = arenaPoint(rp.rIn - 0.35, rp.a);
      const [tx, tz] = arenaPoint(RING_WALK.r0 + 0.3, rp.a);
      return { id: rp.id, a: rp.a, foot: [r3(fx), LOW_FLOOR, r3(fz)], top: [r3(tx), RING_WALK.top, r3(tz)] };
    }),
    valveA: v('valve_a'),
    valveB: v('valve_b'),
    junk: JUNK_PILES.map((jp) => {
      const [x, z] = arenaPoint(jp.r, jp.a);
      return { at: [r3(x), LOW_FLOOR, r3(z)], r: 0.6 };
    }),
  };
}

/**
 * Route A's first leg, the walk in: from the arena start (the walkway at the entry, east) north along the walkway's inner
 * side past the overhead pipe's east stand (it stands on the walkway's outer half at about 104 degrees), to the north east
 * ramp's top, down the ramp's middle line and over the low ring to `arena_face` (where Haru faces Gonzo).
 */
export const walkIn = (): Step[] => [
  goto(pt(5.85, 97), { tol: 0.12, timeout: 15 }),
  goto(pt(5.85, 114), { tol: 0.12, timeout: 15 }),
  goto(pt(6.05, 128), { tol: 0.1, timeout: 15 }),
  goto(pt(6.0, 135), { tol: 0.08, timeout: 10 }),
  goto(pt(3.0, 135), { tol: 0.12, timeout: 20 }),
  goto([ARENA_ANCHORS['arena_face']?.pos[0] ?? ARENA.cx + 1.6, ARENA_ANCHORS['arena_face']?.pos[2] ?? ARENA.cz + 0.7], { tol: 0.15, timeout: 20 }),
];

/** The south gap's wedge: from the low ring's middle round the south junk pile's east side into the gap behind it. */
export const gapCheese = (): Step[] => [goto(pt(3.0, 10), { tol: 0.12, timeout: 15 }), goto(pt(4.3, 356), { tol: 0.1, timeout: 15 })];

/** The walkway's west end wedge, from valve A's wheel: south west along the wall past the lamp's stick. */
export const westCheese = (): Step[] => [goto(pt(6.45, 309), { tol: 0.08, timeout: 10 })];

/** The north wedge: route A round the walkway from the arena start, past the east stand and the north east ramp's top. */
export const northCheese = (): Step[] => [
  goto(pt(5.85, 97), { tol: 0.12, timeout: 15 }),
  goto(pt(5.85, 114), { tol: 0.12, timeout: 15 }),
  goto(pt(6.2, 135), { tol: 0.12, timeout: 15 }),
  goto(pt(6.3, 160), { tol: 0.12, timeout: 15 }),
  goto(pt(6.4, 185), { tol: 0.12, timeout: 15 }),
];
