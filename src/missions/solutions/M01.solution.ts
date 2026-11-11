import { BRIDGE, LED_STRING, NESTS, ROUTE_BENCH, SHRINE } from '../../world/regions/den/layout';
import { face, goto, hold, jump, optionally, retry, shot, sneak, wait, waitUntil } from '../../debug/autopilot/steps';
import type { Solution, World } from '../../debug/autopilot/types';
import { atOutro, outroStills } from './talkStills';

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
/** The cheese between two pups' nests (defs/M01.ts cheese_pups). */
const CHEESE_PUPS: [number, number] = [NESTS.pups[0].x - 0.1, 0.65];

/**
 * Beat 2 (P2-066): the double jump to the dais ledge, 22 cm east of the chopstick ladder (so the jump never catches the
 * ladder): a run up north toward the dais' south face, the take-off 0.42 m short of it, the second press near the top of
 * the first jump; the forepaws catch the 70 cm edge and the held stick pulls the rat up.
 */
const DAIS_X = SHRINE.cx + 0.22;
const DAIS_FACE = SHRINE.cz + SHRINE.hz;
export const DAIS_JUMP = { runUp: [DAIS_X, DAIS_FACE + 0.95] as [number, number], takeoff: [DAIS_X, DAIS_FACE + 0.42] as [number, number], toward: [DAIS_X, SHRINE.cz] as [number, number], hold: 0.25, double: 0.27 } as const;

/** Beat 4: the wet pipe is a balance line. The run up is on its line west of its end; the rat walks onto it from the bank. */
export const PIPE_WALK = { runUp: [BRIDGE.x0 - 0.4, BRIDGE.z] as [number, number], onLine: [BRIDGE.x0 + 0.45, BRIDGE.z] as [number, number] } as const;

/**
 * Beat 5, the LED string route (layout.ts LED_STRING): a hop onto Denki's bench in front of its east end, a step back to
 * line up behind the string's start, then along the string (a balance line, sneaking) and off its end onto the hatch towel.
 */
export const BENCH_HOP = { takeoff: [ROUTE_BENCH.start[0], -1.36] as [number, number], toward: [ROUTE_BENCH.start[0], -1.8] as [number, number], hold: 0.16 } as const;
const LED_DIR = (() => {
  const dx = LED_STRING.to[0] - LED_STRING.from[0];
  const dz = LED_STRING.to[2] - LED_STRING.from[2];
  const l = Math.hypot(dx, dz);
  return [dx / l, dz / l] as const;
})();
/** On the bench top, 14 cm behind the string's start along its line. */
export const LED_BEHIND: [number, number] = [LED_STRING.from[0] - LED_DIR[0] * 0.14, LED_STRING.from[2] - LED_DIR[1] * 0.14];
/** Past the string's end on its line, over the hatch towel. */
export const LED_PAST: [number, number] = [LED_STRING.to[0] + LED_DIR[0] * 0.12, LED_STRING.to[2] + LED_DIR[1] * 0.12];

/**
 * Solution for M01 "Rain on Tin" (P2-066, the new movement; input actions only, nothing here moves or places the rat):
 * walk to the ladder, double jump and grab the 70 cm dais edge, drop off the dais (a landing roll), squeeze through the drawer
 * slot, walk onto the wet pipe and balance across it (sprinting on it), rear up to spot the pups, then take Denki's LED
 * string (a traversal route: a hop onto the bench, a balance line over the pups' corner) to the hatch and listen to Ginko.
 * The three cheese detours are optional (they may fail). Camera turns use the look input.
 */
export const M01_SOLUTION: Solution = {
  // P2-121: a New Game run (verify --mission M01) opens on the Chapter 1 intro: skipped through input, as a player would.
  intro: 'skip',
  steps: [
    // Beat 1: wake up, walk to the ladder.
    shot('m01_beat1_wake'),
    goto('a_ladder', { tol: 0.1 }),

    // Beat 2: the double jump to the dais edge beside the ladder (the climb is the other way up), then the shrine cheese.
    shot('m01_beat2_ladder'),
    retry(
      [
        goto(DAIS_JUMP.runUp, { tol: 0.08, timeout: 20 }),
        face({ yaw: PI }),
        jump({ toward: DAIS_JUMP.toward, takeoff: DAIS_JUMP.takeoff, hold: DAIS_JUMP.hold, double: DAIS_JUMP.double }),
        waitUntil('up on the dais', (w) => (w.pos()?.[1] ?? 0) > SHRINE.h - 0.05, { timeout: 4 }),
        shot('m01_beat2_dais'),
        // The objective is the shrine itself (0.3 m round its anchor); the pull up lands 0.37 m from it.
        optionally([goto([-2.3, -1.58], { tol: 0.1, timeout: 12 })]),
        goto('shrine', { tol: 0.1, timeout: 12 }),
      ],
      done('m01_climb'),
      { tries: 3 },
    ),

    // Beat 3: off the dais' east side at a walk (a 70 cm drop: the landing roll), round the pier, through the drawer slot.
    waitUntil('the squeeze objective', (w) => w.mission().objective?.id === 'm01_squeeze'),
    goto('a_chest_west', { via: [[SHRINE.cx + SHRINE.hx + 0.3, SHRINE.cz + 0.1], [-1.25, -0.9]], tol: 0.05 }),
    shot('m01_beat3_drawer'),
    goto([-1.2, 1.285], { tol: 0.05 }),
    retry([goto([-1.2, 1.285], { tol: 0.06 }), face({ yaw: PI / 2 }), goto('a_chest_east', { tol: 0.12, timeout: 20 })], done('m01_squeeze'), { tries: 2 }),

    // Beat 4: cheese at the stall, then onto the wet pipe from its west end and along it before the flood.
    waitUntil('the pipe objective', (w) => w.mission().objective?.id === 'm01_pipe'),
    optionally([goto([-0.3, 1.4], { tol: 0.1, timeout: 12 })]),
    retry(
      [
        goto(PIPE_WALK.runUp, { tol: 0.08, timeout: 25 }),
        shot('m01_beat4_pipe'),
        face({ yaw: PI / 2 }),
        // Walk onto it (a walk on needs the stick along the line), then sprint along it.
        goto(PIPE_WALK.onLine, { tol: 0.12, timeout: 10 }),
        shot('m01_beat4_balance'),
        goto('a_bridge_east', { mode: 'sprint', tol: 0.12, timeout: 12 }),
      ],
      done('m01_pipe'),
      { tries: 4 },
    ),

    // Beat 5: listen, rear up to spot the pups over the nest rims, the cheese between two nests, then the LED string.
    waitUntil('the pups objective', (w) => w.mission().objective?.id === 'm01_pups'),
    sneak(true),
    // The pipe instruction on screen ends with a 0.15 s fade when the pups objective starts (P2-116); Ginko's "Pups ahead"
    // follows at once, or after a short line already on screen ("Whoa, whoa, whoa!", P2-129): shoot while it is up.
    waitUntil('Ginko\'s pups line', lineSince('M01_160', 'm01_pups'), { timeout: 8 }),
    wait(0.3),
    shot('m01_beat5_pups'),
    // "Rear up. Stand tall and look over the nest rim.": a tap keeps the rat up until it moves.
    waitUntil('Ginko\'s rear up line', lineSince('M01_360', 'm01_pups'), { timeout: 20 }),
    wait(0.6),
    hold('rear', { seconds: 0.12 }),
    waitUntil('the pups spotted', (w) => w.events().some((e) => e.type === 'pups_spotted'), { timeout: 4 }),
    wait(0.5),
    shot('m01_beat5_rear'),
    optionally([goto(CHEESE_PUPS, { via: [[CHEESE_PUPS[0] - 0.6, -0.3], [CHEESE_PUPS[0] - 0.3, 0.4]], tol: 0.1, timeout: 30 })]),
    goto(ROUTE_BENCH.start, { via: [[CHEESE_PUPS[0] - 0.6, 0.0], [CHEESE_PUPS[0] - 0.4, -1.0]], tol: 0.06, timeout: 40 }),
    retry(
      [
        goto(ROUTE_BENCH.start, { tol: 0.06, timeout: 10 }),
        face({ yaw: PI }),
        sneak(false),
        jump({ toward: BENCH_HOP.toward, takeoff: BENCH_HOP.takeoff, hold: BENCH_HOP.hold }),
        sneak(true),
        waitUntil('on the bench', (w) => (w.pos()?.[1] ?? 0) > 0.2, { timeout: 2 }),
      ],
      (w) => (w.pos()?.[1] ?? 0) > 0.2,
      { tries: 3 },
    ),
    goto(LED_BEHIND, { tol: 0.04, timeout: 10 }),
    shot('m01_beat5_led'),
    // P7-190: the pups step ends at the hatch's 0.35 m radius and the outro then places Haru for its two shot: these legs end there.
    goto(LED_PAST, { tol: 0.1, timeout: 20, until: atOutro }),
    goto('hatch', { tol: 0.15, timeout: 20, until: atOutro }),
    sneak(false),
    // P7-190: a still per shot of the outro (Ginko's end talk staged as a cutscene).
    ...outroStills('m01', 'M01'),
    waitUntil('Ginko to finish', (w) => w.mission().status === 'complete', { timeout: 90 }),
  ],
};
