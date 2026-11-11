import { face, goto, interact, optionally, retry, shot, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { CAPSULE } from '../m04/capsule';
import { CAPSULE_SPOT, DROP_ID, M04, OFFICER_ID } from '../m04/data';
import { CONNECTOR, CONNECTOR_WAIT, connectorUp, inConnectorOrDen } from './M02.solution';
import { TOBACCO_DROP } from '../../world/regions/shotengai/layout';
import { denToPipe, LINE_START, onAwning, routeADrop, routeALine, routeAUp, TOBACCO_WEST } from './m04Routes';
import { atOutro, outroStills } from './talkStills';

type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const carrying = (w: World): boolean => w.state().player?.carrying === CAPSULE.id;

/** The line `id` has shown since the objective `obj` started (read from the event log, as a player reads the subtitle). */
const lineSince = (id: string, obj: string) => (w: World): boolean => {
  const ev = w.events();
  let i = ev.length - 1;
  while (i >= 0 && !(ev[i]?.type === 'objective_start' && (ev[i]?.data as { id?: string } | undefined)?.id === obj)) i--;
  if (i < 0) return false;
  for (let j = i + 1; j < ev.length; j++) if (ev[j]?.type === 'dialogue:line' && (ev[j]?.data as { line?: string } | undefined)?.line === id) return true;
  return false;
};

/**
 * Seconds until the bicycle officer's next lap starts (0 while he is on stage). A player learns the rhythm from Ginko ("once
 * a minute"), the bell and seeing him pass; the bot reads the same schedule from the guard's state.
 */
const lapIn = (w: World): number => {
  const g = w.guard(OFFICER_ID);
  if (!g || !g.bike) return Infinity;
  if (!g.away) return 0;
  return g.bike.nextStart - g.age;
};
/** The officer is off stage and his next lap is more than `sec` seconds away. */
const clearFor = (sec: number) => (w: World): boolean => lapIn(w) > sec;

/** Where the capsule waits by the kitchen's floor drain. */
const CAPSULE_XZ: P = [CAPSULE_SPOT[0], CAPSULE_SPOT[2]];
/** The coin return cup (the deliver point), x then z. */
const CUP_XZ: P = [TOBACCO_DROP.pos[0], TOBACCO_DROP.pos[2]];
/** The flattened cardboard in front of the vending row (quiet underfoot), and the tile a step out from the noren. */
const VENDING_CARD: P = [5.3, 2.55];
const NOREN_OUT: P = [6.0, -2.9];

/**
 * Solution for M04 "Paper in a Capsule" (input only; nothing here moves or places the rat): from the hatch, sneaking past the
 * pups, west over the wet pipe (a balance line) to the kitchen pipe, up the den to kitchen connector, the capsule by the
 * drain, across the empty kitchen and out under the noren. In the arcade it takes route A (regions.json shotengai): up the
 * ramen front's drainpipe onto the cloth awning, waits at the lantern line's start for the officer's lap to pass beneath (still,
 * above his eye line), balances the line across the arcade when his next lap is far off, drops onto the tobacconist's
 * cardboard and puts the capsule in the coin return. Back along the shop fronts to the vending row's cardboard and across to
 * the noren between two laps.
 */
export const M04_SOLUTION: Solution = {
  steps: [
    // Beat 1: Ginko's briefing at the hatch; sneak past the pups, over the wet pipe, up the kitchen pipe.
    shot('m04_beat1_hatch'),
    ...denToPipe([shot('m04_beat1_pipe')]),
    goto('a_pipe_foot', { tol: 0.1, timeout: 20 }),
    goto('kitchen_pipe', { tol: 0.04, timeout: 20 }),
    waitUntil('the connector', (w) => w.region() === CONNECTOR, { timeout: CONNECTOR_WAIT }),
    waitUntil('standing in the connector', inConnectorOrDen, { timeout: 8 }),
    ...connectorUp,
    waitUntil('the kitchen', (w) => w.region() === 'ramen_kitchen', { timeout: CONNECTOR_WAIT }),

    // The capsule the master left by the drain grate.
    waitUntil('the capsule objective', objective(M04.capsule), { timeout: 10 }),
    face(CAPSULE_XZ),
    shot('m04_beat1_capsule'),
    // A pickup is in reach within 0.18 m of the feet (PROPS.pickupRadius): walk at the capsule itself and creep on to it.
    retry([goto(CAPSULE_XZ, { tol: 0.08, timeout: 15 }), interact({ focus: CAPSULE.id, at: CAPSULE_XZ, timeout: 4 })], carrying, { tries: 3 }),

    // Beat 2: Ginko sends Haru out under the noren; Haru weighs the capsule. Across the empty kitchen, out of the doorway.
    waitUntil('the noren objective', objective(M04.noren), { timeout: 10 }),
    optionally([waitUntil('Ginko\'s "Then do not drop it."', lineSince('M04_080', M04.noren), { timeout: 10 })]),
    face('noren_doorway'),
    shot('m04_beat2_carry'),
    goto('noren_doorway', { tol: 0.06, timeout: 20 }),
    // P5-044: the arcade is built while the mission clock runs at time scale 4 (CONNECTOR_WAIT, as P5-039's connector trips).
    waitUntil('the arcade', (w) => w.region() === 'shotengai', { timeout: CONNECTOR_WAIT }),
    waitUntil('the officer to be on the beat', (w) => w.guard(OFFICER_ID) !== null, { timeout: 10 }),
    waitUntil('the capsule back in the mouth', carrying, { timeout: 5 }),

    // Beat 3: route A. Up the drainpipe onto the awning, along it to the lantern line's start.
    waitUntil('the vending row objective', objective(M04.row), { timeout: 10 }),
    shot('m04_beat3_arcade'),
    ...routeAUp(),
    // Still on the awning while his lap passes below ("Bicycle. Stay in the shadow. Do not move.").
    waitUntil('the officer off stage, his next lap far off', clearFor(28), { timeout: 90 }),
    waitUntil('still at the line start', (w) => onAwning(w) && Math.hypot((w.pos()?.[0] ?? 0) - LINE_START[0], (w.pos()?.[2] ?? 0) - LINE_START[1]) < 0.12, { timeout: 2 }),
    ...routeALine([shot('m04_beat3_line')]),
    ...routeADrop(),

    // Beat 4: the coin return.
    waitUntil('the drop objective', objective(M04.drop), { timeout: 10 }),
    shot('m04_beat4_drop'),
    // P2B-117: creep toward the cup itself (`at`), never back to the goto spot. On a loaded page the Weighty rat overshot
    // the spot toward the machine and walked back onto it facing the arcade, so the cup was behind it (pickFocus's facing
    // test) and a creep to a spot it already stood on did nothing: all three tries timed out. Toward the cup it turns round.
    retry([goto('drop_tobacco_machine', { tol: 0.06, timeout: 15 }), interact({ focus: DROP_ID, at: CUP_XZ, timeout: 4 })], (w) => w.mission().done.includes(M04.drop), { tries: 3 }),
    waitUntil('the way back objective', objective(M04.back), { timeout: 10 }),
    shot('m04_beat4_delivered'),

    // Beat 5: west along the shop fronts to the vending row's cardboard, across the arcade to the noren between two laps.
    sneak(true),
    goto(TOBACCO_WEST, { tol: 0.1, timeout: 15 }),
    sneak(false),
    goto(VENDING_CARD, { tol: 0.1, timeout: 20, holdWhile: (w) => lapIn(w) === 0 }),
    shot('m04_beat5_vending'),
    // The south lane is crossed in the first second; the officer's next lap reaches it about 2.5 s after he rides in.
    waitUntil('a clear arcade for the crossing', clearFor(6), { timeout: 90 }),
    goto(NOREN_OUT, { tol: 0.12, timeout: 20 }),
    shot('m04_beat5_noren'),
    goto('ramen_noren', { tol: 0.2, timeout: 15, until: atOutro }),
    // P7-190: a still per shot of the outro (the end talk with Ginko and Tetsu staged as a cutscene).
    ...outroStills('m04', 'M04'),
    waitUntil('Ginko and Tetsu to finish', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
