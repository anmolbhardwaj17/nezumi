import { describe, expect, it } from 'vitest';
import { BOT_PROFILES, cueFor, gonzoBotTick, hash01, newBotMem, runClock, type BotArena, type BotView, type GonzoSeen } from './gonzoBot';

/** A round arena like the storm drains' (centre at the origin): the walkway 6 to 7 m out at 0.6 m, two ramps, the valves. */
const ARENA: BotArena = {
  center: [0, 0],
  walk: { r0: 6, r1: 7, top: 0.6, a0: 0.4, a1: 5.9 },
  lane: { min: [-6, -0.6], max: [6, 0.6] },
  ramps: [
    { id: 'ne', a: 2.4, foot: [Math.sin(2.4) * 5.2, 0, Math.cos(2.4) * 5.2], top: [Math.sin(2.4) * 6.4, 0.6, Math.cos(2.4) * 6.4] },
    { id: 'sw', a: 4.4, foot: [Math.sin(4.4) * 5.2, 0, Math.cos(4.4) * 5.2], top: [Math.sin(4.4) * 6.4, 0.6, Math.cos(4.4) * 6.4] },
  ],
  valveB: [Math.sin(4.19) * 6.55, 0.6, Math.cos(4.19) * 6.55],
  valveA: [Math.sin(5.32) * 6.55, 0.6, Math.cos(5.32) * 6.55],
};

const gonzo = (o: Partial<GonzoSeen> = {}): GonzoSeen => ({ pos: [0, 0, 1.5], yaw: Math.PI, act: 'idle', phase: 'hold', t: 0, move: null, alive: true, parried: false, charge: null, junk: null, ...o });
const view = (o: Partial<BotView> = {}): BotView => ({ t: 10, pos: [0, 0, 0], yaw: 0, mode: 'ground', act: 'none', stamina: 1, focus: null, cameraYaw: 0, g: gonzo(), phase: 1, level: 0, valveB: false, grunts: [], ...o });

describe('gonzo boss bot profiles (P5-031)', () => {
  it('has the brief reaction times and more mistakes down the profiles', () => {
    expect([BOT_PROFILES.skilled.react, BOT_PROFILES.average.react, BOT_PROFILES.novice.react]).toEqual([0.2, 0.35, 0.6]);
    expect(BOT_PROFILES.skilled.miss).toBeLessThan(BOT_PROFILES.average.miss);
    expect(BOT_PROFILES.average.miss).toBeLessThan(BOT_PROFILES.novice.miss);
    expect(BOT_PROFILES.exact.react).toBe(0);
  });

  it('rolls each cue once from the seed (the same seed plays the same way, another seed differs)', () => {
    const a = newBotMem(1);
    const b = newBotMem(1);
    const c = newBotMem(2);
    const P = BOT_PROFILES.novice;
    const rolls = (m: ReturnType<typeof newBotMem>): string[] => Array.from({ length: 40 }, (_, i) => cueFor(m, P, 'g:bite', i * 5)).map((q) => `${q.react.toFixed(3)}:${q.fumble}`);
    expect(rolls(a)).toEqual(rolls(b));
    expect(rolls(c)).not.toEqual(rolls(newBotMem(1)));
    // The same instance (its start within 0.3 s) is the same cue.
    const m = newBotMem(3);
    expect(cueFor(m, P, 'g:charge', 4)).toBe(cueFor(m, P, 'g:charge', 4.1));
    // Reactions stay inside the spread; the fumble share is near the profile's.
    let fumbles = 0;
    for (let i = 0; i < 2000; i++) {
      const q = cueFor(m, P, 'g:slam', i);
      expect(q.react).toBeGreaterThanOrEqual(0.6 * 0.75 - 1e-9);
      expect(q.react).toBeLessThanOrEqual(0.6 * 1.25 + 1e-9);
      expect(Math.abs(q.err)).toBeLessThanOrEqual(P.timing + 1e-9);
      if (q.fumble) fumbles++;
    }
    expect(fumbles / 2000).toBeGreaterThan(0.2);
    expect(fumbles / 2000).toBeLessThan(0.3);
    expect(hash01('x')).not.toBe(hash01('y'));
  });

  it('answers his charge only after its reaction time (the skilled bot)', () => {
    const mem = newBotMem(7);
    const charge = { yaw: Math.PI, len: 4, ran: 0 };
    // Gonzo 1.5 m ahead (+z) charging at Haru (yaw pi: toward -z).
    const early = gonzoBotTick(view({ g: gonzo({ act: 'charge', move: 'charge', phase: 'tell', t: 0.05, charge }) }), mem, ARENA, 'skilled');
    expect(early.why).toContain('not seen yet');
    const later = gonzoBotTick(view({ t: 10.4, g: gonzo({ act: 'charge', move: 'charge', phase: 'tell', t: 0.45, charge }) }), mem, ARENA, 'skilled');
    expect(later.why).toBe('off the charge line');
    // The exact profile (P5-028's) answers at once.
    expect(gonzoBotTick(view({ g: gonzo({ act: 'charge', move: 'charge', phase: 'tell', t: 0.05, charge }) }), newBotMem(), ARENA, 'exact').why).toBe('off the charge line');
  });

  it('raises the shield into his bite at the parry time; the helpless bot never blocks', () => {
    const bite = (t: number, phase = 'tell'): GonzoSeen => gonzo({ act: 'bite', move: 'bite', phase, t, pos: [0, 0, 0.45] });
    const m = newBotMem(1);
    expect(gonzoBotTick(view({ t: 20.5, g: bite(0.5) }), m, ARENA, 'exact').block).toBe(false);
    expect(gonzoBotTick(view({ t: 20.99, g: bite(0.99) }), m, ARENA, 'exact').block).toBe(true);
    expect(gonzoBotTick(view({ t: 21.05, g: bite(1.05, 'strike') }), newBotMem(), ARENA, 'helpless').block).toBe(false);
    // Skilled: the raise lands in the 0.2 s perfect window before the snap (1.12 s) for every seed.
    for (let s = 1; s <= 30; s++) {
      const mem = newBotMem(s);
      let raised: number | null = null;
      for (let t = 0; t <= 1.12 && raised === null; t += 1 / 60) {
        if (gonzoBotTick(view({ t: 30 + t, g: bite(t, t < 1 ? 'tell' : 'strike') }), mem, ARENA, 'skilled').block) raised = t;
      }
      expect(raised).not.toBeNull();
      expect(raised as number).toBeGreaterThan(1.12 - 0.2);
      expect(raised as number).toBeLessThan(1.12);
    }
  });

  it('sets out for valve A in phase 2 as soon as the roar called the grunts (P5-100); exact only once they are down', () => {
    const grunt = (alive: boolean) => ({ id: 'g1', pos: [2, 0, 2] as [number, number, number], alive, phase: 'approach', attack: null, strikeIn: null });
    const far = gonzo({ pos: [0, 0, -4] });
    // P5-100: the fairness profiles go while the grunts still stand at the ramp tops (valve A's flood sends them off).
    const up = gonzoBotTick(view({ phase: 2, valveA: false, summoned: 2, grunts: [grunt(true)], g: far }), newBotMem(), ARENA, 'skilled');
    expect(up.why).toMatch(/^back up a ramp/);
    // The exact profile keeps P5-031's rule: not while one still fights, up once they are down.
    const exactUp = gonzoBotTick(view({ phase: 2, valveA: false, summoned: 2, grunts: [grunt(true)], g: far }), newBotMem(), ARENA, 'exact');
    expect(exactUp.why).not.toMatch(/valve A|ramp/);
    const down = gonzoBotTick(view({ phase: 2, valveA: false, summoned: 2, grunts: [grunt(false)], g: far }), newBotMem(), ARENA, 'exact');
    expect(down.why).toMatch(/^back up a ramp/);
    // Before the roar called them (none summoned) it does not go.
    expect(gonzoBotTick(view({ phase: 2, valveA: false, summoned: 0, grunts: [], g: far }), newBotMem(), ARENA, 'skilled').why).not.toMatch(/valve A|ramp/);
    // At the wheel with its prompt: interact held.
    const at = gonzoBotTick(view({ phase: 2, valveA: false, summoned: 3, grunts: [], g: far, pos: [...(ARENA.valveA as [number, number, number])], focus: 'valve_a' }), newBotMem(), ARENA, 'skilled');
    expect(at.interact).toBe(true);
    // A hold cancelled under the held button (no hold under way): let go for a frame, then press again.
    const m = newBotMem();
    const atV = view({ phase: 2, valveA: false, summoned: 3, grunts: [], g: far, pos: [...(ARENA.valveA as [number, number, number])], focus: 'valve_a', hold: null });
    expect(gonzoBotTick(atV, m, ARENA, 'skilled').interact).toBe(true);
    expect(gonzoBotTick({ ...atV, t: atV.t + 0.02, hold: { id: 'valve_a', k: 0.01 } }, m, ARENA, 'skilled').interact).toBe(true);
    expect(gonzoBotTick({ ...atV, t: atV.t + 0.04, hold: null }, m, ARENA, 'skilled').interact).toBe(false);
    expect(gonzoBotTick({ ...atV, t: atV.t + 0.06, hold: null }, m, ARENA, 'skilled').interact).toBe(true);
    // Without the anchor (the P5-028 phase scenarios) it never goes.
    const none = gonzoBotTick(view({ phase: 2, valveA: false, summoned: 3, grunts: [], g: far }), newBotMem(), { ...ARENA, valveA: undefined } as BotArena, 'skilled');
    expect(none.why).not.toMatch(/valve A|ramp/);
  });

  it('lunges into a grunt right after rolling from it (not the exact bot, not with Gonzo close)', () => {
    const g1 = { id: 'g1', pos: [0, 0, 0.6] as [number, number, number], alive: true, phase: 'recover', attack: null, strikeIn: null };
    const far = gonzo({ pos: [0, 0, -4] });
    expect(gonzoBotTick(view({ phase: 2, grunts: [g1], g: far, sinceDodge: 0.05 }), newBotMem(), ARENA, 'skilled').attack).toBe(true);
    expect(gonzoBotTick(view({ phase: 2, grunts: [g1], g: far, sinceDodge: 0.05 }), newBotMem(), ARENA, 'exact').attack).toBe(false);
    expect(gonzoBotTick(view({ phase: 2, grunts: [g1], g: gonzo({ pos: [0, 0, -1] }), sinceDodge: 0.05 }), newBotMem(), ARENA, 'skilled').attack).toBe(false);
  });
});

describe('runClock (P5-104)', () => {
  it('reads the same at the same step whether the run starts 3 s or 515 s into the page', () => {
    // The page's sim time is a float sum of steps: a bite every 0.3 s (18 steps) read from it came a step early or late
    // depending on where the run started. The run clock counts whole steps.
    const at = (start: number): number[] => {
      let steps = start;
      const c = runClock(() => steps);
      const out: number[] = [];
      for (let i = 0; i < 600; i++) {
        steps++;
        out.push(c());
      }
      return out;
    };
    const a = at(173);
    expect(at(30915)).toEqual(a);
    expect(a[17]).toBe(18 / 60);
    // The 0.3 s attack gap in steps is the same at every start: the page sim time's float sum is not.
    let sim = 0;
    const sims: number[] = [];
    for (let i = 0; i < 31000; i++) sims.push((sim += 1 / 60));
    const gaps = (k: number): boolean => (sims[k + 18] as number) - (sims[k] as number) >= 0.3;
    const seen = new Set<boolean>();
    for (let k = 0; k + 18 < sims.length; k += 7) seen.add(gaps(k));
    expect(seen.size).toBe(2);
  });
});

describe('P6-083 the exact bot saves the bar for phase 2 last blows', () => {
  // Gonzo stunned 3 m off on phase 2's last ticks (the blow that floods the arena), the bar low.
  const last = (stamina: number, t: number): BotView =>
    view({ t, phase: 2, stamina, pos: [0, 0, -1.5], g: gonzo({ act: 'stun', t: 0.1, pos: [0, 0, 1.5], health: { ticks: 8, barsLeft: 2, perBar: 6 } }) });
  it('walks (no sprint) to the stunned Gonzo until the bar is back to 0.8, then sprints again', () => {
    const mem = newBotMem(1);
    const a = gonzoBotTick(last(0.2, 10), mem, ARENA, 'exact', { toEnd: true });
    expect(a.why).toBe('to the stunned Gonzo');
    expect(a.sprint).toBe(false);
    expect(gonzoBotTick(last(0.6, 10.1), mem, ARENA, 'exact', { toEnd: true }).sprint).toBe(false);
    expect(gonzoBotTick(last(0.85, 10.2), mem, ARENA, 'exact', { toEnd: true }).sprint).toBe(true);
  });
  it('a checkpoint run (no toEnd) and an earlier bar keep the sprint', () => {
    expect(gonzoBotTick(last(0.2, 10), newBotMem(1), ARENA, 'exact', {}).sprint).toBe(true);
    const early = view({ t: 10, phase: 2, stamina: 0.2, pos: [0, 0, -1.5], g: gonzo({ act: 'stun', t: 0.1, pos: [0, 0, 1.5], health: { ticks: 12, barsLeft: 2, perBar: 6 } }) });
    expect(gonzoBotTick(early, newBotMem(1), ARENA, 'exact', { toEnd: true }).sprint).toBe(true);
  });
});
