import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { SaveStore } from '../../meta/save';
import type { Interactable } from '../../systems/interact';
import { TEST_MISSION } from '../defs/TEST';
import type { MissionDef } from './def';
import { DEFAULT_REACH_RADIUS, DEFAULT_TALK_RADIUS, MissionRuntime, type DialogueHost, type MissionHost } from './mission';
import { LINK_ENTER, type LinkSpot } from './triggers';
import type { RetryChoice, RetryInfo } from './retry';

type Anchors = Record<string, Vec3Tuple>;

const WORLD: Record<string, { anchors: Anchors; links: Array<{ to: string; via: string }> }> = {
  test_room: {
    anchors: { start: [-1.5, 0, 0], lane_step: [-0.8, 0, -0.9], talk_spot: [-0.3, 0, 0.05], door_course: [0.9, 0, -1.4] },
    links: [{ to: 'test_course', via: 'door_course' }],
  },
  test_course: {
    anchors: { start: [0, 0, 0], door_room: [-0.5, 0, 0.5], a_hop: [0, 0, 2.5] },
    links: [{ to: 'test_room', via: 'door_room' }],
  },
};

class FakeHost implements MissionHost {
  bus = new EventBus<GameEvents>();
  systems: Array<(dt: number) => void> = [];
  region: string | undefined;
  feet: Vec3Tuple | null = null;
  interactables: Interactable[] = [];
  objects = 0;
  needed: string[] = [];
  preloaded: string[] = [];
  loads: string[] = [];
  spawnActors?: MissionHost['spawnActors'];
  playCutscene?: MissionHost['playCutscene'];
  stopCutscene?: MissionHost['stopCutscene'];
  retryCover?: MissionHost['retryCover'];
  retryAhead?: MissionHost['retryAhead'];
  skipEnabled?: MissionHost['skipEnabled'];
  quiet: boolean[] = [];
  faces: Array<string | null> = [];
  addSystem(fn: (dt: number) => void): () => void {
    this.systems.push(fn);
    return () => {
      this.systems = this.systems.filter((s) => s !== fn);
    };
  }
  ensurePlaying(): void {}
  regionId(): string | undefined {
    return this.region;
  }
  async loadRegion(id: string, _variant: Record<string, string>, spawn?: string, opts?: { quiet?: boolean; face?: string }): Promise<void> {
    this.quiet.push(opts?.quiet === true);
    this.faces.push(opts?.face ?? null);
    await Promise.resolve();
    this.region = id;
    this.interactables = [];
    this.loads.push(`${id}@${spawn ?? ''}`);
    this.feet = [...(WORLD[id]?.anchors[spawn ?? 'start'] ?? [0, 0, 0])] as Vec3Tuple;
    this.bus.emit('region:loaded', { id });
  }
  playerFeet(): Vec3Tuple | null {
    return this.feet;
  }
  anchor(name: string): Vec3Tuple | null {
    return (this.region && WORLD[this.region]?.anchors[name]) || null;
  }
  links(): LinkSpot[] {
    const w = this.region ? WORLD[this.region] : undefined;
    return (w?.links ?? []).map((l) => ({ ...l, pos: w!.anchors[l.via]! }));
  }
  async travel(via: string): Promise<unknown> {
    const link = this.links().find((l) => l.via === via);
    if (!link) return null;
    const from = this.region!;
    const back = WORLD[link.to]!.links.find((l) => l.to === from)!.via;
    await this.loadRegion(link.to, {}, back);
    return { from, to: link.to };
  }
  addInteractable(i: Interactable): () => void {
    this.interactables.push(i);
    return () => {
      this.interactables = this.interactables.filter((x) => x !== i);
    };
  }
  addObject(): () => void {
    this.objects++;
    return () => {
      this.objects--;
    };
  }
  setNeeded(ids: string[]): void {
    this.needed = ids;
  }
  async preload(id: string): Promise<void> {
    this.preloaded.push(id);
  }
  tick(seconds: number, dt = 1 / 60): void {
    for (let t = 0; t < seconds; t += dt) for (const s of [...this.systems]) s(dt);
  }
  stand(anchor: string): void {
    this.feet = [...this.anchor(anchor)!] as Vec3Tuple;
  }
}

class FakeDialogue implements DialogueHost {
  played: string[] = [];
  active = false;
  currentId: string | null = null;
  currentLineId: string | null = null;
  ended = 0;
  /** The fake's line stays up after endLine unless `endDrops` (a real DialogueSystem ends it in 0.15 s). */
  endDrops = true;
  endLine(): boolean {
    this.ended++;
    if (this.endDrops) this.currentLineId = null;
    return true;
  }
  known = true;
  private resolve: ((v: boolean) => void) | null = null;
  play(id: string): Promise<boolean> {
    this.played.push(id);
    if (!this.known) return Promise.resolve(false);
    this.active = true;
    this.currentId = id;
    return new Promise((r) => {
      this.resolve = r;
    });
  }
  finish(): void {
    this.active = false;
    this.currentId = null;
    this.resolve?.(true);
  }
  tick(): void {}
  stop(): void {
    this.active = false;
    this.currentId = null;
  }
  skip(): void {
    this.finish();
  }
}

function rig(def: MissionDef = TEST_MISSION): { host: FakeHost; dlg: FakeDialogue; save: SaveStore; mr: MissionRuntime } {
  const host = new FakeHost();
  const dlg = new FakeDialogue();
  const save = new SaveStore(null);
  const mr = new MissionRuntime({ host, dialogue: dlg, save, defs: (id) => (id === def.id ? def : undefined), cheeseVisual: () => ({ position: { set: () => undefined }, rotation: { y: 0 }, removeFromParent: () => undefined, visible: true }) as never });
  return { host, dlg, save, mr };
}
const flush = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('MissionRuntime stale instructions (P2-116 attempt 3)', () => {
  const def: MissionDef = { ...TEST_MISSION, instructions: { L_lane: ['reach_lane'] } };
  const lines = (mr: MissionRuntime) => mr.command('lines') as { violations: string[] };

  it('ends an instruction on screen as soon as its objective is done', async () => {
    const { host, dlg, mr } = rig(def);
    await mr.start('TEST');
    Object.assign(dlg, { active: true, currentId: 'TEST_x', currentLineId: 'L_lane' });
    host.tick(0.2);
    expect(dlg.ended).toBe(0); // its objective is still current
    host.stand('lane_step');
    host.tick(1 / 60);
    expect(mr.facts().objective?.id).toBe('talk');
    expect(dlg.ended).toBe(1);
    host.tick(1);
    expect(lines(mr).violations).toEqual([]);
  });

  it('logs a violation when the instruction is still up 0.3 s after its objective ended', async () => {
    const { host, dlg, mr } = rig(def);
    dlg.endDrops = false;
    await mr.start('TEST');
    Object.assign(dlg, { active: true, currentId: 'TEST_x', currentLineId: 'L_lane' });
    host.stand('lane_step');
    host.tick(0.25);
    expect(lines(mr).violations).toEqual([]);
    host.tick(0.2);
    expect(dlg.ended).toBe(1);
    expect(lines(mr).violations.length).toBe(1);
    expect(lines(mr).violations[0]).toMatch(/L_lane still up 0\.3\d s after its objective ended \(now talk\)/);
  });

  it('never ends a flavour line (no instruction rule)', async () => {
    const { host, dlg, mr } = rig(def);
    await mr.start('TEST');
    Object.assign(dlg, { active: true, currentId: 'TEST_x', currentLineId: 'L_story' });
    host.stand('lane_step');
    host.tick(0.5);
    expect(dlg.ended).toBe(0);
    expect(lines(mr).violations).toEqual([]);
  });
});

describe('MissionRuntime line pace and cuts (P2-129)', () => {
  const def: MissionDef = { ...TEST_MISSION, lines: { TEST_story: ['reach_lane', 'talk'] }, instructions: { L_course: ['reach_course'], L_talk: ['talk'] } };
  const lines = (mr: MissionRuntime) => mr.command('lines') as { violations: string[]; paceTable: string[]; pace: Array<{ objective: string; delay: number | null }> };
  const line = (host: FakeHost, dialogue: string, id: string | null, seconds: number): void =>
    host.bus.emit('dialogue:line', { speaker: 'ginko', text: `line ${id}`, index: 0, total: 1, dialogue, line: id, seconds });

  it('logs a story line replaced before its read time; a line that ran its time is fine', async () => {
    const { host, mr } = rig(def);
    await mr.start('TEST');
    line(host, 'TEST_story', 'S_1', 2);
    host.tick(2.05);
    line(host, 'TEST_story', 'S_2', 2);
    host.tick(1);
    expect(lines(mr).violations).toEqual([]);
    line(host, 'TEST_other', 'O_1', 1);
    expect(lines(mr).violations[0]).toMatch(/cut: TEST_story S_2 "line S_2" up 1\.0\d s of 2\.00 s, replaced by TEST_other O_1/);
  });

  it('a voiced line uses its real on-screen time: shorter than the estimate is no cut, longer is one', async () => {
    const { host, mr } = rig(def);
    await mr.start('TEST');
    // Estimate 4 s, voice 1.5 s: the next line at 1.8 s is fine.
    line(host, 'TEST_story', 'S_1', 4);
    host.bus.emit('dialogue:voice', { dialogue: 'TEST_story', line: 'S_1', seconds: 1.5 });
    host.tick(1.8);
    line(host, 'TEST_story', 'S_2', 4);
    expect(lines(mr).violations).toEqual([]);
    // Estimate 1 s, voice 3 s: the next line at 2 s cuts it.
    host.bus.emit('dialogue:voice', { dialogue: 'TEST_story', line: 'S_2', seconds: 3 });
    host.tick(2);
    line(host, 'TEST_other', 'O_1', 1);
    expect(lines(mr).violations[0]).toMatch(/cut: TEST_story S_2 .* of 3\.00 s/);
  });

  it('keeps a pace table: the first instruction of each objective and its delay; a late one is a violation', async () => {
    const { host, mr } = rig(def);
    await mr.start('TEST');
    host.stand('lane_step');
    host.tick(1 / 60);
    expect(mr.facts().objective?.id).toBe('talk');
    host.tick(1);
    line(host, 'TEST_x', 'L_talk', 3);
    const t = lines(mr);
    expect(t.pace.map((r) => r.objective)).toEqual(['talk']);
    expect(t.pace[0]?.delay).toBeGreaterThan(0.9);
    expect(t.pace[0]?.delay).toBeLessThan(1.1);
    expect(t.paceTable[0]).toMatch(/^talk .* L_talk/);
    expect(t.violations).toEqual([]);
  });
});

describe('MissionRuntime (TEST mission)', () => {
  it('rejects an unknown mission id', async () => {
    await expect(rig().mr.start('M99')).rejects.toThrow(/unknown mission/);
  });

  it('starts in the start region on the start anchor with the first objective active', async () => {
    const { host, mr } = rig();
    await mr.start('TEST');
    expect(host.loads).toEqual(['test_room@start']);
    const f = mr.facts();
    expect(f.status).toBe('running');
    expect(f.objective?.id).toBe('reach_lane');
    expect(f.counts).toEqual({ done: 0, total: 3 });
    expect(host.objects).toBe(2); // two hidden cheese in test_room
  });

  it('runs reach, talk, travel, reach to completion and updates the save', async () => {
    const { host, dlg, save, mr } = rig();
    const events: string[] = [];
    host.bus.on('mission:event', (e) => events.push(e.type));
    await mr.start('TEST');

    host.stand('lane_step');
    host.tick(0.1);
    expect(mr.facts().objective?.id).toBe('talk');
    expect(mr.facts().checkpoint).toBe('cp1');
    // The talk spot is now a real interactable; dialogue does not start until it is used.
    const spot = host.interactables.find((i) => i.id === 'talk_talk');
    expect(spot?.prompt).toBe('Talk');
    expect(dlg.played).toEqual([]);
    host.stand('talk_spot');
    spot!.use!();
    expect(dlg.played).toEqual(['TEST_chat']);
    expect(spot!.enabled!()).toBe(false); // busy talking
    dlg.finish();
    await flush();
    expect(mr.facts().objective?.id).toBe('reach_course');
    expect(mr.facts().checkpoint).toBe('cp2');

    // Walk onto the link anchor: the runtime travels, the next region binds, the course preloads earlier.
    expect(host.preloaded).toContain('test_course');
    host.stand('door_course');
    host.tick(0.1);
    await flush();
    expect(host.region).toBe('test_course');
    host.stand('a_hop');
    host.tick(0.1);
    expect(mr.status).toBe('complete');
    const res = mr.results!;
    expect(res.outcome).toBe('complete');
    expect(res.grade).toBe('S'); // no detections and under 2 minutes
    expect(res.optional).toEqual({ id: 'quick', text: 'Finish in under 2 minutes', done: true, kind: 'under_time' });
    expect(res.objectives).toEqual({ done: 3, total: 3 });
    expect(res.cheeseGained).toBe(5);
    const s = save.get();
    expect(s.cheese).toBe(5);
    expect(s.missions['TEST']?.completed).toBe(true);
    expect(s.lastMission).toBe('TEST');
    expect(events).toEqual(expect.arrayContaining(['start', 'objective_start', 'objective_complete', 'checkpoint', 'travel', 'complete']));
  });

  it('objectiveTarget points at the anchor here and at the link toward another region', async () => {
    const { host, mr } = rig();
    expect(mr.objectiveTarget()).toBeNull();
    await mr.start('TEST');
    expect(mr.facts().title).toBe('Runtime Test');
    expect(mr.objectiveTarget()).toEqual(WORLD['test_room']!.anchors['lane_step']);
    mr.command('complete', { id: 'reach_lane' });
    expect(mr.objectiveTarget()).toEqual(WORLD['test_room']!.anchors['talk_spot']);
    mr.command('complete', { id: 'talk' });
    // The last objective lives in test_course: from test_room the marker points at the door link.
    expect(mr.objectiveTarget()).toEqual(WORLD['test_room']!.anchors['door_course']);
    host.tick(0.05); // the first look at the links primes the trigger
    host.stand('door_course');
    host.tick(0.1);
    await flush();
    expect(mr.objectiveTarget()).toEqual(WORLD['test_course']!.anchors['a_hop']);
    mr.abandon();
    expect(mr.objectiveTarget()).toBeNull();
  });

  it('P4-057: objectiveGoal gives the ground ring its spot and radius (a reach, a talk, a link)', async () => {
    const { mr } = rig();
    await mr.start('TEST');
    expect(mr.objectiveGoal()).toEqual({ pos: WORLD['test_room']!.anchors['lane_step'], radius: DEFAULT_REACH_RADIUS });
    mr.command('complete', { id: 'reach_lane' });
    expect(mr.objectiveGoal()).toEqual({ pos: WORLD['test_room']!.anchors['talk_spot'], radius: DEFAULT_TALK_RADIUS });
    mr.command('complete', { id: 'talk' });
    expect(mr.objectiveGoal()).toEqual({ pos: WORLD['test_room']!.anchors['door_course'], radius: LINK_ENTER });
    mr.abandon();
  });

  it('does not bounce back through the arrival link', async () => {
    const { host, mr } = rig();
    await mr.start('TEST');
    mr.command('complete', { id: 'reach_lane' });
    mr.command('complete', { id: 'talk' });
    host.tick(0.05); // the first look at the links primes the trigger
    host.stand('door_course');
    host.tick(0.1);
    await flush();
    expect(host.region).toBe('test_course');
    expect(host.feet).toEqual(WORLD['test_course']!.anchors['door_room']);
    host.tick(1);
    await flush();
    expect(host.region).toBe('test_course');
    expect(host.loads).toEqual(['test_room@start', 'test_course@door_room']);
  });

  it('collects hidden cheese on touch and pays 10 each on completion', async () => {
    const { host, save, mr } = rig();
    const got: string[] = [];
    host.bus.on('cheese:collect', (e) => got.push(`${e.id} ${e.found}/${e.total}`));
    await mr.start('TEST');
    host.feet = [-0.9, 0, 0.9];
    host.tick(0.1);
    expect(got).toEqual(['cheese_1 1/3']);
    expect(host.objects).toBe(1);
    host.tick(0.5);
    expect(got).toHaveLength(1); // not twice
    mr.command('complete', { id: 'reach_lane' });
    mr.command('complete', { id: 'talk' });
    mr.command('complete', { id: 'reach_course' });
    expect(mr.results?.cheese).toMatchObject({ found: 1, total: 3 });
    expect(save.get().cheese).toBe(5 + 10);
    expect(save.get().missions['TEST']?.cheeseFound).toEqual(['cheese_1']);
  });

  it('restarts from the latest checkpoint with graph, clock and cheese restored', async () => {
    const { host, mr } = rig();
    await mr.start('TEST');
    host.feet = [-0.9, 0, 0.9];
    host.tick(0.1); // cheese_1
    host.stand('lane_step');
    host.tick(0.2); // reach_lane done -> cp1
    const elapsed = mr.facts().elapsed;
    host.tick(5);
    await mr.restart();
    expect(host.loads.at(-1)).toBe('test_room@lane_step');
    const f = mr.facts();
    expect(f.status).toBe('running');
    expect(f.objective?.id).toBe('talk');
    expect(f.elapsed).toBeGreaterThan(0.05); // the clock keeps the value from when the checkpoint was reached
    expect(f.elapsed).toBeLessThanOrEqual(elapsed);
    expect(f.cheese.found).toEqual(['cheese_1']);
    expect(host.objects).toBe(1); // cheese_1 is not placed again
    expect(host.interactables.some((i) => i.id === 'talk_talk')).toBe(true);
  });

  it('a knock out (P2-058) restarts from the latest checkpoint through the normal restart path, no results screen', async () => {
    const { host, mr } = rig();
    expect(mr.knockout()).toBe(false); // nothing running: the region puts the rat back itself
    await mr.start('TEST');
    host.stand('lane_step');
    host.tick(0.2); // cp1
    const events: string[] = [];
    host.bus.on('mission:event', (e) => events.push(e.type));
    expect(mr.knockout()).toBe(true);
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toContain('knockout');
    expect(events).toContain('restart');
    expect(events).not.toContain('failed');
    expect(mr.results).toBeNull();
    expect(host.loads.at(-1)).toBe('test_room@lane_step');
    expect(mr.facts().status).toBe('running');
  });

  it('restarts from the beginning when no checkpoint was reached', async () => {
    const { host, mr } = rig();
    await mr.start('TEST');
    host.tick(2);
    await mr.restart();
    expect(host.loads.at(-1)).toBe('test_room@start');
    expect(mr.facts().elapsed).toBe(0);
    expect(mr.facts().objective?.id).toBe('reach_lane');
  });

  it('starts from checkpoint 2: earlier objectives done, rat on the checkpoint anchor', async () => {
    const { host, mr } = rig();
    await mr.start('TEST', { checkpoint: 2 });
    expect(host.loads).toEqual(['test_room@talk_spot']);
    expect(mr.facts().done).toEqual(['reach_lane', 'talk']);
    expect(mr.facts().objective?.id).toBe('reach_course');
    await expect(mr.start('TEST', { checkpoint: 9 })).rejects.toThrow(/no checkpoint/);
  });

  it('a dialogue with no data still lets the mission move on', async () => {
    const def: MissionDef = { ...TEST_MISSION, objectives: [{ id: 't', type: 'talk', text: 'Hear it', dialogue: 'NOPE_x', auto: true }, { id: 'r', type: 'reach', text: 'Go', anchor: 'lane_step', after: ['t'] }] };
    const { dlg, mr, host } = rig(def);
    dlg.known = false;
    await mr.start('TEST');
    await flush();
    expect(mr.facts().objective?.id).toBe('r');
    host.stand('lane_step');
    host.tick(0.1);
    expect(mr.status).toBe('complete');
  });

  it('counts detections from mission events and fails on a failing timer', async () => {
    const def: MissionDef = { ...TEST_MISSION, objectives: [{ id: 'r', type: 'reach', text: 'Go', anchor: 'lane_step' }, { id: 'clock', type: 'timer', text: 'Hurry', seconds: 3, onExpire: 'fail' }] };
    const { host, mr } = rig(def);
    await mr.start('TEST');
    host.bus.emit('mission:event', { type: 'detected', data: { by: 'cat' } });
    expect(mr.facts().detections).toBe(1);
    host.tick(3.2);
    // P2-113: the timer fail goes back to the start (no checkpoint yet) through the caught flow, never the results screen.
    expect(mr.status).toBe('starting'); // no host flow in this rig: the restart begins at once
    expect(mr.facts().lastFail).toEqual({ reason: 'timer clock ran out', text: 'Out of time' });
    expect(mr.facts().timesCaught).toBe(0); // out of time is not a catch
    await flush();
    expect(mr.status).toBe('running');
    expect(mr.results).toBeNull();
  });

  it('P2-113: a catch restarts at the checkpoint with progress kept, counts Times caught and a detection for the grade', async () => {
    const { host, mr, save } = rig();
    const events: Array<{ type: string; data?: unknown }> = [];
    host.bus.on('mission:event', (e) => events.push(e));
    await mr.start('TEST');
    host.stand('lane_step');
    host.tick(0.2); // reach_lane done -> cp1
    host.tick(2);
    host.bus.emit('mission:event', { type: 'caught', data: { by: 'cook', how: 'stomp' } });
    expect(mr.status).toBe('starting');
    expect(mr.results).toBeNull();
    const retry = events.find((e) => e.type === 'retry');
    expect(retry?.data).toMatchObject({ reason: 'caught', text: 'Caught', caught: 1, checkpoint: 'cp1' });
    // A second catch in the same moment does nothing more.
    host.bus.emit('mission:event', { type: 'caught', data: { by: 'cook', how: 'grab' } });
    await flush();
    expect(mr.status).toBe('running');
    expect(host.loads.at(-1)).toBe('test_room@lane_step');
    const f = mr.facts();
    expect(f.objective?.id).toBe('talk');
    expect(f.timesCaught).toBe(1);
    expect(f.detections).toBe(1);
    expect(events.some((e) => e.type === 'failed')).toBe(false);
    mr.command('complete', { id: 'talk' });
    mr.command('complete', { id: 'reach_course' });
    expect(mr.status).toBe('complete');
    expect(mr.results?.timesCaught).toBe(1);
    expect(mr.results?.detections).toBe(1);
    expect(mr.results?.grade).toBe('B'); // the catch is a detection: no S or A
    expect(save.get().missions['TEST']?.bestGrade).toBe('B');
  });

  it('P2-113: the host flow wraps the reload; a start at a checkpoint is a checkpoint the catch returns to', async () => {
    const { host, mr } = rig();
    const seen: Array<{ reason: string; text: string; holdMs: number; back?: string; step?: string | null }> = [];
    let reload: (() => Promise<unknown>) | null = null;
    host.retryCover = (info, r) => {
      seen.push(info);
      reload = r;
      return Promise.resolve();
    };
    await mr.start('TEST', { checkpoint: 2 });
    mr.fail('capsule_seen');
    // P4-057: the flow also says where it goes back to and the step it restarts at (the tracker's numbering).
    expect(seen).toEqual([{ reason: 'capsule_seen', text: 'Seen with the capsule', holdMs: 350, back: 'Back to checkpoint 2 of 2', step: 'Step 3: Go through the door gap and reach the hop' }]);
    expect(mr.status).toBe('retrying');
    expect(reload).not.toBeNull();
    await reload!();
    expect(host.loads.at(-1)).toBe('test_room@talk_spot');
    expect(host.quiet.at(-1)).toBe(true); // under the black fade: no loading screen unless truly slow
    expect(mr.facts().objective?.id).toBe('reach_course');
    expect(mr.facts().timesCaught).toBe(1);
    expect(mr.knockout()).toBe(true);
    expect(seen.at(-1)).toMatchObject({ reason: 'knockout', text: 'Knocked out', holdMs: 0 });
    await reload!();
    expect(mr.facts().timesCaught).toBe(1); // a knock out is not a catch
    expect(mr.facts().retries).toBe(2);
    // P4-027: a fall over 6 m names itself; the reason stays a knock out.
    expect(mr.knockout('fall')).toBe(true);
    expect(seen.at(-1)).toMatchObject({ reason: 'knockout', text: 'Fell', holdMs: 0 });
    await reload!();
    expect(mr.facts().timesCaught).toBe(1);
  });

  it('P7-108: the flow builds the checkpoint region ahead under its fade, with the run look, only while the retry is pending', async () => {
    const { host, mr } = rig();
    const asked: Array<{ id: string; variant: Record<string, string>; fadeMs: number }> = [];
    host.retryAhead = (id, variant, fadeMs) => asked.push({ id, variant, fadeMs });
    let ahead: ((fadeMs: number) => void) | undefined;
    let reload: (() => Promise<unknown>) | null = null;
    host.retryCover = (_info, r, a) => {
      reload = r;
      ahead = a;
      return Promise.resolve();
    };
    await mr.start('TEST', { checkpoint: 2 });
    mr.fail('caught');
    expect(ahead).toBeTypeOf('function');
    expect(asked).toEqual([]); // nothing before the flow's fade starts
    ahead!(450);
    // The look the reload loads it with (the mission's variant), so the reload can take the copy; the fade's length.
    expect(asked).toEqual([{ id: 'test_room', variant: { era: 'present', time: 'night', weather: 'clear' }, fadeMs: 450 }]);
    await reload!();
    ahead!(450); // a late call after the reload (the run is no longer retrying) builds nothing
    expect(asked).toHaveLength(1);
  });

  it('P2-133: a checkpoint restart or start faces its `face` anchor; the mission start and a checkpoint without one do not', async () => {
    const def: MissionDef = {
      ...TEST_MISSION,
      checkpoints: TEST_MISSION.checkpoints.map((c, i) => (i === 0 ? { ...c, face: 'spot' } : c)),
    };
    const { host, mr } = rig(def);
    await mr.start('TEST');
    expect(host.faces.at(-1)).toBeNull();
    host.stand('lane_step');
    host.tick(0.2); // reach_lane done -> cp1
    expect(mr.facts().checkpoint).toBe(def.checkpoints[0]?.id);
    await mr.restart();
    expect(host.loads.at(-1)).toBe('test_room@lane_step');
    expect(host.faces.at(-1)).toBe('spot');
    await mr.start('TEST', { checkpoint: 1 });
    expect(host.faces.at(-1)).toBe('spot');
    if (def.checkpoints.length > 1) {
      await mr.start('TEST', { checkpoint: 2 });
      expect(host.faces.at(-1)).toBeNull();
    }
  });

  it('zone checkpoints from a region count', async () => {
    const def: MissionDef = { ...TEST_MISSION, checkpoints: [{ id: 'zone_cp', region: 'test_room', anchor: 'start', done: [], zone: 'gate' }] };
    const { host, mr } = rig(def);
    await mr.start('TEST');
    host.bus.emit('mission:event', { type: 'checkpoint', data: { id: 'gate' } });
    expect(mr.facts().checkpoint).toBe('zone_cp');
  });

  it('collect and deliver objectives follow item events', async () => {
    const def: MissionDef = { ...TEST_MISSION, objectives: [{ id: 'c', type: 'collect', text: 'Take', item: 'capsule' }, { id: 'd', type: 'deliver', text: 'Drop', at: 'spot', after: ['c'] }] };
    const { host, mr } = rig(def);
    await mr.start('TEST');
    host.bus.emit('item:pickup', { id: 'prop1', itemId: 'capsule', bulky: false });
    expect(mr.facts().objective?.id).toBe('d');
    host.bus.emit('item:deliver', { id: 'prop1', at: 'spot' });
    expect(mr.status).toBe('complete');
  });

  it('P2-017: delivery ingredients go to the pantry once per mission, completion ingredients at the end; a buff is used up', async () => {
    const def: MissionDef = {
      ...TEST_MISSION,
      objectives: [{ id: 'd', type: 'deliver', text: 'Drop', at: 'spot', count: 2 }],
      checkpoints: [],
      ingredients: [
        { id: 'cheese_rind', on: 'deliver', item: 'scrap_rind' },
        { id: 'menma', on: 'complete' },
      ],
    };
    const { host, mr, save } = rig(def);
    save.update((s) => {
      s.buff = { dish: 'cheese_rind_ramen', grade: 'A' };
    });
    await mr.start('TEST');
    host.bus.emit('item:deliver', { id: 'scrap_noodle', at: 'spot' });
    expect(save.get().ingredients).toEqual({});
    host.bus.emit('item:deliver', { id: 'scrap_rind', at: 'spot' });
    expect(save.get().ingredients).toEqual({ cheese_rind: 1, menma: 1 });
    expect(mr.status).toBe('complete');
    expect(save.get().buff).toBeNull();
  });

  it('P2-017: a cook objective completes from a cook:done with its grade', async () => {
    const def: MissionDef = { ...TEST_MISSION, objectives: [{ id: 'cook', type: 'cook', text: 'Cook', dish: 'cheese_rind_ramen' }], checkpoints: [] };
    const { host, mr } = rig(def);
    await mr.start('TEST');
    host.bus.emit('cook:done', { dish: 'menma_crunch', grade: 'A', score: 0.8 });
    expect(mr.status).toBe('running');
    host.bus.emit('cook:done', { dish: 'cheese_rind_ramen', grade: 'B', score: 0.6 });
    expect(mr.status).toBe('complete');
  });

  it('abandon clears everything placed in the world', async () => {
    const { host, mr } = rig();
    await mr.start('TEST');
    mr.command('complete', { id: 'reach_lane' });
    mr.abandon();
    expect(mr.status).toBe('idle');
    expect(host.objects).toBe(0);
    expect(host.interactables).toHaveLength(0);
    expect(mr.facts().id).toBeNull();
  });

  it('keeps only the current and next regions resident', async () => {
    const { host, mr } = rig();
    await mr.start('TEST');
    expect(host.needed).toEqual(['test_room']);
    mr.command('complete', { id: 'reach_lane' }); // the talk objective is active, the course is next
    expect(host.needed.sort()).toEqual(['test_course', 'test_room']);
  });

  it('runs a mission script: made at start, stepped while running, remade on restart, disposed at the end', async () => {
    const log: string[] = [];
    const def: MissionDef = {
      ...TEST_MISSION,
      script: (h) => {
        log.push(`make fresh=${h.fresh} current=${h.current()} cp=${h.checkpointAnchor()}`);
        return { step: () => void (log.at(-1) !== 'step' && log.push('step')), dispose: () => void log.push('dispose') };
      },
    };
    const { host, mr } = rig(def);
    await mr.start('TEST');
    host.tick(0.1);
    expect(log).toEqual(['make fresh=true current=null cp=start', 'step']);
    host.stand('lane_step');
    host.tick(0.1);
    await mr.restart(); // from checkpoint cp1: the script is made again, not fresh
    expect(log.filter((l) => l === 'dispose')).toHaveLength(1);
    expect(log.some((l) => l.startsWith('make fresh=false') && l.endsWith('cp=lane_step'))).toBe(true);
    mr.abandon();
    expect(log.filter((l) => l === 'dispose')).toHaveLength(2);
  });
});

describe('MissionDef.actors', () => {
  it('spawns the listed actors when the run starts and again on restart, and removes them when the run ends', async () => {
    const spawned: string[][] = [];
    let live = 0;
    const def: MissionDef = { ...TEST_MISSION, actors: [{ id: 'cook', archetype: 'night_cook', at: 'start', route: ['start', 'lane_step'] }] };
    const { host, mr } = rig(def);
    host.spawnActors = (list) => {
      spawned.push(list.map((a) => a.id));
      live++;
      return () => {
        live--;
      };
    };
    await mr.start('TEST');
    expect(spawned).toEqual([['cook']]);
    expect(live).toBe(1);
    await mr.restart();
    expect(spawned).toEqual([['cook'], ['cook']]);
    expect(live).toBe(1); // the first run's actors were removed
    mr.abandon();
    expect(live).toBe(0);
  });

  it('a mission without actors never asks the host', async () => {
    const { host, mr } = rig();
    let asked = 0;
    host.spawnActors = () => {
      asked++;
      return () => undefined;
    };
    await mr.start('TEST');
    expect(asked).toBe(0);
  });
});

describe('MissionRuntime cutscene objectives (P2-032)', () => {
  const def: MissionDef = {
    ...TEST_MISSION,
    id: 'CUTT',
    objectives: [
      { id: 'cut', type: 'cutscene', text: 'Watch', cutscene: 'TEST_cut', region: 'test_room' },
      { id: 'walk', type: 'reach', text: 'Walk to the lane', anchor: 'lane_step', region: 'test_room', after: ['cut'] },
    ],
    checkpoints: [],
  };
  const withCutscenes = () => {
    const r = rig(def);
    const calls: string[] = [];
    let end: ((v: { skipped: boolean }) => void) | null = null;
    let stopped = 0;
    r.host.playCutscene = (id: string) => {
      calls.push(id);
      return new Promise((res) => (end = res));
    };
    r.host.stopCutscene = () => {
      stopped++;
      end?.({ skipped: true });
    };
    return { ...r, calls, end: (skipped: boolean) => end?.({ skipped }), stopped: () => stopped };
  };

  it('completes when the cutscene plays to its end', async () => {
    const { host, mr, calls, end } = withCutscenes();
    const ev: Array<{ type: string; data?: unknown }> = [];
    host.bus.on('mission:event', (e) => ev.push(e));
    await mr.start('CUTT');
    expect(calls).toEqual(['TEST_cut']);
    host.tick(2);
    expect(mr.facts().objective?.id).toBe('cut'); // the cutscene holds the objective
    end(false);
    await flush();
    expect(mr.facts().objective?.id).toBe('walk');
    expect(ev.find((e) => e.type === 'cutscene_end')?.data).toMatchObject({ id: 'TEST_cut', skipped: false });
  });

  it('P7-191: a talk with `cutscene` plays it from the talk spot (no dialogue of its own) and completes on its end', async () => {
    const talkDef: MissionDef = {
      ...TEST_MISSION,
      id: 'CUTT',
      objectives: [
        { id: 'talk', type: 'talk', text: 'Talk', dialogue: 'T_talk', cutscene: 'TEST_cut', anchor: 'talk_spot', region: 'test_room' },
        { id: 'walk', type: 'reach', text: 'Walk to the lane', anchor: 'lane_step', region: 'test_room', after: ['talk'] },
      ],
    };
    const r = rig(talkDef);
    const calls: string[] = [];
    let end: ((v: { skipped: boolean }) => void) | null = null;
    r.host.playCutscene = (id: string) => {
      calls.push(id);
      return new Promise((res) => (end = res));
    };
    await r.mr.start('CUTT');
    expect(calls).toEqual([]);
    const spot = r.host.interactables.find((i) => i.id === 'talk_talk');
    expect(spot?.enabled?.()).toBe(true);
    spot?.use?.();
    expect(calls).toEqual(['TEST_cut']);
    expect(r.dlg.played).toEqual([]);
    expect(spot?.enabled?.()).toBe(false); // no second press while it plays
    r.host.tick(1);
    expect(r.mr.facts().objective?.id).toBe('talk');
    end!({ skipped: false });
    await flush();
    expect(r.mr.facts().objective?.id).toBe('walk');
  });

  it('completes when the cutscene is skipped', async () => {
    const { mr, end } = withCutscenes();
    await mr.start('CUTT');
    end(true);
    await flush();
    expect(mr.facts().objective?.id).toBe('walk');
  });

  it('P2-035: a story line still on screen finishes before the cutscene starts (at most 8 s)', async () => {
    const { host, dlg, mr, calls } = withCutscenes();
    dlg.active = true; // a line from the objective before is still up
    await mr.start('CUTT');
    expect(calls).toEqual([]);
    host.tick(1);
    expect(calls).toEqual([]);
    dlg.active = false;
    host.tick(0.1);
    expect(calls).toEqual(['TEST_cut']);
    // A line that never ends does not hold the cutscene for ever.
    const r2 = withCutscenes();
    r2.dlg.active = true;
    await r2.mr.start('CUTT');
    r2.host.tick(8.2);
    expect(r2.calls).toEqual(['TEST_cut']);
  });

  it('a restart stops the running cutscene and plays it again; a missing cutscene falls back to a short beat', async () => {
    const { host, mr, calls, stopped } = withCutscenes();
    await mr.start('CUTT');
    await mr.restart();
    await flush();
    expect(stopped()).toBe(1);
    expect(calls).toEqual(['TEST_cut', 'TEST_cut']);
    // No sequencer answer (no such file): the old one second beat completes it.
    host.playCutscene = () => null;
    await mr.start('CUTT');
    host.tick(1.2);
    expect(mr.facts().objective?.id).toBe('walk');
  });
});

describe('P4-070: a won mission is saved before its finale and its results', () => {
  const def: MissionDef = {
    ...TEST_MISSION,
    id: 'FIN',
    objectives: [
      { id: 'walk', type: 'reach', text: 'Walk to the lane', anchor: 'lane_step', region: 'test_room' },
      { id: 'fin', type: 'cutscene', text: 'The finale', cutscene: 'TEST_cut', region: 'test_room', after: ['walk'] },
    ],
    checkpoints: [{ id: 'cp1', region: 'test_room', anchor: 'lane_step', done: ['walk'] }],
    reward: 7,
  };
  const withFinale = () => {
    const r = rig(def);
    let end: ((v: { skipped: boolean }) => void) | null = null;
    let fail: ((e: Error) => void) | null = null;
    r.host.playCutscene = () =>
      new Promise((res, rej) => {
        end = res;
        fail = rej;
      });
    return { ...r, end: () => end?.({ skipped: false }), fail: () => fail?.(new Error('Failed to fetch dynamically imported module')) };
  };

  it('writes the completion, rewards and bests when only the finale is left, and pays once', async () => {
    const { host, mr, save, end } = withFinale();
    const ev: Array<{ type: string; data?: unknown }> = [];
    host.bus.on('mission:event', (e) => ev.push(e));
    await mr.start('FIN');
    expect(save.get().resume).toBeNull();
    host.tick(1);
    mr.command('complete', { id: 'walk' });
    await flush();
    // The finale plays, and the save already has the mission with its reward.
    expect(mr.facts().objective?.id).toBe('fin');
    expect(save.get().missions['FIN']?.completed).toBe(true);
    expect(save.get().cheese).toBe(7);
    expect(save.get().resume).toBeNull();
    expect(ev.filter((e) => e.type === 'saved').map((e) => e.data)).toEqual([expect.objectContaining({ id: 'FIN', why: 'finale' })]);
    end();
    await flush();
    expect(mr.status).toBe('complete');
    // The end pays nothing again; the results are the committed ones.
    expect(save.get().cheese).toBe(7);
    expect(save.get().missions['FIN']?.plays).toBe(1);
    expect(mr.results?.cheeseGained).toBe(7);
    expect(mr.results?.objectives).toEqual({ done: 2, total: 2 });
    expect(ev.filter((e) => e.type === 'saved')).toHaveLength(1);
  });

  it('a finale cutscene that fails counts as skipped: the mission still ends', async () => {
    const { host, mr, fail } = withFinale();
    await mr.start('FIN');
    host.tick(1);
    mr.command('complete', { id: 'walk' });
    await flush();
    fail();
    await flush();
    await flush();
    expect(mr.status).toBe('complete');
  });

  it('a checkpoint reached goes into the save at once (resume), a start at a checkpoint too', async () => {
    const { host, mr, save } = withFinale();
    const noFinale: MissionDef = { ...def, id: 'FIN2', objectives: [def.objectives[0]!, { id: 'more', type: 'reach', text: 'Back', anchor: 'talk_spot', region: 'test_room', after: ['walk'] }] };
    const r2 = rig(noFinale);
    await r2.mr.start('FIN2');
    r2.host.tick(1);
    r2.mr.command('complete', { id: 'walk' });
    await flush();
    expect(r2.save.get().resume).toEqual({ mission: 'FIN2', checkpoint: 1 });
    expect(r2.save.get().lastMission).toBe('FIN2');
    await mr.start('FIN', { checkpoint: 1 });
    expect(save.get().resume).toEqual({ mission: 'FIN', checkpoint: 1 });
    host.tick(0.1);
  });
});

describe('P7-171: skip a part after three fails in a row at one checkpoint', () => {
  const flow = (host: FakeHost): { seen: RetryInfo[]; reload: (c?: RetryChoice) => Promise<unknown> } => {
    const box = { seen: [] as RetryInfo[], reload: (async () => undefined) as (c?: RetryChoice) => Promise<unknown> };
    host.retryCover = (info, r) => {
      box.seen.push(info);
      box.reload = r;
      return Promise.resolve();
    };
    return box;
  };

  it('offers the skip on the third fail at the same checkpoint; the skip starts at the next one and caps the grade at B', async () => {
    const { host, mr, save } = rig();
    const f = flow(host);
    await mr.start('TEST', { checkpoint: 1 });
    for (let i = 1; i <= 3; i++) {
      mr.fail('debug');
      expect(f.seen.at(-1)?.skip === true).toBe(i === 3);
      expect(mr.facts().failStreak).toEqual({ checkpoint: 'cp1', count: i });
      if (i < 3) await f.reload('retry');
    }
    const toast = await f.reload('skip');
    expect(toast).toEqual({ text: 'Part skipped', back: 'On to checkpoint 2 of 2' });
    expect(host.loads.at(-1)).toBe('test_room@talk_spot');
    const st = mr.facts();
    expect(st.status).toBe('running');
    expect(st.checkpoint).toBe('cp2');
    expect(st.objective?.id).toBe('reach_course');
    expect(st.skipped).toBe(1);
    expect(st.failStreak).toBeNull();
    expect(st.done).toEqual(expect.arrayContaining(['reach_lane', 'talk']));
    expect(save.get().resume).toEqual({ mission: 'TEST', checkpoint: 2 });
    mr.command('complete', { id: 'reach_course' });
    expect(mr.status).toBe('complete');
    // No detection and under 2 minutes would be an S: the skip takes the optional and caps the grade at B.
    expect(mr.results?.detections).toBe(0);
    expect(mr.results?.optional?.done).toBe(false);
    expect(mr.results?.skipped).toBe(1);
    expect(mr.results?.grade).toBe('B');
    expect(save.get().missions['TEST']?.bestGrade).toBe('B');
  });

  it('P7-204: the runtime retry carries the streak and the offer; a script raising its own retry on a restart is tagged script', async () => {
    // Like M20: the remade (not fresh) script says its "Not this time" line through a `retry` event of its own.
    const def: MissionDef = { ...TEST_MISSION, script: (h) => (h.fresh ? undefined : h.emit('retry'), { step: () => undefined, dispose: () => undefined }) };
    const { host, mr } = rig(def);
    const f = flow(host);
    const ev: Array<{ type: string; data?: Record<string, unknown> }> = [];
    host.bus.on('mission:event', (e) => ev.push(e as { type: string; data?: Record<string, unknown> }));
    await mr.start('TEST', { checkpoint: 1 });
    for (let i = 1; i <= 3; i++) {
      mr.fail('debug');
      if (i < 3) await f.reload('retry');
    }
    const retries = ev.filter((e) => e.type === 'retry');
    const runtime = retries.filter((e) => e.data?.['script'] !== true);
    const script = retries.filter((e) => e.data?.['script'] === true);
    expect(runtime.map((e) => [e.data?.['streak'], e.data?.['skipOffered']])).toEqual([[1, false], [2, false], [3, true]]);
    expect(script.length).toBeGreaterThanOrEqual(2); // one per restart (the start at a checkpoint is not fresh either)
    expect(script.every((e) => e.data?.['streak'] === undefined && e.data?.['source'] === 'mission')).toBe(true);
  });

  it('never offers it before three fails, after a new checkpoint, at a last part with nothing to skip, or with the setting off', async () => {
    const { host, mr } = rig();
    const f = flow(host);
    await mr.start('TEST');
    mr.fail('debug');
    await f.reload('retry');
    mr.fail('debug');
    await f.reload('retry');
    host.stand('lane_step');
    host.tick(0.2); // reach_lane done -> cp1: the streak starts again
    expect(mr.facts().checkpoint).toBe('cp1');
    expect(mr.facts().failStreak).toBeNull();
    mr.fail('debug');
    expect(f.seen.map((s) => s.skip === true)).toEqual([false, false, false]);
    expect(mr.facts().failStreak).toEqual({ checkpoint: 'cp1', count: 1 });
    await f.reload('skip'); // a pick of skip on a card without the offer retries
    expect(mr.facts().checkpoint).toBe('cp1');
    expect(mr.facts().skipped).toBe(0);
    // The setting off: never offered.
    host.skipEnabled = () => false;
    for (let i = 0; i < 4; i++) {
      mr.fail('debug');
      await f.reload('retry');
    }
    expect(f.seen.slice(-4).some((s) => s.skip === true)).toBe(false);
  });

  it('P7-429: a last part that starts with a region change is offered too; the skip lands in that region on the reach', async () => {
    const { host, mr } = rig();
    const f = flow(host);
    await mr.start('TEST', { checkpoint: 2 });
    for (let i = 1; i <= 3; i++) {
      mr.fail('debug');
      expect(f.seen.at(-1)?.skip === true).toBe(i === 3);
      if (i < 3) await f.reload('retry');
    }
    const toast = await f.reload('skip');
    expect(toast).toEqual({ text: 'Part skipped', back: 'On to the end' });
    // The landing is a change of place: the loading screen covers it, not a quiet reload under the black.
    expect(host.loads.at(-1)).toBe('test_course@a_hop');
    expect(host.quiet.at(-1)).toBe(false);
    expect(mr.status).toBe('complete');
    expect(mr.results?.skipped).toBe(1);
    expect(mr.results?.grade).toBe('B');
  });

  it('P7-429: a talk a later step waits on is forced without playing; the region change lands; the closing cutscene plays', async () => {
    const def: MissionDef = {
      ...TEST_MISSION,
      id: 'LASTTALK',
      objectives: [
        { id: 'reach_lane', type: 'reach', text: 'Reach the lane', anchor: 'lane_step', region: 'test_room' },
        // An auto talk binds (plays) the moment it starts: a skip must never start it and then cut it.
        { id: 'chat', type: 'talk', text: 'Hear Ginko', dialogue: 'TEST_chat', auto: true, region: 'test_room', after: ['reach_lane'] },
        { id: 'go', type: 'reach', text: 'Reach the hop', anchor: 'a_hop', region: 'test_course', after: ['chat'] },
        { id: 'fin', type: 'cutscene', text: 'Watch', cutscene: 'TEST_fin', region: 'test_course', after: ['go'] },
      ],
      checkpoints: [{ id: 'cp1', region: 'test_room', anchor: 'lane_step', done: ['reach_lane'] }],
      cast: [],
    };
    const { host, dlg, mr, save } = rig(def);
    const f = flow(host);
    const cuts: string[] = [];
    let end: ((v: { skipped: boolean }) => void) | null = null;
    host.playCutscene = (id: string) => {
      cuts.push(id);
      return new Promise((res) => (end = res));
    };
    await mr.start('LASTTALK', { checkpoint: 1 });
    expect(dlg.played).toEqual(['TEST_chat']);
    dlg.stop();
    for (let i = 1; i <= 3; i++) {
      mr.fail('debug');
      if (i < 3) await f.reload('retry');
    }
    expect(f.seen.at(-1)?.skip).toBe(true);
    dlg.played = [];
    await f.reload('skip');
    await flush();
    expect(dlg.played).toEqual([]); // the forced talk never started (no cut voice line)
    expect(host.loads.at(-1)).toBe('test_course@a_hop');
    const st = mr.facts();
    expect(st.status).toBe('running');
    expect(st.done).toEqual(expect.arrayContaining(['reach_lane', 'chat', 'go']));
    expect(st.objective?.id).toBe('fin');
    expect(cuts).toEqual(['TEST_fin']);
    // Only the finale left: the win is saved with the skip already counted (grade at most B).
    expect(save.get().missions['LASTTALK']?.bestGrade).toBe('B');
    end!({ skipped: false });
    await flush();
    expect(mr.status).toBe('complete');
    expect(mr.results?.skipped).toBe(1);
  });
});
