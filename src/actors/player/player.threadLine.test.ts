import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { MOVE_NOISE } from '../../systems/noise';
import { PropWorld } from '../../systems/props';
import type { SwingCord } from '../../systems/swing';
import type { HookPoint, ZipLine } from '../../systems/threadLine';
import { MOVE } from './moveTuning';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * P3-017: the player with the Thread-Line (GAME.md "Chapter 2 systems"), headless with real Rapier and input. Open floor,
 * a hook 1.4 m up 1.0 m in front of the start, and a 4 m zip line (10 degrees) 2 m to the east, starting 1.2 m up.
 */
const HOOK: HookPoint = { id: 'h1', point: [0, 1.4, 1.0], facing: [0, 0] };
const ZIP: ZipLine = { id: 'z1', points: [[2, 1.2, 0], [2, 1.2 - 4 * Math.sin(Math.PI / 18), 4 * Math.cos(Math.PI / 18)]], radius: 0.003, surface: 'metal' };
const statics = (): ColliderDesc[] => [boxFromBounds([-3, -0.3, -3], [5, 0, 8], { tag: 'floor', surface: 'tile' })];

function rig(o: { gadget?: boolean; start?: Vec3Tuple } = {}) {
  const phys = new PhysicsWorld();
  phys.addStatics(statics());
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const modes: string[] = [];
  const noises: Array<{ kind: string; radius: number }> = [];
  const focus: Array<{ id: string | null; prompt: string | null; action?: string }> = [];
  const used: string[] = [];
  bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius }));
  bus.on('interact:focus', (e) => focus.push({ id: e.id, prompt: e.prompt, ...(e.action ? { action: e.action } : {}) }));
  bus.on('player:gadget', (e) => used.push(`${e.kind}:${e.target}`));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const cords: SwingCord[] = [];
  const ctx: VerbContext = {
    bus,
    climbables: [],
    swingCords: cords,
    addSwingCord: (c) => {
      cords.push(c);
      return () => void cords.splice(cords.indexOf(c), 1);
    },
    hooks: [HOOK],
    zipLines: [ZIP],
    squeezeGaps: [],
    gnawables: [],
    interactables: [],
    props,
  };
  const player = new PlayerSystem(phys, input, o.start ?? [0, 0, 0], 0, 'haru', ctx);
  if (o.gadget !== false) player.setGadget('thread_line');
  const tick = (n: number, each?: () => void): void => {
    for (let i = 0; i < n; i++) {
      each?.();
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
    }
  };
  const press = (a: 'gadget' | 'jump'): void => {
    input.inject(a, true);
    tick(1);
    input.inject(a, false);
  };
  tick(30);
  return { player, input, tick, press, modes, noises, focus, used, cords };
}

const info = (p: PlayerSystem) => p.gadgetInfo() as { gadget: string | null; aim: { kind: string; id: string } | null; holding: { kind: string; cord: string; len: number } | null; zip: { v: number; s: number } | null };

describe('Thread-Line (P3-017)', () => {
  it('without the gadget the button does nothing and no hook prompt shows', () => {
    const r = rig({ gadget: false });
    r.tick(5);
    expect(info(r.player).aim).toBeNull();
    r.press('gadget');
    r.tick(30);
    expect(r.player.mode).toBe('ground');
    expect(r.used).toEqual([]);
    expect(r.focus.some((f) => f.action === 'gadget')).toBe(false);
  });

  it('a hook in front shows the Hook prompt (the gadget button); the line flies 0.15 s, then the rat swings from the hook and it creaks', () => {
    const r = rig();
    r.tick(2);
    expect(info(r.player).aim).toMatchObject({ kind: 'hook', id: 'h1' });
    expect(r.focus.at(-1)).toMatchObject({ id: 'hook:h1', prompt: 'Hook', action: 'gadget' });
    r.press('gadget');
    expect(r.used).toEqual(['hook:h1']);
    expect(r.player.mode).toBe('ground');
    const steps = Math.round(MOVE.thread.fire * 60);
    r.tick(steps - 2);
    expect(r.player.mode).toBe('ground');
    r.tick(2);
    expect(r.player.mode).toBe('swing');
    expect(r.modes).toContain('swing:hook_grab');
    const held = info(r.player).holding;
    expect(held?.cord).toBe('thread:h1');
    // From the floor: the hook to the paws, less the lift off the floor, in 0.4 to 2.0 m.
    expect(held!.len).toBeGreaterThanOrEqual(MOVE.thread.lenMin);
    expect(held!.len).toBeLessThanOrEqual(MOVE.thread.lenMax);
    // The line is drawn taut while it reels the rat in; once it hangs it is a live cord (drawn bending at the paws).
    expect(r.cords).toEqual([]);
    r.tick(20);
    expect(r.cords.map((c) => c.id)).toEqual(['thread:h1']);
    expect(r.noises.some((n) => n.kind === 'climb' && Math.abs(n.radius - MOVE_NOISE.cordCreak) < 1e-9)).toBe(true);
    // The swing is the cord swing: it pumps and swings under the hook.
    let arc = 0;
    r.tick(90, () => {
      const s = r.player.swingInfo();
      if (s) {
        arc = Math.max(arc, s.arc);
        r.input.inject('move', [0, Math.abs(s.omega) < 0.05 ? 1 : Math.sign(s.omega)]);
      }
    });
    r.input.inject('move', [0, 0]);
    expect(arc).toBeGreaterThan(30);
    // The gadget lets go: the line goes, the rat drops with the swing.
    r.press('gadget');
    expect(r.modes.at(-1)).toBe('air:hook_release');
    expect(r.cords).toEqual([]);
    expect(info(r.player).holding).toBeNull();
  });

  it('jump lets go of the hook with the swing rules (the double jump ready)', () => {
    const r = rig();
    r.press('gadget');
    r.tick(20);
    expect(r.player.mode).toBe('swing');
    r.press('jump');
    expect(r.modes.at(-1)).toBe('air:swing_jump');
    expect(r.player.snapshot().airJumps).toBe(1);
    expect(r.cords).toEqual([]);
  });

  it('a hook out of range, behind or with no clear line shows nothing', () => {
    const far = rig({ start: [0, 0, -2.6] });
    far.tick(2);
    expect(info(far.player).aim).toBeNull();
    const behind = rig({ start: [0, 0, 2.2] });
    behind.tick(2);
    expect(info(behind.player).aim).toBeNull();
  });

  it('under the zip line: hangs under it, slides down at up to 2.5 m/s whirring (0.6 m), and the end drops it with the speed', () => {
    const r = rig({ start: [2, 0, 0.6] });
    r.tick(2);
    expect(info(r.player).aim).toMatchObject({ kind: 'zip', id: 'z1' });
    r.press('gadget');
    r.tick(Math.round(MOVE.thread.fire * 60));
    expect(r.player.mode).toBe('zip');
    r.tick(20);
    expect(r.cords.map((c) => c.id)).toEqual(['zip:z1']);
    let top = 0;
    let under = Infinity;
    r.tick(240, () => {
      const z = info(r.player).zip;
      if (!z) return;
      top = Math.max(top, Math.abs(z.v));
      // The feet hang under the line (the loop 0.12 m, the paws 0.11 m over the feet).
      const f = r.player.snapshot().pos;
      const lineY = 1.2 - Math.tan(Math.PI / 18) * f[2];
      under = Math.min(under, lineY - f[1]);
    });
    expect(top).toBeGreaterThan(2.3);
    expect(top).toBeLessThanOrEqual(MOVE.thread.zip.max + 1e-9);
    expect(under).toBeGreaterThan(0.2);
    expect(r.modes).toContain('air:zip_end');
    expect(r.noises.some((n) => n.kind === 'climb' && Math.abs(n.radius - MOVE_NOISE.zipWhirr) < 1e-9)).toBe(true);
    expect(r.cords).toEqual([]);
  });

  it('jump or the gadget drops off the zip line', () => {
    const j = rig({ start: [2, 0, 0.6] });
    j.press('gadget');
    j.tick(30);
    expect(j.player.mode).toBe('zip');
    j.press('jump');
    expect(j.modes.at(-1)).toBe('air:zip_jump');
    const g = rig({ start: [2, 0, 0.6] });
    g.press('gadget');
    g.tick(30);
    g.press('gadget');
    expect(g.modes.at(-1)).toBe('air:zip_drop');
    expect(g.cords).toEqual([]);
  });
});
