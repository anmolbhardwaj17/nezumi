import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { PropWorld } from '../../systems/props';
import { QUALITY_PRESETS } from '../../render/quality';
import type { BuiltRegion } from '../../world/region';
import { moveCourse } from '../../world/regions/move_course';
import { GUST_STATION } from '../../world/regions/move_course/layout';
import { GUST, Gusts, gustSeek, type GustZone } from '../../systems/gusts';
import { forwardOf, PlayerSystem, rightOf } from './player';
import { setMovePreset } from './moveTuning';
import type { VerbContext } from './verbs';

/**
 * P4-005 wind gusts with the real player, Rapier and input, headless on the Weighty default (GAME.md "Chapter 3 systems":
 * Wind gusts): the ledge safety rule (a still sneaking rat on a 0.1 m ledge is never moved off it), the push on the
 * move_course gust deck, and the wire (a gallop is thrown off, a sneak holds).
 */
beforeAll(async () => {
  await initRapier();
  setMovePreset('weighty');
});

interface Rig {
  player: PlayerSystem;
  input: InputManager;
  tick: (n: number) => void;
  stick: (w: [number, number] | null) => void;
  clock: { t: number };
  thrown: Array<GameEvents['player:gust']>;
  blown: Array<GameEvents['player:blown_off']>;
}

function rig(colliders: readonly ColliderDesc[], at: Vec3Tuple, yaw: number, zones: GustZone[], extra: Partial<VerbContext> = {}): Rig {
  const phys = new PhysicsWorld();
  phys.addStatics(colliders);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const props = new PropWorld(phys, bus, new THREE.Group());
  const gusts = new Gusts(zones);
  const clock = { t: 0 };
  const thrown: Array<GameEvents['player:gust']> = [];
  bus.on('player:gust', (e) => thrown.push(e));
  const blown: Array<GameEvents['player:blown_off']> = [];
  bus.on('player:blown_off', (e) => blown.push(e));
  const ctx: VerbContext = { bus, climbables: [], slides: [], launchers: [], squeezeGaps: [], gnawables: [], interactables: [], props, gust: (f) => gusts.at(f, clock.t), ...extra };
  const player = new PlayerSystem(phys, input, at, yaw, 'haru', ctx);
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
      clock.t += 1 / 60;
    }
  };
  const stick = (w: [number, number] | null): void => {
    if (!w) return input.inject('move', [0, 0]);
    const r = player.rig as unknown as { moveRef: { locked: number | null }; yaw: number };
    if (r.moveRef.locked !== null) r.yaw = r.moveRef.locked;
    const f = forwardOf(r.yaw);
    const rt = rightOf(r.yaw);
    input.inject('move', [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]]);
  };
  return { player, input, tick, stick, clock, thrown, blown };
}

describe('wind gusts and ledge safety (P4-005)', () => {
  // A 0.1 m wide ledge, 2 m long along x, its top at 0.5 m, over a floor; the gust blows straight across it (north).
  const ledge: ColliderDesc[] = [boxFromBounds([-3, -0.2, -3], [3, 0, 3], { tag: 'floor', surface: 'tile' }), boxFromBounds([-1, 0, -0.05], [1, 0.5, 0.05], { tag: 'ledge', surface: 'metal' })];
  const across: GustZone = { id: 'ledge_gust', min: [-1.5, 0.3, -1.5], max: [1.5, 1.5, 1.5], dir: [0, 1] };

  /** Stands on the ledge (sneak held or not), then lives through two whole gusts with the stick let go. */
  const hold = (sneak: boolean): { start: Vec3Tuple; worst: number; low: number; end: Vec3Tuple; pushed: number } => {
    const r = rig(ledge, [0, 0.5, 0], Math.PI / 2, [across]);
    if (sneak) r.input.inject('sneak', true);
    r.tick(40);
    const start = r.player.snapshot().pos;
    // Jump the clock to just before the first warning, then run two warnings and pushes.
    r.clock.t = gustSeek(across, r.clock.t, 'warning') - 0.2;
    let worst = 0;
    let low = Infinity;
    let pushed = 0;
    const end = gustSeek(across, gustSeek(across, r.clock.t + 3.5, 'gust'), 'quiet') + 0.5;
    while (r.clock.t < end) {
      r.tick(1);
      const p = r.player.snapshot();
      worst = Math.max(worst, Math.hypot(p.pos[0] - start[0], p.pos[2] - start[2]));
      low = Math.min(low, p.pos[1]);
      pushed = Math.max(pushed, Math.hypot(p.gustCarry[0], p.gustCarry[1]));
    }
    return { start, worst, low, end: r.player.snapshot().pos, pushed };
  };

  it('never moves a still sneaking rat off a 0.1 m wide ledge (it braces: no push at all)', () => {
    const h = hold(true);
    expect(h.start[1]).toBeCloseTo(0.5, 2);
    expect(h.low).toBeGreaterThan(0.49);
    expect(h.worst).toBeLessThan(0.01);
    expect(h.pushed).toBeLessThan(1e-3);
  });

  it('the push alone never carries a still rat over the ledge edge either (the claws hold at the rim)', () => {
    const h = hold(false);
    expect(h.low).toBeGreaterThan(0.49);
    expect(Math.abs(h.end[2])).toBeLessThan(0.05);
  });

  describe('a typhoon gust (P6-023)', () => {
    const typhoon: GustZone = { id: 'storm', min: [-3, 0, -3], max: [3, 2, 3], dir: [0, 1], typhoon: {} };

    /** Stands on the ledge, walks along it or holds still through one gust. */
    const gust = (sneak: boolean, walk: boolean): Rig => {
      const r = rig(ledge, [0, 0.5, 0], Math.PI / 2, [typhoon]);
      if (sneak) r.input.inject('sneak', true);
      r.tick(40);
      r.clock.t = gustSeek(typhoon, r.clock.t, 'gust') - 0.2;
      const quiet = gustSeek(typhoon, r.clock.t, 'quiet');
      while (r.clock.t < quiet + 1.2) {
        r.stick(walk && r.clock.t < quiet ? [1, 0] : null);
        r.tick(1);
      }
      return r;
    };

    it('blows a rat that does not sneak off a ledge (player:blown_off, down on the floor)', () => {
      for (const walk of [false, true]) {
        const r = gust(false, walk);
        expect(r.blown.map((e) => [e.what, e.zone])).toEqual([['ledge', 'storm']]);
        const p = r.player.snapshot().pos;
        expect(p[1]).toBeLessThan(0.05);
        expect(p[2]).toBeGreaterThan(0.05);
      }
    });

    it('never blows a sneaking rat off, still or walking along the ledge', () => {
      for (const walk of [false, true]) {
        const r = gust(true, walk);
        expect(r.blown).toEqual([]);
        expect(r.player.snapshot().pos[1]).toBeGreaterThan(0.49);
      }
    });

    it('a jump over the rim in a gust is the rat\'s own, not blown off', () => {
      const r = rig(ledge, [0, 0.5, 0], Math.PI / 2, [typhoon]);
      r.tick(40);
      r.clock.t = gustSeek(typhoon, r.clock.t, 'gust') + 0.3;
      r.input.inject('jump', true);
      r.tick(2);
      r.input.inject('jump', false);
      r.tick(80);
      expect(r.blown).toEqual([]);
    });
  });

  describe('on the move_course gust station', () => {
    let built: BuiltRegion;
    beforeAll(async () => {
      built = await moveCourse.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
    });
    afterAll(() => built?.dispose?.());
    const at = (name: string): { pos: Vec3Tuple; yaw: number } => {
      const a = built.anchors[name];
      if (!a || !('pos' in a)) throw new Error(`no anchor ${name}`);
      return { pos: [a.pos.x, a.pos.y, a.pos.z], yaw: a.yaw };
    };

    it('has one gust zone over the deck and the wire, blowing north, and the wire as a balance line', () => {
      expect(built.gusts?.map((z) => z.id)).toEqual(['gust_station']);
      const z = built.gusts?.[0] as GustZone;
      const deck = at('s_gust_deck').pos;
      const wire = at('s_gust_wire').pos;
      for (const p of [deck, wire]) {
        expect(p[0] >= z.min[0] && p[0] <= z.max[0] && p[1] >= z.min[1] && p[1] <= z.max[1] && p[2] >= z.min[2] && p[2] <= z.max[2]).toBe(true);
      }
      expect(z.dir).toEqual([0, 1]);
      const line = built.balanceLines?.find((l) => l.id === 'gust_wire');
      expect(line).toBeDefined();
      const [a, b] = line?.points as [Vec3Tuple, Vec3Tuple];
      expect(b[0] - a[0]).toBeCloseTo(GUST_STATION.wire.x1 - GUST_STATION.wire.x0 + 0.02, 6);
      expect(built.wind).toBeDefined();
    });

    it('a still rat on the deck drifts north at 0.6 m/s in the push (+-0.1)', () => {
      const s = at('s_gust_deck');
      const z = built.gusts?.[0] as GustZone;
      const r = rig(built.colliders, s.pos, s.yaw, [z], { balanceLines: built.balanceLines ?? [] });
      r.tick(40);
      r.clock.t = gustSeek(z, r.clock.t, 'gust');
      r.tick(18);
      const a = r.player.snapshot().pos;
      r.tick(60);
      const b = r.player.snapshot().pos;
      const v = (b[2] - a[2]) / 1.0;
      expect(v).toBeGreaterThan(0.5);
      expect(v).toBeLessThan(0.7);
      expect(Math.abs(b[0] - a[0])).toBeLessThan(0.03);
      expect(b[1]).toBeCloseTo(GUST_STATION.h, 2);
    });

    it('on the wire: a gallop is thrown off in the push, a sneak along it holds', () => {
      const s = at('s_gust_wire');
      const z = built.gusts?.[0] as GustZone;
      const run = (sneak: boolean): { thrown: number; mode: string; y: number; s: number } => {
        const r = rig(built.colliders, s.pos, s.yaw, [z], { balanceLines: built.balanceLines ?? [] });
        // A respawn within 2 cm of a line's top starts on it (the scenarios respawn at s_gust_wire).
        r.player.place(s.pos, s.yaw);
        r.tick(20);
        expect(r.player.snapshot().mode).toBe('balance');
        r.input.inject(sneak ? 'sneak' : 'sprint', true);
        r.stick([1, 0]);
        // The push begins 0.6 s into the run (the gallop is up to speed by then).
        r.clock.t = gustSeek(z, r.clock.t, 'gust') - 0.6;
        r.tick(Math.round((0.6 + 1.6) * 60));
        const p = r.player.snapshot();
        return { thrown: r.thrown.length, mode: p.mode, y: p.pos[1], s: r.player.balanceInfo().s };
      };
      const gallop = run(false);
      expect(gallop.thrown).toBe(1);
      expect(gallop.mode).not.toBe('balance');
      expect(gallop.y).toBeLessThan(0.3);
      const sneak = run(true);
      expect(sneak.thrown).toBe(0);
      expect(sneak.mode).toBe('balance');
      expect(sneak.y).toBeGreaterThan(0.49);
      expect(GUST.push).toBe(0.6);
    });

    it('P6-023: a typhoon over the wire keeps the line rules: a gallop goes (player:blown_off, line), a sneak holds', () => {
      const s = at('s_gust_wire');
      const old = built.gusts?.[0] as GustZone;
      const z: GustZone = { ...old, id: 'wire_storm', typhoon: {} };
      const run = (sneak: boolean): { blown: Rig['blown']; mode: string } => {
        const r = rig(built.colliders, s.pos, s.yaw, [z], { balanceLines: built.balanceLines ?? [] });
        r.player.place(s.pos, s.yaw);
        r.tick(20);
        r.input.inject(sneak ? 'sneak' : 'sprint', true);
        r.stick([1, 0]);
        r.clock.t = gustSeek(z, r.clock.t, 'gust') - 0.6;
        r.tick(Math.round((0.6 + 1.3) * 60));
        return { blown: r.blown, mode: r.player.snapshot().mode };
      };
      const gallop = run(false);
      expect(gallop.blown.map((e) => [e.what, e.line])).toEqual([['line', 'gust_wire']]);
      const sneak = run(true);
      expect(sneak.blown).toEqual([]);
      expect(sneak.mode).toBe('balance');
    });
  });
});
