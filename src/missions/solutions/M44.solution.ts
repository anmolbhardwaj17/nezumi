import { cutscene, goto, optionally, shot, squeak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { CONNECTOR_ID, HARBOR_ID, M44 } from '../m44/data';
import { saidLine } from './m43Routes';
import { beltToDock, biteCable, biteWires, boxToAisle, cageRoomClear, chewTrap, dockToLip, lineOntoBelt, rideBelt, roundAtDoor, routeC, throughCulvert, toBox, toDoorSide, toNorthAisle, toTrap, toWheel, toWires, turnWheel, yardToFloor } from './m44Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const line = (w: World): number => w.prisoners()?.counts.line ?? 0;

/**
 * Solution for M44 "Cages" (input only; nothing here moves or places the rat, the staff or the line). The wires under the desk; past
 * the round man to the wheel; the north aisle, the last trap's string; route C "over the office" alone to the hall's box; out by
 * the office slot, round to the prisoners; the squeak; route E "the escort route" with the line: the belt, the dock's lip, the
 * culvert, the yard, the warehouse floor; the empty cage's scene.
 */
export const M44_SOLUTION: Solution = {
  steps: [
    waitUntil('the wires step', objective(M44.wires), { timeout: 10 }),
    wait(1.0),
    shot('m44_beat1_screens'),
    ...toWires(),
    shot('m44_beat1_wires'),
    ...biteWires(),
    waitUntil('the wheel step', objective(M44.valve), { timeout: 6 }),
    shot('m44_beat1_cut'),
    ...toDoorSide(),
    // Ginko's wheel line and Denki's reply (a player listens; a soft wait: a line pushed out never holds the run up).
    optionally([waitUntil('Denki on the wheel', saidLine('M44_160'), { timeout: 30 })]),
    wait(2.0),
    waitUntil('the round man at the cage room door', roundAtDoor, { timeout: 60 }),
    ...toWheel(),
    shot('m44_beat2_wheel'),
    ...turnWheel(),
    waitUntil('the cage room step', objective(M44.north), { timeout: 6 }),
    wait(1.2),
    shot('m44_beat2_rain'),
    waitUntil('the staff past the hall door', cageRoomClear, { timeout: 70 }),
    ...toNorthAisle(),
    waitUntil('the last cage step', objective(M44.lock), { timeout: 8 }),
    shot('m44_beat3_aisle'),
    ...toTrap(),
    shot('m44_beat3_trap'),
    ...chewTrap(),
    waitUntil('the talk', objective(M44.talk), { timeout: 8 }),
    wait(1.5),
    shot('m44_beat3_freed'),
    waitUntil('the hall step', objective(M44.fuse), { timeout: 60 }),
    ...routeC(),
    shot('m44_beat3_hall'),
    ...toBox(),
    shot('m44_beat3_box'),
    ...biteCable(),
    waitUntil('the gather step', objective(M44.gather), { timeout: 6 }),
    ...boxToAisle(),
    waitUntil('by the prisoners', objective(M44.gather), { timeout: 4 }),
    shot('m44_beat3_back'),
    squeak(),
    waitUntil('all eight in the line', (w) => line(w) === 8, { timeout: 12 }),
    waitUntil('the belt step', objective(M44.belt), { timeout: 6 }),
    wait(1.0),
    ...lineOntoBelt(),
    shot('m44_beat3_belt'),
    ...rideBelt(),
    shot('m44_beat3_ride'),
    waitUntil('the dock step', objective(M44.dock), { timeout: 6 }),
    ...beltToDock(),
    shot('m44_beat3_dock'),
    squeak(),
    ...dockToLip(),
    waitUntil('the culvert', (w) => w.region() === CONNECTOR_ID, { timeout: 60 }),
    ...throughCulvert(),
    waitUntil('the harbor', (w) => w.region() === HARBOR_ID, { timeout: 60 }),
    waitUntil('the yard', objective(M44.floor), { timeout: 12 }),
    goto([3.9, 9.5], { tol: 0.2, timeout: 8 }),
    wait(0.6),
    shot('m44_beat4_yard'),
    ...yardToFloor(),
    cutscene({ start: 12, shots: [{ name: 'm44_cut_s1_cage', shot: 'M44_empty_s1', after: 2.0 }, { name: 'm44_cut_s2_haru', shot: 'M44_empty_s2', after: 1.5 }, { name: 'm44_cut_s3_rats', shot: 'M44_empty_s3', after: 2.0 }] }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
