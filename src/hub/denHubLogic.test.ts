import { describe, expect, it } from 'vitest';
import missionsJson from '../../harness/data/missions.json';
import m02File from '../data/dialogue/M02.json';
import m04File from '../data/dialogue/M04.json';
import m05File from '../data/dialogue/M05.json';
import m07File from '../data/dialogue/M07.json';
import m09File from '../data/dialogue/M09.json';
import m10File from '../data/dialogue/M10.json';
import m11File from '../data/dialogue/M11.json';
import m16File from '../data/dialogue/M16.json';
import m17File from '../data/dialogue/M17.json';
import m18File from '../data/dialogue/M18.json';
import m20File from '../data/dialogue/M20.json';
import ch1File from '../data/dialogue/CH1.json';
import ch3File from '../data/dialogue/CH3.json';
import { getMissionDef } from '../missions/defs';
import { defaultSave, emptyMissionRecord, type SaveData } from '../meta/save';
import { briefingFor, continueTarget, finishedMissions, firstGinkoLine, MISO_STOVE_LINE, rankOf, RANKS, tetsuLineCandidates, TWO_SHOT, twoShotPoses, foregroundHits, pairInFrame, screenOf, twoShotCandidates, chooseTwoShot, slackPoints, twoShotParams, twoShotPose, TWO_SHOT_SLACK, menuShots, faceAwayFrom, SHOP_SHOT, WARDROBE_SHOT } from './denHubLogic';
import { TALK_CLUTTER } from './clan';
import { DEN_HUB } from '../world/regions/den/layout';

const saveWith = (done: string[], last: string | null = null): SaveData => {
  const s = defaultSave();
  for (const id of done) s.missions[id] = { ...emptyMissionRecord(), completed: true, plays: 1, bestGrade: 'A' };
  s.lastMission = last;
  return s;
};
const built = (id: string): boolean => getMissionDef(id) !== undefined;
const info = (id: string): { firstObjective: string | null; built: boolean; ginkoLine: string | null } => {
  const def = getMissionDef(id);
  const file = id === 'M02' ? m02File : id === 'M04' ? m04File : id === 'M05' ? m05File : id === 'M07' ? m07File : id === 'M09' ? m09File : id === 'M10' ? m10File : id === 'M11' ? m11File : id === 'M16' ? m16File : id === 'M17' ? m17File : id === 'M18' ? m18File : id === 'M20' ? m20File : null;
  return { firstObjective: def?.objectives[0]?.text ?? null, built: def !== undefined, ginkoLine: firstGinkoLine(file) };
};

describe('den hub rules', () => {
  it('ranks come from the completed missions that give one', () => {
    expect(rankOf(saveWith([])).title).toBe('Pup');
    expect(rankOf(saveWith(['M01', 'M02', 'M03'])).id).toBe('pup');
    expect(rankOf(saveWith(['M01', 'M02', 'M03', 'M04'])).title).toBe('Runner');
    expect(rankOf(saveWith(['M04', 'M10'])).title).toBe('Courier I');
    // An incomplete record never counts.
    const s = saveWith([]);
    s.missions['M04'] = { ...emptyMissionRecord(), plays: 2 };
    expect(rankOf(s).id).toBe('pup');
  });

  it('Tetsu speaks his rank line, else the line of the rank below', () => {
    expect(tetsuLineCandidates('pup')).toEqual(['CH1_den_tetsu_pup']);
    expect(tetsuLineCandidates('courier')[0]).toBe('CH1_den_tetsu_courier');
    // P4-037: the Made Rat line is written in CH3.json; a Wakagashira hears it until a later chapter writes his own.
    expect(tetsuLineCandidates('made_rat')).toEqual(['CH3_den_tetsu_made_rat', 'CH1_den_tetsu_courier', 'CH1_den_tetsu_runner', 'CH1_den_tetsu_pup']);
    expect(tetsuLineCandidates('wakagashira').slice(0, 2)).toEqual(['CH1_den_tetsu_wakagashira', 'CH3_den_tetsu_made_rat']);
    const ids = [...Object.keys((ch1File as { dialogues: Record<string, unknown> }).dialogues), ...Object.keys((ch3File as { dialogues: Record<string, unknown> }).dialogues)];
    expect(ids).toContain('CH3_den_tetsu_made_rat');
    // Every rank finds a written line.
    for (const r of RANKS) expect(tetsuLineCandidates(r.id).some((c) => ids.includes(c)), r.id).toBe(true);
    expect(ids).toContain(MISO_STOVE_LINE);
  });

  it('Continue resumes an unfinished built mission, else opens the den', () => {
    expect(continueTarget(saveWith([], 'M01'), built)).toEqual({ kind: 'mission', id: 'M01' });
    expect(continueTarget(saveWith(['M01'], 'M01'), built)).toEqual({ kind: 'den' });
    expect(continueTarget(saveWith(['M01'], 'M02'), built)).toEqual({ kind: 'mission', id: 'M02' });
    expect(continueTarget(saveWith(['M01', 'M02'], 'M02'), built)).toEqual({ kind: 'den' });
    expect(continueTarget(saveWith([], null), built)).toEqual({ kind: 'den' });
    // A mission that is not built cannot be resumed.
    expect(continueTarget(saveWith(['M01', 'M02'], 'M03'), built)).toEqual({ kind: 'den' });
  });

  it('P4-070: Continue picks up at the saved checkpoint of the unfinished mission only', () => {
    expect(continueTarget({ ...saveWith([], 'M02'), resume: { mission: 'M02', checkpoint: 2 } }, built)).toEqual({ kind: 'mission', id: 'M02', checkpoint: 2 });
    // A checkpoint of another mission is stale.
    expect(continueTarget({ ...saveWith(['M01'], 'M02'), resume: { mission: 'M01', checkpoint: 1 } }, built)).toEqual({ kind: 'mission', id: 'M02' });
    // A finished mission goes to the den whatever the checkpoint says.
    expect(continueTarget({ ...saveWith(['M02'], 'M02'), resume: { mission: 'M02', checkpoint: 1 } }, built)).toEqual({ kind: 'den' });
  });

  it('mission select lists only finished core story missions, in story order', () => {
    const s = saveWith(['M02', 'M01', 'M03']);
    s.missions['TEST'] = { ...emptyMissionRecord(), completed: true };
    s.missions['M04'] = { ...emptyMissionRecord(), plays: 1 };
    const list = finishedMissions(s, built);
    expect(list.map((m) => m.id)).toEqual(['M01', 'M02']);
    expect(list[0]).toMatchObject({ title: 'Rain on Tin', chapter: 1, bestGrade: 'A', built: true });
    expect(finishedMissions(saveWith([]), built)).toEqual([]);
  });

  it('the briefing uses the words of the first objective and of Ginko\'s first line (P2-116)', () => {
    const b = briefingFor(saveWith(['M01']), info);
    expect(b.id).toBe('M02');
    expect(b.title).toBe('Kitchen After Close');
    expect(b.summary).toMatch(/^Up through the floor drain/);
    expect(b.firstObjective).toBe(getMissionDef('M02')?.objectives[0]?.text);
    expect(b.ginko).toBe('Hotaru Ramen is closed. The cook is not.');
    expect(b.built).toBe(true);
    // Core 30 (P2-160): M03 is a held back side job, so the next job is M04 (built since P2-021): its first objective, and
    // Ginko's first line from M04.json.
    const c = briefingFor(saveWith(['M01', 'M02']), info);
    expect(c).toMatchObject({ id: 'M04', title: 'Paper in a Capsule', built: true, firstObjective: getMissionDef('M04')?.objectives[0]?.text, ginko: 'Your first message, Haru. Sit. Listen.' });
    // The next one after M04 is M05 (built since P2-025): its first objective and Ginko's first line from M05.json.
    const d = briefingFor(saveWith(['M01', 'M02', 'M04']), info);
    expect(d).toMatchObject({ id: 'M05', built: true, firstObjective: getMissionDef('M05')?.objectives[0]?.text, ginko: 'The arcade is being hosed down. Sweepers. You cannot cross it.' });
    // The one after M05 is M07 (built since P2-030): its first objective and Ginko's first line from M07.json.
    const e = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05']), info);
    expect(e).toMatchObject({ id: 'M07', built: true, firstObjective: getMissionDef('M07')?.objectives[0]?.text, ginko: 'Kobu is missing. His bed is cold.' });
    // The one after M07 is M09 (built since P2-033): its first objective and Ginko's first line from M09.json.
    const f = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07']), info);
    expect(f).toMatchObject({ id: 'M09', built: true, firstObjective: getMissionDef('M09')?.objectives[0]?.text, ginko: 'That is Inspector Mori. Do not let him see you.' });
    // The one after M09 is M10 (built since P2-034): its first objective and Ginko's first line from M10.json.
    const g = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09']), info);
    expect(g).toMatchObject({ id: 'M10', built: true, firstObjective: getMissionDef('M10')?.objectives[0]?.text, ginko: 'Tonight is your sakazuki, Haru.' });
    // The one after M10 is Chapter 2's first core mission M11 (built since P3-030): its first objective and Ginko's first line.
    const h = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10']), info);
    expect(h).toMatchObject({ id: 'M11', built: true, firstObjective: getMissionDef('M11')?.objectives[0]?.text, ginko: 'Golden Dragon. Loud, bright and full of steel balls. Perfect for us.' });
    // The one after M11 is M16 (built since P3-031): its first objective and Ginko's first line from M16.json.
    const i = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11']), info);
    expect(i).toMatchObject({ id: 'M16', built: true, firstObjective: getMissionDef('M16')?.objectives[0]?.text, ginko: 'White vans. Kujo Pest Control. They are laying bait in the alley.' });
    // The one after M16 is M17 (built since P3-033): its first objective and Ginko's first line from M17.json.
    const k = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16']), info);
    expect(k).toMatchObject({ id: 'M17', built: true, firstObjective: getMissionDef('M17')?.objectives[0]?.text, ginko: 'A routine run. Ramen noren to the izakaya counter. Nothing special.' });
    // The one after M17 is M18 (built since P3-034): its first objective and Ginko's first line from M18.json.
    const l = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17']), info);
    expect(l).toMatchObject({ id: 'M18', built: true, firstObjective: getMissionDef('M18')?.objectives[0]?.text, ginko: 'Zip lines for going fast. Hooks for going up. Test it on the laundry line.' });
    // The one after M18 is M20 (built since P3-035): its first objective and Ginko's first line from M20.json.
    const m = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18']), info);
    expect(m).toMatchObject({ id: 'M20', built: true, firstObjective: getMissionDef('M20')?.objectives[0]?.text, ginko: 'A routine drop at the Golden Dragon. Same route as before.' });
    // The one after M20 is M22 (built since P4-027): its first objective; Ginko's card text is CH3.json's briefing.
    const j = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20']), info);
    expect(j).toMatchObject({ id: 'M22', built: true, firstObjective: getMissionDef('M22')?.objectives[0]?.text });
    // The one after M22 is M23 (built since P4-028): its first objective; Ginko's card text is CH3.json's briefing.
    const o = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22']), info);
    expect(o).toMatchObject({ id: 'M23', built: true, firstObjective: getMissionDef('M23')?.objectives[0]?.text });
    // The one after M24 is M26 (built since P4-030): its first objective.
    const q = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24']), info);
    expect(q).toMatchObject({ id: 'M26', built: true, firstObjective: getMissionDef('M26')?.objectives[0]?.text });
    // The one after M26 is M27 (built since P4-031): its first objective.
    const r = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26']), info);
    expect(r).toMatchObject({ id: 'M27', built: true, firstObjective: getMissionDef('M27')?.objectives[0]?.text });
    // The one after M27 is M28 (built since P4-032): its first objective.
    const fl = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26', 'M27']), info);
    expect(fl).toMatchObject({ id: 'M28', built: true, firstObjective: getMissionDef('M28')?.objectives[0]?.text });
    // The one after M28 is M30 (built since P4-034): its first objective.
    const w = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26', 'M27', 'M28']), info);
    expect(w).toMatchObject({ id: 'M30', built: true, firstObjective: getMissionDef('M30')?.objectives[0]?.text });
    // The one after M30 is M31 (built since P5-010): its first objective.
    const m31 = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26', 'M27', 'M28', 'M29', 'M30']), info);
    expect(m31).toMatchObject({ id: 'M31', built: true, firstObjective: getMissionDef('M31')?.objectives[0]?.text });
    // The one after M31 is M33 (built since P5-014): its first objective.
    const m33 = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26', 'M27', 'M28', 'M29', 'M30', 'M31', 'M32']), info);
    expect(m33).toMatchObject({ id: 'M33', built: true, firstObjective: getMissionDef('M33')?.objectives[0]?.text });
    // The one after M33 is M35 (built since P5-021): its first objective.
    const m35 = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26', 'M27', 'M28', 'M29', 'M30', 'M31', 'M32', 'M33', 'M34']), info);
    expect(m35).toMatchObject({ id: 'M35', built: true, firstObjective: getMissionDef('M35')?.objectives[0]?.text });
    // The one after M35 is M38 (built since P5-024): its first objective.
    const m38 = briefingFor(saveWith(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26', 'M27', 'M28', 'M29', 'M30', 'M31', 'M32', 'M33', 'M34', 'M35', 'M36', 'M37']), info);
    expect(m38).toMatchObject({ id: 'M38', built: true, firstObjective: getMissionDef('M38')?.objectives[0]?.text });
    // The one after M38 is M40 (built since P5-033): its first objective.
    const ch4 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17', 'M18', 'M20', 'M21', 'M22', 'M23', 'M24', 'M25', 'M26', 'M27', 'M28', 'M29', 'M30', 'M31', 'M32', 'M33', 'M34', 'M35', 'M36', 'M37', 'M38', 'M39'];
    const m40 = briefingFor(saveWith(ch4), info);
    expect(m40).toMatchObject({ id: 'M40', built: true, firstObjective: getMissionDef('M40')?.objectives[0]?.text });
    // The one after M40 is M41 (built since P6-012): its first objective.
    const m41 = briefingFor(saveWith([...ch4, 'M40']), info);
    expect(m41).toMatchObject({ id: 'M41', built: true, firstObjective: getMissionDef('M41')?.objectives[0]?.text });
    // The one after M41 is M43 (built since P6-017; M42 is held back): its first objective.
    const m43 = briefingFor(saveWith([...ch4, 'M40', 'M41', 'M42']), info);
    expect(m43).toMatchObject({ id: 'M43', built: true, firstObjective: getMissionDef('M43')?.objectives[0]?.text });
    // The one after M43 is M44 (built since P6-022).
    const m44 = briefingFor(saveWith([...ch4, 'M40', 'M41', 'M42', 'M43']), info);
    expect(m44).toMatchObject({ id: 'M44', built: true, firstObjective: getMissionDef('M44')?.objectives[0]?.text });
    // The one after M44 is M46 (built since P6-026; M45 is not core).
    const m46 = briefingFor(saveWith([...ch4, 'M40', 'M41', 'M42', 'M43', 'M44']), info);
    expect(m46).toMatchObject({ id: 'M46', built: true, firstObjective: getMissionDef('M46')?.objectives[0]?.text });
    // The one after M46 is M49 (built since P6-036; M47 and M48 are not core).
    const m49 = briefingFor(saveWith([...ch4, 'M40', 'M41', 'M42', 'M43', 'M44', 'M46']), info);
    expect(m49).toMatchObject({ id: 'M49', built: true, firstObjective: getMissionDef('M49')?.objectives[0]?.text });
    expect(c.summary.length).toBeGreaterThan(20);
  });

  it('a finished story has no next job', () => {
    const s = saveWith(missionsJson.missions.map((m) => m.id));
    const b = briefingFor(s, info);
    expect(b.id).toBeNull();
    expect(b.built).toBe(false);
    expect(b.summary).toMatch(/Mission select/);
  });

  it('the talk two-shot stands beside the pair and sees both (left of centre when asked)', () => {
    const haru = [1.2, 0, 1.3];
    const npc = [1.6, 0.075, 1.3];
    const poses = twoShotPoses(haru, npc, { aspect: 16 / 9 });
    expect(poses).toHaveLength(2);
    const [a, b] = poses as [NonNullable<(typeof poses)[0]>, NonNullable<(typeof poses)[1]>];
    // One pose on each side of the line (z), at the same height over the higher floor.
    expect(Math.sign(a.pos[2] - 1.3)).toBe(-Math.sign(b.pos[2] - 1.3));
    expect(a.pos[1]).toBeCloseTo(0.075 + TWO_SHOT.height, 6);
    // Both rats are in front of the camera and inside the horizontal field of view.
    const inView = (p: (typeof poses)[0] & object, q: number[]): number => {
      const fx = p.target[0] - p.pos[0];
      const fz = p.target[2] - p.pos[2];
      const qx = (q[0] ?? 0) - p.pos[0];
      const qz = (q[2] ?? 0) - p.pos[2];
      return Math.atan2(fx * qz - fz * qx, fx * qx + fz * qz);
    };
    const half = Math.atan(Math.tan((TWO_SHOT.fov / 2) * (Math.PI / 180)) * (16 / 9));
    for (const p of poses) for (const q of [haru, npc]) expect(Math.abs(inView(p, q))).toBeLessThan(half * 0.8);
    // screenX 0.3: the camera looks to the right of the pair, so the pair's middle sits left of centre (a positive angle
    // here is to the camera's right: its right is forward x up).
    const left = twoShotPoses(haru, npc, { aspect: 16 / 9, screenX: 0.3 })[0];
    const mid = [1.4, 0, 1.3];
    expect(left && inView(left, mid)).toBeLessThan(-0.05);
  });

  it('a two-shot with a nest between the camera and the pair counts it; one with the nest behind them does not', () => {
    const haru = [0, 0, 0];
    const npc = [0.4, 0, 0];
    const pose = { pos: [0.2, 0.2, -1] as [number, number, number], target: [0.2, 0.05, 0] as [number, number, number], fov: 50 };
    const subjects = [haru, npc];
    expect(foregroundHits(pose, 16 / 9, subjects, [{ x: 0.2, z: -0.5, r: 0.18, h: 0.08 }])).toBeGreaterThan(0);
    expect(foregroundHits(pose, 16 / 9, subjects, [{ x: 0.2, z: 0.6, r: 0.18, h: 0.08 }])).toBe(0);
    // Out of the frame to the side (behind the camera's shoulder) is not foreground either.
    expect(foregroundHits(pose, 16 / 9, subjects, [{ x: 2.5, z: -0.8, r: 0.18, h: 0.08 }])).toBe(0);
  });

  it('turn swings the camera round the pair at the same distance; the candidates start with the asked framing', () => {
    const haru = [0, 0, 0];
    const npc = [0.4, 0, 0];
    const flat = twoShotPoses(haru, npc, { aspect: 1.5, side: 1, back: 0 })[0]!;
    const swung = twoShotPoses(haru, npc, { aspect: 1.5, side: 1, back: 0, turn: 0.5 })[0]!;
    const r = (p: number[]): number => Math.hypot((p[0] ?? 0) - 0.2, (p[2] ?? 0) - 0);
    expect(r(swung.pos)).toBeCloseTo(r(flat.pos), 6);
    // Toward Haru's back: smaller x than the flat pose.
    expect(swung.pos[0]).toBeLessThan(flat.pos[0]);
    const all = twoShotCandidates(haru, npc, { aspect: 1.5, side: 1, back: 0 });
    expect(all[0]).toEqual(flat);
    expect(all.length).toBeGreaterThan(20);
  });

  it('by Ginko at the hatch some briefing two-shot keeps every pup nest out of the foreground', () => {
    const ginko = [DEN_HUB.ginko.x, 0, DEN_HUB.ginko.z];
    const haru = [DEN_HUB.ginko.x - 0.5, 0, DEN_HUB.ginko.z + 0.1];
    const poses = twoShotCandidates(haru, ginko, { aspect: 16 / 9, screenX: 0.27, side: 1, back: 0 });
    const subjects = [haru.map((v, i) => (i === 1 ? v + 0.04 : v)), ginko.map((v, i) => (i === 1 ? v + 0.04 : v))];
    // The asked framing (attempt 1's pose) has a nest in front; a clear one exists among the candidates.
    expect(Math.min(foregroundHits(poses[0]!, 16 / 9, subjects, TALK_CLUTTER), foregroundHits(poses[1]!, 16 / 9, subjects, TALK_CLUTTER))).toBeGreaterThan(0);
    expect(poses.some((p) => foregroundHits(p, 16 / 9, subjects, TALK_CLUTTER) === 0 && pairInFrame(p, 16 / 9, haru, ginko, 0.03, 0.49))).toBe(true);
  });

  it('screenOf puts the look point in the middle and the pair left of centre for screenX 0.3', () => {
    const haru = [0, 0, 0];
    const npc = [0.4, 0, 0];
    const pose = twoShotPoses(haru, npc, { aspect: 16 / 9 })[0]!;
    const c = screenOf(pose, 16 / 9, pose.target)!;
    expect(c.x).toBeCloseTo(0.5, 6);
    expect(c.y).toBeCloseTo(0.5, 6);
    const left = twoShotPoses(haru, npc, { aspect: 16 / 9, screenX: 0.3, side: 1, back: 0 })[0]!;
    expect(screenOf(left, 16 / 9, [0.2, 0.05, 0])!.x).toBeCloseTo(0.3, 2);
    expect(pairInFrame(left, 16 / 9, haru, npc, 0.03, 0.49)).toBe(true);
    expect(pairInFrame(left, 16 / 9, haru, npc, 0.03, 0.25)).toBe(false);
  });
  it('P2-148: the briefing two-shot by Ginko stays clear for Haru stop points within 0.1 m', () => {
    const ginko = [DEN_HUB.ginko.x, 0, DEN_HUB.ginko.z];
    const aspect = 16 / 9;
    const opts = { aspect, screenX: 0.27, side: 1, back: 0 };
    const pick = { aspect, band: [0.03, 0.49] as const, clutter: TALK_CLUTTER };
    const up = (q: readonly number[]): number[] => [q[0] ?? 0, (q[1] ?? 0) + 0.04, q[2] ?? 0];
    const at = (deg: number, r: number): number[] => [ginko[0]! - Math.cos((deg * Math.PI) / 180) * r, 0, ginko[2]! + Math.sin((deg * Math.PI) / 180) * r];
    // A denser disc than the chooser samples (rings of 12, turned off its own): every point within the slack.
    const disc = (h: readonly number[]): number[][] => {
      const out = [[...h]];
      for (const r of [0.033, 0.066, TWO_SHOT_SLACK]) for (let i = 0; i < 12; i++) out.push([(h[0] ?? 0) + Math.cos((i / 12) * Math.PI * 2 + 0.13) * r, 0, (h[2] ?? 0) + Math.sin((i / 12) * Math.PI * 2 + 0.13) * r]);
      return out;
    };
    // Stops on the walk from the hub spawn or Obaa Miso (west and south west of Ginko). den_hub_flow stopped at (2.127, -0.384) before P2-066 moved the east room 1.8 m east,
    // where the old first-clear rule had one clear pose and none 2 cm away: stable there (same framing from any stop nearby).
    const approach: number[][] = [[DEN_HUB.ginko.x - 0.423, 0, -0.384]];
    for (let deg = -90; deg <= 10; deg += 10) for (const r of [0.35, 0.45, 0.55]) approach.push(at(deg, r));
    for (const h of approach) {
      const c = chooseTwoShot(h, ginko, opts, pick)!;
      expect(c.stable, `stop ${h}`).toBe(true);
      const param = twoShotParams(opts)[c.index]!;
      for (const q of disc(h)) {
        // The same camera with Haru shuffled to q, and the same framing chosen from q: both clear, both rats framed.
        for (const pose of [c.pose, twoShotPose(q, ginko, param)]) {
          expect(foregroundHits(pose, aspect, [up(q), up(ginko)], TALK_CLUTTER), `stop ${h} shuffled to ${q}`).toBe(0);
          expect(pairInFrame(pose, aspect, q, ginko, 0.03, 0.49), `stop ${h} shuffled to ${q}`).toBe(true);
        }
        expect(chooseTwoShot(q, ginko, opts, pick)!.clutter).toBe(0);
      }
    }
    // From the north west (Tetsu's side, past a pup's nest) the camera chosen stays clear while Haru shuffles 0.1 m (stops
    // whose 0.1 m disc reaches onto a nest are left out: there the nest is in front of him by definition).
    let northWest = 0;
    for (let deg = 20; deg <= 90; deg += 10) {
      for (const r of [0.4, 0.47]) {
        const h = at(deg, r);
        if (TALK_CLUTTER.some((k) => Math.hypot(k.x - h[0]!, k.z - h[2]!) < k.r + TWO_SHOT_SLACK + 0.03)) continue;
        northWest++;
        const c = chooseTwoShot(h, ginko, opts, pick)!;
        expect(c.robust, `stop ${h}`).toBe(true);
        for (const q of disc(h)) {
          expect(foregroundHits(c.pose, aspect, [up(q), up(ginko)], TALK_CLUTTER), `stop ${h} shuffled to ${q}`).toBe(0);
          expect(pairInFrame(c.pose, aspect, q, ginko, 0.03, 0.49), `stop ${h} shuffled to ${q}`).toBe(true);
        }
      }
    }
    expect(northWest).toBeGreaterThanOrEqual(5);
  });

  it('P2-148: a pose the world blocks is skipped; with nothing clear the least cluttered one is kept', () => {
    const ginko = [DEN_HUB.ginko.x, 0, DEN_HUB.ginko.z];
    const haru = [DEN_HUB.ginko.x - 0.423, 0, -0.384];
    const aspect = 16 / 9;
    const opts = { aspect, screenX: 0.27, side: 1, back: 0 };
    const free = chooseTwoShot(haru, ginko, opts, { aspect, band: [0.03, 0.49], clutter: TALK_CLUTTER })!;
    const blocked = chooseTwoShot(haru, ginko, opts, { aspect, band: [0.03, 0.49], clutter: TALK_CLUTTER, blocked: (p) => p === undefined || JSON.stringify(p) === JSON.stringify(free.pose) })!;
    expect(blocked.index).not.toBe(free.index);
    expect(blocked.stable).toBe(true);
    // A nest right between every camera and the pair: no clear pose, the least cluttered one comes back flagged.
    const walls = [0.3, 0.6, 0.9, 1.2].flatMap((r) => Array.from({ length: 16 }, (_, i) => ({ x: DEN_HUB.ginko.x - 0.21 + Math.cos((i / 16) * Math.PI * 2) * r, z: -0.35 + Math.sin((i / 16) * Math.PI * 2) * r, r: 0.12, h: 0.3 })));
    const crowded = chooseTwoShot(haru, ginko, opts, { aspect, band: [0.03, 0.49], clutter: walls })!;
    expect(crowded.clutter).toBeGreaterThan(0);
    expect(crowded.robust).toBe(false);
    expect(crowded.stable).toBe(false);
    expect(slackPoints(haru)).toHaveLength(37);
  });
});

describe('menu shots for the shop and the wardrobe (P2-027)', () => {
  const feet = [-2.55, 0, -0.35] as const;
  it('turns Haru away from the wardrobe and frames him from the front, left of the card on a wide screen', () => {
    const yaw = faceAwayFrom(feet, [-2.85, -0.35]);
    expect(yaw).toBeCloseTo(Math.PI / 2, 6);
    const shots = menuShots(feet, yaw, { aspect: 16 / 9, screenX: 0.27 }, WARDROBE_SHOT);
    expect(shots).toHaveLength(WARDROBE_SHOT.dists.length * WARDROBE_SHOT.swings.length);
    for (const p of shots) {
      // In front of his nose (within 60 degrees), at the asked distance, looking down a little.
      const dx = p.pos[0] - feet[0];
      const dz = p.pos[2] - feet[2];
      const d = Math.hypot(dx, dz);
      expect((dx * Math.sin(yaw) + dz * Math.cos(yaw)) / d).toBeGreaterThan(0.5);
      expect(WARDROBE_SHOT.dists.some((k) => Math.abs(k - d) < 1e-9)).toBe(true);
      const head = screenOf(p, 16 / 9, [feet[0], WARDROBE_SHOT.lookUp, feet[2]]);
      expect(head?.x).toBeCloseTo(0.27, 1);
      expect(head?.y).toBeCloseTo(0.5, 1);
    }
  });
  it('puts Haru above the card on a tall screen and over his shoulder at the shop', () => {
    const tall = menuShots(feet, 0, { aspect: 390 / 800, screenY: 0.24 }, WARDROBE_SHOT)[0]!;
    const s = screenOf(tall, 390 / 800, [feet[0], WARDROBE_SHOT.lookUp, feet[2]]);
    expect(s?.x).toBeCloseTo(0.5, 2);
    expect(s?.y).toBeLessThan(0.3);
    const shop = menuShots(feet, 0, { aspect: 16 / 9, screenX: 0.27 }, SHOP_SHOT)[0]!;
    // Behind him (his back to the camera), higher than the wardrobe view.
    expect(shop.pos[2] - feet[2]).toBeLessThan(0);
    expect(shop.pos[1]).toBeGreaterThan(WARDROBE_SHOT.height);
  });
});
