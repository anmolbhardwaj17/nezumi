import { cutscene, goto, interact, shot, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { CUT_AFTER_LINE, DEN_ID, M50, ROOFS_ID } from '../m50/data';
import { CONNECTOR_WAIT } from './M02.solution';
import { arcadeEast, denkiToFuton, DENKI_AT, futonToStairFoot, KOBU_AT, ladderToDenki, NEST, nestApproach, norenToUmbrella, stairToNest, toKobu, walkwayRoute, windowCheese } from './m50Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';

/** How many hidden wedges the bot takes: all by default; the m50_two_cheese scenario asks for two (`window.__m50Cheese = 2`, or `?m50cheese=2`). A choice of the run, never game state. */
export const m50Wedges = (): number => {
  const ok = (v: unknown): v is number => v === 2 || v === 3;
  const g = (globalThis as { __m50Cheese?: unknown }).__m50Cheese;
  if (ok(g)) return g;
  try {
    const q = Number(new URLSearchParams((globalThis as { location?: { search?: string } }).location?.search ?? '').get('m50cheese'));
    return ok(q) ? q : 3;
  } catch {
    return 3;
  }
};

const talkStep = (name: string, at: [number, number], id: string, stills: Step[] = []): Step[] => [
  // The prompt waits for lines on screen (the opening, a cheese): a player waits the same way.
  interact({ at, timeout: 45 }),
  ...stills,
  waitUntil(`${name} heard out`, done(id), { timeout: 60 }),
];

/**
 * Solution for M50 "Oath of the Gutter" (input only: nothing here moves Haru, the crew or the cameos). The bot takes the arcade's
 * named route E "roof walkway" and the rooftops' named route A "laundry lines and parapet pipes", and all three hidden wedges (the
 * umbrella stand, the parlour's window, the futon) unless the m50_two_cheese scenario skips the futon. The den ceremony plays out
 * to the results (a still per shot, P6-040). About 6 minutes of mission clock.
 */
export const M50_SOLUTION: Solution = {
  steps: [
    waitUntil('the first step', objective(M50.kobu), { timeout: 20 }),
    wait(1.2),
    shot('m50_beat1_start'),
    ...norenToUmbrella(),
    wait(1.0),
    shot('m50_beat1_puddles'),
    ...toKobu(),
    ...talkStep('Kobu', KOBU_AT, M50.kobu, [wait(1.0), shot('m50_beat2_kobu')]),
    waitUntil('the arcade step', objective(M50.arcade), { timeout: 6 }),
    ...arcadeEast(),
    wait(0.5),
    shot('m50_beat2_arcade'),
    ...windowCheese(),
    ...walkwayRoute(),
    waitUntil('up on the roofs', (w) => w.region() === ROOFS_ID && w.state().player?.grounded === true, { timeout: CONNECTOR_WAIT }),
    wait(2.0),
    shot('m50_beat3_roofs'),
    ...ladderToDenki(),
    ...talkStep('Denki', DENKI_AT, M50.denki, [wait(1.0), shot('m50_beat3_denki')]),
    when(() => m50Wedges() >= 3, [...denkiToFuton()]),
    ...futonToStairFoot(),
    ...stairToNest(),
    ...nestApproach(),
    // P7-191: the Karasu talk is the M50_karasu cutscene: a still per shot.
    ...talkStep('Karasu', NEST, M50.nest, [
      cutscene({
        start: 10,
        timeout: 60,
        shots: [
          { name: 'm50_beat4_karasu', shot: 'M50_karasu_s1', after: 1.5 },
          { name: 'm50_karasu_s2', shot: 'M50_karasu_s2', after: 1.2 },
          { name: 'm50_karasu_s3', shot: 'M50_karasu_s3', after: 1.5 },
          { name: 'm50_karasu_s4', shot: 'M50_karasu_s4', after: 1.2 },
        ],
      }),
    ]),
    // The way home: Haru's line, a beat of quiet and the cut (the load covers it).
    waitUntil('the den', (w) => w.region() === DEN_ID && w.state().player?.grounded === true, { timeout: CONNECTOR_WAIT }),
    wait(CUT_AFTER_LINE + 0.5),
    shot('m50_beat5_den'),
    goto('tetsu_mat', { tol: 0.1, timeout: 20, until: done(M50.mat) }),
    // P6-040: the den ceremony CH5_end, watched to its end with a still per shot while its line is up (the skip is the
    // ending_credits scenario's). After the results the verify run plays the cards, the credits, the closing card and the
    // post game den (MISSION_EPILOGUE in verify.mjs, harness/verify/scripts/ending_credits.js).
    cutscene({
      start: 25,
      timeout: 240,
      shots: [
        { name: 'm50_cut_s1_m', shot: 'CH5_end_s1', after: 3.5 },
        { name: 'm50_cut_s2_m', shot: 'CH5_end_s2', after: 3.0 },
        { name: 'm50_cut_s3_m', shot: 'CH5_end_s3', after: 3.0 },
        { name: 'm50_cut_s4_m', shot: 'CH5_end_s4', after: 4.0 },
        // P7-169: the haori in the air between Tetsu and Ginko (the pass runs 0.9 s to 2.7 s into the shot).
        { name: 'm50_cut_haori_m', shot: 'CH5_end_haori', after: 1.9 },
        { name: 'm50_cut_s5_m', shot: 'CH5_end_s5', after: 3.0 },
        { name: 'm50_cut_s6_m', shot: 'CH5_end_s6', after: 4.0 },
      ],
    }),
    waitUntil('the mission complete', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
