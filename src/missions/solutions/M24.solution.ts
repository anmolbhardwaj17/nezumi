import { cutscene, goto, hideUntil, shot, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { STAIRS_HIDE, M24 } from '../m24/data';
import { stoveUp } from './kitchenRoutes';
import { CORD } from '../../world/regions/ramen_kitchen/layout';
import { STAIRS_FRONT, LANE_SOUTH, laneSafe, stairsToStoop, fetchKitten, feedKitten, kittenInBasket, fishCakeToDoor, kittenAsleep, kittenClose, kittenFollowing, leadToStairs, shelfToFishCake, waitFloor, waitHigh } from './m24Routes';

/** Where `stoveUp` starts the climb (its `cordFoot`): the floor in front of the cord. */
const CORD_FOOT: [number, number] = [CORD.x, CORD.z + 0.3];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const inAlley = (w: World): boolean => w.region() === 'back_alley' && w.state().player?.grounded === true;
/** The old cook went back in (the script's `cook_gone`, a player hears the door). */
const cookIn = (w: World): boolean => done(M24.hide)(w) || w.events().some((e) => e.type === 'mission:event' && (e.data as { type?: string } | undefined)?.type === 'cook_gone');

/**
 * Solution for M24 "Thirty Years of Rain" (input only; nothing here moves or places the rat). The old cook walks M02's north
 * lane in the kitchen; the bot waits for his back as M02's does (`m24Routes.caution`).
 * Beat 1: from the floor drain to the sink counter and up the cord (P2-067 route 1's first leg: the counter); the cook's lane
 * is crossed in one go from a wait south of it (P4-087).
 * Beat 2: along counter A, onto the spice shelf's low board, a hop onto the stove's back shelf, off its east end onto counter
 * B and the fish cake from the old cook's board.
 * Beat 3: down by the fridge, south along the east lane, west along the south wall and out under the back door; the fish cake
 * given at the kitten's basket on the stoop; the kitten led up the alley to the stairs at a walk (it waits whenever it falls 0.9 m
 * behind).
 * Beat 4: the old cook steps out of the back door: hidden under the stairs with the kitten tucked in, until he goes back in.
 * Beat 5: back west, a hop onto the stoop, still by the door: the kitten curls up against him. Old Tetsu's narration, then the
 * den scene (M24_broth, watched to its end with a still per shot). About 4 to 5 minutes of mission clock.
 */
export const M24_SOLUTION: Solution = {
  steps: [
    // Beat 1: the sepia kitchen, the cry through the back door.
    waitUntil('the climb objective', objective(M24.climb), { timeout: 15 }),
    waitUntil('the cook to be there', (w) => w.guard('cook') !== null, { timeout: 10 }),
    wait(1.0),
    shot('m24_beat1_kitchen'),
    // P4-087: wait south of the old cook's lane until the way across to the cord is clear, then cross in one go: under load the
    // bot held half way across, in his lane, and he walked into it (caught).
    goto(LANE_SOUTH, { tol: 0.08, timeout: 30, holdWhile: waitFloor(CORD_FOOT) }),
    ...stoveUp(laneSafe(waitHigh)).slice(0, 3),
    waitUntil('up on counter A', (w) => done(M24.climb)(w), { timeout: 6 }),
    shot('m24_beat1_counter'),

    // Beat 2: the stove run to the old cook's board on counter B (his eyes only up here).
    ...stoveUp(waitHigh).slice(3),
    // Off the back shelf onto counter B: the old cook's board ahead (a still), then the fish cake.
    ...shelfToFishCake().slice(0, 5),
    shot('m24_beat2_board'),
    ...shelfToFishCake().slice(5),
    shot('m24_beat2_fish_cake'),

    // Beat 3: down, across the kitchen to the back door, out; the basket.
    ...fishCakeToDoor(),
    waitUntil('the alley', inAlley, { timeout: 30 }),
    waitUntil('the feed objective', (w) => objective(M24.feed)(w) || done(M24.feed)(w), { timeout: 10 }),
    wait(0.8),
    shot('m24_beat3_basket'),
    ...feedKitten(),
    waitUntil('the fish cake given', done(M24.feed), { timeout: 4 }),
    wait(1.2),
    shot('m24_beat3_eating'),
    waitUntil('the kitten out and following', kittenFollowing, { timeout: 12 }),
    wait(0.8),
    ...leadToStairs().slice(0, 2),
    shot('m24_beat3_follow'),
    ...leadToStairs().slice(2),
    // Still in front of the stairs while the objective's still is taken (the camera settles behind the rat). verify polls
    // for it every 2 s of wall clock (up to 8 s of mission clock at time scale 4): a shorter wait let the still catch the walk
    // in under the landing, the rat big and high under the objective tracker (P4-029 attempt 2). The cook stands at the
    // door up to COOK_STAND_MAX (20 s), so there is time to hide after it.
    waitUntil('the hide objective', (w) => objective(M24.hide)(w) || done(M24.hide)(w), { timeout: 10 }),
    wait(10),

    // Beat 4: the cook comes out: tucked in under the stairs with the kitten until he goes back in.
    waitUntil('the kitten close', kittenClose(0.8), { timeout: 10 }),
    hideUntil(STAIRS_HIDE, cookIn, { at: STAIRS_FRONT, promptTimeout: 16, timeout: 60, shot: 'm24_beat4_hide' }),
    // Seen by the cook, the kitten ran back to its basket: fetched from the floor in front of the stoop.
    when(kittenInBasket, fetchKitten()),
    waitUntil('the hide done', done(M24.hide), { timeout: 15 }),

    // Beat 5: home to the stoop; the kitten falls asleep against him.
    waitUntil('the kitten following', kittenFollowing, { timeout: 15 }),
    ...stairsToStoop(),
    waitUntil('the kitten asleep against him', (w) => kittenAsleep(w) || done(M24.sleep)(w), { timeout: 30 }),
    wait(1.5),
    shot('m24_beat5_sleep'),
    waitUntil('the end talk', (w) => objective(M24.end)(w) || objective(M24.broth)(w) || w.mission().status === 'complete', { timeout: 10 }),
    // The den scene after old Tetsu's narration. No step between: a cutscene playing when a step starts is watched first.
    cutscene({
      start: 40,
      timeout: 120,
      shots: [
        { name: 'm24_cut_s1_stove', shot: 'M24_broth_s1', after: 2.4 },
        { name: 'm24_cut_s2_miso', shot: 'M24_broth_s2', after: 3.0 },
        { name: 'm24_cut_s3_tetsu', shot: 'M24_broth_s3', after: 2.5 },
        { name: 'm24_cut_s4_haru', shot: 'M24_broth_s4', after: 2.5 },
        { name: 'm24_cut_s5_wide', shot: 'M24_broth_s5', after: 3.0 },
      ],
    }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
