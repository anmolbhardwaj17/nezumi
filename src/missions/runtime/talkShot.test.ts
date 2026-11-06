import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import type { ShotPose } from '../../hub/denHubLogic';
import { boxInBand, boxOverlap, chooseTalkShot, easePose, otherClear, othersStillClear, pointsBox, TALK_SHOT, TalkShot, talkShotEnds, talkShotOpts, wantsTwoShot, type TalkShotHost } from './talkShot';

/**
 * A drawn rat as world points (feet `f`, facing `yaw`, 0 faces +z): the body from the nose (+0.1 m) to the rump (-0.12 m),
 * 9 cm wide, 10 cm high, and the tail lying back to 0.36 m behind the feet.
 */
function ratBody(f: Vec3Tuple, yaw: number): Vec3Tuple[] {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  const at = (lx: number, ly: number, lz: number): Vec3Tuple => [f[0] + lx * c + lz * s, f[1] + ly, f[2] - lx * s + lz * c];
  const out: Vec3Tuple[] = [];
  for (const lz of [0.1, 0, -0.12]) for (const lx of [-0.045, 0.045]) for (const ly of [0, 0.1]) out.push(at(lx, ly, lz));
  for (const lz of [-0.2, -0.28, -0.36]) out.push(at(0, 0.01, lz));
  return out;
}

const ASPECT = 16 / 9;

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

  it('attempt 2: frames each rat by its drawn body (rump and tail), where the old fixed box lets them under the subtitles', () => {
    let oldFails = 0;
    for (const d of [0.5, 0.7, 1.0, 1.4]) {
      for (let k = 0; k < 8; k++) {
        const haru: Vec3Tuple = [0, 0, 0];
        const npc: Vec3Tuple = [d, 0, 0.2];
        const bodies = { haru: ratBody(haru, (k / 8) * Math.PI * 2), npc: ratBody(npc, Math.atan2(-npc[0], -npc[2])) };
        // The drawn bodies: always a shot, both rats whole inside the band with the margin.
        const neu = chooseTalkShot(haru, npc, ASPECT, () => false, bodies);
        expect(neu, `d ${d} yaw ${k}`).not.toBeNull();
        expect(boxInBand(pointsBox(neu!.pose, ASPECT, bodies.haru))).toBe(true);
        expect(boxInBand(pointsBox(neu!.pose, ASPECT, bodies.npc))).toBe(true);
        // Negative control: the old fixed box's choice, measured by the drawn bodies.
        const old = chooseTalkShot(haru, npc, ASPECT, () => false, null);
        if (old && !(boxInBand(pointsBox(old.pose, ASPECT, bodies.haru), 0) && boxInBand(pointsBox(old.pose, ASPECT, bodies.npc), 0))) oldFails++;
      }
    }
    expect(oldFails).toBeGreaterThan(16);
  });

  it('P6-017 attempt 2: `minLens` turns down the near candidates, in a held shot too', () => {
    const haru: Vec3Tuple = [0, 0, 0];
    const npc: Vec3Tuple = [0.35, 0, 0.1];
    const lens = (p: { pos: readonly number[] }, q: Vec3Tuple): number => Math.hypot(q[0] - (p.pos[0] ?? 0), q[1] - (p.pos[1] ?? 0), q[2] - (p.pos[2] ?? 0));
    const bodies = { haru: ratBody(haru, 0.6), npc: ratBody(npc, -2) };
    const near = (c: ReturnType<typeof chooseTalkShot>): number => Math.min(lens(c!.pose, haru), lens(c!.pose, npc));
    const free = chooseTalkShot(haru, npc, ASPECT, () => false, bodies);
    // Only shots as near as the free choice are open: the rule leaves none; with the world open a wider one wins.
    const farBlocked = (p: { pos: readonly number[] }): boolean => lens(p, haru) > near(free) + 0.15;
    expect(chooseTalkShot(haru, npc, ASPECT, farBlocked, bodies)).not.toBeNull();
    expect(chooseTalkShot(haru, npc, ASPECT, farBlocked, bodies, near(free) + 0.3)).toBeNull();
    expect(near(chooseTalkShot(haru, npc, ASPECT, () => false, bodies, near(free) + 0.1))).toBeGreaterThanOrEqual(near(free) + 0.1);
    const h = stub({ feet: [0, 0, 0], speakers: { tetsu: npc } });
    const t = new TalkShot(h);
    settle(t);
    t.onLine({ ...line('haru'), players: ['haru'], frame: 'tetsu', lens: 0.7 });
    const cut = h.cams.at(-1) as { pos: readonly number[] };
    expect(Math.min(lens(cut, haru), lens(cut, npc))).toBeGreaterThanOrEqual(0.7);
    // A talk Haru opens is framed on his first line even as he turns to the speaker: no line on the follow camera.
    const h2 = stub({ feet: [0, 0, 0], speakers: { tetsu: npc } });
    const t2 = new TalkShot(h2);
    t2.onLine({ ...line('haru'), players: ['haru'], frame: 'tetsu', lens: 0.7 });
    expect(h2.cams.length).toBe(1);
  });

  it('attempt 2: prefers a balanced pair over a big foreground rat when both are clear', () => {
    const haru: Vec3Tuple = [0, 0, 0];
    const npc: Vec3Tuple = [0.7, 0, 0.2];
    const c = chooseTalkShot(haru, npc, ASPECT, () => false, { haru: ratBody(haru, 0.6), npc: ratBody(npc, -2) });
    expect(c!.balance).toBeGreaterThanOrEqual(TALK_SHOT.minBalance);
  });

  it('attempt 2: screens() measures the drawn bodies when the host gives them, and the shot keeps them in the band', () => {
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: [0.8, 0, 0.3] } });
    const bodies: Record<string, Vec3Tuple[]> = { haru: ratBody([0, 0, 0], Math.PI), ginko: ratBody([0.8, 0, 0.3], -2) };
    const t = new TalkShot({ ...h, bodyPoints: (who) => bodies[who ?? 'haru'] ?? null });
    settle(t);
    t.onLine(line('ginko'));
    expect(t.info().on).toBe(true);
    const s = t.screens()!;
    expect(s.measured).toBe('body');
    expect(boxInBand(s.haru, 0)).toBe(true);
    expect(boxInBand(s.speaker, 0)).toBe(true);
    expect(t.info().lines[0]?.inBand).toBe(true);
  });

  it('attempt 2: keeps a third rat (M16 Kobu) out from under the subtitles and from in front of the pair', () => {
    const haru: Vec3Tuple = [0, 0, 0];
    const npc: Vec3Tuple = [0.8, 0, 0.3];
    let tested = 0;
    for (let a = 0; a < 12; a++) {
      // Kobu stands 0.5 to 0.7 m off the pair's middle, all round.
      const ang = (a / 12) * Math.PI * 2;
      const kobu: Vec3Tuple = [0.4 + Math.cos(ang) * 0.6, 0, 0.15 + Math.sin(ang) * 0.6];
      const bodies = { haru: ratBody(haru, 2.2), npc: ratBody(npc, -2), others: [ratBody(kobu, ang)] };
      const c = chooseTalkShot(haru, npc, ASPECT, () => false, bodies);
      if (!c) continue;
      tested++;
      const pair = [bodies.haru, bodies.npc].map((b) => ({ box: pointsBox(c.pose, ASPECT, b), dist: Math.max(...b.map((p) => Math.hypot(p[0] - c.pose.pos[0], p[1] - c.pose.pos[1], p[2] - c.pose.pos[2]))) }));
      expect(otherClear(c.pose, ASPECT, bodies.others[0]!, pair), `kobu at ${a}`).not.toBe(false);
      expect(boxInBand(pointsBox(c.pose, ASPECT, bodies.haru))).toBe(true);
    }
    expect(tested).toBeGreaterThanOrEqual(8);
    // A rat right under the lens, in front of the pair, is rejected.
    const pose = { pos: [0.4, 0.2, -0.8] as Vec3Tuple, target: [0.4, 0.05, 0.15] as Vec3Tuple, fov: 50 };
    const pair = [{ box: pointsBox(pose, ASPECT, ratBody(haru, 0)), dist: 2 }, { box: pointsBox(pose, ASPECT, ratBody(npc, 0)), dist: 2 }];
    expect(otherClear(pose, ASPECT, ratBody([0.4, 0, -0.45], 0), pair)).toBe(false);
  });

  it('attempt 2: measures box overlap and prefers a pair drawn big enough to read', () => {
    expect(boxOverlap([0, 0, 0.2, 0.2], [0.3, 0, 0.5, 0.2])).toBe(0);
    expect(boxOverlap([0, 0, 0.2, 0.2], [0.1, 0, 0.3, 0.2])).toBeCloseTo(0.5);
    const haru: Vec3Tuple = [0, 0, 0];
    const npc: Vec3Tuple = [0.7, 0, 0.2];
    const bodies = { haru: ratBody(haru, 0.6), npc: ratBody(npc, -2) };
    const c = chooseTalkShot(haru, npc, ASPECT, () => false, bodies)!;
    const h = (b: number[] | null): number => (b ? b[3]! - b[1]! : 0);
    expect(Math.max(h(pointsBox(c.pose, ASPECT, bodies.haru)), h(pointsBox(c.pose, ASPECT, bodies.npc)))).toBeGreaterThanOrEqual(TALK_SHOT.minHeight);
  });

  it('attempt 3: a rat right at the lens spoils a shot even when it is whole in front of it', () => {
    const pose = { pos: [0, 0.2, -1] as Vec3Tuple, target: [0, 0.05, 0] as Vec3Tuple, fov: 50 };
    const pair = [{ box: [0.4, 0.4, 0.5, 0.5], dist: 1 }, { box: [0.5, 0.4, 0.6, 0.5], dist: 1 }];
    // A point cloud 0.3 m in front of the lens, up in the frame's top (over the subtitles).
    const near: Vec3Tuple[] = [[0, 0.25, -0.7], [0.02, 0.27, -0.7], [0, 0.26, -0.68]];
    expect(otherClear(pose, ASPECT, near, pair)).toBe(false);
    // Beside the lens, just in front of its plane and off screen: the choice keeps its margin from it, a held shot keeps it.
    const beside: Vec3Tuple[] = [[0.6, 0.05, -0.92], [0.62, 0.1, -0.9], [0.6, 0.05, -0.95]];
    expect(otherClear(pose, ASPECT, beside, pair)).toBe(false);
    expect(otherClear(pose, ASPECT, beside, pair, true)).toBe('clear');
    // The ease swings round the aim: half way, the lens keeps its distance and height and is half way round.
    const mid = easePose(pose, { ...pose, pos: [1, 0.2, 0], fov: 40 }, 0.5);
    expect(mid.fov).toBe(45);
    expect(Math.hypot(mid.pos[0], mid.pos[2])).toBeCloseTo(1);
    expect(mid.pos[1]).toBeCloseTo(0.2);
    expect(mid.pos[0]).toBeCloseTo(-Math.SQRT1_2 * -1, 5);
    expect(easePose(pose, { ...pose, pos: [1, 0.2, -1] }, 1).pos).toEqual([1, 0.2, -1]);
  });

  it('attempt 3: holds the followers from the first talk line to the talk end, and eases off a rat that walks into the shot', () => {
    const haru: Vec3Tuple = [0, 0, 0];
    const npc: Vec3Tuple = [0.8, 0, 0.3];
    const h = stub({ feet: haru, speakers: { ginko: npc } });
    const holds: boolean[] = [];
    let pup: Vec3Tuple[] = ratBody([3, 0, 3], 0);
    const bodies: Record<string, Vec3Tuple[]> = { haru: ratBody(haru, Math.PI / 2), ginko: ratBody(npc, -Math.PI / 2) };
    const t = new TalkShot({ ...h, bodyPoints: (who) => bodies[who ?? 'haru'] ?? null, others: () => [pup], hold: (on) => void holds.push(on) });
    settle(t);
    expect(holds).toEqual([]);
    t.onLine(line('ginko'));
    t.step(true);
    expect(holds).toEqual([true]);
    const cut = t.info().pose!;
    expect(othersStillClear(cut, ASPECT, { haru: bodies.haru!, npc: bodies.ginko!, others: [pup] })).toBe(true);
    // The pup walks up beside the low lens, across its plane (M16 under load): within a guard period the camera starts to
    // ease to a fresh shot.
    const toPair: Vec3Tuple = [0.4 - cut.pos[0], 0, 0.15 - cut.pos[2]];
    const l = Math.hypot(toPair[0], toPair[2]);
    const side: Vec3Tuple = [-toPair[2] / l, 0, toPair[0] / l];
    pup = ratBody([cut.pos[0] + side[0] * 0.35, 0, cut.pos[2] + side[2] * 0.35], Math.atan2(toPair[0], toPair[2]));
    expect(othersStillClear(cut, ASPECT, { haru: bodies.haru!, npc: bodies.ginko!, others: [pup] })).toBe(false);
    const cams = h.cams.length;
    for (let i = 0; i < TALK_SHOT.guardSteps; i++) t.step(true);
    expect(t.info().guards).toBe(1);
    // Eased (each step a small move) when the way round keeps clear of the pup, else one plain cut.
    const eased = t.info().easing;
    expect(t.info().skipped).toMatch(eased ? /easing to candidate/ : /cut to candidate/);
    for (let i = 0; i < Math.ceil(TALK_SHOT.easeS * 60) + 2; i++) t.step(true);
    const moves = h.cams.slice(cams).filter((p): p is ShotPose => p !== null);
    const jumps = moves.slice(1).filter((p, i) => Math.hypot(...([0, 1, 2] as const).map((k) => p.pos[k] - moves[i]!.pos[k])) >= 0.15).length;
    if (eased) {
      expect(moves.length).toBeGreaterThan(20);
      expect(jumps).toBe(0);
    } else expect(jumps + (moves.length > 0 ? 1 : 0)).toBeLessThanOrEqual(1);
    const end = t.info().pose!;
    expect(t.info().easing).toBe(false);
    expect(othersStillClear(end, ASPECT, { haru: bodies.haru!, npc: bodies.ginko!, others: [pup] })).toBe(true);
    expect(t.info().on).toBe(true);
    // The talk ends: the followers go.
    t.step(false);
    expect(holds).toEqual([true, false]);
    expect(t.info().on).toBe(false);
  });

  it('attempt 3: the guard frames again when Haru shuffles out of the band without walking off', () => {
    const npc: Vec3Tuple = [0.8, 0, 0.3];
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: npc } });
    const bodies: Record<string, Vec3Tuple[]> = { haru: ratBody([0, 0, 0], Math.PI / 2), ginko: ratBody(npc, -Math.PI / 2) };
    const t = new TalkShot({ ...h, bodyPoints: (who) => bodies[who ?? 'haru'] ?? null, others: () => [] });
    settle(t);
    t.onLine(line('ginko'));
    const cut = t.info().pose!;
    // Haru turns and steps 0.24 m away from Ginko (under `walkOff`): his tail and rump leave the band of the held shot.
    let moved: Vec3Tuple = [0, 0, 0];
    search: for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const f: Vec3Tuple = [Math.sin(a) * 0.24, 0, Math.cos(a) * 0.24];
      for (let j = 0; j < 8; j++) {
        const yaw = (j / 8) * Math.PI * 2;
        if (!boxInBand(pointsBox(cut, ASPECT, ratBody(f, yaw)), 0)) {
          moved = f;
          bodies['haru'] = ratBody(f, yaw);
          break search;
        }
      }
    }
    expect(Math.hypot(moved[0], moved[2])).toBeGreaterThan(0);
    h.feet = moved;
    // P4-095: the guard looks only once he stands still again.
    for (let i = 0; i < TALK_SHOT.stillSteps + TALK_SHOT.guardSteps + Math.ceil(TALK_SHOT.easeS * 60) + 2; i++) t.step(true);
    expect(t.info().on).toBe(true);
    expect(t.info().guards).toBe(1);
    expect(t.info().skipped).toMatch(/Haru or the speaker moved out of/);
    expect(boxInBand(pointsBox(t.info().pose!, ASPECT, bodies['haru']!), 0)).toBe(true);
    expect(t.info().changes.map((c) => [c.kind, c.walking])).toEqual([['cut', false], ['guard', false]]);
  });

  it('P4-095: a held move stick is not standing still (a Weighty rat turns on the spot before it walks)', () => {
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: [0.6, 0, 0.2] } });
    let stick = true;
    const t = new TalkShot({ ...h, moving: () => stick });
    for (let i = 0; i < TALK_SHOT.stillSteps * 3; i++) t.step(true);
    t.onLine(line('ginko'));
    expect(t.info().on).toBe(false);
    expect(t.info().skipped).toMatch(/still/);
    stick = false;
    settle(t);
    expect(t.info().on).toBe(true);
  });

  it('P4-095: a walking Haru keeps the shot as cut (no guard re-pick) until the walk-off release, then one cut once he stands', () => {
    // M02: the talk starts as Haru arrives from the drain, then he walks on to the pantry, out of the band before walk-off.
    const npc: Vec3Tuple = [0.8, 0, 0.3];
    const h = stub({ feet: [0, 0, 0], speakers: { ginko: npc } });
    const bodies: Record<string, Vec3Tuple[]> = { haru: ratBody([0, 0, 0], Math.PI / 2), ginko: ratBody(npc, -Math.PI / 2) };
    const t = new TalkShot({ ...h, bodyPoints: (who) => bodies[who ?? 'haru'] ?? null, others: () => [] });
    settle(t);
    t.onLine(line('ginko'));
    const cut = t.info().pose!;
    // A heading on which 0.2 m (under `walkOff`) already takes him out of the held shot's band.
    let dir: Vec3Tuple | null = null;
    let yaw = 0;
    search: for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (let j = 0; j < 8; j++) {
        yaw = (j / 8) * Math.PI * 2;
        if (!boxInBand(pointsBox(cut, ASPECT, ratBody([Math.sin(a) * 0.2, 0, Math.cos(a) * 0.2], yaw)), 0)) {
          dir = [Math.sin(a), 0, Math.cos(a)];
          break search;
        }
      }
    }
    expect(dir).not.toBeNull();
    const cams = h.cams.length;
    // 1 cm a step: 20 steps out of the band (three guard periods), then on past the walk-off.
    for (let i = 1; i <= 32; i++) {
      h.feet = [dir![0] * i * 0.01, 0, dir![2] * i * 0.01];
      bodies['haru'] = ratBody(h.feet, yaw);
      t.step(true);
    }
    // One change while he walks: the release (walked off), never a guard move.
    expect(t.info().guards).toBe(0);
    expect(h.cams.slice(cams)).toEqual([null]);
    // He stands: one cut, once he has stood `stillSteps` steps.
    for (let i = 0; i < TALK_SHOT.stillSteps + 2 + TALK_SHOT.guardSteps * 3; i++) t.step(true);
    expect(t.info().on).toBe(true);
    expect(t.info().changes.map((c) => `${c.kind}${c.walking ? ' walking' : ''}`)).toEqual(['cut', 'release walking', 'cut']);
  });
});
