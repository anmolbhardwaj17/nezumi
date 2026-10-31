import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { Guard } from './guard';
import { GLANCE, GlanceClock, countingSenses, glanceSeed } from './glance';
import { resolveSpawn, type HumanSpawn } from './spawn';
import { ARCHETYPES } from './tuning';

// P3-011: the Chapter 2 humans as guards. The bagman counts money on his seat with his eyes on the cash and glances up on his
// seeded schedule (deterministic); the customer is an ambient walker who sees and hears nothing and sits at the end of his walk.
const DT = 1 / 60;
const ANCHORS: Record<string, { pos: Vec3Tuple; yaw: number }> = {
  desk_chair: { pos: [0, 0, 0], yaw: 0 },
  door: { pos: [0, 0, -3], yaw: 0 },
  aisle: { pos: [2, 0, -1], yaw: 0 },
  stool: { pos: [2, 0, 1], yaw: Math.PI / 2 },
  post_a: { pos: [0, 0, 0], yaw: 0 },
  post_b: { pos: [2, 0, 0], yaw: 0 },
};
const anchor = (n: string): { pos: Vec3Tuple; yaw: number } | null => ANCHORS[n] ?? null;
const quiet = { player: () => null, light: () => 0, occluded: () => false, masking: () => [] };

const make = (spec: HumanSpawn, bus = new EventBus<GameEvents>()): Guard => {
  const { spawn, missing } = resolveSpawn(spec, anchor);
  if (!spawn) throw new Error(`spawn did not resolve: ${missing.join(',')}`);
  return new Guard(spawn, bus, null, null, null);
};

const BAGMAN: HumanSpawn = { id: 'bagman', archetype: 'bagman', at: 'desk_chair', seat: { at: 'desk_chair', seat: 0.5, counter: 0.72, footZ: 0.38, handZ: 0.42, count: true } };

describe('the bagman counting money (P3-011)', () => {
  it('sits from his spawn data and counts: the counting pose, his eyes on the cash with the counting senses', () => {
    const g = make(BAGMAN);
    for (let i = 0; i < 30; i++) g.step(DT, quiet);
    const info = g.info();
    expect(info.seated).toBe(true);
    expect(g.actor.anim.state).toBe('sit');
    expect(info.counting?.eyesDown).toBe(true);
    // Head bowed over the cash.
    expect(g.actor.anim.pose.headPitch).toBeGreaterThan(0.35);
    const seated = { ...ARCHETYPES.bagman, eyeHeight: 0.5 + 0.74 };
    expect(g.senses()).toEqual(countingSenses(seated));
    g.dispose();
  });

  it('looks up exactly on his seeded schedule (ai:glance at each window, the same every run), full senses while up', () => {
    const run = (): Array<{ t: number; up: boolean; window: number }> => {
      const bus = new EventBus<GameEvents>();
      const out: Array<{ t: number; up: boolean; window: number }> = [];
      const g = make(BAGMAN, bus);
      let t = 0;
      bus.on('ai:glance', (e) => out.push({ t: Number(t.toFixed(4)), up: e.up, window: e.window }));
      let sawFull = false;
      for (let i = 0; i < 60 * 40; i++) {
        t += DT;
        g.step(DT, quiet);
        const c = g.info().counting;
        if (c && c.up && c.lift > 0.9) {
          expect(g.senses().visionHalfAngleDeg).toBe(ARCHETYPES.bagman.visionHalfAngleDeg);
          sawFull = true;
        }
      }
      expect(sawFull).toBe(true);
      g.dispose();
      return out;
    };
    const a = run();
    const b = run();
    expect(a).toEqual(b);
    // The events follow the pure schedule of his id: up at each window's start, down at its end (within a step).
    const ws = new GlanceClock(glanceSeed('bagman')).windowsUntil(50);
    const ups = a.filter((e) => e.up);
    const downs = a.filter((e) => !e.up);
    expect(ups.length).toBe(ws.filter((w) => w.start < 40).length);
    for (const e of ups) expect(Math.abs(e.t - (ws[e.window]?.start ?? -99))).toBeLessThan(DT * 1.5);
    for (const e of downs) expect(Math.abs(e.t - (ws[e.window]?.end ?? -99))).toBeLessThan(DT * 1.5);
  });

  it('a rat walking on the desk off to his side goes unseen while he counts and is noticed once he looks up', () => {
    const g = make(BAGMAN);
    for (let i = 0; i < 10; i++) g.step(DT, quiet);
    // On the desk top, 0.45 m ahead and 0.32 m to his left (by the cigarette box), in the lamp's light.
    const rat = { pos: [0.32, 0.72, 0.45] as Vec3Tuple, movement: 'walk' as const, hidden: false, scale: 1 };
    const lit = { player: () => rat, light: () => 0.9, occluded: () => false, masking: () => [] };
    const first = new GlanceClock(glanceSeed('bagman')).window(0);
    let meterDown = 0;
    let t = 10 * DT;
    while (t < first.start - 0.05) {
      g.step(DT, lit);
      t += DT;
      meterDown = Math.max(meterDown, g.info().meter);
    }
    expect(meterDown).toBeLessThan(0.3);
    let noticed = false;
    while (t < first.end + 0.2 && !noticed) {
      g.step(DT, lit);
      t += DT;
      noticed = g.info().meter >= 0.3;
    }
    expect(noticed).toBe(true);
    g.dispose();
  });

  // P5-074 (Anmol 2026-10-31: "the moment I move, he looks up"): a loud step from above lifts his head at once and says so
  // (why heard, on the event and the snapshot), a sneak's step does not reach him, and once he settles he counts a full window.
  it('a loud step from above makes him look up (why heard); a sneak step does not; he settles into a full counting window', () => {
    const bus = new EventBus<GameEvents>();
    const g = make(BAGMAN, bus);
    const glances: Array<GameEvents['ai:glance']> = [];
    bus.on('ai:glance', (e) => glances.push(e));
    for (let i = 0; i < 30; i++) g.step(DT, quiet);
    expect(g.info().counting?.why).toBeNull();
    expect(g.info().counting?.left).toBeGreaterThan(6);
    // A sneak step on the steel cabinet 1.6 m from him, 1.8 m up (0.35 m x metal 1.4): unheard, the window goes on.
    bus.emit('noise:emit', { kind: 'step', pos: [0.77, 1.8, -1.4], radius: 0.35 * 1.4, surface: 'metal', source: 'player' });
    for (let i = 0; i < 10; i++) g.step(DT, quiet);
    expect(g.info().counting?.eyesDown).toBe(true);
    expect(glances).toEqual([]);
    // A walking step there (1.4 m x 1.4): heard from above, his head comes up now, and the snapshot says why.
    bus.emit('noise:emit', { kind: 'step', pos: [0.77, 1.8, -1.4], radius: 1.4 * 1.4, surface: 'metal', source: 'player' });
    g.step(DT, quiet);
    expect(glances[0]?.up).toBe(true);
    expect(glances[0]?.why).toBe('heard');
    expect(g.info().counting?.why).toBe('heard');
    expect(g.info().counting?.eyesDown).toBe(false);
    // The look up holds, then he goes back to the cash and counts at least GLANCE.count[0] before his next glance.
    let t = 0;
    while (g.info().counting?.why !== null && t < 10) {
      g.step(DT, quiet);
      t += DT;
    }
    const c = g.info().counting;
    expect(c?.why).toBeNull();
    expect(c?.left ?? 0).toBeGreaterThanOrEqual(GLANCE.count[0] - 0.5);
    expect((c?.start ?? 0) - g.info().age).toBeCloseTo(c?.left ?? -1, 1);
    g.dispose();
  });

  it('a spill of steel balls does not call him (not his job)', () => {
    const g = make(BAGMAN);
    for (let i = 0; i < 10; i++) g.step(DT, quiet);
    expect(g.attendSpill([0.5, 0, 0.8], 3, quiet)).toBeNull();
    g.dispose();
  });
});

describe('the customer, an ambient walker (P3-011)', () => {
  const CUSTOMER: HumanSpawn = {
    id: 'customer',
    archetype: 'customer',
    at: 'door',
    mode: 'loop',
    route: [{ anchor: 'aisle', wait: 0.2, look: false }, { anchor: 'stool', wait: 9999, look: false, yaw: Math.PI / 2 }],
    seat: { at: 'stool', seat: 0.47, counter: 0.82, handZ: 0.36 },
  };

  it('walks in, sits at the stool, and never sees, hears or reacts to a rat right in front of him', () => {
    const bus = new EventBus<GameEvents>();
    const states: string[] = [];
    bus.on('ai:state', (e) => states.push(`${e.from}>${e.to}`));
    const g = make(CUSTOMER, bus);
    expect(g.ambient).toBe(true);
    // A rat in full light 0.6 m in front of him the whole time, squeaking.
    const rat = (): { pos: Vec3Tuple; movement: 'sprint'; hidden: boolean; scale: number } => {
      const p = g.info().pos;
      const yaw = g.info().bodyYaw;
      return { pos: [p[0] + Math.sin(yaw) * 0.6, 0, p[2] + Math.cos(yaw) * 0.6], movement: 'sprint', hidden: false, scale: 1 };
    };
    const lit = { player: rat, light: () => 1, occluded: () => false, masking: () => [] };
    let sat = false;
    for (let i = 0; i < 60 * 12 && !sat; i++) {
      g.step(DT, lit);
      if (i % 30 === 0) bus.emit('noise:emit', { kind: 'squeak', pos: rat().pos, radius: 4, source: 'player' });
      expect(g.info().meter).toBe(0);
      sat = g.info().seated === true;
    }
    expect(sat).toBe(true);
    const info = g.info();
    expect(info.ambient).toBe(true);
    expect(Math.hypot(info.pos[0] - 2, info.pos[2] - 1)).toBeLessThan(0.05);
    expect(g.actor.anim.state).toBe('sit');
    expect(g.cone.describe().drawn).toBe(false);
    // Spills and shouts do not call him.
    expect(g.attendSpill([2.3, 0, 1.2], 3, quiet)).toBeNull();
    g.called([2.3, 0, 1.2]);
    g.step(DT, quiet);
    expect(g.info().state === 'patrol' || g.info().state === 'idle').toBe(true);
    expect(states.every((s) => !s.includes('suspicious') && !s.includes('investigate') && !s.includes('alert'))).toBe(true);
    g.dispose();
  });
});

describe('the pachinko staff (P3-011)', () => {
  it('walks a loop round his posts, carries the tray, and goes to sweep a spill he hears', () => {
    const bus = new EventBus<GameEvents>();
    const sweeps: string[] = [];
    bus.on('ai:sweep', (e) => sweeps.push(e.phase));
    const g = make(
      { id: 'staff', archetype: 'staff', at: 'post_a', mode: 'loop', route: [{ anchor: 'post_a', wait: 0.5, look: false }, { anchor: 'post_b', wait: 0.5, look: false }, { anchor: 'aisle', wait: 0.5, look: false }] },
      bus,
    );
    expect(g.actor.model.variant.holdR?.item).toBe('ball_tray');
    // He passes every post of the loop in order.
    const visited: number[] = [];
    const posts: Vec3Tuple[] = [ANCHORS.post_a!.pos, ANCHORS.post_b!.pos, ANCHORS.aisle!.pos];
    for (let i = 0; i < 60 * 14; i++) {
      g.step(DT, quiet);
      const p = g.info().pos;
      posts.forEach((q, k) => {
        if (Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.1 && visited[visited.length - 1] !== k) visited.push(k);
      });
    }
    expect(visited.join('')).toMatch(/0120|1201|2012/);
    expect(g.attendSpill([1, 0, -1.5], 3, quiet)).toBe('heard');
    for (let i = 0; i < 60 * 12; i++) g.step(DT, quiet);
    expect(sweeps).toEqual(expect.arrayContaining(['called', 'sweep', 'done']));
    g.dispose();
  });
});
