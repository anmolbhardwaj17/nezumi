import type { Vec3Tuple } from '../../core/events';
import type { MissionDef } from '../runtime/def';
import type { ObjectiveNode } from '../runtime/graph';
import { markerAnchor, stepPlace } from './stepLint';

/**
 * P5-035 critical path audit (the P4-058 checks made a test): for one mission def and its built regions' anchors,
 *  - reachable: every `after` id exists, no cycle, every place anchor exists in its region;
 *  - not skippable: the required steps form one line (each a prerequisite, directly or not, of every later one): no two are
 *    open at once, so none can be done out of order or the route it teaches walked round (an `anyOf` pair is open at once by
 *    design: its members count as one step), and one last step ends the mission. Skipping a step's ROUTE inside a region
 *    (a hop round a squeeze) is not in the defs: the report judges it from the layouts and the bot routes;
 *  - fair checkpoints: in route order (each saves more than the one before), its anchor exists, and a restart there adds at
 *    most `WALK_BACK_MAX` m of walking over the spot where the save happened (`extra`: restart to the next place, minus the
 *    saved spot to the next place, straight lines in one region);
 *  - the right ends: the def starts on missions.json `start` and its last step with a place is within `END_TOL` m of
 *    missions.json `end` in the same region.
 * Pure: `triggerAudit.test.ts` (which builds the regions) runs it for the audited chapter and writes the table to
 * harness/reports/critical_path/latest.md.
 */

/** Most metres a checkpoint restart may add over the spot where its save happened (a hard part just behind is fine). */
export const WALK_BACK_MAX = 4;
/** Farthest the last place step may be from missions.json `end` (an arena's middle anchor and its valves). */
export const END_TOL = 8;

export type PathVerdict = 'OK' | 'unreachable' | 'skippable' | 'unfair checkpoint' | 'wrong end' | 'note';

export interface PathRow {
  mission: string;
  /** step, checkpoint, start, end. */
  kind: string;
  id: string;
  verdict: PathVerdict;
  detail: string;
}

/** The design entry the ends are checked against (missions.json `start` and `end`, "region.anchor"). */
export interface MissionDesign {
  start?: string;
  end?: string;
}

/** Anchors per region id. */
export type AnchorMap = Readonly<Record<string, Readonly<Record<string, Vec3Tuple>>>>;

const r1 = (n: number): number => Math.round(n * 10) / 10;
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Where a step happens: its region and anchor (a reach anchor, a marker, a declared spot), or null for a talk, a cutscene, a clock. */
export function placeOf(def: MissionDef, n: ObjectiveNode): { region: string; anchor: string } | null {
  const region = n.region ?? def.start.region;
  const own = markerAnchor(n);
  if (own) return { region, anchor: own };
  const spot = (def.spots ?? []).find((s) => s.objective === n.id && s.at);
  return spot?.at ? { region: spot.region, anchor: spot.at } : null;
}

/** Every prerequisite of `id` (not itself), through `after`. */
export function prerequisites(def: MissionDef, id: string): Set<string> {
  const byId = new Map(def.objectives.map((o) => [o.id, o]));
  const out = new Set<string>();
  const walk = (k: string): void => {
    for (const a of byId.get(k)?.after ?? []) {
      if (out.has(a)) continue;
      out.add(a);
      walk(a);
    }
  };
  walk(id);
  return out;
}

/** The done set a checkpoint restores: its `done` plus their prerequisites (the runtime's rule). */
export function closure(def: MissionDef, ids: readonly string[]): Set<string> {
  const out = new Set<string>(ids);
  for (const id of ids) for (const p of prerequisites(def, id)) out.add(p);
  return out;
}

/** Required steps no other required step comes after: the mission's last steps. */
export function lastSteps(def: MissionDef): ObjectiveNode[] {
  const req = def.objectives.filter((o) => !o.optional);
  return req.filter((o) => !req.some((x) => (x.after ?? []).includes(o.id)));
}

/** Steps that become current once `done` is done (their prerequisites all in it, themselves not). */
function nextSteps(def: MissionDef, done: ReadonlySet<string>): ObjectiveNode[] {
  return def.objectives.filter((o) => !o.optional && !done.has(o.id) && (o.after ?? []).every((a) => done.has(a)));
}

/** The first places ahead of `done`: the next steps' places, or (for a talk, a cutscene, a fight) the places after them. */
function placesAhead(def: MissionDef, done: ReadonlySet<string>): Array<{ id: string; region: string; anchor: string }> {
  const seen = new Set(done);
  for (let guard = 0; guard < 20; guard++) {
    const next = nextSteps(def, seen);
    if (next.length === 0) return [];
    const placed = next.map((n) => ({ n, p: placeOf(def, n) })).filter((x) => x.p !== null);
    if (placed.length > 0) return placed.map((x) => ({ id: x.n.id, region: x.p!.region, anchor: x.p!.anchor }));
    for (const n of next) seen.add(n.id);
  }
  return [];
}

/**
 * Where the rat stood when a checkpoint saved: the place of the last done step that ends at a spot (`stepPlace` 'place': a
 * reach, a pickup, a delivery, a script spot with a radius). A step judged by state (a fight phase, a line crossed) ends
 * wherever the rat is, so the last spot before it counts.
 */
function savedPlace(def: MissionDef, done: ReadonlySet<string>): { id: string; region: string; anchor: string } | null {
  const order = def.objectives.filter((o) => done.has(o.id));
  for (let i = order.length - 1; i >= 0; i--) {
    const n = order[i]!;
    const p = stepPlace(def, n) === 'place' ? placeOf(def, n) : null;
    if (p) return { id: n.id, ...p };
  }
  return { id: 'start', region: def.start.region, anchor: def.start.anchor };
}

/**
 * A checkpoint whose restart the mission puts somewhere else than its anchor, the same spot a retry inside the step uses
 * (M40: a checkpoint start puts Haru on the boss fight's phase start, where a knock out in that phase retries too). Its walk
 * back is measured from that spot, and the save counts as made there.
 */
export interface RestartOverride {
  pos: Vec3Tuple;
  why: string;
}

export function auditPath(def: MissionDef, anchors: AnchorMap, design: MissionDesign, restarts: Readonly<Record<string, RestartOverride>> = {}): PathRow[] {
  const rows: PathRow[] = [];
  const row = (kind: string, id: string, verdict: PathVerdict, detail: string): void => void rows.push({ mission: def.id, kind, id, verdict, detail });
  const at = (region: string, anchor: string): Vec3Tuple | null => anchors[region]?.[anchor] ?? null;
  const ids = new Set(def.objectives.map((o) => o.id));
  const last = lastSteps(def);
  const req = def.objectives.filter((o) => !o.optional);
  const pre = new Map(req.map((o) => [o.id, prerequisites(def, o.id)]));
  /** Required steps open alongside `n` (neither comes after the other, not its own `anyOf` pair). */
  const alongside = (n: ObjectiveNode): string[] =>
    req.filter((o) => o.id !== n.id && !(n.anyOf && o.anyOf === n.anyOf) && !pre.get(o.id)?.has(n.id) && !pre.get(n.id)?.has(o.id)).map((o) => o.id);

  // Steps: reachable (prerequisites exist, the place exists) and not skippable (the end needs it).
  for (const n of def.objectives) {
    const missing = (n.after ?? []).filter((a) => !ids.has(a));
    const p = placeOf(def, n);
    if (missing.length > 0) row('step', n.id, 'unreachable', `after unknown step ${missing.join(', ')}`);
    else if (p && !at(p.region, p.anchor)) row('step', n.id, 'unreachable', `its place ${p.region}.${p.anchor} is not an anchor`);
    else if (!n.optional && alongside(n).length > 0) row('step', n.id, 'skippable', `open at the same time as ${alongside(n).join(', ')}: either can be done first`);
    else row('step', n.id, 'OK', `${n.type}${p ? ` at ${p.region}.${p.anchor}` : ''}${(n.after ?? []).length ? `, after ${(n.after ?? []).join(' + ')}` : ', first'}`);
  }
  if (last.length !== 1 && !(last.length > 1 && last.every((o) => o.anyOf && o.anyOf === last[0]?.anyOf))) row('step', '(end)', 'skippable', `${last.length} last steps (${last.map((o) => o.id).join(', ')}): one must end the mission`);

  // Checkpoints.
  let before = new Set<string>();
  for (const [i, c] of def.checkpoints.entries()) {
    const done = closure(def, c.done);
    const over = restarts[c.id];
    const anchor = over?.pos ?? at(c.region, c.anchor);
    const grows = [...before].every((x) => done.has(x)) && done.size > before.size;
    const ahead = placesAhead(def, done);
    const saved = savedPlace(def, done);
    const savedAt = over ? over.pos : saved ? at(saved.region, saved.anchor) : null;
    const target = ahead.find((a) => a.region === c.region);
    const targetAt = target ? at(target.region, target.anchor) : null;
    const extra = anchor && savedAt && targetAt && saved?.region === c.region ? flat(anchor, targetAt) - flat(savedAt, targetAt) : null;
    const where = `restart ${over ? `${over.why} (${over.pos.map(r1).join(', ')})` : `${c.region}.${c.anchor}`}; saved after ${saved?.id ?? '-'}; next ${ahead.map((a) => `${a.id} at ${a.region}.${a.anchor}`).join(', ') || 'none'}`;
    const dists = anchor && targetAt ? `, ${r1(flat(anchor, targetAt))} m to the next place` : '';
    if (c.zone) row('checkpoint', c.id, 'note', `a zone the script raises (${where})`);
    else if (!anchor) row('checkpoint', c.id, 'unfair checkpoint', `no anchor ${c.region}.${c.anchor}`);
    else if (!grows) row('checkpoint', c.id, 'unfair checkpoint', `checkpoint ${i + 1} saves no more than the one before (${where})`);
    else if (extra !== null && extra > WALK_BACK_MAX) row('checkpoint', c.id, 'unfair checkpoint', `a restart walks ${r1(extra)} m back over the save (${where}${dists})`);
    else row('checkpoint', c.id, 'OK', `${where}${dists}${extra !== null ? `, walk back ${r1(Math.max(0, extra))} m` : ''}`);
    before = done;
  }

  // Ends.
  const startWant = `${def.start.region}.${def.start.anchor}`;
  if (design.start && design.start !== startWant) row('start', startWant, 'wrong end', `missions.json start is ${design.start}`);
  else row('start', startWant, 'OK', design.start ? 'missions.json start' : 'no start in missions.json');
  const end = design.end?.split('.');
  // The last step that ends at a spot (a fight or a line ends wherever the rat is: the spot before it counts).
  const placed = [...def.objectives].reverse().find((o) => !o.optional && stepPlace(def, o) === 'place' && placeOf(def, o));
  const lp = placed ? placeOf(def, placed) : null;
  if (!end || end.length !== 2 || !lp) row('end', design.end ?? '-', 'note', 'no end in missions.json or no step with a place');
  else {
    const [er, ea] = end as [string, string];
    const endAt = at(er, ea);
    const lpAt = at(lp.region, lp.anchor);
    const d = endAt && lpAt && er === lp.region ? flat(endAt, lpAt) : null;
    if (er !== lp.region || d === null || d > END_TOL) row('end', design.end!, 'wrong end', `the last place step ${placed!.id} is at ${lp.region}.${lp.anchor}${d !== null ? `, ${r1(d)} m away` : ''}`);
    else row('end', design.end!, 'OK', `the last place step ${placed!.id} at ${lp.region}.${lp.anchor}, ${r1(d)} m from it`);
  }
  return rows;
}

/** Rows that fail the audit (notes and OK rows pass). */
export const pathFindings = (rows: readonly PathRow[]): PathRow[] => rows.filter((r) => r.verdict !== 'OK' && r.verdict !== 'note');

/** A markdown table of the rows. */
export function formatPathTable(rows: readonly PathRow[]): string {
  const lines = ['| Mission | Kind | Id | Verdict | Detail |', '|---|---|---|---|---|'];
  for (const r of rows) lines.push(`| ${r.mission} | ${r.kind} | ${r.id} | ${r.verdict} | ${r.detail} |`);
  return lines.join('\n');
}
