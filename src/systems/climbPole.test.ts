import { describe, expect, it } from 'vitest';
import { CLIMB, climbRate, clampArc, findPole, POLE, poleAtTop, poleAxis, poleFace, poleFeet, poleLocal, poleRadial, stepPole, type ClimbPole } from './climb';
import { POLE_WRAP, wrapAngle } from '../actors/rat/poleWrap';

/** P2-062: free standing poles (TECH.md "Traversal", Pole climb). */
const pole: ClimbPole = { id: 'p', kind: 'pipe', foot: [0, 0, 1], top: [0, 1.2, 1], radius: 0.012 };
/** A broom handle leaning back (toward +z) on a cabinet, climbed only from its front (-z) side. */
const broom: ClimbPole = { id: 'b', kind: 'wood', foot: [0, 0.085, 2], top: [0, 1.35, 2.31], radius: 0.012, arc: { mid: Math.PI, half: 1.3 }, exit: [0, 1.4, 2.4] };

describe('pole climbing (P2-062)', () => {
  it('climb speeds: up 0.55, down 0.7, sneak slide 1.5, sprint 0.85 (TECH.md "Traversal")', () => {
    expect(climbRate(1)).toBeCloseTo(0.55);
    expect(climbRate(-1)).toBeCloseTo(-0.7);
    expect(climbRate(1, { slide: true })).toBeCloseTo(-1.5);
    expect(climbRate(0, { slide: true })).toBeCloseTo(-1.5);
    expect(climbRate(1, { sprint: true })).toBeCloseTo(0.85);
    expect(climbRate(0.5)).toBeCloseTo(0.275);
    expect(CLIMB.speedSide).toBeCloseTo(0.3);
  });

  it('feet sit CLIMB.offset off the surface, on the side theta points to', () => {
    const f = poleFeet(pole, { theta: Math.PI, h: 0.5 });
    expect(f[1]).toBeCloseTo(0.5);
    expect(f[2]).toBeCloseTo(1 - pole.radius - CLIMB.offset);
    const l = poleLocal(pole, f);
    expect(l.d).toBeCloseTo(CLIMB.offset);
    expect(Math.abs(l.theta)).toBeCloseTo(Math.PI);
    expect(l.h).toBeCloseTo(0.5);
  });

  it('a leaning pole: the radial is square to the axis, h runs along it', () => {
    const { dir, len } = poleAxis(broom);
    const r = poleRadial(broom, Math.PI);
    expect(r[0] * dir[0] + r[1] * dir[1] + r[2] * dir[2]).toBeCloseTo(0, 9);
    expect(r[1]).toBeGreaterThan(0.2); // the handle's front faces a little up
    const f = poleFeet(broom, { theta: Math.PI, h: len / 2 });
    expect(poleLocal(broom, f).h).toBeCloseTo(len / 2, 2);
  });

  it('is taken pushing toward the axis within reach, from the floor under a raised foot, not from beside or behind it', () => {
    expect(findPole([pole], [0, 0, 1 - 0.012 - 0.04], [0, 1])?.pole).toBe(pole);
    expect(findPole([pole], [0, 0, 1 - 0.012 - 0.04], [0, -1])).toBeNull();
    expect(findPole([pole], [0, 0, 1 - 0.012 - 0.09], [0, 1])).toBeNull(); // out of reach (0.065 m)
    expect(findPole([pole], [0, 0, 1 - 0.012 - 0.06], [0, 1])?.s.h).toBe(0);
    // The broom: its foot 8.5 cm over the floor, hopped onto; never from its back (the cabinet side).
    const front = findPole([broom], [0, 0, 2 - 0.012 - 0.04], [0, 1]);
    expect(front?.pole).toBe(broom);
    expect(front?.s.h).toBe(0);
    expect(findPole([broom], [0, 0.4, 2.35], [0, -1])).toBeNull();
    expect(POLE.hopOn).toBeGreaterThanOrEqual(0.085);
  });

  it('steps up the axis and round it at 2.5 rad/s, clamped to its length and its arc', () => {
    let s = { theta: Math.PI, h: 0 };
    for (let i = 0; i < 60; i++) s = stepPole(pole, s, { up: 1, circle: 1 }, 1 / 60);
    expect(s.h).toBeCloseTo(0.55, 5);
    expect(Math.atan2(Math.sin(s.theta - Math.PI), Math.cos(s.theta - Math.PI))).toBeCloseTo(POLE.circle, 5);
    for (let i = 0; i < 600; i++) s = stepPole(pole, s, { up: 1, circle: 0 }, 1 / 60);
    expect(s.h).toBeCloseTo(1.2, 9);
    // No exit: the top of a free pole is no mantle.
    expect(poleAtTop(pole, s, 1)).toBe(false);
    // The broom's arc stops the circling at its edge; its top leads onto the cabinet.
    let b = { theta: Math.PI, h: 0 };
    for (let i = 0; i < 120; i++) b = stepPole(broom, b, { up: 0, circle: 1 }, 1 / 60);
    expect(Math.abs(Math.atan2(Math.sin(b.theta - Math.PI), Math.cos(b.theta - Math.PI)))).toBeCloseTo(1.3, 6);
    expect(clampArc(broom, 0)).not.toBeCloseTo(0);
    b = { theta: Math.PI, h: poleAxis(broom).len };
    expect(poleAtTop(broom, b, 1)).toBe(true);
    expect(poleAtTop(broom, b, 0)).toBe(false);
  });

  it('its face toward theta: a patch on the near line, the profile wall `sink` inside it, keyed by the pole', () => {
    const f = poleFace(pole, Math.PI, 0.018);
    expect(f.base[2]).toBeCloseTo(1 - pole.radius);
    expect(f.normal[1]).toBeCloseTo(-1);
    expect(f.standoff).toBe(-0.018);
    expect(f.key).toBe('pole:p:0.0180');
    // Updated in place (one object per pole keeps the surface follow's identity while circling).
    const g = poleFace(pole, 0, 0.018, f);
    expect(g).toBe(f);
    expect(f.base[2]).toBeCloseTo(1 + pole.radius);
  });

  it('the limbs wrap past the side of a thin pole and spread over a thick one, with no jump between', () => {
    const span = POLE_WRAP.span;
    expect(wrapAngle(0.012, POLE_WRAP.wrapFront, span)).toBeCloseTo(POLE_WRAP.wrapFront);
    expect(wrapAngle(0.012, POLE_WRAP.wrapFront, span)).toBeGreaterThan(Math.PI / 2);
    expect(wrapAngle(0.05, POLE_WRAP.wrapFront, span)).toBeLessThan(Math.PI / 4);
    let prev = wrapAngle(0.008, POLE_WRAP.wrapFront, span);
    for (let r = 0.009; r <= 0.05; r += 0.0005) {
      const a = wrapAngle(r, POLE_WRAP.wrapFront, span);
      expect(Math.abs(a - prev)).toBeLessThan(0.1);
      prev = a;
    }
  });
});
