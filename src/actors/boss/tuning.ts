/**
 * P5-025 Gonzo, the Dobu-kai boss (GAME.md "Chapter 4 systems", Boss: Gonzo; "AI archetypes"): every number of the boss
 * actor. Contract numbers are GAME.md's (scale 2.0 since P7-147, was 1.55; 3 bars, a bite 1 tick, a lunge or a finisher 2, the 0.9 s paw scrape
 * and the 4.0 m/s charge, a 3.0 s wall stun, the 1.2 m slam ring after a 0.8 s raised paw, the junk's 0.4 m shadow for
 * 0.8 s, the bite's 1.0 s tell, a 2.0 s stagger from a perfect block, 1 pip a hit on Haru); the rest is tuning a builder
 * may change (record it in decisions.md). The brain (the phases) is a later task: this is the body, its moves, its hits.
 */
/**
 * P5-030: Gonzo's lantern rim (linear emissive at the outline, `RatModel.setRim`): the arena's lighter lamps' warm amber,
 * so his dark brown coat reads against the dark flood from the boss camera at 6 m. Low numbers: the storm drains lift
 * the exposure 3.4 times.
 */
export const GONZO_RIM: readonly [number, number, number] = [0.11, 0.06, 0.022];

export const GONZO = {
  /**
   * The `gonzo` rat variant's scale (its body is the rat rig at 2.0). P7-147: 2.0 (was 1.55) so he reads about twice Haru's
   * length, as portrait_gonzo and keyart_m40_gonzo_defeated draw him; the body, the nose and the bite's apex grew with the
   * drawn body (x 1.29) so Haru never stands inside his head or haunches and his nose never goes into a wall.
   */
  scale: 2.0,
  /**
   * The body Haru's jaws test (`FightBody`, a vertical cylinder): centred `ahead` m in front of the feet point (the rat's
   * feet point sits behind the middle of its body), `radius` and `height` m. Haru's own capsule as Gonzo's jaws test it
   * is `DOBU.haru` (the rivals' rule). P7-147: was ahead 0.07, radius 0.12, height 0.2 at scale 1.55.
   */
  body: { ahead: 0.09, radius: 0.155, height: 0.26 },
  /** His snout tip, m ahead of the feet (0.156 x 2.0): the bite cone and the charge's front. P7-147: was 0.24. */
  nose: 0.31,
  /**
   * Health: `bars` bars of `perBar` ticks. A bite takes 1 tick, a lunge 2; a hit while he is stunned (a wall stun, a
   * perfect block's stagger) takes `stunBonus` more (a finisher lunge is 2 + 1). A bar never spills into the next on one
   * hit. `gates[i]`: wall stuns needed before bar i can empty (it holds at its last tick until then): GAME.md "the bar
   * empties after 3 wall stuns and 6 ticks".
   */
  health: { bars: 3, perBar: 6, stunBonus: 1, gates: [3, 0, 0] as readonly number[] },
  move: {
    /** Walking (staging and the brain's repositioning) and the body's turn rate. */
    walk: 0.9,
    turnRate: 5,
    /** P5-028: the most he steps down in a walk or a run (off a ramp's side; the walkway's 0.6 m edge stops him). */
    stepDown: 0.25,
  },
  /**
   * The charge: a `tell` s paw scrape with a red floor line along the path (to the first wall, at most `maxDist` m), then a
   * run at `speed` m/s (reached at `accel` m/s2) that cannot turn. A wall in the way stuns him `stun` s (open to bites);
   * the run's end with no wall is a `skid` s stop. Touching Haru in the run is 1 pip (unblockable). A wall bounces him back
   * at `recoil` m/s (about 6 cm) as he goes down.
   */
  charge: { tell: 0.9, speed: 4.0, accel: 14, maxDist: 6, skid: 0.5, stun: 3.0, damage: 1, lineWidth: 0.16, recoil: 0.5 },
  /**
   * The slam: up on the haunches (`rise` s), the right paw raised for `tell` s (the 0.8 s tell), down onto the floor in
   * `down` s; a ground ring runs out from the paw to `ring` m in `ringTime` s. Haru on the floor inside the ring when it
   * passes him loses 1 pip (unblockable: a jump or a dodge beats it); `recover` s after.
   */
  slam: { rise: 0.4, tell: 0.45, down: 0.35, ring: 1.2, ringTime: 0.35, recover: 0.45, damage: 1 },
  /** The roar (phase 2 summons the grunts): `tell` s up on the haunches, `hold` s of the roar, `recover` s down. */
  roar: { tell: 0.3, hold: 1.0, recover: 0.3 },
  /**
   * The junk throw: a scoop (`scoop` s), the lob wound up behind the shoulder, let go at `release` s; the junk flies
   * `flight` s on an arc to the spot (its shadow, `shadow` m across, grows on the floor all the flight); Haru within the
   * shadow when it lands loses 1 pip (the shield blocks it). `recover` s after the release.
   */
  throwJunk: { scoop: 0.3, release: 0.75, flight: 0.8, shadow: 0.4, apex: 0.7, recover: 0.55, damage: 1 },
  /**
   * The bite: a `tell` s rear back with a red flash (the parry cue), then the snap: a `dash` m lunge in `strike` s, jaws
   * shut at `shut` s into it; the cone from `apexAhead` m ahead of the feet reaches `range` m in a `half` rad half angle.
   * A perfect block staggers him `parryStagger` s (open to finishers). `recover` s after the strike.
   */
  bite: { tell: 1.0, strike: 0.2, shut: 0.12, dash: 0.15, apexAhead: 0.13, range: 0.3, half: 0.55, recover: 0.6, damage: 1, parryStagger: 2.0 },
  /** Hit reactions (s): a flinch (additive, no interruption), a stagger (a lunge that lands), the fall (beaten, held). */
  react: { flinch: 0.34, stagger: 0.8, fall: 1.4 },
  /**
   * The hit stop and slow motion hook (bus `fight:feel` on the game clock): a wall stun holds the world `wallStop` s, a
   * bar breaking slows it to `bar.k` for `bar.sec` s, the last tick to `beaten.k` for `beaten.sec` s.
   */
  feel: { wallStop: 0.12, bar: { sec: 0.6, k: 0.3 }, beaten: { sec: 1.0, k: 0.25 } },
  /**
   * The coat's flashes: white on a hit (`hit` colour for `flash` s), the bite tell's red pulse (`bite` strength range), a
   * faint red pulse through the unblockable tells (`heavy`: their floor marks carry them), `pulse` rad/s; the bite's red rises
   * over the last 40% of its tell (from `flashFrom`).
   */
  look: { flash: 0.12, hit: [0.95, 0.9, 0.8] as const, red: [1, 0.1, 0.04] as const, bite: [0.03, 0.2] as const, heavy: [0.025, 0.07] as const, flashFrom: 0.6, pulse: 22 },
  /** A face shown after a hit (s) before the act's own face comes back. */
  painFor: 0.6,
  /** He looks at Haru within this range (m). */
  lookRange: 4,
  /** He fights Haru within this range (the soft lock, the fight camera, the HUD strip) while the fight is on. */
  engageRange: 3.5,
} as const;

/** What Gonzo is doing (the brain picks the moves; staging starts them directly). */
export type GonzoAct = 'idle' | 'walk' | 'charge' | 'slam' | 'roar' | 'throw' | 'bite' | 'stagger' | 'stun' | 'fall';
/** The moves a brain or staging starts (the reactions start themselves). */
export type GonzoMove = 'charge' | 'slam' | 'roar' | 'throw' | 'bite';
export const GONZO_MOVES: readonly GonzoMove[] = ['charge', 'slam', 'roar', 'throw', 'bite'];
/** Where a move is: its telegraph, the strike (the charge's run, the slam's ring, the junk in the air, the snap), recovery. */
export type GonzoPhase = 'tell' | 'strike' | 'recover' | 'hold';

/**
 * P5-028 the boss brain (`gonzoBrain.ts`): when Gonzo picks each move in each phase. Contract numbers (GAME.md "Chapter 4
 * systems", Boss: Gonzo; the P5-028 fairness rules): every strike telegraphed at least `minTell` s, never two strikes (his
 * or a grunt's) inside `gap` s (the shared attack token, `DOBU.token.gap` 1.8 s after a strike ends), 1 pip a hit. The rest is
 * tuning a builder may change (record it in decisions.md).
 */
export const GONZO_BRAIN = {
  /** Fairness: the shortest telegraph of any strike (s) and the shortest time between two strikes' hits (s). */
  minTell: 0.8,
  gap: 1.2,
  /** The arena intro: he stands this long after `gonzo_enters` before the first move (s). */
  enter: 1.2,
  /** A breath between his moves (s, seeded in the range): he never chains moves back to back. */
  rest: [0.5, 0.9] as const,
  /** After he gets up from a wall stun or a stagger (s). */
  restAfterStun: 0.6,
  /**
   * P5-105: after he gets up from a parried stagger (s). A parry is the player's window: 2.0 s reeling plus this rest is
   * 3.8 s to his next bite's tell, its snap 4.9 s after the parry, room for a whole 3 s valve turn. With 0.6 his next bite
   * snapped 3.7 s after the parry and valve B's turn never fit with him biting beside it.
   */
  restAfterParry: 1.8,
  /** A bar breaking: the slow motion plays out before the next phase's roar (s). */
  barPause: 0.7,
  /**
   * Phase 1 (and 2): the slam when Haru is within `slamWithin` m (feet to feet), the charge from `chargeFrom` m out to
   * `chargeTo` m; between them he walks in to slam range. He keeps `faceRoom` m off the low ring's wall when he stalks.
   */
  slamWithin: 0.85,
  chargeFrom: 1.3,
  chargeTo: 6.0,
  /** Phase 2: the junk throw from `throwFrom` m to `throwTo` m; one move in `throwShare` is a throw when both fit. */
  throwFrom: 1.6,
  throwTo: 5.0,
  throwShare: 0.55,
  /**
   * P5-115: at most this many throws in a row on the low ring; then he stops throwing until he has charged or slammed: he
   * walks to a spot `chargeStand` m off Haru with a wall in reach behind him (or closes in to slam when there is none).
   * Without it a Haru standing where no charge line fits was pelted for ever and phase 2 never ended.
   */
  throwsInRow: 3,
  chargeStand: [2.2, 1.7, 2.8] as const,
  /**
   * P5-117: s he stands at a charge spot with no line from where he stopped before he calls it a dud and tries the next; after
   * `spotDuds` duds (Haru still where he was) he closes in to slam instead. Without it he stood at a dud spot for ever.
   */
  spotWait: 0.8,
  spotDuds: 3,
  /**
   * Phase 2: the grunts he roars in (P3-014 rules; one token with him). P5-100: 2 (was 3), at the NE and NW ramp tops, away
   * from valve A; each stands there `gruntHold` s (the stare down, `RivalSpec.hold`) before it comes down. Valve A's flood
   * sends them off (they do not fight in the water): the window to turn it before they come.
   */
  grunts: 2,
  gruntHold: 10,
  /**
   * P5-100: phase 2 with Haru up on the walkway (out of his reach): a throw at most every `walkThrow` s (start to start; he digs
   * the junk out of the piles). The token's gap alone let a throw start every 3.35 s, which left no 3 s turn of a valve.
   */
  walkThrow: 5.5,
  /** Phase 3: the bite (the parry cue) when Haru is within `biteWithin` m; he walks in to `biteStop` m first. */
  biteWithin: 0.48,
  biteStop: 0.4,
  /** Phase 3 on the walkway: a charge along it only within this (m: the walkway curves). */
  walkCharge: [1.3, 2.6] as const,
  /** The water he steps into: at most this deep (m: the wade; the 0.3 flood he keeps out of). */
  wadeMax: 0.09,
  /** A walk that makes no headway for this long (s) gives up its target (a junk pile in the way). */
  stuck: 1.0,
  /** A stuck walk backs out toward the room's middle for up to this long (s) before the next plan. */
  unstick: 1.5,
  /** Retry: Haru knocked out in the fight goes back to the phase start after this (s of the knock out hold). */
  retryHold: 0.5,
} as const;
