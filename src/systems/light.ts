import type { Vec3Tuple } from '../core/events';
import type { ResolvedLook } from '../render/look';

/**
 * Light sampling for stealth (pure). `lightLevel` answers "how lit is this spot" as 0..1 from a region's point and spot
 * lights (intensity, distance cutoff, decay, spot cone and penumbra) plus an ambient term from the resolved look. The
 * strongest lights get one shadow ray each through an injected `occluded` function (PhysicsWorld.raycastWorld in the game).
 *
 * What counts: real light sources only. The readability fill and rim lights that follow the rat are a render aid and are
 * never registered. A region (or a later flashlight) adds a source through `LightRegistry.add`.
 */
export interface LightSource {
  kind: 'point' | 'spot';
  /** World position. */
  pos: Vec3Tuple;
  /** Candela, three.js units. Read live (a getter), so flicker and time of day scaling are seen. 0 when switched off. */
  readonly intensity: number;
  /** Cutoff distance in meters; 0 means no cutoff. */
  distance: number;
  decay: number;
  /** Spot only: unit direction the cone points along, half angle (rad) and penumbra 0..1 (three.js meaning). */
  dir?: Vec3Tuple;
  angle?: number;
  penumbra?: number;
  /** Debug name. */
  id?: string;
}

/** Shadow rays per sample: only the strongest lights are checked, the rest count as unblocked (cheap and good enough). */
export const MAX_SHADOW_RAYS = 4;
/** Rays stop this short of the sample point so the floor under the rat never blocks them (m). */
export const RAY_MARGIN = 0.04;
/** Sample point height above the feet: the rat's centre (m). */
export const SAMPLE_HEIGHT = 0.05;
/**
 * Soft knee: summed illuminance E (candela over meters^decay) maps to `1 - exp(-E / LIGHT_KNEE)`. About 0.69 of the knee
 * is half way, so a candle at 0.3 m (E about 11) is lit and a candle 2 m away (E about 0.6) barely lifts the ambient.
 */
export const LIGHT_KNEE = 12;

/** Illuminance a source gives a point, ignoring occluders (three.js falloff: inverse power with a smooth cutoff window, spot cone). */
export function contribution(src: LightSource, p: Vec3Tuple): number {
  const i = src.intensity;
  if (i <= 0) return 0;
  const dx = p[0] - src.pos[0];
  const dy = p[1] - src.pos[1];
  const dz = p[2] - src.pos[2];
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 0.05) return i / Math.pow(0.05, src.decay);
  let k = i / Math.pow(d, src.decay);
  if (src.distance > 0) {
    const r = d / src.distance;
    if (r >= 1) return 0;
    const w = 1 - r * r * r * r;
    k *= w * w;
  }
  if (src.kind === 'spot' && src.dir && src.angle !== undefined) {
    const cos = (dx * src.dir[0] + dy * src.dir[1] + dz * src.dir[2]) / d;
    const outer = Math.cos(src.angle);
    const inner = Math.cos(src.angle * (1 - (src.penumbra ?? 0)));
    k *= smoothstep(outer, inner, cos);
  }
  return k;
}

function smoothstep(e0: number, e1: number, x: number): number {
  if (e1 <= e0) return x >= e0 ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const scratchC = new Float64Array(64);
const scratchI = new Int32Array(64);

/**
 * How lit `pos` (feet) is, 0..1. `ambient` is the floor (see `ambientFromLook`). `occluded(from, to)` is true when something
 * solid lies between the two points; it is called at most `MAX_SHADOW_RAYS` times, light to sample point.
 */
export function lightLevel(
  pos: Vec3Tuple,
  sources: readonly LightSource[],
  ambient: number,
  occluded: (from: Vec3Tuple, to: Vec3Tuple) => boolean,
): number {
  const p: Vec3Tuple = [pos[0], pos[1] + SAMPLE_HEIGHT, pos[2]];
  const n = Math.min(sources.length, scratchC.length);
  let total = 0;
  // Unoccluded contribution per source; remember which are strong enough to matter.
  let count = 0;
  for (let i = 0; i < n; i++) {
    const c = contribution(sources[i] as LightSource, p);
    if (c <= 1e-4) continue;
    scratchC[count] = c;
    scratchI[count] = i;
    total += c;
    count++;
  }
  // The strongest MAX_SHADOW_RAYS get a ray (partial selection sort keeps this allocation free).
  const rays = Math.min(MAX_SHADOW_RAYS, count);
  for (let r = 0; r < rays; r++) {
    let best = r;
    for (let j = r + 1; j < count; j++) if ((scratchC[j] as number) > (scratchC[best] as number)) best = j;
    if (best !== r) {
      const c = scratchC[r] as number;
      scratchC[r] = scratchC[best] as number;
      scratchC[best] = c;
      const ix = scratchI[r] as number;
      scratchI[r] = scratchI[best] as number;
      scratchI[best] = ix;
    }
    const src = sources[scratchI[r] as number] as LightSource;
    // Stop a hair short of the sample point; a source very close to it (touching) is never blocked.
    const dx = p[0] - src.pos[0];
    const dy = p[1] - src.pos[1];
    const dz = p[2] - src.pos[2];
    if (dx * dx + dy * dy + dz * dz > (RAY_MARGIN * 2) ** 2 && occluded(src.pos, p)) total -= scratchC[r] as number;
  }
  const lit = 1 - Math.exp(-Math.max(0, total) / LIGHT_KNEE);
  const a = Math.min(1, Math.max(0, ambient));
  return Math.min(1, a + (1 - a) * lit);
}

const luma = (hex: number): number => {
  const r = ((hex >> 16) & 255) / 255;
  const g = ((hex >> 8) & 255) / 255;
  const b = (hex & 255) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * The always-there light of the look: sky (hemisphere) and a little of the key (moon or sun, not ray traced). Night is
 * low (under 0.2), day is high (over 0.6). Pass the look the renderer really uses (`RenderSystem.look`), which is already
 * lifted for windowless interiors by `indoorLook`. Never includes the readability fill and rim.
 */
export function ambientFromLook(look: ResolvedLook): number {
  const l = look.lighting;
  const v = 0.3 * luma(l.hemiSky) * l.hemiIntensity + 0.05 * luma(l.keyColor) * l.keyIntensity;
  return Math.min(0.95, Math.max(0, v));
}

/**
 * P4-020: sky shade for an open air region (`BuiltRegion.skyShade`, the rooftops). The ambient term is the sky's light; by
 * day it is almost all of the gem (0.8 on an open roof), so a rat under a canopy, an outdoor unit or a tank stand must read
 * darker than one in the open. The ambient at a point is scaled by how much of the sky it sees: `floor + (1 - floor) x
 * openness`, openness the cosine weighted share of `SKY_RAYS` that leave the point without hitting a solid within `reach`.
 * Opt in per region (it changes nothing elsewhere). The key light's direction is never read (a look layer may slant it).
 */
export interface SkyShade {
  /** What a fully covered spot keeps of the ambient (0..1). */
  floor: number;
  /** How far a sky ray looks for cover (m). */
  reach: number;
  /**
   * Collider tags the sky shows through (open railings, posts and wires drawn as bars but kept solid for the rat, such as
   * the catwalk's rail): a ray that hits one goes on past it.
   */
  through?: readonly string[];
}

/** Fixed upward directions (unit) and weights summing to 1: the zenith, a ring at 60 and one at 30 degrees (cosine weighted). */
export const SKY_RAYS: ReadonlyArray<{ dir: Vec3Tuple; w: number }> = (() => {
  const out: Array<{ dir: Vec3Tuple; w: number }> = [{ dir: [0, 1, 0], w: 1 }];
  for (const [elDeg, n, offset] of [[60, 6, 0], [30, 8, 0.5]] as const) {
    const el = (elDeg * Math.PI) / 180;
    for (let i = 0; i < n; i++) {
      const az = ((i + offset) / n) * Math.PI * 2;
      // Cosine weighting: a ray's share of the sky's light goes with the sine of its elevation; a ring shares its band.
      out.push({ dir: [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)], w: (Math.sin(el) * (elDeg === 60 ? 3.2 : 2.6)) / n });
    }
  }
  const sum = out.reduce((s, r) => s + r.w, 0);
  return out.map((r) => ({ dir: r.dir, w: r.w / sum }));
})();

/** The share of the sky a point sees (0 covered to 1 open). `hit(from, dir, dist)` is true when a solid lies within `dist`. */
export function skyOpenness(p: Vec3Tuple, reach: number, hit: (from: Vec3Tuple, dir: Vec3Tuple, dist: number) => boolean): number {
  let open = 0;
  for (const r of SKY_RAYS) if (!hit(p, r.dir, reach)) open += r.w;
  return Math.min(1, Math.max(0, open));
}

/** The ambient a point keeps under `shade` for a sky openness (pure). */
export function shadedAmbient(ambient: number, openness: number, shade: SkyShade): number {
  const f = Math.min(1, Math.max(0, shade.floor));
  return ambient * (f + (1 - f) * Math.min(1, Math.max(0, openness)));
}

/** Sources of the current region. Regions and later systems (flashlights) add and remove their own. */
export class LightRegistry {
  private readonly list: LightSource[] = [];

  add(src: LightSource): () => void {
    this.list.push(src);
    return () => this.remove(src);
  }

  remove(src: LightSource): void {
    const i = this.list.indexOf(src);
    if (i >= 0) this.list.splice(i, 1);
  }

  clear(): void {
    this.list.length = 0;
  }

  get sources(): readonly LightSource[] {
    return this.list;
  }
}

/** The player's light: sampled at 10 Hz from the fixed step (every 6th step at 60 Hz), so stealth reads a stable value. */
export const LIGHT_SAMPLE_HZ = 10;

export class PlayerLightSampler {
  /** Last sample, 0..1. */
  level = 0.5;
  private acc = 1 / LIGHT_SAMPLE_HZ;

  /** Call every fixed step; samples when 0.1 s have passed (and on the first call). Returns true when it sampled. */
  step(dt: number, sample: () => number): boolean {
    this.acc += dt;
    const period = 1 / LIGHT_SAMPLE_HZ;
    if (this.acc < period - 1e-6) return false;
    this.acc = Math.min(this.acc - period, period);
    this.level = sample();
    return true;
  }
}
