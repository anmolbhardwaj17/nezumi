import { describe, expect, it } from 'vitest';
import itemsJson from '../../harness/data/items.json';
import missionsJson from '../../harness/data/missions.json';
import ch1 from './dialogue/CH1.json';
import ch2 from './dialogue/CH2.json';
import ch3 from './dialogue/CH3.json';
import ch4 from './dialogue/CH4.json';
import ch5 from './dialogue/CH5.json';
import { DEN_STORY_EVENTS } from '../hub/denHubLogic';
import { shopIngredients } from '../meta/shop';
import { defaultSave } from '../meta/save';

/** Core 30 data rules (P2-160, docs/CORE_30.md): missions.json `core`, `side_after`, `moved_in` agree with items.json. */

interface RawMission {
  id: string;
  core?: boolean;
  side_after?: string;
  moved_in?: { from?: string[]; unlocks?: string[] };
}
const MISSIONS = missionsJson.missions as RawMission[];
const ORDER = MISSIONS.map((m) => m.id);
type Unlockable = { id: string; unlock?: string };
const ITEMS: Unlockable[] = [...(itemsJson.dishes as Unlockable[]), ...(itemsJson.cosmetics as Unlockable[]), ...(itemsJson.gadgets as Unlockable[])];

describe('Core 30 data', () => {
  it('every mission says core true or false; 30 are core', () => {
    for (const m of MISSIONS) expect(typeof m.core, m.id).toBe('boolean');
    expect(MISSIONS.filter((m) => m.core).length).toBe(30);
  });
  it('every core false mission has side_after naming an earlier core mission', () => {
    for (const m of MISSIONS.filter((x) => x.core === false)) {
      const after = MISSIONS.find((x) => x.id === m.side_after);
      expect(after, `${m.id} side_after ${m.side_after}`).toBeDefined();
      expect(after?.core, `${m.id} side_after ${m.side_after} is core`).toBe(true);
      expect(ORDER.indexOf(after!.id), `${m.id} side_after is earlier`).toBeLessThan(ORDER.indexOf(m.id));
    }
    for (const m of MISSIONS.filter((x) => x.core)) expect(m.side_after, m.id).toBeUndefined();
  });
  it('every moved_in.unlocks id exists in items.json and unlocks after that core mission', () => {
    let n = 0;
    for (const m of MISSIONS) {
      for (const id of m.moved_in?.unlocks ?? []) {
        n++;
        expect(m.core, `${m.id} takes ${id} but is not core`).toBe(true);
        const item = ITEMS.find((i) => i.id === id);
        expect(item, `${id} (moved into ${m.id}) is in items.json`).toBeDefined();
        expect(item?.unlock, `${id} unlock`).toBe(m.id);
      }
    }
    expect(n).toBe(13);
  });
  it("Miso's Chapter 1 shop lists scallion_end and menma", () => {
    const ch1Rows = shopIngredients({ ...defaultSave(), cheese: 100 }, 1).map((r) => r.id);
    expect(ch1Rows).toEqual(expect.arrayContaining(['sesame_seed', 'soy_drop', 'scallion_end', 'menma']));
    const ids = new Set((itemsJson.ingredients as Array<{ id: string }>).map((i) => i.id));
    for (const row of itemsJson.shop_ingredients as Array<{ id: string }>) expect(ids.has(row.id), row.id).toBe(true);
  });
  it('every den story event plays a dialogue of its chapter file, after a core mission', () => {
    const files: Record<string, { dialogues: Record<string, unknown> }> = { CH1: ch1 as never, CH2: ch2 as never, CH3: ch3 as never, CH4: ch4 as never, CH5: ch5 as never };
    for (const e of DEN_STORY_EVENTS) {
      const file = files[e.dialogue.split('_')[0] ?? ''];
      expect(file?.dialogues[e.dialogue], `${e.event}: ${e.dialogue}`).toBeDefined();
      expect(MISSIONS.find((m) => m.id === e.after)?.core, e.after).toBe(true);
      if (e.until) expect(ORDER.indexOf(e.until), `${e.event} until ${e.until}`).toBeGreaterThan(ORDER.indexOf(e.after));
      if (e.until) expect(MISSIONS.find((m) => m.id === e.until)?.core, e.until).toBe(true);
    }
    // The Chapter 1 runner invite keeps its CH1 trigger name.
    expect((ch1 as { triggers: Record<string, string> }).triggers['CH1_den_miso_runner']).toBe('event:den_miso_runner');
  });
});
