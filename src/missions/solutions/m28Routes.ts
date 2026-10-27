import { face, goto, interact, jump, retry, waitUntil } from '../../debug/autopilot/steps';
import type { Step, World } from '../../debug/autopilot/types';
import { PANTRY_BOX, ROUTE_PANTRY, SHELVES } from '../../world/regions/den/layout';
import { BOARDS, PUP_PREFIX, PUP_SPOTS, SHRINE_DELIVER, SHRINE_TOP } from '../m28/data';

/**
 * P4-032: M28's legs as autopilot steps (input only). The den on the flood night: the flood boards out of the water (onto the
 * shrine dais, over the matchbox chest both ways, onto Miso's pantry) and the pantry shelf run (P2-066 route 1) along the jar
 * shelves over the drain, the high dry way to the third shelf and back. Each leg ends standing still at a named spot, so the
 * legs chain in any order (and run headless in the dry den, `m28Routes.test.ts`).
 */
type P = [number, number];
const PI = Math.PI;
const y = (w: World): number => w.pos()?.[1] ?? 0;
const grounded = (w: World): boolean => w.state().player?.mode === 'ground';
const Z = ROUTE_PANTRY.lineZ;
const board = (id: string): { from: P; to: P; dir: P } => {
  const b = BOARDS.find((x) => x.id === id);
  if (!b) throw new Error(`no board ${id}`);
  const dx = b.to[0] - b.from[0];
  const dz = b.to[2] - b.from[2];
  const l = Math.hypot(dx, dz) || 1;
  return { from: [b.from[0], b.from[2]], to: [b.to[0], b.to[2]], dir: [dx / l, dz / l] };
};
const along = (p: P, d: P, s: number): P => [p[0] + d[0] * s, p[1] + d[1] * s];
const SHRINE_B = board('m28_board_shrine');
const CHEST_W = board('m28_board_chest_w');
const CHEST_E = board('m28_board_chest_e');
const PANTRY_B = board('m28_board_pantry');
const SH = SHELVES;

/** On a top (within 3 cm of `top`), standing. */
export const onTop = (top: number) => (w: World): boolean => grounded(w) && Math.abs(y(w) - top) < 0.03;
export const onDais = onTop(0.7);
export const onChest = onTop(0.474);
export const onPantry = onTop(PANTRY_BOX.top);
export const carryingPup = (w: World): boolean => (w.state().player?.carrying ?? '').startsWith(PUP_PREFIX);

/**
 * Up a board from its foot side: lined up 0.22 m before the foot on its axis, then straight up it to a step past its head
 * (`over` m onto the top).
 */
const upBoard = (b: { from: P; to: P; dir: P }, top: (w: World) => boolean, over = 0.12, label = 'up the board', approach = 0.4, sneakTop = false): Step =>
  retry(
    [
      // Lined up on its axis (through a point before the foot without stopping), then straight up it past the head. `sneakTop`:
      // the last third at a sneak (the pantry's top is 20 cm deep against the wall: a walk runs into the wall and skews off).
      goto(along(b.from, b.dir, -0.05), { via: [along(b.from, b.dir, -approach)], tol: 0.05, timeout: 30 }),
      ...(sneakTop ? [goto(along(b.from, b.dir, Math.hypot(b.to[0] - b.from[0], b.to[1] - b.from[1]) * 0.6), { tol: 0.05, timeout: 20 })] : []),
      goto(along(b.to, b.dir, over), { tol: 0.04, timeout: 20, ...(sneakTop ? { mode: 'sneak' as const } : {}) }),
      waitUntil(label, top, { timeout: 3 }),
    ],
    top,
    { tries: 3 },
  );
/** Down a board from the top it leads to: a step back from its head on its axis, straight down it and off its foot. */
const downBoard = (b: { from: P; to: P; dir: P }, past = 0.25): Step[] => [
  goto(along(b.to, b.dir, 0.12), { tol: 0.04, timeout: 20 }),
  goto(along(b.from, b.dir, -past), { tol: 0.06, timeout: 30 }),
];

/** The dais top's middle in front of the shrine (the deliver spot's place) and the board's head beside it. */
export const DAIS_SPOT: P = [SHRINE_TOP[0], SHRINE_TOP[2]];

/** From the floor (or the water) of the west room: up the shrine board onto the dais. */
export const westToDais = (): Step[] => [upBoard(SHRINE_B, onDais, 0.14, 'on the dais')];

/** The pup set down on the dais (the deliver spot, any facing). */
export const setDown = (): Step[] => [
  goto(DAIS_SPOT, { tol: 0.06, timeout: 10 }),
  retry([interact({ focus: SHRINE_DELIVER, at: DAIS_SPOT, timeout: 6 }), waitUntil('the pup set down', (w) => !carryingPup(w), { timeout: 2 })], (w) => !carryingPup(w), { tries: 4 }),
];

/** Off the dais down its board to the west room's floor (in front of the board's foot). */
export const daisDown = (): Step[] => [...downBoard(SHRINE_B, 0.3)];

/** West room to middle room: up the chest's west board, over the chest, down its east board. */
export const overChestEast = (): Step[] => [upBoard(CHEST_W, onChest, 0.14, 'on the chest'), ...downBoard({ from: CHEST_E.from, to: CHEST_E.to, dir: CHEST_E.dir }, 0.12)];
/** Middle room to west room: up the chest's east board, over, down the west board. */
export const overChestWest = (): Step[] => [upBoard(CHEST_E, onChest, 0.14, 'on the chest', 0.2), ...downBoard({ from: CHEST_W.from, to: CHEST_W.to, dir: CHEST_W.dir }, 0.3)];

/** From the middle room's water up the chest's east board onto the chest (to stand dry), and back down it. */
export const chestFromWater = (): Step[] => [upBoard(CHEST_E, onChest, 0.1, 'on the chest', 0.2)];
export const chestDownEast = (): Step[] => [...downBoard({ from: CHEST_E.from, to: CHEST_E.to, dir: CHEST_E.dir }, 0.12)];

/** Middle room up the pantry board onto Miso's pantry, at the shelf run's start (facing east along the shelves). */
export const pantryUp = (): Step[] => [upBoard(PANTRY_B, onPantry, 0.05, 'on the pantry', 0.4, true), goto([0.36, Z], { tol: 0.04, timeout: 8, mode: 'sneak' }), face([1.2, Z])];

/**
 * A shelf run jump by position (as den_routes.js): run the line to `from`, press there, land on the next top. `start`: from a
 * standstill a step behind the take off (the first jump of a run); otherwise the run goes on from the last landing (it lands
 * moving the way it goes, so a stop in between would skid off a 60 cm shelf).
 */
const hop = (from: P, to: P, hold: number, on: (w: World) => boolean, label: string, start = false): Step =>
  retry(
    [
      ...(start ? [goto(along(from, [from[0] < to[0] ? -1 : 1, 0], 0.16), { tol: 0.04, timeout: 8 })] : []),
      jump({ takeoff: from, toward: to, hold }),
      waitUntil(label, on, { timeout: 3 }),
    ],
    on,
    { tries: 3 },
  );
/** On a top whose x span is [x0, x1] (the jar shelves share their height: the span tells them apart). */
const onSpan = (top: number, x0: number, x1: number) => (w: World): boolean => onTop(top)(w) && (w.pos()?.[0] ?? -9) > x0 - 0.02 && (w.pos()?.[0] ?? 9) < x1 + 0.02;
const S1 = SH[0] ?? { x0: 0.62, x1: 1.22, top: 0.58 };
const S2 = SH[1] ?? { x0: 1.48, x1: 2.08, top: 0.58 };
const S3 = SH[2] ?? { x0: 2.3, x1: 3.02, top: 0.5 };
export const onShelf1 = onSpan(S1.top, S1.x0, S1.x1);
export const onShelf2 = onSpan(S2.top, S2.x0, S2.x1);
export const onShelf3 = onSpan(S3.top, S3.x0, S3.x1);
export const onPantryTop = onSpan(PANTRY_BOX.top, PANTRY_BOX.x0, PANTRY_BOX.x1);

/** The pantry shelf run (P2-066 route 1) from the pantry onto the first jar shelf over the drain (a single jump). */
export const shelvesEast = (): Step[] => [hop([0.38, Z], [0.92, Z], 0.1, onShelf1, 'on shelf 1', true)];
/** The long run on to the third shelf (shelves 2 and 3): the route's far end over the east room. */
export const shelvesOn = (): Step[] => [hop([S1.x1 - 0.07, Z], [1.85, Z], 0.14, onShelf2, 'on shelf 2'), hop([S2.x1 - 0.07, Z], [2.62, Z], 0.14, onShelf3, 'on shelf 3')];
/** Back from the third shelf to the first. */
export const shelvesBack = (): Step[] => [hop([S3.x0 + 0.07, Z], [1.75, Z], 0.14, onShelf2, 'on shelf 2', true), hop([S2.x0 + 0.07, Z], [0.9, Z], 0.14, onShelf1, 'on shelf 1')];
/** From the first shelf back onto the pantry's top (a short hop: the pantry is 34 cm wide). */
export const shelvesWest = (): Step[] => [hop([S1.x0 + 0.05, Z], [0.3, Z], 0.08, onPantryTop, 'on the pantry', true)];
/** From the pantry's top down its board into the middle room. */
export const pantryDown = (): Step[] => [goto([PANTRY_B.to[0], Z + 0.02], { tol: 0.04, timeout: 8 }), ...downBoard(PANTRY_B, 0.3)];

const spot = (id: string): P => {
  const s = PUP_SPOTS.find((p) => p.id === id);
  if (!s) throw new Error(`no pup ${id}`);
  return [s.at[0], s.at[2]];
};
export const NEST_PUP = spot('pup_carry_nest');
export const STALL_PUP = spot('pup_carry_stall');
export const SHELF_PUP = spot('pup_carry_shelf');

/** On shelf 3 to the pup at its east end: a step short of it, facing it, the pickup. */
export const shelfPupFront: P = [SHELF_PUP[0] - 0.16, Z];
export { PI };
