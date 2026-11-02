import type * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { FightTarget } from '../../systems/fight';
import type { ActorOccluder } from '../../render/actorOccluders';
import { installOccluderDither } from '../../render/occluderDither';
import { isKnownWord } from '../../world/signage/words';
import { isFacePreset } from '../rat';
import type { BossHud } from '../../ui/hud/bossBar';
import { GonzoActor, type GonzoEnv, type GonzoSpec } from './gonzoActor';
import { maxTicks } from './gonzoHealth';
import { GONZO_MOVES, type GonzoMove } from './tuning';

/** Gonzo's names on the boss bar (STORY.md cast: Gonzo, 権三; the Japanese only while the word list has it). */
export const GONZO_NAME = { en: 'Gonzo', ja: '権三' } as const;

export interface BossHostEnv extends GonzoEnv {
  /** Joins a fight target to the region's list (Haru's bite and lunge); returns the remover. */
  addTarget(t: FightTarget): () => void;
  /** Compiles programs for these objects now (`RenderSystem.holdPrograms`): the hidden effects too. */
  warm(objects: readonly THREE.Object3D[]): void;
  /** A region anchor's pose, or null. */
  anchor(name: string): { pos: Vec3Tuple; yaw: number } | null;
}

/**
 * P5-025 the region's boss (one Gonzo at a time): spawns him (`ActorSpawn` kind `gonzo` or staging), joins him to the
 * fight targets, steps and draws him, feeds the boss bar, and runs the debug `region('gonzo', ...)` staging ops.
 */
export class BossHost {
  gonzo: GonzoActor | null = null;
  private removeTarget: (() => void) | null = null;

  constructor(private readonly env: BossHostEnv) {}

  spawnGonzo(spec: GonzoSpec): GonzoActor {
    this.removeGonzo();
    const g = new GonzoActor(spec, this.env);
    installOccluderDither(g.object);
    void g.occluder;
    this.removeTarget = this.env.addTarget(g);
    this.env.warm([g.object, ...g.warmParts]);
    this.gonzo = g;
    return g;
  }

  /** Resolves an ActorSpawn's place (an anchor name or a point and a yaw); null when the anchor is missing. */
  spawnFrom(s: { id: string; at: string | { pos: Vec3Tuple; yaw: number }; fight?: boolean }): GonzoActor | null {
    const at = typeof s.at === 'string' ? this.env.anchor(s.at) : s.at;
    if (!at) return null;
    return this.spawnGonzo({ id: s.id, at: at.pos, yaw: at.yaw, ...(s.fight ? { fight: true } : {}) });
  }

  removeGonzo(): void {
    this.removeTarget?.();
    this.removeTarget = null;
    this.gonzo?.dispose();
    this.gonzo = null;
  }

  step(dt: number): void {
    this.gonzo?.step(dt);
  }

  sync(alpha: number, animDt: number): void {
    this.gonzo?.sync(alpha, animDt);
  }

  occluders(out: ActorOccluder[]): void {
    if (this.gonzo) out.push(this.gonzo.occluder);
  }

  /** The boss bar: only while his fight is on (beaten, the bar stays empty until the fight ends). */
  hud(): BossHud | null {
    const g = this.gonzo;
    if (!g || !g.fightOn) return null;
    const h = g.health;
    return { id: g.id, name: GONZO_NAME.en, ja: isKnownWord(GONZO_NAME.ja) ? GONZO_NAME.ja : null, bars: h.bars, perBar: h.perBar, ticks: Math.max(0, Math.min(maxTicks(h), h.ticks)), stunned: g.stunned() };
  }

  /**
   * Debug `region('gonzo', {op, ...})` (staging, never for the autopilot). No op (or `info`): his snapshot or null.
   * `spawn {at: [x, y, z] | anchor, yaw, id, fight}`, `remove`, `place {at, yaw}`, `move {move: charge|slam|roar|throw|bite,
   * yaw, to}`, `walk {to}`, `idle`, `react {kind: stun|stagger|fall, sec, parried}`, `hit {kind: bite|lunge}` (as Haru's,
   * through `takeHit`), `health {ticks | bars, wallStuns}`, `face {preset | null}`, `fight {on}`, `probe` (the drawn pose: floor gaps, the raised paw), `seek {sec}` (steps him
   * alone on 1/60 s steps: stills of a move's later frames).
   */
  command(a: Record<string, unknown>): unknown {
    const op = typeof a['op'] === 'string' ? a['op'] : 'info';
    const vec = (v: unknown): Vec3Tuple | null => (Array.isArray(v) && v.length >= 3 ? [Number(v[0]), Number(v[1]), Number(v[2])] : null);
    if (op === 'spawn') {
      const anchor = typeof a['anchor'] === 'string' ? this.env.anchor(a['anchor']) : typeof a['at'] === 'string' ? this.env.anchor(a['at']) : null;
      const at = vec(a['at']) ?? anchor?.pos ?? null;
      if (!at) return { error: 'spawn needs at: [x, y, z] or an anchor' };
      const g = this.spawnGonzo({ id: typeof a['id'] === 'string' ? a['id'] : 'gonzo', at, yaw: typeof a['yaw'] === 'number' ? a['yaw'] : (anchor?.yaw ?? 0), ...(a['fight'] === true ? { fight: true } : {}) });
      return g.info();
    }
    if (op === 'remove') {
      this.removeGonzo();
      return null;
    }
    const g = this.gonzo;
    if (!g) return op === 'info' ? null : { error: 'no gonzo' };
    switch (op) {
      case 'place': {
        const at = vec(a['at']);
        if (at) g.place(at, typeof a['yaw'] === 'number' ? a['yaw'] : g.heading);
        break;
      }
      case 'move': {
        const m = a['move'];
        if (typeof m !== 'string' || !(GONZO_MOVES as readonly string[]).includes(m)) return { error: `move must be one of ${GONZO_MOVES.join(', ')}` };
        const to = vec(a['to']);
        const ok = g.startMove(m as GonzoMove, { ...(typeof a['yaw'] === 'number' ? { yaw: a['yaw'] } : {}), ...(to ? { to } : {}) });
        if (!ok) return { error: `cannot start ${m} now (${g.currentAct})`, info: g.info() };
        break;
      }
      case 'walk': {
        const to = vec(a['to']);
        if (to) g.walk(to);
        break;
      }
      case 'idle':
        g.idle();
        break;
      case 'react': {
        const k = a['kind'];
        if (k === 'stun' || k === 'stagger' || k === 'fall') g.react(k, { ...(typeof a['sec'] === 'number' ? { sec: a['sec'] } : {}), ...(a['parried'] === true ? { parried: true } : {}) });
        break;
      }
      case 'hit': {
        const kind = a['kind'] === 'lunge' ? 'lunge' : 'bite';
        const b = g.body();
        const landed = g.takeHit({ by: 'haru', kind, n: kind === 'lunge' ? 2 : 1, dir: [0, 1], knock: 0, stagger: kind === 'lunge' ? 1 : 0.4, pos: [...b.pos] });
        return { landed, info: g.info() };
      }
      case 'health': {
        const ticks = typeof a['ticks'] === 'number' ? a['ticks'] : typeof a['bars'] === 'number' ? a['bars'] * g.health.perBar : null;
        g.setHealth(ticks, typeof a['wallStuns'] === 'number' ? a['wallStuns'] : null);
        break;
      }
      case 'face': {
        const p = a['preset'];
        g.forceFace(typeof p === 'string' && isFacePreset(p) ? p : null);
        break;
      }
      case 'fight':
        g.fightOn = a['on'] !== false;
        break;
      case 'probe':
        return { ...g.probe(), info: g.info() };
      case 'seek': {
        const sec = typeof a['sec'] === 'number' ? Math.max(0, Math.min(10, a['sec'])) : 0;
        for (let t = 0; t < sec - 1e-9; t += 1 / 60) g.step(1 / 60);
        break;
      }
      default:
        break;
    }
    return g.info();
  }

  dispose(): void {
    this.removeGonzo();
  }
}
