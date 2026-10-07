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
  route?: Array<string | { anchor: string; wait?: number; look?: boolean; yaw?: number }>;
  /** `pingpong` (default) walks back along the route, `loop` wraps to the first point. */
  mode?: 'loop' | 'pingpong';
  /** Overrides of the archetype's senses (a more alert cook, a deaf jogger) and of the walking speed. */
  overrides?: Partial<ArchetypeTuning> & { walkSpeed?: number };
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
    route.push(typeof r === 'string' ? { pos: a.pos } : { pos: a.pos, ...(r.wait !== undefined ? { wait: r.wait } : {}), ...(r.look !== undefined ? { look: r.look } : {}), ...(r.yaw !== undefined ? { yaw: r.yaw } : {}) });
  }
  const startName = spec.at ?? (typeof spec.route?.[0] === 'string' ? spec.route[0] : spec.route?.[0]?.anchor);
  const start = startName ? get(startName) : null;
  if (!startName) missing.push('(no start anchor)');
  if (!start || missing.length > 0) return { spawn: null, missing };
  return { spawn: { id: spec.id, archetype: spec.archetype, pos: start.pos, yaw: start.yaw, route, mode: spec.mode ?? 'pingpong', overrides: spec.overrides ?? {} }, missing };
}
