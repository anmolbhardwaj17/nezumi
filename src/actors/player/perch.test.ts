import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { QUALITY_PRESETS } from '../../render/quality';
import { moveAxis } from '../../debug/autopilot/nav';
import { ramenKitchen } from '../../world/regions/ramen_kitchen/index';
import { COUNTER_H, KITCHEN, SHELF } from '../../world/regions/ramen_kitchen/layout';
import type { BuiltRegion } from '../../world/region';
import { DEFAULT_MOVE_PRESET } from './movePresets';
import { setMovePreset } from './moveTuning';
import { PERCH, perchVelocity } from './perch';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/**
 * P2-179: a rat perched on the corner of the kitchen's low spice board (its centre about 2 cm past the board's face, as the
 * P2-176 jump left it) steps onto the top when the stick points there, whatever way it faces, and with no stick it settles
 * back onto the top instead of creeping off the capsule's round bottom and dropping onto counter A.
 */
let kitchen: BuiltRegion;
const DT = 1 / 60;
/** The low board's front face (z) and the board's middle (x). */
const FACE_Z = KITCHEN.z0 + SHELF.depth;
const X = -0.6;

beforeAll(async () => {
  await initRapier();
  setMovePreset(DEFAULT_MOVE_PRESET);
  kitchen = await ramenKitchen.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});

interface Sample {
  t: number;
  pos: Vec3Tuple;
  mode: string;
  grounded: boolean;
}

/** Starts the rat at `start` facing `yaw` and runs `steps` fixed steps with the stick toward world `stick` (x, z) or none. */
function perched(start: Vec3Tuple, yaw: number, steps: number, stick: [number, number] | null): Sample[] {
  const phys = new PhysicsWorld();
  phys.addStatics(kitchen.colliders);
  phys.step(DT);
  const input = new InputManager();
  const ctx: VerbContext = {
    bus: new EventBus<GameEvents>(),
    climbables: kitchen.climbables ?? [],
    poles: kitchen.poles ?? [],
    balanceLines: kitchen.balanceLines ?? [],
    squeezeGaps: kitchen.squeezeGaps ?? [],
    gnawables: [],
    interactables: [],
    props: null,
    hideSpots: [],
    killVolumes: [],
  };
  const player = new PlayerSystem(phys, input, start, yaw, 'haru', ctx);
  const out: Sample[] = [];
  for (let i = 0; i < steps; i++) {
    const ref = player.rig.moveRef.locked ?? player.rig.yaw;
    input.inject('move', stick ? moveAxis(stick[0], stick[1], ref) : [0, 0]);
    input.poll(DT);
    player.preStep(DT);
    phys.step(DT);
    player.postStep(DT);
    input.endStep();
    const s = player.snapshot();
    out.push({ t: (i + 1) * DT, pos: [...s.pos], mode: s.mode, grounded: s.grounded });
  }
  return out;
}

/** On the board: grounded at its top, the centre 1.5 cm or more in from its face. */
const onTop = (s: Sample): boolean => s.grounded && Math.abs(s.pos[1] - SHELF.lowTop) < 0.004 && s.pos[2] < FACE_Z - 0.015;
const fmt = (s: Sample | undefined): string => (s ? `${s.mode} ${s.pos.map((v) => v.toFixed(4)).join(',')}` : 'none');

describe('P2-179 corner perch (sensePerch, perchVelocity)', () => {
  it('perched 0.5 to 2.8 cm past the spice board face, the stick toward the top walks it on in under 0.5 s, facing any way', () => {
    for (const z of [FACE_Z + 0.005, FACE_Z + 0.01, FACE_Z + 0.02, FACE_Z + 0.028]) {
      for (const yaw of [Math.PI, Math.PI / 2, -Math.PI / 2, 0, Math.PI * 0.75]) {
        const run = perched([X, SHELF.lowTop, z], yaw, 60, [0, -1]);
        const on = run.find(onTop);
        const w = `z ${z.toFixed(3)} yaw ${yaw.toFixed(2)}: first on ${fmt(on)} end ${fmt(run[run.length - 1])}`;
        expect(on, w).toBeDefined();
        expect(on!.t, w).toBeLessThan(0.5);
        // It stays up there (it is not walked off the far side or dropped).
        expect(run.slice(run.indexOf(on!)).every((s) => s.pos[1] > SHELF.lowTop - 0.01), w).toBe(true);
      }
    }
  });

  it('the stick toward the top, half along the edge, also steps it on', () => {
    for (const side of [-1, 1]) {
      const run = perched([X, SHELF.lowTop, FACE_Z + 0.02], 0, 60, [side * 0.8, -0.6]);
      const on = run.find(onTop);
      expect(on, `side ${side}: ${fmt(run[run.length - 1])}`).toBeDefined();
      expect(on!.t).toBeLessThan(0.5);
    }
  });

  it('with no stick a perched rat settles back onto the top: no fling, no jitter, then still', () => {
    for (const z of [FACE_Z + 0.005, FACE_Z + 0.02, FACE_Z + 0.028]) {
      const run = perched([X, SHELF.lowTop, z], Math.PI, 90, null);
      const end = run[run.length - 1]!;
      const w = `z ${z.toFixed(3)}: end ${fmt(end)}`;
      expect(onTop(end), w).toBe(true);
      // Never flung: no step moves it more than the settle speed allows (plus Rapier's lift over the corner).
      let reversals = 0;
      let lastDz = 0;
      for (let i = 1; i < run.length; i++) {
        const d = Math.hypot(run[i]!.pos[0] - run[i - 1]!.pos[0], run[i]!.pos[2] - run[i - 1]!.pos[2]);
        expect(d, `${w} step ${i}`).toBeLessThan(PERCH.settle * DT * 1.6);
        const dz = run[i]!.pos[2] - run[i - 1]!.pos[2];
        if (Math.abs(dz) > 1e-4 && Math.abs(lastDz) > 1e-4 && Math.sign(dz) !== Math.sign(lastDz)) reversals++;
        if (Math.abs(dz) > 1e-4) lastDz = dz;
      }
      // No jitter: it moves one way onto the top and stops.
      expect(reversals, w).toBe(0);
      // Settled within 0.5 s and still for the rest.
      const late = run.slice(30);
      const spread = Math.max(...late.map((s) => s.pos[2])) - Math.min(...late.map((s) => s.pos[2]));
      expect(spread, w).toBeLessThan(0.002);
    }
  });

  it('the stick off the edge still walks it off (the perch never traps the rat)', () => {
    for (const yaw of [0, Math.PI]) {
      const run = perched([X, SHELF.lowTop, FACE_Z + 0.02], yaw, 90, [0, 1]);
      const end = run[run.length - 1]!;
      expect(end.pos[1], `yaw ${yaw}: ${fmt(end)}`).toBeLessThan(COUNTER_H + 0.01);
    }
  });

  it('perchVelocity: steps on toward the top, settles, lets a stick off the edge or a slide off go on, never more than accel a step', () => {
    const toward: [number, number] = [0, -1];
    // The stick at the top from still: up toward PERCH.speed by at most accel * dt this step.
    const a = perchVelocity([0, 0], toward, [0, -1], DT);
    expect(-a[1]).toBeCloseTo(Math.min(PERCH.speed, PERCH.accel * DT), 6);
    // Already faster toward the top than the step on speed: unchanged.
    expect(perchVelocity([0, -1], toward, [0, -1], DT)).toEqual([0, -1]);
    // The stick off the edge: unchanged.
    expect(perchVelocity([0, 0.3], toward, [0, 1], DT)).toEqual([0, 0.3]);
    // No stick, still: toward the settle speed.
    expect(-perchVelocity([0, 0], toward, null, DT)[1]).toBeCloseTo(PERCH.settle, 6);
    // No stick, already sliding off faster than `still`: the slide goes on.
    expect(perchVelocity([0, 0.5], toward, null, DT)).toEqual([0, 0.5]);
    // The stick along the edge: kept on at the settle speed, the run along the edge untouched.
    const along = perchVelocity([0.8, 0], toward, [1, 0], DT);
    expect(along[0]).toBeCloseTo(0.8, 6);
    expect(-along[1]).toBeCloseTo(PERCH.settle, 6);
  });
});
