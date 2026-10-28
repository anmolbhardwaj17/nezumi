import type { Vec3Tuple } from '../../core/events';
import { pairInFrame, screenOf, twoShotParams, twoShotPose, type ShotPose } from '../../hub/denHubLogic';

/**
 * P4-084: the talk two-shot of a mission talk objective (the end talks of M01, M02, M04, M16). The follow camera sits behind
 * Haru, so whoever he faces at the end of a job is hidden by his body or off frame. While a talk objective's line plays and
 * its speaker stands near (a `MissionDef.cast` rat), the camera cuts to a two-shot from the den hub's candidates
 * (`chooseTalkShot` over `twoShotParams`): Haru and the speaker side by side at about the same distance, both whole under
 * the objective card and over the subtitle box. Haru's own lines keep the shot of the last speaker. A line that starts while
 * Haru still walks, or before its speaker stands (a region load), is framed a few steps later. It lets go when the talk
 * objective ends, when Haru walks `walkOff` m (framed again once he stands), and at once when something else owns the
 * camera: a cutscene (left to it, never released under it), the hide peek or the fight framing.
 */
export const TALK_SHOT = {
  /** The speaker within this (m) of Haru's feet, else the follow camera stays. */
  reach: 3,
  /** Haru walks this far (m) from where the shot was cut: back to the follow camera. */
  walkOff: 0.25,
  /**
   * A line that starts while Haru still walks (the talk starts as he reaches the spot) is framed once he has stood still
   * (feet moved under `stillStep` m a step) for `stillSteps` steps, while the talk lasts.
   */
  stillStep: 0.004,
  stillSteps: 15,
  /**
   * A speaker not standing yet when the line starts (the talk starts on the step Haru arrives from a region load, the cast
   * stands a step later) is looked for again every step for this many steps.
   */
  findSteps: 90,
  /** Both rats inside this screen band (0..1 from the left), and from the top (under the card, over the subtitle box). */
  band: [0.08, 0.92] as const,
  vband: [0.25, 0.76] as const,
  /** The two-shot's side distance grows with the pair's distance past `pair` m (a hub pair stands about 0.5 m apart). */
  side: 0.6,
  pair: 0.8,
  /** `chooseTalkShot`: the balance a candidate gives up per place later in the hub's order. */
  orderCost: 0.002,
} as const;

/** What the talk shot needs of the game (main.ts). */
export interface TalkShotHost {
  playerFeet(): Vec3Tuple | null;
  /** The nearest drawn actor that speaks as `speaker` (its feet), or null. */
  speakerFeet(speaker: string, from: Vec3Tuple): Vec3Tuple | null;
  aspect(): number;
  /** The camera pose is inside a wall or a wall stands between it and the pair. */
  blocked(pose: ShotPose): boolean;
  /** Cuts to `pose`, or back to the follow camera (null). */
  setCamera(pose: ShotPose | null): void;
  /** Who else holds the camera now: a cutscene, the hide peek, the fight framing; null when nobody. */
  busy(): 'cutscene' | 'hide' | 'fight' | null;
}

/** One line of a talk as the shot sees it. */
export interface TalkLine {
  /** A talk objective is current and this line belongs to its dialogue. */
  talk: boolean;
  speaker: string;
  /** The player's own rat ids (Haru, or young Tetsu in a flashback). */
  players: readonly string[];
  /** Off screen by design (handler, radio...): never framed. */
  offscreen?: unknown;
  line?: string | null;
}

/** Pure: whether a line asks for a new two-shot (a speaker other than the player, said in person in a talk objective). */
export function wantsTwoShot(l: TalkLine): boolean {
  return l.talk && !l.offscreen && !l.players.includes(l.speaker);
}

/** Pure: whether a cut shot should let go (the talk is over, Haru walked off, or someone else holds the camera). */
export function talkShotEnds(o: { talk: boolean; from: Vec3Tuple; feet: Vec3Tuple | null; busy: string | null }): boolean {
  if (!o.talk || o.busy !== null || !o.feet) return true;
  return Math.hypot(o.feet[0] - o.from[0], o.feet[2] - o.from[2]) > TALK_SHOT.walkOff;
}

/** The two-shot options for a pair (the side distance grows with the pair's distance). */
export function talkShotOpts(haru: Vec3Tuple, npc: Vec3Tuple, aspect: number): { aspect: number; side: number } {
  const d = Math.hypot(npc[0] - haru[0], npc[2] - haru[2]);
  return { aspect, side: TALK_SHOT.side * Math.max(1, d / TALK_SHOT.pair) };
}

/**
 * The talk two-shot pose: of the den hub's candidates (`twoShotParams`: swung round the pair, nearer, further, higher) the
 * ones with both rats whole in the band and the world open, the one where the two are most nearly the same distance from the
 * lens (neither a small figure behind the other), a little cost for each candidate later in the hub's order of preference.
 */
export function chooseTalkShot(haru: Vec3Tuple, npc: Vec3Tuple, aspect: number, blocked: (p: ShotPose) => boolean): { pose: ShotPose; index: number; balance: number } | null {
  const params = twoShotParams(talkShotOpts(haru, npc, aspect));
  let best: { pose: ShotPose; index: number; balance: number; score: number } | null = null;
  for (let i = 0; i < params.length; i++) {
    const pose = twoShotPose(haru, npc, params[i]!);
    if (!pairInFrame(pose, aspect, haru, npc, TALK_SHOT.band[0], TALK_SHOT.band[1], 0.11, TALK_SHOT.vband[0], TALK_SHOT.vband[1])) continue;
    const d = (q: Vec3Tuple): number => Math.hypot(q[0] - pose.pos[0], q[1] - pose.pos[1], q[2] - pose.pos[2]);
    const balance = Math.min(d(haru), d(npc)) / Math.max(d(haru), d(npc), 1e-6);
    const score = balance - TALK_SHOT.orderCost * i;
    if (best && score <= best.score) continue;
    if (blocked(pose)) continue;
    best = { pose, index: i, balance, score };
  }
  return best ? { pose: best.pose, index: best.index, balance: Math.round(best.balance * 1000) / 1000 } : null;
}

export interface TalkShotInfo {
  on: boolean;
  speaker: string | null;
  pose: ShotPose | null;
  /** Lines framed so far: line id, speaker framed, whether both rats were whole in the band when it was cut. */
  lines: Array<{ line: string | null; speaker: string; framed: string | null; inBand: boolean }>;
  /** Why the last line kept the follow camera (debug). */
  skipped: string | null;
  /** The cut: its candidate index in the hub's order, its balance (nearer over further rat distance), the pair's feet. */
  index?: number;
  balance?: number;
  at?: Vec3Tuple;
  from?: Vec3Tuple;
}

export class TalkShot {
  private cut: { pose: ShotPose; from: Vec3Tuple; speaker: string; at: Vec3Tuple; index: number; balance: number } | null = null;
  private readonly log: TalkShotInfo['lines'] = [];
  private skipped: string | null = null;
  /** A line waiting for Haru to stand still, and how long he has. */
  private pending: TalkLine | null = null;
  /** Steps left to look for a pending line's speaker, and the line. */
  private finding = 0;
  private findFor: TalkLine | null = null;
  private last: Vec3Tuple | null = null;
  private still = 0;

  constructor(private readonly host: TalkShotHost) {}

  /** A line starts: cut to the two-shot of its speaker (a new speaker only), or keep the shot for Haru's own line. */
  onLine(l: TalkLine): void {
    if (!l.talk) return;
    if (!wantsTwoShot(l)) {
      // Haru's own line (or an off screen voice): the shot of the last speaker stays.
      if (this.cut) this.log.push({ line: l.line ?? null, speaker: l.speaker, framed: this.cut.speaker, inBand: this.inBand(this.cut.pose, this.cut.at) });
      return;
    }
    if (this.host.busy() !== null) return void (this.skipped = `busy ${this.host.busy()}`);
    // Haru still walking: framed once he stands (`step`).
    if (this.still < TALK_SHOT.stillSteps) {
      this.pending = l;
      this.skipped = 'waiting for Haru to stand still';
      return;
    }
    this.pending = null;
    const feet = this.host.playerFeet();
    const at = feet ? this.host.speakerFeet(l.speaker, feet) : null;
    if (!feet || !at) {
      // Looked for again on the next steps (the cast stands a step after a region load).
      if (this.findFor !== l) {
        this.findFor = l;
        this.finding = TALK_SHOT.findSteps;
      }
      if (this.finding-- > 0) this.pending = l;
      return void (this.skipped = `no ${feet ? l.speaker : 'player'}`);
    }
    if (Math.hypot(at[0] - feet[0], at[2] - feet[2]) > TALK_SHOT.reach) return void (this.skipped = `${l.speaker} too far`);
    // The same speaker and Haru where the shot was cut: no new cut.
    if (this.cut && this.cut.speaker === l.speaker && Math.hypot(feet[0] - this.cut.from[0], feet[2] - this.cut.from[2]) < 0.05) {
      this.log.push({ line: l.line ?? null, speaker: l.speaker, framed: l.speaker, inBand: this.inBand(this.cut.pose, at) });
      return;
    }
    const aspect = this.host.aspect();
    const choice = chooseTalkShot(feet, at, aspect, (p) => this.host.blocked(p));
    if (!choice) return void (this.skipped = `no clear two-shot of ${l.speaker}`);
    this.skipped = null;
    this.cut = { pose: choice.pose, from: [...feet], speaker: l.speaker, at, index: choice.index, balance: choice.balance };
    this.host.setCamera(choice.pose);
    if (l.line !== null) this.log.push({ line: l.line ?? null, speaker: l.speaker, framed: l.speaker, inBand: this.inBand(choice.pose, at) });
  }

  /** Every step: lets go when the talk is over, Haru walked off or someone else took the camera. */
  step(talk: boolean): void {
    const feet = this.host.playerFeet();
    const moved = feet && this.last ? Math.hypot(feet[0] - this.last[0], feet[1] - this.last[1], feet[2] - this.last[2]) : Infinity;
    this.still = moved < TALK_SHOT.stillStep ? this.still + 1 : 0;
    this.last = feet ? [...feet] : null;
    if (!talk) this.pending = null;
    if (this.pending && this.still >= TALK_SHOT.stillSteps) this.onLine(this.pending);
    if (!this.cut) return;
    const busy = this.host.busy();
    if (!talkShotEnds({ talk, from: this.cut.from, feet, busy })) return;
    this.skipped = !talk ? 'released: the talk ended' : busy ? `released: ${busy}` : `released: Haru walked off (${feet ? Math.hypot(feet[0] - this.cut.from[0], feet[2] - this.cut.from[2]).toFixed(2) : '?'} m)`;
    // Haru walked off during the talk: the speaker is framed again once he stands still (the talk is still on).
    if (talk && busy === null) this.pending = { talk: true, speaker: this.cut.speaker, players: [], line: null };
    // A cutscene holds the camera now: it releases it itself (a release here would cut its first shot back to the rat).
    if (busy === 'cutscene') this.cut = null;
    else this.release();
  }

  /** Back to the follow camera (a run ends, restarts or leaves the talk). */
  release(): void {
    if (!this.cut) return;
    this.cut = null;
    this.host.setCamera(null);
  }

  /** A new run: forgets the log. */
  reset(): void {
    this.release();
    this.log.length = 0;
    this.skipped = null;
    this.pending = null;
  }

  info(): TalkShotInfo {
    const c = this.cut;
    return { on: c !== null, speaker: c?.speaker ?? null, pose: c?.pose ?? null, ...(c ? { index: c.index, balance: c.balance, at: c.at, from: c.from } : {}), lines: [...this.log], skipped: this.skipped };
  }

  /** Haru (now) and the framed speaker whole inside the shot's band. */
  private inBand(pose: ShotPose, at: Vec3Tuple): boolean {
    const feet = this.host.playerFeet();
    return !!feet && pairInFrame(pose, this.host.aspect(), feet, at, TALK_SHOT.band[0], TALK_SHOT.band[1], 0.11, TALK_SHOT.vband[0], TALK_SHOT.vband[1]);
  }

  /**
   * Screen boxes (0..1 from the left and the top: x0, y0, x1, y1) of Haru and the framed speaker in the current shot, from the
   * points `pairInFrame` samples (nose, rump, back), or null for a rat behind the camera (debug and the verify still check).
   */
  screens(): { haru: number[] | null; speaker: number[] | null } | null {
    const c = this.cut;
    const feet = this.host.playerFeet();
    if (!c || !feet) return null;
    const a = this.host.aspect();
    let ux = c.at[0] - feet[0];
    let uz = c.at[2] - feet[2];
    const l = Math.hypot(ux, uz) || 1;
    ux /= l;
    uz /= l;
    const box = (r: Vec3Tuple): number[] | null => {
      const b = [Infinity, Infinity, -Infinity, -Infinity];
      for (const [k, h] of [[-0.11, 0.0], [0.11, 0.0], [-0.11, 0.07], [0.11, 0.07], [0, 0.1]] as const) {
        const s = screenOf(c.pose, a, [r[0] + ux * k, r[1] + h, r[2] + uz * k]);
        if (!s) return null;
        b[0] = Math.min(b[0] as number, s.x);
        b[1] = Math.min(b[1] as number, s.y);
        b[2] = Math.max(b[2] as number, s.x);
        b[3] = Math.max(b[3] as number, s.y);
      }
      return b.map((v) => Math.round(v * 1000) / 1000);
    };
    return { haru: box(feet), speaker: box(c.at) };
  }
}
