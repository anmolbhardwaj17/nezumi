import { describe, expect, it } from 'vitest';
import m41Dialogue from '../../data/dialogue/M41.json';
import missionsJson from '../../../harness/data/missions.json';
import type { CutsceneDef } from '../../narrative/cutscene';
import { triggersOf } from '../../narrative/dialogueData';
import { M41_MISSION } from '../defs/M41';
import caughtJson from '../../data/cutscenes/M41_caught.json';
import manifest from '../../../public/assets/manifest.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { ESCORT_BARKS } from '../../actors/ai/follower';
import type { EscortInfo, EscortSpec } from '../../actors/ai/escort';
import { escortBarkId } from '../../narrative/barks';
import type { MissionScriptHost } from '../runtime/def';
import { scriptHostDefaults } from '../runtime/testHost';
import { BARK_PREFIX, CAUGHT_UP, EV, KITCHEN_ID, KOBU_BARKS, KOBU_GAS, KOBU_ID, M41, RAIN, SCROLL_ID } from './data';
import { caughtForRun, CLEAN_LINES, createM41Script, KOBU_BARK_ID, M41_LINE_OBJECTIVES } from './script';

const now = (done: string[], carrying: string | null, escort: { stuck: boolean; gap: number } | null) => ({ done, active: [], carrying, escort: escort as never, pups: null });

describe('P6-012 M41 Sirens', () => {
  it('matches missions.json: start, end, regions, time, weather, era, play as, reward', () => {
    const m = (missionsJson as { missions: Array<Record<string, unknown>> }).missions.find((x) => x['id'] === 'M41') as Record<string, unknown>;
    const [sr, sa] = String(m['start']).split('.');
    expect(M41_MISSION.start).toEqual({ region: sr, anchor: sa });
    const last = M41_MISSION.objectives.filter((o) => o.type === 'reach').at(-1);
    expect(`${last?.region}.${last?.anchor}`).toBe(m['end']);
    expect(M41_MISSION.regions).toEqual(m['regions']);
    expect(M41_MISSION.variant).toEqual({ time: m['time'], weather: m['weather'], era: m['era'] });
    expect(M41_MISSION.playAs).toBe(m['play_as']);
    expect(M41_MISSION.reward).toBe((m['reward'] as { cheese: number }).cheese);
    expect(M41_MISSION.raid).toEqual(['den', 'ramen_kitchen', 'shotengai']);
    // The cutscene follows the last reach with no step between.
    expect(M41_MISSION.objectives.at(-1)).toMatchObject({ id: M41.caught, type: 'cutscene', after: [M41.exit] });
  });

  it('every event trigger of M41.json is one the script raises, and every dialogue has its objectives', () => {
    const raised = new Set<string>(Object.values(EV));
    // P6-043: Kobu's barks M41_bark_kobu_<state>[_n]: the six escort states are said by the escort (EscortBark), rain, gas and
    // caught_up are raised by the script (as escort barks, KOBU_BARKS).
    const barks = (m41Dialogue as { barks?: { id: string; trigger?: string }[] }).barks ?? [];
    const kobu = barks.filter((b) => b.id.startsWith(KOBU_BARK_ID));
    const byEscort = new Set<string>(ESCORT_BARKS);
    const byScript = new Map<string, string>(Object.entries(KOBU_BARKS).map(([ev, st]) => [st, ev]));
    expect([...byScript.keys()].sort()).toEqual(['caught_up', 'gas', 'rain']);
    for (const [st, ev] of byScript) {
      expect(ev).toBe(`kobu_${st}`);
      expect(raised.has(ev), ev).toBe(true);
    }
    for (const b of kobu) {
      const state = b.id.slice(KOBU_BARK_ID.length).replace(/_\d+$/, '');
      expect(b.trigger, b.id).toBe(`event:kobu_${state}`);
      expect(byEscort.has(state) || byScript.has(state), b.id).toBe(true);
    }
    for (const st of [...byEscort, ...byScript.keys()]) expect(kobu.some((b) => b.id === escortBarkId(BARK_PREFIX, KOBU_ID, st)), st).toBe(true);
    const escortSays = new Set([...byEscort].map((st) => `event:kobu_${st}`));
    const events = Object.keys(triggersOf(m41Dialogue))
      .filter((t) => t.startsWith('event:') && !escortSays.has(t))
      .map((t) => t.slice(6));
    expect(events.length).toBeGreaterThan(10);
    for (const e of events) expect(raised.has(e), e).toBe(true);
    for (const id of Object.keys((m41Dialogue as { dialogues: Record<string, unknown> }).dialogues)) expect(M41_LINE_OBJECTIVES[id], id).toBeDefined();
  });

  it('the links: the pipe and the noren only with the scroll in the mouth and Kobu close behind', () => {
    const gate = M41_MISSION.travelGate!;
    const pipe = { via: 'kitchen_pipe', to: 'ramen_kitchen' } as never;
    const noren = { via: 'noren_doorway', to: 'shotengai' } as never;
    const found = [M41.scroll, M41.kobu];
    expect(gate(pipe, now([M41.scroll], SCROLL_ID, null))).toBe(false);
    expect(gate(pipe, now(found, null, { stuck: false, gap: 0.4 }))).toBe(false);
    expect(gate(pipe, now(found, SCROLL_ID, { stuck: false, gap: 2.0 }))).toBe(false);
    expect(gate(pipe, now(found, SCROLL_ID, { stuck: false, gap: 0.5 }))).toBe(true);
    expect(gate(noren, now([...found, M41.pipe], SCROLL_ID, { stuck: false, gap: 0.5 }))).toBe(false);
    expect(gate(noren, now([...found, M41.pipe, M41.counter], SCROLL_ID, { stuck: false, gap: 0.5 }))).toBe(true);
    expect(gate({ via: 'drain_exit', to: 'back_alley' } as never, now(found, SCROLL_ID, null))).toBe(false);
    expect(gate({ via: 'floor_drain', to: 'den' } as never, now(found, SCROLL_ID, null))).toBe(false);
  });

  it('the caught scene gets Kobu\'s and Ginko\'s clean lines only when Kobu was never spotted', () => {
    const def = { id: 'M41_caught', shots: [{ id: 'a', lines: ['x'], duration: 3 }, { id: 'b', lines: ['M41_340'], duration: 3 }] } as unknown as CutsceneDef;
    expect(caughtForRun(def, false)).toBe(def);
    const clean = caughtForRun(def, true);
    expect(clean.shots[1]?.lines).toEqual(['M41_340', ...CLEAN_LINES]);
    expect(clean.shots[1]?.duration).toBe(8);
    expect(clean.shots[0]?.lines).toEqual(['x']);
  });

  describe('P6-043 Kobu barks', () => {
    /** A fake host mid escort in the kitchen: Kobu (the escort snapshot) follows close; barks and mission events logged. */
    const setup = () => {
      const bus = new EventBus<GameEvents>();
      const barks: GameEvents['escort:bark'][] = [];
      const events: string[] = [];
      const played: string[] = [];
      const spawned: EscortSpec[] = [];
      bus.on('escort:bark', (e) => void barks.push(e));
      bus.on('mission:event', (e) => void events.push(e.type));
      const feet: Vec3Tuple = [0, 0, 0];
      const st = { elapsed: 0, active: false, guards: [] as ReturnType<MissionScriptHost['guards']> };
      const kobu: EscortInfo = { id: KOBU_ID, state: 'follow', pos: [0.4, 0, 0], yaw: 0, gap: 0.4, verb: 'walk', mode: 'walk', rate: 1, speed: 0.3, hidden: false, stuck: false, light: 0.5, verbs: [], segments: [], squeaks: 0, barks: [], spotted: 0, drawn: { crawl: 0, climb: false, surface: 0 } };
      const host: MissionScriptHost = {
        ...scriptHostDefaults(),
        bus,
        dialogue: {
          get active() {
            return st.active;
          },
          play: (id: string): Promise<boolean> => {
            played.push(id);
            return Promise.resolve(true);
          },
        },
        fresh: false,
        feet: () => feet,
        anchor: () => null,
        placePlayer: () => true,
        checkpointAnchor: () => 'x',
        current: () => M41.counter,
        elapsed: () => st.elapsed,
        emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
        region: () => KITCHEN_ID,
        done: () => [M41.scroll, M41.kobu, M41.pipe],
        guards: () => st.guards,
        keep: () => undefined,
        kept: () => false,
        carrying: () => SCROLL_ID,
        stageRegion: () => undefined,
        spawnEscort: (spec) => {
          spawned.push(spec);
          return () => undefined;
        },
        escort: () => kobu,
      };
      const script = createM41Script(host);
      // Each sim step lets the dialogue promises settle (a played line ends at once here).
      const step = async (sec: number): Promise<void> => {
        for (let t = 0; t < sec - 1e-9; t += 1 / 60) {
          st.elapsed += 1 / 60;
          script.step(1 / 60);
          for (let i = 0; i < 4; i++) await Promise.resolve();
        }
      };
      const said = (state: string) => barks.filter((b) => b.state === state);
      return { bus, st, kobu, script, step, barks, events, played, spawned, said };
    };

    it('Kobu is spawned with the M41 prefix (his barks are M41_bark_kobu_<state>)', async () => {
      const r = setup();
      await r.step(0.1);
      expect(r.spawned.at(-1)?.barkPrefix).toBe('M41');
      r.script.dispose();
    });

    it('the rain: first after RAIN.first s on a quiet stretch, then at most once a RAIN.gap, never over a line or a man on to them', async () => {
      const r = setup();
      await r.step(RAIN.first - 1);
      expect(r.said('rain')).toHaveLength(0);
      await r.step(2);
      expect(r.said('rain')).toEqual([{ id: KOBU_ID, who: KOBU_ID, state: 'rain', prefix: 'M41' }]);
      expect(r.events.filter((e) => e === EV.kobuRain)).toHaveLength(1);
      await r.step(RAIN.gap - 2);
      expect(r.said('rain')).toHaveLength(1);
      r.st.active = true;
      await r.step(10);
      expect(r.said('rain')).toHaveLength(1);
      r.st.active = false;
      r.st.guards = [{ id: 'g', state: 'investigate' } as never];
      await r.step(5);
      expect(r.said('rain')).toHaveLength(1);
      r.st.guards = [];
      await r.step(0.1);
      expect(r.said('rain')).toHaveLength(2);
      r.script.dispose();
    });

    it('a gas cloud by Kobu: his gas line (once per gap); a cloud far from him says nothing', async () => {
      const r = setup();
      // Kobu 2.5 m back on the trail: a cloud by him, out of Haru's reach (her own gas line is Ginko's).
      r.kobu.pos = [2.5, 0, 0];
      await r.step(1);
      r.bus.emit('raid:gas', { by: 'ext_1', id: 'c1', pos: [6, 0, 6] });
      await r.step(0.5);
      expect(r.said('gas')).toHaveLength(0);
      r.bus.emit('raid:gas', { by: 'ext_1', id: 'c2', pos: [4, 0, 0.5] });
      await r.step(0.5);
      expect(r.said('gas')).toHaveLength(1);
      expect(r.events).toContain(EV.kobuGas);
      r.bus.emit('raid:gas', { by: 'ext_1', id: 'c3', pos: [4, 0, 0.5] });
      await r.step(0.5);
      expect(r.said('gas')).toHaveLength(1);
      // P6-047: once per region: a man spraying at the rat every ~30 s gets no second "That smell!" in this region.
      r.st.elapsed += KOBU_GAS.gap + 5;
      r.bus.emit('raid:gas', { by: 'ext_1', id: 'c4', pos: [4, 0, 0.5] });
      await r.step(0.5);
      expect(r.said('gas')).toHaveLength(1);
      r.script.dispose();
    });

    it('caught up after falling behind: raised on his happy bark, or once back close for CAUGHT_UP.hold s', async () => {
      const r = setup();
      await r.step(1);
      // Close without having fallen behind: nothing.
      await r.step(CAUGHT_UP.hold + 0.5);
      expect(r.said('caught_up')).toHaveLength(0);
      r.kobu.gap = 3.5;
      r.bus.emit('escort:squeak', { id: KOBU_ID, pos: [3, 0, 0], reason: 'behind' });
      expect(r.events).toContain(EV.kobuBehind);
      await r.step(1);
      r.kobu.gap = 0.7;
      r.bus.emit('escort:bark', { id: KOBU_ID, who: KOBU_ID, state: 'happy', prefix: 'M41' });
      expect(r.said('caught_up')).toHaveLength(1);
      expect(r.events).toContain(EV.kobuCaughtUp);
      // The happy bark held back by its cool down: the gap decides.
      r.kobu.gap = 3.5;
      r.bus.emit('escort:squeak', { id: KOBU_ID, pos: [3, 0, 0], reason: 'behind' });
      r.kobu.gap = 0.5;
      await r.step(CAUGHT_UP.hold - 0.3);
      expect(r.said('caught_up')).toHaveLength(1);
      await r.step(0.5);
      expect(r.said('caught_up')).toHaveLength(2);
      r.script.dispose();
    });

    it("the script never plays Kobu's escort barks itself (spotted, falling behind: the escort says them, one take)", async () => {
      const r = setup();
      await r.step(1);
      r.bus.emit('mission:event', { type: 'escort_spotted', data: { by: 'g' } });
      r.bus.emit('escort:squeak', { id: KOBU_ID, pos: [3, 0, 0], reason: 'behind' });
      await r.step(1);
      expect(r.events).toContain(EV.kobuSpotted);
      expect(r.played.filter((id) => id.startsWith(KOBU_BARK_ID))).toEqual([]);
      r.script.dispose();
    });
  });
});

describe('M41 delivered art (P6-048)', () => {
  it('the east exit step marks the exit with icon_exit_marker_east (delivered)', () => {
    const exit = M41_MISSION.objectives.find((o) => o.id === M41.exit);
    expect(exit?.markerIcon).toBe('icon_exit_marker_east');
    expect(JSON.stringify(manifest)).toContain('icon_exit_marker_east');
  });

  it('M41_caught shows keyart_m41_tetsu_caught as a still between the cage shot (index 3) and the van', () => {
    const ids = caughtJson.shots.map((s) => s.id);
    expect(ids[3]).toBe('M41_caught_s4');
    const still = caughtJson.shots[4] as { id: string; place?: { image?: string }; lines?: string[] };
    expect(still.id).toBe('M41_caught_still');
    expect(still.place?.image).toBe('keyart_m41_tetsu_caught');
    expect(still.lines ?? []).toEqual([]);
    expect(ids[5]).toBe('M41_caught_s5');
  });
});
