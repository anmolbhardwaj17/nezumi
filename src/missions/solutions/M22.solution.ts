import { crowGuard, face, goto, interact, optionally, retry, shot, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { CABLE, MACHINE, ROOF_A, ROOF_C, TANK } from '../../world/regions/rooftops/layout';
import { M22, NEST_DROP, SHINIES, type ShinyId } from '../m22/data';
import { BALL_FRONT, BASKET_FRONT, basketToNest, BOX_RUNUP, cabinetHop, cabinetToCoping, cableEast, cableWest, CAP_FRONT, capToNest, crateHop, ladderToLaundry, laundryToBasket, NEST, nestToCap, onCoping, onJunctionBox, onJunctionCrate, onRoofC, roofCToCabinet, toBall } from './m22Routes';

type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id) || w.mission().status === 'complete';
const carrying = (k: ShinyId) => (w: World): boolean => w.state().player?.carrying === SHINIES[k].prop;
const endTalk = (w: World): boolean => objective(M22.end)(w) || w.mission().status === 'complete';
const ballAt = ((): P => [BALL_FRONT[0] - 0.13, BALL_FRONT[1]])();
const capAt = ((): P => [CAP_FRONT[0], CAP_FRONT[1] - 0.15])();
const ringAt = ((): P => [BASKET_FRONT[0], BASKET_FRONT[1] + 0.15])();

/** A crow's dive aimed at the rat has started (its shadow grows on the spot), as a player sees it on the roof. */
const diving = (min = 0) => (w: World): boolean => {
  const p = w.pos();
  return !!p && !!w.crows()?.crows.some((c) => !c.npc && c.mode === 'dive' && (c.diveU ?? 0) >= min && c.spot !== null && Math.hypot(c.spot[0] - p[0], c.spot[2] - p[2]) < 0.7);
};
/** The last crow dive at the rat is over (a miss or a hit), or none has come for a while. */
const diveOver = (w: World): boolean => w.events().some((e) => e.type === 'mission:event' && ['crow_dodged', 'crow_hit'].includes(String((e.data as { type?: string } | undefined)?.type)));

/**
 * No crow is about to strike for `sec` s: a crow locking or diving now never is; a crow farther than 9.5 m across (it sees 8
 * m) is taken as calm; one in reach strikes no sooner than its cooldown plus the lock and the dive (2.2 s). A player reads the
 * same from the HUD eyes and the shadows: wait for a dive to miss, then go.
 */
const calm = (sec: number) => (w: World): boolean => {
  const p = w.pos();
  const cs = w.crows()?.crows;
  if (!p || !cs) return true;
  return cs.every((c) => {
    if (c.npc) return true;
    if (c.mode === 'lock' || c.mode === 'dive') return false;
    if (c.cooldown <= 0 && Math.hypot(c.pos[0] - p[0], c.pos[2] - p[2]) > 9.5) return true;
    return c.cooldown + 2.2 >= sec;
  });
};

/**
 * A roll is safe here: anywhere but roof C's west coping (0.24 m wide over the street gap) and the crate and the junction
 * cabinet the rat climbs it by (a roll off them breaks the climb). On the machine room roof, the tank lid and near roof A's
 * ladder gap it rolls inward (`rollToward`).
 */
const rollSafe = (w: World): boolean => !onCoping(w) && !onJunctionBox(w) && !onJunctionCrate(w);
/**
 * Where a dodge rolls: on the machine room roof and the tank lid (their edges drop) toward their middle; on roofs A and C
 * toward the middle when within 1.2 m of an edge (the ladder's gap in roof A's south parapet is a 7.6 m drop); else as the
 * stick is.
 */
const rollToward = (w: World): P | null => {
  const p = w.pos();
  if (!p) return null;
  const toMid = (mid: P, always: boolean, box?: { x0: number; x1: number; z0: number; z1: number }): P | null => {
    if (!always && box && p[0] > box.x0 + 1.2 && p[0] < box.x1 - 1.2 && p[2] > box.z0 + 1.2 && p[2] < box.z1 - 1.2) return null;
    // Already in the middle: roll west (the machine room's east edge is the street gap).
    return Math.hypot(mid[0] - p[0], mid[1] - p[2]) < 0.3 ? [p[0] - 1, p[2]] : mid;
  };
  if (Math.abs(p[1] - MACHINE.top) < 0.05) return toMid(p[2] < TANK.z1 ? [(TANK.x0 + TANK.x1) / 2, (TANK.z0 + TANK.z1) / 2] : [13.5, 10.0], true);
  if (Math.abs(p[1] - ROOF_A.y) < 0.05 && p[0] < ROOF_A.x1) return toMid([4.5, 5.0], false, ROOF_A);
  if (Math.abs(p[1] - ROOF_C.y) < 0.05 && p[0] > ROOF_C.x0) return toMid([21.0, 7.0], false, ROOF_C);
  return null;
};

/** Nothing has been said for `sec` s of the mission clock (Ginko's opening and lesson heard out, as a player would). */
const quietFor = (sec: number) => {
  let since: number | null = null;
  return (w: World): boolean => {
    const m = w.mission();
    if (m.dialogue !== null) {
      since = null;
      return false;
    }
    if (since === null || m.elapsed < since) since = m.elapsed;
    return m.elapsed - since >= sec;
  };
};

/** Where the HUD marker points (the shiny thing the objective asks for, lying where it fell; the nest while it is carried). */
const markerXZ = (w: World): P | null => {
  const t = w.mission().target;
  return t ? [t[0], t[2]] : null;
};
const markerY = (w: World): number => w.mission().target?.[1] ?? 0;
/** Shiny `k` picked up again where it lies (a crow's strike dropped it), as a player follows the marker to it. */
const refetch = (k: ShinyId): Step[] => [goto(markerXZ, { tol: 0.12, timeout: 15 }), interact({ at: markerXZ, timeout: 6 }), waitUntil(`the ${k} in the mouth again`, carrying(k), { timeout: 2 })];
/**
 * The ball dropped on roof C's way back up: down off the coping if the rat is up there, onto the crate or the cabinet if the
 * ball lies on it, then picked up.
 */
const refetchBall = (): Step[] => [
  when((w) => onCoping(w), [goto([BOX_RUNUP[0], BOX_RUNUP[1]], { tol: 0.1, timeout: 8 }), waitUntil('down on roof C', onRoofC, { timeout: 4 })]),
  when((w) => markerY(w) > 0.2 && !onJunctionCrate(w) && !onJunctionBox(w), crateHop()),
  when((w) => markerY(w) > 0.5 && !onJunctionBox(w), cabinetHop()),
  ...refetch('ball'),
];

/** Where the rat waits for the gust and the crows before the cable bridge: a metre back from the roof's east edge. */
const CABLE_WAIT: P = [CABLE.x0 - 0.9, CABLE.z];
/** A still, once no crow's dive is under way at the rat (a still holds no dodge: the guard answers dives between steps). */
const safeShot = (name: string): Step[] => [waitUntil('no dive under way', (w) => !diving()(w), { timeout: 10 }), shot(name)];

/** The cable bridge's gust: a warning or a gust blowing now (a rat on the line stands still through it: still holds). */
const gustOn = (w: World): boolean => {
  const g = w.gusts()?.zones.find((z) => z.id === 'gust_cable_gap');
  const p = w.pos();
  if (!g || !p) return false;
  // Only on the line (the push is over the gap; on a roof or the coping the rat walks on, it never stands there for a gust).
  if (w.state().player?.mode !== 'balance' && (p[0] < CABLE.x0 || p[0] > CABLE.x1)) return false;
  return g.phase !== 'quiet' || g.nextWarning - (w.gusts()?.clock ?? 0) < 0.35;
};
/** A gust just ended (the quiet is ahead): a good moment to step onto the cable, as a player waits out the whistle. */
const gustJustOver = (w: World): boolean => {
  const gs = w.gusts();
  const g = gs?.zones.find((z) => z.id === 'gust_cable_gap');
  return !!g && g.phase === 'quiet' && g.nextWarning - (gs?.clock ?? 0) > 2.5;
};

/**
 * Solution for M22 "A Crow Wants Shiny Things" (input only; nothing here moves or places the rat). The crow guard is on all
 * run: a dive aimed at the rat is dodged once its shadow has grown (on a wide roof, rolling inward on the machine room roof
 * and the tank lid). Beat 1 at ladder_top: the opening talk with a crow's first dive dodged, then roof A's open east side
 * round the hut to the laundry canopy. Route A (`m22Routes`): the ring off the laundry in the basket, the crate stair, the
 * laundry line and the lagged pipe to the pump box, the nest; the bottle cap off the tank lid and back; the cable bridge
 * after a gust (standing still through the next one), roof C's box gutter and the ball, up the junction box onto the
 * coping and back over the cable; Karasu's end talk.
 */
export const M22_SOLUTION: Solution = {
  steps: [
    waitUntil('the first objective', objective(M22.shade), { timeout: 10 }),
    // Beat 1: a crow dives while Ginko talks: the shadow grows round the rat (the still), the guard rolls aside late in the
    // dive this first time, then as soon as the shadow has grown.
    crowGuard(true, { at: 0.62, toward: rollToward, when: rollSafe }),
    waitUntil("a crow's dive at the rat", diving(0.5), { timeout: 25 }),
    shot('m22_beat1_shadow'),
    waitUntil('the dive to end', (w) => diveOver(w) || !diving()(w), { timeout: 4 }),
    crowGuard(true, { at: 0.45, toward: rollToward, when: rollSafe }),
    wait(0.6),
    ...safeShot('m22_beat1_dodged'),
    // Ginko's opening, the crows' lesson and the bonus heard out at the ladder, rolling out of each dive.
    optionally([waitUntil('the opening talk', (w) => w.events().some((e) => e.type === 'dialogue:end' && (e.data as { id?: string } | undefined)?.id === 'M22_optional'), { timeout: 60 })]),
    waitUntil('a quiet moment', quietFor(0.6), { timeout: 20 }),
    ...ladderToLaundry(),
    waitUntil('the ring objective', (w) => objective(M22.ring)(w) || done(M22.ring)(w), { timeout: 6 }),
    // Still a moment under the canopy (the checkpoint still is taken within 2 s of the checkpoint).
    wait(2.5),

    // Beat 3: the ring off the laundry in the basket, route A to the nest.
    ...laundryToBasket(),
    ...safeShot('m22_beat3_basket'),
    retry([interact({ at: ringAt, timeout: 6 }), waitUntil('the ring in the mouth', carrying('ring'), { timeout: 2 })], carrying('ring'), { tries: 3 }),
    ...basketToNest(),
    ...safeShot('m22_beat3_nest'),
    retry([when((w) => !carrying('ring')(w) && !done(M22.ring)(w), refetch('ring')), goto(NEST, { tol: 0.08, timeout: 10 }), interact({ focus: NEST_DROP, at: NEST, timeout: 6 }), waitUntil('the ring given', done(M22.ring), { timeout: 3 })], done(M22.ring), { tries: 4 }),
    wait(2.5),

    // The bottle cap on the open tank lid (crow_b over roof B dives there: the guard rolls toward the lid's middle).
    ...nestToCap().slice(0, 1),
    face({ yaw: Math.PI }),
    ...safeShot('m22_beat3_cap'),
    ...nestToCap().slice(1),
    retry([goto(CAP_FRONT, { tol: 0.04, timeout: 6 }), face({ yaw: Math.PI }), interact({ at: capAt, timeout: 6 }), waitUntil('the cap in the mouth', carrying('cap'), { timeout: 2 })], carrying('cap'), { tries: 4 }),
    ...capToNest(),
    retry([when((w) => !carrying('cap')(w) && !done(M22.cap)(w), refetch('cap')), goto(NEST, { tol: 0.08, timeout: 8 }), interact({ focus: NEST_DROP, at: NEST, timeout: 6 }), waitUntil('the cap given', done(M22.cap), { timeout: 3 })], done(M22.cap), { tries: 4 }),
    wait(2.5),

    // Beat 2: the cable bridge over the gust gap: onto it after a gust, standing still through the next one. The wait is a
    // metre back from the machine room roof's east edge (a strike there knocks the rat into the street), and the walk onto
    // the wire starts once no crow can strike on the way (out on the wire no crow stoops).
    goto(CABLE_WAIT, { tol: 0.06, timeout: 10 }),
    face({ yaw: Math.PI / 2 }),
    waitUntil('a gust to blow past and the crows off the rat', (w) => gustJustOver(w) && calm(2.6)(w), { timeout: 60 }),
    ...cableEast(gustOn).slice(0, 1),
    ...safeShot('m22_beat2_cable'),
    // Out on the wire no crow stoops (the street gap); its last steps onto the coping wait for crow_c to be off the rat.
    goto([CABLE.x1 - 0.2, CABLE.z], { tol: 0.06, timeout: 25, holdWhile: gustOn }),
    waitUntil('the crows to be off the coping', calm(1.8), { timeout: 40 }),
    ...cableEast(gustOn).slice(1),
    waitUntil('the ball objective', (w) => objective(M22.ball)(w) || done(M22.ball)(w), { timeout: 6 }),
    ...toBall(),
    ...safeShot('m22_beat3_ball'),
    retry([goto(BALL_FRONT, { tol: 0.03, timeout: 6 }), face({ yaw: -Math.PI / 2 }), interact({ at: ballAt, timeout: 6 }), waitUntil('the ball in the mouth', carrying('ball'), { timeout: 2 })], carrying('ball'), { tries: 4 }),
    // Back up the crate, the junction cabinet and onto the coping in one go (no roll on those narrow tops; a strike on the
    // coping would knock the rat into the street), started on the floor once no crow can strike before the rat is on the wire.
    retry(
      [
        // A strike on the way up drops the ball: picked up again first.
        when((w) => !carrying('ball')(w), refetchBall()),
        when((w) => !onJunctionBox(w) && !onCoping(w), [waitUntil('the crows to be off the rat', (w) => calm(5.0)(w) && (onRoofC(w) || onJunctionCrate(w)), { timeout: 60 }), ...roofCToCabinet()]),
        when(onJunctionBox, cabinetToCoping()),
      ],
      (w) => onCoping(w) && carrying('ball')(w),
      { tries: 8 },
    ),
    // West over the wire; off its end onto the machine room roof (by the street gap) only while no crow can strike there.
    goto([CABLE.x1 - 0.25, CABLE.z], { tol: 0.06, timeout: 8, holdWhile: gustOn }),
    goto([CABLE.x0 + 0.45, CABLE.z], { tol: 0.06, timeout: 25, holdWhile: gustOn }),
    waitUntil('the crows to be off the roof edge', calm(2.6), { timeout: 60 }),
    ...cableWest(gustOn).slice(1),
    retry([when((w) => !carrying('ball')(w) && !done(M22.ball)(w), refetch('ball')), goto(NEST, { tol: 0.08, timeout: 8 }), interact({ focus: NEST_DROP, at: NEST, timeout: 6 }), waitUntil('the ball given', done(M22.ball), { timeout: 3 })], done(M22.ball), { tries: 4 }),

    // Beat 4: Karasu's end talk at the nest.
    crowGuard(false),
    waitUntil('the end talk', endTalk, { timeout: 10 }),
    // A step back from the dish and turned to Karasu perched on it for his reveal.
    goto([13.75, 10.15], { tol: 0.1, timeout: 6 }),
    face('karasu_perch'),
    wait(2),
    ...safeShot('m22_beat4_karasu'),
    waitUntil('the mission to end', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
