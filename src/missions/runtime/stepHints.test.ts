import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import type { HintsMode } from '../../core/settings';
import { MISSION_DEFS } from '../defs/index';
import type { MissionFacts } from './mission';
import { StepHintDirector } from './stepHintDirector';
import { goalLine, HINT_HOLD, HINT_HOLD_CONTROL, HINT_MIN_UP, hintActions, PROGRESS_METERS, QUIET_WAIT, RETURN_AFTER, StepHintRule, type HintState, type StepSample } from './stepHints';

const seenStore = (): { ids: Set<string>; has(id: string): boolean; add(id: string): void } => {
  const ids = new Set<string>();
  return { ids, has: (id) => ids.has(id), add: (id) => void ids.add(id) };
};
const sample = (o: Partial<StepSample> = {}): StepSample => ({ now: 0, stepId: 's1', hint: 'Keep out of the gas', mode: 'smart', fuller: false, quiet: true, have: null, distance: 20, region: 'a', ...o });
/** Runs the rule at 5 Hz from `from` to `to`; returns the last state. */
const run = (r: StepHintRule, from: number, to: number, o: Partial<StepSample> = {}): HintState => {
  let last: HintState = { up: false, why: null, faded: null };
  for (let t = from; t <= to + 1e-6; t += 0.2) last = r.update(sample({ ...o, now: t }));
  return last;
};

describe('P6-002 hint rules', () => {
  it('shows a step once when it first starts, on a fresh save only', () => {
    const seen = seenStore();
    const r = new StepHintRule(seen);
    expect(r.update(sample())).toMatchObject({ up: true, why: 'first' });
    expect(seen.has('s1')).toBe(true);
    const again = new StepHintRule(seen);
    expect(again.update(sample()).up).toBe(false);
  });

  it('fades after its hold, and a hint with a control waits longer', () => {
    const r = new StepHintRule(seenStore());
    r.update(sample());
    expect(run(r, 0.2, HINT_HOLD - 0.4).up).toBe(true);
    expect(run(r, HINT_HOLD - 0.2, HINT_HOLD + 0.2)).toMatchObject({ up: false, faded: 'time' });
    const c = new StepHintRule(seenStore());
    const hint = 'Press {squeak} near a nest';
    c.update(sample({ hint }));
    expect(run(c, 0.2, HINT_HOLD + 1, { hint }).up).toBe(true);
    expect(run(c, HINT_HOLD + 1.2, HINT_HOLD_CONTROL + 0.4, { hint }).up).toBe(false);
  });

  it('comes back after 20 s with no progress, and not while the rat gets closer', () => {
    const r = new StepHintRule(seenStore());
    r.update(sample());
    const gone = HINT_HOLD + 0.2;
    expect(run(r, 0.2, gone).up).toBe(false);
    expect(run(r, gone + 0.2, gone + RETURN_AFTER - 0.4).up).toBe(false);
    expect(run(r, gone + RETURN_AFTER - 0.2, gone + RETURN_AFTER + 0.4)).toMatchObject({ up: true, why: 'return' });
    // The next return counts from the end of this show.
    const back = gone + RETURN_AFTER + HINT_HOLD + 0.6;
    expect(run(r, gone + RETURN_AFTER + 0.6, back + 1).up).toBe(false);
    expect(run(r, back + 1.2, back + RETURN_AFTER + 0.6)).toMatchObject({ up: true, why: 'return' });

    const walking = new StepHintRule(seenStore());
    walking.update(sample());
    let d = 20;
    for (let t = 0.2; t < 60; t += 0.2) {
      d -= 0.3;
      if (t > 10) expect(walking.update(sample({ now: t, distance: d })).up).toBe(false);
      else walking.update(sample({ now: t, distance: d }));
    }
    // Pacing back and forth inside the best distance is no progress.
    const pacing = new StepHintRule(seenStore());
    pacing.update(sample());
    let up = false;
    for (let t = 0.2; t < HINT_HOLD + RETURN_AFTER + 1; t += 0.2) up = pacing.update(sample({ now: t, distance: 20 - (PROGRESS_METERS - 0.1) * Math.abs(Math.sin(t)) })).up;
    expect(up).toBe(true);
  });

  it('a count going up or a new region is progress', () => {
    const r = new StepHintRule(seenStore());
    r.update(sample({ have: 0 }));
    run(r, 0.2, 25, { have: 0 });
    run(r, 25.2, 44, { have: 1 });
    expect(r.update(sample({ now: 44.2, have: 1 })).up).toBe(false);
    const c = new StepHintRule(seenStore());
    c.update(sample());
    run(c, 0.2, 25);
    expect(run(c, 25.2, 44, { region: 'b' }).up).toBe(false);
  });

  it('fades once every control it names was used, never in the first moments', () => {
    const hint = 'Press {dodge} when he flashes, then {attack}';
    expect(hintActions(hint)).toEqual(['dodge', 'attack']);
    const r = new StepHintRule(seenStore());
    r.update(sample({ hint }));
    expect(r.watching).toEqual(['dodge', 'attack']);
    r.noteUsed('dodge');
    expect(r.watching).toEqual(['attack']);
    expect(run(r, 0.2, 3, { hint }).up).toBe(true);
    r.noteUsed('attack');
    expect(r.update(sample({ now: 3.2, hint }))).toMatchObject({ up: false, faded: 'used' });
    const quick = new StepHintRule(seenStore());
    quick.update(sample({ hint }));
    quick.noteUsed('dodge');
    quick.noteUsed('attack');
    expect(quick.update(sample({ now: HINT_MIN_UP - 0.2, hint })).up).toBe(true);
    expect(quick.update(sample({ now: HINT_MIN_UP + 0.2, hint })).up).toBe(false);
  });

  it('a count going up fades the hint', () => {
    const r = new StepHintRule(seenStore());
    r.update(sample({ have: 0 }));
    expect(r.update(sample({ now: 3, have: 1 }))).toMatchObject({ up: false, faded: 'count' });
  });

  it('comes back after a catch at the step, also when the restart goes back a step first', () => {
    const seen = seenStore();
    const r = new StepHintRule(seen);
    r.update(sample());
    run(r, 0.2, 12);
    r.noteCatch('s1');
    expect(r.update(sample({ now: 15 }))).toMatchObject({ up: true, why: 'catch' });
    run(r, 15.2, 26);
    r.noteCatch('s1');
    r.update(sample({ now: 30, stepId: 's0' }));
    expect(r.update(sample({ now: 40, stepId: 's1' }))).toMatchObject({ up: true, why: 'catch' });
    expect(r.catches('s1')).toBe(2);
  });

  it('waits out a line on screen, at most QUIET_WAIT s', () => {
    const r = new StepHintRule(seenStore());
    expect(r.update(sample({ quiet: false })).up).toBe(false);
    expect(r.update(sample({ now: 2, quiet: true })).up).toBe(true);
    const long = new StepHintRule(seenStore());
    long.update(sample({ quiet: false }));
    expect(long.update(sample({ now: QUIET_WAIT + 0.1, quiet: false })).up).toBe(true);
    // A return waits for quiet as long as it takes.
    const seen = seenStore();
    seen.add('s1');
    const ret = new StepHintRule(seen);
    ret.update(sample());
    expect(ret.update(sample({ now: 30, quiet: false })).up).toBe(false);
    expect(ret.update(sample({ now: 31, quiet: true }))).toMatchObject({ up: true, why: 'return' });
  });

  it('a hint the script swaps in always shows', () => {
    const seen = seenStore();
    seen.add('s1');
    const r = new StepHintRule(seen);
    r.update(sample());
    expect(r.update(sample({ now: 5, hint: 'Sneak up behind him' }))).toMatchObject({ up: true, why: 'script' });
  });

  it('Full and fuller stay up, Off stays down, and no hint is nothing', () => {
    const r = new StepHintRule(seenStore());
    expect(run(r, 0, 60, { mode: 'full' })).toMatchObject({ up: true, why: 'always' });
    const ch1 = new StepHintRule(seenStore());
    expect(run(ch1, 0, 60, { fuller: true })).toMatchObject({ up: true, why: 'always' });
    const off = new StepHintRule(seenStore());
    expect(run(off, 0, 60, { mode: 'off' }).up).toBe(false);
    const none = new StepHintRule(seenStore());
    expect(run(none, 0, 60, { hint: null }).up).toBe(false);
  });

  it('a tip is due at two catches, at four, once each, and a new mission forgets', () => {
    const r = new StepHintRule(seenStore());
    r.noteCatch('s1');
    expect(r.tipDue('s1')).toBe(false);
    r.noteCatch('s2');
    expect(r.tipDue('s2')).toBe(false);
    r.noteCatch('s1');
    expect(r.tipDue('s1')).toBe(true);
    r.tipSaid('s1');
    expect(r.tipDue('s1')).toBe(false);
    r.noteCatch('s1');
    r.noteCatch('s1');
    expect(r.tipDue('s1')).toBe(true);
    r.reset();
    expect(r.catches('s1')).toBe(0);
  });

  it('the goal line is the words before the first colon or full stop, only on a step with a hint', () => {
    expect(goalLine('Climb the roof ladder: the rooftops run beside his street', true)).toBe('Climb the roof ladder');
    expect(goalLine('Chase the thief. Do not lose him', true)).toBe('Chase the thief');
    expect(goalLine('Fight Gonzo: bait his charge into a wall, then bite him', true)).toBe('Fight Gonzo');
    expect(goalLine('Climb the roof ladder: the rooftops run beside his street', false)).toBe('Climb the roof ladder: the rooftops run beside his street');
    expect(goalLine('Gather the four pups', true)).toBe('Gather the four pups');
    expect(goalLine('Wait: not yet', true)).toBe('Wait: not yet');
  });

  it('no goal line of a story step comes out empty or loses its verb', () => {
    for (const def of Object.values(MISSION_DEFS)) {
      for (const n of def.objectives) expect(goalLine(n.text, !!n.hint).split(' ')[0]).toBe(n.text.split(' ')[0]?.replace(/[:.]$/, ''));
    }
  });
});

describe('P6-002 step hint director', () => {
  const build = (o: { mode?: HintsMode; chapter?: number | null } = {}) => {
    const bus = new EventBus<GameEvents>();
    const said: string[] = [];
    let accept = true;
    let now = 0;
    const facts: MissionFacts = {
      id: 'M16',
      status: 'running',
      objective: { id: 'm16_gather', text: 'Gather the four pups: all of them', hint: 'Press {squeak} near a nest', tip: 'Squeak at each nest.', type: 'scripted', region: 'a' },
      target: [0, 0, 0],
    } as unknown as MissionFacts;
    const seen = new Set<string>();
    const dir = new StepHintDirector({
      bus,
      facts: () => facts,
      mode: () => o.mode ?? 'smart',
      chapter: () => (o.chapter === undefined ? 2 : o.chapter),
      now: () => now,
      seen: { has: (id) => seen.has(id), add: (id) => void seen.add(id) },
      down: () => false,
      distance: () => 5,
      region: () => 'a',
      lineUp: () => false,
      say: (def) => {
        if (accept) said.push(def.lines[0]?.text ?? '');
        return accept;
      },
    });
    const tick = (secs: number): void => {
      for (let t = 0; t < secs; t += 0.05) {
        now += 0.05;
        dir.step(0.05);
      }
    };
    const retry = (): void => bus.emit('mission:event', { type: 'retry', data: { source: 'mission' } });
    return { dir, bus, tick, retry, said, facts, reject: (v: boolean) => (accept = !v) };
  };

  // P6-058: Gonzo's brain sends its events with no `data` at all ('gonzo_enters', 'gonzo_charge', `retry_phase1`), and `data` is optional on
  // the event. The listener read `.source` off it, which threw inside `emit`, out of `startFight` and out of every frame of the fight.
  it('a mission event with no data neither throws nor counts as anything', () => {
    const b = build();
    const bus = b.bus;
    expect(() => bus.emit('mission:event', { type: 'gonzo_enters' })).not.toThrow();
    expect(() => bus.emit('mission:event', { type: 'retry' })).not.toThrow();
    expect(() => bus.emit('mission:event', { type: 'start' })).not.toThrow();
    // A brain's 'retry' with no source is not the mission's catch: two of them never reach the tip.
    b.tick(3);
    expect(b.said).toEqual([]);
  });

  it('every event Gonzo\'s brain sends with no data reaches the rule without a throw, with its mission source events still read', () => {
    const b = build();
    for (const type of ['gonzo_enters', 'gonzo_roar', 'gonzo_charge_tell', 'gonzo_beaten', 'retry_phase1']) expect(() => b.bus.emit('mission:event', { type })).not.toThrow();
    b.tick(2);
    b.retry();
    b.retry();
    b.tick(3);
    expect(b.said).toEqual(['Squeak at each nest.']);
  });

  it('says the tip after two catches, once, when a line can start', () => {
    const b = build();
    b.tick(2);
    b.retry();
    b.tick(3);
    expect(b.said).toEqual([]);
    b.retry();
    b.reject(true);
    b.tick(3);
    expect(b.said).toEqual([]);
    b.reject(false);
    b.tick(3);
    expect(b.said).toEqual(['Squeak at each nest.']);
    b.tick(10);
    expect(b.said).toHaveLength(1);
  });

  it('never in Off', () => {
    const off = build({ mode: 'off' });
    off.tick(2);
    off.retry();
    off.retry();
    off.tick(5);
    expect(off.said).toEqual([]);
  });

  it('gives the HUD the goal line from Chapter 2 on in Smart and Off, the full text in Chapter 1 and Full', () => {
    const t = 'Climb the roof ladder: the rooftops run beside his street';
    expect(build().dir.goal('M27', t, true)).toBe('Climb the roof ladder');
    expect(build({ mode: 'off' }).dir.goal('M27', t, true)).toBe('Climb the roof ladder');
    expect(build({ mode: 'full' }).dir.goal('M27', t, true)).toBe(t);
    expect(build({ chapter: 1 }).dir.goal('M07', t, true)).toBe(t);
    expect(build({ chapter: null }).dir.goal('LAB', t, true)).toBe(t);
  });

  it('Chapter 1 keeps its hint up with no sample yet, Off hides it', () => {
    expect(build({ chapter: 1 }).dir.hintUp('M07')).toBe(true);
    expect(build({ chapter: 1, mode: 'off' }).dir.hintUp('M07')).toBe(false);
    expect(build({ mode: 'full' }).dir.hintUp('M27')).toBe(true);
    const b = build();
    expect(b.dir.hintUp('M16')).toBe(false);
    b.tick(0.5);
    expect(b.dir.hintUp('M16')).toBe(true);
  });
});

describe('P6-002 teaching hints', () => {
  it("M07's Hold F and M41's tap jump still show at the first time", () => {
    const hintOf = (m: string, re: RegExp): string => {
      const n = MISSION_DEFS[m]?.objectives.find((o) => re.test(o.hint ?? ''));
      if (!n?.hint) throw new Error(`no hint ${re} in ${m}`);
      return n.hint;
    };
    for (const hint of [hintOf('M07', /Hold \{gnaw\}/), hintOf('M41', /tap \{jump\}/), hintOf('M41', /tap of \{jump\}/)]) {
      expect(new StepHintRule(seenStore()).update(sample({ hint }))).toMatchObject({ up: true, why: 'first' });
    }
  });
});
