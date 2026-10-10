import { face, goto, jump, optionally, retry, shot, sneak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';

const done = (id: string) => (w: World): boolean => w.mission().done.includes(id);

/** The line `id` has started since objective `obj` last started (read from the event log, as a player reads the subtitle). */
const lineSince = (id: string, obj: string) => (w: World): boolean => {
  const ev = w.events();
  let i = ev.length - 1;
  while (i >= 0 && !(ev[i]?.type === 'objective_start' && (ev[i]?.data as { id?: string } | undefined)?.id === obj)) i--;
  if (i < 0) return false;
  for (let j = i + 1; j < ev.length; j++) if (ev[j]?.type === 'dialogue:line' && (ev[j]?.data as { line?: string } | undefined)?.line === id) return true;
  return false;
};
const PI = Math.PI;
/** M01 beat 4 (den layout BRIDGE: the pipe runs east from x 0.3 at z -0.5): where the run up starts and where the hop leaves the floor. */
const RUN_UP: [number, number] = [-0.4, -0.5];
const TAKEOFF: [number, number] = [0.17, -0.5];

/**
 * Solution for M01 "Rain on Tin" (the den route of harness/verify/scripts/den_verbs.js, as DSL steps):
 * walk to the ladder, climb it to the shrine, squeeze through the drawer slot, hop onto the wet pipe and walk across,
 * then sneak past the pups to the hatch and listen to Ginko. The three cheese detours are optional (they may fail).
 * Camera turns use the look input; nothing here moves or places the rat.
 */
export const M01_SOLUTION: Solution = {
  steps: [
    // Beat 1: wake up, walk to the ladder.
    shot('m01_beat1_wake'),
    goto('a_ladder', { tol: 0.1 }),

    // Beat 2: climb the chopstick ladder (the camera must face the dais), then the shrine cheese.
    shot('m01_beat2_ladder'),
    goto('a_ladder', { tol: 0.04 }),
    retry(
      [
        face({ yaw: PI }),
        {
          kind: 'climb',
          toward: 'shrine',
          timeout: 20,
        },
      ],
      done('m01_climb'),
      { tries: 1 },
    ),
    optionally([goto([-2.3, -1.58], { tol: 0.1, timeout: 12 })]),
    goto('shrine', { tol: 0.1 }),

    // Beat 3: down off the dais, through the matchbox drawer slot (camera facing east, into the slot).
    waitUntil('the squeeze objective', (w) => w.mission().objective?.id === 'm01_squeeze'),
    goto('a_chest_west', { via: [[-1.95, -0.9]], tol: 0.05 }),
    shot('m01_beat3_drawer'),
    goto([-1.2, 1.285], { tol: 0.05 }),
    retry([goto([-1.2, 1.285], { tol: 0.06 }), face({ yaw: PI / 2 }), goto('a_chest_east', { tol: 0.12, timeout: 20 })], done('m01_squeeze'), { tries: 2 }),

    // Beat 4: cheese at the stall, then hop onto the wet pipe and cross it before the flood.
    waitUntil('the pipe objective', (w) => w.mission().objective?.id === 'm01_pipe'),
    optionally([goto([-0.3, 1.4], { tol: 0.1, timeout: 12 })]),
    // P2-143: the hop is placed by where the rat is, not by a timed run up. It walks a run up on the pipe's line (from 0.45 m west of
    // a_bridge_west), lines up, hops at the take-off point and walks the wet pipe (no sprint: a skid or an arc
    // on 10 cm of wet pipe drops it in the trench). Timed, the take-off moved with frame timing on a loaded page: a hop in
    // place landed short and walked into the pipe's end, a hop while still turning east landed beside the pipe.
    retry(
      [
        goto(RUN_UP, { tol: 0.1, timeout: 25 }),
        shot('m01_beat4_pipe'),
        face({ yaw: PI / 2 }),
        jump({ toward: 'a_bridge_east', takeoff: TAKEOFF, hold: 0.06 }),
        goto('a_bridge_east', { tol: 0.12, timeout: 10 }),
      ],
      done('m01_pipe'),
      { tries: 4 },
    ),

    // Beat 5: sneak past the sleeping pups (the third cheese lies between two nests) to the hatch.
    waitUntil('the pups objective', (w) => w.mission().objective?.id === 'm01_pups'),
    sneak(true),
    // The pipe instruction on screen ends with a 0.15 s fade when the pups objective starts (P2-116); Ginko's "Pups ahead"
    // follows at once, or after a short line already on screen ("Whoa, whoa, whoa!", P2-129): shoot while it is up.
    waitUntil('Ginko\'s pups line', lineSince('M01_160', 'm01_pups'), { timeout: 8 }),
    wait(0.3),
    shot('m01_beat5_pups'),
    // A first time player stops at the nests to listen: the bot starts sneaking once Ginko gets to "Sneak. Soft paws. Watch your
    // noise ring." (P2-129: the line then stays up its full read time while the rat sneaks past).
    waitUntil('Ginko\'s sneak instruction', lineSince('M01_170', 'm01_pups'), { timeout: 15 }),
    wait(1),
    shot('m01_beat5_sneak'),
    optionally([goto([2.2, 0.65], { via: [[1.6, -0.3], [1.9, 0.4]], tol: 0.1, timeout: 30 })]),
    goto('hatch', { via: [[1.9, 0.1], [2.1, -0.4]], tol: 0.15, timeout: 40 }),
    sneak(false),
    waitUntil('Ginko to finish', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
