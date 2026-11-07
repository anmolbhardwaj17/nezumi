import type { Vec3Tuple } from '../core/events';

/**
 * P5-055 the gameplay VFX kit: small effects at rat scale (feel audit 2026-10-30 item 4; P7-086 folded in). Pure logic, no
 * three: the particle pool (one shared pool, drawn as one instanced mesh by `fxMesh.ts`), the recipes that turn a game
 * event into a few particles (landing dust, water splash and swim wake, gnaw chips, hit spark, skid scuff, pickup
 * sparkle), and the rule that keeps them off Haru's face. Render only: nothing here reaches the stealth model, physics or
 * timing. Randomness is a hash of a running count (never the shared game stream, so effects never move AI rolls).
 */

/** Particle kinds (the shader draws each its own way). */
export const FX_KIND = { puff: 0, drop: 1, ring: 2, chip: 3, star: 4, twinkle: 5 } as const;
export type FxKindName = keyof typeof FX_KIND;
export const FX_KIND_NAMES: readonly FxKindName[] = ['puff', 'drop', 'ring', 'chip', 'star', 'twinkle'];

export type FxQuality = 'low' | 'medium' | 'high';

export const FX = {
  /** Instances the mesh holds (High's cap). */
  pool: 64,
  /** Live particles at most per preset (the oldest is replaced past it). */
  caps: { low: 24, medium: 48, high: 64 } as Record<FxQuality, number>,
  /** Recipe counts per preset (Low draws about half). */
  countScale: { low: 0.5, medium: 0.85, high: 1 } as Record<FxQuality, number>,
  /** A landing kicks up dust from this fall (m); full size at `landFull`. */
  landFrom: 0.4,
  landFull: 2.5,
  /** Haru's head as a sphere (m at scale 1) the effects keep off, and the margin past its edge (rad). */
  faceR: 0.028,
  faceMargin: 0.004,
  gravity: -9.8,
} as const;

/** What one particle starts as. Colours are sRGB hex; `water` ones are lit like the drips (display light over exposure). */
export interface FxSpawn {
  kind: FxKindName;
  pos: Vec3Tuple;
  vel?: Vec3Tuple;
  life: number;
  /** Radius (m) at birth and at death (puffs and rings grow, stars shrink). */
  size: [number, number];
  alpha: number;
  color: number;
  /** Brightness on the colour (1 is the hex as it is). */
  bright?: number;
  /** 1: added light (a spark), 0: a covering puff. */
  add?: number;
  spin?: number;
  rot?: number;
  /** Downward pull (m/s2, negative) and the air drag (1/s). */
  grav?: number;
  drag?: number;
  /** A floor height: the particle stops on it (chips lie and fade), drops die on it. */
  floor?: number;
  water?: boolean;
}

export interface FxParticle {
  kind: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  s0: number;
  s1: number;
  a0: number;
  color: number;
  bright: number;
  add: number;
  rot: number;
  spin: number;
  grav: number;
  drag: number;
  floor: number;
  water: boolean;
  /** Set each frame by the face rule (1 clear, 0 hidden). */
  faceMul: number;
}

/** A number in [0, 1) from an integer (a 32 bit mix). */
export function hash01(n: number): number {
  let x = (n | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** A small seeded stream for one burst. */
export function burstRng(seed: number): () => number {
  let i = 0;
  return () => hash01(seed * 7919 + i++ * 104729);
}

function dead(): FxParticle {
  return { kind: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 1, life: 0, s0: 0, s1: 0, a0: 0, color: 0xffffff, bright: 1, add: 0, rot: 0, spin: 0, grav: 0, drag: 0, floor: Number.NaN, water: false, faceMul: 1 };
}

/** Alpha over a particle's life (0 to 1): quick in, eased out; a star flashes at once and dies fast. */
export function fxAlpha(p: FxParticle): number {
  if (p.age >= p.life || p.life <= 0) return 0;
  const t = p.age / p.life;
  if (p.kind === FX_KIND.star) return p.a0 * (1 - t) * (1 - t);
  if (p.kind === FX_KIND.twinkle) {
    // A short in, a soft twinkle (two slow beats over the life, never a strobe: well under 3 Hz), out.
    const beat = 0.75 + 0.25 * Math.cos(t * Math.PI * 2);
    return p.a0 * Math.min(1, t * 10) * (1 - t) * beat;
  }
  if (p.kind === FX_KIND.chip) return p.a0 * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
  return p.a0 * Math.min(1, t * 12) * (1 - t);
}

/** Radius now. */
export function fxSize(p: FxParticle): number {
  const t = p.life > 0 ? Math.min(1, p.age / p.life) : 1;
  if (p.kind === FX_KIND.puff || p.kind === FX_KIND.ring) return p.s0 + (p.s1 - p.s0) * Math.sqrt(t);
  return p.s0 + (p.s1 - p.s0) * t;
}

/** The kit's one particle pool: spawn, step, the live list for the mesh. */
export class FxPool {
  readonly max: number;
  readonly particles: FxParticle[];
  cap: number;
  /** Particles spawned and replaced early (the cap was full), for the probe. */
  spawned = 0;
  replaced = 0;

  constructor(max: number = FX.pool) {
    this.max = max;
    this.cap = max;
    this.particles = Array.from({ length: max }, dead);
  }

  setCap(n: number): void {
    this.cap = Math.max(1, Math.min(this.max, Math.round(n)));
    for (let i = this.cap; i < this.max; i++) (this.particles[i] as FxParticle).age = (this.particles[i] as FxParticle).life;
  }

  get live(): number {
    let n = 0;
    for (let i = 0; i < this.cap; i++) {
      const p = this.particles[i] as FxParticle;
      if (p.age < p.life) n++;
    }
    return n;
  }

  spawn(s: FxSpawn): void {
    let slot = -1;
    let oldest = -1;
    let oldestT = -1;
    for (let i = 0; i < this.cap; i++) {
      const p = this.particles[i] as FxParticle;
      if (p.age >= p.life) {
        slot = i;
        break;
      }
      const t = p.age / p.life;
      if (t > oldestT) {
        oldestT = t;
        oldest = i;
      }
    }
    if (slot < 0) {
      slot = oldest;
      this.replaced++;
    }
    if (slot < 0) return;
    const p = this.particles[slot] as FxParticle;
    p.kind = FX_KIND[s.kind];
    [p.x, p.y, p.z] = s.pos;
    [p.vx, p.vy, p.vz] = s.vel ?? [0, 0, 0];
    p.age = 0;
    p.life = Math.max(0.02, s.life);
    p.s0 = s.size[0];
    p.s1 = s.size[1];
    p.a0 = s.alpha;
    p.color = s.color;
    p.bright = s.bright ?? 1;
    p.add = s.add ?? 0;
    p.rot = s.rot ?? 0;
    p.spin = s.spin ?? 0;
    p.grav = s.grav ?? 0;
    p.drag = s.drag ?? 0;
    p.floor = s.floor ?? Number.NaN;
    p.water = s.water === true;
    p.faceMul = 1;
    this.spawned++;
  }

  spawnAll(list: readonly FxSpawn[]): void {
    for (const s of list) this.spawn(s);
  }

  step(dt: number): void {
    if (!(dt > 0)) return;
    for (let i = 0; i < this.cap; i++) {
      const p = this.particles[i] as FxParticle;
      if (p.age >= p.life) continue;
      p.age += dt;
      p.vy += p.grav * dt;
      if (p.drag > 0) {
        const k = Math.exp(-p.drag * dt);
        p.vx *= k;
        p.vz *= k;
        if (p.grav === 0) p.vy *= k;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.rot += p.spin * dt;
      if (!Number.isNaN(p.floor) && p.y < p.floor) {
        if (p.kind === FX_KIND.drop) {
          p.age = p.life;
          continue;
        }
        p.y = p.floor;
        p.vy = 0;
        p.vx *= 0.2;
        p.vz *= 0.2;
        p.spin *= 0.2;
      }
    }
  }

  clear(): void {
    for (const p of this.particles) p.age = p.life;
  }
}

// ---- Recipes. `k` scales the counts (the preset), `seed` picks the burst's numbers.

type Rand = () => number;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const count = (n: number, k: number): number => Math.max(1, Math.round(n * k));

/** Outward on a horizontal ring (even spacing plus a jitter), at a speed. */
function ringVel(i: number, n: number, r: Rand, speed: number, up: number): Vec3Tuple {
  const a = ((i + r() * 0.6) / n) * Math.PI * 2;
  return [Math.cos(a) * speed, up, Math.sin(a) * speed];
}

/**
 * Floor dust per surface (sRGB): warm mid greys and browns, a step lighter than the gallop dust (P2-057's darker value read
 * as a shadow under a landing): darker than a pale tile, lighter than a dark floor. Cloth and water make none (a soft
 * floor, and the splash has its own recipe).
 */
export const DUST_COLOR: Record<string, number | null> = {
  tile: 0x84796a,
  concrete: 0x807a70,
  gravel: 0x827868,
  wood: 0x7a6a56,
  metal: 0x77746e,
  cardboard: 0x8a7a62,
  paper: 0x908676,
  cloth: null,
  water: null,
};
const WATER = 0xcfe0ee;

/** Landing dust: a ring of puffs by fall height; on a wet floor droplets and a ring instead; nothing on cloth or water. */
export function landDust(feet: Vec3Tuple, height: number, surface: string, wet: boolean, k: number, seed: number): FxSpawn[] {
  if (height < FX.landFrom) return [];
  const f = clamp01((height - FX.landFrom) / (FX.landFull - FX.landFrom));
  const r = burstRng(seed);
  const out: FxSpawn[] = [];
  if (wet || surface === 'water') {
    const n = count(4 + 5 * f, k);
    for (let i = 0; i < n; i++) {
      const v = ringVel(i, n, r, lerp(0.15, 0.4, r()) * (0.7 + 0.5 * f), lerp(0.5, 0.95, r()) * (0.8 + 0.4 * f));
      const h = Math.hypot(v[0], v[2]) || 1;
      out.push({ kind: 'drop', pos: [feet[0] + (v[0] / h) * 0.04, feet[1] + 0.01, feet[2] + (v[2] / h) * 0.04], vel: v, life: 0.45, size: [0.0045, 0.0035], alpha: 0.75, color: WATER, grav: FX.gravity, floor: feet[1], water: true });
    }
    out.push({ kind: 'ring', pos: [feet[0], feet[1] + 0.003, feet[2]], life: 0.45 + 0.2 * f, size: [0.04, 0.11 + 0.06 * f], alpha: 0.45, color: WATER, water: true });
    return out;
  }
  const color = DUST_COLOR[surface] ?? DUST_COLOR['tile'] ?? 0x6e6254;
  if (DUST_COLOR[surface] === null) return [];
  // A ring of puffs from just outside the body (the rat is about 0.08 m wide), rolling out 8 to 15 cm and swelling.
  const n = count(6 + 6 * f, k) + (height > FX.landFull ? 2 : 0);
  for (let i = 0; i < n; i++) {
    const sp = lerp(0.45, 0.8, r()) * (0.85 + 0.4 * f);
    // They lift a little (1 to 2 cm, under the rat's back) as they roll out, so they read as a cloud and not a stain.
    const v = ringVel(i, n, r, sp, lerp(0.06, 0.12, r()));
    const out0 = 0.05 / Math.max(1e-6, sp);
    out.push({
      kind: 'puff',
      pos: [feet[0] + v[0] * out0, feet[1] + 0.02, feet[2] + v[2] * out0],
      vel: v,
      life: lerp(0.5, 0.8, r()),
      size: [0.018, lerp(0.05, 0.065, r()) + 0.03 * f],
      alpha: (surface === 'metal' ? 0.65 : 0.85) + 0.1 * f,
      color,
      drag: 6,
    });
  }
  return out;
}

/** P6-029: one place along a big slab's edge as it slams down on a wet roof: a low wall of spray, a roll of mist (rat scale recipes are far too small for it). */
export function slabCrash(at: Vec3Tuple, k: number, seed: number): FxSpawn[] {
  const r = burstRng(seed);
  const out: FxSpawn[] = [];
  // The pool is 64: a crash of 7 places takes it all, and nothing else is on screen that matters at that instant.
  const n = count(7, k);
  for (let i = 0; i < n; i++) {
    const v = ringVel(i, n, r, lerp(0.8, 2.2, r()), lerp(1.2, 2.6, r()));
    out.push({ kind: 'drop', pos: [at[0], at[1] + 0.03, at[2]], vel: v, life: lerp(0.5, 0.8, r()), size: [0.008, 0.005], alpha: 0.7, color: WATER, water: true });
  }
  const m = 1;
  for (let i = 0; i < m; i++) {
    const v = ringVel(i, m, r, lerp(0.5, 1.0, r()), lerp(0.2, 0.5, r()));
    out.push({ kind: 'puff', pos: [at[0], at[1] + 0.1, at[2]], vel: v, life: lerp(0.9, 1.3, r()), size: [0.24, lerp(0.8, 1.1, r())], alpha: 0.2, color: 0x6e767c, drag: 3 });
  }
  return out;
}

/** P6-003: a wet rat's shake: a flat fan of drops off the coat, out to both sides at back height, falling to the floor. */
export function shakeSpray(feet: Vec3Tuple, facing: number, k: number, seed: number): FxSpawn[] {
  const r = burstRng(seed);
  const n = count(9, k);
  const out: FxSpawn[] = [];
  const sx = Math.cos(facing);
  const sz = -Math.sin(facing);
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  for (let i = 0; i < n; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const along = lerp(-0.07, 0.05, r());
    const speed = lerp(0.35, 0.7, r()) * side;
    const pos: Vec3Tuple = [feet[0] + fx * along + sx * side * 0.025, feet[1] + 0.07, feet[2] + fz * along + sz * side * 0.025];
    out.push({ kind: 'drop', pos, vel: [sx * speed + fx * lerp(-0.1, 0.1, r()), lerp(0.2, 0.55, r()), sz * speed + fz * lerp(-0.1, 0.1, r())], life: 0.5, size: [0.004, 0.003], alpha: 0.7, color: WATER, grav: FX.gravity, floor: feet[1], water: true });
  }
  return out;
}

/** Into the water: two rings on the surface and a crown of droplets by the fall; walking in, one small ring. */
export function waterSplash(at: Vec3Tuple, fall: number, k: number, seed: number): FxSpawn[] {
  const f = clamp01(fall / 1.5);
  const r = burstRng(seed);
  const out: FxSpawn[] = [{ kind: 'ring', pos: [at[0], at[1] + 0.002, at[2]], life: 0.6 + 0.3 * f, size: [0.05, 0.13 + 0.1 * f], alpha: 0.4, bright: 0.75, color: WATER, water: true }];
  if (fall < 0.05) return out;
  out.push({ kind: 'ring', pos: [at[0], at[1] + 0.002, at[2]], life: 0.9 + 0.3 * f, size: [0.04, 0.2 + 0.14 * f], alpha: 0.28, bright: 0.75, color: WATER, water: true });
  // A crown of drops from the ring's edge, up 6 to 12 cm.
  const n = count(8 + 8 * f, k);
  for (let i = 0; i < n; i++) {
    const v = ringVel(i, n, r, lerp(0.25, 0.5, r()) * (0.8 + 0.5 * f), lerp(0.9, 1.4, r()) * (0.75 + 0.4 * f));
    const h = Math.hypot(v[0], v[2]) || 1;
    out.push({ kind: 'drop', pos: [at[0] + (v[0] / h) * 0.05, at[1] + 0.01, at[2] + (v[2] / h) * 0.05], vel: v, life: 0.6, size: [0.005, 0.0035], alpha: 0.75, color: WATER, grav: FX.gravity, floor: at[1], water: true });
  }
  return out;
}

/** A faint ring on the surface behind a swimming rat (one per stroke beat). */
export function swimWake(at: Vec3Tuple): FxSpawn[] {
  return [{ kind: 'ring', pos: [at[0], at[1] + 0.002, at[2]], life: 0.8, size: [0.03, 0.1], alpha: 0.2, bright: 0.75, color: WATER, water: true }];
}

/** Chip colours by what is gnawed (sRGB): rope fibre, string, wire (insulation and a copper fleck), plastic, wood, bag, paper, cardboard. */
export const CHIP_COLOR: Record<string, readonly number[]> = {
  rope: [0x9a7b52, 0x846845],
  string: [0xd6cdb4, 0xbfb59a],
  wire: [0x2e2e30, 0xb87333],
  plastic: [0xd8d2c4, 0x8c8678],
  wood: [0xc09a62, 0x9a7646],
  bag: [0xa89474, 0x8f7c5e],
  paper: [0xd2c8b0, 0xa89c84],
  cardboard: [0x9b7a50, 0x86683f],
};

/** A pulse of gnawing: a few chips spat from the bite point, falling to the floor and lying a moment. */
export function gnawChips(bite: Vec3Tuple, kind: string, floorY: number, k: number, seed: number): FxSpawn[] {
  const r = burstRng(seed);
  const colors = CHIP_COLOR[kind] ?? CHIP_COLOR['rope'] ?? [0x9a7b52];
  const n = count(4, k);
  const out: FxSpawn[] = [];
  for (let i = 0; i < n; i++) {
    // Spat out to the sides of the head (a chip under the chin is hidden by it), 5 to 12 cm.
    const v = ringVel(i, n, r, lerp(0.35, 0.6, r()), lerp(0.7, 1.1, r()));
    out.push({
      kind: 'chip',
      pos: [bite[0], bite[1], bite[2]],
      vel: v,
      life: lerp(0.8, 1.0, r()),
      size: [lerp(0.006, 0.0085, r()), lerp(0.0055, 0.0075, r())],
      alpha: 1,
      color: colors[i % colors.length] as number,
      rot: r() * Math.PI,
      spin: lerp(-18, 18, r()),
      grav: FX.gravity,
      floor: floorY + 0.002,
    });
  }
  return out;
}

/**
 * P6-051: rope or string: small light fibres torn off, more of them, floating out to the sides and settling slowly
 * (`gnaw:progress` pulses).
 */
export function gnawFibres(bite: Vec3Tuple, kind: string, floorY: number, k: number, seed: number): FxSpawn[] {
  const r = burstRng(seed);
  const colors = CHIP_COLOR[kind] ?? CHIP_COLOR['rope'] ?? [0x9a7b52];
  const n = count(7, k);
  const out: FxSpawn[] = [];
  for (let i = 0; i < n; i++) {
    const v = ringVel(i, n, r, lerp(0.25, 0.5, r()), lerp(0.5, 0.9, r()));
    out.push({ kind: 'chip', pos: [bite[0], bite[1], bite[2]], vel: v, life: lerp(0.9, 1.3, r()), size: [lerp(0.0035, 0.005, r()), lerp(0.003, 0.004, r())], alpha: 1, color: colors[i % colors.length] as number, rot: r() * Math.PI, spin: lerp(-9, 9, r()), grav: -3.6, drag: 3.2, floor: floorY + 0.002 });
  }
  return out;
}

/**
 * P6-051: wire or plastic: a small white spark on a live wire (a dim warm fleck with no flashing), and hard little chips of
 * sheath and copper spat fast and low. Plastic has chips only.
 */
export function gnawSparks(bite: Vec3Tuple, kind: string, floorY: number, k: number, seed: number, calm: boolean): FxSpawn[] {
  const r = burstRng(seed);
  const colors = CHIP_COLOR[kind] ?? CHIP_COLOR['wire'] ?? [0x2e2e30];
  const n = count(3, k);
  const out: FxSpawn[] = [];
  for (let i = 0; i < n; i++) {
    const v = ringVel(i, n, r, lerp(0.5, 0.8, r()), lerp(0.4, 0.8, r()));
    out.push({ kind: 'chip', pos: [bite[0], bite[1], bite[2]], vel: v, life: lerp(0.6, 0.8, r()), size: [lerp(0.004, 0.006, r()), lerp(0.004, 0.0055, r())], alpha: 1, color: colors[i % colors.length] as number, rot: r() * Math.PI, spin: lerp(-24, 24, r()), grav: FX.gravity, floor: floorY + 0.002 });
  }
  if (kind !== 'wire') return out;
  if (calm) {
    out.push({ kind: 'star', pos: [bite[0], bite[1] + 0.006, bite[2]], life: 0.14, size: [0.012, 0.008], alpha: 0.5, color: 0xd8b070, bright: 0.7, add: 0, rot: r() * 0.8 });
    return out;
  }
  out.push({ kind: 'star', pos: [bite[0], bite[1] + 0.006, bite[2]], life: 0.1, size: [0.016, 0.009], alpha: 1, color: 0xfff0c8, bright: 1.3, add: 1, rot: r() * 0.8 });
  const m = count(3, k);
  for (let i = 0; i < m; i++) {
    const v = ringVel(i, m, r, lerp(0.7, 1.1, r()), lerp(0.4, 0.9, r()));
    out.push({ kind: 'twinkle', pos: [bite[0], bite[1] + 0.004, bite[2]], vel: v, life: lerp(0.14, 0.22, r()), size: [0.006, 0.003], alpha: 0.9, color: 0xffd68a, add: 1, grav: -4, drag: 3 });
  }
  return out;
}

/** P6-051: the binding gives: a bigger puff of its own bits (`gnawChips` twice over) and, on a wire, a last spark. */
export function gnawSnapBurst(bite: Vec3Tuple, kind: string, floorY: number, k: number, seed: number, calm: boolean): FxSpawn[] {
  const a = gnawChips(bite, kind, floorY, Math.min(1, k * 1.6), seed);
  const b = kind === 'rope' || kind === 'string' ? gnawFibres(bite, kind, floorY, k, seed + 1) : kind === 'wire' ? gnawSparks(bite, kind, floorY, k, seed + 1, calm) : gnawChips(bite, kind, floorY, k, seed + 1);
  return [...a, ...b];
}

export interface HitSparkOpts {
  /** The finisher (on a stunned rat): bigger, with more flecks. */
  finisher?: boolean;
  /** A bite on a guard (or the cap's block): small and cool. */
  blocked?: boolean;
  /** A lunge's hit (a little bigger than a bite). */
  lunge?: boolean;
  /** The no flashing setting: a dim warm star that covers instead of adding light, and no flecks. */
  calm?: boolean;
}

/** A bite or lunge hit: a white star at the contact, a few flecks, bigger for a finisher; small and blue grey on a block. */
export function hitSpark(at: Vec3Tuple, o: HitSparkOpts, k: number, seed: number): FxSpawn[] {
  const r = burstRng(seed);
  const size = o.blocked ? 0.034 : o.finisher ? 0.08 : o.lunge ? 0.06 : 0.05;
  const color = o.blocked ? 0xc8d6ff : 0xfff3d8;
  const out: FxSpawn[] = [];
  if (o.calm) {
    out.push({ kind: 'star', pos: [...at], life: 0.22, size: [size * 0.8, size * 0.6], alpha: 0.55, color: o.blocked ? 0x9aa6c0 : 0xd8c8a8, bright: 0.7, add: 0, rot: r() * 0.8 });
    return out;
  }
  out.push({ kind: 'star', pos: [...at], life: o.finisher ? 0.2 : 0.14, size: [size, size * 0.55], alpha: 1, color, bright: o.blocked ? 0.9 : 1.25, add: 1, rot: r() * 0.8 });
  const n = o.blocked ? 0 : count(o.finisher ? 6 : 3, k);
  for (let i = 0; i < n; i++) {
    const v = ringVel(i, n, r, lerp(0.6, 1.1, r()) * (o.finisher ? 1.3 : 1), lerp(0.2, 0.7, r()));
    out.push({ kind: 'twinkle', pos: [...at], vel: v, life: lerp(0.16, 0.26, r()), size: [0.01, 0.005], alpha: 0.85, color, add: 1, grav: -3, drag: 4 });
  }
  return out;
}

/** A skid or a wet slip: two low scuff puffs (droplets on water). */
export function skidScuff(feet: Vec3Tuple, surface: string, k: number, seed: number): FxSpawn[] {
  const r = burstRng(seed);
  if (surface === 'water') {
    const n = count(3, k);
    return Array.from({ length: n }, (_, i) => ({ kind: 'drop' as const, pos: [feet[0], feet[1] + 0.008, feet[2]] as Vec3Tuple, vel: ringVel(i, n, r, 0.25, lerp(0.4, 0.6, r())), life: 0.35, size: [0.004, 0.003] as [number, number], alpha: 0.8, color: WATER, grav: FX.gravity, floor: feet[1], water: true }));
  }
  const color = DUST_COLOR[surface];
  if (color === null) return [];
  const n = count(2, k);
  return Array.from({ length: n }, (_, i) => ({ kind: 'puff' as const, pos: [feet[0], feet[1] + 0.01, feet[2]] as Vec3Tuple, vel: ringVel(i, n, r, 0.18, 0.05), life: 0.4, size: [0.01, 0.034] as [number, number], alpha: 0.5, color: color ?? 0x6e6254, drag: 5 }));
}

/** P7-086: a pickup: a burst of soft gold twinkles (cheese) or pale ones (a mission item), at most 14, gone by 0.6 s. */
export function pickupSparkle(at: Vec3Tuple, cheese: boolean, k: number, seed: number): FxSpawn[] {
  const r = burstRng(seed);
  const n = count(cheese ? 14 : 9, k);
  const colors = cheese ? [0xffd27a, 0xfff0c4] : [0xe8f2ff, 0xfff6e0];
  const out: FxSpawn[] = [];
  for (let i = 0; i < n; i++) {
    // A fountain up 10 to 20 cm and out to the sides of the head (the pickup is at the nose).
    const v = ringVel(i, n, r, lerp(0.25, 0.5, r()), lerp(0.55, 0.95, r()));
    out.push({ kind: 'twinkle', pos: [at[0] + v[0] * 0.12, at[1] + 0.03 + r() * 0.04, at[2] + v[2] * 0.12], vel: v, life: lerp(0.45, 0.6, r()), size: [lerp(0.016, 0.024, r()), 0.008], alpha: 0.85, color: colors[i % 2] as number, bright: 0.9, add: 1, drag: 3.5 });
  }
  return out;
}

// ---- Keep off Haru's face.

type V3 = readonly [number, number, number];
const sub = (a: V3, b: V3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * How far a particle (centre `p`, radius `pr`) sits from covering a face sphere (`face`, `fr`) seen from `cam`: the angle
 * between their screen discs' edges (rad, negative = overlapping), or +Infinity when the particle is behind the face.
 */
export function faceGap(cam: V3, face: V3, fr: number, p: V3, pr: number): number {
  const dp = sub(p, cam);
  const df = sub(face, cam);
  const lp = len(dp);
  const lf = len(df);
  if (lf <= fr || lp < 1e-6) return -1;
  if (lp - pr > lf + fr) return Number.POSITIVE_INFINITY;
  const sep = Math.acos(Math.max(-1, Math.min(1, dot(dp, df) / (lp * lf))));
  return sep - Math.asin(Math.min(1, fr / lf)) - Math.atan(pr / lp);
}

/** The radius the face rule judges a particle by: a star's or twinkle's core and inner arms (its thin arm tips are faint), a puff's dense middle. */
export function faceRadiusOf(kind: number, size: number): number {
  if (kind === FX_KIND.star || kind === FX_KIND.twinkle) return size * 0.5;
  if (kind === FX_KIND.puff) return size * 0.8;
  return size;
}

/** Alpha factor for a particle near the face: 0 while its disc touches the face's (plus the margin), 1 once well clear. */
export function faceFade(gap: number, pr: number, lp: number): number {
  if (gap === Number.POSITIVE_INFINITY) return 1;
  const soft = Math.max(1e-4, Math.atan(pr / Math.max(1e-6, lp)));
  const t = (gap - FX.faceMargin) / soft;
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/**
 * A spark that would sit on Haru's face (from this camera) moved around the camera, at its own distance, just clear of the
 * face's disc and the fade band past it (away from the face's centre on screen). Points already clear come back unchanged.
 */
export function clearOfFace(cam: V3, face: V3, fr: number, p: Vec3Tuple, pr: number): Vec3Tuple {
  const gap = faceGap(cam, face, fr, p, pr);
  if (gap >= FX.faceMargin + Math.atan(pr / Math.max(1e-6, len(sub(p, cam))))) return p;
  const dp = sub(p, cam);
  const df = sub(face, cam);
  const lp = len(dp);
  const lf = len(df);
  const uf: [number, number, number] = [df[0] / lf, df[1] / lf, df[2] / lf];
  const up: [number, number, number] = [dp[0] / lp, dp[1] / lp, dp[2] / lp];
  const c = dot(up, uf);
  const off: [number, number, number] = [up[0] - uf[0] * c, up[1] - uf[1] * c, up[2] - uf[2] * c];
  // Sideways on screen (the camera's right or left, whichever side the contact is on), so the spark stays at the contact's
  // height beside the head: a follow camera behind Haru has the bite contact right behind his head.
  let t: [number, number, number] = [-uf[2], 0, uf[0]];
  let lt = len(t);
  if (lt < 1e-6) {
    t = [1, 0, 0];
    lt = 1;
  }
  t = [t[0] / lt, t[1] / lt, t[2] / lt];
  if (dot(off, t) < 0) t = [-t[0], -t[1], -t[2]];
  // Clear by its own radius again, so the fade (`faceFade`, soft over one radius) leaves it whole.
  const want = Math.asin(Math.min(1, fr / lf)) + 2 * Math.atan(pr / lp) + FX.faceMargin * 2;
  const cw = Math.cos(want);
  const sw = Math.sin(want);
  return [cam[0] + (uf[0] * cw + t[0] * sw) * lp, cam[1] + (uf[1] * cw + t[1] * sw) * lp, cam[2] + (uf[2] * cw + t[2] * sw) * lp];
}
