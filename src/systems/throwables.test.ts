import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../core/events';
import { GuardSystem } from '../actors/ai/guards';
import type { GuardEnv, PlayerView } from '../actors/ai/guard';
import type { ActorSpawn } from '../actors/ai/spawn';
import { CatActor, type CatEnv, type CatPlayerView } from '../actors/cat/cat';
import { Fuse, PEPPER_SENSES, PepperPuff, THROW, ThrowPouch, clampThrow, hearsBang, isThrowItem, lobAt, makeLob, senseOpen, sneezePose } from './throwables';
import { defaultSave, migrate, normalizeSave, pouchItem, SAVE_VERSION, SaveStore, equippedGadget } from '../meta/save';
import { equipGadget, throwUses, workshopGadgets } from '../meta/workshop';
import { isThrowableId } from '../meta/rewards';
import { loadoutFor } from '../meta/loadout';
import { applyMissionRewards } from '../meta/progress';

// P4-007 (GAME.md "Chapter 3 systems": Throwables): the throw range clamp, the uses per job, the puff and blind timing, the
// firecracker's fuse and radius, the pouch slot in the save. Guards and cats are the real actors on a headless bus (no
// physics, no navmesh: paths are straight lines), the rat's view from a stub.

const DT = 1 / 60;

describe('throw rules (pure)', () => {
  it('clamps the throw to 1 to 4 m from the feet along the aimed bearing', () => {
    const feet: Vec3Tuple = [1, 0.2, -2];
    const near = clampThrow(feet, [1.3, 0, -2], 0);
    expect(near.dist).toBe(1);
    expect(near.clamped).toBe(true);
    expect(near.x).toBeCloseTo(2, 6);
    expect(near.z).toBeCloseTo(-2, 6);
    const mid = clampThrow(feet, [1, 0, 0.5], 0);
    expect(mid.dist).toBeCloseTo(2.5, 6);
    expect(mid.clamped).toBe(false);
    const far = clampThrow(feet, [1 + 30, 0, -2 + 40], 0);
    expect(far.dist).toBe(4);
    expect(Math.hypot(far.x - 1, far.z + 2)).toBeCloseTo(4, 6);
    // Along the same bearing (3:4).
    expect((far.x - 1) / (far.z + 2)).toBeCloseTo(0.75, 6);
    // Aimed straight down at the feet: 1 m along the fallback yaw.
    const self = clampThrow(feet, feet, Math.PI / 2);
    expect(self.dist).toBe(1);
    expect(self.x).toBeCloseTo(2, 6);
    expect(THROW.minRange).toBe(1);
    expect(THROW.maxRange).toBe(4);
  });

  it('lobs on a parabola that lands exactly on the spot, longer throws fly longer, a ceiling keeps the arc under it', () => {
    const a: Vec3Tuple = [0, 0.09, 0];
    const b: Vec3Tuple = [3, 0, 0];
    const l = makeLob(a, b);
    expect(l.time).toBeCloseTo(THROW.flight.base + THROW.flight.perM * 3, 6);
    expect(lobAt(l, l.time)).toEqual(b);
    expect(lobAt(l, 0)).toEqual(a);
    const top = lobAt(l, l.time / 2);
    expect(top[1]).toBeCloseTo(0.045 + l.rise, 6);
    expect(makeLob(a, [1, 0, 0]).time).toBeLessThan(l.time);
    const low = makeLob(a, b, 0.4);
    expect(lobAt(low, low.time / 2)[1]).toBeLessThanOrEqual(0.4 - THROW.headroom + 1e-9);
  });

  it('uses per job: two pellets (a third press does nothing), one firecracker, a refill gives them back', () => {
    const p = new ThrowPouch();
    const pellets = throwUses(null, 'pepper_pellet');
    const crackers = throwUses(null, 'firecracker');
    expect(pellets).toBe(2);
    expect(crackers).toBe(1);
    expect(p.use('pepper_pellet', pellets)).toBe(true);
    expect(p.use('pepper_pellet', pellets)).toBe(true);
    expect(p.left('pepper_pellet', pellets)).toBe(0);
    expect(p.use('pepper_pellet', pellets)).toBe(false);
    expect(p.left('pepper_pellet', pellets)).toBe(0);
    // Counted per item: the firecracker is its own.
    expect(p.use('firecracker', crackers)).toBe(true);
    expect(p.use('firecracker', crackers)).toBe(false);
    p.refill();
    expect(p.left('pepper_pellet', pellets)).toBe(2);
    expect(p.left('firecracker', crackers)).toBe(1);
    // Denki's Third pellet: three a job.
    const s = defaultSave();
    s.gadgets.upgrades['pepper_pellet_3'] = 1;
    expect(throwUses(s, 'pepper_pellet')).toBe(3);
    expect(throwUses(s, 'thread_line')).toBe(0);
    expect(isThrowItem('pepper_pellet')).toBe(true);
    expect(isThrowItem('thread_line')).toBe(false);
  });

  it('the puff hangs 3 s over a 0.6 m circle, each actor breathes it once', () => {
    const puff = new PepperPuff('p1', [0, 0, 0]);
    expect(puff.contains([0.59, 0, 0])).toBe(true);
    expect(puff.contains([0.61, 0, 0])).toBe(false);
    expect(puff.contains([0.3, 1.0, 0.3])).toBe(true);
    expect(puff.contains([0, 2.2, 0])).toBe(false);
    expect(puff.touch('cook')).toBe(true);
    expect(puff.touch('cook')).toBe(false);
    let t = 0;
    while (puff.step(DT)) t += DT;
    expect(t).toBeGreaterThan(THROW.pellet.life - 2 * DT);
    expect(t).toBeLessThan(THROW.pellet.life + DT);
    expect(puff.contains([0, 0, 0])).toBe(false);
    expect(THROW.pellet.radius).toBe(0.6);
    expect(THROW.pellet.life).toBe(3);
    expect(THROW.pellet.blind).toBe(3);
  });

  it('the firecracker bangs 2.5 s after it lands, once, and is heard 8 m off whatever the masking', () => {
    const f = new Fuse('f1', [0, 0, 0]);
    let n = 0;
    let at = -1;
    for (let i = 1; i <= 400; i++) {
      if (f.step(DT)) {
        n++;
        at = i * DT;
      }
    }
    expect(n).toBe(1);
    expect(at).toBeCloseTo(THROW.firecracker.fuse, 1);
    expect(Math.abs(at - 2.5)).toBeLessThan(DT + 1e-9);
    expect(THROW.firecracker.bang).toBe(8);
    expect(hearsBang(7.9)).toBe(true);
    expect(hearsBang(8.1)).toBe(false);
    expect(hearsBang(11.9, 1.5)).toBe(true);
  });

  it('the sneeze tips the head back, snaps it down and recovers; the eyes shut while blind', () => {
    expect(sneezePose(0.3, 3).head).toBeLessThan(-0.1);
    expect(sneezePose(THROW.sneeze.windup + THROW.sneeze.snap, 3).head).toBeGreaterThan(0.3);
    expect(Math.abs(sneezePose(1.2, 0).head)).toBeLessThan(0.02);
    expect(sneezePose(1.2, 2).eyes).toBeLessThan(0.3);
    expect(sneezePose(1.2, 0).eyes).toBe(1);
  });
});

/** A room with guards on a headless bus: the rat's view from a stub, an event log with sim times. */
function lab(spawns: ActorSpawn[], anchors: Record<string, { pos: Vec3Tuple; yaw: number }>, rat: { pos: Vec3Tuple; light: number }) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown; t: number }> = [];
  let time = 0;
  bus.onAny((type, data) => void events.push({ type, data, t: time }));
  const env: GuardEnv = {
    player: (): PlayerView | null => ({ pos: rat.pos, movement: 'walk', scale: 1, hidden: false }),
    light: () => rat.light,
    occluded: () => false,
    masking: () => [{ center: [0, 0, 0], radius: 50, factor: 0.2 }],
  };
  const guards = new GuardSystem(bus, null, null, new THREE.Scene(), (n) => anchors[n] ?? null, env);
  for (const s of spawns) expect(guards.spawn(s).guard, s.id).toBeTruthy();
  const info = (id: string) => guards.info(id)[0] as NonNullable<ReturnType<GuardSystem['info']>[number]>;
  const run = (s: number, each?: () => void): void => {
    for (let i = 0; i < Math.round(s / DT); i++) {
      guards.step(DT);
      time += DT;
      each?.();
    }
  };
  return { bus, events, guards, info, run, now: () => time };
}

describe('pepper and the firecracker on real guards and a cat (headless)', () => {
  it('a guard in the puff sneezes and is blind 3 s: no sight of a lit rat in front of him, then he sees it again', () => {
    // The cook faces a walking rat 2.5 m in front of him in a lit room; a pellet bursts at his feet.
    const rat = { pos: [0, 0, 2.5] as Vec3Tuple, light: 0.8 };
    const L = lab([{ id: 'cook', archetype: 'night_cook', at: 'post', route: [{ anchor: 'post', wait: 9999, look: false, yaw: 0 }] }], { post: { pos: [0, 0, 0], yaw: 0 } }, rat);
    L.run(0.1);
    const before = L.info('cook');
    expect(before.rate).toBeGreaterThan(0);
    const puff = new PepperPuff('p', [0.2, 0, 0.1]);
    expect(L.guards.pepper(puff, THROW.pellet.blind)).toEqual(['cook']);
    // Breathed once: still in it, no second sneeze.
    expect(L.guards.pepper(puff, THROW.pellet.blind)).toEqual([]);
    const sneeze = L.events.filter((e) => e.type === 'ai:sneeze');
    expect(sneeze).toHaveLength(1);
    expect(sneeze[0]?.data).toMatchObject({ id: 'cook', kind: 'human', seconds: 3, archetype: 'night_cook' });
    expect(L.events.some((e) => e.type === 'sfx:play' && (e.data as { id: string }).id === 'sfx_human_sneeze')).toBe(true);
    let maxRate = 0;
    let blindSteps = 0;
    L.run(2.95, () => {
      const i = L.info('cook');
      maxRate = Math.max(maxRate, i.rate);
      if (i.blind === 'peppered') blindSteps++;
    });
    expect(maxRate).toBe(0);
    expect(blindSteps).toBeGreaterThanOrEqual(Math.round(2.95 / DT) - 1);
    expect(L.info('cook').peppered).toBeGreaterThan(0);
    L.run(0.15);
    const after = L.info('cook');
    expect(after.peppered).toBe(0);
    expect(after.blind).not.toBe('peppered');
    expect(after.rate).toBeGreaterThan(0);
  });

  it('P4-039: a peppered guard gains no meter from sight or the close senses for 3 s; hearing still fills it', () => {
    expect(PEPPER_SENSES).toEqual({ sight: false, close: false, hearing: true });
    expect(senseOpen('sight', true) || senseOpen('close', true)).toBe(false);
    expect(senseOpen('hearing', true) && senseOpen('sight', false) && senseOpen('close', false)).toBe(true);
    // A lit rat walking 0.9 m in front of the cook: he is filling his meter when the pellet bursts.
    const rat = { pos: [0, 0, 0.9] as Vec3Tuple, light: 0.8 };
    const L = lab([{ id: 'cook', archetype: 'night_cook', at: 'post', route: [{ anchor: 'post', wait: 9999, look: false, yaw: 0 }] }], { post: { pos: [0, 0, 0], yaw: 0 } }, rat);
    L.run(0.15);
    const before = L.info('cook').meter;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(0.5);
    expect(L.guards.pepper(new PepperPuff('p', [0.1, 0, 0.1]), THROW.pellet.blind)).toEqual(['cook']);
    expect(L.info('cook').pepperGain).toEqual({ heard: 0, seen: 0 });
    // Sight and the close senses: the rat walks in the light, right up to his shoes (0.25 m), and he is tipped off to search
    // exactly there. Step by step the meter never rises.
    expect(L.guards.tipOff('cook', [[0, 0, 0.25]])).toBe(true);
    let last = L.info('cook').meter;
    let rises = 0;
    let steps = 0;
    L.run(2.0, () => {
      steps++;
      rat.pos = [0, 0, Math.max(0.25, 0.9 - steps * DT * 0.5)];
      const m = L.info('cook').meter;
      if (m > last + 1e-9) rises++;
      last = m;
    });
    expect(rises).toBe(0);
    expect(L.info('cook').peppered).toBeGreaterThan(0.9);
    expect(L.info('cook').pepperGain).toEqual({ heard: 0, seen: 0 });
    // Hearing stays on: a squeak at his feet fills the meter, and it is counted as heard.
    const m0 = L.info('cook').meter;
    L.bus.emit('noise:emit', { kind: 'squeak', pos: [...rat.pos], radius: 3, surface: 'tile', source: 'player' });
    const heard = L.info('cook').pepperGain?.heard ?? 0;
    expect(heard).toBeGreaterThan(0);
    expect(L.info('cook').meter).toBeCloseTo(m0 + heard, 3);
    // The rest of the spell: still nothing from sight, then he sees the rat again.
    L.run(0.85);
    expect(L.info('cook').peppered).toBeGreaterThan(0);
    expect(L.info('cook').pepperGain?.seen).toBe(0);
    L.run(0.2);
    const after = L.info('cook');
    expect(after.peppered).toBe(0);
    expect(after.pepperGain?.seen).toBe(0);
    expect(after.rate).toBeGreaterThan(0);
  });

  it('the bang 5 m away sends two guards to look at the spot through any masking, and wakes a sleeper', () => {
    const rat = { pos: [-10, 0, -10] as Vec3Tuple, light: 0.05 };
    const anchors = { a: { pos: [-3, 0, 4] as Vec3Tuple, yaw: Math.PI }, b: { pos: [4, 0, 3] as Vec3Tuple, yaw: Math.PI }, bench: { pos: [0, 0, -5] as Vec3Tuple, yaw: 0 }, far: { pos: [12, 0, 0] as Vec3Tuple, yaw: 0 } };
    const L = lab(
      [
        { id: 'cook', archetype: 'night_cook', at: 'a', route: [{ anchor: 'a', wait: 9999, look: false, yaw: Math.PI }] },
        { id: 'officer', archetype: 'officer', at: 'b', route: [{ anchor: 'b', wait: 9999, look: false, yaw: Math.PI }] },
        { id: 'bather', archetype: 'bather', at: 'bench', sleep: { seat: 0.42, footZ: 0.4 } },
        { id: 'far', archetype: 'night_cook', at: 'far', route: [{ anchor: 'far', wait: 9999, look: false, yaw: 0 }] },
      ],
      anchors,
      rat,
    );
    L.run(0.2);
    const at: Vec3Tuple = [0, 0, 0];
    const heard = L.guards.bang(at, THROW.firecracker.bang);
    const by = new Map(heard.map((h) => [h.id, h]));
    expect(by.get('cook')?.did).toBe('look');
    expect(by.get('officer')?.did).toBe('look');
    expect(by.get('bather')?.did).toBe('wake');
    // 12 m off: out of the 8 m.
    expect(by.has('far')).toBe(false);
    for (const id of ['cook', 'officer']) {
      const st = L.events.find((e) => e.type === 'ai:state' && (e.data as { id: string }).id === id);
      expect(st?.data).toMatchObject({ to: 'investigate', reason: 'bang' });
    }
    expect(L.events.some((e) => e.type === 'ai:sleeper' && (e.data as { id: string; phase: string }).phase === 'wake')).toBe(true);
    // They walk over (straight paths headless) and stop short of it.
    L.run(8);
    for (const id of ['cook', 'officer']) {
      const p = L.info(id).pos;
      const d = Math.hypot(p[0] - at[0], p[2] - at[2]);
      expect(d, id).toBeLessThan(1.0);
      expect(d, id).toBeGreaterThan(0.3);
    }
  });

  it('a cat in the puff sneezes, is blind 3 s (it loses the rat), and a sleeping cat wakes at the bang', () => {
    const bus = new EventBus<GameEvents>();
    const events: Array<{ type: string; data: unknown }> = [];
    bus.onAny((type, data) => void events.push({ type, data }));
    const view: CatPlayerView = { pos: [0.6, 0, 0], movement: 'walk', hidden: false, squeezed: false, scale: 1 };
    const env: CatEnv = { player: () => view, light: () => 0.3, occluded: () => false, masking: () => [] };
    const cat = new CatActor({ id: 'cat', at: [0, 0.3, 0], yaw: Math.PI / 2 }, bus, null);
    // Asleep: a bang 5 m away wakes it (and it attends to the spot), whatever the masking.
    const h = cat.hearBang([5, 0, 0], THROW.firecracker.bang);
    expect(h?.did).toBe('wake');
    expect(cat.info().state).toBe('awake');
    expect(cat.info().attend?.[0]).toBeCloseTo(5, 3);
    for (let i = 0; i < 30; i++) cat.step(DT, env);
    expect(cat.info().sight).toBeGreaterThan(0);
    const puff = new PepperPuff('p', [0.1, 0.3, 0]);
    expect(puff.contains(cat.pos)).toBe(true);
    expect(cat.pepper(THROW.pellet.blind, puff.id, puff.at)).toBe(true);
    expect(events.some((e) => e.type === 'ai:sneeze' && (e.data as { kind: string }).kind === 'cat')).toBe(true);
    expect(events.some((e) => e.type === 'sfx:play' && (e.data as { id: string }).id === 'sfx_cat_sneeze')).toBe(true);
    let perceived = 0;
    for (let i = 0; i < Math.round(2.9 / DT); i++) {
      cat.step(DT, env);
      if (cat.info().perceived) perceived++;
    }
    expect(perceived).toBe(0);
    expect(cat.info().peppered).toBeGreaterThan(0);
    for (let i = 0; i < 12; i++) cat.step(DT, env);
    expect(cat.info().peppered).toBe(0);
    cat.dispose();
  });
});

describe('the pouch slot in the save (P4-007, save v7)', () => {
  it('backfills: a v6 save with a pellet in the gadget slot moves it to the pouch; an owned throwable fills an empty pouch', () => {
    const v6 = { version: 6, cheese: 4, missions: {}, gadgets: { owned: ['pepper_pellet', 'thread_line'], equipped: 'pepper_pellet', upgrades: {} }, parts: {} };
    const r = migrate(v6);
    expect(r.from).toBe(6);
    expect(r.save.version).toBe(SAVE_VERSION);
    expect(r.save.gadgets.equipped).toBeNull();
    expect(r.save.gadgets.pouch).toBe('pepper_pellet');
    const v6b = migrate({ version: 6, gadgets: { owned: ['thread_line', 'firecracker'], equipped: 'thread_line', upgrades: {} } });
    expect(v6b.save.gadgets.equipped).toBe('thread_line');
    expect(v6b.save.gadgets.pouch).toBe('firecracker');
    const none = migrate({ version: 6, gadgets: { owned: ['thread_line'], equipped: 'thread_line', upgrades: {} } });
    expect(none.save.gadgets.pouch).toBeNull();
    // Normalizing: a pouch item must be owned and a throwable; a reward that put a pellet in the empty gadget slot moves it.
    expect(normalizeSave({ gadgets: { owned: ['thread_line'], equipped: null, pouch: 'thread_line' } }).gadgets.pouch).toBeNull();
    expect(normalizeSave({ gadgets: { owned: [], equipped: null, pouch: 'firecracker' } }).gadgets.pouch).toBeNull();
    const moved = normalizeSave({ gadgets: { owned: ['pepper_pellet'], equipped: 'pepper_pellet' } });
    expect(moved.gadgets).toMatchObject({ equipped: null, pouch: 'pepper_pellet' });
    expect(equippedGadget({ owned: ['pepper_pellet'], equipped: 'pepper_pellet' })).toBeNull();
    expect(pouchItem({ owned: ['firecracker'], pouch: 'firecracker' })).toBe('firecracker');
    expect(isThrowableId('pepper_pellet') && isThrowableId('firecracker') && !isThrowableId('thread_line')).toBe(true);
  });

  it('P4-037: a throwable reward goes in the pouch, never the gadget slot (no normalize needed)', () => {
    // M23 gives the pepper pellet: with an empty gadget slot it stays empty, the pellet is in the pouch.
    const a = defaultSave();
    applyMissionRewards(a, 'M23');
    expect(a.gadgets).toMatchObject({ equipped: null, pouch: 'pepper_pellet' });
    expect(a.gadgets.owned).toContain('pepper_pellet');
    // With the Thread-Line in the slot and the pellet already in the pouch, M29's firecracker is owned, the pouch keeps the pellet.
    const b = defaultSave();
    b.gadgets = { owned: ['thread_line', 'pepper_pellet'], equipped: 'thread_line', pouch: 'pepper_pellet', upgrades: {} };
    applyMissionRewards(b, 'M29');
    expect(b.gadgets).toEqual({ owned: ['thread_line', 'pepper_pellet', 'firecracker'], equipped: 'thread_line', pouch: 'pepper_pellet', upgrades: {} });
    // A plain gadget still fills an empty slot (M18's Thread-Line).
    const c = defaultSave();
    applyMissionRewards(c, 'M18');
    expect(c.gadgets).toMatchObject({ equipped: 'thread_line', pouch: null });
  });

  it('round trip: the workshop sets the pouch apart from the gadget slot and it survives a reload', () => {
    const data = new Map<string, string>();
    const mem = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const a = new SaveStore(mem);
    a.load();
    a.update((d) => {
      d.gadgets.owned = ['thread_line', 'pepper_pellet', 'firecracker'];
      d.gadgets.equipped = 'thread_line';
    });
    expect(a.get().gadgets.pouch).toBe('pepper_pellet');
    a.update((d) => {
      const g = equipGadget(d.gadgets, 'firecracker');
      if (g) d.gadgets = g;
    });
    expect(a.get().gadgets).toMatchObject({ equipped: 'thread_line', pouch: 'firecracker' });
    const rows = workshopGadgets({ ...a.get() });
    expect(rows.find((r) => r.id === 'thread_line')).toMatchObject({ slot: 'gadget', equipped: true });
    expect(rows.find((r) => r.id === 'firecracker')).toMatchObject({ slot: 'pouch', equipped: true, stats: ['Uses per job: 1'] });
    expect(rows.find((r) => r.id === 'pepper_pellet')).toMatchObject({ slot: 'pouch', equipped: false, stats: ['Uses per job: 2'] });
    const back = new SaveStore(mem).load();
    expect(back.gadgets).toEqual({ owned: ['thread_line', 'pepper_pellet', 'firecracker'], equipped: 'thread_line', pouch: 'firecracker', upgrades: {} });
    // Young Tetsu carries no throwable whatever the pouch holds.
    expect(loadoutFor('young_tetsu', null, null, back.gadgets.pouch).throwable).toBeNull();
    expect(loadoutFor('haru', null, null, back.gadgets.pouch).throwable).toBe('firecracker');
  });
});
