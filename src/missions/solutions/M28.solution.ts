import { cutscene, face, goto, interact, retry, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { DRAIN, LAST_PUP_AT, M28 } from '../m28/data';
import { carryingPup, chestDownEast, chestFromWater, daisDown, NEST_PUP, overChestEast, overChestWest, pantryDown, pantryUp, setDown, SHELF_PUP, shelfPupFront, shelvesEast, shelvesWest, STALL_PUP, westToDais } from './m28Routes';

type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
/** The drain's current threw him back (the script's `drain_current`; a player sees and hears it) or the beat is over. */
const tried = (w: World): boolean => done(M28.drain)(w) || w.events().some((e) => e.type === 'mission:event' && (e.data as { type?: string } | undefined)?.type === 'drain_current');

/** A pup taken from in front of it (the Take prompt is "Pick up pup"), facing it from `front`. */
const takePup = (front: P, at: P): Step =>
  retry([goto(front, { tol: 0.05, timeout: 30 }), face(at), interact({ at, timeout: 6 }), waitUntil('the pup in the mouth', carryingPup, { timeout: 2 })], carryingPup, { tries: 4 });

/**
 * Stands still on the dais after a pup is set down: verify takes the objective still up to 2 s of wall clock after the event
 * (8 s of mission clock at time scale 4), so the bot is still on the dais in front of the shrine for it (the clock allows it).
 */
const holdForStill = (s: number): Step => wait(s);
const STILL = 5;

/**
 * Solution for M28 "Flood Night" (input only; nothing here moves or places the rat). The flood clock runs 4:30 from the start.
 * Beat 1 and 2: the pup in the spare nest by the start, carried up the shrine board onto the dais and set down; then over the
 * matchbox chest on the flood boards to the pup on Miso's stall, back over the chest and up to the dais; then over the chest,
 * up the pantry board and along the jar shelves (the pantry shelf run, high and dry) to the pup on the third shelf, back the
 * same way and up to the dais.
 * Beat 3: over the chest into the water and swimming south down the drain basin into the drain's current toward the kitten's
 * cry: thrown back; the van's light through the grate.
 * Beat 4: the last pup swept into the water by the drain: taken from the water, swum back to the chest's board, over it and up
 * to the dais. The end talk (the flood scene's stand-in) to the results.
 */
export const M28_SOLUTION: Solution = {
  steps: [
    // Beat 1: the flashback card is over, the water starts to rise on the clock.
    waitUntil('the first pup objective', objective(M28.pup1), { timeout: 20 }),
    wait(1.0),
    shot('m28_beat1_start'),

    // Beat 2, the first pup: in the spare nest by the start, round the chest board's foot to the shrine board.
    takePup([NEST_PUP[0], NEST_PUP[1] - 0.24], NEST_PUP),
    shot('m28_beat2_pickup'),
    goto([-1.92, 1.3], { tol: 0.1, timeout: 20 }),
    ...westToDais(),
    shot('m28_beat2_dais'),
    ...setDown(),
    waitUntil('the first pup saved', done(M28.pup1), { timeout: 4 }),
    holdForStill(STILL),

    // The second: on Miso's stall in the middle room, over the chest both ways.
    ...daisDown(),
    ...overChestEast(),
    takePup([STALL_PUP[0], STALL_PUP[1] - 0.24], STALL_PUP),
    ...overChestWest(),
    shot('m28_beat2_chest_swim'),
    ...westToDais(),
    ...setDown(),
    waitUntil('the second pup saved', done(M28.pup2), { timeout: 4 }),
    holdForStill(STILL),

    // The third: up on the first jar shelf over the drain, the pantry shelf run there and back.
    ...daisDown(),
    ...overChestEast(),
    ...pantryUp(),
    ...shelvesEast(),
    takePup(shelfPupFront, SHELF_PUP),
    shot('m28_beat2_shelf'),
    ...shelvesWest(),
    ...pantryDown(),
    ...overChestWest(),
    ...westToDais(),
    ...setDown(),
    waitUntil('the third pup saved', done(M28.pup3), { timeout: 4 }),
    holdForStill(STILL),

    // Beat 3: the kitten's cry, over the chest and down the basin into the drain's current; thrown back; the van.
    ...daisDown(),
    ...overChestEast(),
    goto([0.62, 1.2], { tol: 0.12, timeout: 20 }),
    shot('m28_beat3_drain'),
    retry([goto([DRAIN.at[0], DRAIN.at[2] + 0.2], { tol: 0.05, timeout: 8, until: tried })], tried, { tries: 6 }),
    shot('m28_beat3_current'),
    // Out of the water onto the chest while the van pulls up (the swim stamina never refills in the water).
    ...chestFromWater(),
    waitUntil('the van and the last pup', (w) => objective(M28.last)(w) || done(M28.last)(w), { timeout: 30 }),

    // Beat 4: the last pup in the water by the drain, back over the chest to the dais.
    shot('m28_beat4_last_pup'),
    ...chestDownEast(),
    takePup([LAST_PUP_AT[0] - 0.2, LAST_PUP_AT[2] - 0.04], [LAST_PUP_AT[0], LAST_PUP_AT[2]]),
    ...overChestWest(),
    ...westToDais(),
    ...setDown(),
    waitUntil('the last pup saved', (w) => done(M28.last)(w), { timeout: 4 }),
    shot('m28_beat4_saved'),
    // P4-033: the flood scene (M28_flood) once he stands still on the dais, watched to its end with a still per shot. No step
    // between: a cutscene playing when a step starts is watched to its end before that step.
    cutscene({
      start: 40,
      timeout: 240,
      shots: [
        { name: 'm28_cut_s1_grate', shot: 'M28_flood_s1', after: 2.2 },
        { name: 'm28_cut_s2_van', shot: 'M28_flood_s2', after: 2.6 },
        { name: 'm28_cut_s3_basket', shot: 'M28_flood_s3', after: 3.0 },
        { name: 'm28_cut_s4_bell', shot: 'M28_flood_s4', after: 1.5 },
        { name: 'm28_cut_s5_leave', shot: 'M28_flood_s5', after: 3.2 },
        { name: 'm28_cut_s6_dais', shot: 'M28_flood_s6', after: 2.6 },
        { name: 'm28_cut_s7_wide', shot: 'M28_flood_s7', after: 3.0 },
      ],
    }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
