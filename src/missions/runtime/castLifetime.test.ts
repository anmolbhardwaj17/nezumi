import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { SaveStore } from '../../meta/save';
import { FLASHBACK_MISSION } from '../defs/FLASHBACK';
import type { CastBody } from './cast';
import type { MissionDef } from './def';
import { MissionRuntime, type DialogueHost, type MissionHost } from './mission';

/**
 * P7-339: a mission's cast bodies live while the run goes on (a restart reuses them) and are disposed when the mission is left,
 * so the den after a mission holds what it held before (memory_soak_phone's den check).
 */
class Host implements MissionHost {
  bus = new EventBus<GameEvents>();
  region: string | undefined;
  addSystem(): () => void {
    return () => undefined;
  }
  ensurePlaying(): void {}
  regionId(): string | undefined {
    return this.region;
  }
  async loadRegion(id: string): Promise<void> {
    await Promise.resolve();
    this.region = id;
    this.bus.emit('region:loaded', { id });
  }
  playerFeet(): Vec3Tuple | null {
    return [0, 0, 0];
  }
  anchor(): Vec3Tuple | null {
    return [1, 0, 1];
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
  async flashbackCard(): Promise<void> {}
}

const dialogue: DialogueHost = { play: async () => true, tick: () => undefined, stop: () => undefined, skip: () => undefined, active: false, currentId: null };

function rig(ahead = false): { mr: MissionRuntime; made: Array<{ who: string; disposed: boolean; ahead?: boolean }> } {
  const def: MissionDef = { ...FLASHBACK_MISSION, id: 'CASTLIFE', cast: [{ who: 'ginko', region: FLASHBACK_MISSION.start.region, at: [1, 0, 1] }] };
  const made: Array<{ who: string; disposed: boolean; ahead?: boolean }> = [];
  const castBody = (who: string, early = false): CastBody => {
    const rec = { who, disposed: false, ...(early ? { ahead: true } : {}) };
    made.push(rec);
    return {
      object: new THREE.Object3D(),
      place: () => undefined,
      step: () => undefined,
      collider: () => ({ shape: 'box', pos: [0, 0, 0], size: [0.1, 0.1, 0.1] }) as never,
      dispose: () => {
        rec.disposed = true;
      },
    };
  };
  const mr = new MissionRuntime({ host: new Host(), dialogue, save: new SaveStore(null), defs: (id) => (id === def.id ? def : undefined), castBody, ...(ahead ? { castBodyAhead: async (who: string) => castBody(who, true) } : {}) });
  return { mr, made };
}

describe('mission cast lifetime (P7-339)', () => {
  it('a restart keeps the cast bodies; abandon disposes them', async () => {
    const { mr, made } = rig();
    await mr.start('CASTLIFE');
    expect(made.map((m) => m.who)).toEqual(['ginko']);
    await mr.restart({ quiet: true });
    expect(made.length).toBe(1);
    expect(made[0]?.disposed).toBe(false);
    mr.abandon();
    expect(made[0]?.disposed).toBe(true);
  });

  it('a new start builds a fresh cast and the old one is disposed', async () => {
    const { mr, made } = rig();
    await mr.start('CASTLIFE');
    await mr.start('CASTLIFE');
    expect(made.length).toBe(2);
    expect(made[0]?.disposed).toBe(true);
    expect(made[1]?.disposed).toBe(false);
  });

  it('P7-406: bodies made ahead are taken by the start, kept through the abandon before it', async () => {
    const { mr, made } = rig(true);
    expect(await mr.castAhead('CASTLIFE')).toBe(1);
    mr.abandon(); // start abandons the old run first: the bodies made ahead stay
    await mr.start('CASTLIFE');
    expect(made.length).toBe(1);
    expect(made[0]).toEqual({ who: 'ginko', disposed: false, ahead: true });
    // A later start builds again (the ahead copy was used once).
    await mr.start('CASTLIFE');
    expect(made.length).toBe(2);
    expect(made[0]?.disposed).toBe(true);
  });
});
