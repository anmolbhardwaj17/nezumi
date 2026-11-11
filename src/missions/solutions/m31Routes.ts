import { face, goto, interact, jump, retry, shot, wait, waitUntil, when } from '../../debug/autopilot/steps';
import type { RaftSnapshot, Step, World } from '../../debug/autopilot/types';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { FLOOR, GATE, REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { EEL_AT, MESSAGE_AT, SPOTS } from '../m31/data';

/**
 * P5-010: M31's walks in the storm drains as autopilot steps (input only), shared by the solution and the headless tests
 * (`cheeseReach.test.ts`). Route A of the region's part 1 (reachLayout.ts, "swim and raft"): round the
 * entrance chamber's ring ledge, the squeeze under the junk wall, up the tunnel to the south quay, the ferry (a crate lid) up
 * the canal to the north quay, west behind the camp to the stash; home by the canal's current down to the south quay and the
 * squeeze back. Each list starts where its first goto can walk from and ends standing on its last point.
 */
type P = [number, number];
const PI = Math.PI;
const at = (name: string): P => {
  const a = (REACH_ANCHORS[name] ?? STORM_DRAINS_ANCHORS[name])?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};
const mode = (w: World): string | undefined => w.state().player?.mode;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const z = (w: World): number => w.pos()?.[2] ?? 0;
const onFloor = (w: World): boolean => mode(w) === 'ground' && Math.abs(y(w) - FLOOR) < 0.03;

/** The ring ledge round the entrance chamber between the landing and the junk gate (mid ledge, P5-007's route scripts). */
export const RING: P[] = [];
for (let a = 0.62; a <= 2.76 + 1e-9; a += 0.16) RING.push([2.27 * Math.sin(a), 2.27 * Math.cos(a)]);

export const GATE_MOUTH: P = at('gate_mouth');
export const JUNK_GATE: P = at('junk_gate');
export const REACH_QUAY: P = at('reach_quay');
export const FERRY_NORTH: P = at('ferry_north');
export const STASH: P = at('stash');
export const ENTRANCE: P = at('entrance_grate');
/** Where the bot stands to take the message (west of the tin, clear of the rolled rag) and the eel (in front of the crate). */
export const MSG_FROM: P = [MESSAGE_AT[0] - 0.15, MESSAGE_AT[2] + 0.06];
export const EEL_FROM: P = [EEL_AT[0] + 0.02, EEL_AT[2] + 0.23];

/**
 * P5-064: the gate's chamber mouth stands 2.5 cm from the ring ledge's open west end and 6 cm from its water edge, so the bot
 * never stops on it: a goto that stopped there (tol 0.05 at time scale 4) slid off the ledge's end into the chamber's water on
 * a loaded page and was knocked out (the verifier's M31 step 20 flake; 9 of 25 runs in m31Routes.test.ts). RING_END is the
 * ring's last point (mid ledge, 0.2 m east of the mouth).
 */
export const RING_END: P = RING[RING.length - 1] as P;
/** Where the bot stops before the gate (sneaking): 11 cm east of the mouth, 5 cm off the junk wall's face, 9 cm off the water. */
export const GATE_APPROACH: P = [0.88, -2.07];

/**
 * From the ring ledge's end into the squeeze: a sneaking stop at GATE_APPROACH (a sneak slides a few cm at most), then the
 * stick points through the gap at the tunnel side (inside the squeeze's 60 degree cone), so the rat pushes into the junk
 * wall's face 1 cm west of the stop and the crawl takes it (it starts within 10 cm of the mouth): it never walks past the mouth.
 */
export const intoJunkGate = (): Step[] => [
  goto(GATE_APPROACH, { mode: 'sneak', tol: 0.05, timeout: 10 }),
  retry([goto([GATE.xb, GATE.b - 0.12], { tol: 0.08, timeout: 25 }), waitUntil('out of the gap in the tunnel', (w) => mode(w) === 'ground', { timeout: 4 })], (w) => z(w) < GATE.b - 0.05 && mode(w) === 'ground', { tries: 3 }),
];

/** From entrance_grate: round the ring ledge to its last point, the squeeze under the junk wall onto the tunnel floor. */
export const toJunkGate = (): Step[] => [
  goto([0.9, 1.55], { tol: 0.12, timeout: 15 }),
  goto([1.12, 1.98], { tol: 0.1, timeout: 10 }),
  ...RING.map((p) => goto(p, { tol: 0.12, timeout: 10 })),
  ...intoJunkGate(),
];

/** From the tunnel side of the gate: up the tunnel to the south quay at the ferry's south end, facing up the canal. */
export const tunnelToQuay = (): Step[] => [goto([0.55, -3.3], { tol: 0.12, timeout: 10 }), goto([0.45, -4.3], { tol: 0.12, timeout: 10 }), face({ yaw: PI }), goto(REACH_QUAY, { tol: 0.05, timeout: 10 }), face({ yaw: PI })];

/** The ferry raft (a crate lid that shuttles up and down the canal's east half). */
export const ferry = (w: World): RaftSnapshot | null => (w.rafts?.() ?? []).find((r) => r.id === 'ferry') ?? null;
/** The ferry paused at its south end (the quay), enough of the pause left for the hop. */
export const ferryAtSouth = (w: World): boolean => {
  const f = ferry(w);
  return !!f && f.s < 0.02 && f.dwell > 0.75;
};
/** The ferry paused at its north end. */
export const ferryAtNorth = (w: World): boolean => {
  const f = ferry(w);
  return !!f && f.s > f.len - 0.02 && f.dwell > 0.3;
};
export const onFerry = (w: World): boolean => ferry(w)?.rider === true && mode(w) === 'ground';

/**
 * Beat 1, route A: the hop onto the ferry when it waits at the south quay, a step to its middle, the ride up the canal (the
 * camp's backs and the parapet hide it), the hop off onto the north quay at its far end.
 */
export const rideFerry = (): Step[] => [
  retry(
    [
      // A missed hop is a swim: back out onto the south quay first (the current pushes that way).
      when((w) => mode(w) === 'swim', [goto([REACH_QUAY[0], -5.1], { tol: 0.1, timeout: 20 })]),
      goto([REACH_QUAY[0], BOARD_FROM], { tol: 0.05, timeout: 8 }),
      face({ yaw: PI }),
      waitUntil('the ferry waiting at the south quay', ferryAtSouth, { timeout: 90 }),
      // A run up from the quay, the press on its edge (P2-143: on position, at time scale 1), over onto the deck's middle.
      jump({ takeoff: [REACH_QUAY[0], BOARD_AT], toward: [REACH_QUAY[0], -5.85], hold: 0.14 }),
      waitUntil('on the ferry', onFerry, { timeout: 2 }),
      // Standing still on the deck: it carries him (a stick held walks him off its far edge).
      wait(0.6),
    ],
    onFerry,
    { tries: 3 },
  ),
];

/** Where the hop onto the ferry runs from and presses (z on the south quay; its face is at -5.4). */
const BOARD_FROM = -5.05;
const BOARD_AT = -5.33;
/** The ferry's deck at its north end (`b`, z -13.64, its edge -13.94): the press 6 cm short of its north edge. */
const OFF_AT = -13.88;
/** The ride: standing still on the ferry until it pauses at its north end. */
export const rideNorth = (): Step[] => [
  waitUntil('the ferry at the north quay', (w) => ferryAtNorth(w) || !onFerry(w), { timeout: 90 }),
];

/** The hop off the deck onto the quay (4 cm up, 6 cm of water between): a run up along the deck, the press near its edge. */
export const ferryOff = (): Step[] => [
  face({ yaw: PI }),
  jump({ takeoff: [FERRY_NORTH[0], OFF_AT], toward: [FERRY_NORTH[0], -14.35], hold: 0.18 }),
  waitUntil('on the north quay', (w) => onFloor(w) && z(w) < -14.02, { timeout: 3 }),
];

/**
 * The patrol pair has just turned off its north corners and walks away south down the bank's west side (its lead 7.5 to 10 m
 * along its loop): the north quay behind the camp stays out of its sight for about 18 s, the time to take the stash and get
 * to the canal's head. A player reads the same from the pair's backs.
 */
export const patrolAway = (w: World): boolean => {
  const lead = (w.camp?.()?.rats ?? []).find((r) => r.id === 'patrol_a');
  if (!lead) return true;
  const s = lead.route?.s ?? null;
  return s !== null && s > 7.42 && s < 9.5;
};

/** Beat 2: from the ferry's north end, wait for the patrol's backs, walk west along the quay (dark, quiet brick) to the stash. */
export const quayToStash = (): Step[] => [
  waitUntil('the patrol pair walking away south', patrolAway, { timeout: 60 }),
  goto([-0.6, -14.42], { tol: 0.12, timeout: 15 }),
  goto(STASH, { tol: 0.06, timeout: 15 }),
];

/** Beat 3 and 4: the message off the tin, then the eel off the crate lid (Take prompts, an empty mouth). */
export const takeMessage = (done: (w: World) => boolean): Step[] => [
  // Round the rolled rag's west end along the alcove's west side to the tin's west face.
  goto([MESSAGE_AT[0] - 0.15, -14.98], { tol: 0.08, timeout: 6 }),
  retry([goto(MSG_FROM, { tol: 0.07, timeout: 6 }), interact({ at: [MESSAGE_AT[0], MESSAGE_AT[2]], timeout: 6 }), waitUntil('the message taken', done, { timeout: 2 })], done, { tries: 4 }),
  // Back out the same way.
  goto([MESSAGE_AT[0] - 0.15, -14.98], { tol: 0.1, timeout: 6 }),
];
export const takeEel = (done: (w: World) => boolean): Step[] => [
  // In front of the crate, east of the rolled rag's end, facing the lid.
  goto([EEL_AT[0] + 0.02, -14.98], { tol: 0.1, timeout: 6 }),
  retry([goto(EEL_FROM, { tol: 0.07, timeout: 6 }), interact({ at: [EEL_AT[0], EEL_AT[2]], timeout: 6 }), waitUntil('the eel taken', done, { timeout: 2 })], done, { tries: 4 }),
];

/** Beat 5: out of the alcove east to the canal's head (the patrol's backs again, if it came round), into the current. */
export const stashToCanal = (): Step[] => [
  // Out through the middle of the alcove's mouth (the awning's posts stand at its corners: a lens trailing past one hid Haru).
  goto([-1.42, -14.92], { tol: 0.1, timeout: 6 }),
  goto([-1.5, -14.55], { tol: 0.12, timeout: 6 }),
  goto(SPOTS.canalHead, { tol: 0.08, timeout: 15 }),
];

/** Into the canal's head and down the current along its middle to the south quay, out onto it. */
export const swimHome = (): Step[] => [
  goto([SPOTS.canalX, -12.0], { tol: 0.25, timeout: 20 }),
  shot('m31_beat5_swim'),
  goto([SPOTS.canalX, -6.4], { tol: 0.3, timeout: 40 }),
  goto(SPOTS.southQuay, { tol: 0.08, timeout: 20 }),
];

/**
 * From the tunnel floor just behind the gate: the squeeze back to the chamber and out onto the ring ledge's last point. P5-064:
 * the stick points at the ledge's middle (RING_END) the whole way, never at the mouth, which sits at the ledge's corner by the
 * water: the crawl takes it (the cone holds from the tunnel side) and the rat stands up walking east along the ledge, not
 * south toward its water edge 6 cm away.
 */
export const outOfJunkGate = (): Step[] => [
  goto([GATE.xb, GATE.b - 0.1], { tol: 0.05, timeout: 8 }),
  retry([goto(RING_END, { tol: 0.1, timeout: 25 }), waitUntil('out of the gap on the ring ledge', (w) => mode(w) === 'ground', { timeout: 4 })], (w) => z(w) > GATE.a - 0.12 && mode(w) === 'ground', { tries: 3 }),
];

/** From the south quay: down the tunnel to the gate, the squeeze back to the chamber, the ring ledge, entrance_grate. */
/** `until` (P7-180): ends the last leg early (the outro takes Haru once the grate's radius ends the step). */
export const quayToGrate = (until?: (w: World) => boolean): Step[] => [
  goto([0.5, -4.2], { tol: 0.12, timeout: 10 }),
  goto([0.58, -3.2], { tol: 0.1, timeout: 10 }),
  ...outOfJunkGate(),
  ...[...RING].reverse().slice(1).map((p) => goto(p, { tol: 0.12, timeout: 10 })),
  goto([1.12, 1.98], { tol: 0.1, timeout: 10 }),
  goto(ENTRANCE, { tol: 0.06, timeout: 10, ...(until ? { until } : {}) }),
];
