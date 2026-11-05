import type { GnawKind, Gnawable } from './gnaw';

/**
 * P6-051 the chew sets (Anmol 2026-11-05, "i dont even know what gnaw even means"). One table says what the teeth do to each
 * material, so the rope in M07, the wire in M11 and a Chapter 5 cage's string all run the same code:
 *   fibre  rope, string: tugging bites, the head pulling back and shaking, fibres flying
 *   hard   wire, plastic: side on molar grinding, short quick bites, sparks and chips
 *   chip   wood, cardboard, paper, bags: head down bites ripped upward, chips and splinters
 * Every set has its clip at two heights, its bite rhythm and sound, its particles and the words for the binding's state. The
 * gnaw's time, reach and noise (`gnaw.ts`) do not depend on the set: AI and missions read those. Pure (no three.js).
 */
export type GnawSetId = 'fibre' | 'hard' | 'chip';
export type GnawHeight = 'low' | 'mid';

export interface GnawSet {
  id: GnawSetId;
  kinds: readonly GnawKind[];
  /** The clip's rhythm: seconds between two bites (one bite sound, `sfx`). The clip's loop is a whole number of bites. */
  biteEvery: number;
  /** One bite (a foley base with `_a`, `_b`, `_c` takes). */
  sfx: string;
  /** Particles on a noise pulse (`fxKit`). */
  fx: 'fibres' | 'sparks' | 'splinters';
  /** Words for the binding's state on the ring, by stage 0 to 2. */
  words: readonly [string, string, string];
  /** The body's angle off the line to the bite (rad): the wire is taken side on, the head turned back onto it. */
  bodyTurn: number;
}

export const GNAW_SETS: Readonly<Record<GnawSetId, GnawSet>> = {
  fibre: { id: 'fibre', kinds: ['rope', 'string'], biteEvery: 0.3, sfx: 'sfx_rat_gnaw_tug', fx: 'fibres', words: ['Holding', 'Fraying', 'Nearly through'], bodyTurn: 0 },
  hard: { id: 'hard', kinds: ['wire', 'plastic'], biteEvery: 0.14, sfx: 'sfx_rat_gnaw_grind', fx: 'sparks', words: ['Holding', 'Nicked', 'Nearly through'], bodyTurn: -0.42 },
  chip: { id: 'chip', kinds: ['wood', 'cardboard', 'paper', 'bag'], biteEvery: 0.24, sfx: 'sfx_rat_gnaw_rip', fx: 'splinters', words: ['Holding', 'Splitting', 'Nearly through'], bodyTurn: 0 },
};

export const GNAW_SET_IDS = Object.keys(GNAW_SETS) as GnawSetId[];

/** The set of a material. */
export function gnawSetOf(kind: GnawKind): GnawSet {
  for (const id of GNAW_SET_IDS) if (GNAW_SETS[id].kinds.includes(kind)) return GNAW_SETS[id];
  return GNAW_SETS.chip;
}

/** The chew clip of a set at a height, the name `clips/library.ts` registers. */
export const gnawClipName = (set: GnawSetId, h: GnawHeight): `gnaw_${GnawSetId}_${GnawHeight}` => `gnaw_${set}_${h}`;

/**
 * Where the mouth is at the bite in each chew clip, in the feet frame at scale 1 (m): `x` to the rat's left, `y` over the feet,
 * `z` ahead of them. `mid` is a half rear with the paws up on a line about 4.5 cm off the floor (a string on a peg, a rope at a
 * gate), `low` head down over something on the floor. The player draws the body so the mouth meets the bite. Measured on Haru
 * in `gnawSets.test.ts`, which fails when a clip moves away from these.
 */
export const GNAW_MOUTH: Readonly<Record<GnawSetId, Readonly<Record<GnawHeight, { x: number; y: number; z: number }>>>> = {
  fibre: { low: { x: 0, y: 0.013, z: 0.142 }, mid: { x: 0, y: 0.052, z: 0.095 } },
  hard: { low: { x: 0.034, y: 0.021, z: 0.137 }, mid: { x: 0.037, y: 0.056, z: 0.088 } },
  chip: { low: { x: 0, y: 0.006, z: 0.139 }, mid: { x: 0, y: 0.046, z: 0.09 } },
};

/** The thing bitten sits this far inside the lip (m), in the teeth and not on the nose. */
export const GNAW_BITE_IN = 0.008;

/** A bite this far (m) over the feet or more takes the `mid` clip. */
export const GNAW_MID_FROM = 0.03;
export const gnawHeight = (rise: number): GnawHeight => (rise >= GNAW_MID_FROM ? 'mid' : 'low');

/**
 * Where the drawn body stands and faces for a bite: turned `bodyTurn` off the line from the feet to the bite, the mouth (scaled
 * by the rat's `scale`) on the bite. The physics capsule stays on the feet; only the drawn body moves.
 */
export function gnawStand(feet: readonly [number, number, number], bite: readonly [number, number, number], set: GnawSet, scale: number): { x: number; z: number; yaw: number; height: GnawHeight } {
  const height = gnawHeight(bite[1] - feet[1]);
  const m = GNAW_MOUTH[set.id][height];
  const dx = bite[0] - feet[0];
  const dz = bite[2] - feet[2];
  const yaw = (Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : 0) + set.bodyTurn;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // The body frame: +z forward along (sin, cos), +x to the left along (cos, -sin). The bite sits `GNAW_BITE_IN` inside the lip.
  const mz = m.z - GNAW_BITE_IN;
  return { x: bite[0] - (sin * mz + cos * m.x) * scale, z: bite[2] - (cos * mz - sin * m.x) * scale, yaw, height };
}

/** Binding states between whole (0) and through (3): the steps it weakens by. */
export const GNAW_STAGE_AT = [1 / 3, 2 / 3] as const;
/** 0 whole, 1 weakened, 2 nearly through, 3 through. */
export function gnawStage(amount: number): 0 | 1 | 2 | 3 {
  if (amount >= 1) return 3;
  if (amount >= GNAW_STAGE_AT[1]) return 2;
  if (amount >= GNAW_STAGE_AT[0]) return 1;
  return 0;
}

/** The words of a stage for a set ("Fraying"); through has none. */
export const gnawWord = (set: GnawSet, stage: number): string => set.words[Math.min(2, Math.max(0, stage))] as string;

/** Plain words by material: what the bite does. */
export const GNAW_PROMPTS: Readonly<Record<GnawKind, string>> = {
  rope: 'Chew through the rope',
  string: 'Chew through the string',
  wire: 'Bite the wire',
  plastic: 'Bite through the plastic',
  wood: 'Chew through the wood',
  cardboard: 'Chew through the cardboard',
  paper: 'Tear the paper',
  bag: 'Tear the bag open',
};

/** The prompt of a gnawable: its own words, or the material's. Never the word "Gnaw". */
export const gnawPrompt = (g: Pick<Gnawable, 'kind' | 'prompt'>): string => g.prompt ?? GNAW_PROMPTS[g.kind];

/**
 * The release beat of a rescue (seconds of sim time): Haru stays in the verb, sat back, looking at the rat she freed, while
 * it pulls free (`slip`), comes to her side (`come`) and nuzzles her. Her input comes back at the end.
 */
export const RELEASE_BEAT = { seconds: 2.6, slip: 0.5, come: 0.5 } as const;
