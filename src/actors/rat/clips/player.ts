import { bindClip, clipTime, sampleClip, type BoundClip } from './pose';
import { BonePose, type RigInfo } from './rig';
import type { BoneGroup, ClipDef } from './types';

/**
 * Plays clips on one rat (P2-053). Layers, in order, over the base pose (the procedural gait):
 *   1. driven layers: weight and time set from outside every frame (the squeeze crawl and hide tuck follow `crawl` and the gait phase);
 *   2. override clips, crossfaded: a new clip fades in over the ones below it, a `once` clip fades back out by itself so
 *      it is gone at its end, `stop` fades one out; each group (body, head, tail) is blended by the clip's mask;
 *   3. additive clips (squash), angles added on top.
 * The head look at runs after this (it needs world matrices), scaled by the result's `look`.
 *
 * Crossfade time: the clip's own fade (0.06 to 0.2 s), made longer when the two poses are far apart so no bone turns
 * faster than `FADE.speed` (a climbing rat's arms are 2.5 rad from a standing clip's): at most `FADE.max`.
 */
export const FADE = {
  /** The authored range of fadeIn and fadeOut. */
  min: 0.06,
  authoredMax: 0.2,
  /** Longest crossfade, for poses about half a turn apart. */
  max: 0.5,
  /** Bone speed budget (rad/s) shared by a crossfade and the clip's own motion: 8.4 keeps every step under 0.15 rad at 60 Hz. */
  budget: 8.0,
} as const;

interface Layer {
  clip: BoundClip;
  /** Play time (s) and speed. */
  t: number;
  speed: number;
  w: number;
  /** Weight change per second (+ fading in, - fading out, 0 steady). */
  rate: number;
  /** Fading out to be removed. */
  leaving: boolean;
  /** Additive layers: scales the delta (PlayOpts.gain). */
  gain?: number;
}

interface Driven {
  clip: BoundClip;
  w: number;
  t: number;
}

export interface PlayOpts {
  /** Shortest crossfade time (s, default the clip's fadeIn); it still grows for far apart poses. */
  fade?: number;
  speed?: number;
  /** Start time in the clip (s). */
  at?: number;
  /** Additive clips: scales the whole delta (P2-103: a landing squash deeper from higher). Default 1. */
  gain?: number;
}

export interface LayerInfo {
  name: string;
  t: number;
  w: number;
  kind: 'driven' | 'override' | 'additive';
}

/** Euler distance of bone i between two poses (the largest component change, rad). */
const eulerDist = (a: BonePose, b: BonePose, i: number): number =>
  Math.max(Math.abs((a.e[i * 3] as number) - (b.e[i * 3] as number)), Math.abs((a.e[i * 3 + 1] as number) - (b.e[i * 3 + 1] as number)), Math.abs((a.e[i * 3 + 2] as number) - (b.e[i * 3 + 2] as number)));

export class ClipPlayer {
  private readonly layers: Layer[] = [];
  private readonly adds: Layer[] = [];
  private readonly driven = new Map<string, Driven>();
  private readonly sample: BonePose;
  private readonly probe: BonePose;
  /** The last base (gait) and the last layered output, to size crossfades. */
  private readonly lastBase: BonePose;
  private readonly lastOut: BonePose;
  private haveLast = false;
  private readonly wg: Record<BoneGroup, number> = { body: 0, head: 0, tail: 0 };

  constructor(
    readonly rig: RigInfo,
    private readonly library: Readonly<Record<string, ClipDef>>,
  ) {
    this.sample = new BonePose(rig);
    this.probe = new BonePose(rig);
    this.lastBase = new BonePose(rig);
    this.lastOut = new BonePose(rig);
  }

  private bound(name: string): BoundClip {
    const def = this.library[name];
    if (!def) throw new Error(`no rat clip ${name}`);
    return bindClip(def, this.rig);
  }

  has(name: string): boolean {
    return name in this.library;
  }

  /** Length of a clip (s), 0 for an unknown name. */
  duration(name: string): number {
    return name in this.library ? this.bound(name).duration : 0;
  }

  /**
   * Crossfade time between pose `from` and the clip around time `t` (forward from `t` for a fade in, back from it for a
   * fade out): at least `min`, and long enough that the fade's own turn (the distance over the fade time) plus the clip's
   * own motion in that window stays under 9 rad/s for every masked bone (0.15 rad a 60 Hz frame); at most FADE.max.
   */
  private fadeFor(clip: BoundClip, t: number, from: BonePose, min: number, dir: 1 | -1): number {
    if (!this.haveLast || clip.def.fixedFade === true) return min;
    const m = clip.def.mask ?? {};
    const g = this.rig.group;
    const n = this.rig.names.length;
    const dist = new Float64Array(n);
    const speed = new Float64Array(n);
    const STEPS = 8;
    let rootDist = 0;
    const span = FADE.max;
    const prev = this.sample;
    for (let k = 0; k <= STEPS; k++) {
      const tk = t + dir * (span * k) / STEPS;
      const tt = clip.def.end === 'loop' ? tk : Math.min(clip.duration, Math.max(0, tk));
      sampleClip(clip, tt, this.probe);
      for (let i = 0; i < n; i++) {
        const grp = g[i] as BoneGroup;
        const mw = m[grp] ?? 1;
        if (grp === 'tail' || mw <= 0) continue;
        // Euler distance: the blend runs along the euler path, which can be longer than the shortest rotation.
        dist[i] = Math.max(dist[i] as number, eulerDist(from, this.probe, i) * mw);
        if (k > 0) speed[i] = Math.max(speed[i] as number, (eulerDist(prev, this.probe, i) * STEPS) / span);
      }
      // The whole body turn (root) counts like a bone of the body group: at the fade's own end of the clip only (P2-057).
      // A flip or a roll spins the root itself over the next half second; that spin is the clip's motion, not distance to
      // fade over, and the root blend takes the short way round (its 2 PI end is its start), so it is measured that way.
      const mb = m.body ?? 1;
      if (mb > 0 && k === 0) {
        let dr = 0;
        for (let j = 0; j < 3; j++) {
          const d = (from.root[j] as number) - (this.probe.root[j] as number);
          dr = Math.max(dr, Math.abs(d - Math.PI * 2 * Math.round(d / (Math.PI * 2))));
        }
        rootDist = Math.max(rootDist, dr * mb);
      }
      prev.copy(this.probe);
    }
    let need = Math.max(min, FADE.min, rootDist / FADE.budget);
    for (let i = 0; i < n; i++) {
      const d = dist[i] as number;
      if (d <= 0) continue;
      need = Math.max(need, d / Math.max(1.5, FADE.budget - (speed[i] as number)));
    }
    return Math.min(FADE.max, need);
  }

  /** Largest masked bone distance (rad) between `from` and the clip at `t`. */
  distance(name: string, t: number, from: BonePose): number {
    const clip = this.bound(name);
    sampleClip(clip, t, this.probe);
    const m = clip.def.mask ?? {};
    let d = 0;
    for (let i = 0; i < this.rig.names.length; i++) {
      const grp = this.rig.group[i] as BoneGroup;
      const mw = m[grp] ?? 1;
      if (grp === 'tail' || mw <= 0) continue;
      d = Math.max(d, eulerDist(from, this.probe, i) * mw);
    }
    return d;
  }

  /** Starts an override or additive clip (by its mode). */
  play(name: string, o: PlayOpts = {}): void {
    const clip = this.bound(name);
    const t = o.at ?? 0;
    const speed = o.speed ?? 1;
    if (clip.additive) {
      const f = o.fade ?? clip.def.fadeIn;
      this.adds.push({ clip, t, speed, w: f > 0 ? 0 : 1, rate: f > 0 ? 1 / f : 0, leaving: false, gain: o.gain ?? 1 });
      return;
    }
    const f = this.fadeFor(clip, t, this.lastOut, o.fade ?? clip.def.fadeIn, 1);
    this.layers.push({ clip, t, speed, w: 0, rate: 1 / f, leaving: false });
  }

  /** Fades an override clip (or every one, without a name) back to whatever is below it. */
  stop(name?: string, fade?: number): void {
    for (const l of this.layers) {
      if (name && l.clip.def.name !== name) continue;
      if (l.leaving) continue;
      const f = this.fadeFor(l.clip, l.t, this.lastBase, fade ?? l.clip.def.fadeOut, 1);
      l.leaving = true;
      l.rate = -Math.max(l.w, 1e-3) / f;
    }
  }

  /** Current weight of a clip (override, additive or driven; the largest if it runs twice), 0 when it is not playing. */
  weightOf(name: string): number {
    let w = this.driven.get(name)?.w ?? 0;
    for (const l of this.layers) if (l.clip.def.name === name) w = Math.max(w, l.w);
    for (const l of this.adds) if (l.clip.def.name === name) w = Math.max(w, l.w);
    return w;
  }

  /** The override clip on top (the one fading in or fully in), or null. */
  current(): string | null {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i] as Layer;
      if (!l.leaving) return l.clip.def.name;
    }
    return null;
  }

  isPlaying(name: string): boolean {
    return this.layers.some((l) => l.clip.def.name === name && !l.leaving) || this.adds.some((l) => l.clip.def.name === name);
  }

  /**
   * Moves a driven layer's weight toward `target` over `dt`, no faster than its fade (fadeIn or fadeOut) and slower when
   * the clip is far from the base pose, then sets its time. Returns the new weight.
   */
  driveToward(name: string, target: number, t: number, dt: number, base: BonePose): number {
    const def = this.library[name];
    if (!def) return 0;
    const cur = this.driven.get(name)?.w ?? 0;
    const goal = Math.min(1, Math.max(0, target));
    const fade = goal > cur ? def.fadeIn : def.fadeOut;
    let rate = 1 / Math.max(1e-3, fade);
    if (goal !== cur) {
      const d = this.distance(name, t, base);
      if (d > 0) rate = Math.min(rate, (FADE.budget * 0.75) / d);
    }
    const w = cur + Math.max(-rate * dt, Math.min(rate * dt, goal - cur));
    this.drive(name, w, t);
    return w;
  }

  /** Sets a driven layer: weight 0..1 and clip time (s). Weight 0 removes it. */
  drive(name: string, w: number, t: number): void {
    if (w <= 1e-4) {
      this.driven.delete(name);
      return;
    }
    const d = this.driven.get(name);
    if (d) {
      d.w = Math.min(1, w);
      d.t = t;
    } else this.driven.set(name, { clip: this.bound(name), w: Math.min(1, w), t });
  }

  clear(): void {
    this.layers.length = 0;
    this.adds.length = 0;
    this.driven.clear();
  }

  /** Advances time and weights. */
  update(dt: number): void {
    const h = Math.max(0, dt);
    for (const l of this.layers) {
      l.t += h * l.speed;
      const c = l.clip;
      if (!l.leaving && c.def.end === 'once') {
        // Fade out so the weight reaches 0 exactly at the end of the clip.
        const left = (c.duration - l.t) / Math.max(1e-6, l.speed);
        if (left <= FADE.max) {
          const fo = this.fadeFor(c, c.duration, this.lastBase, c.def.fadeOut, -1);
          if (left <= fo) {
            l.leaving = true;
            l.rate = -l.w / Math.max(h, left);
          }
        }
      }
      l.w = Math.min(1, Math.max(0, l.w + l.rate * h));
      if (l.w >= 1 && l.rate > 0) l.rate = 0;
    }
    for (const l of this.adds) {
      l.t += h * l.speed;
      const c = l.clip;
      if (!l.leaving && c.def.end === 'once' && c.duration - l.t <= c.def.fadeOut) {
        l.leaving = true;
        l.rate = c.def.fadeOut > 0 ? -1 / c.def.fadeOut : -1e9;
      }
      l.w = Math.min(1, Math.max(0, l.w + l.rate * h));
      if (l.w >= 1 && l.rate > 0) l.rate = 0;
    }
    // A layer fully faded in hides everything below it.
    let top = -1;
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i] as Layer;
      if (l.w >= 1 && !l.leaving) {
        top = i;
        break;
      }
    }
    if (top > 0) this.layers.splice(0, top);
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i] as Layer;
      if (l.leaving && l.w <= 0) this.layers.splice(i, 1);
    }
    for (let i = this.adds.length - 1; i >= 0; i--) {
      const l = this.adds[i] as Layer;
      if (l.leaving && l.w <= 0) this.adds.splice(i, 1);
    }
  }

  private weights(def: ClipDef, w: number): Record<BoneGroup, number> {
    const m = def.mask ?? {};
    this.wg.body = w * (m.body ?? 1);
    this.wg.head = w * (m.head ?? 1);
    this.wg.tail = w * (m.tail ?? 1);
    return this.wg;
  }

  /** Layers every active clip over `base`, into `out` (may be the same object). */
  apply(base: BonePose, out: BonePose): BonePose {
    this.lastBase.copy(base);
    if (out !== base) out.copy(base);
    for (const d of this.driven.values()) {
      sampleClip(d.clip, d.t, this.sample);
      if (d.clip.additive) out.add(this.sample, this.weights(d.clip.def, d.w));
      else out.blend(this.sample, this.weights(d.clip.def, d.w));
    }
    for (const l of this.layers) {
      if (l.w <= 0) continue;
      sampleClip(l.clip, l.t, this.sample);
      out.blend(this.sample, this.weights(l.clip.def, l.w));
    }
    for (const l of this.adds) {
      if (l.w <= 0) continue;
      sampleClip(l.clip, l.t, this.sample);
      out.add(this.sample, this.weights(l.clip.def, l.w * (l.gain ?? 1)));
    }
    this.lastOut.copy(out);
    this.haveLast = true;
    return out;
  }

  /**
   * How much of the body the override and driven clips own right now (0 none, 1 all): the foot IK (P2-054) gives way to
   * a clip that poses the legs. Additive clips (a landing squash) leave the IK in charge.
   */
  bodyWeight(): number {
    let free = 1;
    for (const d of this.driven.values()) if (!d.clip.additive) free *= 1 - d.w * (d.clip.def.mask?.body ?? 1);
    for (const l of this.layers) free *= 1 - l.w * (l.clip.def.mask?.body ?? 1);
    return 1 - free;
  }

  info(): LayerInfo[] {
    return [
      ...[...this.driven.values()].map((d) => ({ name: d.clip.def.name, t: +clipTime(d.clip, d.t).toFixed(3), w: +d.w.toFixed(3), kind: 'driven' as const })),
      ...this.layers.map((l) => ({ name: l.clip.def.name, t: +clipTime(l.clip, l.t).toFixed(3), w: +l.w.toFixed(3), kind: 'override' as const })),
      ...this.adds.map((l) => ({ name: l.clip.def.name, t: +clipTime(l.clip, l.t).toFixed(3), w: +l.w.toFixed(3), kind: 'additive' as const })),
    ];
  }
}
