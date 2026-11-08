import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { BOSS_CAM, fitBossView, solveBossOrbit, type BossOrbitQuery } from '../player/bossCam';
import { SHIRO_FRAME, shiroFrame, type ShiroFrameIn } from './shiroFrame';

const base = (o: Partial<ShiroFrameIn> = {}): ShiroFrameIn => ({ feet: [13, 0, 13], yaw: 0, act: 'idle', phase: 'hold', aim: null, tetsu: null, letter: null, ...o });
const haru: Vec3Tuple = [5, 0, 7];
const ids = (o: Partial<ShiroFrameIn>, h: Vec3Tuple = haru): string[] => shiroFrame(h, base(o)).subjects.map((s) => s.id);

describe('what the boss camera frames in Shiro fight', () => {
  it('Shiro is a must in every state, not only in a tell', () => {
    const f = shiroFrame(haru, base());
    expect(f.subjects.filter((s) => s.must).map((s) => s.id)).toEqual(['shiro', 'shiro_head', 'shiro_tail', 'haru_tail']);
    expect(f.danger).not.toBeNull();
  });

  it('his body and head have the HUD keep out, his tail does not', () => {
    expect(shiroFrame(haru, base()).subjects.filter((s) => s.hud).map((s) => s.id)).toEqual(['shiro', 'shiro_head']);
  });

  it('the raised paw is framed and kept off the HUD only in the swipe\'s tell', () => {
    const paw = (o: Partial<ShiroFrameIn>) => shiroFrame(haru, base(o)).subjects.find((s) => s.id === 'shiro_paw');
    expect(paw({ act: 'swipe', phase: 'strike', actT: 1.2 })).toBeUndefined();
    expect(paw({ act: 'swipe', phase: 'tell', actT: 0 })).toBeUndefined();
    // Up with the drawn paw: no jump in the fit at the start of the tell.
    expect(paw({ act: 'swipe', phase: 'tell', actT: 0.05 })?.y).toBeLessThan(0.3);
    expect(paw({ act: 'pounce', phase: 'tell', aim: [12, 0, 12] })).toBeUndefined();
    const p = paw({ act: 'swipe', phase: 'tell', yaw: 0 });
    expect(p?.hud).toBe(true);
    expect(p?.must).toBeFalsy(); // the letter's lane and the arc stay the musts of a crowded frame
    // Yaw 0: his right is -x.
    expect(p?.x).toBeCloseTo(13 - SHIRO_FRAME.tellPawRight, 5);
    expect(p?.y).toBeCloseTo(SHIRO_FRAME.tellPawY, 5);
  });

  it('the ring from the tell through the strike, not in recovery', () => {
    const aim: Vec3Tuple = [12, 0, 12];
    expect(ids({ act: 'pounce', phase: 'tell', aim })).toContain('shiro_ring');
    expect(ids({ act: 'pounce', phase: 'strike', aim })).toContain('shiro_ring');
    expect(ids({ act: 'pounce', phase: 'recover', aim })).not.toContain('shiro_ring');
  });

  it('the arc through the tell and the strike', () => {
    expect(ids({ act: 'swipe', phase: 'tell' })).toContain('shiro_arc');
    expect(ids({ act: 'swipe', phase: 'recover' })).not.toContain('shiro_arc');
  });

  it('Tetsu within 6 m of Haru or of Shiro, and not past that', () => {
    const tetsu: Vec3Tuple = [13, 0, 14];
    expect(ids({ tetsu })).toContain('tetsu');
    expect(ids({ tetsu, feet: [3, 0, 3] }, [1, 0, 1])).not.toContain('tetsu');
    expect(ids({ tetsu, feet: [3, 0, 3] }, [13, 0, 9])).toContain('tetsu');
    expect(SHIRO_FRAME.tetsuRange).toBe(6);
  });

  it('each of the letter points is a must while it creaks and falls', () => {
    const letter: Vec3Tuple[] = [[17, 5, 7], [13, 0, 5]];
    const f = shiroFrame(haru, base({ letter }));
    expect(f.subjects.filter((s) => s.id.startsWith('letter_') && s.must)).toHaveLength(2);
    expect(f.cut).toBe(true);
    expect(f.farArms).toEqual(SHIRO_FRAME.letterArms);
    expect(shiroFrame(haru, base()).cut).toBeUndefined();
  });

  it('a far Shiro fits a low view with Haru before the lens: the plain camera frames both', () => {
    const f = shiroFrame([5, 0, 7], base({ feet: [15, 0, 7] }));
    const tanV = Math.tan((62 * Math.PI) / 360);
    const fit = fitBossView({ x: 3.6, y: 0.9, z: 7 }, -Math.PI / 2, -0.4, [{ id: 'haru', x: 5, y: 0.05, z: 7, r: 0.1, w: 1, must: true }, ...f.subjects], tanV * (16 / 9), tanV);
    expect(Math.max(...fit.out)).toBe(0);
  });
});

describe('the optional fields of a boss frame', () => {
  const query = (o: Partial<BossOrbitQuery> = {}): BossOrbitQuery => ({
    feet: { x: 0, y: 0, z: 0 },
    pivotH: 0.08,
    leans: [{ x: 0, z: 0, cost: 0 }],
    subjects: [{ id: 'far', x: 6, y: 0, z: 0, r: 0.2, w: 1, must: true }, { id: 'side', x: -3, y: 0, z: 2.5, r: 0.1, w: 1, must: true }],
    yaw: 0,
    plan: null,
    fov: 62,
    aspect: 16 / 9,
    lookUp: 0.1,
    clear: (_p, _y, _e, max) => max,
    ...o,
  });

  it('a frame without them solves as it always did: Gonzo stays the same', () => {
    expect(solveBossOrbit(query({ farArms: undefined, avoid: undefined }))).toEqual(solveBossOrbit(query()));
    expect(solveBossOrbit(query({ farArms: BOSS_CAM.farArms }))).toEqual(solveBossOrbit(query()));
  });

  it('far arms reach what the short ones cannot', () => {
    const near = solveBossOrbit(query());
    const far = solveBossOrbit(query({ farArms: SHIRO_FRAME.letterArms }));
    expect(far.arm).toBeGreaterThan(near.arm);
    expect(far.loss).toBeLessThanOrEqual(near.loss);
  });

  it('a plan keeps its camera out of the avoid box when another view frames as well', () => {
    const subjects = [{ id: 'a', x: 0, y: 0, z: 0.5, r: 0.1, w: 1 }];
    const free = solveBossOrbit(query({ subjects, yaw: Math.PI / 2 }));
    const camX = -Math.sin(free.yaw) * free.arm * Math.cos(free.elev);
    const box = camX < 0 ? { x0: -9, x1: -0.05, z0: -9, z1: 9 } : { x0: 0.05, x1: 9, z0: -9, z1: 9 };
    const p = solveBossOrbit(query({ subjects, yaw: Math.PI / 2, avoid: box }));
    const x = -Math.sin(p.yaw) * p.arm * Math.cos(p.elev);
    expect(x > box.x0 && x < box.x1).toBe(false);
  });
});
