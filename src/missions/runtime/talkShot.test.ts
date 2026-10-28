import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import type { ShotPose } from '../../hub/denHubLogic';
import { TALK_SHOT, TalkShot, talkShotEnds, talkShotOpts, wantsTwoShot, type TalkShotHost } from './talkShot';

/** A stub host: Haru at `feet`, speakers by id, nothing blocks, a camera log. */
function stub(o: { feet: Vec3Tuple; speakers: Record<string, Vec3Tuple>; busy?: 'cutscene' | 'hide' | 'fight' | null }): TalkShotHost & { cams: Array<ShotPose | null>; feet: Vec3Tuple; busyNow: 'cutscene' | 'hide' | 'fight' | null } {
  const h = {
    cams: [] as Array<ShotPose | null>,
    feet: o.feet,
    busyNow: o.busy ?? null,
    playerFeet: () => h.feet,
    speakerFeet: (s: string) => o.speakers[s] ?? null,
    aspect: () => 16 / 9,
    blocked: () => false,
    setCamera: (p: ShotPose | null) => void h.cams.push(p),
    busy: () => h.busyNow,
  };
  return h;
}

/** Haru stands still for a few steps (a line is framed once he stands). */
const settle = (t: TalkShot): void => {
  for (let i = 0; i <= TALK_SHOT.stillSteps; i++) t.step(true);
};

const line = (speaker: string, talk = true, offscreen?: string) => ({ talk, speaker, players: ['haru'], offscreen, line: `${speaker}_line` });

describe('talk two-shot (P4-084)', () => {
  it('frames only a speaker other than the player, in person, during a talk', () => {
    expect(wantsTwoShot(line('ginko'))).toBe(true);
    expect(wantsTwoShot(line('haru'))).toBe(false);
    expect(wantsTwoShot(line('ginko', false))).toBe(false);
    expect(wantsTwoShot(line('ginko', true, 'handler'))).toBe(false);
  });

  it('lets go when the talk ends, Haru walks off, or someone else holds the camera', () => {
    const from: Vec3Tuple = [0, 0, 0];
    expect(talkShotEnds({ talk: true, from, feet: [0.1, 0, 0], busy: null })).toBe(false);
    expect(talkShotEnds({ talk: false, from, feet: [0, 0, 0], busy: null })).toBe(true);
    expect(talkShotEnds({ talk: true, from, feet: [TALK_SHOT.walkOff + 0.01, 0, 0], busy: null })).toBe(true);
    expect(talkShotEnds({ talk: true, from, feet: [0, 0, 0], busy: 'hide' })).toBe(true);
    expect(talkShotEnds({ talk: true, from, feet: [0, 0, 0], busy: 'fight' })).toBe(true);
  });

  it('widens the shot for a pair further apart than a hub pair', () => {
    expect(talkShotOpts([0, 0, 0], [0.5, 0, 0], 1.6).side).toBeCloseTo(TALK_SHOT.side);
    expect(talkShotOpts([0, 0, 0], [1.6, 0, 0], 1.6).side).toBeGreaterThan(TALK_SHOT.side * 1.9);
  });

  it('cuts to a two-shot with both rats in the band, keeps it for Haru, recuts for a new speaker, and lets go at the end', () => {
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: [0.6, 0, 0.2], tetsu: [0.6, 0, -0.5] } });
    const t = new TalkShot(h);
    settle(t);
    t.onLine(line('ginko'));
    expect(h.cams.length).toBe(1);
    expect(t.info().on).toBe(true);
    expect(t.info().lines[0]).toMatchObject({ speaker: 'ginko', framed: 'ginko', inBand: true });
    // Haru's own line keeps the shot (no new cut).
    t.onLine(line('haru'));
    expect(h.cams.length).toBe(1);
    expect(t.info().lines[1]).toMatchObject({ speaker: 'haru', framed: 'ginko' });
    // Another speaker: a new cut that frames him.
    t.onLine(line('tetsu'));
    expect(h.cams.length).toBe(2);
    expect(t.info().speaker).toBe('tetsu');
    const s = t.screens();
    for (const b of [s?.haru, s?.speaker]) {
      expect(b).toBeTruthy();
      expect(b![0]).toBeGreaterThanOrEqual(TALK_SHOT.band[0] - 1e-6);
      expect(b![2]).toBeLessThanOrEqual(TALK_SHOT.band[1] + 1e-6);
      expect(b![3]).toBeLessThanOrEqual(TALK_SHOT.vband[1] + 0.05);
    }
    // The talk is over: back to the follow camera.
    t.step(false);
    expect(h.cams[h.cams.length - 1]).toBeNull();
    expect(t.info().on).toBe(false);
  });

  it('never cuts while the hide peek or a fight holds the camera, and leaves a cutscene its camera', () => {
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: [0.6, 0, 0.2] }, busy: 'hide' });
    const t = new TalkShot(h);
    settle(t);
    t.onLine(line('ginko'));
    expect(h.cams.length).toBe(0);
    h.busyNow = null;
    t.onLine(line('ginko'));
    expect(h.cams.length).toBe(1);
    // A cutscene takes the camera: the shot is dropped without handing the camera back under it.
    h.busyNow = 'cutscene';
    t.step(true);
    expect(t.info().on).toBe(false);
    expect(h.cams.length).toBe(1);
  });

  it('a line that starts while Haru walks is framed once he stands still', () => {
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: [0.6, 0, 0.2] } });
    const t = new TalkShot(h);
    // Walking: 2 cm a step.
    for (let i = 0; i < 5; i++) {
      h.feet = [i * 0.02, 0, 0];
      t.step(true);
    }
    t.onLine(line('ginko'));
    expect(t.info().on).toBe(false);
    expect(t.info().skipped).toMatch(/still/);
    settle(t);
    expect(t.info().on).toBe(true);
    expect(t.info().speaker).toBe('ginko');
  });

  it('looks again for a speaker who stands a few steps after the line starts (a region load)', () => {
    const speakers: Record<string, Vec3Tuple> = {};
    const h = stub({ feet: [0, 0, 0], speakers });
    const t = new TalkShot(h);
    settle(t);
    t.onLine(line('miso'));
    expect(t.info().on).toBe(false);
    t.step(true);
    speakers['miso'] = [0.7, 0, 0.1];
    t.step(true);
    expect(t.info().on).toBe(true);
    expect(t.info().speaker).toBe('miso');
  });

  it('keeps the follow camera for a speaker too far away, and lets go when Haru walks off', () => {
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: [TALK_SHOT.reach + 1, 0, 0], miso: [0.5, 0, 0] } });
    const t = new TalkShot(h);
    settle(t);
    t.onLine(line('ginko'));
    expect(h.cams.length).toBe(0);
    expect(t.info().skipped).toMatch(/too far/);
    t.onLine(line('miso'));
    expect(t.info().on).toBe(true);
    h.feet = [0, 0, TALK_SHOT.walkOff + 0.05];
    t.step(true);
    expect(t.info().on).toBe(false);
    expect(h.cams[h.cams.length - 1]).toBeNull();
  });
});
