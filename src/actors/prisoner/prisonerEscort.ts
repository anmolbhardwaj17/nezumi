import type { Vec3Tuple } from '../../core/events';
import type { EscortEnv } from '../ai/escort';
import { COSMETIC_MAKERS } from '../rat';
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
  /** P6-026: the HUD's "n of 8 with you" chip stands for this line (M46's rats on the boat follow nobody). */
  readonly chip: boolean;
  /** Rats whose release beat is playing (`gnaw:rescue`). */
  private readonly released = new Set<string>();

  constructor(
    spec: PupSquadSpec,
    private readonly world: EscortEnv,
    /** The belt under a point (the runtime's `BeltField`), or none. */
    beltAt: ((pos: Vec3Tuple) => LineBelt | null) | null = null,
  ) {
    super(spec, world, PRISONER_KIND);
    this.chip = spec.noChip !== true;
    this.line.beltAt = beltAt;
    // P6-022: the Dobu-kai rats speak M44's `dobu_grunt` lines (`speakers.ts` reads the tag).
    spec.pups.slice(0, PRISONERS.max).forEach((p, i) => {
      const look = p.rat ?? PRISONER_LOOKS[(p.look ?? i) % PRISONER_LOOKS.length];
      const body = this.bodies.get(p.id);
      if (body && look?.id?.startsWith('prisoner_dobu')) body.object.userData['speaker'] = 'dobu_grunt';
      // P6-026: Tetsu on the Kujo boat, his own rat in the line: he speaks in person.
      if (body && look?.id === 'tetsu') {
        body.object.userData['speaker'] = 'tetsu';
        body.model.setCosmetic('body', COSMETIC_MAKERS.haori());
      }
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

  /** P6-026: an authored run for a rat out of its cage (`PupLine.run`). */
  run(id: string, path: Parameters<PrisonerEscortSystem['line']['run']>[1], speed: number, endYaw: number): boolean {
    return this.line.run(id, path, speed, endYaw);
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
