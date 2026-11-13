import { describe, expect, it } from 'vitest';
import { Image_IDS } from '../../assets/ids.generated';
import { KEEPSAKES, KEEPSAKE_ICON } from '../../meta/keepsakes';
import { M26_MISSION } from '../../missions/defs/M26';
import { M28_MISSION } from '../../missions/defs/M28';
import { M33_MISSION } from '../../missions/defs/M33';
import { M40_MISSION } from '../../missions/defs/M40';
import { M44_MISSION } from '../../missions/defs/M44';
import { M46_MISSION } from '../../missions/defs/M46';
import { M49_MISSION } from '../../missions/defs/M49';
import { carryIconId } from './carryName';
import { promptIconId } from './promptIcon';

const ids = new Set<string>(Image_IDS);
const step = (m: { objectives: ReadonlyArray<{ id: string; markerIcon?: string; timerIcon?: string }> }, id: string) => m.objectives.find((o) => o.id.endsWith(`_${id}`));

describe('icon placements (P7-214)', () => {
  it('every icon a placement names is a registered image', () => {
    const named: string[] = [];
    for (const m of [M26_MISSION, M28_MISSION, M33_MISSION, M40_MISSION, M44_MISSION, M46_MISSION, M49_MISSION]) {
      for (const o of m.objectives) named.push(...[o.markerIcon, o.timerIcon].filter((x): x is string => !!x));
    }
    named.push(...Object.values(KEEPSAKE_ICON));
    for (const [prop, item] of [['x', 'shiny_cap'], ['x', 'shiny_ball'], ['x', 'page'], ['gonzo_ledger', null], ['x', 'capsule_tube']] as const) named.push(carryIconId(prop, item) ?? '');
    for (const [id, verb] of [['hook:a', 'Hook'], ['takedown:a', 'Takedown'], ['v', 'Hold to turn'], ['g', 'Bite the cables'], ['g', 'Bite through the bolt'], ['c', 'Free Tetsu'], ['s', 'Cook']] as const) named.push(promptIconId(id, verb) ?? '');
    expect(named.length).toBeGreaterThan(20);
    for (const n of named) expect(ids.has(n), n).toBe(true);
  });

  it('keepsake icons belong to real keepsakes', () => {
    const have = new Set(KEEPSAKES.map((k) => k.id));
    for (const k of Object.keys(KEEPSAKE_ICON)) expect(have.has(k), k).toBe(true);
  });

  it('the flood and the boat departure clocks carry their icons', () => {
    expect(step(M28_MISSION, 'flood')?.timerIcon).toBe('icon_flood_timer');
    expect(step(M46_MISSION, 'clock')?.timerIcon).toBe('icon_boat_departure');
  });

  it('step icons mark the valves, the lock strings, the rope, the bolts, the ledger and the page', () => {
    expect(step(M40_MISSION, 'phase2')?.markerIcon).toBe('icon_valve_wheel');
    expect(step(M44_MISSION, 'valve')?.markerIcon).toBe('icon_valve_wheel');
    expect(step(M44_MISSION, 'lock')?.markerIcon).toBe('icon_cage_lock_string');
    expect(step(M46_MISSION, 'rope')?.markerIcon).toBe('icon_mooring_rope');
    expect(step(M49_MISSION, 'phase2')?.markerIcon).toBe('icon_neon_bolt');
    expect(step(M33_MISSION, 'ledger')?.markerIcon).toBe('icon_ledger');
    expect(step(M26_MISSION, 'page')?.markerIcon).toBe('icon_notebook_page');
  });
});
