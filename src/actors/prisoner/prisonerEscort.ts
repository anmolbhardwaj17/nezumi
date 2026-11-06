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
  constructor(
    spec: PupSquadSpec,
    private readonly world: EscortEnv,
    /** The belt under a point (the runtime's `BeltField`), or none. */
    beltAt: ((pos: Vec3Tuple) => LineBelt | null) | null = null,
  ) {
    super(spec, world, PRISONER_KIND);
    this.line.beltAt = beltAt;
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
