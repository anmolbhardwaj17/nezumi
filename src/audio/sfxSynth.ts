/**
 * Gameplay sound kit (P5-052): every gameplay sfx id with no delivered file plays a synthesized take of its class, never
 * the generic blip. Fourteen classes, picked by keyword rules on the id (first match wins):
 *
 * - thud: landings, knockback, steps of humans, doors, slams, drops, a body slumping (P5-011)
 * - chomp: bites, a blocked bite (jaws on a guard), gnawing, eating
 * - crack: the finisher, a heavy hit, snaps, traps, breaking glass, the firecracker
 * - squeak: rat squeaks and squeals, hurt, pups, chirps, whistles, the crow's call
 * - whoosh: dodge, lunge, throw, jumps, swings, wings, sweeps
 * - clink: coins, the magnet, keypad digits, bell ticks, steel rings and clangs
 * - chime: a pop then two bright notes (pickups, the right code, a purchase, a perfect dish)
 * - splash: water entry, strokes, pours, floods
 * - rattle: drawers, grates, junk, shelves, cans rolling
 * - buzz: a wrong key, alarms, sparks, motors
 * - hiss: sprays, fuses, sizzles, sneezes, tearing paper
 * - growl: growls, roars, snores, engines
 * - creak: cords, valves, doors, scrapes
 * - click: UI ticks, a flashlight, a lighter
 *
 * Each id gets its own take (seeded by its id hash: a little different pitch and timing inside its class), mono at
 * 24 kHz, made once on first use. Each play varies its pitch and level a little (`playJitter`), and a voice cap
 * (`SfxVoiceCap`) keeps rapid repeats from piling up. Ids that other systems already cover (stingers, rat foley,
 * ambience loops and one-shot takes, `_loop` beds) are left to them: `placeholderRoute` says which path an id takes.
 * Pure except `sfxClassBuffer`, so vitest covers the synthesis and the mix.
 */
import { hashId } from './blip';
import { burst, highPass, lowPass, noise, oneShotClass, ring, type OneShotClass } from './oneShotSynth';
import { rng, placeholderClass, type PlaceholderClass } from './placeholders';
import { isFoleyId } from './foley';
import { stingerKindOf } from './placeholderMusic';

export type SfxClass = 'thud' | 'chomp' | 'crack' | 'squeak' | 'whoosh' | 'clink' | 'chime' | 'splash' | 'rattle' | 'buzz' | 'hiss' | 'growl' | 'creak' | 'click';
export const SFX_CLASSES: readonly SfxClass[] = ['thud', 'chomp', 'crack', 'squeak', 'whoosh', 'clink', 'chime', 'splash', 'rattle', 'buzz', 'hiss', 'growl', 'creak', 'click'];

export const SFX_RATE = 24000;

/** Length of each class's take (seconds). */
export const SFX_SECONDS: Record<SfxClass, number> = {
  thud: 0.35,
  chomp: 0.24,
  crack: 0.6,
  squeak: 0.3,
  whoosh: 0.42,
  clink: 0.45,
  chime: 0.7,
  splash: 0.6,
  rattle: 0.55,
  buzz: 0.45,
  hiss: 0.5,
  growl: 0.75,
  creak: 0.6,
  click: 0.07,
};

/**
 * Peak of each class's take (before the play gain). Short bright classes peak lower so their loudness (a 50 ms RMS)
 * lands near the others: a click or a clink at the crack's peak would stab.
 */
export const SFX_PEAK: Record<SfxClass, number> = {
  thud: 0.6,
  chomp: 0.7,
  crack: 0.7,
  squeak: 0.32,
  whoosh: 0.4,
  clink: 0.32,
  chime: 0.34,
  splash: 0.45,
  rattle: 0.4,
  buzz: 0.28,
  hiss: 0.3,
  growl: 0.45,
  creak: 0.36,
  click: 0.3,
};

/**
 * The level every class take plays at under its event gain (after distance and the sfx and master volumes). 0.3 puts
 * the loudest class (the crack) near -19 dBFS at the speakers with the default volumes, about 11 dB over the old blip and
 * well under a voice line (files normalized near -1 dBFS peak) and the master limiter (-3 dBFS): see sfxSynth.test.ts.
 */
export const SFX_SYNTH_MIX = 0.3;

/**
 * The level an sfx loop's placeholder bed (a hose, a trickle: `placeholders.ts`) plays at under its gain: the ambience
 * channel's default over the sfx channel's (0.7 / 0.9), so a gameplay bed sits like an ambience bed.
 */
export const SFX_LOOP_MIX = 0.78;

/** Keyword rules on the id (first match wins). Ids other systems cover never reach these (see `placeholderRoute`). */
const RULES: Array<[RegExp, SfxClass]> = [
  // P7-294: a watcher's scan: the tension swell as he looks round and its release are air (a swell), not a hit.
  [/watcher_tension_(rise|release)/, 'whoosh'],
  // Chapter 5 (the raid, the facility, the harbor, the typhoon, the epilogue): ids the general keywords below miss.
  [/klaxon|siren/, 'buzz'],
  // P6-011 (with the P6-009 requests): the Kujo trap's clamp snaps shut; the boat's timer ticks, its gangway clanks up, its
  // engine pulls away; the valve wheel's metal squeal is a creak, not a rat; the Thread-Line's low stamina warning buzzes.
  [/trap_clamp/, 'crack'],
  [/timer_tick/, 'click'],
  // P6-004: the results screen: a click per row, the grade stamp lands like a stamp on paper.
  [/results_tick/, 'click'],
  // P7-222: a cutscene caption types on as a short run of clicks; its title hit is a soft thud (`thump`, below).
  [/caption_type/, 'click'],
  [/results_stamp/, 'thud'],
  [/lift_clank/, 'rattle'],
  [/pulls_away/, 'growl'],
  [/wheel_turn_squeal/, 'creak'],
  [/stamina_low/, 'buzz'],
  [/_crash/, 'crack'],
  [/cage_clasp/, 'clink'],
  [/cage_door|rear_door_open|brake_stop|taut_hold|squeegee|trapped_struggle/, 'creak'],
  [/cloth_pass/, 'whoosh'],
  [/vent_open|breath_filter|rustle/, 'hiss'],
  [/horn|truck_idle|murmur/, 'growl'],
  [/sprinkler|rain_wet/, 'splash'],
  [/boots_rush|thump|stampede|walks_away/, 'thud'],
  // Electric and error sounds first: "cable_gnaw_spark" is a spark, "keypad_wrong" a buzzer, not a digit.
  [/spark|zap|keypad_wrong|alarm_bell|cook_(burn|miss)|servo|whirr|optional_lost/, 'buzz'],
  // Hits that stop the world: the finisher, a lunge that lands, snaps and breaks.
  [/finisher|hit_heavy|guard_break|snap|trap_slam|glass_break|firecracker$|impulse_clap/, 'crack'],
  // Jaws: bites, a bite on a braced rat (P4-082 guard), gnawing, eating.
  [/bite|combat_block|gnaw|_eat(ing)?$|chop/, 'chomp'],
  // Air: dodges, lunges, throws, jumps, swings, wings, sweeps (gust_whistle is wind, not a whistle).
  [/whoosh|dodge|lunge|throw|toss|_jump$|thread_line_(fire|zip)|crow_(dive|wing)|gust|gutter_slide|bicycle_pass|sweep|scrub|brush|shuffle|door_auto/, 'whoosh'],
  [/squeak|squeal|chirp|_hurt$|crow_caw|whistle|nuzzle/, 'squeak'],
  [/hiss|fuse|sizzle|sneeze|puff|season|tear|_rip$|cough|crackle/, 'hiss'],
  [/growl|roar|snore|purr|engine|pull_away|rumble/, 'growl'],
  [/creak|groan|scrape|locker_open|fridge_door/, 'creak'],
  [/ui_(click|hover)|flashlight_click|lighter|beat_tick/, 'click'],
  [/rat_pickup|cheese_pickup|unlock_chime|keypad_right|purchase|cook_perfect|grade_stinger|door_chime|bell_ring|optional_done/, 'chime'],
  // Coins pick up as a clink (the cheese is the chime above: "rat_pickup").
  [/coin_pickup|clink|keypad_beep|bell_tick|jingle|parry|clang|spoon_boing|pachinko_balls|cook_plate/, 'clink'],
  [/splash|swim|dive|slosh|pour|raft|water|flood|drain|stir|slip/, 'splash'],
  [/rattle|drawer|grate|clatter|jar_|bottle_roll|can_knock|duct|shutter|coin_bag/, 'rattle'],
  [/step|stomp|slam|knock|drop|thud|kick|pounce|paws|set$|clunk|back_door|wall_kick|knockout|slump/, 'thud'],
];

/**
 * The gameplay class of an sfx id, or null. Ambience ids (`sfx_amb_*`, room tones), `_loop` beds, stingers and rat
 * foley belong to their own placeholders and get null here.
 */
export function sfxClassOf(id: string): SfxClass | null {
  const s = id.toLowerCase();
  if (s.startsWith('sfx_amb_') || s.startsWith('sfx_room_tone_') || s.endsWith('_loop')) return null;
  if (stingerKindOf(id) || isFoleyId(id)) return null;
  // The ambience-style takes some gameplay ids already have (P2B-018: a far train, a bell, a cat's mew, drips, steel
  // balls, small creatures and clutter) stay on them unless a rule above names the id first.
  const name = s.slice(4);
  for (const [re, cls] of RULES) if (re.test(name)) return cls;
  return null;
}

/** Ids whose one-shot take (oneShotSynth) fits better than any gameplay class: they keep it. */
const KEEP_TAKE = /^sfx_(drip_|creature_|clutter_|steel_ball_|ball_box_)|train_(overhead|pass)|bicycle_bell|small_bell|mew|meow|drip|plink/;

/** How the bus plays an id with no delivered file. */
export type PlaceholderRoute =
  | { kind: 'stinger' }
  | { kind: 'foley' }
  | { kind: 'ambience' }
  | { kind: 'loop'; cls: PlaceholderClass }
  | { kind: 'take'; cls: OneShotClass }
  | { kind: 'gameplay'; cls: SfxClass }
  | { kind: 'blip' };

/**
 * The placeholder path of an id when no file is delivered (the bus's order): a stinger is music; rat foley has its
 * surface takes; ambience ids belong to the mixer; `_loop` beds and room tones loop a placeholder bed; ids with a fitting one-shot take keep it; every
 * other gameplay id plays its class; anything left is the blip.
 */
export function placeholderRoute(id: string): PlaceholderRoute {
  if (stingerKindOf(id)) return { kind: 'stinger' };
  if (isFoleyId(id)) return { kind: 'foley' };
  const s = id.toLowerCase();
  // The ambience mixer plays these: a bed loops its placeholder, a one-shot plays its take (ambienceData tests both).
  if (s.startsWith('sfx_amb_')) return { kind: 'ambience' };
  if (s.endsWith('_loop') || s.startsWith('sfx_room_tone_')) return { kind: 'loop', cls: placeholderClass(s) };
  const take = oneShotClass(s);
  if (take && KEEP_TAKE.test(s)) return { kind: 'take', cls: take };
  const cls = sfxClassOf(id);
  if (cls) return { kind: 'gameplay', cls };
  if (take) return { kind: 'take', cls: take };
  return { kind: 'blip' };
}

// ---- synthesis -----------------------------------------------------------------------------------------------------

/** How big the source of an id is: -1 small (a pup, a coin) to 1 big (Gonzo, a human, a van). Lowers pitch and slows. */
function sizeOf(id: string): number {
  if (/gonzo|human|boot|van_|stomp|flood|heavy|finisher|gate|sneaker/.test(id)) return 1;
  if (/pup|kitten|kobu|small|coin|ui_|tick|keypad|capsule|pellet/.test(id)) return -1;
  return 0;
}

/** One-pole low pass whose cutoff follows `hz(i)` (a sweep). */
function sweepLowPass(x: Float32Array, hz: (i: number) => number, rate: number): void {
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    const a = 1 - Math.exp((-2 * Math.PI * hz(i)) / rate);
    y += a * ((x[i] as number) - y);
    x[i] = y;
  }
}

/** Scales the peak to `peak` and fades both ends (2 ms in, up to 30 ms out) so a take never clicks. */
function finishTake(x: Float32Array, peak: number, rate: number): Float32Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i] as number));
  const k = m > 0 ? peak / m : 0;
  const fin = Math.max(1, Math.round(0.002 * rate));
  const fout = Math.max(1, Math.min(Math.round(0.03 * rate), Math.round(x.length * 0.3)));
  for (let i = 0; i < x.length; i++) {
    let g = k;
    if (i < fin) g *= i / fin;
    const left = x.length - 1 - i;
    if (left < fout) g *= left / fout;
    x[i] = (x[i] as number) * g;
  }
  return x;
}

/** A low body with a falling pitch and a short dull knock of filtered noise on top. */
function synthThud(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  const f = (95 + r() * 30) * Math.pow(0.75, size);
  ring(x, 0, f, 1, 0.07 * (1 + 0.3 * size), rate, -0.45);
  ring(x, 0, f * 2.1, 0.25, 0.03, rate, -0.3);
  burst(x, 0, 0.55, 0.012, 60, 900 - 200 * size, rate, r);
  lowPass(x, 1400, rate);
  return x;
}

/** Jaws: a crisp tooth clack, a wet crunch and a short meaty body, then a smaller second crunch as they grind. */
function synthChomp(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  const s = (k: number): number => Math.round(k * rate);
  ring(x, 0, (1150 + r() * 250) * Math.pow(0.85, size), 0.45, 0.012, rate, -0.2);
  burst(x, 0, 0.8, 0.006, 1400, 6000, rate, r);
  ring(x, 0, 170 + r() * 40, 0.7, 0.035, rate, -0.35);
  burst(x, s(0.012), 0.5, 0.018, 500, 3200, rate, r);
  const second = 0.055 + r() * 0.025;
  burst(x, s(second), 0.45, 0.01, 1200, 5000, rate, r);
  ring(x, s(second), 900 + r() * 200, 0.2, 0.01, rate);
  burst(x, s(second + 0.03), 0.2, 0.02, 600, 2500, rate, r);
  return x;
}

/** A hard broadband snap, a bright split, a deep punch under it and a short gritty tail: the hit that stops the world. */
function synthCrack(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  burst(x, 0, 1.2, 0.005, 900, 11000, rate, r);
  ring(x, 0, 2300 + r() * 500, 0.45, 0.012, rate);
  ring(x, 0, 1100 + r() * 300, 0.3, 0.02, rate);
  ring(x, 0, (62 + r() * 12) * Math.pow(0.85, size), 0.8, 0.12, rate, -0.5);
  ring(x, 0, 140 + r() * 30, 0.3, 0.05, rate, -0.4);
  burst(x, Math.round(0.004 * rate), 0.65, 0.08, 500, 5000, rate, r);
  return x;
}

/** A rat squeak: a quick chirp up and back down with a little vibrato and a nasal second harmonic. */
function synthSqueak(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  const f0 = (2300 + r() * 900) * Math.pow(0.7, size);
  const air = noise(n, r);
  highPass(air, 2500, rate);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const shape = Math.sin(Math.PI * Math.min(1, u * 1.6));
    const f = f0 * (0.82 + 0.38 * shape) * (1 + 0.025 * Math.sin(2 * Math.PI * 32 * (i / rate)));
    ph += (2 * Math.PI * f) / rate;
    const env = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.15)), 0.6) * (u < 0.87 ? 1 : 0);
    x[i] = env * (Math.sin(ph) + 0.35 * Math.sin(2 * ph) + 0.08 * (air[i] as number));
  }
  return x;
}

/** Air rushing past: noise through a low pass that sweeps up and back down, the swell peaking a little before the middle. */
function synthWhoosh(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = noise(n, r);
  const top = (2600 + r() * 900) * Math.pow(0.75, size);
  const peakAt = 0.35 + r() * 0.1;
  sweepLowPass(x, (i) => 250 + top * Math.pow(Math.sin(Math.PI * Math.min(1, (i / n) * (0.5 / peakAt))), 2), rate);
  highPass(x, 180, rate);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const env = u < peakAt ? Math.pow(u / peakAt, 1.6) : Math.pow(1 - (u - peakAt) / (1 - peakAt), 2.2);
    x[i] = (x[i] as number) * env;
  }
  return x;
}

/** Small metal: two or three bright inharmonic rings and a tick (a clang rings lower and longer). */
function synthClink(n: number, rate: number, r: () => number, size: number, id: string): Float32Array {
  const x = new Float32Array(n);
  const clang = /clang|parry|boing/.test(id);
  const f = (clang ? 900 + r() * 300 : 2600 + r() * 1200) * Math.pow(0.85, size);
  const tau = clang ? 0.16 : 0.09;
  ring(x, 0, f, 0.6, tau, rate);
  ring(x, 0, f * 2.41, 0.3, tau * 0.5, rate);
  ring(x, 0, f * 3.93, 0.15, tau * 0.3, rate);
  burst(x, 0, 0.3, 0.003, 2500, 11000, rate, r);
  if (!clang && r() < 0.7) {
    const at = Math.round((0.06 + r() * 0.05) * rate);
    ring(x, at, f * 1.12, 0.3, 0.05, rate);
    ring(x, at, f * 2.7, 0.12, 0.025, rate);
  }
  return x;
}

/** A soft pop, then two bright bell notes a major third apart: a reward. */
function synthChime(n: number, rate: number, r: () => number): Float32Array {
  const x = new Float32Array(n);
  ring(x, 0, 520, 0.5, 0.018, rate, 0.9);
  const base = 1046.5 * (r() < 0.5 ? 1 : 1.122);
  for (const [at, f, a] of [[0.05, base, 0.6], [0.13, base * 1.26, 0.7]] as const) {
    const s = Math.round(at * rate);
    ring(x, s, f, a, 0.17, rate);
    ring(x, s, f * 2, a * 0.25, 0.08, rate);
    ring(x, s, f * 3.01, a * 0.1, 0.05, rate);
  }
  return x;
}

/** Water: a noisy slap, then a scatter of rising bubble blips. */
function synthSplash(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  const body = noise(n, r);
  lowPass(body, 2600 - 600 * size, rate);
  highPass(body, 150, rate);
  const att = Math.round(0.006 * rate);
  for (let i = 0; i < n; i++) x[i] = (body[i] as number) * Math.min(1, i / att) * Math.exp(-i / ((0.09 + 0.04 * size) * rate)) * 0.9;
  const count = 6 + Math.floor(r() * 5);
  for (let k = 0; k < count; k++) {
    const at = Math.round((0.03 + r() * 0.32) * rate);
    ring(x, at, (500 + r() * 900) * Math.pow(0.8, size), 0.25 * (1 - k / count), 0.012, rate, 0.6);
  }
  return x;
}

/** A run of fast hollow knocks, dying away: a drawer, a grate, junk. */
function synthRattle(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  const f = (380 + r() * 220) * Math.pow(0.85, size);
  const len = n / rate;
  let at = 0.003;
  while (at < len * 0.8) {
    const u = at / len;
    const a = Math.pow(1 - u, 1.3) * (0.55 + r() * 0.45);
    burst(x, Math.round(at * rate), 0.6 * a, 0.005, 250, 4000, rate, r);
    ring(x, Math.round(at * rate), f * (0.9 + r() * 0.25), 0.3 * a, 0.02, rate);
    at += 0.022 + r() * 0.035;
  }
  return x;
}

/** A nasal buzzer: a square-ish low tone in two short pulses (err-err). */
function synthBuzz(n: number, rate: number, r: () => number): Float32Array {
  const x = new Float32Array(n);
  const f = 118 + r() * 30;
  let ph = 0;
  const p1 = 0.17;
  const gap = 0.05;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    ph += (2 * Math.PI * f) / rate;
    let v = 0;
    for (let h = 1; h <= 11; h += 2) v += Math.sin(h * ph) / h;
    const on = (t < p1 ? 1 : 0) + (t > p1 + gap && t < 2 * p1 + gap ? 1 : 0);
    x[i] = v * on;
  }
  lowPass(x, 2600, rate);
  lowPass(x, 3400, rate);
  // Soft edges on each pulse.
  const edge = Math.round(0.006 * rate);
  for (const [s, e] of [[0, p1], [p1 + gap, 2 * p1 + gap]] as const) {
    const a = Math.round(s * rate);
    const b = Math.min(n, Math.round(e * rate));
    for (let k = 0; k < edge; k++) {
      if (a + k < n) x[a + k] = (x[a + k] as number) * (k / edge);
      if (b - 1 - k >= 0) x[b - 1 - k] = (x[b - 1 - k] as number) * (k / edge);
    }
  }
  return x;
}

/** High airy noise with a quick attack and a held body: sprays, fuses, sizzles, a tear. */
function synthHiss(n: number, rate: number, r: () => number, id: string): Float32Array {
  const x = noise(n, r);
  highPass(x, 2600, rate);
  highPass(x, 2600, rate);
  const crackly = /fuse|sizzle|crackle|tear|rip/.test(id);
  for (let i = 0; i < n; i++) {
    const u = i / n;
    const env = Math.min(1, u / 0.04) * (u < 0.55 ? 1 : Math.pow(1 - (u - 0.55) / 0.45, 1.5));
    x[i] = (x[i] as number) * env * 0.6;
  }
  if (crackly) for (let at = 0.01; at < (n / rate) * 0.85; at += 0.012 + r() * 0.04) burst(x, Math.round(at * rate), 0.6 * (0.4 + r() * 0.6), 0.0015, 1500, 9000, rate, r);
  return x;
}

/** A low rough voice: a sawtooth near 90 Hz with a slow pitch wander and a fast roughness, through a dark low pass. */
function synthGrowl(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  const f0 = (88 + r() * 25) * Math.pow(0.85, size);
  const grit = noise(n, r);
  lowPass(grit, 400, rate);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const u = i / n;
    const f = f0 * (1 + 0.08 * Math.sin(2 * Math.PI * 1.7 * t) + 0.15 * (grit[i] as number));
    ph += f / rate;
    const saw = 2 * (ph - Math.floor(ph)) - 1;
    const rough = 0.6 + 0.4 * Math.sin(2 * Math.PI * 27 * t);
    const env = Math.min(1, u / 0.12) * Math.pow(1 - u, 0.8);
    x[i] = saw * rough * env;
  }
  lowPass(x, 750, rate);
  lowPass(x, 1100, rate);
  return x;
}

/** Stick and slip: a train of small knocks through a wooden resonance, the rate drifting as the strain builds and lets go. */
function synthCreak(n: number, rate: number, r: () => number, size: number): Float32Array {
  const x = new Float32Array(n);
  const f = (650 + r() * 300) * Math.pow(0.8, size);
  const len = n / rate;
  let at = 0.005;
  while (at < len * 0.9) {
    const u = at / len;
    const a = Math.sin(Math.PI * Math.min(1, u * 1.1)) * (0.7 + r() * 0.3);
    ring(x, Math.round(at * rate), f * (1 + 0.15 * u), 0.5 * a, 0.006, rate);
    ring(x, Math.round(at * rate), f * 2.3, 0.15 * a, 0.004, rate);
    at += 1 / (38 + 50 * Math.sin(Math.PI * u) + r() * 6);
  }
  highPass(x, 200, rate);
  return x;
}

/** A tiny dry click. */
function synthClick(n: number, rate: number, r: () => number): Float32Array {
  const x = new Float32Array(n);
  ring(x, 0, 3200 + r() * 900, 0.7, 0.0035, rate);
  burst(x, 0, 0.5, 0.0015, 2000, 10000, rate, r);
  ring(x, Math.round(0.012 * rate), 1800 + r() * 400, 0.2, 0.004, rate);
  return x;
}

/** The take of a class for an id (deterministic per id). */
export function synthSfxClass(cls: SfxClass, id: string, rate = SFX_RATE): Float32Array {
  const r = rng(hashId(id) ^ 0x2c1b3c6d);
  const size = sizeOf(id);
  const n = Math.round(SFX_SECONDS[cls] * (1 + 0.15 * Math.max(0, size)) * rate);
  let x: Float32Array;
  switch (cls) {
    case 'thud':
      x = synthThud(n, rate, r, size);
      break;
    case 'chomp':
      x = synthChomp(n, rate, r, size);
      break;
    case 'crack':
      x = synthCrack(n, rate, r, size);
      break;
    case 'squeak':
      x = synthSqueak(n, rate, r, size);
      break;
    case 'whoosh':
      x = synthWhoosh(n, rate, r, size);
      break;
    case 'clink':
      x = synthClink(n, rate, r, size, id);
      break;
    case 'chime':
      x = synthChime(n, rate, r);
      break;
    case 'splash':
      x = synthSplash(n, rate, r, size);
      break;
    case 'rattle':
      x = synthRattle(n, rate, r, size);
      break;
    case 'buzz':
      x = synthBuzz(n, rate, r);
      break;
    case 'hiss':
      x = synthHiss(n, rate, r, id);
      break;
    case 'growl':
      x = synthGrowl(n, rate, r, size);
      break;
    case 'creak':
      x = synthCreak(n, rate, r, size);
      break;
    case 'click':
      x = synthClick(n, rate, r);
      break;
  }
  return finishTake(x, SFX_PEAK[cls], rate);
}

const takes = new Map<string, Float32Array>();

/** The take of a gameplay id (its class's synth seeded by the id), made on first use and kept; null when it has no class. */
export function sfxClassTake(id: string): Float32Array | null {
  const have = takes.get(id);
  if (have) return have;
  const cls = sfxClassOf(id);
  if (!cls) return null;
  const x = synthSfxClass(cls, id);
  takes.set(id, x);
  return x;
}

const buffers = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();

/** The take of a gameplay id as an AudioBuffer of a context (null: no class). */
export function sfxClassBuffer(ctx: BaseAudioContext, id: string): AudioBuffer | null {
  let m = buffers.get(ctx);
  if (!m) {
    m = new Map();
    buffers.set(ctx, m);
  }
  const have = m.get(id);
  if (have) return have;
  const data = sfxClassTake(id);
  if (!data) return null;
  const b = ctx.createBuffer(1, data.length, SFX_RATE);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  m.set(id, b);
  return b;
}

// ---- per play variation and the voice cap ----------------------------------------------------------------------------

/** Pitch (playback rate) spread and level spread of a play: about +-5 percent pitch, +-1 dB. */
export const PLAY_JITTER = { rate: 0.05, gain: 0.12 } as const;

const GOLDEN = 0.6180339887498949;

/**
 * The pitch and level of the n-th play of an id (deterministic, never Math.random): the level is a golden ratio
 * sequence (its mean over a few plays is 1), the pitch a hash of the id and n, so two repeats never sound identical.
 */
export function playJitter(id: string, n: number): { rate: number; gain: number } {
  const g = ((n * GOLDEN) % 1) * 2 - 1;
  const h = hashId(`${id}#${n}`);
  const p = (h / 4294967296) * 2 - 1;
  return { rate: 1 + PLAY_JITTER.rate * p, gain: 1 + PLAY_JITTER.gain * g };
}

/** At most this many voices of one class at once, this many class voices in all, and no repeat of one id inside `minGap` s. */
export const VOICE_CAP = { perClass: 4, total: 12, minGap: 0.03 } as const;

interface Voice {
  key: number;
  cls: SfxClass;
  id: string;
  start: number;
  end: number;
}

/**
 * Keeps rapid repeats from piling up (pure, times in seconds of the audio clock). `admit` says whether a new voice plays
 * and which older one it steals: a repeat of the same id inside `minGap` is dropped (it would only double the level);
 * over the class cap or the total cap the oldest voice of that class (else the oldest of all) is stolen with a short fade.
 */
export class SfxVoiceCap {
  private voices: Voice[] = [];
  private next = 1;
  readonly stats = { admitted: 0, dropped: 0, stolen: 0 };

  constructor(private readonly cap: { perClass: number; total: number; minGap: number } = VOICE_CAP) {}

  admit(cls: SfxClass, id: string, now: number, seconds: number): { key: number; steal: number[] } | null {
    this.voices = this.voices.filter((v) => v.end > now);
    if (this.voices.some((v) => v.id === id && now - v.start < this.cap.minGap)) {
      this.stats.dropped++;
      return null;
    }
    const steal: number[] = [];
    const sameClass = this.voices.filter((v) => v.cls === cls);
    if (sameClass.length >= this.cap.perClass) steal.push((sameClass[0] as Voice).key);
    else if (this.voices.length >= this.cap.total) steal.push((this.voices[0] as Voice).key);
    if (steal.length) {
      this.voices = this.voices.filter((v) => !steal.includes(v.key));
      this.stats.stolen += steal.length;
    }
    const key = this.next++;
    this.voices.push({ key, cls, id, start: now, end: now + seconds });
    this.stats.admitted++;
    return { key, steal };
  }

  /** Voices sounding at `now` (all, or of one class). */
  active(now: number, cls?: SfxClass): number {
    return this.voices.filter((v) => v.end > now && (!cls || v.cls === cls)).length;
  }
}

// ---- analysis (tests and the offline render) ---------------------------------------------------------------------------

/** In place radix-2 FFT (re, im of a power of two length). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const wr = Math.cos(ang * k);
        const wi = Math.sin(ang * k);
        const a = i + k;
        const b = a + len / 2;
        const xr = (re[b] as number) * wr - (im[b] as number) * wi;
        const xi = (re[b] as number) * wi + (im[b] as number) * wr;
        re[b] = (re[a] as number) - xr;
        im[b] = (im[a] as number) - xi;
        re[a] = (re[a] as number) + xr;
        im[a] = (im[a] as number) + xi;
      }
    }
  }
}

export interface TakeStats {
  /** Seconds until the level stays under -40 dB of the peak. */
  duration: number;
  peakDb: number;
  /** RMS over the sounding part (up to `duration`). */
  rmsDb: number;
  /** The loudest 50 ms RMS (how loud a hit feels). */
  loudDb: number;
  /** Energy weighted spectral centroid (Hz) over 1024 sample frames. */
  centroid: number;
  /** Seconds from the start to the peak. */
  attack: number;
}

const dB = (v: number): number => (v > 0 ? Math.max(-120, 20 * Math.log10(v)) : -120);

/** Duration, peak, RMS, loudness, spectral centroid and attack of a mono take. */
export function takeStats(x: Float32Array, rate: number): TakeStats {
  let peak = 0;
  let at = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i] as number);
    if (a > peak) {
      peak = a;
      at = i;
    }
  }
  const floor = peak * 0.01;
  let last = 0;
  for (let i = x.length - 1; i >= 0; i--)
    if (Math.abs(x[i] as number) > floor) {
      last = i;
      break;
    }
  let sq = 0;
  for (let i = 0; i <= last; i++) sq += (x[i] as number) ** 2;
  const win = Math.max(1, Math.round(0.05 * rate));
  let loud = 0;
  let acc = 0;
  for (let i = 0; i < x.length; i++) {
    acc += (x[i] as number) ** 2;
    if (i >= win) acc -= (x[i - win] as number) ** 2;
    if (i >= win - 1) loud = Math.max(loud, acc / win);
  }
  if (x.length < win) loud = sq / Math.max(1, x.length);
  const N = 1024;
  let num = 0;
  let den = 0;
  for (let s = 0; s < Math.max(1, x.length); s += N / 2) {
    const re = new Float64Array(N);
    const im = new Float64Array(N);
    for (let k = 0; k < N; k++) re[k] = (s + k < x.length ? (x[s + k] as number) : 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (N - 1)));
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const p = (re[k] as number) ** 2 + (im[k] as number) ** 2;
      num += p * ((k * rate) / N);
      den += p;
    }
    if (s + N >= x.length) break;
  }
  const r2 = (v: number): number => Math.round(v * 100) / 100;
  return {
    duration: r2(((last + 1) / rate) * 1000) / 1000,
    peakDb: r2(dB(peak)),
    rmsDb: r2(dB(Math.sqrt(sq / Math.max(1, last + 1)))),
    loudDb: r2(dB(Math.sqrt(loud))),
    centroid: Math.round(den > 0 ? num / den : 0),
    attack: Math.round((at / rate) * 10000) / 10000,
  };
}

/** A 16 bit mono WAV file of a take (the offline render for listening). */
export function wavBytes(x: Float32Array, rate: number): Uint8Array {
  const out = new Uint8Array(44 + x.length * 2);
  const v = new DataView(out.buffer);
  const str = (o: number, s: string): void => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + x.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, x.length * 2, true);
  for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x[i] as number)) * 32767), true);
  return out;
}
