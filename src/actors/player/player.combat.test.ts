import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { InputManager } from '../../core/input';
import { boxFromBounds } from '../../physics/colliders';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { TrainingDummy, type FightHit } from '../../systems/fight';
import { PropWorld } from '../../systems/props';
import { COMBAT } from './combat';
import { SURFACE_INFO } from '../../systems/noise';
import { napePoint, snoutAt, TAKEDOWN, type TakedownState, type TakedownSubject } from '../../systems/takedown';
import { PlayerSystem } from './player';
import type { VerbContext } from './verbs';

beforeAll(async () => {
  await initRapier();
});

/** P4-082: a sack that braces like a grunt: bites and plain lunges are blocked, a guard breaker lunge lands. */
class GuardDummy extends TrainingDummy {
  readonly blocked: FightHit[] = [];
  guards(kind: 'bite' | 'lunge', breaker = false): boolean {
    return !(kind === 'lunge' && breaker);
  }
  blockHit(h: FightHit): void {
    this.blocked.push(h);
  }
}

/** P5-011: a sack that can be taken down like an unaware camp grunt facing `yaw` (its detection state `state`). */
class TakedownDummy extends TrainingDummy {
  readonly calls: string[] = [];
  down = false;
  constructor(
    spec: ConstructorParameters<typeof TrainingDummy>[0],
    readonly yaw: number,
    public state: TakedownState = 'unaware',
  ) {
    super(spec);
  }
  takedown(): TakedownSubject | null {
    return { id: this.id, pos: [...this.body().pos], yaw: this.yaw, scale: 1.18, state: this.state, can: !this.down };
  }
  seize(sec: number): void {
    this.calls.push(`seize ${sec}`);
  }
  takeDown(by: string): boolean {
    this.calls.push(`down ${by}`);
    this.down = true;
    return true;
  }
  release(): void {
    this.calls.push('release');
  }
}

/** P3-013: Haru's combat verbs headless with real Rapier and input: open tile, a sparring sack ahead when asked. */
function rig(o: { dummyAt?: number | null; dummyPos?: Vec3Tuple; humans?: Vec3Tuple[]; fightOn?: boolean; threat?: () => number | null; guard?: boolean; takedown?: { yaw: number; state?: TakedownState } } = {}) {
  const phys = new PhysicsWorld();
  phys.addStatics([boxFromBounds([-4, -0.3, -4], [4, 0, 4], { tag: 'floor', surface: 'tile' })]);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const combat: string[] = [];
  const noises: Array<{ kind: string; radius: number }> = [];
  const feel: Array<{ kind: string; sec: number; why: string }> = [];
  const starts: Array<{ act: string; kind?: string; cost?: number }> = [];
  bus.on('player:combat', (e) => combat.push(`${e.act}:${e.phase}${e.target ? `:${e.target}` : ''}`));
  bus.on('player:combat', (e) => {
    if (e.phase === 'start') starts.push({ act: e.act, ...(e.kind !== undefined ? { kind: e.kind } : {}), ...(e.cost !== undefined ? { cost: e.cost } : {}) });
  });
  bus.on('fight:feel', (e) => feel.push({ kind: e.kind, sec: e.sec, why: e.why }));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const at: Vec3Tuple | null = o.dummyPos ?? (o.dummyAt != null ? [0, 0, o.dummyAt] : null);
  const spec = { id: 'dummy', pos: at ?? ([0, 0, 0] as Vec3Tuple), radius: 0.045, height: 0.11 };
  const dummy = at ? (o.takedown ? new TakedownDummy(spec, o.takedown.yaw, o.takedown.state) : o.guard ? new GuardDummy(spec) : new TrainingDummy(spec)) : null;
  const ctx: VerbContext = { bus, climbables: [], squeezeGaps: [], gnawables: [], interactables: [], props, fightTargets: dummy ? [dummy] : [], nonCombatants: () => o.humans ?? [], fightOn: () => o.fightOn === true, ...(o.threat ? { fightThreat: o.threat } : {}) };
  const player = new PlayerSystem(phys, input, [0, 0, 0], 0, 'haru', ctx);
  const tick = (n: number, each?: (i: number) => void): void => {
    for (let i = 0; i < n; i++) {
      each?.(i);
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
    }
  };
  const press = (a: 'dodge' | 'attack' | 'jump'): void => {
    input.inject(a, true);
    tick(1);
    input.inject(a, false);
  };
  tick(30);
  return { player, input, tick, press, dummy, combat, noises, feel, starts };
}

describe('combat verbs in the player (P3-013)', () => {
  it('a dodge with no stick rolls 0.6 m straight back in 0.35 s, spends 15 stamina and makes a 0.8 m scuffle on tile', () => {
    const r = rig();
    const z0 = r.player.snapshot().pos[2];
    r.press('dodge');
    let steps = 1;
    while (r.player.combatInfo().act === 'dodge' && steps < 60) {
      r.tick(1);
      steps++;
    }
    const p = r.player.snapshot();
    // 21 steps in the roll (the act ends on the 22nd step's decision).
    expect(steps - 1).toBe(21);
    expect(z0 - p.pos[2]).toBeGreaterThan(0.57);
    expect(z0 - p.pos[2]).toBeLessThan(0.63);
    expect(Math.abs(p.pos[0])).toBeLessThan(0.01);
    expect(p.yaw).toBeCloseTo(0, 6);
    expect(1 - p.stamina).toBeGreaterThan(0.14);
    const sc = r.noises.filter((n) => n.kind === 'scuffle');
    expect(sc).toHaveLength(1);
    expect(sc[0]?.radius).toBeCloseTo(0.8, 6);
    // No footsteps during the roll.
    expect(r.noises.filter((n) => n.kind === 'step')).toHaveLength(0);
  });

  it('the first 0.25 s of the dodge is dodged damage, after that it lands', () => {
    const r = rig();
    r.press('dodge');
    r.tick(13);
    expect(r.player.dodges('bite:dobu')).toBe(true);
    expect(r.player.dodges('gas')).toBe(false);
    r.tick(2);
    expect(r.player.combatInfo().act).toBe('dodge');
    expect(r.player.dodges('bite:dobu')).toBe(false);
  });

  it('a bite in reach of the sack hits it once for 1 with a 0.4 s stagger', () => {
    const r = rig({ dummyAt: 0.2 });
    r.press('attack');
    r.tick(25);
    expect(r.dummy?.info()).toMatchObject({ hits: 1, damage: 1 });
    expect(r.dummy?.hits[0]).toMatchObject({ kind: 'bite', n: 1, stagger: COMBAT.bite.stagger, knock: COMBAT.bite.knock });
    expect(r.combat).toEqual(['bite:start', 'bite:hit:dummy']);
  });

  it('dodge, then attack inside 0.3 s: a 0.7 m lunge (on open floor it misses and leaves a 0.5 s opening)', () => {
    // P3-037: a fight target within 2 m keeps attack live; the sack stands off to the side, out of the dash.
    const r = rig({ dummyPos: [1.5, 0, -0.3] });
    r.press('dodge');
    r.tick(25); // the roll ends at 0.35 s; 0.08 s after it
    const z0 = r.player.snapshot().pos[2];
    const st0 = r.player.snapshot().stamina;
    r.press('attack');
    expect(r.player.combatInfo().act).toBe('lunge');
    r.tick(25);
    const z1 = r.player.snapshot().pos[2];
    expect(z1 - z0).toBeGreaterThan(0.66);
    expect(z1 - z0).toBeLessThan(0.74);
    expect(st0 - r.player.snapshot().stamina).toBeGreaterThan(0.29);
    expect(r.combat).toEqual(['dodge:start', 'lunge:start', 'lunge:miss']);
    expect(r.player.combatInfo()).toMatchObject({ act: 'recover', missed: true });
  });

  it('a dodge forward then a lunge at the sack hits it for 2 with knockback and stops the dash', () => {
    const r = rig({ dummyAt: 1.3 });
    // The stick forward (toward the sack 1.3 m ahead) and dodge: a roll 0.6 m toward it, then attack.
    r.input.inject('move', [0, 1]);
    r.press('dodge');
    r.input.inject('move', [0, 0]);
    r.tick(21);
    const gap = 1.3 - r.player.snapshot().pos[2];
    expect(gap).toBeGreaterThan(0.65);
    expect(gap).toBeLessThan(0.75);
    r.press('attack');
    r.tick(30);
    expect(r.combat.filter((c) => c.startsWith('lunge'))).toEqual(['lunge:start', 'lunge:hit:dummy']);
    expect(r.dummy?.hits.at(-1)).toMatchObject({ kind: 'lunge', n: 2, knock: COMBAT.lunge.knock });
  });

  it('vs rats only: with a cook close by, attack does nothing', () => {
    const r = rig({ humans: [[0.5, 0, 0.4]] });
    r.press('attack');
    r.tick(5);
    expect(r.combat).toEqual([]);
    // A dodge is still fine (it is not an attack).
    r.press('dodge');
    expect(r.combat).toEqual(['dodge:start']);
  });

  it('P3-037: with no fight target near and no fight on, attack does nothing: no act, no noise, no stamina', () => {
    for (const o of [{}, { dummyPos: [0, 0, 2.3] as Vec3Tuple }]) {
      const r = rig(o);
      const st0 = r.player.snapshot().stamina;
      r.press('attack');
      r.tick(20);
      expect(r.combat).toEqual([]);
      expect(r.noises.filter((n) => n.kind === 'scuffle')).toHaveLength(0);
      expect(r.player.snapshot().stamina).toBeCloseTo(st0, 6);
      // After a dodge (the lunge window) it still does nothing: only the dodge's own stamina goes.
      r.press('dodge');
      r.tick(22);
      const st1 = r.player.snapshot().stamina;
      r.press('attack');
      r.tick(20);
      expect(r.combat).toEqual(['dodge:start']);
      expect(r.noises.filter((n) => n.kind === 'scuffle')).toHaveLength(1);
      expect(r.player.snapshot().stamina).toBeGreaterThanOrEqual(st1 - 1e-6);
    }
  });

  it('P3-037: a gallop with nothing near does not lunge (no 30 stamina gone)', () => {
    const r = rig();
    r.input.inject('sprint', true);
    r.input.inject('move', [0, 1]);
    r.tick(50);
    const s0 = r.player.snapshot();
    expect(s0.speed).toBeGreaterThan(1.9);
    r.press('attack');
    r.tick(3);
    expect(r.combat).toEqual([]);
    expect(s0.stamina - r.player.snapshot().stamina).toBeLessThan(0.05);
  });

  it('P3-037: a fight on makes attack live with no target near (the lunge after a dodge misses on open floor)', () => {
    const r = rig({ fightOn: true });
    r.press('dodge');
    r.tick(25);
    r.press('attack');
    expect(r.player.combatInfo().act).toBe('lunge');
  });

  it('in the air nothing starts', () => {
    const r = rig();
    r.press('jump');
    r.tick(8);
    expect(r.player.mode).toBe('air');
    r.press('dodge');
    r.press('attack');
    expect(r.combat).toEqual([]);
  });

  it('P4-067 soft lock: a bite at a rat 0.45 m ahead steps in and lands (it used to snap at the air)', () => {
    const r = rig({ dummyAt: 0.45 });
    const z0 = r.player.snapshot().pos[2];
    r.press('attack');
    r.tick(25);
    expect(r.dummy?.info()).toMatchObject({ hits: 1, damage: 1 });
    const moved = r.player.snapshot().pos[2] - z0;
    expect(moved).toBeGreaterThan(0.2);
    expect(moved).toBeLessThan(0.3);
    expect(r.feel).toEqual([{ kind: 'hitstop', sec: COMBAT.hitStop.bite, why: 'bite' }]);
  });

  it('P4-067 soft lock: a rat off to the side turns Haru onto it and the bite lands', () => {
    const r = rig({ dummyPos: [0.22, 0, 0.18] });
    r.press('attack');
    r.tick(25);
    expect(r.dummy?.info().hits).toBe(1);
    expect(r.player.snapshot().yaw).toBeGreaterThan(0.6);
    expect(r.player.combatInfo().lock).toBe('dummy');
  });

  it('P4-067 combo: two bites that land, then the third attack is the finisher lunge (lunge stamina)', () => {
    const r = rig({ dummyAt: 0.2 });
    r.press('attack');
    r.tick(6);
    // A press inside the first bite is kept: the second bite starts as the first ends.
    r.press('attack');
    r.tick(16);
    expect(r.combat.filter((c) => c.startsWith('bite'))).toEqual(['bite:start', 'bite:hit:dummy', 'bite:start', 'bite:hit:dummy']);
    r.tick(16);
    const st0 = r.player.snapshot().stamina;
    r.press('attack');
    expect(r.player.combatInfo()).toMatchObject({ lungeKind: 'finisher' });
    expect(r.starts.at(-1)).toEqual({ act: 'lunge', kind: 'finisher', cost: COMBAT.lunge.stamina });
    r.tick(20);
    expect(st0 - r.player.snapshot().stamina).toBeGreaterThan(0.29);
    expect(r.dummy?.hits.map((h) => h.kind)).toEqual(['bite', 'bite', 'lunge']);
  });

  it('P4-082 guard: bites on a braced rat are blocked but chain; the finisher lunge breaks the guard (the guard soaks 1)', () => {
    const r = rig({ dummyAt: 0.2, guard: true });
    const g = r.dummy as GuardDummy;
    const hits: Array<{ blocked: boolean; guardBreak: boolean; n: number; landed: boolean }> = [];
    r.player['ctx']?.bus.on('fight:hit', (e) => hits.push({ blocked: e.blocked === true, guardBreak: e.guardBreak === true, n: e.n, landed: e.landed }));
    r.press('attack');
    r.tick(6);
    r.press('attack');
    r.tick(32);
    expect(g.blocked.map((h) => h.kind)).toEqual(['bite', 'bite']);
    expect(g.hits).toHaveLength(0);
    expect(r.combat.filter((c) => c.startsWith('bite'))).toEqual(['bite:start', 'bite:block:dummy', 'bite:start', 'bite:block:dummy']);
    expect(r.feel.filter((f) => f.why === 'block').map((f) => f.sec)).toEqual([COMBAT.hitStop.block, COMBAT.hitStop.block]);
    r.press('attack');
    expect(r.player.combatInfo()).toMatchObject({ lungeKind: 'finisher' });
    r.tick(20);
    expect(g.hits.map((h) => [h.kind, h.n, h.guardBreak === true])).toEqual([['lunge', COMBAT.lunge.damage - COMBAT.guard.breakSoak, true]]);
    expect(hits.map((h) => (h.blocked ? 'blocked' : h.guardBreak ? `break -${h.n}` : `-${h.n}`))).toEqual(['blocked', 'blocked', `break -${COMBAT.lunge.damage - COMBAT.guard.breakSoak}`]);
  });

  it('P4-082 guard: a plain lunge after a dodge is blocked too (only the finisher and a counter break it)', () => {
    const r = rig({ dummyAt: 1.3, guard: true });
    const g = r.dummy as GuardDummy;
    r.input.inject('move', [0, 1]);
    r.press('dodge');
    r.input.inject('move', [0, 0]);
    r.tick(21);
    r.press('attack');
    expect(r.player.combatInfo()).toMatchObject({ act: 'lunge', lungeKind: 'dodge' });
    r.tick(30);
    expect(g.hits).toHaveLength(0);
    expect(g.blocked.map((h) => h.kind)).toEqual(['lunge']);
  });

  it('P4-067 a bite that misses breaks the chain: the next attack is a bite again', () => {
    const r = rig({ fightOn: true });
    for (let i = 0; i < 3; i++) {
      r.press('attack');
      r.tick(24);
    }
    expect(r.starts.map((s) => s.act)).toEqual(['bite', 'bite', 'bite']);
  });

  it('P4-067 hold attack through a bite: it lunges as the bite ends', () => {
    const r = rig({ dummyAt: 0.9 });
    r.input.inject('attack', true);
    r.tick(25);
    r.input.inject('attack', false);
    expect(r.starts.map((s) => `${s.act}${s.kind ? `:${s.kind}` : ''}`)).toEqual(['bite', 'lunge:hold']);
  });

  it('P4-067 perfect dodge: a dodge with a strike due slows the world and opens a free counter lunge for 0.6 s', () => {
    let due: number | null = 0.1;
    const r = rig({ dummyAt: 0.9, threat: () => due });
    r.press('dodge');
    due = null;
    expect(r.combat).toEqual(['dodge:start', 'dodge:perfect']);
    expect(r.feel).toEqual([{ kind: 'slowmo', sec: COMBAT.perfect.slowFor, why: 'perfect_dodge' }]);
    r.tick(21 + 30);
    expect(r.player.combatInfo().counter).toBe(true);
    const st0 = r.player.snapshot().stamina;
    r.press('attack');
    expect(r.starts.at(-1)).toEqual({ act: 'lunge', kind: 'counter', cost: 0 });
    r.tick(3);
    expect(r.player.snapshot().stamina).toBeGreaterThanOrEqual(st0 - 1e-6);
  });

  it('P4-067 an early dodge (the strike far off) is a plain dodge: no slow motion, the 0.3 s lunge window', () => {
    const r = rig({ dummyAt: 0.9, threat: () => 0.3 });
    r.press('dodge');
    expect(r.combat).toEqual(['dodge:start']);
    r.tick(21 + 30);
    r.press('attack');
    expect(r.starts.at(-1)?.act).toBe('bite');
  });

  it('P5-011 sneaking behind an unaware rat: Takedown prompt, attack springs to the nape (no stamina, a 0.4 m scuffle), it goes down', () => {
    const r = rig({ dummyAt: 0.42, takedown: { yaw: 0 } });
    const d = r.dummy as TakedownDummy;
    r.input.inject('sneak', true);
    r.tick(10);
    expect(r.player.combatInfo().prompt).toBe('dummy');
    const st0 = r.player.snapshot().stamina;
    r.press('attack');
    expect(r.starts.at(-1)).toEqual({ act: 'takedown', cost: 0 });
    expect(d.calls[0]).toBe(`seize ${TAKEDOWN.seize}`);
    r.tick(Math.ceil(TAKEDOWN.hitAt * 60) + 1);
    expect(d.calls).toContain('down haru');
    expect(r.combat).toContain('takedown:hit:dummy');
    const sc = r.noises.filter((n) => n.kind === 'scuffle');
    expect(sc).toHaveLength(1);
    expect(sc[0]?.radius).toBeCloseTo(0.4 * SURFACE_INFO.tile.loud, 6);
    // Beside its shoulder, the snout on the nape, the feet clear of its body.
    const p = r.player.snapshot();
    const n = napePoint(d.takedown() as TakedownSubject);
    const tip = snoutAt(p.pos, p.yaw);
    expect(Math.hypot(tip[0] - n[0], tip[1] - n[2])).toBeLessThan(TAKEDOWN.tol);
    expect(Math.hypot(p.pos[0], p.pos[2] - 0.42)).toBeGreaterThan(0.1);
    r.tick(40);
    expect(r.player.snapshot().stamina).toBeGreaterThanOrEqual(st0 - 1e-6);
    expect(r.player.combatInfo().act).toBe('none');
  });

  it('P5-011 no takedown from the front, on an alert rat, or walking: attack is the plain bite', () => {
    for (const o of [{ yaw: Math.PI }, { yaw: 0, state: 'alert' as const }]) {
      const r = rig({ dummyAt: 0.2, takedown: o });
      r.input.inject('sneak', true);
      r.tick(10);
      expect(r.player.combatInfo().prompt).toBeNull();
      r.press('attack');
      expect(r.starts.at(-1)?.act).toBe('bite');
      expect((r.dummy as TakedownDummy).calls).toEqual([]);
    }
    const w = rig({ dummyAt: 0.2, takedown: { yaw: 0 } });
    w.tick(10);
    expect(w.player.combatInfo().prompt).toBeNull();
    w.press('attack');
    expect(w.starts.at(-1)?.act).toBe('bite');
  });
});

describe('bottle-cap shield in the player (P5-012)', () => {
  const shieldRig = (o: Parameters<typeof rig>[0] = {}) => {
    const r = rig(o);
    const shield: string[] = [];
    r.player.setGadget('bottlecap_shield');
    // The rig's bus is private to it: listen through the context.
    (r.player as unknown as { ctx: VerbContext }).ctx.bus.on('player:shield', (e) => shield.push(`${e.phase}${e.kind ? `:${e.kind}` : ''}${e.miss ? `:${e.miss}` : ''}`));
    return { ...r, shield };
  };

  it('hold block raises the guard only with the shield in the slot; up, it walks at 0.6 of the speed, never sprints or dodges', () => {
    const r = shieldRig();
    r.input.inject('block', true);
    r.tick(2);
    expect(r.player.shieldInfo().up).toBe(true);
    expect(r.shield).toContain('up');
    // Walk with the guard up: the top speed is 0.6 of a walk; holding sprint does not sprint.
    r.input.inject('move', [0, 1]);
    r.input.inject('sprint', true);
    r.tick(90);
    const guarded = r.player.snapshot().speed;
    expect(r.player.snapshot().sprinting).toBe(false);
    r.input.inject('sprint', false);
    r.input.inject('block', false);
    r.tick(90);
    const free = r.player.snapshot().speed;
    expect(guarded / free).toBeGreaterThan(0.55);
    expect(guarded / free).toBeLessThan(0.65);
    r.input.inject('move', [0, 0]);
    r.tick(60);
    // No dodge while up.
    r.input.inject('block', true);
    r.tick(2);
    r.press('dodge');
    r.tick(3);
    expect(r.player.combatInfo().act).toBe('none');
    expect(r.starts.filter((s) => s.act === 'dodge')).toHaveLength(0);
    // With the Thread-Line in the slot block does nothing.
    r.input.inject('block', false);
    r.tick(2);
    r.player.setGadget('thread_line');
    r.input.inject('block', true);
    r.tick(3);
    expect(r.player.shieldInfo().up).toBe(false);
    expect(r.player.shieldInfo().gear.worn).toBe(false);
  });

  it('a strike in front is blocked for its stamina (a lunge shoves 0.4 m back); from the side or behind it is not', () => {
    const r = shieldRig();
    r.input.inject('block', true);
    r.tick(30);
    const s0 = r.player.snapshot().stamina ?? 1;
    expect(r.player.guardStrike('bite', [0, 0, 0.4], 'g1')).toBe('block');
    r.tick(1);
    expect(s0 - (r.player.snapshot().stamina ?? 1)).toBeCloseTo(0.05, 3);
    const z0 = r.player.snapshot().pos[2];
    expect(r.player.guardStrike('lunge', [0.1, 0, 0.45], 'g1')).toBe('block');
    r.tick(20);
    expect(s0 - (r.player.snapshot().stamina ?? 1)).toBeCloseTo(0.2, 3);
    expect(z0 - r.player.snapshot().pos[2]).toBeGreaterThan(0.36);
    expect(z0 - r.player.snapshot().pos[2]).toBeLessThan(0.42);
    const at = r.player.snapshot().pos;
    expect(r.player.guardStrike('bite', [at[0] + 0.4, 0, at[2]], 'g2')).toBe('none');
    expect(r.player.guardStrike('bite', [at[0], 0, at[2] - 0.4], 'g2')).toBe('none');
    expect(r.shield.filter((x) => x.startsWith('open'))).toEqual(['open:bite:side', 'open:bite:behind']);
    expect(r.feel.filter((f) => f.why === 'shield')).toHaveLength(2);
  });

  it('a raise within 0.2 s of the hit is a perfect block: no cost, a 0.15 s slow to 0.3; the guard drops at 0 stamina', () => {
    const r = shieldRig();
    r.tick(30);
    r.input.inject('block', true);
    r.tick(9);
    const s0 = r.player.snapshot().stamina ?? 1;
    expect(r.player.guardStrike('bite', [0, 0, 0.4], 'g1')).toBe('perfect');
    expect(r.player.snapshot().stamina).toBeCloseTo(s0, 6);
    expect(r.feel).toContainEqual({ kind: 'slowmo', sec: 0.15, why: 'perfect_block' });
    expect(r.shield).toContain('perfect:bite');
    // Lunges until the bar runs dry: the guard drops and the next strike is not blocked.
    let n = 0;
    while ((r.player.snapshot().stamina ?? 0) > 1e-6 && n < 20) {
      expect(r.player.guardStrike('lunge', [0, 0, r.player.snapshot().pos[2] + 0.45], 'g1')).toBe('block');
      r.tick(15);
      n++;
    }
    expect(n).toBeGreaterThan(5);
    r.tick(1);
    expect(r.player.shieldInfo().up).toBe(false);
    expect(r.shield).toContain('drop');
    expect(r.player.guardStrike('bite', [0, 0, r.player.snapshot().pos[2] + 0.4], 'g1')).toBe('none');
  });
});
