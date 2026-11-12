import { describe, expect, it } from 'vitest';
import m35Dialogue from '../../data/dialogue/M35.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { GuardInfo } from '../../actors/ai/guard';
import { KOBAN_ANCHORS } from '../../world/regions/koban/layout';
import { triggersOf } from '../../narrative/dialogueData';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { M35_MISSION } from '../defs/M35';
import { EV, KEEP, KEPT_TUBE, M35, TUBE_IDS } from './data';
import { composeFinale, createM35Script, padHint, WARN } from './script';

const at = (n: string): Vec3Tuple => [...(KOBAN_ANCHORS[n]?.pos as Vec3Tuple)];
const ORDER = [M35.entry, M35.cameras, M35.drawer, M35.keypad, M35.pull, M35.exit, M35.end] as const;

/** A fake host for the M35 director: the graph (the pair either order), the feet, the mouth, the staged region, the staff. */
function setup(opts: { done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple; carrying?: string | null; cpAnchor?: string } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const said: string[] = [];
  const st = {
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: (opts.feet ?? at('station_vent')) as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    carrying: opts.carrying ?? null,
    stowed: [] as string[],
    taken: [] as string[],
    staged: [] as Array<Record<string, unknown>>,
    placed: [] as string[],
    guards: [] as GuardInfo[],
    hint: null as string | null,
  };
  const current = (): string | null => ORDER.find((id) => !st.done.includes(id) && (M35_MISSION.objectives.find((o) => o.id === id)?.after ?? []).every((a) => st.done.includes(a))) ?? null;
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string): Promise<boolean> => {
        said.push(id);
        return Promise.resolve(true);
      },
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => KOBAN_ANCHORS[n]?.pos ?? null,
    placePlayer: (a) => {
      st.placed.push(a);
      return true;
    },
    checkpointAnchor: () => opts.cpAnchor ?? 'station_vent',
    current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'koban',
    done: () => st.done,
    complete: (id) => {
      if (st.done.includes(id)) return;
      st.done = [...st.done, id];
      bus.emit('mission:event', { type: 'objective_complete', data: { id, source: 'mission' } });
      const next = current();
      if (next) bus.emit('mission:event', { type: 'objective_start', data: { id: next, source: 'mission' } });
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    carrying: () => st.carrying,
    takeProp: (id) => {
      st.taken.push(id);
      st.carrying = id;
      return true;
    },
    stowProp: (id) => {
      st.stowed.push(id);
      if (st.carrying === id) st.carrying = null;
      return true;
    },
    stageRegion: (a) => void st.staged.push((a?.['heist'] ?? {}) as Record<string, unknown>),
    secretCode: () => '7395',
    guards: () => st.guards,
    setHint: (t) => void (st.hint = t),
  };
  const script = createM35Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  const raised = (type: string) => events.filter((e) => e.type === type);
  return { bus, st, script, step, events, raised, said };
}

const guard = (o: Partial<GuardInfo>): GuardInfo => ({ id: 'g', archetype: 'officer', pos: [0, 0, 0], yaw: 0, bodyYaw: 0, state: 'patrol', meter: 0, lastKnown: null, goal: null, sees: false, ...o }) as GuardInfo;

describe('M35 dialogue file (P5-021)', () => {
  it('every event trigger in M35.json is one the script raises (renamed from the draft)', () => {
    const raised = new Set<string>(Object.values(EV));
    const trig = Object.keys(triggersOf(m35Dialogue)).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    expect(trig.filter((t) => !raised.has(t))).toEqual([]);
    for (const old of ['cord_swing', 'mori_patrol', 'mori_station', 'feed_cut_officer']) expect(trig).not.toContain(old);
  });

  it('the beat triggers are the objectives\' beats (1 entry, 2 pair, 3 keypad, 4 pull)', () => {
    const t = triggersOf(m35Dialogue);
    expect(t['beat:1']).toEqual(['M35_choice']);
    expect(t['beat:2']).toEqual(['M35_halls']);
    expect(t['beat:3']).toEqual(['M35_keypad']);
    expect(t['beat:4']).toEqual(['M35_magnet']);
  });

  it('the end talk has the Ghost line only for a clean run (P7-211: Haru\'s M35_250 is cut on that run)', () => {
    const clean = composeFinale(m35Dialogue, true).lines.map((l) => l.id);
    const seen = composeFinale(m35Dialogue, false).lines.map((l) => l.id);
    expect(clean).toEqual(['M35_230', 'M35_240', 'M35_300']);
    expect(seen).toEqual(['M35_230', 'M35_240', 'M35_250']);
  });
});

describe('M35 director (P5-021)', () => {
  it('stages the pad dark with the save\'s code on the page, the opening lines and the choice', async () => {
    const t = setup();
    t.step(0.2);
    expect(t.st.staged[0]).toMatchObject({ reset: true, code: '7395', dark: true });
    expect(t.st.staged[0]?.['open']).toBeUndefined();
    await Promise.resolve();
    await Promise.resolve();
    t.step(0.2);
    expect(t.said.slice(0, 2)).toEqual(['M35_open', 'M35_choice']);
  });

  it('the entry zone commits the vent: vent B ends the entry, keeps the vent and opens the pair', () => {
    const t = setup();
    t.step(0.1);
    t.bus.emit('heist:entry', { id: 'vent_b', pos: at('vent_b_in') });
    t.step(0.1);
    expect(t.st.done).toEqual([M35.entry]);
    expect(t.st.kept.has(KEEP.ventB)).toBe(true);
    expect(t.raised(EV.ventB)).toHaveLength(1);
    expect(t.raised(EV.orderHint)).toHaveLength(1);
  });

  it('the pair either order: the cameras by the gnaw, then the drawer; the pad goes live with the code and the alarm hint', () => {
    const t = setup({ done: [M35.entry] });
    t.step(0.1);
    t.bus.emit('camera:blind', { feed: 'koban_feed_cable', cameras: ['cam_hall_w'], pos: [6.28, 0.36, 8.83] });
    t.step(0.1);
    expect(t.st.done).toContain(M35.cameras);
    expect(t.st.hint).toBe(WARN.feedCut);
    t.bus.emit('ai:patrol', { id: 'off_hall_b', phase: 'check' });
    expect(t.st.hint).toBe(WARN.check);
    t.bus.emit('drawer:open', { id: 'mori', item: 'keypad_cover_tag', pos: [7.59, 0.1, 0.5] });
    t.step(1.5);
    expect(t.st.done).toEqual([M35.entry, M35.cameras, M35.drawer]);
    expect(t.raised(EV.gotTag)).toHaveLength(1);
    expect(t.st.staged.at(-1)).toEqual({ code: '7395' });
    t.step(11);
    expect(t.st.hint).toBe(padHint('7395'));
    expect(padHint('7395')).toBe('Stand still on each plate in turn: 7 3 9 5. Three wrong plates ring the alarm');
  });

  it('the pair the other way: the drawer first, then the cameras timed at hall_end', () => {
    const t = setup({ done: [M35.entry] });
    t.step(0.1);
    t.bus.emit('drawer:open', { id: 'mori', item: 'keypad_cover_tag', pos: [7.59, 0.1, 0.5] });
    t.step(0.1);
    expect(t.st.done).toEqual([M35.entry, M35.drawer]);
    t.st.feet = at('hall_end');
    t.step(0.1);
    expect(t.st.done).toEqual([M35.entry, M35.drawer, M35.cameras]);
  });

  it('a code entered before the pair is done finishes the keypad step as soon as it is current', () => {
    const t = setup({ done: [M35.entry, M35.cameras] });
    t.step(0.1);
    t.bus.emit('keypad:ok', { id: 'evidence', pos: [9.6, 0, 10.1] });
    t.bus.emit('drawer:open', { id: 'mori', item: 'keypad_cover_tag', pos: [7.59, 0.1, 0.5] });
    t.step(0.1);
    expect(t.st.done).toContain(M35.keypad);
  });

  it('the pull: each tube in the mouth is stowed but the twelfth', () => {
    const t = setup({ done: [M35.entry, M35.cameras, M35.drawer, M35.keypad] });
    t.step(0.1);
    for (const id of TUBE_IDS) {
      t.st.carrying = id;
      t.step(0.05);
    }
    expect(t.st.stowed).toEqual(TUBE_IDS.slice(0, 11));
    expect(t.st.carrying).toBe(TUBE_IDS[11]);
  });

  it('a load at cp_pull: the pad open, eleven tubes stowed and the twelfth back in the mouth', () => {
    const t = setup({ done: [M35.entry, M35.cameras, M35.drawer, M35.keypad, M35.pull], fresh: false, cpAnchor: 'evidence_room' });
    t.step(0.1);
    expect(t.st.staged[0]).toMatchObject({ reset: true, code: '7395', open: true });
    expect(t.st.stowed).toHaveLength(11);
    expect(t.st.taken).toEqual([KEPT_TUBE]);
  });

  it('a load at cp_entry by a run that took vent A puts Haru back on the duct inside vent A', () => {
    const t = setup({ done: [M35.entry], fresh: false, kept: [KEEP.ran, KEEP.ventA], cpAnchor: 'vent_b_in' });
    t.step(0.1);
    expect(t.st.placed).toEqual(['vent_a_in']);
  });

  it('a camera spotting Haru is a detection; the Ghost line leaves the end talk', () => {
    const t = setup({ done: [M35.entry] });
    t.step(0.1);
    t.bus.emit('mission:event', { type: 'camera_spotted', data: { by: 'cam_hall_w' } });
    t.step(0.1);
    expect(t.raised(EV.detected).length).toBeGreaterThanOrEqual(1);
    expect(t.st.kept.has(KEEP.seen)).toBe(true);
  });

  it('Mori up for his coffee with Haru in the office: the go line; his bark only with him near', () => {
    const t = setup({ done: [M35.entry], feet: [7.9, 0, 3.5] });
    const seat = at('mori_seat');
    t.st.guards = [guard({ id: 'mori', archetype: 'mori', pos: seat })];
    t.step(0.1);
    t.st.guards = [guard({ id: 'mori', archetype: 'mori', pos: [seat[0] - 1.3, 0, seat[2]] })];
    t.step(0.1);
    expect(t.raised(EV.moriCoffee)).toHaveLength(1);
  });
});
