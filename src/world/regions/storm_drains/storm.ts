import * as THREE from 'three';
import type { Vec3Tuple } from '../../../core/events';
import { hashUnit } from '../../../render/flicker';
import { setStealthIntensity } from '../../../systems/lightSources';
import type { SfxId } from '../../../assets/ids.generated';

/**
 * P5-030: the night storm over the storm drains (M36, M40): lightning through the street grates and heavy rain falling
 * through them, the thunder after each flash. Render and sound only: nothing here reaches the light gem (a practical's gem
 * number is held at its base with `setStealthIntensity`) or the bake (no light is added: the flash drives lights the
 * region already has, the arena's and the fortress's grate spots and their render only cold fills, and the street's sky
 * panels over every grate).
 *
 * The flashes (pure, `lightningLevel`): one in every 11 s cell, at a hashed moment in its first 3 s, so 8 to 14 s apart;
 * each is one 0.2 s pulse (a 0.035 s rise, then a smooth fall), never a double strobe. Same way swings are therefore 8 s
 * or more apart (0.125 Hz, far under the 3 Hz photosensitive rule) and a second holds at most two swings (the rise and
 * the fall). The no flashing setting or reduced motion (`calm`) holds the light steady; the thunder still rolls.
 */
export const LIGHTNING = {
  /** A flash per cell of this many seconds, at a hashed moment in its first `jitter` s (gaps 8 to 14 s). */
  cell: 11,
  jitter: 3,
  /** One pulse: its length and its rise (s). */
  dur: 0.2,
  rise: 0.035,
  seed: 4130,
  /** The thunder rolls this long after its flash (s): a near strike sooner, a far one later. */
  rumble: [0.8, 2.6] as const,
  /** The thunder's gain: the nearer (sooner) the louder. */
  rumbleGain: [0.95, 0.55] as const,
  /** The flash's strength varies a little per strike (times the light gains below). */
  strength: [0.75, 1] as const,
  /** The cold white of the flash (the lights' colours lean to it at the peak). */
  color: 0xe6efff,
} as const;

/** The pure flash schedule: the start of cell `n`'s flash (s). */
export function flashStart(n: number): number {
  return n * LIGHTNING.cell + LIGHTNING.jitter * hashUnit(n, LIGHTNING.seed);
}

/** The strength (0.75..1) of cell `n`'s flash. */
export function flashStrength(n: number): number {
  const [a, b] = LIGHTNING.strength;
  return a + (b - a) * hashUnit(n, LIGHTNING.seed + 7);
}

/** One pulse at `u` s into a flash: 0 outside [0, dur], 1 at the top of the rise. */
export function flashPulse(u: number): number {
  const { dur, rise } = LIGHTNING;
  if (u <= 0 || u >= dur) return 0;
  if (u < rise) {
    const k = u / rise;
    return k * k * (3 - 2 * k);
  }
  const f = 1 - (u - rise) / (dur - rise);
  return f * f * (3 - 2 * f);
}

/** The lightning's level at sim time `t` (0..1, times the strike's strength). Pure. */
export function lightningLevel(t: number): number {
  const n = Math.floor(t / LIGHTNING.cell);
  let out = 0;
  for (const k of [n - 1, n]) {
    if (k < 0) continue;
    const v = flashPulse(t - flashStart(k)) * flashStrength(k);
    if (v > out) out = v;
  }
  return out;
}

/** The thunder after cell `n`'s flash: when (s) and how loud. */
export function rumbleOf(n: number): { at: number; gain: number } {
  const [a, b] = LIGHTNING.rumble;
  const u = hashUnit(n, LIGHTNING.seed + 13);
  const [g0, g1] = LIGHTNING.rumbleGain;
  return { at: flashStart(n) + a + (b - a) * u, gain: g0 + (g1 - g0) * u };
}

/** The thunder rolls that fall in (t0, t1] (cell indices). Pure. */
export function rumblesIn(t0: number, t1: number): number[] {
  const out: number[] = [];
  if (!(t1 > t0)) return out;
  const first = Math.max(0, Math.floor((t0 - LIGHTNING.rumble[1] - LIGHTNING.jitter) / LIGHTNING.cell));
  const last = Math.floor(t1 / LIGHTNING.cell);
  for (let n = first; n <= last; n++) {
    const r = rumbleOf(n).at;
    if (r > t0 && r <= t1) out.push(n);
  }
  return out;
}

/**
 * P5-034 (CH4_end): a cutscene's own storm. While a cutscene stages it the scheduled flashes stop (one staged flash at a
 * time: no strobe on top of the schedule), `flash` fires one pulse now (a near strike, full strength, its thunder after
 * `STAGED_STORM.rumble` s), and `fade` quiets it over `fadeSec`: the rain thins out to nothing and no flash or thunder comes.
 */
export const STAGED_STORM = { fadeSec: 3.5, rumble: 0.9, rumbleGain: 0.85 } as const;

/** P5-034: how far the staged fade is (0 the storm, 1 quiet) `u` s after it started over `over` s (smooth). Pure. */
export function quietAt(u: number, over: number): number {
  if (!(over > 0)) return u >= 0 ? 1 : 0;
  const k = Math.min(1, Math.max(0, u / over));
  return k * k * (3 - 2 * k);
}

/** A rain column through a grate: its footprint, the height it falls from and the floor it lands on (m, world). */
export interface RainColumnSpec {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  top: number;
  /** The surface the rain lands on (a function for a floor that floods). */
  floor: number | (() => number);
  /** Streaks drawn in the column. */
  count: number;
  /** P7-381: streaks built (default `count`): a live preset switch changes the drawn count up to this (`setCount`). */
  cap?: number;
  /** How far the column spreads out by the floor (m, each side). */
  spread?: number;
}

/** A light the flash drives: its drawn intensity times (1 + gain x level). A practical keeps its gem number at its base. */
export interface StormLightSpec {
  light: THREE.PointLight | THREE.SpotLight;
  gain: number;
  practical?: boolean;
  /** P6-032: keeps its own colour in the flash (a neon tube's light is red whatever the sky does; washing it pale steps the display luma far past its gain). */
  keepColor?: boolean;
}

/** The rain's streaks: falling speed (m/s), length (m), width (m), colour and opacity (additive); faded out under `near[0]` m from the camera, full from `near[1]`. */
export const STORM_RAIN = { speed: 7.5, len: [0.12, 0.22] as const, width: 0.0045, color: 0x9fb8cc, opacity: 0.32, flash: 2.5, seed: 77, near: [0.7, 1.8] as const } as const;

interface Streak {
  x: number;
  z: number;
  dx: number;
  dz: number;
  phase: number;
  speed: number;
  len: number;
  bright: number;
}

class RainColumn {
  readonly mesh: THREE.Mesh;
  private readonly streaks: Streak[] = [];
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly attr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  /** Streaks drawn now (the geometry's draw range; the rest sit built and idle). */
  drawn: number;

  constructor(
    readonly spec: RainColumnSpec,
    material: THREE.Material,
    seed: number,
  ) {
    const n = Math.max(spec.count, spec.cap ?? 0);
    this.drawn = Math.min(spec.count, n);
    const spread = spec.spread ?? 0.08;
    for (let i = 0; i < n; i++) {
      const h = (k: number): number => hashUnit(i * 7 + k, seed);
      const x = spec.x + (h(0) - 0.5) * (spec.w - 0.06);
      const z = spec.z + (h(1) - 0.5) * (spec.d - 0.06);
      this.streaks.push({
        x,
        z,
        dx: (h(2) - 0.5) * 2 * spread,
        dz: (h(3) - 0.5) * 2 * spread,
        phase: h(4),
        speed: STORM_RAIN.speed * (0.85 + 0.3 * h(5)),
        len: STORM_RAIN.len[0] + (STORM_RAIN.len[1] - STORM_RAIN.len[0]) * h(6),
        bright: 0.6 + 0.4 * hashUnit(i, seed + 3),
      });
    }
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 4 * 3);
    const col = new Float32Array(n * 4 * 3);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const b = (this.streaks[i] as Streak).bright;
      // The top of a streak fades out (its tail), the bottom (the drop's head) is brightest.
      for (const [k, v] of [[0, 0], [1, 0], [2, b], [3, b]] as const) col.set([v, v, v], (i * 4 + k) * 3);
      const o = i * 4;
      idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    }
    this.attr = new THREE.BufferAttribute(this.pos, 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.attr);
    this.col = col;
    this.colAttr = new THREE.BufferAttribute(col, 3);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('color', this.colAttr);
    geo.setIndex(idx);
    geo.setDrawRange(0, this.drawn * 6);
    // Bounds of the whole fall (the streaks move inside it every frame).
    const floor = typeof spec.floor === 'number' ? spec.floor : spec.floor();
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(spec.x - spec.w / 2 - spread - 0.05, floor - 0.4, spec.z - spec.d / 2 - spread - 0.05), new THREE.Vector3(spec.x + spec.w / 2 + spread + 0.05, spec.top + 0.05, spec.z + spec.d / 2 + spread + 0.05));
    geo.boundingSphere = geo.boundingBox.getBoundingSphere(new THREE.Sphere());
    this.mesh = new THREE.Mesh(geo, material);
    // 'rain' in the name keeps it out of the probes' rays; never mirrored (transparent), never a card.
    this.mesh.name = `drains_storm_rain_${spec.id}`;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 4;
    this.mesh.userData['reflectCard'] = false;
  }

  /** `cam` (when known): a streak near the lens fades out (a camera inside the column saw long bright bars). */
  update(t: number, rx: number, rz: number, cam: THREE.Vector3 | null = null): void {
    const top = this.spec.top;
    const floor = typeof this.spec.floor === 'number' ? this.spec.floor : this.spec.floor();
    const H = Math.max(0.05, top - floor);
    const hw = STORM_RAIN.width / 2;
    const p = this.pos;
    for (let i = 0; i < this.drawn; i++) {
      const s = this.streaks[i] as Streak;
      // The drop's head falls from the top to the floor and starts again (its own phase and speed).
      const fall = (((t * s.speed) / H + s.phase) % 1) * H;
      const yHead = top - fall;
      const yTail = Math.min(top, yHead + s.len);
      const kh = fall / H;
      const kt = Math.max(0, (top - yTail) / H);
      const xh = s.x + s.dx * kh;
      const zh = s.z + s.dz * kh;
      const xt = s.x + s.dx * kt;
      const zt = s.z + s.dz * kt;
      const o = i * 12;
      if (cam) {
        const d = Math.hypot((xh + xt) / 2 - cam.x, (yHead + yTail) / 2 - cam.y, (zh + zt) / 2 - cam.z);
        const u = Math.min(1, Math.max(0, (d - STORM_RAIN.near[0]) / (STORM_RAIN.near[1] - STORM_RAIN.near[0])));
        const v = s.bright * u * u * (3 - 2 * u);
        this.col[o + 6] = this.col[o + 7] = this.col[o + 8] = v;
        this.col[o + 9] = this.col[o + 10] = this.col[o + 11] = v;
      }
      p[o] = xt - rx * hw;
      p[o + 1] = yTail;
      p[o + 2] = zt - rz * hw;
      p[o + 3] = xt + rx * hw;
      p[o + 4] = yTail;
      p[o + 5] = zt + rz * hw;
      p[o + 6] = xh - rx * hw;
      p[o + 7] = yHead;
      p[o + 8] = zh - rz * hw;
      p[o + 9] = xh + rx * hw;
      p[o + 10] = yHead;
      p[o + 11] = zh + rz * hw;
    }
    this.attr.needsUpdate = true;
    if (cam) this.colAttr.needsUpdate = true;
  }

  /** P7-381: draw `n` of the built streaks (at most the capacity). */
  setCount(n: number): void {
    this.drawn = Math.max(0, Math.min(this.streaks.length, Math.round(n)));
    this.mesh.geometry.setDrawRange(0, this.drawn * 6);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

interface LightState {
  spec: StormLightSpec;
  base: number;
  color: THREE.Color;
}

/** The storm drains' storm: lightning, rain through the grates, the thunder. Built only in the storm weather. */
export class DrainStorm {
  readonly meshes: THREE.Mesh[] = [];
  private readonly columns: RainColumn[] = [];
  private readonly lights: LightState[] = [];
  private readonly rainMat: THREE.MeshBasicMaterial;
  private readonly rainColor = new THREE.Color(STORM_RAIN.color);
  private readonly flashColor = new THREE.Color(LIGHTNING.color);
  private readonly tmp = new THREE.Color();
  private pinLevel: number | null = null;
  private level = 0;
  private lastT: number | null = null;
  private flashes = 0;
  private wasLit = false;
  private rumbles = 0;
  private lastRumble: { n: number; at: number; gain: number; pos: Vec3Tuple } | null = null;
  private calm = false;
  /** P5-034: a cutscene's storm (`stage`): the staged flash's start, the fade's start and length (sim s); null in play. */
  private staged: { flashAt: number | null; rumbleDue: number | null; fadeAt: number | null; fadeOver: number; quiet: number } | null = null;

  constructor(
    root: THREE.Object3D,
    private readonly o: {
      columns: readonly RainColumnSpec[];
      lights: readonly StormLightSpec[];
      sky?: { material: THREE.MeshStandardMaterial; base: number; gain: number };
      /** P6-016: the thunder's sound (default the drains' rumble; the Kujo facility hears it through its dock). */
      thunder?: SfxId;
      /** Where the thunder plays from (the grate nearest the camera). */
      rumbleAt: (cam: THREE.Vector3 | null) => Vec3Tuple;
      emit: (id: SfxId, pos: Vec3Tuple, gain: number) => void;
    },
  ) {
    this.rainMat = new THREE.MeshBasicMaterial({ color: this.rainColor.clone().multiplyScalar(STORM_RAIN.opacity), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.rainMat.name = 'drains_storm_rain';
    o.columns.forEach((c, i) => {
      const col = new RainColumn(c, this.rainMat, STORM_RAIN.seed + i * 31);
      this.columns.push(col);
      this.meshes.push(col.mesh);
      root.add(col.mesh);
    });
    for (const s of o.lights) {
      this.lights.push({ spec: s, base: s.light.intensity, color: s.light.color.clone() });
      // The gem reads a practical's base, whatever the flash draws.
      if (s.practical) setStealthIntensity(s.light, s.light.intensity);
    }
    this.update(0, null, false);
  }

  /** P7-381: a live preset switch: the drawn streaks of the column `id` (at most what it was built with). */
  setColumnCount(id: string, n: number): void {
    const c = this.columns.find((x) => x.spec.id === id);
    if (!c) return;
    c.setCount(n);
  }

  /** The lightning's level now (0..1): for what a region draws with the flash itself (P6-020: the dock's sky). */
  get flashLevel(): number {
    return this.level;
  }

  /** Debug: hold the flash at a level (0..1), or null for the schedule. */
  pin(level: number | null): void {
    this.pinLevel = level === null ? null : Math.max(0, Math.min(1, level));
    // At once (a held sim runs no update): the lights and the rain show the pinned level on the next frame drawn.
    this.apply(this.pinLevel ?? (this.calm || this.lastT === null ? 0 : lightningLevel(this.lastT)));
  }

  /**
   * P5-034: a cutscene's storm. `on` false gives the storm back to its schedule (the rain full again); `flash` one pulse
   * now; `fade` (true or seconds) quiets it from now (`instant` at once). A staged storm has no scheduled flash.
   */
  stage(o: { on?: boolean; flash?: boolean; fade?: boolean | number; instant?: boolean }): void {
    if (o.on === false) {
      this.staged = null;
      for (const c of this.columns) c.mesh.visible = true;
      return;
    }
    const t = this.lastT ?? 0;
    this.staged ??= { flashAt: null, rumbleDue: null, fadeAt: null, fadeOver: STAGED_STORM.fadeSec, quiet: 0 };
    const st = this.staged;
    if (o.fade !== undefined && o.fade !== false) {
      st.fadeOver = o.instant ? 0 : typeof o.fade === 'number' ? Math.max(0, o.fade) : STAGED_STORM.fadeSec;
      if (st.fadeAt === null || o.instant) st.fadeAt = t;
    }
    if (o.flash === true && !o.instant && st.quiet < 0.5) {
      st.flashAt = t;
      st.rumbleDue = t + STAGED_STORM.rumble;
    }
  }

  /** P6-029: a driven light's base from now on (a neon that dies): the next flash draws from it. */
  setBase(light: THREE.Light, base: number): void {
    const L = this.lights.find((x) => x.spec.light === light);
    if (L) L.base = base;
    if (L) L.spec.light.intensity = base * (1 + L.spec.gain * this.level);
  }

  /** Draws the lightning at `level`: the lights' drawn intensity and colour, the sky panels, the rain's brightness. */
  private apply(level: number): void {
    this.level = level;
    for (const L of this.lights) {
      L.spec.light.intensity = L.base * (1 + L.spec.gain * level);
      if (!L.spec.keepColor) L.spec.light.color.copy(L.color).lerp(this.flashColor, Math.min(1, level * 0.85));
    }
    if (this.o.sky) this.o.sky.material.emissiveIntensity = this.o.sky.base * (1 + this.o.sky.gain * level);
    this.rainMat.color.copy(this.tmp.copy(this.rainColor).lerp(this.flashColor, level * 0.6)).multiplyScalar(STORM_RAIN.opacity * (1 + STORM_RAIN.flash * level));
  }

  /**
   * Each step: `t` the sim time (the flashes' and the thunder's clock), `visual` the visual clock (a held visual clock holds
   * the rain), the camera (the streaks face it; the thunder plays from the grate nearest it), `calm` the no flashing setting.
   */
  update(t: number, cam: THREE.Vector3 | null, calm: boolean, visual = t): void {
    this.calm = calm;
    const st = this.staged;
    if (st) st.quiet = st.fadeAt === null ? 0 : quietAt(t - st.fadeAt, st.fadeOver);
    const sched = st ? (st.flashAt === null ? 0 : flashPulse(t - st.flashAt)) : lightningLevel(t);
    const level = this.pinLevel ?? (calm ? 0 : sched);
    if (level > 0.5 && !this.wasLit) this.flashes++;
    this.wasLit = level > 0.5;
    this.apply(level);
    // The streaks face the camera about the vertical (their width across the view).
    let rx = 1;
    let rz = 0;
    if (cam) {
      const c0 = this.columns[0];
      const dx = cam.x - (c0?.spec.x ?? 0);
      const dz = cam.z - (c0?.spec.z ?? 0);
      const l = Math.hypot(dx, dz);
      if (l > 1e-4) {
        rx = -dz / l;
        rz = dx / l;
      }
    }
    for (const c of this.columns) c.update(visual, rx, rz, cam);
    // P5-034: a staged fade thins the rain out (gone once quiet), and the staged flash's one thunder roll.
    if (st) {
      const q = st.quiet;
      this.rainMat.color.multiplyScalar(1 - q);
      for (const c of this.columns) c.mesh.visible = q < 0.995;
      if (st.rumbleDue !== null && t >= st.rumbleDue) {
        st.rumbleDue = null;
        const pos = this.o.rumbleAt(cam);
        if (q < 0.5) {
          this.o.emit(this.o.thunder ?? 'sfx_thunder_drains_rumble', pos, STAGED_STORM.rumbleGain);
          this.rumbles++;
          this.lastRumble = { n: -1, at: Math.round(t * 1000) / 1000, gain: STAGED_STORM.rumbleGain, pos };
        }
      }
      this.lastT = t;
      return;
    }
    // The thunder after each flash (on the sim clock; a jump of more than a second, a load or a seek, rolls none).
    if (this.lastT !== null && t > this.lastT && t - this.lastT < 1) {
      for (const n of rumblesIn(this.lastT, t)) {
        const r = rumbleOf(n);
        const pos = this.o.rumbleAt(cam);
        this.o.emit(this.o.thunder ?? 'sfx_thunder_drains_rumble', pos, r.gain);
        this.rumbles++;
        this.lastRumble = { n, at: Math.round(r.at * 1000) / 1000, gain: Math.round(r.gain * 1000) / 1000, pos };
      }
    }
    this.lastT = t;
  }

  info(): { staged: { flashAt: number | null; quiet: number } | null; level: number; pinned: number | null; calm: boolean; flashes: number; rumbles: number; lastRumble: DrainStorm['lastRumble']; columns: Array<{ id: string; count: number; shown: boolean }>; lights: Array<{ name: string; base: number; drawn: number; gem: number | null }> } {
    return {
      staged: this.staged ? { flashAt: this.staged.flashAt, quiet: Math.round(this.staged.quiet * 1000) / 1000 } : null,
      level: Math.round(this.level * 1000) / 1000,
      pinned: this.pinLevel,
      calm: this.calm,
      flashes: this.flashes,
      rumbles: this.rumbles,
      lastRumble: this.lastRumble,
      columns: this.columns.map((c) => ({ id: c.spec.id, count: c.drawn, shown: c.mesh.visible })),
      lights: this.lights.map((L) => ({ name: L.spec.light.name, base: L.base, drawn: Math.round(L.spec.light.intensity * 1000) / 1000, gem: typeof L.spec.light.userData['stealthIntensity'] === 'number' ? (L.spec.light.userData['stealthIntensity'] as number) : null })),
    };
  }

  dispose(): void {
    for (const c of this.columns) {
      c.mesh.removeFromParent();
      c.dispose();
    }
    this.rainMat.dispose();
  }
}
