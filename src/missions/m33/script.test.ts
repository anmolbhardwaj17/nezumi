import { describe, expect, it } from 'vitest';
import m33Dialogue from '../../data/dialogue/M33.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import type { RivalInfo } from '../../actors/dobu/rival';
import { STORM_DRAINS_ANCHORS } from '../../world/regions/storm_drains/layout';
import { REACH_ANCHORS } from '../../world/regions/storm_drains/reachLayout';
import { DECK, FORT_ANCHORS } from '../../world/regions/storm_drains/fortLayout';
import { triggersOf } from '../../narrative/dialogueData';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { GATE_MOUTH } from '../junkGate';
import { gateMarker, M31 } from '../m31/data';
import { EV, GORI_ID, KEEP, LEDGER_PROP, M33, ORDER, tunnelMarker } from './data';
import { backTurned, BRIEF_ID, composeBrief, composeFinale, createM33Script, FINALE_ID } from './script';

const ANCHORS = { ...STORM_DRAINS_ANCHORS, ...REACH_ANCHORS, ...FORT_ANCHORS };
const at = (n: string): Vec3Tuple => [...(ANCHORS[n]?.pos as Vec3Tuple)];

/** A fake host for the M33 director: the objective (advanced by `complete`), the feet, the mouth, the camp's rats. */
function setup(opts: { current?: string; done?: string[]; kept?: string[]; fresh?: boolean; feet?: Vec3Tuple; carrying?: string | null } = {}) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: Record<string, unknown> }> = [];
  bus.on('mission:event', (e) => events.push({ type: e.type, data: (e.data ?? {}) as Record<string, unknown> }));
  const said: string[] = [];
  const st = {
    current: (opts.current ?? M33.brief) as string | null,
    done: opts.done ?? ([] as string[]),
    elapsed: 0,
    feet: (opts.feet ?? at('entrance_grate')) as Vec3Tuple,
    kept: new Set<string>(opts.kept ?? []),
    carrying: opts.carrying ?? null,
    taken: [] as string[],
    rivals: [] as RivalInfo[],
    spawned: 0,
    hint: null as string | null,
  };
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
    anchor: (n) => ANCHORS[n]?.pos ?? null,
    placePlayer: () => true,
    checkpointAnchor: () => 'entrance_grate',
    current: () => st.current,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
    region: () => 'storm_drains',
    done: () => st.done,
    complete: (id) => {
      if (st.current !== id) return;
      st.done = [...st.done, id];
      const next = ORDER[ORDER.indexOf(id as (typeof ORDER)[number]) + 1] ?? null;
      st.current = next;
      bus.emit('mission:event', { type: 'objective_complete', data: { id, source: 'mission' } });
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
    spawnRivals: () => {
      st.spawned++;
      return () => undefined;
    },
    rivals: () => st.rivals,
    setHint: (t) => void (st.hint = t),
  };
  const script = createM33Script(host);
  const step = (sec = 1 / 60): void => {
    for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
      st.elapsed += 1 / 60;
      script.step(1 / 60);
    }
  };
  const raised = (type: string) => events.filter((e) => e.type === type);
  return { bus, st, script, step, events, raised, said };
}

const rival = (o: Partial<RivalInfo>): RivalInfo => ({ id: 'r', kind: 'grunt', group: 'camp', mode: 'patrol', pos: [0, DECK, 0], yaw: 0, speed: 1, meter: 0, sees: false, phase: 'idle', attack: null, t: 0, strikeIn: null, health: 5, max: 5, token: false, alive: true, dist: null, blocked: null, gap: null, unseen: 0, hits: 0, bitHaru: 0, dodged: 0, shieldBlocked: 0, parried: 0, stunned: false, stun: 0, flash: { kind: 'none', k: 0 }, hitAgo: null, guard: false, blocks: 0, engaged: false, tail: null, run: null, ...o }) as RivalInfo;

describe('M33 director (P5-014)', () => {
  it('composes the brief (Denki in person, his block lesson) and the end talk (the bonus only without a takedown)', () => {
    expect(composeBrief(m33Dialogue).lines.map((l) => l.id)).toEqual(['M33_010', 'M33_020', 'M33_030', 'M33_035', 'M33_037']);
    expect(composeFinale(m33Dialogue, true).lines.map((l) => l.id)).toEqual(['M33_170', 'M33_180', 'M33_220', 'M33_230', 'M33_240', 'M33_290']);
    expect(composeFinale(m33Dialogue, false).lines.map((l) => l.id)).not.toContain('M33_290');
    expect([BRIEF_ID, FINALE_ID]).toEqual(['M33_brief', 'M33_end_final']);
  });

  it('every event trigger of M33.json is one the script raises (the P5-014 renames)', () => {
    const raisedBy = new Set<string>([...Object.values(EV), 'grunt_waking']);
    const file = m33Dialogue as { barks?: Array<{ trigger: string }> };
    const all = [...Object.keys(triggersOf(m33Dialogue)), ...(file.barks ?? []).map((b) => b.trigger)];
    for (const t of all) if (t.startsWith('event:')) expect(raisedBy.has(t.slice(6)), t).toBe(true);
  });

  it('a lone grunt walking away is the takedown lesson; a pair, a grunt facing Haru or a far one is not', () => {
    const feet: Vec3Tuple = [0, DECK, 0];
    // Walking north (yaw PI faces -z) with Haru 1 m south of it: its back.
    const g = rival({ id: GORI_ID, pos: [0, DECK, -1], yaw: Math.PI });
    expect(backTurned(g, feet, [])).toBe(true);
    expect(backTurned({ ...g, yaw: 0 }, feet, [])).toBe(false);
    expect(backTurned({ ...g, pos: [0, DECK, -3] }, feet, [])).toBe(false);
    expect(backTurned({ ...g, speed: 0 }, feet, [])).toBe(false);
    expect(backTurned(g, feet, [{ pos: [0, DECK, -1.6] }])).toBe(false);
  });

  it('judges the canal (the north quay), the junk gate (past the jamb) and home (current_channel with the ledger only)', () => {
    const h = setup({ current: M33.canal, done: [M33.brief, M33.tunnel] });
    h.st.feet = [0.42, 0.14, -13.5];
    h.step(0.1);
    expect(h.st.current).toBe(M33.canal);
    h.st.feet = at('ferry_north');
    h.st.feet[2] = -14.3;
    h.step(0.1);
    expect(h.st.current).toBe(M33.culvert);
    h.st.current = M33.gate;
    h.st.feet = at('fort_door');
    h.step(0.1);
    expect(h.st.current).toBe(M33.gate);
    h.st.feet = at('fort_gate_in');
    h.step(0.1);
    expect(h.st.current).toBe(M33.yard);
    h.st.current = M33.home;
    h.st.feet = at('current_channel');
    h.step(0.1);
    expect(h.st.current).toBe(M33.home);
    h.st.carrying = LEDGER_PROP;
    h.step(0.1);
    expect(h.st.current).toBe(M33.end);
  });

  it('a bulky refusal at a squeeze raises squeeze_blocked and Ginko says it once', async () => {
    const h = setup({ current: M33.home, carrying: LEDGER_PROP, feet: at('ledger_room') });
    h.step(0.1);
    h.bus.emit('player:blocked', { verb: 'squeeze', reason: 'bulky' });
    h.step(0.1);
    expect(h.raised(EV.squeezeBlocked)).toHaveLength(1);
    // The queue starts its next dialogue once the one on screen has settled (a promise): let it settle between steps.
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r, 0));
      h.step(0.5);
    }
    expect(h.said).toContain('M33_bulky_block');
    h.bus.emit('player:blocked', { verb: 'squeak', reason: 'mouth_full' });
    expect(h.raised(EV.squeezeBlocked)).toHaveLength(1);
  });

  it('a takedown loses the optional (kept over restarts); the end talk marks it done only without one', () => {
    const clean = setup({ current: M33.home, carrying: LEDGER_PROP, feet: at('current_channel') });
    clean.step(0.1);
    expect(clean.raised(EV.optionalDone)).toHaveLength(1);
    const h = setup({ current: M33.yard, feet: at('fort_mid_s') });
    h.step(0.1);
    h.bus.emit('takedown:done', { id: GORI_ID, by: 'haru', pos: [-3.12, DECK, -18], sec: 30 });
    expect(h.st.kept.has(KEEP.takedown)).toBe(true);
    expect(h.raised(EV.takedownDone)).toHaveLength(1);
    h.st.current = M33.home;
    h.st.carrying = LEDGER_PROP;
    h.st.feet = at('current_channel');
    h.bus.emit('mission:event', { type: 'objective_start', data: { id: M33.home, source: 'mission' } });
    h.step(0.1);
    expect(h.st.current).toBe(M33.end);
    expect(h.raised(EV.optionalDone)).toHaveLength(0);
    expect(h.raised(EV.ledgerOpen)).toHaveLength(1);
  });

  it('a load at the channel head gives the ledger back in the mouth (cp_channel)', () => {
    const h = setup({ current: M33.home, fresh: false, done: ORDER.slice(0, 8), feet: at('fort_channel_bank') });
    h.step(0.1);
    expect(h.st.taken).toEqual([LEDGER_PROP]);
    // A restore, not a pickup: the ledger's lines are not said again.
    h.step(3);
    expect(h.raised(EV.gotLedger)).toHaveLength(0);
    expect(h.st.spawned).toBe(1);
  });

  it('the takedown hint: the first lone grunt walking away in the yard sets the step hint for 10 s', () => {
    const h = setup({ current: M33.yard, feet: [-3.12, DECK, -17.2] });
    h.st.rivals = [rival({ id: GORI_ID, pos: [-3.12, DECK, -18.2], yaw: Math.PI })];
    h.step(0.1);
    expect(h.raised(EV.backTurned)).toHaveLength(1);
    expect(h.st.hint).toMatch(/\{attack\}/);
    h.step(10.5);
    expect(h.st.hint).toBeNull();
  });
});

describe('M33 junk gate marker (P5-102)', () => {
  it('on the tunnel step from the chamber: the squeeze\'s chamber mouth, the same spot as M31\'s gate step', () => {
    // The grate (the step's start) and the ring ledge a step short of the mouth.
    for (const p of [at('entrance_grate'), [GATE_MOUTH[0] - 0.3, GATE_MOUTH[1], GATE_MOUTH[2] + 0.2] as Vec3Tuple]) {
      const m = tunnelMarker(M33.tunnel, p);
      expect(m?.[0]).toBeCloseTo(GATE_MOUTH[0]);
      expect(m?.[2]).toBeCloseTo(GATE_MOUTH[2]);
      expect(m).toEqual(gateMarker(M31.gate, p));
    }
  });
  it('in the squeeze, up the tunnel and on every other step: null (the objective\'s own target)', () => {
    expect(tunnelMarker(M33.tunnel, [0.7, GATE_MOUTH[1], GATE_MOUTH[2] - 0.3])).toBeNull();
    expect(tunnelMarker(M33.tunnel, at('junk_gate'))).toBeNull();
    expect(tunnelMarker(M33.tunnel, at('reach_quay'))).toBeNull();
    for (const id of ORDER.filter((o) => o !== M33.tunnel)) expect(tunnelMarker(id, at('entrance_grate'))).toBeNull();
    expect(tunnelMarker(null, at('entrance_grate'))).toBeNull();
  });
});
