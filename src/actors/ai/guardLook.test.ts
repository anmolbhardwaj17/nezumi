import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents } from '../../core/events';
import { buildGuardLook, Guard, guardLookKey } from './guard';
import { GuardSystem } from './guards';
import { resolveSpawn, type ActorSpawn } from './spawn';

vi.setConfig({ testTimeout: 30_000 });

// P2-164: a guard's body, cone and stomp shadow can be built ahead (a connector trip's background compile) and taken by
// the spawn they were built for.
const COOK: ActorSpawn = { id: 'cook', archetype: 'night_cook', at: 'a', overrides: { walkSpeed: 0.85, fillRate: 1.3 } };
const anchor = (name: string): { pos: [number, number, number]; yaw: number } | null => (name === 'a' ? { pos: [1, 0, 2], yaw: 0.5 } : null);
const env = { player: () => null, light: () => 0, occluded: () => false, masking: () => [] };

describe('guard looks built ahead (P2-164)', () => {
  it('a spawn takes the look built for it: the same body, cone and shadow', () => {
    const bus = new EventBus<GameEvents>();
    const scene = new THREE.Group();
    const guards = new GuardSystem(bus, null, null, scene, anchor, env);
    const look = buildGuardLook(COOK, bus);
    guards.adoptLooks([look]);
    expect(guards.waitingLooks).toBe(1);
    const { guard } = guards.spawn(COOK);
    expect(guard).not.toBeNull();
    expect(guard?.object).toBe(look.actor.object);
    expect(guard?.cone).toBe(look.cone);
    expect(look.actor.object.parent).toBe(scene);
    expect(look.cone.object.parent).toBe(scene);
    expect(guards.waitingLooks).toBe(0);
    guards.dispose();
  });

  it('a look built for other senses is not taken, and goes with the guard system', () => {
    const bus = new EventBus<GameEvents>();
    const guards = new GuardSystem(bus, null, null, new THREE.Group(), anchor, env);
    const other = buildGuardLook({ ...COOK, overrides: { fillRate: 2 } }, bus);
    const disposed = vi.spyOn(other, 'dispose');
    guards.adoptLooks([other]);
    const { guard } = guards.spawn(COOK);
    expect(guard?.object).not.toBe(other.actor.object);
    expect(guards.waitingLooks).toBe(1);
    guards.dispose();
    expect(disposed).toHaveBeenCalledTimes(1);
  });

  it('a guard handed a look whose key does not match builds his own and frees it', () => {
    const bus = new EventBus<GameEvents>();
    const { spawn } = resolveSpawn(COOK, anchor);
    if (!spawn) throw new Error('spawn did not resolve');
    const wrong = buildGuardLook({ ...COOK, id: 'someone_else' }, bus);
    const disposed = vi.spyOn(wrong, 'dispose');
    const g = new Guard(spawn, bus, null, null, null, wrong);
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(g.object).not.toBe(wrong.actor.object);
    expect(g.object.name).toBe('guard:cook');
    g.dispose();
  });

  it('the key follows the spawn id, the body and the senses (a resolved spawn keys like its spec)', () => {
    const { spawn } = resolveSpawn(COOK, anchor);
    expect(spawn && guardLookKey(spawn)).toBe(guardLookKey(COOK));
    expect(guardLookKey({ id: 'x', archetype: 'night_cook' })).toBe(guardLookKey({ id: 'x', archetype: 'night_cook', overrides: {} }));
    expect(guardLookKey({ ...COOK, id: 'cook2' })).not.toBe(guardLookKey(COOK));
  });
});
