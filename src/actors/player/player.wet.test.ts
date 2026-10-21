import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PropWorld } from '../../systems/props';
import { QUALITY_PRESETS } from '../../render/quality';
import type { BuiltRegion } from '../../world/region';
import { moveCourse } from '../../world/regions/move_course';
import { WET_LANE } from '../../world/regions/move_course/layout';
import { forwardOf, PlayerSystem, rightOf } from './player';
import { setMovePreset } from './moveTuning';
import type { VerbContext } from './verbs';
import { WET } from './wetTiles';

/**
 * P4-004 wet tiles on the real move_course wet lane, headless with real Rapier and input, on the Weighty default (GAME.md
 * "Chapter 3 systems": Wet tiles): the stop distances, the slip (a gallop stop and a sharp turn), the landing slide, sneak
 * safety, the step noise.
 */
let built: BuiltRegion;
beforeAll(async () => {
  await initRapier();
  setMovePreset('weighty');
  built = await moveCourse.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});
afterAll(() => built?.dispose?.());

interface Sample {
  step: number;
  mode: string;
  pos: [number, number, number];
  v: number;
  slip: number;
  stun: number;
  wet: boolean;
  landSlide: number;
}

function rig(anchor: string) {
  const phys = new PhysicsWorld();
  phys.addStatics(built.colliders);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const noises: Array<{ kind: string; radius: number; step: number; surface?: string }> = [];
  const slips: Array<GameEvents['player:slip'] & { step: number }> = [];
  const modes: Array<{ to: string; reason: string; step: number }> = [];
  let step = 0;
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius, step, ...(e.surface ? { surface: e.surface } : {}) }));
  bus.on('player:slip', (e) => slips.push({ ...e, step }));
  bus.on('player:mode', (e) => modes.push({ to: e.to, reason: e.reason, step }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables: [], slides: [], launchers: [], squeezeGaps: [], gnawables: [], interactables: [], props };
  const a = built.anchors[anchor];
  if (!a || !('pos' in a)) throw new Error(`no anchor ${anchor}`);
  const player = new PlayerSystem(phys, input, [a.pos.x, a.pos.y, a.pos.z], a.yaw, 'haru', ctx);
  const samples: Sample[] = [];
  const tick = (n: number, each?: (k: number) => boolean | void): void => {
    for (let i = 0; i < n; i++) {
      if (each?.(step) === true) return;
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
      step++;
      const s = player.snapshot();
      samples.push({ step, mode: s.mode, pos: [...s.pos], v: s.speed, slip: s.slip, stun: s.stun, wet: s.wet, landSlide: s.landSlide });
    }
  };
  tick(30);
  /** The stick that moves the rat along world (x, z) `w` for the camera as it is now (`k` the tilt). */
  const stick = (w: [number, number] | null, k = 1): void => {
    if (!w) return input.inject('move', [0, 0]);
    // The player reads the stick in the camera yaw locked when the direction was taken (P2-059), relocked to the camera's
    // own yaw when the stick swings more than `moveRelock` (cameraFollow.ts): the same here.
    const toStick = (y: number): [number, number] => {
      const f = forwardOf(y);
      const rt = rightOf(y);
      return [k * (w[0] * rt[0] + w[1] * rt[1]), k * (w[0] * f[0] + w[1] * f[1])];
    };
    // The test turns the camera onto the held reference first, so a relock and a held reference read the stick alike.
    const rigYaw = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
    const locked = rigYaw.moveRef.locked;
    if (locked !== null) rigYaw.yaw = locked;
    const st = toStick(rigYaw.yaw);
    input.inject('move', st);
  };
  return { player, phys, input, tick, stick, noises, slips, modes, samples, at: () => step };
}

/** East along the lane (the anchor faces +x). */
const EAST: [number, number] = [1, 0];
/** Runs east (walk, sprint or sneak) for `runFor` s, lets go and waits for the stop: the distance from the release to the stop. */
function stopRun(kind: 'walk' | 'sprint' | 'sneak', runFor: number): { dist: number; release: number; top: number; r: ReturnType<typeof rig> } {
  const r = rig('s_wet_lane');
  if (kind === 'sprint') r.input.inject('sprint', true);
  if (kind === 'sneak') r.input.inject('sneak', true);
  r.stick(EAST);
  r.tick(Math.round(runFor * 60));
  const top = r.player.snapshot().speed;
  const from = r.player.snapshot().pos;
  const release = r.at();
  r.input.inject('move', [0, 0]);
  r.input.inject('sprint', false);
  r.tick(200, () => r.samples.length > 0 && (r.samples[r.samples.length - 1] as Sample).v < 0.005 && r.at() > release + 3);
  r.input.inject('sneak', false);
  const to = r.player.snapshot().pos;
  return { dist: Math.hypot(to[0] - from[0], to[2] - from[2]), release, top, r };
}

describe('wet tiles on the move_course lane (P4-004)', () => {
  it('the lane is a wet floor and the rest of the hall is not', () => {
    const r = rig('s_wet_lane');
    expect(r.player.snapshot().wet).toBe(true);
    expect(r.phys.groundBelow(WET_LANE.start, 0.001, WET_LANE.z).wet).toBe(true);
    expect(r.phys.groundBelow(WET_LANE.start, 0.001, WET_LANE.z - 1).wet).toBe(false);
    expect(r.phys.groundBelow(WET_LANE.start, 0.001, WET_LANE.z).surface).toBe('tile');
  });

  it('grip: a walk stops over 0.3 to 0.5 m, never slips', () => {
    const s = stopRun('walk', 1.2);
    expect(s.top).toBeGreaterThan(1.0);
    expect(s.dist, `walk stop ${s.dist}`).toBeGreaterThanOrEqual(0.3);
    expect(s.dist).toBeLessThanOrEqual(0.5);
    expect(s.r.slips).toHaveLength(0);
  });

  it('a gallop stop slips 0.5 s with a 1.2 m splash and stops over 0.9 to 1.3 m', () => {
    const s = stopRun('sprint', 1.5);
    expect(s.top).toBeGreaterThan(2.4);
    expect(s.dist, `gallop stop ${s.dist}`).toBeGreaterThanOrEqual(0.9);
    expect(s.dist).toBeLessThanOrEqual(1.3);
    expect(s.r.slips).toHaveLength(1);
    const sl = s.r.slips[0]!;
    expect(sl.wet).toBe('stop');
    // The slip starts on the release step and lasts 0.5 s.
    expect(sl.step - s.release).toBeLessThanOrEqual(1);
    const slipping = s.r.samples.filter((x) => x.slip > 0);
    expect(Math.abs(slipping.length / 60 - WET.slipTime)).toBeLessThanOrEqual(0.05);
    const splash = s.r.noises.filter((n) => n.kind === 'skid' && n.step === sl.step);
    expect(splash.map((n) => n.radius)).toEqual([WET.splash]);
  });

  it('the same gallop stop on dry tile skids 0.3 to 0.5 m and does not slip (control)', () => {
    const r = rig('s_run_lane');
    r.input.inject('sprint', true);
    r.stick([0, 1]);
    r.tick(90);
    const from = r.player.snapshot().pos;
    r.input.inject('move', [0, 0]);
    r.input.inject('sprint', false);
    r.tick(80);
    const to = r.player.snapshot().pos;
    expect(r.slips).toHaveLength(0);
    expect(Math.hypot(to[0] - from[0], to[2] - from[2])).toBeLessThanOrEqual(0.55);
  });

  it('a turn of more than 90 degrees at 1.6 m/s or more slips; 60 degrees does not', () => {
    const turn = (deg: number): ReturnType<typeof rig> => {
      const r = rig('s_wet_lane');
      r.input.inject('sprint', true);
      r.stick(EAST);
      r.tick(70);
      expect(r.player.snapshot().speed).toBeGreaterThan(1.6);
      // Turn the stick `deg` off the heading (east), toward the north.
      const a = (deg * Math.PI) / 180;
      const w: [number, number] = [Math.cos(a), Math.sin(a)];
      r.stick(w);
      r.tick(40);
      return r;
    };
    const sharp = turn(120);
    expect(sharp.slips.map((s) => s.wet)).toEqual(['turn']);
    const soft = turn(60);
    expect(soft.slips).toHaveLength(0);
  });

  it('sneak is always safe: a sneak stops within 0.08 m and never slips', () => {
    const s = stopRun('sneak', 1.2);
    expect(s.dist).toBeLessThanOrEqual(0.08);
    expect(s.r.slips).toHaveLength(0);
  });

  it('a slow walk never slips, even turned right round (under 1.6 m/s)', () => {
    const r = rig('s_wet_lane');
    r.stick(EAST);
    r.tick(60);
    r.stick([-1, 0]);
    r.tick(60);
    expect(r.slips).toHaveLength(0);
  });

  it('a landing from 0.4 m (walked off the block west onto the lane) slides on 0.3 m along the run', () => {
    const r = rig('s_wet_drop');
    let landAt = -1;
    r.stick([-1, 0]);
    r.tick(240, (k) => {
      const m = r.modes.find((x) => x.to === 'ground' && /^land/.test(x.reason));
      if (m && landAt < 0) {
        landAt = m.step;
        r.stick(null);
      }
      return landAt > 0 && k > landAt + 70;
    });
    expect(landAt).toBeGreaterThan(0);
    const land = r.samples.find((x) => x.step === landAt)!;
    const slide = r.samples.filter((x) => x.landSlide > 0);
    expect(slide.length).toBeGreaterThan(5);
    const last = r.samples[r.samples.length - 1]!;
    const d = Math.hypot(last.pos[0] - land.pos[0], last.pos[2] - land.pos[2]);
    expect(d, `slide ${d}`).toBeGreaterThan(0.25);
    expect(d).toBeLessThan(0.38);
  });

  it('steps on the wet lane are x1.1 of the tile noise', () => {
    const wet = rig('s_wet_lane');
    wet.stick(EAST);
    wet.tick(90);
    const dry = rig('s_run_lane');
    dry.stick([0, 1]);
    dry.tick(90);
    const w = wet.noises.filter((n) => n.kind === 'step').pop();
    const d = dry.noises.filter((n) => n.kind === 'step').pop();
    expect(w && d).toBeTruthy();
    expect((w?.radius ?? 0) / (d?.radius ?? 1)).toBeCloseTo(WET.stepNoise, 2);
  });
});
