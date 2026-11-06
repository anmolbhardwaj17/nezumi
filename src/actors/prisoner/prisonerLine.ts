import type { TrailRules } from '../ai/follower';
import type { RatParams } from '../rat';
import type { LineConfig } from '../pup/pupLine';

/**
 * Mass escort (P6-019, pure data; GAME.md "Chapter 5 systems"): up to eight prisoners follow Haru's squeak in a line, on the group
 * escort rules of `pupLine.ts` (each on the trail of the one ahead, a squeak calls those within 6 m, 1.5 s of sneaking sits them
 * all). What is theirs: they hop 0.25 m, they ride a belt, and they are grown rats (four clan, four Dobu-kai) on a low detail body.
 *
 * Like the pups they never climb, hang, balance, swing or slide: a pole, a line or a cord stops a prisoner at its foot (state
 * `blocked` in the follower) until Haru comes back on the ground. A mission must never need one of those moves of them.
 */

export const PRISONERS = {
  /** The most rats in one line. */
  max: 8,
  /** Budget of one rat (GAME.md): triangles and draw calls. */
  trianglesEach: 15000,
  drawCallsEach: 2,
} as const;

export const PRISONER_RULES: TrailRules = { climb: false, balance: false, minLineRadius: Infinity, hopUp: 0.25, hopDown: 0.35, hopFar: 0.8 };

export const PRISONER_LINE: LineConfig = { rules: PRISONER_RULES };

const CLAN = { detail: 'low', skin: 0xc98f8f, tail: 0xb8938c } as const;
/** The Dobu-kai olive (decisions 2026-11-04 art call 5, the caged prisoners of `kujo_facility/layout.ts`). */
const DOBU = { detail: 'low', skin: 0xa9786f, tail: 0x93706a } as const;

/**
 * The eight looks: four clan rats (grey browns, small to middling, round faces) and four Dobu-kai (olive, bigger, rangy, long mean
 * snouts, torn ears). Every one has its own proportions; all have the 9 cm squeeze (a scale of at most 1.14).
 */
export const PRISONER_LOOKS: ReadonlyArray<Partial<RatParams>> = [
  { ...CLAN, id: 'prisoner_clan_a', fur: 0x6a5e56, belly: 0x8a7e72, scale: 0.98, build: 1, seed: 101 },
  { ...CLAN, id: 'prisoner_clan_b', fur: 0x7c6a58, belly: 0x9a8a78, scale: 0.94, build: 0.96, earDamage: 0.3, snout: 0.96, seed: 103 },
  { ...CLAN, id: 'prisoner_clan_c', fur: 0x8a8079, belly: 0xb3a99e, scale: 0.9, build: 0.92, earSize: 1.12, snout: 0.92, tailLength: 0.94, seed: 131 },
  { ...CLAN, id: 'prisoner_clan_d', fur: 0x4f4641, belly: 0x7d7268, scale: 1.0, build: 1.05, haunch: 1.08, neck: 1.06, seed: 137 },
  { ...DOBU, id: 'prisoner_dobu_a', fur: 0x5a5840, belly: 0x78745a, scale: 1.12, build: 0.92, snout: 1.1, scar: true, earSize: 0.9, earDamage: 0.4, seed: 107 },
  { ...DOBU, id: 'prisoner_dobu_b', fur: 0x56573c, belly: 0x747254, scale: 1.1, build: 0.95, snout: 1.08, earSize: 0.92, seed: 109 },
  { ...DOBU, id: 'prisoner_dobu_c', fur: 0x636346, belly: 0x82805e, scale: 1.14, build: 0.9, snout: 1.14, earSize: 0.88, earDamage: 0.6, earDamageSide: 'right', haunch: 0.9, seed: 149 },
  { ...DOBU, id: 'prisoner_dobu_d', fur: 0x4c4d36, belly: 0x6b694e, scale: 1.06, build: 0.98, snout: 1.04, neck: 1.1, scar: true, seed: 151 },
];
