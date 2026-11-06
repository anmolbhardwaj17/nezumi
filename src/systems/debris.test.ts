import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { DEBRIS, DEBRIS_KINDS, DebrisField, debrisCount, debrisHit, debrisPlan, debrisTouches, type DebrisEvent } from './debris';
import { gustSchedule, gustSeek, shelterDownwind, TYPHOON, type GustZone } from './gusts';
import { clockFor } from './noiseWindows';

const zone = (o: Partial<GustZone> = {}): GustZone => ({ id: 'yard', min: [-6, 0, -4], max: [6, 2, 4], dir: [1, 0], seed: 'seed_a', typhoon: {}, ...o });
const crate = { min: [-1, 0, -1] as Vec3Tuple, max: [0, 1, 1] as Vec3Tuple };

/** Runs a field over [from, to) at 60 Hz. */
const run = (f: DebrisField, from: number, to: number, rat: () => { feet: Vec3Tuple; safe: boolean } | null = () => null, hz = 60): DebrisEvent[] => {
  const out: DebrisEvent[] = [];
  for (let t = from; t < to; t += 1 / hz) out.push(...f.step(t, rat()));
  return out;
};

describe('debris plans (P6-023)', () => {
  it('a zone with no typhoon, or debris false, throws nothing; the count is capped by the pool', () => {
    expect(debrisCount({ id: 'x', min: [0, 0, 0], max: [1, 1, 1], dir: [1, 0] })).toBe(0);
    expect(debrisCount(zone({ typhoon: { debris: false } }))).toBe(0);
    expect(debrisCount(zone())).toBe(DEBRIS.perGust);
    expect(debrisCount(zone({ typhoon: { debris: { count: 40 } } }))).toBe(DEBRIS.maxAir);
  });

  it('every piece flies during its gust, is telegraphed 0.8 s before, at 0.1 to 0.5 m', () => {
    const z = zone({ typhoon: { debris: { count: 6 } } });
    for (let k = 0; k < 30; k++) {
      const w = clockFor(gustSchedule(z)).windowOf(k);
      const plan = debrisPlan(z, k);
      expect(plan).toHaveLength(6);
      let last = -Infinity;
      for (const p of plan) {
        expect(p.launch).toBeGreaterThanOrEqual(w.start);
        expect(p.launch).toBeLessThanOrEqual(w.end);
        expect(p.launch - p.telegraph).toBeCloseTo(0.8, 9);
        expect(p.telegraph).toBeGreaterThan(last);
        last = p.telegraph;
        expect(p.from[1]).toBeGreaterThanOrEqual(0.1);
        expect(p.from[1]).toBeLessThanOrEqual(0.5);
        expect(p.from[0]).toBeCloseTo(-6.5, 6);
        expect(p.stop).toBeCloseTo(13, 6);
        expect(DEBRIS_KINDS).toContain(p.kind);
      }
    }
  });

  it('keeps its lanes apart: each share of the width gets one piece', () => {
    const z = zone({ typhoon: { debris: { count: 4 } } });
    for (let k = 0; k < 20; k++) {
      const shares = debrisPlan(z, k).map((p) => Math.floor((p.from[2] + 4) / 2));
      expect(new Set(shares).size).toBe(4);
    }
  });

  it('is deterministic: the same seed and clock give the same debris, another seed does not', () => {
    const a = debrisPlan(zone(), 7);
    expect(debrisPlan(zone(), 7)).toEqual(a);
    expect(debrisPlan(zone({ seed: 'seed_b' }), 7)).not.toEqual(a);
    const field = (): DebrisEvent[] => run(new DebrisField([zone()]), 0, 60);
    expect(field()).toEqual(field());
  });

  it('a piece on a shelter lane stops at the prop, one above the prop flies over, the world ray stops the rest', () => {
    const s = shelterDownwind('box', crate, [1, 0], 1.5);
    const z = zone({ typhoon: { shelters: [s], debris: { count: 6 } } });
    let stopped = 0;
    let over = 0;
    for (let k = 0; k < 40; k++) {
      for (const p of debrisPlan(z, k)) {
        const inLane = Math.abs(p.from[2]) <= 1;
        if (inLane && p.blockedBy === 'box') {
          stopped++;
          expect(p.stop).toBeCloseTo(5.5 - p.reach, 6);
        } else expect(p.blockedBy).toBeNull();
        if (inLane && p.blockedBy === null) over++;
      }
    }
    expect(stopped).toBeGreaterThan(10);
    expect(over).toBe(0);
    const low = zone({ typhoon: { shelters: [shelterDownwind('low', { min: [-1, 0, -4], max: [0, 0.2, 4] }, [1, 0], 1)], debris: { count: 6 } } });
    const all = Array.from({ length: 20 }, (_, k) => debrisPlan(low, k)).flat();
    expect(all.some((p) => p.from[1] > 0.2 && p.blockedBy === null)).toBe(true);
    expect(all.some((p) => p.from[1] <= 0.2 && p.blockedBy === 'low')).toBe(true);
    const ray = debrisPlan(zone(), 3, () => 2);
    for (const p of ray) {
      expect(p.blockedBy).toBe('solid');
      expect(p.stop).toBeCloseTo(2 - p.reach, 6);
    }
  });
});

describe('the debris field (P6-023)', () => {
  it('telegraphs 0.8 s before each launch and flies at 6 m/s', () => {
    const z = zone();
    const f = new DebrisField([z]);
    const start = gustSeek(z, 0, 'warning') - 0.5;
    const ev = run(f, start, start + 6);
    const tele = ev.filter((e) => e.what === 'telegraph');
    expect(tele).toHaveLength(DEBRIS.perGust);
    for (const t of tele) {
      const l = ev.find((e) => e.what === 'launch' && e.piece.id === t.piece.id);
      const g = ev.find((e) => e.what === 'gone' && e.piece.id === t.piece.id);
      expect((l as DebrisEvent).clock - t.clock).toBeGreaterThan(0.8 - 1 / 30);
      expect((l as DebrisEvent).clock - t.clock).toBeLessThan(0.8 + 1 / 30);
      expect(((g as DebrisEvent).clock - (l as DebrisEvent).clock) * DEBRIS.speed).toBeGreaterThan(t.piece.stop - 0.25);
    }
  });

  it('never holds more than 6, over several zones blowing at once, and a piece with no slot is never telegraphed', () => {
    const a = zone({ id: 'a', first: 10, typhoon: { debris: { count: 6 } } });
    const b = zone({ id: 'b', first: 10, seed: 'other', typhoon: { debris: { count: 6 } } });
    const f = new DebrisField([a, b]);
    const ev: DebrisEvent[] = [];
    for (let t = 0; t < 60; t += 1 / 60) {
      ev.push(...f.step(t, null));
      expect(f.live().length).toBeLessThanOrEqual(DEBRIS.maxAir);
    }
    expect(f.stats.peak).toBe(DEBRIS.maxAir);
    expect(f.stats.skipped).toBeGreaterThan(0);
    const told = new Set(ev.filter((e) => e.what === 'telegraph').map((e) => e.piece.id));
    for (const e of ev) if (e.what === 'launch') expect(told.has(e.piece.id)).toBe(true);
  });

  it('a hit costs 1 pip, knocks 0.5 m along the wind and stuns 0.6 s, once', () => {
    const z = zone({ typhoon: { debris: { count: 1, kinds: ['bucket'] } } });
    const f = new DebrisField([z]);
    const p = debrisPlan(z, 0)[0];
    if (!p) throw new Error('no piece');
    const rat: Vec3Tuple = [0, 0, p.from[2]];
    // At the piece's own height over the rat's feet: the zone's first gust always touches it, and only once.
    const ratAt: Vec3Tuple = [rat[0], p.from[1] - DEBRIS.ratHalf, rat[2]];
    const ev = run(f, 0, p.launch + 3, () => ({ feet: ratAt, safe: false }));
    expect(ev.filter((e) => e.what === 'hit' && e.piece.id === p.id)).toHaveLength(1);
    expect(ev.filter((e) => e.what === 'gone' && e.piece.id === p.id)).toEqual([]);
    const h = debrisHit(p);
    expect(h).toEqual({ pips: 1, knock: 0.5, time: DEBRIS.knockTime, dir: [1, 0], stun: 0.6 });
  });

  it('a swept touch: a piece never jumps a rat in one step, and height counts', () => {
    const p = debrisPlan(zone({ typhoon: { debris: { count: 1, kinds: ['can'] } } }), 2)[0];
    if (!p) throw new Error('no piece');
    const line = (h: number, x0: number, x1: number): boolean => debrisTouches(p, [x0, h, 0], [x1, h, 0], [0, 0, 0.02]);
    expect(line(0.1, -0.5, 0.5)).toBe(true);
    expect(line(0.1, 0.5, 0.9)).toBe(false);
    expect(line(0.45, -0.5, 0.5)).toBe(false);
  });

  it('a safe rat is never hit, and a shelter crash is a crash', () => {
    const s = shelterDownwind('box', { min: [-1, 0, -4], max: [0, 1, 4] }, [1, 0], 1.5);
    const z = zone({ typhoon: { shelters: [s], debris: { count: 6 } } });
    const f = new DebrisField([z]);
    const ev = run(f, 0, 40, () => ({ feet: [-3, 0, 0], safe: true }));
    expect(ev.filter((e) => e.what === 'hit')).toEqual([]);
    expect(ev.filter((e) => e.what === 'crash').length).toBeGreaterThan(5);
    expect(ev.filter((e) => e.what === 'gone')).toEqual([]);
  });

  it('a clock seek drops what flies and starts from there; a stopped field throws nothing new', () => {
    const z = zone();
    const f = new DebrisField([z]);
    const g = gustSeek(z, 0, 'gust');
    run(f, g - 1, g + 0.8);
    expect(f.live().length).toBeGreaterThan(0);
    f.step(g + 30, null);
    expect(f.live().every((l) => l.piece.gust > 0)).toBe(true);
    f.enabled = false;
    const n = f.stats.telegraphs;
    run(f, g + 30.02, g + 60);
    expect(f.stats.telegraphs).toBe(n);
  });

  it('the numbers are the design\'s', () => {
    expect(DEBRIS.speed).toBe(6);
    expect(DEBRIS.lead).toBe(0.8);
    expect(DEBRIS.maxAir).toBe(6);
    expect(TYPHOON.window).toBe(1.5);
  });
});
