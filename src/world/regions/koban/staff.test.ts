import { describe, expect, it } from 'vitest';
import type { GameEvents, Vec3Tuple } from '../../../core/events';
import type { RoutePoint } from '../../../actors/ai/brain';
import type { GuardSeat } from '../../../actors/ai/guard';
import { KobanStaff, STAFF, STAFF_IDS, checkAt, coffeeAt, roundAt, staffGap, stretchAt, type StaffGuardView, type StaffLayout } from './staff';
import { KOBAN_ANCHORS, OFFICER_LANES } from './layout';
import { writeStatic } from './monitorStatic';

const spot = (n: string): { pos: Vec3Tuple; yaw: number } => {
  const a = KOBAN_ANCHORS[n];
  if (!a) throw new Error(n);
  return { pos: [...a.pos], yaw: a.yaw };
};
const seat = (n: string): GuardSeat => ({ ...spot(n), seat: 0.48, counter: 0.74 });
const LAYOUT: StaffLayout = {
  deskSeat: seat('off_desk'),
  deskWindow: spot('off_desk_window'),
  restA: spot('off_rest_a'),
  restB: spot('off_rest_b'),
  hallE: spot('off_hall_e'),
  hallW: spot('off_hall_w'),
  door: spot('off_door'),
  moriSeat: seat('mori_seat'),
  moriCoffee: spot('mori_coffee'),
  check: spot('off_check'),
  pad: spot('off_pad'),
};

/**
 * A fake world: each guard walks his given route at `speed` m/s along straight lines and waits at each point (the last wait is
 * long), sitting while at his seat with nothing to do.
 */
function fakeWorld(speed = 1.2) {
  const homes: Record<string, { pos: Vec3Tuple; archetype: string }> = {
    [STAFF_IDS.desk]: { pos: LAYOUT.deskSeat.pos, archetype: 'officer' },
    [STAFF_IDS.hallA]: { pos: LAYOUT.restA.pos, archetype: 'officer' },
    [STAFF_IDS.hallB]: { pos: LAYOUT.restB.pos, archetype: 'officer' },
    [STAFF_IDS.door]: { pos: LAYOUT.door.pos, archetype: 'officer' },
    [STAFF_IDS.mori]: { pos: LAYOUT.moriSeat.pos, archetype: 'mori' },
  };
  const g = new Map<string, { view: StaffGuardView; route: RoutePoint[]; wp: number; wait: number; seat: GuardSeat | null }>();
  for (const [id, h] of Object.entries(homes)) g.set(id, { view: { id, archetype: h.archetype, state: 'idle', pos: [...h.pos] }, route: [], wp: 0, wait: 0, seat: null });
  const events: Array<GameEvents['ai:patrol'] & { t: number }> = [];
  const routes: Array<{ t: number; id: string; route: RoutePoint[] }> = [];
  const sits: Array<{ t: number; id: string; seat: GuardSeat | null }> = [];
  const tips: Array<{ t: number; id: string; spots: Vec3Tuple[]; max: number }> = [];
  let t = 0;
  const world = {
    info: () => [...g.values()].map((x) => ({ ...x.view, seated: !!x.seat && Math.hypot(x.view.pos[0] - x.seat.pos[0], x.view.pos[2] - x.seat.pos[2]) < 0.05 })),
    route: (id: string, route: readonly RoutePoint[]) => {
      const x = g.get(id);
      if (!x) return false;
      x.route = route.map((r) => ({ ...r }));
      x.wp = 0;
      x.wait = -1;
      routes.push({ t, id, route: x.route });
      return true;
    },
    sit: (id: string, s: GuardSeat | null) => {
      const x = g.get(id);
      if (!x) return false;
      x.seat = s;
      sits.push({ t, id, seat: s });
      return true;
    },
    tipOff: (id: string, spots: readonly Vec3Tuple[], max?: number) => {
      const x = g.get(id);
      if (!x) return false;
      tips.push({ t, id, spots: spots.map((p) => [...p] as Vec3Tuple), max: max ?? 0 });
      return true;
    },
    emit: (e: GameEvents['ai:patrol']) => void events.push({ ...e, t }),
  };
  const move = (dt: number): void => {
    t += dt;
    for (const x of g.values()) {
      const p = x.route[x.wp];
      if (!p) continue;
      const dx = p.pos[0] - x.view.pos[0];
      const dz = p.pos[2] - x.view.pos[2];
      const d = Math.hypot(dx, dz);
      if (d > 1e-3) {
        const k = Math.min(1, (speed * dt) / d);
        x.view.pos = [x.view.pos[0] + dx * k, 0, x.view.pos[2] + dz * k];
        continue;
      }
      if (x.wait < 0) x.wait = p.wait ?? 3;
      x.wait -= dt;
      if (x.wait <= 0 && x.wp < x.route.length - 1) {
        x.wp++;
        x.wait = -1;
      }
    }
  };
  return { world, move, events, routes, sits, tips, guards: g, now: () => t };
}

const run = (seconds: number, opts: { speed?: number; before?: (staff: KobanStaff, t: number) => void } = {}) => {
  const f = fakeWorld(opts.speed);
  const staff = new KobanStaff(f.world, LAYOUT);
  const dt = 1 / 30;
  for (let i = 0; i < seconds / dt; i++) {
    opts.before?.(staff, f.now());
    f.move(dt);
    staff.step(dt);
  }
  return { ...f, staff };
};

describe('koban staff (P5-019): schedules', () => {
  it('the desk sitter stretches every 40 to 60 s, seeded and not all the same', () => {
    const gaps = Array.from({ length: 40 }, (_, k) => staffGap(STAFF_IDS.desk, 'stretch', k, STAFF.stretch.min, STAFF.stretch.max));
    for (const g of gaps) {
      expect(g).toBeGreaterThanOrEqual(40);
      expect(g).toBeLessThanOrEqual(60);
    }
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(8);
    expect(stretchAt(0)).toBe(gaps[0]);
    expect(stretchAt(1) - stretchAt(0)).toBeCloseTo(gaps[1] as number, 9);
    expect(staffGap(STAFF_IDS.desk, 'stretch', 3, 40, 60)).toBe(gaps[3]);
  });

  it('the hall pair take turns on the round (the swap), one every 90 s', () => {
    expect(roundAt(0)).toEqual({ t: STAFF.round.first, who: STAFF_IDS.hallA });
    expect(roundAt(1)).toEqual({ t: STAFF.round.first + 90, who: STAFF_IDS.hallB });
    expect(roundAt(2).who).toBe(STAFF_IDS.hallA);
  });

  it("Mori's coffee run comes 35 s in, then every 70 to 90 s", () => {
    expect(coffeeAt(0)).toBe(35);
    for (let k = 1; k < 20; k++) {
      const gap = coffeeAt(k) - coffeeAt(k - 1);
      expect(gap).toBeGreaterThanOrEqual(70);
      expect(gap).toBeLessThanOrEqual(90);
    }
  });

  it('the blind check leaves 20 s after the blind', () => {
    expect(STAFF.check.delay).toBe(20);
    expect(checkAt(100)).toBe(120);
  });

  it('the lanes name every spot the schedule uses', () => {
    const named = new Set(Object.values(OFFICER_LANES).flat());
    for (const n of ['off_desk', 'off_desk_window', 'off_rest_a', 'off_rest_b', 'off_hall_e', 'off_hall_w', 'off_door', 'off_check', 'off_pad', 'mori_seat', 'mori_coffee']) expect(named.has(n), n).toBe(true);
  });
});

describe('koban staff (P5-019): the controller', () => {
  it('the desk sitter stands, walks to the window, waits and sits again; the next stretch is 40 to 60 s after the last', () => {
    const r = run(stretchAt(1) + 2);
    const st = r.events.filter((e) => e.id === STAFF_IDS.desk);
    const stretches = st.filter((e) => e.phase === 'stretch');
    expect(stretches.length).toBe(2);
    expect(stretches[0]?.t).toBeCloseTo(stretchAt(0), 1);
    expect(stretches[1]?.t).toBeCloseTo(stretchAt(1), 1);
    // Up off the seat at the stretch, the seat given back once clear of it, sat again before the next.
    const firstSits = r.sits.filter((s) => s.id === STAFF_IDS.desk);
    expect(firstSits[0]?.seat).toBeNull();
    expect(firstSits[1]?.seat?.pos).toEqual(LAYOUT.deskSeat.pos);
    const sat = st.find((e) => e.phase === 'sit');
    expect(sat).toBeDefined();
    expect((sat?.t ?? 0) - (stretches[0]?.t ?? 0)).toBeGreaterThan(STAFF.stretch.hold);
    expect(sat?.t ?? 0).toBeLessThan(stretches[1]?.t ?? 0);
    const route = r.routes.find((x) => x.id === STAFF_IDS.desk && x.t > 1)?.route;
    expect(route?.[0]?.pos).toEqual(LAYOUT.deskWindow.pos);
    expect(route?.[0]?.wait).toBe(STAFF.stretch.hold);
  });

  it('the pair swap: A walks the first round, B the second, each to the east end, the west end and back to his counter spot', () => {
    const r = run(roundAt(1).t + 30);
    const swaps = r.events.filter((e) => e.phase === 'swap');
    expect(swaps.map((e) => e.id)).toEqual([STAFF_IDS.hallA, STAFF_IDS.hallB]);
    expect(swaps[0]?.t).toBeCloseTo(roundAt(0).t, 1);
    expect(swaps[1]?.t).toBeCloseTo(roundAt(1).t, 1);
    const a = r.routes.find((x) => x.id === STAFF_IDS.hallA && x.t > 1)?.route ?? [];
    expect(a.map((p) => p.pos)).toEqual([LAYOUT.hallE.pos, LAYOUT.hallW.pos, LAYOUT.restA.pos]);
    expect(r.events.some((e) => e.id === STAFF_IDS.hallA && e.phase === 'back')).toBe(true);
  });

  it('Mori goes for coffee (stands, pours at the urn, sits again) and looks round from his chair between runs', () => {
    const r = run(coffeeAt(0) + 40);
    const m = r.events.filter((e) => e.id === STAFF_IDS.mori);
    const coffee = m.find((e) => e.phase === 'coffee');
    expect(coffee?.t).toBeCloseTo(35, 1);
    expect(coffee?.at).toEqual(LAYOUT.moriCoffee.pos.map((v) => Number(v.toFixed(3))));
    expect(m.some((e) => e.phase === 'sit' && e.t > (coffee?.t ?? 0) + STAFF.coffee.pour)).toBe(true);
    const looks = m.filter((e) => e.phase === 'look');
    expect(looks.length).toBeGreaterThanOrEqual(1);
    expect(looks[0]?.t).toBeGreaterThanOrEqual(STAFF.look.min - 0.05);
    // A look turns the chair and turns it back.
    const turned = r.sits.find((s) => s.id === STAFF_IDS.mori && s.seat && Math.abs(s.seat.yaw - LAYOUT.moriSeat.yaw) > 1);
    expect(turned).toBeDefined();
    expect(r.sits.some((s) => s.id === STAFF_IDS.mori && s.t > (turned?.t ?? 0) && s.seat?.yaw === LAYOUT.moriSeat.yaw)).toBe(true);
  });

  it('a blind sends one of the pair to the camera room 20 s later, and he reports there and back', () => {
    let blinded = -1;
    const r = run(80, {
      before: (staff, t) => {
        if (blinded < 0 && t >= 5) {
          blinded = t;
          staff.blind();
        }
      },
    });
    const check = r.events.find((e) => e.phase === 'check');
    expect(check).toBeDefined();
    expect((check?.t ?? 0) - blinded).toBeGreaterThanOrEqual(20 - 0.05);
    expect((check?.t ?? 0) - blinded).toBeLessThan(20 + 0.1);
    expect([STAFF_IDS.hallA, STAFF_IDS.hallB]).toContain(check?.id);
    const checked = r.events.find((e) => e.phase === 'checked');
    expect(checked?.id).toBe(check?.id);
    expect(Math.hypot((checked?.at?.[0] ?? 0) - LAYOUT.check.pos[0], (checked?.at?.[2] ?? 0) - LAYOUT.check.pos[2])).toBeLessThan(STAFF.arrive);
    expect(r.events.some((e) => e.id === check?.id && e.phase === 'back' && e.t > (checked?.t ?? 0) + STAFF.check.look)).toBe(true);
    // Once only.
    expect(r.events.filter((e) => e.phase === 'check').length).toBe(1);
    expect(r.staff.snapshot().checked).toBe(check?.id);
  });

  it('the alarm sends the nearest officer to search the keypad (never Mori), one at a time', () => {
    const f = fakeWorld();
    const staff = new KobanStaff(f.world, LAYOUT);
    staff.step(1 / 30);
    // Move the door watcher next to the pad: he is the nearest officer now (Mori is nearer still and stays put).
    const door = f.guards.get(STAFF_IDS.door);
    const mori = f.guards.get(STAFF_IDS.mori);
    if (!door || !mori) throw new Error('no guards');
    door.view.pos = [LAYOUT.pad.pos[0] + 1, 0, LAYOUT.pad.pos[2]];
    mori.view.pos = [LAYOUT.pad.pos[0] + 0.2, 0, LAYOUT.pad.pos[2]];
    expect(staff.alarm(LAYOUT.pad.pos)).toBe(STAFF_IDS.door);
    const ev = f.events.find((e) => e.phase === 'dispatch');
    expect(ev?.id).toBe(STAFF_IDS.door);
    // A search of the spot beside the pad and the pad itself (his senses wide awake), then home.
    const tip = f.tips[f.tips.length - 1];
    expect(tip?.id).toBe(STAFF_IDS.door);
    expect(tip?.spots).toEqual([LAYOUT.pad.pos, LAYOUT.pad.pos]);
    expect(tip?.max).toBe(STAFF.alarm.search);
    expect(f.routes[f.routes.length - 1]?.route[0]?.pos).toEqual(LAYOUT.door.pos);
    expect(staff.alarm(LAYOUT.pad.pos)).toBeNull();
  });

  it('a man who is not calm is left alone (his job waits)', () => {
    const f = fakeWorld();
    const staff = new KobanStaff(f.world, LAYOUT);
    const desk = f.guards.get(STAFF_IDS.desk);
    if (!desk) throw new Error('no desk');
    desk.view.state = 'search';
    for (let i = 0; i < (stretchAt(0) + 5) * 30; i++) {
      f.move(1 / 30);
      staff.step(1 / 30);
    }
    expect(f.events.some((e) => e.id === STAFF_IDS.desk && e.phase === 'stretch')).toBe(false);
    desk.view.state = 'patrol';
    staff.step(1 / 30);
    expect(f.events.some((e) => e.id === STAFF_IDS.desk && e.phase === 'stretch')).toBe(true);
  });

  it('hold stops new jobs; the clock can be staged', () => {
    const f = fakeWorld();
    const staff = new KobanStaff(f.world, LAYOUT);
    staff.hold(true);
    for (let i = 0; i < 120 * 30; i++) staff.step(1 / 30);
    expect(f.events.length).toBe(0);
    staff.hold(false);
    staff.setClock(roundAt(0).t - 0.01);
    staff.step(0.02);
    expect(f.events.some((e) => e.phase === 'swap')).toBe(true);
  });
});

describe('koban monitor static (P5-019)', () => {
  it('is grey snow that changes every frame and is the same for the same frame', () => {
    const a = new Uint8Array(64 * 48 * 4);
    const b = new Uint8Array(64 * 48 * 4);
    writeStatic(a, 64, 48, 3);
    writeStatic(b, 64, 48, 3);
    expect(a).toEqual(b);
    writeStatic(b, 64, 48, 4);
    let diff = 0;
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i] !== b[i]) diff++;
      sum += a[i] as number;
      expect(Math.abs((a[i] as number) - (a[i + 1] as number))).toBe(0);
      expect(a[i + 3]).toBe(255);
    }
    expect(diff / (64 * 48)).toBeGreaterThan(0.8);
    const mean = sum / (64 * 48);
    expect(mean).toBeGreaterThan(70);
    expect(mean).toBeLessThan(200);
  });
});
