import { cutscene, face, gnaw, retry, shot, tilt, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { M30 } from '../m30/data';
import { nestToCable } from './m22Routes';
import { antennaToPlank, cableToRoofC } from './m27Routes';
import { catwalkToSign, legUp, mazeToDeep, mazeToLeg, onCatwalk, onSignTop, plankToEntry, tanksToMaze } from './m30Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
/** A mission event of `type` raised in the run. */
const raised = (type: string) => (w: World): boolean => w.events().some((e) => e.type === 'mission:event' && (e.data as { type?: string } | undefined)?.type === type);
/** The white cat hunts (his line said, he moves). */
const hunting = (w: World): boolean => {
  const s = w.shiro?.();
  return !!s && s.state !== 'idle';
};
/** The white cat crouched in the sign bay under the sign (the lure worked). */
const inBay = (w: World): boolean => {
  const s = w.shiro?.();
  return !!s && s.spot === 'm30_bay' && s.atSpot;
};

/**
 * Solution for M30 "White on the Rooftops" (input only; nothing here moves or places the rat, the cat or the crows). Beat 1:
 * Karasu's warning heard out at the nest; over the cable bridge after a gust (sneaking), roof C, the crossing board onto roof
 * D. Beat 2: the white cat north of the maze (a still while he speaks); down roof D's west side to the maze's west gap, a roll
 * away from him on each wiggle; a miss (or the gap) ends the phase and Karasu stoops at him. Beat 3: through the gap, under
 * the sheets into the north east cell's corner, still there until he gives Haru up. Beat 4: out of the maze, up the catwalk's
 * west leg, along the grating, up the sign's feed cable onto its top by the stay's clamp; the white cat comes back and runs
 * onto the catwalk into the sign bay; the stay gnawed through: the sign comes down on him. Beat 5: the finale CH3_end. No pellet
 * thrown (the optional). verify takes each objective's and checkpoint's still up to 8 s of mission clock late: the bot stands
 * still about 9 s after the ones whose next move changes the framing (P4-029), except in phase 1 and 2 where the cat is after it.
 */
export const M30_SOLUTION: Solution = {
  steps: [
    // Beat 1: Karasu's warning at the nest (the talk), the start's still while he talks.
    waitUntil('the talk objective', (w) => objective(M30.karasu)(w) || done(M30.karasu)(w), { timeout: 15 }),
    wait(1.0),
    // A look up over the dish to Karasu on its high rim (the camera only).
    tilt(-1.0),
    wait(0.8),
    shot('m30_beat1_karasu'),
    waitUntil("Karasu's warning heard out", done(M30.karasu), { timeout: 90 }),
    ...nestToCable(),
    shot('m30_beat1_cable'),
    ...cableToRoofC(),
    ...antennaToPlank(),
    ...plankToEntry(),
    waitUntil('on roof D (the crossing done)', done(M30.cross), { timeout: 6 }),

    // Beat 2: the white cat appears (held while he speaks); the checkpoint's still (cp_tanks) while he talks.
    waitUntil('the white cat north of the maze', raised('shiro_appears'), { timeout: 8 }),
    face('m30_shiro_appear'),
    wait(1.0),
    shot('m30_beat2_white_cat'),
    waitUntil('the hunt', hunting, { timeout: 25 }),
    ...tanksToMaze(done(M30.tanks)),
    waitUntil('phase 1 over', done(M30.tanks), { timeout: 6 }),

    // Beat 3: into the maze's north east cell, still until he gives Haru up.
    ...mazeToDeep(),
    face({ yaw: -Math.PI / 2 }),
    waitUntil('he loses Haru', done(M30.maze), { timeout: 60 }),
    shot('m30_beat3_maze'),
    wait(9),

    // Beat 4: out of the maze to the catwalk's leg, up onto the grating, along it and up the feed cable onto the sign.
    ...mazeToLeg(),
    waitUntil('phase 3 (cp_sign)', (w) => objective(M30.sign)(w) || done(M30.sign)(w), { timeout: 4 }),
    ...legUp(),
    waitUntil('on the catwalk', onCatwalk, { timeout: 4 }),
    shot('m30_beat4_catwalk'),
    ...catwalkToSign(),
    waitUntil('on the sign (the lure starts)', (w) => onSignTop(w) && (objective(M30.lure)(w) || done(M30.sign)(w)), { timeout: 6 }),
    waitUntil('the white cat under the sign', inBay, { timeout: 40 }),
    // He waits crouched in the bay under the sign; the clamp ahead (its Gnaw prompt).
    tilt(0.4),
    wait(1.0),
    shot('m30_beat4_lure'),
    retry([gnaw('neon_stay', { timeout: 8 }), waitUntil('the sign down on him (it settles, then the finale)', done(M30.lure), { timeout: 7 })], done(M30.lure), { tries: 3 }),

    // Beat 5: the Chapter 3 finale (P4-035, CH3_end), watched to its end with a still per shot while its line is up. It starts
    // once the sign has settled and Haru stands still. No step between: a cutscene playing when a step starts is watched to its
    // end. Its chapter cards come after the results (`cardsAfterResults`; m30_finale_skip and the transitions scenario).
    cutscene({
      start: 12,
      timeout: 240,
      shots: [
        { name: 'm30_cut_s1_trapped', shot: 'CH3_end_s1', after: 3.2 },
        { name: 'm30_cut_s2_pin', shot: 'CH3_end_s2', after: 1.8 },
        { name: 'm30_cut_s3_haru', shot: 'CH3_end_s3', after: 1.4 },
        { name: 'm30_cut_s4_shiro', shot: 'CH3_end_s4', after: 1.6 },
        { name: 'm30_cut_s5_message', shot: 'CH3_end_s5', after: 2.0 },
        { name: 'm30_cut_s6_walk', shot: 'CH3_end_s6', after: 3.5 },
        { name: 'm30_cut_s7_alone', shot: 'CH3_end_s7', after: 3.0 },
      ],
    }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 30 }),
  ],
};
