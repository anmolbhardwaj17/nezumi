/**
 * Placeholder sound design (pure). A missing sfx file plays a short, soft synthesized blip whose pitch comes from a
 * hash of the id, so each sound is recognisable and stable between runs, never harsh.
 */

export interface BlipParams {
  /** Hz. */
  freq: number;
  /** Seconds. */
  duration: number;
  wave: OscillatorType;
  /** Peak gain before the channel and event gain, kept low on purpose. */
  gain: number;
  /** Pitch glide over the blip, in semitones (negative falls). */
  glide: number;
}

const WAVES: OscillatorType[] = ['sine', 'triangle', 'sine', 'triangle'];

export function hashId(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function blipFor(id: string): BlipParams {
  const h = hashId(id);
  // A pentatonic ladder keeps blips musical when several play together.
  const steps = [0, 2, 4, 7, 9, 12, 14, 16];
  const step = steps[h % steps.length] ?? 0;
  const loud = id.includes('step') ? 0.012 : 0.045;
  return {
    freq: 262 * Math.pow(2, step / 12),
    duration: id.includes('step') ? 0.035 : 0.06 + ((h >>> 8) % 6) * 0.012,
    wave: WAVES[(h >>> 4) % WAVES.length] ?? 'sine',
    gain: loud,
    glide: id.includes('snap') || id.includes('drop') ? -5 : 2,
  };
}

/** Reading speed for subtitles with no voice file: about 14 characters a second, never shorter than 1.6 s or longer than 9 s. */
export function estimateSpeechSeconds(text: string): number {
  const chars = text.trim().length;
  return Math.min(9, Math.max(1.6, 0.8 + chars / 14));
}
