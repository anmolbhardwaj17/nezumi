import { hideUntil, interact, retry, shot, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { ATTENDANT_ID, M26, MORI_ID, MORI_LOCKER_AT, PAGE_FREE_AT, PAGE_ITEM } from '../m26/data';
import { atOutro, outroStills } from './talkStills';
import { BENCH_SOUTH, benchToHall, dropToL12, entranceToTowel, hallToSteam, inLocker, steamToSlide, intoSlit, outOfSlit, pipeCheese, sumpToDrain, tapGnaw, toBench, topsToL12, towelUp } from './m26Routes';

const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));
/** The attendant's stop in front of the lockers (sento/index.ts `att_lockers`): she scrubs there facing the doors for 6 s. */
const ATT_LOCKERS: [number, number, number] = [7.6, 0, 1.3];

/** The attendant is in the bath hall and walking or scrubbing deeper in (her next stop is in the hall, not the glass door). */
const attendantInHall = (w: World): boolean => {
  const g = w.guard(ATTENDANT_ID);
  if (!g) return true;
  return g.pos[2] > 5.4 && (g.goal === null || g.goal[2] > 5.4);
};

/** She is near locker 12's front (in reach of a rat coming out of its slit): a rat in the box waits for her to go. */
const attendantAtLockers = (w: World): boolean => {
  const g = w.guard(ATTENDANT_ID);
  return !!g && g.pos[2] < 2.6 && flat(g.pos, [6.2, 0, 0.7]) < 2.6;
};
/** Mori is close to his locker: no more waiting in the box (out now, whoever is about). */
const moriClose = (w: World): boolean => {
  const m = w.guard(MORI_ID);
  return !!m && flat(m.pos, MORI_LOCKER_AT) < 2.2;
};
/** Mori stands at his locker (his back to the room). */
const moriAtLocker = (w: World): boolean => {
  const m = w.guard(MORI_ID);
  return !!m && flat(m.pos, MORI_LOCKER_AT) < 0.5;
};

/**
 * The cue to leave the bench: Mori stands at his locker and the attendant has just come to her stop in front of the lockers
 * (both with their backs to the room for the next 6 s or more, the bath hall empty of her for some 12 s more). Seen away
 * first, then there: an arrival, not the end of a stop the bot came in on.
 */
const leaveBench = (): ((w: World) => boolean) => {
  let away = false;
  return (w) => {
    const g = w.guard(ATTENDANT_ID);
    if (!g) return moriAtLocker(w);
    const there = flat(g.pos, ATT_LOCKERS) < 0.45;
    if (!there) away = true;
    return moriAtLocker(w) && away && there;
  };
};

/**
 * Solution for M26 "Steam" (input only; nothing here moves or places the rat, Mori, the attendant or the bathers).
 * Beat 1: through the noren into the changing room, past the bather dozing on the bench, up the bath towel at the lockers'
 * west end onto the locker tops (route A: out of the attendant's sight), east along them out onto the hot water pipe for the
 * wedge on it and back over locker 12. When the attendant has gone on into the bath hall, a soft drop in front of locker 12.
 * Beat 2: into the box through the slit. Beat 3: taps of gnaw, waiting on each noise pulse (the tear meter stays under a
 * quarter), until the page is out whole (Mori gets up for his locker halfway); the page taken in the teeth.
 * Beat 4: out of the slit (waiting while the attendant scrubs in front of the lockers), under the bench to hide while Mori
 * walks to his locker; when he stands at it and the attendant has just come to her stop there (both backs turned), out
 * through the glass door into the bath hall, along its east aisle into the steam by the drain, down the drain slide into the
 * sump: drain_channel; the end talk. The page whole (the optional). About 3 to 4 minutes of mission clock.
 * verify takes each objective's and checkpoint's still up to 8 s of mission clock late: the bot stands still about 9 s after
 * the ones whose next move changes the framing (P4-029).
 */
export const M26_SOLUTION: Solution = {
  steps: [
    // Beat 1: the entrance, Ginko's opening.
    waitUntil('the lockers objective', objective(M26.lockers), { timeout: 15 }),
    wait(1.0),
    shot('m26_beat1_entrance'),
    ...entranceToTowel(),
    shot('m26_beat1_towel'),
    ...towelUp(),
    ...topsToL12(),
    ...pipeCheese(),
    // The attendant on into the bath hall: the lockers' lane is empty for a good while.
    waitUntil('the attendant in the bath hall', attendantInHall, { timeout: 90 }),
    ...dropToL12(),
    waitUntil('the lockers objective done', done(M26.lockers), { timeout: 4 }),
    // The checkpoint's still in front of locker 12 (cp_lockers).
    wait(9),
    shot('m26_beat2_slit'),

    // Beat 2: the slit.
    ...intoSlit(),
    waitUntil('inside locker 12', (w) => done(M26.slit)(w) && inLocker(w), { timeout: 4 }),
    wait(1.0),
    shot('m26_beat2_inside'),

    // Beat 3: the slow gnaw, then the page into the teeth.
    ...tapGnaw({ shotAt: { progress: 0.5, name: 'm26_beat3_gnaw' } }),
    wait(0.6),
    shot('m26_beat3_page'),
    retry([interact({ at: [PAGE_FREE_AT[0], PAGE_FREE_AT[2]], timeout: 6 }), waitUntil('the page taken', done(M26.page), { timeout: 2 })], done(M26.page), { tries: 4 }),
    waitUntil('the page in the teeth', (w) => w.state().player?.carrying === PAGE_ITEM, { timeout: 2 }),

    // Beat 4: out before Mori opens his locker; hide under the bench while he walks past.
    waitUntil('the lockers clear of the attendant', (w) => !attendantAtLockers(w) || moriClose(w), { timeout: 25 }),
    ...outOfSlit(),
    waitUntil('out of the box', done(M26.out), { timeout: 4 }),
    shot('m26_beat4_out'),
    ...toBench(),
    hideUntil('hide_bench', leaveBench(), { at: BENCH_SOUTH, timeout: 120, shot: 'm26_beat4_bench' }),
    ...benchToHall(),
    ...hallToSteam(),
    shot('m26_beat4_steam'),
    ...steamToSlide(),
    shot('m26_beat4_sump'),
    ...sumpToDrain(atOutro),
    // P7-180: the outro (the page in his teeth, Ginko on the radio, down the drain), a still per shot.
    ...outroStills('m26', 'M26'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
