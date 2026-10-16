import * as THREE from 'three';
import type { SfxId } from '../../assets/ids.generated';
import type { EventBus, GameEvents, Vec3Tuple } from '../../core/events';
import { HumanAnimator, type HumanEvent, type HumanMotion } from './animator';
import { HumanModel, type HumanModelOptions } from './humanModel';
import type { HumanVariantId } from './params';

/** A human beat with where it happened and what it sounds like. */
export type HumanActorEvent =
  | { type: 'plant'; foot: 'L' | 'R'; pos: Vec3Tuple; sfx: SfxId; radius: number }
  | { type: 'stomp_windup'; pos: Vec3Tuple }
  | { type: 'stomp_contact'; pos: Vec3Tuple; sfx: SfxId; radius: number };

/** Hearing radius of the stomp (m) before the listener's hearing factor. */
export const STOMP_RADIUS = 6;
/** Radius multiplier when the human runs. */
export const RUN_STEP_MUL = 1.5;

/**
 * A human in the world: model, animator and the sound it makes. Every foot plant and stomp contact goes out on the bus
 * as `sfx:play` plus `noise:emit` (source `human:<variant>`, so the HUD ignores it and AI hearing can use it); the
 * windup of a stomp is only returned (the AI reads it as a warning).
 */
export class HumanActor {
  readonly model: HumanModel;
  readonly anim: HumanAnimator;
  private readonly tmp = new THREE.Vector3();
  /** Called for every event, after the bus emit. */
  onEvent: ((e: HumanActorEvent) => void) | null = null;
  constructor(readonly id: HumanVariantId, private readonly bus: EventBus<GameEvents> | null = null, timeOffset = 0, opts: HumanModelOptions = {}) {
    this.model = new HumanModel(id, opts);
    this.anim = new HumanAnimator(this.model, timeOffset);
  }

  get object(): THREE.Group {
    return this.model.object;
  }

  update(dt: number, m: HumanMotion): HumanActorEvent[] {
    const raw = this.anim.update(dt, m);
    return raw.length ? this.dispatch(raw, m) : [];
  }

  private footPos(foot: 'L' | 'R'): Vec3Tuple {
    this.model.socketWorld(foot === 'L' ? 'footL' : 'footR', this.tmp);
    return [this.tmp.x, 0, this.tmp.z];
  }

  private dispatch(raw: HumanEvent[], m: HumanMotion): HumanActorEvent[] {
    const out: HumanActorEvent[] = [];
    const v = this.model.variant;
    for (const e of raw) {
      let ev: HumanActorEvent;
      if (e.type === 'plant') {
        const radius = v.stepRadius * (m.state === 'run' ? RUN_STEP_MUL : m.state === 'turn' ? 0.5 : 1);
        ev = { type: 'plant', foot: e.foot, pos: this.footPos(e.foot), sfx: v.stepSfx, radius };
        this.bus?.emit('sfx:play', { id: ev.sfx, pos: ev.pos });
        this.bus?.emit('noise:emit', { kind: 'step', pos: ev.pos, radius, surface: 'concrete', source: `human:${this.id}` });
      } else if (e.type === 'stomp_contact') {
        const pos = this.footPos('R');
        ev = { type: 'stomp_contact', pos, sfx: 'sfx_human_stomp', radius: STOMP_RADIUS };
        this.bus?.emit('sfx:play', { id: ev.sfx, pos });
        this.bus?.emit('noise:emit', { kind: 'knock', pos, radius: STOMP_RADIUS, surface: 'concrete', source: `human:${this.id}` });
      } else {
        const p = this.model.socketWorld('footR', this.tmp);
        ev = { type: 'stomp_windup', pos: [p.x, 0, p.z] };
      }
      out.push(ev);
      this.onEvent?.(ev);
    }
    return out;
  }

  dispose(): void {
    this.anim.dispose();
    this.model.dispose();
  }
}
