import { face, interact, retry, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { CAPSULE_AT, M23 } from '../m23/data';
import { chaseToPole, eaveToCable, kentoToTops, linesToEave, onPoleCap, onTable, poleUp, sandoToMouth, sillToKento, slabsToSill, stairsUp, tableToCapsule, tableToChase, topsToTable } from './m23Routes';
import { CONNECTOR_WAIT } from './M02.solution';
import { outroStills } from './talkStills';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
/** A mission event of `type` raised in the run (the script's beats: the cat on the fox statue, his escape). */
const raised = (type: string) => (w: World): boolean => w.events().some((e) => e.type === 'mission:event' && (e.data as { type?: string } | undefined)?.type === type);
/** A dialogue line shown (by its id). */
const said = (line: string) => (w: World): boolean => w.events().some((e) => e.type === 'dialogue:line' && (e.data as { line?: string } | undefined)?.line === line);
/**
 * The white cat has gone for the rain chain (his ambush on the way to the eave, `amb_chain`) and is well east of the tunnel's
 * mouth, or he waits there, or he gave Haru up: the west lantern pole is clear. A player reads the same from the cat running
 * off along the north strip and Ginko's "He cuts you off before you turn. Double back."
 */
const catAtTheChain = (w: World): boolean => {
  const s = w.shiro?.();
  if (!s) return false;
  return (s.spot === 'amb_chain' && s.pos[0] > 11.5) || (s.state === 'lose' && s.pos[0] > 11.5);
};

/**
 * Solution for M23 "The Offering Table" (input only; nothing here moves or places the rat, the cat or the priest). The priest
 * sweeps the forecourt's south gravel with his back to the sando: the bot walks the stone past him.
 * Beat 1: up the stone steps from the street; at their top it stands while Ginko and Denki talk (the pellet), then along the
 * sando between the fox statues to the tunnel's mouth.
 * Beat 2: route A through the tunnel: sneaking along the stepping slabs, a hop onto the torii bases' sill, along it, a hop onto
 * the wooden lantern's foot, the climb up its side, a jump onto the crossbeam tops, along them.
 * Beat 3: off the tops onto the ema rail, along it, down onto the offering table; the capsule taken (it is empty). Off the
 * table's south edge onto the sando and back west into the tunnel along the slabs (the way home).
 * Beat 4: the white cat on the north fox statue, seen through the tunnel's mouth (a still while he speaks); the hunt: he
 * predicts the eave and runs for the rain chain; once he is gone east, out of the mouth and round the tunnel's corner to the
 * west lantern pole and up it (out of his reach).
 * Beat 5: along the lantern string, over the east pole's cap, up the shimenawa onto the eave, north to the old cable and up
 * it: the rooftops; the end talk. No pellet thrown (the optional). About 4 to 5 minutes of mission clock.
 * verify takes each objective's and checkpoint's still up to 8 s of mission clock late: the bot stands still about 9 s after
 * the ones whose next move changes the framing (P4-029).
 */
export const M23_SOLUTION: Solution = {
  steps: [
    // Beat 1: the street at the foot of the shrine's steps, Ginko's opening and Denki's radio.
    waitUntil('the gate objective', objective(M23.gate), { timeout: 15 }),
    wait(1.0),
    shot('m23_beat1_steps'),
    ...stairsUp(),
    // At the top of the steps: Denki's pellet and Ginko's bonus heard out (the priest sweeps ahead, his back turned).
    waitUntil('Denki and the bonus heard out', (w) => said('M23_330')(w) || w.mission().elapsed > 45, { timeout: 50 }),
    wait(1.5),
    shot('m23_beat1_forecourt'),
    ...sandoToMouth(),
    waitUntil('the tunnel objective', (w) => objective(M23.tunnel)(w) || done(M23.tunnel)(w), { timeout: 6 }),
    // The checkpoint's still at the mouth (cp_tunnel).
    wait(9),
    shot('m23_beat2_tunnel'),

    // Beat 2: route A, the stone and the torii bases.
    ...slabsToSill(),
    shot('m23_beat2_sill'),
    ...sillToKento(),
    ...kentoToTops(),
    shot('m23_beat2_crossbeams'),

    // Beat 3: the rail, the table, the capsule.
    ...topsToTable(),
    waitUntil('the capsule objective', (w) => objective(M23.capsule)(w) || done(M23.capsule)(w), { timeout: 6 }),
    wait(9),
    ...tableToCapsule(),
    // The capsule beside the Dobu-kai drop's packet, in front of the rat (the camera level behind it after the walk).
    wait(1.0),
    shot('m23_beat3_table'),
    retry([face({ yaw: Math.PI / 2 }), interact({ at: [CAPSULE_AT[0], CAPSULE_AT[2]], timeout: 6 }), waitUntil('the capsule taken', done(M23.capsule), { timeout: 2 })], done(M23.capsule), { tries: 4 }),
    waitUntil('still on the table', onTable, { timeout: 2 }),
    wait(9),
    shot('m23_beat3_capsule'),
    ...tableToChase(),

    // Beat 4: the white cat on the fox statue (held still while he speaks), then the hunt.
    waitUntil('the white cat on the fox statue', raised('shiro_appears'), { timeout: 8 }),
    // A look at him (the camera only: Haru stays still).
    face('m23_perch'),
    wait(0.6),
    shot('m23_beat4_white_cat'),
    waitUntil('the hunt', (w) => objective(M23.escape)(w) || done(M23.escape)(w), { timeout: 20 }),
    waitUntil('the cat gone for the rain chain', catAtTheChain, { timeout: 25 }),
    ...chaseToPole(),
    ...poleUp(),
    waitUntil('out of his reach', done(M23.escape), { timeout: 4 }),
    waitUntil('on the pole cap', onPoleCap, { timeout: 4 }),
    wait(9),
    shot('m23_beat4_pole'),

    // Beat 5: the lantern string and the shimenawa onto the eave; the cable to the rooftops.
    ...linesToEave(),
    waitUntil('the eaves done', done(M23.eaves), { timeout: 6 }),
    wait(9),
    // Along the eave toward the old cable's foot (north): the cable into the fog ahead.
    face({ yaw: 0 }),
    wait(0.5),
    shot('m23_beat5_eave'),
    ...eaveToCable(),
    // P7-180: the cable's step ends on the rooftops and the outro (Haru at the antenna, Ginko and Denki on the radio) plays.
    ...outroStills('m23', 'M23', 3, CONNECTOR_WAIT),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
