import { face, optionally, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { AISLE_ID, M43 } from '../m43/data';
import { FINALE_ID } from '../m43/script';
import { talkStills } from './talkStills';
import { benchToFloor, branchToBench, cameraOff, CRATE_CLEAR, ductToBranch, floorToMouth, gasSafe, hoseToAisle, racksToHose, saidLine, throughChamber, upOntoR2a, upTheCrates, upToBars, walkingEast, walkingWest } from './m43Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;

/**
 * Solution for M43 "Kujo Facility" (input only; nothing here moves or places the rat, the staff or the cameras). Route B "the
 * cage rack run" (regions.json kujo_facility): Karasu's brief on the duct; east along the trunk to the branch, off it onto the
 * reagent shelf and the bench; off the bench behind the north lab man's back and out of the lab camera's sweep; a sprint to the
 * corridor; the south chamber at the start of its safe phase (the lamp dark again); up the crates while the main aisle's man
 * walks away; R2a's tops, the jump over the cross aisle, R2b, the wash hose down, tetsu_cage; Tetsu's talk.
 */
export const M43_SOLUTION: Solution = {
  steps: [
    // Beat M42 moved in: Karasu's brief at the vent mouth.
    waitUntil('the brief', objective(M43.brief), { timeout: 10 }),
    wait(1.0),
    shot('m43_beat1_karasu'),
    waitUntil('the duct step', objective(M43.duct), { timeout: 70 }),
    shot('m43_beat1_vent'),
    // Beat 1: the vent route.
    ...ductToBranch(),
    waitUntil('the lab step', objective(M43.lab), { timeout: 6 }),
    wait(0.6),
    shot('m43_beat2_lab'),
    // Beat 2: staff and cameras.
    ...branchToBench(),
    shot('m43_beat2_bench'),
    waitUntil('the north lab man past and walking west, the camera off the floor', (w) => walkingWest('kujo_lab_n', 5.4)(w) && cameraOff('cam_lab', 6.5, 6.4, 62)(w), { timeout: 120 }),
    ...benchToFloor(),
    ...floorToMouth(),
    waitUntil('the gas step', objective(M43.gas), { timeout: 8 }),
    face({ yaw: Math.PI / 2 }),
    shot('m43_beat3_mouth'),
    // Beat 3: the chamber's clock (the region's route B: the south chamber). A player's first look at the lamp: one whole round of
    // it, red to dark, with Ginko calling it, before going in (a soft wait: a line a catch pushed out never holds the run up).
    optionally([waitUntil('Ginko calls a chamber clear', saidLine('M43_190'), { timeout: 34 })]),
    waitUntil('the south chamber dark again, the aisle man walking east', (w) => gasSafe('gas_south', 2.4)(w) && walkingEast(AISLE_ID, 18.3)(w), { timeout: 150 }),
    shot('m43_beat3_safe'),
    ...throughChamber(),
    ...upTheCrates(),
    waitUntil('the cage room step', objective(M43.tetsu), { timeout: 6 }),
    shot('m43_beat4_racks'),
    // Beat 4: the cage room, Tetsu. The high crate is out of the aisle's sight; the run goes behind the man's back at his east end.
    waitUntil('the aisle man walking east, past the racks head', walkingEast(AISLE_ID, 18.9), { timeout: 40 }),
    ...upOntoR2a(),
    ...racksToHose(),
    shot('m43_beat4_hose'),
    waitUntil('the aisle man just turned west', walkingWest(AISLE_ID, 22.75), { timeout: 40 }),
    ...hoseToAisle([waitUntil('the east camera turned off the sample crate', CRATE_CLEAR, { timeout: 12 })]),
    waitUntil('the climb step', objective(M43.bars), { timeout: 8 }),
    ...upToBars(),
    waitUntil('the talk', objective(M43.talk), { timeout: 45 }),
    ...talkStills('m43', FINALE_ID, 7),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
