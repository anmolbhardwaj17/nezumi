import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { defaultBindings } from '../../core/input';
import { failToast, ALLY_HURT, countsAsCaught } from '../../missions/runtime/retry';
import { ALLY, AllyBrain, type AllyEvent, type AllyWorld } from './ally';
import { ALLY_HINT, hudStateOf } from './allySystem';
import type { LeaderFrame } from './follower';
import { GuardSystem } from './guards';
import type { EscortTarget, GuardEnv, PlayerView } from './guard';
import { notRatNoise } from './hearing';

const DT = 1 / 60;
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** An open floor at y 0 (every way a straight run) unless `clear` says otherwise. */
const openWorld = (clear: (a: Vec3Tuple, b: Vec3Tuple) => boolean = () => true): AllyWorld => ({ route: (a, b) => (clear(a, b) ? [b] : null), ground: () => 0 });

const frame = (pos: Vec3Tuple, yaw: number, mode: string, speed: number, moving: boolean): LeaderFrame => ({ pos: [...pos], yaw, mode, speed: moving ? speed : 0, sneaking: false, sprinting: speed > 2, airJumps: 1, hidden: false, lineRadius: null });

/** Haru and Ginko on a headless floor: `walk` moves Haru (recording the trail), `hold` stands him still. */
function rig(world: AllyWorld = openWorld()) {
  const b = new AllyBrain(world);
  let pos: Vec3Tuple = [0, 0, 0];
  let yaw = 0;
  let mode = 'ground';
  b.start([0, 0, -1.0], 0, pos);
  const events: Array<AllyEvent & { t: number }> = [];
  let t = 0;
  const outs: Array<{ t: number; gap: number; pos: Vec3Tuple; state: string; rate: number }> = [];
  const tick = (moving: boolean, speed: number): void => {
    const f = frame(pos, yaw, mode, speed, moving);
    b.follower.trail.record(f, DT);
    const o = b.step(DT, f);
    t += DT;
    for (const e of o.allyEvents) events.push({ ...e, t });
    outs.push({ t, gap: o.gap, pos: [...o.pos], state: o.ally, rate: o.rate });
  };
  const walk = (to: Vec3Tuple, speed = 1.1, m = 'ground'): void => {
    mode = m;
    const dx = to[0] - pos[0];
    const dy = to[1] - pos[1];
    const dz = to[2] - pos[2];
    const d = Math.hypot(dx, dy, dz);
    if (Math.hypot(dx, dz) > 1e-6) yaw = Math.atan2(dx, dz);
    const n = Math.max(1, Math.ceil(d / (speed * DT)));
    for (let k = 1; k <= n; k++) {
      pos = [pos[0] + dx / n, pos[1] + dy / n, pos[2] + dz / n];
      tick(true, speed);
    }
  };
  const hold = (s: number): void => {
    for (let i = 0; i < Math.round(s / DT); i++) tick(false, 0);
  };
  return { b, walk, hold, events, outs, now: () => t, haru: () => pos };
}

describe('Ginko the ally (P5-023): follow, wait, distract, block, hurt', () => {
  it('follows 0.8 to 1.6 m behind on a walk and a sprint, and stops 0.8 m+ short of Haru', () => {
    const r = rig();
    r.walk([0, 0, 6]);
    r.walk([3, 0, 9]);
    r.walk([3, 0, 16], 2.6);
    r.hold(2);
    // Once she set off (after the first second), the gap stays inside the band while Haru moves.
    const moving = r.outs.filter((o) => o.t > 1.2 && o.t < r.now() - 2);
    expect(moving.length).toBeGreaterThan(300);
    const gaps = moving.map((o) => o.gap);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(0.78);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(1.6);
    const end = r.outs[r.outs.length - 1]!;
    expect(end.state).toBe('follow');
    expect(end.rate).toBe(0);
    const d = flat(end.pos, r.haru());
    expect(d).toBeGreaterThanOrEqual(0.78);
    expect(d).toBeLessThanOrEqual(1.6);
  });

  it('Wait here holds her where she stands; Follow walks her down his trail after him', () => {
    const r = rig();
    r.walk([0, 0, 3]);
    r.hold(1.5);
    const before = [...r.outs[r.outs.length - 1]!.pos] as Vec3Tuple;
    expect(r.b.hold()).toMatchObject({ ok: true, order: 'wait' });
    r.walk([2, 0, 6]);
    r.walk([2, 0, 9]);
    r.hold(1);
    const still = r.outs.filter((o) => o.t > r.now() - 8);
    for (const o of still) expect(flat(o.pos, before)).toBeLessThan(0.01);
    expect(r.outs[r.outs.length - 1]!.state).toBe('wait');
    expect(r.events.some((e) => e.kind === 'order' && e.order === 'wait')).toBe(true);
    expect(r.b.hold()).toMatchObject({ ok: true, order: 'follow' });
    r.hold(8);
    const end = r.outs[r.outs.length - 1]!;
    expect(end.state).toBe('follow');
    expect(flat(end.pos, r.haru())).toBeLessThanOrEqual(1.6);
    // She walked his trail (through the corner at (2, 6)), not straight to him.
    expect(r.outs.some((o) => flat(o.pos, [2, 0, 6]) < 0.15)).toBe(true);
  });

  it('distract: a run to the marker, a 4 s rattle (a sound every second), the run back to where she left, then on with her order', () => {
    const r = rig();
    r.walk([0, 0, 2]);
    r.hold(1.5);
    const from = [...r.outs[r.outs.length - 1]!.pos] as Vec3Tuple;
    const to: Vec3Tuple = [3, 0, 2.5];
    const t0 = r.now();
    expect(r.b.distract(to)).toEqual({ ok: true });
    r.hold(14);
    const at = (k: string): number => r.events.find((e) => e.kind === k)?.t ?? NaN;
    const run = flat(from, to) / ALLY.distract.speed;
    expect(r.events.find((e) => e.kind === 'go')).toMatchObject({ to, dist: Number(flat(from, to).toFixed(3)) });
    expect(at('rattle_start') - t0).toBeGreaterThan(run - 0.05);
    expect(at('rattle_start') - t0).toBeLessThan(run + 0.1);
    const end = r.events.find((e) => e.kind === 'rattle_end');
    expect(end).toMatchObject({ why: 'time' });
    expect((end?.t ?? 0) - at('rattle_start')).toBeCloseTo(ALLY.distract.rattle, 1);
    expect(r.events.filter((e) => e.kind === 'rattle').length).toBe(4);
    const rejoin = at('rejoin');
    expect(rejoin - (end?.t ?? 0)).toBeCloseTo(run, 0);
    // Back where she left the trail, following again.
    const after = r.outs.find((o) => o.t >= rejoin)!;
    expect(flat(after.pos, from)).toBeLessThan(0.02);
    expect(r.outs[r.outs.length - 1]!.state).toBe('follow');
    // The states in order: go, rattle, back, follow.
    const states = r.events.filter((e) => e.kind === 'state').map((e) => (e as { to: string }).to);
    expect(states.slice(-4)).toEqual(['go', 'rattle', 'back', 'follow']);
    // Busy while away: a second send is refused.
  });

  it('a way round a corner (the owner\'s route): out through the bend, back the same way; a way over 9 m is refused', () => {
    const via: Vec3Tuple = [-1, 0, 1.5];
    const world: AllyWorld = { route: (_a, b) => (b[0] < -5 ? [[-3, 0, 4], [-6, 0, 9]] : [via, b]), ground: () => 0 };
    const r = rig(world);
    r.walk([0, 0, 1]);
    r.hold(1.5);
    expect(r.b.distract([-2, 0, 3])).toEqual({ ok: true });
    r.hold(12);
    const passed = r.outs.filter((o) => flat(o.pos, via) < 0.03).map((o) => o.state);
    expect(passed).toContain('go');
    expect(passed).toContain('back');
    expect(r.b.distract([-6, 0, 9])).toEqual({ ok: false, why: 'too_far' });
  });

  it('a guard who came to look within 2.2 m ends the rattle early; a second send while away is refused', () => {
    const r = rig();
    r.hold(0.5);
    r.b.distract([2, 0, 0]);
    expect(r.b.distract([0, 0, 2])).toEqual({ ok: false, why: 'busy' });
    r.hold(2);
    expect(r.b.state).toBe('rattle');
    r.b.guardNear();
    r.hold(0.1);
    expect(r.events.find((e) => e.kind === 'rattle_end')).toMatchObject({ why: 'guard' });
    expect(r.b.state).toBe('back');
  });

  it('no path: a send through a wall is refused (no_path); a climb Haru took leaves her waiting at its foot with one call', () => {
    const r = rig(openWorld(() => false));
    r.hold(0.5);
    expect(r.b.distract([2, 0, 2])).toEqual({ ok: false, why: 'no_path' });
    r.hold(0.02);
    expect(r.events.some((e) => e.kind === 'refused' && e.why === 'no_path')).toBe(true);
    // Haru walks 2 m, climbs a 0.6 m crate (mode climb), walks on along its top and stays there.
    r.walk([0, 0, 2.5]);
    r.walk([0, 0.6, 2.6], 0.5, 'climb');
    r.walk([0, 0.6, 3.4], 1.1, 'ground');
    r.hold(12);
    expect(r.b.state).toBe('blocked');
    const calls = r.events.filter((e) => e.kind === 'call');
    expect(calls.length).toBe(1);
    // She stands at the climb's foot, well short of it.
    const end = r.outs[r.outs.length - 1]!;
    expect(end.pos[1]).toBeCloseTo(0, 3);
    expect(end.pos[2]).toBeLessThan(2.6);
    // A hop up 0.25 m is fine; 0.3 m is not (the hop rules).
    expect(ALLY.hop.up).toBe(0.25);
  });

  it('P5-090: a fresh spawn next to Haru (a region arrival) is not blocked and does not call, whatever his first frames are', () => {
    // Each arrival: Ginko's spot, Haru's spot, then his first frames (mode, position) as the region settles him.
    const arrivals: Array<{ name: string; ginko: Vec3Tuple; haru: Vec3Tuple; frames: Array<[string, Vec3Tuple]> }> = [];
    const settle = (from: Vec3Tuple, n: number): Array<[string, Vec3Tuple]> => Array.from({ length: n }, (_, k) => ['air', [from[0], from[1] - ((k + 1) / n) * from[1], from[2]] as Vec3Tuple]);
    // No room behind him: she starts on his own spot while he drops the last 3 cm onto the floor.
    arrivals.push({ name: 'on his spot, he settles', ginko: [0, 0.03, 0], haru: [0, 0.03, 0], frames: settle([0, 0.03, 0], 6) });
    // 0.9 m behind on the floor, he lands from 12 cm (her trail starts on her own spot), then walks 0.4 m on.
    arrivals.push({ name: 'behind, he lands from 12 cm', ginko: [0, 0, -0.9], haru: [0, 0.12, 0], frames: [...settle([0, 0.12, 0], 10), ...Array.from({ length: 20 }, (_, k): [string, Vec3Tuple] => ['ground', [0, 0, ((k + 1) / 20) * 0.4]])] });
    // 0.9 m behind, he stands still.
    arrivals.push({ name: 'behind, he stands', ginko: [0, 0, -0.9], haru: [0, 0, 0], frames: [] });
    for (const a of arrivals) {
      const b = new AllyBrain(openWorld());
      b.start([...a.ginko], 0, [...a.haru]);
      const states: string[] = [];
      const calls: AllyEvent[] = [];
      let last: Vec3Tuple = [...a.haru];
      const tick = (mode: string, pos: Vec3Tuple, moving: boolean): void => {
        const f = frame(pos, 0, mode, moving ? 1 : 0, moving);
        b.follower.trail.record(f, DT);
        const o = b.step(DT, f);
        states.push(o.ally);
        calls.push(...o.allyEvents.filter((e) => e.kind === 'call'));
      };
      for (const [mode, pos] of a.frames) {
        tick(mode, pos, true);
        last = pos;
      }
      for (let i = 0; i < 180; i++) tick('ground', last, false);
      expect({ name: a.name, blocked: states.includes('blocked'), calls: calls.length }).toEqual({ name: a.name, blocked: false, calls: 0 });
      expect(b.follower.trail.segments.every((g) => g.followable)).toBe(true);
    }
  });

  it('hurt: a guard seeing her costs a pip and a 1.2 s flinch (once per 3 s); at 0 pips she is out', () => {
    const r = rig();
    r.hold(0.5);
    expect(r.b.hit('cook')).toBe(true);
    expect(r.b.pips).toBe(2);
    expect(r.b.state).toBe('hurt');
    expect(r.b.hold()).toMatchObject({ ok: false, why: 'hurt' });
    expect(r.b.hit('cook')).toBe(false);
    r.hold(ALLY.hurt.seconds + 0.1);
    expect(r.b.state === 'follow' || r.b.state === 'wait').toBe(true);
    r.hold(ALLY.hurt.cooldown);
    // Hurt on a trip: she turns back.
    r.b.distract([2, 0, 0]);
    r.hold(0.4);
    expect(r.b.hit('cook')).toBe(true);
    r.hold(ALLY.hurt.seconds + 0.05);
    expect(r.b.state).toBe('back');
    r.hold(ALLY.hurt.cooldown);
    expect(r.b.hit('officer')).toBe(true);
    expect(r.b.pips).toBe(0);
    expect(r.b.state).toBe('out');
    r.hold(0.02);
    expect(r.events.find((e) => e.kind === 'out')).toMatchObject({ by: 'officer' });
    expect(r.b.distract([1, 0, 0])).toEqual({ ok: false, why: 'out' });
    // The fail it raises: "Ginko is hurt", not a catch of Haru.
    expect(failToast(ALLY_HURT)).toBe('Ginko is hurt');
    expect(countsAsCaught(ALLY_HURT)).toBe(false);
  });

  it('the HUD words, the one-time hint and the bindings (keyboard, gamepad; no mouse button)', () => {
    expect(hudStateOf('follow')).toBe('following');
    expect(hudStateOf('wait')).toBe('waiting');
    expect(hudStateOf('go')).toBe('distracting');
    expect(hudStateOf('rattle')).toBe('distracting');
    expect(hudStateOf('back')).toBe('distracting');
    expect(hudStateOf('blocked')).toBe('stuck');
    expect(ALLY_HINT.text).toContain('{ally_hold}');
    expect(ALLY_HINT.text).toContain('{ally_distract}');
    const b = defaultBindings();
    expect(b.ally_hold.map((x) => x.source)).toEqual(['key:Digit1', 'pad:b14']);
    expect(b.ally_distract.map((x) => x.source)).toEqual(['key:Digit2', 'pad:b13']);
    expect(notRatNoise({ source: 'ally:ginko' })).toBe(true);
  });
});

describe('Ginko and the guards (headless)', () => {
  /** Guards on a headless bus; Haru far off in the dark; Ginko an ally escort target. */
  function lab(ginko: { pos: Vec3Tuple; light: number; movement?: PlayerView['movement'] }) {
    const bus = new EventBus<GameEvents>();
    const events: Array<{ type: string; data: unknown }> = [];
    bus.onAny((type, data) => void events.push({ type, data }));
    const target = (): EscortTarget => ({ id: 'ginko', pos: ginko.pos, movement: ginko.movement ?? 'walk', scale: 1, hidden: false, light: ginko.light, taken: true, ally: true });
    const env: GuardEnv = {
      player: (): PlayerView | null => ({ pos: [20, 0, 20], movement: 'still', scale: 1, hidden: false }),
      light: () => 0.02,
      occluded: () => false,
      masking: () => [],
      escorts: () => [target()],
    };
    const anchors: Record<string, { pos: Vec3Tuple; yaw: number }> = { near: { pos: [0, 0, 4], yaw: Math.PI }, far: { pos: [0, 0, -7], yaw: 0 } };
    const guards = new GuardSystem(bus, null, null, new THREE.Scene(), (n) => anchors[n] ?? null, env);
    for (const id of ['near', 'far']) expect(guards.spawn({ id, archetype: 'night_cook', at: id, route: [{ anchor: id, wait: 9999, look: false, yaw: anchors[id]!.yaw }] }).guard).toBeTruthy();
    const run = (s: number): void => {
      for (let i = 0; i < Math.round(s / DT); i++) guards.step(DT);
    };
    return { bus, events, guards, run };
  }

  it('the rattle sends a guard within 6 m to look (reason rattle); one 7 m off stays', () => {
    const L = lab({ pos: [30, 0, 30], light: 0 });
    L.run(0.2);
    const heard = L.guards.bang([0, 0, 0], ALLY.distract.lookRadius, 'rattle');
    expect(heard.find((h) => h.id === 'near')?.did).toBe('look');
    expect(heard.some((h) => h.id === 'far')).toBe(false);
    const st = L.events.find((e) => e.type === 'ai:state' && (e.data as { id: string }).id === 'near');
    expect(st?.data).toMatchObject({ to: 'investigate', reason: 'rattle' });
    L.run(6);
    const p = L.guards.info('near')[0]!.pos;
    expect(Math.hypot(p[0], p[2])).toBeLessThan(1.0);
  });

  it('a guard who sees Ginko in his light names her (escort_spotted id ginko); his catch is escort:grabbed, never pup_lost', () => {
    const L = lab({ pos: [0, 0, 2.2], light: 0.9 });
    L.run(12);
    const spotted = L.events.filter((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'escort_spotted');
    expect(spotted.length).toBeGreaterThan(0);
    expect((spotted[0]!.data as { data: { id?: string } }).data.id).toBe('ginko');
    const grabbed = L.events.find((e) => e.type === 'escort:grabbed');
    expect(grabbed?.data).toMatchObject({ id: 'ginko' });
    expect(L.events.some((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'pup_lost')).toBe(false);
    expect(L.events.some((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'caught')).toBe(false);
  });
});
