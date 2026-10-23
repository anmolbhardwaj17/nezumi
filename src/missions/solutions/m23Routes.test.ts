import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { inariShrine } from '../../world/regions/inari_shrine/index';
import { CAP_TOP, EAVES_CABLE, ROOF, SHRINE_ANCHORS, TABLE } from '../../world/regions/inari_shrine/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { CAPSULE_FRONT, CHASE_AT, chaseToPole, eaveToCable, kentoToTops, linesToEave, MOUTH, poleUp, sandoToMouth, sillToKento, slabsToSill, stairsUp, tableDownNorth, tableToCapsule, tableToChase, topsToTable, underTable } from './m23Routes';
import { CAPSULE_AT, CHEESE } from '../m23/data';

vi.setConfig({ testTimeout: 400_000 }); // above the vite.config.ts default (P2B-108)
let shrine: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  shrine = await inariShrine.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'fog', era: 'present' });
});

const flat = (p: Vec3Tuple, q: readonly number[]): number => Math.hypot(p[0] - (q[0] ?? 0), p[2] - (q[1] ?? 0));
const anchor = (n: string): { pos: Vec3Tuple; yaw: number } => {
  const a = SHRINE_ANCHORS[n];
  if (!a) throw new Error(`no anchor ${n}`);
  return a;
};
const where = (c: Awaited<ReturnType<typeof driveRoute>>, seed: number, scale: number, frame: number): string =>
  `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-14).join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;
const drive = (steps: Parameters<typeof driveRoute>[0], start: Vec3Tuple, yaw: number, seed: number, scale: number, frame: number): ReturnType<typeof driveRoute> =>
  driveRoute(steps, { region: shrine, anchors: SHRINE_ANCHORS, start, yaw, seed, scale, maxFrameMs: frame });

describe('M23 routes in the Inari shrine, headless (P4-028)', () => {
  it('up the stone steps and along the sando to the tunnel mouth, then route A to the offering table and the capsule', async () => {
    let seed = 2300;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = anchor('steps_bottom');
      const a = await drive([...stairsUp(), ...sandoToMouth()], s.pos, s.yaw, ++seed, scale, frame);
      const wa = where(a, seed, scale, frame);
      expect(a.r.ok, wa).toBe(true);
      expect(flat(a.end, MOUTH), wa).toBeLessThan(0.08);
      const b = await drive([...slabsToSill(), ...sillToKento(), ...kentoToTops(), ...topsToTable(), ...tableToCapsule()], a.end, Math.PI / 2, ++seed, scale, frame);
      const wb = where(b, seed, scale, frame);
      expect(b.r.ok, wb).toBe(true);
      for (const m of ['climb', 'balance']) expect(b.tr.modes, wb).toContain(m);
      expect(flat(b.end, CAPSULE_FRONT), wb).toBeLessThan(0.05);
      expect(Math.abs(b.end[1] - TABLE.top), wb).toBeLessThan(0.04);
      // The capsule is in the Take prompt's reach (0.16 m) of the feet.
      expect(Math.hypot(CAPSULE_AT[0] - b.end[0], CAPSULE_AT[2] - b.end[2]), wb).toBeLessThan(0.16);
    }
  });

  it('home: off the table onto the sando and back west along the slabs into the tunnel\'s first section', async () => {
    let seed = 2330;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await drive(tableToChase(), [CAPSULE_FRONT[0], TABLE.top, CAPSULE_FRONT[1]], Math.PI / 2, ++seed, scale, frame);
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(flat(c.end, CHASE_AT), w).toBeLessThan(0.07);
    }
  });

  it('the hidden wedge under the offering table: off its north edge and in under the cloth', async () => {
    let seed = 2345;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const c = await drive([...tableDownNorth(), ...underTable()], [CAPSULE_FRONT[0], TABLE.top, CAPSULE_FRONT[1]], Math.PI / 2, ++seed, scale, frame);
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(Math.hypot(c.end[0] - CHEESE.cloth[0], c.end[2] - CHEESE.cloth[2]), w).toBeLessThan(0.14);
    }
  });

  it('the escape and the eaves: out of the tunnel to the west lantern pole, up it, the string, the shimenawa, the eave and the cable', async () => {
    let seed = 2360;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const m = anchor('m23_chase');
      const c = await drive([...chaseToPole(), ...poleUp()], m.pos, -Math.PI / 2, ++seed, scale, frame);
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(Math.abs(c.end[1] - CAP_TOP), w).toBeLessThan(0.04);
      const d = await drive([...linesToEave(), ...eaveToCable()], c.end, Math.PI / 2, ++seed, scale, frame);
      const wd = where(d, seed, scale, frame);
      expect(d.r.ok, wd).toBe(true);
      expect(d.tr.modes, wd).toContain('balance');
      // Up the cable to its middle (the link's trigger, `eaves_cable_top`): never down off the roof.
      expect(flat(d.end, [EAVES_CABLE.mid[0], EAVES_CABLE.mid[2]]), wd).toBeLessThan(0.12);
      expect(d.end[1], wd).toBeGreaterThan(ROOF.edgeY);
    }
  });

});
