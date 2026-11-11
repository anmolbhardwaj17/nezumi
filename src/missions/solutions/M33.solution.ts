import { face, goto, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { M33 } from '../m33/data';
import { BRIEF_ID } from '../m33/script';
import { ferryOff, rideFerry, rideNorth, toJunkGate, tunnelToQuay } from './m31Routes';
import { gateToStrip, hasLedger, YARD_LOOK, pipeToRoom, quayToDoor, roomToHome, stripToPipe, takeLedger, throughGate } from './m33Routes';
import { atOutro, outroStills, talkStills } from './talkStills';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const z = (w: World): number => w.pos()?.[2] ?? 0;

/**
 * Solution for M33 "Gonzo's Ledger" (input only; nothing here moves or places the rat, the rafts or the camp). The reach's
 * route A (M31's walks: the ring ledge, the junk gate, the tunnel, the ferry up the canal) and the fortress's route A
 * ("patrol lanes", fortLayout.ts).
 * Beat 1: Denki's brief at the grate (the shield lent; stills of his lines, the talk two-shot), standing still.
 * Beat 2: round the ring ledge, the squeeze under the chamber's junk wall, up the tunnel to the south quay, the ferry up the
 * canal to the north quay, up the culvert's walkway to the scrap door (cp_gate), the squeeze beside it onto the deck.
 * Beat 3: across lane E's south end while its pair walks north, up the middle strip behind the cover to the ledger pipe's
 * mouth. No takedown (the optional): Gori's beat on the west strip is left alone.
 * Beat 4: round the ledger pipe into the room (cp_room), the ledger off the floor (cp_channel).
 * Beat 5: the room's bank, the current channel south, the lip, the chute, current_channel; Ginko's and Denki's end talk.
 * About 5 to 7 minutes of mission clock (the ferry waits up to 90 s).
 */
export const M33_SOLUTION: Solution = {
  steps: [
    // Beat 1: Denki at the grate with the shield (the talk plays at once; Haru stands still for it).
    waitUntil('the brief', (w) => objective(M33.brief)(w) || done(M33.brief)(w), { timeout: 20 }),
    wait(1.0),
    shot('m33_beat1_denki'),
    ...talkStills('m33', BRIEF_ID, 5),
    waitUntil('the brief over', done(M33.brief), { timeout: 60 }),

    // Beat 2: the junk gate under the chamber's junk wall, the tunnel, the ferry, the culvert, the fortress's junk gate.
    ...toJunkGate(),
    ...tunnelToQuay(),
    waitUntil('the canal objective', (w) => objective(M33.canal)(w) || done(M33.canal)(w), { timeout: 6 }),
    ...rideFerry(),
    waitUntil('past the canal middle on the ferry', (w) => z(w) < -9.0, { timeout: 60 }),
    shot('m33_beat2_ferry'),
    ...rideNorth(),
    ...ferryOff(),
    waitUntil('the canal done', done(M33.canal), { timeout: 4 }),
    ...quayToDoor(),
    waitUntil('at the junk gate', done(M33.culvert), { timeout: 6 }),
    // cp_gate's still (verify takes it up to 8 s late): standing at the scrap door, looking at the gap.
    face('fort_gate_in'),
    wait(9),
    shot('m33_beat2_gate'),
    ...throughGate(),
    waitUntil('through the junk gate', done(M33.gate), { timeout: 6 }),
    // In the yard behind the jamb (dark, out of lane E's way): a look across the yard to the middle strip (the gate step's
    // still is taken here, up to 8 s late; up lane E the dark corner read under the light check's 0.10 on some runs).
    face(YARD_LOOK),

    // Beat 3: past the patrol pairs up the middle strip (no takedown).
    ...gateToStrip(),
    shot('m33_beat3_strip'),
    ...stripToPipe(),
    waitUntil('at the pipe', done(M33.yard), { timeout: 6 }),
    // The yard step's still (verify takes it up to 8 s late): out of the yard's sight in the pipe's first straight, under its
    // cold lamp, standing still.
    goto([-1.7, -20.25], { mode: 'sneak', tol: 0.08, timeout: 10 }),
    wait(8),

    // Beat 4: the ledger room and the ledger.
    ...pipeToRoom(),
    waitUntil('in the ledger room', done(M33.room), { timeout: 6 }),
    shot('m33_beat4_room'),
    ...takeLedger(hasLedger),
    waitUntil('the ledger taken', done(M33.ledger), { timeout: 4 }),
    wait(0.6),
    shot('m33_beat4_ledger'),

    // Beat 5: home the wide way, down the current channel and the chute.
    ...roomToHome({ shots: true, until: atOutro }),
    // P7-180: the outro (the ledger out of the fortress, Denki and Ginko on the radio), a still per shot.
    ...outroStills('m33', 'M33'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
