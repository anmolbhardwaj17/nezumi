import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import type { FightHit, FightTarget } from '../../systems/fight';
import type { DamageResult } from '../../systems/health';
import { ARENA_SPOTS, BOLT_STANDS, roofArena } from '../../world/regions/kurosawa_hq/arena';
import { RoofHazards } from '../../world/regions/kurosawa_hq/hazards';
import { CATWALK, MAST, ROOF, TANK_LEGS, TAIL_HOLD_SPOT } from '../../world/regions/kurosawa_hq/layout';
import { BossHost, type BossHostEnv } from './bossHost';
import { SHIRO_BRAIN, type ShiroBrain, type ShiroStartOpts } from './shiroBrain';
import { SHIRO_BOSS } from './shiroTuning';
import type { TailHoldEnv } from './tailHoldRun';

// P6-031: Shiro's brain headless on the real roof's arena and hazards, with his real body on a floor and a catwalk deck: Haru is a point the test moves.

const DT = 1 / 60;

beforeAll(async () => {
  await initRapier();
});

interface Lab {
  host: BossHost;
  brain: () => ShiroBrain;
  bus: EventBus<GameEvents>;
  haz: RoofHazards;
  foe: { pos: Vec3Tuple; yaw: number; grounded: boolean; out: boolean };
  ev: Array<{ type: string; t: number; data?: unknown }>;
  mission: string[];
  phases: Array<{ n: number; retry: boolean }>;
  ended: string[];
  step(sec: number, each?: () => void): void;
  gust: { level: number; warn: number };
  wind: number[];
  resets: Vec3Tuple[];
  pips: { n: number };
  targets: FightTarget[];
}

function lab(phase: 1 | 2 | 3 = 1, o: ShiroStartOpts & { haru?: Vec3Tuple; tail?: boolean } = {}): Lab {
  const physics = new PhysicsWorld();
  physics.addStatics([boxFromBounds([-1, -0.3, -1], [22, 0, 17]), boxFromBounds([CATWALK.x0, CATWALK.top - 0.06, CATWALK.z0], [CATWALK.x1, CATWALK.top, CATWALK.z1])]);
  physics.step();
  const bus = new EventBus<GameEvents>();
  const haz = new RoofHazards({
    emit: (type, pos, data) => bus.emit('roof:hazard', { type, pos, data }),
    sfx: () => undefined,
    noise: () => undefined,
    knockOut: () => undefined,
    letter: () => undefined,
    setGnaw: () => undefined,
    shiro: () => host.shiro?.feet ?? null,
    slide: (edge) => host.shiro?.slip(edge),
  });
  bus.on('shiro:boss', (e) => {
    if (e.type === 'slam') haz.slam(typeof e.data['post'] === 'string' ? e.data['post'] : null, e.pos);
  });
  bus.on('roof:restart', (e) => haz.restart({ keep: e.keep }));
  const foe = { pos: (o.haru ?? ([...ARENA_SPOTS.centre] as Vec3Tuple)) as Vec3Tuple, yaw: 0, grounded: true, out: false };
  const gust = { level: 0, warn: 0 };
  const wind: number[] = [];
  const resets: Vec3Tuple[] = [];
  const pips = { n: 3 };
  const targets: FightTarget[] = [];
  const env = {
    bus,
    physics,
    scene: new THREE.Scene(),
    foe: () => foe,
    damage: (n: number): DamageResult => ({ applied: n, blocked: null, pips: 2, max: 3, knockout: false }) as DamageResult,
    addTarget: (t: FightTarget) => {
      targets.push(t);
      return () => void targets.splice(targets.indexOf(t), 1);
    },
    warm: () => undefined,
    anchor: () => null,
    shiroArena: () => roofArena(haz),
    gustNow: () => gust,
    windClock: (t: number) => void wind.push(t),
    resetHaru: (p: { pos: Vec3Tuple }) => {
      resets.push(p.pos);
      foe.pos = [...p.pos];
    },
    pinHaru: () => undefined,
    struggle: () => false,
    ...(o.tail
      ? {
          tailHold: () => ({
            spot: TAIL_HOLD_SPOT,
            env: { bus, scene: new THREE.Scene(), gadgetDown: () => false, gadgetPressed: () => false, stick: () => ({ move: 0, look: 0, pad: false }), toggle: () => false, gust: () => gust, canAct: () => true, lend: () => () => undefined, hold: () => undefined, brace: () => undefined, placeHaru: () => undefined, paws: () => null, camera: () => undefined, aspect: () => 16 / 9, warm: () => undefined } satisfies TailHoldEnv,
          }),
        }
      : {}),
  } as unknown as BossHostEnv;
  const host = new BossHost(env);
  const pose = roofArena(haz).phaseStart(phase);
  host.spawnShiro({ at: pose.shiro.pos, yaw: pose.shiro.yaw, fight: true });
  const ev: Lab['ev'] = [];
  const mission: string[] = [];
  const phases: Lab['phases'] = [];
  const ended: string[] = [];
  let t = 0;
  bus.on('shiro:boss', (e) => void ev.push({ type: e.type, t, data: e.data }));
  bus.on('mission:event', (e) => void mission.push(e.type));
  bus.on('boss:phase', (e) => void phases.push({ n: e.n, retry: e.retry }));
  bus.on('boss:end', (e) => void ended.push(e.outcome));
  const { haru: _h, tail: _t, ...start } = o;
  host.startShiroFight(phase, start);
  return {
    host,
    brain: () => host.shiroBrain as ShiroBrain,
    bus,
    haz,
    foe,
    ev,
    mission,
    phases,
    ended,
    gust,
    wind,
    resets,
    pips,
    targets,
    step: (sec, each) => {
      for (let i = 0, n = Math.round(sec * 60); i < n; i++) {
        host.step(DT);
        haz.step(DT, foe.pos);
        t += DT;
        each?.();
      }
    },
  };
}

const squeak = (l: Lab): void => l.bus.emit('noise:emit', { kind: 'squeak', pos: [...l.foe.pos], radius: 0.8, source: 'player' });

/** Haru stands `off` m before a steel on Shiro's side of it, and steps aside as the ring tightens: a rat baiting him. */
function baitStep(l: Lab, post: { x: number; z: number }): void {
  const s = l.host.shiro;
  if (!s) return;
  const i = s.info();
  const f = s.feet;
  if (i.act === 'pounce' && i.phase === 'tell') {
    if (i.t > 0.6) l.foe.pos = [post.x + 1.2, 0, post.z + 1.2];
    return;
  }
  if (i.act === 'pounce') return;
  const d = Math.hypot(f[0] - post.x, f[2] - post.z) || 1;
  l.foe.pos = [post.x + ((f[0] - post.x) / d) * 0.45, 0, post.z + ((f[2] - post.z) / d) * 0.45];
}

const STEELS = [{ x: MAST.x, z: MAST.z }, ...TANK_LEGS];

/** Plays phase 1 by baiting the steel in turn, with a squeak whenever he is not drawn. */
function playPhase1(l: Lab, maxSec = 90): void {
  let k = 0;
  let last = l.host.shiro?.info().slams ?? 0;
  for (let i = 0; i < maxSec * 60 && l.brain().phase === 1; i++) {
    const st = STEELS[k % STEELS.length] as { x: number; z: number };
    if (i % 120 === 0 && l.brain().info().drawn < 60) squeak(l);
    baitStep(l, st);
    l.step(1 / 60);
    const n = l.host.shiro?.info().slams ?? 0;
    if (n !== last) {
      last = n;
      k++;
    }
  }
}

describe('phase 1', () => {
  it('a still, quiet Haru leaves him on Tetsu: he feints at the corner', () => {
    const l = lab(1, { haru: [5, 0, 7] });
    expect(l.phases).toEqual([{ n: 1, retry: false }]);
    expect(l.mission).toContain('shiro_enters');
    l.step(12);
    const b = l.brain().info();
    expect(b.mode).toBe('stalk');
    expect(b.tells).toBeGreaterThanOrEqual(2);
    expect(l.mission).not.toContain('shiro_drawn');
    const p = l.host.shiro?.feet as Vec3Tuple;
    expect(Math.hypot(p[0] - 12.3, p[2] - 14.95)).toBeLessThan(3.2);
  });

  it('draw rules: a squeak, a noise of 2 m or more, a tail bite; 12 s each; not a smaller noise', () => {
    const noise = (l: Lab, radius: number): void => l.bus.emit('noise:emit', { kind: 'step', pos: [...l.foe.pos], radius, source: 'player' });
    const a = lab(1, { haru: [5, 0, 7] });
    a.step(2);
    noise(a, 1.99);
    a.bus.emit('noise:emit', { kind: 'knock', pos: [5, 0, 7], radius: 18, source: 'neon_letter' });
    a.step(0.1);
    expect(a.brain().info().drawn).toBe(0);
    noise(a, 2);
    expect(a.brain().info().drawn).toBe(12 * 60);
    a.step(0.1);
    expect(a.brain().mode).toBe('hunt');
    const b = lab(1, { haru: [5, 0, 7] });
    b.step(2);
    squeak(b);
    expect(b.mission).toContain('shiro_drawn');
    expect(b.brain().info().drawn).toBe(12 * 60);
    b.step(12.1);
    expect(b.brain().mode).toBe('stalk');
    const c = lab(1, { haru: [5, 0, 7] });
    c.step(2);
    expect(c.brain().biteOpen).toBe(true);
    c.brain().tailBitten();
    expect(c.mission).toContain('shiro_tail_bite');
    expect(c.brain().info().drawn).toBe(12 * 60);
  });

  it('phase 2 hears a sneak on steel no more (2.11 m), a louder noise and the teeth on a bolt do draw him', () => {
    const l = lab(2, { haru: [5, 0, 7] });
    l.step(1);
    l.bus.emit('noise:emit', { kind: 'step', pos: [5, 0, 7], radius: 2.11, source: 'player' });
    expect(l.brain().info().drawn).toBe(0);
    l.bus.emit('noise:emit', { kind: 'step', pos: [5, 0, 7], radius: 2.5, source: 'player' });
    expect(l.brain().info().drawn).toBe(12 * 60);
    const m = lab(2, { haru: [5, 0, 7] });
    m.step(1);
    m.bus.emit('gnaw:progress', { id: 'bolt_a', progress: 0.2 } as GameEvents['gnaw:progress']);
    expect(m.brain().info().drawn).toBe(12 * 60);
  });

  it('three slams end the phase: a tick each, a 2.5 s stun, no bolts open until phase 2', () => {
    const l = lab(1, { haru: [12, 0, 10] });
    expect(l.haz.boltOpen('bolt_a')).toBe(false);
    const stuns: number[] = [];
    const seen = l.ev;
    playPhase1(l);
    const slams = seen.filter((e) => e.type === 'slam');
    expect(slams.length).toBe(3);
    for (const e of seen.filter((x) => x.type === 'stunned')) stuns.push(e.t);
    expect(stuns.length).toBeGreaterThanOrEqual(2);
    expect(l.phases.map((p) => p.n)).toEqual([1, 2]);
    expect(l.host.shiro?.will.ticks).toBe(6);
    expect(l.haz.boltOpen('bolt_a')).toBe(true);
    expect(l.mission.filter((m) => m === 'shiro_slam').length).toBe(3);
  });

  it('a rat who stays on the ring before the steel is caught, no slam', () => {
    const l = lab(1, { haru: [MAST.x - 0.6, 0, MAST.z - 0.3] });
    l.step(1);
    squeak(l);
    for (let i = 0; i < 600 && l.ev.filter((e) => e.type === 'pin').length === 0; i++) l.step(1 / 60);
    expect(l.ev.filter((e) => e.type === 'pin').length).toBe(1);
    expect(l.ev.filter((e) => e.type === 'slam').length).toBe(0);
  });
});

describe('his tail', () => {
  it('is a bite target in phase 1 only, never locked, and takes nothing off him', () => {
    const l = lab(1, { haru: [5, 0, 7] });
    l.step(1);
    const t = l.targets[0] as FightTarget;
    expect(l.targets.length).toBe(1);
    expect(t.alive()).toBe(true);
    expect(t.engaged?.()).toBe(false);
    const b = t.body();
    const f = l.host.shiro?.feet as Vec3Tuple;
    const y = l.host.shiro?.heading as number;
    expect(b.pos[0]).toBeCloseTo(f[0] - Math.sin(y) * SHIRO_BOSS.tail.back, 5);
    expect(t.takeHit({} as FightHit)).toBe(true);
    expect(l.mission).toContain('shiro_tail_bite');
    expect(l.host.shiro?.will.ticks).toBe(9);
    l.host.stopShiroFight();
    expect(l.targets.length).toBe(0);
    const m = lab(2, { haru: [5, 0, 7] });
    expect((m.targets[0] as FightTarget).alive()).toBe(false);
  });

  it('the fight strip says what each phase wants', () => {
    expect(lab(1).host.hint()?.text).toMatch(/steel/);
    expect(lab(2).host.hint()?.text).toMatch(/bolts/);
    expect(lab(3).host.hint()).toBeNull();
  });
});

describe('fairness', () => {
  it('every strike has 0.8 s of tell and no two come inside 1.2 s, over a phase of a moving rat', () => {
    for (const seed of [1, 2, 3]) {
      const l = lab(1, { seed, haru: [12, 0, 10] });
      let t = 0;
      squeak(l);
      l.step(60, () => {
        t++;
        if (t % 300 === 0) squeak(l);
        l.foe.pos = [11 + Math.sin(t / 50 + seed) * 3, 0, 9 + Math.cos(t / 70) * 3];
      });
      const b = l.brain().info();
      expect(b.strikes.length).toBeGreaterThan(8);
      expect(b.minTell as number).toBeGreaterThanOrEqual(0.8 - 1e-6);
      expect(b.minGap as number).toBeGreaterThanOrEqual(1.2 - 1e-6);
    }
  });

  it('phase 2 with a gust: the reach is 1.5x and the tell says so', () => {
    const l = lab(2, { seed: 1, haru: [12.2, 0, 5.2] });
    l.gust.level = 1;
    l.step(10);
    const g = l.ev.find((e) => e.type === 'tell' && (e.data as { gust?: boolean }).gust === true);
    expect(g).toBeTruthy();
  });
});

describe('phases 2 and 3', () => {
  it('bolts tick his will, the creak sends him to the pocket, the landing is phase 3, the hold ends the fight', () => {
    const l = lab(2, { seed: 1, haru: [12, 0, 5], tail: true });
    l.step(1);
    expect(l.brain().mode).not.toBe('flee');
    for (const [i, id] of ['bolt_a', 'bolt_b', 'bolt_c'].entries()) {
      l.haz.boltCut(id);
      expect(l.mission).toContain(`bolt_${i + 1}`);
    }
    expect(l.host.shiro?.will.ticks).toBe(3);
    expect(l.mission).toContain('letter_creak');
    expect(l.brain().mode).toBe('flee');
    l.step(6);
    expect(l.mission).toContain('letter_fallen');
    expect(l.mission).toContain('shiro_slips');
    expect(l.phases.map((p) => p.n)).toEqual([2, 3]);
    expect(l.brain().mode).toBe('hold');
    l.bus.emit('tail_hold:event', { type: 'shiro_pulled_up', held: 12, stamina: 1, misses: 0, letGoes: 0 });
    expect(l.host.shiro?.will.ticks).toBe(0);
    expect(l.mission).toContain('shiro_pulled_up');
    l.bus.emit('tail_hold:event', { type: 'done', held: 12, stamina: 1, misses: 0, letGoes: 0 });
    expect(l.ended).toEqual(['won']);
    expect(l.brain().active).toBe(false);
  });

  it('a rat on the deck is no safer against the sign: the wind pressed him there and he still reaches him', () => {
    const l = lab(2, { seed: 1, haru: [16.79, 0.9, 7.1] });
    l.step(16);
    expect(l.ev.filter((e) => e.type === 'pin').length).toBeGreaterThanOrEqual(1);
    expect(l.host.shiro?.feet[1]).toBeGreaterThan(0.8);
  });

  it('the rat under the letter stays in phase 2: the retry brings it back', () => {
    const l = lab(2, { haru: [12, 0, 5] });
    l.bus.emit('roof:hazard', { type: 'down', pos: [0, 0, 0], data: { hit: true } });
    expect(l.phases.map((p) => p.n)).toEqual([2]);
    expect(l.brain().phase).toBe(2);
  });
});

describe('retry', () => {
  it('goes back to the phase start: clocks, picks and spot memory cleared, his will as it was', () => {
    const l = lab(1, { seed: 5, haru: [12, 0, 10] });
    squeak(l);
    l.step(9, () => baitStep(l, { x: MAST.x, z: MAST.z }));
    l.host.shiro?.loseWill(1);
    expect(l.host.retryKnockout()).toBe(true);
    const b = l.brain().info();
    expect(b.steps).toBe(0);
    expect(b.slams).toBe(0);
    expect(b.drawn).toBe(0);
    expect(b.mode).toBe('enter');
    expect(b.strikes).toEqual([]);
    expect(b.retries).toBe(1);
    expect(l.host.shiro?.will.ticks).toBe(9);
    expect(l.phases.at(-1)).toEqual({ n: 1, retry: true });
    expect(l.resets.length).toBe(1);
    expect(l.mission).toContain('retry_phase1');
    expect(l.wind.at(-1)).toBe(0);
  });

  it('phase 2 keeps the cut bolts: the will is what they left, the roof restart keeps them', () => {
    const l = lab(2, { seed: 5, haru: [12, 0, 5] });
    l.haz.boltCut('bolt_a');
    l.haz.boltCut('bolt_b');
    l.step(2);
    expect(l.host.shiro?.will.ticks).toBe(4);
    l.host.retryKnockout();
    expect(l.host.shiro?.will.ticks).toBe(4);
    expect(l.haz.cut).toBe(2);
    expect(l.haz.counts.restarts).toBe(1);
    expect(l.phases.at(-1)).toEqual({ n: 2, retry: true });
  });

  it('phase 3: a knock out replays the slip with his will as it was, the letter stays down', () => {
    const l = lab(3, { seed: 5, haru: [17, 0, 2.2], tail: true });
    expect(l.haz.letter).toBe('down');
    l.step(1);
    expect(l.mission).toContain('shiro_slips');
    expect(l.brain().mode).toBe('hold');
    expect(l.host.retryKnockout()).toBe(true);
    expect(l.haz.letter).toBe('down');
    expect(l.host.shiro?.will.ticks).toBe(3);
    expect(l.phases.at(-1)).toEqual({ n: 3, retry: true });
    l.step(1);
    expect(l.brain().mode).toBe('hold');
    expect(l.mission.filter((m) => m === 'shiro_slips').length).toBe(2);
    expect(l.host.shiro?.currentAct).toMatch(/slip|hang_claws/);
  });

  it('a retried phase plays the same as a fresh one with that seed', () => {
    const play = (l: Lab): string => {
      squeak(l);
      l.step(14, () => baitStep(l, { x: MAST.x, z: MAST.z }));
      return JSON.stringify(l.brain().info().strikes);
    };
    const a = lab(1, { seed: 9, haru: [12, 0, 10] });
    const first = play(a);
    expect(first.length).toBeGreaterThan(10);
    a.foe.pos = [12, 0, 10];
    a.host.shiro?.reset(a.brain().shiro.feet, 0);
    const pose = roofArena(a.haz).phaseStart(1);
    a.host.shiro?.reset(pose.shiro.pos, pose.shiro.yaw);
    a.host.startShiroFight(1, { seed: 9, placeHaru: true });
    a.foe.pos = [12, 0, 10];
    const b = lab(1, { seed: 9, haru: [12, 0, 10], placeHaru: true });
    b.foe.pos = [12, 0, 10];
    expect(play(a)).toBe(play(b));
  });
});

describe('the same seed gives the same strikes', () => {
  const run = (seed: number, shift: number): string => {
    const l = lab(1, { seed, haru: [12, 0, 10] });
    // The page's time is not his: the fight's own start is all he counts from.
    void shift;
    let t = 0;
    squeak(l);
    l.step(40, () => {
      t++;
      if (t % 300 === 0) squeak(l);
      l.foe.pos = [11 + Math.sin(t / 50) * 3, 0, 9 + Math.cos(t / 70) * 3];
    });
    return JSON.stringify(l.brain().info().strikes);
  };
  it('two runs of one seed match; another seed differs', () => {
    expect(run(3, 0)).toBe(run(3, 0.37));
    expect(run(4, 0)).not.toBe(run(3, 0));
  });
});

/** The rule's eight places (acceptance), tucked as close as a rat stands. */
const STILL: Record<string, Vec3Tuple> = {
  open_roof: [12.5, 0, 8.2],
  under_tank: [14.6, 0, 2.2],
  catwalk: BOLT_STANDS[1] as Vec3Tuple,
  antenna: [MAST.x - 0.14, 0, MAST.z + 0.05],
  tetsu_corner: [11.2, 0, 15.3],
  roof_door: [4.1, 0, 7.05],
  edge: [ROOF.x1 - 0.1, 0, 2.2],
  behind_frame: [18.1, 0, 9.2],
};

function stillRun(phase: 1 | 2, at: Vec3Tuple, o: ShiroStartOpts = {}): { first: number | null; gap: number; mode: number; log: string } {
  const l = lab(phase, { ...o, haru: at });
  const sec = 16;
  l.step(sec);
  const b = l.brain().info();
  return { first: b.firstTell, gap: Math.max(b.maxGap, b.firstTell === null ? sec : 0, sec - (b.strikes.at(-1)?.at ?? 0) > 6 && b.tells === 0 ? sec : 0), mode: b.maxModeRun, log: JSON.stringify(b.log.slice(-12)) };
}

describe('no idle', () => {
  for (const [name, at] of Object.entries(STILL)) {
    for (const phase of [1, 2] as const) {
      it(`Haru still at ${name}, phase ${phase}: a tell within 6 s, no state over 8 s without one`, () => {
        const r = stillRun(phase, at);
        expect(r.first, r.log).not.toBeNull();
        expect(r.first as number, r.log).toBeLessThanOrEqual(6);
        expect(r.gap, r.log).toBeLessThanOrEqual(6);
        expect(r.mode, r.log).toBeLessThanOrEqual(8);
      });
    }
  }

  it('a sweep of still places over the whole roof, phases 1 and 2: no stall anywhere', () => {
    const bad: string[] = [];
    let n = 0;
    for (let x = 0.6; x < 20; x += 3.1) {
      for (let z = 0.6; z < 16; z += 2.9) {
        for (const phase of [1, 2] as const) {
          const r = stillRun(phase, [x, 0, z], { seed: 1 });
          n++;
          if (r.first === null || r.first > 6 || r.gap > 6 || r.mode > 8) bad.push(`${phase} ${x.toFixed(1)},${z.toFixed(1)} first ${r.first} gap ${r.gap} mode ${r.mode}`);
        }
      }
    }
    expect(n).toBeGreaterThan(60);
    expect(bad).toEqual([]);
  }, 120000);

  it('the negative control: with the dud rule off he stands for ever at a blocked line', () => {
    const r = stillRun(2, STILL['behind_frame'] as Vec3Tuple, { noDud: true });
    expect(r.gap > 6 || r.first === null || r.first > 6).toBe(true);
    expect(r.mode).toBeGreaterThan(8);
  });
});

describe('tuning holds the contract', () => {
  it('tells and the draw are GAME.md numbers', () => {
    expect(SHIRO_BOSS.pounce.tell).toBe(0.8);
    expect(SHIRO_BOSS.swipe.tell).toBe(0.8);
    expect(SHIRO_BRAIN.draw).toBe(12);
    expect(SHIRO_BRAIN.minGap).toBe(1.2);
    expect(SHIRO_BRAIN.drawNoise[1]).toBe(2);
  });
});
