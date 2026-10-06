import { describe, expect, it, vi } from 'vitest';
import { AudioBus } from '../audio/audioBus';
import { EventBus, type GameEvents } from '../core/events';
import { DialogueRunner, LINE_GAP_SEC, lineSeconds, type DialogueDef } from './dialogue';
import { defsFromFile, dialogueFileFor, loadDialogue, registerDialogue } from './dialogueData';
import { DialogueSystem, type SubtitleSink } from './dialogueSystem';

const def: DialogueDef = {
  id: 'X_a',
  lines: [
    { speaker: 'ginko', text: 'Short.', duration: 1 },
    { speaker: 'haru', text: 'Second line, with a few more words in it.', voice: 'vo_X_002' },
  ],
};

describe('DialogueRunner', () => {
  it('plays lines in order on a timeline and ends', () => {
    const log: string[] = [];
    const r = new DialogueRunner({ onLine: (l, i, n) => log.push(`${i + 1}/${n} ${l.speaker}`), onEnd: (id) => log.push(`end ${id}`) });
    r.start(def);
    expect(log).toEqual(['1/2 ginko']);
    r.tick(1 + LINE_GAP_SEC - 0.01);
    expect(log).toHaveLength(1);
    r.tick(0.02);
    expect(log).toEqual(['1/2 ginko', '2/2 haru']);
    r.tick(lineSeconds(def.lines[1]!) + LINE_GAP_SEC + 0.01);
    expect(log.at(-1)).toBe('end X_a');
    expect(r.active).toBe(false);
  });

  it('estimates line time from the text when there is no duration and no voice file', () => {
    expect(lineSeconds(def.lines[0]!)).toBe(1);
    expect(lineSeconds(def.lines[1]!)).toBeGreaterThan(2);
  });

  it('uses the voice file length when it is known', () => {
    const lines: string[] = [];
    const r = new DialogueRunner({ onLine: (l) => lines.push(l.speaker), onEnd: () => lines.push('end') });
    r.start(def);
    r.skip();
    r.setVoiceDuration(6);
    r.tick(5.9);
    expect(r.active).toBe(true);
    r.tick(0.5);
    expect(lines.at(-1)).toBe('end');
  });

  it('skip jumps ahead and an empty dialogue ends at once', () => {
    const lines: string[] = [];
    const r = new DialogueRunner({ onLine: (l) => lines.push(l.speaker), onEnd: () => lines.push('end') });
    r.start(def);
    r.skip();
    r.skip();
    expect(lines).toEqual(['ginko', 'haru', 'end']);
    r.start({ id: 'E', lines: [] });
    expect(lines.at(-1)).toBe('end');
    expect(() => r.skip()).not.toThrow();
  });
});

describe('dialogue data', () => {
  it('finds the mission file from the id', () => {
    expect(dialogueFileFor('M07_intro')).toBe('M07');
    expect(dialogueFileFor('TEST_chat')).toBe('TEST');
  });
  it('ignores malformed entries', () => {
    expect(defsFromFile(null)).toEqual([]);
    expect(defsFromFile({ dialogues: { a: { lines: [{ speaker: 'x', text: 'ok' }, { speaker: 3 }] }, b: 5 } })).toEqual([{ id: 'a', lines: [{ speaker: 'x', text: 'ok' }] }]);
  });
  it('loads the bundled TEST dialogue, and returns null for an unknown id', async () => {
    const d = await loadDialogue('TEST_chat');
    expect(d?.lines.length).toBe(3);
    expect(await loadDialogue('NOPE_x')).toBeNull();
    expect(await loadDialogue('TEST_missing')).toBeNull();
  });
});

describe('DialogueSystem', () => {
  function rig(): { sys: DialogueSystem; shown: string[]; bus: EventBus<GameEvents>; audio: AudioBus; fetches: number } {
    const bus = new EventBus<GameEvents>();
    const create = vi.fn();
    const audio = new AudioBus({ urlFor: () => null, createSound: create, context: () => null });
    const shown: string[] = [];
    const sink: SubtitleSink = { show: (l) => shown.push(l.text), hide: () => shown.push('hide') };
    return { sys: new DialogueSystem(bus, audio, sink), shown, bus, audio, fetches: 0 };
  }

  it('shows every subtitle when the voice files are missing and asks for no file', async () => {
    const { sys, shown, audio } = rig();
    const done = sys.playDef({ id: 'V', lines: [{ speaker: 'ginko', text: 'one', voice: 'vo_missing_1', duration: 0.5 }, { speaker: 'haru', text: 'two', voice: 'vo_missing_2', duration: 0.5 }] });
    for (let i = 0; i < 400; i++) sys.tick(1 / 60);
    expect(await done).toBe(true);
    expect(shown).toEqual(['one', 'two', 'hide']);
    expect(audio.stats.voiceMissing).toBe(2);
  });

  it('play() resolves false for an unknown dialogue instead of throwing', async () => {
    const { sys } = rig();
    expect(await sys.play('NOPE_nothing')).toBe(false);
  });

  it('emits dialogue events and a registered dialogue plays', async () => {
    const { sys, bus } = rig();
    const seen: string[] = [];
    bus.on('dialogue:line', (e) => seen.push(e.text));
    bus.on('dialogue:end', (e) => seen.push(`end ${e.id}`));
    registerDialogue({ id: 'REG_one', lines: [{ speaker: 'tetsu', text: 'hello', duration: 0.1 }] });
    const p = sys.play('REG_one');
    await Promise.resolve();
    await Promise.resolve();
    for (let i = 0; i < 120; i++) sys.tick(1 / 60);
    expect(await p).toBe(true);
    expect(seen).toEqual(['hello', 'end REG_one']);
  });

  it('a new dialogue replaces a running one and stop() hides the box', async () => {
    const { sys, shown } = rig();
    const a = sys.playDef({ id: 'A', lines: [{ speaker: 'x', text: 'a', duration: 5 }] });
    void sys.playDef({ id: 'B', lines: [{ speaker: 'x', text: 'b', duration: 5 }] });
    expect(await a).toBe(true);
    expect(sys.currentId).toBe('B');
    sys.stop();
    expect(sys.active).toBe(false);
    expect(shown.at(-1)).toBe('hide');
  });

  it('respects the subtitles switch', () => {
    const { sys, shown } = rig();
    sys.subtitles = false;
    void sys.playDef({ id: 'S', lines: [{ speaker: 'x', text: 'quiet', duration: 1 }] });
    expect(shown).toEqual([]);
  });
});
