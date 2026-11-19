import { describe, expect, it } from 'vitest';
import intro from '../data/cutscenes/CH1_intro.json';
import ending from '../data/cutscenes/CH1_end.json';
import ending2 from '../data/cutscenes/CH2_end.json';
import testCut from '../data/cutscenes/TEST_cut.json';
import ending4 from '../data/cutscenes/CH4_end.json';
import { estimateSpeechSeconds } from '../audio/blip';
import { LINE_GAP_SEC, type DialogueLine } from './dialogue';
import { buildTimeline, CUT, cutLineSeconds, defaultMove, ease, evalPose, fadeAt, panAt, panTransform, parseCutscene, railAt, railU, safePose, shotAt, SkipHold, validateCutscene, withoutEndCards, type CutsceneDef } from './cutscene';

const line = (id: string, text: string, extra: Partial<DialogueLine> = {}): DialogueLine => ({ id, speaker: 'ginko', text, ...extra });

const def = (shots: CutsceneDef['shots']): CutsceneDef => ({ id: 'X', shots });

describe('cutscene timeline (P2-032)', () => {
  it('a shot lasts its duration, or longer when its lines need it', () => {
    const lines: Record<string, DialogueLine[]> = {
      a: [],
      b: [line('b1', 'Short.', { duration: 1 }), line('b2', 'Also short.', { duration: 2 })],
      c: [line('c1', 'One.', { duration: 1 })],
    };
    const tl = buildTimeline(def([{ id: 'a', duration: 4, place: { anchor: 'x' } }, { id: 'b', duration: 2, place: { anchor: 'x' } }, { id: 'c', duration: 9, place: { anchor: 'x' } }]), (s) => lines[s.id] ?? []);
    const [a, b, c] = tl.shots;
    expect(a).toMatchObject({ start: 0, end: 4 });
    // b: delay 0.5, line 1 s, gap, line 2 s, tail 0.4 = 4.25 s (more than its 2 s)
    expect(b?.start).toBe(4);
    expect((b?.end ?? 0) - 4).toBeCloseTo(CUT.lineDelay + 1 + LINE_GAP_SEC + 2 + CUT.tail);
    expect(b?.lines.map((l) => l.id)).toEqual(['b1', 'b2']);
    expect(b?.lines[0]?.start).toBeCloseTo(4 + CUT.lineDelay);
    expect(b?.lines[1]?.start).toBeCloseTo(4 + CUT.lineDelay + 1 + LINE_GAP_SEC);
    // c keeps its own 9 s: the line fits.
    expect((c?.end ?? 0) - (c?.start ?? 0)).toBe(9);
    expect(tl.total).toBeCloseTo(c?.end ?? 0);
  });

  it('line time is the voice length when known, else the duration, else the text estimate', () => {
    const text = 'The rain is coming in through the grate again tonight.';
    expect(cutLineSeconds(line('v', text, { voice: 'vo_v' }), (v) => (v === 'vo_v' ? 3.2 : null))).toBeCloseTo(3.45);
    expect(cutLineSeconds(line('d', text, { voice: 'vo_none', duration: 2.5 }), () => null)).toBe(2.5);
    expect(cutLineSeconds(line('e', text))).toBeCloseTo(estimateSpeechSeconds(text));
    // And the timeline follows it.
    const tl = buildTimeline(def([{ id: 's', place: { anchor: 'x' } }]), () => [line('v', text, { voice: 'vo_v' })], () => 6);
    expect(tl.shots[0]?.lines[0]?.seconds).toBeCloseTo(6.25);
    expect(tl.total).toBeCloseTo(CUT.lineDelay + 6.25 + CUT.tail);
  });

  it('shots with nothing set get the default length; a card shot plans the card time', () => {
    const tl = buildTimeline(def([{ id: 'a', place: { anchor: 'x' } }, { id: 'k', card: { chapter: 1 } }]), () => []);
    expect(tl.shots[0]?.end).toBe(CUT.defaultShot);
    expect(tl.shots[1]).toMatchObject({ card: { chapter: 1, kind: 'start' } });
    expect((tl.shots[1]?.end ?? 0) - (tl.shots[1]?.start ?? 0)).toBeCloseTo(CUT.card);
  });

  it('shotAt finds the shot and the progress through it; fadeAt fades in and out', () => {
    const tl = buildTimeline(def([{ id: 'a', duration: 2, place: { anchor: 'x' } }, { id: 'b', duration: 4, place: { anchor: 'x' } }]), () => []);
    expect(shotAt(tl, 1)).toEqual({ index: 0, u: 0.5 });
    expect(shotAt(tl, 3)).toEqual({ index: 1, u: 0.25 });
    expect(shotAt(tl, 99)).toEqual({ index: 1, u: 1 });
    expect(fadeAt(tl, 0)).toBe(1);
    expect(fadeAt(tl, 3)).toBe(0);
    expect(fadeAt(tl, 6)).toBe(1);
  });
});

describe('cutscene files', () => {
  it('CH1_intro, CH1_end and TEST_cut parse and validate; the intro card lands after its last shot', () => {
    for (const raw of [intro, ending, testCut]) {
      const d = parseCutscene(raw);
      expect(d).not.toBeNull();
      expect(validateCutscene(d as CutsceneDef)).toEqual([]);
    }
    const d = parseCutscene(intro) as CutsceneDef;
    expect(d.shots[0]?.place?.region).toBe('shotengai');
    expect(d.shots.at(-1)?.card).toEqual({ chapter: 1, kind: 'start' });
    expect(d.shots.at(-2)?.id).toBe('CH1_intro_s8');
  });
  it('P5-034: CH4_end validates (a camera point is [x, y, z]; an anchor name in `at` is refused) and leaves its cards for after the results', () => {
    const d = parseCutscene(ending4) as CutsceneDef;
    expect(validateCutscene(d)).toEqual([]);
    expect(d.music).toBe('mus_ch4_finale_sting');
    const { def: cut, cards } = withoutEndCards(d);
    expect(cards).toEqual([{ chapter: 4, kind: 'complete' }, { chapter: 5, kind: 'start' }]);
    expect(cut.shots.map((s) => s.id)).toEqual(['CH4_end_s1', 'CH4_end_s2', 'CH4_end_s3', 'CH4_end_s4', 'CH4_end_s5', 'CH4_end_s6', 'CH4_end_s7']);
    // Every shot's camera runs between two arena anchors (dist 0) or two world points (P7-191: s1, s2, s5, s6, s7 restaged
    // nearer the pair) and aims at a world point.
    for (const s of cut.shots) for (const p of [s.camera?.from, s.camera?.to]) expect(((p?.anchor && p.dist === 0) || (Array.isArray(p?.at) && p.at.length === 3)) && Array.isArray(p?.look?.at), s.id).toBeTruthy();
    const bad = { ...d, shots: [{ id: 'x_s1', camera: { from: { at: 'cut_cam_s2_from' as unknown as [number, number, number] } } }] } as CutsceneDef;
    expect(validateCutscene(bad).some((m) => m.includes('camera from.at needs a point'))).toBe(true);
  });
  it('P4-093: the M10 finale leaves its two chapter cards for after the results', () => {
    const d = parseCutscene(ending) as CutsceneDef;
    expect(d.cardsAfterResults).toBe(true);
    const { def: cut, cards } = withoutEndCards(d);
    expect(cards).toEqual([{ chapter: 1, kind: 'complete' }, { chapter: 2, kind: 'start' }]);
    expect(cut.shots.at(-1)?.id).toBe('CH1_end_s8');
    expect(cut.shots.some((s) => s.card)).toBe(false);
    expect(d.shots.at(-1)?.card).toEqual({ chapter: 2, kind: 'start' }); // the parsed file is not changed
    // A cutscene with no trailing card comes back as it is.
    const plain = parseCutscene(testCut) as CutsceneDef;
    expect(withoutEndCards(plain).def).toBe(plain);
    expect(withoutEndCards(plain).cards).toEqual([]);
  });
  it('P4-094: the M20 finale leaves its two chapter cards for after the results too', () => {
    const d = parseCutscene(ending2) as CutsceneDef;
    expect(d.cardsAfterResults).toBe(true);
    const { def: cut, cards } = withoutEndCards(d);
    expect(cards).toEqual([{ chapter: 2, kind: 'complete' }, { chapter: 3, kind: 'start' }]);
    expect(cut.shots.at(-1)?.id).toBe('CH2_end_s7');
    expect(cut.shots.some((s) => s.card)).toBe(false);
  });
  it('TEST_cut has three camera shots in the den with lines', () => {
    const d = parseCutscene(testCut) as CutsceneDef;
    expect(d.shots.filter((s) => !s.card && !s.place?.image)).toHaveLength(3);
    expect(d.shots.every((s) => (s.place?.region ?? d.region) === 'den')).toBe(true);
    expect(d.shots.every((s) => !!s.dialogue)).toBe(true);
  });
  it('validate reports a walk without an anchor and an unknown action', () => {
    const bad = def([{ id: 's', place: { anchor: 'x' }, actors: [{ who: 'haru', do: 'walk' }, { who: 'haru', do: 'dance' as never }] }]);
    expect(validateCutscene(bad)).toHaveLength(2);
  });
});

describe('cutscene camera', () => {
  const anchors: Record<string, { pos: [number, number, number]; yaw: number }> = { a: { pos: [1, 0, 2], yaw: 0 }, b: { pos: [0, 0.4, 0], yaw: Math.PI / 2 } };
  const look = (n: string) => anchors[n] ?? null;
  it('places the camera round the anchor by angle, distance and height, aiming at it', () => {
    const p = evalPose({ anchor: 'a', dist: 1, height: 0.3, angle: 0 }, look);
    expect(p?.pos[0]).toBeCloseTo(1);
    expect(p?.pos[1]).toBeCloseTo(0.3);
    expect(p?.pos[2]).toBeCloseTo(3); // in front of an anchor facing +z
    expect(p?.target).toEqual([1, CUT.pose.lookHeight, 2]);
    const behind = evalPose({ anchor: 'b', dist: 1, height: 0.2, angle: 180 }, look);
    expect(behind?.pos[0]).toBeCloseTo(-1); // yaw 90 faces +x, behind is -x
    expect(behind?.pos[1]).toBeCloseTo(0.6);
    expect(evalPose({ anchor: 'nope' }, look)).toBeNull();
    expect(evalPose({ at: [0, 1, 0], look: { at: [0, 0, 1] } }, look)).toEqual({ pos: [0, 1, 0], target: [0, 0, 1], fov: CUT.pose.fov });
  });
  it('the rail eases between two poses; the default move pushes in', () => {
    const a = { pos: [0, 0, 0] as [number, number, number], target: [0, 0, 1] as [number, number, number], fov: 40 };
    const b = { pos: [2, 0, 0] as [number, number, number], target: [2, 0, 1] as [number, number, number], fov: 60 };
    expect(railAt(a, b, 0.5, 'linear').pos[0]).toBeCloseTo(1);
    expect(railAt(a, b, 0.25, 'inOut').pos[0]).toBeLessThan(0.5);
    expect(railAt(a, b, 1).fov).toBe(60);
    expect(ease('in', 0.5)).toBeCloseTo(0.25);
    expect(ease('out', 0.5)).toBeCloseTo(0.75);
    const m = defaultMove('a');
    const from = evalPose(m.from, look);
    const to = evalPose(m.to ?? m.from, look);
    expect(Math.hypot((to?.pos[0] ?? 0) - 1, (to?.pos[2] ?? 0) - 2)).toBeLessThan(Math.hypot((from?.pos[0] ?? 0) - 1, (from?.pos[2] ?? 0) - 2));
  });
  it('safePose keeps a clear pose, pulls a blocked one in, and goes above when that fails', () => {
    const p = { pos: [0, 0.2, 1] as [number, number, number], target: [0, 0.05, 0] as [number, number, number], fov: 50 };
    expect(safePose(p, () => ({ inside: false, lineBlocked: false, hit: null })).fallback).toBe('none');
    // A wall 0.6 m out along the line: the camera comes in to 0.54 m.
    const wall = (pos: [number, number, number]) => {
      const d = Math.hypot(pos[0], pos[1] - 0.05, pos[2]);
      return d > 0.6 && pos[1] < 0.5 ? { inside: false, lineBlocked: true, hit: 0.6 } : { inside: false, lineBlocked: false, hit: null };
    };
    const pulled = safePose(p, wall);
    expect(pulled.fallback).toBe('pulled');
    expect(Math.hypot(pulled.pose.pos[0], pulled.pose.pos[1] - 0.05, pulled.pose.pos[2])).toBeCloseTo(0.54);
    // Blocked everywhere low: above the target.
    const low = (pos: [number, number, number]) => (pos[1] < 0.5 ? { inside: true, lineBlocked: true, hit: 0.1 } : { inside: false, lineBlocked: false, hit: null });
    const up = safePose(p, low);
    expect(up.fallback).toBe('above');
    expect(up.pose.pos[1]).toBeCloseTo(0.8);
    expect(safePose(p, () => ({ inside: true, lineBlocked: true, hit: 0.1 })).fallback).toBe('failed');
  });
});

describe('painted still pan', () => {
  it('pans the view centre and zoom over the shot', () => {
    const p = panAt({ from: [0.2, 0.5, 1.1], to: [0.8, 0.5, 1.3] }, 0.5);
    expect(p[0]).toBeCloseTo(0.5);
    expect(p[2]).toBeCloseTo(1.2);
    expect(panAt(undefined, 0)[0]).toBeLessThan(panAt(undefined, 1)[0]);
  });
  it('the transform never shows past the image edge', () => {
    expect(panTransform(0.5, 0.5, 1.2)).toBe('scale(1.2000) translate(0.000%, 0.000%)');
    // cx 0 at zoom 2: moved right by half of the 50 % overflow (25 % of the box before the scale = the full left overflow after it).
    expect(panTransform(0, 0.5, 2)).toBe('scale(2.0000) translate(25.000%, 0.000%)');
    expect(panTransform(-3, 9, 0.5)).toBe('scale(1.0000) translate(0.000%, 0.000%)');
  });
});

describe('skip by holding confirm', () => {
  it('skips after one second of holding, resets on release, ignores a press held from before', () => {
    const h = new SkipHold(1);
    expect(h.update(true, 0.5)).toBe(false); // held since before the cutscene: not armed
    expect(h.update(true, 0.6)).toBe(false);
    expect(h.progress).toBe(0);
    h.update(false, 0.016);
    expect(h.update(true, 0.5)).toBe(false);
    expect(h.progress).toBeCloseTo(0.5);
    h.update(false, 0.016); // let go: starts over
    expect(h.progress).toBe(0);
    expect(h.update(true, 0.6)).toBe(false);
    expect(h.update(true, 0.5)).toBe(true);
    expect(h.done).toBe(true);
    expect(h.update(true, 1)).toBe(false); // only once
  });
});

describe('camera hold (P7-359)', () => {
  it('railU holds at 0 for the hold, then runs 0 to 1 over the rest of the shot', () => {
    expect(railU(1, 5.4, 0)).toBeCloseTo(1 / 5.4);
    expect(railU(0, 5.4, 3)).toBe(0);
    expect(railU(2.9, 5.4, 3)).toBe(0);
    expect(railU(4.2, 5.4, 3)).toBeCloseTo(0.5);
    expect(railU(5.4, 5.4, 3)).toBe(1);
    expect(railU(9, 5.4, 3)).toBe(1);
    expect(railU(1, 0, 3)).toBe(1);
  });

  it('validates a hold only on a rail and shorter than the shot', () => {
    const base = (camera: Record<string, unknown>): CutsceneDef =>
      ({ id: 'T', shots: [{ id: 'T_s1', duration: 4, place: { region: 'den', anchor: 'hatch' }, camera }] }) as unknown as CutsceneDef;
    const pose = { at: [0, 0.1, 0], look: { at: [1, 0.1, 0] }, fov: 40 };
    expect(validateCutscene(base({ from: pose, to: pose, hold: 2 })).filter((p) => p.includes('hold'))).toEqual([]);
    expect(validateCutscene(base({ from: pose, hold: 2 })).some((p) => p.includes('hold'))).toBe(true);
    expect(validateCutscene(base({ from: pose, to: pose, hold: 4 })).some((p) => p.includes('hold'))).toBe(true);
  });
});
