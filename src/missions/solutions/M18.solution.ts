import { face, goto, shot, wait, waitUntil, hideUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import type { GuardInfo } from '../../actors/ai/guard';
import { ROOF_VENT, type RoofPartId } from '../../world/regions/shotengai/layout';
import { LAMP_STOP, M18, PARTS, WORKER_ID, WORKER_STOPS } from '../m18/data';
import { courseHook, courseUp, courseZip, LANE_Z, ladderClimb, ladderDown, ladderFoot, ladderToMouth, mouthToLadder, roofPart, ventOut, ventToArcadeBack } from './m18Routes';
import { cratesPastCat, routeOverFlood } from './m05Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const endTalk = (w: World): boolean => w.mission().objective?.id === M18.end || w.mission().status === 'complete';
/** The part's event is in the log (the script raised it: the rat's body came within reach of it on the line). */
const took = (k: RoofPartId) => (w: World): boolean => w.events().some((e) => e.type === PARTS[k].event);
const worker = (w: World): GuardInfo | null => w.guard(WORKER_ID);
/** He stands at his lamp stop at `x` looking up at it (head up: he sees only what is high), with at least `left` s of it to go. */
const checking = (x: number, left = 0) => (w: World): boolean => {
  const g = worker(w);
  // The first 1.5 s he turns to the lamp: his eyes sweep the walkway before his head goes up.
  return !!g && g.work?.kind === 'lamp' && Math.abs(g.pos[0] - x) < 0.4 && g.work.t >= 1.5 && g.work.t < LAMP_STOP - left && (g.state === 'idle' || g.state === 'patrol');
};
/** He walks along the walkway the way `dir` (+1 east, -1 west), past `x`, calm. */
const walking = (dir: 1 | -1, x: number) => (w: World): boolean => {
  const g = worker(w);
  return !!g && !g.work && dir * (g.pos[0] - x) > 0 && dir * Math.sin(g.bodyYaw) > 0.6 && (g.state === 'idle' || g.state === 'patrol');
};
const [WEST_STOP, EAST_STOP] = WORKER_STOPS;
const ROOF_VENT_X = (ROOF_VENT.x0 + ROOF_VENT.x1) / 2;
/** Following him west: hold still while he is walking and the rat would be within 2.5 m behind him. */
const tooClose = (w: World): boolean => {
  const g = worker(w);
  const p = w.pos();
  return !!g && !!p && !g.work && p[0] - g.pos[0] < 2.5;
};

/**
 * Solution for M18 "Denki's Toy" (input only; nothing here moves or places the rat). The back alley: route C, the Thread-Line
 * test course (`m18Routes`: the crates, the towel onto AC4, the line at hook_ac_s pumped 2 s and a jump off the far turn onto
 * AC5, the laundry zip line down onto the crates), then off the crates west along the floor to the arcade's back door. The
 * arcade: across to the walkway ladder; up it once the worker has left his west lamp walking east (his back to it), in under
 * the landing's vent while he checks his east lamp and walks back west past it. The roof, in the parts' own order (the coil's
 * line says it is the last), each while he looks up at a lamp (his band then misses the deck near him, P3-012) or walks away:
 * the spring from the hook under the x 32 tie (a pumped swing out over the arcade, the let go over the deck) while he is at
 * the west lamp, then east past his round; the LED bead from the hook by the x 36 tie (a climb up the line) while he is at the
 * east lamp; west behind him and under the vent while he is at the west lamp; once he has walked back east past it, the wire
 * coil from the hook under the x 28 tie by the landing, and straight down the ladder (a slide down its rail). Back through the
 * alley mouth; the alley's route A (the AC stack and the laundry line) to AC4, the crates, the vent.
 */
export const M18_SOLUTION: Solution = {
  steps: [
    // Beat 1: the test course from the vent: the crates, the towel, AC4's front under the hook.
    waitUntil('the hook objective', objective(M18.hook), { timeout: 10 }),
    // Denki's opening at the vent (his toy, how it works) is heard out first, as a player would.
    wait(1),
    waitUntil('the opening talk', (w) => w.mission().dialogue === null, { timeout: 30 }),
    ...courseUp(),
    shot('m18_beat1_ac4'),
    // Denki's "See that AC hook?" heard out on AC4, his cheer on AC5, then the zip line.
    waitUntil('Denki on the hook', (w) => w.mission().dialogue === null, { timeout: 12 }),
    ...courseHook('m18_beat1_swing'),
    waitUntil('the zip objective', (w) => objective(M18.zip)(w) || done(M18.zip)(w), { timeout: 6 }),
    wait(0.4),
    shot('m18_beat1_ac5'),
    waitUntil('Denki on the swing', (w) => w.mission().dialogue === null, { timeout: 12 }),
    ...courseZip(),
    waitUntil('the course done', done(M18.zip), { timeout: 16 }),
    shot('m18_beat1_crates'),

    // Beat 2: off the crates, west along the alley to the arcade's back door, across the arcade to the walkway ladder.
    ...ventToArcadeBack(),
    waitUntil('in the arcade', (w) => w.region() === 'shotengai', { timeout: 20 }),
    ...mouthToLadder(),
    ...ladderFoot(),
    shot('m18_beat2_ladder'),
    // Up once he has left his west lamp walking east (his back to the ladder all the way to his east lamp and through its
    // check), then in under the landing's vent while he walks west past it to his west lamp and back east.
    waitUntil('the worker walking east from his west lamp', walking(1, WEST_STOP + 0.3), { timeout: 120 }),
    ...ladderClimb(),
    // The camera turned east along the walkway, then a few steps east along its middle (a sneak: he is up at his east lamp
    // 2.5 m on), onto the roof proper.
    face({ yaw: Math.PI / 2 }),
    goto([30.0, LANE_Z], { tol: 0.12, timeout: 15, mode: 'sneak' }),
    waitUntil('the parts objective', (w) => objective(M18.parts)(w) || done(M18.parts)(w), { timeout: 8 }),
    // Still a moment (the run's checkpoint still is taken within 2 s of the checkpoint).
    wait(2.5),
    shot('m18_beat2_walkway'),
    hideUntil('hide_roof_vent', checking(WEST_STOP, 8), { at: 'roof_vent', timeout: 90, promptTimeout: 20, shot: 'm18_beat3_vent' }),
    ...ventOut(),

    // Beat 3: the spring by his east stop while he looks up at the west lamp (a sneak while within earshot of him: steps carry
    // on the steel grating), then east past his round to the walkway's end.
    goto([30.6, LANE_Z], { tol: 0.15, timeout: 15, mode: 'sneak' }),
    ...roofPart('spring', took('spring'), 'walk', 'm18_beat3_spring'),
    goto([37.85, LANE_Z], { tol: 0.15, timeout: 20 }),
    // The LED bead past his east stop while he looks up at the east lamp (3.6 m off, facing the north rail).
    waitUntil('the worker at his east lamp', checking(EAST_STOP, 7), { timeout: 90 }),
    ...roofPart('led', took('led'), 'walk', 'm18_beat3_led'),
    goto([37.85, LANE_Z], { tol: 0.15, timeout: 10, mode: 'sneak' }),
    // West behind him to the landing; in under the vent while he looks up at the west lamp; out once he has walked east past
    // it: the wire coil by the landing while he walks to and checks his east lamp, then straight down the ladder.
    waitUntil('the worker walking west', (w) => walking(-1, 32.2)(w) || checking(WEST_STOP)(w), { timeout: 90 }),
    goto([31.0, LANE_Z], { tol: 0.15, timeout: 40, holdWhile: tooClose }),
    goto([ROOF_VENT_X, LANE_Z], { tol: 0.12, timeout: 40, mode: 'sneak', holdWhile: tooClose }),
    hideUntil('hide_roof_vent', walking(1, 30.4), { at: 'roof_vent', timeout: 90, promptTimeout: 20 }),
    ...ventOut(),
    ...roofPart('coil', took('coil'), 'sneak', 'm18_beat3_coil', true),
    waitUntil('the return objective', (w) => objective(M18.back)(w) || done(M18.parts)(w), { timeout: 6 }),

    // Beat 4: down the ladder while he is at his east lamp, back through the alley mouth; the alley's route A to AC4, the
    // crates, the vent.
    ...ladderDown(),
    ...ladderToMouth(),
    waitUntil('in the alley', (w) => w.region() === 'back_alley', { timeout: 20 }),
    ...routeOverFlood(),
    ...cratesPastCat(),
    goto('denki_vent', { tol: 0.06, timeout: 8 }),
    waitUntil('the end talk', endTalk, { timeout: 10 }),
    shot('m18_beat4_vent'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
