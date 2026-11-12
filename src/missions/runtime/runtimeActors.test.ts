import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { SaveStore } from '../../meta/save';
import type { RuntimeActorLooks } from '../../world/arrival';
import { M17_MISSION } from '../defs/M17';
import { M20_MISSION } from '../defs/M20';
import { M23_MISSION } from '../defs/M23';
import { M24_MISSION } from '../defs/M24';
import type { MissionDef } from './def';
import { MissionRuntime, type DialogueHost, type MissionHost } from './mission';

/**
 * P4-050: `MissionDef.runtimeActors`: the actors a script adds mid play are meshed off the main thread from the run's start
 * (`MissionHost.prepareActors`, every region's looks at once) and the region runtime asks `runtimeActors(region)` at each
 * load (it builds and compiles their stand-ins). Nothing outside a run.
 */
class Host implements MissionHost {
  bus = new EventBus<GameEvents>();
  region: string | undefined;
  prepared: RuntimeActorLooks[] = [];
  /** What the region runtime would hold for each load (it reads the forecast while the load runs). */
  atLoad: Array<[string, RuntimeActorLooks | null]> = [];
  forecast: (id: string) => RuntimeActorLooks | null = () => null;
  addSystem(): () => void {
    return () => undefined;
  }
  ensurePlaying(): void {}
  regionId(): string | undefined {
    return this.region;
  }
  async loadRegion(id: string): Promise<void> {
    this.atLoad.push([id, this.forecast(id)]);
    await Promise.resolve();
    this.region = id;
    this.bus.emit('region:loaded', { id });
  }
  playerFeet(): Vec3Tuple | null {
    return [0, 0, 0];
  }
  anchor(): Vec3Tuple | null {
    return [5, 0, 5];
  }
  links(): [] {
    return [];
  }
  async travel(): Promise<unknown> {
    return null;
  }
  addInteractable(): () => void {
    return () => undefined;
  }
  addObject(): () => void {
    return () => undefined;
  }
  setNeeded(): void {}
  async preload(): Promise<void> {}
  prepareActors(looks: RuntimeActorLooks): void {
    this.prepared.push(looks);
  }
}

const dialogue: DialogueHost = { play: async () => true, tick: () => undefined, stop: () => undefined, skip: () => undefined, active: false, currentId: null };

/** A def reduced to its start and one objective (no script: only the runtime's own handling is under test). */
const bare = (def: MissionDef): MissionDef => ({ ...def, script: undefined, objectives: [{ id: 'x', type: 'reach', text: 'x', anchor: def.start.anchor, radius: 0.3, region: def.start.region }], checkpoints: [], cheese: [] });

describe('runtime actors (P4-050)', () => {
  it('the missions that spawn mid play declare their looks', () => {
    expect(M23_MISSION.runtimeActors).toEqual({ inari_shrine: { cats: ['shiro'] } });
    expect(M24_MISSION.runtimeActors).toEqual({ back_alley: { cats: ['kit_shiro'] } });
    expect(M17_MISSION.runtimeActors?.['gadoshita']?.rivals).toEqual([{ kind: 'grunt' }]);
    // P7-185: three grunt models built with the parlour's load for the ambush.
    expect(M20_MISSION.runtimeActors?.['pachinko']?.rivals).toEqual([{ kind: 'grunt', pool: 3 }, { kind: 'thief', carry: 'capsule' }]);
  });

  it('meshes every region\'s looks at the run start and forecasts them per load', async () => {
    const def = bare(M20_MISSION);
    const host = new Host();
    const mr = new MissionRuntime({ host, dialogue, save: new SaveStore(null), defs: (id) => (id === def.id ? def : undefined) });
    host.forecast = (id) => mr.runtimeActors(id);
    expect(mr.runtimeActors('pachinko')).toBeNull();
    await mr.start(def.id);
    expect(host.prepared).toEqual([{ cats: [], rivals: [{ kind: 'grunt', pool: 3 }, { kind: 'thief', carry: 'capsule' }, { kind: 'thief', carry: 'capsule' }] }]);
    expect(host.atLoad).toEqual([['pachinko', { rivals: [{ kind: 'grunt', pool: 3 }, { kind: 'thief', carry: 'capsule' }] }]]);
    expect(mr.runtimeActors('storm_drains')).toBeNull();
    mr.abandon();
    expect(mr.runtimeActors('pachinko')).toBeNull();
  });
});
