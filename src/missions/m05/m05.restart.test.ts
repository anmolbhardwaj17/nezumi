import { describe, expect, it, vi } from 'vitest';
import type { CatInfo, CatSpawn } from '../../actors/cat/cat';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { SaveStore } from '../../meta/save';
import type { Interactable } from '../../systems/interact';
import { BACK_ALLEY_ANCHORS } from '../../world/regions/back_alley/layout';
import { M05_MISSION } from '../defs/M05';
import { MissionRuntime, type DialogueHost, type MissionHost } from '../runtime/mission';
import type { LinkSpot } from '../runtime/triggers';
import { CAT_CALM, CAT_ID, M05 } from './data';

vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

/**
 * P2-173: "The cat never stirs" through the real mission runtime and M05's def: the script is remade on a checkpoint restart,
 * so the cat having stirred must be a kept mission fact (`MissionScriptHost.keep`), not a script local.
 */
class AlleyHost implements MissionHost {
  bus = new EventBus<GameEvents>();
  systems: Array<(dt: number) => void> = [];
  region: string | undefined;
  feet: Vec3Tuple | null = null;
  cats: CatInfo[] = [];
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
  async loadRegion(id: string, _variant: Record<string, string>, spawn?: string): Promise<void> {
    await Promise.resolve();
    this.region = id;
    this.cats = [];
    this.feet = this.anchor(spawn ?? 'arcade_back');
    this.bus.emit('region:loaded', { id });
  }
  playerFeet(): Vec3Tuple | null {
    return this.feet;
  }
  anchor(name: string): Vec3Tuple | null {
    const a = (BACK_ALLEY_ANCHORS as Record<string, { pos: Vec3Tuple } | undefined>)[name];
    return a ? ([...a.pos] as Vec3Tuple) : null;
  }
  links(): LinkSpot[] {
    return [];
  }
  async travel(): Promise<unknown> {
    return null;
  }
  addInteractable(_i: Interactable): () => void {
    return () => undefined;
  }
  addObject(): () => void {
    return () => undefined;
  }
  spawnCats(list: readonly CatSpawn[]): () => void {
    this.cats = list.map((c) => ({ id: c.id, state: 'asleep', pos: [...c.at] as Vec3Tuple, yaw: c.yaw, wake: 0 }) as unknown as CatInfo);
    return () => {
      this.cats = [];
    };
  }
  catInfo(): CatInfo[] {
    return this.cats;
  }
  setNeeded(): void {}
  async preload(): Promise<void> {}
  tick(seconds: number, dt = 1 / 30): void {
    for (let t = 0; t < seconds; t += dt) for (const s of [...this.systems]) s(dt);
  }
}

class Talk implements DialogueHost {
  active = false;
  currentId: string | null = null;
  private done: ((v: boolean) => void) | null = null;
  play(id: string): Promise<boolean> {
    this.active = true;
    this.currentId = id;
    return new Promise((r) => {
      this.done = r;
    });
  }
  finish(): void {
    this.active = false;
    this.currentId = null;
    const d = this.done;
    this.done = null;
    d?.(true);
  }
  tick(): void {}
  stop(): void {
    this.finish();
  }
  skip(): void {
    this.finish();
  }
}

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
};

async function runFromLine(opts: { stir: boolean; caughtAfterStir: boolean }): Promise<{ status: string; optional: boolean | undefined; restarted: boolean }> {
  const host = new AlleyHost();
  const talk = new Talk();
  const mr = new MissionRuntime({ host, dialogue: talk, save: new SaveStore(null), defs: (id) => (id === 'M05' ? M05_MISSION : undefined), cheeseVisual: () => ({ position: { set: () => undefined }, rotation: { y: 0 }, removeFromParent: () => undefined, visible: true }) as never });
  // cp_line: on AC4's top, the cat a step away on the crates.
  await mr.start('M05', { checkpoint: 2 });
  host.tick(0.2);
  await flush();
  expect(mr.facts().objective?.id).toBe(M05.cat);
  expect(host.cats.map((c) => c.id)).toEqual([CAT_ID]);
  let restarted = false;
  if (opts.stir) {
    host.bus.emit('cat:state', { id: CAT_ID, from: 'asleep', to: 'stirred', reason: 'noise', meter: 0.6 });
    host.bus.emit('cat:state', { id: CAT_ID, from: 'stirred', to: 'awake', reason: 'noise', meter: 1.5 });
    host.tick(0.2);
    if (opts.caughtAfterStir) {
      // The pounce lands: a catch, the caught flow (no cover in tests) restarts at cp_line with a new script.
      host.bus.emit('mission:event', { type: 'caught', data: { by: CAT_ID } });
      await flush();
      host.tick(0.2);
      await flush();
      restarted = mr.facts().timesCaught === 1 && mr.facts().checkpoint === 'cp_line';
      expect(mr.facts().objective?.id).toBe(M05.cat);
      expect(host.cats.map((c) => c.state)).toEqual(['asleep']); // a fresh cat, asleep again
    }
  }
  // Along the crates to the vent, then the two talks to the end.
  host.feet = host.anchor('denki_vent');
  for (let i = 0; i < 400 && mr.facts().status === 'running'; i++) {
    host.tick(0.1);
    await flush();
    if (talk.active) talk.finish();
    await flush();
  }
  const f = mr.facts();
  return { status: f.status, optional: f.results?.optional?.done, restarted };
}

describe('M05 "The cat never stirs" over a checkpoint restart (P2-173)', () => {
  it('a cat that never stirred: the optional is done', async () => {
    const r = await runFromLine({ stir: false, caughtAfterStir: false });
    expect(r.status).toBe('complete');
    expect(r.optional).toBe(true);
  });

  it('a stir in this run loses it', async () => {
    const r = await runFromLine({ stir: true, caughtAfterStir: false });
    expect(r.status).toBe('complete');
    expect(r.optional).toBe(false);
  });

  it('wake the cat, get caught, restart at cp_line, finish: the optional is not done', async () => {
    const r = await runFromLine({ stir: true, caughtAfterStir: true });
    expect(r.restarted).toBe(true);
    expect(r.status).toBe('complete');
    expect(r.optional).toBe(false);
  });

  it('the optional id is the def\'s', () => {
    expect(M05_MISSION.optional?.id).toBe(CAT_CALM);
  });
});
