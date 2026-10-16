import type { Vec3Tuple } from '../../core/events';
import type { HumanVariantId } from '../human/params';
import type { ArchetypeTuning } from './tuning';
import type { RoutePoint } from './brain';

/**
 * Spawn data for one AI human (TECH.md `MissionDef.actors`, `BuiltRegion.actors`). Names are region anchor names, so a
 * mission or a region only lists where its guards stand and walk; the runtime resolves them when the region is live.
 */
export interface ActorSpawn {
  /** Unique in the region or mission: events (`ai:state`), `region('aiState')` and the autopilot name the guard by it. */
  id: string;
  /** Which human: body, step sound and the AI archetype (`HumanVariant.archetype`). */
  archetype: HumanVariantId;
  /** Anchor to start on (default: the first route point, else it must be given). */
  at?: string;
  /** Patrol route: anchor names, or an anchor with a wait, a look around flag and a facing. Empty: stands at `at`. */
  route?: Array<string | { anchor: string; wait?: number; look?: boolean; yaw?: number; idle?: RoutePoint['idle'] }>;
  /** `pingpong` (default) walks back along the route, `loop` wraps to the first point. */
  mode?: 'loop' | 'pingpong';
  /** Overrides of the archetype's senses (a more alert cook, a deaf jogger) and of the walking speed. */
  overrides?: Partial<ArchetypeTuning> & { walkSpeed?: number };
  /**
   * P2-020: he carries a flashlight in his right hand (a real spot light that lights the floor and the rat, and extends his
   * vision along the beam). `true` takes the defaults; Mori's own torch is part of his body, only the light is added.
   */
  flashlight?: boolean | { pitch?: number; intensity?: number; angle?: number; range?: number };
  /**
   * P2-020: a bicycle patrol. He rides `lane` (anchor names or points, first and last off stage) once every `period` s
   * (lap 0 starts `offset` s after the spawn), rings the bell before he enters, and while riding sees with the
   * `officer_bike` senses plus the headlight. Not calm: brakes, steps off and goes on as a normal human (his home is beside
   * the bike); back there and calm, he gets on and rides on.
   */
  bike?: { lane: Array<string | Vec3Tuple>; period: number; offset?: number; speed?: number };
  /**
   * P2-025: a street sweeper hosing the floor ahead of him (`human/hoseJet.ts`): the drawn jet from his nozzle and the stream
   * he reports (`GuardInfo.hose`), on while he works (idle, patrol, suspicious, return). A mission turns the stream into a
   * water flow zone.
   */
  hose?: boolean;
  /** P2-034: nothing in his hands (the night cook drinking at the counter has put his mop away). */
  bareHands?: boolean;
}

/** A spawn with its anchors turned into positions. */
export interface ResolvedSpawn {
  id: string;
  archetype: HumanVariantId;
  pos: Vec3Tuple;
  yaw: number;
  route: RoutePoint[];
  mode: 'loop' | 'pingpong';
  overrides: NonNullable<ActorSpawn['overrides']>;
  flashlight?: ActorSpawn['flashlight'];
  bike?: { lane: Vec3Tuple[]; period: number; offset?: number; speed?: number };
  hose?: boolean;
  bareHands?: boolean;
}

export type AnchorLookup = (name: string) => { pos: Vec3Tuple; yaw: number } | null;

/** Looks every anchor up; returns null (and the missing names) when one does not exist in the current region. */
export function resolveSpawn(spec: ActorSpawn, anchor: AnchorLookup): { spawn: ResolvedSpawn | null; missing: string[] } {
  const missing: string[] = [];
  const get = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = anchor(name);
    if (!a) missing.push(name);
    return a;
  };
  const route: RoutePoint[] = [];
  for (const r of spec.route ?? []) {
    const name = typeof r === 'string' ? r : r.anchor;
    const a = get(name);
    if (!a) continue;
    route.push(typeof r === 'string' ? { pos: a.pos } : { pos: a.pos, ...(r.wait !== undefined ? { wait: r.wait } : {}), ...(r.look !== undefined ? { look: r.look } : {}), ...(r.yaw !== undefined ? { yaw: r.yaw } : {}), ...(r.idle ? { idle: r.idle } : {}) });
  }
  // A bike lane: anchor names or world points.
  const lane: Vec3Tuple[] = [];
  for (const p of spec.bike?.lane ?? []) {
    if (typeof p !== 'string') lane.push([p[0], p[1], p[2]]);
    else {
      const a = get(p);
      if (a) lane.push(a.pos);
    }
  }
  if (spec.bike && lane.length < 2) missing.push('(bike lane needs two points)');
  // A bike patrol starts at the head of his lane (off stage) unless told otherwise.
  const startName = spec.at ?? (typeof spec.route?.[0] === 'string' ? spec.route[0] : spec.route?.[0]?.anchor);
  const start = startName ? get(startName) : spec.bike && lane[0] ? { pos: lane[0], yaw: 0 } : null;
  if (!startName && !spec.bike) missing.push('(no start anchor)');
  if (!start || missing.length > 0) return { spawn: null, missing };
  return {
    spawn: {
      id: spec.id,
      archetype: spec.archetype,
      pos: start.pos,
      yaw: start.yaw,
      route,
      mode: spec.mode ?? 'pingpong',
      overrides: spec.overrides ?? {},
      ...(spec.flashlight ? { flashlight: spec.flashlight } : {}),
      ...(spec.bike ? { bike: { lane, period: spec.bike.period, ...(spec.bike.offset !== undefined ? { offset: spec.bike.offset } : {}), ...(spec.bike.speed !== undefined ? { speed: spec.bike.speed } : {}) } } : {}),
      ...(spec.hose ? { hose: true } : {}),
      ...(spec.bareHands ? { bareHands: true } : {}),
    },
    missing,
  };
}
