import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../../core/events';
import { BOLT_STANDS, inFallLane, LETTER_DOWN, slideEdge } from './arena';
import { BOLT_SPOTS, letterAngle, letterGap, ROOF_HAZ, RoofHazards, slamTarget, type LetterState } from './hazards';
import { BOLTS, CATWALK, FALL_LANE, GAP, LETTER_FALL, MAST, ROOF, SIGN, TANK_LEGS } from './layout';

const DT = 1 / 60;

function rig(o: { shiro?: Vec3Tuple | null } = {}) {
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  const sfx: string[] = [];
  const noises: Array<{ r: number; source: string }> = [];
  const gnaw: Record<string, number> = {};
  const slides: Vec3Tuple[] = [];
  const letters: LetterState[] = [];
  let knocks = 0;
  const h = new RoofHazards({
    emit: (type, _pos, data) => events.push({ type, data }),
    sfx: (id) => sfx.push(id),
    noise: (r, _p, source) => noises.push({ r, source }),
    knockOut: () => knocks++,
    letter: (s) => letters.push(s),
    setGnaw: (id, k) => {
      gnaw[id] = k;
    },
    shiro: () => o.shiro ?? null,
    slide: (edge) => slides.push(edge),
  });
  const run = (sec: number, rat: Vec3Tuple | null = null): void => {
    for (let t = 0; t < sec - 1e-9; t += DT) h.step(DT, rat);
  };
  const type = (t: string) => events.filter((e) => e.type === t);
  return { h, events, sfx, noises, gnaw, slides, letters, run, type, knocks: () => knocks };
}

const cutAll = (h: RoofHazards): void => {
  for (const b of BOLTS) h.boltCut(b.id);
};

describe('the shut bolts (P6-035)', () => {
  it('say so once to a rat that reaches them in phase 1, and not when they are open', () => {
    const r = rig();
    const bite = (BOLT_SPOTS[0] as (typeof BOLT_SPOTS)[number]).bite;
    const at: Vec3Tuple = [bite[0] - 0.1, bite[1], bite[2]];
    r.run(0.5, at);
    expect(r.type('bolt_shut')).toHaveLength(0);
    r.h.boltsShut = true;
    r.run(0.5, [bite[0] - 3, 0, bite[2]]);
    expect(r.type('bolt_shut')).toHaveLength(0);
    r.run(0.5, at);
    r.run(0.5, at);
    expect(r.type('bolt_shut')).toHaveLength(1);
    r.h.restart();
    r.run(0.2, at);
    expect(r.type('bolt_shut')).toHaveLength(2);
  });
});

describe('the bolts', () => {
  it('are 3 s of teeth each at the foot of 黒, in reach of their stands on the catwalk', () => {
    expect(ROOF_HAZ.bolt.time).toBe(3);
    expect(BOLTS.length).toBe(3);
    BOLT_SPOTS.forEach((b, i) => {
      expect(b.stand).toEqual(BOLT_STANDS[i]);
      expect(Math.hypot(b.bite[0] - b.stand[0], b.bite[2] - b.stand[2])).toBeLessThanOrEqual(ROOF_HAZ.bolt.reach);
      expect(b.bite[1]).toBeCloseTo(CATWALK.top + ROOF_HAZ.bolt.bite, 6);
      expect(b.bite[2]).toBeGreaterThan(SIGN.kuro.z0);
      expect(b.bite[2]).toBeLessThan(SIGN.kuro.z1);
    });
  });

  it('progress only goes up: a let go keeps it and the next hold goes on from there', () => {
    const { h, type } = rig();
    h.boltGnaw('bolt_a', 0.4);
    h.boltGnaw('bolt_a', 0.3);
    expect(h.bolts['bolt_a']?.k).toBe(0.4);
    h.boltGnaw('bolt_a', 0.7);
    expect(h.bolts['bolt_a']?.k).toBe(0.7);
    expect(type('bolt_gnaw').length).toBe(3);
    expect(h.bolts['bolt_a']?.cut).toBe(false);
  });

  it('a cut makes its event, its creak and its noise once; a cut bolt takes no more teeth', () => {
    const { h, type, sfx, noises } = rig();
    h.boltCut('bolt_b');
    h.boltCut('bolt_b');
    expect(type('bolt_cut').map((e) => e.data['cut'])).toEqual([1]);
    expect(sfx).toEqual(['sfx_neon_letter_bolt_creak']);
    expect(noises.length).toBe(1);
    expect(h.boltOpen('bolt_b')).toBe(false);
    expect(h.boltOpen('bolt_a')).toBe(true);
    h.boltGnaw('bolt_b', 0.2);
    expect(h.bolts['bolt_b']?.k).toBe(1);
  });
});

describe('the fall', () => {
  it('comes after the third bolt only', () => {
    const { h, run, type } = rig();
    h.boltCut('bolt_a');
    h.boltCut('bolt_b');
    run(10);
    expect(h.letter).toBe('up');
    expect(h.angle()).toBe(0);
    expect(type('creak').length).toBe(0);
    h.boltCut('bolt_c');
    expect(h.letter).toBe('creak');
    expect(type('creak').length).toBe(1);
  });

  it('creaks 2 s (leaning, three jolts), falls, lands with the crash and its noise', () => {
    const { h, run, type, sfx, noises } = rig();
    cutAll(h);
    run(1.95);
    expect(h.letter).toBe('creak');
    expect(type('creak_jolt').length).toBe(ROOF_HAZ.creak.jolts);
    expect(h.angle()).toBeGreaterThan(ROOF_HAZ.creak.lean * 0.8);
    expect(h.angle()).toBeLessThan(ROOF_HAZ.creak.lean * 1.2);
    run(0.1);
    expect(h.letter).toBe('fall');
    expect(type('fall').length).toBe(1);
    run(ROOF_HAZ.fall.time + 0.05);
    expect(h.letter).toBe('down');
    expect(type('down').length).toBe(1);
    expect(sfx.filter((s) => s === 'sfx_neon_letter_fall_crash').length).toBe(1);
    expect(noises.at(-1)?.r).toBeGreaterThanOrEqual(10);
    run(3);
    expect(h.angle()).toBeCloseTo(LETTER_FALL.end, 6);
  });

  it('the angle climbs without a jump through the whole fall, and the bounce never goes under the rest angle', () => {
    let last = letterAngle('fall', 0);
    expect(last).toBeCloseTo(letterAngle('creak', ROOF_HAZ.creak.time), 2);
    for (let t = DT; t <= ROOF_HAZ.fall.time; t += DT) {
      const a = letterAngle('fall', t);
      expect(a).toBeGreaterThanOrEqual(last);
      last = a;
    }
    for (let t = 0; t <= ROOF_HAZ.bounce.time + 0.1; t += DT) {
      const a = letterAngle('down', t);
      expect(a).toBeLessThanOrEqual(LETTER_FALL.end + 1e-9);
      expect(a).toBeGreaterThan(LETTER_FALL.end - ROOF_HAZ.bounce.lift - 1e-9);
    }
  });

  it('the letter at rest has its far edge on the roof, inside the lane', () => {
    const e = LETTER_FALL.end;
    const y = SIGN.y0 - LETTER_FALL.back * Math.sin(e) + LETTER_FALL.reach * Math.cos(e);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(0.01);
    expect(LETTER_FALL.tipX).toBeGreaterThan(FALL_LANE.x0);
    expect(FALL_LANE.x0).toBeGreaterThan(12.5);
    // The fallen letter blocks what the standing arena does not.
    expect(LETTER_DOWN.x0).toBeCloseTo(LETTER_FALL.tipX, 6);
    expect(LETTER_DOWN.x1).toBe(SIGN.x);
  });
});

describe('the lane and the knock out', () => {
  const mid = (FALL_LANE.z0 + FALL_LANE.z1) / 2;
  const landOn = (rat: Vec3Tuple): { hit: boolean; events: number } => {
    const r = rig();
    cutAll(r.h);
    r.run(ROOF_HAZ.creak.time + ROOF_HAZ.fall.time + 0.05, rat);
    expect(r.h.letter).toBe('down');
    return { hit: r.knocks() === 1, events: r.type('knockout').length };
  };

  it('is the panel in plan with a rat half width each side', () => {
    expect(FALL_LANE.z0).toBeCloseTo(SIGN.kuro.z0 - LETTER_FALL.edge - LETTER_FALL.pad, 6);
    expect(FALL_LANE.z1).toBeCloseTo(SIGN.kuro.z1 + LETTER_FALL.edge + LETTER_FALL.pad, 6);
    expect(FALL_LANE.x1).toBe(SIGN.x);
    expect(FALL_LANE.x0).toBeCloseTo(LETTER_FALL.tipX - LETTER_FALL.pad, 6);
  });

  it('a rat inside the lane at the landing is knocked out, on the roof or at the bolts', () => {
    expect(landOn([14.5, 0, mid])).toEqual({ hit: true, events: 1 });
    expect(landOn([FALL_LANE.x0 + 0.03, 0, mid]).hit).toBe(true);
    expect(landOn([14.5, 0, FALL_LANE.z0 + 0.03]).hit).toBe(true);
    expect(landOn([14.5, 0, FALL_LANE.z1 - 0.03]).hit).toBe(true);
    for (const s of BOLT_STANDS) expect(landOn(s).hit).toBe(true);
  });

  it('a rat just outside any side is safe, and one behind the sign', () => {
    expect(landOn([FALL_LANE.x0 - 0.03, 0, mid]).hit).toBe(false);
    expect(landOn([14.5, 0, FALL_LANE.z0 - 0.03]).hit).toBe(false);
    expect(landOn([14.5, 0, FALL_LANE.z1 + 0.03]).hit).toBe(false);
    expect(landOn([SIGN.x + 0.6, 0, mid]).hit).toBe(false);
    expect(landOn([16.4, CATWALK.top, FALL_LANE.z1 + 0.03]).hit).toBe(false);
  });

  it('nobody is hurt before the landing: a rat can leave the lane through the creak and the fall', () => {
    const r = rig();
    cutAll(r.h);
    r.run(ROOF_HAZ.creak.time + ROOF_HAZ.fall.time - 0.05, [14.5, 0, mid]);
    expect(r.h.letter).toBe('fall');
    expect(r.knocks()).toBe(0);
    r.run(0.1, [14.5, 0, FALL_LANE.z1 + 0.1]);
    expect(r.h.letter).toBe('down');
    expect(r.knocks()).toBe(0);
  });

  it('a rat up on a deck outside the box or well over the hinge is not in the lane', () => {
    expect(inFallLane([14.5, 0, mid])).toBe(true);
    expect(inFallLane([14.5, 3.0, mid])).toBe(false);
    expect(inFallLane([14.5, -1.3, mid])).toBe(false);
    expect(inFallLane([17.3, 0, mid])).toBe(false);
  });

  it('with a rat right under it the letter stays no collider until the rat has gone', () => {
    const r = rig();
    const under: Vec3Tuple = [13.1, 0, mid];
    cutAll(r.h);
    r.run(ROOF_HAZ.creak.time + ROOF_HAZ.fall.time + 0.05, under);
    expect(r.h.downHeld).toBe(true);
    r.run(2, under);
    expect(r.h.downHeld).toBe(true);
    const n = r.letters.length;
    r.run(0.1, [4.7, 0, 7]);
    expect(r.h.downHeld).toBe(false);
    expect(r.letters.length).toBeGreaterThan(n);
    expect(r.letters.at(-1)).toBe('down');
    // At the bolts too; a rat with room under the ramp, or out of the lane, keeps the box.
    for (const [rat, held] of [[BOLT_STANDS[1] as Vec3Tuple, true], [[15.0, 0, mid] as Vec3Tuple, false], [[14.5, 0, FALL_LANE.z1 + 0.2] as Vec3Tuple, false]] as const) {
      const c = rig();
      cutAll(c.h);
      c.run(4, rat);
      expect(c.h.downHeld, rat.join(',')).toBe(held);
    }
  });

  it('a rat at the middle bolt can leave at a run in the 3 s of warning', () => {
    const warning = ROOF_HAZ.creak.time + ROOF_HAZ.fall.time;
    const out = Math.min((BOLT_STANDS[1]?.[2] as number) - FALL_LANE.z0, FALL_LANE.z1 - (BOLT_STANDS[1]?.[2] as number));
    expect(out / 2.6).toBeLessThan(warning / 2);
    // At a trot too.
    expect(out / 1.1).toBeLessThan(warning);
  });
});

describe('the steel', () => {
  it('a pounce path that ends in a tank leg or the mast is a slam target; one that ends in nothing is not', () => {
    for (const l of TANK_LEGS) expect(slamTarget([l.x - 1.2, 0, l.z], [l.x, 0, l.z])?.id).toBe(l.id);
    expect(slamTarget([MAST.x - 1.2, 0, MAST.z], [MAST.x, 0, MAST.z])?.id).toBe('mast');
    expect(slamTarget([9, 0, 11], [10.5, 0, 11])).toBeNull();
    // A pounce that stops well short of the leg is no slam.
    const l0 = TANK_LEGS[0] as { x: number; z: number };
    expect(slamTarget([l0.x - 3, 0, l0.z], [l0.x - 1, 0, l0.z])).toBeNull();
  });

  it('every slam counts; only the mast bends, a little each time, at most three times', () => {
    const { h, type } = rig();
    const from: Vec3Tuple = [MAST.x - 1, 0, MAST.z];
    expect(h.slam('leg_nw', [12, 0, 3])?.id).toBe('leg_nw');
    expect(h.bends).toBe(0);
    expect(h.slam('mast', from)?.id).toBe('mast');
    expect(h.bends).toBe(1);
    expect(h.bent[0]).toBeCloseTo(ROOF_HAZ.mast.perSlam, 6);
    expect(h.bent[1]).toBeCloseTo(0, 6);
    h.slam('mast', from);
    h.slam('mast', from);
    h.slam('mast', from);
    expect(h.bends).toBe(3);
    expect(h.bent[0]).toBeCloseTo(ROOF_HAZ.mast.perSlam * 3, 6);
    expect(h.slams).toBe(5);
    expect(type('slam').length).toBe(5);
    expect(type('antenna_bent').map((e) => e.data['bends'])).toEqual([1, 2, 3]);
    expect(h.slam('vent_a', from)).toBeNull();
    expect(h.slam(null, from)).toBeNull();
  });

  it('the mast shudders after a slam and comes to rest at its bend', () => {
    const { h, run } = rig();
    h.slam('mast', [MAST.x - 1, 0, MAST.z]);
    run(0.1);
    expect(Math.abs(h.mastTop()[0] - h.bent[0])).toBeGreaterThan(0.005);
    run(ROOF_HAZ.mast.shudderTime);
    expect(h.mastTop()).toEqual([h.bent[0], h.bent[1]]);
  });
});

describe('the slick', () => {
  it('sends a Shiro on it to the gap when the letter lands, not before', () => {
    const at: Vec3Tuple = [18.6, 0, 2.2];
    const r = rig({ shiro: at });
    cutAll(r.h);
    r.run(ROOF_HAZ.creak.time + ROOF_HAZ.fall.time - 0.1);
    expect(r.slides.length).toBe(0);
    r.run(0.2);
    expect(r.slides.length).toBe(1);
    const e = r.slides[0] as Vec3Tuple;
    expect(e[0]).toBe(ROOF.x1);
    expect(e[2]).toBeGreaterThanOrEqual(GAP.z0);
    expect(e[2]).toBeLessThanOrEqual(GAP.z1);
    expect(r.type('slide').length).toBe(1);
  });

  it('leaves a Shiro elsewhere alone, and a body off the slide has no edge', () => {
    const r = rig({ shiro: [10, 0, 4] });
    cutAll(r.h);
    r.run(4);
    expect(r.slides.length).toBe(0);
    expect(slideEdge([10, 0, 4])).toBeNull();
    expect(slideEdge([18.6, 0, 8])).toBeNull();
    // At the slick's edge past the gap's end he goes for the gap, inside it.
    expect((slideEdge([18.6, 0, 4.2]) as Vec3Tuple)[2]).toBeLessThanOrEqual(GAP.z1);
  });
});

describe('a restart', () => {
  it('fresh clears everything', () => {
    const r = rig();
    cutAll(r.h);
    r.h.slam('mast', [MAST.x - 1, 0, MAST.z]);
    r.run(4);
    r.h.restart();
    expect(r.h.letter).toBe('up');
    expect(r.h.cut).toBe(0);
    expect(r.h.bends).toBe(0);
    expect(r.h.bent).toEqual([0, 0]);
    expect(r.h.slams).toBe(0);
    expect(r.gnaw).toEqual({ bolt_a: 0, bolt_b: 0, bolt_c: 0 });
    expect(r.letters.at(-1)).toBe('up');
    expect(r.h.boltOpen('bolt_a')).toBe(true);
  });

  it('a phase restart keeps the bolts: cut stay cut, a part bitten stays bitten', () => {
    const r = rig();
    r.h.boltCut('bolt_a');
    r.h.boltGnaw('bolt_b', 0.5);
    r.h.restart({ keep: true });
    expect(r.h.bolts['bolt_a']).toEqual({ k: 1, cut: true });
    expect(r.h.bolts['bolt_b']).toEqual({ k: 0.5, cut: false });
    expect(r.gnaw['bolt_a']).toBe(1);
    expect(r.gnaw['bolt_b']).toBe(0.5);
  });

  it('with the letter fallen it stands again, the last bolt back to 1 s of teeth, and that bolt brings it down again', () => {
    const r = rig();
    cutAll(r.h);
    r.run(4, [14.5, 0, 7]);
    r.h.slam('mast', [MAST.x - 1, 0, MAST.z]);
    r.h.restart({ keep: true });
    expect(r.h.letter).toBe('up');
    expect(r.h.angle()).toBe(0);
    expect(r.h.cut).toBe(2);
    expect(r.h.bolts['bolt_c']?.k).toBeCloseTo(ROOF_HAZ.retryLast, 6);
    expect((1 - ROOF_HAZ.retryLast) * ROOF_HAZ.bolt.time).toBeCloseTo(1, 6);
    expect(r.gnaw['bolt_c']).toBeCloseTo(ROOF_HAZ.retryLast, 6);
    expect(r.h.bends).toBe(1);
    r.h.boltCut('bolt_c');
    expect(r.h.letter).toBe('creak');
  });
});

describe('the lens check', () => {
  it('reads the distance to the letter at any angle', () => {
    // On the panel's face, upright.
    expect(letterGap([SIGN.x + 0.03, 3, 7], 0).inside).toBe(true);
    expect(letterGap([SIGN.x - 0.66, 3, 7], 0).gap).toBeCloseTo(0.5, 3);
    // Lying down: over its tip.
    const e = LETTER_FALL.end;
    const tip: Vec3Tuple = [LETTER_FALL.tipX, 0.6, 7];
    expect(letterGap(tip, e).gap).toBeGreaterThan(0.35);
    // Past its end in z.
    expect(letterGap([14, 0.3, SIGN.kuro.z1 + 1.05], e).gap).toBeCloseTo(1, 1);
  });
});
