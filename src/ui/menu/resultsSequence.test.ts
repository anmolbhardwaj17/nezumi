import { describe, expect, it } from 'vitest';
import type { MissionResults } from '../../missions/runtime/results';
import { countValue, forSLine, resultRows, resultsTimeline, ROW_STEP_MS, SEQ_LEAD_MS } from './resultsSequence';

const results = (o: Partial<MissionResults> = {}): MissionResults => ({
  missionId: 'M02',
  title: 'Kitchen After Close',
  outcome: 'complete',
  timeSec: 75,
  timeText: '1:15',
  detections: 0,
  timesCaught: 0,
  grade: 'A',
  cheese: { found: 1, total: 3, foundIds: ['a'], pickupValue: 5 },
  optional: { id: 'quiet', text: 'Never fully detected', done: false, kind: 'custom' },
  objectives: { done: 8, total: 8 },
  cheeseGained: 20,
  newBest: false,
  ...o,
});

describe('For S line (P6-004)', () => {
  it('says nothing on an S', () => {
    expect(forSLine(results({ grade: 'S', optional: { id: 'q', text: 'Quiet', done: true } }))).toBeNull();
  });
  it('an A missed only the extra goal', () => {
    expect(forSLine(results({ grade: 'A' }))).toBe('For S: do the extra goal');
  });
  it('a B or C with the extra goal done was only seen', () => {
    for (const grade of ['B', 'C'] as const) {
      expect(forSLine(results({ grade, detections: 2, optional: { id: 'q', text: 'Quiet', done: true, kind: 'custom' } }))).toBe('For S: never be seen');
    }
  });
  it('seen with the extra goal missed names both', () => {
    expect(forSLine(results({ grade: 'B', detections: 1 }))).toBe('For S: never be seen and do the extra goal');
  });
  it('a never detected goal is one ask, not two', () => {
    expect(forSLine(results({ grade: 'C', detections: 4, optional: { id: 'q', text: 'Never seen', done: false, kind: 'never_detected' } }))).toBe('For S: never be seen');
  });
  it('no line on a failed run or a mission with no optional goal (S cannot be had)', () => {
    expect(forSLine(results({ outcome: 'failed', grade: 'C', detections: 3 }))).toBeNull();
    expect(forSLine(results({ grade: 'A', optional: null }))).toBeNull();
    expect(forSLine(results({ grade: 'B', detections: 2, optional: null }))).toBeNull();
  });
});

describe('row order (P6-004)', () => {
  it('time, seen, caught, hidden cheese, objectives, the optional goal, cheese earned', () => {
    expect(resultRows(results()).map((r) => r.id)).toEqual(['time', 'seen', 'caught', 'hidden', 'objectives', 'optional', 'earned']);
  });
  it('no optional row without a goal, no earned row on a failed run', () => {
    expect(resultRows(results({ optional: null })).map((r) => r.id)).not.toContain('optional');
    expect(resultRows(results({ outcome: 'failed' })).map((r) => r.id)).not.toContain('earned');
  });
  it('labels the seen row and the new best', () => {
    const rows = resultRows(results({ detections: 1, newBest: true }));
    expect(rows[1]?.value).toBe('1 time');
    expect(rows[0]?.best).toBe(true);
    expect(resultRows(results({ detections: 3 }))[1]?.value).toBe('3 times');
  });
});

describe('timeline (P6-004)', () => {
  it('rows, 0.12 s apart, then the stamp, the For S line and the cards, in that order', () => {
    const rows = resultRows(results());
    const { events, endMs } = resultsTimeline(rows, { forS: true, cards: 2 });
    expect(events.map((e) => e.kind)).toEqual([...rows.map(() => 'row'), 'stamp', 'forS', 'card', 'card']);
    expect(events[0]?.at).toBe(SEQ_LEAD_MS);
    expect((events[1]?.at ?? 0) - (events[0]?.at ?? 0)).toBe(ROW_STEP_MS);
    for (let i = 1; i < events.length; i++) expect(events[i]?.at ?? 0).toBeGreaterThan(events[i - 1]?.at ?? 0);
    expect(endMs).toBe(events[events.length - 1]?.at);
  });
  it('the stamp waits for the cheese to finish counting', () => {
    const rows = resultRows(results({ cheeseGained: 200 }));
    const { events } = resultsTimeline(rows, { forS: false, cards: 0 });
    const earned = events.find((e) => e.kind === 'row' && e.id === 'earned');
    const stamp = events.find((e) => e.kind === 'stamp');
    expect((stamp?.at ?? 0) - (earned?.at ?? 0)).toBeGreaterThanOrEqual(560);
  });
  it('a run with no For S line and no cards ends on the stamp', () => {
    const { events } = resultsTimeline(resultRows(results()), { forS: false, cards: 0 });
    expect(events[events.length - 1]?.kind).toBe('stamp');
  });
});

describe('cheese count (P6-004)', () => {
  it('starts at 0, never goes down, and ends exactly on the target', () => {
    let last = -1;
    for (let t = 0; t <= 700; t += 20) {
      const v = countValue(35, t);
      expect(v).toBeGreaterThanOrEqual(last);
      last = v;
    }
    expect(countValue(35, 0)).toBe(0);
    expect(last).toBe(35);
    expect(countValue(0, 0)).toBe(0);
  });
});
