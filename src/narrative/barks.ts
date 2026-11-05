import type { EventBus, GameEvents } from '../core/events';
import type { DialogueDef } from './dialogue';
import { loadDialogue, registerDialogue } from './dialogueData';
import type { DialogueQueue } from './queue';
import { missionChapterNumber } from '../data/chapters';

/**
 * AI barks: a short line when a human changes state (GAME.md: "Guards bark short lines when their state changes"). The
 * line is the dialogue `CH<n>_bark_<archetype>_<state>` from `src/data/dialogue/CH<n>.json` (the content writer's chapter
 * file, played through `DialogueQueue.bark`, so a bark never talks over a story line). P3-001: n is the active mission's
 * chapter (missions.json, `missionChapterNumber`), 1 when there is none; an archetype the chapter file does not cover
 * tries the CH1 line next. A human no file covers gets a short built in fallback, so a state change is never silent.
 */
export type BarkState = 'suspicious' | 'investigating' | 'alert' | 'lost' | 'back_to_work';

export const BARK_STATES: readonly BarkState[] = ['suspicious', 'investigating', 'alert', 'lost', 'back_to_work'];

/**
 * A bark line: a state change's (`BarkState`), or P4-007 `sneeze` (a human who breathed a pepper puff, bus `ai:sneeze`). The
 * sneeze is not a state: chapter files may add `CH<n>_bark_<archetype>_sneeze`, else the built in sneeze plays.
 */
export type BarkLine = BarkState | 'sneeze';

/** A chapter number to use for bark ids: a positive whole number, else 1 (no mission, a lab or test id). */
export const barkChapter = (chapter: number | null | undefined): number => (typeof chapter === 'number' && Number.isInteger(chapter) && chapter > 0 ? chapter : 1);

/** The bark dialogue id of an archetype's state in a chapter (default Chapter 1): `CH2_bark_staff_alert`. */
export const barkId = (archetype: string, state: BarkLine, chapter: number | null = 1): string => `CH${barkChapter(chapter)}_bark_${archetype}_${state}`;

/** The bark chapter of a mission id (missions.json), 1 for a mission with none (TEST, LAB). */
export const barkChapterOf = (missionId: string | null | undefined): number => barkChapter(missionChapterNumber(missionId));

/** The bark ids to try for a state in a chapter, best first: the chapter's own line, then the Chapter 1 line. */
export const barkIdsFor = (archetype: string, state: BarkLine, chapter: number | null = 1): string[] => {
  const c = barkChapter(chapter);
  return c === 1 ? [barkId(archetype, state, 1)] : [barkId(archetype, state, c), barkId(archetype, state, 1)];
};

/** The bark a transition earns, or null (a guard that walks on, a wake up from idle and so on say nothing). */
export function barkStateFor(t: { from: string; to: string; reason: string }): BarkState | null {
  switch (t.to) {
    case 'suspicious':
      return 'suspicious';
    case 'investigate':
      // From suspicious he already spoke; a straight jump (a noise) speaks now.
      return t.from === 'suspicious' ? null : 'investigating';
    case 'alert':
      return t.from === 'search' ? null : 'alert';
    case 'search':
      return 'lost';
    case 'patrol':
    case 'idle':
      return t.from === 'return' ? 'back_to_work' : null;
    default:
      return null;
  }
}

/** Built in lines (the same short phrases the writer used for every human, so the fallback sounds like the rest). */
export const FALLBACK_BARKS: Record<BarkLine, { text: string; meaning: string }> = {
  suspicious: { text: 'Nan da?', meaning: 'What?' },
  // P4-007: the Japanese sneeze sound.
  sneeze: { text: 'Hakushon!', meaning: '(a sneeze)' },
  investigating: { text: 'Dare ka iru?', meaning: 'Anyone there?' },
  alert: { text: 'Nezumi da!', meaning: 'A rat!' },
  lost: { text: 'Doko ni itta?', meaning: 'Where did it go?' },
  back_to_work: { text: 'Yare yare.', meaning: 'Good grief.' },
};

/**
 * P2-029: the escort's barks (`escort:bark`): the dialogue `<prefix>_bark_<who>_<state>` (M07_bark_kobu_freeze, the
 * content writer's M07.json), else these short built in lines in Kobu's voice.
 */
export const ESCORT_FALLBACK_BARKS: Record<string, string> = {
  follow: 'Wait for me!',
  freeze: 'Eep! I am still!',
  left_behind: 'Haru? Where are you?',
  spotted: 'Eeek! He sees me!',
  stuck: 'Squeak... anybody?',
  happy: 'Hee hee!',
};

export const escortBarkId = (prefix: string, who: string, state: string): string => `${prefix}_bark_${who}_${state}`;

/** P6-043: most takes of one escort bark: the id, then the writer's numbered takes `<id>_2`, `<id>_3` (M41.json). */
export const ESCORT_BARK_TAKES = 4;

/** P6-043: the ids to look for, in order, for the takes of escort bark `base` (stop at the first one missing). */
export const escortBarkTakeIds = (base: string): string[] => [base, ...Array.from({ length: ESCORT_BARK_TAKES - 1 }, (_, i) => `${base}_${i + 2}`)];

/** P6-043: the take to say the `n`th time (0 based) a bark with these takes is said: they rotate in file order. */
export const rotateTake = (takes: readonly string[], n: number): string | null => (takes.length ? (takes[((n % takes.length) + takes.length) % takes.length] as string) : null);

/**
 * P3-014: the Dobu-kai rivals' barks (`rival:bark`) are rat speech in the content writer's Chapter 2 file: the active
 * chapter's `CH<n>_bark_<archetype>_<state>` (n of 3 or more, a later file may cover them), then the CH2 line, then these.
 */
export const RIVAL_FALLBACK_BARKS: Record<string, string> = {
  alert: 'Got you now!',
  fight: 'Get him!',
  hurt: 'Ow!',
  lost: 'He is gone. Where?',
  back_to_work: 'Back to it.',
  taunt: 'Too slow, runner.',
  // P5-006 camp stealth (the CH4 file has the real lines; these cover a lab outside a mission).
  suspicious: 'Hm? Who is there?',
  investigating: 'Something moved.',
  whistle: 'Whistle up!',
  lost_him: 'Lost him.',
  body_found: 'Hey! Wake up!',
};

/** The rival bark ids to try in a chapter, best first. */
export const rivalBarkIds = (archetype: string, state: string, chapter: number | null = 1): string[] => {
  const c = barkChapter(chapter);
  const two = `CH2_bark_${archetype}_${state}`;
  // P5-006: a later chapter's own take on a CH2 state is named `CH<n>_bark_<archetype>_ch<n>_<state>` (CH4's grunt lines).
  return c > 2 ? [`CH${c}_bark_${archetype}_${state}`, `CH${c}_bark_${archetype}_ch${c}_${state}`, two] : [two];
};

/**
 * P4-027: a rooftop crow's bark (`ai:crow`: crows have no `ai:state`): the lock is its suspicious "Caw? What crawls
 * there?", the dive its alert "Rat in the sun! Mine!", a lock or dive broken by cover its "Hm. Gone.", the climb back after
 * a dodge its "Back to the wires.". Karasu (a perched NPC) never barks; a strike says nothing here (M22's own line does).
 */
export function crowBarkState(e: { id: string; phase: string; why?: string }): BarkState | null {
  if (e.id === 'karasu') return null;
  switch (e.phase) {
    case 'lock':
      return 'suspicious';
    case 'dive':
      return 'alert';
    case 'lost':
      return e.why === 'cover' ? 'lost' : null;
    case 'miss':
      return e.why === 'cover' ? 'lost' : e.why === 'dodge' ? 'back_to_work' : null;
    default:
      return null;
  }
}

/** P4-027: a crow barks at most this often (sim seconds, all crows together): three crows dive every few seconds. */
export const CROW_BARK_GAP = 9;

export interface BarkDeps {
  /** Finds a dialogue by id (null when there is none). */
  load?: (id: string) => Promise<DialogueDef | null>;
  /** Adds a dialogue at runtime. */
  register?: (def: DialogueDef) => void;
  /** P3-001: the active mission's chapter number (null or missing: Chapter 1). */
  chapter?: () => number | null;
  /** P4-027: the sim clock (s), for the crows' bark gap (missing: crows never bark). */
  now?: () => number;
}

export class BarkSystem {
  private readonly off: () => void;
  private readonly load: (id: string) => Promise<DialogueDef | null>;
  private readonly register: (def: DialogueDef) => void;
  private readonly chapter: () => number | null;
  /** Ids requested, oldest first (debug and tests), and which of them used the fallback. */
  readonly requested: string[] = [];
  readonly fallbacks: string[] = [];
  /** P6-043: each escort bark's takes found in the files, and how many times it was said (the next take). */
  private readonly escortTakes = new Map<string, string[]>();
  private readonly escortTurn = new Map<string, number>();
  private escortChain: Promise<unknown> = Promise.resolve();

  constructor(bus: EventBus<GameEvents>, private readonly queue: DialogueQueue, deps: BarkDeps = {}) {
    this.load = deps.load ?? loadDialogue;
    this.register = deps.register ?? registerDialogue;
    this.chapter = deps.chapter ?? (() => 1);
    const offAi = bus.on('ai:state', (e) => {
      const state = barkStateFor(e);
      // P5-019: a guard spawned with a bark chapter (the koban's officers: CH2) speaks from that bank whatever the mission.
      if (state) void this.bark(e.archetype ?? 'night_cook', state, e.barkChapter !== undefined ? { chapter: e.barkChapter } : {});
    });
    const offEscort = bus.on('escort:bark', (e) => void this.escortBark(e.prefix, e.who, e.state));
    const offRival = bus.on('rival:bark', (e) => void this.rivalBark(e.archetype, e.state));
    // P4-007: a human who breathed a pepper puff sneezes out loud (an ambient walker's event has no archetype: no bark).
    const offSneeze = bus.on('ai:sneeze', (e) => {
      if (e.kind === 'human' && e.archetype) void this.bark(e.archetype, 'sneeze');
    });
    // P4-027: the crows bark from the chapter file only (no built in fallback: a crow does not say "Nan da?"), rate limited.
    const now = deps.now;
    let lastCrow = -Infinity;
    const offCrow = bus.on('ai:crow', (e) => {
      const state = crowBarkState(e);
      if (!state || !now) return;
      const t = now();
      if (t - lastCrow < CROW_BARK_GAP) return;
      lastCrow = t;
      void this.bark('crow', state, { fallback: false });
    });
    this.off = () => {
      offCrow();
      offAi();
      offEscort();
      offRival();
      offSneeze();
    };
  }

  /**
   * P2-029: an escort's bark (Kobu): the file's line, else the fallback. Dropped while a story line plays. P6-043: the file's
   * numbered takes (`_2`, `_3`) rotate, one step each time a take is queued (a dropped bark says the same take next time).
   * Escort barks reach the queue in the order they were raised (a chain), so a bark raised in answer to another (M41's
   * caught up after Kobu's happy) always replaces it before either plays.
   */
  escortBark(prefix: string, who: string, state: string): Promise<boolean> {
    const run = this.escortChain.then(() => this.escortBarkNow(prefix, who, state));
    this.escortChain = run.catch(() => false);
    return run;
  }

  private async escortBarkNow(prefix: string, who: string, state: string): Promise<boolean> {
    const base = escortBarkId(prefix, who, state);
    this.requested.push(base);
    let takes = this.escortTakes.get(base);
    if (!takes) {
      takes = [];
      for (const id of escortBarkTakeIds(base)) {
        let def: DialogueDef | null = null;
        try {
          def = await this.load(id);
        } catch {
          def = null;
        }
        if (!def) break;
        takes.push(id);
      }
      if (takes.length) this.escortTakes.set(base, takes);
    }
    if (!takes.length) {
      this.register({ id: base, lines: [{ speaker: who, text: ESCORT_FALLBACK_BARKS[state] ?? 'Squeak!' }] });
      this.fallbacks.push(base);
      return this.queue.bark(base);
    }
    const n = this.escortTurn.get(base) ?? 0;
    const id = rotateTake(takes, n) ?? base;
    const ok = this.queue.bark(id);
    if (ok) this.escortTurn.set(base, n + 1);
    return ok;
  }

  /** P3-014: a rival rat's bark (`rival:bark`): the chapter file's line, else the CH2 line, else the fallback. */
  async rivalBark(archetype: string, state: string): Promise<boolean> {
    let chapter = 1;
    try {
      chapter = barkChapter(this.chapter());
    } catch {
      chapter = 1;
    }
    const tries = rivalBarkIds(archetype, state, chapter);
    let id = tries[tries.length - 1] as string;
    this.requested.push(tries[0] as string);
    let def: DialogueDef | null = null;
    for (const t of tries) {
      try {
        def = await this.load(t);
      } catch {
        def = null;
      }
      if (def) {
        id = t;
        break;
      }
    }
    if (!def) {
      this.register({ id, lines: [{ speaker: archetype, text: RIVAL_FALLBACK_BARKS[state] ?? 'Hss!' }] });
      this.fallbacks.push(id);
    }
    if (this.queue.bark(id)) return true;
    if (state === 'alert') {
      this.queue.say(id);
      return true;
    }
    return false;
  }

  /**
   * P6-002: a line made at run time (a step's struggle tip) on the barks' terms: it waits out no story line, it is refused while
   * one is up, so the caller tries again. Returns whether it was accepted.
   */
  sayOnce(def: DialogueDef): boolean {
    this.register(def);
    return this.queue.bark(def.id);
  }

  /**
   * Asks for a bark: the chapter file's line, else the Chapter 1 line, else the fallback (registered under the chapter's
   * id). Resolves once it was queued or dropped (a story line was up).
   */
  async bark(archetype: string, state: BarkLine, o: { fallback?: boolean; chapter?: number } = {}): Promise<boolean> {
    let chapter = 1;
    try {
      chapter = barkChapter(o.chapter ?? this.chapter());
    } catch {
      chapter = 1;
    }
    const tries = barkIdsFor(archetype, state, chapter);
    let id = tries[0]!;
    this.requested.push(id);
    let def: DialogueDef | null = null;
    for (const t of tries) {
      try {
        def = await this.load(t);
      } catch {
        def = null;
      }
      if (def) {
        id = t;
        break;
      }
    }
    if (!def) {
      if (o.fallback === false) return false;
      const fb = FALLBACK_BARKS[state];
      this.register({ id, lines: [{ speaker: archetype, text: fb.text }] });
      this.fallbacks.push(id);
    }
    // P6-053: "back to work" tells nobody anything, so it never cuts another speaker's bark. He often gets back to his lane a second
    // after a search, while Haru says "That was close.": the cut restarted the wait of the next beat's instruction (M02_200).
    if (state === 'back_to_work') {
      const up = this.queue.barkUp;
      if (up !== null && !up.includes(`_bark_${archetype}_`)) return false;
    }
    // A state change cuts the guard's earlier bark ("Nan da?" gives way to the alert shout). Over a story line the alert shout still
    // waits its turn instead of being dropped; the other barks are dropped.
    if (this.queue.bark(id)) return true;
    if (state === 'alert') {
      this.queue.say(id);
      return true;
    }
    return false;
  }

  /** Call every fixed step. */
  step(): void {
    this.queue.step();
  }

  dispose(): void {
    this.off();
  }
}
