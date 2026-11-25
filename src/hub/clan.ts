import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import { COSMETIC_MAKERS, RAT_VARIANTS, RatAnimator, RatModel, VARIANT_OUTFITS, type Cosmetic, type RatParams, type SocketName } from '../actors/rat';
import type { ColliderDesc } from '../physics/colliders';
import { DEN_HUB, NESTS } from '../world/regions/den/layout';
import { HARU_NEST_SCALE, NEST } from '../world/regions/den/nest';
import type { ShotClutter } from './denHubLogic';
import { castLook } from '../narrative/cutsceneCast';
import { ratShapeAhead } from '../actors/rat/ratShapeAhead';
import { resolveRatParams } from '../actors/rat/params';

/** Who stands where in the den hub (P2-026). */
export type ClanId = 'ginko' | 'miso' | 'tetsu';

export interface ClanSpec {
  id: ClanId;
  name: string;
  look: keyof typeof RAT_VARIANTS | Partial<RatParams>;
  cosmetics: Array<[SocketName, () => Cosmetic]>;
  /** Feet position (world meters) and facing (yaw 0 faces +z). */
  pos: Vec3Tuple;
  yaw: number;
  /** Talk reach from Haru's feet (m). */
  talkRadius: number;
  /** Reared up on the hind legs (the rear_up clip; nobody uses it yet: on a still rat it lifts the paws oddly). */
  rear?: boolean;
}

/** A variant's own outfit as clan cosmetics (P2-141). */
const outfit = (id: keyof typeof RAT_VARIANTS): Array<[SocketName, () => Cosmetic]> => (VARIANT_OUTFITS[id] ?? []).map(([slot, c]) => [slot, COSMETIC_MAKERS[c]]);

/** The clan at their den spots (anchors `hub_ginko`, `hub_miso`, `hub_tetsu` in den/layout.ts). */
export const CLAN: readonly ClanSpec[] = [
  { id: 'ginko', name: 'Ginko', look: 'ginko', cosmetics: [['earL', COSMETIC_MAKERS.earring]], pos: [DEN_HUB.ginko.x, DEN_HUB.ginko.y, DEN_HUB.ginko.z], yaw: DEN_HUB.ginko.yaw, talkRadius: 0.55 },
  // P2-141: her own variant (round, old, flour dusted) with her napkin apron and spectacles.
  { id: 'miso', name: 'Obaa Miso', look: 'miso', cosmetics: outfit('miso'), pos: [DEN_HUB.miso.x, DEN_HUB.miso.y, DEN_HUB.miso.z], yaw: DEN_HUB.miso.yaw, talkRadius: 0.5 },
  { id: 'tetsu', name: 'Tetsu', look: 'tetsu', cosmetics: [['body', COSMETIC_MAKERS.haori]], pos: [DEN_HUB.tetsu.x, DEN_HUB.tetsu.y, DEN_HUB.tetsu.z], yaw: DEN_HUB.tetsu.yaw, talkRadius: 0.5 },
];

/**
 * P6-010: the clan specs for a den hub visit: only the members standing in the den (`denClanIds`: Tetsu is gone from M41
 * done until the ending), Ginko in Tetsu's haori (cut for her) once the ending handed it over (`denLook.ginkoHaori`).
 * P6-040: from then on Tetsu is home as an elder without it (he gave it to her in CH5_end); P7-169 draws him as the elder.
 */
export function clanFor(ids: readonly ClanId[], look: { ginkoHaori: boolean }): ClanSpec[] {
  return CLAN.filter((c) => ids.includes(c.id)).map((c) => {
    if (!look.ginkoHaori) return c;
    // P7-216: she is the oyabun now: her silver coat (`ginko_oyabun`, the same shape, so her haori cut fits).
    if (c.id === 'ginko') return { ...c, look: 'ginko_oyabun', cosmetics: [...c.cosmetics, ['body', COSMETIC_MAKERS.haoriGinko] as [SocketName, () => Cosmetic]] };
    // P7-169: and he is the elder (`tetsu_elder`: grizzled face, white brows, the stoop and the slow idle).
    if (c.id === 'tetsu') return { ...c, look: 'tetsu_elder', cosmetics: c.cosmetics.filter(([slot]) => slot !== 'body') };
    return c;
  });
}

/**
 * P4-074: a body for a mission's cast rat (`MissionDef.cast`): the den clan's look for Ginko, Miso and Tetsu, any other rat
 * variant (Kobu, Denki) with its own outfit. Null for a name that is no rat variant.
 */
/** P7-114: the look `castMember(who)` draws (its body can be meshed in a worker ahead), or null. */
export function memberLook(who: string): ClanSpec['look'] | null {
  return CLAN.find((c) => c.id === who)?.look ?? castLook(who);
}

export function castMember(who: string): ClanMember | null {
  const base = CLAN.find((c) => c.id === who);
  if (base) return new ClanMember({ ...base, pos: [...base.pos] });
  // P5-024: a Dobu-kai speaker (`dobu_envoy`) draws the Dobu-kai look (`castLook`); the body is named after the speaker.
  const look = castLook(who);
  if (!look) return null;
  // The spec id names the body (`clan_<who>`, the dialogue speaker it draws); only the hub's own three are ClanIds.
  return new ClanMember({ id: who as ClanId, name: who, look, cosmetics: outfit(look), pos: [0, 0, 0], yaw: 0, talkRadius: 0.5 });
}

/** P7-406: the longest `castMemberAhead` waits for its body's worker (a slow worker never holds the cover). */
const CAST_SHAPE_WAIT_MS = 1500;

/**
 * P7-406: `castMember(who)` made ahead under a cover: its body meshed in the rat shape worker, then each outfit piece in a
 * frame of its own (`next`), then the member. The same member `castMember` makes (one shape function, the same pieces); on
 * the main thread it was one 0.3 s task at a mission's start (M01's results Next to M02, just before the den's dip load).
 */
export async function castMemberAhead(who: string, next: () => Promise<void>): Promise<ClanMember | null> {
  const base = CLAN.find((c) => c.id === who);
  const look = base?.look ?? castLook(who);
  const own = base ? null : castLook(who);
  if (!look || (!base && !own)) return null;
  const shape = ratShapeAhead(resolveRatParams(typeof look === 'string' ? look : { ...look })).catch(() => false);
  await Promise.race([shape, new Promise((r) => setTimeout(r, CAST_SHAPE_WAIT_MS))]);
  const pieces: Array<[SocketName, () => Cosmetic]> = [];
  for (const [slot, make] of base ? base.cosmetics : own ? outfit(own) : []) {
    await next();
    const piece = make();
    pieces.push([slot, () => piece]);
  }
  await next();
  if (base) return new ClanMember({ ...base, pos: [...base.pos], cosmetics: pieces });
  return new ClanMember({ id: who as ClanId, name: who, look: own ?? look, cosmetics: pieces, pos: [0, 0, 0], yaw: 0, talkRadius: 0.5 });
}

/**
 * Low clutter a talk two-shot keeps out of its foreground (denHubLogic `foregroundHits`): the receipt nests, the pups'
 * with a sleeping pup on top (scales as den/index.ts places them).
 */
export const TALK_CLUTTER: readonly ShotClutter[] = [
  ...NESTS.pups.map((n) => ({ x: n.x, z: n.z, r: NEST.radius * 0.62, h: 0.08 })),
  { x: NESTS.haru.x, z: NESTS.haru.z, r: NEST.radius * HARU_NEST_SCALE, h: 0.06 },
  ...NESTS.extra.map((n) => ({ x: n.x, z: n.z, r: NEST.radius * 0.8, h: 0.06 })),
];

/** Haru within this distance (m) gets looked at. */
const LOOK_RANGE = 1.3;

/**
 * One clan member standing in the den: the shared rat model and animator (idle, blinking, sniffing), a head that turns to
 * Haru when he comes close, and a solid box so Haru walks round the body instead of through it.
 */
export class ClanMember {
  readonly model: RatModel;
  readonly anim: RatAnimator;
  readonly object: THREE.Object3D;
  private readonly look = new THREE.Vector3();
  private looking = false;

  constructor(readonly spec: ClanSpec) {
    this.model = new RatModel(typeof spec.look === 'string' ? spec.look : { ...spec.look });
    this.anim = new RatAnimator(this.model, spec.pos[0] * 3.1 + spec.pos[2]);
    for (const [slot, make] of spec.cosmetics) this.model.setCosmetic(slot, make());
    this.object = this.model.object;
    this.object.name = `clan_${spec.id}`;
    this.object.position.set(...spec.pos);
    this.object.rotation.y = spec.yaw;
    // Small actors in a candle lit room: no shadow casting (as the pups), so a rat never darkens a whole nest.
    this.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.castShadow = false;
    });
    this.object.updateMatrixWorld(true);
    // Settle into the idle pose (feet planted, tail down) before the first frame is drawn.
    for (let i = 0; i < 60; i++) this.anim.update(1 / 60, { speed: 0, forced: 'idle', rear: spec.rear === true });
  }

  /**
   * Where the Talk prompt sits: about head high, so the pill floats over the head. The interact reach also measures height
   * from Haru's feet to this point (`INTERACT.heightReach`, 0.2 m), so it stays low enough for Tetsu up on his mat.
   */
  talkPoint(): Vec3Tuple {
    const s = this.model.params.scale;
    return [this.spec.pos[0], this.spec.pos[1] + 0.09 * s, this.spec.pos[2]];
  }

  /** A box round the body (feet to back, nose to rump), turned with the rat. */
  collider(): ColliderDesc {
    const s = this.model.params.scale;
    const b = this.model.params.build;
    const [x, y, z] = this.spec.pos;
    const half: [number, number, number] = [0.04 * s * b, 0.045 * s, 0.1 * s];
    return { shape: 'box', pos: [x, y + half[1], z], half, yaw: this.spec.yaw, tag: 'hub_clan', surface: 'cloth' };
  }

  /**
   * P4-074: stands the body somewhere else (a mission's cast, `MissionDef.cast`): feet `pos`, facing `yaw`, the idle pose
   * settled again. The talk point and the collider follow.
   */
  place(pos: Vec3Tuple, yaw: number): void {
    this.spec.pos = [...pos];
    this.spec.yaw = yaw;
    this.object.position.set(...pos);
    this.object.rotation.set(0, yaw, 0);
    this.object.updateMatrixWorld(true);
    this.anim.snap();
    this.anim.look.target = null;
    this.looking = false;
    for (let i = 0; i < 30; i++) this.anim.update(1 / 60, { speed: 0, forced: 'idle', rear: this.spec.rear === true });
  }

  /**
   * One sim step: idle life, and the head turns to Haru while he is close. `shot` (P7-293): a talk two-shot or a line on
   * screen owns the heads, so the idle's head settle and beats fade out (the breath stays), as for a cutscene's cast.
   */
  step(dt: number, haru: Vec3Tuple | null, shot = false): void {
    const [x, , z] = this.spec.pos;
    const near = haru !== null && Math.hypot(haru[0] - x, haru[2] - z) < LOOK_RANGE;
    if (near && haru) {
      this.look.set(haru[0], haru[1] + 0.05, haru[2]);
      this.anim.look.target = this.look;
    } else if (this.looking) this.anim.look.target = null;
    this.looking = near;
    this.anim.update(dt, { speed: 0, forced: 'idle', rear: this.spec.rear === true, shot });
  }

  dispose(): void {
    this.object.removeFromParent();
    this.model.dispose();
  }
}
