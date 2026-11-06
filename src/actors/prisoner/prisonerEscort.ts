import type { Vec3Tuple } from '../../core/events';
import type { EscortEnv } from '../ai/escort';
import { PupEscortSystem, type EscortLineKind, type PupSquadSpec } from '../pup/pupEscort';
import type { LineBelt, PupEvent } from '../pup/pupLine';
import { PRISONER_LINE, PRISONER_LOOKS, PRISONERS } from './prisonerLine';

/**
 * Mass escort in the world (P6-019): the group escort of `pupEscort.ts` with eight grown rats. The region runtime owns one
 * (`spawnPrisoners`, `region('prisoners', {op})`), steps it after Haru, gives the guards its rats as `taken` escort targets (a grab
 * is `escort:grabbed` plus the mission's `pup_lost`) and the hazard system its rats as actors (`gas:contact` runs one back to where
 * it started). Bus out: `prisoners:state`, `prisoners:called`, `prisoners:ride`. A rat can start caged: `free` opens its cage.
 */

const PRISONER_KIND: EscortLineKind = {
  max: PRISONERS.max,
  looks: PRISONER_LOOKS,
  line: PRISONER_LINE,
  squeak: 'sfx_kobu_squeak',
  noSitLook: true,
  emitState: (bus, e) => bus.emit('prisoners:state', e),
  emitCalled: (bus, e) => bus.emit('prisoners:called', e),
};

export class PrisonerEscortSystem extends PupEscortSystem {
  /** Rats whose release beat is playing (`gnaw:rescue`). */
  private readonly released = new Set<string>();

  constructor(
    spec: PupSquadSpec,
    private readonly world: EscortEnv,
    /** The belt under a point (the runtime's `BeltField`), or none. */
    beltAt: ((pos: Vec3Tuple) => LineBelt | null) | null = null,
  ) {
    super(spec, world, PRISONER_KIND);
    this.line.beltAt = beltAt;
    // P6-022: the Dobu-kai rats speak M44's `dobu_grunt` lines (`speakers.ts` reads the tag).
    spec.pups.slice(0, PRISONERS.max).forEach((p, i) => {
      const look = PRISONER_LOOKS[(p.look ?? i) % PRISONER_LOOKS.length];
      const body = this.bodies.get(p.id);
      if (body && look?.id?.startsWith('prisoner_dobu')) body.object.userData['speaker'] = 'dobu_grunt';
    });
    // P6-022: a cage's rescue gnaw (`Gnawable.rescue`): the release opens the rat's cage; its beat ends at Haru's side, its new home.
    this.offs.push(
      world.bus.on('gnaw:rescue', (e) => {
        if (e.phase !== 'release' || !this.bodies.has(e.who)) return;
        this.line.free([e.who]);
        this.released.add(e.who);
      }),
    );
  }

  override step(dt: number): void {
    super.step(dt);
    for (const id of this.released) {
      const body = this.bodies.get(id);
      if (body?.rescuing) continue;
      this.released.delete(id);
      if (!body) continue;
      const at = body.standing;
      this.line.rehome(id, at.pos, at.yaw);
    }
  }

  protected override onRide(e: Extract<PupEvent, { kind: 'ride' }>): void {
    this.world.bus.emit('prisoners:ride', { id: e.id, belt: e.belt, phase: e.phase, pos: e.pos });
  }

  /** Opens these cages (none named: all). Returns the ids let out. */
  free(ids?: readonly string[]): string[] {
    return this.line.free(ids);
  }

  /** Where a rat stands (a cage rescue's `VerbContext.ratPos`), or null. */
  posOf(id: string): Vec3Tuple | null {
    return this.line.all.find((p) => p.id === id)?.pos ?? null;
  }
}
