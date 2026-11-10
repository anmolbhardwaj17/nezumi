import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { QUALITY_PRESETS } from '../../render/quality';
import type { Gnawable } from '../../systems/gnaw';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import { CONNECTORS } from '../../world/connectors/defs';
import type { BuiltRegion } from '../../world/region';
import { REGION_LOADERS } from '../../world/regions/index';
import regionsJson from '../../../harness/data/regions.json';
import { morningSpec } from '../../systems/morning';
import { MISSION_DEFS } from '../defs/index';
import type { MissionDef, MissionScriptHost } from '../runtime/def';
import { auditMission, formatTable, TRIGGER_FLOOR, violations, type RegionFacts, type ScriptAdds, type TriggerRow } from './triggerAudit';
import { markerIssues, ringIssues } from './stepLint';
import { auditPath, formatPathTable, pathFindings, type PathRow, type RestartOverride } from './pathAudit';
import { GONZO_STARTS } from '../../world/regions/storm_drains/gonzoArena';
import { ROOF_PHASE_START } from '../../world/regions/kurosawa_hq/arena';
import missionsJson from '../../../harness/data/missions.json';


/**
 * P2-172 trigger audit (`node harness/bin/triggers.mjs [M01,M02,...]` runs this file and prints the table). Lists every place the
 * audited missions react to the rat, with its size, and fails on a zone with no prompt under 0.25 m (`TRIGGER_FLOOR`), a
 * scripted objective whose place is not declared in `MissionDef.spots`, or a deliver objective with no spot.
 *
 * What the scripts add (interactables, gnawables, carry props) is recorded by running each script in a stub host once per
 * objective and region: current objective set, every objective before it done, feet on the region's mission anchor.
 *
 * Env: `TRIGGERS_MISSIONS` (comma list, default `AUDITED`), `TRIGGERS_OUT` (json path to write the rows), `TRIGGERS_BEFORE`
 * (an older json for the "size before" column). The markdown table goes to harness/reports/triggers/latest.md.
 */
export const AUDITED = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30', 'M31', 'M33', 'M35', 'M38', 'M40', 'M41', 'M43', 'M44', 'M46', 'M49', 'M50'] as const;

const missions = (process.env['TRIGGERS_MISSIONS'] ?? AUDITED.join(',')).split(',').map((s) => s.trim()).filter(Boolean);
/** P4-029: the regions as each era builds them (a flashback's past build has its own anchors: M24's basket and cook spots). */
const factsByEra: Record<string, Record<string, RegionFacts>> = {};
const built: Record<string, BuiltRegion> = {};
const eraOf = (def: MissionDef): string => def.variant?.era ?? 'present';
const factsFor = (def: MissionDef): Record<string, RegionFacts> => factsByEra[eraOf(def)] ?? {};

interface RawRegion {
  id: string;
  links?: Array<{ to: string; via: string }>;
}

const tuple = (p: unknown): Vec3Tuple => {
  const a = p as { pos?: { x: number; y: number; z: number }; x?: number; y?: number; z?: number };
  const v = a.pos ?? (a as { x: number; y: number; z: number });
  return [v.x, v.y, v.z];
};

beforeAll(async () => {
  await initRapier();
  const defs = missions.map((id) => MISSION_DEFS[id]).filter((d): d is MissionDef => !!d);
  const raw = (regionsJson as unknown as { regions: RawRegion[] }).regions;
  // Each era's regions are built once (a past build drops and adds props and anchors; a flashback is by day).
  for (const era of new Set(defs.map(eraOf))) {
    const facts: Record<string, RegionFacts> = (factsByEra[era] = {});
    const ids = new Set(defs.filter((d) => eraOf(d) === era).flatMap((d) => d.regions));
    for (const c of CONNECTORS) if (c.ends.every((e) => ids.has(e.region))) ids.add(c.id);
    for (const id of ids) {
      const load = REGION_LOADERS[id];
      if (!load) continue;
      const b = await (await load()).build({ quality: QUALITY_PRESETS.medium } as never, { time: era === 'past' ? 'day' : 'night', weather: 'rain', era: era === 'past' ? 'past' : 'present' });
      built[`${id}:${era}`] = b;
      const anchors: Record<string, Vec3Tuple> = {};
      for (const [k, v] of Object.entries(b.anchors)) anchors[k] = tuple(v);
      // P6-038: a morning's cameo spots are laid at the load (MissionDef.morning), not in the build.
      for (const [k, v] of Object.entries(morningSpec(id)?.anchors ?? {})) anchors[k] ??= [...v.pos];
      const links = [...(b.links ?? []), ...(raw.find((r) => r.id === id)?.links ?? [])];
      facts[id] = {
        id,
        anchors,
        links,
        ...(b.linkRadius ? { linkRadius: b.linkRadius } : {}),
        ...(b.interactables ? { interactables: b.interactables } : {}),
        ...(b.hideSpots ? { hideSpots: b.hideSpots } : {}),
        ...(b.climbables ? { climbables: b.climbables } : {}),
        ...(b.poles ? { poles: b.poles } : {}),
        ...(b.squeezeGaps ? { squeezeGaps: b.squeezeGaps } : {}),
        ...(b.gnawables ? { gnawables: b.gnawables } : {}),
        ...(b.checkpoints ? { checkpoints: b.checkpoints } : {}),
      };
    }
  }
});

/** Where the feet stand while a script is recorded in `region`: the mission's start, a checkpoint there, else a spawn. */
function feetFor(def: MissionDef, region: string): Vec3Tuple {
  const a = factsFor(def)[region]?.anchors ?? {};
  const name = def.start.region === region ? def.start.anchor : (def.checkpoints.find((c) => c.region === region)?.anchor ?? Object.keys(a).find((k) => k === 'start' || k.startsWith('spawn')) ?? Object.keys(a)[0]);
  return (name && a[name]) || [0, 0, 0];
}

/** P4-057: per mission, the objectives whose script set a HUD marker while recorded (`setMarker` with a position). */
const scriptMarked = new Map<string, Set<string>>();
const recorded = new Map<string, ScriptAdds[]>();

/** Runs the mission's script for each objective in each of its regions and records what it adds (once per mission). */
async function recordScript(def: MissionDef): Promise<ScriptAdds[]> {
  const had = recorded.get(def.id);
  if (had) return had;
  const marked = new Set<string>();
  scriptMarked.set(def.id, marked);
  if (!def.script) {
    recorded.set(def.id, []);
    return [];
  }
  const out: ScriptAdds[] = [];
  const order = def.objectives.map((o) => o.id);
  const regionsOf = [...def.regions, ...CONNECTORS.filter((c) => c.ends.every((e) => def.regions.includes(e.region))).map((c) => c.id)];
  for (const objective of order) {
    for (const region of regionsOf) {
      const rec: ScriptAdds = { region, objective, interactables: [], gnawables: [], props: [] };
      const bus = new EventBus<GameEvents>();
      let t = 0;
      const done = order.slice(0, order.indexOf(objective));
      const kept = new Set<string>();
      const feet = feetFor(def, region);
      const host: MissionScriptHost = {
        bus,
        dialogue: { active: false, play: () => Promise.resolve(true) },
        fresh: true,
        feet: () => feet,
        anchor: (n) => factsFor(def)[region]?.anchors[n] ?? null,
        placePlayer: () => true,
        checkpointAnchor: () => def.start.anchor,
        current: () => objective,
        goalGap: () => null,
        elapsed: () => t,
        emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
        region: () => region,
        done: () => done,
        complete: () => undefined,
        spawnActors: () => () => undefined,
        addProps: (specs: readonly PropSpec[]) => (rec.props.push(...specs), () => undefined),
        carryProp: () => () => undefined,
        carrying: () => null,
        addObject: () => () => undefined,
        addInteractable: (i: Interactable) => (rec.interactables.push(i), () => undefined),
        addGnawable: (g: Gnawable) => (rec.gnawables.push(g), () => undefined),
        addColliders: () => () => undefined,
        keep: (k) => void kept.add(k),
        kept: (k) => kept.has(k),
        guards: () => [],
        setMarker: (p) => void (p && marked.add(objective)),
        tipGuard: () => false,
        actGuard: () => false,
        seatGuard: () => false,
        openCooking: () => false,
        spawnCats: () => () => undefined,
        cats: () => [],
        spawnEscort: () => () => undefined,
        escort: () => null,
        setWater: () => undefined,
        removeWater: () => undefined,
      };
      const script = def.script(host);
      bus.emit('mission:event', { type: 'objective_start', data: { id: objective, source: 'mission' } });
      for (let i = 0; i < 20; i++) {
        t += 1 / 30;
        script.step(1 / 30);
        await Promise.resolve();
      }
      script.dispose();
      if (rec.interactables.length + rec.gnawables.length + rec.props.length > 0) out.push(rec);
    }
  }
  recorded.set(def.id, out);
  return out;
}

describe('P2-172 trigger audit', () => {
  it(`lists every trigger of ${missions.join(', ')}; no zone without a prompt is under ${TRIGGER_FLOOR} m`, async () => {
    const rows: TriggerRow[] = [];
    for (const id of missions) {
      const def = MISSION_DEFS[id];
      if (!def) throw new Error(`no mission def ${id}`);
      rows.push(...auditMission(def, factsFor(def), await recordScript(def), CONNECTORS));
    }
    const beforePath = process.env['TRIGGERS_BEFORE'];
    const before = beforePath ? (JSON.parse(readFileSync(beforePath, 'utf8')) as TriggerRow[]) : undefined;
    mkdirSync('harness/reports/triggers', { recursive: true });
    writeFileSync('harness/reports/triggers/latest.md', `# Trigger audit (${missions.join(', ')})\n\n${formatTable(rows, before)}\n`);
    const outPath = process.env['TRIGGERS_OUT'];
    if (outPath) writeFileSync(outPath, JSON.stringify(rows, null, 1));
    // Every audited mission has its objective spots in the table.
    for (const id of missions) expect(rows.some((r) => r.mission === id && (r.kind === 'reach' || r.kind === 'scripted'))).toBe(true);
    const bad = violations(rows).map((r) => `${r.mission} ${r.region} ${r.kind} ${r.id}: ${r.size === null ? '-' : `${Math.round(r.size * 100)} cm`} ${r.note ?? ''}`);
    expect(bad, `triggers a human misses (zones under ${TRIGGER_FLOOR} m with no prompt, or undeclared):\n${bad.join('\n')}`).toEqual([]);
  });

  // P4-057 step lint, the part that needs the built regions: every step with a place has a marker (its anchor exists in its
  // region, or its script sets one), and a step in another region than the one it starts in has a link there to point at.
  it(`P4-057: every step with a place in ${missions.join(', ')} has a marker the rat can follow`, async () => {
    const bad: string[] = [];
    for (const id of missions) {
      const def = MISSION_DEFS[id];
      if (!def) throw new Error(`no mission def ${id}`);
      await recordScript(def);
      for (const i of markerIssues(def, factsFor(def), scriptMarked.get(id) ?? new Set())) bad.push(`${i.mission} ${i.objective}: ${i.problem}`);
    }
    expect(bad, `steps with a place and no marker to follow:\n${bad.join('\n')}`).toEqual([]);
  });

  it(`P7-173: every reach and scripted step of ${missions.join(', ')} with a readable place has its marker ring on it`, () => {
    const rows = missions.flatMap((id) => {
      const def = MISSION_DEFS[id];
      if (!def) throw new Error(`no mission def ${id}`);
      return ringIssues(def, factsFor(def));
    });
    const bad = rows.filter((r) => !r.ok).map((r) => `${r.mission} ${r.objective}: ${r.problem ?? ''}`);
    expect(bad, `marker rings off the place that completes the step:\n${bad.join('\n')}`).toEqual([]);
    // The rule reads more than reaches: the scripted steps with a declared spot or zone (M20 step 1, M27's canyon and leave).
    const read = new Set(rows.filter((r) => r.zone !== 'reach').map((r) => r.objective));
    for (const id of ['m20_staff', 'm27_canyon', 'm27_leave']) if (missions.includes(id.slice(0, 3).toUpperCase())) expect(read.has(id), id).toBe(true);
  });
});

/**
 * P5-035 critical path audit (`pathAudit.ts`): per mission, every step reachable and required for the end, the checkpoints in
 * route order with no restart behind a walk back, the start and the end on missions.json's anchors. Chapter 4's core
 * missions and its way in (M30). The table goes to harness/reports/critical_path/latest.md.
 */
export const PATH_AUDITED = ['M30', 'M31', 'M33', 'M35', 'M38', 'M40', 'M41', 'M43', 'M44', 'M46', 'M49', 'M50'] as const;
/** M40: a checkpoint start puts Haru on the fight's phase start (`startFight(n, placeHaru)`), where a knock out in that phase retries too. */
const RESTARTS: Record<string, Record<string, RestartOverride>> = {
  M40: Object.fromEntries(([1, 2, 3] as const).map((n) => [`cp_phase${n}`, { pos: [...GONZO_STARTS[n].haru.pos] as Vec3Tuple, why: `the fight's phase ${n} start` }])),
  // M49 (P6-036): the same, Shiro's phase starts (`ROOF_PHASE_START`).
  M49: Object.fromEntries(([1, 2, 3] as const).map((n) => [`cp_phase${n}`, { pos: [...ROOF_PHASE_START[n].haru.pos] as Vec3Tuple, why: `the fight's phase ${n} start` }])),
};
const DESIGN = (missionsJson as unknown as { missions: Array<{ id: string; start?: string; end?: string }> }).missions;

describe('P5-035 critical path audit', () => {
  const rows: PathRow[] = [];
  for (const id of PATH_AUDITED.filter((m) => missions.includes(m))) {
    it(`critical path ${id}: every step reachable and not skippable, fair checkpoints, ends on missions.json's anchor`, () => {
      const def = MISSION_DEFS[id];
      if (!def) throw new Error(`no mission def ${id}`);
      const facts = factsFor(def);
      const anchors = Object.fromEntries(Object.entries(facts).map(([k, v]) => [k, v.anchors]));
      const got = auditPath(def, anchors, DESIGN.find((m) => m.id === id) ?? {}, RESTARTS[id]);
      rows.push(...got);
      mkdirSync('harness/reports/critical_path', { recursive: true });
      writeFileSync('harness/reports/critical_path/latest.md', `# Critical path audit (${[...new Set(rows.map((r) => r.mission))].join(', ')})\n\n${formatPathTable(rows)}\n`);
      const bad = pathFindings(got).map((r) => `${r.mission} ${r.kind} ${r.id}: ${r.verdict}: ${r.detail}`);
      expect(bad, bad.join('\n')).toEqual([]);
      expect(got.filter((r) => r.kind === 'step').length).toBe(def.objectives.length);
    });
  }
});
