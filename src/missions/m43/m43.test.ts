import { describe, expect, it } from 'vitest';
import m43Dialogue from '../../data/dialogue/M43.json';
import missionsJson from '../../../harness/data/missions.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { triggersOf } from '../../narrative/dialogueData';
import { M43_MISSION } from '../defs/M43';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { DUCT_END_X, EV, GAS_END_X, LAB_END_X, M43, STAFF } from './data';
import { BRIEF_ID, composeFinale, createM43Script, FINALE_ID } from './script';

const raw = (missionsJson as { missions: Array<Record<string, unknown>> }).missions.find((m) => m['id'] === 'M43') as Record<string, unknown>;

interface Rig {
  host: MissionScriptHost;
  bus: EventBus<GameEvents>;
  done: string[];
  cur: { id: string };
  feet: Vec3Tuple;
  events: string[];
  said: string[];
}
const rig = (over: Partial<MissionScriptHost> = {}): Rig => {
  const bus = new EventBus<GameEvents>();
  const r: Rig = { bus, done: [], cur: { id: M43.duct }, feet: [1.3, 3.3, 4.5], events: [], said: [], host: null as unknown as MissionScriptHost };
  r.host = {
    ...scriptHostDefaults(),
    bus,
    dialogue: { play: async (d: { id: string }) => void r.said.push(d.id), stop: () => undefined, active: false } as unknown as MissionScriptHost['dialogue'],
    fresh: true,
    elapsed: () => 0,
    guards: () => [],
    keep: () => undefined,
    kept: () => false,
    anchor: () => null,
    addObject: () => () => undefined,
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
    ...over,
  } as MissionScriptHost;
  return r;
};

describe('P6-017 M43 Kujo Facility', () => {
  it('matches missions.json: start, end, regions, time, weather, era, play as, reward, enemies', () => {
    const [sr, sa] = String(raw['start']).split('.');
    expect(M43_MISSION.start).toEqual({ region: sr, anchor: sa });
    expect(M43_MISSION.spots?.find((s) => s.objective === M43.tetsu)?.at).toBe(String(raw['end']).split('.')[1]);
    expect(M43_MISSION.regions).toEqual(raw['regions']);
    expect(M43_MISSION.variant).toEqual({ time: raw['time'], weather: raw['weather'], era: raw['era'] });
    expect(M43_MISSION.playAs).toBe(raw['play_as']);
    expect(M43_MISSION.reward).toBe((raw['reward'] as { cheese: number }).cheese);
    expect(STAFF.map((s) => s.archetype)).toEqual((raw['enemies'] as string[]).filter((e) => e === 'kujo_staff'));
    expect(M43_MISSION.optional).toMatchObject({ kind: 'never_detected' });
    expect(M43_MISSION.cheese).toHaveLength(3);
    expect(M43_MISSION.checkpoints.length).toBeGreaterThanOrEqual(1);
    expect(M43_MISSION.checkpoints.length).toBeLessThanOrEqual(3);
  });

  it('every event: trigger of M43.json is raised by the script (a raw event, or the real gas:phase bus event)', () => {
    const triggers = Object.keys(triggersOf(m43Dialogue)).filter((t) => t.startsWith('event:')).map((t) => t.slice(6));
    const known = new Set<string>([...Object.values(EV), 'gas:phase']);
    expect(triggers.filter((t) => !known.has(t))).toEqual([]);
  });

  it('Karasu speaks in person with a way out for a rat who walks on; Tetsu in person; the rest off screen or Haru', () => {
    const lines = Object.values(m43Dialogue.dialogues).flatMap((d) => d.lines as Array<{ id: string; speaker: string; offscreen?: string; away?: string }>);
    for (const l of lines.filter((x) => x.speaker === 'karasu')) expect(l.away, l.id).toBe('unseen');
    expect(lines.filter((l) => l.speaker === 'tetsu' && l.offscreen).length).toBe(0);
    for (const l of lines.filter((x) => x.speaker === 'ginko' || x.speaker === 'denki')) expect(l.offscreen, l.id).toBeTruthy();
    expect((M43_MISSION.cast ?? []).map((c) => c.who).sort()).toEqual(['karasu', 'tetsu']);
  });

  it('a clean run adds Ginko\'s line to the finale; a seen run does not', () => {
    const ids = (clean: boolean): string[] => composeFinale(m43Dialogue, clean).lines.map((l) => l.id ?? '');
    expect(ids(true).at(-1)).toBe('M43_340');
    expect(ids(false)).not.toContain('M43_340');
    expect(ids(false).slice(0, 3)).toEqual(['M43_230', 'M43_240', 'M43_250']);
    expect(FINALE_ID).not.toBe(BRIEF_ID);
  });

  it('no route skips a step: each zone ends its step by x alone, on the floor or up on the duct; a fall off the duct ends the first', () => {
    for (const [step, feet, want] of [
      [M43.duct, [DUCT_END_X + 0.05, 3.3, 4.5], true],
      [M43.duct, [2, 3.3, 4.5], false],
      [M43.duct, [2, 0, 7], true],
      [M43.lab, [LAB_END_X + 0.01, 0, 4.5], true],
      [M43.lab, [LAB_END_X + 0.01, 3.3, 4.5], true],
      [M43.lab, [8, 0, 4.5], false],
      [M43.gas, [GAS_END_X + 0.01, 0, 4.5], true],
      [M43.gas, [GAS_END_X + 0.01, 3.3, 4.5], true],
      [M43.gas, [14.9, 0, 3.5], false],
    ] as Array<[string, Vec3Tuple, boolean]>) {
      const r = rig();
      r.cur.id = step;
      r.feet = feet;
      const s = createM43Script(r.host);
      s.step?.(1 / 60);
      expect(r.done.includes(step), `${step} at ${feet.join(',')}`).toBe(want);
      s.dispose?.();
    }
  });

  it('a camera alert is the alarm and a detection: the room\'s men are tipped to the spot', () => {
    const tipped: string[] = [];
    const emitted: Array<{ type: string; data?: unknown }> = [];
    const r = rig({ tipGuard: (id) => (tipped.push(id), true) });
    r.feet = [6, 0, 7];
    r.cur.id = M43.lab;
    r.bus.on('mission:event', (e) => void emitted.push(e));
    const s = createM43Script(r.host);
    s.step?.(1 / 60);
    r.bus.emit('mission:event', { type: 'camera_spotted', data: { by: 'cam_lab', pos: [6, 0, 7] } });
    expect(tipped.sort()).toEqual(['kujo_hood', 'kujo_lab_n']);
    expect(r.events).toContain(EV.alarm);
    expect(emitted.some((e) => e.type === 'detected' && (e.data as { by?: string }).by === 'cam_lab')).toBe(true);
    s.dispose?.();
  });
});
