import type { EventBus, GameEvents } from '../core/events';
import type { DialogueDef } from './dialogue';
import { loadDialogue, registerDialogue } from './dialogueData';
import type { DialogueQueue } from './queue';

/**
 * AI barks: a short line when a human changes state (GAME.md: "Guards bark short lines when their state changes"). The
 * line is the dialogue `CH1_bark_<archetype>_<state>` from `src/data/dialogue/CH1.json` (the content writer's file,
 * played through `DialogueQueue.bark`, so a bark never talks over a story line). A human the file does not cover (Mori
 * and the cat have their own lines) gets a short built in fallback, so a state change is never silent.
 */
export type BarkState = 'suspicious' | 'investigating' | 'alert' | 'lost' | 'back_to_work';

export const BARK_STATES: readonly BarkState[] = ['suspicious', 'investigating', 'alert', 'lost', 'back_to_work'];

export const barkId = (archetype: string, state: BarkState): string => `CH1_bark_${archetype}_${state}`;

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
export const FALLBACK_BARKS: Record<BarkState, { text: string; meaning: string }> = {
  suspicious: { text: 'Nan da?', meaning: 'What?' },
  investigating: { text: 'Dare ka iru?', meaning: 'Anyone there?' },
  alert: { text: 'Nezumi da!', meaning: 'A rat!' },
  lost: { text: 'Doko ni itta?', meaning: 'Where did it go?' },
  back_to_work: { text: 'Yare yare.', meaning: 'Good grief.' },
};

export interface BarkDeps {
  /** Finds a dialogue by id (null when there is none). */
  load?: (id: string) => Promise<DialogueDef | null>;
  /** Adds a dialogue at runtime. */
  register?: (def: DialogueDef) => void;
}

export class BarkSystem {
  private readonly off: () => void;
  private readonly load: (id: string) => Promise<DialogueDef | null>;
  private readonly register: (def: DialogueDef) => void;
  /** Ids requested, oldest first (debug and tests), and which of them used the fallback. */
  readonly requested: string[] = [];
  readonly fallbacks: string[] = [];

  constructor(bus: EventBus<GameEvents>, private readonly queue: DialogueQueue, deps: BarkDeps = {}) {
    this.load = deps.load ?? loadDialogue;
    this.register = deps.register ?? registerDialogue;
    this.off = bus.on('ai:state', (e) => {
      const state = barkStateFor(e);
      if (state) void this.bark(e.archetype ?? 'night_cook', state);
    });
  }

  /** Asks for a bark: the file's line, else the fallback. Resolves once it was queued or dropped (a story line was up). */
  async bark(archetype: string, state: BarkState): Promise<boolean> {
    const id = barkId(archetype, state);
    this.requested.push(id);
    let def: DialogueDef | null = null;
    try {
      def = await this.load(id);
    } catch {
      def = null;
    }
    if (!def) {
      const fb = FALLBACK_BARKS[state];
      this.register({ id, lines: [{ speaker: archetype, text: fb.text }] });
      this.fallbacks.push(id);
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
