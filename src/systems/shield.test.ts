import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { defaultSave } from '../meta/save';
import { BASE_PARRY_WINDOW, buildUpgrade, equipGadget, parryWindow, workshopGadgets } from '../meta/workshop';
import { bearing, bookBlock, guardLimits, judgeBlock, lowerShield, newShield, perfectWindow, SHIELD, stepShield, type ShieldState } from './shield';

const DT = 1 / 60;
const FEET: Vec3Tuple = [0, 0, 0];
/** A rat 0.4 m from Haru (facing +z) at `deg` degrees off his facing (+ to his left, the +x side). */
const at = (deg: number): Vec3Tuple => {
  const a = (deg * Math.PI) / 180;
  return [Math.sin(a) * 0.4, 0, Math.cos(a) * 0.4];
};
/** A guard held up for `sec` s (after a long time down, so the raise is fresh). */
const raisedFor = (sec: number): ShieldState => {
  const s = newShield();
  stepShield(s, { want: true, can: true, exhausted: false }, DT);
  for (let t = DT; t < sec - 1e-9; t += DT) stepShield(s, { want: true, can: true, exhausted: false }, DT);
  return s;
};
const judge = (s: ShieldState, deg: number, kind: 'bite' | 'lunge' = 'bite', window: number = SHIELD.perfect) => judgeBlock(s, { feet: FEET, facing: 0, from: at(deg), kind, window });

describe('bottle-cap shield (P5-012)', () => {
  it('blocks inside the 120 degree arc in front, and hits from the side or behind ignore it', () => {
    const s = raisedFor(1);
    expect(SHIELD.arc).toBeCloseTo((120 * Math.PI) / 180, 9);
    for (const deg of [0, 30, -30, 59, -59]) expect(judge(s, deg).result, `${deg} deg`).toBe('block');
    for (const deg of [61, -61, 90, -90]) {
      const j = judge(s, deg);
      expect(j.result, `${deg} deg`).toBe('none');
      expect(j.miss).toBe('side');
    }
    for (const deg of [150, -150, 180]) {
      const j = judge(s, deg);
      expect(j.result, `${deg} deg`).toBe('none');
      expect(j.miss).toBe('behind');
    }
    expect(bearing(FEET, 0, at(45))).toBeCloseTo(Math.PI / 4, 9);
    expect(judge(newShield(), 0).miss).toBe('down');
  });

  it('a blocked bite costs 5 of 100 stamina, a blocked lunge 15', () => {
    const s = raisedFor(1);
    expect(judge(s, 0, 'bite')).toMatchObject({ result: 'block', cost: 0.05 });
    expect(judge(s, 10, 'lunge')).toMatchObject({ result: 'block', cost: 0.15 });
    expect(SHIELD.shove).toBe(0.4);
  });

  it('the guard drops at 0 stamina and stays down while winded', () => {
    const s = raisedFor(0.5);
    expect(s.up).toBe(true);
    const r = stepShield(s, { want: true, can: true, exhausted: true }, DT);
    expect(r).toMatchObject({ lowered: true, dropped: true });
    expect(s.up).toBe(false);
    for (let i = 0; i < 30; i++) stepShield(s, { want: true, can: true, exhausted: true }, DT);
    expect(s.up).toBe(false);
    // Back over the resume share (not winded): held, it comes back up.
    expect(stepShield(s, { want: true, can: true, exhausted: false }, DT).raised).toBe(true);
  });

  it('a perfect block is a raise within 0.2 s before the hit (0.3 s with the Wider parry window)', () => {
    expect(perfectWindow(false)).toBe(0.2);
    expect(perfectWindow(true)).toBe(0.3);
    expect(judge(raisedFor(0.15), 0).result).toBe('perfect');
    expect(judge(raisedFor(0.19), 0).result).toBe('perfect');
    expect(judge(raisedFor(0.25), 0).result).toBe('block');
    expect(judge(raisedFor(0.25), 0, 'bite', perfectWindow(true)).result).toBe('perfect');
    expect(judge(raisedFor(0.35), 0, 'bite', perfectWindow(true)).result).toBe('block');
    // A perfect block costs nothing, and the next strike on the same raise is a plain block.
    const s = raisedFor(0.1);
    const j = judge(s, 0, 'lunge');
    expect(j).toMatchObject({ result: 'perfect', cost: 0 });
    bookBlock(s, j.result);
    expect(judge(s, 0, 'lunge').result).toBe('block');
    // From the side even a fresh raise does nothing.
    expect(judge(raisedFor(0.1), 90).result).toBe('none');
  });

  it('a raise right after the guard came down is not perfect (no tap spam)', () => {
    const s = raisedFor(1);
    stepShield(s, { want: false, can: true, exhausted: false }, DT);
    stepShield(s, { want: true, can: true, exhausted: false }, DT);
    expect(s.up).toBe(true);
    expect(s.fresh).toBe(false);
    expect(judge(s, 0).result).toBe('block');
    lowerShield(s);
    for (let t = 0; t < SHIELD.relock + 0.02; t += DT) stepShield(s, { want: false, can: true, exhausted: false }, DT);
    stepShield(s, { want: true, can: true, exhausted: false }, DT);
    expect(judge(s, 0).result).toBe('perfect');
  });

  it('the perfect block staggers the attacker 0.8 s and slows the world to 0.3 for 0.15 s', () => {
    expect(SHIELD.stagger).toBe(0.8);
    expect(SHIELD.slow).toEqual({ k: 0.3, sec: 0.15 });
  });

  it('no sprint or dodge while up, walk at 0.6 of the speed; all of it back when down', () => {
    expect(guardLimits(true)).toEqual({ sprint: false, dodge: false, speedMul: 0.6 });
    expect(guardLimits(false)).toEqual({ sprint: true, dodge: true, speedMul: 1 });
    // The guard cannot be up where it may not be (off the floor, a combat act, stunned).
    const s = newShield();
    expect(stepShield(s, { want: true, can: false, exhausted: false }, DT).raised).toBe(false);
    expect(s.up).toBe(false);
  });

  it('the gadget slot holds one gadget: the shield takes the Thread-Line out, and back', () => {
    const g = { owned: ['thread_line', 'bottlecap_shield'], equipped: 'thread_line' as string | null, pouch: null, upgrades: {} };
    const a = equipGadget(g, 'bottlecap_shield');
    expect(a?.equipped).toBe('bottlecap_shield');
    const b = equipGadget(a ?? g, 'thread_line');
    expect(b?.equipped).toBe('thread_line');
    // Not owned: refused.
    expect(equipGadget({ ...g, owned: ['thread_line'] }, 'bottlecap_shield')).toBeNull();
    // The workshop lists both in the gadget slot with only one equipped.
    const save = defaultSave();
    save.gadgets = { ...(a ?? g) };
    const rows = workshopGadgets(save).filter((r) => r.slot === 'gadget');
    expect(rows.map((r) => [r.id, r.equipped])).toEqual([
      ['thread_line', false],
      ['bottlecap_shield', true],
    ]);
    expect(rows.find((r) => r.id === 'bottlecap_shield')?.stats).toEqual(['Perfect block window: 0.2 s']);
  });

  it("Denki's Wider parry window widens the save's perfect window from 0.2 s to 0.3 s", () => {
    const save = defaultSave();
    save.cheese = 100;
    save.parts = { spring: 1, magnet: 1 };
    save.gadgets = { owned: ['bottlecap_shield'], equipped: 'bottlecap_shield', pouch: null, upgrades: {} };
    expect(BASE_PARRY_WINDOW).toBe(SHIELD.perfect);
    expect(parryWindow(save)).toBe(0.2);
    const built = buildUpgrade(save, 'shield_parry');
    expect(built?.spent).toBe(80);
    expect(parryWindow(built?.save ?? save)).toBe(SHIELD.perfectUpgraded);
  });
});
