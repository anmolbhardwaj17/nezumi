import { cutscene, face, goto, jump, retry, shot, squeak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { M16 } from '../m16/data';
import { acStackUp, callOn, drainToNest, facingEast, lead, lineAtLeast, men, menFar } from './m16Routes';
import { talkStills } from './talkStills';
import { CONNECTOR_WAIT } from './M02.solution';

/** The street end's curb (BA.curbX 24.0, 12 cm): the run up and the take off on the street, and the alley floor past it. */
const CURB_RUN: [number, number] = [24.45, 0.05];
const CURB_TAKEOFF: [number, number] = [24.25, 0.05];
const onAlleyFloor = (w: World): boolean => (w.pos()?.[1] ?? -1) > -0.03 && (w.pos()?.[0] ?? 99) < 24.0 && w.state().player?.mode === 'ground';

/** The hidden wedge on AC1's top (M16's `cheese_ac1`): the AC stack's first top, on the way up. */
const CHEESE_AC1: [number, number] = [1.5, -1.33];
const ENDING: readonly string[] = [M16.end, M16.flood];
const endTalk = (w: World): boolean => ENDING.includes(w.mission().objective?.id ?? '') || w.mission().status === 'complete';
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;

/** Both men are in the alley ahead of the rat (west of it, 4 m or more), not walking back out toward it. */
const bothIn = (w: World): boolean => {
  const m = men(w);
  const rx = w.pos()?.[0] ?? 0;
  return m.length === 2 && m.every((g) => g.pos[0] < rx - 4 && !facingEast(g));
};
/** Both men are out past the stairs on their way back to the van (east of x), facing it, or at the van. */
const bothOut = (east: number) => (w: World): boolean => {
  const m = men(w);
  return m.length === 2 && m.every((g) => g.pos[0] > east && (facingEast(g) || g.pos[0] > 22.5));
};

/**
 * Solution for M16 "White Vans" (input only; nothing here moves or places the rat). The men walk in from the middle of the
 * alley, kneel at their bait spots, walk back out to the van and stand there before the next lap (`m16/data.ts`).
 * Beat 1: a hop up the curb, a run behind their backs up the middle of the alley past the nests to the wall under the stairs'
 * landing, still there while they walk back out past it. Beat 2: a squeak between the stairs and the trash bags calls the
 * three nests round it; the line west to the AC stack, where the pups wait on the floor while Haru climbs it (back alley route
 * A's first legs: AC1, its wedge, AC2), looks down the alley at the men by the van and squeaks from AC2 for the gas meters'
 * pup; down off AC2 and back to the line. Beat 3: the line east to the drain while the men stand at the van. Beat 4: down the
 * drain, out of the den's trench, through the drawer slot, past the nest and back onto it. About 185 s of mission clock.
 */
export const M16_SOLUTION: Solution = {
  steps: [
    // Beat 1: the street end, the van behind; in behind the men.
    waitUntil('the alley objective', objective(M16.alley), { timeout: 10 }),
    wait(1.0),
    shot('m16_beat1_street'),
    waitUntil('both men walking in', bothIn, { timeout: 30 }),
    // Up the curb from the street (12 cm: a hop).
    retry([goto(CURB_RUN, { tol: 0.06, timeout: 8 }), face({ yaw: -Math.PI / 2 }), jump({ takeoff: CURB_TAKEOFF, toward: [23.6, 0.05], hold: 0.12 }), waitUntil('up on the alley floor', onAlleyFloor, { timeout: 3 })], onAlleyFloor, { tries: 3 }),
    // A run up the middle behind their backs (they walk in: their cones point away), past the nests, a walk the last bit.
    goto([18.5, -0.1], { tol: 0.2, timeout: 20, mode: 'sprint' }),
    shot('m16_beat1_alley'),
    goto([15.0, -0.25], { tol: 0.2, timeout: 20, mode: 'sprint' }),
    // In under the stairs' landing between its two posts (x 11.63 and 12.77 at z 0.79).
    goto([12.25, 0.4], { tol: 0.12, timeout: 20 }),
    // Under the stairs while they walk back out past it.
    goto([11.95, 1.27], { tol: 0.08, timeout: 10 }),
    face({ yaw: -Math.PI / 2 }),
    shot('m16_beat1_stairs'),
    waitUntil('both men out past the stairs', bothOut(16), { timeout: 60 }),

    // Beat 2: the three nests round the stairs, then the meters' nest.
    waitUntil('the gather objective', objective(M16.gather), { timeout: 10 }),
    goto([12.05, 0.55], { tol: 0.1, timeout: 10 }),
    // West behind their backs; a squeak between the stairs and the trash bags calls the three nests round it.
    // (At x 9.6 the gas meters' nest is out of earshot, 6.3 m: that pup is called from the AC stack.)
    goto([9.6, 0.05], { tol: 0.1, timeout: 15 }),
    waitUntil('the men far enough not to hear', menFar(), { timeout: 30 }),
    squeak(),
    waitUntil('three pups in the line', lineAtLeast(3), { timeout: 12 }),
    wait(1.2),
    shot('m16_beat2_line'),
    ...lead([[7.2, -0.15], [5.2, -0.4], [3.2, -0.4]]),
    // Up the AC stack (route A's first legs) while the pups wait on the floor (they cannot climb): the wedge on AC1, a look
    // down the alley from AC2 at the men by the van, a squeak from up there for the gas meters' pup; down again to the line.
    ...acStackUp(CHEESE_AC1, [
      wait(0.6),
      shot('m16_beat2_scout'),
      waitUntil('the men far enough not to hear', menFar(), { timeout: 30 }),
      squeak(),
      waitUntil('the fourth pup out of its nest', (w) => w.pups()?.counts.home === 0, { timeout: 6 }),
    ]),
    ...lead([[2.4, -0.4]]),
    waitUntil('all four in the line', (w) => lineAtLeast(4)(w) || w.mission().done.includes(M16.gather), { timeout: 12 }),
    wait(0.8),
    shot('m16_beat2_four'),

    // Beat 3: back east to the drain with the line.
    waitUntil('the drain objective', objective(M16.drain), { timeout: 10 }),
    ...lead([[4.4, -0.35], [6.4, -0.3], [8.0, -0.1]]),
    shot('m16_beat3_line'),
    ...lead([[9.8, -0.25], [11.2, -0.55]]),
    shot('m16_beat3_drain'),
    ...lead([[12.3, -0.8]], { tol: 0.1 }),
    waitUntil('the drain open', (w) => w.mission().done.includes(M16.drain), { timeout: 20 }),
    ...lead([[12.5, -1.08]], { tol: 0.08 }),
    // P5-044: the den is built while the mission clock runs at time scale 4 (a loaded machine took up to 15 s of it): the
    // region waits use CONNECTOR_WAIT, as the connector trips do (P5-039).
    waitUntil('down the drain', (w) => w.region() === 'den', { timeout: CONNECTOR_WAIT }),

    // Beat 4: the den, home to the nest.
    waitUntil('the den', (w) => w.region() === 'den', { timeout: CONNECTOR_WAIT }),
    waitUntil('the home objective', objective(M16.home), { timeout: 10 }),
    wait(0.6),
    shot('m16_beat4_den'),
    squeak(),
    ...drainToNest(),
    // At the nest: a pup that sat down behind the slot is called on until every one is close.
    retry([callOn(), waitUntil('the end talk', endTalk, { timeout: 3 })], endTalk, { tries: 6 }),
    shot('m16_beat4_home'),
    // P4-084: a still per line of the home talk (the talk two-shot frames Haru and Kobu, then Ginko). Done during the last line,
    // so the den scene below still starts after this step.
    ...talkStills('m16', 'M16_end_final', 4),
    // P3-032: after the home talk, the den scene (M16_flood), watched to its end with a still per shot while a line is up.
    // No step between: a cutscene playing when a step starts is watched to its end before that step.
    cutscene({
      start: 40,
      timeout: 240,
      shots: [
        { name: 'm16_cut_s1_pups', shot: 'M16_flood_s1', after: 2.2 },
        { name: 'm16_cut_s2_beside', shot: 'M16_flood_s2', after: 3.6 },
        { name: 'm16_cut_s3_tetsu', shot: 'M16_flood_s3', after: 2.4 },
        { name: 'm16_cut_s4_choose', shot: 'M16_flood_s4', after: 4.6 },
        { name: 'm16_cut_s5_count', shot: 'M16_flood_s5', after: 2.4 },
        { name: 'm16_cut_s6_miso', shot: 'M16_flood_s6', after: 2.0 },
      ],
    }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
