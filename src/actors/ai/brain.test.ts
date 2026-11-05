import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { BRAIN, Brain, bearing, type AiState, type BrainConfig, type BrainSense, type Transition } from './brain';
import { hear, meterGain, type Stimulus } from './hearing';
import { DetectionMeter } from './detection';

const A: Vec3Tuple = [0, 0, 0];
const B: Vec3Tuple = [4, 0, 0];
const cfg = (over: Partial<BrainConfig> = {}): BrainConfig => ({
  route: [
    { pos: A, wait: 2, look: true },
    { pos: B, wait: 1 },
  ],
  home: { pos: A, yaw: 0 },
  ...over,
});

/** A tiny harness: the actor's job (walking, arriving) is faked with a speed in m/s along the goal. */
class Rig {
  pos: Vec3Tuple = [0, 0, 0];
  meter = 0;
  lastKnown: Vec3Tuple | null = null;
  heard = false;
  arrived = false;
  unseenFor = 0;
  outOfReach = false;
  spots: Vec3Tuple[] = [[2, 0, 2], [-2, 0, 3], [4, 0, -3]];
  time = 0;
  readonly log: Transition[] = [];
  readonly states: AiState[] = [];
  private serial = -1;
  constructor(readonly brain: Brain, private readonly speed = 1.1) {}

  step(dt = 0.1): void {
    const sense: BrainSense = { meter: this.meter, lastKnown: this.lastKnown, heard: this.heard, pos: this.pos, arrived: this.arrived, unseenFor: this.unseenFor, searchSpots: () => this.spots.map((p) => [...p] as Vec3Tuple), outOfReach: this.outOfReach };
    const t = this.brain.tick(dt, sense);
    if (t) this.log.push(t);
    const c = this.brain.command;
    if (c.goalSerial !== this.serial) {
      this.serial = c.goalSerial;
      this.arrived = c.goal === null;
    }
    if (c.goal) {
      const dx = c.goal[0] - this.pos[0];
      const dz = c.goal[2] - this.pos[2];
      const d = Math.hypot(dx, dz);
      const m = Math.min(d, this.speed * dt);
      if (d > 1e-6) this.pos = [this.pos[0] + (dx / d) * m, 0, this.pos[2] + (dz / d) * m];
      this.arrived = d - m < 0.05;
    }
    this.time += dt;
    this.states.push(this.brain.state);
  }

  run(seconds: number, dt = 0.1): void {
    const n = Math.round(seconds / dt);
    for (let i = 0; i < n; i++) this.step(dt);
  }

  until(test: () => boolean, max = 60, dt = 0.1): void {
    for (let i = 0; i < max / dt && !test(); i++) this.step(dt);
  }
}

describe('Brain patrol', () => {
  it('starts on the route and walks, waits and walks back (pingpong)', () => {
    const r = new Rig(new Brain(cfg()));
    expect(r.brain.state).toBe('patrol');
    expect(r.brain.command.goal).toEqual(A);
    r.run(0.2);
    // At A already: waits (standing, looking around).
    expect(r.brain.command.goal).toBeNull();
    expect(r.brain.command.lookAround).toBe(true);
    r.until(() => r.brain.wp === 1);
    expect(r.brain.command.goal).toEqual(B);
    r.until(() => r.brain.command.goal === null && r.brain.wp === 1);
    expect(r.brain.command.lookAround).toBe(true);
    r.until(() => r.brain.wp === 0);
    expect(r.brain.state).toBe('patrol');
  });

  it('loop mode wraps to the first point', () => {
    const route = [{ pos: A, wait: 0.2 }, { pos: B, wait: 0.2 }, { pos: [4, 0, 4] as Vec3Tuple, wait: 0.2 }];
    const r = new Rig(new Brain(cfg({ route, mode: 'loop' })), 5);
    const seen = new Set<number>();
    r.until(() => {
      seen.add(r.brain.wp);
      return seen.size === 3 && r.brain.wp === 0 && r.time > 2;
    }, 30);
    expect([...seen].sort()).toEqual([0, 1, 2]);
  });

  it('a guard with no route stands idle at home', () => {
    const b = new Brain(cfg({ route: [] }));
    expect(b.state).toBe('idle');
    expect(b.command.goal).toBeNull();
    expect(b.command.face).toBe(0);
  });
});

describe('Brain meter thresholds', () => {
  it('patrol to suspicious at 0.3, to investigate at 0.6, then look around 3 s and return', () => {
    const r = new Rig(new Brain(cfg()));
    r.run(1);
    r.lastKnown = [2, 0, 3];
    r.meter = 0.31;
    r.step();
    expect(r.brain.state).toBe('suspicious');
    expect(r.log[0]).toEqual({ from: 'patrol', to: 'suspicious', reason: 'seen' });
    // He stops and turns toward the stimulus.
    expect(r.brain.command.goal).toBeNull();
    expect(r.brain.command.face).toBeCloseTo(bearing(r.pos, [2, 0, 3]), 5);
    r.run(1);
    r.meter = 0.62;
    r.step();
    expect(r.brain.state).toBe('investigate');
    expect(r.log[1]).toEqual({ from: 'suspicious', to: 'investigate', reason: 'escalated' });
    expect(r.brain.command.goal).toEqual([2, 0, 3]);
    // The meter falls away while he walks there; he keeps going.
    r.meter = 0.2;
    r.until(() => r.brain.command.lookAround);
    expect(r.brain.state).toBe('investigate');
    expect(dist(r.pos, [2, 0, 3])).toBeLessThan(0.1);
    const t0 = r.time;
    r.until(() => r.brain.state === 'return');
    expect(r.time - t0).toBeGreaterThanOrEqual(BRAIN.lookAround - 0.15);
    expect(r.time - t0).toBeLessThan(BRAIN.lookAround + 0.3);
    expect(r.log[2]).toEqual({ from: 'investigate', to: 'return', reason: 'searched' });
    r.until(() => r.brain.state === 'patrol');
    expect(r.log[3]).toEqual({ from: 'return', to: 'patrol', reason: 'resumed' });
    expect(r.log.map((t) => t.to)).toEqual(['suspicious', 'investigate', 'return', 'patrol']);
  });

  it('a calm suspicious guard goes back to the route after the minimum time', () => {
    const r = new Rig(new Brain(cfg()));
    r.meter = 0.35;
    r.lastKnown = [1, 0, 1];
    r.step();
    expect(r.brain.state).toBe('suspicious');
    r.meter = 0.1;
    r.step();
    // Not yet: he looks a moment longer.
    expect(r.brain.state).toBe('suspicious');
    r.until(() => r.brain.state !== 'suspicious');
    expect(r.brain.state).toBe('return');
    expect(r.log[1]).toEqual({ from: 'suspicious', to: 'return', reason: 'calmed' });
  });

  it('hysteresis: a meter hovering at the threshold does not make him flicker between suspicious and calm', () => {
    const r = new Brain(cfg());
    const rig = new Rig(r);
    rig.lastKnown = [1, 0, 1];
    // The meter wobbles 0.26 to 0.34 for 20 s (a rat at the edge of his cone): one suspicious spell at most, no back and forth.
    for (let i = 0; i < 20 * 30; i++) {
      rig.meter = i % 30 < 15 ? 0.34 : 0.26;
      rig.step();
    }
    expect(rig.log.filter((t) => t.to === 'suspicious').length).toBeLessThanOrEqual(1);
    expect(rig.log.filter((t) => t.reason === 'calmed').length).toBe(0);
  });

  it('a meter jump past 0.6 goes straight to investigate; 1.0 is alert', () => {
    const r = new Rig(new Brain(cfg()));
    r.meter = 0.7;
    r.lastKnown = [3, 0, 3];
    r.heard = true;
    r.step();
    expect(r.log[0]).toEqual({ from: 'patrol', to: 'investigate', reason: 'heard' });
    r.meter = 1;
    r.step();
    expect(r.brain.state).toBe('alert');
    // Alert runs at the rat: the goal is where it was last known and chase is on.
    expect(r.brain.command.goal).toEqual([3, 0, 3]);
    expect(r.brain.command.chase).toBe(true);
    // Out of sight for long enough: he has lost it and searches.
    r.meter = 0.5;
    r.unseenFor = BRAIN.loseAfter + 1;
    r.step();
    // Not yet: he has not got to the place he last saw it (and has not run out of patience).
    expect(r.brain.state).toBe('alert');
    r.until(() => r.arrived);
    r.step();
    expect(r.log.map((t) => t.reason)).toEqual(['heard', 'spotted', 'lost']);
    expect(r.brain.state).toBe('search');
    expect(r.brain.command.chase).toBe(false);
  });

  it('a new stimulus elsewhere retargets an investigation and restarts the look around', () => {
    const r = new Rig(new Brain(cfg()));
    r.meter = 0.65;
    r.lastKnown = [2, 0, 2];
    r.step();
    r.until(() => r.brain.command.lookAround);
    r.lastKnown = [-2, 0, 3];
    r.meter = 0.4;
    r.step();
    expect(r.brain.command.goal).toEqual([-2, 0, 3]);
    expect(r.brain.command.lookAround).toBe(false);
    r.until(() => r.brain.command.lookAround);
    expect(dist(r.pos, [-2, 0, 3])).toBeLessThan(0.1);
  });
});

describe('Brain alert, search and return', () => {
  const alerted = (): Rig => {
    const r = new Rig(new Brain(cfg()));
    r.lastKnown = [3, 0, 3];
    r.meter = 1;
    r.step();
    return r;
  };

  it('a chasing guard re-aims when the rat moves more than 0.3 m, not for smaller moves', () => {
    const r = alerted();
    const serial = r.brain.command.goalSerial;
    r.lastKnown = [3.1, 0, 3];
    r.step();
    expect(r.brain.command.goalSerial).toBe(serial);
    r.lastKnown = [3.5, 0, 3.4];
    r.step();
    expect(r.brain.command.goalSerial).not.toBe(serial);
    expect(r.brain.command.goal).toEqual([3.5, 0, 3.4]);
  });

  it('losing the rat starts a search of the offered spots in order, looking around at each, then returns to patrol', () => {
    const r = alerted();
    r.unseenFor = BRAIN.loseMax;
    r.meter = 0.7;
    r.step();
    expect(r.brain.state).toBe('search');
    expect(r.brain.command.goal).toEqual([2, 0, 2]);
    expect(r.brain.command.searchAt).toEqual([2, 0, 2]);
    const visited: Vec3Tuple[] = [];
    let lastLook = false;
    r.until(() => {
      const c = r.brain.command;
      if (c.lookAround && !lastLook && r.brain.state === 'search' && c.searchAt) visited.push([...c.searchAt] as Vec3Tuple);
      lastLook = c.lookAround;
      return r.brain.state !== 'search';
    }, 40);
    // Two spots are far apart; the search stops at the 10 s limit at the latest, or when all three are done.
    expect(visited.length).toBeGreaterThanOrEqual(2);
    expect(visited[0]).toEqual([2, 0, 2]);
    expect(visited[1]).toEqual([-2, 0, 3]);
    expect(r.log.at(-1)).toEqual({ from: 'search', to: 'return', reason: 'searched' });
    expect(r.time).toBeLessThanOrEqual(BRAIN.searchMax + 3);
    r.meter = 0.05; // the guard calms the meter when he gives up (Guard.onTransition)
    r.until(() => r.brain.state === 'patrol', 40);
    expect(r.brain.state).toBe('patrol');
  });

  it('a search never runs past about 10 s', () => {
    const r = alerted();
    r.spots = [[2, 0, 2], [-3, 0, 5], [6, 0, -6], [10, 0, 10]];
    r.unseenFor = BRAIN.loseMax;
    r.meter = 0.5;
    r.step();
    const t0 = r.time;
    r.until(() => r.brain.state !== 'search', 60);
    expect(r.brain.state).toBe('return');
    expect(r.time - t0).toBeLessThan(BRAIN.searchMax + 0.5);
  });

  it('seeing the rat again during a search is a new alert', () => {
    const r = alerted();
    r.unseenFor = BRAIN.loseMax;
    r.meter = 0.6;
    r.step();
    r.run(2);
    expect(r.brain.state).toBe('search');
    r.unseenFor = 0;
    r.meter = 1;
    r.lastKnown = [1, 0, 1];
    r.step();
    expect(r.brain.state).toBe('alert');
    expect(r.log.at(-1)).toEqual({ from: 'search', to: 'alert', reason: 'spotted' });
  });

  it('a guard that lost sight only gives up the chase at the spot he last saw it, or after 4 s wherever he is', () => {
    const r = alerted();
    r.meter = 0.9;
    r.unseenFor = BRAIN.loseAfter + 0.1;
    r.step();
    expect(r.brain.state).toBe('alert');
    r.unseenFor = BRAIN.loseMax - 0.1;
    r.step();
    expect(r.brain.state).toBe('alert');
    r.unseenFor = BRAIN.loseMax;
    r.step();
    expect(r.brain.state).toBe('search');
  });

  it('P6-047: with reachGiveUp, a rat seen out of his reach for that long is given up (return, out_of_reach); without it he stays alert', () => {
    const run = (giveUp?: number): Rig => {
      const r = new Rig(new Brain(cfg(giveUp !== undefined ? { reachGiveUp: giveUp } : {})));
      r.lastKnown = [3, 0, 3];
      r.meter = 1;
      r.step();
      r.until(() => r.arrived, 10);
      r.outOfReach = true;
      return r;
    };
    const off = run();
    off.run(60);
    expect(off.brain.state).toBe('alert');
    const r = run(6);
    // A blocked moment that ends (the rat stepped where he could reach it) starts the count again.
    r.run(4);
    r.outOfReach = false;
    r.step();
    r.outOfReach = true;
    r.run(5.5);
    expect(r.brain.state).toBe('alert');
    r.run(0.6);
    expect(r.brain.state).toBe('return');
    expect(r.log.at(-1)).toMatchObject({ from: 'alert', to: 'return', reason: 'out_of_reach' });
    // Back on his route, calm.
    r.outOfReach = false;
    r.meter = 0;
    r.until(() => r.brain.state === 'patrol', 20);
    expect(r.brain.state).toBe('patrol');
  });

  it('a search with no spots to offer checks the last known position and ends', () => {
    const r = alerted();
    r.spots = [];
    r.unseenFor = BRAIN.loseMax;
    r.meter = 0.5;
    r.step();
    expect(r.brain.state).toBe('search');
    expect(r.brain.command.goal).toEqual([3, 0, 3]);
    r.until(() => r.brain.state !== 'search', 30);
    expect(r.brain.state).toBe('return');
  });
});

describe('Brain tip off (a mission sends him to search)', () => {
  const sense = (r: Rig): BrainSense => ({ meter: r.meter, lastKnown: r.lastKnown, heard: r.heard, pos: r.pos, arrived: false, unseenFor: 0 });

  it('searches exactly the given spots in order, then goes back to work', () => {
    const r = new Rig(new Brain(cfg()));
    r.run(0.5);
    const spots: Vec3Tuple[] = [[1, 0, 2], [-3, 0, 1], [2, 0, -2]];
    const t = r.brain.beginSearch(spots, sense(r), 40);
    expect(t).toEqual({ from: 'patrol', to: 'search', reason: 'tipped' });
    expect(r.brain.command.goal).toEqual(spots[0]);
    r.arrived = false;
    const visited: Vec3Tuple[] = [];
    let last: Vec3Tuple | null = null;
    for (let i = 0; i < 600 && r.brain.state === 'search'; i++) {
      r.step();
      const at = r.brain.command.searchAt;
      if (at && (!last || dist(at, last) > 0.01)) {
        visited.push([...at]);
        last = at;
      }
    }
    expect(visited).toEqual(spots);
    expect(r.brain.state).toBe('return');
  });

  it('the longer limit holds: a 10 s search would have stopped, a 36 s one keeps going', () => {
    const slow = (limit: number): number => {
      const r = new Rig(new Brain(cfg()), 0.3);
      r.run(0.5);
      r.brain.beginSearch([[8, 0, 8], [-8, 0, 8], [8, 0, -8]], sense(r), limit);
      r.arrived = false;
      let t = 0;
      while (r.brain.state === 'search' && t < 100) {
        r.step();
        t += 0.1;
      }
      return t;
    };
    expect(slow(BRAIN.searchMax)).toBeLessThan(11);
    expect(slow(36)).toBeGreaterThan(20);
  });

  it('does not interrupt a chase and ignores an empty list', () => {
    const r = new Rig(new Brain(cfg()));
    r.run(0.5);
    expect(r.brain.beginSearch([], sense(r))).toBeNull();
    r.meter = 1;
    r.lastKnown = [3, 0, 3];
    r.step();
    expect(r.brain.state).toBe('alert');
    expect(r.brain.beginSearch([[1, 0, 1]], sense(r))).toBeNull();
    expect(r.brain.state).toBe('alert');
  });
});

describe('Brain pace (P2-033: Mori is slow and thorough)', () => {
  const sense = (r: Rig): BrainSense => ({ meter: r.meter, lastKnown: r.lastKnown, heard: r.heard, pos: r.pos, arrived: false, unseenFor: 0 });

  it('his own look round, search dwell and search length replace the defaults', () => {
    const lookAt = (pace?: BrainConfig['pace']): number => {
      const r = new Rig(new Brain(cfg(pace ? { pace } : {})));
      r.run(0.5);
      r.meter = 0.62;
      r.heard = true;
      r.lastKnown = [1, 0, 0];
      r.until(() => r.brain.command.lookAround && r.brain.state === 'investigate');
      const t0 = r.time;
      r.meter = 0;
      r.until(() => r.brain.state !== 'investigate', 30);
      return r.time - t0;
    };
    expect(lookAt()).toBeLessThan(BRAIN.lookAround + 0.3);
    expect(lookAt({ lookAround: 5 })).toBeGreaterThan(4.8);

    // A tipped search of three spots: 3.5 s at each (the default 2 s), all three inside his 24 s.
    const r = new Rig(new Brain(cfg({ pace: { searchDwell: 3.5, searchMax: 24 } })), 0.8);
    r.run(0.5);
    const spots: Vec3Tuple[] = [[1, 0, 0], [2, 0, 0], [3, 0, 0]];
    r.brain.beginSearch(spots, sense(r));
    r.arrived = false;
    let looking = 0;
    const visited = new Set<string>();
    while (r.brain.state === 'search' && r.time < 60) {
      r.step();
      if (r.brain.command.lookAround) {
        looking += 0.1;
        visited.add(JSON.stringify(r.brain.command.searchAt));
      }
    }
    expect(visited.size).toBe(3);
    expect(looking).toBeGreaterThan(3 * 3.5 - 0.4);
    expect(r.brain.state).toBe('return');
  });
});

describe('Brain with the real meter and a lure', () => {
  it('a lure noise sends a patrolling guard to investigate that spot', () => {
    const meter = new DetectionMeter('night_cook');
    const brain = new Brain(cfg());
    const rig = new Rig(brain);
    rig.run(0.5);
    const lure: Stimulus = { kind: 'squeak', pos: [3, 0, 2], radius: 5, lure: true, source: 'player' };
    const h = hear(lure, { archetype: 'night_cook', pos: rig.pos });
    expect(h.heard).toBe(true);
    meter.stimulate(meterGain(lure, h), lure.pos);
    rig.meter = meter.value;
    rig.lastKnown = meter.lastKnown;
    rig.heard = true;
    rig.step();
    expect(brain.state).toBe('investigate');
    expect(brain.command.goal).toEqual([3, 0, 2]);
    rig.until(() => dist(rig.pos, [3, 0, 2]) < 0.5, 10);
    expect(dist(rig.pos, [3, 0, 2])).toBeLessThan(0.5);
  });
});

const dist = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

describe('Brain chore (P3-009 spill sweep)', () => {
  const chore = { spot: [2, 0, 1] as Vec3Tuple, at: [2.6, 0, 1] as Vec3Tuple, face: -2, seconds: 8 };

  it('walks to the spot, sweeps facing the spill for the chore time (not a look around), then returns swept', () => {
    const r = new Rig(new Brain(cfg()));
    r.run(0.5);
    const t = r.brain.beginChore(chore, { meter: 0, lastKnown: null, heard: false, pos: r.pos, arrived: false });
    expect(t).toEqual({ from: 'patrol', to: 'investigate', reason: 'spill' });
    expect(r.brain.command.goal).toEqual(chore.spot);
    expect(r.brain.command.sweep).toBe(false);
    r.until(() => r.brain.command.sweep);
    expect(r.brain.state).toBe('investigate');
    expect(r.brain.command.lookAround).toBe(false);
    expect(r.brain.command.face).toBe(-2);
    expect(r.brain.command.searchAt).toEqual(chore.at);
    const t0 = r.time;
    r.until(() => r.brain.state !== 'investigate', 20);
    expect(r.time - t0).toBeGreaterThan(7.8);
    expect(r.time - t0).toBeLessThan(8.3);
    expect(r.log.at(-1)).toEqual({ from: 'investigate', to: 'return', reason: 'swept' });
    expect(r.brain.command.sweep).toBe(false);
    expect(r.brain.choreNow).toBeNull();
    r.until(() => r.brain.state === 'patrol', 20);
  });

  it('the spill noise itself does not take him off it; a stimulus elsewhere does; never while chasing', () => {
    const r = new Rig(new Brain(cfg()));
    r.brain.beginChore(chore, { meter: 0, lastKnown: null, heard: false, pos: r.pos, arrived: false });
    r.meter = 0.62;
    r.lastKnown = [2.7, 0, 1.2];
    r.until(() => r.brain.command.sweep);
    expect(r.brain.choreNow).not.toBeNull();
    r.lastKnown = [-1, 0, -2];
    r.step();
    expect(r.brain.choreNow).toBeNull();
    expect(r.brain.command.goal).toEqual([-1, 0, -2]);
    expect(r.brain.command.sweep).toBe(false);
    const c = new Rig(new Brain(cfg()));
    c.meter = 1;
    c.lastKnown = [1, 0, 0];
    c.step();
    expect(c.brain.state).toBe('alert');
    expect(c.brain.beginChore(chore, { meter: 1, lastKnown: [1, 0, 0], heard: false, pos: c.pos, arrived: false })).toBeNull();
  });
});

describe('Brain.setRoute (P4-030)', () => {
  it('a calm idle man walks a new route at once and waits at its end; an alerted one keeps chasing and walks it after', () => {
    const r = new Rig(new Brain(cfg({ route: [] })));
    expect(r.brain.state).toBe('idle');
    const C: Vec3Tuple = [3, 0, 2];
    r.brain.setRoute([{ pos: C, wait: 600, yaw: Math.PI, look: false }]);
    expect(r.brain.state).toBe('patrol');
    expect(r.brain.command.goal).toEqual(C);
    r.until(() => Math.hypot(r.pos[0] - C[0], r.pos[2] - C[2]) < 0.06, 10);
    r.run(1);
    expect(Math.hypot(r.pos[0] - C[0], r.pos[2] - C[2])).toBeLessThan(0.06);
    expect(r.brain.command.face).toBeCloseTo(Math.PI);
    expect(r.brain.command.lookAround).toBe(false);

    const a = new Rig(new Brain(cfg()));
    a.meter = 1;
    a.lastKnown = [1, 0, 1];
    a.step();
    expect(a.brain.state).toBe('alert');
    a.brain.setRoute([{ pos: C }]);
    expect(a.brain.state).toBe('alert');
    expect(a.brain.cfg.route.map((p) => p.pos)).toEqual([C]);
  });
});
