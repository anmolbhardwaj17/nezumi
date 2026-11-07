import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../../core/events';
import { ARENA_BOUNDS, ARENA_SPOTS, BOLT_STANDS, firstBlock, LETTER_DOWN, letterPoints, openLine, roofArena, ROOF_COVER, ROOF_PHASE_START, roofRoute, roofSolidAt, strikeLine } from './arena';
import { COLLAR, GALLERY, LETTER_FALL, TANK_LEGS } from './layout';

// P6-031: what Shiro's brain asks of the roof: the walk round what stands on it, a strike's line on any floor, cover and the phase starts.

const fakeHazards = () => ({ cut: 0, letter: 'up', boltsShut: false, angle: () => 0, stageDown: () => undefined });

describe('the walk round the roof', () => {
  it('a straight line where it is open, round the skylight where it is not', () => {
    expect(roofRoute([11, 0, 5], [12, 0, 5])).toEqual([[12, 0, 5]]);
    const r = roofRoute([6.8, 0, 7.3], [11, 0, 7.3]);
    expect(r.length).toBeGreaterThan(1);
    let from: Vec3Tuple = [6.8, 0, 7.3];
    for (const p of r) {
      expect(firstBlock(from, p, 0.06)).toBeNull();
      from = p;
    }
    expect(r.at(-1)).toEqual([11, 0, 7.3]);
  });

  it('every open place reaches behind the sign frame', () => {
    const to: Vec3Tuple = [18.6, 0, 9.2];
    for (const from of [ARENA_SPOTS.tank, ARENA_SPOTS.tetsu, ARENA_SPOTS.centre, [4.7, 0, 7.05] as Vec3Tuple]) {
      let a = from;
      for (const p of roofRoute(from, to)) {
        expect(firstBlock(a, p, 0.06), `${a} to ${p}`).toBeNull();
        a = p;
      }
    }
  });

  it('with the letter down the walk goes round it', () => {
    const b: Vec3Tuple = [14.2, 0, LETTER_DOWN.z0 - 0.5];
    const c: Vec3Tuple = [14.2, 0, LETTER_DOWN.z1 + 0.5];
    expect(openLine(b, c, 0.2)).toBe(true);
    expect(openLine(b, c, 0.2, [], [LETTER_DOWN])).toBe(false);
    const r = roofRoute(b, c, true);
    expect(r.length).toBeGreaterThan(1);
  });
});

describe('a strike line', () => {
  const leg = TANK_LEGS[0] as { x: number; z: number };

  it('open floor is open; a thing in the way is not', () => {
    expect(strikeLine([12, 0, 5], [13, 0, 5]).open).toBe(true);
    expect(strikeLine([7, 0, 7.3], [10.8, 0, 7.3]).open).toBe(false);
  });

  it('steel past the target is the slam; steel before it blocks the line: he sees it', () => {
    const past = strikeLine([leg.x, 0, leg.z + 2], [leg.x, 0, leg.z + 0.4]);
    expect(past.open).toBe(true);
    expect(past.post?.id).toBe('leg_nw');
    const before = strikeLine([leg.x, 0, leg.z + 1], [leg.x, 0, leg.z - 0.4]);
    expect(before.open).toBe(false);
  });

  it('a rat tucked against the frame or the stair has no line from anywhere', () => {
    for (const r of [[18.1, 0, 9.2], [4.1, 0, 7.05]] as Vec3Tuple[]) {
      for (let a = 0; a < 6.2; a += 0.5) {
        const from: Vec3Tuple = [r[0] + Math.sin(a) * 1.3, 0, r[2] + Math.cos(a) * 1.3];
        expect(strikeLine(from, r).open).toBe(false);
      }
    }
  });

  it('the catwalk: from the floor within his climb, not over the rail of its north bay, along the deck', () => {
    const s = BOLT_STANDS[1] as Vec3Tuple;
    expect(strikeLine([15.5, 0, s[2]], s).open).toBe(true);
    expect(strikeLine([14.8, 0, s[2]], s).open).toBe(false);
    expect(strikeLine([15.5, 0, 12], [16.4, 0.9, 12]).open).toBe(false);
    expect(strikeLine([16.4, 0.9, 6], [16.4, 0.9, 7.2]).open).toBe(true);
  });

  it('what he cannot reach: the gallery, the collar', () => {
    expect(strikeLine([14.6, 0, 4.2], [14.6, GALLERY.top, 3.5]).open).toBe(false);
    expect(strikeLine([15.2, 0, 13.2], [15.7, COLLAR.top, 13.7]).open).toBe(false);
  });
});

describe('the fight on the roof', () => {
  it('cover and the phase starts stand on open floor inside the parapet', () => {
    const A = roofArena(fakeHazards());
    const B = ARENA_BOUNDS;
    for (const c of ROOF_COVER) {
      expect(A.standable(c.at), c.id).toBe(true);
      expect(c.at[0]).toBeGreaterThan(B.x0);
      expect(c.at[0]).toBeLessThan(B.x1);
    }
    for (const n of [1, 2, 3] as const) expect(A.standable(ROOF_PHASE_START[n].shiro.pos), `phase ${n}`).toBe(true);
    for (const n of [1, 2] as const) expect(A.standable(ROOF_PHASE_START[n].haru.pos), `phase ${n}`).toBe(true);
    for (const t of A.tetsuStands) expect(A.standable(t)).toBe(true);
    expect(A.onSlide(A.pocket)).toBe(true);
  });

  it('the bolts shut and open through the arena', () => {
    const h = fakeHazards();
    const A = roofArena(h);
    A.boltsOpen(false);
    expect(h.boltsShut).toBe(true);
    A.boltsOpen(true);
    expect(h.boltsShut).toBe(false);
  });
});

describe('what the boss camera reads off the roof', () => {
  it('names the solids a camera must stay out of', () => {
    expect(roofSolidAt([14.6, 2, 2.2], true)).toBe('tank');
    expect(roofSolidAt([17.05, 3, 7], true)).toBe('sign_kuro');
    expect(roofSolidAt([17.05, 3, 7], false)).toBeNull();
    expect(roofSolidAt([17.5, 3, 11], false)).toBe('sign_frame');
    expect(roofSolidAt([19.9, 0.1, 9], true)).toBe('parapet_e');
    expect(roofSolidAt([12, 1, 8], true)).toBeNull();
    // The landing behind the open door is room.
    expect(roofSolidAt([3.5, 0.95, 7.3], true)).toBeNull();
    expect(roofSolidAt([2, 0.95, 7.3], true)).toBe('stair');
    // The gap in the parapet is open.
    expect(roofSolidAt([19.9, 0.1, 2.2], true)).toBeNull();
  });

  it('the letter points: its middle comes down the lane, the corners stay', () => {
    const up = letterPoints(0);
    const down = letterPoints(LETTER_FALL.end);
    expect(up[0]?.[1]).toBeGreaterThan(3);
    expect(down[0]?.[1]).toBeLessThan(0.7);
    expect(down[0]?.[0]).toBeLessThan((up[0]?.[0] as number) - 1.8);
    expect(down.slice(1)).toEqual(up.slice(1));
    expect(up.slice(1).every((p) => p[1] === 0)).toBe(true);
  });

  it('frames the letter only while it creaks and falls', () => {
    const h = fakeHazards();
    const A = roofArena(h);
    expect(A.letterFrame()).toBeNull();
    h.letter = 'creak';
    expect(A.letterFrame()).toHaveLength(5);
    h.letter = 'fall';
    expect(A.letterFrame()).toHaveLength(5);
    h.letter = 'down';
    expect(A.letterFrame()).toBeNull();
  });
});
