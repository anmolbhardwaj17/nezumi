import { beforeAll, describe, expect, it, vi } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds, type ColliderDesc } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { activeMove, LANDING, MOVE } from './moveTuning';
import { PlayerSystem } from './player';
import type { KillVolume, VerbContext } from './verbs';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

beforeAll(async () => {
  await initRapier();
});

/**
 * P2-057 and P2-058 with the real controller, the real input layer and real Rapier: coyote time, the jump buffer, the
 * double jump and its restore, and the landing classes off pillars. Every input change happens between fixed steps, like
 * `move_feel` does with the sim hold, so the timings are exact.
 */
const DT = 1 / 60;
const floor = (): ColliderDesc => boxFromBounds([-4, -0.3, -4], [4, 0, 12], { tag: 'floor', surface: 'tile' });
/** A pillar of height h whose +z edge is at z = 0.2 (the rat starts at z 0 on top, facing +z). */
const pillar = (h: number): ColliderDesc => boxFromBounds([-0.2, 0, -0.2], [0.2, h, 0.2], { tag: 'pillar', surface: 'metal' });

interface Rig {
  input: InputManager;
  player: PlayerSystem;
  events: Array<{ type: string; data: Record<string, unknown> }>;
  t: number;
  tick(n?: number): void;
  modes(): Array<{ t: number; from: string; to: string; reason: string }>;
}

function makeRig(o: { statics?: ColliderDesc[]; start?: [number, number, number]; kill?: KillVolume[] } = {}): Rig {
  const phys = new PhysicsWorld();
  phys.addStatics(o.statics ?? [floor()]);
  phys.step(DT);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const events: Rig['events'] = [];
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props: null, hideSpots: [], killVolumes: o.kill ?? [] };
  const player = new PlayerSystem(phys, input, o.start ?? [0, 0, 0], 0, 'haru', ctx);
  const rig: Rig = {
    input,
    player,
    events,
    t: 0,
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        input.poll(DT);
        player.preStep(DT);
        phys.step(DT);
        player.postStep(DT);
        input.endStep();
        rig.t += DT;
      }
    },
    modes: () => events.filter((e) => e.type === 'player:mode').map((e) => ({ t: (e.data['t'] as number) ?? 0, from: String(e.data['from']), to: String(e.data['to']), reason: String(e.data['reason']) })),
  };
  bus.onAny((type, data) => events.push({ type, data: { ...(data as Record<string, unknown>), t: rig.t } }));
  rig.tick(30); // settle
  rig.t = 0;
  events.length = 0;
  return rig;
}

/** Walks off a pillar of height h: the step count at which the rat last had support, and at which it landed. */
function calibrateWalkOff(h: number): { leave: number; land: number } {
  const r = makeRig({ statics: [floor(), pillar(h)], start: [0, h, 0] });
  r.input.inject('move', [0, 1]);
  let leave = -1;
  let land = -1;
  for (let k = 1; k < 200; k++) {
    const before = r.player.snapshot().grounded;
    r.tick();
    const g = r.player.snapshot().grounded;
    if (before && !g && leave < 0) leave = k - 1;
    if (leave >= 0 && g && land < 0 && r.player.snapshot().pos[1] < h - 0.1) land = k;
  }
  return { leave, land };
}

const groundJumps = (r: Rig): number => r.modes().filter((m) => m.reason === 'jump' && m.from !== 'air').length;
const doubleJumps = (r: Rig): number => r.modes().filter((m) => m.reason === 'double_jump').length;

describe('coyote time and jump buffer (P2-057, real physics)', () => {
  it('a jump 100 ms after walking off an edge is a ground jump; at 160 ms it is only a double jump', () => {
    // Off the 1.0 m pillar (P2-057 retune: at 40 m/s2 fall gravity a walk off 0.5 m is down in about 0.16 s).
    const cal = calibrateWalkOff(1.0);
    expect(cal.leave).toBeGreaterThan(0);
    for (const [ms, ground] of [
      [100, true],
      [160, false],
    ] as const) {
      const r = makeRig({ statics: [floor(), pillar(1.0)], start: [0, 1.0, 0] });
      r.input.inject('move', [0, 1]);
      r.tick(cal.leave + Math.round(ms / 1000 / DT));
      r.input.inject('jump', true);
      r.tick(3);
      r.input.inject('jump', false);
      r.tick(60);
      expect(groundJumps(r) > 0).toBe(ground);
      if (!ground) expect(doubleJumps(r)).toBe(1);
    }
  });

  it('a press 120 ms before landing jumps on the landing frame; 200 ms before does not', () => {
    // Jump, spend the double jump at the apex, then press again on the way down.
    const run = (): Rig => {
      const r = makeRig();
      r.input.inject('jump', true);
      r.tick(18);
      r.input.inject('jump', false);
      r.tick(1);
      r.input.inject('jump', true);
      r.tick(2);
      r.input.inject('jump', false);
      return r;
    };
    // Calibrate the landing step of that sequence without a late press.
    const cal = run();
    let landAt = -1;
    for (let k = 1; k < 120 && landAt < 0; k++) {
      cal.tick();
      if (cal.player.snapshot().mode === 'ground') landAt = k;
    }
    expect(landAt).toBeGreaterThan(10);
    expect(doubleJumps(cal)).toBe(1);
    for (const [ms, jumps] of [
      [120, true],
      [200, false],
    ] as const) {
      const r = run();
      const pressAt = landAt - Math.round(ms / 1000 / DT);
      r.tick(pressAt);
      r.input.inject('jump', true);
      r.tick(2);
      r.input.inject('jump', false);
      let landed = -1;
      for (let k = pressAt + 2; k < landAt + 40 && landed < 0; k++) {
        r.tick();
        if (r.modes().some((m) => m.to === 'ground')) landed = k;
      }
      expect(groundJumps(r) > 1).toBe(jumps);
      if (jumps) {
        // On the landing frame itself: the landing and the jump are the same step.
        const land = r.modes().find((m) => m.to === 'ground');
        const jump = r.modes().filter((m) => m.reason === 'jump')[1];
        expect(land && jump && Math.abs(jump.t - land.t) < 1e-9).toBe(true);
      }
    }
  });

  it('the double jump comes once per air time, only after 0.10 s of air, and comes back on landing', () => {
    const r = makeRig();
    r.input.inject('jump', true);
    r.tick(2);
    r.input.inject('jump', false);
    // The ground jump's gather (P2-103: Weighty takes off 3 steps after the press) comes before the air time.
    r.tick(1 + activeMove().body.gatherSteps);
    // 3 steps of air: too early; it is kept in the buffer and fires once 0.10 s of air have passed.
    r.input.inject('jump', true);
    r.tick(2);
    r.input.inject('jump', false);
    r.tick(10);
    expect(doubleJumps(r)).toBe(1);
    const first = r.modes().find((m) => m.reason === 'double_jump');
    expect(first && first.t >= MOVE.double.minAir - 1e-9).toBe(true);
    r.input.inject('jump', true);
    r.tick(2);
    r.input.inject('jump', false);
    r.tick(60);
    expect(doubleJumps(r)).toBe(1);
    expect(r.player.snapshot().mode).toBe('ground');
    expect(r.player.snapshot().airJumps).toBe(1);
  });
});

describe('landings and falls (P2-058, real physics)', () => {
  const drop = (h: number, k = 1, sneak = false): Rig => {
    const r = makeRig({ statics: [floor(), pillar(h)], start: [0, h, 0] });
    if (sneak) r.input.inject('sneak', true);
    r.input.inject('move', [0, k]);
    // The round capsule slipping over the edge may record a 2 cm bump first: wait for the real landing.
    for (let i = 0; i < 300 && (r.player.snapshot().lastLanding?.height ?? 0) < h * 0.5; i++) r.tick();
    return r;
  };

  it('0.5 m is a normal landing, 1.0 m at a walk a roll that keeps 80% of the speed, 1.0 m slow a crouch', () => {
    expect(drop(0.5).player.snapshot().lastLanding?.kind).toBe('normal');
    const roll = drop(1.0);
    const L = roll.player.snapshot().lastLanding;
    expect(L?.kind).toBe('roll');
    expect(L?.height).toBeGreaterThan(0.95);
    // Mean speed over the roll against the touch down speed.
    let sum = 0;
    const n = Math.round(LANDING.rollTime / DT) - 3;
    roll.tick(3);
    for (let i = 0; i < n; i++) {
      roll.tick();
      sum += roll.player.snapshot().speed;
    }
    expect(sum / n / (L?.speed ?? 1)).toBeGreaterThanOrEqual(0.8);
    expect(drop(1.0, 0.4).player.snapshot().lastLanding?.kind).toBe('crouch');
  });

  it('the fall height is the real drop (feet on the support to feet on the floor), so the band edges hold for real drops', () => {
    const edges: Array<[number, string]> = [
      [0.59, 'normal'],
      [0.61, 'roll'],
      [2.49, 'roll'],
      [2.51, 'hard'],
      [5.99, 'hard'],
      [6.01, 'knockout'],
    ];
    for (const [h, kind] of edges) {
      const L = drop(h).player.snapshot().lastLanding;
      expect(Math.abs((L?.height ?? 0) - h), `${h} m drop measured ${L?.height}`).toBeLessThan(0.004);
      expect(L?.kind, `${h} m drop`).toBe(kind);
    }
    // Slow (a crouch from 0.61 m, never a roll).
    expect(drop(0.61, 0.4).player.snapshot().lastLanding?.kind).toBe('crouch');
  });

  it('clip time runs on sim steps: the roll is at the same time after the same steps whatever frames were rendered', () => {
    const rollT = (frames: number[]): number => {
      const r = drop(1.0);
      // Rendered frames between the steps (any count, any dt) do not move the clip; each step moves it one step.
      for (let k = 0; k < 9; k++) {
        for (let f = 0; f < (frames[k % frames.length] ?? 0); f++) r.player.sync(0.5, 0.04);
        r.tick();
      }
      return r.player.animator.clips.info().find((l) => l.name === 'land_roll')?.t ?? -1;
    };
    const a = rollT([0]);
    expect(a).toBeGreaterThan(0.1);
    expect(rollT([1])).toBeCloseTo(a, 6);
    expect(rollT([3, 0, 2])).toBeCloseTo(a, 6);
  });

  it('a respawn starts from the same physics state whatever the rat did before (the drop is bit for bit the same)', () => {
    const after = (steps: number): string => {
      const r = makeRig({ statics: [floor(), pillar(1.0)], start: [0, 0, 1.5] });
      r.input.inject('move', [0, 1]);
      r.tick(steps); // walk on the floor first, for a different time
      r.input.inject('move', [0, 0]);
      r.tick(steps % 7);
      r.player.place([0, 1.0, 0], 0);
      r.tick(30);
      r.input.inject('move', [0, 1]);
      r.tick(40);
      const s = r.player.snapshot();
      return JSON.stringify([s.pos, s.lastLanding]);
    };
    const a = after(5);
    expect(after(17)).toBe(a);
    expect(after(42)).toBe(a);
  });

  it('a 0.9 m counter and a 1.6 m shelf are safe drops (never hard, never a stun)', () => {
    for (const h of [0.9, 1.6]) {
      for (const k of [1, 0.4]) {
        const r = drop(h, k);
        const L = r.player.snapshot().lastLanding;
        expect(L?.kind === 'roll' || L?.kind === 'crouch').toBe(true);
        expect(r.player.snapshot().stun).toBe(0);
      }
    }
  });

  it('2.5 m is still a roll, 3.0 m a hard landing with a 0.7 s stun, 6.5 m knocks the rat out', () => {
    expect(drop(2.5).player.snapshot().lastLanding?.kind).toBe('roll');
    const hard = drop(3.0);
    expect(hard.player.snapshot().lastLanding?.kind).toBe('hard');
    // The move stays held: the rat does not move until the stun ends.
    let still = 0;
    const speeds: number[] = [];
    while (hard.player.snapshot().stun > 0 && still < 120) {
      hard.tick();
      speeds.push(hard.player.snapshot().speed);
      still++;
    }
    expect(Math.max(...speeds.slice(0, -1))).toBeLessThan(0.1);
    expect(still * DT).toBeGreaterThan(LANDING.stun - 0.05);
    expect(still * DT).toBeLessThan(LANDING.stun + 0.05);
    // A jump pressed while stunned does nothing.
    const h2 = drop(3.0);
    h2.input.inject('jump', true);
    h2.tick(5);
    expect(groundJumps(h2)).toBe(0);
    const ko = drop(6.5);
    expect(ko.player.snapshot().lastLanding?.kind).toBe('knockout');
    expect(ko.player.snapshot().knockedOut).toBe(true);
    expect(ko.events.some((e) => e.type === 'player:knockout')).toBe(true);
    expect(ko.modes().some((m) => m.reason === 'land_knockout')).toBe(true);
    // Terminal fall speed 9 m/s.
    expect(ko.events.some((e) => e.type === 'noise:emit' && e.data['kind'] === 'land')).toBe(false);
  });

  it('a soft landing (sneak held) makes 0.6 of the noise', () => {
    const loud = drop(0.5);
    const soft = drop(0.5, 1, true);
    const radius = (r: Rig): number => Number(r.events.find((e) => e.type === 'noise:emit' && e.data['kind'] === 'land')?.data['radius'] ?? 0);
    expect(soft.player.snapshot().lastLanding?.soft).toBe(true);
    // The sneak walk is slower, so compare the multiplier on the same fall speed: both fall 0.5 m.
    expect(radius(soft) / radius(loud)).toBeGreaterThan(0.54);
    expect(radius(soft) / radius(loud)).toBeLessThan(0.66);
  });

  it('a kill volume knocks the rat out at once', () => {
    const r = makeRig({ statics: [floor()], kill: [{ min: [-0.5, -0.1, 0.3], max: [0.5, 0.2, 0.6] }] });
    r.input.inject('move', [0, 1]);
    r.tick(40);
    expect(r.player.snapshot().knockedOut).toBe(true);
    expect(r.events.find((e) => e.type === 'player:knockout')?.data['cause']).toBe('volume');
    // Restarting (a place) brings it back.
    r.player.place([0, 0, 0], 0);
    expect(r.player.snapshot().knockedOut).toBe(false);
  });
});
