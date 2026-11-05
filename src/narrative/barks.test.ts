import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import type { DialogueDef } from './dialogue';
import { BARK_STATES, BarkSystem, CROW_BARK_GAP, ESCORT_FALLBACK_BARKS, FALLBACK_BARKS, barkChapterOf, barkId, barkIdsFor, barkStateFor, crowBarkState, escortBarkId, escortBarkTakeIds, rotateTake } from './barks';
import m41 from '../data/dialogue/M41.json';
import { ESCORT_BARKS } from '../actors/ai/follower';
import ch3 from '../data/dialogue/CH3.json';
import ch2 from '../data/dialogue/CH2.json';
import m07 from '../data/dialogue/M07.json';
import { defsFromFile } from './dialogueData';
import { DialogueQueue, type QueuePlayer } from './queue';
import ch1 from '../data/dialogue/CH1.json';

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const rig = (known: DialogueDef[] = [], chapter?: () => number | null) => {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const registered = new Map<string, DialogueDef>(known.map((d) => [d.id, d]));
  const player: QueuePlayer = {
    active: false,
    play: async (id) => {
      played.push(id);
      return registered.has(id);
    },
  };
  const queue = new DialogueQueue(player);
  const barks = new BarkSystem(bus, queue, { load: async (id) => registered.get(id) ?? null, register: (d) => void registered.set(d.id, d), ...(chapter ? { chapter } : {}) });
  const emit = (from: string, to: string, reason: string, archetype = 'night_cook'): void => bus.emit('ai:state', { id: 'cook', from, to, reason, archetype });
  return { bus, barks, queue, played, registered, emit };
};

describe('bark mapping', () => {
  it('maps state changes to the five bark states', () => {
    expect(barkStateFor({ from: 'patrol', to: 'suspicious', reason: 'seen' })).toBe('suspicious');
    expect(barkStateFor({ from: 'suspicious', to: 'investigate', reason: 'escalated' })).toBeNull();
    expect(barkStateFor({ from: 'patrol', to: 'investigate', reason: 'heard' })).toBe('investigating');
    expect(barkStateFor({ from: 'investigate', to: 'alert', reason: 'spotted' })).toBe('alert');
    expect(barkStateFor({ from: 'search', to: 'alert', reason: 'spotted' })).toBeNull();
    expect(barkStateFor({ from: 'alert', to: 'search', reason: 'lost' })).toBe('lost');
    expect(barkStateFor({ from: 'return', to: 'patrol', reason: 'resumed' })).toBe('back_to_work');
    expect(barkStateFor({ from: 'investigate', to: 'return', reason: 'searched' })).toBeNull();
  });

  it('every CH1 archetype has a line for every bark state in the writer file', () => {
    const ids = new Set(defsFromFile(ch1).map((d) => d.id));
    for (const a of ['night_cook', 'officer', 'officer_bike', 'sweeper', 'shopkeeper', 'jogger']) for (const s of BARK_STATES) expect(ids.has(barkId(a, s))).toBe(true);
  });
});

describe('BarkSystem', () => {
  it("P5-019: a guard with a bark chapter speaks from that chapter's bank whatever the mission (the koban's officers: CH2)", async () => {
    const r = rig([{ id: 'CH2_bark_officer_shift_alert', lines: [{ speaker: 'officer_shift', text: 'Oi!' }] }], () => 4);
    r.bus.emit('ai:state', { id: 'off_hall_a', from: 'investigate', to: 'alert', reason: 'spotted', archetype: 'officer_shift', barkChapter: 2 });
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['CH2_bark_officer_shift_alert']);
    expect(r.barks.requested).toEqual(['CH2_bark_officer_shift_alert']);
    expect(r.barks.fallbacks).toEqual([]);
  });

  it('plays the CH1 line for a state change', async () => {
    const r = rig([{ id: 'CH1_bark_night_cook_alert', lines: [{ speaker: 'night_cook', text: 'Nezumi da!' }] }]);
    r.emit('investigate', 'alert', 'spotted');
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['CH1_bark_night_cook_alert']);
    expect(r.barks.fallbacks).toEqual([]);
  });

  it('falls back to a built in line when the file has none', async () => {
    const r = rig();
    r.emit('patrol', 'suspicious', 'seen', 'mori');
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['CH1_bark_mori_suspicious']);
    expect(r.barks.fallbacks).toEqual(['CH1_bark_mori_suspicious']);
    expect(r.registered.get('CH1_bark_mori_suspicious')?.lines[0]?.text).toBe(FALLBACK_BARKS.suspicious.text);
  });

  it('over a story line the alert shout waits its turn and the other barks are dropped', async () => {
    const r = rig();
    r.queue.say('M01_beat1');
    r.emit('patrol', 'suspicious', 'seen');
    r.emit('investigate', 'alert', 'spotted');
    await tick();
    await tick();
    expect(r.queue.waiting).toEqual(['M01_beat1', 'CH1_bark_night_cook_alert']);
  });

  it('the suspicious bark is not lost to a bark still on screen, and the alert shout cuts it', async () => {
    const r = rig();
    r.emit('return', 'patrol', 'resumed');
    await tick();
    r.barks.step();
    await tick();
    r.emit('patrol', 'suspicious', 'seen');
    await tick();
    expect(r.queue.waiting).toEqual(['CH1_bark_night_cook_suspicious']);
    r.barks.step();
    await tick();
    r.emit('investigate', 'alert', 'spotted');
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['CH1_bark_night_cook_back_to_work', 'CH1_bark_night_cook_suspicious', 'CH1_bark_night_cook_alert']);
  });

  it('back to work never cuts another speaker, but still replaces the same guard (P6-053)', async () => {
    const bus = new EventBus<GameEvents>();
    const played: string[] = [];
    const known = new Map<string, DialogueDef>(defsFromFile(ch1).map((d) => [d.id, d]));
    const player: QueuePlayer & { currentId: string | null } = {
      active: false,
      currentId: null,
      play(id) {
        played.push(id);
        this.currentId = id;
        return new Promise<boolean>(() => {});
      },
    };
    const queue = new DialogueQueue(player);
    const barks = new BarkSystem(bus, queue, { load: async (id) => known.get(id) ?? null, register: (d) => void known.set(d.id, d) });
    const cook = (from: string, to: string, reason: string): void => bus.emit('ai:state', { id: 'cook', from, to, reason, archetype: 'night_cook' });
    const start = async (): Promise<void> => {
      await tick();
      barks.step();
      await tick();
    };
    bus.emit('escort:bark', { id: 'haru', who: 'haru', state: 'near_miss', prefix: 'HARU' });
    await start();
    expect(played).toEqual(['HARU_bark_haru_near_miss']);
    cook('return', 'patrol', 'resumed');
    await start();
    expect(played).toEqual(['HARU_bark_haru_near_miss']);
    // A state that tells the player something still cuts it.
    cook('patrol', 'alert', 'spotted');
    await start();
    expect(played.at(-1)).toBe('CH1_bark_night_cook_alert');
    cook('return', 'patrol', 'resumed');
    await start();
    expect(played.at(-1)).toBe('CH1_bark_night_cook_back_to_work');
  });

  it('a bark never cuts a running dialogue', async () => {
    const r = rig();
    r.queue.say('M01_beat1');
    r.emit('patrol', 'suspicious', 'seen');
    await tick();
    expect(r.queue.waiting).toEqual(['M01_beat1']);
  });
});

describe('escort barks (P2-029)', () => {
  it('plays the M07 Kobu line for an escort bark, and a fallback for a state the file lacks', async () => {
    const r = rig(defsFromFile(m07));
    r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state: 'freeze', prefix: 'M07' });
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['M07_bark_kobu_freeze']);
    expect(r.barks.fallbacks).toEqual([]);
    r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state: 'follow', prefix: 'M99' });
    await tick();
    expect(r.barks.fallbacks).toEqual(['M99_bark_kobu_follow']);
    expect(r.registered.get('M99_bark_kobu_follow')?.lines[0]?.text).toBe(ESCORT_FALLBACK_BARKS['follow']);
  });

  it('P6-043: the numbered takes rotate in file order, one step per bark said', async () => {
    expect(escortBarkTakeIds('M41_bark_kobu_rain')).toEqual(['M41_bark_kobu_rain', 'M41_bark_kobu_rain_2', 'M41_bark_kobu_rain_3', 'M41_bark_kobu_rain_4']);
    expect(rotateTake(['a', 'b', 'c'], 0)).toBe('a');
    expect(rotateTake(['a', 'b', 'c'], 4)).toBe('b');
    expect(rotateTake([], 2)).toBeNull();
    const r = rig(defsFromFile(m41));
    const say = async (state: string): Promise<void> => {
      r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state, prefix: 'M41' });
      await tick();
      r.barks.step();
      await tick();
    };
    for (let i = 0; i < 4; i++) await say('rain');
    await say('happy');
    expect(r.played).toEqual(['M41_bark_kobu_rain', 'M41_bark_kobu_rain_2', 'M41_bark_kobu_rain_3', 'M41_bark_kobu_rain', 'M41_bark_kobu_happy']);
    expect(r.barks.fallbacks).toEqual([]);
  });

  it('P6-043: a bark dropped under a story line says the same take next time', async () => {
    const r = rig([...defsFromFile(m41), { id: 'M41_story', lines: [{ speaker: 'ginko', text: 'x' }] }]);
    r.queue.say('M41_story');
    r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state: 'freeze', prefix: 'M41' });
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['M41_story']);
    r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state: 'freeze', prefix: 'M41' });
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['M41_story', 'M41_bark_kobu_freeze']);
  });

  it('P6-043: escort barks reach the queue in the order raised (caught up raised on the happy bark replaces it)', async () => {
    const r = rig(defsFromFile(m41));
    r.bus.on('escort:bark', (e) => {
      if (e.state === 'happy') r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state: 'caught_up', prefix: 'M41' });
    });
    r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state: 'happy', prefix: 'M41' });
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['M41_bark_kobu_caught_up']);
  });

  it("P6-043: M07's single takes still play each time (no numbered takes)", async () => {
    const r = rig(defsFromFile(m07));
    for (let i = 0; i < 3; i++) {
      r.bus.emit('escort:bark', { id: 'kobu', who: 'kobu', state: 'freeze', prefix: 'M07' });
      await tick();
      r.barks.step();
      await tick();
    }
    expect(r.played).toEqual(['M07_bark_kobu_freeze', 'M07_bark_kobu_freeze', 'M07_bark_kobu_freeze']);
  });

  it('P6-043: the M41 file has a Kobu bark for every escort state, and its takes are numbered from 2 with no gap', () => {
    const ids = new Set(defsFromFile(m41).map((d) => d.id));
    for (const s of ESCORT_BARKS) expect(ids.has(escortBarkId('M41', 'kobu', s)), s).toBe(true);
    for (const id of ids) {
      const m = /^(M41_bark_kobu_[a-z_]+?)_(\d+)$/.exec(id);
      if (!m) continue;
      const n = Number(m[2]);
      expect(ids.has(n === 2 ? (m[1] as string) : `${m[1]}_${n - 1}`), id).toBe(true);
      expect(n).toBeLessThanOrEqual(escortBarkTakeIds('x').length);
    }
  });

  it('the M07 file has a Kobu bark for every escort state the follower says', () => {
    const ids = new Set(defsFromFile(m07).map((d) => d.id));
    for (const s of ['follow', 'freeze', 'left_behind', 'spotted', 'stuck', 'happy']) expect(ids.has(escortBarkId('M07', 'kobu', s))).toBe(true);
  });
});

describe('P3-001 chapter aware bark ids', () => {
  it('a Chapter 2 mission resolves CH2_ bark ids (missions.json chapter)', () => {
    expect(barkChapterOf('M11')).toBe(2);
    expect(barkChapterOf('M17')).toBe(2);
    expect(barkId('staff', 'alert', barkChapterOf('M11'))).toBe('CH2_bark_staff_alert');
    expect(barkId('night_cook', 'lost', barkChapterOf('M23'))).toBe('CH3_bark_night_cook_lost');
    const ids = new Set(defsFromFile(ch2).map((d) => d.id));
    for (const s of BARK_STATES) expect(ids.has(barkId('staff', s, barkChapterOf('M11')))).toBe(true);
  });

  it('Chapter 1 and non story ids keep CH1_ ids', () => {
    expect(barkChapterOf('M01')).toBe(1);
    expect(barkChapterOf('M10')).toBe(1);
    for (const id of ['LAB', 'TEST', null, undefined, 'M99']) expect(barkChapterOf(id)).toBe(1);
    expect(barkId('night_cook', 'alert')).toBe('CH1_bark_night_cook_alert');
    expect(barkId('night_cook', 'alert', null)).toBe('CH1_bark_night_cook_alert');
    expect(barkIdsFor('night_cook', 'alert', 1)).toEqual(['CH1_bark_night_cook_alert']);
    expect(barkIdsFor('officer', 'alert', 2)).toEqual(['CH2_bark_officer_alert', 'CH1_bark_officer_alert']);
  });

  it('in a Chapter 2 mission the system plays the CH2 line', async () => {
    const r = rig([{ id: 'CH2_bark_staff_alert', lines: [{ speaker: 'staff', text: 'x' }] }], () => barkChapterOf('M11'));
    r.emit('investigate', 'alert', 'spotted', 'staff');
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['CH2_bark_staff_alert']);
    expect(r.barks.fallbacks).toEqual([]);
  });

  it('a Chapter 2 archetype the CH2 file lacks falls back to its CH1 line, then the built in one', async () => {
    const r = rig([{ id: 'CH1_bark_night_cook_alert', lines: [{ speaker: 'night_cook', text: 'Nezumi da!' }] }], () => 2);
    r.emit('investigate', 'alert', 'spotted', 'night_cook');
    await tick();
    r.barks.step();
    await tick();
    expect(r.played).toEqual(['CH1_bark_night_cook_alert']);
    r.emit('patrol', 'suspicious', 'seen', 'mori');
    await tick();
    expect(r.barks.fallbacks).toEqual(['CH2_bark_mori_suspicious']);
  });

  it('a chapter callback that throws (no mission yet) counts as Chapter 1', async () => {
    const r = rig([], () => {
      throw new Error('no mission');
    });
    r.emit('patrol', 'suspicious', 'seen');
    await tick();
    expect(r.barks.requested).toEqual(['CH1_bark_night_cook_suspicious']);
  });
});

describe('crow barks (P4-027)', () => {
  it('maps the crow phases to the CH3 crow lines; Karasu and a strike say nothing here', () => {
    expect(crowBarkState({ id: 'crow_a', phase: 'lock' })).toBe('suspicious');
    expect(crowBarkState({ id: 'crow_a', phase: 'dive' })).toBe('alert');
    expect(crowBarkState({ id: 'crow_a', phase: 'lost', why: 'cover' })).toBe('lost');
    expect(crowBarkState({ id: 'crow_a', phase: 'lost', why: 'range' })).toBeNull();
    expect(crowBarkState({ id: 'crow_a', phase: 'miss', why: 'dodge' })).toBe('back_to_work');
    expect(crowBarkState({ id: 'crow_a', phase: 'hit' })).toBeNull();
    expect(crowBarkState({ id: 'karasu', phase: 'lock' })).toBeNull();
    const ids = new Set(defsFromFile(ch3).map((d) => d.id));
    for (const s of BARK_STATES) expect(ids.has(barkId('crow', s, 3)), s).toBe(true);
  });

  it('barks the chapter line at most every CROW_BARK_GAP s of sim, and never a human fallback for a crow', async () => {
    let now = 0;
    const bus = new EventBus<GameEvents>();
    const played: string[] = [];
    const registered = new Map<string, DialogueDef>([['CH3_bark_crow_suspicious', { id: 'CH3_bark_crow_suspicious', lines: [{ speaker: 'crow', text: 'Caw?' }] }]]);
    const queue = new DialogueQueue({ active: false, play: async (id) => (played.push(id), registered.has(id)) });
    const barks = new BarkSystem(bus, queue, { load: async (id) => registered.get(id) ?? null, register: (d) => void registered.set(d.id, d), chapter: () => 3, now: () => now });
    bus.emit('ai:crow', { id: 'crow_a', phase: 'lock', pos: [0, 7, 0] });
    await tick();
    barks.step();
    await tick();
    now += CROW_BARK_GAP - 1;
    bus.emit('ai:crow', { id: 'crow_b', phase: 'lock', pos: [0, 7, 0] });
    await tick();
    now += 2;
    // No CH3 or CH1 line for the dive: nothing (a crow never says the humans' "Nan da?").
    bus.emit('ai:crow', { id: 'crow_b', phase: 'dive', pos: [0, 7, 0] });
    await tick();
    barks.step();
    await tick();
    expect(played).toEqual(['CH3_bark_crow_suspicious']);
    expect(barks.fallbacks).toEqual([]);
    barks.dispose();
  });
});
