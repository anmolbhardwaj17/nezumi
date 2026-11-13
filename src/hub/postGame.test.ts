import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS } from '../actors/rat';
import { STORY_ORDER } from '../meta/progress';
import { defaultSave, emptyMissionRecord, type SaveData } from '../meta/save';
import { clanFor } from './clan';
import { briefingFor, continueTarget, denClanIds, denLook, ENDING_FLAG, missionSelectChapters } from './denHubLogic';

/** A save with every core mission done (M50 last) and the ceremony's flag, as the ending leaves it. */
function postGame(): SaveData {
  const s = defaultSave();
  for (const id of STORY_ORDER) s.missions[id] = { ...emptyMissionRecord(), completed: true };
  s.lastMission = 'M50';
  s.eventsSeen = [ENDING_FLAG, 'credits_seen'];
  s.rank = 'wakagashira';
  return s;
}

describe('the post game den (P6-040)', () => {
  it('Continue goes to the den, never a mission', () => {
    expect(continueTarget(postGame(), () => true)).toEqual({ kind: 'den' });
  });

  it('every core mission is in Mission select, by chapter, all five chapters', () => {
    const chapters = missionSelectChapters(postGame(), () => true);
    expect(chapters.map((c) => c.n)).toEqual([1, 2, 3, 4, 5]);
    expect(chapters.flatMap((c) => c.missions.map((m) => m.id))).toEqual([...STORY_ORDER]);
    expect(chapters.every((c) => c.done === c.total)).toBe(true);
  });

  it("Ginko's card has no new job and points at Mission select", () => {
    const b = briefingFor(postGame(), () => ({ firstObjective: null, built: true, ginkoLine: null }));
    expect(b.id).toBeNull();
    expect(b.summary).toContain('Mission select');
    expect(b.summary).not.toContain('nothing new tonight');
  });

  it('Tetsu is home as an elder without his haori; Ginko wears it; the raid is cleared', () => {
    const s = postGame();
    expect(denLook(s)).toEqual({ raided: false, tetsuHome: true, ginkoHaori: true });
    expect(denClanIds(s)).toContain('tetsu');
    const clan = clanFor(denClanIds(s), denLook(s));
    const tetsu = clan.find((c) => c.id === 'tetsu');
    const ginko = clan.find((c) => c.id === 'ginko');
    expect(tetsu?.cosmetics.some(([slot]) => slot === 'body')).toBe(false);
    expect(ginko?.cosmetics.some(([slot, make]) => slot === 'body' && make === COSMETIC_MAKERS.haoriGinko)).toBe(true);
    // P7-169: drawn as the elder (grizzled face, the stoop).
    expect(tetsu?.look).toBe('tetsu_elder');
  });

  it('before the ending Tetsu keeps his haori (the den of Chapters 1 to 4)', () => {
    const s = defaultSave();
    const clan = clanFor(denClanIds(s), denLook(s));
    expect(clan.find((c) => c.id === 'tetsu')?.cosmetics.some(([slot, make]) => slot === 'body' && make === COSMETIC_MAKERS.haori)).toBe(true);
    expect(clan.find((c) => c.id === 'tetsu')?.look).toBe('tetsu');
  });
});
