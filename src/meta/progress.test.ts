import { describe, expect, it } from 'vitest';
import { applyRun, bestGrade, isUnlocked, MISSION_ORDER, nextMission, unlockedMissions, type RunSummary } from './progress';
import { defaultSave } from './save';

const run = (over: Partial<RunSummary> = {}): RunSummary => ({ missionId: 'M01', timeSec: 90, detections: 1, grade: 'B', cheeseFound: ['c1', 'c2'], optionalDone: [], reward: 10, pickupValue: 2, ...over });

describe('linear unlocks', () => {
  it('has 50 missions in order and only the first is open at the start', () => {
    expect(MISSION_ORDER).toHaveLength(50);
    expect(MISSION_ORDER[0]).toBe('M01');
    const s = defaultSave();
    expect(unlockedMissions(s)).toEqual(['M01']);
    expect(isUnlocked('M02', s)).toBe(false);
    expect(nextMission(s)).toBe('M01');
  });
  it('completing a mission opens the next one', () => {
    const s = applyRun(defaultSave(), run()).save;
    expect(unlockedMissions(s)).toEqual(['M01', 'M02']);
    expect(isUnlocked('M03', s)).toBe(false);
    expect(nextMission(s)).toBe('M02');
  });
  it('ids that are not story missions (TEST) are always open', () => {
    expect(isUnlocked('TEST', defaultSave())).toBe(true);
  });
});

describe('applyRun', () => {
  it('pays the reward plus 2 per new hidden cheese, once', () => {
    const first = applyRun(defaultSave(), run());
    expect(first.gained).toBe(14);
    expect(first.newCheese).toBe(2);
    expect(first.save.cheese).toBe(14);
    const again = applyRun(first.save, run({ cheeseFound: ['c1', 'c2', 'c3'] }));
    expect(again.newCheese).toBe(1); // only c3 is new
    expect(again.gained).toBe(5 + 2); // half reward on a replay plus one wedge
    expect(again.save.missions['M01']?.cheeseFound).toEqual(['c1', 'c2', 'c3']);
  });
  it('keeps the bests', () => {
    const a = applyRun(defaultSave(), run({ timeSec: 100, detections: 2, grade: 'B' })).save;
    const b = applyRun(a, run({ timeSec: 120, detections: 0, grade: 'A', optionalDone: ['quick'] })).save;
    expect(b.missions['M01']).toMatchObject({ plays: 2, bestTimeSec: 100, bestDetections: 0, bestGrade: 'A', optionalDone: ['quick'] });
  });
  it('does not touch the input save', () => {
    const s = defaultSave();
    applyRun(s, run());
    expect(s.cheese).toBe(0);
  });
  it('bestGrade orders S above C', () => {
    expect(bestGrade('C', 'S')).toBe('S');
    expect(bestGrade(null, 'B')).toBe('B');
    expect(bestGrade('A', null)).toBe('A');
  });
});
