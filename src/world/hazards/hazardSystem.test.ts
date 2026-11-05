import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { newStamina, stepStamina } from '../../systems/stamina';
import { HAZARDS } from '../../systems/hazards';
import { GAS_MAX, HAZARD_CONTACT_EVERY, HazardSystem } from './hazardSystem';
import { GAS_PERIOD, gasCycleAt, type GasChamberSpec } from '../../systems/gasCycle';

const DT = 1 / 60;

/** A stand in for the region runtime: a rat whose stamina steps with the breath the system asks for, a bus log, pups. */
function rig(opts: { rat?: Vec3Tuple; pups?: Array<{ id: string; pos: Vec3Tuple }>; chambers?: GasChamberSpec[] } = {}) {
  const bus = new EventBus<GameEvents>();
  const log: Array<{ t: number; type: string; data: unknown }> = [];
  let t = 0;
  for (const type of ['player:damage', 'gas:contact', 'hazard:gas', 'hazard:zone', 'sfx:play', 'gas:phase'] as const) bus.on(type, (data) => void log.push({ t, type, data }));
  const rat = { pos: (opts.rat ?? [5, 0, 5]) as Vec3Tuple, hold: false };
  const stamina = newStamina();
  const coughs: Array<{ t: number; radius: number }> = [];
  const pups = opts.pups ?? [];
  const sys = new HazardSystem(
    {
      heatZones: [{ id: 'grill', min: [0.5, 0, 0.5], max: [1, 0.4, 1] }],
      smokeVolumes: [{ id: 'smoke', pos: [3, 0.6, 0], radii: [0.3, 0.6, 0.4] }],
      gasClouds: [{ id: 'lab', pos: [-2, 0.2, 0], radius: 0.7, life: Infinity, standing: true }],
      ...(opts.chambers ? { gasChambers: opts.chambers } : {}),
    },
    {
      bus,
      rat: () => ({ pos: rat.pos, stamina: stamina.value, knockedOut: false }),
      setBreath: (h) => void (rat.hold = h),
      cough: (radius) => void coughs.push({ t, radius }),
      actors: () => pups,
    },
  );
  const step = (n: number): void => {
    for (let i = 0; i < n; i++) {
      t += DT;
      // The player's pre step drains with the breath held from the step before, then the hazard step.
      stepStamina(stamina, { dt: DT, sprinting: false, holdBreath: rat.hold });
      sys.step(DT);
    }
  };
  return { bus, log, rat, stamina, coughs, sys, step, now: () => t };
}

describe('HazardSystem (P3-007)', () => {
  it('a standing cloud holds the breath: the bar drains, then a 2.0 m cough and a gas pip, and again 1.5 s later', () => {
    const r = rig();
    r.step(70);
    r.rat.pos = [-2, 0, 0];
    const tIn = r.now();
    r.step(1);
    expect(r.rat.hold).toBe(true);
    expect(r.log.find((e) => e.type === 'hazard:zone')?.data).toMatchObject({ kind: 'gas', id: 'lab', phase: 'enter' });
    const s0 = r.stamina.value;
    r.step(60);
    expect(s0 - r.stamina.value).toBeCloseTo(HAZARDS.gas.drain, 2);
    r.step(60 * 5);
    expect(r.coughs.length).toBe(2);
    expect(r.coughs[0]!.radius).toBe(2.0);
    expect(r.coughs[0]!.t - tIn).toBeGreaterThan(3.9);
    expect(r.coughs[0]!.t - tIn).toBeLessThan(4.15);
    expect(r.coughs[1]!.t - r.coughs[0]!.t).toBeCloseTo(1.5, 6);
    const pips = r.log.filter((e) => e.type === 'player:damage');
    expect(pips.map((e) => (e.data as { source: string }).source)).toEqual(['gas', 'gas']);
    // Out of it: the breath goes, no more coughs.
    r.rat.pos = [0, 0, -2];
    r.step(200);
    expect(r.rat.hold).toBe(false);
    expect(r.coughs.length).toBe(2);
    expect(r.stamina.value).toBeGreaterThan(0.3);
  });

  it('heat: a pip 0.6 s after the feet go in, then every 1.2 s, source heat, with the sizzle', () => {
    const r = rig();
    r.step(2);
    r.rat.pos = [0.7, 0, 0.7];
    const tIn = r.now() + DT;
    r.step(60 * 3 + 5);
    const pips = r.log.filter((e) => e.type === 'player:damage');
    expect(pips.map((e) => (e.data as { source: string }).source)).toEqual(['heat', 'heat', 'heat']);
    expect(pips[0]!.t - tIn).toBeCloseTo(0.6, 6);
    expect(pips[1]!.t - pips[0]!.t).toBeCloseTo(1.2, 6);
    expect(r.log.some((e) => e.type === 'sfx:play' && (e.data as { id: string }).id === 'sfx_grill_sizzle_burst')).toBe(true);
  });

  it('smoke: the sight factor is 0.25 through it and 1 past it; the staging switch turns it off', () => {
    const r = rig();
    expect(r.sys.sight([5, 1.55, 0], [1, 0.06, 0])).toBe(0.25);
    expect(r.sys.sight([5, 1.55, 2], [1, 0.06, 2])).toBe(1);
    r.sys.smokeOn = false;
    expect(r.sys.sight([5, 1.55, 0], [1, 0.06, 0])).toBe(1);
  });

  it('pups in a cloud get gas:contact on the way in and every 0.25 s while they stay; a sprayed cloud drifts and ends', () => {
    const pups = [{ id: 'pup_1', pos: [10, 0, 10] as Vec3Tuple }, { id: 'pup_2', pos: [10, 0, 12] as Vec3Tuple }];
    const r = rig({ pups });
    const id = r.sys.spawnGas({ pos: [10, 0.25, 10], radius: 0.8, drift: [0.2, 0, 0], life: 12, source: 'sprayer:exterminator' });
    expect(r.log.find((e) => e.type === 'hazard:gas' && (e.data as { id: string }).id === id)?.data).toMatchObject({ phase: 'spawn', source: 'sprayer:exterminator' });
    r.step(60);
    const contacts = r.log.filter((e) => e.type === 'gas:contact');
    expect(contacts.every((e) => (e.data as { actorId: string }).actorId === 'pup_1')).toBe(true);
    expect((contacts[0]!.data as { source: string }).source).toBe(id);
    // The cloud fades in over 0.8 s, then pup_1 gets one every 0.25 s.
    expect(contacts.length).toBeGreaterThanOrEqual(1);
    expect(contacts.length).toBeLessThanOrEqual(Math.ceil(1 / HAZARD_CONTACT_EVERY));
    const c = r.sys.clouds.find((g) => g.id === id);
    expect(c!.pos[0]).toBeCloseTo(10.2, 4);
    r.step(60 * 12);
    expect(r.sys.clouds.some((g) => g.id === id)).toBe(false);
    expect(r.log.some((e) => e.type === 'hazard:gas' && (e.data as { phase: string; id: string }).phase === 'end' && (e.data as { id: string }).id === id)).toBe(true);
    // At most GAS_MAX clouds: the oldest goes.
    for (let i = 0; i < GAS_MAX + 2; i++) r.sys.spawnGas({ pos: [0, 0, 20 + i] });
    expect(r.sys.clouds.length).toBe(GAS_MAX);
  });
});

describe('HazardSystem gas cycle chambers (P6-014)', () => {
  const chamber: GasChamberSpec = { id: 'ch', min: [20, 0, -0.5], max: [24, 0.9, 0.5], offset: 0, vents: [[21, 0.9, 0], [23, 0.9, 0]] };
  const other: GasChamberSpec = { id: 'ch2', min: [20, 0, 3], max: [22, 0.9, 4] };

  it('gas:phase on every change with the hiss at the warning and the vents at the fill and the clear', () => {
    const r = rig({ chambers: [chamber] });
    r.step(60 * GAS_PERIOD + 5);
    const phases = r.log.filter((e) => e.type === 'gas:phase').map((e) => (e.data as { phase: string }).phase);
    expect(phases).toEqual(['warning', 'fill', 'gas', 'clear', 'safe']);
    const sfx = r.log.filter((e) => e.type === 'sfx:play').map((e) => (e.data as { id: string }).id);
    expect(sfx.filter((x) => x === 'sfx_gas_chamber_hiss_cycle').length).toBe(1);
    expect(sfx.filter((x) => x === 'sfx_gas_chamber_vent_open').length).toBe(4);
  });

  it('the rat in the thick gas: breath held, a gas pip 0.2 s in and every 1 s; none in the safe or warning phases', () => {
    const r = rig({ rat: [22, 0, 0], chambers: [chamber] });
    // Safe and warning: 5.5 s inside, no pips, no breath held.
    r.step(Math.round(60 * 5.4));
    expect(r.log.filter((e) => e.type === 'player:damage')).toEqual([]);
    expect(r.rat.hold).toBe(false);
    // Through the fill into the gas: thick from 6.0 s.
    r.step(Math.round(60 * 2.1));
    const pips = r.log.filter((e) => e.type === 'player:damage');
    expect(pips.length).toBe(2);
    expect((pips[0]!.data as { source: string }).source).toBe('gas');
    expect(pips[0]!.t).toBeCloseTo(6.2, 1);
    expect(pips[1]!.t - pips[0]!.t).toBeCloseTo(1.0, 2);
    expect(r.rat.hold).toBe(true);
    expect(r.log.find((e) => e.type === 'hazard:zone')?.data).toMatchObject({ kind: 'gas', id: 'ch', phase: 'enter' });
    expect(r.sys.info()['rat']).toMatchObject({ chamber: true });
  });

  it('pups (followers) in a thick chamber get gas:contact; sight through it is x0.25 only while thick', () => {
    const r = rig({ chambers: [chamber], pups: [{ id: 'pup_1', pos: [21, 0, 0] }] });
    r.step(60 * 5);
    expect(r.log.filter((e) => e.type === 'gas:contact')).toEqual([]);
    expect(r.sys.sight([22, 1.6, -3], [22, 0.06, 0])).toBe(1);
    r.step(60 * 2);
    const c = r.log.filter((e) => e.type === 'gas:contact');
    expect(c.length).toBeGreaterThanOrEqual(2);
    expect(c[0]!.data).toMatchObject({ actorId: 'pup_1', source: 'ch' });
    expect(r.sys.sight([22, 1.6, -3], [22, 0.06, 0])).toBe(0.25);
  });

  it('seekGasCycle moves the one clock: the asked chamber lands on its phase, every other chamber moves too', () => {
    const r = rig({ chambers: [chamber, other] });
    r.step(30);
    const before = gasCycleAt(other, r.sys.clock).cycleT;
    expect(r.sys.seekGasCycle('gas', 'ch', 0.5)).toBe(true);
    expect(gasCycleAt(chamber, r.sys.clock)).toMatchObject({ phase: 'gas' });
    expect(gasCycleAt(chamber, r.sys.clock).u).toBeCloseTo(0.5, 6);
    expect(gasCycleAt(other, r.sys.clock).cycleT).not.toBeCloseTo(before, 2);
    expect(r.sys.seekGasCycle('safe', 'nope')).toBe(false);
    const info = r.sys.info()['chambers'] as Array<{ id: string; phase: string; thick: boolean }>;
    expect(info.find((c) => c.id === 'ch')).toMatchObject({ phase: 'gas', thick: true });
  });
});
