import type { GameEvents, Vec3Tuple } from '../../../core/events';
import type { SfxId } from '../../../assets/ids.generated';
import type { RiseSpec } from '../../../systems/waterLevel';
import type { FlowZone } from '../../../systems/water';
import type { BossBody } from '../../region';
import { ARENA, ARENA_FLOW, ARENA_WATER, arenaCurrentZone, arenaPoint, LOW_FLOOR, PLATFORMS, RING_WALK, VALVE, VALVES } from './arenaLayout';

/**
 * storm_drains part 3, P5-027: the arena's hazards, the world side of the Gonzo fight (GAME.md "Chapter 4 systems": Boss: Gonzo,
 * Currents, Floating platforms; decisions 2026-11-03). Pure: no three, no physics. The region (`index.ts`) wires its `io` to
 * the bus, the runtime's rising water and water zones, the drawn wheels and platforms.
 *   - The valves: interact held 3 s at a wheel (`Interactable.hold`) turns it (`valve:turn`, noise 1.0 m, a creak a second);
 *     letting go cancels (`valve:cancel`). Done: `valve:open`.
 *   - Valve A (the outflow sluice) floods the low ring to 0.06 over 6 s: a wade for both rats (under Haru's 0.08 swim rule).
 *     Gonzo and the grunts move at x0.6 in it (`actorMul`).
 *   - Valve B (the inflow) opens the flood current: 0.9 m/s west to east through the middle toward the outflow slot (it brings
 *     the water up to the wade first if the ring is dry). It pushes a swimmer (the water zones' rule; Haru wading is not pushed).
 *   - Phase 3 (`arena:phase` 3) floods the middle to 0.3 (swim depth) over 8 s and sinks the five platforms in order, east to
 *     west (`arena:sink`), each down to 0.1 under the full flood.
 *   - The current slam: a staggered Gonzo (his `stagger` act) standing in the current's path on the low ring is caught
 *     (`gonzo:swept`) and carried with the water into the wall at the outflow (`gonzo:slam`, knocked out). A Gonzo who is not
 *     staggered shrugs it: it only slows him (x0.5 in its path).
 */
export const ARENA_HAZ = {
  valve: {
    /** Seconds of interact held to open a valve. */
    hold: 3.0,
    /** The noise of a turn (m): at the press and every `creakEvery` s while it turns, and at the open. */
    noise: 1.0,
    creakEvery: 1.0,
    /** Turns of the wheel over the whole hold. */
    turns: 1.5,
  },
  /** Valve A's flood (and valve B's when the ring is dry): to the wade level over `over` s from dry. */
  low: { to: ARENA_WATER.low, over: 6 },
  /** Phase 3's flood: the middle to swim depth over `over` s from dry (scaled by what is left to rise). */
  full: { to: ARENA_WATER.full, over: 8 },
  /** The wade: Gonzo and the grunts at `mul` with their feet in the water of the low ring once it is `min` m deep. */
  wade: { mul: 0.6, min: 0.03 },
  /** An unstaggered Gonzo in the current's path: it only slows him. */
  current: { bossMul: 0.5 },
  /** Phase 3's platforms: the first starts down `delay` s after the flood starts, the next `gap` s later, each over `over` s. */
  sink: { delay: 2.0, gap: 1.5, over: 2.5 },
  /**
   * P5-028: phase 3's flood goes back down. Once it is up (the full level) with valve B open, the inflow's current carries it
   * out of the outflow slot: `delay` s later the water falls to the wade over `over` s (from the full level), and Gonzo comes
   * down into it (he never swims). Decisions 2026-11-03 (P5-028).
   */
  drain: { delay: 2.0, over: 6 },
  /**
   * The slam: a staggered body is swept at the water's surge (it outruns the 0.9 m/s flow: a body off its feet in a rushing
   * channel), up to `speed` m/s at `accel`; caught only with the water `minLevel` deep and the feet on the low ring (`onFloor`
   * m over it). A carry stops after `maxCarry` m or `maxTime` s without a wall (a safety: the lane ends at the walkway's face).
   */
  slam: { speed: 2.5, accel: 6, minLevel: 0.03, onFloor: 0.08, maxCarry: 12, maxTime: 8 },
} as const;

/** True when (x, z) lies in the flood current's path (its box through the middle). */
export const inCurrentPath = (x: number, z: number): boolean => x >= ARENA_FLOW.min[0] && x <= ARENA_FLOW.max[0] && z >= ARENA_FLOW.min[1] && z <= ARENA_FLOW.max[1];

/** True when feet here stand in the low ring's water at this level (m over the floor): inside the arena, under the surface. */
export function inLowWater(feet: Vec3Tuple, level: number): boolean {
  if (level < ARENA_HAZ.wade.min) return false;
  if (Math.hypot(feet[0] - ARENA.cx, feet[2] - ARENA.cz) > ARENA.r) return false;
  return feet[1] >= LOW_FLOOR - 0.1 && feet[1] <= LOW_FLOOR + level + 0.015;
}

/**
 * The speed factor of an AI rat's moves with its feet here: x0.6 wading in the flooded low ring (Gonzo and the grunts), x0.5 for
 * Gonzo in the current's path while it runs; 1 dry or out of the water.
 */
export function actorMul(feet: Vec3Tuple, s: { level: number; current: boolean }, who: 'boss' | 'rival'): number {
  if (!inLowWater(feet, s.level)) return 1;
  if (who === 'boss' && s.current && inCurrentPath(feet[0], feet[2])) return ARENA_HAZ.current.bossMul;
  return ARENA_HAZ.wade.mul;
}

/**
 * A rise from `from` to `to` (m over the floor) at the pace of a flood that takes `over` s from dry: the part left to rise takes
 * its share of the time (at least 0.5 s). Null when the water is there already.
 */
export function floodRise(from: number, to: number, over: number): RiseSpec | null {
  if (from >= to - 1e-4) return null;
  return { from, to, over: Math.max(0.5, (over * (to - from)) / Math.max(1e-6, to)) };
}

/** Phase 3's sink of platform `i` (0 first, east to west) `t` s into the flood: how far down (m), eased in and out. */
export function sinkDepth(i: number, t: number): number {
  const p = PLATFORMS[i];
  if (!p) return 0;
  const S = ARENA_HAZ.sink;
  const k = Math.max(0, Math.min(1, (t - S.delay - i * S.gap) / S.over));
  return p.sink * k * k * (3 - 2 * k);
}

/** When platform `i` starts down (s into phase 3's flood). */
export const sinkStart = (i: number): number => ARENA_HAZ.sink.delay + i * ARENA_HAZ.sink.gap;

/** True when the slam catches this Gonzo now: alive, staggered, the current on over enough water, on the low ring in its path. */
export function slamCatches(b: { feet: Vec3Tuple; act: string; alive: boolean }, s: { level: number; current: boolean }): boolean {
  if (!b.alive || b.act !== 'stagger' || !s.current || s.level < ARENA_HAZ.slam.minLevel) return false;
  if (b.feet[1] > LOW_FLOOR + ARENA_HAZ.slam.onFloor) return false;
  return inCurrentPath(b.feet[0], b.feet[2]);
}

/** Where the current's path meets the walkway's face downstream of `z` (the wall the slam ends on): x at the face. */
export const slamWallX = (z: number): number => ARENA.cx + Math.sqrt(Math.max(0, RING_WALK.r0 * RING_WALK.r0 - (z - ARENA.cz) ** 2));

/** The valve camera (P5-027): how close to a valve's ring point the guide holds, the threats it frames, its frame. */
export const VALVE_CAM = {
  /** Feet within this of a valve's painted ring point (m, flat) and on the walkway (`dy`). */
  reach: 0.35,
  dy: 0.15,
  /** AI rats within this (m, flat) count as threats to frame (well past the 3 m a rat is near: the camera eases in first). */
  range: 4.5,
  /** P5-029: the boss (the `far` threats) is framed from further off: the boss camera's 6 m. */
  farRange: 6,
  /** The look's lean off the walkway's line (rad, + in toward the room) and the arms it tries (m). */
  leans: [-0.45, -0.375, -0.3, -0.225, -0.15, -0.075, 0, 0.075, 0.15, 0.225, 0.3] as readonly number[],
  arms: [1.05, 1.2, 1.35, 1.5, 1.65, 1.8, 1.95, 2.1, 2.25] as readonly number[],
  /** Half the frame's width as the cost counts it (rad): with a rat outside it the frame only chases the smallest worst. */
  inFrame: 0.75,
  /** The lens keeps this far (m, flat) inside the arena's wall. */
  wallRoom: 0.16,
  /** The orbit pitch (rad), and the steeper one while a framed rat is down on the low ring (`lowBy` m or more under Haru). */
  pitch: 0.32,
  pitchLow: 0.58,
  lowBy: 0.3,
  /**
   * The side looking toward the larger angle puts the room on the frame's left and the wall on its right (the HUD's fight
   * strip sits bottom right): the other side costs this much more (rad) and is the default only where nothing is near.
   */
  rightRoomCost: 0.1,
  /** A side change needs a frame this much better (rad of the worst bearing): no flapping as a rat walks by. */
  stick: 0.12,
  /** The lean and arm held now stay while their cost is within this of the best (rad). */
  hold: 0.04,
  /** Small costs (rad) that pick the plain frame among frames that hold everyone: per m of arm over the first, per rad of lean. */
  armCost: 0.15,
  leanCost: 0.04,
  /** After a valve opens the guide holds this long (s), then the camera is the player's again. */
  after: 3.0,
} as const;

/** The flat angle (rad) between the look (lx, lz) from the lens at (cx, cz) and the point (px, pz). */
const bearing = (cx: number, cz: number, lx: number, lz: number, px: number, pz: number): number => {
  const dx = px - cx;
  const dz = pz - cz;
  return Math.abs(Math.atan2(dx * lz - dz * lx, dx * lx + dz * lz));
};

/**
 * The valve camera's frame at a valve (`BuiltRegion.cameraGuide`): the look runs along the walkway past the rat (the rat faces
 * the wall, so a camera behind him sees only bricks), turned so the wheel beside him and every AI rat within `range` sit as
 * near the middle of the frame as a lens inside the wall allows: the side, the lean and the arm with the smallest worst
 * bearing (flat) win, the room kept on the frame's left where it can be; `prevSide` keeps the side unless the other is
 * clearly better. A rat down on the low ring tips the view down (`pitchLow`). Null off every valve's ring.
 */
export function valveGuide(
  feet: Vec3Tuple,
  threats: readonly Vec3Tuple[],
  live: (id: string) => boolean = () => true,
  prev: { side: 1 | -1; lean: number; arm: number } | null = null,
  far: readonly Vec3Tuple[] = [],
): { id: string; yaw: number; arm: number; pitch: number; side: 1 | -1; lean: number; worst: number } | null {
  const C = VALVE_CAM;
  for (const v of VALVES) {
    if (!live(v.id)) continue;
    const [rx, rz] = arenaPoint(VALVE.promptR, v.a);
    if (Math.hypot(feet[0] - rx, feet[2] - rz) > C.reach || Math.abs(feet[1] - RING_WALK.top) > C.dy) continue;
    // Out to the wall (u) and along the walkway toward a larger angle (t).
    const u: [number, number] = [Math.sin(v.a), Math.cos(v.a)];
    const t: [number, number] = [Math.cos(v.a), -Math.sin(v.a)];
    const [wx, wz] = arenaPoint(ARENA.r - VALVE.wallOut, v.a);
    const pts: Array<[number, number]> = [[wx, wz]];
    let low = false;
    for (const p of [...threats, ...far]) {
      if (Math.hypot(p[0] - feet[0], p[2] - feet[2]) > (far.includes(p) ? C.farRange : C.range)) continue;
      pts.push([p[0], p[2]]);
      if (p[1] < feet[1] - C.lowBy) low = true;
    }
    let best: { side: 1 | -1; lean: number; arm: number; worst: number; cost: number } | null = null;
    const bestOf: Record<string, number> = { '1': Infinity, '-1': Infinity };
    const cands: Array<{ side: 1 | -1; lean: number; arm: number; worst: number; cost: number }> = [];
    for (const side of [1, -1] as const) {
      for (const lean of C.leans) {
        // The look leaned in by `lean` (the lens out toward the wall); a lens past `wallRoom` inside the wall is left out.
        const lx = t[0] * side * Math.cos(lean) - u[0] * Math.sin(lean);
        const lz = t[1] * side * Math.cos(lean) - u[1] * Math.sin(lean);
        for (const arm of C.arms) {
          const cx = feet[0] - lx * arm;
          const cz = feet[2] - lz * arm;
          if (Math.hypot(cx - ARENA.cx, cz - ARENA.cz) > ARENA.r - C.wallRoom) continue;
          let worst = 0;
          for (const [px, pz] of pts) worst = Math.max(worst, bearing(cx, cz, lx, lz, px, pz));
          const plain = worst < C.inFrame ? (arm - (C.arms[0] ?? arm)) * C.armCost + Math.abs(lean) * C.leanCost : 0;
          const cost = worst + plain + (side < 0 ? C.rightRoomCost : 0);
          cands.push({ side, lean, arm, worst, cost });
          bestOf[String(side)] = Math.min(bestOf[String(side)] ?? Infinity, cost);
        }
      }
    }
    // The side: the best frame's, unless the side held now is within `stick` of it.
    let side: 1 | -1 = (bestOf['1'] ?? Infinity) <= (bestOf['-1'] ?? Infinity) ? 1 : -1;
    if (prev && prev.side !== side && (bestOf[String(prev.side)] ?? Infinity) <= (bestOf[String(side)] ?? Infinity) + C.stick) side = prev.side;
    for (const c of cands) if (c.side === side && (!best || c.cost < best.cost)) best = c;
    if (!best) return null;
    // The frame held now stays while it holds everyone and is nearly as good (`hold`): the arm does not hunt between grid
    // steps. With a rat out of it the camera chases the best frame at once.
    const kept = prev && prev.side === side ? cands.find((c) => c.side === side && c.lean === prev.lean && c.arm === prev.arm) : undefined;
    if (kept && kept.worst < C.inFrame && kept.cost <= best.cost + C.hold) best = kept;
    const lx = t[0] * side * Math.cos(best.lean) - u[0] * Math.sin(best.lean);
    const lz = t[1] * side * Math.cos(best.lean) - u[1] * Math.sin(best.lean);
    return { id: v.id, yaw: Math.atan2(lx, lz), arm: best.arm, pitch: low ? C.pitchLow : C.pitch, side, lean: best.lean, worst: Math.round(best.worst * 1000) / 1000 };
  }
  return null;
}

/** What the hazards do to the world (the region wires it to the bus, the runtime's water and the drawn parts). */
export interface ArenaHazardsIo {
  emit<K extends keyof GameEvents>(type: K, data: GameEvents[K]): void;
  /** Starts a rise of the arena's water (the runtime's rising water, bus `water:rise`). */
  rise(r: RiseSpec): void;
  /** The current's live zone (null takes it out). */
  zone(z: FlowZone | null): void;
  /** The current's drawn cues on or off. */
  cues(on: boolean): void;
  /** A platform drawn and its collider `drop` m under its top. */
  platform(id: string, drop: number): void;
}

export type ValveState = 'shut' | 'turning' | 'open';

/** The slam under way: who, where from, the carry speed, how far, how long. */
interface Carry {
  id: string;
  from: Vec3Tuple;
  v: number;
  carried: number;
  t: number;
}

/** The arena's hazards: valves, the floods, the current, the platforms' sink, the current slam. */
export class ArenaHazards {
  readonly valves: Record<string, ValveState> = Object.fromEntries(VALVES.map((v) => [v.id, 'shut' as ValveState]));
  /** The water's level now (m over the low ring's floor), from the runtime's rising water. */
  level = 0;
  current = false;
  /** Seconds into phase 3's flood (null before it). */
  phase3T: number | null = null;
  /** P5-028: the level the water is going to (the last rise or drain started), else the level. */
  goal = 0;
  /** P5-028: phase 3's drain: seconds the full flood has stood with valve B open, and whether it has started. */
  private drainWait = 0;
  drained = false;
  /** P5-028: phase 3's platforms all down (the rival nav grid is stale: `nav:changed` once). */
  private sunkAll = false;
  readonly drops: number[] = PLATFORMS.map(() => 0);
  /** Turns started, opens, slams (the debug read). */
  readonly counts = { turns: 0, cancels: 0, opens: 0, sinks: 0, swept: 0, slams: 0 };
  /** When each valve opened (s of the hazards' clock), for the valve camera's hold after. */
  private readonly openedAt = new Map<string, number>();
  private creak = new Map<string, number>();
  private clock = 0;
  private carry: Carry | null = null;
  lastSlam: { id: string; from: Vec3Tuple; pos: Vec3Tuple; carried: number; t: number } | null = null;

  constructor(private readonly io: ArenaHazardsIo) {}

  private noise(id: string, pos: Vec3Tuple): void {
    this.io.emit('noise:emit', { kind: 'interact', pos: [...pos], radius: ARENA_HAZ.valve.noise, surface: 'metal', source: `valve:${id}` });
  }

  private sfx(id: SfxId, pos: Vec3Tuple): void {
    this.io.emit('sfx:play', { id, pos: [...pos] });
  }

  /** Haru starts turning a wheel (the press of a hold); P5-103: `k` how far it already stood turned (a hold goes on). */
  turnStart(id: string, pos: Vec3Tuple, k = 0): void {
    if (this.valves[id] === 'open') return;
    this.valves[id] = 'turning';
    this.creak.set(id, k * ARENA_HAZ.valve.hold);
    this.counts.turns++;
    this.io.emit('valve:turn', { id, pos: [...pos] });
    this.noise(id, pos);
    this.sfx('sfx_valve_wheel_creak', pos);
  }

  /** The hold moved on (k 0..1 of the 3 s); a creak (noise 1.0 m) every second of turning. */
  turnStep(id: string, k: number, pos: Vec3Tuple): void {
    if (this.valves[id] !== 'turning') return;
    const t = k * ARENA_HAZ.valve.hold;
    const last = this.creak.get(id) ?? 0;
    if (t - last >= ARENA_HAZ.valve.creakEvery - 1e-9 && k < 1) {
      this.creak.set(id, t);
      this.noise(id, pos);
      this.sfx('sfx_valve_wheel_creak', pos);
    }
  }

  turnCancel(id: string, k: number): void {
    if (this.valves[id] !== 'turning') return;
    this.valves[id] = 'shut';
    this.counts.cancels++;
    this.io.emit('valve:cancel', { id, k: Math.round(k * 1000) / 1000 });
  }

  /** The valve is open (the 3 s turn done, or staging): A floods the low ring, B opens the inflow and the current. */
  open(id: string, pos: Vec3Tuple, why = 'valve'): void {
    if (this.valves[id] === 'open') return;
    this.valves[id] = 'open';
    this.openedAt.set(id, this.clock);
    this.counts.opens++;
    this.io.emit('valve:open', { id, pos: [...pos] });
    this.noise(id, pos);
    if (id === 'valve_a') {
      this.sfx('sfx_gate_drop', pos);
      this.flood(ARENA_HAZ.low.to, ARENA_HAZ.low.over, why === 'valve' ? 'valve_a' : why);
    } else if (id === 'valve_b') {
      this.sfx('sfx_flood_rush_big', pos);
      // The inflow brings the water: a dry ring comes up to the wade first.
      this.flood(ARENA_HAZ.low.to, ARENA_HAZ.low.over, why === 'valve' ? 'valve_b' : why);
      this.setCurrent(true);
    }
  }

  /** Starts a rise to `to` at the pace of a flood taking `over` s from dry (nothing when the water is there already). */
  flood(to: number, over: number, why: string): RiseSpec | null {
    const r = floodRise(this.level, to, over);
    if (!r) return null;
    this.goal = Math.max(this.goal, to);
    this.io.rise(r);
    this.io.emit('arena:flood', { level: to, over: Math.round(r.over * 1000) / 1000, why });
    return r;
  }

  setCurrent(on: boolean): void {
    if (this.current === on) return;
    this.current = on;
    this.io.zone(on ? arenaCurrentZone(this.level) : null);
    this.io.cues(on);
    this.io.emit('arena:current', { on });
  }

  /** A phase's hazards (`arena:phase`): phase 3 floods the middle to swim depth and starts the platforms' sink. */
  phase(n: number, why = 'phase3'): void {
    if (n !== 3 || this.phase3T !== null) return;
    this.phase3T = 0;
    this.flood(ARENA_HAZ.full.to, ARENA_HAZ.full.over, why);
    this.applySinks();
  }

  /** The runtime's rising water moved (m over the floor): the current's zone follows the surface. */
  setLevel(level: number): void {
    this.level = Math.max(0, level);
    if (this.current) this.io.zone(arenaCurrentZone(this.level));
  }

  /** The valve camera holds at a valve that is shut or turning, or opened under `VALVE_CAM.after` s ago. */
  guideLive(id: string): boolean {
    if (this.valves[id] !== 'open') return true;
    return this.clock - (this.openedAt.get(id) ?? -Infinity) < VALVE_CAM.after;
  }

  step(dt: number): void {
    this.clock += dt;
    if (this.phase3T !== null) {
      this.phase3T += dt;
      this.applySinks();
      this.stepDrain(dt);
    }
  }

  /** P5-028: phase 3's full flood with valve B open drains back to the wade (`ARENA_HAZ.drain`). */
  private stepDrain(dt: number): void {
    if (this.drained || this.valves['valve_b'] !== 'open' || this.level < ARENA_HAZ.full.to - 0.005) {
      if (!this.drained) this.drainWait = 0;
      return;
    }
    this.drainWait += dt;
    if (this.drainWait < ARENA_HAZ.drain.delay) return;
    this.drained = true;
    const to = ARENA_HAZ.low.to;
    const over = Math.max(0.5, (ARENA_HAZ.drain.over * (this.level - to)) / Math.max(1e-6, ARENA_HAZ.full.to - to));
    this.goal = to;
    this.io.rise({ from: this.level, to, over });
    this.io.emit('arena:flood', { level: to, over: Math.round(over * 1000) / 1000, why: 'drain' });
    this.sfx('sfx_water_rush', [ARENA.cx + RING_WALK.r0 - 0.2, LOW_FLOOR + 0.1, ARENA.cz]);
  }

  /** P5-028: the hazards as they stand (a phase's checkpoint): which valves are open, the level, phase 3 under way. */
  snapshot(): { valves: Record<string, boolean>; level: number; phase3: boolean } {
    return { valves: Object.fromEntries(VALVES.map((v) => [v.id, this.valves[v.id] === 'open'])), level: Math.round(this.level * 10000) / 10000, phase3: this.phase3T !== null };
  }

  private applySinks(): void {
    const t = this.phase3T;
    if (t === null) return;
    PLATFORMS.forEach((p, i) => {
      const d = sinkDepth(i, t);
      const was = this.drops[i] ?? 0;
      if (Math.abs(d - was) < 1e-6) return;
      if (was <= 0 && d > 0) {
        this.counts.sinks++;
        this.io.emit('arena:sink', { id: p.id, order: i + 1, depth: p.sink });
        const [x, z] = arenaPoint(6.0, p.a);
        this.sfx('sfx_water_rush', [x, p.top, z]);
      }
      this.drops[i] = d;
      this.io.platform(p.id, d);
    });
    // P5-028: every platform down: the rival nav grid no longer matches the floor.
    if (!this.sunkAll && PLATFORMS.every((p, i) => (this.drops[i] ?? 0) >= p.sink - 1e-6)) {
      this.sunkAll = true;
      this.io.emit('nav:changed', { why: 'arena_sink' });
    }
  }

  /** Puts the platforms back up and the sink clock off (staging). */
  resetPlatforms(): void {
    const moved = this.drops.some((d) => d > 0);
    this.phase3T = null;
    this.sunkAll = false;
    this.drainWait = 0;
    this.drained = false;
    PLATFORMS.forEach((p, i) => {
      this.drops[i] = 0;
      this.io.platform(p.id, 0);
    });
    if (moved) this.io.emit('nav:changed', { why: 'arena_platforms' });
  }

  /** The current slam, per step after Gonzo's own step. */
  stepBoss(dt: number, b: BossBody | null): void {
    const c = this.carry;
    if (c && (!b || b.id !== c.id || !b.alive())) {
      this.carry = null;
      b?.carry(false);
      return;
    }
    if (!b) return;
    if (!c) {
      if (!slamCatches({ feet: b.feet, act: b.currentAct, alive: b.alive() }, this)) return;
      this.carry = { id: b.id, from: [...b.feet], v: ARENA_FLOW.speed, carried: 0, t: 0 };
      b.carry(true);
      this.counts.swept++;
      this.io.emit('gonzo:swept', { id: b.id, from: [...b.feet] });
      this.sfx('sfx_water_rush', b.feet);
      return;
    }
    const S = ARENA_HAZ.slam;
    c.t += dt;
    c.v = Math.min(S.speed, c.v + S.accel * dt);
    const n = Math.hypot(ARENA_FLOW.dir[0], ARENA_FLOW.dir[1]) || 1;
    const step = c.v * dt;
    const before = b.feet;
    const r = b.shove((ARENA_FLOW.dir[0] / n) * step, (ARENA_FLOW.dir[1] / n) * step);
    const after = b.feet;
    c.carried += Math.hypot(after[0] - before[0], after[2] - before[2]);
    if (r === 'wall') {
      this.carry = null;
      b.carry(false);
      // The splash where his body met the wall (downstream of his feet by his body's half width).
      b.knockOut([after[0] + (ARENA_FLOW.dir[0] / n) * 0.14, after[1], after[2] + (ARENA_FLOW.dir[1] / n) * 0.14]);
      this.counts.slams++;
      const carried = Math.round(c.carried * 1000) / 1000;
      this.lastSlam = { id: b.id, from: c.from, pos: [...after], carried, t: Math.round(c.t * 1000) / 1000 };
      this.io.emit('gonzo:slam', { id: b.id, from: c.from, pos: [...after], carried });
      this.io.emit('fight:feel', { kind: 'hitstop', sec: 0.15, why: 'gonzo_slam' });
      this.sfx('sfx_combat_hit_heavy', after);
      this.sfx('sfx_junk_clatter', after);
      return;
    }
    if (r === 'blocked' || c.carried >= S.maxCarry || c.t >= S.maxTime) {
      // Lost the floor (a ramp's foot, a drop): the water lets him go.
      this.carry = null;
      b.carry(false);
    }
  }

  /** P5-028: a level held from outside (a retry's checkpoint): the goal is that level. */
  holdGoal(level: number): void {
    this.goal = Math.max(0, level);
  }

  /** Everything back to the dry room (staging): valves shut, current off, the platforms up. The water is the runtime's. */
  reset(): void {
    for (const v of VALVES) this.valves[v.id] = 'shut';
    this.setCurrent(false);
    this.resetPlatforms();
    this.carry = null;
    this.openedAt.clear();
    this.lastSlam = null;
    this.goal = 0;
  }

  info(): { valves: Record<string, ValveState>; level: number; current: boolean; phase3T: number | null; drops: number[]; counts: ArenaHazards['counts']; carrying: { id: string; carried: number; v: number } | null; lastSlam: ArenaHazards['lastSlam'] } {
    const c = this.carry;
    return {
      valves: { ...this.valves },
      level: Math.round(this.level * 10000) / 10000,
      current: this.current,
      phase3T: this.phase3T === null ? null : Math.round(this.phase3T * 1000) / 1000,
      drops: this.drops.map((d) => Math.round(d * 1000) / 1000),
      counts: { ...this.counts },
      carrying: c ? { id: c.id, carried: Math.round(c.carried * 1000) / 1000, v: Math.round(c.v * 1000) / 1000 } : null,
      lastSlam: this.lastSlam,
    };
  }
}
