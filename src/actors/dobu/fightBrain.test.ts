import { describe, expect, it } from 'vitest';
import { FightBrain, FightGroup, type BrainEvent } from './fightBrain';
import { DOBU } from './tuning';

const DT = 1 / 60;

/** Steps the group and the brains for `sec` s at a fixed distance to the foe; returns every event with its time. */
function run(group: FightGroup, brains: FightBrain[], sec: number, dist: (b: FightBrain) => number | null, t0 = 0): Array<{ t: number; id: string; e: BrainEvent }> {
  const out: Array<{ t: number; id: string; e: BrainEvent }> = [];
  const n = Math.round(sec / DT);
  for (let i = 1; i <= n; i++) {
    group.step(DT);
    for (const b of brains) {
      const r = b.step(DT, { dist: dist(b) });
      for (const e of r.events) out.push({ t: t0 + i * DT, id: b.id, e });
    }
  }
  return out;
}

describe('FightBrain (P3-014, GAME.md Dobu-kai rats)', () => {
  it('approaches from afar, circles in the 0.35 to 0.5 m band, then winds up', () => {
    const g = new FightGroup('g');
    const b = new FightBrain('grunt_a', 'grunt', g);
    const far = b.step(DT, { dist: 3 });
    expect(far.intent.phase).toBe('approach');
    expect(far.intent.move).toBe('toward');
    expect(far.intent.speed).toBe(DOBU.move.run);
    const near = b.step(DT, { dist: 0.45 });
    expect(near.intent.phase).toBe('circle');
    expect(near.intent.want).toBeGreaterThanOrEqual(DOBU.fight.circleMin - 1e-9);
    expect(near.intent.want).toBeLessThanOrEqual(DOBU.fight.circleMax + 1e-9);
    const ev = run(g, [b], 3, () => 0.45);
    expect(ev.some((x) => x.e.kind === 'windup')).toBe(true);
  });

  it('telegraphs: a bite after a 0.35 s rear back, a lunge after a 0.6 s crouch; the jaws open only in the strike', () => {
    for (const [attack, dist, len] of [['bite', 0.36, DOBU.bite.windup], ['lunge', 0.8, DOBU.lunge.windup]] as const) {
      const g = new FightGroup('g');
      const b = new FightBrain(`t_${attack}`, 'grunt', g);
      const ev = run(g, [b], 4, () => dist);
      const w = ev.find((x) => x.e.kind === 'windup');
      const s = ev.find((x) => x.e.kind === 'strike');
      expect(w && w.e.kind === 'windup' ? w.e.attack : null).toBe(attack);
      expect(s).toBeTruthy();
      // The strike starts the telegraph's length after the windup (to the step).
      expect(Math.abs((s?.t ?? 0) - (w?.t ?? 0) - len)).toBeLessThanOrEqual(DT + 1e-9);
    }
    // The jaws are shut through the whole windup.
    const g = new FightGroup('g');
    const b = new FightBrain('jaws', 'grunt', g);
    b.force('bite');
    let open = false;
    for (let i = 0; i < Math.round(DOBU.bite.windup / DT) - 1; i++) {
      b.step(DT, { dist: 0.42 });
      open ||= b.jawsOpen;
      expect(b.phase).toBe('windup');
      expect(b.strikeIn).not.toBeNull();
    }
    expect(open).toBe(false);
    for (let i = 0; i < 4; i++) b.step(DT, { dist: 0.42 });
    expect(b.phase).toBe('strike');
    expect(b.jawsOpen).toBe(true);
  });

  it('one attack token per group: never two rats in a windup or strike at once, and every rat gets a turn', () => {
    const g = new FightGroup('pack');
    const brains = ['a', 'b', 'c'].map((id) => new FightBrain(id, 'grunt', g));
    let both = 0;
    const n = Math.round(20 / DT);
    for (let i = 0; i < n; i++) {
      g.step(DT);
      for (const b of brains) b.step(DT, { dist: 0.44 });
      const busy = brains.filter((b) => b.phase === 'windup' || b.phase === 'strike').length;
      if (busy > 1) both++;
    }
    expect(both).toBe(0);
    expect(new Set(g.log)).toEqual(new Set(['a', 'b', 'c']));
    expect(g.log.length).toBeGreaterThanOrEqual(6);
  });

  it('a hit staggers: the windup is cut, the token goes back, the rat stands for the stagger time', () => {
    const g = new FightGroup('g');
    const b = new FightBrain('st', 'grunt', g);
    b.force('lunge');
    b.step(DT, { dist: 0.7 });
    expect(b.phase).toBe('windup');
    expect(g.holder).toBe('st');
    const ev: BrainEvent[] = [];
    expect(b.takeHit(1, 0.4, ev)).toBe(true);
    expect(b.phase).toBe('stagger');
    expect(g.holder).toBeNull();
    expect(b.health).toBe(DOBU.health.grunt - 1);
    expect(ev.some((e) => e.kind === 'hurt')).toBe(true);
    const steps = Math.round(0.4 / DT);
    for (let i = 0; i < steps - 1; i++) {
      const r = b.step(DT, { dist: 0.7 });
      expect(r.intent.phase).toBe('stagger');
      expect(r.intent.move).toBe('knock');
    }
    b.step(DT, { dist: 0.7 });
    b.step(DT, { dist: 0.7 });
    expect(b.phase).toBe('circle');
  });

  it('P4-082: a hit on a staggered rat staggers it afresh (its knockback plays out in full)', () => {
    const g = new FightGroup('g');
    const b = new FightBrain('x', 'grunt', g);
    b.takeHit(1, 1.0);
    for (let i = 0; i < 48; i++) b.step(DT, { dist: 0.4 });
    expect(b.phase).toBe('stagger');
    b.takeHit(1, 0.4);
    expect(b.t).toBe(0);
    for (let i = 0; i < 20; i++) expect(b.step(DT, { dist: 0.4 }).intent.move).toBe('knock');
  });

  it('5 health for a grunt (P4-082, was 3), 2 for the thief; at 0 it is beaten and runs off for good', () => {
    const g = new FightGroup('g');
    const grunt = new FightBrain('gr', 'grunt', g);
    const thief = new FightBrain('th', 'thief', g);
    expect(grunt.health).toBe(5);
    expect(thief.health).toBe(2);
    const ev: BrainEvent[] = [];
    grunt.takeHit(2, 0.6, ev);
    grunt.takeHit(2, 0.4, ev);
    expect(grunt.alive).toBe(true);
    grunt.takeHit(1, 0.4, ev);
    expect(grunt.alive).toBe(false);
    expect(grunt.phase).toBe('flee');
    expect(ev.filter((e) => e.kind === 'beaten')).toHaveLength(1);
    // Beaten: no more hits, no token, it runs away whatever the distance.
    expect(grunt.takeHit(1, 0.4)).toBe(false);
    for (let i = 0; i < 120; i++) {
      g.step(DT);
      const r = grunt.step(DT, { dist: 0.4 });
      expect(r.intent.move).toBe('away');
      expect(r.intent.speed).toBe(DOBU.flee.speed);
    }
    expect(g.holder).not.toBe('gr');
    thief.takeHit(2, 0.6);
    expect(thief.phase).toBe('flee');
  });

  it('a lunge that lands stops its dash and recovers short; one that misses leaves a long opening', () => {
    const g = new FightGroup('g');
    const b = new FightBrain('l', 'grunt', g);
    b.force('lunge');
    for (let i = 0; i < Math.round(DOBU.lunge.windup / DT) + 2; i++) b.step(DT, { dist: 0.7 });
    expect(b.phase).toBe('strike');
    b.landed();
    expect(b.phase).toBe('recover');
    expect(b.hit).toBe(true);
    let n = 0;
    while (b.phase === 'recover' && n < 200) {
      b.step(DT, { dist: 0.7 });
      n++;
    }
    expect(n * DT).toBeCloseTo(DOBU.lunge.recoverHit, 1);
    const m = new FightBrain('m', 'grunt', new FightGroup('h'));
    m.force('lunge');
    for (let i = 0; i < Math.round((DOBU.lunge.windup + DOBU.lunge.dash) / DT) + 3; i++) m.step(DT, { dist: 0.7 });
    expect(m.phase).toBe('recover');
    expect(m.hit).toBe(false);
    n = 0;
    while (m.phase === 'recover' && n < 200) {
      m.step(DT, { dist: 0.7 });
      n++;
    }
    expect(n * DT).toBeGreaterThan(DOBU.lunge.recoverMiss - 0.1);
  });

  it('no foe: it stands and gives a held token back; a windup in hand still plays out', () => {
    const g = new FightGroup('g');
    const b = new FightBrain('n', 'grunt', g);
    g.request('n');
    const r = b.step(DT, { dist: null });
    expect(r.intent.move).toBe('still');
    expect(g.holder).toBeNull();
    b.force('bite');
    for (let i = 0; i < Math.round(DOBU.bite.windup / DT) + 2; i++) b.step(DT, { dist: null });
    expect(b.phase).toBe('strike');
  });
});

describe('called off (P3-035)', () => {
  it('a rat called off gives the token back and runs, unhurt and not beaten', () => {
    const g = new FightGroup('m20');
    const b = new FightBrain('g1', 'grunt', g);
    b.force('bite');
    expect(b.holdsToken).toBe(true);
    const ev: BrainEvent[] = [];
    b.runOff(ev);
    expect(b.phase).toBe('flee');
    expect(b.holdsToken).toBe(false);
    expect(b.alive).toBe(true);
    expect(ev.some((e) => e.kind === 'beaten')).toBe(false);
    expect(b.step(DT, { dist: 0.5 }).intent).toMatchObject({ phase: 'flee', move: 'away' });
  });

  it('P5-012: a perfect block (parry) staggers the striker 0.8 s, gives the token back and counts its strike as a miss', () => {
    const g = new FightGroup('g');
    const b = new FightBrain('parry_a', 'grunt', g);
    b.force('bite');
    const ev = run(g, [b], DOBU.bite.windup + 0.05, () => 0.36);
    expect(ev.some((x) => x.e.kind === 'strike')).toBe(true);
    expect(b.phase).toBe('strike');
    const out: BrainEvent[] = [];
    b.parry(0.8, out);
    expect(out).toContainEqual({ kind: 'recover', attack: 'bite', hit: false });
    expect(b.phase).toBe('stagger');
    expect(b.holdsToken).toBe(false);
    expect(b.jawsOpen).toBe(false);
    expect(b.health).toBe(b.maxHealth);
    // Still staggered just short of 0.8 s, back to circling just after.
    run(g, [b], 0.78, () => 0.36);
    expect(b.phase).toBe('stagger');
    run(g, [b], 0.04, () => 0.36);
    expect(b.phase).toBe('circle');
    // Only a strike can be parried.
    const c = new FightBrain('parry_b', 'grunt', new FightGroup('h'));
    c.parry(0.8);
    expect(c.phase).toBe('approach');
  });

  it('P5-028: a minimum windup holds the telegraph longer (Gonzo\'s grunts: 0.8 s), the strike after it', () => {
    const g = new FightGroup('boss');
    const b = new FightBrain('slow', 'grunt', g);
    b.minWindup = 0.8;
    b.force('bite');
    let t = 0;
    let struck: number | null = null;
    for (let i = 0; i < 120 && struck === null; i++) {
      t += 1 / 60;
      const r = b.step(1 / 60, { dist: 0.4 });
      if (r.events.some((e) => e.kind === 'strike')) struck = t;
    }
    expect(struck).not.toBeNull();
    expect(struck ?? 0).toBeGreaterThanOrEqual(0.8 - 1e-6);
    expect(struck ?? 9).toBeLessThan(0.8 + 2 / 60);
  });

  it('P5-104: a group reset after a long fight plays the next fight exactly like a new group (its clock from 0)', () => {
    const play = (g: FightGroup): string => {
      const brains = ['gonzo_grunt_1_1', 'gonzo_grunt_1_2', 'gonzo_grunt_1_3'].map((id) => new FightBrain(id, 'grunt', g));
      return run(g, brains, 12, () => 0.42)
        .map((x) => `${x.t.toFixed(4)} ${x.id} ${x.e.kind}`)
        .join('|');
    };
    const used = new FightGroup('gonzo');
    // An earlier fight's 517 s in the page: the clock's float sum is far from a whole number of steps over 60.
    for (let i = 0; i < 31020; i++) used.step(DT);
    used.reset();
    expect(used.clock).toBe(0);
    expect(play(used)).toBe(play(new FightGroup('gonzo')));
  });
});

