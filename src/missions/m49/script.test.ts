import { describe, expect, it } from 'vitest';
import m49Dialogue from '../../data/dialogue/M49.json';
import missions from '../../../harness/data/missions.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { KUROSAWA_ANCHORS } from '../../world/regions/kurosawa_hq/layout';
import { M49_MISSION } from '../defs/M49';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { portraitIdFor, setPortraitVariants } from '../../ui/dialogue/portraits';
import { EV, KEEP, M49, NEVER_PINNED, ORDER } from './data';
import { createM49Script, CUTSCENE_EVENTS, M49_HINTS, M49_LINE_OBJECTIVES } from './script';

/** The boss brain's own `mission:event`s (shiroBrain.ts `mission(...)`), the ones M49.json names. */
const BRAIN_EVENTS = ['shiro_enters', 'shiro_tell', 'shiro_ambush', 'bolts_shut', 'bolt_1', 'bolt_2', 'bolt_3', 'letter_creak', 'letter_fallen', 'shiro_slips', 'shiro_pulled_up', 'shiro_let_go', 'shiro_pin'];

/** A fake host for the M49 director: the objective (advanced by `complete`), the feet, the region staging it sends, the lines it plays. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: (opts.current ?? M49.climb) as string | null,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: [...(KUROSAWA_ANCHORS['roof_door']?.pos as Vec3Tuple)] as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    staged: [] as Array<Record<string, unknown>>,
    completed: [] as string[],
    said: [] as string[],
    hint: null as string | null,
  };
  const dialogue = {
    active: false,
    play: (id: string): Promise<boolean> => {
      st.said.push(id);
      return Promise.resolve(true);
    },
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue,
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => KUROSAWA_ANCHORS[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'roof_door',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'kurosawa_hq',
    done: () => st.done,
    complete: (id) => {
      if (st.current !== id) return;
      st.completed.push(id);
      st.done = [...st.done, id];
      const next = ORDER[ORDER.indexOf(id as (typeof ORDER)[number]) + 1] ?? null;
      st.current = next;
      bus.emit('mission:event', { type: 'objective_complete', data: { id, source: 'mission' } });
      if (next) bus.emit('mission:event', { type: 'objective_start', data: { id: next, source: 'mission' } });
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    setMarker: () => undefined,
    hideMarker: () => undefined,
    setHint: (t) => void (st.hint = t),
    stageRegion: (a) => {
      if (!a) return;
      st.staged.push(a);
      const b = a['boss'] as { fight?: number } | undefined;
      if (b?.fight) bus.emit('boss:phase', { id: 'shiro', n: b.fight, retry: false });
    },
  };
  const script = createM49Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  return { bus, st, host, script, step, events };
}

describe('M49 "White Cat, Red Neon" (P6-036)', () => {
  it('matches missions.json M49: start, end, time, weather, era, play_as, regions, reward, beats', () => {
    const m = (missions as { missions: Array<Record<string, unknown>> }).missions.find((x) => x['id'] === 'M49') as Record<string, unknown>;
    expect(M49_MISSION.objectives.map((o) => o.id)).toEqual([...ORDER]);
    expect(`${M49_MISSION.start.region}.${M49_MISSION.start.anchor}`).toBe(m['start']);
    expect(M49_MISSION.regions).toEqual(m['regions']);
    expect(M49_MISSION.variant).toEqual({ time: m['time'], weather: m['weather'], era: m['era'] });
    expect(M49_MISSION.playAs).toBe(m['play_as']);
    expect(M49_MISSION.reward).toBe((m['reward'] as { cheese: number }).cheese);
    expect((m['reward'] as { unlocks: string[] }).unlocks).toEqual(['silent_bell']);
    // The opening cutscene first, the rescue cutscene last, straight after phase 3 (no step between).
    expect(M49_MISSION.objectives[0]).toMatchObject({ id: M49.climb, type: 'cutscene', cutscene: 'M49_climb' });
    expect(M49_MISSION.objectives.at(-1)).toMatchObject({ id: M49.end, type: 'cutscene', cutscene: 'M49_rescue', after: [M49.phase3] });
    expect(M49_MISSION.checkpoints.map((c) => c.done.length)).toEqual([1, 2, 3]);
    expect(M49_MISSION.cheese).toHaveLength(3);
    expect(M49_MISSION.runtimeActors).toEqual({ kurosawa_hq: { cats: ['shiro'] } });
  });

  it('every trigger of M49.json is a real event the brain or the script raises (or a beat or an idle)', () => {
    const events = new Set<string>([...(Object.values(EV) as unknown[]).filter((v): v is string => typeof v === 'string'), ...BRAIN_EVENTS, ...[1, 2, 3].map((n) => `slam_${n}`), 'bolt_1', 'bolt_2', 'bolt_3']);
    const t = triggersOf(m49Dialogue) as Record<string, string[]>;
    const bad = Object.keys(t).filter((k) => {
      if (/^beat:[1-5]$/.test(k) || /^idle:\d+$/.test(k) || /^ai:/.test(k)) return false;
      const m = /^event:(.+)$/.exec(k);
      return !m || !events.has(m[1] as string);
    });
    expect(bad).toEqual([]);
    const barks = new Set(m49Dialogue.barks.map((b) => b.id));
    for (const d of defsFromFile(m49Dialogue).filter((x) => !barks.has(x.id))) expect(M49_LINE_OBJECTIVES[d.id], d.id).toBeDefined();
    expect(Object.keys(CUTSCENE_EVENTS).length).toBeGreaterThan(0);
  });

  it('the fight starts after the opening; each boss:phase ends a phase objective, a retry does not', () => {
    const h = setup();
    h.step(0.1);
    expect(h.st.staged).toEqual([]);
    h.host.complete(M49.climb);
    h.step(0.1);
    expect(h.st.staged[0]).toEqual({ boss: { fight: 1, placeHaru: false } });
    h.bus.emit('boss:phase', { id: 'shiro', n: 1, retry: true });
    expect(h.st.current).toBe(M49.phase1);
    h.bus.emit('boss:phase', { id: 'shiro', n: 2, retry: false });
    expect(h.st.current).toBe(M49.phase2);
    h.bus.emit('boss:phase', { id: 'shiro', n: 3, retry: false });
    expect(h.st.current).toBe(M49.phase3);
  });

  it('a start at a checkpoint starts the fight at its phase with Haru on its start', () => {
    const h = setup({ current: M49.phase2, done: [M49.climb, M49.phase1], fresh: false });
    h.step(0.05);
    expect(h.st.staged[0]).toEqual({ boss: { fight: 2, placeHaru: true } });
  });

  it('a knock out plays its line (the first says what happens, the later ones steady him)', async () => {
    const h = setup({ current: M49.phase2, done: [M49.climb, M49.phase1], fresh: false });
    const run = async (sec: number): Promise<void> => {
      for (let i = 0; i < sec * 60; i++) {
        h.step(1 / 60);
        await Promise.resolve();
      }
    };
    await run(0.1);
    // A pin line and a gust line wait when the knock out comes: they are stale, his line comes first.
    h.bus.emit('mission:event', { type: EV.pin, data: {} });
    h.bus.emit('gust:phase', { to: 'warning' } as never);
    h.bus.emit('boss:phase', { id: 'shiro', n: 2, retry: true });
    await run(8);
    expect(h.events.some((e) => e.type === EV.knockedOut)).toBe(true);
    expect(h.st.said).toContain('M49_ko');
    h.bus.emit('boss:phase', { id: 'shiro', n: 2, retry: true });
    await run(12);
    expect(h.st.said).toContain('M49_retry');
  });

  it('never get pinned: marked when the fight is won with no pin, lost for good by one (kept over restarts)', () => {
    const none = setup({ current: M49.phase3, done: [M49.climb, M49.phase1, M49.phase2], fresh: false });
    none.step(0.05);
    none.bus.emit('boss:end', { id: 'shiro', outcome: 'won' });
    expect(none.events.filter((e) => e.type === NEVER_PINNED.id)).toHaveLength(1);
    const pinned = setup({ current: M49.phase3, done: [M49.climb, M49.phase1, M49.phase2], fresh: false });
    pinned.step(0.05);
    pinned.bus.emit('mission:event', { type: EV.pin, data: {} });
    expect(pinned.st.kept.has(KEEP.pinned)).toBe(true);
    pinned.bus.emit('boss:end', { id: 'shiro', outcome: 'won' });
    expect(pinned.events.filter((e) => e.type === NEVER_PINNED.id)).toHaveLength(0);
  });

  it('phase 3 ends once the pull up settled and Haru stands still, then the rescue cutscene follows with no step between', () => {
    const h = setup({ current: M49.phase3, done: [M49.climb, M49.phase1, M49.phase2], fresh: false });
    h.step(0.05);
    h.bus.emit('boss:end', { id: 'shiro', outcome: 'won' });
    h.step(0.5);
    expect(h.st.current).toBe(M49.phase3);
    h.step(3);
    expect(h.st.completed).toEqual([M49.phase3]);
    expect(h.st.current).toBe(M49.end);
  });

  it('teaching: the first pin swaps in the struggle press hint until he lets go; the gust warning swaps in the brace hint; the bell beat pings', () => {
    const h = setup({ current: M49.phase2, done: [M49.climb, M49.phase1], fresh: false });
    h.step(0.05);
    h.bus.emit('boss:phase', { id: 'shiro', n: 2, retry: false });
    h.bus.emit('gust:phase', { to: 'warning' } as never);
    expect(h.st.hint).toBe(M49_HINTS.gust);
    expect(M49_HINTS.gust.length).toBeLessThanOrEqual(90);
    h.bus.emit('mission:event', { type: EV.pin, data: {} });
    expect(h.st.hint).toBe(M49_HINTS.pin);
    h.bus.emit('shiro:boss', { type: 'pin_end', data: {} } as never);
    expect(h.st.hint).toBeNull();
    const pings: string[] = [];
    h.bus.on('sfx:play', (e) => void pings.push(e.id));
    h.bus.emit('cutscene:shot', { shot: Object.keys(CUTSCENE_EVENTS).find((k) => CUTSCENE_EVENTS[k] === EV.cutBell) as string } as never);
    expect(pings).toEqual(['sfx_small_bell_ring']);
  });
});

describe('M49 portrait variants (P7-186)', () => {
  it('Shiro and Tetsu show their storm portraits in the subtitle box, and only in M49', () => {
    setPortraitVariants(M49_MISSION.portraits ?? null);
    try {
      expect(portraitIdFor('shiro')).toBe('portrait_shiro_wet');
      expect(portraitIdFor('tetsu')).toBe('portrait_tetsu_rooftop');
      expect(portraitIdFor('haru')).toBe('portrait_haru');
    } finally {
      setPortraitVariants(null);
    }
    expect(portraitIdFor('shiro')).toBe('portrait_shiro');
  });
});
