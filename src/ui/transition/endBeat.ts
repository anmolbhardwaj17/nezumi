import { el } from '../menu/dom';
import { wait } from '../loading/inkScreen';

/**
 * P4-071: the one transition system for the last step of a mission. Every change of place or screen at the end of a job goes
 * through the same steps, on the wall clock (the sim may run at x4 under the bot):
 *
 *   end beat   on the final objective the follow camera eases from the last drawn frame to the end framing on Haru (the
 *              results' pinned P7-097 framing, `RegionRuntime.endBeatCamera`), the music resolves (the complete stinger
 *              over the mission bed's fade out) and a "Mission complete" title with the job's name fades in at the top.
 *   results    the results card fades in over that frame (`cardInMs`) as the title fades out; the sim pauses under it.
 *   leaving    Next, Back to den, Play again: the loading screen (destination name and a tip) fades in over the card, always
 *              (a story flow forces it, `LoadingDirector.cover({story})`), stays up at least `STORY_MIN_VISIBLE_MS`, and
 *              fades out over the arrival with the camera settled behind Haru.
 *   cards      a chapter complete card leaves onto the loading screen of the next place (never back to the results).
 *   travel     a walk between regions: the loading screen or the held frame (`LoadingDirector.run`), the same fades.
 *
 * After a finale cutscene (it ends on black, or on its last chapter card left onto black) the beat starts from that black and
 * lifts it (`fromBlackMs`) onto the framed rat instead of easing the camera. A confirm press skips to the card.
 */
export const END_BEAT = {
  /** The camera eases from the last drawn frame to the end framing over this long. */
  cameraMs: 1100,
  /** After a finale cutscene: the black it ended on lifts off the framed rat over this long. */
  fromBlackMs: 450,
  /** The title starts to fade in this long into the beat (after the black has lifted, from black). */
  titleAtMs: 250,
  titleInMs: 400,
  /** The results card starts to fade in at this time; the title fades out meanwhile. */
  cardAtMs: 2000,
  cardInMs: 450,
  titleOutMs: 350,
  /** A confirm press skips to the card only after this long (the press that finished the last step must not). */
  skipAfterMs: 400,
  /** Reduced motion: no fades, the title holds this long. */
  reducedHoldMs: 1200,
} as const;

export interface EndBeatTimes {
  /** Wall ms from the beat's start. */
  liftMs: number;
  titleAt: number;
  titleIn: number;
  cardAt: number;
  cardIn: number;
  titleOut: number;
  /** The beat is over (the card is up, the title gone). */
  end: number;
}

/** The beat's times (pure, tested): from black the title waits for the black to lift. */
export function endBeatTimes(o: { fromBlack: boolean; reduced: boolean }): EndBeatTimes {
  if (o.reduced) return { liftMs: 0, titleAt: 0, titleIn: 0, cardAt: END_BEAT.reducedHoldMs, cardIn: 0, titleOut: 0, end: END_BEAT.reducedHoldMs };
  const liftMs = o.fromBlack ? END_BEAT.fromBlackMs : 0;
  const titleAt = Math.max(END_BEAT.titleAtMs, liftMs);
  const cardAt = Math.max(END_BEAT.cardAtMs, titleAt + END_BEAT.titleInMs + 900);
  return { liftMs, titleAt, titleIn: END_BEAT.titleInMs, cardAt, cardIn: END_BEAT.cardInMs, titleOut: END_BEAT.titleOutMs, end: cardAt + Math.max(END_BEAT.cardInMs, END_BEAT.titleOutMs) };
}

export type EndBeatPhase = 'idle' | 'beat' | 'card';

export interface EndBeatPlay {
  /** The job's name under "Mission complete". */
  title: string;
  /** The beat starts on black (a finale cutscene just ended): lift it instead of easing the camera. */
  fromBlack: boolean;
  /** Puts the results card up (fading in over `fadeMs`) and pauses the sim. */
  toCard(fadeMs: number): void;
}

export interface EndBeat {
  readonly active: boolean;
  readonly phase: EndBeatPhase;
  /** Plays the beat; resolves 'card' once the card is up, or 'cancelled' (a mission start, a quit). */
  play(o: EndBeatPlay): Promise<'card' | 'cancelled'>;
  /** Confirm: straight to the card (after `skipAfterMs`). */
  skip(): void;
  /** Ends the beat without the card (the title goes at once). */
  cancel(): void;
  describe(): Record<string, unknown>;
}

/** What the beat needs of the game: the shared black overlay (src/ui/fade.ts) and the reduced motion setting. */
export interface EndBeatDeps {
  fade: { to(opacity: number, ms: number): Promise<void> };
  reducedMotion(): boolean;
}

/** The end beat's title (`#mission-end`, over the scene and under the results card's fade) and its timing. */
export function createEndBeat(parent: HTMLElement, deps: EndBeatDeps): EndBeat {
  const root = el('div', 'mission-end');
  root.id = 'mission-end';
  root.hidden = true;
  root.setAttribute('role', 'status');
  const kicker = el('div', 'mission-end-kicker', 'Mission complete');
  const rule = el('div', 'mission-end-rule');
  const name = el('div', 'mission-end-title');
  root.append(kicker, rule, name);
  parent.appendChild(root);

  let phase: EndBeatPhase = 'idle';
  let token = 0;
  let startedAt = 0;
  let skipNow: (() => void) | null = null;
  let last: { title: string; fromBlack: boolean; skipped: boolean; cancelled: boolean; ms: number } | null = null;

  const titleTo = (opacity: number, ms: number): void => {
    root.style.transition = ms > 0 ? `opacity ${ms}ms ease-out` : 'none';
    root.style.opacity = String(opacity);
  };
  const hideTitle = (): void => {
    titleTo(0, 0);
    root.hidden = true;
  };

  return {
    get active() {
      return phase !== 'idle';
    },
    get phase() {
      return phase;
    },
    async play(o) {
      const my = ++token;
      const reduced = deps.reducedMotion();
      const t = endBeatTimes({ fromBlack: o.fromBlack, reduced });
      phase = 'beat';
      startedAt = performance.now();
      let skipped = false;
      const skipP = new Promise<void>((resolve) => {
        skipNow = () => {
          skipped = true;
          resolve();
        };
      });
      const live = (): boolean => my === token;
      /** Waits until `ms` into the beat (or the skip). */
      const until = async (ms: number): Promise<void> => {
        const left = ms - (performance.now() - startedAt);
        if (left > 0 && !skipped) await Promise.race([wait(left), skipP]);
      };
      name.textContent = o.title;
      root.hidden = false;
      titleTo(0, 0);
      void root.offsetWidth;
      if (o.fromBlack) {
        // The finale ended on black: hold it (the same overlay), then lift it off the framed rat.
        void deps.fade.to(1, 0);
        void deps.fade.to(0, t.liftMs);
      }
      await until(t.titleAt);
      if (!live()) return 'cancelled';
      titleTo(1, skipped ? 0 : t.titleIn);
      await until(t.cardAt);
      if (!live()) return 'cancelled';
      skipNow = null;
      if (skipped && o.fromBlack) void deps.fade.to(0, 0);
      const cardIn = skipped ? Math.min(t.cardIn, 220) : t.cardIn;
      o.toCard(cardIn);
      phase = 'card';
      titleTo(0, reduced ? 0 : t.titleOut);
      await wait(Math.max(cardIn, reduced ? 0 : t.titleOut));
      if (!live()) return 'cancelled';
      hideTitle();
      phase = 'idle';
      last = { title: o.title, fromBlack: o.fromBlack, skipped, cancelled: false, ms: Math.round(performance.now() - startedAt) };
      return 'card';
    },
    skip() {
      if (phase !== 'beat' || !skipNow) return;
      if (performance.now() - startedAt < END_BEAT.skipAfterMs) return;
      skipNow();
    },
    cancel() {
      if (phase === 'idle') return;
      token++;
      skipNow = null;
      hideTitle();
      last = { title: name.textContent ?? '', fromBlack: false, skipped: false, cancelled: true, ms: Math.round(performance.now() - startedAt) };
      phase = 'idle';
    },
    describe() {
      return {
        phase,
        active: phase !== 'idle',
        title: root.hidden ? null : { kicker: kicker.textContent, name: name.textContent, opacity: Number(getComputedStyle(root).opacity) },
        ms: phase === 'idle' ? null : Math.round(performance.now() - startedAt),
        last,
      };
    },
  };
}
