/**
 * P7-352: the page is away (another tab, the phone's app switcher, bfcache) and the sound must go with it. This is the pure
 * state machine; `AudioBus.setAway` runs its actions (fade the master, suspend the context, hold the voice line) and
 * `awayWatch.ts` feeds it the browser's events.
 *
 * Several signals can say "away" at once (visibility hidden, pagehide, a window blur on a touch device): the sound comes
 * back only when every one of them has cleared. Coming back is two steps: resume the context (a browser may refuse until the
 * next tap, iOS reports `interrupted` first), then fade the master in once the context runs.
 */
export type AwaySource = 'hidden' | 'pagehide' | 'blur';
export type AwayPhase = 'active' | 'away' | 'waking';
export type AwayAction = 'holdVoice' | 'fadeOut' | 'suspend' | 'resume' | 'fadeIn';
export type AwayContextState = 'running' | 'suspended' | 'interrupted' | 'closed';

export class AwayState {
  private readonly sources = new Set<AwaySource>();
  private phaseNow: AwayPhase = 'active';

  get phase(): AwayPhase {
    return this.phaseNow;
  }

  /** The master is held at 0: away, or back but the context is not running yet. */
  get silenced(): boolean {
    return this.phaseNow !== 'active';
  }

  /** Back, but the context did not run yet: the next user tap must ask it to resume. */
  get needsTap(): boolean {
    return this.phaseNow === 'waking';
  }

  get reasons(): AwaySource[] {
    return [...this.sources];
  }

  /** One signal says away. The first one starts the fade and the suspend; more of them change nothing. */
  away(source: AwaySource): AwayAction[] {
    this.sources.add(source);
    if (this.phaseNow === 'away') return [];
    this.phaseNow = 'away';
    return ['holdVoice', 'fadeOut', 'suspend'];
  }

  /** One signal says back. Only the last one to clear asks the context to resume. */
  back(source: AwaySource): AwayAction[] {
    if (!this.sources.delete(source) || this.sources.size > 0 || this.phaseNow !== 'away') return [];
    this.phaseNow = 'waking';
    return ['resume'];
  }

  /** The context changed state (its `statechange`, or read after a resume). */
  context(state: AwayContextState): AwayAction[] {
    if (state === 'running') {
      if (this.phaseNow === 'waking') {
        this.phaseNow = 'active';
        return ['fadeIn'];
      }
      // A browser woke the context while the page is away: put it back to sleep.
      return this.phaseNow === 'away' ? ['suspend'] : [];
    }
    return [];
  }

  /** A user tap or key press. Back but not running: ask the context again (the browser wants a gesture). Else nothing. */
  gesture(): AwayAction[] {
    return this.phaseNow === 'waking' ? ['resume'] : [];
  }
}
