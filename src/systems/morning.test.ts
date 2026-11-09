import { describe, expect, it } from 'vitest';
import { crewFootCatch, CREW_FOOT } from '../actors/ai/combat';
import { MORNING_REGIONS, MORNING_SPECS, isMorningRegion, morningSpec } from './morning';

describe('morning after the typhoon (P6-038)', () => {
  it('covers the arcade and the rooftops, only', () => {
    expect([...MORNING_REGIONS]).toEqual(['shotengai', 'rooftops']);
    expect(isMorningRegion('den')).toBe(false);
    expect(morningSpec('den')).toBeNull();
  });

  it('every crew man is a calm crew on a route of more than one point', () => {
    const crew = MORNING_SPECS.shotengai.humans;
    expect(crew.map((h) => h.archetype).sort()).toEqual(['shopkeeper', 'sweeper']);
    for (const h of crew) {
      expect(h.crew).toBe(true);
      expect(h.route?.length ?? 0).toBeGreaterThanOrEqual(2);
    }
    expect(MORNING_SPECS.rooftops.humans).toHaveLength(0);
  });

  it('has the three cameo spots the M50 script stages', () => {
    const ids = [...MORNING_SPECS.shotengai.cameos, ...MORNING_SPECS.rooftops.cameos].map((c) => c.id).sort();
    expect(ids).toEqual(['denki', 'karasu', 'kobu']);
  });

  it('a crew man catches only a rat that runs into his feet', () => {
    const feet: [number, number, number] = [0, 0, 0];
    expect(crewFootCatch({ feet, rat: [0.2, 0, 0], movement: 'sprint', hidden: false })).toBe(true);
    expect(crewFootCatch({ feet, rat: [0.2, 0, 0], movement: 'walk', hidden: false })).toBe(true);
    expect(crewFootCatch({ feet, rat: [0.2, 0, 0], movement: 'sneak', hidden: false })).toBe(false);
    expect(crewFootCatch({ feet, rat: [0.2, 0, 0], movement: 'still', hidden: false })).toBe(false);
    expect(crewFootCatch({ feet, rat: [CREW_FOOT.reach + 0.05, 0, 0], movement: 'sprint', hidden: false })).toBe(false);
    expect(crewFootCatch({ feet, rat: [0.1, 0.3, 0], movement: 'sprint', hidden: false })).toBe(false);
    expect(crewFootCatch({ feet, rat: [0.1, 0, 0], movement: 'sprint', hidden: true })).toBe(false);
  });
});
