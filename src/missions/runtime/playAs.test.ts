import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { loadoutFor, playAsOf, PLAYER_RAT } from '../../meta/loadout';
import { SaveStore } from '../../meta/save';
import { FLASHBACK_MISSION } from '../defs/FLASHBACK';
import { missionDesign } from '../defs/index';
import type { MissionDef } from './def';
import { MissionRuntime, type DialogueHost, type MissionHost } from './mission';

/**
 * P4-010: `MissionDef.playAs` swaps the player rat at the mission's loads (the region runtime asks `playerRat()` when it
 * builds the player) and Haru comes back at the first load after it; young Tetsu has no gadget, throwable or cosmetic, and
 * the save's loadout is never written.
 */
class Host implements MissionHost {
  bus = new EventBus<GameEvents>();
  systems: Array<(dt: number) => void> = [];
  region: string | undefined;
  /** The rat the region runtime would build at each load (it reads the forecast while the load runs). */
  ratAtLoad: string[] = [];
  cards = 0;
  forecast: () => string = () => PLAYER_RAT;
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
  async loadRegion(id: string): Promise<void> {
    this.ratAtLoad.push(this.forecast());
    await Promise.resolve();
    this.region = id;
    this.bus.emit('region:loaded', { id });
  }
  feet: Vec3Tuple = [0, 0, 0];
  playerFeet(): Vec3Tuple | null {
    return this.feet;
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
  async flashbackCard(): Promise<void> {
    this.cards++;
    await Promise.resolve();
  }
}

const dialogue: DialogueHost = { play: async () => true, tick: () => undefined, stop: () => undefined, skip: () => undefined, active: false, currentId: null };

function rig(def: MissionDef, design?: (id: string) => { playAs?: string } | undefined): { host: Host; save: SaveStore; mr: MissionRuntime } {
  const host = new Host();
  const save = new SaveStore(null);
  // Haru's loadout on the save: a gadget and two cosmetics.
  save.update((d) => {
    d.gadgets.owned = ['thread_line'];
    d.gadgets.equipped = 'thread_line';
    d.cosmetics.owned = ['sunglasses', 'chain'];
    d.cosmetics.equipped = { eyes: 'sunglasses', neck: 'chain' };
  });
  const mr = new MissionRuntime({ host, dialogue, save, defs: (id) => (id === def.id ? def : undefined), ...(design ? { design } : {}) });
  host.forecast = () => mr.playerRat();
  return { host, save, mr };
}

/** What the region runtime puts on the rat at a load: `loadoutFor` of the rat it built, the save's gadget, no lent one. */
const loadoutAtLoad = (rat: string, save: SaveStore) => loadoutFor(rat, null, save.get().gadgets.equipped);

describe('playAs: young Tetsu in a flashback (P4-010)', () => {
  it('young Tetsu carries nothing; Haru carries the save loadout or a lent gadget', () => {
    expect(loadoutFor('young_tetsu', 'thread_line', 'thread_line', 'pepper_pellet')).toEqual({ locked: true, gadget: null, throwable: null, cosmetics: false });
    expect(loadoutFor('haru', null, 'thread_line', 'pepper_pellet')).toEqual({ locked: false, gadget: 'thread_line', throwable: 'pepper_pellet', cosmetics: true });
    expect(loadoutFor('haru', 'thread_line', null).gadget).toBe('thread_line');
  });

  it('the def wins, then missions.json play_as, then Haru', () => {
    expect(playAsOf({ playAs: 'young_tetsu' }, { playAs: 'haru' })).toBe('young_tetsu');
    expect(playAsOf({}, { playAs: 'young_tetsu' })).toBe('young_tetsu');
    expect(playAsOf(undefined, undefined)).toBe('haru');
    expect(missionDesign('M24')?.playAs).toBe('young_tetsu');
    expect(missionDesign('M28')?.playAs).toBe('young_tetsu');
    expect(missionDesign('M01')?.playAs).toBe('haru');
  });

  it('swaps the rat at the mission load and back to Haru after; no gadget or throw during; the save untouched', async () => {
    const { host, save, mr } = rig(FLASHBACK_MISSION);
    const before = JSON.stringify({ gadgets: save.get().gadgets, cosmetics: save.get().cosmetics });
    expect(mr.playerRat()).toBe('haru');
    await mr.start('FLASHBACK');
    expect(host.ratAtLoad).toEqual(['young_tetsu']);
    expect(mr.playerRat()).toBe('young_tetsu');
    const during = loadoutAtLoad(host.ratAtLoad[0] as string, save);
    expect(during).toEqual({ locked: true, gadget: null, throwable: null, cosmetics: false });
    // A catch reloads the checkpoint as young Tetsu again (the retry and restart keep the flashback).
    await mr.restart({ quiet: true });
    expect(host.ratAtLoad).toEqual(['young_tetsu', 'young_tetsu']);
    // Over: the next load (the den, the next mission) builds Haru with his loadout.
    mr.abandon();
    expect(mr.playerRat()).toBe('haru');
    await host.loadRegion('den');
    const after = loadoutAtLoad(host.ratAtLoad[2] as string, save);
    expect(host.ratAtLoad[2]).toBe('haru');
    expect(after).toEqual({ locked: false, gadget: 'thread_line', throwable: null, cosmetics: true });
    expect(JSON.stringify({ gadgets: save.get().gadgets, cosmetics: save.get().cosmetics })).toBe(before);
  });

  it('P4-029: a load in another era than the flashback (M24\'s den scene in the present) builds Haru, the past young Tetsu', async () => {
    const { mr } = rig(FLASHBACK_MISSION);
    await mr.start('FLASHBACK');
    expect(mr.playerRat('past')).toBe('young_tetsu');
    expect(mr.playerRat()).toBe('young_tetsu');
    expect(mr.playerRat('present')).toBe('haru');
    mr.abandon();
    expect(mr.playerRat('past')).toBe('haru');
  });

  it('a story mission plays as its missions.json play_as without a def field', async () => {
    const def: MissionDef = { ...FLASHBACK_MISSION, id: 'M28' };
    delete (def as { playAs?: string }).playAs;
    const { host, mr } = rig(def, (id) => missionDesign(id));
    await mr.start('M28');
    expect(host.ratAtLoad).toEqual(['young_tetsu']);
  });

  it('a past era mission opens on the flashback card once, not on a restart or a checkpoint start', async () => {
    const { host, mr } = rig(FLASHBACK_MISSION);
    await mr.start('FLASHBACK');
    expect(host.cards).toBe(1);
    expect(mr.status).toBe('running');
    await mr.restart({ quiet: true });
    expect(host.cards).toBe(1);
    const present: MissionDef = { ...FLASHBACK_MISSION, id: 'NOW', variant: { time: 'night', weather: 'clear', era: 'present' } };
    delete (present as { playAs?: string }).playAs;
    const r2 = rig(present);
    await r2.mr.start('NOW');
    expect(r2.host.cards).toBe(0);
    expect(r2.host.ratAtLoad).toEqual(['haru']);
  });

  it('a completed flashback hands Haru back to the next load (the results, then the den)', async () => {
    const { host, mr } = rig(FLASHBACK_MISSION);
    await mr.start('FLASHBACK');
    host.feet = [5, 0, 5]; // on the objective's anchor
    for (let i = 0; i < 30 && mr.status === 'running'; i++) for (const s of [...host.systems]) s(1 / 60);
    expect(mr.status).toBe('complete');
    expect(mr.playerRat()).toBe('haru');
  });
});
