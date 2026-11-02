import type { Vec3Tuple } from '../core/events';

/**
 * P5-022 Food lure (GAME.md "Chapter 4 systems": Food lure), pure rules: no three, no physics. The fish scrap is a throwable
 * (pouch id `fish_scrap`, 2 a job when a mission grants it; never bought in the workshop). Thrown with the throw button it
 * lands and lies `LURE.life` s; every cat within `LURE.radius` m that is not hunting walks over and eats it `LURE.eat` s (it
 * leaves its post and faces the scrap). A cat on the hunt (Shiro, a market cat chasing or pouncing) is never turned. The
 * scrap's landing is a 0.3 m noise. The runtime (`world/throwables/throwSystem.ts`) draws the scrap and asks the cats
 * (`CatSystem.lure`); the market cat's brain (`actors/cat/marketCatBrain.ts`) walks and eats.
 */
export const LURE = {
  /** Seconds the scrap lies for new takers (a cat already at it eats it to the end). */
  life: 6,
  /** A cat's feet within this (m, on the floor plane) of the scrap smell it. */
  radius: 6,
  /** ... and within this height (m) of it (a cat on a roof over the yard does not). */
  height: 1.5,
  /** Seconds a cat eats. */
  eat: 5,
  /** The landing's noise (m). */
  noise: 0.3,
  /** How far from the scrap the eating cat's feet stand (m): its head reaches down over it. */
  standOff: 0.17,
  /** A cat further than this walks over at a run (m); nearer it walks. */
  runOver: 2.5,
} as const;

const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** A fish scrap on the floor. It lies `LURE.life` s for new takers; while a cat eats it, it stays until the meal ends. */
export class FishScrap {
  age = 0;
  /** Cats that took it (walking over or eating). */
  readonly takers = new Set<string>();
  /** Cats eating it now. */
  readonly eaters = new Set<string>();
  /** Set when the last eater finished: the scrap is eaten. */
  eaten = false;
  constructor(
    readonly id: string,
    readonly at: Vec3Tuple,
  ) {}

  /** Past its life: no new cat takes it. */
  get stale(): boolean {
    return this.age >= LURE.life - 1e-9;
  }

  /** Gone from the floor: eaten, or stale with no cat walking to it or eating it. */
  get gone(): boolean {
    return this.eaten || (this.stale && this.takers.size === 0);
  }

  step(dt: number): void {
    this.age += dt;
  }

  /** A cat took it (walks over). */
  take(id: string): void {
    this.takers.add(id);
  }

  /** A cat left it without finishing (it was called away, or the scrap went stale before it got there). */
  drop(id: string): void {
    this.takers.delete(id);
    this.eaters.delete(id);
  }

  /** A cat reached it and eats. */
  startEating(id: string): void {
    this.takers.add(id);
    this.eaters.add(id);
  }

  /** A cat finished eating: with no other cat on it the scrap is eaten. */
  finish(id: string): void {
    this.eaters.delete(id);
    this.takers.delete(id);
    if (this.eaters.size === 0) this.eaten = true;
  }

  /** How much of it is left to draw (1 whole, 0 eaten): it shrinks over the meal of its first eater. */
  left(eatT: number): number {
    if (this.eaten) return 0;
    if (this.eaters.size === 0) return 1;
    return Math.max(0.15, 1 - 0.85 * Math.min(1, eatT / LURE.eat));
  }
}

/** A cat as the lure sees it. */
export interface LureCat {
  id: string;
  pos: Vec3Tuple;
  /** On the hunt (Shiro, a market cat chasing or pouncing): never turned. */
  hunting: boolean;
  /** It is busy with a scrap already (walking to one or eating). */
  busy: boolean;
}

/** Whether `cat` takes `scrap`: not hunting, not busy with another scrap, the scrap fresh, within 6 m and 1.5 m of height. */
export function lureTakes(cat: LureCat, scrap: Pick<FishScrap, 'at' | 'stale' | 'takers'>): boolean {
  if (cat.hunting || cat.busy || scrap.stale || scrap.takers.has(cat.id)) return false;
  if (Math.abs(cat.pos[1] - scrap.at[1]) > LURE.height) return false;
  return flat(cat.pos, scrap.at) <= LURE.radius + 1e-9;
}

/** Where a cat at `from` stands to eat the scrap at `at`: `LURE.standOff` short of it on its side, facing it. */
export function eatSpot(from: Vec3Tuple, at: Vec3Tuple): { pos: Vec3Tuple; yaw: number } {
  const d = flat(from, at);
  const ux = d > 1e-4 ? (from[0] - at[0]) / d : 0;
  const uz = d > 1e-4 ? (from[2] - at[2]) / d : -1;
  const pos: Vec3Tuple = [at[0] + ux * LURE.standOff, at[1], at[2] + uz * LURE.standOff];
  return { pos, yaw: Math.atan2(at[0] - pos[0], at[2] - pos[2]) };
}
