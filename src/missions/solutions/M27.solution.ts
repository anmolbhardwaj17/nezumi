import { face, goto, shot, tilt, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { OUT_AC } from '../../world/regions/rooftops/eastLayout';
import { CABLE } from '../../world/regions/rooftops/layout';
import { M27, MORI_ID } from '../m27/data';
import { basketToStairTop, cableEast, ladderToLaundry, lineToNest, nestToCable } from './m22Routes';
import { alongLines, antennaToPlank, bendToWindowUnit, C_PIPES_END, copingToUnit, curbUp, jumpToSill, ladderUp, ontoLaundryLine, overPlank, sillToUnit, toLadder, toRunUp, unitToVent, upToCoping } from './m27Routes';

type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const flat = (a: readonly number[], b: readonly number[]): number => Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

/** Mori now (the tailed man): where he is and his walk's phase, from the tail meter's read (the HUD's eye and the man on screen). */
const mori = (w: World): { pos: [number, number, number]; phase: string; state: string } | null => {
  const t = w.tail?.()?.target;
  if (!t || t.id !== MORI_ID) return null;
  return { pos: t.pos, phase: t.tail?.phase ?? 'walk', state: t.state };
};
/** He slows to look back, looks back, or has noticed something: freeze. */
const moriLooking = (w: World): boolean => {
  const m = mori(w);
  return !!m && (m.phase === 'tell' || m.phase === 'look' || (m.state !== 'patrol' && m.state !== 'idle'));
};
/** Closer to him than `d` m (flat): wait for him to walk on. */
const within = (d: number) => (w: World): boolean => {
  const m = mori(w);
  const p = w.pos();
  return !!m && !!p && flat(m.pos, p) < d;
};
/** Hold still: too close to him (the meter's green starts at 4 m), or he is looking back. */
const holdAlley = (w: World): boolean => moriLooking(w) || within(7.2)(w);
/** On a unit's top its own box hides the street below: never stop there (out on the lines the view is clear). */
const onAUnit = (w: World): boolean => {
  const p = w.pos();
  return !!p && OUT_AC.some((u) => p[0] > u.x0 - 0.06 && p[0] < u.x1 + 0.06);
};
const holdCanyon = (w: World): boolean => !onAUnit(w) && (moriLooking(w) || within(5.6)(w));

/** The cable bridge's gust: a warning or a gust blowing now (a rat on the line stands still through it: still holds). */
const gustOn = (w: World): boolean => {
  const g = w.gusts()?.zones.find((z) => z.id === 'gust_cable_gap');
  const p = w.pos();
  if (!g || !p) return false;
  if (w.state().player?.mode !== 'balance' && (p[0] < CABLE.x0 || p[0] > CABLE.x1)) return false;
  return g.phase !== 'quiet' || g.nextWarning - (w.gusts()?.clock ?? 0) < 0.35;
};
/** A gust just ended (the quiet is ahead): a good moment to step onto the cable. */
const gustJustOver = (w: World): boolean => {
  const gs = w.gusts();
  const g = gs?.zones.find((z) => z.id === 'gust_cable_gap');
  return !g || (g.phase === 'quiet' && g.nextWarning - (gs?.clock ?? 0) > 2.5);
};

/** Up the alley behind him, walking (he walks 0.8 m/s, a walk 1.1), standing still whenever he looks back or is under 7.2 m. */
const follow = (to: P, until?: (w: World) => boolean): Step => goto(to, { tol: 0.15, timeout: 90, holdWhile: holdAlley, ...(until ? { until } : {}) });

/**
 * Solution for M27 "The Inspector's Cat" (input only; nothing here moves or places the rat, Mori or the cat). Beat 1: from the
 * street end up the alley behind Mori, 7 m or more back, still through his look back, until he goes in at the arcade's back
 * door. Beat 2: back to the roof ladder and up it; route A over the roofs (M22's walks: roof A round the hut, the crate stair,
 * the laundry line and the pipe to the nest, the cable bridge after a gust), roof C to the crossing board; over it onto roof
 * D, the three hops onto the north coping, down onto the first outdoor unit over the canyon (Mori walks on below); east along
 * the lagged lines behind him (east route C), 5.6 m or more back, still through his look back, until he is in at his door.
 * Beat 3: up the bend onto the corner, onto the window unit, the double jump over the slot onto his sill: the reveal from the
 * sill. Beat 4: the double jump back onto the window unit, down behind it to the vent: Denki's firecracker; the end talk.
 * verify takes each objective's and checkpoint's still up to 8 s of mission clock late: the bot stands still about 9 s after
 * the ones whose next move changes the framing (P4-029).
 */
export const M27_SOLUTION: Solution = {
  steps: [
    // Beat 1: the street end, Ginko's opening; Mori walks up the alley.
    waitUntil('the alley objective', objective(M27.alley), { timeout: 15 }),
    waitUntil('Mori on his walk', (w) => mori(w) !== null, { timeout: 10 }),
    wait(2.5),
    shot('m27_beat1_street_end'),
    ...curbUp(),
    follow([15.5, 0.25]),
    shot('m27_beat1_follow'),
    follow([4.5, 0.25], done(M27.alley)),
    waitUntil('Mori in at the arcade door', done(M27.alley), { timeout: 40 }),
    wait(9),
    shot('m27_beat1_handover'),

    // Beat 2: up the roof ladder.
    ...toLadder(),
    ...ladderUp(),
    waitUntil('on the rooftops', (w) => w.region() === 'rooftops' && w.state().player?.mode === 'ground', { timeout: 30 }),
    waitUntil('the ladder objective done', done(M27.ladder), { timeout: 4 }),
    wait(9),
    shot('m27_beat2_roof'),
    // Route A (the quiet one) to the cable bridge, onto it after a gust.
    ...ladderToLaundry(),
    ...basketToStairTop().slice(0, -1),
    ...ontoLaundryLine(),
    ...lineToNest(),
    ...nestToCable(),
    waitUntil('a gust to blow past', gustJustOver, { timeout: 40 }),
    ...cableEast(gustOn),
    ...antennaToPlank(),
    shot('m27_beat2_plank'),
    waitUntil('the roofs objective done', done(M27.roofs), { timeout: 4 }),
    wait(9),
    // Over the board onto roof D, up onto the north coping, down onto the first unit over the canyon.
    ...overPlank(),
    ...upToCoping(),
    // A look along the canyon from the coping: Mori stopped on his street below.
    face({ yaw: Math.PI / 2 }),
    tilt(0.35),
    shot('m27_beat2_coping'),
    ...copingToUnit(),
    waitUntil('the canyon objective done', done(M27.canyon), { timeout: 4 }),
    // Off the unit onto the first line at once (from a unit's top its own box hides the street), then behind him, looking
    // along the canyon and down at him.
    ...alongLines(OUT_AC[0].x1 + 0.25),
    face({ yaw: Math.PI / 2 }),
    tilt(0.4),
    shot('m27_beat2_canyon'),
    ...alongLines(31.4, holdCanyon),
    shot('m27_beat2_tail'),
    ...alongLines(C_PIPES_END - 0.25, holdCanyon),
    waitUntil('Mori home at his door', done(M27.tail), { timeout: 60 }),
    face({ yaw: Math.PI / 2 }),
    wait(9),

    // Beat 3: the window unit and the double jump onto his sill; the reveal.
    ...bendToWindowUnit(),
    ...toRunUp(),
    shot('m27_beat3_window_unit'),
    ...jumpToSill(),
    waitUntil('on the sill', done(M27.window), { timeout: 4 }),
    // A look straight into the room (up a little: Mori's head and the cat's jump).
    face({ yaw: Math.PI / 2 }),
    tilt(-0.9),
    waitUntil('the cat jumps', (w) => w.events().some((e) => e.type === 'mission:event' && (e.data as { type?: string } | undefined)?.type === 'shiro_jumps'), { timeout: 8 }),
    wait(0.25),
    shot('m27_beat3_jump'),
    wait(1.4),
    shot('m27_beat3_reveal'),
    wait(2.5),
    shot('m27_beat3_arms'),
    waitUntil('the radio talk over', done(M27.reveal), { timeout: 45 }),

    // Beat 4: leave before the cat notices (the window checkpoint's still lands on the way), Denki at the vent.
    ...sillToUnit(),
    wait(1.0),
    shot('m27_beat4_unit'),
    ...unitToVent(),
    waitUntil('the leave objective done', done(M27.leave), { timeout: 4 }),
    when((w) => !done(M27.denki)(w), [waitUntil('Denki talking', objective(M27.denki), { timeout: 8 })]),
    face({ yaw: 0 }),
    tilt(-0.2),
    wait(2),
    shot('m27_beat4_denki'),
    waitUntil('the firecracker handed over', done(M27.denki), { timeout: 45 }),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 60 }),
  ],
};
