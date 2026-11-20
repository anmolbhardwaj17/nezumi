import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../core/events';
import { AudioBus } from './audioBus';
import {
  GAS_TENSION,
  CEILING,
  DB3,
  MOOD_TARGETS,
  MusicDirector,
  bossMix,
  SCENE_FADE_OUT,
  VOICE_DUCK,
  ceiling,
  chapterBed,
  FIGHT_TRACK,
  MUSIC_IDS,
  MISSION_CUES,
  REGION_BEDS,
  SCENE_FADE_IN,
  isSting,
  prefetchFor,
  RIVAL_CHASE_TRACK,
  missionBed,
  limiterCurveDb,
  limiterTrim,
  nextMood,
  rawMoodOf,
  sceneTrack,
  syncOffset,
  trackData,
  worstRawMood,
  type MusicLayer,
  type MusicMood,
  type MusicUpdate,
} from './music';
import { MusicPlayer } from './musicPlayer';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STEM_SPECS, barSeconds } from './placeholderMusic';

/** A director on a clock the test moves. */
function rig(): { d: MusicDirector; clock: { t: number }; tracks: Array<[string | null, string | null]> } {
  const clock = { t: 0 };
  const tracks: Array<[string | null, string | null]> = [];
  const d = new MusicDirector({ now: () => clock.t, onTrack: (a, b) => void tracks.push([a, b]) });
  return { d, clock, tracks };
}

const mix = (d: MusicDirector, layer: MusicLayer): number => {
  const v = d.active(layer);
  return v ? d.envelope(v) : 0;
};
const targets = (d: MusicDirector): Record<MusicLayer, number> => ({
  bed: d.active('bed')?.target ?? 0,
  tension: d.active('tension')?.target ?? 0,
  chase: d.active('chase')?.target ?? 0,
  fight: d.active('fight')?.target ?? 0,
});
const mission = (ai: string[]): MusicUpdate => ({ scene: 'mission', chapter: 1, ai });

/** Runs the director at 60 Hz for `sec`, feeding `input` every frame. */
function run(r: ReturnType<typeof rig>, sec: number, input: MusicUpdate): void {
  const end = r.clock.t + sec;
  while (r.clock.t < end - 1e-9) {
    r.clock.t = Math.round((r.clock.t + 1 / 60) * 1e6) / 1e6;
    r.d.update(input);
  }
}

/** Seconds (at 60 Hz) from now until `layer` is within 1 percent of `want`, feeding `input`. */
function timeTo(r: ReturnType<typeof rig>, layer: MusicLayer, want: number, input: MusicUpdate, max = 10): number {
  const t0 = r.clock.t;
  r.d.update(input);
  while (Math.abs(mix(r.d, layer) - want) > 0.01 && r.clock.t - t0 < max) {
    r.clock.t += 1 / 60;
    r.d.update(input);
  }
  return r.clock.t - t0;
}

describe('music director: the state to layer table (P2B-016)', () => {
  it('each mood gives the documented target gains', () => {
    const want: Record<MusicMood, Record<MusicLayer, number>> = {
      calm: { bed: 1, tension: 0, chase: 0, fight: 0 },
      suspicious: { bed: 1, tension: 0.5, chase: 0, fight: 0 },
      investigating: { bed: DB3, tension: 1, chase: 0, fight: 0 },
      alert: { bed: 0, tension: 0.5, chase: 1, fight: 0 },
      chase: { bed: 0, tension: 0.5, chase: 1, fight: 0 },
      hidden: { bed: 1, tension: 0, chase: 0, fight: 0 },
      rival_chase: { bed: 0, tension: 0.5, chase: 1, fight: 0 },
      fight: { bed: 0, tension: 0.5, chase: 0, fight: 1 },
      boss: { bed: 1, tension: 0, chase: 0, fight: 0 },
    };
    for (const m of Object.keys(want) as MusicMood[]) for (const l of ['bed', 'tension', 'chase', 'fight'] as const) expect(MOOD_TARGETS[m][l].gain).toBeCloseTo(want[m][l], 6);
    expect(20 * Math.log10(MOOD_TARGETS.investigating.bed.gain)).toBeCloseTo(-3, 6);

    // Through the director, from the AI states in view (guards, a cat).
    const r = rig();
    const seq: Array<[string[], MusicMood]> = [
      [['patrol'], 'calm'],
      [['patrol', 'suspicious'], 'suspicious'],
      [['investigate', 'suspicious'], 'investigating'],
      [['alert', 'patrol'], 'alert'],
      [['pounce'], 'chase'],
      [['search'], 'hidden'],
      [['return'], 'hidden'],
      [['patrol'], 'hidden'],
      [['stirred'], 'suspicious'],
      [['idle'], 'calm'],
    ];
    for (const [ai, mood] of seq) {
      run(r, 0.1, mission(ai));
      expect(r.d.mood).toBe(mood);
      const t = targets(r.d);
      const w = want[mood];
      // No fight layer until a mission's first fight (its stem renders then).
      expect(r.d.active('fight')).toBeUndefined();
      expect(t.bed).toBeCloseTo(w.bed, 6);
      expect(t.tension).toBeCloseTo(w.tension, 6);
      expect(t.chase).toBeCloseTo(w.chase, 6);
    }
  });

  it('the worst state in view wins; a search after a chase is hidden, without one it is investigating', () => {
    expect(worstRawMood([])).toBe('calm');
    expect(worstRawMood(['patrol', 'alert', 'suspicious'])).toBe('alert');
    expect(worstRawMood(['search', 'investigate'])).toBe('investigating');
    expect(rawMoodOf('crouch')).toBe('alert');
    expect(nextMood('calm', 'search')).toBe('investigating');
    expect(nextMood('alert', 'search')).toBe('hidden');
    expect(nextMood('hidden', 'calm')).toBe('hidden');
    expect(nextMood('hidden', 'suspicious')).toBe('suspicious');
    expect(nextMood('suspicious', 'calm')).toBe('calm');
  });
});

describe('music director: transition times and the bar grid (P2B-016)', () => {
  it('ramps follow their times within 15 percent', () => {
    const r = rig();
    run(r, 3, mission(['patrol']));
    expect(mix(r.d, 'bed')).toBeCloseTo(1, 3);
    const within = (got: number, want: number): void => {
      expect(got).toBeGreaterThanOrEqual(want * 0.85);
      expect(got).toBeLessThanOrEqual(want * 1.15);
    };
    // Suspicious: the tension layer in over 1.5 s.
    within(timeTo(r, 'tension', 0.5, mission(['suspicious'])), 1.5);
    // Investigating: tension full and the bed 3 dB down, over 1.5 s.
    within(timeTo(r, 'bed', DB3, mission(['investigate'])), 1.5);
    expect(mix(r.d, 'tension')).toBeCloseTo(1, 1);
    // Alert: the chase in over 0.6 s, the bed out over 1 s.
    const c0 = r.clock.t;
    within(timeTo(r, 'chase', 1, mission(['alert'])), 0.6);
    r.clock.t = c0 + 0.6;
    within(timeTo(r, 'bed', 0, mission(['alert'])) + 0.6, 1);
    run(r, 1, mission(['alert']));
    // Hidden: the bed back over 3 s, the chase out over 3 s, a 4 s tension tail.
    const h0 = r.clock.t;
    within(timeTo(r, 'bed', 1, mission(['search'])), 3);
    expect(r.d.mood).toBe('hidden');
    r.clock.t = h0;
    within(timeTo(r, 'chase', 0, mission(['search'])), 3);
    r.clock.t = h0;
    within(timeTo(r, 'tension', 0, mission(['search'])), 4);
    // The tail is still sounding at 3 s (it is the slowest of the three).
    r.clock.t = h0 + 3;
    expect(mix(r.d, 'tension')).toBeGreaterThan(0.05);
  });

  it('layers start on the bed grid: offset minus the time since bar 1 is a whole number of bars', () => {
    for (const id of ['mus_tension_layer', 'mus_chase'] as const) {
      const d = trackData(id, false);
      const bed = trackData('mus_stealth_ch1', false);
      expect(d.loop).toBe(true);
      // The grids nest: the bed's bar is a whole number of the layer's bars, every loop a whole number of bars.
      expect(Math.abs(bed.bar / d.bar - Math.round(bed.bar / d.bar))).toBeLessThan(1e-9);
      for (const elapsed of [0, 0.4, 3.2, 5.31, 17.77, 40.05]) {
        const off = syncOffset(elapsed, d.loopSec as number, true);
        expect(off).toBeGreaterThanOrEqual(0);
        expect(off).toBeLessThan(d.loopSec as number);
        const bars = (elapsed - off) / d.bar;
        expect(Math.abs(bars - Math.round(bars))).toBeLessThan(1e-6);
        // On the bed's grid too: where the layer is in its bar is where the bed is in its bar.
        expect((off % d.bar).toFixed(6)).toBe((((elapsed % bed.bar) % d.bar)).toFixed(6));
      }
    }
    // A one-shot (or no epoch) starts at its start; a delivered file without a tempo uses the 8 s default bar.
    expect(syncOffset(5, 10, false)).toBe(0);
    expect(syncOffset(null, 10, true)).toBe(0);
    expect(trackData('mus_tension_layer', true).bar).toBe(8);
    expect(trackData('mus_sakazuki', true).loop).toBe(false);
    expect(trackData('mus_stealth_ch1', false).bar).toBeCloseTo(barSeconds(STEM_SPECS.mus_stealth_ch1), 9);
  });

  it('the player starts a layer at the bed epoch offset (a fake context)', async () => {
    const f = fakeCtx();
    const clock = { t: 0 };
    const d = new MusicDirector({ now: () => clock.t });
    const p = new MusicPlayer(d, { context: () => f.ctx, output: () => f.ctx.destination, urlFor: () => null, volume: () => 0.5 });
    d.update(mission(['patrol']));
    p.sync();
    // The stems render in idle slices (timers here): wait for the three mission stems.
    for (let i = 0; i < 400 && ['mus_stealth_ch1', 'mus_tension_layer', 'mus_chase'].some((id) => p.sourceKind(id) !== 'placeholder'); i++) {
      await new Promise((res) => setTimeout(res, 5));
      p.sync();
    }
    f.time.t = 2;
    clock.t = 2;
    d.update(mission(['patrol']));
    p.sync();
    const bedStart = f.starts.find((s) => s.len === Math.round(25.6 * 22050));
    expect(bedStart?.offset).toBe(0);
    const epoch = bedStart?.at as number;
    f.time.t = epoch + 5.31;
    clock.t = 7.31;
    d.update(mission(['suspicious']));
    p.sync();
    const tension = f.starts.find((s) => s.len === Math.round(12.8 * 22050));
    expect(tension).toBeDefined();
    expect(tension?.offset).toBeCloseTo(5.31, 6);
    expect(tension?.loop).toBe(true);
    // Its bar lines fall on the bed's: (offset - elapsed) is a whole number of 3.2 s bars.
    expect(((tension?.offset as number) - (f.time.t - epoch)) / 3.2).toBeCloseTo(0, 6);
  });
});

describe('music director: fight and rival chase states (P3-022)', () => {
  /** A director on a bus (the events the combat systems emit), on a clock the test moves. */
  function busRig(): { bus: AudioBus; events: EventBus<GameEvents>; t: { v: number }; frame: (sec: number, u?: MusicUpdate) => void; layer: (l: MusicLayer) => { id: string; mix: number } | undefined } {
    const t = { v: 0 };
    const events = new EventBus<GameEvents>();
    const bus = new AudioBus({ urlFor: () => null, context: () => null, now: () => t.v, wallNow: () => t.v });
    bus.attach(events);
    const frame = (sec: number, u: MusicUpdate = mission(['patrol'])): void => {
      const end = t.v + sec;
      do {
        t.v = Math.round((t.v + 1 / 60) * 1e6) / 1e6;
        bus.frame(u);
      } while (t.v < end - 1e-9);
    };
    const layer = (l: MusicLayer): { id: string; mix: number } | undefined => bus.probeState().music.layers.find((x) => x.layer === l && !x.leaving);
    return { bus, events, t, frame, layer };
  }

  it('fight:start raises the fight state within 1 s; fight:end holds it 4 s, then hidden fades it out over 3 s', () => {
    const r = busRig();
    r.frame(3);
    expect(r.bus.probeState().music.mood).toBe('calm');
    expect(r.layer('fight')).toBeUndefined();
    // The first wind-up: the fight layer (its own loop) in over 0.5 s, the bed out over 1 s.
    r.events.emit('fight:start', { id: 'alley', foes: 2, by: 'dobu_1' });
    const t0 = r.t.v;
    let rise = -1;
    while (r.t.v - t0 < 2) {
      r.frame(1 / 60);
      if (rise < 0 && (r.layer('fight')?.mix ?? 0) >= 0.99) rise = r.t.v - t0;
    }
    expect(r.bus.probeState().music.mood).toBe('fight');
    expect(r.layer('fight')?.id).toBe('mus_rat_fight');
    expect(rise).toBeGreaterThan(0.4);
    expect(rise).toBeLessThan(1);
    expect(r.layer('bed')?.mix).toBe(0);
    expect(r.bus.probeState().music.combat?.fights).toEqual(['alley']);
    // A second fight overlapping: only the last end starts the 4 s hold.
    r.events.emit('fight:start', { id: 'stall', foes: 1 });
    r.frame(1);
    r.events.emit('fight:end', { id: 'alley', outcome: 'fled' });
    r.frame(5);
    expect(r.bus.probeState().music.mood).toBe('fight');
    // The last grunt flees: the state holds 4 s, then hidden (fight out in 3 s, the bed back in 3 s).
    r.events.emit('fight:end', { id: 'stall', outcome: 'fled' });
    const e0 = r.t.v;
    r.frame(3.9);
    expect(r.bus.probeState().music.mood).toBe('fight');
    expect(r.layer('fight')?.mix).toBe(1);
    let fall = -1;
    while (r.t.v - e0 < 9) {
      r.frame(1 / 60);
      if (fall < 0 && r.bus.probeState().music.mood !== 'fight') fall = r.t.v - e0;
    }
    expect(fall).toBeGreaterThanOrEqual(4);
    expect(fall).toBeLessThan(4 + 2 / 60);
    expect(r.bus.probeState().music.mood).toBe('hidden');
    expect(r.layer('fight')?.mix).toBe(0);
    expect(r.layer('bed')?.mix).toBe(1);
    // A fled fight plays no win stinger.
    expect(r.bus.probeState().music.stingers.map((s) => s.kind)).toEqual([]);
  });

  it('a win plays the win stinger; a knock out in a fight (or by damage) the knock out stinger; a fall alone does not', () => {
    const r = busRig();
    r.frame(1);
    r.events.emit('fight:start', { id: 'f', foes: 1 });
    r.frame(1);
    r.events.emit('fight:end', { id: 'f', outcome: 'won' });
    r.frame(0.1);
    expect(r.bus.probeState().music.stingers.map((s) => s.id)).toEqual(['sfx_stinger_win']);
    // An end for a fight that never started changes nothing (no second stinger).
    r.events.emit('fight:end', { id: 'nope', outcome: 'won' });
    r.frame(5.5);
    expect(r.bus.probeState().music.stingers.length).toBe(0);
    // A fall knock out outside a fight: no stinger. In a fight: the knock out stinger.
    r.events.emit('player:knockout', { height: 7, cause: 'fall', pos: [0, 0, 0] });
    expect(r.bus.probeState().music.stingers.length).toBe(0);
    r.events.emit('fight:start', { id: 'g', foes: 3 });
    r.frame(0.5);
    r.events.emit('player:knockout', { height: 0, cause: 'fall', pos: [0, 0, 0] });
    expect(r.bus.probeState().music.stingers.map((s) => s.kind)).toEqual(['knockout']);
    // The checkpoint restart ends the fight at once (no tail).
    r.events.emit('mission:event', { type: 'restart' });
    r.frame(0.1);
    expect(r.bus.probeState().music.combat?.state).toBeNull();
    expect(r.bus.probeState().music.mood).not.toBe('fight');
    r.frame(5);
    r.events.emit('player:knockout', { height: 0, cause: 'health', pos: [0, 0, 0] });
    expect(r.bus.probeState().music.stingers.map((s) => s.kind)).toEqual(['knockout']);
  });

  it('a rival chase puts its own loop on the chase layer; a fight beats it; it leaves 4 s after it ends', () => {
    const r = busRig();
    r.frame(3);
    r.events.emit('chase:start', { id: 'thief', by: 'dobu_thief' });
    r.frame(1.1);
    const m = r.bus.probeState().music;
    expect(m.mood).toBe('rival_chase');
    expect(r.layer('chase')).toMatchObject({ id: 'mus_ambush_chase', mix: 1 });
    expect(r.layer('bed')?.mix).toBe(0);
    // A fight during the chase: the fight state wins; the rival loop goes out over 0.6 s (a new track: from 0).
    r.events.emit('fight:start', { id: 'corner', foes: 1 });
    r.frame(1.1);
    expect(r.bus.probeState().music.mood).toBe('fight');
    expect(r.layer('chase')?.mix).toBe(0);
    r.events.emit('fight:end', { id: 'corner', outcome: 'won' });
    r.frame(4.1);
    // The fight's tail is over, the chase is still on.
    expect(r.bus.probeState().music.mood).toBe('rival_chase');
    r.events.emit('chase:end', { id: 'thief', outcome: 'escaped' });
    r.frame(3.9);
    expect(r.bus.probeState().music.mood).toBe('rival_chase');
    // Escaping is a win: the win stinger (the fight's own win stinger is out of the 5 s list by now).
    expect(r.bus.probeState().music.stingers.map((s) => s.kind)).toEqual(['win']);
    r.frame(0.2);
    expect(r.bus.probeState().music.mood).toBe('hidden');
    // The rival loop stays on the chase layer while it fades (over the hidden 3 s), not swapped back at once.
    expect(r.layer('chase')?.id).toBe('mus_ambush_chase');
    expect(r.layer('chase')?.mix).toBeGreaterThan(0.8);
    r.frame(3.1);
    expect(r.layer('chase')?.mix).toBe(0);
    // A guard alert afterwards plays the usual chase loop.
    r.frame(0.5, mission(['alert']));
    expect(r.layer('chase')?.id).toBe('mus_chase');
    expect(nextMood('fight', 'calm')).toBe('hidden');
    expect(nextMood('rival_chase', 'search')).toBe('hidden');
  });

  it('pachinko and gadoshita play their own beds in a mission; other regions the chapter bed', () => {
    expect(missionBed(2, 'pachinko')).toBe('mus_pachinko_floor');
    expect(missionBed(2, 'gadoshita')).toBe('mus_gadoshita');
    expect(missionBed(2, 'shotengai')).toBe('mus_stealth_ch2');
    expect(missionBed(1, null)).toBe('mus_stealth_ch1');
    // P6-025: the typhoon's bed holds only in the storm: M42's plain rain at the harbor keeps the chapter's.
    expect(missionBed(5, 'harbor', false, 'storm')).toBe('mus_ch5_typhoon_chase');
    expect(missionBed(5, 'harbor', false, 'rain')).toBe(missionBed(5, 'shotengai'));
    expect(missionBed(5, 'harbor', true, 'storm')).toBe('mus_ch5_sirens');
    // P5-008: the storm drains are the Dobu-kai camp's bed from Chapter 4 on; M20's end there (Chapter 2) keeps the Chapter 2 bed.
    expect(missionBed(4, 'storm_drains')).toBe('mus_stealth_ch4_camp');
    // P5-020: the police station is a heist bed from Chapter 4 (M35); M15's koban in Chapter 2 keeps the chapter's.
    expect(missionBed(4, 'koban')).toBe('mus_heist_koban');
    expect(missionBed(2, 'koban')).toBe('mus_stealth_ch2');
    // P6-016: the Kujo facility has its own cold bed.
    expect(missionBed(5, 'kujo_facility')).toBe('mus_stealth_kujo_facility');
    expect(missionBed(2, 'storm_drains')).toBe('mus_stealth_ch2');
    const r = rig();
    run(r, 0.1, { scene: 'mission', chapter: 2, ai: [], region: 'shotengai' });
    expect(r.d.track).toBe('mus_stealth_ch2');
    run(r, 0.1, { scene: 'mission', chapter: 2, ai: [], region: 'pachinko' });
    expect(r.d.track).toBe('mus_pachinko_floor');
    // A Chapter 2 mission has the fight and rival chase loops rendered ahead; Chapter 1 and the den do not.
    expect([...r.d.prefetch].sort()).toEqual([FIGHT_TRACK, RIVAL_CHASE_TRACK].sort());
    run(r, 0.1, { scene: 'mission', chapter: 1, ai: [] });
    expect(r.d.prefetch).toEqual([]);
    run(r, 0.1, { scene: 'mission', chapter: 2, ai: [] });
    run(r, 0.1, { scene: 'den' });
    expect(r.d.prefetch).toEqual([]);
    // Every music id the director plays has a placeholder stem (so nothing in Chapter 2 is silent before files arrive).
    for (const id of [...MUSIC_IDS, FIGHT_TRACK, RIVAL_CHASE_TRACK, ...Object.values(REGION_BEDS)]) expect(trackData(id, false).loopSec).not.toBeNull();
    // Their loops sit on the stealth bed's grid (a whole number of bars of each other).
    const bed = trackData('mus_stealth_ch1', false);
    for (const id of [FIGHT_TRACK, RIVAL_CHASE_TRACK, ...Object.values(REGION_BEDS)]) {
      const d = trackData(id, false);
      const k = bed.bar / d.bar;
      expect(Math.abs(k - Math.round(k)) < 1e-9 || Math.abs(1 / k - Math.round(1 / k)) < 1e-9).toBe(true);
    }
  });
});

describe('the Kujo facility gas tension layer (P6-016)', () => {
  it('plays the region tension track, lifted while a chamber near the rat is working, and follows the mood otherwise', () => {
    const r = rig();
    run(r, 0.1, { scene: 'mission', chapter: 5, ai: [], region: 'kujo_facility' });
    expect(r.d.active('bed')?.id).toBe('mus_stealth_kujo_facility');
    expect(r.d.active('tension')?.id).toBe('mus_facility_gas_tension_layer');
    expect(r.d.active('tension')?.target).toBe(0);
    run(r, 0.1, { scene: 'mission', chapter: 5, ai: [], region: 'kujo_facility', gas: true });
    expect(r.d.active('tension')?.target).toBe(GAS_TENSION.gain);
    // The gas only lifts a quieter row: an investigation keeps its 1.
    run(r, 0.1, { scene: 'mission', chapter: 5, ai: ['investigate'], region: 'kujo_facility', gas: true });
    expect(r.d.active('tension')?.target).toBe(1);
    run(r, 0.1, { scene: 'mission', chapter: 5, ai: [], region: 'kujo_facility' });
    expect(r.d.active('tension')?.target).toBe(0);
  });
  it('never lifts the shared AI pulse in another region', () => {
    const r = rig();
    run(r, 0.1, { scene: 'mission', chapter: 5, ai: [], region: 'shotengai', gas: true });
    expect(r.d.active('tension')?.id).toBe('mus_tension_layer');
    expect(r.d.active('tension')?.target).toBe(0);
  });
});

describe('the Chapter 2 finale sting (P3-046)', () => {
  const STING = 'mus_ch2_finale_sting';

  it('plays once (placeholder stem and delivered file alike) and comes in at once in a cutscene', () => {
    expect(isSting(STING)).toBe(true);
    expect(isSting('mus_sakazuki')).toBe(false);
    expect(isSting(null)).toBe(false);
    expect(trackData(STING, false)).toMatchObject({ loop: false, loopSec: 8 });
    expect(trackData(STING, true).loop).toBe(false);
    const r = rig();
    run(r, 2, { scene: 'mission', chapter: 2, ai: [], region: 'back_alley', mission: 'M20' });
    run(r, 0.1, { scene: 'cutscene', cutsceneMusic: STING });
    expect(r.d.track).toBe(STING);
    expect(mix(r.d, 'bed')).toBe(1);
    // Any other cutscene track still comes in over the scene fade.
    run(r, 0.1, { scene: 'cutscene', cutsceneMusic: 'mus_sakazuki' });
    expect(r.d.active('bed')?.sec).toBe(SCENE_FADE_IN);
  });

  it('M20 renders the sting ahead with the combat loops; other missions do not', () => {
    expect(MISSION_CUES.M20).toEqual([STING]);
    expect([...prefetchFor(2, 'M20')].sort()).toEqual([FIGHT_TRACK, RIVAL_CHASE_TRACK, STING].sort());
    expect(prefetchFor(2, 'M20')).toBe(prefetchFor(2, 'M20'));
    expect([...prefetchFor(2, 'M17')].sort()).toEqual([FIGHT_TRACK, RIVAL_CHASE_TRACK].sort());
    expect(prefetchFor(1, 'M02')).toEqual([]);
    const r = rig();
    run(r, 0.1, { scene: 'mission', chapter: 2, ai: [], mission: 'M20' });
    expect(r.d.prefetch).toContain(STING);
  });

  it('every cutscene track has a placeholder stem (no cutscene plays silent before its file arrives)', () => {
    const dir = resolve(process.cwd(), 'src/data/cutscenes');
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      const music = (JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as { music?: string | null }).music;
      if (typeof music === 'string') expect(trackData(music, false).loopSec, `${f}: ${music}`).not.toBeNull();
    }
  });
});

describe('music director: ducks and stingers (P2B-016)', () => {
  it('P7-195: a dialogue line ducks the music 8 dB and it is back at 0 dB 0.6 s after the line ends', () => {
    const r = rig();
    run(r, 3, mission(['patrol']));
    expect(r.d.duckDb()).toBe(0);
    r.d.voiceLine(true, 3);
    r.clock.t += VOICE_DUCK.attack;
    expect(r.d.duckDb()).toBeCloseTo(-8, 6);
    expect(r.d.duckGain()).toBeCloseTo(Math.pow(10, -8 / 20), 6);
    r.clock.t += 2;
    r.d.voiceLine(false);
    r.clock.t += 0.3;
    expect(r.d.duckDb()).toBeLessThan(-0.5);
    r.clock.t += 0.31;
    expect(r.d.duckDb()).toBe(0);
  });

  it('P7-195: a spoken line with no dialogue event (a bark, a hub line) ducks the music and the ambience for its length', () => {
    const r = rig();
    r.d.speech(2);
    r.d.duckDb();
    r.d.ambienceVoiceDuckGain();
    r.clock.t += 0.3;
    expect(r.d.duckDb()).toBeCloseTo(-8, 6);
    expect(r.d.ambienceVoiceDuckGain()).toBeCloseTo(Math.pow(10, -9 / 20), 6);
    // Held for the line and 0.4 s more, then the releases (0.6 s and 1.2 s).
    r.clock.t = 2.39;
    expect(r.d.duckDb()).toBeCloseTo(-8, 6);
    r.clock.t = 2.41;
    r.d.duckDb();
    r.d.ambienceVoiceDuckGain();
    r.clock.t = 2.41 + 0.61;
    expect(r.d.duckDb()).toBe(0);
    r.clock.t = 2.41 + 1.21;
    expect(r.d.ambienceVoiceDuckGain()).toBe(1);
  });

  it('P7-355: the rain ducks 9 dB under a dialogue line or a spoken line, and comes back over about a second after', () => {
    const r = rig();
    expect(r.d.rainDuckGain()).toBe(1);
    r.d.voiceLine(true, 3);
    r.d.rainDuckGain(); // the mixer reads it every step
    r.clock.t += 0.3;
    expect(r.d.rainDuckGain()).toBeCloseTo(Math.pow(10, -9 / 20), 6);
    r.d.voiceLine(false);
    r.d.rainDuckGain();
    r.clock.t += 0.6;
    expect(r.d.rainDuckGain()).toBeGreaterThan(0.36);
    expect(r.d.rainDuckGain()).toBeLessThan(1);
    r.clock.t += 1;
    expect(r.d.rainDuckGain()).toBe(1);
    r.d.speech(2); // a hub line has no dialogue event
    r.d.rainDuckGain();
    r.clock.t += 0.3;
    expect(r.d.rainDuckGain()).toBeCloseTo(Math.pow(10, -9 / 20), 6);
    r.clock.t += 3;
    r.d.rainDuckGain();
    r.clock.t += 1.3;
    expect(r.d.rainDuckGain()).toBe(1);
  });

  it('a line with no end event (a stopped dialogue) stops ducking after its safety time', () => {
    const r = rig();
    r.d.voiceLine(true, 2);
    r.clock.t = 4.9;
    expect(r.d.duckDb()).toBeCloseTo(-8, 6);
    r.clock.t = 5.0 + 0.61;
    expect(r.d.duckDb()).toBe(0);
  });

  it('the bus ducks on dialogue events, and stingers duck the ambience 3 dB (sfx never)', () => {
    let t = 0;
    const events = new EventBus<GameEvents>();
    const bus = new AudioBus({ urlFor: () => null, context: () => null, now: () => t, wallNow: () => t });
    bus.attach(events);
    bus.frame({ scene: 'mission', chapter: 1, ai: [] });
    t = 3;
    bus.frame({ scene: 'mission', chapter: 1, ai: [] });
    const g0 = bus.probeState().music.layers.find((l) => l.layer === 'bed')?.gain as number;
    events.emit('dialogue:line', { speaker: 'ginko', text: 'Hm.', index: 0, total: 1, seconds: 2 });
    t = 3.5;
    const g1 = bus.probeState().music.layers.find((l) => l.layer === 'bed')?.gain as number;
    expect(20 * Math.log10(g1 / g0)).toBeCloseTo(-8, 1);
    events.emit('dialogue:end', { id: 'x' });
    t = 4.2;
    expect(bus.probeState().music.duckDb).toBe(0);
    // A caught stinger (the guard's sfx id): the director plays it, no blip; the ambience ducks 3 dB, sfx do not.
    const blips = bus.stats.blips;
    events.emit('sfx:play', { id: 'sfx_stinger_fail', pos: [0, 0, 0] });
    expect(bus.stats.blips).toBe(blips);
    t = 4.3;
    const m = bus.probeState().music;
    expect(m.stingers.map((s) => s.kind)).toEqual(['caught']);
    expect(m.ambienceDuckDb).toBeCloseTo(-3, 6);
    expect(m.duckDb).toBe(0);
    expect(bus.drainLog().events.some((e) => e.type === 'sfx:play' && e.id === 'sfx_stinger_fail')).toBe(true);
    t = 4.2 + 1.9 + 0.6;
    expect(bus.probeState().music.ambienceDuckDb).toBe(0);
  });
});

describe('music director: scenes and the master limiter (P2B-016)', () => {
  it('picks the track per scene; quitting to title fades the mission tracks out of the probe', () => {
    const r = rig();
    const play = (u: MusicUpdate): string | null => {
      run(r, 0.05, u);
      return r.d.track;
    };
    expect(play({ scene: 'title' })).toBe('mus_title');
    expect(play({ scene: 'den' })).toBe('mus_den_theme');
    expect(play({ scene: 'cooking' })).toBe('mus_cooking');
    expect(play({ scene: 'results' })).toBe('mus_den_theme');
    expect(play({ scene: 'flashback' })).toBe('mus_flashback');
    expect(play({ scene: 'mission', chapter: 1, ai: [] })).toBe('mus_stealth_ch1');
    expect(r.d.allVoices().filter((v) => !v.leaving).map((v) => v.id).sort()).toEqual(['mus_chase', 'mus_stealth_ch1', 'mus_tension_layer']);
    // A cutscene without its own track keeps the bed (layers out); with one it plays it; null is silence.
    expect(play({ scene: 'cutscene' })).toBe('mus_stealth_ch1');
    expect(r.d.active('tension')).toBeUndefined();
    expect(play({ scene: 'cutscene', cutsceneMusic: 'mus_sakazuki' })).toBe('mus_sakazuki');
    expect(play({ scene: 'mission', chapter: 2, ai: [] })).toBe('mus_stealth_ch2');
    expect(chapterBed(1)).toBe('mus_stealth_ch1');
    expect(play({ scene: 'title' })).toBe('mus_title');
    run(r, SCENE_FADE_OUT + 0.1, { scene: 'title' });
    expect(r.d.allVoices().map((v) => v.id)).toEqual(['mus_title']);
    expect(sceneTrack('none')).toBeNull();
    expect(r.tracks.at(-1)).toEqual(['mus_title', 'mus_stealth_ch2']);
  });

  it('music(A) then music(B) before A is ready: A never starts', async () => {
    const f = fakeCtx();
    const clock = { t: 0 };
    const d = new MusicDirector({ now: () => clock.t });
    const p = new MusicPlayer(d, { context: () => f.ctx, output: () => f.ctx.destination, urlFor: () => null, volume: () => 0.5 });
    d.setLayer('bed', 'mus_den_theme', 1, 1, { manual: true });
    p.sync();
    d.setLayer('bed', 'mus_cooking', 1, 1, { manual: true });
    p.sync();
    for (let i = 0; i < 600 && (p.sourceKind('mus_den_theme') !== 'placeholder' || p.sourceKind('mus_cooking') !== 'placeholder'); i++) {
      await new Promise((res) => setTimeout(res, 5));
      clock.t += 0.01;
      d.update();
      p.sync();
    }
    expect(p.sourceKind('mus_den_theme')).toBe('placeholder');
    const lens = f.starts.map((s) => s.len);
    expect(lens).toContain(Math.round(8 * 22050));
    expect(lens).not.toContain(Math.round((192 / 7) * 22050));
  });

  it('the limiter trim cancels the compressor makeup gain; the ceiling never passes -1 dBFS', () => {
    expect(limiterCurveDb(-10)).toBe(-10);
    expect(limiterCurveDb(0)).toBeCloseTo(-2.75, 9);
    expect(limiterCurveDb(9)).toBeCloseTo(-2, 9);
    // Makeup (1 / full range gain)^0.6 is +1.65 dB; the trim takes it back.
    expect(20 * Math.log10(limiterTrim())).toBeCloseTo(-1.65, 2);
    let prev = -Infinity;
    for (let x = -2; x <= 2; x += 0.001) {
      const y = ceiling(x);
      expect(Math.abs(y)).toBeLessThanOrEqual(CEILING.top);
      expect(y).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = y;
      if (Math.abs(x) <= CEILING.knee) expect(y).toBeCloseTo(x, 12);
    }
  });
});

/** A context whose buffer sources record their start (context time, offset, loop, buffer length). */
function fakeCtx(): { ctx: AudioContext; time: { t: number }; starts: Array<{ at: number; offset: number; loop: boolean; len: number }> } {
  const time = { t: 0 };
  const starts: Array<{ at: number; offset: number; loop: boolean; len: number }> = [];
  const noop = (): void => undefined;
  const param = (): Record<string, unknown> => ({ value: 1, setValueAtTime: noop, setTargetAtTime: noop, linearRampToValueAtTime: noop, exponentialRampToValueAtTime: noop });
  const node = (): Record<string, unknown> => ({ connect: (n: unknown) => n, disconnect: noop, start: noop, stop: noop, gain: param() });
  const ctx = {
    get currentTime() {
      return time.t;
    },
    sampleRate: 48000,
    destination: {},
    createGain: node,
    createBuffer: (_ch: number, len: number, rate: number) => ({ length: len, duration: len / rate, copyToChannel: noop }),
    createBufferSource: () => {
      const s: Record<string, unknown> & { buffer: { length: number } | null; loop: boolean } = { ...node(), buffer: null, loop: false };
      s.start = (at: number, offset = 0): void => void starts.push({ at, offset, loop: s.loop, len: s.buffer?.length ?? 0 });
      return s;
    },
  } as unknown as AudioContext;
  return { ctx, time, starts };
}

describe('the boss state (P4-034)', () => {
  it('a boss track takes the bed over the AI moods, every layer out; null gives the mission bed back', () => {
    const r = rig();
    const m: MusicUpdate = { scene: 'mission', chapter: 3, ai: ['chase'], mission: 'M30' };
    run(r, 2, m);
    expect(r.d.mood).toBe('chase');
    r.d.setBoss('mus_boss_shiro');
    run(r, 1.5, m);
    expect(r.d.mood).toBe('boss');
    expect(r.d.track).toBe('mus_boss_shiro');
    expect(mix(r.d, 'bed')).toBeCloseTo(1, 6);
    expect(targets(r.d)).toEqual({ bed: 1, tension: 0, chase: 0, fight: 0 });
    r.d.setBoss(null);
    run(r, 0.1, { ...m, ai: [] });
    expect(r.d.mood).not.toBe('boss');
    expect(r.d.track).toBe('mus_stealth_ch1');
  });

  it('P6-032 Shiro on the roof: boss:phase changes the mix: phase 2 lays its layer on phase 1, phase 3 takes the bed, null ends it', () => {
    const r = rig();
    const m: MusicUpdate = { scene: 'mission', chapter: 5, ai: [], mission: 'M49' };
    run(r, 1, m);
    r.d.setBossPhase(1);
    r.d.setBoss('mus_boss_shiro');
    run(r, 1.5, m);
    expect(r.d.track).toBe('mus_boss_shiro_p1');
    expect(targets(r.d).tension).toBe(0);
    r.d.setBossPhase(2);
    r.d.setBoss('mus_boss_shiro');
    run(r, 1.5, m);
    expect(r.d.track).toBe('mus_boss_shiro_p1');
    expect(r.d.active('tension')?.id).toBe('mus_boss_shiro_p2_layer');
    expect(targets(r.d).tension).toBe(1);
    r.d.setBossPhase(3);
    r.d.setBoss('mus_boss_shiro');
    run(r, 1.5, m);
    expect(r.d.track).toBe('mus_boss_shiro_p3_rescue');
    expect(targets(r.d).tension).toBe(0);
    r.d.setBoss(null);
    run(r, 0.1, m);
    expect(r.d.bossPhase).toBe(0);
    expect(r.d.mood).not.toBe('boss');
  });

  it('P6-032 a boss with no phase table keeps its own track, and M30 has no phases', () => {
    expect(bossMix('mus_boss_shiro', 0)).toEqual({ bed: 'mus_boss_shiro', layer: null });
    expect(bossMix('mus_boss_gonzo_p2', 2)).toEqual({ bed: 'mus_boss_gonzo_p2', layer: null });
    expect(MISSION_CUES.M49).toEqual(['mus_boss_shiro_p1', 'mus_boss_shiro_p2_layer', 'mus_boss_shiro_p3_rescue', 'mus_shiro_walks_away']);
  });

  it('only the mission scene plays the boss loop (the results play their own track); M30 renders it ahead; it has a stem', () => {
    const r = rig();
    r.d.setBoss('mus_boss_shiro');
    run(r, 0.5, { scene: 'mission', chapter: 3, ai: [], mission: 'M30' });
    expect(r.d.prefetch).toContain('mus_boss_shiro');
    run(r, 0.1, { scene: 'results' });
    expect(r.d.track).toBe('mus_den_theme');
    expect(r.d.mood).toBe('calm');
    expect(MISSION_CUES.M30).toEqual(['mus_boss_shiro', 'mus_ch3_finale_sting']);
    // P5-034: Gonzo's phase loops and the CH4_end sting are ready before M40 asks for them.
    expect(MISSION_CUES.M40).toEqual(['mus_boss_gonzo_p1', 'mus_boss_gonzo_p2', 'mus_boss_gonzo_p3', 'mus_ch4_finale_sting']);
    expect(trackData('mus_boss_shiro', false).loop).toBe(true);
  });
});
