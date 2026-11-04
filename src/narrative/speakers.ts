import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import { findSkinnedBody, skinnedBodyPoints } from '../ui/hud/ratBox';

/**
 * P4-074: who speaks a line and whether they are there. A line spoken in the world needs its speaker drawn near the player
 * (or near the camera, in a cutscene). Some voices are off screen by design, and their lines say so (`DialogueLine.offscreen`):
 *  - `handler`: Ginko guiding Haru on a job from a distance (STORY.md "Ginko on the job": she whispers down through the
 *    clan's pipes and vents and watches from above; the player hears her, rarely sees her).
 *  - `radio`: a voice over Denki's radio (M23 on: "Radio check! The crackle is me!", "Ginko's channel").
 *  - `narrator`: old Tetsu telling his flashback (M24, M28: the past is his story, told in the den).
 *  - `unseen`: a voice from behind a wall, a door or a grate (a shop's greeting from inside, a drinker in the bar, the
 *    kitten crying under the drain grate): heard, not seen, by the story's design.
 */
export type OffscreenWhy = 'handler' | 'radio' | 'narrator' | 'unseen';

export const OFFSCREEN_WHY: readonly OffscreenWhy[] = ['handler', 'radio', 'narrator', 'unseen'];

export const isOffscreenWhy = (v: unknown): v is OffscreenWhy => typeof v === 'string' && (OFFSCREEN_WHY as readonly string[]).includes(v);

/**
 * A spoken line counts as present when its speaker stands within this distance (m) of the player or the camera: a rat's
 * voice in the same room or alley (a talk, a taunt from a rat tailing 4 to 5 m back, Denki calling across the alley). A
 * human's, a cat's or a crow's voice carries further (`LOUD_SPEAKER_RANGE`; a guard sets it as `userData.speakerRange`).
 * The check is for a speaker who is not there at all, not for framing: talk scenes stand within 1 m.
 */
export const SPEAKER_RANGE = 8;
export const LOUD_SPEAKER_RANGE = 12;

/** Pup speakers of the writers (`pup`, `pup1` ... the loader folds pup1 to pup3 into `pup`). */
const PUP_SPEAKERS = ['pup', 'pup1', 'pup2', 'pup3', 'pup4'];

/**
 * The speaker ids an object of the scene draws, from its name (the actors' own names: `clan_<id>`, `cast_<who>`,
 * `escort_<id>`, `cat:<id>`, `karasu`, `staged_gonzo` ...) or an explicit `userData.speaker` (a guard: his archetype; a
 * rival rat: `dobu_<kind>`). Empty for anything that does not speak.
 */
export function speakerIdsOf(o: THREE.Object3D): string[] {
  const out: string[] = [];
  const tag = o.userData?.['speaker'];
  if (typeof tag === 'string') out.push(tag);
  const n = o.name;
  if (!n) return out;
  let m: RegExpExecArray | null;
  if ((m = /^(?:clan|cast|escort)_(.+)$/.exec(n))) out.push(m[1] as string);
  else if ((m = /^cat:(.+)$/.exec(n))) {
    const id = m[1] as string;
    out.push(id);
    // Shiro is `white_cat` in M23's lines and `shiro` in M30's; young Shiro is `kit_shiro`.
    if (/kit/.test(id)) out.push('kit_shiro');
    else if (/shiro/.test(id)) out.push('shiro', 'white_cat');
  } else if (n === 'karasu') out.push('karasu', 'crow');
  else if (n === 'crow') out.push('crow');
  else if (n === 'staged_gonzo') out.push('gonzo');
  // P5-033: the live boss (`BossHost`'s GonzoActor, `boss_<id>`) is Gonzo in M40's lines.
  else if (/^boss_/.test(n)) out.push('gonzo');
  else if (n === 'staged_thief') out.push('dobu_thief');
  else if ((m = /^rat:(.+)$/.exec(n))) out.push(m[1] as string);
  if (out.some((s) => /^pup/.test(s))) out.push(...PUP_SPEAKERS);
  return out;
}

const tmp = new THREE.Vector3();

/** Cats and crows: their voices carry like a human's. */
const loudByName = (n: string): boolean => n.startsWith('cat:') || n === 'karasu' || n === 'crow';

/** The nearest actor of a speaker: its distance (m) and the range its voice carries (m). */
export interface SpeakerHit {
  dist: number;
  range: number;
}

/**
 * The nearest visible actor in `root` that draws `speaker` (the one best inside its range), measured (3D) from the
 * nearest of `from`, or null when no such actor is in the scene. An object hidden (or under a hidden parent) does not count.
 */
export function nearestSpeaker(root: THREE.Object3D, speaker: string, from: readonly Vec3Tuple[]): SpeakerHit | null {
  let best: SpeakerHit | null = null;
  root.traverseVisible((o) => {
    if (!speakerIdsOf(o).includes(speaker)) return;
    const r = o.userData?.['speakerRange'];
    const range = typeof r === 'number' && r > 0 ? r : loudByName(o.name) ? LOUD_SPEAKER_RANGE : SPEAKER_RANGE;
    o.getWorldPosition(tmp);
    for (const p of from) {
      const dist = Math.hypot(tmp.x - p[0], tmp.y - p[1], tmp.z - p[2]);
      if (best === null || dist / range < best.dist / best.range) best = { dist, range };
    }
  });
  return best;
}

/**
 * P4-084: the feet of the nearest visible actor in `root` that draws `speaker`, measured from `from` (the talk two-shot frames
 * Haru and this point), or null when none is in the scene.
 */
export function speakerFeet(root: THREE.Object3D, speaker: string, from: Vec3Tuple): Vec3Tuple | null {
  let best: Vec3Tuple | null = null;
  let bestD = Infinity;
  root.traverseVisible((o) => {
    if (!speakerIdsOf(o).includes(speaker)) return;
    o.getWorldPosition(tmp);
    const d = Math.hypot(tmp.x - from[0], tmp.y - from[1], tmp.z - from[2]);
    if (d < bestD) {
      bestD = d;
      best = [tmp.x, tmp.y, tmp.z];
    }
  });
  return best;
}

/**
 * P4-084: the drawn body of the nearest visible actor in `root` that draws `speaker` (measured from `from`), as world points
 * that bound it, rump and tail included (`skinnedBodyPoints`), or null when none is drawn or it has no skinned body.
 */
export function speakerBodyPoints(root: THREE.Object3D, speaker: string, from: Vec3Tuple): Vec3Tuple[] | null {
  let best: THREE.Object3D | null = null;
  let bestD = Infinity;
  root.traverseVisible((o) => {
    if (!speakerIdsOf(o).includes(speaker)) return;
    o.getWorldPosition(tmp);
    const d = Math.hypot(tmp.x - from[0], tmp.y - from[1], tmp.z - from[2]);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  });
  const body = best ? findSkinnedBody(best) : null;
  return body ? skinnedBodyPoints(body, best ?? body) : null;
}

/**
 * P4-084 attempt 2: the drawn bodies (world points, rump and tail included) of the other speaking actors within `radius` m of
 * `near` (Kobu, the pups, a second clan rat at a talk), leaving out any whose feet are within 5 cm of one of `skip` (Haru and
 * the framed speaker). The talk shot keeps them out from under the subtitles and from in front of the pair.
 * P4-084 attempt 3: `skipBodies` (skinned meshes, the player's) are left out by identity: the model's own mesh is a named
 * `rat:body` child whose world position is not the sim feet (on a step or a hop it is lifted), so Haru counted as another
 * rat in his own shot (M02 at the drain's lip).
 */
export function otherBodyPoints(root: THREE.Object3D, near: Vec3Tuple, radius: number, skip: readonly Vec3Tuple[], skipBodies: ReadonlyArray<THREE.Object3D | null> = []): Vec3Tuple[][] {
  const out: Vec3Tuple[][] = [];
  const seen = new Set<THREE.Object3D>(skipBodies.filter((b): b is THREE.Object3D => b !== null));
  root.traverseVisible((o) => {
    if (speakerIdsOf(o).length === 0) return;
    o.getWorldPosition(tmp);
    if (Math.hypot(tmp.x - near[0], tmp.z - near[2]) > radius || Math.abs(tmp.y - near[1]) > radius) return;
    if (skip.some((p) => Math.hypot(tmp.x - p[0], tmp.y - p[1], tmp.z - p[2]) < 0.05)) return;
    const body = findSkinnedBody(o);
    if (!body || seen.has(body)) return;
    seen.add(body);
    out.push(skinnedBodyPoints(body, o));
  });
  return out;
}

/** One speaker check of a played line (the runtime's table, `debug.mission('lines').speakers`). */
export interface SpeakerCheck {
  line: string | null;
  dialogue: string;
  speaker: string;
  /** `player`, an off screen reason, `bark` (a human's own state line), `still` (a painted cutscene still), or `near`/`absent`. */
  verdict: 'player' | OffscreenWhy | 'bark' | 'still' | 'near' | 'absent';
  /** Distance (m) to the nearest actor of the speaker (near or absent with one too far), null when none is drawn. */
  dist: number | null;
}

/** Bark dialogues (`CH<n>_bark_<archetype>_<state>`): a human's own state change, spoken by the human who changed. */
export const isBarkDialogue = (id: string): boolean => /^CH\d+_bark_/.test(id);

/**
 * The verdict for one played line (pure): the player's own lines and marked off screen lines pass, barks pass, a line in a
 * painted still passes; any other line needs its speaker within `SPEAKER_RANGE`. `dist` is from `nearestSpeaker`.
 */
export function judgeSpeaker(o: { speaker: string; dialogue: string; offscreen?: unknown; players: readonly string[]; still?: boolean; hit: () => SpeakerHit | null }): Pick<SpeakerCheck, 'verdict' | 'dist'> {
  if (o.players.includes(o.speaker)) return { verdict: 'player', dist: null };
  if (isOffscreenWhy(o.offscreen)) return { verdict: o.offscreen, dist: null };
  if (isBarkDialogue(o.dialogue)) return { verdict: 'bark', dist: null };
  if (o.still) return { verdict: 'still', dist: null };
  const hit = o.hit();
  return { verdict: hit !== null && hit.dist <= hit.range ? 'near' : 'absent', dist: hit?.dist ?? null };
}

/**
 * P4-086: the verdict once a waiting speaker check is settled (its grace is over or the speaker came near): `near` when the
 * speaker stood within range, else the line's `away` voice when it has one (a brief Haru walked out of), else `absent`.
 * P4-089: the `away` voice counts only when `left` (the cast stage stood the speaker this run and the rat has left that
 * spot: `leftSpot` in src/missions/runtime/cast.ts); a speaker never placed is still an absent speaker.
 */
export function settleSpeaker(ok: boolean, away: unknown, left: boolean): 'near' | OffscreenWhy | 'absent' {
  if (ok) return 'near';
  return left && isOffscreenWhy(away) ? away : 'absent';
}
