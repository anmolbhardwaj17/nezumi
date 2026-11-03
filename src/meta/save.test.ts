import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS } from '../actors/rat';
import { defaultSave, equippedGadget, migrate, normalizeSave, SAVE_KEY, SAVE_VERSION, SaveStore } from './save';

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

describe('save migration', () => {
  it('v4 to v5 (P3-017) adds the gadget slot: a gadget a mission put in the cosmetics moves to the gadgets and goes in the slot', () => {
    const v4 = { version: 4, cheese: 5, missions: {}, cosmetics: { owned: ['chain', 'thread_line'], equipped: { neck: 'chain' } }, gadgets: { owned: [], upgrades: {} } };
    const r = migrate(v4);
    expect(r.from).toBe(4);
    expect(r.save.cosmetics.owned).toEqual(['chain']);
    expect(r.save.gadgets).toEqual({ owned: ['thread_line'], equipped: 'thread_line', pouch: null, upgrades: {} });
    const none = migrate({ version: 4, cosmetics: { owned: [], equipped: {} }, gadgets: { owned: [], upgrades: {} } });
    expect(none.save.gadgets.equipped).toBeNull();
    // The slot only holds an owned gadget.
    expect(normalizeSave({ gadgets: { owned: [], equipped: 'thread_line' } }).gadgets.equipped).toBeNull();
    expect(normalizeSave({ gadgets: { owned: ['thread_line'], equipped: 'thread_line' } }).gadgets.equipped).toBe('thread_line');
    expect(equippedGadget({ owned: ['thread_line'], equipped: 'magnet_charm' })).toBeNull();
  });

  it('v7 to v8 (P4-030) adds the secret codes, none drawn; only four digit codes survive a load', () => {
    const v7 = { version: 7, cheese: 12, missions: {}, gadgets: { owned: ['pepper_pellet'], equipped: null, pouch: 'pepper_pellet', upgrades: {} } };
    const r = migrate(v7);
    expect(r.from).toBe(7);
    expect(r.save.version).toBe(8);
    expect(r.save.codes).toEqual({});
    expect(r.save.cheese).toBe(12);
    expect(r.save.gadgets.pouch).toBe('pepper_pellet');
    expect(normalizeSave({ codes: { evidence_room: '4821', bad: '12a4', short: '123', num: 4821 } }).codes).toEqual({ evidence_room: '4821' });
    expect(defaultSave().codes).toEqual({});
  });

  it('turns the unversioned v0 shape into v1', () => {
    const r = migrate({ cheese: 12, completed: ['M01', 'M02', 'M01'], equipped: { eyes: 'sunglasses', head: 'not_a_hat' } });
    expect(r.from).toBe(0);
    expect(r.discarded).toBe(false);
    expect(r.save.version).toBe(SAVE_VERSION);
    expect(r.save.cheese).toBe(12);
    expect(Object.keys(r.save.missions)).toEqual(['M01', 'M02']);
    expect(r.save.missions['M01']?.completed).toBe(true);
    expect(r.save.cosmetics.equipped).toEqual({ eyes: 'sunglasses' });
  });

  it('v1 to v2 adds cardsSeen; a save that already played Chapter 1 has seen its start card', () => {
    const fresh = migrate({ version: 1, cheese: 0, missions: {}, lastMission: null });
    expect(fresh.from).toBe(1);
    expect(fresh.save.version).toBe(SAVE_VERSION);
    expect(fresh.save.cardsSeen).toEqual([]);
    const played = migrate({ version: 1, cheese: 3, missions: {}, lastMission: 'M01' });
    expect(played.save.cardsSeen).toEqual(['ch1_start']);
    expect(migrate({ version: 1, missions: { M02: { completed: true } } }).save.cardsSeen).toEqual(['ch1_start']);
    expect(migrate({ version: 1, missions: { TEST: { completed: true } } }).save.cardsSeen).toEqual([]);
    expect(normalizeSave({ cardsSeen: ['ch1_start', 4, 'ch1_start'] }).cardsSeen).toEqual(['ch1_start']);
  });

  it('v2 to v3 (P2-017) keeps the old save and adds an empty pantry; rewards of finished missions apply once', () => {
    const v2 = { version: 2, cheese: 41, missions: { M01: { completed: true, plays: 1, bestGrade: 'A', cheeseFound: ['c1'] }, M02: { completed: false, plays: 2 } }, cosmetics: { owned: ['chain'], equipped: { neck: 'chain' } }, gadgets: { owned: [], upgrades: {} }, buff: { dish: 'cheese_rind_ramen', grade: 'A' }, lastMission: 'M02', cardsSeen: ['ch1_start'] };
    const r = migrate(v2);
    expect(r.from).toBe(2);
    expect(r.discarded).toBe(false);
    expect(r.save.version).toBe(SAVE_VERSION);
    expect(r.save.cheese).toBe(41);
    expect(r.save.missions['M01']).toMatchObject({ completed: true, plays: 1, bestGrade: 'A', cheeseFound: ['c1'] });
    expect(r.save.missions['M02']?.plays).toBe(2);
    expect(r.save.cosmetics).toEqual({ owned: ['chain'], equipped: { neck: 'chain' } });
    expect(r.save.buff).toEqual({ dish: 'cheese_rind_ramen', grade: 'A' });
    expect(r.save.lastMission).toBe('M02');
    expect(r.save.cardsSeen).toEqual(['ch1_start']);
    expect(r.save.ingredients).toEqual({});
    expect(r.save.tipsSeen).toEqual([]);
    expect(r.save.dishes).toEqual([]);
    expect(r.save.rank).toBe('pup');
    expect(r.save.rewardsApplied).toEqual(['M01']);
    // A save that already finished M03, M04 and M06 knows their dishes and has M04's rank; M06's cosmetics are sold in the
    // shop (P2-027), so they are not owned. (Core 30: M04's moved unlocks are the same shop cosmetics.)
    const later = migrate({ version: 2, missions: { M03: { completed: true }, M04: { completed: true }, M06: { completed: true } } }).save;
    expect(later.dishes).toEqual(['cheese_rind_ramen', 'menma_crunch']);
    expect(later.cosmetics.owned).toEqual([]);
    expect(later.rank).toBe('runner');
    expect(later.rewardsApplied.sort()).toEqual(['M03', 'M04', 'M06']);
    // Pantry counts: whole numbers above 0 only.
    expect(normalizeSave({ ingredients: { menma: 2.7, soy_drop: 0, salt_pinch: -1, nori_scrap: 'x' } }).ingredients).toEqual({ menma: 2 });
  });

  it('keeps a current save as it is', () => {
    const s = defaultSave();
    s.cheese = 7;
    s.missions['M01'] = { completed: true, plays: 2, bestTimeSec: 61.5, bestDetections: 0, bestGrade: 'A', cheeseFound: ['c1'], optionalDone: [] };
    s.buff = { dish: 'cheese_rind_ramen', grade: 'B' };
    s.ingredients = { menma: 2, cheese_rind: 1 };
    s.dishes = ['cheese_rind_ramen'];
    s.rank = 'runner';
    s.rewardsApplied = ['M01'];
    s.tipsSeen = ['chop'];
    expect(migrate(JSON.parse(JSON.stringify(s))).save).toEqual(s);
  });

  it('survives garbage: wrong types, negative numbers, missing parts', () => {
    expect(migrate(null).save).toEqual(defaultSave());
    expect(migrate('x').discarded).toBe(true);
    expect(migrate([1, 2]).discarded).toBe(true);
    const odd = normalizeSave({ version: 1, cheese: -5, missions: { M01: { completed: 'yes', plays: 'many', bestGrade: 'Z', cheeseFound: [1, 'a', 'a'] }, M02: 4 }, cosmetics: { owned: 'x', equipped: { eyes: 7, head: 'bandana', nose: 'bandana' } }, buff: { dish: 3 } });
    expect(odd.cheese).toBe(0);
    expect(odd.missions['M01']).toMatchObject({ completed: false, plays: 0, bestGrade: null, cheeseFound: ['a'] });
    expect(odd.missions['M02']?.completed).toBe(false);
    expect(odd.cosmetics.equipped).toEqual({ head: 'bandana' });
    expect(odd.buff).toBeNull();
  });

  it('discards a save from a newer build instead of reading it', () => {
    const r = migrate({ version: SAVE_VERSION + 1, cheese: 99 });
    expect(r.discarded).toBe(true);
    expect(r.save.cheese).toBe(0);
  });

  it('knows every cosmetic the rat model can wear', () => {
    const s = defaultSave();
    const eq = Object.fromEntries(Object.keys(COSMETIC_MAKERS).map((id, i) => [['eyes', 'neck', 'mouth', 'head', 'body'][i % 5], id]));
    s.cosmetics.equipped = eq as never;
    for (const id of Object.keys(COSMETIC_MAKERS)) {
      expect(normalizeSave({ cosmetics: { equipped: { head: id } } }).cosmetics.equipped.head).toBe(id);
    }
  });
});

describe('SaveStore', () => {
  it('loads, updates and persists under nezumi.save.v1', () => {
    const mem = new MemStorage();
    const a = new SaveStore(mem);
    a.load();
    a.update((s) => {
      s.cheese += 3;
    });
    expect(JSON.parse(mem.getItem(SAVE_KEY) ?? '{}').cheese).toBe(3);
    const b = new SaveStore(mem);
    expect(b.load().cheese).toBe(3);
  });

  it('writes an old save back in the new shape once', () => {
    const mem = new MemStorage();
    mem.setItem(SAVE_KEY, JSON.stringify({ cheese: 4, completed: ['M01'] }));
    const s = new SaveStore(mem);
    s.load();
    expect(JSON.parse(mem.getItem(SAVE_KEY) ?? '{}').version).toBe(SAVE_VERSION);
  });

  it('works with no storage and with storage that throws', () => {
    const none = new SaveStore(null);
    none.update((s) => {
      s.cheese = 2;
    });
    expect(none.get().cheese).toBe(2);
    const boom = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    const s = new SaveStore(boom);
    expect(() => s.load()).not.toThrow();
    s.update((d) => {
      d.cheese = 5;
    });
    expect(s.get().cheese).toBe(5);
    expect(() => s.reset()).not.toThrow();
  });

  it('treats corrupt JSON as a fresh save', () => {
    const mem = new MemStorage();
    mem.setItem(SAVE_KEY, '{not json');
    const s = new SaveStore(mem);
    expect(s.load()).toEqual(defaultSave());
    expect(s.discarded).toBe(true);
  });

  it("P5-032: Gonzo's foil tooth survives a write and a load (owned foil_tooth, worn foilTooth on the mouth)", () => {
    const mem = new MemStorage();
    const a = new SaveStore(mem);
    a.load();
    a.update((s) => {
      s.cosmetics.owned = ['foil_tooth'];
      s.cosmetics.equipped = { mouth: 'foilTooth' };
    });
    const b = new SaveStore(mem).load();
    expect(b.cosmetics.owned).toEqual(['foil_tooth']);
    expect(b.cosmetics.equipped).toEqual({ mouth: 'foilTooth' });
  });

  it('P4-016: the Chapter 3 cosmetics survive a write and a load (owned items.json ids, worn rat ids)', () => {
    const mem = new MemStorage();
    const a = new SaveStore(mem);
    a.load();
    a.update((s) => {
      s.cosmetics.owned = ['eye_patch', 'leather_vest', 'haori_mini'];
      s.cosmetics.equipped = { eyes: 'eyePatch', body: 'leatherVest' };
    });
    const b = new SaveStore(mem).load();
    expect(b.cosmetics.owned).toEqual(['eye_patch', 'leather_vest', 'haori_mini']);
    expect(b.cosmetics.equipped).toEqual({ eyes: 'eyePatch', body: 'leatherVest' });
    const c = new SaveStore(mem);
    c.load();
    c.update((s) => {
      s.cosmetics.equipped.body = 'haoriMini';
    });
    expect(new SaveStore(mem).load().cosmetics.equipped).toEqual({ eyes: 'eyePatch', body: 'haoriMini' });
  });

  it('P3-019: the Chapter 2 cosmetics survive a write and a load (owned items.json ids, worn rat ids)', () => {
    const mem = new MemStorage();
    const a = new SaveStore(mem);
    a.load();
    a.update((s) => {
      s.cosmetics.owned = ['cigarette', 'scarf_knit', 'bandana_red', 'hachimaki', 'fedora'];
      s.cosmetics.equipped = { mouth: 'cigarette', neck: 'scarfKnit', head: 'fedora' };
    });
    const b = new SaveStore(mem).load();
    expect(b.cosmetics.owned).toEqual(['cigarette', 'scarf_knit', 'bandana_red', 'hachimaki', 'fedora']);
    expect(b.cosmetics.equipped).toEqual({ mouth: 'cigarette', neck: 'scarfKnit', head: 'fedora' });
    for (const head of ['bandanaRed', 'hachimaki'] as const) {
      const c = new SaveStore(mem);
      c.load();
      c.update((s) => {
        s.cosmetics.equipped.head = head;
      });
      expect(new SaveStore(mem).load().cosmetics.equipped.head).toBe(head);
    }
  });

  it('notifies subscribers and hands out copies', () => {
    const s = new SaveStore(null);
    let seen = 0;
    const off = s.subscribe((d) => {
      seen = d.cheese;
    });
    s.update((d) => {
      d.cheese = 9;
    });
    expect(seen).toBe(9);
    off();
    s.get().cheese = 100;
    expect(s.get().cheese).toBe(9);
  });
});

describe('P4-070: a save that survives reloads, other tabs and older builds', () => {
  it('keeps resume (a checkpoint of the unfinished mission) and drops a bad one, without a version bump', () => {
    expect(normalizeSave({ resume: { mission: 'M28', checkpoint: 2 } }).resume).toEqual({ mission: 'M28', checkpoint: 2 });
    expect(normalizeSave({ resume: { mission: 'M28', checkpoint: 0 } }).resume).toBeNull();
    expect(normalizeSave({ resume: 'M28' }).resume).toBeNull();
    expect(defaultSave().resume).toBeNull();
    // A v8 save written before the field existed migrates with no resume.
    expect(migrate({ ...defaultSave(), resume: undefined }).save.resume).toBeNull();
  });

  it('flush on page hide retries a failed write and never writes over a save someone else stored', () => {
    const mem = new MemStorage();
    let full = false;
    const flaky = { getItem: (k: string) => mem.getItem(k), removeItem: (k: string) => mem.removeItem(k), setItem: (k: string, v: string) => (full ? (() => { throw new Error('QuotaExceededError'); })() : mem.setItem(k, v)) };
    const s = new SaveStore(flaky);
    s.load();
    s.update((d) => void (d.cheese = 5));
    full = true;
    s.update((d) => void (d.cheese = 6));
    expect(JSON.parse(mem.getItem(SAVE_KEY) ?? '{}').cheese).toBe(5);
    full = false;
    s.flush();
    expect(JSON.parse(mem.getItem(SAVE_KEY) ?? '{}').cheese).toBe(6);
    // A save written straight to storage (a debug page, another tab before its storage event) is taken, not overwritten.
    mem.setItem(SAVE_KEY, JSON.stringify({ ...defaultSave(), cheese: 40 }));
    s.flush();
    expect(JSON.parse(mem.getItem(SAVE_KEY) ?? '{}').cheese).toBe(40);
    expect(s.get().cheese).toBe(40);
  });

  it('adopts what another tab wrote, so its own older copy never overwrites it', () => {
    const mem = new MemStorage();
    const a = new SaveStore(mem);
    const b = new SaveStore(mem);
    a.load();
    b.load();
    a.update((d) => void (d.missions['M10'] = { ...emptyRecord(), completed: true, plays: 1 }));
    let heard = 0;
    b.subscribe(() => heard++);
    b.adoptExternal(mem.getItem(SAVE_KEY));
    expect(heard).toBe(1);
    b.update((d) => void (d.cheese += 1));
    const stored = JSON.parse(mem.getItem(SAVE_KEY) ?? '{}');
    expect(stored.missions.M10.completed).toBe(true);
    expect(stored.cheese).toBe(1);
  });

  it('never writes over a save from a newer build (an old tab, a stale page)', () => {
    const mem = new MemStorage();
    const newer = JSON.stringify({ ...defaultSave(), version: SAVE_VERSION + 1, cheese: 50 });
    mem.setItem(SAVE_KEY, newer);
    const s = new SaveStore(mem);
    s.load();
    expect(s.discarded).toBe(true);
    expect(s.readOnly).toBe(true);
    s.update((d) => void (d.cheese = 1));
    s.reset();
    expect(mem.getItem(SAVE_KEY)).toBe(newer);
    // A newer save written by another tab while this one runs: this page stops writing too.
    const mem2 = new MemStorage();
    const t = new SaveStore(mem2);
    t.load();
    mem2.setItem(SAVE_KEY, newer);
    t.adoptExternal(newer);
    t.update((d) => void (d.cheese = 2));
    expect(mem2.getItem(SAVE_KEY)).toBe(newer);
  });
});

function emptyRecord() {
  return { completed: false, plays: 0, bestTimeSec: null, bestDetections: null, bestGrade: null, cheeseFound: [], optionalDone: [] };
}
