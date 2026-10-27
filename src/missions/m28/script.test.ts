import { describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { Interactable } from '../../systems/interact';
import type { PropSpec } from '../../systems/props';
import type { FlowZone } from '../../systems/water';
import type { ColliderDesc } from '../../physics/colliders';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CLOCK_SECONDS, DRAIN, EV, FLOOD, FLOOD_SPARE, KEEP, LAST_PUP_AT, M28, PUP_SPOTS, SHRINE_DELIVER, VAN_AFTER, VAN_HOLD } from './data';
import { createM28Script } from './script';

vi.setConfig({ testTimeout: 120_000 }); // the pups' bodies are meshed once (about 0.4 s a look)

/** A fake host for the M28 director: the objective, the flood clock, the rat's feet and carry, what it lays in the den. */
function setup(opts: { current?: string; done?: string[]; left?: number | null; kept?: string[]; fresh?: boolean } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const rises: Array<GameEvents['water:rise']> = [];
  bus.on('water:rise', (e) => rises.push(e));
  const st = {
    current: opts.current ?? M28.pup1,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    left: opts.left === undefined ? CLOCK_SECONDS : opts.left,
    feet: [-2.1, 0, 1.0] as Vec3Tuple,
    carrying: null as string | null,
    kept: new Set<string>(opts.kept ?? []),
    laid: [] as PropSpec[],
    interactables: [] as Interactable[],
    colliders: [] as ColliderDesc[],
    completed: [] as string[],
    staged: [] as Array<Record<string, unknown> | null>,
    water: new Map<string, FlowZone>(),
    played: [] as string[],
    objects: 0,
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue: {
      active: false,
      play: (id: string): Promise<boolean> => {
        st.played.push(id);
        return Promise.resolve(true);
      },
    },
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: () => null,
    placePlayer: () => true,
    checkpointAnchor: () => 'spawn_nest',
    current: () => st.current,
    elapsed: () => st.elapsed,
    timerLeft: (id) => (id === M28.flood ? st.left : null),
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'den',
    done: () => st.done,
    complete: (id) => void st.completed.push(id),
    addProps: (specs) => {
      st.laid.push(...specs);
      return () => undefined;
    },
    addObject: () => {
      st.objects++;
      return () => undefined;
    },
    carrying: () => st.carrying,
    addInteractable: (i) => {
      st.interactables.push(i);
      return () => undefined;
    },
    addColliders: (descs) => {
      st.colliders.push(...descs);
      return () => undefined;
    },
    stageRegion: (a) => void st.staged.push(a),
    setWater: (z) => void st.water.set(z.id, z),
    removeWater: (id) => void st.water.delete(id),
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
  };
  const script = createM28Script(host);
  const step = (sec = 1 / 60): void => {
    st.elapsed += sec;
    if (typeof st.left === 'number') st.left = Math.max(0, st.left - sec);
    script.step(sec);
  };
  const objective = (id: string): void => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
  };
  /** The runtime's order: the delivery completes the pup objective and starts the next, then the script hears `item:deliver`. */
  const deliver = (id: string, next: string): void => {
    st.done.push(st.current);
    objective(next);
    bus.emit('item:deliver', { id, at: SHRINE_DELIVER });
  };
  const raised = (type: string): number => events.filter((e) => e.type === type).length;
  return { st, step, script, objective, deliver, events, raised, rises };
}

describe('M28 director (P4-032)', () => {
  it('lays the den: the nest pups out, the boards, four floating pups, the dais spot, the drain current; the water rises on the clock', () => {
    const t = setup({ left: CLOCK_SECONDS - 40 });
    t.step();
    expect(t.st.staged).toContainEqual({ nestPups: false });
    expect(t.st.colliders.map((c) => c.tag)).toEqual(['m28_board_shrine', 'm28_board_chest_w', 'm28_board_chest_e', 'm28_board_pantry']);
    expect(t.st.laid.map((p) => p.id)).toEqual(PUP_SPOTS.map((p) => p.id));
    for (const p of t.st.laid) expect(p.floats?.draft).toBeGreaterThan(0);
    expect(t.st.interactables.map((i) => i.id)).toEqual([SHRINE_DELIVER]);
    // The water from the clock: a rise 0 to 0.45 m over 270 s, 40 s already run.
    const r = t.rises[0];
    expect(r?.rise).toEqual({ ...FLOOD });
    expect(r?.t).toBeCloseTo(40, 1);
    const cur = t.st.water.get(DRAIN.id);
    expect(cur?.strength).toBe(DRAIN.strength);
    expect(cur?.dir).toEqual([0, -1]);
    expect((cur?.depth ?? 0) + (cur?.floorY ?? 0)).toBeCloseTo(0.45 * (40 / 270), 2);
    // The fresh start's opening and the optional's line; the spot takes a pup only while one is carried.
    expect(t.raised(EV.optionalGoal)).toBe(1);
    const spot = t.st.interactables[0];
    expect(spot?.enabled?.()).toBe(false);
    t.st.carrying = PUP_SPOTS[0]?.id ?? null;
    expect(spot?.enabled?.()).toBe(true);
    t.script.dispose();
  });

  it('a pup set down sleeps on the dais and says which; the fourth stops the clock and earns the spare in time', () => {
    const t = setup();
    t.step();
    for (const [n, next] of [[1, M28.pup2], [2, M28.pup3], [3, M28.drain]] as const) {
      const id = PUP_SPOTS[n - 1]?.id ?? '';
      t.st.carrying = id;
      t.deliver(id, next);
      t.st.carrying = null;
      expect(t.raised(EV.pupSaved(n))).toBe(1);
      t.step();
    }
    expect(t.raised(EV.pupOnShelf)).toBe(3);
    // The fourth with 100 s left: the clock completes, the water holds, the raw flood_spare for the def's onEvent.
    t.st.done.push(M28.drain);
    t.objective(M28.last);
    t.step();
    t.st.left = 100;
    t.st.carrying = PUP_SPOTS[3]?.id ?? null;
    t.deliver(PUP_SPOTS[3]?.id ?? '', M28.end);
    expect(t.st.completed).toContain(M28.flood);
    expect(t.rises.at(-1)?.hold).toBeGreaterThan(0);
    expect(t.raised(FLOOD_SPARE.id)).toBe(1);
    expect(t.raised(EV.optionalDone)).toBe(1);
    expect(t.st.kept.has(KEEP.spare)).toBe(true);
    expect(t.raised(EV.cutsceneBasket)).toBe(1);
    t.script.dispose();
  });

  it('the fourth with under 30 s left: no spare', () => {
    const t = setup({ current: M28.last, done: [M28.pup1, M28.pup2, M28.pup3, M28.drain] });
    t.step();
    t.st.left = 12;
    t.st.carrying = PUP_SPOTS[3]?.id ?? null;
    t.deliver(PUP_SPOTS[3]?.id ?? '', M28.end);
    expect(t.st.completed).toContain(M28.flood);
    expect(t.raised(FLOOD_SPARE.id)).toBe(0);
    t.script.dispose();
  });

  it('beat 3: the cry, the try at the drain mouth thrown back, the van over the grate, then the beat ends', () => {
    const t = setup({ current: M28.pup3, done: [M28.pup1, M28.pup2] });
    t.step();
    t.objective(M28.drain);
    t.step(3);
    expect(t.raised(EV.kittenCry)).toBe(1);
    // Swimming in the current at the mouth (the feet under the surface).
    t.st.feet = [DRAIN.at[0], 0.0, DRAIN.box.min[1] + 0.05];
    for (let i = 0; i < 90; i++) t.step();
    expect(t.raised(EV.drainCurrent)).toBe(1);
    expect(t.raised(EV.vanArrives)).toBe(0);
    t.step(VAN_AFTER);
    t.step();
    expect(t.raised(EV.vanArrives)).toBe(1);
    expect(t.st.staged).toContainEqual({ van: true });
    expect(t.st.completed).not.toContain(M28.drain);
    t.step(VAN_HOLD);
    t.step();
    expect(t.st.completed).toContain(M28.drain);
    t.script.dispose();
  });

  it('beat 4: the last pup is swept into the water by the drain (unless it is in the mouth)', () => {
    const t = setup({ current: M28.drain, done: [M28.pup1, M28.pup2, M28.pup3] });
    t.step();
    const before = t.st.laid.length;
    t.objective(M28.last);
    expect(t.raised(EV.lastPupAdrift)).toBe(1);
    const swept = t.st.laid.slice(before);
    expect(swept).toHaveLength(1);
    expect(swept[0]?.pos[0]).toBeCloseTo(LAST_PUP_AT[0], 3);
    expect(swept[0]?.pos[2]).toBeCloseTo(LAST_PUP_AT[2], 3);
    t.script.dispose();
  });

  it('a restart after a fail plays "The water took them" and "Hold on"; a fresh start does not', () => {
    const r = setup({ fresh: false, kept: [KEEP.ran], current: M28.pup3, done: [M28.pup1, M28.pup2] });
    expect(r.raised(EV.failed)).toBe(1);
    expect(r.raised(EV.retry)).toBe(1);
    r.script.dispose();
    const f = setup();
    expect(f.raised(EV.failed)).toBe(0);
    f.script.dispose();
  });
});
