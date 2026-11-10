import { beforeAll, describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { initRapier } from '../../physics/rapier';
import { setMovePreset } from '../../actors/player/moveTuning';
import { DEFAULT_MOVE_PRESET } from '../../actors/player/movePresets';
import { QUALITY_PRESETS } from '../../render/quality';
import { rooftops } from '../../world/regions/rooftops/index';
import { N_COPING, ROOFTOPS_ALL_ANCHORS, WIN_AC } from '../../world/regions/rooftops/eastLayout';
import { CABLE, JUNCTION_CRATE, ROOFTOPS_ANCHORS } from '../../world/regions/rooftops/layout';
import type { BuiltRegion } from '../../world/region';
import { driveRoute, LOADED_TIMINGS } from './headless';
import { nestToCable } from './m22Routes';
import { cableToRoofC, jumpToSill, overPlank, plankBack, routeC, SILL, sillToUnit, unitToVent, upToCoping, VENT, WIN_RUNUP } from './m27Routes';
import { plankColliders } from '../m27/plank';
import { leftWindow } from '../m27/data';

let roofs: BuiltRegion;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  roofs = await rooftops.build({ quality: QUALITY_PRESETS.medium }, { time: 'dusk', weather: 'clear', era: 'present' });
});

const flat = (p: Vec3Tuple, q: readonly number[]): number => Math.hypot(p[0] - (q[0] ?? 0), p[2] - (q[1] ?? 0));
const anchor = (n: string): { pos: Vec3Tuple; yaw: number } => {
  const a = ROOFTOPS_ALL_ANCHORS[n];
  if (!a) throw new Error(`no anchor ${n}`);
  return a;
};
const where = (c: Awaited<ReturnType<typeof driveRoute>>, seed: number, scale: number, frame: number): string =>
  `seed ${seed} scale ${scale} frames up to ${frame} ms: ${c.r.reason ?? ''} steps ${(c.r.steps ?? []).slice(-6).join(' | ')} path ${c.tr.path.slice(-14).join(' ')} end ${c.end.map((n) => n.toFixed(2))} landings ${JSON.stringify(c.tr.landings.map((l) => [l.kind, +l.height.toFixed(2)]))} t ${c.tr.t.toFixed(1)}`;

describe('M27 routes on the rooftops, headless (P4-031)', () => {
  it("east route C: the antenna, the board, the coping, the canyon lines, the window unit and the double jump onto Mori's sill", async () => {
    let seed = 2700;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = anchor('antenna');
      const c = await driveRoute(routeC(), { region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(c.tr.modes, w).toContain('balance');
      expect(flat(c.end, SILL), w).toBeLessThan(0.25);
      expect(Math.abs(c.end[1] - 1.12), w).toBeLessThan(0.04);
    }
  });

  it('the way back: a double jump from the sill onto the window unit, down behind it to the vent', async () => {
    let seed = 2750;
    for (const [scale, frame] of LOADED_TIMINGS) {
      const s = anchor('mori_window');
      const c = await driveRoute([...sillToUnit(), ...unitToVent()], { region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect(flat(c.end, VENT), w).toBeLessThan(0.12);
      expect(Math.abs(c.end[1]), w).toBeLessThan(0.05);
      // Never down the slot: the lowest landing is the drop off the window unit's end.
      expect(Math.max(0, ...c.tr.landings.map((l) => l.height)), w).toBeLessThan(WIN_AC.top + 0.1);
    }
  });

  it('P6-080: the way back over the plank: a sneak from the sill onto the window unit (no jump, no landing up there), down to the vent', async () => {
    const withPlank: BuiltRegion = { ...roofs, colliders: [...roofs.colliders, ...plankColliders()] };
    let seed = 2770;
    for (const [scale, frame] of [...LOADED_TIMINGS, [4, 200] as const]) {
      const s = anchor('mori_window');
      const c = await driveRoute([...plankBack(), ...unitToVent()], { region: withPlank, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: -Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
      const w = where(c, seed, scale, frame);
      expect(c.r.ok, w).toBe(true);
      expect((c.r.steps ?? []).filter((l) => /failed|ran through|jump/.test(l)), w).toEqual([]);
      expect(flat(c.end, VENT), w).toBeLessThan(0.12);
      expect(leftWindow(c.end), w).toBe(true);
      // The only landing is the drop off the unit's south end onto roof D: nothing in the air over the slot.
      expect(c.tr.landings.filter((l) => l.at[1] > 0.5), w).toEqual([]);
      expect(c.tr.landings.length, w).toBeLessThanOrEqual(1);
    }
  });

  it('the three hops onto the north coping land first try on every seed and stop on the coping (P4-031 flake)', async () => {
    // The verifier's flake: a standing hop from 0.25 m out came down short of the breeze block, and a stick still held after
    // the coping's pull up walked the rat on toward the canyon. Each hop now starts at the face and lets go on the mantle.
    let seed = 2790;
    for (const [scale, frame] of [...LOADED_TIMINGS, [4, 150] as const]) {
      for (let k = 0; k < 3; k++) {
        const s = anchor('c_plank_w');
        const c = await driveRoute([...overPlank(), ...upToCoping()], {
          region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame,
          watch: { x0: 26.5, x1: 30, z0: 13.95, z1: 15, y: 0.5 },
        });
        const w = where(c, seed, scale, frame);
        expect(c.r.ok, w).toBe(true);
        expect((c.r.steps ?? []).filter((l) => /failed|ran through/.test(l)), w).toEqual([]);
        expect(c.tr.dipped, w).toBeNull();
        expect(Math.abs(c.end[1] - N_COPING.top), w).toBeLessThan(0.04);
        // Standing on the coping's south half: well back from its canyon edge.
        expect(c.end[2], w).toBeLessThan(N_COPING.z1 - 0.08);
      }
    }
  });

  it('the cable bridge in the gusts: over it sneaking, never a stop on the coping, down onto roof C on every gust phase (P4-053 flake)', async () => {
    // The verifier's flake: the old crossing walked to a point on roof C's 0.2 m coping, overshot it on a slow frame and the
    // Weighty turn back west walked the rat off the coping's west edge into the street canyon (fell at 18.47,-7.60). The
    // gusts blow here (the region's zones on a clock started at `clock`), so the crossing meets each phase of a gust.
    const n = ROOFTOPS_ANCHORS['karasu_nest'];
    if (!n) throw new Error('no anchor karasu_nest');
    let seed = 5300;
    let gusted = 0;
    const runs: Array<readonly [number, number, number]> = [];
    for (const [scale, frame] of [...LOADED_TIMINGS, [4, 200] as const]) for (let k = 0; k < 8; k++) runs.push([scale, frame, k * 1.05]);
    for (const [scale, frame, clock] of runs) {
      let lean = 0;
      const c = await driveRoute([...nestToCable(), ...cableToRoofC()], {
        region: roofs, anchors: ROOFTOPS_ANCHORS, start: n.pos, yaw: n.yaw, seed: ++seed, scale, maxFrameMs: frame, gusts: { clock },
        watch: { x0: CABLE.x0 - 0.3, x1: CABLE.x1 + 0.3, z0: CABLE.z - 1, z1: CABLE.z + 1, y: 0.2 },
        probe: (pl) => void (lean = Math.max(lean, Math.abs(pl.balanceInfo().gustLean))),
      });
      const w = `${where(c, seed, scale, frame)} clock ${clock.toFixed(2)}`;
      if (lean > 0.5) gusted++;
      expect(c.r.ok, w).toBe(true);
      expect((c.r.steps ?? []).filter((l) => /failed|ran through/.test(l)), w).toEqual([]);
      expect(c.tr.modes, w).toContain('balance');
      expect(c.tr.dipped, w).toBeNull();
      expect(Math.abs(c.end[1]), w).toBeLessThan(0.05);
      expect(flat(c.end, [JUNCTION_CRATE.x1 + 0.3, CABLE.z]), w).toBeLessThan(0.2);
    }
    // Most crossings meet a gust on the line (a sneak over 3 m outlasts any quiet).
    expect(gusted).toBeGreaterThan(runs.length / 2);
  });

  it("the sill jump and the jump back are paced: first try on every seed with 200 ms frames (P4-053)", async () => {
    let seed = 9100;
    for (const [scale, frame] of [...LOADED_TIMINGS, [4, 150] as const, [4, 200] as const]) {
      for (let k = 0; k < 4; k++) {
        const a = await driveRoute(jumpToSill(), { region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: [WIN_RUNUP[0], WIN_AC.top, WIN_RUNUP[1]], yaw: Math.PI / 2, seed: ++seed, scale, maxFrameMs: frame });
        const wa = where(a, seed, scale, frame);
        expect(a.r.ok, wa).toBe(true);
        expect((a.r.steps ?? []).filter((l) => /failed|ran through/.test(l)), wa).toEqual([]);
        expect(flat(a.end, SILL), wa).toBeLessThan(0.3);
        const s = anchor('mori_window');
        const b = await driveRoute(sillToUnit(), { region: roofs, anchors: ROOFTOPS_ALL_ANCHORS, start: s.pos, yaw: s.yaw, seed: ++seed, scale, maxFrameMs: frame });
        const wb = where(b, seed, scale, frame);
        expect(b.r.ok, wb).toBe(true);
        expect((b.r.steps ?? []).filter((l) => /failed|ran through/.test(l)), wb).toEqual([]);
        expect(Math.abs(b.end[1] - WIN_AC.top), wb).toBeLessThan(0.04);
      }
    }
  });
});
