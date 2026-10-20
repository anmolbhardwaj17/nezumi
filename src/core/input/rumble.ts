import type { EventBus, GameEvents, Vec3Tuple } from '../events';

/**
 * Controller rumble (P2-075): stomps near the rat, landings (stronger the longer the fall), detection and hits. Effects
 * are plain data (tested); `RumbleSystem` listens to the game bus and plays them on the pad used last through
 * `vibrationActuator.playEffect('dual-rumble')` (Chrome, Edge, Safari) or `hapticActuators[0].pulse` (Firefox).
 * Nothing plays while the keyboard is in use, with the setting off, or on a pad without an actuator.
 */
export interface RumbleEffect {
  /** Low frequency motor 0..1. */
  strong: number;
  /** High frequency motor 0..1. */
  weak: number;
  ms: number;
}
export type RumbleCause = 'stomp' | 'landing' | 'detection' | 'hit' | 'hurt';

/** Falls under this make no rumble (steps, tiny hops). */
export const LANDING_RUMBLE_MIN = 0.3;
/** A stomp further than this from the rat is not felt. */
export const STOMP_RUMBLE_RANGE = 2;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const r2 = (v: number): number => Math.round(v * 100) / 100;

/** Landing by fall height (TECH.md Landings and falls): a soft bump from 0.3 m, growing to the 2.5 m hard landing, full for a knock out. */
export function landingRumble(height: number, kind?: string): RumbleEffect | null {
  if (kind === 'knockout' || height > 6) return { strong: 1, weak: 1, ms: 450 };
  if (!(height >= LANDING_RUMBLE_MIN)) return null;
  if (kind === 'hard' || height > 2.5) return { strong: 0.85, weak: 0.9, ms: 320 };
  const k = clamp01((height - LANDING_RUMBLE_MIN) / (2.5 - LANDING_RUMBLE_MIN));
  return { strong: r2(0.12 + 0.5 * k), weak: r2(0.3 + 0.45 * k), ms: Math.round(70 + 150 * k) };
}

/** A guard's foot coming down `dist` meters from the rat (a miss): closer is stronger. */
export function stompRumble(dist: number): RumbleEffect | null {
  if (!(dist <= STOMP_RUMBLE_RANGE)) return null;
  const k = 1 - clamp01(dist / STOMP_RUMBLE_RANGE);
  return { strong: r2(0.3 + 0.6 * k), weak: r2(0.2 + 0.4 * k), ms: Math.round(120 + 100 * k) };
}

/** A guard spots the rat (alert) or a pup wakes: a short sharp buzz. */
export const DETECTION_RUMBLE: RumbleEffect = { strong: 0.25, weak: 0.7, ms: 180 };
/** The rat is stomped or grabbed. */
export const HIT_RUMBLE: RumbleEffect = { strong: 1, weak: 0.8, ms: 420 };
/** P3-006: damage that costs a health pip (a bite, gas, heat): a short thump, lighter than a catch. */
export const HURT_RUMBLE: RumbleEffect = { strong: 0.65, weak: 0.55, ms: 200 };

/** Scales an effect by the strength setting (0..1); null when it comes out too weak to feel. */
export function scaleRumble(e: RumbleEffect, strength: number): RumbleEffect | null {
  const k = clamp01(strength);
  if (k <= 0.01) return null;
  return { strong: r2(e.strong * k), weak: r2(e.weak * k), ms: e.ms };
}

/** The parts of a Gamepad that can rumble (both API shapes), so tests pass a stub. */
export interface RumblePad {
  vibrationActuator?: { playEffect?(type: string, params: Record<string, number>): unknown; effects?: readonly string[] } | null;
  hapticActuators?: ReadonlyArray<{ pulse?(value: number, ms: number): unknown }> | null;
}

/** Plays one effect on a pad. Returns false when the pad has no actuator. Never throws, and swallows a rejected promise. */
export function playRumble(pad: RumblePad | null, e: RumbleEffect): boolean {
  if (!pad) return false;
  const quiet = (r: unknown): void => {
    if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch(() => undefined);
  };
  try {
    const va = pad.vibrationActuator;
    if (va && typeof va.playEffect === 'function' && (!va.effects || va.effects.includes('dual-rumble'))) {
      quiet(va.playEffect('dual-rumble', { startDelay: 0, duration: e.ms, strongMagnitude: e.strong, weakMagnitude: e.weak }));
      return true;
    }
    const h = pad.hapticActuators?.[0];
    if (h && typeof h.pulse === 'function') {
      quiet(h.pulse(Math.max(e.strong, e.weak), e.ms));
      return true;
    }
  } catch {
    /* an actuator that throws is treated as none */
  }
  return false;
}

export interface RumbleOptions {
  /** The pad used last (a fresh Gamepad), or null. */
  pad(): RumblePad | null;
  /** True while the player is on the pad (not the keyboard). */
  padActive(): boolean;
  enabled(): boolean;
  strength(): number;
  /** The rat's feet, for the stomp distance. */
  playerFeet(): Vec3Tuple | null;
  /** The landing that just happened (height in m, kind), read when the player leaves the air. */
  landing(): { height: number; kind: string } | null;
  /** Wall clock in ms (dedupes a hit reported twice). */
  now(): number;
}

export interface RumbleLogEntry {
  cause: RumbleCause;
  strong: number;
  weak: number;
  ms: number;
  /** False when the pad had no actuator. */
  played: boolean;
}

export class RumbleSystem {
  /** Last effects asked for (newest last, at most 20), for `debug.ui('state')` and tests. */
  readonly log: RumbleLogEntry[] = [];
  /** Effects skipped because rumble is off or the keyboard is in use. */
  skipped = 0;
  /** Effects that reached an actuator. */
  played = 0;
  private lastHitAt = -1e9;
  private readonly offs: Array<() => void>;

  constructor(bus: EventBus<GameEvents>, private readonly o: RumbleOptions) {
    this.offs = [
      bus.on('player:mode', (e) => {
        if (e.from !== 'air' || e.to === 'air' || !e.reason.startsWith('land')) return;
        const l = o.landing();
        if (!l || l.kind === 'knockout') return; // the knockout event plays its own
        const eff = landingRumble(l.height, l.kind);
        if (eff) this.fire('landing', eff);
      }),
      bus.on('player:knockout', (e) => {
        if (e.cause === 'fall') this.fire('landing', landingRumble(e.height, 'knockout') as RumbleEffect);
        else this.fire('hit', HIT_RUMBLE);
      }),
      bus.on('ai:attack', (e) => {
        if (e.phase !== 'contact') return;
        if (e.hit) return this.hit();
        const feet = o.playerFeet();
        if (!feet || !e.spot) return;
        const eff = stompRumble(Math.hypot(e.spot[0] - feet[0], e.spot[2] - feet[2]));
        if (eff) this.fire('stomp', eff);
      }),
      bus.on('ai:caught', () => this.hit()),
      // P3-006: a lost pip; the last one is the knock out's own buzz. A contact hit just felt is not felt twice.
      bus.on('player:hurt', (e) => {
        if (e.knockout || this.o.now() - this.lastHitAt < 400) return;
        this.fire('hurt', HURT_RUMBLE);
      }),
      bus.on('ai:state', (e) => {
        if (e.to === 'alert' && e.from !== 'alert' && e.from !== 'chase') this.fire('detection', DETECTION_RUMBLE);
      }),
      bus.on('pup:state', (e) => {
        if (e.event === 'woke') this.fire('detection', DETECTION_RUMBLE);
      }),
    ];
  }

  private hit(): void {
    const t = this.o.now();
    if (t - this.lastHitAt < 400) return; // contact with hit, then caught: one buzz
    this.lastHitAt = t;
    this.fire('hit', HIT_RUMBLE);
  }

  /** Plays `e` (scaled by the strength setting) when rumble is on and the pad is in use. */
  fire(cause: RumbleCause, e: RumbleEffect): boolean {
    if (!this.o.enabled() || !this.o.padActive()) {
      this.skipped++;
      return false;
    }
    const s = scaleRumble(e, this.o.strength());
    if (!s) {
      this.skipped++;
      return false;
    }
    const played = playRumble(this.o.pad(), s);
    if (played) this.played++;
    this.log.push({ cause, ...s, played });
    if (this.log.length > 20) this.log.shift();
    return played;
  }

  describe(): { played: number; skipped: number; last: RumbleLogEntry | null; log: RumbleLogEntry[] } {
    return { played: this.played, skipped: this.skipped, last: this.log.at(-1) ?? null, log: this.log.map((l) => ({ ...l })) };
  }

  dispose(): void {
    for (const off of this.offs) off();
  }
}
