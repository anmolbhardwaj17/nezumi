import { cutscene, face, goto, interact, optionally, retry, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { KOBU_AT, M41, SCROLL_AT, SCROLL_ID } from '../m41/data';
import { CONNECTOR, CONNECTOR_WAIT, connectorUp, inConnectorOrDen } from './M02.solution';
import { bedToPipe, counterToNoren, cordUp, denToKobu, dropToExit, rowEast, routeEUp } from './m41Routes';

type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const carrying = (w: World): boolean => w.state().player?.carrying === SCROLL_ID;
const SCROLL_XZ: P = [SCROLL_AT[0], SCROLL_AT[2]];
const KOBU_XZ: P = [KOBU_AT[0], KOBU_AT[2]];
/** The line `id` has shown this run (the debug event log's `dialogue:line`, as a player reads the subtitle). */
const said = (id: string) => (w: World): boolean => w.events().some((e) => e.type === 'dialogue:line' && (e.data as { line?: string } | undefined)?.line === id);

/**
 * Solution for M41 "Sirens" (input only; nothing here moves or places the rat). The den: the oath scroll off Tetsu's mat while
 * he talks, Kobu in the dry drain bed (past the Kujo trap over the drain exit), west along the bed, the tap hop up its west
 * bank and the kitchen pipe while exterminator B looks into Haru's room from the arch; the connector's short way up. The
 * kitchen: route 1 "stove run", its first leg up the power cord onto counter A to Obaa Miso and its way back down off the
 * counter's front at the sink, along the west wall, out under the noren. The arcade: route E "roof walkway" (east along the north row past officer 2 while he faces the
 * south row, up the walkway ladder while officer 1 does, along the walkway), a soft drop off its east end behind Mori and the
 * van, the east exit; the caught scene watched to its end with a still per shot.
 */
export const M41_SOLUTION: Solution = {
  steps: [
    // Beat 1: Tetsu's brief on his mat; the scroll at his feet.
    waitUntil('the scroll objective', objective(M41.scroll), { timeout: 10 }),
    wait(1.0),
    shot('m41_beat1_mat'),
    face(SCROLL_XZ),
    // A pickup is in reach within 0.18 m of the feet: walk at the scroll itself and take it.
    retry([goto(SCROLL_XZ, { tol: 0.08, timeout: 15 }), interact({ focus: SCROLL_ID, at: SCROLL_XZ, timeout: 4 })], carrying, { tries: 3 }),
    waitUntil('the Kobu objective', objective(M41.kobu), { timeout: 10 }),
    shot('m41_beat1_scroll'),

    // Beat 2: Kobu in the dry drain bed; the trap over the drain exit on the way.
    ...denToKobu(KOBU_XZ),
    waitUntil('Kobu found', (w) => w.mission().done.includes(M41.kobu), { timeout: 10 }),
    wait(0.8),
    shot('m41_beat2_kobu'),
    ...bedToPipe([shot('m41_beat2_bank')]),
    waitUntil('the connector', (w) => w.region() === CONNECTOR, { timeout: CONNECTOR_WAIT }),
    waitUntil('standing in the connector', inConnectorOrDen, { timeout: 8 }),
    ...connectorUp,
    waitUntil('the kitchen', (w) => w.region() === 'ramen_kitchen', { timeout: CONNECTOR_WAIT }),
    waitUntil('the scroll back in the mouth', carrying, { timeout: 5 }),

    // Beat 3: the kitchen, route 1's counter leg.
    waitUntil('the counter objective', objective(M41.counter), { timeout: 10 }),
    wait(0.6),
    shot('m41_beat3_kitchen'),
    ...cordUp(),
    waitUntil('the noren objective', objective(M41.noren), { timeout: 10 }),
    shot('m41_beat3_counter'),
    // Obaa Miso's lines on the counter (in person): wait for her "Go, boy!" before the drop.
    wait(1.2),
    shot('m41_beat3_miso'),
    optionally([waitUntil('Obaa Miso\'s "Go, boy!"', said('M41_190'), { timeout: 25 })]),
    ...counterToNoren(),
    waitUntil('the arcade', (w) => w.region() === 'shotengai', { timeout: CONNECTOR_WAIT }),
    waitUntil('the scroll back in the mouth', carrying, { timeout: 5 }),

    // Beat 3: the arcade, route E.
    waitUntil('the walkway objective', objective(M41.walkway), { timeout: 10 }),
    wait(0.6),
    shot('m41_beat3_arcade'),
    ...rowEast([shot('m41_beat3_row')]),
    shot('m41_beat3_pachinko'),
    ...routeEUp([shot('m41_beat3_landing')]),
    waitUntil('the exit objective', objective(M41.exit), { timeout: 10 }),
    shot('m41_beat3_walkway'),

    // Beat 4: the drop and the exit; the caught scene (no step between the exit and the cutscene).
    ...dropToExit([shot('m41_beat4_drop')]),
    cutscene({
      start: 20,
      timeout: 240,
      shots: [
        { name: 'm41_cut_s1_stays', shot: 'M41_caught_s1', after: 2.0 },
        { name: 'm41_cut_s2_runs', shot: 'M41_caught_s2', after: 3.0 },
        { name: 'm41_cut_s3_torches', shot: 'M41_caught_s3', after: 1.6 },
        { name: 'm41_cut_s4_cage', shot: 'M41_caught_s4', after: 1.8 },
        { name: 'm41_cut_still', shot: 'M41_caught_still', after: 1.6 },
        { name: 'm41_cut_s5_van', shot: 'M41_caught_s5', after: 1.8 },
        { name: 'm41_cut_s6_rain', shot: 'M41_caught_s6', after: 2.5 },
      ],
    }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
