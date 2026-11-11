import { face, faceRival, fight, goto, interact, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { AMBUSH_ID, M17, STALL_SCRAPS, TAIL_IDS } from '../m17/data';
import { routeADrop, routeALine, routeAUp } from './m04Routes';
import { crateStair, wireToCounter } from './m17Routes';
import { CONNECTOR_WAIT } from './M02.solution';
import { outroStills } from './talkStills';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const isDone = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const endTalk = (w: World): boolean => w.mission().objective?.id === M17.end || w.mission().status === 'complete';
/** P4-090: line `id` has started (the debug event log's `dialogue:line`; its `data.line` is the line id). */
const lineSaid = (id: string) => (w: World): boolean => w.events().some((e) => e.type === 'dialogue:line' && (e.data as { line?: string | null } | undefined)?.line === id);

/** Both grunts of the tail stand behind Haru on his trail (tail mode), not yet lost. */
const tailBehind = (w: World): boolean => {
  const rats = w.rivals()?.rats ?? [];
  return TAIL_IDS.every((id) => rats.some((r) => r.id === id && r.mode === 'tail'));
};

const scrap = (id: (typeof STALL_SCRAPS)[number]['id']): [number, number] => {
  const s = STALL_SCRAPS.find((x) => x.id === id);
  return s ? [s.pos[0], s.pos[2]] : [0, 0];
};

/**
 * Solution for M17 "Gutter Society" (input only; nothing here moves or places the rat). The arcade: out from the ramen noren
 * into the arcade with the two Dobu-kai grunts tailing (a look back at them), then the arcade's route A, the lantern line
 * (regions.json shotengai notes, `m04Routes`: the drainpipe beside the noren, the ramen awning, the line across the arcade,
 * the tobacconist's awning, the drop onto the cardboard). Up on the awning (2.2 m) they cannot see or follow him: both lose
 * him there within about 6 s (well inside the optional's minute). East down the arcade to the exit. Under the tracks: the
 * stall's three scraps (the charcoal bit by the pillar, the chicken under the grill's front, the tare by its east leg), along
 * the lane past the stall: the ambusher cuts him off by the crate seats and the fight bot wins the fight (input only, `fight`); then
 * gadoshita route A (`m17Routes`: the crate stair, the lantern wire through the grill smoke, the noren rod, the counter).
 */
export const M17_SOLUTION: Solution = {
  steps: [
    // Beat 1: out into the arcade from the noren; the two grunts fall in behind; a look back at them.
    waitUntil('the notice objective', objective(M17.notice), { timeout: 10 }),
    waitUntil('the tail behind', tailBehind, { timeout: 8 }),
    // South into the middle of the arcade under the sodium lamp, then west and back up toward the shop fronts: they come
    // along his trail from the east (they spawn east of the ramen front) and stand out in the lit middle behind him.
    goto([5.8, 0.2], { tol: 0.15, timeout: 15 }),
    goto([3.6, 0.0], { tol: 0.15, timeout: 15 }),
    goto([3.7, -1.3], { tol: 0.12, timeout: 15 }),
    waitUntil('the lose objective', (w) => objective(M17.lose)(w) || isDone(M17.lose)(w), { timeout: 25 }),
    // A step back toward them (they never back off: they just stop) and a look at the two of them under the lamp.
    goto([5.1, -0.75], { tol: 0.12, timeout: 10 }),
    faceRival(TAIL_IDS[1]),
    wait(0.5),
    shot('m17_beat1_tail'),

    // Beat 2: the drainpipe beside the noren, up onto the ramen awning: out of their sight and their reach.
    ...routeAUp(),
    shot('m17_beat2_awning'),
    waitUntil('both grunts lost him', isDone(M17.lose), { timeout: 20 }),
    ...routeALine([wait(0.4), shot('m17_beat2_line')]),
    ...routeADrop(),

    // Beat 3: east down the arcade to the exit (open now) and through to the tracks.
    waitUntil('the exit objective', (w) => objective(M17.exit)(w) || w.region() === 'gadoshita', { timeout: 10 }),
    goto([16.0, 0.4], { tol: 0.3, timeout: 30, mode: 'sprint' }),
    shot('m17_beat3_arcade'),
    goto([30.0, 0.4], { tol: 0.3, timeout: 30, mode: 'sprint' }),
    goto([39.6, 0.0], { tol: 0.2, timeout: 30 }),
    waitUntil('under the tracks', (w) => w.region() === 'gadoshita', { timeout: CONNECTOR_WAIT }),

    // Beat 4: the lane: the stall's three scraps, the grills, the smoke; on past the stall to the crate seats.
    waitUntil('the lane objective', objective(M17.lane), { timeout: 15 }),
    wait(0.6),
    shot('m17_beat4_lane'),
    goto([4.4, 3.7], { tol: 0.12, timeout: 20 }),
    goto([scrap('charcoal_bit')[0], 3.85], { tol: 0.06, timeout: 10 }),
    interact({ focus: 'm17_take_charcoal_bit', at: scrap('charcoal_bit') }),
    wait(1.6),
    // A step back and a look at the stall: the grill over the chicken scrap and the tare drop on the floor.
    goto([6.5, 3.55], { tol: 0.08, timeout: 10 }),
    face([7.2, 4.4]),
    wait(0.4),
    shot('m17_beat4_stall'),
    goto([scrap('chicken_scrap')[0], 3.95], { tol: 0.06, timeout: 10 }),
    interact({ focus: 'm17_take_chicken_scrap', at: scrap('chicken_scrap') }),
    wait(1.6),
    goto([scrap('tare_drop')[0], 3.95], { tol: 0.06, timeout: 10 }),
    interact({ focus: 'm17_take_tare_drop', at: scrap('tare_drop') }),
    wait(1.6),
    goto([7.3, 2.3], { tol: 0.15, timeout: 15 }),
    goto([8.0, 2.2], { tol: 0.12, timeout: 15 }),

    // Beat 5: the ambush in front of the izakaya: the fight (dodge the telegraphed strikes, lunge after the roll).
    waitUntil('the fight objective', objective(M17.fight), { timeout: 25 }),
    faceRival(AMBUSH_ID, { timeout: 3 }),
    shot('m17_beat5_ambush'),
    // P4-067: Ginko's lesson while he stares (each line lights its row of the control strip and puts its prompt on the step).
    wait(3.0),
    shot('m17_lesson_1'),
    wait(3.4),
    shot('m17_lesson_2'),
    // P4-090: the guard line (its row lit on the strip, its prompt as the hint).
    waitUntil('the guard line', lineSaid('M17_337'), { timeout: 30 }),
    wait(1.0),
    shot('m17_lesson_3'),
    fight({ timeout: 90 }),
    waitUntil('the delivery objective', (w) => objective(M17.deliver)(w) || endTalk(w), { timeout: 10 }),
    shot('m17_beat5_won'),

    // Beat 6: gadoshita route A up to the counter: the crate stair, the lantern wire, the noren rod.
    ...crateStair(),
    ...wireToCounter([wait(0.4), shot('m17_beat6_wire')]),
    waitUntil('the end talk', endTalk, { timeout: 10 }),
    // P7-190: the outro on the counter (Ginko on the radio), a still per shot.
    ...outroStills('m17', 'M17'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
