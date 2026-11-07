import { describe, expect, it } from 'vitest';
import { gustSchedule, gustStateAt } from './gusts';
import { bandHalf, NO_TAIL_INPUT, TAIL_HOLD, TailHold, tailPull, tautPath, type TailEvent, type TailInput, type TailLip } from './tailHold';
import { ROOF_GUSTS } from '../world/regions/kurosawa_hq/layout';

const DT = 1 / 60;
const zone = ROOF_GUSTS[0] as (typeof ROOF_GUSTS)[number];

type Bot = (st: TailHold, t: number) => Partial<TailInput>;

/** From the hold's first step, `sec` s of `bot`. The region clock starts at `clock`. */
function atHold(): TailHold {
  const st = new TailHold();
  st.start();
  st.step(DT, { ...NO_TAIL_INPUT, hanging: true });
  st.step(DT, { ...NO_TAIL_INPUT, press: true, down: true });
  for (let i = 0; i < TAIL_HOLD.fire * 60 + 1; i++) st.step(DT, { ...NO_TAIL_INPUT, down: true });
  expect(st.phase).toBe('hold');
  return st;
}

function run(st: TailHold, sec: number, bot: Bot, clock = 0): TailEvent[] {
  const out: TailEvent[] = [];
  const n = Math.round(sec * 60);
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    out.push(...st.step(DT, { ...NO_TAIL_INPUT, down: true, gust: gustStateAt(zone, clock + t).level, ...bot(st, t) }));
    if (st.phase !== 'hold') break;
  }
  return out;
}

const types = (e: readonly TailEvent[]): string[] => e.map((x) => x.type);

/** A player on a key: steers back toward the middle as he sees the needle `lag` s ago, digital, with a dead zone. */
function keyBot(lag: number, dead: number): Bot {
  const seen: number[] = [];
  return (st) => {
    seen.push(st.needle);
    const n = seen[Math.max(0, seen.length - 1 - Math.round(lag * 60))] as number;
    const off = n - 0.5;
    return { steer: Math.abs(off) < dead ? 0 : -Math.sign(off) };
  };
}

/** A novice: when the needle he saw `lag` s ago is `at` off the middle, a 0.15 s tap of the key, then a 0.2 s rest. */
function tapBot(lag: number, at: number): Bot {
  const seen: number[] = [];
  let tap = 0;
  let rest = 0;
  let dir = 0;
  return (st) => {
    seen.push(st.needle);
    const n = seen[Math.max(0, seen.length - 1 - Math.round(lag * 60))] as number;
    if (tap > 0) tap -= DT;
    else if (rest > 0) rest -= DT;
    else if (Math.abs(n - 0.5) > at) {
      dir = -Math.sign(n - 0.5);
      tap = 0.15;
      rest = 0.2;
    }
    return { steer: tap > 0 ? dir : 0 };
  };
}

describe('tail hold: the window', () => {
  it('opens when he hangs, a press in the 3 s fires, the line holds after its flight', () => {
    const st = new TailHold();
    expect(types(st.start())).toEqual(['slip']);
    expect(st.step(DT, NO_TAIL_INPUT)).toEqual([]);
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, hanging: true }))).toEqual(['window']);
    for (let i = 0; i < 2.9 * 60; i++) expect(st.step(DT, NO_TAIL_INPUT)).toEqual([]);
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, press: true, down: true }))).toEqual(['fired']);
    const evs: TailEvent[] = [];
    for (let i = 0; i < 20; i++) evs.push(...st.step(DT, { ...NO_TAIL_INPUT, down: true }));
    expect(types(evs)).toEqual(['caught']);
    expect(st.phase).toBe('hold');
  });
  it('a miss at 3 s is no fail: he comes back up and slips again, and a press then works', () => {
    const st = new TailHold();
    st.start();
    st.step(DT, { ...NO_TAIL_INPUT, hanging: true });
    let evs: TailEvent[] = [];
    let steps = 0;
    while (evs.length === 0) {
      evs = st.step(DT, NO_TAIL_INPUT);
      steps++;
    }
    expect(types(evs)).toEqual(['missed']);
    expect(steps).toBe(180);
    expect(st.phase).toBe('replay');
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, back: true }))).toEqual(['slip']);
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, hanging: true }))).toEqual(['window']);
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, press: true }))).toEqual(['fired']);
  });
  it('never replays forever: after 3 misses the window waits for the press, and a press a minute on still fires', () => {
    const st = new TailHold();
    st.start();
    let slips = 1;
    for (let round = 0; round < 3; round++) {
      st.step(DT, { ...NO_TAIL_INPUT, hanging: true });
      for (let i = 0; i < 180; i++) st.step(DT, NO_TAIL_INPUT);
      expect(st.phase).toBe('replay');
      st.step(DT, { ...NO_TAIL_INPUT, back: true });
      slips++;
    }
    expect(st.misses).toBe(3);
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, hanging: true }))).toEqual(['window']);
    expect(st.patient).toBe(true);
    expect(st.windowLeft).toBeNull();
    for (let i = 0; i < 60 * 60; i++) expect(st.step(DT, NO_TAIL_INPUT)).toEqual([]);
    expect(st.phase).toBe('window');
    expect(slips).toBe(4);
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, press: true }))).toEqual(['fired']);
  });
  it('a knocked out Haru cannot lose the window: its clock holds, and a press does nothing until he can act', () => {
    const st = new TailHold();
    st.start();
    st.step(DT, { ...NO_TAIL_INPUT, hanging: true });
    for (let i = 0; i < 400; i++) st.step(DT, { ...NO_TAIL_INPUT, canAct: false, press: true });
    expect(st.phase).toBe('window');
    expect(st.t).toBe(0);
  });
  it('a press on the very step he hangs counts', () => {
    const st = new TailHold();
    st.start();
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, hanging: true, press: true }))).toEqual(['window', 'fired']);
  });
});

describe('tail hold: the band, the needle and the gusts', () => {
  it('the band is 30 percent wide, 50 once Tetsu has the line', () => {
    expect(bandHalf(0) * 2).toBeCloseTo(0.3);
    expect(bandHalf(7.99) * 2).toBeCloseTo(0.3);
    expect(bandHalf(8 + TAIL_HOLD.band.widen) * 2).toBeCloseTo(0.5);
  });
  it('a gust pulls the needle and a full stick always beats every pull together', () => {
    expect(tailPull(0, 1)).toBeGreaterThan(tailPull(0, 0) + 0.5);
    let max = 0;
    for (let t = 0; t < 12; t += 0.01) max = Math.max(max, tailPull(t, 1));
    expect(max).toBeLessThan(TAIL_HOLD.needle.speed);
  });
  it('the gust comes from the region clock: two clocks 1 s apart differ, the same clock is the same run', () => {
    const go = (clock: number): number => {
      const st = atHold();
      run(st, 11, () => ({ steer: 0 }), clock);
      return st.needle + st.stamina;
    };
    let a = 0;
    let b = 1;
    for (let c = 0; c < 20 && Math.abs(a - b) < 1e-6; c += 1) {
      a = go(c);
      b = go(c + 1);
    }
    expect(Math.abs(a - b)).toBeGreaterThan(1e-6);
    expect(go(3)).toBe(go(3));
  });
  it('the numbers come out the same on a slower step: 8 s and 12 s are sim time', () => {
    const go = (h: number): { tetsu: number; up: number } => {
      const st = new TailHold();
      st.start();
      st.step(h, { ...NO_TAIL_INPUT, hanging: true });
      st.step(h, { ...NO_TAIL_INPUT, press: true, down: true });
      while (st.phase === 'fire') st.step(h, { ...NO_TAIL_INPUT, down: true });
      let t = 0;
      let tetsu = 0;
      let up = 0;
      while (up === 0) {
        t += h;
        for (const e of st.step(h, { ...NO_TAIL_INPUT, down: true, steer: 0 })) {
          if (e.type === 'tetsu') tetsu = t;
          if (e.type === 'shiro_pulled_up') up = t;
        }
        st.stamina = 1;
      }
      return { tetsu, up };
    };
    for (const h of [1 / 60, 1 / 30, 1 / 120]) {
      const r = go(h);
      expect(r.tetsu).toBeCloseTo(8, 1);
      expect(r.up).toBeCloseTo(12, 1);
    }
  });
});

describe('tail hold: stamina, Tetsu, the two ends', () => {
  it('drains 1/8 a second outside the band and refills slowly inside', () => {
    const st = atHold();
    st.needle = 0.95;
    run(st, 2, () => ({ steer: 0 }));
    expect(st.stamina).toBeCloseTo(1 - 2 / 8, 1);
    const low = st.stamina;
    st.needle = 0.5;
    st.vel = 0;
    run(st, 1, () => ({ steer: -0.05 }));
    expect(st.stamina).toBeGreaterThan(low);
    expect(st.stamina - low).toBeLessThan(TAIL_HOLD.stamina.drain);
  });
  it('a held band run: Tetsu at 8 s, the band widens, pulled up at 12 s, stamina never down', () => {
    const st = atHold();
    const bot = keyBot(0, 0.04);
    const evs = run(st, 13, (s, t) => ({ ...bot(s, t), gust: 0 }));
    expect(types(evs)).toEqual(['tetsu', 'shiro_pulled_up']);
    expect((evs[0] as TailEvent).held).toBeCloseTo(8, 1);
    expect((evs[1] as TailEvent).held).toBeCloseTo(12, 1);
    expect(st.stamina).toBeGreaterThan(0.9);
    expect(st.phase).toBe('pull');
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, up: true }))).toEqual(['done']);
  });
  it('out of the band for 8 s he lets go, says stamina low first, and the phase restarts with everything back', () => {
    const st = atHold();
    st.needle = 0.95;
    const evs = run(st, 9, () => ({ steer: 0.5 }));
    expect(types(evs)).toEqual(['stamina_low', 'tetsu', 'let_go']);
    expect(st.phase).toBe('drop');
    const next: TailEvent[] = [];
    for (let i = 0; i < TAIL_HOLD.drop * 60 + 2; i++) next.push(...st.step(DT, NO_TAIL_INPUT));
    expect(types(next)).toEqual(['restart']);
    expect(st).toMatchObject({ phase: 'slip', stamina: 1, held: 0, needle: 0.5, letGoes: 1, misses: 0 });
    expect(types(st.step(DT, { ...NO_TAIL_INPUT, hanging: true }))).toEqual(['window']);
  });
  it('no stick at all never wins, whatever the gusts: he lets go before 12 s at every clock', () => {
    const period = gustSchedule(zone);
    expect(period).toBeTruthy();
    let last = 0;
    for (let c = 0; c < 120; c += 0.25) {
      const st = atHold();
      const evs = run(st, 13, () => ({ steer: 0 }), c);
      expect(types(evs)).toContain('let_go');
      last = Math.max(last, (evs.find((e) => e.type === 'let_go') as TailEvent).held);
    }
    expect(last).toBeLessThan(12);
  });
  it('a loose grip stops the clock and drains, a fresh hold goes on from there', () => {
    const st = atHold();
    run(st, 2, () => ({ steer: -0.1 }));
    const held = st.held;
    const stam = st.stamina;
    run(st, 1, () => ({ down: false, steer: -0.1 }));
    expect(st.held).toBeCloseTo(held, 5);
    expect(st.stamina).toBeCloseTo(stam - 1 / 8, 2);
    expect(st.gripped).toBe(false);
    run(st, 1, () => ({ steer: -0.1 }));
    expect(st.held).toBeGreaterThan(held + 0.9);
  });
});

describe('tail hold: the hold toggle', () => {
  const press = (st: TailHold): TailEvent[] => st.step(DT, { ...NO_TAIL_INPUT, press: true, toggle: true, down: true });
  it('a press grips for good: with the toggle on, 12 s needs no button down', () => {
    const st = new TailHold();
    st.start();
    st.step(DT, { ...NO_TAIL_INPUT, hanging: true, toggle: true });
    press(st);
    while (st.phase === 'fire') st.step(DT, { ...NO_TAIL_INPUT, toggle: true });
    const bot = keyBot(0, 0.04);
    const evs = run(st, 13, (s, t) => ({ ...bot(s, t), toggle: true, down: false, gust: 0 }));
    expect(types(evs)).toEqual(['tetsu', 'shiro_pulled_up']);
  });
  it('a press eases off and a press grips again', () => {
    const st = new TailHold();
    st.start();
    st.step(DT, { ...NO_TAIL_INPUT, hanging: true, toggle: true });
    press(st);
    while (st.phase === 'fire') st.step(DT, { ...NO_TAIL_INPUT, toggle: true });
    run(st, 1, () => ({ toggle: true, down: false, steer: -0.1 }));
    expect(st.gripped).toBe(true);
    press(st);
    expect(st.gripped).toBe(false);
    const held = st.held;
    run(st, 0.5, () => ({ toggle: true, down: false, steer: -0.1 }));
    expect(st.held).toBe(held);
    press(st);
    expect(st.gripped).toBe(true);
  });
});

describe('tail hold: winnable with the worst gust timing', () => {
  it('a key player with a 0.3 s lag wins at every region clock over two minutes, with stamina to spare', () => {
    let worst = 1;
    let wins = 0;
    let n = 0;
    for (let c = 0; c < 120; c += 0.1) {
      const st = atHold();
      const evs = run(st, 13, keyBot(0.3, 0.05), c);
      n++;
      if (types(evs).includes('shiro_pulled_up')) wins++;
      worst = Math.min(worst, st.stamina);
    }
    expect(wins).toBe(n);
    expect(worst).toBeGreaterThan(0.25);
  });
  it('a novice who taps a key 0.15 s at a time, 0.4 s late, only once the needle nears the band edge, still wins at every clock', () => {
    let worst = 1;
    for (let c = 0; c < 120; c += 0.1) {
      const st = atHold();
      const evs = run(st, 13, tapBot(0.4, 0.12), c);
      expect(types(evs)).toContain('shiro_pulled_up');
      worst = Math.min(worst, st.stamina);
    }
    expect(worst).toBeGreaterThan(0.1);
  });
  it('at 8 s of a run lost so far the wider band gives a real way back: 4 s outside before the help is survivable', () => {
    const st = atHold();
    st.stamina = 0.2;
    const evs = run(st, 5, keyBot(0.3, 0.05), 0);
    expect(st.stamina).toBeGreaterThan(0);
    expect(types(evs).includes('let_go')).toBe(false);
  });
});

describe('tautPath: the line over the lip', () => {
  const lip: TailLip = { edge: [20, 0, 2.2], out: [1, 0], y: 0.015, depth: 0.2 };
  const R = 0.002;
  /** The line's height at an x, on the path. */
  const yAt = (pts: readonly (readonly number[])[], x: number): number => {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as readonly number[];
      const b = pts[i] as readonly number[];
      if (x >= (a[0] as number) && x <= (b[0] as number)) {
        const k = (x - (a[0] as number)) / ((b[0] as number) - (a[0] as number));
        return (a[1] as number) + ((b[1] as number) - (a[1] as number)) * k;
      }
    }
    throw new Error('off the path');
  };
  it('a line over the lip stays straight', () => {
    const pts = tautPath([19, 0.5, 2.2], [20.3, 0.3, 2.2], lip, R);
    expect(pts).toHaveLength(2);
  });
  it('a line that would cut the lip bends on it, never under its top, over its whole depth', () => {
    for (const [fy, ty] of [
      [0.1, -0.1],
      [0.05, -0.3],
      [0.04, 0.0],
      [0.012, -0.2],
    ] as const) {
      const pts = tautPath([19.09, fy, 2.2], [20.2, ty, 2.25], lip, R);
      expect(pts.length).toBeGreaterThan(2);
      for (let x = 19.8; x <= 20.0001; x += 0.02) expect(yAt(pts, Math.min(20, x))).toBeGreaterThanOrEqual(lip.y + R - 1e-9);
      expect(pts[0]).toEqual([19.09, fy, 2.2]);
      expect(pts[pts.length - 1]).toEqual([20.2, ty, 2.25]);
    }
  });
});
