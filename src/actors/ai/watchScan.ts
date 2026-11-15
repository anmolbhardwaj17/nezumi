import type { CountWhy } from './guard';

/**
 * P7-294: how a watcher's scan reads in the world (M11's bagman, any man counting money on his seat, `GuardSeat.count`). Pure:
 * no three.js, no clock of its own. It never changes what he senses: the counting rhythm, the head lift and the senses stay
 * `glance.ts` and `guard.ts`'s. This only turns them into a performance and cues:
 *   - a beat before his own glance (`SCAN.beat` s): he stops thumbing notes, draws a breath and shifts on the chair (a sigh);
 *   - the look: his head and shoulders sweep one side, across and back (`SCAN.sweep`) while his head is up, sitting tall;
 *     a noise he heard gets a short stare toward it instead (his seat already turns him to it);
 *   - edge events for the cues: `beat` (once per glance), `look` (he looks up, with why) and `release` (back to the cash).
 * The sweep is drawn on the pose and taken back out of the gaze the senses use (`HumanAnimator.scanYaw`), so detection is
 * exactly what it was; the sweep stays well inside his cone (0.42 rad of a 0.96 rad half angle).
 */
export const SCAN = {
  /** Seconds before his own glance that the beat starts (he stirs: stops counting, a breath, a shift). */
  beat: 0.9,
  /** Peak yaw (rad) of the sweep, head, chest and spine together (`share`). */
  sweep: 0.42,
  /** How the sweep is shared out (sums to 1): the head leads, the shoulders follow. */
  share: { head: 0.55, chest: 0.3, spine: 0.15 },
  /** A heard noise: a small slow stare toward it (a fraction of `sweep`), the seat turns him there. */
  stare: 0.25,
  /** Ease rate (1/s) of the beat, the sweep and the sit up weights. */
  rate: 7,
  /** P7-294: the cues play and the camera nudges only while the rat is within this many m of him (the watch meter's 3.6 m and a margin). */
  cueRange: 4.6,
  /** Seconds after a look starts that the camera may nudge toward him (only when he is off screen and nobody looks). */
  nudge: 1.6,
} as const;

/** P7-294 debug (negative control, `region('scanOld', {on})`): the old read: no stir, sweep, look cone, warm wedge, cues or nudge. */
export const watchScanDebug = { old: false };

export type ScanPhase = 'off' | 'count' | 'beat' | 'look';
export type ScanEvent = { type: 'beat' } | { type: 'look'; why: Exclude<CountWhy, null> } | { type: 'release' };

/** What the counting man is doing this step (from the guard: his glance clock and the head lift). */
export interface ScanInput {
  /** Sitting calm on his seat (idle, patrol or return). */
  calm: boolean;
  /** Why his head is up now, or null while he counts with his eyes on the cash (`Guard.countWhy`). */
  why: CountWhy;
  /** Seconds until he looks up (counting) or back down (`Guard.countLeft`). */
  left: number;
  /** The head lift 0..1 (`Guard.countLift`). */
  lift: number;
  /** The glance window index (a new one per glance). */
  window: number;
}

/** The pose layer for this step (`HumanMotion.scan`). */
export interface ScanPose {
  /** Sweep yaw (rad, + to his left) shared over the spine, chest and head. */
  yaw: number;
  /** 0..1 the stir before a glance: hands still, a breath, a shift. */
  beat: number;
  /** 0..1 sitting up tall while he looks. */
  tall: number;
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};

/**
 * The sweep shape over a look of `span` s, `t` s in: from the middle out to one side, across to the other and back (one sine
 * period), `dir` +1 or -1 picks the first side. Eased to 0 at both ends by the lift itself.
 */
export function sweepAt(t: number, span: number, dir: number): number {
  const u = span > 0 ? clamp01(t / span) : 0;
  return dir * Math.sin(2 * Math.PI * u);
}

export class WatchScan {
  phase: ScanPhase = 'off';
  /** Eased weights. */
  beatW = 0;
  tallW = 0;
  yaw = 0;
  /** Why the current look began (null while not looking). */
  why: CountWhy = null;
  /** Seconds since the current phase began. */
  t = 0;
  /** The look's expected length (s, from `left` when it began). */
  private span = 2.5;
  private beatWindow = -1;
  private dir = 1;

  /** One step: returns the edge events of this step (the cues and the camera nudge read them). */
  step(dt: number, s: ScanInput | null): ScanEvent[] {
    const out: ScanEvent[] = [];
    const prev = this.phase;
    let next: ScanPhase;
    if (!s || !s.calm) next = 'off';
    else if (s.why !== null) next = 'look';
    else if (s.left <= SCAN.beat) next = 'beat';
    else next = 'count';
    if (next !== prev) {
      this.t = 0;
      if (next === 'look' && s && s.why !== null) {
        this.why = s.why;
        this.span = Math.max(1, s.left);
        // Each glance starts to the other side (by its window index: the same for a test and a run).
        this.dir = s.window % 2 === 0 ? 1 : -1;
        out.push({ type: 'look', why: s.why });
      } else if (prev === 'look') {
        this.why = null;
        if (next !== 'off') out.push({ type: 'release' });
      }
      if (next === 'beat' && s && this.beatWindow !== s.window) {
        this.beatWindow = s.window;
        out.push({ type: 'beat' });
      }
      this.phase = next;
    } else this.t += dt;
    if (this.phase === 'look' && s?.why !== null && s?.why !== undefined && s.why !== this.why) this.why = s.why;
    const k = 1 - Math.exp(-SCAN.rate * dt);
    const lift = s ? clamp01(s.lift) : 0;
    const beatWant = this.phase === 'beat' ? 1 : 0;
    const tallWant = this.phase === 'look' ? lift : 0;
    let yawWant = 0;
    if (this.phase === 'look') yawWant = this.why === 'glance' ? SCAN.sweep * sweepAt(this.t, this.span, this.dir) * smooth(lift) : SCAN.sweep * SCAN.stare * Math.sin(1.3 * this.t) * smooth(lift);
    this.beatW += (beatWant - this.beatW) * k;
    this.tallW += (tallWant - this.tallW) * k;
    this.yaw += (yawWant - this.yaw) * k;
    if (this.phase === 'off' && Math.abs(this.yaw) < 1e-4) this.yaw = 0;
    return out;
  }

  pose(): ScanPose {
    return { yaw: this.yaw, beat: this.beatW, tall: this.tallW };
  }

  reset(): void {
    this.phase = 'off';
    this.beatW = 0;
    this.tallW = 0;
    this.yaw = 0;
    this.why = null;
    this.t = 0;
    this.beatWindow = -1;
  }
}

/** P7-294: the sounds of one scan edge (ids registered with assets.mjs; placeholders are `sfxSynth.ts` takes), with their gains. */
export function scanCues(e: ScanEvent): Array<{ id: 'sfx_watcher_cough' | 'sfx_watcher_hm_murmur' | 'sfx_watcher_tension_rise' | 'sfx_watcher_tension_release'; gain: number }> {
  switch (e.type) {
    case 'beat':
      return [{ id: 'sfx_watcher_cough', gain: 0.55 }];
    case 'look':
      return [
        { id: 'sfx_watcher_hm_murmur', gain: e.why === 'glance' ? 0.6 : 0.75 },
        { id: 'sfx_watcher_tension_rise', gain: 0.45 },
      ];
    case 'release':
      return [{ id: 'sfx_watcher_tension_release', gain: 0.4 }];
  }
}
