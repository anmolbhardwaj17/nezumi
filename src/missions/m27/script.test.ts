import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { ActorSpawn } from '../../actors/ai/spawn';
import type { GuardAct } from '../../actors/ai/guard';
import type { MissionScriptHost, MissionShiroOp } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { ATTENTION, EV, JUMP_AT, KEEP, LEAVE_STEP, M27, PLANK_SLIDE, plankSlide, SILL_CAM, MORI_ALLEY, MORI_HOME_ID, MORI_ID, MORI_STREET, MORI_WAIT, NEVER_RED, SHIRO_ARMS_AT, SILL_AT } from './data';
import { attentionStep, composeFinale, createM27Script, FINALE_ID } from './script';
import m27Dialogue from '../../data/dialogue/M27.json';

/** On the first outdoor unit over the canyon, on Mori's sill, behind the window unit on roof D. */
const ON_UNIT: Vec3Tuple = [29.95, 0.82, 14.18];
const ON_SILL: Vec3Tuple = [...SILL_AT];
const AT_VENT: Vec3Tuple = [36.4, 0, 12.15];

/** A fake host for the M27 director: the objective, the region, the rat's feet, the spawns, the cat and Mori's acts. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple; region?: string } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M27.alley,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    region: opts.region ?? 'back_alley',
    feet: (opts.feet ?? [24.55, -0.12, 0.1]) as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    completed: [] as string[],
    spawned: [] as string[],
    live: new Set<string>(),
    acts: [] as Array<GuardAct | null>,
    cat: [] as MissionShiroOp[],
    lent: [] as string[],
    crowd: 0,
    objects: 0,
    colliders: [] as string[],
    marker: null as Vec3Tuple | null,
    hint: null as string | null,
    camHints: [] as Array<{ yaw: number } | null>,
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { active: false, play: () => Promise.resolve(true) },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: () => null,
    placePlayer: () => true,
    checkpointAnchor: () => 'street_end',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    complete: (id) => void st.completed.push(id),
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    spawnActors: (list: readonly ActorSpawn[]) => {
      const ids = list.map((s) => s.id);
      for (const id of ids) {
        st.spawned.push(id);
        st.live.add(id);
      }
      return () => {
        for (const id of ids) st.live.delete(id);
      };
    },
    actGuard: (_id, act) => {
      st.acts.push(act);
      return true;
    },
    shiro: (op) => {
      st.cat.push(op);
      return true;
    },
    spawnCrowd: () => {
      st.crowd++;
      return () => undefined;
    },
    lendThrowable: (id) => void st.lent.push(id),
    addObject: () => {
      st.objects++;
      return () => void st.objects--;
    },
    addColliders: (_d, tag) => {
      st.colliders.push(tag);
      return () => void (st.colliders = st.colliders.filter((t) => t !== tag));
    },
    setMarker: (p) => void (st.marker = p),
    setHint: (t) => void (st.hint = t ?? null),
    cameraHint: (h) => void st.camHints.push(h),
  };
  const script = createM27Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  const start = (id: string): void => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
  };
  const raised = (type: string) => events.filter((e) => e.type === type);
  return { bus, st, script, step, start, events, raised };
}

describe('M27 director (P4-031)', () => {
  it("the alley: Mori on his walk (a tailed man with the hand over to the rooftops); his hand over ends the alley's tail", () => {
    const { bus, st, step, raised } = setup();
    step(0.5);
    expect(st.spawned).toEqual([MORI_ID]);
    expect(MORI_ALLEY.kind === undefined && 'tail' in MORI_ALLEY && MORI_ALLEY.tail?.handover).toEqual({ region: 'rooftops', anchor: 'm27_mori_wait' });
    expect(raised(EV.optionalGoal)).toHaveLength(1);
    bus.emit('tail:end', { id: MORI_ID, pos: [23.55, 0, 0.3], handover: { region: 'rooftops', anchor: 'm27_mori_wait' } });
    expect(st.completed).toContain(M27.alley);
    // P4-066: he stays at the curb (a man waiting to cross) while Haru climbs the ladder beside him; the load takes him away.
    expect(st.live.has(MORI_ID)).toBe(true);
  });

  it('the meter: amber close and far lines (each once a stretch), red keeps the fact that spoils the optional', () => {
    const { bus, st, step, raised } = setup();
    step(0.2);
    bus.emit('tail:band', { id: MORI_ID, from: 'green', to: 'amber', why: 'close', dist: 3.5, unseen: 0 });
    bus.emit('tail:band', { id: MORI_ID, from: 'green', to: 'amber', why: 'close', dist: 3.6, unseen: 0 });
    bus.emit('tail:band', { id: MORI_ID, from: 'green', to: 'amber', why: 'far', dist: 12.1, unseen: 0 });
    expect(raised(EV.meterClose)).toHaveLength(1);
    expect(raised(EV.meterFar)).toHaveLength(1);
    expect(st.kept.has(KEEP.red)).toBe(false);
    bus.emit('tail:band', { id: MORI_ID, from: 'amber', to: 'red', why: 'lost', dist: 16.1, unseen: 0 });
    expect(raised(EV.meterRed)).toHaveLength(1);
    expect(st.kept.has(KEEP.red)).toBe(true);
    bus.emit('tail:look', { id: MORI_ID, phase: 'tell', index: 0, pos: [10, 0, 0], yaw: 0 });
    bus.emit('tail:look', { id: MORI_ID, phase: 'look', index: 0, pos: [10, 0, 0], yaw: 0 });
    expect(raised(EV.moriStops)).toHaveLength(1);
    expect(raised(EV.moriLooksBack)).toHaveLength(1);
    bus.emit('mission:event', { type: 'tail_fail', data: { id: MORI_ID, why: 'lost' } });
    expect(raised(EV.tailLost)).toHaveLength(1);
  });

  it('the canyon: Mori stopped on his street until Haru is on the first unit, then the tailed man in his place; at his door he is home', () => {
    const { bus, st, step, start, raised } = setup({ current: M27.canyon, done: [M27.alley, M27.ladder, M27.roofs], region: 'rooftops', feet: [27.7, 0.95, 13.9] });
    step(0.3);
    expect(st.spawned).toEqual([MORI_WAIT.id]);
    expect(raised(EV.rearUpHint)).toHaveLength(1);
    st.feet = [...ON_UNIT];
    step(0.1);
    expect(st.completed).toContain(M27.canyon);
    expect(st.spawned).toEqual([MORI_WAIT.id, MORI_STREET.id]);
    expect(st.live.has(MORI_WAIT.id)).toBe(false);
    expect(raised(EV.roofParallel)).toHaveLength(1);
    start(M27.tail);
    bus.emit('tail:end', { id: MORI_ID, pos: [41.15, -7.6, 14.45] });
    expect(raised(EV.moriAtDoor)).toHaveLength(1);
    expect(st.completed).toContain(M27.tail);
    expect(st.live.has(MORI_ID)).toBe(false);
    expect(st.live.has(MORI_HOME_ID)).toBe(true);
    expect(st.cat[0]).toMatchObject({ op: 'appear', anchor: 'm27_shiro_bowl' });
  });

  it('the reveal: the cat jumps into his arms (the cradle) 1.6 s after the sill, then the radio; the reveal ends with the talk', () => {
    const { st, step, raised } = setup({ current: M27.reveal, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window], region: 'rooftops', feet: ON_SILL });
    step(0.2);
    expect(st.live.has(MORI_HOME_ID)).toBe(true);
    expect(st.acts.at(-1)).toMatchObject({ state: 'idle' });
    step(JUMP_AT + 0.1);
    expect(raised(EV.shiroJumps)).toHaveLength(1);
    expect(st.acts.at(-1)).toMatchObject({ state: 'cradle' });
    step(1.0);
    const last = st.cat.at(-1);
    expect(last).toMatchObject({ op: 'drive', hold: 'sit' });
    expect(last && last.op === 'drive' ? last.at : null).toEqual(SHIRO_ARMS_AT);
    // No talk on screen in the fake host: the radio comes after the reveal's cap, then the objective after the radio's.
    step(17);
    expect(raised(EV.reportGinko)).toHaveLength(1);
    step(21);
    expect(st.completed).toContain(M27.reveal);
  });

  it("leaving: the cat's attention rises on the sill and with noise there, his ears at 0.3, full is Seen; off the sill it cools", () => {
    expect(attentionStep(0, { near: true, movement: 'still', noise: 0, dt: 1 })).toBeCloseTo(ATTENTION.still);
    expect(attentionStep(0.2, { near: false, movement: 'move', noise: 2, dt: 1 })).toBe(0);
    expect(attentionStep(0, { near: true, movement: 'sneak', noise: 1.5, dt: 0.1 })).toBeCloseTo(ATTENTION.sneak * 0.1 + 1.5 * ATTENTION.noise);
    const { bus, st, step, raised, events } = setup({ current: M27.leave, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window, M27.reveal], region: 'rooftops', feet: ON_SILL });
    step(0.2);
    // Back in the room after the reveal: the cat is in his arms at once.
    expect(st.cat.some((o) => o.op === 'drive' && o.hold === 'sit')).toBe(true);
    for (let i = 0; i < 6; i++) {
      bus.emit('noise:emit', { kind: 'step', pos: [...ON_SILL], radius: 1.2, source: 'player' });
      step(0.2);
    }
    expect(raised(EV.shiroEars)).toHaveLength(1);
    step(30);
    expect(events.some((e) => e.type === EV.shiroSees && e.data['source'] === 'm27')).toBe(true);
    st.feet = [...AT_VENT];
    step(0.1);
    expect(st.completed).toContain(M27.leave);
  });

  it('P6-080: the plank back from the sill comes with the leave step (not before), its foot is the marker until he is on the unit', () => {
    const before = setup({ current: M27.reveal, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window], region: 'rooftops', feet: ON_SILL });
    before.step(0.5);
    expect(before.st.colliders).toEqual([]);
    before.script.dispose();
    const { st, step } = setup({ current: M27.leave, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window, M27.reveal], region: 'rooftops', feet: ON_SILL });
    step(0.1);
    expect(st.colliders).toEqual(['m27_plank']);
    expect(st.objects).toBe(1);
    expect(st.marker).toEqual([...LEAVE_STEP.plank.at]);
    expect(st.hint).toBe(LEAVE_STEP.plank.hint);
    // Up on the window unit: the step's own marker (the vent behind it) and hint again.
    st.feet = [36.4, 1.18, 13.05];
    step(0.1);
    expect(st.marker).toBe(null);
    expect(st.hint).toBe(null);
    st.feet = [...AT_VENT];
    step(0.1);
    expect(st.completed).toContain(M27.leave);
  });

  it("P7-179: the plank slides in (not a pop) once Haru steps toward the way out, lands with Denki's line; the sill's camera hint", () => {
    expect(plankSlide(0)).toBe(0);
    expect(plankSlide(PLANK_SLIDE.delay)).toBe(0);
    expect(plankSlide(PLANK_SLIDE.delay + PLANK_SLIDE.time / 2)).toBeGreaterThan(0.5);
    expect(plankSlide(PLANK_SLIDE.delay + PLANK_SLIDE.time)).toBe(1);
    for (let t = 0; t < 1; t += 0.05) expect(plankSlide(t + 0.05)).toBeGreaterThanOrEqual(plankSlide(t));
    // From the reveal (seen this run) into the leave step.
    const { st, step, raised, start } = setup({ current: M27.reveal, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window], region: 'rooftops', feet: ON_SILL });
    step(0.1);
    st.done.push(M27.reveal);
    start(M27.leave);
    step(0.1);
    // The collider is there at once; at the reveal's spot no hint (the follow camera behind a rat facing the window) and no push.
    expect(st.colliders).toEqual(['m27_plank']);
    expect(st.camHints).toEqual([]);
    step(1);
    expect(raised(EV.plankPush)).toHaveLength(0);
    // A step west toward the plank: the hint turns the camera to the way out and Denki pushes; the line waits for the slide.
    st.feet = [38.05, 1.12, SILL_AT[2]];
    step(0.05);
    expect(st.camHints).toEqual([{ ...SILL_CAM }]);
    expect(raised(EV.plankPush)).toHaveLength(1);
    expect(raised(EV.plankAcross)).toHaveLength(0);
    step(PLANK_SLIDE.delay + PLANK_SLIDE.time);
    expect(raised(EV.plankAcross)).toHaveLength(1);
    step(1);
    expect(raised(EV.plankAcross)).toHaveLength(1);
    const lines = (m27Dialogue as { dialogues: Record<string, { lines: Array<{ id: string; speaker: string; text: string; trigger: string }> }> }).dialogues['M27_plank']?.lines ?? [];
    expect(lines.map((l) => [l.speaker, l.text, l.trigger])).toEqual([['denki', "Plank's across. Go.", `event:${EV.plankAcross}`]]);
    // Up on the window unit: the hint is cleared (the follow camera again), once.
    st.feet = [36.4, 1.18, 13.05];
    step(0.1);
    expect(st.camHints).toEqual([{ ...SILL_CAM }, null]);
  });

  it('P7-179: a Haru who never turns round still gets the plank, after the wait', () => {
    const { st, step, raised, start } = setup({ current: M27.reveal, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window], region: 'rooftops', feet: ON_SILL });
    step(0.1);
    st.done.push(M27.reveal);
    start(M27.leave);
    step(PLANK_SLIDE.wait - 0.2);
    expect(raised(EV.plankPush)).toHaveLength(0);
    step(0.4 + PLANK_SLIDE.delay + PLANK_SLIDE.time);
    expect(raised(EV.plankPush)).toHaveLength(1);
    expect(raised(EV.plankAcross)).toHaveLength(1);
  });

  it('P7-179: a restart at cp_window (on the sill facing the way out) has the hint at once until the rat moves off its spot', () => {
    const { st, step, raised } = setup({ current: M27.leave, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window, M27.reveal], region: 'rooftops', feet: ON_SILL });
    step(0.1);
    expect(st.camHints).toEqual([{ ...SILL_CAM }]);
    expect(raised(EV.plankPush)).toHaveLength(1);
    st.feet = [ON_SILL[0] + 0.06, ON_SILL[1], ON_SILL[2]];
    step(0.1);
    expect(st.camHints).toEqual([{ ...SILL_CAM }, null]);
  });

  it('Denki at the vent: the firecracker in the pouch and his talk; the end marks the optional when the meter never went red', () => {
    const { st, step, start, raised, events } = setup({ current: M27.denki, done: [M27.alley, M27.ladder, M27.roofs, M27.canyon, M27.tail, M27.window, M27.reveal, M27.leave, M27.vent], region: 'rooftops', feet: AT_VENT });
    step(0.2);
    expect(st.lent).toEqual(['firecracker']);
    expect(raised(EV.denkiVent)).toHaveLength(1);
    step(61);
    expect(st.completed).toContain(M27.denki);
    start(M27.end);
    expect(events.some((e) => e.type === NEVER_RED.id)).toBe(true);
    expect(raised(EV.optionalDone)).toHaveLength(1);
  });

  it("the end talk: Haru's line, Ginko's never red line when earned, then hers", () => {
    const yes = composeFinale(m27Dialogue, true);
    const no = composeFinale(m27Dialogue, false);
    expect(yes.id).toBe(FINALE_ID);
    expect(yes.lines.map((l) => l.id)).toEqual(['M27_229', 'M27_280', 'M27_230']);
    expect(no.lines.map((l) => l.id)).toEqual(['M27_229', 'M27_230']);
  });
});
