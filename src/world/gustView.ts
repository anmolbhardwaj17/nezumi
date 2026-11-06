import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import { hashUnit01 } from '../systems/noiseWindows';
import { gustStateAt, type GustZone } from '../systems/gusts';
import { DEBRIS, type DebrisLive } from '../systems/debris';
import { skipInReflections } from '../render/puddle';

/**
 * P4-005 dust streaks: the cue that a wind gust is coming and blowing (GAME.md "Chapter 3 systems": Wind gusts). Each
 * gust zone gets a fixed pool of thin pale streaks that race along its direction low over its floor: a few faint ones in
 * the 1.0 s warning (the dust lifting), many and brighter in the 2.0 s push, none when quiet.
 *
 * One mesh for every zone of a region (one draw, alpha blended pale dust, no depth write, no fog, no light): each streak is
 * a camera facing ribbon along the wind written on the CPU each frame (6 vertices: a soft head, the densest part a third
 * of the way back, a clear tapered tail). Streaks close to the lens fade out (a wisp in front of the camera reads as a
 * bar). Positions come from the region clock (the noise windows' clock), so a held sim holds the streaks and shots
 * repeat. The mesh starts visible with zero area, so the load's warm up compiles its program; afterwards it is hidden
 * whenever no zone is in its warning or push.
 *
 * P6-023: the same draw holds the debris tell: a flat line on the floor along each piece's path, from the first telegraph
 * to the piece's stop, a brighter pulse running down it to where the piece will come from. The line wipes away behind
 * the piece once it flies. Sharing the draw keeps the debris at one draw call per kind.
 */
export const GUST_DUST = {
  /** Streaks per zone. */
  count: 44,
  /** Streak length (m), width (m) and speed along the wind (m/s), each a seeded range. */
  length: [0.22, 0.55] as [number, number],
  width: [0.003, 0.007] as [number, number],
  speed: [2.6, 4.2] as [number, number],
  /** Heights over the zone's dust floor (m). */
  height: [0.01, 0.38] as [number, number],
  /** Peak alpha of a streak in the push, and the share of streaks and alpha the warning shows. */
  alpha: 0.34,
  warnShare: 0.45,
  /** Dust colour (display, before the tone map: a pale grey tan). */
  color: [0.8, 0.74, 0.64] as Vec3Tuple,
  /** Streaks fade in from this distance to the camera to `nearFull` (m). */
  nearClear: 0.35,
  nearFull: 1.1,
} as const;

/** P6-023: the debris tell line on the floor. */
export const DEBRIS_LINE = {
  /** Half width (m), height over the floor (m), the fade in (s), peak alpha and the pulse's added alpha and length (m). */
  halfWidth: 0.022,
  lift: 0.012,
  fadeIn: 0.12,
  alpha: 0.48,
  pulse: 0.5,
  pulseLen: 1.6,
  /** Colour (display): a hot pale yellow, off the dust's tan and the rain's blue. */
  color: [1, 0.86, 0.5] as Vec3Tuple,
} as const;

/** Vertices per streak: head pair, dense pair (a third back), tail pair. */
const VERTS = 6;
/** Pairs along one tell line. */
const LINE_PAIRS = 12;

interface Streak {
  zone: number;
  /** Lateral offset across the box (0..1), height (m over the dust floor), length, width, speed and phase (0..1). */
  side: number;
  y: number;
  len: number;
  w: number;
  v: number;
  phase: number;
  /** 0..1: streaks with a rank under the warning share show in the warning. */
  rank: number;
}

const lerp = (r: [number, number], u: number): number => r[0] + (r[1] - r[0]) * u;

export class GustView {
  readonly mesh: THREE.Mesh;
  private readonly geo: THREE.BufferGeometry;
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly streaks: Streak[] = [];
  /** Per zone: unit direction, the lateral axis, and the travel span along the wind (m). */
  private readonly frames: Array<{ dir: [number, number]; lat: [number, number]; c: [number, number]; along: number; across: number; floor: number }>;
  /** First vertex of the debris tell lines, and how many lines there are. */
  private readonly lineFrom: number;
  private readonly lines: number;
  /** Debug: streaks drawn last frame (alpha over 0.01), the strongest zone's phase and the debris lines drawn. */
  drawn = { streaks: 0, phase: 'quiet' as string, alpha: 0, lines: 0 };

  constructor(
    root: THREE.Object3D,
    readonly zones: readonly GustZone[],
  ) {
    this.frames = zones.map((z) => {
      const l = Math.hypot(z.dir[0], z.dir[1]) || 1;
      const dir: [number, number] = [z.dir[0] / l, z.dir[1] / l];
      const lat: [number, number] = [-dir[1], dir[0]];
      const c: [number, number] = [(z.min[0] + z.max[0]) / 2, (z.min[2] + z.max[2]) / 2];
      const hx = (z.max[0] - z.min[0]) / 2;
      const hz = (z.max[2] - z.min[2]) / 2;
      // The box's extent along and across the wind (its projection onto each axis).
      const along = Math.abs(dir[0]) * hx + Math.abs(dir[1]) * hz;
      const across = Math.abs(lat[0]) * hx + Math.abs(lat[1]) * hz;
      return { dir, lat, c, along, across, floor: z.dust ?? z.min[1] };
    });
    zones.forEach((z, zi) => {
      const seed = 7919 + zi * 131 + (z.id.length << 4);
      for (let i = 0; i < GUST_DUST.count; i++) {
        const u = (k: number): number => hashUnit01(i * 7 + k, seed);
        this.streaks.push({ zone: zi, side: u(0), y: lerp(GUST_DUST.height, u(1) * u(1)), len: lerp(GUST_DUST.length, u(2)), w: lerp(GUST_DUST.width, u(3)), v: lerp(GUST_DUST.speed, u(4)), phase: u(5), rank: u(6) });
      }
    });
    const n = this.streaks.length;
    this.lineFrom = n * VERTS;
    const lines = zones.some((z) => z.typhoon) ? DEBRIS.maxAir : 0;
    this.lines = lines;
    const verts = this.lineFrom + lines * LINE_PAIRS * 2;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 4);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const b = i * VERTS;
      // Pairs (0 1) head, (2 3) dense, (4 5) tail: two quads.
      idx.push(b, b + 1, b + 3, b, b + 3, b + 2, b + 2, b + 3, b + 5, b + 2, b + 5, b + 4);
    }
    for (let l = 0; l < lines; l++) {
      const b = this.lineFrom + l * LINE_PAIRS * 2;
      for (let k = 0; k < LINE_PAIRS - 1; k++) {
        const q = b + k * 2;
        idx.push(q, q + 1, q + 3, q, q + 3, q + 2);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(idx);
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, toneMapped: true });
    this.mat.name = 'gust_dust';
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = 'gust_dust';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    skipInReflections(this.mesh);
    root.add(this.mesh);
  }

  /** Writes every streak for region clock `clock` seen from `cam` (world); hides the mesh when no zone blows. */
  update(clock: number, cam: THREE.Vector3, debris: readonly DebrisLive[] = []): void {
    const states = this.zones.map((z) => gustStateAt(z, clock));
    // The envelope each zone's dust follows: lifting through the warning, full in the push, a short settle after it.
    const env = states.map((st) => {
      if (st.phase === 'warning') return { a: GUST_DUST.warnShare * Math.min(1, st.warn / 0.3), share: GUST_DUST.warnShare * (0.4 + 0.6 * st.warn) };
      if (st.phase === 'gust') return { a: Math.max(st.level, 0.35), share: 1 };
      return { a: 0, share: 0 };
    });
    const pos = this.pos;
    const col = this.col;
    const [cr, cg, cb] = GUST_DUST.color;
    let drawn = 0;
    let best = 0;
    let bestPhase = 'quiet';
    states.forEach((st, i) => {
      const e = env[i] as { a: number; share: number };
      if (e.a > best) {
        best = e.a;
        bestPhase = st.phase;
      }
    });
    for (let i = 0; i < this.streaks.length; i++) {
      const s = this.streaks[i] as Streak;
      const f = this.frames[s.zone] as (typeof this.frames)[number];
      const e = env[s.zone] as { a: number; share: number };
      const show = e.a > 0 && s.rank < e.share;
      // Travel: the head runs from one end of the box (less a length) to the other and wraps, each streak on its own phase.
      const span = 2 * f.along + s.len;
      const u = (((clock * s.v) / span + s.phase) % 1 + 1) % 1;
      const head = -f.along + u * span;
      // Fade in and out over the first and last fifth of the run, and a slow flicker per streak.
      const edge = Math.min(1, u / 0.2, (1 - u) / 0.2);
      const a = show ? GUST_DUST.alpha * e.a * edge * (0.65 + 0.35 * Math.sin(clock * 9 + s.phase * 40)) : 0;
      const along = (d: number): [number, number] => [f.c[0] + f.dir[0] * d + f.lat[0] * (s.side * 2 - 1) * f.across, f.c[1] + f.dir[1] * d + f.lat[1] * (s.side * 2 - 1) * f.across];
      const y = f.floor + s.y;
      const mid = along(head - s.len * 0.5);
      // Camera facing width: across the ribbon's axis and the view direction; a streak near the lens fades out.
      const mx = mid[0] - cam.x;
      const my = y - cam.y;
      const mz = mid[1] - cam.z;
      const dist = Math.hypot(mx, my, mz);
      const near = Math.min(1, Math.max(0, (dist - GUST_DUST.nearClear) / (GUST_DUST.nearFull - GUST_DUST.nearClear)));
      const alpha = a * near * near;
      // cross(dir3, view) with dir3 = (dx, 0, dz)
      let wx = -f.dir[1] * my;
      let wy = f.dir[1] * mx - f.dir[0] * mz;
      let wz = f.dir[0] * my;
      const wl = Math.hypot(wx, wy, wz) || 1;
      const hw = alpha > 0 ? s.w / 2 : 0;
      wx = (wx / wl) * hw;
      wy = (wy / wl) * hw;
      wz = (wz / wl) * hw;
      // Head, dense (a third back), tail: widths 0.6, 1, 0.3 of the streak's; alphas 0.35, 1, 0.
      const ring: Array<[number, number, number]> = [
        [0, 0.6, 0.35],
        [0.33, 1, 1],
        [1, 0.3, 0],
      ];
      const b = i * VERTS * 3;
      const c = i * VERTS * 4;
      ring.forEach(([back, wk, ak], k) => {
        const q = along(head - s.len * back);
        for (let side = 0; side < 2; side++) {
          const sg = side === 0 ? wk : -wk;
          const o = b + (k * 2 + side) * 3;
          pos[o] = q[0] + wx * sg;
          pos[o + 1] = y + wy * sg;
          pos[o + 2] = q[1] + wz * sg;
          const oc = c + (k * 2 + side) * 4;
          col[oc] = cr;
          col[oc + 1] = cg;
          col[oc + 2] = cb;
          col[oc + 3] = alpha * ak;
        }
      });
      if (alpha > 0.01) drawn++;
    }
    const lines = this.writeLines(clock, debris);
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = drawn + lines > 0;
    this.drawn = { streaks: drawn, phase: bestPhase, alpha: Math.round(best * 1000) / 1000, lines };
  }

  /** P6-023: the tell lines of the pieces in the pool, flat on the floor; the unused ones collapse to nothing. */
  private writeLines(clock: number, debris: readonly DebrisLive[]): number {
    const L = DEBRIS_LINE;
    const [cr, cg, cb] = L.color;
    let shown = 0;
    for (let l = 0; l < this.lines; l++) {
      const d = debris[l];
      const b = this.lineFrom + l * LINE_PAIRS * 2;
      if (!d) {
        this.pos.fill(0, b * 3, (b + LINE_PAIRS * 2) * 3);
        this.col.fill(0, b * 4, (b + LINE_PAIRS * 2) * 4);
        continue;
      }
      const p = d.piece;
      const fade = Math.min(1, (clock - p.telegraph) / L.fadeIn);
      // The pulse runs from the upwind end through the tell, so it arrives where the piece starts its run.
      const pulseAt = (((clock - p.telegraph) / DEBRIS.lead) % 1) * p.stop;
      const from = d.s;
      for (let k = 0; k < LINE_PAIRS; k++) {
        const s = from + ((p.stop - from) * k) / (LINE_PAIRS - 1);
        const x = p.from[0] + p.dir[0] * s;
        const z = p.from[2] + p.dir[1] * s;
        const off = Math.abs(s - pulseAt);
        const pulse = d.flying ? 0 : Math.max(0, 1 - off / L.pulseLen);
        const end = k === 0 || k === LINE_PAIRS - 1 ? 0 : 1;
        const a = fade * (L.alpha + L.pulse * pulse) * end;
        for (let side = 0; side < 2; side++) {
          const sg = side === 0 ? L.halfWidth : -L.halfWidth;
          const o = (b + k * 2 + side) * 3;
          this.pos[o] = x - p.dir[1] * sg;
          this.pos[o + 1] = p.floor + L.lift;
          this.pos[o + 2] = z + p.dir[0] * sg;
          const c = (b + k * 2 + side) * 4;
          this.col[c] = cr;
          this.col[c + 1] = cg;
          this.col[c + 2] = cb;
          this.col[c + 3] = a;
        }
      }
      shown++;
    }
    return shown;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
