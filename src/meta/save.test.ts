import { describe, expect, it } from 'vitest';
import { COSMETIC_MAKERS } from '../actors/rat';
import { defaultSave, migrate, normalizeSave, SAVE_KEY, SAVE_VERSION, SaveStore } from './save';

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
    expect(fresh.save.version).toBe(2);
    expect(fresh.save.cardsSeen).toEqual([]);
    const played = migrate({ version: 1, cheese: 3, missions: {}, lastMission: 'M01' });
    expect(played.save.cardsSeen).toEqual(['ch1_start']);
    expect(migrate({ version: 1, missions: { M02: { completed: true } } }).save.cardsSeen).toEqual(['ch1_start']);
    expect(migrate({ version: 1, missions: { TEST: { completed: true } } }).save.cardsSeen).toEqual([]);
    expect(normalizeSave({ cardsSeen: ['ch1_start', 4, 'ch1_start'] }).cardsSeen).toEqual(['ch1_start']);
  });

  it('keeps a current save as it is', () => {
    const s = defaultSave();
    s.cheese = 7;
    s.missions['M01'] = { completed: true, plays: 2, bestTimeSec: 61.5, bestDetections: 0, bestGrade: 'A', cheeseFound: ['c1'], optionalDone: [] };
    s.buff = { dish: 'cheese_rind_ramen', grade: 'B' };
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
