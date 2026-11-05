import { describe, expect, it } from 'vitest';
import m41Dialogue from '../../data/dialogue/M41.json';
import missionsJson from '../../../harness/data/missions.json';
import type { CutsceneDef } from '../../narrative/cutscene';
import { triggersOf } from '../../narrative/dialogueData';
import { M41_MISSION } from '../defs/M41';
import { EV, M41, SCROLL_ID } from './data';
import { caughtForRun, CLEAN_LINES, M41_LINE_OBJECTIVES } from './script';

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
    // Kobu's escort barks (M41_bark_kobu_*) are raised by the escort, not the script; P6-043 wires rain, gas and caught_up.
    const escortBark = new Set(
      ((m41Dialogue as { barks?: { id: string; trigger?: string }[] }).barks ?? [])
        .filter((b) => b.id.startsWith('M41_bark_kobu_'))
        .map((b) => b.trigger),
    );
    const events = Object.keys(triggersOf(m41Dialogue))
      .filter((t) => t.startsWith('event:') && !escortBark.has(t))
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
});
