import { describe, expect, it } from 'vitest';
import { HumanModel } from './humanModel';
import { HumanAnimator, type HumanMotion } from './animator';
import { DEFAULT_STYLE, DOZE, SEATED_COAT, neutralPose, solveDoze, solveSit, type HumanPose } from './gait';
import { seatedProblems, seatedProfile } from './seatedCheck';
import { torsoChain, neckChain, weightsAt, BONE_NAMES } from './skeleton';
import type { HumanVariantId } from './params';
import { BENCH as SENTO_BENCH, BATH, WALL_STATIONS } from '../../world/regions/sento/layout';
import { BENCH as GADO_BENCH } from '../../world/regions/gadoshita/layout';
import { COOK_SEAT } from '../../missions/m10/data';
import { DESK, M11_CHAIR } from '../../world/regions/pachinko/layout';
import { DESK as KOBAN_DESK, STAFF_SEAT as KOBAN_SEAT } from '../../world/regions/koban/layout';

// P4-044 (Anmol 2026-10-23, sento_view_changing_room.png): the bather dozing on the changing room bench showed a big hump on his
// upper back with white slivers on it. The torso and neck skin chains were listed bottom up, so the chest skin followed the pelvis
// while the arms and head went forward with the chest. These tests pin the skin chains, bound the slumped pose, and measure the
// skinned body of every human that sits or dozes on his real seat.

/** Every human that sits or dozes in the game, on the seat he uses (world meters). */
const SITTERS: Array<{ name: string; id: HumanVariantId; seat: number; motion: HumanMotion }> = [
  { name: 'bather asleep on the sento bench', id: 'bather', seat: SENTO_BENCH.seat, motion: { state: 'doze', speed: 0, seat: SENTO_BENCH.seat, footZ: 0.4, amount: 1 } },
  { name: 'bather stirring on the bench', id: 'bather', seat: SENTO_BENCH.seat, motion: { state: 'doze', speed: 0, seat: SENTO_BENCH.seat, footZ: 0.4, amount: 0.72 } },
  { name: 'bather woken, looking round', id: 'bather', seat: SENTO_BENCH.seat, motion: { state: 'doze', speed: 0, seat: SENTO_BENCH.seat, footZ: 0.4, amount: 0, look: 1 } },
  { name: 'bather asleep on the bath step', id: 'bather', seat: BATH.step.top - BATH.floor, motion: { state: 'doze', speed: 0, seat: BATH.step.top - BATH.floor, footZ: 0.45, amount: 1 } },
  { name: 'Mori on his bath stool', id: 'mori_bath', seat: 0.2, motion: { state: 'sit', speed: 0, seat: 0.2, counter: WALL_STATIONS.shelf, footZ: 0.25 } },
  { name: 'M10 night cook at the counter', id: 'night_cook', seat: COOK_SEAT.seat, motion: { state: 'sit', speed: 0, seat: COOK_SEAT.seat, counter: COOK_SEAT.counter, footZ: COOK_SEAT.footZ, handZ: COOK_SEAT.handZ } },
  { name: 'M11 bagman counting', id: 'bagman', seat: M11_CHAIR.seat, motion: { state: 'sit', speed: 0, seat: M11_CHAIR.seat, counter: DESK.top, footZ: 0.36, handZ: 0.42, count: 0 } },
  { name: 'salaryman on the gadoshita bench', id: 'customer', seat: GADO_BENCH.seat, motion: { state: 'sit', speed: 0, seat: GADO_BENCH.seat, counter: 0.62, footZ: 0.34, handZ: 0.2 } },
];

const posed = (id: HumanVariantId, motion: HumanMotion): HumanModel => {
  const model = new HumanModel(id, id === 'night_cook' || id === 'bather' ? { bareHands: true } : {});
  const anim = new HumanAnimator(model);
  for (let i = 0; i < 180; i++) anim.update(1 / 60, motion);
  return model;
};

describe('seated and dozing humans (P4-044)', () => {
  it('the torso and neck skin chains run top down: the chest skin follows the chest, the neck top the head', () => {
    const top = (chain: typeof torsoChain, y: number): string => {
      const i: number[] = [];
      const w: number[] = [];
      weightsAt(y, chain, i, w);
      let best = 0;
      for (let k = 1; k < w.length; k++) if ((w[k] as number) > (w[best] as number)) best = k;
      return BONE_NAMES[i[best] as number] as string;
    };
    expect(top(torsoChain, 1.38)).toBe('chest');
    expect(top(torsoChain, 1.1)).toBe('spine');
    expect(top(torsoChain, 0.92)).toBe('pelvis');
    expect(top(neckChain, 1.53)).toBe('head');
    expect(top(neckChain, 1.4)).toBe('chest');
  });

  it('the dozing pose bends the spine and the shoulders within natural limits', () => {
    const lean = (p: HumanPose): number => p.pelvisPitch + p.spinePitch + p.chestPitch;
    for (const amount of [1, 0.72, 0]) {
      for (const t of [0, 1, 2, 3]) {
        const p = solveDoze(neutralPose(), amount, t, DEFAULT_STYLE, 0.43, 0.41, amount === 0 ? 1 : 0);
        // The upper body leans forward at most 0.4 rad (23 degrees) over the hips; no single joint folds more than 0.3 rad.
        expect(lean(p), `lean at ${amount}`).toBeGreaterThanOrEqual(0);
        expect(lean(p), `lean at ${amount}`).toBeLessThanOrEqual(0.4);
        expect(Math.abs(p.spinePitch)).toBeLessThanOrEqual(0.3);
        expect(Math.abs(p.chestPitch)).toBeLessThanOrEqual(0.3);
        // Chin toward the chest, not folded under it: the head's world pitch stays under 0.8 rad (it was 0.98).
        expect(lean(p) + p.headPitch).toBeLessThanOrEqual(0.8);
        // The arms hang from the shoulders: the swing against the chest at most 0.65 rad (hands on the knees sitting up), abduction small, elbows soft.
        for (const [arm, ab, elbow] of [[p.armL, p.abL, p.elbowL], [p.armR, p.abR, p.elbowR]] as const) {
          expect(arm).toBeGreaterThanOrEqual(0);
          expect(arm).toBeLessThanOrEqual(0.65);
          expect(Math.abs(ab)).toBeLessThanOrEqual(0.2);
          expect(elbow).toBeLessThanOrEqual(1.0);
        }
      }
    }
    expect(DOZE.head).toBeLessThanOrEqual(0.45);
  });

  it('sitting keeps the hips over the seat (the same pose for any seat height)', () => {
    const a = solveSit(neutralPose(), 0, DEFAULT_STYLE, 0.47, 0.92);
    const b = solveSit(neutralPose(), 0, DEFAULT_STYLE, 0.42, 0.92);
    expect(a.hipsY - b.hipsY).toBeCloseTo(0.05, 6);
  });

  for (const s of SITTERS) {
    it(`${s.name}: a smooth back with no hump, hips on the seat, feet on the floor`, () => {
      const p = seatedProfile(posed(s.id, s.motion));
      const problems = seatedProblems(p, s.seat);
      expect(problems, JSON.stringify(p)).toEqual([]);
    });
  }

  // P5-019: the koban's desk officer and Mori at his desk sit on office chairs whose cushion is 0.41 to 0.49 m up. Their jacket
  // skirt and coat tails go down past the hips' seat line (the P4-044 check above measures the hips with them), so the check here
  // is the one a viewer sees: nothing of the hips, the skirt or the coat shows under the cushion, and the feet are on the floor.
  for (const [name, id, seat, footZ, handZ] of [['the desk officer', 'officer', KOBAN_SEAT.officer, 0.36, 0.4], ['Mori in his coat', 'mori', KOBAN_SEAT.mori, 0.34, 0.36]] as const) {
    it(`P5-019 koban: ${name} on his chair: nothing under the cushion (0.41 m), feet on the floor, a smooth back`, () => {
      const p = seatedProfile(posed(id, { state: 'sit', speed: 0, seat, counter: KOBAN_DESK.top, footZ, handZ }));
      expect(p.seatY, JSON.stringify(p)).toBeGreaterThan(0.41);
      expect(Math.abs(p.footY)).toBeLessThan(0.02);
      expect(p.napeDrop).toBeLessThan(0.045);
      expect(p.headClear).toBeGreaterThan(0.12);
    });
  }

  it("P5-019: seated, a long coat's back panels follow the thighs (Mori sits on his coat tails, none hang through the seat)", () => {
    const p = solveSit(neutralPose(), 0.7, DEFAULT_STYLE, KOBAN_SEAT.mori, KOBAN_DESK.top, 0.34, 0.36);
    expect(p.coatBL).toBeCloseTo(p.coatFL + SEATED_COAT.tuck, 9);
    expect(p.coatBR).toBeCloseTo(p.coatFR + SEATED_COAT.tuck, 9);
    expect(p.coatBL2).toBe(p.coatFL2);
    expect(p.coatBR2).toBe(p.coatFR2);
    // Forward along the thighs (a rotation about x is negative toward the front).
    expect(p.coatBL).toBeLessThan(-0.8);
  });

  it('the dozing bather no longer has a hump (the upper back rose 9 cm over his nape)', () => {
    const p = seatedProfile(posed('bather', SITTERS[0]!.motion));
    expect(p.napeDrop).toBeLessThan(0.03);
    expect(p.headClear).toBeGreaterThan(0.14);
  });
});
