import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import { LINE, ROOFTOPS_ANCHORS } from '../../world/regions/rooftops/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CP_BALL, EV, KEEP, M22, NEST_DROP, NO_CROW_HIT, SHINIES, shinyHome } from './data';
import { createM22Script } from './script';

/** A fake host for the M22 director: the objective, the rat's feet and carry, what the script laid and raised. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; cp?: string } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M22.ring,
    done: opts.done ?? ([M22.shade] as string[]),
    elapsed: 0,
    feet: [...(ROOFTOPS_ANCHORS['laundry_roof']?.pos as Vec3Tuple)] as Vec3Tuple,
    carrying: null as string | null,
    kept: new Set<string>(opts.kept ?? []),
    laid: [] as PropSpec[],
    removed: [] as string[],
    interactables: [] as Interactable[],
    objects: 0,
    carried: [] as PropSpec[],
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { active: false, play: (): Promise<boolean> => Promise.resolve(true) },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: (n) => (ROOFTOPS_ANCHORS as Record<string, { pos: Vec3Tuple }>)[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => opts.cp ?? 'laundry_roof',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'rooftops',
    done: () => st.done,
    complete: () => undefined,
    addProps: (specs) => {
      st.laid.push(...specs);
      return () => void st.removed.push(...specs.map((s) => s.id));
    },
    carrying: () => st.carrying,
    carryProp: (spec) => {
      st.carried.push(spec);
      st.carrying = spec.id;
      return () => void st.removed.push(spec.id);
    },
    addObject: () => {
      st.objects++;
      return () => undefined;
    },
    addInteractable: (i) => {
      st.interactables.push(i);
      return () => undefined;
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
    setMarker: () => undefined,
  };
  const script = createM22Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  return { bus, st, script, step, events, raised: (type: string) => events.filter((e) => e.type === type) };
}

describe('M22 director (P4-027)', () => {
  it('P4-064: the ball picked up on its step raises the cp_ball zone; a restart there gives the ball into the mouth, never a second one in the gutter', () => {
    const t = setup({ current: M22.ball, done: [M22.shade, M22.ring, M22.cap, M22.bridge] });
    t.step();
    t.bus.emit('item:pickup', { id: SHINIES.ball.prop, bulky: false });
    expect(t.events.filter((e) => e.type === 'checkpoint').map((e) => e.data['id'])).toEqual([CP_BALL.zone]);
    // A pickup on another step (the cap) raises nothing.
    const c = setup({ current: M22.cap, done: [M22.shade, M22.ring] });
    c.step();
    c.bus.emit('item:pickup', { id: SHINIES.cap.prop, bulky: false });
    expect(c.events.filter((e) => e.type === 'checkpoint')).toEqual([]);

    const r = setup({ current: M22.ball, done: [M22.shade, M22.ring, M22.cap, M22.bridge], fresh: false, cp: CP_BALL.anchor });
    r.st.feet = [...(ROOFTOPS_ANCHORS[CP_BALL.anchor]?.pos as Vec3Tuple)] as Vec3Tuple;
    r.step();
    expect(r.st.carried.map((s) => s.id)).toEqual([SHINIES.ball.prop]);
    expect(r.st.laid.filter((s) => s.id === SHINIES.ball.prop)).toEqual([]);
    // The ring and the cap were given (their steps done): in the nest, not laid again.
    expect(r.st.laid).toEqual([]);
    // A restart at cp_bridge (the way out): the ball lies in its gutter, nothing in the mouth.
    const b = setup({ current: M22.bridge, done: [M22.shade, M22.ring, M22.cap], fresh: false, cp: 'cable_bridge' });
    b.step();
    expect(b.st.carried).toEqual([]);
    expect(b.st.laid.some((s) => s.id === SHINIES.ball.prop)).toBe(true);
  });

  it('lays the three shiny things at home on the rooftops and opens the nest only for the one the objective asks for', () => {
    const t = setup();
    t.step();
    expect(t.st.laid.map((s) => s.id).sort()).toEqual([SHINIES.ball.prop, SHINIES.cap.prop, SHINIES.ring.prop].sort());
    const ring = t.st.laid.find((s) => s.id === SHINIES.ring.prop);
    expect(ring?.carry).toBeDefined();
    expect(Math.hypot((ring?.pos[0] ?? 0) - shinyHome('ring')[0], (ring?.pos[2] ?? 0) - shinyHome('ring')[2])).toBeLessThan(1e-6);
    const nest = t.st.interactables.find((i) => i.id === NEST_DROP);
    expect(nest?.acceptsCarry).toBe(true);
    expect(nest?.enabled?.()).toBe(false);
    t.st.carrying = SHINIES.cap.prop;
    expect(nest?.enabled?.()).toBe(false);
    t.st.carrying = SHINIES.ring.prop;
    expect(nest?.enabled?.()).toBe(true);
    t.script.dispose();
  });

  it('after a restart, the ones given stay in the nest (not laid again)', () => {
    const t = setup({ current: M22.bridge, done: [M22.shade, M22.ring, M22.cap], fresh: false, kept: [KEEP.ran] });
    t.step();
    expect(t.st.laid.map((s) => s.id)).toEqual([SHINIES.ball.prop]);
    expect(t.st.objects).toBe(2);
    expect(t.raised(EV.retry)).toHaveLength(1);
    t.script.dispose();
  });

  it('a shiny thing dropped over a street gap goes back where it was found', () => {
    const t = setup({ current: M22.ball, done: [M22.shade, M22.ring, M22.cap, M22.bridge] });
    t.step();
    t.bus.emit('item:pickup', { id: SHINIES.ball.prop, bulky: false });
    t.bus.emit('item:drop', { id: SHINIES.ball.prop, pos: [17.0, 0.9, 10.0] });
    const before = t.st.laid.length;
    t.step(1.0);
    expect(t.st.laid.length).toBe(before);
    t.step(0.4);
    expect(t.st.laid.length).toBe(before + 1);
    const back = t.st.laid.at(-1);
    expect(back?.id).toBe(SHINIES.ball.prop);
    expect(Math.hypot((back?.pos[0] ?? 0) - shinyHome('ball')[0], (back?.pos[2] ?? 0) - shinyHome('ball')[2])).toBeLessThan(1e-6);
    expect(t.raised(EV.shinyBack)).toHaveLength(1);
    // One dropped on a roof stays where it fell.
    t.bus.emit('item:drop', { id: SHINIES.ball.prop, pos: [19.5, 0.0, 10.6] });
    t.step(2);
    expect(t.st.laid.length).toBe(before + 1);
    t.script.dispose();
  });

  it('raises each pickup once and three_shinies when the third is in the mouth', () => {
    const t = setup({ current: M22.ball, done: [M22.shade, M22.ring, M22.cap, M22.bridge] });
    t.step();
    t.bus.emit('item:pickup', { id: SHINIES.ball.prop, bulky: false });
    t.bus.emit('item:drop', { id: SHINIES.ball.prop, pos: [19.5, 0, 10.6] });
    t.bus.emit('item:pickup', { id: SHINIES.ball.prop, bulky: false });
    expect(t.raised(SHINIES.ball.event)).toHaveLength(1);
    // The ring and the cap were given before this run of the script: the ball is the third.
    expect(t.raised(EV.threeShinies)).toHaveLength(1);
    t.script.dispose();
  });

  it('the optional: no crow hit raises no_crow_hit at the end talk; a hit (kept over restarts) never does', () => {
    const clean = setup({ current: M22.ball });
    clean.step();
    clean.st.current = M22.end;
    clean.bus.emit('mission:event', { type: 'objective_start', data: { id: M22.end, source: 'mission' } });
    expect(clean.events.some((e) => e.type === NO_CROW_HIT.id && e.data['source'] === 'm22')).toBe(true);
    clean.script.dispose();

    const hit = setup({ current: M22.cap });
    hit.step();
    hit.bus.emit('mission:event', { type: 'crow_hit', data: { by: 'crow_b' } });
    expect(hit.st.kept.has(KEEP.hit)).toBe(true);
    hit.script.dispose();
    const later = setup({ current: M22.ball, kept: [KEEP.hit, KEEP.ran], fresh: false });
    later.step();
    later.st.current = M22.end;
    later.bus.emit('mission:event', { type: 'objective_start', data: { id: M22.end, source: 'mission' } });
    expect(later.events.some((e) => e.type === NO_CROW_HIT.id)).toBe(false);
    later.script.dispose();
  });

  it('names the line walked: the laundry line, then the lagged pipe', () => {
    const t = setup();
    t.step();
    t.st.feet = [3.0, 1.25, LINE.z];
    t.bus.emit('player:mode', { from: 'ground', to: 'balance', reason: 'walk_on' });
    t.st.feet = [10.0, 1.25, LINE.z];
    t.bus.emit('player:mode', { from: 'ground', to: 'balance', reason: 'walk_on' });
    expect(t.raised(EV.laundryLine)).toHaveLength(1);
    expect(t.raised(EV.balancePipe)).toHaveLength(1);
    t.script.dispose();
  });
});
