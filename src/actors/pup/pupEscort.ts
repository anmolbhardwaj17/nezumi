import type { Vec3Tuple } from '../../core/events';
import type { ActorOccluder } from '../../render/actorOccluders';
import { installOccluderDither } from '../../render/occluderDither';
import { RAT_VARIANTS, RatModel, type RatParams } from '../rat';
import { EscortSystem, type EscortEnv, type EscortSqueakSfx, type EscortView } from '../ai/escort';
import type { EscortPayload } from '../ai/escort';
import { PupLine, type LineConfig, type PupCounts, type PupEvent, type PupSpot, type PupState } from './pupLine';

/**
 * Group escort in the world (P3-016): the pure line (`pupLine.ts`, the rules are in its header) and one drawn pup per
 * place in it. Each pup is an escort body (`EscortSystem`, driven from outside) with its own look (`PUP_LOOKS`), so it
 * walks, crawls through a squeeze and hops with the same replayed motion as Kobu, sits up on its haunches while it waits
 * and is hidden once lost. The region runtime steps it after Haru (`step`), draws it per frame (`sync`) and gives the
 * guards its pups as escort targets (`views`, `GuardEnv.escorts`); a caught pup is taken (`escort:grabbed`).
 *
 * Bus in: `noise:emit` kind `squeak` from the player (calls the pups within 6 m), `gas:contact {actorId}` (the hazard
 * system's gas clouds, P3-007: that pup runs home), `escort:grabbed` (that pup is lost). Bus out: `pups:state`,
 * `pups:called`, and a left behind pup's squeak (`escort:squeak`, the HUD's direction hint, `sfx_pup_squeak`).
 */

/**
 * P6-054: a rat of a line whose body (`over` m over its feet) comes nearer the drawn lens than `r` m is not drawn until it is `show` m
 * away (the band stops a rat on the edge flickering). A rat of the line hops and walks where it likes, so nothing else can keep it out
 * of a camera on Haru's heels; a body against the lens is the worst thing in the frame. Drawn again the frame it is clear.
 */
export const LENS_HIDE = { r: 0.16, show: 0.19, over: 0.05 } as const;

/** P6-054 negative control (`region('lensHideOff')`, prisoner_lens_hide): no rat is ever hidden. */
export const lensHideDebug = { off: false };

/** P6-054: whether a rat at `dist` m from the lens stays hidden, given whether it is hidden now (`LENS_HIDE`). */
export function lensHideNext(hidden: boolean, dist: number): boolean {
  return dist < (hidden ? LENS_HIDE.show : LENS_HIDE.r);
}

/** Four pup looks: small rats on Kobu's build, four furs (the den's three sleepers and a dark one with a pale belly). */
export const PUP_LOOKS: ReadonlyArray<Partial<RatParams>> = [
  { ...RAT_VARIANTS.kobu, id: 'pup_a', fur: 0xa8967f, belly: 0xc9b8a2, scale: 0.6, seed: 53 },
  { ...RAT_VARIANTS.kobu, id: 'pup_b', fur: 0xb89c80, belly: 0xd4c0a6, scale: 0.64, earSize: 1.32, seed: 60 },
  { ...RAT_VARIANTS.kobu, id: 'pup_c', fur: 0x8d8379, belly: 0xb9afa5, scale: 0.58, snout: 0.74, seed: 67 },
  { ...RAT_VARIANTS.kobu, id: 'pup_d', fur: 0x5e5049, belly: 0xd8cec2, scale: 0.62, tailLength: 0.98, seed: 74 },
];

/**
 * P3-031: makes each look's body shape now (the SDF mesh is about 0.4 s a look and cached for the session, `ratShapeFor`), so
 * a later spawn of those pups is quick. A region build hook calls it behind the loading screen (`BuiltRegion.prebuildRats`).
 */
export function prebuildRatLooks(looks: ReadonlyArray<Partial<RatParams>>): number {
  let n = 0;
  for (const look of looks) {
    new RatModel({ ...look }).dispose();
    n++;
  }
  return n;
}

export interface PupSquadSpec {
  /** One entry per pup (at most four): id, nest (feet) and heading. P6-026: `rat`: its own look in place of the list's (M46's Tetsu). */
  pups: ReadonlyArray<PupSpot & { look?: number; rat?: Partial<RatParams> }>;
  /**
   * P3-031: the pups start in the line behind Haru, already with him (no squeak needed): a mission carrying the line over a
   * region link spawns them behind him with their "nest" where they stand (M16 in the den).
   */
  follow?: boolean;
  /** P6-026: no HUD count for this line. */
  noChip?: boolean;
}

export interface PupInfo {
  id: string;
  state: PupState;
  pos: Vec3Tuple;
  yaw: number;
  /** In the line, and its place there (0 right behind Haru), or -1. */
  place: number;
  /** The follower's own state (follow, wait, blocked) and the verb it replays. */
  follower: string;
  verb: string;
  gap: number;
  speed: number;
  light: number;
  /** Why the trail ahead of it is blocked for a pup (no climb, too high ...), the last few. */
  blockedBy: string[];
}

const r3 = (v: readonly number[]): Vec3Tuple => [Number((v[0] ?? 0).toFixed(3)), Number((v[1] ?? 0).toFixed(3)), Number((v[2] ?? 0).toFixed(3))];

/**
 * P6-019: what differs from one group escort to another (the prisoners of `prisonerEscort.ts`): how many, their looks, the line's
 * rules, their squeak and their bus events. Default: the pups.
 */
export interface EscortLineKind {
  max: number;
  looks: ReadonlyArray<Partial<RatParams>>;
  line?: LineConfig;
  squeak: EscortSqueakSfx;
  noSitLook?: boolean;
  emitState(bus: EscortEnv['bus'], e: { id: string; from: string; to: string }): void;
  emitCalled(bus: EscortEnv['bus'], e: { ids: string[]; pos: Vec3Tuple }): void;
}

const PUP_KIND: EscortLineKind = {
  max: 4,
  looks: PUP_LOOKS,
  squeak: 'sfx_pup_squeak',
  emitState: (bus, e) => bus.emit('pups:state', e),
  emitCalled: (bus, e) => bus.emit('pups:called', e),
};

export class PupEscortSystem {
  readonly line: PupLine<EscortPayload>;
  protected readonly bodies = new Map<string, EscortSystem>();
  protected readonly offs: Array<() => void> = [];
  private readonly log: PupEvent[] = [];

  constructor(
    spec: PupSquadSpec,
    private readonly env: EscortEnv,
    private readonly kind: EscortLineKind = PUP_KIND,
  ) {
    const spots = spec.pups.slice(0, kind.max);
    this.line = new PupLine<EscortPayload>(spots, kind.line);
    spots.forEach((p, i) => {
      const look = p.rat ?? (kind.looks[(p.look ?? i) % kind.looks.length] as Partial<RatParams>);
      const body = new EscortSystem({ id: p.id, at: p.nest, yaw: p.yaw, look, external: true, squeakSfx: kind.squeak, taken: true, ...(kind.noSitLook ? { noSitLook: true } : {}) }, env);
      this.bodies.set(p.id, body);
      // The see-through dither on its materials now (they compile once), and its camera occluder boxes fitted here.
      installOccluderDither(body.object);
      void body.occluder;
      // Room behind its leader after a teleport, and a free sidestep: the body's own world checks.
      const f = this.line.follower(p.id);
      if (f) f.world = body.follower.world;
    });
    const lead = spec.follow ? env.leader() : null;
    if (lead) this.line.gather(spots.map((p) => p.id), lead.pos);
    this.offs.push(
      env.bus.on('noise:emit', (n) => {
        if (n.kind !== 'squeak' || n.source !== 'player') return;
        const ids = this.line.squeak(n.pos, env.leader()?.pos ?? n.pos);
        if (ids.length > 0) kind.emitCalled(env.bus, { ids, pos: [...n.pos] });
      }),
      env.bus.on('gas:contact', (e) => void this.line.gas(e.actorId)),
      env.bus.on('escort:grabbed', (e) => void this.line.grab(e.id)),
    );
  }

  /** One sim step, after Haru's: the line moves, every body takes its pup's step. */
  step(dt: number): void {
    const events = this.line.step(dt, this.env.leader());
    for (const p of this.line.all) {
      const body = this.bodies.get(p.id);
      if (!body) continue;
      body.setRide(p.belt?.velocity ?? null, dt);
      body.apply(p.out, dt);
      body.setSitting(p.state === 'sit' || p.state === 'nest');
      body.setVisible(p.state !== 'lost');
    }
    for (const e of events) {
      if (e.kind === 'state') this.kind.emitState(this.env.bus, { id: e.id, from: e.from, to: e.to });
      else if (e.kind === 'squeak') this.bodies.get(e.id)?.squeak('behind');
      else if (e.kind === 'ride') this.onRide(e);
      if (e.kind !== 'called' && e.kind !== 'ride') {
        this.log.push(e);
        if (this.log.length > 64) this.log.shift();
      }
    }
  }

  /** P6-019: a rat of the line came onto a belt or left one (the owner's event). */
  protected onRide(_e: Extract<PupEvent, { kind: 'ride' }>): void {}

  /** Per render frame. */
  sync(alpha: number, animDt: number): void {
    for (const p of this.line.all) if (p.state !== 'lost') this.bodies.get(p.id)?.sync(alpha, animDt);
  }

  /** P6-054: per render frame, after the camera is placed: hides the rats against the lens (`LENS_HIDE`). */
  lensHide(lens: { x: number; y: number; z: number }): void {
    for (const b of this.bodies.values()) {
      const at = b.object.position;
      const dist = Math.hypot(at.x - lens.x, at.y + LENS_HIDE.over - lens.y, at.z - lens.z);
      b.setLensHidden(!lensHideDebug.off && lensHideNext(b.lensHidden, dist));
    }
  }

  /** P3-016: the drawn pups the follow camera sees through when one is on its line to Haru (`actorOccluders.ts`). */
  occluders(out: ActorOccluder[]): void {
    for (const b of this.bodies.values()) if (b.visible && !b.lensHidden) out.push(b.occluder);
  }

  /** What the guards' eyes read: every pup out of its nest and not lost (in the line, sitting, running home). */
  views(): EscortView[] {
    const out: EscortView[] = [];
    for (const p of this.line.all) {
      if (p.state === 'nest' || p.state === 'lost') continue;
      const v = this.bodies.get(p.id)?.view();
      if (v) out.push(v);
    }
    return out;
  }

  counts(): PupCounts {
    return this.line.counts();
  }

  /** The gas contact for one pup (the same as the `gas:contact` bus event). */
  gas(id: string): boolean {
    return this.line.gas(id);
  }

  info(): { counts: PupCounts; order: string[]; sit: PupLine['sitClock']; pups: PupInfo[]; events: Array<{ kind: string; id: string; from?: string; to?: string }> } {
    const order = [...this.line.order];
    const pups = this.line.all.map((p) => {
      const f = this.line.follower(p.id);
      const blockedBy = (f?.trail.segments ?? []).filter((s) => !s.followable).map((s) => s.why ?? 'blocked').slice(-4);
      return {
        id: p.id,
        state: p.state,
        pos: r3(p.pos),
        yaw: Number(p.yaw.toFixed(3)),
        place: order.indexOf(p.id),
        follower: p.out.state,
        verb: p.out.sample.verb,
        gap: Number(p.out.gap.toFixed(3)),
        speed: Number(p.speed.toFixed(3)),
        light: this.bodies.get(p.id)?.view()?.light ?? 0,
        /** P6-054: not drawn, right against the lens (`LENS_HIDE`). */
        lensHidden: this.bodies.get(p.id)?.lensHidden ?? false,
        blockedBy,
      };
    });
    const events = this.log.map((e) => (e.kind === 'state' ? { kind: e.kind, id: e.id, from: e.from, to: e.to } : { kind: e.kind, id: e.kind === 'squeak' ? e.id : '' }));
    return { counts: this.line.counts(), order, sit: this.line.sitClock, pups, events };
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    for (const b of this.bodies.values()) b.dispose();
    this.bodies.clear();
  }
}
