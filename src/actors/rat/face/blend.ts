import { emptyChannels, FACE_CHANNELS, FACE_PRESETS, resolvePreset, type FaceChannels, type FacePreset } from './presets';

/**
 * Preset blending (P2-073): a weight per preset that always sums to 1. `set(preset)` (or `setMix` for a weighted target)
 * moves the weights toward the target with an exponential ease that is 90% there in `BLEND.time` (0.2 s); every step is
 * a convex mix of two distributions, so the weights keep summing to 1. Pure.
 */
export const BLEND = { time: 0.2 } as const;
const TAU = BLEND.time / Math.LN10;

export class FaceBlend {
  readonly weights: Record<FacePreset, number>;
  private readonly target: Record<FacePreset, number>;
  private readonly out = emptyChannels();

  constructor(
    readonly variant: string,
    start: FacePreset = 'neutral',
  ) {
    this.weights = {} as Record<FacePreset, number>;
    this.target = {} as Record<FacePreset, number>;
    for (const p of FACE_PRESETS) {
      this.weights[p] = p === start ? 1 : 0;
      this.target[p] = p === start ? 1 : 0;
    }
  }

  /** Blend toward one preset (`snap` jumps there at once). */
  set(preset: FacePreset, snap = false): void {
    for (const p of FACE_PRESETS) this.target[p] = p === preset ? 1 : 0;
    if (snap) this.snap();
  }

  /** Blend toward a weighted mix (weights are normalized; an empty or zero mix means neutral). */
  setMix(mix: Partial<Record<FacePreset, number>>, snap = false): void {
    let sum = 0;
    for (const p of FACE_PRESETS) sum += Math.max(0, mix[p] ?? 0);
    for (const p of FACE_PRESETS) this.target[p] = sum > 1e-9 ? Math.max(0, mix[p] ?? 0) / sum : p === 'neutral' ? 1 : 0;
    if (snap) this.snap();
  }

  snap(): void {
    for (const p of FACE_PRESETS) this.weights[p] = this.target[p];
  }

  /** The preset with the largest target weight. */
  get current(): FacePreset {
    let best: FacePreset = 'neutral';
    for (const p of FACE_PRESETS) if (this.target[p] > this.target[best]) best = p;
    return best;
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-Math.max(0, dt) / TAU);
    for (const p of FACE_PRESETS) this.weights[p] += (this.target[p] - this.weights[p]) * k;
  }

  /** Sum of the weights (1 up to rounding). */
  sum(): number {
    let s = 0;
    for (const p of FACE_PRESETS) s += this.weights[p];
    return s;
  }

  /** The blended channels (a shared object, valid until the next call). */
  channels(): FaceChannels {
    for (const c of FACE_CHANNELS) this.out[c] = 0;
    for (const p of FACE_PRESETS) {
      const w = this.weights[p];
      if (w < 1e-6) continue;
      const ch = resolvePreset(this.variant, p);
      for (const c of FACE_CHANNELS) this.out[c] += ch[c] * w;
    }
    return this.out as FaceChannels;
  }
}
