/**
 * P3-014 Dobu-kai rats: every number of the rival rats (GAME.md "Chapter 2 systems", Dobu-kai rats). The contract numbers
 * are the GAME.md ones (walk 1.0 and run 2.8 m/s, hop 0.25 m, drop 1 m, circle at 0.35 to 0.5 m, a 0.35 s rear back
 * before a bite, a 0.6 s crouch before a lunge, 3 health and the thief 2); the rest are tuning a builder may change
 * (record it in decisions.md).
 *
 * Move set (the whole of it): walk, run, turn, hop up to `move.hopUp`, drop down to `move.drop`, circle a foe, the bite and
 * the lunge, a stagger and a knockback when hit, run off when beaten. A Dobu-kai rat NEVER squeezes (it is too big for
 * every squeeze gap: `findSqueeze` blocks scale over 1.15 with `too_big`), never walks a balance line, never climbs a
 * wall, pole, towel or cord and never swings. Losing one comes from those moves (decisions.md 2026-10-20).
 */
export const DOBU = {
  /** The body Haru's jaws test (`FightBody`: a vertical cylinder round the feet point) and its nav clearance. */
  body: { radius: 0.06, height: 0.13 },
  /**
   * Haru's body as a rival's jaws test it: a capsule along his heading from `back` m behind his feet to `front` m ahead
   * (his nose is 0.156 m ahead), radius `r`.
   */
  haru: { back: 0.09, front: 0.14, r: 0.03 },
  move: {
    walk: 1.0,
    run: 2.8,
    /** Speed while circling a foe, and backing off one that came too close. */
    circle: 0.55,
    /** Acceleration and braking (m/s2) and the turn rate (rad/s) of the body's heading. */
    accel: 7,
    brake: 10,
    turnRate: 9,
    /** A step the feet just walk over (m); higher is a hop, up to `hopUp`; a fall of up to `drop` is a drop. */
    step: 0.035,
    hopUp: 0.25,
    drop: 1.0,
    /** A hop or a drop takes this long (s). */
    hopTime: 0.26,
    /** Run when the foe (or the path's end) is farther than this (m), else walk. */
    runFrom: 1.6,
  },
  /** Seeing Haru: range, half cone (rad), all round within `near`, fill per s at full sight, decay per s, eye height. */
  sight: { range: 6, half: 1.25, near: 1.0, fill: 2.5, decay: 0.5, eye: 0.08 },
  fight: {
    /** Inside this (m) a rat circles instead of approaching; it approaches again past `engage + hysteresis`. */
    engage: 0.8,
    hysteresis: 0.3,
    circleMin: 0.35,
    circleMax: 0.5,
    /** Seconds between flips of the circling direction (seeded within). */
    flip: [1.4, 2.6] as const,
  },
  bite: {
    /** The telegraph: rear back and squeal (s). */
    windup: 0.35,
    /** Starts from this far or nearer (m, feet to feet). */
    range: 0.52,
    /** The snap: the body dashes `dash` m in `strike` s; the jaws are open from `open` s into it. */
    strike: 0.15,
    dash: 0.2,
    open: 0.03,
    recover: 0.45,
    damage: 1,
  },
  lunge: {
    /** The telegraph: a low crouch (s). */
    windup: 0.6,
    /** Starts between these distances (m). */
    min: 0.38,
    range: 0.95,
    /** The dash: `dist` m in `dash` s (ease out, the jaws open all the way). */
    dash: 0.3,
    dist: 0.5,
    /** After a hit, after a miss (s). */
    recoverHit: 0.45,
    recoverMiss: 0.9,
    damage: 1,
  },
  /** The jaws: a point `ahead` m in front of the feet at scale 1 (the snout tip is 0.156 m ahead), radius `r`. */
  jaw: { ahead: 0.156, r: 0.012 },
  /** One attack token per group: the gap after an attack (s) and each rat's own cooldown range (s, seeded). */
  token: { gap: 1.8, cooldown: [2.0, 3.0] as const, hold: 2.0 },
  /** Knockback decay (1/s). */
  knockDecay: 8,
  /** P4-082: a grunt takes 5 (was 3: one combo beat it), the thief 2. */
  health: { grunt: 5, thief: 2, sentry: 4 },
  /**
   * P4-082 the guard (GAME.md "Combat feel"): a rat of `kinds` braces against bites: a bite on it is blocked (no damage, no
   * stagger) except while it recovers from its own attack (the punish window) or is stunned. A lunge breaks the guard (the
   * combo's third attack is a lunge: blocked bites still count for the chain). A blocked bite still shoves it back along the
   * bite (the bite's knockback for `shove` s), except while it winds up or strikes (it holds its ground). The coat flashes
   * a cool `flash` colour for `RIVAL_FEEL.flash` s. After a stun it is wary for `wary` s more: a lunge then staggers it
   * `waryStagger` s (no stun, so no finisher window) until it runs out.
   */
  guard: { kinds: ['grunt'] as readonly RivalKind[], shove: 0.35, flash: [0.32, 0.4, 0.55] as const, wary: 2.5, waryStagger: 0.4 },
  /** Chance a windup is a lunge (when the distance allows both). */
  lungeChance: { grunt: 0.4, thief: 0.15, sentry: 0.3 },
  /** Beaten: runs off at `speed` and is gone after `gone` s. */
  flee: { speed: 2.8, gone: 4 },
  /** Lose: not seen for `unseen` s with no path to the last seen spot; a search looks round for `search` s. */
  lose: { unseen: 5, search: 4, arrive: 0.3 },
  /**
   * P3-015 tail (GAME.md "Tail and lose"): a tailing rat keeps its own gap along Haru's trail, seeded in `keep` (m: 3 to 5
   * m behind), never attacks, stops when he stops. Speed = Haru's speed + `gain` x (gap - keep), 0 to a run. A rat off the
   * trail (just spawned) joins it at the nearest sample within `join` m; the station search looks `ahead` samples on. Out of
   * sight for `closeAfter` s it closes in along the trail (at a walk) to `closeTo` m behind his trail's end. It waits
   * `waitBack` m short of a segment it cannot do.
   */
  tail: { keep: [3.8, 4.5] as const, gain: 1.6, join: 0.5, ahead: 360, closeAfter: 1.5, closeTo: 0.5, waitBack: 0.3 },
  /**
   * P3-015 the thief's scripted run: a lead of `lead` m along his route is kept at a full run; further behind he slows
   * linearly to `slow` m/s at `lead + span`. Haru more than `far` m behind for `farFor` s: `thief:lost` (he got away). A
   * hop or a drop of the route takes `hopTime` s.
   */
  thief: { lead: 2.5, span: 3.0, slow: 0.8, far: 8, farFor: 6, hopTime: 0.3 },
  /** The nav grid (m): cell size and how high over the floor it looks for a surface. */
  nav: { cell: 0.05, top: 0.6, window: 16 },
} as const;

/** P5-006: `sentry` is the camp's lookout on a tower (a lighter lamp on its head; it never leaves the tower). */
export type RivalKind = 'grunt' | 'thief' | 'sentry';
