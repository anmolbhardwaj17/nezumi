import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PropWorld } from '../../systems/props';
import type { SwingCord } from '../../systems/swing';
import { MOVE } from './moveTuning';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * P2-063: the player on a swing cord (TECH.md "Traversal", Cord swing), headless with real Rapier and input: a 0.6 m cord
 * hanging from 0.9 m, 0.5 m in front of the start on open floor.
 */
const cord: SwingCord = { id: 'cord', pivot: [0, 0.9, 0.5], length: 0.6, surface: 'cloth' };
const statics = (): ColliderDesc[] => [boxFromBounds([-3, -0.3, -3], [3, 0, 5], { tag: 'floor', surface: 'tile' })];

function rig() {
  const phys = new PhysicsWorld();
  phys.addStatics(statics());
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const modes: string[] = [];
  const noises: Array<{ kind: string; radius: number }> = [];
  bus.on('player:mode', (e) => modes.push(`${e.to}:${e.reason}`));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables: [], swingCords: [cord], squeezeGaps: [], gnawables: [], interactables: [], props };
  const player = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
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
  tick(30);
  return { player, input, tick, modes, noises };
}

describe('cord swing (P2-063)', () => {
  it('a jump at the cord grabs it in the air, restores the double jump, and the run becomes the swing', () => {
    const r = rig();
    r.input.inject('move', [0, 1]);
    r.tick(20);
    r.input.inject('jump', true);
    let grabbed = false;
    r.tick(50, () => {
      if (!grabbed && r.player.mode === 'swing') grabbed = true;
    });
    expect(r.modes).toContain('swing:swing_grab');
    const s = r.player.swingInfo();
    expect(s?.cord).toBe('cord');
    expect(r.player.snapshot().airJumps).toBe(1);
    // The cord creaked on the grab (0.5 m, no surface).
    expect(r.noises.some((n) => n.kind === 'climb' && Math.abs(n.radius - MOVE_CREAK) < 1e-9)).toBe(true);
  });

  it('pumped from hanging still to a 60 degree arc or more in 3 s, a jump at the forward peak throws it forward and up, double jump ready', () => {
    const r = rig();
    r.player.hangOnCord(cord, { yaw: 0 });
    expect(r.player.mode).toBe('swing');
    r.tick(5);
    let peakArc = 0;
    r.tick(180, () => {
      const s = r.player.swingInfo();
      if (!s) return;
      peakArc = Math.max(peakArc, s.arc);
      r.input.inject('move', [0, Math.abs(s.omega) < 0.05 ? 1 : Math.sign(s.omega)]);
    });
    expect(peakArc).toBeGreaterThanOrEqual(60);
    expect(peakArc).toBeLessThanOrEqual(70);
    // Swing on to the forward peak (the swing turning back), then jump.
    let at: number | null = null;
    let last = r.player.swingInfo()?.omega ?? 0;
    r.tick(120, () => {
      const s = r.player.swingInfo();
      if (at !== null || !s) return;
      r.input.inject('move', [0, 0]);
      if (last > 0 && s.omega <= 0 && s.theta > 0) {
        at = s.theta;
        r.input.inject('jump', true);
      }
      last = s.omega;
    });
    expect(at).not.toBeNull();
    expect(r.modes).toContain('air:swing_jump');
    const snap = r.player.snapshot();
    expect(snap.airJumps).toBe(1);
    // Landed forward of the pivot (z +), on the floor here.
    expect(snap.pos[2] - cord.pivot[2]).toBeGreaterThan(0.6);
  });

  it('sneak held climbs down to the bottom and lets go there; sprint climbs back up at 0.4 m/s', () => {
    const r = rig();
    r.player.hangOnCord(cord, { yaw: 0, d: 0.45 });
    r.input.inject('sprint', true);
    r.tick(15);
    const a = r.player.swingInfo();
    r.tick(15);
    const b = r.player.swingInfo();
    expect((a?.d ?? 0) - (b?.d ?? 0)).toBeCloseTo(MOVE.swing.climb * 0.25, 3);
    r.input.inject('sprint', false);
    r.input.inject('sneak', true);
    r.tick(120);
    expect(r.modes).toContain('air:swing_drop');
  });
});

const MOVE_CREAK = 0.5;
