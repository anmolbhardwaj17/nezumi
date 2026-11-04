import { describe, expect, it } from 'vitest';
import m38Dialogue from '../../data/dialogue/M38.json';
import trapCut from '../../data/cutscenes/M38_trap.json';
import { defsFromFile, triggersOf } from '../../narrative/dialogueData';
import { M38_MISSION } from '../defs/M38';
import { SENTO_ANCHORS } from '../../world/regions/sento/layout';
import { EV, GRUNT_AT, M38, ORDER } from './data';
import { composeFinale, M38_LINE_OBJECTIVES } from './script';

describe('M38 "Bathhouse Truce" (P5-024)', () => {
  it('runs the objectives in the order of the beats', () => {
    expect(M38_MISSION.objectives.map((o) => o.id)).toEqual([...ORDER]);
    expect(M38_MISSION.start).toEqual({ region: 'sento', anchor: 'entrance_shoes' });
    expect(M38_MISSION.objectives.at(-2)).toMatchObject({ id: M38.home, region: 'storm_drains', marker: 'entrance_grate' });
    expect(M38_MISSION.variant).toEqual({ time: 'night', weather: 'clear', era: 'present' });
    expect(M38_MISSION.regions).toEqual(['sento', 'storm_drains']);
    expect(M38_MISSION.reward).toBe(55);
    expect(M38_MISSION.gadget).toBe('bottlecap_shield');
    expect(M38_MISSION.checkpoints.map((c) => c.id)).toEqual(['cp_door', 'cp_trap', 'cp_sump', 'cp_drains']);
  });

  it('every trigger of M38.json is a real event the script raises (or a beat, the start, the end, an idle)', () => {
    const events = new Set<string>(Object.values(EV));
    const t = triggersOf(m38Dialogue) as Record<string, string[]>;
    const bad = Object.keys(t).filter((k) => {
      if (k === 'start' || k === 'end' || /^beat:[2-5]$/.test(k) || /^idle:\d+$/.test(k)) return false;
      const m = /^event:(.+)$/.exec(k);
      return !m || !events.has(m[1] as string);
    });
    expect(bad).toEqual([]);
    // The renamed placeholders are gone.
    const { _events: _note, ...rest } = m38Dialogue as Record<string, unknown>;
    expect(JSON.stringify(rest)).not.toMatch(/tile_wall_kick|steam_pipe|chain_swing/);
  });

  it('every dialogue may play at some objective; the cutscene owns the meeting and the trap lines', () => {
    const barks = new Set(m38Dialogue.barks.map((b) => b.id));
    for (const d of defsFromFile(m38Dialogue).filter((x) => !barks.has(x.id))) expect(M38_LINE_OBJECTIVES[d.id], d.id).toBeDefined();
    const cutLines = trapCut.shots.flatMap((s) => s.lines ?? []);
    expect(cutLines).toEqual(['M38_110', 'M38_120', 'M38_130', 'M38_140', 'M38_150', 'M38_360']);
  });

  it('the end talk opens with the grate line and adds the bonus only when Ginko was never hurt', () => {
    const ids = (unhurt: boolean): string[] => composeFinale(m38Dialogue, unhurt).lines.map((l) => (l as { id?: string }).id ?? '');
    expect(ids(true)).toEqual(['M38_470', 'M38_230', 'M38_240', 'M38_250', 'M38_300']);
    expect(ids(false)).toEqual(['M38_470', 'M38_230', 'M38_240', 'M38_250']);
  });

  it('the trap actors stand where the cutscene leaves them, out of the fight camera from the meeting spot', () => {
    const meet = SENTO_ANCHORS['boiler_room']?.pos ?? [0, 0, 0];
    const s5 = trapCut.shots.find((s) => s.id === 'M38_trap_s5');
    for (const [i, id] of (['m38_grunt_a', 'm38_grunt_b'] as const).entries()) {
      const at = GRUNT_AT[id];
      expect(Math.hypot(at[0] - meet[0], at[2] - meet[2]), id).toBeGreaterThan(2.6);
      const placed = trapCut.shots.flatMap((s) => s.actors ?? []).filter((a) => a.who === `grunt${i + 1}` && a.do === 'place').at(-1) as { at?: number[] } | undefined;
      expect(placed?.at).toEqual([...at]);
    }
    expect(s5?.actors?.some((a) => a.who === 'dobu_envoy' && a.do === 'remove')).toBe(true);
    for (const a of ['m38_ginko', 'm38_cat_lurk', 'm38_cat_post', 'm38_cat_rest', 'm38_sump', 'm38_haru_turn', 'door_hall', 'door_boiler']) expect(SENTO_ANCHORS[a], a).toBeDefined();
  });
});
