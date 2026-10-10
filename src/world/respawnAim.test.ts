import { describe, expect, it } from 'vitest';
import { M01_MISSION } from '../missions/defs/M01';
import { M02_MISSION } from '../missions/defs/M02';
import { DEN_ANCHORS } from './regions/den/layout';
import { KITCHEN_ANCHORS } from './regions/ramen_kitchen/layout';
import { aimCandidates, LEVEL_LIFT, pickRespawnAim, yawToward } from './respawnAim';

describe('respawn aim (P2-133)', () => {
  it('yaw 0 faces +z and pi/2 faces +x', () => {
    expect(yawToward([0, 0], [0, 1])).toBeCloseTo(0);
    expect(yawToward([0, 0], [1, 0])).toBeCloseTo(Math.PI / 2);
    expect(yawToward([1, 1], [1, 1.01])).toBeNull();
  });

  it('tries straight behind at the walk arm first and never an arm under minArm', () => {
    const c = aimCandidates(0.7, 0.3);
    expect(c[0]).toEqual({ off: 0, arm: 0.7 });
    expect(c.findIndex((x) => x.arm === 0.4)).toBeGreaterThan(c.findIndex((x) => x.arm === 0.5 && Math.abs(x.off) === 0.6));
    expect(c.every((x) => x.arm >= 0.3)).toBe(true);
    expect(aimCandidates(0.7, 0.45).some((x) => x.arm === 0.4)).toBe(false);
    expect(new Set(c.map((x) => `${x.off}/${x.arm}`)).size).toBe(c.length);
  });

  it('keeps straight behind when the rig stays level there', () => {
    const tried: string[] = [];
    const r = pickRespawnAim(1, (y, arm) => (tried.push(`${y}/${arm}`), { lift: 0, length: arm }), { walk: 0.7, minArm: 0.3 });
    expect(r).toEqual({ camYaw: 1, arm: 0.7, lift: 0, length: 0.7 });
    expect(tried).toEqual(['1/0.7']);
  });

  it('a wall right behind: the first level candidate (side offset, shorter arm) wins', () => {
    // Level only 0.6 rad to the left with a 0.5 m arm (the M01 shrine case).
    const settle = (camYaw: number, arm: number) => (Math.abs(camYaw - 1.6) < 1e-9 && arm === 0.5 ? { lift: 0, length: 0.5 } : { lift: 0.9, length: arm });
    const r = pickRespawnAim(1, settle, { walk: 0.7, minArm: 0.3 });
    expect(r.camYaw).toBeCloseTo(1.6);
    expect(r.arm).toBe(0.5);
    expect(r.lift).toBeLessThanOrEqual(LEVEL_LIFT);
  });

  it('no level candidate: the least lift', () => {
    const settle = (camYaw: number, arm: number) => ({ lift: camYaw > 1.5 ? 0.3 : 1.3, length: arm });
    const r = pickRespawnAim(1, settle, { walk: 0.7, minArm: 0.3 });
    expect(r.lift).toBe(0.3);
    expect(r.camYaw).toBeGreaterThan(1.5);
  });

  it('a level candidate whose arm the rig cut under minArm does not count', () => {
    const settle = (camYaw: number, arm: number) => (arm === 0.7 && camYaw === 1 ? { lift: 0, length: 0.2 } : arm === 0.5 && camYaw === 1 ? { lift: 0, length: 0.5 } : { lift: 1, length: arm });
    expect(pickRespawnAim(1, settle, { walk: 0.7, minArm: 0.3 })).toMatchObject({ camYaw: 1, arm: 0.5 });
  });

  it('every M01 and M02 checkpoint faces an anchor of its region other than its own spot', () => {
    const anchors: Record<string, Record<string, { pos: readonly number[] }>> = { den: DEN_ANCHORS, ramen_kitchen: KITCHEN_ANCHORS };
    for (const def of [M01_MISSION, M02_MISSION]) {
      for (const cp of def.checkpoints) {
        const a = anchors[cp.region];
        expect(a, `${def.id} ${cp.id} region`).toBeDefined();
        expect(cp.face, `${def.id} ${cp.id} face`).toBeDefined();
        const at = a?.[cp.anchor]?.pos;
        const face = a?.[cp.face ?? '']?.pos;
        expect(at, `${def.id} ${cp.id} anchor ${cp.anchor}`).toBeDefined();
        expect(face, `${def.id} ${cp.id} face ${cp.face}`).toBeDefined();
        expect(yawToward([at?.[0] ?? 0, at?.[2] ?? 0], [face?.[0] ?? 0, face?.[2] ?? 0]), `${def.id} ${cp.id} faces its own spot`).not.toBeNull();
      }
    }
  });
});
