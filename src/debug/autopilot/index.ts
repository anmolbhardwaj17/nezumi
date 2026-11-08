import { SOLUTIONS } from '../../missions/solutions';
import type { MissionFacts } from '../../missions/runtime/mission';
import type { NezumiApi } from '../api';
import { cookBot, type CookBotResult } from './cook';
import { fightBot, type FightBotOptions, type FightBotResult } from './fightBot';
import { gonzoBot, runClock, type GonzoBotOptions, type GonzoBotResult } from './gonzoBot';
import { Pilot, type PilotDeps } from './runner';
import { shiroBot, type ShiroBotOptions, type ShiroBotResult } from './shiroBot';
import type { AutopilotDebug, AutopilotOptions, AutopilotResult } from './types';

export type { AutopilotDebug, AutopilotOptions, AutopilotResult, Solution, Step, World } from './types';
export * from './steps';

// moveMetrics is the read only movement probe (it records and summarises, it never changes the game).
// escort (P2-030) is the escort's read only snapshot: any `op` (spawn, stick, free, remove) is refused below.
// rivals (P3-014) is the Dobu-kai rivals' read only snapshot (where they are, their wind-up phase): any `op` is refused.
// cctv (P3-030) is the CCTV cameras' read only snapshot: only `{ id }` is passed on (its staging args never reach it).
// pupLine (P3-031) is the group escort's read only snapshot (where each pup is, its state, the counts): any `op` is refused.
// gadget and swing (P3-034) are the Thread-Line's and the swing's read only state (what the line aims at, the line held, the
// swing's angle and grip): never passed any argument (theirs stage the save's gadgets or hang the rat on a cord).
// crows (P4-006) is the crows' read only snapshot (lock, dive, spot, cooldown): any `op` (spawn, stage, reset ...) is refused.
// gusts (P4-027) is the wind gusts' read only state (each zone's phase and times, the push at the rat): never passed any
// argument (its `clock` and `seek` move the region clock).
// kitten (P4-029) is young Shiro's read only snapshot (state, place, gap): any `op` (spawn, place, seen, sleep ...) is refused.
// shiro (P4-028) is the hunting white cat's read only snapshot (state, place, ambush spot, the pounce): never passed any
// argument (its ops hunt, place, pose and plan him).
// tail (P4-031) is the tail meter's read only state (band, distance, time unseen, the tailed man's walk and look phase):
// never passed any argument (its `reset` op drops the meter). crowd (P4-031) is the pedestrians' read only snapshot (where
// each walks, his meter): any `op` (spawn, clear, stage) is refused.
// rafts (P5-010) is the floating rafts' read only snapshot (where each deck is, its path place, dwell, sink phase) and camp
// (P5-010) the Dobu-kai camp's (each rat's act, meter, a sentry's lamp phase): never passed any argument (rafts' `show` and
// `op: 'stage'`, camp's `spawn`, `flicker`, `meter` ops stage them).
// kobanStaff (P5-021) is the police station staff schedule's read only snapshot (each man's job, the next hall round: the 90 s
// rhythm a player learns by watching): never passed any argument (its `hold` and `clock` stage the schedule).
// ally (P5-024) is Ginko's read only snapshot (her state, order, pips, place) and marketCat (P5-024) the hired market cats'
// (state, place): never passed any argument (their ops spawn, order, distract, pin and ambush stage them).
// prisoners (P6-019) is the mass escort's read only snapshot (the same shape as pupLine): any `op` is refused.
// gasCycle (P6-017) is the gas chambers' read only snapshot (each chamber's phase and seconds left: the lamp a player reads):
// never passed any argument (its `seek`, `clock` and `hold` move the region clock).
// shiroFight (P6-034) is Shiro's fight snapshot (his act and tell, the brain's phase, retries and slams), tailHold (P6-034) the tail hold's
// (the window, the needle) and kurosawa (P6-034) the roof's hazards (the bolts gnawed): never passed any argument (their ops stage the fight,
// the hold and the hazards).
// catAnatomy (P6-062) is the cat anatomy probe: it poses its own model of a look (never a cat in the scene), so any argument is read only.
const READ_REGION = new Set(['anchorPos', 'cameraYaw', 'aiState', 'moveMetrics', 'escort', 'rivals', 'cctv', 'pupLine', 'prisoners', 'gadget', 'swing', 'crows', 'slide', 'gusts', 'kitten', 'shiro', 'tail', 'crowd', 'rafts', 'camp', 'kobanStaff', 'ally', 'marketCat', 'boss', 'gasCycle', 'catAnatomy', 'shiroFight', 'tailHold', 'kurosawa']);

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
      const op = (args as { op?: unknown } | undefined)?.op;
      if ((cmd === 'escort' || cmd === 'rivals' || cmd === 'pupLine' || cmd === 'prisoners' || cmd === 'crows' || cmd === 'kitten' || cmd === 'crowd') && op !== undefined && op !== 'info') throw new Error(`autopilot may not call region ${cmd} op ${String(op)}`);
      if (cmd === 'gadget' || cmd === 'swing' || cmd === 'slide' || cmd === 'gusts' || cmd === 'shiro' || cmd === 'tail' || cmd === 'rafts' || cmd === 'camp' || cmd === 'kobanStaff' || cmd === 'ally' || cmd === 'marketCat' || cmd === 'boss' || cmd === 'gasCycle' || cmd === 'shiroFight' || cmd === 'tailHold' || cmd === 'kurosawa') return d.region(cmd, {});
      if (cmd === 'cctv') {
        const id = (args as { id?: unknown } | undefined)?.id;
        return d.region(cmd, typeof id === 'string' ? { id } : {});
      }
      return d.region(cmd, args);
    },
    mission: (cmd) => {
      if (cmd !== 'state') throw new Error(`autopilot may not call mission command ${String(cmd)}`);
      return d.mission('state') as MissionFacts;
    },
    timeScale: (n) => d.timeScale(n),
    startMission: (id) => d.startMission(id),
    // P2-016: the cooking minigame's state is read only (the one ui command the bot may call); frames for its ticks.
    cooking: () => d.ui('cooking'),
    frames: (n) => d.frames(n),
    // P2B-011: the audio probe is read only.
    audio: (cmd) => {
      if (cmd !== 'state' && cmd !== 'log' && cmd !== 'meter') throw new Error(`autopilot may not call audio command ${String(cmd)}`);
      return d.audio(cmd);
    },
  };
}

/**
 * `debug.cook({grade})` (P2-016): the autopilot's cook step on the cooking minigame that is open (or opens within
 * `waitOpen` frames), through the same restricted debug view as a mission run.
 */
export async function runCookBot(debug: NezumiApi['debug'], grade: 'S' | 'A' | 'B' | 'C', o: { waitOpen?: number } = {}): Promise<CookBotResult> {
  const safe = makeSafeDebug(debug);
  return cookBot({ input: (a, v) => safe.input(a, v), cooking: () => safe.cooking?.(), frames: (n) => debug.frames(n) }, grade, { waitOpenFrames: o.waitOpen ?? 240 });
}

/**
 * `debug.fightBot(opts)` (P3-014): the input only fight bot against the Dobu-kai rivals in the current region, through the
 * same restricted debug view as a mission run (it reads their positions and wind-up phase, presses dodge and attack).
 * P5-106: its clock is this run's sim steps over 60 (`runClock`, as the boss bot's), not the page's sim time.
 */
export async function runFightBot(debug: NezumiApi['debug'], opts: FightBotOptions = {}): Promise<FightBotResult> {
  return fightBot(makeSafeDebug(debug), opts, (n: number) => debug.frames(n), runClock(() => debug.clock().steps));
}

/**
 * P5-028 `debug.gonzoBot(opts)`: the scripted boss bot plays one phase of Gonzo's fight (input only).
 * P5-104: its clock is the sim steps since this run started, over 60 (exact: an integer count), not the page's sim time. The
 * page's sim time is a float sum of 1/60 s steps, so `t - lastBite >= 0.3` came out a step early or late depending on how far
 * into the page the run started (an earlier fight, a slower boot under load): the same seed played a different fight.
 */
export async function runGonzoBot(debug: NezumiApi['debug'], opts: GonzoBotOptions): Promise<GonzoBotResult> {
  return gonzoBot(makeSafeDebug(debug), opts, (n: number) => debug.frames(n), runClock(() => debug.clock().steps));
}

/**
 * P6-034 `debug.shiroBot(opts)`: the scripted boss bot plays one phase of Shiro's fight on the Kurosawa roof (input only). Its clock is
 * the sim steps since this run started over 60 (`runClock`), the call's own frame is its first.
 */
export async function runShiroBot(debug: NezumiApi['debug'], opts: ShiroBotOptions): Promise<ShiroBotResult> {
  return shiroBot(makeSafeDebug(debug), opts, (n: number) => debug.frames(n), runClock(() => debug.clock().steps));
}

/** `debug.autopilot(id, opts)`: plays the mission's solution script and reports whether it completed. */
export async function runAutopilot(debug: NezumiApi['debug'], id: string, opts: AutopilotOptions = {}, deps?: PilotDeps): Promise<AutopilotResult> {
  const solution = SOLUTIONS[id];
  if (!solution) return { ok: false, ms: 0, reason: `no solution script for ${id}`, detections: 0 };
  // P5-044 negative control: `?pilotstall=<step>` makes the bot stand still for ever at that step (1 based).
  const stall = opts.stallAtStep ?? pageNumber('pilotstall');
  return new Pilot(makeSafeDebug(debug), { ...opts, ...(stall ? { stallAtStep: stall } : {}) }, deps ?? (debug.lockstep() ? lockstepDeps(debug) : undefined)).run(id, solution);
}

/** A positive whole number page parameter (debug pages only), or undefined. */
function pageNumber(name: string): number | undefined {
  try {
    const v = Number(new URLSearchParams(globalThis.location?.search ?? '').get(name));
    return Number.isInteger(v) && v > 0 ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Render frames a control tick of `ms` waits in lockstep (60 Hz frames, at least one). */
export function framesFor(ms: number): number {
  return Math.max(1, Math.round((ms * 60) / 1000));
}

/**
 * In lockstep (P2-093) the bot's control ticks wait whole render frames instead of wall ms, so it steers the same sim
 * steps on every run, also on a loaded page. Its timeouts stay on the mission clock and the wall clock as before.
 */
export function lockstepDeps(debug: Pick<NezumiApi['debug'], 'frames'>): PilotDeps {
  return { sleep: async (ms) => void (await debug.frames(framesFor(ms))), wall: () => performance.now() };
}
