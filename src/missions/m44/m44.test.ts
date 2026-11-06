import { describe, expect, it } from 'vitest';
import m44Dialogue from '../../data/dialogue/M44.json';
import missionsJson from '../../../harness/data/missions.json';
import type { PupCounts } from '../../actors/pup/pupLine';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { triggersOf } from '../../narrative/dialogueData';
import { failKind, failToast, PRISONERS_LOST } from '../runtime/retry';
import { M44_MISSION } from '../defs/M44';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { ALL_OUT, EV, LINE, lineTogether, M44, STAFF } from './data';
import { composeFreed, createM44Script, FREED_ID } from './script';

const raw = (missionsJson as { missions: Array<Record<string, unknown>> }).missions.find((m) => m['id'] === 'M44') as Record<string, unknown>;
const counts = (o: Partial<PupCounts> = {}): PupCounts => ({ with: 8, waiting: 0, lost: 0, home: 0, fleeing: 0, total: 8, line: 8, spread: 3, ...o });

interface Rig {
  host: MissionScriptHost;
  bus: EventBus<GameEvents>;
  done: string[];
  cur: { id: string };
  feet: Vec3Tuple;
  events: string[];
  raised: Array<{ type: string; data?: unknown }>;
  spawned: Array<{ follow?: boolean; n: number }>;
  c: PupCounts | null;
}
const rig = (over: Partial<MissionScriptHost> = {}): Rig => {
  const bus = new EventBus<GameEvents>();
  const r: Rig = { bus, done: [], cur: { id: M44.wires }, feet: [12, 0, 8.6], events: [], raised: [], spawned: [], c: null, host: null as unknown as MissionScriptHost };
  bus.on('mission:event', (e) => void r.raised.push({ type: e.type, data: e.data }));
  r.host = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { play: async () => undefined, stop: () => undefined, active: false } as unknown as MissionScriptHost['dialogue'],
    fresh: true,
    elapsed: () => 0,
    guards: () => [],
    keep: () => undefined,
    kept: () => false,
    anchor: () => [1, 0, 1] as Vec3Tuple,
    addObject: () => () => undefined,
    addGnawable: () => () => undefined,
    addColliders: () => () => undefined,
    setMarker: () => undefined,
    tipGuard: () => false,
    feet: () => r.feet,
    current: () => r.cur.id,
    done: () => r.done,
    region: () => 'kujo_facility',
    emit: (type) => void r.events.push(type),
    complete: (id) => {
      r.done.push(id);
    },
    spawnPrisoners: (spec) => {
      r.spawned.push({ ...(spec.follow ? { follow: true } : {}), n: spec.pups.length });
      return () => undefined;
    },
    prisoners: () => r.c,
    ...over,
  } as MissionScriptHost;
  return r;
};

describe('P6-022 M44 Cages', () => {
  it('matches missions.json: start, end, regions, time, weather, era, play as, reward, enemies', () => {
    const [sr, sa] = String(raw['start']).split('.');
    const [er, ea] = String(raw['end']).split('.');
    expect(M44_MISSION.start).toEqual({ region: sr, anchor: sa });
    expect(M44_MISSION.spots?.find((s) => s.objective === M44.floor)).toMatchObject({ region: er, at: ea });
    expect(M44_MISSION.regions).toEqual(raw['regions']);
    expect(M44_MISSION.variant).toEqual({ time: raw['time'], weather: raw['weather'], era: raw['era'] });
    expect(M44_MISSION.playAs).toBe(raw['play_as']);
    expect(M44_MISSION.reward).toBe((raw['reward'] as { cheese: number }).cheese);
    expect(STAFF.map((s) => s.archetype)).toEqual(raw['enemies']);
    expect(M44_MISSION.optional).toMatchObject({ id: ALL_OUT, kind: 'custom' });
    expect(M44_MISSION.cheese).toHaveLength(3);
    expect(M44_MISSION.checkpoints).toHaveLength(3);
  });

  it('every event: trigger of M44.json is raised by the script, or is a real event of the game', () => {
    const triggers = Object.keys(triggersOf(m44Dialogue)).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    const real = new Set<string>([...Object.values(EV), 'wire:cut', 'cages:open', 'prisoners:ride', 'prisoners:called', 'escort:grabbed', 'sprinklers_on', 'detected']);
    expect(triggers.filter((t) => !real.has(t))).toEqual([]);
  });

  it('the talk at the trap is the freed lines, then the blue boat', () => {
    const d = composeFreed(m44Dialogue);
    expect(d.id).toBe(FREED_ID);
    expect(d.lines.map((l) => l.id).slice(0, 4)).toEqual(['M44_080', 'M44_090', 'M44_100', 'M44_110']);
    expect(d.lines.map((l) => l.id).slice(-3)).toEqual(['M44_120', 'M44_130', 'M44_140']);
  });

  it('the wires end at cages:open, the wheel at sprinklers_on, and the line stands in the aisle from then on', () => {
    const r = rig();
    const s = createM44Script(r.host);
    s.step(0.016);
    r.bus.emit('cages:open', { by: 'cable_blue', pos: [9, 0, 8] });
    expect(r.done).toEqual([M44.wires]);
    r.done.length = 0;
    r.cur.id = M44.valve;
    s.step(0.016);
    expect(r.spawned).toEqual([]);
    r.bus.emit('mission:event', { type: 'sprinklers_on', data: { rooms: [] } });
    expect(r.done).toEqual([M44.valve]);
    expect(r.spawned).toEqual([{ n: 8 }]);
    s.dispose();
  });

  it('a grab counts; the fifth fails the run with prisoners_lost, at four left it runs on', () => {
    const r = rig();
    r.cur.id = M44.belt;
    r.done.push(M44.wires, M44.valve, M44.north, M44.lock, M44.talk, M44.fuse, M44.gather);
    const s = createM44Script(r.host);
    s.step(0.016);
    for (let i = 1; i <= 4; i++) r.bus.emit('escort:grabbed', { id: `prisoner_${i}`, by: 'x', how: 'grab' });
    // The same rat again is not a new loss.
    r.bus.emit('escort:grabbed', { id: 'prisoner_4', by: 'x', how: 'grab' });
    expect(r.raised.some((e) => e.type === 'prisoners_lost')).toBe(false);
    expect(r.events.filter((e) => e === 'line_count')).toHaveLength(4);
    expect(r.events).toContain(EV.escortLow);
    r.bus.emit('escort:grabbed', { id: 'prisoner_5', by: 'x', how: 'grab' });
    expect(r.raised.find((e) => e.type === 'prisoners_lost')?.data).toMatchObject({ source: 'm44', left: LINE.total - LINE.failAt });
    s.dispose();
  });

  it('the fail reason has its own toast, and the mission fails on it', () => {
    expect(failKind(PRISONERS_LOST)).toBe('prisoners_lost');
    expect(failToast(PRISONERS_LOST)).toBe('Too few prisoners left');
    const fails: string[] = [];
    M44_MISSION.onEvent?.({ type: 'prisoners_lost' }, { fail: (x: string) => void fails.push(x) } as never);
    expect(fails).toEqual([PRISONERS_LOST]);
  });

  it('the optional is marked at the warehouse floor with none lost, and not with one lost', () => {
    for (const lost of [0, 1]) {
      const r = rig({ region: () => 'harbor', anchor: () => [12.4, 0, 9.5] as Vec3Tuple });
      r.cur.id = M44.floor;
      r.feet = [12.4, 0, 9.5];
      r.c = counts({ lost, line: 8 - lost });
      const s = createM44Script(r.host);
      if (lost) r.bus.emit('escort:grabbed', { id: 'prisoner_1', by: 'x', how: 'grab' });
      s.step(0.016);
      s.step(0.016);
      expect(r.raised.some((e) => e.type === ALL_OUT)).toBe(lost === 0);
      s.dispose();
    }
  });

  it('the link waits for every rat left, close together', () => {
    const link = { via: 'loading_dock', to: 'harbor' } as never;
    const gate = M44_MISSION.travelGate;
    expect(gate?.(link, { done: [M44.belt], active: [], prisoners: counts() })).toBe(true);
    expect(gate?.(link, { done: [], active: [], prisoners: counts() })).toBe(false);
    expect(gate?.(link, { done: [M44.belt], active: [], prisoners: counts({ spread: 7 }) })).toBe(false);
    expect(gate?.(link, { done: [M44.belt], active: [], prisoners: counts({ lost: 2, line: 6 }) })).toBe(true);
    expect(gate?.(link, { done: [M44.belt], active: [], prisoners: counts({ lost: 2, line: 5 }) })).toBe(false);
    expect(lineTogether(null)).toBe(false);
  });
});
