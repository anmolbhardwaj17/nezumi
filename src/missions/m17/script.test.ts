import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { RivalInfo, RivalSpec } from '../../actors/dobu/rival';
import type { Interactable } from '../../systems/interact';
import { GADOSHITA_ANCHORS } from '../../world/regions/gadoshita/layout';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { AMBUSH_HOLD, AMBUSH_ID, AMBUSH_RESTART_HOLD, BEATEN_ID, EV, FAST_LOSE, FIGHT_OPEN_CAP, FIGHT_OPEN_MAX, KEEP, LANE_LINE, M17, STALL_SCRAPS, TAIL_IDS } from './data';
import { createM17Script, FIGHT_HINT_ID, FIGHT_OPEN_ID } from './script';

/** A fake host for the M17 director: the region, the objective, the rat's feet, the rivals, what the script did. */
function setup(opts: { current?: string; region?: string; done?: string[]; kept?: string[]; fresh?: boolean; elapsed?: number } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const delivered: Array<{ id: string; at: string }> = [];
  bus.on('item:deliver', (e) => delivered.push(e));
  const st = {
    current: opts.current ?? M17.notice,
    region: opts.region ?? 'shotengai',
    done: opts.done ?? ([] as string[]),
    elapsed: opts.elapsed ?? 0,
    feet: [...(SHOTENGAI_ANCHORS['ramen_noren']?.pos as Vec3Tuple)] as Vec3Tuple,
    rivals: [] as RivalSpec[],
    rivalsRemoved: 0,
    info: [] as RivalInfo[],
    completed: [] as string[],
    kept: new Set<string>(opts.kept ?? []),
    played: [] as string[],
    stops: 0,
    interactables: [] as Interactable[],
    objects: 0,
  };
  const anchors = { ...SHOTENGAI_ANCHORS, ...GADOSHITA_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string): Promise<boolean> => {
        st.played.push(id);
        return Promise.resolve(true);
      },
      stop: () => void st.stops++,
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'ramen_noren',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    complete: (id) => {
      st.completed.push(id);
      st.done = [...st.done, id];
    },
    spawnRivals: (list) => {
      st.rivals.push(...list);
      return () => void st.rivalsRemoved++;
    },
    rivals: () => st.info,
    addObject: () => {
      st.objects++;
      return () => void st.objects--;
    },
    addInteractable: (i) => {
      st.interactables.push(i);
      return () => {
        st.interactables = st.interactables.filter((x) => x !== i);
      };
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
  };
  const script = createM17Script(host);
  /** The objective moves on (the graph's own event), as the runtime does. */
  const advance = (id: string): void => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
  };
  return { st, bus, events, delivered, script, advance };
}

const step = (s: { script: { step(dt: number): void }; st: { elapsed: number } }, sec = 1 / 60): void => {
  s.st.elapsed += sec;
  s.script.step(sec);
};

describe('M17 director (P3-033)', () => {
  it('the arcade: two grunts tail from the start; notice ends after a 3 m walk and Haru\'s line; lose ends with both lost, under a minute', () => {
    const s = setup();
    step(s);
    expect(s.st.rivals.map((r) => r.id)).toEqual([...TAIL_IDS]);
    expect(s.st.rivals.every((r) => r.tail)).toBe(true);
    // A 3 m walk is not enough without the notice line ("Two rats behind me").
    for (let i = 0; i < 40; i++) {
      s.st.feet = [s.st.feet[0], 0, s.st.feet[2] + 0.1];
      step(s, 0.1);
    }
    expect(s.st.completed).toEqual([]);
    s.bus.emit('dialogue:line', { speaker: 'haru', text: '', index: 0, total: 1, line: 'M17_030' });
    step(s);
    expect(s.st.completed).toEqual([M17.notice]);
    s.advance(M17.lose);
    step(s);
    expect(s.events.some((e) => e.type === EV.tailConfirmed)).toBe(true);
    s.bus.emit('rival:blocked', { id: TAIL_IDS[0], why: 'too_big', gap: 'vending_gap_3', pos: [0, 0, 0] });
    expect(s.events.some((e) => e.type === EV.squeezed)).toBe(true);
    s.bus.emit('rival:lost', { id: TAIL_IDS[0], was: 'tail', why: 'too_big', gap: 'vending_gap_3', pos: [0, 0, 0], unseen: 5 });
    step(s);
    expect(s.st.completed).toEqual([M17.notice]);
    s.bus.emit('rival:lost', { id: TAIL_IDS[1], was: 'tail', why: 'too_big', gap: 'vending_gap_3', pos: [0, 0, 0], unseen: 5 });
    step(s);
    expect(s.st.completed).toEqual([M17.notice, M17.lose]);
    expect(s.events.some((e) => e.type === EV.tailLost)).toBe(true);
    // The optional: a raw event (not the runtime's own), the def's onEvent marks it.
    const fast = s.events.find((e) => e.type === FAST_LOSE.id);
    expect(fast?.data['source']).toBe('m17');
    s.script.dispose();
  });

  it('a slow loss gives no optional; the taunts come while they still tail', () => {
    const s = setup({ current: M17.lose, done: [M17.notice] });
    step(s);
    s.advance(M17.lose);
    for (let i = 0; i < 700; i++) step(s, 0.1);
    expect(s.events.filter((e) => [EV.taunt1, EV.taunt2].includes(e.type as never)).map((e) => e.type)).toEqual([EV.taunt1, EV.taunt2]);
    for (const id of TAIL_IDS) s.bus.emit('rival:lost', { id, was: 'tail', why: 'climb', gap: null, pos: [0, 0, 0], unseen: 5 });
    step(s);
    expect(s.st.completed).toEqual([M17.lose]);
    expect(s.events.some((e) => e.type === FAST_LOSE.id)).toBe(false);
    s.script.dispose();
  });

  it('under the tracks: the three scraps with Take prompts; each goes to the pantry once; all three is the recipe line', () => {
    const s = setup({ current: M17.lane, region: 'gadoshita', done: [M17.notice, M17.lose, M17.exit] });
    s.st.feet = [...(GADOSHITA_ANCHORS['west_arch']?.pos as Vec3Tuple)];
    step(s);
    const takes = s.st.interactables.filter((i) => i.id.startsWith('m17_take_'));
    expect(takes.map((i) => i.id).sort()).toEqual(STALL_SCRAPS.map((x) => `m17_take_${x.id}`).sort());
    expect(s.st.objects).toBe(3);
    for (const t of takes) {
      t.use?.();
      t.use?.();
    }
    expect(s.delivered.map((d) => d.id).sort()).toEqual(STALL_SCRAPS.map((x) => x.id).sort());
    expect(s.st.objects).toBe(0);
    expect(s.events.filter((e) => e.type === EV.tsukune)).toHaveLength(1);
    for (const x of STALL_SCRAPS) expect(s.st.kept.has(KEEP.took(x.id))).toBe(true);
    s.script.dispose();
    // A restart keeps them taken (no Take prompt, nothing on the floor).
    const r = setup({ current: M17.lane, region: 'gadoshita', done: [M17.notice, M17.lose, M17.exit], kept: [...s.st.kept], fresh: false });
    step(r);
    expect(r.st.interactables.filter((i) => i.id.startsWith('m17_take_'))).toEqual([]);
    expect(r.events.some((e) => e.type === EV.retry)).toBe(true);
    r.script.dispose();
  });

  it('the lane: past the stall the ambusher steps out and stares; the lane ends with his opening lines, the fight with him beaten', () => {
    const s = setup({ current: M17.lane, region: 'gadoshita', done: [M17.notice, M17.lose, M17.exit] });
    s.st.feet = [LANE_LINE.x - 0.5, 0, 2.3];
    step(s);
    expect(s.st.rivals).toEqual([]);
    s.st.feet = [LANE_LINE.x + 0.1, 0, 2.3];
    step(s);
    expect(s.st.rivals.map((r) => [r.id, r.aware, r.hold])).toEqual([[AMBUSH_ID, true, AMBUSH_HOLD]]);
    expect(s.events.some((e) => e.type === EV.cornered)).toBe(true);
    expect(s.st.completed).toEqual([]);
    s.bus.emit('dialogue:end', { id: FIGHT_OPEN_ID });
    step(s);
    expect(s.st.completed).toEqual([M17.lane]);
    s.advance(M17.fight);
    step(s);
    // The tutorial events (from the rival system) and the win.
    s.bus.emit('mission:event', { type: 'dobu_beaten', data: { id: AMBUSH_ID } });
    step(s);
    expect(s.st.completed).toEqual([M17.lane]);
    s.bus.emit('dialogue:end', { id: BEATEN_ID });
    step(s);
    expect(s.st.completed).toEqual([M17.lane, M17.fight]);
    s.script.dispose();
  });

  it('P5-051: the lane ends FIGHT_OPEN_MAX s after the opening started (a lane line on screen first), at the latest FIGHT_OPEN_CAP after he stepped out', () => {
    const s = setup({ current: M17.lane, region: 'gadoshita', done: [M17.notice, M17.lose, M17.exit] });
    s.st.feet = [LANE_LINE.x + 0.1, 0, 2.3];
    step(s);
    // Ginko's long tsukune line is still on screen: the opening starts 7 s later.
    step(s, 7);
    s.bus.emit('dialogue:line', { speaker: 'dobu_grunt', text: '', index: 0, total: 2, line: 'M17_310' });
    step(s, FIGHT_OPEN_MAX - 7 + 1);
    expect(s.st.completed).toEqual([]);
    step(s, 6);
    expect(s.st.completed).toEqual([M17.lane]);
    s.script.dispose();
    // The opening never starts: the cap.
    const t = setup({ current: M17.lane, region: 'gadoshita', done: [M17.notice, M17.lose, M17.exit] });
    t.st.feet = [LANE_LINE.x + 0.1, 0, 2.3];
    step(t);
    step(t, FIGHT_OPEN_CAP - 1);
    expect(t.st.completed).toEqual([]);
    step(t, 1.1);
    expect(t.st.completed).toEqual([M17.lane]);
    t.script.dispose();
  });

  it('P5-051: beaten, his line plays at once (the line on screen is cut) and no lesson line queues behind it', async () => {
    const s = setup({ current: M17.fight, region: 'gadoshita', done: [M17.notice, M17.lose, M17.exit, M17.lane] });
    step(s);
    // Ginko's lesson is on screen (its play has not resolved) and a lunge reaction waits behind it.
    expect(s.st.played.at(-1)).toBe(FIGHT_HINT_ID);
    s.bus.emit('mission:event', { type: 'lunge_hit', data: { id: AMBUSH_ID } });
    step(s);
    // Beaten now: the lesson is cut, the waiting lunge line dropped, and his line starts at once.
    s.bus.emit('mission:event', { type: 'dobu_beaten', data: { id: AMBUSH_ID } });
    s.bus.emit('mission:event', { type: 'bite_hit', data: { id: AMBUSH_ID } });
    step(s);
    expect(s.st.stops).toBe(1);
    expect(s.st.played.at(-1)).toBe(BEATEN_ID);
    await Promise.resolve();
    await Promise.resolve();
    for (let i = 0; i < 5; i++) step(s);
    expect(s.st.played).not.toContain('M17_bite');
    expect(s.st.played).not.toContain('M17_lunge');
    s.script.dispose();
  });

  it('a restart at cp_fight puts the ambusher back with a short stare down; a knock out restart does not re-run the lane', () => {
    const s = setup({ current: M17.fight, region: 'gadoshita', done: [M17.notice, M17.lose, M17.exit, M17.lane], fresh: false });
    s.st.feet = [...(GADOSHITA_ANCHORS['m17_fight']?.pos as Vec3Tuple)];
    step(s);
    expect(s.st.rivals.map((r) => [r.id, r.hold])).toEqual([[AMBUSH_ID, AMBUSH_RESTART_HOLD]]);
    s.script.dispose();
  });

  it('runs with a bare host (the trigger audit): no optional hooks, no throw', () => {
    const bus = new EventBus<GameEvents>();
    const host: MissionScriptHost = {
      ...scriptHostDefaults(),
      bus,
      dialogue: { active: false, play: () => Promise.resolve(true) },
      fresh: true,
      feet: () => [6, 0, -3.7],
      anchor: () => null,
      placePlayer: () => true,
      checkpointAnchor: () => 'ramen_noren',
      current: () => M17.notice,
      elapsed: () => 0,
      emit: () => undefined,
      region: () => 'shotengai',
    };
    const sc = createM17Script(host);
    expect(() => sc.step(1 / 60)).not.toThrow();
    sc.dispose();
  });
});
