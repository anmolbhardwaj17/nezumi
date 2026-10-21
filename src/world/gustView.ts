import * as THREE from 'three';
import type { Vec3Tuple } from '../core/events';
import { hashUnit01 } from '../systems/noiseWindows';
import { gustStateAt, type GustZone } from '../systems/gusts';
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

/** Vertices per streak: head pair, dense pair (a third back), tail pair. */
const VERTS = 6;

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
  /** Debug: streaks drawn last frame (alpha over 0.01) and the strongest zone's phase. */
  drawn = { streaks: 0, phase: 'quiet' as string, alpha: 0 };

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
    this.pos = new Float32Array(n * VERTS * 3);
    this.col = new Float32Array(n * VERTS * 4);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const b = i * VERTS;
      // Pairs (0 1) head, (2 3) dense, (4 5) tail: two quads.
      idx.push(b, b + 1, b + 3, b, b + 3, b + 2, b + 2, b + 3, b + 5, b + 2, b + 5, b + 4);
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
  update(clock: number, cam: THREE.Vector3): void {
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
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.mesh.visible = drawn > 0;
    this.drawn = { streaks: drawn, phase: bestPhase, alpha: Math.round(best * 1000) / 1000 };
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.mat.dispose();
  }
}
