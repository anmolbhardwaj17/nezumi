import { describe, expect, it } from 'vitest';
import type { CutsceneDef } from '../../narrative/cutscene';
import { PupLine } from '../../actors/pup/pupLine';
import { BOAT, DOCK, DOCK_GUSTS } from '../../world/regions/harbor/docksLayout';
import { BOAT_RUN, BoatRun } from '../../world/regions/harbor/boatDeparture';
import { shelterAt } from '../../systems/gusts';
import { M46_MISSION } from '../defs/M46';
import { CAGES, CLEAN_LINE, CLOCK_SECONDS, EAST_RUN, leapPath, M46, onDeck, onQuay, TETSU_RUN, WEST_RUN } from './data';
import { M46_LINE_OBJECTIVES, tetsuForRun } from './script';

describe('M46 "Typhoon Warning" (P6-026)', () => {
  it('the def matches missions.json: start, end, look, reward, the 75 s clock that starts with Tetsu', () => {
    expect(M46_MISSION.start).toEqual({ region: 'harbor', anchor: 'warehouse_floor' });
    expect(M46_MISSION.variant).toEqual({ time: 'night', weather: 'storm', era: 'present' });
    expect(M46_MISSION.reward).toBe(60);
    const clock = M46_MISSION.objectives.find((o) => o.id === M46.clock);
    expect(clock).toMatchObject({ type: 'timer', seconds: CLOCK_SECONDS, optional: true, after: [M46.tetsu] });
    expect(CLOCK_SECONDS).toBe(75);
    expect(M46_MISSION.cheese).toHaveLength(3);
    expect(CAGES).toHaveLength(3);
  });

  it('every line list names real objectives', () => {
    const ids = new Set(M46_MISSION.objectives.map((o) => o.id));
    for (const [k, list] of Object.entries(M46_LINE_OBJECTIVES)) for (const o of list) expect(ids.has(o), `${k}: ${o}`).toBe(true);
  });

  it('the deck and quay tests', () => {
    expect(onDeck([44, BOAT.deck, 30])).toBe(true);
    expect(onDeck([44, BOAT.deck - 0.2, 30])).toBe(false);
    expect(onDeck([44, 0, 26])).toBe(false);
    expect(onQuay([45.2, 0, 26.5])).toBe(true);
    expect(onQuay([45.2, BOAT.deck, 28.5])).toBe(false);
    expect(onQuay([45.2, 0, DOCK.lip + 0.3])).toBe(false);
  });

  it('a stand in the lee reads sheltered, the open floor by the crane does not (the zone the script reads)', () => {
    const z = DOCK_GUSTS[1];
    expect(z && shelterAt(z, [26.3, 0, 21.8])).not.toBeNull();
    const open = DOCK_GUSTS[0];
    expect(open && shelterAt(open, [30.75, 0, 24.1])).toBeNull();
  });

  it('a freed rat runs the deck, leaps from the sill over the gap and lands on the quay', () => {
    const leap = leapPath();
    expect(leap.every((p) => p.verb === 'jump' && p.mode === 'air')).toBe(true);
    expect(leap[leap.length - 1]?.pos[1]).toBe(0);
    expect(Math.max(...leap.map((p) => p.pos[1]))).toBeGreaterThan(BOAT.deck - 0.2);
    for (const r of [WEST_RUN, EAST_RUN, TETSU_RUN]) {
      const end = r[r.length - 1]?.pos ?? [0, 9, 99];
      expect(onQuay(end)).toBe(true);
    }
  });

  it("the run's clean edit adds Ginko's line to the first shot only", () => {
    const def = { id: 'x', shots: [{ id: 'a', lines: ['l'] }, { id: 'b', lines: ['m'] }] } as unknown as CutsceneDef;
    expect(tetsuForRun(def, false)).toBe(def);
    const out = tetsuForRun(def, true);
    expect(out.shots[0]?.lines).toEqual(['l', CLEAN_LINE]);
    expect(out.shots[1]?.lines).toEqual(['m']);
  });
});

describe('the boat holds and sails (P6-026)', () => {
  it('a held gangway is off the quay, the order takes it on up from there', () => {
    const r = new BoatRun();
    r.holdGangway();
    expect(r.lift).toBeCloseTo(BOAT_RUN.hold, 5);
    expect(r.raiseGangway()).toEqual([{ phase: 'gangway_up' }]);
    r.step(BOAT_RUN.lift + 0.1);
    expect(r.lift).toBeCloseTo(1, 5);
    r.reset();
    expect(r.lift).toBe(0);
  });

  it('a plain departure stops at the pull; `sail` keeps her going', () => {
    const a = new BoatRun();
    a.depart();
    a.step(30);
    expect(a.pull).toBeCloseTo(BOAT_RUN.pull, 5);
    const b = new BoatRun();
    expect(b.sail().map((e) => e.phase)).toEqual(['gangway_up', 'depart', 'ropes_slip']);
    b.step(20);
    expect(b.pull).toBeGreaterThan(20);
  });
});

describe('an authored run of a line rat (P6-026)', () => {
  it('goes along its path at its speed and is home at the end; a shut cage holds it', () => {
    const line = new PupLine([{ id: 'r', nest: [0, 0, 0], yaw: 0, caged: true }]);
    expect(line.run('r', [{ pos: [2, 0, 0] }], 2, 1)).toBe(false);
    line.free(['r']);
    expect(line.run('r', [{ pos: [1, 0, 0] }, { pos: [1, 1, 0], verb: 'jump', mode: 'air' }, { pos: [2, 0, 0] }], 2, 1.2)).toBe(true);
    expect(line.state('r')).toBe('flee');
    for (let i = 0; i < 30; i++) line.step(0.1, null);
    expect(line.state('r')).toBe('nest');
    const p = line.all[0];
    expect(p?.pos).toEqual([2, 0, 0]);
  });
});
