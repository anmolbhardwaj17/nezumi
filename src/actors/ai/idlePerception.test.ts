import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { QUALITY_PRESETS } from '../../render/quality';
import { RAY_MARGIN } from '../../systems/light';
import { HumanNav, buildHumanNav, navInputFromRegion, type NavInput } from '../../world/nav/navmesh';
import { initNav } from '../../world/nav/recast';
import type { BuiltRegion, RegionModule } from '../../world/region';
import { ramenKitchen } from '../../world/regions/ramen_kitchen/index';
import { shotengai } from '../../world/regions/shotengai';
import { HUMAN_IDLES } from '../human/idleLayer';
import type { HumanVariantId } from '../human/params';
import { traceToView, type TraceRun } from './aiTrace';
import { findCarrierLights } from './carrierLights';
import { Guard } from './guard';
import { GuardSystem } from './guards';
import { isHumanSpawn, type HumanSpawn } from './spawn';

/**
 * P2B-031 acceptance 1: the human idle layers (arms only) change nothing a guard perceives or decides. The fixtures are the
 * guards' inputs recorded in the real M02, M04 and M07 solution runs in the browser (`aitrace=1`, `NEZUMI_AI_TRACE`, see
 * `aiTrace.ts`): the rat and the escort as the guards saw them, the rat's light, every noise, every spawn. Each is replayed on
 * the region's real colliders and navmesh twice, idles on and idles off, and the whole guard snapshot (`GuardInfo`: state,
 * meter, gaze, body yaw, position, sight zone, look up, attack, beam ...) is compared step by step: the difference must be 0.
 * The night cook (M02, M07) and the bicycle officer (M04) are the mission guards; the shopkeeper is in no Chapter 1 mission
 * yet, so the M02 run is also replayed with him in the cook's place.
 */

const FIXTURES = path.join(__dirname, 'fixtures');
const REGIONS: Record<string, RegionModule> = { ramen_kitchen: ramenKitchen, shotengai };
const DT = 1 / 60;

interface Fixture {
  mission: string;
  ok: boolean;
  runs: TraceRun[];
}

function load(id: string): Fixture {
  return JSON.parse(zlib.gunzipSync(new Uint8Array(fs.readFileSync(path.join(FIXTURES, `aitrace_${id}.json.gz`)))).toString('utf8')) as Fixture;
}

const builtCache = new Map<string, BuiltRegion>();
async function region(id: string): Promise<BuiltRegion> {
  const hit = builtCache.get(id);
  if (hit) return hit;
  const mod = REGIONS[id];
  if (!mod) throw new Error(`no region module for ${id}`);
  const built = await mod.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  builtCache.set(id, built);
  return built;
}

interface Replay {
  /** Per guard id: one JSON line of its whole snapshot per step. */
  lines: Map<string, string[]>;
  /** Per guard id: the meter and state timelines. */
  meter: Map<string, number[]>;
  state: Map<string, string[]>;
  /** Per guard id: steps an idle act was showing, and which acts. */
  idleSteps: Map<string, number>;
  acts: Map<string, Set<string>>;
  archetypes: Map<string, string>;
}

/** Replays one recorded run; `swap` puts another human in every spawn (the shopkeeper in the cook's place). */
async function replay(run: TraceRun, idles: boolean, swap?: HumanVariantId): Promise<Replay> {
  HUMAN_IDLES.on = idles;
  const built = await region(run.region);
  const physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  const nav = buildHumanNav(navInputFromRegion({ navSources: built.navSources, colliders: built.colliders, groundY: built.groundY }) as NavInput) as HumanNav;
  built.root.updateMatrixWorld(true);
  physics.step();
  const bus = new EventBus<GameEvents>();
  const occluded = (from: Vec3Tuple, to: Vec3Tuple): boolean => {
    const d = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    if (d < 1e-4) return false;
    return physics.raycastWorld({ x: from[0], y: from[1], z: from[2] }, { x: (to[0] - from[0]) / d, y: (to[1] - from[1]) / d, z: (to[2] - from[2]) / d }, d - RAY_MARGIN, false) !== null;
  };
  const anchor = (name: string): { pos: Vec3Tuple; yaw: number } | null => {
    const a = built.anchors[name];
    if (!a) return null;
    return 'pos' in a ? { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw } : { pos: [a.x, a.y, a.z], yaw: 0 };
  };
  let cur = run.steps[0];
  const guards = new GuardSystem(
    bus,
    physics,
    nav,
    new THREE.Scene(),
    anchor,
    {
      player: () => traceToView(cur?.p),
      light: () => cur?.l ?? 0,
      occluded,
      masking: () => built.masking ?? [],
      searchSpots: () => run.searchSpots,
      addLight: () => () => {},
      escort: () => {
        const e = cur?.e;
        const v = traceToView(e);
        return v && e ? { ...v, id: run.escortId ?? 'kobu', light: e[7] } : null;
      },
    },
    findCarrierLights(built.root),
  );
  const out: Replay = { lines: new Map(), meter: new Map(), state: new Map(), idleSteps: new Map(), acts: new Map(), archetypes: new Map() };
  for (const st of run.steps) {
    cur = st;
    for (const s of st.s ?? []) {
      if (!isHumanSpawn(s)) continue;
      const spec: HumanSpawn = swap ? { ...s, archetype: swap } : s;
      guards.spawn(spec);
      out.archetypes.set(s.id, spec.archetype);
    }
    for (const id of st.r ?? []) guards.remove(id);
    for (const n of st.n ?? []) bus.emit('noise:emit', n);
    guards.step(st.dt ?? DT);
    physics.step();
    for (const g of guards.guards) {
      const id = g.spec.id;
      const info = g.info();
      if (!out.lines.has(id)) {
        out.lines.set(id, []);
        out.meter.set(id, []);
        out.state.set(id, []);
        out.idleSteps.set(id, 0);
        out.acts.set(id, new Set());
      }
      out.lines.get(id)?.push(JSON.stringify(info));
      out.meter.get(id)?.push(g.meter.value);
      out.state.get(id)?.push(g.state);
      const idle = g.actor.anim.idleAct;
      if (idle.act && idle.weight > 0) {
        out.idleSteps.set(id, (out.idleSteps.get(id) ?? 0) + 1);
        out.acts.get(id)?.add(idle.act);
      }
    }
  }
  guards.dispose();
  physics.dispose?.();
  HUMAN_IDLES.on = true;
  return out;
}

/** Largest absolute difference between two meter timelines (Infinity when their lengths differ). */
function maxDiff(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return Infinity;
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs((a[i] as number) - (b[i] as number)));
  return m;
}

/** Index of the first step whose snapshot differs, or -1. */
function firstMismatch(a: readonly string[], b: readonly string[]): number {
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return -1;
}

beforeAll(async () => {
  await initRapier();
  await initNav();
});
afterAll(() => {
  HUMAN_IDLES.on = true;
});

const CASES: Array<{ mission: string; guard: string; archetype: HumanVariantId; swap?: HumanVariantId }> = [
  { mission: 'M02', guard: 'cook', archetype: 'night_cook' },
  { mission: 'M04', guard: 'officer', archetype: 'officer' },
  { mission: 'M07', guard: 'cook', archetype: 'night_cook' },
  { mission: 'M02', guard: 'cook', archetype: 'shopkeeper', swap: 'shopkeeper' },
];

describe('P2B-031 idle layers never change perception (recorded solution runs, idles on vs off)', () => {
  for (const c of CASES) {
    it(`${c.mission} ${c.archetype}${c.swap ? ' (in the cook\'s place)' : ''}: meter and state timelines identical, max difference 0.0`, async () => {
      const fx = load(c.mission);
      expect(fx.ok).toBe(true);
      const runs = fx.runs.filter((r) => r.steps.some((s) => (s.s ?? []).length > 0));
      expect(runs.length).toBeGreaterThan(0);
      let checked = 0;
      for (const run of runs) {
        const on = await replay(run, true, c.swap);
        const off = await replay(run, false, c.swap);
        const ids = [...on.lines.keys()];
        expect(ids.sort()).toEqual([...off.lines.keys()].sort());
        for (const id of ids) {
          const mOn = on.meter.get(id) ?? [];
          const mOff = off.meter.get(id) ?? [];
          expect(mOn.length).toBeGreaterThan(0);
          expect(maxDiff(mOn, mOff)).toBe(0);
          expect(on.state.get(id)).toEqual(off.state.get(id));
          // The whole snapshot, step by step (gaze, body yaw, position, sight, look up, attack, beam ...).
          const i = firstMismatch(on.lines.get(id) ?? [], off.lines.get(id) ?? []);
          expect(i, i >= 0 ? `step ${i}: on ${on.lines.get(id)?.[i]} off ${off.lines.get(id)?.[i]}` : '').toBe(-1);
          if (id === c.guard) {
            checked++;
            if (process.env['IDLE_TRACE_LOG']) {
              // How close the replay comes to the browser run (states as recorded after each step).
              const rec = run.steps.map((st) => st.g?.find((g) => g[0] === id)?.[1]).filter((x): x is string => !!x);
              const rep = on.state.get(id) ?? [];
              let same = 0;
              for (let k = 0; k < Math.min(rec.length, rep.length); k++) if (rec[k] === rep[k]) same++;
              console.info(`${c.mission} ${c.archetype} ${run.region}: ${rep.length} steps, idle ${on.idleSteps.get(id)} steps (${[...(on.acts.get(id) ?? [])].join(',')}), states ${[...new Set(rep)].join(',')}, replay matches the run's state on ${((100 * same) / Math.max(1, rec.length)).toFixed(1)}% of steps`);
            }
            expect(on.archetypes.get(id)).toBe(c.archetype);
            // The comparison means something only if the idles really played in the "on" run (and never in the "off" one).
            expect(on.idleSteps.get(id) ?? 0).toBeGreaterThan(60);
            expect(off.idleSteps.get(id) ?? 0).toBe(0);
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
    }, 240000);
  }
});

describe('P2B-031 negative control: the comparison catches a 0.0001 rad gaze change while an idle plays', () => {
  it('M02 night cook: a gaze nudged by +0.0001 rad during idle acts makes the snapshots (and so the test above) differ', async () => {
    const fx = load('M02');
    const run = fx.runs.find((r) => r.steps.some((s) => (s.s ?? []).length > 0));
    expect(run).toBeDefined();
    if (!run) return;
    const proto = Guard.prototype as unknown as { gaze: (this: Guard) => number };
    const gaze = proto.gaze;
    // Only while an idle act shows, as a layer that leaked into the torso or the head would.
    proto.gaze = function (this: Guard): number {
      const idle = this.actor.anim.idleAct;
      return gaze.call(this) + (idle.act && idle.weight > 0 ? 1e-4 : 0);
    };
    let on: Replay;
    try {
      on = await replay(run, true);
    } finally {
      proto.gaze = gaze;
    }
    const off = await replay(run, false);
    const id = 'cook';
    expect(on.idleSteps.get(id) ?? 0).toBeGreaterThan(60);
    const i = firstMismatch(on.lines.get(id) ?? [], off.lines.get(id) ?? []);
    const dm = maxDiff(on.meter.get(id) ?? [], off.meter.get(id) ?? []);
    // Either the snapshot lines or the meter timeline must tell the runs apart (the real test asserts both are identical).
    expect(i >= 0 || dm > 0, `first mismatch ${i}, meter max difference ${dm}`).toBe(true);
  }, 240000);
});
