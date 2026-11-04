import { bossFight, cutscene, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { BotProfile } from '../../debug/autopilot/gonzoBot';
import type { Solution, World } from '../../debug/autopilot/types';
import { M40 } from '../m40/data';
import { botArena, walkIn } from './m40Routes';

/**
 * The boss bot's profile for the run: skilled by default; the m40_novice scenario asks for the novice
 * (`window.__m40Profile = 'novice'`, or `?m40profile=novice`). A choice of the run, never game state.
 */
export const m40Profile = (): BotProfile => {
  const ok = (v: unknown): v is BotProfile => v === 'exact' || v === 'skilled' || v === 'average' || v === 'novice' || v === 'helpless';
  const g = (globalThis as { __m40Profile?: unknown }).__m40Profile;
  if (ok(g)) return g;
  try {
    const q = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('m40profile');
    return ok(q) ? q : 'skilled';
  } catch {
    return 'skilled';
  }
};

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
/** The novice stops at its 8th knock out (the m40_novice scenario reads how far it got); the others play to the end. */
const KNOCKOUTS = (): number | undefined => (m40Profile() === 'novice' ? 8 : undefined);

/**
 * Solution for M40 "King of the Gutter" (input only: nothing here moves Haru, Gonzo or the grunts). The walk in is route A's
 * first leg (`m40Routes.walkIn`: the walkway north past the east stand, down the north east ramp to arena_face). The fight is
 * the boss bot (`bossFight`, `gonzoBot.ts`): it reads Gonzo, the grunts and the arena as a player sees them and presses the
 * stick, sprint, dodge, attack, block and interact; it takes valve A by the walkway in phase 2 and valve B in phase 3 the way
 * the routes go round. A still at each phase start (the roar, the flood), then the finale cutscene CH4_end. About 3 minutes
 * of mission clock with the skilled bot.
 */
export const M40_SOLUTION: Solution = {
  steps: [
    waitUntil('the walk in', (w) => objective(M40.enter)(w) || done(M40.enter)(w), { timeout: 20 }),
    wait(1.0),
    shot('m40_beat1_start'),
    ...walkIn(),
    waitUntil('facing Gonzo', done(M40.enter), { timeout: 20 }),
    // His entrance (the brain's 1.2 s enter, his taunt): Haru and Gonzo face to face.
    waitUntil('the fight on', objective(M40.phase1), { timeout: 10 }),
    wait(0.3),
    shot('m40_beat2_face'),
    bossFight({ arena: botArena(), profile: m40Profile, stopAt: 2, timeout: 420 }),
    // Phase 2: the roar calls the grunts to the ramp tops.
    shot('m40_beat3_roar'),
    bossFight({ arena: botArena(), profile: m40Profile, stopAt: 3, timeout: 420 }),
    // Phase 3: the flood rises.
    shot('m40_beat4_flood'),
    bossFight({ arena: botArena(), profile: m40Profile, timeout: 420, maxKnockouts: KNOCKOUTS }),
    shot('m40_beat4_slam'),
    // P5-034: the Chapter 4 finale CH4_end, watched to its end with a still per shot while its line is up (its cards come
    // after the results: m40_finale_skip and the transitions scenario). No step before it: it starts once the slam has
    // settled and Haru stands still (`start` waits for it), and a cutscene already playing when a step starts is waited out
    // with no stills.
    cutscene({
      start: 25,
      timeout: 120,
      shots: [
        { name: 'm40_cut_s1_down', shot: 'CH4_end_s1', after: 3.2 },
        { name: 'm40_cut_s2_haru', shot: 'CH4_end_s2', after: 2.0 },
        { name: 'm40_cut_s3_reveal', shot: 'CH4_end_s3', after: 3.0 },
        { name: 'm40_cut_s4_paid', shot: 'CH4_end_s4', after: 2.0 },
        { name: 'm40_cut_s5_bell', shot: 'CH4_end_s5', after: 4.6 },
        { name: 'm40_cut_s6_quiet', shot: 'CH4_end_s6', after: 3.5 },
        { name: 'm40_cut_s7_held', shot: 'CH4_end_s7', after: 7.0 },
      ],
    }),
    waitUntil('the mission complete', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
