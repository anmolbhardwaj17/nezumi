import type { EventBus, GameEvents } from '../../core/events';
import type { HintsMode } from '../../core/settings';
import type { DialogueDef } from '../../narrative/dialogue';
import type { MissionFacts } from './mission';
import { goalLine, StepHintRule, type HintState, type SeenSteps } from './stepHints';

/** P6-002: what the rules read, and the one thing they do: say a tip. */
export interface StepHintDeps {
  bus: EventBus<GameEvents>;
  facts(): MissionFacts;
  mode(): HintsMode;
  chapter(missionId: string | null): number | null;
  now(): number;
  seen: SeenSteps;
  /** The button is held (a name that is not a button is never held). */
  down(action: string): boolean;
  /** Metres from the rat to a marker target, or null when the rat is not in play. */
  distance(target: [number, number, number]): number | null;
  region(): string | null;
  lineUp(): boolean;
  /** Says a line when no story line is up. Returns whether it was accepted. */
  say(def: DialogueDef): boolean;
}

/** Facts are read this often (sim s); the hint's controls every step. */
const SAMPLE_EVERY = 0.2;
/** A tip waits this long after the step starts (sim s), so it follows the caught flow's toast. */
const TIP_DELAY = 1.2;

/**
 * P6-002: runs `StepHintRule` for the mission on the sim clock and says the struggle tips. A tip goes through the barks' queue
 * as Ginko's off screen line, so it never cuts a story line. See `stepHints.ts` for the rules.
 */
export class StepHintDirector {
  private readonly rule: StepHintRule;
  private readonly off: () => void;
  private state: HintState = { up: false, why: null, faded: null };
  private stepId: string | null = null;
  private stepSince = 0;
  private wait = 0;
  /** The last changes, oldest first, for checks. */
  private readonly history: Array<{ t: number; step: string | null; up: boolean; why: string | null; faded: string | null }> = [];
  private readonly tips: Array<{ t: number; step: string; id: string; text: string }> = [];

  constructor(private readonly deps: StepHintDeps) {
    this.rule = new StepHintRule(deps.seen);
    this.off = deps.bus.on('mission:event', (e) => {
      // `data` is optional: Gonzo's brain sends its events with none (P6-058).
      if ((e.data as { source?: string } | undefined)?.source !== 'mission') return;
      if (e.type === 'start') {
        this.rule.reset();
        this.state = { up: false, why: null, faded: null };
        this.history.length = 0;
        this.tips.length = 0;
      } else if (e.type === 'retry' && (e.data as { script?: boolean } | undefined)?.script !== true) {
        // P7-204: only the runtime's fail; a script's own restart `retry` (its "Not this time" line) is no second catch.
        const id = deps.facts().objective?.id;
        if (id) this.rule.noteCatch(id);
      }
    });
  }

  dispose(): void {
    this.off();
  }

  /** Fixed step system. */
  step(dt: number): void {
    for (const a of this.rule.watching) if (this.deps.down(a)) this.rule.noteUsed(a);
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = SAMPLE_EVERY;
    const f = this.deps.facts();
    if (f.status !== 'running') return;
    this.sample(f);
    this.maybeTip(f);
  }

  private sample(f: MissionFacts): void {
    const d = this.deps;
    const o = f.objective;
    const now = d.now();
    if ((o?.id ?? null) !== this.stepId) {
      this.stepId = o?.id ?? null;
      this.stepSince = now;
    }
    // An either-order pair shows its own "Do either first" line, not this hint.
    const pair = (f.anyOf?.members.filter((m) => !m.done).length ?? 0) >= 2;
    const next = this.rule.update({
      now,
      stepId: o?.id ?? null,
      hint: pair ? null : (o?.hint ?? null),
      mode: d.mode(),
      fuller: this.fuller(f.id),
      quiet: !d.lineUp(),
      have: o?.progress?.have ?? null,
      distance: f.target ? d.distance(f.target) : null,
      region: d.region(),
    });
    if (next.up !== this.state.up || next.why !== this.state.why) {
      this.history.push({ t: now, step: o?.id ?? null, up: next.up, why: next.why, faded: next.faded });
      if (this.history.length > 32) this.history.shift();
    }
    this.state = next;
  }

  private maybeTip(f: MissionFacts): void {
    const o = f.objective;
    const now = this.deps.now();
    if (!o?.tip || !f.id || this.deps.mode() === 'off' || !this.rule.tipDue(o.id) || now - this.stepSince < TIP_DELAY) return;
    const id = `${f.id}_tip_${o.id}`;
    if (!this.deps.say({ id, lines: [{ id, speaker: 'ginko', text: o.tip, offscreen: 'handler' }] })) return;
    this.rule.tipSaid(o.id);
    this.tips.push({ t: now, step: o.id, id, text: o.tip });
  }

  /** Chapter 1 teaches, and non story missions stay as written. */
  private fuller(missionId: string | null): boolean {
    return (this.deps.chapter(missionId) ?? 1) < 2;
  }

  /** The HUD: does this step's hint show now? */
  hintUp(missionId: string | null): boolean {
    const mode = this.deps.mode();
    return mode !== 'off' && (mode === 'full' || this.fuller(missionId) || this.state.up);
  }

  /** The HUD: the step's text for the card: the goal alone from Chapter 2 on, unless the player picked Full. */
  goal(missionId: string | null, text: string, hasHint: boolean): string {
    return this.fuller(missionId) || this.deps.mode() === 'full' ? text : goalLine(text, hasHint);
  }

  /** Debug: `ui('stepHints')`. */
  probe(): Record<string, unknown> {
    return { mode: this.deps.mode(), fuller: this.fuller(this.deps.facts().id), ...this.state, step: this.stepId, catches: this.stepId ? this.rule.catches(this.stepId) : 0, history: [...this.history], tips: [...this.tips] };
  }
}
