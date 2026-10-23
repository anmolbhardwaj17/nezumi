import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { sento } from '../../world/regions/sento/index';
import { LOCKERS, PIPE, PIT, SENTO_ANCHORS } from '../../world/regions/sento/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { BENCH_SOUTH, benchToHall, DRAIN, dropToL12, entranceToTowel, hallToSlide, HALL_IN, intoSlit, L12_FRONT, L12_IN_AT, outOfSlit, OVER_L12, pipeCheese, sumpToDrain, toBench, topsToL12, towelUp } from './m26Routes';
import { CHEESE, inLocker12 } from '../m26/data';

vi.setConfig({ testTimeout: 400_000 }); // above the vite.config.ts default (P2B-108)
let built: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  built = await sento.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});

const flat = (p: Vec3Tuple, q: readonly number[]): number => Math.hypot(p[0] - (q[0] ?? 0), p[2] - (q[1] ?? 0));
const anchor = (n: string): { pos: Vec3Tuple; yaw: number } => {
  const a = SENTO_ANCHORS[n];
  if (!a) throw new Error(`no anchor ${n}`);
  return a;
};
const where = (c: Awaited<ReturnType<typeof driveRoute>>, seed: number, scale: number, frame: number): string =>
  `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-14).join(' ')} end ${c.end.map((n) => n.toFixed(3))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
const drive = (steps: Parameters<typeof driveRoute>[0], start: Vec3Tuple, yaw: number, seed: number, scale: number, frame: number): ReturnType<typeof driveRoute> =>
  driveRoute(steps, { region: built, anchors: SENTO_ANCHORS, start, yaw, seed, scale, maxFrameMs: frame });

describe('M26 routes in the sento, headless (P4-030)', () => {
  it('in: the noren, up the towel onto the locker tops, out along the pipe for the wedge and back, the drop, the slit', async () => {
    let seed = 2600;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = anchor('entrance_shoes');
      const a = await drive([...entranceToTowel(), ...towelUp(), ...topsToL12()], s.pos, s.yaw, ++seed, scale, frame);
      const wa = where(a, seed, scale, frame);
      expect(a.r.ok, wa).toBe(true);
      expect(a.tr.modes, wa).toContain('climb');
      expect(flat(a.end, OVER_L12), wa).toBeLessThan(0.05);
      expect(Math.abs(a.end[1] - LOCKERS.top), wa).toBeLessThan(0.03);
      const b = await drive(pipeCheese(), a.end, Math.PI / 2, ++seed, scale, frame);
      const wb = where(b, seed, scale, frame);
      expect(b.r.ok, wb).toBe(true);
      expect(b.tr.modes, wb).toContain('balance');
      expect(b.tr.balanceOn.length, wb).toBeGreaterThan(0);
      expect(flat(b.end, OVER_L12), wb).toBeLessThan(0.05);
      const c = await drive([...dropToL12(), ...intoSlit()], b.end, -Math.PI / 2, ++seed, scale, frame);
      const wc = where(c, seed, scale, frame);
      expect(c.r.ok, wc).toBe(true);
      expect(c.tr.landings.some((l) => l.height > 1.6), wc).toBe(true);
      expect(c.tr.modes, wc).toContain('squeeze');
      expect(inLocker12(c.end), wc).toBe(true);
      expect(flat(c.end, L12_IN_AT), wc).toBeLessThan(0.06);
    }
  });

  it('the pipe wedge is in reach on the way (the pipe is walked past it)', async () => {
    const a = await drive(pipeCheese().slice(0, 4), [OVER_L12[0], LOCKERS.top, OVER_L12[1]], Math.PI / 2, 2650, 4, 100);
    const w = where(a, 2650, 4, 100);
    expect(a.r.ok, w).toBe(true);
    expect(flat(a.end, [CHEESE.pipe[0], CHEESE.pipe[2]]), w).toBeLessThan(0.14);
    expect(Math.abs(a.end[1] - PIPE.top), w).toBeLessThan(0.06);
  });

  it('out: back out of the slit, to the bench, through the glass door, the hall\'s east aisle and down the drain slide', async () => {
    let seed = 2660;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const a = await drive([...outOfSlit(), ...toBench()], [L12_IN_AT[0], LOCKERS.bottom, L12_IN_AT[1]], Math.PI, ++seed, scale, frame);
      const wa = where(a, seed, scale, frame);
      expect(a.r.ok, wa).toBe(true);
      expect(a.tr.modes, wa).toContain('squeeze');
      expect(flat(a.end, BENCH_SOUTH), wa).toBeLessThan(0.08);
      const b = await drive([...benchToHall(), ...hallToSlide(), ...sumpToDrain()], a.end, 0, ++seed, scale, frame);
      const wb = where(b, seed, scale, frame);
      expect(b.r.ok, wb).toBe(true);
      expect(b.tr.modes, wb).toContain('slide');
      expect(flat(b.end, DRAIN), wb).toBeLessThan(0.12);
      expect(b.end[1], wb).toBeLessThan(PIT.floor + 0.05);
    }
  });

  it('the lockers anchor and the hall door spots are on the floor', () => {
    expect(L12_FRONT[1]).toBeGreaterThan(LOCKERS.z1);
    expect(HALL_IN[1]).toBeGreaterThan(5.2);
  });
});
