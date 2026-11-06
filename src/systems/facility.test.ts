import { describe, expect, it } from 'vitest';
import { hear, maskingAt, noiseMasking } from '../actors/ai/hearing';
import type { Vec3Tuple } from '../core/events';
import { BeltField, CableBundle, FACILITY, ValveTurn, beltLength, beltZone, camerasInRooms, inRoom, nearestRoomPoint, onBelt, rainZones, staffOrders, type BeltSpec, type FacilityRoom } from './facility';
import { findGnawable, newGnaw, stepGnaw, type GnawProgress, type Gnawable } from './gnaw';
import { HoldUse, type Interactable } from './interact';
import { NoiseWindows } from './noiseWindows';

const DT = 1 / 60;
const room = (id: string, x0: number, x1: number): FacilityRoom => ({ id, min: [x0, 0, -2], max: [x1, 2.4, 2] });
const BELT: BeltSpec = { id: 'b', a: [0, 0], b: [4, 0], top: 0.16, halfWidth: 0.25 };

describe('the cable bundle', () => {
  const wires = (): Gnawable[] => ['a', 'b', 'c'].map((id, i) => ({ id, kind: 'wire', pos: [i * 0.03, 0.05, 0], time: FACILITY.wires.seconds, reach: FACILITY.wires.reach }));

  it('a wire takes 2 s of teeth, and letting go keeps the progress', () => {
    const [w] = wires();
    const p = newGnaw();
    let t = 0;
    for (; t < 1.2; t += DT) stepGnaw(w as Gnawable, p, DT);
    const held = p.amount;
    expect(held).toBeCloseTo(0.6, 1);
    // Letting go: nothing steps it. The rat comes back and it goes on from there.
    expect(p.amount).toBe(held);
    let more = 0;
    while (!p.done) {
      stepGnaw(w as Gnawable, p, DT);
      more += DT;
    }
    expect(t + more).toBeCloseTo(2, 1);
  });

  it('cages open after the third wire only, once, in any order', () => {
    const b = new CableBundle(['a', 'b', 'c']);
    expect(b.cut('c')).toEqual({ fresh: true, left: 2, open: false });
    expect(b.open).toBe(false);
    expect(b.cut('c').fresh).toBe(false);
    expect(b.cut('a')).toEqual({ fresh: true, left: 1, open: false });
    expect(b.open).toBe(false);
    expect(b.cut('b')).toEqual({ fresh: true, left: 0, open: true });
    expect(b.open).toBe(true);
    expect(b.cut('b').open).toBe(false);
    expect(b.cut('nope').fresh).toBe(false);
  });

  it('the rat goes on to the next wire from one spot, and a finished wire is out of the list', () => {
    const list = wires();
    const prog = new Map<string, GnawProgress>(list.map((g) => [g.id, newGnaw()]));
    const feet: Vec3Tuple = [0.03, 0, -0.16];
    const first = findGnawable(list, prog, feet);
    expect(first?.id).toBe('b');
    (prog.get('b') as GnawProgress).done = true;
    expect(['a', 'c']).toContain(findGnawable(list, prog, feet)?.id);
  });
});

describe('the sprinkler valve', () => {
  const wheel = (turn: ValveTurn, done: { n: number }): Interactable => ({
    id: 'v',
    kind: 'generic',
    pos: [0, 0.1, 0],
    radius: 0.4,
    prompt: 'Hold to turn',
    hold: { seconds: FACILITY.valve.hold, resume: () => turn.resume(), step: (k) => turn.move(k), cancel: (k) => turn.letGo(k) },
    use: () => {
      if (turn.finish()) done.n++;
    },
  });
  const hold = (h: HoldUse, it: Interactable, seconds: number, release: boolean): void => {
    h.begin(it, [0, 0, 0]);
    for (let t = 0; t < seconds; t += DT) {
      const e = h.step(DT, true, it.id, [0, 0, 0]);
      if (e?.kind === 'done') it.use?.();
    }
    if (release) h.step(DT, false, it.id, [0, 0, 0]);
  };

  it('held time adds up over let goes: 1.1 s + 0.9 s + 1.0 s opens it, 2 s does not', () => {
    const turn = new ValveTurn();
    const done = { n: 0 };
    const it = wheel(turn, done);
    const h = new HoldUse();
    hold(h, it, 1.1, true);
    expect(turn.heldSeconds()).toBeCloseTo(1.1, 1);
    expect(turn.letGoes).toBe(1);
    hold(h, it, 0.9, true);
    expect(turn.heldSeconds()).toBeCloseTo(2, 1);
    expect(turn.letGoes).toBe(2);
    expect(turn.open).toBe(false);
    expect(done.n).toBe(0);
    hold(h, it, 1.05, false);
    expect(turn.open).toBe(true);
    expect(done.n).toBe(1);
  });

  it('never runs back, and finishes once', () => {
    const t = new ValveTurn();
    t.move(0.5);
    t.move(0.2);
    expect(t.turned).toBe(0.5);
    expect(t.finish()).toBe(true);
    expect(t.finish()).toBe(false);
    t.letGo(0.1);
    expect(t.letGoes).toBe(0);
  });
});

describe('the sprinkler rooms', () => {
  const rooms = [room('office', -4, 0), room('hall', 0, 4)];

  it('cameras go blind only in the rain rooms', () => {
    const cams = [
      { id: 'in_a', pos: [-2, 2.1, 1] as Vec3Tuple },
      { id: 'in_b', pos: [3, 2.1, -1] as Vec3Tuple },
      { id: 'dock', pos: [6, 2.1, 0] as Vec3Tuple },
      { id: 'over_the_ceiling', pos: [3, 3, 0] as Vec3Tuple },
    ];
    expect(camerasInRooms(cams, rooms).map((c) => c.id)).toEqual(['in_a', 'in_b']);
  });

  it('the rain masks noise x0.5 in a room while it runs, read at the listener or the noise, and once', () => {
    let on = false;
    const zones = rainZones(rooms, () => on);
    const nw = new NoiseWindows(zones);
    const noise = { kind: 'step' as const, pos: [2, 0, 0] as Vec3Tuple };
    expect(noiseMasking(nw.zonesNow(), noise, [3, 0, 0])).toBe(1);
    on = true;
    nw.step(DT);
    expect(noiseMasking(nw.zonesNow(), noise, [3, 0, 0])).toBe(FACILITY.sprinklers.mask);
    // A listener out of the rain still hears a noise in it through the rain, and the other way about.
    expect(noiseMasking(nw.zonesNow(), noise, [7, 0, 0])).toBe(FACILITY.sprinklers.mask);
    expect(noiseMasking(nw.zonesNow(), { kind: 'step', pos: [7, 0, 0] }, [3, 0, 0])).toBe(FACILITY.sprinklers.mask);
    expect(noiseMasking(nw.zonesNow(), { kind: 'step', pos: [7, 0, 0] }, [8, 0, 0])).toBe(1);
    expect(maskingAt(nw.zonesNow(), [2, 0, 0])).toBe(FACILITY.sprinklers.mask);
    const h = hear({ kind: 'step', pos: [1, 0, 0], radius: 2, lure: false }, { archetype: 'officer', pos: [1.5, 0, 0], hearing: 1 }, nw.zonesNow());
    expect(h.effectiveRadius).toBeCloseTo(1, 5);
  });

  it('one rain sound stands at the rooms point nearest the listener (P6-020)', () => {
    const rooms = [{ id: 'a', min: [0, 0, 0] as Vec3Tuple, max: [4, 3, 4] as Vec3Tuple }, { id: 'b', min: [6, 0, 0] as Vec3Tuple, max: [9, 3, 4] as Vec3Tuple }];
    expect(nearestRoomPoint(rooms, [1, 1, 1])).toEqual([1, 1, 1]);
    expect(nearestRoomPoint(rooms, [5.5, 1, 2])).toEqual([6, 1, 2]);
    expect(nearestRoomPoint(rooms, [2, 1, 9])).toEqual([2, 1, 4]);
    expect(nearestRoomPoint([], [0, 0, 0])).toBeNull();
  });

  it('the staff leave by the front door except the two nearest the dock posts', () => {
    const plan = {
      route: [[-2, 0, -1], [-3, 0, -3]] as Vec3Tuple[],
      posts: [
        { pos: [7, 0, -1] as Vec3Tuple, yaw: 0 },
        { pos: [7, 0, 0] as Vec3Tuple, yaw: 0 },
      ],
    };
    const staff = [
      { id: 'office', pos: [-3, 0, 0] as Vec3Tuple },
      { id: 'hall', pos: [1, 0, 0] as Vec3Tuple },
      { id: 'east', pos: [4, 0, 0] as Vec3Tuple },
      { id: 'dock', pos: [6.5, 0, -1] as Vec3Tuple },
    ];
    const o = staffOrders(staff, plan);
    expect(o.leave.sort()).toEqual(['hall', 'office']);
    expect(o.post.map((p) => p.id).sort()).toEqual(['dock', 'east']);
    expect(new Set(o.post.map((p) => p.post)).size).toBe(2);
    expect(o.post.find((p) => p.id === 'dock')?.post).toBe(plan.posts[0]);
    // Fewer staff than posts: nobody leaves.
    expect(staffOrders(staff.slice(0, 1), plan)).toMatchObject({ leave: [], post: [{ id: 'office' }] });
    expect(staffOrders([], plan)).toEqual({ leave: [], post: [] });
  });

  it('a room test on its edges', () => {
    expect(inRoom(rooms[0] as FacilityRoom, [-4, 0, 2])).toBe(true);
    expect(inRoom(rooms[0] as FacilityRoom, [-4.01, 0, 2])).toBe(false);
  });
});

describe('the conveyor', () => {
  it('a rat stands on the strip at its top, nowhere else', () => {
    expect(onBelt(BELT, [2, 0.16, 0.2])).toBe(true);
    expect(onBelt(BELT, [2, 0.17, 0.2])).toBe(true);
    expect(onBelt(BELT, [2, 0.3, 0])).toBe(false);
    expect(onBelt(BELT, [2, 0, 0])).toBe(false);
    expect(onBelt(BELT, [2, 0.16, 0.4])).toBe(false);
    expect(onBelt(BELT, [-0.1, 0.16, 0])).toBe(false);
    expect(onBelt(BELT, [4.1, 0.16, 0])).toBe(false);
  });

  it('carries him at 0.4 m/s end to end, on any heading', () => {
    expect(FACILITY.conveyor.speed).toBe(0.4);
    for (const spec of [BELT, { ...BELT, a: [1, 1], b: [1 + 3, 1 + 4] } as BeltSpec]) {
      const f = new BeltField([spec]);
      const L = beltLength(spec);
      const ux = (spec.b[0] - spec.a[0]) / L;
      const uz = (spec.b[1] - spec.a[1]) / L;
      let feet: Vec3Tuple = [spec.a[0] + ux * 0.01, spec.top, spec.a[1] + uz * 0.01];
      let t = 0;
      const first = f.step(DT, feet, true);
      expect(first.boarded?.id).toBe('b');
      for (let i = 0; i < 2000; i++) {
        const s = f.step(DT, feet, true);
        if (s.left) break;
        if (s.carried) feet = s.carried.to;
        t += DT;
      }
      expect(t).toBeCloseTo((L - 0.01) / 0.4, 0);
      expect(Math.hypot(feet[0] - spec.b[0], feet[2] - spec.b[1])).toBeLessThan(0.02);
    }
  });

  it('does not carry him in the air off it, or while he cannot stand', () => {
    const f = new BeltField([BELT]);
    expect(f.step(DT, [2, 0.16, 0], false).carried).toBeNull();
    expect(f.step(DT, null, true).carried).toBeNull();
    expect(f.step(DT, [2, 0.4, 0], true).carried).toBeNull();
  });

  it('carries loose things at its speed, only at its height', () => {
    const f = new BeltField([BELT]);
    expect(f.velocityAt(2, 0.2, 0, 0.04)).toEqual([0.4, 0]);
    expect(f.velocityAt(2, 0.04, 0, 0.04)).toBeNull();
    expect(f.velocityAt(2, 0.6, 0, 0.04)).toBeNull();
    expect(f.velocityAt(2, 0.2, 0.3, 0.04)).toBeNull();
  });

  it('masks steps x0.5 within 1.5 m of its line, and no other noise', () => {
    const z = [beltZone(BELT)];
    const y = BELT.top;
    expect(noiseMasking(z, { kind: 'step', pos: [2, y, 1.4] }, [9, 0, 9])).toBe(0.5);
    expect(noiseMasking(z, { kind: 'step', pos: [3.9, y, -1.4] }, [9, 0, 9])).toBe(0.5);
    expect(noiseMasking(z, { kind: 'step', pos: [2, y, 1.6] }, [9, 0, 9])).toBe(1);
    expect(noiseMasking(z, { kind: 'step', pos: [5.6, y, 0] }, [9, 0, 9])).toBe(1);
    expect(noiseMasking(z, { kind: 'knock', pos: [2, y, 0] }, [9, 0, 9])).toBe(1);
    // Read at the noise: a listener by the belt hears a step made far off as ever.
    expect(noiseMasking(z, { kind: 'step', pos: [9, 0, 9] }, [2, y, 0])).toBe(1);
  });

  it('old zones read as before', () => {
    const zone = { center: [0, 0, 0] as Vec3Tuple, radius: 3, factor: 0.2 };
    expect(noiseMasking([zone], { kind: 'knock', pos: [9, 0, 0] }, [1, 0, 0])).toBe(0.2);
    expect(noiseMasking([zone], { kind: 'knock', pos: [1, 0, 0] }, [9, 0, 0])).toBe(1);
  });
});
