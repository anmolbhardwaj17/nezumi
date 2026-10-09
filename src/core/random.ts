import { createRng, type Rng } from './rng';

/**
 * The game's one shared random source (P2-093) for anything not scattered from its own fixed seed (dust puff lifetimes
 * today; idles and other life later). Game code never uses the unseeded Math random call; random.test.ts greps src for it. It starts on
 * a fixed seed, so unit tests, verify pages and debug pages draw the same numbers on every run; normal play reseeds it
 * once at boot (`main.ts`), and `debug.startMission(id, {seed})` reseeds it for a mission.
 */
export const FIXED_SEED = 0x6e657a75;

let rng: Rng = createRng(FIXED_SEED);
let seedNow = FIXED_SEED;

/** A number in [0, 1) from the shared stream. */
export function gameRandom(): number {
  return rng();
}

/** Restarts the shared stream from `seed` (the same seed always gives the same numbers). */
export function seedGameRandom(seed: number): void {
  seedNow = seed >>> 0;
  rng = createRng(seedNow);
}

/** The seed the stream last started from. */
export function gameRandomSeed(): number {
  return seedNow;
}
