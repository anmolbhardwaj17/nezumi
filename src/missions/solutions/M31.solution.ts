import { face, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { M31 } from '../m31/data';
import { atOutro, outroStills } from './talkStills';
import { ferryOff, quayToGrate, quayToStash, rideFerry, rideNorth, stashToCanal, swimHome, takeEel, takeMessage, toJunkGate, tunnelToQuay } from './m31Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const z = (w: World): number => w.pos()?.[2] ?? 0;

/**
 * Solution for M31 "Into the Drowned Quarter" (input only; nothing here moves or places the rat, the rafts or the camp). Route
 * A of the storm drains' part 1 ("swim and raft", reachLayout.ts).
 * Beat 1: from the entrance grate round the chamber's ring ledge to the junk gate, the squeeze under the junk wall, up the
 * tunnel to the south quay; the hop onto the ferry (a crate lid) when it waits there; the ride up the canal (the parapet hides
 * it from the camp); the hop off onto the north quay (cp_raft).
 * Beat 2: on the north quay until the patrol pair walks away south down the bank, then sneaking west behind tower_b to the
 * stash alcove under the tin awning.
 * Beat 3 and 4: the message off the red tin, the eel scrap off the crate lid.
 * Beat 5: back east to the canal's head, into the 0.8 m/s current and down it to the south quay (with it: fast), the tunnel,
 * the squeeze back, the ring ledge, the grate; Ginko's end talk. Never seen (the optional). About 4 to 6 minutes of mission
 * clock. verify takes each objective's and checkpoint's still up to 8 s of mission clock late: the bot stands still about 9 s
 * after the ones whose next move changes the framing.
 */
export const M31_SOLUTION: Solution = {
  steps: [
    // Beat 1: the landing under the grate, Ginko's opening (the Chapter 4 card is over).
    waitUntil('the gate objective', objective(M31.gate), { timeout: 20 }),
    wait(1.0),
    shot('m31_beat1_start'),
    ...toJunkGate(),
    ...tunnelToQuay(),
    waitUntil('the canal objective', (w) => objective(M31.canal)(w) || done(M31.canal)(w), { timeout: 6 }),
    // The objective's still at the quay (the bot stands until the ferry comes).
    wait(9),
    shot('m31_beat1_quay'),
    ...rideFerry(),
    wait(1.0),
    shot('m31_beat1_raft'),
    waitUntil('past tower_a on the ferry', (w) => z(w) < -8.6, { timeout: 60 }),
    shot('m31_beat1_ride'),
    ...rideNorth(),
    ...ferryOff(),
    // A look west along the quay at the camp's north end and the stash's lamp (the camera only) for the checkpoint's still.
    face('stash'),
    waitUntil('the canal done', done(M31.canal), { timeout: 4 }),
    wait(9),

    // Beat 2: the camp's north end, the patrol's backs, the stash.
    shot('m31_beat2_camp'),
    ...quayToStash(),
    waitUntil('at the stash', (w) => done(M31.camp)(w), { timeout: 6 }),

    // Beat 3: the message on the red tin under the stash lamp.
    shot('m31_beat3_stash'),
    ...takeMessage(done(M31.message)),
    shot('m31_beat3_message'),

    // Beat 4: the eel.
    ...takeEel(done(M31.eel)),
    shot('m31_beat4_eel'),

    // Beat 5: the canal's head, the swim home, the grate.
    ...stashToCanal(),
    ...swimHome(),
    shot('m31_beat5_quay'),
    ...quayToGrate(atOutro),
    // P7-180: the outro (back at the grate with the message, Ginko on the radio), a still per shot.
    ...outroStills('m31', 'M31'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
