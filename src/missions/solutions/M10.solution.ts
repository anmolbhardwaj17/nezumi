import type { GuardInfo } from '../../actors/ai/guard';
import { cook, cutscene, face, goto, interact, optionally, retry, shot, sneak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { COOK_ID, CYCLE, LOOK_CUP, LOOK_RADIO, M10, TAKE } from '../m10/data';
import { STOVE_COOK } from '../m10/script';
import { CONNECTOR, connectorUp, inConnectorOrDen } from './M02.solution';
import { backShelfCheese, benchDown, benchUp, CUP_SIDE, matToPipe, onBoard, saltDown, saltUp, stoolDown, stoolUp, stoveToMat, STOOL_WAIT } from './m10Routes';

type P = [number, number];
const PI = Math.PI;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id);

/**
 * Could the cook's eyes reach a point (x, z at height `h`) right now, as a player judges it from his cone on the floor and
 * where he looks: inside his central cone (10 degrees wider than the real one, up to 6.5 m) or his peripheral round (5 degrees
 * wider, up to 3.2 m), and not under his gaze band (a calm man does not look down more than 60 degrees: a rat close by his
 * stool is under his nose). Seated his eyes are 1.21 m up. Walls and counters are ignored, so the bot is more careful than it
 * has to be.
 */
export function cookEyes(g: GuardInfo, pt: P, h = 0): boolean {
  const dx = pt[0] - g.pos[0];
  const dz = pt[1] - g.pos[2];
  const d = Math.hypot(dx, dz);
  const eye = g.seated ? 1.21 : 1.55;
  const calm = g.state === 'idle' || g.state === 'patrol' || g.state === 'return';
  if (calm && (Math.atan2(eye - (h + 0.06), Math.max(d, 0.01)) * 180) / PI > 61) return false;
  const a = (Math.abs(wrap(Math.atan2(dx, dz) - g.yaw)) * 180) / PI;
  return (d <= g.cone.range - 1.5 && a <= g.cone.half + 10) || (d <= g.cone.periphRange + 0.2 && a <= g.cone.periphHalf + 5);
}

/** He sits at his cup (calm, seated, facing the counter), or round at the radio. */
const seatedAt = (w: World, yaw: number, tol = 0.12): boolean => {
  const g = w.guard(COOK_ID);
  return !!g && !!g.seated && (g.state === 'idle' || g.state === 'patrol') && Math.abs(wrap(g.bodyYaw - yaw)) < tol;
};

/**
 * His turn to the radio, as a player times it: the bot counts from the moment it saw him settle facing the radio (a turn it
 * did not see begin is not trusted: it waits for the next one).
 */
let radioSince: number | null = null;
let sawCup = false;
const fresh = (): boolean => {
  radioSince = null;
  sawCup = false;
  return true;
};
/** Seconds of his look at the radio left (0 when he is not facing it, or the start of this look was not seen). */
const awayLeft = (w: World): number => {
  const now = w.mission().elapsed;
  if (!seatedAt(w, LOOK_RADIO)) {
    if (seatedAt(w, LOOK_CUP, 0.3)) sawCup = true;
    radioSince = null;
    return 0;
  }
  if (radioSince === null && sawCup) radioSince = now;
  return radioSince === null ? 0 : CYCLE.away - (now - radioSince);
};

/** Stand still while the cook could see the next stretch of the way (to `to`, from the rat's spot on), or his eye is filling. */
const unseen =
  (to: P, h = 0) =>
  (w: World): boolean => {
    const g = w.guard(COOK_ID);
    const p = w.pos();
    if (!g || !p) return false;
    if (g.state === 'alert') return false;
    if (g.sees || g.meter > 0.05) return true;
    const dx = to[0] - p[0];
    const dz = to[1] - p[2];
    const len = Math.hypot(dx, dz) || 1;
    for (let s = 0; s <= Math.min(len, 1.6) + 1e-6; s += 0.25) if (cookEyes(g, [p[0] + (dx / len) * s, p[2] + (dz / len) * s], h)) return true;
    return false;
  };
const holdFor = (to: P): ((w: World) => boolean) => unseen(to);
const holdHigh = (to: P): ((w: World) => boolean) => unseen(to, 1.0);
/** Sneaking legs on the kitchen floor, each waiting out the cook's eyes. */
const creep = (...legs: P[]): Step[] => legs.map((to) => goto(to, { tol: 0.08, holdWhile: unseen(to), timeout: 60 }));

/** The way from the drain to the candle by the clogs (south of the island, behind the cook's back) and back toward the sink. */
const TO_CANDLE: P[] = [
  [-0.75, 1.15],
  [0.3, 1.25],
  [0.56, 1.42],
];
const CANDLE_TO_CORD: P[] = [
  [0.3, 1.25],
  [-0.75, 1.15],
  [-1.6, 0.35],
  [-1.3, -0.75],
];
/** From the tile at the sink across the north lane to the lee of the empty stool (out of his eyes at the cup and at the radio). */
const SINK_TO_STOOL: P[] = [
  [-0.6, -0.55],
  [0.1, -0.5],
  STOOL_WAIT,
];
/** From the stool's lee back to the drain, south of the island. */
const STOOL_TO_DRAIN: P[] = [
  [-0.2, -0.2],
  [-1.0, 0.3],
];

/**
 * Solution for M10 "Sakazuki" (input only; nothing here moves or places the rat). Den: Ginko's brief by Tetsu's mat, the bench
 * cheese, across the hub's crate lid and up the kitchen pipe (the connector). Kitchen: the candle stub by the clogs while the
 * cook looks at his cup (his back to the south of the room); kitchen route 1 (up the cord by the sink, along counter A, a
 * jump and a grab onto the spice shelf's low board) for the salt and, while he listens to the radio, the hop onto the steel
 * back shelf for its cheese, then back down the way it came; across the north lane into the lee of the empty stool, and when
 * he swivels round to the radio: a jump and a grab onto the empty stool, a jump onto the counter, a drop from his cup's rim,
 * back onto the cushion and off it before he turns back; down the drain. Den: Miso's first stove line, the cook spot, the
 * minigame cooked for an A (the optional), across the lid to Tetsu's mat, the ceremony.
 */
export const M10_SOLUTION: Solution = {
  steps: [
    // Beat 1 (den): the brief with Ginko in front of Haru on the mat; Denki's bench for its cheese; to the kitchen pipe.
    waitUntil('a fresh run', fresh, { timeout: 1 }),
    wait(1.2),
    shot('m10_beat1_brief'),
    optionally([...benchUp(), goto([4.2, -1.72], { tol: 0.06, timeout: 6 }), ...benchDown()]),
    ...matToPipe(),
    goto('kitchen_pipe', { tol: 0.04 }),
    waitUntil('the connector', (w) => w.region() === CONNECTOR, { timeout: 20 }),
    waitUntil('standing in the connector', inConnectorOrDen, { timeout: 8 }),
    ...connectorUp,
    waitUntil('the kitchen', (w) => w.region() === 'ramen_kitchen', { timeout: 20 }),
    waitUntil('the cook on his stool', (w) => !!w.guard(COOK_ID)?.seated, { timeout: 10 }),

    // Beat 1 (kitchen): the candle stub by the back door's clogs, sneaking behind the cook's back.
    waitUntil('the candle objective', objective(M10.candle), { timeout: 10 }),
    sneak(true),
    shot('m10_beat1_kitchen'),
    ...creep(...TO_CANDLE),
    retry([goto([0.62, 1.48], { tol: 0.06, holdWhile: unseen([0.62, 1.48]), timeout: 40 }), face({ yaw: PI / 2 }), interact({ focus: TAKE.candle.id, timeout: 4 })], done(M10.candle), { tries: 3 }),
    shot('m10_beat1_candle'),

    // Beat 1: the salt on the spice shelf's low board by kitchen route 1, the back shelf's cheese, back down to the tile.
    ...creep(...CANDLE_TO_CORD),
    ...saltUp(holdHigh),
    // Facing north west along the board (the dish ahead on the left): the camera out over the counters, not on the tiles.
    face({ yaw: -2.3 }),
    shot('m10_beat1_salt'),
    retry([interact({ focus: TAKE.salt.id, timeout: 4 })], done(M10.salt), { tries: 2 }),
    optionally([waitUntil('the cook at the radio', (w) => awayLeft(w) > 6, { timeout: 30 }), ...backShelfCheese()]),
    waitUntil('on the low board', onBoard, { timeout: 3 }),
    ...saltDown(holdHigh, holdFor),

    // Beat 2: into the lee of the empty stool; up it and onto the counter while he listens to the radio; a drop of his sake.
    waitUntil('the sake objective', objective(M10.sake), { timeout: 10 }),
    sneak(true),
    ...creep(...SINK_TO_STOOL),
    // From the stool's lee: the empty stool, the counter with his cup, and him on his stool.
    face({ yaw: 2.3 }),
    shot('m10_beat2_cook'),
    retry(
      [
        goto(STOOL_WAIT, { tol: 0.08, holdWhile: unseen(STOOL_WAIT), timeout: 30 }),
        waitUntil('the cook to settle at the radio', (w) => awayLeft(w) > CYCLE.away - 1.5, { timeout: 40 }),
        ...stoolUp(),
        goto(CUP_SIDE, { tol: 0.04, timeout: 6 }),
        shot('m10_beat2_cup'),
        interact({ focus: TAKE.sake.id, timeout: 3 }),
      ],
      done(M10.sake),
      { tries: 3 },
    ),
    ...stoolDown(),
    goto(STOOL_WAIT, { tol: 0.1, timeout: 10 }),

    // Beat 3: down the drain (open now), the connector, the den; Miso's stove, the minigame.
    waitUntil('the home objective', objective(M10.home), { timeout: 10 }),
    ...creep(...STOOL_TO_DRAIN),
    sneak(false),
    retry([goto('floor_drain', { tol: 0.05, timeout: 20 }), waitUntil('the connector', (w) => w.region() !== 'ramen_kitchen', { timeout: 6 })], (w) => w.region() !== 'ramen_kitchen', { tries: 3 }),
    waitUntil('standing in the connector or the den', inConnectorOrDen, { timeout: 10 }),
    optionally([waitUntil('in the connector', (w) => w.region() === CONNECTOR, { timeout: 0.2 }), goto('to_den', { tol: 0.06, timeout: 20 })]),
    waitUntil('the den', (w) => w.region() === 'den', { timeout: 20 }),
    waitUntil('the cook objective', objective(M10.cook), { timeout: 10 }),
    goto([STOVE_COOK.pos[0], STOVE_COOK.pos[2]], { tol: 0.08, timeout: 10 }),
    face({ yaw: PI }),
    shot('m10_beat3_stove'),
    retry([interact({ focus: STOVE_COOK.id, timeout: 20 }), cook({ grade: 'A' })], done(M10.cook), { tries: 2 }),

    // Beat 4: across the lid to Tetsu on his mat; the finale cutscene (P2-035), watched to its end with a still per shot and
    // per chapter card (the cards hold the cutscene clock: their stills wait real time).
    waitUntil('the mat objective', objective(M10.mat), { timeout: 10 }),
    ...stoveToMat(),
    // No step between: a cutscene playing when a step starts is watched to its end before that step.
    cutscene({
      start: 15,
      timeout: 240,
      shots: [
        { name: 'm10_cut_s1_clan', shot: 'CH1_end_s1', after: 4.2 },
        { name: 'm10_cut_s2_tetsu', shot: 'CH1_end_s2', after: 2.5 },
        { name: 'm10_cut_s3_pour', shot: 'CH1_end_s3', after: 2.0 },
        { name: 'm10_cut_s4_drink', shot: 'CH1_end_s4', after: 2.5 },
        { name: 'm10_cut_s5_chain', shot: 'CH1_end_s5', after: 4.0 },
        { name: 'm10_cut_s6_clan', shot: 'CH1_end_s6', after: 3.0 },
        { name: 'm10_cut_s7_arcade', shot: 'CH1_end_s7', after: 2.4 },
        { name: 'm10_cut_s8_mori', shot: 'CH1_end_s8', after: 4.0 },
        { name: 'm10_cut_card_ch1_complete', shot: 'CH1_card_complete', after: 0, wait: 1.6 },
        { name: 'm10_cut_card_ch2', shot: 'CH1_card_next', after: 0, wait: 1.6 },
      ],
    }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 30 }),
  ],
};
