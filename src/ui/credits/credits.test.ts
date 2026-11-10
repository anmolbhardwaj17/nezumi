import { describe, expect, it } from 'vitest';
import creditsJson from '../../data/credits.json';
import { isKnownWord } from '../../world/signage/words';
import { assetRows, buildCredits, trackTitle, validateCredits, type CreditsData } from './credits';

const data = creditsJson as unknown as CreditsData;

describe('credits.json schema (P6-040)', () => {
  it('passes the schema', () => {
    expect(validateCredits(creditsJson)).toEqual([]);
  });

  it('opens on the title, names Anmol, lists the cast, the libraries with their licenses and a thank you; no AI tool line', () => {
    expect(data.sections[0]?.id).toBe('title');
    expect(JSON.stringify(data.sections[0])).toContain('Anmol');
    const cast = data.sections.find((s) => s.kind === 'cast');
    expect(cast?.entries?.map((e) => e.character)).toEqual(expect.arrayContaining(['haru', 'tetsu', 'ginko', 'miso', 'denki', 'kobu', 'karasu', 'gonzo', 'shiro']));
    const libs = data.sections.find((s) => s.id === 'libraries');
    expect(libs?.entries?.every((e) => !!e.license)).toBe(true);
    expect(data.sections.map((s) => s.source).filter(Boolean)).toEqual(['music', 'sfx_voice']);
    expect(JSON.stringify(data.sections)).not.toMatch(/\b(AI|Claude|ChatGPT|ElevenLabs|OpenAI|Anthropic)\b/);
  });

  it('refuses a broken file', () => {
    expect(validateCredits(null)).toEqual(['credits: not an object']);
    expect(validateCredits({ version: 1, sections: [] })).toContain('credits: no sections');
    const bad = { version: 2, sections: [{ id: 'a', kind: 'roll', heading: 'A', entries: [{ role: 'x' }] }, { id: 'a', kind: 'cast', heading: 'B', entries: [{ name: 'n' }] }, { id: 'c', kind: 'assets', heading: 'C', source: 'pictures' }, { id: 'd', kind: 'film', heading: '' }] };
    const p = validateCredits(bad).join('\n');
    expect(p).toContain('version 2');
    expect(p).toContain('section 0 (a) entry 0: needs text, or a role and a name');
    expect(p).toContain('section 1 (a): duplicate id');
    expect(p).toContain('a cast entry needs character, name and role');
    expect(p).toContain('an assets section needs a source');
    expect(p).toContain('kind film is not one of');
    expect(p).toContain('section 3 (d): no heading');
  });
});

describe('the credits rows (P6-040)', () => {
  it('leaves an asset section out while nothing is delivered and keeps only signage Japanese', () => {
    const blocks = buildCredits(data, [], isKnownWord);
    expect(blocks.map((b) => b.id)).toEqual(['title', 'cast', 'libraries', 'thanks']);
    expect(blocks[0]?.title).toBe(true);
    expect(blocks[0]?.ja).toBe('鼠');
    const cast = blocks.find((b) => b.id === 'cast');
    for (const r of cast?.rows ?? []) if (r.ja) expect(isKnownWord(r.ja)).toBe(true);
    expect(cast?.rows.find((r) => r.name === 'Gonzo')?.ja).toBe('権三');
    expect(cast?.rows.find((r) => r.name === 'Haru')?.ja).toBeUndefined();
    expect(blocks.find((b) => b.id === 'libraries')?.rows[0]).toEqual({ role: 'Three.js', name: '3D rendering (MIT)' });
  });

  it('fills the music and sound sections from the delivered audio of the manifest', () => {
    const audio = [
      { id: 'mus_oath_feast_warm', type: 'music' },
      { id: 'mus_ending', type: 'music' },
      { id: 'sfx_bowl_clink_toast', type: 'sfx' },
      { id: 'sfx_haori_cloth_pass', type: 'sfx' },
      { id: 'vo_M50_160', type: 'voice' },
    ];
    expect(assetRows('music', audio)).toEqual([
      { role: 'Ending', name: 'Anmol' },
      { role: 'Oath Feast Warm', name: 'Anmol' },
    ]);
    expect(assetRows('sfx_voice', audio)).toEqual([
      { role: 'Sound effects (2)', name: 'Anmol' },
      { role: 'Voice lines (1)', name: 'Anmol' },
    ]);
    expect(buildCredits(data, audio, isKnownWord).map((b) => b.id)).toEqual(['title', 'cast', 'music', 'sound', 'libraries', 'thanks']);
    expect(trackTitle('mus_ch5_finale_sting')).toBe('Ch5 Finale Sting');
  });
});
