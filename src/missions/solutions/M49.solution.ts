import { cutscene, shiroFight, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { BotProfile } from '../../debug/autopilot/gonzoBot';
import type { Solution, World } from '../../debug/autopilot/types';
import { M49 } from '../m49/data';

/**
 * The boss bot's profile for the run: skilled by default; the m49_novice scenario asks for the novice
 * (`window.__m49Profile = 'novice'`, or `?m49profile=novice`). A choice of the run, never game state.
 */
export const m49Profile = (): BotProfile => {
  const ok = (v: unknown): v is BotProfile => v === 'exact' || v === 'skilled' || v === 'average' || v === 'novice' || v === 'helpless';
  const g = (globalThis as { __m49Profile?: unknown }).__m49Profile;
  if (ok(g)) return g;
  try {
    const q = new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('m49profile');
    return ok(q) ? q : 'skilled';
  } catch {
    return 'skilled';
  }
};

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
/** The novice stops at its 8th knock out (the m49_novice scenario reads how far it got); the others play to the end. */
const KNOCKOUTS = (): number | undefined => (m49Profile() === 'novice' ? 8 : undefined);

/**
 * Solution for M49 "White Cat, Red Neon" (input only: nothing here moves Haru, Shiro or Tetsu). The opening cutscene (M49_climb: Tetsu climbs, Haru
 * follows) plays out with a still at Tetsu's line. The fight is the Shiro boss bot (`shiroFight`, `shiroBot.ts`): it reads Shiro, the roof's bolts and the tail
 * hold as a player sees them and presses the stick, sprint, sneak, dodge, attack, gnaw, squeak and gadget. Phase 1 it squeaks him off
 * Tetsu and rolls him into the tank's legs; phase 2 it takes the kurosawa_hq route A, "the tank ladder" (a sneak south of the skylight
 * to roof_tank, the ladder, the gallery, the lagged feed pipe down onto the catwalk), and gnaws the three bolts; phase 3 it throws the
 * Thread-Line in the window and holds the needle in the band. A still at each phase start, then the rescue cutscene M49_rescue plays
 * out (never skipped: the skip is the m49_cut_skip scenario). About 4 minutes of mission clock with the skilled bot.
 */
export const M49_SOLUTION: Solution = {
  steps: [
    waitUntil('the opening cutscene', (w) => objective(M49.climb)(w) || done(M49.climb)(w), { timeout: 20 }),
    // The opening cutscene: the still at Tetsu's line (M49_climb_s2), then it plays out to the fight.
    cutscene({ start: 20, timeout: 150, shots: [{ name: 'm49_beat1_start', shot: 'M49_climb_s2', after: 2.4 }] }),
    waitUntil('the opening over', done(M49.climb), { timeout: 60 }),
    // Shiro's entrance (the brain's enter, his taunt): the fight is on.
    waitUntil('the fight on', objective(M49.phase1), { timeout: 15 }),
    wait(0.3),
    shot('m49_beat2_face'),
    shiroFight({ profile: m49Profile, timeout: 300, maxKnockouts: KNOCKOUTS }),
    // Phase 2: the wind rises.
    shot('m49_beat3_wind'),
    shiroFight({ profile: m49Profile, timeout: 300, maxKnockouts: KNOCKOUTS }),
    // Phase 3: the slip. The still is taken once the hold has begun (the window's camera frames Shiro alone).
    shiroFight({ profile: m49Profile, still: { name: 'm49_beat4_slip', when: 'hold' }, toEnd: true, timeout: 200, maxKnockouts: KNOCKOUTS }),
    // The rescue cutscene follows straight after phase 3 (no step before it).
    waitUntil('the rescue', (w) => objective(M49.end)(w) || w.mission().status === 'complete', { timeout: 30 }),
    waitUntil('the mission complete', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
