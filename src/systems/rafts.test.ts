import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../core/events';
import { carryFeet, newRaftState, onRaft, RAFT, raftPose, stepRaft, toLocal, toWorld, type RaftSpec } from './rafts';
import { CURRENT, currentHum, currentZone, inCurrent, netAgainst, stepFlowEnter, strokeNoiseMul, waterZonesOf, type FlowSpec } from './currents';
import { sampleWater, stepCarry } from './water';
import { stepSwimVel } from '../actors/player/swim';

const DT = 1 / 60;
const SURF = -0.06;
const raft = (o: Partial<RaftSpec> = {}): RaftSpec => ({ id: 'r1', kind: 'crate_lid', a: [0, 0], b: [1.2, 0], surface: SURF, half: [0.3, 0.225], ...o });

describe('currents (P5-005, pure)', () => {
  const slow: FlowSpec = { id: 'slow', min: [-3, -1], max: [0, 1], floorY: -0.35, surface: SURF, dir: [2, 0], speed: 0.4 };
  const fast: FlowSpec = { id: 'fast', min: [0, -1], max: [3, 1], floorY: -0.35, surface: SURF, dir: [1, 0], speed: 0.8 };

  it('a flow is a current water zone: box, unit direction, speed clamped to 0.25 to 0.9', () => {
    const z = currentZone(slow);
    expect(z).toMatchObject({ id: 'slow', current: true, strength: 0.4, floorY: -0.35, dir: [1, 0] });
    expect(z.depth).toBeCloseTo(0.29, 6);
    expect(currentZone({ ...slow, speed: 2 }).strength).toBe(CURRENT.maxSpeed);
    expect(currentZone({ ...slow, speed: 0.1 }).strength).toBe(CURRENT.minSpeed);
    expect(waterZonesOf([], [slow, fast]).map((w) => w.id)).toEqual(['slow', 'fast']);
  });

  it('pushes along the flow: the water sample in a current flows at its speed, and a still swimmer catches it up', () => {
    const zones = waterZonesOf([], [slow, fast]);
    const s = sampleWater(zones, [-1, SURF - 0.05, 0]);
    expect(s?.zone.id).toBe('slow');
    expect(s?.flow[0]).toBeCloseTo(0.4, 6);
    expect(inCurrent(s)).toBe(true);
    expect(strokeNoiseMul(s)).toBe(0.5);
    expect(strokeNoiseMul(null)).toBe(1);
    let carry: [number, number] = [0, 0];
    for (let i = 0; i < 120; i++) carry = stepCarry(carry, s?.flow ?? null, DT);
    expect(carry[0]).toBeGreaterThan(0.399);
  });

  it('net speed against a current is the swim speed minus the flow (0.55 vs 0.4 forward, vs 0.8 back, sprint 0.8 vs 0.8 holds)', () => {
    const settle = (swim: number, flow: number): number => {
      let vel: [number, number] = [0, 0];
      let carry: [number, number] = [0, 0];
      for (let i = 0; i < 240; i++) {
        vel = stepSwimVel(vel, [-swim, 0], DT);
        carry = stepCarry(carry, [flow, 0], DT);
      }
      return -(vel[0] + carry[0]);
    };
    expect(settle(0.55, 0.4)).toBeCloseTo(netAgainst(0.55, 0.4), 3);
    expect(settle(0.55, 0.4)).toBeGreaterThan(0.14);
    expect(settle(0.55, 0.8)).toBeLessThan(0);
    expect(Math.abs(settle(0.8, 0.8))).toBeLessThan(1e-3);
  });

  it('the hum rises with the speed; flow:enter fires once when a swimmer comes into a current', () => {
    expect(currentHum(fast).gain).toBeGreaterThan(currentHum(slow).gain);
    expect(currentHum(fast).id).toBe('sfx_current_rush_loop');
    const zones = waterZonesOf([], [slow, fast]);
    const at = (x: number) => sampleWater(zones, [x, SURF - 0.05, 0]);
    let prev: string | null = null;
    const entered: string[] = [];
    for (const [x, swim] of [[-1, false], [-1, true], [-0.5, true], [0.5, true], [0.6, true]] as Array<[number, boolean]>) {
      const r = stepFlowEnter(prev, at(x), swim);
      prev = r.now;
      if (r.entered) entered.push(r.entered.id);
    }
    expect(entered).toEqual(['slow', 'fast']);
  });
});

describe('rafts (P5-005, pure)', () => {
  it('drifts between its ends at 0.6 of the current, pausing at each end, and back', () => {
    const r = raft();
    const st = newRaftState(r);
    expect(raftPose(r, st).x).toBeCloseTo(0, 6);
    // The opening pause, then 1 s at 0.6 x 0.4 = 0.24 m/s.
    for (let i = 0; i < Math.round(RAFT.dwell / DT); i++) stepRaft(r, st, DT, 0.4, false);
    const s0 = st.s;
    for (let i = 0; i < 60; i++) stepRaft(r, st, DT, 0.4, false);
    expect(st.s - s0).toBeCloseTo(0.24, 3);
    for (let i = 0; i < 60 * 10; i++) stepRaft(r, st, DT, 0.4, false);
    expect(st.dir).toBe(-1);
    expect(st.s).toBeLessThan(1.2);
  });

  it('bobs 0.03 m round its rest height (the deck 0.06 m over the water)', () => {
    const r = raft();
    const st = newRaftState(r);
    let lo = 9;
    let hi = -9;
    for (let i = 0; i < 60 * 5; i++) {
      stepRaft(r, st, DT, 0.4, false);
      const t = raftPose(r, st).top;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
    expect(hi - SURF - RAFT.freeboard).toBeCloseTo(RAFT.bob, 3);
    expect(SURF + RAFT.freeboard - lo).toBeCloseTo(RAFT.bob, 3);
  });

  it('local and world frames round trip', () => {
    const p = { x: 1, z: -2, yaw: 0.7, top: 0 };
    const [x, z] = toWorld(p, 0.2, -0.1);
    const [lx, lz] = toLocal(p, x, z);
    expect(lx).toBeCloseTo(0.2, 9);
    expect(lz).toBeCloseTo(-0.1, 9);
  });

  it('carries a rat standing on it and keeps him on it while it turns (sway and the turn at the end of its path)', () => {
    const r = raft({ b: [0.6, 1.0] });
    const st = newRaftState(r);
    let pose = raftPose(r, st);
    // The rat stands 0.2 m off the centre toward one corner.
    const [fx, fz] = toWorld(pose, 0.2, 0.12);
    let feet: Vec3Tuple = [fx, pose.top, fz];
    const local0 = toLocal(pose, feet[0], feet[2]);
    let maxErr = 0;
    let turned = 0;
    let flipped = false;
    for (let i = 0; i < 60 * 14; i++) {
      expect(onRaft(r, pose, feet)).toBe(true);
      const before = pose;
      stepRaft(r, st, DT, 0.4, true);
      pose = raftPose(r, st);
      feet = carryFeet(before, pose, feet);
      turned = Math.max(turned, Math.abs(pose.yaw - raftPose(r, { ...st, hold: true }).yaw));
      if (st.dir === -1) flipped = true;
      const l = toLocal(pose, feet[0], feet[2]);
      maxErr = Math.max(maxErr, Math.hypot(l[0] - local0[0], l[1] - local0[1]), Math.abs(feet[1] - pose.top));
    }
    expect(turned).toBeGreaterThan(0.08);
    expect(maxErr).toBeLessThan(1e-6);
    expect(flipped).toBe(true);
  });

  it('feet off the deck, or above it in a jump, are not on it', () => {
    const r = raft();
    const p = raftPose(r, newRaftState(r));
    expect(onRaft(r, p, [0.5, p.top, 0])).toBe(false);
    expect(onRaft(r, p, [0, p.top + 0.08, 0])).toBe(false);
    expect(onRaft(r, p, [0.29, p.top + 0.01, 0.2])).toBe(true);
  });

  it('a sinking raft: 2.5 s of weight, then 0.3 m down over 1.5 s, back up 4 s after the rat leaves', () => {
    const r = raft({ sinks: true });
    const st = newRaftState(r);
    st.hold = true;
    let sankAt = -1;
    let t = 0;
    const step = (riding: boolean): void => {
      const res = stepRaft(r, st, DT, 0.4, riding);
      t += DT;
      if (res.sank) sankAt = t;
    };
    // 2 s on, 1 s off: the weight starts again.
    for (let i = 0; i < 120; i++) step(true);
    for (let i = 0; i < 60; i++) step(false);
    expect(st.weight).toBe(0);
    expect(st.phase).toBe('float');
    t = 0;
    for (let i = 0; i < 150; i++) step(true);
    expect(sankAt).toBeCloseTo(2.5, 2);
    expect(st.phase).toBe('sinking');
    // Down over 1.5 s; the rat goes into the water 0.7 s in and leaves the deck.
    for (let i = 0; i < 42; i++) step(true);
    expect(st.depth).toBeGreaterThan(0.1);
    expect(st.depth).toBeLessThan(0.2);
    const leftAt = t;
    for (let i = 0; i < 48; i++) step(false);
    expect(st.phase).toBe('sunk');
    expect(st.depth).toBeCloseTo(RAFT.sink.depth, 6);
    expect(raftPose(r, st).top).toBeCloseTo(SURF + RAFT.freeboard - 0.3, 6);
    // Back up 4 s after he left.
    while (st.phase === 'sunk') step(false);
    expect(t - leftAt).toBeCloseTo(4, 1);
    let surfaced = false;
    for (let i = 0; i < 100 && !surfaced; i++) surfaced = stepRaft(r, st, DT, 0.4, false).surfaced;
    expect(surfaced).toBe(true);
    expect(st.depth).toBe(0);
    expect(st.phase).toBe('float');
  });

  it('a raft that does not sink never sinks', () => {
    const r = raft();
    const st = newRaftState(r);
    for (let i = 0; i < 60 * 10; i++) stepRaft(r, st, DT, 0.4, true);
    expect(st.phase).toBe('float');
    expect(st.depth).toBe(0);
  });
});
