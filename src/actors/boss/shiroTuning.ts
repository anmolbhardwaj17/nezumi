/**
 * P6-028 Shiro the boss (GAME.md "Chapter 5 systems", Boss: Shiro): every number of the boss actor. Contract numbers are GAME.md's: a bar of
 * 3 segments (his will, never his health: Haru's bites do not touch it), every tell 0.8 s, a pounce of up to 1.8 m (1.5x with a gust, the ring
 * shows it), a 0.6 m swipe, a pin of 1 pip held 1.5 s (0.8 s with a struggle press), a 2.5 s stun after a slam into steel. The rest is tuning
 * a builder may change (record it in decisions.md). No brain here: the brain picks the moves, this is the body.
 */
export const SHIRO_BOSS = {
  /** The boss bar: `bars` segments of `perBar` ticks each (a slam or a bolt takes one tick of phase 1's or 2's segment). */
  will: { bars: 3, perBar: 3 },
  /** His size on screen for the HUD, in rat boxes (a cat is about 3 rats long and high). */
  hudScale: 3,
  /** Walking speeds on the roof (m/s) and his turn rate (rad/s). */
  move: { stalk: 0.45, walk: 1.0, run: 3.2, turnRate: 5 },
  /**
   * The pounce: `tell` s crouch and butt wiggle with the ring on the floor at the landing, then a leap of at most `reach` m (`gustMul` x with
   * a gust). His fore paws land on the ring's centre: the feet stop `pawAhead` m short of it. Haru within `ring` m of the centre when he lands
   * is caught. `recover` s after a miss. `into`: a pounce that ends in steel is cut `hitAt` of the way through its arc, with his nose `nose` m ahead of the feet on the steel.
   */
  pounce: { tell: 0.8, reach: 1.8, gustMul: 1.5, pawAhead: 0.2, ring: 0.24, recover: 0.5, hitAt: 0.86, nose: 0.3 },
  /** The swipe: `tell` s paw raise, `strike` s across a `reach` m arc of `half` rad either side of his nose, a `lunge` m step in, `recover` s. The raised arm and paw thicken by `pawArm`, `pawHand`. */
  swipe: { tell: 0.8, strike: 0.22, reach: 0.6, half: 1.0, lunge: 0.2, recover: 0.43, pawArm: 0.3, pawHand: 0.5 },
  /** A catch is a pin: `cost` pips, held `hold` s, or `struggle` s from its start with a struggle press. His paw comes up `release` s after. */
  pin: { cost: 1, hold: 1.5, struggle: 0.8, release: 0.3 },
  /** The slam into steel: `reel` s of the clang reel inside `stun` s down (open to Haru), bounced `recoil` m back off the steel. */
  slam: { reel: 0.55, stun: 2.5, recoil: 0.16, stop: 0.1, fall: 0.22 },
  /** P6-060 his body as a solid for Haru (`bodyPushOut`): he has no collider. A capsule along his heading, `tail` m behind his feet to `front` m ahead, `r` m round. */
  solid: { tail: 0.15, front: 0.2, r: 0.085, haruR: 0.035, haruBack: 0.08, haruFront: 0.09, dy: 0.15 },
  /** P6-031 his tail as a bite's target (m): this far behind his feet, its radius and height. */
  tail: { back: 0.3, r: 0.07, h: 0.14 },
  /** The wet dog shake (s). */
  shake: { time: 1.1 },
  /** The slip off the wet edge (s): he goes backward over the lip and catches it with his claws. */
  slip: { time: 0.8 },
  /** Hanging by the tail: the tail's end this far past the lip and under it (m); his twist round as the claws let go (s). */
  hangTail: { out: 0.2, down: 0.1, twist: 0.35 },
  /**
   * Pulled up: `top` s up the wall until the tail's end stands `over` m over the lip, `flip` s to kick off, twist and catch the lip, `hold` s there,
   * then hauled in over it, his feet `in` m inside the lip at the end, `time` s in all.
   */
  pullUp: { top: 1.0, over: 0.12, flip: 0.3, hold: 0.25, time: 2.1, in: 0.45 },
  /** P6-030 a missed window: he hauls himself back over the lip (the pull up's last move, this long) with his feet `in` m inside it. */
  climbBack: { time: 0.7 },
  /** P6-030 a let go: the fall to the sign frame (s), bent knees on the landing and the wait before he looks up (s). */
  drop: { time: 0.55, land: 0.4 },
  /** The bell falls off the collar this long into the walk away, then this long to the floor (s). */
  bell: { drop: 0.5, fall: 0.28 },
  /** The walk away starts after this (s): he looks at Tetsu first. */
  walkAway: { wait: 0.9 },
} as const;

/** What Shiro is doing (a brain or staging picks the moves). */
export type ShiroAct = 'idle' | 'stalk' | 'walk' | 'run' | 'hop' | 'ambush' | 'pounce' | 'swipe' | 'slam' | 'stun' | 'pin' | 'shake' | 'slip' | 'hang_claws' | 'hang_tail' | 'pull_up' | 'climb_back' | 'drop' | 'sit' | 'walk_away';
export const SHIRO_ACTS: readonly ShiroAct[] = ['idle', 'stalk', 'walk', 'run', 'hop', 'ambush', 'pounce', 'swipe', 'slam', 'stun', 'pin', 'shake', 'slip', 'hang_claws', 'hang_tail', 'pull_up', 'climb_back', 'drop', 'sit', 'walk_away'];
/** Where a move is: its tell, the strike, recovery, or a held act. */
export type ShiroPhase = 'tell' | 'strike' | 'recover' | 'hold';
