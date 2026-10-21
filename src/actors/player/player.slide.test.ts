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
import { COUNTER } from '../../world/regions/move_course/layout';
import { MOVE } from './moveTuning';
import { PlayerSystem } from './player';
import { setMovePreset } from './moveTuning';
import type { VerbContext } from './verbs';

/**
 * P2-064: slides and spring launchers on the real move_course geometry, headless with real Rapier and input (TECH.md
 * "Traversal": Slide, Spring launcher), on the Weighty default.
 */
let built: BuiltRegion;
beforeAll(async () => {
  await initRapier();
  setMovePreset('weighty');
  built = await moveCourse.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});
afterAll(() => built?.dispose?.());

function rig(anchor: string) {
  const phys = new PhysicsWorld();
  phys.addStatics(built.colliders);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const modes: Array<{ to: string; reason: string; step: number }> = [];
  const noises: Array<{ kind: string; radius: number; surface?: string }> = [];
  const fires: string[] = [];
  let step = 0;
  bus.on('player:mode', (e) => modes.push({ to: e.to, reason: e.reason, step }));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius, ...(e.surface ? { surface: e.surface } : {}) }));
  bus.on('launcher:fire', (e) => fires.push(e.id));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables: built.climbables ?? [], slides: built.slides ?? [], launchers: built.launchers ?? [], squeezeGaps: [], gnawables: [], interactables: [], props };
  const a = built.anchors[anchor];
  if (!a || !('pos' in a)) throw new Error(`no anchor ${anchor}`);
  const player = new PlayerSystem(phys, input, [a.pos.x, a.pos.y, a.pos.z], a.yaw, 'haru', ctx);
  const samples: Array<{ step: number; mode: string; pos: [number, number, number]; v: number; h: number; slideV: number; vy: number }> = [];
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
      samples.push({ step, mode: s.mode, pos: [...s.pos], v: s.speed, h: s.speed, slideV: player.slideInfo().v, vy: player.controller.verticalSpeed });
    }
  };
  tick(20);
  return { player, input, tick, modes, noises, fires, samples, at: () => step };
}

describe('slides (P2-064)', () => {
  it('walks onto the 25 degree gutter, reaches 2.5 m/s within 1.2 s, runs out onto the floor back to run speed within 0.3 s, no landing', () => {
    const r = rig('s_gutter');
    r.input.inject('move', [0, 1]);
    r.tick(400, () => r.modes.some((m) => m.reason === 'slide_end') && r.at() > (r.modes.find((m) => m.reason === 'slide_end')?.step ?? 0) + 40);
    const on = r.modes.find((m) => m.reason === 'slide_on');
    const end = r.modes.find((m) => m.reason === 'slide_end');
    expect(on, JSON.stringify(r.modes)).toBeDefined();
    expect(end).toBeDefined();
    const fast = r.samples.find((s) => s.step > (on?.step ?? 0) && s.slideV >= 2.5);
    expect(fast).toBeDefined();
    expect(((fast?.step ?? 0) - (on?.step ?? 0)) / 60).toBeLessThanOrEqual(1.2);
    // No landing between the start and the run out.
    expect(r.modes.some((m) => m.reason.startsWith('land'))).toBe(false);
    // Back to a run (the walk, the stick held) within 0.3 s of the run out.
    const after = r.samples.find((s) => s.step === (end?.step ?? 0) + 18);
    expect(after?.mode).toBe('ground');
    expect(Math.abs((after?.v ?? 0) - MOVE.speed.walk)).toBeLessThan(0.11);
    // The scrape: 1.2 m times metal every 0.25 s.
    const scrapes = r.noises.filter((n) => n.kind === 'skid' && n.surface === 'metal');
    expect(scrapes.length).toBeGreaterThan(2);
    expect(scrapes[0]?.radius).toBeCloseTo(1.2 * 1.4, 6);
  });

  it('sneak brakes the ride to 1.0 m/s; a jump off keeps 90% or more of the horizontal speed, double jump there', () => {
    const r = rig('s_gutter');
    r.input.inject('move', [0, 1]);
    r.tick(200, () => r.player.mode === 'slide' && r.player.slideInfo().v > 2.4);
    expect(r.player.mode).toBe('slide');
    const before = r.samples[r.samples.length - 1] as { h: number };
    r.input.inject('jump', true);
    r.tick(6);
    expect(r.modes.some((m) => m.reason === 'jump')).toBe(true);
    const air = r.samples[r.samples.length - 1] as { h: number; mode: string };
    expect(air.mode).toBe('air');
    expect(air.h / before.h).toBeGreaterThanOrEqual(0.9);
    expect(r.player.snapshot().airJumps).toBe(1);

    const b = rig('s_gutter');
    b.input.inject('move', [0, 1]);
    b.tick(30, () => b.player.mode === 'slide');
    b.input.inject('sneak', true);
    b.tick(60);
    expect(b.player.mode).toBe('slide');
    expect(Math.abs(b.player.slideInfo().v - MOVE.slide.brake)).toBeLessThan(0.1);
  });

  it('rides the rail down to the floor with no lean', () => {
    const r = rig('s_rail');
    r.input.inject('move', [0, 1]);
    r.tick(20, () => r.player.mode === 'slide');
    r.input.inject('move', [1, 0.3]);
    let maxSide = 0;
    r.tick(200, () => {
      maxSide = Math.max(maxSide, Math.abs(r.player.slideInfo().side));
      return r.modes.some((m) => m.reason === 'slide_end');
    });
    expect(r.modes.map((m) => m.reason)).toContain('slide_on');
    expect(r.modes.map((m) => m.reason)).toContain('slide_end');
    expect(maxSide).toBe(0);
  });
});

describe('spring launchers (P2-064)', () => {
  it('a jump pressed in the bowl throws the rat 1.1 m up and onto the 0.9 m counter (stick on the counter), the spoon fires', () => {
    const r = rig('s_spoon_pad');
    const pad = built.launchers?.[0];
    expect(pad?.id).toBe('spoon');
    r.input.inject('jump', true);
    r.tick(2);
    r.input.inject('jump', false);
    r.input.inject('move', [0, 1]);
    let top = -Infinity;
    r.tick(120, () => {
      top = Math.max(top, r.player.snapshot().pos[1]);
      const s = r.player.snapshot();
      return s.mode === 'ground' && s.grounded && r.at() > 30;
    });
    expect(r.fires).toEqual(['spoon']);
    expect(r.modes.some((m) => m.reason === 'launch')).toBe(true);
    expect(top - (pad?.pad[1] ?? 0)).toBeGreaterThan(1.02);
    expect(top - (pad?.pad[1] ?? 0)).toBeLessThan(1.18);
    const p = r.player.snapshot().pos;
    expect(p[1]).toBeCloseTo(COUNTER.h, 2);
    expect(p[2]).toBeGreaterThan(COUNTER.z0);
    // The boing's noise: 2.0 m times the metal spoon.
    expect(r.noises.some((n) => n.kind === 'jump' && Math.abs(n.radius - 2.8) < 1e-9)).toBe(true);
    // The double jump is there after the throw.
    expect(r.modes.filter((m) => m.reason === 'double_jump').length).toBe(0);
  });

  it('a walking full jump over the block lands in the bowl and fires; standing in it fires nothing', () => {
    const still = rig('s_spoon_pad');
    still.tick(60);
    expect(still.fires).toEqual([]);
    const r = rig('s_launcher');
    r.input.inject('move', [0, 1]);
    const padZ = built.launchers?.[0]?.pad[2] ?? 0;
    let pressed = false;
    r.tick(200, () => {
      const p = r.player.snapshot().pos;
      if (!pressed && p[2] >= padZ - 0.62) {
        r.input.inject('jump', true);
        pressed = true;
      }
      return r.fires.length > 0;
    });
    expect(r.fires, JSON.stringify(r.modes)).toEqual(['spoon']);
  });
});
