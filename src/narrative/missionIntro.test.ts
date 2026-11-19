import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { parseCutscene, validateCutscene } from './cutscene';
import { inlineLinesOf, introIdOf, introSeenKey, missionIntroDue } from './missionIntro';

const fresh = { eventsSeen: [] as string[], missions: {} as Record<string, unknown>, lastMission: null as string | null };

describe('mission intro rules (P7-354)', () => {
  it('names the intro and its seen key', () => {
    expect(introIdOf('M01')).toBe('M01_intro');
    expect(introSeenKey('M01')).toBe('intro_M01');
  });

  it('is due on a first story start only', () => {
    expect(missionIntroDue('M02', fresh, { hasFile: true })).toBe(true);
    expect(missionIntroDue('M02', fresh, { hasFile: false })).toBe(false);
    // Seen, a checkpoint start, a mission with a record (played or done), the mission last begun (a Continue or a retry).
    expect(missionIntroDue('M02', { ...fresh, eventsSeen: ['intro_M02'] }, { hasFile: true })).toBe(false);
    expect(missionIntroDue('M02', fresh, { hasFile: true, checkpoint: 1 })).toBe(false);
    expect(missionIntroDue('M02', { ...fresh, missions: { M02: { completed: true } } }, { hasFile: true })).toBe(false);
    expect(missionIntroDue('M02', { ...fresh, lastMission: 'M02' }, { hasFile: true })).toBe(false);
    // Another mission's record or seen key does not count.
    expect(missionIntroDue('M02', { eventsSeen: ['intro_M01'], missions: { M01: {} }, lastMission: 'M01' }, { hasFile: true })).toBe(true);
  });

  it('reads inline lines: the id is the voice id, the direction a note, broken rows left out', () => {
    const lines = inlineLinesOf({ lines: [{ id: 'vo_M01_intro_010', speaker: 'tetsu', text: 'That one.', direction: 'slow' }, { id: 3 }, { id: 'M01_x', speaker: 'ginko', text: 'Hm.' }] });
    expect(lines).toEqual([
      { id: 'vo_M01_intro_010', speaker: 'tetsu', text: 'That one.', voice: 'vo_M01_intro_010', note: 'slow' },
      { id: 'M01_x', speaker: 'ginko', text: 'Hm.', voice: 'vo_M01_x' },
    ]);
    expect(inlineLinesOf(null)).toEqual([]);
    // P7-362: a line's planned seconds (its voice plus a tail) pass through; a bad one is left out.
    expect(inlineLinesOf({ lines: [{ id: 'vo_M01_intro_010', speaker: 'tetsu', text: 'That one.', duration: 3.57 }, { id: 'vo_x', speaker: 'ginko', text: 'Hm.', duration: -1 }] }).map((l) => l.duration)).toEqual([3.57, undefined]);
  });
});

describe('every mission intro file (P7-354)', () => {
  const dir = 'src/data/cutscenes';
  const files = readdirSync(dir).filter((f) => /^M\d\d_intro\.json$/.test(f));

  it('there is one for each written intro', () => {
    expect(files.length).toBeGreaterThanOrEqual(30);
  });

  it.each(files)('%s parses, validates, and every shot line is an inline line with a voice file', (f) => {
    const raw = JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as unknown;
    const def = parseCutscene(raw);
    expect(def).not.toBeNull();
    if (!def) return;
    expect(validateCutscene(def)).toEqual([]);
    expect(def.id).toBe(f.replace('.json', ''));
    const lines = new Map(inlineLinesOf(raw).map((l) => [l.id, l]));
    const used = def.shots.flatMap((s) => s.lines ?? []);
    for (const id of used) expect(lines.has(id), `${f}: ${id}`).toBe(true);
    // Every inline line is said in some shot, and its voice file is in the game.
    for (const l of lines.values()) {
      expect(used, `${f}: ${l.id} is in no shot`).toContain(l.id);
      expect(existsSync(`public/assets/audio/voice/${l.voice}.mp3`), `${f}: ${l.voice}.mp3`).toBe(true);
    }
    // A short scene: the shots' planned length (the lines can stretch them a little).
    const planned = def.shots.reduce((n, s) => n + (s.duration ?? 3), 0);
    expect(planned, f).toBeGreaterThanOrEqual(8);
    expect(planned, f).toBeLessThanOrEqual(30);
  });
});
