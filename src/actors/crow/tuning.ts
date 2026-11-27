/**
 * Crows (P4-006): every number of the rooftop crow. GAME.md "Chapter 3 systems" (Crows) and "AI archetypes" (Crow).
 *
 * A crow circles 6 to 10 m over open roof by day. It sees Haru in the open (nothing within `sight.cover` m over his head,
 * not hidden or squeezed, a clear line from the crow) within `sight.across` m across (horizontal distance); it locks on
 * for `lock` s, then dives. Its shadow on the roof grows for the whole dive (`dive.time`, the telegraph). The hit lands on
 * a `hit.radius` circle at the spot locked `dive.aimFix` s before impact: `hit.damage` pip, a `hit.knock` m knockback and
 * the carried item dropped. Cover (at any time in the lock or the dive) or a dodge (any time in the dive) breaks it. Then
 * `cooldown` s before that crow may lock again. At night crows roost (perched, blind). Over a street gap (a cable bridge,
 * `sight.gap`) a crow never stoops: it does not see a rat there, nor one within `refuge` m of Karasu perched on his dish.
 *
 * Real scale: a jungle crow is about 0.55 m beak to tail with a wing span near 1.0 m, so it dwarfs the 0.2 m rat.
 */
export const CROW = {
  /** Body scale of a plain crow (1 = about 0.55 m long) and of Karasu (bigger than any crow over the roofs). */
  scale: { crow: 1, karasu: 1.22 },
  circle: {
    /** Radius of the circle (m). */
    radius: 4,
    /** Height over the roof (m): the band 6 to 10 m; the bob keeps it inside. */
    height: 7.6,
    bob: 0.5,
    bobPeriod: 5.3,
    /** Glide speed along the circle (m/s). */
    speed: 4.2,
    /** How fast the circle's centre drifts toward the rat in a lock, or back home (m/s). */
    drift: 1.4,
    /** Height while locked (m over the roof): it drops a little over the rat, still in the band. */
    lockHeight: 6.6,
    /** Height change rate (m/s) between the circle and lock heights. */
    climb: 1.2,
  },
  sight: {
    /** Sees a rat within this horizontal distance (m). */
    across: 8,
    /** Anything this close over the rat's back (m, from the floor) is cover. */
    cover: 0.6,
    /**
     * P4-027: a rat on a balance line with no floor within this much (m) under its feet is over a street gap (on the cable
     * bridge): a crow never stoops into the canyon between buildings. The floor ray starts `gapProbe` m under the feet
     * (under the cable).
     */
    gap: 3.0,
    gapProbe: 0.08,
  },
  /**
   * P4-027: no crow stoops within this flat distance (m) of a perched NPC crow (Karasu on his dish): a rat there is not
   * seen. It covers his nest's whole deliver spot, so the shiny things are given in peace.
   */
  refuge: 1.8,
  /** Lock time before the dive (s). */
  lock: 1.2,
  /**
   * P7-437: the stoop lines up in the player's view. In a lock the crow leaves its circle for a small loop `reach` m out
   * from the rat along the camera's flat forward (loop radius `loop` m, `height` m over the rat's feet: a flatter stoop than
   * one from the circle's 6 to 10 m, so the start sits in the frame over the rat), blended in over `blend` s (and
   * out again over `blend` s once the lock ends without a dive). So the dive comes at the rat from in front of the lens, not
   * from over or behind the camera. The dive at a rat is then a straight stoop onto the spot (`dive.stoopPow`: it speeds
   * up), not the old late vertical drop, so it stays in the follow frame from its first frame. Times are unchanged: the
   * lock, the dive, the aim fix, the hit and the dodge window are as before.
   */
  line: { reach: 5.5, height: 4.6, loop: 0.7, blend: 1.0 },
  dive: {
    /** Dive length (s): the shadow telegraph grows over all of it. */
    time: 1.0,
    /** The hit spot stops following the rat this long before impact (s). */
    aimFix: 0.4,
    /** The crow's body centre over the spot at impact (m): talons forward, just above the roof. */
    strikeY: 0.14,
    /** Vertical ease exponent (the stoop drops late and fast) and horizontal ease (closes over the spot early). */
    dropPow: 1.7,
    /** P7-437: a dive at the rat flies a straight line to the strike point, its progress `u ** stoopPow` (it speeds up). */
    stoopPow: 1.35,
  },
  hit: {
    radius: 0.35,
    /** Height window (m) between the spot and the rat's feet for a hit. */
    dy: 0.35,
    damage: 1,
    /** Knockback distance (m) along the dive, over `knockTime` s. */
    knock: 0.5,
    knockTime: 0.25,
  },
  /** Climb back to the circle after the strike (s). */
  recover: 1.6,
  /** Pull up speed after a strike (m/s, horizontal). */
  pullUp: 4.5,
  /** No new lock this long after a strike or a broken dive (s). */
  cooldown: 4,
  /** Flap bursts while circling: one burst of `flaps` beats every `every` s (glide between). */
  flap: { hz: 3.2, flaps: 3, every: 4.5 },
  /** The ground shadow under a circling crow: faint and soft; the telegraph grows from `start` to `end` wing span (m). */
  shadow: { circleOpacity: 0.16, circleSpan: 0.55, start: 0.4, end: 1.05, startOpacity: 0.62, endOpacity: 0.92 },
} as const;

/** Karasu's perched idles (s): how long each lasts and the quiet between them. */
export const KARASU_IDLE = {
  still: [1.6, 3.2] as const,
  tilt: 1.3,
  preen: 2.2,
  hop: 0.7,
  look: 1.8,
  /** P7-181: the cutscene acts: a wing shift and a lean over the rim. */
  ruffle: 1.1,
  lean: 3.4,
  /** Hop: height (m) and the turn it ends on (rad). */
  hopHeight: 0.09,
  hopTurn: 0.45,
} as const;

/**
 * P7-437 negative control (debug only, `region('crows', {op: 'oldSwoop', on})`): `old` flies the pre P7-437 swoop (no line
 * up in the view, the late vertical drop, no sky framing), so a framing probe can show it catches the old fault.
 */
export const crowSwoopDebug = { old: false };
