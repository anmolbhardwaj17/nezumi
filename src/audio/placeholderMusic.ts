/**
 * Procedural placeholder music (P2B-017). Music files do not exist yet, so the director (`music.ts`) would be silent. Each
 * music id with no delivered file that has a stem here plays a small generative loop instead: lo-fi jazz noir sketches in
 * D (minor for the night, major for the cooking), all on one key so the mission layers stack. Pure (no Web Audio) except
 * `stemBuffer`, so vitest renders them offline: mono samples at 22.05 kHz, seeded (never Math.random), one loop long and
 * seamless (a note that rings past the loop end wraps onto its start), DC free and normalized to a quiet peak (under -12
 * dBFS before the music channel gain). A stem is rendered once per id and seed by a `StemJob`, a few notes at a time, so
 * the game can spread it over idle moments; no note allocates (shared scratch for the plucked strings).
 *
 * The stems:
 * - `mus_den_theme`: soft electric piano chords (Dm9, Bbmaj7, Gm9, A7sus), a low bass and brushes; 70 bpm, 8 bars.
 * - `mus_stealth_ch1`: a low pad, a muted bass walk in half notes and a rare high koto-like pluck; 75 bpm, 8 bars, quiet.
 * - `mus_tension_layer`: a ticking pulse on the eighths, a soft D4 heartbeat and a high D drone; 75 bpm, 4 bars.
 * - `mus_chase`: a kick-like thump on every beat, a rising driven bass in eighths and off beat ticks; 150 bpm, 8 bars.
 * - `mus_cooking`: a playful plucked melody in D major pentatonic over a plucked bass and a woodblock; 120 bpm, 4 bars.
 * - `mus_title`: a slow D minor pad with a koto-like pluck melody and its echo; 60 bpm, 4 bars.
 * - `mus_flashback` (P2B-113): sepia, a slow music box in D minor (a melody over its own arpeggio), a soft low pad and a
 *   faint film crackle; 60 bpm, 6 bars.
 * - `mus_sakazuki` (P2B-113): ceremonial, a low breathy shakuhachi-like flute in D minor pentatonic with long held notes
 *   and rests, a taiko pulse tuned to D and a low D drone; 64 bpm, 6 bars.
 * - `mus_ending` (P2B-113): a warm resolve in D major, soft electric piano chords (Gmaj9, A6sus, Bm7, Dmaj9), a low bass,
 *   a slow koto-like line that lands on D and soft brushes; 70 bpm, 8 bars.
 * - `mus_stealth_ch2` (P3-022): the Chapter 2 stealth bed, a muted upright bass walk in quarters, soft brushes, sparse
 *   short shamisen-like plucks and a faint vibraphone-like tine; 75 bpm, 8 bars, quiet.
 * - `mus_pachinko_floor` (P3-022): busy and bright, a chiptune-like arpeggio in sixteenths over a D pedal, four on the
 *   floor, a driven bass and bright ticks; 150 bpm, 8 bars, quieter than the other beds (it sits under the parlor roar).
 * - `mus_gadoshita` (P3-022): warm and slow, long electric piano chords, a low bass in half notes, soft brushes on 2 and 4
 *   and a lazy low pluck line; 75 bpm, 8 bars.
 * - `mus_ambush_chase` (P3-022, the rival chase loop): taiko on D2 driving the bar, a driven bass riff in eighths and
 *   sixteenth ticks; 150 bpm, 8 bars.
 * - `mus_rat_fight` (P3-022, the fight loop): a syncopated taiko pattern, low shamisen-like plucks in eighths, a kick on
 *   1 and 3 and scratchy brushes on the sixteenths, a fill in the last bar; 150 bpm, 8 bars.
 * - `mus_ch2_finale_sting` (P3-046, the Chapter 2 finale `CH2_end`, Gonzo's reveal): a one-shot, not a loop (`oneShot`):
 *   a double taiko hit, a fast dark shamisen-like run falling down D phrygian, a low brass swell in D minor that is cut
 *   by a second taiko hit, then a low falling tail into silence; 60 bpm, 2 bars (8 s, the requested file's length).
 * - `mus_ch3_finale_sting` (P4-035, the Chapter 3 finale `CH3_end`, the white cat lets Haru go): a one-shot (12 s): one
 *   soft taiko hit on D2, low strings (a pad on D minor) under a single breathy shakuhachi-like phrase that falls and rises,
 *   then a brief resolve onto a D major chord with the minor third left in the flute (hope with a trace of sorrow), and a
 *   fade into silence before the end; 60 bpm, 3 bars.
 * - `mus_ch4_finale_sting` (P5-034, the Chapter 4 finale `CH4_end`, Gonzo beaten, the water goes quiet): a one-shot (12 s)
 *   in E: one deep taiko hit on E1, a surging low string swell on E minor that settles onto E minor with the ninth, one
 *   lonely shakuhachi-like phrase of relief and exhaustion falling to E4, and a few far apart high plucks like water
 *   dripping before the end; 60 bpm, 3 bars.
 * - `mus_boss_shiro` (P4-034, M30's boss state): cold and stalking, a low taiko heartbeat on D2 (two hits a bar, a third in
 *   the fourth bar of each phrase), a muted bass ostinato in eighths on D and Eb (the flat second), a high glassy bell-like
 *   pluck on the off beats that ticks like his stuffed bell, and sixteenth ticks; 150 bpm, 8 bars.
 * - `mus_boss_gonzo_p1` to `_p3` (P5-030, Gonzo's fight in M40, a loop per phase on the 150 bpm grid): phase 1 a heavy taiko
 *   on E1 (the downbeat and the "and" of 3) under a slow bass ostinato on E with the flat second (F), brass swells on the
 *   bar; phase 2 adds driving eighths in the bass and off beat block hits (the gang joins); phase 3 doubles the taiko, adds
 *   a pad on E minor and a falling brass call every two bars over sixteenth ticks (the flood).
 * Stingers (one-shots, not loops): caught (a low falling tone), complete (a rising D major arpeggio), chapter (a low
 * bell), detected (a short bright stab), and (P3-022) win (a taiko hit under a fast rising D major run) and knockout (a
 * dull taiko thud under a falling bend).
 */
import { hashId } from './blip';
import { rng } from './placeholders';

/** Sample rate of every stem (the context resamples). Mono 22.05 kHz keeps the longest loop (27 s) near 2.4 MB. */
export const MUSIC_RATE = 22050;

export type StemId =
  | 'mus_title'
  | 'mus_den_theme'
  | 'mus_stealth_ch1'
  | 'mus_tension_layer'
  | 'mus_chase'
  | 'mus_cooking'
  | 'mus_flashback'
  | 'mus_sakazuki'
  | 'mus_ending'
  | 'mus_stealth_ch2'
  | 'mus_pachinko_floor'
  | 'mus_gadoshita'
  | 'mus_ambush_chase'
  | 'mus_rat_fight'
  | 'mus_ch2_finale_sting'
  | 'mus_boss_shiro'
  | 'mus_ch3_finale_sting'
  | 'mus_ch4_finale_sting'
  | 'mus_stealth_ch4_camp'
  | 'mus_heist_koban'
  | 'mus_stealth_kujo_facility'
  | 'mus_facility_gas_tension_layer'
  | 'mus_truce_tense'
  | 'mus_boss_gonzo_p1'
  | 'mus_boss_gonzo_p2'
  | 'mus_boss_gonzo_p3'
  | 'mus_ch5_sirens'
  | 'mus_ch5_typhoon_chase'
  | 'mus_epilogue_courier'
  | 'mus_boss_shiro_p1'
  | 'mus_boss_shiro_p2_layer'
  | 'mus_boss_shiro_p3_rescue'
  | 'mus_shiro_walks_away'
  | 'mus_oath_feast_warm'
  | 'mus_ginko_oyabun_ceremony';
export const STEM_IDS: readonly StemId[] = [
  'mus_title',
  'mus_den_theme',
  'mus_stealth_ch1',
  'mus_tension_layer',
  'mus_chase',
  'mus_cooking',
  'mus_flashback',
  'mus_sakazuki',
  'mus_ending',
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
  'mus_stealth_kujo_facility',
  'mus_facility_gas_tension_layer',
  'mus_truce_tense',
  'mus_boss_gonzo_p1',
  'mus_boss_gonzo_p2',
  'mus_boss_gonzo_p3',
  'mus_ch5_sirens',
  'mus_ch5_typhoon_chase',
  'mus_epilogue_courier',
  'mus_boss_shiro_p1',
  'mus_boss_shiro_p2_layer',
  'mus_boss_shiro_p3_rescue',
  'mus_shiro_walks_away',
  'mus_oath_feast_warm',
  'mus_ginko_oyabun_ceremony',
];
/** P3-022: the Chapter 2 stems (region beds, the Chapter 2 stealth bed, the rival chase and fight loops). */
export const CH2_STEM_IDS: readonly StemId[] = ['mus_stealth_ch2', 'mus_pachinko_floor', 'mus_gadoshita', 'mus_ambush_chase', 'mus_rat_fight'];

export type StingerKind = 'caught' | 'complete' | 'chapter' | 'detected' | 'win' | 'knockout';
export const STINGER_KINDS: readonly StingerKind[] = ['caught', 'complete', 'chapter', 'detected', 'win', 'knockout'];

/** The sfx ids the stingers stand in for (a delivered file replaces the stinger, like a stem). */
export const STINGER_IDS: Record<StingerKind, string> = {
  caught: 'sfx_stinger_fail',
  complete: 'sfx_stinger_complete',
  chapter: 'sfx_stinger_chapter',
  detected: 'sfx_stinger_detected',
  win: 'sfx_stinger_win',
  knockout: 'sfx_stinger_knockout',
};

export function stingerKindOf(id: string): StingerKind | null {
  for (const k of STINGER_KINDS) if (STINGER_IDS[k] === id) return k;
  return null;
}

export interface StemSpec {
  id: StemId;
  bpm: number;
  /** Beats in a bar (all 4/4). */
  beats: number;
  bars: number;
  /** Peak level (linear) the stem is normalized to, before the music channel gain. */
  peak: number;
  /**
   * P3-046: a one-shot (a sting): played once from its start, never looped. Its notes are cut at the end (no wrap onto
   * bar 1) and its last 60 ms fade to silence.
   */
  oneShot?: boolean;
}

const dbToGain = (db: number): number => Math.pow(10, db / 20);

/** Tempos and grids. The stealth bed, tension and chase share one grid: a 75 bpm bar (3.2 s) is two 150 bpm bars. */
export const STEM_SPECS: Record<StemId, StemSpec> = {
  mus_title: { id: 'mus_title', bpm: 60, beats: 4, bars: 4, peak: dbToGain(-15) },
  mus_den_theme: { id: 'mus_den_theme', bpm: 70, beats: 4, bars: 8, peak: dbToGain(-15) },
  mus_stealth_ch1: { id: 'mus_stealth_ch1', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-16) },
  mus_tension_layer: { id: 'mus_tension_layer', bpm: 75, beats: 4, bars: 4, peak: dbToGain(-18) },
  mus_chase: { id: 'mus_chase', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-14) },
  mus_cooking: { id: 'mus_cooking', bpm: 120, beats: 4, bars: 4, peak: dbToGain(-13) },
  mus_flashback: { id: 'mus_flashback', bpm: 60, beats: 4, bars: 6, peak: dbToGain(-16) },
  mus_sakazuki: { id: 'mus_sakazuki', bpm: 64, beats: 4, bars: 6, peak: dbToGain(-15) },
  mus_ending: { id: 'mus_ending', bpm: 70, beats: 4, bars: 8, peak: dbToGain(-15) },
  // P3-022: Chapter 2, all on the 75 bpm grid (a 150 bpm bar is half a 75 bpm bar) so tension, chase and fight stack.
  mus_stealth_ch2: { id: 'mus_stealth_ch2', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-16) },
  mus_pachinko_floor: { id: 'mus_pachinko_floor', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-19) },
  mus_gadoshita: { id: 'mus_gadoshita', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-16) },
  mus_ambush_chase: { id: 'mus_ambush_chase', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-14) },
  mus_rat_fight: { id: 'mus_rat_fight', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-14) },
  // P3-046: the Chapter 2 finale sting, a one-shot of 8 s.
  mus_ch2_finale_sting: { id: 'mus_ch2_finale_sting', bpm: 60, beats: 4, bars: 2, peak: dbToGain(-14), oneShot: true },
  // P4-034: the white cat's boss loop (M30), on the 150 bpm grid (a 75 bpm bar is two of its bars).
  mus_boss_shiro: { id: 'mus_boss_shiro', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-14) },
  // P4-035: the Chapter 3 finale sting (CH3_end), a one-shot of 12 s (the requested file's length).
  mus_ch3_finale_sting: { id: 'mus_ch3_finale_sting', bpm: 60, beats: 4, bars: 3, peak: dbToGain(-15), oneShot: true },
  // P5-034: the Chapter 4 finale sting (CH4_end), a one-shot of 12 s (the requested file's length).
  mus_ch4_finale_sting: { id: 'mus_ch4_finale_sting', bpm: 60, beats: 4, bars: 3, peak: dbToGain(-15), oneShot: true },
  // P6-037: the rescue cutscene's piece (M49_rescue), a one-shot of 32 s (a placeholder for the requested file).
  mus_shiro_walks_away: { id: 'mus_shiro_walks_away', bpm: 60, beats: 4, bars: 8, peak: dbToGain(-18), oneShot: true },
  // P5-008: the Dobu-kai camp's stealth bed in the storm drains (Chapter 4), on the 75 bpm grid so tension, chase and fight stack.
  mus_stealth_ch4_camp: { id: 'mus_stealth_ch4_camp', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-17) },
  // P5-020: the police station heist bed (the koban from Chapter 4, M35), on the 75 bpm grid so tension, chase and fight stack.
  mus_heist_koban: { id: 'mus_heist_koban', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-17) },
  // P6-016: the Kujo facility's cold bed and its gas tension layer, on the 75 bpm grid so tension, chase and fight stack.
  mus_stealth_kujo_facility: { id: 'mus_stealth_kujo_facility', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-17) },
  mus_facility_gas_tension_layer: { id: 'mus_facility_gas_tension_layer', bpm: 75, beats: 4, bars: 4, peak: dbToGain(-18) },
  // P5-024: the false truce at the bathhouse (the sento from Chapter 4, M38), on the 75 bpm grid so tension, chase and fight stack.
  mus_truce_tense: { id: 'mus_truce_tense', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-17) },
  // P5-030: Gonzo's boss loops (M40), one per phase of the fight, all on the 150 bpm grid (the bed swaps on each phase).
  mus_boss_gonzo_p1: { id: 'mus_boss_gonzo_p1', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-14) },
  mus_boss_gonzo_p2: { id: 'mus_boss_gonzo_p2', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-14) },
  mus_boss_gonzo_p3: { id: 'mus_boss_gonzo_p3', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-13) },
  // P6-011: the raid's bed (M41), on the 75 bpm grid (a 150 bpm pulse inside it) so tension, chase and fight stack.
  mus_ch5_sirens: { id: 'mus_ch5_sirens', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-15) },
  // P6-025: the typhoon on the docks (M44's end, M46), on the 75 bpm grid so tension, chase and fight stack.
  mus_ch5_typhoon_chase: { id: 'mus_ch5_typhoon_chase', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-15) },
  // P6-032: Shiro's fight on the Kurosawa roof (M49), on the 150 bpm grid: phase 1's loop, the layer that lies on it in phase 2, the rescue that takes the bed in phase 3.
  // P6-039: M50's morning run: an easy walking loop on the 75 bpm grid so tension still stacks on it.
  mus_epilogue_courier: { id: 'mus_epilogue_courier', bpm: 75, beats: 4, bars: 8, peak: dbToGain(-17) },
  mus_boss_shiro_p1: { id: 'mus_boss_shiro_p1', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-15) },
  mus_boss_shiro_p2_layer: { id: 'mus_boss_shiro_p2_layer', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-16) },
  mus_boss_shiro_p3_rescue: { id: 'mus_boss_shiro_p3_rescue', bpm: 150, beats: 4, bars: 8, peak: dbToGain(-14) },
  // P6-040: the den ceremony (CH5_end): the Oath Feast's warm loop, and the ceremony's one-shot (about 30 s) from the haori.
  mus_oath_feast_warm: { id: 'mus_oath_feast_warm', bpm: 70, beats: 4, bars: 8, peak: dbToGain(-16) },
  mus_ginko_oyabun_ceremony: { id: 'mus_ginko_oyabun_ceremony', bpm: 64, beats: 4, bars: 8, peak: dbToGain(-15), oneShot: true },
};

export const isStemId = (id: string): id is StemId => (STEM_IDS as readonly string[]).includes(id);
/** P3-046: a stem that plays once (a sting), not a loop. */
export const isOneShotStem = (id: string): boolean => isStemId(id) && STEM_SPECS[id].oneShot === true;

/** Seconds in a bar of a stem. */
export const barSeconds = (s: Pick<StemSpec, 'bpm' | 'beats'>): number => (s.beats * 60) / s.bpm;
/** Samples in one loop of a stem (the bar grid). */
export const loopSamples = (s: StemSpec, rate = MUSIC_RATE): number => Math.round(s.bars * barSeconds(s) * rate);

/** Stinger lengths (seconds) and peaks. */
const STINGER_SEC: Record<StingerKind, number> = { caught: 1.9, complete: 2.4, chapter: 4.5, detected: 0.8, win: 1.6, knockout: 1.8 };
const STINGER_PEAK = dbToGain(-14);
export const stingerSeconds = (k: StingerKind): number => STINGER_SEC[k];

// ---- Notes ---------------------------------------------------------------------------------------------------------

type Inst = 'epiano' | 'bass' | 'drive' | 'pad' | 'pluck' | 'kick' | 'tick' | 'brush' | 'block' | 'drone' | 'bell' | 'blip' | 'glide' | 'mbox' | 'flute' | 'taiko' | 'brass';

interface Note {
  inst: Inst;
  /** Start (seconds into the loop). */
  at: number;
  /** Held length (seconds); the tail rings after it. */
  dur: number;
  /** Hz (glide: the start). */
  f: number;
  amp: number;
  /** Instrument parameter: pluck decay seconds, glide end Hz, drone tremolo cycles. */
  p: number;
}

const A4 = 440;
/** Hz of a MIDI note. */
export const hz = (midi: number): number => A4 * Math.pow(2, (midi - 69) / 12);
// MIDI numbers (D minor and D major pentatonic material).
const N = {
  E1: 28, B1: 35, A1: 33, Bb1: 34, C2: 36, D2: 38, E2: 40, F2: 41, G2: 43, A2: 45, Bb2: 46, B2: 47, C3: 48, D3: 50, E3: 52, F3: 53, Fs3: 54, G3: 55, A3: 57, Bb3: 58, B3: 59,
  Ab1: 32, Cs4: 61, C4: 60, D4: 62, E4: 64, F4: 65, Fs4: 66, G4: 67, A4: 69, B4: 71, C5: 72, D5: 74, E5: 76, F5: 77, Fs5: 78, G5: 79, A5: 81, B5: 83, C6: 84, D7: 98, A7: 105,
} as const;

/** The notes of one loop of a stem (seconds), from the seed: humanized timing and velocity, the rare notes' places. */
export function stemNotes(id: StemId, seed: number): Note[] {
  const s = STEM_SPECS[id];
  const r = rng(seed);
  const beat = 60 / s.bpm;
  const bar = beat * s.beats;
  const out: Note[] = [];
  const add = (inst: Inst, at: number, dur: number, f: number, amp: number, p = 0): void => {
    out.push({ inst, at, dur, f, amp, p });
  };
  const human = (amt: number): number => (r() * 2 - 1) * amt;
  switch (id) {
    case 'mus_stealth_ch1': {
      // Low pad, two bars a chord, ringing into the next (the last wraps onto bar 1).
      const pads = [[N.D2, N.A2, N.D3], [N.F2, N.C3, N.A3], [N.G2, N.D3, N.G3], [N.D2, N.A2, N.C3]];
      pads.forEach((ch, i) => ch.forEach((m, j) => add('pad', i * 2 * bar, 2 * bar, hz(m), j === 0 ? 0.55 : 0.4)));
      // Muted bass walk in half notes.
      const walk = [N.D2, N.A1, N.D2, N.C2, N.F2, N.C2, N.F2, N.A1, N.G2, N.D2, N.G2, N.F2, N.D2, N.A1, N.C2, N.A1];
      walk.forEach((m, i) => add('bass', i * 2 * beat + human(0.012), beat * 1.1, hz(m), 0.85 + human(0.08)));
      // A rare high note: three of four places, each a pluck with an echo.
      const spots = [1 * bar + 2 * beat, 3 * bar + 1.5 * beat, 5 * bar + 3 * beat, 6 * bar + 0.5 * beat];
      const highs = [N.D5, N.A5, N.C6, N.G5];
      const skip = Math.floor(r() * spots.length);
      spots.forEach((at, i) => {
        if (i === skip) return;
        const f = hz(highs[(i + skip) % highs.length] as number);
        add('pluck', at, 0, f, 0.32, 2.4);
        add('pluck', at + beat * 0.75, 0, f, 0.11, 2.0);
      });
      break;
    }
    case 'mus_tension_layer': {
      const loop = s.bars * bar;
      // The ticking pulse on every eighth (accent on the beat).
      for (let i = 0; i < s.bars * s.beats * 2; i++) add('tick', i * beat * 0.5, 0, 0, i % 2 === 0 ? 0.55 : 0.3);
      // A soft D4 heartbeat on every beat.
      for (let i = 0; i < s.bars * s.beats; i++) add('blip', i * beat, 0.12, hz(N.D4), i % 4 === 0 ? 0.5 : 0.32);
      // The high drone over the whole loop: D7 with a slow beating partner and A7 (whole cycles per loop: seamless).
      add('drone', 0, loop, hz(N.D7), 0.3, 3);
      add('drone', 0, loop, hz(N.D7) * 1.0021, 0.2, 2);
      add('drone', 0, loop, hz(N.A7), 0.13, 5);
      break;
    }
    case 'mus_chase': {
      // Four on the floor.
      for (let i = 0; i < s.bars * s.beats; i++) add('kick', i * beat, 0, 0, i % 4 === 0 ? 1 : 0.85);
      // A rising driven bass: the root climbs every two bars, each bar walks up through the pentatonic.
      const roots = [N.D2, N.F2, N.G2, N.A2];
      const steps = [0, 0, 3, 0, 5, 0, 7, 10];
      for (let b = 0; b < s.bars; b++) {
        const root = roots[Math.floor(b / 2)] as number;
        for (let e = 0; e < 8; e++) {
          const lift = b === s.bars - 1 && e >= 4 ? 12 : 0;
          add('drive', b * bar + e * beat * 0.5 + human(0.004), beat * 0.42, hz(root + (steps[e] as number) + lift - 12), 0.55 + (e % 2 === 0 ? 0.15 : 0) + human(0.05));
        }
      }
      // Off beat ticks.
      for (let i = 0; i < s.bars * s.beats; i++) add('tick', i * beat + beat * 0.5, 0, 0, 0.28);
      break;
    }
    case 'mus_den_theme': {
      const chords = [
        [N.D3, N.F3, N.A3, N.C4, N.E4],
        [N.Bb2, N.D3, N.F3, N.A3],
        [N.G2, N.Bb2, N.D3, N.F3, N.A3],
        [N.A2, N.D3, N.E3, N.G3],
      ];
      const roots = [N.D2, N.Bb1, N.G2 - 12, N.A1];
      const fifths = [N.A2 - 12, N.F2, N.D2, N.E2];
      for (let b = 0; b < s.bars; b++) {
        const ch = chords[Math.floor(b / 2)] as number[];
        // Bar 1 of a pair: beat 1 and the "and" of 2; bar 2: beat 1 and beat 3. A slow strum, humanized.
        const hits = b % 2 === 0 ? [[0, 1.5], [1.5, 2.3]] : [[0, 1.8], [2, 1.8]];
        for (const [h, d] of hits) {
          const at = b * bar + (h as number) * beat + human(0.012);
          const vel = (h === 0 ? 0.42 : 0.32) * (1 + human(0.1));
          ch.forEach((m, j) => add('epiano', at + j * 0.014, (d as number) * beat, hz(m), vel * (j === 0 ? 1 : 0.8)));
        }
        const root = roots[Math.floor(b / 2)] as number;
        add('bass', b * bar + human(0.008), 1.6 * beat, hz(root), 0.5);
        add('bass', b * bar + 2 * beat + human(0.008), 1.2 * beat, hz(b % 2 === 0 ? (fifths[Math.floor(b / 2)] as number) : root), 0.36);
        // Brushes: a soft swish every beat, accents on 2 and 4, a ghost on the "and" of 4.
        for (let k = 0; k < s.beats; k++) add('brush', b * bar + k * beat + human(0.01), 0.16, 0, k % 2 === 1 ? 0.5 : 0.26);
        add('brush', b * bar + 3.5 * beat + human(0.01), 0.08, 0, 0.16);
      }
      // A short koto phrase at the end of each half.
      const phrase = [N.A4, N.G4, N.F4, N.D4];
      for (const startBar of [3, 7]) phrase.forEach((m, i) => add('pluck', startBar * bar + (2 + i * 0.5) * beat, 0, hz(m), 0.2, 1.8));
      break;
    }
    case 'mus_cooking': {
      const R = -1; // a rest
      const tune = [
        [N.D5, N.Fs5, N.A5, R, N.B5, N.A5, N.Fs5, R],
        [N.E5, N.Fs5, N.D5, R, N.A4, N.B4, N.D5, R],
        [N.Fs5, N.A5, N.B5, R, N.D5 + 12, N.B5, N.A5, R],
        [N.B4, N.A4, N.Fs4, N.E4, N.D4, R, N.D5, R],
      ];
      tune.forEach((row, b) =>
        row.forEach((m, e) => {
          if (m < 0) return;
          add('pluck', b * bar + e * beat * 0.5 + human(0.006), 0, hz(m), 0.3 * (e % 2 === 0 ? 1 : 0.8), 0.55);
        }),
      );
      const bass = [[N.D3, N.A2], [N.D3, N.A2], [N.G2, N.D3], [N.A2, N.D3]];
      bass.forEach((pair, b) => pair.forEach((m, k) => add('pluck', b * bar + k * 2 * beat, 0, hz(m), 0.42, 0.8)));
      for (let b = 0; b < s.bars; b++) for (const k of [1, 3]) add('block', b * bar + k * beat, 0, hz(N.D5 + 12), 0.22);
      break;
    }
    case 'mus_flashback': {
      // A music box: the melody over its own arpeggio (one tine sound), a soft low pad and a faint crackle, all sepia.
      const chords = [
        [62, 65, 69, 65],
        [58, 62, 65, 62],
        [55, 58, 62, 58],
        [57, 61, 64, 61],
        [62, 65, 69, 65],
        [62, 65, 69, 74],
      ];
      const lows = [[N.D3, N.A3], [N.Bb2, N.F3], [N.G2, N.D3], [N.A2, N.E3], [N.D3, N.A3], [N.D3, N.A3]];
      chords.forEach((ch, b) => {
        for (let e = 0; e < 8; e++) add('mbox', b * bar + e * beat * 0.5 + human(0.008), 0, hz(ch[e % 4] as number), (e % 2 === 0 ? 0.13 : 0.1) * (1 + human(0.12)));
        (lows[b] as number[]).forEach((m, j) => add('pad', b * bar, bar, hz(m), j === 0 ? 0.2 : 0.13));
      });
      // The melody (bar, beat, MIDI): a falling D minor line that comes home to D.
      const tune: Array<[number, number, number]> = [
        [0, 0, 81], [0, 2, 86], [0, 3, 84],
        [1, 0, 82], [1, 2, 81], [1, 3, 77],
        [2, 0, 79], [2, 2, 82], [2, 3, 81],
        [3, 0, 76], [3, 2, 73],
        [4, 0, 77], [4, 1, 76], [4, 2, 74], [4, 3, 77],
        [5, 0, 74],
      ];
      for (const [b, k, m] of tune) add('mbox', b * bar + k * beat + human(0.01), 0, hz(m), 0.3 * (1 + human(0.08)));
      // Film crackle: a few faint seeded ticks a bar.
      for (let i = 0; i < s.bars * 3; i++) add('tick', r() * s.bars * bar, 0, 0, 0.04 + r() * 0.05);
      break;
    }
    case 'mus_sakazuki': {
      const loop = s.bars * bar;
      // A low D drone under the whole loop (whole cycles: seamless), the fifth softer.
      add('drone', 0, loop, hz(N.D2), 0.2, 2);
      add('drone', 0, loop, hz(N.A2), 0.08, 3);
      // The taiko: a strong hit on 1, a softer one on 3, a double on the last bar's 3 (the ceremony's call back to bar 1).
      for (let b = 0; b < s.bars; b++) {
        add('taiko', b * bar + human(0.006), 0, hz(N.D2), 0.95);
        add('taiko', b * bar + 2 * beat + human(0.006), 0, hz(N.D2), b === s.bars - 1 ? 0.55 : 0.45);
        if (b === s.bars - 1) add('taiko', b * bar + 3 * beat + human(0.006), 0, hz(N.D2), 0.6);
      }
      // The flute (bar, beat, beats held, MIDI) in D minor pentatonic, long notes and rests between the phrases.
      const phrase: Array<[number, number, number, number]> = [
        [0, 1, 2.5, N.D4],
        [1, 0, 1, N.F4], [1, 1, 0.5, N.G4], [1, 1.5, 2.2, N.A4],
        [2, 0, 1.5, N.G4], [2, 1.5, 0.5, N.F4], [2, 2, 1.8, N.D4],
        [4, 0.5, 1.5, N.A3], [4, 2, 1.8, N.C4],
        [5, 0, 3.2, N.D4],
      ];
      for (const [b, k, d, m] of phrase) add('flute', b * bar + k * beat + human(0.01), d * beat, hz(m), 0.42 * (1 + human(0.06)), 5 + r() * 0.6);
      break;
    }
    case 'mus_ending': {
      // Warm D major chords, one a bar with a soft answer in the first bar of each pair, landing on Dmaj9.
      const chords = [
        [N.G2, N.D3, N.Fs3, N.A3, 71],
        [N.A2, N.D3, N.E3, N.Fs3],
        [59, N.D3, N.Fs3, N.A3],
        [N.D3, N.Fs3, N.A3, 61, N.E4],
      ];
      // The A6sus sits over a D pedal (the home note under the turn back), so the key reads as D.
      const roots = [N.G2 - 12, N.D2, 47 - 12, N.D2];
      for (let b = 0; b < s.bars; b++) {
        const ch = chords[Math.floor(b / 2)] as number[];
        const hits = b % 2 === 0 ? [[0, 2.2], [2.5, 1.4]] : [[0, 2.6]];
        for (const [h, d] of hits) {
          const at = b * bar + (h as number) * beat + human(0.012);
          const vel = (h === 0 ? 0.36 : 0.24) * (1 + human(0.08));
          ch.forEach((m, j) => add('epiano', at + j * 0.02, (d as number) * beat, hz(m), vel * (j === 0 ? 1 : 0.8)));
        }
        const root = roots[Math.floor(b / 2)] as number;
        add('bass', b * bar + human(0.008), 1.8 * beat, hz(root), 0.48);
        add('bass', b * bar + 2 * beat + human(0.008), 1.6 * beat, hz(b === s.bars - 1 ? N.D2 : root), 0.3);
        for (const k of [1, 3]) add('brush', b * bar + k * beat + human(0.01), 0.14, 0, 0.16);
      }
      // A slow koto line that comes home to D (bar, beat, MIDI).
      const line: Array<[number, number, number]> = [
        [0, 1, N.Fs4], [0, 2.5, N.A4], [1, 2, N.D5],
        [2, 1, N.E4], [2, 2.5, N.Fs4], [3, 2, N.A4],
        [4, 1, N.B4], [4, 2.5, N.A4], [5, 2, N.Fs4],
        [6, 1, N.E4], [6, 2.5, N.Fs4], [7, 0, N.D4], [7, 2, N.D5],
      ];
      for (const [b, k, m] of line) add('pluck', b * bar + k * beat + human(0.01), 0, hz(m), 0.24, 2.2);
      break;
    }
    case 'mus_stealth_ch2': {
      // A muted upright bass walking in quarters, two bars a chord (Dm, Gm, Bb, A), the last note leading home.
      const walks = [
        [N.D2, N.F2, N.A2, N.F2, N.D2, N.E2, N.F2, N.A1],
        [N.G2, N.Bb2, N.D3, N.Bb2, N.G2, N.F2, N.E2, N.D2],
        [N.Bb1, N.D2, N.F2, N.D2, N.Bb1, N.C2, N.D2, N.F2],
        [N.A1, N.C2, N.E2, N.G2, N.A2, N.G2, N.E2, N.C2],
      ];
      walks.forEach((w, c) => w.forEach((m, i) => add('bass', c * 2 * bar + i * beat + human(0.01), beat * 0.6, hz(m), (i % 4 === 0 ? 0.8 : 0.62) + human(0.06))));
      // Soft brushes: a swish every beat, 2 and 4 a little stronger.
      for (let b = 0; b < s.bars; b++) for (let k = 0; k < s.beats; k++) add('brush', b * bar + k * beat + human(0.008), 0.14, 0, k % 2 === 1 ? 0.3 : 0.14);
      // Sparse short shamisen-like plucks (D minor pentatonic), six places, one left out by the seed.
      const spots = [0.5 * bar + 2.5 * beat, 1.5 * bar + 3 * beat, 3 * bar + 1.5 * beat, 4.5 * bar + 2 * beat, 6 * bar + 0.5 * beat, 7 * bar + 2.5 * beat];
      const notes = [N.A4, N.D5, N.C5, N.G4, N.F4, N.D4];
      const skip = Math.floor(r() * spots.length);
      spots.forEach((at, i) => {
        if (i === skip) return;
        add('pluck', at + human(0.01), 0, hz(notes[i] as number), 0.26, 0.5);
        add('pluck', at + beat * 0.25, 0, hz(notes[i] as number), 0.12, 0.4);
      });
      // A faint vibraphone-like tine on each chord's colour tone.
      [N.A4, N.F4, N.F4, N.E4].forEach((m, c) => add('mbox', c * 2 * bar + 2 * beat, 0, hz(m), 0.07));
      break;
    }
    case 'mus_pachinko_floor': {
      // Four on the floor and bright ticks: off beats strong, sixteenths soft.
      for (let i = 0; i < s.bars * s.beats; i++) add('kick', i * beat, 0, 0, i % 4 === 0 ? 0.3 : 0.24);
      for (let i = 0; i < s.bars * s.beats * 4; i++) if (i % 4 !== 0) add('tick', i * beat * 0.25, 0, 0, i % 4 === 2 ? 0.5 : 0.2);
      // A chiptune-like arpeggio in sixteenths over a D pedal: D, G/D, A/D, D (two bars each).
      const arps = [
        [N.D5, N.Fs5, N.A5, N.D5 + 12],
        [N.D5, N.G5, N.B5, N.D5 + 12],
        [N.D5, N.E5, N.A5, N.Cs4 + 24],
        [N.D5, N.Fs5, N.A5, N.D5 + 12],
      ];
      for (let b = 0; b < s.bars; b++) {
        const ch = arps[Math.floor(b / 2)] as number[];
        for (let i = 0; i < 16; i++) {
          const up = b % 2 === 0 || i < 8;
          const m = ch[up ? i % 4 : 3 - (i % 4)] as number;
          add('blip', b * bar + i * beat * 0.25, beat * 0.12, hz(m), (i % 4 === 0 ? 0.5 : 0.36) + human(0.03));
        }
      }
      // A short bright jingle every other bar (a "win" chime the machines keep playing).
      const jingle = [N.A5, N.D5 + 12, N.Fs5, N.A5];
      for (const b of [1, 3, 5, 7]) jingle.forEach((m, i) => add('pluck', b * bar + 2 * beat + i * beat * 0.25, 0, hz(m), 0.3, 0.3));
      // A driven bass on the eighths: the root and its octave.
      const roots = [N.D2, N.G2 - 12, N.A1, N.D2];
      for (let b = 0; b < s.bars; b++) {
        const root = roots[Math.floor(b / 2)] as number;
        for (let e = 0; e < 8; e++) add('drive', b * bar + e * beat * 0.5 + human(0.003), beat * 0.35, hz(root + (e % 2 === 1 ? 12 : 0)), 0.16 + human(0.02));
      }
      break;
    }
    case 'mus_stealth_ch4_camp': {
      // The camp in the drains: a low drone pad on D (D and A, the floor of the vault), sparse taiko on bar 1 and late in
      // bar 2 of each pair, a dripping pizzicato pulse (a low pluck every other beat, a high drop now and then), a lonely
      // flute note every four bars. Much empty space.
      const pads = [[N.D2, N.A2], [N.Bb1, N.F2], [N.D2, N.A2], [N.C2, N.G2]];
      pads.forEach((ch, i) => ch.forEach((m, j) => add('pad', i * 2 * bar, 2 * bar, hz(m), j === 0 ? 0.45 : 0.3)));
      for (let b = 0; b < s.bars; b += 2) {
        add('taiko', b * bar + human(0.004), 0, hz(N.D2), 0.7);
        add('taiko', (b + 1) * bar + 2.5 * beat + human(0.004), 0, hz(N.D2), 0.4);
      }
      for (let i = 0; i < s.bars * s.beats; i += 2) add('pluck', i * beat + human(0.01), 0, hz(i % 8 === 6 ? N.F2 : N.D2), 0.3 + human(0.04), 0.5);
      const drops = [1 * bar + 1.5 * beat, 2 * bar + 3.25 * beat, 4 * bar + 0.75 * beat, 6 * bar + 2.5 * beat, 7 * bar + 3.5 * beat];
      const skip = Math.floor(r() * drops.length);
      drops.forEach((at, i) => {
        if (i !== skip) add('pluck', at, 0, hz([N.A4, N.D5, N.F4, N.A4, N.E5][i] as number), 0.16, 1.4);
      });
      add('flute', 3 * bar + 2 * beat, 3 * beat, hz(N.A4), 0.22);
      add('flute', 7 * bar, 3.5 * beat, hz(N.D4), 0.2);
      break;
    }
    case 'mus_heist_koban': {
      // The station at night: a clock tick pizzicato on every beat (an accent on 1), a cold electric piano motif in E minor
      // every two bars, a low bowed bass under it, a brushed snare late in every fourth bar. Much empty space.
      for (let i = 0; i < s.bars * s.beats; i++) add('pluck', i * beat + human(0.006), 0, hz(i % 4 === 0 ? N.E3 : N.B4 - 12), i % 4 === 0 ? 0.32 : 0.18, 0.4);
      const motif: Array<[number, number, number]> = [[0, N.E4, 1.5], [1.5, N.G4, 1], [2.5, N.Fs4, 1.5], [4, N.B4 - 12, 3]];
      for (let b = 0; b < s.bars; b += 2) for (const [at, m, len] of motif) add('epiano', b * bar + at * beat + human(0.01), len * beat, hz(b % 4 === 2 && m === N.Fs4 ? N.D4 : m), 0.24);
      const bassRoots = [N.E2, N.C2, N.A1, N.Bb1 + 1];
      bassRoots.forEach((m, i) => add('pad', i * 2 * bar, 2 * bar, hz(m), 0.4));
      for (let b = 3; b < s.bars; b += 4) add('brush', b * bar + 3.5 * beat + human(0.01), 0.2, 0, 0.2);
      break;
    }
    case 'mus_stealth_kujo_facility': {
      // Cold and sterile: a long low drone on D, a glassy bell ping in the empty bars, a soft sub every other bar, a far tick on
      // every beat. No warmth, no melody, much empty space.
      for (let b = 0; b < s.bars; b += 4) {
        add('drone', b * bar, 4 * bar, hz(N.D2), 0.42);
        add('pad', b * bar, 4 * bar, hz(b === 0 ? N.A3 : N.Bb3), 0.14);
      }
      for (let i = 0; i < s.bars * s.beats; i++) add('tick', i * beat + human(0.003), 0, 0, i % 4 === 0 ? 0.2 : 0.11);
      for (let b = 0; b < s.bars; b += 2) add('bass', b * bar, 1.5 * beat, hz(N.D2), 0.34);
      const pings: Array<[number, number, number]> = [[1, 2.5, N.D5], [3, 0.5, N.A4], [4, 3.5, N.F5], [6, 1.5, N.D5], [7, 2.5, N.A4]];
      for (const [b, at, m] of pings) add('bell', b * bar + at * beat, 2 * beat, hz(m), 0.2);
      break;
    }
    case 'mus_facility_gas_tension_layer': {
      // Rising dread over the bed: a low heartbeat (two soft taiko beats) and a metallic shimmer climbing a step every bar.
      for (let b = 0; b < s.bars; b++) {
        for (const [k, a] of [[0, 0.7], [0.55, 0.45], [2, 0.6], [2.55, 0.38]] as const) add('taiko', b * bar + k * beat + human(0.003), 0, hz(N.D2), a);
        for (let e = 0; e < 8; e++) add('bell', b * bar + e * beat * 0.5 + human(0.002), beat * 0.45, hz(N.D5 + b), e % 2 === 0 ? 0.08 : 0.05);
        add('pad', b * bar, bar, hz(N.D4 + b), 0.18);
      }
      break;
    }
    case 'mus_epilogue_courier': {
      // The morning after: a slow warm pad over G major, an unhurried pluck melody on the off beats, a soft brush on two and four.
      const roots = [N.G3, N.D3, N.G3, N.D3, N.C4, N.G3, N.D3, N.G3];
      for (let b = 0; b < s.bars; b++) {
        const r = roots[b % roots.length] ?? N.G3;
        add('pad', b * bar, bar, hz(r), 0.2);
        for (let k = 0; k < 4; k++) add('pluck', b * bar + (k + 0.5) * beat + human(0.004), 0, hz(k % 2 === 0 ? r + 7 : r + 12), 0.14 + (k === 0 ? 0.06 : 0), 0.5);
        for (const k of [1, 3]) add('brush', b * bar + k * beat + human(0.004), 0.05, 0, 0.1);
      }
      break;
    }
    case 'mus_oath_feast_warm': {
      // P6-040, the feast in the den: warm shamisen-like plucks in D major pentatonic over soft electric piano chords
      // (Dmaj7, Bm7, Gmaj7, A7sus), a walking bass in half notes and brushes on two and four. Cozy, never loud.
      const chords = [
        [N.D3, N.Fs3, N.A3, 61],
        [N.B2, N.D3, N.Fs3, N.A3],
        [N.G2, N.B2, N.D3, N.Fs3],
        [N.A2, N.D3, N.E3, N.G3],
      ];
      const roots = [N.D2, N.B1, N.G2 - 12, N.A1];
      for (let b = 0; b < s.bars; b++) {
        const ch = chords[b % 4] as number[];
        ch.forEach((m, j) => add('epiano', b * bar + j * 0.018 + human(0.01), 3.4 * beat, hz(m), 0.22 * (j === 0 ? 1 : 0.8)));
        const root = roots[b % 4] as number;
        add('bass', b * bar + human(0.006), 1.8 * beat, hz(root), 0.42);
        add('bass', b * bar + 2 * beat + human(0.006), 1.6 * beat, hz(root + 7), 0.28);
        for (const k of [1, 3]) add('brush', b * bar + k * beat + human(0.008), 0.12, 0, 0.13);
      }
      // The shamisen-like line (bar, beat, MIDI): short plucked notes in phrases with rests, home on D.
      const line: Array<[number, number, number]> = [
        [0, 0.5, N.A4], [0, 1, N.Fs4], [0, 1.5, N.E4], [0, 2.5, N.D4],
        [1, 1, N.Fs4], [1, 2, N.A4], [1, 3, N.B4],
        [2, 0.5, N.D5], [2, 1.5, N.B4], [2, 2, N.A4], [2, 3, N.Fs4],
        [3, 1, N.E4], [3, 2.5, N.D4],
        [4, 0.5, N.A4], [4, 1, N.B4], [4, 2, N.D5], [4, 3, N.E5],
        [5, 1, N.D5], [5, 2, N.B4],
        [6, 0.5, N.A4], [6, 1.5, N.Fs4], [6, 2.5, N.E4],
        [7, 1, N.D4],
      ];
      for (const [b, k, m] of line) add('pluck', b * bar + k * beat + human(0.008), 0, hz(m), 0.2 * (1 + human(0.08)), 0.42);
      break;
    }
    case 'mus_ginko_oyabun_ceremony': {
      // P6-040, a one-shot (about 30 s): the small clan ceremony. A calm koto-like line in D, a soft low taiko on each bar's
      // one, warm strings (the pad) entering from bar 3, ending on a held D major chord.
      for (let b = 0; b < s.bars - 1; b++) add('taiko', b * bar + human(0.006), 0, hz(N.D2), b % 2 === 0 ? 0.5 : 0.36);
      add('drone', 0, (s.bars - 1) * bar, hz(N.D2), 0.12, 2);
      const strings = [
        [N.D3, N.A3, N.Fs4],
        [N.G2 + 12, N.D3 + 12, N.B4 - 12],
        [N.A2, N.E3, N.Cs4],
      ];
      for (let b = 2; b < s.bars - 1; b++) (strings[(b - 2) % 3] as number[]).forEach((m, j) => add('pad', b * bar + 0.05 + j * 0.04, bar, hz(m), 0.12 + (b - 2) * 0.012));
      // The held end chord: D major over the low D, the last bar and its ring.
      [N.D2, N.A2, N.D3, N.Fs3, N.A3].forEach((m, j) => add('pad', (s.bars - 1) * bar + j * 0.05, bar - 0.3, hz(m), j === 0 ? 0.3 : 0.2));
      add('taiko', (s.bars - 1) * bar, 0, hz(N.D2), 0.55);
      // The koto-like line (bar, beat, MIDI), plucked and unhurried.
      const line: Array<[number, number, number]> = [
        [0, 1, N.D4], [0, 2, N.E4], [0, 3, N.Fs4],
        [1, 0, N.A4], [1, 2, N.Fs4],
        [2, 0, N.E4], [2, 1, N.D4], [2, 3, N.A3],
        [3, 0, N.B3], [3, 2, N.D4],
        [4, 0, N.Fs4], [4, 1, N.A4], [4, 2, N.B4],
        [5, 0, N.A4], [5, 2, N.Fs4], [5, 3, N.E4],
        [6, 0, N.D4], [6, 2, N.A4],
        [7, 0, N.D5],
      ];
      for (const [b, k, m] of line) add('pluck', b * bar + k * beat + human(0.008), 0, hz(m), 0.26 * (1 + human(0.06)), 0.9);
      break;
    }
    case 'mus_ch5_sirens': {
      // The raid: a frantic taiko pulse in eighths on D2 (accents on 1 and the "and" of 2), a rising two note siren swell on
      // the pad every two bars (D to E flat, then up a fourth), urgent low plucks in sixteenths under it, a brush on each off beat.
      for (let b = 0; b < s.bars; b++) {
        for (let e = 0; e < 8; e++) add('taiko', b * bar + e * beat * 0.5 + human(0.003), 0, hz(e % 4 === 0 ? N.D2 : N.A1 + 12), e === 0 || e === 3 ? 0.8 : 0.42);
        for (let k = 0; k < 16; k++) add('pluck', b * bar + k * beat * 0.25 + human(0.003), 0, hz(k % 4 === 3 ? N.F3 : N.D3), k % 4 === 0 ? 0.32 : 0.18, 0.3);
        for (let k = 0; k < 4; k++) add('brush', b * bar + (k + 0.5) * beat + human(0.004), 0.05, 0, 0.18);
      }
      for (let b = 0; b < s.bars; b += 2) {
        add('pad', b * bar, bar, hz(N.D4), 0.26);
        add('pad', b * bar + bar, bar, hz(N.D4 + 1 + (b % 4 === 2 ? 5 : 0)), 0.28);
      }
      break;
    }
    case 'mus_ch5_typhoon_chase': {
      // The typhoon: a big slow taiko ensemble, a low roaring brass pad moving D, B flat, C, A a bar each, plucked strings driving in
      // eighths, a stormy wash of brush on the off beats.
      const roots = [N.D2, N.Bb1, N.D2 - 2, N.A1];
      for (let b = 0; b < s.bars; b++) {
        const root = roots[b % roots.length] as number;
        for (const [k, a] of [[0, 0.9], [1.5, 0.6], [2, 0.75], [3, 0.5], [3.5, 0.62]] as const) add('taiko', b * bar + k * beat + human(0.004), 0, hz(k === 0 ? root + 12 : N.A1 + 12), a);
        for (let e = 0; e < 8; e++) add('pluck', b * bar + e * beat * 0.5 + human(0.003), 0, hz(root + 24 + (e % 4 === 3 ? 7 : 0)), e % 2 === 0 ? 0.3 : 0.18, 0.3);
        add('pad', b * bar, bar, hz(root + 12), 0.34);
        add('pad', b * bar, bar, hz(root + 19), 0.2);
        for (let k = 0; k < 4; k++) add('brush', b * bar + (k + 0.5) * beat + human(0.004), 0.06, 0, 0.2);
      }
      break;
    }
    case 'mus_truce_tense': {
      // The false truce: a polite koto-like pluck tune in A minor pentatonic (gentle, two bars a phrase), over a low unsettled
      // drone (A and a bending B flat under it) and a slow heartbeat pulse (two soft low hits each bar). The softness hides it.
      const tune: Array<[number, number]> = [[0, N.A4], [1, N.C5], [1.5, N.D5], [2, N.E5], [3.5, N.D5], [4, N.C5], [5, N.A4], [6, N.G4]];
      for (let b = 0; b < s.bars; b += 2) for (const [at, m] of tune) add('pluck', b * bar + (at + 0.25) * beat + human(0.01), 0, hz(b % 4 === 2 && m === N.E5 ? N.D5 : m), 0.22 + human(0.03), 1.2);
      add('pad', 0, 4 * bar, hz(N.A1 + 12), 0.4);
      add('pad', 4 * bar, 4 * bar, hz(N.Bb1 + 12), 0.34);
      add('pad', 0, 8 * bar, hz(N.E2), 0.22);
      for (let b = 0; b < s.bars; b++) {
        add('taiko', b * bar + 0.5 * beat + human(0.004), 0, hz(N.A1 + 12), 0.32);
        add('taiko', b * bar + 0.95 * beat + human(0.004), 0, hz(N.A1 + 12), 0.22);
      }
      break;
    }
    case 'mus_gadoshita': {
      // Long electric piano chords, one each two bars (Dm9, Gm7, Bbmaj7, A7sus), a soft second hit late in the pair.
      const chords = [
        [N.D3, N.F3, N.A3, N.C4, N.E4],
        [N.G2, N.Bb2, N.D3, N.F3],
        [N.Bb2, N.D3, N.F3, N.A3],
        [N.A2, N.D3, N.E3, N.G3],
      ];
      const roots = [N.D2, N.G2 - 12, N.Bb1, N.D2];
      chords.forEach((ch, c) => {
        const t0 = c * 2 * bar;
        ch.forEach((m, j) => add('epiano', t0 + j * 0.03 + human(0.01), 3.5 * beat, hz(m), 0.34 * (j === 0 ? 1 : 0.78)));
        ch.forEach((m, j) => add('epiano', t0 + bar + 2.5 * beat + j * 0.03 + human(0.01), 1.4 * beat, hz(m), 0.2 * (j === 0 ? 1 : 0.78)));
        const root = roots[c] as number;
        add('bass', t0 + human(0.008), 1.8 * beat, hz(root), 0.6);
        add('bass', t0 + 2 * beat + human(0.008), 1.6 * beat, hz(c === 0 ? root + 12 : root + 7), 0.4);
        add('bass', t0 + bar + human(0.008), 1.8 * beat, hz(root), 0.55);
        add('bass', t0 + bar + 2 * beat + human(0.008), 1.6 * beat, hz(root + (c === 3 ? 4 : 5)), 0.38);
      });
      // Soft brushes on 2 and 4 only (slow).
      for (let b = 0; b < s.bars; b++) for (const k of [1, 3]) add('brush', b * bar + k * beat + human(0.01), 0.2, 0, 0.22);
      // A lazy low pluck line, late on the beat.
      const line: Array<[number, number, number]> = [
        [1, 1.25, N.A3], [1, 2.25, N.C4], [1, 3.25, N.D4],
        [3, 1.25, N.D4], [3, 2.75, N.F4], [3, 3.5, N.D4],
        [5, 1.25, N.F4], [5, 2.25, N.E4], [5, 3.25, N.C4],
        [7, 0.25, N.A3], [7, 1.75, N.G3], [7, 3, N.D4],
      ];
      for (const [b, k, m] of line) add('pluck', b * bar + k * beat + human(0.012), 0, hz(m), 0.22, 1.2);
      break;
    }
    case 'mus_ambush_chase': {
      // Taiko on D2 driving the bar: 1, 3 and the "and" of 4, a ghost on the "and" of 2.
      for (let b = 0; b < s.bars; b++) {
        for (const [k, a] of [[0, 1], [1.5, 0.45], [2, 0.85], [3.5, 0.7]] as const) add('taiko', b * bar + k * beat + human(0.003), 0, hz(N.D2), a);
      }
      // A driven bass riff in eighths, the root moving every two bars (D, D, Bb, C).
      const roots = [N.D2, N.D2, N.Bb1, N.C2];
      const riff = [0, 0, 3, 0, 5, 3, 7, 5];
      for (let b = 0; b < s.bars; b++) {
        const root = roots[Math.floor(b / 2)] as number;
        for (let e = 0; e < 8; e++) add('drive', b * bar + e * beat * 0.5 + human(0.003), beat * 0.4, hz(root + (riff[e] as number)), 0.5 + (e % 2 === 0 ? 0.12 : 0) + human(0.04));
      }
      // Sixteenth ticks, the off beats accented.
      for (let i = 0; i < s.bars * s.beats * 4; i++) add('tick', i * beat * 0.25, 0, 0, i % 4 === 2 ? 0.34 : 0.12);
      break;
    }
    case 'mus_rat_fight': {
      // A syncopated taiko pattern on D2 (A1 on the pushes), a kick on 1 and 3.
      const hits: Array<[number, number, number]> = [[0, 1, N.D2], [0.75, 0.5, N.A1], [1.5, 0.7, N.D2], [2, 0.9, N.D2], [2.75, 0.45, N.A1], [3.5, 0.75, N.D2]];
      for (let b = 0; b < s.bars; b++) {
        const last = b === s.bars - 1;
        for (const [k, a, m] of hits) if (!last || k < 2) add('taiko', b * bar + k * beat + human(0.003), 0, hz(m), a);
        if (last) for (let i = 0; i < 8; i++) add('taiko', b * bar + 2 * beat + i * beat * 0.25, 0, hz(N.D2), 0.4 + i * 0.07);
        add('kick', b * bar, 0, 0, 0.7);
        add('kick', b * bar + 2 * beat, 0, 0, 0.6);
      }
      // Low shamisen-like plucks in eighths (D minor, the b5 for bite).
      const riffs = [
        [N.D3, N.D3, N.F3, N.D3, N.G3, N.F3, N.D3, N.C3],
        [N.D3, N.D3, N.F3, N.G3, N.Ab1 + 24, N.G3, N.F3, N.D3],
      ];
      for (let b = 0; b < s.bars; b++) {
        const riff = riffs[b % 2] as number[];
        riff.forEach((m, e) => add('pluck', b * bar + e * beat * 0.5 + human(0.004), 0, hz(m), (e % 2 === 0 ? 0.4 : 0.28) + human(0.04), 0.35));
      }
      // Scratchy brushes on every sixteenth.
      for (let i = 0; i < s.bars * s.beats * 4; i++) add('brush', i * beat * 0.25 + human(0.004), 0.03, 0, i % 4 === 2 ? 0.3 : 0.12 + 0.06 * r());
      break;
    }
    case 'mus_ch2_finale_sting': {
      // P3-046, a one-shot (8 s). The hit: a taiko on D2 doubled an octave and a fourth under (A1), with a kick.
      add('taiko', 0, 0, hz(N.D2), 0.95);
      add('taiko', 0.012, 0, hz(N.A1), 0.6);
      add('kick', 0, 0, 0, 0.45);
      // The shamisen-like run: short bright plucks falling down D phrygian (the flat second, Eb, makes it dark), D5 to D4,
      // then a low D3 that rings.
      const run = [N.D5, N.C5, 70, N.A4, N.G4, N.F4, 63, N.D4];
      run.forEach((m, i) => add('pluck', 0.22 + i * 0.085 + human(0.004), 0, hz(m), (0.42 - i * 0.02) * (1 + human(0.05)), 0.45));
      add('pluck', 0.22 + run.length * 0.085 + 0.06, 0, hz(N.D3), 0.4, 1.6);
      // The low brass swell (D minor: D2, A2, D3, F3, the F softer) from beat 2, growing for 3 s; the second hit cuts it.
      const swellAt = beat * 1.2;
      const cut = beat * 4.6;
      [N.D2, N.A2, N.D3, N.F3].forEach((m, j) => add('brass', swellAt + j * 0.03, cut - swellAt - j * 0.03, hz(m), j === 3 ? 0.22 : 0.3, 3));
      // The second hit at the swell's peak, then a low falling tail (D2 down to A1) into silence well before 8 s.
      add('taiko', cut, 0, hz(N.D2), 1);
      add('taiko', cut + 0.012, 0, hz(N.A1), 0.7);
      add('glide', cut + 0.05, 1.8, hz(N.D2), 0.32, hz(N.A1));
      break;
    }
    case 'mus_ch3_finale_sting': {
      // P4-035, a one-shot (12 s). One soft taiko hit on D2 with a low A1 under it.
      add('taiko', 0, 0, hz(N.D2), 0.7);
      add('taiko', 0.012, 0, hz(N.A1), 0.4);
      // A low D drone under it all, fading with the strings (the sting sits in D).
      add('drone', 0, 9.2, hz(N.D2), 0.24, 2);
      // Low strings: D minor (D2, A2, F3) for the first two bars, then the resolve to D major (D2, A2, Fs3, A3) to the end.
      [N.D2, N.A2, N.F3].forEach((m, j) => add('pad', 0.05 + j * 0.04, 2 * bar - 0.3, hz(m), j === 0 ? 0.42 : 0.3));
      [N.D2, N.A2, N.Fs3, N.A3].forEach((m, j) => add('pad', 2 * bar - 0.2 + j * 0.05, bar - 2.6, hz(m), j === 0 ? 0.4 : 0.26));
      // The shakuhachi-like phrase (bar, beat, beats held, MIDI): a long A4, a fall to D4 through F, a rise back to A4, and
      // the last note on F4 (the minor third) over the major chord: hope with a trace of sorrow.
      const phrase: Array<[number, number, number, number]> = [
        [0, 0.5, 1.2, N.A4],
        [0, 2, 0.5, N.G4], [0, 2.5, 1.2, N.F4],
        [1, 0, 2.2, N.D4],
        [1, 2, 0.5, N.F4], [1, 2.5, 1.6, N.A4],
        [2, 0.2, 1.5, N.F4],
      ];
      for (const [b, k, d, m] of phrase) add('flute', b * bar + k * beat + human(0.01), d * beat, hz(m), 0.4 * (1 + human(0.05)), 5 + r() * 0.6);
      break;
    }
    case 'mus_ch4_finale_sting': {
      // P5-034, a one-shot (12 s), in Gonzo's E: one deep taiko hit on E1 with B1 under it.
      add('taiko', 0, 0, hz(N.E1), 0.9);
      add('taiko', 0.012, 0, hz(N.B1), 0.5);
      // A surging low string swell on E minor (E2, B2, G3) over the first two bars, a low drone under it all.
      add('drone', 0, 9.5, hz(N.E2), 0.22, 2);
      [N.E2, N.B2, N.G3].forEach((m, j) => add('pad', 0.1 + j * 0.05, 2 * bar - 0.4, hz(m), j === 0 ? 0.44 : 0.3));
      // Then a weary rest on E minor with the ninth (E2, Fs3, B3), thinning out before the end.
      [N.E2, N.Fs3, N.B3].forEach((m, j) => add('pad', 2 * bar - 0.3 + j * 0.06, bar - 2.4, hz(m), j === 0 ? 0.36 : 0.22));
      // One lonely shakuhachi-like phrase (bar, beat, beats held, MIDI): relief and exhaustion, falling to E4.
      const phrase: Array<[number, number, number, number]> = [
        [0, 1, 1.6, N.B4],
        [0, 3, 0.5, N.A4], [0, 3.5, 1.4, N.G4],
        [1, 1.5, 0.5, N.Fs4], [1, 2, 2.2, N.E4],
      ];
      for (const [b, k, d, m] of phrase) add('flute', b * bar + k * beat + human(0.01), d * beat, hz(m), 0.38 * (1 + human(0.05)), 4.6 + r() * 0.6);
      // Water dripping at the end: a few soft high plucks, far apart.
      for (const [t, m] of [[8.3, N.E5 + 12], [9.1, N.B5], [9.75, N.E5 + 12], [10.6, N.G5]] as Array<[number, number]>) add('pluck', t + human(0.02), 0, hz(m), 0.09, 0.35);
      break;
    }
    case 'mus_shiro_walks_away': {
      // P6-037, a one-shot (32 s): a shakuhachi-like phrase over a sparse pad, a few koto-like plucks far apart, resolving and fading to nothing.
      add('drone', 0, 26, hz(N.D2), 0.18, 2);
      [N.D3, N.A3].forEach((m, j) => add('pad', 0.2 + j * 0.08, 5 * bar, hz(m), 0.2 - j * 0.04));
      const phrase: Array<[number, number, number, number]> = [
        [1, 0, 2.5, N.A4], [1, 3, 1, N.G4],
        [2, 1, 2.2, N.F4], [3, 0, 3, N.E4],
        [4, 2, 1.5, N.D4], [5, 0, 3.5, N.D4],
      ];
      for (const [b, k, d, m] of phrase) add('flute', b * bar + k * beat + human(0.01), d * beat, hz(m), 0.32);
      for (const [t, m] of [[3.4, N.D5], [9.2, N.A4], [14.6, N.F4], [20.1, N.E4], [26.5, N.D4]] as Array<[number, number]>) add('pluck', t, 0, hz(m), 0.3);
      break;
    }
    case 'mus_boss_shiro': {
      // P4-034: a low taiko heartbeat on D2 (1 and the "and" of 1), a third hit closing each four bar phrase.
      for (let b = 0; b < s.bars; b++) {
        add('taiko', b * bar + human(0.003), 0, hz(N.D2), 0.95);
        add('taiko', b * bar + 0.5 * beat + human(0.003), 0, hz(N.D2), 0.55);
        if (b % 4 === 3) add('taiko', b * bar + 3 * beat + human(0.003), 0, hz(N.A1), 0.7);
      }
      // A muted bass ostinato in eighths: D, D, Eb, D (the flat second makes it cold), a turn to C in the last bar.
      const osti = [0, 0, 1, 0, 0, 0, 1, 3];
      for (let b = 0; b < s.bars; b++) {
        const root = b === s.bars - 1 ? N.C2 : N.D2;
        for (let e = 0; e < 8; e++) add('drive', b * bar + e * beat * 0.5 + human(0.003), beat * 0.35, hz(root + (osti[e] as number)), 0.42 + (e % 4 === 0 ? 0.12 : 0) + human(0.03));
      }
      // A high glassy pluck on the off beats of 2 and 4 (the stuffed bell's tick), A5 and D6 in turn.
      for (let b = 0; b < s.bars; b++) for (const k of [1.5, 3.5]) add('pluck', b * bar + k * beat + human(0.004), 0, hz(k === 1.5 ? N.A4 + 12 : N.D5 + 12), 0.12, 0.6);
      // Sixteenth ticks, quiet, the off beats a little louder.
      for (let i = 0; i < s.bars * s.beats * 4; i++) add('tick', i * beat * 0.25, 0, 0, i % 4 === 2 ? 0.22 : 0.08);
      break;
    }
    case 'mus_boss_shiro_p1': {
      // P6-032: the stalk: the taiko heartbeat on D2, a plucked shamisen phrase on the flat second, a low held flute. The bass stays out for phase 2's layer.
      for (let b = 0; b < s.bars; b++) {
        add('taiko', b * bar + human(0.003), 0, hz(N.D2), 0.9);
        add('taiko', b * bar + 0.5 * beat + human(0.003), 0, hz(N.D2), 0.5);
        for (const [k, m] of [[1, N.D5], [1.5, N.D5 + 1], [3, N.A4]] as Array<[number, number]>) add('pluck', b * bar + k * beat + human(0.004), 0, hz(m), b % 2 === 0 ? 0.2 : 0.14, 1.2);
      }
      for (let b = 0; b < s.bars; b += 4) add('flute', b * bar + human(0.01), 3 * bar, hz(N.A4), 0.16, 4.2);
      break;
    }
    case 'mus_boss_shiro_p2_layer': {
      // P6-032: laid over phase 1: full taiko on the off beats, the driving bass, the strings' stabs. Nothing on the heartbeat's own hits, so it stacks.
      const osti = [0, 0, 1, 0, 0, 0, 1, 3];
      for (let b = 0; b < s.bars; b++) {
        const root = b === s.bars - 1 ? N.C2 : N.D2;
        for (let e = 0; e < 8; e++) add('drive', b * bar + e * beat * 0.5 + human(0.003), beat * 0.35, hz(root + (osti[e] as number)), 0.4 + (e % 4 === 0 ? 0.12 : 0) + human(0.03));
        for (const k of [1, 2, 3]) add('taiko', b * bar + k * beat + human(0.003), 0, hz(N.A1), 0.6);
        for (const k of [1.5, 3.5]) add('block', b * bar + k * beat + human(0.004), 0, 0, 0.26);
      }
      for (let b = 0; b < s.bars; b += 2) add('brass', b * bar + human(0.005), beat * 1.5, hz(N.D3 + 1), 0.22);
      break;
    }
    case 'mus_boss_shiro_p3_rescue': {
      // P6-032: the rescue: the fight turns to heartbreak: a slow heavy taiko, a held chord under a falling flute, rising to a held note.
      for (let b = 0; b < s.bars; b += 2) add('taiko', b * bar + human(0.003), 0, hz(N.D2), 0.85);
      [[N.D3, N.A3, N.F4], [N.Bb2, N.F3, N.D4]].forEach((ch, i) => ch.forEach((m, j) => add('pad', i * 4 * bar, 4 * bar, hz(m), j === 0 ? 0.44 : 0.3)));
      const phrase: Array<[number, number, number, number]> = [
        [0, 0, 3, N.A4], [1, 0, 1.5, N.G4], [1, 2, 1.5, N.F4], [2, 0, 4, N.E4],
        [4, 0, 3, N.F4], [5, 0, 1.5, N.G4], [5, 2, 1.5, N.A4], [6, 0, 7.5, N.D5],
      ];
      for (const [b, k, d, m] of phrase) add('flute', b * bar + k * beat + human(0.01), d * beat, hz(m), 0.32, 4.6);
      break;
    }
    case 'mus_boss_gonzo_p1':
    case 'mus_boss_gonzo_p2':
    case 'mus_boss_gonzo_p3': {
      const ph = s.id === 'mus_boss_gonzo_p1' ? 1 : s.id === 'mus_boss_gonzo_p2' ? 2 : 3;
      // Heavy taiko on E1: the downbeat and the "and" of 3 (phase 3: every beat, the off beats softer).
      for (let b = 0; b < s.bars; b++) {
        add('taiko', b * bar + human(0.003), 0, hz(N.E1), 1);
        add('taiko', b * bar + 2.5 * beat + human(0.003), 0, hz(N.E1), 0.6);
        if (ph === 3) for (const k of [1, 2, 3]) add('taiko', b * bar + k * beat + human(0.003), 0, hz(N.B1), 0.45);
      }
      // A slow bass ostinato on E with the flat second (F): half notes in phase 1, driving eighths from phase 2.
      for (let b = 0; b < s.bars; b++) {
        const root = b % 4 === 3 ? N.D2 : N.E2;
        if (ph === 1) for (const k of [0, 2]) add('bass', b * bar + k * beat + human(0.003), beat * 1.8, hz(root + (k === 2 && b % 2 === 1 ? 1 : 0)), 0.55);
        else for (let e = 0; e < 8; e++) add('drive', b * bar + e * beat * 0.5 + human(0.003), beat * 0.35, hz(root + ([0, 0, 1, 0, 0, 0, 1, 3][e] as number)), 0.42 + (e % 4 === 0 ? 0.12 : 0) + human(0.03));
      }
      // A brass swell at each four bar phrase (phase 3: a falling call every two bars).
      for (let b = 0; b < s.bars; b += ph === 3 ? 2 : 4) {
        add('brass', b * bar + human(0.005), beat * (ph === 3 ? 1.5 : 3), hz(N.E3 + (ph === 3 ? 7 : 0)), 0.3);
        if (ph === 3) add('brass', b * bar + 2 * beat + human(0.005), beat * 2, hz(N.E3 + 3), 0.28);
      }
      // Phase 2 on: the gang's off beat block hits; phase 3: a pad on E minor and sixteenth ticks.
      if (ph >= 2) for (let b = 0; b < s.bars; b++) for (const k of [1.5, 3.5]) add('block', b * bar + k * beat + human(0.004), 0, 0, 0.3);
      if (ph === 3) {
        for (let b = 0; b < s.bars; b += 4) [N.E3, N.G3, N.B3].forEach((m, j) => add('pad', b * bar, 4 * bar, hz(m), j === 0 ? 0.32 : 0.22));
        for (let i = 0; i < s.bars * s.beats * 4; i++) add('tick', i * beat * 0.25, 0, 0, i % 4 === 2 ? 0.2 : 0.07);
      }
      break;
    }
    case 'mus_title': {
      const pads = [[N.D3, N.A3, N.F4], [N.Bb2, N.F3, N.D4]];
      pads.forEach((ch, i) => ch.forEach((m, j) => add('pad', i * 2 * bar, 2 * bar, hz(m), j === 0 ? 0.5 : 0.36)));
      const melody: Array<[number, number]> = [
        [0, N.D5], [2, N.A4], [4, N.C5], [5.5, N.A4], [8, N.F5], [10, N.D5], [12, N.A4], [13, N.G4], [14, N.D4],
      ];
      for (const [b, m] of melody) {
        const at = b * beat + human(0.01);
        add('pluck', at, 0, hz(m), 0.34, 3.2);
        add('pluck', at + 0.75 * beat, 0, hz(m), 0.1, 2.4);
      }
      break;
    }
  }
  return out;
}

/** The notes of a stinger (seconds from its start). */
export function stingerNotes(kind: StingerKind): Note[] {
  const out: Note[] = [];
  const add = (inst: Inst, at: number, dur: number, f: number, amp: number, p = 0): void => {
    out.push({ inst, at, dur, f, amp, p });
  };
  switch (kind) {
    case 'caught':
      add('kick', 0, 0, 0, 0.7);
      add('glide', 0, 1.4, hz(N.D3), 0.7, hz(N.D2));
      add('glide', 0.02, 1.4, hz(N.A2), 0.35, hz(N.A1));
      break;
    case 'complete':
      [N.D4, N.Fs4, N.A4, N.D5].forEach((m, i) => add('pluck', i * 0.11, 0, hz(m), 0.45, 1.6));
      [N.D3, N.Fs3, N.A3, N.D4].forEach((m) => add('epiano', 0.44, 1.2, hz(m), 0.3));
      break;
    case 'chapter':
      add('bell', 0, 0, hz(N.D2), 0.8);
      add('bell', 0, 0, hz(N.D3), 0.25);
      break;
    case 'detected':
      add('tick', 0, 0, 0, 0.6);
      for (const m of [N.D4, N.D4 + 1, N.A4]) add('pluck', 0, 0, hz(m), 0.4, 0.6);
      break;
    case 'win':
      // P3-022: a taiko hit under a fast rising D major run that lands on a soft chord.
      add('taiko', 0, 0, hz(N.D2), 0.8);
      [N.D4, N.Fs4, N.A4, N.D5, N.Fs5].forEach((m, i) => add('pluck', i * 0.06, 0, hz(m), 0.38, 1.0));
      [N.D3, N.A3, N.D4, N.Fs4].forEach((m) => add('epiano', 0.32, 0.45, hz(m), 0.26));
      break;
    case 'knockout':
      // P3-022: a dull taiko thud and a falling, slightly detuned bend.
      add('taiko', 0, 0, hz(N.D2), 0.9);
      add('glide', 0.05, 1.1, hz(N.A3), 0.45, hz(N.D3));
      add('glide', 0.07, 1.1, hz(N.A3) * 1.012, 0.25, hz(N.D3) * 0.985);
      add('glide', 0.05, 1.1, hz(N.D3), 0.35, hz(N.D2));
      break;
  }
  return out;
}

// ---- Instruments (each adds one note into `out`, wrapping at its end when `wrap`) ----------------------------------

const TAU = Math.PI * 2;
/** A sine table (4096 steps, linear interpolation: about -90 dB of error), several times faster than Math.sin. */
const SIN_SIZE = 4096;
const SIN = new Float32Array(SIN_SIZE + 1);
for (let i = 0; i <= SIN_SIZE; i++) SIN[i] = Math.sin((TAU * i) / SIN_SIZE);
/** sin(2 pi c) for a phase in cycles. */
function sinc(c: number): number {
  const x = (c - Math.floor(c)) * SIN_SIZE;
  const i = x | 0;
  const a = SIN[i] as number;
  return a + ((SIN[i + 1] as number) - a) * (x - i);
}
/**
 * Karplus-Strong delay line length (power of two, holds down to about 11 Hz at 22.05 kHz). One per render target, not one
 * per note: since P2B-114 a note may stop mid way in one slice while another target (a stinger) renders.
 */
const KS_SIZE = 2048;
const KS_MASK = KS_SIZE - 1;

interface Target {
  out: Float32Array;
  rate: number;
  /** Loops wrap a note's tail onto the start; one-shots cut it at the end. */
  wrap: boolean;
  noise: () => number;
  /** The plucks' delay line. */
  ks: Float32Array;
}

/** Seconds a note's tail rings after its held length. */
function tailOf(n: Note): number {
  switch (n.inst) {
    case 'epiano':
      return 0.8;
    case 'bass':
      return 0.25;
    case 'drive':
      return 0.05;
    case 'pad':
      return 1.6;
    case 'pluck':
      return n.p;
    case 'kick':
      return 0.6;
    case 'tick':
      return 0.05;
    case 'brush':
      return 0.12;
    case 'block':
      return 0.12;
    case 'drone':
      return 0;
    case 'bell':
      return 4.2;
    case 'blip':
      return 0.25;
    case 'glide':
      return 0.45;
    case 'mbox':
      return 2.2;
    case 'flute':
      return 0.35;
    case 'taiko':
      return 1.1;
    case 'brass':
      return 0.18;
  }
}

/**
 * A note being rendered (P2B-114): `run(budget)` adds up to `budget` work units (a sample of one partial each) and
 * returns how many it did; `done` once the whole note is in. A note's state lives in its closure, so a full loop drone
 * (600k samples) is spread over many render slices and gives exactly the samples one call would.
 */
export interface NoteRun {
  done: boolean;
  run(budget: number): number;
}

/** A run over `total` work units, `body(from, to)` rendering units [from, to) in order. */
function span(total: number, body: (from: number, to: number) => void): NoteRun {
  let at = 0;
  const r: NoteRun = {
    done: total <= 0,
    run(budget: number): number {
      const to = Math.min(total, at + Math.max(1, Math.floor(budget)));
      const from = at;
      body(from, to);
      at = to;
      r.done = at >= total;
      return to - from;
    },
  };
  return r;
}

/**
 * A note with several partials, each its own pass over the note (bell, music box): work unit u is sample u % count of
 * partial floor(u / count). `start(p)` resets the per partial state, `body(p, from, to)` renders samples [from, to).
 */
function partials(count: number, n: number, start: (p: number) => void, body: (p: number, from: number, to: number) => void): NoteRun {
  let cur = -1;
  return span(count * n, (from, to) => {
    let u = from;
    while (u < to) {
      const p = Math.floor(u / count);
      const k = u - p * count;
      if (p !== cur) {
        start(p);
        cur = p;
      }
      const end = Math.min(count, k + (to - u));
      body(p, k, end);
      u += end - k;
    }
  });
}

/** Starts a note (null when it has no samples in the target). */
function startNote(t: Target, n: Note): NoteRun | null {
  const { out, rate } = t;
  const len = out.length;
  const s0 = Math.round(n.at * rate);
  let count = Math.round((n.dur + tailOf(n)) * rate);
  if (t.wrap) count = Math.min(count, len);
  else count = Math.min(count, len - s0);
  if (count <= 0) return null;
  let idx = ((s0 % len) + len) % len;
  const held = n.dur * rate;
  // Phases are in cycles (`sinc`); `c` is cycles per sample of the note's pitch.
  const c = n.f / rate;
  switch (n.inst) {
    case 'epiano': {
      // FM tine: the modulation index decays fast (the bark of the attack), the body slowly.
      const att = 0.004 * rate;
      const dBody = Math.exp(-1 / (1.5 * rate));
      const dIdx = Math.exp(-1 / (0.22 * rate));
      const dTine = Math.exp(-1 / (0.12 * rate));
      const dRel = Math.exp(-1 / (0.16 * rate));
      let body = n.amp;
      let index = 1.1 / TAU;
      let tine = 0.14;
      let rel = 1;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          const ph = c * k;
          const env = (k < att ? k / att : 1) * body * rel;
          out[idx] = (out[idx] as number) + env * (sinc(ph + index * sinc(ph)) + tine * sinc(4 * ph));
          if (++idx >= len) idx = 0;
          body *= dBody;
          index *= dIdx;
          tine *= dTine;
          if (k > held) rel *= dRel;
        }
      });
    }
    case 'bass':
    case 'drive': {
      const drive = n.inst === 'drive';
      const att = 0.008 * rate;
      const dBody = Math.exp(-1 / ((drive ? 0.3 : 0.55) * rate));
      const dRel = Math.exp(-1 / (0.03 * rate));
      let body = n.amp;
      let rel = 1;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          const ph = c * k;
          const env = (k < att ? k / att : 1) * body * rel;
          const x = sinc(ph) + 0.3 * sinc(2 * ph) + 0.08 * sinc(3 * ph);
          out[idx] = (out[idx] as number) + env * (drive ? Math.tanh(1.8 * x) * 0.75 : x);
          if (++idx >= len) idx = 0;
          body *= dBody;
          if (k > held) rel *= dRel;
        }
      });
    }
    case 'pad': {
      // Three detuned sines and a soft octave; slow attack, slow release, a slow swell.
      const c1 = c * 0.9965;
      const c3 = c * 1.0035;
      const att = 1.2 * rate;
      const dRel = Math.exp(-1 / (0.55 * rate));
      const swell = 1 / (5.5 * rate);
      let rel = n.amp;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          const env = (k < att ? k / att : 1) * rel * (0.85 + 0.15 * sinc(swell * k));
          out[idx] = (out[idx] as number) + env * (0.36 * (sinc(c1 * k) + sinc(c * k) + sinc(c3 * k)) + 0.12 * sinc(2 * c * k));
          if (++idx >= len) idx = 0;
          if (k > held) rel *= dRel;
        }
      });
    }
    case 'pluck': {
      // Karplus-Strong with a fractional delay: a bright seeded burst, losses set for a 60 dB decay in `p` seconds.
      const KS = t.ks;
      const period = rate / n.f;
      const d = period - 0.5;
      const di = Math.floor(d);
      const fr = d - di;
      const loss = Math.pow(10, -3 / (Math.max(0.05, n.p) * n.f));
      let lp = 0;
      for (let i = 0; i <= di + 2; i++) {
        lp += 0.6 * (t.noise() * 2 - 1 - lp);
        KS[i] = lp;
      }
      let w = di + 1;
      let prev = 0;
      const att = 0.002 * rate;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          const r1 = (w - di + KS.length) & KS_MASK;
          const r2 = (r1 - 1 + KS.length) & KS_MASK;
          const x = (KS[r1] as number) * (1 - fr) + (KS[r2] as number) * fr;
          const y = loss * 0.5 * (x + prev);
          prev = x;
          KS[w] = y;
          w = (w + 1) & KS_MASK;
          out[idx] = (out[idx] as number) + n.amp * (k < att ? k / att : 1) * y;
          if (++idx >= len) idx = 0;
        }
      });
    }
    case 'kick': {
      // A thump: a sine falling from 110 Hz to 52 Hz, with a short click.
      let ph = 0;
      const dAmp = Math.exp(-1 / (0.16 * rate));
      const dPitch = Math.exp(-1 / (0.045 * rate));
      const clickLen = 0.003 * rate;
      let amp = n.amp;
      let sweep = 1;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          ph += (52 + 58 * sweep) / rate;
          const click = k < clickLen ? (t.noise() * 2 - 1) * 0.25 * n.amp * (1 - k / clickLen) : 0;
          out[idx] = (out[idx] as number) + amp * sinc(ph) + click;
          if (++idx >= len) idx = 0;
          amp *= dAmp;
          sweep *= dPitch;
        }
      });
    }
    case 'tick':
    case 'brush': {
      // Noise through a first difference (bright) and a one-pole low pass: a clock tick, or a softer brush swish.
      const tick = n.inst === 'tick';
      const att = (tick ? 0.0008 : 0.02) * rate;
      const dAmp = Math.exp(-1 / ((tick ? 0.006 : 0.05) * rate));
      const a = 1 - Math.exp((-TAU * (tick ? 9000 : 5000)) / rate);
      let amp = n.amp;
      let px = 0;
      let y = 0;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          const x = t.noise() * 2 - 1;
          y += a * (x - px - y);
          px = x;
          out[idx] = (out[idx] as number) + (k < att ? (n.amp * k) / att : amp) * y;
          if (++idx >= len) idx = 0;
          if (k >= att) amp *= dAmp;
        }
      });
    }
    case 'block': {
      const dAmp = Math.exp(-1 / (0.025 * rate));
      let amp = n.amp;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          out[idx] = (out[idx] as number) + amp * (sinc(c * k) + 0.4 * sinc(2.7 * c * k));
          if (++idx >= len) idx = 0;
          amp *= dAmp;
        }
      });
    }
    case 'drone': {
      // Whole cycles per loop (frequency rounded) and a tremolo of `p` whole cycles: the loop has no seam.
      const cw = Math.max(1, Math.round(c * count)) / count;
      const tw = Math.max(1, Math.round(n.p)) / count;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          out[idx] = (out[idx] as number) + n.amp * (0.75 + 0.25 * sinc(tw * k)) * sinc(cw * k);
          if (++idx >= len) idx = 0;
        }
      });
    }
    case 'bell':
    case 'mbox': {
      // bell: inharmonic partials, each with its own decay. mbox: a music box tine, a bright attack, a strong
      // fundamental and two quick upper partials (one a little off harmonic).
      const bell = n.inst === 'bell';
      const ratios = bell ? [1, 2, 2.76, 5.4, 8.93] : [1, 2, 5.4];
      const amps = bell ? [1, 0.45, 0.55, 0.22, 0.1] : [1, 0.14, 0.05];
      const decays = bell ? [3.6, 2.6, 2.0, 1.0, 0.55] : [1.1, 0.4, 0.12];
      const start = idx;
      const att = (bell ? 0.003 : 0.0015) * rate;
      let cp = 0;
      let dA = 1;
      let a = 0;
      return partials(
        count,
        ratios.length,
        (p) => {
          idx = start;
          cp = c * (ratios[p] as number);
          dA = Math.exp(-1 / ((decays[p] as number) * rate));
          a = (amps[p] as number) * n.amp;
        },
        (_p, from, to) => {
          for (let k = from; k < to; k++) {
            out[idx] = (out[idx] as number) + a * (k < att ? k / att : 1) * sinc(cp * k);
            if (++idx >= len) idx = 0;
            a *= dA;
          }
        },
      );
    }
    case 'blip': {
      const att = 0.006 * rate;
      const dAmp = Math.exp(-1 / (0.07 * rate));
      let amp = n.amp;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          out[idx] = (out[idx] as number) + (k < att ? (n.amp * k) / att : amp) * sinc(c * k);
          if (++idx >= len) idx = 0;
          if (k >= att) amp *= dAmp;
        }
      });
    }
    case 'flute': {
      // A shakuhachi-like tone: it comes up from a little under the pitch (meri), a vibrato that grows in over the note
      // (`p` Hz), a soft second and third harmonic and breath noise through a one-pole low pass, a slow swell and release.
      let ph = 0;
      const att = 0.16 * rate;
      const bend = 0.12 * rate;
      const vibIn = 0.6 * rate;
      const dRel = Math.exp(-1 / (0.09 * rate));
      const vc = n.p / rate;
      const a = 1 - Math.exp((-TAU * 1800) / rate);
      let rel = 1;
      let y = 0;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          const under = k < bend ? -0.018 * (1 - k / bend) : 0;
          const vib = 0.006 * Math.min(1, k / vibIn) * sinc(vc * k);
          ph += c * (1 + under + vib);
          y += a * (t.noise() * 2 - 1 - y);
          const env = (k < att ? k / att : 1) * rel * n.amp;
          const breath = 0.28 * (k < att ? 1.4 - (0.4 * k) / att : 1);
          out[idx] = (out[idx] as number) + env * (sinc(ph) + 0.22 * sinc(2 * ph) + 0.07 * sinc(3 * ph) + breath * y);
          if (++idx >= len) idx = 0;
          if (k > held) rel *= dRel;
        }
      });
    }
    case 'taiko': {
      // A big low drum tuned to `f`: the skin starts 60 percent sharp and settles in 40 ms, a long body, a short slap.
      let ph = 0;
      const dAmp = Math.exp(-1 / (0.32 * rate));
      const dPitch = Math.exp(-1 / (0.04 * rate));
      const slapLen = 0.012 * rate;
      const a = 1 - Math.exp((-TAU * 900) / rate);
      let amp = n.amp;
      let sweep = 1;
      let y = 0;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          ph += (n.f * (1 + 0.6 * sweep)) / rate;
          y += a * (t.noise() * 2 - 1 - y);
          const slap = k < slapLen ? y * 0.5 * n.amp * (1 - k / slapLen) : 0;
          const env = (k < 0.002 * rate ? k / (0.002 * rate) : 1) * amp;
          out[idx] = (out[idx] as number) + env * (sinc(ph) + 0.25 * sinc(2 * ph)) + slap;
          if (++idx >= len) idx = 0;
          amp *= dAmp;
          sweep *= dPitch;
        }
      });
    }
    case 'brass': {
      // P3-046: a low brass swell: two slightly detuned voices of the first six harmonics (a soft sawtooth), the level
      // growing over `p` seconds (an ease in) and the top brightening with it, as a brass player pushing harder; a quick
      // release after the held length.
      let ph1 = 0;
      let ph2 = 0;
      const swell = Math.max(1, n.p * rate);
      const dRel = Math.exp(-1 / (0.05 * rate));
      let rel = 1;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          ph1 += c * 0.997;
          ph2 += c * 1.003;
          const u = Math.min(1, k / swell);
          const env = u * u * (3 - 2 * u) * rel * n.amp;
          const b = 0.3 + 0.45 * u;
          let x = 0;
          let w = 1;
          for (let h = 1; h <= 6; h++) {
            x += (w / h) * (sinc(h * ph1) + sinc(h * ph2));
            w *= b;
          }
          out[idx] = (out[idx] as number) + env * 0.5 * x;
          if (++idx >= len) idx = 0;
          if (k > held) rel *= dRel;
        }
      });
    }
    case 'glide': {
      // A low falling tone from `f` to `p` Hz over the held length, with two soft harmonics.
      let ph = 0;
      const att = 0.01 * rate;
      const dAmp = Math.exp(-1 / (0.7 * rate));
      const ratio = n.p / n.f;
      let amp = n.amp;
      return span(count, (from, to) => {
        for (let k = from; k < to; k++) {
          const u = Math.min(1, k / Math.max(1, held));
          ph += (n.f * Math.pow(ratio, u * u * (3 - 2 * u))) / rate;
          out[idx] = (out[idx] as number) + (k < att ? (n.amp * k) / att : amp) * (sinc(ph) + 0.35 * sinc(2 * ph) + 0.15 * sinc(3 * ph));
          if (++idx >= len) idx = 0;
          if (k >= att) amp *= dAmp;
        }
      });
    }
  }
}

/** Adds a whole note at once (stingers). */
function addNote(t: Target, n: Note): void {
  const r = startNote(t, n);
  while (r && !r.done) r.run(Infinity);
}

/**
 * Removes the DC (the mean) and scales the peak to `peak`, in three passes over the samples that can be spread over
 * slices (P2B-114: a 27 s loop is 600k samples): sum, centre and peak, scale. `run(budget)` returns the samples it did.
 */
class Finish {
  private pass = 0;
  private i = 0;
  private sum = 0;
  private mean = 0;
  private max = 0;
  constructor(
    private readonly out: Float32Array,
    private readonly peak: number,
    /** P3-046: samples of a linear fade to silence at the very end (one-shot stems), 0 for a loop. */
    private readonly fade = 0,
  ) {}

  get done(): boolean {
    return this.pass >= 3;
  }

  run(budget: number): number {
    const out = this.out;
    const end = Math.min(out.length, this.i + Math.max(1, Math.floor(budget)));
    const from = this.i;
    if (this.pass === 0) {
      let s = this.sum;
      for (let i = from; i < end; i++) s += out[i] as number;
      this.sum = s;
    } else if (this.pass === 1) {
      const mean = this.mean;
      let max = this.max;
      for (let i = from; i < end; i++) {
        const v = (out[i] as number) - mean;
        out[i] = v;
        const a = v < 0 ? -v : v;
        if (a > max) max = a;
      }
      this.max = max;
    } else if (this.pass === 2 && this.max > 0) {
      const k = this.peak / this.max;
      for (let i = from; i < end; i++) out[i] = (out[i] as number) * k;
      // A one-shot ends in silence: nothing clicks off at its last sample.
      const fadeFrom = out.length - this.fade;
      if (this.fade > 0 && end > fadeFrom) {
        for (let i = Math.max(from, fadeFrom); i < end; i++) out[i] = (out[i] as number) * ((out.length - 1 - i) / this.fade);
      }
    }
    this.i = end;
    if (this.i >= out.length) {
      this.i = 0;
      if (this.pass === 0) this.mean = this.sum / out.length;
      this.pass++;
      if (this.pass === 2 && !(this.max > 0)) this.pass = 3;
    }
    return end - from;
  }
}

/** Removes the DC (the mean) and scales the peak to `peak`; returns the samples. */
function finish(out: Float32Array, peak: number): Float32Array {
  const f = new Finish(out, peak);
  while (!f.done) f.run(Infinity);
  return out;
}

// ---- Rendering -----------------------------------------------------------------------------------------------------

/**
 * Work units per render piece in the game (P2B-114): about 0.05 ms warm (0.003 to 0.03 ms a 2048 unit piece measured in
 * node), so the music player's 2.5 ms slices end within a fraction of a millisecond of their limit.
 */
export const STEM_PIECE = 4096;

/** The seed a stem uses when none is given (stable per id). */
export const stemSeed = (id: string): number => hashId(id);

/**
 * Renders one loop of a stem in pieces: `step(budget)` does up to `budget` work units (one unit is one sample of one
 * note partial, or one sample of a finishing pass), so a long note is split across render slices (P2B-114: a full loop
 * drone took 5 to 15 ms as one piece). Any split gives the same samples. The samples are ready when `done`.
 */
export class StemJob {
  readonly samples: Float32Array;
  private readonly notes: Note[];
  private next = 0;
  private current: NoteRun | null = null;
  private readonly finisher: Finish;
  private readonly target: Target;

  constructor(
    readonly id: StemId,
    readonly seed = stemSeed(id),
    readonly rate = MUSIC_RATE,
  ) {
    const spec = STEM_SPECS[id];
    this.samples = new Float32Array(loopSamples(spec, rate));
    this.notes = stemNotes(id, seed);
    // P3-046: a one-shot stem cuts its notes at the end (no wrap onto its start) and fades its last 60 ms.
    const once = spec.oneShot === true;
    this.target = { out: this.samples, rate, wrap: !once, noise: rng(seed ^ 0x9e3779b9), ks: new Float32Array(KS_SIZE) };
    this.finisher = new Finish(this.samples, spec.peak, once ? Math.round(0.06 * rate) : 0);
  }

  get done(): boolean {
    return this.finisher.done;
  }

  /** Notes left to start (the finishing pass counts as one). */
  get remaining(): number {
    return this.finisher.done ? 0 : this.notes.length - this.next + (this.current ? 1 : 0) + 1;
  }

  /** Renders up to `budget` work units (Infinity: all of it). True when the stem is done. */
  step(budget = Infinity): boolean {
    let left = budget;
    while (left > 0 && !this.finisher.done) {
      if (this.current && !this.current.done) {
        left -= this.current.run(left);
        continue;
      }
      this.current = null;
      if (this.next < this.notes.length) {
        this.current = startNote(this.target, this.notes[this.next] as Note);
        this.next++;
        continue;
      }
      left -= this.finisher.run(left);
    }
    return this.finisher.done;
  }
}

/** One loop of a stem, rendered at once (tests; the game uses `StemJob` in slices). */
export function renderStem(id: StemId, seed = stemSeed(id), rate = MUSIC_RATE): Float32Array {
  const job = new StemJob(id, seed, rate);
  job.step();
  return job.samples;
}

/** A stinger, rendered at once (short: 0.8 to 4.5 s). */
export function renderStinger(kind: StingerKind, rate = MUSIC_RATE): Float32Array {
  const out = new Float32Array(Math.round(STINGER_SEC[kind] * rate));
  const target: Target = { out, rate, wrap: false, noise: rng(hashId(kind)), ks: new Float32Array(KS_SIZE) };
  for (const n of stingerNotes(kind)) addNote(target, n);
  // A 60 ms fade at the very end so nothing clicks off.
  const fade = Math.round(0.06 * rate);
  for (let i = 0; i < fade; i++) {
    const j = out.length - 1 - i;
    out[j] = (out[j] as number) * (i / fade);
  }
  return finish(out, STINGER_PEAK);
}

// ---- Analysis helpers (tests and the debug probe) ------------------------------------------------------------------

/** Peak of the samples in dBFS (-120 floor). */
export function peakDb(x: ArrayLike<number>): number {
  let m = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i] as number);
    if (a > m) m = a;
  }
  return m > 0 ? Math.max(-120, 20 * Math.log10(m)) : -120;
}

/** In place radix-2 FFT (re, im of a power of two length). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i] as number;
      re[i] = re[j] as number;
      re[j] = tr;
      const ti = im[i] as number;
      im[i] = im[j] as number;
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const xr = (re[b] as number) * cr - (im[b] as number) * ci;
        const xi = (re[b] as number) * ci + (im[b] as number) * cr;
        re[b] = (re[a] as number) - xr;
        im[b] = (im[a] as number) - xi;
        re[a] = (re[a] as number) + xr;
        im[a] = (im[a] as number) + xi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/**
 * The power spectrum of the samples, summed over Hann windowed frames of `size` (hop size / 2): `power[k]` at
 * `k * rate / size` Hz.
 */
export function powerSpectrum(x: ArrayLike<number>, rate: number, size = 8192): { power: Float64Array; binHz: number } {
  const power = new Float64Array(size / 2);
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const hop = size / 2;
  for (let start = 0; start + size <= x.length; start += hop) {
    for (let i = 0; i < size; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
      re[i] = (x[start + i] as number) * w;
      im[i] = 0;
    }
    fft(re, im);
    for (let k = 0; k < size / 2; k++) power[k] = (power[k] as number) + (re[k] as number) ** 2 + (im[k] as number) ** 2;
  }
  return { power, binHz: rate / size };
}

/** Share (0..1) of the energy between `lo` and `hi` Hz (DC bin left out). */
export function bandShare(x: ArrayLike<number>, rate: number, lo: number, hi: number): number {
  const { power, binHz } = powerSpectrum(x, rate);
  let all = 0;
  let band = 0;
  for (let k = 1; k < power.length; k++) {
    const p = power[k] as number;
    all += p;
    const f = k * binHz;
    if (f >= lo && f < hi) band += p;
  }
  return all > 0 ? band / all : 0;
}

/** Energy per pitch class (0 = C ... 2 = D ... 11 = B) between 50 Hz and 5 kHz. */
export function chroma(x: ArrayLike<number>, rate: number): number[] {
  const { power, binHz } = powerSpectrum(x, rate);
  const out = new Array<number>(12).fill(0);
  for (let k = 1; k < power.length; k++) {
    const f = k * binHz;
    if (f < 50 || f > 5000) continue;
    const pc = (((Math.round(12 * Math.log2(f / 440) + 69) % 12) + 12) % 12) as number;
    out[pc] = (out[pc] as number) + (power[k] as number);
  }
  return out;
}

/** The pitch class with the most energy. */
export function dominantPitchClass(x: ArrayLike<number>, rate: number): number {
  const c = chroma(x, rate);
  let best = 0;
  for (let i = 1; i < 12; i++) if ((c[i] as number) > (c[best] as number)) best = i;
  return best;
}

// ---- Web Audio -----------------------------------------------------------------------------------------------------

/** Samples as a mono AudioBuffer of a context. */
export function toBuffer(ctx: BaseAudioContext, data: Float32Array, rate = MUSIC_RATE): AudioBuffer {
  const b = ctx.createBuffer(1, data.length, rate);
  b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  return b;
}
