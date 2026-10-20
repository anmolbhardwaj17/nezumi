import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { stepGnaw, newGnaw } from '../../systems/gnaw';
import { CCTV, DEFAULT_SWEEP, cableLayout, ledHz, ledLevel, panToward, sweepOffset, sweepResting, type CctvState } from './cctv';
import { SecurityCamera } from './cctvCamera';
import type { GuardEnv, PlayerView } from './guard';
import { resolveCamera, type CameraSpawn } from './spawn';

const DT = 1 / 60;
const DEG = Math.PI / 180;
const A = CCTV.sweepDeg * DEG;
const MOVE = CCTV.period / 2 - CCTV.dwell;

/** A camera on a wall at z = 0 facing +z (yaw 0), lens 2.2 m up at the origin's x. */
const SPAWN: CameraSpawn = { kind: 'camera', id: 'cam', at: { pos: [0, 2.2, 0.2], yaw: 0 }, cable: { side: 1, run: 0.5 } };

function makeCamera(spec: Partial<CameraSpawn> = {}): { cam: SecurityCamera; bus: EventBus<GameEvents>; events: Array<{ type: string; data: unknown }> } {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown }> = [];
  bus.on('ai:camera', (e) => events.push({ type: `ai:camera:${e.phase}`, data: e }));
  bus.on('mission:event', (e) => events.push({ type: `mission:${e.type}`, data: e.data }));
  const { camera, missing } = resolveCamera({ ...SPAWN, ...spec }, () => null, { sweepDeg: CCTV.sweepDeg, period: CCTV.period, dwell: CCTV.dwell, wallGap: CCTV.wallGap, gnawTime: CCTV.gnawTime, passRadius: CCTV.passRadius });
  if (!camera) throw new Error(`missing ${missing.join(',')}`);
  return { cam: new SecurityCamera(camera, bus), bus, events };
}

function env(rat: PlayerView | null, light: number, occluded: (a: Vec3Tuple, b: Vec3Tuple) => boolean = () => false): GuardEnv {
  return { player: () => rat, light: () => light, occluded, masking: () => [] };
}

/** A walking rat on the floor at bearing `deg` (pan offset, + to the camera's left) and `dist` m out from the base. */
const ratAt = (deg: number, dist: number, movement: PlayerView['movement'] = 'walk'): PlayerView => ({
  pos: [Math.sin(deg * DEG) * dist, 0, 0.2 + Math.cos(deg * DEG) * dist],
  movement,
  scale: 1,
  hidden: false,
});

const run = (cam: SecurityCamera, e: GuardEnv, seconds: number): { maxMeter: number } => {
  let maxMeter = 0;
  for (let t = 0; t < seconds; t += DT) {
    cam.step(DT, e);
    maxMeter = Math.max(maxMeter, cam.meter.value);
  }
  return { maxMeter };
};

describe('CCTV sweep', () => {
  it('pans from -45 to +45 degrees and back every 8 s, resting at each end', () => {
    expect(sweepOffset(0)).toBeCloseTo(-A, 6);
    expect(sweepOffset(MOVE / 2)).toBeCloseTo(0, 6);
    expect(sweepOffset(MOVE)).toBeCloseTo(A, 6);
    expect(sweepOffset(MOVE + CCTV.dwell * 0.5)).toBeCloseTo(A, 6);
    expect(sweepOffset(CCTV.period / 2 + MOVE / 2)).toBeCloseTo(0, 6);
    expect(sweepOffset(CCTV.period - 0.01)).toBeCloseTo(-A, 6);
    // Periodic, bounded, and monotone across each pan.
    let prev = -Infinity;
    for (let t = 0; t <= MOVE; t += 0.05) {
      const a = sweepOffset(t);
      expect(a).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = a;
    }
    for (let t = 0; t < 40; t += 0.13) {
      expect(Math.abs(sweepOffset(t))).toBeLessThanOrEqual(A + 1e-9);
      expect(sweepOffset(t + CCTV.period)).toBeCloseTo(sweepOffset(t), 6);
    }
    expect(sweepResting(MOVE + 0.1)).toBe(true);
    expect(sweepResting(MOVE / 2)).toBe(false);
    // The servo keeps up with the sweep (its fastest point is under the servo rate).
    let peak = 0;
    for (let t = 0; t < CCTV.period; t += 0.01) peak = Math.max(peak, Math.abs(sweepOffset(t + 0.01) - sweepOffset(t)) / 0.01);
    expect(peak / DEG).toBeLessThan(CCTV.servoDegPerSec);
  });

  it('the camera follows the sweep over time while calm', () => {
    const { cam } = makeCamera();
    const e = env(null, 0);
    const seen: number[] = [];
    for (let i = 0; i < 8 * 60; i++) {
      cam.step(DT, e);
      if (i % 30 === 29) seen.push(cam.info().panDeg);
    }
    for (let k = 0; k < seen.length; k++) expect(seen[k]).toBeCloseTo((sweepOffset((k + 1) * 0.5) * 180) / Math.PI, 0);
    expect(Math.min(...seen)).toBeLessThan(-40);
    expect(Math.max(...seen)).toBeGreaterThan(40);
    expect(DEFAULT_SWEEP.amp).toBeCloseTo(A);
  });

  it('panToward measures from the base heading', () => {
    expect(panToward([0, 0, 0], 0, [0, 0, 2]) / DEG).toBeCloseTo(0);
    expect(panToward([0, 0, 0], 0, [2, 0, 2]) / DEG).toBeCloseTo(45);
    expect(panToward([0, 0, 0], Math.PI, [-1, 0, -1]) / DEG).toBeCloseTo(45);
  });
});

describe('CCTV sight', () => {
  it('a walking rat in a lamp pool in the sweep is spotted; the same rat in the dark is not', () => {
    // The rat sits where the sweep rests (+45 degrees), 1.8 m out: the cone stays on it through the dwell.
    const lit = makeCamera({ phase: MOVE - 0.3 });
    const r = ratAt(45, 1.8);
    const a = run(lit.cam, env(r, 0.7), 4);
    expect(a.maxMeter).toBe(1);
    expect(lit.cam.state).toBe('alert');
    expect(lit.events.some((e) => e.type === 'mission:camera_spotted')).toBe(true);
    expect(lit.events.some((e) => e.type === 'ai:camera:call')).toBe(true);
    const dark = makeCamera({ phase: MOVE - 0.3 });
    const b = run(dark.cam, env(r, 0.05), 4);
    expect(b.maxMeter).toBeLessThan(0.3);
    expect(dark.cam.state).toBe('unaware');
    expect(dark.events.some((e) => e.type === 'mission:camera_spotted')).toBe(false);
  });

  it('sight rate: light is many times dark; walls, hide spots, the blind ring and the range stop it', () => {
    const rate = (rat: PlayerView, light: number, occ?: (a: Vec3Tuple, b: Vec3Tuple) => boolean): number => {
      const { cam } = makeCamera({ phase: MOVE + 0.1 });
      cam.step(DT, env(rat, light, occ));
      return cam.info().rate;
    };
    const lit = rate(ratAt(45, 1.8), 0.7);
    const dim = rate(ratAt(45, 1.8), 0.05);
    expect(lit).toBeGreaterThan(0.5);
    expect(lit).toBeGreaterThan(dim * 6);
    expect(rate(ratAt(45, 1.8), 0.7, () => true)).toBe(0);
    expect(rate({ ...ratAt(45, 1.8), hidden: true }, 0.7)).toBe(0);
    // Under the camera (inside about 1 m of the wall) it cannot look down far enough; past 4 m it is out of range.
    expect(rate(ratAt(45, 0.6), 0.9)).toBe(0);
    expect(rate(ratAt(45, 4.3), 0.9)).toBe(0);
    // Out of the 30 degree cone.
    expect(rate(ratAt(0, 1.8), 0.9)).toBe(0);
  });

  it('once the meter moves it follows the rat instead of sweeping, and calms back to the sweep', () => {
    const { cam } = makeCamera({ phase: MOVE - 0.3 });
    const r = ratAt(45, 1.8);
    run(cam, env(r, 0.7), 1.5);
    expect(cam.info().mode).toBe('track');
    // The rat walks off to 20 degrees in the light: the head turns with it.
    for (let d = 45; d >= 20; d -= 0.25) run(cam, env(ratAt(d, 1.8), 0.7), DT);
    run(cam, env(ratAt(20, 1.8), 0.7), 0.5);
    expect(Math.abs(cam.info().panDeg - 20)).toBeLessThan(6);
    // Gone: the meter runs out and the sweep picks up again.
    run(cam, env(null, 0), 8);
    expect(cam.state).toBe('unaware');
    expect(cam.info().mode).toBe('sweep');
  });

  it('emits camera_seen_first once when the rat comes near with a clear line, and camera_passed in the pass zone', () => {
    const { cam, events } = makeCamera({ passed: { at: [3, 0, 0.5], radius: 0.4 } });
    run(cam, env(ratAt(80, 7), 0.1), 0.5);
    expect(events.some((e) => e.type === 'mission:camera_seen_first')).toBe(false);
    run(cam, env(ratAt(80, 5), 0.1), 0.5);
    run(cam, env(ratAt(80, 4.5), 0.1), 0.5);
    expect(events.filter((e) => e.type === 'mission:camera_seen_first')).toHaveLength(1);
    run(cam, env({ pos: [3, 0, 0.6], movement: 'walk', scale: 1, hidden: false }, 0.1), 0.2);
    expect(events.filter((e) => e.type === 'mission:camera_passed')).toHaveLength(1);
  });
});

describe('CCTV cable', () => {
  it('gnawing the cable for 2.5 s turns the camera off for good', () => {
    const { cam, bus, events } = makeCamera({ phase: MOVE - 0.3 });
    const g = cam.gnawable;
    expect(g.time).toBe(2.5);
    expect(g.kind).toBe('wire');
    // The bite is on the floor, out from the wall, inside the blind ring under the camera.
    expect(g.pos[1]).toBe(0);
    expect(g.pos[2]).toBeGreaterThan(0.02);
    expect(Math.hypot(g.pos[0], g.pos[2] - 0.2)).toBeLessThan(cam.info().cone.blind);
    // The player's gnaw: progress pulses on the bus, done after 2.5 s of gnawing.
    const p = newGnaw();
    let t = 0;
    let done = false;
    while (!done && t < 5) {
      const res = stepGnaw(g, p, DT);
      t += DT;
      if (res.pulse) bus.emit('gnaw:progress', { id: g.id, progress: p.amount });
      if (res.finished) {
        bus.emit('gnaw:progress', { id: g.id, progress: 1 });
        bus.emit('gnaw:done', { id: g.id });
        g.onDone?.();
        done = true;
      }
      if (!done && t > 1 && t < 1 + DT) expect(cam.state).not.toBe('off');
    }
    expect(t).toBeCloseTo(2.5, 1);
    expect(events.filter((e) => e.type === 'mission:camera_gnaw_start')).toHaveLength(1);
    expect(events.filter((e) => e.type === 'mission:camera_off')).toHaveLength(1);
    expect(cam.state).toBe('off');
    // Off: a lit rat in the dwell is not seen, no eye, no cone, LED dark.
    const a = run(cam, env(ratAt(45, 1.8), 0.9), 4);
    expect(a.maxMeter).toBe(0);
    expect(cam.state).toBe('off');
    expect(cam.eye()).toBeNull();
    cam.sync();
    expect(cam.info().led.level).toBe(0);
    expect(cam.info().cable.cut).toBe(true);
    expect(cam.cone.object.children.every((c) => !c.visible)).toBe(true);
    expect(events.filter((e) => e.type === 'ai:camera:state' && (e.data as { to?: string }).to === 'off')).toHaveLength(1);
  });

  it('the cable runs down the wall and along its foot, the bite on the floor run', () => {
    const c = cableLayout([0, 2.2, 0.2], 0, 0, { side: 1, run: 0.5 });
    const first = c.path[0] as Vec3Tuple;
    expect(first[1]).toBeGreaterThan(2);
    expect(first[2]).toBeLessThan(0.02);
    for (const p of c.path.slice(3, 6)) expect(p[1]).toBeLessThan(0.01);
    // Side +1 runs to the camera's left (+x when it faces +z).
    expect(c.bite[0]).toBeGreaterThan(0.2);
    expect(c.box[0]).toBeGreaterThan(0.5);
  });
});

describe('CCTV LED (no flashing)', () => {
  const states: CctvState[] = ['unaware', 'suspicious', 'investigating', 'alert'];
  it('blinks under 3 Hz in every state, holds steady under the no flashing setting, and is dark when off', () => {
    for (const st of states) {
      expect(ledHz(st, false)).toBeGreaterThan(0);
      expect(ledHz(st, false)).toBeLessThan(3);
      // Count bright onsets in 10 s at 240 samples per second.
      let onsets = 0;
      let lit = ledLevel(0, st, false) > 0.5;
      for (let i = 1; i < 2400; i++) {
        const now = ledLevel(i / 240, st, false) > 0.5;
        if (now && !lit) onsets++;
        lit = now;
      }
      expect(onsets / 10, st).toBeLessThan(3);
      expect(ledHz(st, true)).toBe(0);
      for (let i = 0; i < 100; i++) expect(ledLevel(i * 0.037, st, true)).toBe(1);
    }
    expect(ledLevel(1.3, 'off', false)).toBe(0);
  });
});
