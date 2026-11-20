/**
 * Music director (P2B-016). Pure: no Web Audio here (`musicPlayer.ts` plays what it decides), so vitest covers it.
 *
 * It owns the registered music ids and picks tracks by scene: title, den hub, mission, cooking, results, cutscene and
 * flashback. In a mission it plays the chapter's stealth bed plus layers driven by the worst AI state in view (the guards
 * and cats the HUD eyes show):
 *
 * | mood          | bed            | tension          | chase           |
 * |---------------|----------------|------------------|-----------------|
 * | calm          | 1 (2 s)        | 0 (3 s)          | 0 (2 s)         |
 * | suspicious    | 1              | 0.5 in 1.5 s     | 0               |
 * | investigating | -3 dB (1.5 s)  | 1 in 1.5 s       | 0               |
 * | alert, chase  | 0 out in 1 s   | 0.5 (1 s)        | 1 in 0.6 s      |
 * | hidden        | 1 back in 3 s  | 0 (a 4 s tail)   | 0 out in 3 s    |
 *
 * "hidden" is the way back after an alert or a chase (the guards lost the rat): it holds while they search and until one
 * notices the rat again.
 *
 * P3-022: two combat states sit above the AI moods, driven by bus events (`fight:start`/`fight:end`,
 * `chase:start`/`chase:end`, see `combat`): "fight" (the fight loop `mus_rat_fight` on the fight layer in 0.5 s, the bed
 * out) and "rival_chase" (the rival chase loop `mus_ambush_chase` on the chase layer in 0.6 s). Each holds COMBAT_TAIL
 * (4 s) after its last fight or chase ended, then the director goes on to "hidden" (the bed back in 3 s, the fight layer
 * out in 3 s, the 4 s tension tail). A fight beats a rival chase. A win (`fight:end` won, `chase:end` won or escaped)
 * plays the win stinger, a knock out in a fight or by damage the knock out stinger. In a region with its own bed
 * (`REGION_BEDS`: pachinko, gadoshita) the mission bed is that, else the chapter's. Ramps are linear in gain, from the gain at the moment of the change, over the row's time.
 * A layer that enters while the bed loops starts with its playhead on the bed's bar grid (offset = time since the bed's bar
 * 1, modulo the layer's loop), so its bar lines fall on the bed's; a new bed (a scene change) starts at bar 1.
 *
 * Mix: music ducks 6 dB while a dialogue line plays (back to 0 dB 0.4 s after it ends), ambience ducks 3 dB under a
 * stinger, sfx never duck. Times are the director's clock (wall seconds in the game, like the ambience fades).
 * The director only reads state: the scene, the AI states in view, dialogue events and stingers asked for.
 */
import { RAIN_DUCK } from './rainMix';
import { STEM_SPECS, barSeconds, isOneShotStem, isStemId, stingerSeconds, STINGER_IDS, type StingerKind } from './placeholderMusic';

export type MusicScene = 'none' | 'title' | 'den' | 'mission' | 'cooking' | 'results' | 'cutscene' | 'flashback';
export type MusicLayer = 'bed' | 'tension' | 'chase' | 'fight';
export const MUSIC_LAYERS: readonly MusicLayer[] = ['bed', 'tension', 'chase', 'fight'];
export type MusicMood = 'calm' | 'suspicious' | 'investigating' | 'alert' | 'chase' | 'hidden' | 'rival_chase' | 'fight' | 'boss';
export const MUSIC_MOODS: readonly MusicMood[] = ['calm', 'suspicious', 'investigating', 'alert', 'chase', 'hidden', 'rival_chase', 'fight', 'boss'];
/** P3-022: the combat states (bus driven) and what ends one. */
export type CombatKind = 'fight' | 'chase';
export type CombatOutcome = 'won' | 'escaped' | 'fled' | 'lost' | 'abort';
/** What one AI state asks for before the director's memory (search after a chase is "hidden"). */
export type RawMood = 'calm' | 'suspicious' | 'search' | 'investigating' | 'alert' | 'chase';

/** The music ids the director plays (all registered). */
export const MUSIC_IDS = [
  'mus_title',
  'mus_den_theme',
  'mus_stealth_ch1',
  'mus_tension_layer',
  'mus_chase',
  'mus_cooking',
  'mus_flashback',
  'mus_ending',
  'mus_sakazuki',
  'mus_stealth_ch2',
  'mus_pachinko_floor',
  'mus_gadoshita',
  'mus_ambush_chase',
  'mus_rat_fight',
  'mus_ch2_finale_sting',
  'mus_boss_shiro',
  'mus_ch3_finale_sting',
  'mus_ch4_finale_sting',
  'mus_stealth_ch4_camp',
  'mus_heist_koban',
  'mus_truce_tense',
  'mus_boss_gonzo_p1',
  'mus_boss_gonzo_p2',
  'mus_boss_gonzo_p3',
  'mus_ch5_sirens',
  'mus_ch5_typhoon_chase',
  'mus_boss_shiro_p1',
  'mus_boss_shiro_p2_layer',
  'mus_boss_shiro_p3_rescue',
  'mus_shiro_walks_away',
  'mus_epilogue_courier',
  'mus_oath_feast_warm',
  'mus_ginko_oyabun_ceremony',
] as const;

/** P5-030: Gonzo's boss loops, one per phase (his brain raises `music:boss` with the phase's loop; `gonzoBossTrack`). */
export const GONZO_BOSS_TRACKS = ['mus_boss_gonzo_p1', 'mus_boss_gonzo_p2', 'mus_boss_gonzo_p3'] as const;
/** P5-030: the boss loop of Gonzo's phase `n` (1 to 3). */
export const gonzoBossTrack = (n: number): string => GONZO_BOSS_TRACKS[Math.max(0, Math.min(2, Math.round(n) - 1))] as string;

/**
 * P6-032: Shiro's fight on the Kurosawa roof (M49). His brain raises `music:boss` with `mus_boss_shiro` and `boss:phase` with the phase. Phase 1 is the stalking loop, phase 2
 * lays the taiko layer over the same loop on the tension layer, phase 3 (the rescue) takes the bed. M30's rooftop chase has no `boss:phase`, so it keeps the single loop.
 */
export const SHIRO_BOSS_PHASES: Readonly<Record<number, { bed: string; layer: string | null }>> = {
  1: { bed: 'mus_boss_shiro_p1', layer: null },
  2: { bed: 'mus_boss_shiro_p1', layer: 'mus_boss_shiro_p2_layer' },
  3: { bed: 'mus_boss_shiro_p3_rescue', layer: null },
};
export const SHIRO_BOSS_TRACKS = ['mus_boss_shiro_p1', 'mus_boss_shiro_p2_layer', 'mus_boss_shiro_p3_rescue'] as const;
/** The phase layer's fade in and out (s). */
export const BOSS_LAYER_SEC = 1.2;

/** What a boss track plays in phase `n` (0: no phase raised). Pure. A boss with no phase table plays its own loop. */
export function bossMix(track: string, n: number): { bed: string; layer: string | null } {
  if (track !== 'mus_boss_shiro') return { bed: track, layer: null };
  return SHIRO_BOSS_PHASES[n] ?? { bed: track, layer: null };
}

/** P3-022: the fight loop (fight layer) and the rival chase loop (it takes the chase layer during a rival chase). */
export const FIGHT_TRACK = 'mus_rat_fight';
export const RIVAL_CHASE_TRACK = 'mus_ambush_chase';
const COMBAT_TRACKS: readonly string[] = [FIGHT_TRACK, RIVAL_CHASE_TRACK];
const NONE: readonly string[] = [];
/** P3-022: a combat state holds this long (director seconds) after its last fight or chase ended. */
export const COMBAT_TAIL = 4;
/** P3-022: regions with their own mission bed (instead of the chapter's stealth bed). */
/** P6-011: the raid's bed (GAME.md "Chapter 5 systems", Raid state). */
export const RAID_BED = 'mus_ch5_sirens';
export const REGION_BEDS: Readonly<Record<string, string>> = {
  pachinko: 'mus_pachinko_floor',
  gadoshita: 'mus_gadoshita',
  // P6-016: the Kujo facility's cold bed (M43, M44).
  kujo_facility: 'mus_stealth_kujo_facility',
};

/** P6-016: a region's own track on the tension layer (the mood table's row still sets its gain). */
export const REGION_TENSION: Readonly<Record<string, string>> = {
  kujo_facility: 'mus_facility_gas_tension_layer',
};
/** P6-016: a gas chamber near the rat works up the region's tension layer in calm moods (`MusicUpdate.gas`). */
export const GAS_TENSION = { gain: 0.7, sec: 1.5 } as const;
/**
 * P3-046: a mission's cutscene tracks to have ready before its cutscene asks for them (a one-shot sting must not start
 * late while its stem renders). Rendered after the playing tracks, like the combat loops.
 */
export const MISSION_CUES: Readonly<Record<string, readonly string[]>> = {
  M20: ['mus_ch2_finale_sting'],
  // P4-034: the white cat's boss loop is ready before his first phase starts; P4-035 the CH3_end sting with it.
  M30: ['mus_boss_shiro', 'mus_ch3_finale_sting'],
  // P5-030: Gonzo's three phase loops are ready before his fight starts; P5-034 the CH4_end sting with them.
  M40: [...GONZO_BOSS_TRACKS, 'mus_ch4_finale_sting'],
  // P6-032: Shiro's three phase tracks are ready before the roof's fight starts.
  // P6-037: the rescue cutscene's piece (M49_rescue, a one-shot).
  M49: [...SHIRO_BOSS_TRACKS, 'mus_shiro_walks_away'],
};
/** P3-046: a sting comes in at once (its first hit is the point), not over SCENE_FADE_IN. */
export const STING_FADE_IN = 0.02;

export const DB3 = Math.pow(10, -3 / 20);

export interface LayerTarget {
  gain: number;
  /** Seconds the ramp to `gain` takes. */
  sec: number;
}

/** The mission layers per mood (the table above). */
export const MOOD_TARGETS: Record<MusicMood, Record<MusicLayer, LayerTarget>> = {
  calm: { bed: { gain: 1, sec: 2 }, tension: { gain: 0, sec: 3 }, chase: { gain: 0, sec: 2 }, fight: { gain: 0, sec: 2 } },
  suspicious: { bed: { gain: 1, sec: 1.5 }, tension: { gain: 0.5, sec: 1.5 }, chase: { gain: 0, sec: 1 }, fight: { gain: 0, sec: 1 } },
  investigating: { bed: { gain: DB3, sec: 1.5 }, tension: { gain: 1, sec: 1.5 }, chase: { gain: 0, sec: 1 }, fight: { gain: 0, sec: 1 } },
  alert: { bed: { gain: 0, sec: 1 }, tension: { gain: 0.5, sec: 1 }, chase: { gain: 1, sec: 0.6 }, fight: { gain: 0, sec: 1 } },
  chase: { bed: { gain: 0, sec: 1 }, tension: { gain: 0.5, sec: 1 }, chase: { gain: 1, sec: 0.6 }, fight: { gain: 0, sec: 1 } },
  hidden: { bed: { gain: 1, sec: 3 }, tension: { gain: 0, sec: 4 }, chase: { gain: 0, sec: 3 }, fight: { gain: 0, sec: 3 } },
  // P3-022: the combat states. The rival chase plays RIVAL_CHASE_TRACK on the chase layer; a fight its own layer.
  rival_chase: { bed: { gain: 0, sec: 1 }, tension: { gain: 0.5, sec: 1 }, chase: { gain: 1, sec: 0.6 }, fight: { gain: 0, sec: 1 } },
  fight: { bed: { gain: 0, sec: 1 }, tension: { gain: 0.5, sec: 1 }, chase: { gain: 0, sec: 0.6 }, fight: { gain: 1, sec: 0.5 } },
  // P4-034: a boss state (bus `music:boss`): the boss loop takes the bed, every layer out (the loop carries the chase itself).
  boss: { bed: { gain: 1, sec: 1 }, tension: { gain: 0, sec: 1 }, chase: { gain: 0, sec: 1 }, fight: { gain: 0, sec: 1 } },
};

/** A scene's new bed fades in over this, the old one out over SCENE_FADE_OUT (quit to title, den to mission). */
export const SCENE_FADE_IN = 1.5;
export const SCENE_FADE_OUT = 1;

/**
 * Voice duck of the music (P7-195: -8 dB, in over 0.12 s, back over 0.6 s; was -6 and 0.4 s). Stinger duck of the ambience:
 * -3 dB, in 0.05 s, back 0.5 s.
 */
export const VOICE_DUCK = { db: -8, attack: 0.12, release: 0.6 } as const;
/** P7-195: the whole ambience bus ducks under a voice or chatter line by the rain duck of P7-355 (-9 dB, 0.25 s in, 1.2 s back). */
export const AMBIENCE_VOICE_DUCK = RAIN_DUCK;
export const STINGER_DUCK = { db: -3, attack: 0.05, release: 0.5 } as const;
/** A dialogue line with no end event (a stop) stops ducking after its seconds times 2 plus 1 s. */
const LINE_SAFETY = (sec: number): number => Math.max(2, sec * 2 + 1);

/** Bar length used when the track data names none (a delivered file without a tempo). */
export const DEFAULT_BAR = 8;
/**
 * Track data for delivered files (bar seconds, looping). A file's tempo goes here when it arrives; until then a delivered
 * file uses DEFAULT_BAR. Placeholder stems use their own grid (`STEM_SPECS`).
 */
export const FILE_TRACKS: Record<string, { bar?: number; loop?: boolean }> = {
  mus_sakazuki: { loop: false },
  // P3-046: the Chapter 2 finale sting is a one-shot (8 s) as a file and as its placeholder stem.
  mus_ch2_finale_sting: { loop: false },
  // P4-035: the Chapter 3 finale sting (12 s) likewise.
  mus_ch3_finale_sting: { loop: false },
  // P5-034: the Chapter 4 finale sting (12 s) likewise.
  mus_ch4_finale_sting: { loop: false },
  // P6-037: the rescue's piece (M49_rescue), one shot as a file and as its placeholder stem.
  mus_shiro_walks_away: { loop: false },
  // P6-040: the den ceremony's piece (CH5_end from s4), one shot as a file and as its placeholder stem.
  mus_ginko_oyabun_ceremony: { loop: false },
};

/** P3-046: a track that plays once and comes in at once (a sting): its placeholder stem is a one-shot (file or not). */
export const isSting = (id: string | null | undefined): boolean => !!id && isOneShotStem(id);

export interface TrackData {
  bar: number;
  loop: boolean;
  /** Loop length in seconds when known (a placeholder stem), else null (a file's own length). */
  loopSec: number | null;
}

/** Bar, looping and loop length of a track as it plays now (a delivered file, or its placeholder stem). */
export function trackData(id: string, delivered: boolean): TrackData {
  const file = FILE_TRACKS[id];
  if (!delivered && isStemId(id)) {
    const s = STEM_SPECS[id];
    const bar = barSeconds(s);
    // P3-046: a one-shot stem (a sting) plays once.
    return { bar, loop: s.oneShot !== true, loopSec: bar * s.bars };
  }
  return { bar: file?.bar ?? DEFAULT_BAR, loop: file?.loop ?? true, loopSec: null };
}

/**
 * Where a looping layer starts: `elapsed` seconds after the bed's bar 1, its playhead at the same place of its own loop,
 * so its bar lines fall on the bed's (both loops are whole bars of one grid). Not a loop (or no epoch): from its start.
 */
export function syncOffset(elapsed: number | null, loopSec: number, loop: boolean): number {
  if (!loop || elapsed === null || !(loopSec > 0)) return 0;
  const o = elapsed % loopSec;
  return o < 0 ? o + loopSec : o;
}

/** The mood one AI state asks for (guards: brain states; cats: their states). */
export function rawMoodOf(state: string): RawMood {
  switch (state) {
    case 'suspicious':
    case 'stirred':
      return 'suspicious';
    case 'investigate':
    case 'investigating':
    case 'awake':
      return 'investigating';
    case 'search':
      return 'search';
    case 'alert':
    case 'crouch':
      return 'alert';
    case 'chase':
    case 'pounce':
    case 'land':
    case 'caught':
      return 'chase';
    default:
      return 'calm';
  }
}

const RANK: Record<RawMood, number> = { calm: 0, suspicious: 1, search: 2, investigating: 3, alert: 4, chase: 5 };

/** The worst mood of the AI states in view. */
export function worstRawMood(states: readonly string[]): RawMood {
  let best: RawMood = 'calm';
  for (const s of states) {
    const m = rawMoodOf(s);
    if (RANK[m] > RANK[best]) best = m;
  }
  return best;
}

/** The director's mood after `raw`: back to calm or a search after an alert or a chase is "hidden" until a new alarm. */
export function nextMood(prev: MusicMood, raw: RawMood): MusicMood {
  if (raw === 'alert' || raw === 'chase') return raw;
  const afterChase = prev === 'alert' || prev === 'chase' || prev === 'hidden' || prev === 'fight' || prev === 'rival_chase';
  if (afterChase && (raw === 'calm' || raw === 'search')) return 'hidden';
  if (raw === 'search') return 'investigating';
  return raw;
}

/** P3-022/P3-046: what a mission prefetches: the combat loops in Chapter 2 on, plus its cutscene cues. Stable arrays. */
const PREFETCH_CACHE = new Map<string, readonly string[]>();
export function prefetchFor(chapter: number, mission: string | null): readonly string[] {
  const combat = chapter >= 2;
  const cues = (mission ? MISSION_CUES[mission] : undefined) ?? NONE;
  if (cues.length === 0) return combat ? COMBAT_TRACKS : NONE;
  const key = `${combat ? 1 : 0}:${mission}`;
  let have = PREFETCH_CACHE.get(key);
  if (!have) {
    have = [...(combat ? COMBAT_TRACKS : NONE), ...cues];
    PREFETCH_CACHE.set(key, have);
  }
  return have;
}

/** The chapter's stealth bed. */
export function chapterBed(chapter: number | undefined): string {
  return chapter === 2 ? 'mus_stealth_ch2' : 'mus_stealth_ch1';
}

/**
 * P5-008: region beds that hold only from a chapter on: the storm drains are the Dobu-kai camp's from Chapter 4 (M31 on);
 * M20's end there (Chapter 2) keeps the Chapter 2 bed. The fight and chase layers stack on it as on any bed.
 */
export const REGION_CHAPTER_BEDS: Readonly<Record<string, { from: number; id: string }>> = {
  storm_drains: { from: 4, id: 'mus_stealth_ch4_camp' },
  // P5-020: the police station is a heist from Chapter 4 (M35); M15's corner box (Chapter 2) keeps the chapter's bed.
  koban: { from: 4, id: 'mus_heist_koban' },
  // P5-024: the bathhouse is the false truce from Chapter 4 (M38); M26's night in Chapter 3 keeps the chapter's bed.
  sento: { from: 4, id: 'mus_truce_tense' },
};

/** P6-025: a region's bed in one weather: the typhoon over the harbor (M44's end, M46); M42's plain rain keeps the chapter's. */
export const REGION_WEATHER_BEDS: Readonly<Record<string, { weather: string; id: string }>> = {
  harbor: { weather: 'storm', id: 'mus_ch5_typhoon_chase' },
};

/** P6-039: a mission's own bed over every region it runs in (M50's relaxed morning courier run), when it has one. */
export const MISSION_BEDS: Readonly<Record<string, string>> = { M50: 'mus_epilogue_courier' };

/** P3-022: the mission bed: the region's own (REGION_BEDS, REGION_CHAPTER_BEDS) or the chapter's stealth bed. */
export function missionBed(chapter: number | undefined, region?: string | null, raid = false, weather?: string | null): string {
  // P6-011: a raided region plays the raid's sirens bed (tension, chase and fight still stack on it).
  if (raid) return RAID_BED;
  const wet = region ? REGION_WEATHER_BEDS[region] : undefined;
  if (wet && wet.weather === weather) return wet.id;
  const late = region ? REGION_CHAPTER_BEDS[region] : undefined;
  if (late && (chapter ?? 0) >= late.from) return late.id;
  return (region ? REGION_BEDS[region] : undefined) ?? chapterBed(chapter);
}

/** P3-022: the combat state now: a fight beats a rival chase; each holds COMBAT_TAIL after its last one ended. */
export function combatMood(c: { fights: number; chases: number; fightEnd: number; chaseEnd: number }, now: number): 'fight' | 'rival_chase' | null {
  if (c.fights > 0 || now < c.fightEnd + COMBAT_TAIL) return 'fight';
  if (c.chases > 0 || now < c.chaseEnd + COMBAT_TAIL) return 'rival_chase';
  return null;
}

export interface MusicUpdate {
  scene: MusicScene;
  /** The mission's chapter (mission scenes). */
  chapter?: number;
  /** A playing cutscene's own track: undefined keeps the bed playing before it, null is silence. */
  cutsceneMusic?: string | null;
  /** AI states in view (guards and cats within the HUD's eye range). */
  ai?: readonly string[];
  /** A chapter card is on screen: its appearance plays the chapter stinger. */
  chapterCard?: boolean;
  /** P3-022: the region the mission is in (a region with its own bed, `REGION_BEDS`). */
  region?: string | null;
  /** P3-046: the mission's id (its cutscene tracks are prefetched, `MISSION_CUES`). */
  mission?: string | null;
  /** P6-011: the current region is raided: the raid's bed (`mus_ch5_sirens`) replaces the mission bed. */
  raid?: boolean;
  /** P6-025: the region's weather (`REGION_WEATHER_BEDS`). */
  weather?: string | null;
  /** P6-016: a gas chamber near the rat is warning, filling or full (`RegionRuntime.gasNear`): the region's tension layer rises. */
  gas?: boolean;
}

/** One track playing on a layer (or fading out of it). */
export interface MusicVoice {
  readonly key: number;
  readonly layer: MusicLayer;
  readonly id: string;
  /** The ramp: from `from` at `t0` to `target` over `sec`. */
  from: number;
  target: number;
  t0: number;
  sec: number;
  leaving: boolean;
  /** Director time it was made; and the bed's epoch it phase locks to (null: a new bed, starts at bar 1). */
  readonly createdAt: number;
  readonly epoch: number | null;
}

export interface StingerPlay {
  kind: StingerKind;
  id: string;
  t: number;
  sec: number;
}

/** A ramp's value at `now`. */
export function rampAt(v: Pick<MusicVoice, 'from' | 'target' | 't0' | 'sec'>, now: number): number {
  if (!(v.sec > 0) || now >= v.t0 + v.sec) return v.target;
  if (now <= v.t0) return v.from;
  return v.from + (v.target - v.from) * ((now - v.t0) / v.sec);
}

/** A duck in dB that moves toward its target at the attack or release speed (dB per second from the depth). */
class Duck {
  private from = 0;
  private to = 0;
  private t0 = 0;
  private sec = 0;
  constructor(private readonly spec: { db: number; attack: number; release: number }) {}
  set(on: boolean, now: number): void {
    const to = on ? this.spec.db : 0;
    if (to === this.to) return;
    const cur = this.db(now);
    this.from = cur;
    this.to = to;
    this.t0 = now;
    this.sec = (Math.abs(to - cur) / Math.abs(this.spec.db)) * (on ? this.spec.attack : this.spec.release);
  }
  db(now: number): number {
    if (!(this.sec > 0) || now >= this.t0 + this.sec) return this.to;
    return this.from + (this.to - this.from) * ((now - this.t0) / this.sec);
  }
  get on(): boolean {
    return this.to !== 0;
  }
}

export interface MusicDirectorDeps {
  now: () => number;
  /** A track change on the bed (the probe's `music:change`). */
  onTrack?: (track: string | null, from: string | null) => void;
  /** A stinger asked for (the player plays it). */
  onStinger?: (s: StingerPlay) => void;
}

/** Seconds a stinger stays in the probe's list. */
const STINGER_KEEP = 5;

export class MusicDirector {
  scene: MusicScene = 'none';
  mood: MusicMood = 'calm';
  chapter: number | null = null;
  /** Director time the current bed started (its bar 1), or null with no bed. */
  epoch: number | null = null;
  private readonly voices: MusicVoice[] = [];
  private serial = 0;
  private readonly voiceDuck = new Duck(VOICE_DUCK);
  private readonly stingerDuck = new Duck(STINGER_DUCK);
  private readonly ambienceVoiceDuck = new Duck(AMBIENCE_VOICE_DUCK);
  /** P7-355: a line spoken outside a dialogue (a hub line, a bark) holds the voice ducks until then (P7-195: the music's too). */
  private speechUntil = 0;
  private lineUntil = 0;
  private lineOn = false;
  private cardWas = false;
  private readonly stingers: StingerPlay[] = [];
  /** A track asked for by `setLayer` from outside the scene logic (AudioBus.music), kept until the scene changes. */
  private manual = false;
  /** P3-022: the fights and rival chases on now (ids from the bus events) and when the last of each ended. */
  private readonly fights = new Set<string>();
  private readonly chases = new Set<string>();
  private fightEnd = -Infinity;
  private chaseEnd = -Infinity;
  /** P4-034: the boss track while a mission's boss state is on (`music:boss`), else null. */
  boss: string | null = null;
  /** P6-032: the boss fight's phase (`boss:phase`), 0 with none. */
  bossPhase = 0;
  /**
   * P3-022: tracks the player should have ready before any voice asks for them (rendered after the playing ones): the
   * fight and rival chase loops in a Chapter 2 or later mission, so the first fight's loop is not waiting on its render.
   */
  prefetch: readonly string[] = [];

  constructor(private readonly deps: MusicDirectorDeps) {}

  private get now(): number {
    return this.deps.now();
  }

  /** The bed's track (null: none). */
  get track(): string | null {
    return this.active('bed')?.id ?? null;
  }

  /** Every voice, playing and leaving. */
  allVoices(): readonly MusicVoice[] {
    return this.voices;
  }

  active(layer: MusicLayer): MusicVoice | undefined {
    return this.voices.find((v) => v.layer === layer && !v.leaving);
  }

  /** A voice's envelope (0..1) now. */
  envelope(v: MusicVoice, now = this.now): number {
    return rampAt(v, now);
  }

  /** The music duck now (linear) and in dB. */
  duckDb(now = this.now): number {
    this.expireLine(now);
    this.voiceDuck.set(this.lineOn || now < this.speechUntil, now);
    return this.voiceDuck.db(now);
  }
  duckGain(now = this.now): number {
    return Math.pow(10, this.duckDb(now) / 20);
  }

  /** The ambience duck under a stinger (dB and linear). */
  ambienceDuckDb(now = this.now): number {
    let end = -Infinity;
    for (const s of this.stingers) end = Math.max(end, s.t + s.sec);
    // The release starts when the last stinger ended, whenever this is read.
    if (this.stingerDuck.on && now >= end) this.stingerDuck.set(false, end);
    return this.stingerDuck.db(now);
  }
  ambienceDuckGain(now = this.now): number {
    return Math.pow(10, this.ambienceDuckDb(now) / 20);
  }

  /** P7-195 (P7-355 for the rain): the ambience's voice duck now (linear): down while a dialogue line or any spoken line plays, back up after. */
  ambienceVoiceDuckGain(now = this.now): number {
    this.expireLine(now);
    this.ambienceVoiceDuck.set(this.lineOn || now < this.speechUntil, now);
    return Math.pow(10, this.ambienceVoiceDuck.db(now) / 20);
  }
  /** P7-355's name for it (the rain layers duck with the whole ambience bus). */
  rainDuckGain(now = this.now): number {
    return this.ambienceVoiceDuckGain(now);
  }

  /** P7-355: a line is spoken (a bark or a hub line has no dialogue event): the voice ducks hold for its length. */
  speech(seconds: number): void {
    this.speechUntil = Math.max(this.speechUntil, this.now + seconds + 0.4);
  }

  /** A dialogue line is on (its `seconds` bound a line that never gets an end event) or ended. */
  voiceLine(on: boolean, seconds = 4): void {
    const now = this.now;
    this.lineOn = on;
    if (!on) this.speechUntil = 0;
    this.lineUntil = on ? now + LINE_SAFETY(seconds) : 0;
    this.voiceDuck.set(on, now);
  }

  get voiceActive(): boolean {
    return this.lineOn;
  }

  private expireLine(now: number): void {
    if (this.lineOn && now >= this.lineUntil) {
      this.lineOn = false;
      this.voiceDuck.set(false, this.lineUntil);
    }
  }

  /**
   * P3-022: a fight or a rival chase starts (`on`) or ends (bus `fight:start`/`fight:end`, `chase:start`/`chase:end`).
   * The state holds COMBAT_TAIL after the last one of its kind ended. A win (a fight won, a chase won or escaped) plays
   * the win stinger. An end for an id that never started changes nothing.
   */
  combat(kind: CombatKind, id: string, on: boolean, outcome?: CombatOutcome): void {
    const set = kind === 'fight' ? this.fights : this.chases;
    if (on) {
      set.add(id);
      return;
    }
    if (!set.delete(id)) return;
    const now = this.now;
    if (set.size === 0) {
      if (kind === 'fight') this.fightEnd = now;
      else this.chaseEnd = now;
    }
    if (outcome === 'won' || (kind === 'chase' && outcome === 'escaped')) this.stinger('win');
  }

  /** P3-022: the rat was knocked out: the knock out stinger when it was by damage or during a fight or rival chase. */
  knockout(cause: string): void {
    if (cause === 'health' || this.combatState() !== null) this.stinger('knockout');
  }

  /** P3-022: no fight or chase any more, no tail (a mission start or a checkpoint restart). */
  clearCombat(): void {
    this.fights.clear();
    this.chases.clear();
    this.fightEnd = -Infinity;
    this.chaseEnd = -Infinity;
  }

  /** P3-022: the combat state now (null: none), for the probe and the mood. */
  combatState(now = this.now): 'fight' | 'rival_chase' | null {
    return combatMood({ fights: this.fights.size, chases: this.chases.size, fightEnd: this.fightEnd, chaseEnd: this.chaseEnd }, now);
  }

  /** P3-022: the probe's view of the combat state. */
  combatInfo(now = this.now): { state: 'fight' | 'rival_chase' | null; fights: string[]; chases: string[]; fightEnded: number | null; chaseEnded: number | null } {
    const ago = (t: number): number | null => (Number.isFinite(t) ? Math.round((now - t) * 1000) / 1000 : null);
    return { state: this.combatState(now), fights: [...this.fights], chases: [...this.chases], fightEnded: ago(this.fightEnd), chaseEnded: ago(this.chaseEnd) };
  }

  /** P4-034: a mission's boss state: `track` takes the bed (the `boss` mood) until null. Applied on the next update. */
  setBoss(track: string | null): void {
    this.boss = track;
    if (track === null) this.bossPhase = 0;
  }

  /** P6-032: a boss fight's phase started (`boss:phase`): the boss track's phase mix (`bossMix`) takes over on the next update. */
  setBossPhase(n: number): void {
    this.bossPhase = n;
  }

  /** Plays a stinger (caught, complete, chapter, detected); the ambience ducks under it. */
  stinger(kind: StingerKind): StingerPlay {
    const now = this.now;
    const s: StingerPlay = { kind, id: STINGER_IDS[kind], t: now, sec: stingerSeconds(kind) };
    this.stingers.push(s);
    while (this.stingers.length > 0 && (this.stingers[0] as StingerPlay).t < now - STINGER_KEEP) this.stingers.shift();
    this.stingerDuck.set(true, now);
    this.deps.onStinger?.(s);
    return s;
  }

  recentStingers(now = this.now): StingerPlay[] {
    return this.stingers.filter((s) => s.t >= now - STINGER_KEEP);
  }

  /**
   * Puts track `id` on `layer` with a target gain reached in `sec` (null fades the layer out). The same track retargets
   * its ramp; another track fades the old one out (SCENE_FADE_OUT) and comes in from 0. A new bed starts a new epoch.
   */
  setLayer(layer: MusicLayer, id: string | null, gain = 1, sec = SCENE_FADE_IN, o: { manual?: boolean } = {}): void {
    if (o.manual) this.manual = true;
    const now = this.now;
    const cur = this.active(layer);
    if (cur && cur.id === id) {
      if (Math.abs(cur.target - gain) > 1e-9) this.retarget(cur, gain, sec, now);
      return;
    }
    if (cur) {
      cur.leaving = true;
      this.retarget(cur, 0, Math.min(SCENE_FADE_OUT, sec > 0 ? Math.max(sec, 0.3) : SCENE_FADE_OUT), now);
    }
    if (layer === 'bed') {
      this.epoch = id === null ? null : now;
      if ((cur?.id ?? null) !== id) this.deps.onTrack?.(id, cur?.id ?? null);
    }
    if (id === null) return;
    this.voices.push({ key: ++this.serial, layer, id, from: 0, target: gain, t0: now, sec, leaving: false, createdAt: now, epoch: layer === 'bed' ? null : this.epoch });
  }

  private retarget(v: MusicVoice, gain: number, sec: number, now: number): void {
    v.from = rampAt(v, now);
    v.target = gain;
    v.t0 = now;
    v.sec = sec;
  }

  /** Every layer out (quit, a test's stop). */
  stopAll(): void {
    for (const l of MUSIC_LAYERS) this.setLayer(l, null, 0, SCENE_FADE_OUT);
    this.scene = 'none';
    this.manual = false;
    this.clearCombat();
  }

  /**
   * Once a frame: the scene's tracks and (in a mission) the mood's layer targets; drops voices that finished leaving.
   * Without an input only the envelopes and ducks advance (manual tracks stay).
   */
  update(input?: MusicUpdate): void {
    const now = this.now;
    if (input) {
      const card = input.chapterCard === true;
      if (card && !this.cardWas) this.stinger('chapter');
      this.cardWas = card;
      const sceneChanged = input.scene !== this.scene || (input.scene === 'mission' && (input.chapter ?? 1) !== this.chapter);
      if (sceneChanged || !this.manual) this.applyScene(input, sceneChanged);
    }
    this.expireLine(now);
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const v = this.voices[i] as MusicVoice;
      if (v.leaving && now >= v.t0 + v.sec) this.voices.splice(i, 1);
    }
  }

  private applyScene(input: MusicUpdate, changed: boolean): void {
    if (changed) this.manual = false;
    // P4-034: a boss state is kept over a scene change (a checkpoint's loading screen); only the mission scene plays it, and
    // its script's end or the next mission's start clears it.
    if (input.scene !== 'mission') this.prefetch = NONE;
    const prevBed = this.track;
    this.scene = input.scene;
    this.chapter = input.scene === 'mission' ? (input.chapter ?? 1) : null;
    switch (input.scene) {
      case 'mission': {
        this.prefetch = prefetchFor(input.chapter ?? 1, input.mission ?? null);
        if (this.boss) {
          // P4-034: the boss loop is the bed; the AI layers stay out (the loop is the chase).
          const t = MOOD_TARGETS.boss;
          this.mood = 'boss';
          const mix = bossMix(this.boss, this.bossPhase);
          this.setLayer('bed', mix.bed, t.bed.gain, t.bed.sec);
          // P6-032: the phase's layer rides the tension layer; with none the layer stays out.
          if (mix.layer) this.setLayer('tension', mix.layer, 1, BOSS_LAYER_SEC);
          else this.setLayer('tension', this.active('tension')?.id ?? 'mus_tension_layer', t.tension.gain, BOSS_LAYER_SEC);
          this.setLayer('chase', this.active('chase')?.id ?? 'mus_chase', t.chase.gain, t.chase.sec);
          if (this.active('fight')) this.setLayer('fight', FIGHT_TRACK, t.fight.gain, t.fight.sec);
          return;
        }
        const mood = this.combatState() ?? nextMood(this.mood, worstRawMood(input.ai ?? []));
        const t = MOOD_TARGETS[mood];
        const bed = (input.mission ? MISSION_BEDS[input.mission] : undefined) ?? missionBed(input.chapter, input.region, input.raid === true, input.weather);
        const fresh = this.track !== bed;
        this.mood = mood;
        this.setLayer('bed', bed, t.bed.gain, fresh ? Math.max(SCENE_FADE_IN, t.bed.sec) : t.bed.sec);
        // P6-016: a region's own tension track; a gas chamber near the rat lifts it (only that region's, never the AI's pulse).
        const tension = (input.region ? REGION_TENSION[input.region] : undefined) ?? 'mus_tension_layer';
        const gasUp = input.gas === true && tension !== 'mus_tension_layer' && t.tension.gain < GAS_TENSION.gain;
        this.setLayer('tension', tension, gasUp ? GAS_TENSION.gain : t.tension.gain, gasUp ? GAS_TENSION.sec : t.tension.sec);
        // P3-022: a rival chase puts its own loop on the chase layer; a guard alert or chase the usual one; any other mood
        // keeps the track that is there and fades it (so the rival loop leaves over the hidden ramp, not a swap).
        const chaseId = mood === 'rival_chase' ? RIVAL_CHASE_TRACK : mood === 'alert' || mood === 'chase' ? 'mus_chase' : (this.active('chase')?.id ?? 'mus_chase');
        this.setLayer('chase', chaseId, t.chase.gain, t.chase.sec);
        // The fight layer exists from the first fight of a mission on (its stem renders then, not at every mission start).
        if (t.fight.gain > 0 || this.active('fight')) this.setLayer('fight', FIGHT_TRACK, t.fight.gain, t.fight.sec);
        return;
      }
      case 'cutscene': {
        this.mood = 'calm';
        const id = input.cutsceneMusic === undefined ? prevBed : input.cutsceneMusic;
        // P3-046: a sting (a one-shot) comes in at once; any other cutscene track over the scene fade.
        this.setLayer('bed', id, 1, isSting(id) ? STING_FADE_IN : SCENE_FADE_IN);
        this.setLayer('tension', null, 0, SCENE_FADE_OUT);
        this.setLayer('chase', null, 0, SCENE_FADE_OUT);
        this.setLayer('fight', null, 0, SCENE_FADE_OUT);
        return;
      }
      default: {
        this.mood = 'calm';
        const id = sceneTrack(input.scene);
        this.setLayer('bed', id, 1, SCENE_FADE_IN);
        this.setLayer('tension', null, 0, SCENE_FADE_OUT);
        this.setLayer('chase', null, 0, SCENE_FADE_OUT);
        this.setLayer('fight', null, 0, SCENE_FADE_OUT);
      }
    }
  }
}

/** The track of a scene that is not a mission or a cutscene. Results play the den theme (the way home). */
export function sceneTrack(scene: MusicScene): string | null {
  switch (scene) {
    case 'title':
      return 'mus_title';
    case 'den':
    case 'results':
      return 'mus_den_theme';
    case 'cooking':
      return 'mus_cooking';
    case 'flashback':
      return 'mus_flashback';
    default:
      return null;
  }
}

// ---- Master limiter (the mix section) ------------------------------------------------------------------------------

/**
 * The master bus limiter: a DynamicsCompressorNode at threshold -3 dB, ratio 12, hard knee, fast attack, so nothing
 * clips. Web Audio's compressor adds a makeup gain of (1 / full range gain)^0.6 (spec, "Computing the makeup gain"),
 * +1.65 dB here; a trim gain after it takes that back out, so the mix under the threshold plays at its own level.
 */
export const LIMITER = { threshold: -3, ratio: 12, knee: 0, attack: 0.002, release: 0.2 } as const;

/** The compressor's static curve (dB in to dB out) for a hard knee. */
export function limiterCurveDb(inDb: number, l: { threshold: number; ratio: number } = LIMITER): number {
  return inDb <= l.threshold ? inDb : l.threshold + (inDb - l.threshold) / l.ratio;
}

/** The trim (linear) that cancels the compressor's makeup gain. */
export function limiterTrim(l: { threshold: number; ratio: number } = LIMITER): number {
  const fullRangeGain = Math.pow(10, limiterCurveDb(0, l) / 20);
  return Math.pow(fullRangeGain, 0.6);
}

/** The soft ceiling after the limiter: never above -1.15 dBFS (0.876), the identity under the knee. */
export const CEILING = { knee: Math.pow(10, -3 / 20), top: Math.pow(10, -1 / 20) } as const;

/** The ceiling's transfer curve for one sample (inputs past full scale clamp to it, as a WaveShaper does). */
export function ceiling(x: number): number {
  const a = Math.abs(Math.max(-1, Math.min(1, x)));
  if (a <= CEILING.knee) return Math.max(-1, Math.min(1, x));
  const w = CEILING.top - CEILING.knee;
  const y = CEILING.knee + w * Math.tanh((a - CEILING.knee) / w);
  return x < 0 ? -y : y;
}
