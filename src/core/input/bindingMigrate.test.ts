import { describe, expect, it } from 'vitest';
import { migrateBindings } from './bindingMigrate';
import { BINDINGS_KEY, BINDINGS_NOTICE_KEY, loadBindings, takeBindingNotice } from './bindingStore';
import { BINDINGS_VERSION, defaultBindings, findConflicts, parseBindings, type BindingMap } from './bindings';
import { REBINDABLE_ACTIONS } from './labels';

const b = (source: string) => ({ type: 'button', source });
/** A version 1 file as the old game wrote it (before P5-012 there was no block, squeak was Q and pad B). */
const v1 = (overrides: Record<string, unknown>): string => JSON.stringify({ v: 1, overrides });

const mem = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

/** Every keyboard, mouse or pad source used by two gameplay actions (none may share since P5-072). */
function duplicates(m: BindingMap): string[] {
  const out: string[] = [];
  for (const a of REBINDABLE_ACTIONS) {
    for (const x of m[a]) {
      const others = findConflicts(m, x.source, a).filter((o) => (REBINDABLE_ACTIONS as readonly string[]).includes(o));
      if (others.length) out.push(`${a}/${others.join(',')}:${x.source}`);
    }
  }
  return out;
}

describe('bindings migration v1 to v2 (P5-068)', () => {
  it('an old file with squeak on Q moves squeak to V, block keeps Q, no duplicate', () => {
    // The player changed squeak's pad button, so the old file stored squeak with Q.
    const mig = migrateBindings(v1({ squeak: [b('key:KeyQ'), b('pad:b3')], gnaw: [b('key:KeyZ'), b('pad:b1')] }));
    expect(mig).not.toBeNull();
    expect(mig?.from).toBe(1);
    expect(mig?.notice).toBe('');
    const m = parseBindings(mig?.json);
    expect(m.squeak.map((x) => x.source)).toEqual(['key:KeyV', 'pad:b3']);
    expect(m.block.map((x) => x.source)).toEqual(['key:KeyQ', 'mouse:2', 'pad:b4']);
    expect(m.gnaw.map((x) => x.source)).toEqual(['key:KeyZ', 'pad:b1']);
    expect(findConflicts(m, 'key:KeyQ')).toEqual(['block']);
    expect(findConflicts(m, 'key:KeyV')).toEqual(['squeak']);
    expect(duplicates(m)).toEqual([]);
    expect((JSON.parse(mig?.json ?? '{}') as { v: number }).v).toBe(BINDINGS_VERSION);
  });
  it('an old file that never changed squeak (Q by the old default) ends on V too', () => {
    const m = parseBindings(migrateBindings(v1({ gnaw: [b('key:KeyZ'), b('pad:b3')] }))?.json);
    expect(m.squeak).toEqual(defaultBindings().squeak);
    expect(m.block).toEqual(defaultBindings().block);
    expect(duplicates(m)).toEqual([]);
  });
  it('V taken by a custom bind leaves squeak without a key and flags the notice', () => {
    const mig = migrateBindings(v1({ interact: [b('key:KeyV'), b('pad:b2')] }));
    const m = parseBindings(mig?.json);
    expect(m.interact.map((x) => x.source)).toEqual(['key:KeyV', 'pad:b2']);
    expect(m.squeak.map((x) => x.source)).toEqual(['pad:b1']);
    expect(m.block.map((x) => x.source)).toEqual(['key:KeyQ', 'mouse:2', 'pad:b4']);
    expect(findConflicts(m, 'key:KeyV')).toEqual(['interact']);
    expect(findConflicts(m, 'key:KeyQ')).toEqual(['block']);
    expect(duplicates(m)).toEqual([]);
    expect(mig?.notice).toMatch(/Squeak has no key/);
    expect(mig?.notice).toMatch(/Interact/);
  });
  it('a squeak with only Q is stored as unbound, not put back on its default', () => {
    const mig = migrateBindings(v1({ squeak: [b('key:KeyQ')], dodge: [b('key:KeyV'), b('mouse:3'), b('pad:b5')] }));
    const m = parseBindings(mig?.json);
    expect(m.squeak).toEqual([]);
    expect(mig?.notice).toMatch(/Squeak has no key/);
  });
  it('a custom bind on Q keeps Q and block lets go of it, with a notice', () => {
    const mig = migrateBindings(v1({ squeak: [b('key:KeyZ'), b('pad:b1')], interact: [b('key:KeyQ'), b('pad:b2')] }));
    const m = parseBindings(mig?.json);
    expect(m.interact[0]?.source).toBe('key:KeyQ');
    expect(m.squeak[0]?.source).toBe('key:KeyZ');
    expect(m.block.map((x) => x.source)).toEqual(['mouse:2', 'pad:b4']);
    expect(duplicates(m)).toEqual([]);
    // The right mouse button is still a block key: no notice needed.
    expect(mig?.notice).toBe('');
  });
  it('an old file whose gadget kept G but changed nothing else is left on the new defaults', () => {
    // A version 1 file that changed gadget's key: the old default list (G, the right mouse button, LB) with H for G.
    const mig = migrateBindings(v1({ gadget: [b('key:KeyH'), b('mouse:2'), b('pad:b4')] }));
    const m = parseBindings(mig?.json);
    expect(m.gadget.map((x) => x.source)).toEqual(['key:KeyH', 'mouse:4', 'pad:b15']);
    expect(m.block).toEqual(defaultBindings().block);
    expect(duplicates(m)).toEqual([]);
    expect(mig?.notice).toBe('');
  });
  it('current, newer, missing or broken files are left alone', () => {
    expect(migrateBindings(null)).toBeNull();
    expect(migrateBindings('{nope')).toBeNull();
    expect(migrateBindings(JSON.stringify({ v: BINDINGS_VERSION, overrides: {} }))).toBeNull();
    expect(migrateBindings(JSON.stringify({ v: BINDINGS_VERSION + 1, overrides: {} }))).toBeNull();
    // No version: the first format, version 1.
    expect(migrateBindings(JSON.stringify({ overrides: {} }))?.from).toBe(1);
  });
  it('loadBindings stores the upgrade at once and the notice is read once', () => {
    const s = mem();
    s.data.set(BINDINGS_KEY, v1({ interact: [b('key:KeyV'), b('pad:b2')] }));
    const m = loadBindings(s);
    expect(m.squeak.map((x) => x.source)).toEqual(['pad:b1']);
    expect((JSON.parse(s.data.get(BINDINGS_KEY) ?? '{}') as { v: number }).v).toBe(BINDINGS_VERSION);
    expect(s.data.has(BINDINGS_NOTICE_KEY)).toBe(true);
    expect(takeBindingNotice(s)).toMatch(/Squeak has no key/);
    expect(takeBindingNotice(s)).toBe('');
    // A second load reads the stored current file: same map, no new notice.
    expect(loadBindings(s)).toEqual(m);
    expect(s.data.has(BINDINGS_NOTICE_KEY)).toBe(false);
  });
  it('an empty stored list never unbinds movement, the camera or pause', () => {
    const m = parseBindings(JSON.stringify({ v: BINDINGS_VERSION, overrides: { move: [], pause: [], ui_confirm: [], squeak: [] } }));
    expect(m.move).toEqual(defaultBindings().move);
    expect(m.pause).toEqual(defaultBindings().pause);
    expect(m.ui_confirm).toEqual(defaultBindings().ui_confirm);
    expect(m.squeak).toEqual([]);
  });
});

/** A version 2 file (P5-012 to P5-071: the gadget button shared the right mouse button and LB with block). */
const v2 = (overrides: Record<string, unknown>): string => JSON.stringify({ v: 2, overrides });

describe('bindings migration v2 to v3 (P5-072)', () => {
  it('a file that never changed gadget gets the new gadget button, block keeps the right mouse button and LB', () => {
    const mig = migrateBindings(v2({ gnaw: [b('key:KeyZ'), b('pad:b3')] }));
    expect(mig?.from).toBe(2);
    expect(mig?.notice).toBe('');
    const m = parseBindings(mig?.json);
    expect(m.gadget).toEqual(defaultBindings().gadget);
    expect(m.block).toEqual(defaultBindings().block);
    expect(duplicates(m)).toEqual([]);
    expect((JSON.parse(mig?.json ?? '{}') as { v: number }).v).toBe(BINDINGS_VERSION);
  });
  it('a gadget stored with the shared right mouse button and LB moves them to Mouse 5 and the D-pad right', () => {
    const mig = migrateBindings(v2({ gadget: [b('key:KeyH'), b('mouse:2'), b('pad:b4')] }));
    const m = parseBindings(mig?.json);
    expect(m.gadget.map((x) => x.source)).toEqual(['key:KeyH', 'mouse:4', 'pad:b15']);
    expect(findConflicts(m, 'mouse:2')).toEqual(['block']);
    expect(findConflicts(m, 'pad:b4')).toEqual(['block']);
    expect(duplicates(m)).toEqual([]);
    expect(mig?.notice).toBe('');
  });
  it('a verb the player put on the D-pad right keeps it; gadget has no pad button and says so', () => {
    const mig = migrateBindings(v2({ throw: [b('key:KeyT'), b('mouse:1'), b('pad:b15')] }));
    const m = parseBindings(mig?.json);
    expect(m.throw.map((x) => x.source)).toEqual(['key:KeyT', 'mouse:1', 'pad:b15']);
    expect(m.gadget.map((x) => x.source)).toEqual(['key:KeyG', 'mouse:4']);
    expect(duplicates(m)).toEqual([]);
    expect(mig?.notice).toBe('Gadget has no pad button: Right stays on Throw. Pick one below.');
  });
  it('a verb on Mouse 5 keeps it; gadget keeps G, no notice', () => {
    const mig = migrateBindings(v2({ dodge: [b('key:KeyX'), b('mouse:4'), b('pad:b5')] }));
    const m = parseBindings(mig?.json);
    expect(m.gadget.map((x) => x.source)).toEqual(['key:KeyG', 'pad:b15']);
    expect(duplicates(m)).toEqual([]);
    expect(mig?.notice).toBe('');
  });
  it('the shipped defaults pass through every step unchanged', () => {
    for (const v of [1, 2, 3]) {
      const m = parseBindings(migrateBindings(JSON.stringify({ v, overrides: {} }))?.json);
      expect(m, `from ${v}`).toEqual(defaultBindings());
    }
  });
});

describe('bindings migration v3 to v4 (P5-023)', () => {
  const v3 = (overrides: Record<string, unknown>): string => JSON.stringify({ v: 3, overrides });
  it('a version 3 file gets Ginko\'s commands on 1, 2 and the D-pad left and down, nothing else moves', () => {
    const mig = migrateBindings(v3({ gnaw: [b('key:KeyZ'), b('pad:b3')] }));
    expect(mig?.from).toBe(3);
    expect(mig?.notice).toBe('');
    const m = parseBindings(mig?.json);
    expect(m.ally_hold.map((x) => x.source)).toEqual(['key:Digit1', 'pad:b14']);
    expect(m.ally_distract.map((x) => x.source)).toEqual(['key:Digit2', 'pad:b13']);
    expect(m.gnaw.map((x) => x.source)).toEqual(['key:KeyZ', 'pad:b3']);
    expect(duplicates(m)).toEqual([]);
  });
  it('a verb the player put on 1 keeps it; Ginko wait has no key and says so', () => {
    const mig = migrateBindings(v3({ squeak: [b('key:Digit1'), b('pad:b1')] }));
    const m = parseBindings(mig?.json);
    expect(m.squeak.map((x) => x.source)).toEqual(['key:Digit1', 'pad:b1']);
    expect(m.ally_hold.map((x) => x.source)).toEqual(['pad:b14']);
    expect(duplicates(m)).toEqual([]);
    expect(mig?.notice).toBe('Ginko wait has no key: 1 stays on Squeak. Pick one below.');
  });
  it('a verb on the D-pad down keeps it; Ginko distract has no pad button and says so', () => {
    const mig = migrateBindings(v3({ throw: [b('key:KeyT'), b('mouse:1'), b('pad:b13')] }));
    const m = parseBindings(mig?.json);
    expect(m.ally_distract.map((x) => x.source)).toEqual(['key:Digit2']);
    expect(duplicates(m)).toEqual([]);
    expect(mig?.notice).toBe('Ginko distract has no pad button: Down stays on Throw. Pick one below.');
  });
});
