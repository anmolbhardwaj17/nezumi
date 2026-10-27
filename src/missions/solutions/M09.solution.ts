import { cutscene, goto, hideUntil, interact, optionally, retry, shot, sneak, squeak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { CAPSULE } from '../m04/capsule';
import { CUP_POS, M09, MORI_ID, OFFICER_ID } from '../m09/data';
import { alongStrip, COVER, cupToGap, CUP_FRONT, GAP, GAP_OUT, gapToNoren, STRIP_WEST, stripToCup, toCover } from './m09Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
/** The line `id` has shown since the objective `obj` started (read from the event log, as a player reads the subtitle). */
const lineSince = (id: string, obj: string) => (w: World): boolean => {
  const ev = w.events();
  let i = ev.length - 1;
  while (i >= 0 && !(ev[i]?.type === 'objective_start' && (ev[i]?.data as { id?: string } | undefined)?.id === obj)) i--;
  if (i < 0) return false;
  for (let j = i + 1; j < ev.length; j++) if (ev[j]?.type === 'dialogue:line' && (ev[j]?.data as { line?: string } | undefined)?.line === id) return true;
  return false;
};
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id);
const carrying = (w: World): boolean => w.state().player?.carrying === CAPSULE.id;

/**
 * Seconds until the bicycle officer's next lap starts (0 while he is on stage). A player learns the rhythm from the bell and
 * seeing him pass; the bot reads the same schedule from the guard's state (as M04's).
 */
const lapIn = (w: World): number => {
  const g = w.guard(OFFICER_ID);
  if (!g || !g.bike) return Infinity;
  if (!g.away) return 0;
  return g.bike.nextStart - g.age;
};
const clearFor = (sec: number) => (w: World): boolean => lapIn(w) > sec;

/** Inspector Mori, as a player reads him: where he stands, what he does (walks to a noise, looks round, checks the bikes). */
const mori = (w: World) => w.guard(MORI_ID);
/** He went to look at the squeak: far out by the bikes, east of the strip's west end (the way past him is behind his back). */
const moriAtNoise = (w: World): boolean => {
  const g = mori(w);
  return !!g && g.state === 'investigate' && g.pos[0] > STRIP_WEST[0] + 1.6;
};
/** He is out east checking the noise or the bikes (anything but walking back to his post or standing at it). */
const moriAway = (w: World): boolean => {
  const g = mori(w);
  return !!g && (g.state === 'investigate' || g.state === 'search') && g.pos[0] > CUP_FRONT[0] + 3.2;
};

/**
 * Solution for M09 "The Watcher" (input only; nothing here moves or places the rat). From the alley mouth sneaking in behind
 * the bike rack's rail (the cover: the strip of floor between the rail and the shutters, the parked bikes' front wheels
 * between Haru and Mori) while Ginko names him; the wrapper cutscene. The lure: a squeak from the cover (Mori walks out to it,
 * 6 m from the machine); while he walks, sneaking west along the strip behind the bikes, past him with the bikes between; out
 * under the rail by the cans bin (route B's bike rail runs above: the regions.json route through here) to the coin return
 * while he looks round the noise and checks the bikes; the capsule. Across the arcade between the officer's laps and east
 * along the north fronts into the pawn shop's shutter gap; tucked in until Mori gives up his search round the machine; west
 * along the north fronts to the noren.
 */
export const M09_SOLUTION: Solution = {
  steps: [
    // Beat 1: from the alley mouth in behind the rack, where Ginko names him; the cutscene.
    shot('m09_beat1_start'),
    // The officer's first lap rides past the alley mouth at the start: let him go by east first.
    waitUntil('the officer past the alley mouth', (w) => {
      const g = w.guard(OFFICER_ID);
      return !g || g.away || g.pos[0] > 19.6 || g.pos[2] < 0;
    }, { timeout: 30 }),
    ...toCover(),
    shot('m09_beat1_cover'),
    waitUntil('the cutscene objective', objective(M09.wrapper), { timeout: 40 }),
    cutscene({ start: 6, shots: [{ name: 'm09_cut_wrapper', at: 2.1 }, { name: 'm09_cut_frown', at: 5.6 }] }),

    // Beat 2: the lure lesson, a squeak from the cover; Mori walks out to it.
    waitUntil('the lure objective', objective(M09.lure), { timeout: 10 }),
    // Ginko's lesson first ("Squeak from far away, or knock a can off a ledge"), and Haru's answer.
    optionally([waitUntil('Haru\'s "Squeak on purpose?"', lineSince('M09_230', M09.lure), { timeout: 14 })]),
    wait(1.5),
    retry([goto(COVER, { tol: 0.08, timeout: 6 }), squeak(), waitUntil('Mori to go and look', (w) => done(M09.lure)(w), { timeout: 4 })], done(M09.lure), { tries: 3 }),
    shot('m09_beat2_lured'),
    // Behind the bikes while he walks out along the lane side, then out by the bin to the coin return while he looks round.
    ...alongStrip(),
    waitUntil('Mori out at the noise', (w) => moriAtNoise(w) || moriAway(w), { timeout: 20 }),
    ...stripToCup(),
    waitUntil('Mori still out east', moriAway, { timeout: 25 }),
    shot('m09_beat2_cup'),
    retry([goto(CUP_FRONT, { tol: 0.05, timeout: 10 }), interact({ focus: 'm09_take_capsule', at: [CUP_POS[0], CUP_POS[2]], timeout: 4 })], carrying, { tries: 3 }),

    // Beat 3: across the arcade between laps, along the north fronts into the pawn shop's shutter gap until he gives up.
    waitUntil('the hide objective', objective(M09.hide), { timeout: 10 }),
    waitUntil('a clear arcade for the crossing', clearFor(10), { timeout: 70 }),
    shot('m09_beat3_carry'),
    ...cupToGap(),
    hideUntil('hide_shutter_gap', (w) => done(M09.hide)(w), { at: GAP, timeout: 90, shot: 'm09_beat3_hidden', peekStills: [0.5, 1.5, 3] }),

    // Beat 4: west along the north fronts to the noren between laps.
    waitUntil('the escape objective', objective(M09.escape), { timeout: 10 }),
    sneak(false),
    goto(GAP_OUT, { tol: 0.12, timeout: 10 }),
    waitUntil('a clear arcade for the walk', clearFor(12), { timeout: 70 }),
    shot('m09_beat4_escape'),
    ...gapToNoren(),
    shot('m09_beat4_noren'),
    waitUntil('Ginko and Haru to finish', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
