import type { Vec3Tuple } from '../../core/events';
import type { BossFrameIn, BossSubject } from '../player/bossCam';
import { SHIRO_BOSS } from './shiroTuning';

/**
 * P6-033 what the boss camera frames in Shiro's fight (`BossHost.cameraFrame`, the rig and `bossCam.ts` are Gonzo's). Pure, from sim state only: no bone, nothing drawn, so
 * the camera (which a player's stick is relative to) stays the same on a replay.
 *
 *   Shiro: always a must, not only in a tell (the roof is 20 m across, and an unseen 0.8 s tell is the fight's one unfair thing). Body, head and tail are three subjects: the head
 *     is what the boss bar cut and the tail what the frame's edge cut. Body and head keep off the HUD panels.
 *   The ring and the swipe's arc: a must from the tell's first step to the end of the strike.
 *   Tetsu: while he is within `tetsuRange` m of Haru or of Shiro.
 *   The letter: its lane's corners and the panel from the creak to the landing (`ShiroArena.letterFrame`). A 2 s tell too big for any short arm: the creak cuts to the wide plan on
 *     purpose, that plan holds to the landing, and the arm comes back in by itself after it.
 */
export const SHIRO_FRAME = {
  /** His body's sphere: over the feet, ahead of them, its radius (m). */
  bodyY: 0.14,
  bodyAhead: 0.02,
  bodyR: 0.27,
  /** His tail, behind him: near the lens it was the first thing the frame cut. */
  tailBack: 0.42,
  tailY: 0.12,
  tailR: 0.13,
  /** His head's sphere (HUD panels keep off it). P6-067: re-measured on the new body and kept: it holds the skull (0.32 up, 0.19 ahead), the ears (0.09 over it) and the muzzle. */
  headY: 0.3,
  headAhead: 0.24,
  headR: 0.14,
  /** P6-067 the swipe's tell: the raised paw over his right shoulder as drawn (his reared head is inside the body's sphere). */
  tellPawY: 0.5,
  tellPawAhead: -0.1,
  tellPawRight: 0.14,
  tellPawR: 0.11,
  /** Where the paw starts, at the shoulder, and how long it takes to go up and to come down in the strike (s): the subjects move as the drawn paw does, so the fit never jumps. */
  tellPawFrom: [0.1, 0.2, 0.04] as readonly [number, number, number],
  tellRise: 0.24,
  tellFall: 0.15,
  /** The ring at its widest (it tightens over the tell). */
  ringR: SHIRO_BOSS.pounce.ring * 1.5,
  /** The arc's sphere, this far ahead of his feet. */
  arcAhead: SHIRO_BOSS.swipe.reach * 0.55,
  arcR: SHIRO_BOSS.swipe.reach * 0.6,
  /** Tetsu: framed within this of the action (m). */
  tetsuRange: 6,
  tetsuY: 0.06,
  tetsuR: 0.1,
  /** Each point of the letter and its lane, and the far arms that fit a 4 m lane with the rat at its edge (m). */
  letterR: 0.1,
  letterArms: [3.2, 4.0, 5.0] as readonly number[],
  /** The rig's lift moves at most this (rad/s). */
  liftRate: 3,
  /** Haru's centre stays over this (NDC, down): a far Shiro keeps him low, and a line's box comes up there. */
  haruLow: 0.6,
  /** The rat with his tail any way round him (Haru's own subject is his body): the frame's edge and a low view cut the tail. */
  haruTailR: 0.24,
} as const;

/** Shiro's move as the camera reads it. */
export interface ShiroFrameIn {
  feet: Vec3Tuple;
  yaw: number;
  act: string;
  phase: string;
  /** Seconds into the act (the swipe's tell and strike run on one clock). Absent: the paw is taken as fully up. */
  actT?: number;
  /** The ring's centre, or null. */
  aim: Vec3Tuple | null;
  /** Tetsu's feet, or null when he is not on the roof. */
  tetsu: Vec3Tuple | null;
  /** The letter's points while it creaks and falls, or null. */
  letter: readonly Vec3Tuple[] | null;
  /** Where a plan's camera does not go. */
  avoid?: { x0: number; x1: number; z0: number; z1: number };
}

const ease = (t: number): number => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

export function shiroFrame(haru: Vec3Tuple, s: ShiroFrameIn): BossFrameIn {
  const F = SHIRO_FRAME;
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  /** A point `ahead` m before his feet, `right` m to his right, `y` up. */
  const at = (ahead: number, y: number, right = 0): { x: number; y: number; z: number } => ({ x: s.feet[0] + sin * ahead - cos * right, y: s.feet[1] + y, z: s.feet[2] + cos * ahead + sin * right });
  const body = at(F.bodyAhead, F.bodyY);
  // P6-067: 0 at rest, 1 with the paw up. It follows the drawn paw, up over the tell's first keys and down in the strike.
  const T = s.actT ?? F.tellRise;
  const reared = s.act === 'swipe' && (s.phase === 'tell' || s.phase === 'strike') ? ease(T / F.tellRise) * (1 - ease((T - SHIRO_BOSS.swipe.tell) / F.tellFall)) : 0;
  const mix = (a: number, b: number): number => a + (b - a) * reared;
  const subjects: BossSubject[] = [
    { id: 'shiro', ...body, r: F.bodyR, w: 3, must: true, hud: true },
    { id: 'shiro_head', ...at(F.headAhead, F.headY), r: F.headR, w: 1, must: true, hud: true },
    { id: 'shiro_tail', ...at(-F.tailBack, F.tailY), r: F.tailR, w: 1, must: true },
  ];
  // P6-067 the raised paw in the swipe's tell: the boss bar sat on it (one frame in p2 6.5 s on the new body).
  if (reared > 0) subjects.push({ id: 'shiro_paw', ...at(mix(F.tellPawFrom[0], F.tellPawAhead), mix(F.tellPawFrom[1], F.tellPawY), mix(F.tellPawFrom[2], F.tellPawRight)), r: F.tellPawR, w: 1, hud: true });
  const live = s.phase === 'tell' || s.phase === 'strike';
  if (s.act === 'pounce' && live && s.aim) subjects.push({ id: 'shiro_ring', x: s.aim[0], y: s.aim[1] + 0.02, z: s.aim[2], r: F.ringR, w: 2, must: true });
  if (s.act === 'swipe' && live) subjects.push({ id: 'shiro_arc', ...at(F.arcAhead, 0.04), r: F.arcR, w: 1, must: true });
  if (s.tetsu && Math.min(flat(s.tetsu, haru), flat(s.tetsu, s.feet)) <= F.tetsuRange) subjects.push({ id: 'tetsu', x: s.tetsu[0], y: s.tetsu[1] + F.tetsuY, z: s.tetsu[2], r: F.tetsuR, w: 1 });
  subjects.push({ id: 'haru_tail', x: haru[0], y: haru[1] + 0.03, z: haru[2], r: F.haruTailR, w: 1, must: true });
  if (s.letter) s.letter.forEach((p, i) => subjects.push({ id: `letter_${i}`, x: p[0], y: p[1], z: p[2], r: F.letterR, w: 1, must: true }));
  return { subjects, danger: body, haruLow: F.haruLow, liftRate: F.liftRate, ...(s.avoid ? { avoid: s.avoid } : {}), ...(s.letter ? { farArms: F.letterArms, cut: true } : {}) };
}
