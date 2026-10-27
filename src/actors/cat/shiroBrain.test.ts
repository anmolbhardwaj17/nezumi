import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { CatNav, type CatSurface } from '../../world/nav/catNav';
import { shiroLabNav, shiroLabSolids, SHIRO_LAB } from '../../world/regions/shiro_lab';
import { boxOccluder } from './catReach';
import { leadAim, losesHaru, pickAmbush, predictRoute, routeOn, searchOrder, SHIRO, ShiroBrain, ShiroMemory, type AmbushSpot, type ShiroEvent, type ShiroRat, type ShiroSense } from './shiroBrain';

const lab = (): CatNav => new CatNav(shiroLabNav(), boxOccluder(shiroLabSolids()));
const H = SHIRO_LAB.hunt;
const SPOTS: AmbushSpot[] = [
  { id: 'amb_east', at: H.ambEast, yaw: -Math.PI / 2, exits: [{ id: 'exit_east', pos: H.exitEast }] },
  { id: 'amb_mid', at: H.ambMid, yaw: Math.PI, exits: [{ id: 'exit_mid', pos: H.exitMid }] },
];
const HIDES = [
  { id: 'tarp_tent', pos: [2.5, 0, -2.02] as Vec3Tuple },
  { id: 'under_pallet', pos: [-3.7, 0, 3.0] as Vec3Tuple },
  { id: 'paper_bag', pos: [2.9, 0, 3.2] as Vec3Tuple },
];

describe('Shiro (P4-009): route prediction and the ambush pick', () => {
  it('the predicted route runs to the objective, or along his heading when he turns away from it', () => {
    expect(predictRoute([0, 0, 0], [0, 1], [0, 0, 5])).toEqual([[0, 0, 0], [0, 0, 5]]);
    // Heading west with the goal north: still the goal (not away from it).
    expect(predictRoute([0, 0, 0], [-1, 0], [0, 0, 5])?.[1]).toEqual([0, 0, 5]);
    // Heading south, away from the goal: the heading ray.
    expect(predictRoute([0, 0, 0], [0, -1], [0, 0, 5])?.[1]).toEqual([0, 0, -10]);
    expect(predictRoute([0, 0, 0], null, null)).toBeNull();
  });

  it('picks the spot watching the exit on Haru\'s route (the lab: north through the east gap), not the one off it', () => {
    const nav = lab();
    const r = pickAmbush({ rat: H.ratStart, heading: [0, 1], ratSpeed: 0.8, goal: H.goal, spots: SPOTS, shiroTime: (sp) => {
      const rt = routeOn(nav, H.den, sp.at);
      return rt.found ? rt.time : null;
    } });
    expect(r.pick?.id).toBe('amb_east');
    expect(r.pick?.exit).toBe('exit_east');
    const mid = r.considered.find((c) => c.id === 'amb_mid');
    expect(mid?.onRoute).toBe(false);
    // Haru's time: 4.83 m to the exit at 1 m/s (a slower walk counts as 1 m/s); Shiro's: his route at a run.
    expect(r.pick?.tRat).toBeCloseTo(4.83, 1);
    expect((r.pick?.tShiro ?? 99) + SHIRO.ambush.ahead).toBeLessThanOrEqual(r.pick?.tRat ?? 0);
  });

  it('the 1 s ahead rule: a spot he reaches 1.0 s before Haru is taken, 0.99 s is not', () => {
    const one: AmbushSpot[] = [{ id: 'a', at: [1, 0, 4], yaw: 0, exits: [{ id: 'x', pos: [0, 0, 4] }] }];
    const base = { rat: [0, 0, 0] as Vec3Tuple, heading: [0, 1] as [number, number], ratSpeed: 2, goal: [0, 0, 8] as Vec3Tuple, spots: one };
    // Haru: 4 m at 2 m/s = 2.0 s.
    expect(pickAmbush({ ...base, shiroTime: () => 1.0 }).pick?.id).toBe('a');
    expect(pickAmbush({ ...base, shiroTime: () => 1.01 }).pick).toBeNull();
    expect(pickAmbush({ ...base, shiroTime: () => null }).pick).toBeNull();
  });

  it('of two spots on the route he can make in time, the exit Haru reaches first; behind Haru is no exit', () => {
    const spots: AmbushSpot[] = [
      { id: 'far', at: [1, 0, 8], yaw: 0, exits: [{ id: 'x8', pos: [0, 0, 8] }] },
      { id: 'near', at: [1, 0, 4], yaw: 0, exits: [{ id: 'x4', pos: [0, 0, 4] }] },
      { id: 'behind', at: [1, 0, -3], yaw: 0, exits: [{ id: 'xb', pos: [0, 0, -3] }] },
    ];
    const r = pickAmbush({ rat: [0, 0, 0], heading: [0, 1], ratSpeed: 1, goal: [0, 0, 10], spots, shiroTime: () => 1 });
    expect(r.pick?.id).toBe('near');
    expect(r.considered.find((c) => c.id === 'behind')?.onRoute).toBe(false);
  });
});

describe('Shiro (P4-009): the lose rule for each move he cannot follow', () => {
  const nav = lab();
  it('a wire (and the perch post, a pole): Haru on the perch is no route from the tower top', () => {
    const r = routeOn(nav, [0.5, 1, -0.6], [2.5, 1.7, -0.6], SHIRO.lose.snap);
    expect(r.found).toBe(false);
    expect(nav.path([0.5, 1, -0.6], [2.5, 1.7, -0.6]).needs?.some((n) => n.startsWith('wire lab_wire'))).toBe(true);
    expect(losesHaru(6, r)).toBe(true);
    expect(losesHaru(5.9, r)).toBe(false);
  });

  it('a squeeze: Haru in the cabinet pocket is no route from the yard', () => {
    const r = routeOn(nav, [4.2, 0, -0.6], [5.0, 0, -0.6], SHIRO.lose.snap);
    expect(r.found).toBe(false);
    expect(losesHaru(6.2, r)).toBe(true);
  });

  it('a cord and a pole up to a shelf (jumps over 1.0 m), and a roof gap over 1.8 m', () => {
    const s = (id: string, x0: number, x1: number, y: number, z0 = 0, z1 = 2): CatSurface => ({ id, min: [x0, z0], max: [x1, z1], y });
    const cord = new CatNav({ surfaces: [s('floor', 0, 4, 0), s('shelf', 4.2, 5, 1.6)], barriers: [{ id: 'c1', kind: 'cord', a: [4, 0, 1], b: [4.4, 1.6, 1] }] });
    const rc = routeOn(cord, [1, 0, 1], [4.6, 1.6, 1], SHIRO.lose.snap);
    expect(rc.found).toBe(false);
    expect(cord.path([1, 0, 1], [4.6, 1.6, 1]).needs?.some((n) => n.startsWith('cord c1'))).toBe(true);
    expect(losesHaru(6, rc)).toBe(true);
    const pole = new CatNav({ surfaces: [s('floor', 0, 4, 0), s('top', 4.2, 5, 2.2)], barriers: [{ id: 'p1', kind: 'pole', a: [4.3, 0, 1], b: [4.3, 2.2, 1] }] });
    expect(losesHaru(6, routeOn(pole, [1, 0, 1], [4.6, 2.2, 1], SHIRO.lose.snap))).toBe(true);
    // Two roofs 2.2 m apart, 4 m over the street: no leap, no drop.
    const roofs = new CatNav({ surfaces: [s('roof_a', 0, 2, 4), s('roof_b', 4.2, 6, 4), s('street', -2, 8, 0, 3, 6)] });
    const rg = routeOn(roofs, [1, 4, 1], [5, 4, 1], SHIRO.lose.snap);
    expect(rg.found).toBe(false);
    expect(roofs.path([1, 4, 1], [5, 4, 1]).needs?.some((n) => n.includes('gap 2.2'))).toBe(true);
    expect(losesHaru(6, rg)).toBe(true);
  });

  it('a path he can follow within 4 m keeps him on Haru; further than 4 m unseen he loses him', () => {
    const near = routeOn(nav, [-2, 0, -2], [0.5, 0, -2], SHIRO.lose.snap);
    expect(near.found).toBe(true);
    expect(near.len).toBeLessThan(4);
    expect(losesHaru(10, near)).toBe(false);
    const far = routeOn(nav, [-4, 0, -2], [2, 0, -2.6], SHIRO.lose.snap);
    expect(far.found).toBe(true);
    expect(far.len).toBeGreaterThan(4);
    expect(losesHaru(6, far)).toBe(true);
  });

  it('the trimmed refusals: no route lists the barrier and at most two refused moves', () => {
    const p = nav.path([0.5, 1, -0.6], [2.5, 1.7, -0.6]);
    const refused = (p.needs ?? []).filter((n) => n.includes(' to '));
    expect(refused.length).toBeLessThanOrEqual(2);
  });
});

describe('Shiro (P4-009): hide spot learning', () => {
  it('orders the hide spots by how often Haru used them this mission, then by distance', () => {
    const m = new ShiroMemory();
    const last: Vec3Tuple = [0, 0, 0];
    const all = () => true;
    // Unused: nearest first.
    expect(searchOrder(last, HIDES, m, all).map((q) => q.id)).toEqual(['last_seen', 'tarp_tent', 'paper_bag', 'under_pallet']);
    m.use('under_pallet');
    m.use('under_pallet');
    m.use('paper_bag');
    expect(searchOrder(last, HIDES, m, all).map((q) => q.id)).toEqual(['last_seen', 'under_pallet', 'paper_bag', 'tarp_tent']);
    // Unreachable spots are skipped; a reset forgets.
    expect(searchOrder(last, HIDES, m, (p) => p[0] > 0).map((q) => q.id)).toEqual(['last_seen', 'paper_bag', 'tarp_tent']);
    m.reset();
    expect(m.count('under_pallet')).toBe(0);
  });
});

/** A scripted world for the state machine: Shiro and the rat on open floor; routes are straight lines. */
function world(o: { shiro?: Vec3Tuple; rat?: Vec3Tuple | null; seen?: boolean } = {}) {
  const st = {
    now: 0,
    pos: (o.shiro ?? [0, 0, 0]) as Vec3Tuple,
    rat: (o.rat === null ? null : { pos: o.rat ?? [0, 0, 1], vel: [0, 0], hidden: false, squeezed: false, dodging: false, sprinting: false, spot: null }) as ShiroRat | null,
    seen: o.seen ?? true,
    heard: null as Vec3Tuple | null,
    landed: false,
    distract: 0,
    memory: new ShiroMemory(),
    hides: HIDES as Array<{ id: string; pos: Vec3Tuple }>,
    noRoute: false,
  };
  const sense = (): ShiroSense => ({
    now: st.now,
    pos: st.pos,
    yaw: 0,
    seen: st.seen,
    rat: st.rat,
    heard: st.heard,
    clear: true,
    landable: true,
    landAt: () => true,
    arrived: true,
    landed: st.landed,
    route: (to) => (st.noRoute ? { found: false, len: 0, time: 0 } : { found: true, len: Math.hypot(to[0] - st.pos[0], to[2] - st.pos[2]), time: 0.35 + Math.hypot(to[0] - st.pos[0], to[2] - st.pos[2]) / 3.2 }),
    plan: null,
    hideSpots: st.hides,
    memory: st.memory,
    distract: () => {
      const d = st.distract;
      st.distract = 0;
      return d;
    },
  });
  return { st, sense };
}

const DT = 1 / 60;
function run(b: ShiroBrain, w: ReturnType<typeof world>, sec: number, each?: (t: number) => void): ShiroEvent[] {
  const out: ShiroEvent[] = [];
  for (let t = 0; t < sec - 1e-9; t += DT) {
    each?.(t);
    w.st.now += DT;
    b.tick(DT, w.sense());
    out.push(...b.events);
  }
  return out;
}

describe('Shiro (P4-009): the pounce, the tell and the catch', () => {
  it('the tell is 0.45 s; a still rat is caught within 0.12 m', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 1] });
    b.start('chase', [0, 0, 1]);
    let tTell = -1;
    let tLeap = -1;
    let t = 0;
    const ev: ShiroEvent[] = [];
    for (let i = 0; i < 120 && b.state !== 'caught'; i++) {
      t += DT;
      w.st.now = t;
      // The walker lands when the leap's time is up.
      w.st.landed = !!b.leap && b.stateT >= SHIRO.pounce.tell + b.leap.time;
      b.tick(DT, w.sense());
      for (const e of b.events) {
        ev.push(e);
        if (e.type === 'tell') tTell = t;
        if (e.type === 'leap') tLeap = t;
      }
    }
    expect(tTell).toBeGreaterThan(0);
    expect(tLeap - tTell).toBeCloseTo(SHIRO.pounce.tell, 1);
    expect(Math.abs(tLeap - tTell - SHIRO.pounce.tell)).toBeLessThanOrEqual(DT + 1e-9);
    const land = ev.find((e) => e.type === 'land');
    expect(land && land.type === 'land' && land.hit).toBe(true);
    expect(b.state).toBe('caught');
    // One detection, at the launch (the chase began knowing: it was started in chase).
    expect(ev.filter((e) => e.type === 'detected').length).toBeLessThanOrEqual(1);
  });

  it('a dodge on the tell misses: 0.8 s of recovery, then the chase again', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 1] });
    b.start('chase', [0, 0, 1]);
    const ev: ShiroEvent[] = [];
    let tRec = -1;
    let tOut = -1;
    let t = 0;
    for (let i = 0; i < 180 && tOut < 0; i++) {
      // The tell is on: the rat rolls 0.45 m to the side.
      if (b.state === 'pounce' && !b.leap && b.stateT > 0.1) w.st.rat = { ...(w.st.rat as ShiroRat), pos: [0.45, 0, 1] };
      w.st.landed = !!b.leap && b.stateT >= SHIRO.pounce.tell + b.leap.time;
      t += DT;
      w.st.now = t;
      b.tick(DT, w.sense());
      for (const e of b.events) {
        ev.push(e);
        if (e.type === 'state' && e.to === 'recover') tRec = t;
        if (e.type === 'state' && e.from === 'recover') tOut = t;
      }
    }
    const land = ev.find((e) => e.type === 'land');
    expect(land && land.type === 'land' && !land.hit && land.why === 'missed').toBe(true);
    expect(tRec).toBeGreaterThan(0);
    expect(tOut - tRec).toBeCloseTo(SHIRO.pounce.recover, 1);
    expect(ev.some((e) => e.type === 'state' && e.from === 'recover' && e.to === 'chase')).toBe(true);
  });

  it('a steady walk past him is led: the aim is where the rat will be when the leap lands', () => {
    const aim = leadAim([0, 0, 0], { pos: [0, 0, 1], vel: [0.6, 0] }, () => true);
    expect(aim[0]).toBeGreaterThan(0.4);
    expect(aim[0]).toBeLessThanOrEqual(SHIRO.pounce.maxLead + 1e-9);
    // Not on a surface he can land on: the rat's feet.
    expect(leadAim([0, 0, 0], { pos: [0, 0, 1], vel: [0.6, 0] }, () => false)).toEqual([0, 0, 1]);
  });

  it('never pounces on a hidden or squeezed rat, or one on a wire', () => {
    for (const k of ['hidden', 'squeezed', 'wire'] as const) {
      const b = new ShiroBrain();
      const w = world({ rat: [0, 0, 1] });
      if (k !== 'wire') w.st.rat = { ...(w.st.rat as ShiroRat), [k]: true };
      const s0 = w.sense;
      const sense = (): ShiroSense => ({ ...s0(), landable: k !== 'wire' });
      b.start('chase', [0, 0, 1]);
      for (let i = 0; i < 60; i++) {
        b.tick(DT, sense());
        expect(b.events.some((e) => e.type === 'tell')).toBe(false);
      }
    }
  });
});

describe('Shiro (P4-009): pepper, the firecracker, the bell tick, the bonito sniff, the search', () => {
  it('pepper: blind 3 s (no sight), then a search from where he last knew Haru', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 2] });
    b.start('chase', [0, 0, 2]);
    run(b, w, 0.1);
    b.pepper(3);
    expect(b.state).toBe('blind');
    const ev = run(b, w, 2.95);
    expect(ev.some((e) => e.type === 'state')).toBe(false);
    const ev2 = run(b, w, 0.1);
    expect(ev2.some((e) => e.type === 'state' && e.from === 'blind' && e.to === 'search' && e.reason === 'pepper')).toBe(true);
  });

  it('the firecracker: he looks 2 s, then goes back to what he was doing', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 5], seen: false });
    b.start('stalk', [0, 0, 5]);
    run(b, w, 0.1);
    expect(b.hearBang([3, 0, 0])).toBe(true);
    expect(b.state).toBe('look');
    run(b, w, 0.02);
    expect(b.cmd.face).toEqual([3, 0, 0]);
    run(b, w, 1.9);
    expect(b.state).toBe('look');
    const ev = run(b, w, 0.15);
    expect(ev.some((e) => e.type === 'state' && e.from === 'look' && e.to === 'stalk')).toBe(true);
  });

  it('the tell within 2 m: a bell tick every 1.1 s, none further off', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 1.8], seen: false });
    b.start('stalk', [0, 0, 1.8]);
    const ev = run(b, w, 2.3);
    expect(ev.filter((e) => e.type === 'tick').length).toBe(3);
    w.st.rat = { ...(w.st.rat as ShiroRat), pos: [0, 0, 2.5] };
    expect(run(b, w, 2.3).filter((e) => e.type === 'tick').length).toBe(0);
  });

  it('Dancing Bonito: the first chase is a sniff of the buff\'s seconds', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 2.5] });
    w.st.distract = 5;
    b.start('stalk', [0, 0, 2.5]);
    const ev = run(b, w, 0.1);
    expect(ev.some((e) => e.type === 'sniff' && e.seconds === 5)).toBe(true);
    expect(b.state).toBe('sniff');
    const ev2 = run(b, w, 5.05);
    expect(ev2.some((e) => e.type === 'state' && e.from === 'sniff' && e.to === 'chase')).toBe(true);
  });

  it('losing sight in a chase: a search of the last seen spot, then the hide spot Haru used most', () => {
    const b = new ShiroBrain();
    const w = world({ shiro: [0, 0, 0], rat: [0, 0, 2.6] });
    w.st.memory.use('paper_bag');
    w.st.memory.use('paper_bag');
    b.start('chase', [0, 0, 2.6]);
    run(b, w, 0.1);
    w.st.seen = false;
    w.st.rat = { ...(w.st.rat as ShiroRat), pos: [0, 0, 6] };
    // He reaches the spot he last saw Haru (the walker arrives).
    w.st.pos = [0, 0, 2.6];
    const ev = run(b, w, 1.6);
    const s = ev.find((e) => e.type === 'search');
    expect(s && s.type === 'search' && s.order.slice(0, 2)).toEqual(['last_seen', 'paper_bag']);
  });

  it('the lose rule in the brain: 6 s unseen with no route to Haru', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 2], seen: false });
    w.st.noRoute = true;
    b.start('chase', [0, 0, 2]);
    const ev = run(b, w, 5.9);
    expect(ev.some((e) => e.type === 'lose')).toBe(false);
    const ev2 = run(b, w, 0.4);
    expect(ev2.some((e) => e.type === 'state' && e.to === 'lose' && e.reason === 'no_route')).toBe(true);
  });
});

describe('Shiro (P4-009): a search that finds Haru hidden', () => {
  it('at the hide spot Haru is tucked in he stops and waits outside it (an ambush on the spot), not losing him', () => {
    const b = new ShiroBrain();
    const w = world({ shiro: [2.5, 0, -1.4], rat: [2.5, 0, -2.02], seen: false });
    w.st.rat = { ...(w.st.rat as ShiroRat), hidden: true, spot: 'tarp_tent' };
    w.st.memory.use('tarp_tent');
    b.start('search', [2.4, 0, -1.5]);
    const ev = run(b, w, 3);
    const found = ev.find((e) => e.type === 'found');
    expect(found && found.type === 'found' && found.spot).toBe('tarp_tent');
    expect(b.state).toBe('ambush');
    expect(b.spot?.id).toBe('hide:tarp_tent');
    // He holds there past 6 s unseen (he knows where Haru is).
    run(b, w, 6);
    expect(b.state).toBe('ambush');
  });
});

describe('Shiro (P4-034): the lure and the crow\'s swoop', () => {
  it('a lure: he runs to the spot and waits crouched there while Haru is out of reach, never leaving for an off route, a long wait or a lose', () => {
    const b = new ShiroBrain();
    // Haru 2.2 m over the spot (on the sign's top): unseen, no route to him.
    const w = world({ shiro: [0, 0, 0], rat: [3, 2.2, 0.8], seen: false });
    w.st.noRoute = true;
    b.start('stalk', [3, 2.2, 0.8]);
    expect(b.lure({ id: 'bay', at: [3, 0, 0], yaw: 0, exits: [] })).toBe(true);
    expect(b.state).toBe('ambush');
    expect(b.lured).toBe(true);
    run(b, w, 0.05);
    expect(b.cmd.move).toBe('go');
    expect(b.cmd.to).toEqual([3, 0, 0]);
    // There (the walker arrived): crouched; 20 s on he still waits (no stalk for a wait or an off route, no lose).
    w.st.pos = [3, 0, 0];
    const ev = run(b, w, 20);
    expect(b.state).toBe('ambush');
    expect(b.atSpot).toBe(true);
    expect(b.cmd.move).toBe('crouch');
    expect(ev.some((e) => e.type === 'lose')).toBe(false);
    expect(ev.some((e) => e.type === 'arrived')).toBe(true);
    // A new hunt ends the lure.
    b.start('stalk', [3, 2.2, 0.8]);
    expect(b.lured).toBe(false);
  });

  it('a swoop blinds him like pepper (reason swoop), then he searches; a long blind with no way to Haru is a lose', () => {
    const b = new ShiroBrain();
    const w = world({ rat: [0, 0, 2] });
    b.start('chase', [0, 0, 2]);
    run(b, w, 0.1);
    b.pepper(6, 'swoop');
    expect(b.state).toBe('blind');
    w.st.seen = false;
    w.st.noRoute = true;
    const ev = run(b, w, 6.3);
    expect(ev.some((e) => e.type === 'state' && e.from === 'blind' && e.to === 'search' && e.reason === 'swoop')).toBe(true);
    expect(ev.some((e) => e.type === 'lose')).toBe(true);
    expect(b.state).toBe('lose');
  });
});
