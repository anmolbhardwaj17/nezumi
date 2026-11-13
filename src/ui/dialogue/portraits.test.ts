import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { defsFromFile } from '../../narrative/dialogueData';
import { isFullBodyPortrait, LINE_PORTRAITS, portraitIdFor, portraitUrlFor, setPortraitVariants } from './portraits';

const ROOT = path.resolve(__dirname, '../../..');
const m50File: unknown = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/dialogue/M50.json'), 'utf8'));
const DIALOGUE_DIR = path.join(ROOT, 'src/data/dialogue');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/manifest.json'), 'utf8')) as { images: Record<string, { path: string }> };

/** The URL lookup the game uses (`AssetRegistry.getImageUrl`): the manifest path, or null when the file is not delivered. */
const imageUrl = (id: string): string | null => manifest.images[id]?.path ?? null;

/** Every speaker named in src/data/dialogue (dialogue lines and barks). */
function allSpeakers(): string[] {
  const out = new Set<string>();
  for (const f of fs.readdirSync(DIALOGUE_DIR).filter((n) => n.endsWith('.json'))) {
    const d = JSON.parse(fs.readFileSync(path.join(DIALOGUE_DIR, f), 'utf8')) as {
      dialogues?: Record<string, { lines?: Array<{ speaker?: string }> }>;
      barks?: Array<{ speaker?: string }>;
    };
    for (const dl of Object.values(d.dialogues ?? {})) for (const l of dl.lines ?? []) if (l.speaker) out.add(l.speaker);
    for (const b of d.barks ?? []) if (b.speaker) out.add(b.speaker);
  }
  return [...out].sort();
}

describe('speaker portraits (P2-116)', () => {
  const speakers = allSpeakers();

  it('finds the speakers', () => {
    expect(speakers.length).toBeGreaterThan(20);
    expect(speakers).toContain('night_cook');
  });

  it('maps every speaker to an existing portrait file or to none', () => {
    const bad: string[] = [];
    for (const s of speakers) {
      const url = portraitUrlFor(s, imageUrl);
      if (url === null) continue;
      if (!fs.existsSync(path.join(ROOT, 'public', url))) bad.push(`${s} -> ${url} (no file)`);
    }
    expect(bad).toEqual([]);
  });

  it('never leaves a delivered portrait unused by the speaker it belongs to', () => {
    // A file portrait_<x> or portrait_human_<x> whose <x> speaks in a dialogue file must be what that speaker shows.
    const missed: string[] = [];
    for (const id of Object.keys(manifest.images).filter((k) => k.startsWith('portrait_'))) {
      const who = id.replace(/^portrait_(human_)?/, '');
      if (!speakers.includes(who)) continue;
      if (portraitIdFor(who) !== id) missed.push(`${who} shows ${portraitIdFor(who)}, not ${id}`);
    }
    expect(missed).toEqual([]);
  });

  it('gives the humans their painted portraits', () => {
    expect(portraitUrlFor('night_cook', imageUrl)).toBe('assets/portraits/portrait_human_night_cook.webp');
    setPortraitVariants({ tetsu: 'portrait_tetsu_caged', nobody: 'portrait_not_there' });
    expect(portraitIdFor('tetsu')).toBe('portrait_tetsu_caged');
    expect(portraitIdFor('nobody')).toBe(null);
    setPortraitVariants(null);
    expect(portraitIdFor('tetsu')).toBe('portrait_tetsu');
    expect(portraitIdFor('officer')).toBe('portrait_human_officer');
    expect(portraitIdFor('officer_bike')).toBe('portrait_human_officer');
    expect(portraitIdFor('drunk')).toBe('portrait_human_drunk_salaryman');
    expect(portraitIdFor('maintenance_worker')).toBe('portrait_human_maintenance');
    expect(portraitIdFor('ginko')).toBe('portrait_ginko');
    expect(portraitIdFor('haru')).toBe('portrait_haru');
  });

  it('crops only the full body human portraits to the head', () => {
    expect(isFullBodyPortrait('assets/portraits/portrait_human_night_cook.webp')).toBe(true);
    expect(isFullBodyPortrait('/assets/portraits/portrait_ginko.webp')).toBe(false);
    expect(isFullBodyPortrait('assets/portraits/portrait_haru.webp?v=2')).toBe(false);
  });

  it('has no portrait for a speaker with no art (the box is hidden, never a letter)', () => {
    expect(portraitIdFor('crowd')).toBeNull();
    expect(portraitIdFor('pup')).toBeNull();
    expect(portraitUrlFor('pup', imageUrl)).toBeNull();
  });

  it('P7-215: the ceremony lines of M50 show the oyabun and wakagashira portraits, the run keeps the usual ones', () => {
    expect(portraitIdFor('ginko', 'M50_250')).toBe('portrait_ginko_oyabun');
    expect(portraitIdFor('haru', 'M50_280')).toBe('portrait_haru_wakagashira');
    expect(portraitIdFor('ginko', 'M50_350')).toBe('portrait_ginko');
    expect(portraitIdFor('haru')).toBe('portrait_haru');
    // Each listed line is in M50's dialogue file, said by the speaker its portrait belongs to.
    const lines = new Map<string, string>();
    for (const d of defsFromFile(m50File)) for (const l of d.lines) if (l.id) lines.set(l.id, l.speaker);
    for (const [lineId, img] of Object.entries(LINE_PORTRAITS)) expect(lines.get(lineId), lineId).toBe(img === 'portrait_ginko_oyabun' ? 'ginko' : 'haru');
  });
});
