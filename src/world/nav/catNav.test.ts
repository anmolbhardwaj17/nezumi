import { describe, expect, it } from 'vitest';
import { boxOccluder } from '../../actors/cat/catReach';
import { shiroLabNav, shiroLabSolids, SHIRO_LAB } from '../regions/shiro_lab';
import { CAT_MOVES, CatNav, catArc, arcY, floorRects, leapRise, type CatSurface } from './catNav';

const lab = (): CatNav => new CatNav(shiroLabNav(), boxOccluder(shiroLabSolids()));
const kinds = (p: ReturnType<CatNav['path']>): string[] => p.steps.map((s) => s.via);

describe('cat nav (P4-008): the link graph and its move rules', () => {
  it('reach rules: jump up 1.0, leap 1.8 (less when it climbs), drop 3.0', () => {
    expect(leapRise(0.3)).toBe(CAT_MOVES.jumpUp);
    expect(leapRise(1.8)).toBeCloseTo(CAT_MOVES.leapRiseFlat, 6);
    expect(leapRise(1.81)).toBe(-Infinity);
    const s = (id: string, x0: number, x1: number, y: number): CatSurface => ({ id, min: [x0, 0], max: [x1, 1], y });
    const n = new CatNav({ surfaces: [s('a', 0, 1, 0), s('up_ok', 1.2, 2, 1.0), s('up_no', 3, 4, 1.05)] });
    expect(n.links.some((l) => l.from === 'a' && l.to === 'up_ok' && l.kind === 'jump')).toBe(true);
    expect(n.refused.some((r) => r.from === 'a' && r.to === 'up_no')).toBe(true);
    const d = new CatNav({ surfaces: [s('top', 0, 1, 3.0), s('floor_ok', 1.1, 3, 0.05), s('top2', 4, 5, 3.2), s('floor_low', 5.1, 7, 0)] });
    expect(d.links.some((l) => l.from === 'top' && l.to === 'floor_ok' && l.kind === 'drop')).toBe(true);
    expect(d.refused.some((r) => r.from === 'top2' && r.to === 'floor_low' && r.reason.startsWith('drop 3.2'))).toBe(true);
  });

  it('never walks a top narrower than 6 cm (a 4 cm rail is left out, a 6 cm plank is a ledge)', () => {
    const n = new CatNav({ surfaces: [{ id: 'rail', min: [0, 0], max: [2, 0.04], y: 1 }, { id: 'plank', min: [0, 1], max: [2, 1.06], y: 1, ledge: true }] });
    expect(n.narrow).toEqual([{ id: 'rail', width: 0.04 }]);
    expect(n.surface('plank')?.ledge).toBe(true);
  });

  it('a flight through the world is no link (the arc is tested at the body)', () => {
    const s = (id: string, x0: number, x1: number): CatSurface => ({ id, min: [x0, 0], max: [x1, 1], y: 0 });
    const wall = boxOccluder([{ min: [1.0, 0, -1], max: [1.1, 2, 2] }]);
    const n = new CatNav({ surfaces: [s('a', 0, 0.95), s('b', 1.15, 2)] }, wall);
    expect(n.links.length).toBe(0);
    expect(n.refused.some((r) => r.reason.includes('blocked'))).toBe(true);
  });

  it('the arc starts and ends on the feet and clears the higher end', () => {
    const arc = catArc('jump', [0, 0, 0], [0.3, 1, 0]);
    expect(arcY([0, 0, 0], arc, 0)).toBeCloseTo(0, 6);
    expect(arcY([0, 0, 0], arc, 1)).toBeCloseTo(1, 6);
    expect(arc.apex).toBeGreaterThan(1.05);
  });

  it('floor rectangles cut round boxes, inset by the body, never overlapping the holes', () => {
    const r = floorRects('f', { min: [-2, -2], max: [2, 2] }, [{ min: [-0.5, -0.5], max: [0.5, 0.5] }], 0.14);
    expect(r.length).toBeGreaterThanOrEqual(4);
    for (const q of r) {
      const hit = q.min[0] < 0.64 && q.max[0] > -0.64 && q.min[1] < 0.64 && q.max[1] > -0.64;
      expect(hit).toBe(false);
      expect(q.min[0]).toBeGreaterThanOrEqual(-1.86 - 1e-9);
    }
  });

  it('shiro_lab: jumps onto the 1.0 m box, leaps the 1.6 m gap, walks the 6 cm plank', () => {
    const n = lab();
    const box = n.path([-3.2, 0, -2.0], [-2.3, 1.0, -0.6]);
    expect(box.found).toBe(true);
    expect(box.steps.some((s) => s.via === 'jump' && s.rise === 1)).toBe(true);
    const leap = n.path([-1.3, 1, 1.7], [0.9, 1, 1.7]);
    expect(kinds(leap)).toContain('leap');
    expect(leap.steps.find((s) => s.via === 'leap')?.gap).toBeCloseTo(1.66, 2);
    const beam = n.path([-2.3, 1, -0.6], [0.5, 1, -0.6]);
    expect(beam.found).toBe(true);
    expect(kinds(beam).every((k) => k === 'walk')).toBe(true);
    expect(beam.steps.some((s) => s.surface === 'beam')).toBe(true);
  });

  it('shiro_lab: refuses the 2.2 m gap (down and up again instead), the wire and the squeeze', () => {
    const n = lab();
    expect(n.refused.find((r) => r.from === 'gap_2' && r.to === 'gap_3')?.reason).toMatch(/^gap 2\.26 m/);
    const g = n.path([0.9, 1, 1.7], [3.7, 1, 1.7]);
    expect(g.found).toBe(true);
    expect(g.steps.some((s) => s.via === 'leap' && (s.gap ?? 0) > CAT_MOVES.gap)).toBe(false);
    expect(kinds(g)).toEqual(expect.arrayContaining(['drop', 'jump']));
    const w = n.path([0.5, 1, -0.6], [2.5, SHIRO_LAB.perch.h, -0.6]);
    expect(w.found).toBe(false);
    expect(w.needs?.some((x) => x.startsWith('wire lab_wire'))).toBe(true);
    const q = n.path([4.1, 0, -0.6], [4.95, 0, -0.6]);
    expect(q.found).toBe(false);
    expect(q.needs?.some((x) => x.startsWith('squeeze pocket_gap'))).toBe(true);
  });

  it('paths are pulled tight: a straight run along one floor piece is one walk', () => {
    const n = lab();
    const p = n.path([SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], [SHIRO_LAB.lane.x1, 0, SHIRO_LAB.lane.z]);
    expect(p.steps.length).toBe(1);
    expect(p.cost).toBeCloseTo(9.8, 1);
  });
});
