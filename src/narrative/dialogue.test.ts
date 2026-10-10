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

  it('a line filter skips refused lines at their boundary, never the line on screen (P2-116)', () => {
    const lines: string[] = [];
    const three: DialogueDef = { id: 'F', lines: [{ id: 'F1', speaker: 'a', text: 'One.', duration: 1 }, { id: 'F2', speaker: 'b', text: 'Two.', duration: 1 }, { id: 'F3', speaker: 'c', text: 'Three.', duration: 1 }] };
    let stale = false;
    const r = new DialogueRunner({ onLine: (l) => lines.push(l.speaker), onEnd: () => lines.push('end') });
    r.start(three, (l) => !(stale && l.id === 'F2'));
    expect(lines).toEqual(['a']);
    stale = true; // the objective moved on while line 1 is up: line 1 finishes, line 2 is skipped
    r.tick(0.5);
    expect(lines).toEqual(['a']);
    r.tick(1);
    expect(lines).toEqual(['a', 'c']);
    r.tick(2);
    expect(lines).toEqual(['a', 'c', 'end']);
    r.start(three, () => false);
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

  it('atLineEnd waits for the end of the line on screen, then replaces the rest (P2-116)', async () => {
    const { sys, shown } = rig();
    const a = sys.playDef({ id: 'A', lines: [{ speaker: 'x', text: 'a1', duration: 1 }, { speaker: 'x', text: 'a2', duration: 1 }] });
    registerDialogue({ id: 'TALK_t', lines: [{ speaker: 'y', text: 't1', duration: 0.5 }] });
    const t = sys.play('TALK_t', undefined, { atLineEnd: true });
    await Promise.resolve();
    await Promise.resolve();
    sys.tick(0.5);
    expect(sys.currentId).toBe('A'); // a1 is still being read
    for (let i = 0; i < 60; i++) sys.tick(1 / 60);
    expect(await a).toBe(true);
    expect(sys.currentId).toBe('TALK_t');
    expect(shown).toEqual(['a1', 't1']); // a2 never shows, a1 was never cut
    for (let i = 0; i < 120; i++) sys.tick(1 / 60);
    expect(await t).toBe(true);
  });

  it('a dialogue waiting at the line end takes over at the read time, without the gap after the line (P2-129)', async () => {
    const { sys } = rig();
    void sys.playDef({ id: 'A', lines: [{ speaker: 'x', text: 'a1', duration: 1 }, { speaker: 'x', text: 'a2', duration: 1 }] });
    registerDialogue({ id: 'NEXT_n', lines: [{ speaker: 'y', text: 'n1', duration: 1 }] });
    void sys.play('NEXT_n', undefined, { atLineEnd: true });
    await Promise.resolve();
    await Promise.resolve();
    sys.tick(0.98);
    expect(sys.currentId).toBe('A'); // a1 shows its full read time
    sys.tick(0.04);
    expect(sys.currentId).toBe('NEXT_n'); // and no LINE_GAP_SEC after it
  });

  it('P2-129: a question on screen keeps its answer before a takeover; the takeover follows the answer with no gap', async () => {
    const { sys, shown } = rig();
    const cone = {
      id: 'CONE',
      lines: [
        { speaker: 'haru', text: 'And the glow?', duration: 1 },
        { speaker: 'ginko', text: 'Bright means seen.', duration: 1 },
        { speaker: 'haru', text: 'Got it.', duration: 1 },
      ],
    };
    void sys.playDef(cone);
    registerDialogue({ id: 'SCRAPS_s', lines: [{ speaker: 'ginko', text: 'Chashu by the stove.', duration: 1 }] });
    void sys.play('SCRAPS_s', undefined, { atLineEnd: true });
    await Promise.resolve();
    await Promise.resolve();
    sys.tick(1.02);
    expect(sys.currentId).toBe('CONE'); // the answer plays: the question is not left hanging
    expect(shown).toEqual(['And the glow?', 'Bright means seen.']);
    sys.tick(1.02); // the answer's full read time, no gap after it
    expect(sys.currentId).toBe('SCRAPS_s');
    expect(shown).toEqual(['And the glow?', 'Bright means seen.', 'Chashu by the stove.']); // "Got it." is dropped
  });

  it('P2-129: a question the filter skips takes its answer with it', () => {
    const log: string[] = [];
    const r = new DialogueRunner({ onLine: (l) => log.push(l.text), onEnd: () => log.push('end') });
    const lines = [
      { speaker: 'ginko', text: 'See the cone?', duration: 1 },
      { speaker: 'haru', text: 'Yes.', duration: 1 },
      { speaker: 'ginko', text: 'And the glow?', duration: 1 },
      { speaker: 'haru', text: 'Bright means seen.', duration: 1 },
      { speaker: 'ginko', text: 'Go.', duration: 1 },
    ];
    r.start({ id: 'Q', lines }, (l) => l.text !== 'And the glow?');
    r.tick(1.4);
    expect(log).toEqual(['See the cone?', 'Yes.']);
    r.tick(1.4);
    expect(log).toEqual(['See the cone?', 'Yes.', 'Go.']); // never "Bright means seen." without its question
  });

  it('stillOk is asked after the data loads: false drops the dialogue before its first line (P2-116)', async () => {
    const { sys, shown } = rig();
    let ok = true;
    // M40.json is not loaded yet: its data arrives after this step, when the objective may be over.
    const p = sys.play('M40_open', undefined, { stillOk: () => ok });
    ok = false; // the objective ended in the same step
    expect(await p).toBe(true);
    expect(sys.active).toBe(false);
    expect(shown).toEqual([]);
  });

  it('a loaded dialogue starts in the same step, so stillOk is asked at once (P2-129)', () => {
    const { sys, shown } = rig();
    registerDialogue({ id: 'SYNC_s', lines: [{ speaker: 'x', text: 's1', duration: 1 }] });
    void sys.play('SYNC_s');
    expect(sys.currentId).toBe('SYNC_s');
    expect(shown).toEqual(['s1']);
  });

  it('endLine ends the line on screen with a short fade; the dialogue goes on with its next line (P2-116)', async () => {
    const shown: string[] = [];
    const fades: number[] = [];
    const sink: SubtitleSink = { show: (l) => shown.push(l.text), hide: () => shown.push('hide'), fadeOut: (ms) => fades.push(ms) };
    const sys2 = new DialogueSystem(new EventBus<GameEvents>(), new AudioBus({ urlFor: () => null, createSound: vi.fn(), context: () => null }), sink);
    const done = sys2.playDef({ id: 'I', lines: [{ id: 'I_1', speaker: 'g', text: 'go left', duration: 4 }, { id: 'I_2', speaker: 'h', text: 'ok', duration: 1 }] });
    sys2.tick(0.5);
    expect(sys2.currentLineId).toBe('I_1');
    expect(sys2.endLine()).toBe(true);
    expect(fades).toEqual([150]);
    for (let i = 0; i < 10; i++) sys2.tick(1 / 60); // just over 0.15 s
    expect(sys2.currentLineId).toBe('I_2');
    expect(shown).toEqual(['go left', 'ok']);
    for (let i = 0; i < 120; i++) sys2.tick(1 / 60);
    expect(await done).toBe(true);
    expect(sys2.endLine()).toBe(false);
  });

  it('respects the subtitles switch', () => {
    const { sys, shown } = rig();
    sys.subtitles = false;
    void sys.playDef({ id: 'S', lines: [{ speaker: 'x', text: 'quiet', duration: 1 }] });
    expect(shown).toEqual([]);
  });
});
