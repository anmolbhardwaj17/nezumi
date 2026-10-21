import { chase, cutscene, faceRival, fight, goto, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { GRUNT_IDS, M20, THIEF_ID } from '../m20/data';
import { M11_CIG_BOX } from '../../world/regions/pachinko/layout';
import { boxToLee, cabinetToBox, chimneyUp, conduitUp, ductToCabinet, ductToEnd, entranceToGap, topToConduit } from './m11Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const isDone = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
/** The thief has the capsule (he is out with it: the grab). */
const grabbed = (w: World): boolean => (w.rivals()?.rats ?? []).some((r) => r.id === THIEF_ID);
/** The staff room's open floor south of the desk and the cabinet (the fight bot rolls sideways rather than into a wall). */
const ROOM_FLOOR = { min: [16.0, 6.25] as [number, number], max: [19.0, 8.45] as [number, number] };
/** Meters (flat) to the nearest grunt still on its feet. */
const nearestGrunt = (w: World): number => {
  const p = w.pos();
  if (!p) return Infinity;
  return (w.rivals()?.rats ?? []).filter((r) => (GRUNT_IDS as readonly string[]).includes(r.id) && r.alive).reduce((m, r) => Math.min(m, Math.hypot(r.pos[0] - p[0], r.pos[2] - p[2])), Infinity);
};
/** Grunt `id` on its feet within `d` m (flat). */
const gruntNear = (id: string, d: number) => (w: World): boolean => {
  const p = w.pos();
  const r = (w.rivals()?.rats ?? []).find((x) => x.id === id && x.alive);
  return !!p && !!r && Math.hypot(r.pos[0] - p[0], r.pos[2] - p[2]) < d;
};
/** The grab happened (the thief has the capsule: the mission's own event, as the lines say it). */
const grabEvent = (w: World): boolean => w.events().some((e) => e.type === 'mission:event' && (e.data as { type?: string } | undefined)?.type === 'thief_grab');
/** The grunts are out (spawned for the ambush). */
const gruntsOut = (w: World): boolean => (w.rivals()?.rats ?? []).some((r) => (GRUNT_IDS as readonly string[]).includes(r.id));

/**
 * Solution for M20 "The Ambush" (input only; nothing here moves or places the rat). Beat 1: "Machines, duct, bagman": the
 * pachinko parlour's route B, "chimney and duct" (layout.ts ROUTES.B, `m11Routes`) through the empty hall: the west aisle into
 * island B's service gap, wall kicks up its chimney, the steel top east, the conduit into the tin duct, along it into the
 * staff room, out onto the steel cabinet, the desk, the floor in the desk's lee. Beat 2: the three grunts step in by the staff
 * room door; the fight bot (input only, `fight`) fights them until the grab (two beaten: the optional's five hits on the way).
 * Beat 3: the chase bot (`chase`) follows the thief out of the staff room, round the machine rows and out the back exit; out
 * after him, and down the flooded alley to the drain. Beat 4: into the culvert after him, down to the storm drains, the Chapter
 * 2 finale cutscene (P3-036: CH2_end, watched to its end with a still per shot and per chapter card).
 */
export const M20_SOLUTION: Solution = {
  steps: [
    // Beat 1: the empty hall, route B up into the duct and along it into the staff room.
    waitUntil('the staff objective', objective(M20.staff), { timeout: 10 }),
    wait(1.0),
    shot('m20_beat1_start'),
    goto([1.0, 1.0], { tol: 0.15, timeout: 20 }),
    goto([1.0, 3.2], { tol: 0.15, timeout: 20 }),
    shot('m20_beat1_hall'),
    ...entranceToGap(),
    ...chimneyUp(),
    ...topToConduit(),
    ...conduitUp(),
    goto([11.9, 8.3], { tol: 0.1, timeout: 8 }),
    shot('m20_beat1_duct'),
    ...ductToEnd(),
    ...ductToCabinet(),
    ...cabinetToBox([M11_CIG_BOX.x, M11_CIG_BOX.z]),
    ...boxToLee(),

    // Beat 2: the ambush in the staff room: they stare, then the fight until the thief grabs the capsule.
    waitUntil('the ambush', gruntsOut, { timeout: 6 }),
    // Out of the desk's lee onto the room's open floor while they stare (room to dodge, no cabinet corner at his back).
    goto([17.4, 7.3], { tol: 0.12, timeout: 8 }),
    faceRival(GRUNT_IDS[0], { timeout: 3 }),
    waitUntil('the fight objective', (w) => objective(M20.ambush)(w) || isDone(M20.ambush)(w), { timeout: 15 }),
    // As the stare ends and they come in (the nearest about a meter off).
    waitUntil('a grunt close', (w) => gruntNear(GRUNT_IDS[0], 1.2)(w) || nearestGrunt(w) < 0.8, { timeout: 12 }),
    faceRival(GRUNT_IDS[0], { timeout: 1 }),
    shot('m20_beat2_ambush'),
    fight({ timeout: 90, until: (w) => grabbed(w) || isDone(M20.ambush)(w), arena: ROOM_FLOOR }),
    // The thief darts in and takes the capsule off the floor: a look at him with it.
    // (A still the moment he has it: he is at the capsule, a step from Haru, the grunts turning to run.)
    waitUntil('the grab', grabEvent, { timeout: 5 }),
    shot('m20_beat2_grab'),

    // Beat 3: after the thief at once: out of the staff room, round the machine rows, out the back exit; down the alley.
    chase(THIEF_ID, {
      timeout: 90,
      shots: [
        // Down the middle aisle between the machine rows (Haru in the hall behind him), and east along the back aisle past
        // the ball boxes (Haru round island B's end behind him).
        { name: 'm20_beat3_rows', box: [2.5, 5.4, 6.5, 6.6], near: 5.6 },
        { name: 'm20_beat3_back', box: [8.0, 9.8, 12.2, 10.8], near: 5.6 },
      ],
    }),
    waitUntil('the thief out the back', isDone(M20.chase), { timeout: 15 }),
    goto('back_exit', { tol: 0.12, timeout: 25, mode: 'sprint' }),
    waitUntil('the alley', (w) => w.region() === 'back_alley', { timeout: 30 }),
    chase(THIEF_ID, {
      timeout: 60,
      shots: [
        { name: 'm20_beat3_alley', at: 4.5, near: 5.6 },
        // At the culvert as he dives (the alley's lamp behind, the drain's mouth ahead).
        { name: 'm20_beat4_drain', box: [11.4, -1.5, 13.0, -0.4], near: 5.6 },
      ],
    }),
    waitUntil('the dive', isDone(M20.alley), { timeout: 15 }),

    // Beat 4: into the culvert after him, down into the storm drains; the finale cutscene.
    // In front of the culvert first (the flood carries a rat east past it), then into its mouth.
    // (Against the flood: a walk barely makes way in it, a sprint does.)
    goto([12.5, -0.45], { tol: 0.15, timeout: 20, mode: 'sprint' }),
    goto('drain_entrance', { tol: 0.12, timeout: 20, mode: 'sprint' }),
    waitUntil('the storm drains', (w) => w.region() === 'storm_drains', { timeout: 30 }),
    // P3-036: arriving on the landing reaches the grate; the cutscene starts once the rat stands still. A still per shot while
    // its line is up (the thief in the air off the lip, the rings, the edge, the bubbles, Gonzo risen, his key line, the end
    // lines) and one per chapter card. No step between: a cutscene playing when a step starts is watched to its end.
    cutscene({
      start: 20,
      timeout: 240,
      shots: [
        { name: 'm20_cut_s1_dive', shot: 'CH2_end_s1', after: 1.3 },
        { name: 'm20_cut_s2_rings', shot: 'CH2_end_s2', after: 1.6 },
        { name: 'm20_cut_s3_edge', shot: 'CH2_end_s3', after: 2.0 },
        { name: 'm20_cut_s4_bubbles', shot: 'CH2_end_s4', after: 2.6 },
        { name: 'm20_cut_s5_rise', shot: 'CH2_end_s5', after: 4.5 },
        { name: 'm20_cut_s6_gonzo', shot: 'CH2_end_s6', after: 3.0 },
        { name: 'm20_cut_s7_alone', shot: 'CH2_end_s7', after: 3.5 },
        { name: 'm20_cut_card_ch2_complete', shot: 'CH2_card_complete', after: 0, wait: 1.6 },
        { name: 'm20_cut_card_ch3', shot: 'CH2_card_next', after: 0, wait: 1.6 },
      ],
    }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 30 }),
  ],
};
