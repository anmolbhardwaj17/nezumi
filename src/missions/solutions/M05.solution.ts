import { face, faceGuard, goto, optionally, shot, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { M05, SWEEPER_ID } from '../m05/data';
import { LINE_START, routeADrop, routeALine, routeAUp } from './m04Routes';
import { cratesPastCat, routeBToAlley, routeOverFlood } from './m05Routes';
import { CONNECTOR_WAIT } from './M02.solution';
import { outroStills } from './talkStills';

type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const done = (id: string) => (w: World): boolean => w.mission().done.includes(id);

/**
 * The sweeper has his back to the lantern line for a while: walking east along his lane with most of it still ahead, or at
 * the west end of his beat hosing the shop fronts (facing north; next he turns east). A player learns his beat by watching him
 * from the ramen awning; the bot reads the same from the guard's state. While he is after something (not on his patrol), wait.
 */
export const lineClear = (w: World): boolean => {
  const g = w.guard(SWEEPER_ID);
  if (!g) return true;
  if (g.state !== 'patrol' && g.state !== 'idle') return false;
  const fx = Math.sin(g.bodyYaw);
  const fz = Math.cos(g.bodyYaw);
  const walkingEast = fx > 0.6 && g.pos[0] < 16.5;
  const westEnd = Math.abs(g.pos[0] - 12) < 0.6 && fz < -0.6;
  return walkingEast || westEnd;
};

/** On the tile a step out from the noren, still over 6 m from the west end of the sweeper's beat (out of his sight range). */
const NOREN_OUT: P = [6.0, -2.75];

/** Route A's last walk on the ramen awning (to the line's start) waits on the awning's west end until the line is clear. */
const LINE_APPROACH: P = [LINE_START[0] - 0.3, LINE_START[1]];
const holdForSweeper = (to: P) => (w: World): boolean => to[0] === LINE_APPROACH[0] && to[1] === LINE_APPROACH[1] && !lineClear(w);

/**
 * Solution for M05 "Grates and Gutters" (input only; nothing here moves or places the rat). In the arcade, off the floor the
 * sweeper hoses: route A from the noren (the drainpipe, the ramen awning; on the awning it waits until the sweeper walks away
 * east, then balances the lantern line across the arcade above his lane, drops onto the tobacconist's cardboard), then route
 * B along the south fronts (the cans bin by a ledge grab, a sprint along the bike rail, the alley mouth). In the back alley,
 * route A over the flood (AC1, AC2, the laundry line, AC4), then sneaking: off AC4 onto the crates and along their front edge
 * past the sleeping cat, down onto the vent's ledge beside Denki. Denki talks; the mission ends with his recipe and Ginko.
 */
export const M05_SOLUTION: Solution = {
  steps: [
    // Beat 1: Ginko's brief at the noren; the sweeper hosing the arcade floor.
    waitUntil('the sweeper on his beat', (w) => w.guard(SWEEPER_ID) !== null, { timeout: 10 }),
    shot('m05_beat1_noren'),
    // A look down the arcade at him while Ginko briefs (what a player does at the noren), once he is a little closer.
    // A step out from under the noren (in the doorway the shop front leaves the camera no room to turn), then the look.
    goto(NOREN_OUT, { tol: 0.1, timeout: 10 }),
    waitUntil('the sweeper part way down his lane', (w) => (w.guard(SWEEPER_ID)?.pos[0] ?? 0) < 16.5, { timeout: 20 }),
    optionally([faceGuard(SWEEPER_ID, { timeout: 4 })]),
    shot('m05_beat1_sweeper'),
    ...routeAUp(holdForSweeper),
    ...routeALine([shot('m05_beat1_line')]),
    ...routeADrop(),
    ...routeBToAlley([shot('m05_beat1_rail')]),
    waitUntil('the back alley', (w) => w.region() === 'back_alley', { timeout: CONNECTOR_WAIT }),

    // Beat 2: the flooded alley, up the AC stack and across the laundry line.
    waitUntil('the flood objective', objective(M05.line), { timeout: 10 }),
    shot('m05_beat2_flood'),
    ...routeOverFlood([shot('m05_beat2_line')]),
    waitUntil('across the line', done(M05.line), { timeout: 10 }),

    // Beat 3: the cat asleep on the crates; sneak past it to the vent.
    waitUntil('the cat objective', objective(M05.cat), { timeout: 10 }),
    // No camera turn on AC4's top (the ledge overlook turns the view on a unit's edge, P2-163).
    shot('m05_beat3_cat'),
    ...cratesPastCat([shot('m05_beat3_crates')]),

    // Beat 4: Denki at the vent.
    waitUntil('Denki', (w) => w.mission().objective?.id === M05.denki || w.mission().done.includes(M05.denki), { timeout: 10 }),
    // A look toward him for the shots (on the ledge the overlook may hold the view: then the shot is taken as it stands).
    optionally([face({ yaw: 0 }, { timeout: 3 })]),
    shot('m05_beat4_denki'),
    // P7-190: the outro after Denki's talk, a still per shot.
    ...outroStills('m05', 'M05', 3, 120),
    waitUntil('Denki and Ginko to finish', (w) => w.mission().status === 'complete', { timeout: 150 }),
  ],
};
