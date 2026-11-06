import { cutscene, guardFacingAway, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { DOCK_MAN, M46 } from '../m46/data';
import { braced, chew, clearFor, doorToLee, downTheCable, leeToRow, onQuayNow, overTheBands, rowToOpen, sternJump, toCable, toDoor, toEast, toGate, toTetsu, toWest, upRopeA, upTheCrane, upTheStair, windQuiet } from './m46Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;

/**
 * Solution for M46 "Typhoon Warning" (input only; nothing here moves or places the rat, the staff, the gusts or the boat). Route A
 * "pallets and strapping bands" to warehouse_door; the shed's lee (d_lee) for a gust; d_row, the open floor by crane_base for a gust held on
 * a sneak; route D "the crane base and its cable" (crane_base, d_roof, d_cable) to mooring_rope_a, up it to rail_a; the three
 * strings; the stern jump; the cutscene.
 */
export const M46_SOLUTION: Solution = {
  steps: [
    waitUntil('the door step', objective(M46.door), { timeout: 10 }),
    wait(1.0),
    shot('m46_beat1_start'),
    ...upTheStair(),
    ...overTheBands(),
    shot('m46_beat1_floor'),
    ...toDoor(),
    waitUntil('the shelter step', objective(M46.shelter), { timeout: 10 }),
    wait(0.6),
    shot('m46_beat1_door'),
    ...doorToLee(),
    shot('m46_beat1_lee'),
    waitUntil('a gust seen out in the lee', objective(M46.brace), { timeout: 30 }),
    ...leeToRow(),
    shot('m46_beat1_row'),
    waitUntil('the wind drops', windQuiet, { timeout: 12 }),
    ...rowToOpen(),
    shot('m46_beat1_open'),
    ...braced(objective(M46.rope)),
    waitUntil('the rope step', objective(M46.rope), { timeout: 2 }),
    ...upTheCrane(),
    ...braced(clearFor(3), 16),
    shot('m46_beat2_roof'),
    ...toCable(),
    ...downTheCable(),
    waitUntil('the climb step', objective(M46.deck), { timeout: 8 }),
    shot('m46_beat2_rope'),
    waitUntil('the man on the quay looks away', guardFacingAway(DOCK_MAN), { timeout: 40 }),
    ...upRopeA(),
    waitUntil('the cage step', objective(M46.tetsu), { timeout: 8 }),
    shot('m46_beat2_deck'),
    ...toTetsu(),
    shot('m46_beat3_cage'),
    ...chew(),
    waitUntil('the others step', objective(M46.others), { timeout: 6 }),
    wait(1.4),
    shot('m46_beat3_freed'),
    wait(1.6),
    ...toWest(),
    shot('m46_beat3_west'),
    ...chew(),
    wait(2.8),
    ...toEast(),
    shot('m46_beat3_east'),
    ...chew(),
    waitUntil('the dock step', objective(M46.dock), { timeout: 8 }),
    ...toGate(),
    shot('m46_beat4_gate'),
    waitUntil('a gap in the wind', clearFor(3), { timeout: 14 }),
    ...sternJump(),
    waitUntil('on the quay', onQuayNow, { timeout: 4 }),
    shot('m46_beat4_quay'),
    cutscene({ start: 12, shots: [{ name: 'm46_cut_s1_lip', shot: 'M46_tetsu_s1', after: 2.0 }, { name: 'm46_cut_s2_two', shot: 'M46_tetsu_s2', after: 2.5 }, { name: 'm46_cut_s3_turns', shot: 'M46_tetsu_s3', after: 2.0 }, { name: 'm46_cut_s4_goes', shot: 'M46_tetsu_s4', after: 2.0 }, { name: 'm46_cut_s5_alone', shot: 'M46_tetsu_s5', after: 2.5 }] }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
