import { describe, expect, it } from 'vitest';
import { MOVE } from '../actors/player/moveTuning';
import { selectHook } from '../actors/player/threadLine';
import type { HookPoint } from '../systems/threadLine';
import { applyMissionRewards } from './progress';
import { defaultSave, migrate, SaveStore, type SaveData } from './save';
import { BASE_HOOK_RANGE, buildUpgrade, equipGadget, heldParts, hookRange, upgradeRefusal, upgradeRow, workshopGadgets, workshopOpen } from './workshop';

class MemStorage {
  data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
  removeItem(k: string): void {
    this.data.delete(k);
  }
}

/** A save after M18: the Thread-Line owned and in the slot, its three parts, some cheese. */
const afterM18 = (cheese = 40): SaveData => {
  const s = defaultSave();
  s.cheese = cheese;
  s.gadgets = { owned: ['thread_line'], equipped: 'thread_line', pouch: null, upgrades: {} };
  s.parts = { spring: 1, led_bead: 1, wire_coil: 1 };
  return s;
};

describe("Denki's workshop (P3-018)", () => {
  it('the base hook range matches the movement tuning', () => {
    expect(BASE_HOOK_RANGE).toBe(MOVE.thread.range);
  });

  it('building the Long line spends the parts and the cheese and raises the hook range from 3 m to 4 m', () => {
    const s = afterM18(40);
    expect(hookRange(s)).toBe(3);
    expect(upgradeRow(s, 'thread_line_long')).toMatchObject({ name: 'Long line', cost: 30, state: 'build', missing: [] });
    expect(upgradeRefusal(s, 'thread_line_long')).toBeNull();
    const r = buildUpgrade(s, 'thread_line_long');
    expect(r).not.toBeNull();
    if (!r) return;
    expect(r.spent).toBe(30);
    expect(r.used).toEqual(['spring', 'led_bead', 'wire_coil']);
    expect(r.save.cheese).toBe(10);
    expect(r.save.parts).toEqual({});
    expect(r.save.gadgets.upgrades).toEqual({ thread_line_long: 1 });
    expect(hookRange(r.save)).toBe(4);
    // The input is untouched; built once only.
    expect(s.cheese).toBe(40);
    expect(s.parts).toEqual({ spring: 1, led_bead: 1, wire_coil: 1 });
    expect(upgradeRefusal(r.save, 'thread_line_long')).toBe('built');
    expect(buildUpgrade(r.save, 'thread_line_long')).toBeNull();
    // The gadget page's numbers follow.
    expect(workshopGadgets(r.save)[0]).toMatchObject({ id: 'thread_line', equipped: true, stats: ['Hook range: 4 m'] });
    expect(workshopGadgets(r.save)[0]?.upgrades[0]?.state).toBe('built');
  });

  it('survives a save round trip (store, reload) with the parts used and the upgrade built', () => {
    const mem = new MemStorage();
    const a = new SaveStore(mem);
    a.update((d) => Object.assign(d, afterM18(35)));
    a.update((d) => {
      const r = buildUpgrade(d, 'thread_line_long');
      if (r) Object.assign(d, r.save);
    });
    const b = new SaveStore(mem);
    const back = b.load();
    expect(back.cheese).toBe(5);
    expect(back.parts).toEqual({});
    expect(back.gadgets).toEqual({ owned: ['thread_line'], equipped: 'thread_line', pouch: null, upgrades: { thread_line_long: 1 } });
    expect(hookRange(back)).toBe(4);
    // Parts held but not spent survive too.
    const c = new SaveStore(mem);
    c.update((d) => void (d.parts = { magnet: 2, spring: 1 }));
    expect(new SaveStore(mem).load().parts).toEqual({ magnet: 2, spring: 1 });
  });

  it('refuses without a part, without the cheese, or without the gadget', () => {
    const noCoil = afterM18(40);
    noCoil.parts = { spring: 1, led_bead: 1 };
    expect(upgradeRow(noCoil, 'thread_line_long')).toMatchObject({ state: 'parts', missing: ['wire_coil'] });
    expect(upgradeRefusal(noCoil, 'thread_line_long')).toBe('parts');
    expect(buildUpgrade(noCoil, 'thread_line_long')).toBeNull();
    const poor = afterM18(29);
    expect(upgradeRow(poor, 'thread_line_long')?.state).toBe('poor');
    expect(upgradeRefusal(poor, 'thread_line_long')).toBe('poor');
    const noGadget = afterM18(40);
    noGadget.gadgets = { owned: [], equipped: null, pouch: null, upgrades: {} };
    expect(upgradeRefusal(noGadget, 'thread_line_long')).toBe('no_gadget');
    expect(upgradeRefusal(afterM18(), 'nope')).toBe('unknown');
    expect(hookRange(noCoil)).toBe(3);
  });

  it('lists only owned gadgets, the held parts, and opens the bench once there is something to show', () => {
    const s = defaultSave();
    expect(workshopGadgets(s)).toEqual([]);
    expect(workshopOpen(s)).toBe(false);
    s.parts = { wire_coil: 1 };
    expect(workshopOpen(s)).toBe(true);
    const m = afterM18();
    expect(workshopGadgets(m).map((g) => [g.id, g.icon])).toEqual([['thread_line', 'icon_thread_line']]);
    expect(heldParts(m).map((p) => `${p.name} ${p.n} ${p.icon}`)).toEqual(['Spring 1 icon_spring', 'LED bead 1 icon_led_bead', 'Wire coil 1 icon_wire_coil']);
    expect(heldParts({ parts: { magnet: 1 } })[0]?.icon).toBe('icon_magnet_part');
    expect(equipGadget(m.gadgets, 'magnet_charm')).toBeNull();
    expect(equipGadget(m.gadgets, null)?.equipped).toBeNull();
  });

  it("M18's first completion gives the three parts once; a v5 save with M18's rewards applied gets them in the v6 migration", () => {
    const s = defaultSave();
    applyMissionRewards(s, 'M18');
    expect(s.parts).toEqual({ spring: 1, led_bead: 1, wire_coil: 1 });
    expect(s.gadgets.owned).toEqual(['thread_line']);
    applyMissionRewards(s, 'M18');
    expect(s.parts).toEqual({ spring: 1, led_bead: 1, wire_coil: 1 });
    const v5 = { version: 5, cheese: 3, missions: { M18: { completed: true } }, rewardsApplied: ['M18'], gadgets: { owned: ['thread_line'], equipped: 'thread_line', upgrades: {} } };
    const r = migrate(v5);
    expect(r.from).toBe(5);
    expect(r.save.parts).toEqual({ spring: 1, led_bead: 1, wire_coil: 1 });
    expect(migrate({ version: 5, rewardsApplied: ['M01'] }).save.parts).toEqual({});
  });

  it('a hook 3.5 m away is out of reach at 3 m and in reach with the Long line', () => {
    const hook: HookPoint = { id: 'h', point: [0, 1.5, 3.17], facing: [0, -1] };
    const paws: [number, number, number] = [0, 0.11, 0];
    const clear = (): boolean => true;
    expect(selectHook([hook], paws, 0, clear)).toBeNull();
    expect(selectHook([hook], paws, 0, clear, 4)?.hook.id).toBe('h');
  });
});
