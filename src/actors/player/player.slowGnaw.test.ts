import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { ACTION_IDS, defaultBindings, InputManager } from '../../core/input';
import { actionGlyph } from '../../ui/glyphs/spec';
import { initRapier } from '../../physics/rapier';
import { PhysicsWorld } from '../../physics/world';
import { PropWorld } from '../../systems/props';
import { QUALITY_PRESETS } from '../../render/quality';
import type { BuiltRegion } from '../../world/region';
import { moveCourse } from '../../world/regions/move_course';
import { PlayerSystem } from './player';
import { setMovePreset } from './moveTuning';
import type { VerbContext } from './verbs';

/**
 * P4-004 slow gnaw on the move_course gnaw plank (GAME.md "Chapter 3 systems": Slow gnaw), through the real input and
 * player: the same one gnaw button, tapped or held. Taps get the page out whole; a held gnaw tears it (`gnaw:torn`) and it
 * still completes (`gnaw:done` with torn, the region's onDone). No new binding, the prompt glyph on keyboard and pads.
 */
let built: BuiltRegion;
beforeAll(async () => {
  await initRapier();
  setMovePreset('weighty');
  built = await moveCourse.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'clear', era: 'present' });
});
afterAll(() => built?.dispose?.());

function rig(anchor: string) {
  const phys = new PhysicsWorld();
  phys.addStatics(built.colliders);
  const input = new InputManager();
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; step: number; e: unknown }> = [];
  const noises: Array<{ kind: string; radius: number }> = [];
  let step = 0;
  for (const type of ['gnaw:progress', 'gnaw:done', 'gnaw:torn', 'interact:focus'] as const) bus.on(type, (e) => events.push({ type, step, e }));
  bus.on('noise:emit', (e) => noises.push({ kind: e.kind, radius: e.radius }));
  const props = new PropWorld(phys, bus, new THREE.Group());
  const ctx: VerbContext = { bus, climbables: [], slides: [], launchers: [], squeezeGaps: [], gnawables: built.gnawables ?? [], interactables: [], props };
  const a = built.anchors[anchor];
  if (!a || !('pos' in a)) throw new Error(`no anchor ${anchor}`);
  const player = new PlayerSystem(phys, input, [a.pos.x, a.pos.y, a.pos.z], a.yaw, 'haru', ctx);
  const tick = (n: number): void => {
    for (let i = 0; i < n; i++) {
      input.poll(1 / 60);
      player.preStep(1 / 60);
      phys.step(1 / 60);
      props.step(1 / 60);
      player.postStep(1 / 60);
      player.sync(1, 1 / 60);
      input.endStep();
      step++;
    }
  };
  tick(20);
  return { player, input, tick, events, noises, at: () => step };
}

describe('slow gnaw on the move_course pages (P4-004)', () => {
  it('the gnaw station has two delicate pages, each in reach of its start with the Gnaw prompt and a two bar meter', () => {
    const pages = (built.gnawables ?? []).filter((g) => g.delicate);
    expect(pages.map((g) => g.id)).toEqual(['page_a', 'page_b']);
    const r = rig('s_gnaw');
    const focus = r.events.filter((e) => e.type === 'interact:focus').pop()?.e as GameEvents['interact:focus'] | undefined;
    expect(focus?.id).toBe('gnaw:page_a');
    expect(focus?.action).toBe('gnaw');
    expect(r.player.snapshot().gnawMeter).toEqual({ id: 'page_a', progress: 0, tear: 0, torn: false });
  });

  it('taps of the one gnaw button (0.3 s on, 0.4 s off) get the page out whole, the tear meter never near full', () => {
    const r = rig('s_gnaw');
    let maxTear = 0;
    for (let k = 0; k < 60 && !r.events.some((e) => e.type === 'gnaw:done'); k++) {
      r.input.inject('gnaw', true);
      for (let i = 0; i < 18; i++) {
        r.tick(1);
        maxTear = Math.max(maxTear, r.player.snapshot().gnawMeter?.tear ?? 0);
      }
      r.input.inject('gnaw', false);
      r.tick(24);
    }
    const done = r.events.find((e) => e.type === 'gnaw:done');
    expect(done?.e).toMatchObject({ id: 'page_a', torn: false });
    expect(r.events.some((e) => e.type === 'gnaw:torn')).toBe(false);
    expect(maxTear).toBeLessThan(0.3);
    // The pulses are quiet: x0.5 of a plain gnaw on the plank's wood.
    const gnaws = r.noises.filter((n) => n.kind === 'gnaw');
    expect(gnaws.length).toBeGreaterThan(0);
    expect(new Set(gnaws.map((n) => n.radius)).size).toBe(1);
  });

  it('a held gnaw tears it about 2 s in (gnaw:torn), and it still completes (gnaw:done torn)', () => {
    const r = rig('s_gnaw_b');
    r.input.inject('gnaw', true);
    r.tick(240);
    r.input.inject('gnaw', false);
    const torn = r.events.find((e) => e.type === 'gnaw:torn');
    const done = r.events.find((e) => e.type === 'gnaw:done');
    expect(torn?.e).toMatchObject({ id: 'page_b' });
    expect(done?.e).toMatchObject({ id: 'page_b', torn: true });
    expect(done!.step).toBe(torn!.step);
    const firstProgress = r.events.find((e) => e.type === 'gnaw:progress')!;
    expect((torn!.step - firstProgress.step) / 60).toBeLessThan(2.1);
    expect((built.debugCommand?.('courseInfo', {}) as { pages: Record<string, string> }).pages.page_b).toBe('torn');
  });
});

describe('slow gnaw input (P4-004): one button, no new binding', () => {
  it('the action list (P5-012 added block) and gnaw keeps one key and one pad button', () => {
    expect(ACTION_IDS).toEqual(['move', 'look', 'sprint', 'sneak', 'jump', 'rear', 'interact', 'gnaw', 'squeak', 'gadget', 'throw', 'dodge', 'attack', 'block', 'ally_hold', 'ally_distract', 'pause', 'ui_up', 'ui_down', 'ui_left', 'ui_right', 'ui_confirm', 'ui_cancel', 'ui_fullscreen']);
    const b = defaultBindings();
    expect(b.gnaw).toHaveLength(2);
  });

  it('the Gnaw prompt glyph on keyboard and pads', () => {
    const b = defaultBindings();
    expect(actionGlyph(b, 'gnaw', 'keyboard').shape).toEqual({ kind: 'key', text: 'F' });
    expect(actionGlyph(b, 'gnaw', 'xbox').shape).toMatchObject({ kind: 'face', text: 'Y' });
    expect(actionGlyph(b, 'gnaw', 'playstation')).toMatchObject({ label: 'Triangle' });
  });
});
