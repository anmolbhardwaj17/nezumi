import { hashId } from './blip';

/**
 * P6-001: procedural character chatter (pure). A line with no voice file is "spoken" as short squeak syllables under its
 * subtitle: one syllable per 2 or 3 letters, in the speaker's own pitch, pace and timbre, nudged by the line's emotion. The
 * plan follows the text (a syllable's vowel comes from its letters, a question lifts at the end, a comma takes a breath)
 * and a hash of the line picks the small variations, so a line sounds the same every time. `planChatter` makes the
 * timeline, `renderChatter` the samples. `AudioBus.speak` plays it only when the line has no delivered voice file.
 */

/** Samples a second of a rendered line (mono). */
export const CHATTER_RATE = 22050;

/** Seconds a line's chatter must end before its subtitle does. */
export const CHATTER_MARGIN_SEC = 0.1;

export type ChatterTimbre = 'squeak' | 'rasp' | 'murmur' | 'caw' | 'mew';

/** One character's voice. */
export interface ChatterVoice {
  /** Base pitch, Hz. */
  pitch: number;
  /** Seconds from one syllable's start to the next. */
  slot: number;
  /** The sounded part of a slot, 0..1: low is clipped speech, 1 runs together. */
  fill: number;
  /** Letters a syllable covers. */
  letters: number;
  /** Semitones the pitch wanders inside a phrase. */
  range: number;
  timbre: ChatterTimbre;
  /** Roughness 0..1: a fast flutter and some noise in the tone. */
  rasp: number;
  /** Scales the vowel formants: under 1 is darker, over 1 is smaller and brighter. */
  bright: number;
}

const rat = (pitch: number, slot: number, fill: number, letters: number, range: number, rasp = 0, bright = 1): ChatterVoice => ({ pitch, slot, fill, letters, range, timbre: rasp > 0.3 ? 'rasp' : 'squeak', rasp, bright });
const human = (pitch: number, slot = 0.19): ChatterVoice => ({ pitch, slot, fill: 1, letters: 3, range: 2.5, timbre: 'murmur', rasp: 0, bright: 0.55 });
const crow = (pitch: number, slot: number): ChatterVoice => ({ pitch, slot, fill: 0.72, letters: 3, range: 3, timbre: 'caw', rasp: 0.5, bright: 0.9 });
const cat = (pitch: number, slot: number): ChatterVoice => ({ pitch, slot, fill: 0.88, letters: 3, range: 4, timbre: 'mew', rasp: 0.05, bright: 0.85 });

const DOBU = rat(330, 0.18, 0.72, 2.8, 3, 0.4, 0.85);

/**
 * Every speaker in the dialogue files. Tetsu low and slow, Ginko clipped, Miso raspy, Denki fast and high, Kobu squeaky,
 * Gonzo deep. Humans are a muffled low murmur: a rat hears the words of the big ones as a rumble through a wall.
 */
const VOICES: Record<string, ChatterVoice> = {
  haru: rat(480, 0.16, 0.72, 2.5, 3.5, 0, 1.1),
  tetsu: rat(270, 0.245, 0.8, 3, 2, 0.16, 0.78),
  young_tetsu: rat(370, 0.19, 0.76, 2.8, 3, 0, 0.95),
  ginko: rat(570, 0.17, 0.46, 2.5, 1.8, 0, 1.15),
  miso: rat(410, 0.185, 0.78, 2.6, 4, 0.72, 0.95),
  denki: rat(920, 0.1, 0.66, 2.3, 5, 0, 1.35),
  kobu: rat(1180, 0.14, 0.72, 2.4, 6, 0, 1.3),
  pup: rat(1420, 0.14, 0.7, 2.4, 6, 0, 1.4),
  gonzo: rat(165, 0.25, 0.86, 3, 2, 0.42, 0.62),
  dobu_grunt: DOBU,
  dobu_sentry: rat(350, 0.17, 0.66, 2.8, 2.5, 0.34, 0.9),
  dobu_swimmer: rat(380, 0.17, 0.72, 2.8, 3, 0.34, 0.92),
  dobu_thief: rat(520, 0.13, 0.64, 2.4, 4, 0.34, 1.05),
  dobu_lieutenant: rat(250, 0.21, 0.76, 2.9, 2.5, 0.4, 0.75),
  dobu_envoy: rat(300, 0.2, 0.74, 2.9, 2.5, 0.34, 0.8),
  karasu: crow(310, 0.25),
  crow: crow(430, 0.2),
  shiro: cat(230, 0.3),
  white_cat: cat(230, 0.3),
  market_cat: cat(320, 0.26),
  kit_shiro: cat(640, 0.2),
  mori: human(112, 0.21),
  dock_worker: human(100),
  yakuza_guard: human(92),
  officer: human(118),
  officer_foot: human(124),
  officer_bike: human(110),
  officer_sleepy: human(104, 0.22),
  officer_shift: human(114),
  exterminator: human(105),
  kujo_staff: human(136),
  staff: human(150),
  clerk: human(170),
  shopkeeper: human(158),
  sweeper: human(128, 0.21),
  drunk: human(96, 0.23),
  commuter: human(140),
  pedestrian: human(165),
  jogger: human(145, 0.16),
  yakitori_master: human(102),
  attendant: human(178),
  bather: human(116, 0.22),
  priest: human(98, 0.22),
  bagman: human(108),
  old_cook: human(120, 0.22),
  night_cook: human(112),
  izakaya_cook: human(106),
  maintenance_worker: human(118),
  market_worker: human(132),
  shrine_helper: human(182),
  technician: human(138),
  dogcatcher: human(101),
  crowd: human(130, 0.15),
};

/** A voice for a speaker the table does not list yet: a hash sets the pitch, so two new speakers differ. */
function fallbackVoice(speaker: string): ChatterVoice {
  const h = hashId(speaker);
  return speaker.startsWith('dobu_') ? { ...DOBU, pitch: 300 + (h % 120) } : human(100 + (h % 70));
}

export const chatterVoice = (speaker: string): ChatterVoice => VOICES[speaker] ?? fallbackVoice(speaker);

/** Whether the table names this speaker (the data test keeps the table complete). */
export const hasChatterVoice = (speaker: string): boolean => speaker in VOICES;

/** What an emotion changes. */
export interface ChatterNudge {
  /** Semitones. */
  pitch: number;
  /** Pace: over 1 is faster. */
  speed: number;
  gain: number;
  /** Scales the voice's pitch wander. */
  range: number;
  /** Air in the tone, 0..1 (a whisper). */
  breath: number;
}

const NEUTRAL: ChatterNudge = { pitch: 0, speed: 1, gain: 1, range: 1, breath: 0 };

const nudge = (pitch: number, speed: number, gain: number, range: number, breath = 0): ChatterNudge => ({ pitch, speed, gain, range, breath });

const EMOTION_GROUPS: ReadonlyArray<[ChatterNudge, readonly string[]]> = [
  [nudge(3, 1.12, 1.25, 1.3), ['shouting', 'shout', 'angry', 'alarmed', 'urgent', 'surprised']],
  [nudge(1.5, 1.08, 1.05, 1.25), ['excited', 'delighted', 'happy', 'cheerful', 'merry', 'cocky', 'cheeky', 'amused', 'hopeful', 'proud', 'awed', 'fond']],
  [nudge(2, 1.15, 0.9, 1.1), ['scared', 'panicked', 'panic', 'nervous', 'worried', 'strained', 'pained']],
  [nudge(1, 1.05, 1.1, 1.1), ['scolding', 'mocking', 'grumpy', 'determined', 'annoyed', 'disgusted']],
  [nudge(-1, 0.92, 0.6, 0.7, 0.72), ['whisper', 'quiet']],
  [nudge(-0.5, 1, 0.85, 0.8), ['tense', 'wary', 'suspicious', 'sly', 'focused', 'alert', 'uneasy']],
  [nudge(-2, 0.85, 0.8, 0.6), ['somber', 'sad', 'tired', 'sleepy', 'groggy', 'solemn', 'grave', 'grim', 'dazed', 'dreamy', 'shaken', 'wistful', 'reverent']],
  [nudge(-0.5, 0.97, 0.95, 0.55), ['dry', 'bored', 'cold', 'professional', 'calm', 'smug', 'wry', 'steady', 'rueful']],
  [nudge(-0.3, 0.93, 0.95, 0.9), ['warm', 'tender', 'earnest', 'thoughtful', 'relieved', 'sheepish']],
  [nudge(0.7, 0.95, 0.95, 1.2), ['puzzled', 'curious', 'confused', 'thinking']],
  [nudge(-1, 0.8, 1, 1.4), ['drunk']],
];

const EMOTIONS = new Map<string, ChatterNudge>(EMOTION_GROUPS.flatMap(([n, names]) => names.map((name) => [name, n] as const)));

/** The nudge of a line's emotion (neutral for none, or a word the table does not know). */
export const chatterNudge = (emotion: string | undefined): ChatterNudge => (emotion ? (EMOTIONS.get(emotion) ?? NEUTRAL) : NEUTRAL);

/** Whether the table names this emotion (the data test keeps the table complete). */
export const hasChatterNudge = (emotion: string): boolean => EMOTIONS.has(emotion);

export interface ChatterLine {
  speaker: string;
  text: string;
  emotion?: string | undefined;
  /** How long the subtitle stays up: the chatter ends before it. */
  seconds: number;
  /** Line id, the seed of the small variations (default: the text). */
  key?: string | undefined;
}

export interface ChatterSyllable {
  /** Start, seconds into the line. */
  t: number;
  /** Seconds. */
  dur: number;
  /** Start pitch, Hz. */
  f0: number;
  /** Pitch change over the syllable, semitones. */
  glide: number;
  gain: number;
  /** Vowel index into `VOWEL_FORMANTS`. */
  vowel: number;
  /** Strength of the consonant tick at the start, 0..1. */
  tick: number;
}

export interface ChatterPlan {
  speaker: string;
  voice: ChatterVoice;
  nudge: ChatterNudge;
  syllables: ChatterSyllable[];
  /** Seconds to the end of the last syllable (0: nothing to say). */
  end: number;
  /** Sounded pitch of the line: the voice's pitch with the emotion's nudge. */
  pitch: number;
  /** Seed of the render's noise. */
  seed: number;
}

/** How many times a line may be sped up to fit its subtitle before syllables are dropped from the end. */
const FIT_FLOOR = 0.72;

const VOWELS = 'aeiou';

/** F1 and F2 in Hz of a, e, i, o, u, for a voice with `bright` 1. */
const VOWEL_FORMANTS: ReadonlyArray<readonly [number, number]> = [
  [850, 1450],
  [560, 1900],
  [340, 2400],
  [520, 1050],
  [360, 900],
];

const semis = (n: number): number => Math.pow(2, n / 12);

/** Wide characters (kana, kanji) are read as a whole syllable or so each. */
const wide = (ch: string): boolean => (ch.codePointAt(0) ?? 0) >= 0x2e80;

const TOKEN = /[\p{L}\p{N}'’-]+|[.,;:!?…。、！？]+/gu;

/** A hash in 0..1 of a seed and two small numbers. */
const hash01 = (seed: number, a: number, b: number): number => {
  let h = Math.imul(seed ^ Math.imul(a + 1, 0x9e3779b1), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13) ^ Math.imul(b + 1, 0xc2b2ae35), 0x27d4eb2f);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
};

interface Token {
  word: string;
  /** Punctuation after the word. */
  after: string;
}

function tokens(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN)) {
    const s = m[0];
    if (/^[.,;:!?…。、！？]+$/u.test(s)) {
      const last = out[out.length - 1];
      if (last) last.after += s;
    } else {
      out.push({ word: s, after: '' });
    }
  }
  return out;
}

/** The vowel of a piece of a word; letters with none (kana, a bare consonant) hash to one. */
function vowelOf(part: string, seed: number, i: number): number {
  for (const ch of part.toLowerCase()) {
    const v = VOWELS.indexOf(ch);
    if (v >= 0) return v;
  }
  return Math.floor(hash01(seed, i, 7) * VOWELS.length);
}

/** Makes a line's timeline. The last syllable always ends at least `CHATTER_MARGIN_SEC` before the subtitle does. */
export function planChatter(line: ChatterLine): ChatterPlan {
  const voice = chatterVoice(line.speaker);
  const n = chatterNudge(line.emotion);
  const seed = hashId(`${line.key ?? line.text}|${line.speaker}`);
  const pitch = voice.pitch * semis(n.pitch);
  const slot = voice.slot / n.speed;
  const out: ChatterSyllable[] = [];
  const toks = tokens(line.text);
  let t = 0;
  let wander = 0;
  let phrase = 0;
  for (let w = 0; w < toks.length; w++) {
    const { word, after } = toks[w] as Token;
    const chars = [...word.replace(/['’-]/g, '')];
    if (chars.length === 0) continue;
    const weight = chars.reduce((a, ch) => a + (wide(ch) ? 2.5 : 1), 0);
    const count = Math.max(1, Math.round(weight / voice.letters));
    const loud = word.length > 1 && word === word.toUpperCase() && /\p{Lu}/u.test(word);
    for (let i = 0; i < count; i++) {
      const id = out.length;
      const part = chars.slice(Math.floor((i * chars.length) / count), Math.floor(((i + 1) * chars.length) / count)).join('');
      const lastHere = i === count - 1;
      // The pitch walks a little from syllable to syllable and sinks across a phrase.
      wander = 0.55 * wander + 0.45 * (hash01(seed, id, 1) - 0.5) * 2 * voice.range * n.range;
      let semitones = wander - Math.min(2, phrase * 0.22) + (loud ? 1.5 : 0);
      let glide = (hash01(seed, id, 2) - 0.5) * 2;
      let gain = (i === 0 ? 1 : 0.84) * (0.92 + 0.16 * hash01(seed, id, 3)) * (loud ? 1.2 : 1);
      if (lastHere && /[?？]/u.test(after)) {
        semitones += 2;
        glide = 4;
      } else if (lastHere && /[!！]/u.test(after)) {
        semitones += 1.5;
        gain *= 1.15;
      } else if (lastHere && /[.。…]/u.test(after)) {
        semitones -= 1;
        glide = -2.5;
      }
      out.push({
        t,
        dur: Math.max(0.045, slot * voice.fill),
        f0: pitch * semis(semitones),
        glide,
        gain,
        vowel: vowelOf(part, seed, id),
        tick: hash01(seed, id, 4) < 0.7 ? 0.5 + 0.5 * hash01(seed, id, 5) : 0,
      });
      t += slot * (0.9 + 0.2 * hash01(seed, id, 6));
      phrase++;
    }
    t += slot * 0.28; // between words
    if (/[,;:、]/u.test(after)) t += 0.13 / n.speed;
    if (/[.!?…。！？]/u.test(after)) {
      t += 0.2 / n.speed;
      phrase = 0;
    }
  }
  return { speaker: line.speaker, voice, nudge: n, ...fit(out, line.seconds), pitch, seed };
}

/** Fits syllables inside the subtitle: faster down to `FIT_FLOOR`, then the ones past the end are dropped. */
function fit(syllables: ChatterSyllable[], seconds: number): { syllables: ChatterSyllable[]; end: number } {
  const budget = Math.max(0.2, seconds - CHATTER_MARGIN_SEC);
  const last = syllables[syllables.length - 1];
  if (!last) return { syllables, end: 0 };
  const raw = last.t + last.dur;
  const k = raw > budget ? Math.max(FIT_FLOOR, budget / raw) : 1;
  const kept = syllables.map((s) => ({ ...s, t: s.t * k, dur: s.dur * k })).filter((s) => s.t + s.dur <= budget);
  const tail = kept[kept.length - 1];
  return { syllables: kept, end: tail ? tail.t + tail.dur : 0 };
}

/** Samples a plan needs (a short tail so nothing is cut). */
export const chatterLength = (plan: ChatterPlan, rate = CHATTER_RATE): number => Math.ceil((plan.end + 0.03) * rate);

const TABLE_SIZE = 1024;

/** Harmonic levels of a timbre's source tone. A squeak is nearly a whistle; a caw is all buzz. */
const HARMONICS: Record<ChatterTimbre, readonly number[]> = {
  squeak: [1, 0.3, 0.12, 0.04],
  rasp: [1, 0.6, 0.45, 0.3, 0.2, 0.12],
  // Weak fundamental: small speakers cannot play 100 Hz, so the murmur lives in the harmonics at 200 to 500 Hz.
  murmur: [0.5, 0.9, 1, 0.8, 0.55, 0.32, 0.16],
  caw: [1, 0.9, 0.8, 0.7, 0.55, 0.45, 0.35, 0.25],
  mew: [1, 0.5, 0.25, 0.12],
};

/** How each timbre is shaped: onset chirp (a squeak starts sharp and falls in), attack and release in seconds, muffling low pass. */
const SHAPES: Record<ChatterTimbre, { chirp: number; attack: number; release: number; lowpass: number; formant: number }> = {
  squeak: { chirp: 0.16, attack: 0.005, release: 0.022, lowpass: 0, formant: 0.5 },
  rasp: { chirp: 0.08, attack: 0.008, release: 0.03, lowpass: 0, formant: 0.8 },
  murmur: { chirp: 0, attack: 0.03, release: 0.05, lowpass: 820, formant: 0.5 },
  caw: { chirp: -0.1, attack: 0.012, release: 0.04, lowpass: 0, formant: 1 },
  mew: { chirp: -0.12, attack: 0.03, release: 0.07, lowpass: 0, formant: 0.8 },
};

const tables = new Map<ChatterTimbre, Float32Array>();

function tableOf(timbre: ChatterTimbre): Float32Array {
  const hit = tables.get(timbre);
  if (hit) return hit;
  const t = new Float32Array(TABLE_SIZE + 1);
  const hs = HARMONICS[timbre];
  let peak = 0;
  for (let i = 0; i < TABLE_SIZE; i++) {
    let v = 0;
    for (let h = 0; h < hs.length; h++) v += (hs[h] as number) * Math.sin(((h + 1) * i * Math.PI * 2) / TABLE_SIZE);
    t[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  for (let i = 0; i < TABLE_SIZE; i++) t[i] = (t[i] as number) / peak;
  t[TABLE_SIZE] = t[0] as number;
  tables.set(timbre, t);
  return t;
}

let sines: Float32Array | null = null;

function sineTable(): Float32Array {
  if (sines) return sines;
  sines = new Float32Array(TABLE_SIZE);
  for (let i = 0; i < TABLE_SIZE; i++) sines[i] = Math.sin((i * Math.PI * 2) / TABLE_SIZE);
  return sines;
}

/** A band pass of constant peak gain 1: the five coefficients of one vowel formant. */
function band(freq: number, q: number, rate: number): { b0: number; a1: number; a2: number } {
  const w = (2 * Math.PI * Math.min(freq, rate * 0.45)) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const a0 = 1 + alpha;
  return { b0: alpha / a0, a1: (-2 * Math.cos(w)) / a0, a2: (1 - alpha) / a0 };
}

/** The level a rendered line peaks at, before the emotion's gain and the Chatter and master volumes. */
export const CHATTER_PEAK = 0.42;

/** Writes the plan's samples into `out` (zeroed, `chatterLength` long, or the line is cut there). */
export function renderChatter(plan: ChatterPlan, out: Float32Array, rate = CHATTER_RATE): void {
  const { voice } = plan;
  const table = tableOf(voice.timbre);
  const shape = SHAPES[voice.timbre];
  const breath = Math.max(plan.nudge.breath, voice.rasp * 0.25);
  const lpA = shape.lowpass > 0 ? 1 - Math.exp((-2 * Math.PI * shape.lowpass) / rate) : 0;
  const flutter = ((48 + 30 * voice.rasp) * TABLE_SIZE) / rate;
  const sine = sineTable();
  let rng = (plan.seed | 1) >>> 0;
  for (const s of plan.syllables) {
    const start = Math.round(s.t * rate);
    const len = Math.min(Math.round(s.dur * rate), out.length - start);
    if (len <= 0) continue;
    const attack = Math.min(Math.max(1, Math.round(shape.attack * rate)), Math.floor(len / 2));
    const release = Math.min(Math.max(1, Math.round(shape.release * rate)), len - attack);
    const form = VOWEL_FORMANTS[s.vowel] as readonly [number, number];
    const f1 = band(form[0] * voice.bright, 6, rate);
    const f2 = band(form[1] * voice.bright, 8, rate);
    const glide = Math.pow(2, s.glide / 12 / len);
    const chirpFall = Math.exp(-1 / (0.016 * rate));
    const tickLen = Math.round(0.007 * rate);
    let inc = (s.f0 * TABLE_SIZE) / rate;
    let chirp = shape.chirp;
    let ph = 0;
    let flutPh = 0;
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    let z1 = 0;
    let z2 = 0;
    let lp1 = 0;
    let lp2 = 0;
    for (let i = 0; i < len; i++) {
      const pos = ph | 0;
      const a = table[pos] as number;
      let src = a + ((table[pos + 1] as number) - a) * (ph - pos);
      ph += inc * (1 + chirp);
      if (ph >= TABLE_SIZE) ph -= TABLE_SIZE * Math.floor(ph / TABLE_SIZE);
      inc *= glide;
      chirp *= chirpFall;
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      const noise = (rng >>> 0) / 2147483648 - 1;
      if (voice.rasp > 0) {
        // Vocal fry: the tone breaks up at a low rate, unevenly.
        flutPh += flutter * (1 + 0.5 * noise);
        const flut = flutPh | 0;
        src *= 1 - voice.rasp * (0.5 + 0.5 * (sine[flut & (TABLE_SIZE - 1)] as number));
      }
      let x = src * (1 - breath) + noise * breath * 0.7;
      if (i < tickLen) x += noise * s.tick * 0.9 * (1 - i / tickLen);
      const o1 = f1.b0 * (x - x2) - f1.a1 * y1 - f1.a2 * y2;
      const o2 = f2.b0 * (x - x2) - f2.a1 * z1 - f2.a2 * z2;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = o1;
      z2 = z1;
      z1 = o2;
      let v = x * (1 - shape.formant) + (o1 + o2 * 0.7) * shape.formant * 2;
      if (lpA > 0) {
        lp1 += lpA * (v - lp1);
        lp2 += lpA * (lp1 - lp2);
        v = lp2;
      }
      const env = i < attack ? i / attack : i >= len - release ? (len - 1 - i) / release : 1;
      out[start + i] = (out[start + i] as number) + v * env * env * s.gain;
    }
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i] as number));
  if (peak <= 0) return;
  const k = (CHATTER_PEAK * plan.nudge.gain) / peak;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] as number) * k;
}

/**
 * Renders a little of every timbre, so the first line of a session is not the one the JIT compiles (cold 8 to 12 ms, warm
 * 1 to 2 ms for a full 9 s line). The bus calls it in an idle moment after the first user gesture.
 */
export function warmChatter(): void {
  const out = new Float32Array(CHATTER_RATE);
  for (const speaker of ['haru', 'miso', 'mori', 'karasu', 'shiro']) {
    const plan = planChatter({ speaker, text: 'Warm up the little voice, then keep to the wall.', seconds: 3 });
    for (let i = 0; i < 4; i++) renderChatter(plan, out);
  }
}
