import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { defaultSave } from '../meta/save';
import { buildUpgrade, equipGadget, magnetRange, workshopGadgets } from '../meta/workshop';
import { MAGNET, MAGNET_ID, arcPoint, fitsGap, itemSize, landingFor, lineVerdict, magnetArmed, pullNoises, pullRange, pullRefusal, selectPull, type Crossing, type PullTarget, type Pullable } from './magnet';

const from: Vec3Tuple = [0, 0.05, 0];
const at = (z: number, y = 0.05): Vec3Tuple => [0, y, z];
const target = (id: string, z: number, o: Partial<Pullable> = {}): PullTarget => ({ pull: { id, point: at(z), kind: 'key', ...o }, at: at(z) });
const open = (): Crossing[] => [];

describe('magnet charm (P5-016)', () => {
  it('pulls within 3 m, and within 4.5 m with the Stronger pull built', () => {
    const save = defaultSave();
    save.gadgets.owned = ['thread_line', MAGNET_ID];
    expect(magnetRange(save)).toBe(3);
    expect(pullRange(false)).toBe(3);
    expect(pullRange(true)).toBe(4.5);
    const near = [target('k', 2.9)];
    const mid = [target('k', 3.4)];
    expect(selectPull(near, from, 0, magnetRange(save), open)?.pull.id).toBe('k');
    expect(selectPull(mid, from, 0, magnetRange(save), open)).toBeNull();
    expect(pullRefusal({ swimming: false, carrying: false, free: true }, mid, from, 0, magnetRange(save), open)).toBe('out_of_range');
    save.cheese = 100;
    save.parts = { magnet: 1 };
    const built = buildUpgrade(save, 'magnet_strong');
    expect(built).not.toBeNull();
    const strong = built?.save ?? save;
    expect(magnetRange(strong)).toBe(4.5);
    expect(selectPull(mid, from, 0, magnetRange(strong), open)?.dist).toBeCloseTo(3.4, 6);
    expect(selectPull([target('k', 4.6)], from, 0, magnetRange(strong), open)).toBeNull();
    // The workshop's page line follows the upgrade.
    expect(workshopGadgets(strong).find((g) => g.id === MAGNET_ID)?.stats).toEqual(['Pull range: 4.5 m']);
    expect(workshopGadgets(save).find((g) => g.id === MAGNET_ID)?.stats).toEqual(['Pull range: 3 m']);
  });

  it('only in front, the nearest first, and a blocked line fails', () => {
    expect(selectPull([target('k', -1)], from, 0, 3, open)).toBeNull();
    expect(selectPull([target('far', 2), target('near', 1)], from, 0, 3, open)?.pull.id).toBe('near');
    const wall = (): Crossing[] => [null];
    expect(selectPull([target('k', 1)], from, 0, 3, wall)).toBeNull();
    expect(pullRefusal({ swimming: false, carrying: false, free: true }, [target('k', 1)], from, 0, 3, wall)).toBe('blocked');
    // A blocked near one is skipped for a clear far one.
    const cross = (t: PullTarget): Crossing[] => (t.pull.id === 'near' ? [null] : []);
    expect(selectPull([target('far', 2), target('near', 1)], from, 0, 3, cross)?.pull.id).toBe('far');
    expect(pullRefusal({ swimming: false, carrying: false, free: true }, [], from, 0, 3, open)).toBe('none');
    // One under the nose is picked up by mouth, not pulled.
    expect(selectPull([target('k', 0.1)], from, 0, 3, open)).toBeNull();
    expect(pullRefusal({ swimming: false, carrying: false, free: true }, [target('k', 0.1)], from, 0, 3, open)).toBe('none');
  });

  it('passes a 1 cm grille with a small item and is blocked by it with a big one', () => {
    expect(itemSize({ kind: 'capsule' })).toBe(MAGNET.size.capsule);
    expect(fitsGap(itemSize({ kind: 'capsule' }), 0.01)).toBe(true);
    expect(fitsGap(itemSize({ kind: 'key' }), 0.01)).toBe(true);
    expect(fitsGap(0.025, 0.01)).toBe(false);
    expect(lineVerdict([0.01], MAGNET.size.capsule)).toBe('grille');
    expect(lineVerdict([0.01], 0.025)).toBe('blocked');
    expect(lineVerdict([0.01, null], MAGNET.size.pin)).toBe('blocked');
    expect(lineVerdict([], 0.025)).toBe('clear');
    const grille = (): Crossing[] => [0.01];
    const tube = target('tube', 0.8, { kind: 'capsule', grille: { tag: 'g', gap: 0.01 } });
    const ring = target('ring', 0.7, { kind: 'key', size: 0.025, grille: { tag: 'g', gap: 0.01 } });
    const aim = selectPull([ring, tube], from, 0, 3, grille);
    expect(aim?.pull.id).toBe('tube');
    expect(aim?.via).toBe('grille');
    expect(selectPull([ring], from, 0, 3, grille)).toBeNull();
  });

  it('not while swimming or carrying; lands in the mouth, at a marked drop, or at the feet when the mouth filled', () => {
    const t = [target('k', 1)];
    expect(pullRefusal({ swimming: true, carrying: false, free: true }, t, from, 0, 3, open)).toBe('swimming');
    expect(pullRefusal({ swimming: false, carrying: true, free: true }, t, from, 0, 3, open)).toBe('carrying');
    expect(pullRefusal({ swimming: false, carrying: false, free: false }, t, from, 0, 3, open)).toBe('busy');
    expect(pullRefusal({ swimming: false, carrying: false, free: true }, t, from, 0, 3, open)).toBeNull();
    expect(landingFor({}, true)).toBe('mouth');
    expect(landingFor({}, false)).toBe('feet');
    expect(landingFor({ drop: [1, 0, 1] }, true)).toBe('drop');
  });

  it('clinks 2.0 m at the start and the landing, and flies a 0.6 s arc from the item to the mouth', () => {
    const a: Vec3Tuple = [0, 0.1, 2];
    const b: Vec3Tuple = [0, 0.05, 0];
    const n = pullNoises(a, b);
    expect(n.map((x) => [x.phase, x.t, x.radius])).toEqual([
      ['start', 0, 2.0],
      ['land', 0.6, 2.0],
    ]);
    expect(n[0]?.pos).toEqual(a);
    expect(n[1]?.pos).toEqual(b);
    expect(MAGNET.pull).toBe(0.6);
    expect(arcPoint(a, b, 0)).toEqual(a);
    const end = arcPoint(a, b, 1);
    for (let i = 0; i < 3; i++) expect(end[i]).toBeCloseTo(b[i] as number, 9);
    // Over the straight line in the middle, and flat while still going through a grille (the first 20%).
    const mid = arcPoint(a, b, 0.5);
    expect(mid[1]).toBeGreaterThan(0.1);
    const early = arcPoint(a, b, 0.2, 0.3);
    const straightY = a[1] + (b[1] - a[1]) * (2 - early[2]) / 2;
    expect(early[1]).toBeCloseTo(straightY, 9);
  });

  it('one gadget at a time: the magnet in the slot takes the Thread-Line or the shield out', () => {
    const g = { owned: ['thread_line', 'bottlecap_shield', MAGNET_ID], equipped: 'bottlecap_shield' as string | null, pouch: null, upgrades: {} };
    const m = equipGadget(g, MAGNET_ID);
    expect(m?.equipped).toBe(MAGNET_ID);
    expect(magnetArmed(m?.equipped ?? null)).toBe(true);
    const t = equipGadget(m ?? g, 'thread_line');
    expect(t?.equipped).toBe('thread_line');
    expect(magnetArmed(t?.equipped ?? null)).toBe(false);
    expect(magnetArmed('bottlecap_shield')).toBe(false);
    expect(equipGadget({ ...g, owned: ['thread_line'] }, MAGNET_ID)).toBeNull();
  });
});
