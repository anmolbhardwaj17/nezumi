import type { GameEvents, Vec3Tuple } from '../../core/events';
import type { GuardEnv, PlayerView } from './guard';
import type { ActorSpawn } from './spawn';
import type { Movement } from './tuning';

/**
 * P2B-031 (debug and tests only): a recording of everything the guards of one region were told, step by step, in a real run
 * (a mission solution in the browser, page param `aitrace=1`): the rat and the escort as their eyes saw them, the rat's light
 * level, every noise that was not a human's, and when each guard was spawned or removed. A headless test replays it on the
 * region's real colliders and navmesh (`src/actors/ai/idlePerception.test.ts`), once with the human idle layers on and once
 * off, and compares the perception timelines. The guards' own state and meter are kept too, to see how close a replay comes.
 */

export const MOVEMENTS: readonly Movement[] = ['still', 'sneak', 'walk', 'sprint'];

/** One target as the guards saw it: x, y, z, movement index, hidden 0/1, scale, reared 0/1 (escort: plus its light). */
export type TraceView = [number, number, number, number, number, number, number];
export type TraceEscort = [number, number, number, number, number, number, number, number];

export type TraceNoise = GameEvents['noise:emit'];

/** What happened between two guard steps, then the step itself. */
export interface TraceStep {
  /** Step length (s), when it is not 1/60. */
  dt?: number;
  /** The rat (null: no player). */
  p: TraceView | null;
  /** The rat's light level. */
  l: number;
  /** The escort (P2-029), when the region has one. */
  e?: TraceEscort | null;
  /** Noises (not from humans) heard before this step. */
  n?: TraceNoise[];
  /** Guards spawned (full spawn data) or removed (id) before this step. */
  s?: ActorSpawn[];
  r?: string[];
  /** After the step: each guard's id, state and meter (to 4 places), for reading a replay against the run. */
  g?: Array<[string, string, number]>;
}

export interface TraceRun {
  region: string;
  /** The search spots the region offered (hide spots and floor corners). */
  searchSpots: Array<{ pos: Vec3Tuple; kind: 'hide' | 'corner'; id?: string }>;
  /** The escort's id, once one was seen. */
  escortId?: string;
  steps: TraceStep[];
}

/** Switch and store for the page (`aitrace=1`), read with `region('aiTrace')`. */
export const AI_TRACE: { on: boolean; runs: TraceRun[] } = { on: false, runs: [] };

const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;

export function viewToTrace(v: PlayerView | null): TraceView | null {
  if (!v) return null;
  return [r4(v.pos[0]), r4(v.pos[1]), r4(v.pos[2]), Math.max(0, MOVEMENTS.indexOf(v.movement)), v.hidden ? 1 : 0, r4(v.scale), v.reared ? 1 : 0];
}

export function traceToView(t: TraceView | TraceEscort | null | undefined): PlayerView | null {
  if (!t) return null;
  return { pos: [t[0], t[1], t[2]], movement: MOVEMENTS[t[3]] ?? 'still', hidden: t[4] === 1, scale: t[5], reared: t[6] === 1 };
}

/** Records one guard system's inputs (made by `GuardSystem` when `AI_TRACE.on`). */
export class TraceRecorder {
  readonly run: TraceRun;
  private pending: Omit<TraceStep, 'p' | 'l'> = {};

  constructor(region: string, searchSpots: TraceRun['searchSpots']) {
    this.run = { region, searchSpots: searchSpots.map((s) => ({ pos: [...s.pos] as Vec3Tuple, kind: s.kind, ...(s.id ? { id: s.id } : {}) })), steps: [] };
    AI_TRACE.runs.push(this.run);
  }

  noise(e: TraceNoise): void {
    if ((e.source ?? '').startsWith('human:')) return;
    (this.pending.n ??= []).push({ ...e, pos: [e.pos[0], e.pos[1], e.pos[2]] });
  }

  spawn(spec: ActorSpawn): void {
    (this.pending.s ??= []).push(JSON.parse(JSON.stringify(spec)) as ActorSpawn);
  }

  remove(id: string): void {
    (this.pending.r ??= []).push(id);
  }

  /** Called at the start of a guard step: what the guards are about to be told. */
  step(dt: number, env: GuardEnv): TraceStep {
    const esc = env.escort?.() ?? null;
    const st: TraceStep = { ...this.pending, p: viewToTrace(env.player()), l: r4(env.light()) };
    if (Math.abs(dt - 1 / 60) > 1e-9) st.dt = dt;
    if (env.escort) {
      const v = viewToTrace(esc);
      st.e = v && esc ? [...v, r4(esc.light)] : null;
      if (esc) this.run.escortId = esc.id;
    }
    this.pending = {};
    this.run.steps.push(st);
    return st;
  }
}
