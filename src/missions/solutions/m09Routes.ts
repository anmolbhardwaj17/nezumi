import { goto, retry, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { BIKES, RECYCLE_BIN, SG, SHOTENGAI_ANCHORS, SHUTTER_GAP, TOBACCO, TOBACCO_FRONT, UMBRELLA_STAND } from '../../world/regions/shotengai/layout';
import { onBin, routeBToAlley } from './m05Routes';

/**
 * P2-033: M09's walks as autopilot steps (input only), shared by the solution and the headless tests (cheese reach). The
 * arcade's south side between the alley mouth and the tobacco machine: in under the bike rack's rail from its east end to the
 * strip of floor between the rail and the shutters (behind the parked bikes' front wheels: the cover), west along it, out
 * under the rail between the cans bin and the first bike, to the coin return; then across the arcade to the pawn shop's
 * shutter gap and along the north fronts to the noren. Each list starts where its first goto can walk from and ends standing
 * on its last point.
 */
type P = [number, number];
const y = (w: World): number => w.pos()?.[1] ?? 0;
const xz = (name: string): P => {
  const a = SHOTENGAI_ANCHORS[name]?.pos;
  return [a?.[0] ?? 0, a?.[2] ?? 0];
};

/** The strip of floor behind the rack: between the rail (z 3.62) and the shutters (3.9), clear of the pillar's face (3.78). */
export const STRIP_Z = 3.75;
export const COVER = xz('m09_cover');
/** Out of the alley mouth, past the can crate's south side and the pillar at x 16, in behind the rail's east end. */
export const toCover = (): Step[] => [
  sneak(true),
  goto([17.2, 3.55], { tol: 0.1, timeout: 20 }),
  goto([16.1, 3.5], { tol: 0.08, timeout: 15 }),
  goto([BIKES.rail.x1 + 0.12, STRIP_Z], { tol: 0.06, timeout: 15 }),
  goto(COVER, { tol: 0.06, timeout: 15 }),
  sneak(false),
];

/** Along the strip behind the parked bikes to its west end, by the first bike (sneaking: hidden from the lane side). */
export const STRIP_WEST: P = [BIKES.rail.x0 + 0.38, STRIP_Z];
export const alongStrip = (): Step[] => [sneak(true), goto([13.9, STRIP_Z], { tol: 0.08, timeout: 20 }), goto(STRIP_WEST, { tol: 0.06, timeout: 20 })];

/** Out under the rail between the cans bin and the first bike, west past the bin's front to a step out from the coin return. */
export const RAIL_OUT: P = [BIKES.rail.x0 + 0.36, 3.3];
export const CUP_FRONT = xz('drop_tobacco_machine');
export const stripToCup = (): Step[] => [sneak(true), goto(RAIL_OUT, { tol: 0.08, timeout: 10 }), goto([RECYCLE_BIN.x0 - 0.2, 3.2], { tol: 0.1, timeout: 15 }), sneak(false), goto(CUP_FRONT, { tol: 0.05, timeout: 15 })];

/** The pawn shop's shutter gap (a hide spot): the tile in front of it and the spot itself. */
export const GAP: P = [(SHUTTER_GAP.x0 + SHUTTER_GAP.x1) / 2, -SG.front - 0.03];
export const GAP_OUT = xz('m09_gap_out');
/** From the coin return north across the arcade (both bike lanes), then east along the north fronts to the shutter gap. */
export const NORTH_CROSS: P = [9.7, -3.2];
export const cupToGap = (): Step[] => [goto([9.5, 1.8], { tol: 0.15, timeout: 15 }), goto(NORTH_CROSS, { tol: 0.12, timeout: 20 }), goto([12.6, -3.5], { tol: 0.12, timeout: 20 }), goto(GAP_OUT, { tol: 0.1, timeout: 15 })];

/** From the shutter gap west along the north fronts (the pharmacy's cardboard, the ramen mat) to the noren. */
export const NOREN = xz('ramen_noren');
export const gapToNoren = (): Step[] => [goto([11.5, -3.45], { tol: 0.15, timeout: 15 }), goto([7.2, -3.4], { tol: 0.12, timeout: 20 }), goto(NOREN, { tol: 0.12, timeout: 15 })];

/** The umbrella stand's west side on the floor (beat 3's other hiding place), from the coin return along the vending row. */
export const UMBRELLA_WEST: P = [UMBRELLA_STAND.x - 0.35, UMBRELLA_STAND.z];
export const cupToUmbrella = (): Step[] => [goto([TOBACCO.x - 0.8, TOBACCO_FRONT - 0.45], { tol: 0.12, timeout: 15 }), goto([4.2, 2.6], { tol: 0.12, timeout: 25 }), goto([UMBRELLA_STAND.x - 0.35, 3.2], { tol: 0.1, timeout: 20 })];

/** Route B's first move (regions.json shotengai): from the cardboard by the coin return, a jump and a pull up onto the cans bin. */
export const binUp = (): Step[] => {
  const all = routeBToAlley();
  const i = all.findIndex((s) => s.kind === 'retry' && s.until === onBin);
  return [...all.slice(0, i + 1), waitUntil('up on the bin', (w) => y(w) > RECYCLE_BIN.h - 0.05, { timeout: 2 })];
};

/** Down off the bin's lid on its front (north) side, back to the tile. */
export const binDown = (): Step[] => [retry([goto([(RECYCLE_BIN.x0 + RECYCLE_BIN.x1) / 2, RECYCLE_BIN.z0 - 0.35], { tol: 0.1, timeout: 8 })], (w) => y(w) < 0.05, { tries: 2 })];
