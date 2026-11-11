import { face, goto, interact, retry, shot, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { FORT_ANCHORS, JAMB, LEDGER, MIDDLE_X } from '../../world/regions/storm_drains/fortLayout';
import { REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';

/**
 * P5-014: M33's walks in the storm drains' fortress as autopilot steps (input only), shared by the solution and the headless
 * tests (`m33Routes.test.ts`, `cheeseReach.test.ts`). The way to the north quay is M31's (`m31Routes.ts`: the ring ledge,
 * the junk gate, the tunnel, the ferry). From there the fortress's route A ("patrol lanes", fortLayout.ts): up the culvert's
 * walkway to the scrap door, the squeeze beside it (fort_gate), across lane E's south end while its pair walks north, up the
 * middle strip behind the cover, under the shelf into the ledger pipe, round its bend into the ledger room; the ledger; home
 * with it the wide way: off the room's floor into the current channel, down it, the lip, the chute (a slide), the north quay.
 * Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const at = (name: string): P => {
  const a = (FORT_ANCHORS[name] ?? REACH_ANCHORS[name])?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const mode = (w: World): string | undefined => w.state().player?.mode;
const z = (w: World): number => w.pos()?.[2] ?? 0;
const carrying = (w: World): string | null => (w.state().player as { carrying?: string | null } | undefined)?.carrying ?? null;

export const FORT_DOOR: P = at('fort_door');
export const PIPE_MOUTH: P = at('fort_pipe_mouth');
export const LEDGER_ROOM: P = at('ledger_room');
export const CHANNEL_BANK: P = at('fort_channel_bank');
export const CURRENT_CHANNEL: P = at('current_channel');
/** The middle strip's south end (behind the cover) and the spot between its north covers. */
export const MID_S: P = [MIDDLE_X, -17.4];
export const MID_N: P = [MIDDLE_X, -18.85];
/** Where the bot stands to take the ledger: in front of it on the room's floor, facing north (the desk behind it). */
export const LEDGER_FROM: P = [LEDGER.x, LEDGER.z + 0.17];

/** From the ferry's north end on the north quay: to the culvert's walkway and up its ramp to the scrap door (fort_door). */
export const quayToDoor = (): Step[] => [
  goto([-0.2, -14.75], { tol: 0.1, timeout: 10 }),
  goto([-0.2, -15.3], { tol: 0.1, timeout: 10 }),
  goto([-0.2, -16.15], { tol: 0.08, timeout: 10 }),
  goto(FORT_DOOR, { tol: 0.05, timeout: 8 }),
];

/**
 * The squeeze beside the scrap door (fort_gate, through the junk jamb): the stick held north from the landing in front of the
 * jamb, the crawl takes it, on until the rat stands on the deck in the yard.
 */
export const throughGate = (): Step[] => [
  goto([-0.55, -16.36], { mode: 'sneak', tol: 0.04, timeout: 8 }),
  retry([goto([-0.55, -16.88], { mode: 'sneak', tol: 0.06, timeout: 20 }), waitUntil('out of the gap on the deck', (w) => mode(w) === 'ground', { timeout: 4 })], (w) => z(w) < JAMB.z0 - 0.08 && mode(w) === 'ground', { tries: 3 }),
];

/** A camp rat's snapshot by id (`World.camp`). */
const rat = (w: World, id: string) => (w.camp?.()?.rats ?? []).find((r) => r.id === id) ?? null;

/**
 * Lane E's pair walking north up its west side (x -0.85), both backs to the gate: the lead 0.9 to 1.5 m up the leg (its route
 * station 2.9 to 3.5 m), the follower behind it on the same leg. The bot then has about 3 s before they turn at the north
 * corner and walk south on the east side, by when it is behind the bottle stack at the middle strip's south end. A player
 * reads the same from their backs.
 */
export const laneEAway = (w: World): boolean => {
  const lead = rat(w, 'fort_e_a');
  const back = rat(w, 'fort_e_b');
  if (!lead) return true;
  const s = lead.route?.s ?? null;
  if (s === null || s < 2.9 || s > 3.5) return false;
  return !back || (back.pos[0] < -0.75 && back.pos[2] < -17.5);
};

/**
 * Where the bot looks from behind the jamb while it waits for lane E's pair: west across the yard to the middle strip's south
 * end (the cardboard under the yard's cold fill, where it goes next), lane E's south end in the frame's right half.
 */
export const YARD_LOOK: P = [-1.6, -17.6];

/** Through the gate: wait for lane E's pair's backs, then sneak west across its south end to the middle strip's south end. */
export const gateToStrip = (): Step[] => [
  waitUntil("lane E's pair walking north, backs turned", laneEAway, { timeout: 60 }),
  goto([-0.95, -17.3], { mode: 'sneak', tol: 0.1, timeout: 10 }),
  goto(MID_S, { mode: 'sneak', tol: 0.06, timeout: 10 }),
];

/** Up the middle strip (cardboard: quiet) between the lanes, behind the crates and bottle stacks, to the shelf's shadow. */
export const stripToPipe = (): Step[] => [
  goto([MIDDLE_X, -18.4], { mode: 'sneak', tol: 0.08, timeout: 12 }),
  goto(MID_N, { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto(PIPE_MOUTH, { mode: 'sneak', tol: 0.06, timeout: 10 }),
];

/** From the pipe's mouth: along the ledger pipe round its bend into the room, to ledger_room. */
export const pipeToRoom = (): Step[] => [
  goto([MIDDLE_X, -20.1], { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto([MIDDLE_X, -20.45], { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto([-1.6, -20.62], { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto([-1.35, -20.74], { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto([-1.0, -20.75], { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto([-0.62, -20.75], { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto(LEDGER_ROOM, { mode: 'sneak', tol: 0.08, timeout: 10 }),
];

/** The ledger off the room's floor (a Take prompt, an empty mouth): in front of it, facing north. */
export const takeLedger = (done: (w: World) => boolean): Step[] => [
  retry([goto(LEDGER_FROM, { mode: 'sneak', tol: 0.04, timeout: 8 }), face({ yaw: PI }), interact({ at: [LEDGER.x, LEDGER.z], timeout: 6 }), waitUntil('the ledger in the mouth', done, { timeout: 2 })], done, { tries: 4 }),
];

/** With the ledger in the mouth (`carrying`). */
export const hasLedger = (w: World): boolean => carrying(w) === LEDGER.itemId || carrying(w) === 'gonzo_ledger';

/**
 * Home with the ledger the wide way: to the room's bank of the channel, off it into the water, down the 0.7 m/s current along
 * the channel's middle past the yard, over the lip onto the chute (a slide) down to the culvert's old floor, out onto the
 * north quay at current_channel.
 */
export const roomToHome = (o: { shots?: boolean; until?: (w: World) => boolean } = {}): Step[] => [
  goto(CHANNEL_BANK, { mode: 'sneak', tol: 0.08, timeout: 10 }),
  goto([0.85, -20.9], { tol: 0.15, timeout: 10 }),
  ...(o.shots ? [waitUntil('swimming in the channel', (w) => mode(w) === 'swim', { timeout: 5 })] : []),
  goto([0.85, -19.2], { tol: 0.25, timeout: 20 }),
  ...(o.shots ? [shot('m33_beat5_channel')] : []),
  goto([0.82, -17.0], { tol: 0.25, timeout: 20 }),
  goto([0.8, -15.6], { tol: 0.2, timeout: 20 }),
  waitUntil('off the chute on the old floor', (w) => mode(w) === 'ground' && z(w) > -15.9, { timeout: 10 }),
  // P7-180 `until`: the home step ends on the old floor and the outro takes Haru: the last legs end with it.
  goto([0.55, -15.1], { tol: 0.12, timeout: 10, ...(o.until ? { until: o.until } : {}) }),
  goto(CURRENT_CHANNEL, { tol: 0.08, timeout: 10, ...(o.until ? { until: o.until } : {}) }),
];
