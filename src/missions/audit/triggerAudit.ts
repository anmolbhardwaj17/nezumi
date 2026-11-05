import type { Vec3Tuple } from '../../core/events';
import type { Climbable, ClimbPole } from '../../systems/climb';
import { GNAW, type Gnawable } from '../../systems/gnaw';
import { gnawPrompt } from '../../systems/gnawSets';
import { HIDE, type HideSpot } from '../../systems/hide';
import type { Interactable } from '../../systems/interact';
import { PROPS, type PropSpec } from '../../systems/props';
import type { SqueezeGap } from '../../systems/squeeze';
import type { CheckpointZone } from '../../world/region';
import type { ConnectorDef } from '../../world/connectors/defs';
import { exitZone } from '../../world/connectors/defs';
import type { MissionDef } from '../runtime/def';
import { DEFAULT_REACH_RADIUS, DEFAULT_TALK_RADIUS } from '../runtime/mission';
import { CHEESE_PICKUP_RADIUS, LINK_ENTER } from '../runtime/triggers';

/**
 * P2-172 trigger audit: every place a mission reacts to the rat (objective spots, links, connector exits, pickups, prompts,
 * hide spots, climb starts), with its size, so a human-sized miss (Anmol's 13 cm connector exit, P2-171) shows up in a table
 * instead of in a playtest. Pure: the test (`triggerAudit.test.ts`) builds the regions and records what the scripts add;
 * `harness/bin/triggers.mjs` prints the table.
 *
 * Classes:
 *  - `zone`: fires when the feet walk in, nothing on screen says where. Must be at least `TRIGGER_FLOOR` (0.25 m) round.
 *  - `prompt`: the HUD shows its button prompt ("E Take") while in reach, so a small reach is found by walking up to it.
 *  - `surface`: the thing itself is what you walk into (a wall to climb, a pole, a slot to squeeze into); its size is the
 *    width of what you see.
 *  - `state`: a scripted objective judged by what happens (a guard gives up), not by where the rat stands.
 */
export type TriggerClass = 'zone' | 'prompt' | 'surface' | 'state';

export interface TriggerRow {
  mission: string;
  region: string;
  /** reach, scripted, link, exit, cheese, checkpoint, talk, deliver, pickup, interact, hide, gnaw, climb, pole, squeeze. */
  kind: string;
  id: string;
  cls: TriggerClass;
  /** Radius (zone, prompt) or width (surface) in meters; null when the objective is judged by state, not by a place. */
  size: number | null;
  prompt?: string;
  note?: string;
}

/** Smallest radius (m) of a zone with no prompt (the brief: no trigger under 0.25 m without a visible prompt). */
export const TRIGGER_FLOOR = 0.25;

/** What the audit needs from a built region (BuiltRegion fields plus its regions.json links). */
export interface RegionFacts {
  id: string;
  anchors: Record<string, Vec3Tuple>;
  links: ReadonlyArray<{ to: string; via: string }>;
  linkRadius?: Readonly<Record<string, number>>;
  interactables?: readonly Interactable[];
  hideSpots?: readonly HideSpot[];
  climbables?: readonly Climbable[];
  poles?: readonly ClimbPole[];
  squeezeGaps?: readonly SqueezeGap[];
  gnawables?: readonly Gnawable[];
  checkpoints?: readonly CheckpointZone[];
}

/** What a mission script added while it ran in a region (recorded by a stub host). */
export interface ScriptAdds {
  region: string;
  objective: string;
  interactables: Interactable[];
  gnawables: Gnawable[];
  props: PropSpec[];
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000;

export function auditMission(def: MissionDef, regions: Readonly<Record<string, RegionFacts>>, adds: readonly ScriptAdds[], connectors: readonly ConnectorDef[]): TriggerRow[] {
  const rows: TriggerRow[] = [];
  const push = (r: TriggerRow): void => void rows.push({ ...r, size: r.size === null ? null : r3(r.size) });
  const muted = new Set(def.muteInteractables ?? []);
  const scriptInteractables = adds.flatMap((a) => a.interactables.map((i) => ({ region: a.region, i })));
  const listed = new Set<string>();
  const once = (key: string): boolean => (listed.has(key) ? false : (listed.add(key), true));

  for (const n of def.objectives) {
    const region = n.region ?? def.start.region;
    if (n.type === 'reach') push({ mission: def.id, region, kind: 'reach', id: n.id, cls: 'zone', size: n.radius ?? DEFAULT_REACH_RADIUS, note: `at ${n.anchor}` });
    else if (n.type === 'talk' && n.anchor && !n.auto) push({ mission: def.id, region, kind: 'talk', id: n.id, cls: 'prompt', size: n.radius ?? DEFAULT_TALK_RADIUS, prompt: n.prompt ?? 'Talk' });
    else if (n.type === 'deliver') {
      const found = [...(regions[region]?.interactables ?? []).map((i) => ({ region, i })), ...scriptInteractables].find((x) => x.i.id === n.at);
      if (found) listed.add(`${found.region}:i:${found.i.id}`);
      push({ mission: def.id, region: found?.region ?? region, kind: 'deliver', id: n.id, cls: 'prompt', size: found ? found.i.radius : null, ...(found ? { prompt: found.i.prompt } : {}), note: found ? `at ${n.at}` : `UNKNOWN deliver spot ${n.at}` });
    } else if (n.type === 'scripted') {
      const spots = (def.spots ?? []).filter((s) => s.objective === n.id);
      if (spots.length === 0) push({ mission: def.id, region, kind: 'scripted', id: n.id, cls: 'zone', size: null, note: 'UNDECLARED: add it to MissionDef.spots' });
      for (const s of spots) push({ mission: def.id, region: s.region, kind: 'scripted', id: n.id, cls: s.radius === null ? 'state' : s.prompt ? 'prompt' : 'zone', size: s.radius, ...(s.prompt ? { prompt: s.prompt } : {}), note: s.at ? `at ${s.at}: ${s.note}` : s.note });
    }
  }

  for (const c of def.cheese) push({ mission: def.id, region: c.region, kind: 'cheese', id: c.id, cls: 'zone', size: CHEESE_PICKUP_RADIUS });

  for (const rid of def.regions) {
    const reg = regions[rid];
    if (!reg) continue;
    const seen = new Set<string>();
    for (const l of reg.links) {
      if (!def.regions.includes(l.to) || !(l.via in reg.anchors) || seen.has(l.via)) continue;
      seen.add(l.via);
      // P5-024: a link the mission's gate shuts whatever is done (M38 goes into the storm drains, never back) is never taken.
      const all = { done: def.objectives.map((o) => o.id), active: [] as string[] };
      if (def.travelGate && !def.travelGate({ to: l.to, via: l.via, pos: [0, 0, 0] }, all)) continue;
      const via = connectors.find((d) => d.ends.some((e) => e.region === rid && e.via === l.via));
      push({ mission: def.id, region: rid, kind: 'link', id: l.via, cls: 'zone', size: reg.linkRadius?.[l.via] ?? LINK_ENTER, note: `to ${l.to}${via ? ` (connector ${via.id})` : ''}${def.travelGate ? ', gated by the mission' : ''}` });
    }
  }
  for (const d of connectors) {
    if (!d.ends.every((e) => def.regions.includes(e.region))) continue;
    for (const e of d.ends) push({ mission: def.id, region: d.id, kind: 'exit', id: e.exit, cls: 'zone', size: exitZone(d, e).exitRadius, note: `toward ${e.region}` });
  }

  for (const rid of def.regions) {
    const reg = regions[rid];
    if (!reg) continue;
    for (const i of reg.interactables ?? []) {
      if (!once(`${rid}:i:${i.id}`)) continue;
      push({ mission: def.id, region: rid, kind: i.kind === 'deliver' ? 'deliver' : 'interact', id: i.id, cls: 'prompt', size: i.radius, prompt: i.prompt, ...(muted.has(i.id) ? { note: 'muted in this mission' } : {}) });
    }
    for (const h of reg.hideSpots ?? []) push({ mission: def.id, region: rid, kind: 'hide', id: h.id, cls: 'prompt', size: h.radius + HIDE.reach, prompt: 'Hide', note: `inside ${r3(h.radius)}${h.roomy ? ', roomy' : ''}` });
    for (const c of reg.climbables ?? []) push({ mission: def.id, region: rid, kind: 'climb', id: c.id, cls: 'surface', size: c.halfWidth * 2, note: `${c.kind}, ${r3(c.height)} m tall` });
    for (const p of reg.poles ?? []) push({ mission: def.id, region: rid, kind: 'pole', id: p.id, cls: 'surface', size: p.radius * 2, note: `${p.kind}${p.arc ? `, grab within ${Math.round((p.arc.half * 360) / Math.PI)} deg` : ''}` });
    for (const s of reg.squeezeGaps ?? []) push({ mission: def.id, region: rid, kind: 'squeeze', id: s.id, cls: 'surface', size: s.width, note: `${r3(s.height)} m high slot` });
    for (const g of reg.gnawables ?? []) push({ mission: def.id, region: rid, kind: 'gnaw', id: g.id, cls: 'prompt', size: g.reach ?? GNAW.reach, prompt: gnawPrompt(g) });
    for (const z of reg.checkpoints ?? []) push({ mission: def.id, region: rid, kind: 'checkpoint', id: z.id, cls: 'zone', size: Math.min(z.max[0] - z.min[0], z.max[2] - z.min[2]) / 2 });
  }

  for (const a of adds) {
    for (const i of a.interactables) if (once(`${a.region}:i:${i.id}`)) push({ mission: def.id, region: a.region, kind: i.kind === 'deliver' ? 'deliver' : 'interact', id: i.id, cls: 'prompt', size: i.radius, prompt: i.prompt, note: `script, ${a.objective}` });
    for (const g of a.gnawables) if (once(`${a.region}:g:${g.id}`)) push({ mission: def.id, region: a.region, kind: 'gnaw', id: g.id, cls: 'prompt', size: g.reach ?? GNAW.reach, prompt: 'Gnaw', note: `script, ${a.objective}` });
    for (const p of a.props) if (p.carry && once(`${a.region}:p:${p.id}`)) push({ mission: def.id, region: a.region, kind: 'pickup', id: p.id, cls: 'prompt', size: PROPS.pickupRadius, prompt: p.carry.prompt ?? 'Pick up', note: `script, ${a.objective}` });
  }
  return rows;
}

/** Rows that break the rule: a zone under the floor, a scripted objective with no declared place, a prompt with no text. */
export function violations(rows: readonly TriggerRow[]): TriggerRow[] {
  return rows.filter((r) => {
    if (r.note?.startsWith('UNDECLARED') || r.note?.startsWith('UNKNOWN')) return true;
    if (r.cls === 'zone') return r.size !== null && r.size < TRIGGER_FLOOR - 1e-9;
    if (r.cls === 'prompt') return !r.prompt;
    return false;
  });
}

/** A markdown table: mission, region, kind, id, class, size (with the size before when `before` has the same row and it changed). */
export function formatTable(rows: readonly TriggerRow[], before?: readonly TriggerRow[]): string {
  const key = (r: TriggerRow): string => `${r.mission}|${r.region}|${r.kind}|${r.id}`;
  const old = new Map((before ?? []).map((r) => [key(r), r.size]));
  const cm = (n: number | null | undefined): string => (n === null || n === undefined ? '-' : `${Math.round(n * 100)} cm`);
  const lines = [`| Mission | Region | Kind | Id | Class | Size before | Size now | Prompt | Note |`, `|---|---|---|---|---|---|---|---|---|`];
  for (const r of rows) {
    const b = before ? (old.has(key(r)) ? old.get(key(r)) : undefined) : r.size;
    lines.push(`| ${r.mission} | ${r.region} | ${r.kind} | ${r.id} | ${r.cls} | ${b === undefined ? 'new' : cm(b)} | ${cm(r.size)} | ${r.prompt ?? ''} | ${r.note ?? ''} |`);
  }
  return lines.join('\n');
}
