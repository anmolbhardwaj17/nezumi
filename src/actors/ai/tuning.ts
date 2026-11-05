/**
 * AI sense tuning per archetype (GAME.md stealth model). Pure data. The numbers are rat scale: a human sees a 20 cm rat
 * far less well than a human, so `fillRate` is "meter units per second for a walking rat in full light at point blank,
 * straight ahead", already including that the rat is small. Everything else (distance, light, movement, angle) scales it.
 */
export type ArchetypeId =
  | 'night_cook' | 'officer' | 'officer_bike' | 'mori' | 'sweeper' | 'shopkeeper' | 'jogger' | 'cat' | 'cctv'
  | 'staff' | 'bagman' | 'customer' | 'exterminator' | 'maintenance_worker'
  | 'priest' | 'old_cook' | 'dogcatcher' | 'attendant' | 'bather' | 'mori_bath'
  | 'pedestrian'
  | 'dobu_grunt' | 'dobu_sentry'
  | 'kujo_staff' | 'dock_worker';

export interface ArchetypeTuning {
  /** Eye height above the feet (m); the occlusion ray starts here. */
  eyeHeight: number;
  /** Central vision cone: half angle (degrees) and range (m). */
  visionHalfAngleDeg: number;
  visionRange: number;
  /** Peripheral cone (wider, much shorter): half angle (degrees) and range (m). */
  peripheralHalfAngleDeg: number;
  peripheralRange: number;
  /** Meter fill per second at distance 0, straight ahead, light 1, walking. */
  fillRate: number;
  /** Floor of the light multiplier: a cat still sees something in the dark. 0.05 for humans. */
  lightFloor: number;
  /** Multiplier on every noise radius this AI hears (1 = the radius as emitted). */
  hearing: number;
  /** Meter lost per second once the rat has been out of sight for `decayDelay`. */
  decayPerSec: number;
  decayDelay: number;
  /**
   * P4-013: attention, not eyesight: nothing farther than this (m) registers at all (both cones), while the falloff inside it
   * still runs over `visionRange` (a pedestrian sees normally but only takes in what is right by him). None: no such limit.
   */
  noticeRange?: number;
  /**
   * P6-013: how far above his feet (m) a heard noise must be to make him look up (`LookUp`); none: `LOOK_UP.minRise` (1.0 m).
   * The hazmat staff's hood and mask: 1.5 m.
   */
  lookUpRise?: number;
}

export const ARCHETYPES: Record<ArchetypeId, ArchetypeTuning> = {
  // The M01 kitchen guard: tired, looking at his work. Average everything, the reference the others scale from. (P2-012: the lamp pool climb to alert is slowed by ESCALATION, not by this rate.)
  night_cook: { eyeHeight: 1.55, visionHalfAngleDeg: 55, visionRange: 8, peripheralHalfAngleDeg: 100, peripheralRange: 3, fillRate: 1.6, lightFloor: 0.05, hearing: 1, decayPerSec: 0.18, decayDelay: 0.8 },
  // Patrol officer on foot: trained, narrower and longer cone than a cook, alert but slow to decay (keeps looking).
  officer: { eyeHeight: 1.6, visionHalfAngleDeg: 50, visionRange: 10, peripheralHalfAngleDeg: 95, peripheralRange: 3.5, fillRate: 1.9, lightFloor: 0.06, hearing: 1.1, decayPerSec: 0.16, decayDelay: 1.0 },
  // Officer on a bicycle: sees far down the street but is moving fast, so a tighter cone and quicker to lose you.
  officer_bike: { eyeHeight: 1.5, visionHalfAngleDeg: 40, visionRange: 12, peripheralHalfAngleDeg: 80, peripheralRange: 3, fillRate: 1.7, lightFloor: 0.06, hearing: 0.7, decayPerSec: 0.22, decayDelay: 0.6 },
  // Inspector Mori: the best human senses in the game (a boss). P2-033: a detective's look, slow and methodical: a longer, narrower
  // cone than anyone (he looks where he points his flashlight), quick fill, sharp ears, slowest to forget (every archetype is back
  // to unaware within 6 s, tested). His pace (slow walk, long looks, a thorough search) is `ARCHETYPE_PACE.mori`.
  mori: { eyeHeight: 1.68, visionHalfAngleDeg: 40, visionRange: 15, peripheralHalfAngleDeg: 95, peripheralRange: 3.5, fillRate: 2.3, lightFloor: 0.08, hearing: 1.3, decayPerSec: 0.17, decayDelay: 1.0 },
  // Street sweeper: hat brim and a hose, looks at the ground ahead, hears little over the water.
  sweeper: { eyeHeight: 1.55, visionHalfAngleDeg: 45, visionRange: 6, peripheralHalfAngleDeg: 85, peripheralRange: 2.5, fillRate: 1.3, lightFloor: 0.05, hearing: 0.7, decayPerSec: 0.25, decayDelay: 0.6 },
  // Shopkeeper: knows every corner of the shop, so a rat is noticed quickly at short range, but his attention is on customers.
  shopkeeper: { eyeHeight: 1.6, visionHalfAngleDeg: 60, visionRange: 6, peripheralHalfAngleDeg: 105, peripheralRange: 3, fillRate: 1.8, lightFloor: 0.05, hearing: 1.0, decayPerSec: 0.2, decayDelay: 0.8 },
  // Jogger: looks straight ahead, earbuds in (poor hearing), only sees a rat that is near the path and quickly forgets.
  jogger: { eyeHeight: 1.65, visionHalfAngleDeg: 35, visionRange: 7, peripheralHalfAngleDeg: 70, peripheralRange: 2, fillRate: 1.4, lightFloor: 0.05, hearing: 0.35, decayPerSec: 0.35, decayDelay: 0.3 },
  // Alley cat: 45 cm body so a low eye, fast fill and great hearing, sees in the dark (high light floor), loses interest fast.
  // P2-023: eyes at 0.18 m in the loaf; hearing 1.5 times a pup's (the sleeping cat's wake meter, `actors/cat/catBrain.ts`).
  cat: { eyeHeight: 0.18, visionHalfAngleDeg: 70, visionRange: 7, peripheralHalfAngleDeg: 120, peripheralRange: 3.5, fillRate: 2.4, lightFloor: 0.35, hearing: 1.5, decayPerSec: 0.3, decayDelay: 0.4 },
  // P3-010 CCTV camera (GAME.md "Chapter 2 systems"): a 30 degree cone 4 m long (floor distance from the wall under it), no
  // peripheral vision, deaf, the human light floor (a rat in the dark is a faint shape on the screen). The eye height is the
  // lens over the floor and comes from the spawn. Quick fill (a camera does not blink), a slow decay (the operator keeps
  // looking at the spot): a walking rat in a lamp pool 1.5 m out reads about 1 per second, a dark one about 0.15.
  cctv: { eyeHeight: 2.2, visionHalfAngleDeg: 15, visionRange: 4, peripheralHalfAngleDeg: 16, peripheralRange: 0, fillRate: 3.0, lightFloor: 0.05, hearing: 0, decayPerSec: 0.3, decayDelay: 1.5 },
  // P3-011 pachinko staff: busy on the floor, eyes on the machines and the aisles; the roar dulls everything they hear
  // (the masking zone does that, the ear itself is average). A spill brings them whatever the roar (GuardSystem.spill).
  staff: { eyeHeight: 1.58, visionHalfAngleDeg: 50, visionRange: 7, peripheralHalfAngleDeg: 95, peripheralRange: 3, fillRate: 1.6, lightFloor: 0.06, hearing: 1.0, decayPerSec: 0.2, decayDelay: 0.8 },
  // P3-011 the bagman: sharp and suspicious when he looks up, but seated counting money his eyes are on the cash (the
  // counting senses, `glance.ts` GLANCE.counting, narrow these while he counts).
  bagman: { eyeHeight: 1.55, visionHalfAngleDeg: 55, visionRange: 6, peripheralHalfAngleDeg: 100, peripheralRange: 2.5, fillRate: 1.8, lightFloor: 0.05, hearing: 1.0, decayPerSec: 0.17, decayDelay: 1.0 },
  // P3-011 a pachinko customer: an ambient walker (`HumanVariant.ambient`), who never perceives anything. A sane row only.
  customer: { eyeHeight: 1.55, visionHalfAngleDeg: 40, visionRange: 4, peripheralHalfAngleDeg: 80, peripheralRange: 1.5, fillRate: 0.5, lightFloor: 0.05, hearing: 0.3, decayPerSec: 0.4, decayDelay: 0.3 },
  // P3-012 the Kujo exterminator: a professional rat hunter, but goggles and a respirator narrow his view and muffle his
  // ears; he looks where his chest torch points (the beam does the work) and keeps looking (slow decay).
  exterminator: { eyeHeight: 1.6, visionHalfAngleDeg: 42, visionRange: 7, peripheralHalfAngleDeg: 80, peripheralRange: 2, fillRate: 2.0, lightFloor: 0.06, hearing: 0.8, decayPerSec: 0.15, decayDelay: 1.2 },
  // P3-012 the roof maintenance worker: his mind on the lamps, average eyes, and he forgets fast.
  maintenance_worker: { eyeHeight: 1.58, visionHalfAngleDeg: 50, visionRange: 7, peripheralHalfAngleDeg: 95, peripheralRange: 2.5, fillRate: 1.4, lightFloor: 0.05, hearing: 0.9, decayPerSec: 0.24, decayDelay: 0.6 },
  // P4-014 the shrine priest: eyes on the gravel he sweeps (a calm, average cone), but the quiet shrine makes him the best ear of
  // Chapter 3: a rat walking on gravel (x1.8) is heard about 3 m off, on the stone path (x0.8) not past 1.4 m.
  priest: { eyeHeight: 1.58, visionHalfAngleDeg: 50, visionRange: 7, peripheralHalfAngleDeg: 95, peripheralRange: 3, fillRate: 1.6, lightFloor: 0.05, hearing: 1.25, decayPerSec: 0.18, decayDelay: 0.9 },
  // P4-014 the old cook (M24, by day): he knows his kitchen and every rat in it, quick eyes at short range; the kitchen noise dulls his ears.
  old_cook: { eyeHeight: 1.52, visionHalfAngleDeg: 55, visionRange: 7, peripheralHalfAngleDeg: 100, peripheralRange: 3, fillRate: 1.8, lightFloor: 0.05, hearing: 0.9, decayPerSec: 0.18, decayDelay: 0.8 },
  // P4-014 the dogcatcher: a professional catcher of animals, eyes low and searching, slow to forget.
  dogcatcher: { eyeHeight: 1.62, visionHalfAngleDeg: 48, visionRange: 9, peripheralHalfAngleDeg: 95, peripheralRange: 3, fillRate: 2.0, lightFloor: 0.06, hearing: 1.1, decayPerSec: 0.15, decayDelay: 1.1 },
  // P4-015 the sento attendant: her eyes on the tiles she scrubs (they see down well), the bath's echo dulls her ears.
  attendant: { eyeHeight: 1.48, visionHalfAngleDeg: 52, visionRange: 6, peripheralHalfAngleDeg: 100, peripheralRange: 2.5, fillRate: 1.7, lightFloor: 0.05, hearing: 0.85, decayPerSec: 0.2, decayDelay: 0.8 },
  // P4-015 a bather: relaxed and slow, eyes half shut in the steam. Asleep he hears through the wake meter (`sleeper.ts`); woken he
  // looks round with the seated cone (`SLEEPER.seated`).
  bather: { eyeHeight: 1.5, visionHalfAngleDeg: 50, visionRange: 5, peripheralHalfAngleDeg: 95, peripheralRange: 2, fillRate: 1.4, lightFloor: 0.05, hearing: 1.0, decayPerSec: 0.25, decayDelay: 0.6 },
  // P4-015 Mori at the bath: glasses off, so a short, soft sight (the steam does the rest), but his ears are his own.
  mori_bath: { eyeHeight: 1.66, visionHalfAngleDeg: 45, visionRange: 5, peripheralHalfAngleDeg: 95, peripheralRange: 2.5, fillRate: 1.5, lightFloor: 0.06, hearing: 1.3, decayPerSec: 0.2, decayDelay: 1.0 },
  // P4-013 a pedestrian in a crowd (GAME.md "Chapter 3 systems", Crowds): low attention. Half a patrol officer's fill (x0.5), and
  // nothing past 1.5 m registers (`noticeRange`; the falloff still runs over a normal 8 m sight). Within that 1.5 m a moving rat is
  // not lost in the dark (light floor 0.3: shop glow and streetlights at arm's length), so a rat walking beside a walker for about
  // a second and a half on a dusk street is noticed; sneaking or still it is not. The human gaze band keeps the blind ring round
  // his shoes (he rarely looks down): a rat right at his feet is kicked aside, not seen. Forgets fast. His eyes never make him
  // chase: noticing the rat he shrieks (`actors/crowd`).
  pedestrian: { eyeHeight: 1.58, visionHalfAngleDeg: 50, visionRange: 8, peripheralHalfAngleDeg: 95, peripheralRange: 3, fillRate: 0.95, lightFloor: 0.3, hearing: 0.6, decayPerSec: 0.4, decayDelay: 0.4, noticeRange: 1.5 },
  // P5-006 Dobu-kai camp stealth (GAME.md "Chapter 4 systems"): a patrolling grunt's eyes, a rat's: low (0.09 m over his
  // feet, `CAMP.eye` x scale replaces it), a wide 60 degree cone 6 m out, a short peripheral fan, a little better than a human
  // in the dark (light floor 0.06) but still weak there: a still rat in shade 3 m off is under the notice floor, a walking one
  // in a lit pool is seen in about a second. Rat ears (x1). Forgets in under 4 s (`camp.ts` uses these through `perceive`).
  dobu_grunt: { eyeHeight: 0.09, visionHalfAngleDeg: 60, visionRange: 6, peripheralHalfAngleDeg: 110, peripheralRange: 1.5, fillRate: 2.5, lightFloor: 0.06, hearing: 1.0, decayPerSec: 0.25, decayDelay: 1.0 },
  // P5-006 a sentry on a tower: rat eyes (a little slower to fill, 2.2) in a 45 degree cone 6 m out, its night eyes spoiled by its own flame (light
  // floor 0.04: a rat sneaking in the shade 4 m off is under the notice floor); its lighter lamp's cone sees 12 m (the lamp is a
  // `Beam` with range 12, `CAMP.lamp`), where its own light makes a moving rat stand out.
  dobu_sentry: { eyeHeight: 0.09, visionHalfAngleDeg: 45, visionRange: 6, peripheralHalfAngleDeg: 100, peripheralRange: 1.5, fillRate: 2.2, lightFloor: 0.04, hearing: 1.0, decayPerSec: 0.25, decayDelay: 1.0 },
  // P6-013 Kujo hazmat staff (GAME.md "Chapter 5 systems", Hazmat staff): trained eyes behind a clear visor that see far down the
  // facility's lit aisles (8 m, x1.3 of a 6 m guard) with a normal side view, and the facility's white light makes a rat stand
  // out even in its corners (light floor 0.12). The hood and the mask muffle his ears (x0.4: a sprint heard at about 1.2 m, a
  // sneak never) and keep him looking ahead: only a noise 1.5 m or more above his feet makes him look up. Slow to forget.
  kujo_staff: { eyeHeight: 1.6, visionHalfAngleDeg: 48, visionRange: 8, peripheralHalfAngleDeg: 95, peripheralRange: 3, fillRate: 2.0, lightFloor: 0.12, hearing: 0.4, decayPerSec: 0.15, decayDelay: 1.2, lookUpRise: 1.5 },
  // P6-013 a dock worker on the Kujo boat's pier: normal guard senses (the night cook's reference row).
  dock_worker: { eyeHeight: 1.55, visionHalfAngleDeg: 55, visionRange: 8, peripheralHalfAngleDeg: 100, peripheralRange: 3, fillRate: 1.6, lightFloor: 0.05, hearing: 1, decayPerSec: 0.18, decayDelay: 0.8 },
};

export const ARCHETYPE_IDS = Object.keys(ARCHETYPES) as ArchetypeId[];

/**
 * How an archetype goes about its work when it differs from the default brain (`BRAIN`) and walk (`FOLLOW.walkSpeed`):
 * walking speed (m/s), the look around at the end of an investigation (s), the look at each search spot (s) and the longest
 * search (s). P2-033: Inspector Mori is slow and methodical: he walks at 0.8 m/s, looks round a noise point for 5 s and
 * searches three spots for 3.5 s each (the default brain looks 2 s and gives up after 10 s, two spots at most).
 */
export interface ArchetypePace {
  walkSpeed?: number;
  lookAround?: number;
  searchDwell?: number;
  searchMax?: number;
}
export const ARCHETYPE_PACE: Partial<Record<ArchetypeId, ArchetypePace>> = {
  mori: { walkSpeed: 0.8, lookAround: 5, searchDwell: 3.5, searchMax: 24 },
  // P3-012: the exterminator is heavy under his tank and thorough; the maintenance worker is slow (his mind on the lamps).
  exterminator: { walkSpeed: 0.85, lookAround: 4, searchDwell: 3, searchMax: 16 },
  maintenance_worker: { walkSpeed: 0.7, lookAround: 2.5 },
  // P4-014: the priest walks slowly and looks long; the old cook shuffles; the dogcatcher is thorough. P4-015: bathers amble.
  priest: { walkSpeed: 0.8, lookAround: 3.5 },
  old_cook: { walkSpeed: 0.85 },
  dogcatcher: { walkSpeed: 1.0, lookAround: 3.5, searchDwell: 2.5, searchMax: 14 },
  bather: { walkSpeed: 0.7, lookAround: 2 },
  mori_bath: { walkSpeed: 0.75, lookAround: 4, searchDwell: 3, searchMax: 16 },
  // P6-013: the hazmat staff walk carefully in their suits and search thoroughly.
  kujo_staff: { walkSpeed: 0.9, lookAround: 3.5, searchDwell: 3, searchMax: 16 },
};

/** Vertical gaze band (degrees below and above horizontal at eye height): a rat outside it is not seen by either cone. */
export interface GazeBand {
  down: number;
  up: number;
}

/**
 * Gaze bands (TECH.md "Stealth balance", P2-065). A human sees from 60 degrees below to 20 above horizontal; a cat 60 and
 * 60. A human who hears a noise 1.0 m or more above his feet looks up (`LOOK_UP`): 30 below to 70 above for 4 s.
 */
export const GAZE_BAND: { human: GazeBand; cat: GazeBand; lookUp: GazeBand; cctv: GazeBand } = {
  human: { down: 60, up: 20 },
  cat: { down: 60, up: 60 },
  lookUp: { down: 30, up: 70 },
  // P3-010: a wall camera tilted down: from 65 degrees below level to 5 above. Lens 2.2 m up, it is blind within about 1 m of the wall under it.
  cctv: { down: 65, up: 5 },
};

/** The normal band of an archetype (cats see high and low alike, a CCTV camera looks down). */
export const gazeBandOf = (archetype: ArchetypeId): GazeBand => (archetype === 'cat' ? GAZE_BAND.cat : archetype === 'cctv' ? GAZE_BAND.cctv : GAZE_BAND.human);

/**
 * The look up rule (TECH.md "Guards look up", P2-065): a human who hears a noise whose source is `minRise` m or more above
 * his feet turns toward it and opens his band to `GAZE_BAND.lookUp` for `hold` s (and while he investigates that point,
 * within `samePoint` m of it, horizontally); his head pitches up at least `minPitchDeg` (at most `maxPitchDeg`, toward the
 * noise), easing with `tau` s (up within 0.6 s).
 */
export const LOOK_UP = { minRise: 1.0, hold: 4, samePoint: 0.75, minPitchDeg: 26, maxPitchDeg: 55, tau: 0.1 } as const;

/** Meter thresholds (GAME.md): unaware, then suspicious, investigating, alert. */
export const THRESHOLDS = { suspicious: 0.3, investigating: 0.6, alert: 1.0 } as const;

/**
 * Seeing a rat fills the meter at full speed up to suspicious, then more slowly: investigating (0.3 to 0.6) at 0.7 and the last
 * stretch to alert (0.6 to 1) at 0.6. From the first suspicious to alert takes about 3.7 s in a lamp pool instead of 2.4 s,
 * enough to read the HUD eye fill and still slip away, and the walk from unaware to suspicious is as quick as before (tuned with
 * the HUD eyes, P2-012). Noises and barks add to the meter directly and are not slowed.
 */
export const ESCALATION: ReadonlyArray<{ below: number; speed: number }> = [
  { below: THRESHOLDS.suspicious, speed: 1 },
  { below: THRESHOLDS.investigating, speed: 0.7 },
  { below: Infinity, speed: 0.6 },
];

/** Fraction of the sighting rate that applies at meter `value`. */
export const escalationSpeed = (value: number): number => ESCALATION.find((e) => value < e.below)?.speed ?? 1;

/** Visibility multiplier per way of moving: still < sneak < walk < sprint. */
export const MOVE_MULT = { still: 0.12, sneak: 0.3, walk: 1, sprint: 1.8 } as const;
export type Movement = keyof typeof MOVE_MULT;
/** A rat reared up on its hind legs (P2-056, GAME.md "Rat anatomy") is a taller shape: seen this much more easily, on top of its movement. */
export const REARED_MULT = 1.3;

/** In central vision the rate is full inside this fraction of the cone and eases to `CONE_EDGE_MULT` at the edge. */
export const CONE_CORE_FRACTION = 0.7;
export const CONE_EDGE_MULT = 0.6;
/** Peripheral vision registers movement only: a fraction of the central rate (before its own distance falloff). */
export const PERIPHERAL_GAIN = 0.3;

/** A rat registers below this central rate (per second) not at all: too faint to notice, so it does not hold the meter up. */
export const NOTICE_FLOOR = 0.03;

/** A hidden rat is only found by an observer that is searching its spot and stands this close to the rat (m). */
export const SEARCH_REVEAL_RADIUS = 0.5;

/** ... and faces it: the angle between his body heading and the rat may not exceed this (degrees). A guard that walked up to the spot faces it; one with his back turned walks past a rat under a cloth. */
export const SEARCH_FACING_DEG = 80;

/** The searched spot counts as this rat's hiding place when its centre is within this distance (m). */
export const SEARCH_SPOT_RADIUS = 0.6;
