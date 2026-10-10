import type { GuardInfo } from '../../actors/ai/guard';
import { face, faceGuard, goto, hideUntil, interact, optionally, retry, shot, sneak, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, Step, World } from '../../debug/autopilot/types';
import { COUNTER_H, ISLAND, KITCHEN_ANCHORS } from '../../world/regions/ramen_kitchen/layout';

const PI = Math.PI;
type P = [number, number];
const objective = (id: string) => (w: World): boolean => w.mission().objective?.id === id;
const at = (name: string): P => [KITCHEN_ANCHORS[name]?.pos[0] ?? 0, KITCHEN_ANCHORS[name]?.pos[2] ?? 0];
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** The steel island is 0.9 m high and the cook's eyes are at 1.55 m: a rat close behind it (from where he stands) is hidden from him. */
function behindIsland(g: GuardInfo, pt: P): boolean {
  const eye = 1.55;
  const ground = 0.06;
  for (let t = 0.05; t < 1; t += 0.05) {
    const x = g.pos[0] + (pt[0] - g.pos[0]) * t;
    const z = g.pos[2] + (pt[1] - g.pos[2]) * t;
    const h = eye + (ground - eye) * t;
    if (x > ISLAND.x0 && x < ISLAND.x1 && z > ISLAND.z0 && z < ISLAND.z1 && h < COUNTER_H) return true;
  }
  return false;
}

/**
 * What a player does about the night cook, as the bot sees it: could his eyes reach this point right now? Inside his central cone
 * (10 degrees wider than the real one, up to 6.5 m) or his short peripheral round. Geometry only: walls and counters are ignored,
 * apart from the steel island (the one thing in the middle of the room that hides a rat from him), so the bot is more careful than it has to be. The HUD shows the same cone on the floor.
 */
function eyesReach(g: GuardInfo, pt: P): boolean {
  const dx = pt[0] - g.pos[0];
  const dz = pt[1] - g.pos[2];
  const d = Math.hypot(dx, dz);
  if (d < 1.0) return true;
  if (behindIsland(g, pt)) return false;
  const a = (Math.abs(wrap(Math.atan2(dx, dz) - g.yaw)) * 180) / PI;
  return (d <= g.cone.range - 1.5 && a <= g.cone.half + 10) || (d <= g.cone.periphRange + 0.1 && a <= g.cone.periphHalf + 5);
}

/** The longest the bot stands still in one go for a reason that is only caution (mission clock seconds). */
const HOLD_CAP = 14;
let heldSince: number | null = null;
let lastCall = -Infinity;

/**
 * Stand still while the cook could see the next stretch of the way to `to` (the next 1.8 m, from the rat's own spot on), or while
 * his eye is already filling. A player waits at a corner for him to turn his back; this does the same. Caution alone never holds
 * the bot for more than HOLD_CAP seconds in one go; a filling eye always does.
 */
const wait4 =
  (to: P) =>
  (w: World): boolean => {
    const g = w.guard('cook');
    const p = w.pos();
    if (!g || !p || g.state === 'alert') return false;
    if (g.sees || g.meter > 0.08) return true;
    // Never walk into him or across his path: wait while he walks near (2.4 m), or stands near (1.8 m: a footstep is heard 1.4 m round), the rat or the place it is going to.
    const near = g.legs === 'idle' ? 1.8 : 2.4;
    let hold = Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]) < near || Math.hypot(g.pos[0] - to[0], g.pos[2] - to[1]) < near;
    if (!hold) {
      const dx = to[0] - p[0];
      const dz = to[1] - p[2];
      const len = Math.hypot(dx, dz) || 1;
      const reach = Math.min(len, 1.8);
      for (let s = 0; s <= reach + 1e-6 && !hold; s += 0.45) hold = eyesReach(g, [p[0] + (dx / len) * s, p[2] + (dz / len) * s]);
    }
    if (!hold) {
      heldSince = null;
      return false;
    }
    const now = w.mission().elapsed;
    if (now - lastCall > 1.5) heldSince = null;
    lastCall = now;
    heldSince ??= now;
    return now - heldSince < HOLD_CAP;
  };

/** What the hide beat showed (read by the `waitUntil` that follows it). */
const proof = { searchedNear: false, alert: false };

/** Walks the legs in order, waiting at each for the cook to look away. */
const walk = (...legs: P[]): Step[] => legs.map((to) => goto(to, { tol: 0.12, holdWhile: wait4(to), timeout: 60 }));

/** The north lip of the drain, 0.23 m from its middle (the camera, behind the rat at yaw pi, is then over open floor, not against the dish rack or the bin). */
const DRAIN_RIM: P = [-1.2, 0.62];

/** Pick up the scrap `id` lying at its anchor (legs `there`), bring it back along `back` and drop it in the drain. */
const carry = (id: string, there: P[], back: P[], shotName?: string): Step[] => {
  const spot = at(id);
  return [
    retry([...walk(...there), ...(shotName ? [face(spot), shot(shotName)] : []), goto(spot, { tol: 0.11, holdWhile: wait4(spot), timeout: 30 }), interact({ focus: id, timeout: 4 })], (w) => w.state().player?.carrying === id, { tries: 3 }),
    retry([...walk(...back), goto(DRAIN_RIM, { tol: 0.08, holdWhile: wait4(DRAIN_RIM), timeout: 30 }), interact({ focus: 'drain_drop', timeout: 4 })], (w) => w.state().player?.carrying === null, { tries: 3 }),
  ];
};

/**
 * Solution for M02 "Kitchen After Close": up the den pipe into the kitchen, along the west wall to the sink counter, chashu from
 * beside the range and the noodle clump from the south corridor, each to the drain, always when the cook looks away; then the lid
 * falls: across the room to the fridge, squeeze into the pocket, hide until he gives up and stands at the far end of his lane, the rind from by the
 * bin to the drain, and down the drain to the den pantry. Input only.
 */
export const M02_SOLUTION: Solution = {
  steps: [
    // Beat 1: from the den up the kitchen pipe, out of the floor drain.
    shot('m02_beat1_pipe'),
    goto('kitchen_pipe', { tol: 0.04 }),
    waitUntil('the kitchen', (w) => w.region() === 'ramen_kitchen', { timeout: 20 }),
    waitUntil('the cook to be there', (w) => w.guard('cook') !== null, { timeout: 10 }),
    // A rat walks (0.9 m/s, a footstep is heard 1.4 m round) when the cook is far, and the bot keeps its distance from him (`wait4`): sneaking is 0.4 m/s.
    sneak(false),
    shot('m02_beat1_drain'),

    // Beat 2: the cone and the gem: along the west wall to the sink counter when his back is turned.
    waitUntil('the second objective', objective('m02_shadow'), { timeout: 20 }),
    // The shot: the cook stops at the west end of his lane, looking this way (his cone is on the floor), and the camera turns to him.
    // Not worth a long wait.
    optionally([
      waitUntil('the cook at the west end of his lane, looking this way', (w) => {
        const g = w.guard('cook');
        const p = w.pos();
        if (!g || !p || g.pos[0] > -1.2 || g.legs !== 'idle') return false;
        return Math.abs(wrap(Math.atan2(p[0] - g.pos[0], p[2] - g.pos[2]) - g.yaw)) < 0.8;
      }, { timeout: 40 }),
    ]),
    faceGuard('cook'),
    shot('m02_beat2_cone'),
    ...walk([-1.0, 0.0], at('shade_a')),
    shot('m02_beat2_shadow'),

    // Beat 3: chashu (beside the range) and the noodle clump (south corridor), each to the drain.
    waitUntil('the scraps objective', objective('m02_scraps'), { timeout: 10 }),
    shot('m02_beat3_scraps'),
    // South of the cook's lane, then across it in one go (never stop in the lane: his legs shove a rat standing in it).
    ...carry('scrap_chashu', [[-1.0, 0.0]], [[-1.0, 0.0]]),
    shot('m02_beat3_dropped'),
    ...carry('scrap_noodle', [[-1.0, 1.15]], [[-1.0, 1.15]]),

    // Beat 4: the second scrap is in, the lid falls when the cook is at the west end. Away from the drain along the south lane (behind
    // the island) and, at the clang, across the room to the fridge, into the pocket, hide until he gives up.
    waitUntil('the lid objective', objective('m02_lid'), { timeout: 10 }),
    ...walk([-1.0, 1.15], [0, 1.15]),
    waitUntil('the clang (the hide objective)', objective('m02_hide'), { timeout: 40 }),
    shot('m02_beat4_clang'),
    // x 2.1 runs head on into the east shelf's 3.2 cm legs (x 2.10 to 2.13, z 0.62 and -0.22): the rat slides round them
    // (P2-089, RatController thin obstacle slide; before it the faster P2-057 rat stuck there about 1 run in 3).
    ...walk([1.0, 1.15], [2.1, 1.0], [2.1, -0.6], at('under_fridge')),
    shot('m02_beat4_slot'),
    retry(
      [
        goto([1.75, -1.05], { tol: 0.1, holdWhile: wait4([1.75, -1.05]), timeout: 30 }),
        face({ yaw: PI / 2 }),
        goto([2.16, -1.05], { tol: 0.05, timeout: 20 }),
        waitUntil('to be in the pocket', (w) => (w.pos()?.[0] ?? 0) > 2.1, { timeout: 5 }),
        hideUntil(
          'hide_fridge',
          (w) => {
            const g = w.guard('cook');
            const hidden = w.state().player?.hidden === true;
            // The proof the task asks for: he searches within 1.5 m of the pocket while the rat is tucked in, and nothing goes wrong.
            if (g && hidden && g.state === 'search' && Math.hypot(g.pos[0] - 2.08, g.pos[2] + 1.05) < 1.5) proof.searchedNear = true;
            if (g && g.state === 'alert') proof.alert = true;
            // Come out when he has given up.
            return w.mission().done.includes('m02_hide');
          },
          // `at` is inside the pocket, past the gap's inner mouth (x 2.08): a goto that walks west from there would crawl back into the gap.
          { at: [2.15, -1.05], timeout: 120, promptTimeout: 40, shot: 'm02_beat4_hide' },
        ),
      ],
      (w) => w.mission().done.includes('m02_hide'),
      { tries: 2 },
    ),
    waitUntil('proof: the cook searched near the fridge while the rat was hidden, no alert', () => proof.searchedNear && !proof.alert, { timeout: 1 }),
    // Out of the slot and a step clear of the fridge (still in the gap the rat is in the squeeze mode, and in plain sight).
    goto([1.55, -1.0], { tol: 0.08, holdWhile: wait4([1.55, -1.0]), timeout: 30 }),

    // Beat 5: the last scrap (the cheese rind by the bin), then down the drain.
    waitUntil('the last scrap objective', objective('m02_last'), { timeout: 10 }),
    // The rind shot is taken from the last leg, a step before the rind, looking at it.
    ...carry('scrap_rind', [[1.72, -0.5], [2.0, -0.3], [2.0, 1.0], [1.0, 1.15], [0.1, 1.2]], [[-0.9, 1.15]], 'm02_beat5_rind'),
    shot('m02_beat5_drop'),
    // The drain opened with the last scrap and may take the rat while the shot above is being taken: walking on is only a nudge.
    optionally([goto('floor_drain', { tol: 0.05, timeout: 30 })]),
    waitUntil('the den', (w) => w.region() === 'den', { timeout: 20 }),
    goto('pantry', { tol: 0.2, timeout: 20 }),
    waitUntil('Miso to finish', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
