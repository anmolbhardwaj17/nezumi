import { face, goto, shot, wait, waitUntil, hideUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import type { GuardInfo } from '../../actors/ai/guard';
import type { RoofPartId } from '../../world/regions/shotengai/layout';
import { LAMP_STOP, M18, PARTS, WORKER_ID, WORKER_STOPS } from '../m18/data';
import { courseHook, courseUp, courseZip, LANE_Z, ladderClimb, ladderFoot, landingToArcadeBack, mouthToLadder, roofPart, ventOut } from './m18Routes';
import { CONNECTOR_WAIT } from './M02.solution';
import { atOutro, outroStills } from './talkStills';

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

/**
 * Solution for M18 "Denki's Toy" (input only; nothing here moves or places the rat). The back alley in heavy rain (the
 * flooded floor is a gate, P4-056): route C, the Thread-Line test course (`m18Routes`: the crates, the towel onto AC4, the
 * line at hook_ac_s pumped 2 s and a jump off the far turn onto AC5, the laundry zip line west down the alley onto the
 * arcade's back landing), then the back door. The arcade: across to the walkway ladder; up it once the worker has left his
 * west lamp walking east (his back to it), in under the landing's vent while he checks his east lamp and walks back west past
 * it. The roof, each part while he looks up at a lamp (his band then misses the deck near him, P3-012) or walks away: the
 * spring from the hook under the x 32 tie (a pumped swing out over the arcade, the let go over the deck) while he is at the
 * west lamp, then east past his round, the wire coil picked up off the grating on the way (P4-056); the LED bead from the hook
 * by the x 36 tie (a climb up the line) while he is at the east lamp; then Denki at the roof hatch (the mission ends there).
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
    shot('m18_beat1_landing'),
    waitUntil('the course done', done(M18.zip), { timeout: 16 }),

    // Beat 2: from the landing in through the arcade's back door, across the arcade to the walkway ladder.
    ...landingToArcadeBack(),
    waitUntil('in the arcade', (w) => w.region() === 'shotengai', { timeout: CONNECTOR_WAIT }),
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
    // P7-172: the walkthrough: the step text says go now (he looks up at the lamp by the ladder).
    shot('m18_walk_spring_go'),

    // Beat 3: the spring by his east stop while he looks up at the west lamp (a sneak while within earshot of him: steps carry
    // on the steel grating), then east past his round to the walkway's end.
    goto([30.6, LANE_Z], { tol: 0.15, timeout: 15, mode: 'sneak' }),
    ...roofPart('spring', took('spring'), 'walk', 'm18_beat3_spring', false, 'm18_walk_spring_aim'),
    // East past his round along the walkway's middle: the wire coil off the grating on the way (P4-056).
    goto([33.9, LANE_Z], { tol: 0.15, timeout: 20 }),
    shot('m18_beat3_coil'),
    goto([37.85, LANE_Z], { tol: 0.15, timeout: 20 }),
    waitUntil('the wire coil', took('coil'), { timeout: 3 }),
    // The LED bead past his east stop while he looks up at the east lamp (3.6 m off, facing the north rail).
    shot('m18_walk_led_wait'),
    waitUntil('the worker at his east lamp', checking(EAST_STOP, 7), { timeout: 90 }),
    ...roofPart('led', took('led'), 'walk', 'm18_beat3_led', false, 'm18_walk_led_aim'),
    waitUntil('the meet objective', (w) => objective(M18.back)(w) || done(M18.parts)(w), { timeout: 6 }),

    // Beat 4: Denki came up through the roof hatch: the few steps east to him.
    goto('roof_end', { tol: 0.08, timeout: 15, mode: 'sneak', until: atOutro }),
    waitUntil('the end talk', endTalk, { timeout: 10 }),
    // P7-190: the outro with Denki on the roof, a still per shot.
    ...outroStills('m18', 'M18'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
