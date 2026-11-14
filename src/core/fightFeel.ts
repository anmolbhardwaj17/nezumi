/** P7-111: what a `fight:feel` event does to the loop. Reduce motion drops both the hit stop and the slow motion. */
export interface FeelLoop {
  hitStop(sec: number): void;
  slowMo(sec: number, k: number): void;
}
export interface FightFeelEvent {
  kind: 'hitstop' | 'slowmo';
  sec: number;
  k?: number;
}

/** Returns true when the loop was asked (false: Reduce motion held it back). */
export function applyFightFeel(loop: FeelLoop, e: FightFeelEvent, reduceMotion: boolean): boolean {
  if (reduceMotion) return false;
  if (e.kind === 'hitstop') loop.hitStop(e.sec);
  else loop.slowMo(e.sec, e.k ?? 0.3);
  return true;
}
