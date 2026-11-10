import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { RivalInfo, RivalSpec } from '../../actors/dobu/rival';
import type { PropSpec } from '../../systems/props';
import { BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { PACHINKO_ANCHORS } from '../../world/regions/pachinko/layout';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { CAPSULE } from '../m04/capsule';
import { DUCT } from '../../world/regions/pachinko/layout';
import { AMBUSH, DUCT_STEP, EV, FIVE_HITS, GRUNT_IDS, inBack, KEEP, M20, staffDuctGoal, THIEF_ID } from './data';
import { M20_MISSION } from '../defs/M20';
import { createM20Script, GOT_AWAY } from './script';

/** A fake host for the M20 director: the region, the objective, the rat's feet and mouth, the rivals, what the script did. */
function setup(opts: { current?: string; region?: string; done?: string[]; kept?: string[]; fresh?: boolean } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const st = {
    current: opts.current ?? M20.staff,
    region: opts.region ?? 'pachinko',
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: [...(PACHINKO_ANCHORS['entrance']?.pos as Vec3Tuple)] as Vec3Tuple,
    rivals: [] as RivalSpec[],
    info: [] as RivalInfo[],
    calledOff: [] as string[],
    carry: [] as Array<[string, string | null]>,
    completed: [] as string[],
    kept: new Set<string>(opts.kept ?? []),
    played: [] as string[],
    mouth: null as string | null,
    floor: [] as PropSpec[],
    marker: null as Vec3Tuple | null,
    hint: null as string | null,
  };
  const anchors = { ...PACHINKO_ANCHORS, ...BACK_ALLEY_ANCHORS } as Record<string, { pos: Vec3Tuple }>;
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
    anchor: (n) => anchors[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'entrance',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => st.region,
    done: () => st.done,
    complete: (id) => {
      st.completed.push(id);
      st.done = [...st.done, id];
    },
    carryProp: (spec) => {
      st.mouth = spec.id;
      return () => {
        if (st.mouth === spec.id) st.mouth = null;
      };
    },
    carrying: () => st.mouth,
    addProps: (specs) => {
      st.floor.push(...specs);
      return () => {
        st.floor = st.floor.filter((s) => !specs.includes(s));
        if (specs.some((s) => s.id === st.mouth)) st.mouth = null;
      };
    },
    spawnRivals: (list) => {
      st.rivals.push(...list);
      return () => undefined;
    },
    rivals: () => st.info,
    callOffRivals: (ids) => void st.calledOff.push(...(ids ?? [])),
    rivalCarry: (id, carry) => void st.carry.push([id, carry]),
    setMarker: (p) => {
      st.marker = p;
    },
    setHint: (t) => {
      st.hint = t;
    },
    keep: (k) => void st.kept.add(k),
    kept: (k) => st.kept.has(k),
  };
  const script = createM20Script(host);
  const advance = (id: string): void => {
    st.current = id;
    bus.emit('mission:event', { type: 'objective_start', data: { id, source: 'mission' } });
  };
  return { st, bus, events, script, advance };
}

const step = (s: { script: { step(dt: number): void }; st: { elapsed: number } }, sec = 1 / 60): void => {
  s.st.elapsed += sec;
  s.script.step(sec);
};

const info = (id: string, pos: Vec3Tuple, more: Partial<RivalInfo> = {}): RivalInfo =>
  ({ id, kind: id === THIEF_ID ? 'thief' : 'grunt', group: 'g', mode: 'hunt', pos, yaw: 0, speed: 0, meter: 1, sees: true, phase: 'circle', attack: null, t: 0, strikeIn: null, health: 3, max: 3, token: false, alive: true, dist: 1, blocked: null, gap: null, unseen: 0, hits: 0, bitHaru: 0, dodged: 0, tail: null, run: null, ...more }) as RivalInfo;

const has = (s: ReturnType<typeof setup>, type: string): boolean => s.events.some((e) => e.type === type);

describe('M20 director (P3-035)', () => {
  it('the parlour: the capsule in the mouth, the empty floor line a few meters in, the ambush on the corridor floor', () => {
    const s = setup();
    step(s);
    expect(s.st.mouth).toBe(CAPSULE.id);
    s.st.feet = [8, 0, 2];
    step(s);
    expect(has(s, EV.quiet)).toBe(true);
    expect(s.st.rivals).toEqual([]);
    // Onto the corridor floor (from the staff door): three aware grunts, the capsule falls to the floor, the ambush line.
    s.st.feet = [14.9, 0, 5.6];
    step(s);
    expect(s.st.rivals.map((r) => r.id)).toEqual([...GRUNT_IDS]);
    expect(s.st.rivals.every((r) => r.aware && r.hold === AMBUSH.hold)).toBe(true);
    expect(s.st.mouth).toBe(null);
    expect(s.st.floor.map((p) => p.id)).toEqual([CAPSULE.id]);
    expect(has(s, EV.ambush)).toBe(true);
    // The staff beat ends with the ambush's lines (or at the latest `openMax` s later).
    expect(s.st.completed).toEqual([]);
    s.bus.emit('dialogue:end', { id: 'M20_ambush' });
    step(s);
    expect(s.st.completed).toEqual([M20.staff]);
    s.script.dispose();
  });

  it('P7-173: a rat standing in step 1 ring (its marker, inside the staff door) completes the step; the duct path ends in the zone too', () => {
    const marker = M20_MISSION.objectives.find((o) => o.id === M20.staff)?.marker ?? '';
    const ring = PACHINKO_ANCHORS[marker]?.pos as Vec3Tuple;
    expect(marker).toBe('m20_staff_in');
    // The whole ring (0.25 m round its centre) is on the corridor floor, where the floor test holds.
    for (const [dx, dz] of [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]] as const) expect(inBack([ring[0] + dx, 0, ring[2] + dz]), `${dx} ${dz}`).toBe(true);
    // The old marker (the hall side of the door) is not: standing there did nothing.
    expect(inBack([...(PACHINKO_ANCHORS['staff_door']?.pos as Vec3Tuple)])).toBe(false);
    // The duct path's last marker (down on the staff room floor) is in the zone as well.
    expect(inBack([...DUCT_STEP.onTop.at])).toBe(true);
    const s = setup();
    step(s);
    s.st.feet = [...ring];
    step(s);
    expect(has(s, EV.ambush)).toBe(true);
    for (let i = 0; i < 60 * (AMBUSH.openMax + 0.5) && s.st.completed.length === 0; i++) step(s);
    expect(s.st.completed).toEqual([M20.staff]);
    s.script.dispose();
  });

  it('P5-075: through the duct the marker and hint follow it (its lit end, then the room floor), the door again outside it', () => {
    expect(staffDuctGoal([12.4, DUCT.floor, DUCT.z])).toBe(DUCT_STEP.inDuct);
    expect(staffDuctGoal([19.45, 1.8, 8.3])).toBe(DUCT_STEP.onTop);
    expect(staffDuctGoal([18.4, 0, 8.3])).toBe(null);
    expect(staffDuctGoal([10.85, 1.6, 8.05])).toBe(null);
    const s = setup();
    step(s);
    s.st.feet = [12.4, DUCT.floor, DUCT.z];
    step(s);
    expect(s.st.marker).toEqual([...DUCT_STEP.inDuct.at]);
    expect(s.st.hint).toBe(DUCT_STEP.inDuct.hint);
    s.st.feet = [19.45, 1.8, 8.3];
    step(s);
    expect(s.st.marker).toEqual([...DUCT_STEP.onTop.at]);
    expect(s.st.hint).toBe(DUCT_STEP.onTop.hint);
    // Back on the hall floor (climbed down again): the step's own marker and hint.
    s.st.feet = [8, 0, 2];
    step(s);
    expect(s.st.marker).toBe(null);
    expect(s.st.hint).toBe(null);
    s.script.dispose();
  });

  it('fight: two grunts beaten bring the thief to the capsule on the floor; his pick up is the grab, the grunts run', () => {
    const s = setup();
    step(s);
    s.st.feet = [14.9, 0, 7.0];
    step(s);
    s.bus.emit('dialogue:end', { id: 'M20_ambush' });
    step(s);
    s.advance(M20.ambush);
    step(s);
    s.st.info = GRUNT_IDS.map((id, i) => info(id, [14.9, 0, 7.6 + i * 0.3]));
    s.bus.emit('mission:event', { type: 'dobu_beaten', data: { id: GRUNT_IDS[0] } });
    step(s);
    expect(has(s, EV.gruntDown)).toBe(true);
    expect(s.st.rivals.some((r) => r.id === THIEF_ID)).toBe(false);
    s.bus.emit('mission:event', { type: 'dobu_beaten', data: { id: GRUNT_IDS[1] } });
    step(s);
    const thief = s.st.rivals.find((r) => r.id === THIEF_ID);
    expect(thief).toBeDefined();
    expect(thief?.carry).toBeUndefined();
    expect(thief?.tough).toBe(true);
    expect(thief?.run?.via?.length).toBe(1);
    expect(has(s, EV.grab)).toBe(false);
    // He gets to the capsule: it is his now, the grunts are called off, the grab's lines.
    const spot = thief?.run?.via?.[0] as Vec3Tuple;
    s.st.info = [...s.st.info, info(THIEF_ID, [spot[0] + 0.05, 0, spot[2]], { mode: 'run', run: { s: 2, length: 40, foeS: 0, behind: 1, speed: 2.8, farT: 0, lost: false, done: false, points: [] } })];
    step(s);
    expect(s.st.carry).toEqual([[THIEF_ID, 'capsule']]);
    expect(s.st.floor).toEqual([]);
    expect(s.st.calledOff).toEqual([...GRUNT_IDS]);
    expect(s.events.find((e) => e.type === EV.grab)?.data['why']).toBe('beaten');
    // The fight beat ends with the grab's lines; the HUD marker floats over the thief.
    s.bus.emit('dialogue:end', { id: 'M20_grab' });
    step(s);
    expect(s.st.completed).toContain(M20.ambush);
    expect(s.st.marker?.[1]).toBeGreaterThan(0.3);
    s.script.dispose();
  });

  it('flee: out into the hall through the staff door is the grab too; a capsule taken up again is pulled from his mouth', () => {
    const s = setup({ current: M20.ambush, done: [M20.staff], fresh: false, kept: [KEEP.ran] });
    s.st.feet = [...(PACHINKO_ANCHORS['staff_door']?.pos as Vec3Tuple)];
    step(s);
    s.advance(M20.ambush);
    expect(has(s, EV.retry)).toBe(true);
    s.st.feet = [14.9, 0, 5.6];
    step(s);
    expect(s.st.rivals.filter((r) => r.id.startsWith('dobu_grunt'))).toHaveLength(3);
    // He takes it up again and runs out into the hall: the thief snatches it from his mouth at once.
    s.st.mouth = CAPSULE.id;
    s.st.feet = [13.8, 0, 5.5];
    step(s);
    const thief = s.st.rivals.find((r) => r.id === THIEF_ID);
    expect(thief?.carry).toBe('capsule');
    expect(s.st.mouth).toBe(null);
    expect(s.events.find((e) => e.type === EV.grab)?.data['why']).toBe('fled');
    s.script.dispose();
  });

  it('the chase: far behind is "Where did he go?", back on him "Got you"; the thief getting away is the Lost him fail', () => {
    const s = setup({ current: M20.chase, done: [M20.staff, M20.ambush], fresh: false, kept: [KEEP.ran] });
    s.st.feet = [...(PACHINKO_ANCHORS['m20_chase']?.pos as Vec3Tuple)];
    step(s);
    s.advance(M20.chase);
    // A restart at cp_chase: the thief stands ahead by the staff door with the capsule.
    const thief = s.st.rivals.find((r) => r.id === THIEF_ID);
    expect(thief?.carry).toBe('capsule');
    const run = (behind: number, lost = false) => ({ s: 10, length: 45, foeS: 0, behind, speed: 1, farT: 0, lost, done: false, points: [] });
    s.st.info = [info(THIEF_ID, [6, 0, 6], { mode: 'run', run: run(7.5) })];
    for (let i = 0; i < 120; i++) step(s);
    expect(has(s, EV.lost)).toBe(true);
    expect(has(s, EV.rows)).toBe(true);
    s.st.info = [info(THIEF_ID, [6, 0, 6], { mode: 'run', run: run(3) })];
    step(s);
    expect(has(s, EV.regained)).toBe(true);
    // He gets away (P3-015's lost rule): a raw event the def's onEvent turns into the fail, once the lines are over.
    s.st.info = [info(THIEF_ID, [6, 0, 6], { mode: 'run', run: run(9, true) })];
    s.bus.emit('thief:lost', { id: THIEF_ID, behind: 9, pos: [6, 0, 6] });
    for (let i = 0; i < 60 * 6; i++) step(s);
    expect(s.events.filter((e) => e.type === GOT_AWAY)).toHaveLength(1);
    expect(s.events.find((e) => e.type === GOT_AWAY)?.data['source']).toBe('m20');
    s.script.dispose();
  });

  it('out the back exit the chase beat is done; the alley has him ahead again; his dive ends the alley beat', () => {
    const s = setup({ current: M20.chase, done: [M20.staff, M20.ambush] });
    s.st.feet = [14.9, 0, 9];
    step(s);
    s.advance(M20.chase);
    s.bus.emit('thief:goal', { id: THIEF_ID, behind: 2, lost: false, pos: [14.9, 0, 11.7] });
    expect(s.st.completed).toEqual([M20.chase]);
    s.st.region = 'back_alley';
    s.st.feet = [...(BACK_ALLEY_ANCHORS['arcade_back']?.pos as Vec3Tuple)];
    s.advance(M20.alley);
    s.bus.emit('region:loaded', { id: 'back_alley' } as never);
    step(s);
    const alley = s.st.rivals.filter((r) => r.id === THIEF_ID).at(-1);
    expect(alley?.run?.points.at(-1)?.at[0]).toBeCloseTo(12.5, 1);
    expect(has(s, EV.alley)).toBe(true);
    s.st.feet = [3, 0, 0.2];
    step(s);
    expect(has(s, EV.rain)).toBe(true);
    s.bus.emit('thief:goal', { id: THIEF_ID, behind: 2, lost: false, pos: [12.5, 0, -1.32] });
    expect(has(s, EV.dive)).toBe(true);
    expect(s.st.completed).toEqual([M20.chase, M20.alley]);
    s.script.dispose();
  });

  it('five hits on Dobu-kai rats (kept over restarts) mark the optional with a raw event', () => {
    const s = setup({ current: M20.ambush, done: [M20.staff], kept: [KEEP.ran, KEEP.hit(1), KEEP.hit(2), KEEP.hit(3)], fresh: false });
    step(s);
    s.bus.emit('mission:event', { type: 'bite_hit', data: { target: GRUNT_IDS[0] } });
    expect(s.events.some((e) => e.type === FIVE_HITS.id)).toBe(false);
    // A hit on something else does not count.
    s.bus.emit('mission:event', { type: 'bite_hit', data: { target: 'sack' } });
    s.bus.emit('mission:event', { type: 'lunge_hit', data: { target: GRUNT_IDS[1] } });
    const five = s.events.find((e) => e.type === FIVE_HITS.id);
    expect(five?.data['source']).toBe('m20');
    expect(s.st.kept.has(KEEP.hit(5))).toBe(true);
    s.script.dispose();
  });
});
