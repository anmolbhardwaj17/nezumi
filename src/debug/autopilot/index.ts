import { SOLUTIONS } from '../../missions/solutions';
import type { MissionFacts } from '../../missions/runtime/mission';
import type { NezumiApi } from '../api';
import { Pilot, type PilotDeps } from './runner';
import type { AutopilotDebug, AutopilotOptions, AutopilotResult } from './types';

export type { AutopilotDebug, AutopilotOptions, AutopilotResult, Solution, Step, World } from './types';
export * from './steps';

// moveMetrics is the read only movement probe (it records and summarises, it never changes the game).
const READ_REGION = new Set(['anchorPos', 'cameraYaw', 'aiState', 'moveMetrics']);

/**
 * Hands the autopilot a restricted view of the debug API: the real input action layer plus read only state.
 * The generic `region` and `mission` command channels are whitelisted at runtime (a typo or a later edit cannot reach
 * respawn, cameraPlace, forced objectives or restarts through them).
 */
export function makeSafeDebug(d: NezumiApi['debug']): AutopilotDebug {
  return {
    input: (a, v) => d.input(a, v),
    state: () => d.state(),
    events: () => d.events(),
    region: (cmd, args) => {
      if (!READ_REGION.has(cmd)) throw new Error(`autopilot may not call region command ${cmd}`);
      return d.region(cmd, args);
    },
    mission: (cmd) => {
      if (cmd !== 'state') throw new Error(`autopilot may not call mission command ${String(cmd)}`);
      return d.mission('state') as MissionFacts;
    },
    timeScale: (n) => d.timeScale(n),
    startMission: (id) => d.startMission(id),
  };
}

/** `debug.autopilot(id, opts)`: plays the mission's solution script and reports whether it completed. */
export async function runAutopilot(debug: NezumiApi['debug'], id: string, opts: AutopilotOptions = {}, deps?: PilotDeps): Promise<AutopilotResult> {
  const solution = SOLUTIONS[id];
  if (!solution) return { ok: false, ms: 0, reason: `no solution script for ${id}`, detections: 0 };
  return new Pilot(makeSafeDebug(debug), opts, deps).run(id, solution);
}
