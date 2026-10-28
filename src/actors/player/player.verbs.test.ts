import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import type { Climbable } from '../../systems/climb';
import type { Gnawable } from '../../systems/gnaw';
import type { HideSpot } from '../../systems/hide';
import type { Interactable } from '../../systems/interact';
import { PropWorld, type PropSpec } from '../../systems/props';
import type { SqueezeGap } from '../../systems/squeeze';
import { PlayerSystem } from './player';
import { MOVE } from './moveTuning';
import { LEDGE } from './ledge';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/**
 * Headless integration of the player verbs: real Rapier, the real input layer (injected actions), the real player
 * system. A small course along +z: floor, a 22 cm crate (ledge), a 60 cm shelf with a climbable face, a door with a gap.
 */
const floor = (): ColliderDesc => boxFromBounds([-1, -0.3, -1], [1, 0, 9], { tag: 'floor', surface: 'tile' });
const crate = (): ColliderDesc => boxFromBounds([-1, 0, 1], [1, 0.22, 1.7], { tag: 'crate', surface: 'cardboard' });
const shelf = (): ColliderDesc => boxFromBounds([-1, 0, 3], [1, 0.6, 3.6], { tag: 'shelf', surface: 'wood' });
const doorLeft = (): ColliderDesc => boxFromBounds([-1, 0, 5], [-0.06, 1, 5.2], { tag: 'door' });
const doorRight = (): ColliderDesc => boxFromBounds([0.06, 0, 5], [1, 1, 5.2], { tag: 'door' });
const lintel = (): ColliderDesc => boxFromBounds([-0.06, 0.09, 5], [0.06, 1, 5.2], { tag: 'door' });

const cloth: Climbable = { id: 'cloth', kind: 'cloth', base: [0, 0, 3], normal: [0, -1], halfWidth: 0.07, height: 0.6 };
const gap: SqueezeGap = { id: 'gap', a: [0, 0, 4.96], b: [0, 0, 5.24], height: 0.09, width: 0.12 };

interface Rig {
  phys: PhysicsWorld;
  input: InputManager;
  bus: EventBus<GameEvents>;
  player: PlayerSystem;
  props: PropWorld;
  events: Array<{ type: string; data: unknown }>;
  tick(n: number): void;
  modes(): string[];
}

function makeRig(opts: { statics?: ColliderDesc[]; start?: [number, number, number]; gnawables?: Gnawable[]; interactables?: Interactable[]; props?: PropSpec[]; hideSpots?: HideSpot[] } = {}): Rig {
  const phys = new PhysicsWorld();
  phys.addStatics(opts.statics ?? [floor()]);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const events: Rig['events'] = [];
  bus.onAny((type, data) => events.push({ type, data }));
  const root = new THREE.Group();
  const props = new PropWorld(phys, bus, root);
  for (const p of opts.props ?? []) props.add(p);
  const ctx: VerbContext = { bus, climbables: [cloth], squeezeGaps: [gap], gnawables: opts.gnawables ?? [], interactables: opts.interactables ?? [], props, hideSpots: opts.hideSpots ?? [] };
  const player = new PlayerSystem(phys, input, opts.start ?? [0, 0, 0], 0, 'haru', ctx);
  const rig: Rig = {
    phys,
    input,
    bus,
    player,
    props,
    events,
    tick(n) {
      for (let i = 0; i < n; i++) {
        input.poll(1 / 60);
        player.preStep(1 / 60);
        phys.step(1 / 60);
        props.step(1 / 60);
        player.postStep(1 / 60);
        input.endStep();
      }
    },
    modes: () => events.filter((e) => e.type === 'player:mode').map((e) => `${(e.data as { to: string }).to}:${(e.data as { reason: string }).reason}`),
  };
  rig.tick(30); // settle on the floor
  return rig;
}

const press = (r: Rig, action: 'jump' | 'interact' | 'squeak'): void => {
  r.input.inject(action, true);
  r.tick(2);
  r.input.inject(action, false);
  r.tick(2); // a release must reach a frame before the next press can register
};

describe('player verbs (headless, real physics)', () => {
  it('jump into a ledge: grab, auto pull up, stand on top', () => {
    const r = makeRig({ statics: [floor(), crate()], start: [0, 0, 0.9] });
    r.input.inject('move', [0, 1]);
    r.tick(20); // walk into the crate face
    press(r, 'jump');
    for (let i = 0; i < 90 && !r.modes().includes('ground:mantle_done'); i++) r.tick(1);
    r.input.inject('move', [0, 0]);
    r.tick(30);
    expect(r.modes()).toEqual(expect.arrayContaining(['air:jump', 'hang:grab_ledge', 'mantle:pull_up', 'ground:mantle_done']));
    const s = r.player.snapshot();
    expect(s.mode).toBe('ground');
    expect(s.pos[1]).toBeCloseTo(0.22, 2);
    expect(s.pos[2]).toBeGreaterThan(1.0);
  });

  // P2-109: hang, shimmy, drop and kick back off the 22 cm crate (a narrow one for the edge end).
  const hangOn = (statics: ColliderDesc[]): Rig => {
    const r = makeRig({ statics: [floor(), ...statics], start: [0, 0, 0.9] });
    r.input.inject('move', [0, 1]);
    r.tick(20);
    press(r, 'jump');
    for (let i = 0; i < 60 && r.player.snapshot().mode !== 'hang'; i++) r.tick(1);
    r.input.inject('move', [0, 0]);
    r.tick(15); // the catch eases the feet into the hang
    expect(r.player.snapshot().mode).toBe('hang');
    return r;
  };

  it('P2-109: a pull up lands the feet LEDGE.pullForward in from the face, nearer on a shallow top', () => {
    const land = (statics: ColliderDesc[]): [number, number, number] => {
      const r = hangOn(statics);
      press(r, 'jump');
      for (let i = 0; i < 60 && !r.modes().includes('ground:mantle_done'); i++) r.tick(1);
      r.tick(30);
      const s = r.player.snapshot();
      expect(s.mode).toBe('ground');
      return s.pos;
    };
    const deep = land([crate()]);
    expect(deep[1]).toBeCloseTo(0.22, 2);
    expect(deep[2] - 1).toBeGreaterThan(LEDGE.pullForward - 0.01);
    expect(deep[2] - 1).toBeLessThan(LEDGE.pullForward + 0.01);
    // A 10 cm board: the far spot has no top under it, so the feet land nearer the edge, still on the board.
    const board = land([boxFromBounds([-1, 0, 1], [1, 0.22, 1.1], { tag: 'board', surface: 'wood' })]);
    expect(board[1]).toBeCloseTo(0.22, 2);
    expect(board[2] - 1).toBeGreaterThanOrEqual(LEDGE.pullMin - 0.005);
    expect(board[2] - 1).toBeLessThan(0.1);
  });

  it('P2-151: a respawn poses bit for bit the same whatever the rat did before', () => {
    const r = makeRig({ start: [0, 0, 0.5] });
    const frames = (n: number, out: string[]): void => {
      for (let i = 0; i < n; i++) {
        r.tick(1);
        r.player.sync(1, 1 / 60);
        const b = r.player.model.poseBounds();
        out.push(JSON.stringify([b.tailTip, b.top, b.eyeY, r.player.rig.last.position.toArray(), r.player.rig.last.fov]));
      }
    };
    const run = (): string[] => {
      const out: string[] = [];
      r.player.place([0, 0, 0.5], 0);
      frames(30, out);
      r.input.inject('sprint', true);
      r.input.inject('move', [0, 1]);
      frames(50, out);
      r.input.inject('sprint', false);
      r.input.inject('move', [0, 0]);
      frames(40, out);
      return out;
    };
    const a = run();
    r.tick(17); // a different time on the sim clock before the next respawn
    const b = run();
    expect(b).toEqual(a);
  });

  it('hanging: sideways shimmies along the edge at MOVE.ledge.shimmy, back alone holds, sneak lets go', () => {
    const r = hangOn([crate()]);
    const p0 = r.player.snapshot().pos;
    expect(p0[1]).toBeCloseTo(0.22, 2); // the feet hang at the top, like a climb that reached it
    r.input.inject('move', [1, 0]);
    r.tick(30);
    const p1 = r.player.snapshot().pos;
    expect(r.player.snapshot().mode).toBe('hang');
    // Stick right is the rat's right (-x facing +z): 0.5 s at 0.3 m/s, the first step reads the stick.
    expect(p0[0] - p1[0]).toBeGreaterThan(MOVE.ledge.shimmy * 0.45);
    expect(p0[0] - p1[0]).toBeLessThan(MOVE.ledge.shimmy * 0.52);
    expect(Math.abs(p1[2] - p0[2])).toBeLessThan(0.002);
    r.input.inject('move', [0, -1]);
    r.tick(30);
    expect(r.player.snapshot().mode).toBe('hang');
    r.input.inject('move', [0, 0]);
    r.input.inject('sneak', true);
    r.tick(2);
    r.input.inject('sneak', false);
    expect(r.modes()).toContain('air:let_go');
    r.tick(40);
    expect(r.player.snapshot().mode).toBe('ground');
    expect(r.player.snapshot().pos[1]).toBeLessThan(0.01);
  });

  it('hanging: the shimmy stops where the edge ends', () => {
    const r = hangOn([boxFromBounds([-0.2, 0, 1], [0.2, 0.22, 1.7], { tag: 'crate' })]);
    r.input.inject('move', [1, 0]);
    r.tick(120);
    const p = r.player.snapshot().pos;
    expect(r.player.snapshot().mode).toBe('hang');
    expect(p[0]).toBeGreaterThan(-0.2 + 0.04);
    expect(p[0]).toBeLessThan(-0.2 + 0.06);
  });

  it('hanging: a jump with the stick held away kicks back off the wall; a plain jump pulls up', () => {
    const r = hangOn([crate()]);
    r.input.inject('move', [0, -1]);
    r.tick(2);
    press(r, 'jump');
    expect(r.modes()).toContain('air:hang_jump');
    const s = r.player.snapshot();
    expect(Math.abs(s.yaw - Math.PI) % (Math.PI * 2)).toBeLessThan(0.01); // turned away from the wall
    let top = 0;
    for (let i = 0; i < 60 && r.player.snapshot().mode !== 'ground'; i++) {
      r.tick(1);
      top = Math.max(top, r.player.snapshot().pos[1]);
    }
    expect(r.player.snapshot().mode).toBe('ground');
    expect(top).toBeGreaterThan(0.22 + 0.08);
    expect(r.player.snapshot().pos[2]).toBeLessThan(1 - 0.3);
    const p = hangOn([crate()]);
    press(p, 'jump');
    expect(p.modes()).toContain('mantle:pull_up');
  });

  it('a 6 cm hop is just a jump (no grab)', () => {
    const r = makeRig({ statics: [floor(), boxFromBounds([-1, 0, 1], [1, 0.06, 1.2])], start: [0, 0, 0] });
    r.input.inject('sprint', true);
    r.input.inject('move', [0, 1]);
    // Run up to the take off point (any preset's speed up: Weighty's is slower since P2-102).
    for (let i = 0; i < 120 && r.player.snapshot().pos[2] < 0.75; i++) r.tick(1);
    press(r, 'jump');
    r.tick(60);
    expect(r.modes()).not.toContain('hang:grab_ledge');
    expect(r.player.snapshot().pos[2]).toBeGreaterThan(1.25);
  });

  it('climbs a tagged surface, mantles over the top and stands on the shelf', () => {
    const r = makeRig({ statics: [floor(), shelf()], start: [0, 0, 2.9] });
    r.input.inject('move', [0, 1]);
    for (let i = 0; i < 400 && !r.modes().includes('ground:mantle_done'); i++) r.tick(1);
    const m = r.modes();
    expect(m).toEqual(expect.arrayContaining(['climb:climb_start', 'mantle:climb_top', 'ground:mantle_done']));
    r.input.inject('move', [0, 0]);
    r.tick(20);
    const s = r.player.snapshot();
    expect(s.mode).toBe('ground');
    expect(s.pos[1]).toBeCloseTo(0.6, 2);
    expect(s.pos[2]).toBeGreaterThan(3.0);
  });

  it('jumping off the wall while climbing lets go', () => {
    const r = makeRig({ statics: [floor(), shelf()], start: [0, 0, 2.9] });
    r.input.inject('move', [0, 1]);
    r.tick(60);
    expect(r.player.snapshot().mode).toBe('climb');
    press(r, 'jump');
    r.tick(5);
    expect(r.modes()).toContain('air:climb_jump');
  });

  it('does not climb untagged walls', () => {
    const r = makeRig({ statics: [floor(), boxFromBounds([-1, 0, 3], [1, 0.6, 3.6])], start: [0.5, 0, 2.9] });
    r.input.inject('move', [0, 1]);
    r.tick(60);
    expect(r.player.snapshot().mode).toBe('ground');
  });

  it('squeezes through a gap, flattened, and is refused when carrying a bulky item', () => {
    const matchbox: PropSpec = {
      id: 'matchbox',
      shape: 'box',
      half: [0.025, 0.0075, 0.0175],
      pos: [0, 0.0075, 4.5],
      mass: 0.02,
      mesh: new THREE.Group(),
      carry: { bulky: true },
    };
    const r = makeRig({ statics: [floor(), doorLeft(), doorRight(), lintel()], start: [0, 0, 4.4], props: [matchbox] });
    // Pick up the bulky box, then push into the gap: refused.
    press(r, 'interact');
    expect(r.player.snapshot().carrying).toBe('matchbox');
    r.input.inject('move', [0, 1]);
    r.tick(60);
    expect(r.events.some((e) => e.type === 'player:blocked' && (e.data as { reason: string }).reason === 'bulky')).toBe(true);
    expect(r.player.snapshot().mode).toBe('ground');
    expect(r.player.snapshot().pos[2]).toBeLessThan(5.0);
    // Drop it behind (turn around), then squeeze.
    r.input.inject('move', [0, 0]);
    press(r, 'interact');
    expect(r.player.snapshot().carrying).toBeNull();
    r.input.inject('move', [0, 1]);
    r.tick(20);
    expect(r.player.snapshot().mode).toBe('squeeze');
    r.tick(240);
    expect(r.player.snapshot().mode).toBe('ground');
    expect(r.player.snapshot().pos[2]).toBeGreaterThan(5.2);
  });

  it('gnaws a rope: noise pulses, progress events, onDone once, and not with a full mouth', () => {
    let done = 0;
    const rope: Gnawable = { id: 'rope', kind: 'rope', pos: [0, 0.05, 0.1], time: 1, onDone: () => done++ };
    const r = makeRig({ gnawables: [rope], start: [0, 0, 0] });
    r.input.inject('gnaw', true);
    r.tick(20);
    expect(r.player.snapshot().mode).toBe('gnaw');
    r.tick(80);
    r.input.inject('gnaw', false);
    r.tick(5);
    expect(done).toBe(1);
    expect(r.events.filter((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'gnaw').length).toBeGreaterThanOrEqual(2);
    expect(r.events.some((e) => e.type === 'gnaw:done')).toBe(true);
    expect(r.player.snapshot().mode).toBe('ground');
    expect(r.player.gnawAmounts()['rope']).toBe(1);
  });

  it('carries, drops and delivers; interact focus is announced', () => {
    const capsule: PropSpec = { id: 'capsule', shape: 'box', half: [0.0165, 0.0055, 0.0055], pos: [0, 0.0055, 0.1], mass: 0.015, mesh: new THREE.Group(), carry: { bulky: false } };
    let used = 0;
    const spot: Interactable = { id: 'spot', kind: 'deliver', pos: [0, 0, 0.8], radius: 0.2, prompt: 'Deliver', acceptsCarry: true, use: () => used++ };
    const r = makeRig({ props: [capsule], interactables: [spot], start: [0, 0, 0] });
    expect(r.player.snapshot().focus).toBe('capsule');
    press(r, 'interact');
    expect(r.player.snapshot().carrying).toBe('capsule');
    r.tick(5);
    expect(r.player.snapshot().carrying).toBe('capsule');
    // Walk to the delivery spot with the capsule in the mouth: the carry gait shows and speed is reduced.
    r.input.inject('move', [0, 1]);
    r.tick(30);
    // Half a second at the carry speed (x0.8 of the 1.1 m/s walk), not the walk.
    expect(r.player.snapshot().pos[2]).toBeLessThan(MOVE.speed.walk * MOVE.carryMul * 0.5 + 0.02);
    r.input.inject('move', [0, 0]);
    r.tick(60);
    // Drop it with nothing in reach would put it down; here the spot is in reach so it is delivered.
    // Walk on until the spot is close, release and let the slide settle (Weighty slides about 0.1 m from a walk).
    r.input.inject('move', [0, 1]);
    for (let i = 0; i < 120 && r.player.snapshot().pos[2] < 0.55; i++) r.tick(1);
    r.input.inject('move', [0, 0]);
    r.tick(30);
    expect(r.player.snapshot().focus).toBe('spot');
    press(r, 'interact');
    expect(r.events.some((e) => e.type === 'item:deliver')).toBe(true);
    expect(used).toBe(1);
    expect(r.player.snapshot().carrying).toBeNull();
  });

  // P4-072: sprint with something in the mouth is the gallop (never the carry trot sped up); walking with it is the carry
  // trot; out of stamina the rat trots with the tired look, and the gallop holds until the speed is down to a walk.
  it('P4-072: a carried sprint gallops, a carried walk trots, out of stamina is a tired trot', () => {
    // A long open floor south of the course (the cloth climbable at z 3 is never reached).
    const capsule: PropSpec = { id: 'capsule', shape: 'box', half: [0.0165, 0.0055, 0.0055], pos: [0, 0.0055, -19.9], mass: 0.015, mesh: new THREE.Group(), carry: { bulky: false } };
    const r = makeRig({ statics: [boxFromBounds([-2, -0.3, -21], [2, 0, -1], { tag: 'floor', surface: 'tile' })], props: [capsule], start: [0, 0, -20] });
    press(r, 'interact');
    expect(r.player.snapshot().carrying).toBe('capsule');
    const states = new Set<string>();
    const frame = (): string => {
      r.tick(1);
      r.player.sync(1, 1 / 60);
      return r.player.animator.state;
    };
    r.input.inject('move', [0, 1]);
    for (let i = 0; i < 6; i++) frame();
    for (let i = 0; i < 30; i++) states.add(frame());
    expect([...states]).toEqual(['carry']);
    r.input.inject('sprint', true);
    states.clear();
    for (let i = 0; i < 12; i++) frame();
    for (let i = 0; i < 40; i++) states.add(frame());
    expect([...states]).toEqual(['run']);
    expect(r.player.snapshot().carrying).toBe('capsule');
    // Let go of sprint: the gallop slows and holds until the speed is near the carry walk, then the carry trot.
    r.input.inject('sprint', false);
    const seen: Array<[string, number]> = [];
    for (let i = 0; i < 90; i++) seen.push([frame(), r.player.snapshot().speed]);
    const first = seen.findIndex(([st]) => st === 'carry');
    expect(first).toBeGreaterThan(0);
    expect((seen[first - 1] as [string, number])[0]).toBe('run');
    expect((seen[first] as [string, number])[1]).toBeLessThan(1.2);
    expect(seen.slice(first).every(([st]) => st === 'carry')).toBe(true);
    press(r, 'interact');
    expect(r.player.snapshot().carrying).toBeNull();
    // Out of stamina with sprint held: a walk (the trot), never a gallop at a trot's speed or a trot at a gallop's.
    r.player.stamina.value = 0.05;
    r.input.inject('sprint', true);
    r.input.inject('move', [0, 1]);
    for (let i = 0; i < 150; i++) frame();
    expect(r.player.snapshot().exhausted).toBe(true);
    expect(r.player.animator.state).toBe('walk');
    expect(r.player.snapshot().speed).toBeLessThan(1.15);
    r.input.inject('sprint', false);
    r.input.inject('move', [0, 0]);
  });

  it('drops a carried item when interact is pressed with nothing in reach', () => {
    const capsule: PropSpec = { id: 'capsule', shape: 'box', half: [0.0165, 0.0055, 0.0055], pos: [0, 0.0055, 0.1], mass: 0.015, mesh: new THREE.Group(), carry: {} };
    const r = makeRig({ props: [capsule] });
    press(r, 'interact');
    expect(r.player.snapshot().carrying).toBe('capsule');
    press(r, 'interact');
    r.tick(30);
    expect(r.player.snapshot().carrying).toBeNull();
    expect(r.events.some((e) => e.type === 'item:drop')).toBe(true);
    const p = r.props.get('capsule');
    expect(p?.carried).toBe(false);
    expect(p?.body.translation().y).toBeLessThan(0.03);
  });

  it('squeak is a lure noise with a cooldown, and is refused with a full mouth', () => {
    const r = makeRig();
    press(r, 'squeak');
    const first = r.events.filter((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'squeak');
    expect(first).toHaveLength(1);
    expect((first[0]?.data as { lure?: boolean }).lure).toBe(true);
    press(r, 'squeak');
    expect(r.events.filter((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'squeak')).toHaveLength(1);
    expect(r.events.some((e) => e.type === 'player:blocked' && (e.data as { reason: string }).reason === 'cooldown')).toBe(true);
    r.tick(120);
    press(r, 'squeak');
    expect(r.events.filter((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'squeak')).toHaveLength(2);
  });

  it('sprint drains stamina until exhausted, then falls back to walking speed', () => {
    // Off the rig's cloth line (x 0, z 3): a sprint straight through the wall-less strip starts a climb whenever a step
    // lands in its reach band, which depends on the exact start height (P2-155 primed the floor queries).
    const r = makeRig({ statics: [{ ...floor(), half: [20, 0.15, 20], pos: [0, -0.15, 0] } as ColliderDesc], start: [1, 0, 0] });
    r.input.inject('sprint', true);
    r.input.inject('move', [0, 1]);
    r.tick(60);
    expect(r.player.snapshot().stamina).toBeLessThan(0.85);
    const before = r.player.snapshot().pos[2];
    r.tick(60);
    const sprintSpeed = r.player.snapshot().pos[2] - before;
    expect(sprintSpeed).toBeGreaterThan(MOVE.speed.sprint * 0.95);
    r.tick(300);
    expect(r.player.snapshot().exhausted).toBe(true);
    const b2 = r.player.snapshot().pos[2];
    r.tick(60);
    expect(r.player.snapshot().pos[2] - b2).toBeLessThan(MOVE.speed.walk * 1.05);
  });

  it('footsteps follow the surface: cardboard is quieter than tile, sneak quieter than walk', () => {
    const radii = (statics: ColliderDesc[], sneak: boolean): number => {
      const r = makeRig({ statics, start: [0, 0, 0] });
      r.input.inject('sneak', sneak);
      r.input.inject('move', [0, 1]);
      r.tick(60);
      const steps = r.events.filter((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'step').map((e) => (e.data as { radius: number }).radius);
      expect(steps.length).toBeGreaterThan(0);
      return steps.reduce((a, b) => a + b, 0) / steps.length;
    };
    const tile = radii([floor()], false);
    const card = radii([boxFromBounds([-1, -0.3, -1], [1, 0, 9], { surface: 'cardboard' })], false);
    const sneak = radii([floor()], true);
    expect(card).toBeLessThan(tile * 0.5);
    expect(sneak).toBeLessThan(tile * 0.5);
  });

  it('a can nudged and shoved along the floor makes no knock (P2-038: only an impact counts)', () => {
    const can: PropSpec = { id: 'can', shape: 'cylinder', half: [0.03, 0.04, 0.03], pos: [0, 0.042, 1.45], mass: 0.05, mesh: new THREE.Group() };
    const r = makeRig({ statics: [floor()], start: [0, 0, 1.2], props: [can] });
    r.tick(20);
    r.input.inject('move', [0, 1]);
    r.tick(150);
    expect(r.props.get('can')?.body.translation().z).toBeGreaterThan(1.6);
    expect(r.events.filter((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'knock')).toHaveLength(0);
  });

  it('a pushed can that falls off a ledge makes a knock noise', () => {
    const can: PropSpec = { id: 'can', shape: 'cylinder', half: [0.03, 0.04, 0.03], pos: [0, 0.22 + 0.042, 1.45], mass: 0.05, mesh: new THREE.Group() };
    const r = makeRig({ statics: [floor(), crate()], start: [0, 0.22, 1.2], props: [can] });
    r.player.controller.setFeet(0, 0.22, 1.2);
    r.tick(20);
    r.input.inject('move', [0, 1]);
    r.tick(120);
    const knock = r.events.find((e) => e.type === 'noise:emit' && (e.data as { kind: string }).kind === 'knock');
    expect(knock).toBeDefined();
    expect((knock?.data as { radius: number }).radius).toBeGreaterThan(1.5);
    expect(r.props.get('can')?.body.translation().y).toBeLessThan(0.1);
  });
});

describe('hide verb (headless, real physics)', () => {
  const spot: HideSpot = { id: 'tent', kind: 'cloth', pos: [0, 0, 0.5], radius: 0.16 };
  const hideRig = (): Rig => makeRig({ hideSpots: [spot], start: [0, 0, 0.3] });
  const hide = (r: Rig): void => {
    expect(r.player.snapshot().focus).toBe('hide:tent');
    press(r, 'interact');
    r.tick(30);
  };

  it('shows the Hide prompt next to a spot, tucks in on interact, and the guards see hidden', () => {
    const r = hideRig();
    const prompt = r.events.find((e) => e.type === 'interact:focus' && (e.data as { id: string | null }).id === 'hide:tent');
    expect((prompt?.data as { prompt: string }).prompt).toBe('Hide');
    hide(r);
    const s = r.player.snapshot();
    expect(s.mode).toBe('hide');
    expect(s.hidden).toBe(true);
    expect(s.hideSpot).toBe('tent');
    // slid to the middle of the spot
    expect(Math.hypot(s.pos[0] - spot.pos[0], s.pos[2] - spot.pos[2])).toBeLessThan(0.03);
    expect(r.events.some((e) => e.type === 'player:hide' && (e.data as { hidden: boolean }).hidden)).toBe(true);
    expect(r.modes()).toContain('hide:hide_in');
    // Tucked in, the same spot offers to let the rat out: "Leave", not "Hide".
    r.tick(30);
    const last = [...r.events].reverse().find((e) => e.type === 'interact:focus' && (e.data as { id: string | null }).id === 'hide:tent');
    expect((last?.data as { prompt: string }).prompt).toBe('Leave');
  });

  it('stays put in the middle of the spot while hidden (no drift)', () => {
    const r = hideRig();
    hide(r);
    const a = r.player.snapshot().pos;
    r.tick(240);
    const b = r.player.snapshot().pos;
    expect(Math.hypot(b[0] - a[0], b[2] - a[2])).toBeLessThan(0.002);
    expect(r.player.snapshot().hidden).toBe(true);
  });

  it('is not hidden just for standing in a spot', () => {
    const r = makeRig({ hideSpots: [spot], start: [0, 0, 0.5] });
    r.tick(20);
    expect(r.player.snapshot().hidden).toBe(false);
  });

  it('stays hidden while still, leaves when the rat moves, and goes back to walking', () => {
    const r = hideRig();
    hide(r);
    r.tick(60);
    expect(r.player.snapshot().hidden).toBe(true);
    r.input.inject('move', [1, 0]);
    r.tick(3);
    r.input.inject('move', [0, 0]);
    const s = r.player.snapshot();
    expect(s.hidden).toBe(false);
    expect(s.mode).toBe('ground');
    expect(r.modes()).toContain('ground:hide_out');
    expect(r.events.some((e) => e.type === 'player:hide' && !(e.data as { hidden: boolean }).hidden)).toBe(true);
  });

  it('every action leaves too: jump, interact, squeak', () => {
    for (const action of ['jump', 'interact', 'squeak'] as const) {
      const r = hideRig();
      hide(r);
      expect(r.player.snapshot().hidden).toBe(true);
      press(r, action);
      expect(r.player.snapshot().hidden, action).toBe(false);
    }
  });

  it('leaving with interact does not tuck in again', () => {
    const r = hideRig();
    hide(r);
    press(r, 'interact');
    r.tick(20);
    expect(r.player.snapshot().hidden).toBe(false);
    expect(r.modes().filter((m) => m === 'hide:hide_in')).toHaveLength(1);
  });

  it('a move key held while pressing Hide does not throw the rat straight out', () => {
    const r = hideRig();
    r.input.inject('move', [0, 1]);
    r.tick(1);
    r.input.inject('interact', true);
    r.tick(2);
    r.input.inject('interact', false);
    r.tick(40); // key still held
    expect(r.player.snapshot().hidden).toBe(true);
    r.input.inject('move', [0, 0]);
    r.tick(5);
    expect(r.player.snapshot().hidden).toBe(true);
    r.input.inject('move', [0, 1]);
    r.tick(3);
    expect(r.player.snapshot().hidden).toBe(false);
  });

  it('a bulky carry cannot be tucked in with, a small one can', () => {
    for (const bulky of [true, false]) {
      const box: PropSpec = { id: 'box', shape: 'box', half: [0.02, 0.01, 0.02], pos: [0, 0.01, 0.2], mass: 0.02, mesh: new THREE.Group(), carry: { bulky } };
      const r = makeRig({ hideSpots: [{ ...spot, pos: [0, 0, 0.3] }], props: [box], start: [0, 0, 0.1] });
      expect(r.player.snapshot().focus).toBe('box');
      press(r, 'interact');
      expect(r.player.snapshot().carrying).toBe('box');
      r.input.inject('move', [0, 1]);
      r.tick(8);
      r.input.inject('move', [0, 0]);
      r.tick(10);
      expect(r.player.snapshot().focus, `bulky ${bulky}`).toBe('hide:tent');
      press(r, 'interact');
      r.tick(20);
      expect(r.player.snapshot().hidden, `bulky ${bulky}`).toBe(!bulky);
    }
  });
});

describe('rat proportions (P2-071, VERIFY.md rubric 15)', () => {
  /** Every ancestor scale from the skinned mesh up to the player object must be uniform: squeeze and hide are poses, never a squash. */
  const expectUniform = (r: Rig, label: string): void => {
    r.player.sync(1, 1 / 60);
    const s = new THREE.Vector3();
    r.player.object.updateMatrixWorld(true);
    r.player.model.mesh.getWorldScale(s);
    expect(Math.abs(s.x - s.y), `${label} ${s.toArray()}`).toBeLessThan(1e-6);
    expect(Math.abs(s.y - s.z), `${label} ${s.toArray()}`).toBeLessThan(1e-6);
    for (let o: THREE.Object3D | null = r.player.model.mesh; o; o = o.parent) {
      expect(Math.abs(o.scale.x - o.scale.y) + Math.abs(o.scale.y - o.scale.z), `${label} ${o.name || o.type}`).toBeLessThan(1e-6);
    }
  };

  it('keeps the rat scale uniform in walk, squeeze, hide, climb and air', () => {
    const seen = new Set<string>();
    // Walk, then squeeze through the door gap.
    const sq = makeRig({ statics: [floor(), doorLeft(), doorRight(), lintel()], start: [0, 0, 4.4] });
    sq.input.inject('move', [0, 1]);
    for (let i = 0; i < 400 && sq.player.snapshot().pos[2] < 5.3; i++) {
      sq.tick(1);
      seen.add(sq.player.snapshot().mode);
      expectUniform(sq, `squeeze run ${sq.player.snapshot().mode}`);
    }
    // Climb the cloth up onto the shelf (climb, mantle), with a jump first for the air mode.
    const cl = makeRig({ statics: [floor(), shelf()], start: [0, 0, 2.6] });
    press(cl, 'jump');
    for (let i = 0; i < 10; i++) {
      cl.tick(1);
      seen.add(cl.player.snapshot().mode);
      expectUniform(cl, `air ${cl.player.snapshot().mode}`);
    }
    cl.input.inject('move', [0, 1]);
    for (let i = 0; i < 400 && !cl.modes().includes('ground:mantle_done'); i++) {
      cl.tick(1);
      seen.add(cl.player.snapshot().mode);
      expectUniform(cl, `climb ${cl.player.snapshot().mode}`);
    }
    // Hide in a spot.
    const hd = makeRig({ hideSpots: [{ id: 'tent', kind: 'cloth', pos: [0, 0, 0.5], radius: 0.16 }], start: [0, 0, 0.3] });
    press(hd, 'interact');
    for (let i = 0; i < 60; i++) {
      hd.tick(1);
      seen.add(hd.player.snapshot().mode);
      expectUniform(hd, `hide ${hd.player.snapshot().mode}`);
    }
    for (const m of ['ground', 'squeeze', 'hide', 'climb', 'air']) expect([...seen], m).toContain(m);
  });

  it('shrinks the collider while squeezing or hiding and restores it after', () => {
    const r = makeRig({ statics: [floor(), doorLeft(), doorRight(), lintel()], start: [0, 0, 4.4] });
    const height = (): number => {
      const c = r.player.controller.collider;
      return 2 * (c.halfHeight() + c.radius());
    };
    const full = height();
    r.input.inject('move', [0, 1]);
    for (let i = 0; i < 200 && r.player.snapshot().mode !== 'squeeze'; i++) r.tick(1);
    expect(r.player.snapshot().mode).toBe('squeeze');
    expect(height()).toBeLessThan(full - 0.02);
    for (let i = 0; i < 400 && r.player.snapshot().mode === 'squeeze'; i++) r.tick(1);
    r.tick(5);
    expect(height()).toBeCloseTo(full, 5);
  });
});
