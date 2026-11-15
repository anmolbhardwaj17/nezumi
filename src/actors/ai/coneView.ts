import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { AiState } from './brain';
import type { ArchetypeTuning } from './tuning';

/**
 * The vision cone on the floor (P2-015): where a guard is looking, drawn as a pale wedge that fades with distance, so the
 * player can read it ("see the pale cone on the floor?"). It is the central cone of the archetype (half angle, range up to
 * `DRAW_RANGE`) plus a much fainter peripheral fan, cut short wherever a counter or a wall blocks the eye (a ray from the
 * eye to a rat high point on the floor, the same test the senses use). One mesh, one draw call, no texture.
 *
 * The group follows the guard every frame (interpolated by `Guard.sync`) and turns with the gaze; only the radii of the
 * columns are recomputed, every few steps, so the wedge never lags the head by more than a few frames.
 */
export const CONE = {
  /** The wedge is drawn this far at most (the cook's 8 m would fill the room). */
  drawRange: 5.5,
  /** Columns across the central cone and the peripheral fan. */
  columns: 30,
  periphColumns: 22,
  /** Alpha at the apex, a third, two thirds and the end of the central cone. */
  alpha: [0.46, 0.35, 0.22, 0.0],
  periphAlpha: [0.16, 0.09, 0.0],
  /** The two side edges are this much brighter (they show where the cone ends). */
  edgeBoost: 2.0,
  /** Height above the floor (m): over decals and puddles, under anything the rat walks on. */
  lift: 0.016,
  /** Height of the target point of the eye ray (a rat is about 10 cm tall). */
  rayHeight: 0.07,
  /** Occlusion search steps per column. */
  search: 5,
  /** Steps between two recomputations of the radii. */
  every: 4,
} as const;

type RGB = [number, number, number];
// P2-088: was [0.1, 0.5, 1.0], a saturated electric blue on the tile; a paler steel blue still reads on pale tile at night.
const CALM: RGB = [0.26, 0.5, 0.82];
const WARY: RGB = [1.0, 0.7, 0.2];
const ALERT: RGB = [1.0, 0.24, 0.18];

/**
 * P7-294: a watcher's look wedge (`ConeView.setGlow`): a soft amber (his own glance) or red (stirred), at this share of the
 * normal alpha, so the floor under his gaze warms instead of turning into a flat pale sheet.
 */
export const SCAN_GLOW = { count: [0.36, 0.72, 0.34] as RGB, glance: [0.95, 0.6, 0.22] as RGB, stirred: [1.0, 0.26, 0.18] as RGB, alpha: 0.38 } as const;
export type GlowTone = 'count' | 'glance' | 'stirred';

/** Tint per brain state: calm and pale, wary amber while he suspects, red while he chases. */
export function coneColor(state: AiState): RGB {
  switch (state) {
    case 'alert':
      return ALERT;
    case 'suspicious':
    case 'investigate':
    case 'search':
      return WARY;
    default:
      return CALM;
  }
}

interface Fan {
  half: number;
  range: number;
  columns: number;
  alpha: readonly number[];
  edge: number;
  /** First vertex of this fan in the shared buffers. */
  start: number;
  rings: number;
  /** Radius fraction of every ring (0 = apex). */
  radii: number[];
}

/**
 * P2-067: how far from his feet the floor comes into his gaze band (m): a band reaching `down` degrees below level from eyes
 * at `eye` m meets a rat high point (`CONE.rayHeight`) this far out. 0 for a guard who looks straight down (90, a hunting one).
 * A calm cook (60 degrees, eyes 1.55 m) is blind within 0.85 m, the band check perception makes (TECH.md "Stealth balance").
 */
export function blindRadius(eye: number, down: number): number {
  if (down >= 89.5) return 0;
  return Math.max(0, (eye - CONE.rayHeight) / Math.tan((down * Math.PI) / 180));
}

/** Ring radii as fractions of the column length: the apex then evenly spaced up to 1. */
const ringsOf = (alpha: readonly number[]): number[] => alpha.map((_, i) => i / (alpha.length - 1));

export class ConeView {
  readonly object = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.MeshBasicMaterial;
  /**
   * P2-025: a multiplier on the cone's colour. A region with a night exposure boost (the arcade's 1.5) brightens the cone with
   * everything else in the post pass, and on its dark tile the steel blue fan read as a sheet of white ice: the guard system
   * dims it back to the kitchen's look there (`GuardSystem.setConeTint`, 0.7 / boost).
   */
  tint = 1;
  private readonly mesh: THREE.Mesh;
  private readonly fans: Fan[] = [];
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private count = 0;
  private steps = 0;
  private lastState: AiState | null = null;
  private lastDown = 90;

  constructor(private readonly tuning: ArchetypeTuning) {
    const central: Fan = {
      half: (tuning.visionHalfAngleDeg * Math.PI) / 180,
      range: Math.min(tuning.visionRange, CONE.drawRange),
      columns: CONE.columns,
      alpha: CONE.alpha,
      edge: CONE.edgeBoost,
      start: 0,
      rings: CONE.alpha.length,
      radii: ringsOf(CONE.alpha),
    };
    const periph: Fan = {
      half: (tuning.peripheralHalfAngleDeg * Math.PI) / 180,
      range: Math.min(tuning.peripheralRange, CONE.drawRange),
      columns: CONE.periphColumns,
      alpha: CONE.periphAlpha,
      edge: 1.4,
      start: 0,
      rings: CONE.periphAlpha.length,
      radii: ringsOf(CONE.periphAlpha),
    };
    this.fans.push(periph, central);
    let at = 0;
    for (const f of this.fans) {
      f.start = at;
      at += f.rings * (f.columns + 1);
    }
    this.count = at;
    this.pos = new Float32Array(at * 3);
    this.col = new Float32Array(at * 4);
    const index: number[] = [];
    for (const f of this.fans) {
      for (let r = 0; r < f.rings - 1; r++) {
        for (let c = 0; c < f.columns; c++) {
          const a = f.start + r * (f.columns + 1) + c;
          const b = a + 1;
          const d = f.start + (r + 1) * (f.columns + 1) + c;
          const e = d + 1;
          index.push(a, d, b, b, d, e);
        }
      }
    }
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.col, 4));
    this.geometry.setIndex(index);
    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'vision_cone';
    this.object.add(this.mesh);
    this.object.name = 'vision_cone_root';
    // Start flat and invisible to the eye until the first refresh.
    this.fill(() => false, [0, 0, 0], 0, 0, 'patrol');
  }

  get visible(): boolean {
    return this.object.visible;
  }

  set visible(v: boolean) {
    this.object.visible = v;
  }

  /**
   * P3-034: where there is floor for the wedge (world x, z), or null for everywhere: a man on a catwalk (M18's roof walkway)
   * has his wedge cut short at its edges, as a wall cuts it, instead of a sheet out in the air over the arcade.
   */
  ground: ((x: number, z: number) => boolean) | null = null;

  /** P3-011: the wedge drawn narrower and shorter (multipliers on the half angle and the range) while his eyes are down on his work (the bagman counting money); null is the full cone. */
  private focus: { half: number; range: number } | null = null;
  setFocus(f: { half: number; range: number } | null): void {
    if (f === this.focus || (f && this.focus && f.half === this.focus.half && f.range === this.focus.range)) return;
    this.focus = f ? { half: f.half, range: f.range } : null;
    // Redraw on the next step.
    this.lastState = null;
  }

  /**
   * P7-294: a counting watcher's wedge (the bagman): soft, its edges not boosted, in the watch meter's colours (`SCAN_GLOW`:
   * green while he counts, amber for his own glance, red when stirred), fading with `k` (his head lift), so it reads as where
   * his eyes fall, not as a flat pale sheet over the floor. Null: the state's colours as always.
   */
  private glow: { k: number; tone: GlowTone } | null = null;
  setGlow(g: { k: number; tone: GlowTone } | null): void {
    const a = this.glow;
    if (!g && !a) return;
    if (g && a && Math.abs(g.k - a.k) < 0.02 && g.tone === a.tone) return;
    this.glow = g ? { k: Math.min(1, Math.max(0, g.k)), tone: g.tone } : null;
    this.lastState = null;
  }

  /** P2-020: hides the wedge while its guard is off stage (a bicycle patrol between laps), whatever `visible` says. */
  setSuppressed(on: boolean): void {
    this.mesh.visible = !on;
  }

  /**
   * Per fixed step. `foot` is the guard's feet, `gaze` the world yaw his eyes point along, `bandDown` how far below level he
   * sees (degrees, his gaze band, P2-065). Recomputes the radii every few steps.
   */
  step(foot: Vec3Tuple, gaze: number, state: AiState, occluded: (from: Vec3Tuple, to: Vec3Tuple) => boolean, bandDown = 90): void {
    this.object.rotation.y = gaze;
    if (!this.object.visible) return;
    if (this.steps++ % CONE.every !== 0 && state === this.lastState && bandDown === this.lastDown) return;
    this.lastDown = bandDown;
    this.fill(occluded, foot, gaze, this.tuning.eyeHeight, state, blindRadius(this.tuning.eyeHeight, bandDown));
  }

  /** Render frame: the group sits on the interpolated feet. */
  place(x: number, y: number, z: number): void {
    this.object.position.set(x, y, z);
  }

  /** Radius (m) of a column at `yaw` (world) for a fan: the farthest the eye still sees the floor, by bisection. */
  private reach(fan: Fan, yaw: number, foot: Vec3Tuple, eye: number, occluded: (from: Vec3Tuple, to: Vec3Tuple) => boolean): number {
    const range = fan.range * (this.focus?.range ?? 1);
    const from: Vec3Tuple = [foot[0], foot[1] + eye, foot[2]];
    const sx = Math.sin(yaw);
    const sz = Math.cos(yaw);
    const g = this.ground;
    const test = (d: number): boolean => (!g || g(foot[0] + sx * d, foot[2] + sz * d)) && !occluded(from, [foot[0] + sx * d, foot[1] + CONE.rayHeight, foot[2] + sz * d]);
    if (test(range)) return range;
    let lo = 0;
    let hi = range;
    for (let i = 0; i < CONE.search; i++) {
      const mid = (lo + hi) / 2;
      if (test(mid)) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  private fill(occluded: (from: Vec3Tuple, to: Vec3Tuple) => boolean, foot: Vec3Tuple, gaze: number, eye: number, state: AiState, inner = 0): void {
    this.lastState = state;
    const gl = this.glow;
    const [r0, g0, b0] = gl ? SCAN_GLOW[gl.tone] : coneColor(state);
    const cr = r0 * this.tint;
    const cg = g0 * this.tint;
    const cb = b0 * this.tint;
    const dim = gl ? SCAN_GLOW.alpha * gl.k : state === 'alert' ? 1.6 : 1;
    for (const f of this.fans) {
      for (let c = 0; c <= f.columns; c++) {
        const t = c / f.columns;
        const a = (t * 2 - 1) * f.half * (this.focus?.half ?? 1);
        const reach = this.reach(f, gaze + a, foot, eye, occluded);
        const edge = !gl && (c === 0 || c === f.columns) ? f.edge : 1;
        const sx = Math.sin(a);
        const sz = Math.cos(a);
        for (let r = 0; r < f.rings; r++) {
          const v = f.start + r * (f.columns + 1) + c;
          // P2-067: the wedge starts past the blind ring at his feet (a calm guard does not look down there), where it has room.
          const from = Math.min(inner, reach);
          const d = from + (reach - from) * (f.radii[r] ?? 0);
          this.pos[v * 3] = sx * d;
          this.pos[v * 3 + 1] = CONE.lift;
          this.pos[v * 3 + 2] = sz * d;
          // A column the wall cuts short fades out over its shortened length like any other.
          this.col[v * 4] = cr;
          this.col[v * 4 + 1] = cg;
          this.col[v * 4 + 2] = cb;
          this.col[v * 4 + 3] = Math.min(0.85, (f.alpha[r] ?? 0) * edge * dim);
        }
      }
    }
    (this.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Debug: is it in the scene, drawn, and how far the central cone reaches along its left edge, middle and right edge (m). */
  describe(): { visible: boolean; drawn: boolean; inScene: boolean; reach: number[]; alpha: number; inner: number; tint: number; color: number[] } {
    const f = this.fans[this.fans.length - 1] as Fan;
    const lastRing = f.rings - 1;
    const at = (c: number, ring = lastRing): number => {
      const v = f.start + ring * (f.columns + 1) + c;
      return Number(Math.hypot(this.pos[v * 3] ?? 0, this.pos[v * 3 + 2] ?? 0).toFixed(2));
    };
    // `inner`: where the wedge starts along its middle (the blind ring at his feet, P2-067).
    const c0 = (f.start + 1) * 4;
    return { visible: this.object.visible, drawn: this.object.visible && this.mesh.visible, inScene: this.object.parent !== null, reach: [at(0), at(Math.floor(f.columns / 2)), at(f.columns)], alpha: this.col[c0 + 3] ?? 0, inner: at(Math.floor(f.columns / 2), 0), tint: this.tint, color: [this.col[c0] ?? 0, this.col[c0 + 1] ?? 0, this.col[c0 + 2] ?? 0].map((n) => Number(n.toFixed(3))) };
  }

  /** Vertices in the buffers (tests). */
  get vertexCount(): number {
    return this.count;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
