import { describe, expect, it } from 'vitest';
import { VoiceWindow, preloadMissionVoices, voiceOrderOf, MISSION_VOICE_FIRST, MISSION_VOICE_AHEAD } from './voicePreload';

const file = {
  mission: 'MX',
  dialogues: {
    MX_a: { lines: [{ id: 'MX_1', speaker: 'haru', text: 'a', voice: 'vo_MX_1' }, { id: 'MX_2', speaker: 'ginko', text: 'b', voice: 'vo_MX_2' }] },
    MX_b: { lines: [{ id: 'MX_3', speaker: 'haru', text: 'c' }, ...Array.from({ length: 30 }, (_, i) => ({ id: `MX_${10 + i}`, speaker: 'haru', text: 'x', voice: `vo_MX_${10 + i}` }))] },
  },
};

describe('voice preload', () => {
  it('orders voices in file order and skips unvoiced lines', () => {
    const o = voiceOrderOf(file);
    expect(o.ids.slice(0, 3)).toEqual(['vo_MX_1', 'vo_MX_2', 'vo_MX_10']);
    expect(o.at.get('MX_10')).toBe(2);
    expect(o.at.has('MX_3')).toBe(false);
  });

  it('waits for the first clips, then rolls a window ahead of each line', async () => {
    const asked: string[][] = [];
    const w = await preloadMissionVoices({
      mission: 'MX',
      loadFile: async () => file,
      preload: async (ids) => {
        asked.push(ids);
        return ids.length;
      },
    });
    expect(asked[0]).toHaveLength(MISSION_VOICE_FIRST);
    w.advance('MX_1');
    expect(asked[1]).toHaveLength(MISSION_VOICE_AHEAD);
    expect(asked[1]?.[0]).toBe('vo_MX_2');
    const n = asked.length;
    w.advance('bark_unknown');
    expect(asked).toHaveLength(n);
  });

  it('survives a missing file', async () => {
    const w = await preloadMissionVoices({ mission: 'NOPE', loadFile: async () => null, preload: async () => 0 });
    expect(() => w.advance('x')).not.toThrow();
    expect(new VoiceWindow({ ids: [], at: new Map() }, () => undefined)).toBeTruthy();
  });
});
