import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import type { BalanceLine } from '../../systems/balance';
import { PropWorld } from '../../systems/props';
import { stepRadius } from '../../systems/noise';
import { setMovePreset } from './moveTuning';
import { DEFAULT_MOVE_PRESET } from './movePresets';
import { PlayerSystem } from './player';
import { MOVE } from './moveTuning';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * P2-061 headless: a 0.6 m platform, a 4 m wire along +z at its top, an end platform, over a tile floor. Real Rapier,
 * the real input layer and the real player system; the stick is camera relative and the camera starts behind the rat
 * (facing +z), so [0, 1] is along the wire.
 */
const R = 0.002;
const Y = 0.6;
const Z0 = 0.15;
const LEN = 4;
const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);
const statics = (): ColliderDesc[] => [
  boxFromBounds([-2, -0.3, -1], [2, 0, 6], { tag: 'floor', surface: 'tile' }),
  boxFromBounds([-0.15, 0, -0.15], [0.15, Y, Z0], { tag: 'start', surface: 'wood' }),
  boxFromBounds([-0.15, 0, Z0 + LEN], [0.15, Y, Z0 + LEN + 0.3], { tag: 'end', surface: 'wood' }),
  { shape: 'cylinder', pos: [0, Y + R, Z0 + LEN / 2], halfHeight: LEN / 2 + 0.01, radius: R, rot: [q.x, q.y, q.z, q.w], surface: 'metal', tag: 'wire' },
];
const wire = (): BalanceLine => ({ id: 'wire', points: [[0, Y + R, Z0 - 0.01], [0, Y + R, Z0 + LEN + 0.01]], radius: R, surface: 'metal' });

interface Rig {
  input: InputManager;
  player: PlayerSystem;
  events: Array<{ type: string; data: unknown }>;
  tick(n: number): void;
  modes(): string[];
}

function makeRig(start: [number, number, number] = [0, Y, 0]): Rig {
  const phys = new PhysicsWorld();
  phys.addStatics(statics());
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const events: Rig['events'] = [];
  bus.onAny((type, data) => events.push({ type, data }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props, balanceLines: [wire()] };
  const player = new PlayerSystem(phys, input, start, 0, 'haru', ctx);
  player.place(start, 0);
  const rig: Rig = {
    input,
    player,
    events,
    tick(n) {
      for (let i = 0; i < n; i++) {
        input.poll(1 / 60);
        player.preStep(1 / 60);
        phys.step(1 / 60);
        player.postStep(1 / 60);
        input.endStep();
      }
    },
    modes: () => events.filter((e) => e.type === 'player:mode').map((e) => `${(e.data as { to: string }).to}:${(e.data as { reason: string }).reason}`),
  };
  rig.tick(20);
  return rig;
}

/** Mean speed along the wire over `n` steps (m/s). */
function speedOver(r: Rig, n: number): number {
  const z0 = r.player.snapshot().pos[2];
  r.tick(n);
  return (r.player.snapshot().pos[2] - z0) / (n / 60);
}

describe('balance lines (P2-061, headless, real physics)', () => {
  for (const preset of ['weighty', 'balanced', 'snappy'] as const) {
    it(`${preset}: walks from the platform onto the wire, 0.8 m/s along it, and off its end onto the far platform`, () => {
      setMovePreset(preset);
      try {
        const r = makeRig();
        r.input.inject('move', [0, 1]);
        for (let i = 0; i < 60 && r.player.snapshot().mode !== 'balance'; i++) r.tick(1);
        expect(r.player.snapshot().mode).toBe('balance');
        r.tick(30);
        expect(speedOver(r, 60)).toBeCloseTo(MOVE.balance.walk, 2);
        for (let i = 0; i < 400 && r.player.snapshot().mode === 'balance'; i++) r.tick(1);
        r.input.inject('move', [0, 0]);
        r.tick(20);
        const s = r.player.snapshot();
        expect(r.modes()).toEqual(['balance:balance_on', 'ground:balance_end']);
        expect(s.pos[2]).toBeGreaterThan(Z0 + LEN);
        expect(s.pos[1]).toBeCloseTo(Y, 2);
      } finally {
        setMovePreset(DEFAULT_MOVE_PRESET);
      }
    });
  }

  it('placed on the wire the rat is balancing; sprint 1.4 and sneak 0.35 m/s', () => {
    const r = makeRig([0, Y + 2 * R, Z0 + 0.1]);
    expect(r.player.snapshot().mode).toBe('balance');
    r.input.inject('move', [0, 1]);
    r.input.inject('sprint', true);
    r.tick(40);
    expect(speedOver(r, 30)).toBeCloseTo(MOVE.balance.sprint, 2);
    r.input.inject('sprint', false);
    r.input.inject('sneak', true);
    r.tick(40);
    expect(speedOver(r, 30)).toBeCloseTo(MOVE.balance.sneak, 2);
  });

  it('never falls with the stick 45 degrees off the line, end to end', () => {
    const r = makeRig([0, Y + 2 * R, Z0 + 0.05]);
    r.input.inject('move', [Math.SQRT1_2, Math.SQRT1_2]);
    let minY = Infinity;
    for (let i = 0; i < 480 && r.player.snapshot().mode === 'balance'; i++) {
      r.tick(1);
      minY = Math.min(minY, r.player.snapshot().pos[1]);
    }
    expect(r.modes()).toEqual(['ground:balance_end']);
    expect(minY).toBeGreaterThan(Y);
    expect(r.player.snapshot().pos[2]).toBeGreaterThan(Z0 + LEN - 0.02);
  });

  it('the stick 90 degrees across for 0.6 s steps off to that side, a normal landing', () => {
    const r = makeRig([0, Y + 2 * R, Z0 + 1]);
    // Right of +z is -x.
    r.input.inject('move', [1, 0]);
    r.tick(24);
    expect(r.player.snapshot().mode).toBe('balance');
    r.tick(16);
    r.input.inject('move', [0, 0]);
    r.tick(60);
    const s = r.player.snapshot();
    // Off a 0.6 m line a slow step off is a crouch landing (TECH.md "Landings and falls"): no stun, no fall damage.
    expect(r.modes().slice(0, 1), JSON.stringify(s)).toEqual(['air:balance_off']);
    expect(r.modes()[1]).toMatch(/^ground:land/);
    expect(s.pos[0]).toBeLessThan(-0.05);
    expect(['normal', 'crouch', 'roll']).toContain(s.lastLanding?.kind);
    expect(s.stun).toBe(0);
    expect(s.knockedOut).toBe(false);
  });

  it('a jump from the wire lands back on it, and steps there are half a footstep', () => {
    const r = makeRig([0, Y + 2 * R, Z0 + 0.5]);
    r.input.inject('jump', true);
    r.tick(18);
    r.input.inject('jump', false);
    for (let i = 0; i < 90 && r.player.snapshot().mode !== 'balance'; i++) r.tick(1);
    expect(r.modes()).toEqual(['air:jump', 'balance:balance_on']);
    expect(r.player.snapshot().lastLanding?.kind).toBe('normal');
    const n0 = r.events.length;
    r.input.inject('move', [0, 1]);
    r.tick(90);
    const steps = r.events.slice(n0).filter((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'step').map((e) => (e.data as { radius: number }).radius);
    expect(steps.length).toBeGreaterThan(2);
    for (const rad of steps) expect(rad).toBeCloseTo(stepRadius('metal', 'walk') * 0.5, 6);
  });
});
