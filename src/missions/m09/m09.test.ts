import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { GuardAct, GuardInfo } from '../../actors/ai/guard';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import m09File from '../../data/dialogue/M09.json';
import { loadDialogue } from '../../narrative/dialogueData';
import { SHOTENGAI_ANCHORS } from '../../world/regions/shotengai/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CAPSULE } from '../m04/capsule';
import { BIKE_CHECK, CANS, EV, M09, MACHINE_SEARCH, MORI_ID, OFFICER_ID, SUSPICIOUS_KEY, WRAPPER_CUT } from './data';
import { composeFinale, composeSuspicious, createM09Script, CUT_TIMES, FINALE_ID, M09_COMPOSED, moriBarks } from './script';

vi.setConfig({ testTimeout: 30_000 });

const anchor = (n: string): Vec3Tuple => SHOTENGAI_ANCHORS[n]?.pos as Vec3Tuple;
const ORDER: string[] = [M09.watch, M09.wrapper, M09.lure, M09.capsule, M09.hide, M09.escape, M09.end];
const before = (id: string): string[] => ORDER.slice(0, ORDER.indexOf(id));

function moriInfo(o: Partial<GuardInfo>): GuardInfo {
  return { id: MORI_ID, archetype: 'mori', pos: anchor('mori_post'), state: 'patrol', goal: null, lastKnown: null, caught: false, ...o } as GuardInfo;
}

function setup(opts: { fresh?: boolean; current?: string; feet?: Vec3Tuple } = {}) {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const events: Array<{ type: string; data?: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const current = opts.current ?? M09.watch;
  const st = {
    current,
    elapsed: 0,
    done: before(current),
    feet: opts.feet ?? anchor('alley_mouth'),
    spawned: [] as string[],
    props: [] as PropSpec[],
    interactables: new Map<string, Interactable>(),
    objects: 0,
    acts: [] as Array<GuardAct | null>,
    tips: [] as Array<{ id: string; spots: readonly Vec3Tuple[] }>,
    carried: [] as string[],
    completed: [] as string[],
    kept: new Set<string>(),
    mori: moriInfo({}),
    dialogueActive: false,
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      get active() {
        return st.dialogueActive;
      },
      play: (id: string): Promise<boolean> => {
        played.push(id);
        return Promise.resolve(true);
      },
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => SHOTENGAI_ANCHORS[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'm09_cover',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'shotengai',
    done: () => st.done,
    complete: (id) => {
      st.completed.push(id);
      st.done = [...st.done, id];
    },
    spawnActors: (list) => {
      st.spawned.push(...list.map((a) => a.id));
      return () => undefined;
    },
    addProps: (specs) => {
      st.props.push(...specs);
      return () => undefined;
    },
    addObject: () => {
      st.objects++;
      return () => undefined;
    },
    addInteractable: (i) => {
      st.interactables.set(i.id, i);
      return () => void st.interactables.delete(i.id);
    },
    carryProp: (spec) => {
      st.carried.push(spec.id);
      return () => undefined;
    },
    carrying: () => st.carried.at(-1) ?? null,
    guards: () => [st.mori],
    tipGuard: (id, spots) => {
      st.tips.push({ id, spots });
      return true;
    },
    actGuard: (id, a) => {
      if (id === MORI_ID) st.acts.push(a);
      return true;
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
  };
  const script = createM09Script(host);
  const run = async (seconds: number, dt = 1 / 30): Promise<void> => {
    for (let t = 0; t < seconds; t += dt) {
      st.elapsed += dt;
      script.step(dt);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  const objective = async (id: string): Promise<void> => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
    await run(0.1);
  };
  const moriState = (from: string, to: string, reason: string): void => bus.emit('ai:state', { id: MORI_ID, from, to, reason, archetype: 'mori' });
  return { bus, st, script, run, objective, played, events, moriState };
}

describe('M09 director (P2-033)', () => {
  it('the arcade: Mori and the officer, the wrapper on the cardboard, three cans on the crate, the capsule in the cup with its Take prompt', async () => {
    const t = setup();
    await t.run(0.2);
    expect(t.st.spawned).toEqual([MORI_ID, OFFICER_ID]);
    expect(t.st.props.map((p) => p.id)).toEqual(CANS.map((c) => c.id));
    expect(t.st.props.every((p) => (p.ring ?? 1) > 1)).toBe(true);
    // The wrapper and the capsule in the cup are still meshes.
    expect(t.st.objects).toBe(2);
    const take = t.st.interactables.get('m09_take_capsule');
    expect(take?.needsFreeMouth).toBe(true);
    // Only offered during the retrieve objective.
    expect(take?.enabled?.()).toBe(false);
    t.script.dispose();
  });

  it('beat 1: done only standing still at the cover once the watch lines are over', async () => {
    const t = setup();
    await t.run(0.2);
    expect(t.played).toContain('M09_watch');
    // Arrived while Ginko still talks: it waits for the lines.
    t.st.feet = anchor('m09_cover');
    t.st.dialogueActive = true;
    await t.run(1);
    expect(t.st.completed).not.toContain(M09.watch);
    t.st.dialogueActive = false;
    await t.run(0.1);
    expect(t.st.completed).toContain(M09.watch);
    t.script.dispose();
    // Lines over, walking through the cover spot: done only once the rat has stood still there for a moment.
    const u = setup();
    await u.run(0.2);
    u.st.feet = anchor('m09_cover');
    await u.run(0.2);
    expect(u.st.completed).not.toContain(M09.watch);
    await u.run(0.4);
    expect(u.st.completed).toContain(M09.watch);
    u.script.dispose();
  });

  it('the wrapper cutscene stages Mori: bends, takes it in his flashlight hand, turns and studies it on his notebook, then back to work', async () => {
    const t = setup({ current: M09.wrapper });
    await t.run(0.1);
    t.bus.emit('cutscene:start', { id: WRAPPER_CUT, shots: 2, seconds: 10 });
    await t.run(CUT_TIMES.reach + 0.1);
    expect(t.st.acts.some((a) => a?.state === 'reach')).toBe(true);
    await t.run(CUT_TIMES.take - CUT_TIMES.reach);
    expect(t.st.acts.some((a) => a?.hold && a.hold.side === 'R')).toBe(true);
    await t.run(CUT_TIMES.stand - CUT_TIMES.take + 0.1);
    expect(t.st.acts.some((a) => a?.hold && a.hold.side === 'L')).toBe(true);
    expect(t.st.acts.some((a) => a?.yaw !== undefined && Math.abs(a.yaw - Math.PI) < 1e-6)).toBe(true);
    expect(t.events.some((e) => e.type === EV.wrapper)).toBe(true);
    t.bus.emit('cutscene:end', { id: WRAPPER_CUT, skipped: false });
    expect(t.st.acts.at(-1)).toBeNull();
    t.script.dispose();
  });

  it('the lure beat: the lesson plays; a lure noise he goes to look at 3 m or more from the machine is mori_lured, a near one is not', async () => {
    const t = setup({ current: M09.watch });
    await t.run(0.1);
    await t.objective(M09.lure);
    expect(t.played).toContain('M09_lure_lesson');
    expect(t.events.some((e) => e.type === EV.lureLesson)).toBe(true);
    // A squeak right by the machine: he looks, but that is no lure away from it.
    t.bus.emit('noise:emit', { kind: 'squeak', pos: [9.6, 0, 3.0], radius: 5, lure: true, source: 'player' });
    t.st.mori = moriInfo({ state: 'investigate', goal: [9.6, 0, 3.0] });
    t.moriState('patrol', 'investigate', 'heard');
    await t.run(0.1);
    expect(t.st.completed).not.toContain(M09.lure);
    // A squeak from behind the bikes.
    t.st.mori = moriInfo({ state: 'patrol' });
    t.st.elapsed += 3;
    t.bus.emit('noise:emit', { kind: 'squeak', pos: anchor('m09_cover'), radius: 5, lure: true, source: 'player' });
    t.st.mori = moriInfo({ state: 'investigate', goal: anchor('m09_cover') });
    t.moriState('patrol', 'investigate', 'heard');
    await t.run(0.1);
    expect(t.st.completed).toContain(M09.lure);
    expect(t.events.find((e) => e.type === EV.lured)?.data?.['by']).toBe('squeak');
    // The lure is no suspicion of his.
    expect(t.st.kept.has(SUSPICIOUS_KEY)).toBe(false);
    t.script.dispose();
  });

  it('after his look round the lure he checks the bikes (a tipped search), then the retrieve: Take puts the capsule in the mouth', async () => {
    const t = setup({ current: M09.lure });
    await t.run(0.1);
    t.bus.emit('noise:emit', { kind: 'knock', pos: [16.05, 0, 2.7], radius: 9, source: 'm09_can_b' });
    t.st.mori = moriInfo({ state: 'investigate', goal: [16.05, 0, 2.7] });
    t.moriState('patrol', 'investigate', 'heard');
    await t.run(0.1);
    expect(t.events.find((e) => e.type === EV.lured)?.data?.['by']).toBe('knock');
    await t.objective(M09.capsule);
    expect(t.played).toContain('M09_lured');
    t.st.mori = moriInfo({ state: 'return', pos: [15.6, 0, 2.2] });
    await t.run(0.1);
    expect(t.st.tips[0]?.spots).toEqual(BIKE_CHECK);
    expect(t.events.some((e) => e.type === EV.checksBikes)).toBe(true);
    const take = t.st.interactables.get('m09_take_capsule');
    expect(take?.enabled?.()).toBe(true);
    take?.use?.();
    await t.run(0.1);
    expect(t.st.carried).toEqual([CAPSULE.id]);
    expect(take?.enabled?.()).toBe(false);
    t.script.dispose();
  });

  it('beat 3: back at work he finds the cup empty and searches round the machine; he gives up: the beat is done', async () => {
    const t = setup({ current: M09.hide });
    // Still checking the bikes: no search of the machine yet.
    t.st.mori = moriInfo({ state: 'search', pos: [14.3, 0, 1.8] });
    await t.run(0.2);
    expect(t.played).toContain(M09_COMPOSED.hide);
    expect(t.played).toContain('M09_picked');
    expect(t.st.tips).toHaveLength(0);
    t.st.mori = moriInfo({ state: 'return', pos: [12.0, 0, 2.0] });
    await t.run(0.1);
    expect(t.st.tips[0]?.spots).toEqual(MACHINE_SEARCH);
    expect(t.played).toContain(M09_COMPOSED.looks);
    t.bus.emit('player:hide', { hidden: true, spot: 'hide_umbrella_stand', kind: 'cloth' });
    await t.run(0.1);
    expect(t.played).toContain('M09_hiding');
    t.moriState('return', 'search', 'tipped');
    t.moriState('search', 'return', 'searched');
    await t.run(0.1);
    expect(t.st.completed).toContain(M09.hide);
    t.script.dispose();
  });

  it('the capsule rule: an alert while the capsule is in the mouth becomes capsule_seen; without it, only Ginko\'s warning', async () => {
    const t = setup({ current: M09.capsule });
    await t.run(0.1);
    t.bus.emit('mission:event', { type: 'detected', data: { by: MORI_ID } });
    expect(t.events.some((e) => e.type === 'capsule_seen')).toBe(false);
    t.moriState('investigate', 'alert', 'spotted');
    await t.run(0.1);
    expect(t.played).toContain('M09_spotted');
    t.st.interactables.get('m09_take_capsule')?.use?.();
    await t.run(0.1);
    t.bus.emit('mission:event', { type: 'detected', data: { by: MORI_ID } });
    expect(t.events.find((e) => e.type === 'capsule_seen')?.data?.['by']).toBe(MORI_ID);
    t.script.dispose();
  });

  it('the escape: at the noren with the capsule in the mouth; a restart there gives it back', async () => {
    const t = setup({ current: M09.escape, feet: anchor('m09_gap_out') });
    await t.run(0.1);
    expect(t.st.carried).toEqual([CAPSULE.id]);
    expect(t.played).toContain('M09_escape');
    t.st.feet = anchor('ramen_noren');
    await t.run(0.1);
    expect(t.st.completed).toContain(M09.escape);
    t.script.dispose();
  });

  it('the optional: a suspicion of his that no lure caused is kept for the run; calm adds Haru\'s line and marks it', async () => {
    const t = setup({ current: M09.escape });
    await t.run(0.1);
    await t.objective(M09.end);
    expect(t.events.filter((e) => e.type === EV.never)).toHaveLength(1);
    t.script.dispose();

    const u = setup({ current: M09.capsule });
    await u.run(0.1);
    // A footstep he heard (no lure noise in the last second).
    u.moriState('patrol', 'suspicious', 'heard');
    await u.run(0.1);
    expect(u.st.kept.has(SUSPICIOUS_KEY)).toBe(true);
    await u.objective(M09.end);
    expect(u.events.some((e) => e.type === EV.never)).toBe(false);
    u.script.dispose();
  });

  it('P2-162: the idle:50 hint plays in a long lure beat', async () => {
    const t = setup({ current: M09.lure });
    await t.run(51);
    expect(t.played).toContain('M09_idle_lure');
    t.script.dispose();
  });

  it('composes the finale, the two halves of the suspicion lines and Mori\'s barks', async () => {
    expect(composeFinale(m09File, false).lines.map((l) => l.id)).toEqual(['M09_160', 'M09_170', 'M09_180']);
    expect(composeFinale(m09File, true).lines.map((l) => l.id)).toEqual(['M09_160', 'M09_170', 'M09_180', 'M09_190']);
    expect(composeFinale(m09File, true).id).toBe(FINALE_ID);
    expect(composeSuspicious(m09File).map((d) => d.lines.map((l) => l.id))).toEqual([['M09_120'], ['M09_110']]);
    const barks = moriBarks(m09File);
    expect(barks.map((b) => b.id)).toEqual(['CH1_bark_mori_suspicious', 'CH1_bark_mori_investigating', 'CH1_bark_mori_alert', 'CH1_bark_mori_lost', 'CH1_bark_mori_back_to_work']);
    // The script registers them, so the bark system finds Mori's own lines.
    const t = setup();
    expect((await loadDialogue('CH1_bark_mori_alert'))?.lines[0]?.text).toBe('Dare da!');
    t.script.dispose();
  });
});
