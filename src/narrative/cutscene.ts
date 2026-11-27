import { gradeLiftProblems, type GradeLift } from '../render/grade';
import { CUT_EXPOSURE_MAX, CUT_GAIN_MAX, CUT_KEY_MAX, CUT_KEY_SIDE_MAX } from '../render/look';
import { LINE_GAP_SEC, lineSeconds, type DialogueLine } from './dialogue';

/**
 * Cutscene data and its pure timeline (P2-032). A cutscene is JSON in `src/data/cutscenes/<id>.json`: a list of shots,
 * each a camera framing in a region (anchor based poses, an optional rail between two poses) or a painted still (an image
 * asset id with a slow pan), with dialogue lines by id, actor actions on the player rat and an optional chapter card.
 * Everything here is pure (no three, no DOM) so the timing, the poses, the pan and the skip hold are unit tested;
 * `cutscenePlayer.ts` plays it in the game.
 */

export type Vec3 = [number, number, number];
export type EaseName = 'linear' | 'in' | 'out' | 'inOut';

/** Eases 0..1 (clamped). `inOut` is a smoothstep, `in` and `out` are quadratic. */
export function ease(name: EaseName | undefined, u: number): number {
  const x = Math.min(1, Math.max(0, u));
  switch (name ?? 'inOut') {
    case 'linear':
      return x;
    case 'in':
      return x * x;
    case 'out':
      return 1 - (1 - x) * (1 - x);
    default:
      return x * x * (3 - 2 * x);
  }
}

/**
 * A camera pose relative to an anchor (yaw 0 faces +z): the camera sits `dist` m from the anchor at `height` m over it,
 * `angle` degrees round from the anchor's facing (0: in front of it looking back at it, 180: behind it), and looks at the
 * anchor (or `look`) `look.height` m up. `at` / `look.at` are world points instead. `fov` in degrees.
 */
export interface CameraPose {
  /**
   * P2-121: the follow camera's own framing of the player rat where it stands (where the game camera is when play
   * starts), resolved by the host; `back` m further back along its line and `up` m higher (a push in starts there). A
   * shot that ends on it hands over to play with no camera pop.
   */
  follow?: boolean;
  back?: number;
  up?: number;
  /** With `follow`: the view tipped as the follow camera tips it while a subtitle is up (play opens on a line). */
  subtitle?: boolean;
  anchor?: string;
  at?: Vec3;
  dist?: number;
  height?: number;
  angle?: number;
  look?: { anchor?: string; at?: Vec3; height?: number };
  fov?: number;
}

/** A shot's camera: one pose, or a rail from `from` to `to` over the shot with an ease. */
export interface CameraMove {
  from: CameraPose;
  to?: CameraPose;
  ease?: EaseName;
  /**
   * P7-222: a hand held drift (m): the aim wanders this far and the lens a third of it, a slow sum of sines on the shot's
   * clock (no randomness, the same every run). About 0.004 to 0.012 reads as a camera operator, more as a shake.
   */
  sway?: number;
  /**
   * P7-359: seconds into the shot the camera holds on `from` before the rail starts (it then eases to `to` over the rest of
   * the shot): M01_intro s3 stays on the sleeping Haru while Tetsu speaks, then pans to the shrine.
   */
  hold?: number;
}

/**
 * P7-359: how far along its rail a shot's camera is (0..1, before the ease) at `local` s into a shot of `dur` s that holds
 * on its first pose for `hold` s.
 */
export function railU(local: number, dur: number, hold = 0): number {
  if (!(dur > 0)) return 1;
  const h = Math.min(Math.max(0, hold), dur);
  if (dur - h <= 1e-6) return local >= dur ? 1 : 0;
  return Math.min(1, Math.max(0, (local - h) / (dur - h)));
}

/**
 * P7-222: a styled caption typed on over a shot (the opening's place names, rules and name tags). `t` s into the shot it
 * starts; the kicker and the Japanese show at once, the text then the sub type on at `CAPTION.rate` characters a second;
 * it holds until `dur` s after its start (default: to 0.3 s before the shot ends) and fades out. `ja` must be a signage
 * word (src/data/signage/words.json). `sound` plays as it starts (default `sfx_cut_caption_type`, null for none); a
 * `rule` caption also lands with `sfx_cut_caption_thump`.
 */
export interface CaptionDef {
  t?: number;
  dur?: number;
  kind?: 'place' | 'rule' | 'name';
  kicker?: string;
  ja?: string;
  text: string;
  sub?: string;
  sound?: string | null;
}

export const CAPTION = {
  /** Characters a second as the text types on. */
  rate: 30,
  fadeIn: 0.18,
  fadeOut: 0.35,
  /** Default end: this long before the shot ends. */
  endLead: 0.3,
  typeSound: 'sfx_cut_caption_type',
  ruleSound: 'sfx_cut_caption_thump',
} as const;

/** What a caption shows `local` s into its shot (`shotLen` its length): null before it starts and after it is gone. */
export interface CaptionFrame {
  kind: 'place' | 'rule' | 'name';
  kicker: string;
  ja: string;
  /** The typed part of the text and the sub. */
  text: string;
  sub: string;
  /** Still typing (the cursor shows). */
  typing: boolean;
  alpha: number;
}

export function captionAt(c: CaptionDef, local: number, shotLen: number): CaptionFrame | null {
  const t0 = c.t ?? 0;
  const t1 = c.dur !== undefined ? t0 + c.dur : Math.max(t0 + 0.6, shotLen - CAPTION.endLead);
  if (local < t0 || local >= t1) return null;
  const u = local - t0;
  const n = Math.floor(u * CAPTION.rate);
  const text = c.text.slice(0, Math.min(c.text.length, n));
  const sub = c.sub ? c.sub.slice(0, Math.max(0, n - c.text.length - 4)) : '';
  const typing = n < c.text.length + (c.sub ? c.sub.length + 4 : 0);
  const a = Math.min(1, u / CAPTION.fadeIn, (t1 - local) / CAPTION.fadeOut);
  return { kind: c.kind ?? 'rule', kicker: c.kicker ?? '', ja: c.ja ?? '', text, sub, typing, alpha: Math.max(0, Math.min(1, a)) };
}

/**
 * P7-222: the hand held drift at `t` s (`amp` m): an offset for the aim and a third of it for the lens. Three slow sines a
 * axis with unrelated periods, so it never repeats within a shot and never jumps (it is smooth in `t`).
 */
export function swayAt(t: number, amp: number): { aim: Vec3; lens: Vec3 } {
  if (!(amp > 0)) return { aim: [0, 0, 0], lens: [0, 0, 0] };
  const w = (a: number, b: number, c: number, p: number): number => (Math.sin(t * a + p) * 0.55 + Math.sin(t * b + p * 1.7) * 0.3 + Math.sin(t * c + p * 2.3) * 0.15) * amp;
  const aim: Vec3 = [w(0.71, 1.37, 2.9, 0.3), w(0.53, 1.13, 2.3, 1.9) * 0.7, w(0.61, 1.51, 3.1, 4.1)];
  return { aim, lens: [aim[0] / 3, aim[1] / 3, aim[2] / 3] };
}

/**
 * P7-222: motion on a painted still: rain streaks in three depths, out of focus neon drops near the lens and neon light
 * that breathes, each layer moved by the pan at its own rate (parallax). Drawn by the cutscene view over the image.
 */
export interface StillFx {
  /** Rain 0 to 1 (streak count and strength). */
  rain?: number;
  /** Rain slant (screen widths a screen height; + to the right). */
  slant?: number;
  /** Out of focus drops near the lens (count). */
  bokeh?: number;
  /** Neon light that breathes over the art: centre (0..1 of the screen), radius (of the height), colour, strength. */
  glow?: Array<{ at: [number, number]; r: number; color: string; k?: number }>;
}

/**
 * P7-305: lens effects over a 3D shot: the still's rain, drops and glow layers, fixed to the screen (no pan, no parallax).
 * A focus pull is not here: a CSS backdrop blur over the WebGL canvas froze the page for 0.6 to 0.9 s on the first frame it
 * showed under a screenshot, and the post stack has no depth of field.
 */
export type LensFx = StillFx;

/** Painted still pan: the view centre (0..1 of the image) and zoom at the start and the end of the shot. */
export interface PanSpec {
  from?: [number, number, number];
  to?: [number, number, number];
  ease?: EaseName;
}

export type ActorDo = 'place' | 'walk' | 'pose' | 'lookAt' | 'equip' | 'face' | 'remove' | 'prop' | 'human' | 'act' | 'hold' | 'stage' | 'sfx' | 'pass' | 'carry';

export const ACTOR_DOS: readonly ActorDo[] = ['place', 'walk', 'pose', 'lookAt', 'equip', 'face', 'remove', 'prop', 'human', 'act', 'hold', 'stage', 'sfx', 'pass', 'carry'];

/** P7-222: what the player rat can carry in the mouth in a cutscene (`do: 'carry'`, `prop` one of these or null). */
export const CARRY_PROPS = ['capsule'] as const;

/**
 * P2-181: a cast rat holds a prop of this cutscene in its front paws (`do: 'hold'`): the prop follows the paws every step,
 * `offset` (m, the rat's frame: x its left, y up, z forward) from between them, `rot` on the rat's facing. `pour` spans a
 * `sake_stream` prop from the held prop's lowest rim point down to a world point (the thimble). `item: null` lets go.
 */
export interface HoldDef {
  item: string | null;
  offset?: Vec3;
  rot?: Vec3;
  pour?: { prop: string; to: Vec3 };
}

/** A staged act of a cutscene human (the `GuardAct` of src/actors/ai/guard.ts, with a held prop named by its id). */
export interface HumanActDef {
  /** P7-358: also the exterminator's `kneel` (bait work) and `spray` poses; P7-359 `cradle` (both forearms across the chest: M10's cook pouring sake). */
  state: 'idle' | 'look' | 'reach' | 'peer' | 'kneel' | 'spray' | 'cradle';
  amount?: number;
  target?: { z: number; y: number };
  yaw?: number;
  /** A prop of this cutscene (`do: 'prop'`) in one hand; `mount: 'notebook'` lays it on the open notebook page. */
  hold?: { side: 'L' | 'R'; prop: string; pos?: Vec3; rot?: Vec3; mount?: 'notebook' } | null;
}

/**
 * Something an actor does in a shot. Entries with a `do` are played; entries with only an `action` text are direction
 * notes for the writers (CH1_intro, CH1_end) and are skipped. `who` is the player rat (`haru`, `player`), a clan rat of
 * the cast (P2-121: `tetsu`, `ginko`, `miso`, `denki`, `kobu` ... any rat variant, placed by `place`), a prop (`do: 'prop'`)
 * or a human (`do: 'human'`, then `act`). `t` is seconds into the shot (default 0).
 */
export interface ActorAction {
  who: string;
  action?: string;
  do?: ActorDo;
  t?: number;
  anchor?: string;
  /** `place` (cast rats), `prop`: a world point and a facing instead of an anchor. */
  at?: Vec3;
  yaw?: number;
  /**
   * P7-169: `place` on a cast rat: the rat variant it draws instead of its name's own (CH5_end's Tetsu is `tetsu_elder`); the
   * speaker and the cast name stay `who`.
   */
  look?: string;
  /** `face`: a face preset (`sleepy` shuts the eyes) or null for neutral. */
  face?: string | null;
  /** `pose` on a cast rat: reared up on the hind legs. */
  rear?: boolean;
  /** `equip` on the player: also equipped in the save, so it stays on after the cutscene (owning it is a mission reward). */
  keep?: boolean;
  /**
   * `prop`: what it is (`thimble`, `sake_cap`, `tin_lid`, `chain_coil`, `map`, `capsule`, `capsule_gold`, `capsule_chewed`, P7-358 `feather`, `pull_tab`, P7-359 `tokkuri`, `ochoko`); `hide: true` takes it away.
   * P7-222 `carry` (player rat): what goes in the mouth (`capsule`), none empties it.
   */
  prop?: string;
  scale?: number;
  hide?: boolean;
  /** `human`: the archetype and an optional flashlight. */
  archetype?: string;
  flashlight?: boolean;
  /** P7-359 `human`: nothing in his hands (the night cook without his mop, M10_intro). */
  bare?: boolean;
  /**
   * P7-358 `human`: he sits on a seat at his anchor (the anchor is the floor spot under his hips, its yaw his facing) instead
   * of standing in an act: `seat` and `counter` heights (m), the sit pose's `footZ`/`handZ`, `count` for the bagman's money
   * counting (M11's staff desk). A seated human is not held in an act; never stage the player rat near him.
   */
  seat?: { seat: number; counter: number; footZ?: number; handZ?: number; count?: boolean };
  /** `act`: the staged act (null hands him back to standing). */
  act?: HumanActDef | null;
  /** `walk`: how it moves (default walk). */
  mode?: 'walk' | 'sneak' | 'sprint';
  /** `pose`: a rat state (`idle`, `sneak`, `sit`, P7-216 `bow` on a cast rat ...) or null to hand the pose back. */
  state?: string | null;
  /** `lookAt`: where the head turns (an anchor or a world point, plus a height), null to stop. */
  target?: { anchor?: string; at?: Vec3; height?: number } | null;
  /** `equip`: a cosmetic slot and id (null takes it off). P6-040: on a cast rat too (Tetsu's haori passes to Ginko). */
  slot?: string;
  cosmetic?: string | null;
  /**
   * P7-169 `do: 'pass'`: the cosmetic in `slot` leaves the cast rat `who` and travels over to the cast rat `to` in `dur` s
   * (lifted off the back, carried across in an arc, laid on). It stays on her as it is, or `cosmetic` (her own cut of it)
   * replaces it on landing (a new mesh: costly mid shot, so CH5_end swaps to her cut on the next cut).
   */
  to?: string;
  dur?: number;
  /**
   * P7-216 `pass`: how the cloth turns in the air, at the middle of its flight (rad, euler XYZ in its own frame; eased in and
   * out), so it shows its face to the lens instead of its edge. A body cloth also unrolls into an open sheet in the air (`PASS_UNROLL`).
   * `prop`: its rotation.
   */
  rot?: Vec3;
  /** `hold` on a cast rat (P2-181): a prop in its front paws. */
  hold?: HoldDef;
  /**
   * P3-036: `do: 'stage'` hands this to the region's own staging (`BuiltRegion.cutsceneStage`): actors and effects only that
   * region knows (the storm drains: Gonzo rising from the black water, the thief's run and dive, the water's rings and
   * bubbles). `who` is a note. The cutscene's end resets the region's staging.
   */
  stage?: Record<string, unknown>;
  /**
   * P6-040: `do: 'sfx'` plays this sound id at its `t` (at `at`, else the anchor, else the cast rat `who` names, else the
   * camera), with `gain`. `who` is a note when no rat of that name stands in the shot. A skip does not play it.
   */
  sound?: string;
  gain?: number;
}

export interface ShotDef {
  id: string;
  /** Where the shot is: a region and an anchor (3D), or an image asset id (a painted still); `variant` the look a load uses. */
  place?: { region?: string; anchor?: string; image?: string; variant?: Record<string, string> };
  /** Minimum length in seconds; lines can make the shot longer. */
  duration?: number;
  camera?: CameraMove;
  pan?: PanSpec;
  /** A dialogue id, played from the shot start (`lines` filters it to those line ids). */
  dialogue?: string;
  /** Line ids to play (with `dialogue`: a filter; alone: looked up in their dialogue files). */
  lines?: string[];
  /** Seconds from the shot start to the first line. */
  lineDelay?: number;
  actors?: ActorAction[];
  /** The in-game chapter card, shown when this shot starts (the cutscene waits for it). */
  card?: { chapter: number; kind?: 'start' | 'complete' };
  /** Director's note (not played). */
  framing?: string;
  /**
   * P2-181: a render only lift on the region look's exposure for this shot (1 is the look's own; a night street close-up
   * that reads too dark takes about 1.3). It never changes lights, so the stealth light level is untouched.
   */
  exposure?: number;
  /**
   * P7-097: a render only grade lift for this shot, layered on the region's grade (`GradeLift`: toe and gain open the darks
   * of a dim night shot and keep its tints; e.g. `{gain: [1.15, 1.15, 1.15], toe: 0.1}`). Cut on with the shot, off at the
   * next shot without one and at the end. Never changes lights, so the stealth light level is untouched.
   */
  grade?: GradeLift;
  /**
   * P2B-023: rain streaks for this shot from the weather system (0 to 1, as `WeatherPreset.rain`), for a shot staged in
   * the rain whose region draws none (the covered arcade). Render only; off at the next shot without one and at the end.
   */
  rain?: number;
  /**
   * P2B-023: the shot's key light. The follow fill (a readability light: the light gem never sees it) leaves the rat and
   * lights the subject at `at` (world m) from the camera side, times `scale` (at most `CUT_KEY_MAX`). With the exposure
   * and grade lifts (at most `CUT_EXPOSURE_MAX` and `CUT_GAIN_MAX`) a shot stays within about 20 percent of the gameplay
   * look in the same place. P7-269: `side` (radians, at most `CUT_KEY_SIDE_MAX` either way) swings the key round the
   * subject from the camera side (positive: toward the camera's right), so white fur keeps its shading instead of reading
   * flat under a frontal key.
   */
  key?: { at: [number, number, number]; scale?: number; side?: number };
  /**
   * P2-121: the shot hands over to play (the intro's last shot, on the follow camera's framing): after its last line the
   * subtitle tilt eases out, so its last frame is the camera play starts with.
   */
  handover?: boolean;
  /**
   * P7-255: false turns the subtitle lift off for this shot (`liftOverSubtitle`): a wide shot with the player rat small in
   * it keeps its own aim (the lift tipped the opening's crane down onto the roofs, losing the skyline). The shot must frame
   * him above the subtitle box itself where it wants him seen.
   */
  lift?: boolean;
  /** P7-222: styled captions typed on over the shot (place names, rules, name tags). */
  captions?: CaptionDef[];
  /** P7-222: a painted still's motion (rain, drops on the lens, breathing neon, parallax with the pan). */
  stillFx?: StillFx;
  /**
   * P7-305: lens effects over a 3D shot (render only, drawn by the cutscene view over the picture): rain streaks right in
   * front of the lens, out of focus neon drops and a soft corner vignette. Off at the next shot without one and at the end.
   */
  lens?: LensFx;
  /**
   * P6-040: this shot's music (a music id; null silence), over the cutscene's own `music` from this shot on until a later
   * shot names another (CH5_end's ceremony theme from s5).
   */
  music?: string | null;
}

/** A chapter card after a shot (the CH1_intro form). Chapter and kind default from `heading` ("Chapter 1 complete"). */
export interface CardDef {
  id?: string;
  after: string;
  chapter?: number;
  kind?: 'start' | 'complete';
  heading?: string;
  duration?: number;
}

/** A card's chapter and kind: the fields, else read from its heading ("Chapter 2", "Chapter 1 complete"), else 1 and start. */
export function cardOf(c: Pick<CardDef, 'chapter' | 'kind' | 'heading'>): { chapter: number; kind: 'start' | 'complete' } {
  const m = c.heading ? /chapter\s+(\d+)/i.exec(c.heading) : null;
  return { chapter: c.chapter ?? (m ? Number(m[1]) : 1), kind: c.kind ?? (c.heading && /complete/i.test(c.heading) ? 'complete' : 'start') };
}

export interface CutsceneDef {
  id: string;
  mission?: string;
  note?: string;
  /** Letterbox bars (default on). */
  letterbox?: boolean;
  /** Region for shots that name none. */
  region?: string;
  /** The look (time, weather) of every region a shot loads (a shot's `place.variant` wins). */
  variant?: Record<string, string>;
  /**
   * P2-035: shots may load other regions while a mission runs (the M10 finale cuts from the den to the arcade; the mission
   * ends with the cutscene). Without it a shot in another region shows a painted placeholder during a mission.
   */
  freeRegions?: boolean;
  shots: ShotDef[];
  cards?: CardDef[];
  /**
   * P3-032: names of objects of the region (its root's children by name) hidden while the cutscene plays, shown again at its
   * end: M16's flood scene hides the den's own sleeping pups (`pups`) so its four rescued ones sleep in their nests.
   */
  hide?: string[];
  /**
   * P2B-016: the music while it plays (a music id), null for silence; without it the track playing before carries on (its
   * stealth layers fade out).
   */
  music?: string | null;
  /** Fade from black at the start and to black at the end (seconds). */
  fadeIn?: number;
  fadeOut?: number;
  /**
   * P4-093: a mission finale whose chapter cards come after the mission's results, not inside the cutscene. Played as the
   * mission's last objective it leaves out its trailing card shots (`withoutEndCards`); the story flow shows the chapter
   * complete card and the next chapter's card when the player leaves the results (main.ts `chapterEndCard`, `chapterCardFor`).
   */
  cardsAfterResults?: boolean;
  /**
   * P7-354: a mission intro (`<Mxx>_intro`) that has been staged (cameras, cast) plays before its mission; one written but
   * not staged yet (no `staged`) is left out of the story until it is.
   */
  staged?: 'full' | 'rough';
  /**
   * P7-435: a framed picture of a speaker who is not in the shot (Ginko guiding Haru from a distance), shown over the 3D
   * shot while one of its lines is on screen.
   */
  insets?: InsetDef[];
}

/**
 * P7-435: an inset card in a cutscene: while the line `line` is on screen (in any shot) a framed picture shows over the
 * picture's top `side` corner: the image `image` (a painted still), or `fallback` (a delivered portrait) until it arrives.
 */
export interface InsetDef {
  line: string;
  image: string;
  fallback?: string;
  side?: 'left' | 'right';
}

export const CUT = {
  /** A shot with no duration and no lines. */
  defaultShot: 3,
  /** Seconds before a shot's first line, and after its last. */
  lineDelay: 0.5,
  tail: 0.4,
  fadeIn: 0.5,
  fadeOut: 0.45,
  /** Hold confirm this long to skip. */
  skipHold: 1,
  /** Chapter card length used for planning (the card runs on its own clock, `CARD.total`). */
  card: 3.6,
  /** Default framing round an anchor (a slow push in from a low three quarter view). */
  pose: { dist: 0.85, height: 0.3, angle: 35, lookHeight: 0.06, fov: 50 },
} as const;

/** Reads a cutscene file, filling defaults; null when it is not a cutscene at all. */
export function parseCutscene(raw: unknown): CutsceneDef | null {
  const r = raw as Partial<CutsceneDef> | null;
  if (!r || typeof r.id !== 'string' || !Array.isArray(r.shots)) return null;
  const shots = r.shots.filter((s): s is ShotDef => !!s && typeof (s as ShotDef).id === 'string');
  // A card listed `after` a shot (the CH1_intro form) becomes a card shot right after it.
  const out: ShotDef[] = [];
  const cards = Array.isArray(r.cards) ? r.cards : [];
  // A card may follow another card (CH1_end: Chapter 1 complete, then the Chapter 2 card).
  const after = (id: string): void => {
    for (const c of cards) {
      if (!c || c.after !== id) continue;
      const cid = c.id ?? `${id}_card`;
      out.push({ id: cid, duration: 0, card: cardOf(c) });
      if (cid !== id) after(cid);
    }
  };
  for (const s of shots) {
    out.push(s);
    after(s.id);
  }
  return { ...r, id: r.id, shots: out } as CutsceneDef;
}

/**
 * P4-093: the cutscene without its trailing card shots (the chapter cards after its last scene shot), and those cards. The
 * fade to black of its end then falls on the last scene shot. A cutscene that does not end on cards comes back as it is.
 */
export function withoutEndCards(def: CutsceneDef): { def: CutsceneDef; cards: { chapter: number; kind: 'start' | 'complete' }[] } {
  let n = def.shots.length;
  while (n > 0 && def.shots[n - 1]?.card) n--;
  if (n === def.shots.length || n === 0) return { def, cards: [] };
  const cards = def.shots.slice(n).map((s) => ({ chapter: s.card?.chapter ?? 1, kind: s.card?.kind ?? ('start' as const) }));
  return { def: { ...def, shots: def.shots.slice(0, n) }, cards };
}

/** Problems with a cutscene (unknown actions, empty shots); an empty list means it can play. */
export function validateCutscene(def: CutsceneDef): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  if (def.shots.length === 0) out.push(`${def.id}: no shots`);
  for (const i of def.insets ?? []) {
    if (typeof i.line !== 'string' || !i.line) out.push(`${def.id}: an inset needs a line id`);
    if (typeof i.image !== 'string' || !/^(keyart|portrait)_/.test(i.image)) out.push(`${def.id}: inset ${i.line} needs a keyart or portrait image id`);
    if (i.fallback !== undefined && !/^(keyart|portrait)_/.test(i.fallback)) out.push(`${def.id}: inset ${i.line} fallback must be a keyart or portrait id`);
    if (i.side !== undefined && i.side !== 'left' && i.side !== 'right') out.push(`${def.id}: inset ${i.line} side must be left or right`);
  }
  for (const s of def.shots) {
    if (ids.has(s.id)) out.push(`${def.id}: duplicate shot ${s.id}`);
    ids.add(s.id);
    if (!s.card && !s.place?.image && !s.place?.anchor && !s.camera) out.push(`${s.id}: no place, image or camera`);
    for (const a of s.actors ?? []) {
      if (a.do && !ACTOR_DOS.includes(a.do)) out.push(`${s.id}: unknown actor action ${a.do}`);
      // P7-358: a cast rat walks to an anchor or a point (`at`, M49_intro); the player rat walks to an anchor only.
      if (a.do === 'walk' && !a.anchor && !(a.at && a.who !== 'haru' && a.who !== 'player')) out.push(`${s.id}: walk needs an anchor`);
      if (a.do === 'place' && !a.anchor && !(isCastName(a.who) && a.at)) out.push(`${s.id}: place needs an anchor${isCastName(a.who) ? ' or a point' : ''}`);
      if (a.do === 'prop' && !a.hide && !a.prop) out.push(`${s.id}: prop ${a.who} needs a kind`);
      if (a.do === 'human' && (!a.archetype || !a.anchor)) out.push(`${s.id}: human ${a.who} needs an archetype and an anchor`);
      if (a.do === 'hold' && (!a.hold || a.hold.item === undefined || isPlayerName(a.who))) out.push(`${s.id}: hold needs a cast rat and an item (or item null)`);
      if (a.do === 'stage' && (!a.stage || typeof a.stage !== 'object' || Array.isArray(a.stage))) out.push(`${s.id}: stage needs an object`);
      if (a.do === 'sfx' && (typeof a.sound !== 'string' || !a.sound.startsWith('sfx_'))) out.push(`${s.id}: sfx needs a sound id (sfx_...)`);
      if (a.do === 'equip' && typeof a.slot !== 'string') out.push(`${s.id}: equip needs a slot`);
      if (a.do === 'pass' && (typeof a.slot !== 'string' || typeof a.to !== 'string' || (a.cosmetic !== undefined && a.cosmetic !== null && typeof a.cosmetic !== 'string') || isPlayerName(a.who) || isPlayerName(a.to))) out.push(`${s.id}: pass needs two cast rats (who, to) and a slot`);
      if (a.look !== undefined && (a.do !== 'place' || !isCastName(a.who) || typeof a.look !== 'string')) out.push(`${s.id}: look is for a cast rat's place`);
      if (a.do === 'carry' && (!isPlayerName(a.who) || (a.prop !== undefined && !(CARRY_PROPS as readonly string[]).includes(a.prop)))) out.push(`${s.id}: carry is the player rat's, with a prop of ${CARRY_PROPS.join(', ')} (or none)`);
    }
    for (const c of s.captions ?? []) {
      if (typeof c.text !== 'string' || !c.text.trim()) out.push(`${s.id}: a caption needs text`);
      if (c.sound !== undefined && c.sound !== null && !String(c.sound).startsWith('sfx_')) out.push(`${s.id}: caption sound needs an sfx id`);
      if (c.kind !== undefined && !['place', 'rule', 'name'].includes(c.kind)) out.push(`${s.id}: caption kind ${c.kind}`);
    }
    if (s.camera?.sway !== undefined && !(s.camera.sway >= 0 && s.camera.sway <= 0.03)) out.push(`${s.id}: camera sway ${s.camera.sway} is outside 0 to 0.03 m`);
    if (s.camera?.hold !== undefined && !(s.camera.hold >= 0 && s.camera.to && s.camera.hold < (s.duration ?? 3))) out.push(`${s.id}: camera hold ${s.camera.hold} needs a rail and must end before the shot does`);
    if (s.exposure !== undefined && !(s.exposure >= 0.5 && s.exposure <= CUT_EXPOSURE_MAX)) out.push(`${s.id}: exposure ${s.exposure} is outside 0.5 to ${CUT_EXPOSURE_MAX}`);
    if (s.grade !== undefined) {
      out.push(...gradeLiftProblems(s.grade, `${s.id}: grade`));
      if (s.grade.gain && s.grade.gain.some((g) => g > CUT_GAIN_MAX)) out.push(`${s.id}: grade gain over ${CUT_GAIN_MAX}`);
    }
    if (s.rain !== undefined && !(s.rain > 0 && s.rain <= 1)) out.push(`${s.id}: rain ${s.rain} is outside 0 to 1`);
    if (s.lens !== undefined) {
      if (s.place?.image) out.push(`${s.id}: lens is for a 3D shot (a painted still takes stillFx)`);
      if (s.lens.rain !== undefined && !(s.lens.rain >= 0 && s.lens.rain <= 1)) out.push(`${s.id}: lens rain ${s.lens.rain} is outside 0 to 1`);
      if (s.lens.bokeh !== undefined && !(s.lens.bokeh >= 0 && s.lens.bokeh <= 24)) out.push(`${s.id}: lens bokeh ${s.lens.bokeh} is outside 0 to 24`);
    }
    if (s.key !== undefined) {
      if (!Array.isArray(s.key.at) || s.key.at.length !== 3 || !s.key.at.every((n) => Number.isFinite(n))) out.push(`${s.id}: key needs a point at [x, y, z]`);
      if (s.key.scale !== undefined && !(s.key.scale > 0 && s.key.scale <= CUT_KEY_MAX)) out.push(`${s.id}: key scale ${s.key.scale} is outside 0 to ${CUT_KEY_MAX}`);
      if (s.key.side !== undefined && !(Number.isFinite(s.key.side) && Math.abs(s.key.side) <= CUT_KEY_SIDE_MAX)) out.push(`${s.id}: key side ${s.key.side} is outside -${CUT_KEY_SIDE_MAX} to ${CUT_KEY_SIDE_MAX}`);
    }
    // P5-034: a camera point or aim is [x, y, z] (CH4_end once named an anchor in `at`: the camera went to NaN, a black shot).
    const point = (v: unknown): boolean => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n));
    for (const [k, p] of [['from', s.camera?.from], ['to', s.camera?.to]] as const) {
      if (!p) continue;
      if (p.at !== undefined && !point(p.at)) out.push(`${s.id}: camera ${k}.at needs a point [x, y, z] (an anchor goes in ${k}.anchor)`);
      if (p.look?.at !== undefined && !point(p.look.at)) out.push(`${s.id}: camera ${k}.look.at needs a point [x, y, z]`);
    }
  }
  return out;
}

/** The player rat's names in actor actions; any other `who` of a `place`, `pose`, `lookAt` or `face` is a cast rat. */
export const PLAYER_NAMES: ReadonlySet<string> = new Set(['haru', 'player']);
export const isPlayerName = (who: string): boolean => PLAYER_NAMES.has(who.toLowerCase());
export const isCastName = (who: string): boolean => !isPlayerName(who);

/** The cast rats a cutscene places (their looks are made ahead, at the start, so no shot builds a rat mid play). */
export function castOf(def: CutsceneDef): string[] {
  const out = new Set<string>();
  for (const s of def.shots) for (const a of s.actors ?? []) if (a.do === 'place' && isCastName(a.who)) out.add(a.who.toLowerCase());
  return [...out];
}

/** P7-169: the rat looks a cutscene's `place` rows ask for by `look` (made ahead with the cast, `castOf`). */
export function castLooksOf(def: CutsceneDef): string[] {
  const out = new Set<string>();
  for (const s of def.shots) for (const a of s.actors ?? []) if (a.do === 'place' && typeof a.look === 'string') out.add(a.look);
  return [...out];
}

/** P7-225: the human archetypes a cutscene stages (`do: 'human'`), their bodies made ahead with the cast. */
export function castHumansOf(def: CutsceneDef): string[] {
  const out = new Set<string>();
  for (const s of def.shots) for (const a of s.actors ?? []) if (a.do === 'human' && typeof a.archetype === 'string') out.add(a.archetype);
  return [...out];
}

/** P7-216: a cosmetic a cutscene puts on a cast rat later (`equip`, or `pass` with a `cosmetic`): built when it is placed. */
export interface CastDress {
  who: string;
  slot: string;
  id: string;
}

/** P7-216: every cosmetic this cutscene puts on a cast rat mid way (`equip` with an id, `pass` with a `cosmetic`). */
export function castDressOf(def: CutsceneDef): CastDress[] {
  const out = new Map<string, CastDress>();
  for (const s of def.shots) {
    for (const a of s.actors ?? []) {
      if (!a.slot || typeof a.cosmetic !== 'string') continue;
      const who = a.do === 'equip' ? a.who : a.do === 'pass' && a.to ? a.to : null;
      if (who) out.set(`${who.toLowerCase()}:${a.slot}:${a.cosmetic}`, { who: who.toLowerCase(), slot: a.slot, id: a.cosmetic });
    }
  }
  return [...out.values()];
}

export interface TimedLine {
  id: string | null;
  start: number;
  end: number;
  /** Seconds the subtitle is up (voice length plus 0.25, else the line's duration, else the estimate). */
  seconds: number;
}

export interface TimedShot {
  id: string;
  index: number;
  start: number;
  end: number;
  lines: TimedLine[];
  card: { chapter: number; kind: 'start' | 'complete' } | null;
  still: boolean;
}

export interface Timeline {
  shots: TimedShot[];
  total: number;
}

/**
 * Seconds a line is up: the voice file's length plus a short tail when it is known (`voiceSeconds`), else the line's own
 * `duration`, else the estimate from the text. The same rule as `DialogueRunner`.
 */
export function cutLineSeconds(line: DialogueLine, voiceSeconds?: (voice: string) => number | null): number {
  const v = line.voice && voiceSeconds ? voiceSeconds(line.voice) : null;
  return v !== null && v !== undefined ? v + 0.25 : lineSeconds(line);
}

/**
 * The cutscene's timeline: every shot's start and end and every line's start and end, in seconds from the start. A shot
 * lasts its `duration`, or longer when its lines need it (first line after `lineDelay`, a gap after each line, a tail);
 * a card shot plans `CUT.card`. `linesOf(shot)` gives the lines the shot plays (empty when none or not loaded).
 */
export function buildTimeline(def: CutsceneDef, linesOf: (shot: ShotDef) => readonly DialogueLine[], voiceSeconds?: (voice: string) => number | null): Timeline {
  let t = 0;
  const shots: TimedShot[] = def.shots.map((s, index) => {
    const start = t;
    const lines: TimedLine[] = [];
    let lt = start + (s.lineDelay ?? CUT.lineDelay);
    for (const line of linesOf(s)) {
      const seconds = cutLineSeconds(line, voiceSeconds);
      lines.push({ id: line.id ?? null, start: lt, end: lt + seconds, seconds });
      lt += seconds + LINE_GAP_SEC;
    }
    const need = lines.length ? lt - LINE_GAP_SEC + CUT.tail - start : 0;
    const base = s.card ? CUT.card : (s.duration ?? (lines.length ? 0 : CUT.defaultShot));
    const len = Math.max(base, need);
    t = start + len;
    return { id: s.id, index, start, end: t, lines, card: s.card ? { chapter: s.card.chapter, kind: s.card.kind ?? 'start' } : null, still: !!s.place?.image };
  });
  return { shots, total: t };
}

/**
 * P7-434: the length a cutscene runs when its voice files play, shot by shot. The player plans from `buildTimeline` (no
 * voice lengths), then a talking shot holds until its dialogue ends (`CutscenePlayer.step`), and the runner gives a voiced
 * line its voice length plus a 0.25 s tail (`DialogueRunner.setVoiceDuration`), a line without a file its read time plus the
 * line gap. So a shot lasts its plan or `lineDelay` plus those, whichever is longer. Deterministic for known clip lengths
 * (the manifest's `duration`); only a late voice file (`DialogueSystem` holds up to a second) adds to it on the sim clock.
 */
export function playedLength(def: CutsceneDef, linesOf: (shot: ShotDef) => readonly DialogueLine[], voiceSeconds: (voice: string) => number | null): { shots: number[]; total: number } {
  const tl = buildTimeline(def, linesOf);
  const shots = def.shots.map((s, i) => {
    const ts = tl.shots[i] as TimedShot;
    const lines = linesOf(s);
    if (!lines.length) return ts.end - ts.start;
    let talk = s.lineDelay ?? CUT.lineDelay;
    for (const line of lines) {
      const v = line.voice ? voiceSeconds(line.voice) : null;
      talk += v !== null && v !== undefined ? v + 0.25 : lineSeconds(line) + LINE_GAP_SEC;
    }
    return Math.max(ts.end - ts.start, talk);
  });
  return { shots, total: shots.reduce((a, b) => a + b, 0) };
}

/** The shot at time `t` and how far through it (0..1); past the end: the last shot at 1. */
export function shotAt(tl: Timeline, t: number): { index: number; u: number } {
  for (let i = 0; i < tl.shots.length; i++) {
    const s = tl.shots[i] as TimedShot;
    if (t < s.end || i === tl.shots.length - 1) return { index: i, u: s.end > s.start ? Math.min(1, Math.max(0, (t - s.start) / (s.end - s.start))) : 1 };
  }
  return { index: -1, u: 1 };
}

/** Opacity of the black fade at time `t` (fade in from black at the start, out to black at the end). */
export function fadeAt(tl: Timeline, t: number, fadeIn: number = CUT.fadeIn, fadeOut: number = CUT.fadeOut): number {
  const a = fadeIn > 0 ? 1 - Math.min(1, Math.max(0, t / fadeIn)) : 0;
  const b = fadeOut > 0 ? Math.min(1, Math.max(0, (t - (tl.total - fadeOut)) / fadeOut)) : 0;
  return Math.max(a, b);
}

// ---- Camera poses ------------------------------------------------------------------------------------------------

export interface AnchorPose {
  pos: Vec3;
  yaw: number;
}

export interface CamPose {
  pos: Vec3;
  target: Vec3;
  fov: number;
}

/** A pose in world space, or null when its anchor is unknown in this region. */
export function evalPose(p: CameraPose, anchor: (name: string) => AnchorPose | null, fallbackAnchor?: string): CamPose | null {
  const name = p.anchor ?? fallbackAnchor;
  const base = p.at ? null : name ? anchor(name) : null;
  if (!p.at && !base) return null;
  const d = CUT.pose;
  let pos: Vec3;
  if (p.at) pos = [...p.at];
  else {
    const b = base as AnchorPose;
    const a = b.yaw + ((p.angle ?? d.angle) * Math.PI) / 180;
    const dist = p.dist ?? d.dist;
    pos = [b.pos[0] + Math.sin(a) * dist, b.pos[1] + (p.height ?? d.height), b.pos[2] + Math.cos(a) * dist];
  }
  let target: Vec3;
  const lh = p.look?.height ?? d.lookHeight;
  if (p.look?.at) target = [p.look.at[0], p.look.at[1] + (p.look.height ?? 0), p.look.at[2]];
  else {
    const la = p.look?.anchor ? anchor(p.look.anchor) : base;
    if (!la) return null;
    target = [la.pos[0], la.pos[1] + lh, la.pos[2]];
  }
  return { pos, target, fov: p.fov ?? d.fov };
}

/** P2-121: a follow pose moved `back` m further back along its line (away from the target) and `up` m higher. */
export function pushBack(p: CamPose, back = 0, up = 0): CamPose {
  const dx = p.pos[0] - p.target[0];
  const dy = p.pos[1] - p.target[1];
  const dz = p.pos[2] - p.target[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  return { ...p, pos: [p.pos[0] + (dx / len) * back, p.pos[1] + (dy / len) * back + up, p.pos[2] + (dz / len) * back], target: [...p.target] };
}

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const lerp3 = (a: Vec3, b: Vec3, k: number): Vec3 => [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];

/** A point on the rail between two resolved poses (eased). */
export function railAt(from: CamPose, to: CamPose | null, u: number, e?: EaseName): CamPose {
  if (!to) return from;
  const k = ease(e, u);
  return { pos: lerp3(from.pos, to.pos, k), target: lerp3(from.target, to.target, k), fov: lerp(from.fov, to.fov, k) };
}

/** The camera of a shot without one: round its anchor, a slow push in. */
export function defaultMove(anchorName: string): CameraMove {
  const d = CUT.pose;
  return { from: { anchor: anchorName, dist: d.dist, height: d.height, angle: d.angle }, to: { anchor: anchorName, dist: d.dist * 0.82, height: d.height * 0.9, angle: d.angle - 8 }, ease: 'inOut' };
}

export interface ProbeResult {
  inside: boolean;
  lineBlocked: boolean;
  /** Distance from the target to the first hit along the line, when blocked. */
  hit: number | null;
}

export type CamFallback = 'none' | 'pulled' | 'above' | 'failed';

/**
 * Checks a pose against the world and finds a safe one when it is blocked: first the camera is pulled in along its line
 * to just short of the hit (not closer than 0.22 m), then it goes up over the target (0.75 m, a little back toward where it
 * was). `probe(pos, target)` asks the physics world. `failed` keeps the last try (nothing was clear).
 */
export function safePose(p: CamPose, probe: (pos: Vec3, target: Vec3) => ProbeResult): { pose: CamPose; fallback: CamFallback } {
  const ok = (q: CamPose): ProbeResult => probe(q.pos, q.target);
  const first = ok(p);
  if (!first.inside && !first.lineBlocked) return { pose: p, fallback: 'none' };
  const dx = p.pos[0] - p.target[0];
  const dy = p.pos[1] - p.target[1];
  const dz = p.pos[2] - p.target[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  if (first.hit !== null) {
    const d = Math.max(0.22, first.hit - 0.06);
    if (d < len) {
      const pulled: CamPose = { ...p, pos: [p.target[0] + (dx / len) * d, p.target[1] + (dy / len) * d, p.target[2] + (dz / len) * d] };
      const r = ok(pulled);
      if (!r.inside && !r.lineBlocked) return { pose: pulled, fallback: 'pulled' };
    }
  }
  const h = Math.hypot(dx, dz) || 1;
  const above: CamPose = { ...p, pos: [p.target[0] + (dx / h) * 0.2, p.target[1] + 0.75, p.target[2] + (dz / h) * 0.2] };
  const r = ok(above);
  return { pose: above, fallback: !r.inside && !r.lineBlocked ? 'above' : 'failed' };
}

// ---- Painted still pan ----------------------------------------------------------------------------------------------

export const DEFAULT_PAN: Required<Pick<PanSpec, 'from' | 'to'>> = { from: [0.3, 0.5, 1.14], to: [0.7, 0.45, 1.2] };

/** View centre (0..1 of the image) and zoom at `u` through the shot. */
export function panAt(pan: PanSpec | undefined, u: number): [number, number, number] {
  const a = pan?.from ?? DEFAULT_PAN.from;
  const b = pan?.to ?? DEFAULT_PAN.to;
  const k = ease(pan?.ease ?? 'linear', u);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), Math.max(1, lerp(a[2], b[2], k))];
}

/**
 * CSS transform that shows a cover-fitted image zoomed by `z` about its middle and moved so the view is centred on
 * (cx, cy) of the zoomed image: at cx 0 the left edge of the image meets the left edge of the screen, never a gap.
 */
export function panTransform(cx: number, cy: number, z: number): string {
  const zz = Math.max(1, z);
  const k = (1 - 1 / zz) * 100;
  const tx = (0.5 - Math.min(1, Math.max(0, cx))) * k;
  const ty = (0.5 - Math.min(1, Math.max(0, cy))) * k;
  return `scale(${zz.toFixed(4)}) translate(${tx.toFixed(3)}%, ${ty.toFixed(3)}%)`;
}

// ---- Skip by holding confirm -----------------------------------------------------------------------------------------

/**
 * Hold confirm for `CUT.skipHold` seconds to skip. A press that was already down when the cutscene started does not count
 * until it is let go once (the press that started the game or closed a menu); letting go before the time resets it.
 */
export class SkipHold {
  private armed = false;
  private held = 0;
  done = false;

  constructor(private readonly need: number = CUT.skipHold) {}

  /** Per frame with the confirm button state and the real seconds since the last frame. True on the frame it skips. */
  update(down: boolean, dt: number): boolean {
    if (this.done) return false;
    if (!down) {
      this.armed = true;
      this.held = 0;
      return false;
    }
    if (!this.armed) return false;
    this.held += Math.max(0, dt);
    if (this.held >= this.need) {
      this.done = true;
      return true;
    }
    return false;
  }

  /** 0..1 of the hold (the prompt's ring). */
  get progress(): number {
    return this.done ? 1 : Math.min(1, this.held / this.need);
  }
}
