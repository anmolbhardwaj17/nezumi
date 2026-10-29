import { face, faceEscort, goto, hold, optionally, retry, shot, sneak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';
import { LINK_ENTER } from '../runtime/triggers';
import { COOK_ID, DRAIN_GAP, DRAIN_POS, M07, STRING, STRING_POS } from '../m07/data';
import { CONNECTOR, CONNECTOR_WAIT, connectorUp, eyesReach, inConnectorOrDen } from './M02.solution';
import { pantryDown, pantryUp, pipeToNest } from './m07Routes';

type P = [number, number];
const PI = Math.PI;
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id);
const at = (name: string): P => [KITCHEN_ANCHORS[name]?.pos[0] ?? 0, KITCHEN_ANCHORS[name]?.pos[2] ?? 0];
const RANGE = at('cook_range');
/**
 * P2-180: where the bot gnaws the cage's string: west of the `m07_string` marker, midway between the string's gnaw reach
 * (STRING.reach from STRING_POS) and the drain's link zone (LINK_ENTER round the drain). The marker itself is 0.30 m from
 * the drain, on the zone's edge: a rat that slid a few mm east of it went down the drain the moment the cage was disarmed
 * with Kobu close, before the bot's beat 4 steps (M07 flaked under load, 'face: could not turn the camera').
 */
const STRING_SPOT: P = [(STRING_POS[0] - STRING.reach + DRAIN_POS[0] - LINK_ENTER) / 2, STRING_POS[2]];
/** The cook's wait at the range (s, `COOK_SPAWN`) and how long before its end the bot stops (his turn takes a moment). */
const RANGE_WAIT = 10;
const MARGIN = 1.5;

/**
 * The night cook's back at the range, as a player reads it: he stands at the stove facing the pots. The bot times his stop
 * from the moment it saw him arrive there (a stop it did not see begin is not trusted: it waits for the next one).
 */
let rangeSince: number | null = null;
let sawAway = false;
/** Kobu's squeak count when the bot began to wait for the next squeak (null: not waiting). */
let squeaksAt: number | null = null;
const newSqueak = (w: World): boolean => {
  const n = w.escort()?.squeaks ?? 0;
  if (squeaksAt === null) {
    squeaksAt = n;
    return false;
  }
  return n > squeaksAt;
};
/** A run starts with nothing seen yet (the module outlives a run). */
const fresh = (): boolean => {
  rangeSince = null;
  sawAway = false;
  squeaksAt = null;
  return true;
};
const cookAtRange = (w: World): boolean => {
  const g = w.guard(COOK_ID);
  if (!g || (g.state !== 'patrol' && g.state !== 'idle') || g.legs !== 'idle') return false;
  return Math.hypot(g.pos[0] - RANGE[0], g.pos[2] - RANGE[1]) < 0.3 && Math.cos(g.bodyYaw - PI) > 0.85;
};
/** Seconds of his back left at the range (0 when he is elsewhere or the start of this stop was not seen). */
const backLeft = (w: World): number => {
  const now = w.mission().elapsed;
  if (!cookAtRange(w)) {
    sawAway = true;
    rangeSince = null;
    return 0;
  }
  if (rangeSince === null && sawAway) rangeSince = now;
  return rangeSince === null ? 0 : RANGE_WAIT - MARGIN - (now - rangeSince);
};
/** Kobu is free (the beat after the glue trap has started). */
const freed = (w: World): boolean => w.mission().done.includes(M07.free) || w.events().some((e) => e.type === 'kobu_freed');
const disarmed = (w: World): boolean => w.mission().done.includes(M07.cage) || w.events().some((e) => e.type === 'cage_disarmed');

/** Never in the cook's eyes on the way: wait while he could see the next stretch, or his eye is filling. */
const unseen =
  (to: P) =>
  (w: World): boolean => {
    const g = w.guard(COOK_ID);
    const p = w.pos();
    if (!g || !p) return false;
    if (g.state !== 'patrol' && g.state !== 'idle') return true;
    if (g.sees || g.meter > 0.05) return true;
    const dx = to[0] - p[0];
    const dz = to[1] - p[2];
    const len = Math.hypot(dx, dz) || 1;
    for (let s = 0; s <= Math.min(len, 1.5) + 1e-6; s += 0.3) if (eyesReach(g, [p[0] + (dx / len) * s, p[2] + (dz / len) * s])) return true;
    const k = w.escort();
    if (k && !k.stuck && eyesReach(g, [k.pos[0], k.pos[2]])) return true;
    return false;
  };

/** Sneaking legs in the kitchen (beat 1: Kobu is stuck, so a sneak freezes nobody), each waiting out the cook's eyes. */
const creep = (...legs: P[]): Step[] => legs.map((to) => goto(to, { tol: 0.08, holdWhile: unseen(to), timeout: 60 }));

/** Walking legs with Kobu (a sneak would freeze him): only inside the cook's turn at the range, when nobody hears a walk. */
const walkWithKobu = (...legs: P[]): Step[] => [
  waitUntil('the cook back at the range with time to spare', (w) => backLeft(w) > 4, { timeout: 60 }),
  ...legs.map((to) => goto(to, { tol: 0.1, timeout: 20 })),
];

/**
 * The way from the drain round the island's west end to the south side of Kobu's trap (and back, reversed); the last walk
 * onto the gnaw spot is northward, so Haru faces the trap's edge (and Kobu's flank), not his head.
 */
const TO_TRAP: P[] = [
  [-0.75, 1.0],
  [0.15, 1.0],
  [0.15, 1.42],
  [0.4, 1.42],
];

/**
 * Solution for M07 "The Night Cook's Trap" (input only; nothing here moves or places the rat). Den: Ginko's brief; the first
 * leg of the den's pantry shelf run (P2-066: a jump and a ledge grab onto Miso's pantry, a hop onto the first jar shelf for its
 * cheese, back and down), then up the kitchen pipe (the connector). Kitchen: sneaking along the south side of the island (out
 * of the cook's sight at both his stops) to Kobu's squeaks on the glue trap; the paper gnawed in bursts while the cook works at
 * the range with his back turned (never while he stands at the island facing the trap, where he hears it); walking with Kobu
 * (a sneak would freeze him) round the island to the cage's back end in the next turn of his back; the string; down the drain
 * with Kobu close behind. Den: through the drawer slot to Haru's nest, Kobu behind; Miso, Kobu and Ginko finish.
 */
export const M07_SOLUTION: Solution = {
  steps: [
    // Beat 1 (den): Ginko's brief; the pantry shelf run's first leg for the cheese on jar shelf 1.
    waitUntil('a fresh run', fresh, { timeout: 1 }),
    shot('m07_beat1_den'),
    optionally([...pantryUp(), ...pantryDown()]),
    // P2-180: the drop off the pantry's front can pass through the pipe's link zone (0.3 m round `kitchen_pipe`, the pantry
    // stands 0.27 m east of it): the trip up has then begun already, and the walk to the pipe ends in the connector.
    // A failed walk still fails the run at the wait for the connector (the step list keeps the walk's own reason).
    optionally([goto('a_pipe_foot', { tol: 0.08, timeout: 20 }), goto('kitchen_pipe', { tol: 0.04 })]),
    waitUntil('the connector', (w) => w.region() === CONNECTOR, { timeout: CONNECTOR_WAIT }),
    waitUntil('standing in the connector', inConnectorOrDen, { timeout: 8 }),
    ...connectorUp,
    waitUntil('the kitchen', (w) => w.region() === 'ramen_kitchen', { timeout: CONNECTOR_WAIT }),
    waitUntil('the cook and Kobu to be there', (w) => w.guard(COOK_ID) !== null && w.escort() !== null, { timeout: 10 }),
    shot('m07_beat1_drain'),

    // Beat 1 (kitchen): follow the squeaks. The mop cheese first (the south west corner, a few steps from the drain).
    waitUntil('the find objective', objective(M07.find), { timeout: 10 }),
    sneak(true),
    optionally([...creep([-2.36, 1.2], [-2.36, 1.86]), goto([-2.36, 1.3], { tol: 0.1, timeout: 15 })]),
    // A squeak with the camera toward it (the HUD's squeak pill over the island's end).
    ...creep([-1.2, 1.15]),
    face('kobu_trap'),
    waitUntil('a squeak from Kobu', newSqueak, { timeout: 12 }),
    wait(0.2),
    shot('m07_beat1_squeak'),
    ...creep(...TO_TRAP),
    goto('m07_gnaw', { tol: 0.05, timeout: 20 }),
    sneak(false),

    // Beat 2: the paper, gnawed only while the cook's back is turned at the range (he hears it from the island).
    waitUntil('the gnaw objective', objective(M07.free), { timeout: 10 }),
    // The camera a little east of behind her, so Kobu on the trap shows beside her, not behind her back.
    face({ yaw: PI - 0.75 }),
    shot('m07_beat2_stuck'),
    // A first burst, a look at the paper peeling, then the rest in bursts.
    waitUntil('the cook to turn back to the range', (w) => backLeft(w) > 3, { timeout: 60 }),
    hold('gnaw', { seconds: 1.4, until: (w) => freed(w) || backLeft(w) <= 0, timeout: 10 }),
    shot('m07_beat2_gnaw'),
    retry(
      [
        waitUntil('the cook to turn back to the range', (w) => freed(w) || backLeft(w) > 1.5, { timeout: 60 }),
        hold('gnaw', { until: (w) => freed(w) || backLeft(w) <= 0, timeout: 12 }),
      ],
      freed,
      { tries: 8 },
    ),
    waitUntil('Kobu free and his line over (the cage objective)', objective(M07.cage), { timeout: 15 }),
    optionally([faceEscort({ timeout: 4 })]),
    shot('m07_beat2_freed'),

    // Beat 3: to the cage's back end with Kobu (walking), the string.
    ...walkWithKobu(...[...TO_TRAP].reverse(), [-1.2, 1.1], [-1.55, 1.05]),
    goto(STRING_SPOT, { tol: 0.03, timeout: 15 }),
    face({ yaw: PI / 2 }),
    shot('m07_beat3_cage'),
    retry([goto(STRING_SPOT, { tol: 0.03, timeout: 10 }), hold('gnaw', { until: disarmed, timeout: 10 })], disarmed, { tries: 3 }),
    shot('m07_beat3_cut'),

    // Beat 4: down the drain with Kobu close behind (it opens only then), the connector, home through the drawer slot.
    waitUntil('the escort objective', objective(M07.drain), { timeout: 15 }),
    waitUntil('Kobu close behind', (w) => (w.escort()?.gap ?? 9) < DRAIN_GAP - 0.2 && w.escort()?.state !== 'follow', { timeout: 20 }),
    optionally([faceEscort({ timeout: 4 })]),
    shot('m07_beat4_follow'),
    face({ yaw: PI / 2 }),
    retry([goto([-1.3, 0.85], { tol: 0.04, timeout: 8 }), waitUntil('the connector', (w) => w.region() !== 'ramen_kitchen', { timeout: CONNECTOR_WAIT })], (w) => w.region() !== 'ramen_kitchen', { tries: 3 }),
    waitUntil('standing in the connector or the den', inConnectorOrDen, { timeout: 10 }),
    optionally([waitUntil('in the connector', (w) => w.region() === CONNECTOR, { timeout: 0.2 }), goto('to_den', { tol: 0.06, timeout: 20 })]),
    waitUntil('the den', (w) => w.region() === 'den', { timeout: CONNECTOR_WAIT }),
    waitUntil('Kobu in the den', (w) => w.escort() !== null, { timeout: 5 }),
    // Into the middle room, then a look back at Kobu following out of the pipe.
    goto([-0.3, 0.05], { tol: 0.1, timeout: 10 }),
    waitUntil('Kobu caught up', (w) => (w.escort()?.gap ?? 9) < 0.9 && w.escort()?.rate === 0, { timeout: 10 }),
    optionally([faceEscort({ timeout: 4 })]),
    shot('m07_beat4_den'),
    ...pipeToNest(),
    optionally([goto([-2.8, 1.12], { tol: 0.06, timeout: 15 })]),
    goto('spawn_nest', { tol: 0.1, timeout: 20 }),
    waitUntil('home with Kobu', done(M07.home), { timeout: 20 }),
    // The nest's own framing (the M01 opening's: from the south west, looking north east past Haru at Kobu and the candle).
    optionally([face({ yaw: 2.4 }, { timeout: 4 })]),
    shot('m07_beat4_home'),
    waitUntil('Miso, Kobu and Ginko to finish', (w) => w.mission().status === 'complete', { timeout: 120 }),
  ],
};
