import { describe, expect, it } from 'vitest';
import { scriptHostDefaults } from '../runtime/testHost';
import m01Dialogue from '../../data/dialogue/M01.json';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { loadDialogue } from '../../narrative/dialogueData';
import type { MissionScriptHost } from '../runtime/def';
import { BEAT_OF, composeFinale, createM01Script, FINALE_ID, inTrench, M01, nearPups, onWetPipe } from './script';
import { BRIDGE, NESTS, SHRINE } from '../../world/regions/den/layout';

function setup(opts: { fresh?: boolean; current?: string } = {}) {
  const bus = new EventBus<GameEvents>();
  const played: string[] = [];
  const events: Array<{ type: string; data?: unknown }> = [];
  const floods: Array<{ level: number; blocked: boolean }> = [];
  bus.on('mission:event', (e) => events.push(e));
  bus.on('world:flood', (e) => floods.push(e));
  const st = { current: opts.current ?? M01.move, elapsed: 0, feet: [-2.3, 0, 0.95] as Vec3Tuple, placed: [] as string[], gap: null as number | null, completed: [] as string[] };
  const dialogue = {
    active: false,
    play: (id: string): Promise<boolean> => {
      played.push(id);
      return Promise.resolve(true);
    },
  };
  const host: MissionScriptHost = {
    ...scriptHostDefaults(),
    bus,
    dialogue,
    fresh: opts.fresh ?? true,
    feet: () => st.feet,
    anchor: () => null,
    placePlayer: (a) => {
      st.placed.push(a);
      return true;
    },
    checkpointAnchor: () => 'a_chest_east',
    current: () => st.current,
    complete: (id) => void st.completed.push(id),
    goalGap: () => st.gap,
    elapsed: () => st.elapsed,
    emit: (type, data = {}) => bus.emit('mission:event', { type, data: { ...data, source: 'mission' } }),
  };
  const script = createM01Script(host);
  const run = async (seconds: number, dt = 1 / 30): Promise<void> => {
    for (let t = 0; t < seconds; t += dt) {
      st.elapsed += dt;
      script.step(dt);
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { bus, played, events, floods, st, script, run, dialogue };
}

describe('M01 director', () => {
  it('P4-059: the squeeze step ends on the crawl out of the drawer slot\'s east mouth, not on a place (nor a crawl back west)', async () => {
    const { bus, st, run, script } = setup({ fresh: false, current: M01.squeeze });
    // East of the chest without a squeeze (a hop the stock now closes, or a teleport): nothing.
    st.feet = [-0.45, 0, 1.29];
    await run(0.2);
    expect(st.completed).toEqual([]);
    // Through it the other way (east to west): nothing.
    bus.emit('player:squeezed', { gap: 'matchbox_drawer', from: 'b', to: 'a', pos: [-1.04, 0, 1.285] });
    await run(0.2);
    expect(st.completed).toEqual([]);
    // Another gap: nothing.
    bus.emit('player:squeezed', { gap: 'other_gap', from: 'a', to: 'b', pos: [-0.66, 0, 1.285] });
    await run(0.2);
    expect(st.completed).toEqual([]);
    // Through the drawer west to east: done.
    bus.emit('player:squeezed', { gap: 'matchbox_drawer', from: 'a', to: 'b', pos: [-0.66, 0, 1.285] });
    await run(0.1);
    expect(st.completed).toEqual([M01.squeeze]);
    script.dispose();
  });

  it('plays the wake dialogue at a fresh start and not when resuming', async () => {
    const a = setup();
    await a.run(0.2);
    expect(a.played).toEqual(['M01_wake']);
    const b = setup({ fresh: false });
    await b.run(0.2);
    expect(b.played).toEqual([]);
  });

  it('drops lines for beats the player already left', async () => {
    const a = setup();
    await a.run(0.1);
    a.dialogue.active = true; // something is still on screen while the player moves on
    a.st.current = M01.climb;
    await a.run(0.1);
    a.st.current = M01.squeeze;
    await a.run(0.1);
    a.st.current = M01.pipe;
    await a.run(0.1);
    a.dialogue.active = false;
    await a.run(0.5);
    expect(a.played).toEqual(['M01_wake', 'M01_pipe']);
  });

  it('never cuts a line mid sentence; the next beat instruction takes over at the line end (P2-116, P2-129)', async () => {
    const a = setup({ current: M01.pipe });
    type Filter = (line: { id?: string }, index: number) => boolean;
    const d = a.dialogue as typeof a.dialogue & { currentId: string | null; stop(): void; stops: number; filter?: Filter; end?: () => void; atLineEnd: boolean[] };
    d.currentId = null;
    d.atLineEnd = [];
    d.stops = 0;
    d.stop = () => {
      d.stops++;
    };
    const play = d.play;
    d.play = ((id: string, filter?: Filter, opts?: { atLineEnd?: boolean }) => {
      d.atLineEnd.push(opts?.atLineEnd === true);
      d.active = true; // "Sprint across before the drip floods it" stays on screen
      d.currentId = id;
      if (filter) d.filter = filter;
      void play(id);
      return new Promise<boolean>((res) => {
        d.end = () => {
          d.active = false;
          d.currentId = null;
          res(true);
        };
      });
    }) as typeof d.play;
    await a.run(0.2);
    expect(a.played).toEqual(['M01_pipe']);
    expect(d.filter?.({ id: 'M01_130' }, 1)).toBe(true); // "Watch your breath" while the pipe is current
    // The rat is across: the pups objective starts while the pipe line still shows.
    a.st.current = M01.pups;
    a.bus.emit('mission:event', { type: 'objective_start', data: { id: M01.pups, source: 'mission' } });
    await a.run(0.2);
    expect(d.stops).toBe(0); // the sentence finishes
    expect(d.filter?.({ id: 'M01_130' }, 1)).toBe(false); // the stale stamina instruction is skipped
    expect(d.filter?.({ id: 'M01_140' }, 2)).toBe(true); // "Whoa, whoa, whoa!" is not refused by the filter
    // P2-129: "Pups ahead... Sneak past" takes over at the end of the pipe line on screen; the pipe flavour after it is dropped.
    expect(a.played).toEqual(['M01_pipe', 'M01_pups']);
    expect(d.atLineEnd).toEqual([false, true]);
  });

  it('P2-129: a story line is skipped as the rat reaches the goal; the next beat instruction is never skipped', async () => {
    const a = setup({ current: M01.move });
    type Filter = (line: { id?: string; text?: string }, index: number) => boolean;
    const filters: Filter[] = [];
    const play = a.dialogue.play;
    a.dialogue.play = ((id: string, filter?: Filter) => {
      if (filter) filters.push(filter);
      return play(id);
    }) as typeof a.dialogue.play;
    a.st.gap = 1;
    await a.run(0.1);
    for (let i = 0; i < 30; i++) {
      a.st.gap = Math.max(0, 1 - (i + 1) / 30); // 1 m/s toward the ladder
      await a.run(1 / 30);
    }
    const f = filters[0];
    expect(f?.({ id: 'M01_020', text: 'Haru. Hatch. Now. The rain will not wait, and neither will I.' }, 1)).toBe(false); // 5 s line, there in a step
    // The climb starts with the rat at the old goal: the ladder instruction must not see that old arrival.
    a.st.current = M01.climb;
    a.st.gap = 0.4;
    a.bus.emit('mission:event', { type: 'objective_start', data: { id: M01.climb, source: 'mission' } });
    expect(f?.({ id: 'M01_050', text: 'The chopsticks. Climb them. Jump, then hold on.' }, 0)).toBe(true);
  });

  it('says the shrine line then the squeeze line when the player is on time', async () => {
    const a = setup();
    await a.run(0.1);
    a.st.current = M01.climb;
    await a.run(0.1);
    a.st.current = M01.squeeze;
    await a.run(0.3);
    const i = a.played.indexOf('M01_shrine');
    expect(i).toBeGreaterThan(-1);
    expect(a.played.indexOf('M01_squeeze')).toBeGreaterThan(i);
  });

  it('a woken pup is a detection, a stirred one only a line', async () => {
    const a = setup({ current: M01.pups });
    await a.run(0.2);
    a.bus.emit('pup:state', { id: 'pup1', event: 'stirred', state: 'stirred', meter: 0.5 });
    await a.run(0.3);
    expect(a.events.some((e) => e.type === 'detected')).toBe(false);
    a.bus.emit('pup:state', { id: 'pup1', event: 'woke', state: 'awake', meter: 1 });
    await a.run(0.3);
    const det = a.events.filter((e) => e.type === 'detected');
    expect(det).toHaveLength(1);
    expect((det[0]?.data as { source?: string }).source).toBeUndefined(); // raw event, so the runtime counts it
  });

  it('the finale gets the "not one pup woke" line only when none woke', async () => {
    const quiet = composeFinale(m01Dialogue, false).lines.map((l) => l.text);
    const loud = composeFinale(m01Dialogue, true).lines.map((l) => l.text);
    expect(quiet.some((t) => t.startsWith('Not one pup woke'))).toBe(true);
    expect(loud.some((t) => t.startsWith('Not one pup woke'))).toBe(false);
    expect(quiet.length).toBe(loud.length + 1);
    const a = setup({ current: M01.pups });
    await a.run(0.1);
    expect((await loadDialogue(FINALE_ID))?.lines.some((l) => l.text.startsWith('Not one pup woke'))).toBe(true);
    a.bus.emit('pup:state', { id: 'pup2', event: 'woke', state: 'awake', meter: 1 });
    expect((await loadDialogue(FINALE_ID))?.lines.some((l) => l.text.startsWith('Not one pup woke'))).toBe(false);
  });

  it('floods the pipe during beat 4 only, blocks it, and clears it when the beat ends or the script is disposed', async () => {
    const a = setup({ current: M01.pipe });
    await a.run(10);
    expect(a.floods.length).toBeGreaterThan(0);
    expect(a.floods.every((f) => !f.blocked)).toBe(true);
    await a.run(15);
    expect(a.floods.some((f) => f.blocked)).toBe(true);
    a.st.current = M01.pups;
    await a.run(0.2);
    expect(a.floods.at(-1)).toEqual({ level: 0, blocked: false });
    const b = setup({ current: M01.move });
    await b.run(40);
    expect(b.floods).toEqual([]);
  });

  it('plays the water sounds during the flood and stops the trickle when the beat ends', async () => {
    const a = setup({ current: M01.pipe });
    const sfx: string[] = [];
    a.bus.on('sfx:play', (e) => sfx.push(`${e.id}${e.loop ? ':' + e.loop : ''}`));
    await a.run(30);
    expect(sfx).toContain('sfx_water_trickle_loop:start');
    expect(sfx).toContain('sfx_water_rush');
    a.st.current = M01.pups;
    await a.run(0.2);
    expect(sfx.at(-1)).toBe('sfx_water_trickle_loop:stop');
  });

  it('never takes the pipe away from under the rat', async () => {
    const a = setup({ current: M01.pipe });
    a.st.feet = [1.5, BRIDGE.topH, BRIDGE.z];
    await a.run(40);
    expect(a.floods.some((f) => f.level > 0.9)).toBe(true);
    expect(a.floods.every((f) => !f.blocked)).toBe(true);
  });

  it('sends a rat that fell in the trench back to the checkpoint, once, and restarts the flood', async () => {
    const a = setup({ current: M01.pipe });
    await a.run(5);
    a.st.feet = [0.6, -0.1, -0.2];
    await a.run(0.2);
    expect(a.st.placed).toEqual(['a_chest_east']);
    expect(a.events.filter((e) => e.type === 'fell')).toHaveLength(1);
    expect(a.floods.at(-1)).toEqual({ level: 0, blocked: false });
    expect(a.played).toContain('M01_fall');
  });

  it('P2-066: the double jump lines follow the ladder lines; the dais drop plays only on the dais', async () => {
    const a = setup({ current: M01.climb });
    await a.run(0.3);
    expect(a.played).toEqual(['M01_ladder', 'M01_ladder_ledge']);
    const b = setup({ current: M01.climb });
    await b.run(0.1);
    b.st.feet = [SHRINE.cx, SHRINE.h, SHRINE.cz];
    b.st.current = M01.squeeze;
    await b.run(0.4);
    expect(b.played.slice(-3)).toEqual(['M01_shrine', 'M01_dais_drop', 'M01_squeeze']);
    // The drop line is stale once the rat is down: the filter skips it (and Haru's answer) off the dais.
    type Filter = (line: { id?: string }, index: number, lines: Array<{ id?: string }>) => boolean;
    const filters: Filter[] = [];
    const d = setup({ current: M01.climb });
    const play = d.dialogue.play;
    d.dialogue.play = ((id: string, filter?: Filter) => {
      if (filter) filters.push(filter);
      return play(id);
    }) as typeof d.dialogue.play;
    await d.run(0.1);
    const f = filters[0];
    d.st.feet = [SHRINE.cx, SHRINE.h, SHRINE.cz];
    expect(f?.({ id: 'M01_340' }, 0, [])).toBe(true);
    expect(f?.({ id: 'M01_350' }, 1, [])).toBe(true);
    d.st.feet = [SHRINE.cx + 0.6, 0, SHRINE.cz];
    expect(f?.({ id: 'M01_340' }, 0, [])).toBe(false);
    expect(f?.({ id: 'M01_350' }, 1, [])).toBe(false);
    const c = setup({ current: M01.squeeze, fresh: false });
    await c.run(0.3);
    expect(c.played).toEqual(['M01_squeeze']); // on the floor (a restart at the drawer): no drop line
  });

  it('P2-066: the pipe balance lines play once when the rat steps onto the wet pipe', async () => {
    const a = setup({ current: M01.pipe });
    await a.run(0.2);
    a.bus.emit('player:mode', { from: 'ground', to: 'balance', reason: 'walk_on' });
    await a.run(0.2);
    expect(a.played).not.toContain('M01_pipe_balance'); // still on the bank: another line (the LED string) is no pipe
    a.st.feet = [BRIDGE.x0 + 0.3, BRIDGE.topH, BRIDGE.z];
    a.bus.emit('player:mode', { from: 'ground', to: 'balance', reason: 'walk_on' });
    a.bus.emit('player:mode', { from: 'balance', to: 'ground', reason: 'off' });
    a.bus.emit('player:mode', { from: 'ground', to: 'balance', reason: 'walk_on' });
    await a.run(0.3);
    expect(a.played.filter((id) => id === 'M01_pipe_balance')).toHaveLength(1);
  });

  it('P2-066: beat 5 asks for a rear up; rearing near the nests spots the pups (once)', async () => {
    const a = setup({ current: M01.pups });
    await a.run(0.3);
    expect(a.played).toEqual(['M01_pups', 'M01_rear_pups']);
    a.bus.emit('player:rear', { up: true }); // far from the nests
    expect(a.events.some((e) => e.type === 'pups_spotted')).toBe(false);
    const n = NESTS.pups[0];
    a.st.feet = [n.x - 1.2, 0, n.z - 0.6];
    a.bus.emit('player:rear', { up: true });
    a.bus.emit('player:rear', { up: true });
    expect(a.events.filter((e) => e.type === 'pups_spotted')).toHaveLength(1);
  });

    it('geometry helpers', () => {
    expect(onWetPipe([0.6, 0.06, -0.5])).toBe(true);
    expect(onWetPipe([0.6, 0, -0.5])).toBe(false);
    expect(onWetPipe([0.6, 0.06, -0.2])).toBe(false);
    expect(inTrench([0.6, -0.1, 0])).toBe(true);
    expect(inTrench([0.2, -0.1, 0])).toBe(false);
    expect(BEAT_OF[M01.pups]).toBe(5);
    expect(onWetPipe([BRIDGE.x1 - 0.1, BRIDGE.topH, BRIDGE.z])).toBe(true);
    expect(nearPups([NESTS.pups[0].x, 0, NESTS.pups[0].z - 2])).toBe(true);
    expect(nearPups([0, 0, 0])).toBe(false);
  });
});
